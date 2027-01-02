/* Browser test: the mock exam's listening has a realistic mix. A first sitting draws at most 40% "easy" questions (ez: the answer is said
 * word for word and no wrong option is heard; marked by tools/build-exam.py) in each part where the bank has enough others, at every level.
 * Usage: NODE_PATH=$(npm root -g) node tools/smoke-test-exam-mix.js */
const path = require('path');
const { chromium } = require('./pw');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  for (const lv of [1, 2, 3, 4, 5, 6]) {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => { try { localStorage.setItem('shanlu-passed', JSON.stringify({ 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 })); } catch (e) {} });
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push('HSK ' + lv + ': ' + e.message));
    await page.goto(url + '?level=' + lv); await page.waitForSelector('.app');
    const res = await page.evaluate((lv) => {
      const E = window['HSK' + lv + '_EXAM'], qs = window.shanlu.examDraw('listening'), out = {};
      qs.filter(q => q.kind === 'text').forEach(q => { const o = out[q.part] = out[q.part] || { n:0, ez:0 }; o.n++; if (q.ez) o.ez++; });
      Object.keys(out).forEach(p => { out[p].hard = (E[p] || []).filter(e => !e.ez).length; });
      return out;
    }, lv);
    Object.keys(res).forEach(p => {
      const r = res[p], cap = Math.floor(r.n * 0.4), want = Math.min(r.ez, Math.max(cap, r.n - r.hard));
      check(r.ez <= Math.max(cap, r.n - r.hard), 'HSK ' + lv + ' ' + p + ': ' + r.ez + ' of ' + r.n + ' easy (cap ' + cap + ', ' + r.hard + ' others in the bank)');
    });
    await ctx.close();
  }
  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' / ') : ''));
  await browser.close(); server.close();
  if (failures) { console.log(failures + ' failed'); process.exit(1); }
  console.log('exam listening mix test passed');
})().catch(e => { console.log('crashed', e); process.exit(1); });
