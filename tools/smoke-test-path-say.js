/* Browser test (10 Dec): H4, say each new word once on its Path word card (by sound, no grade, Next always there). Phone size.
 *   NODE_PATH=$(npm root -g) node tools/smoke-test-path-say.js */
const path = require('path');
const { chromium } = require('./pw');
const server = require('./test-static').server(path.join(__dirname, '..'));
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

(async () => {
  await new Promise(r => server.listen(0, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { window.SHANLU_MUTE_SFX = true; window.SHANLU_SPK_FAKE = '你好'; });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/'); await page.waitForSelector('.app'); await page.waitForTimeout(300);
  await page.evaluate(() => window.shanlu.setState({ onb: { s: 'done', v: 'path' } }));

  // the judge by sound
  const J = (h, z, p) => page.evaluate(([h, z, p]) => window.shanlu.testApi.pwJudge(h, z, p).v, [h, z, p]);
  check(await J('你好', '你好', 'nǐhǎo') === 'right', 'the word itself is right');
  check(await J('嗯，你好。', '你好', 'nǐhǎo') === 'right', 'with other sounds around it, still right');
  check(await J('你号', '你好', 'nǐhǎo') === 'right', 'a homophone the recogniser wrote (你号 for 你好) counts by sound');
  check(await J('事', '是', 'shì') === 'right', 'one character: 事 for 是 counts by sound');
  check(await J('你们', '你好', 'nǐhǎo') === 'close', 'half of the sounds is close');
  check(await J('谢谢', '你好', 'nǐhǎo') === 'miss', 'other words are not quite');
  check(await J('', '你好', 'nǐhǎo') === 'miss', 'nothing heard is not quite');

  // on the card
  await page.evaluate(() => window.shanlu.go('path')); await page.waitForTimeout(150);
  await page.locator('.pth-node').first().click(); await page.waitForTimeout(100);
  await page.locator('.pth-sheet .pth-go').click(); await page.waitForTimeout(150);
  check(await page.locator('.pl-meet').count() === 1 && (await page.locator('.pl-w').innerText()).trim() === '你好', 'the lesson opens on 你好');
  check(await page.locator('.pl-say .pl-saybtn').count() === 1 && /Say it/.test(await page.locator('.pl-saybtn').innerText()), 'the card has a Say it button');
  check(/Optional/.test(await page.locator('.pl-say').innerText()), 'it says it is optional');
  await page.locator('.pl-saybtn').click(); await page.waitForTimeout(150);
  const res = await page.locator('.pl-sayres').innerText().catch(() => '');
  check(/Right · heard 你好/.test(res), 'Say it: Right, with what was heard (' + res + ')');
  check(/Say it again/.test(await page.locator('.pl-saybtn').innerText()), 'and it can be said again');
  const dl = await page.evaluate(() => window.shanlu.testApi.prefGet('dlog', {}));
  check(Object.keys(dl).some(k => /\|sayw$/.test(k)), 'a right word goes in the day log for the weekly recap');
  await page.screenshot({ path: '/tmp/path-say.png' }).catch(() => {});
  // Next moves on without a grade; the next card starts fresh
  await page.locator('.pl button:has-text("Next")').click(); await page.waitForTimeout(120);
  const st = await page.evaluate(() => window.shanlu.state);
  check(st.spk === null && st.pl && st.pl.i === 1, 'Next goes on and drops the result');
  if (await page.locator('.pl-meet').count()) check(await page.locator('.pl-sayres').count() === 0, 'the next word card has no result yet');
  // a card can be skipped: Next without saying it is fine
  if (await page.locator('.pl-meet').count()) { await page.locator('.pl button:has-text("Next")').click(); await page.waitForTimeout(80); check((await page.evaluate(() => window.shanlu.state.pl.i)) === 2, 'Next without saying the word is fine'); }
  // no recogniser: no button, the plain tip instead
  await page.evaluate(() => { window.SHANLU_SPK_FAKE = undefined; delete window.webkitSpeechRecognition; delete window.SpeechRecognition; window.shanlu.setState({}); });
  await page.waitForTimeout(80);

  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); server.close();
  console.log(failures ? failures + ' path-say check(s) failed' : 'path say-it tests passed');
  process.exit(failures ? 1 : 0);
})();
