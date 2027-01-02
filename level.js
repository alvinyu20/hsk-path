/* Shanlu: which level this page shows, and which levels are unlocked. Runs before the data files and app.js.
 * The level is chosen in the header or in Settings, saved in this browser, and applied by reloading. A ?level=2 address works too
 * (used by the tests) but only if that level is unlocked. Level 0 means "All levels" (needs two unlocked levels).
 * Unlocking: level N+1 opens when level N's mock exam has been passed: 80% in listening AND 80% in reading (and, from HSK 4, 80% in writing when an AI can mark it). Each section can be sat on its own and
 * retaken: the best saved result of each section counts. That bar is the site's own (stricter than the official 60%); change PASS_PCT to change it.
 * The level check (placement.js) can also open levels: see placed() below. The lock can be switched to "open" in Settings (a person's preference, saved with the rest in 'shanlu-person'): every level opens, and passing the
 * exam only earns the level's seal. */
(function () {
  var LEVEL_KEY = 'shanlu-level';
  var PASSED_KEY = 'shanlu-passed';              // { "1": time } remembered even if that level's progress is later reset
  var PROGRESS_KEYS = { 1: 'shanlu-progress-v1', 2: 'shanlu-progress-v1-l2', 3: 'shanlu-progress-v1-l3', 4: 'shanlu-progress-v1-l4', 5: 'shanlu-progress-v1-l5', 6: 'shanlu-progress-v1-l6' };
  var MAX_LEVEL = 6;                            // the highest level that is open to learners (a level is added here only after it has passed every check)
  var PASS_PCT = 80;
  var PASS_COINS = 5000;                        // coins for passing a level exam, paid once per level (app.js remembers it in the person pref 'lvlpass.N')
  var DEFAULT_SIZE = { l: 20, r: 20 };          // exam entries saved before the totals were recorded were HSK 1: 20 + 20 questions
  // Free writing (10 Dec): from HSK 4 the exam has a writing section marked by an AI (entries with wm: 1, w points of wt). It counts toward the pass
  // only for someone who can have it marked: app.js writes 'shanlu-wmark' = '1' while an AI is set up. Without one, listening and reading decide, as before.
  var WRITE_FROM = 4, WMARK_KEY = 'shanlu-wmark';
  function needW(n) { var f = null; try { f = localStorage.getItem(WMARK_KEY); } catch (e) {} return n >= WRITE_FROM && f === '1'; }

  function read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  // read-only use: the parsed copy is kept while the saved text is the same (B3: a screen draw asked for the person's settings 300+ times,
  // parsing the whole text each time). Callers must not change what it returns.
  var seen = {};
  function readC(key) {
    var raw = null; try { raw = localStorage.getItem(key); } catch (e) { return null; }
    var c = seen[key]; if (c && c.raw === raw) return c.val;
    var val = null; try { val = JSON.parse(raw); } catch (e) { val = null; }
    seen[key] = { raw: raw, val: val }; return val;
  }
  function write(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }

  // one saved sitting of the mock exam: { mode, l, r, lt, rt } (correct answers and totals per section; w, wt, wm for marked writing)
  function passedEntry(e, n) {
    if (!e || e.mode !== 'full' || e.l == null || e.r == null) return false;
    var lt = e.lt || DEFAULT_SIZE.l, rt = e.rt || DEFAULT_SIZE.r;
    return 100 * e.l / lt >= PASS_PCT && 100 * e.r / rt >= PASS_PCT && (!needW(n) || (e.wm && e.w != null && 100 * e.w / (e.wt || 100) >= PASS_PCT));
  }
  // the best saved result of each section, as a percentage (-1 = never sat). A full sitting and a single-section sitting both count.
  function bestSections(list) {
    var l = -1, r = -1, w = -1;
    (list || []).forEach(function (e) {
      if (!e) return;
      if (e.l != null) l = Math.max(l, 100 * e.l / (e.lt || DEFAULT_SIZE.l));
      if (e.r != null) r = Math.max(r, 100 * e.r / (e.rt || DEFAULT_SIZE.r));
      if (e.wm && e.w != null) w = Math.max(w, 100 * e.w / (e.wt || 100));
    });
    return { l: l, r: r, w: w };
  }
  // n (the level) decides whether marked writing is needed too; without n only listening and reading count
  function passedList(list, n) { var b = bestSections(list); return b.l >= PASS_PCT && b.r >= PASS_PCT && (!n || !needW(n) || b.w >= PASS_PCT); }
  function levelPassed(n) {
    var memo = readC(PASSED_KEY) || {};
    if (memo[n]) return true;
    var saved = readC(PROGRESS_KEYS[n]);
    var list = saved && Array.isArray(saved.exams) ? saved.exams : [];
    if (passedList(list, n)) { markPassed(n); return true; }
    return false;
  }
  // "open" lock: every level can be studied; the exam only earns the seal (a person's setting, saved by app.js in 'shanlu-person')
  function softLock() { var p = readC('shanlu-person'); return !!(p && p.prefs && p.prefs.softLock && p.prefs.softLock.v === true); }
  function markPassed(n) {
    var memo = read(PASSED_KEY) || {};
    if (!memo[n]) { memo[n] = Date.now(); write(PASSED_KEY, memo); }
  }
  // "placed": the highest level the person tested out of with the level check (a person's setting, saved by app.js as the preference 'placed').
  // Levels up to the one after it are open. It opens levels, it does not count as passing an exam, so it earns no seal.
  function placed() { var p = readC('shanlu-person'); var v = p && p.prefs && p.prefs.placed && p.prefs.placed.v; return typeof v === 'number' && v > 0 ? Math.min(Math.floor(v), MAX_LEVEL) : 0; }
  // the coins owed for a level exam: PASS_COINS the first time the saved sittings in `list` pass level n, 0 when it was paid before (paidAt is the saved time of that payment) or the level is not open to learners
  function passBonus(n, list, paidAt) { return n >= 1 && n <= MAX_LEVEL && !paidAt && passedList(list, n) ? PASS_COINS : 0; }
  function unlocked(n) { return n <= 1 || (n <= MAX_LEVEL && (softLock() || n <= placed() + 1 || levelPassed(n - 1))); }

  function unlockedLevels() { var out = []; for (var n = 1; n <= MAX_LEVEL; n++) if (unlocked(n)) out.push(n); return out; }

  var wanted = null, level = 1;
  try {
    var q = /[?&]level=(\d)/.exec(location.search);
    if (q) {
      wanted = parseInt(q[1], 10);
      try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}   // so a later reload does not reapply it
    } else {
      wanted = parseInt(localStorage.getItem(LEVEL_KEY), 10);
    }
  } catch (e) {}
  if (!(wanted >= 0 && wanted <= MAX_LEVEL)) wanted = 1;
  // level 0 is "All levels": every unlocked level together. It needs at least two unlocked levels; otherwise it falls back to HSK 1.
  var all = unlockedLevels();
  if (wanted === 0 && all.length >= 2) {
    level = 0;
  } else {
    level = wanted === 0 ? 1 : wanted;
    while (level > 1 && !unlocked(level)) level--;
  }
  try { localStorage.setItem(LEVEL_KEY, String(level)); } catch (e) {}

  window.SHANLU_LEVEL = level;
  window.SHANLU_LEVELS = level === 0 ? all : [level];   // the levels whose content this page shows
  window.SHANLU_LOCKED = wanted > level && level > 0 ? wanted : 0;   // the level that was asked for but is still locked
  window.ShanluLevel = { MAX_LEVEL: MAX_LEVEL, PASS_PCT: PASS_PCT, WRITE_FROM: WRITE_FROM, needW: needW, PASS_COINS: PASS_COINS, passBonus: passBonus, passedEntry: passedEntry, passedList: passedList, bestSections: bestSections, softLock: softLock, levelPassed: levelPassed, markPassed: markPassed, unlocked: unlocked, placed: placed, unlockedLevels: unlockedLevels, PROGRESS_KEYS: PROGRESS_KEYS };

  // ---- the level files: only the level(s) this page shows are loaded at start ----
  // Each level has six files (data/hskN-words.js, -grammar, -webs, -speak, -listen, -exam). index.html names them in <meta name="shanlu-data">
  // with their version addresses, and they are loaded from here instead of from <script> tags, so HSK 1 does not download HSK 5's 2 MB.
  // app.js starts once they have run (ShanluData.start). Other levels' files are loaded on demand (the level check) with ShanluData.need;
  // what the page needs to know about the other levels without them is in data/levels-index.js.
  var KINDS = ['words', 'grammar', 'webs', 'speak', 'listen', 'exam'];
  var ADDR = {}, hasMeta = false;
  try {
    var meta = document.querySelector('meta[name="shanlu-data"]');
    if (meta) { hasMeta = true; (meta.getAttribute('content') || '').split(/\s+/).forEach(function (a) { if (a) ADDR[a.split('?')[0]] = a; }); }
  } catch (e) {}
  var fileState = {}, waiters = {};   // file -> 'loading' | 'ok' | 'fail'; file -> callbacks
  function loadFile(f, cb) {
    if (fileState[f] === 'ok' || fileState[f] === 'fail') { cb(fileState[f] === 'ok'); return; }
    (waiters[f] = waiters[f] || []).push(cb);
    if (fileState[f]) return;
    fileState[f] = 'loading';
    var s = document.createElement('script');
    s.src = ADDR[f] || f;
    s.async = false;   // files run in the order they were asked for
    var done = function (ok) { fileState[f] = ok ? 'ok' : 'fail'; var w = waiters[f]; waiters[f] = []; w.forEach(function (fn) { fn(ok); }); };
    s.onload = function () { done(true); };
    s.onerror = function () { done(false); };
    (document.head || document.documentElement).appendChild(s);
  }
  function filesOf(levels, kinds) {
    var out = [];
    levels.forEach(function (n) { (kinds || KINDS).forEach(function (k) { var f = 'data/hsk' + n + '-' + k + '.js'; if (ADDR[f] || (!hasMeta && n <= MAX_LEVEL)) out.push(f); }); });
    return out;
  }
  // load the files of `levels` (all six kinds, or only `kinds`), then cb(allLoaded, newlyLoadedGlobalNames)
  function need(levels, kinds, cb) {
    var fs = filesOf(levels, kinds), left = fs.length, all = true, fresh = [];
    if (!left) { cb(true, fresh); return; }
    fs.forEach(function (f) {
      var before = fileState[f];
      loadFile(f, function (ok) {
        all = all && ok;
        if (ok && before !== 'ok') { var m = /hsk(\d)-(\w+)\.js$/.exec(f); if (m) fresh.push('HSK' + m[1] + '_' + m[2].toUpperCase()); }
        if (--left === 0) cb(all, fresh);
      });
    });
  }
  var startFns = [], started = false;
  need(window.SHANLU_LEVELS, null, function () { started = true; startFns.splice(0).forEach(function (fn) { fn(); }); });
  window.ShanluData = {
    need: need,
    has: function (n, kind) { return fileState['data/hsk' + n + '-' + kind + '.js'] === 'ok'; },
    // any other file named in <meta name="shanlu-data"> (the pictures app.js loads after the first draw): cb(allLoaded) once all have run
    load: function (files, cb) { var left = files.length, all = true; if (!left) { cb(true); return; } files.forEach(function (f) { loadFile(f, function (ok) { all = all && ok; if (--left === 0) cb(all); }); }); },
    start: function (fn) { if (started) fn(); else startFns.push(fn); }
  };
  if (document.title) document.title = 'Shanlu · ' + (level === 0 ? 'all levels' : 'HSK ' + level) + ' study path';
})();
