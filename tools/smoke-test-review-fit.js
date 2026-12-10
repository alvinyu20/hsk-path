/* Browser test: on a phone, an answered Review card still fits above the tab bar (the phone layout does not scroll, so anything below is cut off),
 * at the height an iPhone Home Screen app really has (844 minus ~80px of status bar and home bar) and with the mastery line showing; and a Say it
 * card whose English is shared with another word (两 / 二 "two") shows its example with the word blanked, so the two can be told apart.
 * Usage: NODE_PATH=$(npm root -g) node tools/smoke-test-review-fit.js */
const path = require('path');
const { chromium, engine } = require('./pw');
// Linux WebKit draws Chinese with another fallback font, whose lines are a little taller than on an iPhone or in Chromium: in WebKit the
// pixel checks allow SLACK px (the 7 Dec WebKit run: the answered listening card was 10 px taller). Chromium stays exact.
const SLACK = engine === 'webkit' ? 12 : 0;
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
(async () => {
  await new Promise(r => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  for (const [it, typed] of [['高兴#h', ''], ['两#p', 'gao1xing4'], ['你好#p', 'ni3']]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
    await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; if (!localStorage.getItem('shanlu-person')) localStorage.setItem('shanlu-person', JSON.stringify({ prefs: { typT: { v: 1, at: 1 } } })); });
    const page = await ctx.newPage(); const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(site); await page.waitForSelector('.app'); await page.waitForTimeout(300);
    await page.evaluate((it) => { const s = window.shanlu; s.go('review'); s.lapsed = {}; s.rvKey = null; s.setState({ rq: [it], rtotal: 1, rdone: 0, rstep: 0, rcomplete: false, qchecked: false, qchoice: null, qtyped: '', qfeed: '' }); }, it);
    await page.waitForSelector('.rev .q-card');
    const zh = it.split('#')[0];
    // Check and Continue in the same spot, so the thumb stays put (Alvin, 1 Dec 2026)
    const goBox = (t) => page.evaluate((t) => { const b = [...document.querySelectorAll('.rev button')].find(x => x.offsetParent && x.textContent.trim() === t); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); }, t);
    let chk = null;
    if (it.endsWith('#p')) {
      const rival = await page.evaluate((z) => window.shanlu.testApi.hasRival(z), zh);
      const cue = await page.locator('.q-cue').count() ? await page.locator('.q-cue').innerText() : '';
      if (zh === '两') check(rival && /＿＿/.test(cue) && cue.indexOf('两') < 0, 'Say it for 两 shows its example with the word blanked (' + cue + ')');
      else check(!rival === !cue, 'Say it for ' + zh + ' shows a blanked example only when another word shares its English (' + (cue || 'none') + ')');
      await page.fill('#answer-input', typed); chk = await goBox('Check'); await page.keyboard.press('Enter');
    } else {
      await page.locator('.rev .opt').nth(2).click();
      chk = await goBox('Check');
      if (await page.locator('.rev button', { hasText: /^Check$/ }).count()) await page.locator('.rev button', { hasText: /^Check$/ }).click();
    }
    await page.evaluate(() => window.shanlu.setState({ rlast: { zh: '高兴', from: 54, to: 60 } }));   // the mastery line, as after a few cards
    await page.waitForSelector('.rev .fb');
    await page.waitForTimeout(300);
    const m = await page.evaluate(() => {
      const nav = document.querySelector('.bnav, .tabbar, nav'); if (document.querySelector('.rev .trk-row') && document.querySelector('.rev .trk-row').offsetParent) return { top: 0, fb: 1, rep: 1, trk: 1, row: 'the old Mark as tricky row still shows' }; const top = nav ? nav.getBoundingClientRect().top : innerHeight;
      const fb = document.querySelector('.rev .fb').getBoundingClientRect().bottom;
      const rep = document.querySelector('.rev .fb .report').getBoundingClientRect().bottom;
      const trk = document.querySelector('.rev .fb .trk-in'); return { top: Math.round(top), fb: Math.round(fb), rep: Math.round(rep), trk: trk && trk.offsetParent ? Math.round(trk.getBoundingClientRect().bottom) : -1 };
    });
    check(m.fb <= m.top + SLACK && m.rep <= m.top + SLACK && m.trk > 0 && m.trk <= m.top + SLACK, it + ': the answer box, Report a mistake and Mark as tricky are above the tab bar (' + JSON.stringify(m) + ')');
    const cont = await goBox('Continue');
    check(chk && cont && chk.every((v, i) => Math.abs(v - cont[i]) <= 1 + SLACK), it + ': Continue is exactly where Check was (' + JSON.stringify(chk) + ' / ' + JSON.stringify(cont) + ')');
    check(cont && cont[1] + cont[3] <= m.top + SLACK, it + ': Continue is above the tab bar');
    check(errors.length === 0, it + ': no page errors' + (errors.length ? ': ' + errors[0] : ''));
    await ctx.close();
  }
  // the chip over the card (10 Dec): a new word in its learning steps shows its step, not an older word's mastery; it is not kept across a reload
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
    await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; });
    const page = await ctx.newPage(); await page.goto(site); await page.waitForSelector('.app'); await page.waitForTimeout(300);
    const r = await page.evaluate(() => { const s = window.shanlu; return [s.rLastOf('车站', { lrn: { 车站: { st: 1 } }, from: 0, to: 0 }), s.rLastOf('高兴', { lrn: {}, from: 53, to: 54 })]; });
    check(r[0].step === 1 && r[0].of === 2 && r[1].from === 53 && r[1].to === 54 && r[1].of === undefined, 'a learning word gets its step, a word in memory its mastery change');
    await page.evaluate(() => { const s = window.shanlu; s.go('review'); s.setState({ rlast: { zh: '车站', step: 1, of: 2 } }); });
    await page.waitForTimeout(150);
    const t = await page.evaluate(() => window.shanlu.renderVals().rlastText);
    check(/车站: new word, recalled 1 of 2/.test(t), 'the chip says so (' + t + ')');
    await page.evaluate(() => window.shanlu.setState({ rlast: { zh: '高兴', from: 53, to: 54 } })); await page.waitForTimeout(400);
    await page.reload(); await page.waitForSelector('.app'); await page.waitForTimeout(300);
    check(!(await page.evaluate(() => window.shanlu.state.rlast)), 'after a reload no old chip comes back');
    await ctx.close();
  }
  await browser.close(); server.close();
  console.log(failures ? failures + ' review fit check(s) failed' : 'all review fit checks passed');
  process.exit(failures ? 1 : 0);
})();
