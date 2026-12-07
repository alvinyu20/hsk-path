/* Browser test (7 Dec): the streamed AI chat through the shared AI (a fake Worker on page.route).
 *  - the chat reply is asked for with stream:true; as soon as Mingming's Chinese is complete her voice is asked for (stream:true) too,
 *    and the PCM chunks are played with Web Audio, stretched to the listening speed (the pitch kept);
 *  - the whole-clip link from the last chunk is kept, so a replay uses it; the line ends (playing goes back to null);
 *  - an older Worker that answers in one piece still works (the usual <audio> way);
 *  - makeStretch keeps the pitch and changes the length.
 * Phone 390x763.   NODE_PATH=$(npm root -g) node tools/smoke-test-ai-stream.js */
const path = require('path');
const { chromium } = require('playwright');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

// 0.3 s of a 220 Hz tone, 24 kHz 16-bit little-endian, base64
const chunk = (() => { const n = 7200, b = Buffer.alloc(n * 2); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * i / 24000) * 8000), i * 2); return b.toString('base64'); })();
const sse = (evs) => evs.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n';

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    window.SHANLU_MUTE_SFX = true;
    window.SHANLU_FRIENDS_URL = 'https://friends.test';
    localStorage.setItem('shanlu-friends', JSON.stringify({ id: 'm1', key: 'k1', name: 'Alvin', group: 'g' }));
    localStorage.setItem('shanlu-relay', JSON.stringify({ on: true, used: 0, limit: 200, left: 200, at: Date.now() }));
    window.__starts = [];
    const orig = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when) { if (this.buffer && this.buffer.sampleRate === 24000) window.__starts.push([when, this.buffer.duration]); return orig.apply(this, arguments); };
  });
  const calls = []; let oldWorker = false;
  await ctx.route('https://friends.test/**', async (route) => {
    const req = route.request(); const url = req.url(); let body = null; try { body = JSON.parse(req.postData() || 'null'); } catch (e) {}
    calls.push({ url, body, at: Date.now() });
    const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(o) });
    if (/\/api\/ai\/status/.test(url)) return json({ on: true, used: 0, limit: 200, left: 200, day: 'x' });
    if (/\/api\/ai\/chat/.test(url)) {
      const content = '{"reply":{"zh":"' + (oldWorker ? '好的！你呢？' : '你好！你喜欢喝茶吗？') + '","en":"Hi! Do you like tea?"},"feedback":{"level":"ok","better":"","why":"","understood":null},"remember":[]}';
      if (body && body.stream && !oldWorker) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'Access-Control-Allow-Origin': '*' }, body: sse([{ shanlu_ai: { used: 3, limit: 200, left: 197 } }, { choices: [{ delta: { content: content.slice(0, 60) } }] }, { choices: [{ delta: { content: content.slice(60) } }] }]) });
      return json({ ai: { used: 3, limit: 200, left: 197 }, data: { choices: [{ message: { content } }] } });
    }
    if (/\/api\/ai\/tts/.test(url)) {
      if (body && body.stream && !oldWorker) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'Access-Control-Allow-Origin': '*' }, body: sse([{ shanlu_ai: { used: 4, limit: 200, left: 196 } }, { output: { audio: { data: chunk, url: '' } } }, { output: { audio: { data: chunk, url: '' } } }, { output: { audio: { data: chunk, url: '' } } }, { output: { audio: { data: '', url: 'http://audio.example/full.wav' }, finish_reason: 'stop' } }]) });
      return json({ ai: { used: 4, limit: 200, left: 196 }, data: { output: { audio: { url: 'http://audio.example/old.wav' } } } });
    }
    return route.fulfill({ status: 404, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"error":"not_found"}' });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/'); await page.waitForSelector('.app'); await page.waitForTimeout(400);

  // ---- makeStretch: longer at 0.85, same pitch ----
  const sr = await page.evaluate(() => {
    const T = window.shanlu.testApi, n = 24000, x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = Math.sin(2 * Math.PI * 200 * i / 24000);
    const s = T.makeStretch(0.85, 24000); const parts = []; for (let i = 0; i < n; i += 4096) parts.push(s.push(x.subarray(i, i + 4096))); parts.push(s.end());
    let len = 0; parts.forEach(p => { len += p.length; }); const y = new Float32Array(len); let o = 0; parts.forEach(p => { y.set(p, o); o += p.length; });
    let zc = 0; for (let i = 2400; i < len - 2400; i++) if (y[i - 1] < 0 && y[i] >= 0) zc++;
    return { secs: len / 24000, hz: zc / ((len - 4800) / 24000) };
  });
  check(sr.secs > 1.12 && sr.secs < 1.24 && Math.abs(sr.hz - 200) < 6, 'the stretch makes 1 s last 1/0.85 s and keeps a 200 Hz tone at 200 Hz (' + sr.secs.toFixed(2) + ' s, ' + sr.hz.toFixed(1) + ' Hz)');

  // ---- a streamed turn ----
  await page.evaluate(() => { const a = window.shanlu; a.say = () => {}; a.setState({ aiOn: true, aiMode: true, aiScn: -1, aim: [], aiMis: null }); a.go('speak'); });
  await page.waitForTimeout(200);
  await page.evaluate(() => window.shanlu.aiAsk([{ role: 'user', content: '(start)' }], -1, []));
  await page.waitForFunction(() => window.shanlu.state.aim.length === 1 && !window.shanlu.state.aiBusy, null, { timeout: 8000 });
  const chat = calls.find(c => /ai\/chat/.test(c.url)), tts = calls.find(c => /ai\/tts/.test(c.url));
  check(chat && chat.body.stream === true && chat.body.feature === 'chat', 'the chat reply is asked for as a stream');
  check(tts && tts.body.stream === true && tts.body.text === '你好！你喜欢喝茶吗？', 'her voice is asked for as a stream, the whole line at once');
  await page.waitForFunction(() => window.__starts.length >= 1, null, { timeout: 5000 });
  await page.waitForFunction(() => window.shanlu.state.playing === null, null, { timeout: 8000 });
  const starts = await page.evaluate(() => window.__starts);
  const dur = starts.reduce((a, s) => a + s[1], 0);
  const back2back = starts.every((s, i) => i === 0 || Math.abs(s[0] - (starts[i - 1][0] + starts[i - 1][1])) < 0.03);
  check(starts.length >= 1 && dur > 1.0 && dur < 1.12 && back2back, 'the chunks play with Web Audio, one after the other, stretched to the slow listening speed (' + starts.length + ' parts, ' + dur.toFixed(2) + ' s for 0.9 s)');
  const tm = await page.evaluate(() => window.shanlu.state.aiTime);
  check(tm && typeof tm.voice === 'number', 'the timing line has the voice time (' + JSON.stringify(tm) + ')');
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('shanlu-relay')).used) === 4, 'the allowance from the stream is kept');
  // a replay uses the whole clip's link from the last chunk
  const nTts = calls.filter(c => /ai\/tts/.test(c.url)).length;
  await page.evaluate(() => window.shanlu.sayAi('你好！你喜欢喝茶吗？', 'aim0', 1));
  await page.waitForTimeout(300);
  check(calls.filter(c => /ai\/tts/.test(c.url)).length === nTts && /audio\.example\/full\.wav/.test(await page.evaluate(() => (window.shanlu.ttsEl && window.shanlu.ttsEl.src) || '')), 'playing it again uses the saved link (https), no new request');

  // ---- an older Worker (no streaming) ----
  oldWorker = true;
  await page.evaluate(() => { const a = window.shanlu; a.stopNative(); a.setState({ aim: [] }); a.aiAsk([{ role: 'user', content: '(again)' }], -1, []); });
  await page.waitForFunction(() => window.shanlu.state.aim.length === 1 && !window.shanlu.state.aiBusy, null, { timeout: 8000 });
  await page.waitForTimeout(400);
  check(/old\.wav/.test(await page.evaluate(() => (window.shanlu.ttsEl && window.shanlu.ttsEl.src) || '')) || (await page.evaluate(() => window.shanlu.ttsCache && Object.values(window.shanlu.ttsCache).some(c => /old\.wav/.test(c.url)))), 'with an older Worker the reply still comes and the voice plays the usual way');

  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); server.close();
  console.log(failures ? failures + ' FAILED' : 'all passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
