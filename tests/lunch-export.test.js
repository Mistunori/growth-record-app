// わんぱくランチへの身長・体重の取り込みのテスト（園児はすべて架空）: node tests/lunch-export.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./gas-mock');
const { makeXls, childrenXls, measureXls } = require('./xls-fixture');

const html = fs.readFileSync(path.join(__dirname, '..', 'lunch-export-dialog.html'), 'utf8');
const lib = new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1] +
  '\nreturn { parseLunchXls, fillLunchXls, matchLunchChildren, planLunchFill, kanaTail, lastDay, unregisteredChildren };')();
const plain = x => JSON.parse(JSON.stringify(x));

const KIDS = [
  { id: 701, name: 'しいのみはなこ', gender: '女', birthday: '2022-05-10', cls: 'ミモザ1' },
  { id: 702, name: 'もりのたろう', gender: '男', birthday: '2022-08-03', cls: 'ミモザ1' },
  { id: 703, name: 'かわべはる', gender: '男', birthday: '2025-07-01', cls: 'ラベンダー' },
  { id: 704, name: 'かわべふう', gender: '男', birthday: '2025-07-01', cls: 'ラベンダー' },
  { id: 705, name: 'うみのそら', gender: '男', birthday: '2025-08-09', cls: 'ラベンダー' },
  { id: 706, name: 'やまねりく', gender: '男', birthday: '2025-09-09', cls: 'ラベンダー' },
];
const child = (child_id, name, cls, birthday, gender, graduated = false) => ({ child_id, name, class: cls, birthday, gender, graduated });
const CHILDREN = [
  child('10', '椎実はなこ', 'ミモザ1', '2022-05-10', '女'),
  child('11', '森野太郎', 'ミモザ1', '2022-08-03', '男'),
  child('12', '川辺ふう', 'ラベンダー', '2025-07-01', '男'),
  child('13', '川辺はる', 'ラベンダー', '2025-07-01', '男'),
  child('14', '海野そら', 'ラベンダー', '2025-08-09', '女'), // 性別が食い違う
  child('15', '卒園 りく', 'ラベンダー', '2025-09-09', '男', true),
];

// ---- Excel を読む（共有文字列が分かれていても、数値の形式が違っても同じ） ----
for (const opts of [{}, { split: true }, { number: true }]) {
  const c = lib.parseLunchXls(childrenXls(KIDS, opts));
  assert.strictEqual(c.kind, 'children');
  assert.deepStrictEqual(c.rows.map(r => ({ id: Number(r.id), name: r.name, gender: r.gender, birthday: r.birthday, cls: r.cls })), KIDS);
  const m = lib.parseLunchXls(measureXls(KIDS, opts));
  assert.strictEqual(m.kind, 'measure');
  assert.deepStrictEqual(m.classes, ['ミモザ1', 'ラベンダー']);
  assert.deepStrictEqual(m.rows.map(r => r.name), KIDS.map(k => k.name));
}

// ---- 記入: 対象の園児の日付・身長・体重だけが変わり、ほかは1バイトも変わらない ----
for (const opts of [{}, { number: true }]) {
  const src = measureXls(KIDS, opts), before = Buffer.from(src);
  const m = lib.parseLunchXls(src);
  const out = lib.fillLunchXls(m, [{ row: m.rows[0], date: '2026-12-15', h: 101.7, w: 15.85 }, { row: m.rows[4], date: '2026-12-15', h: 70, w: 8.3 }]);
  assert(before.equals(Buffer.from(src)), '元のデータは変えない');
  assert.strictEqual(out.length, src.length);
  const r = lib.parseLunchXls(out).rows;
  assert.deepStrictEqual(r.map(x => [x.cells.date.v, x.cells.h.v, x.cells.w.v]), [
    [46371, 101.7, 15.85], [46380, 0, 0], [46380, 0, 0], [46380, 0, 0], [46371, 70, 8.3], [46380, 0, 0]]);
  assert.deepStrictEqual(r.map(x => [x.id, x.name, x.gender, x.cls]), m.rows.map(x => [x.id, x.name, x.gender, x.cls]));
  let diff = 0;
  out.forEach((b, i) => { if (b !== src[i]) diff++; });
  assert(diff > 0 && diff <= 2 * 3 * 8);
}

// ---- 違うファイルは断る ----
{
  assert.throws(() => lib.parseLunchXls(new Uint8Array(Buffer.from('PK\x03\x04' + 'x'.repeat(600)))), /外部ツールで出力したExcel/);
  assert.throws(() => lib.parseLunchXls(new Uint8Array(3)), /外部ツールで出力したExcel/);
  assert.throws(() => lib.parseLunchXls(makeXls([{ name: 'Sheet1', rows: [['a', 'b'], [1, 2]] }])), /ではないようです/);
  assert.throws(() => lib.parseLunchXls(measureXls([KIDS[0], KIDS[0]])), /同じ園児ID/);
  assert.throws(() => lib.parseLunchXls(measureXls(KIDS).subarray(0, 2000)));
  const m = lib.parseLunchXls(measureXls(KIDS));
  delete m.rows[0].cells.h;
  assert.throws(() => lib.fillLunchXls(m, [{ row: m.rows[0], date: '2026-12-15', h: 1, w: 1 }]), /欄が空/);
}

// ---- 対応付け ----
const rowsOf = kids => kids.map(k => ({ ...k, id: String(k.id) }));
const brief = ms => ms.map(m => [m.row.id, m.child_id, m.state, m.diff.join()]);
{
  assert.strictEqual(lib.kanaTail('椎実 はなこ'), 'はなこ');
  assert.strictEqual(lib.kanaTail('森野太郎'), '');
  assert.strictEqual(lib.kanaTail('スミス　アン'), 'すみすあん');
  // 双子は名で区別する。名が漢字だけなら生年月日・性別・クラスで決める。違いがあれば確認。卒園児とは結び付けない
  assert.deepStrictEqual(brief(lib.matchLunchChildren(rowsOf(KIDS), CHILDREN, [])), [
    ['701', '10', 'auto', ''], ['702', '11', 'auto', ''], ['703', '13', 'auto', ''], ['704', '12', 'auto', ''],
    ['705', '14', 'check', 'gender'], ['706', '', 'none', '']]);
  // 名が漢字だけの双子は決められない
  const kanji = CHILDREN.map(c => (c.child_id === '12' ? { ...c, name: '川辺風' } : c.child_id === '13' ? { ...c, name: '川辺春' } : c));
  assert.deepStrictEqual(brief(lib.matchLunchChildren(rowsOf(KIDS), kanji, [])).slice(2, 4), [['703', '', 'none', ''], ['704', '', 'none', '']]);
  // 対応表が優先
  assert.deepStrictEqual(brief(lib.matchLunchChildren(rowsOf(KIDS.slice(0, 2)), CHILDREN, [{ lunch_id: '701', child_id: '11' }])),
    [['701', '11', 'saved', ''], ['702', '', 'none', '']]);
  // 生年月日が無いとき（身長体重リストだけ）は、合っていそうでも必ず確認してもらう
  const noBirth = rowsOf(KIDS).map(r => ({ ...r, birthday: '' }));
  assert.deepStrictEqual(brief(lib.matchLunchChildren(noBirth, CHILDREN, [])).map(x => x[2]), ['check', 'none', 'check', 'check', 'none', 'none']);
}

// ---- 記入する園児の振り分け ----
{
  const assign = new Map([['701', '10'], ['702', '11'], ['703', '13'], ['704', '12'], ['705', '']]);
  const values = { '2026-12': { 10: [101.7, 15.8], 11: [99, null], 12: [7.2, 70] } };
  const p = lib.planLunchFill(rowsOf(KIDS), assign, values, '2026-12', 15, { h: [40, 150], w: [1.5, 60] });
  assert.deepStrictEqual(p.fills.map(f => [f.row.id, f.date, f.h, f.w]), [['701', '2026-12-15', 101.7, 15.8]]);
  assert.deepStrictEqual([p.partial, p.missing, p.odd, p.unlinked].map(l => l.map(r => r.id)), [['702'], ['703'], ['704'], ['705', '706']]);
}

// ---- わんぱくランチに未登録の園児と、記録がある月 ----
{
  const values = { '2026-12': { 10: [1, 1], 14: [70, 8], 15: [70, 8] }, '2026-11': { 14: [69, 8] } };
  const r = lib.unregisteredChildren(CHILDREN, [{ lunch_id: '701', child_id: '10' }], values);
  assert.deepStrictEqual(r.map(x => [x.child.child_id, x.months]), [['14', ['2026-11', '2026-12']]], '対応表にある子・記録が無い子・卒園児は出さない');
  assert.deepStrictEqual(['2026-12', '2027-02', '2028-02', '2027-04'].map(lib.lastDay), [31, 28, 29, 30]);
}

// ---- サーバー側 ----
const ym = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
const world = (opts = {}) => makeEnv({ email: opts.email === undefined ? 'owner@example.com' : opts.email, sheets: {
  '園児マスター': [['child_id', 'name', 'birthday', 'gender', 'class', 'token', 'parent_url', '在園／卒園'],
    ['10', '椎実 はなこ', '2022-05-10', '女', 'ミモザ1', 'SECRET', 'https://x', '在園'], ['011', '森野 太郎', '2022-08-03', '男', 'ミモザ1', 'SECRET', 'https://x', ''], ['12', '卒園児', '', '', '', '', '', '卒園']],
  '入力_月次_ミモザ': [['x'], ['child_id', 'name', 'class', '2020-01_h', '2020-01_w', ym + '_h', ym + '_w', '2099-01_h', '2099-01_w'],
    ['10', '', '', 80, 10, 101.7, 15.8, 1, 1], ['11', '', '', '', '', 0, '', '', ''], ...(opts.dup ? [['10', '', '', '', '', '', '', '', '']] : [])],
} });
{
  const e = world();
  const d = plain(e.getLunchExportData());
  assert.strictEqual(d.day, 25);
  assert.deepStrictEqual(d.months, [ym, '2020-01'], '先の月は出さない');
  assert.deepStrictEqual(d.values, { [ym]: { 10: [101.7, 15.8] }, '2020-01': { 10: [80, 10] } });
  assert.deepStrictEqual(d.children.map(c => [c.child_id, c.gender, c.graduated]), [['10', '女', false], ['11', '男', false], ['12', '', true]]);
  assert(!JSON.stringify(d).includes('SECRET') && !JSON.stringify(d).includes('https://'));
  assert.strictEqual(e.writes.length, 0, '開いただけでは何も書かない');

  assert.deepStrictEqual(plain(e.saveLunchLinks([{ lunch_id: '702', child_id: '11' }, { lunch_id: '701', child_id: '10' }])),
    [{ child_id: '10', lunch_id: '701' }, { child_id: '11', lunch_id: '702' }]);
  const g = e.sheets['わんぱくランチ_対応表'].grid;
  assert.deepStrictEqual(g[0], ['child_id', '園児ID', '更新日時']);
  assert(!/椎実|森野/.test(JSON.stringify(g)), '氏名は残さない');
  // 渡していない園児IDの組は残る。同じ園児を別の園児IDに付け替えると前の組は外れる
  assert.deepStrictEqual(plain(e.saveLunchLinks([{ lunch_id: '800', child_id: '10' }])), [{ child_id: '11', lunch_id: '702' }, { child_id: '10', lunch_id: '800' }]);
  assert.deepStrictEqual(plain(e.saveLunchLinks([{ lunch_id: '702', child_id: '' }])), [{ child_id: '10', lunch_id: '800' }]);
  assert(e.writes.every(w => w[0] === 'わんぱくランチ_対応表'), 'ほかのシートには書かない');

  const n = e.writes.length;
  assert.throws(() => e.saveLunchLinks([]), /ありません/);
  assert.throws(() => e.saveLunchLinks([{ lunch_id: '1', child_id: '99' }]), /child_id 99 がありません/);
  assert.throws(() => e.saveLunchLinks([{ lunch_id: '=1', child_id: '10' }]), /園児IDが正しくありません/);
  assert.throws(() => e.saveLunchLinks([{ lunch_id: '1', child_id: '10' }, { lunch_id: '2', child_id: '10' }]), /2人に/);
  assert.throws(() => e.saveLunchLinks([{ lunch_id: '1', child_id: '10' }, { lunch_id: '1', child_id: '11' }]), /2つあります/);
  assert.strictEqual(e.writes.length, n, 'エラーのときは何も書かない');
}
assert.throws(() => world({ dup: true }).getLunchExportData(), /重複/);
for (const email of ['', 'staff@example.com']) {
  const e = world({ email });
  for (const fn of ['openLunchExportDialog', 'getLunchExportData', 'saveLunchLinks']) {
    assert.throws(() => e[fn]([{ lunch_id: '1', child_id: '10' }]), /(取得できません|管理者のみ)/, fn);
  }
  assert.strictEqual(e.writes.length, 0);
}

// ---- 画面 HTML ----
assert(!/innerHTML|insertAdjacentHTML|document\.write/.test(html));
assert(!/token|parent_url|QRコードURL/.test(html));

console.log('lunch-export: all tests passed');
