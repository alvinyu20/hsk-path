/* Start over while recording (21 Dec): the take in progress is thrown away (nothing is sent to the recogniser or judged) and a new one starts
 * at once. Write it and the AI chat (Qwen recogniser), a speaking scene, shadowing and the tone practice, with Chromium's fake microphone
 * (a steady beep, so no take stops by itself during the test).   NODE_PATH="$(npm root -g)" node tools/smoke-test-mic-redo.js */
const path = require('path');
const { chromium } = require('./pw');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (c, m) => { if (!c) { failures++; console.log('FAIL', m); } else console.log('ok  ', m); };
(async () => {
  await new Promise((r) => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 } });
  await ctx.addInitScript(() => { window.SHANLU_AUTO_SHARE = 0; localStorage.setItem('shanlu-ai', JSON.stringify({ provider:'alibaba', ali:{ key:'test-key' }, asr:'alibaba' })); });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  let asr = 0;   // requests to the recogniser
  await page.route('**/chat/completions', (route) => {
    const b = JSON.parse(route.request().postData() || '{}'); const isAsr = /asr/.test(b.model || '');
    if (isAsr) asr++;
    route.fulfill({ status:200, contentType:'application/json', body:JSON.stringify({ choices:[{ message:{ content:isAsr ? '我喝茶' : '{"verdict":"pass","better":"","reason":""}' } }] }) });
  });
  await page.goto(url); await page.waitForSelector('.app'); await page.waitForTimeout(500);
  const S = () => page.evaluate(() => window.shanlu.state);

  // 1. Write it (Qwen recogniser): Start over shows only while recording, sends nothing, and records again
  await page.evaluate(() => {
    const a = window.shanlu; const q = { type:'write', kicker:'Write it', prompt:'Write this in Chinese', big:'I drink tea.', gtitle:'Subject + verb + object', model:'我喝茶。', need:'', pt:'g1-svo', gdim:'w', reveal:'我喝茶。', explain:'' };
    a.quizQs = [q]; a.setState({ screen:'quiz', qmode:'greview', qi:0, qres:[], qchecked:false, qbusy:false, qerr:'', qtyped:'', qcorrect:false, qself:false, qdone:false });
  });
  await page.waitForTimeout(300);
  check((await S()).asrMode === 'alibaba', 'the Qwen recogniser is on');
  check(!(await page.$('.wr-tools .mic-redo')), 'Write it: no Start over before recording');
  await page.click('.wr-mic'); await page.waitForFunction(() => window.shanlu.state.wrListen, null, { timeout:5000 });
  await page.waitForSelector('.wr-tools .mic-redo', { timeout:3000 });
  check(true, 'Write it: Start over shows while recording');
  const stop1 = await page.evaluate(() => window.shanlu.recStop);
  await page.click('.wr-tools .mic-redo'); await page.waitForTimeout(600);
  let st = await S();
  check(st.wrListen && asr === 0 && !st.qtyped, 'Write it: Start over sends nothing and is recording again (' + JSON.stringify({ listen:st.wrListen, asr, typed:st.qtyped }) + ')');
  check(await page.evaluate(() => !!window.shanlu.recStop), '... with a new recorder running');
  await page.waitForTimeout(400);
  await page.click('.wr-mic'); await page.waitForFunction(() => !window.shanlu.state.wrListen && !window.shanlu.state.asrBusy, null, { timeout:5000 });
  st = await S();
  check(asr === 1 && st.qtyped === '我喝茶', 'Write it: the new take is sent once when stopped by hand (' + asr + ', ' + st.qtyped + ')');
  check(!(await page.$('.wr-tools .mic-redo')), 'Write it: Start over is gone after stopping');

  // 2. AI chat (same recorder): Start over, then the next take is the one sent
  asr = 0;
  await page.evaluate(() => { const a = window.shanlu; a.aiAutoSend = () => {}; a.setState({ screen:'speak', aiMode:true, aiInput:'', aiListen:false, asrBusy:false }); });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.shanlu.aiMic()); await page.waitForFunction(() => window.shanlu.state.aiListen, null, { timeout:5000 });
  await page.waitForTimeout(300);
  const chatBtn = await page.$('.ai-tools .mic-redo');
  check(!!chatBtn, 'AI chat: Start over shows while listening');
  await page.evaluate(() => window.shanlu.aiRedo()); await page.waitForTimeout(500);
  check((await S()).aiListen && asr === 0, 'AI chat: Start over sends nothing and listens again');
  await page.evaluate(() => window.shanlu.aiMic()); await page.waitForFunction(() => !window.shanlu.state.aiListen && !window.shanlu.state.asrBusy, null, { timeout:5000 });
  check(asr === 1 && (await S()).aiInput === '我喝茶', 'AI chat: the new take is the one sent');
  await page.evaluate(() => window.shanlu.setState({ aiMode:false, aiInput:'' }));

  // 3. a speaking scene (Say it for real): the take is not judged, a new one runs
  asr = 0;
  await page.evaluate(() => { const a = window.shanlu; a.go('speak'); a.pickScenario(window.HSK1_SPEAK.scenarios.findIndex(s => s.id === 'cafe')); });
  await page.waitForTimeout(200);
  { const r = page.locator('.sp-rates .btn.pri'); if (await r.count()) { await r.first().click(); await page.waitForTimeout(100); } }   // her line first (Got it), then it is your turn
  await page.waitForSelector('.spk-mic', { timeout:5000 });
  await page.click('.spk-mic'); await page.waitForFunction(() => window.shanlu.state.spk && window.shanlu.state.spk.st === 'rec', null, { timeout:5000 });
  await page.waitForSelector('.mic-redo', { timeout:3000 });
  const inView = await page.evaluate(() => { const r = document.querySelector('.mic-redo').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  check(inView, 'speaking: Start over is on screen at 390x763');
  await page.click('.mic-redo'); await page.waitForTimeout(600);
  st = await S();
  check(st.spk.st === 'rec' && asr === 0 && !st.spk.heard, 'speaking: Start over judges nothing and records again (' + st.spk.st + ', asr ' + asr + ')');
  await page.click('.spk-mic'); await page.waitForFunction(() => window.shanlu.state.spk.st !== 'rec' && window.shanlu.state.spk.st !== 'busy', null, { timeout:5000 });
  check(asr === 1, 'speaking: the new take is the one checked');

  // 3b. Say the sentence in Review (22 Dec): Start over beside the Check button while it records, on screen at 390x763
  asr = 0;
  await page.evaluate(() => { const a = window.shanlu; const ws = JSON.parse(JSON.stringify(a.state.ws)); const now = Date.now();
    Object.keys(ws).slice(0, 8).forEach(zh => { ['see', 'hear', 'prod'].forEach(k => { ws[zh][k] = { s: 60, t: now - 864e5, d: 5 }; }); });
    a.testApi.prefSet('ssay', {}); a.setState({ ws, rq: [], spk: null }); a.go('review'); a.reviewMore(); });
  await page.waitForTimeout(150);
  for (let i = 0; i < 40 && (await S()).rq.length && (await S()).rq[0][0] !== '%'; i++) await page.evaluate(() => window.shanlu.rAdvance());
  check((await S()).rq[0] && (await S()).rq[0][0] === '%', 'a Say the sentence card is up in Review');
  check(!(await page.$('.rev-acts .mic-redo')), 'Review: no Start over before recording');
  await page.click('.rev-go'); await page.waitForFunction(() => window.shanlu.state.spk && window.shanlu.state.spk.st === 'rec', null, { timeout:5000 });
  await page.waitForSelector('.rev-acts .mic-redo', { timeout:3000 });
  const both = await page.evaluate(() => { const ok = (el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }; return ok(document.querySelector('.rev-acts .mic-redo')) && ok(document.querySelector('.rev-go')) && document.scrollingElement.scrollHeight <= innerHeight + 1; });
  check(both, 'Review: Start over and the Check button are both on screen, no page scrolling');
  await page.click('.rev-acts .mic-redo'); await page.waitForTimeout(600);
  st = await S();
  check(st.spk.st === 'rec' && asr === 0 && !st.qchecked, 'Review: Start over grades nothing and records again (' + st.spk.st + ', checked ' + st.qchecked + ')');
  await page.click('.rev-go'); await page.waitForFunction(() => window.shanlu.state.qchecked, null, { timeout:5000 });
  check(asr === 1, 'Review: the new take is the one graded');

  // 3c. going to another app (22 Dec): a recording in progress is dropped, nothing is sent, and the long-lived audio player is closed
  asr = 0;
  await page.evaluate(() => { const a = window.shanlu; a.setState({ screen:'speak', aiMode:true, aiInput:'', aiListen:false, asrBusy:false }); a.audioCtx = new AudioContext(); });
  await page.evaluate(() => window.shanlu.aiMic()); await page.waitForFunction(() => window.shanlu.state.aiListen, null, { timeout:5000 });
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value:'hidden', configurable:true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(500);
  const bg = await page.evaluate(() => ({ listen:window.shanlu.state.aiListen, ctx:window.shanlu.audioCtx, rec:!!window.shanlu.recStop }));
  check(!bg.listen && !bg.rec && asr === 0 && bg.ctx === null, 'background: the recording is dropped (nothing sent) and the audio player closed ' + JSON.stringify(bg));
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value:'visible', configurable:true }); document.dispatchEvent(new Event('visibilitychange')); window.shanlu.setState({ aiMode:false }); });
  // a microphone that gives only digital zeros (what a dead iPhone mic looks like) says so instead of listening on
  const dead = await page.evaluate(async () => {
    const a = window.shanlu; const md = navigator.mediaDevices; const real = md.getUserMedia.bind(md);
    md.getUserMedia = async () => { const c = new AudioContext(); return c.createMediaStreamDestination().stream; };   // a live track of pure silence
    a.go('speak'); a.pickScenario(window.HSK1_SPEAK.scenarios.findIndex(x => x.id === 'cafe')); await new Promise(r => setTimeout(r, 200));
    const b = document.querySelector('.sp-rates .btn.pri'); if (b) { b.click(); await new Promise(r => setTimeout(r, 150)); }
    a.spkSay(); await new Promise(r => setTimeout(r, 2600));
    md.getUserMedia = real; return { st:a.state.spk.st, err:a.state.spk.err };
  });
  check(dead.st === 'idle' && /No sound is coming from the microphone/.test(dead.err), 'a silent (dead) microphone stops and says so ' + JSON.stringify(dead));

  // 4. shadowing and 5. the tone practice: a new recorder replaces the dropped one, and nothing comes of the old take
  const sh = await page.evaluate(async () => {
    const a = window.shanlu; a.shCtx = new (window.AudioContext || window.webkitAudioContext)(); a.setState({ shrec:'rec', shurl:'', dclip:a.state.dclip || 0 });   // (the Shadow tap opens the audio context first)
    a.shRedo(); for (let i = 0; i < 30 && !a.shStop; i++) await new Promise(r => setTimeout(r, 100));
    const first = a.shStop; a.shRedo(); for (let i = 0; i < 30 && (!a.shStop || a.shStop === first); i++) await new Promise(r => setTimeout(r, 100));
    const out = { rec:a.state.shrec, url:a.state.shurl, again:!!a.shStop && a.shStop !== first }; a.shReset(); a.setState({ shrec:'idle' }); return out;
  });
  check(sh.again && sh.rec === 'rec' && !sh.url, 'shadowing: Start over drops the take (no playback made) and records again ' + JSON.stringify(sh));
  const ty = await page.evaluate(async () => {
    const a = window.shanlu; a.sayNext(); a.sayStart(); for (let i = 0; i < 30 && !a.sayStop; i++) await new Promise(r => setTimeout(r, 100));
    const first = a.sayStop; a.sayRedo(); for (let i = 0; i < 30 && (!a.sayStop || a.sayStop === first); i++) await new Promise(r => setTimeout(r, 100));
    const out = { rec:a.state.say.rec, res:a.state.say.res, again:!!a.sayStop && a.sayStop !== first }; a.sayReset(); return out;
  });
  check(ty.again && ty.rec === 'rec' && !ty.res, 'tone practice: Start over drops the take and records again ' + JSON.stringify(ty));

  // 6. the browser's own recogniser (no Qwen): a dropped take's late end event must not end, send or judge the new take
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 763 } });
  await ctx2.addInitScript(() => {
    window.SHANLU_AUTO_SHARE = 0; window.__srs = [];
    class FakeSR {
      constructor() { window.__srs.push(this); this.live = false; }
      start() { this.live = true; }
      say(t) { if (this.live && this.onresult) this.onresult({ results:[Object.assign([{ transcript:t }], { isFinal:true })] }); }
      stop() { if (!this.live) return; this.live = false; setTimeout(() => this.onend && this.onend(), 300); }
      abort() { if (!this.live) return; this.live = false; setTimeout(() => { if (this.onerror) this.onerror({ error:'aborted' }); if (this.onend) this.onend(); }, 300); }
    }
    window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
  });
  const p2 = await ctx2.newPage(); p2.on('pageerror', (e) => errs.push(e.message));
  await p2.goto(url); await p2.waitForSelector('.app'); await p2.waitForTimeout(400);
  const w2 = await p2.evaluate(async () => {
    const a = window.shanlu; const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const q = { type:'write', kicker:'Write it', prompt:'Write this in Chinese', big:'I drink tea.', gtitle:'t', model:'我喝茶。', need:'', pt:'g1-svo', gdim:'w', reveal:'我喝茶。', explain:'' };
    a.quizQs = [q]; a.setState({ screen:'quiz', qmode:'greview', qi:0, qres:[], qchecked:false, qbusy:false, qerr:'', qtyped:'我', qcorrect:false, qself:false });
    a.wrMic(); window.__srs[0].say('他吃'); const mid = a.state.qtyped;
    a.wrRedo(); const after = a.state.qtyped; await wait(500);   // the old take's end event has come by now
    const r = { mid, after, listen:a.state.wrListen, n:window.__srs.length };
    window.__srs[1].say('喝茶'); window.__srs[1].stop(); await wait(500);
    r.final = a.state.qtyped; r.listenEnd = a.state.wrListen; return r;
  });
  check(w2.mid === '我 他吃' && w2.after === '我' && w2.listen && w2.n === 2, 'browser recogniser, Write it: Start over takes the dropped words out of the box (what was typed stays) and keeps listening ' + JSON.stringify(w2));
  check(w2.final === '我 喝茶' && !w2.listenEnd, '... and the new take fills the box when it ends');
  const s2 = await p2.evaluate(async () => {
    const a = window.shanlu; const wait = (ms) => new Promise(r => setTimeout(r, ms)); window.__srs.length = 0;
    a.go('speak'); a.pickScenario(window.HSK1_SPEAK.scenarios.findIndex(x => x.id === 'cafe')); await wait(200);
    const b = document.querySelector('.sp-rates .btn.pri'); if (b) { b.click(); await wait(150); }
    a.spkSay(); window.__srs[0].say('我要买东西');
    a.spkRedo(); await wait(500);
    const r = { st:a.state.spk.st, heard:a.state.spk.heard, n:window.__srs.length };
    window.__srs[1].say('你好'); window.__srs[1].stop(); await wait(500);
    r.end = a.state.spk.st; r.heardEnd = a.state.spk.heard; return r;
  });
  check(s2.st === 'rec' && !s2.heard && s2.n === 2, 'browser recogniser, speaking: the dropped take is not judged, a new one is recording ' + JSON.stringify(s2));
  check(s2.end === 'done' || s2.heardEnd === '你好', '... and the new take is the one judged (' + s2.end + ', ' + s2.heardEnd + ')');
  await ctx2.close();

  check(errs.length === 0, 'no script errors ' + errs.slice(0, 2).join(' | '));
  await browser.close(); server.close();
  console.log(failures ? failures + ' FAILED' : 'all passed'); process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
