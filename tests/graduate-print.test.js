// 卒園児の成長記録 A4印刷のテスト: node tests/graduate-print.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv, SRC } = require('./gas-mock');

const U = 'https://script.google.com/macros/s/AKfyc_test-123/exec';
const H = ['child_id', 'name', 'class', 'birthday', 'gender', 'token', 'parent_url', '在園／卒園', 'QRコード', 'QRコードURL'];
const row = (cid, name, cls, birthday, gender, status = '') =>
  [cid, name, cls, birthday, gender, 'tok' + cid, U + '?t=tok' + cid, status, 'image' + cid, 'https://qr.example/' + cid];
const months = (from, n, f) => Array.from({ length: n }, (_, i) => {
  const [y, m] = from.split('-').map(Number), t = y * 12 + m - 1 + i;
  return [`${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`, ...f(i)];
});

function world({ email, log = {}, omitLog, master, belongs } = {}) {
  const sheets = {
    '園児マスター': [H, ...(master || [
      row('1', '山田　太郎\u200E', 'オリーブ1', '2020-05-10', '男', '卒園'),
      row('002', '佐藤 花子', 'オリーブ2', new Date(Date.UTC(2020, 7, 1)), '女', '在園'),
      row('3', '鈴木 三', 'ベリー', '', '', ''),
    ])],
    'ログ_縦持ち': [['child_id', 'ym', 'height', 'weight'], ...Object.keys(log).flatMap(c => log[c].map(r => [c, ...r]))],
  };
  if (belongs) sheets['所属_年度'] = [['child_id', 'fy', 'class'], ...belongs];
  if (omitLog) delete sheets['ログ_縦持ち'];
  return makeEnv({ email: email === undefined ? 'owner@example.com' : email, sheets });
}
const child = (e, cid) => e.getGraduatePrintPages([cid]).children[0];

// ---- 公開関数は管理者のみ。ほかに公開関数は無い ----
const FNS = ['openGraduatePrintDialog', 'getGraduatePrintData', 'getGraduatePrintPages'];
const code = fs.readFileSync(path.join(__dirname, '..', 'graduate-print-code'), 'utf8');
assert.deepStrictEqual([...code.matchAll(/^function (\w+)\s*\(/gm)].map(m => m[1]).filter(n => !n.endsWith('_')), FNS);
FNS.forEach(fn => assert.match(code, new RegExp('^function ' + fn + '\\([^)]*\\) \\{\\n  requireAdmin_\\(\\);', 'm'), fn + ' の冒頭'));
for (const email of ['', 'staff@example.com']) {
  const e = world({ email });
  FNS.forEach(fn => assert.throws(() => e[fn](['1']), /(取得できません|管理者のみ)/, fn));
  assert.deepStrictEqual(e.dialogs, []);
}

// ---- 一覧: 在園児も卒園児も出る。初期値 ----
{
  const e = world({ log: { 1: months('2026-01', 12, i => [100 + i, 15]) } });
  const d = e.getGraduatePrintData();
  assert.deepStrictEqual(d.rows.map(r => [r.child_id, r.class, r.graduated, r.months]),
    [['1', 'オリーブ1', true, 12], ['2', 'オリーブ2', false, 0], ['3', 'ベリー', false, 0]]);
  assert.strictEqual(d.defaults.title, '成長の記録');
  assert.strictEqual(d.defaults.nursery, 'リトルガーデンしいのみ');
  assert.match(d.defaults.issued, /^\d{4}年\d{1,2}月$/);
  assert.deepStrictEqual(d.defaults.message.split('\n'), [
    'ご卒園おめでとうございます',
    'たくさんの経験と笑顔を重ねて、心も体もこんなに大きくたくましく育ちました。',
    'これからの新しい毎日でも、自分らしくのびのびと大きくなっていくことを、職員一同心より応援しています。',
  ]);
}

// ---- token・parent_url・QRコードURL を送らない。何も書き込まない ----
{
  const e = world({ log: { 1: months('2026-01', 3, () => [100, 15]) } });
  const json = JSON.stringify([e.getGraduatePrintData(), e.getGraduatePrintPages(['1', '2', '3'])]);
  ['token', 'tok1', 'tok002', 'parent_url', 'exec', 'QRコード', 'qr.example', 'image1'].forEach(s => assert(!json.includes(s), '送らない: ' + s));
  e.openGraduatePrintDialog();
  assert.deepStrictEqual(e.dialogs, ['卒園児の成長記録を印刷（A4）']);
  assert.strictEqual(e.writes.length, 0);
}

// ---- 1年分だけ（2026-01〜2026-12） ----
{
  const e = world({ log: { 1: months('2026-01', 12, i => [105.2 + i * 0.5, 16.1 + i * 0.2]) }, belongs: [['1', 2025, 'ミモザ1'], ['1', 2026, 'オリーブ1']] });
  const c = child(e, '1');
  assert.strictEqual(c.name, '山田 太郎');
  assert.deepStrictEqual(c.period, { from: '2026-01', to: '2026-12' });
  assert.deepStrictEqual(c.milestones, [
    { kind: 'first', fy: 2025, fyClass: 'ミモザ1', ym: '2026-01', age: 68, h: 105.2, w: 16.1 },
    { kind: 'fy', fy: 2026, fyClass: 'オリーブ1', ym: '2026-04', age: 71, h: 106.7, w: 16.7 },
    { kind: 'last', fy: 2026, fyClass: 'オリーブ1', ym: '2026-12', age: 79, h: 110.7, w: 18.3 },
  ]);
  assert.deepStrictEqual(c.growth, { h: { diff: 5.5, from: '2026-01', to: '2026-12' }, w: { diff: 2.2, from: '2026-01', to: '2026-12' } });
  assert.deepStrictEqual(c.notes, []);
}

// ---- 複数年: 年度ごとの最初の記録（両方そろった月を優先）に、所属_年度のクラス名を付ける ----
{
  const log = months('2022-02', 62, i => [80 + i * 0.6, 11 + i * 0.15]); // 〜2027-03
  log.find(r => r[0] === '2024-04')[2] = '';
  const belongs = [['001', '2022', 'ひよこ'], ['1', 2023, 'ミモザ1'], ['1', 2023, '重複'], ['2', 2024, '別の園児'], ['1', 2025, ''], ['1', 2026, 'オリーブ1'], ['', '', '']];
  const c = child(world({ log: { 1: log }, belongs }), '1');
  assert.deepStrictEqual(c.milestones.map(m => [m.kind, m.ym, m.fy, m.fyClass]), [
    ['first', '2022-02', 2021, ''],
    ['fy', '2022-04', 2022, 'ひよこ'],
    ['fy', '2023-04', 2023, 'ミモザ1'],
    ['fy', '2024-05', 2024, ''],
    ['fy', '2025-04', 2025, ''],
    ['fy', '2026-04', 2026, 'オリーブ1'],
    ['last', '2027-03', 2026, 'オリーブ1'],
  ]);
  // 所属_年度のシートや列が無くても止まらない
  assert.strictEqual(child(world({ log: { 1: log } }), '1').milestones[1].fyClass, '');
  assert.strictEqual(child(world({ log: { 1: log }, belongs: [] }), '1').milestones.length, 7);
}

// ---- 年度の行が最初・最後の記録と同じ月なら、重ねて出さない ----
{
  const yms = log => child(world({ log: { 1: log } }), '1').milestones.map(m => m.kind + m.ym);
  assert.deepStrictEqual(yms(months('2026-04', 12, () => [100, 15])), ['first2026-04', 'last2027-03']);
  assert.deepStrictEqual(yms(months('2026-01', 4, () => [100, 15])), ['first2026-01', 'last2026-04']);
}

// ---- 表に出る値どうしの差と、伸びが一致する（小数第1位にそろえてから引く） ----
{
  const c = child(world({ log: { 1: [['2026-01', 100, 12.34], ['2026-12', 104, 13.36]] } }), '1');
  assert.deepStrictEqual([c.milestones[0].w, c.milestones[1].w, c.growth.w.diff], [12.3, 13.4, 1.1]);
}

// ---- 0件・ログのシートなし・1件だけ ----
for (const e of [world(), world({ omitLog: true })]) {
  const cs = e.getGraduatePrintPages(['1', '2', '3']).children;
  cs.forEach(c => assert.deepStrictEqual([c.points, c.period, c.milestones, c.growth], [[], null, [], { h: null, w: null }]));
  assert(cs[0].notes.includes('記録がありません'));
  e.getGraduatePrintData();
}
{
  const c = child(world({ log: { 1: [['2026-06', 110, 18]] } }), '1');
  assert.strictEqual(c.milestones.length, 1);
  assert.deepStrictEqual(c.growth, { h: null, w: null });
}

// ---- 片方だけ・途中から片方が始まる・0 や読めない値 ----
{
  const e = world({ log: {
    1: [['2026-01', 105, ''], ['2026-06', 107, ''], ['2026-12', 110.4, 0]],
    2: [['2026-01', 104, ''], ['2026-03', 105, 16], ['2026-12', 109, 18.5], ['2027-01', 0, 0], ['2027-02', '不明', '']],
  } });
  const [a, b] = e.getGraduatePrintPages(['1', '2']).children;
  assert.deepStrictEqual(a.growth, { h: { diff: 5.4, from: '2026-01', to: '2026-12' }, w: null });
  assert(a.points.every(p => p.w === null));
  assert.deepStrictEqual(b.period, { from: '2026-01', to: '2026-12' });
  assert.deepStrictEqual(b.growth.w, { diff: 2.5, from: '2026-03', to: '2026-12' });
}

// ---- 生年月日・性別が無い、記録より後の生年月日 ----
{
  const e = world({ log: { 3: [['2026-01', 90, 12], ['2026-12', 96, 14]] } });
  const c = child(e, '3');
  assert.deepStrictEqual([c.birthday, c.gender, c.points[0].age], [null, null, null]);
  assert.strictEqual(c.growth.h.diff, 6);
  const bad = child(world({ master: [row('1', '山田', 'x', '2026-06-01', '男')], log: { 1: [['2026-01', 90, 12]] } }), '1');
  assert.strictEqual(bad.points[0].age, null);
  assert.match(bad.notes[0], /生年月日を確認/);
}

// ---- 発育曲線は保護者画面と同じ関数の値 ----
{
  const e = world({ log: { 2: [['2026-01', 104, 16]] } });
  const { refs, children } = e.getGraduatePrintPages(['2']);
  assert.strictEqual(refs.male.h.length, 79);
  for (const age of [0, 13, 40, 78]) {
    assert.deepStrictEqual(refs.male.h[age], e.lookupPercentile_('male', 'height', age));
    assert.deepStrictEqual(refs.female.w[age], e.lookupPercentile_('female', 'weight', age));
  }
  assert.deepStrictEqual([children[0].birthday, children[0].gender, children[0].points[0].age], ['2020-08-01', 'female', 65]);
}

// ---- 指定の誤り ----
{
  const e = world();
  [[], null, 'x'].forEach(v => assert.throws(() => e.getGraduatePrintPages(v), /選ばれていません/));
  assert.throws(() => e.getGraduatePrintPages(['']), /child_id の指定/);
  assert.throws(() => e.getGraduatePrintPages(['999']), /999 がありません/);
  assert.strictEqual(e.getGraduatePrintPages(['1', '001']).children.length, 1);
}

// ---- メニューと画面 HTML ----
{
  const at = SRC.indexOf("createMenu('🎓 卒園児')");
  const menu = SRC.slice(at, SRC.indexOf('.addToUi()', at));
  assert.match(menu, /addItem\('卒園児の成長記録を印刷（A4）', 'openGraduatePrintDialog'\)/);
  assert.match(menu, /'openGraduateDeleteDialog'/);
  // 「成長記録」メニューは「📋 管理」と重複していたので外した。同じ機能は「📋 管理」に残っている
  assert(!/createMenu\('成長記録'\)/.test(SRC));
  assert.match(SRC, /createMenu\('📋 管理'\)\s*\.addItem\('トークン・URL発行', 'ensureTokensAndUrls'\)\s*\.addItem\('縦持ちログ更新', 'rebuildLogFromInput'\)/);

  const html = fs.readFileSync(path.join(__dirname, '..', 'graduate-print-dialog.html'), 'utf8');
  assert(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|<\?/.test(html));
  assert(!/token|parent_url|QRコード/.test(html));
  assert.match(html, /@page \{ size: A4 portrait; margin: 0; \}/);
  assert.match(html, /@media print/);
  assert.match(html, /\.sheet \{[^}]*break-after: page; \}/);
  assert.match(html, /\.sheet:last-child \{ break-after: auto; \}/);
  // 1人につき、表面 → 裏面 の順で2ページ
  assert.match(html, /wrap\.appendChild\(s\.panel\); wrap\.appendChild\(s\.front\.sheet\); wrap\.appendChild\(s\.back\.sheet\);/);
  // 紙面で見切れを起こさない。写真はブラウザの中だけで扱い、写真をサーバーへ送る呼び出しは無い（Googleフォトの分は call() で受け取るだけ）
  assert(!/overflow: hidden/.test(html));
  assert.match(html, /URL\.createObjectURL/);
  assert.deepStrictEqual([...html.matchAll(/^\s*\.(getGraduate\w+)\((.*)\);$/gm)].map(m => [m[1], /photo|blob|file/i.test(m[2])]),
    [['getGraduatePrintPages', false], ['getGraduatePrintData', false]]);
  assert.strictEqual((html.match(/google\.script\.run/g) || []).length, 3);
  assert.deepStrictEqual([...html.replace(/room\(\)/g, 'n').matchAll(/[^\w]call\('(\w+)', ([^)]*)\)/g)].map(m => m[1] + ':' + m[2]).sort(),
    ['checkGraduatePhotoPick:s.id', 'endGraduatePhotoPick:p.id', 'endGraduatePhotoPick:s.id', 'fetchGraduatePhoto:s.id, m.id', 'startGraduatePhotoPick:n', 'startGraduatePhotoPick:n, true']);
  assert(!/fetch\(|XMLHttpRequest|sendBeacon|localStorage|indexedDB/.test(html));
  // 写真を選ぶ欄は印刷に出さない
  assert.match(html, /el\('div', null, 'photos noprint'\)/);
  ['最初の記録', '最後の記録', '中央値（50%）', '年度'].forEach(t => assert(html.includes(t), t));
  assert(!/さいしょ|さいご|まんなか|途中の節目/.test(html));
}

console.log('graduate-print: all tests passed');
