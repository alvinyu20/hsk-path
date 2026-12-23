/* Browser test for Listening lab > Dialogues: the Path's listening passages you have done, listed by level (missed ones first, tagged),
 * opened from there and back again; the five lab tiles still fit a phone.
 * Usage: NODE_PATH=$(npm root -g) node tools/smoke-test-listen-dialogues.js */
const path = require('path');
const { chromium } = require('./pw');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
(async () => {
  await new Promise(r => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(site); await page.waitForSelector('.app'); await page.waitForTimeout(300);

  await page.evaluate(() => { const s = window.shanlu; s.go('listen'); s.setState({ lmode: 'psg' }); });
  await page.waitForSelector('.lpsg');
  check(/Nothing here yet/.test(await page.locator('.lpsg').innerText()), 'with nothing heard, Dialogues says where they come from');

  await page.evaluate(() => { const T = window.shanlu.testApi; T.prefSet('psg.p1-family', { b: 3, n: 2, r: 1.25 }); T.prefSet('psg.p1-time', { b: 1, n: 1 }); T.prefSet('psg.p2-family', { b: 2, n: 1 }); window.shanlu.setState({ lmode: 'psg' }); });
  await page.waitForSelector('.lpsg-row');
  const L = await page.evaluate(() => ({ h: [...document.querySelectorAll('.lpsg-h')].map(x => x.textContent), rows: [...document.querySelectorAll('.lpsg-row')].map(x => x.innerText.replace(/\s+/g, ' ')), left: (document.querySelector('.lpsg-left') || {}).textContent || '' }));
  check(L.h.join(',') === 'HSK 1,HSK 2' && L.rows.length === 3, 'heard passages are listed by level, this level first (' + L.h.join(',') + ', ' + L.rows.length + ' rows)');
  check(/2 missed/.test(L.rows[0]) && /Best 1 of 3/.test(L.rows[0]) && /All right/.test(L.rows[1]) && /heard 2 times/.test(L.rows[1]) && /1\.25× rung/.test(L.rows[1]), 'one with a missed question comes first; each shows its best, tries and rung (' + L.rows.slice(0, 2).join(' | ') + ')');
  check(/more are waiting on your HSK 1 Path/.test(L.left), 'it says how many are still waiting on the Path (' + L.left.trim() + ')');

  // the mode switch (22 Dec: one button and a menu in place of five tiles) fits a phone, and its menu lists all five, labels inside
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.lab-sw-btn').click(); await page.waitForTimeout(80);
  const fit = await page.evaluate(() => [...document.querySelectorAll('.lab-menu button')].map(b => { const r = b.getBoundingClientRect(), t = b.querySelector('b').getBoundingClientRect(); return { ok: t.left >= r.left - 1 && t.right <= r.right + 1 && r.right <= innerWidth && r.bottom <= innerHeight }; }));
  check(fit.length === 5 && fit.every(f => f.ok), 'the Listening modes menu lists all five on a phone screen, labels inside');
  await page.locator('.lab-menu button', { hasText: 'Dialogues' }).click(); await page.waitForTimeout(80);
  check(!(await page.locator('.lab-menu').count()) && /Dialogues/.test(await page.locator('.lab-sw-btn').innerText()), 'picking one closes the menu and the switch shows it');

  // open one, come back to the list
  await page.locator('.lpsg-row').first().click();
  await page.waitForSelector('.psg-card');
  const crumb = await page.locator('.crumb').first().innerText();
  check(await page.evaluate(() => window.shanlu.state.screen === 'passage' && window.shanlu.state.psg.id === 'p1-time') && /Listening/.test(crumb), 'tapping one opens that passage, with Back to Listening (' + crumb.trim() + ')');
  await page.evaluate(() => { const s = window.shanlu; s.setState({ psg: Object.assign({}, s.state.psg, { stage: 'done', right: 3, gain: 6 }) }); });
  await page.locator('button', { hasText: 'Back to the list' }).click();
  await page.waitForSelector('.lpsg');
  check(await page.evaluate(() => window.shanlu.state.screen === 'listen' && window.shanlu.state.lmode === 'psg'), 'Back to the list returns to Dialogues');

  // a long list scrolls inside its card on a phone (the lab screen itself does not scroll)
  await page.evaluate(() => { const s = window.shanlu, T = s.testApi; [1, 2].forEach(n => window.SHANLU_PASSAGES[n].forEach(x => T.prefSet('psg.' + x.id, { b: 1, n: 1 }))); s.setState({ lmode: 'psg' }); });
  await page.waitForFunction(() => document.querySelectorAll('.lpsg-row').length === window.SHANLU_PASSAGES[1].length + window.SHANLU_PASSAGES[2].length);
  await page.evaluate(() => { const c = document.querySelector('.lpsg'); c.scrollTop = c.scrollHeight; });
  await page.waitForTimeout(100);
  const sc = await page.evaluate(() => { const c = document.querySelector('.lpsg'), e = [...document.querySelectorAll('.lpsg-row')].pop().getBoundingClientRect(), nav = document.querySelector('.bnav, nav'); return { scroll: c.scrollHeight > c.clientHeight, bottom: e.bottom, max: nav ? nav.getBoundingClientRect().top : innerHeight }; });
  check(sc.scroll && sc.bottom <= sc.max + 1, 'a long list scrolls inside its card and the last one can be reached');

  // from the Path it still goes back to the Path
  await page.evaluate(() => window.shanlu.psgOpen('p1-family'));
  await page.waitForSelector('.psg-card');
  check(/Path/.test(await page.locator('.crumb').first().innerText()), 'a passage opened from the Path still goes back to the Path');
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' failed'); process.exit(1); }
  console.log('dialogue list tests passed');
})().catch(e => { console.error(e); process.exit(1); });
