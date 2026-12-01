const test = require('node:test');
const assert = require('node:assert/strict');
const gas = require('./gas');
const makeStubs = require('./gas-stubs');

const ANN_H = ['id','หัวข้อ','รายละเอียด','งาน','ลิงก์','ปักหมุด','วันเริ่มแสดง','วันหมดอายุ','แสดง'];
const EV_H = ['id','หัวข้อ','ประเภท','งาน','วันเริ่ม','วันสิ้นสุด','รายละเอียด','ลิงก์','แสดง'];
const DOC_H = ['id','หน้า','หมวด','ชื่อ','คำอธิบาย','ไอคอน','ลิงก์','ข้อความปุ่ม','ลำดับ','แสดง','ทางลัดหน้าแรก'];

function setup(email) {
  const tabs = {
    'ตั้งค่า': [['คีย์','ค่า','คำอธิบาย'], ['groupName','กลุ่มบริหารงบประมาณและแผนงาน',''], ['urlPlan','https://sites/plan','']],
    'ประกาศ': [ANN_H, ['a1','old','', 'แผนงาน','',false,'','2026-11-01',true], ['a2','live','','ทั่วไป','',true,'','',true]],
    'กำหนดการ': [EV_H, ['e1','ส่งสรุป','กำหนดส่ง','แผนงาน','2026-12-02','','','',true], ['e2','past','กิจกรรม','การเงิน','2026-11-01','','','',true]],
    'เอกสาร': [DOC_H, ['d1','แผนงาน','แบบฟอร์ม','งป.1','','📝','https://x','',1,true,true], ['d2','แผนงาน','แบบฟอร์ม','hidden','','','','',2,false,false]],
    'ผู้ดูแล': [['อีเมล','ชื่อ'], ['Boss@smschool.ac.th','ผอ.']],
  };
  const s = makeStubs(tabs, { email });
  const ctx = gas(['Logic.gs', 'Code.gs'], s.globals);
  return { ctx, P: gas.plain(ctx), s, tabs };
}
const newAnn = { title: 'ใหม่', detail: '', unit: 'ทั่วไป', link: '', pinned: false, start: '', end: '', visible: true };

test('adminSave rejects users not in admin list', () => {
  const { ctx } = setup('teacher@smschool.ac.th');
  assert.throws(() => ctx.adminSave('ประกาศ', newAnn), /ไม่มีสิทธิ์/);
});

test('adminSave rejects anonymous (empty email)', () => {
  const { ctx } = setup('');
  assert.throws(() => ctx.adminSave('ประกาศ', newAnn), /ไม่มีสิทธิ์/);
});

test('adminSave appends new record with generated id and clears cache', () => {
  const { ctx, s, tabs } = setup('boss@smschool.ac.th');
  ctx.getPageData();
  assert.ok(s.state.cache.pageData_v1);
  const r = ctx.adminSave('ประกาศ', newAnn);
  assert.equal(r.ok, true);
  assert.equal(r.id, 'nabcdef12');
  assert.equal(tabs['ประกาศ'].length, 4);
  assert.equal(tabs['ประกาศ'][3][1], 'ใหม่');
  assert.equal(s.state.cache.pageData_v1, undefined);
});

test('adminSave with existing id updates in place', () => {
  const { ctx, tabs } = setup('boss@smschool.ac.th');
  ctx.adminSave('ประกาศ', Object.assign({}, newAnn, { id: 'a2', title: 'แก้แล้ว' }));
  assert.equal(tabs['ประกาศ'].length, 3);
  assert.equal(tabs['ประกาศ'][2][1], 'แก้แล้ว');
});

test('adminSave rejects invalid record with validation message', () => {
  const { ctx } = setup('boss@smschool.ac.th');
  assert.throws(() => ctx.adminSave('เอกสาร', { page: 'แผนงาน', category: 'x', title: 'y', link: 'drive.google.com' }), /ลิงก์ต้องขึ้นต้นด้วย http/);
});

test('adminSave rejects unknown tab', () => {
  const { ctx } = setup('boss@smschool.ac.th');
  assert.throws(() => ctx.adminSave('ผู้ดูแล', { email: 'x' }), /ไม่รู้จัก/);
});

test('adminDelete removes the row', () => {
  const { ctx, tabs } = setup('boss@smschool.ac.th');
  ctx.adminDelete('เอกสาร', 'd2');
  assert.equal(tabs['เอกสาร'].length, 2);
  assert.equal(tabs['เอกสาร'][1][0], 'd1');
});

test('getPageData filters, adds upcoming, and is cached', () => {
  const { P, s } = setup('');
  const d = P.getPageData();
  assert.equal(d.today, '2026-11-30');
  assert.equal(d.settings.groupName, 'กลุ่มบริหารงบประมาณและแผนงาน');
  assert.deepEqual(d.announcements.map(a => a.id), ['a2']);
  assert.deepEqual(d.documents.map(x => x.id), ['d1']);
  assert.deepEqual(d.upcoming.map(e => [e.id, e.days, e.urgency]), [['e1', 2, 'urgent']]);
  const reads = s.state.reads;
  P.getPageData();
  assert.equal(s.state.reads, reads);
});

test('adminGetAll returns unfiltered lists for admins', () => {
  const { P } = setup('boss@smschool.ac.th');
  const d = P.adminGetAll();
  assert.equal(d.email, 'boss@smschool.ac.th');
  assert.equal(d.announcements.length, 2);
  assert.equal(d.documents.length, 2);
  assert.ok(d.sheetUrl.startsWith('https://'));
});

test('doGet routes pages and defaults to home', () => {
  const { ctx, s } = setup('');
  ctx.doGet({ parameter: { page: 'plan' } });
  assert.equal(s.state.lastTemplate.file, 'Index');
  assert.equal(s.state.lastTemplate.page, 'plan');
  ctx.doGet({ parameter: { page: 'evil' } });
  assert.equal(s.state.lastTemplate.page, 'home');
  ctx.doGet({ parameter: { page: 'admin' } });
  assert.equal(s.state.lastTemplate.file, 'Admin');
});

test('adminSave writes into first blank (checkbox-only) row instead of appending after it', () => {
  const { ctx, tabs } = setup('boss@smschool.ac.th');
  for (let i = 0; i < 5; i++) tabs['ประกาศ'].push(['', '', '', '', '', false, '', '', false]);
  ctx.adminSave('ประกาศ', newAnn);
  assert.equal(tabs['ประกาศ'].length, 8);
  assert.equal(tabs['ประกาศ'][3][1], 'ใหม่');
});

test('adminGetAll skips checkbox-only rows', () => {
  const { P, tabs } = setup('boss@smschool.ac.th');
  for (let i = 0; i < 5; i++) tabs['ประกาศ'].push(['', '', '', '', '', false, '', '', false]);
  assert.equal(P.adminGetAll().announcements.length, 2);
});

test('adminGetAll assigns ids to rows that have none', () => {
  const { P, tabs } = setup('boss@smschool.ac.th');
  tabs['เอกสาร'].push(['', 'แผนงาน', 'หมวด', 'ไม่มี id', '', '', '', '', 3, true, false]);
  const d = P.adminGetAll();
  const doc = d.documents.find(x => x.title === 'ไม่มี id');
  assert.ok(doc.id && doc.id.length > 1);
  assert.equal(tabs['เอกสาร'][3][0], doc.id);
});

test('adminDelete refuses an empty id', () => {
  const { ctx, tabs } = setup('boss@smschool.ac.th');
  tabs['เอกสาร'].push(['', 'แผนงาน', 'หมวด', 'x', '', '', '', '', 3, true, false]);
  assert.throws(() => ctx.adminDelete('เอกสาร', ''), /id/);
  assert.equal(tabs['เอกสาร'].length, 4);
});

test('adminSave preserves extra sheet columns on update', () => {
  const { ctx, tabs } = setup('boss@smschool.ac.th');
  tabs['ประกาศ'][0].push('หมายเหตุ'); tabs['ประกาศ'][1].push('n1'); tabs['ประกาศ'][2].push('โน้ต');
  ctx.adminSave('ประกาศ', Object.assign({}, newAnn, { id: 'a2', title: 'แก้' }));
  assert.equal(tabs['ประกาศ'][2][9], 'โน้ต');
});

test('adminSave writes text cells as literal text (apostrophe) so =, +, dates are not parsed', () => {
  const { ctx, tabs, s } = setup('boss@smschool.ac.th');
  ctx.adminSave('ประกาศ', Object.assign({}, newAnn, { detail: '=1+1' }));
  const row = s.state.lastWrite;
  assert.equal(tabs['ประกาศ'][3][2], '=1+1');
  assert.equal(row[2], "'=1+1");
  assert.equal(row[0], "'nabcdef12");
  assert.equal(row[5], false);
});

test('admin page is not frameable by other sites (no ALLOWALL)', () => {
  const { ctx, s } = setup('');
  ctx.doGet({ parameter: { page: 'admin' } });
  assert.equal(s.state.xframe, undefined);
  ctx.doGet({ parameter: { page: 'home' } });
  assert.equal(s.state.xframe, 'ALLOWALL');
});

test('works when Code.gs is loaded before Logic.gs (Apps Script editor order)', () => {
  const s = makeStubs({
    'ตั้งค่า': [['คีย์','ค่า']], 'ประกาศ': [ANN_H], 'กำหนดการ': [EV_H], 'เอกสาร': [DOC_H], 'ผู้ดูแล': [['อีเมล','ชื่อ'], ['boss@smschool.ac.th','']],
  }, { email: 'boss@smschool.ac.th' });
  const ctx = gas(['Code.gs', 'Logic.gs'], s.globals);
  assert.equal(ctx.getPageData().today, '2026-11-30');
  assert.equal(ctx.adminSave('ประกาศ', newAnn).ok, true);
});

test('doGet format=json returns page data as JSON (for pages pasted into Google Sites)', () => {
  const { ctx } = setup('');
  const out = ctx.doGet({ parameter: { format: 'json' } });
  assert.equal(out.mime, 'application/json');
  const d = JSON.parse(out.getContent());
  assert.deepEqual(d.announcements.map(a => a.id), ['a2']);
  assert.equal(d.settings.groupName, 'กลุ่มบริหารงบประมาณและแผนงาน');
});

test('doGet format=json never exposes admin data even for admins', () => {
  const { ctx } = setup('boss@smschool.ac.th');
  const d = JSON.parse(ctx.doGet({ parameter: { format: 'json', page: 'admin' } }).getContent());
  assert.equal(d.email, undefined);
  assert.ok(Array.isArray(d.upcoming));
});

test('doGet format=json reports errors as JSON instead of an HTML error page', () => {
  const { ctx, tabs } = setup('');
  delete tabs['ประกาศ'];
  const d = JSON.parse(ctx.doGet({ parameter: { format: 'json' } }).getContent());
  assert.match(d.error, /ประกาศ/);
});

test('getPageData includes workflow steps from the ขั้นตอน tab', () => {
  const { P, tabs } = setup('');
  tabs['ขั้นตอน'] = [['ลำดับ','ไอคอน','ขั้นตอน','ระยะเวลา','จุดตัดสินใจ','ถ้าผ่าน','ถ้าไม่ผ่าน','แสดง'],
    [2, '🛒', 'จัดซื้อ', '7–15 วัน', false, '', '', true], [1, '🖥️', 'ขอเลข', '', false, '', '', true], [3, 'x', 'ซ่อน', '', false, '', '', false]];
  assert.deepEqual(P.getPageData().workflow.map(s => s.text), ['ขอเลข', 'จัดซื้อ']);
});

test('getPageData works when the ขั้นตอน tab does not exist yet', () => {
  const { P } = setup('');
  assert.deepEqual(P.getPageData().workflow, []);
});
