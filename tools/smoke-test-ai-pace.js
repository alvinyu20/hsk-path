/* Browser test (7 Dec): the AI chat's pace.
 *  - Mingming's reply no longer carries a suggested reply (fewer words to write = a quicker answer); "Suggest a reply" makes one only when
 *    asked (window.SHANLU_SUG_FAKE stands in for that call), and its box opens with the pinyin.
 *  - "Mic waits": 3 s by default, then "until you tap", then 1.5 s; with "until you tap" a pause never stops the microphone.
 *  - the "Last turn" line says how long the reply took.
 * Phone 390x763.   NODE_PATH=$(npm root -g) node tools/smoke-test-ai-pace.js */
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
    window.__sys = []; window.__sugN = 0;
    window.SHANLU_AI_FAKE = async (hist, sys) => { window.__sys.push(sys); await new Promise(r => setTimeout(r, 300)); return JSON.stringify({ reply: { zh: '你好！你喜欢喝茶吗？', en: 'Hi! Do you like tea?' }, feedback: { level: 'ok', better: '', why: '', understood: null }, remember: [] }); };
    window.SHANLU_SUG_FAKE = async (aim) => { window.__sugN++; window.__sugAim = aim; return { zh: '我喜欢喝茶。', en: 'I like tea.' }; };
    // a stand-in for the browser's speech recogniser: it hears one line, then nothing (a pause), and notes when it is told to stop
    window.__stops = [];
    window.webkitSpeechRecognition = class {
      start() { window.__rec = this; this.t0 = Date.now(); setTimeout(() => this.onresult && this.onresult({ results: [Object.assign([{ transcript: '我喜欢' }], { isFinal: true })] }), 100); }
      stop() { window.__stops.push(Date.now() - this.t0); setTimeout(() => this.onend && this.onend(), 10); }
      abort() { this.stop(); }
    };
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/'); await page.waitForSelector('.app'); await page.waitForTimeout(300);
  await page.evaluate(() => { const a = window.shanlu; a.say = () => {}; a.sayAi = () => {}; a.setState({ aiOn: true, aiMode: true, aiScn: -1, aim: [], aiMis: null }); a.go('speak'); a.aiAsk([{ role: 'user', content: '(start)' }], -1, []); });
  await page.waitForFunction(() => window.shanlu.state.aim.length === 1 && !window.shanlu.state.aiBusy, null, { timeout: 8000 });

  const sys = await page.evaluate(() => window.__sys[0]);
  check(!/suggest/i.test(sys), 'the chat prompt no longer asks for a suggested reply');
  await page.evaluate(() => { const a = window.shanlu; a.aiAsk([{ role: 'user', content: '(again)' }], -1, a.state.aim); });
  await page.waitForFunction(() => window.shanlu.state.aim.length === 2 && !window.shanlu.state.aiBusy, null, { timeout: 8000 });
  check(await page.locator('.ai-time').isVisible() && /Average of 2 turns: reply 0(\.\d)? s · total 0(\.\d)? s \(last 0(\.\d)? s\)/.test(await page.locator('.ai-time').innerText()), 'the timing line shows on the phone with the average over the turns (' + await page.locator('.ai-time').innerText() + ')');

  await page.locator('.ai-time-x').click();
  check(await page.locator('.ai-time').count() === 0 && await page.evaluate(() => localStorage.getItem('shanlu-aitimes')) === '[]', 'Reset clears it');
  await page.evaluate(() => { const a = window.shanlu; a.setState({ aim: a.state.aim.slice(0, 1) }); });
  // ---- a suggestion only when asked ----
  check(await page.locator('.sugbox:not(.open) .btn').count() === 1 && await page.evaluate(() => window.__sugN) === 0, 'Suggest a reply shows, and nothing has been asked for yet');
  await page.locator('.sugbox:not(.open) .btn').click();
  await page.waitForSelector('.sugbox.open');
  const box = await page.locator('.sugbox.open').innerText();
  check(box.includes('我喜欢喝茶。') && /wǒ xǐhuan hē chá/i.test(box.replace(/\s+/g, ' ')) && box.includes('I like tea.'), 'tapping it makes one, with pinyin and English');
  check(await page.evaluate(() => window.__sugN === 1 && window.__sugAim.length === 1 && window.__sugAim[0].zh === '你好！你喜欢喝茶吗？'), 'from the chat so far');
  await page.screenshot({ path: '/tmp/ai-pace.png' });

  // ---- how long the microphone waits through a pause ----
  const label = () => page.locator('.ai-pause').innerText();
  check(/Mic waits: 3 s/.test(await label()), 'Mic waits: 3 s by default');
  await page.evaluate(() => window.shanlu.setState({ aiVoiceOnly: false }));
  await page.evaluate(() => { window.__stops = []; window.shanlu.aiMic(); });
  await page.waitForTimeout(2200);
  check((await page.evaluate(() => window.__stops.length)) === 0, 'with 3 s it is still listening 2 s into a pause');
  await page.waitForTimeout(1300);
  const st3 = await page.evaluate(() => window.__stops.slice());
  check(st3.length === 1 && st3[0] >= 3000 && st3[0] < 3600, 'and stops by itself after about 3 s (' + st3 + ' ms)');
  await page.locator('.ai-pause').click();
  check(/Mic waits: until you tap/.test(await label()), 'tap it: until you tap');
  await page.waitForTimeout(300);
  await page.evaluate(() => { window.__stops = []; window.shanlu.aiMic(); });
  await page.waitForTimeout(500);
  check(/tap when done/i.test(await page.locator('.ai-tools .btn').first().innerText()), 'the button says Listening… tap when done');
  await page.waitForTimeout(4500);
  check((await page.evaluate(() => window.__stops.length)) === 0, 'a 5 s pause does not stop it');
  await page.locator('.ai-tools .btn').first().click();
  await page.waitForTimeout(200);
  check((await page.evaluate(() => window.__stops.length)) === 1 && !(await page.evaluate(() => window.shanlu.state.aiListen)), 'tapping the button stops it');
  await page.locator('.ai-pause').click();
  check(/Mic waits: 1\.5 s/.test(await label()), 'then 1.5 s');
  await page.locator('.ai-pause').click();
  check(/Mic waits: 3 s/.test(await label()), 'and back to 3 s');

  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); server.close();
  console.log(failures ? failures + ' FAILED' : 'all passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
