/**
 * Code.gs — web app entry points, sheet I/O, admin API.
 * Data lives in the Google Sheet (tabs: ตั้งค่า, ประกาศ, กำหนดการ, เอกสาร, ผู้ดูแล).
 */

var CACHE_KEY = 'pageData_v1';
var CACHE_TTL = 300;
var PAGES = ['home', 'plan', 'finance'];
// Literal names (not TABS.*): Apps Script may run Code.gs before Logic.gs, so no top-level use of Logic globals.
var EDITABLE_TABS = ['ประกาศ', 'กำหนดการ', 'เอกสาร'];

function doGet(e) {
  if (e && e.parameter && e.parameter.format === 'json') return jsonOut_();
  var p = (e && e.parameter && e.parameter.page) || 'home';
  if (p === 'admin') {
    // Admin page is opened directly (not embedded): keep default framing protection.
    return HtmlService.createTemplateFromFile('Admin').evaluate()
      .setTitle('ผู้ดูแล · กลุ่มบริหารงบประมาณและแผนงาน')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  var t = HtmlService.createTemplateFromFile('Index');
  t.page = PAGES.indexOf(p) >= 0 ? p : 'home';
  return t.evaluate()
    .setTitle('กลุ่มบริหารงบประมาณและแผนงาน')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Public page data as JSON, for pages pasted directly into Google Sites (embed code). */
function jsonOut_() {
  var body;
  try { body = getPageData(); } catch (err) { body = { error: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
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

/** Like read_ but an absent tab gives [] (for optional tabs added after install). */
function readOptional_(tab) {
  var sh = ss_().getSheetByName(tab);
  return sh ? rowsToObjects(tab, sh.getDataRange().getValues()) : [];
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
    workflow: workflowSteps(readOptional_(TABS.workflow)),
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

function newId_() { return 'n' + Utilities.getUuid().replace(/-/g, '').slice(0, 8); }

/** Give every non-blank row without an id a generated one (rows added by hand in the sheet). */
function ensureIds_(tab) {
  var sh = sheet_(tab);
  var values = sh.getDataRange().getValues();
  var header = values[0].map(function (h) { return String(h).trim(); });
  var idCol = header.indexOf('id');
  if (idCol < 0) return;
  for (var r = 1; r < values.length; r++) {
    if (!cellBlank_(values[r][idCol]) || isBlankRow_(tab, header, values[r])) continue;
    sh.getRange(r + 1, idCol + 1, 1, 1).setValues([["'" + newId_()]]);
  }
}

function adminGetAll() {
  requireAdmin_();
  withLock_(function () { EDITABLE_TABS.forEach(ensureIds_); });
  return {
    email: currentEmail_(),
    sheetUrl: ss_().getUrl(),
    announcements: read_(TABS.ann),
    events: read_(TABS.events),
    documents: read_(TABS.docs)
  };
}

/** Locate a row by id, plus the first blank (checkbox-only) row for inserts. */
function findRow_(sh, tab, id) {
  var values = sh.getDataRange().getValues();
  var header = values[0].map(function (h) { return String(h).trim(); });
  var idCol = header.indexOf('id');
  var row = -1, free = -1;
  for (var r = 1; r < values.length; r++) {
    if (row < 0 && id && String(values[r][idCol]) === String(id)) row = r + 1;
    if (free < 0 && isBlankRow_(tab, header, values[r])) free = r + 1;
  }
  return { row: row, free: free, headers: values[0], existing: row > 0 ? values[row - 1] : null };
}

/** Row for writing: text columns get a leading apostrophe so Sheets stores them literally. */
function toSheetRow_(tab, headers, obj, existing) {
  var cols = COLUMNS[tab];
  return objectToRow(tab, headers, obj, existing).map(function (v, i) {
    var spec = cols[String(headers[i]).trim()];
    return spec && spec[1] === 'text' && typeof v === 'string' && v !== '' ? "'" + v : v;
  });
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
    var found = findRow_(sh, tab, rec.id);
    var width = found.headers.length;
    if (found.row > 0) {
      sh.getRange(found.row, 1, 1, width).setValues([toSheetRow_(tab, found.headers, rec, found.existing)]);
    } else {
      rec.id = newId_();
      var row = toSheetRow_(tab, found.headers, rec, null);
      if (found.free > 0) sh.getRange(found.free, 1, 1, width).setValues([row]);
      else sh.appendRow(row);
    }
    return { ok: true, id: rec.id };
  });
}

function adminDelete(tab, id) {
  requireAdmin_();
  requireTab_(tab);
  if (!id || !String(id).trim()) throw new Error('ลบไม่ได้: รายการนี้ไม่มี id กรุณารีเฟรชหน้าแล้วลองใหม่');
  return withLock_(function () {
    var sh = sheet_(tab);
    var found = findRow_(sh, tab, id);
    if (found.row > 0) sh.deleteRow(found.row);
    return { ok: true };
  });
}
