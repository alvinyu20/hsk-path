/* Browser test (28 Dec): the Speak row on Today takes turns between a role-play with goals, a timed talk and a chat in a scene, all at the
 * person's level or the one below, never the same thing two days running, and never a Path stop (Alvin: "the same stuff over and over and very
 * basic"; it replayed the script done longest ago, a loop of HSK 1-2 scenes). window.SHANLU_AI_FAKE plays Mingming. Phone 390x763, HSK 3.
 *   node tools/smoke-test-speak-row.js */
const path = require('path');
const { chromium } = require('./pw');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    window.SHANLU_MUTE_SFX = true; window.__sys = []; window.__judge = [];
    try { if (!localStorage.getItem('shanlu-passed')) localStorage.setItem('shanlu-passed', JSON.stringify({ 1: 1, 2: 1 })); } catch (e) {}
    window.SHANLU_FIN_JUDGE = async () => window.__judge;
    window.SHANLU_AI_FAKE = async (hist, sys) => { window.__sys.push(sys); return JSON.stringify({ reply: { zh: '你好！你最近怎么样？', en: 'Hi! How have you been?' }, feedback: { level: 'ok', better: '', why: '', understood: null }, remember: [] }); };
  });
  await ctx.route(/wikimedia\.org/, r => r.abort());
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  const day0 = Date.parse('2026-12-29T18:00:00Z'); const setDay = (n) => page.clock.setFixedTime(new Date(day0 + n * 86400000));
  await setDay(0);
  await page.goto('http://127.0.0.1:' + server.address().port + '/?level=3'); await page.waitForSelector('.app'); await page.waitForTimeout(400);
  check(await page.evaluate(() => window.SHANLU_LEVEL) === 3, 'the page is at HSK 3');
  // the learner: a few words known, every HSK 1-3 script done long ago, the first two HSK 3 units walked
  await page.evaluate(() => { const a = window.shanlu; a.say = () => {}; a.sayAi = () => {}; const ws = JSON.parse(JSON.stringify(a.state.ws));
    const u = window.SHANLU_PATH[3].units.slice(0, 2); u.forEach(x => x.stops.forEach(st => (st.w || []).forEach(z => { if (ws[z]) { ws[z].see.s = 5; ws[z].see.t = Date.now(); } })));
    const sres = {}; ['hotel', 'doctor', 'weekend'].forEach((id, i) => { sres[id] = Date.now() - 86400000 * (20 - i); }); a.setState({ ws, sres, aiOn: true, spokeToday: false, pbase: 999, rcomplete: true, dcN: 0 }); });
  const home = async (patch) => { await page.evaluate(p => { window.shanlu.setState(p || {}); window.shanlu.go('home'); }, patch || {}); await page.waitForTimeout(150); };
  const pick = (n) => page.evaluate(k => { const p = window.shanlu.speakPick(window.shanlu.state, k); return { kind: p.kind, id: p.id, title: p.title, meta: p.meta }; }, n);
  const row = async () => (await page.locator('.task2', { hasText: /Speak/ }).first().innerText()).replace(/\s+/g, ' ');

  // ---- twelve days ahead ----
  const days = []; for (let i = 0; i < 12; i++) days.push(await pick(i));
  console.log(days.map((d, i) => i + ' ' + d.kind + ': ' + d.title).join('\n'));
  check(days.map(d => d.kind).join() === Array(4).fill('role,talk,chat').join(), 'the three kinds take turns, a role-play first');
  check(days.every((d, i) => !i || d.title !== days[i - 1].title), 'never the same thing two days running');
  check(new Set(days.filter(d => d.kind === 'chat').map(d => d.id)).size === 4, 'four chats, four different scenes');
  check(days.every(d => d.kind !== 'scene'), 'with an AI, no script is replayed');

  // ---- the role-play ----
  await home(); let r = await row();
  const f = await page.evaluate(id => window.SHANLU_FINALES[id], days[0].id);
  check(/^h3u/.test(days[0].id) && r.includes(days[0].title) && /three goals · HSK 3/.test(r), 'day 1 is the newest HSK 3 role-play not stamped yet: ' + r);
  const box = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, i: innerWidth })); check(box.w <= box.i + 1, 'the row fits the phone width');
  if (process.env.SHOT) await page.locator('.tasks2').screenshot({ path: path.join(process.env.SHOT, 'speak-row.png') });
  const done0 = await page.evaluate(() => JSON.stringify(window.shanlu.state.sres));
  await page.locator('.task2', { hasText: /Speak: / }).first().click(); await page.waitForFunction(() => window.__sys.length > 0 && !window.shanlu.state.aiBusy, null, { timeout: 8000 });
  check(await page.evaluate(id => window.shanlu.state.screen === 'speak' && window.shanlu.state.aiMis && window.shanlu.state.aiMis.fin === id, days[0].id) && (await page.evaluate(() => window.__sys[0])).includes(f.sit), 'tapping it opens that role-play');
  await page.evaluate(() => { window.__judge = [1, 2, 3].map(g => ({ goal: g, at: 1, line: 2, quote: '我要三斤' })); const a = window.shanlu; a.setState({ aiInput: '你好，我要三斤苹果，比两斤多一点。' }); a.aiSend(); });
  await page.waitForFunction(() => window.shanlu.state.aiMis && window.shanlu.state.aiMis.paid, null, { timeout: 8000 }).catch(() => {});
  check(await page.evaluate(() => !!window.shanlu.state.aiMis.paid && window.shanlu.state.spokeToday === true), 'three goals in one line win it and tick speaking for the day');
  await home(); r = await row();
  check(/Speaking: done/.test(r) && r.includes('Next time: ' + days[1].title), 'the row is ticked and names tomorrow\'s: ' + r);
  check((await pick(3)).id !== days[0].id, 'the next role-play is another one');

  // ---- the timed talk ----
  await setDay(1); await home({ spokeToday: false }); r = await row();
  check(r.includes(days[1].title) && /90, 60, then 45 seconds/.test(r), 'day 2 is a timed talk: ' + r);
  await page.locator('.task2', { hasText: /Speak: / }).first().click(); await page.waitForTimeout(300);
  check(await page.evaluate(id => window.shanlu.state.screen === 'sprint' && window.shanlu.state.spr.t === id, days[1].id), 'and it opens on that topic');
  const basic = await page.evaluate(() => { const a = window.shanlu; const out = {}; for (let i = 0; i < 60; i++) out[a.sprFresh().t] = 1; return Object.keys(out); });
  check(!['weekend', 'family', 'food', 'today', 'home', 'work'].some(t => basic.includes(t)), 'no HSK 1 topic at HSK 3');

  // ---- the chat ----
  await setDay(2); await home({ spokeToday: false, aiMis: null }); r = await row(); const c = await pick(0);
  check(c.kind === 'chat' && r.includes(c.title) && /4 lines or more/.test(r), 'day 3 is a chat in an HSK 3 scene: ' + r);
  const n0 = await page.evaluate(() => window.__sys.length);
  await page.locator('.task2', { hasText: /Speak: / }).first().click(); await page.waitForFunction(n => window.__sys.length > n && !window.shanlu.state.aiBusy, n0, { timeout: 9000 });
  check(await page.evaluate(() => { const s = window.shanlu.state; return s.screen === 'speak' && s.aiMode && s.aiScn >= 0 && !(s.aiMis && s.aiMis.fin); }) && (await page.evaluate(() => window.__sys[window.__sys.length - 1])).includes('Role-play setting: ' + c.title), 'tapping it starts the chat in that scene, not a role-play');
  for (let i = 0; i < 4; i++) { await page.evaluate(() => { const a = window.shanlu; a.setState({ aiInput: '我最近很忙。' }); a.aiSend(); }); await page.waitForFunction(() => !window.shanlu.state.aiBusy, null, { timeout: 6000 }); }
  check(await page.evaluate(() => window.shanlu.state.spokeToday === true), 'four lines tick speaking');
  check(await page.evaluate(() => JSON.stringify(window.shanlu.state.sres)) === done0, 'none of it marked a scene (a Path stop) as done');

  // ---- without an AI ----
  await page.evaluate(() => window.shanlu.setState({ aiOn: false }));
  const off = [await pick(0), await pick(1), await pick(2)];
  check(off.map(d => d.kind).sort().join().replace(/(talk|scene)(,\1)+/g, '$1') === 'scene,talk' || new Set(off.map(d => d.kind)).size === 2, 'without an AI it takes turns between a timed talk and a scene done before: ' + off.map(d => d.kind).join());
  check(off.every(d => d.kind !== 'role' && d.kind !== 'chat'), 'and never offers something that needs the AI');

  check(errors.length === 0, 'no page errors: ' + errors.slice(0, 3).join(' | '));
  await browser.close(); server.close(); console.log(failures ? failures + ' failure(s)' : 'speak row test passed'); process.exit(failures ? 1 : 0);
})();
