/**
 * Audit of the "grammar by ear" questions (8 Dec 2026, Alvin: "We need to do a better job at ensuring that these grammar questions are accurate").
 * Every question in data/passages.js (build it with SHANLU_PENDING=1 to include pending passages) goes to Qwen with the lesson's title and
 * its own anchor sentence (content/grammar-anchors.tsv). Qwen says whether the line really uses the point with the lesson's meaning
 * (yes / weak / no), whether a wrong option is heard in the line too, and what grammar a learner would notice first. Flagged items are
 * printed for a person to read; nothing is changed. Run by the "Grammar audit" workflow (DashScope key).
 *
 *   DASHSCOPE_API_KEY=... node tools/audit-gram.js [--level N] [--out report.md]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const KEY = process.env.DASHSCOPE_API_KEY;
if (!KEY) { console.error('DASHSCOPE_API_KEY is not set'); process.exit(2); }
const BASE = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const ONLY = arg('--level'), OUT = arg('--out');

global.window = {};
require(path.join(ROOT, 'data', 'passages.js'));
const P = window.SHANLU_PASSAGES;
const anc = {};
for (const l of fs.readFileSync(path.join(ROOT, 'content', 'grammar-anchors.tsv'), 'utf8').split('\n')) {
  const c = l.split('\t'); if (c.length >= 2 && !l.startsWith('#')) anc[c[0]] = c[1];
}

const SYSTEM = 'You are an experienced teacher of Mandarin checking quiz items for learners. Each item: a line from a dialogue, a grammar point ' +
  '(its name and an example sentence from the lesson that teaches it), and three other grammar points shown as wrong options. The learner hears ' +
  'the line and must pick the grammar point it uses. Judge strictly, as a teacher would:\n' +
  '- "uses": "yes" if the line clearly uses this grammar point with the meaning the lesson teaches (compare with the example); "weak" if the words ' +
  'are there but used in another meaning or only incidentally, so a learner would not recognise this point in the line (e.g. 外边 in 外边下雪了 for a lesson on ' +
  'where things are, or 下 in 下雪); "no" if the line does not use it.\n' +
  '- "also": the wrong option that the line ALSO clearly uses, or "" if none does.\n' +
  '- "first": in a few words, the grammar a learner would most notice in this line.\n' +
  'Answer with JSON only: {"uses":"yes|weak|no","why":"one short sentence","also":"","first":""}';

async function ask(user) {
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(BASE + '/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'qwen-max', max_tokens: 200, temperature: 0, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }] }) });
      if (r.ok) {
        const j = await r.json(); const s = String(j.choices[0].message.content || '');
        const m = s.match(/\{[\s\S]*\}/); if (m) return JSON.parse(m[0]);
      }
    } catch (e) { /* try again */ }
    await new Promise(z => setTimeout(z, 2000 * (t + 1)));
  }
  return { uses: '?', why: 'no answer', also: '', first: '' };
}

(async () => {
  const items = [];
  for (const lv of Object.keys(P)) {
    if (ONLY && lv !== ONLY) continue;
    for (const p of P[lv]) for (const g of (p.gram || [])) items.push({ lv, id: p.id, line: p.lines[g.line].zh, pid: g.pid, labels: g.labels });
  }
  const res = new Array(items.length); let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++, it = items[i];
      res[i] = await ask('Line: ' + it.line + '\nGrammar point: ' + it.labels[0] + '\nLesson example: ' + (anc[it.pid] || '(none)') +
        '\nWrong options: ' + it.labels.slice(1).join(' | '));
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  const out = ['# Grammar by ear audit', '', items.length + ' questions checked (qwen-max).', ''];
  const flag = items.map((it, i) => Object.assign({}, it, res[i])).filter(x => x.uses !== 'yes' || (x.also && x.also.trim()));
  const by = { no: 0, weak: 0, also: 0, '?': 0 };
  flag.forEach(x => { if (x.uses !== 'yes') by[x.uses] = (by[x.uses] || 0) + 1; else by.also++; });
  out.push('Flagged: ' + flag.length + ' (no ' + by.no + ', weak ' + by.weak + ', a wrong option also heard ' + by.also + ', no answer ' + (by['?'] || 0) + ')', '');
  for (const x of flag) {
    out.push('- HSK ' + x.lv + ' `' + x.id + '` `' + x.pid + '` **' + x.uses + '**' + (x.also ? ' (also: ' + x.also + ')' : '') + ': ' + x.line);
    out.push('  - asked: ' + x.labels[0] + ' | ' + x.why + ' | first: ' + x.first);
  }
  const text = out.join('\n') + '\n';
  console.log(text);
  if (OUT) fs.writeFileSync(OUT, text);
})();
