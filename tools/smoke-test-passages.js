/* Browser test for listening passages (Path stops of kind "l"): placement on the Path, the listen / answer / transcript flow, coins, and the stop
 * turning done. Usage: NODE_PATH=$(npm root -g) node tools/smoke-test-passages.js */
const path = require('path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
// on a phone the tab bar is fixed at the bottom: bring a button to the middle of the screen before tapping it (a person scrolls the same way)
const tap = async (loc) => { await loc.evaluate(e => e.scrollIntoView({ block: 'center' })); await loc.click(); };
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
(async () => {
  await new Promise(r => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  for (const vp of [{ width: 1200, height: 900 }, { width: 390, height: 844 }]) {
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; localStorage.setItem('shanlu-progress-v1', JSON.stringify({ xp: 0, dayXp: 0 })); });
    const page = await ctx.newPage(); const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(site); await page.waitForSelector('.app'); await page.waitForTimeout(400);
    const tag = vp.width < 600 ? ' (phone)' : ' (desktop)';
    // a try: play (the start, what comes next, the rest, when the passage has that step), then answer every question of the drawn mix
    const listen = async (rightNx) => {
      if (await page.evaluate(() => !!(window.shanlu.state.psg.nx && !window.shanlu.state.psg.nx.done))) {
        await tap(page.locator('.psg-play .btn', { hasText: 'Play the start' })); await tap(page.locator('.psg-nxgo'));
        await page.evaluate((r) => { const n = window.shanlu.state.psg.nx; window.shanlu.psgNxPick(r ? n.ord.indexOf(0) : n.ord.findIndex(x => x !== 0)); }, rightNx !== false);
        await tap(page.locator('.psg-nx .btn', { hasText: 'Hear the rest' }));
      } else await tap(page.locator('.psg-play .btn', { hasText: 'Play the conversation' }));
    };
    const answer1 = async (right) => {
      const t0 = await page.evaluate(() => window.shanlu.psgCur().t);
      if (t0 === 'order') {
        const seq = await page.evaluate((r) => { const it = window.shanlu.psgCur(); const o = it.ord.map((x, i) => i).sort((a, b) => it.ord[a] - it.ord[b]); return r ? o : o.reverse(); }, right);
        for (const i of seq) await page.evaluate((i) => window.shanlu.psgOTap(i), i);
        await page.evaluate(() => window.shanlu.psgOCheck());
      } else if (t0 === 'fill') {
        await page.evaluate((r) => { window.shanlu.psgType(r ? window.shanlu.psgCur().f.py : 'qqq'); }, right); await page.evaluate(() => window.shanlu.psgFillCheck());
      } else {
        const k = await page.evaluate((r) => { const a = window.shanlu; const it = a.psgCur(); const k = a.psgRight(it); const n = it.t === 'tf' ? 3 : it.t === 'who' ? 2 : 4; return r ? k : (k + 1) % n; }, right);
        await tap(page.locator('.psg-opts .opt').nth(k));
      }
      await page.waitForSelector('.psg-ans');
      return t0;
    };
    const answerAll = async (plan) => { const n = await page.evaluate(() => window.shanlu.state.psg.list.length); for (let i = 0; i < n; i++) { await answer1(plan ? plan(i) : true); await tap(page.locator('.psg-ans .psg-ansb .btn.pri')); } return n; };
    // placement: every passage of HSK 1 and 2 is a stop, after the stop that teaches its last word
    const place = await page.evaluate(() => {
      const P = window.SHANLU_PATH, ps = window.SHANLU_PASSAGES, out = { n: 0, bad: [] };
      ['1', '2', '3', '4', '5'].forEach(L => {
        const flat = []; P[L].units.forEach(u => u.stops.forEach(s => flat.push(s)));
        (ps[L] || []).forEach(p => {
          const at = flat.findIndex(s => s.k === 'l' && s.l === p.id); if (at < 0) { out.bad.push(p.id + ' missing'); return; }
          out.n++;
          p.words.forEach(w => { const wi = flat.findIndex(s => s.k === 'w' && s.w.indexOf(w) >= 0); if (wi > at) out.bad.push(p.id + ' comes before ' + w); });
        });
      });
      return out;
    });
    check(place.n >= 60 && place.bad.length === 0, 'every passage (HSK 1 to 5) is on the Path after all of its words' + tag + ' (' + place.n + ')' + (place.bad.length ? ': ' + place.bad.slice(0, 3).join('; ') : ''));
    // open one from the Path code (the same call the stop's button makes)
    await page.evaluate(() => window.shanlu.pathStart('h1.l.p1-family'));
    await page.waitForSelector('.psg-card');
    let t = await page.locator('.psg-card').innerText();
    check(/A family photo/.test(t) && /Listen first/.test(t) && await page.locator('.psg-play .btn.pri[disabled]').count() === 1, 'the passage opens on its scene, and Answer waits until it has been played' + tag);
    check(!/小明，这是你的家人吗/.test(t), 'no text of the conversation is shown before the questions' + tag);
    await listen(true);
    await tap(page.locator('.psg-play .btn', { hasText: 'Answer the questions' }));
    // answer: the first question wrong, the rest right
    const nq = await page.evaluate(() => window.shanlu.state.psg.list.length) + (await page.evaluate(() => !!window.shanlu.state.psg.nx) ? 1 : 0);
    const kinds = await page.evaluate(() => window.shanlu.state.psg.list.map(x => x.t));
    check(kinds.filter(k => k === 'mc').length >= 3 && kinds.indexOf('who') >= 0 && kinds.indexOf('fill') >= 0, 'a try mixes question kinds: ' + kinds.join(',') + tag);
    {
      const t1 = await answer1(false); const a = await page.locator('.psg-ans').innerText();
      check(/^Not quite/.test(a), 'a wrong answer is marked wrong (' + t1 + ')' + tag);
      await tap(page.locator('.psg-ans .psg-ansb .btn.pri'));
      const n = await page.evaluate(() => window.shanlu.state.psg.list.length);
      for (let i = 1; i < n; i++) { const tk = await answer1(true); const a2 = await page.locator('.psg-ans').innerText(); if (!/^Right/.test(a2)) check(false, 'a right answer (' + tk + ') is marked right' + tag); await tap(page.locator('.psg-ans .psg-ansb .btn.pri')); }
    }
    t = await page.locator('.psg-card').innerText();
    check(new RegExp((nq - 1) + ' of ' + nq + ' right').test(t) && new RegExp('\\+' + ((nq - 1) * 6) + ' coins').test(t), 'the result: ' + (nq - 1) + ' of ' + nq + ' right, 6 coins a right answer the first time' + tag);
    check(await page.locator('.psg-tr li').count() === 5 && /小明，这是你的家人吗/.test(t), 'the transcript shows every line after the questions' + tag);
    await tap(page.locator('.psg-tog .linkbtn', { hasText: 'Show English' }));
    check(/Is this your family/i.test(await page.locator('.psg-tr').innerText()), 'English can be shown under each line' + tag);
    const xp1 = await page.evaluate(() => window.shanlu.state.xp);
    check(xp1 === (nq - 1) * 6, 'coins were added (' + xp1 + ')' + tag);
    // again: all right, but only 2 a right answer now
    await tap(page.locator('.psg-ansb .btn', { hasText: 'Listen and answer again' }));
    await listen(true);
    await tap(page.locator('.psg-play .btn', { hasText: 'Answer the questions' }));
    await answerAll();
    t = await page.locator('.psg-card').innerText();
    check(new RegExp(nq + ' of ' + nq + ' right').test(t) && new RegExp('\\+' + (nq * 2) + ' coins').test(t), 'a second time pays 2 a right answer (no farming)' + tag);
    // the Path stop is done
    await tap(page.locator('.psg-ansb .btn', { hasText: 'Back to the Path' }));
    const st = await page.evaluate(() => { const b = (window.shanlu.state); return true; });
    const pref = await page.evaluate(() => JSON.parse(localStorage.getItem('shanlu-person') || '{}').prefs['psg.p1-family']);
    check(pref && pref.v && pref.v.b === nq && pref.v.k === nq && pref.v.n === 2 && pref.v.r === 1, 'the best result is saved with the person (all ' + nq + ', twice, speed rung 1×)' + tag);
    check(/New speed rung: 1×/.test(t), 'all right at 1× clears the 1× rung (no coins for it)' + tag);
    // speed rungs: 0.8×, 1×, 1.25× and 1.5× buttons; a rung pays once, for all right after listening only at that speed or faster
    await page.evaluate(() => window.shanlu.pathStart('h1.l.p1-family')); await page.waitForSelector('.psg-card');
    const spd = await page.locator('.psg-speed .fc2').allInnerTexts();
    check(spd.join(' ') === '0.8× 1× 1.25× 1.5×' && await page.locator('.psg-speed .fc2.on').innerText() === '1×', 'the passage has its own speed buttons, 1× to start (' + spd.join(' ') + ')' + tag);
    const rg = await page.locator('.psg-card .rung').allInnerTexts();
    check(rg.length === 4 && await page.locator('.psg-card .rung.got').count() === 2 && /1\.25×/.test(await page.locator('.psg-card .rung.next').innerText())
      && /Next rung: 1\.25×.*\+10 coins/.test(await page.locator('.psg-card .rung-t').innerText()), 'the ladder shows 0.8× and 1× cleared and 1.25× next, with its coins (' + rg.join(' ').replace(/\s+/g, ' ') + ')' + tag);
    await tap(page.locator('.psg-speed .fc2', { hasText: '1.25×' }));
    await listen(true);
    check(await page.evaluate(() => window.shanlu.state.psg.minRate === 1.25) && /counts for the 1\.25× rung/.test(await page.locator('.psg-card .rung-t').innerText()), 'playing at 1.25× makes this try count for the 1.25× rung' + tag);
    await tap(page.locator('.psg-play .btn', { hasText: 'Answer the questions' }));
    await answerAll();
    t = await page.locator('.psg-card').innerText();
    check(new RegExp('\\+' + (nq * 2 + 10) + ' coins').test(t) && /1\.25× rung: \+10/.test(t), 'all right at 1.25× pays the 1.25× rung: 2 a right answer + 10 (' + (/\+\d+ coins[^\n]*/.exec(t) || [''])[0] + ')' + tag);
    const pp = await page.evaluate(() => { const pr = JSON.parse(localStorage.getItem('shanlu-person') || '{}').prefs; return { sp: pr.psgSpeed && pr.psgSpeed.v, r: pr['psg.p1-family'] && pr['psg.p1-family'].v.r }; });
    check(pp.sp === 1.25 && pp.r === 1.25, 'the chosen speed and the cleared rung are saved with the person' + tag);
    // a rung is paid once; a slower listen keeps this try below the next rung
    await tap(page.locator('.psg-ansb .btn', { hasText: 'Listen and answer again' }));
    check(await page.locator('.psg-card .rung.got').count() === 3 && await page.locator('.psg-speed .fc2.on').innerText() === '1.25×', 'three rungs are cleared now, and the speed is remembered' + tag);
    await page.evaluate(() => window.shanlu.psgSetSpeed(0.8));
    await listen(true);
    check(await page.evaluate(() => window.shanlu.state.psg.minRate === 0.8) && /cannot climb past your 1\.25× rung/.test(await page.locator('.psg-card .rung-t').innerText()), 'a slower listen is remembered for this try, and the ladder says it cannot climb' + tag);
    // 1.5×: the last rung, +15 coins, and the 1.5× club
    await page.evaluate(() => window.shanlu.psgOpen('p1-family')); await page.evaluate(() => window.shanlu.psgSetSpeed(1.5));
    await listen(true);
    await tap(page.locator('.psg-play .btn', { hasText: 'Answer the questions' }));
    await answerAll();
    t = await page.locator('.psg-card').innerText();
    check(new RegExp('\\+' + (nq * 2 + 15) + ' coins').test(t) && /1\.5× rung: \+15/.test(t), 'all right at 1.5× pays the 1.5× rung: 2 a right answer + 15 (' + (/\+\d+ coins[^\n]*/.exec(t) || [''])[0] + ')' + tag);
    check(await page.evaluate(() => window.shanlu.achMetrics().rung15 === 1), 'the 1.5× club counts the passage' + tag);
    await page.evaluate(() => window.shanlu.psgSetSpeed(1));
    await page.evaluate(() => window.shanlu.psgSetSpeed(1));
    // a question whose answer needs two lines shows both and plays both (p1-fruit Q1: the apples are in line 1, the buying in line 5)
    await page.evaluate(() => window.shanlu.pathStart('h1.l.p1-fruit')); await page.waitForSelector('.psg-card');
    await listen(true);
    await tap(page.locator('.psg-play .btn', { hasText: 'Answer the questions' }));
    await page.evaluate(() => { const a = window.shanlu; const g = a.state.psg; const p = window.SHANLU_PASSAGES[1].find(x => x.id === 'p1-fruit'); a.setState({ psg: Object.assign({}, g, { list: [{ t: 'mc', k: 'q', q: p.qs[0], ord: [0, 1, 2, 3] }].concat(g.list.slice(1)) }) }); });
    await tap(page.locator('.psg-opts .opt').nth(0));
    const two = await page.locator('.psg-ans .psg-ansl').allInnerTexts();
    check(two.length === 2 && /苹果多少钱/.test(two[0]) && /我买五个/.test(two[1]) && await page.locator('.psg-ansb .btn', { hasText: 'Hear those lines' }).count() === 1, 'an answer that needs two lines shows both (' + two.join(' / ').replace(/\s+/g, ' ') + ')' + tag);
    check(errors.length === 0, 'no page errors' + tag + ' ' + errors.join(' | '));
    await ctx.close();
  }
  await browser.close(); server.close();
  console.log(failures ? failures + ' failed' : 'passage tests passed');
  process.exit(failures ? 1 : 0);
})();
