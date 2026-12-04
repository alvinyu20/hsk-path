/* S3: the grammar patterns (data/grammar-spots.js, pats) compile in JavaScript, and ShanluSpeak.gram finds each point in its own anchor
 * sentence (the sentence Review uses for it), and not in a sentence of a point it has nothing to do with.   node tools/test-grammar-spots-js.js */
const path = require('path');
global.window = {};
require(path.join(__dirname, '..', 'data', 'grammar-spots.js'));
for (let n = 1; n <= 5; n++) require(path.join(__dirname, '..', 'data', 'hsk' + n + '-grammar.js'));
const C = require(path.join(__dirname, '..', 'speakcheck.js'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const P = window.SHANLU_GSPOTS.pats || {};
const bad = [];
Object.keys(P).forEach(pid => P[pid].forEach(pieces => pieces.forEach(src => { try { new RegExp(src); } catch (e) { bad.push(pid + ': ' + src); } })));
check(Object.keys(P).length >= 360 && !bad.length, Object.keys(P).length + ' points have patterns, and every piece compiles in JavaScript' + (bad.length ? ': ' + bad.slice(0, 5).join(' | ') : ''));
let n = 0, hit = 0; const miss = [];
for (let lv = 1; lv <= 5; lv++) (window['HSK' + lv + '_GRAMMAR'].points || []).forEach(p => {
  const ex = [p.anc && p.anc.zh].concat((p.write || []).map(w => w.zh)).filter(Boolean);
  if (!ex.length || !P[p.id]) return;
  ex.forEach(zh => { n++; if (C.gram(P[p.id], zh)) hit++; else miss.push(p.id + ' ' + zh); });
});
console.log('     ' + hit + ' of ' + n + ' model sentences found (the browser has no word cutter; ' + miss.slice(0, 6).join(' | ') + ')');
check(n > 1000 && hit / n >= 0.9, 'each point is found in at least 90% of its own model sentences (anchor and Write it answers)');
check(C.gram(P['g2-1'], '我比他高。') && !C.gram(P['g2-1'], '我很高。'), '比 is found in 我比他高 and not in 我很高');
check(!C.gram([['在', '里']], '在家。我里') && C.gram([['在', '里']], '我在房间里。'), 'pieces are not matched across a full stop');
if (failures) { console.log(failures + ' check(s) failed'); process.exit(1); }
console.log('grammar pattern (JS) tests passed');
