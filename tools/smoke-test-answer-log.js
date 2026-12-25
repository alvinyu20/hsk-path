/* Browser test (25 Dec): every answer in the log carries the model's recall chance (p) and stability (s) from just BEFORE it, and the strength
 * changes that used to go unlogged are logged too: dictation (kind d), a Word web game (kind w). Used by tools/calibration.py.
 *   NODE_PATH=$(npm root -g) node tools/smoke-test-answer-log.js */
const path = require('path');
const { chromium } = require('./pw');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const near = (a, b) => typeof a === 'number' && Math.abs(a - b) < 0.002;

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 } });
  await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/'); await page.waitForSelector('.app'); await page.waitForTimeout(300);
  await page.evaluate(() => window.shanlu.setState({ onb: { s: 'done', v: 'path' } }));
  const last = () => page.evaluate(() => (window.shanlu.state.rlog || []).slice(-1)[0]);
  const R = (s, days) => Math.pow(1 + (19 / 81) * days / s, -0.5);

  // a Review flip card: 好 seen 10 days ago with a 5-day stability
  await page.evaluate(() => { const S = window.shanlu.state; const ws = Object.assign({}, S.ws); ws['好'] = { see: { s: 5, t: Date.now() - 10 * 864e5, d: 5 }, hear: { s: 0 }, prod: { s: 0 } }; window.shanlu.setState({ ws, rq: ['好'], rflip: true, screen: 'review' }); window.shanlu.rate('good'); });
  let e = await last();
  check(e && e[1] === '好' && e[2] === 's' && e[3] === 'g' && near(e[5], R(5, 10)) && near(e[6], 5), 'a Review answer logs the recall chance and stability from before it: ' + JSON.stringify(e));
  check(await page.evaluate(() => window.shanlu.state.ws['好'].see.s > 5), 'and the word\'s memory still moves on as before');

  // dictation: each word of the clip is logged by ear (kind d); a side never started logs null
  const d = await page.evaluate(() => {
    const S = window.shanlu.state; window.shanlu.setState({ screen: 'listen', lmode: 'dict', dchecked: false, dtyped: 'xxxx' });
    const clip = window.shanlu.testApi && window.shanlu.testApi.clip ? window.shanlu.testApi.clip(S.dclip) : null; return { n0: (S.rlog || []).length, clip };
  });
  await page.evaluate(() => window.shanlu.checkDict());
  const log = await page.evaluate(() => window.shanlu.state.rlog || []);
  const dict = log.slice(d.n0).filter(x => x[4] === 'd');
  check(dict.length >= 1 && dict.every(x => x[2] === 'h' && x[3] === 'a'), 'dictation logs each word of the clip by ear (all wrong here: nothing typed matched): ' + dict.length);
  check(dict.every(x => x[5] === null || (x[5] > 0 && x[5] <= 1)), 'p is a chance, or null for a side never started');

  // a Word web game answer (kind w)
  const w0 = await page.evaluate(() => (window.shanlu.state.rlog || []).length);
  await page.evaluate(() => { const r = window.shanlu.applyRating('好', 'good', ['see']); window.shanlu.setState({ ws: r.ws, rlog: r.rlog }); });
  e = await last();
  check(await page.evaluate(() => (window.shanlu.state.rlog || []).length) === w0 + 1 && e[4] === 'w' && e[1] === '好' && e[5] > 0.99, 'a Word web game logs its answer (kind w), right after the last review so the chance is near 1: ' + JSON.stringify(e));

  check(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await browser.close(); server.close();
  console.log(failures ? failures + ' check(s) failed' : 'answer log tests passed');
  process.exit(failures ? 1 : 0);
})();
