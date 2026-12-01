const test = require('node:test');
const assert = require('node:assert/strict');
const gas = require('./gas');
const L = gas.plain(gas(['Logic.gs']));

const ANN_H = ['id','หัวข้อ','รายละเอียด','งาน','ลิงก์','ปักหมุด','วันเริ่มแสดง','วันหมดอายุ','แสดง'];
const EV_H = ['id','หัวข้อ','ประเภท','งาน','วันเริ่ม','วันสิ้นสุด','รายละเอียด','ลิงก์','แสดง'];
const DOC_H = ['id','หน้า','หมวด','ชื่อ','คำอธิบาย','ไอคอน','ลิงก์','ข้อความปุ่ม','ลำดับ','แสดง','ทางลัดหน้าแรก'];

test('rowsToObjects maps Thai headers, booleans and Date cells', () => {
  const out = L.rowsToObjects('ประกาศ', [ANN_H, ['a1','ปิดรับ งป.1','','แผนงาน','',true,new Date(2026,11,1),'',true]]);
  assert.deepEqual(out, [{id:'a1',title:'ปิดรับ งป.1',detail:'',unit:'แผนงาน',link:'',pinned:true,start:'2026-12-01',end:'',visible:true}]);
});

test('rowsToObjects accepts TRUE/✓ strings and BE text dates', () => {
  const out = L.rowsToObjects('ประกาศ', [ANN_H, ['a2','x','','ทั่วไป','','✓','1/12/2569','15/12/2569','TRUE']]);
  assert.equal(out[0].pinned, true);
  assert.equal(out[0].visible, true);
  assert.equal(out[0].start, '2026-12-01');
  assert.equal(out[0].end, '2026-12-15');
});

test('rowsToObjects accepts ISO text dates and ignores blank rows', () => {
  const out = L.rowsToObjects('กำหนดการ', [EV_H, ['e1','ส่ง','กำหนดส่ง','แผนงาน','2026-12-05','','','',true], ['','','','','','','','','']]);
  assert.equal(out.length, 1);
  assert.equal(out[0].start, '2026-12-05');
});

test('rowsToObjects drops events with unparseable start date', () => {
  const out = L.rowsToObjects('กำหนดการ', [EV_H, ['e1','x','กิจกรรม','แผนงาน','abc','','','',true]]);
  assert.deepEqual(out, []);
});

test('rowsToObjects parses document order as number', () => {
  const out = L.rowsToObjects('เอกสาร', [DOC_H, ['d1','แผนงาน','หมวด','ชื่อ','','📄','https://x','', '3', true, false]]);
  assert.equal(out[0].order, 3);
  assert.equal(out[0].homeShortcut, false);
});

test('objectToRow writes values in sheet header order', () => {
  const row = L.objectToRow('ประกาศ', ANN_H, {id:'a1',title:'t',detail:'d',unit:'แผนงาน',link:'',pinned:false,start:'2026-12-01',end:'',visible:true});
  assert.deepEqual(row, ['a1','t','d','แผนงาน','',false,'2026-12-01','',true]);
});

const today = '2026-11-30';
const ann = (o) => Object.assign({id:'x',title:'t',detail:'',unit:'ทั่วไป',link:'',pinned:false,start:'',end:'',visible:true}, o);

test('activeAnnouncements excludes expired, future and hidden', () => {
  const list = [ann({id:'exp',end:'2026-11-29'}), ann({id:'fut',start:'2026-12-01'}), ann({id:'hid',visible:false}), ann({id:'ok',end:'2026-11-30'}), ann({id:'open'})];
  assert.deepEqual(L.activeAnnouncements(list, today).map(a=>a.id).sort(), ['ok','open']);
});

test('activeAnnouncements sorts pinned first then newest start', () => {
  const list = [ann({id:'new',start:'2026-11-29'}), ann({id:'pin',pinned:true,start:'2026-11-01'}), ann({id:'old',start:'2026-11-10'})];
  assert.deepEqual(L.activeAnnouncements(list, today).map(a=>a.id), ['pin','new','old']);
});

const ev = (o) => Object.assign({id:'x',title:'t',type:'กิจกรรม',unit:'แผนงาน',start:'2026-12-01',end:'',detail:'',link:'',visible:true}, o);

test('upcomingEvents includes ongoing multi-day, excludes past, sorts and limits', () => {
  const list = [ev({id:'later',start:'2026-12-20'}), ev({id:'ongoing',start:'2026-11-29',end:'2026-12-01'}), ev({id:'past',start:'2026-11-29'}), ev({id:'soon',start:'2026-12-02'}), ev({id:'hid',visible:false})];
  assert.deepEqual(L.upcomingEvents(list, today).map(e=>e.id), ['ongoing','soon','later']);
  assert.deepEqual(L.upcomingEvents(list, today, 2).map(e=>e.id), ['ongoing','soon']);
});

test('daysUntil and urgency', () => {
  assert.equal(L.daysUntil('2026-12-03', today), 3);
  assert.equal(L.daysUntil('2026-11-30', today), 0);
  assert.equal(L.urgency(3), 'urgent');
  assert.equal(L.urgency(7), 'soon');
  assert.equal(L.urgency(8), 'normal');
});

const doc = (o) => Object.assign({id:'x',page:'แผนงาน',category:'A',title:'t',description:'',icon:'',link:'https://x',buttonText:'',order:1,visible:true,homeShortcut:false}, o);

test('docsForPage groups visible docs of the page, categories by min order', () => {
  const docs = [doc({id:'b2',category:'B',order:5}), doc({id:'a1',category:'A',order:2}), doc({id:'b1',category:'B',order:1}), doc({id:'h',visible:false}), doc({id:'f',page:'การเงิน'})];
  const g = L.docsForPage(docs, 'แผนงาน');
  assert.deepEqual(g.map(c=>c.category), ['B','A']);
  assert.deepEqual(g[0].items.map(d=>d.id), ['b1','b2']);
});

test('homeShortcuts returns visible flagged docs by order', () => {
  const docs = [doc({id:'s2',homeShortcut:true,order:2}), doc({id:'s1',homeShortcut:true,order:1}), doc({id:'n'}), doc({id:'h',homeShortcut:true,visible:false})];
  assert.deepEqual(L.homeShortcuts(docs).map(d=>d.id), ['s1','s2']);
});

test('validateRecord requires fields and http links', () => {
  assert.ok(L.validateRecord('เอกสาร', {page:'แผนงาน',category:'x',title:'y',link:'drive.google.com'}).includes('ลิงก์ต้องขึ้นต้นด้วย http'));
  assert.deepEqual(L.validateRecord('เอกสาร', {page:'แผนงาน',category:'x',title:'y',link:''}), []);
  assert.ok(L.validateRecord('ประกาศ', {title:''}).length > 0);
  assert.ok(L.validateRecord('กำหนดการ', {title:'x',start:''}).length > 0);
  assert.deepEqual(L.validateRecord('กำหนดการ', {title:'x',start:'2026-12-01'}), []);
});

test('empty inputs give empty outputs', () => {
  assert.deepEqual(L.rowsToObjects('ประกาศ', []), []);
  assert.deepEqual(L.rowsToObjects('ประกาศ', [ANN_H]), []);
  assert.deepEqual(L.activeAnnouncements([], today), []);
  assert.deepEqual(L.upcomingEvents([], today), []);
  assert.deepEqual(L.docsForPage([], 'แผนงาน'), []);
  assert.deepEqual(L.homeShortcuts([]), []);
});

test('rowsToObjects skips rows that only contain FALSE checkboxes', () => {
  const out = L.rowsToObjects('ประกาศ', [ANN_H, ['', '', '', '', '', false, '', '', false], ['a1', 't', '', 'ทั่วไป', '', false, '', '', true]]);
  assert.deepEqual(out.map(a => a.id), ['a1']);
});

test('rowsToObjects converts Buddhist-era Date cells (year >= 2400) to AD', () => {
  const out = L.rowsToObjects('กำหนดการ', [EV_H, ['e1', 'x', 'กิจกรรม', 'แผนงาน', new Date(2569, 11, 15), '', '', '', true]]);
  assert.equal(out[0].start, '2026-12-15');
});

test('objectToRow keeps values of unknown (extra) columns from existing row', () => {
  const H = ANN_H.concat(['หมายเหตุ']);
  const row = L.objectToRow('ประกาศ', H, { id: 'a1', title: 't', visible: true }, ['a1', 'old', '', '', '', false, '', '', true, 'โน้ตของฉัน']);
  assert.equal(row[9], 'โน้ตของฉัน');
  assert.equal(row[1], 't');
});

const WF_H = ['ลำดับ','ไอคอน','ขั้นตอน','ระยะเวลา','จุดตัดสินใจ','ถ้าผ่าน','ถ้าไม่ผ่าน','แสดง'];
test('rowsToObjects maps workflow tab', () => {
  const out = L.rowsToObjects('ขั้นตอน', [WF_H, [9, '🛒', 'งานพัสดุดำเนินการจัดซื้อจัดจ้าง', '7–15 วัน', false, '', '', true], [5, '📋', 'ตรวจงบ', '20 นาที', true, 'พอ', 'ไม่พอ', true]]);
  assert.deepEqual(out[0], { order: 9, icon: '🛒', text: 'งานพัสดุดำเนินการจัดซื้อจัดจ้าง', time: '7–15 วัน', decision: false, yes: '', no: '', visible: true });
  assert.equal(out[1].decision, true);
});
test('workflowSteps keeps visible steps sorted by order', () => {
  const s = (order, visible) => ({ order, icon: '', text: 't' + order, time: '', decision: false, yes: '', no: '', visible });
  assert.deepEqual(L.workflowSteps([s(3, true), s(1, true), s(2, false)]).map(x => x.text), ['t1', 't3']);
  assert.deepEqual(L.workflowSteps([]), []);
});
