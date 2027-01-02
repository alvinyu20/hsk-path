/* Browser test for free writing in the HSK 4, 5 and 6 mock exams (10 Dec): with an AI the writing section is a picture sentence (HSK 4) or a
 * four-picture story (HSK 5) and an essay, typed, then marked; the app turns the AI's evidence into points (quotes not in the text are dropped,
 * a sentence without the given word gets 0, a short essay is scaled down), shows each correction and a model answer, and the marked writing
 * counts toward the pass. The full exam runs listening, reading, then writing, out of 300. Without an AI it stays the old practice.
 * The AI is faked with window.SHANLU_GRADE_FAKE. Pending items are served by building a copy of the exam bank with them in (EXAM_OUT).
 * Usage: NODE_PATH=$(npm root -g) node tools/smoke-test-exam-writing.js */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { chromium } = require('./pw');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const tap = async (loc) => { await loc.evaluate(e => e.scrollIntoView({ block: 'center' })); await loc.click(); };
const bank = (lv) => {
  const tmp = path.join(os.tmpdir(), 'shanlu-exam' + lv + '-' + process.pid + '.js');
  execFileSync('python3', ['-W', 'ignore', path.join(root, 'tools', 'build-exam.py')], { cwd: root, env: Object.assign({}, process.env, { SHANLU_PENDING: '1', EXAM_OUT: tmp, LEVEL: String(lv) }), stdio: 'pipe' });
  const t = fs.readFileSync(tmp, 'utf8'); fs.unlinkSync(tmp); return t;
};
// the fake marker: every sentence gets one mistake quoting its first two characters (big for item 1); a long text gets content 8, range 6,
// one small real mistake and one whose quote is not in the text (it must be dropped)
const FAKE = () => {
  window.SHANLU_GRADE_CALLS = [];
  window.SHANLU_GRADE_FAIL = 0;
  window.SHANLU_GRADE_FAKE = async (system, user) => {
    window.SHANLU_GRADE_CALLS.push({ system, user });
    await new Promise(r => setTimeout(r, 400));
    if (window.SHANLU_GRADE_FAIL > 0) { window.SHANLU_GRADE_FAIL--; throw new Error('Alibaba had a problem (500).'); }
    if (/For each item/.test(system)) {
      const items = user.split('\n').map((l, i) => { const s = l.replace(/^.*Sentence: /, ''); return { n: i + 1, uses_word: true, fits: true, errors: [{ quote: s.slice(0, 2), fix: '改', why: 'a test mistake', major: i === 0 }], better: s }; });
      return { items };
    }
    return { content: 8, content_why: 'It answers the task.', range: 6, errors: [{ quote: user.slice(0, 3), fix: '改', why: 'a small slip', major: false }, { quote: '这句话不在里面', fix: 'x', why: 'not there', major: true }], note: 'Use more linking words.', better: user + '。' };
  };
};
const ESSAY = '我的周末一般过得很轻松。星期六早上，我常常去公园跑步，然后和朋友一起吃午饭。下午我会在家里看书或者看电影。星期天我打扫房间，还给父母打电话。我觉得周末最好不要安排太多事情，应该好好休息。';
const STORY = '小明的闹钟坏了，早上没有响。他醒来的时候，已经八点多了。他急忙穿好衣服，连早饭也没吃，就打了一辆出租车去学校。可是路上堵车，到学校的时候第一节课已经开始了。从那以后，他每天晚上都检查闹钟。';
(async () => {
  const banks = { 4: bank(4), 5: bank(5), 6: bank(6) };
  const E4 = JSON.parse(banks[4].slice(banks[4].indexOf('{'), banks[4].lastIndexOf('}') + 1));
  check(E4.W3.length >= 10 && E4.W4.length >= 6 && E4.meta.free && E4.W3.every(e => e.model.includes(e.word) && e.py && e.wpy), 'the HSK 4 bank has picture sentences with the word in the model answer, and essays (' + E4.W3.length + ' + ' + E4.W4.length + ')');
  await new Promise(r => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const open = async (lv, vp, withAi) => {
    const ctx = await browser.newContext({ viewport: vp || { width: 1200, height: 900 } });
    await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; try { localStorage.setItem('shanlu-passed', JSON.stringify({ 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 })); } catch (e) {} });
    if (withAi !== false) await ctx.addInitScript(FAKE);
    const page = await ctx.newPage(); const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.route(new RegExp('/data/hsk' + lv + '-exam\\.js'), (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: banks[lv] }));
    await page.goto(site + '?level=' + lv); await page.waitForSelector('.app'); await page.waitForTimeout(300);
    await page.evaluate(() => window.shanlu.go('exam'));
    await page.waitForSelector('.exres, .lob, button');
    return { ctx, page, errors };
  };
  const write = async (page, text) => { const ta = page.locator('#ex-write'); await ta.fill(text); };

  // ---- HSK 4: writing on its own ----
  {
    const { ctx, page, errors } = await open(4);
    const btn = page.locator('button', { hasText: 'Writing only' });
    check(await btn.count() === 1, 'with an AI the HSK 4 exam page offers "Writing only"');
    await tap(btn);
    await page.waitForSelector('#ex-write');
    const qs = await page.evaluate(() => window.shanlu.state.exm.qs.map(q => ({ kind: q.kind, word: q.word, min: q.min })));
    check(qs.length === 6 && qs.slice(0, 5).every(q => q.kind === 'wsent') && qs[5].kind === 'wessay' && qs[5].min === 80, 'a sitting is five picture sentences and an essay of at least 80 characters');
    check(await page.locator('.fw-word b').innerText() === qs[0].word && await page.locator('.ex-pic-photo img, .ex-pic').count() >= 1, 'the sentence task shows its picture and the word to use');
    check(await page.evaluate(() => localStorage.getItem('shanlu-wmark')) === '1', 'level.js is told that writing can be marked');
    for (let i = 0; i < 5; i++) {
      await page.evaluate((i) => window.shanlu.exGo(i), i);
      await page.waitForTimeout(50);
      await write(page, i === 1 ? '我今天很高兴。' : '我们' + qs[i].word + '了很多次，感觉很好。');
    }
    await page.evaluate(() => window.shanlu.exGo(5)); await page.waitForTimeout(50);
    check(await page.locator('.fw-topic .zh').first().innerText() !== '', 'the essay shows its topic and task');
    await write(page, ESSAY.slice(0, 40));
    check(/^3\d characters · at least 80$/.test(await page.locator('.fw-count').innerText()) && await page.locator('.fw-count.ok').count() === 0, 'the character count (Chinese characters only) shows against the minimum');
    await write(page, ESSAY);
    check(await page.locator('.fw-count.ok').count() === 1, 'the count turns green at the minimum');
    await tap(page.locator('.exrun button', { hasText: 'Submit writing' }));
    await page.waitForSelector('.fw-mark');
    check(await page.locator('.fw-mark h2').innerText() === 'Marking your writing', 'a marking screen shows while the AI reads');
    await page.waitForSelector('.fw-res', { timeout: 10000 });
    const calls = await page.evaluate(() => window.SHANLU_GRADE_CALLS.length);
    check(calls === 2, 'the five sentences go in one call and the essay in another (' + calls + ')');
    const st = await page.evaluate(() => { const m = window.shanlu.state.exm; return { w: m.results.writing, marks: Object.values(m.marks).map(k => ({ pts: k.pts, max: k.max, errs: (k.errs || []).length })), last: window.shanlu.state.exams.slice(-1)[0] }; });
    check(st.marks[0].pts === 7 && st.marks[1].pts === 0 && st.marks[2].pts === 9, 'sentences: a big mistake costs 3, a small one 1, no given word scores 0 (' + st.marks.slice(0, 5).map(k => k.pts).join(' ') + ')');
    check(st.marks[5].pts === 41 && st.marks[5].errs === 1, 'the essay scores 41 of 50, and the mistake quoting words not in the text is dropped');
    check(st.w.correct === 75 && st.w.total === 100 && st.last.mode === 'writing' && st.last.w === 75 && st.last.wm === 1, 'the section is 75 of 100 and saved as marked writing');
    check(await page.locator('.fwr').count() === 6 && await page.locator('.fwr-errs li').count() >= 5 && await page.locator('.fwr-model').count() === 6, 'each task shows its mark, the corrections and a model answer');
    check(/does not use/.test(await page.locator('.fwr').nth(1).innerText()), 'the sentence without the word says so');
    check(await page.locator('.ex-sc', { hasText: 'Writing' }).count() === 1 && /75 \/ 100/.test(await page.locator('.ex-sc').first().innerText()), 'the result shows writing out of 100');
    // the pass rule from HSK 4: writing counts while an AI can mark it
    const rule = await page.evaluate(() => {
      const L = window.ShanluLevel, lr = { mode: 'full', l: 40, r: 36, lt: 45, rt: 40 }, w = (n) => ({ mode: 'writing', w: n, wt: 100, wm: 1 });
      const a = { noW: L.passedList([lr], 4), withW: L.passedList([lr, w(85)], 4), lowW: L.passedList([lr, w(70)], 4), hsk3: L.passedList([lr], 3), noLevel: L.passedList([lr]) };
      localStorage.setItem('shanlu-wmark', '0'); a.noAi = L.passedList([lr], 4); localStorage.setItem('shanlu-wmark', '1');
      return a;
    });
    check(!rule.noW && rule.withW && !rule.lowW && rule.hsk3 && rule.noLevel && rule.noAi, 'HSK 4 needs 80% writing too when it can be marked; HSK 3, and anyone without an AI, still pass on listening and reading ' + JSON.stringify(rule));
    // passing writing after listening and reading were passed opens HSK 5
    await page.evaluate(() => { const s = window.shanlu; s.setState({ exams: s.state.exams.concat([{ at: Date.now(), mode: 'full', l: 44, r: 39, lt: 45, rt: 40 }]) }); });
    await page.evaluate(() => { window.SHANLU_GRADE_FAKE = async (sys, user) => (/For each item/.test(sys) ? { items: user.split('\n').map((l, i) => ({ n: i + 1, uses_word: true, fits: true, errors: [], better: '' })) } : { content: 9, range: 7, errors: [], note: '' }); });
    await page.evaluate(() => { localStorage.removeItem('shanlu-passed'); localStorage.setItem('shanlu-passed', JSON.stringify({ 1: 1, 2: 1, 3: 1 })); });
    await tap(page.locator('button', { hasText: 'Try another exam' }));
    await page.waitForSelector('#ex-write');
    const q2 = await page.evaluate(() => window.shanlu.state.exm.qs.map(q => q.word || ''));
    for (let i = 0; i < 6; i++) { await page.evaluate((i) => window.shanlu.exGo(i), i); await page.waitForTimeout(40); await write(page, i < 5 ? '我们' + q2[i] + '了很多次，感觉很好。' : ESSAY); }
    await tap(page.locator('.exrun button', { hasText: 'Submit writing' }));
    await page.waitForSelector('.fw-res', { timeout: 10000 });
    const after = await page.evaluate(() => ({ w: window.shanlu.state.exm.results.writing.correct, passed: window.ShanluLevel.levelPassed(4), unlock: !!document.querySelector('.exres .reward') }));
    check(after.w >= 80 && after.passed && after.unlock, 'writing at ' + after.w + '% with listening and reading already passed passes HSK 4 and shows the unlock');
    check(errors.length === 0, 'no page errors (HSK 4 writing)' + (errors.length ? ': ' + errors.join(' / ') : ''));
    await ctx.close();
  }

  // ---- HSK 5: the full exam runs listening, reading, writing; the marking can fail and be tried again ----
  {
    const { ctx, page, errors } = await open(5);
    await tap(page.locator('button', { hasText: 'Start the full exam' }));
    await page.waitForSelector('.exrun');
    const submitAll = async (label) => { await page.evaluate(() => window.shanlu.exSubmit(true)); };
    await submitAll(); await page.waitForSelector('.lob h2');
    check(await page.locator('.lob h2').innerText() === 'Listening is done', 'after listening comes the break');
    await tap(page.locator('.lob button', { hasText: 'Start Reading' }));
    await page.waitForSelector('.exrun'); await submitAll(); await page.waitForSelector('.lob h2');
    check(await page.locator('.lob h2').innerText() === 'Reading is done' && /Writing, 2 tasks, 40 min/.test(await page.locator('.lob p').innerText()), 'after reading comes a second break, then writing');
    await tap(page.locator('.lob button', { hasText: 'Start Writing' }));
    await page.waitForSelector('#ex-write');
    check(await page.locator('.fw-pics .fw-pic').count() === 4 && await page.locator('.fw-pics img').count() === 4, 'the HSK 5 story shows its four pictures');
    await write(page, STORY);
    await page.evaluate(() => window.shanlu.exGo(1)); await page.waitForTimeout(50);
    await write(page, ESSAY);   // 90 characters of the 150 asked: scaled down
    await page.evaluate(() => { window.SHANLU_GRADE_FAIL = 1; });
    await tap(page.locator('.exrun button', { hasText: 'Submit writing' }));
    await page.waitForSelector('text=The marking did not work', { timeout: 10000 });
    check(await page.locator('button', { hasText: 'Finish without writing' }).count() === 1, 'a failed marking can be tried again, or the exam finished without writing');
    await tap(page.locator('button', { hasText: 'Try again' }));
    await page.waitForSelector('.fw-res', { timeout: 10000 });
    const r = await page.evaluate(() => { const m = window.shanlu.state.exm; return { pts: Object.values(m.marks).map(k => k.pts), last: window.shanlu.state.exams.slice(-1)[0], total: document.querySelector('.ex-total b').textContent }; });
    const ess = Math.round(60 * (0.4 * 0.8 + 0.4 * 0.95 + 0.2 * 0.6) * (Math.min(1, ESSAY.match(/[一-鿿]/g).length / 150)));
    check(r.pts[0] === 33 && r.pts[1] === ess, 'the story scores 33 of 40 and the short essay is scaled down to ' + ess + ' of 60 (' + r.pts.join(', ') + ')');
    check(r.last.mode === 'full' && r.last.wm === 1 && r.last.w === 33 + ess && r.last.l != null && r.last.r != null && / \/ 300$/.test(r.total), 'the full exam is saved with all three sections, out of 300 (' + r.total + ')');
    check(errors.length === 0, 'no page errors (HSK 5 full exam)' + (errors.length ? ': ' + errors.join(' / ') : ''));
    await ctx.close();
  }

  // ---- HSK 6 (1 Jan 2027): a practical text and an essay of at least 300 characters, on a phone ----
  {
    const { ctx, page, errors } = await open(6, { width: 390, height: 763 });
    await tap(page.locator('button', { hasText: 'Writing only' }));
    await page.waitForSelector('#ex-write');
    const qs = await page.evaluate(() => window.shanlu.state.exm.qs.map(q => ({ kind: q.kind, prac: !!q.prac, min: q.min, pts: q.pts, model: q.model })));
    check(qs.length === 2 && qs.every(q => q.kind === 'wessay') && qs[0].prac && !qs[1].prac && qs[0].min === 150 && qs[1].min === 300 && qs[0].pts === 40 && qs[1].pts === 60, 'HSK 6 writing is a practical text (150 characters, 40 points) and an essay (300, 60 points)');
    await write(page, qs[0].model);
    await page.evaluate(() => window.shanlu.exGo(1)); await page.waitForTimeout(50);
    await write(page, qs[1].model);
    check(await page.locator('.fw-count.ok').count() === 1 && !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'a model essay is long enough, and nothing sticks out on a phone');
    await tap(page.locator('.exrun button', { hasText: 'Submit writing' }));
    await page.waitForSelector('.fw-res', { timeout: 10000 });
    const r = await page.evaluate(() => ({ calls: window.SHANLU_GRADE_CALLS.map(c => c.system), pts: Object.values(window.shanlu.state.exm.marks).map(k => k.pts) }));
    check(r.calls.length === 2 && r.calls.every(c => /HSK 6/.test(c)) && r.calls.filter(c => /a practical text/.test(c)).length === 1, 'both texts go to the marker as HSK 6, one of them as a practical text');
    check(r.pts[0] === 33 && r.pts[1] === 50, 'the points come out of 40 and 60 (' + r.pts.join(', ') + ')');
    await page.screenshot({ path: path.join(os.tmpdir(), 'exam-writing-hsk6.png'), fullPage: true });
    check(errors.length === 0, 'no page errors (HSK 6 writing)' + (errors.length ? ': ' + errors.join(' / ') : ''));
    await ctx.close();
  }

  // ---- a phone: the writing screen fits ----
  {
    const { ctx, page, errors } = await open(4, { width: 390, height: 763 });
    await tap(page.locator('button', { hasText: 'Writing only' }));
    await page.waitForSelector('#ex-write');
    const box = await page.evaluate(() => { const t = document.querySelector('#ex-write').getBoundingClientRect(); return { w: t.width, over: document.documentElement.scrollWidth > window.innerWidth + 1 }; });
    check(box.w > 300 && !box.over, 'on a phone the answer box is full width and nothing sticks out (' + Math.round(box.w) + 'px)');
    await page.screenshot({ path: path.join(os.tmpdir(), 'exam-writing-phone.png') });
    check(errors.length === 0, 'no page errors (phone)' + (errors.length ? ': ' + errors.join(' / ') : ''));
    await ctx.close();
  }

  // ---- without an AI: the old practice, and listening + reading still decide the pass ----
  {
    const { ctx, page, errors } = await open(4, null, false);
    check(await page.locator('button', { hasText: 'Writing practice' }).count() === 1, 'without an AI the page offers Writing practice');
    await tap(page.locator('button', { hasText: 'Writing practice' }));
    await page.waitForSelector('.exrun');
    const kinds = await page.evaluate(() => [...new Set(window.shanlu.state.exm.qs.map(q => q.kind))].join(','));
    check(kinds === 'order,type' && await page.evaluate(() => localStorage.getItem('shanlu-wmark')) === '0', 'it is the tap-and-type practice, and level.js is told writing cannot be marked');
    check(errors.length === 0, 'no page errors (no AI)' + (errors.length ? ': ' + errors.join(' / ') : ''));
    await ctx.close();
  }
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' failed'); process.exit(1); }
  console.log('exam free writing test passed');
})().catch(e => { console.log('crashed', e); process.exit(1); });
