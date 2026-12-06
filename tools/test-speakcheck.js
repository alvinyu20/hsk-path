/* Unit test for speakcheck.js (S1/S2): how a line you said is compared with the line you meant.   node tools/test-speakcheck.js */
const path = require('path');
const C = require(path.join(__dirname, '..', 'speakcheck.js'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

const v = (h, t) => C.judge(h, t).v;
check(v('我想喝热茶', '我想喝热茶。') === 'right', 'the same words without punctuation are right');
check(v('我想喝热茶。', '我想喝热茶') === 'right', 'punctuation in what was heard does not matter');
check(v('她是我妹妹', '他是我妹妹。') === 'right', '他 / 她 sound the same, so either is right');
check(v('我再家', '我在家。') === 'right', '在 / 再 sound the same');
check(v('我想喝茶', '我想喝热茶。') === 'close', 'one word missing out of five is close, not right');
check(v('我要买东西', '我想喝热茶。') === 'miss', 'a different sentence is not quite');
check(v('', '我想喝热茶。') === 'miss', 'nothing heard is not quite');
check(v('我想买热茶', '我想卖热茶。') === 'close', 'a different word (买 for 卖) is caught: not right');
check(v('嗯我想喝热茶啊那个', '我想喝热茶。') === 'close', 'a lot of extra words keep it from being right');
check(v('嗯，我想喝热茶。', '我想喝热茶。') === 'right', 'one filler sound is fine');
check(v('一共10块', '一共十块。') === 'right', 'digits are read as Chinese (10 = 十)');
check(v('28块5', '二十八块五。') === 'right', '28 = 二十八');
check(v('105', '一百零五') === 'right' && v('2000', '两千') === 'right' && v('12', '十二') === 'right' && v('120', '一百二十') === 'right', 'numbers: 105, 2000, 12, 120');
check(v('2025年', '二〇二五年') === 'right' && v('2025年', '二零二五年') === 'right', 'years are read digit by digit, with 〇 or 零');
check(C.readInt('10050') === '一万零五十' && C.readInt('15000') === '一万五千', 'ten-thousands');
check(v('我们一点儿去', '我们一点去。') === 'right', 'a 儿 the line does not have is ignored');
check(v('我女', '我女儿。') !== 'right', 'but a 儿 the line has must be said');
const segs = C.judge('我想喝茶', '我想喝热茶。').segs;
check(JSON.stringify(segs) === JSON.stringify([{ t:'我想喝', miss:false }, { t:'热', miss:true }, { t:'茶。', miss:false }]), 'the line comes back with the missing character marked: ' + JSON.stringify(segs));
const b = C.best('我要十个', ['我要五个。', '我要十个。']);
check(b.i === 1 && b.v === 'right', 'with two lines to choose from, the one that was said is picked');
check(C.best('我要五个', ['我要五个。', '我要十个。']).i === 0, 'and the first when that one was said');
check(C.best('', ['我要五个。']).v === 'miss', 'best with nothing heard is not quite');

// P2: long recordings are cut in pauses, never longer than the limit
{
  const rate = 1000, pcm = new Float32Array(rate * 90).map((x, i) => (Math.floor(i / rate) % 7 === 6 ? 0 : Math.sin(i)));   // a 1 s pause every 7 s
  const cs = C.cuts(pcm, rate, 25, 17);
  check(cs.length >= 4 && cs.length <= 6 && cs[0][0] === 0 && cs[cs.length - 1][1] === pcm.length && cs.every((c, i) => c[1] - c[0] <= 25 * rate && (i === 0 || c[0] === cs[i - 1][1])), '90 s is cut into 4-6 pieces of at most 25 s that join up: ' + JSON.stringify(cs.map(c => [c[0] / rate, c[1] / rate])));
  check(cs.slice(0, -1).every(c => Math.floor(c[1] / rate) % 7 === 6), 'every cut falls in a pause');
  check(C.cuts(new Float32Array(rate * 20), rate, 25, 17).length === 1, 'a short recording is one piece');
}
const ct = C.counts('我周末去了公园。公园很大，我很喜欢。');
check(ct.chars === 15 && ct.words > 0 && ct.words < 15, 'counts: 15 characters and fewer different words (' + ct.words + ')');
check(C.counts('我有3个').chars === 4, 'digits count as the characters they are read as');

if (failures) { console.log(failures + ' check(s) failed'); process.exit(1); }
console.log('speak check tests passed');
