// Screenshot the demo weekly-records page at three viewport widths.
const pw = require('playwright');
const path = require('path');

(async () => {
  const browser = await pw.chromium.launch();
  const shots = [
    { name: 'weekly-records-desktop', width: 1600, height: 900 },
    { name: 'weekly-records-tablet', width: 820, height: 1180 },
    { name: 'weekly-records-mobile', width: 390, height: 844 },
  ];
  for (const s of shots) {
    const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
    await page.goto('http://localhost:3000/demo-weekly-records', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('table', { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const out = path.join('/home/z/my-project/download', `${s.name}.png`);
    await page.screenshot({ path: out, fullPage: false });
    console.log(`${s.name}: saved (page errors: ${errors.length})`);
    if (errors.length) console.log('  first error:', errors[0]);
    await ctx.close();
  }
  await browser.close();
})();
