// 卒園児の成長記録 A4印刷のテスト: node tests/graduate-print.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv, SRC } = require('./gas-mock');

const U = 'https://script.google.com/macros/s/AKfyc_test-123/exec';
const H = ['child_id', 'name', 'class', 'birthday', 'gender', 'token', 'parent_url', '在園／卒園', 'QRコード', 'QRコードURL'];
const row = (cid, name, cls, birthday, gender, status = '') =>
  [cid, name, cls, birthday, gender, 'tok' + cid, U + '?t=tok' + cid, status, 'image' + cid, 'https://qr.example/' + cid];
const MH = ['child_id', 'ym', 'height', 'weight', '更新日時'];
const months = (from, n, f) => Array.from({ length: n }, (_, i) => {
  const [y, m] = from.split('-').map(Number), t = y * 12 + m - 1 + i;
  return [`${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`, ...f(i)];
});

function world({ email, log = {}, omitLog, master, belongs, manual } = {}) {
  const sheets = {
    '園児マスター': [H, ...(master || [
      row('1', '山田　太郎\u200E', 'オリーブ1', '2020-05-10', '男', '卒園'),
      row('002', '佐藤 花子', 'オリーブ2', new Date(Date.UTC(2020, 7, 1)), '女', '在園'),
      row('3', '鈴木 三', 'ベリー', '', '', ''),
    ])],
    'ログ_縦持ち': [['child_id', 'ym', 'height', 'weight'], ...Object.keys(log).flatMap(c => log[c].map(r => [c, ...r]))],
  };
  if (manual) sheets['卒園児_節目記録'] = [[...MH], ...manual];
  if (belongs) sheets['所属_年度'] = [['child_id', 'fy', 'class'], ...belongs];
  if (omitLog) delete sheets['ログ_縦持ち'];
  return makeEnv({ email: email === undefined ? 'owner@example.com' : email, sheets });
}
const child = (e, cid) => e.getGraduatePrintPages([cid]).children[0];

// ---- 公開関数は管理者のみ。ほかに公開関数は無い ----
const FNS = ['openGraduatePrintDialog', 'getGraduatePrintData', 'getGraduatePrintPages', 'saveGraduateMilestones'];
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

// ---- 節目の手入力 ----
{
  const log = { 1: [['2026-06', 113, 19.5], ['2026-07', 113.4, '']] };
  const belongs = [['1', 2022, 'ひよこ'], ['1', 2023, 'ミモザ'], ['1', 2026, 'オリーブ1'], ['002', 2030, '未来']];
  const e = world({ log, belongs, manual: [['002', '2024-04', 98, 15, 'x'], ['', '', '', '', '']] });
  assert.deepStrictEqual([child(e, '1').manual, child(e, '1').suggest], [[], ['2022-04', '2023-04', '2026-06']], '記録の無い年度の4月と、表に出る年度の最初の月を出す');
  assert.deepStrictEqual(child(e, '2').suggest, [], '先の年度は出さない');

  // 保存 → ログと合わせた紙面データが返る。同じ年月はログの値を優先し、空いている項目だけ補う
  const c = e.saveGraduateMilestones('1', [{ ym: '2026-07', h: '999'.slice(0, 2), w: '19.8' }, { ym: '2022-04', h: '82.04', w: 11 }, { ym: '2023-04', h: '', w: '13' }]);
  assert.deepStrictEqual(c.points.map(p => [p.ym, p.h, p.w, !!p.manual]), [['2022-04', 82, 11, true], ['2023-04', null, 13, true], ['2026-06', 113, 19.5, false], ['2026-07', 113.4, 19.8, true]]);
  assert.deepStrictEqual(c.milestones.map(m => [m.kind, m.ym, m.fyClass]), [['first', '2022-04', 'ひよこ'], ['fy', '2023-04', 'ミモザ'], ['fy', '2026-06', 'オリーブ1'], ['last', '2026-07', 'オリーブ1']]);
  assert.deepStrictEqual(c.growth.h, { diff: 31.4, from: '2022-04', to: '2026-07' });
  assert.deepStrictEqual(c.suggest, []);
  const G = () => e.sheets['卒園児_節目記録'].grid.map(r => r.slice(0, 4));
  assert.deepStrictEqual(G(), [MH.slice(0, 4), ['002', '2024-04', 98, 15], ['1', '2022-04', 82, 11], ['1', '2023-04', '', 13], ['1', '2026-07', 99, 19.8]]);
  assert.deepStrictEqual([...new Set(e.writes.map(w => w[0]))], ['卒園児_節目記録'], 'ほかのシートには書かない');
  assert(e.sheets['卒園児_節目記録'].formats.every(f => ((f[1] === 1 && f[3] === 2) || f[1] === 6) && f[4] === '@'));
  assert(!/tok1|qr\.example|exec/.test(JSON.stringify(c)));

  // 開き直しても続きから。減らした分は空になり、ほかの園児の行は残る
  assert.strictEqual(child(e, '1').manual.length, 3);
  e.saveGraduateMilestones('001', [{ ym: '2022-04', h: 83, w: 11 }]);
  assert.deepStrictEqual(G().slice(1), [['002', '2024-04', 98, 15], ['1', '2022-04', 83, 11], ['', '', '', ''], ['', '', '', '']]);
  assert.deepStrictEqual(e.saveGraduateMilestones('1', []).manual, []);
  assert.strictEqual(child(e, '2').points.length, 1);
}
{
  // 記録が1つも無い園児でも、入力だけで紙面になる。一覧でも「記録あり」になる
  const e = world({ omitLog: true });
  assert.strictEqual(e.saveGraduateMilestones('1', []).points.length, 0);
  assert.strictEqual(e.sheets['卒園児_節目記録'], undefined, '空なら新しいシートを作らない');
  const c = e.saveGraduateMilestones('1', [{ ym: '2021-04', h: 73, w: 9 }, { ym: '2021-10', h: 78, w: 10 }, { ym: '2024-04', h: 100, w: 15 }, { ym: '2024-10', h: 103, w: 16 }, { ym: '2025-04', h: 107, w: 17 }]);
  assert.deepStrictEqual(c.milestones.map(m => m.ym), ['2021-04', '2021-10', '2024-04', '2024-10', '2025-04'], '同じ年度の2件も表に出す');
  assert.deepStrictEqual(c.notes, []);
  assert.strictEqual(e.getGraduatePrintData().rows.find(r => r.child_id === '1').months, 5);

  // おかしな値は、1つでもあれば何も保存しない
  const before = JSON.stringify(e.sheets['卒園児_節目記録'].grid);
  const ng = (rows, re) => assert.throws(() => e.saveGraduateMilestones('1', rows), re);
  ng([{ ym: '2022-04', h: 85, w: 11 }, { ym: '2023-04', h: 850, w: 13 }], /2023年4月: 身長は 40〜150/);
  ng([{ ym: '2022-04', h: 85, w: 'abc' }], /体重は/);
  ng([{ ym: '', h: 85, w: 11 }], /年月を入れて/);
  ng([{ ym: '2022-13', h: 85, w: 11 }], /年月を入れて/);
  ng([{ ym: '2022-04' }], /身長・体重・クラス名のどれか/);
  ng([{ ym: '2022-04', cls: 'あ'.repeat(21) }], /クラス名は 20 文字/);
  ng([{ ym: '2022-04', h: 85, cls: '=A1' }], /先頭に記号/);
  ng([{ ym: '2020-04', h: 50 }], /生年月日より前/);
  ng([{ ym: '2099-04', h: 50 }], /まだ来ていない/);
  ng([{ ym: '2022-04', h: 85 }, { ym: '2022-04', w: 11 }], /同じ年月/);
  ng(Array(21).fill({ ym: '2022-04', h: 85 }), /20 件まで/);
  ng('x', /正しくありません/);
  assert.throws(() => e.saveGraduateMilestones('999', []), /999 がありません/);
  assert.throws(() => e.saveGraduateMilestones('', []), /正しくありません/);
  assert.strictEqual(JSON.stringify(e.sheets['卒園児_節目記録'].grid), before);
}

// ---- 節目のクラス名の手入力 ----
{
  // class 列ができる前のシート（5列）。右に列が増えるだけで、保存済みの節目はずれない
  const log = { 1: [['2026-01', 110, 18], ['2026-04', 112, 19]] };
  const e = world({ log, belongs: [['1', 2026, 'オリーブ1']], manual: [['2', '2024-04', 98, 15, 'x'], ['1', '2022-04', 82, 11, 'y']] });
  const G = () => e.sheets['卒園児_節目記録'].grid.map(r => [0, 1, 2, 3, 5].map(i => (r[i] === undefined ? '' : r[i])));
  const c0 = child(e, '1');
  assert.deepStrictEqual(c0.manual, [{ ym: '2022-04', h: 82, w: 11, cls: '' }]);
  assert.deepStrictEqual(c0.classes, { 2026: 'オリーブ1' });
  assert.deepStrictEqual(c0.suggest, ['2026-01', '2026-04'], '表に出る年度を出す');
  assert.strictEqual(e.writes.length, 0, '見るだけでは列を足さない');

  // クラス名だけの行は、紙面の記録には数えない。手入力があれば 所属_年度 より優先する
  const rows = [{ ym: '2022-04', h: 82, w: 11, cls: ' ひよこ ' }, { ym: '2022-10', h: 86, w: 12, cls: '' }, { ym: '2025-04', h: '', w: '', cls: 'ラベンダー' }, { ym: '2026-04', h: '', w: '', cls: '別の名前' }];
  const c = e.saveGraduateMilestones('1', rows);
  assert.deepStrictEqual(c.milestones.map(m => [m.ym, m.fyClass]), [['2022-04', 'ひよこ'], ['2022-10', 'ひよこ'], ['2026-01', 'ラベンダー'], ['2026-04', '別の名前']]);
  assert(c.milestones.every(m => m.typed));
  assert.deepStrictEqual([c.points.length, c.suggest], [4, []]);
  assert.deepStrictEqual(G(), [['child_id', 'ym', 'height', 'weight', 'class'], ['2', '2024-04', 98, 15, ''], ['1', '2022-04', 82, 11, 'ひよこ'],
    ['1', '2022-10', 86, 12, ''], ['1', '2025-04', '', '', 'ラベンダー'], ['1', '2026-04', '', '', '別の名前']]);
  assert.strictEqual(e.sheets['卒園児_節目記録'].grid[1][4], 'x', 'ほかの園児の行はそのまま');
  assert.deepStrictEqual([...new Set(e.writes.map(w => w[0]))], ['卒園児_節目記録'], '所属_年度 には書かない');

  // 開き直しても残り、列は1つしか増えない。行を減らすとクラス名も消える
  assert.deepStrictEqual(child(e, '1').manual.map(m => m.cls), ['ひよこ', '', 'ラベンダー', '別の名前']);
  e.saveGraduateMilestones('1', rows.slice(0, 1));
  assert.deepStrictEqual(G().slice(2), [['1', '2022-04', 82, 11, 'ひよこ'], ['', '', '', '', ''], ['', '', '', '', ''], ['', '', '', '', '']]);
  assert.strictEqual(e.sheets['卒園児_節目記録'].grid[0].filter(v => v === 'class').length, 1);
  assert.strictEqual(e.sheets['所属_年度'].grid.length, 2);
}
{
  // クラス名だけでは「記録あり」にしない。新しく作るシートには最初から class 列がある
  const e = world();
  const c = e.saveGraduateMilestones('1', [{ ym: '2022-04', cls: 'ひよこ' }]);
  assert.deepStrictEqual([c.points, c.period, c.milestones], [[], null, []]);
  assert.strictEqual(e.getGraduatePrintData().rows.find(r => r.child_id === '1').months, 0);
  assert.deepStrictEqual(e.sheets['卒園児_節目記録'].grid[0], [...MH, 'class']);
}

// ---- 表面と見出しのクラス名の上書き。園児マスターのクラス名と同じ年度の手入力だけを使う ----
{
  const log = { 1: [['2024-04', 100, 15], ['2025-04', 107, 17]], 2: [['2024-04', 100, 15]] };
  const belongs = [['1', 2024, 'ベリー1'], ['1', 2025, 'オリーブ1'], ['2', 2024, 'ベリー1']];
  const e = world({ log, belongs });
  const now = new Date(Date.now() + 9 * 3600e3), nowYm = now.toISOString().slice(0, 7);
  assert.strictEqual(child(e, '1').typedClass, '');
  assert.strictEqual(e.saveGraduateMilestones('1', [{ ym: '2024-04', cls: 'ベリー' }]).typedClass, '', '前の年度の入力は、見出しには使わない');
  const c = e.saveGraduateMilestones('1', [{ ym: '2025-04', cls: 'オリーブ' }]);
  assert.deepStrictEqual([c.class, c.typedClass], ['オリーブ1', 'オリーブ'], '卒園児は最後の年度');
  assert.deepStrictEqual(c.milestones.map(m => [m.fyClass, !!m.typed]), [['ベリー1', false], ['オリーブ', true]]);
  assert.strictEqual(e.saveGraduateMilestones('2', [{ ym: '2024-04', cls: 'ベリー' }]).typedClass, '', '在園児は今年度');
  assert.strictEqual(e.saveGraduateMilestones('2', [{ ym: nowYm, cls: 'オリーブ' }]).typedClass, 'オリーブ');
  assert.deepStrictEqual([...new Set(e.writes.map(w => w[0]))], ['卒園児_節目記録'], '元のクラス名は変えない');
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
  // 紙面で見切れを起こさない。写真はブラウザの中だけで扱い、サーバーを呼ぶのは一覧・紙面データ・節目の保存の3つだけ
  assert(!/overflow: hidden/.test(html));
  assert.match(html, /URL\.createObjectURL/);
  assert.deepStrictEqual([...html.matchAll(/^\s*\.(getGraduate\w+)\((.*)\);$/gm)].map(m => [m[1], /photo|blob|file/i.test(m[2])]),
    [['getGraduatePrintPages', false], ['getGraduatePrintData', false]]);
  assert.strictEqual((html.match(/google\.script\.run/g) || []).length, 3);
  assert.match(html, /\.saveGraduateMilestones\(F\.cid, rows\)/);
  assert(!/fetch\(|XMLHttpRequest|sendBeacon|localStorage|indexedDB/.test(html));
  // 写真を選ぶ欄は印刷に出さない
  assert.match(html, /el\('div', null, 'photos noprint'\)/);
  ['最初の記録', '最後の記録', '中央値（50%）', '年度'].forEach(t => assert(html.includes(t), t));
  assert(!/さいしょ|さいご|まんなか|途中の節目/.test(html));
}

console.log('graduate-print: all tests passed');
