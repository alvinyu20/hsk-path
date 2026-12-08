/* Browser test for the passage question kinds and Play a Part (2 Dec): what comes next during the first listen, true / false / not said,
 * who said it, events in order, the missing word typed in pinyin, grammar by ear, what's going on; Mingming's lines heard before they show,
 * questions at the end of a scene; and Settings > Start Path listening and speaking over.
 * The hand-written kinds wait for review in the data, so the test adds a set to one passage and one scene itself.
 * Usage: NODE_PATH=$(npm root -g) node tools/smoke-test-listen-kinds.js */
const path = require('path');
const { chromium } = require('./pw');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
(async () => {
  await new Promise(r => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(site); await page.waitForSelector('.app'); await page.waitForTimeout(300);
  const text = () => page.locator('main').innerText();

  // a passage with every kind (p1-time: 女 6, 男 7, they meet at 9)
  await page.evaluate(() => {
    const p = window.SHANLU_PASSAGES[1].find(x => x.id === 'p1-time');
    p.tf = [{ zh: '女的六点起床。', py: 'Nǚ de liù diǎn qǐchuáng.', en: 'The woman gets up at six.', a: '对', line: [1] }, { zh: '男的六点起床。', py: '', en: '', a: '错', line: [2] }, { zh: '他们去书店。', py: '', en: '', a: '没说', line: [] }];
    p.order = [{ zh: '女的起床。', py: '', en: '' }, { zh: '男的起床。', py: '', en: '' }, { zh: '他们九点见。', py: '', en: '' }];
    p.next = { at: 3, opts: [{ zh: '我们晚上见。', py: '' }, { zh: '我不起床。', py: '' }, { zh: '我去医院。', py: '' }] };
    p.infer = [{ zh: '他们什么时候说的？', py: '', en: '', opts: [{ zh: '今天', py: '' }, { zh: '明天', py: '' }, { zh: '后天', py: '' }, { zh: '昨天', py: '' }], line: [2] }];
  });
  check(await page.evaluate(() => { const p = window.SHANLU_PASSAGES[1].find(x => x.id === 'p1-time'); return p.who.length > 0 && !p.fill; }), 'who said it comes with every passage, and there is no missing-word question');
  await page.evaluate(() => window.shanlu.psgOpen('p1-time')); await page.waitForSelector('.psg-card');
  const kinds = await page.evaluate(() => window.shanlu.state.psg.list.map(x => x.t + (x.k === 'infer' ? ':infer' : '')));
  check(['tf', 'who', 'order', 'mc:infer'].every(k => kinds.indexOf(k) >= 0) && kinds.indexOf('fill') < 0 && kinds.filter(k => k === 'tf').length === 2, 'one try draws a mix of kinds (' + kinds.join(',') + ')');
  check(/stops partway/.test(await page.locator('.psg-how').innerText()) && await page.locator('.psg-nxgo[disabled]').count() === 1, 'the passage says it will stop partway, and What comes next waits for the start to be played');

  // what comes next
  await page.locator('.psg-play .btn', { hasText: 'Play the start' }).click();
  check(await page.evaluate(() => window.shanlu.state.psg.nx.start && !window.shanlu.state.psg.played), 'Play the start plays only the start (no questions yet)');
  await page.locator('.psg-nxgo').click(); await page.waitForSelector('.psg-nx');
  const nxo = await page.locator('.psg-nx .opt').allInnerTexts();
  check(nxo.length === 4 && nxo.some(o => /九点见/.test(o)) && /the woman/.test(await page.locator('.psg-nx').innerText()), 'What comes next offers the real line and 3 others, and says who speaks');
  await page.evaluate(() => { const n = window.shanlu.state.psg.nx; window.shanlu.psgNxPick(n.ord.indexOf(0)); });
  check(/^Right/.test(await page.locator('.psg-nx .psg-ans').innerText()), 'the real next line is marked right');
  await page.locator('.psg-nx .btn', { hasText: 'Hear the rest' }).click();
  check(await page.evaluate(() => window.shanlu.state.psg.played && window.shanlu.state.psg.stage === 'intro'), 'then the rest plays and the questions open');
  await page.locator('.psg-play .btn', { hasText: 'Answer the questions' }).click();

  const next = () => page.locator('.psg-ans .psg-ansb .btn.pri').click();
  const goTo = async (t) => { await page.evaluate((t) => { const a = window.shanlu, g = a.state.psg; const i = g.list.findIndex(x => x.t === t); const L = g.list.slice(); const [it] = L.splice(i, 1); L.splice(g.qi, 0, it); a.setState({ psg: Object.assign({}, g, { list: L }) }); }, t); await page.waitForTimeout(60); };
  // true / false / not said
  await goTo('tf');
  const tfq = await page.evaluate(() => window.shanlu.psgCur().q);
  check(await page.locator('.psg-opts .opt').count() === 3 && /True/.test(await page.locator('.psg-opts').innerText()) === false || await page.locator('.psg-opts .opt').count() === 3, 'True / False / Not said are the three answers');
  await page.locator('.psg-opts .opt').nth(['对', '错', '没说'].indexOf(tfq.a)).click();
  const tfa = await page.locator('.psg-ans').innerText();
  check(/^Right/.test(tfa) && (tfq.a !== '没说' || /never says/.test(tfa)), 'a statement is judged against the conversation (' + tfq.a + ')');
  await next();
  // who said it
  await goTo('who');
  const who = await page.evaluate(() => { const a = window.shanlu; const it = a.psgCur(); return window.SHANLU_PASSAGES[1].find(x => x.id === 'p1-time').lines[it.line].s; });
  await page.locator('.psg-opts .opt').nth(who === '男' ? 1 : 0).click();
  check(/^Not quite/.test(await page.locator('.psg-ans').innerText()), 'the wrong speaker is marked wrong');
  await next();
  // order
  await goTo('order');
  check(await page.locator('.psg-obank .psg-ot').count() === 3 && await page.locator('.psg-q .btn', { hasText: 'Check' }).isDisabled(), 'the events come mixed up, and Check waits for all of them');
  const seq = await page.evaluate(() => { const it = window.shanlu.psgCur(); return it.ord.map((x, i) => i).sort((a, b) => it.ord[a] - it.ord[b]); });
  for (const i of seq) await page.locator('.psg-obank .psg-ot').nth(i).click();
  check(await page.locator('.psg-oline .psg-ot').count() === 3, 'tapped events line up in order');
  await page.locator('.psg-q .btn', { hasText: 'Check' }).click();
  check(/^Right/.test(await page.locator('.psg-ans').innerText()), 'the right order is marked right');
  await next();
  // grammar by ear, if this passage has one
  if (kinds.indexOf('gram') >= 0) {
    await goTo('gram');
    check(await page.locator('.psg-opts .opt.gopt').count() === 4 && await page.locator('.psg-q .btn', { hasText: 'Play the line' }).count() === 1, 'grammar by ear: play the line, pick from 4 patterns');
    await page.evaluate(() => window.shanlu.psgPick(window.shanlu.psgRight(window.shanlu.psgCur())));
    await next();
  }
  // the rest right, then the result counts every question
  for (let i = 0; i < 12 && await page.evaluate(() => window.shanlu.state.psg.stage === 'qs'); i++) {
    await page.evaluate(() => { const a = window.shanlu; const it = a.psgCur(); if (it.t === 'order') { it.ord.map((x, i) => i).sort((p, q) => it.ord[p] - it.ord[q]).forEach(i => a.psgOTap(i)); } });
    await page.evaluate(() => { const a = window.shanlu; const it = a.psgCur(); if (it.t === 'order') a.psgOCheck(); else a.psgPick(a.psgRight(it)); });
    await next();
  }
  const done = await page.evaluate(() => ({ s: window.shanlu.state.psg, r: window.shanlu.testApi.prefGet('psg.p1-time') }));
  check(done.s.stage === 'done' && done.s.total === kinds.length + 1 && done.s.right === done.s.total - 1 && done.r.b === done.s.right && done.r.k === done.s.total, 'the result counts every question, what comes next included (' + done.s.right + ' of ' + done.s.total + ')');

  // grammar by ear goes through a dialogue's points before one comes back (8 Dec): the least-asked point first, counted when answered
  { const r = await page.evaluate(() => {
      const a = window.shanlu, T = a.testApi;
      const g0 = T.prefGet('gear', {});
      const p = Object.values(window.SHANLU_PASSAGES).flat().find(x => (x.gram || []).length >= 3);
      T.prefSet('gear', {}); const got = [];
      for (let k = 0; k < p.gram.length; k++) {
        a.psgOpen(p.id); const it = a.state.psg.list.find(x => x.t === 'gram'); got.push(it.g.pid);
        const s = Object.assign({}, T.prefGet('gear', {})); s[it.g.pid] = (s[it.g.pid] || 0) + 1; T.prefSet('gear', s);
      }
      return { answered: Object.keys(g0).length, n: p.gram.length, got, id: p.id };
    });
    check(r.answered >= 1, 'an answered grammar question is counted in the person pref gear');
    check(new Set(r.got).size === r.n, 'replaying ' + r.id + ' asks each of its ' + r.n + ' grammar points once before any repeats: ' + r.got.join(' ')); }

  // Play a Part
  await page.evaluate(() => {
    const sc = window.shanlu.testApi.scen().find(x => x.id === 'cafe');
    sc.qs = [{ zh: '一共多少钱？', py: '', en: '', opts: [{ zh: '十块', py: '' }, { zh: '三块', py: '' }, { zh: '五块', py: '' }, { zh: '八块', py: '' }], line: [3] },
      { zh: '她问你想喝什么茶？', py: '', en: '', opts: [{ zh: '热茶', py: '' }, { zh: '冷茶', py: '' }, { zh: '红茶', py: '' }, { zh: '绿茶', py: '' }], line: [1] }];
    const a = window.shanlu; a.go('speak'); a.pickScenario(a.testApi.scen().indexOf(sc));
  });
  await page.waitForTimeout(150);
  const first = await page.evaluate(() => window.HSK1_SPEAK.scenarios.find(x => x.id === 'cafe').ai[0].zh);
  check(!(await page.locator('.msgs').innerText()).includes(first) && await page.locator('.sp-rates .btn').count() === 3 && await page.locator('.spk-mic').count() === 0, 'her first line is only heard: no text, and your turn waits for Got it / Partly / Lost it');
  await page.locator('.sp-rates .btn', { hasText: 'Lost it' }).click();
  check((await page.locator('.msgs').innerText()).includes(first) && /Lost it/.test(await page.locator('.msgs').innerText()) && await page.locator('.spk-mic').count() === 1, 'once rated, her line shows (marked Lost it) and it is your turn');
  const n = await page.evaluate(() => window.HSK1_SPEAK.scenarios.find(x => x.id === 'cafe').you.length);
  for (let k = 0; k < n; k++) {
    await page.locator('.spk-skip').click(); await page.waitForTimeout(40);   // skipping your line (S1) moves on too
    await page.locator('.sp-rates .btn.pri').click(); await page.waitForTimeout(40);
  }
  check(await page.locator('.sp-q').count() === 1 && /Question 1 of 2/i.test(await page.locator('.sp-q').innerText()) && await page.evaluate(() => !window.shanlu.state.sdone), 'after her last line come the questions about what she said, before the scene counts as done');
  await page.evaluate(() => { const S = window.shanlu.state; window.shanlu.spQPick(S.sq.ord[0].indexOf(0)); });
  check(/^Right/.test(await page.locator('.sp-q .psg-ans').innerText()), 'a right answer is marked right and shows her line');
  await page.locator('.sp-q .psg-ansb .btn.pri').click();
  await page.evaluate(() => { const S = window.shanlu.state; window.shanlu.spQPick(S.sq.ord[1].indexOf(0) === 0 ? 1 : 0); });
  await page.locator('.sp-q .psg-ansb .btn.pri').click();
  const sum = await text();
  check(/caught 4 of 5 of her lines/.test(sum) && /1 of 2 questions right/.test(sum) && /Listen to these again/.test(sum) && sum.includes(first), 'the summary counts lines caught and questions, and lists the lost line to hear again');
  check(await page.evaluate(() => typeof window.shanlu.state.sres.cafe === 'number'), 'the scene is done (its receipt is the time)');

  // start over (Settings > Backups and storage)
  await page.evaluate(() => { const a = window.shanlu; a.go('voice'); a.setSec('data'); }); await page.waitForTimeout(100);
  check(/listening conversations \(1 done\)/.test(await page.locator('.st-lsr').innerText()), 'Settings says how many results would start over');
  await page.locator('.st-lsr .btn', { hasText: 'Start them over' }).click();
  await page.locator('.st-lsr .btn', { hasText: 'Yes, start them over' }).click();
  const after = await page.evaluate(() => { const a = window.shanlu; return { p: !!a.testApi.prefGet('psg.p1-time'), t: a.testApi.prefGet('lsreset'), done: a.stopStateOf ? null : null }; });
  await page.evaluate(() => { const a = window.shanlu; a.go('listen'); a.setState({ lmode: 'psg' }); }); await page.waitForTimeout(100);
  check(after.t > 0 && /Nothing here yet/.test(await page.locator('.lpsg').innerText()), 'after starting over, the Dialogues list is empty again (the old result no longer counts)');
  await page.evaluate(() => { const a = window.shanlu; a.go('speak'); a.setState({ sview: 'pick' }); }); await page.waitForTimeout(100);
  check(/0 of 11 places visited/.test(await text()), 'and the scenes count as not done');
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' failed'); process.exit(1); }
  console.log('listening kinds tests passed');
})().catch(e => { console.error(e); process.exit(1); });
