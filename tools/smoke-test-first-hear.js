/* Browser test (25 Dec): first by-ear checks in Review, and the per-side growth from the first calibration check (SIDE_GAIN in app.js).
 *   NODE_PATH=$(npm root -g) node tools/smoke-test-first-hear.js
 * - words recognised at least twice whose hear side never started ride along in Review as listening cards, up to 8 a day, most heard first
 * - a first check by ear is logged with no recall chance (p null), and counts against the 8
 * - a right answer grows a typed/said stability by 0.6 of the old gain and a reading/listening one by 1.5 */
const path = require('path');
const { chromium } = require('./pw');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 } });
  await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/'); await page.waitForSelector('.app'); await page.waitForTimeout(300);
  await page.evaluate(() => window.shanlu.setState({ onb: { s: 'done', v: 'path' } }));
  await page.evaluate(() => new Promise(r => window.ShanluData.load(['data/coverage.js'], r)));

  // 12 words read well (see 5 days, reviewed two days ago), never heard; one more read only once (see 1.5: not yet); one already heard
  const words = await page.evaluate(() => {
    const now = Date.now(), o = { s: 0 }, ws = {}, S = window.shanlu.state;
    const keys = Object.keys(S.ws).filter(z => !/[\uFE01-\uFE03]/.test(z)).slice(0, 14);
    Object.keys(S.ws).forEach(z => { ws[z] = { see: o, hear: o, prod: o }; });
    keys.slice(0, 12).forEach(z => { ws[z] = { see: { s: 5, t: now - 2 * 864e5, d: 5 }, hear: o, prod: o }; });   // read two days ago
    ws[keys[12]] = { see: { s: 1.5, t: now, d: 5 }, hear: o, prod: o };
    ws[keys[13]] = { see: { s: 5, t: now, d: 5 }, hear: { s: 4, t: now, d: 5 }, prod: o };
    window.shanlu.setState({ ws, lrn: {}, rlog: [] });
    return keys;
  });
  // a new day: the day's Review is built with them (rollDay runs when the app opens on a new day)
  await page.evaluate(() => window.shanlu.setState({ day: '2000-01-01' }));
  await page.waitForTimeout(400);
  await page.reload(); await page.waitForSelector('.app'); await page.waitForTimeout(400);
  await page.evaluate(() => new Promise(r => window.ShanluData.load(['data/coverage.js'], r)));
  let rq = await page.evaluate(() => window.shanlu.state.rq);
  const firsts = rq.filter(it => /#h$/.test(it)).map(it => it.replace('#h', ''));
  check(firsts.length === 8, 'up to 8 first by-ear checks join Review (' + firsts.length + ')');
  check(firsts.every(z => words.slice(0, 12).indexOf(z) >= 0), 'only words read at least twice whose hear side never started');
  const today = await page.evaluate((w) => { const ws = Object.assign({}, window.shanlu.state.ws); ws[w] = Object.assign({}, ws[w], { see: { s: 5, t: Date.now(), d: 5 } }); window.shanlu.setState({ ws }); window.shanlu.practiceAnyway(); return window.shanlu.state.rq.indexOf(w + '#h'); }, words[11]);
  check(today < 0, 'a word reviewed by reading today waits until tomorrow for its first check by ear');
  const counts = await page.evaluate((f) => f.map(z => (window.SHANLU_COVERAGE.w[z] || 0)), firsts);
  check(counts.every((c, i) => i === 0 || counts[i - 1] >= c), 'the most heard in everyday speech come first (' + counts.join(' ') + ')');

  // answering one: logged with p null, its hear side starts, and one fewer joins today
  const res = await page.evaluate((zh) => { const r = window.shanlu.rGrade(zh + '#h', 'good', 'audio'); window.shanlu.setState({ ws: r.ws, rlog: window.shanlu.state.rlog.concat(r.rlog || []) }); return window.shanlu.state.rlog.slice(-1)[0]; }, firsts[0]);
  check(res && res[1] === firsts[0] && res[2] === 'h' && res[5] === null, 'a first check by ear is logged with no recall chance: ' + JSON.stringify(res));
  check(await page.evaluate((zh) => window.shanlu.state.ws[zh].hear.s === 1.5, firsts[0]), 'and its hear side starts (stability 1.5 days, as any new side)');
  await page.evaluate(() => window.shanlu.practiceAnyway());
  rq = await page.evaluate(() => window.shanlu.state.rq);
  const again = rq.filter(it => /#h$/.test(it)).map(it => it.replace('#h', ''));
  check(again.length === 7 && again.indexOf(firsts[0]) < 0, 'Practice anyway that day brings 7 more, not the one already checked (' + again.length + ')');
  const more = await page.evaluate((w) => {   // one word due by reading, so "Review N more" has something to build
    const ws = Object.assign({}, window.shanlu.state.ws); ws[w] = Object.assign({}, ws[w], { see: { s: 2, t: Date.now() - 30 * 864e5, d: 5 } });
    window.shanlu.setState({ ws, rq: [] }); window.shanlu.reviewMore(); const S = window.shanlu.state;
    return { rq: S.rq, firstHear: S.rq.filter(it => /#h$/.test(it) && !(S.ws[it.replace('#h', '')].hear.s > 0)) };
  }, words[5]);
  check(more.rq.indexOf(words[5]) >= 0 && more.firstHear.length === 0, '"Review N more" brings the due word and no first by-ear checks (its button names how many are due): ' + more.rq.join(' '));

  // SIDE_GAIN: the same right answer grows each side differently
  const g = await page.evaluate(() => {
    const now = Date.now(), zh = Object.keys(window.shanlu.state.ws)[20], d0 = { s: 10, t: now - 10 * 864e5, d: 5 };
    const ws = Object.assign({}, window.shanlu.state.ws); ws[zh] = { see: d0, hear: d0, prod: d0 }; window.shanlu.setState({ ws });
    const after = (it, kind) => { const r = window.shanlu.rGrade(it, 'good', kind); return r.ws[zh]; };
    return { see: after(zh, 'flip').see.s, prod: after(zh + '#p', 'type').prod.s, hear: after(zh + '#h', 'audio').hear.s };
  });
  const R = Math.pow(1 + (19 / 81) * 10 / 10, -0.5), grow = 1 + (2.2 + 1.4 * (1 - R) - 1) * Math.max(0.5, 1.3 - 0.06 * 5), plain = 10 * grow;
  const near = (a, b) => Math.abs(a - b) < 0.05;
  check(near(g.prod, 10 + (plain - 10) * 0.6), 'typed/said: a Good grows the stability by 0.6 of the old gain (' + g.prod.toFixed(2) + ', was ' + plain.toFixed(2) + ')');
  check(near(g.see, 10 + (plain - 10) * 1.5) && near(g.hear, 10 + (plain - 10) * 1.5), 'reading and listening: by 1.5 (' + g.see.toFixed(2) + ', ' + g.hear.toFixed(2) + ')');

  check(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await browser.close(); server.close();
  console.log(failures ? failures + ' check(s) failed' : 'first by-ear tests passed');
  process.exit(failures ? 1 : 0);
})();
