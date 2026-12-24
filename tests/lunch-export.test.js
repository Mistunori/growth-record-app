// わんぱくランチへの身長・体重の取り込みのテスト（園児はすべて架空）: node tests/lunch-export.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./gas-mock');
const { makeXls, measureXls } = require('./xls-fixture');

const html = fs.readFileSync(path.join(__dirname, '..', 'lunch-export-dialog.html'), 'utf8');
const lib = new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1] +
  '\nreturn { parseLunchXls, fillLunchXls, matchLunchChildren, planLunchFill, kanaTail, lastDay, unregisteredChildren };')();
const plain = x => JSON.parse(JSON.stringify(x));

const KIDS = [
  { id: 701, name: 'しいのみはなこ', gender: '女', cls: 'ミモザ1' },
  { id: 702, name: 'もりのたろう', gender: '男', cls: 'ミモザ1' },
  { id: 703, name: 'かわべはる', gender: '男', cls: 'ラベンダー' },
  { id: 704, name: 'かわべふう', gender: '男', cls: 'ラベンダー' },
  { id: 705, name: 'うみのそら', gender: '男', cls: 'ラベンダー' },
  { id: 706, name: 'やまねりく', gender: '男', cls: 'ラベンダー' },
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
  const m = lib.parseLunchXls(measureXls(KIDS, opts));
  assert.deepStrictEqual(m.rows.map(r => ({ id: Number(r.id), name: r.name, gender: r.gender, cls: r.cls })), KIDS);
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
const match = (kids, children, links = []) => brief(lib.matchLunchChildren(rowsOf(kids), children, links));
{
  assert.strictEqual(lib.kanaTail('椎実 はなこ'), 'はなこ');
  assert.strictEqual(lib.kanaTail('森野太郎'), '');
  assert.strictEqual(lib.kanaTail('スミス　アン'), 'すみすあん');
  // 初回: 名・性別・クラスで決める。性別が違えば確認。名が漢字だけの子と卒園児は結び付けない
  assert.deepStrictEqual(match(KIDS, CHILDREN), [
    ['701', '10', 'auto', ''], ['702', '', 'none', ''], ['703', '13', 'auto', ''], ['704', '12', 'auto', ''],
    ['705', '14', 'check', 'name,gender'], ['706', '', 'none', '']]);
  // 同じクラスに同じ名が2人いれば、選んでもらう（候補だけを渡す）
  const twins = [child('30', '荒川ゆい', 'ミモザ1', '', '女'), child('31', '栗山ゆい', 'ミモザ1', '', '女'), child('32', '森ゆい', 'ミモザ2', '', '女')];
  const yui = [{ id: 1, name: 'あらかわゆい', gender: '女', cls: 'ミモザ1' }, { id: 2, name: 'くりやまゆい', gender: '女', cls: 'ミモザ1' }];
  const r = lib.matchLunchChildren(rowsOf(yui), twins, []);
  assert.deepStrictEqual(r.map(m => [m.state, m.child_id, m.options.join()]), [['choose', '', '30,31'], ['choose', '', '30,31']]);
  // わんぱくランチ側が1人だけでも、成長記録に2人いれば決めつけない
  assert.strictEqual(lib.matchLunchChildren(rowsOf(yui.slice(0, 1)), twins, [])[0].state, 'choose');
  // 2回目から: 記録済みは確認しない。氏名が完全に同じ新しい子は自動、かなで登録された子は確認
  const links = [{ lunch_id: '701', child_id: '11' }, { lunch_id: '706', child_id: '' }];
  const kids = [KIDS[0], { id: 720, name: '川辺ふう', gender: '男', cls: 'ラベンダー' }, KIDS[2], KIDS[5]];
  assert.deepStrictEqual(match(kids, CHILDREN, links), [['701', '11', 'saved', ''], ['720', '12', 'auto', ''], ['703', '13', 'check', 'name'], ['706', '', 'skip', '']]);
  // 「いない」とした子も、氏名が完全に同じ子が成長記録に入れば結び付く。登録し直されて園児IDが変わった子も見つかる
  assert.deepStrictEqual(match([{ ...KIDS[5], name: '山根りく' }], [child('40', '山根 りく', 'ラベンダー', '', '男')], links), [['706', '40', 'auto', '']]);
  assert.deepStrictEqual(match([{ id: 900, name: '森野太郎', gender: '男', cls: 'ミモザ1' }], CHILDREN, links), [['900', '11', 'auto', '']]);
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
  const r = lib.unregisteredChildren(CHILDREN, [{ lunch_id: '701', child_id: '10' }, { lunch_id: '709', child_id: '' }], values);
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
  // 「成長記録にいない」は child_id を空にして覚える
  assert.deepStrictEqual(plain(e.saveLunchLinks([{ lunch_id: '702', child_id: '' }])), [{ child_id: '', lunch_id: '702' }, { child_id: '10', lunch_id: '800' }]);
  assert.strictEqual(plain(e.getLunchExportData()).links.length, 2);
  // 園児マスターから消えた園児の行は、次に保存するときに消える
  g.push(['555', '777', '']);
  assert.strictEqual(plain(e.getLunchExportData()).links.length, 2);
  e.saveLunchLinks([{ lunch_id: '800', child_id: '10' }]);
  assert(!g.some(r => String(r[0]) === '555'));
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
