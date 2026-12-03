/* Browser test for D1 "Room and voices": background noise (noise.js) under listening lab clips and passages, the Noisy room achievements,
 * and Mix voices (each clip in one of the four recorded voices). Audio files are faked with window.SHANLU_AUDIO (a real short mp3 from tools/).
 * Usage: NODE_PATH=$(npm root -g) node tools/smoke-test-noise.js */
const path = require('path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const tap = async (loc) => { await loc.evaluate(e => e.scrollIntoView({ block: 'center' })); await loc.click(); };
const waitFor = async (page, fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await page.evaluate(fn)) return true; await page.waitForTimeout(100); } return false; };
(async () => {
  await new Promise(r => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const vp of [{ width: 1200, height: 900 }, { width: 390, height: 844 }]) {
    const tag = vp.width < 600 ? ' (phone)' : ' (desktop)';
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => {
      window.SHANLU_MUTE_SFX = true; window.SHANLU_MEAN_MIX = 0;
    });
    const page = await ctx.newPage(); const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.route('**/audio/test-tone.wav', (r) => r.fulfill({ status: 200, contentType: 'audio/wav', body: require('fs').readFileSync(path.join(root, 'tools', 'test-tone.wav')) }));
    await page.goto(site); await page.waitForSelector('.app'); await page.waitForTimeout(300);
    // every text has a recording in all four voices (the same tiny file), so Mix voices has a choice (set after the real manifest has loaded)
    await page.evaluate(() => { window.SHANLU_AUDIO = new Proxy({}, { get: (t, k) => (typeof k === 'string' && /[一-鿿]/.test(k) ? 'test-tone.wav' : undefined), getOwnPropertyDescriptor: (t, k) => (typeof k === 'string' && /[一-鿿]/.test(k) ? { value: 'test-tone.wav', enumerable: true, configurable: true } : undefined) }); });
    await page.evaluate(() => { window.shanlu.go('listen'); window.shanlu.setState({ lmode: 'dict' }); });
    await page.waitForSelector('.dict');
    check(await page.locator('.dict .nz-body').count() === 0 && /Room and voices: quiet/.test(await page.locator('.dict .nz-tog').innerText()), 'Room and voices starts closed and quiet' + tag);
    check((await page.locator('.dict .ladder .lad').allInnerTexts()).join(' ') === '0.6× 0.8× 1× 1.25× 1.5×', 'the speed ladder is unchanged' + tag);
    await tap(page.locator('.dict .nz-tog'));
    await tap(page.locator('.dict .nz-row .lad', { hasText: 'Café' }));
    check(await page.locator('.dict .nz-lv .lad').count() === 3, 'picking a room shows Light / Busy / Loud' + tag);
    await tap(page.locator('.dict .nz-lv .lad', { hasText: 'Busy' }));
    check(/Café \(busy\)/.test(await page.locator('.dict .nz-tog').innerText()), 'the summary says Café (busy)' + tag);
    const pref = await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('shanlu-person') || '{}').prefs; return [p.nz && p.nz.v, p.nzl && p.nzl.v]; });
    check(pref[0] === 'cafe' && pref[1] === 2, 'the room is saved with the person (' + pref + ')' + tag);
    // playing the clip starts the room; it fades away after the clip ends
    await tap(page.locator('.dict button[aria-label="Play the clip"]'));
    check(await waitFor(page, () => window.ShanluNoise.playing() && window.ShanluNoise.scene() === 'cafe', 3000), 'playing a clip starts the café under it' + tag);
    check(await waitFor(page, () => !window.ShanluNoise.playing(), 6000), 'the room stops after the clip ends' + tag);
    check(await page.evaluate(() => window.shanlu.state.dnz === 2), 'the clip remembers it was heard in a busy room' + tag);
    // all words right in a busy room: Noisy room
    await page.fill('#dict-input', await page.evaluate(() => window.HSK1_LISTEN.clips[window.shanlu.state.dclip].words.map(w => w.key).join(' ')));
    await tap(page.locator('.dict .btn', { hasText: 'Check' }));
    check(await page.evaluate(() => window.shanlu.achMetrics().nzwin === 1), 'every word right in a busy room counts for Noisy room' + tag);
    // Light does not count
    await page.evaluate(() => window.shanlu.nextClip());
    await tap(page.locator('.dict .nz-lv .lad', { hasText: 'Light' }));
    await tap(page.locator('.dict button[aria-label="Play the clip"]'));
    await page.fill('#dict-input', await page.evaluate(() => window.HSK1_LISTEN.clips[window.shanlu.state.dclip].words.map(w => w.key).join(' ')));
    await tap(page.locator('.dict .btn', { hasText: 'Check' }));
    check(await page.evaluate(() => window.shanlu.achMetrics().nzwin === 1), 'a light room does not count' + tag);
    // Quiet: no room when the clip plays
    await page.evaluate(() => window.shanlu.nextClip());
    await tap(page.locator('.dict .nz-row .lad', { hasText: 'Quiet' }));
    check(await page.locator('.dict .nz-lv').count() === 0, 'Quiet hides the loudness' + tag);
    await tap(page.locator('.dict button[aria-label="Play the clip"]'));
    await page.waitForTimeout(400);
    check(await page.evaluate(() => !window.ShanluNoise.playing()), 'with Quiet nothing plays under the clip' + tag);
    // Mix voices: each new clip gets one of the four voices, never the same twice in a row
    await tap(page.locator('.dict .nz-row .lad', { hasText: 'Mix voices' }));
    const tags = [];
    for (let i = 0; i < 6; i++) { await page.evaluate(() => window.shanlu.nextClip()); tags.push(await page.evaluate(() => window.shanlu.state.dvoice)); }
    check(tags.every(t => ['', 'm', 'v2', 'v3'].includes(t)) && tags.every((t, i) => i === 0 || t !== tags[i - 1]) && new Set(tags).size >= 2, 'Mix voices picks a different voice each clip (' + tags.join(',') + ')' + tag);
    check(/This clip: /.test(await page.locator('.dict .nz-body').innerText()), 'it says which voice this clip is in' + tag);
    const file = await page.evaluate(() => { const t = window.shanlu.state.dvoice; return window.shanlu.nativeFile(window.HSK1_LISTEN.clips[window.shanlu.state.dclip].zh, t || undefined); });
    check(/test-tone\.wav/.test(file || ''), 'the chosen voice has a file' + tag);
    await tap(page.locator('.dict .nz-row .lad', { hasText: 'One voice' }));
    await page.evaluate(() => window.shanlu.nextClip());
    check(await page.evaluate(() => window.shanlu.state.dvoice === ''), 'One voice goes back to the usual voice' + tag);
    // the audiolist key for each voice tag
    const keys = await page.evaluate(() => ['m', 'v2', 'v3', 'x'].map(t => window.ShanluAudio.file('你好', t)));
    check(keys.every(Boolean), 'audiolist looks the voices up' + tag);
    // a listening passage: the room plays under the whole conversation (several lines on one <audio> element) and is remembered for the rungs
    await tap(page.locator('.dict .nz-row .lad', { hasText: 'Metro' }));
    await tap(page.locator('.dict .nz-lv .lad', { hasText: 'Loud' }));
    await page.evaluate(() => window.shanlu.psgOpen(window.SHANLU_PASSAGES[1][0].id));
    await page.waitForSelector('.psg-room');
    check(await page.locator('.psg-room[aria-label="Background noise"] select').inputValue() === 'metro', 'the passage shows the same room' + tag);
    await page.evaluate(() => window.shanlu.psgPlay());
    check(await waitFor(page, () => window.ShanluNoise.playing() && window.ShanluNoise.scene() === 'metro', 3000), 'the metro plays under the passage' + tag);
    check(await page.evaluate(() => window.shanlu.state.psg.nz === 3), 'the passage remembers it was heard in a loud room' + tag);
    await page.evaluate(() => window.shanlu.stopNative());
    check(await waitFor(page, () => !window.ShanluNoise.playing(), 4000), 'stopping the passage stops the room' + tag);
    await page.evaluate(() => window.shanlu.noiseSet(''));
    check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : '') + tag);
    await ctx.close();
  }
  // the key format make-audio.py writes must be the one audiolist.js reads
  const AL = require(path.join(root, 'audiolist.js'));
  global.SHANLU_AUDIO = { 'v2|你好': 'abc.mp3', 'm|你好': 'def.mp3', '你好': 'ghi.mp3' };
  check(AL.file('你好', 'v2') === 'audio/abc.mp3' && AL.file('你好', 'm') === 'audio/def.mp3' && AL.file('你好') === 'audio/ghi.mp3', 'audiolist keys: v2|text, m|text, text');
  await browser.close(); server.close();
  console.log(failures ? failures + ' noise check(s) failed' : 'all noise checks passed');
  process.exit(failures ? 1 : 0);
})();
