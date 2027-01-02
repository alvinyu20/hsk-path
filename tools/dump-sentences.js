#!/usr/bin/env node
/* Collects every Chinese sentence the learner will see, with its pinyin and English, into one JSON list.
 * tools/check-content.py reads this list, so all content goes through the same checks, wherever it lives.
 *
 * Usage: node tools/dump-sentences.js [level] [--plain] > /tmp/sentences.json   (--plain: with the 儿 endings switched off, see erhua.js)
 * To add a new kind of content, add a few lines below. Every item needs: where, zh, py, en.
 */
const fs = require('fs');
const path = require('path');
global.window = {};
const level = process.argv.slice(2).find(x => /^\d+$/.test(x)) || '1';
const plain = process.argv.includes('--plain');   // dump what the learner sees with the 儿 endings switched off
const dir = path.join(__dirname, '..', 'data');
const files = fs.readdirSync(dir).filter(f => new RegExp('^hsk' + level + '(-.*)?\\.js$').test(f));
files.forEach(f => require(path.join(dir, f)));
if (fs.existsSync(path.join(dir, 'passages.js'))) require(path.join(dir, 'passages.js'));   // listening passages (every level in one file)

if (plain) { require(path.join(dir, 'hsk1-erhua.js')); const E = require(path.join(__dirname, '..', 'erhua.js')); E.make(window.HSK1_ERHUA).apply(window); }

const N = 'HSK' + level;
const H = window[N] || {};
const WORDS = window[N + '_WORDS'] || [];
const GRAM = window[N + '_GRAMMAR'] || null;
const out = [];
const add = (where, zh, py, en, extra) => { if (zh) out.push(Object.assign({ where, zh, py: py || '', en: en || '' }, extra || {})); };

// A second-reading card (rd2, content/readings.tsv) is keyed as its character plus a variation selector: checks get the plain character,
// and its word form is not compared with pypinyin (which only knows the first reading; the builder checked it against the official list).
const bareZh = (z) => String(z).replace(/[\uFE01-\uFE03]/g, '');
WORDS.forEach(w => add('word:' + w.zh, w.ex.zh, w.ex.py, w.ex.en, { word: bareZh(w.zh) }));
WORDS.forEach(w => (w.more || []).forEach((e, i) => add('word-extra:' + w.zh + ':' + (i + 1), e.zh, e.py, e.en, { word: bareZh(w.zh) })));
WORDS.forEach(w => { if (!w.rd2) add('wordform:' + w.zh, w.zh, w.py, '', { levelOnly: false }); });
WORDS.forEach(w => (w.note ? (w.note.match(/[\u4e00-\u9fff]+/g) || []) : []).forEach((t, j) => add('word-note:' + w.zh + '.' + j, t, '', '', { levelOnly: true })));
const WEBS = window[N + '_WEBS'] || null;
const SPEAK = window[N + '_SPEAK'] || null;
const LISTEN = window[N + '_LISTEN'] || null;
const cjkRunsAll = (txt) => (txt || '').match(/[\u4e00-\u9fff]+/g) || [];
if (WEBS) {
  WEBS.hubs.forEach(h => h.gaps.forEach((g, i) => add('hub-gap:' + h.hub + ':' + i, g.zh.replace('___', g.ans), '', g.en)));
  WEBS.topics.forEach(t => add('topic-sentence:' + t.name, t.sentence.zh, t.sentence.py, t.sentence.en));
  WEBS.opps.forEach((o, i) => cjkRunsAll(o.note).forEach((t, j) => add('opposites:' + o.a + '/' + o.b + ':note' + j, t, '', '', { levelOnly: true })));
}
if (SPEAK) {
  SPEAK.scenarios.forEach(s => {
    s.ai.forEach((e, i) => { add('scenario:' + s.id + ':ai' + i, e.zh, e.py, e.en); if (e.alt) add('scenario:' + s.id + ':ai' + i + ':alt', e.alt.zh, e.alt.py, e.alt.en); });
    s.you.forEach((e, i) => { add('scenario:' + s.id + ':you' + i, e.zh, e.py, e.en); if (e.alt) add('scenario:' + s.id + ':you' + i + ':alt', e.alt.zh, e.alt.py, e.alt.en); });
    (s.qs || []).forEach((q, i) => { add('scenario:' + s.id + ':q' + i, q.zh, q.py, q.en); q.opts.forEach((o, j) => add('scenario:' + s.id + ':q' + i + ':opt' + j, o.zh, o.py, '', { levelOnly: true })); });
  });
  SPEAK.phrases.forEach((e, i) => add('phrase:' + i, e.zh, e.py, e.en));
}
// listening passages of this level: every line and question is a full sentence (level, pinyin, meaning); the options are checked for level and pinyin
((window.SHANLU_PASSAGES || {})[level] || []).forEach(p => {
  p.lines.forEach((l, i) => add('passage:' + p.id + ':line' + i, l.zh, l.py, l.en));
  p.qs.forEach((q, i) => {
    add('passage:' + p.id + ':q' + i, q.zh, q.py, q.en);
    q.opts.forEach((o, j) => add('passage:' + p.id + ':q' + i + ':opt' + j, o.zh, o.py, '', { levelOnly: true }));
  });
  (p.tf || []).forEach((t, i) => add('passage:' + p.id + ':tf' + i, t.zh, t.py, t.en));
  (p.order || []).forEach((o, i) => add('passage:' + p.id + ':order' + i, o.zh, o.py, o.en));
  if (p.next) p.next.opts.forEach((o, i) => add('passage:' + p.id + ':next' + i, o.zh, o.py, o.en));
  (p.infer || []).forEach((q, i) => { add('passage:' + p.id + ':infer' + i, q.zh, q.py, q.en); q.opts.forEach((o, j) => add('passage:' + p.id + ':infer' + i + ':opt' + j, o.zh, o.py, '', { levelOnly: true })); });
});
if (LISTEN) {
  LISTEN.clips.forEach((c, i) => {
    add('clip:' + i, c.zh, c.py, c.en);
    c.notes.forEach((n, j) => cjkRunsAll(n).forEach((t, k) => add('clip:' + i + ':note' + j + '.' + k, t, '', '', { levelOnly: true })));
  });
}
const EXAM = window[N + '_EXAM'] || null;
if (EXAM && level === '2') {
  // HSK 2 layout: L1 picture + sentence (true/false), L2 dialogue sets, L3/L4 dialogue + question + options, R1 sentence sets, R2 blanks, R3 sentence pairs, R4 question/answer sets
  EXAM.L1.forEach((e, i) => add('exam:L1:' + i, e.zh, e.py, e.en));
  EXAM.L2.forEach((st, a) => st.items.forEach((it, i) => it.say.forEach((l, k) => add('exam:L2:' + a + '.' + i + '.' + k, l.zh, l.py, l.en))));
  ['L3', 'L4'].forEach(p => EXAM[p].forEach((e, i) => { e.say.forEach((l, k) => add('exam:' + p + ':' + i + '.' + k, l.zh, l.py, l.en)); add('exam:' + p + ':' + i + ':question', e.q.zh, e.q.py, e.q.en); e.opts.forEach((o, k) => add('exam:' + p + ':' + i + ':option' + k, o.zh, o.py, '', { levelOnly: true })); }));
  EXAM.R1.forEach((st, a) => st.items.forEach((it, i) => add('exam:R1:' + a + '.' + i, it.zh, it.py, it.en)));
  EXAM.R2.forEach((st, a) => st.items.forEach((it, i) => add('exam:R2:' + a + '.' + i, it.full, it.py, it.en)));
  EXAM.R3.forEach((e, i) => { add('exam:R3:' + i + ':first', e.a.zh, e.a.py, e.a.en); add('exam:R3:' + i + ':second', e.b.zh, e.b.py, e.b.en); });
  EXAM.R4.forEach((st, a) => st.items.forEach((it, i) => { add('exam:R4:' + a + '.' + i + ':question', it.zh, it.py, it.en); add('exam:R4:' + a + '.' + i + ':answer', st.opts[it.ans].zh, st.opts[it.ans].py, st.opts[it.ans].en); }));
}
if (EXAM && level === '3') {
  // HSK 3 layout: L1 dialogue sets for pictures, L2 passage + printed sentence (true/false), L3/L4 dialogue + question + options,
  // R1 sentences matched to replies, R2 blanks, R3 passage + question + options, W1 word order, W2 missing character
  EXAM.L1.forEach((st, a) => st.items.forEach((it, i) => it.say.forEach((l, k) => add('exam:L1:' + a + '.' + i + '.' + k, l.zh, l.py, l.en))));
  EXAM.L2.forEach((e, i) => { e.say.forEach((l, k) => add('exam:L2:' + i + '.' + k, l.zh, l.py, l.en)); add('exam:L2:' + i + ':statement', e.st.zh, e.st.py, e.st.en); });
  ['L3', 'L4'].forEach(p => EXAM[p].forEach((e, i) => { e.say.forEach((l, k) => add('exam:' + p + ':' + i + '.' + k, l.zh, l.py, l.en)); add('exam:' + p + ':' + i + ':question', e.q.zh, e.q.py, e.q.en); e.opts.forEach((o, k) => add('exam:' + p + ':' + i + ':option' + k, o.zh, o.py, '', { levelOnly: true })); }));
  EXAM.R1.forEach((st, a) => { st.items.forEach((it, i) => add('exam:R1:' + a + '.' + i + ':question', it.zh, it.py, it.en)); st.opts.forEach((o, k) => add('exam:R1:' + a + ':reply' + k, o.zh, o.py, o.en)); });
  EXAM.R2.forEach((st, a) => st.items.forEach((it, i) => add('exam:R2:' + a + '.' + i, it.full, it.py, it.en)));
  EXAM.R3.forEach((e, i) => { add('exam:R3:' + i + ':passage', e.zh, e.py, e.en); add('exam:R3:' + i + ':question', e.q.zh, e.q.py, e.q.en); e.opts.forEach((o, k) => add('exam:R3:' + i + ':option' + k, o.zh, o.py, '', { levelOnly: true })); });
  EXAM.W1.forEach((e, i) => add('exam:W1:' + i, e.zh, e.py, e.en, { fragment: true }));
  EXAM.W2.forEach((e, i) => add('exam:W2:' + i, e.full, e.py, e.en));
}
if (EXAM && level === '4') {
  // HSK 4 layout: L1 passage + printed sentence (true/false), L2/L3 dialogue or passage + question + options, R1 blanks, R2 three pieces to put in order, R3 passage + question + options, W1 word order, W2 missing character
  EXAM.L1.forEach((e, i) => { e.say.forEach((l, k) => add('exam:L1:' + i + '.' + k, l.zh, l.py, l.en)); add('exam:L1:' + i + ':statement', e.st.zh, e.st.py, e.st.en); });
  ['L2', 'L3'].forEach(p => EXAM[p].forEach((e, i) => { e.say.forEach((l, k) => add('exam:' + p + ':' + i + '.' + k, l.zh, l.py, l.en)); add('exam:' + p + ':' + i + ':question', e.q.zh, e.q.py, e.q.en); e.opts.forEach((o, k) => add('exam:' + p + ':' + i + ':option' + k, o.zh, o.py, '', { levelOnly: true })); }));
  EXAM.R1.forEach((st, a) => st.items.forEach((it, i) => add('exam:R1:' + a + '.' + i, it.full, it.py, it.en)));
  EXAM.R2.forEach((e, i) => add('exam:R2:' + i, e.zh, e.py, e.en));
  EXAM.R3.forEach((e, i) => { add('exam:R3:' + i + ':passage', e.zh, e.py, e.en); add('exam:R3:' + i + ':question', e.q.zh, e.q.py, e.q.en); e.opts.forEach((o, k) => add('exam:R3:' + i + ':option' + k, o.zh, o.py, '', { levelOnly: true })); });
  EXAM.W1.forEach((e, i) => add('exam:W1:' + i, e.zh, e.py, e.en, { fragment: true }));
  EXAM.W2.forEach((e, i) => add('exam:W2:' + i, e.full, e.py, e.en));
}
if (EXAM && level === '5') {
  // HSK 5 bank: conversations/passages, questions and options (options are level-checked only), cloze passages, statements, passages, ordering and missing-character items
  ['L1', 'L2'].forEach(p => EXAM[p].forEach((e, i) => { e.say.forEach((l, k) => add('exam:' + p + ':' + i + '.' + k, l.zh, l.py, l.en)); add('exam:' + p + ':' + i + ':question', e.q.zh, e.q.py, e.q.en); e.opts.forEach((o, k) => add('exam:' + p + ':' + i + ':option' + k, o.zh, o.py, '', { levelOnly: true })); }));
  EXAM.R1.forEach((e, i) => { add('exam:R1:' + i, e.full, e.py, e.en); e.blanks.forEach((b, j) => b.forEach((o, k) => add('exam:R1:' + i + ':blank' + j + 'option' + k, o.zh, '', '', { levelOnly: true }))); });
  EXAM.R2.forEach((e, i) => { add('exam:R2:' + i + ':passage', e.zh, e.py, e.en); e.opts.forEach((o, k) => add('exam:R2:' + i + ':option' + k, o.zh, o.py, '', { levelOnly: true })); });
  EXAM.R3.forEach((e, i) => { add('exam:R3:' + i + ':passage', e.zh, e.py, e.en); add('exam:R3:' + i + ':question', e.q.zh, e.q.py, e.q.en); e.opts.forEach((o, k) => add('exam:R3:' + i + ':option' + k, o.zh, o.py, '', { levelOnly: true })); });
  EXAM.W1.forEach((e, i) => add('exam:W1:' + i, e.zh, e.py, e.en, { fragment: true }));
  EXAM.W2.forEach((e, i) => add('exam:W2:' + i, e.full, e.py, e.en));
}
if (EXAM && level === '6') {
  // HSK 6 bank: passages with four statements or four questions each, cloze passages, sentences to put back, typed practice
  const o4 = (w, opts) => opts.forEach((o, k) => add(w + ':option' + k, o.zh, o.py, '', { levelOnly: true }));
  const q4 = (w, qs) => qs.forEach((q, j) => { add(w + ':question' + j, q.q.zh, q.q.py, q.q.en); o4(w + ':q' + j, q.opts); });
  const sayL = (w, say) => say.forEach((l, k) => add(w + '.' + k, l.zh, l.py, l.en));
  EXAM.L1.forEach((e, i) => { sayL('exam:L1:' + i, e.say); o4('exam:L1:' + i, e.opts); });
  ['L2', 'L3'].forEach(p => EXAM[p].forEach((e, i) => { sayL('exam:' + p + ':' + i, e.say); q4('exam:' + p + ':' + i, e.qs); }));
  EXAM.R1.forEach((e, i) => { add('exam:R1:' + i, e.full, e.py, e.en); e.blanks.forEach((b, j) => b.forEach((o, k) => add('exam:R1:' + i + ':blank' + j + 'option' + k, o.zh, '', '', { levelOnly: true }))); });
  EXAM.R2.forEach((e, i) => { add('exam:R2:' + i, e.full, e.py, e.en); add('exam:R2:' + i + ':left over', e.sents[5].zh, e.sents[5].py, '', { levelOnly: true }); });
  EXAM.R3.forEach((e, i) => { add('exam:R3:' + i + ':passage', e.zh.replace(/\n/g, ''), e.py, e.en); q4('exam:R3:' + i, e.qs); });
  EXAM.W1.forEach((e, i) => add('exam:W1:' + i, e.zh, e.py, e.en, { fragment: true }));
  EXAM.W2.forEach((e, i) => add('exam:W2:' + i, e.full, e.py, e.en));
}
// free writing (W3/W4, HSK 4 to HSK 6): the model answers, the essay topics and tasks, cut into sentences (the English is for the whole text, so it is left off)
const freeW = (EX) => {
  const cut = (t) => (t.match(/[^。！？]+[。！？]?/g) || []).map(x => x.trim()).filter(Boolean);
  (EX.W3 || []).forEach((e, i) => { if (!e.task) return; add('exam:W3:' + i + ':topic', e.zh, e.py, e.en, { fragment: true }); cut(e.task).forEach((z, k) => add('exam:W3:' + i + ':task' + k, z, '', '')); });   // HSK 6: a practical text
  (EX.W3 || []).forEach((e, i) => cut(e.model).forEach((z, k) => add('exam:W3:' + i + '.' + k, z, '', '')));
  (EX.W4 || []).forEach((e, i) => { add('exam:W4:' + i + ':topic', e.zh, e.py, e.en, { fragment: true }); cut(e.task).forEach((z, k) => add('exam:W4:' + i + ':task' + k, z, '', '')); cut(e.model).forEach((z, k) => add('exam:W4:' + i + '.' + k, z, '', '')); });
};
if (EXAM && (level === '4' || level === '5' || level === '6')) freeW(EXAM);
if (EXAM && level === '1') {
  ['L1', 'R1'].forEach(p => EXAM[p].forEach((e, i) => add('exam:' + p + ':' + i, e.zh, e.py, e.en, { fragment: true })));
  EXAM.L2.forEach((e, i) => add('exam:L2:' + i, e.zh, e.py, e.en));
  EXAM.L3.forEach((s, a) => s.items.forEach((it, i) => it.say.forEach((l, k) => add('exam:L3:' + a + '.' + i + '.' + k, l.zh, l.py, l.en))));
  EXAM.L4.forEach((e, i) => { e.say.forEach((l, k) => add('exam:L4:' + i + '.' + k, l.zh, l.py, l.en)); add('exam:L4:' + i + ':question', e.q.zh, e.q.py, e.q.en); e.opts.forEach((o, k) => add('exam:L4:' + i + ':option' + k, o.zh, o.py, '', { levelOnly: true })); });
  EXAM.R2.forEach((s, a) => s.items.forEach((it, i) => add('exam:R2:' + a + '.' + i, it.zh, it.py, it.en)));
  EXAM.R3.forEach((s, a) => s.items.forEach((it, i) => { add('exam:R3:' + a + '.' + i + ':question', it.zh, it.py, it.en); add('exam:R3:' + a + '.' + i + ':answer', s.opts[it.ans].zh, s.opts[it.ans].py, s.opts[it.ans].en); }));
  EXAM.R4.forEach((s, a) => s.items.forEach((it, i) => add('exam:R4:' + a + '.' + i, it.full, it.py, it.en)));
}
if (GRAM) {
  const cjkRuns = (txt) => (txt || '').match(/[\u4e00-\u9fff]+/g) || [];
  GRAM.lessons.forEach(L => {
    (L.examples || []).forEach((e, i) => add('lesson:' + L.id + ':example' + i, e.zh, e.py, e.en));
    (L.q || []).forEach((q, i) => {
      add('lesson:' + L.id + ':exercise' + (i + 1), q.sentence.zh, q.sentence.py, q.sentence.en);
      (q.levelOnly || []).forEach((t, j) => add('lesson:' + L.id + ':exercise' + (i + 1) + ':wrong' + j, t, '', '', { levelOnly: true }));
      cjkRuns(q.explain).forEach((t, j) => add('lesson:' + L.id + ':exercise' + (i + 1) + ':explain' + j, t, '', '', { levelOnly: true }));
    });
    // the extra review exercises (gmore.json): every level, so the review questions go through the same checks as the lessons
    (L.qx || []).forEach((q, i) => {
      add('lesson:' + L.id + ':extra' + (i + 1), q.sentence.zh, q.sentence.py, q.sentence.en);
      (q.levelOnly || []).forEach((t, j) => add('lesson:' + L.id + ':extra' + (i + 1) + ':wrong' + j, t, '', '', { levelOnly: true }));
    });
    (L.explain || []).concat(L.mistakes || []).forEach((txt, i) => cjkRuns(txt).forEach((t, j) => add('lesson:' + L.id + ':text' + i + '.' + j, t, '', '', { levelOnly: true })));
    cjkRuns(L.title).forEach((t, j) => add('lesson:' + L.id + ':title' + j, t, '', '', { levelOnly: true }));
  });
}
// the write-your-own model answers (gwrite.tsv, shown after the learner writes their own): level and meaning (they have no pinyin)
if (GRAM) (GRAM.points || []).forEach(p => (p.write || []).forEach((w, i) => add('write:' + p.id + ':' + (i + 1), w.zh, '', w.en)));
// Fast speech (Games, D1): the example sentences of the sets at this level (data/games.js; SHANLU_PENDING=1 builds pending sets in)
if (fs.existsSync(path.join(dir, 'games.js'))) {
  require(path.join(dir, 'games.js'));
  (((window.SHANLU_GAMES || {}).fs) || []).filter(S => String(S.lv) === String(level)).forEach(S => S.items.forEach(it => it.ex.forEach((e, i) => add('fast:' + S.id + ':' + it.zh + ':' + (i + 1), e.zh, e.py, e.en))));
}
process.stdout.write(JSON.stringify(out, null, 1));
