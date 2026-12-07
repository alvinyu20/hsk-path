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
  // Two things differ in the test machine's WebKit, not on a phone (7 Dec): Playwright's routes do not see requests a service worker makes,
  // so the tests' fake servers were bypassed (the service worker is blocked unless a test asks for it); and Linux WebKit lists voices but
  // voices but no Chinese one, which shows the "no Chinese voice" banner and pushes every screen down (a silent stand-in with no voices, as in headless Chromium).
  launch: async (opts) => { const o = Object.assign({}, opts); delete o.args; const b = await pw[engine].launch(o);
    const nc = b.newContext.bind(b);
    b.newContext = async (c) => { const ctx = await nc(Object.assign({ serviceWorkers: 'block' }, c));
      await ctx.addInitScript(() => { try {
        if (window.speechSynthesis) {   // (a plain assignment does not stick in WebKit: replace it on the prototype)
          const P = window.SpeechSynthesis ? window.SpeechSynthesis.prototype : Object.getPrototypeOf(window.speechSynthesis);
          Object.defineProperty(P, 'getVoices', { value: () => [], configurable: true, writable: true });
        }
        else {   // no speech synthesis here: a silent stand-in, so the page behaves as in headless Chromium
          window.speechSynthesis = { getVoices: () => [], speak: (u) => { setTimeout(() => { try { if (u && u.onend) u.onend({}); } catch (e) {} }, 50); }, cancel() {}, pause() {}, resume() {}, speaking: false, pending: false, paused: false, onvoiceschanged: null, addEventListener() {}, removeEventListener() {} };
          if (!window.SpeechSynthesisUtterance) window.SpeechSynthesisUtterance = function (t) { this.text = t; };
        } } catch (e) {} }); return ctx; };
    b.newPage = async (c) => { const ctx = await b.newContext(c); return ctx.newPage(); };
    return b; },
};
module.exports = { chromium: browser, engine, devices: pw.devices };
