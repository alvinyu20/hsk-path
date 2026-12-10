/* Browser test (10 Dec): H6 weekly recap card on Today. Phone size (390x763).
 *   NODE_PATH=$(npm root -g) node tools/smoke-test-weekly-recap.js */
const path = require('path');
const { chromium } = require('./pw');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
// day i (0 = Monday) of the week `back` weeks ago
const wday = (back, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * back + i); return d; };

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/'); await page.waitForSelector('.app'); await page.waitForTimeout(300);
  await page.evaluate(() => window.shanlu.setState({ onb: { s: 'done', v: 'path' } }));

  // nothing studied last week: no card
  await page.evaluate(() => { window.shanlu.testApi.recapReset(); window.shanlu.go('home'); }); await page.waitForTimeout(100);
  check(await page.locator('.card.wr').count() === 0, 'no recap card when last week had no study');

  // last week: 3 days, 25 + 40 + 10 minutes, 6 answers (one wrong), 2 lines said right, 3 grammar questions (2 right), a sprint at 41 chars/min;
  // the week before: 1 day, 20 minutes
  const lw = [0, 1, 4].map(i => ymd(wday(1, i))), pw = ymd(wday(2, 2));
  await page.evaluate(([lw, pw, ts]) => {
    const key = Object.keys(localStorage).find(k => /^shanlu-progress-v1/.test(k)) || 'shanlu-progress-v1';
    const o = JSON.parse(localStorage.getItem(key) || '{}');
    o.activity = Object.assign({}, o.activity, { [lw[0]]: true, [lw[1]]: true, [lw[2]]: true, [pw]: true });
    o.minLog = Object.assign({}, o.minLog, { [lw[0]]: 25, [lw[1]]: 40, [lw[2]]: 10, [pw]: 20 });
    o.rlog = (o.rlog || []).concat([[ts[0], '你', 's', 'g', 'r'], [ts[0], '好', 's', 'a', 'r'], [ts[1], '你', 'h', 'g', 'r'], [ts[1], '是', 's', 'e', 'r'], [ts[2], '的', 's', 'g', 'r'], [ts[2], '你', 'p', 'h', 'r']]);
    localStorage.setItem(key, JSON.stringify(o));
    const T = window.shanlu.testApi;
    T.prefSet('dlog', { [lw[0] + '|say']: 2, [lw[1] + '|gram']: 3, [lw[1] + '|gramok']: 2 });
    T.prefSet('sprint', { runs: [{ d: lw[2], t: 'x', c: [30, 41, 38], w: [5, 6, 6] }], best: 41 });
    T.prefSet('recapSeen', '');
    T.recapReset(); window.shanlu.go('home');
  }, [lw, pw, [wday(1, 0).getTime(), wday(1, 1).getTime(), wday(1, 4).getTime()]]);
  await page.waitForTimeout(150);
  const card = page.locator('.card.wr');
  check(await card.count() === 1, 'the recap card shows on Today');
  const txt = (await card.count()) ? await card.innerText() : '';
  check(/周报/.test(txt) && /Last week · \d+ \w+ – \d+ \w+/.test(txt), 'with 周报 and the week\'s dates');
  check(/3 of 7 days/.test(txt) && await card.locator('.wrb-seal b').innerText() === '3' && await card.locator('.wrb-dots .wr-day.on').count() === 3, '3 of 7 days studied: the seal, and three lit day dots');
  check(/minutes\s*75\s*▲55/.test(txt) && await card.locator('.wr-ch.up').count() >= 2, '75 minutes, ▲55 on the week before');
  check(/words answered · 83% right\s*6/.test(txt), '6 words answered, 83% right');
  check(/lines said right out loud\s*2/.test(txt), '2 lines said right out loud');
  check(/grammar by ear right\s*2\/3/.test(txt), 'grammar by ear 2 of 3 right');
  check(/characters a minute, best sprint\s*41/.test(txt), 'best sprint 41 characters a minute');
  check(/Best day: \w+day, 40 min/.test(txt) && await card.locator('.wrb-dots .wr-day.best').count() === 1, 'the best day is named (40 minutes) and its dot is marked');
  // Got it hides it for the week; the lanterns bring it back
  await page.locator('.wr-x').click(); await page.waitForTimeout(100);
  check(await page.locator('.card.wr').count() === 0, 'Got it hides the card');
  await page.evaluate(() => window.shanlu.go('home')); await page.waitForTimeout(80);
  check(await page.locator('.card.wr').count() === 0, 'and it stays hidden this week');
  await page.locator('.wr-open').click(); await page.waitForTimeout(100);
  check(await page.locator('.card.wr').count() === 1 && await page.locator('.wr-open').count() === 0, 'the Last week button on the Today card opens it again');
  await page.locator('.card.wr').scrollIntoViewIfNeeded(); await page.screenshot({ path: '/tmp/recap.png' }).catch(() => {});
  await page.locator('.wr-x').click(); await page.waitForSelector('.wr-open', { timeout: 3000 }).catch(() => {});
  check(await page.locator('.card.wr').count() === 0 && await page.locator('.wr-open').count() === 1, 'and Got it closes it again');
  // the day log: a grammar-by-ear answer and a line said right are counted today
  const today = ymd(new Date());
  await page.evaluate(() => window.shanlu.testApi.prefSet('dlog', {}));
  await page.evaluate(() => { const T = window.shanlu.testApi; T.dlogAdd('say'); T.dlogAdd('say'); });
  const dl = await page.evaluate(() => window.shanlu.testApi.prefGet('dlog', {}));
  check(dl[today + '|say'] === 2, 'the day log counts by day (' + JSON.stringify(dl) + ')');

  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); server.close();
  console.log(failures ? failures + ' weekly recap check(s) failed' : 'weekly recap tests passed');
  process.exit(failures ? 1 : 0);
})();
