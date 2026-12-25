/* Browser test (25 Dec): spoken coverage at the top of the can-do book (covVals in app.js, data/coverage.js). Phone size (390x763).
 *   NODE_PATH=$(npm root -g) node tools/smoke-test-coverage.js
 * The expected numbers are worked out here from data/coverage.js with the same rule (count x recall, compounds as the product of their parts),
 * so the test catches a wrong side, a wrong total or a missed compound. */
const path = require('path');
const { chromium } = require('./pw');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/'); await page.waitForSelector('.app'); await page.waitForTimeout(300);
  await page.evaluate(() => window.shanlu.setState({ onb: { s: 'done', v: 'path' } }));

  check(await page.evaluate(() => !window.SHANLU_COVERAGE), 'the coverage data is not loaded at start-up');
  await page.evaluate(() => window.shanlu.go('cando'));
  await page.waitForSelector('.cov', { timeout: 5000 }).catch(() => {});
  check(await page.locator('.cov').count() === 1, 'opening the can-do book loads the data and shows the block');

  // 的 known by ear and by reading (just reviewed, long memory); 我 and 是 by reading only; 你 by ear only, half-forgotten
  const now = await page.evaluate(() => Date.now());
  const o = { s: 0 }, strong = { s: 200, t: now, d: 5 };   // every word keeps all three sides (an unstarted one is { s: 0 })
  const seed = {
    '的': { see: strong, hear: strong, prod: o },
    '我': { see: strong, hear: o, prod: o },
    '是': { see: strong, hear: o, prod: o },
    '你': { see: o, hear: { s: 2, t: now - 20 * 864e5, d: 5 }, prod: o },
  };
  await page.evaluate((ws) => window.shanlu.setState({ ws: Object.assign({}, window.shanlu.state.ws, ws) }), seed);
  await page.waitForTimeout(150);
  const exp = await page.evaluate((seed) => {
    const C = window.SHANLU_COVERAGE, ws = Object.assign({}, window.shanlu.state.ws);
    const R = (d) => (d && d.s > 0 ? Math.pow(1 + (19 / 81) * Math.max(0, (Date.now() - d.t) / 864e5) / d.s, -0.5) : 0);
    const p = (z, k) => R(ws[z] && ws[z][k]);
    let ear = 0, read = 0;
    for (const z in C.w) { ear += C.w[z] * p(z, 'hear'); read += C.w[z] * p(z, 'see'); }
    C.c.forEach(r => { let e = r[0], g = r[0]; r.slice(1).forEach(z => { e *= p(z, 'hear'); g *= p(z, 'see'); }); ear += e; read += g; });
    return { ear: Math.round(100 * ear / C.total) + '%', read: Math.round(100 * read / C.total) + '%', ceil: Math.round(100 * C.ceil['5']) + '%', shide: C.c.some(r => r.length === 3 && r[1] === '是' && r[2] === '的') };
  }, seed);
  const shown = { ear: (await page.locator('.cov-n.ear b').innerText()).trim(), read: (await page.locator('.cov-n.read b').innerText()).trim() };
  check(shown.ear === exp.ear && shown.read === exp.read, 'by ear ' + shown.ear + ' and by reading ' + shown.read + ' match the rule (' + exp.ear + ', ' + exp.read + ')');
  check(exp.shide, 'a common word made of cards (是的 = 是 + 的) is in the data as a compound');
  check(parseInt(shown.read) > parseInt(shown.ear), 'reading counts 我 and 是, which were never checked by ear');
  check((await page.locator('.cov-p').innerText()).includes(exp.ceil), 'the HSK 1-5 ceiling is named: ' + exp.ceil);
  const chips = await page.locator('.cov-chip').allInnerTexts();
  check(chips.length <= 8 && chips.indexOf('我') >= 0 && chips.indexOf('是') >= 0 && chips.indexOf('的') < 0 && chips.indexOf('你') < 0, 'not checked by ear yet: 我 and 是, not 的 or 你 (' + chips.join(' ') + ')');
  check(chips.indexOf('我') < chips.indexOf('是'), 'the most heard word comes first');
  check(/by ear/.test(await page.locator('.cov').getAttribute('aria-label')), 'the block has a spoken summary');

  const fit = await page.evaluate(() => { const r = document.querySelector('.cov').getBoundingClientRect(); return { w: document.documentElement.scrollWidth, right: r.right, h: r.height }; });
  check(fit.w <= 390 && fit.right <= 390, 'it fits a 390 px phone');
  await page.locator('.cov').screenshot({ path: '/tmp/coverage.png' }).catch(() => {});

  // a new learner: nothing known, no chips, still no error
  await page.evaluate(() => { const ws = {}; Object.keys(window.shanlu.state.ws).forEach(z => { ws[z] = { see: { s: 0 }, hear: { s: 0 }, prod: { s: 0 } }; }); window.shanlu.setState({ ws }); });
  await page.waitForTimeout(100);
  check((await page.locator('.cov-n.ear b').innerText()).trim() === '0%' && await page.locator('.cov-chip').count() === 0, 'with no words yet: 0% and no list');

  check(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await browser.close(); server.close();
  console.log(failures ? failures + ' check(s) failed' : 'coverage tests passed');
  process.exit(failures ? 1 : 0);
})();
