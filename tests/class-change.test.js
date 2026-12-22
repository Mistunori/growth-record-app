// クラス替え・進級のテスト: node tests/class-change.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./gas-mock');

const U = 'https://script.google.com/macros/s/AKfyc_test-123/exec';
const now = new Date();
const FY = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
const H = ['child_id', 'name', 'class', 'birthday', 'gender', 'token', 'parent_url', '在園／卒園', 'sibling_name_1', 'sibling_token_1',
  'sibling_name_2', 'sibling_token_2', 'QRコード', 'QRコードURL', 'Merged Doc ID - 成長', 'Merged Doc URL - 成長', 'Link to merged Doc - 成長', 'Document Merge Status - 成長', 'family_id'];
const row = (cid, name, cls, status = '在園', fid = '') => [cid, name, cls, '2021-05-01', '男', `tok${cid}x`, `${U}?t=tok${cid}x`, status, '', '', '', '',
  'IMG', `https://qr/tok${cid}x`, 'id', 'url', 'link', 'done', fid];
const M = [`${FY - 1}-04`, `${FY}-04`, `${FY}-05`, `${FY + 1}-04`];
const IH = ['child_id', 'name', 'class', ...M.flatMap(ym => [`${ym}_h`, `${ym}_w`])];
const IH2 = ['child_id', 'name', 'class', ...[...M].reverse().flatMap(ym => [`${ym}_h`, `${ym}_w`])]; // 列の並びが違うシート
const inp = (cid, name, cls, ...vals) => [cid, name, cls, ...vals];
const ENROLL_H = ['child_id', '氏名', '生年月日', '性別', 'クラス', '入園年度', '入力シート', '結果', '登録した child_id', '登録日時'];

// タブ名は「変更後」（来年度のクラス名）。ポピー1・ポピー2 の園児はミントのタブにいる
function world(opts = {}) {
  const sheets = {
    '園児マスター': [H,
      row('1', '山田 太郎', 'ポピー1', '在園', 'F0001'), row('2', '佐藤 花', 'ポピー1', ''), row('3', '鈴木 次郎', 'ポピー2'),
      row('4', '田中 三葉', 'ラズベリー'), row('5', '高橋 五月', 'オリーブ'), row('6', '伊藤 六花', 'オリーブ', '卒園'),
      row('7', '新入 七海', 'ベリー')],
    '所属_年度': [['child_id', 'fy', 'class'], ['1', FY - 1, 'ベリー'], ['1', FY, 'ポピー1'], ['2', FY, 'ポピー1'], ['3', FY, 'ポピー2'],
      ['4', FY, 'ラズベリー'], ['5', FY, 'オリーブ'], ['6', FY - 1, 'オリーブ'], ['7', FY + 1, 'ベリー']],
    '入力_月次_ミント': [['ミント'], IH, inp('1', '山田 太郎', 'ポピー1', 90, 12, 95, 13, 96, 0, '', ''), inp('2', '佐藤 花', 'ポピー1', '', '', 94, 13), inp('3', '鈴木 次郎', 'ポピー2', '', '', 93, 13)],
    '入力_月次_ラズベリー': [['ラズベリー'], IH, inp('004', '田中 三葉', 'ラズベリー', 80, 10, 85, 11)],
    '入力_月次_ベリー': [['ベリー'], IH, inp('7', '新入 七海', 'ベリー')],
    '入力_月次_ポピー': [['ポピー'], IH2],
    [`入力_月次_${FY}年度卒園`]: [['卒園'], IH, inp('5', '高橋 五月', 'オリーブ', 100, 15, 105, 17), inp('6', '伊藤 六花', 'オリーブ', 101, 15)],
    'ログ_縦持ち': [['child_id', 'ym', 'height', 'weight']],
    '新入園_登録': [ENROLL_H, ...(opts.enroll || [])],
  };
  return makeEnv({ email: opts.email === undefined ? 'owner@example.com' : opts.email, props: { WEBAPP_URL: U }, sheets });
}
const g = (e, n) => e.sheets[n].grid;
const snap = e => JSON.stringify(Object.keys(e.sheets).map(n => [n, g(e, n)]));
const master = (e, c) => g(e, '園児マスター').find(r => String(r[0]) === c);
const belongs = (e, c) => g(e, '所属_年度').slice(1).filter(r => r[0] === c).map(r => [r[1], r[2]]);
const inputOf = (e, c) => Object.keys(e.sheets).filter(n => n.startsWith('入力_月次_') && g(e, n).slice(2).some(r => String(r[0]).replace(/^0+/, '') === c));
const mid = (...items) => ({ mode: 'mid', items: items.map(([cid, to]) => ({ cid, to })) });
const PROMOTE = [['1', 'ミント1'], ['2', 'ミント2'], ['3', 'ポピー1'], ['4', 'ポピー2'], ['5', '卒園']]; // 3 は留年でシートが変わる
const year = (items = PROMOTE, fy = FY + 1) => ({ mode: 'year', fy, items: items.map(([cid, to]) => ({ cid, to })) });
const run = (e, req, ok) => { const p = e.previewClassChange(req); assert.deepStrictEqual(p.errors, []); return e.applyClassChange(p.fingerprint, req, ok); };
const logOf = e => { e.rebuildLogFromInput(); assert(/縦持ちログを更新しました/.test(e.alerts[e.alerts.length - 1]), e.alerts[e.alerts.length - 1]); return JSON.stringify(g(e, 'ログ_縦持ち').filter(r => r[0] !== '')); };
const WRITABLE = [3, 8]; // class・在園／卒園

// ---- 初期データ・確認結果: token 類を含まない、在園児だけ、何も書かない ----
{
  const e = world();
  const before = snap(e);
  const d = e.getClassChangeData();
  assert.deepStrictEqual(d.rows.map(r => r.child_id), ['1', '2', '3', '4', '5', '7']);
  assert.deepStrictEqual(d.rows[0], { child_id: '1', name: '山田太郎', class: 'ポピー1', birthday: '2021-05-01', sheet: '入力_月次_ミント', classNow: 'ポピー1', classNext: '' });
  assert.deepStrictEqual([d.fyNow, d.fyNext, d.pendingCount], [FY, FY + 1, 0]);
  ['ポピー1', 'ラベンダー'].forEach(c => assert(d.classes.includes(c)));
  const json = JSON.stringify([d, e.previewClassChange(mid(['1', 'ポピー2'])), e.previewClassChange(year())]);
  ['tok', 'exec?t=', 'https://qr', 'token', 'parent_url'].forEach(s => assert(!json.includes(s), s));
  assert.strictEqual(snap(e), before);
  assert.strictEqual(e.writes.length, 0);
}

// ---- 年度途中: シートが変わる園児。記録は列の並びが違っても年月で写り、縦持ちログは変わらない ----
{
  const e = world();
  const log = logOf(e);
  const others = JSON.stringify([master(e, '2'), master(e, '4')]);
  e.sheets['入力_月次_ミント'].notes['3,6'] = '再測定';
  e.writes.length = 0;
  const p = e.previewClassChange(mid(['1', 'ポピー2']));
  assert.deepStrictEqual([p.items[0].fromSheet, p.items[0].toSheet, p.items[0].moves], ['入力_月次_ミント', '入力_月次_ポピー', true]);
  run(e, mid(['1', 'ポピー2']));
  assert.strictEqual(master(e, '1')[2], 'ポピー2');
  assert.deepStrictEqual(belongs(e, '1'), [[FY - 1, 'ベリー'], [FY, 'ポピー2']], '今年度の行だけ上書き、過去は残る');
  assert.deepStrictEqual(inputOf(e, '1'), ['入力_月次_ポピー']);
  const r = g(e, '入力_月次_ポピー')[2];
  assert.deepStrictEqual(r.slice(0, 3), ['1', '山田 太郎', 'ポピー2']);
  const val = c => r[IH2.indexOf(c)];
  assert.deepStrictEqual([val(`${FY - 1}-04_h`), val(`${FY}-04_h`), val(`${FY}-05_h`), val(`${FY}-05_w`)], [90, 95, 96, 0]);
  assert.strictEqual(e.sheets['入力_月次_ポピー'].notes['3,' + (IH2.indexOf(`${FY}-04_h`) + 1)], '再測定');
  assert.strictEqual(JSON.stringify([master(e, '2'), master(e, '4')]), others);
  assert(e.writes.filter(w => w[0] === '園児マスター').every(w => WRITABLE.includes(w[2])), '園児マスターは class・在園／卒園 だけ');
  assert.strictEqual(logOf(e), log, '縦持ちログは変わらない');
  assert.deepStrictEqual(g(e, 'クラス替え_ログ')[1].slice(0, 6), ['1', '年度途中', String(FY), 'ポピー1', 'ポピー2', '完了']);
  assert(!JSON.stringify(g(e, 'クラス替え_ログ')).includes('山田'));
}

// ---- 年度途中: シートが変わらなければ行は動かず、所属・入力シートの行が無ければ追加する ----
{
  const e = world();
  run(e, mid(['2', 'ミント1']));
  assert.deepStrictEqual([inputOf(e, '2'), g(e, '入力_月次_ミント')[3][2], g(e, '入力_月次_ミント').length], [['入力_月次_ミント'], 'ミント1', 5]);
  g(e, '入力_月次_ベリー').pop();
  const p = e.previewClassChange(mid(['7', 'ラズベリー']));
  assert.match(p.warnings.join(), /来年度.*の行（ベリー）があります/);
  run(e, mid(['7', 'ラズベリー']));
  assert.deepStrictEqual(belongs(e, '7'), [[FY + 1, 'ベリー'], [FY, 'ラズベリー']]);
  assert.deepStrictEqual(inputOf(e, '7'), ['入力_月次_ラズベリー']);
  assert.match(e.previewClassChange(mid(['7', 'ラズベリー'])).errors.join(), /変更するところがありません/);
}

// ---- 年度末: 進級・留年・卒園・登録済み ----
{
  const e = world();
  const log = logOf(e);
  e.writes.length = 0;
  const p = e.previewClassChange(year());
  assert.deepStrictEqual(p.already.map(x => [x.child_id, x.fyClass]), [['7', 'ベリー']]);
  assert.deepStrictEqual(p.items.filter(i => i.graduate).map(i => i.child_id), ['5']);
  assert.deepStrictEqual(p.items.filter(i => i.moves).map(i => i.child_id), ['3', '4'], 'タブ名を変えたクラスの園児は動かない');
  assert.strictEqual(p.needsRenameOk, false);
  const kept = JSON.stringify(master(e, '7')), grads = JSON.stringify(g(e, `入力_月次_${FY}年度卒園`));
  run(e, year());
  assert.deepStrictEqual(belongs(e, '1'), [[FY - 1, 'ベリー'], [FY, 'ポピー1'], [FY + 1, 'ミント1']]);
  assert.deepStrictEqual(['1', '2', '3', '4'].map(c => master(e, c)[2]), ['ミント1', 'ミント2', 'ポピー1', 'ポピー2']);
  assert.deepStrictEqual(['1', '2', '3', '4'].map(c => inputOf(e, c).join()), ['入力_月次_ミント', '入力_月次_ミント', '入力_月次_ポピー', '入力_月次_ポピー']);
  assert.deepStrictEqual([master(e, '5')[7], master(e, '5')[2], belongs(e, '5')], ['卒園', 'オリーブ', [[FY, 'オリーブ']]]);
  assert.strictEqual(JSON.stringify(g(e, `入力_月次_${FY}年度卒園`)), grads, '卒園児の行は残る');
  assert.strictEqual(JSON.stringify(master(e, '7')), kept);
  assert.strictEqual(g(e, '園児マスター').length, 8);
  assert(e.writes.filter(w => w[0] === '園児マスター').every(w => WRITABLE.includes(w[2])));
  assert.strictEqual(logOf(e), log);
  // もう一度開いても対象がなく、二重に追加されない
  const before = snap(e);
  const again = e.previewClassChange(year([['1', '']]));
  assert.deepStrictEqual([again.errors, again.items, again.canApply, again.already.length], [[], [], false, 5]);
  assert.throws(() => e.applyClassChange(again.fingerprint, year([['1', '']])), /変更する園児がいません/);
  assert.match(e.previewClassChange(year([['1', 'オリーブ']])).errors.join(), /行（ミント1）がすでにある/);
  assert.strictEqual(snap(e), before);
}

// ---- 所属_年度に name 列（child_id, name, fy, class）があれば氏名も入れる。数式の列には入れない ----
for (const formula of [false, true]) {
  const e = world();
  const b = g(e, '所属_年度');
  b.forEach((r, i) => { b[i] = [r[0], i ? '氏名' : 'name', r[1], r[2]]; });
  if (formula) e.sheets['所属_年度'].formulas = { '1,2': '=ARRAYFORMULA(x)' };
  run(e, year());
  assert.deepStrictEqual(b.find(r => r[0] === '1' && r[2] === FY + 1), ['1', formula ? '' : '山田 太郎', FY + 1, 'ミント1']);
}

// ---- 年度末: 同じシートへ移しつつ、園児ごとにクラス名を分ける。再開・fingerprint も同じ ----
{
  const S = '入力_月次_オリーブ', from = '入力_月次_ミモザ';
  const classWorld = () => {
    const e = world();
    ['1', '2', '3', '4'].forEach(c => { const cls = c < '3' ? 'ミモザ1' : 'ミモザ2'; master(e, c)[2] = cls; g(e, '所属_年度').filter(r => r[0] === c && r[1] === FY).forEach(r => { r[2] = cls; }); });
    e.addSheet(from, [['ミモザ'], IH, inp('1', '山田 太郎', 'ミモザ1', 90, 12), inp('2', '佐藤 花', 'ミモザ1', 91, 12), inp('3', '鈴木 次郎', 'ミモザ2', 92, 12), inp('4', '田中 三葉', 'ミモザ2', 93, 12)]);
    e.addSheet(S, [['オリーブ'], IH]);
    g(e, '入力_月次_ミント').length = 2;
    g(e, '入力_月次_ラズベリー').length = 2;
    return e;
  };
  // 元クラスをまたいで組を入れ替える: 1・3 → オリーブ1、2・4 → オリーブ2
  const to = { 1: 'オリーブ1', 2: 'オリーブ2', 3: 'オリーブ1', 4: 'オリーブ2' };
  const req = (over = {}) => ({ mode: 'year', fy: FY + 1, items: [...['1', '2', '3', '4'].map(cid => ({ cid, sheet: S, to: to[cid], ...(over[cid] || {}) })), { cid: '5', sheet: '卒園', to: '' }] });
  const check = e => {
    ['1', '2', '3', '4'].forEach(c => {
      assert.strictEqual(master(e, c)[2], to[c]);
      assert.deepStrictEqual(belongs(e, c).filter(b => b[0] === FY + 1), [[FY + 1, to[c]]]);
      assert(belongs(e, c).some(b => b[0] === FY && /^ミモザ/.test(b[1])), '今年度の行は残る');
      assert.deepStrictEqual(inputOf(e, c), [S]);
      const r = g(e, S).find(x => x[0] === c);
      assert.deepStrictEqual([r[2], r[3], r[4]], [to[c], 89 + Number(c), 12]);
    });
    assert.deepStrictEqual([master(e, '5')[7], master(e, '5')[2]], ['卒園', 'オリーブ']);
  };
  const e = classWorld();
  const p = e.previewClassChange(req());
  assert.deepStrictEqual(p.errors, []);
  assert.deepStrictEqual(p.items.map(i => [i.child_id, i.fromSheet, i.toSheet, i.from, i.to, i.moves]).slice(0, 2),
    [['1', from, S, 'ミモザ1', 'オリーブ1', true], ['2', from, S, 'ミモザ1', 'オリーブ2', true]]);
  assert.strictEqual(p.needsRenameOk, true);
  // 確認後に1人の組だけ変えた指定・シートの変更では、何も書かない
  assert.throws(() => e.applyClassChange(p.fingerprint, req({ 2: { to: 'オリーブ1' } }), true), /何も書き込んでいません/);
  assert.strictEqual(e.writes.length, 0);
  // 途中で止めて（元の行を消すところ）再開しても、組は入れ替わらない
  e.sheets[from].failDelete = true;
  assert.throws(() => e.applyClassChange(p.fingerprint, req(), true), /途中で止まりました/);
  e.sheets[from].failDelete = false;
  const r = e.previewClassChange({ mode: 'resume' });
  assert.deepStrictEqual([r.errors, r.items.map(i => i.to)], [[], ['オリーブ1', 'オリーブ2', 'オリーブ1', 'オリーブ2', '卒園']]);
  assert.throws(() => e.applyClassChange(p.fingerprint, { mode: 'resume' }), /何も書き込んでいません/);
  e.applyClassChange(r.fingerprint, { mode: 'resume' });
  check(e);
  const e2 = classWorld();
  run(e2, req(), true);
  check(e2);
  // タブ名を先に変えた場合（園児がすでに移動先シートにいる）は、行を動かさずクラス名だけ分ける
  const e3 = classWorld();
  g(e3, S).push(...g(e3, from).splice(2));
  assert(e3.previewClassChange(req()).items.every(i => !i.moves));
  run(e3, req());
  check(e3);

  // 不整合・指定漏れ
  const errs = over => classWorld().previewClassChange(req(over)).errors.join('\n');
  assert.match(errs({ 1: { to: 'ベリー1' } }), /1 山田太郎: 移動先シート「入力_月次_オリーブ」とクラス「ベリー1」が合いません/);
  assert.match(errs({ 1: { to: 'オリーブ１' } }), /入力シートを決められません/);
  assert.match(errs({ 1: { to: '' } }), /クラス名が指定されていない園児が 1 名います: 1 山田太郎/);
  assert.match(errs({ 1: { sheet: '', to: '' } }), /移動先が指定されていない園児が 1 名/);
  assert.strictEqual(errs({ 1: { sheet: '変更しない', to: '' } }), '');
  assert.throws(() => errs({ 1: { to: '卒園' } }), /移動先シートの欄/);
}

// ---- 指定漏れ・変更しない・不正なクラス名 ----
{
  const e = world();
  const p = e.previewClassChange(year([['1', 'ミント1'], ['2', ''], ['3', 'ポピー１'], ['4', 'さくら'], ['5', '変更しない']]));
  assert.match(p.errors.join('\n'), /指定されていない園児が 1 名います: 2 佐藤花/);
  assert.match(p.errors.join('\n'), /3 鈴木次郎: クラス「ポピー１」から入力シートを決められません/);
  assert.match(p.errors.join('\n'), /4 田中三葉: クラス「さくら」/);
  assert.deepStrictEqual(p.skipped.map(x => x.child_id), ['5']);
  assert.strictEqual(p.canApply, false);
  assert.match(e.previewClassChange(year([['1', 'ミント1']])).errors.join(), /指定されていない園児が 4 名/, '画面から届かなかった園児も漏れに数える');
  assert.match(e.previewClassChange(mid(['1', '卒園'])).errors.join(), /決められません/);
  assert.match(e.previewClassChange(mid(['1', 'オリーブ'])).errors.join(), /「入力_月次_オリーブ」が対象の入力シートにありません/);
  assert.match(e.previewClassChange(mid(['6', 'ポピー1'], ['404', 'ポピー1'])).errors.join(), /すでに「卒園」.*園児マスターにない child_id です: 404/);
  assert.match(e.previewClassChange(mid(['1', 'ポピー9'])).warnings.join(), /ポピー9.*まだ無いクラス名/);
  const bad = mid(['1', 'ポピー１']);
  assert.throws(() => e.applyClassChange(e.previewClassChange(bad).fingerprint, bad), /実行しませんでした/);
  for (const r of [null, {}, { mode: 'x' }, mid(), year(PROMOTE, FY + 2), { mode: 'resume' }]) assert.throws(() => e.previewClassChange(r));
  assert.throws(() => e.previewClassChange(mid(...Array.from({ length: 21 }, (_, i) => [String(i + 1), 'ポピー1']))), /20 名まで/);
  assert.strictEqual(e.writes.length, 0);
}

// ---- 移動先に月の列が無い・違う値がある・シートが保護されているなら、始めない ----
{
  const e = world();
  g(e, '入力_月次_ポピー')[1] = IH2.filter(h => !h.startsWith(`${FY - 1}-04`));
  assert.match(e.previewClassChange(mid(['1', 'ポピー1'])).errors.join(), new RegExp(`列がありません: ${FY - 1}-04_h、${FY - 1}-04_w`));
  const e2 = world();
  g(e2, '入力_月次_ポピー').push(['1', '山田 太郎', 'ポピー1']);
  assert.match(e2.previewClassChange(mid(['1', 'ポピー1'])).errors.join(), /シート横断の child_id 重複/);
  const e3 = world();
  e3.sheets['入力_月次_ポピー'].protect().locked = true;
  assert.match(e3.previewClassChange(mid(['1', 'ポピー1'])).errors.join(), /保護されていて/);
  const e4 = world({ enroll: [['', '新入 七海', '', '', '', '', '', '処理中', '7', '']] });
  assert.match(e4.previewClassChange(mid(['7', 'ミント1'])).errors.join(), /登録が終わっていません/);
}

// ---- タブ名の変更を忘れているとき: 画面でチェックしない限り実行しない ----
{
  const e = world();
  const req = year([['1', 'ポピー1'], ['2', 'ポピー1'], ['3', 'ポピー2'], ['4', 'ラズベリー'], ['5', '卒園']]);
  const p = e.previewClassChange(req);
  assert.strictEqual(p.needsRenameOk, true);
  assert.match(p.renameHints[0], /「入力_月次_ミント」の 3 名のうち 3 名/);
  assert.throws(() => e.applyClassChange(p.fingerprint, req), /タブ名の変更/);
  assert.strictEqual(e.writes.length, 0);
  run(e, req, true);
  assert.deepStrictEqual(inputOf(e, '1'), ['入力_月次_ポピー']);
}

// ---- 確認後に変わっていたら何も書かない ----
for (const change of [
  e => { master(e, '2')[2] = 'ミント9'; },
  e => { g(e, '所属_年度').push(['99', FY, 'x']); },
  e => { g(e, '入力_月次_ミント')[2][5] = 99; },
  e => { g(e, '入力_月次_ミント').splice(2, 0, ['']); },
]) {
  const e = world();
  const p = e.previewClassChange(mid(['1', 'ポピー2']));
  change(e);
  const before = snap(e);
  assert.throws(() => e.applyClassChange(p.fingerprint, mid(['1', 'ポピー2'])), /何も書き込んでいません/);
  assert.strictEqual(snap(e), before);
  assert.throws(() => e.applyClassChange(p.fingerprint, mid(['1', 'ポピー1'])), /何も書き込んでいません/);
}

// ---- 何回目の書き込みで止まっても、再開すると止まらなかった場合と同じ結果になる ----
{
  const strip = e => JSON.stringify(Object.keys(e.sheets).filter(n => n !== 'クラス替え_ログ').sort().map(n => [n, g(e, n)]));
  for (const req of [mid(['1', 'ポピー2'], ['4', 'ミント1']), year()]) {
    const ok = world();
    run(ok, req);
    let stopped = 0;
    for (let k = 1; ; k++) {
      const e = world();
      const p = e.previewClassChange(req);
      // k 回目の書き込み（ログを書いたあと）で例外にする
      let n = 0, armed = true;
      Object.keys(e.sheets).forEach(name => {
        const sh = e.sheets[name], get = sh.getRange, del = sh.deleteRows;
        const tick = () => { if (armed && ++n === k) throw new Error('boom'); };
        sh.getRange = (...a) => { const r = get(...a); ['setValue', 'setValues'].forEach(f => { const orig = r[f]; r[f] = v => { tick(); return orig(v); }; }); return r; };
        sh.deleteRows = (...a) => { tick(); return del(...a); };
      });
      let threw = false;
      try { e.applyClassChange(p.fingerprint, req); } catch (err) { threw = true; assert.match(err.message, /途中で止まりました[\s\S]*boom/); }
      armed = false;
      if (!threw) break;
      stopped++;
      assert(e.getClassChangeData().pendingCount > 0);
      assert.match(e.previewClassChange(mid(['2', 'ミント1'])).errors.join(), /途中で止まったクラス替えがあります/);
      const r = e.previewClassChange({ mode: 'resume' });
      assert.deepStrictEqual([r.resume, r.errors], [true, []], `${k} 回目`);
      e.applyClassChange(r.fingerprint, { mode: 'resume' });
      assert(strip(e) === strip(ok), `${req.mode} ${k} 回目の書き込みで停止`);
      assert.strictEqual(e.getClassChangeData().pendingCount, 0);
    }
    assert(stopped > 5, String(stopped));
  }
}

// ---- 公開関数は管理者のみ ----
for (const email of ['', 'staff@example.com']) {
  const e = world({ email });
  for (const fn of ['openClassChangeDialog', 'getClassChangeData', 'previewClassChange', 'applyClassChange']) {
    assert.throws(() => e[fn]('x', mid(['1', 'ポピー2'])), /(取得できません|管理者のみ)/, fn);
  }
  assert.strictEqual(e.writes.length, 0);
}
{
  const src = fs.readFileSync(path.join(__dirname, '..', 'class-change-code'), 'utf8');
  const open = [...src.matchAll(/^function ([A-Za-z0-9]+)\(.*\{\n(.*)\n/gm)];
  assert.strictEqual(open.length, 4);
  open.forEach(m => assert.strictEqual(m[2].trim(), 'requireAdmin_();', m[1]));
}

// ---- 画面 HTML ----
{
  const html = fs.readFileSync(path.join(__dirname, '..', 'class-change-dialog.html'), 'utf8');
  assert(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(html));
  assert(!/token|parent_url|QRコードURL/.test(html.replace(/token などは届かない/, '')));
}

console.log('class-change: all tests passed');
