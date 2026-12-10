/* Browser test (4 Dec): Say it for real (S1, Play a Part) and Take a role (S2, Talk > Listening > Dialogues).
 * Your line shows as English only, hints give the pinyin and then the line, what you say is checked (window.SHANLU_SPK_FAKE stands in
 * for the recogniser), and the result moves the scene or dialogue on. On a phone (390x763) nothing needs scrolling.
 *   NODE_PATH=$(npm root -g) node tools/smoke-test-say-real.js */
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
  const S = () => page.evaluate(() => window.shanlu.state);
  const hear = (t) => page.evaluate((t) => { window.SHANLU_SPK_FAKE = t; }, t);
  const hearLine = (i) => page.evaluate((i) => { window.SHANLU_SPK_FAKE = (c) => (c.targets[i] || c.targets[0]).zh; }, i || 0);
  const box = () => page.locator('.spkx').innerText();
  const inView = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(), nav = document.querySelector('.tabbar, .bnav, nav.bottom, .bottomnav'); const card = e.closest('.chat, .role-chat'); const lim = Math.min(nav ? nav.getBoundingClientRect().top : innerHeight, card ? card.getBoundingClientRect().bottom : innerHeight); return r.top >= 0 && r.bottom <= lim + 1; }, sel);
  const rate = async () => { const r = page.locator('.sp-rates .btn.pri'); if (await r.count()) { await r.first().click(); await page.waitForTimeout(60); } };

  // ---- S1: Play a Part ----
  await page.evaluate(() => { const a = window.shanlu; window.__said = []; const say = a.say.bind(a); a.say = (t, k, ...r) => { window.__said.push(t); }; a.go('speak'); a.pickScenario(window.HSK1_SPEAK.scenarios.findIndex(s => s.id === 'cafe')); });
  await page.waitForTimeout(100);
  check(await page.locator('.spkx').count() === 0, 'while her line waits for Got it / Partly / Lost it, it is not your turn yet');
  await rate();
  const you0 = await page.evaluate(() => window.HSK1_SPEAK.scenarios.find(s => s.id === 'cafe').you[0]);
  let t = await box();
  check(t.includes(you0.en) && !t.includes(you0.zh) && !t.includes(you0.py) && await page.locator('button', { hasText: 'I said it' }).count() === 0, 'your line shows as English only (' + you0.en + '), with no "I said it"');
  check(await inView('.spk-mic') && await inView('.spk-hint'), 'Say it and the hint fit on a phone without scrolling');
  await page.locator('.spk-hint').click(); t = await box();
  check(t.includes(you0.py) && !t.includes(you0.zh) && /Show the line/.test(t), 'the first hint shows the pinyin');
  await page.locator('.spk-hint').click(); t = await box();
  check(t.includes(you0.zh) && await page.locator('.spk-hint').count() === 0, 'the second hint shows the line, and there are no more hints');
  await hear('我要买东西'); await page.locator('.spk-mic').click(); await page.waitForTimeout(60);
  t = await box();
  check(/Not quite/.test(t) && /I heard: 我要买东西/.test(t) && await page.locator('.spk-line .miss').count() > 0 && /Try again/.test(t), 'a wrong sentence is "Not quite": what was heard shows, and the missing part of the line is marked');
  check(await inView('.spk-next'), 'Next fits on the phone screen after an answer');
  await hearLine(0); await page.locator('.spk-mic').click(); await page.waitForTimeout(60);
  check(/^Right/.test(await page.locator('.spk-res').innerText()) && await page.locator('.spk-line .miss').count() === 0, 'saying it again right is Right, with nothing marked');
  await page.locator('.spk-next').click(); await page.waitForTimeout(80);
  check((await S()).sturn === 1 && /Said right \(with a hint\)/.test(await page.locator('.msgs').innerText()) && await page.locator('.mrow.me').isVisible(), 'Next moves the scene on, and your line shows in the chat (on a phone too) saying how it went');
  check((await page.evaluate(() => window.__said.slice(-1)[0])) === (await page.evaluate(() => window.HSK1_SPEAK.scenarios.find(s => s.id === 'cafe').ai[1].zh)), 'and Mingming\'s next line plays');
  // the rest: one right without a hint, one skipped, the others right
  const n = await page.evaluate(() => window.HSK1_SPEAK.scenarios.find(s => s.id === 'cafe').you.length);
  for (let k = 1; k < n; k++) {
    await rate();
    if (k === 2) { await page.locator('.spk-skip').click(); await page.waitForTimeout(60); continue; }
    await hearLine(0); await page.locator('.spk-mic').click(); await page.waitForTimeout(40); await page.locator('.spk-next').click(); await page.waitForTimeout(60);
  }
  await rate();
  for (let i = 0; i < 6 && await page.locator('.sp-q').count(); i++) { await page.evaluate(() => { const S = window.shanlu.state; window.shanlu.spQPick(S.sq.ord[S.sq.qi].indexOf(0)); }); await page.waitForTimeout(40); await page.locator('.sp-q .psg-ansb .btn.pri').click(); await page.waitForTimeout(40); }
  const st = await S(); const sum = await page.locator('.sp-sum').innerText();
  const rightN = n - 1, qn = (st.sq && st.sq.ans || []).length;
  const coins = 10 + qn * 2 + 2 + (rightN - 1) * 3;   // the first line had a hint (2), the skipped one pays nothing
  check(st.sdone && new RegExp(rightN + '/' + n + '\\s*said right').test(sum) && new RegExp('\\+' + coins + '\\s*coins').test(sum) && st.sgain === coins, 'the summary counts your lines said right, and they pay coins (' + st.sgain + ' = ' + coins + ')');
  check(/Say again/i.test(sum) && /Skipped/.test(sum), 'the skipped line is listed to say again');
  check(await inView('.chat .dock .btn.pri') && await page.locator('.chat .msgs').isHidden(), 'on a phone the summary shows on its own, with Practice again on screen (10 Dec: it was below the screen)');

  // a turn with a choice: say the second line, and Mingming answers that one
  await page.evaluate(() => { const a = window.shanlu; a.pickScenario(window.HSK1_SPEAK.scenarios.findIndex(s => s.id === 'fruit')); });
  await page.waitForTimeout(80); await rate(); await hearLine(0); await page.locator('.spk-mic').click(); await page.locator('.spk-next').click(); await page.waitForTimeout(60); await rate();
  t = await box();
  check(await page.locator('.spk-cue').count() === 2 && /your turn: say one of these/i.test(t) && !/我要/.test(t), 'a turn with a choice shows both lines, English only');
  await hearLine(1); await page.locator('.spk-mic').click(); await page.waitForTimeout(60);
  check(await page.locator('.spk-cue:not(.off)').count() === 1 && /我要十个/.test(await page.locator('.spk-res').innerText()), 'what you said picks the line: the second one is checked and shown');
  await page.locator('.spk-next').click(); await page.waitForTimeout(80); await rate();
  check(/十个苹果，二十块钱/.test(await page.locator('.msgs').innerText()), 'and Mingming answers the line you said');

  // the AI's second opinion: only when the plain check is not Right; pass makes it Right, close lifts a Not quite, fix keeps it, an error says so
  await page.evaluate(() => { const a = window.shanlu; window.__ai = []; window.SHANLU_SAYAI_FAKE = async (c, heard) => { window.__ai.push([c.prev, heard, c.targets.map(t => t.zh)]); const v = window.__aiv; if (v === 'err') throw new Error('test error'); return { verdict: v, line: 1, reason: v === 'pass' ? 'You used 要 instead of 想.' : window.__long ? "Used '开快一点' (drive faster) instead of '快一点' (faster) for the general request, changing the meaning to specifically about driving, which is not what the line asks." : 'Missing the drink.' }; };
    a.pickScenario(window.HSK1_SPEAK.scenarios.findIndex(s => s.id === 'cafe')); });
  await page.waitForTimeout(80); await rate();
  const her0 = await page.evaluate(() => window.HSK1_SPEAK.scenarios.find(s => s.id === 'cafe').ai[0].zh);
  await hearLine(0); await page.locator('.spk-mic').click(); await page.waitForTimeout(60);
  check(await page.evaluate(() => window.__ai.length) === 0, 'a word-for-word line is Right without asking the AI');
  await page.locator('.spk-mic').click(); await page.waitForTimeout(10);   // Try again, now said another way
  await page.evaluate(() => { window.__aiv = 'pass'; window.SHANLU_SPK_FAKE = '我要喝一杯茶'; });
  await page.locator('.spk-mic').click(); await page.waitForTimeout(80);
  let res = await page.locator('.spk-res').innerText();
  const ai0 = await page.evaluate(() => window.__ai[window.__ai.length - 1]);
  check(/Right! You said it a different way/.test(res) && /AI: You used 要/.test(res) && await page.locator('.spk-line .miss').count() === 0 && ai0 && ai0[0] === her0 && ai0[1] === '我要喝一杯茶', 'said another way: the AI is asked (with her line before yours) and its pass makes it Right, with its note');
  await page.evaluate(() => { window.__aiv = 'close'; window.SHANLU_SPK_FAKE = '我要'; }); await page.locator('.spk-mic').click(); await page.waitForTimeout(80);
  check(/^Close/.test(await page.locator('.spk-res').innerText()), 'the AI\'s close lifts a Not quite to Close');
  await page.evaluate(() => { window.__long = 1; }); await page.locator('.spk-mic').click(); await page.waitForTimeout(80);
  check(await inView('.spk-next') && await inView('.spk-mic') && await inView('.spk-res'), 'a Close with a long AI note still has Try again and Next on a phone screen (10 Dec: they were below it)');
  await page.evaluate(() => { window.__long = 0; });
  await page.evaluate(() => { window.__aiv = 'fix'; window.SHANLU_SPK_FAKE = '我不知道'; }); await page.locator('.spk-mic').click(); await page.waitForTimeout(80);
  res = await page.locator('.spk-res').innerText();
  check(/^Not quite/.test(res) && /AI: Missing the drink/.test(res), 'the AI\'s fix keeps Not quite and says why');
  await page.evaluate(() => { window.__aiv = 'err'; }); await page.locator('.spk-mic').click(); await page.waitForTimeout(80);
  check(/The AI could not check it \(test error\)/.test(await page.locator('.spk-res').innerText()), 'if the AI fails, it says so and keeps the word-for-word result');
  await page.evaluate(() => { delete window.SHANLU_SAYAI_FAKE; });
  await page.evaluate(() => { const a = window.shanlu; a.pickScenario(window.HSK1_SPEAK.scenarios.findIndex(s => s.id === 'fruit')); });
  await page.waitForTimeout(80); await rate(); await hearLine(0); await page.locator('.spk-mic').click(); await page.locator('.spk-next').click(); await page.waitForTimeout(60); await rate();
  await hearLine(1); await page.locator('.spk-mic').click(); await page.waitForTimeout(60); await page.locator('.spk-next').click(); await page.waitForTimeout(80); await rate();

  // a browser that cannot listen: the line shows and you go on yourself
  await page.evaluate(() => { delete window.SHANLU_SPK_FAKE; window.webkitSpeechRecognition = undefined; window.SpeechRecognition = undefined; });
  const relay = await page.evaluate(() => !!window.shanlu.state.aiOn);
  await page.locator('.spk-mic').click(); await page.waitForTimeout(60);
  if (!relay) check(/This browser cannot listen/.test(await box()) && await page.locator('.spk-next').count() === 1 && await page.locator('.spk-mic').count() === 0, 'with no recogniser at all, the line shows and Next goes on');

  // ---- S2: Take a role ----
  await page.evaluate(() => { const T = window.shanlu.testApi; T.prefSet('psg.p1-family', { b: 3, n: 1 }); window.__lines = []; const a = window.shanlu; a.speakLines = (lines, key) => { window.__lines.push(lines.map(l => l.text)); }; a.go('listen'); a.setState({ lmode: 'psg', role: null }); });
  await page.waitForSelector('.lpsg-row');
  await page.locator('.lpsg-mode button', { hasText: 'Take a role' }).click(); await page.waitForTimeout(60);
  check(/Not played yet/.test(await page.locator('.lpsg-row').first().innerText()), 'in Take a role, the dialogues list says which ones you have not played');
  await page.locator('.lpsg-row', { hasText: 'A family photo' }).click(); await page.waitForTimeout(60);
  const P = await page.evaluate(() => window.SHANLU_PASSAGES[1].find(p => p.id === 'p1-family').lines);
  const man = P.filter(l => l.s === '男').length;
  check(await page.locator('.role-who').count() === 2 && /Be the man/.test(await page.locator('.role-pick').innerText()) && await page.evaluate(() => getComputedStyle(document.querySelector('.labtiles')).display === 'none'), 'opening one asks who you are; the lab tiles step aside on a phone');
  await page.locator('.role-who', { hasText: 'Be the man' }).click(); await page.waitForTimeout(60);
  check(JSON.stringify(await page.evaluate(() => window.__lines[0])) === JSON.stringify([P[0].zh]) && /Who are you|say this in Chinese/i.test(await box()) && (await box()).includes(P[1].en) && !(await box()).includes(P[1].zh), 'as the man: her first line plays, then your line shows as English');
  check(await inView('.spk-mic'), 'Say it fits on the phone screen in Take a role');
  let said = 0;
  for (let k = 0; k < man; k++) {
    if (k === 0) await hear('我不知道'); else await hearLine(0);
    await page.locator('.spk-mic').click(); await page.waitForTimeout(40);
    if (k > 0) said++;
    await page.locator('.spk-next').click(); await page.waitForTimeout(60);
  }
  const R = (await S()).role;
  check(R.done && /You said 1 of 2 of your lines right/.test(await page.locator('.role-sum').innerText().catch(() => '')) || (R.done && new RegExp('You said ' + said + ' of ' + man).test(await page.locator('.role-sum').innerText())), 'at the end it counts your lines said right');
  check(/Say these again/.test(await page.locator('.role-sum').innerText()) && (await page.locator('.role-sum').innerText()).includes(P[1].zh), 'and lists the line to say again');
  const pref = await page.evaluate(() => window.shanlu.testApi.prefGet('role.p1-family'));
  check(pref && pref['男'] && pref['男'].b === said && pref['男'].n === man, 'your best per role is saved with you (' + JSON.stringify(pref) + ')');
  const g1 = R.gain;
  check(g1 === said * 3, 'right lines pay 3 coins each (' + g1 + ')');
  await page.locator('.role-sum .btn', { hasText: 'Again' }).click(); await page.waitForTimeout(60);
  for (let k = 0; k < man; k++) { await hearLine(0); await page.locator('.spk-mic').click(); await page.waitForTimeout(30); await page.locator('.spk-next').click(); await page.waitForTimeout(40); }
  const R2 = (await S()).role;
  check(R2.done && R2.gain === Math.floor(man * 3 / 2) && (await page.evaluate(() => window.shanlu.testApi.prefGet('role.p1-family')))['男'].b === man, 'the same role again the same day pays half, and the best goes up');
  await page.locator('.role-sum .btn', { hasText: 'Now be the woman' }).click(); await page.waitForTimeout(60);
  check((await S()).role.me === '女' && (await box()).includes(P[0].en), 'swapping roles: now the woman, starting with her first line');
  await page.locator('.role-back').click(); await page.waitForTimeout(60);
  check(await page.locator('.lpsg-row').count() > 0 && /man 2\/2/.test(await page.locator('.lpsg-row').first().innerText()), 'Back returns to the list in Take a role, with your best shown');

  check(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' check(s) failed'); process.exit(1); }
  console.log('say it for real tests passed');
})();
