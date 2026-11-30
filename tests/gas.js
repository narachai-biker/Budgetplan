// Loads Apps Script .gs files into one shared vm context (like the GAS global scope).
const fs = require('fs'), path = require('path'), vm = require('vm');
module.exports = function loadGas(files, globals = {}) {
  const ctx = vm.createContext(Object.assign({ console }, globals));
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'), ctx, { filename: f });
  return ctx;
};
// Wrap a context so function results are re-created in this realm (deepStrictEqual-safe).
module.exports.plain = function (ctx) {
  return new Proxy(ctx, { get(t, k) {
    const v = t[k];
    if (typeof v !== 'function') return v;
    return (...a) => { const r = v(...a); return r === undefined ? r : JSON.parse(JSON.stringify(r)); };
  }});
};
