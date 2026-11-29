/* Browser test: every level's path ends with that level's exam (the summit), also in All levels.
 * In All levels, the HSK 2 path shows the HSK 2 summit; tapping it switches to HSK 2 and opens the exam (examAt + 'shanlu-open').
 * Usage: node tools/smoke-test-summit-all.js   (needs Playwright) */
const path = require('path');
const { chromium } = require('playwright');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await browser0();
  async function browser0() { return chromium.launch(); }
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('shanlu-passed')) localStorage.setItem('shanlu-passed', JSON.stringify({ 1: 1 }));
    if (!sessionStorage.getItem('t')) { sessionStorage.setItem('t', '1'); localStorage.setItem('shanlu-level', '0'); }
    window.SHANLU_MUTE_SFX = true;
  });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(url); await page.waitForSelector('.app');
  check(await page.evaluate(() => localStorage.getItem('shanlu-level')) === '0', 'starts in All levels');
  await page.evaluate(() => window.shanlu.go('path')); await page.waitForTimeout(300);
  await page.evaluate(() => window.shanlu.pathSetLevel(2)); await page.waitForTimeout(300);
  check(await page.locator('.summit').count() === 1 && /HSK 2 level exam/.test(await page.locator('.summit h2').innerText()), 'the HSK 2 path ends with the HSK 2 exam in All levels');
  await page.evaluate(() => window.shanlu.pathSetLevel(1)); await page.waitForTimeout(300);
  check(/HSK 1 level exam/.test(await page.locator('.summit h2').innerText()) && await page.locator('.summit.passed').count() === 1, 'the HSK 1 path ends with the HSK 1 exam, shown as passed');
  await page.evaluate(() => window.shanlu.pathSetLevel(2)); await page.waitForTimeout(300);
  await page.locator('.summit .linkbtn, .summit .btn.pri').first().click();
  await page.waitForLoadState('load'); await page.waitForSelector('.app'); await page.waitForTimeout(800);
  const st = await page.evaluate(() => ({ scr: window.shanlu.state.screen, lv: localStorage.getItem('shanlu-level'), open: localStorage.getItem('shanlu-open') }));
  check(st.scr === 'exam' && st.lv === '2' && st.open === null, 'tapping it switches to HSK 2 and opens its exam (' + JSON.stringify(st) + ')');
  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' / ') : ''));
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' failed'); process.exit(1); }
  console.log('summit in All levels test passed');
})().catch(e => { console.log('crashed', e); process.exit(1); });
