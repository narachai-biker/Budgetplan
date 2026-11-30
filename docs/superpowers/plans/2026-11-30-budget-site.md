# Budget & Planning Group Site — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One Google Apps Script web app, backed by one Google Sheet, that renders the home, planning and finance pages (embedded into Google Sites) plus an admin page, styled to match the procurement page.

**Architecture:** `doGet(e)` serves `Index.html` (page = home|plan|finance) or `Admin.html`. Pages are static shells; client JS calls `google.script.run.getPageData()` and renders. Pure logic (date filtering, grouping, validation) lives in `Logic.gs`, which is plain JS that also loads in Node for unit tests. A dev harness inlines the HTML includes and stubs `google.script.run` with fixtures so Playwright can screenshot and test the UI locally.

**Tech Stack:** Apps Script (V8), HtmlService, SpreadsheetApp, CacheService, LockService; vanilla JS/CSS (no framework); Prompt font from Google Fonts; Node `node:test` for logic tests; Playwright (pre-installed) for UI checks; Python `openpyxl` to build the seed `.xlsx`.

**Spec:** `docs/superpowers/specs/2026-11-30-budget-site-design.md`

## Global Constraints

- All UI copy in Thai. Dates displayed with `th-TH` locale (Buddhist year), timezone `Asia/Bangkok`.
- Design tokens copied from the procurement page: `--bg:#f4f7fb --surface:#fff --text:#14213d --muted:#5c6b82 --primary:#1d4ed8 --accent:#f59e0b --border:#e1e8f2 --hero1:#1e3a8a --hero2:#2563eb --hero3:#0ea5e9`; dark: `--bg:#0b1220 --surface:#141d31 --text:#eaf0fb --muted:#9fb0cc --primary:#60a5fa --accent:#fbbf24 --border:#26334f --hero1:#0f1f4d --hero2:#1e3a8a --hero3:#0369a1`. Font `'Prompt','Noto Sans Thai',Tahoma,sans-serif`. Theme toggle "🌓 โหมดสี" persisted in localStorage (try/catch).
- Unit colours: แผนงาน `#2563eb`, การเงิน `#16a34a`, พัสดุ `#ea580c`, ทั่วไป `#7c3aed`.
- Sheet tab and column names exactly as spec §5.2 (Thai). Header row is row 1.
- Every rendered link opens with `target="_blank" rel="noopener"`; nav links to Sites pages use `target="_top"`.
- `HtmlService…setXFrameOptionsMode(ALLOWALL)` and viewport meta on every page.
- Cache key `pageData_v1`, TTL 300 s; admin writes clear it.
- Every admin server function re-checks `isAdmin_()`; never trust the client.
- Countdown colours: ≤3 days red `#dc2626`, ≤7 days orange `#ea580c`, else muted.
- Layout must work at 390 px width with no horizontal scroll.
- Do not modify the procurement page, the existing info system, or the Vercel app.

## Review Focus

1. Empty tabs (no announcements/events/docs) → friendly empty-state text, no JS error. (Task 1 test, Task 4 harness check)
2. Blank or text-typed dates in the sheet → blank end = no expiry; unparseable date row is skipped, not fatal. (Task 1 tests)
3. Non-admin (or anonymous on the public deployment) calling `adminSave`/`adminDelete` → throws "ไม่มีสิทธิ์". (Task 2 test)
4. Row with empty/invalid link → card shows disabled "ยังไม่มีลิงก์" button instead of a dead link. (Task 4 harness check)
5. Long Thai titles and 15+ cards at 390 px → wraps, no overflow. (Task 4/5 screenshot check)

---

## File Structure

```
budget-site/
  src/appsscript.json      manifest (V8, Asia/Bangkok, webapp)
  src/Code.gs              doGet, include, getPageData, admin API, sheet I/O, cache
  src/Logic.gs             pure functions (also exported for Node)
  src/Index.html           shell for home/plan/finance; includes Styles + Scripts
  src/Styles.html          shared CSS (<style>)
  src/Scripts.html         client renderers (<script>)
  src/Admin.html           admin shell; includes Styles + AdminScripts
  src/AdminScripts.html    admin client (<script>)
  tests/logic.test.js      node:test unit tests for Logic.gs
  tests/code.test.js       node:test for Code.gs with stubbed GAS globals
  dev/fixtures.json        sample data shaped like getPageData() output
  dev/build.js             inlines includes + google.script.run stub → dev/out/*.html
  dev/check.js             Playwright: screenshots + DOM assertions
  data/seed.json           migrated links (below)
  data/build_sheet.py      seed.json → dist/budget-site-data.xlsx
  docs/คู่มือติดตั้ง.md       Thai setup guide
```

## Data shapes (shared by all tasks)

```js
// getPageData() returns:
{ settings: {groupName, schoolName, subtitle, urlHome, urlPlan, urlFinance, urlSupply},
  announcements: [{id,title,detail,unit,link,pinned:boolean,start:'YYYY-MM-DD'|'' ,end:'YYYY-MM-DD'|'',visible:boolean}],
  events: [{id,title,type,unit,start:'YYYY-MM-DD',end:'YYYY-MM-DD'|'',detail,link,visible:boolean}],
  documents: [{id,page:'แผนงาน'|'การเงิน',category,title,description,icon,link,buttonText,order:number,visible:boolean,homeShortcut:boolean}],
  upcoming: [/* upcomingEvents(events, today, 8) with added days:number, urgency */],
  today: 'YYYY-MM-DD' }
// announcements = activeAnnouncements(...), events = visible only, documents = visible only.
// adminGetAll() returns the unfiltered lists instead.
```
Column-header → key map (Thai → key) lives in `Logic.gs` as `COLUMNS = {ประกาศ:{id:'id',หัวข้อ:'title',…}, …}` and is the single source for both read and write.

---

### Task 1: Pure logic (`Logic.gs`)

**Files:** Create `src/Logic.gs`, `tests/logic.test.js`, `package.json` (`"test": "node --test tests/"`).

**Interfaces — Produces:**
- `COLUMNS` (object per tab, Thai header → key) and `TABS = {settings:'ตั้งค่า', ann:'ประกาศ', events:'กำหนดการ', docs:'เอกสาร', admins:'ผู้ดูแล'}`
- `rowsToObjects(tabName, values: any[][]) -> object[]` — header row mapping via COLUMNS; booleans from `true`/`'TRUE'`/`'✓'`; dates (Date or text `YYYY-MM-DD` / `D/M/YYYY`, BE years ≥2400 converted −543) → `'YYYY-MM-DD'`; unparseable required date → row dropped.
- `objectToRow(tabName, headers: string[], obj) -> any[]`
- `activeAnnouncements(list, today) -> list` — visible, start ≤ today (or blank), end ≥ today (or blank); sorted pinned first, then start desc.
- `upcomingEvents(list, today, limit=8) -> list` — visible, (end||start) ≥ today, sorted by start asc.
- `daysUntil(dateStr, today) -> number`
- `urgency(days) -> 'urgent'|'soon'|'normal'` (≤3, ≤7, else)
- `docsForPage(docs, page) -> [{category, items}]` — visible only, category order = first appearance by min `order`, items by `order`.
- `homeShortcuts(docs) -> docs` — visible && homeShortcut, by order.
- `validateRecord(tab, obj) -> string[]` (Thai error messages; required: ann title; event title+start; doc page+category+title; link if present must start with `http`).
- Node export guard at bottom: `if (typeof module !== 'undefined') module.exports = {...}`.

- [ ] **Step 1: Write failing tests** in `tests/logic.test.js`, including:
  - `rowsToObjects('ประกาศ', [['id','หัวข้อ','รายละเอียด','งาน','ลิงก์','ปักหมุด','วันเริ่มแสดง','วันหมดอายุ','แสดง'],['a1','ปิดรับ งป.1','','แผนงาน','',true,new Date(2026,11,1),'',true]])` → `[{id:'a1',…,pinned:true,start:'2026-12-01',end:'',visible:true}]`
  - BE text date `'15/12/2569'` → `'2026-12-15'`; garbage event start `'abc'` → row dropped.
  - `activeAnnouncements`: expired (end `2026-11-29`, today `2026-11-30`) excluded; future start excluded; blank end kept; pinned sorted before newer unpinned.
  - `upcomingEvents`: multi-day event that started yesterday and ends tomorrow is included; past excluded; limit honoured.
  - `daysUntil('2026-12-03','2026-11-30') === 3`; `urgency(3)==='urgent'`, `urgency(7)==='soon'`, `urgency(8)==='normal'`.
  - `docsForPage`: hidden doc excluded; other page excluded; categories ordered by min order.
  - `validateRecord('เอกสาร',{page:'แผนงาน',category:'x',title:'y',link:'drive.google.com'})` → contains `'ลิงก์ต้องขึ้นต้นด้วย http'`.
  - empty arrays in → empty arrays out for every function.
- [ ] **Step 2:** `npm test` → FAIL (module missing).
- [ ] **Step 3:** Implement `src/Logic.gs`.
- [ ] **Step 4:** `npm test` → all PASS.
- [ ] **Step 5:** `git commit -m "feat: core data logic with tests"`

### Task 2: Server (`Code.gs`, manifest)

**Files:** Create `src/Code.gs`, `src/appsscript.json`, `tests/code.test.js`.

**Interfaces — Consumes:** Task 1. **Produces:**
- `doGet(e)` — `e.parameter.page` in `home|plan|finance` → `Index.html` template with `page`; `admin` → `Admin.html`; default `home`. Title `กลุ่มบริหารงบประมาณและแผนงาน`.
- `include(name) -> string`
- `getPageData() -> object` (shape above; cached; `today` via `Utilities.formatDate(new Date(),'Asia/Bangkok','yyyy-MM-dd')`)
- `adminGetAll() -> {email, sheetUrl, announcements, events, documents}` (unfiltered)
- `adminSave(tab: 'ประกาศ'|'กำหนดการ'|'เอกสาร', obj) -> {ok:true, id}` — validate, `LockService` 10 s, update row by id or append with new id `Utilities.getUuid().slice(0,8)`, clear cache.
- `adminDelete(tab, id) -> {ok:true}`
- `isAdmin_() -> boolean` — `Session.getActiveUser().getEmail()` lower-cased, non-empty, in `ผู้ดูแล` tab.
- `SPREADSHEET_ID` read from Script Properties key `SHEET_ID`; fallback `SpreadsheetApp.getActive()` (container-bound).

- [ ] **Step 1: Failing tests** in `tests/code.test.js`: load `Logic.gs` + `Code.gs` into a `vm` context with stubs for `SpreadsheetApp` (in-memory tabs), `CacheService`, `LockService`, `Session`, `Utilities`, `HtmlService`, `PropertiesService`. Assert:
  - `adminSave` with session email not in admins → throws `/ไม่มีสิทธิ์/`; with empty email → throws.
  - admin save new announcement → appended row, returned id, cache cleared; save with same id → row updated, not duplicated.
  - `adminDelete` removes the row.
  - `adminSave` with invalid record → throws containing validation message.
  - `getPageData()` second call served from cache (sheet read count unchanged).
  - `doGet({parameter:{page:'plan'}})` → template evaluated with `page==='plan'`; unknown page → `home`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement `Code.gs`, `appsscript.json` (`timeZone: Asia/Bangkok`, `runtimeVersion: V8`, `webapp: {executeAs: USER_DEPLOYING, access: ANYONE_ANONYMOUS}`).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: apps script server and admin API`.

### Task 3: Dev harness + seed data

**Files:** Create `dev/build.js`, `dev/fixtures.json`, `data/seed.json`, `data/build_sheet.py`.

**Interfaces — Produces:** `node dev/build.js` → `dev/out/{home,plan,finance,admin}.html` (replaces `<?!= include('X') ?>` with file contents, `<?= page ?>` with page name, and injects a stub `google.script.run` with `withSuccessHandler/withFailureHandler` that resolves fixtures after 50 ms; admin stub mutates fixtures in memory). `python3 data/build_sheet.py` → `dist/budget-site-data.xlsx` with the 5 tabs, header rows, checkbox-style TRUE/FALSE, data validation dropdowns for งาน/ประเภท/หน้า, frozen header, sensible widths.

`data/seed.json` contents — documents (page, category, title, link, icon, homeShortcut):

แผนงาน
| หมวด | ชื่อ | ลิงก์ |
|---|---|---|
| แผนพัฒนาและแผนปฏิบัติการ | แผนพัฒนาคุณภาพการศึกษา | drive/folders/1Zp43Q1JAwZLRcazOHRJ1ZxIsaWVj3N6p |
| 〃 | แผนปฏิบัติการประจำปีงบประมาณ 2568 ⚠ | drive/folders/1Hgji-J0BnPkWsbi3WFqsjs8MskCPuwHu (same as 2570 on live site — flag in guide) |
| 〃 | แผนปฏิบัติการประจำปีงบประมาณ 2569 ⭐ | drive/folders/1gM_LYPh5gFHGRJuIj2jSAQPyWlGMs6nj |
| 〃 | แผนปฏิบัติการประจำปีงบประมาณ 2570 ⭐ | drive/folders/1Hgji-J0BnPkWsbi3WFqsjs8MskCPuwHu |
| แบบฟอร์ม งป. | แบบ งป.1 ขออนุมัติใช้เงินตามแผนปฏิบัติการ ⭐ | drive/folders/16RAiEqiJymhlSUP_7NLb_iLjzBIx9YT_ |
| 〃 | แบบ งป.2 ขออนุมัติใช้เงินงบกลาง | drive/folders/119Q-OVZ7oAGtaMAnWmF1-FY_Fy-DEWV9 |
| 〃 | แบบ งป.3 ขอเปลี่ยนแปลงรายละเอียดในโครงการ | drive/folders/1n9nYzCsAlIOQwX3YV36m0Gz6wo4hFGRZ |
| 〃 | แบบ งป.4 ขอยกเลิกโครงการ | drive/folders/1MLfysJ1Xsw1jydU7IxzPNhNm03VlkVF6 |
| สรุปโครงการ | แบบฟอร์มเล่มสรุปโครงการ | drive/folders/156hYnN4HbAOHPA2btn1sLQYcP1HsfFgy |
| 〃 | ไฟล์สรุปโครงการ ปีการศึกษา 2565–2567 | drive/folders/1rYsNuaBlFUI4O1LsIAq-k41cc6n3Q0hk |
| 〃 | ไฟล์สรุปโครงการ ปีการศึกษา 2568 | drive/folders/1EXY9JAMSF6M64KmeNlfm1MeEtPxkhJaM |
| 〃 | ส่งสรุปโครงการแนวนอน ปีการศึกษา 2569 เทอม 1 | drive/folders/1xcmLwjCnldj58h_ei8g-fENVcC5UxTTh |
| คู่มือ | คู่มือปฏิบัติงานแผนงาน | drive/file/d/1VJH37smuF48PMrQaCUBFZL85YWHqP4sM/view |
| ระบบออนไลน์ | ส่งโครงการใหม่ ปีงบประมาณ 2570 | drive/folders/14UE4whMk4jp4JT9GWB5uZrb9uPwkDYng |
| 〃 | ระบบจัดสรรงบประมาณ | https://plan-delta-one.vercel.app/ |
| 〃 | ส่งสรุปผลโครงการ ปีงบประมาณ 2569 ⭐ | script.google.com/a/macros/smschool.ac.th/s/AKfycbwkJI1uWG2BhoNE1_JIOkTVd5cd3QPnQq5g5AXE6Qku7tsIh_63s2D6cqsQfNZJUX4O/exec |

การเงิน
| หมวด | ชื่อ | ลิงก์ |
|---|---|---|
| ค่าบำรุงการศึกษา | ตรวจสอบค่าบำรุงการศึกษา (ระบบ) | script.google.com/a/macros/smschool.ac.th/s/AKfycbwe_Y1UkvUAA5P_1fOBrrsWk_16li6ajtz8AlL-ylZ37Nis18_nhPXZO7j20xdthOpDrw/exec |
| 〃 | เอกสารค่าบำรุงการศึกษา | drive/folders/17MEcCjQtZWe2KE7gYFPfUebqwR0plfXf |
| การเบิกจ่ายและเอกสาร | แนวทางการเบิกจ่าย การเดินทางไปราชการ | drive/folders/1_W7pwC5awoaddZX1voQQULQLy7Nn6Rf4 |
| 〃 | การส่งใช้เงินยืม ประจำปีงบประมาณ 2569 | drive/folders/1WOXlF3TzixhShLtVhUhUadOBGFKyO2KZ |
| 〃 | อนุมัติใช้เงิน | drive/folders/1Sgu7O0YMQ8NT8VOZK84J2W4-4u4ddPzC |
| 〃 | ใบสำคัญรับเงิน | drive/folders/1qShF3lizx7evD8o8IDvDT2-QB82Apcic |
| 〃 | อัตราการเบิกจ่ายค่าอาหาร อาหารว่างพร้อมเครื่องดื่ม | drive/folders/13UTW_w7w7NP3e30VaBpEM4CtL5z0_ID1 |
| 〃 | เปลี่ยนแปลงงบดำเนินงาน | drive/folders/182P0NdfnD8v9w0ba_nzF8omYwLZztPOW |
| 〃 | ขอคืนเงินค่าเครื่องแบบอุปกรณ์ | drive/folders/1ZswHnofZDJ8uYrlnVig_nBIzmMGtuD9g |
| สวัสดิการ | สวัสดิการค่ารักษาพยาบาล และการศึกษาบุตร | drive/folders/1H3oXpV3zXE5ccmJrvyEGe-uA5yZR5un8 |
| หลักฐานการจ่ายเงิน | หลักฐานการจ่ายเงิน | drive/folders/1K6Wo18pPRlOKb7wHQbx3ghArKebMux2x |

(`drive/…` = `https://drive.google.com/drive/…`; `drive/file/…` = `https://drive.google.com/file/…`; ⭐ = homeShortcut.) Settings: groupName `กลุ่มบริหารงบประมาณและแผนงาน`, schoolName `โรงเรียนบางปลาม้า “สูงสุมารผดุงวิทย์”`, urls of the 4 Sites pages. Announcements/events: 2 clearly-labelled sample rows each (`ตัวอย่าง – ลบได้`). Admins: one placeholder row `your.name@smschool.ac.th`.

- [ ] **Step 1:** Write `data/seed.json` + `data/build_sheet.py`; run it; verify with a Python one-liner that `เอกสาร` has 27 data rows and 4 rows with homeShortcut TRUE.
- [ ] **Step 2:** Write `dev/fixtures.json` (reuses seed docs + events spanning today−1..today+30, one expired and one pinned announcement) and `dev/build.js`.
- [ ] **Step 3:** Commit `chore: seed data, sheet builder, dev harness`.

### Task 4: Public pages UI (`Index.html`, `Styles.html`, `Scripts.html`)

**Files:** Create those three; create `dev/check.js`.

**Interfaces — Consumes:** `getPageData()` shape; `Logic.gs` functions are NOT available client-side — `Scripts.html` re-implements only `daysUntil`/`urgency` display helpers or the server returns pre-filtered lists. Decision: server `getPageData()` returns already-filtered `announcements` (active) and `events` (all visible future + this-year past for calendar), plus `upcoming` (from `upcomingEvents`); client only formats.

Rendering per spec §5.3:
- Hero (gradient hero1→hero2→hero3, wave bottom, title, school name, theme toggle top-right). Home hero also has 3 unit pills linking to Sites pages (`target=_top`); plan/finance hero shows page name + "← หน้าแรก".
- Home: ⭐ ทางลัดยอดนิยม (card row) → 📢 ประกาศ (pinned badge, unit chip colour, date, link button; max 5 then "ดูทั้งหมด" expands) → two-column (≥900 px) ⏰ กำหนดการใกล้ถึง list with countdown chip ("วันนี้", "พรุ่งนี้", "อีก N วัน") + 📅 month calendar (prev/next, dots per unit colour, click day → list of that day's events under the calendar).
- Plan/finance: unit announcements strip (unit === page's unit), search input (filters title+description+category, Thai substring, case-insensitive), category filter chips, category sections with procurement-style cards (top border colour cycles blue/orange/green/purple/teal; icon tile; title; description; full-width button with `buttonText || 'เปิดเอกสาร'` + →). No-results text `ไม่พบเอกสารที่ค้นหา`.
- Loading skeleton while waiting; failure handler shows `โหลดข้อมูลไม่สำเร็จ กรุณารีเฟรชหน้า`.
- All user strings inserted via `textContent` / escaped (no innerHTML of sheet data).

- [ ] **Step 1:** Write `dev/check.js` assertions first (Playwright on `dev/out/*.html`): home shows 4 shortcut cards, expired announcement absent, pinned first, countdown chip red for ≤3 days; plan page: typing `งป.3` leaves exactly 1 card visible; finance: clicking category chip `สวัสดิการ` shows 1 card; empty-fixture variant (`?empty=1`) shows empty-state texts and zero console errors; doc with empty link renders disabled `ยังไม่มีลิงก์`; at 390 px `document.documentElement.scrollWidth <= 390` on every page. Saves screenshots `dev/shots/{page}-{1280|390}-{light|dark}.png`.
- [ ] **Step 2:** `node dev/build.js && node dev/check.js` → FAIL.
- [ ] **Step 3:** Implement the three HTML files.
- [ ] **Step 4:** Re-run → all assertions PASS; inspect screenshots against procurement screenshot for visual match.
- [ ] **Step 5:** Commit `feat: public pages UI`.

### Task 5: Admin UI (`Admin.html`, `AdminScripts.html`)

**Interfaces — Consumes:** `adminGetAll`, `adminSave`, `adminDelete`.

- Header with signed-in email, "เปิด Google Sheet" button (`sheetUrl`), tabs ประกาศ / กำหนดการ / เอกสาร.
- Per tab: table (title, unit/category, dates, visible toggle) + "＋ เพิ่ม" → modal form; edit/delete per row (delete confirms `ยืนยันการลบ?`); visible toggle saves immediately. Date inputs `type=date`; unit/type/page as `<select>`; category as input with `<datalist>` of existing categories for the chosen page. Server validation errors shown inline. Toast `บันทึกแล้ว`.
- On `ไม่มีสิทธิ์` failure from `adminGetAll` → full-page message `คุณไม่มีสิทธิ์แก้ไข กรุณาติดต่อผู้ดูแลระบบ` showing the email.

- [ ] **Step 1:** Extend `dev/check.js`: admin add announcement → appears in table; edit title → updated; delete → gone; invalid link → inline error; denied fixture (`?denied=1`) → no-permission message.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS, screenshots 1280/390.
- [ ] **Step 5:** Commit `feat: admin UI`.

### Task 6: Setup guide + packaging

**Files:** Create `docs/คู่มือติดตั้ง.md`; `dist/` contains xlsx + a copy of `src/` files.

Guide sections (Thai, numbered, screenshot-free but exact menu names): 1) นำเข้า `budget-site-data.xlsx` เป็น Google Sheet, ใส่อีเมลตัวเองในแท็บ ผู้ดูแล 2) ส่วนขยาย → Apps Script, สร้างไฟล์ตามชื่อ วางโค้ด (Logic.gs, Code.gs, Index, Styles, Scripts, Admin, AdminScripts; แสดง appsscript.json ผ่านการตั้งค่าโปรเจกต์) 3) ทำให้ใช้งานได้ → การทำให้ใช้งานได้รายการใหม่ → เว็บแอป: ชุดที่ 1 "ผู้ที่มีสิทธิ์เข้าถึง: ทุกคน" (ลิงก์ครู), ชุดที่ 2 "ทุกคนใน smschool.ac.th" (ลิงก์ผู้ดูแล) — ทั้งคู่ "ดำเนินการในฐานะ: ฉัน" 4) ฝังใน Google Sites: แทรก → ฝัง → ตาม URL `…/exec?page=home|plan|finance`, ความสูงแนะนำ 1100/1400/1400 px; หน้าแรกวางเหนือกล่องระบบสารสนเทศเดิม; ลบปุ่มรูปภาพเดิมหลังตรวจครบ 5) วิธีแก้เนื้อหา (ชีต vs หน้าผู้ดูแล, รอ 5 นาทีเมื่อแก้ในชีต) 6) เมื่ออัปเดตโค้ด: จัดการการทำให้ใช้งานได้ → แก้ไข → เวอร์ชันใหม่ (URL เดิม) 7) ⚠ รายการที่ต้องตรวจ: ลิงก์แผนปฏิบัติการ 2568 ชี้โฟลเดอร์เดียวกับ 2570 บนเว็บเดิม; ตัวอย่างประกาศ/กำหนดการให้ลบ 8) โอนความเป็นเจ้าของเมื่อเปลี่ยนผู้ดูแล.

- [ ] **Step 1:** Write the guide; copy `src/*` to `dist/`.
- [ ] **Step 2:** Verify: `npm test` PASS, `node dev/build.js && node dev/check.js` PASS, `dist/` lists 8 code files + xlsx.
- [ ] **Step 3:** Commit `docs: Thai setup guide and dist bundle`.
