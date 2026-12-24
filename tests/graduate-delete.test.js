// 卒園児の記録の一括削除のテスト: node tests/graduate-delete.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./gas-mock');

const U = 'https://script.google.com/macros/s/AKfyc_test-123/exec';
const H = ['child_id', 'name', 'class', 'birthday', 'gender', 'token', 'parent_url', '在園／卒園',
  'sibling_name_1', 'sibling_token_1', 'sibling_name_2', 'sibling_token_2', 'QRコード', 'QRコードURL',
  'Merged Doc ID - 成長', 'Merged Doc URL - 成長', 'Link to merged Doc - 成長', 'Document Merge Status - 成長', 'family_id'];
const tok = c => 'tok' + c + 'x';
const row = (cid, name, status, fid = '', sibs = []) => {
  const r = [cid, name, 'オリーブ', '2019-05-01', '男', tok(cid), U + '?t=' + tok(cid), status, '', '', '', '', '', 'https://qr/' + tok(cid),
    'id' + cid, 'https://docs.google.com/document/d/pdf' + cid, 'link', 'done', fid];
  sibs.forEach((c, i) => { r[8 + i * 2] = '旧' + c; r[9 + i * 2] = tok(c); });
  return r;
};
const IH = ['child_id', 'name', 'class', '2025-04_h', '2025-04_w'];
const ENROLL_H = ['child_id', '氏名', '生年月日', '性別', 'クラス', '入園年度', '入力シート', '結果', '登録した child_id', '登録日時'];
const now = new Date();
const FY = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;

function world(opts = {}) {
  const conf = {
    email: opts.email === undefined ? 'owner@example.com' : opts.email,
    props: { WEBAPP_URL: U, FAMILY_ID_SEQ: '1', ...(opts.props || {}) },
    sheets: {
      '園児マスター': [H,
        row('1', '山田 太郎', '卒園', 'F0001', ['2']),        // 残る兄弟が1人
        row('2', '山田 花子', '', 'F0001', ['1']),
        row('3', '佐藤 一', '卒園', 'F0002', ['4', '5']),     // 残る兄弟が2人
        row('4', '佐藤 二', '在園', 'F0002', ['3', '5']),
        row('5', '佐藤 三', '', 'F0002', ['3', '4']),
        row('6', '鈴木 六', '卒園'),
        row('7', '高橋 七', ''),
        row('99', '田中 九', '卒園', 'F0009', ['98']),                 // 最大の child_id・family_id
        row('98', '田中 八', '卒園', 'F0009', ['99']),
      ],
      '所属_年度': [['child_id', 'fy', 'class'], ['1', 2024, 'ミモザ'], ['1', 2025, 'オリーブ'], ['2', FY, 'オリーブ'], ['3', 2025, 'オリーブ'], ['', '', ''], ['99', 2023, 'x']],
      '入力_月次_オリーブ': [['オリーブ'], IH, ['1', '山田 太郎', 'オリーブ', 110, 20], ['003', '佐藤 一', 'オリーブ', 111, 21], ['99', '田中 九', 'オリーブ', 112, 22], ['98', '田中 八', 'オリーブ', '', '']],
      '入力_月次_ベリー': [['ベリー'], IH, ['2', '山田 花子', 'オリーブ', 90, 12], ['', '', '', '', ''], ['6', '鈴木 六', 'オリーブ', 91, 13]],
      '入力_月次_オリーブ のコピー': [['控え'], IH, ['1', '山田 太郎', 'オリーブ', 110, 20]],
      'ログ_縦持ち': [['child_id', 'ym', 'height', 'weight'], ['1', '2025-04', 110, 20], ['1', '2025-05', 111, 20], ['2', '2025-04', 90, 12], ['3', '2025-04', 111, 21], ['99', '2025-04', 112, 22]],
      '新入園_登録': [ENROLL_H, ['', '山田 花子', '', '', '', '', '', '登録済', '2', ''], ['', '佐藤 一', '', '', '', '', '', '登録済', '3', ''],
        ...(opts.enroll || [])],
      '_兄弟スナップショット': [['child_id', 'siblings_sha256', 'saved_at'], ['1', 'h', 's'], ['2', 'h', 's']],
      '卒園児_節目記録': [['child_id', 'ym', 'height', 'weight', '更新日時'], ['1', '2022-04', 85, 11, ''], ['', '', '', '', ''], ['2', '2022-04', 80, 10, ''], ['003', '2022-04', 81, 10, '']],
      'わんぱくランチ_対応表': [['child_id', '園児ID', '更新日時'], ['1', '701', ''], ['2', '702', ''], ['3', '703', '']],
    },
  };
  (opts.omit || []).forEach(n => { delete conf.sheets[n]; });
  return makeEnv(conf);
}
const g = (e, n) => e.sheets[n].grid;
const ids = (e, n, c = 0, from = 1) => g(e, n).slice(from).map(r => String(r[c])).filter(Boolean);
const run = (e, cids) => { const p = e.previewGraduateDelete(cids); assert.deepStrictEqual(p.errors, []); return e.applyGraduateDelete(p.fingerprint, cids); };
const snapshot = e => JSON.stringify(Object.keys(e.sheets).map(n => [n, g(e, n)]));

// ---- 一覧: 卒園だけ、token 類は送らない ----
{
  const e = world();
  const d = e.getGraduateDeleteData();
  assert.deepStrictEqual(d.rows.map(r => r.child_id), ['1', '3', '6', '99', '98']);
  assert.deepStrictEqual(d.rows[0], { child_id: '1', name: '山田太郎', class: 'オリーブ', birthday: '2019-05-01', lastFy: 2025 });
  assert.deepStrictEqual(d.pending, []);
  const p = e.previewGraduateDelete(['1', '3']);
  const json = JSON.stringify([d, p]);
  ['tok', 'exec?t=', 'https://qr'].forEach(s => assert(!json.includes(s), '送らない: ' + s));
}

// ---- 確認画面は何も書かない。件数・影響・残るもの ----
{
  const e = world();
  const before = snapshot(e);
  const p = e.previewGraduateDelete(['3', '1']);
  assert.strictEqual(snapshot(e), before);
  assert.strictEqual(e.writes.length, 0);
  assert.strictEqual(p.canApply, true);
  const [a, b] = p.items;
  assert.deepStrictEqual([a.child_id, a.inputs, a.months, a.belongs, a.enroll], ['1', ['入力_月次_オリーブ'], 2, 2, 0]);
  assert.deepStrictEqual([b.child_id, b.inputs, b.months, b.belongs, b.enroll], ['3', ['入力_月次_オリーブ'], 1, 1, 1], '先頭ゼロつきの行も数える');
  assert.strictEqual(a.pdfUrl, 'https://docs.google.com/document/d/pdf1');
  assert.deepStrictEqual(p.others, [{ sheet: '入力_月次_オリーブ のコピー', count: 1 }]);
  const aff = p.affected.filter(Boolean);
  assert.strictEqual(aff.length, 4);
  assert(aff.some(x => /2 山田花子.*F0001.*family_id を外します/.test(x)));
  assert(!aff.some(x => /F0002/.test(x)), '2人以上残る組はそのまま');
}

// ---- 削除: 対象だけが全シートから消え、ほかの園児の行は変わらない ----
{
  const e = world();
  const keep7 = JSON.stringify(g(e, '園児マスター')[7]);
  const r = run(e, ['1', '3']);
  assert.strictEqual(r.message, '2 名の記録を削除しました。');
  assert.deepStrictEqual(ids(e, '園児マスター'), ['2', '4', '5', '6', '7', '99', '98']);
  assert.deepStrictEqual(g(e, '園児マスター')[0], H);
  assert.strictEqual(JSON.stringify(g(e, '園児マスター')[5]), keep7);
  assert.deepStrictEqual(ids(e, '入力_月次_オリーブ', 0, 2), ['99', '98']);
  assert.deepStrictEqual(ids(e, '入力_月次_ベリー', 0, 2), ['2', '6']);
  assert.deepStrictEqual(ids(e, '所属_年度'), ['2', '99']);
  assert.strictEqual(g(e, '所属_年度').length, 4, 'child_id が空の行は消さない');
  assert.deepStrictEqual(ids(e, 'ログ_縦持ち'), ['2', '99']);
  assert.deepStrictEqual(ids(e, '新入園_登録', 8), ['2']);
  assert.deepStrictEqual(ids(e, '_兄弟スナップショット'), ['2']);
  assert.deepStrictEqual(ids(e, '卒園児_節目記録'), ['2'], '印刷用に入力した節目も消す');
  assert.deepStrictEqual(ids(e, 'わんぱくランチ_対応表'), ['2'], '給食ソフトとの対応も消す');
  assert.strictEqual(g(e, '入力_月次_オリーブ のコピー').length, 3, '控えのシートには触らない');
  // 兄弟: 1人だけ残る 2 は family_id を外し、sibling_* を消す。4・5 の組は残り、3 の情報だけ消える
  const by = c => g(e, '園児マスター').find(x => x[0] === c);
  assert.deepStrictEqual([by('2')[18], by('2').slice(8, 12)], ['', ['', '', '', '']]);
  assert.deepStrictEqual([by('4')[18], by('4').slice(8, 12)], ['F0002', ['', '', '旧5', tok('5')]]);
  assert.deepStrictEqual([by('5')[18], by('5').slice(8, 12)], ['F0002', ['', '', '旧4', tok('4')]]);
  // 園児マスターに書いたのは sibling_*・family_id だけ
  assert(e.writes.filter(w => w[0] === '園児マスター' && w[1] !== 'deleteRows').every(w => (w[2] >= 9 && w[2] <= 12) || w[2] === 19));
  // 保護者画面: 本人の URL は無効、兄弟のタブから消える
  assert.strictEqual(e.getDataForFy(tok('1'), 'all'), null);
  assert.deepStrictEqual(e.getDataForFy(tok('2'), 'all').siblings, []);
  assert.deepStrictEqual(e.getDataForFy(tok('4'), 'all').siblings.map(s => s.name), ['佐藤三']);
  // 氏名・token がどのシートにも残らない（控え以外）
  Object.keys(e.sheets).filter(n => !/コピー/.test(n)).forEach(n => {
    const s = JSON.stringify(g(e, n));
    ['山田 太郎', '佐藤 一', '山田太郎', '佐藤一', tok('1'), tok('3')].forEach(x => assert(!s.includes(x), `${n} に ${x}`));
  });
  assert.deepStrictEqual(g(e, '卒園児_削除ログ').slice(1).map(x => x.slice(0, 2)), [['1', '完了'], ['3', '完了']]);
  assert.deepStrictEqual(e.getGraduateDeleteData().pending, []);
  assert.deepStrictEqual(e.verifyFamilyIdSiblings_(g(e, '園児マスター')).diffs, [], '旧リンクとの比較にも差が出ない');
}

// ---- 全員を消したシートを知らせる ----
{
  const e = world();
  assert.deepStrictEqual(run(e, ['1', '3', '98', '99']).emptiedSheets, ['入力_月次_オリーブ']);
}

// ---- 番号を再利用しない（最大の child_id・family_id を消す） ----
{
  const e = world();
  run(e, ['98', '99']);
  assert.strictEqual(e.props.CHILD_ID_SEQ, '99');
  assert.strictEqual(e.props.FAMILY_ID_SEQ, '9');
  const item = cid => [{ name: '新規 児', birthday: '2025-05-01', gender: '女', cls: 'ベリー', fy: String(FY), sheet: '', cid }];
  assert.strictEqual(e.previewEnrollmentFromModal(item('')).items[0].child_id, '100');
  assert.match(e.previewEnrollmentFromModal(item('98')).errors.join(), /98 は削除した卒園児が使っていた番号/);
  delete e.props.CHILD_ID_SEQ;                      // プロパティが消えても削除ログから分かる
  assert.strictEqual(e.previewEnrollmentFromModal(item('')).items[0].child_id, '100');
}

// ---- 拒否: 在園・空欄・いない ID・重複・空の指定・人数超過 ----
{
  const e = world();
  for (const c of ['4', '2']) assert.match(e.previewGraduateDelete([c]).errors.join(), /「卒園」ではないため/);
  assert.match(e.previewGraduateDelete(['1', '404']).errors.join(), /園児マスターにない child_id です: 404/);
  for (const bad of [null, [], [''], [null], [{}]]) assert.throws(() => e.previewGraduateDelete(bad), /(選ばれていません|正しくありません)/);
  assert.throws(() => e.previewGraduateDelete(Array.from({ length: 61 }, (_, i) => String(i + 1))), /60 名まで/);
  g(e, '園児マスター').push(row('1', '別の 子', '卒園'));
  const p = e.previewGraduateDelete(['1']);
  assert.match(p.errors.join(), /重複しています: 1/);
  assert.throws(() => e.applyGraduateDelete(p.fingerprint, ['1']), /削除しませんでした/);
  assert.strictEqual(e.writes.length, 0);
}

// ---- 登録が終わっていない新入園・書き込めないシートがあれば始めない ----
{
  const e = world({ enroll: [['', '鈴木 六', '', '', '', '', '', '処理中', '6', '']] });
  assert.match(e.previewGraduateDelete(['6']).errors.join(), /登録が終わっていません/);
  assert.deepStrictEqual(e.previewGraduateDelete(['1']).errors, []);
  e.sheets['園児マスター'].protect().locked = true;
  assert.match(e.previewGraduateDelete(['1']).errors.join(), /「園児マスター」は保護されていて/);
}

// ---- 確認後に変わっていたら何も消さない ----
{
  const e = world();
  const p = e.previewGraduateDelete(['1']);
  g(e, '園児マスター')[1][7] = '在園';
  assert.throws(() => e.applyGraduateDelete(p.fingerprint, ['1']), /削除しませんでした/);
  g(e, '園児マスター')[1][7] = '卒園';
  assert.throws(() => e.applyGraduateDelete(p.fingerprint, ['1', '3']), /何も削除していません/);
  g(e, 'ログ_縦持ち').push(['1', '2025-06', 1, 1]);
  assert.throws(() => e.applyGraduateDelete(p.fingerprint, ['1']), /何も削除していません/);
  assert.strictEqual(e.writes.length, 0);
}

// ---- どのシートで止まっても、再開すると止まらなかった場合と同じ結果になる ----
{
  const ok = world();
  run(ok, ['1', '3']);
  const strip = e => JSON.stringify(Object.keys(e.sheets).filter(n => n !== '卒園児_削除ログ').map(n => [n, g(e, n)]));
  for (const name of ['ログ_縦持ち', '入力_月次_オリーブ', '所属_年度', '新入園_登録', '_兄弟スナップショット', '園児マスター']) {
    const e = world();
    const p = e.previewGraduateDelete(['1', '3']);
    e.sheets[name].failDelete = true;
    assert.throws(() => e.applyGraduateDelete(p.fingerprint, ['1', '3']), /途中で止まりました[\s\S]*boom/, name);
    e.sheets[name].failDelete = false;
    assert.deepStrictEqual(e.getGraduateDeleteData().pending, ['1', '3']);
    assert.match(e.previewGraduateDelete(['6']).errors.join(), /途中で止まった削除があります/);
    const p2 = e.previewGraduateDelete(['1', '3']);
    assert.strictEqual(p2.resume, true);
    assert.deepStrictEqual(p2.items.map(i => i.name), ['山田太郎', '佐藤一'], '再開画面でも氏名が分かる');
    e.applyGraduateDelete(p2.fingerprint, ['1', '3']);
    assert.strictEqual(strip(e), strip(ok), name);
    assert.strictEqual(g(e, '卒園児_削除ログ').length, 3, 'ログを二重に書かない');
  }
  // 園児マスターの行まで消えた後（ログを「完了」にする直前）に止まった場合
  const e = world();
  run(e, ['1', '3']);
  g(e, '卒園児_削除ログ').slice(1).forEach(r => { r[1] = '処理中'; });
  run(e, ['1', '3']);
  assert.strictEqual(strip(e), strip(ok));
}

// ---- 消す直前に行が動いていたら、ほかの園児の行を消さずに止まる ----
{
  const e = world();
  const sh = e.sheets['所属_年度'];
  const get = sh.getRange;
  let n = 0;
  sh.getRange = (...a) => { const r = get(...a); if (a[1] === 1 && a[3] === 1 && a[2] < 6 && ++n === 1) sh.grid.splice(1, 0, ['7', FY, 'x']); return r; };
  assert.throws(() => run(e, ['1']), /行が処理中に動いた/);
  assert(ids(e, '所属_年度').includes('2') && ids(e, '所属_年度').includes('7'));
}

// ---- sibling_* 列・任意のシートが無くても動く ----
{
  const e = world({ omit: ['新入園_登録', '_兄弟スナップショット', '所属_年度'] });
  const m = g(e, '園児マスター');
  m.forEach((r, i) => { m[i] = r.filter((_, j) => j < 8 || j > 11); });
  run(e, ['1']);
  assert(!ids(e, '園児マスター').includes('1'));
}

// ---- 公開関数は管理者のみ ----
for (const email of ['', 'staff@example.com']) {
  const e = world({ email });
  for (const fn of ['openGraduateDeleteDialog', 'getGraduateDeleteData', 'previewGraduateDelete', 'applyGraduateDelete']) {
    assert.throws(() => e[fn]('x', ['1']), /(取得できません|管理者のみ)/, fn);
  }
  assert.strictEqual(e.writes.length, 0);
}

// ---- 画面 HTML ----
{
  const html = fs.readFileSync(path.join(__dirname, '..', 'graduate-delete-dialog.html'), 'utf8');
  assert(!/innerHTML|insertAdjacentHTML|document\.write/.test(html));
  assert(!/token|parent_url|QRコードURL/.test(html.replace(/token などは届かない/, '')));
}

console.log('graduate-delete: all tests passed');
