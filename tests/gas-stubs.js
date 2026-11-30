// In-memory stand-ins for the Apps Script services Code.gs uses.
module.exports = function makeStubs(tabs, opts = {}) {
  const state = { reads: 0, email: opts.email || '', cache: {}, props: { SHEET_ID: 'sheet1' } };
  const sheet = (name) => {
    const data = tabs[name];
    if (!data) return null;
    return {
      getDataRange: () => ({ getValues: () => { state.reads++; return data.map(r => r.slice()); } }),
      getLastColumn: () => data[0].length,
      getRange: (r, c, nr, nc) => ({
        getValues: () => data.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)),
        setValues: (vals) => { vals.forEach((v, i) => { data[r - 1 + i] = v.slice(); }); },
      }),
      appendRow: (row) => { data.push(row.slice()); },
      deleteRow: (r) => { data.splice(r - 1, 1); },
    };
  };
  const ss = { getSheetByName: sheet, getUrl: () => 'https://docs.google.com/spreadsheets/d/sheet1' };
  const out = () => { const o = { title: '', setTitle(t) { o.title = t; return o; }, addMetaTag() { return o; }, setXFrameOptionsMode() { return o; }, setFaviconUrl() { return o; } }; return o; };
  const globals = {
    SpreadsheetApp: { openById: () => ss, getActive: () => ss, flush() {} },
    CacheService: { getScriptCache: () => ({
      get: k => state.cache[k] || null, put: (k, v) => { state.cache[k] = v; }, remove: k => { delete state.cache[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Session: { getActiveUser: () => ({ getEmail: () => state.email }) },
    Utilities: { formatDate: () => opts.today || '2026-11-30', getUuid: () => 'abcdef12-3456' },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => state.props[k] || null }) },
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
      createTemplateFromFile: (name) => { const t = { file: name, evaluate: () => { state.lastTemplate = t; return out(); } }; return t; },
      createHtmlOutputFromFile: (name) => ({ getContent: () => '<!--' + name + '-->' }),
    },
  };
  return { globals, state, tabs };
};
