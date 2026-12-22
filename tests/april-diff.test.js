// 保護者画面の年度表示で、4月の「差」を前年度の3月と比べるテスト: node tests/april-diff.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./gas-mock');

// viewer.html の本物の renderTable を取り出して、表の中身を [月, 身長, 差, 体重, 差] の配列で返す
const html = fs.readFileSync(path.join(__dirname, '..', 'viewer.html'), 'utf8');
const pick = (from, to) => {
  const a = html.indexOf(from), b = html.indexOf(to, a);
  assert(a >= 0 && b > a, from + ' が viewer.html に見つかりません');
  return html.slice(a, b);
};
const call = html.match(/^\s*(renderTable\(data\..*\);)\s*$/m)[1]; // updateView からの呼び出しもそのまま使う
const src = pick('function fmt(', 'function showLoading(') + pick('function renderTable(', 'function drawChart(');
const tableOf = data => {
  const el = { innerHTML: '' };
  new Function('document', 'data', src + '\n' + call)({ getElementById: () => el }, data);
  return [...el.innerHTML.matchAll(/<tr>(<td.*?)<\/tr>/g)]
    .map(r => [...r[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(c => c[1]));
};

const view = (log, fy = null, { birthday = '2022-05-01', gender = '男' } = {}) => {
  const e = makeEnv({ sheets: {
    '園児マスター': [['child_id', 'name', 'birthday', 'gender', 'token', 'family_id'], ['1', '山田 太郎', birthday, gender, 't1', '']],
    'ログ_縦持ち': [['child_id', 'ym', 'height', 'weight'], ...log.map(r => ['1', ...r])],
  } });
  const data = JSON.parse(JSON.stringify(e.getDataForFy('t1', fy)));
  return { data, rows: tableOf(data) };
};

const LOG = [
  ['2025-04', 90, 12], ['2025-05', 90.5, 12.1], ['2026-02', 95, 13.5], ['2026-03', 95.6, 13.8],
  ['2026-04', 96.4, 13.7], ['2026-05', 97, 14], ['2026-11', 100, 15], ['2026-12', 100.5, 15.2],
];

// 今年度: 4月は前年度3月（95.6 / 13.8）と比べる。11月（100 / 15）とは比べない
{
  const { data, rows } = view(LOG);
  assert.deepStrictEqual(rows[0], ['4月', '96.4', '+0.8', '13.7', '-0.1']);
  assert.deepStrictEqual(rows[1], ['5月', '97.0', '+0.6', '14.0', '+0.3']);
  // 「最新」カードの差は従来どおり、最新の1つ前の測定月（11月）と比べる
  assert.strictEqual(data.prev.ym, '2026-11');
  assert.deepStrictEqual(data.diff, { dh: 0.5, dw: 0.2 });
}

// 過去の年度: 前年度3月の記録が無ければ「—」。同じ年度の2月とは比べない
assert.deepStrictEqual(view(LOG, 2025).rows[0], ['4月', '90.0', '—', '12.0', '—']);

// 前年度は2月までしか無い（3月が未測定）→「—」
assert.deepStrictEqual(view(LOG.filter(r => r[0] !== '2026-03')).rows[0], ['4月', '96.4', '—', '13.7', '—']);

// 3月に身長だけ測っていれば、身長の差だけ出す
assert.deepStrictEqual(view(LOG.map(r => (r[0] === '2026-03' ? ['2026-03', 95.6, ''] : r))).rows[0], ['4月', '96.4', '+0.8', '13.7', '—']);

// 4月が未測定なら差も「—」
assert.deepStrictEqual(view(LOG.filter(r => r[0] !== '2026-04')).rows[0], ['4月', '—', '—', '—', '—']);

// 生年月日が無い子（測定のある月だけ並ぶ）: 先頭が4月なら3月と比べ、4月以外なら「—」
{
  const no = { birthday: '', gender: '' };
  assert.deepStrictEqual(view(LOG, null, no).rows[0], ['4月', '96.4', '+0.8', '13.7', '-0.1']);
  assert.deepStrictEqual(view(LOG.filter(r => r[0] !== '2026-04'), null, no).rows[0], ['5月', '97.0', '—', '14.0', '—']);
}

// 全期間: 従来どおり、先頭は「—」、4月は1つ前の測定月と比べる
{
  const { data, rows } = view(LOG, 'all');
  assert.strictEqual(data.prevMarch, null);
  assert.deepStrictEqual(rows[0].slice(1), ['90.0', '—', '12.0', '—']);
  assert.deepStrictEqual(rows[4].slice(1), ['96.4', '+0.8', '13.7', '-0.1']);
}

// 記録が1件も無くても落ちない
assert.deepStrictEqual(view([]).rows, []);

console.log('april-diff: all tests passed');
