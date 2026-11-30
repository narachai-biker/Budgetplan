/**
 * Code.gs — web app entry points, sheet I/O, admin API.
 * Data lives in the Google Sheet (tabs: ตั้งค่า, ประกาศ, กำหนดการ, เอกสาร, ผู้ดูแล).
 */

var CACHE_KEY = 'pageData_v1';
var CACHE_TTL = 300;
var PAGES = ['home', 'plan', 'finance'];
var EDITABLE_TABS = [TABS.ann, TABS.events, TABS.docs];

function doGet(e) {
  var p = (e && e.parameter && e.parameter.page) || 'home';
  var t;
  if (p === 'admin') {
    t = HtmlService.createTemplateFromFile('Admin');
  } else {
    t = HtmlService.createTemplateFromFile('Index');
    t.page = PAGES.indexOf(p) >= 0 ? p : 'home';
  }
  return t.evaluate()
    .setTitle('กลุ่มบริหารงบประมาณและแผนงาน')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function ss_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActive();
}

function sheet_(tab) {
  var sh = ss_().getSheetByName(tab);
  if (!sh) throw new Error('ไม่พบแท็บ "' + tab + '" ในชีต');
  return sh;
}

function read_(tab) {
  return rowsToObjects(tab, sheet_(tab).getDataRange().getValues());
}

function today_() {
  return Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd');
}

function readSettings_() {
  var s = {};
  read_(TABS.settings).forEach(function (r) { if (r.key) s[r.key] = r.value; });
  return s;
}

/** Public data for home/plan/finance pages. Cached for CACHE_TTL seconds. */
function getPageData() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get(CACHE_KEY);
  if (hit) return JSON.parse(hit);
  var today = today_();
  var events = read_(TABS.events).filter(function (e) { return e.visible; });
  var data = {
    settings: readSettings_(),
    announcements: activeAnnouncements(read_(TABS.ann), today),
    events: events,
    documents: read_(TABS.docs).filter(function (d) { return d.visible; }),
    upcoming: upcomingEvents(events, today, 8).map(function (e) {
      var days = Math.max(0, daysUntil(e.start, today));
      return Object.assign({}, e, { days: days, urgency: urgency(days) });
    }),
    today: today
  };
  try { cache.put(CACHE_KEY, JSON.stringify(data), CACHE_TTL); } catch (err) { /* >100KB: skip cache */ }
  return data;
}

function currentEmail_() {
  return String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
}

function isAdmin_() {
  var email = currentEmail_();
  if (!email) return false;
  return read_(TABS.admins).some(function (a) { return String(a.email).trim().toLowerCase() === email; });
}

function requireAdmin_() {
  if (!isAdmin_()) throw new Error('ไม่มีสิทธิ์: ' + (currentEmail_() || 'ไม่ได้เข้าสู่ระบบด้วยบัญชีโรงเรียน'));
}

function requireTab_(tab) {
  if (EDITABLE_TABS.indexOf(tab) < 0) throw new Error('ไม่รู้จักแท็บ: ' + tab);
}

function adminGetAll() {
  requireAdmin_();
  return {
    email: currentEmail_(),
    sheetUrl: ss_().getUrl(),
    announcements: read_(TABS.ann),
    events: read_(TABS.events),
    documents: read_(TABS.docs)
  };
}

function findRow_(sh, id) {
  var values = sh.getDataRange().getValues();
  var idCol = values[0].map(function (h) { return String(h).trim(); }).indexOf('id');
  for (var r = 1; r < values.length; r++) {
    if (String(values[r][idCol]) === String(id)) return { row: r + 1, headers: values[0] };
  }
  return { row: -1, headers: values[0] };
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { return fn(); } finally { lock.releaseLock(); CacheService.getScriptCache().remove(CACHE_KEY); }
}

function adminSave(tab, obj) {
  requireAdmin_();
  requireTab_(tab);
  var errs = validateRecord(tab, obj || {});
  if (errs.length) throw new Error(errs.join('\n'));
  return withLock_(function () {
    var sh = sheet_(tab);
    var rec = Object.assign({}, obj);
    var found = rec.id ? findRow_(sh, rec.id) : findRow_(sh, '\u0000');
    if (found.row > 0) {
      sh.getRange(found.row, 1, 1, found.headers.length).setValues([objectToRow(tab, found.headers, rec)]);
    } else {
      rec.id = Utilities.getUuid().slice(0, 8);
      sh.appendRow(objectToRow(tab, found.headers, rec));
    }
    return { ok: true, id: rec.id };
  });
}

function adminDelete(tab, id) {
  requireAdmin_();
  requireTab_(tab);
  return withLock_(function () {
    var sh = sheet_(tab);
    var found = findRow_(sh, id);
    if (found.row > 0) sh.deleteRow(found.row);
    return { ok: true };
  });
}
