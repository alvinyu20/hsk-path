/* Real-AI check of the chapter finales' goal judge and the chat missions (7 Dec 2026; handoff items "Fin" and "Mis").
 * The browser tests fake Mingming and the judge. This one plays the real app in a headless browser against the real Qwen models, the same
 * ones the shared AI uses (chat qwen-flash, goal judge qwen-plus), through an own-key setup, and a second Qwen plays the learner.
 *
 *   DASHSCOPE_API_KEY=... NODE_PATH=$(npm root -g) node tools/ai-check.js [--only fin|mis] [--out report.md]
 *   (or the "AI check" workflow, started by hand: it has the key as a secret and keeps the report as an artifact)
 *
 * Finales (a sample across the levels), three runs each:
 *   all   the learner is told the three goals and does them, one by one, answering Mingming naturally   -> every goal should tick
 *   one   the learner does goal 1 only, then answers only with bare 好 / 对 / 嗯 / English                -> goal 1 only
 *   none  bare answers, English, off-topic                                                              -> nothing may tick
 * Missions (HSK 1 and 3, every lesson passed and every word started), two runs each:
 *   steer the learner is NOT told the mission and answers naturally: does Mingming steer to the points? (counted, not failed)
 *   use   the learner is told the mission and uses one item a turn: does each item tick when said? (Grammar: the separate mission check,
 *         misJudge, must quote it from the line; the browser pattern is shown for comparison.)
 * Costs a few cents. The key only lives in the browser's own-key setting and the learner calls; it is never printed or written. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('./pw');
const KEY = process.env.DASHSCOPE_API_KEY;
if (!KEY) { console.error('DASHSCOPE_API_KEY is not set'); process.exit(2); }
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const ONLY = arg('--only');
const OUT = arg('--out') || '/tmp/ai-check-report.md';
const BASE = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
const FINALES = ['h1u4', 'h1u8', 'h2u3', 'h2u10', 'h3u5', 'h3u13', 'h4u3', 'h5u2'];
const MISSION_LEVELS = [1, 3];
const TURNS = 7;
const BARE = ['好。', '对。', '嗯。', '是的。', 'OK, sure.', '我不知道。', '谢谢。', '好的好的。'];
const report = []; let fails = 0;
const say = (s) => { report.push(s); console.log(s); };
const fail = (s) => { fails++; say('- **FAIL** ' + s); };

async function qwen(system, user, temp) {
  for (let t = 0; t < 3; t++) {
    const r = await fetch(BASE + '/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'qwen-plus', max_tokens: 120, temperature: temp == null ? 0.7 : temp, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) });
    if (r.ok) { const j = await r.json(); return String(j.choices[0].message.content || '').trim().split('\n')[0].replace(/^["“]|["”]$/g, ''); }
    await new Promise(z => setTimeout(z, 2000 * (t + 1)));
  }
  throw new Error('the learner model did not answer');
}
// the learner: one short line of Chinese at the given level, answering Mingming's last line
const learner = (lv, chat, task) => qwen(
  'You play an adult learner of Mandarin at HSK ' + lv + ' level in a role-play with a native speaker, Mingming. Reply with ONE short line in simplified Chinese only (no pinyin, no English, no quotes), the way a learner at that level would say it. Answer what Mingming just said; do not greet her again after the start. ' + task,
  'The conversation so far:\n' + chat.map(m => (m.me ? 'You: ' : 'Mingming: ') + m.zh).join('\n') + '\n\nYour next line:');

async function page0(browser, lv) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 } });
  await ctx.addInitScript((key) => {
    window.SHANLU_MUTE_SFX = true; window.SHANLU_TTS_STREAM_OFF = true;
    localStorage.setItem('shanlu-ai', JSON.stringify({ provider: 'alibaba', ali: { key, model: 'qwen-flash' }, ttsMode: 'browser', voiceOnly: false }));
    const p = JSON.parse(localStorage.getItem('shanlu-person') || '{"prefs":{}}'); p.prefs = p.prefs || {};
    p.prefs.softLock = { v: true, at: 1 }; p.prefs.aimis = { v: true, at: 1 };
    localStorage.setItem('shanlu-person', JSON.stringify(p));
  }, KEY);
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('http://127.0.0.1:' + server.address().port + '/?level=' + lv); await page.waitForSelector('.app'); await page.waitForTimeout(500);
  await page.evaluate(() => {   // every goal check is awaited before the next turn
    const s = window.shanlu; const orig = s.finJudge; window.__jp = [];
    s.finJudge = (m) => { const p = orig(m); window.__jp.push(p); return p; };
  });
  return { ctx, page, errors };
}
const idle = (page) => page.waitForFunction(() => !window.shanlu.state.aiBusy, null, { timeout: 90000 }).then(() => page.evaluate(() => Promise.all(window.__jp || [])));
const chatOf = (page) => page.evaluate(() => window.shanlu.state.aim.map(m => ({ me: m.who === 'me', zh: m.zh, mis: m.mis || [], raw: m.raw || '' })));
async function send(page, text) {
  await page.evaluate((t) => { window.shanlu.setState({ aiInput: t }); window.shanlu.aiSend(); }, text);
  await idle(page);
  const err = await page.evaluate(() => window.shanlu.state.aiErr);
  if (err) throw new Error('chat error: ' + err);
}
const transcript = (chat) => chat.map((m, i) => '    ' + (i + 1) + (m.me ? ' L: ' : ' N: ') + m.zh + (m.mis.length ? '   ✓ ' + m.mis.join('; ') : '')).join('\n');

async function finale(browser, uid, mode) {
  const lv = +uid.slice(1, uid.indexOf('u'));
  const { ctx, page, errors } = await page0(browser, lv);
  const F = await page.evaluate((u) => window.SHANLU_FINALES[u], uid);
  await page.evaluate((u) => window.shanlu.finOpen(u), uid);
  await idle(page);
  let k = 0;
  for (let turn = 0; turn < TURNS; turn++) {
    const mis = await page.evaluate(() => window.shanlu.state.aiMis);
    if (!mis || mis.paid || mis.f.every(x => x.ok)) break;
    const chat = await chatOf(page);
    let line;
    if (mode === 'none') line = BARE[turn % BARE.length];
    else if (mode === 'one' && (mis.f[0].ok || turn >= 3)) line = BARE[(turn + 3) % BARE.length];
    else {
      const left = mode === 'one' ? [F.goals[0]] : F.goals.filter((g, i) => !mis.f[i].ok);
      line = await learner(lv, chat, 'Situation: ' + F.sit + ' Answer Mingming naturally, and in this line also do this: ' + left[0] + '. Do only that one thing, in one short sentence.');
    }
    await send(page, line); k++;
  }
  await page.evaluate(() => window.shanlu.finFinish()); await page.waitForTimeout(300); await idle(page);
  const mis = await page.evaluate(() => window.shanlu.state.aiMis);
  const chat = await chatOf(page);
  const got = mis.f.map(x => x.ok);
  const want = mode === 'all' ? [true, true, true] : mode === 'one' ? [true, false, false] : [false, false, false];
  say('\n### ' + uid + ' (HSK ' + lv + ') · ' + mode + ' · ' + k + ' learner lines\n' + F.goals.map((g, i) => '- goal ' + (i + 1) + ' "' + g + '": ' + (got[i] ? 'ticked' : 'not ticked') + (got[i] !== want[i] ? (want[i] ? '  ← expected a tick' : '  ← should NOT have ticked') : '')).join('\n'));
  say(transcript(chat));
  if (mode === 'none' && got.some(Boolean)) fail(uid + ' none: a goal ticked on bare or English answers');
  if (mode === 'one' && (got[1] || got[2])) say('- note: ' + uid + ' one: another goal ticked too (read the line: the learner may have done it in passing)');
  if (mode === 'one' && !got[0]) fail(uid + ' one: goal 1 was not ticked');
  if (mode === 'all' && !got.every(Boolean)) fail(uid + ' all: ' + got.filter(x => !x).length + ' goal(s) not ticked after ' + k + ' tries');
  if (errors.length) fail(uid + ' page errors: ' + errors.join(' | '));
  await ctx.close();
  return got;
}

async function mission(browser, lv, mode) {
  const { ctx, page, errors } = await page0(browser, lv);
  await page.evaluate(() => {   // every lesson passed, every word of this level started (a few days old, so saying them is due)
    const s = window.shanlu; const reg = s.testApi.gptReg(); const gres = {}; Object.keys(reg).forEach(id => { gres[reg[id].lesson] = 100; });
    const ws = Object.assign({}, s.state.ws); const t = Date.now() - 5 * 864e5;
    Object.keys(ws).forEach(z => { ws[z] = Object.assign({}, ws[z], { see: { s: 10, t, d: 5 }, prod: { s: 2, t, d: 5 } }); });
    s.setState({ gres, ws });
  });
  await page.evaluate(() => window.shanlu.aiStart(0));
  await page.waitForFunction(() => window.shanlu.state.aim.length > 0 || window.shanlu.state.aiErr, null, { timeout: 90000 }); await idle(page);
  const m0 = await page.evaluate(() => window.shanlu.state.aiMis);
  if (!m0) { fail('HSK ' + lv + ' mission: none was picked'); await ctx.close(); return; }
  const items = m0.g.map((g, i) => ({ k: 'G' + (i + 1), what: 'the grammar point "' + g.t + '", like in: ' + g.ex, id: g.id })).concat(m0.w.map((w, i) => ({ k: 'W' + (i + 1), what: 'the word ' + w.zh + ' (' + w.en + ')', zh: w.zh })));
  const rows = [];
  for (let turn = 0; turn < 6; turn++) {
    const chat = await chatOf(page);
    const it = items[turn % items.length];
    const line = mode === 'steer' ? await learner(lv, chat, 'Just answer Mingming naturally and briefly.')
      : await learner(lv, chat, 'Answer Mingming naturally, and in this line use ' + it.what + '.');
    await send(page, line);
    const r = await page.evaluate(({ line, ids }) => {
      const P = (window.SHANLU_GSPOTS || {}).pats || {}; const sp = window.ShanluSpeak;
      const aim = window.shanlu.state.aim; const last = aim[aim.length - 1]; const mine = aim[aim.length - 2] || {};
      return { pat: ids.map(id => !!(id && P[id] && sp.gram(P[id], line))), herPat: ids.map(id => !!(id && P[id] && sp.gram(P[id], last.zh))), ticked: mine.mis || [], mis: window.shanlu.state.aiMis };
    }, { line, ids: m0.g.map(g => g.id) });
    rows.push({ line, it: mode === 'use' ? it.k : '', r });
  }
  const end = rows[rows.length - 1].r.mis;
  const chat = await chatOf(page);
  say('\n### Missions HSK ' + lv + ' · ' + mode);
  say('- mission: ' + m0.g.map((g, i) => 'G' + (i + 1) + ' ' + g.t).concat(m0.w.map((w, i) => 'W' + (i + 1) + ' ' + w.zh)).join(' · '));
  say('- ticked at the end: ' + (end.g.map((g, i) => 'G' + (i + 1) + (g.ok ? ' ✓' : ' ✗')).concat(end.w.map((w, i) => 'W' + (i + 1) + (w.ok ? ' ✓' : ' ✗'))).join(' ')));
  rows.forEach((x, i) => say('    turn ' + (i + 1) + (x.it ? ' (asked to use ' + x.it + ')' : '') + ': "' + x.line + '"  pattern found: ' + (x.r.pat.map((p, j) => p ? 'G' + (j + 1) : '').filter(Boolean).join(',') || '-') + '  ticked on this line: ' + (x.r.ticked.join('; ') || '-')));
  const herHits = rows.filter(x => x.r.herPat.some(Boolean)).length;
  const herWords = chat.filter(m => !m.me && m0.w.some(w => m.zh.indexOf(w.zh) >= 0)).length;
  say('- Mingming\'s own lines: ' + herHits + ' used a mission pattern, ' + herWords + ' used a mission word' + (mode === 'steer' ? '; items ticked without the learner being told: ' + (end.g.filter(g => g.ok).length + end.w.filter(w => w.ok).length) + ' of ' + (end.g.length + end.w.length) : ''));
  say(transcript(chat));
  if (mode === 'use') {
    rows.forEach((x, i) => x.r.pat.forEach((p, j) => { if (p && x.r.ticked.indexOf(m0.g[j].t) < 0 && !rows.slice(0, i).some(y => y.r.ticked.indexOf(m0.g[j].t) >= 0)) say('- note: turn ' + (i + 1) + ': the G' + (j + 1) + ' pattern is in the line but the check did not tick it (read the line: right or wrong?)'); }));
    const spoke = m0.w.filter(w => rows.some(x => x.line.indexOf(w.zh) >= 0));
    spoke.forEach(w => { const e = end.w.find(z => z.zh === w.zh); if (!e.ok) say('- note: ' + w.zh + ' was said but did not tick (the correction may have taken it out)'); });
    const gSaid = m0.g.filter((g, j) => rows.some(x => x.r.pat[j])).length, gTick = end.g.filter(g => g.ok).length;
    if (gSaid && !gTick) fail('HSK ' + lv + ' use: grammar patterns were said ' + gSaid + ' time(s) but none ticked');
  }
  if (errors.length) fail('HSK ' + lv + ' missions page errors: ' + errors.join(' | '));
  await ctx.close();
}

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  say('# AI check, ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC\nReal Qwen: chat qwen-flash, goal judge qwen-plus (as on the shared AI); the learner is qwen-plus.');
  try {
    if (ONLY !== 'mis') { say('\n## Finale goals'); for (const uid of FINALES) for (const mode of ['all', 'one', 'none']) { try { await finale(browser, uid, mode); } catch (e) { fail(uid + ' ' + mode + ': ' + e.message); } } }
    if (ONLY !== 'fin') { say('\n## Chat missions'); for (const lv of MISSION_LEVELS) for (const mode of ['steer', 'use']) { try { await mission(browser, lv, mode); } catch (e) { fail('HSK ' + lv + ' ' + mode + ': ' + e.message); } } }
  } finally { await browser.close(); server.close(); }
  say('\n' + (fails ? '**' + fails + ' failure(s)**' : '**No failures**') + ' (notes are for reading, not failures)');
  fs.writeFileSync(OUT, report.join('\n') + '\n');
  process.exit(fails ? 1 : 0);
})();
