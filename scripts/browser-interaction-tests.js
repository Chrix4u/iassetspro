/**
 * P3 — automated browser tests (corrections directive §3): keyboard
 * navigation, multi-cell paste, bulk AT entry and autosave, exercised on the
 * REAL component through the demo harness route (synthetic register,
 * test-environment only). Runs against the dev server on :3000.
 */

const pw = require('playwright');

const DEMO = 'http://localhost:3000/demo-weekly-records';

(async () => {
  const browser = await pw.chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const results = { keyboard: null, paste: null, bulkAt: null, autosave: null, weekNav: null };
  const fail = [];

  await page.goto(DEMO, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4000);

  // ── 1. Keyboard grid navigation ────────────────────────────────────────
  try {
    const first = page.locator('input[data-grid-cell="0:0"]');
    await first.click();
    await first.fill('1440');
    await page.keyboard.press('Enter'); // 0:0 → 1:0
    const focused1 = await page.evaluate(() => document.activeElement?.getAttribute('data-grid-cell'));
    await page.keyboard.press('ArrowRight'); // 1:0 → 1:1
    const focused2 = await page.evaluate(() => document.activeElement?.getAttribute('data-grid-cell'));
    await page.keyboard.press('ArrowUp'); // 1:1 → 0:1
    const focused3 = await page.evaluate(() => document.activeElement?.getAttribute('data-grid-cell'));
    results.keyboard = { afterEnter: focused1, afterRight: focused2, afterUp: focused3 };
    if (focused1 !== '1:0') fail.push(`keyboard Enter → ${focused1}, expected 1:0`);
    if (focused2 !== '1:1') fail.push(`keyboard Right → ${focused2}, expected 1:1`);
    if (focused3 !== '0:1') fail.push(`keyboard Up → ${focused3}, expected 0:1`);
  } catch (e) {
    fail.push(`keyboard: ${String(e).slice(0, 120)}`);
  }

  // ── 2. Multi-cell paste (TSV from spreadsheet) ─────────────────────────
  try {
    const anchor = page.locator('input[data-grid-cell="1:0"]');
    await anchor.click();
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/plain', '1200\t60\t30\n1080\t120\t45');
      const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      document.activeElement.dispatchEvent(ev);
    });
    await page.waitForTimeout(600);
    const row1at = await page.inputValue('input[data-grid-cell="1:0"]');
    const row1dt = await page.inputValue('input[data-grid-cell="1:2"]');
    const row2at = await page.inputValue('input[data-grid-cell="2:0"]');
    results.paste = { row1at, row1dt, row2at };
    if (row1at !== '1200' || row1dt !== '30') fail.push('paste row 1 values wrong');
    if (row2at !== '1080') fail.push('paste row 2 not applied');
  } catch (e) {
    fail.push(`paste: ${String(e).slice(0, 120)}`);
  }

  // ── 3. Bulk AT entry through the custom dialog ─────────────────────────
  try {
    // select first two rows via the frozen select column (Radix checkbox buttons)
    await page.locator('tbody tr button[role="checkbox"]').first().click();
    await page.locator('tbody tr button[role="checkbox"]').nth(1).click();
    await page.locator('button:has-text("Apply to")').first().click();
    const dialogInput = page.locator('input[aria-label="Bulk available time in minutes"]');
    await dialogInput.waitFor({ timeout: 4000 });
    await dialogInput.fill('960');
    await page.locator('button:has-text("Apply")').last().click();
    await page.waitForTimeout(500);
    const v1 = await page.inputValue('input[data-grid-cell="0:0"]');
    const v2 = await page.inputValue('input[data-grid-cell="1:0"]');
    results.bulkAt = { v1, v2 };
    if (v1 !== '960' || v2 !== '960') fail.push(`bulk AT values v1=${v1} v2=${v2}`);
  } catch (e) {
    fail.push(`bulkAt: ${String(e).slice(0, 120)}`);
  }

  // ── 4. Autosave pending indicator (dirty state) ────────────────────────
  try {
    const pending = await page.evaluate(() => document.body.innerText.includes('pending autosave'));
    results.autosave = { pendingIndicatorVisible: pending };
    if (!pending) fail.push('autosave pending indicator not visible after edits');
  } catch (e) {
    fail.push(`autosave: ${String(e).slice(0, 120)}`);
  }

  // ── 5. Week navigation across year boundary (2026-W1 → prev = 2025-W53) ─
  try {
    const yearInput = page.locator('input[aria-label="Reporting year"]');
    const weekInput = page.locator('input[aria-label="Reporting week"]');
    await yearInput.fill('2026');
    await weekInput.fill('1');
    await page.waitForTimeout(800);
    await page.locator('button[aria-label="Previous week"]').click();
    await page.waitForTimeout(800);
    const y = await yearInput.inputValue();
    const w = await weekInput.inputValue();
    results.weekNav = { yearAfterPrev: y, weekAfterPrev: w };
    // 2025 is a 52-week ISO year; W1 prev → 2025-W52. Use 2026 (53-week) for the boundary test:
    if (y !== '2025' || w !== '52') fail.push(`year-boundary nav → ${y}-W${w}, expected 2025-W52 (2025 is a 52-week ISO year)`);
  } catch (e) {
    fail.push(`weekNav: ${String(e).slice(0, 120)}`);
  }

  console.log(JSON.stringify({ results, failures: fail }, null, 1));
  await browser.close();
  process.exit(fail.length > 0 ? 1 : 0);
})();
