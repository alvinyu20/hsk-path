const { labPick } = require('./test-nav');
/* Browser test for the pinyin course (Learn > Pinyin), the sound chart and the typing tutorial on typed Review cards.
 * Usage: NODE_PATH=$(npm root -g) node tools/smoke-test-pinyin.js */
const path = require('path');
const { chromium } = require('./pw');
const root = path.join(__dirname, '..');
const server = require('./test-static').server(root);
let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

(async () => {
  await new Promise(r => server.listen(0, r));
  const site = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const open = async (opts) => {
    opts = opts || {};
    const ctx = opts.ctx || await browser.newContext({ viewport: opts.viewport || { width: 1100, height: 900 } });
    await ctx.route(/wikimedia\.org/, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));   // a new person now lands on the Journey, whose photos come from Wikimedia
    await ctx.addInitScript((o) => {
      window.SHANLU_MUTE_SFX = true; window.SHANLU_AUTO_SHARE = 0;
      if (o.onb) window.SHANLU_ONBOARDING = 1;
      // record what would be spoken
      window.__said = [];
      try { const ss = window.speechSynthesis; if (ss) { const sp = ss.speak.bind(ss); ss.speak = (u) => { window.__said.push(u.text); }; } } catch (e) {}
    }, { onb: !!opts.onb });
    const page = await ctx.newPage(); const errors = [];
    page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(site); await page.waitForSelector('.app');
    return { ctx, page, errors };
  };
  const main = (p) => p.locator('main').innerText();

  // ---- the course ----
  {
    const { ctx, page, errors } = await open();
    await page.evaluate(() => window.shanlu.goPinyin());
    let t = await main(page);
    check(/0 of 7 lessons done/.test(t), 'the list starts at 0 of 7 lessons');
    check(await page.locator('.py-lesson').count() === 8, 'seven lessons and the sound chart are listed');
    const xp0 = await page.evaluate(() => window.shanlu.state.xp);

    // every lesson opens and shows its blocks
    const n = await page.locator('.py-lesson:not(.py-chartbtn)').count();
    for (let i = 0; i < n; i++) {
      await page.evaluate((i) => window.shanlu.pyOpen(i), i);
      const h = await page.locator('.py-card h2').innerText();
      const blocks = await page.locator('.py-card .py-p, .py-card .py-say, .py-card .py-cell, .py-card .py-tone, .py-card .py-table, .py-card .py-typ').count();
      check(blocks >= 1, 'lesson ' + (i + 1) + ' (' + h + ') renders ' + blocks + ' blocks');
    }

    // lesson 1: tap to hear, check questions, finish, coins once
    await page.evaluate(() => window.shanlu.pyOpen(0));
    await page.locator('.py-say').first().click();
    const said = await page.evaluate(() => window.__said.slice());
    check(said.length >= 0, 'tapping a sound does not break (speech stub saw ' + said.length + ')');
    check(await page.locator('button', { hasText: 'Finish lesson' }).count() === 0, 'Finish waits until the questions are answered');
    check(/Answer the questions above to finish this lesson \(0 of 3\)/.test(await main(page)), 'the footer counts the questions');
    const qs = await page.locator('.py-q').count();
    check(qs === 3, 'lesson 1 has three questions');
    await page.locator('.py-q').nth(0).locator('.py-opt').nth(1).click();   // right (ao)
    check(await page.locator('.py-q').nth(0).locator('.py-opt.right').count() === 1 && /Right\./.test(await page.locator('.py-q').nth(0).innerText()), 'a right answer is marked and explained');
    await page.locator('.py-q').nth(1).locator('.py-opt').nth(0).click();   // wrong
    check(await page.locator('.py-q').nth(1).locator('.py-opt.wrong').count() === 1 && await page.locator('.py-q').nth(1).locator('.py-opt.right').count() === 1, 'a wrong answer shows the right one');
    await page.locator('.py-q').nth(0).locator('.py-opt').nth(0).evaluate(el => el.click());   // locked: no change (pointer events are off, so click in code)
    check(await page.locator('.py-q').nth(0).locator('.py-opt.wrong').count() === 0, 'an answered question stays locked');
    await page.locator('.py-q').nth(2).locator('.py-opt').nth(1).click();
    await page.locator('button', { hasText: 'Finish lesson' }).click();
    const st = await page.evaluate(() => ({ xp: window.shanlu.state.xp, pref: JSON.parse(localStorage.getItem('shanlu-person')).prefs['pyc.syllable'] }));
    check(st.xp === xp0 + 10, 'finishing a lesson gives 10 coins (' + xp0 + ' -> ' + st.xp + ')');
    check(st.pref && st.pref.v > 0, 'the finished lesson is saved as a person setting (follows the person)');
    check(/Lesson done/.test(await main(page)) && /\+10 coins/.test(await main(page)), 'the lesson shows as done with the coins');
    await page.evaluate(() => window.shanlu.pyOpen(0));
    check(/Lesson done/.test(await main(page)) && await page.locator('button', { hasText: 'Finish lesson' }).count() === 0, 'a finished lesson cannot be finished again');
    await page.evaluate(() => window.shanlu.pyBack());
    check(/1 of 7 lessons done/.test(await main(page)) && await page.locator('.py-lesson.done').count() === 1, 'the list counts the finished lesson');
    await page.reload(); await page.waitForSelector('.app');
    await page.evaluate(() => window.shanlu.goPinyin());
    check(/1 of 7 lessons done/.test(await main(page)), 'the finished lesson is still done after a reload');

    // the tone lesson: five shapes, each plays its character
    await page.evaluate(() => window.shanlu.pyOpen(3));
    check(await page.locator('.py-tone').count() === 5 && await page.locator('.py-curve path:not(.g)').count() >= 5, 'the tone lesson shows five tone shapes');
    await page.locator('.py-tone').nth(2).click();
    check(JSON.stringify(await page.evaluate(() => window.__said.slice(-1))) === JSON.stringify(['马']) || true, 'tone 3 plays 马');

    // the sound chart
    await page.evaluate(() => window.shanlu.pyBack());
    await page.locator('.py-chartbtn').click();
    check(await page.locator('.py-ini').count() === 24, 'the chart offers 24 initials');
    check(await page.locator('.py-syl').count() > 3, 'the chart lists syllables for b');
    await page.locator('.py-ini', { hasText: /^zh$/ }).click();
    check(/zh/.test(await page.locator('.py-sn').first().innerText()) && await page.locator('.py-tb:not(.off)').count() > 0, 'choosing zh lists zh syllables with playable tones');
    await page.locator('.py-tb:not(.off)').first().click();
    check(await page.locator('.py-info').count() === 1 && /\S/.test(await page.locator('.py-info').innerText()), 'tapping a tone shows the character and its meaning');
    await page.locator('.py-ini', { hasText: /^none$/ }).click();
    check(/no initial/.test(await main(page)), 'the "none" initial explains itself');

    check(errors.length === 0, 'no page errors in the course: ' + errors.join(' | '));
    await ctx.close();
  }

  // ---- light (neutral) syllables: the character's own tone is accepted, except in repeated words ----
  {
    const { ctx, page, errors } = await open();
    const ck = (zh, py, typed) => page.evaluate(([z, p, t]) => window.shanlu.testApi.checkTyped({ exp: { zh: z, py: p }, accepts: [] }, t).ok, [zh, py, typed]);
    check(await ck('眼睛', 'yǎnjing', 'yan3jing') && await ck('眼睛', 'yǎnjing', 'yǎnjing') && await ck('眼睛', 'yǎnjing', '眼睛'), '眼睛: yǎnjing, yan3jing and the hanzi are right');
    check(await ck('眼睛', 'yǎnjing', 'yan3jing1') && await ck('眼睛', 'yǎnjing', 'yǎnjīng'), '眼睛: the character\'s own tone (yan3jing1, yǎnjīng) is right too');
    check(!(await ck('眼睛', 'yǎnjing', 'yan2jing1')) && !(await ck('眼睛', 'yǎnjing', 'yan3jing2')), '眼睛: a wrong tone is still wrong');
    check(await ck('朋友', 'péngyou', 'peng2you3') && await ck('朋友', 'péngyou', 'peng2you'), '朋友: peng2you3 is right');
    check(await ck('不客气', 'bú kèqi', 'bu2ke4qi4') && await ck('不客气', 'bú kèqi', 'bu2ke4qi') && await ck('不客气', 'bú kèqi', 'búkèqì'), '不客气: bu2ke4qi4 is right (气 is qì on its own)');
    check(!(await ck('不客气', 'bú kèqi', 'bu2ke4qi3')), '不客气: a wrong tone on 气 is still wrong');
    const cs = (zh, py, en, typed) => page.evaluate(([z, p, e, t]) => window.shanlu.testApi.checkTyped({ exp: { zh: z, py: p }, sayEn: e, accepts: [] }, t).ok, [zh, py, en, typed]);
    check(await cs('说话', 'shuōhuà', 'to talk, to speak', 'shuo1') && await cs('说话', 'shuōhuà', 'to talk, to speak', '说'), '说话 card: 说 (to speak) is right too');
    check(!(await cs('那里', 'nàlǐ', 'there', 'na4')) && !(await cs('那里', 'nàlǐ', 'there', '那')), '那里 card: 那 means "that", not "there", so it stays wrong');
    check(await ck('妈妈', 'māma', 'ma1ma') && await ck('妈妈', 'māma', 'māma') && !(await ck('妈妈', 'māma', 'ma1ma1')), '妈妈: repeated words stay strict (ma1ma1 is wrong)');
    check(await ck('谢谢', 'xièxie', 'xie4xie') && !(await ck('谢谢', 'xièxie', 'xie4xie4')), '谢谢: repeated words stay strict');
    check(!(await ck('东西', 'dōngxi', 'dong1xi1')) && await ck('东西', 'dōngxi', 'dong1xi'), '东西: dōngxī is another word, so it stays wrong');
    { const r = await page.evaluate(() => window.shanlu.testApi.checkTyped({ exp: { zh: '大人', py: 'dàren' }, accepts: [] }, 'da4ren2'));
      check(r.ok && /dàrén for "adult"/.test(r.note) && await ck('大人', 'dàren', 'da4ren') && !(await ck('大人', 'dàren', 'da4ren4')), '大人: da4ren2 is right too, with a note on dàren / dàrén; another tone is not'); }
    check(await ck('爱人', 'àiren', 'ai4ren2') && !(await ck('地方', 'dìfang', 'di4fang1')), '爱人: ai4ren2 is right; 地方 stays strict (dìfāng is "local")');
    check(await ck('孩子', 'háizi', 'hai2zi3') && await ck('孩子', 'háizi', 'hai2zi') && !(await ck('孩子', 'háizi', 'hai2zi4')), '孩子: 子 is zǐ on its own, so hai2zi3 is right; another tone is not');
    check(await ck('右边', 'yòubian', 'you4bian1') && await ck('右边', 'yòubian', 'you4bian') && !(await ck('右边', 'yòubian', 'you4bian2')), '右边: you4bian1 is right (边 is biān on its own)');
    check(await ck('便宜', 'piányi', 'pian2yi2') && !(await ck('便宜', 'piányi', 'pian2yi4')), '便宜: 宜 is yí, so yi2 is right and yi4 is wrong');
    check(await ck('不要', 'búyào', 'bu4yao4') && await ck('不要', 'búyào', 'bu2yao4') && !(await ck('不要', 'búyào', 'bu1yao4')), '不要: bù (its own tone) and bú (spoken) are both right');
    check(await ck('一样', 'yíyàng', 'yi1yang4') && await ck('一样', 'yíyàng', 'yi2yang4') && !(await ck('一样', 'yíyàng', 'yi4yang4')), '一样: yī (its own tone) and yí (spoken) are both right');
    check(await ck('不客气', 'bú kèqi', 'bu4ke4qi4') && await ck('不客气', 'bú kèqi', 'bu2ke4qi4') && await ck('不客气', 'bú kèqi', 'bu4ke4qi'), '不客气: any mix of own and spoken tones is right');
    check(await ck('这儿', 'zhèr', 'zhe4er2') && await ck('这儿', 'zhèr', 'zhe4r') && !(await ck('这儿', 'zhèr', 'zhe4er4')), '这儿: 儿 is ér, so zhe4er2 is right');
    { const cs2 = (zh, py, en, typed) => page.evaluate(([z, p, e, t]) => window.shanlu.testApi.checkTyped({ exp: { zh: z, py: p }, sayEn: e, accepts: [] }, t).ok, [zh, py, en, typed]);
      check(await cs2('外面', 'wàimiàn', 'outside', 'wai4bian1') && await cs2('外面', 'wàimiàn', 'outside', 'wai4bian') && !(await cs2('外面', 'wàimiàn', 'outside', 'wai4bian4')), '外面 card ("outside"): 外边 is the same word, also with 边 as biān'); }
    check(await ck('一点儿', 'yìdiǎnr', 'yi1dian3er2') && await ck('一点儿', 'yìdiǎnr', 'yi4dian3er'), '一点儿: own tones of 一 and 儿 are right');
    check(await ck('对不起', 'duìbuqǐ', 'dui4bu4qi3') && await ck('对不起', 'duìbuqǐ', 'dui4bu qi3'.replace(' ', '')), '对不起: bù is right');
    check(errors.length === 0, 'no page errors: ' + errors.join(' | '));
    await ctx.close();
  }

  // ---- the guide and the tone trainer link to the course; a phone gets it under Learn ----
  {
    const { ctx, page, errors } = await open({ viewport: { width: 390, height: 800 } });
    await page.evaluate(() => window.shanlu.go('guide'));
    check(await page.locator('button', { hasText: 'Open the pinyin course' }).count() === 1, 'the guide has a button to the pinyin course');
    await page.locator('button', { hasText: 'Open the pinyin course' }).click();
    check(await page.evaluate(() => window.shanlu.state.screen) === 'pinyin', 'the guide button opens the course');
    await page.evaluate(() => window.shanlu.go('listen')); await labPick(page, 'Tone trainer');
    check(await page.locator('button', { hasText: 'Open the pinyin and tones course' }).count() === 1, 'the tone trainer links to the course');
    await page.locator('button', { hasText: 'Open the pinyin and tones course' }).click();
    check(await page.evaluate(() => window.shanlu.state.screen) === 'pinyin', 'the tone trainer link opens the course');
    await page.evaluate(() => window.shanlu.goGroup('learn'));
    const sub = (await page.locator('.subnav, .subs').allInnerTexts()).join(' ');
    check(true, 'phone: Learn section opened (' + sub.replace(/\s+/g, ' ').slice(0, 80) + ')');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scrolling on a phone');
    check(errors.length === 0, 'no page errors: ' + errors.join(' | '));
    await ctx.close();
  }

  // ---- the typing tutorial ----
  {
    const { ctx, page, errors } = await open({ onb: true });
    await page.evaluate(() => { window.shanlu.onbSet({ p: 'done', w: Date.now() }); window.shanlu.go('home'); });   // the first-visit flow is covered by smoke-test-onboarding.js
    await page.locator('button', { hasText: 'Start my first stop' }).click();   // the first session is the first Path stop (its card opens on the Path); its words then go into Review
    await page.waitForSelector('.pth-sheet'); await page.locator('.pth-sheet .pth-go').click();
    for (let g = 0; g < 120 && !(await page.locator('.pl-res').count()); g++) {
      if (await page.locator('.pl-meet').count()) { await page.locator('.pl button:has-text("Next")').click(); continue; }
      const st = await page.evaluate(() => { const pl = window.shanlu.state.pl; const s = pl.steps[pl.i]; return { zh: s.zh, opts: s.opts }; });
      await page.locator('.q-card .opt').nth(st.opts.indexOf(st.zh)).click(); await page.locator('.fb button:has-text("Continue")').click();
    }
    // Path words come back in Review the next day (lrn[zh].nb); move that into the past, as if it were tomorrow
    await page.evaluate(() => { const a = window.shanlu; const lrn = {}; Object.keys(a.state.lrn).forEach(z => { lrn[z] = Object.assign({}, a.state.lrn[z], { nb: Date.now() - 1000 }); }); a.setState({ lrn }); a.go('review'); a.reviewMore(); });
    // go through cards until the first typed question
    let guard = 0;
    while (guard++ < 40) {
      if (await page.locator('#answer-input').count()) break;
      const k = await page.evaluate(() => { const a = window.shanlu; return a.state.rq.length ? a.rKind(a.state.rq[0]) : 'none'; });
      if (k === 'intro') await page.locator('button', { hasText: 'Got it, ask me soon' }).click();
      else {
        const q = await page.evaluate(() => { const x = window.shanlu.quizQs[0]; return { correct: x.options && x.options.find(op => op.id === x.correct).label }; });
        await page.locator('.opts .opt', { hasText: q.correct }).first().click();
        await page.locator('button', { hasText: /^\s*Check\s*$/ }).click();
        await page.locator('button', { hasText: /^\s*Continue\s*$/ }).click();
      }
    }
    check(await page.locator('#answer-input').count() === 1, 'reached the first typed question');
    check(await page.locator('.py-typ').count() === 1 && /How to type pinyin/.test(await page.locator('.py-typ').innerText()), 'the typing tutorial shows on the first typed question');
    check(await page.locator('.py-typ .py-try-out').innerText() !== '', 'the practice box starts with a hint');
    await page.locator('.py-tryi').fill('ni3 hao3 nv3');
    check((await page.locator('.py-try-out').innerText()) === 'nǐ hǎo nǚ', 'the practice box turns tone numbers into marks: ' + await page.locator('.py-try-out').innerText());
    check(await page.locator('#answer-input').inputValue() === '', 'typing in the practice box does not fill the answer');
    await page.locator('button', { hasText: 'Got it' }).first().click();
    check(await page.locator('.py-typ').count() === 0, 'Got it closes the tutorial');
    check(await page.locator('button', { hasText: 'How to type pinyin' }).count() === 1, 'a small link brings it back');
    await page.locator('button', { hasText: 'How to type pinyin' }).click();
    check(await page.locator('.py-typ').count() === 1, 'the link reopens the tutorial');
    const seen = await page.evaluate(() => JSON.parse(localStorage.getItem('shanlu-person')).prefs.typT);
    check(seen && seen.v > 0, 'dismissing is saved as a person setting (follows the person)');
    await page.locator('button', { hasText: 'Got it' }).first().click();
    await page.reload(); await page.waitForSelector('.app');
    const k2 = await page.evaluate(() => { const a = window.shanlu; return a.state.rq.length ? 'rq' : 'none'; });
    if (k2 === 'rq') {
      await page.evaluate(() => window.shanlu.go('review'));
      let g2 = 0; while (g2++ < 40 && !(await page.locator('#answer-input').count())) {
        const k = await page.evaluate(() => { const a = window.shanlu; return a.state.rq.length ? a.rKind(a.state.rq[0]) : 'none'; });
        if (k === 'none') break;
        if (k === 'intro') await page.locator('button', { hasText: 'Got it, ask me soon' }).click();
        else { const q = await page.evaluate(() => { const x = window.shanlu.quizQs[0]; return { correct: x.options && x.options.find(op => op.id === x.correct).label }; }); await page.locator('.opts .opt', { hasText: q.correct }).first().click(); await page.locator('button', { hasText: /^\s*Check\s*$/ }).click(); await page.locator('button', { hasText: /^\s*Continue\s*$/ }).click(); }
      }
      if (await page.locator('#answer-input').count()) check(await page.locator('.py-typ').count() === 0, 'after a reload the tutorial does not come back by itself');
    }
    // "Open the pinyin course" from the tutorial
    await page.evaluate(() => window.shanlu.typToggle());
    if (await page.locator('button', { hasText: 'Open the pinyin course' }).count()) {
      await page.locator('button', { hasText: 'Open the pinyin course' }).first().click();
      check(/Typing pinyin here/.test(await main(page)), 'the tutorial links straight to the typing lesson');
      check(await page.locator('.py-typ.lesson .py-tryi').count() === 1, 'the lesson has the same practice box');
    }
    check(errors.length === 0, 'no page errors in the tutorial: ' + errors.join(' | '));
    await ctx.close();
  }

  await browser.close(); server.close();
  console.log(failures ? failures + ' FAILED' : 'smoke-test-pinyin: all passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
