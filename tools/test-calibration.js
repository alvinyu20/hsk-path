/* Unit test (25 Dec): tools/calibration.py reads an answer log whose answers carry the model's prediction (p, s) and prints the table:
 * predicted vs right, by kind; answers within 8 hours of the previous one are left out; Hard counts as remembered only on a flip card.
 *   node tools/test-calibration.js */
const { execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
let failures = 0;
const check = (c, m) => { if (!c) { failures++; console.log('FAIL', m); } else console.log('ok  ', m); };

const T = Date.UTC(2026, 11, 20);
// p from s and the days since the last review: p = (1 + 19/81 * el / s) ** -0.5
const P = (s, el) => Math.pow(1 + (19 / 81) * el / s, -0.5);
const rows = [];
// 10 flip cards at p(10 days, s 10) = 0.9: 8 Good, 1 Hard (remembered on a flip card), 1 Again -> 90% right
for (let i = 0; i < 10; i++) rows.push([T + i * 1000, 1, '好' + i, 's', i < 8 ? 'g' : i === 8 ? 'h' : 'a', 'f', P(10, 10), 10]);
// 10 typed cards at the same p: 6 Good, 2 Hard (a near miss when typed), 2 Again -> 60% right
for (let i = 0; i < 10; i++) rows.push([T + 20000 + i * 1000, 1, '是' + i, 'p', i < 6 ? 'g' : i < 8 ? 'h' : 'a', 't', P(10, 10), 10]);
// one answer an hour after the previous review (relearning): left out
rows.push([T + 50000, 1, '你', 's', 'g', 'f', P(5, 1 / 24), 5]);
// an older answer with no prediction: left out without --progress
rows.push([T + 60000, 1, '我', 's', 'g', 'c', null, null]);
const f = path.join(os.tmpdir(), 'shanlu-calib-' + process.pid + '.json');
fs.writeFileSync(f, JSON.stringify({ e: rows }));
const out = execFileSync('python3', [path.join(__dirname, 'calibration.py'), f], { encoding: 'utf8' });
fs.unlinkSync(f);
const line = (name) => (out.split('\n').find(l => l.trim().startsWith(name)) || '').trim().split(/\s{2,}/);
check(/20 answers with a prediction/.test(out) && /20 logged exactly, 0 rebuilt/.test(out), 'only answers with a prediction, 8 hours or more after the last review, are counted');
const all = line('all');
check(all[1] === '20' && all[2] === '90.0%' && all[3] === '75.0%', 'all: predicted 90.0%, right 75.0% (' + all.join(' | ') + ')');
const flip = line('flip (self-rated)'), typed = line('typed / said');
check(flip[1] === '10' && flip[3] === '90.0%', 'flip cards: Hard counts as remembered (' + flip.join(' | ') + ')');
check(typed[1] === '10' && typed[3] === '60.0%', 'typed cards: Hard is a near miss (' + typed.join(' | ') + ')');
check(/95% range/.test(out), 'the table gives a 95% range for each line');
console.log(failures ? failures + ' check(s) failed' : 'calibration report tests passed');
process.exit(failures ? 1 : 0);
