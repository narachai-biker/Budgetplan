// Builds dev/out/{home,plan,finance,admin}.html from src/*.html for local testing.
// Inlines <?!= include('X') ?>, substitutes <?= page ?>, and injects a google.script.run stub
// backed by data/seed.json + src/Logic.gs. Query flags: ?empty=1 (no data), ?denied=1 (not admin), ?fail=1 (server error).
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8');
const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'seed.json'), 'utf8'));

function iso(d) { return d.toISOString().slice(0, 10); }
function fixtures() {
  const t = new Date(); t.setUTCHours(12, 0, 0, 0);
  const off = (n) => { const d = new Date(t); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const settings = Object.fromEntries(seed.settings.map(([k, v]) => [k, v]));
  const documents = seed.documents.map(([page, category, title, description, icon, link, buttonText, homeShortcut], i) =>
    ({ id: 'd' + (i + 1), page, category, title, description, icon, link, buttonText, order: i + 1, visible: true, homeShortcut }));
  documents.push({ id: 'dx', page: 'การเงิน', category: 'สวัสดิการ', title: 'เอกสารที่ยังไม่มีลิงก์', description: '', icon: '', link: '', buttonText: '', order: 99, visible: true, homeShortcut: false });
  const A = (id, title, unit, o) => Object.assign({ id, title, detail: '', unit, link: '', pinned: false, start: off(-1), end: '', visible: true }, o);
  const announcements = [
    A('a1', 'ปิดรับแบบ งป.1 สำหรับกิจกรรมเดือนธันวาคม', 'แผนงาน', { pinned: true, start: off(-10), detail: 'ส่งล่วงหน้าอย่างน้อย 7 วัน', link: 'https://drive.google.com/drive/folders/16RAiEqiJymhlSUP_7NLb_iLjzBIx9YT_' }),
    A('a2', 'ประกาศหมดอายุแล้ว (ต้องไม่แสดง)', 'ทั่วไป', { start: off(-20), end: off(-1) }),
    A('a3', 'แจ้งปิดงบการเงินสิ้นไตรมาส ส่งใบสำคัญรับเงินภายในกำหนด', 'การเงิน', { start: off(-2) }),
    A('a4', 'ปรับปรุงหน้าเว็บกลุ่มบริหารงบประมาณและแผนงานใหม่ ค้นหาเอกสารได้ง่ายขึ้น', 'ทั่วไป', { start: off(0) }),
    A('a5', 'อบรมการใช้ระบบสารสนเทศงานแผนงาน ปี 2570', 'แผนงาน', { start: off(-5) }),
    A('a6', 'ตรวจนับพัสดุประจำปี', 'พัสดุ', { start: off(-6) }),
    A('a7', 'ประกาศเก่าลำดับที่ 6', 'ทั่วไป', { start: off(-8) }),
  ];
  const E = (id, title, type, unit, s, e) => ({ id, title, type, unit, start: off(s), end: e === undefined ? '' : off(e), detail: '', link: '', visible: true });
  const events = [
    E('e1', 'ส่งสรุปผลโครงการ ภาคเรียนที่ 1', 'กำหนดส่ง', 'แผนงาน', 2),
    E('e2', 'ส่งใช้เงินยืมไตรมาส 1', 'การใช้เงิน', 'การเงิน', 6),
    E('e3', 'ประชุมกลุ่มบริหารงบประมาณ', 'กิจกรรม', 'ทั่วไป', 12),
    E('e4', 'ตรวจนับพัสดุประจำปี', 'กิจกรรม', 'พัสดุ', -1, 1),
    E('e5', 'ส่งโครงการใหม่ ปีงบประมาณ 2570', 'กำหนดส่ง', 'แผนงาน', 20),
    E('e6', 'กิจกรรมที่ผ่านไปแล้ว', 'กิจกรรม', 'ทั่วไป', -3),
  ];
  const workflow = seed.workflow.map(([icon, text, time, decision, yes, no], i) => ({ order: i + 1, icon, text, time, decision, yes, no, visible: true }));
  workflow[workflow.length - 1].text += ' (ทดสอบจากชีต)';
  return { today: iso(t), settings, announcements, events, documents, workflow };
}

const stub = `<script>
${src('Logic.gs')}
(function(){
  var q = new URLSearchParams(location.search);
  var DB = ${JSON.stringify(fixtures())};
  if (q.get('empty')) { DB.announcements = []; DB.events = []; DB.documents = []; }
  var seq = 100;
  var api = {
    getPageData: function(){
      var ev = DB.events.filter(function(e){return e.visible;});
      return { settings: DB.settings, today: DB.today,
        announcements: activeAnnouncements(DB.announcements, DB.today), events: ev,
        documents: DB.documents.filter(function(d){return d.visible;}), workflow: workflowSteps(DB.workflow),
        upcoming: upcomingEvents(ev, DB.today, 8).map(function(e){ var d=Math.max(0,daysUntil(e.start,DB.today)); return Object.assign({},e,{days:d,urgency:urgency(d)}); }) };
    },
    adminGetAll: function(){
      if (q.get('denied')) throw new Error('ไม่มีสิทธิ์: teacher@smschool.ac.th');
      return { email: 'admin@smschool.ac.th', sheetUrl: 'https://docs.google.com/spreadsheets/d/example', announcements: DB.announcements, events: DB.events, documents: DB.documents };
    },
    adminSave: function(tab, obj){
      var errs = validateRecord(tab, obj); if (errs.length) throw new Error(errs.join('\\n'));
      var list = tab === 'ประกาศ' ? DB.announcements : tab === 'กำหนดการ' ? DB.events : DB.documents;
      var rec = JSON.parse(JSON.stringify(obj));
      var i = rec.id ? list.findIndex(function(x){return x.id===rec.id;}) : -1;
      if (i >= 0) list[i] = rec; else { rec.id = 'n' + (seq++); list.push(rec); }
      return { ok: true, id: rec.id };
    },
    adminDelete: function(tab, id){
      var list = tab === 'ประกาศ' ? DB.announcements : tab === 'กำหนดการ' ? DB.events : DB.documents;
      var i = list.findIndex(function(x){return x.id===id;}); if (i >= 0) list.splice(i, 1);
      return { ok: true };
    }
  };
  function runner(ok, fail){
    var r = { withSuccessHandler: function(f){ return runner(f, fail); }, withFailureHandler: function(f){ return runner(ok, f); } };
    Object.keys(api).forEach(function(k){ r[k] = function(){ var a = arguments; setTimeout(function(){
      try { if (q.get('fail')) throw new Error('server error'); var v = JSON.parse(JSON.stringify(api[k].apply(null, a))); ok && ok(v); }
      catch (e) { fail && fail(e); } }, 50); }; });
    return r;
  }
  window.google = { script: { run: runner(null, null) } };
})();
</script>`;

function render(file, page) {
  let html = src(file + '.html');
  html = html.replace(/<\?!=\s*include\('(\w+)'\)\s*\?>/g, (_, n) => src(n + '.html'));
  html = html.replace(/<\?=\s*page\s*\?>/g, page || '');
  return html.replace('<head>', '<head>' + stub);
}

// Page for pasting straight into a Google Sites "embed code" box: data via fetch(BP_API?format=json).
function renderEmbed(page, apiUrl, adminUrl) {
  let html = src('Index.html');
  html = html.replace(/<\?!=\s*include\('(\w+)'\)\s*\?>/g, (_, n) => src(n + '.html'));
  html = html.replace(/<\?=\s*page\s*\?>/g, page);
  return html.replace('<head>', '<head>\n<script>window.BP_API = ' + JSON.stringify(apiUrl) + '; window.BP_ADMIN = ' + JSON.stringify(adminUrl || '') + ';</script>');
}

// Fake API response for dev checks, computed with the real Logic.gs.
function apiJson() {
  const vm = require('vm');
  const ctx = vm.createContext({});
  vm.runInContext(src('Logic.gs'), ctx);
  const DB = fixtures();
  const ev = DB.events.filter(e => e.visible);
  return JSON.stringify({ settings: DB.settings, today: DB.today,
    announcements: ctx.activeAnnouncements(DB.announcements, DB.today), events: ev,
    documents: DB.documents.filter(d => d.visible), workflow: ctx.workflowSteps(DB.workflow),
    upcoming: ctx.upcomingEvents(ev, DB.today, 8).map(e => { const d = Math.max(0, ctx.daysUntil(e.start, DB.today)); return Object.assign({}, e, { days: d, urgency: ctx.urgency(d) }); }) });
}

const out = path.join(__dirname, 'out');
fs.mkdirSync(out, { recursive: true });
for (const p of ['home', 'plan', 'finance']) fs.writeFileSync(path.join(out, p + '.html'), render('Index', p));
if (fs.existsSync(path.join(ROOT, 'src', 'Admin.html'))) fs.writeFileSync(path.join(out, 'admin.html'), render('Admin'));
for (const p of ['home', 'plan', 'finance']) fs.writeFileSync(path.join(out, 'embed-' + p + '.html'), renderEmbed(p, 'https://bp-api.test/exec', 'https://admin.test/exec'));
fs.writeFileSync(path.join(out, 'api.json'), apiJson());

// Deliverables: paste-ready pages for Google Sites.
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'config.json'), 'utf8'));
const dist = path.join(ROOT, 'dist', 'ฝังใน-Sites');
fs.mkdirSync(dist, { recursive: true });
const names = { home: 'หน้าแรก', plan: 'แผนงาน', finance: 'การเงินและบัญชี' };
for (const p of Object.keys(names)) fs.writeFileSync(path.join(dist, names[p] + '.html'), renderEmbed(p, cfg.apiUrl, cfg.adminUrl));
console.log('built', fs.readdirSync(out).join(' '), '| dist:', fs.readdirSync(dist).join(' '));
