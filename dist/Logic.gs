/**
 * Logic.gs — pure functions (no Apps Script services).
 * Shared by Code.gs and loaded by Node tests.
 */

var TABS = { settings: 'ตั้งค่า', ann: 'ประกาศ', events: 'กำหนดการ', docs: 'เอกสาร', admins: 'ผู้ดูแล', workflow: 'ขั้นตอน' };

var UNITS = ['แผนงาน', 'การเงิน', 'พัสดุ', 'ทั่วไป'];
var EVENT_TYPES = ['กำหนดส่ง', 'การใช้เงิน', 'กิจกรรม'];
var DOC_PAGES = ['แผนงาน', 'การเงิน'];

// Thai header -> [key, kind]. kind: text | bool | date | number
var COLUMNS = {
  'ประกาศ': {
    'id': ['id', 'text'], 'หัวข้อ': ['title', 'text'], 'รายละเอียด': ['detail', 'text'], 'งาน': ['unit', 'text'],
    'ลิงก์': ['link', 'text'], 'ปักหมุด': ['pinned', 'bool'], 'วันเริ่มแสดง': ['start', 'date'],
    'วันหมดอายุ': ['end', 'date'], 'แสดง': ['visible', 'bool']
  },
  'กำหนดการ': {
    'id': ['id', 'text'], 'หัวข้อ': ['title', 'text'], 'ประเภท': ['type', 'text'], 'งาน': ['unit', 'text'],
    'วันเริ่ม': ['start', 'date'], 'วันสิ้นสุด': ['end', 'date'], 'รายละเอียด': ['detail', 'text'],
    'ลิงก์': ['link', 'text'], 'แสดง': ['visible', 'bool']
  },
  'เอกสาร': {
    'id': ['id', 'text'], 'หน้า': ['page', 'text'], 'หมวด': ['category', 'text'], 'ชื่อ': ['title', 'text'],
    'คำอธิบาย': ['description', 'text'], 'ไอคอน': ['icon', 'text'], 'ลิงก์': ['link', 'text'],
    'ข้อความปุ่ม': ['buttonText', 'text'], 'ลำดับ': ['order', 'number'], 'แสดง': ['visible', 'bool'],
    'ทางลัดหน้าแรก': ['homeShortcut', 'bool']
  },
  'ขั้นตอน': {
    'ลำดับ': ['order', 'number'], 'ไอคอน': ['icon', 'text'], 'ขั้นตอน': ['text', 'text'], 'ระยะเวลา': ['time', 'text'],
    'จุดตัดสินใจ': ['decision', 'bool'], 'ถ้าผ่าน': ['yes', 'text'], 'ถ้าไม่ผ่าน': ['no', 'text'], 'แสดง': ['visible', 'bool']
  },
  'ผู้ดูแล': { 'อีเมล': ['email', 'text'], 'ชื่อ': ['name', 'text'] },
  'ตั้งค่า': { 'คีย์': ['key', 'text'], 'ค่า': ['value', 'text'] }
};

// Rows that are dropped when this date column cannot be parsed.
var REQUIRED_DATES = { 'กำหนดการ': 'start' };

function pad2_(n) { return (n < 10 ? '0' : '') + n; }

function isDate_(v) { return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()); }

/** Date cell or text (YYYY-MM-DD, D/M/YYYY, BE years) -> 'YYYY-MM-DD'; '' if blank; null if unparseable. */
function toIsoDate_(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (isDate_(v)) {
    var yy = v.getFullYear();
    if (yy >= 2400) yy -= 543; // Buddhist-era year typed into a date cell
    return yy + '-' + pad2_(v.getMonth() + 1) + '-' + pad2_(v.getDate());
  }
  var s = String(v).trim();
  if (!s) return '';
  var y, m, d, mt;
  if ((mt = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
  else if ((mt = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/))) { d = +mt[1]; m = +mt[2]; y = +mt[3]; }
  else return null;
  if (y >= 2400) y -= 543;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return y + '-' + pad2_(m) + '-' + pad2_(d);
}

function toBool_(v) {
  if (v === true) return true;
  var s = String(v === null || v === undefined ? '' : v).trim().toUpperCase();
  return s === 'TRUE' || s === '✓' || s === '✔' || s === 'Y' || s === 'YES' || s === '1' || s === 'ใช่';
}

function cellBlank_(c) { return c === '' || c === null || c === undefined || (typeof c === 'string' && !c.trim()); }

/** True when every non-checkbox column of the row is empty (checkbox-only rows count as blank). */
function isBlankRow_(tabName, header, row) {
  var cols = COLUMNS[tabName] || {};
  for (var i = 0; i < header.length; i++) {
    var spec = cols[String(header[i]).trim()];
    if (spec && spec[1] === 'bool') continue;
    if (!cellBlank_(row[i])) return false;
  }
  return true;
}

/** Sheet values (header row first) -> array of objects. Blank rows skipped. */
function rowsToObjects(tabName, values) {
  var cols = COLUMNS[tabName];
  if (!cols || !values || values.length < 2) return [];
  var header = values[0].map(function (h) { return String(h).trim(); });
  var required = REQUIRED_DATES[tabName];
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (isBlankRow_(tabName, header, row)) continue;
    var obj = {}, bad = false;
    header.forEach(function (h, i) {
      var spec = cols[h];
      if (!spec) return;
      var v = row[i], key = spec[0], kind = spec[1];
      if (kind === 'bool') obj[key] = toBool_(v);
      else if (kind === 'number') { var n = Number(v); obj[key] = isNaN(n) || v === '' ? 9999 : n; }
      else if (kind === 'date') {
        var iso = toIsoDate_(v);
        if (iso === null) { if (key === required) bad = true; iso = ''; }
        obj[key] = iso;
      }
      else obj[key] = v === null || v === undefined ? '' : String(v).trim();
    });
    if (required && !obj[required]) bad = true;
    if (!bad) out.push(obj);
  }
  return out;
}

/** Object -> row array in the given sheet header order. Unknown columns keep `existing` values. */
function objectToRow(tabName, headers, obj, existing) {
  var cols = COLUMNS[tabName];
  return headers.map(function (h, i) {
    var spec = cols[String(h).trim()];
    if (!spec) return existing && existing[i] !== undefined ? existing[i] : '';
    var v = obj[spec[0]];
    if (spec[1] === 'bool') return !!v;
    if (v === undefined || v === null) return '';
    return v;
  });
}

function activeAnnouncements(list, today) {
  return (list || []).filter(function (a) {
    return a.visible && (!a.start || a.start <= today) && (!a.end || a.end >= today);
  }).sort(function (a, b) {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (b.start || '') < (a.start || '') ? -1 : (b.start || '') > (a.start || '') ? 1 : 0;
  });
}

function upcomingEvents(list, today, limit) {
  limit = limit || 8;
  return (list || []).filter(function (e) {
    return e.visible && (e.end || e.start) >= today;
  }).sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; }).slice(0, limit);
}

function daysUntil(dateStr, today) {
  var a = Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10));
  var b = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  return Math.round((a - b) / 86400000);
}

function urgency(days) { return days <= 3 ? 'urgent' : days <= 7 ? 'soon' : 'normal'; }

function byOrder_(a, b) { return a.order - b.order; }

function docsForPage(docs, page) {
  var groups = {}, mins = {}, names = [];
  (docs || []).forEach(function (d) {
    if (!d.visible || d.page !== page) return;
    var c = d.category || 'อื่น ๆ';
    if (!groups[c]) { groups[c] = []; mins[c] = d.order; names.push(c); }
    groups[c].push(d);
    if (d.order < mins[c]) mins[c] = d.order;
  });
  names.sort(function (a, b) { return mins[a] - mins[b]; });
  return names.map(function (c) { return { category: c, items: groups[c].sort(byOrder_) }; });
}

function homeShortcuts(docs) {
  return (docs || []).filter(function (d) { return d.visible && d.homeShortcut; }).sort(byOrder_);
}

/** Approval workflow steps: visible only, by ลำดับ. */
function workflowSteps(list) {
  return (list || []).filter(function (s) { return s.visible && s.text; }).sort(byOrder_);
}

function validateRecord(tab, obj) {
  var errs = [];
  var blank = function (v) { return !v || !String(v).trim(); };
  if (blank(obj.title)) errs.push('กรุณากรอกหัวข้อ/ชื่อ');
  if (tab === 'กำหนดการ' && blank(obj.start)) errs.push('กรุณาระบุวันเริ่ม');
  if (tab === 'กำหนดการ' && obj.end && obj.start && obj.end < obj.start) errs.push('วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
  if (tab === 'ประกาศ' && obj.end && obj.start && obj.end < obj.start) errs.push('วันหมดอายุต้องไม่ก่อนวันเริ่มแสดง');
  if (tab === 'เอกสาร') {
    if (DOC_PAGES.indexOf(obj.page) < 0) errs.push('กรุณาเลือกหน้า (แผนงาน/การเงิน)');
    if (blank(obj.category)) errs.push('กรุณากรอกหมวด');
  }
  if (!blank(obj.link) && !/^https?:\/\//i.test(String(obj.link).trim())) errs.push('ลิงก์ต้องขึ้นต้นด้วย http');
  return errs;
}
