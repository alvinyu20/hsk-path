/* Browser test for GR2, grammar in the wild: Show grammar underlines a passage's and a speaking chat's grammar points of its own level, a tap opens
 * the point's sheet, lessons say where their grammar shows up, and from HSK 2 on every passage and scene comes after the grammar lessons it uses.
 * Usage: NODE_PATH=$(npm root -g) node tools/smoke-test-grammar-wild.js */
const path = require('path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
(async () => {
  await new Promise(r => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(site); await page.waitForSelector('.app'); await page.waitForTimeout(400);

  // the data loads when it is first needed
  check(await page.evaluate(() => !window.SHANLU_GSPOTS), 'the grammar spots are not loaded at start-up');
  await page.evaluate(() => window.shanlu.psgOpen('p1-family'));
  await page.waitForSelector('.psg-card');
  await page.evaluate(() => { const s = window.shanlu; s.setState({ psg: Object.assign({}, s.state.psg, { stage: 'done' }) }); });
  await page.waitForSelector('.psg-tr');
  check(await page.locator('.psg-tr button.gs').count() === 0, 'nothing is underlined while Show grammar is off');
  await page.locator('.psg-done .gs-tog').click();
  await page.waitForSelector('.psg-tr button.gs', { timeout: 5000 });
  const tr = await page.evaluate(() => {
    const p = window.SHANLU_PASSAGES[1].find(x => x.id === 'p1-family');
    const shown = [...document.querySelectorAll('.psg-tr li .zh')].map(e => e.textContent);
    return { same: shown.length === p.lines.length && shown.every((t, i) => t === p.lines[i].zh), n: document.querySelectorAll('.psg-tr button.gs').length };
  });
  check(tr.same && tr.n > 0, 'Show grammar underlines grammar points and the lines read exactly as before (' + tr.n + ' marked)');
  check(await page.evaluate(() => window.shanlu.state && JSON.parse(localStorage.getItem('shanlu-person')).prefs.gshow.v === true), 'the switch is remembered (person pref gshow)');
  const lab = await page.locator('.psg-tr button.gs').first().getAttribute('aria-label');
  await page.locator('.psg-tr button.gs').first().click();
  await page.waitForSelector('.gsh');
  const sh = await page.locator('.gsh').innerText();
  check(/HSK 1 grammar/i.test(sh) && lab.indexOf(await page.locator('#gsh-h').innerText()) > 0 && await page.locator('.gsh .gs-mk').count() > 0, 'a tap opens the point: its title, the sentence with the point marked (' + lab + ')');
  check(await page.locator('.gsh .fchip').count() > 0, 'the sheet shows the lesson\'s formula');
  await page.locator('.gsh button', { hasText: 'Open the lesson' }).click();
  await page.waitForTimeout(300);
  check(await page.evaluate(() => window.shanlu.state.screen === 'grammar' && !window.shanlu.state.gsh), 'Open the lesson goes to the grammar lesson');
  await page.waitForSelector('.les-wild', { timeout: 5000 });
  check(/shows up in \d+/.test(await page.locator('.les-wild').innerText()), 'the lesson says where its grammar shows up on the Path');

  // a speaking chat: the Grammar toggle there is the same switch
  const sc = await page.evaluate(() => { const D = window.SHANLU_GSPOTS; const ids = (window.HSK1_SPEAK.scenarios || []).map(x => x.id); return ids.find(id => D.s[id] && D.s[id]['ai.0']); });
  await page.evaluate((id) => { const s = window.shanlu; const i = window.HSK1_SPEAK.scenarios.findIndex(x => x.id === id); s.go('speak'); s.pickScenario(i); s.setState({ sturn: 2, srate: { 0: 'g', 1: 'g', 2: 'g' } }); }, sc);   // Play a Part: her lines show once rated
  await page.waitForSelector('.msgs button.gs', { timeout: 5000 });
  check(await page.locator('.msgs button.gs').count() > 0, 'a speaking chat underlines its grammar too (' + sc + ')');
  await page.locator('.gs-tog', { hasText: 'Grammar' }).click();
  await page.waitForTimeout(200);
  check(await page.locator('.msgs button.gs').count() === 0, 'and the Grammar toggle there turns it off');

  // placement: from HSK 2 on, every scene and passage comes after the lessons of the grammar of its own level that it uses
  const bad = await page.evaluate(() => {
    const D = window.SHANLU_GSPOTS, P = window.SHANLU_PATH, out = [];
    const lessonOf = {}; for (let n = 1; n <= 5; n++) ((window['HSK' + n + '_GRAMMAR'] || {}).points || []).forEach(p => { lessonOf[p.id] = p.lesson; });
    ['2', '3', '4', '5'].forEach(L => {
      const flat = []; P[L].units.forEach(u => u.stops.forEach(s => flat.push(s)));
      flat.forEach((st, i) => {
        if (st.k !== 's' && st.k !== 'l') return;
        const lines = (st.k === 'l' ? D.l[st.l] : D.s[st.s]) || {};
        Object.values(lines).forEach(hs => hs.forEach(h => { const g = flat.findIndex(x => x.k === 'g' && x.g === lessonOf[h[0]]); if (g > i) out.push((st.l || st.s) + ' before ' + lessonOf[h[0]]); }));
      });
    });
    return out;
  });
  check(bad.length === 0, 'from HSK 2 on, scenes and passages come after the grammar lessons they use' + (bad.length ? ': ' + bad.slice(0, 4).join('; ') : ''));
  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' grammar-in-the-wild check(s) failed'); process.exit(1); }
  console.log('all grammar-in-the-wild checks passed');
})();
