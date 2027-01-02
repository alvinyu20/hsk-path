/* Real-AI check of the free-writing marks (HSK 4, 5 and 6 mock exams, 10 Dec; HSK 6 added 1 Jan). Started by hand (workflow "Writing marks check"); it calls
 * DeepSeek V4 Pro (thinking on) with the DashScope key, a few cents a run. It marks answers whose quality is known: the model answers (should
 * score 80% or more), the same with mistakes put in (the mistakes should be found and the mark should drop), sentences without the word or
 * with a doubled 了, and a correct but plain essay. Prompts and points come from fwmark.js, exactly as in the app.
 * Usage: DASHSCOPE_API_KEY=… node tools/grade-check.js [--model deepseek-v4-pro] [--no-think] [--out report.md] */
const fs = require('fs');
const path = require('path');
const F = require(path.join(__dirname, '..', 'fwmark.js'));
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const MODEL = opt('--model', 'deepseek-v4-pro'), THINK = !args.includes('--no-think'), OUT = opt('--out', '');
const KEY = process.env.DASHSCOPE_API_KEY;
if (!KEY) { console.log('DASHSCOPE_API_KEY is not set'); process.exit(1); }
const C = path.join(__dirname, '..', 'content');
const W4 = JSON.parse(fs.readFileSync(path.join(C, 'l4', 'exam-4-writing.json'), 'utf8'));
const W5 = JSON.parse(fs.readFileSync(path.join(C, 'l5', 'exam-5-writing.json'), 'utf8'));
const W6 = JSON.parse(fs.readFileSync(path.join(C, 'l6', 'exam-6-writing.json'), 'utf8'));
const lines = [];
const say = (s) => { console.log(s); lines.push(s); };
let bad = 0;
const expect = (ok, msg) => { if (!ok) bad++; say((ok ? '- ok   ' : '- **MISS** ') + msg); };
async function ask(system, user) {
  const t0 = Date.now();
  const body = { model: MODEL, max_tokens: 6000, enable_thinking: THINK, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
  const r = await fetch('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(170000) });
  const d = await r.json();
  if (!r.ok) throw new Error(r.status + ' ' + JSON.stringify(d).slice(0, 200));
  const text = d.choices[0].message.content || '';
  const i = text.indexOf('{'), j = text.lastIndexOf('}');
  return { j: JSON.parse(text.slice(i, j + 1)), s: Math.round((Date.now() - t0) / 100) / 10 };
}
const errs = (list) => (list || []).map(e => (e.major ? 'BIG ' : 'small ') + e.quote + ' → ' + e.fix).join('; ') || 'none';
(async () => {
  say('# Writing marks check: ' + MODEL + (THINK ? ' (thinking)' : ' (no thinking)') + ', ' + new Date().toISOString().slice(0, 16));
  // ---- HSK 4 picture sentences ----
  const pick = (w) => W4.W3.find(e => e.word === w);
  const qs = ['按时', '收拾', '庆祝', '整理', '速度', '味道'].map(w => Object.assign({ kind: 'wsent' }, pick(w)));
  const texts = [
    pick('按时').model,                       // the model: right
    '他正在收拾行李，明天要去旅行。',          // right
    '我们买了一个大蛋糕庆祝了妈妈的生日了。',  // a doubled 了
    '我花了一个下午整理房间里的书了在。',      // broken ending
    '我很喜欢吃面条。',                        // no 速度
    '这家店的面条味道特别好吃。'               // 味道 … 好吃: 味道好 is right
  ];
  const sm = await ask(F.sentPrompt(qs, texts).system, F.sentPrompt(qs, texts).user);
  const items = F.sentItems(sm.j, qs);
  say('\n## HSK 4 sentences (' + sm.s + ' s)');
  const pts = qs.map((q, i) => { const k = F.scoreSentence(q, texts[i], items[i]); say('- ' + texts[i] + ' → **' + k.pts + '/10** · ' + errs(k.errs) + (k.why ? ' · ' + k.why : '')); return k.pts; });
  expect(pts[0] >= 9 && pts[1] >= 9, 'right sentences score 9 or 10');
  expect(pts[2] <= 9 && F.scoreSentence(qs[2], texts[2], items[2]).errs.some(e => /了/.test(e.quote)), 'the doubled 了 is found');
  expect(pts[3] <= 7, 'the broken ending costs at least a big mistake');
  expect(pts[4] === 0, 'no given word scores 0');
  say('- (味道特别好吃: some teachers would say 味道特别好; either way is shown, not checked)');
  // ---- HSK 4 essay ----
  const e4 = W4.W4[0], q4 = { kind: 'wessay', zh: e4.zh, en: e4.en, task: e4.task, task_en: e4.task_en };
  const broken4 = e4.model.replace('我常常去公园跑步', '我常常去了公园跑步了').replace('看书或者看电影', '看书还是看电影').replace('还给父母打电话', '还打电话给父母了');
  const plain4 = '我的周末很好。星期六我去超市买东西。我买了水果和面包。下午我在家看电视。星期天我去朋友家。我们一起吃饭，一起聊天。晚上我回家睡觉。我觉得我的周末很好，我很喜欢周末。';
  say('\n## HSK 4 essay: ' + e4.zh);
  const rows = [];
  for (const [name, t] of [['model answer', e4.model], ['three mistakes put in', broken4], ['plain but correct', plain4]]) {
    const a = await ask(F.longPrompt(q4, t, 4).system, t);
    const k = F.scoreLong(50, 80, t, a.j);
    say('- ' + name + ' (' + a.s + ' s): **' + k.pts + '/50** · content ' + k.content + ' language ' + k.lang + ' range ' + k.range + ' · ' + errs(k.errs));
    rows.push(k);
  }
  expect(rows[0].pts >= 40, 'the model answer scores 80% or more');
  expect(rows[1].errs.length >= 2 && rows[1].pts < rows[0].pts, 'two or more of the three mistakes are found and the mark drops');
  expect(rows[2].errs.length === 0, 'nothing is flagged in the plain, correct essay (no false mistakes)');
  expect(rows[2].pts >= 28 && rows[2].pts <= rows[0].pts, 'the plain essay scores a fair mark (28 or more), not above the model');
  // ---- HSK 5 story and essay ----
  const s5 = W5.W3[0], q5 = { kind: 'wstory', pics: s5.pics };
  const e5 = W5.W4[0], q6 = { kind: 'wessay', zh: e5.zh, en: e5.en, task: e5.task, task_en: e5.task_en };
  const broken5 = s5.model.replace('他急忙穿好衣服', '他急急忙穿好了衣服了').replace('可是路上堵车', '但是路上堵车了很');
  say('\n## HSK 5 story and essay');
  const r5 = [];
  for (const [name, q, t, P, min] of [['story: model', q5, s5.model, 40, 80], ['story: mistakes put in', q5, broken5, 40, 80], ['essay: model', q6, e5.model, 60, 150]]) {
    const a = await ask(F.longPrompt(q, t, 5).system, t);
    const k = F.scoreLong(P, min, t, a.j);
    say('- ' + name + ' (' + a.s + ' s): **' + k.pts + '/' + P + '** · content ' + k.content + ' language ' + k.lang + ' range ' + k.range + ' · ' + errs(k.errs));
    r5.push(k);
  }
  expect(r5[0].pts >= 32, 'the model story scores 80% or more');
  expect(r5[1].errs.length >= 1 && r5[1].pts < r5[0].pts, 'mistakes put in the story are found');
  expect(r5[2].pts >= 48, 'the model essay scores 80% or more');
  // ---- HSK 6 practical text and essay (1 Jan 2027) ----
  const a6 = W6.W3[0], b6 = W6.W4[0];
  const q7 = { kind: 'wessay', prac: true, zh: a6.zh, en: a6.en, task: a6.task, task_en: a6.task_en }, q8 = { kind: 'wessay', zh: b6.zh, en: b6.en, task: b6.task, task_en: b6.task_en };
  const broken6 = b6.model.replace('发展得非常快', '发展了非常快').replace('不能取代老师', '不能被取代老师').replace('一个孩子考试失败了', '一个孩子失败考试了');
  const off6 = W6.W3[1].model;      // a library notice handed in as the letter to a neighbour: good Chinese, wrong task
  say('\n## HSK 6 practical text and essay');
  const r6 = [];
  for (const [name, q, t, P, min] of [['practical: model', q7, a6.model, 40, 150], ['practical: another task\'s text', q7, off6, 40, 150], ['essay: model', q8, b6.model, 60, 300], ['essay: mistakes put in', q8, broken6, 60, 300]]) {
    const a = await ask(F.longPrompt(q, t, 6).system, t);
    const k = F.scoreLong(P, min, t, a.j);
    say('- ' + name + ' (' + a.s + ' s): **' + k.pts + '/' + P + '** · content ' + k.content + ' language ' + k.lang + ' range ' + k.range + ' · ' + errs(k.errs));
    r6.push(k);
  }
  expect(r6[0].pts >= 32, 'the model practical text scores 80% or more');
  expect(r6[1].content <= 3, 'a good text for another task gets little for content');
  expect(r6[2].pts >= 48, 'the model essay scores 80% or more');
  expect(r6[3].errs.length >= 2 && r6[3].pts < r6[2].pts, 'two or more of the three mistakes put in the essay are found');
  say('\n' + (bad ? '**' + bad + ' expectation(s) missed.**' : 'All expectations met.'));
  if (OUT) fs.writeFileSync(OUT, lines.join('\n') + '\n');
})().catch(e => { console.log('crashed', e); process.exit(1); });
