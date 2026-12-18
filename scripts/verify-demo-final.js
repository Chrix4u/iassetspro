const pw = require('playwright');
(async () => {
  const browser = await pw.chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto('http://localhost:3000/demo-weekly-records', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(5000);
  const info = await page.evaluate(() => {
    const rows = document.querySelectorAll('tbody tr');
    const first = rows[0];
    const cells = first ? [...first.querySelectorAll('td')].map((td) => td.textContent.trim()) : [];
    return {
      rowCount: rows.length,
      mcaRow: cells.slice(0, 10),
      rowHeight: first ? first.getBoundingClientRect().height : null,
      expected: (document.body.innerText.match(/Expected (\d+)/) || [])[1],
      toolbarSave: document.body.innerText.includes('Save Draft'),
    };
  });
  console.log(JSON.stringify(info, null, 1).slice(0, 600));
  await browser.close();
})();
