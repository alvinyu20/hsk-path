/* Browser test for GR1, grammar anchor cards in Review: once a grammar lesson has a score its points' anchor sentences join the daily Review,
 * at most 5 a day; a card is either "put it in order" (coloured tiles, the point in red) or "listen and say it" (checked by yourself, with
 * Got it at the Continue spot; dropped 4 Dec, every anchor is now an order card); answers go to the person pref gan and the point's own grammar memory; no word fields leak onto the card.
 * Usage: NODE_PATH=$(npm root -g) node tools/smoke-test-grammar-anchors.js */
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
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(site); await page.waitForSelector('.app'); await page.waitForTimeout(300);

  // eligibility and the daily cap
  const q = await page.evaluate(() => {
    const T = window.shanlu.testApi, G = window.HSK1_GRAMMAR;
    const none = T.ancQueue({}).length;
    const gres = {}; G.lessons.slice(0, 4).forEach(l => { gres[l.id] = 60; });
    const pts = G.points.filter(p => gres[p.lesson] && p.anc).map(p => p.id);
    const got = T.ancQueue(gres);
    return { none, n: got.length, all: pts.length, ok: got.every(x => pts.indexOf(x.slice(1)) >= 0), cap: T.ANC_DAY, spread: T.withAnc(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], ['@x', '@y']) };
  });
  check(q.none === 0, 'no anchor cards before any grammar lesson has a score');
  check(q.cap === 5 && q.n === Math.min(5, q.all) && q.ok, 'studied lessons give anchor cards, at most 5 a day (' + q.n + ' of ' + q.all + ')');
  check(q.spread.join(',') === 'a,b,c,@x,d,e,f,@y,g,h', 'they are spread through the word cards (' + q.spread.join(',') + ')');

  // an order card
  const pid = await page.evaluate(() => window.HSK1_GRAMMAR.points.find(p => p.anc && p.anc.tiles.length >= 4 && p.anc.tiles.some(t => t[1] === 'k')).id);
  await page.evaluate((pid) => { const s = window.shanlu; s.go('review'); s.lapsed = {}; s.rvKey = null; s.setState({ rq: ['@' + pid, '你好'], rtotal: 2, rdone: 0, rstep: 0, rcomplete: false, qchecked: false, qchoice: null, qtyped: '', qfeed: '', qpicked: [] }); }, pid);
  await page.waitForSelector('.rev .q-card .bank .tile');
  const card = await page.evaluate(() => ({ kick: document.querySelector('.rev .kick').textContent, n: document.querySelectorAll('.rev .bank .tile').length, red: document.querySelectorAll('.rev .bank .tile.tk-k').length, flag: !!document.querySelector('.rev .trk-in, .rev .trk-row, .leech') }));
  check(/^Grammar/.test(card.kick) && card.n >= 4 && card.red >= 1 && !card.flag, 'an order card: Grammar kicker, coloured tiles with the point in red, no word fields (' + JSON.stringify(card) + ')');
  const toks = await page.evaluate(() => window.shanlu.quizQs[0].toks);
  for (const t of toks) {
    const i = await page.evaluate((t) => { const q = window.shanlu.quizQs[0]; const S = window.shanlu.state; return q.tiles.findIndex((x, j) => x === t && S.qpicked.indexOf(j) < 0); }, t);
    await page.evaluate((i) => window.shanlu.pick(i), i);
  }
  await page.locator('.rev button', { hasText: /^Check$/ }).click();
  await page.waitForSelector('.rev .fb');
  check(await page.evaluate(() => window.shanlu.state.qcorrect), 'tiles in the right order are marked right');
  await page.locator('.rev .fb-go').click();
  await page.waitForTimeout(300);
  const g1 = await page.evaluate((pid) => { const p = JSON.parse(localStorage.getItem('shanlu-person')).prefs.gan.v[pid]; return { p, gpt: !!window.shanlu.state.gpt[pid], rq: window.shanlu.state.rq }; }, pid);
  check(g1.p && g1.p.n === 1 && g1.p.i >= 1 && g1.p.d > Date.now() && g1.gpt, 'the answer is saved in gan (due in ' + (g1.p && g1.p.i) + ' day) and moves the point\'s grammar memory');
  check(g1.rq.length === 1 && g1.rq[0] === '你好', 'the queue moves on to the word card');

  // the second showing is an order card again (the listen-and-say card was dropped 4 Dec); a wrong order counts a miss and comes back later
  await page.evaluate((pid) => { const s = window.shanlu; s.lapsed = {}; s.rvKey = null; s.setState({ rq: ['@' + pid], rtotal: 1, rdone: 0, rstep: 1, rcomplete: false, qchecked: false, qchoice: null, qtyped: '', qfeed: '', qpicked: [] }); }, pid);
  await page.waitForSelector('.rev .q-card');
  const t2 = await page.evaluate(() => window.shanlu.quizQs[0].type); const sh2 = await page.locator('.rev button:visible', { hasText: /^Show it$/ }).count();
  check(t2 === 'order' && !sh2, 'the second showing is an order card, not listen-and-say (' + t2 + ', ' + sh2 + ')');
  const toks2 = (await page.evaluate(() => window.shanlu.quizQs[0].toks)).slice().reverse();
  for (const t of toks2) {
    const i = await page.evaluate((t) => { const q = window.shanlu.quizQs[0]; const S = window.shanlu.state; return q.tiles.findIndex((x, j) => x === t && S.qpicked.indexOf(j) < 0); }, t);
    await page.evaluate((i) => window.shanlu.pick(i), i);
  }
  await page.locator('.rev button', { hasText: /^Check$/ }).click();
  await page.waitForSelector('.rev .fb');
  check(!(await page.evaluate(() => window.shanlu.state.qcorrect)), 'tiles in the wrong order are marked wrong');
  await page.locator('.rev .fb-go').click();
  await page.waitForTimeout(300);
  const g2 = await page.evaluate((pid) => { const p = JSON.parse(localStorage.getItem('shanlu-person')).prefs.gan.v[pid]; return { p, rq: window.shanlu.state.rq }; }, pid);
  check(g2.p.n === 2 && g2.p.l === 1 && g2.p.i === 0 && g2.rq.indexOf('@' + pid) >= 0, 'a wrong order counts a miss and brings it back later in the session (' + JSON.stringify(g2) + ')');

  // the cap counts today's answers
  const left = await page.evaluate(() => { const G = window.HSK1_GRAMMAR; const gres = {}; G.lessons.forEach(l => { gres[l.id] = 90; }); return window.shanlu.testApi.ancQueue(gres).length; });
  check(left === 4, 'one point answered today leaves room for 4 more (' + left + ')');
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' failed'); process.exit(1); }
  console.log('grammar anchor tests passed');
})().catch(e => { console.error(e); process.exit(1); });
