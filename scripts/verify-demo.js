// Clean-context verification: no addInitScript — the page must self-patch.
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
      firstRowCells: cells.slice(0, 14),
      mcaVisible: document.body.innerText.includes('MCA'),
      expected: (document.body.innerText.match(/Expected (\d+)/) || [])[1],
    };
  });
  console.log(JSON.stringify(info, null, 1).slice(0, 700));
  await browser.close();
})();
