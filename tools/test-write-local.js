/* A "Write it" answer that is the model answer is right without asking the AI, whether it is in characters or in pinyin with no tones,
 * no spaces, capitals or punctuation. Anything else goes to the AI (or, with no AI set up, to Check it yourself).   node tools/test-write-local.js */
const path = require('path');
const { chromium } = require('./pw');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (c, m) => { if (!c) { failures++; console.log('FAIL', m); } else console.log('ok  ', m); };
(async () => {
  await new Promise((r) => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { window.SHANLU_AUTO_SHARE = 0; });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(url); await page.waitForTimeout(800);
  const run = (model, typed) => page.evaluate(async ([model, typed]) => {
    const a = window.shanlu; const q = { type:'write', big:'x', gtitle:'t', model, need:'', pt:'g1-svo', gdim:'w' };
    a.setState({ screen:'quiz', qmode:'greview', qi:0, qres:[], qchecked:false, qbusy:false, qerr:'', qtyped:typed, qcorrect:false, qself:false });
    await a.checkWrite(q);
    const S = a.state; return { checked:S.qchecked, correct:S.qcorrect, err:S.qerr, self:!!S.qself };
  }, [model, typed]);
  const cases = [
    ['你有手机吗？', 'niyoumeiyoushouji', false],   // a different sentence (你有没有手机): goes to the AI; none is set up here, so you check it yourself (GR3)
    ['你有手机吗？', 'Niyoushoujima', true],
    ['你有手机吗？', 'Nǐ yǒu shǒujī ma?', true],
    ['你有手机吗？', 'ni3 you3 shou3ji1 ma', true],
    ['你有手机吗？', '你有手机吗', true],
    ['你有手机吗？', '你有手机吗？', true],
    ['他们都是学生。', 'Tamendoushixuesheng', true],
    ['请坐。', 'Qingzuo', true],
    ['请坐。', 'qing zuo.', true],
    ['请坐。', 'qingzuo ba', false],
  ];
  for (const [m, t, ok] of cases) {
    const r = await run(m, t);
    if (ok) check(r.checked && r.correct, 'right without the AI: ' + t + ' for ' + m);
    else check(!r.checked && r.self && !r.err, 'not the model answer, and no AI set up: check it yourself: ' + t + ' for ' + m);
  }
  // 26 Dec: the needed words no longer turn down right answers (each is only a first filter: what passes it goes on to the AI, or to Check it yourself)
  const needs = await page.evaluate(async () => {
    const a = window.shanlu, all = [].concat(window.HSK1_GRAMMAR.points, (window.HSK2_GRAMMAR || { points:[] }).points); const out = [];
    const run = async (pid, model, typed) => {
      const p = all.concat((window.HSK3_GRAMMAR || { points:[] }).points).find((x) => x.id === pid), plain = (z) => z.replace(/儿/g, ''), w = p && p.write.find((x) => plain(x.zh) === plain(model)); if (!w) { out.push([typed, 'no such prompt']); return; }
      a.setState({ screen:'quiz', qmode:'greview', qi:0, qres:[], qchecked:false, qbusy:false, qerr:'', qtyped:typed, qcorrect:false, qself:false });
      await a.checkWrite({ type:'write', big:'x', gtitle:'t', model:w.zh, need:w.need, pt:pid, gdim:'w' });
      out.push([typed, a.state.qchecked && !a.state.qcorrect ? 'turned down' : 'goes on']);
    };
    await run('g1-hen', '我今天很忙。', '我今天太忙了'); await run('g1-youdianr', '我有点儿冷。', '我今天有点冷'); await run('g1-prog', '爸爸在工作。', '爸爸工作呢');
    await run('g1-hen', '我今天很忙。', '我今天忙');
    return out;
  });
  needs.forEach(([t, r], i) => check(r === (i < 3 ? 'goes on' : 'turned down'), t + ': ' + r));
  // 27 Dec, the same for HSK 3: another form that the point's own title names
  await ctx.addInitScript(() => { try { localStorage.setItem('shanlu-passed', JSON.stringify({ 1:1, 2:1, 3:1, 4:1 })); } catch (e) {} });
  await page.goto(url + '?level=3'); await page.waitForSelector('.app'); await page.waitForTimeout(800);
  const needs3 = await page.evaluate(async () => {
    const a = window.shanlu, plain = (z) => z.replace(/儿/g, ''); const out = [];
    for (const [pid, model, typed, want] of [
      ['g3-3', '如果明天下雨，我就不去。', '明天下雨的话，我就不去', 'goes on'], ['g3-14', '先洗手，再吃饭。', '先洗手，然后吃饭', 'goes on'],
      ['g3-25', '她总是迟到。', '她老迟到', 'goes on'], ['g3-40', '你不用急。', '你不需要急', 'goes on'], ['g3-49', '这里一个人也没有。', '这里一个人都没有', 'goes on'],
      ['g3-43', '他好像不在家。', '看来他不在家', 'goes on'], ['g3-71', '在工作上，他很认真。', '在工作中，他很认真', 'goes on'], ['g3-1', '我把门关上了。', '我关上了门', 'turned down']]) {
      const p = window.HSK3_GRAMMAR.points.find((x) => x.id === pid), w = p.write.find((x) => plain(x.zh) === plain(model)); if (!w) { out.push([typed, 'no such prompt', want]); continue; }
      a.setState({ screen:'quiz', qmode:'greview', qi:0, qres:[], qchecked:false, qbusy:false, qerr:'', qtyped:typed, qcorrect:false, qself:false });
      await a.checkWrite({ type:'write', big:'x', gtitle:'t', model:w.zh, need:w.need, pt:pid, gdim:'w' });
      out.push([typed, a.state.qchecked && !a.state.qcorrect ? 'turned down' : 'goes on', want]);
    }
    return out;
  });
  needs3.forEach(([t, r, want]) => check(r === want, t + ': ' + r));
  // ... and for HSK 4 and 5
  for (const [lv, list] of [[4, [
      ['g4-19', '我太累了，不得不休息。', '我太累了，只好休息', 'goes on'], ['g4-70', '没有人不喜欢放假。', '没人不喜欢放假', 'goes on'], ['g4-3', '尽管很晚，他还是在工作。', '尽管很晚，他还在工作', 'goes on'],
      ['g4-67', '别把垃圾往地上扔。', '别把垃圾扔在地上', 'goes on'], ['g4-97', '这次我说什么也得去。', '这次我说什么也要去', 'goes on'], ['g4-24', '她竟然忘了带手机。', '她忘了带手机', 'turned down']]],
    [5, [['g5-39', '雨持续下了一个星期。', '连续下了一个星期雨', 'goes on'], ['g5-47', '我会尽力帮你。', '我会尽量帮你', 'goes on'], ['g5-72', '这个包比那个贵很多。', '这个包比那个贵多了', 'goes on'], ['g5-44', '这绝对不是真的。', '这不是真的', 'turned down']]]]) {
    await page.goto(url + '?level=' + lv); await page.waitForSelector('.app'); await page.waitForTimeout(800);
    const res = await page.evaluate(async ([lv, list]) => {
      const a = window.shanlu, out = [];
      for (const [pid, model, typed, want] of list) {
        const p = window['HSK' + lv + '_GRAMMAR'].points.find((x) => x.id === pid), w = p.write.find((x) => x.zh === model); if (!w) { out.push([typed, 'no such prompt', want]); continue; }
        a.setState({ screen:'quiz', qmode:'greview', qi:0, qres:[], qchecked:false, qbusy:false, qerr:'', qtyped:typed, qcorrect:false, qself:false });
        await a.checkWrite({ type:'write', big:'x', gtitle:'t', model:w.zh, need:w.need, pt:pid, gdim:'w' });
        out.push([typed, a.state.qchecked && !a.state.qcorrect ? 'turned down' : 'goes on', want]);
      }
      return out;
    }, [lv, list]);
    res.forEach(([t, r, want]) => check(r === want, t + ': ' + r));
  }
  // a run-on, toneless pinyin answer reaches the AI split into syllables, with the model answer's pinyin beside it (Qwen could not read babarangwomaiyao as one run)
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx2.addInitScript(() => { window.SHANLU_AUTO_SHARE = 0; localStorage.setItem('shanlu-ai', JSON.stringify({ provider:'alibaba', ali:{ key:'test-key' } })); });
  const p2 = await ctx2.newPage(); const sent = [];
  await p2.route('**/chat/completions', (route) => { const b = JSON.parse(route.request().postData()); sent.push(b.messages[1].content); route.fulfill({ status:200, contentType:'application/json', body:JSON.stringify({ choices:[{ message:{ content:'{"verdict":"pass","better":"","reason":""}' } }] }) }); });
  await p2.goto(url); await p2.waitForTimeout(800);
  const r2 = await p2.evaluate(async () => {
    const a = window.shanlu; const q = { type:'write', big:'Dad asked me to buy medicine.', gtitle:'让', model:'爸爸让我去买药。', need:'让', pt:'g1-svo', gdim:'w' };
    a.setState({ screen:'quiz', qmode:'greview', qi:0, qres:[], qchecked:false, qbusy:false, qerr:'', qtyped:'Babarangwomaiyao', qcorrect:false });
    await a.checkWrite(q); return { checked:a.state.qchecked, correct:a.state.qcorrect, err:a.state.qerr };
  });
  check(r2.checked && r2.correct && sent.length === 1, 'a run-on pinyin answer is sent to the AI and its pass shows ' + JSON.stringify(r2));
  check(/Ba ba rang wo mai yao/.test(sent[0] || ''), 'the AI is given the answer split into syllables: ' + (sent[0] || '').split('\n').slice(-2).join(' | '));
  check(/Bàba ràng wǒ qù mǎi yào/.test(sent[0] || ''), 'the AI is given the pinyin of the model answer');
  // a "fix" whose corrected sentence is the learner's own (in characters or the same pinyin) counts as right (21 Dec: Huochedaole, "fixed" to 火车到了)
  let reply = '';
  await p2.unroute('**/chat/completions');
  await p2.route('**/chat/completions', (route) => route.fulfill({ status:200, contentType:'application/json', body:JSON.stringify({ choices:[{ message:{ content:reply } }] }) }));
  const fixRun = (typed, better) => { reply = JSON.stringify({ verdict:'fix', better, reason:'Use 到 with a place.' }); return p2.evaluate(async (typed) => {
    const a = window.shanlu; const q = { type:'write', big:'x', sit:'The train pulls in. Tell her it has arrived.', en:'The train has arrived at the station.', gtitle:'到 + place', model:'火车到站了。', need:'到', pt:'g1-svo', gdim:'w' };
    a.setState({ screen:'quiz', qmode:'greview', qi:0, qres:[], qchecked:false, qbusy:false, qerr:'', qtyped:typed, qcorrect:false });
    await a.checkWrite(q); return { checked:a.state.qchecked, correct:a.state.qcorrect, feed:a.state.qfeed };
  }, typed); };
  const f1 = await fixRun('Huochedaole', '火车到了。');
  check(f1.checked && f1.correct && /own fix was your sentence/.test(f1.feed), 'a "fix" that hands back the same sentence (pinyin answer) counts as right: ' + f1.feed);
  const f2 = await fixRun('火车到了', '火车到了。');
  check(f2.checked && f2.correct, '... and for an answer in characters');
  const f3 = await fixRun('Huochedaole', '火车到站了。');
  check(f3.checked && !f3.correct, '... but a real fix (火车到站了) still marks it not quite');
  await ctx2.close();
  // the Report a mistake link on a written answer carries what was typed and the verdict
  await page.evaluate(() => {
    const a = window.shanlu; const q = { type:'write', kicker:'Write it', prompt:'Write this', big:'Please sit.', gtitle:'请, 一下 and 喂', model:'请坐。', need:'', pt:'g1-svo', gdim:'w', reveal:'请坐。', explain:'' };
    a.quizQs = [q];
    a.setState({ screen:'quiz', qmode:'greview', qi:0, qres:[], qchecked:true, qcorrect:false, qfeed:'Too strict.', qtyped:'Qingzuo', qdone:false });
  });
  await page.waitForTimeout(300);
  const href = await page.evaluate(() => { const l = document.querySelector('.fb a.report'); return l ? decodeURIComponent(l.getAttribute('href')) : ''; });
  check(/What I typed: Qingzuo/.test(href) && /marked wrong/.test(href) && /Model answer: 请坐/.test(href) && /Too strict/.test(href), 'the report link has the typed answer, the model answer and the verdict: ' + href.slice(0, 60));
  check(errs.length === 0, 'no script errors ' + errs.slice(0, 2).join(' | '));
  await browser.close(); server.close();
  console.log(failures ? failures + ' FAILED' : 'all passed'); process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
