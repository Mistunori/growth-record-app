// フェーズ2 PR-B（新入園登録）のテスト: node tests/phase2b.test.js
const assert = require('assert');
const { makeEnv } = require('./gas-mock');

const U = 'https://script.google.com/macros/s/AKfyc_test-123/exec';
const now = new Date();
const FY = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
const H = ['child_id', 'name', 'class', 'birthday', 'gender', 'token', 'parent_url', '在園／卒園',
  'sibling_name_1', 'sibling_token_1', 'sibling_name_2', 'sibling_token_2', 'QRコード', 'QRコードURL',
  'Merged Doc ID - 成長', 'Merged Doc URL - 成長', 'Link to merged Doc - 成長', 'Document Merge Status - 成長', 'family_id'];
const row = (cid, name, cls, bd, tok, fid = '', sibs = []) => {
  const r = [cid, name, cls, bd, '男', tok, U + '?t=' + tok, '', '', '', '', '', '', 'qr' + tok, 'd', 'u', 'l', 's', fid];
  sibs.forEach((s, i) => { r[8 + i * 2] = s[0]; r[9 + i * 2] = s[1]; });
  return r;
};
const inputHeader = ['child_id', 'name', 'class', '2026-04_h', '2026-04_w'];
const ENROLL_H = ['child_id', '氏名', '生年月日', '性別', 'クラス', '入園年度', '入力シート', '結果', '登録した child_id', '登録日時'];
const er = (name, bd, cls, fy, sheet = '', cid = '') => [cid, name, bd, '女', cls, String(fy), sheet, '', '', ''];
const RES = 7, REC = 8;

function makeWorld(enrollRows, opts = {}) {
  const master = [H,
    row('1', '山田 太郎', 'ばら', '2020-05-01', 't1', 'F0001', [['花子', 't2']]),
    row('2', '山田 花子', 'もも', '2022-06-01', 't2', 'F0001', [['太郎', 't1']]),
    row('3', '佐藤 一', 'ばら', '2019-04-10', 't3', 'F0002', [['二', 't4'], ['三', 't5']]),
    row('4', '佐藤 二', 'もも', '2021-04-10', 't4', 'F0002', [['一', 't3'], ['三', 't5']]),
    row('5', '佐藤 三', 'ベリー', '2024-04-10', 't5', 'F0002', [['一', 't3'], ['二', 't4']]),
    row('6', '鈴木 六', 'もも', '2022-01-01', 't6'),
    row('7', '高橋 七', 'ばら', '2020-02-02', 't7', 'F0003'),
    row('8', '高橋 八', 'もも', '2021-03-03', 't8', 'F0003'),
  ];
  return makeEnv({
    email: 'owner@example.com',
    props: { WEBAPP_URL: U, FAMILY_ID_SEQ: '3', ...(opts.props || {}) },
    sheets: {
      '園児マスター': opts.master ? opts.master(master) : master,
      '所属_年度': [['child_id', 'fy', 'class'], ['1', FY, 'ばら'], ['20', FY - 3, 'さくら']], // 退園者の 20 も採番の基準
      '入力_月次_ベリー': [['ベリー'], inputHeader, ['5', '佐藤 三', 'ベリー', '', '']],
      '入力_月次_ラベンダー': [['ラベンダー'], inputHeader],
      '入力_月次_ラズベリー': [['ラズベリー'], inputHeader, ['9', 'x', 'ラズベリー', '', '']],
      ...(opts.allClassSheets ? Object.fromEntries(['ポピー', 'ミント', 'ミモザ', 'オリーブ'].map(c => ['入力_月次_' + c, [[c], inputHeader]])) : {}),
      ...(opts.extraSheets || {}),
      '入力_月次_ばら': opts.baraBroken ? [['ばら'], ['id', 'name']] : [['ばら'], inputHeader, ['1', '山田 太郎', 'ばら', '', '']],
      ...(opts.noEnrollSheet ? {} : { '新入園_登録': [opts.enrollHeader || ENROLL_H, ...enrollRows] }),
    },
  });
}
const grid = (e, n) => e.sheets[n].grid;

// ---- 正常系 ----
{
  const e = makeWorld([
    er('山田 三子', '2024-06-01', 'ベリー', FY),                    // クラス ベリー → 入力_月次_ベリー
    er('鈴木 七海', '2025-05-05', 'ラベンダー', FY + 1),            // クラス ラベンダー → 入力_月次_ラベンダー
    er('伊藤 四郎', '2023-01-01', 'ばら', FY, '入力_月次_ばら'),     // 対応表に無いクラス → 手動指定
  ]);
  const p = e.previewEnrollment();
  assert.deepStrictEqual(p.errors, []);
  assert.strictEqual(p.canApply, true);
  assert.deepStrictEqual(p.items.map(i => [i.child_id, i.idSource, i.sheet]),
    [['21', '自動採番予定', '入力_月次_ベリー'], ['22', '自動採番予定', '入力_月次_ラベンダー'], ['23', '自動採番予定', '入力_月次_ばら']]);
  assert(!('family_id' in p.items[0]) && !('newPairs' in p), '兄弟の情報は扱わない');
  assert.deepStrictEqual(p.warnings.filter(w => /クラス/.test(w)).map(w => w.replace(/^.*（(.*)）: .*$/, '$1')), ['鈴木 七海'], 'マスターに無いクラス名（ラベンダー）だけ注意');
  assert(!/"t\d"/.test(JSON.stringify(p)) && !JSON.stringify(p).includes('exec?t='), 'プレビューに token を含めない');

  const w0 = e.writes.length;
  const r = e.applyEnrollment(p.fingerprint);
  assert.match(r.message, /3 名を登録しました/);
  assert.match(r.message, /兄弟グループ管理/);
  const mw = e.writes.slice(w0).filter(w => w[0] === '園児マスター');
  assert(mw.every(w => w[2] !== 13), 'M列（QRコード）には書かない');
  assert(mw.every(w => w[2] < 15 || w[2] > 18), 'AutoCrat 列（O〜R）には書かない');

  const g = grid(e, '園児マスター');
  const byId = id => g.find(x => String(x[0]) === id);
  const r21 = byId('21'), r22 = byId('22'), r23 = byId('23');
  assert.strictEqual(g.indexOf(r21), 9, 'マスターの最後の child_id の次の行に追加');
  assert.strictEqual(r21[1], '山田 三子');
  assert.strictEqual(r21[18] ?? '', '', 'family_id は空のまま');
  assert.match(r21[5], /^[0-9a-f]{40}$/);
  assert.strictEqual(r21[6], U + '?t=' + r21[5]);
  assert.match(r21[13], /qrserver.*data=/);
  assert.strictEqual(r21[12] ?? '', '');
  assert.strictEqual(r22[18] ?? '', '');
  assert.strictEqual(e.props.FAMILY_ID_SEQ, '3', 'family_id を発行しない');
  assert.strictEqual(r23[18] ?? '', '');
  assert(mw.every(w => w[2] < 9 || w[2] > 12) && mw.every(w => w[2] !== 19), 'sibling 列・family_id 列には書かない');
  assert.deepStrictEqual(byId('1').slice(8, 12), ['花子', 't2', '', ''], '既存の兄弟には触れない');
  // 入力シート・所属_年度
  assert.deepStrictEqual(grid(e, '入力_月次_ベリー')[3].slice(0, 3), ['21', '山田 三子', 'ベリー']);
  assert.deepStrictEqual(grid(e, '入力_月次_ラベンダー')[2].slice(0, 3), ['22', '鈴木 七海', 'ラベンダー']);
  assert.strictEqual(grid(e, '入力_月次_ラズベリー').length, 3, 'ラズベリーには入れない');
  assert.deepStrictEqual(grid(e, '所属_年度').slice(3).map(x => x.slice(0, 3)), [['21', FY, 'ベリー'], ['22', FY + 1, 'ラベンダー'], ['23', FY, 'ばら']]);
  // 結果の書き戻し
  assert.deepStrictEqual(grid(e, '新入園_登録').slice(1).map(x => [x[RES], x[REC]]), [['登録済', '21'], ['登録済', '22'], ['登録済', '23']]);
  assert(grid(e, '新入園_登録').slice(1).every(x => x[0] === ''), '元の child_id 列（空欄）はそのまま');
  // もう一度開いても登録する行はない
  const p2 = e.previewEnrollment();
  assert.strictEqual(p2.items.length, 0);
  assert.strictEqual(p2.canApply, false);
}

// ---- 検証エラー ----
{
  const e = makeWorld([
    er('A', '2024-06-01', 'ベリー', ''),                                  // 入園年度なし
    er('B', '2024-06-01', 'ベリー', FY - 1),                              // 前年度
    er('C', '2023-06-01', 'ばら', FY),                                    // 対応表に無いクラス・指定なし
    er('D', '2024-06-01', 'ベリー', FY, '入力_月次_ない'),                 // 存在しない入力シート
    er('山田 太郎', '2020-05-01', 'ばら', FY, '入力_月次_ばら'),            // 重複登録
    er('J', '2024/13/01', 'ベリー', FY),                                  // 読めない生年月日
  ]);
  const p = e.previewEnrollment();
  const msg = p.errors.join('\n');
  [/2行目（A）: 入園年度を西暦4桁/, /3行目（B）: 入園年度 \d{4} は今年度/, /4行目（C）: クラス「ばら」は自動振り分けの対応表にありません（組番号は半角数字で、例: ポピー1）。「入力シート」列で指定してください/,
    /5行目（D）: 入力シート「入力_月次_ない」/, /6行目（山田 太郎）: 同じ氏名・生年月日の園児がすでに/, /7行目（J）: 生年月日を読み取れません/,
  ].forEach(re => assert.match(msg, re));
  assert.strictEqual(p.canApply, false);
  assert.strictEqual(p.summary, '');
  assert.throws(() => e.applyEnrollment(p.fingerprint), /エラーがあるため登録しませんでした/);
}
// ---- 振り分け（クラス名ベース） ----
{
  const classes = ['ラベンダー', 'ラズベリー', 'ベリー', 'ポピー', 'ミント', 'ミモザ', 'オリーブ'];
  const e = makeWorld(classes.map((c, i) => er('子' + i, `2022-0${i + 1}-01`, c, FY)), { allClassSheets: true });
  const p = e.previewEnrollment();
  assert.deepStrictEqual(p.errors, []);
  assert.deepStrictEqual(p.items.map(i => i.sheet), classes.map(c => '入力_月次_' + c), '7クラスすべて自動振り分け（ラズベリーを含む）');
  e.applyEnrollment(p.fingerprint);
  assert.deepStrictEqual(grid(e, '入力_月次_ラズベリー').at(-1).slice(0, 3), ['22', '子1', 'ラズベリー']);
}
{
  const e = makeWorld([
    er('手動優先', '2022-01-01', 'ベリー', FY, '入力_月次_ラベンダー'),   // 対応表よりも手動指定を優先
    er('表に無い・手動', '2022-01-02', 'ばら', FY, '入力_月次_ばら'),     // 対応表に無いクラスでも手動指定なら OK
    er('表に無い・空欄', '2022-01-03', 'さくら', FY),                    // エラー
    er('シートが無い', '2022-01-04', 'ポピー', FY),                      // 入力_月次_ポピー が無い → エラー
    er('toString', '2022-01-05', 'toString', FY),                       // Object.prototype のキーを通さない
    er('constructor', '2022-01-06', 'constructor', FY),
    er('クラス空欄', '2022-01-07', '', FY),                               // 「クラスが空です」だけ
  ]);
  const p = e.previewEnrollment();
  assert.deepStrictEqual(p.items.slice(0, 2).map(i => i.sheet), ['入力_月次_ラベンダー', '入力_月次_ばら']);
  const msg = p.errors.join('\n');
  assert.match(msg, /（表に無い・空欄）: クラス「さくら」は自動振り分けの対応表にありません/);
  assert.match(msg, /（シートが無い）: 振り分け先「入力_月次_ポピー」が対象の入力シートにありません/);
  assert.match(msg, /（toString）: クラス「toString」は自動振り分けの対応表にありません/);
  assert.match(msg, /（constructor）: クラス「constructor」は自動振り分けの対応表にありません/);
  const blank = p.errors.filter(x => x.includes('（クラス空欄）'));
  assert.deepStrictEqual(blank.map(x => x.replace(/^.*）: /, '')), ['クラスが空です'], 'クラス空欄でエラーを重ねない');
  assert(!/手動優先|表に無い・手動/.test(msg));
}
{
  // INPUT_SHEETS で対象から外れたシートには振り分けない
  const e = makeWorld([er('A', '2022-01-01', 'ベリー', FY)], { props: { INPUT_SHEETS: '入力_月次_ラベンダー,入力_月次_ばら' } });
  assert.match(e.previewEnrollment().errors.join(), /振り分け先「入力_月次_ベリー」が対象の入力シートにありません/);
}

// ---- child_id の手入力と自動採番 ----
{
  // 手入力（既存最大より大きい 50）と空欄が混在: 空欄は 51 から
  const e = makeWorld([
    er('手入力', '2024-06-01', 'ベリー', FY, '', '50'),
    er('自動1', '2024-07-01', 'ベリー', FY),
    er('自動2', '2024-08-01', 'ベリー', FY),
  ]);
  const p = e.previewEnrollment();
  assert.deepStrictEqual(p.errors, []);
  assert.deepStrictEqual(p.items.map(i => [i.child_id, i.idSource]), [['50', '手入力'], ['51', '自動採番予定'], ['52', '自動採番予定']]);
  e.applyEnrollment(p.fingerprint);
  const eg = grid(e, '新入園_登録');
  assert.deepStrictEqual(eg.slice(1).map(x => [x[0], x[REC]]), [['50', '50'], ['', '51'], ['', '52']], '元の入力は残し、確定した ID を書き戻す');
  assert(grid(e, '園児マスター').some(x => x[0] === '50'));
}
{
  // 手入力が既存最大より小さい未使用番号でも採用、空欄は既存最大＋1（21）
  const e = makeWorld([er('手入力', '2024-06-01', 'ベリー', FY, '', '15'), er('自動', '2024-07-01', 'ベリー', FY)]);
  assert.deepStrictEqual(e.previewEnrollment().items.map(i => i.child_id), ['15', '21']);
}
{
  // 形式エラー（生の値で判定）と重複エラー
  const e = makeWorld([
    er('全角', '2024-06-01', 'ベリー', FY, '', '３０'),
    er('空白', '2024-06-02', 'ベリー', FY, '', ' 31'),
    er('途中空白', '2024-06-03', 'ベリー', FY, '', '3 2'),
    er('記号', '2024-06-04', 'ベリー', FY, '', '33-1'),
    er('英字', '2024-06-05', 'ベリー', FY, '', 'A34'),
    er('卒園児と重複', '2024-06-06', 'ベリー', FY, '', '8'),
    er('所属と重複', '2024-06-07', 'ベリー', FY, '', '20'),
    er('入力シートと重複', '2024-06-08', 'ベリー', FY, '', '9'),
    er('先頭ゼロ', '2024-06-09', 'ベリー', FY, '', '007'),
    er('バッチ1', '2024-06-10', 'ベリー', FY, '', '40'),
    er('バッチ2', '2024-06-11', 'ベリー', FY, '', '040'),
  ], { master: g => { g[8][7] = '卒園'; return g; } });
  const msg = e.previewEnrollment().errors.join('\n');
  ['全角', '空白', '途中空白', '記号', '英字'].forEach(n => assert.match(msg, new RegExp(`（${n}）: child_id「.*」は半角数字だけ`)));
  assert.match(msg, /（卒園児と重複）: child_id 8 は園児マスターにすでにあります/);
  assert.match(msg, /（所属と重複）: child_id 20 は所属_年度にすでにあります/);
  assert.match(msg, /（入力シートと重複）: child_id 9 は入力シートにすでにあります（入力_月次_ラズベリー 3行目）/);
  assert.match(msg, /（先頭ゼロ）: child_id 007 は園児マスターにすでにあります/);
  assert.match(msg, /（バッチ2）: child_id 40 が 新入園_登録 11行目と重複/);
}
{
  // 数値セルの手入力も半角数字として受け付ける
  const e = makeWorld([er('数値', '2024-06-01', 'ベリー', FY, '', 60)]);
  assert.deepStrictEqual(e.previewEnrollment().items.map(i => [i.child_id, i.idSource]), [['60', '手入力']]);
}

// ---- 「登録済」の行はスキップ ----
{
  const done = er('済んだ子', '2024-05-01', 'ベリー', FY); done[RES] = '登録済'; done[REC] = '19';
  const e = makeWorld([done, er('新しい子', '2024-06-01', 'ベリー', FY)]);
  const p = e.previewEnrollment();
  assert.deepStrictEqual(p.items.map(i => i.name), ['新しい子']);
}

// ---- 園児マスターのフィルタ範囲の案内 ----
{
  const e = makeWorld([er('A', '2024-06-01', 'ベリー', FY)]);
  e.sheets['園児マスター'].getFilter = () => ({ getRange: () => ({ getLastRow: () => 9 }) });
  const r = e.applyEnrollment(e.previewEnrollment().fingerprint);
  assert.match(r.message, /フィルタ範囲（9行目まで）の外に行が追加されました。フィルタの範囲を 10行目まで広げてください（データ > フィルタを削除 のあと、範囲を選び直して フィルタを作成）/);
}

// ---- WEBAPP_URL 未設定・形式不正なら中止 ----
for (const url of [undefined, 'https://script.google.com/macros/s/x/dev']) {
  const e = makeWorld([er('A', '2024-06-01', 'ベリー', FY)], { props: { WEBAPP_URL: url } });
  if (url === undefined) delete e.props.WEBAPP_URL;
  assert.match(e.previewEnrollment().errors.join(), /WEBAPP_URL/);
  assert.throws(() => e.applyEnrollment('x'), /WEBAPP_URL/);
  e.openEnrollDialog();
  assert.match(e.alerts.at(-1), /WEBAPP_URL/);
  assert.strictEqual(e.dialogs.length, 0);
}

// ---- 途中で止まっても二重登録しない（再開） ----
{
  const e = makeWorld([er('伊藤 四郎', '2023-01-01', 'ばら', FY, '入力_月次_ばら'), er('次の子', '2024-06-01', 'ベリー', FY)], { baraBroken: true });
  const p = e.previewEnrollment();
  assert.deepStrictEqual(p.errors, []);
  assert.throws(() => e.applyEnrollment(p.fingerprint), /2行目（伊藤 四郎）の登録中に止まりました（0 名は登録済み）/);
  const eg = grid(e, '新入園_登録');
  assert.match(eg[1][RES], /^処理中（エラー: /);
  assert.strictEqual(eg[1][REC], '21');
  assert.strictEqual(eg[2][RES], '', '止まった後の行には手を付けない');
  // 原因を直して再開
  grid(e, '入力_月次_ばら')[1] = inputHeader.slice();
  const p2 = e.previewEnrollment();
  assert.deepStrictEqual(p2.errors, []);
  assert.deepStrictEqual(p2.items.map(i => [i.child_id, i.resume]), [['21', true], ['22', false]]);
  e.applyEnrollment(p2.fingerprint);
  assert.strictEqual(grid(e, '園児マスター').filter(x => String(x[0]) === '21').length, 1, 'マスターに二重に追加しない');
  assert.strictEqual(grid(e, '所属_年度').filter(x => String(x[0]) === '21').length, 1);
  assert.deepStrictEqual(grid(e, '新入園_登録').slice(1).map(x => x[RES]), ['登録済', '登録済']);
}

// ---- 自動採番は入力シートにだけ残った ID とも衝突しない・入力シートの重複はエラー ----
{
  const e = makeWorld([er('A', '2024-06-01', 'ベリー', FY)]);
  grid(e, '入力_月次_ラズベリー').push(['30', '入力シートだけ', 'ラズベリー', '', '']);
  assert.deepStrictEqual(e.previewEnrollment().items.map(i => i.child_id), ['31']);
  grid(e, '入力_月次_ラズベリー').push(['030', '重複', 'ラズベリー', '', '']);
  const p = e.previewEnrollment();
  assert.match(p.errors.join(), /入力シート: シート内の child_id 重複: 30/);
  assert.strictEqual(p.canApply, false);
}

// ---- 確認後にシートが変わったら保存しない ----
{
  const e = makeWorld([er('A', '2024-06-01', 'ベリー', FY)]);
  const p = e.previewEnrollment();
  grid(e, '新入園_登録')[1][4] = 'ラベンダー';
  assert.throws(() => e.applyEnrollment(p.fingerprint), /変更されました/);
}

// ---- 組番号つきクラス名（ポピー1 など） ----
{
  const e = makeWorld([
    er('ポピー1の子', '2021-05-01', 'ポピー1', FY),
    er('ポピー2の子', '2021-05-02', 'ポピー2', FY),
    er('ラベンダーの子', '2025-05-03', 'ラベンダー', FY),
    er('ポピー3の子', '2021-05-04', 'ポピー3', FY),       // マスターに無い組番号 → 注意のみ
  ], { allClassSheets: true, master: g => { g[6][2] = 'ポピー1'; g[8][2] = 'ポピー2'; g[7][2] = 'ラベンダー'; return g; } });
  const p = e.previewEnrollment();
  assert.deepStrictEqual(p.errors, []);
  assert.deepStrictEqual(p.items.map(i => [i.class, i.sheet]),
    [['ポピー1', '入力_月次_ポピー'], ['ポピー2', '入力_月次_ポピー'], ['ラベンダー', '入力_月次_ラベンダー'], ['ポピー3', '入力_月次_ポピー']]);
  const cw = p.warnings.filter(w => /クラス/.test(w));
  assert.strictEqual(cw.length, 1);
  assert.match(cw[0], /（ポピー3の子）: クラス「ポピー3」は園児マスターにまだ無いクラス名です/);
  e.applyEnrollment(p.fingerprint);
  const g = grid(e, '園児マスター');
  assert.deepStrictEqual(g.slice(-4).map(x => x[2]), ['ポピー1', 'ポピー2', 'ラベンダー', 'ポピー3'], 'class は数字を外さない元の名前');
  assert.deepStrictEqual(grid(e, '入力_月次_ポピー').slice(2).map(x => x[2]), ['ポピー1', 'ポピー2', 'ポピー3']);
  assert.deepStrictEqual(grid(e, '所属_年度').slice(3).map(x => x[2]), ['ポピー1', 'ポピー2', 'ラベンダー', 'ポピー3']);
}
{
  const e = makeWorld([
    er('全角', '2021-05-01', 'ポピー１', FY),
    er('組', '2021-05-02', 'ポピー組', FY),
    er('数字だけ', '2021-05-03', '1', FY),
    er('間に数字', '2021-05-04', 'ポ1ピー', FY),
  ], { allClassSheets: true });
  const msg = e.previewEnrollment().errors.join('\n');
  ['全角', '組', '数字だけ', '間に数字'].forEach(n => assert.match(msg, new RegExp(`（${n}）: クラス「.*」は自動振り分けの対応表にありません`)));
  assert.strictEqual(e.enrollSheetForClass_('ラベンダー1'), '入力_月次_ラベンダー');
  assert.strictEqual(e.enrollSheetForClass_('toString1'), null);
}

// ---- 兄弟列の無い登録シート・sibling 列を削除済みの園児マスターでも登録できる ----
{
  const e = makeWorld([er('A', '2024-06-01', 'ベリー', FY)], {
    master: g => g.map(r => r.filter((_, j) => j < 8 || j > 11)),
  });
  const p = e.previewEnrollment();
  assert.deepStrictEqual(p.errors, []);
  e.applyEnrollment(p.fingerprint);
  const g = grid(e, '園児マスター');
  const fcol = g[0].indexOf('family_id');
  const added = g.find(x => String(x[0]) === '21');
  assert.strictEqual(added[fcol] ?? '', '', 'family_id は空のまま');
  assert.match(added[5], /^[0-9a-f]{40}$/);
}
{
  // 以前の登録シート（兄弟の child_id・family_id 列つき）でも、その列は無視して登録できる
  const oldH = ['child_id', '氏名', '生年月日', '性別', 'クラス', '入園年度', '入力シート', '兄弟の child_id', 'family_id', '結果', '登録した child_id', '登録日時'];
  const e = makeWorld([['', 'A', '2024-06-01', '女', 'ベリー', String(FY), '', '1', 'F0001', '', '', '']], { enrollHeader: oldH });
  const p = e.previewEnrollment();
  assert.deepStrictEqual(p.errors, []);
  e.applyEnrollment(p.fingerprint);
  const g = grid(e, '園児マスター');
  assert.strictEqual(g.find(x => String(x[0]) === '21')[18] ?? '', '');
  assert.deepStrictEqual(g.filter(x => x[18] === 'F0001').length, 2, '既存の組は変わらない');
  assert.deepStrictEqual(grid(e, '新入園_登録')[1].slice(9, 11), ['登録済', '21']);
}

// ---- 入力シートのフィルタ範囲の案内 ----
{
  const e = makeWorld([er('A', '2024-06-01', 'ベリー', FY), er('B', '2025-06-01', 'ラベンダー', FY)]);
  e.sheets['入力_月次_ベリー'].getFilter = () => ({ getRange: () => ({ getLastRow: () => 3 }) });
  e.sheets['入力_月次_ラベンダー'].getFilter = () => ({ getRange: () => ({ getLastRow: () => 10 }) });
  const r = e.applyEnrollment(e.previewEnrollment().fingerprint);
  assert.match(r.message, /「入力_月次_ベリー」のフィルタ範囲（3行目まで）の外に行が追加されました。フィルタの範囲を 4行目まで広げてください。/);
  assert.doesNotMatch(r.message, /入力_月次_ラベンダー」のフィルタ/, '範囲内なら案内しない');
}

// ---- モーダル画面からの登録 ----
const mi = (name, birthday, cls, extra = {}) => Object.assign({ name, birthday, gender: '女', cls, fy: String(FY), sheet: '', cid: '' }, extra);
{
  const e = makeWorld([], { allClassSheets: true, master: g => { g[6][2] = 'ポピー1'; return g; } });
  const d = e.getEnrollModalInitData();
  assert(d.classes.includes('ポピー1') && d.classes.includes('ラベンダー') && d.classes.includes('ばら'), 'マスターのクラス＋学年名');
  assert.strictEqual(new Set(d.classes).size, d.classes.length, '重複なし');
  assert.deepStrictEqual(d.classes, d.classes.slice().sort((a, b) => a.localeCompare(b, 'ja', { numeric: true })));
  assert(d.inputSheets.includes('入力_月次_ポピー'));
  assert.deepStrictEqual([d.fyNow, d.fyNext], [FY, FY + 1]);
  assert.strictEqual(d.pendingCount, 0);
  const json = JSON.stringify(d);
  assert(!/"t\d"|exec\?t=|qrt|token|parent_url|QRコードURL/.test(json), '初期データに token 系を含めない');
}
{
  // 正常: 複数人・組番号つき・自動採番・手入力ID。登録ログ（新入園_登録）は無くても作る
  const e = makeWorld([], { allClassSheets: true, noEnrollSheet: true, master: g => { g[6][2] = 'ポピー1'; return g; } });
  assert.strictEqual(e.getEnrollModalInitData().pendingCount, 0, '登録ログが無くても動く');
  const items = [
    mi('ポピーの子', '2021-05-01', 'ポピー1'),
    mi('ポピー三組', '2021-05-02', 'ポピー3', { gender: '' }),
    mi('手入力の子', '2025-05-03', 'ラベンダー', { cid: '50', fy: String(FY + 1) }),
    mi('手動シート', '2024-05-04', 'ばら', { sheet: '入力_月次_ばら' }),
  ];
  const p = e.previewEnrollmentFromModal(items);
  assert.deepStrictEqual(p.errors, []);
  assert.strictEqual(p.canApply, true);
  assert.deepStrictEqual(p.items.map(i => [i.label, i.child_id, i.idSource, i.class, i.sheet]), [
    ['1人目', '51', '自動採番', 'ポピー1', '入力_月次_ポピー'], ['2人目', '52', '自動採番', 'ポピー3', '入力_月次_ポピー'],
    ['3人目', '50', '手入力', 'ラベンダー', '入力_月次_ラベンダー'], ['4人目', '53', '自動採番', 'ばら', '入力_月次_ばら']]);
  assert.match(p.warnings.join('\n'), /2人目（ポピー三組）: クラス「ポピー3」は園児マスターにまだ無いクラス名です/);
  assert.match(p.warnings.join('\n'), /2人目（ポピー三組）: 性別が空です/);
  assert(!/"t\d"|exec\?t=|token/.test(JSON.stringify(p)), '確認結果に token を含めない');
  const w0 = e.writes.length;
  const r = e.applyEnrollmentFromModal(p.fingerprint, items);
  assert.match(r.message, /4 名を登録しました。\n・51 ポピーの子（ポピー1 → 入力_月次_ポピー）/);
  assert.deepStrictEqual(r.registered.map(x => x.child_id), ['51', '52', '50', '53']);
  assert(!/"t\d"|exec\?t=|token/.test(JSON.stringify(r)));
  const mw = e.writes.slice(w0).filter(w => w[0] === '園児マスター');
  assert(mw.every(w => w[2] !== 13 && (w[2] < 15 || w[2] > 18) && (w[2] < 9 || w[2] > 12) && w[2] !== 19), 'M・O〜R・sibling・family_id 列には書かない');
  const g = grid(e, '園児マスター');
  const byId = id => g.find(x => String(x[0]) === id);
  assert.strictEqual(byId('51')[2], 'ポピー1');
  assert.strictEqual(byId('50')[3], '2025-05-03');
  assert.match(byId('52')[5], /^[0-9a-f]{40}$/);
  assert.deepStrictEqual(grid(e, '入力_月次_ポピー').slice(2).map(x => x.slice(0, 3)), [['51', 'ポピーの子', 'ポピー1'], ['52', 'ポピー三組', 'ポピー3']]);
  assert.deepStrictEqual(grid(e, '所属_年度').slice(3).map(x => x.slice(0, 3)), [['51', FY, 'ポピー1'], ['52', FY, 'ポピー3'], ['50', FY + 1, 'ラベンダー'], ['53', FY, 'ばら']]);
  // 登録ログ
  const log = grid(e, '新入園_登録');
  assert.deepStrictEqual(log[0], ENROLL_H);
  assert.deepStrictEqual(log.slice(1).map(x => [x[0], x[1], x[4], x[6], x[RES], x[REC]]), [
    ['', 'ポピーの子', 'ポピー1', '', '登録済', '51'], ['', 'ポピー三組', 'ポピー3', '', '登録済', '52'],
    ['50', '手入力の子', 'ラベンダー', '', '登録済', '50'], ['', '手動シート', 'ばら', '入力_月次_ばら', '登録済', '53']]);
  assert.strictEqual(e.previewEnrollment().items.length, 0, 'シート側に未処理の行は残らない');
}
{
  // エラー: 既存マスターと重複・不正クラス・全角ID・フォーム内重複・空欄・形の不正
  const e = makeWorld([], { allClassSheets: true });
  const p = e.previewEnrollmentFromModal([
    mi('山田 太郎', '2020-05-01', 'ばら', { sheet: '入力_月次_ばら' }),
    mi('全角組', '2021-05-01', 'ポピー１'),
    mi('組つき', '2021-05-02', 'ポピー組'),
    mi('全角ID', '2021-05-03', 'ポピー', { cid: '３０' }),
    mi('既存ID', '2021-05-04', 'ポピー', { cid: '8' }),
    mi('同じ子', '2021-05-05', 'ポピー'),
    mi('同じ子', '2021-05-05', 'ポピー'),
    mi('', '2021-05-06', 'ポピー'),
    mi('日付なし', '', 'ポピー'),
    mi('年度違い', '2021-05-07', 'ポピー', { fy: String(FY - 1) }),
    mi('シート無し', '2021-05-08', 'ポピー', { sheet: '入力_月次_ない' }),
  ]);
  const msg = p.errors.join('\n');
  [/1人目（山田 太郎）: 同じ氏名・生年月日の園児がすでに園児マスターにいます/, /2人目（全角組）: クラス「ポピー１」は自動振り分けの対応表にありません/,
    /3人目（組つき）: クラス「ポピー組」は自動振り分けの対応表にありません/, /4人目（全角ID）: child_id「３０」は半角数字だけ/,
    /5人目（既存ID）: child_id 8 は園児マスターにすでにあります/, /7人目（同じ子）: 6人目と同じ氏名・生年月日です/,
    /8人目: 氏名が空です/, /9人目（日付なし）: 生年月日を読み取れません/, /10人目（年度違い）: 入園年度 \d{4} は今年度/,
    /11人目（シート無し）: 入力シート「入力_月次_ない」は対象の入力シートにありません/].forEach(re => assert.match(msg, re));
  assert.strictEqual(p.canApply, false);
  const w0 = e.writes.length;
  assert.throws(() => e.applyEnrollmentFromModal(p.fingerprint, [mi('全角組', '2021-05-01', 'ポピー１')]), /エラーがあるため登録しませんでした/);
  assert.strictEqual(e.writes.length, w0, 'エラー時は何も書かない');
  assert.throws(() => e.previewEnrollmentFromModal([]), /登録する園児がいません/);
  assert.throws(() => e.previewEnrollmentFromModal('x'), /登録する園児がいません/);
  assert.throws(() => e.previewEnrollmentFromModal(new Array(101).fill(mi('a', '2021-01-01', 'ポピー'))), /100 名まで/);
}
{
  // 確認後に内容やシートが変わったら登録しない
  const e = makeWorld([], { allClassSheets: true });
  const items = [mi('A', '2021-05-01', 'ポピー')];
  const p = e.previewEnrollmentFromModal(items);
  assert.throws(() => e.applyEnrollmentFromModal(p.fingerprint, [mi('B', '2021-05-01', 'ポピー')]), /変更されました/);
  grid(e, '入力_月次_ラズベリー').push(['40', '入力シートに追加', 'ラズベリー', '', '']);   // 採番が変わる
  assert.throws(() => e.applyEnrollmentFromModal(p.fingerprint, items), /変更されました/);
}
{
  // 途中で止まったら: ログに全員分の child_id が残り、シート側の再開で同じ child_id のまま続きを登録する。未完了の間はモーダルから受け付けない
  const e = makeWorld([], { baraBroken: true });
  const items = [mi('止まる子', '2023-01-01', 'ばら', { sheet: '入力_月次_ばら' }), mi('次の子', '2024-06-01', 'ベリー')];
  const p = e.previewEnrollmentFromModal(items);
  assert.deepStrictEqual(p.errors, []);
  assert.throws(() => e.applyEnrollmentFromModal(p.fingerprint, items), /2行目（止まる子）の登録中に止まりました（0 名は登録済み）.*途中で止まった登録を再開/s);
  const log = grid(e, '新入園_登録');
  assert.deepStrictEqual(log.slice(1).map(x => [x[RES].slice(0, 3), x[REC]]), [['処理中', '21'], ['処理中', '22']], '全員分の child_id を先に記録');
  assert.strictEqual(e.getEnrollModalInitData().pendingCount, 2);
  assert.match(e.previewEnrollmentFromModal([mi('別の子', '2024-07-01', 'ベリー')]).errors[0], /登録が済んでいない行があります（2行目、3行目）/);
  grid(e, '入力_月次_ばら')[1] = inputHeader.slice();
  const p2 = e.previewEnrollment();
  assert.deepStrictEqual(p2.errors, []);
  assert.deepStrictEqual(p2.items.map(i => [i.child_id, i.resume]), [['21', true], ['22', true]]);
  e.applyEnrollment(p2.fingerprint);
  const g = grid(e, '園児マスター');
  assert.deepStrictEqual(['21', '22'].map(id => g.filter(x => String(x[0]) === id).length), [1, 1], '二重登録しない');
  assert.strictEqual(g.filter(x => /^2[3-9]$/.test(String(x[0]))).length, 0, '別の child_id を採番しない');
  assert.strictEqual(e.getEnrollModalInitData().pendingCount, 0);
  assert.deepStrictEqual(e.previewEnrollmentFromModal([mi('別の子', '2024-07-01', 'ベリー')]).items.map(i => i.child_id), ['23']);
}
{
  // WEBAPP_URL が無ければ中止
  const e = makeWorld([], { props: { WEBAPP_URL: 'bad' } });
  assert.match(e.previewEnrollmentFromModal([mi('A', '2021-05-01', 'ベリー')]).errors.join(), /WEBAPP_URL/);
  assert.throws(() => e.applyEnrollmentFromModal('x', [mi('A', '2021-05-01', 'ベリー')]), /WEBAPP_URL/);
  e.openEnrollModalDialog();
  assert.strictEqual(e.dialogs.length, 0);
}
{
  const e = makeWorld([]);
  e.openEnrollModalDialog();
  assert.deepStrictEqual(e.dialogs, ['新入園を登録']);
}
{
  // 画面 HTML: innerHTML などを使わない・token 系を扱わない。メニューの先頭はモーダル
  const fs = require('fs'), path = require('path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'enroll-dialog.html'), 'utf8');
  assert(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(html));
  assert(!/token|parent_url|QRコードURL/.test(html.replace('token などは届かない', '')));
  const { SRC } = require('./gas-mock');
  const menu = SRC.slice(SRC.indexOf("createMenu('🌱 新入園')"), SRC.indexOf('.addToUi()', SRC.indexOf("createMenu('🌱 新入園')")));
  assert.deepStrictEqual([...menu.matchAll(/addItem\('([^']+)', '([^']+)'\)/g)].map(m => m[2]), ['openEnrollModalDialog', 'openEnrollDialog']);
  assert.match(menu, /addItem\('新入園を登録', 'openEnrollModalDialog'\)/);
}

// ---- 管理者チェック ----
for (const email of ['', 'staff@example.com']) {
  const e = makeWorld([er('A', '2024-06-01', 'ベリー', FY)]);
  const e2 = makeEnv({ email, props: e.props, sheets: {} });
  for (const fn of ['setupEnrollmentSheet', 'openEnrollDialog', 'previewEnrollment', 'applyEnrollment',
    'openEnrollModalDialog', 'getEnrollModalInitData', 'previewEnrollmentFromModal', 'applyEnrollmentFromModal']) {
    assert.throws(() => e2[fn]('x'), /(取得できません|管理者のみ)/, fn);
  }
}

// ---- 登録シートの準備 ----
{
  const e = makeEnv({ email: 'owner@example.com', sheets: {} });
  e.setupEnrollmentSheet();
  assert.deepStrictEqual(e.sheets['新入園_登録'].grid[0], ENROLL_H);
  e.setupEnrollmentSheet();
  assert.match(e.alerts.at(-1), /すでにあります/);
}

console.log('phase2b: all tests passed');
