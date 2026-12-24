// わんぱくランチの外部ツールが出力するExcel（.xls）に似せた、架空のファイルを作る（テスト専用）
const rec = (op, body) => { const h = Buffer.alloc(4); h.writeUInt16LE(op, 0); h.writeUInt16LE(body.length, 2); return Buffer.concat([h, body]); };
const u16 = (...v) => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16LE(x, i * 2)); return b; };
const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; };
const f64 = v => { const b = Buffer.alloc(8); b.writeDoubleLE(v); return b; };
const rk = v => u32(Number.isInteger(v) ? (v << 2) | 2 : (Math.round(v * 100) << 2) | 3);
const serial = ymd => Date.parse(ymd + 'T00:00:00Z') / 86400000 + 25569;

/** sheets: [{ name, rows: [[...]] }]。文字は共有文字列、数値は MULRK（連続）/ RK / NUMBER（opts.number）で書く */
function makeXls(sheets, opts = {}) {
  const strings = [], index = new Map();
  const sst = s => { if (!index.has(s)) { index.set(s, strings.length); strings.push(s); } return index.get(s); };
  const bof = t => rec(0x809, Buffer.concat([u16(0x600, t, 0, 0), u32(0, 0)]));
  const bodies = sheets.map(sh => {
    const out = [bof(0x10), rec(0x55, u16(8)), rec(0x200, Buffer.concat([u32(0, sh.rows.length), u16(0, 13, 0)]))];
    sh.rows.forEach((row, r) => out.push(rec(0x208, u16(r, 0, row.length, 270, 0, 0, 0x100, 15))));
    sh.rows.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) {
        const v = row[c];
        if (v === '' || v == null) continue;
        if (typeof v === 'string') { out.push(rec(0xFD, Buffer.concat([u16(r, c, 0), u32(sst(v))]))); continue; }
        let n = 1;
        while (typeof row[c + n] === 'number') n++;
        if (opts.number) for (let i = 0; i < n; i++) out.push(rec(0x203, Buffer.concat([u16(r, c + i, 0), f64(row[c + i])])));
        else if (n === 1) out.push(rec(0x27E, Buffer.concat([u16(r, c, 0), rk(v)])));
        else out.push(rec(0xBD, Buffer.concat([u16(r, c), ...row.slice(c, c + n).map(x => Buffer.concat([u16(0), rk(x)])), u16(c + n - 1)])));
        c += n - 1;
      }
    });
    out.push(rec(0x0A, Buffer.alloc(0)));
    return Buffer.concat(out);
  });
  // 共有文字列。opts.split なら、文字列の途中で CONTINUE に分ける
  const parts = [u32(strings.length, strings.length)];
  const chunks = [];
  strings.forEach((s, i) => {
    parts.push(u16(s.length), Buffer.from([1]));
    const text = Buffer.from(s, 'utf16le');
    if (opts.split && s.length > 2 && i % 2) { parts.push(text.subarray(0, 4)); chunks.push(Buffer.concat(parts.splice(0))); parts.push(Buffer.from([1]), text.subarray(4)); } else parts.push(text);
  });
  chunks.push(Buffer.concat(parts));
  const sstRec = Buffer.concat(chunks.map((c, i) => rec(i ? 0x3C : 0xFC, c)));
  const names = sheets.map(s => Buffer.from(s.name, 'utf16le'));
  const head = bof(5);
  let pos = head.length + names.reduce((a, n) => a + 12 + n.length, 0) + sstRec.length + 4;
  const bounds = names.map((n, i) => { const b = rec(0x85, Buffer.concat([u32(pos), u16(0), Buffer.from([n.length / 2, 1]), n])); pos += bodies[i].length; return b; });
  let book = Buffer.concat([head, ...bounds, sstRec, rec(0x0A, Buffer.alloc(0)), ...bodies]);
  const size = Math.max(4096, book.length);
  book = Buffer.concat([book, Buffer.alloc(Math.ceil(size / 512) * 512 - book.length)]);
  // 複合ファイル。中身のセクターは逆順に並べる（連続していなくても正しい場所に書けることを確かめるため）
  const n = book.length / 512, nFat = Math.ceil((n + 2) / 127);
  const fat = new Array(nFat * 128).fill(0xFFFFFFFF);
  const order = Array.from({ length: n }, (_, i) => nFat + 1 + (n - 1 - i));
  for (let i = 0; i < nFat; i++) fat[i] = 0xFFFFFFFD;
  fat[nFat] = 0xFFFFFFFE;
  order.forEach((s, i) => { fat[s] = i + 1 < n ? order[i + 1] : 0xFFFFFFFE; });
  const dir = Buffer.alloc(512);
  const entry = (i, name, type, start, len, child) => {
    const o = i * 128;
    dir.write(name, o, 'utf16le');
    dir.writeUInt16LE(name.length * 2 + 2, o + 64);
    dir[o + 66] = type; dir[o + 67] = 1;
    dir.writeUInt32LE(0xFFFFFFFF, o + 68); dir.writeUInt32LE(0xFFFFFFFF, o + 72); dir.writeUInt32LE(child, o + 76);
    dir.writeUInt32LE(start >>> 0, o + 116); dir.writeUInt32LE(len, o + 120);
  };
  entry(0, 'Root Entry', 5, 0xFFFFFFFE, 0, 1);
  entry(1, 'Workbook', 2, order[0], size, 0xFFFFFFFF);
  const h = Buffer.alloc(512);
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(h);
  h.writeUInt16LE(0x3E, 24); h.writeUInt16LE(3, 26); h.writeUInt16LE(0xFFFE, 28); h.writeUInt16LE(9, 30); h.writeUInt16LE(6, 32);
  h.writeUInt32LE(nFat, 44); h.writeUInt32LE(nFat, 48); h.writeUInt32LE(4096, 56); h.writeUInt32LE(0xFFFFFFFE, 60); h.writeUInt32LE(0xFFFFFFFE, 68);
  for (let i = 0; i < 109; i++) h.writeUInt32LE(i < nFat ? i : 0xFFFFFFFF, 76 + i * 4);
  const body = new Array(n);
  order.forEach((s, i) => { body[s - nFat - 1] = book.subarray(i * 512, (i + 1) * 512); });
  return new Uint8Array(Buffer.concat([h, u32(...fat), dir, ...body]));
}

/** kids: [{ id, name, gender, birthday, cls }] */
const byClass = kids => [...new Set(kids.map(k => k.cls))].map(cls => [cls, kids.filter(k => k.cls === cls)]);
const info = kind => ({ name: '出力情報', rows: [['施設ID', 1], ['施設名', 'テスト園'], ['出力日'], ['形式', kind]] });
const childrenXls = (kids, opts) => makeXls([info('園児'), ...byClass(kids).map(([cls, list], i) => ({ name: cls, rows: [
  [50 + i, '', '園児入力シート', '', 'クラス名', cls], [], [],
  ['園児ID', '園児コード', '出席番号', '氏名', 'ふりがな', '生年月日', '性別'],
  ...list.map((k, j) => [Number(k.id), String(k.id - 34), j + 1, k.name, '', serial(k.birthday), k.gender])] }))], opts);
const measureXls = (kids, opts = {}) => makeXls([info('対応'), ...byClass(kids).map(([cls, list], i) => ({ name: cls, rows: [
  [50 + i, '身長体重入力シート', '', '', 'クラス名', cls], [], [],
  ['園児ID', '出席番号', '氏名', '性別', '日付', '身長', '体重', '状況'],
  ...list.map((k, j) => [Number(k.id), j + 1, k.name, k.gender, serial('2026-12-24'), 0, 0])] }))], opts);

module.exports = { makeXls, childrenXls, measureXls };
