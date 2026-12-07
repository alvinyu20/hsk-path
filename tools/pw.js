/* Which browser the browser tests run in (B6, 7 Dec 2026).
 * Every smoke test does `const { chromium } = require('./pw')`. By default that is Playwright's Chromium, as before.
 * With SHANLU_BROWSER=webkit it is WebKit, the engine of Safari on the iPhone (Alvin's main browser): the same tests run unchanged.
 * Chromium-only launch flags (fake microphone, autoplay) are dropped for WebKit, which has none of them; WebKit allows autoplay
 * in Playwright anyway. Tests that need a fake microphone stream are not in the WebKit list (.github/workflows/safari.yml).
 * The name stays `chromium` so the 60-odd tests did not need rewriting; read it as "the browser". */
const pw = require('playwright');
const engine = String(process.env.SHANLU_BROWSER || 'chromium').toLowerCase();
if (!pw[engine] || typeof pw[engine].launch !== 'function') throw new Error('SHANLU_BROWSER must be chromium or webkit, not ' + engine);
const browser = engine === 'chromium' ? pw.chromium : {
  name: () => engine,
  launch: (opts) => { const o = Object.assign({}, opts); delete o.args; return pw[engine].launch(o); },
};
module.exports = { chromium: browser, engine, devices: pw.devices };
