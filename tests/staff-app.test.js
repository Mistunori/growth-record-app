// 職員用の入力画面のテスト: node tests/staff-app.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv, SRC } = require('./gas-mock');

const dir = path.join(__dirname, '..', 'staff-app');
const CODE = fs.readFileSync(path.join(dir, 'staff-code'), 'utf8');
const HTML = fs.readFileSync(path.join(dir, 'staff-input.html'), 'utf8');
const names = [...CODE.matchAll(/^function ([A-Za-z0-9_]+)\s*\(/gm)].map(m => m[1]);

const pad = n => String(n).padStart(2, '0');
const [Y, M] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit' }).format(new Date()).split('-').map(Number);
const ymAt = n => { const t = Y * 12 + M - 1 + n; return Math.floor(t / 12) + '-' + pad(t % 12 + 1); };
const NOW = ymAt(0), P1 = ymAt(-1), P2 = ymAt(-2);
const A = '入力_月次_ポピー', B = '入力_月次_ベリー';

function world(opt = {}) {
  const cols = opt.cols || [P2, P1, NOW];
  const head = ['child_id', 'name', 'class', ...cols.flatMap(m => [m + '_h', m + '_w'])];
  const sheets = {
    '園児マスター': [
      ['child_id', 'name', 'birthday', 'gender', 'class', 'token', 'parent_url', '在園／卒園', 'family_id'],
      ['1', '見本 一\u200E', '2022-05-10', '男', 'ポピー1', 'SECRET1', 'https://SECRET', '在園', 'F0001'],
      ['2', '見本 二', new Date(2022, 3, 9), '女', 'ポピー2', 'SECRET2', '', '', ''],
      ['3', '見本 三', '2024-06-01', '男', 'ベリー', 'SECRET3', '', '在園', ''],
      ['4', '見本 四', '2020-06-01', '男', 'ポピー1', 'SECRET4', '', '卒園', ''],
      ['5', '見本 五', '2022-06-01', '男', 'ポピー1', 'SECRET5', '', '在園', ''],
    ],
    [A]: [['メモ'], head, ['1', 'x', 'ポピー1', 95, 14, 95.5, 14.2, '', ''], ['2', 'x', 'ポピー2', 94, 13, 0, 0, 94.6, 'あ'], ['4', 'x', 'ポピー1'], ['99', 'x', 'ポピー1']],
    [B]: [head, ['3', 'x', 'ベリー', 80, 11]],
    [A + ' のコピー']: [head, ['1', 'x', 'ポピー1', 1, 1]],
  };
  const env = makeEnv({ sheets });
  const email = opt.email === undefined ? 'class@example.com' : opt.email;
  const props = Object.assign({ SPREADSHEET_ID: 'https://docs.google.com/spreadsheets/d/abc_DEF-1234567890/edit#gid=0' }, opt.props);
  const opened = [];
  const ss = {
    getId: () => 'abc_DEF-1234567890', getName: () => 'x', getSpreadsheetTimeZone: () => 'Asia/Tokyo',
    getSheets: () => Object.values(env.sheets), getSheetByName: n => env.sheets[n] || null,
  };
  const ctx = {
    Session: { getActiveUser: () => ({ getEmail: () => email }), getEffectiveUser: () => ({ getEmail: () => opt.effective || email }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null }) },
    SpreadsheetApp: { openById: id => { opened.push(id); if (opt.noAccess) throw new Error('権限がありません'); if (opt.partial) throw new Error('必要な権限: https://www.googleapis.com/auth/spreadsheets'); return ss; }, flush() { if (opt.onFlush) opt.onFlush(env); } },
    LockService: { getScriptLock: () => ({ tryLock: () => !opt.locked, releaseLock() {} }) },
    Utilities: { formatDate: (d, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) },
    HtmlService: {
      createHtmlOutput: h => ({ h, setTitle() { return this; }, addMetaTag() { return this; } }),
      createHtmlOutputFromFile: f => ({ f, setTitle() { return this; }, addMetaTag() { return this; } }),
    },
    ScriptApp: {
      AuthMode: { FULL: 'FULL' }, AuthorizationStatus: { REQUIRED: 'REQUIRED', NOT_REQUIRED: 'NOT_REQUIRED' },
      getAuthorizationInfo: () => ({ getAuthorizationStatus: () => (opt.partial ? 'REQUIRED' : 'NOT_REQUIRED'), getAuthorizationUrl: () => 'https://auth.example/?a=1&b="2' }),
      requireAllScopes: () => { if (opt.partial) throw new Error('許可の画面へ'); },
    },
    console: { log() {} },
  };
  const api = new Function(...Object.keys(ctx), CODE + '\nreturn {' + names.join(',') + ',MEASURE_RULES,GROWTH_REF,AGE_NODES};')(...Object.values(ctx));
  return Object.assign(api, { sheets: env.sheets, writes: env.writes, opened });
}
const item = (o = {}) => Object.assign({ id: 'a', cid: '1', ym: NOW, k: 'h', v: 96.1, base: '' }, o);

// ---- 読み込み ----
{
  const e = world(), d = e.getStaffData(null);
  assert.deepStrictEqual(e.opened, ['abc_DEF-1234567890'], 'URL から ID を取り出す');
  assert.deepStrictEqual(d.months, [NOW, P1]);
  assert.deepStrictEqual(d.order, ['ポピー', 'ベリー']);
  assert.deepStrictEqual(d.kids.map(c => [c.cid, c.name, c.grade, c.group, c.birthday, c.gender]), [
    ['1', '見本 一', 'ポピー', '1', '2022-05-10', 'male'], ['2', '見本 二', 'ポピー', '2', '2022-04-09', 'female'], ['3', '見本 三', 'ベリー', '', '2024-06-01', 'male']],
    '卒園児・マスターに無い子・コピーのシートは出さない');
  assert.deepStrictEqual(d.kids[0].prev, { h: [[P1, 95.5], [P2, 95]], w: [[P1, 14.2], [P2, 14]] });
  assert.deepStrictEqual(d.kids[1].prev.h, [[P2, 94]], '両方 0 は未入力として飛ばす');
  assert.deepStrictEqual(d.kids[1].cur, { h: { v: 94.6, text: '94.6' }, w: { v: null, text: 'あ' } });
  assert(!JSON.stringify(d).includes('SECRET') && !JSON.stringify(d).includes('F0001'), 'token・URL・family_id を渡さない');
  assert(d.notices.some(t => t.includes('99')) && d.notices.some(t => t.includes('見本 五')));
  assert.strictEqual(e.writes.length, 0, '読み込みでは何も書かない');
  assert.deepStrictEqual(e.getStaffData(P1).kids[0].prev.h, [[P2, 95]]);
  assert.throws(() => e.getStaffData(P2), /今月と先月/);
  const n = world({ cols: [P2, P1] }).getStaffData(null);
  assert(n.kids.every(c => c.noCol) && n.notices.some(t => t.includes('列が無い')));
}

// ---- 保存: 対象のセルだけに書く ----
{
  const e = world();
  assert.deepStrictEqual(e.saveMeasures([item(), item({ id: 'b', cid: '3', k: 'w', v: 11.2 })]), [{ id: 'a', status: 'ok', text: '96.1' }, { id: 'b', status: 'ok', text: '11.2' }]);
  assert.deepStrictEqual(e.writes, [[A, 3, 8, 96.1], [B, 2, 9, 11.2]]);
  // 送り直しは二重に書かない
  assert.strictEqual(e.saveMeasures([item()])[0].status, 'ok');
  assert.strictEqual(e.writes.length, 2);
  // 画面を開いたあとに変わっていたら書かない。見た値を base にすれば書ける。null は空にする
  assert.deepStrictEqual(e.saveMeasures([item({ v: 97 })])[0], { id: 'a', status: 'conflict', text: '96.1', v: 96.1 });
  assert.strictEqual(e.writes.length, 2);
  assert.strictEqual(e.saveMeasures([item({ v: 97, base: '96.1' })])[0].status, 'ok');
  assert.strictEqual(e.saveMeasures([item({ v: null, base: '97' })])[0].status, 'ok');
  assert.strictEqual(e.sheets[A].grid[2][7], '');
  // 数字として読めない値は、見えていた文字と同じときだけ直せる
  assert.strictEqual(e.saveMeasures([item({ cid: '2', k: 'w', v: 13.3 })])[0].status, 'conflict');
  assert.strictEqual(e.saveMeasures([item({ cid: '2', k: 'w', v: 13.3, base: 'あ' })])[0].status, 'ok');
}
{
  // 読み込みのあとに並べ替え・列の追加があっても、その園児のセルに書く
  const e = world(); e.getStaffData(null);
  const g = e.sheets[A].grid; [g[2], g[3]] = [g[3], g[2]]; g.forEach((r, i) => i && r.splice(3, 0, i === 1 ? '備考' : ''));
  assert.strictEqual(e.saveMeasures([item()])[0].status, 'ok');
  assert.deepStrictEqual(e.writes.pop(), [A, 4, 9, 96.1]);
}
{
  // 書いた直後に行が動いていたら、成功とは言わない
  const e = world({ onFlush: env => { const g = env.sheets[A].grid; [g[2], g[3]] = [g[3], g[2]]; } });
  const r = e.saveMeasures([item()])[0];
  assert.strictEqual(r.status, 'error'); assert.match(r.message, /動きました/);
}
{
  // 1件の失敗で、ほかは止めない
  const e = world();
  const r = e.saveMeasures([item({ cid: '77' }), item({ ym: ymAt(1) }), item({ v: '96' }), item({ v: -1 }), item({ v: NaN }), item({ k: 'x' }), item({ ym: '2000-01' }), null, item()]);
  assert.deepStrictEqual(r.map(x => x.status), [...Array(8).fill('error'), 'ok']);
  assert.strictEqual(e.writes.length, 1);
  e.sheets[B].grid.push(['1', 'x', 'ポピー1']);
  assert.match(e.saveMeasures([item({ v: 98, base: '96.1' })])[0].message, /2つ以上/);
  assert.throws(() => e.saveMeasures([]), /形式/);
  assert.throws(() => e.saveMeasures(Array(51).fill(item())), /形式/);
  assert.throws(() => world({ locked: true }).saveMeasures([item()]), /ほかの端末/);
}

// ---- 使える人 ----
{
  const cases = [
    [{ email: '' }, /公開設定/],                                   // 「自分として実行」で外の人が開いた
    [{ effective: 'owner@example.com' }, /公開設定/],              // 「自分として実行」で同じ組織の人が開いた
    [{ noAccess: true }, /編集権限があるか/],
    [{ props: { SPREADSHEET_ID: '' } }, /SPREADSHEET_ID/],
  ];
  cases.forEach(([o, re]) => {
    const e = world(o);
    assert.throws(() => e.getStaffData(null), re);
    assert.throws(() => e.saveMeasures([item()]), re);
    assert.match(e.doGet().h, re, '画面を出さずに理由を出す');
    assert.strictEqual(e.writes.length, 0);
  });
  // 許可の画面でチェックを入れ忘れた人には、共有の問題とは言わず、許可し直す案内を出す
  const p = world({ partial: true }), page = p.doGet().h;
  assert(page.includes('すべての項目にチェック') && page.includes('href="https://auth.example/?a=1&#38;b=&#34;2"'));
  assert.throws(() => p.checkStaffSetup(), /許可の画面へ/);
  assert.throws(() => p.getStaffData(null), /使う許可がありません/);
  world().checkStaffSetup();
  const e = world(); e.sheets[A].readOnly = true;
  assert.throws(() => e.getStaffData(null), /編集する権限がありません/);
  assert.strictEqual(world().doGet().f, 'staff-input');
  assert.deepStrictEqual(names.filter(n => !n.endsWith('_')).sort(), ['checkStaffSetup', 'doGet', 'getStaffData', 'saveMeasures'], '公開関数はこの4つだけ');
}

// ---- 本体と同じ基準・同じ判定 ----
{
  const e = world();
  const main = new Function('PropertiesService', 'SpreadsheetApp', SRC + '\nreturn { MEASURE_RULES, GROWTH_REF, AGE_NODES, INPUT_SHEET_EXCLUDE_PATTERNS, checkMeasureRow_ };')({}, {});
  // 身長の減少だけは、入力画面を細かく、シートのチェックをゆるくしている
  assert.deepStrictEqual([e.MEASURE_RULES.heightDrop, main.MEASURE_RULES.heightDrop], [0.1, 0.5]);
  assert.deepStrictEqual({ ...e.MEASURE_RULES, heightDrop: 0.5 }, main.MEASURE_RULES);
  assert.deepStrictEqual(e.GROWTH_REF, main.GROWTH_REF);
  assert.deepStrictEqual(e.AGE_NODES, main.AGE_NODES);
  assert(main.INPUT_SHEET_EXCLUDE_PATTERNS.every(re => CODE.includes(String(re))));

  const src = HTML.match(/\/\* CHECK-BEGIN \*\/([\s\S]*)\/\* CHECK-END \*\//)[1];
  const make = rules => new Function('RULES', 'REF', 'NODES', 'L', 'U', src + '\nreturn { check, parse, fmt };')(rules, e.GROWTH_REF, e.AGE_NODES, { h: '身長', w: '体重' }, { h: 'cm', w: 'kg' });
  const ui = make(e.MEASURE_RULES), same = make(main.MEASURE_RULES); // 判定の式は、同じ基準を渡して比べる
  let n = 0, hit = 0;
  for (const birthday of ['2026-02-03', '2025-06-20', '2024-05-05', '2021-04-02', null]) for (const gender of ['male', 'female', null])
    for (const gap of [1, 2, 6]) for (const h0 of [55, 70, 82, 95, 108]) for (const dh of [-1.1, -0.5, -0.4, 0, 0.5, 1.9, 2, 2.5, 3.2, 5, 12]) for (const dw of [-2, -1.9, 0.3, 1.9, 2, 2.6, 6]) {
      const to = '2026-12', t = 2026 * 12 + 11 - gap, from = Math.floor(t / 12) + '-' + pad(t % 12 + 1);
      const h1 = Math.round((h0 + dh) * 10) / 10, w0 = Math.round((h0 - 40) * 2.6) / 10 + 2, w1 = Math.round((w0 + dw) * 10) / 10;
      const row = { cid: '1', name: 'x', cls: 'c', sheet: B, rowNum: 2, values: [h0, w0, h1, w1], months: [{ ym: from, hCol: 0, wCol: 1 }, { ym: to, hCol: 2, wCol: 3 }] };
      const want = main.checkMeasureRow_(row, { birthday, gender }, '2099-12').filter(x => x.ym === to);
      const c = { birthday, gender, prev: { h: [[from, h0]], w: [[from, w0]] } };
      [['h', h1], ['w', w1]].forEach(([k, v]) => {
        const w = want.find(x => x.metric === k), codes = w ? w.key.split('|')[3].split('+') : [];
        assert.deepStrictEqual(same.check(c, k, v, to).codes, codes, JSON.stringify({ birthday, gender, from, h0, w0, k, v }));
        n++; if (codes.length) hit++;
      });
    }
  assert(n > 10000 && hit > 1000 && hit < n);

  assert.deepStrictEqual(['985', '98.5', '98', '1024', '102'].map(s => ui.parse(s, 'h')), [98.5, 98.5, 98, 102.4, 102]);
  assert.deepStrictEqual(['148', '14.8', '14', '85', '14.85'].map(s => ui.parse(s, 'w')), [14.8, 14.8, 14, 8.5, 14.85]);
  assert.deepStrictEqual([98, 98.5, 14.85, 0.3].map(ui.fmt), ['98.0', '98.5', '14.85', '0.3']);
  const c = { birthday: '2021-04-02', gender: 'male', prev: { h: [[P1, 108.1]], w: [[P1, 18]] } };
  assert.deepStrictEqual([ui.check(c, 'h', 108.1, NOW).codes, ui.check(c, 'h', 108, NOW).codes], [[], ['drop']]);
  assert.strictEqual(ui.check(c, 'h', 10.8, NOW).fix, 108);
  assert.match(ui.check({ ...c, prev: { h: [[P1, 100]], w: [[P1, 33]] } }, 'h', 33.5, NOW).out[0], /体重の値/);
}

// ---- 間違えて本体のプロジェクトに入れたら、黙って動かずにエラーになる ----
assert.throws(() => new Function(SRC + '\n' + CODE), /already been declared/);

console.log('staff-app: all tests passed');
