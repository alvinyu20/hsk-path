/* The one list of tests (tools/tests.json) is complete and matches the workflows (22 Dec 2026).
 * Fails when: a tools/test-*.js or tools/smoke-test*.js file is on no list (it would run nowhere); a listed file is missing; a file is listed twice;
 * a browser test left out of WebKit gives no reason; a group has no job in ci.yml, or a group with WebKit tests has no job in safari.yml.
 *   node tools/test-tests-list.js */
const fs = require('fs'), path = require('path');
const T = JSON.parse(fs.readFileSync(path.join(__dirname, 'tests.json'), 'utf8'));
let bad = 0; const check = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const listed = [...T.unit, ...Object.keys(T.helpers), ...T.browser.map(b => b.file)];
const seen = new Set();
listed.forEach(f => { check(!seen.has(f), f + ' is listed twice in tools/tests.json'); seen.add(f); check(fs.existsSync(path.join(__dirname, f + '.js')), 'tools/tests.json lists ' + f + '.js, which does not exist'); });
fs.readdirSync(__dirname).filter(f => /^(test-|smoke-test).*\.js$/.test(f)).forEach(f => check(seen.has(f.slice(0, -3)), 'tools/' + f + ' is in no list in tools/tests.json, so it runs nowhere: add it under unit or browser (with a group)'));
T.browser.forEach(b => { check(!!b.group, b.file + ' has no group'); if (b.webkit === false) check(!!b.why, b.file + ' is left out of WebKit without a reason ("why")'); if ('skip' in b) check(typeof b.skip === 'string' && b.skip.length > 10, b.file + ' is skipped without a reason'); });
T.unit.forEach(f => { const src = fs.readFileSync(path.join(__dirname, f + '.js'), 'utf8'); check(!/require\(['"]\.\/pw['"]\)|require\(['"]playwright/.test(src), f + ' needs a browser: list it under browser, not unit'); });
const groupsIn = (wf) => { const s = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', wf), 'utf8'); return new Set([...s.matchAll(/^\s+group:\s*([\w-]+)\s*$/gm)].map(m => m[1])); };
const ci = groupsIn('ci.yml'), sf = groupsIn('safari.yml');
const groups = new Set(T.browser.map(b => b.group)), wkGroups = new Set(T.browser.filter(b => b.webkit !== false).map(b => b.group));
groups.forEach(g => check(ci.has(g), 'group "' + g + '" has no job in .github/workflows/ci.yml'));
wkGroups.forEach(g => check(sf.has(g), 'group "' + g + '" has WebKit tests but no job in .github/workflows/safari.yml'));
ci.forEach(g => check(groups.has(g), 'ci.yml has a job for group "' + g + '", which tools/tests.json does not have'));
sf.forEach(g => check(wkGroups.has(g), 'safari.yml has a job for group "' + g + '", which has no WebKit tests'));
if (bad) { console.log(bad + ' problems with the test list'); process.exit(1); }
console.log('test list complete (' + T.unit.length + ' unit, ' + T.browser.length + ' browser, ' + groups.size + ' groups)');
