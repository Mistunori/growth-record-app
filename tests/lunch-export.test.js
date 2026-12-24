// わんぱくランチへの身長・体重の取り込みのテスト（園児はすべて架空）: node tests/lunch-export.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./gas-mock');
const { makeXls, childrenXls, measureXls } = require('./xls-fixture');

const html = fs.readFileSync(path.join(__dirname, '..', 'lunch-export-dialog.html'), 'utf8');
const lib = new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1] +
  '\nreturn { parseLunchXls, makeLunchForm, formClasses, makeMeasureXls, makeRegisterXls, readBook, openXls, toBase64, fromBase64, matchLunchChildren, planLunchFill, kanaTail, lastDay, unregisteredChildren };')();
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

// ---- ひな形から作る: ひな形に園児の情報は残らず、作ったExcelは外部ツールの出力と同じ形で読める ----
const cellsOf = bytes => lib.readBook(lib.openXls(bytes)).sheets.map(sh => [sh.name, [...sh.cells.values()].filter(x => x.v !== null).map(x => [x.r, x.c, x.v])]);
const has = (bytes, text) => Buffer.from(lib.openXls(bytes)).includes(Buffer.from(text, 'utf16le')); // 消し忘れも見つかるよう、中身全体から探す
for (const opts of [{}, { split: true }, { number: true }]) {
  const src = measureXls(KIDS, opts);
  const rows = lib.parseLunchXls(src).rows;
  const form = lib.fromBase64(lib.toBase64(lib.makeLunchForm(src, 'measure')));
  assert(KIDS.some(k => has(src, k.name)) && !KIDS.some(k => has(form, k.name)), 'ひな形に氏名は残らない');
  assert(!JSON.stringify(cellsOf(form)).includes('701'));
  assert.deepStrictEqual(lib.formClasses(form), ['ミモザ1', 'ラベンダー']);
  // 誰にも記入しなければ、もとの出力とまったく同じ内容になる
  assert.deepStrictEqual(cellsOf(lib.makeMeasureXls(form, rows, new Map(), '2026-12-24')), cellsOf(src));
  const out = cellsOf(lib.makeMeasureXls(form, rows, new Map([['701', { h: 101.7, w: 15.85 }], ['705', { h: 70, w: 8.3 }]]), '2026-12-25'));
  const line = (sheet, r) => out[sheet][1].filter(x => x[0] === r).map(x => x[2]);
  assert.deepStrictEqual(line(1, 4), [701, 1, 'しいのみはなこ', '女', 46381, 101.7, 15.85]);
  assert.deepStrictEqual(line(1, 5), [702, 2, 'もりのたろう', '男', 46381, 0, 0]);
  assert.deepStrictEqual(line(2, 6), [705, 3, 'うみのそら', '男', 46381, 70, 8.3]);
  assert.deepStrictEqual(out[0], cellsOf(src)[0], '「出力情報」シートはそのまま');
}
// 園児が増えて33行を超えても、文字列が多くて1つのレコードに収まらなくても読める
{
  const many = Array.from({ length: 300 }, (_, i) => ({ id: 1000 + i, no: i + 1, name: 'てすとえんじ' + 'あいうえおかきくけこ'[i % 10] + i, gender: '男', cls: i < 250 ? 'ミモザ1' : 'ラベンダー' }));
  const r = lib.parseLunchXls(lib.makeMeasureXls(lib.makeLunchForm(measureXls(KIDS), 'measure'), many.map(k => ({ ...k, id: String(k.id) })), new Map(), '2026-12-25')).rows;
  assert.deepStrictEqual(r.map(x => [Number(x.id), x.no, x.name, x.cls]), many.map(k => [k.id, k.no, k.name, k.cls]));
}
// 登録用: 新しい園児だけを、園児IDを空にして入れる
{
  const form = lib.makeLunchForm(childrenXls(KIDS), 'children');
  assert(!KIDS.some(k => has(form, k.name)));
  const out = cellsOf(lib.makeRegisterXls(form, [{ name: '空野みお', birthday: '2026-01-09', gender: '女', cls: 'ラベンダー' }, { name: '海野そら', birthday: '2025-08-09', gender: '', cls: 'ラベンダー' }]));
  assert.deepStrictEqual(out[1][1].filter(x => x[0] > 3), [], '新しい園児がいないクラスは空');
  assert.deepStrictEqual(out[2][1].filter(x => x[0] > 3), [[4, 3, '空野みお'], [4, 5, 46031], [4, 6, '女'], [5, 3, '海野そら'], [5, 5, 45878]]);
}

// ---- 違うファイルは断る ----
{
  assert.throws(() => lib.parseLunchXls(new Uint8Array(Buffer.from('PK\x03\x04' + 'x'.repeat(600)))), /外部ツールで出力したExcel/);
  assert.throws(() => lib.parseLunchXls(new Uint8Array(3)), /外部ツールで出力したExcel/);
  assert.throws(() => lib.parseLunchXls(makeXls([{ name: 'Sheet1', rows: [['a', 'b'], [1, 2]] }])), /ではないようです/);
  assert.throws(() => lib.parseLunchXls(measureXls([KIDS[0], KIDS[0]])), /同じ園児ID/);
  assert.throws(() => lib.parseLunchXls(measureXls(KIDS).subarray(0, 2000)));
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
  // 登録用Excelで登録した園児は氏名まで同じなので、生年月日が無くても決まる。クラスか性別が違えば確認
  const fresh = [{ id: '720', name: '海野そら', gender: '女', cls: 'ラベンダー', birthday: '' }];
  assert.deepStrictEqual(brief(lib.matchLunchChildren(fresh, CHILDREN, [])), [['720', '14', 'auto', '']]);
  assert.deepStrictEqual(brief(lib.matchLunchChildren([{ ...fresh[0], gender: '男' }], CHILDREN, [])).map(x => x[2]), ['none']);
}

// ---- 記入する園児の振り分け ----
{
  const values = { '2026-12': { 10: [101.7, 15.8], 11: [99, null], 12: [7.2, 70] } };
  const rows = [['701', '10'], ['702', '11'], ['703', '13'], ['704', '12']].map(([id, child_id]) => ({ id, child_id }));
  const p = lib.planLunchFill(rows, values, '2026-12', { h: [40, 150], w: [1.5, 60] });
  assert.deepStrictEqual(p.fills.map(f => [f.row.id, f.h, f.w]), [['701', 101.7, 15.8]]);
  assert.deepStrictEqual([p.partial, p.missing, p.odd].map(l => l.map(r => r.id)), [['702'], ['703'], ['704']]);
}

// ---- わんぱくランチに未登録の園児と、記録がある月 ----
{
  const values = { '2026-12': { 10: [1, 1], 14: [70, 8], 15: [70, 8] }, '2026-11': { 14: [69, 8] } };
  const list = [...CHILDREN.filter(c => ['10', '14', '15'].includes(c.child_id)), child('20', '新野 A', 'ラベンダー', '', '女'), child('21', '新野 B', 'バラ', '2026-02-01', '女')];
  const r = lib.unregisteredChildren(list, [{ lunch_id: '701', child_id: '10' }], values, ['ミモザ1', 'ラベンダー']);
  assert.deepStrictEqual(r.map(x => [x.child.child_id, x.months, x.cls, x.problem]), [
    ['14', ['2026-11', '2026-12'], 'ラベンダー', ''], ['20', [], 'ラベンダー', '生年月日がありません'], ['21', [], '', 'わんぱくランチに「バラ」のクラスがありません']], '対応表にある子と卒園児は出さない');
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

  assert.deepStrictEqual([d.links, d.pending, d.forms], [[], [], { measure: '', children: '' }]);
  const form = lib.toBase64(lib.makeLunchForm(measureXls(KIDS), 'measure')), form2 = lib.toBase64(lib.makeLunchForm(childrenXls(KIDS), 'children'));
  const P = (lunch_id, child_id, extra = {}) => ({ lunch_id, child_id, cls: 'ミモザ1', no: 3, name: 'かな', ...extra });
  const L = (child_id, lunch_id) => ({ child_id, lunch_id, cls: 'ミモザ1', no: 3, name: 'かな' });
  assert.deepStrictEqual(plain(e.saveLunchLinks([P('702', '11'), P('701', '10')], { measure: form })), { links: [L('10', '701'), L('11', '702')], pending: [] });
  assert.deepStrictEqual(plain(e.getLunchExportData().forms), { measure: form, children: '' });
  e.saveLunchLinks([P('701', '10')], { children: form2 });
  assert.deepStrictEqual(plain(e.getLunchExportData().forms), { measure: form, children: form2 }, '渡した種類だけ差し替える');
  assert(e.sheets['わんぱくランチ_ひな形'].hidden);
  assert(e.sheets['わんぱくランチ_ひな形'].grid.slice(1).every(r => r[1].length < 50000 && r[1][0] === '#'));
  // 渡していない園児IDの組は残る。同じ園児を別の園児IDに付け替えると前の組は外れる
  assert.deepStrictEqual(plain(e.saveLunchLinks([P('800', '10')])).links, [L('11', '702'), L('10', '800')]);
  assert.deepStrictEqual(plain(e.saveLunchLinks([{ lunch_id: '702', child_id: '' }])).links, [L('10', '800')]);
  // 登録用Excelを作った印。園児IDが分かったら消える。結び付いている園児には付けない
  assert.deepStrictEqual(plain(e.markLunchRegistering(['011', '10'])).map(x => x.child_id), ['11']);
  assert.deepStrictEqual(plain(e.getLunchExportData()).pending.length, 1);
  assert.deepStrictEqual(plain(e.getLunchExportData()).links, [L('10', '800')]);
  assert.deepStrictEqual(plain(e.saveLunchLinks([P('900', '11')])), { links: [L('10', '800'), L('11', '900')], pending: [] });
  assert(e.writes.every(w => /^わんぱくランチ_/.test(w[0])), 'ほかのシートには書かない');

  const n = e.writes.length;
  assert.throws(() => e.saveLunchLinks([]), /ありません/);
  assert.throws(() => e.saveLunchLinks([{ lunch_id: '1', child_id: '99' }]), /child_id 99 がありません/);
  assert.throws(() => e.saveLunchLinks([{ lunch_id: '=1', child_id: '10' }]), /園児IDが正しくありません/);
  assert.throws(() => e.saveLunchLinks([{ lunch_id: '1', child_id: '10' }, { lunch_id: '2', child_id: '10' }]), /2人に/);
  assert.throws(() => e.saveLunchLinks([{ lunch_id: '1', child_id: '10' }, { lunch_id: '1', child_id: '11' }]), /2つあります/);
  assert.throws(() => e.saveLunchLinks([P('1', '10', { name: '=1' })]), /使えない文字/);
  assert.throws(() => e.saveLunchLinks([P('1', '10')], { measure: '=HYPERLINK()' }), /Excelの内容/);
  assert.throws(() => e.markLunchRegistering(['99']), /園児マスターに無い/);
  assert.strictEqual(e.writes.length, n, 'エラーのときは何も書かない');
}
assert.throws(() => world({ dup: true }).getLunchExportData(), /重複/);
for (const email of ['', 'staff@example.com']) {
  const e = world({ email });
  for (const fn of ['openLunchExportDialog', 'getLunchExportData', 'saveLunchLinks', 'markLunchRegistering']) {
    assert.throws(() => e[fn]([{ lunch_id: '1', child_id: '10' }]), /(取得できません|管理者のみ)/, fn);
  }
  assert.strictEqual(e.writes.length, 0);
}

// ---- 画面 HTML ----
assert(!/innerHTML|insertAdjacentHTML|document\.write/.test(html));
assert(!/token|parent_url|QRコードURL/.test(html));

console.log('lunch-export: all tests passed');
