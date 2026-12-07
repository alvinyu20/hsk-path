/* Browser test (4 Dec): S3 missions in the AI chat and S4 Say the sentence in Review.
 * S3: a chat picks 2 grammar points you have passed and 4 words you have learned; the system prompt asks Mingming to steer towards them; a
 *     grammar point ticks only when a separate check quotes it from what you said (7 Dec; it was the chat reply's "used" AND the pattern); a word ticks when you said it; a reply said
 *     with the suggestion open does not count; coins and the grammar point's writing memory move. (window.SHANLU_AI_FAKE plays Mingming.)
 * S4: Strong words get Say the sentence cards (at most 5 a day): English only, hints, Say it in Check's spot, the first try is the grade,
 *     Try again is practice, Not now skips without a grade. (window.SHANLU_SPK_FAKE stands in for the recogniser.) Fits 390x763.
 *   NODE_PATH=$(npm root -g) node tools/smoke-test-say-more.js */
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
    window.SHANLU_MUTE_SFX = true;
    window.__sys = []; window.__used = []; window.__mj = []; window.__mjCalls = [];
    window.SHANLU_MIS_JUDGE = async (points, line) => { window.__mjCalls.push({ points, line }); return window.__mj; };
    window.SHANLU_AI_FAKE = async (hist, sys) => { window.__sys.push(sys); return JSON.stringify({ reply: { zh: '你好！你今天做什么？', en: 'Hi! What are you doing today?' }, feedback: window.__fb || { level: 'ok', better: '', why: '', understood: null }, remember: [], used: window.__used, suggest: { zh: '我在家。', en: 'I am at home.' } }); };
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/'); await page.waitForSelector('.app'); await page.waitForTimeout(300);
  const S = () => page.evaluate(() => window.shanlu.state);
  const inView = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(); const nav = document.querySelector('.tabbar, .bnav, nav.bottom'); const lim = nav ? nav.getBoundingClientRect().top : innerHeight; return r.top >= 0 && r.bottom <= lim + 1; }, sel);

  // ---- S3: missions ----
  await page.evaluate(() => { const a = window.shanlu; const ws = JSON.parse(JSON.stringify(a.state.ws)); const now = Date.now();
    Object.keys(ws).slice(0, 40).forEach(zh => { ['see', 'hear', 'prod'].forEach(k => { ws[zh][k] = { s: 3, t: now - 5 * 864e5, d: 5 }; }); });
    const gres = {}; (window.HSK1_GRAMMAR.lessons || []).forEach(l => { gres[l.id] = 90; });
    a.say = () => {}; a.sayAi = () => {};
    a.setState({ ws, gres, gpt: {}, aiOn: true, aiMode: true, aiScn: -1, aim: [] }); a.go('speak'); a.aiStart(-1); });
  await page.waitForFunction(() => window.__sys.length > 0 && !window.shanlu.state.aiBusy, null, { timeout: 8000 });
  let st = await S(); const mis = st.aiMis;
  check(mis && mis.g.length === 2 && mis.w.length === 4, 'a new chat picks a mission: 2 grammar points and 4 words (' + (mis ? mis.g.map(g => g.id).join(', ') + ' / ' + mis.w.map(w => w.zh).join(' ') : 'none') + ')');
  const bank = await page.evaluate(() => window.HSK1_WORDS.reduce((o, w) => { o[w.zh] = w.pos; return o; }, {}));
  check(mis.w.every(w => ['n', 'v', 'adj'].indexOf(bank[w.zh]) >= 0), 'the words are nouns, verbs or adjectives (no numbers or measure words)');
  const sys0 = await page.evaluate(() => window.__sys[0]);
  check(sys0.includes('Practice mission') && sys0.includes('G1 = the grammar point "' + mis.g[0].t + '"') && sys0.includes('W4 = the word ' + mis.w[3].zh) && !/"used"/.test(sys0) && sys0.includes('Still to use: G1, G2, W1, W2, W3, W4') && sys0.includes('Your target now: G1.'), 'the system prompt carries the mission and what is still to use (no "used" any more: a separate check decides grammar, 7 Dec)');
  check(await page.locator('.mis-chip').count() === 6 && /0 of 6/.test(await page.locator('.mis').innerText()), 'the mission strip shows 6 chips, 0 of 6 used');
  await page.locator('.mis-chip').first().click();
  check((await page.locator('.mis-d').innerText()).includes(mis.g[0].ex), 'tapping a grammar chip shows an example of it');
  const send = async (text, mj) => { await page.evaluate(([t, u]) => { window.__mj = u; window.shanlu.setState({ aiInput: t }); window.shanlu.aiSend(); }, [text, mj]); await page.waitForFunction(() => !window.shanlu.state.aiBusy, null, { timeout: 5000 }); await page.waitForTimeout(60); };
  const xp0 = (await S()).xp;
  await send('我不知道。', [{ point: 1, quote: mis.g[0].ex }]);
  check(!(await S()).aiMis.g[0].ok, 'the check saying G1 is not enough when its quote is not in what you said');
  await send('好的。', [{ point: 1, quote: '好的' }]);
  check(!(await S()).aiMis.g[0].ok, 'nor is a bare 好的, even quoted');
  await send(mis.g[0].ex, []);
  check(!(await S()).aiMis.g[0].ok, 'nor is the pattern without the check saying you used it right');
  const gw0 = ((await S()).gpt[mis.g[0].id] || {}).wok || 0;
  await send('我说' + mis.w[0].zh + '。' + mis.g[0].ex, [{ point: 1, quote: mis.g[0].ex }]);
  st = await S();
  check(st.aiMis.g[0].ok && st.aiMis.w[0].ok && /2 of 6/.test(await page.locator('.mis').innerText()), 'with both, the grammar point ticks; the word you said ticks too');
  check(((st.gpt[mis.g[0].id] || {}).wok || 0) === gw0 + 1, 'the grammar point counts as a right "write it" in its own memory');
  check(st.xp - xp0 === 2 * 4 + 5 + 2, 'coins: 2 for each message, 5 for the grammar point, 2 for the word (' + (st.xp - xp0) + ')');
  check(/Mission: you used/.test(await page.locator('.msgs').innerText()), 'your line says what it used');
  await page.evaluate(() => { window.__fb = { level: 'fix', better: '我想喝茶。', why: 'x', understood: true }; });
  await send('我' + mis.w[1].zh + '。', []);
  check(!(await S()).aiMis.w[1].ok, 'a word the AI\'s correction takes out does not tick');
  await page.evaluate(() => { window.__fb = null; const a = window.shanlu; const aim = a.state.aim.slice(); const l = Object.assign({}, aim[aim.length - 1]); l.sug = Object.assign({}, l.sug, { open: true }); aim[aim.length - 1] = l; a.setState({ aim }); });
  await send('我' + mis.w[1].zh + '。', []);
  check(!(await S()).aiMis.w[1].ok, 'a reply said with the suggested reply open does not count');
  const xp1 = (await S()).xp;
  const mj = await page.evaluate(() => window.__mjCalls[window.__mjCalls.length - 1]);
  check(mj && mj.points.length === 1 && mj.points[0].n === 2, 'once G1 is done, only G2 goes to the check');
  await send(mis.w.slice(1).map(w => w.zh).join('，') + '。' + mis.g[1].ex, [2]);
  st = await S();
  check(st.aiMis.g.concat(st.aiMis.w).every(x => x.ok) && st.xp - xp1 === 2 + 5 + 3 * 2 + 10, 'all six used: +10 more (' + (st.xp - xp1) + ')');
  await page.locator('.mis-off').click();
  check(await page.locator('.mis-chip').count() === 0 && await page.locator('.mis-offrow').count() === 1, 'Off hides the mission and says how to turn it back on');
  await page.evaluate(() => { window.shanlu.aiStart(-1); });
  await page.waitForFunction(() => !window.shanlu.state.aiBusy, null, { timeout: 8000 });
  check(!(await S()).aiMis && !(await page.evaluate(() => window.__sys[window.__sys.length - 1])).includes('Practice mission'), 'with missions off, a new chat has none');
  await page.evaluate(() => window.shanlu.aiMisOn()); await page.waitForTimeout(150);
  check(!!(await S()).aiMis, 'Turn on gives the chat a mission again');

  // ---- S4: Say the sentence ----
  await page.evaluate(() => { window.SHANLU_SPK_FAKE = (c) => c.targets[0].zh; const a = window.shanlu; const ws = JSON.parse(JSON.stringify(a.state.ws)); const now = Date.now();
    Object.keys(ws).slice(0, 8).forEach(zh => { ['see', 'hear', 'prod'].forEach(k => { ws[zh][k] = { s: 60, t: now - 864e5, d: 5 }; }); });
    window.shanlu.testApi.prefSet('ssay', {}); a.setState({ ws, rq: [] }); a.go('review'); a.reviewMore(); });
  await page.waitForTimeout(150);
  st = await S();
  const ss = st.rq.filter(x => x[0] === '%');
  check(ss.length === 5, 'Strong words bring Say the sentence cards, 5 a day at most (' + ss.join(' ') + ')');
  while ((await S()).rq.length && (await S()).rq[0][0] !== '%') await page.evaluate(() => window.shanlu.rAdvance());
  const w = (await S()).rq[0].slice(1);
  const ex = await page.evaluate((w) => { const W = window.HSK1_WORDS.find(x => x.zh === w); return [W.ex].concat(W.more || [])[0]; }, w);
  let card = await page.locator('.rev').innerText();
  check(card.includes(ex.en) && !card.includes(ex.zh) && /say this in chinese/i.test(card), 'the card shows the English of one of the word\'s examples, not the Chinese');
  check(await inView('.rev-go') && /Say it/.test(await page.locator('.rev-go').innerText()), 'Say it sits in Check\'s spot, on screen');
  await page.locator('.ss-hint .spk-hint').click();
  check((await page.locator('.ss-hint').innerText()).includes(ex.py), 'the first hint shows the pinyin');
  await page.evaluate(() => { window.SHANLU_SPK_FAKE = '我不知道'; });
  await page.locator('.rev-go').click(); await page.waitForTimeout(80);
  card = await page.locator('.fb').innerText();
  check(/Not quite/.test(card) && /I heard: 我不知道/.test(card) && card.includes(ex.zh) && await page.locator('.fb .spk-line .miss').count() > 0, 'a wrong try: Not quite, what was heard, and the line with what was missed marked');
  check(await inView('.fb-go'), 'Continue fits on the phone screen');
  let mem = await page.evaluate((w) => window.shanlu.testApi.prefGet('ssay')[w], w);
  check(mem && mem.n === 1 && mem.l === 1 && mem.d > Date.now() + 0.9 * 864e5, 'the first try is the grade: missed, back tomorrow');
  await page.evaluate(() => { window.SHANLU_SPK_FAKE = (c) => c.targets[0].zh; });
  await page.locator('.ss-again').click(); await page.waitForTimeout(80);
  mem = await page.evaluate((w) => window.shanlu.testApi.prefGet('ssay')[w], w);
  check(/Right/.test(await page.locator('.fb-t').innerText()) && mem.n === 1, 'Try again can be right, but it is practice: the grade stays');
  await page.locator('.fb-go').click(); await page.waitForTimeout(80);
  check((await S()).rq[0] !== '%' + w, 'Continue moves on');
  while ((await S()).rq.length && (await S()).rq[0][0] !== '%') await page.evaluate(() => window.shanlu.rAdvance());
  const w2 = (await S()).rq[0].slice(1); const xp2 = (await S()).xp;
  await page.locator('.rev-go').click(); await page.waitForTimeout(80); await page.locator('.fb-go').click(); await page.waitForTimeout(80);
  mem = await page.evaluate((w) => window.shanlu.testApi.prefGet('ssay')[w], w2);
  check(mem.n === 1 && mem.i === 4 && (await S()).xp - xp2 === 5, 'right on the first try without a hint: good, back in 4 days, 5 coins');
  while ((await S()).rq.length && (await S()).rq[0][0] !== '%') await page.evaluate(() => window.shanlu.rAdvance());
  const w4 = (await S()).rq[0].slice(1);
  await page.evaluate(() => { window.SHANLU_SPK_FAKE = '换个说法'; window.SHANLU_SAYAI_FAKE = async (c, heard) => { window.__need = c.need; return { verdict: 'pass', line: 1, reason: 'Fine, just worded differently.' }; }; });
  await page.locator('.rev-go').click(); await page.waitForTimeout(100);
  mem = await page.evaluate((w) => window.shanlu.testApi.prefGet('ssay')[w], w4);
  check(/said a different way/.test(await page.locator('.fb-t').innerText()) && /AI: Fine/.test(await page.locator('.fb').innerText()) && mem.i === 4 && (await page.evaluate(() => window.__need)) === w4, 'said another way: the AI (told the word it must use) can pass it, and it counts as right');
  await page.evaluate(() => { delete window.SHANLU_SAYAI_FAKE; window.SHANLU_SPK_FAKE = (c) => c.targets[0].zh; });
  await page.locator('.fb-go').click(); await page.waitForTimeout(80);
  while ((await S()).rq.length && (await S()).rq[0][0] !== '%') await page.evaluate(() => window.shanlu.rAdvance());
  const w3 = (await S()).rq[0];
  await page.locator('.ss-skip').click(); await page.waitForTimeout(80);
  check((await S()).rq.indexOf(w3) < 0 && !(await page.evaluate((w) => window.shanlu.testApi.prefGet('ssay')[w], w3.slice(1))), 'Not now skips it without a grade');

  check(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' check(s) failed'); process.exit(1); }
  console.log('chat missions and say the sentence tests passed');
})();
