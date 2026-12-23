/* Navigation (22 Dec 2026): screen history for the iPhone edge swipe / Back, the Practice tab and headers that name the sub-tab, Listening's
 * mode switch (opens on the mode used last), and search from the header.   NODE_PATH="$(npm root -g)" node tools/smoke-test-navigation.js */
const path = require('path');
const { chromium } = require('./pw');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (c, m) => { if (!c) { failures++; console.log('FAIL', m); } else console.log('ok  ', m); };
(async () => {
  await new Promise((r) => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { window.SHANLU_AUTO_SHARE = 0; window.SHANLU_MUTE_SFX = true; });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(url); await page.waitForSelector('.app'); await page.waitForTimeout(400);
  const sc = () => page.evaluate(() => window.shanlu.state.screen);
  const title = () => page.locator('.m-title').innerText();

  // 1. history: Back and Forward move between screens; a quiz in between is skipped
  for (const s of ['library', 'grammar', 'listen']) { await page.evaluate((s) => window.shanlu.go(s), s); await page.waitForTimeout(80); }
  await page.goBack(); await page.waitForTimeout(150);
  check(await sc() === 'grammar', 'Back returns to the previous screen (grammar)');
  await page.goBack(); await page.waitForTimeout(150);
  check(await sc() === 'library', '...and again (library)');
  await page.goForward(); await page.waitForTimeout(150);
  check(await sc() === 'grammar', 'Forward goes the other way');
  await page.evaluate(() => window.shanlu.startQuiz('grammar', 0)); await page.waitForTimeout(150);
  check(await sc() === 'quiz', 'a grammar quiz is open');
  await page.evaluate(() => window.shanlu.go('review')); await page.waitForTimeout(120);
  await page.goBack(); await page.waitForTimeout(250);
  check(await sc() === 'grammar', 'Back from Review skips the quiz (it cannot be reopened half-way) and lands on Grammar (' + await sc() + ')');
  check(await page.evaluate(() => history.state && history.state.shanlu === 1), 'the history entries are the app\'s own');

  // 2. names: the Practice tab, headers that name the sub-tab
  check(await page.locator('.navg button.nav', { hasText: 'Practice' }).count() === 1 && await page.locator('.navg button.nav', { hasText: /^\s*Talk\s*$/ }).count() === 0, 'the bottom tab is called Practice');
  for (const [s, t, ai] of [['path', 'Path'], ['library', 'Library'], ['cando', 'Can do'], ['listen', 'Listening'], ['speak', 'Speaking', false], ['speak', 'Talk with AI', true], ['sprint', 'Sprint']]) {
    await page.evaluate(([s, ai]) => { window.shanlu.go(s); if (ai !== undefined) window.shanlu.setAiMode(ai); }, [s, ai]); await page.waitForTimeout(100);
    check((await title()).trim() === t, 'the header on ' + s + (ai ? ' (AI)' : '') + ' says "' + t + '" (' + (await title()).trim() + ')');
  }

  // 3. Listening: one switch button, a menu of five, and it opens on the mode used last (also after a reload)
  await page.evaluate(() => window.shanlu.go('listen')); await page.waitForTimeout(120);
  check(await page.locator('.lab-sw-btn').count() === 1 && await page.locator('.labtiles').count() === 0, 'Listening has one mode switch instead of a row of tiles');
  await page.locator('.lab-sw-btn').click(); await page.waitForTimeout(80);
  check(await page.locator('.lab-menu button').count() === 5, 'the switch opens a menu of the five modes');
  await page.locator('.lab-menu-bg').click({ position: { x: 20, y: 700 } }); await page.waitForTimeout(80);
  check(await page.locator('.lab-menu').count() === 0, 'tapping outside closes the menu');
  await page.locator('.lab-sw-btn').click(); await page.waitForTimeout(60);
  await page.locator('.lab-menu button', { hasText: 'Shadowing' }).click(); await page.waitForTimeout(150);
  check(await page.evaluate(() => window.shanlu.state.lmode) === 'shadow' && /Shadowing/.test(await page.locator('.lab-sw-btn').innerText()) && await page.locator('.lab-menu').count() === 0, 'picking Shadowing switches, closes the menu, and the switch says Shadowing');
  await page.waitForTimeout(400); await page.reload(); await page.waitForSelector('.app'); await page.waitForTimeout(300);
  await page.evaluate(() => window.shanlu.go('listen')); await page.waitForTimeout(150);
  check(await page.evaluate(() => window.shanlu.state.lmode) === 'shadow', 'after a reload Listening opens on Shadowing, the mode used last');
  { const r = await page.evaluate(() => { const b = document.querySelector('.lab-sw-btn').getBoundingClientRect(); return b.right <= innerWidth && b.left >= 0 && document.scrollingElement.scrollHeight <= innerHeight + 1; });
    check(r, 'the switch fits the phone and Listening still needs no page scrolling'); }

  // 4. search from the header
  await page.evaluate(() => window.shanlu.go('home')); await page.waitForTimeout(120);
  await page.locator('.srch-btn').click(); await page.waitForTimeout(120);
  check(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('srch-in')), 'the search button opens the panel with the box ready to type in');
  await page.keyboard.type('food'); await page.waitForTimeout(150);
  check((await page.locator('.srch-g', { hasText: 'Places' }).innerText()).includes('Journey · Food'), 'typing "food" finds the Journey Food tab under Places');
  await page.locator('.srch-it', { hasText: 'Journey · Food' }).click(); await page.waitForTimeout(250);
  check(await sc() === 'journey' && await page.evaluate(() => window.shanlu.state.jyTab) === 'food' && await page.locator('.srch.srch-on').count() === 0, '...and tapping it opens Journey on Food and closes search');
  await page.locator('.srch-btn').click(); await page.keyboard.type('chi'); await page.waitForTimeout(200);
  const firstWord = await page.locator('.srch-g', { hasText: 'Words' }).locator('.srch-t').first().innerText();
  check(firstWord.trim() === '吃', 'pinyin "chi" puts 吃 first among the words (' + firstWord + ')');
  await page.locator('.srch-g', { hasText: 'Words' }).locator('.srch-it').first().click(); await page.waitForTimeout(250);
  check(await sc() === 'words' && await page.evaluate(() => window.shanlu.state.wq) === '吃', 'a word of this level opens in My words, filtered to it');
  await page.locator('.srch-btn').click(); await page.keyboard.type('word order'); await page.waitForTimeout(200);
  check(await page.locator('.srch-g', { hasText: 'Grammar' }).count() === 1, 'grammar lessons are found by title');
  await page.locator('.srch-g', { hasText: 'Grammar' }).locator('.srch-it').first().click(); await page.waitForTimeout(250);
  check(await sc() === 'grammar', '...and open in Grammar');
  await page.locator('.srch-btn').click(); await page.keyboard.type('drink'); await page.waitForTimeout(200);
  check(await page.locator('.srch-g', { hasText: 'Speaking scenes' }).count() === 1, 'speaking scenes are found ("drink": Order a drink)');
  await page.locator('.srch-g', { hasText: 'Speaking scenes' }).locator('.srch-it').first().click(); await page.waitForTimeout(250);
  check(await sc() === 'speak' && await page.evaluate(() => window.shanlu.state.sidx) >= 0, '...and open the scene');
  await page.locator('.srch-btn').click(); await page.keyboard.type('考试'); await page.waitForTimeout(200);
  const lvTag = await page.locator('.srch-g', { hasText: 'Words' }).locator('.srch-lv').first().innerText().catch(() => '');
  check(/HSK [2-5]/.test(lvTag) && await page.locator('.srch-g', { hasText: 'Words' }).locator('.srch-row').count() >= 1, 'words of other levels show with their level (' + lvTag + '), as rows that do not open anything');
  await page.keyboard.press('Escape'); await page.waitForTimeout(120);
  check(await page.locator('.srch.srch-on').count() === 0, 'Escape closes search');
  await page.locator('.srch-btn').click(); await page.keyboard.type('zzzqqq'); await page.waitForTimeout(150);
  check(/Nothing found/.test(await page.locator('.srch-res').innerText()), 'no match says so');
  await page.locator('.srch-x').click(); await page.waitForTimeout(100);
  check(await page.locator('.srch.srch-on').count() === 0, 'Cancel closes search');

  check(errs.length === 0, 'no page errors ' + errs.slice(0, 2).join(' | '));
  await browser.close(); server.close();
  console.log(failures ? failures + ' FAILED' : 'navigation tests passed'); process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
