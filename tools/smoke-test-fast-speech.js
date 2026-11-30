/* Browser test for D1 Fast speech (Games): the game page lists every phrase with its note and Slow / Fast buttons, a round plays each
 * sentence at speed and asks which phrase was in it, misses come first next time, and coins are paid like the other games.
 * Sets that are still pending are served by building a copy of data/games.js with them in (GAMES_OUT), so this runs before and after review.
 * Usage: NODE_PATH=$(npm root -g) node tools/smoke-test-fast-speech.js */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const tap = async (loc) => { await loc.evaluate(e => e.scrollIntoView({ block: 'center' })); await loc.click(); };
(async () => {
  const tmp = path.join(os.tmpdir(), 'shanlu-games-' + process.pid + '.js');
  execFileSync('python3', ['-W', 'ignore', path.join(root, 'tools', 'build-games.py')], { cwd: root, env: Object.assign({}, process.env, { SHANLU_PENDING: '1', GAMES_OUT: tmp }), stdio: 'pipe' });
  const games = fs.readFileSync(tmp, 'utf8'); fs.unlinkSync(tmp);
  const FS = JSON.parse(games.slice(games.indexOf('{'), games.lastIndexOf('}') + 1)).fs;
  check(FS.length >= 5 && FS.every(s => s.items.every(it => it.py && it.note && it.ex.length >= 2 && it.ex.every(e => e.py && e.en))), 'every set has phrases with pinyin, a note and examples (' + FS.length + ' sets)');
  await new Promise(r => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const vp of [{ width: 1200, height: 900 }, { width: 390, height: 844 }]) {
    const tag = vp.width < 600 ? ' (phone)' : ' (desktop)';
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; });
    const page = await ctx.newPage(); const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.route(/\/data\/games\.js/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: games }));
    await page.goto(site); await page.waitForSelector('.app'); await page.waitForTimeout(300);
    await page.evaluate(() => window.shanlu.gmGame && window.shanlu.go('games'));
    await page.waitForSelector('.gm-tile');
    const tiles = await page.locator('.gm-tile .gm-tn').allInnerTexts();
    check(tiles.includes('Fast speech'), 'the hub has a Fast speech tile (' + tiles.join(', ') + ')' + tag);
    await tap(page.locator('.gm-tile', { hasText: 'Fast speech' }));
    await page.waitForSelector('.gm-fs');
    const hsk1 = FS.filter(s => s.lv === 1);
    check(await page.locator('.gm-list .gm-row:not(.locked)').count() === hsk1.length, 'at HSK 1 the HSK 1 sets are open (' + hsk1.length + ')' + tag);
    check(await page.locator('.gm-fsrow').count() === hsk1.reduce((a, s) => a + s.items.length, 0), 'How they sound lists every open phrase' + tag);
    check(/zhèige/.test(await page.locator('.gm-fsrow').first().innerText()), 'the first phrase says what fast speech does to it' + tag);
    await tap(page.locator('.gm-fsrow .fc2', { hasText: 'Fast' }).first());
    check(await page.evaluate(() => /^fsf\./.test(window.shanlu.state.playing || '')), 'Fast plays the example' + tag);
    // a round: 8 sentences, played at 1.25× to start, three phrases to pick from
    await tap(page.locator('.gm-list .gm-row:not(.locked) .gm-play').first());
    await page.waitForSelector('.gm-card');
    const st = await page.evaluate(() => { const g = window.shanlu.state.gm; return { kind: g.kind, n: g.deck.length, opts: g.deck[0].opts.length, minRate: g.minRate }; });
    check(st.kind === 'fs' && st.n === 6 && st.opts === 3, 'a round has every sentence of the set (6 here) and three phrases to pick from (' + JSON.stringify(st) + ')' + tag);
    check(st.minRate === 1.25, 'the first sentence plays by itself at 1.25×' + tag);
    check(await page.locator('.gm-card .gm-zh').count() === 0, 'the sentence is hidden until you pick' + tag);
    check((await page.locator('.gm-speed .fc2.on').innerText()) === '1.25×', 'the speed buttons show 1.25×' + tag);
    // answer: first one wrong, the rest right
    const n = st.n; const xp0 = await page.evaluate(() => window.shanlu.state.xp);
    for (let i = 0; i < n; i++) {
      const k = await page.evaluate((wrong) => { const g = window.shanlu.state.gm, c = g.deck[g.qi]; const i = c.opts.findIndex(o => (wrong ? o.zh !== c.a : o.zh === c.a)); return i; }, i === 0);
      await tap(page.locator('.gm-opts .opt').nth(k));
      if (i === 0) {
        check(/Not quite/.test(await page.locator('.gm-card').innerText()) && await page.locator('.gm-card .gm-zh').count() === 1, 'a wrong pick shows the sentence and says so' + tag);
        check(/You picked /.test(await page.locator('.gm-card').innerText()), 'it says what the phrase you picked sounds like' + tag);
      }
      await tap(page.locator('.gm-card .btn', { hasText: i + 1 < n ? 'Next' : 'See how you did' }));
    }
    await page.waitForSelector('.gm-card');
    const xp1 = await page.evaluate(() => window.shanlu.state.xp);
    check(xp1 - xp0 >= (n - 1) * 3, 'coins: 3 a right sentence (+' + (xp1 - xp0) + ')' + tag);
    const res = await page.evaluate((id) => { const p = JSON.parse(localStorage.getItem('shanlu-person') || '{}').prefs['fs.' + id]; return p && p.v; }, hsk1[0].id);
    check(res && res.b === n - 1 && res.t === n && res.m.length === 1, 'the result and the missed sentence are saved (' + JSON.stringify(res) + ')' + tag);
    await tap(page.locator('.gm-card .btn', { hasText: 'Again' }).first());
    const first = await page.evaluate(() => { const g = window.shanlu.state.gm; return g.deck.map(c => c.key); });
    check(first.includes(res.m[0]), 'the missed sentence is in the next round' + tag);
    // Game of the day can pick a Fast speech round
    check(await page.evaluate(() => window.shanlu.gmReady(window.shanlu.state).some(r => r.kind === 'fs')), 'Fast speech rounds can be Game of the day' + tag);
    check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : '') + tag);
    await ctx.close();
  }
  await browser.close(); server.close();
  console.log(failures ? failures + ' fast speech check(s) failed' : 'all fast speech checks passed');
  process.exit(failures ? 1 : 0);
})();
