// Runs the real worker.js against a real (local) D1 database with Miniflare. Run: cd worker && npm install && node test.mjs
import { Miniflare } from 'miniflare';
import { fileURLToPath } from 'url';
import path from 'path';
const here = path.dirname(fileURLToPath(import.meta.url));
let failures = 0;
const check = (c, m) => { if (!c) { failures++; console.log('FAIL', m); } else console.log('ok  ', m); };

export async function makeWorker(bindings = {}, extra = {}) {
  return new Miniflare(Object.assign({
    modules: true, scriptPath: path.join(here, 'worker.js'), compatibilityDate: '2024-09-01', d1Databases: { DB: 'test-db-' + Math.random().toString(36).slice(2) },
    bindings: Object.assign({ ADMIN_KEY: 'admin-secret-key', GROUP_NAME: 'Test crew', ALLOWED_ORIGINS: 'https://friends.example' }, bindings),
  }, extra));
}
const api = (mf) => async (method, p, { body, token, headers } = {}) => {
  const h = Object.assign({ Origin: 'https://friends.example' }, headers || {});
  if (token) h.Authorization = 'Bearer ' + token;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await mf.dispatchFetch('http://worker.test' + p, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  let json = null; try { json = await r.json(); } catch (e) {}
  return { status: r.status, json, headers: r.headers };
};
const stats = (extra) => Object.assign({ asOf: '2026-11-02', last7: [0, 10, 20, 0, 30, 15, 25], streak: 4, lastActive: '2026-11-02', mem: 120, levels: [1, 2], passed: [1] }, extra || {});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mf = await makeWorker();
  const call = api(mf);
  check((await call('GET', '/api/health')).json.ok === true, 'health check answers');

  // joining
  check((await call('POST', '/api/join', { body: { name: '   ' } })).status === 400, 'a blank name is refused');
  check((await call('POST', '/api/join', { body: 'not json' })).status === 400, 'broken JSON is refused');
  check((await call('POST', '/api/join', { body: { invite: 'x'.repeat(5000), name: 'a' } })).status === 413, 'an oversized request is refused');
  const a = await call('POST', '/api/join', { body: { name: '  Alvin  ' } });
  check(a.status === 201 && /^[0-9a-f]{16}$/.test(a.json.id) && /^[0-9a-f]{48}$/.test(a.json.key) && a.json.name === 'Alvin' && a.json.group === 'Test crew', 'joining is open: a first name is all it takes, and it returns an id, a secret key and the group name');
  const A = a.json.id + '.' + a.json.key;
  const b = await call('POST', '/api/join', { body: { name: '<img src=x onerror=alert(1)>Mei\u0007' } });
  check(b.status === 201 && !/[<>\u0007]/.test(b.json.name), 'angle brackets and control characters are removed from names (' + b.json.name + ')');
  const B = b.json.id + '.' + b.json.key;
  check((await call('POST', '/api/join', { body: { name: 'x'.repeat(100) } })).json.name.length === 20, 'names are cut to 20 characters');

  // keys
  check((await call('GET', '/api/group')).status === 401, 'the group list needs a key');
  check((await call('GET', '/api/group', { token: a.json.id + '.' + '0'.repeat(48) })).status === 401, 'a wrong key is refused');
  check((await call('GET', '/api/group', { token: 'zzzz.zzzz' })).status === 401, 'a malformed key is refused');
  const g = await call('GET', '/api/group', { token: A });
  check(g.status === 200 && g.json.group.name === 'Test crew' && g.json.me === a.json.id && g.json.members.length === 3, 'with the key the group list shows everyone');
  const raw = JSON.stringify(g.json);
  check(!raw.includes(a.json.key) && !raw.includes('key_hash'), 'the list never contains keys or key hashes');
  const db = await mf.getD1Database('DB');
  const stored = await db.prepare('SELECT key_hash FROM members WHERE id = ?').bind(a.json.id).first();
  check(stored.key_hash !== a.json.key && /^[0-9a-f]{64}$/.test(stored.key_hash), 'the database holds only a hash of the key');

  // stats
  check((await call('PUT', '/api/me', { token: A, body: { stats: stats() } })).status === 200, 'valid study totals are saved');
  check((await call('PUT', '/api/me', { token: A, body: { stats: stats({ last7: [1, 2, 3] }) } })).status === 400, 'totals with the wrong week length are refused');
  check((await call('PUT', '/api/me', { token: A, body: { stats: stats({ asOf: 'yesterday' }) } })).status === 400, 'totals with a bad date are refused');
  check((await call('PUT', '/api/me', { token: A, body: { stats: stats({ mem: 'lots' }) } })).status === 400, 'totals with text where a number belongs are refused');
  check((await call('PUT', '/api/me', { token: A, body: { stats: 'x'.repeat(5000) } })).status === 413, 'a big stats upload is refused');
  await call('PUT', '/api/me', { token: A, body: { stats: Object.assign(stats({ last7: [5000, 0, 0, 0, 0, 0, -9], streak: 99999999, mem: 1e9, levels: [1, 1, 2, 99, 'x'] }), { words: ['secret', 'list'], email: 'a@b.c' }) } });
  const g2 = (await call('GET', '/api/group', { token: B })).json;
  const mine = g2.members.find((m) => m.id === a.json.id).stats;
  check(mine.last7[0] === 1440 && mine.last7[6] === 0 && mine.streak === 9999 && mine.mem === 100000 && JSON.stringify(mine.levels) === '[1,2,9]', 'numbers are clamped to sensible ranges');
  check(!('words' in mine) && !('email' in mine) && JSON.stringify(Object.keys(mine).sort()) === JSON.stringify(['asOf', 'lastActive', 'last7', 'levels', 'mem', 'passed', 'streak', 'v'].sort()), 'anything other than the study totals is thrown away');
  // the Journey totals: kept in a fixed shape, anything extra thrown away
  await call('PUT', '/api/me', { token: A, body: { stats: stats({ jy: { n: 42, here: 'sichuan', done: { guangdong: '2026-11-03', 'Bad Id': '2026-11-04', hunan: 'soon' }, per: { sichuan: 12, guangdong: 99999, x: 1 }, stops: ['secret'] } }) } });
  const gJy = (await call('GET', '/api/group', { token: B })).json;
  const jyMine = gJy.members.find((m) => m.id === a.json.id).stats.jy;
  check(jyMine && jyMine.n === 42 && jyMine.here === 'sichuan' && JSON.stringify(jyMine.done) === '{"guangdong":"2026-11-03"}' && jyMine.per.sichuan === 12 && jyMine.per.guangdong === 5000 && !('stops' in jyMine), 'Journey totals are kept in shape and anything else is dropped');
  await call('PUT', '/api/me', { token: A, body: { stats: stats({ av: 'panda-plush' }) } });
  check((await call('GET', '/api/group', { token: B })).json.members.find((m) => m.id === a.json.id).stats.av === 'panda-plush', 'the picture a person chose (a souvenir id) is shared with the group');
  await call('PUT', '/api/me', { token: A, body: { stats: stats({ av: '<img src=x onerror=1>' }) } });
  check(!('av' in (await call('GET', '/api/group', { token: B })).json.members.find((m) => m.id === a.json.id).stats), 'a picture that is not a plain souvenir id is thrown away');
  await call('PUT', '/api/me', { token: A, body: { stats: stats({ jy: 'lots' }) } });
  check(!('jy' in (await call('GET', '/api/group', { token: B })).json.members.find((m) => m.id === a.json.id).stats), 'a bad Journey part is ignored without refusing the study totals');
  check((await call('PUT', '/api/me', { token: B, body: { stats: stats() } })).status === 200 && (await call('PUT', '/api/me', { token: B, body: { name: 'Mei K' } })).json.name === 'Mei K', 'a person can rename themselves without resending totals');

  // cheers
  check((await call('POST', '/api/cheer', { token: A, body: { to: a.json.id } })).status === 400, 'you cannot cheer yourself');
  check((await call('POST', '/api/cheer', { token: A, body: { to: 'f'.repeat(16) } })).status === 404, 'cheering someone who is not there fails');
  check((await call('POST', '/api/cheer', { token: A, body: { to: b.json.id } })).status === 200 && (await call('POST', '/api/cheer', { token: A, body: { to: b.json.id } })).status === 200, 'a cheer works, and cheering twice is harmless');
  const g3 = (await call('GET', '/api/group', { token: A })).json;
  const mei = g3.members.find((m) => m.id === b.json.id);
  check(mei.cheers === 1 && mei.cheered === true && g3.members.find((m) => m.id === a.json.id).cheered === false, 'a cheer counts once and shows who gave it');

  // progress: a person's own saved progress, readable only with their own key
  const none = await call('GET', '/api/me/progress', { token: A });
  check(none.status === 200 && none.json.progress === null, 'a person with no saved progress gets null');
  const prog = { v: 1, levels: { 1: { ws: { 你: { see: { s: 2, l: 0, t: 5 } } }, exams: [{ at: 1, mode: 'full', l: 18, r: 18 }] } } };
  check((await call('PUT', '/api/me/progress', { token: A, body: prog })).status === 200, 'saved progress is accepted');
  const back = await call('GET', '/api/me/progress', { token: A });
  check(JSON.stringify(back.json.progress) === JSON.stringify(prog) && back.json.updated > 0, 'and comes back exactly as saved');
  check((await call('GET', '/api/me/progress')).status === 401 && (await call('PUT', '/api/me/progress', { body: prog })).status === 401, 'progress needs a key');
  check((await call('PUT', '/api/me/progress', { token: A, body: { hello: 1 } })).status === 400 && (await call('PUT', '/api/me/progress', { token: A, body: 'not json at all' })).status === 400, 'something that is not saved progress is refused');
  check((await call('PUT', '/api/me/progress', { token: A, body: '{"v":1,"levels":{"1":"' + 'x'.repeat(800000) + '"}}' })).status === 413, 'a huge upload is refused');
  check((await call('GET', '/api/me/progress', { token: B })).json.progress === null, 'another person cannot read it and gets their own (empty) progress');
  check(!JSON.stringify((await call('GET', '/api/group', { token: B })).json).includes('exams'), 'the group list never contains anyone\'s progress');
  await call('PUT', '/api/me/progress', { token: A, body: Object.assign({}, prog, { levels: { 1: { ws: {} } } }) });
  check((await call('GET', '/api/me/progress', { token: A })).json.progress.levels[1].ws && Object.keys((await call('GET', '/api/me/progress', { token: A })).json.progress.levels[1]).length === 1, 'a later save replaces the earlier one');

  // the full answer history (B5): answers sent twice are kept once, bad ones are skipped, and only the person's own key reads them back
  const T0 = Date.now() - 5 * 864e5;
  const ans = []; for (let i = 0; i < 1000; i++) ans.push([T0 + i * 1000, 1 + (i % 5), '学习' + (i % 7), 'sph'[i % 3], 'ahge'[i % 4], 'fcta'[i % 4]]);
  const rl1 = await call('PUT', '/api/me/revlog', { token: A, body: { e: ans } });
  check(rl1.status === 200 && rl1.json.added === 1000 && rl1.json.total === 1000, 'a thousand answers are kept (' + JSON.stringify(rl1.json) + ')');
  const rl2 = await call('PUT', '/api/me/revlog', { token: A, body: { e: ans.slice(990).concat([[T0 + 1e6, 2, '你好', 's', 'g', 'f'], [123, 1, 'x', 's', 'g', 'f'], [T0, 1, '好', 'q', 'g', 'f'], [T0, 0, '好', 's', 'g', 'f'], 'junk']) } });
  check(rl2.status === 200 && rl2.json.added === 1 && rl2.json.total === 1001 && rl2.json.skipped === 4, 'answers sent again are not counted twice and bad ones are skipped (' + JSON.stringify(rl2.json) + ')');
  check((await call('PUT', '/api/me/revlog', { token: A, body: { e: ans.concat([ans[0]]) } })).status === 413, 'more than 1000 answers in one upload is refused');
  check((await call('PUT', '/api/me/revlog', { token: A, body: { x: 1 } })).status === 400 && (await call('PUT', '/api/me/revlog', { body: { e: [] } })).status === 401, 'the upload needs the right shape and a key');
  const page1 = await call('GET', '/api/me/revlog?n=600', { token: A });
  check(page1.status === 200 && page1.json.e.length === 600 && page1.json.more === true && page1.json.total === 1001 && page1.json.first === T0, 'the history reads back oldest first, a page at a time');
  check(JSON.stringify(page1.json.e[0].slice(0, 6)) === JSON.stringify(ans[0]) && page1.json.e[0][6] === null && page1.json.e[0][7] === null, 'an answer comes back exactly as sent (no p and s: an older app)');
  const page2 = await call('GET', '/api/me/revlog?after=' + page1.json.e[599][0], { token: A });
  check(page2.json.e.length === 401 && page2.json.more === false && page2.json.e[400][2] === '你好', 'the next page starts after the last one and ends the history');
  check((await call('GET', '/api/me/revlog', { token: B })).json.total === 0 && (await call('GET', '/api/me/revlog?after=abc', { token: A })).status === 400, 'another person gets their own (empty) history; a bad query is refused');
  // 25 Dec: the model's recall chance and stability before each answer (p, s), the kinds d, l, w; an answer stored without p and s gets them when sent again
  const TP = T0 + 2e6;
  const rl3 = await call('PUT', '/api/me/revlog', { token: A, body: { e: [[TP, 1, '听', 'h', 'g', 'd', 0.873, 12.5], [TP + 1, 1, '听', 'h', 'g', 'l', null, null], [TP + 2, 1, '看', 's', 'a', 'w', 0.4, 2], [TP + 3, 1, '看', 's', 'g', 'x', 0.9, 3], [TP + 5, 1, '看', 'p', 'g', 'v', 0.7, 3], [TP + 4, 1, '看', 'p', 'g', 't', 7, -1], [ans[5][0], ans[5][1], ans[5][2], ans[5][3], ans[5][4], ans[5][5], 0.812, 30.25]] } });
  check(rl3.status === 200 && rl3.json.v2 === true && rl3.json.added === 5 && rl3.json.skipped === 1, 'the Worker says v2, stores the new kinds and skips an unknown one (' + JSON.stringify(rl3.json) + ')');
  const rlBack = (await call('GET', '/api/me/revlog?after=' + (TP - 1), { token: A })).json.e;
  check(rlBack.length === 5 && rlBack[0][6] === 0.873 && rlBack[0][7] === 12.5 && rlBack[1][6] === null && rlBack[2][5] === 'w', 'p and s come back with the answer (null when not sent)');
  check(rlBack[3][6] === null && rlBack[3][7] === null, 'an out-of-range p or s is stored as null, the answer itself is kept');
  const again = (await call('GET', '/api/me/revlog?n=6', { token: A })).json.e[5];
  check(again[6] === 0.812 && again[7] === 30.25 && rl3.json.total === 1006, 'an answer stored before without p and s gets them when it is sent again, and is not counted twice');
  { // a database made before 25 Dec has the answer table without p and s: the Worker adds the two columns and keeps the old answers
    const ow = await makeWorker(); const odb = await ow.getD1Database('DB'); const ocall = api(ow);
    await odb.prepare('CREATE TABLE revlog (member_id TEXT NOT NULL, at INTEGER NOT NULL, w TEXT NOT NULL, sk TEXT NOT NULL, lv INTEGER NOT NULL, g TEXT NOT NULL, k TEXT NOT NULL, PRIMARY KEY (member_id, at, w, sk)) WITHOUT ROWID').run();
    await odb.prepare("INSERT INTO revlog VALUES ('old', 1790000000000, '好', 's', 1, 'g', 'f')").run();
    const oj = await ocall('POST', '/api/join', { body: { name: 'Old' } }); const OK = oj.json.id + '.' + oj.json.key;
    const op = await ocall('PUT', '/api/me/revlog', { token: OK, body: { e: [[Date.now() - 1000, 1, '好', 's', 'g', 'f', 0.9, 4]] } });
    const cols = (await odb.prepare('PRAGMA table_info(revlog)').all()).results.map((c) => c.name);
    const kept = await odb.prepare("SELECT COUNT(*) AS n FROM revlog WHERE member_id = 'old'").first();
    check(op.status === 200 && op.json.added === 1 && cols.indexOf('p') >= 0 && cols.indexOf('s') >= 0 && kept.n === 1, 'an answer table from before 25 Dec gets the p and s columns and keeps its answers');
    await ow.dispose();
  }

  // admin
  check((await call('GET', '/api/admin/members')).status === 401 && (await call('GET', '/api/admin/members', { headers: { 'X-Admin-Key': 'nope' } })).status === 401, 'the admin list needs the admin key');
  const list = await call('GET', '/api/admin/members', { headers: { 'X-Admin-Key': 'admin-secret-key' } });
  check(list.status === 200 && list.json.members.length === 3 && !JSON.stringify(list.json).includes('key_hash'), 'the admin can list people');
  const gone = await call('DELETE', '/api/admin/members/' + b.json.id, { headers: { 'X-Admin-Key': 'admin-secret-key' } });
  check(gone.status === 200 && (await call('GET', '/api/group', { token: B })).status === 401, 'a removed person loses access');
  check((await call('GET', '/api/group', { token: A })).json.members.length === 2, 'and disappears from the list');

  // leaving
  check((await call('DELETE', '/api/me', { token: A })).status === 200 && (await call('GET', '/api/group', { token: A })).status === 401, 'leaving the group removes the person');
  check((await db.prepare('SELECT COUNT(*) AS n FROM progress WHERE member_id = ?').bind(a.json.id).first()).n === 0, 'leaving also deletes the saved progress');
  check((await db.prepare('SELECT COUNT(*) AS n FROM revlog WHERE member_id = ?').bind(a.json.id).first()).n === 0 && !(await db.prepare('SELECT n FROM revlog_n WHERE member_id = ?').bind(a.json.id).first()), 'and the answer history');
  check((await call('GET', '/api/nothing', { token: 'x' })).status === 401 && (await call('POST', '/api/nothing')).status === 401, 'unknown routes need a key too');

  // cors
  const ok = await call('GET', '/api/health');
  check(ok.headers.get('access-control-allow-origin') === 'https://friends.example', 'the allowed site gets a CORS header');
  const bad = await call('GET', '/api/health', { headers: { Origin: 'https://evil.example' } });
  check(!bad.headers.get('access-control-allow-origin'), 'another site gets no CORS header');
  const pre = await mf.dispatchFetch('http://worker.test/api/group', { method: 'OPTIONS', headers: { Origin: 'https://friends.example', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } });
  check(pre.status === 204 && /authorization/i.test(pre.headers.get('access-control-allow-headers')), 'the browser preflight is answered');
  await mf.dispose();

  // limits and switches
  const small = await makeWorker({ MAX_MEMBERS: '2' });
  const c2 = api(small);
  await c2('POST', '/api/join', { body: { name: 'a' } }); await c2('POST', '/api/join', { body: { name: 'b' } });
  check((await c2('POST', '/api/join', { body: { name: 'c' } })).status === 409, 'the group stops at the member limit');
  await small.dispose();
  // an optional INVITE_CODE closes the group to new people (the site's own join form does not ask for one)
  const closed = await makeWorker({ INVITE_CODE: 'ABCD-EFGH-JKLM' });
  const cc = api(closed);
  check((await cc('POST', '/api/join', { body: { invite: 'WRONG', name: 'Mei' } })).status === 403, 'with INVITE_CODE set, a wrong code is refused');
  check((await cc('POST', '/api/join', { body: { name: 'Mei' } })).status === 403, 'with INVITE_CODE set, a missing code is refused');
  check((await cc('POST', '/api/join', { body: { invite: 'abcd efgh-jklm', name: 'Mei' } })).status === 201, 'with INVITE_CODE set, the code works in any case and spacing');
  await closed.dispose();
  const open = await makeWorker({ ALLOWED_ORIGINS: '*' });
  check((await api(open)('GET', '/api/health', { headers: { Origin: 'https://anything.example' } })).headers.get('access-control-allow-origin') === '*', 'ALLOWED_ORIGINS=* allows any site');
  await open.dispose();

  // saved progress must be real JSON of a known shape (the Worker now parses it; sizes are held to what the free plan's 10 ms allows)
  const pw = await makeWorker();
  const cp = api(pw);
  const P = (await cp('POST', '/api/join', { body: { name: 'Pat' } })).json; const PT = P.id + '.' + P.key;
  const put = (body, q) => cp('PUT', '/api/me/progress' + (q || ''), { token: PT, body });
  check((await put('{"v":1,"levels":{broken}}')).status === 400 && (await put('{"v":1,"levels":[]}')).status === 400 && (await put('{"v":1,"levels":{},"person":[]}')).status === 400, 'text that only starts and ends like progress, or has the wrong shape, is refused');
  check((await put('{"v":2,"gz":"not base64!"}')).status === 400 && (await put('{"v":2,"gz":"QUJD","extra":1}')).status === 400 && (await put('{"v":3,"gz":"QUJD"}')).status === 400, 'a compressed save must be exactly {v:2, gz:<base64>}');
  check((await put('{"v":2,"gz":"QUJD"}')).status === 200 && (await cp('GET', '/api/me/progress', { token: PT })).json.progress.gz === 'QUJD', 'the compressed form is accepted and comes back as saved');
  check((await put('{"v":1,"levels":{"1":{"ws":{"x":"' + 'y'.repeat(450000) + '"}}}}')).status === 413, 'a plain save over 400,000 characters is refused (it would be too slow to check)');
  check((await put('{"v":2,"gz":"' + 'A'.repeat(600000) + '"}')).status === 200, 'a compressed save up to 700,000 characters is accepted');
  check((await put('{"v":2,"gz":"' + 'A'.repeat(720000) + '"}')).status === 413, 'and over that it is refused');
  check((await put('{"v":1,"levels":{"1":{"xp":5}},"person":{"prefs":{}}}')).status === 200 && (await cp('GET', '/api/me/progress', { token: PT })).json.progress.levels[1].xp === 5, 'a normal save with the person\'s settings works');

  // saving with a base version: a device that did not see the latest save is told so
  const Q = (await cp('POST', '/api/join', { body: { name: 'Quin' } })).json; const QT = Q.id + '.' + Q.key;
  const qput = (body, q) => cp('PUT', '/api/me/progress' + (q || ''), { token: QT, body });
  const v1 = await qput({ v: 1, levels: { 1: { xp: 1 } } }, '?base=0');
  check(v1.status === 200 && v1.json.updated > 0, 'the first save with base 0 works and reports its version number');
  check((await cp('GET', '/api/me/progress', { token: QT })).json.updated === v1.json.updated, 'the version number is what a later download reports');
  check((await qput({ v: 1, levels: { 1: { xp: 2 } } }, '?base=0')).status === 412, 'saving again as if nothing was there is refused (another device saved first)');
  const v2 = await qput({ v: 1, levels: { 1: { xp: 3 } } }, '?base=' + v1.json.updated);
  check(v2.status === 200 && v2.json.updated > v1.json.updated, 'saving from the latest version works and the number goes up');
  check((await qput({ v: 1, levels: { 1: { xp: 4 } } }, '?base=' + v1.json.updated)).status === 412 && (await cp('GET', '/api/me/progress', { token: QT })).json.progress.levels[1].xp === 3, 'saving from an older version is refused and the stored copy is untouched');
  check((await qput({ v: 1, levels: { 1: { xp: 5 } } }, '?base=abc')).status === 400, 'a made-up base number is refused');
  const v3 = await qput({ v: 1, levels: { 1: { xp: 6 } } });
  check(v3.status === 200 && v3.json.updated > v2.json.updated, 'saving without a base still works (last save wins, as before) and the number still goes up');
  const race = await Promise.all([1, 2, 3, 4].map((i) => qput({ v: 1, levels: { 1: { xp: 100 + i } } }, '?base=' + v3.json.updated)));
  check(race.filter((r) => r.status === 200).length === 1 && race.filter((r) => r.status === 412).length === 3, 'four devices saving at the same moment from the same version: exactly one wins');
  await pw.dispose();

  // too many wrong invite codes (only when INVITE_CODE is set)
  const jw = await makeWorker({ INVITE_CODE: 'ABCD-EFGH-JKLM' });
  const cj = api(jw);
  let last = 0; for (let i = 0; i < 8; i++) last = (await cj('POST', '/api/join', { body: { invite: 'WRONG-' + i, name: 'x' } })).status;
  check(last === 403, 'eight wrong codes are each answered "wrong code"');
  check((await cj('POST', '/api/join', { body: { invite: 'WRONG-9', name: 'x' } })).status === 429, 'the ninth is answered "slow down"');
  check((await cj('POST', '/api/join', { body: { invite: 'ABCD-EFGH-JKLM', name: 'Real' } })).status === 429, 'and so is the right code, from that same network, for the next hour');
  check((await cj('POST', '/api/join', { body: { invite: 'ABCD-EFGH-JKLM', name: 'Real' }, headers: { 'CF-Connecting-IP': '203.0.113.9' } })).status === 201, 'a different network is not affected');
  await jw.dispose();
  // open joining is limited too: 20 joins an hour from one network
  const ow = await makeWorker({ MAX_MEMBERS: '60' });
  const co = api(ow);
  let lastOpen = 0; for (let i = 0; i < 20; i++) lastOpen = (await co('POST', '/api/join', { body: { name: 'N' + i } })).status;
  check(lastOpen === 201, 'twenty people can join from one network in an hour');
  check((await co('POST', '/api/join', { body: { name: 'Extra' } })).status === 429, 'the twenty-first is answered "slow down"');
  check((await co('POST', '/api/join', { body: { name: 'Elsewhere' }, headers: { 'CF-Connecting-IP': '203.0.113.9' } })).status === 201, 'a different network is not affected');
  await ow.dispose();

  // single-use invite codes (only used when INVITE_CODE is set)
  const iw = await makeWorker({ MAX_MEMBERS: '3', INVITE_CODE: 'ABCD-EFGH-JKLM' });
  const ci = api(iw);
  check((await ci('POST', '/api/admin/invites')).status === 401 && (await ci('POST', '/api/admin/invites', { headers: { 'X-Admin-Key': 'nope' } })).status === 401, 'making single-use codes needs the admin key');
  const inv = await ci('POST', '/api/admin/invites', { headers: { 'X-Admin-Key': 'admin-secret-key' } });
  check(inv.status === 201 && /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(inv.json.code) && inv.json.valid_days === 7, 'a single-use code looks like XXXX-XXXX-XXXX (' + inv.json.code + ')');
  const dbi = await iw.getD1Database('DB');
  check(!JSON.stringify(await dbi.prepare('SELECT * FROM invites').all()).includes(inv.json.code.replace(/-/g, '')), 'the database holds only a hash of it');
  const j1 = await ci('POST', '/api/join', { body: { invite: inv.json.code.toLowerCase().replace(/-/g, ' '), name: 'One' } });
  check(j1.status === 201, 'the code joins one person, in any case and spacing');
  check((await ci('POST', '/api/join', { body: { invite: inv.json.code, name: 'Two' } })).status === 403, 'and works only once');
  const inv2 = (await ci('POST', '/api/admin/invites', { headers: { 'X-Admin-Key': 'admin-secret-key' } })).json.code;
  const both = await Promise.all([1, 2, 3].map((i) => ci('POST', '/api/join', { body: { invite: inv2, name: 'R' + i } })));
  check(both.filter((r) => r.status === 201).length === 1, 'three people using the same single-use code at the same moment: one gets in');
  const inv3 = (await ci('POST', '/api/admin/invites', { headers: { 'X-Admin-Key': 'admin-secret-key' } })).json.code;
  await dbi.prepare('UPDATE invites SET created_at = ? WHERE 1 = 1').bind(Date.now() - 8 * 864e5).run();
  const stale = await ci('POST', '/api/join', { body: { invite: inv3, name: 'Late' } });
  check(stale.status === 403, 'a single-use code older than 7 days no longer works');
  await iw.dispose();
  const fw = await makeWorker({ MAX_MEMBERS: '1', INVITE_CODE: 'ZZZZ-ZZZZ-ZZZZ' });
  const cf = api(fw);
  check((await cf('POST', '/api/join', { body: { invite: 'ANYTHING', name: 'a' } })).status === 403, 'with a standing code set, an unknown code is refused');
  const f1 = (await cf('POST', '/api/admin/invites', { headers: { 'X-Admin-Key': 'admin-secret-key' } })).json.code;
  const f2 = (await cf('POST', '/api/admin/invites', { headers: { 'X-Admin-Key': 'admin-secret-key' } })).json.code;
  check((await cf('POST', '/api/join', { body: { invite: f1, name: 'First' } })).status === 201, 'a single-use code alone is enough to join');
  check((await cf('POST', '/api/join', { body: { invite: f2, name: 'Second' } })).status === 409, 'a full group refuses a code...');
  const dbf = await fw.getD1Database('DB');
  check((await dbf.prepare('SELECT used_at FROM invites WHERE code_hash = (SELECT code_hash FROM invites WHERE used_at IS NULL LIMIT 1)').first()) !== null, '...and the code is not used up by that refusal');
  await fw.dispose();
  // the group size is held even under a rush
  const rw = await makeWorker({ MAX_MEMBERS: '2' });
  const cr = api(rw);
  const rush = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => cr('POST', '/api/join', { body: { name: 'P' + i } })));
  const dbr = await rw.getD1Database('DB');
  check(rush.filter((r) => r.status === 201).length === 2 && rush.filter((r) => r.status === 409).length === 4 && (await dbr.prepare('SELECT COUNT(*) AS n FROM members').first()).n === 2, 'six people joining at once into a group of two: exactly two get in');
  await rw.dispose();

  // ---- shared AI: the relay to Qwen (the upstream is a stub; no real key is used) ----
  const seen = [];
  let upstreamMode = 'ok';
  const stub = async (req) => {
    const body = await req.json().catch(() => null);
    seen.push({ url: req.url, auth: req.headers.get('authorization'), body });
    if (upstreamMode === 'down') return new Response(JSON.stringify({ error: { message: 'Service unavailable' } }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    if (/generation$/.test(req.url)) return new Response(JSON.stringify({ output: { audio: { url: 'http://audio.example/x.wav' } } }), { headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"verdict":"pass"}' } }] }), { headers: { 'Content-Type': 'application/json' } });
  };
  const aiw = await makeWorker({ ALI_KEY: 'test-ali-key', AI_DAILY_LIMIT: '5', AI_GLOBAL_DAILY_LIMIT: '8', AI_TIMEZONE: 'America/Los_Angeles' }, { outboundService: stub });
  const ca = api(aiw);
  const aj1 = (await ca('POST', '/api/join', { body: { name: 'One' } })).json, aj2 = (await ca('POST', '/api/join', { body: { name: 'Two' } })).json;
  const T1 = aj1.id + '.' + aj1.key, T2 = aj2.id + '.' + aj2.key;
  const chatBody = (o) => ({ feature: 'meaning', body: Object.assign({ model: 'qwen-plus', max_tokens: 200, messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }], response_format: { type: 'json_object' } }, o || {}) });
  check((await ca('GET', '/api/ai/status')).status === 401, 'the AI status needs a key');
  check((await ca('POST', '/api/ai/chat', { body: chatBody() })).status === 401, 'an AI call needs a key');
  const st0 = (await ca('GET', '/api/ai/status', { token: T1 })).json;
  check(st0.on === true && st0.used === 0 && st0.limit === 5 && st0.left === 5 && /^\d{4}-\d{2}-\d{2}$/.test(st0.day), 'the status shows the daily limit and nothing used yet');
  const r1 = await ca('POST', '/api/ai/chat', { token: T1, body: chatBody() });
  check(r1.status === 200 && r1.json.data.choices[0].message.content.includes('pass') && r1.json.ai.used === 1 && r1.json.ai.left === 4, 'a chat call is passed on and counted');
  check(seen[0].auth === 'Bearer test-ali-key' && seen[0].url.includes('dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions') && seen[0].body.model === 'qwen-plus' && seen[0].body.max_tokens === 200, 'the Worker adds the key and sends the Singapore address');
  check(!JSON.stringify(r1.json).includes('test-ali-key'), 'the key never comes back to the app');
  check((await ca('POST', '/api/ai/chat', { token: T1, body: chatBody({ model: 'qwen-max' }) })).status === 400, 'a model that is not on the list is refused');
  check((await ca('POST', '/api/ai/chat', { token: T1, body: chatBody({ model: 'qwen3-asr-flash' }) })).status === 400, 'the voice-recognition model cannot be used for chat');
  check((await ca('POST', '/api/ai/chat', { token: T1, body: Object.assign(chatBody(), { feature: 'free' }) })).status === 400, 'an unknown feature name is refused');
  check((await ca('POST', '/api/ai/chat', { token: T1, body: 'oops' })).status === 400, 'a broken request is refused');
  check((await ca('POST', '/api/ai/chat', { token: T1, body: chatBody({ messages: [{ role: 'user', content: 'x'.repeat(70000) }] }) })).status === 413, 'a huge chat request is refused');
  await ca('POST', '/api/ai/chat', { token: T1, body: chatBody({ max_tokens: 99999 }) });
  check(seen[seen.length - 1].body.max_tokens === 800, 'the answer length is capped');
  const asr = await ca('POST', '/api/ai/chat', { token: T1, body: { feature: 'asr', body: { model: 'qwen3-asr-flash', messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: 'data:audio/wav;base64,' + 'A'.repeat(200000) } }] }], asr_options: { enable_itn: true, language: 'zh' } } } });
  check(asr.status === 200 && seen[seen.length - 1].body.asr_options.enable_itn === false && seen[seen.length - 1].body.asr_options.language === 'zh', 'voice recognition passes on a longer clip');
  const tts = await ca('POST', '/api/ai/tts', { token: T1, body: { text: '你好', voice: 'Cherry' } });
  check(tts.status === 200 && tts.json.data.output.audio.url.includes('audio.example') && seen[seen.length - 1].body.input.voice === 'Cherry' && seen[seen.length - 1].body.model === 'qwen3-tts-flash', 'a spoken line is made and counted');
  await ca('POST', '/api/ai/chat', { token: T1, body: chatBody({ model: 'qwen-flash' }) });
  const st1 = (await ca('GET', '/api/ai/status', { token: T1 })).json;
  check(st1.used === 5 && st1.left === 0, 'every kind of call counts toward the same daily total (5 used)');
  const over = await ca('POST', '/api/ai/chat', { token: T1, body: chatBody() });
  check(over.status === 429 && over.json.error === 'ai_limit' && seen.length === 5, 'past the daily limit the call is refused before it reaches Alibaba');
  check((await ca('POST', '/api/ai/chat', { token: T2, body: chatBody() })).status === 200, 'another person still has their own allowance');
  upstreamMode = 'down';
  const aBad = await ca('POST', '/api/ai/chat', { token: T2, body: chatBody() });
  check(aBad.status === 502 && aBad.json.error === 'upstream' && aBad.json.upstream === 503, 'a failure at Alibaba is reported as such');
  check((await ca('GET', '/api/ai/status', { token: T2 })).json.used === 1, 'a call that Alibaba could not answer is not counted');
  upstreamMode = 'ok';
  await ca('POST', '/api/ai/chat', { token: T2, body: chatBody() });
  await ca('POST', '/api/ai/chat', { token: T2, body: chatBody() });
  const aj3 = (await ca('POST', '/api/join', { body: { name: 'Three' } })).json; const T3 = aj3.id + '.' + aj3.key;
  const glob = await ca('POST', '/api/ai/chat', { token: T3, body: chatBody() });
  check(glob.status === 429 && glob.json.error === 'ai_busy', 'the whole-group ceiling stops everyone once it is reached (5 + 3 = 8)');
  const rep = (await ca('GET', '/api/admin/ai', { headers: { 'X-Admin-Key': 'admin-secret-key' } })).json;
  check(rep.limit === 5 && rep.group_limit === 8 && rep.on === true && rep.today.some((r) => r.name === 'One' && r.feature === 'meaning') && rep.today.some((r) => r.feature === 'asr') && rep.today.some((r) => r.feature === 'tts') && rep.week.length === 1 && rep.week[0].n === 8 && rep.week[0].people === 2, 'the admin report shows today per person and feature, and the week');
  check((await ca('GET', '/api/admin/ai')).status === 401, 'the admin report needs the admin key');
  check(!JSON.stringify(rep).includes('test-ali-key'), 'the admin report never shows the key');
  check((await ca('POST', '/api/admin/ai/' + aj3.id, { headers: { 'X-Admin-Key': 'admin-secret-key' } })).json.blocked === true, 'the admin can switch one person off');
  const offr = await ca('POST', '/api/ai/chat', { token: T3, body: chatBody() });
  check(offr.status === 403 && offr.json.error === 'ai_off' && (await ca('GET', '/api/ai/status', { token: T3 })).json.on === false, 'a person who is switched off is refused and shown as off');
  check((await ca('DELETE', '/api/admin/ai/' + aj3.id, { headers: { 'X-Admin-Key': 'admin-secret-key' } })).json.blocked === false && (await ca('GET', '/api/ai/status', { token: T3 })).json.on === true, '...and can be switched back on');
  // the fire-at-once case: many calls together never go past the limit
  const rushw = await makeWorker({ ALI_KEY: 'k', AI_DAILY_LIMIT: '3' }, { outboundService: stub });
  const cru = api(rushw);
  const jr = (await cru('POST', '/api/join', { body: { name: 'R' } })).json; const TR = jr.id + '.' + jr.key;
  const burst = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(() => cru('POST', '/api/ai/chat', { token: TR, body: chatBody() })));
  check(burst.filter((r) => r.status === 200).length === 3 && burst.filter((r) => r.status === 429).length === 5, 'eight calls at once with a limit of 3: exactly 3 go through');
  await rushw.dispose();
  // not set up: no key at the Worker
  const nokey = await makeWorker({}, { outboundService: stub });
  const cn = api(nokey); const jn = (await cn('POST', '/api/join', { body: { name: 'N' } })).json; const TN = jn.id + '.' + jn.key;
  const stn = (await cn('GET', '/api/ai/status', { token: TN })).json;
  check(stn.on === false && stn.limit === 200, 'with no ALI_KEY the AI is reported off (default limit 200)');
  check((await cn('POST', '/api/ai/chat', { token: TN, body: chatBody() })).status === 503, 'with no ALI_KEY a call answers "not set up"');
  await nokey.dispose();
  const zero = await makeWorker({ ALI_KEY: 'k', AI_DAILY_LIMIT: '0' }, { outboundService: stub });
  const cz = api(zero); const jz = (await cz('POST', '/api/join', { body: { name: 'Z' } })).json;
  check((await cz('GET', '/api/ai/status', { token: jz.id + '.' + jz.key })).json.on === false, 'a limit of 0 switches the shared AI off');
  await zero.dispose();

  // "Ask about this": shared answers and the report queue (no AI allowance used; works without ALI_KEY too)
  {
    const ask = await makeWorker({}, { outboundService: stub });
    const ck = api(ask);
    const p1 = (await ck('POST', '/api/join', { body: { name: 'P' } })).json, p2 = (await ck('POST', '/api/join', { body: { name: 'Q' } })).json;
    const P1 = p1.id + '.' + p1.key, P2 = p2.id + '.' + p2.key, K = 'ab'.repeat(32), AH = { 'X-Admin-Key': 'admin-secret-key' };
    check((await ck('GET', '/api/ai/ask?k=' + K)).status === 401, 'shared answers need a key');
    check((await ck('GET', '/api/ai/ask?k=nothex', { token: P1 })).status === 400, 'a malformed answer key is refused');
    check((await ck('GET', '/api/ai/ask?k=' + K, { token: P1 })).json.hit === null, 'an unknown question has no shared answer');
    const put = await ck('PUT', '/api/ai/ask', { token: P1, body: { k: K, kind: 'review', title: '别 bié', q: 'Why was I wrong?', by: 'Qwen', a: { answer: '别 means do not.', examples: [{ zh: '别走。', en: 'Don\'t go.' }, 1, 2, 3], card_wrong: false, card_note: '' } } });
    check(put.status === 200, 'an answer can be shared');
    const hit = (await ck('GET', '/api/ai/ask?k=' + K, { token: P2 })).json.hit;
    check(hit && hit.a.answer === '别 means do not.' && hit.a.examples.length === 3 && hit.by === 'Qwen' && hit.n === 1, 'someone else asking the same thing gets the shared answer (examples capped at 3)');
    await ck('PUT', '/api/ai/ask', { token: P2, body: { k: K, kind: 'x', title: 'x', q: 'x', a: { answer: 'other' } } });
    check((await ck('GET', '/api/ai/ask?k=' + K, { token: P2 })).json.hit.a.answer === '别 means do not.', 'a shared answer is not overwritten');
    check((await ck('PUT', '/api/ai/ask', { token: P1, body: { k: K, a: { answer: '' } } })).status === 400, 'an empty answer is refused');
    check((await ck('POST', '/api/ai/report', { token: P1, body: { why: 'nonsense' } })).status === 400, 'a report needs a known reason');
    const r1 = await ck('POST', '/api/ai/report', { token: P1, body: { why: 'answer', k: K, kind: 'review', title: '别 bié', ctx: 'Review card', q: 'Why was I wrong?', a: '别 means do not.', note: 'This explanation is wrong' } });
    check(r1.status === 201, 'a report is queued');
    check((await ck('GET', '/api/ai/ask?k=' + K, { token: P2 })).json.hit === null, 'a shared answer someone reported is not handed out again');
    check((await ck('POST', '/api/ai/report', { token: P2, body: { why: 'answer', k: K, kind: 'review', title: 't', ctx: 'c', q: 'q', a: 'a' } })).json.dup === true, 'the same report is not queued twice');
    await ck('POST', '/api/ai/report', { token: P2, body: { why: 'ai', kind: 'path', title: '不要', ctx: 'Path stop', q: 'Why?', a: 'x', note: 'The card\'s English is wrong' } });
    check((await ck('GET', '/api/admin/reports')).status === 401, 'the report queue needs the admin key');
    const open = (await ck('GET', '/api/admin/reports', { headers: AH })).json.reports;
    check(open.length === 2 && open[0].name === 'P' && open[0].why === 'answer' && open[1].why === 'ai' && open[1].status === 'open', 'the admin sees the open reports with who sent them');
    await ck('POST', '/api/admin/reports/mark', { headers: AH, body: { ids: [open[0].id], status: 'sent' } });
    check((await ck('GET', '/api/admin/reports', { headers: AH })).json.reports.length === 1 && (await ck('GET', '/api/admin/reports?status=all', { headers: AH })).json.reports.length === 2, 'marked reports leave the open list');
    // "I think mine's right" (22 Dec): a learner's typed answer marked wrong, sent for review
    check((await ck('POST', '/api/ai/report', { token: P1, body: { why: 'right', kind: 'review', title: '怎样 · you answered zěnmeyàng', ctx: 'Review card', q: 'zěnmeyàng', a: '怎样 zěnyàng', note: 'The learner thinks their answer should count as right.' } })).status === 201, 'a learner can send an answer they think is right');
    const rr = (await ck('GET', '/api/admin/reports', { headers: AH })).json.reports.find(r => r.why === 'right');
    check(rr && rr.q === 'zěnmeyàng' && rr.a === '怎样 zěnyàng', 'it is in the queue with what was typed and the site\'s answer');
    if (rr) await ck('POST', '/api/admin/reports/mark', { headers: AH, body: { ids: [rr.id], status: 'sent' } });
    check((await ck('GET', '/api/admin/ask', { headers: AH })).json.answers[0].bad === 1, 'the admin can list the shared answers');
    let lim = 0; for (let i = 0; i < 41; i++) { const r = await ck('POST', '/api/ai/report', { token: P2, body: { why: 'card', kind: 'k', title: 't' + i, ctx: 'c', q: 'q', a: 'a' } }); if (r.status === 429) lim++; }
    check(lim >= 1, 'one person can send at most 40 reports a day');
    await ask.dispose();
  }
  // the Worker passes "ask" calls on like other features
  const ra = await ca('POST', '/api/ai/chat', { token: T2, body: Object.assign(chatBody(), { feature: 'ask' }) });
  check(ra.status === 200 || ra.status === 429, 'an "ask" call is a known feature');
  await aiw.dispose();

  // ---- streaming (7 Dec): a chat reply or a voice line passed through as Alibaba makes it ----
  const sseen = [];
  const sstub = async (req) => {
    const body = await req.json().catch(() => null);
    sseen.push({ url: req.url, sse: req.headers.get('x-dashscope-sse'), body });
    const sse = (evs) => new Response(evs.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
    if (/generation$/.test(req.url)) return req.headers.get('x-dashscope-sse') === 'enable' ? sse([{ output: { audio: { data: 'AAAA', url: '' } } }, { output: { audio: { data: '', url: 'https://audio.example/full.wav' }, finish_reason: 'stop' } }]) : new Response(JSON.stringify({ output: { audio: { url: 'http://audio.example/x.wav' } } }), { headers: { 'Content-Type': 'application/json' } });
    if (body && body.stream) return sse([{ choices: [{ delta: { content: '{"reply":{"zh":"你好' } }] }, { choices: [{ delta: { content: '"}}' } }] }]);
    return new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] }), { headers: { 'Content-Type': 'application/json' } });
  };
  const sw = await makeWorker({ ALI_KEY: 'test-ali-key', AI_DAILY_LIMIT: '5', AI_TIMEZONE: 'America/Los_Angeles' }, { outboundService: sstub });
  const cs = api(sw);
  const sj = (await cs('POST', '/api/join', { body: { name: 'Streamer' } })).json; const TS = sj.id + '.' + sj.key;
  const sraw = async (p, body) => { const r = await sw.dispatchFetch('http://worker.test' + p, { method: 'POST', headers: { Origin: 'https://friends.example', Authorization: 'Bearer ' + TS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, type: r.headers.get('content-type') || '', cors: r.headers.get('access-control-allow-origin'), text: await r.text() }; };
  const sc = await sraw('/api/ai/chat', { feature: 'chat', stream: true, body: { model: 'qwen-flash', max_tokens: 300, messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }], response_format: { type: 'json_object' } } });
  check(sc.status === 200 && /event-stream/.test(sc.type) && sc.cors === 'https://friends.example', 'a streamed chat reply comes back as server-sent events, with the CORS header');
  check(/^data: \{"shanlu_ai":\{"used":1,"limit":5,"left":4\}\}/.test(sc.text) && sc.text.includes('你好') && sc.text.includes('[DONE]'), 'the first event is the allowance, then Alibaba\'s events pass through');
  check(sseen[0].body.stream === true && sseen[0].body.response_format && sseen[0].body.max_tokens === 300, 'Alibaba is asked to stream');
  const sm = await sraw('/api/ai/chat', { feature: 'meaning', stream: true, body: { model: 'qwen-plus', max_tokens: 100, messages: [{ role: 'user', content: 'u' }] } });
  check(sm.status === 200 && /json/.test(sm.type) && sseen[1].body.stream === false, 'other features never stream');
  const st = await sraw('/api/ai/tts', { text: '你好', voice: 'Cherry', stream: true });
  check(st.status === 200 && /event-stream/.test(st.type) && sseen[2].sse === 'enable' && st.text.includes('"AAAA"') && st.text.includes('full.wav'), 'a streamed voice line asks Alibaba for SSE and passes the audio chunks through');
  const sn = await sraw('/api/ai/tts', { text: '你好', voice: 'Cherry' });
  check(sn.status === 200 && /json/.test(sn.type) && !sseen[3].sse, 'without stream the voice still comes back as one link');
  check((await cs('GET', '/api/ai/status', { token: TS })).json.used === 4, 'streamed calls count like any other');
  // marking free writing (10 Dec): DeepSeek V4 Pro with thinking, more tokens, no JSON mode while thinking; other models and features stay out
  const gr = await sraw('/api/ai/chat', { feature: 'grade', body: { model: 'deepseek-v4-pro', enable_thinking: true, max_tokens: 99999, messages: [{ role: 'user', content: 'u' }], response_format: { type: 'json_object' } } });
  check(gr.status === 200 && sseen[4].body.model === 'deepseek-v4-pro' && sseen[4].body.enable_thinking === true && sseen[4].body.max_tokens === 6000 && !sseen[4].body.response_format, 'a writing mark goes to DeepSeek with thinking on and room for it');
  check((await sraw('/api/ai/chat', { feature: 'meaning', body: { model: 'deepseek-v4-pro', messages: [{ role: 'user', content: 'u' }] } })).status === 400, 'DeepSeek is only for marking writing');
  check((await sraw('/api/ai/chat', { feature: 'grade', body: { model: 'qwen-max', messages: [{ role: 'user', content: 'u' }] } })).status === 400, 'marking takes only the listed models');
  await sw.dispose();

  // ---- phone reminders (Web Push): the message must decrypt on the phone's side, carry a valid VAPID signature, and go out once a day at the hour asked
  {
    const nodeCrypto = await import('crypto');
    const b64u = (b) => Buffer.from(b).toString('base64url');
    const vapid = nodeCrypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const vj = vapid.privateKey.export({ format: 'jwk' });
    const vapidPub = b64u(Buffer.concat([Buffer.from([4]), Buffer.from(vj.x, 'base64url'), Buffer.from(vj.y, 'base64url')]));
    const ua = nodeCrypto.createECDH('prime256v1'); ua.generateKeys();
    const uaAuth = nodeCrypto.randomBytes(16);
    const got = [];
    const pw2 = await makeWorker({ VAPID_PUBLIC_KEY: vapidPub, VAPID_PRIVATE_KEY: vj.d, PUSH_TEST_HOST: 'https://push.example/' }, {
      outboundService: async (req) => { got.push({ url: req.url, headers: Object.fromEntries(req.headers), body: Buffer.from(await req.arrayBuffer()) }); return new Response('', { status: req.url.includes('/gone') ? 410 : 201 }); }
    });
    const cp = api(pw2);
    const P = (await cp('POST', '/api/join', { body: { name: 'Pia' } })).json; const PT = P.id + '.' + P.key;
    check((await cp('GET', '/api/push', { token: PT })).json.key === vapidPub, 'the reminder key is given to the app');
    const sub = { endpoint: 'https://push.example/abc', p256dh: b64u(ua.getPublicKey()), auth: b64u(uaAuth), tz: 'America/Los_Angeles', hour: 19, n: 12, streak: 5, studied: '2026-01-01' };
    check((await cp('PUT', '/api/push', { token: PT, body: Object.assign({}, sub, { endpoint: 'https://evil.example/x' }) })).status === 400, 'only real push services are accepted as addresses');
    check((await cp('PUT', '/api/push', { token: PT, body: Object.assign({}, sub, { tz: 'Not/AZone' }) })).status === 400, 'a made-up time zone is refused');
    check((await cp('PUT', '/api/push', { token: PT, body: sub })).status === 200, 'a phone can switch reminders on');
    check((await cp('POST', '/api/push/test', { token: PT })).json.ok === true && got.length === 1, '"Send a test" sends one message');
    // decrypt it as the phone would (RFC 8291)
    const m = got[0]; const body = m.body;
    const salt = body.subarray(0, 16), rs = body.readUInt32BE(16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
    const shared = ua.computeSecret(asPub);
    const hk = (saltB, ikm, info, n) => Buffer.from(nodeCrypto.hkdfSync('sha256', ikm, saltB, info, n));
    const ikm = hk(uaAuth, shared, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPub]), 32);
    const cek = hk(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hk(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
    const dec = nodeCrypto.createDecipheriv('aes-128-gcm', cek, nonce); dec.setAuthTag(ct.subarray(ct.length - 16));
    const plain = Buffer.concat([dec.update(ct.subarray(0, ct.length - 16)), dec.final()]);
    check(rs === 4096 && idlen === 65 && plain[plain.length - 1] === 2 && JSON.parse(plain.subarray(0, -1).toString()).title === 'Reminders are on', 'the message decrypts on the phone side (aes128gcm)');
    check(m.headers['content-encoding'] === 'aes128gcm' && /^\d+$/.test(m.headers.ttl), 'it is sent with the Web Push headers');
    const vm = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(m.headers.authorization || '');
    const claims = vm ? JSON.parse(Buffer.from(vm[2], 'base64url').toString()) : {};
    const sigOk = vm && nodeCrypto.verify('sha256', Buffer.from(vm[1] + '.' + vm[2]), { key: vapid.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(vm[3], 'base64url'));
    check(!!sigOk && vm[4] === vapidPub && claims.aud === 'https://push.example' && claims.exp > Date.now() / 1000, 'the VAPID signature checks out with the public key');
    // the hourly cron: 19:00 in Los Angeles on 2026-11-27 is 03:00 UTC on the 28th
    const at19 = Date.UTC(2026, 10, 28, 3, 10), at18 = Date.UTC(2026, 10, 28, 2, 10);
    const worker = await pw2.getWorker();
    got.length = 0;
    await worker.scheduled({ scheduledTime: at18, cron: '7 * * * *' });
    check(got.length === 0, 'no reminder before the hour asked');
    await worker.scheduled({ scheduledTime: at19, cron: '7 * * * *' });
    check(got.length === 1, 'the reminder goes out at the hour asked, in the phone\'s time zone');
    await worker.scheduled({ scheduledTime: at19 + 60000, cron: '7 * * * *' });
    check(got.length === 1, 'and only once that day');
    await cp('PUT', '/api/push', { token: PT, body: Object.assign({}, sub, { studied: '2026-11-27' }) });
    await worker.scheduled({ scheduledTime: at19 + 86400000, cron: '7 * * * *' });
    check(got.length === 2, 'the next day it comes again');
    await cp('PUT', '/api/push', { token: PT, body: Object.assign({}, sub, { studied: '2026-11-29' }) });
    await worker.scheduled({ scheduledTime: at19 + 2 * 86400000, cron: '7 * * * *' });
    check(got.length === 2, 'no reminder on a day the app was already used');
    await cp('PUT', '/api/push', { token: PT, body: Object.assign({}, sub, { endpoint: 'https://push.example/gone' }) });
    await cp('POST', '/api/push/test', { token: PT });
    check((await cp('GET', '/api/push', { token: PT })).json.subs === 1, 'a phone the push service says is gone is removed');
    check((await cp('DELETE', '/api/push', { token: PT, body: { endpoint: sub.endpoint } })).status === 200 && (await cp('GET', '/api/push', { token: PT })).json.subs === 0, 'switching reminders off removes the phone');
    await pw2.dispose();
    const nokey = await makeWorker();
    const cn = api(nokey); const Q = (await cn('POST', '/api/join', { body: { name: 'Quin' } })).json;
    check((await cn('GET', '/api/push', { token: Q.id + '.' + Q.key })).json.key === null, 'without VAPID keys the app is told reminders are not set up');
    await nokey.dispose();
  }

  console.log(failures ? failures + ' worker check(s) failed' : 'all worker checks passed');
  process.exit(failures ? 1 : 0);
}
