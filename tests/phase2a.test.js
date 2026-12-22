// フェーズ2 PR-A のテスト: node tests/phase2a.test.js
const assert = require('assert');
const { makeEnv } = require('./gas-mock');

const H = ['child_id', 'name', 'class', 'birthday', 'gender', 'token', 'parent_url', '在園／卒園',
  'sibling_name_1', 'sibling_token_1', 'sibling_name_2', 'sibling_token_2', 'QRコード', 'QRコードURL',
  'Merged Doc ID - 成長', 'Merged Doc URL - 成長', 'Link to merged Doc - 成長', 'Document Merge Status - 成長'];
const row = (cid, name, cls, bd, tok, sibs = [], status = '') => {
  const r = [cid, name, cls, bd, '男', tok, 'https://x/exec?t=' + tok, status, '', '', '', '', '', 'qr', 'd', 'u', 'l', 's'];
  sibs.forEach((s, i) => { r[8 + i * 2] = s[0]; r[9 + i * 2] = s[1]; });
  return r;
};
function baseMaster() {
  return [H,
    row('1', '山田 太郎', 'ばら', '2020-05-01', 't1', [['花子', 't2']]),
    row('2', '山田 花子', 'もも', '2022-06-01', 't2', [['太郎', 't1']]),
    row('3', '佐藤 一', 'ばら', '2019-04-10', 't3', [['二', 't4'], ['三', 't5']]),
    row('4', '佐藤 二', 'もも', '2021-04-10', 't4', [['一', 't3'], ['三', 't5']]),
    row('5', '佐藤 三', 'ベリー', '2024-04-10', 't5', [['一', 't3'], ['二', 't4']]),
    row('6', '\u200e鈴木 六', 'もも', '2022-01-01', 't6'),
    row('7', '田中 七', '', '2018-04-05', 't7', [['八', 't8']], '卒園'),
    row('8', '田中 八', 'ばら', '2020-08-08', 't8', [['七', 't7']]),
  ];
}
const env = (opts = {}) => makeEnv({ email: 'owner@example.com', ...opts, sheets: { '園児マスター': baseMaster(), ...(opts.sheets || {}) } });
const masterGrid = e => e.sheets['園児マスター'].grid;
const colOf = (e, name) => masterGrid(e)[0].indexOf(name);

// ---- family_id の検証（表記ゆれ・1人はエラー、4人は問題なし、5人以上は注意） ----
// （family_id の初期付与・sibling 列の再計算は Step 3 で廃止。兄弟グループ管理は tests/step3.test.js）
{
  const e = env();
  const g = masterGrid(e);
  g[0].push('family_id');
  ['F0001', 'f1', 'F0002', 'F0002', 'F0002', 'F0002', 'F0003', ''].forEach((v, i) => { g[i + 1][18] = v; });
  const V = e.validateFamilies_(e.readMasterRows_().rows);
  const msg = V.errors.join('\n');
  assert.match(msg, /表記ゆれ.*「f1」 → 「F0001」/);
  assert.match(msg, /1人だけの family_id: F0001/);
  assert.match(msg, /1人だけの family_id: F0003/);
  assert.doesNotMatch(msg, /F0002/, '4人の組はエラーにしない');
  assert.deepStrictEqual(V.warnings, []);
  assert.deepStrictEqual(e.checkFamilyId_('Ｆ００１２'), { ok: false, suggestion: 'F0012' });
  assert.deepStrictEqual(e.checkFamilyId_(' F0012'), { ok: false, suggestion: 'F0012' });
  assert.strictEqual(e.readMasterRows_().rows[0].sib, undefined, 'readMasterRows_ は sibling 列を読まない');
}

// ---- 管理者チェック ----
for (const email of ['', 'staff@example.com']) {
  const e = env({ email });
  for (const fn of ['saveSiblingSnapshot', 'compareSiblingSnapshot', 'verifyFamilyIdSiblings', 'runIntegrityCheck', 'protectInputKeyColumns']) {
    assert.throws(() => e[fn]('x'), /(取得できません|管理者のみ)/, fn);
  }
}

// ---- 廃止した関数・定数が残っていない ----
{
  const e = env();
  for (const fn of ['previewFamilyIdInit', 'applyFamilyIdInit', 'openFamilyIdInitDialog', 'previewSiblingSync', 'applySiblingSync',
    'openSiblingSyncDialog', 'planSiblingSync_', 'writeSiblingChanges_', 'readSiblingLinks_', 'planFamilyIdInit_']) {
    assert.strictEqual(e[fn], undefined, fn);
  }
  const { SRC } = require('./gas-mock');
  assert(!/MAX_FAMILY_SIZE|SIBLING_COLS/.test(SRC));
}

// ---- 入力シート: 判定・重複チェック ----
const inputHeader = ['child_id', 'name', 'class', '2026-04_h', '2026-04_w'];
{
  const e = env({ sheets: {
    '入力_月次_ばら': [['ばら'], inputHeader, ['1', '山田 太郎', 'ばら', 100, 15], ['3', '佐藤 一', 'ばら', 110, 18]],
    '入力_月次_ばら のコピー': [['x'], inputHeader, ['1', '山田 太郎', 'ばら', 1, 1]],
    'ログ_縦持ち': [['child_id', 'ym', 'height', 'weight'], ['old', 'old', 1, 1]],
  } });
  assert.deepStrictEqual(e.getInputSheets_().map(s => s.getName()), ['入力_月次_ばら'], '「のコピー」は対象外');
  e.rebuildLogFromInput();
  assert.match(e.alerts.at(-1), /更新しました/);
  e.props.INPUT_SHEETS = '入力_月次_ばら, 入力_月次_ばら のコピー';
  assert.strictEqual(e.getInputSheets_().length, 2, 'INPUT_SHEETS があればそれだけ');
  e.rebuildLogFromInput();
  assert.match(e.alerts.at(-1), /シート横断の child_id 重複: 1（入力_月次_ばら 3行目 と 入力_月次_ばら のコピー 3行目）/);
  assert.match(e.alerts.at(-1), /ログは変更していません/);
  // INPUT_SHEETS に存在しないシート名があれば止める
  e.props.INPUT_SHEETS = '入力_月次_ばら, 入力_月次_ばらら, 入力_月次_もも';
  assert.throws(() => e.getInputSheets_(), /存在しないシート名があります: 入力_月次_ばらら、入力_月次_もも/);
  const logBefore = JSON.stringify(e.sheets['ログ_縦持ち'].grid);
  assert.throws(() => e.rebuildLogFromInput(), /存在しないシート名/);
  assert.strictEqual(JSON.stringify(e.sheets['ログ_縦持ち'].grid), logBefore);
}
{
  const e = env({ sheets: {
    '入力_月次_もも': [['もも'], inputHeader, ['2', '山田 花子', 'もも', 80, 10], ['002', '山田 花子', 'もも', '', '']],
    'ログ_縦持ち': [['child_id', 'ym', 'height', 'weight'], ['keep', '2026-01', 1, 1]],
  } });
  e.rebuildLogFromInput();
  assert.match(e.alerts.at(-1), /シート内の child_id 重複: 2（入力_月次_もも 3行目 と 入力_月次_もも 4行目）/);
  assert.strictEqual(e.sheets['ログ_縦持ち'].grid[1][0], 'keep');
}
{
  const e = env({ sheets: { '入力_月次_もも': [['もも'], [...inputHeader, '2026-04_h'], ['2', '山田 花子', 'もも', 80, 10, 81]] } });
  e.rebuildLogFromInput();
  assert.match(e.alerts.at(-1), /見出し重複: 入力_月次_もも の「2026-04_h」列が 2 個/);
}

// ---- 並べ替え: ラズベリーは対象外 ----
{
  const rasp = [['ラズベリー'], inputHeader, ['9', 'b', 'ラズベリー2', '', ''], ['5', 'a', 'ラズベリー1', '', '']];
  const e = env({ sheets: { '入力_月次_ラズベリー': rasp, '入力_月次_ばら': [['ばら'], inputHeader, ['8', 'x', 'ばら2', '', ''], ['1', 'y', 'ばら1', '', '']] } });
  e.sortInputSheets();
  assert.deepStrictEqual(rasp.slice(2).map(r => r[0]), ['9', '5'], 'ラズベリーの行は動かさない');
  assert.deepStrictEqual(e.sheets['入力_月次_ばら'].grid.slice(2).map(r => r[0]), ['1', '8']);
  assert.match(e.alerts.at(-1), /ラズベリー は行を動かさない/);
}

// ---- 名前・クラス同期（fillFormulas） ----
{
  const e = env({ sheets: { '入力_月次_ばら': [['ばら'], inputHeader, ['1', '旧名', '旧クラス', '', ''], ['999', '残す', '残す', '', ''], ['3', '佐藤 一', 'ばら', '', '']] } });
  e.fillFormulas();
  assert.match(e.alerts[0], /1 行の B・C列/);
  assert.match(e.alerts[0], /入力_月次_ばら 3行目 1: 氏名「旧名」→「山田 太郎」、クラス「旧クラス」→「ばら」/);
  const g = e.sheets['入力_月次_ばら'].grid;
  assert.deepStrictEqual(g[2].slice(0, 3), ['1', '山田 太郎', 'ばら']);
  assert.deepStrictEqual(g[3].slice(0, 3), ['999', '残す', '残す'], 'マスターに無い行は空にしない');
  assert(e.writes.every(w => w[0] !== '入力_月次_ばら' || w[2] === 2 || w[2] === 3), 'A列は書き換えない');
}

// ---- 整合性チェック ----
{
  const now = new Date();
  const FY = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const e = env({ sheets: {
    '所属_年度': [['child_id', 'fy', 'class'], ['1', FY, 'ばら'], ['2', FY, 'さくら'], ['3', FY, 'ばら'], ['4', FY, 'もも'], ['5', FY, 'ベリー'], ['8', FY, 'ばら'], ['6', FY - 1, 'もも']],
    '入力_月次_ばら': [['ばら'], inputHeader, ['1', '山田太郎', 'ばら', '', ''], ['6', '鈴木 六', 'もも', '', ''], ['404', '誰か', 'ばら', '', ''], ['3', '佐藤 壱', 'ばら', '', '']],
  } });
  const items = e.collectIntegrityIssues_();
  const kinds = items.map(x => x.kind + ':' + (x.cid || ''));
  assert(kinds.includes('A列のマスター不在:404'));
  assert(kinds.includes('氏名不一致:3'));
  assert(!kinds.includes('氏名不一致:1'), '空白の違いは不一致にしない');
  assert(!kinds.includes('氏名不一致:6'), 'U+200E の違いは不一致にしない');
  assert(kinds.includes('クラス不一致:2'));
  assert(kinds.includes('当年度の所属なし:6'));
  assert.strictEqual(e.formatBirthday_(new Date('2020-05-01T00:00:00+09:00')), '2020-05-01', 'スプレッドシートのタイムゾーンで書式化');
  assert(!kinds.includes('当年度の所属なし:7'), '卒園児は対象外');
  assert(!kinds.some(k => k.startsWith('兄弟')), 'family_id 列が無ければ兄弟の項目は出さない');
  e.runIntegrityCheck();
  assert.strictEqual(e.sheets['整合性チェック結果'].grid[0][0], '種別');
  assert(!JSON.stringify(e.sheets['整合性チェック結果'].grid).includes('"t1"'), '結果に token を書かない');
}

// 整合性チェック: (child_id, ym) 重複・園児マスターの child_id 重複
{
  const e = env({ sheets: { '入力_月次_ばら': [['ばら'], [...inputHeader, '2026-04_h'], ['1', '山田 太郎', 'ばら', 100, 15, 101]] } });
  masterGrid(e).push(row('001', '山田 太郎2', 'ばら', '2020-05-01', 't99'));
  const details = e.collectIntegrityIssues_().filter(x => x.kind === '重複').map(x => x.detail).join('\n');
  assert.match(details, /見出し重複/);
  assert.match(details, /園児マスターの child_id 重複（2行目 と 10行目）/);
}
{
  const e = env({ sheets: {
    '入力_月次_ばら': [['ばら'], inputHeader, ['1', '山田 太郎', 'ばら', 100, 15]],
    '入力_月次_もも': [['もも'], ['child_id', 'name', 'class', '2026-05_h', '2026-05_w', '2026-04_h', '2026-04_w'], ['2', '山田 花子', 'もも', '', '', 80, 10]],
  } });
  assert.deepStrictEqual(e.collectIntegrityIssues_().filter(x => /ym/.test(x.detail)), []);
  e.sheets['入力_月次_もも'].grid[2][0] = '1';
  const d = e.collectIntegrityIssues_().filter(x => x.kind === '重複').map(x => x.detail).join('\n');
  assert.match(d, /\(child_id, ym\) 重複: 1 2026-04/);
}

// 整合性チェック: family_id（エラー・5人以上は注意）。sibling_* 列が無い園児マスターでも動く
{
  const HS = H.filter(h => !h.startsWith('sibling_')).concat(['family_id']);
  const r = (cid, name, tok, fid) => [cid, name, 'ばら', '2020-01-01', '男', tok, 'u', '', '', 'qr', 'd', 'u', 'l', 's', fid];
  const grid = [HS, r('1', 'A', 't1', 'F0001'), r('2', 'B', 't2', 'F0001'), r('3', 'C', 't3', 'F0001'), r('4', 'D', 't4', 'F0001'), r('5', 'E', '', 'F0001'),
    r('6', 'F', 't6', 'F0002'), r('7', 'G', 't7', 'f3')];
  const e = makeEnv({ email: 'owner@example.com', sheets: { '園児マスター': grid } });
  const items = e.collectIntegrityIssues_();
  const fam = items.filter(x => x.kind.startsWith('兄弟')).map(x => x.kind + ':' + x.detail).join('\n');
  assert.match(fam, /兄弟（注意）:5人以上の family_id: F0001（5人/);
  assert.match(fam, /兄弟（注意）:token が空の園児が組に入っています/);
  assert.match(fam, /兄弟（family_id）:1人だけの family_id: F0002/);
  assert.match(fam, /兄弟（family_id）:family_id の表記ゆれ/);
  assert.doesNotMatch(fam, /sibling|未反映/);
}

// ---- 入力シートA〜C列の保護 ----
{
  const e = env({ props: { ADMIN_EMAILS: 'owner@example.com,admin2@example.com' }, sheets: { '入力_月次_ばら': [['ばら'], inputHeader] } });
  const sh = e.sheets['入力_月次_ばら'];
  const other = sh.getRange('D:D').protect().setDescription('職員が作った別の保護');
  const oldOurs = sh.getRange('A:C').protect().setDescription('入力シートA〜C列保護（child_id・氏名・クラス）');
  e.protectInputKeyColumns();
  const ours = sh.getProtections('RANGE').filter(p => p.desc.startsWith('入力シートA〜C列保護'));
  assert.strictEqual(ours.length, 1);
  assert.notStrictEqual(ours[0], oldOurs, '古い保護は差し替え');
  assert.deepStrictEqual(ours[0].editors.sort(), ['admin2@example.com', 'owner@example.com']);
  assert(sh.getProtections('RANGE').includes(other), '他の保護には触れない');
  // 失敗時は元の保護を残す
  const e2 = env({ sheets: { '入力_月次_ばら': [['ばら'], inputHeader] } });
  const sh2 = e2.sheets['入力_月次_ばら'];
  const keep = sh2.getRange('A:C').protect().setDescription('入力シートA〜C列保護（child_id・氏名・クラス）');
  const origProtect = sh2.getRange;
  sh2.getRange = (r, ...rest) => { const x = origProtect(r, ...rest); if (r === 'A:C') { const op = x.protect; x.protect = () => { const p = op(); p.failAdd = true; return p; }; } return x; };
  assert.throws(() => e2.protectInputKeyColumns(), /元の保護は残っています/);
  assert.deepStrictEqual(sh2.getProtections('RANGE'), [keep]);
  // 警告のみモード
  const e3 = env({ props: { INPUT_KEY_PROTECT_MODE: 'warning' }, sheets: { '入力_月次_ばら': [['ばら'], inputHeader] } });
  e3.protectInputKeyColumns();
  assert.strictEqual(e3.sheets['入力_月次_ばら'].getProtections('RANGE')[0].warning, true);
}

console.log('phase2a: all tests passed');
