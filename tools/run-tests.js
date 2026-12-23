/* Runs tests from tools/tests.json, the one list of tests (22 Dec 2026).
 *
 *   node tools/run-tests.js --unit                  every unit test (no browser); `npm run test:unit`
 *   node tools/run-tests.js --group layout          one group of browser tests (a CI job); add --webkit for the Safari run (leaves out webkit: false)
 *   node tools/run-tests.js --quick                 the browser tests check-quick ui runs (quick: true), in list order
 *   node tools/run-tests.js --list [--webkit]       print the groups and their tests
 *   node tools/run-tests.js smoke-test-path ...     these files only
 *
 * A test with "skip": reason in tools/tests.json is named and not run.
 * --stop  stop at the first failure (check-quick does); otherwise every test runs and the failures are listed at the end.
 * --short print only each test's last line, and the whole output of a failed one.
 * Browser tests get NODE_PATH="$(npm root -g)" when it is not set, and SHANLU_BROWSER=webkit with --webkit. */
const fs = require('fs'), path = require('path'), { spawnSync, execSync } = require('child_process');
const T = JSON.parse(fs.readFileSync(path.join(__dirname, 'tests.json'), 'utf8'));
const args = process.argv.slice(2), has = (k) => args.includes(k), opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const webkit = has('--webkit'), stop = has('--stop'), short = has('--short'), gha = !!process.env.GITHUB_ACTIONS;
const onWebkit = (b) => b.webkit !== false;

if (has('--list')) {
  const groups = {};
  T.browser.forEach(b => { if (!webkit || onWebkit(b)) (groups[b.group] = groups[b.group] || []).push(b.file); });
  Object.keys(groups).forEach(g => console.log(g + ': ' + groups[g].join(' ')));
  if (webkit) T.browser.filter(b => !onWebkit(b)).forEach(b => console.log('  not in WebKit: ' + b.file + ' (' + b.why + ')'));
  process.exit(0);
}

let files = [], browser = true;
if (has('--unit')) { files = T.unit.slice(); browser = false; }
else if (opt('--group')) {
  const g = opt('--group');
  if (!T.browser.some(b => b.group === g)) { console.log('no group "' + g + '" in tools/tests.json'); process.exit(1); }
  files = T.browser.filter(b => b.group === g && (!webkit || onWebkit(b))).map(b => b.file);
}
else if (has('--quick')) files = T.browser.filter(b => b.quick).map(b => b.file);
else {
  files = args.filter(a => !a.startsWith('--') && a !== opt('--group')).map(a => a.replace(/^tools\//, '').replace(/\.js$/, ''));
  browser = files.some(f => T.browser.some(b => b.file === f));
}
// a known failure with a reason (skip) is listed but not run until it is fixed
const skipped = T.browser.filter(b => b.skip && files.indexOf(b.file) >= 0);
skipped.forEach(b => console.log('SKIP ' + b.file + ': ' + b.skip));
files = files.filter(f => !skipped.some(b => b.file === f));
if (!files.length) { console.log('nothing to run' + (webkit ? ' in WebKit' : '')); process.exit(0); }

const env = Object.assign({}, process.env);
if (browser && !env.NODE_PATH) { try { env.NODE_PATH = execSync('npm root -g', { encoding: 'utf8' }).trim(); } catch (e) {} }
if (webkit) env.SHANLU_BROWSER = 'webkit';
const fails = [], t0 = Date.now();
for (const f of files) {
  const file = path.join(__dirname, f + '.js');
  if (!fs.existsSync(file)) { console.log('MISSING ' + f + '.js'); fails.push(f); if (stop) break; continue; }
  if (gha) console.log('::group::' + f);
  const s = Date.now();
  const r = spawnSync(process.execPath, [file], { env, cwd: path.join(__dirname, '..'), encoding: 'utf8', stdio: short || gha ? 'pipe' : 'inherit', maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const ok = r.status === 0, secs = Math.round((Date.now() - s) / 1000);
  if (gha) { process.stdout.write(out); console.log('::endgroup::'); console.log((ok ? 'ok   ' : 'FAIL ') + f + ' (' + secs + ' s)'); }
  else if (short) { const lines = out.trim().split('\n'); console.log(ok ? lines[lines.length - 1] : out + '\nFAILED: ' + f); }
  else if (!ok) console.log('FAILED: ' + f);
  if (!ok) { fails.push(f); if (stop) break; }
}
const mins = Math.round((Date.now() - t0) / 6000) / 10;
if (fails.length) { console.log('\nFailed' + (webkit ? ' in WebKit' : '') + ' (' + fails.length + ' of ' + files.length + ', ' + mins + ' min): ' + fails.join(' ')); process.exit(1); }
console.log('\nAll ' + files.length + ' passed' + (webkit ? ' in WebKit' : '') + ' (' + mins + ' min)');
