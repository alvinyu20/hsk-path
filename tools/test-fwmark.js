/* Unit test for fwmark.js: how the AI's marking of free writing (HSK 4, 5 and 6 mock exams) becomes points.   node tools/test-fwmark.js */
const path = require('path');
const F = require(path.join(__dirname, '..', 'fwmark.js'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const q = { word: '坚持', cap: 'a man swimming' };
check(F.scoreSentence(q, '他每天都坚持游泳。', { errors: [] }).pts === 10, 'a right sentence with the word scores 10');
check(F.scoreSentence(q, '他每天都游泳。', { errors: [] }).pts === 0, 'a sentence without the word scores 0');
check(F.scoreSentence(q, '', {}).pts === 0, 'no answer scores 0');
check(F.scoreSentence(q, '他每天都坚持游泳了了。', { errors: [{ quote: '游泳了了', major: true }, { quote: '每天', major: false }, { quote: '不在这里', major: true }] }).pts === 6, 'a big mistake costs 3, a small one 1, a quote not in the sentence nothing');
check(F.scoreSentence(q, '他每天都坚持游泳。', { errors: [], fits: false, uses_word: false }).pts === 3, 'not fitting the picture costs 4, a misused word 3');
check(F.scoreSentence(q, '坚持游泳', { errors: [] }).pts === 4, 'a sentence under 6 characters scores at most 4');
const essay = '我'.repeat(80);
check(F.scoreLong(50, 80, essay, { content: 10, range: 10, errors: [] }).pts === 50, 'a full essay with top content and range and no mistakes scores full marks');
check(F.scoreLong(50, 80, essay, { content: 8, range: 6, errors: [] }).pts === 42, 'a clear, plain, correct essay is above 80% (42 of 50)');
check(F.scoreLong(50, 80, '我'.repeat(40), { content: 10, range: 10, errors: [] }).pts === 25, 'half the length asked scales the mark to half');
check(F.scoreLong(60, 150, essay, { content: 8, range: 6, errors: [] }).short === true, 'shorter than asked is flagged');
const ten = Array.from({ length: 12 }, (_, i) => ({ quote: '我'.repeat(i + 1), major: true }));
check(F.scoreLong(50, 80, essay, { content: 0, range: 0, errors: ten }).lang === 0, 'language never goes below 0');
check(F.fwErrors([{ quote: '游 泳', fix: 'x' }, { quote: '游泳' }], '他游泳。').length === 1, 'quotes are matched without spaces or punctuation, and kept once');
const p = F.sentPrompt([q], ['他坚持游泳。']);
check(/HSK 4/.test(p.system) && /Word: 坚持\. Sentence: 他坚持游泳。/.test(p.user), 'the sentence prompt names the picture, the word and the sentence');
check(F.sentItems({ items: [{ n: 2, fits: false }, { n: 1, fits: true }] }, [q, q])[0].fits === true, 'marks are matched to items by their number');
const lp = F.longPrompt({ kind: 'wstory', pics: [['⏰', 'a clock'], ['🚕', 'a taxi'], ['🏫', 'a school'], ['😴', 'asleep']] }, '故事', 5);
check(/HSK 5/.test(lp.system) && /1\) a clock, 2\) a taxi/.test(lp.system) && lp.user === '故事', 'the story prompt lists the four pictures in order');
// HSK 6 (1 Jan 2027): the practical text has its own prompt, and a 300-character essay has room for more slips
const pp = F.longPrompt({ kind: 'wessay', prac: true, zh: '图书馆的通知', en: 'A notice from the library', task: '写一个通知', task_en: 'Write a notice' }, '通知', 6);
check(/HSK 6/.test(pp.system) && /a practical text \(图书馆的通知/.test(pp.system) && /right form and tone/.test(pp.system), 'the HSK 6 practical text is marked on its points, form and tone');
check(!/practical text/.test(F.longPrompt({ kind: 'wessay', zh: '钱', en: 'money', task: 'a', task_en: 'b' }, '钱', 6).system), 'the HSK 6 essay is not marked as a practical text');
const five = ten.slice(0, 5), e300 = '我'.repeat(300), e150 = '我'.repeat(150);
check(F.scoreLong(60, 300, e300, { content: 10, range: 10, errors: five }).pts > F.scoreLong(60, 150, e150, { content: 10, range: 10, errors: five }).pts, 'five big mistakes cost less in 300 characters than in 150');
check(F.scoreLong(40, 150, e150, { content: 10, range: 10, errors: [] }).pts === 40, 'a full practical text scores 40');
if (failures) { console.log(failures + ' failed'); process.exit(1); }
console.log('fwmark test passed');
