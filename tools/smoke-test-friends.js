/* Browser test for the friends board: real site in Chromium, real worker.js on a real (local) D1 database via Miniflare, several "friends" in
 * separate browser contexts. Needs:  cd worker && npm install   (Miniflare).   Usage: node tools/smoke-test-friends.js */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('./pw');
const root = path.join(__dirname, '..');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml' };
const server = require('./test-static').server(root);
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

(async () => {
  if (!fs.existsSync(path.join(root, 'worker', 'node_modules', 'miniflare'))) { console.log('skipped: run "cd worker && npm install" first'); process.exit(0); }
  await new Promise(r => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const openFriends = async (pg, hash) => { await pg.goto(site + (hash || '')); await pg.waitForSelector('.app'); await pg.locator('.navyou .ylink', { hasText: 'Friends' }).click(); await pg.waitForSelector('.frjoin'); };
  const { makeWorker } = await import(path.join(root, 'worker', 'test.mjs'));
  const mf = await makeWorker({ ALLOWED_ORIGINS: 'http://127.0.0.1:' + server.address().port });
  const api = String(await mf.ready).replace(/\/$/, '');
  const browser = await chromium.launch();
  const mk = async (withServer = true) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
    if (withServer) await ctx.addInitScript((u) => { window.SHANLU_FRIENDS_URL = u; }, api);
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    page.puts = 0; page.on('request', r => { if (r.method() === 'PUT' && r.url().includes('/api/me')) page.puts++; });
    return { ctx, page, errors };
  };
  const text = (p) => p.locator('main').innerText();

  // dormant: no server address, no Friends tab
  const off = await mk(false);
  await off.page.goto(site); await off.page.waitForSelector('.app');
  check(await off.page.locator('.navyou .ylink', { hasText: 'Friends' }).count() === 0, 'without a server address there is no Friends tab');
  await off.ctx.close();

  // Alvin joins: the plain site address is enough, and the form asks for a first name only
  const A = await mk();
  await openFriends(A.page);
  check(await A.page.locator('#fr-code').count() === 0 && await A.page.locator('#fr-name').count() === 1, 'the join form asks for a first name and nothing else (no invite code)');
  check(await A.page.locator('.navyou .ylink', { hasText: 'Friends' }).count() === 1, 'with a server address the Friends tab shows');
  await A.page.fill('#fr-name', 'Alvin');
  await A.page.locator('button', { hasText: 'Join group' }).click();
  await A.page.waitForSelector('.frow');
  check((await text(A.page)).toLowerCase().includes('together this week') && await A.page.locator('.frow.me').count() === 1 && (await A.page.locator('header').innerText()).includes('Test crew'), 'joining shows the board with the group name and your own row');
  check(await A.page.evaluate(() => !!JSON.parse(localStorage.getItem('shanlu-friends')).key), 'the key is kept on the device');

  // N9: "Show QR code" draws the personal link as a QR code (the library is loaded only then), and the code holds exactly that link
  check(await A.page.evaluate(() => !window.qrcode), 'the QR library is not loaded until it is asked for');
  await A.page.locator('button', { hasText: 'Show QR code' }).click();
  await A.page.waitForSelector('.fr-qr img');
  const qr = await A.page.evaluate(() => ({ src: document.querySelector('.fr-qr img').getAttribute('src'), link: window.ShanluFriends.makeLink(location.href, JSON.parse(localStorage.getItem('shanlu-friends'))) }));
  const qrLib = require(path.join(root, 'vendor', 'qrcode-generator.js'));
  const qq = qrLib(0, 'M'); qq.addData(qr.link); qq.make();
  check(/#me=[0-9a-f]{16}\.[0-9a-f]{48}/.test(qr.link) && qr.src === 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qq.createSvgTag({ cellSize: 4, margin: 4, scalable: true })), 'the QR code encodes the personal link and nothing else');
  await A.page.locator('button', { hasText: 'Hide QR code' }).click();
  check(await A.page.locator('.fr-qr').count() === 0, 'Hide QR code closes it');

  // numbers that are shared come from every saved progress
  const stats = await A.page.evaluate(() => {
    const d = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
    window.shanlu.setState({ dayMin: 10 });
    window.shanlu.setState({ minLog: { [d(0)]: 10, [d(1)]: 20 }, activity: { [d(0)]: true, [d(1)]: true, [d(2)]: true } });
    window.shanlu.persistNow();
    localStorage.setItem('shanlu-progress-v1-l2', JSON.stringify({ minLog: { [d(0)]: 5 }, ws: {} }));
    return window.shanlu.friendStats();
  });
  check(stats.last7[6] === 15 && stats.last7[5] === 20 && stats.streak >= 3 && stats.levels[0] === 1 && !('ws' in stats) && Object.keys(stats).sort().join() === 'asOf,last7,lastActive,levels,mem,passed,streak', 'shared totals add up minutes across levels and contain nothing else (' + JSON.stringify(stats.last7) + ')');
  await A.page.evaluate(() => window.shanlu.friendsPush({}));

  // Mei joins; her name is shown as plain text
  const B = await mk();
  await openFriends(B.page, '#join=OLD-INVITE-LINK');   // an old invite link is simply ignored
  await B.page.fill('#fr-name', '<b>Mei</b> & co');
  await B.page.locator('button', { hasText: 'Join group' }).click();
  await B.page.waitForSelector('.frow');
  check(await B.page.locator('.frow').count() === 2 && (await text(B.page)).includes('Alvin') && (await text(B.page)).includes('35 min'), 'Mei sees Alvin and his minutes (20 yesterday + 15 today)');
  await B.page.evaluate(() => window.shanlu.setState({ dayMin: 25 }));
  await B.page.evaluate(() => window.shanlu.friendsPush({}));

  // cheers
  await B.page.locator('.frow', { hasText: 'Alvin' }).locator('.fcheer').click();
  await B.page.waitForFunction(() => document.querySelector('.fcheer.on'));
  await A.page.locator('button', { hasText: 'Refresh' }).click();
  await A.page.waitForFunction(() => document.querySelector('.frow.me') && /1 cheer/.test(document.querySelector('.frow.me').innerText));
  check(true, 'a cheer from Mei shows up for Alvin');
  const meiRow = await A.page.evaluate(() => { const r = [...document.querySelectorAll('.frow')].find(x => !x.classList.contains('me')); return { text: r.querySelector('.fname b').textContent, kids: r.querySelector('.fname b').children.length, html: r.innerHTML.includes('<b>Mei</b>') }; });
  check(meiRow.kids === 0 && !meiRow.html && /Mei/.test(meiRow.text) && /&/.test(meiRow.text), 'a name with HTML in it is shown as plain text (' + meiRow.text + ')');
  await A.page.locator('button', { hasText: 'Streak' }).click();
  check(await A.page.locator('.seg2 button.on', { hasText: 'Streak' }).count() === 1, 'the board can be ordered by streak');

  // Home card
  await require('./test-nav').makeNav(A.page)('Home');
  await A.page.waitForSelector('.frhome');
  check((await A.page.locator('.frhome').innerText()).includes('studied today') && await A.page.locator('.frhome .fav').count() === 2, 'Home shows who studied today');

  // Journey: friends see each other's travel totals, coloured map and passport (never the stop names)
  await A.page.evaluate(() => window.shanlu.go('journey'));
  await A.page.locator('.jy-go').click();   // the first flight is free
  await A.page.evaluate(() => window.shanlu.friendsPush({}));
  const shared = await A.page.evaluate(() => window.shanlu.friendStats().jy);
  check(shared && shared.n === 1 && shared.here && Object.keys(shared).sort().join() === 'at,done,here,n,per' && typeof shared.at === 'string' && shared.at.indexOf(shared.here + '.') === 0, 'the Journey totals that are shared hold counts, region names and the stop reached last (a game place, no real location)');
  await B.page.evaluate(() => window.shanlu.go('journey'));
  await B.page.evaluate(() => window.shanlu.friendsRefresh(true));
  await B.page.waitForSelector('.jy-fr');
  check((await B.page.locator('.jy-fr').innerText()).includes('Alvin') && /1 stop/.test(await B.page.locator('.jy-fr').innerText()), 'Mei sees Alvin on the Journey with his stop count');
  await B.page.locator('.jy-fr').click();
  check(await B.page.locator('.jy-fbar').count() === 1 && (await B.page.locator('.jy-fbar').innerText()).includes("Alvin's journey") && await B.page.locator('.jy-now').count() === 0, "Alvin's journey replaces Mei's own panel");
  check(await B.page.locator('.jy-tabs button').count() === 2, 'a friend\'s journey has a Map and a Passport, no Stops');
  await B.page.waitForSelector('.jy-r.here', { timeout: 8000 }).catch(() => {});   // the friend's map can draw a moment after the panel (slow CI machines)
  check(await B.page.locator('.jy-r.here').count() === 1, "the region Alvin is exploring is marked on the map");
  await B.page.locator('.jy-tabs button', { hasText: 'Pass' }).click();
  check((await B.page.locator('.pp-cv-who').innerText()).includes('Alvin') && await B.page.locator('.jy-slot.here').count() === 1, "Alvin's passport cover has his name, and it shows the region in progress");
  await B.page.locator('.jy-fbar .linkbtn').click();
  check(await B.page.locator('.jy-now').count() === 1 && await B.page.locator('.jy-fbar').count() === 0, 'going back shows your own journey again');
  const boardText = await (async () => { await require('./test-nav').makeNav(B.page)('Friends'); await B.page.waitForSelector('.frow'); return text(B.page); })();
  check(/1 stop traveled/.test(boardText), 'the friends board mentions the stops traveled');

  // spaced-out syncing: 30 quick changes cause no extra uploads
  const before = A.page.puts;
  for (let i = 0; i < 30; i++) await A.page.evaluate((i) => window.shanlu.setState({ dayMin: 31 + i }), i);
  await A.page.waitForTimeout(6500);
  check(A.page.puts === before, 'many quick changes do not cause more uploads (the last upload was under 10 minutes ago)');

  // the same person on two devices: progress, exam passes and minutes end up identical on both
  await A.page.evaluate(() => {
    const app = window.shanlu; const ws = JSON.parse(JSON.stringify(app.state.ws));
    ws['你好'].see = { s: 3, l: 0, t: Date.now() }; ws['你好'].prod = { s: 3, l: 0, t: Date.now() };
    app.setState({ ws, exams: [{ at: 1, mode: 'full', l: 18, r: 18, lt: 20, rt: 20 }] });
    app.persistNow();
  });
  await A.page.evaluate(() => window.shanlu.friendsPush({}));
  const link2 = await A.page.evaluate(() => { const v = JSON.parse(localStorage.getItem('shanlu-friends')); return location.href.replace(/#.*$/, '') + '#me=' + v.id + '.' + v.key; });
  const E = await mk();
  await E.page.goto(link2); await E.page.waitForSelector('.frow.me');
  await E.page.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('shanlu-progress-v1') || '{}'); return s.ws && s.ws['你好'] && s.ws['你好'].see.s === 3; });
  check(await E.page.evaluate(() => window.ShanluLevel.unlocked(2) && (JSON.parse(localStorage.getItem('shanlu-progress-v1')).exams || []).length === 1), 'a second device gets your words and your exam pass, so HSK 2 is unlocked there too');
  check(await E.page.evaluate(() => window.shanlu.state.ws['你好'].see.s === 3), 'and the page on the second device already shows them');
  await E.page.evaluate(() => {
    const app = window.shanlu; const ws = JSON.parse(JSON.stringify(app.state.ws));
    ws['谢谢'].see = { s: 4, l: 0, t: Date.now() };
    app.setState({ ws, dayMin: app.state.dayMin + 20 }); app.persistNow();   // studies 20 more minutes on this device
  });
  // a push that finds another sync still running does nothing, so push again (a few times) until the first device has the word
  for (let i = 0; i < 6; i++) {
    await E.page.evaluate(() => window.shanlu.friendsPush({}));
    await A.page.evaluate(() => window.shanlu.friendsPush({}));
    await E.page.evaluate(() => window.shanlu.friendsPush({}));
    if (await A.page.evaluate(() => window.shanlu.state.ws['谢谢'].see.s === 4)) break;
    await A.page.waitForTimeout(700);
  }
  const dbg = (pg) => pg.evaluate(() => ['shanlu-progress-v1', 'shanlu-progress-v1-l2', 'shanlu-progress-v1-all'].map(k => { const s = JSON.parse(localStorage.getItem(k) || 'null'); return s ? [k.slice(-6), s.day, s.dayMin, JSON.stringify(s.minLog), JSON.stringify(s.minDev)] : [k.slice(-6), null]; }));
  if (process.env.DBG) { console.log('A', JSON.stringify(await dbg(A.page))); console.log('E', JSON.stringify(await dbg(E.page))); }
  const sa = await A.page.evaluate(() => window.shanlu.friendStats()), se = await E.page.evaluate(() => window.shanlu.friendStats());
  check(await A.page.evaluate(() => window.shanlu.state.ws['谢谢'].see.s === 4), 'a word studied on the second device appears on the first');
  if (process.env.DBG) console.log("SA", JSON.stringify(sa));
  check(JSON.stringify(sa) === JSON.stringify(se) && sa.mem > 0 && sa.last7[6] === 60 + 5 + 20 && sa.passed.includes(1), 'both devices report identical totals ' + (JSON.stringify(sa) === JSON.stringify(se) ? '' : JSON.stringify(sa) + ' vs ' + JSON.stringify(se)) + ', with minutes from both devices added up (60 on the first, 5 from the HSK 2 save, 20 on the second = ' + sa.last7[6] + ' today)');
  // the person's own settings and notes follow them to every device
  const serverCopy = (pg) => pg.evaluate(async (api) => { const v = JSON.parse(localStorage.getItem('shanlu-friends')); const r = await fetch(api + '/api/me/progress', { headers: { authorization: 'Bearer ' + v.id + '.' + v.key } }); return r.text(); }, api);
  await A.page.evaluate(() => {
    const app = window.shanlu;
    app.lsnStep(2); app.setTtsVoice('Neil'); app.aiHfToggle(); app.memRemember('learner likes hiking');
    app.setState({ aliKeyInput: 'sk-ali-secret' }); app.aliSaveKey();
  });
  await A.page.evaluate(() => window.shanlu.friendsPush({}));
  await E.page.evaluate(() => window.shanlu.friendsPush({}));
  const pe = await E.page.evaluate(() => ({ lvl: window.shanlu.state.lsnLvl, voice: window.shanlu.state.ttsVoice, hf: window.shanlu.state.handsFree, facts: window.shanlu.state.memFacts.map(f => f.t), ali: (JSON.parse(localStorage.getItem('shanlu-ai')).ali || {}).key || null, on: window.shanlu.state.aiOn }));
  check(pe.lvl === 3 && pe.voice === 'Neil' && pe.hf === true && pe.facts.join() === 'learner likes hiking', 'the listening level, chat settings and remembered facts reach the person\'s other device');
  check(pe.ali === null && !(await serverCopy(A.page)).includes('sk-ali-secret'), 'API keys stay on the device by default and are not on the server');
  // sharing API keys needs a passphrase: without one nothing leaves the device, and what is saved is encrypted
  await A.page.evaluate(() => window.shanlu.keySyncToggle());
  await A.page.evaluate(() => window.shanlu.friendsPush({}));
  check(!(await serverCopy(A.page)).includes('sk-ali-secret'), 'switching key sharing on without a passphrase saves no key on the server');
  await A.page.evaluate(async () => { window.shanlu.setState({ keyPassInput: 'short' }); await window.shanlu.keyPassGo(); });
  check(/at least 8/.test(await A.page.evaluate(() => window.shanlu.state.keyMsg)), 'a passphrase under 8 characters is refused');
  await A.page.evaluate(async () => { window.shanlu.setState({ keyPassInput: 'blue kettle 42 morning' }); await window.shanlu.keyPassGo(); });
  await A.page.evaluate(() => window.shanlu.friendsPush({}));
  await E.page.evaluate(() => window.shanlu.friendsPush({}));
  const onServer = await serverCopy(A.page);
  check(!onServer.includes('sk-ali-secret') && onServer.includes('"enc":1'), 'with a passphrase the keys are on the server only as encrypted text');
  const locked = await E.page.evaluate(() => ({ ali: (JSON.parse(localStorage.getItem('shanlu-ai')).ali || {}).key || null, lock: window.shanlu.state.keyLock, keys: window.shanlu.state.syncKeys }));
  check(locked.ali === null && locked.lock === 'need' && locked.keys === true, 'the other device knows keys are waiting but cannot use them without the passphrase');
  await E.page.evaluate(async () => { window.shanlu.setState({ keyPassInput: 'not the passphrase' }); await window.shanlu.keyPassGo(); });
  check((await E.page.evaluate(() => (JSON.parse(localStorage.getItem('shanlu-ai')).ali || {}).key || null)) === null && /does not open/.test(await E.page.evaluate(() => window.shanlu.state.keyMsg)), 'a wrong passphrase on the other device opens nothing');
  await E.page.evaluate(async () => { window.shanlu.setState({ keyPassInput: 'blue kettle 42 morning' }); await window.shanlu.keyPassGo(); });
  const pe2 = await E.page.evaluate(() => ({ ali: (JSON.parse(localStorage.getItem('shanlu-ai')).ali || {}).key || null, on: window.shanlu.state.aiOn, keys: window.shanlu.state.syncKeys, pass: JSON.parse(localStorage.getItem('shanlu-ai')).syncPass }));
  check(pe2.ali === 'sk-ali-secret' && pe2.on === true && pe2.keys === true, 'the right passphrase gives the other device the key');
  check(pe2.pass === 'blue kettle 42 morning' && !(await serverCopy(A.page)).includes('blue kettle'), 'the passphrase stays on the devices and is never on the server');
  await E.page.evaluate(() => { window.shanlu.memForget(0); window.shanlu.lsnStep(1); });
  await E.page.evaluate(() => window.shanlu.friendsPush({}));
  await A.page.evaluate(() => window.shanlu.friendsPush({}));
  const pa = await A.page.evaluate(() => ({ lvl: window.shanlu.state.lsnLvl, facts: window.shanlu.state.memFacts.length }));
  check(pa.lvl === 4 && pa.facts === 0, 'a fact forgotten and a level changed on one device show up on the other');
  await E.page.evaluate(() => window.shanlu.keySyncToggle());
  await E.page.evaluate(() => window.shanlu.friendsPush({}));
  check(!(await serverCopy(E.page)).includes('sk-ali-secret'), 'switching key sharing off removes the keys from the server');
  await A.page.evaluate(() => window.shanlu.friendsPush({}));
  check((await A.page.evaluate(() => JSON.parse(localStorage.getItem('shanlu-ai')).ali.key)) === 'sk-ali-secret' && (await E.page.evaluate(() => JSON.parse(localStorage.getItem('shanlu-ai')).ali.key)) === 'sk-ali-secret', 'the keys stay on the devices that already have them');
  const exp = await A.page.evaluate(() => { window.shanlu.persistNow(); return JSON.stringify(JSON.parse(localStorage.getItem('shanlu-progress-v1'))); });
  check(!exp.includes('sk-ali-secret') && !exp.includes('hiking'), 'none of it is in the progress file that is exported or synced to GitHub');
  // only started words are saved on the server, and a save the server refuses (another device saved in between) is merged and sent again
  const levelCopy = async () => JSON.parse(await serverCopy(A.page)).progress.levels[1];
  const wsOnServer = (await levelCopy()).ws;
  check(Object.keys(wsOnServer).length >= 2 && Object.keys(wsOnServer).length <= 10 && !JSON.stringify(wsOnServer).includes('"l":0') && !('我' in wsOnServer && wsOnServer['我'].see.s === 0), 'the saved copy holds only the few words started (' + Object.keys(wsOnServer).length + ' of 297), with no zero fields');
  let refused = 0, based = 0;
  await A.page.route(/\/api\/me\/progress\?base=/, async (r) => {
    if (r.request().method() === 'PUT') { based++; if (refused < 1) { refused++; await r.fulfill({ status: 412, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"conflict"}' }); return; } }
    await r.continue();
  });
  await A.page.evaluate(() => { const a = window.shanlu; a.setState({ xp: a.state.xp + 7 }); a.persistNow(); });
  const xpA = await A.page.evaluate(() => window.shanlu.state.xp);
  await A.page.evaluate(() => window.shanlu.friendsProgressSync());
  check(refused === 1 && based === 2 && (await levelCopy()).xp === xpA, 'a refused save is merged again and sent a second time with the new version number (' + based + ' tries, then it was saved)');
  await A.page.unroute(/\/api\/me\/progress\?base=/);

  // a reset reaches the other device and stays reset
  A.page.on('dialog', (d) => d.accept());
  await Promise.all([A.page.waitForEvent('load'), A.page.evaluate(() => window.shanlu.resetAll())]);
  await A.page.waitForSelector('.app');
  const resetNow = await A.page.evaluate(() => ({ epoch: window.shanlu.state.epoch, xp: window.shanlu.state.xp, see: window.shanlu.state.ws['你好'].see.s }));
  check(resetNow.epoch > 0 && resetNow.xp === 0 && resetNow.see === 0, 'Reset empties this device and starts a new epoch (saved with a time stamp)');
  await A.page.evaluate(() => window.shanlu.friendsProgressSync());
  const emptied = await levelCopy();
  check(emptied.epoch === resetNow.epoch && Object.keys(emptied.ws).length === 0 && emptied.xp === 0, 'the server copy becomes the empty start');
  await E.page.evaluate(() => window.shanlu.friendsProgressSync());
  const eAfter = await E.page.evaluate(() => ({ epoch: window.shanlu.state.epoch, xp: window.shanlu.state.xp, see: window.shanlu.state.ws['你好'].see.s, other: window.shanlu.state.ws['谢谢'].see.s, mem0: window.shanlu.state.mem0 }));
  check(eAfter.epoch === resetNow.epoch && eAfter.xp === 0 && eAfter.see === 0 && eAfter.other === 0, 'the other device syncs and is reset too, instead of sending the old progress back');
  await E.page.evaluate(() => { const a = window.shanlu; const ws = JSON.parse(JSON.stringify(a.state.ws)); ws['朋友'].see = { s: 2, t: Date.now() }; a.setState({ ws }); a.persistNow(); });
  await E.page.evaluate(() => window.shanlu.friendsProgressSync());
  await A.page.evaluate(() => window.shanlu.friendsProgressSync());
  check(await A.page.evaluate(() => window.shanlu.state.ws['朋友'].see.s === 2 && window.shanlu.state.ws['你好'].see.s === 0), 'study after the reset travels as usual, and the old progress stays gone');
  await E.ctx.close();

  // personal link signs in on another device
  const link = await A.page.evaluate(() => { const v = JSON.parse(localStorage.getItem('shanlu-friends')); return location.href.replace(/#.*$/, '') + '#me=' + v.id + '.' + v.key; });
  const C = await mk();
  await C.page.goto(link); await C.page.waitForSelector('.frow.me');
  check((await text(C.page)).includes('Signed in on this device') && await C.page.locator('.frow').count() === 2 && (await C.page.evaluate(() => location.hash)) === '', 'a personal link signs a second device in, and the key leaves the address bar');
  await C.ctx.close();
  const Cbad = await mk();
  await Cbad.page.goto(site + '#me=' + '0'.repeat(16) + '.' + '1'.repeat(48)); await Cbad.page.waitForSelector('.banner.err');
  check(await Cbad.page.locator('.frjoin').count() === 1 && await Cbad.page.evaluate(() => !localStorage.getItem('shanlu-friends')), 'a wrong personal link is refused and nothing is kept');
  await Cbad.ctx.close();

  // settings follow the person: a daily goal and a new-words limit set on A reach A's second device (signed in with A's link)
  await A.page.evaluate(() => window.shanlu.setState({ mins: 45, nlimit: 7 }));
  await A.page.evaluate(() => window.shanlu.friendsProgressSync());
  const A2 = await mk();
  await A2.page.goto(link); await A2.page.waitForSelector('.frow.me');
  await A2.page.evaluate(() => window.shanlu.friendsProgressSync());
  check(await A2.page.evaluate(() => window.shanlu.state.mins === 45 && window.shanlu.state.nlimit === 7), 'a setting changed on one device (daily goal, new-words limit) reaches the same person\'s other device');
  // coins earned in the All-levels view are kept apart from the levels: they travel too
  await A.page.evaluate(() => localStorage.setItem('shanlu-progress-v1-all', JSON.stringify({ xp: 7777 })));
  await A.page.evaluate(() => window.shanlu.friendsProgressSync());
  await A2.page.evaluate(() => window.shanlu.friendsProgressSync());
  check(await A2.page.evaluate(() => (JSON.parse(localStorage.getItem('shanlu-progress-v1-all')) || {}).xp === 7777), 'coins earned in the All-levels view reach the same person\'s other device');
  // coins earned on both devices before either syncs add up (each device keeps its own count), instead of the larger total winning
  await A.page.evaluate(() => window.shanlu.friendsProgressSync()); await A2.page.evaluate(() => window.shanlu.friendsProgressSync());
  const coin0 = await A.page.evaluate(() => window.shanlu.state.xp);
  await A.page.evaluate(() => window.shanlu.setState({ xp: window.shanlu.state.xp + 30 }));
  await A2.page.evaluate(() => window.shanlu.setState({ xp: window.shanlu.state.xp + 20 }));
  await A.page.evaluate(() => window.shanlu.friendsProgressSync()); await A2.page.evaluate(() => window.shanlu.friendsProgressSync()); await A.page.evaluate(() => window.shanlu.friendsProgressSync());
  const coinA = await A.page.evaluate(() => window.shanlu.state.xp), coinA2 = await A2.page.evaluate(() => window.shanlu.state.xp);
  check(coinA === coin0 + 50 && coinA2 === coin0 + 50, 'coins earned on two devices between syncs both count (' + coin0 + ' + 30 + 20, got ' + coinA + ' and ' + coinA2 + ')');
  // B5: every answer also goes to the server's full history, once, whichever device sends it
  const hist = (pg) => pg.evaluate(async (api) => { const v = JSON.parse(localStorage.getItem('shanlu-friends')); const r = await fetch(api + '/api/me/revlog', { headers: { authorization: 'Bearer ' + v.id + '.' + v.key } }); return r.json(); }, api);
  await A.page.evaluate(() => { const t = Date.now() - 3600e3; window.shanlu.setState({ rlog: (window.shanlu.state.rlog || []).concat([[t, '你好', 's', 'g', 'f'], [t + 1000, '朋友', 'h', 'a', 'a'], [t + 2000, '你好', 'p', 'e', 't']]) }); });
  await A.page.evaluate(() => window.shanlu.friendsProgressSync()); await A.page.evaluate(() => window.shanlu.revlogUpload());
  const h1 = await hist(A.page);
  check(h1.total >= 3 && h1.e.some(e => e[2] === '朋友' && e[3] === 'h' && e[4] === 'a' && e[5] === 'a' && e[1] === 1), 'answers reach the full history on the server, with their level (' + h1.total + ' kept)');
  await A2.page.evaluate(() => window.shanlu.friendsProgressSync()); await A2.page.evaluate(() => window.shanlu.revlogUpload());
  await A.page.evaluate(() => window.shanlu.revlogUpload());
  check((await hist(A2.page)).total === h1.total, 'the other device (which got them by sync) and sending again add nothing twice');
  // the Sync now button says what happened
  await A2.page.evaluate(() => window.shanlu.setState({ screen:'friends' }));
  await A2.page.locator('button', { hasText: 'Sync now' }).click(); await A2.page.waitForSelector('.banner:has-text("Synced.")');
  check((await text(A2.page)).includes('coins earned in total') && (await text(A2.page)).includes('Progress last synced'), 'Sync now reports the result and the page shows when progress last synced');
  await A2.page.waitForSelector('.fr-hist');
  check((await A2.page.locator('.fr-hist').innerText()).includes('Every answer you have given is kept on the server: ' + h1.total), 'the Friends page says how many answers the server keeps');
  // 25 Dec: p, s and the new kinds reach the server. An old Worker (its reply has no v2) makes the app hold the first answer it sent; once a
  // Worker says v2, everything from there goes again and the hold is cleared
  const RL = '**/api/me/revlog';
  await A.page.route(RL, r => r.request().method() === 'PUT' ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, total: 3 }) }) : r.continue());
  await A.page.evaluate(() => { window.shanlu.revlogV2 = false; const t = Date.now() - 1800e3; window.shanlu.setState({ rlog: (window.shanlu.state.rlog || []).concat([[t, '朋友', 'h', 'g', 'd', 0.876, 9.5]]) }); });
  await A.page.evaluate(() => window.shanlu.friendsProgressSync()); await A.page.waitForFunction(() => !window.shanlu.revlogBusy); await A.page.evaluate(() => window.shanlu.revlogUpload()); await A.page.waitForFunction(() => !window.shanlu.revlogBusy);   // a sync starts an upload of its own: let it finish first
  check(!!(await A.page.evaluate(() => localStorage.getItem('shanlu-revlog-held'))), 'an old Worker (no v2): the app keeps the first answer it sent');
  await A.page.unroute(RL);
  await A.page.evaluate(() => window.shanlu.revlogUpload()); await A.page.waitForTimeout(400); await A.page.waitForFunction(() => !window.shanlu.revlogBusy);
  const h3 = await hist(A.page);
  check(h3.e.some(e => e[2] === '朋友' && e[5] === 'd' && e[6] === 0.876 && e[7] === 9.5), 'the answer with its kind d, p and s reaches the server once a v2 Worker is there');
  check(await A.page.evaluate(() => !localStorage.getItem('shanlu-revlog-held')), 'and the hold is cleared');
  await A2.page.evaluate(() => window.shanlu.setState({ mins: 10 })); await A2.page.evaluate(() => window.shanlu.friendsProgressSync());
  await A.page.evaluate(() => window.shanlu.friendsProgressSync());
  check(await A.page.evaluate(() => window.shanlu.state.mins === 10), 'and a later change on the second device comes back');
  await A2.ctx.close();

  // pasting the link (the Home Screen icon on iPhone cannot open links)
  const P = await mk();
  await P.page.goto(site + '#/friends'); await P.page.evaluate(() => window.shanlu.setState({ screen:'friends' })); await P.page.waitForSelector('#fr-link');
  await P.page.fill('#fr-link', 'not a link'); await P.page.locator('button', { hasText: 'Sign in with my link' }).click(); await P.page.waitForSelector('.banner.err');
  check(await P.page.evaluate(() => !localStorage.getItem('shanlu-friends')), 'a pasted text that is not a personal link is refused');
  await P.page.fill('#fr-link', link); await P.page.locator('button', { hasText: 'Sign in with my link' }).click(); await P.page.waitForSelector('.frow.me');
  check((await text(P.page)).includes('Signed in on this device') && await P.page.locator('.frow').count() === 2, 'a pasted personal link signs the device in');
  await P.ctx.close();

  // leaving
  await B.page.locator('button', { hasText: 'Leave group' }).click();
  check((await text(B.page)).includes('Tap again'), 'leaving asks for a second tap');
  await B.page.locator('button', { hasText: 'Tap again to leave' }).click();
  await B.page.waitForSelector('.frjoin');
  await require('./test-nav').makeNav(A.page)('Friends');
  await A.page.locator('button', { hasText: 'Refresh' }).click();
  await A.page.waitForFunction(() => document.querySelectorAll('.frow').length === 1);
  check(await B.page.evaluate(() => !localStorage.getItem('shanlu-friends')), 'Mei left and the group list shrinks');

  // a brand-new person joins the group from the first-visit flow: a checkbox and a first name, no code
  {
    const Z = await mk();
    await Z.ctx.route(/wikimedia\.org/, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));
    await Z.ctx.addInitScript(() => { window.SHANLU_ONBOARDING = 1; window.SHANLU_JY_FIRST = 'sichuan'; });
    await Z.page.goto(site); await Z.page.waitForSelector('.obm');
    await Z.page.locator('button', { hasText: 'Take my first step' }).click();
    await Z.page.locator('.jy-go').click();
    await Z.page.locator('.jy-trip-go').click();
    await Z.page.locator('.jy-host-go').click();   // the first stop's page: your host waves; Continue opens the guide cards
    await Z.page.waitForSelector('.obm-guide', { timeout: 20000 });
    await Z.page.waitForTimeout(900);
    await Z.page.locator('.obm-bar button', { hasText: 'Skip' }).click();
    await Z.page.locator('button', { hasText: /^\s*Continue\s*$/ }).click();
    check(await Z.page.locator('.obm-chk.on').count() === 1 && /Join the study group/.test(await Z.page.locator('.obm').innerText()), 'with a friends server the name step offers a ticked "Join the study group" box');
    check(/Save and join the group/.test(await Z.page.locator('.obm-main').innerText()), 'and the button says what it will do');
    await Z.page.locator('button', { hasText: 'Save and join the group' }).click();
    check(/first name/.test(await Z.page.locator('.obm .banner.err').innerText()), 'joining without a name asks for one');
    await Z.page.locator('#ob-name').fill('Zed');
    await Z.page.locator('button', { hasText: 'Save and join the group' }).click();
    await Z.page.waitForFunction(() => !document.querySelector('.obm') && window.shanlu.state.screen === 'home');
    const joined = await Z.page.evaluate(() => { const v = JSON.parse(localStorage.getItem('shanlu-friends') || 'null'); return v && v.name; });
    check(joined === 'Zed', 'the new person is in the group under that name');
    await require('./test-nav').makeNav(Z.page)('Friends');
    await Z.page.waitForSelector('.frow');
    check(await Z.page.locator('.frow').count() === 2 && (await text(Z.page)).includes('Alvin'), 'and sees the group (Alvin and themselves)');
    // the other box: unticked means a guest with a saved name only
    const Y = await mk();
    await Y.ctx.route(/wikimedia\.org/, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));
    await Y.ctx.addInitScript(() => { window.SHANLU_ONBOARDING = 1; });
    await Y.page.goto(site); await Y.page.waitForSelector('.obm');
    await Y.page.evaluate(() => window.shanlu.onbSet({ p: 'me' }));
    await Y.page.locator('#ob-name').fill('Yan');
    await Y.page.locator('.obm-chk').click();
    check(await Y.page.locator('.obm-chk.on').count() === 0 && /Save and start/.test(await Y.page.locator('.obm-main').innerText()), 'unticking the box turns the button back to "Save and start"');
    await Y.page.locator('button', { hasText: 'Save and start' }).click();
    await Y.page.waitForFunction(() => !document.querySelector('.obm'));
    check(await Y.page.evaluate(() => !localStorage.getItem('shanlu-friends')) && await Y.page.evaluate(() => JSON.parse(localStorage.getItem('shanlu-person')).prefs.name.v) === 'Yan', 'a name without the box keeps this person out of the group');
    check(Z.errors.length === 0 && Y.errors.length === 0, 'no page errors in the first-visit join: ' + Z.errors.concat(Y.errors).slice(0, 2).join(' | '));
    await Z.ctx.close(); await Y.ctx.close();
  }

  // the shared AI: a friend with no key of their own uses Qwen through the server (the upstream is a stub)
  {
    const aiMf = await makeWorker({ ALLOWED_ORIGINS: 'http://127.0.0.1:' + server.address().port, ALI_KEY: 'test-ali-key' }, {
      outboundService: async () => new Response(JSON.stringify({ output: { audio: { url: 'http://audio.example/x.wav' } }, choices: [{ message: { content: 'OK' } }] }), { headers: { 'Content-Type': 'application/json' } }),
    });
    const aiApi = String(await aiMf.ready).replace(/\/$/, '');
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript((u) => { window.SHANLU_FRIENDS_URL = u; }, aiApi);
    const R = await ctx.newPage(); const rErrors = []; R.on('pageerror', e => rErrors.push(String(e)));
    await R.goto(site); await R.waitForSelector('.app');
    check(await R.evaluate(() => window.shanlu.state.aiOn) === false, 'before joining the group, with no key, the AI features are off');
    await R.locator('.navyou .ylink', { hasText: 'Friends' }).click(); await R.waitForSelector('#fr-name');
    await R.fill('#fr-name', 'Rae'); await R.locator('button', { hasText: 'Join group' }).click(); await R.waitForSelector('.frow');
    await R.waitForFunction(() => window.shanlu.state.aiOn === true, null, { timeout: 8000 });
    check(await R.evaluate(() => window.shanlu.state.aiProvider) === 'alibaba', 'after joining, with the server holding a key, the AI features switch on with no key saved');
    await R.evaluate(() => { window.shanlu.go('voice'); window.shanlu.setSec('ai'); });
    await R.waitForFunction(() => document.body.innerText.includes('shared AI is on'), null, { timeout: 8000 });
    check(/0 of 200 calls/.test(await R.locator('main').innerText()), 'Settings says the shared AI is on and 0 of 200 calls are used');
    check(await R.evaluate(() => !JSON.parse(localStorage.getItem('shanlu-ai') || '{}').key && !(JSON.parse(localStorage.getItem('shanlu-ai') || '{}').ali || {}).key), 'no key was stored on this device');
    await R.evaluate(() => window.shanlu.setTtsVoice('Cherry'));   // asks the server for one spoken line
    await R.waitForTimeout(1500);
    await R.evaluate(() => window.shanlu.relayCheck());
    await R.waitForFunction(() => document.body.innerText.includes('1 of 200 calls'), null, { timeout: 8000 });
    check(true, 'a spoken line went through the server and counted (1 of 200)');
    await R.evaluate(() => window.shanlu.setAsr('alibaba'));
    check(await R.evaluate(() => window.shanlu.state.asrMode) === 'alibaba', 'the voice recogniser can be switched to Qwen without a key');
    // leaving the group takes the shared AI away
    await R.evaluate(() => window.shanlu.setState({ frLeaveAsk: true }));
    await R.evaluate(() => window.shanlu.friendsLeave());
    await R.waitForFunction(() => !localStorage.getItem('shanlu-friends'), null, { timeout: 8000 });
    check(await R.evaluate(() => window.shanlu.state.aiOn) === false, 'after leaving the group the shared AI is gone again');
    check(rErrors.length === 0, 'no page errors with the shared AI: ' + rErrors.slice(0, 2).join(' | '));
    await ctx.close(); await aiMf.dispose();
  }

  // pictures: what a person chose as their picture shows next to their name for everyone in the group (initials for those who chose none)
  {
    const D = await mk();
    await D.ctx.addInitScript(() => { try { if (!localStorage.getItem('shanlu-person')) localStorage.setItem('shanlu-person', JSON.stringify({ prefs: { av: { v: 'panda-plush', at: 1 } } })); } catch (e) {} });
    await openFriends(D.page);
    await D.page.fill('#fr-name', 'Dee');
    await D.page.locator('button', { hasText: 'Join group' }).click();
    await D.page.waitForSelector('.frow');
    const dStats = await D.page.evaluate(() => window.shanlu.friendStats());
    check(dStats.av === 'panda-plush', 'the shared totals carry the picture a person chose (and only that id)');
    check(await D.page.locator('.frow.me .fav img').count() === 1, 'your own row shows your picture');
    await D.page.evaluate(() => window.shanlu.friendsPush({}));
    const E = await mk();   // someone else joins afterwards and looks at the board
    await openFriends(E.page);
    await E.page.fill('#fr-name', 'Eve');
    await E.page.locator('button', { hasText: 'Join group' }).click();
    await E.page.waitForSelector('.frow');
    check(await E.page.locator('.frow', { hasText: 'Dee' }).locator('.fav img').count() === 1, "a friend sees Dee's picture on the board");
    check(await E.page.locator('.frow.me .fav img').count() === 0 && (await E.page.locator('.frow.me .fav').innerText()).trim() === 'E', 'someone who chose no picture keeps their initial');
    await E.page.evaluate(() => window.shanlu.go('home'));
    check(await E.page.locator('.fravs .fav img').count() === 1, "Dee's picture shows in the friends strip on Home too");
    check(D.errors.length === 0 && E.errors.length === 0, 'no page errors with pictures: ' + D.errors.concat(E.errors).slice(0, 2).join(' | '));
    await E.ctx.close();
    await D.ctx.close();
  }

  // server gone: a message, and the rest of the app keeps working
  await mf.dispose();
  await require('./test-nav').makeNav(A.page)('Friends');
  await A.page.locator('button', { hasText: 'Refresh' }).click();
  await A.page.waitForSelector('.banner.err');
  check((await text(A.page)).includes('Could not reach the friends board'), 'if the server is unreachable the app says so');
  await require('./test-nav').makeNav(A.page)('Archive');
  check((await text(A.page)).length > 100 && A.errors.length === 0 && B.errors.length === 0, 'the rest of the app keeps working (no page errors: ' + A.errors.concat(B.errors).slice(0, 2).join(' | ') + ')');

  await browser.close(); server.close();
  console.log(failures ? failures + ' friends check(s) failed' : 'all friends checks passed');
  process.exit(failures ? 1 : 0);
})();
