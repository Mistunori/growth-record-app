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
const ENROLL_H = ['child_id', '氏名', '生年月日', '性別', 'クラス', '入園年度', '入力シート', '兄弟の child_id', 'family_id', '結果', '登録した child_id', '登録日時'];
const er = (name, bd, cls, fy, sheet = '', sib = '', fid = '', cid = '') => [cid, name, bd, '女', cls, String(fy), sheet, sib, fid, '', '', ''];
const RES = 9, REC = 10;

function makeWorld(enrollRows, opts = {}) {
  const master = [H,
    row('1', '山田 太郎', 'ばら', '2020-05-01', 't1', 'F0001', [['花子', 't2']]),
    row('2', '山田 花子', 'もも', '2022-06-01', 't2', 'F0001', [['太郎', 't1']]),
    row('3', '佐藤 一', 'ばら', '2019-04-10', 't3', 'F0002', [['二', 't4'], ['三', 't5']]),
    row('4', '佐藤 二', 'もも', '2021-04-10', 't4', 'F0002', [['一', 't3'], ['三', 't5']]),
    row('5', '佐藤 三', 'ベリー', '2024-04-10', 't5', 'F0002', [['一', 't3'], ['二', 't4']]),
    row('6', '鈴木 六', 'もも', '2022-01-01', 't6'),
    row('7', '高橋 七', 'ばら', '2020-02-02', 't7', 'F0003'),   // F0003 は sibling 列が未反映（触れないこと）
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
      '入力_月次_ばら': opts.baraBroken ? [['ばら'], ['id', 'name']] : [['ばら'], inputHeader, ['1', '山田 太郎', 'ばら', '', '']],
      '新入園_登録': [ENROLL_H, ...enrollRows],
    },
  });
}
const grid = (e, n) => e.sheets[n].grid;

// ---- 正常系 ----
{
  const e = makeWorld([
    er('山田 三子', '2024-06-01', 'ベリー', FY, '', '1'),          // クラス ベリー → 入力_月次_ベリー、F0001 に入る（3人）
    er('鈴木 七海', '2025-05-05', 'ラベンダー', FY + 1, '', '6'),   // クラス ラベンダー → 入力_月次_ラベンダー、6 と新しい組
    er('伊藤 四郎', '2023-01-01', 'ばら', FY, '入力_月次_ばら'),     // 対応表に無いクラス → 手動指定
  ]);
  const p = e.previewEnrollment();
  assert.deepStrictEqual(p.errors, []);
  assert.strictEqual(p.canApply, true);
  assert.deepStrictEqual(p.items.map(i => [i.child_id, i.idSource, i.sheet, i.family_id]),
    [['21', '自動採番予定', '入力_月次_ベリー', 'F0001'], ['22', '自動採番予定', '入力_月次_ラベンダー', '（新規1）'], ['23', '自動採番予定', '入力_月次_ばら', '']]);
  assert.match(p.newPairs[0][1].child_id, /21（自動採番予定）/);
  assert.strictEqual(p.newPairs.length, 3, '1・2 と新入園児、6 と新入園児');
  assert(!/"t\d"/.test(JSON.stringify(p)) && !JSON.stringify(p).includes('exec?t='), 'プレビューに token を含めない');

  const w0 = e.writes.length;
  const r = e.applyEnrollment(p.fingerprint);
  assert.match(r.message, /3 名を登録しました/);
  const mw = e.writes.slice(w0).filter(w => w[0] === '園児マスター');
  assert(mw.every(w => w[2] !== 13), 'M列（QRコード）には書かない');
  assert(mw.every(w => w[2] < 15 || w[2] > 18), 'AutoCrat 列（O〜R）には書かない');

  const g = grid(e, '園児マスター');
  const byId = id => g.find(x => String(x[0]) === id);
  const r21 = byId('21'), r22 = byId('22'), r23 = byId('23');
  assert.strictEqual(g.indexOf(r21), 9, 'マスターの最後の child_id の次の行に追加');
  assert.strictEqual(r21[1], '山田 三子');
  assert.strictEqual(r21[18], 'F0001');
  assert.match(r21[5], /^[0-9a-f]{40}$/);
  assert.strictEqual(r21[6], U + '?t=' + r21[5]);
  assert.match(r21[13], /qrserver.*data=/);
  assert.strictEqual(r21[12] ?? '', '');
  assert.strictEqual(r22[18], 'F0004');
  assert.strictEqual(byId('6')[18], 'F0004');
  assert.strictEqual(e.props.FAMILY_ID_SEQ, '4');
  assert.strictEqual(r23[18] ?? '', '');
  // 兄弟リンク: F0001 は3人、F0004 は2人。F0003 には触れない
  assert.deepStrictEqual(byId('1').slice(8, 12), ['花子', 't2', '山田三子', r21[5]]);
  assert.deepStrictEqual(r21.slice(8, 12), ['山田太郎', 't1', '山田花子', 't2']);
  assert.deepStrictEqual(byId('6').slice(8, 12), ['鈴木七海', r22[5], '', '']);
  assert.deepStrictEqual(byId('7').slice(8, 12), ['', '', '', ''], '他の組の未反映分には触れない');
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
  // 兄弟の再計算は変更なし（全員一致）
  const s = e.previewSiblingSync();
  assert.deepStrictEqual(s.changedRows.map(c => c.child_id), ['7', '8'], '未反映は元からあった F0003 だけ');
}

// ---- 検証エラー ----
{
  const e = makeWorld([
    er('A', '2024-06-01', 'ベリー', ''),                                  // 入園年度なし
    er('B', '2024-06-01', 'ベリー', FY - 1),                              // 前年度
    er('C', '2023-06-01', 'ばら', FY),                                    // 対応表に無いクラス・指定なし
    er('D', '2024-06-01', 'ベリー', FY, '入力_月次_ない'),                 // 存在しない入力シート
    er('山田 太郎', '2020-05-01', 'ばら', FY, '入力_月次_ばら'),            // 重複登録
    er('E', '2024-06-01', 'ベリー', FY, '', '3'),                         // F0002 が4人に
    er('F', '2024-06-01', 'ベリー', FY, '', '', 'f1'),                    // 表記ゆれ
    er('G', '2024-06-01', 'ベリー', FY, '', '', 'F0099'),                 // 存在しない family_id
    er('H', '2024-06-01', 'ベリー', FY, '', '404'),                       // 存在しない兄弟
    er('I', '2024-06-01', 'ベリー', FY, '', '1', 'F0002'),                // 兄弟と family_id が食い違い
    er('J', '2024/13/01', 'ベリー', FY),                                  // 読めない生年月日
  ]);
  const p = e.previewEnrollment();
  const msg = p.errors.join('\n');
  [/2行目（A）: 入園年度を西暦4桁/, /3行目（B）: 入園年度 \d{4} は今年度/, /4行目（C）: クラス「ばら」は自動振り分けの対応表にありません。「入力シート」列で指定してください/,
    /5行目（D）: 入力シート「入力_月次_ない」/, /6行目（山田 太郎）: 同じ氏名・生年月日の園児がすでに/, /7行目（E）: 兄弟が 4 人/,
    /8行目（F）: family_id「f1」の表記ゆれ（「F0001」/, /9行目（G）: family_id F0099 は園児マスターにありません/,
    /10行目（H）: 兄弟の child_id 404/, /11行目（I）: family_id F0002 と、兄弟 1 の family_id F0001 が違います/, /12行目（J）: 生年月日を読み取れません/,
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
    er('手入力', '2024-06-01', 'ベリー', FY, '', '', '', '50'),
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
  const e = makeWorld([er('手入力', '2024-06-01', 'ベリー', FY, '', '', '', '15'), er('自動', '2024-07-01', 'ベリー', FY)]);
  assert.deepStrictEqual(e.previewEnrollment().items.map(i => i.child_id), ['15', '21']);
}
{
  // 形式エラー（生の値で判定）と重複エラー
  const e = makeWorld([
    er('全角', '2024-06-01', 'ベリー', FY, '', '', '', '３０'),
    er('空白', '2024-06-02', 'ベリー', FY, '', '', '', ' 31'),
    er('途中空白', '2024-06-03', 'ベリー', FY, '', '', '', '3 2'),
    er('記号', '2024-06-04', 'ベリー', FY, '', '', '', '33-1'),
    er('英字', '2024-06-05', 'ベリー', FY, '', '', '', 'A34'),
    er('卒園児と重複', '2024-06-06', 'ベリー', FY, '', '', '', '8'),
    er('所属と重複', '2024-06-07', 'ベリー', FY, '', '', '', '20'),
    er('入力シートと重複', '2024-06-08', 'ベリー', FY, '', '', '', '9'),
    er('先頭ゼロ', '2024-06-09', 'ベリー', FY, '', '', '', '007'),
    er('バッチ1', '2024-06-10', 'ベリー', FY, '', '', '', '40'),
    er('バッチ2', '2024-06-11', 'ベリー', FY, '', '', '', '040'),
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
  const e = makeWorld([er('数値', '2024-06-01', 'ベリー', FY, '', '', '', 60)]);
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
  assert.throws(() => e.applyEnrollment(p.fingerprint), /2行目の登録中に止まりました（0 名は登録済み）/);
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

// ---- 兄弟ありの行が入力シートで止まっても、再開後に sibling 列まで更新する ----
{
  const e = makeWorld([er('鈴木 八重', '2023-01-01', 'ばら', FY, '入力_月次_ばら', '6')], { baraBroken: true });
  const p = e.previewEnrollment();
  assert.deepStrictEqual(p.errors, []);
  assert.throws(() => e.applyEnrollment(p.fingerprint), /止まりました/);
  const g = grid(e, '園児マスター');
  const byId = id => g.find(x => String(x[0]) === id);
  assert.strictEqual(byId('21')[18], 'F0004', '前回の実行で family_id までは書けている');
  assert.strictEqual(byId('6')[18], 'F0004');
  assert.deepStrictEqual(byId('6').slice(8, 12), ['', '', '', ''], 'sibling 列はまだ');
  grid(e, '入力_月次_ばら')[1] = inputHeader.slice();
  const p2 = e.previewEnrollment();
  assert.deepStrictEqual(p2.errors, []);
  assert.deepStrictEqual(p2.items.map(i => [i.child_id, i.resume, i.family_id]), [['21', true, 'F0004']]);
  assert.strictEqual(p2.newPairs.length, 0, 'すでにつながっている組は「新しくつながる組」に出さない');
  e.applyEnrollment(p2.fingerprint);
  assert.deepStrictEqual(byId('6').slice(8, 12), ['鈴木八重', byId('21')[5], '', '']);
  assert.deepStrictEqual(byId('21').slice(8, 12), ['鈴木六', 't6', '', '']);
  assert.strictEqual(grid(e, '新入園_登録')[1][RES], '登録済');
  assert.strictEqual(e.props.FAMILY_ID_SEQ, '4', 'family_id を二重に発行しない');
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

// ---- 管理者チェック ----
for (const email of ['', 'staff@example.com']) {
  const e = makeWorld([er('A', '2024-06-01', 'ベリー', FY)]);
  const e2 = makeEnv({ email, props: e.props, sheets: {} });
  for (const fn of ['setupEnrollmentSheet', 'openEnrollDialog', 'previewEnrollment', 'applyEnrollment']) {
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
