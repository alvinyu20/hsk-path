/* Free writing in the HSK 4, 5 and 6 mock exams (W3/W4, 10 Dec): the prompts for the AI that marks it, and how its answer becomes points.
 * The AI only finds the evidence (mistakes quoted from the learner's text, plus judgements of content and range); the points are worked out
 * here, so the same mistakes always cost the same. A mistake whose quote is not in the learner's text is dropped.
 *   sentPrompt(qs, texts) / sentItems(answer, qs)  HSK 4 picture sentences, all in one call
 *   longPrompt(q, text, lv)                        the HSK 5 story, the HSK 6 practical text (q.prac) or an essay
 *   scoreSentence(q, text, mark) -> { pts (of 10), why, errs, better }
 *   scoreLong(P, minLen, text, mark) -> { pts (of P), n, errs, short, content, lang, range, contentWhy, note, better }
 * Used by app.js (window.ShanluFW) and by tools/grade-check.js (the real-AI check, workflow "Writing marks check"). */
(function (root) {
  const VS = /[︀-️]/g;
  const bare = (z) => String(z == null ? '' : z).replace(VS, '');
  const hanCount = (t) => (String(t || '').match(/[一-鿿]/g) || []).length;
  const fwNorm = (t) => String(t || '').replace(/[^一-鿿0-9a-zA-Z]/g, '');
  const clamp01 = (x) => Math.max(0, Math.min(1, Number(x) || 0));
  const RULES = [
    'Flag only real mistakes a teacher would correct: wrong grammar or word order, a wrong or misused word, a wrong character, a missing word the sentence needs. Never flag something that is correct, a correct alternative way of saying it, punctuation, or style.',
    '"major": the grammar is clearly wrong or the meaning is unclear. Not major: a small slip (a wrong character, a missing 的, a measure word).',
    'Copy each mistake\'s exact words from the learner\'s text into "quote" (as short as possible, but enough to find it); each mistake once.',
    'Before you list a mistake, check that your fix is really needed: if a native speaker would accept the learner\'s words as they are, leave them out. Be especially careful with 了: 我买了水果和面包 and 我吃了饭 are correct; flag 了 only when it is truly wrong (doubled, or in a sentence that cannot take it).'
  ].join('\n');
  // the mistakes the AI found, kept only where the quote is really in the text (and once each)
  function fwErrors(list, text) {
    const T = fwNorm(text), seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(e => {
      const q = fwNorm(e && e.quote); if (!q || T.indexOf(q) < 0 || seen[q]) return;
      seen[q] = 1; out.push({ quote:String(e.quote).slice(0, 60), fix:String(e.fix || '').slice(0, 80), why:String(e.why || '').slice(0, 160), major:!!e.major });
    });
    return out;
  }
  // HSK 4 W3: one sentence about a picture with a given word, 10 points. 0 without the word; -3 a big mistake, -1 a small one;
  // -3 when the word is there but used wrongly, -4 when it does not fit the picture; at most 4 for a sentence under 6 characters.
  function scoreSentence(q, text, m) {
    const t = String(text || '').trim(), n = hanCount(t);
    if (!n) return { pts:0, why:'No answer.' };
    const errs = fwErrors(m && m.errors, t);
    if (bare(t).indexOf(bare(q.word)) < 0) return { pts:0, why:'The sentence does not use ' + q.word + '.', errs, better:m && m.better };
    let pts = 10 - errs.reduce((s, e) => s + (e.major ? 3 : 1), 0) - (m && m.uses_word === false ? 3 : 0) - (m && m.fits === false ? 4 : 0);
    if (n < 6) pts = Math.min(pts, 4);
    const why = [m && m.uses_word === false ? q.word + ' is not used the right way.' : '', m && m.fits === false ? 'It does not fit the picture.' : '', n < 6 ? 'Very short.' : ''].filter(Boolean).join(' ');
    return { pts:Math.max(0, pts), why, errs, better:m && m.better };
  }
  // an essay (or the HSK 5 story) worth P points: content 40%, language 40% (from full: -2 a big mistake, -1 a small one, out of 20 shares),
  // range 20%; all of it scaled down when the text is shorter than asked
  function scoreLong(P, minLen, text, m) {
    const t = String(text || '').trim(), n = hanCount(t);
    if (!n) return { pts:0, why:'No answer.', n };
    const errs = fwErrors(m && m.errors, t);
    const content = clamp01((m && m.content) / 10), range = clamp01((m && m.range) / 10);
    // (an essay of 300 characters has room for more slips than one of 150: 20 shares up to 200 characters asked, 30 at 300)
    const lang = clamp01(1 - errs.reduce((s, e) => s + (e.major ? 2 : 1), 0) / Math.max(20, minLen / 10));
    const short = Math.min(1, n / minLen);
    const raw = P * (0.4 * content + 0.4 * lang + 0.2 * range) * short;
    return { pts:Math.max(0, Math.round(raw)), n, errs, short:short < 1, content:Math.round(content * 10), range:Math.round(range * 10), lang:Math.round(lang * 10),
      contentWhy:String((m && m.content_why) || '').slice(0, 240), note:String((m && m.note) || '').slice(0, 300), better:m && m.better };
  }
  function sentPrompt(qs, texts) {
    const system = ['You are a fair, experienced HSK 4 writing examiner. For each item the learner saw a picture (described in English) and a given word, and wrote one Chinese sentence that should use the word and fit the picture.', RULES,
      'For each item also say whether the given word is used correctly ("uses_word") and whether the sentence fits the picture ("fits"; any sensible sentence about it fits), and give the learner\'s sentence with only its mistakes corrected ("better"; the same sentence when it is right).',
      'Reply with JSON only: {"items":[{"n":1,"uses_word":true,"fits":true,"errors":[{"quote":"…","fix":"…","why":"short English reason","major":true}],"better":"…"}]}'].join('\n');
    const user = qs.map((q, i) => (i + 1) + '. Picture: ' + q.cap + '. Word: ' + q.word + '. Sentence: ' + (String(texts[i] || '').trim() || '(no answer)')).join('\n');
    return { system, user };
  }
  function sentItems(d, qs) {
    const items = (d && Array.isArray(d.items)) ? d.items : [];
    return qs.map((q, i) => items.find(x => Number(x.n) === i + 1) || items[i] || {});
  }
  function longPrompt(q, text, lv) {
    const story = q.kind === 'wstory';
    const task = story ? 'a short story (about 100 characters) that follows four pictures in order: ' + q.pics.map((p, i) => (i + 1) + ') ' + p[1]).join(', ') : q.prac ? 'a practical text (' + q.zh + ', ' + q.en + '). Task: ' + q.task + ' (' + q.task_en + ')' : 'an essay on the topic ' + q.zh + ' (' + q.en + '). Task: ' + q.task + ' (' + q.task_en + ')';
    const system = ['You are a fair, experienced HSK ' + lv + ' writing examiner. The learner wrote ' + task + '.', RULES,
      'Also give "content" (0-10: does it do the task' + (story ? ' and follow the four pictures in order' : q.prac ? ', covering every point the task asks for, in the right form and tone for a letter, an email or a notice' : '') + ', with clear, connected ideas?; 8 or more for a clear answer to the task even if simple) with a short reason "content_why", and "range" (0-10: how varied the words and sentence patterns are for HSK ' + lv + ', and linking words such as ' + (lv >= 6 ? '不仅…而且, 与其…不如, 因此, 然而, 至于, 总之' : '因为…所以, 虽然…但是, 然后, 而且') + '; 6 for plain but correct HSK ' + lv + ' writing).',
      'Give "note": one or two sentences of advice in plain English, and "better": the learner\'s text with only its mistakes corrected, nothing else changed.',
      'Reply with JSON only: {"content":0,"content_why":"…","range":0,"errors":[{"quote":"…","fix":"…","why":"short English reason","major":true}],"note":"…","better":"…"}'].join('\n');
    return { system, user:String(text || '').trim() || '(no answer)' };
  }
  const api = { RULES, hanCount, fwNorm, fwErrors, scoreSentence, scoreLong, sentPrompt, sentItems, longPrompt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShanluFW = api;
})(typeof window !== 'undefined' ? window : this);
