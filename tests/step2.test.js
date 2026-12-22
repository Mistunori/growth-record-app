// Step 2 のテスト（保護者画面の兄弟を family_id から作る）: node tests/step2.test.js
const assert = require('assert');
const { makeEnv } = require('./gas-mock');

const H = ['child_id', 'name', 'class', 'birthday', 'gender', 'token', 'parent_url', '在園／卒園',
  'sibling_name_1', 'sibling_token_1', 'sibling_name_2', 'sibling_token_2', 'QRコード', 'QRコードURL',
  'Merged Doc ID - 成長', 'Merged Doc URL - 成長', 'Link to merged Doc - 成長', 'Document Merge Status - 成長', 'family_id'];
const row = (cid, name, bd, tok, fid = '', status = '', sibs = []) => {
  const r = [cid, name, 'ばら', bd, '男', tok, tok ? 'https://x/exec?t=' + tok : '', status, '', '', '', '', '', 'qr', 'd', 'u', 'l', 's', fid];
  sibs.forEach((s, i) => { r[8 + i * 2] = s[0]; r[9 + i * 2] = s[1]; });
  return r;
};
const env = (grid, opts = {}) => makeEnv({ email: 'owner@example.com', ...opts, sheets: { '園児マスター': grid } });
const sibsOf = (e, grid, tok) => e.masterFindByToken_(grid, tok).siblings;

// ---- 2人・3人・4人の組がすべて出る（上限なし）。自分は含まない ----
{
  const g = [H,
    row('1', '山田 太郎', '2020-05-01', 't1', 'F0001'),
    row('2', '山田 花子', '2022-06-01', 't2', 'F0001'),
    row('3', '佐藤 一', '2019-04-10', 't3', 'F0002'),
    row('4', '佐藤 二', '2021-04-10', 't4', 'F0002'),
    row('5', '佐藤 三', '2023-04-10', 't5', 'F0002'),
    row('6', '鈴木 一', '2017-01-01', 't6', 'F0003'),
    row('7', '鈴木 二', '2018-01-01', 't7', 'F0003'),
    row('8', '鈴木 三', '2019-01-01', 't8', ' F0003 '),   // 前後の空白は無視して一致
    row('9', '鈴木 四', '2020-01-01', 't9', 'F0003'),
  ];
  const e = env(g);
  assert.deepStrictEqual(sibsOf(e, g, 't1'), [{ name: '山田花子', token: 't2' }]);
  assert.deepStrictEqual(sibsOf(e, g, 't4').map(s => s.token), ['t3', 't5']);
  assert.deepStrictEqual(sibsOf(e, g, 't6').map(s => s.token), ['t7', 't8', 't9'], '4人兄弟は3人とも出る');
  assert.deepStrictEqual(sibsOf(e, g, 't8').map(s => s.token), ['t6', 't7', 't9']);
  for (let i = 1; i <= 9; i++) assert(!sibsOf(e, g, 't' + i).some(s => s.token === 't' + i), '自分は含まない');
}

// ---- family_id 空欄同士は紐付けない。大文字小文字・表記が違えば別の組 ----
{
  const g = [H,
    row('1', 'A', '2020-01-01', 't1', ''),
    row('2', 'B', '2020-01-02', 't2', ''),
    row('3', 'C', '2020-01-03', 't3', '   '),
    row('4', 'D', '2020-01-04', 't4', 'f0001'),
    row('5', 'E', '2020-01-05', 't5', 'F0001'),
  ];
  const e = env(g);
  ['t1', 't2', 't3'].forEach(t => assert.deepStrictEqual(sibsOf(e, g, t), [], '空欄同士は兄弟にしない'));
  assert.deepStrictEqual(sibsOf(e, g, 't5'), [], '完全一致のみ');
  assert.deepStrictEqual(e.familyMembersOf_([{ familyRaw: '', cid: '1' }, { familyRaw: '', cid: '2' }], ''), []);
}

// ---- token 空欄の兄弟はスキップ、卒園児も出す（状態は見ない） ----
{
  const g = [H,
    row('1', '田中 一', '2016-04-05', 't1', 'F0001', '卒園'),
    row('2', '田中 二', '2019-04-05', '', 'F0001'),
    row('3', '田中 三', '2021-04-05', 't3', 'F0001', '在園'),
  ];
  const e = env(g);
  assert.deepStrictEqual(sibsOf(e, g, 't3'), [{ name: '田中一', token: 't1' }], '卒園児は出す・token 空欄は出さない');
  assert.deepStrictEqual(sibsOf(e, g, 't1'), [{ name: '田中三', token: 't3' }], '卒園児の画面にも在園の兄弟が出る');
}

// ---- 並び順: 生年月日（Date・文字列混在、空欄と読めない値は後ろ）→ child_id（数値順） ----
{
  const g = [H,
    row('100', 'self', '2024-01-01', 'ts', 'F0009'),
    row('12', '空欄', '', 't12', 'F0009'),
    row('5', '読めない', '不明', 't5', 'F0009'),
    row('30', '文字列', '2019/4/2', 't30', 'F0009'),
    row('10', 'Date', new Date(2019, 3, 2), 't10', 'F0009'),
    row('9', 'Date早い', new Date(2018, 11, 31), 't9', 'F0009'),
    row('2', 'ハイフン', '2020-02-03', 't2', 'F0009'),
  ];
  const e = env(g);
  assert.deepStrictEqual(sibsOf(e, g, 'ts').map(s => s.token), ['t9', 't10', 't30', 't2', 't5', 't12']);
  assert.strictEqual(e.compareChildIdForSort_('9', '10') < 0, true, 'child_id は数値順');
  assert.strictEqual(e.birthdaySortKey_('2019-13-01'), null);
  assert.strictEqual(e.birthdaySortKey_(new Date('x')), null);
}

// ---- 表示名: 半角・全角空白、\u200E などの不可視文字を除く。空なら「兄弟」 ----
{
  assert.strictEqual(e0().siblingDisplayName_({ name: '\u200e鈴木　六 ' }), '鈴木六');
  assert.strictEqual(e0().siblingDisplayName_({ name: '\u200b\ufeff山田\u200f花子\u200d' }), '山田花子');
  assert.strictEqual(e0().siblingDisplayName_({ name: ' \u3000' }), '兄弟');
  assert.strictEqual(e0().siblingDisplayName_({ name: null }), '兄弟');
  const g = [H, row('1', '\u200e鈴木 六', '2020-01-01', 't1', 'F0001'), row('2', '鈴木　七', '2021-01-01', 't2', 'F0001')];
  assert.deepStrictEqual(sibsOf(env(g), g, 't2'), [{ name: '鈴木六', token: 't1' }]);
}
function e0() { return env([H]); }

// ---- family_id 列が無くても落ちずに [] ----
{
  const H0 = H.slice(0, 18);
  const g = [H0, row('1', 'A', '2020-01-01', 't1', '', '', [['B', 't2']]).slice(0, 18), row('2', 'B', '2021-01-01', 't2', '', '', [['A', 't1']]).slice(0, 18)];
  const e = env(g);
  const m = e.masterFindByToken_(g, 't1');
  assert.deepStrictEqual(m.siblings, [], '旧 sibling 列は読まない');
  assert.strictEqual(m.child_id, '1');
}

// ---- 返り値の形は従来どおり（name / token のみ） ----
{
  const g = [H, row('1', 'A', '2020-01-01', 't1', 'F0001'), row('2', 'B', '2021-01-01', 't2', 'F0001')];
  const m = env(g).masterFindByToken_(g, 't1');
  assert.deepStrictEqual(Object.keys(m.siblings[0]).sort(), ['name', 'token']);
  assert.deepStrictEqual(Object.keys(m).sort(), ['birthday', 'child_id', 'gender', 'name', 'siblings']);
}

// ---- verifyFamilyIdSiblings: token 集合が一致（名前・順番違いのみ）/ 過不足あり ----
{
  const g = [H,
    row('1', '山田 太郎', '2020-05-01', 't1', 'F0001', '', [['花子', 't2']]),
    row('2', '山田 花子', '2022-06-01', 't2', 'F0001', '', [['山田太郎', 't1']]),
    row('3', '佐藤 一', '2019-04-10', 't3', 'F0002', '', [['佐藤三', 't5'], ['佐藤二', 't4']]),
    row('4', '佐藤 二', '2021-04-10', 't4', 'F0002', '', [['佐藤一', 't3'], ['佐藤三', 't5']]),
    row('5', '佐藤 三', '2023-04-10', 't5', 'F0002', '', [['佐藤一', 't3'], ['佐藤二', 't4']]),
    row('6', '鈴木 六', '2022-01-01', 't6'),
  ];
  const e = env(g);
  const ok = e.verifyFamilyIdSiblings_(g);
  assert.deepStrictEqual(ok.diffs, []);
  assert.strictEqual(ok.checked, 6);
  assert.deepStrictEqual(ok.infoOnly.map(d => d.cid), ['1', '3'], '名前違い（1）と並び順違い（3）だけが参考扱い');
  e.verifyFamilyIdSiblings();
  assert.match(e.alerts.at(-1), /token の差分 0 件（6 名すべて一致）/);
  assert.match(e.alerts.at(-1), /名前・並び順だけ違う 2 名/);
  assert(!/\bt\d\b/.test(e.alerts.at(-1)), 'token を画面に出さない');

  // 過不足: 6 を F0001 に入れる（増える）、5 の family_id を消す（消える）
  g[6][18] = 'F0001';
  g[5][18] = '';
  const ng = e.verifyFamilyIdSiblings_(g);
  const byCid = Object.fromEntries(ng.diffs.map(d => [d.cid, d]));
  assert.deepStrictEqual(Object.keys(byCid).sort(), ['1', '2', '3', '4', '5', '6']);
  assert.strictEqual(byCid['1'].extra, 1);
  assert.strictEqual(byCid['5'].missing, 2);
  assert.match(byCid['3'].message, /family_id で消える兄弟: 5 佐藤三/);
  assert.match(byCid['6'].message, /family_id で増える兄弟: 1 山田太郎、2 山田花子/);
  e.verifyFamilyIdSiblings();
  assert.match(e.alerts.at(-1), /token の差分 6 件（6 名中）/);
  assert(!/\bt\d\b/.test(e.alerts.at(-1)), 'token を画面に出さない');
}

// ---- verifyFamilyIdSiblings: 列が無いときは比較しないで知らせる ----
{
  const g = [H.slice(0, 18), row('1', 'A', '2020-01-01', 't1').slice(0, 18)];
  const e = env(g);
  assert.match(e.verifyFamilyIdSiblings_(g).error, /family_id 列がありません/);
  const g2 = [H.filter(h => !h.startsWith('sibling_')), ['1', 'A', 'ばら', '2020-01-01', '男', 't1', '', '', '', 'qr', 'd', 'u', 'l', 's', 'F0001']];
  assert.match(env(g2).verifyFamilyIdSiblings_(g2).error, /sibling_token_1\/2 列がない/);
}

// ---- verifyFamilyIdSiblings は管理者のみ ----
for (const email of ['', 'staff@example.com']) {
  const e = env([H], { email });
  assert.throws(() => e.verifyFamilyIdSiblings(), /(取得できません|管理者のみ)/);
}

console.log('step2: all tests passed');
