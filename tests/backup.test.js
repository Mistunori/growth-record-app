// バックアップのテスト: node tests/backup.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv, SRC } = require('./gas-mock');

function world({ email, ssName = '成長記録', props = {}, answer = 'YES' } = {}) {
  const folders = {}, triggers = [], alerts = [];
  let seq = 0;
  const state = { answer, failCopy: false, failTrash: false, ssName };
  const makeFile = name => {
    const f = { name, trashed: false, getName: () => f.name, isTrashed: () => f.trashed,
      setTrashed(b) { if (state.failTrash) throw new Error('trash'); f.trashed = b; } };
    return f;
  };
  const DriveApp = {
    createFolder(name) {
      const id = 'folder' + (++seq);
      const fo = { files: [], trashed: false, getId: () => id, getName: () => name, getUrl: () => 'https://drive/' + id, isTrashed: () => fo.trashed,
        getFiles: () => { const list = fo.files.slice(); return { hasNext: () => list.length > 0, next: () => list.shift() }; } };
      return (folders[id] = fo);
    },
    getFolderById(id) { if (!folders[id]) throw new Error('not found'); return folders[id]; },
    getFileById(id) {
      assert.strictEqual(id, 'SS_ID');
      return { makeCopy(name, folder) { if (state.failCopy) throw new Error('copy'); folder.files.push(makeFile(name)); } };
    },
  };
  const ScriptApp = {
    AuthMode: { FULL: 'FULL' }, requireAllScopes() {},
    getProjectTriggers: () => triggers.slice(),
    deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1),
    newTrigger(fn) {
      const t = { fn, getHandlerFunction: () => fn, getUniqueId: () => t.id };
      const b = { timeBased: () => b, everyDays: n => { t.days = n; return b; }, atHour: h => { t.hour = h; return b; },
        inTimezone: z => { t.tz = z; return b; }, create: () => { t.id = String(1000 + (++seq)); triggers.push(t); return t; } };
      return b;
    },
  };
  const ui = { alert: (...a) => { alerts.push(a.join('|')); return state.answer; }, ButtonSet: { OK: 'OK', YES_NO: 'YES_NO' }, Button: { YES: 'YES' } };
  const ss = { getName: () => state.ssName, getId: () => 'SS_ID', getOwner: () => ({ getEmail: () => 'owner@example.com' }) };
  const e = makeEnv({ email, props, extra: { DriveApp, ScriptApp, SpreadsheetApp: { getUi: () => ui, flush() {}, getActiveSpreadsheet: () => ss } } });
  return Object.assign(e, { folders, triggers, alerts, state,
    names: () => Object.values(folders).flatMap(f => f.files.filter(x => !x.trashed).map(x => x.name)) });
}
const at = s => new Date(s + '+09:00');

// ---- 月末の判定（うるう年・年またぎ・30日の月） ----
{
  const e = world();
  for (const [d, m] of [['2027-01-31', '2027-01'], ['2027-01-30', '2026-12'], ['2027-02-28', '2027-02'], ['2028-02-28', '2028-01'],
    ['2028-02-29', '2028-02'], ['2027-04-30', '2027-04'], ['2027-05-01', '2027-04'], ['2027-12-31', '2027-12']]) assert.strictEqual(e.lastMonthEnd_(d), m, d);
}

// ---- 始める: 前の月の分は作らない。月末に1回だけコピー ----
{
  const e = world();
  e.startAutoBackup_(at('2026-12-25T09:00:00'));
  assert.deepStrictEqual(e.triggers.map(t => [t.fn, t.days, t.hour, t.tz]), [['runScheduledBackup', 1, 22, 'Asia/Tokyo']]);
  assert.strictEqual(e.autoBackup_(at('2026-12-25T22:30:00')), false);
  assert.strictEqual(e.autoBackup_(at('2026-12-30T22:30:00')), false);
  assert.strictEqual(e.autoBackup_(at('2026-12-31T22:30:00')), true);
  assert.strictEqual(e.autoBackup_(at('2026-12-31T22:40:00')), false);
  assert.strictEqual(e.autoBackup_(at('2027-01-01T22:30:00')), false);
  assert.deepStrictEqual(e.names(), ['【自動】2026-12月末_成長記録_2026-12-31']);
  // 失敗したら翌日にやり直す
  e.state.failCopy = true;
  assert.throws(() => e.autoBackup_(at('2027-01-31T22:30:00')), /copy/);
  e.state.failCopy = false;
  assert.strictEqual(e.autoBackup_(at('2027-02-01T22:30:00')), true);
  assert.strictEqual(e.names()[1], '【自動】2027-01月末_成長記録_2027-02-01');
  // 始め直しても、済んだ月を二重に作らない
  e.startAutoBackup_(at('2027-02-01T23:00:00'));
  assert.strictEqual(e.triggers.length, 1);
  assert.strictEqual(e.autoBackup_(at('2027-02-02T22:30:00')), false);
  assert.strictEqual(Object.keys(e.folders).length, 1);
}

// ---- 月末の当日に始めたら、その夜の分から ----
{
  const e = world();
  e.startAutoBackup_(at('2027-04-30T09:00:00'));
  assert.strictEqual(e.autoBackup_(at('2027-04-30T22:30:00')), true);
}

// ---- 3年分: 新しい12個 + 3月分。手動・名前を変えたもの・無関係のファイルは消えない ----
{
  const e = world();
  e.startAutoBackup_(at('2026-12-25T09:00:00'));
  e.runBackupNow();
  const folder = Object.values(e.folders)[0];
  for (let i = 0; i < 36; i++) {
    const last = new Date(Date.UTC(2026, 12 + i, 0)).toISOString().slice(0, 10);
    assert.strictEqual(e.autoBackup_(at(last + 'T22:30:00')), true);
    if (i === 0) folder.files[1].name = '残す_2026-12';
  }
  const names = e.names();
  assert.strictEqual(names.filter(n => n.startsWith('【手動】')).length, 1);
  assert(names.includes('残す_2026-12'));
  const months = names.filter(n => n.startsWith('【自動】')).map(n => n.slice(4, 11));
  assert.deepStrictEqual(months.filter(m => m.endsWith('-03')), ['2027-03', '2028-03', '2029-03']);
  const rest = months.filter(m => !m.endsWith('-03'));
  assert.deepStrictEqual([rest.length, rest[0], rest[11]], [12, '2028-11', '2029-11']);
  // 片付けに失敗しても、二重にコピーしない
  e.state.failTrash = true;
  assert.throws(() => e.autoBackup_(at('2029-12-31T22:30:00')), /trash/);
  assert.strictEqual(e.autoBackup_(at('2030-01-01T22:30:00')), false);
}

// ---- トリガー: 止まっているとき・古いトリガーでは動かない。何度呼ばれても1回だけで、何も返さない ----
for (const withId of [true, false]) {
  const e = world();
  e.runScheduledBackup({});
  e.startAutoBackup_(at('2020-01-15T09:00:00'));
  e.runScheduledBackup({ triggerUid: 'x' });
  assert.deepStrictEqual(e.names(), []);
  const ev = withId ? { triggerUid: e.triggers[0].id } : {};
  assert.strictEqual(e.runScheduledBackup(ev), undefined);
  e.runScheduledBackup(ev);
  e.runScheduledBackup(undefined);
  assert.strictEqual(e.names().length, 1);
}

// ---- 画面: 始める → 状況を見て続ける → 止める ----
{
  const e = world({ answer: 'NO' });
  e.openAutoBackupSetting();
  assert.deepStrictEqual([e.triggers.length, Object.keys(e.folders).length], [0, 0]);
  e.state.answer = 'YES';
  e.openAutoBackupSetting();
  assert.match(e.alerts.pop(), /始めました[\s\S]*成長記録_バックアップ/);
  e.state.answer = 'NO';
  e.openAutoBackupSetting();
  assert.match(e.alerts.pop(), /動いています[\s\S]*まだありません/);
  assert.strictEqual(e.triggers.length, 1);
  e.state.answer = 'YES';
  const id = e.triggers[0].id;
  e.openAutoBackupSetting();
  assert.strictEqual(e.triggers.length, 0);
  e.runScheduledBackup({ triggerUid: id });
  assert.deepStrictEqual(e.names(), []);
}

// ---- 保存先が開けない・ゴミ箱にある・コピー側で実行 ----
{
  const e = world({ props: { BACKUP_FOLDER_ID: 'other', BACKUP_TRIGGER_ID: '999' } });
  assert.throws(() => e.runBackupNow(), /保存先フォルダを開けません/);
  e.openAutoBackupSetting(); // 別の人の設定 → このアカウントで始め直す
  assert.match(e.alerts[0], /別の管理者/);
  e.runBackupNow();
  assert.strictEqual(e.names().length, 1);
  Object.values(e.folders)[0].trashed = true;
  e.runBackupNow();
  assert.strictEqual(Object.keys(e.folders).length, 2);
  e.state.ssName = '【自動】2026-12月末_成長記録_2026-12-31';
  assert.throws(() => e.runBackupNow(), /バックアップのコピーです/);
  assert.throws(() => e.openAutoBackupSetting(), /バックアップのコピーです/);
}

// ---- 公開関数は管理者のみ・メニューにある ----
for (const email of ['', 'staff@example.com']) {
  const e = world({ email });
  for (const fn of ['runBackupNow', 'openAutoBackupSetting']) assert.throws(() => e[fn](), /(取得できません|管理者のみ)/, fn);
  assert.strictEqual(Object.keys(e.folders).length, 0);
}
const pub = [...fs.readFileSync(path.join(__dirname, '..', 'backup-code'), 'utf8').matchAll(/^function (\w+)\s*\(/gm)].map(m => m[1]).filter(n => !n.endsWith('_'));
assert.deepStrictEqual(pub.sort(), ['openAutoBackupSetting', 'runBackupNow', 'runScheduledBackup']);
['openAutoBackupSetting', 'runBackupNow'].forEach(n => assert(SRC.includes(`'${n}')`), n));

console.log('backup: all tests passed');
