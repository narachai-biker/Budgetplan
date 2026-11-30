// In-memory stand-ins for the Apps Script services Code.gs uses.
module.exports = function makeStubs(tabs, opts = {}) {
  const state = { reads: 0, email: opts.email || '', cache: {}, props: { SHEET_ID: 'sheet1' } };
  // Like Sheets: a leading apostrophe forces text and is not stored. Raw writes are recorded.
  const lit = (row) => { state.lastWrite = row.slice(); return row.map(v => typeof v === 'string' && v[0] === "'" ? v.slice(1) : v); };
  const sheet = (name) => {
    const data = tabs[name];
    if (!data) return null;
    return {
      getDataRange: () => ({ getValues: () => { state.reads++; return data.map(r => r.slice()); } }),
      getLastColumn: () => data[0].length,
      getRange: (r, c, nr, nc) => ({
        getValues: () => data.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)),
        setValues: (vals) => { vals.forEach((v, i) => { const cur = data[r - 1 + i] || []; const w = lit(v); for (let j = 0; j < w.length; j++) cur[c - 1 + j] = w[j]; data[r - 1 + i] = cur; }); },
      }),
      appendRow: (row) => { data.push(lit(row)); },
      deleteRow: (r) => { data.splice(r - 1, 1); },
    };
  };
  const ss = { getSheetByName: sheet, getUrl: () => 'https://docs.google.com/spreadsheets/d/sheet1' };
  const out = () => { const o = { title: '', setTitle(t) { o.title = t; return o; }, addMetaTag() { return o; }, setXFrameOptionsMode(m) { state.xframe = m; return o; }, setFaviconUrl() { return o; } }; return o; };
  const globals = {
    SpreadsheetApp: { openById: () => ss, getActive: () => ss, flush() {} },
    CacheService: { getScriptCache: () => ({
      get: k => state.cache[k] || null, put: (k, v) => { state.cache[k] = v; }, remove: k => { delete state.cache[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Session: { getActiveUser: () => ({ getEmail: () => state.email }) },
    Utilities: { formatDate: () => opts.today || '2026-11-30', getUuid: () => 'abcdef12-3456' },
    ContentService: {
      MimeType: { JSON: 'application/json', JAVASCRIPT: 'application/javascript' },
      createTextOutput: (text) => { const o = { text, mime: null, setMimeType(m) { o.mime = m; return o; }, getContent: () => text }; state.lastText = o; return o; },
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => state.props[k] || null }) },
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
      createTemplateFromFile: (name) => { delete state.xframe; const t = { file: name, evaluate: () => { state.lastTemplate = t; return out(); } }; return t; },
      createHtmlOutputFromFile: (name) => ({ getContent: () => '<!--' + name + '-->' }),
    },
  };
  return { globals, state, tabs };
};
