#!/usr/bin/env node
/* "Fill it" gaps where another word may be typed (content/cloze-alts.tsv):
 * an "also" word is marked right with its teaching note, a "wrong" word (a classic mix-up) gets its note and counts as a miss,
 * an "also" word with a wrong tone is close, the expected word is still right, and the Path's multiple-choice gaps never
 * offer an "also" word as a wrong answer. In plain style (the default) the 儿 words in the list are plain too.
 * Run: node tools/smoke-test-cloze-alts.js (needs playwright) */
const path = require('path');
const { chromium } = require('./pw');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
(async () => {
  await new Promise((r) => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(site); await page.waitForSelector('.app');
  const r = await page.evaluate(() => {
    const T = window.shanlu.testApi;
    const W = window.HSK1_WORDS;
    const exs = [];
    W.forEach((w) => [w.ex].concat(w.more || []).forEach((e) => { if (e.cl) exs.push({ w, e }); }));
    const q = (x) => ({ type: 'cloze', exp: { zh: x.w.zh, py: x.w.py }, accepts: [], cl: x.e.cl });
    const alsoX = exs.find((x) => x.e.cl.some((c) => c.v === 'also'));
    const wrongX = exs.find((x) => x.e.cl.some((c) => c.v === 'wrong'));
    const also = alsoX.e.cl.find((c) => c.v === 'also');
    const wrong = wrongX.e.cl.find((c) => c.v === 'wrong');
    const strip = (py) => py.normalize('NFD').replace(/[̀-ͯ]/g, '');
    // a wrong tone on the "also" word: move every syllable to tone 1 (unless it already is; then tone 4)
    const badTone = (py) => py.normalize('NFD').replace(/[̀-ͯ]/g, (m) => (m === '̄' ? '̀' : '̄')).normalize('NFC');
    const plainYidian = exs.some((x) => x.e.cl.some((c) => c.w === '一点')) && !exs.some((x) => x.e.cl.some((c) => c.w === '一点儿'));
    const avoidOk = (() => {
      const pool = Object.keys(window.shanlu.state.ws).concat([also.w]);
      for (let i = 0; i < 40; i++) {
        const opts = T.plChoices(alsoX.w.zh, 'cloze', pool, 4, [also.w]);
        if (opts.indexOf(also.w) >= 0) return false;
      }
      return true;
    })();
    return {
      count: exs.length,
      sentence: alsoX.e.zh, word: alsoX.w.zh, also: also.w,
      alsoHanzi: T.checkTyped(q(alsoX), also.w),
      alsoPinyin: T.checkTyped(q(alsoX), also.py),
      alsoTone: T.checkTyped(q(alsoX), badTone(also.py)),
      expected: T.checkTyped(q(alsoX), alsoX.w.zh),
      wsentence: wrongX.e.zh, wword: wrongX.w.zh, wrong: wrong.w,
      wrongHanzi: T.checkTyped(q(wrongX), wrong.w),
      plainYidian, avoidOk, strip: strip(also.py),
    };
  });
  check(r.count > 50, 'HSK 1 example sentences carry their listed gap words (' + r.count + ')');
  check(r.alsoHanzi.ok && /^Also right/.test(r.alsoHanzi.note), r.sentence + ': typing ' + r.also + ' for ' + r.word + ' is right, with a note (' + r.alsoHanzi.note + ')');
  check(r.alsoPinyin.ok, '... and so is its pinyin');
  check(!r.alsoTone.ok && r.alsoTone.grade === 'hard' && /check the tone/.test(r.alsoTone.note), '... with a wrong tone it is close, not right (' + r.alsoTone.note + ')');
  check(r.expected.ok, '... and the word the sentence used is still right');
  check(!r.wrongHanzi.ok && r.wrongHanzi.grade === 'again' && /^Not here/.test(r.wrongHanzi.note), r.wsentence + ': typing ' + r.wrong + ' for ' + r.wword + ' is a miss with the teaching note (' + r.wrongHanzi.note + ')');
  check(r.plainYidian, 'in plain style the listed 儿 words are plain too (一点, not 一点儿)');
  check(r.avoidOk, 'the Path\'s multiple-choice gaps never offer an "also" word as a wrong answer');
  check(!errors.length, 'no page errors (' + errors.join('; ') + ')');
  // also-right pairs (content/also-right.tsv, 17 Dec): 怎么样 typed on 怎样's card is right with a note, and the other way round; a wrong tone is close
  {
    const ctx = await browser.newContext(); await ctx.addInitScript(() => { localStorage.setItem('shanlu-passed', JSON.stringify({ 1: 1, 2: 1 })); });
    const p3 = await ctx.newPage(); p3.on('pageerror', (e) => errors.push(e.message));
    await p3.goto(site + '?level=3'); await p3.waitForSelector('.app');
    const a = await p3.evaluate(() => {
      const T = window.shanlu.testApi; const card = (zh, py, en) => ({ type: 'type', exp: { zh, py }, accepts: [], sayEn: en });
      const zy = card('怎样', 'zěnyàng', 'how; what kind'), zmy = card('怎么样', 'zěnmeyàng', 'how about it, how is it');
      return { num: T.checkTyped(zy, 'zen3meyang4'), hz: T.checkTyped(zy, '怎么样'), back: T.checkTyped(zmy, 'zěnyàng'), tone: T.checkTyped(zy, 'zen1meyang1'), own: T.checkTyped(zy, 'zen3yang4'), other: T.checkTyped(zy, 'zen3me5') };
    });
    check(a.num.ok && a.num.grade === 'good' && /Also right: 怎么样/.test(a.num.note) && /formal/.test(a.num.note), '怎么样 typed (zen3meyang4) on the 怎样 card counts as right, with a note: ' + a.num.note);
    check(a.hz.ok && a.back.ok && /Also right: 怎样/.test(a.back.note), 'the characters count too, and it works the other way round');
    check(!a.tone.ok && a.tone.grade === 'hard', 'with a wrong tone it is close (Hard)');
    check(a.own.ok && !a.own.note && !a.other.ok, 'the card\'s own answer is still plain right, and 怎么 alone is still not');
    const opts = await p3.evaluate(() => (window.SHANLU_CONFUSERS.same || []).some((g) => g.indexOf('怎样') >= 0 && g.indexOf('怎么样') >= 0));
    check(opts, '怎样 and 怎么样 are a same-meaning pair (never a wrong answer for each other)');
    // a "one way" pair: 以后 is right on the 之后 card, but 之后 is not right on the 以后 card (以后我想去中国 needs 以后)
    const w = await p3.evaluate(() => {
      const T = window.shanlu.testApi; const card = (zh, py, en) => ({ type: 'type', exp: { zh, py }, accepts: [], sayEn: en });
      return { fwd: T.checkTyped(card('之后', 'zhīhòu', 'after'), 'yi3hou4'), back: T.checkTyped(card('以后', 'yǐhòu', 'after; later'), '之后') };
    });
    check(w.fwd.ok && /Also right: 以后 \(yǐhòu\)/.test(w.fwd.note), 'one way: 以后 typed on the 之后 card is right (' + w.fwd.note + ')');
    check(!w.back.ok, '... but 之后 typed on the 以后 card is not');
    // "meaning cards" pairs (21 Dec): 回去 is right on the 回 card that shows the English, not in a Fill it gap; no pair counts on "Type the pinyin" cards
    const m = await p3.evaluate(() => {
      const T = window.shanlu.testApi;
      const say = { type: 'type', exp: { zh: '回', py: 'huí' }, accepts: [], sayEn: 'to go back, to return' };
      const gap = { type: 'cloze', exp: { zh: '回', py: 'huí' }, accepts: [], cl: [] };
      const pyCard = { type: 'type', exp: { zh: '怎样', py: 'zěnyàng' }, accepts: [] };
      return { say: T.checkTyped(say, 'hui2qu4'), sayBack: T.checkTyped({ type: 'type', exp: { zh: '回去', py: 'huíqù' }, accepts: [], sayEn: 'to go back (there; can stand alone)' }, '回去'),
        gap: T.checkTyped(gap, '回去'), py: T.checkTyped(pyCard, 'zen3meyang4'), gapZy: T.checkTyped({ type: 'cloze', exp: { zh: '怎样', py: 'zěnyàng' }, accepts: [], cl: [] }, '怎么样') };
    });
    check(m.say.ok && /Also right: 回去 \(huíqù\)/.test(m.say.note) && /回家/.test(m.say.note), 'meaning cards: 回去 on the English card for 回 is right (' + m.say.note + ')');
    check(!m.gap.ok, '... but not in a Fill it gap for 回 (我六点___家)');
    check(!m.py.ok, 'no also-right pair counts on a "Type the pinyin" card (怎么样 for the shown 怎样)');
    check(m.gapZy.ok, '... while a both-ways pair still counts in a Fill it gap (怎么样 for 怎样)');
    await ctx.close();
  }
  await browser.close(); server.close();
  console.log(fails ? fails + ' FAILED' : 'all cloze-alts checks passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
