// 「毎月の作業」画面のテスト（園児はすべて架空）: node tests/monthly.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv, SRC } = require('./gas-mock');

const plain = x => JSON.parse(JSON.stringify(x));
const jst = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).slice(0, 7);
const YM = jst(new Date());
const back = ym => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
const PREV = back(YM);
const MH = ['child_id', 'name', 'birthday', 'gender', 'class', 'token', 'parent_url', '在園／卒園', 'family_id'];
const kid = (id, name, cls, status = '') => [id, name, '', '', cls, 'SECRET' + id, 'https://x/' + id, status, ''];
const A = '入力_月次_ミモザ', B = '入力_月次_ラベンダー', LOG = 'ログ_縦持ち';

function world(opts = {}) {
  const e = makeEnv({
    email: opts.email === undefined ? 'owner@example.com' : opts.email,
    props: opts.props || {},
    sheets: {
      '園児マスター': [MH, kid('1', '海 そら', 'ミモザ1'), kid('2', '森 ひなた', 'ミモザ1'), kid('3', '川 りく', 'ミモザ2'), kid('4', '星 めい', 'ラベンダー'), kid('5', '卒 園子', 'ミモザ1', '卒園'), kid('6', '行 なし', 'ラベンダー')],
      [B]: [['見出し'], ['child_id', '氏名', 'クラス', PREV + '_h', PREV + '_w', YM + '_h', YM + '_w'], ['4', '星 めい', 'ラベンダー', 70, 8, '', '']],
      [A]: [['見出し'], ['child_id', '氏名', 'クラス', PREV + '_h', PREV + '_w', YM + '_h', YM + '_w'],
        ['1', '海 そら', 'ミモザ1', 100, 15, 100.5, 15.2], ['2', '森 ひなた', 'ミモザ1', 99, 14, 99.5, ''],
        ['3', '川 りく', 'ミモザ2', 98, 14, 985, 14.1], ['5', '卒 園子', 'ミモザ1', 110, 18, '', '']],
      ...(opts.noLog ? {} : { [LOG]: [['child_id', 'ym', 'height', 'weight'], ['1', PREV, 100, 15], ['2', PREV, 99, 14], ['3', PREV, 98, 14], ['4', PREV, 70, 8], ['5', PREV, 110, 18]] }),
    },
  });
  return e;
}
const of = (d, name) => d.classes.find(c => c.name === name);
const nums = c => [c.total, c.done, c.fresh, c.skipped, c.left];

// ---- 開いたとき: 何も書かず、入力と反映の人数を出す ----
{
  const e = world();
  const d = plain(e.getMonthlyWork(''));
  assert.strictEqual(d.ym, YM);
  assert.deepStrictEqual(d.months, [YM, PREV]);
  assert.deepStrictEqual(d.classes.map(c => c.name), ['ラベンダー', 'ミモザ1', 'ミモザ2'], '入力シートの並び順。卒園児は数えない');
  assert.deepStrictEqual(nums(of(d, 'ミモザ1')), [2, 0, 2, 0, 1], '片方だけの入力も、未反映として数える');
  assert.deepStrictEqual(nums(of(d, 'ミモザ2')), [1, 0, 1, 0, 0]);
  assert.deepStrictEqual(nums(of(d, 'ラベンダー')), [2, 0, 0, 0, 2]);
  const [hina] = of(d, 'ミモザ1').kids;
  assert.deepStrictEqual([hina.name, hina.note, hina.sheet, hina.cell], ['森ひなた', '身長は入力済み。体重がまだです', A, 'G4']);
  assert.deepStrictEqual(of(d, 'ラベンダー').kids.map(k => [k.note, k.cell]), [['身長・体重がまだです', 'F3'], ['入力シートに行がありません', '']]);
  assert.strictEqual(d.otherFresh, 0);
  assert.deepStrictEqual(d.check.items.map(x => [x.name, x.error, x.value, x.sheet, x.cell]), [['川りく', true, '985', A, 'F5']], '片方だけの入力は、ここには出さない');
  assert.strictEqual(e.writes.length, 0);
  assert.deepStrictEqual(e.props, {});
  assert(!/SECRET|https:/.test(JSON.stringify(d)));
}

// ---- 反映は何度でもできる。あとから測った子・直した値・消した値がまた出る ----
{
  const e = world(), a = e.sheets[A].grid;
  let d = plain(e.reflectMonthlyLog(YM));
  assert.deepStrictEqual(nums(of(d, 'ミモザ1')), [2, 1, 0, 0, 1]);
  assert.deepStrictEqual(nums(of(d, 'ミモザ2')), [1, 1, 0, 0, 0]);
  assert.strictEqual(d.updatedTimes, 1);
  assert.deepStrictEqual(e.sheets[LOG].grid.filter(r => r[1] === YM), [['1', YM, 100.5, 15.2], ['2', YM, 99.5, ''], ['3', YM, 985, 14.1]]);

  a[3][6] = 14.3; // 後から体重を測った
  a[4][5] = 98.5; // 直した
  a[2][3] = 99.9; // 前の月を直した
  a[5][3] = ''; a[5][4] = ''; // 卒園児の前の月を消した
  d = plain(e.getMonthlyWork(YM));
  assert.deepStrictEqual(nums(of(d, 'ミモザ1')), [2, 1, 1, 0, 0]);
  assert.deepStrictEqual(nums(of(d, 'ミモザ2')), [1, 0, 1, 0, 0]);
  assert.strictEqual(d.otherFresh, 2);
  // 先月を選ぶと、先月の分として出る
  assert.strictEqual(of(plain(e.getMonthlyWork(PREV)), 'ミモザ1').fresh, 1);
  d = plain(e.reflectMonthlyLog(YM));
  assert.strictEqual(d.classes.reduce((n, c) => n + c.fresh, 0) + d.otherFresh, 0);
  assert.strictEqual(d.updatedTimes, 2);
  // メニューからの更新も同じ処理で、回数に入る
  e.rebuildLogFromInput();
  assert.match(e.alerts.pop(), /縦持ちログを更新しました/);
  assert.strictEqual(plain(e.getMonthlyWork(YM)).updatedTimes, 3);
  assert(e.writes.every(w => w[0] === LOG), 'ログ以外のシートには書かない');
}
// ログの年月が日付になっていても、番号が 0 始まりでも同じ記録とみなす
{
  const e = world();
  const [y, m] = PREV.split('-').map(Number);
  Object.assign(e.sheets[LOG].grid[1], { 0: '0001', 1: new Date(y, m - 1, 1) });
  assert.strictEqual(plain(e.getMonthlyWork(YM)).otherFresh, 0);
}
// ログのシートがまだ無くても開ける
{
  const e = world({ noLog: true });
  assert.strictEqual(plain(e.getMonthlyWork(YM)).otherFresh, 5);
}

// ---- 重複があれば、開くときも反映するときもログに触らない ----
{
  const e = world();
  e.sheets[A].grid.push(['1', '海 そら', 'ミモザ1', 1, 1, 1, 1]);
  assert.throws(() => e.getMonthlyWork(YM), /重複/);
  assert.throws(() => e.reflectMonthlyLog(YM), /反映できませんでした/);
  assert.strictEqual(e.writes.length, 0);
}

// ---- 今月は測らない ----
{
  const e = world();
  let d = plain(e.setMonthlySkip(YM, '4', true));
  assert.deepStrictEqual(nums(of(d, 'ラベンダー')), [2, 0, 0, 1, 1]);
  e.setMonthlySkip(YM, '4', true);
  assert.deepStrictEqual(JSON.parse(e.props['MONTHLY_WORK_' + YM]).skip, ['4'], '二重に残さない');
  assert.deepStrictEqual(nums(of(plain(e.getMonthlyWork(PREV)), 'ラベンダー')), [2, 1, 0, 0, 1], 'ほかの月には効かない');
  // 測ったら、印が残っていても入力済みになる
  Object.assign(e.sheets[B].grid[2], { 5: 70.5, 6: 8.1 });
  assert.deepStrictEqual(nums(of(plain(e.getMonthlyWork(YM)), 'ラベンダー')), [2, 0, 1, 0, 1]);
  e.setMonthlySkip(YM, '4', false);
  assert.deepStrictEqual(JSON.parse(e.props['MONTHLY_WORK_' + YM]).skip, []);
  assert.throws(() => e.setMonthlySkip(YM, '99', true), /見つかりません/);
  assert.strictEqual(e.writes.length, 0);
}

// ---- わんぱくランチの取り込み済み。あとで値が変わったら知らせる ----
{
  const e = world();
  let d = plain(e.setMonthlyLunchDone(YM, true));
  assert(d.lunch.doneAt && !d.lunch.changed);
  e.reflectMonthlyLog(YM);
  assert.strictEqual(plain(e.getMonthlyWork(YM)).lunch.changed, false, '反映しただけでは変わらない');
  e.sheets[A].grid[3][6] = 14.3;
  assert.strictEqual(plain(e.getMonthlyWork(YM)).lunch.changed, true);
  assert.deepStrictEqual(plain(e.setMonthlyLunchDone(YM, false)).lunch, { doneAt: '', changed: false });
}

// ---- この値で正しい: 身長・体重チェックの控えに残り、次から出ない ----
{
  const e = world();
  const key = plain(e.getMonthlyWork(YM)).check.items[0].key;
  assert.strictEqual(plain(e.confirmMonthlyValue(YM, key)).check.items.length, 0);
  assert.deepStrictEqual(e.sheets['身長・体重_確認済み'].grid[1].slice(0, 4), ['3', YM, '身長', '985']);
  assert.throws(() => e.confirmMonthlyValue(YM, key), /値が変わっています/);
  // 読めない値は確認済みにできず、クラスの一覧にも出る
  e.sheets[A].grid[2][5] = '100.5cm';
  const d = plain(e.getMonthlyWork(YM)), x = d.check.items.find(i => i.name === '海そら');
  assert.strictEqual(x.canConfirm, false);
  assert.strictEqual(of(d, 'ミモザ1').kids[0].note, '身長が数字として読めません');
  assert.throws(() => e.confirmMonthlyValue(YM, x.key), /読めない値/);
}

// ---- その月の列が無いシート ----
{
  const e = world();
  e.sheets[B].grid.forEach(r => r.splice(5));
  const d = plain(e.getMonthlyWork(YM));
  assert.deepStrictEqual(d.noColumn, [B]);
  assert.strictEqual(of(d, 'ラベンダー').kids[0].note, 'この月の列がまだありません');
}

// ---- セルを開く: 入力シートだけ ----
{
  const active = [];
  const e = world();
  const ss = e.getSS_();
  ss.setActiveSheet = s => active.push(s.getName());
  e.showMonthlyCell(A, 'G4');
  assert.deepStrictEqual([active, e.sheets[A].activated], [[A], 'G4']);
  assert.throws(() => e.showMonthlyCell('園児マスター', 'A1'), /見つかりません/);
  assert.throws(() => e.showMonthlyCell(A, 'A1:Z9'), /見つかりません/);
}

// ---- 月の指定・バックアップ・管理者 ----
{
  assert.throws(() => world().getMonthlyWork('2000-01'), /今月と先月/);
  assert.strictEqual(plain(world().getMonthlyWork(YM)).backup.on, false);
  assert.strictEqual(plain(world({ props: { BACKUP_TRIGGER_ID: 't' } }).getMonthlyWork(YM)).backup.on, true);
  const e = world();
  e.openMonthlyDialog();
  assert.deepStrictEqual(e.dialogs, ['毎月の作業']);
}
for (const email of ['', 'staff@example.com']) {
  const e = world({ email });
  for (const fn of ['openMonthlyDialog', 'getMonthlyWork', 'reflectMonthlyLog', 'setMonthlySkip', 'setMonthlyLunchDone', 'confirmMonthlyValue', 'showMonthlyCell']) {
    assert.throws(() => e[fn](YM, '1', true), /(取得できません|管理者のみ)/, fn);
  }
  assert.strictEqual(e.writes.length, 0);
  assert.deepStrictEqual(e.props, {});
}

// ---- メニュー: 上のバーには1つだけ。前からある項目は全部残っている ----
{
  const made = [];
  const menu = name => { const m = { name, items: [], subs: [], addItem(t, f) { m.items.push([t, f]); return m; }, addSeparator() { return m; }, addSubMenu(s) { m.subs.push(s); return m; }, addToUi() { made.push(m); } }; return m; };
  const e = makeEnv({ extra: { SpreadsheetApp: { getUi: () => ({ createMenu: menu }) } } });
  e.onOpen();
  assert.deepStrictEqual(made.map(m => m.name), ['📏 成長記録']);
  assert.deepStrictEqual(made[0].items, [['毎月の作業', 'openMonthlyDialog'], ['発育の見守りリスト', 'openGrowthWatchDialog']]);
  assert.deepStrictEqual(made[0].subs.map(s => [s.name, s.items.length]),
    [['📋 管理', 9], ['🌱 新入園', 2], ['🎓 卒園児', 2], ['👪 兄弟管理', 4], ['★年度更新管理', 2], ['★整列', 2], ['💾 バックアップ', 2]]);
  made[0].subs.forEach(s => s.items.forEach(([t, f]) => assert.strictEqual(typeof e[f], 'function', t)));
}

// ---- 画面 HTML ----
{
  const html = fs.readFileSync(path.join(__dirname, '..', 'monthly-dialog.html'), 'utf8');
  assert(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|<\?/.test(html));
  assert(!/token|parent_url|QRコード/.test(html));
  const called = [...html.matchAll(/(?:call|run)\('(\w+)'/g)].map(m => m[1]);
  assert(called.length >= 9);
  called.forEach(fn => assert(new RegExp(`^function ${fn}\\(`, 'm').test(SRC), fn));
}

console.log('monthly: all tests passed');
