// Playwright checks + screenshots for dev/out pages. Usage: node dev/check.js [--shots]
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const OUT = path.join(__dirname, 'out'), SHOTS = path.join(__dirname, 'shots');
const url = (p, q = '') => 'file://' + path.join(OUT, p + '.html') + q;
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  ' + info)); };

async function open(b, p, q = '', width = 1280) {
  const page = await b.newPage({ viewport: { width, height: 900 }, reducedMotion: q.includes('motion') ? 'no-preference' : 'reduce' });
  await page.route('https://bp-api.test/**', r => q.includes('apifail') ? r.fulfill({ status: 500, body: 'x', headers: { 'Access-Control-Allow-Origin': '*' } }) : r.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: q.includes('noworkflow') ? JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(path.join(OUT, 'api.json'))), { workflow: [] })) : fs.readFileSync(path.join(OUT, 'api.json')) }));
  // Sandbox has no route to the logo host: serve a stand-in PNG.
  await page.route('https://lh3.googleusercontent.com/**', r => r.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push(m.text()); });
  await page.goto(url(p, q));
  await page.waitForSelector('[data-ready="1"]', { timeout: 5000 }).catch(() => {});
  return { page, errors };
}
const click = (page, sel) => page.click(sel, { timeout: 1500 }).catch(() => console.log('  (could not click ' + sel + ')'));
const visible = (page, sel) => page.$$eval(sel, els => els.filter(e => e.offsetParent !== null).length);

(async () => {
  const b = await chromium.launch();
  // HOME
  { const { page, errors } = await open(b, 'home');
    check('home: 4 shortcut cards', await visible(page, '[data-test=shortcut]') === 4);
    const anns = await page.$$eval('[data-test=ann]', els => els.filter(e => e.offsetParent).map(e => e.textContent));
    check('home: expired announcement hidden', !anns.some(t => t.includes('หมดอายุแล้ว')), anns.join('|'));
    check('home: pinned announcement first', (anns[0] || '').includes('ปิดรับแบบ งป.1'), anns[0]);
    check('home: max 5 announcements before expand', anns.length === 5, anns.length);
    await click(page, '[data-test=ann-more]');
    check('home: expand shows all 6', await visible(page, '[data-test=ann]') === 6);
    const up = await page.$$eval('[data-test=upcoming]', els => els.map(e => [e.textContent, e.dataset.urgency]));
    check('home: past event not upcoming', !up.some(u => u[0].includes('ผ่านไปแล้ว')));
    const e1 = up.find(u => u[0].includes('ภาคเรียนที่ 1'));
    check('home: 2-day deadline is urgent', e1 && e1[1] === 'urgent', JSON.stringify(e1));
    check('home: countdown text', e1 && e1[0].includes('อีก 2 วัน'), e1 && e1[0]);
    check('home: calendar has event dots', await page.$$eval('[data-test=cal-day] .dot', d => d.length) > 0);
    await click(page, '[data-test=cal-next]'); await click(page, '[data-test=cal-prev]');
    await click(page, '[data-test=cal-day].has-events');
    check('home: clicking a day lists its events', await visible(page, '[data-test=day-event]') > 0);
    check('home: no console errors', errors.length === 0, errors.join('|'));
    await page.close(); }
  // PLAN
  { const { page, errors } = await open(b, 'plan');
    check('plan: 16 doc cards', await visible(page, '[data-test=doc]') === 16);
    await page.fill('#search', 'งป.3');
    check('plan: search งป.3 → 1 card', await visible(page, '[data-test=doc]') === 1);
    await page.fill('#search', 'zzzz');
    check('plan: no results message', await visible(page, '[data-test=no-results]') === 1);
    await page.fill('#search', '');
    check('plan: unit announcements strip only แผนงาน', (await page.$$eval('[data-test=unit-ann]', e => e.map(x => x.textContent))).every(t => !t.includes('การเงิน')));
    check('plan: no console errors', errors.length === 0, errors.join('|'));
    await page.close(); }
  // FINANCE
  { const { page, errors } = await open(b, 'finance');
    await click(page, '[data-test=chip]:has-text("สวัสดิการ")');
    check('finance: chip สวัสดิการ → 2 cards', await visible(page, '[data-test=doc]') === 2);
    const dis = await page.$$eval('[data-test=doc] [aria-disabled=true]', e => e.map(x => x.textContent));
    check('finance: missing link renders disabled button', dis.some(t => t.includes('ยังไม่มีลิงก์')), dis.join('|'));
    check('finance: links open in new tab', await page.$$eval('[data-test=doc] a[href]', as => as.every(a => a.target === '_blank' && a.rel.includes('noopener'))));
    check('finance: no console errors', errors.length === 0, errors.join('|'));
    await page.close(); }
  // EMPTY + FAIL
  for (const p of ['home', 'plan']) {
    const { page, errors } = await open(b, p, '?empty=1');
    check(p + ' empty: empty-state shown', await visible(page, '[data-test=empty]') > 0);
    check(p + ' empty: no console errors', errors.length === 0, errors.join('|'));
    await page.close();
  }
  { const { page } = await open(b, 'home', '?fail=1');
    await page.waitForTimeout(300);
    check('home fail: error message', (await page.textContent('body')).includes('โหลดข้อมูลไม่สำเร็จ'));
    await page.close(); }
  // EMBED (pasted into Sites; data via fetch JSON)
  { const { page, errors } = await open(b, 'embed-home');
    check('embed home: 4 shortcut cards via JSON API', await visible(page, '[data-test=shortcut]') === 4);
    check('embed home: school logo in hero', await page.$$eval('.badge-logo img', i => i.length) === 1);
    const info = await page.$$eval('iframe[data-test=info-system]', f => f.map(x => x.src));
    check('embed home: existing info system embedded at bottom', info.length === 1 && info[0].includes('AKfycbyT5ZJgkj0MAjpth'), info.join('|'));
    const adm = await page.$$eval('footer a[data-test=admin-link]', a => a.map(x => [x.href, x.target]));
    check('embed home: footer admin link opens admin page in new tab', adm.length === 1 && adm[0][0] === 'https://admin.test/exec?page=admin' && adm[0][1] === '_blank', JSON.stringify(adm));
    const wf = await page.$$eval('[data-test=wf-step]', e => e.map(x => x.textContent));
    check('embed home: workflow has 9 steps', wf.length === 9, wf.length);
    check('embed home: workflow comes from sheet data', (wf[8] || '').includes('ทดสอบจากชีต'), wf[8]);
    check('embed home: workflow step 1 is งป.1 registration', (wf[0] || '').includes('ขอเลขทะเบียนคุม งป.1'), wf[0]);
    check('embed home: workflow decision shows both branches', (wf[4] || '').includes('งบประมาณเพียงพอ') && (wf[4] || '').includes('ไม่เพียงพอ'), wf[4]);
    check('embed home: workflow after info system', await page.evaluate(() => { const a = document.querySelector('iframe[data-test=info-system]'), b = document.querySelector('[data-test=wf-step]'); return !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)); }));
    check('embed home: no console errors', errors.length === 0, errors.join('|'));
    await page.close(); }
  { const { page } = await open(b, 'embed-home', '?noworkflow=1');
    const wf = await page.$$eval('[data-test=wf-step]', e => e.map(x => x.textContent));
    check('embed home: built-in workflow used when sheet has no steps', wf.length === 9 && wf[8].includes('7–15 วัน'), wf[8]);
    await page.close(); }
  { const { page } = await open(b, 'embed-plan');
    check('embed plan: 16 doc cards via JSON API', await visible(page, '[data-test=doc]') === 16);
    check('embed plan: single-card category laid out horizontally', await page.$$eval('.grid.single', g => g.length) === 1);
    await page.close(); }
  { const { page } = await open(b, 'embed-finance', '?apifail=1');
    await page.waitForTimeout(300);
    check('embed api failure: error message', (await page.textContent('body')).includes('โหลดข้อมูลไม่สำเร็จ'));
    await page.close(); }
  { const { page, errors } = await open(b, 'plan', '?motion=1');
    await page.waitForTimeout(1800);
    check('animations on: cards become visible', await page.$$eval('.card', cs => cs.filter(c => getComputedStyle(c).opacity === '1').length) === 16);
    check('animations on: stats count up to final value', (await page.textContent('.stat b')) === '16');
    check('animations on: no console errors', errors.length === 0, errors.join('|'));
    await page.close(); }
  // MOBILE overflow + screenshots
  fs.mkdirSync(SHOTS, { recursive: true });
  const pages = ['home', 'plan', 'finance'].concat(fs.existsSync(path.join(OUT, 'admin.html')) ? ['admin'] : []);
  for (const p of pages) for (const w of [1280, 390]) for (const theme of ['light', 'dark']) {
    const { page } = await open(b, p, '', w);
    if (theme === 'dark') { await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); }
    await page.waitForTimeout(150);
    if (w === 390 && theme === 'light') {
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      check(`${p}@390: no horizontal scroll`, sw <= 390, sw);
    }
    await page.screenshot({ path: path.join(SHOTS, `${p}-${w}-${theme}.png`), fullPage: true });
    await page.close();
  }
  if (fs.existsSync(path.join(__dirname, 'check-admin.js'))) await require('./check-admin.js')(b, open, visible, check);
  await b.close();
  const failed = results.filter(r => !r).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
