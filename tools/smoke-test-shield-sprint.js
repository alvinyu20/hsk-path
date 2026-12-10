/* Browser test (6 Dec): H1 streak shields, H2 pitch curves in shadowing, P2 fluency sprint. Phone size (390x763).
 *   NODE_PATH=$(npm root -g) node tools/smoke-test-shield-sprint.js */
const path = require('path');
const { chromium } = require('./pw');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/'); await page.waitForSelector('.app'); await page.waitForTimeout(300);
  const S = () => page.evaluate(() => window.shanlu.state);
  const study = () => page.evaluate(() => { const a = window.shanlu; a.setState({ xp: a.state.xp + 1 }); });
  // put every saved level's copy (and the app) at a last study day and streak, with no activity logged
  const setDay = (last, streak) => page.evaluate(([last, streak]) => {
    Object.keys(localStorage).filter(k => /^shanlu-progress/.test(k)).forEach(k => { try { const o = JSON.parse(localStorage.getItem(k)); o.lastActive = last; if (streak != null) o.streak = streak; o.activity = { [last]: true }; localStorage.setItem(k, JSON.stringify(o)); } catch (e) {} });
    const p = { lastActive: last, activity: { [last]: true } }; if (streak != null) p.streak = streak; window.shanlu.setState(p);
  }, [last, streak]);

  // ---- H1: streak shields ----
  await page.evaluate(() => window.shanlu.testApi.prefSet('shield', { n: 0, used: [], e: 0 }));
  await setDay(ago(1), 6);
  await study(); await page.waitForTimeout(80);
  let st = await S(); let sh = await page.evaluate(() => window.shanlu.testApi.shieldGet());
  check(st.streak === 7 && sh.n === 1 && sh.e === 7, 'day 7 in a row earns a streak shield (' + JSON.stringify(sh) + ')');
  await page.waitForTimeout(150);
  check(/Streak shield earned/.test(await page.locator('.mstoast').innerText().catch(() => '')), 'with a toast that says so');
  await page.evaluate(() => window.shanlu.go('home')); await page.waitForTimeout(80);
  check(/7 days/.test(await page.locator('.stats').innerText()) && await page.locator('.shd').count() === 1, 'the streak pill shows the shield count');
  // a missed day: before studying again, the streak still shows and friends see it as yesterday
  await setDay(ago(2));
  await page.waitForTimeout(60);
  check(/7 days/.test(await page.locator('.stats').innerText()), 'after a missed day the streak still shows (the shield covers it)');
  const fs = await page.evaluate(() => window.shanlu.testApi.collectFriendStats());
  check(fs.streak === 7 && fs.lastActive === (await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })), 'friends see the covered streak (' + fs.streak + ', ' + fs.lastActive + ')');
  await study(); await page.waitForTimeout(80);
  st = await S(); sh = await page.evaluate(() => window.shanlu.testApi.shieldGet());
  check(st.streak === 8 && sh.n === 0 && sh.used.indexOf(ago(1)) >= 0, 'studying again uses the shield and the streak goes on (' + st.streak + ', ' + JSON.stringify(sh) + ')');
  const dow = (new Date().getDay() + 6) % 7;
  if (dow >= 1) check(await page.locator('.lan.sh .lan-sh').count() === 1, 'the covered day shows a shield in the week strip');
  // two missed days and no shields: the streak starts again
  await setDay(ago(3));
  await page.waitForTimeout(60);
  check(/0 days/.test(await page.locator('.stats').innerText()), 'with no shields, a gap shows the streak as 0');
  await study(); await page.waitForTimeout(80);
  check((await S()).streak === 1, 'and studying starts it again at 1');
  // two shields, two missed days: both used
  await page.evaluate(() => window.shanlu.testApi.prefSet('shield', { n: 2, used: [], e: 14 })); await setDay(ago(3), 19);
  await study(); await page.waitForTimeout(80);
  sh = await page.evaluate(() => window.shanlu.testApi.shieldGet());
  check((await S()).streak === 20 && sh.n === 0 && sh.used.indexOf(ago(1)) >= 0 && sh.used.indexOf(ago(2)) >= 0, 'two shields cover two missed days (' + (await S()).streak + ', ' + JSON.stringify(sh) + ')');
  await page.evaluate(() => window.shanlu.testApi.prefSet('shield', { n: 1, used: [], e: 14 })); await setDay(ago(3), 20);
  await study(); await page.waitForTimeout(80);
  check((await S()).streak === 1 && (await page.evaluate(() => window.shanlu.testApi.shieldGet())).n === 1, 'one shield cannot cover two days: the streak restarts and the shield is kept');

  // ---- H2: pitch curves in shadowing (the fake microphone plays a steady tone) ----
  await page.evaluate(() => { window.SHANLU_SH_RAW = true; const sr = 16000, n = sr * 1.2, pcm = new Float32Array(n); for (let i = 0; i < n; i++) { const f = 180 + 60 * i / n; pcm[i] = 0.4 * Math.sin(2 * Math.PI * f * i / sr); } window.SHANLU_SH_MODEL = { pcm, rate: sr }; const mine = new Float32Array(n); for (let i = 0; i < n; i++) { const f = 140 + 30 * Math.sin(3 * i / n); mine[i] = 0.4 * Math.sin(2 * Math.PI * f * i / sr); } window.SHANLU_SH_PCM = mine;
    const a = window.shanlu; a.sayAi = (t, k, r, cb) => { if (cb) setTimeout(cb, 30); }; a.go('listen'); a.setState({ lmode: 'shadow' }); a.shadowNext(); });
  await page.waitForTimeout(150);
  await page.locator('.dict .btn', { hasText: 'Hear it, then say it' }).click();
  const recOn = await page.waitForFunction(() => window.shanlu.state.shrec === 'rec', null, { timeout: 4000 }).then(() => true).catch(() => false);
  if (!recOn) await page.evaluate(() => { const S = window.shanlu.state; window.shanlu.shRecord(window.HSK1_LISTEN.clips[S.dclip]); });
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.shanlu.shDone());
  await page.waitForFunction(() => !!window.shanlu.state.shurl, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400);
  const curve = await page.evaluate(() => window.shanlu.state.shcurve);
  check(!!curve && curve.length > 10 && await page.locator('.sh-pitch .say-mine').count() === 1, 'after a shadowing try your pitch line shows (' + (curve ? curve.length : 0) + ' points)');
  check(await page.locator('.sh-pitch .say-model').count() === 1 && /Dashed: the recording/.test(await page.locator('.sh-pitch').innerText()), 'with the recording\'s line dashed over it, and no right/wrong verdict');

  // ---- P2: fluency sprint ----
  await page.evaluate(() => { window.SHANLU_SPRINT_FAKE = (r) => ['我周末去公园了。我和朋友一起去的。我们吃了很多东西。', '我周末去公园了，和朋友一起，吃了很多东西，很开心。', '周末我和朋友去公园，吃了很多好吃的，玩得很开心，我很喜欢。'][r]; window.SHANLU_SPRINT_SECS = 30;
    window.SHANLU_SPRINT_NOTE = async (topic, texts) => 'Try 玩得很开心 earlier.'; window.shanlu.testApi.prefSet('sprint', { runs: [{ d: '2026-12-01', t: 'food', c: [20, 25, 30], w: [5, 6, 7] }], best: 30 }); window.shanlu.go('sprint'); });
  await page.waitForTimeout(120);
  check(/Sprint/.test(await page.locator('.subnav, .sub-nav, nav').first().innerText().catch(() => '')) || await page.locator('button', { hasText: 'Sprint' }).count() > 0, 'Talk has a Sprint item');
  const topic = (await S()).spr.t;
  check(/round 1 of 3 · 90 seconds/i.test(await page.locator('.spr .kick').innerText()) && await page.locator('.spr-ideas li').count() === 3 && /90/.test(await page.locator('.spr-left').innerText()), 'a sprint shows its topic, three ideas, and a 90-second clock');
  await page.locator('.spr .btn', { hasText: 'Another topic' }).click();
  check((await S()).spr.t !== topic, 'Another topic swaps the topic before round 1');
  const inView = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, sel);
  check(await inView('.spr-go'), 'the start button is on screen on a phone');
  const xp0 = (await S()).xp;
  for (let r = 0; r < 3; r++) { await page.locator('.spr-go').click(); await page.waitForTimeout(40); await page.locator('.spr-go').click(); await page.waitForTimeout(120); }
  st = await S();
  const rs = st.spr.rounds;
  check(st.spr.r === 3 && rs.length === 3 && rs[0].cpm === Math.round(rs[0].chars / 30 * 60) && rs[2].chars > rs[0].chars && rs.every(x => x.words > 0), 'three rounds: characters a minute and different words each (' + rs.map(x => x.cpm + '/' + x.words).join(', ') + ')');
  await page.waitForTimeout(150);
  const sum = await page.locator('.spr-sum').innerText();
  check(/\+\d+\s*faster/.test(sum) && /round 1 → 3/.test(sum) && /New personal best/.test(sum) && /AI: Try 玩得很开心/.test(sum) && st.xp - xp0 === 20, 'the summary: faster, a personal best, the AI note, 20 coins');
  const h = await page.evaluate(() => window.shanlu.testApi.prefGet('sprint'));
  check(h.runs.length === 2 && h.best === Math.max.apply(null, rs.map(x => x.cpm)) && await page.locator('.spr-chart .spr-dot').count() === 2, 'the run is saved and the chart shows the last sprints');
  await page.locator('.spr .btn', { hasText: 'Same topic again' }).click();
  check((await S()).spr.r === 0 && (await S()).spr.t === st.spr.t, 'Same topic again starts over on that topic');
  await page.evaluate(() => { window.SHANLU_SPRINT_FAKE = 'hello'; }); await page.locator('.spr-go').click(); await page.locator('.spr-go').click(); await page.waitForTimeout(80);
  check((await S()).spr.r === 0 && /could not make out any Chinese/.test(await page.locator('.spr').innerText()), 'a round with no Chinese heard does not count');

  check(errors.length === 0, 'no page errors: ' + errors.join(' | '));
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' check(s) failed'); process.exit(1); }
  console.log('shield, shadowing pitch and sprint tests passed');
})();
