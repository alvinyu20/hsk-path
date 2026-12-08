/* The audio list and the manifest: every word and every spoken exam line is in the list to record (with the man's voice for 男 lines),
 * every listed recording exists in audio/, and the manifest is current.   node tools/test-audio.js */
const path = require('path'), fs = require('fs'), cp = require('child_process');
const root = path.join(__dirname, '..');
global.window = {};
[1, 2, 3, 4].forEach((n) => require(path.join(root, 'data', 'hsk' + n + '-words.js')));
let bad = 0;
const SAY_KEYS = new Set(fs.readFileSync(path.join(root, 'content', 'audio-say.tsv'), 'utf8').split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split('\t')[0]));
const fail = (m) => { bad++; console.log('FAIL', m); };
const list = JSON.parse(cp.execSync('node ' + path.join(__dirname, 'audio-texts.js'), { maxBuffer: 1e8 }).toString());
const has = new Set(list.map((e) => e.voice + '|' + e.text));
[1, 2, 3, 4].forEach((n) => window['HSK' + n + '_WORDS'].forEach((w) => {
  // a second reading with no same-sounding stand-in in content/audio-say.tsv (着 zháo, 得 děi) is never recorded; the app says its example instead (rd2Text)
  if (!has.has('f|' + w.zh) && !(w.rd2 && !SAY_KEYS.has(w.zh))) fail('the word ' + w.zh + ' is not in the list to record');
  if (!has.has('f|' + w.ex.zh)) fail('the example of ' + w.zh + ' is not in the list to record');
}));
global.window = {};
[1, 2, 3, 4].forEach((n) => require(path.join(root, 'data', 'hsk' + n + '-exam.js')));
let male = 0;
[1, 2, 3, 4].forEach((n) => { const E = window['HSK' + n + '_EXAM']; Object.keys(E).filter((k) => /^L\d/.test(k)).forEach((k) => JSON.stringify(E[k], (key, v) => { if (v && Array.isArray(v.say)) v.say.forEach((l) => { if (!has.has((l.s === '男' ? 'm' : 'f') + '|' + l.zh)) fail('exam line ' + l.zh + ' (' + l.s + ') is not in the list'); if (l.s === '男') male++; }); return v; })); });
if (!male) fail('no man\'s lines were found in the exams');
// the manifest: every file it names exists, and the site finds the right file for every recording (audiolist.js works the name out from the text)
global.window = {};
require(path.join(root, 'data', 'audio-manifest.js'));
const M = window.SHANLU_AUDIO || {};
// B4: once the recordings live only in the R2 bucket (audio/r2.json "only"), audio/index.json is the record and the files are not here
const R2 = fs.existsSync(path.join(root, 'audio', 'r2.json')) ? JSON.parse(fs.readFileSync(path.join(root, 'audio', 'r2.json'), 'utf8')) : null;
const BASE = R2 ? R2.base.replace(/\/?$/, '/') : '', onR2 = !!(R2 && R2.only);
// the page's security policy must let it load the recordings from there (build-site.js writes it; once it silently dropped the bucket and every recording failed)
if (BASE) { const pol = (/http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(fs.readFileSync(path.join(root, 'index.html'), 'utf8')) || [])[1] || '', o = new URL(BASE).origin;
  ['media-src', 'connect-src'].forEach((d) => { const r = (pol.split(';').map(x => x.trim()).find(x => x.startsWith(d + ' ')) || ''); if (r.split(/\s+/).indexOf(o) < 0) fail('the page may not load the recordings from ' + o + ' (' + d + ' in index.html; run node tools/build-site.js)'); }); }
if ((window.SHANLU_AUDIO_BASE || '') !== BASE) fail('the manifest plays audio from "' + (window.SHANLU_AUDIO_BASE || '') + '" but audio/r2.json says "' + BASE + '"');
Object.keys(M).forEach((k) => {
  if (onR2) return;
  const v = M[k], text = k.replace(/^m\|/, '');
  const f = path.join(root, 'audio', v.indexOf('.') >= 0 ? v : text + '.' + v);
  if (!fs.existsSync(f)) fail('the manifest names ' + path.basename(f) + ' for "' + k + '" but the file is missing');
});
const AL = require(path.join(root, 'audiolist.js'));
const crypto = require('crypto');
['', 'a', '你好', 'm|我很好。', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(64), '😀 emoji ' + '长'.repeat(300)].forEach((t) => {
  if (AL.sha1hex(t) !== crypto.createHash('sha1').update(t).digest('hex')) fail('audiolist.js gets the SHA-1 of "' + t.slice(0, 20) + '" wrong');
});
const INDEX = fs.existsSync(path.join(root, 'audio', 'index.json')) ? JSON.parse(fs.readFileSync(path.join(root, 'audio', 'index.json'), 'utf8')) : {};
let found = 0;
Object.keys(INDEX).forEach((k) => {
  if (!onR2 && !fs.existsSync(path.join(root, 'audio', INDEX[k]))) return;
  const man = /^m\|/.test(k), got = AL.file(man ? k.slice(2) : k, man ? 'm' : '');
  if (got !== BASE + 'audio/' + INDEX[k]) fail('the site would play ' + got + ' for "' + k + '" instead of audio/' + INDEX[k]); else found++;
});
{ let stray = 0; for (let i = 0; i < 3000; i++) if (AL.file('没有录音的句子' + i)) stray++;
  if (stray > 3) fail(stray + ' of 3000 texts without a recording look recorded (the list should almost never match them)'); }
// the manifest is what build-audio.py would write
const before = fs.readFileSync(path.join(root, 'data', 'audio-manifest.js'), 'utf8');
cp.execSync('python3 ' + path.join(__dirname, 'build-audio.py'), { stdio: 'pipe' });
if (fs.readFileSync(path.join(root, 'data', 'audio-manifest.js'), 'utf8') !== before) { fs.writeFileSync(path.join(root, 'data', 'audio-manifest.js'), before); fail('data/audio-manifest.js is out of date (run python3 tools/build-audio.py)'); }
// the listening-check page must at least parse (a stray quote once blanked the whole page)
{
  const html = fs.readFileSync(path.join(root, 'review', 'audio-check.html'), 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  scripts.forEach((code) => { try { new Function(code); } catch (e) { fail('review/audio-check.html has a script error: ' + e.message); } });
  if (!scripts.length) fail('review/audio-check.html has no inline script');
}
if (bad) process.exit(1);
console.log('audio tests passed (' + list.length + ' lines to record, ' + male + ' by the man, ' + found + ' recordings found from their text)');

