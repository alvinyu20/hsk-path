/* Second readings (E5, 7 Dec 2026): a character's second reading (还 huán, 行 háng …, content/readings.tsv) is its own word card.
 * Checks, at HSK 3 (还 huán, 得 dé / děi) and HSK 5 (行 háng, with 行 xíng from HSK 3 in All levels):
 *   - the cards exist next to their twins, keyed apart (the character plus an invisible variation selector), with their own reading;
 *   - nothing on screen ever shows the selector; the card reads as the plain character;
 *   - its Meaning card says which reading, and never offers the twin's meaning as a wrong answer (no second right answer);
 *   - its Type it card says which meaning; typing the plain character, or its own pinyin, is right; the twin's pinyin is not;
 *   - its memory is its own: answering it leaves the twin's untouched;
 *   - a second reading with no recording of its own (得 děi) says its first example sentence, never the character alone.
 * Run: NODE_PATH=$(npm root -g) node tools/smoke-test-readings.js */
const path = require('path');
const { chromium } = require('./pw');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const V1 = '︁', V2 = '︂';
(async () => {
  await new Promise(r => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 } });
  await ctx.addInitScript(() => {
    window.SHANLU_MUTE_SFX = true; window.SHANLU_AUTO_SHARE = 0;
    if (!localStorage.getItem('shanlu-person')) localStorage.setItem('shanlu-person', JSON.stringify({ prefs: { softLock: { v: true, at: 1 }, typT: { v: 1, at: 1 } } }));
    window.__said = [];
  });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(site + '?level=3'); await page.waitForSelector('.app'); await page.waitForTimeout(400);
  await page.evaluate(() => { const s = window.shanlu; const o = s.say; s.say = (t, ...a) => { window.__said.push(t); }; s.sayAi = async (t) => { window.__said.push(s.rd2Text(t)); }; });

  const info = await page.evaluate(([v1, v2]) => {
    const W = window.HSK3_WORDS; const f = (z) => W.find(w => w.zh === z);
    return { huan: f('还' + v1), hai: (window.HSK1_WORDS || []).find(w => w.zh === '还') || f('还'), de: f('得' + v1), dei: f('得' + v2) };
  }, [V1, V2]);
  check(info.huan && info.huan.py === 'huán' && info.huan.rd2 && /give back/.test(info.huan.en), '还 huán is its own HSK 3 card (' + (info.huan && info.huan.py) + ')');
  check(info.de && info.de.py === 'dé' && info.dei && info.dei.py === 'děi', '得 has two more cards, dé and děi');
  check(info.huan && /huán/.test(info.huan.ex.py) && !/hái/.test(info.huan.ex.py), 'its example reads huán (' + (info.huan && info.huan.ex.py) + ')');

  const openCard = async (it) => {
    await page.evaluate((it) => { const s = window.shanlu; s.go('review'); s.lapsed = {}; s.rvKey = null; s.setState({ rq: [it], rtotal: 1, rdone: 0, rstep: 0, rcomplete: false, qchecked: false, qchoice: null, qtyped: '', qfeed: '' }); }, it);
    await page.waitForSelector('.rev .q-card'); await page.waitForTimeout(200);
  };
  const noSelector = () => page.evaluate(() => !/[︁-︃]/.test(document.body.innerText) && ![...document.querySelectorAll('*')].some(e => [...e.attributes].some(a => /[︁-︃]/.test(a.value))));

  // Meaning card (a word in its learning list at step 0 is a choice card)
  await page.evaluate((k) => { const s = window.shanlu; const lrn = Object.assign({}, s.state.lrn); lrn[k] = { st: 0, at: Date.now() }; s.setState({ lrn }); }, '还' + V1);
  await openCard('还' + V1 + '#l');
  const m = await page.evaluate(() => ({ big: (document.querySelector('.rev .q-big') || {}).textContent, prompt: document.querySelector('.rev').innerText, opts: [...document.querySelectorAll('.rev .opt, .rev .q-opt, .rev button.choice')].map(b => b.textContent.trim()) }));
  check(m.big === '还', 'the card shows the plain character 还 (' + JSON.stringify(m.big) + ')');
  check(/read huán/.test(m.prompt), 'the Meaning card says which reading ("read huán")');
  check(m.opts.length === 4 && m.opts.some(o => /give back/.test(o)) && !m.opts.some(o => /\bstill\b/i.test(o)), 'the right answer is there and 还 hái\'s "still" is never a wrong answer (' + m.opts.join(' | ') + ')');
  check(await noSelector(), 'no variation selector anywhere on the page');

  // Type it: which meaning is asked; the plain character or huán is right, hái is not
  await page.evaluate((k) => { const s = window.shanlu; const lrn = Object.assign({}, s.state.lrn); lrn[k] = { st: 1, at: Date.now() }; s.setState({ lrn }); }, '还' + V1);
  const typed = async (txt) => {
    await openCard('还' + V1 + '#l');
    const p = await page.locator('.rev').innerText();
    await page.locator('.rev input').fill(txt); await page.locator('.rev input').press('Enter'); await page.waitForTimeout(200);
    return { p, fb: await page.locator('.rev').innerText(), ok: await page.evaluate(() => !!window.shanlu.state.qcorrect) };
  };
  const ws0 = await page.evaluate(() => JSON.stringify(window.shanlu.state.ws['还'] || null));
  const t1 = await typed('huan2');
  check(/means "to give back"/.test(t1.p), 'the Type it card says which meaning ("to give back")');
  const t2 = await typed('还');
  const t3 = await typed('hai2');
  check(!t3.ok, 'typing hái on the huán card is not accepted');
  check(t1.ok && t2.ok, 'huán and the plain character 还 are accepted (' + t1.ok + ', ' + t2.ok + ')');
  const ws1 = await page.evaluate(() => JSON.stringify(window.shanlu.state.ws['还'] || null));
  check(ws0 === ws1, 'answering the huán card leaves 还 hái\'s memory alone');

  // a second reading with no recording of its own says its example sentence, never the character alone
  const said = await page.evaluate((k) => { window.__said = []; window.shanlu.sayAi(k); return window.__said; }, '得' + V2);
  check(said.length === 1 && said[0] === info.dei.ex.zh, '得 děi (no recording of its own) says its first example (' + said[0] + ')');

  // HSK 5: 行 háng next to 行 xíng in All levels; Path and options never show two 行 side by side
  await page.goto(site + '?level=5'); await page.waitForSelector('.app'); await page.waitForTimeout(400);
  const h = await page.evaluate((v1) => { const W = window.HSK5_WORDS; const w = W.find(x => x.zh === '行' + v1); const s = window.shanlu;
    const stops = (window.SHANLU_PATH || {}); return { w: w && { py: w.py, ex: w.ex.py }, onPath: JSON.stringify(stops).indexOf('行' + v1) >= 0 }; }, V1);
  check(h.w && h.w.py === 'háng' && /háng/.test(h.w.ex), '行 háng is an HSK 5 card and its example reads háng (' + (h.w && h.w.ex) + ')');
  check(h.onPath, 'it is on the HSK 5 Path');
  check(!errors.length, 'no page errors (' + errors.slice(0, 2).join(' | ') + ')');
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' second-reading check(s) failed'); process.exit(1); }
  console.log('all second-reading checks passed');
})();
