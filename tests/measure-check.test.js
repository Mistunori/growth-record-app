// 身長・体重チェックのテスト: node tests/measure-check.test.js
const assert = require('assert');
const { makeEnv, SRC } = require('./gas-mock');

const REPORT = '身長・体重チェック結果', CONF = '身長・体重_確認済み', SHEET = '入力_月次_ベリー';
const now = new Date();
const FY = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
const MH = ['child_id', 'name', 'birthday', 'gender', 'class', 'token', '在園／卒園', 'family_id'];

// 1人分の判定だけを見る。values: { 'YYYY-MM': [h, w] }
const base = makeEnv();
function check(values, child = {}, thisMonth = '2099-12') {
  const yms = Object.keys(values);
  const row = { cid: '1', name: 'x', cls: 'c', sheet: SHEET, rowNum: 3, values: ['1', 'x', 'c'], months: [] };
  yms.forEach(ym => { row.months.push({ ym, hCol: row.values.length, wCol: row.values.length + 1 }); row.values.push(...values[ym]); });
  return base.checkMeasureRow_(row, Object.assign({ name: 'x', cls: 'c', birthday: '2022-04-10', gender: 'male' }, child), thisMonth);
}
const codes = (...a) => check(...a).map(x => `${x.ym}/${x.metric}/${x.key.split('|')[3]}`);

// ---- 正常な値・未入力は何も出ない ----
assert.deepStrictEqual(codes({ '2025-04': [94.3, 13.8], '2025-05': [94.9, 14], '2025-06': ['', ''], '2025-07': [0, 0], '2025-08': [' ', null] }), []);

// ---- 読めない値 ----
{
  const r = check({ '2025-04': ['94.3cm', '１３．８'], '2025-05': ['あ', new Date()] });
  assert.deepStrictEqual(r.map(x => [x.level, x.canConfirm]), Array(4).fill(['エラー', false]));
  assert.match(r[0].reason, /「94.3」の誤り/);
  assert.match(r[1].reason, /「13.8」の誤り/);
  assert(!/誤り/.test(r[2].reason));
  assert.strictEqual(r[0].value, '94.3cm');
  assert.deepStrictEqual([r[0].cell, r[1].cell], ['D3', 'E3']);
}

// ---- ありえない範囲・小数点・入れ違い ----
{
  const r = check({ '2025-04': [943, 138], '2025-05': [94.9, 14] });
  assert.deepStrictEqual(r.map(x => [x.level, x.ym]), [['エラー', '2025-04'], ['エラー', '2025-04']], 'エラーの値は次の月の比較に使わない');
  assert.match(r[0].reason, /小数点の誤りなら 94.3cm/);
  assert.match(r[1].reason, /小数点の誤りなら 13.8kg/);
  assert.deepStrictEqual(codes({ '2025-04': [13.8, 94.3] }), ['2025-04/h/swap', '2025-04/w/swap']);
  assert.deepStrictEqual(codes({ '2025-04': [0, 13.8] }), ['2025-04/h/range']);
}

// ---- 身長の減少は 0.5cm 以上 ----
assert.deepStrictEqual(codes({ '2025-04': [94.3, 14], '2025-05': [93.9, 14] }), []);
assert.deepStrictEqual(codes({ '2025-04': [94.3, 14], '2025-05': [93.8, 14] }), ['2025-05/h/drop']);

// ---- 急な変化: 満1歳以上の1か月は ちょうど +1.5cm / ±1.5kg から ----
assert.deepStrictEqual(codes({ '2025-04': [94.3, 14], '2025-05': [95.7, 15.4] }), []);
assert.deepStrictEqual(codes({ '2025-04': [94.3, 14], '2025-05': [94.3, 12.6] }), []);
assert.deepStrictEqual(codes({ '2025-04': [94.3, 14], '2025-05': [95.8, 15.5] }), ['2025-05/h/rise', '2025-05/w/rise']);
assert.deepStrictEqual(codes({ '2025-04': [94.3, 14], '2025-05': [94.3, 12.5] }), ['2025-05/w/drop']);
{
  // 間隔があいたら標準の伸びを足す（6か月で約+3cmは普通）。比べる相手は最後に入力された月
  assert.deepStrictEqual(codes({ '2025-04': [94.3, 14], '2025-06': ['', ''], '2025-10': [98.3, 15] }), []);
  assert.match(check({ '2025-04': [94.3, 14], '2025-10': [101, 15] })[0].reason, /6か月で 6.7cm/);
  // 乳児は標準の伸びを上乗せ: 生後3→4か月（標準 +3.1cm）の +4cm は出ず、+6cm は出る
  const baby = { birthday: '2025-01-10' };
  assert.deepStrictEqual(codes({ '2025-04': [59.2, 5.8], '2025-05': [63.2, 6.6] }, baby), []);
  assert.deepStrictEqual(codes({ '2025-04': [59.2, 5.8], '2025-05': [65.2, 6.6] }, baby), ['2025-05/h/rise']);
  assert.strictEqual(base.measureRiseLimit_('h', '2025-04', '2025-05', { birthday: '2024-04-10', gender: 'male' }), 1.5, '満1歳ちょうどから 1.5');
  // 生年月日・性別が無くても判定できる
  assert.deepStrictEqual(codes({ '2025-04': [94.3, 14], '2025-05': [95.8, 14] }, { birthday: null, gender: null }), ['2025-05/h/rise']);
  assert.strictEqual(base.measureRiseLimit_('h', '2025-04', '2025-07', {}), 2.7);
}

// ---- 標準から大きく外れる: 続けて外れているときは最初の1回だけ ----
assert.deepStrictEqual(codes({ '2025-04': [105, 14], '2025-05': [105.5, 14], '2025-06': [106, 14] }), ['2025-04/h/high']);
assert.deepStrictEqual(codes({ '2025-04': [82, 14] }), ['2025-04/h/low']);
assert.deepStrictEqual(codes({ '2025-04': [105, 14] }, { gender: null }), []);

// ---- 片方だけ・未来の月。片方が読めない値なら「片方だけ」とは言わない ----
assert.deepStrictEqual(codes({ '2025-04': [94.3, ''] }), ['2025-04/w/missing']);
assert.deepStrictEqual(codes({ '2025-04': ['９４', 14] }), ['2025-04/h/unreadable']);
assert.deepStrictEqual(codes({ '2025-04': [94.3, 13.8], '2025-05': [94.4, 13.8] }, {}, '2025-04'), ['2025-05/h/future', '2025-05/w/future']);

// ---- シート全体 ----
const ym = (fy, m) => `${m >= 4 ? fy : fy + 1}-${String(m).padStart(2, '0')}`;
const A = ym(FY - 1, 5), B = ym(FY - 1, 6), C = ym(FY, 4);
function world(opts = {}) {
  const b = `${FY - 4}-05-01`;
  return makeEnv({
    email: opts.email === undefined ? 'owner@example.com' : opts.email,
    props: opts.props || {},
    sheets: {
      '園児マスター': [MH.slice(), ['1', '山田 太郎', b, '男', 'ベリー', 'tok1', '卒園', ''], ['2', '佐藤 花子', b, '女', 'ベリー', 'tok2', '', ''], ['3', '鈴木 三', '', '', 'ベリー', 'tok3', '', '']],
      '所属_年度': [['child_id', 'fy', 'class']],
      [SHEET]: [['ベリー'], ['child_id', 'name', 'class', `${A}_h`, `${A}_w`, `${B}_h`, `${B}_w`, `${C}_h`, `${C}_w`],
        ['1', '山田 太郎', 'ベリー', 95, 14, 98, 14, 103, '15kg'],   // 過去年度の急な伸び・今年度の読めない値
        ['2', '佐藤 花子', 'ベリー', 95, 14, 95.5, 14, 100.5, ''],     // 今年度の片方だけ
        ['3', '鈴木 三', 'ベリー', 95, 14, 95.5, 14, 99, 15]],
    },
  });
}
const g = (e, n) => e.sheets[n].grid;
const keys = e => g(e, REPORT).slice(1).map(r => `${r[10]}/${r[2]}/${r[5]}`).sort();
const tick = (e, cid, y) => { g(e, REPORT).find(r => r[10] === cid && r[2] === y)[0] = true; };
const J = x => JSON.stringify(x);

{
  const e = world();
  const input = J(g(e, SHEET)), master = J(g(e, '園児マスター'));
  e.runMeasureCheck();
  assert.match(e.alerts.pop(), /対象: 全期間[\s\S]*エラー（ほぼ入力ミス）: 1 件、要確認: 2 件[\s\S]*比べられない園児: 1 名/);
  assert.deepStrictEqual(keys(e), [`1/${B}/身長`, `1/${C}/体重`, `2/${C}/体重`].sort());
  const top = g(e, REPORT)[1];
  assert.deepStrictEqual([top[0], top[1], top[3], top[6]], ['', 'エラー', '山田太郎', '15kg'], 'エラーが先頭。読めない値にはチェック欄なし');
  assert.match(top[9], /^=HYPERLINK\("#gid=.*&range=I3"/);
  assert.deepStrictEqual(e.sheets[REPORT].checkboxes, [[3, 2]]);
  assert(e.props.MEASURE_CHECK_FULL_DONE_AT);

  // 2回目は今年度。直していない過去の値は残り、氏名が変わらなくても一覧から落ちない
  e.runMeasureCheck();
  assert.match(e.alerts.pop(), new RegExp(`対象: ${FY}年度`));
  assert.strictEqual(keys(e).length, 3);

  // 確認済みにすると消え、控えに残る。3回目でも出ない。全期間でも出ない
  tick(e, '1', B); tick(e, '2', C);
  e.runMeasureCheck();
  assert.match(e.alerts.pop(), /確認済みにした値: 2 件/);
  assert.deepStrictEqual(keys(e), [`1/${C}/体重`]);
  assert.strictEqual(g(e, CONF).length, 3);
  assert.strictEqual(e.sheets[CONF].hidden, true);
  e.runMeasureCheckAll();
  assert.deepStrictEqual(keys(e), [`1/${C}/体重`]);
  assert.strictEqual(g(e, CONF).length, 3, '控えを二重に書かない');
  assert.strictEqual(J(g(e, SHEET)), input, '入力シートは書き換えない');
  assert.strictEqual(J(g(e, '園児マスター')), master);

  // 値が変わったら、また出る（過去年度の値は全期間のときに）
  g(e, SHEET)[2][5] = 98.5;
  e.runMeasureCheckAll();
  assert(keys(e).includes(`1/${B}/身長`));
  // 片方だけ入力のまま、入っている側が変わっても出る
  g(e, SHEET)[3][7] = 101;
  e.runMeasureCheck();
  assert(keys(e).includes(`2/${C}/体重`));

  // 読めない値は、無理にチェックを付けても消えない
  tick(e, '1', C);
  e.runMeasureCheck();
  assert(keys(e).includes(`1/${C}/体重`));
  // すべて直すと空になる
  Object.assign(g(e, SHEET)[2], { 5: 95.5, 7: 100, 8: 15 });
  g(e, SHEET)[3][8] = 15;
  e.alerts.length = 0;
  e.runMeasureCheck();
  assert.match(e.alerts.pop(), /気になる値は見つかりませんでした/);
  assert.strictEqual(g(e, REPORT).length, 1);
}

// ---- 縦持ちログ更新: 止めずに件数だけ知らせる。結果シートは作らない ----
{
  const e = world();
  e.rebuildLogFromInput();
  assert.match(e.alerts.pop(), /^縦持ちログを更新しました。[\s\S]*エラー（ほぼ入力ミス）: 1 件、要確認: 2 件/);
  assert(!e.sheets[REPORT] && !e.sheets[CONF] && !e.props.MEASURE_CHECK_FULL_DONE_AT);
  assert.strictEqual(g(e, 'ログ_縦持ち').length, 10);
  // 結果シートでチェックを付けた直後の更新にも反映される
  e.runMeasureCheck(); tick(e, '2', C); e.alerts.length = 0;
  e.rebuildLogFromInput();
  assert.match(e.alerts.pop(), /要確認: 1 件/);
  // チェック側が失敗しても、ログの更新は成功のまま
  g(e, '園児マスター')[0][1] = '名前';
  e.rebuildLogFromInput();
  assert.match(e.alerts.pop(), /^縦持ちログを更新しました。[\s\S]*実行できませんでした/);
}

// ---- 卒園児の削除で、結果と控えからも消える ----
{
  const e = world();
  e.runMeasureCheck(); tick(e, '1', B); e.runMeasureCheck();
  const p = e.previewGraduateDelete(['1']);
  assert.deepStrictEqual([p.errors, p.others], [[], []]);
  e.applyGraduateDelete(p.fingerprint, ['1']);
  assert.deepStrictEqual(keys(e), [`2/${C}/体重`]);
  assert.strictEqual(g(e, CONF).length, 1);
}

// ---- 公開関数は管理者のみ・メニュー ----
for (const email of ['', 'staff@example.com']) {
  const e = world({ email });
  for (const fn of ['runMeasureCheck', 'runMeasureCheckAll']) assert.throws(() => e[fn](), /(取得できません|管理者のみ)/, fn);
  assert.strictEqual(e.writes.length, 0);
}
const pub = [...require('fs').readFileSync(require('path').join(__dirname, '..', 'measure-check-code'), 'utf8').matchAll(/^function (\w+[^_\W])\s*\(/gm)].map(m => m[1]);
assert.deepStrictEqual(pub.sort(), ['runMeasureCheck', 'runMeasureCheckAll', 'showMeasureResult_', 'measureCountText_'].filter(n => !n.endsWith('_')).sort());
pub.forEach(n => assert(SRC.includes(`'${n}')`), 'メニューにある: ' + n));

console.log('measure-check: all tests passed');
