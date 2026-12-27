/* Browser test: Write it in Grammar review (GR3) works without an AI.
 * With no AI set up, Write it still comes up: an empty box shows the model answer, a sentence without the pattern is marked wrong at once,
 * the model answer itself is marked right at once, and anything else opens "Check it yourself" (Mine works / Not quite), which records the point's
 * writing memory. Say it (a fake speech recogniser) puts the words heard into the box.
 * Usage: node tools/smoke-test-write-it.js   (needs Playwright) */
const path = require('path');
const { chromium } = require('./pw');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

const startState = () => {
  try { if (!localStorage.getItem('shanlu-passed')) localStorage.setItem('shanlu-passed', JSON.stringify({ 1: 1, 2: 1 })); } catch (e) {}
  window.SHANLU_MUTE_SFX = true;
  // a fake speech recogniser: hears one sentence, then stops
  window.webkitSpeechRecognition = class {
    start() { setTimeout(() => { if (this.onresult) this.onresult({ results: [Object.assign([{ transcript: window.SAY_TEXT || '' }], { isFinal: true })] }); setTimeout(() => { if (this.onend) this.onend(); }, 30); }, 30); }
    stop() { if (this.onend) this.onend(); }
  };
};

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  await ctx.addInitScript(startState);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(url + '?level=3'); await page.waitForSelector('.app');
  // one point (把) open and well recognised, so Grammar review asks to write it
  const pt = await page.evaluate(() => {
    const a = window.shanlu; const G = window.HSK3_GRAMMAR; const p = G.points.find(x => x.id === 'g3-1');
    a.setState({ gres: { [p.lesson]: 100 } });
    for (let i = 0; i < 4; i++) a.gptRecord('g3-1', 'r', true, 'easy');
    return { lesson: p.lesson, write: p.write };
  });
  check(pt.write.length >= 3, 'g3-1 has write prompts');
  const openWrite = async () => page.evaluate(() => {
    const a = window.shanlu;
    for (let i = 0; i < 60; i++) { a.startGrammarReview(true); const k = (a.quizQs || []).findIndex(q => q.type === 'write'); if (k >= 0) { a.setState({ qi: k }); return true; } }
    return false;
  });
  check(await openWrite(), 'Write it comes up with no AI set up');
  await page.waitForSelector('.q-card');
  check(await page.evaluate(() => { const q = window.shanlu.quizQs[window.shanlu.state.qi]; return document.querySelector('.q-prompt').textContent.indexOf('Use: ' + q.gtitle) > 0; }), 'the question says which pattern to use');
  check(/Show the answer/.test(await page.textContent('.scr-quiz .btn.pri.big')), 'an empty box offers "Show the answer"');
  check(await page.isVisible('.wr-note'), 'it says you check it yourself');

  // a sentence without the pattern: wrong straight away
  await page.fill('#answer-input', '我很好。');
  await page.click('.scr-quiz .btn.pri.big');
  await page.waitForSelector('.fb.bad');
  check(/needs 把/.test(await page.textContent('.fb')), 'a sentence without 把 is marked wrong at once, naming the pattern');
  check(/我很好/.test(await page.textContent('.fb-mine')), 'the wrong answer shows what you wrote (Yours)');

  // the model answer: right straight away
  check(await openWrite(), 'another Write it');
  const model = await page.evaluate(() => window.shanlu.quizQs[window.shanlu.state.qi].model);
  await page.fill('#answer-input', model);
  await page.click('.scr-quiz .btn.pri.big');
  await page.waitForSelector('.fb.good');
  check(true, 'the model answer is marked right at once');

  // something else with 把: check it yourself, Mine works
  check(await openWrite(), 'a third Write it');
  const before = await page.evaluate(() => (window.shanlu.state.gpt['g3-1'] || {}).wok || 0);
  await page.fill('#answer-input', '请把那个杯子给我。');
  await page.click('.scr-quiz .btn.pri.big');
  await page.waitForSelector('.wr-self');
  const selfText = await page.textContent('.wr-self');
  check(selfText.indexOf('请把那个杯子给我') >= 0 && selfText.indexOf(await page.evaluate(() => window.shanlu.quizQs[window.shanlu.state.qi].model)) >= 0, 'Check it yourself shows yours and the model answer');
  check(!(await page.isVisible('.scr-quiz .btn.pri.big:has-text("Check")')), 'the Check button is gone while you decide');
  await page.click('.wr-act .btn.pri');
  await page.waitForSelector('.fb.good');
  check(await page.evaluate(() => (window.shanlu.state.gpt['g3-1'] || {}).wok || 0) === before + 1, 'Mine works counts as a right sentence for the point');

  // empty box: show the answer, Not quite
  check(await openWrite(), 'a fourth Write it');
  await page.click('.scr-quiz .btn.pri.big');
  await page.waitForSelector('.wr-self');
  check(!(await page.isVisible('.wr-mine')), 'with an empty box only the model answer shows');
  await page.click('.wr-act .btn:not(.pri)');
  await page.waitForSelector('.fb.bad');
  check(true, 'Not quite marks it wrong');

  // Say it: the words heard go into the box
  check(await openWrite(), 'a fifth Write it');
  check(await page.isVisible('.wr-mic'), 'Say it shows when the browser can listen');
  await page.evaluate(() => { window.SAY_TEXT = '我把门关上了'; });
  await page.click('.wr-mic');
  await page.waitForFunction(() => window.shanlu.state.qtyped === '我把门关上了' && !window.shanlu.state.wrListen);
  check(await page.inputValue('#answer-input') === '我把门关上了', 'Say it fills the box with what it heard');

  // 27 Dec: "new meanings of words you know" doesn't say which word, so the question names it
  const named = await page.evaluate(() => {
    const a = window.shanlu, G = window.HSK3_GRAMMAR, p = G.points.find((x) => x.id === 'g3-52'), done = {}; done[p.lesson] = 100; a.setState({ gres: done });
    G.points.filter((x) => x.lesson === p.lesson).forEach((x) => { for (let i = 0; i < 4; i++) a.gptRecord(x.id, 'r', true, 'easy'); });
    for (let i = 0; i < 400; i++) { a.startGrammarReview(true); const q = (a.quizQs || []).find((x) => x.type === 'write' && x.pt === 'g3-52'); if (q) return [q.prompt, q.need]; }
    return null;
  });
  check(!!named && named[0].endsWith('Use: ' + named[1]), 'a "words you know" question names the word: ' + JSON.stringify(named));
  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' / ') : ''));
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' failed'); process.exit(1); }
  console.log('Write it test passed');
})().catch(e => { console.log('crashed', e); process.exit(1); });
