// Admin page checks (called from dev/check.js).
module.exports = async function (b, open, visible, check) {
  const rows = (page) => page.$$eval('[data-test=row]', els => els.map(e => e.textContent));
  { const { page, errors } = await open(b, 'admin');
    check('admin: shows signed-in email', (await page.textContent('body')).includes('admin@smschool.ac.th'));
    const before = (await rows(page)).length;
    check('admin: announcement rows listed', before === 7, before);
    // add
    await page.click('[data-test=add]');
    await page.fill('#f-title', 'ประกาศทดสอบใหม่');
    await page.click('[data-test=save]');
    await page.waitForSelector('[data-test=toast]', { timeout: 2000 }).catch(() => {});
    check('admin: added row appears', (await rows(page)).some(t => t.includes('ประกาศทดสอบใหม่')));
    // edit
    await page.click('[data-test=row]:has-text("ประกาศทดสอบใหม่") [data-test=edit]');
    await page.fill('#f-title', 'ประกาศแก้ไขแล้ว');
    await page.click('[data-test=save]');
    await page.waitForTimeout(300);
    const r2 = await rows(page);
    check('admin: edit updates row', r2.some(t => t.includes('ประกาศแก้ไขแล้ว')) && !r2.some(t => t.includes('ประกาศทดสอบใหม่')));
    // delete (two-step confirm)
    await page.click('[data-test=row]:has-text("ประกาศแก้ไขแล้ว") [data-test=del]');
    await page.click('[data-test=row]:has-text("ประกาศแก้ไขแล้ว") [data-test=del]');
    await page.waitForTimeout(300);
    check('admin: delete removes row', !(await rows(page)).some(t => t.includes('ประกาศแก้ไขแล้ว')));
    // documents tab: invalid link
    await page.click('[data-test=atab]:has-text("เอกสาร")');
    check('admin: documents tab rows', (await rows(page)).length === 28);
    await page.click('[data-test=add]');
    await page.fill('#f-title', 'เอกสารลิงก์ผิด');
    await page.fill('#f-category', 'แบบฟอร์ม งป.');
    await page.fill('#f-link', 'drive.google.com/abc');
    await page.click('[data-test=save]');
    await page.waitForTimeout(300);
    const err = await page.textContent('[data-test=form-error]').catch(() => '');
    check('admin: invalid link shows inline error', (err || '').includes('ลิงก์ต้องขึ้นต้นด้วย http'), err);
    await page.click('[data-test=cancel]');
    // events tab requires start date
    await page.click('[data-test=atab]:has-text("กำหนดการ")');
    await page.click('[data-test=add]');
    await page.fill('#f-title', 'งานไม่มีวัน');
    await page.click('[data-test=save]');
    await page.waitForTimeout(300);
    check('admin: event without start date rejected', ((await page.textContent('[data-test=form-error]').catch(() => '')) || '').includes('วันเริ่ม'));
    check('admin: no console errors', errors.length === 0, errors.join('|'));
    await page.close(); }
  { const { page } = await open(b, 'admin', '?denied=1');
    check('admin denied: no-permission message', await visible(page, '[data-test=denied]') === 1);
    check('admin denied: shows email', (await page.textContent('body')).includes('teacher@smschool.ac.th'));
    await page.close(); }
};
