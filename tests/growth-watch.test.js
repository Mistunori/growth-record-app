// 発育の見守りリストのテスト（園児はすべて架空）: node tests/growth-watch.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv, SRC } = require('./gas-mock');

const plain = x => JSON.parse(JSON.stringify(x));
const MARK = '発育見守り_園の指定';
const addYm = (ym, n) => { const [y, m] = ym.split('-').map(Number), t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };
const MH = ['child_id', 'name', 'birthday', 'gender', 'class', 'token', 'parent_url', '在園／卒園', 'family_id'];
const kid = (id, name, birthday, gender, status = '') => [id, name, birthday, gender, 'ミモザ1', 'SECRET' + id, 'https://x/' + id, status, ''];

/** kids: { id: { b, g, status, rows: [[ym, h, w]] } } */
function world(kids, opts = {}) {
  const ids = Object.keys(kids);
  return makeEnv({
    email: opts.email === undefined ? 'owner@example.com' : opts.email,
    sheets: {
      '園児マスター': [MH, ...ids.map(id => kid(id, '園児 ' + id, kids[id].b, kids[id].g === undefined ? '男' : kids[id].g, kids[id].status))],
      '入力_月次_ミモザ': [['見出し'], ['child_id', '氏名', 'クラス', '2026-12_h', '2026-12_w'], ...ids.map(id => [id, '', '', '', ''])],
      'ログ_縦持ち': [['child_id', 'ym', 'height', 'weight'], ...ids.flatMap(id => (kids[id].rows || []).map(r => [id, ...r]))],
      ...(opts.marks ? { [MARK]: [['child_id', '指定', 'メモ', '更新日時'], ...opts.marks] } : {}),
    },
  });
}
const lib = makeEnv({});
/** 7本の線の i 番目（0=3% … 3=50% … 6=97%）の値。i は小数でもよい */
const at = (metric, age, i, g = 'male') => { const l = lib.growthWatchLines_(g, metric, age), a = Math.max(0, Math.min(5, Math.floor(i))); return Math.round((l[a] + (l[a + 1] - l[a]) * (i - a)) * 10) / 10; };
/** n か月分の記録。h・w は「何か月前」から線の位置を返す関数 */
const grow = (b, last, n, h, w) => Array.from({ length: n }, (_, i) => {
  const ago = n - 1 - i, ym = addYm(last, -ago), age = lib.calcMonthAge_(b, ym);
  return [ym, at('height', age, h(ago)), at('weight', age, w(ago))];
});
const mid = () => 3;
const B = '2023-01-10', LAST = '2026-12'; // 3歳11か月
const only = (e, id) => plain(e.getGrowthWatch()).children.find(c => c.cid === id);

// ---- 公開関数は管理者のみ ----
{
  const FNS = ['openGrowthWatchDialog', 'getGrowthWatch', 'saveGrowthWatchMark'];
  const code = fs.readFileSync(path.join(__dirname, '..', 'growth-watch-code'), 'utf8');
  assert.deepStrictEqual([...code.matchAll(/^function (\w+)\s*\(/gm)].map(m => m[1]).filter(n => !n.endsWith('_')), FNS);
  for (const email of ['', 'staff@example.com']) {
    const e = world({ 1: { b: B } }, { email });
    FNS.forEach(fn => assert.throws(() => e[fn]('1', true, ''), /(取得できません|管理者のみ)/, fn));
    assert.strictEqual(e.writes.length, 0);
  }
}

// ---- 標準の値: 区分の真ん中の月齢に置く。7本の線は下から順に並ぶ ----
{
  assert.strictEqual(lib.lookupPercentile_('male', 'weight', 1.5).p50, 4.8, '「0年1〜2月未満」の値は 1.5か月');
  assert.strictEqual(lib.lookupPercentile_('male', 'height', 11.5).p50, 73.08);
  assert.strictEqual(lib.lookupPercentile_('female', 'height', 15).p50, 75.3, '1歳以降の位置は前から正しい');
  // 国の研究班の報告書にある月ごとの中央値（男子）と、ほぼ同じになる
  [[2, 57.3, 5.34], [3, 60.8, 6.2], [6, 67.0, 7.74], [9, 70.5, 8.53], [12, 73.6, 9.09], [18, 79.4, 10.25]].forEach(([age, h, w]) => {
    assert(Math.abs(lib.lookupPercentile_('male', 'height', age).p50 - h) < .12, age + 'か月の身長');
    assert(Math.abs(lib.lookupPercentile_('male', 'weight', age).p50 - w) < .05, age + 'か月の体重');
  });
  for (const g of ['male', 'female']) for (const m of ['height', 'weight']) {
    let prev = null;
    for (let age = 0; age <= 78; age++) {
      const l = lib.growthWatchLines_(g, m, age), r = lib.lookupPercentile_(g, m, age);
      l.forEach((v, i) => { if (i) assert(v > l[i - 1], [g, m, age, i].join()); if (prev) assert(v >= prev[i], [g, m, age, i].join()); });
      [[0, r.p3], [3, r.p50], [6, r.p97]].forEach(([i, v]) => assert(Math.abs(l[i] - v) < .006));
      prev = l;
    }
    assert.strictEqual(lib.growthWatchLines_(g, m, 79), null);
  }
  assert(Math.abs(lib.growthWatchZ_('male', 'height', 40, lib.growthWatchLines_('male', 'height', 40)[1]) + 1.282) < 1e-9);
}

// ---- 真ん中で安定している園児は載らない。開いただけでは何も書かない ----
{
  const e = world({ 1: { b: B, rows: grow(B, LAST, 12, mid, mid) } });
  const d = plain(e.getGrowthWatch());
  assert.deepStrictEqual([d.total, d.newest, d.children, d.others.map(o => o.cid)], [1, LAST, [], ['1']]);
  assert.strictEqual(e.writes.length, 0);
  assert(!/SECRET|https:/.test(JSON.stringify(d)), 'token や URL は送らない');
}

// ---- 外れている ----
{
  const age = lib.calcMonthAge_(B, LAST), p3 = at('height', age, 0), p97 = at('weight', age, 6);
  const rows = grow(B, LAST, 12, mid, mid);
  const set = (h, w) => { const r = rows.map(x => x.slice()); r[11] = [LAST, h, w]; return r; };
  const near = 3;
  let e = world({ 1: { b: B, rows: set(Math.round((p3 - 1.2) * 10) / 10, rows[11][2]) }, 2: { b: B, rows: set(rows[11][1], Math.round((p97 + .5) * 10) / 10) }, 3: { b: B, rows: set(p3, rows[11][2]) } });
  assert.deepStrictEqual([only(e, '1').kind, only(e, '1').why], ['out', ['身長が3%の線より1.2cm下です']], 'ずれた項目だけが理由に出る');
  assert.deepStrictEqual(only(e, '2').why, ['体重が97%の線より0.5kg上です']);
  assert.strictEqual(only(e, '3').kind, 'soon', '線ちょうどは外れていない');
  // いつから外れているか。途中で戻っていたら、戻ったあとから数える
  const low = grow(B, LAST, 20, ago => (ago <= 14 && ago !== 13 ? -1 : 1), mid);
  assert.deepStrictEqual(only(world({ 1: { b: B, rows: low } }), '1').why.length, 1);
  assert.match(only(world({ 1: { b: B, rows: low } }), '1').why[0], /（1年前から）$/);
}

// ---- 外れそう① このまま進むと3か月以内に外へ ----
{
  const e = world({
    1: { b: B, rows: grow(B, LAST, 12, ago => .35 + ago * .12, mid) },   // 近づいている
    2: { b: B, rows: grow(B, LAST, 12, () => .35, mid) },                // 端の近くで安定
    3: { b: B, rows: grow(B, LAST, 12, ago => Math.max(.1, .8 - ago * .1), mid) }, // 端から離れている
    4: { b: B, rows: grow(B, LAST, 3, ago => .35 + ago * .2, mid) },     // 記録が少ない
  });
  assert.strictEqual(only(e, '1').kind, 'soon');
  assert.match(only(e, '1').why[0], /^身長が3%の線に近づいています（あと\d\.\dcm）$/);
  ['2', '3', '4'].forEach(id => assert.strictEqual(only(e, id), undefined, id));
}

// ---- 外れそう② 半年で2本またいだ ----
{
  const e = world({
    1: { b: B, rows: grow(B, LAST, 12, mid, ago => 2.5 + Math.min(ago, 6) * .3) }, // 90%の下 → 25〜50%
    2: { b: B, rows: grow(B, LAST, 12, mid, ago => 2.6 + Math.min(ago, 6) * .1) }, // 1本だけ
    3: { b: B, rows: grow(B, LAST, 12, ago => 4.4 - Math.min(ago, 6) * .3, mid) }, // 上へ
  });
  assert.deepStrictEqual(only(e, '1').why, ['体重が6か月で、75%と50%の線を下へまたぎました']);
  assert.strictEqual(only(e, '2'), undefined);
  assert.deepStrictEqual(only(e, '3').why, ['身長が6か月で、50%と75%の線を上へまたぎました']);
}

// ---- 6歳3か月を過ぎたら動きは見ない（標準の値が同じになり、伸びただけで上がって見える）。6歳6か月を過ぎたら比べない ----
{
  const b78 = '2020-06-10', b80 = '2020-04-10';
  const steady = b => Array.from({ length: 12 }, (_, i) => [addYm(LAST, i - 11), 116 + i * .5, 20 + i * .15]);
  const e = world({ 1: { b: b78, rows: steady(b78) }, 2: { b: b80, rows: steady(b80) } }, { marks: [['2', '指定', '', '']] });
  const d = plain(e.getGrowthWatch());
  assert.deepStrictEqual(d.children.map(c => [c.cid, c.kind, c.why]), [['2', 'flag', []]]);
  assert.deepStrictEqual(d.unjudged.map(u => u.name), ['園児 2']);
}

// ---- 読めない・足りないデータ ----
{
  const rows = grow(B, LAST, 12, mid, mid);
  rows[11] = [LAST, 1002, rows[11][2]];
  const e = world({
    1: { b: B, rows }, 2: { b: '', rows: grow(B, LAST, 6, mid, mid) }, 3: { b: B, g: '', rows: grow(B, LAST, 6, mid, mid) },
    4: { b: B, rows: [] }, 5: { b: B, status: '卒園', rows: grow(B, LAST, 6, () => -2, mid) },
  }, { marks: [['1', '指定', '', ''], ['2', '指定', '', ''], ['3', '指定', '', ''], ['4', '指定', '', '']] });
  const d = plain(e.getGrowthWatch()), by = id => d.children.find(c => c.cid === id);
  assert.strictEqual(d.total, 4, '卒園児は入れない');
  assert.strictEqual(by('5'), undefined);
  assert.strictEqual(by('1').kind, 'flag');
  assert.strictEqual(by('1').points[11].h, null);
  assert.match(by('1').notes[0], /2026年12月の身長 1002cm は、ありえない値/);
  assert.deepStrictEqual(['1', '2', '3', '4'].map(id => by(id).byAge), [true, false, true, false]);
  assert.deepStrictEqual(d.unjudged.map(u => u.name), ['園児 2', '園児 3', '園児 4']);
}

// ---- 園の指定とメモ ----
{
  const e = world({ 1: { b: B, rows: grow(B, LAST, 12, mid, mid) }, 2: { b: B, rows: grow(B, LAST, 12, mid, () => -1) }, 9: { b: B, status: '卒園' } });
  let d = plain(e.saveGrowthWatchMark('1', true, ' 食が細い\nとの相談 '));
  assert.deepStrictEqual(d.children.map(c => [c.cid, c.kind, c.flag, c.memo]), [['1', 'flag', true, '食が細い との相談'], ['2', 'out', false, '']]);
  assert.deepStrictEqual(e.sheets[MARK].grid[1].slice(0, 3), ['1', '指定', '食が細い との相談']);
  e.saveGrowthWatchMark('2', false, '受診済み');
  d = plain(e.saveGrowthWatchMark('2', true, '受診済み'));
  assert.strictEqual(e.sheets[MARK].grid.length, 3, '同じ園児は同じ行に書く');
  assert.deepStrictEqual([d.children[1].kind, d.children[1].flag], ['out', true], '外れている子は、指定しても上の組のまま');
  d = plain(e.saveGrowthWatchMark('1', false, '食が細い との相談'));
  assert.deepStrictEqual([d.children.map(c => c.cid), d.others[0].memo], [['2'], '食が細い との相談'], '指定を外してもメモは残る');
  e.saveGrowthWatchMark('1', false, '');
  assert.deepStrictEqual(e.sheets[MARK].grid[1], ['', '', '', '']);
  assert.throws(() => e.saveGrowthWatchMark('1', true, 'あ'.repeat(76)), /75 文字まで/);
  assert.throws(() => e.saveGrowthWatchMark('1', true, '=A1'), /記号は使えません/);
  assert.throws(() => e.saveGrowthWatchMark('9', true, ''), /園児が見つかりません/);
  assert.throws(() => e.saveGrowthWatchMark('', true, ''), /園児が見つかりません/);
  assert(e.writes.every(w => w[0] === MARK), 'ほかのシートには書かない');
}

// ---- 画面 HTML ----
{
  const html = fs.readFileSync(path.join(__dirname, '..', 'growth-watch-dialog.html'), 'utf8');
  assert(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|<\?/.test(html));
  assert(!/token|parent_url|QRコード/.test(html));
  const called = [...html.matchAll(/call\('(\w+)'/g)].map(m => m[1]);
  assert(called.length >= 4);
  called.forEach(fn => assert(new RegExp(`^function ${fn}\\(`, 'm').test(SRC), fn));
}

console.log('growth-watch: all tests passed');
