/* Browser test (6 Dec): P1 chapter finales and the can-do book.
 * Every open Path unit ends in a finale card; it opens the AI chat with the unit's situation and three goals (system prompt F1-F3 and what is still to do);
 * goals tick only when the AI lists them (not with the suggested reply open); all three stamp the unit (pref cando, 30 coins, the Stamped!
 * card), again pays 5; Finish shows what is missing; the can-do book (Learn > Can do) shows the stamps by level, with a sheet per stamp.
 * (window.SHANLU_AI_FAKE plays Mingming.) Phone 390x763.
 *   NODE_PATH=$(npm root -g) node tools/smoke-test-finale.js */
const path = require('path');
const { chromium } = require('playwright');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    window.SHANLU_MUTE_SFX = true;
    window.__sys = []; window.__hist = []; window.__used = []; window.__judge = []; window.__jlines = [];
    window.SHANLU_FIN_JUDGE = async (goals, lines) => { window.__jlines.push(lines); return window.__judge; };
    window.SHANLU_AI_FAKE = async (hist, sys) => { window.__sys.push(sys); window.__hist.push(hist); return JSON.stringify({ reply: { zh: '你好！你叫什么名字？', en: 'Hi! What is your name?' }, feedback: { level: 'ok', better: '', why: '', understood: null }, remember: [], used: window.__used, suggest: { zh: '我叫小明。', en: 'My name is Xiaoming.' } }); };
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  await page.goto(url); await page.waitForSelector('.app'); await page.waitForTimeout(300);
  const S = () => page.evaluate(() => window.shanlu.state);
  const F = await page.evaluate(() => window.SHANLU_FINALES);
  check(F && Object.keys(F).length >= 100 && F.h1u1 && F.h1u1.goals.length === 3, 'data/finales.js has a finale for every unit (' + (F ? Object.keys(F).length : 0) + ')');

  // ---- the Path: a finale card at the end of the open unit ----
  await page.evaluate(() => { window.shanlu.say = () => {}; window.shanlu.sayAi = () => {}; window.shanlu.setState({ aiOn: true, pu: { h1u1: true } }); window.shanlu.go('path'); });
  await page.waitForSelector('.pth-fin');
  const card = page.locator('.pth-unit').first().locator('.pth-fin');
  check(await card.count() === 1 && (await card.innerText()).includes(F.h1u1.can) && /Chapter finale/i.test(await card.innerText()), 'unit 1 ends in its finale card: "' + F.h1u1.can + '"');
  check(!(await card.getAttribute('class')).includes('got'), 'not stamped yet');
  await page.screenshot({ path: '/tmp/finale-path.png' });

  // ---- the finale chat ----
  await card.locator('.pth-fin-go').click();
  await page.waitForFunction(() => window.__sys.length > 0 && !window.shanlu.state.aiBusy, null, { timeout: 8000 });
  let st = await S();
  check(st.screen === 'speak' && st.aiMis && st.aiMis.fin === 'h1u1' && st.aiMis.f.length === 3, 'it opens the AI chat with the finale\'s three goals');
  const sys = await page.evaluate(() => window.__sys[0]);
  check(sys.includes('chapter finale') && sys.includes(F.h1u1.sit) && sys.includes('F1 = ' + F.h1u1.goals[0]) && sys.includes('F3 = ' + F.h1u1.goals[2]) && /Still to do: F1, F2, F3/.test(sys) && !/"used"/.test(sys), 'the system prompt carries the situation, F1-F3 and what is still to do (no "used" any more)');
  check(!sys.includes('Practice mission'), 'no word/grammar mission at the same time');
  check(await page.locator('.fnl-bar').count() === 1 && await page.locator('.mis-chip').count() === 0 && /0 of 3/i.test(await page.locator('.fnl-bar').innerText()), 'the goals strip shows 0 of 3 (no mission chips)');
  // the phone layout (7 Dec, Alvin: "very crammed"): the app's bars, the situation bar and the picture go; the goals strip is the header
  const lay = await page.evaluate(() => { const v = (q) => { const e = document.querySelector(q); return !!e && e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none'; };
    return { focus: document.querySelector('.app').classList.contains('focus'), side: v('.side'), navs: v('.navs'), subrow: v('.subrow'), sit: v('.chat .sit-bar'), stage: v('.chat .stage'), head: v('.chat .chat-h'), back: v('.fin-back'), msgs: document.querySelector('.chat .msgs').getBoundingClientRect().height }; });
  check(lay.focus && !lay.side && !lay.navs && !lay.subrow && !lay.sit && !lay.stage && !lay.head && lay.back && lay.msgs > 350, 'a finale on a phone: no app bars, no situation bar or picture, a back button, room for the chat (' + JSON.stringify(lay) + ')');
  check((await page.locator('.fnl-bar').innerText()).includes(F.h1u1.can), 'the goals strip names the finale');
  const send = async (text, used, cmp) => {
    await page.evaluate(([t, u, c]) => { window.__judge = u; const a = window.shanlu; if (c) { const aim = a.state.aim.slice(); const l = aim[aim.length - 1]; aim[aim.length - 1] = Object.assign({}, l, { sug: { zh: t, en: '', py: a.state.aim.length ? (l.sug && l.sug.py) || '' : '', open: true } }); a.setState({ aim }); } a.setState({ aiInput: t }); a.aiSend(); }, [text, used, cmp]);
    await page.waitForFunction(() => !window.shanlu.state.aiBusy, null, { timeout: 5000 }); await page.waitForTimeout(80);
  };
  const xp0 = (await S()).xp;
  // the goal check must point at a learner line and quote words that are really in it
  await send('你好！', [{ goal: 1, line: 1, quote: '你好' }]);
  check(!(await S()).aiMis.f[0].ok, 'no goal for Mingming\'s line (line 1 is hers)');
  await page.evaluate(() => { window.__judge = [{ goal: 1, line: 2, quote: '大家好' }]; window.shanlu.finJudge(window.shanlu.state.aim); });
  await page.waitForTimeout(100);
  check(!(await S()).aiMis.f[0].ok, 'no goal when the quote is not in the learner\'s line');
  await page.evaluate(() => { window.__judge = [{ goal: 1, line: 2, quote: '你好！' }]; window.shanlu.finJudge(window.shanlu.state.aim); });
  await page.waitForTimeout(100);
  st = await S();
  check(st.aiMis.f[0].ok && !st.aiMis.f[1].ok && /1 of 3/i.test(await page.locator('.fnl-bar').innerText()), 'F1 ticks with the learner\'s line and a real quote');
  await send('好的。', []);
  check(/Already done: F1\. Still to do: F2, F3/.test(await page.evaluate(() => window.__sys[window.__sys.length - 1])), 'Mingming is told what is done and steers to the rest');
  check(/Finale goal done: /.test(await page.locator('.msgs').innerText()), 'your line says which goal it did');
  await send('我叫小明。', [2], true);
  check(!(await S()).aiMis.f[1].ok, 'a line that copies the suggested reply does not count');
  await page.locator('.fin-end').click();
  check(await page.locator('.fin-sheet').count() === 1 && /1 of 3 goals done/.test(await page.locator('.fin-sheet').innerText()) && await page.locator('.fin-list li.miss').count() === 2, 'Finish shows 1 of 3 done and the two still missing');
  await page.screenshot({ path: '/tmp/finale-end.png' });
  await page.locator('.fin-sheet .btn.pri').click();
  check(await page.locator('.fin-sheet').count() === 0, 'Keep chatting closes it');
  await send('我叫安文。', [2]);
  await page.waitForTimeout(100);
  st = await S();
  const jl = await page.evaluate(() => window.__jlines[window.__jlines.length - 1]);
  check(st.aiMis.f[1].ok && !st.aiMis.f[2].ok, 'the goal check ticks F2');
  check(jl && jl[jl.length - 1].me && jl[jl.length - 1].zh === '我叫安文。' && jl.some(l => !l.me) && jl.some(l => l.me && l.hint && l.zh === '我叫小明。'), 'the goal check gets the chat, with the line copied from the suggestion marked as a hint');
  check(/Finale goal done: Say who you are/.test(await page.locator('.msgs').innerText()), 'and marks the line');
  await send('谢谢，再见！', [3]);
  st = await S();
  const got = await page.evaluate(() => (window.shanlu.testApi && window.shanlu.testApi.prefGet ? window.shanlu.testApi.prefGet('cando', {}) : JSON.parse(localStorage.getItem('shanlu-person') || '{}').prefs.cando.v));
  check(st.aiMis.paid && got && got.h1u1 && got.h1u1.n === 1, 'all three goals stamp the unit (pref cando)');
  check(st.xp - xp0 === 5 * 2 + 30 || st.xp - xp0 === 30, 'first stamp pays 30 coins (' + (st.xp - xp0) + ' in all, messages included)');
  await page.waitForSelector('.fin-won');
  const won = await page.locator('.fin-won').innerText();
  check(/Stamped!/i.test(won) && won.includes(F.h1u1.can), 'the Stamped! card shows the can-do');
  check(await page.locator('.fin-won .cd-st.got').count() === 1 && /HSK 1 · UNIT 1/.test(await page.locator('.fin-won .cd-st').textContent()), 'with the inked stamp: HSK 1 · UNIT 1 and the day');
  await page.waitForTimeout(900);
  await page.screenshot({ path: '/tmp/finale-won.png' });

  // ---- the can-do book ----
  await page.locator('.fin-won .btn.pri').click();
  await page.waitForSelector('.cd-grid');
  st = await S();
  check(st.screen === 'cando' && (await page.locator('.cd-count').innerText()).replace(/\s/g, '').startsWith('1/'), 'See my can-do book opens it: 1 of all stamped');
  check((await page.locator('.subnav button, .navsub .subl').allInnerTexts()).some(t => /Can do/.test(t)), 'Can do is a page of the Learn tab');
  const cells = page.locator('.cd-cell');
  check(await cells.count() === (await page.evaluate(() => window.SHANLU_PATH[1].units.length)) && await page.locator('.cd-cell.got').count() === 1, 'the HSK 1 page lists every unit, one stamped');
  check(await page.locator('.cd-cell.got .cd-st').first().evaluate(e => getComputedStyle(e.querySelector('.cd-o')).strokeDasharray) === 'none', 'the earned stamp is inked; the others are dashed outlines');
  await page.screenshot({ path: '/tmp/finale-book.png' });
  await cells.nth(1).click();
  const sh = await page.locator('.cd-sheet').innerText();
  check(sh.includes(F.h1u2.can) && sh.includes(F.h1u2.sit) && sh.includes(F.h1u2.goals[1]) && /Not stamped yet/.test(sh), 'a stamp opens its sheet: situation, goals, not stamped yet');
  await page.screenshot({ path: '/tmp/finale-sheet.png' });
  await page.locator('.cd-sheet .btn').last().click();
  await page.locator('.cd-tab').nth(1).click();
  check(/HSK 2/.test(await page.locator('.cd-page-h').innerText()), 'the level tabs switch the page');

  // ---- again: 5 coins, "Stamped again"; back on the Path the card shows the stamp ----
  await page.evaluate(() => window.shanlu.finOpen('h1u1'));
  await page.waitForFunction(() => !window.shanlu.state.aiBusy, null, { timeout: 5000 });
  const xp1 = (await S()).xp;
  await send('你好，我叫安文，谢谢！', [1, 2, 3]);
  const won2 = await page.locator('.fin-won').innerText();
  check(/Stamped again/i.test(won2) && /\+5 coins/.test(won2) && (await S()).xp - xp1 === 7, 'playing it again: Stamped again, +5 (' + ((await S()).xp - xp1) + ' with the message)');
  await page.locator('.fin-won .btn').nth(1).click();
  await page.waitForSelector('.pth-fin');
  check((await page.locator('.pth-unit').first().locator('.pth-fin').getAttribute('class')).includes('got') && /stamped/i.test(await page.locator('.pth-unit').first().locator('.pth-fin').innerText()), 'back on the Path the unit\'s card shows the stamp');
  check(!(await S()).aiMis, 'leaving the finale ends it');

  // ---- the warm-up: a one-minute sprint on the finale's situation, then straight into the finale ----
  const runs0 = await page.evaluate(() => ((window.shanlu.testApi.prefGet('sprint', {}) || {}).runs || []).length);
  check(await page.locator('.pth-unit').first().locator('.pth-fin-warm').count() === 0 && await page.locator('.pth-unit').first().locator('.pth-fin-go.linkbtn').count() === 1, 'a stamped card has only a quiet Play again link');
  check(await page.locator('.pth-unit').first().locator('.pth-fin.got .pth-fin-k').evaluate(e => getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)'), 'and a filled Stamped tag');
  await page.evaluate(() => { window.shanlu.setState({ pu: { h1u1: true, h1u2: true } }); });
  await page.waitForTimeout(150);
  const notYet = page.locator('.pth-fin:not(.got)').first();
  check(await notYet.locator('.pth-fin-go.btn').count() === 1 && (await notYet.innerText()).includes(F.h1u2.can), 'a card not stamped yet has the Play the finale button and Warm up first');
  await notYet.locator('.pth-fin-warm').click();
  await page.waitForSelector('.spr.warm');
  check((await S()).screen === 'sprint' && /Finale warm-up · 60 seconds/i.test(await page.locator('.spr .kick').innerText()), 'Warm up first opens a 60-second sprint');
  check((await page.locator('.spr-topic').innerText()) === F.h1u2.can && (await page.locator('.spr-sit').innerText()) === F.h1u2.sit && (await page.locator('.spr-ideas li').allInnerTexts()).join('|') === F.h1u2.goals.join('|'), 'on the finale\'s can-do, situation and goals');
  check(await page.locator('.spr .btn.sm').count() === 0, 'no Another topic in a warm-up');
  await page.evaluate(() => { window.SHANLU_SPRINT_FAKE = '你好，我叫安文。我是学生。谢谢，再见。'; window.SHANLU_SPRINT_SECS = 60; });
  const xpW = (await S()).xp;
  await page.locator('.spr-go').click(); await page.evaluate(() => window.shanlu.sprDone()); await page.waitForTimeout(150);
  check(/Finale warm-up · done/i.test(await page.locator('.spr .kick').innerText()) && await page.locator('.spr-fin-go').count() === 1 && (await S()).xp - xpW === 5, 'one round and it is done: +5, Play the finale');
  check(await page.evaluate(() => ((window.shanlu.testApi.prefGet('sprint', {}) || {}).runs || []).length) === runs0 && await page.locator('.spr-hist').count() === 0, 'a warm-up is not added to the sprint history');
  await page.screenshot({ path: '/tmp/finale-warm.png' });
  await page.locator('.spr-fin-go').click();
  await page.waitForFunction(() => !window.shanlu.state.aiBusy, null, { timeout: 5000 });
  st = await S();
  check(st.screen === 'speak' && st.aiMis && st.aiMis.fin === 'h1u2' && !(st.spr && st.spr.fin), 'Play the finale goes straight into it: ' + st.screen + ' ' + JSON.stringify(st.aiMis && st.aiMis.fin) + ' ' + JSON.stringify(st.spr && st.spr.fin));
  await page.evaluate(() => { window.shanlu.setState({ aiMis: null }); window.shanlu.go('sprint'); });
  check(await page.locator('.spr.warm').count() === 0 && /round 1 of 3/i.test(await page.locator('.spr .kick').innerText()), 'Talk > Sprint is a normal sprint again');

  // ---- sync keeps the first stamp's day and the larger count ----
  const merged = await page.evaluate(() => { const m = window.ShanluSync && window.ShanluSync.mergePerson; if (!m) return null;
    const a = { prefs: { cando: { v: { h1u1: { t: 100, d: 'a', n: 1, l: 100 } }, at: 1 } } }, b = { prefs: { cando: { v: { h1u1: { t: 50, d: 'b', n: 3, l: 60 }, h1u2: { t: 70, d: 'c', n: 1, l: 70 } }, at: 2 } } };
    return m(a, b).prefs.cando.v; });
  check(!merged || (merged.h1u1.t === 50 && merged.h1u1.n === 3 && merged.h1u1.l === 100 && merged.h1u2), 'sync merges stamps per unit' + (merged ? '' : ' (merge not exposed, skipped)'));

  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); server.close();
  console.log(failures ? failures + ' FAILED' : 'all passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
