// Google Apps Script の最小モック（テスト専用。本番コードには含めない）
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const FILES = ['main-code', 'add-column-code', 'family-code', 'enroll-code', 'graduate-delete-code', 'measure-check-code', 'class-change-code', 'graduate-print-code', 'graduate-photo-code'];
const SRC = FILES.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');

function makeSheet(name, grid, log) {
  const protections = [];
  const formats = [];
  const notes = {}; // '行,列' → メモ
  const sh = {
    grid, protections, formats, notes, hidden: false,
    getName: () => name,
    getLastRow: () => { for (let i = grid.length - 1; i >= 0; i--) if ((grid[i] || []).some(v => v !== '' && v != null)) return i + 1; return 0; },
    getLastColumn: () => Math.max(0, ...grid.map(r => { let n = 0; (r || []).forEach((v, j) => { if (v !== '' && v != null) n = j + 1; }); return n; })),
    getMaxColumns: () => Math.max(26, ...grid.map(r => (r || []).length)),
    insertColumnsAfter() {},
    insertRowsAfter() {},
    getMaxRows: () => Math.max(1000, grid.length),
    setFrozenRows() {},
    getFrozenRows: () => 1,
    deleteRows(r, n) { if (sh.failDelete) throw new Error('boom'); grid.splice(r - 1, n); log.push([name, 'deleteRows', r, n]); },
    getSheetId: () => name,
    getFilter: () => null,
    hideColumns() {},
    setColumnWidth() {},
    clear() { grid.length = 0; sh.checkboxes = []; log.push([name, 'clear']); },
    hideSheet() { sh.hidden = true; },
    clearContents() { grid.length = 0; log.push([name, 'clearContents']); },
    getDataRange() { return sh.getRange(1, 1, Math.max(1, sh.getLastRow()), Math.max(1, sh.getLastColumn())); },
    getRange(r, c, nr = 1, nc = 1) {
      if (typeof r === 'string') {
        return { protect: () => { const p = makeProtection('RANGE', log, name + '!' + r); protections.push(p); p._list = protections; return p; } };
      }
      const range = {
        clearDataValidations() {}, setFontWeight() { return range; },
        insertCheckboxes: () => { sh.checkboxes = (sh.checkboxes || []).concat([[r, nr]]); },
        getValues: () => { const o = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(((grid[r - 1 + i] || [])[c - 1 + j]) ?? ''); o.push(row); } return o; },
        setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { grid[r - 1 + i] = grid[r - 1 + i] || []; grid[r - 1 + i][c - 1 + j] = x; log.push([name, r + i, c + j, x]); })); return range; },
        setValue: x => { grid[r - 1] = grid[r - 1] || []; grid[r - 1][c - 1] = x; log.push([name, r, c, x]); },
        getFormulas: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (sh.formulas || {})[(r + i) + ',' + (c + j)] || '')),
        getNotes: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => notes[(r + i) + ',' + (c + j)] || '')),
        setNote: t => { notes[r + ',' + c] = t; },
        setNumberFormat: f => { formats.push([r, c, nr, nc, f]); }, copyTo() {},
        createTextFinder: q => ({ matchEntireCell() { return this; }, findNext() {
          for (let i = 0; i < nr; i++) if (String((grid[r - 1 + i] || [])[c - 1] ?? '') === q) return { getRow: () => r + i };
          return null;
        } }),
        clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (grid[r - 1 + i]) grid[r - 1 + i][c - 1 + j] = ''; },
      };
      return range;
    },
    getProtections: type => protections.filter(p => p.type === type),
    protect: () => { const p = makeProtection('SHEET', log, name); protections.push(p); p._list = protections; return p; },
  };
  return sh;
}

function makeProtection(type, log, target) {
  const p = {
    type, desc: '', editors: ['owner@example.com', 'staff@example.com'], warning: false,
    setDescription(d) { p.desc = d; return p; }, getDescription: () => p.desc,
    addEditors(list) { if (p.failAdd) throw new Error('boom'); list.forEach(e => { if (!p.editors.includes(e)) p.editors.push(e); }); },
    canDomainEdit: () => false, setDomainEdit() {},
    getEditors: () => p.editors.map(e => ({ getEmail: () => e })),
    removeEditors(es) { const rm = es.map(e => e.getEmail()); p.editors = p.editors.filter(e => !rm.includes(e)); },
    canEdit: () => !p.locked,
    setWarningOnly(b) { p.warning = b; },
    remove() { const i = p._list.indexOf(p); if (i >= 0) p._list.splice(i, 1); log.push(['protection.remove', target, p.desc]); },
  };
  return p;
}

function makeEnv({ email = 'owner@example.com', props = {}, sheets = {}, fetch = () => { throw new Error('UrlFetchApp は使えません'); } } = {}) {
  const alerts = [], writes = [], dialogs = [], cache = {};
  const sheetMap = {};
  const order = [];
  const add = (n, g) => { sheetMap[n] = makeSheet(n, g, writes); if (!order.includes(n)) order.push(n); return sheetMap[n]; };
  Object.keys(sheets).forEach(n => add(n, sheets[n]));
  const ui = {
    alert: (...a) => { alerts.push(a.filter(x => typeof x === 'string').join('|')); return 'YES'; },
    ButtonSet: { OK: 'OK', YES_NO: 'YES_NO' }, Button: { YES: 'YES' },
    showModalDialog: (h, t) => dialogs.push(t),
  };
  const ss = {
    getSheetByName: n => sheetMap[n] || null,
    getSheets: () => order.map(n => sheetMap[n]),
    getOwner: () => ({ getEmail: () => 'owner@example.com' }),
    insertSheet: n => add(n, []),
    getActiveSheet: () => sheetMap[order[0]],
    getSpreadsheetTimeZone: () => 'Asia/Tokyo',
  };
  const ctx = {
    Session: { getActiveUser: () => ({ getEmail: () => email }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    SpreadsheetApp: { getUi: () => ui, flush() {}, getActiveSpreadsheet: () => ss, ProtectionType: { SHEET: 'SHEET', RANGE: 'RANGE' }, CopyPasteType: {} },
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      base64Encode: b => Buffer.from(b).toString('base64'),
      formatDate: (d, tz, fmt) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => [...crypto.createHash('sha256').update(s, 'utf8').digest()].map(b => (b > 127 ? b - 256 : b)),
    },
    HtmlService: { createHtmlOutput: s => s, createTemplateFromFile: () => ({ evaluate: () => ({ setWidth() { return this; }, setHeight() { return this; } }) }) },
    ScriptApp: {
      getService: () => ({ getUrl: () => '' }), getScriptId: () => 'SCRIPT_ID',
      newStateToken: () => { const t = { args: {} }; const b = { withMethod(m) { t.method = m; return b; }, withArgument(k, v) { t.args[k] = v; return b; }, withTimeout(s) { t.timeout = s; return b; }, createToken: () => JSON.stringify(t) }; return b; },
    },
    CacheService: { getUserCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) },
    UrlFetchApp: { fetch },
    console,
  };
  const names = [...SRC.matchAll(/^function ([A-Za-z0-9_]+)\s*\(/gm)].map(m => m[1]);
  const api = new Function(...Object.keys(ctx), SRC + '\nreturn {' + names.join(',') + '};')(...Object.values(ctx));
  return Object.assign(api, { alerts, writes, dialogs, cache, sheets: sheetMap, props, addSheet: add });
}

module.exports = { makeEnv, SRC };
