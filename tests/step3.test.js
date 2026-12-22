// Step 3 のテスト（上限撤廃・兄弟グループ管理）: node tests/step3.test.js
const assert = require('assert');
const { makeEnv } = require('./gas-mock');

const H = ['child_id', 'name', 'class', 'birthday', 'gender', 'token', 'parent_url', '在園／卒園',
  'sibling_name_1', 'sibling_token_1', 'sibling_name_2', 'sibling_token_2', 'QRコード', 'QRコードURL',
  'Merged Doc ID - 成長', 'Merged Doc URL - 成長', 'Link to merged Doc - 成長', 'Document Merge Status - 成長', 'family_id'];
const FCOL = 19; // family_id（S列、1始まり）
const row = (cid, name, fid = '', status = '', tok = 't' + cid) =>
  [cid, name, 'ばら', '2020-01-0' + (Number(cid) % 9 + 1), '男', tok, 'https://x/exec?t=' + tok, status,
    '旧名', 'old', '', '', '', 'https://qr/' + tok, 'doc', 'url', 'link', 'done', fid];
function master() {
  return [H,
    row('1', '山田 太郎', 'F0001'),
    row('2', '山田 花子', 'F0001'),
    row('3', '佐藤 一', 'F0002'),
    row('4', '佐藤 二', 'F0002'),
    row('5', '佐藤 三', 'F0002'),
    row('6', '鈴木 六'),
    row('7', '鈴木 七'),
    row('8', '田中 八', '', '卒園'),
    row('9', '田中 九'),
    row('10', '高橋 十'),
  ];
}
const env = (grid = master(), opts = {}) => makeEnv({ email: 'owner@example.com', props: { FAMILY_ID_SEQ: '2' }, ...opts, sheets: { '園児マスター': grid } });
const fam = e => e.sheets['園児マスター'].grid.slice(1).map(r => r[e.sheets['園児マスター'].grid[0].indexOf('family_id')]);
const masterWrites = (e, from) => e.writes.slice(from).filter(w => w[0] === '園児マスター');
function save(e, changes) {
  const d = e.getFamilyManagerData();
  return e.saveFamilyManagerChanges({ fingerprint: d.fingerprint, changes });
}

// ---- validateFamilies_: 4人・5人以上はエラーにしない（5人以上は注意）、1人組はエラー ----
{
  const g = master();
  ['6', '7'].forEach(c => { g[Number(c)][18] = 'F0002'; });       // F0002 を5人に
  g[9][18] = 'F0003';                                              // 1人だけ
  const e = env(g);
  const V = e.validateFamilies_(e.readMasterRows_().rows);
  assert.deepStrictEqual(V.errors, ['1人だけの family_id: F0003（9 田中九）']);
  assert.strictEqual(V.warnings.length, 1);
  assert.match(V.warnings[0], /5人以上の family_id: F0002（5人/);
  g[8][18] = 'F0002'; g[9][18] = '';                               // 6人でも注意のみ
  const V2 = e.validateFamilies_(e.readMasterRows_().rows);
  assert.deepStrictEqual(V2.errors, []);
  assert.match(V2.warnings[0], /F0002（6人/);
  g[6][18] = ''; g[7][18] = ''; g[8][18] = '';
  g[10][18] = 'F0002';                                             // 4人
  const V3 = e.validateFamilies_(e.readMasterRows_().rows);
  assert.deepStrictEqual([V3.errors, V3.warnings], [[], []], '4人は問題なし');
}

// ---- getFamilyManagerData: token / parent_url / QRコードURL / AutoCrat 列を返さない ----
{
  const e = env();
  const d = e.getFamilyManagerData();
  assert.strictEqual(d.rows.length, 10);
  assert.deepStrictEqual(Object.keys(d.rows[0]).sort(), ['birthday', 'cid', 'cls', 'family', 'graduated', 'name']);
  assert.deepStrictEqual(d.rows[0], { cid: '1', name: '山田太郎', cls: 'ばら', birthday: '2020-01-02', graduated: false, family: 'F0001' });
  assert.strictEqual(d.rows[7].graduated, true);
  const json = JSON.stringify(d);
  ['t1', 'exec?t=', 'https://qr', 'doc', 'link', 'done', 'old', '旧名'].forEach(s => assert(!json.includes(s), '送らない: ' + s));
  assert.deepStrictEqual([d.errors, d.warnings], [[], []]);
}

// ---- 新しい組を作る（FAMILY_ID_SEQ を更新、'@' 書式、family_id 列だけに書く） ----
{
  const e = env();
  const w0 = e.writes.length;
  const res = save(e, [{ cid: '6', familyRef: 'NEW_1' }, { cid: '7', familyRef: 'NEW_1' }, { cid: '9', familyRef: 'NEW_2' }, { cid: '10', familyRef: 'NEW_2' }]);
  assert.strictEqual(res.message, '保存しました（変更 4件）');
  assert.deepStrictEqual(res.issued, ['F0003', 'F0004']);
  assert.deepStrictEqual(fam(e), ['F0001', 'F0001', 'F0002', 'F0002', 'F0002', 'F0003', 'F0003', '', 'F0004', 'F0004']);
  assert.strictEqual(e.props.FAMILY_ID_SEQ, '4');
  const ws = masterWrites(e, w0);
  assert.strictEqual(ws.length, 4);
  assert(ws.every(w => w[2] === FCOL), 'family_id 列だけに書く（M〜R列・sibling 列には書かない）');
  const fm = e.sheets['園児マスター'].formats;
  assert.deepStrictEqual(fm.map(f => [f[0], f[1], f[4]]), [[7, FCOL, '@'], [8, FCOL, '@'], [10, FCOL, '@'], [11, FCOL, '@']]);
  assert(!e.writes.slice(w0).some(w => w[0] === '園児マスター' && w[2] >= 9 && w[2] <= 18));
}

// ---- 欠番を再利用しない（SEQ が大きければそこから） ----
{
  const e = env(master(), { props: { FAMILY_ID_SEQ: '7' } });
  const res = save(e, [{ cid: '6', familyRef: 'NEW_1' }, { cid: '7', familyRef: 'NEW_1' }]);
  assert.deepStrictEqual(res.issued, ['F0008']);
}

// ---- 既存の組に追加・5人以上の組も保存できる ----
{
  const e = env();
  const res = save(e, [{ cid: '6', familyRef: 'F0002' }, { cid: '7', familyRef: 'F0002' }, { cid: '8', familyRef: 'F0002' }]);
  assert.strictEqual(res.changed, 3);
  assert.deepStrictEqual(fam(e).filter(f => f === 'F0002').length, 6, '卒園児を含めて6人の組');
  assert.strictEqual(e.props.FAMILY_ID_SEQ, '2', '既存の組への追加では番号を発行しない');
}

// ---- 統合（F0001 と F0002 をまとめて F0001 に） ----
{
  const e = env();
  save(e, [{ cid: '3', familyRef: 'F0001' }, { cid: '4', familyRef: 'F0001' }, { cid: '5', familyRef: 'F0001' }]);
  assert.deepStrictEqual(fam(e).slice(0, 5), ['F0001', 'F0001', 'F0001', 'F0001', 'F0001']);
  assert.match(e.getFamilyManagerData().warnings.join(), /5人以上の family_id: F0001/);
}

// ---- 解除: 2人組を2人とも外す、1人だけ残るとエラーで止める ----
{
  const e = env();
  assert.throws(() => save(e, [{ cid: '1', familyRef: '' }]), /1人だけの family_id: F0001/);
  assert.deepStrictEqual(fam(e).slice(0, 2), ['F0001', 'F0001'], 'エラー時は書かない');
  assert.strictEqual(e.props.FAMILY_ID_SEQ, '2');
  // 画面で「残りの1人も外す」を確認した後の保存
  const res = save(e, [{ cid: '1', familyRef: '' }, { cid: '2', familyRef: '' }]);
  assert.strictEqual(res.changed, 2);
  assert.deepStrictEqual(fam(e).slice(0, 2), ['', '']);
  // 3人組から1人抜くのは OK
  save(e, [{ cid: '5', familyRef: '' }]);
  assert.deepStrictEqual(fam(e).slice(2, 5), ['F0002', 'F0002', '']);
}

// ---- 1人だけの新しい組・引き抜きで1人残る組はエラー ----
{
  const e = env();
  assert.throws(() => save(e, [{ cid: '6', familyRef: 'NEW_1' }]), /新しい組 NEW_1 が1人だけ/);
  assert.throws(() => save(e, [{ cid: '1', familyRef: 'NEW_1' }, { cid: '6', familyRef: 'NEW_1' }]), /1人だけの family_id: F0001/);
  assert.strictEqual(e.props.FAMILY_ID_SEQ, '2', 'エラー時は番号を発行しない');
  // 引き抜きで残る1人も外した保存は通る
  const res = save(e, [{ cid: '1', familyRef: 'NEW_1' }, { cid: '6', familyRef: 'NEW_1' }, { cid: '2', familyRef: '' }]);
  assert.deepStrictEqual(res.issued, ['F0003']);
  assert.deepStrictEqual(fam(e).slice(0, 6), ['F0003', '', 'F0002', 'F0002', 'F0002', 'F0003']);
}

// ---- 入力の検証: 未知の child_id・形式不正・存在しない family_id・重複・形の不正 ----
{
  const e = env();
  assert.throws(() => save(e, [{ cid: '404', familyRef: 'F0001' }]), /園児マスターにない child_id です: 404/);
  assert.throws(() => save(e, [{ cid: '6', familyRef: 'f1' }]), /形式が正しくありません/);
  assert.throws(() => save(e, [{ cid: '6', familyRef: 'F0099' }]), /F0099 は園児マスターにありません/);
  assert.throws(() => save(e, [{ cid: '6', familyRef: 'F0001' }, { cid: '6', familyRef: 'F0002' }]), /同じ child_id の変更が2つ/);
  assert.throws(() => save(e, [{ cid: '6', familyRef: 7 }]), /指定が正しくありません/);
  assert.throws(() => save(e, [{ cid: '6', familyRef: 'NEW_x' }]), /形式が正しくありません/);
  assert.throws(() => e.saveFamilyManagerChanges(null), /正しくありません/);
  assert.throws(() => e.saveFamilyManagerChanges({ fingerprint: 'x' }), /正しくありません/);
  assert.deepStrictEqual(fam(e), master().slice(1).map(r => r[18]), '何も書いていない');
  // child_id は先頭 0 を無視して照合
  save(e, [{ cid: '006', familyRef: 'F0001' }]);
  assert.strictEqual(fam(e)[5], 'F0001');
}

// ---- 指紋が違えば保存しない ----
{
  const e = env();
  const d = e.getFamilyManagerData();
  e.sheets['園児マスター'].grid[6][18] = 'F0001';   // 画面を開いた後に誰かが変更
  const w0 = e.writes.length;
  assert.throws(() => e.saveFamilyManagerChanges({ fingerprint: d.fingerprint, changes: [{ cid: '7', familyRef: 'F0001' }] }), /変更されました/);
  assert.strictEqual(masterWrites(e, w0).length, 0);
}

// ---- 園児マスターにもともとエラーがあると保存しない（表記ゆれ） ----
{
  const g = master();
  g[9][18] = 'f3'; g[10][18] = 'f3';
  const e = env(g);
  assert.match(e.getFamilyManagerData().errors.join(), /表記ゆれ/);
  assert.throws(() => save(e, [{ cid: '6', familyRef: 'F0001' }]), /表記ゆれ/);
}

// ---- sibling_* 列を削除済みの園児マスターでも動く ----
{
  const HS = H.filter(h => !h.startsWith('sibling_'));
  const g = master().map((r, i) => (i === 0 ? HS : r.filter((_, j) => j < 8 || j > 11)));
  const e = env(g);
  const fcol = HS.indexOf('family_id') + 1;
  const d = e.getFamilyManagerData();
  assert.deepStrictEqual(d.errors, []);
  const w0 = e.writes.length;
  e.saveFamilyManagerChanges({ fingerprint: d.fingerprint, changes: [{ cid: '6', familyRef: 'NEW_1' }, { cid: '7', familyRef: 'NEW_1' }] });
  assert(masterWrites(e, w0).every(w => w[2] === fcol));
  assert.deepStrictEqual(fam(e).slice(5, 7), ['F0003', 'F0003']);
  assert.deepStrictEqual(e.collectIntegrityIssues_().filter(x => x.kind.startsWith('兄弟')), []);
}

// ---- family_id 列が無いときは分かるエラー ----
{
  const g = master().map(r => r.slice(0, 18));
  const e = env(g);
  assert.throws(() => e.getFamilyManagerData(), /family_id 列がありません/);
}

// ---- 公開関数は管理者のみ ----
for (const email of ['', 'staff@example.com']) {
  const e = env(master(), { email });
  for (const fn of ['openFamilyManagerDialog', 'getFamilyManagerData', 'saveFamilyManagerChanges']) {
    assert.throws(() => e[fn]({ fingerprint: 'x', changes: [] }), /(取得できません|管理者のみ)/, fn);
  }
}
{
  const e = env();
  e.openFamilyManagerDialog();
  assert.deepStrictEqual(e.dialogs, ['兄弟グループ管理']);
}

// ---- メニュー: 兄弟グループ管理と確認用メニューだけ ----
{
  const { SRC } = require('./gas-mock');
  const menu = SRC.slice(SRC.indexOf("createMenu('👪 兄弟管理')"), SRC.indexOf('.addToUi()', SRC.indexOf("createMenu('👪 兄弟管理')")));
  assert.deepStrictEqual([...menu.matchAll(/addItem\('[^']+', '([^']+)'\)/g)].map(m => m[1]),
    ['openFamilyManagerDialog', 'saveSiblingSnapshot', 'compareSiblingSnapshot', 'verifyFamilyIdSiblings']);
}

// ---- 画面 HTML: innerHTML を使わない、token 系の名前を扱わない ----
{
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'family-manager.html'), 'utf8');
  assert(!/innerHTML|insertAdjacentHTML|document\.write/.test(html));
  assert(!/token|parent_url|QRコードURL/.test(html.replace(/token などは届かない/, '')));
  assert(/saveFamilyManagerChanges/.test(html) && /getFamilyManagerData/.test(html));
}

console.log('step3: all tests passed');
