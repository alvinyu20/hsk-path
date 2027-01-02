/* Shanlu: the app logic.
 * State lives in one object. Progress is saved in this browser (localStorage) and can be exported to a file.
 * Content comes from data/hsk1.js. The page template is in index.html and rendered by runtime.js.
 */
// app.js starts once the level files have loaded (level.js: ShanluData.start)
(window.ShanluData ? window.ShanluData.start : (fn) => fn())(function () {
  // "儿 endings" switch (see erhua.js). Plain forms are the default; the setting is read here, before any content is used.
  const AI_STORE = 'shanlu-ai';   // { key, model } lives only on this device
  let AICFG = {};
  try { AICFG = JSON.parse(localStorage.getItem(AI_STORE)) || {}; } catch (e) {}
  // Saving can fail (storage full, blocked, a private tab). The person must hear about it instead of quietly losing progress:
  // the first failure raises a banner (app.setState({ saveFail:true }), see the bottom of this file) and the next success clears it.
  let saveFailed = false, onSaveState = null, lsFails = 0, saveInfo = '';
  const SAVE_RETRY_MS = (typeof window.SHANLU_SAVE_RETRY_MS === 'number') ? window.SHANLU_SAVE_RETRY_MS : 10000;   // (the browser tests shorten it)
  const lsSet = (k, v) => {
    try { localStorage.setItem(k, v); if (saveFailed) { saveFailed = false; if (onSaveState) onSaveState(false); } return true; }
    catch (e) {
      lsFails++;
      let used = 0; try { for (let i = 0; i < localStorage.length; i++) { const kk = localStorage.key(i); used += kk.length + (localStorage.getItem(kk) || '').length; } } catch (e2) { used = -1; }
      const prevInfo = saveInfo;
      saveInfo = 'Detail for the developer: could not write "' + k + '" (' + Math.round(String(v).length / 1024) + ' KB), error ' + ((e && e.name) || 'unknown') + (used >= 0 ? ', this site stores ' + Math.round(used / 1024) + ' KB in total' : ', storage could not be read at all') + '.';
      if (!saveFailed) { saveFailed = true; if (onSaveState) onSaveState(true); } else if (saveInfo !== prevInfo && onSaveState) onSaveState(true);   // only when the detail changed, or each failed write would re-save and fail again in a loop
      return false;
    }
  };
  const saveAiCfg = () => { lsSet(AI_STORE, JSON.stringify(AICFG)); };
  // small device-level notes: when a tip was dismissed, when the last backup file was made (these belong to this device, not to the person)
  const TIPS_STORE = 'shanlu-tips';
  const tipRead = () => { try { return JSON.parse(localStorage.getItem(TIPS_STORE)) || {}; } catch (e) { return {}; } };
  const tipStore = (k, v) => { const t = tipRead(); t[k] = v; lsSet(TIPS_STORE, JSON.stringify(t)); };
  const isStandalone = () => { try { return window.navigator.standalone === true || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches); } catch (e) { return false; } };
  const isIos = () => { try { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); } catch (e) { return false; } };
  let installEvt = null;   // Chrome/Android: the browser's own "install" prompt, kept until the person asks for it
  const AI_MODELS = [['claude-haiku-5-5', 'Haiku 5.5: fastest and cheapest'], ['claude-sonnet-5-5', 'Sonnet 5.5: smarter, costs more']];
  // Alibaba Cloud Model Studio (Qwen), International edition (Singapore). Config: { provider, key, model, asr, ali:{ key, ws, model } }
  const ALI_MODELS = [['qwen-flash', 'qwen-flash: fastest and cheapest'], ['qwen-plus', 'qwen-plus: smarter, costs more']];
  const ALI_ASR_MODEL = 'qwen3-asr-flash';
  const aliCfg = () => AICFG.ali || {};
  // Alibaba Qwen can be used two ways: with a key saved on this device (called straight from the browser), or, for a person in the study group who has
  // no key, through the friends server (it holds one shared key and gives each person a daily allowance, see relayPost below)
  const aliOwn = () => !!aliCfg().key;
  const aliUsable = () => aliOwn() || relayOn();
  const aiProviderNow = () => (((AICFG.provider === 'alibaba' || !AICFG.key) && aliUsable()) ? 'alibaba' : 'anthropic');
  const aiReadyNow = () => (aiProviderNow() === 'alibaba' ? aliUsable() : !!AICFG.key);
  const asrModeNow = () => (AICFG.asr === 'alibaba' && aliUsable() ? 'alibaba' : 'browser');
  const aliBase = () => { const ws = String(aliCfg().ws || '').trim(); return ws ? 'https://' + ws + '.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1' : 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1'; };
  // Qwen text-to-speech (Alibaba Model Studio, Singapore): the voice that reads Mingming's lines when an Alibaba key is saved
  const ALI_TTS_MODEL = 'qwen3-tts-flash';
  const TTS_VOICES = [['Cherry', 'Cherry: woman, friendly'], ['Serena', 'Serena: woman, gentle'], ['Maia', 'Maia: woman, warm'], ['Neil', 'Neil: man, clear news-reader style'], ['Kai', 'Kai: man, calm']];
  const ttsModeNow = () => (aliUsable() && AICFG.ttsMode !== 'browser' ? 'qwen' : 'browser');
  const ttsVoiceNow = () => (TTS_VOICES.some(v => v[0] === AICFG.ttsVoice) ? AICFG.ttsVoice : 'Maia');
  const aliApi = () => aliBase().replace('/compatible-mode/v1', '/api/v1');
  // ---- the person's own settings and notes follow them to every device (when they are in the study group): the listening level, what
  // Mingming remembers, the chat preferences and, only if switched on, the API keys. Every value is stamped with the time it was set
  // and the newer stamp wins (sync.js, mergePerson). Kept in localStorage 'shanlu-person'; never in the progress export or the GitHub sync.
  const PERSON_STORE = 'shanlu-person';
  let PERSON = {};
  try { PERSON = JSON.parse(localStorage.getItem(PERSON_STORE)) || {}; } catch (e) {}
  if (!PERSON.prefs || typeof PERSON.prefs !== 'object') PERSON.prefs = {};
  if (!PERSON.mem || typeof PERSON.mem !== 'object') PERSON.mem = { facts:[], del:{}, cleared:0 };
  let onPersonChange = () => {};
  const savePerson = (notify) => { lsSet(PERSON_STORE, JSON.stringify(PERSON)); if (notify !== false) onPersonChange(); };
  const prefGet = (k, d) => (PERSON.prefs[k] && PERSON.prefs[k].v !== undefined ? PERSON.prefs[k].v : d);
  const prefSet = (k, v) => { PERSON.prefs[k] = { v, at:Date.now() }; savePerson(); };
  // the mistake notebook (pref 'mistakes': { e:[entries], cut }) and how many times each word was forgotten in Review (pref 'lapse': { word: n });
  // both are merged entry by entry across devices (sync.js mergeMist / mergeLapse). A word forgotten LEECH_AT times or more is a "tricky word" (D7).
  const LEECH_AT = 4;
  const nbAll = () => { const v = prefGet('mistakes', null); return v && Array.isArray(v.e) ? v : { v:1, e:[], cut:0 }; };
  const nbPut = (e, cut) => { const c = cut != null ? cut : (nbAll().cut || 0); const SY = window.ShanluSync; prefSet('mistakes', { v:1, e:SY ? SY.mistTrim(e, c) : e.slice(0, 120), cut:c }); };
  const lapseOf = (zh) => +((prefGet('lapse', {}) || {})[zh]) || 0;
  // grammar points: wrong answers per point (pref 'glapse', once per page load per point); G_TRICKY_AT or more makes it a tricky point.
  // Marks set by hand (pref 'flag': { 'w:<word>' | 'g:<point>': { on, at, n } }) win over the counts: on = tricky; off remembers the count
  // then (n), so it only turns tricky again after as many new misses as it took the first time.
  const G_TRICKY_AT = 3;
  // how a lesson is built decides how its formula is drawn (the lesson page and the rule box after a wrong grammar answer)
  const gSlotRole = (t) => /^(subject|pronoun|owner|doer)/i.test(t) ? 'who' : /^(time|place|where|when|how long|how \/ when)/i.test(t) ? 'when' : /^(verb|action|adjective|degree|how well|result|how)/i.test(t) ? 'does' : /^(object|thing|noun|amount|number|measure|owner or|someone)/i.test(t) ? 'thing' : '';
  const gShape = (L) => {
    const ft = L.formula.map(f => f.t).join(' ');
    if (/…/.test(L.title) && /因为|所以|不但|如果|只要|除了|先|越|虽然|一边/.test(ft)) return { k:'frame', label:'Frame with blanks', hint:'The red words are the frame. Fill the gaps with your own words.' };
    if (L.formula.length <= 3 && L.formula.some(f => /Sentence|Statement|Situation/.test(f.t))) return { k:'add', label:'One small add-on', hint:'Take a sentence you already have and add this.' };
    if (/\//.test(ft) && L.formula.some(f => f.k) && L.formula.length <= 3) return { k:'pick', label:'Pick one', hint:'Several words fit here. The examples show when to use each.' };
    return { k:'slots', label:'Word order', hint:'Each colour is a job in the sentence: who, when or where, what is done, and to what.' };
  };
  const gChips = (L) => { const sh = gShape(L); return L.formula.map(f => ({ t:f.t, cls:(f.k ? 'k ' : '') + (f.z ? 'zh ' : '') + (!f.k && sh.k === 'slots' ? gSlotRole(f.t) : (!f.k && sh.k !== 'slots' ? 'open' : '')), sep:f.sep, hasSep:f.sep !== '' })); };
  const glapseOf = (pid) => +((prefGet('glapse', {}) || {})[pid]) || 0;
  const flagOf = (k) => { const f = (prefGet('flag', {}) || {})[k]; return f && typeof f === 'object' ? f : null; };
  const trickyBy = (f, n, at) => (f ? (f.on ? true : n >= (+f.n || 0) + at) : n >= at);
  const trickyW = (zh) => trickyBy(flagOf('w:' + zh), lapseOf(zh), LEECH_AT);
  const trickyG = (pid) => trickyBy(flagOf('g:' + pid), glapseOf(pid), G_TRICKY_AT);
  const flagSet = (k, on, n) => { const v = Object.assign({}, prefGet('flag', {}) || {}); v[k] = on ? { on:true, at:Date.now() } : { on:false, at:Date.now(), n:n || 0 }; prefSet('flag', v); };
  // the small drawings in data/art.js (Mingming, tab banners, lanterns, the summit) as picture addresses
  const TOPKEY = { library:'library', words:'library', gtrack:'library', grammar:'library', web:'library', pinyin:'library', review:'review', greview:'review', testlobby:'review', listen:'talk', speak:'talk', journey:'journey' };   // which banner picture heads which page
  const ARTC = {};
  const artUri = (a, b) => { const k = a + (b ? '.' + b : ''); if (ARTC[k] === undefined) { const A = window.SHANLU_ART || {}; const svg = b ? (A[a] || {})[b] : A[a]; ARTC[k] = svg ? 'data:image/svg+xml;utf8,' + encodeURIComponent(svg) : ''; } return ARTC[k]; };
  // take over what older versions kept on the device only (stamp 1: older than anything set on another device)
  (() => {
    let changed = false;
    const old = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
    const l = old('shanlu-listen'), m = old('shanlu-memory');
    if (l && !PERSON.lsn) { PERSON.lsn = { v:{ lvl:l.lvl || 1, ok:l.ok || 0, miss:l.miss || 0 }, at:1 }; if (l.auto === false) PERSON.prefs.lsnAuto = { v:false, at:1 }; changed = true; }
    if (m) { if (m.on === false) PERSON.prefs.memOn = { v:false, at:1 }; (m.facts || []).forEach(f => { if (f && typeof f.t === 'string') PERSON.mem.facts.push({ t:f.t, d:f.d || '', at:1 }); }); changed = true; }
    ['shanlu-listen', 'shanlu-memory'].forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
    const seed = { voiceOnly:AICFG.voiceOnly, handsFree:AICFG.handsFree, ttsMode:AICFG.ttsMode, ttsVoice:AICFG.ttsVoice, asr:AICFG.asr, provider:AICFG.provider, claudeModel:AICFG.model, aliModel:aliCfg().model };
    Object.keys(seed).forEach(k => { if (seed[k] !== undefined && !PERSON.prefs[k]) { PERSON.prefs[k] = { v:seed[k], at:1 }; changed = true; } });
    if (changed) savePerson(false);
  })();
  const LSN = Object.assign({ lvl:1, ok:0, miss:0 }, (PERSON.lsn && PERSON.lsn.v) || {});   // working copy of the listening level
  const saveLsn = () => { PERSON.lsn = { v:{ lvl:lsnLvl(), ok:LSN.ok || 0, miss:LSN.miss || 0 }, at:Date.now() }; savePerson(); };
  // five listening levels: how fast the voice plays, and how long and casual Mingming's lines are
  const LSN_LEVELS = [
    { name:'slow and clear', factor:0.85, spec:'Reply with ONE very short sentence (about 10 characters or fewer), slow and clear, with no filler words.' },
    { name:'relaxed', factor:1, spec:'Reply with one or two short sentences (about 16 characters or fewer in total).' },
    { name:'everyday pace', factor:1.1, spec:'Reply with two short sentences (about 26 characters or fewer in total), the way a friendly person talks. You may open with a small filler such as 嗯 or 对了.' },
    { name:'quick', factor:1.2, spec:'Reply with two or three sentences (about 36 characters or fewer in total) at a natural speaking pace: casual, with a filler such as 嗯, 哦 or 对了, and you may add a quick aside before your question.' },
    { name:'fast and casual', factor:1.3, spec:'Reply the way a native speaker talks to a friend: two or three quick, casual sentences (about 46 characters or fewer in total) with fillers and an aside. Still use only listed words.' }
  ];
  const lsnLvl = () => Math.max(1, Math.min(5, Math.round(LSN.lvl) || 1));
  const lsnAuto = () => prefGet('lsnAuto', true) !== false;
  const memOn = () => prefGet('memOn', true) !== false;
  const memKey = (t) => String(t || '').trim().toLowerCase();
  const memAlive = (f) => !!f && typeof f.t === 'string' && (f.at || 0) > Math.max(PERSON.mem.cleared || 0, (PERSON.mem.del || {})[memKey(f.t)] || 0);
  const memFacts = () => (PERSON.mem.facts || []).filter(memAlive).sort((a, b) => (a.at || 0) - (b.at || 0));
  const memAdd = (t) => { const k = memKey(t); PERSON.mem.facts = memFacts().filter(f => memKey(f.t) !== k).concat([{ t, d:ymd(new Date()), at:Date.now() }]).slice(-30); savePerson(); };
  const memDrop = (k) => { PERSON.mem.del = Object.assign({}, PERSON.mem.del, { [k]:Date.now() }); PERSON.mem.facts = memFacts().filter(f => memKey(f.t) !== k); savePerson(); };
  const memWipe = () => { PERSON.mem.cleared = Date.now(); PERSON.mem.facts = []; savePerson(); };
  // facts about health, money, identity documents, politics, religion and the like are never kept, even if the AI suggests them (best effort: a keyword filter)
  const MEM_BLOCK = /health|medic|disease|diagnos|illness|\bill\b|sick|cancer|diabet|asthma|allerg|\bhiv\b|surgery|injur|pain|disab|heart|blood|pill|drug|doctor|hospital|clinic|mental|adhd|autis|bipolar|ptsd|trauma|chronic|pregnan|therapy|therapist|depress|anxi|salary|income|wage|debt|loan|money|bank|credit|password|address|phone number|email|passport|licen[sc]e|religio|church|mosque|temple|politic|vote|party|sexual|gay|lesbian|trans\b|immigra|visa|citizen|arrest|police|crime|prison|divorce|abuse|suicid|death|died|funeral/i;
  const cleanFact = (t) => { t = String(t || '').replace(/\s+/g, ' ').trim().slice(0, 80); return t.length < 4 || MEM_BLOCK.test(t) ? '' : t; };
  const SYNC_STORE = 'shanlu-sync';   // { token, gist, at } lives only on this device, never in the exported progress file
  let SYNCCFG = {};
  try { SYNCCFG = JSON.parse(localStorage.getItem(SYNC_STORE)) || {}; } catch (e) {}
  const saveSyncCfg = () => { lsSet(SYNC_STORE, JSON.stringify(SYNCCFG)); };
  const ERHUA_KEY = 'shanlu-erhua';
  let ERHUA_ON = false;
  try { ERHUA_ON = localStorage.getItem(ERHUA_KEY) === 'on'; } catch (e) {}
  const ERHUA = window.ShanluErhua && window.HSK1_ERHUA ? window.ShanluErhua.make(window.HSK1_ERHUA) : null;
  if (ERHUA && !ERHUA_ON) ERHUA.apply(window);

  // Which level this page shows. level.js sets it (saved in this browser; switching reloads the page). Each level keeps its own progress.
  const LV = window.SHANLU_LEVEL == null ? 1 : window.SHANLU_LEVEL;   // 0 means "All levels": every unlocked level together
  const ALL = LV === 0;
  const LVLS = ALL ? (window.SHANLU_LEVELS || [1]) : [LV];            // the levels whose content is shown
  const TOPL = Math.max.apply(null, LVLS);                             // the highest of them
  const LVN = ALL ? 'All levels' : 'HSK ' + LV;
  // "HSK 1", "HSK 1 and HSK 2", "HSK 1, HSK 2 and HSK 3": the lists the learner knows (everything up to the highest level shown)
  const LV_NAMES = Array.from({ length:TOPL }, (_, i) => 'HSK ' + (i + 1));
  const KNOWN_LISTS = LV_NAMES.length < 2 ? LV_NAMES[0] : LV_NAMES.slice(0, -1).join(', ') + ' and ' + LV_NAMES[LV_NAMES.length - 1];
  const listJoin = (a) => a.length < 2 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];   // "HSK 1", "HSK 1 and HSK 2", "HSK 1, HSK 2 and HSK 3"
  const LVL = window.ShanluLevel || { MAX_LEVEL:LV, PASS_PCT:80, PASS_COINS:5000, passBonus:() => 0, passedEntry:() => false, passedList:() => false, softLock:() => false, placed:() => 0, levelPassed:() => false, markPassed() {}, unlocked:() => true };
  const LV_DATA = (name) => window['HSK' + LV + '_' + name];
  // Any level, loaded or not: its words, lesson ids and the words of its word families and topics. The page loads only the level(s) it shows
  // (level.js); for the others this reads data/levels-index.js and applies the 儿 setting the same way erhua.js does for loaded files.
  const IDX = window.SHANLU_INDEX || {};
  const LEVEL_INFO = {};
  const levelInfo = (n) => {
    const W = window['HSK' + n + '_WORDS'];
    if (W) {
      const G = window['HSK' + n + '_GRAMMAR'] || {}, B = window['HSK' + n + '_WEBS'] || {};
      return { words:W, lessons:(G.lessons || []).map(l => l.id), hubs:(B.hubs || []).map(h => (h.words || []).map(x => x.zh)), topics:(B.topics || []).map(t => t.words || []) };
    }
    if (LEVEL_INFO[n]) return LEVEL_INFO[n];
    const d = IDX[n];
    if (!d) return { words:[], lessons:[], hubs:[], topics:[] };
    const plain = !!ERHUA && !ERHUA_ON;
    const zh = (z) => (plain ? ERHUA.zh(z) : z);
    const keep = (z) => !plain || ERHUA.twins.indexOf(z) < 0;
    const list = (a) => a.filter(keep).map(zh).filter((z, i, all) => all.indexOf(z) === i);
    LEVEL_INFO[n] = {
      words:d.w.filter(w => n > 1 || keep(w[0])).map(w => ({ zh:zh(w[0]), py:plain ? ERHUA.py(w[1]) : w[1], en:w[2], pos:w[3] })),
      lessons:d.l.slice(), hubs:d.h.map(list), topics:d.t.map(list)
    };
    return LEVEL_INFO[n];
  };
  const levelWords = (n) => levelInfo(n).words;
  // In "All levels" the content of every unlocked level is joined (HSK 1 first). Words are different in every level, so nothing is shared or duplicated.
  const LV_ALL = (name) => LVLS.map(n => window['HSK' + n + '_' + name]).filter(Boolean);
  const JOIN = (name, key) => [].concat.apply([], LV_ALL(name).map(d => d[key] || []));
  const WORDS = ALL ? [].concat.apply([], LV_ALL('WORDS')) : LV_DATA('WORDS');
  // which level each word belongs to, for the small tag in All levels (the highest level is "current", the others "old")
  const LEVEL_OF = {};
  if (ALL) LVLS.forEach(n => (window['HSK' + n + '_WORDS'] || []).forEach(w => { LEVEL_OF[w.zh] = n; }));
  const lvInfo = (zh) => (ALL && LEVEL_OF[zh] ? { hasLvTag:true, lvTag:'HSK ' + LEVEL_OF[zh], lvCls:(LEVEL_OF[zh] === TOPL ? 'cur' : 'old') + ' l' + LEVEL_OF[zh] } : { hasLvTag:false, lvTag:'', lvCls:'' });
  // Topics are shared by every level (content/topics.json): a topic has the same name at each level and holds that level's words.
  // In All levels the topics of the same name are joined (their words one after the other, HSK 1 first) and kept in the shared order.
  const mergeTopics = (lists) => {
    const byName = {};
    lists.forEach(list => list.forEach(t => {
      const host = byName[t.name];
      if (host) { t.words.forEach(z => { if (host.words.indexOf(z) < 0) host.words.push(z); }); host.sentence = t.sentence; host.to = t.to; host.cta = t.cta; }
      else byName[t.name] = Object.assign({}, t, { words:t.words.slice() });
    }));
    return Object.keys(byName).map(k => byName[k]).sort((x, y) => x.order - y.order);
  };
  // Lessons are grouped by what they help you say (content/categories-grammar.json): sorted by category, then by level, then by lesson order.
  const LESSON_LV = {};
  LVLS.forEach(n => ((window['HSK' + n + '_GRAMMAR'] || {}).lessons || []).forEach(l => { LESSON_LV[l.id] = n; }));
  const LESSONS = (ALL ? JOIN('GRAMMAR', 'lessons') : LV_DATA('GRAMMAR').lessons).map((l, i) => ({ l, i })).sort((a, b) => ((a.l.catOrder || 0) - (b.l.catOrder || 0)) || (a.i - b.i)).map(x => x.l);
  // A level can add words to a character group of a lower level (webs.json "extends": 高中 for the HSK 1 group 中).
  // In All levels they join that group. On one level they stay out: the lower group's words are not part of that level's word list.
  const webHubs = () => {
    const hubs = JOIN('WEBS', 'hubs').map(h => Object.assign({}, h, { words:h.words.slice() }));
    LVLS.forEach(n => {
      const d = window['HSK' + n + '_WEBS']; if (!d || !d.extends) return;
      d.extends.forEach(e => { const host = hubs.find(x => x.hub === e.hub); if (host) e.words.forEach(w => { if (!host.words.some(x => x.zh === w.zh)) host.words.push(w); }); });
    });
    return hubs;
  };
  const { hubs:HUBS, opps:OPPS, topics:TOPICS } = ALL ? { hubs:webHubs(), opps:JOIN('WEBS', 'opps'), topics:mergeTopics(LV_ALL('WEBS').map(d => d.topics || [])) } : LV_DATA('WEBS');
  // Listening lab and practice scripts: a level without them (none yet for HSK 3) has those parts switched off.
  const { clips:CLIPS, tones:TONES, pairs:PAIR_DATA } = Object.assign({ clips:[], tones:(window.HSK1_LISTEN || {}).tones || [], pairs:[] }, (ALL ? { clips:JOIN('LISTEN', 'clips'), tones:(LV_ALL('LISTEN')[0] || {}).tones, pairs:JOIN('LISTEN', 'pairs') } : LV_DATA('LISTEN')) || {});
  // two-syllable words for the tone-pair trainer; the pair [3, 3] is said as 2 + 3 (the first of two third tones rises)
  const PAIR_LIST = () => PAIR_DATA.filter(p => BANK[p.zh]);
  const pairHit = (t, slot, n) => n === t[slot - 1] || (slot === 1 && t[0] === 3 && t[1] === 3 && n === 2);
  // Say it (D2): the view. The chart is 320 x 140: your pitch (solid) and the model's (dashed), in semitones around each voice's middle
  const TONE_NAME = { 1:'high and level', 2:'rising', 3:'low (dipping)', 4:'falling', 5:'light and short' };
  const HEARD = { level:'stayed level', rise:'went up', dip:'dipped, then rose', low:'stayed low', fall:'went down', none:'had no clear pitch' };
  const TONE_TIP = { 1:'Keep it high and flat, like singing one note.', 2:'Start in the middle and rise, as in a surprised "what?"', 3:'Go low. In a word, keep it low and short.', 4:'Start high and drop sharply, like a firm "No!"' };
  const sayPath = (curve) => { if (!curve || !curve.length) return ''; let d = '', pen = false; curve.forEach(p => { if (p.st === null || p.st === undefined) { pen = false; return; } const x = (10 + p.x * 300).toFixed(1), y = (70 - Math.max(-12, Math.min(12, p.st)) * 5).toFixed(1); d += (pen ? 'L' : 'M') + x + ' ' + y; pen = true; }); return d; };
  const sayIdeal = (t) => { const n = t.length; let d = ''; t.forEach((tn, i) => { const sh = (window.ShanluPitch && window.ShanluPitch.TONE_SHAPE[tn]) || [0, 0]; sh.forEach((v, k) => { const x = 10 + 300 * (i + k / (sh.length - 1)) / n, y = 70 - v * 5; d += (k ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); }); }); return d; };
  const sayView = (S, app) => {
    const g = S.say, it = g && g.it, res = g && g.res, syls = it ? (it.py ? it.py.split(/\s+/) : []) : [];
    const model = it ? app.sayModels[it.zh] : null;
    const rows = res ? res.syl.map((x, i) => {
      const label = (it.t.length > 1 ? (i === 0 ? '1st syllable' : '2nd syllable') : 'The tone') + ' (' + x.want + (x.want === 5 ? ', light' : '') + ')';
      if (x.want === 5) return { cls:'skip', text:label + ': a light tone, not judged.' };
      return x.ok ? { cls:'ok', text:'✓ ' + label + ': ' + TONE_NAME[x.want] + '.' } : { cls:'bad', text:'✗ ' + label + ': should be ' + TONE_NAME[x.want] + '; yours ' + HEARD[x.heard] + '. ' + (TONE_TIP[x.want] || '') };
    }) : [];
    return {
      sayItem:!!it, sayZh:it ? it.zh : '', sayPy:it ? it.py : '', sayTones:it ? it.t.map(x => (x === 5 ? 'light' : x)).join(' + ') : '',
      sayRecording:!!g && g.rec === 'rec', sayIdleBtn:!g || g.rec !== 'rec', sayBtnText:g && g.rec === 'done' ? 'Say it again' : 'Say it',
      sayNote:g ? g.note || '' : '', hasSayNote:!!(g && g.note),
      sayHasRes:!!res, sayRows:rows, sayAllOk:!!res && res.syl.every(x => x.ok),
      sayVerdict:res ? (res.syl.every(x => x.ok) ? (it.t.length > 1 ? 'Those tones sound right.' : 'That tone sounds right.') : 'Not quite. Compare your line with the dashed one.') : '',
      sayMine:res ? sayPath(res.curve) : '', sayModelPath:model ? sayPath(model) : (it ? sayIdeal(it.t) : ''), sayModelLabel:model ? 'Dashed: the recording' : 'Dashed: the tone shape',
      sayCut:res && res.cuts && res.cuts.length > 2 ? (10 + res.cuts[1] * 300).toFixed(1) : '', sayHasCut:!!(res && res.cuts && res.cuts.length > 2),
      sayStats:S.sayTotal ? S.sayRight + ' of ' + S.sayTotal + ' right' : '', hasSayStats:S.sayTotal > 0,
      sayStart:app.sayStart, sayDone:app.sayDone, sayRedo:app.sayRedo, sayHear:app.sayHear, sayNextFn:app.sayNext, sayHearCls:S.playing === 'sayit' ? 'on' : ''
    };
  };
  const { scenarios:SCEN, phrases:PHRASES } = (ALL ? { scenarios:JOIN('SPEAK', 'scenarios'), phrases:JOIN('SPEAK', 'phrases') } : LV_DATA('SPEAK')) || { scenarios:[], phrases:[] };
  const HAS_LISTEN = CLIPS.length > 0;
  // the level each clip belongs to; in All levels the highest level is "current"
  const CLIP_LV = [];
  LVLS.forEach(n => ((window['HSK' + n + '_LISTEN'] || {}).clips || []).forEach(() => CLIP_LV.push(n)));
  // A random clip. Clips of the current level are 5 times as likely as older levels' clips; clips you have not tried or got wrong come up more
  // often than ones you already caught completely; the last few clips are not repeated.
  const pickClip = (best, recent) => {
    const n = CLIPS.length;
    if (n <= 1) return 0;
    const skip = (recent || []).slice(-Math.min(6, n - 1));
    let total = 0;
    const w = CLIPS.map((_, i) => {
      if (skip.indexOf(i) >= 0) return 0;
      const b = (best && best[i]) || 0;
      const need = b >= 0.99 ? 0.35 : (b > 0 ? 1.3 - 0.6 * b : 1.5);
      const x = (CLIP_LV[i] === TOPL ? 5 : 1) * need;
      total += x; return x;
    });
    let r = Math.random() * total;
    for (let i = 0; i < n; i++) { r -= w[i]; if (r <= 0 && w[i] > 0) return i; }
    return 0;
  };
  const HAS_SCRIPTS = SCEN.length > 0;
  // Talk-with-AI role-play settings are the practice scripts' scenarios (title, sub and goals); a level without scripts has free chat only
  const AISCN = SCEN;
  // stand-ins so the screens that are switched off still render without errors
  const NO_SC = { id:'', glyph:'', title:'', sub:'', goals:[], words:[], ai:[{ zh:'', py:'', en:'' }], you:[{ zh:'', py:'', en:'' }] };
  const NO_CLIP = { zh:'', py:'', en:'', words:[], notes:[] };
  const REPO = 'alvinyu20/hsk-path';
  // Progress is kept per level. "All levels" has a key of its own for the daily numbers (XP, streak, today's list), but the words, grammar,
  // speaking and listening progress (SPLIT) is read from and written back to each level's own save, so every view shows the same progress.
  const storeKey = (n) => (n === 1 ? 'shanlu-progress-v1' : 'shanlu-progress-v1-l' + n);
  const KEY = ALL ? 'shanlu-progress-v1-all' : storeKey(LV);
  const SPLIT = ['ws', 'misses', 'gres', 'gpt', 'sres', 'clipBest', 'lrn', 'rlog'];
  const LESSON_ALIAS = { 2:{ modal:'modal2' } };   // an HSK 2 lesson id that used to clash with an HSK 1 id

  const SYS = {
    '2.0': { levels:[['1', '150'], ['2', '300'], ['3', '600'], ['4', '1,200'], ['5', '2,500'], ['6', '5,000']], note:'Six separate level exams. Word totals are cumulative.' },
    '3.0': { levels:[['1', '300'], ['2', '500'], ['3', '1,000'], ['4', '2,000'], ['5', '3,600'], ['6', '5,400'], ['7', ''], ['8', ''], ['9', '']], note:'Three stages: elementary (1–3), intermediate (4–6), advanced (7–9). Levels 7–9 are tested in one exam and scored as 7, 8 or 9. Word totals are cumulative.' }
  };

  // ---------- word memory model (simplified FSRS-style) ----------
  const LIMIT_OPTIONS = [5, 10, 20, 0];            // 0 = no limit (the default)
  const limitOf = (S) => (S.nlimit > 0 ? S.nlimit : Infinity);
  const DIMS = ['see', 'hear', 'prod'];
  // Real elapsed time: every dimension remembers when it was last reviewed (t, in ms). Older saves had only a fixed `l`, which never grew.
  const DAY_MS = 864e5;
  const lOf = (d) => (d.t ? Math.max(0, (Date.now() - d.t) / DAY_MS) : (d.l || 0));
  const retr = (d, off) => (d.s > 0 ? Math.pow(1 + (19 / 81) * (lOf(d) + (off || 0)) / d.s, -0.5) : 0);
  const mast = (d) => (d.s > 0 ? Math.min(100, 100 * Math.log(1 + d.s) / Math.log(91)) : 0);
  const wMastery = (w) => Math.round(DIMS.reduce((a, k) => a + mast(w[k]), 0) / 3);
  const levelOf = (m) => (m <= 0 ? 'new' : m < 30 ? 'learning' : m < 55 ? 'familiar' : m < 80 ? 'strong' : 'mastered');
  const LEVEL_LABEL = { new:'New', learning:'Learning', familiar:'Familiar', strong:'Strong', mastered:'Mastered' };
  // How sure the site wants to be before a word comes back: it returns when the recall chance falls to this. 90% by default; 85% or 80%
  // means fewer reviews and more forgetting. A word's interval in days is its stability times retK (1.0 at 90%). A person's setting: it follows them.
  const retention = () => { const r = Number(prefGet('retention', 0.9)); return r >= 0.75 && r <= 0.95 ? r : 0.9; };
  const retK = () => (1 / (retention() * retention()) - 1) * 81 / 19;
  // A word the level check marked "probably known" carries pk, the day it may first come back (the check releases 20 a day); one answer in Review removes it.
  // Due dates count in whole days, switching over at local midnight: what comes due later today is already due this morning (so the day's list is
  // fixed when the day starts), and what you reviewed today does not come back until tomorrow at the earliest. dueIn() is days until due; <= 0 means due.
  let dayStart0 = 0, dayStart1 = 0;   // today's local midnight and the next one, worked out once a day (a screen draw asks thousands of times)
  const dayStartMs = () => {
    const t = Date.now(); if (t >= dayStart0 && t < dayStart1) return dayStart0;
    const n = new Date(t); dayStart0 = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime(); dayStart1 = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1).getTime();
    return dayStart0;
  };
  const dueIn = (d, off) => {
    let base = d.s * retK() - lOf(d) - (off || 0); if (d.pk) base = Math.max(base, (d.pk - Date.now()) / DAY_MS - (off || 0));
    if (d.nu && d.nu > (d.t || 0)) base = Math.min(base, (d.nu - Date.now()) / DAY_MS - (off || 0));   // a game miss nudged it (gmNudge): due from then on; the next answer clears it (bump makes a new object)
    base -= (dayStartMs() + DAY_MS - Date.now()) / DAY_MS;   // the rest of today counts as already here
    if (!off && d.t && d.t >= dayStartMs()) base = Math.max(base, 1e-6);   // reviewed today: not before tomorrow
    return base;
  };
  // One answer changes a skill's stability (s) and its difficulty (d, 1 to 10, starts at 5). The growth factors and the lapse rule are hand-set, not fitted.
  // o.relearn: the card is being answered again in the same session after a lapse. That is relearning, so the stability does not grow
  // (before this, a word forgotten at 90 days came back at 31 days and then jumped to 50 days after one Good).
  // o.side (25 Dec, from the first calibration check, tools/calibration.py): each side is tested by its own cards, and with the same growth for
  // all three the model expected 85% everywhere while Alvin got 69% right on typed or said recall and 96-98% on reading and listening cards
  // (flip, choice, listening choice). So a right answer now grows a typed/said stability less and a reading/listening one more (SIDE_GAIN, on
  // the gain of that answer). It goes only part of the way (the fit wanted about 0.34 and 5-10): one learner, six weeks, rebuilt data.
  // Re-run the check on the exact log (p, s logged since 25 Dec) before moving these, or replace them with a fitted model (D6).
  const SIDE_GAIN = { see:1.5, hear:1.5, prod:0.6 };
  const bump = (d, r, o) => {
    const R = retr(d);
    const dif = d.d || 5;
    const confirm = !!d.pk && (r === 'good' || r === 'easy');   // "probably known" and right: the person knew it already, so the first interval is long, not a new word's 1 or 3 days
    const grow = (f) => 1 + (f - 1) * Math.max(0.5, 1.3 - 0.06 * dif);   // harder cards grow more slowly, easier ones a little faster
    let s = d.s, nd = dif;
    if (r === 'again') { s = s > 0 ? Math.max(0.4, Math.min(s * 0.35, 6)) : 0.4; nd = Math.min(10, dif + 0.8); }
    else if (o && o.relearn) { nd = dif; }
    else if (r === 'hard') { s = s > 0 ? Math.max(0.8, s * grow(1.25)) : 1; nd = Math.min(10, dif + 0.3); }
    else if (r === 'good') { s = s > 0 ? s * grow(2.2 + 1.4 * (1 - R)) : 1.5; nd = dif + (5 - dif) * 0.05; }   // on time (recall 90%) a Good makes the interval about 2.3 times longer (it was 1.7: three timers per word brought words back too often)
    else { s = s > 0 ? s * grow(3.2 + 1.8 * (1 - R)) : 3; nd = Math.max(1, dif - 0.5); }
    const gain = (o && o.side && SIDE_GAIN[o.side]) || 1;
    if (gain !== 1 && d.s > 0 && r !== 'again' && !(o && o.relearn)) s = d.s + (s - d.s) * gain;
    if (confirm) s = Math.max(s, r === 'easy' ? 45 : 20);
    return { s, t:Date.now(), d:Math.round(nd * 100) / 100 };
  };
  const fmtInterval = (s) => { const d = s * retK(); return d < 1 ? 'Today' : d < 1.5 ? 'Tomorrow' : d < 45 ? 'In ' + Math.round(d) + ' days' : 'In ' + Math.round(d / 30) + ' months'; };

  // Second readings (E5, 7 Dec 2026): a card for a character's second reading (还 huán, 行 háng …, content/readings.tsv) is keyed as the
  // character plus a variation selector (U+FE01/FE02), so its progress is its own. It shows as the plain character (runtime.js drops the
  // selector from everything drawn), and bareZh gives the plain character wherever a key is matched against text or typed answers.
  // Its twin (the first reading's card) never sits beside it as a wrong answer (sameMeaning).
  const VS_RE = /[\uFE01-\uFE03]/g;
  const bareZh = (z) => String(z == null ? '' : z).replace(VS_RE, '');
  const BANK = {};
  const EX = {};
  const NOTE = {};   // optional short teaching note per word (content/words-*.tsv, 6th column)
  const EXS = {};    // every example sentence for a word: its main one first, then the extras (content/examples-*.tsv)
  WORDS.forEach(w => { BANK[w.zh] = { zh:w.zh, py:w.py, en:w.en, pos:w.pos, rd2:!!w.rd2 }; EX[w.zh] = w.ex; NOTE[w.zh] = w.note || ''; EXS[w.zh] = [w.ex].concat(w.more || []); });
  // a random example that fits (`ok`), so the same word does not always come with the same sentence
  // a sentence where the word stands once, as a word of its own: it can be blanked (Fill it)
  const gapOk = (e, zh) => { const b = bareZh(zh); return !!e && e.toks.indexOf(b) >= 0 && e.zh.split(b).length === 2; };
  const pickEx = (zh, ok) => { const all = EXS[zh] || [{ zh:'', py:'', en:'', toks:[] }]; const fit = ok ? all.filter(ok) : all; const pool = fit.length ? fit : all; return pool[Math.floor(Math.random() * pool.length)]; };
  const strHash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
  const CLIP_PY = {};
  CLIPS.forEach(c => c.words.forEach(w => { CLIP_PY[w.zh] = w.py; }));
  const BANK_KEYS = Object.keys(BANK);
  // TWIN: a second reading's card and its first reading's card point at each other (both need the reading or the meaning spelled out)
  const TWIN = {}; BANK_KEYS.forEach(z => { const b = bareZh(z); if (b !== z) { TWIN[z] = BANK[b] ? b : '(other level)'; if (BANK[b]) TWIN[b] = z; } });

  // ---------- the learning path (Learn > Path) ----------
  // data/path.js (built by tools/build-path.py from content/path.json): per level, units of stops. A word stop is a small group of related
  // words, met for the first time in a short lesson; a grammar stop opens one grammar lesson. Nothing is locked: the path only says what
  // comes next. A word stop is done when every word in it has been started (here, in a web, or in Review) or its lesson was finished;
  // a grammar stop is done when its lesson was passed (80%).
  const PATH = window.SHANLU_PATH || {};
  // The pictures below arrive a moment after the first draw (lateData): until then they are empty and the screens draw without them.
  let PSCENE = window.SHANLU_PATH_SCENES || {};
  let PTILE = window.SHANLU_PATH_TILES || {};     // the wallpaper behind each unit's trail   // the pictures of the themed path (data/path-scenes.js)
  let SSCN = window.SHANLU_SPEAK_SCENES || {};     // one drawn place for each practice script (data/speak-scenes.js)
  const aiSceneOf = (S) => (S.aiScn >= 0 ? (SCEN[S.aiScn] ? SSCN[SCEN[S.aiScn].scene || SCEN[S.aiScn].bad || SCEN[S.aiScn].id] || null : null) : SSCN.free);   // the drawn place behind the chat (Free chat has its own)
  const scnImg = (im) => (im ? 'background-color:' + im.c + ';background-image:url("' + im.u + '")' : '');
  const SCEN_AT = {};
  SCEN.forEach((x, i) => { SCEN_AT[x.id] = i; });
  // E3: a scenario with "bad" is the bad-day version of another one (the café is out of tea, the train is late). It is not listed on
  // its own: the scenario it belongs to offers it (Good day / Bad day). SCEN_LIST holds the ordinary ones, with their index in SCEN.
  const SCEN_LIST = SCEN.map((x, i) => ({ x, i })).filter(o => !o.x.bad);
  const BAD_OF = {}; SCEN.forEach((x, i) => { if (x.bad) BAD_OF[x.bad] = i; });
  const scnArt = (x) => (x ? SSCN[x.scene || x.bad || x.id] || null : null);   // the backdrop: its own, the one it borrows, or its ordinary day's
  // which of the two lines (a choice, "alt") was said at each turn of the scenario being played: S.salt = { id: { turn: 0 or 1 } }
  const scnPick = (S, sc, k) => (((S.salt || {})[sc.id] || {})[k] || 0);
  const scnLine = (line, alt) => (alt && line.alt ? line.alt : line);
  // the data's subtitles end in "5 turns" (the whole dialogue), which clashed with the card's own count of the learner's lines: keep only the place
  SCEN.forEach((x) => { if (x.sub) x.sub = x.sub.replace(/,\s*\d+\s*turns?\s*$/i, ''); });
  const PATH_LVLS = LVLS.filter(n => PATH[n] && (PATH[n].units || []).length);
  const LESSON_AT = {};
  LESSONS.forEach((L, i) => { LESSON_AT[L.id] = i; });
  const lessonById = (id) => { if (LESSON_AT[id] !== undefined) return LESSONS[LESSON_AT[id]]; for (let n = 1; n <= 6; n++) { const G = window['HSK' + n + '_GRAMMAR']; const L = G && (G.lessons || []).find(x => x.id === id); if (L) return L; } return null; };
  const POS_NAME = { n:'noun', v:'verb', adj:'adjective', adv:'adverb', pron:'pronoun', num:'number', m:'measure word', qw:'question word', phr:'phrase', time:'time word', conj:'conjunction', prep:'preposition', part:'particle', loc:'place word', suf:'suffix' };
  const STOP_COINS = 10;     // coins for finishing a word stop the first time
  const TEST_COIN = 3;       // Review > Test: each right answer (+1 from the third in a row)
  const QS_MAX = 30, QS_RUN = 5, QS_CHECK = 4;
  const plural2 = (n, a, b) => n + ' ' + (n === 1 ? a : b);   // the quick sort: at most 30 words; five "Not yet" in a row ends it; every 4th "Know it" gets a meaning check
  const JY_HOLD_MS = 600;   // X3: how long you press on the turned postcard to stamp it
  const FIRST_SESSION_COINS = 50;   // a new person's first stop pays this instead, so day one ends with the Journey's second stop (50 coins) ready
  const PATH_BATCH = 4;      // most words met before the first questions about them
  const PATH_XS = [50, 68, 78, 68, 50, 32, 22, 32];   // where the stops sit across the trail (percent from the left), one after the other
  const stopWords = (st) => (st.k === 'w' ? st.w.filter(z => BANK[z]) : []);
  const stopTitle = (st) => st.t + (st.p ? ' (' + st.p[0] + ' of ' + st.p[1] + ')' : '');
  const wStarted = (S, zh) => !!(S.ws[zh] && S.ws[zh].see.s > 0) || !!(S.lrn || {})[zh] || !!(S.wlearned || {})[zh];
  const stopState = (S, st) => {   // 'done' | 'part' | 'new'
    const home = STOP_BY[st.id]; if (home && home.lv <= LVL.placed()) return 'done';   // a level the person tested out of (the level check): its stops are behind them
    if (st.k === 's') return sDone(S.sres, st.s) ? 'done' : 'new';
    if (st.k === 'l') return psgRes(st.l) ? 'done' : 'new';
    if (st.k === 'g') { const i = LESSON_AT[st.g]; const best = i === undefined ? 0 : (S.gres[LESSONS[i].id] || 0); return best >= 80 ? 'done' : best > 0 ? 'part' : 'new'; }
    const ws = stopWords(st); const n = ws.filter(z => wStarted(S, z)).length;
    if (!ws.length || n === ws.length || prefGet('pth.' + st.id, 0)) return 'done';
    return n > 0 ? 'part' : 'new';
  };
  // The path is written with the official word forms. In plain mode the site has rewritten its words (这儿 is gone, 一点儿 is 一点 ...), so the
  // path's lists go through the same rewrite: twins (这儿 next to 这里) drop out, the others take their plain form, and repeats are removed.
  const plainWords = (arr) => {
    if (!ERHUA || ERHUA_ON) return arr;
    const out = [];
    arr.forEach(z => { if (ERHUA.twins.indexOf(z) >= 0) return; const q = ERHUA.zh(z); if (out.indexOf(q) < 0) out.push(q); });
    return out;
  };
  // Listening passages (data/passages.js): a short dialogue, then questions in Chinese. A Path stop of kind "l"; the result is a person pref
  // 'psg.<id>' = { b: best right answers, n: times finished } (it travels with the person, like the other Path receipts).
  const PSG_BY = {};
  Object.keys(window.SHANLU_PASSAGES || {}).forEach(n => (window.SHANLU_PASSAGES[n] || []).forEach(p => { PSG_BY[p.id] = p; }));
  const PSG_COIN = 6, PSG_BONUS = 10, PSG_AGAIN = 2;   // first time: 6 per right answer and 10 more when all are right; after that 2 per right answer
  // One try at a passage (2 Dec): up to 3 of its detail questions, 1 "what's going on", 2 true / false / not said, 1 who said it, putting events
  // in order and 1 grammar pattern to pick by ear (the missing-word kind was dropped 3 Dec: typing one word did not train listening), in that order; "what comes next" happens during the first listen.
  // Each try draws again, so a retry is not the same set. Kinds whose content is still waiting for review are simply absent from the data.
  // Grammar by ear (8 Dec, Alvin: "exposure to as many grammar points as possible"): of a passage's grammar questions, ask the point you have been
  // asked least (person pref `gear` = {point: times asked}, any passage and level; merged per point in sync.js); ties are random. So replays go through
  // every point a dialogue has before one comes back.
  // H6 (10 Dec): a small day log for the weekly recap, for things no other record keeps by day. Person pref `dlog` = {'<ymd>|<what>': count}
  // (say = lines said right, gram / gramok = grammar-by-ear questions answered / right); flat keys so sync merges it per key (mergeLapse, max).
  const dlogAdd = (what, n) => {
    try {
      const d = ymd(new Date()), k = d + '|' + what, cur = Object.assign({}, prefGet('dlog', {}) || {});
      cur[k] = (+cur[k] || 0) + (n || 1);
      const cut = ymd(new Date(Date.now() - 70 * 864e5));
      Object.keys(cur).forEach(x => { if (x.slice(0, 10) < cut) delete cur[x]; });
      prefSet('dlog', cur);
    } catch (e) {}
  };
  // H6 (10 Dec): the weekly recap. Last week (Monday to Sunday) beside the week before, from what is kept by day: activity and minLog in every
  // level's store, the answer log (rlog, newest 800 a level), the sprint history and the day log above. Worked out once a day (wrCache).
  let wrCache = { k:'', v:null };
  const weekRecap = (extra) => {
    const now = new Date(), today = ymd(now);
    const dlog = prefGet('dlog', {}) || {}, sp = ((prefGet('sprint', {}) || {}).runs) || [];
    const ck = today + '|' + Object.keys(dlog).length + '|' + sp.length + '|' + (extra || '');   // extra: coins and sync epoch, so new study or synced data shows
    if (wrCache.k === ck) return wrCache.v;
    const mon = new Date(now); mon.setHours(12, 0, 0, 0); mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const wk = (back) => { const a = new Date(mon); a.setDate(mon.getDate() - 7 * back); const days = []; for (let i = 0; i < 7; i++) { const d = new Date(a); d.setDate(a.getDate() + i); days.push(ymd(d)); } return days; };
    const W1 = wk(1), W2 = wk(2);
    const stores = readAllStores().filter(Boolean);
    const act = {}, mins = {}, log = [];
    stores.forEach(st => {
      Object.keys(st.activity || {}).forEach(d => { if (st.activity[d]) act[d] = 1; });
      Object.keys(st.minLog || {}).forEach(d => { mins[d] = (mins[d] || 0) + (Number(st.minLog[d]) || 0); });
      (Array.isArray(st.rlog) ? st.rlog : []).forEach(e => { if (Array.isArray(e)) log.push(e); });
    });
    const first = {};   // the first logged answer of each word: a word first answered in the week counts as new that week
    log.forEach(e => { const d = ymd(new Date(e[0])); if (!first[e[1]] || d < first[e[1]]) first[e[1]] = d; });
    const sum = (days, f) => days.reduce((a, d) => a + (f(d) || 0), 0);
    const one = (days) => {
      const set = new Set(days);
      const ans = log.filter(e => set.has(ymd(new Date(e[0]))));
      return {
        days:days.filter(d => act[d]).length,
        min:Math.round(sum(days, d => mins[d])),
        ans:ans.length, ok:ans.filter(e => e[3] !== 'a').length,
        neww:Object.keys(first).filter(z => set.has(first[z])).length,
        say:sum(days, d => +dlog[d + '|say']), sayw:sum(days, d => +dlog[d + '|sayw']), gram:sum(days, d => +dlog[d + '|gram']), gramok:sum(days, d => +dlog[d + '|gramok']),
        cpm:Math.max(0, ...sp.filter(r => set.has(r.d)).map(r => Math.max(0, ...(r.c || [0])))),
        best:days.reduce((b, d) => (mins[d] || 0) > (b.m || 0) ? { d, m:Math.round(mins[d]) } : b, {}),
      };
    };
    const a = one(W1), b = one(W2);
    const fmt = (d) => { const x = new Date(d + 'T12:00:00'); return x.getDate() + ' ' + x.toLocaleString('en-US', { month:'short' }); };
    const ch = (x, y, unit) => y > 0 || x > 0 ? (x === y ? 'same as the week before' : (x > y ? '+' : '−') + Math.abs(x - y).toLocaleString('en-US') + (unit || '') + ' on the week before') : '';
    const up = (x, y) => x > y ? 'up' : x < y ? 'down' : '';
    // the change in a few characters, for the arrows: ▲55, ▼3, = (nothing when both weeks are 0)
    const sh = (x, y) => (y > 0 || x > 0 ? (x === y ? '=' : (x > y ? '▲' : '▼') + Math.abs(x - y).toLocaleString('en-US')) : '');
    // k: what it is, g: a character that stands for it, l: the label, s: the short change
    const tiles = [
      { k:'days', g:'日', v:a.days + '/7', l:'days you studied', d:ch(a.days, b.days), s:sh(a.days, b.days), c:up(a.days, b.days), on:true },
      { k:'min', g:'时', v:a.min.toLocaleString('en-US'), l:'minutes', d:ch(a.min, b.min), s:sh(a.min, b.min), c:up(a.min, b.min), on:true },
      { k:'ans', g:'答', v:a.ans.toLocaleString('en-US'), l:'words answered' + (a.ans ? ' · ' + Math.round(100 * a.ok / a.ans) + '% right' : ''), d:ch(a.ans, b.ans), s:sh(a.ans, b.ans), c:up(a.ans, b.ans), on:true },
      { k:'new', g:'新', v:String(a.neww), l:'new words', d:ch(a.neww, b.neww), s:sh(a.neww, b.neww), c:up(a.neww, b.neww), on:a.neww > 0 || b.neww > 0 },
      { k:'say', g:'说', v:String(a.say), l:'lines said right out loud', d:ch(a.say, b.say), s:sh(a.say, b.say), c:up(a.say, b.say), on:a.say > 0 || b.say > 0 },
      { k:'sayw', g:'念', v:String(a.sayw), l:'new words said right out loud', d:ch(a.sayw, b.sayw), s:sh(a.sayw, b.sayw), c:up(a.sayw, b.sayw), on:a.sayw > 0 || b.sayw > 0 },
      { k:'gram', g:'听', v:a.gramok + '/' + a.gram, l:'grammar by ear right', d:'', s:'', c:'', on:a.gram > 0 },
      { k:'cpm', g:'快', v:String(a.cpm), l:'characters a minute, best sprint', d:b.cpm ? ch(a.cpm, b.cpm) : '', s:b.cpm ? sh(a.cpm, b.cpm) : '', c:b.cpm ? up(a.cpm, b.cpm) : '', on:a.cpm > 0 },
    ].filter(t => t.on);
    // the seven days for the dots: studied or not, minutes, the best day
    const week = W1.map((d, i) => ({ d, lbl:'MTWTFSS'.charAt(i), min:Math.round(mins[d] || 0), on:!!act[d], best:d === a.best.d }));
    const v = { mon:W1[0], has:a.days > 0, title:'Last week · ' + fmt(W1[0]) + ' – ' + fmt(W1[6]), range:fmt(W1[0]) + ' – ' + fmt(W1[6]), tiles, week, days:a.days, daysS:sh(a.days, b.days), daysC:up(a.days, b.days),
      bestShort:a.best.d ? new Date(a.best.d + 'T12:00:00').toLocaleString('en-US', { weekday:'long' }) + ', ' + a.best.m + ' min' : '',
      best:a.best.d ? 'Best day: ' + new Date(a.best.d + 'T12:00:00').toLocaleString('en-US', { weekday:'long' }) + ', ' + a.best.m + ' minutes.' : '' };
    wrCache = { k:ck, v };
    return v;
  };
  const gearPick = (list) => {
    if (!list || !list.length) return [];
    const seen = prefGet('gear', {}) || {}; const n = (g) => +seen[g.pid] || 0;
    const low = Math.min(...list.map(n));
    return shuffle(list.filter(g => n(g) === low)).slice(0, 1);
  };
  const psgBuild = (p) => {
    const take = (arr, n) => shuffle((arr || []).slice()).slice(0, n);
    const mc = take(p.qs.map((q, i) => i), 3).sort((a, b) => a - b).map(i => ({ t:'mc', k:'q', q:p.qs[i] }));
    const out = mc.concat(take(p.infer, 1).map(q => ({ t:'mc', k:'infer', q })), take(p.tf, 2).map(q => ({ t:'tf', q })), take(p.who, 1).map(w => ({ t:'who', line:w.line })),
      (p.order || []).length >= 3 ? [{ t:'order' }] : [], gearPick(p.gram).map(g => ({ t:'gram', g })));
    return out.map(it => {
      if (it.t === 'mc' || it.t === 'gram') it.ord = shuffle([0, 1, 2, 3]);
      if (it.t === 'order') { const n = p.order.length; let o = shuffle(Array.from({ length:n }, (x, i) => i)); if (o.every((v, i) => v === i)) o = o.slice(1).concat(o[0]); it.ord = o; }
      return it;
    });
  };
  const psgQN = (p) => Math.min(3, p.qs.length) + Math.min(1, (p.infer || []).length) + Math.min(2, (p.tf || []).length) + ((p.who || []).length ? 1 : 0) + ((p.order || []).length >= 3 ? 1 : 0) + ((p.gram || []).length ? 1 : 0) + (p.next ? 1 : 0);   // questions in one try
  const psgBestT = (id) => { const r = psgRes(id); return r ? r.b + ' of ' + (r.k || PSG_BY[id].qs.length) : ''; };
  const psgItemLines = (p, it) => it.t === 'mc' || it.t === 'tf' ? [].concat(it.q.line == null ? [] : it.q.line) : it.t === 'who' ? [it.line] : it.t === 'gram' ? [it.g.line] : [];
  // passage speed (its own setting, saved as the person pref 'psgSpeed'; absolute, not a multiple of the voice speed in Settings).
  // Speed rungs (0.8×, 1×, 1.25×, 1.5×): get every question right after hearing it only at a speed or faster, and that rung (and the ones
  // below it) is cleared for good. The first clear of 1.25× and of 1.5× pays coins, once per passage (RUNG_COIN.psg).
  // Listening lab clips have rungs too: every word right in Dictation (RUNG_COIN.clip), saved as the person pref 'cr.' + the clip's Chinese.
  const RUNGS = [0.8, 1, 1.25, 1.5];
  const RUNG_COIN = { psg:{ 1.25:10, 1.5:15 }, clip:{ 1.25:3, 1.5:5 } };
  const rungOf = (rate) => RUNGS.filter(r => rate >= r - 1e-9).pop() || 0;   // the highest rung at or below a speed
  const rungX = (r) => String(r) + '×';
  const rungPay = (kind, from, to) => RUNGS.filter(r => r > from && r <= to).reduce((a, r) => a + (RUNG_COIN[kind][r] || 0), 0);
  const rungNext = (best) => RUNGS.find(r => r > best) || 0;
  const PSG_SPEEDS = RUNGS;
  // D1 background noise and mixed voices (person prefs, so every device keeps the same room): 'nz' = '' | 'cafe' | 'street' | 'metro',
  // 'nzl' = 1 light | 2 busy | 3 loud, 'vmix' = true plays each listening lab clip in one of four voices.
  const NZ_SCENES = [['', 'Quiet'], ['cafe', 'Café'], ['street', 'Street'], ['metro', 'Metro']];
  const NZ_LEVELS = [[1, 'Light'], [2, 'Busy'], [3, 'Loud']];
  const NZ_KEYS = { clip:1, psg:1, psgl:1 };   // what plays with the room under it: listening lab clips (Dictation, Meaning) and listening passages
  const nzScene = () => { const v = String(prefGet('nz', '') || ''); return NZ_SCENES.some(x => x[0] === v) ? v : ''; };
  const nzLevel = () => { const v = Number(prefGet('nzl', 1)); return v >= 1 && v <= 3 ? v : 1; };
  const VOICE_TAGS = ['', 'm', 'v2', 'v3'];   // '' the usual woman; m the man; v2, v3 two more women (tools/make-audio.py)
  const psgSpeed = () => { const v = Number(prefGet('psgSpeed', 1)); return PSG_SPEEDS.indexOf(v) >= 0 ? v : 1; };
  const psgRung = (res) => (res ? Math.max(res.r || 0, res.f ? 1.25 : 0) : 0);   // f: the old fast-ear flag (all right at 1.25×)
  const clipRung = (zh) => Number(prefGet('cr.' + zh, 0)) || 0;

  // ---- Games (Learn > Games): short rounds that mix up things that are easy to confuse. Data: data/games.js (tools/build-games.py) ----
  // Tell them apart: a set (了 / 过 / 着 ...) opens once the grammar lessons it mixes are passed, on any level (or that level's exam is passed).
  // A card waits until the words of this view's level in it have been started; a set needs TA_MIN ready cards. A round is up to TA_ROUND cards,
  // the ones missed last time first. Saved with the person: 'ta.' + set id = { b: best right, t: cards in that round, n: rounds, m: missed cards, d: day }.
  const GAMES = window.SHANLU_GAMES || { tellapart:{}, mw:{ mws:[], cards:[] } };
  const TA_ROUND = 8, TA_MIN = 5, TA_MIX_MIN = 3;
  const TA_SETS = []; Object.keys(GAMES.tellapart || {}).forEach(n => (GAMES.tellapart[n] || []).forEach(s => TA_SETS.push(s)));
  const TA_BY = {}; TA_SETS.forEach(s => { TA_BY[s.id] = s; });
  const taRes = (id) => prefGet('ta.' + id, null);
  // Measure words: phrases with the measure word as the gap (content/measure-words.json); a level's round opens with MW_MIN pairs whose words
  // are started. Saved with the person: 'mwg.' + level = { b, t, n, d }, and 'mwk' = { phrase: right answers in a row } (the lowest come first).
  const MW = GAMES.mw || { mws:[], cards:[] };
  const MW_BY = {}; MW.mws.forEach(m => { MW_BY[m.zh] = m; });
  const MW_ROUND = 10, MW_MIN = 5;
  const mwRes = (lv) => prefGet('mwg.' + lv, null);
  const mwK = () => prefGet('mwk', {}) || {};   // each phrase: right answers in a row (0 after a miss), shared by every level's round
  // Quick-fire numbers (numbers.js): six steps in order (numbers, bigger numbers, prices, times, dates, phone numbers); the next opens with
  // QF_PASS of QF_ROUND right. 1 coin a card, 2 when heard only at 1.25× or faster. Saved with the person: 'qf.' + step = { b, t, n, d, f }.
  const NUMS = window.ShanluNumbers || null;
  const QF_ROUND = 10, QF_PASS = 8, QF_SPEEDS = [1, 1.25, 1.5];
  // Games misses nudge the words in word Review (Alvin, 7 Dec 2026: "nudge the word" rather than a game card in Review). After a round, every word
  // behind a missed card that is already in memory is due now: the answer and the option picked (Tell them apart), the measure word and the thing
  // counted (Measure words), the word said fast (Fast speech, on its hearing skill when that is started). Only the due time moves (d.nu, read by
  // dueIn); the memory strength stays, and the next Review answer grades it as usual. Words not in this view's list, or not started, are left alone.
  const gmNudge = (ws, g) => {
    if (!g || g.kind === 'qf' || !ws) return { ws, words:[] };
    const want = [];
    g.ans.filter(a => !a.ok).forEach(a => [a.a, a.p].concat(a.w || []).forEach(z => { if (z && BANK[z] && want.indexOf(z) < 0) want.push(z); }));
    let out = ws; const words = []; const now = Date.now();
    want.forEach(z => {
      const w = out[z]; if (!w) return;
      const dim = g.kind === 'fs' && w.hear && w.hear.s > 0 ? 'hear' : 'see';
      const d = w[dim]; if (!d || !(d.s > 0)) return;
      words.push(z);
      if (dueIn(d) <= 0 || (d.nu && d.nu > (d.t || 0))) return;   // due already, or nudged already
      if (out === ws) out = Object.assign({}, ws);
      out[z] = Object.assign({}, w, { [dim]:Object.assign({}, d, { nu:now }) });
    });
    return { ws:out, words };
  };
  // Coins for games, set to earn about what Review and grammar practice earn a minute (about 30 to 40) when played properly:
  // a right card pays GM_COIN (Quick-fire: more when heard faster), a round with every card right GM_PERFECT more. The same round again on the
  // same day pays half, so one easy round is not a coin farm, and Game of the day pays GM_DAY once a day on top.
  const GM_COIN = { ta:4, mw:3, qf:3, fs:3 }, GM_PERFECT = 10, GM_DAY = 15;
  const qfCoin = (rate) => (rate >= 1.5 ? 5 : rate >= 1.25 ? 4 : GM_COIN.qf);
  const qfRes = (id) => prefGet('qf.' + id, null);
  const qfSpeed = () => { const v = Number(prefGet('qfSpeed', 1)); return QF_SPEEDS.indexOf(v) >= 0 ? v : 1; };
  // Fast speech (D1 natural reductions; content/fast-speech.json → build-games.py): hear an example sentence at speed and pick which phrase of the
  // set was in it; the game page also lists every phrase with a note on how real speech squeezes it, and Slow / Fast buttons. Every set at or below
  // the level is open. Saved with the person: 'fs.' + set id = { b, t, n, d, m } (m: the cards missed last time, which come first next time).
  const FS_SETS = GAMES.fs || [], FS_BY = {}; FS_SETS.forEach(s => { FS_BY[s.id] = s; });
  const FS_ROUND = 8, FS_SPEEDS = [1, 1.25, 1.5];
  const fsRes = (id) => prefGet('fs.' + id, null);
  const fsSpeed = () => { const v = Number(prefGet('fsSpeed', 1.25)); return FS_SPEEDS.indexOf(v) >= 0 ? v : 1.25; };
  // My words: Cards or List, remembered (person pref 'wview'); until chosen, phones start on the List (Cards fit about 6 words on a phone screen)
  const wViewDefault = () => { try { return window.matchMedia && window.matchMedia('(max-width: 600px)').matches ? 'list' : 'cards'; } catch (e) { return 'cards'; } };
  const wPage = () => (prefGet('wview', wViewDefault()) === 'list' ? 100 : 40);   // My words shows this many at a time (the compact list shows more)
  // Start listening and speaking over (Settings > Data, 2 Dec): pref lsreset holds the time; passage results (prefs psg.<id>) and scene
  // receipts (sres: true or the time it was done) from before it no longer count on the Path. Coins and achievements stay.
  const lsReset = () => prefGet('lsreset', 0) || 0;
  const psgRes = (id) => { const e = PERSON.prefs['psg.' + id]; return e && e.v && (e.at || 0) > lsReset() ? e.v : null; };
  const sDone = (sres, id) => { const v = (sres || {})[id]; return !!v && (v === true ? 1 : Number(v) || 0) > lsReset(); };
  const PATH_U = {}, STOP_BY = {};
  PATH_LVLS.forEach(n => {
    PATH_U[n] = PATH[n].units.map(u => ({ id:u.id, title:u.title, blurb:u.blurb, stops:u.stops.map(st => (st.k === 'w' ? Object.assign({}, st, { w:plainWords(st.w) }) : st)).filter(st => (st.k === 'w' ? stopWords(st).length > 0 : st.k === 's' ? SCEN_AT[st.s] !== undefined : st.k === 'l' ? !!PSG_BY[st.l] : LESSON_AT[st.g] !== undefined)) })).filter(u => u.stops.length);
    PATH_U[n].forEach((u, ui) => u.stops.forEach((st, si) => { STOP_BY[st.id] = { st, u, ui, si, lv:n }; }));
  });
  const pathNext = (S, lv) => {   // the first stop that is not done
    const us = PATH_U[lv] || [];
    for (let ui = 0; ui < us.length; ui++) for (let si = 0; si < us[ui].stops.length; si++) { if (stopState(S, us[ui].stops[si]) !== 'done') return { st:us[ui].stops[si], u:us[ui], ui, si, lv }; }
    return null;
  };
  const pathNextWord = (S, lv) => {   // the first word stop that is not done (the Today list uses it for its new-words task; grammar has its own task there)
    const us = PATH_U[lv] || [];
    for (let ui = 0; ui < us.length; ui++) for (let si = 0; si < us[ui].stops.length; si++) { const st = us[ui].stops[si]; if (st.k === 'w' && stopState(S, st) !== 'done') return { st, u:us[ui], ui, si, lv }; }
    return null;
  };
  const pathFirstOpen = (S) => { for (let i = 0; i < PATH_LVLS.length; i++) { if (pathNext(S, PATH_LVLS[i])) return PATH_LVLS[i]; } return PATH_LVLS.length ? PATH_LVLS[PATH_LVLS.length - 1] : 0; };

  // how many path stops are done, over every level in this view: the difference since the start of the day is "steps done today"
  const pathDoneCount = (S) => { let n = 0; PATH_LVLS.forEach(lv => (PATH_U[lv] || []).forEach(u => u.stops.forEach(st => { if (stopState(S, st) === 'done') n++; }))); return n; };

  const blankDim = () => ({ s:0 });
  const blankWord = () => ({ see:blankDim(), hear:blankDim(), prod:blankDim() });
  const blankWs = () => { const out = {}; Object.keys(BANK).forEach(zh => { out[zh] = blankWord(); }); return out; };
  // Saved progress keeps only started words and skills (see sync.js compactWs). The page works with every word and skill present, so fill in what is missing.
  const fillWs = (ws) => {
    if (!ws) return ws;
    Object.keys(BANK).forEach(zh => { if (!ws[zh]) ws[zh] = {}; });
    Object.keys(ws).forEach(zh => { DIMS.forEach(k => { if (!ws[zh][k]) ws[zh][k] = blankDim(); }); });
    return ws;
  };

  // B3: while a screen is being drawn, each word's info is worked out once per offset (it was worked out up to six times per word per draw)
  let WINFO = null;
  const winfo = (w, off) => {
    if (WINFO && w) { let c = WINFO.get(w); if (!c) WINFO.set(w, c = {}); const k = off || 0; return c[k] || (c[k] = winfo0(w, off)); }   // shared: callers copy it (Object.assign({}, …)), never change it
    return winfo0(w, off);
  };
  const winfo0 = (w, off) => {
    const started = DIMS.filter(k => w[k].s > 0);
    const m = wMastery(w);
    const lv = levelOf(m);
    const recall = started.length ? Math.round(100 * started.reduce((a, k) => a + retr(w[k], off), 0) / started.length) : 0;
    // A word is due when any of its skills is due: recognising it (see), saying it (prod) or hearing it (hear); Review practises all three.
    // (Saying a word only joins a review once you recognise it twice, the same rule buildQueue uses, so a word whose only due skill is one that cannot be asked yet is not "due":
    // it was counted as due, "Review N words" showed, and tapping it started nothing because the queue was empty.)
    const askable = started.filter(k => k !== 'prod' || w.see.s >= 2);
    const dueN = started.length ? (askable.length ? Math.min.apply(null, askable.map(k => dueIn(w[k], off))) : Math.max(1, Math.min.apply(null, started.map(k => dueIn(w[k], off))))) : 9999;
    let due = 'Not started';
    if (started.length) due = dueN <= 0 ? 'Due now' : (dueN < 1.5 ? 'Due tomorrow' : (dueN < 60 ? 'Due in ' + Math.round(dueN) + ' days' : 'Due in ' + Math.round(dueN / 30) + ' months'));
    return {
      m, lv, started:started.length > 0, mLabel:LEVEL_LABEL[lv], mPct:m + '%', mW:m + '%', mCls:'lv-' + lv,
      recallN:started.length ? recall : 999, dueN,
      recallText:started.length ? 'Recall chance ' + recall + '%' : 'Not learned yet', due, dueCls:started.length && dueN <= 0 ? 'due' : '',
      chipCls:lv === 'new' ? '' : (lv === 'learning' ? 'learning' : 'familiar'),
      dSee:Math.round(mast(w.see)) + '%', dHear:Math.round(mast(w.hear)) + '%', dProd:Math.round(mast(w.prod)) + '%'
    };
  };

  // Review queue. Each item is one card: 'zh' recognise it, 'zh#p' produce it (type it with tones), 'zh#h' hear it, 'zh#l' a new word in its
  // learning phase. Every skill has its own timer, so a word can be due as one card and not as another. New words come first; then everything due,
  // weakest first but jumbled (a random nudge) so words learned together do not come back in list order. Saying cards and hearing cards are each capped at
  // a third of the recognition cards (at least 10), so adding two directions does not double the pile in one day; the rest stay due for next time. (The floor was 2: once the recognition cards were done, only 2 typing cards came at a time.)
  const LRN_MAX = 40;       // new words waiting in their learning phase at once (40: four of the biggest Path stops, 8 words each, plus a few left from yesterday, so a full day of Path steps never sends you to Review in between)
  const LEARN_STEPS = 2;    // successful recalls (after meeting the word) before it gets a real interval
  const itemOf = (it) => { const m = /^(.*?)(?:#([lph]))?$/.exec(String(it)); return { zh:m[1], t:m[2] || 's' }; };
  // a "new word" card (word#l) for a word that has already graduated (it is in memory and no longer in the learning list) is out of date: it would show the word as new again and reset its progress
  const staleNew = (z, ws, lrn) => { const m = itemOf(z); return m.t === 'l' && !(lrn && lrn[m.zh]) && !!(ws && ws[m.zh] && ws[m.zh].see && ws[m.zh].see.s > 0); };
  // the words really waiting in their learning phase: a word that is already learned (it has an interval, e.g. marked as known elsewhere) or is not in this view's list
  // can never be served as a new card, so it must not count (it made "Learn N new words" appear after a finished session and used up the 12-word limit)
  const lrnLive = (ws, lrn) => Object.keys(lrn || {}).filter(z => BANK[z] && ws && ws[z] && !(ws[z].see && ws[z].see.s > 0));
  // Next-day first review (10 Dec, Alvin asked): a word answered right on its Path stop already had its same-day recall there, so it waits for tomorrow
  // (lrn[zh].nb = the start of the next study day) and then needs one right answer (st = LEARN_STEPS - 1) before it gets real intervals. Same-day repeats
  // help today's memory but add little long-term; the best first gap for weeks of memory is about a day. Words missed on the stop still come today.
  const lrnWaits = (e) => !!(e && e.nb && e.nb > Date.now());
  const lrnReady = (ws, lrn) => lrnLive(ws, lrn).filter(z => !lrnWaits(lrn[z]));   // in Review today (lrnLive also counts the ones waiting for tomorrow, for the LRN_MAX room)
  const waitNew = (z, lrn) => { const m = itemOf(z); return m.t === 'l' && lrnWaits((lrn || {})[m.zh]); };
  const lrnPrune = (ws, lrn) => { const o = {}; Object.keys(lrn || {}).forEach(z => { if (!(ws && ws[z] && ws[z].see && ws[z].see.s > 0)) o[z] = lrn[z]; }); return o; };
  // First by-ear checks (25 Dec): a word's hear side was only started by some Path steps, and Review reviews started sides only, so hundreds of
  // known words (说, 就, 人 …) were never checked by ear (Alvin: 43% of spoken Chinese by ear against 62% by reading). Each day up to HEAR_NEW
  // of them per level (recognised at least twice, hear side never started, not in their learning phase), the most heard in everyday speech
  // first (data/coverage.js once loaded, else list order; not a word met or reviewed by reading today), ride along in the day's Review (rollDay) and in Practice anyway as listening cards;
  // not in "Review N more" (reviewMore), whose button names how many are due. They do not count as due.
  // Today's are counted in the log: a hear answer with no recall chance (p null) is a first check by ear.
  const HEAR_NEW = 8;
  const hearFirsts = (ws, lrn, rlog) => {
    const d0 = dayStartMs();
    const room = HEAR_NEW - (rlog || []).filter(e => Array.isArray(e) && e[0] >= d0 && e[2] === 'h' && e.length > 5 && e[5] === null).length;
    if (room <= 0) return [];
    const C = window.SHANLU_COVERAGE && window.SHANLU_COVERAGE.w;
    const pick = BANK_KEYS.filter(zh => ws[zh] && ws[zh].see && ws[zh].see.s >= 2 && !ws[zh].see.pk && !((ws[zh].see.t || 0) >= d0) && !(ws[zh].hear && ws[zh].hear.s > 0) && !(lrn && lrn[zh]));   // pk: only "probably known" (level check), not confirmed by reading yet; read today: by ear from tomorrow
    if (C) pick.sort((a, b) => (C[b] || 0) - (C[a] || 0));
    return pick.slice(0, room).map(zh => zh + '#h');
  };
  const withFirstHear = (q, fh) => { const out = q.slice(); fh.forEach((it, i) => out.splice(Math.min(out.length, 2 + i * 3), 0, it)); return out; };   // after the 2nd card, then every 3rd
  const loadCoverage = () => { if (!window.SHANLU_COVERAGE && window.ShanluData && window.ShanluData.load) window.ShanluData.load(['data/coverage.js'], () => {}); };   // for the order next time
  const buildQueue = (ws, anyway, lrn) => {
    const fresh = Object.keys(lrn || {}).filter(zh => BANK[zh] && ws[zh] && !(ws[zh].see && ws[zh].see.s > 0) && !lrnWaits(lrn[zh])).map(zh => zh + '#l');
    const see = [], prod = [], hear = [];
    Object.keys(ws).forEach(zh => {
      const w = ws[zh];
      if (!w || !BANK[zh]) return;     // a word from a locked level (not in this view's word bank) never joins the queue
      [['see', ''], ['prod', '#p'], ['hear', '#h']].forEach(x => {
        const d = w[x[0]];
        if (!(d.s > 0)) return;
        if (anyway ? x[0] !== 'see' : dueIn(d, 0) > 0) return;
        if (x[0] === 'prod' && !(w.see.s >= 2)) return;     // say it only once you recognise it
        (x[0] === 'see' ? see : x[0] === 'prod' ? prod : hear).push({ it:zh + x[1], key:retr(d) * 100 + Math.random() * 30 });
      });
    });
    const byKey = (a, b) => a.key - b.key;
    see.sort(byKey); prod.sort(byKey); hear.sort(byKey);
    const cap = Math.max(10, Math.ceil(see.length / 3));
    return fresh.concat(see.concat(prod.slice(0, cap), hear.slice(0, cap)).sort(byKey).map(r => r.it));
  };

  // GR1: one anchor sentence per grammar point rides along in the daily word Review, at most ANC_DAY a day. A queue item '@<point>' is an anchor card;
  // its memory is the person pref gan = { point: { d: due (ms), i: interval (days), n: times seen, l: misses, t: last answer } } (merged entry by entry in sync.js).
  // A point joins once its lesson has a score (gres, any level); due ones come first, then new ones in the order of the course.
  const ANC_DAY = 5;
  const isAnc = (it) => String(it).charAt(0) === '@';
  const ancPt = (it) => { const p = gptReg()[String(it).slice(1)]; return p && p.anc ? p : null; };
  const ancQueue = (gres) => {
    const gan = prefGet('gan', {}) || {}; const now = Date.now(), d0 = dayStartMs();
    const room = Math.max(0, ANC_DAY - Object.keys(gan).filter(k => ((gan[k] || {}).t || 0) >= d0).length);
    if (!room) return [];
    const top = Math.max.apply(null, LVLS); const reg = gptReg(); const due = [], fresh = [];
    Object.keys(reg).forEach(pid => {
      const p = reg[pid]; if (!p.anc || !(p.anc.tiles || []).length || p.level > top || !(gres[p.lesson] > 0)) return;
      const e = gan[pid]; if (!e) fresh.push(pid); else if ((e.d || 0) <= now && (e.t || 0) < d0) due.push([e.d || 0, pid]);
    });
    due.sort((a, b) => a[0] - b[0]);
    return due.map(x => x[1]).concat(fresh).slice(0, room).map(pid => '@' + pid);
  };
  const withAnc = (rq, anc) => { const q = rq.slice(); anc.forEach((a, i) => q.splice(Math.min(q.length, 3 + i * 4), 0, a)); return q; };   // spread out: after the 3rd card, then every 4th
  // S4 (4 Dec): Say the sentence. A queue item '%<word>' gives the English of one of a Strong (or Mastered) word's recorded example sentences;
  // you say the whole sentence in Chinese and it is checked (speakcheck.js, the same checker as Play a Part), then the recording plays.
  // At most SSAY_DAY a day, and only where something can listen (Qwen through the shared AI or an own key, or the browser's recogniser).
  // Its memory is the person pref ssay = { word: { d: due (ms), i: interval (days), n: times, l: misses, t: last answer } }; each time a
  // different example of the word comes up (n mod the number of examples). The word's own memory (see / hear / prod) is not changed.
  const SSAY_DAY = 5;
  const isSsay = (it) => String(it).charAt(0) === '%';
  const ssayWord = (it) => String(it).slice(1);
  const isXtra = (it) => isAnc(it) || isSsay(it);   // a Review card that is not a word's own card
  // H4 (10 Dec): is a word said right? A recogniser often writes a word as a homophone (是 heard as 事), so for one word the check goes by sound:
  // the toneless pinyin of what was heard against the word's own. Readings of a character come from the one-character words of every loaded
  // level; a longer word's pinyin is cut into syllables with those readings. Right: the word, or its sounds in a row; close: half of them.
  let PW_READ = null, PW_SYL = null;
  const pwNorm = (py) => String(py || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ü|u:/g, 'v').toLowerCase().replace(/[^a-z]/g, '');
  const pwInit = () => {
    if (PW_READ) return;
    PW_READ = {}; PW_SYL = new Set();
    for (let n = 1; n <= 9; n++) (window['HSK' + n + '_WORDS'] || []).forEach(w => {
      const z = bareZh(w.zh); if (z.length !== 1 || !w.py) return;
      const y = pwNorm(w.py); if (!y) return;
      (PW_READ[z] = PW_READ[z] || new Set()).add(y); PW_SYL.add(y);
    });
  };
  const pwSplit = (y) => {   // toneless pinyin -> syllables (the longest known syllable first, backing off when the rest will not split)
    const go = (i) => { if (i === y.length) return []; for (let L = Math.min(6, y.length - i); L >= 1; L--) { const t = y.slice(i, i + L); if (PW_SYL.has(t)) { const r = go(i + L); if (r) return [t].concat(r); } } return null; };
    return go(0);
  };
  const pwJudge = (heard, zh, py) => {
    pwInit();
    const H = (String(heard || '').match(/[\u4e00-\u9fff]/g) || []), W = bareZh(zh).split('');
    const miss = { v:'miss', segs:[{ t:bareZh(zh), miss:true }], i:0, heard:H.join('') };
    if (!H.length) return miss;
    if (H.join('').indexOf(W.join('')) >= 0) return { v:'right', segs:[{ t:bareZh(zh), miss:false }], i:0, heard:H.join('') };
    const syl = pwSplit(pwNorm(py)) || [];
    const n = W.length; let best = 0;
    for (let j = 0; j + n <= H.length || (j === 0 && H.length < n); j++) {
      let sc = 0;
      for (let i = 0; i < n; i++) { const h = H[j + i]; if (!h) continue; if (h === W[i] || (syl.length === n && PW_READ[h] && PW_READ[h].has(syl[i]))) sc++; }
      best = Math.max(best, sc); if (j + n >= H.length) break;
    }
    const v = best === n ? 'right' : n > 1 && best * 2 >= n ? 'close' : 'miss';
    return { v, segs:[{ t:bareZh(zh), miss:v !== 'right' }], i:0, heard:H.join(''), sound:v === 'right' };
  };
  const ssayCan = () => window.SHANLU_SPK_FAKE != null || aliUsable() || !!(window.webkitSpeechRecognition || window.SpeechRecognition);
  const ssayEx = (zh) => { const L = EXS[zh] || []; if (!L.length) return null; const e = ((prefGet('ssay', {}) || {})[zh]) || {}; return L[(e.n || 0) % L.length]; };
  const xtraOk = (it) => (isAnc(it) ? !!ancPt(it) : !!(BANK[ssayWord(it)] && ssayEx(ssayWord(it))));
  const ssayQueue = (ws) => {
    if (!ssayCan()) return [];
    const mem = prefGet('ssay', {}) || {}; const now = Date.now(), d0 = dayStartMs();
    const room = Math.max(0, SSAY_DAY - Object.keys(mem).filter(k => ((mem[k] || {}).t || 0) >= d0).length);
    if (!room) return [];
    const due = [], fresh = []; const day = Math.floor(now / 864e5);
    Object.keys(BANK).forEach(zh => {
      const w = ws && ws[zh]; if (!w || !w.see || !(EXS[zh] || []).length) return;
      const lv = levelOf(wMastery(w)); if (lv !== 'strong' && lv !== 'mastered') return;
      const e = mem[zh]; if (!e) fresh.push([strHash(zh + day), zh]); else if ((e.d || 0) <= now && (e.t || 0) < d0) due.push([e.d || 0, zh]);
    });
    due.sort((a, b) => a[0] - b[0]); fresh.sort((a, b) => a[0] - b[0]);
    return due.concat(fresh).slice(0, room).map(x => '%' + x[1]);
  };

  // "Words in memory": every started word counts by its chance of being recalled right now, so the number rises when you learn and review
  // and falls when reviews slide. (XP points are still counted inside, only to keep the streak, but they are no longer shown.)
  const memOf = (ws) => { let sum = 0, n = 0; Object.keys(ws).forEach(z => { const i = winfo(ws[z], 0); if (i.started && !(ws[z].see && ws[z].see.pk)) { sum += i.recallN / 100; n++; } }); return { words:Math.round(sum), n, avg:n ? Math.round(100 * sum / n) : 0 }; };

  // ---------- friends board (optional; stays hidden until config.js has the server address) ----------
  const FR = window.ShanluFriends ? window.ShanluFriends.make() : null;
  const FR_PUSH_KEY = 'shanlu-friends-push';
  // a random name for this browser, so minutes studied on two devices can be added up instead of one replacing the other
  const DEVICE = (() => { try { let d = localStorage.getItem('shanlu-device'); if (!d) { d = Math.random().toString(36).slice(2, 10); localStorage.setItem('shanlu-device', d); } return d; } catch (e) { return 'x'; } })();
  // The totals shared with friends, read from every saved progress (each level and All levels), so the numbers do not depend on which view you were in.
  const collectFriendStats = () => {
    const keys = Object.keys(LVL.PROGRESS_KEYS || {}).map(n => ({ n:Number(n), key:LVL.PROGRESS_KEYS[n] })).concat([{ n:0, key:'shanlu-progress-v1-all' }]);
    const stores = keys.map(k => { let st = null; try { st = JSON.parse(localStorage.getItem(k.key)); } catch (e) {} return st && typeof st === 'object' ? Object.assign({ __n:k.n, __key:k.key }, st) : null; }).filter(Boolean);
    const dayMin = (d) => stores.reduce((a, st) => a + (window.ShanluSync.dayMinutes(st, d) || (st.day === d ? (st.dayMin || 0) : 0)), 0);
    const last7 = [6, 5, 4, 3, 2, 1, 0].map(n => Math.max(0, Math.min(1440, Math.round(dayMin(daysAgo(n))))));
    const active = {};
    stores.forEach(st => Object.keys(st.activity || {}).forEach(d => { active[d] = true; }));
    last7.forEach((m, i) => { if (m > 0) active[daysAgo(6 - i)] = true; });
    const today = ymd(new Date());
    let lastActive = '';
    for (let n = 0; n < 100 && !lastActive; n++) if (active[daysAgo(n)]) lastActive = daysAgo(n);
    let streak = 0;
    if (lastActive === today || lastActive === daysAgo(1)) for (let n = lastActive === today ? 0 : 1; active[daysAgo(n)]; n++) streak++;
    stores.forEach(st => { if ((st.lastActive === today || st.lastActive === daysAgo(1)) && (st.streak || 0) > streak) streak = st.streak; });
    // H1: a gap your streak shields cover. The board (friends.js effectiveStreak) and the Worker (which keeps only the fields it knows) only
    // know "studied today or yesterday", so a covered gap is reported as yesterday, with the streak as it stands.
    let shownLast = lastActive;
    if (!streak && lastActive && streakCovered(lastActive, today)) { stores.forEach(st => { if (st.lastActive === lastActive && (st.streak || 0) > streak) streak = st.streak; }); if (streak) shownLast = daysAgo(1); }
    let mem = 0;
    stores.filter(st => st.__n > 0 && st.ws).forEach(st => { try { mem += memOf(fillWs(st.ws)).words; } catch (e) {} });   // a saved copy keeps only started skills: fill the rest in first
    const levels = LVL.unlockedLevels ? LVL.unlockedLevels() : [LV];
    const out = { asOf:today, last7, streak:Math.min(streak, 9999), lastActive:shownLast, mem, levels, passed:levels.filter(n => LVL.levelPassed(n)) };
    try { const jy = jyShare(); if (jy) out.jy = jy; } catch (e) {}
    try { const av = String(prefGet('av', '') || ''); if (av && SOUV_BY[av]) out.av = av; } catch (e) {}   // your picture: friends see the same souvenir (an id, nothing else)
    return out;
  };
  // What friends can see of the Journey: how many stops, which regions are stamped (and when), the region you are in, stops per region, and the stop you reached last (an id, so
  // they can see which city you are in). Nothing about where you really are: this is the game's map, not your location.
  const jyShare = () => {
    const st = jyRead(); if (!st || !JWORLD || !st.seen.length) return null;
    const per = {}; st.seen.forEach(id => { const s = JWORLD.byStop[id]; if (s) per[s.rid] = (per[s.rid] || 0) + 1; });
    const done = {}; Object.keys(st.done || {}).forEach(id => { if (JWORLD.byRegion[id]) done[id] = st.done[id]; });
    return { n:st.seen.length, here:st.reg && st.started ? st.reg : '', at:st.seen[st.seen.length - 1] || '', done, per };
  };

  // every saved progress (each level and All levels), as stored; used by the achievements for things that span levels
  // H1 (6 Dec): streak shields. Every SHIELD_EVERY days in a row earns one, SHIELD_MAX held at most. When you come back after missed days
  // and you hold enough shields for all of them, they are used up and the streak carries on (+1 for today); with too few, nothing is used and
  // the streak starts again. Person pref shield = { n: held, used: [the days a shield covered], e: the streak length the last one was earned at }.
  const SHIELD_EVERY = 7, SHIELD_MAX = 2;
  const shieldGet = () => { const v = prefGet('shield', null) || {}; return { n:Math.max(0, Math.min(SHIELD_MAX, v.n || 0)), used:Array.isArray(v.used) ? v.used.slice(-30) : [], e:v.e || 0 }; };
  const missedSince = (last, today) => (last ? Math.max(0, Math.round((Date.parse(today) - Date.parse(last)) / 864e5) - 1) : Infinity);   // days with no study between them
  const streakCovered = (last, today) => missedSince(last, today) <= shieldGet().n;   // a gap the shields you hold would cover
  const readAllStores = () => {
    const keys = Object.keys(LVL.PROGRESS_KEYS || {}).map(n => ({ n:Number(n), key:LVL.PROGRESS_KEYS[n] })).concat([{ n:0, key:'shanlu-progress-v1-all' }]);
    return keys.map(k => { let st = null; try { st = JSON.parse(localStorage.getItem(k.key)); } catch (e) {} return st && typeof st === 'object' ? Object.assign({ __n:k.n, __key:k.key }, st) : null; }).filter(Boolean);
  };

  // ---- the Journey: journey.js has the rules, data/journey.js the stops, data/journey-map.js the outlines ----
  const JY = window.ShanluJourney || null;
  const JWORLD = JY && window.JOURNEY ? JY.build(window.JOURNEY) : null;
  if (JWORLD && window.SHANLU_JY_FIRST) JWORLD.prefer = window.SHANLU_JY_FIRST;   // set by tests so the first region is known
  const JMAP = window.JOURNEY_MAP || null;
  // Journey photos are stored as 500 px copies, which look soft on a phone: big pictures ask for Wikimedia's next standard size, 960 px (28 Dec).
  // A file with no copy that large answers with an error; the listener near the end of this file then puts the 500 px one back.
  const jyBad = {};
  const jyBig = (u) => u && !jyBad[u] ? u.replace('/500px-', '/960px-') : u || '';
  let JMEDIA = window.JOURNEY_MEDIA || {};   // the photo of each stop (data/journey-media.js, loaded after the first draw)
  const JART = window.JYART || null;
  // an ink drawing for a stop, a city or a must-see, drawn in the region's colour (lighter ink in the dark theme)
  const jyInk = (hue, dark, gold) => gold ? (dark ? 'hsl(40 85% 64%)' : 'hsl(34 78% 34%)') : (dark ? 'hsl(' + hue + ' 60% 76%)' : 'hsl(' + hue + ' 58% 34%)');
  const jyArt = (key, hue, dark, gold) => (JART ? JART.url(key[0], key[1], hue, jyInk(hue, dark, gold)) : '');
  // swiping the passport turns its pages
  { let sx = 0, sy = 0, on = false;
    document.addEventListener('touchstart', (e) => { const b = e.target.closest && e.target.closest('.pp-book'); on = !!b; if (b && e.touches[0]) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } }, { passive:true });
    document.addEventListener('touchend', (e) => { if (!on) return; on = false; const t = e.changedTouches && e.changedTouches[0]; if (!t) return; const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 40 && Math.abs(dy) < 60) { const btn = document.querySelector('.pp-arrow[aria-label="' + (dx < 0 ? 'Next' : 'Previous') + ' page"]'); if (btn && !btn.disabled) btn.click(); } }, { passive:true }); }
  const jyStopArt = (s, hue, dark) => (JART && s ? jyArt(JART.stopKey(s, JWORLD && JWORLD.byCity[s.cid]), hue, dark, !!s.sp) : '');
  // Souvenirs: each one hides in a single stop and is found when that stop is unlocked. What you have is worked out from the stops you have
  // seen, so nothing extra is saved and it follows you across devices (the journey itself is already kept with the person).
  const SOUV = window.SOUVENIRS || [];
  const FZ_KEY = 'shanlu-feast-seen'; const fzRead = () => { try { return JSON.parse(localStorage.getItem(FZ_KEY) || '{}') || {}; } catch (e) { return {}; } };
  const SV_BY_STOP = {}; SOUV.forEach(s => { SV_BY_STOP[s.stop] = s; });
  // Shanlu Air frequent-flyer status, from the number of regions stamped (Alvin's thresholds: 0, 3, 8, 15). It colours the boarding passes and sits on the passport cover.
  const FF_TIERS = [{ id:'bronze', at:0, en:'Bronze', zh:'铜卡', py:'tóngkǎ' }, { id:'silver', at:3, en:'Silver', zh:'银卡', py:'yínkǎ' }, { id:'gold', at:8, en:'Gold', zh:'金卡', py:'jīnkǎ' }, { id:'platinum', at:15, en:'Platinum', zh:'白金卡', py:'báijīnkǎ' }];
  // What a stop just reached adds, and where each thing goes: a dish to the feast table, any other stop to the postcard wall, a stamp to the passport (a region, a city, a must-see), a souvenir to the shelf.
  // Each find is new (a ribbon on it and a dot on its tab) until that tab has been looked at. The list is a person setting ('jyNew'), so every device agrees.
  const JY_NEW_TABS = ['food', 'stops', 'pass', 'shelf'];
  // souvenir sets (J12): finishing one pays SV_SET_COINS once (the person setting 'svset.<id>' is the receipt) and puts its seal on the shelf
  const SV_SET_COINS = 100;
  const SV_SETS = [
    { id:'tea', zh:'茶', en:'Tea master', ids:['gaiwan', 'zisha-teapot', 'alishan-tea-tin', 'puer-cake', 'gongfu-tea'] },
    { id:'kiln', zh:'瓷', en:'From the kilns', ids:['celadon-cup', 'guangcai-plate', 'blue-white-vase', 'tang-sancai'] },
    { id:'desk', zh:'文', en:'The scholar\'s desk', ids:['huzhou-brush', 'hui-ink', 'duan-inkstone', 'shoushan-seal', 'yuelu-scroll'] },
    { id:'stage', zh:'戏', en:'Behind the stage', ids:['face-mask-sichuan', 'peking-opera-face', 'glove-puppet', 'shadow-puppet'] },
    { id:'music', zh:'乐', en:'Music of the regions', ids:['rawap', 'lusheng', 'bianzhong', 'morin-khuur'] },
    { id:'dig', zh:'古', en:'Ancient finds', ids:['sanxingdui-mask', 'terracotta-warrior', 'oracle-bone', 'bamboo-slips', 'flying-apsara'] },
    { id:'thread', zh:'绣', en:'Silk and thread', ids:['suzhou-embroidery', 'yunjin', 'qipao', 'tie-dye-cloth', 'atlas-scarf', 'li-brocade', 'nyonya-slippers', 'doppa'] },
    { id:'toys', zh:'玩', en:'Folk toys', ids:['panda-plush', 'rabbit-lord', 'clay-zhang', 'ah-fu', 'paper-cut', 'yangliuqing', 'kite', 'matryoshka'] },
    { id:'pantry', zh:'食', en:'The travel pantry', ids:['hotpot-base', 'pineapple-cake-box', 'almond-cookie-tin', 'luosifen-pack', 'chili-string', 'vinegar-bottle', 'goji-pouch', 'ginseng', 'salt-crystal'] },
    { id:'craft', zh:'艺', en:'Master crafts', ids:['cloisonne', 'lacquer-box', 'xiuyan-jade', 'luminous-cup', 'coconut-carving', 'iron-painting', 'oilpaper-umbrella'] },
    { id:'models', zh:'景', en:'Little landmarks', ids:['wild-goose-pagoda', 'tulou', 'st-pauls-facade', 'tram', 'yurt'] },
    { id:'wishes', zh:'福', en:'Wishes and blessings', ids:['prayer-wheel', 'khata', 'tibetan-bowl', 'dongba-sign', 'sky-lantern', 'zhuang-ball'] }
  ].map(t => Object.assign(t, { ids:t.ids.filter(id => SOUV.some(x => x.id === id)) })).filter(t => t.ids.length >= 3);
  const SV_SET_OF = {}; SV_SETS.forEach(t => t.ids.forEach(id => { SV_SET_OF[id] = t; }));
  const svSetGot = (t, have) => t.ids.filter(id => { const x = SOUV.find(y => y.id === id); return x && have[x.stop]; }).length;
  const jyFinds = (stop, ev) => {
    const out = [];
    out.push(stop.k === 'D' ? { tab:'food', key:stop.id, icon:'🍜', text:'Put it on the table' } : { tab:'stops', key:stop.id, icon:'🖼️', text:'Pin it to the wall' });
    const pass = [];
    if (ev && ev.indexOf('stamp') >= 0) pass.push('reg:' + stop.rid);
    if (ev && ev.indexOf('citydone') >= 0) pass.push('city:' + stop.cid);
    if (stop.sp) pass.push('star:' + stop.id);
    pass.forEach((k, i) => out.push({ tab:'pass', key:k, icon:'📕', text:'Stamp the passport', more:i > 0 }));   // one button: the biggest stamp; the others are still marked new
    const sv = SV_BY_STOP[stop.id]; if (sv) out.push({ tab:'shelf', key:sv.id, icon:'🎁', text:'Put it on the shelf' });
    return out;
  };
  const jyNewRead = () => { const n = prefGet('jyNew', null); const o = {}; JY_NEW_TABS.forEach(t => { o[t] = n && Array.isArray(n[t]) ? n[t] : []; }); return o; };
  const ffTier = (n) => { let i = 0; FF_TIERS.forEach((x, k) => { if (n >= x.at) i = k; }); const t = FF_TIERS[i], nx = FF_TIERS[i + 1] || null; return { t, nx, toGo:nx ? nx.at - n : 0, cls:'tier-' + t.id }; };
  const svImg = (s) => s.u || (s.u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s.svg));
  const SOUV_BY = {}; SOUV.forEach(sv => { SOUV_BY[sv.id] = sv; });
  const avUrlOf = (id) => { const sv = id && SOUV_BY[String(id)]; return sv ? svImg(sv) : ''; };   // a picture by souvenir id (yours or a friend's); '' when there is none or the id is unknown
  // ---- onboarding: the first-visit flow (intro pop-up on the Journey, the first free flight, six guide cards, where to start, name and friends), then the Start here path (pref 'onb': p flow step 'intro' | 'fly' | 'level' | 'me' | 'done', l what they chose ('new' | 'some'), w flow finished, s start path 'go' | 'done' | 'skip', d day finished, g reference page opened, px sounds card dismissed) ----
  const ONB_OFF = () => { try { return !!(navigator.webdriver && !window.SHANLU_ONBOARDING); } catch (e) { return false; } };   // browser tests run without it unless they ask for it
  const onbRead = () => { const v = prefGet('onb', null); return v && typeof v === 'object' ? v : {}; };
  const START_WORDS = ['你好', '谢谢', '我', '你', '是'];   // the same five for everyone: a greeting, thanks, I, you, and the verb to be
  // the Journey is saved packed (journey.js pack: 6-character stop codes and a short date string), and read back unpacked; the last unpacking is kept
  // until the saved value changes (a new travel, or sync bringing another device's journey)
  let jyMemo = { raw:null, st:null };
  const jyRead = () => {
    const raw = prefGet('jy', null); if (!raw || typeof raw !== 'object') return null;
    if (!JWORLD || !JY.unpack) return Array.isArray(raw.seen) ? raw : null;
    if (raw !== jyMemo.raw) jyMemo = { raw, st:JY.unpack(JWORLD, raw) };
    return jyMemo.st;
  };
  const jySave = (st) => prefSet('jy', JWORLD && JY.pack ? JY.pack(JWORLD, st) : st);
  // lifetime XP (the saved name for the coins ever earned): this view's live number plus what the other saved copies hold (each level, and All levels); read at most every few seconds because it parses saved data
  let jyOther = { at:0, v:0 };
  const otherXp = (force) => {
    if (force || Date.now() - jyOther.at > 4000) { let t = 0; try { readAllStores().forEach(st => { if (st.__key !== KEY) t += (Number(st.xp) || 0); }); } catch (e) {} jyOther = { at:Date.now(), v:t }; }
    return jyOther.v;
  };
  const totalXp = (S) => (S.xp || 0) + otherXp();
  // coins to spend: everything earned (lifetime XP in the saved data) minus the price of the stops already travelled to
  const coinBalance = (S, st) => Math.max(0, totalXp(S) - (st && JY ? JY.cum(st.n || 0) : 0));

  // ---- the pinyin and tones course (data/pinyin-course.js, data/pinyin-chart.js) and the typing tutorial ----
  // What the person has done follows them: one person pref per finished lesson ('pyc.<lesson id>' = when) and 'typT' = when the typing tutorial was dismissed.
  const PYC = window.SHANLU_PYCOURSE || { lessons:[] };
  const PYCHART = window.SHANLU_PYCHART || {};
  const PY_COINS = 10;   // coins for finishing a lesson the first time
  const pyDoneAt = (id) => Number(prefGet('pyc.' + id, 0)) || 0;
  const typSeen = () => (Number(prefGet('typT', 0)) || 0) > 0;
  const toMarks = (t) => (window.ShanluPinyin ? window.ShanluPinyin.toMarks(t) : String(t == null ? '' : t));
  // the five tone shapes on the five-step scale (1 low, 5 high); y = 34 - (level - 1) * 7 in a 60 x 40 box
  const TONE_PANEL = [
    { n:1, name:'Tone 1', desc:'High and level, like holding a note', path:'M6 6 L54 6', zh:'妈', py:'mā', en:'mom' },
    { n:2, name:'Tone 2', desc:'Rises from the middle to high, like “Really?”', path:'M6 20 L54 6', zh:'麻', py:'má', en:'hemp' },
    { n:3, name:'Tone 3', desc:'Dips low, then comes up', path:'M6 27 Q26 41 54 13', zh:'马', py:'mǎ', en:'horse' },
    { n:4, name:'Tone 4', desc:'Falls sharply, like a firm “No!”', path:'M6 6 L54 34', zh:'骂', py:'mà', en:'to scold' },
    { n:5, name:'Neutral', desc:'Short and light, no mark', path:'M22 24 L38 27', zh:'妈妈', py:'māma', en:'mom' }
  ];
  const PY_INIS = ['b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'zh', 'ch', 'sh', 'r', 'z', 'c', 's', 'y', 'w', '·'];
  const pyIniOf = (syl) => { const m = /^(zh|ch|sh|b|p|m|f|d|t|n|l|g|k|h|j|q|x|r|z|c|s|y|w)/.exec(syl); return m ? m[1] : '·'; };
  let pyChartCache = null;
  const pyChartBy = () => {   // initial -> syllable -> tone -> entry
    if (pyChartCache) return pyChartCache;
    const by = {};
    Object.keys(PYCHART).forEach(k => {
      const syl = k.slice(0, -1), tone = Number(k.slice(-1)), ini = pyIniOf(syl);
      if (!by[ini]) by[ini] = {};
      if (!by[ini][syl]) by[ini][syl] = {};
      by[ini][syl][tone] = Object.assign({ key:k }, PYCHART[k]);
    });
    pyChartCache = by;
    return by;
  };

  // ---------- dates, saving, daily reset ----------
  const pad = (n) => (n < 10 ? '0' : '') + n;
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };

  const PERSIST = ['sys', 'mins', 'theme', 'xp', 'xpDev', 'xpBase', 'dayXp', 'dayMin', 'streak', 'lastActive', 'activity', 'day', 'gres', 'gpt', 'sres', 'nlimit', 'voiceId', 'speed', 'ascView', 'clipBest', 'mbest', 'misses', 'testHistory', 'ws',
    'rq', 'rtotal', 'rdone', 'rxp', 'rcomplete', 'rcounts', 'gdone', 'grdone', 'tdone', 'ldone', 'spokeToday', 'webCredited', 'pbase', 'wlearned', 'wrated', 'wdelta', 'wreveal', 'spy', 'sen', 'shint', 'szh', 'exams', 'aiDays', 'rpy', 'mem0', 'minLog', 'minDev', 'dayAct', 'lrn', 'rlog', 'epoch', 'dcN', 'dcPaid', 'dcAmt'];

  // Settings that belong to the person, not the device: kept as person preferences ('set.<name>', 'level', 'erhua') so every device ends up with the same ones.
  // (The browser voice stays on the device: the voices on a phone and a laptop are different ones.)
  const SETTING_KEYS = ['sys', 'mins', 'theme', 'nlimit', 'speed', 'ascView'];
  const SETTING_DEFAULT = { sys:'3.0', mins:20, nlimit:0, speed:1, ascView:'trail' };

  function freshState() {
    return {
      screen:'home', lvMsg:window.SHANLU_LOCKED || 0, sys:'3.0', mins:20, theme:'light',   // light to start, whatever the device's setting; dark only when chosen
      fr:null, frAt:0, frBusy:false, frErr:'', frMsg:'', frSort:'week', frName:'', syncBadMsg:'', frSyncing:false, frLinkIn:'', frLinkBusy:false, frLeaveAsk:false, frCopied:false, frQr:'', frQrOpen:false, frQrErr:'',
      jyPing:0, avPick:false, aiPick:false, jyTrip:'', jyGo:null, jyM1:'front', jyM1Nudge:0, ask:null, remindTick:0, remindBusy:false, remindMsg:'', remindErr:false, nbTick:0, nbShow:20, nbShowGot:false, jyTab:'explore', jySvSel:null, jySvFilter:'all', jyPassAll:false, jyPsec:'reg', jyFoodRid:null, jyFoodPg:0, jyFoodOv:false, jyFoodPop:null, jyPg:null, jyFlip:null, jyReg:null, jyFilter:'all', jyOpen:null, jyRv:null, jySel:null, jyMoreN:40, onbV:0, pcs:null, pcNote:'', obCard:0, obLvl:'new', obName:'', obJoin:true, obGoal:0, obErr:'', obBusy:false, obBack:false,
      xp:0, xpDev:{}, dayXp:0, dayMin:0, mem0:null, minLog:{}, minDev:{}, dayAct:{}, lrn:{}, rlog:[], epoch:0, saveFail:false, saveInfo:'', swReady:false, storagePersisted:null, tipGone:0, qfeed:'', lrnNote:'', streak:0, lastActive:'', activity:{}, day:'',
      gres:{}, gpt:{}, glast:null, grvLv:0, grvOpen:false, grvAll:false, qbusy:false, qerr:'', sres:{}, nlimit:0, voiceId:'', speed:1, ascView:'trail', webCapOpen:false, gramPick:false, vtick:0, vall:false, glesson:0, ggopen:null, gq:'', sidx:0, sview:'pick', wq:'', lq:'', wshow:wPage(), clipBest:CLIPS.map(() => 0), misses:{}, testHistory:[],
      ws:blankWs(),
      rq:[], rtotal:0, rflip:false, rpy:false, rdone:0, rstep:0, rxp:0, rcomplete:false, rcounts:{ again:0, hard:0, good:0, easy:0 }, rlast:null, rrun:0, rmiss:[],
      pyView:'list', pyLs:0, pyAns:{}, pyGain:'', pyIni:'b', pyInfo:null, typOpen:false, typIn:'', qmode:'test', qi:0, qpicked:[], qtyped:'', qchoice:null, qchecked:false, qcorrect:false, qscore:0, qcombo:0, qbest:0, qxp:0, qgain:0, qres:[], qdone:false, qself:false, wrListen:false,
      gdone:false, grdone:false, tdone:false, ldone:false, spokeToday:false, webCredited:false,
      plv:0, pstop:'', pu:{}, pl:null, plNote:'', plAlt:'', acctEdit:false,
      sturn:0, salt:{}, szh:true, spy:true, sen:true, shint:true, sdone:false, srate:{}, sline:{}, spk:null, sq:null, role:null, lrole:false, aiMis:null, aiTime:null, aiSugBusy:false, micPauseK:null, finEnd:false, finWon:null, cdLv:null, cdSel:null, aiMisOpen:null, spr:null,
      woff:0, wsort:'weak', wfilter:'all', wdelta:{}, wrated:{}, gfq:0, gfpick:null, shround:0, shbusy:false, shrec:'idle', shurl:'', shnote:'', shcurve:null,
      wmode:'topic', wmist:false, wtmenu:false, wgopen:null, wtq:'', whub:0, wtopic:0, wcover:'all', wpeek:{}, jyPlay:'', jyPlayStamp:false, wopptab:'all', wlearned:{}, wreveal:{}, wex:{}, wexn:{}, exams:[], exm:null, aiDays:{}, syncKeys:prefGet('syncKeys', false) === true, aiVoiceOnly:AICFG.voiceOnly !== false, handsFree:AICFG.handsFree === true, lsnLvl:lsnLvl(), lsnAuto:lsnAuto(), lsnNote:'', memOn:memOn(), memFacts:memFacts().slice(), aiTyping:false, ttsMode:ttsModeNow(), ttsVoice:ttsVoiceNow(), ttsNote:'', ttsBusy:false, aiOn:aiReadyNow(), aiProvider:aiProviderNow(), aiModel:AICFG.model || 'claude-haiku-5-5', aiTab:aiProviderNow(), aliOn:!!aliCfg().key, aliKeyInput:'', aliWsInput:aliCfg().ws || '', aliModelInput:aliCfg().model || 'qwen-flash', aliNote:'', aliTesting:false, aiTesting:false, syncTesting:false, frTesting:false, asrMode:asrModeNow(), asrBusy:false, aiKeyInput:'', aiNote:'', aiMode:!HAS_SCRIPTS, aim:[], aiBusy:false, aiErr:'', aiInput:'', aiListen:false, aiAlts:[], aiScn:-1, syncOn:!!SYNCCFG.token, syncAt:SYNCCFG.at || 0, syncInput:'', syncBusy:false, syncMsg:'', syncBad:false,
      lmode:LAB_MODES[prefGet('lmode', 'dict')] ? prefGet('lmode', 'dict') : 'dict', lmenu:false, srch:false, srq:'', dclip:0, drecent:[], dplays:0, drate:1, dmin:0, drung:null, gm:{ view:'hub' }, dtyped:'', dchecked:false, dmarks:[], dreveal:0, mtyped:'', mchecked:false, mbusy:false, mres:null, merr:'', mpeek:0, mmix:false, mbest:{},
      tidx:null, tpick:null, tright:0, ttotal:0, tmode:'one', say:null, sayRight:0, sayTotal:0, t2idx:null, t2a:null, t2b:null, t2right:0, t2total:0,
      playing:null, noVoice:false
    };
  }

  function rollDay(s) {
    const t = ymd(new Date());
    if (s.day === t) return s.mem0 == null || s.pbase == null || s.dcN == null ? Object.assign({}, s, { mem0:s.mem0 == null ? memOf(s.ws).words : s.mem0, pbase:s.pbase == null ? pathDoneCount(s) : s.pbase, dcN:s.dcN == null ? dueCountsNow(s).n : s.dcN, dcPaid:!!s.dcPaid, dcAmt:s.dcAmt || 0 }) : s;
    const rq = withFirstHear(withAnc(buildQueue(s.ws, false), ancQueue(s.gres || {}).concat(ssayQueue(s.ws))), hearFirsts(s.ws, s.lrn, s.rlog));
    return Object.assign({}, s, {
      mem0:memOf(s.ws).words, pbase:pathDoneCount(s), day:t, dayXp:0, dayMin:0, wlearned:{}, wrated:{}, wdelta:{}, wreveal:{}, webCredited:false,
      rcomplete:false, rdone:0, rxp:0, rq, rtotal:rq.length, rcounts:{ again:0, hard:0, good:0, easy:0 }, rlast:null, rrun:0, rmiss:[], rflip:false,
      gdone:false, grdone:false, tdone:false, ldone:false, spokeToday:false, sdone:false, sturn:0,
      dcN:dueCountsNow(s).n, dcPaid:false, dcAmt:0   // how much was due when the day began; whether today's treasure chest has been opened, and what was in it
    });
  }
  // what is due right now: started words (any of their cards) and grammar points open to review. Used for the daily clear bonus.
  // The treasure chest that opens once a day when today's plan is finished: 40% 50 coins, 30% 100, 20% 200, 10% 500 (average 140).
  // the landmark badge each stamped region wears on the Journey map (the drawings are in index.html as #jic-<name>)
  const JY_ICONS = ['pagoda', 'mountain', 'boat', 'lantern', 'wall', 'yurt'];
  const JY_ICON = { neimenggu:'yurt', xinjiang:'yurt', qinghai:'yurt', ningxia:'yurt', sichuan:'panda', shaanxi:'pagoda', shandong:'mountain', zhejiang:'boat', hebei:'wall', beijing:'wall', gansu:'wall', liaoning:'wall', jiangsu:'lantern', shanxi:'lantern', shanghai:'lantern', guangdong:'lantern', chongqing:'lantern', henan:'pagoda', hubei:'boat', hunan:'boat', guangxi:'boat', fujian:'boat', hainan:'boat', xizang:'mountain', yunnan:'mountain', guizhou:'mountain', heilongjiang:'mountain', jilin:'mountain', anhui:'mountain', jiangxi:'pagoda', tianjin:'pagoda' };
  const CHEST = [
    { to:0.4, amt:50, tier:'t50', line:'A handful of coins' },
    { to:0.7, amt:100, tier:'t100', line:'A fine haul' },
    { to:0.9, amt:200, tier:'t200', line:'A big haul!' },
    { to:1.01, amt:500, tier:'t500', line:'Jackpot!' }
  ];
  // "How to earn coins": one row per way to earn, with the amount the code actually pays (shown from the Journey travel button)
  const COIN_WAYS = () => [
    ['宝', 'Treasure chest', 'Finish today\'s plan to open it', CHEST.map(c => c.amt).join(', ')],
    ['考', 'Pass a level exam', 'Paid once for each level', LVL.PASS_COINS.toLocaleString('en-US')],
    ['语', 'Grammar lessons and grammar review', 'Each right answer; more on a streak', '10 to 18'],
    ['测', 'Review > Test', 'Each right answer; 4 from the third in a row', TEST_COIN + ' to ' + (TEST_COIN + 1)],
    ['写', 'Write your own sentence', 'When it is right', '12'],
    ['路', 'Path word stop', 'The first time you finish it', String(STOP_COINS)],
    ['音', 'Pinyin lesson', 'The first time you finish it', String(PY_COINS)],
    ['听', 'Listening passage (Path)', 'Each right answer the first time, +10 when all are right (2 later); speed rungs: +10 the first time all are right at 1.25×, +15 at 1.5×', '10'],
    ['说', 'Speaking conversation', 'Each one you finish', '10'],
    ['复', 'Review', 'Each card (a new word: 3 per step, 5 when it sticks)', '2 to 5'],
    ['听', 'Listening lab', 'Each word you catch or understand; speed rungs in Dictation: +3 the first time a clip is all right at 1.25×, +5 at 1.5×', '1 a word'],
    ['跟', 'Shadowing', 'After three rounds of a clip', '6'],
    ['辨', 'Games: Tell them apart', 'Each right card, +10 for a perfect round; half for the same round again that day', '4'],
    ['量', 'Games: Measure words', 'Each right card, +10 for a perfect round; half for the same round again that day', '3'],
    ['数', 'Games: Quick-fire numbers', 'Each right answer (4 at 1.25×, 5 at 1.5×), +10 for a perfect round; half again that day', '3 to 5'],
    ['日', 'Game of the day', 'Once a day, on top of the round', '15'],
    ['网', 'Word webs', 'A word you knew (1 if not)', '3'],
    ['聊', 'AI chat', 'Each message you send', '2'],
    ['试', 'Practice exam', 'Each right answer', '2']
  ];
  const chestRoll = (r) => CHEST.find(c => r < c.to) || CHEST[0];
  const chestFor = (amt) => CHEST.find(c => c.amt === amt) || CHEST[0];
  function dueCountsNow(S) {
    let w = 0; BANK_KEYS.forEach(zh => { const x = S.ws && S.ws[zh]; if (x && DIMS.every(k => x[k])) { const i = winfo(x, 0); if (i.started && i.dueN <= 0) w++; } });
    let g = 0; try { const greg = gptReg(); Object.keys(greg).forEach(id => { if (gptOpen(S, id) && gptDueNow(S, id)) g++; }); } catch (e) {}
    return { w, g, n:w + g };
  }

  // When the 儿 switch changes, the words that are renamed (面条儿 <-> 面条, 一点儿 <-> 一点 ...) keep their progress.
  // The three 儿 words that already have their own plain twin on the list (这儿/这里 ...) are separate words and are not merged.
  function carryOverErhua(S) {
    if (!ERHUA) return;
    fillWs(S.ws);   // saved and synced words keep only the skills that were started: give every word all three before anything reads them
    const blank = (w) => !w || ['see', 'hear', 'prod'].every(k => !w[k] || !(w[k].s > 0));
    const maps = ['wlearned', 'wrated', 'wreveal', 'wdelta', 'wex', 'misses'];
    ERHUA.pairs.filter(p => !p.twin).forEach(p => {
      const f = ERHUA_ON ? p.plain : p.official;
      const t = ERHUA_ON ? p.official : p.plain;
      if (S.ws && S.ws[f] && blank(S.ws[t])) { S.ws[t] = S.ws[f]; delete S.ws[f]; }
      maps.forEach(m => { if (S[m] && S[m][f] !== undefined && S[m][t] === undefined) { S[m][t] = S[m][f]; delete S[m][f]; } });
      if (Array.isArray(S.rq)) S.rq = S.rq.map(z => { const m = itemOf(z); return m.zh === f ? t + (m.t === 's' ? '' : '#' + m.t) : z; }).filter((z, i, arr) => arr.indexOf(z) === i);
    });
    // anything still pointing at a word that is not in this mode's list (the dropped twins) is left out of today's lists
    if (Array.isArray(S.rq)) S.rq = S.rq.filter(z => isXtra(z) ? xtraOk(z) : (BANK[itemOf(z).zh] && !staleNew(z, S.ws, S.lrn) && !waitNew(z, S.lrn)));   // queue items are a word, or word#l / #p / #h for a new, typed or heard card
    if (S.lrn) S.lrn = lrnPrune(S.ws, S.lrn);   // a word that is already learned is not "learning" any more
    if (S.wlearned) Object.keys(S.wlearned).forEach(z => { if (!BANK[z]) delete S.wlearned[z]; });
    // words already added today (before this fix) still count towards the "learn new words" goal
    if (!S.webCredited && S.wlearned && Object.keys(S.wlearned).length >= Math.min(4, limitOf(S)) && Object.keys(S.wlearned).length > 0) S.webCredited = true;
    S.rlast = null;   // the "mastery 53% → 54%" chip is about the card just answered, never kept across a reload (10 Dec)
  }

  const aliasGres = (gres, n) => {
    const al = LESSON_ALIAS[n];
    if (!al || !gres) return gres;
    const out = Object.assign({}, gres);
    Object.keys(al).forEach(o => { if (out[o] !== undefined) { out[al[o]] = Math.max(out[al[o]] || 0, out[o]); delete out[o]; } });
    return out;
  };
  const readStore = (n) => {
    let st = null;
    try { st = JSON.parse(localStorage.getItem(storeKey(n))); } catch (e) {}
    if (!st || typeof st !== 'object') return null;
    if (st.gres) st.gres = aliasGres(st.gres, n);
    return st;
  };
  const clipCount = (n) => ((window['HSK' + n + '_LISTEN'] || {}).clips || []).length;
  // the words, grammar, speaking and listening progress of every shown level, joined (All levels)
  const readSplit = () => {
    const out = { ws:{}, misses:{}, gres:{}, gpt:{}, sres:{}, clipBest:[], lrn:{}, rlog:[] };
    LVLS.forEach(n => {
      const st = readStore(n) || {};
      Object.assign(out.lrn, st.lrn || {}); out.rlog = out.rlog.concat(Array.isArray(st.rlog) ? st.rlog : []);
      Object.assign(out.ws, st.ws || {}); Object.assign(out.misses, st.misses || {}); Object.assign(out.gres, st.gres || {}); Object.assign(out.gpt, st.gpt || {}); Object.assign(out.sres, st.sres || {});
      const cb = Array.isArray(st.clipBest) ? st.clipBest : [];
      for (let k = 0; k < clipCount(n); k++) out.clipBest.push(cb[k] || 0);
    });
    return out;
  };

  function mergeSaved(base, saved) {
    if (!saved || typeof saved !== 'object') return base;
    if (!ALL && saved.gres) saved = Object.assign({}, saved, { gres:aliasGres(saved.gres, LV) });
    PERSIST.forEach(k => { if (saved[k] !== undefined && saved[k] !== null) base[k] = saved[k]; });
    carryOverErhua(base);
    // older saves: a started word with no timestamp is treated as reviewed now, so nothing is suddenly overdue
    if (base.ws) Object.keys(base.ws).forEach(z => DIMS.forEach(k => { const d = base.ws[z] && base.ws[z][k]; if (d && d.s > 0 && !d.t) d.t = Date.now() - (d.l || 0) * DAY_MS; }));
    fillWs(base.ws);
    if (!Array.isArray(base.clipBest) || base.clipBest.length !== CLIPS.length) base.clipBest = CLIPS.map((_, i) => (saved.clipBest && saved.clipBest[i]) || 0);
    return base;
  }

  function loadState() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    if (ALL) {
      if (!saved) {   // first time in All levels: start from the highest level's numbers (streak, XP, settings) and a fresh day
        saved = Object.assign({}, readStore(TOPL) || {});
        delete saved.day; saved.exams = [];
      }
      saved = Object.assign({}, saved, readSplit());
    }
    const st = rollDay(mergeSaved(freshState(), saved));
    // until 17 Nov the theme followed the device's dark setting and was saved as if chosen: such a dark theme goes back to light, once.
    // A theme picked with the switch is marked (themeSet) and kept.
    try { if (!localStorage.getItem('shanlu-theme-v2:' + KEY)) { localStorage.setItem('shanlu-theme-v2:' + KEY, '1'); if (st.theme === 'dark' && !prefGet('themeSet', false)) st.theme = 'light'; } } catch (e) {}
    // right after the level check the path jumps ahead: today's "steps done" and "words in memory" start again from there, so the check does not count as a day's work
    try { if (localStorage.getItem('shanlu-rebase') === '1') { localStorage.removeItem('shanlu-rebase'); st.pbase = pathDoneCount(st); st.mem0 = memOf(st.ws).words; } } catch (e) {}
    // 20 Nov 2026: nine HSK 2 and 3 grammar lessons got new sections and new ids (yijing → yijing2 …), so their old scores no longer count and those Path stops
    // are open again (a one-time reset Alvin asked for). Re-take today's Path baseline once, so the reopened stops do not count against today's steps.
    try { const rk = 'shanlu-gram-2026-11:' + KEY; if (!localStorage.getItem(rk)) { localStorage.setItem(rk, '1'); if (st.pbase != null) st.pbase = Math.min(st.pbase, pathDoneCount(st)); } } catch (e) {}
    try { const m = JSON.parse(localStorage.getItem('shanlu-placed-msg')); if (m && m.at) { localStorage.removeItem('shanlu-placed-msg'); st.pcNote = 'Level check done: you start at HSK ' + m.at + '. ' + (m.n ? m.n.toLocaleString('en-US') + ' words of ' + (m.top > 1 ? 'HSK 1 to ' + m.top : 'HSK 1') + ' come back in Review, about ' + m.perDay + ' a day from tomorrow, so any slips are caught.' : 'The levels before it are open.'); } } catch (e) {}
    // a saved Review queue can hold a word this view does not have (a word of a locked level, or one that was renamed): drawing it threw and froze the page
    if (Array.isArray(st.rq)) { const n0 = st.rq.length; st.rq = st.rq.filter(z => isXtra(z) ? xtraOk(z) : (BANK[itemOf(z).zh] && !staleNew(z, st.ws, st.lrn))); if (n0 && !st.rq.length) st.rcomplete = true; }
    st.dclip = pickClip(st.clipBest, []);   // the Listening lab opens on a random clip, not always the first
    st.drecent = [st.dclip];
    return st;
  }

  const report = (where, text, extra) => 'https://github.com/' + REPO + '/issues/new?title=' + encodeURIComponent('Content mistake: ' + text) +
    '&body=' + encodeURIComponent('Where: ' + where + '\nText: ' + text + (extra ? '\n' + extra : '') + '\n\nWhat is wrong:\n\nWhat it should say:\n');

  // ---------- building quiz questions ----------
  const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };

  // ---------- the stop lesson: how a word is met for the first time ----------
  // Meet 3 or 4 words (hear it, see it, its meaning, a sentence, what it is built from), answer two easy questions about each straight away
  // (meaning, then sound), then after the last group one mixed checkpoint on every word of the stop. A wrong answer comes back once, a few
  // questions later. Nothing is typed yet: the words go into Review afterwards, which asks for them again (a choice, then typed from memory).
  const plPlain = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  const plChoices = (zh, kind, pool, n, avoid) => {   // zh plus n-1 wrong answers: first words of the same stop, then words of the same kind, then any. avoid: words that are also right here (a Fill it gap's "also" words)
    const me = BANK[zh]; const seen = {};
    seen[kind === 'mean' ? me.en : bareZh(zh)] = true;
    if (kind === 'hear') seen['~' + plPlain(me.py)] = true;
    const out = [];
    const take = (list) => list.forEach(z => {
      if (out.length >= n - 1 || z === zh || !BANK[z] || (avoid && avoid.indexOf(z) >= 0)) return;
      if (bareZh(z) === bareZh(zh)) return;   // (a second reading's twin)
      const key = kind === 'mean' ? BANK[z].en : bareZh(z); const sound = '~' + plPlain(BANK[z].py);
      if (seen[key] || (kind === 'hear' && seen[sound])) return;
      seen[key] = true; if (kind === 'hear') seen[sound] = true;
      out.push(z);
    });
    // one wrong answer (D4, see confusers) the learner could really mix up: a look-alike, opposite or word-family word when reading,
    // a word-family word when listening (Path listening never offers the same syllables with other tones: these words are new).
    // None on a Fill it gap, where a look-alike or an opposite might fit the sentence too.
    const tiers = kind === 'mean' ? ['look', 'opp', 'family'] : kind === 'rev' ? ['look', 'family'] : kind === 'hear' ? ['family'] : [];
    if (tiers.length && n > 2) take(smartPicks(zh, tiers, 1, z => !(avoid && avoid.indexOf(z) >= 0) && (kind === 'hear' || !glossClash(BANK[z].en, me.en))));
    const fairPl = (z) => !sameMeaning(zh, z) && ((kind !== 'rev' && kind !== 'mean') || !glossClash(BANK[z].en, me.en));   // a meaning card or "Which word means …?": no second right answer
    take(shuffle(pool).filter(fairPl)); take(shuffle(BANK_KEYS.filter(z => BANK[z].pos === me.pos)).filter(fairPl)); take(shuffle(BANK_KEYS).filter(fairPl));
    if (out.length < n - 1) take(shuffle(BANK_KEYS));   // a tiny word bank: fill up anyway
    return shuffle([zh].concat(out));
  };
  const plQ = (zh, kind, pool, n, ph) => {
    let kd = kind, ex = null;
    if (kd === 'hear' && BANK[zh].rd2 && !recorded(zh)) kd = 'mean';   // a second reading with no recording of its own (着 zháo, 得 děi): read, not heard
    if (kd === 'cloze') {
      ex = pickEx(zh, e => gapOk(e, zh));
      if (!ex || !gapOk(ex, zh)) { kd = 'rev'; ex = null; }
    }
    return { t:'q', kind:kd, zh, ph, ex:ex ? { zh:ex.zh, py:ex.py, en:ex.en } : null, opts:plChoices(zh, kd, pool, n, ex && ex.cl ? ex.cl.filter(c => c.v === 'also').map(c => c.w) : null) };
  };
  const plBuild = (teach, known) => {
    const steps = []; const k = Math.ceil(teach.length / PATH_BATCH);
    let at = 0, met = [];
    for (let b = 0; b < k; b++) {
      const size = Math.floor(teach.length / k) + (b < teach.length % k ? 1 : 0);
      const batch = teach.slice(at, at + size); at += size; met = met.concat(batch);
      batch.forEach(z => steps.push({ t:'meet', zh:z, ph:'meet', n:at - size + batch.indexOf(z) + 1, of:teach.length }));
      shuffle(batch).forEach(z => steps.push(plQ(z, 'mean', met, 3, 'try')));
      shuffle(batch).forEach(z => steps.push(plQ(z, 'hear', met, 3, 'try')));
    }
    const all = teach.concat(known);
    shuffle(all).forEach((z, i) => steps.push(plQ(z, i % 2 ? 'cloze' : 'rev', all, 4, 'final')));
    return steps;
  };
  const toneless = (py) => py.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z]/g, '').toLowerCase();
  const pinyinAccepts = (py, zh) => {
    const out = [zh];
    py.split('/').forEach(v => { const t = toneless(v); if (t) { out.push(t); if (/r$/.test(t) && /儿/.test(zh)) out.push(t.replace(/r$/, 'er')); } });
    return out.filter((x, i, a) => a.indexOf(x) === i);
  };
  // ---- typed pinyin: tones count (unless the person has switched on "tones optional"), with feedback that says what was right ----
  const tonesOptional = () => prefGet('tonesOptional', false) === true;
  // letters and tones of a pinyin string written with tone marks (nǐ hǎo), tone numbers (ni3 hao3) or neither; ü may be written v, u: or ü
  const toneInfo = (str) => {
    let letters = '', marks = [], digits = [];
    const t = String(str || '').normalize('NFD').toLowerCase();
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (c >= 'a' && c <= 'z') letters += c;
      else if (c === '̈') letters = letters.slice(0, -1) + 'v';
      else if (c === ':' && letters.slice(-1) === 'u') letters = letters.slice(0, -1) + 'v';
      else if (c === '̄') marks.push(1); else if (c === '́') marks.push(2); else if (c === '̌') marks.push(3); else if (c === '̀') marks.push(4);
      else if (c >= '0' && c <= '5') digits.push(Number(c));
    }
    return { letters, tones:marks.length ? marks : digits.filter(n => n >= 1 && n <= 4), hasTone:marks.length + digits.length > 0 };
  };
  const sameLetters = (a, b) => { const f = (x) => x.replace(/v/g, 'u'); return f(a) === f(b) || f(a) === f(b).replace(/r$/, 'er') || f(a).replace(/er$/, 'r') === f(b); };
  const sandhi = (tones) => tones.map((t, i) => (t === 3 && tones[i + 1] === 3 ? 2 : t));   // 3+3 is said 2+3: both ways of writing it are accepted
  const tonesEqual = (got, want) => { const eq = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]); return eq(got, want) || eq(got, sandhi(want)); };
  const comparePinyin = (input, py, optional) => {
    const got = toneInfo(input);
    if (!got.letters) return { ok:false, grade:'again', note:'' };
    let partial = null;
    const variants = String(py).split('/');
    for (let i = 0; i < variants.length; i++) {
      const want = toneInfo(variants[i]);
      if (!sameLetters(got.letters, want.letters)) continue;
      const needs = want.tones.length > 0;
      if (!got.hasTone) { if (!needs || optional) return { ok:true, grade:'good', note:'' }; partial = partial || { ok:false, grade:'hard', note:'Right sounds, but the tones count. It is ' + py.split('/')[0].trim() + '.' }; continue; }
      if (needs ? tonesEqual(got.tones, want.tones) : got.tones.length === 0) return { ok:true, grade:'good', note:'' };
      if (needs && got.tones.length < want.tones.length && got.tones.every((v, k) => v === want.tones[k] || (k === 0 && want.tones[0] === 3 && want.tones[1] === 3 && v === 2))) { partial = partial || { ok:false, grade:'hard', note:'Right sounds, but a tone is missing: the word has ' + want.tones.length + ' syllables and you marked ' + got.tones.length + '. You typed ' + String(input).trim() + '; it is ' + py.split('/')[0].trim() + '.' }; continue; }
      partial = partial || { ok:false, grade:'hard', note:'Right sounds, wrong tone. You typed ' + String(input).trim() + '; it is ' + py.split('/')[0].trim() + '.' };
    }
    return partial || { ok:false, grade:'again', note:'Not quite. It is ' + py.split('/')[0].trim() + '.' };
  };
  const PY_WORD = {};   // known words by their toneless pinyin, to recognise "a real word, just not this one"
  const knownByPinyin = (typed) => {
    if (!Object.keys(PY_WORD).length) BANK_KEYS.forEach(z => { String(BANK[z].py).split('/').forEach(v => { const t = toneless(v); if (t && !PY_WORD[t]) PY_WORD[t] = z; }); });
    const t = String(typed || '').trim();
    return BANK[t] ? t : PY_WORD[toneless(t)] || '';
  };
  // "Say it" cards show the English and ask for the word. Another word on the lists whose English is the very same (孩子 and 小孩 are both "child") is a right answer too.
  const senseSet = (en) => String(en).toLowerCase().replace(/\([^)]*\)/g, '').replace(/\bdon['’]t\b/g, 'do not').split(/;|,|\s\/\s/).map(x => x.trim()).filter(Boolean).sort().join('|');
  const sensesOf = (en) => senseSet(en).split('|').filter(Boolean);
  const sharedSense = (a, b) => { const x = sensesOf(a); return sensesOf(b).some(v => x.indexOf(v) >= 0); };
  const pyOk = (typed, z) => comparePinyin(typed, BANK[z].py, tonesOptional()).ok || (!!NEUTRAL_ALT[z] && comparePinyin(typed, NEUTRAL_ALT[z], tonesOptional()).ok);   // also with the characters' own tones (data/neutral-alt.js)
  // a typed answer that is right on another word's card too (content/also-right.tsv via data/confusers.js `also`): full marks, or Hard with a wrong tone
  const alsoRight = (q, typed) => {
    const meaningCard = !!q.sayEn && q.type !== 'cloze';   // the card shows just the English (Say it); "Type the pinyin" cards show the word itself, so another word is never right there
    if (!meaningCard && q.type !== 'cloze') return null;
    const list = (CONF.also || {})[bareZh(q.exp.zh)] || [];
    for (const [w, note, wpy, only] of list) {
      if (only === 'm' && !meaningCard) continue;   // "meaning cards" pairs (回 / 回去): the grammar differs, so Fill it gaps stay strict
      const py = String(wpy || (BANK[w] && BANK[w].py) || '').split('/')[0].trim();   // the other word may be on another level's page (not in BANK)
      const ask = q.exp.zh + ' (' + q.exp.py.split('/')[0].trim() + ')';
      const c = py ? comparePinyin(typed, py, tonesOptional()) : { ok:false };
      if (typed === w || c.ok || (BANK[w] && pyOk(typed, w))) return { ok:true, grade:'good', note:'Also right: ' + w + (py ? ' (' + py + ')' : '') + '. ' + note + ' This card asked for ' + ask + '.' };
      if (c.grade === 'hard') return { ok:false, grade:'hard', note:w + ' (' + py + ') is right here too, but check the tone. ' + note };
    }
    return null;
  };
  const synonymOf = (q, typed, soft) => {
    if (!q.sayEn) return '';
    const want = senseSet(q.sayEn);
    if (!want) return '';
    const hit = BANK_KEYS.filter(z => z !== q.exp.zh && senseSet(BANK[z].en) === want);
    return hit.find(z => typed === z || (soft ? comparePinyin(typed, BANK[z].py, tonesOptional()).grade === 'hard' : pyOk(typed, z))) || '';
  };
  // the answer to a typed or fill-in question: hanzi, or pinyin with tones. grade 'good' (right), 'hard' (right sounds, wrong tone, or another real word) or 'again'
  const NEUTRAL_ALT = window.SHANLU_NEUTRAL_ALT || {};   // word -> spelling with the light syllable's own tone (data/neutral-alt.js)
  const checkTyped = (q, typed) => {
    const t = String(typed || '').trim();
    if (!q.exp) return { ok:q.accepts.indexOf(t.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[0-9\s.,!?]/g, '')) >= 0, grade:'again', note:'' };
    if (t === q.exp.zh || t === bareZh(q.exp.zh) || (q.exp.alt && t === q.exp.alt)) return { ok:true, grade:'good', note:'' };
    const r = comparePinyin(t, q.exp.py, tonesOptional());
    if (!r.ok) {   // a character's own tone is fine where the word changes it: a light syllable (睛 is jīng alone, light in 眼睛), 一/不 before another syllable, 儿 as r. Not for repeated words like 妈妈. See tools/build-neutral-alt.py
      const alt = NEUTRAL_ALT[q.exp.zh];
      if (alt && String(q.exp.py).indexOf('/') < 0 && comparePinyin(t, alt, tonesOptional()).ok) return { ok:true, grade:'good', note:(window.SHANLU_NEUTRAL_NOTE || {})[q.exp.zh] || 'Also right: those are the characters\' own tones. Said in the word it is ' + String(q.exp.py).trim() + ' (a light syllable, 一 or 不 changing tone, or 儿 as r).' };
    }
    if (!r.ok && q.cl && q.cl.length) {   // Fill it: another word listed for this gap (content/cloze-alts.tsv): also right, or a classic mix-up with a teaching note
      const ask = q.exp.zh + ' (' + q.exp.py.split('/')[0].trim() + ')';
      const c = q.cl.find(x => t === x.w || comparePinyin(t, x.py, tonesOptional()).ok);
      if (c && c.v === 'also') return { ok:true, grade:'good', note:'Also right: ' + c.w + ' (' + c.py + '). This sentence used ' + ask + '. ' + c.n };
      if (c) return { ok:false, grade:'again', note:'Not here: ' + c.w + ' (' + c.py + '). ' + c.n + ' The gap is ' + ask + '.' };
      const near = q.cl.find(x => x.v === 'also' && comparePinyin(t, x.py, tonesOptional()).grade === 'hard');
      if (near) return { ok:false, grade:'hard', note:near.w + ' (' + near.py + ') fits this gap too, but check the tone. This sentence used ' + ask + '.' };
    }
    if (r.ok || r.grade === 'hard') return r;
    const alsoR = alsoRight(q, t);   // content/also-right.tsv (怎样 / 怎么样, 17 Dec): right, with its own note
    if (alsoR) return alsoR;
    const syn = synonymOf(q, t);
    if (syn) return { ok:true, grade:'good', note:'Also right: ' + syn + ' (' + BANK[syn].py.split('/')[0].trim() + ') means the same. This card was asking for ' + q.exp.zh + ' (' + q.exp.py.split('/')[0].trim() + ').' };
    if (q.sayEn && q.exp.zh.length > 1) {   // a single syllable or character from inside the answer (店 for 商店): close, with a note
      const flat = toneless(t), whole = toneless(q.exp.py);
      const partHanzi = t.length === 1 && q.exp.zh.indexOf(t) >= 0;
      const partPy = !/[\u4e00-\u9fff]/.test(t) && flat.length >= 2 && flat !== whole && (whole.endsWith(flat) || whole.startsWith(flat));
      if (partHanzi || partPy) {
        const ask = q.exp.zh + ' (' + q.exp.py.split('/')[0].trim() + ')';
        const own = BANK_KEYS.find(z => z !== q.exp.zh && q.exp.zh.indexOf(z) >= 0 && (t === z || pyOk(t, z)));   // the part is a word of its own (听 inside 听见)
        if (own && sharedSense(BANK[own].en, q.sayEn)) return { ok:true, grade:'good', note:'Also right: ' + own + ' (' + BANK[own].py.split('/')[0].trim() + ') means "' + BANK[own].en + '". This card asked for ' + ask + ', "' + q.sayEn + '".' };   // 说 for "to talk, to speak" (说话): the part is a word whose English shares a meaning with the card
        return { ok:false, grade:'hard', note:own ? own + ' (' + BANK[own].py.split('/')[0].trim() + ') is a word too: "' + BANK[own].en + '". This card asks for ' + ask + ', "' + q.sayEn + '".' : 'That is only part of the word. This card asks for the whole word ' + ask + '.' };
      }
    }
    const synSoft = synonymOf(q, t, true);
    if (synSoft) return { ok:false, grade:'hard', note:synSoft + ' (' + BANK[synSoft].py.split('/')[0].trim() + ') means the same, but check the tone. This card was asking for ' + q.exp.zh + ' (' + q.exp.py.split('/')[0].trim() + ').' };
    if (q.sayEn && q.type !== 'cloze') {   // another real word with a shared meaning (时候 for 时, both "time"): say so, instead of a plain miss
      const other = knownByPinyin(t);
      if (other && other !== q.exp.zh && sharedSense(BANK[other].en, q.sayEn)) return { ok:false, grade:'hard', note:other + ' (' + BANK[other].py.split('/')[0].trim() + ') is a real word too: "' + BANK[other].en + '". This card asks for ' + q.exp.zh + ' (' + q.exp.py.split('/')[0].trim() + '), "' + q.sayEn + '".' };
    }
    if (q.type === 'cloze') {   // several words can fit a gap; a real word that is not the expected one is not marked as a plain miss
      const known = knownByPinyin(t);
      if (known && known !== q.exp.zh) return { ok:false, grade:'hard', note:'That is a real word (' + known + ') but not the one this gap was written for. Several words can fit; if yours fits the English too, use "Report a mistake" so it can be added. Expected: ' + q.exp.zh + ' (' + q.exp.py.split('/')[0].trim() + ').' };
    }
    return r;
  };
  // question builders (used by tests and by Review)
  // Meaning choices must not be near-duplicates: "to read; to study" next to "to read (aloud); to study", or "sorry" next to "sorry; embarrassed",
  // makes a right answer feel wrong. Two English glosses clash when they share a meaningful word.
  const GLOSS_SKIP = { to:1, a:1, an:1, the:1, of:1, be:1, or:1, and:1, in:1, on:1, at:1, for:1, it:1, is:1, as:1, with:1, one:1, i:1, you:1, your:1, my:1, me:1, we:1, he:1, she:1, they:1, that:1, this:1, so:1, by:1, from:1, get:1, do:1 };
  const glossBits = (en) => {
    const out = {};
    // "don't" is "do not" (别 "do not" next to 不要 "don't" was a second right answer); "not" counts, so negative meanings never sit side by side
    String(en || '').toLowerCase().replace(/can['’]t\b/g, 'can not').replace(/won['’]t\b/g, 'will not').replace(/n['’]t\b/g, ' not').replace(/[^a-z\s]+/g, ' ').split(/\s+/).forEach(t => {
      if (!t || GLOSS_SKIP[t]) return;
      out[t.length > 3 ? t.replace(/(ing|ed|es|s)$/, '') : t] = 1;
    });
    return out;
  };
  const glossClash = (a, b) => { const x = glossBits(a), y = glossBits(b); return Object.keys(x).some(t => y[t]); };
  // Listening cards: two words that sound exactly the same (的 / 地 / 得 are all "de", 是 / 事 / 市 are all "shì") cannot be told apart by ear,
  // so a wrong answer must never sound like the right one. A word with several readings ("zhī / zhǐ") clashes if any of them match.
  const soundKeys = (py) => String(py || '').toLowerCase().split(/[\/,;]/).map(r => r.replace(/[\s'’·\-]/g, '')).filter(Boolean);
  const soundsAlike = (a, b) => { const x = soundKeys(BANK[a] && BANK[a].py); return soundKeys(BANK[b] && BANK[b].py).some(r => x.indexOf(r) >= 0); };
  // The same syllables where one word has a light (toneless) syllable and the other a full tone (吧 ba / 八 bā, 26 Dec): said on their own they are
  // too close to tell apart fairly, so they are never offered against each other by ear. Two full tones (买 mǎi / 卖 mài) still are.
  const lightTwin = (a, b) => {
    const forms = (z) => soundKeys(BANK[z] && BANK[z].py), marks = (r) => (r.normalize('NFD').match(/[\u0300\u0301\u0304\u030c]/g) || []).length;
    return forms(a).some(x => forms(b).some(y => toneless(x) === toneless(y) && marks(x) !== marks(y)));
  };
  // ---------- smarter wrong answers (D4) ----------
  // Besides random words of the same kind, a card can offer the words a learner really mixes up with this one:
  //   look:   same length, differing only in look-alike characters (买 / 卖, 他 / 她, 午 / 牛; data/confusers.js from content/look-alikes.tsv)
  //   family: same length, sharing a character in the same place (饭店 / 商店)
  //   tone:   the same syllables with other tones (买 mǎi / 卖 mài); never the very same sound, which cannot be told apart by ear
  //   opp:    the word's opposite in the word webs (大 / 小);  topic: a word of the same topic (早饭 / 午饭)
  // Words that mean the same (早饭 / 早餐, content/same-meaning-groups.tsv) are never wrong answers for each other.
  const CONF = window.SHANLU_CONFUSERS || { look:[], same:[] };
  const LOOK = {}; CONF.look.forEach((g, i) => Array.from(g).forEach(ch => { (LOOK[ch] = LOOK[ch] || []).push(i); }));
  const lookAlikeCh = (a, b) => a !== b && !!LOOK[a] && !!LOOK[b] && LOOK[a].some(i => LOOK[b].indexOf(i) >= 0);
  const SAME_AS = {}; CONF.same.map(g => g.map(z => (ERHUA && !ERHUA_ON ? ERHUA.zh(z) : z))).forEach(g => g.forEach(z => { SAME_AS[z] = (SAME_AS[z] || []).concat(g.filter(x => x !== z)); }));   // in the plain style the words are 小孩, not 小孩儿
  const sameMeaning = (a, b) => (a !== b && bareZh(a) === bareZh(b)) || (!!SAME_AS[a] && SAME_AS[a].indexOf(b) >= 0);   // (a second reading and its twin: same characters)
  const OPP_OF = {}; (OPPS || []).forEach(o => { (OPP_OF[o.a] = OPP_OF[o.a] || []).push(o.b); (OPP_OF[o.b] = OPP_OF[o.b] || []).push(o.a); });
  const TOPIC_OF = {}; (TOPICS || []).forEach((t, i) => (t.words || []).forEach(z => { (TOPIC_OF[z] = TOPIC_OF[z] || []).push(i); }));
  const toneKeys = (py) => String(py || '').split(/[\/,;]/).map(r => toneless(r)).filter(Boolean);
  const CONF_CACHE = {};
  const confusers = (zh) => {
    if (CONF_CACHE[zh]) return CONF_CACHE[zh];
    const out = { look:[], family:[], tone:[], opp:[], topic:[] }; const w = BANK[zh];
    if (!w) return out;
    const L = zh.length, myTone = toneKeys(w.py);
    BANK_KEYS.forEach(z => {
      if (z === zh || z.length !== L) return;
      let diff = 0, look = 0, same = 0;
      for (let i = 0; i < L; i++) { if (zh[i] === z[i]) same++; else { diff++; if (lookAlikeCh(zh[i], z[i])) look++; } }
      if (diff && diff === look) out.look.push(z);
      else if (L > 1 && same > 0) out.family.push(z);
      if (toneKeys(BANK[z].py).some(t => myTone.indexOf(t) >= 0) && !soundsAlike(zh, z)) out.tone.push(z);
    });
    out.opp = (OPP_OF[zh] || []).filter(z => BANK[z] && z !== zh);
    const seenT = {}; (TOPIC_OF[zh] || []).forEach(i => (TOPICS[i].words || []).forEach(z => { if (z !== zh && BANK[z] && !seenT[z]) { seenT[z] = 1; out.topic.push(z); } }));
    return (CONF_CACHE[zh] = out);
  };
  // up to `max` of those for this card, tier by tier (each tier shuffled), each passing ok(z, pickedSoFar)
  const smartPicks = (zh, tiers, max, ok) => {
    const c = confusers(zh), out = [];
    tiers.forEach(t => shuffle(c[t].slice()).forEach(z => { if (out.length < max && out.indexOf(z) < 0 && !sameMeaning(zh, z) && ok(z, out)) out.push(z); }));
    return out;
  };
  const SMART_MAX = 2;   // a Review card keeps at least one ordinary wrong answer
  const others = (zh, k, byMeaning, byEar) => {
    const w = BANK[zh];
    const fair = (z) => z !== zh && !(byEar && (soundsAlike(z, zh) || lightTwin(z, zh))) && !sameMeaning(zh, z);
    // reading a word: look-alikes, its opposite, its word family, its topic; hearing a word: other tones, then its family; hearing its meaning: other tones, opposite, topic
    const tiers = byEar ? (byMeaning ? ['tone', 'opp', 'topic'] : ['tone', 'family']) : ['look', 'opp', 'family', 'topic'];
    const smart = smartPicks(zh, tiers, Math.min(SMART_MAX, k), (z, got) => fair(z) && BANK[z].en !== w.en && (!byMeaning || (!glossClash(BANK[z].en, w.en) && !got.some(p => glossClash(BANK[p].en, BANK[z].en)))));
    const same = shuffle(BANK_KEYS.filter(z => fair(z) && smart.indexOf(z) < 0 && BANK[z].pos === w.pos && BANK[z].en !== w.en));
    const rest = shuffle(BANK_KEYS.filter(z => fair(z) && smart.indexOf(z) < 0 && BANK[z].pos !== w.pos && BANK[z].en !== w.en));
    const all = same.concat(rest);
    if (!byMeaning) return smart.concat(all).slice(0, k);
    const picked = smart.slice();
    all.forEach(z => { if (picked.length < k && !glossClash(BANK[z].en, w.en) && !picked.some(p => glossClash(BANK[p].en, BANK[z].en))) picked.push(z); });
    if (picked.length < k) all.forEach(z => { if (picked.length < k && picked.indexOf(z) < 0 && !glossClash(BANK[z].en, w.en)) picked.push(z); });   // a tiny word bank: relax the rule between wrong answers
    if (picked.length < k) all.forEach(z => { if (picked.length < k && picked.indexOf(z) < 0) picked.push(z); });
    return picked;
  };
  const choiceOptions = (zh, labelOf, byMeaning, byEar) => {
    const look = [bareZh(zh)];   // (never two options that show the same characters: a second reading beside its twin)
    const pick = others(zh, 6, byMeaning, byEar).filter(z => { const b = bareZh(z); if (look.indexOf(b) >= 0) return false; look.push(b); return true; }).slice(0, 3);
    const opts = shuffle([zh].concat(pick)).map((z, i) => ({ id:ORDER_IDS[i], label:labelOf(z), zh:z }));
    return { options:opts.map(o => ({ id:o.id, label:o.label })), correct:opts.find(o => o.zh === zh).id };
  };
  const exLine = (e) => e.zh + ' ' + e.py + ' (' + e.en + ')';
  const qMeaning = (zh) => { const e0 = pickEx(zh); return Object.assign({ type:'mc', kicker:'Meaning', prompt:TWIN[zh] ? 'What does this word mean, read ' + BANK[zh].py + '?' : 'What does this word mean?', big:zh, reveal:zh + ' · ' + BANK[zh].py + ' · ' + BANK[zh].en, explain:exLine(e0), word:zh, dim:'see' }, choiceOptions(zh, z => BANK[z].en, true)); };
  const qHearWord = (zh, ex) => Object.assign({ type:'listen', kicker:'Listen', prompt:'Which word did you hear?', audio:zh, reveal:zh + ' · ' + BANK[zh].py + ' · ' + BANK[zh].en, explain:exLine(ex || pickEx(zh)), word:zh, dim:'hear' }, choiceOptions(zh, z => z, false, true));
  const qHearMeaning = (zh) => Object.assign({ type:'listen', kicker:'Listen', prompt:BANK[zh].rd2 && !recorded(zh) ? 'Listen to the sentence: what does ' + bareZh(zh) + ' mean in it?' : 'What does this word mean?', audio:zh, optsLatin:true, reveal:zh + ' · ' + BANK[zh].py + ' · ' + BANK[zh].en, explain:exLine(pickEx(zh)), word:zh, dim:'hear' }, choiceOptions(zh, z => BANK[z].en, true, true));
  // "Hear the sentence": a listening card for a word you already hear well. One of its example sentences is played (recorded audio only,
  // so every device hears the same voice), and you pick what the whole sentence means. Wrong answers are other example sentences, the ones
  // that share the most words with it first, so the word alone is not always enough; a wrong answer never means the same thing in English.
  const recorded = (zh) => !!(window.ShanluAudio && window.ShanluAudio.file(zh));
  const enKey = (s) => String(s || '').toLowerCase().replace(/o'clock/g, '').replace(/\b(a|an|the)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  let SENT_POOL = null;
  const sentPool = () => {
    if (SENT_POOL) return SENT_POOL;
    const seen = {}; SENT_POOL = [];
    BANK_KEYS.forEach(z => (EXS[z] || []).forEach(e => { if (e && e.zh && !seen[e.zh] && e.en) { seen[e.zh] = 1; SENT_POOL.push(e); } }));
    return SENT_POOL;
  };
  const hearSentenceEx = (zh, seed) => { const l = (EXS[zh] || []).filter(e => e && e.zh && e.en && recorded(e.zh)); return l.length ? l[seed % l.length] : null; };
  const qHearSentence = (zh, e) => {
    const key = enKey(e.en); const toks = {}; (e.toks || []).forEach(t => { toks[t] = 1; });
    const cands = sentPool().filter(x => x.zh !== e.zh && enKey(x.en) !== key && enKey(x.en).indexOf(key) < 0 && key.indexOf(enKey(x.en)) < 0)
      .map(x => ({ x, sc:(x.toks || []).filter(t => toks[t]).length + Math.random() * 1.5 })).sort((a, b) => b.sc - a.sc).slice(0, 10);
    const picked = [];
    shuffle(cands).forEach(c => { const k = enKey(c.x.en); if (picked.length < 3 && !picked.some(p => { const pk = enKey(p.en); return pk === k || pk.indexOf(k) >= 0 || k.indexOf(pk) >= 0 || pk.split(' ').slice(0, 4).join(' ') === k.split(' ').slice(0, 4).join(' '); })) picked.push(c.x); });
    const opts = shuffle([e].concat(picked)).map((x, i) => ({ id:ORDER_IDS[i], label:x.en, zh:x.zh }));
    return { type:'listen', kicker:'Hear the sentence', prompt:'What does this sentence mean?', audio:e.zh, optsLatin:true, sentence:true,
      reveal:e.zh + ' · ' + e.py, explain:'The word: ' + zh + ' ' + BANK[zh].py + ' (' + BANK[zh].en + ')', word:zh, dim:'hear',
      options:opts.map(o => ({ id:o.id, label:o.label })), correct:opts.find(o => o.zh === e.zh).id };
  };
  const TYPE_HELP = 'Write the tones as marks or numbers: nǐ hǎo or ni3 hao3. Hanzi also works.';
  const qTypePinyin = (zh, ex) => ({ type:'type', kicker:'Type it', prompt:TWIN[zh] ? 'Type the pinyin for this word when it means "' + String(BANK[zh].en).split(/[;(]/)[0].trim() + '", with tones' : 'Type the pinyin for this word, with tones', big:zh, placeholder:'nǐ hǎo or ni3 hao3', exp:{ zh, py:BANK[zh].py }, accepts:pinyinAccepts(BANK[zh].py, ''), reveal:BANK[zh].py + ' · ' + BANK[zh].en, explain:(typSeen() ? '' : TYPE_HELP + ' ') + 'Example: ' + ex.zh + ' ' + ex.py, word:zh, dim:'prod' });
  // A word whose English shares a meaning with another word (快乐 "happy" and 高兴 "happy, glad"): an English prompt alone cannot say which one is
  // wanted, so the card adds its example sentence with the word blanked (生日＿＿！ Happy birthday!), which tells them apart.
  const RIVAL = {};
  const hasRival = (zh) => { if (zh in RIVAL) return RIVAL[zh]; const en = BANK[zh] && BANK[zh].en; RIVAL[zh] = !!en && Object.keys(BANK).some(o => o !== zh && BANK[o] && BANK[o].en && sharedSense(BANK[o].en, en)); return RIVAL[zh]; };
  const cueOf = (zh, ex) => { const b = bareZh(zh); return ex && ex.zh && ex.zh.indexOf(b) >= 0 && (hasRival(zh) || BANK[zh].rd2 || TWIN[zh]) ? { cueZh:ex.zh.split(b).join('＿＿'), cueEn:ex.en || '' } : {}; };   // (a second reading or its twin: the sentence says which one)
  const qSayIt = (zh, ex) => Object.assign(cueOf(zh, ex), { type:'type', kicker:'Say it', prompt:'Say this out loud, then type its pinyin with tones', big:BANK[zh].en, bigCls:'en', sayEn:BANK[zh].en, placeholder:'nǐ hǎo or ni3 hao3', exp:{ zh, py:BANK[zh].py }, accepts:pinyinAccepts(BANK[zh].py, ''), reveal:zh + ' · ' + BANK[zh].py, explain:(typSeen() ? '' : TYPE_HELP + ' ') + 'Example: ' + ex.zh + ' ' + ex.py, word:zh, dim:'prod' });
  const ORDER_IDS = 'abcd';
  const orderQ = (toks, base) => {
    let p;
    let tries = 0;
    do { p = shuffle(toks.map((_, i) => i)); tries++; } while (toks.length > 1 && p.every((v, i) => v === i) && tries < 12);
    return Object.assign({}, base, { type:'order', toks, tiles:p.map(i => toks[i]), seq:toks.map((_, j) => p.indexOf(j)) });
  };
  function prepGrammar(L) { return L.q.map(prepQ); }
  function prepQ(q) {
    {
      const base = { kicker:q.kicker, prompt:q.prompt, reveal:q.reveal, explain:q.explain, py:q.sentence && q.sentence.py ? q.sentence.py : '' };
      if (q.type === 'order') return orderQ(q.toks, base);
      if (q.type === 'cloze') return Object.assign(base, { type:'cloze', big:q.big, sub:q.sub, placeholder:q.placeholder, accepts:q.accepts });
      if (q.type === 'spot') return Object.assign(base, { type:'spot', tokens:q.tokens, punct:q.punct, spot:q.spot, also:q.also || [] });
      const opts = shuffle(q.options.map(o => o.label));
      return Object.assign(base, { type:'mc', options:opts.map((label, i) => ({ id:ORDER_IDS[i], label })), correct:ORDER_IDS[opts.indexOf(q.reveal)] });
    }
  }
  // ---------- grammar review: every grammar point has its own memory (recognise it, write it), see content/gpoints.json ----------
  const isG = (m) => m === 'grammar' || m === 'greview';
  let GPT_REG = null;
  const gptReg = () => {
    if (GPT_REG) return GPT_REG;
    const reg = {};
    LVLS.forEach(n => {
      const G = window['HSK' + n + '_GRAMMAR'] || {};
      (G.points || []).forEach(p => { reg[p.id] = { id:p.id, title:p.title, lesson:p.lesson, level:n, write:p.write || [], pool:[], anc:p.anc || null }; });
      (G.lessons || []).forEach(l => (l.q || []).concat(l.qx || []).forEach(q => { if (q.pt && reg[q.pt]) reg[q.pt].pool.push(q); }));
    });
    GPT_REG = reg; return reg;
  };
  // a point's state: how well you recognise it, how well you write it, and whether it counts as mastered (that needs your own sentence)
  const gptInfo = (e) => {
    e = e || {}; const r = e.r || { s:0 }, w = e.w || { s:0 };
    const rm = Math.round(mast(r)), wm = Math.round(mast(w));
    const mastered = (e.wok || 0) >= 2 && w.s >= 4 && r.s >= 2;
    const started = r.s > 0 || w.s > 0;
    const state = mastered ? 'mastered' : !started ? 'new' : rm >= 55 && wm > 0 ? 'strong' : rm >= 30 ? 'familiar' : 'learning';
    const rDue = r.s > 0 && dueIn(r, 0) <= 0, wDue = w.s > 0 && dueIn(w, 0) <= 0;
    const due = rDue || wDue;   // writing works with or without an AI (without one you check yourself against a model answer, GR3), so a writing memory always counts
    return { rm, wm, mastered, started, state, due, rDue, wDue, label:{ mastered:'Mastered', strong:'Strong', familiar:'Familiar', learning:'Learning', new:'New' }[state] };
  };
  const G_SYSTEM = [
    'You check one sentence written by a learner of Chinese (HSK 1 to 6). Reply with JSON only.',
    'You are given the English prompt, the grammar point being practised, and the learner\'s answer.',
    'The answer may be in Chinese characters or in pinyin. Pinyin is allowed to have no tones, no tone marks, no punctuation, no capital letters, and no spaces between syllables (niyoumeiyoushouji means ni you mei you shou ji). Work out the sentence the learner meant, and judge that sentence. Never fail an answer, and never mention tones, spacing, capitals or punctuation in the reason, because of how the pinyin is written. Without tones one run of pinyin can be read several ways: choose the reading that makes a natural sentence matching the English prompt (for example ba ba is 爸爸, rang is 让, he is 和, you duo yuan after a place is 有多远), and judge that. If it can be read as a correct sentence, it is correct.',
    'Sometimes you get a situation instead of an English sentence. Then the answer only has to be a natural thing to say in that situation that carries its main point; it does not have to match the model answer word for word.',
    'The grammar point name may list several patterns (for example "请, 一下 and 喂"). The sentence only has to use the pattern that the English prompt calls for, not all of them.',
    'Pass the answer only if all three are true: (1) the Chinese is grammatical and natural; (2) it uses the grammar point asked for; (3) it says what the English prompt says (or, for a situation, fits it). Different natural wording, extra detail, or a different but correct word choice is fine. Ignore punctuation and spacing.',
    'Otherwise the verdict is "fix".',
    'Format: {"verdict":"pass" or "fix","better":"a corrected Chinese sentence, or the same sentence if it passes","reason":"one short sentence in English"}'
  ].join('\n');
  const gptWeight = (e, id) => {
    const info = gptInfo(e);
    if (!info.started) return 1;
    if (id && trickyG(id)) return 2 * gptWeight(e);   // tricky points come up about twice as often
    const rr = e.r && e.r.s > 0 ? retr(e.r) : 0.5;
    const miss = e.rn ? (e.rn - (e.rok || 0)) / e.rn : 0;
    let w = 0.4 + 3 * (1 - rr) + 1.5 * miss + (info.due ? 1.5 : 0);
    if (info.mastered && !info.due) w *= 0.25;
    return w;
  };
  // a session: weak and due points first, a few new ones, and (when an AI key is saved) a sentence of your own for points you already recognise
  // a grammar point joins Grammar review once its lesson is passed (80%), like a word joins Review words once it is learned
  const gptOpen = (S, id) => { const p = gptReg()[id]; return !!p && ((S.gres || {})[p.lesson] || 0) >= 80; };
  // due for review: a started point whose memory is due, or an open point never reviewed yet (its first review)
  const gptDueNow = (S, id) => { const i = gptInfo(S.gpt[id]); return i.due || !i.started; };
  const G_DUE_MAX = 20;   // one session covers at most this many due points; "Go again" carries on with the rest
  const gptSession = (S, levels, size, canWrite, dueOnly, only) => {
    const reg = gptReg();
    let ids = Object.keys(reg).filter(id => levels.indexOf(reg[id].level) >= 0 && reg[id].pool.length && gptOpen(S, id) && (!only || only.indexOf(id) >= 0));
    if (dueOnly) { ids = ids.filter(id => gptDueNow(S, id)); size = Math.min(size, ids.length); }
    const chosen = []; let news = 0;
    // due points come first (weakest first, in a random order among equals), so every question you answer works the count down; only then does a session add weak and new points
    const dueFirst = ids.filter(id => gptInfo(S.gpt[id]).due).map(id => ({ id, k:gptWeight(S.gpt[id], id) * (0.6 + Math.random() * 0.8) })).sort((p, q) => q.k - p.k).map(x => x.id);
    dueFirst.slice(0, size).forEach(id => chosen.push(id));
    ids = ids.filter(id => chosen.indexOf(id) < 0);
    while (chosen.length < size && ids.length) {
      let rows = ids.map(id => ({ id, w:gptWeight(S.gpt[id], id) * (gptInfo(S.gpt[id]).started ? 1 : (news >= 3 ? 0 : 1)) })).filter(x => x.w > 0);
      if (!rows.length) rows = ids.map(id => ({ id, w:gptWeight(S.gpt[id], id) }));   // only new points are left: a first session still gets a full set
      if (!rows.length) break;
      let t = rows.reduce((a, x) => a + x.w, 0) * Math.random(), pick = rows[rows.length - 1];
      for (const x of rows) { t -= x.w; if (t <= 0) { pick = x; break; } }
      chosen.push(pick.id); ids = ids.filter(i => i !== pick.id);
      if (!gptInfo(S.gpt[pick.id]).started) news++;
    }
    return chosen.map(id => {
      const e = S.gpt[id] || {}; const pt = reg[id]; const info = gptInfo(e);
      const wr = pt.write;
      const wantWrite = canWrite && wr.length && e.r && e.r.s >= 1.5 && (info.wDue ? (info.rDue ? Math.random() < 0.5 : true) : info.rDue ? false : (e.w && e.w.s > 0 ? Math.random() < 0.25 : Math.random() < 0.6));
      if (wantWrite) {
        const w = wr[(e.wn || 0) % wr.length];
        // GR3: a situation ("Your friend asks why you're late. Tell them ...") when the prompt has one, so you say it from the meaning rather than translate word by word
        // 26 Dec: the pattern to use is part of the question (the DeepSeek audit: most situations have a second natural answer without it, which was then marked wrong).
        // "new meanings of words you know" doesn't say which word, so there the word itself is named (得, 长 …)
        return { type:'write', kicker:'Write it', prompt:(w.sit ? 'What would you say? Use: ' : 'Write this in Chinese. Use: ') + (/words you know/i.test(pt.title) ? w.need : pt.title), big:w.sit || w.en, sit:w.sit || '', en:w.en, bigCls:'en', placeholder:'Characters or pinyin', pt:id, gdim:'w', gtitle:pt.title, model:w.zh, need:w.need || '', reveal:w.zh, explain:'' };
      }
      // every exercise of a point comes up once per round (e.sc: the ones shown in this round) before any comes again, and not one shown lately (e.sn: the last few it used); a new round starts when all have had a turn
      const np = pt.pool.length; const lastSeen = Array.isArray(e.sn) ? e.sn : []; const inRound = Array.isArray(e.sc) ? e.sc : [];
      let cand = []; for (let i = 0; i < np; i++) if (lastSeen.indexOf(i) < 0 && inRound.indexOf(i) < 0) cand.push(i);
      if (!cand.length) for (let i = 0; i < np; i++) if (lastSeen.indexOf(i) < 0) cand.push(i);
      if (!cand.length) for (let i = 0; i < np; i++) if (np < 2 || i !== (e.li || 0) % np) cand.push(i);
      const k = cand[Math.floor(Math.random() * cand.length)];
      return Object.assign(prepQ(pt.pool[k]), { pt:id, gdim:'r', gpool:k, gtitle:pt.title });
    });
  };
  // quick checks before asking the AI: the pattern the prompt is about must be in a sentence written in characters
  const writeLocal = (q, text) => {
    if (!/[一-鿿]/.test(text) || !q.need) return null;
    const flat = (x) => x.replace(/儿/g, '');   // 有点 is as good as 有点儿, whichever style is on
    const ok = q.need.split('|').some(alt => alt.split('+').every(x => flat(text).indexOf(flat(x)) >= 0));
    return ok ? null : 'This point needs ' + q.need.split('|').map(alt => alt.split('+').join(' and ')).join(' or ') + ' in the sentence.';
  };
  // the learner wrote the model answer (in characters, or in pinyin with or without tones, spaces, capitals, punctuation): right, no AI needed
  const writeSame = (q, text) => {
    const cjk = (x) => String(x || '').replace(/[^一-鿿]/g, '');
    if (/[一-鿿]/.test(text)) return cjk(text) === cjk(q.model);
    const toks = segHsk(q.model); const py = aiPinyin(toks);
    return !!py && toneless(py) === toneless(text);
  };
  const gParse = (text) => {
    const i = text.indexOf('{'), j = text.lastIndexOf('}');
    if (i < 0 || j <= i) throw new Error('The reply was not in the expected format.');
    const o = JSON.parse(text.slice(i, j + 1)); const v = String(o.verdict || '').toLowerCase();
    if (v !== 'pass' && v !== 'fix') throw new Error('The reply was not in the expected format.');
    return { verdict:v, better:String(o.better || ''), reason:String(o.reason || '') };
  };
  // Claude Sonnet when an Anthropic key is saved (it got all 30 test sentences right); Qwen Plus when only an Alibaba key is
  async function gAiCheck(q, text) {
    // pinyin with no spaces or tones is hard to read as one run (a weaker model failed babarangwomaiyao): give it syllables, and the model answer's pinyin to line them up with
    const pyIn = !/[一-鿿]/.test(text);
    const split = pyIn ? pySplit(text) : '';
    const mpy = aiPinyin(segHsk(q.model));
    const user = (q.sit ? 'Situation: ' + q.sit + '\n(The model answer means: ' + q.en + ')' : 'English prompt: ' + q.big) + '\nGrammar point: ' + q.gtitle + '\nOne model answer (other natural answers are fine too): ' + q.model + (mpy ? ' (' + mpy + ')' : '') +
      (pyIn ? '\nLearner\'s answer, written in pinyin without tones: ' + text + '\nThe same split into syllables (a best guess; the split or a missing tone is never the learner\'s mistake): ' + split : '\nLearner\'s answer: ' + text);
    if (AICFG.key) {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 30000);
      let res;
      try {
        res = await fetch('https://api.anthropic.com/v1/messages', { method:'POST', signal:ctl.signal,
          headers:{ 'x-api-key':AICFG.key, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true', 'content-type':'application/json' },
          body:JSON.stringify({ model:'claude-sonnet-5-5', max_tokens:300, system:G_SYSTEM, messages:[{ role:'user', content:user }] }) });
      } catch (e) { throw new Error('Could not reach the AI service. Check your connection.'); } finally { clearTimeout(tm); }
      if (res.status === 401) throw new Error('The API key was rejected. Check it in Settings.');
      if (res.status === 429) throw new Error('Too many requests right now. Wait a moment.');
      if (!res.ok) throw new Error('The AI service had a problem (' + res.status + ').');
      const d = await res.json();
      return Object.assign(gParse((d.content || []).filter(b => b.type === 'text').map(b => b.text).join('')), { by:'claude' });
    }
    if (aliUsable()) {
      const body = { model:'qwen-plus', max_tokens:300, messages:[{ role:'system', content:G_SYSTEM }, { role:'user', content:user }], response_format:{ type:'json_object' } };
      let data;
      try { data = await aliPost(body, 'grammar'); }
      catch (e) { if (e.status === 400 && /response_format|json/i.test(e.detail || '')) { delete body.response_format; data = await aliPost(body, 'grammar'); } else throw e; }
      return Object.assign(gParse(aiText(data)), { by:'qwen' });
    }
    throw new Error('No AI key is saved on this device.');
  }


  // ---------- Say it for real / Take a role / Say the sentence: the AI's second opinion (4 Dec) ----------
  // speakcheck.js only compares characters with the line, so a right sentence said another way came out wrong. When it does not say Right
  // and an AI is set up (own key or the shared AI), the AI judges what was heard: pass upgrades it to Right ("said a different way"), close can
  // upgrade a Not quite, fix keeps the plain result but says why. It never makes a result worse.
  const SAY_SYSTEM = [
    'A learner of Mandarin (HSK 1 to 6) was asked to say a line out loud in Chinese. Reply with JSON only.',
    'You get the English meaning of the line (one or two lines when the learner could choose), the model Chinese for each, sometimes what the other person had just said, and what a speech recogniser wrote down for what the learner said.',
    'The recogniser may slip: characters that sound the same (他/她, 的/得, 在/再), missing or wrong punctuation, digits for numbers. Never count those against the learner.',
    'Judge whether what the learner said is correct, natural Mandarin that says what the English says (and fits what the other person said, if given). It does NOT have to match the model: other wording, a synonym, a different but correct word order, adding or leaving out a polite word (请, 一下, 吧) or a subject that Chinese can drop are all fine.',
    'If a required word is given, the sentence must use that word.',
    '"pass": correct and means the same. "close": understandable and mostly right, but one word is wrong or missing, or there is one grammar slip. "fix": a different meaning, wrong grammar that changes or blocks the meaning, or most of it missing.',
    'Do not be generous when a key word changes the meaning: 买 for 卖, 去 for 来, a missing 不 or 没, a statement for a question, the wrong time or number.',
    'Format: {"verdict":"pass" or "close" or "fix","line":1 or 2 (which line it says),"reason":"one short sentence in plain English. For pass, say briefly how it differs from the model, or an empty string if it does not. For close or fix, say what was wrong without just repeating the model."}'
  ].join('\n');
  async function sayAiCheck(c, heard) {
    if (typeof window.SHANLU_SAYAI_FAKE === 'function') return window.SHANLU_SAYAI_FAKE(c, heard);   // tests
    const lines = c.targets.map((t, i) => (c.targets.length > 1 ? 'Line ' + (i + 1) + ': ' : '') + 'English: ' + t.en + '\n' + (c.targets.length > 1 ? 'Model ' + (i + 1) + ': ' : 'Model: ') + t.zh).join('\n');
    const user = (c.prev ? 'The other person had just said: ' + c.prev + '\n' : '') + lines + (c.need ? '\nRequired word: ' + c.need : '') + '\nThe recogniser heard: ' + heard;
    let text = '';
    if (AICFG.key) {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 20000);
      let res;
      try {
        res = await fetch('https://api.anthropic.com/v1/messages', { method:'POST', signal:ctl.signal,
          headers:{ 'x-api-key':AICFG.key, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true', 'content-type':'application/json' },
          body:JSON.stringify({ model:'claude-sonnet-5-5', max_tokens:200, system:SAY_SYSTEM, messages:[{ role:'user', content:user }] }) });
      } catch (e) { throw new Error('could not reach the AI'); } finally { clearTimeout(tm); }
      if (!res.ok) throw new Error('the AI service answered ' + res.status);
      const d = await res.json(); text = (d.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    } else if (aliUsable()) {
      const body = { model:'qwen-plus', max_tokens:200, messages:[{ role:'system', content:SAY_SYSTEM }, { role:'user', content:user }], response_format:{ type:'json_object' } };
      let data;
      try { data = await aliPost(body, 'grammar'); }
      catch (e) { if (e.status === 400 && /response_format|json/i.test(e.detail || '')) { delete body.response_format; data = await aliPost(body, 'grammar'); } else throw e; }
      text = aiText(data);
    } else throw new Error('no AI is set up');
    const i = text.indexOf('{'), j = text.lastIndexOf('}');
    if (i < 0 || j <= i) throw new Error('the reply was not in the expected format');
    const o = JSON.parse(text.slice(i, j + 1));
    const v = ['pass', 'close', 'fix'].indexOf(o.verdict) >= 0 ? o.verdict : 'fix';
    return { verdict:v, line:o.line === 2 ? 2 : 1, reason:typeof o.reason === 'string' ? o.reason.slice(0, 240) : '' };
  }

  // ---------- P2 Fluency sprint (6 Dec): one topic, said three times in 90, 60 and 45 seconds ----------
  // The rounds are recorded and written down by the recogniser (Qwen through the shared AI or an own key, cut into pieces of at most 25 s in
  // pauses, ShanluSpeak.cuts; else the browser's own); the counts are Chinese characters a minute and different words (ShanluSpeak.counts).
  // After the third round the AI gives one short note. History: person pref sprint = { runs:[{ d, t, c:[cpm x3], w:[words x3] }] (last 60), best }.
  const SPRINT_SECS = [90, 60, 45];
  // P1+P2 (6 Dec): a finale warm-up is a one-round sprint (spr.fin = unit id) on the finale's situation, then straight into the finale
  const FIN_WARM_SECS = 60;
  const sprMax = (p) => p && p.fin ? 1 : 3;
  const sprSecs = (p, r) => p && p.fin ? FIN_WARM_SECS : SPRINT_SECS[Math.min(r, 2)];
  const SPEAK_TURN = 1;   // shifts which kind of speaking a day gets (speakPick); with 1, 29 Dec 2026 is a role-play
  const SPRINT_TOPICS = [
    { id:'weekend', lv:1, en:'Your weekend', ideas:['Where did you go?', 'Who were you with?', 'What did you eat?'] },
    { id:'family', lv:1, en:'Your family', ideas:['Who is in your family?', 'What do they do?', 'Where do they live?'] },
    { id:'food', lv:1, en:'Food you like', ideas:['What do you like to eat?', 'What do you cook?', 'What don\'t you like?'] },
    { id:'today', lv:1, en:'Your day today', ideas:['When did you get up?', 'What did you do?', 'What will you do tonight?'] },
    { id:'home', lv:1, en:'Your home', ideas:['Where is it?', 'How many rooms?', 'What do you like about it?'] },
    { id:'work', lv:1, en:'Your work or studies', ideas:['What do you do?', 'Where?', 'Do you like it?'] },
    { id:'friend', lv:2, en:'A good friend', ideas:['How did you meet?', 'What are they like?', 'What do you do together?'] },
    { id:'shop', lv:2, en:'Shopping', ideas:['Where do you shop?', 'What did you buy last?', 'Online or in a shop?'] },
    { id:'weather', lv:2, en:'Weather and seasons', ideas:['What is the weather like now?', 'Your favourite season?', 'What do you do when it rains?'] },
    { id:'hobby', lv:2, en:'Your hobbies', ideas:['What do you do in your free time?', 'Since when?', 'How often?'] },
    { id:'phone', lv:2, en:'Your phone', ideas:['What do you use it for?', 'How many hours a day?', 'Which apps?'] },
    { id:'trip', lv:3, en:'A trip you took', ideas:['Where and when?', 'How did you get there?', 'What was the best part?'] },
    { id:'morning', lv:3, en:'Your morning routine', ideas:['What do you do first?', 'Breakfast?', 'How do you get to work?'] },
    { id:'show', lv:3, en:'A film or show you like', ideas:['What is it about?', 'Why do you like it?', 'Who would you recommend it to?'] },
    { id:'city', lv:3, en:'Your city', ideas:['What is it known for?', 'Good and bad points?', 'Where would you take a visitor?'] },
    { id:'chinese', lv:3, en:'Learning Chinese', ideas:['Why are you learning it?', 'What is hard?', 'What helps you most?'] },
    { id:'plans', lv:3, en:'Plans for next week', ideas:['What are you going to do?', 'With whom?', 'What are you looking forward to?'] },
    { id:'sport', lv:3, en:'Sport and exercise', ideas:['What do you play or do?', 'How often?', 'Is it good for you?'] },
    { id:'problem', lv:4, en:'A problem you solved', ideas:['What happened?', 'What did you do?', 'What did you learn?'] },
    { id:'change', lv:4, en:'Something you want to change in your life', ideas:['What is it?', 'Why?', 'What is your first step?'] },
    { id:'tech', lv:4, en:'Technology in daily life', ideas:['What do you use every day?', 'Good sides?', 'Bad sides?'] },
    { id:'memory', lv:4, en:'A day you will never forget', ideas:['When was it?', 'What happened?', 'How did you feel?'] },
    { id:'country', lv:5, en:'City or countryside?', ideas:['Where would you rather live?', 'Why?', 'What would you miss?'] },
    { id:'advice', lv:5, en:'Advice for a new learner of Chinese', ideas:['What should they do first?', 'What should they avoid?', 'How much time a day?'] },
    { id:'aiwork', lv:6, en:'AI and your work', ideas:['What could it do for you?', 'What can\'t it do?', 'Are you worried?'] },
    { id:'success', lv:6, en:'What success means to you', ideas:['Whom do you admire?', 'Is money part of it?', 'Has your view changed?'] },
    { id:'tradition', lv:6, en:'A tradition worth keeping', ideas:['What is it?', 'Where does it come from?', 'How can it stay alive?'] },
    { id:'news', lv:6, en:'Something in the news', ideas:['What happened?', 'Why does it matter?', 'What do you think will happen next?'] },
    { id:'decision', lv:6, en:'A hard decision', ideas:['What were your choices?', 'What made you decide?', 'Would you do it again?'] }
  ];
  const SPRINT_SYSTEM = [
    'A learner of Mandarin (HSK 1 to 6) did a fluency exercise: they talked about one topic three times, for 90, 60 and 45 seconds. You get the topic and what a speech recogniser wrote down for each round.',
    'The recogniser may slip (characters that sound the same, missing punctuation): never count those against the learner.',
    'Give ONE short note that would help most next time: a mistake they repeated, a more natural way to say something they said, or a word or pattern that would let them say more. Include one short Chinese example with pinyin. Be honest and specific; no general praise.',
    'Reply with JSON only: {"note":"one or two sentences in plain English, with the Chinese example"}'
  ].join('\n');
  async function sprintNoteAI(topic, texts) {
    const user = 'Topic: ' + topic + '\n' + texts.map((t, i) => 'Round ' + (i + 1) + ' (' + SPRINT_SECS[i] + ' s): ' + (t || '(nothing heard)')).join('\n');
    let text = '';
    if (AICFG.key) {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 25000);
      let res;
      try {
        res = await fetch('https://api.anthropic.com/v1/messages', { method:'POST', signal:ctl.signal,
          headers:{ 'x-api-key':AICFG.key, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true', 'content-type':'application/json' },
          body:JSON.stringify({ model:'claude-sonnet-5-5', max_tokens:250, system:SPRINT_SYSTEM, messages:[{ role:'user', content:user }] }) });
      } catch (e) { throw new Error('could not reach the AI'); } finally { clearTimeout(tm); }
      if (!res.ok) throw new Error('the AI service answered ' + res.status);
      const d = await res.json(); text = (d.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    } else if (aliUsable()) {
      const body = { model:'qwen-plus', max_tokens:250, messages:[{ role:'system', content:SPRINT_SYSTEM }, { role:'user', content:user }], response_format:{ type:'json_object' } };
      let data;
      try { data = await aliPost(body, 'chat'); }
      catch (e) { if (e.status === 400 && /response_format|json/i.test(e.detail || '')) { delete body.response_format; data = await aliPost(body, 'chat'); } else throw e; }
      text = aiText(data);
    } else throw new Error('no AI is set up');
    const i = text.indexOf('{'), j = text.lastIndexOf('}');
    if (i < 0 || j <= i) throw new Error('the reply was not in the expected format');
    const o = JSON.parse(text.slice(i, j + 1));
    return typeof o.note === 'string' ? o.note.slice(0, 400) : '';
  }
  // one JSON answer from the AI (own Claude key, else the shared AI as `feature`); throws on failure
  async function aiJson(system, user, maxTokens, feature) {
    user = bareZh(user);   // (a second reading's word key never goes to an AI)
    let text = '';
    if (AICFG.key) {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 25000);
      let res;
      try {
        res = await fetch('https://api.anthropic.com/v1/messages', { method:'POST', signal:ctl.signal,
          headers:{ 'x-api-key':AICFG.key, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true', 'content-type':'application/json' },
          body:JSON.stringify({ model:'claude-sonnet-5-5', max_tokens:maxTokens, system, messages:[{ role:'user', content:user }] }) });
      } catch (e) { throw new Error('could not reach the AI'); } finally { clearTimeout(tm); }
      if (!res.ok) throw new Error('the AI service answered ' + res.status);
      const d = await res.json(); text = (d.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    } else if (aliUsable()) {
      const body = { model:'qwen-plus', max_tokens:maxTokens, messages:[{ role:'system', content:system }, { role:'user', content:user }], response_format:{ type:'json_object' } };
      let data;
      try { data = await aliPost(body, feature || 'chat'); }
      catch (e) { if (e.status === 400 && /response_format|json/i.test(e.detail || '')) { delete body.response_format; data = await aliPost(body, feature || 'chat'); } else throw e; }
      text = aiText(data);
    } else throw new Error('no AI is set up');
    const i = text.indexOf('{'), j = text.lastIndexOf('}');
    if (i < 0 || j <= i) throw new Error('the reply was not in the expected format');
    return JSON.parse(text.slice(i, j + 1));
  }
  // ---- Free writing in the HSK 4 and HSK 5 mock exams (W3/W4, 10 Dec): marked by an AI, counted toward the pass ----
  // The AI only finds the evidence (mistakes, quoted from the learner's text, and two judgements); the app works out the points, so the same
  // mistakes always cost the same. A mistake whose quote is not in the learner's text is dropped (no points lost for something not written).
  // Model: DeepSeek V4 Pro with thinking (through the shared AI as feature 'grade', or an own Alibaba key); with an own Claude key, Sonnet.
  // A Worker older than 10 Dec refuses 'grade': then qwen-plus marks it as 'grammar'.
  const GRADE_MODEL = 'deepseek-v4-pro';
  async function gradeJson(system, user) {
    if (typeof window.SHANLU_GRADE_FAKE === 'function') return window.SHANLU_GRADE_FAKE(system, user);   // tests
    user = bareZh(user);
    const pick = (text) => { const i = text.indexOf('{'), j = text.lastIndexOf('}'); if (i < 0 || j <= i) throw new Error('the marking came back in the wrong format'); return JSON.parse(text.slice(i, j + 1)); };
    if (AICFG.key && aiProviderNow() !== 'alibaba') {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 120000);
      let res;
      try {
        res = await fetch('https://api.anthropic.com/v1/messages', { method:'POST', signal:ctl.signal,
          headers:{ 'x-api-key':AICFG.key, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true', 'content-type':'application/json' },
          body:JSON.stringify({ model:'claude-sonnet-5-5', max_tokens:2500, system, messages:[{ role:'user', content:user }] }) });
      } catch (e) { throw new Error('could not reach the AI'); } finally { clearTimeout(tm); }
      if (!res.ok) throw new Error('the AI service answered ' + res.status);
      const d = await res.json(); return pick((d.content || []).filter(b => b.type === 'text').map(b => b.text).join(''));
    }
    if (!aliUsable()) throw new Error('no AI is set up');
    const body = { model:GRADE_MODEL, enable_thinking:true, max_tokens:6000, messages:[{ role:'system', content:system }, { role:'user', content:user }] };
    const quick = () => aiJson(system, user, 2500, 'grammar');   // qwen-plus, when DeepSeek cannot be used
    if (aliOwn()) {
      try { return pick(aiText(await aliPost(body, 'grade'))); }
      catch (e) { if (e.status === 400 || e.status === 404) return quick(); throw e; }
    }
    let r;
    try { r = await FR.aiChat('grade', body); }
    catch (e) { if (e && (e.code === 'bad_model' || e.code === 'bad_request')) return quick(); throw relayError(e); }
    relayUsed(r.ai);
    return pick(aiText(r.data));
  }
  const FW = window.ShanluFW;   // fwmark.js: the marking prompts and the points (shared with tools/grade-check.js, which runs them on the real AI)
  const { hanCount, fwNorm, fwErrors, scoreSentence, scoreLong } = FW;
  async function gradeSentences(qs, texts) { const p = FW.sentPrompt(qs, texts); return FW.sentItems(await gradeJson(p.system, p.user), qs); }
  async function gradeLong(q, text, lv) { const p = FW.longPrompt(q, text, lv); return gradeJson(p.system, p.user); }
  // P1 goal check (6 Dec, second fix): a separate short check over the whole chat decides the goals. It must name the learner's line and
  // quote the words that do the goal; the app then checks the quote really is in that line (no credit for Mingming's lines, a bare 对 / 好,
  // or a line copied from the hint). The chat reply's own "used" is no longer trusted: it ticked goals Alvin never said.
  const FIN_JUDGE_SYSTEM = [
    'You check a short Mandarin role-play. Lines are numbered; N = the native speaker, L = the learner, H = the learner repeating a hint (H lines never count). The learner has three goals.',
    'A goal counts only when ONE learner line (L) itself clearly does what the goal says, in Chinese, with the meaning there. Small grammar or word mistakes, and recogniser slips (characters that sound the same), are fine.',
    'These do NOT count: the native speaker doing it; a bare yes / no / 好 / 对 / 是 answer to the native speaker\'s question; English or pinyin; only hinting at it. A goal that names a thing (a price, a number, a time, a name, a place, a reason, a pattern such as 把) needs that thing actually in the learner\'s line.',
    '我不知道 / I do not know, 没关系, 谢谢, 好的 (however often repeated) and echoing the native speaker\'s words back without adding anything do NOT do any goal. The quote must itself contain the words that do the goal: for "at least" or "all" a word like 至少 / 都 / 所有; for "because" 因为; for a number, age or amount the number itself.',
    'When unsure, leave the goal out.',
    'Reply with JSON only: {"done":[{"goal":<1, 2 or 3>,"line":<the line number>,"quote":"<the exact words from that line that do it>"}]}, an empty list if none.'
  ].join('\n');
  // What the app checks itself, whatever the judge says (7 Dec, after the real-AI check: 我不知道 ticked "Say a number or an age" and 好的好的
  // ticked "Say you will take it or not"): a quote that is only filler (好 / 对 / 是 / 嗯 / 谢谢 / 我不知道 …) never counts, and a goal about a
  // number, an age, an amount or a fraction needs a number in the quote.
  const BARE_PHRASES = /不知道|没关系|不客气|谢谢|好的|可以|没问题|当然|是的|对的|好吧/g, BARE_CHARS = /[好对是嗯啊吧呢了哦噢行我也的呀嘛]/g;
  const bareQuote = (q) => !String(q || '').replace(BARE_PHRASES, '').replace(BARE_CHARS, '');
  const GOAL_NUM = /\b(how many|a number|an age|how heavy|how much it weighs|a fraction|percentage)\b/i;
  const HAS_NUM = /[0-9一二两三四五六七八九十百千万几半%％]|分之/;
  const quoteOk = (goal, q) => !bareQuote(q) && (!GOAL_NUM.test(goal) || HAS_NUM.test(q));
  const finNorm = (t) => String(t || '').replace(/[^一-鿿0-9a-zA-Z]/g, '');
  // lines: [{me, hint, zh}] in order. Returns [{goal (1-3), at (index into lines)}], only where the quote is in a learner line.
  async function finJudgeAI(goals, lines) {
    let out;
    if (typeof window.SHANLU_FIN_JUDGE === 'function') out = await window.SHANLU_FIN_JUDGE(goals, lines);   // tests
    else {
      const user = 'Goals:\n' + goals.map((g, i) => (i + 1) + '. ' + g).join('\n') + '\n\nThe chat:\n' + lines.map((l, i) => (i + 1) + ' ' + (l.hint ? 'H' : l.me ? 'L' : 'N') + ': ' + l.zh).join('\n');
      const o = await aiJson(FIN_JUDGE_SYSTEM, user, 220, 'grammar');
      out = Array.isArray(o.done) ? o.done : [];
    }
    const res = [];
    (out || []).forEach(x => {
      // (tests may give a bare goal number: it means the newest line, when that is a learner line)
      const obj = typeof x === 'object' && x;
      const g = parseInt(obj ? x.goal : x, 10);
      const at = obj ? parseInt(x.line, 10) - 1 : lines.length - 1;
      const l = lines[at];
      if (!(g >= 1 && g <= 3) || !l || !l.me || l.hint) return;
      const q = finNorm(obj ? x.quote : l.zh);
      if (obj && (q.length < 2 || finNorm(l.zh).indexOf(q) < 0)) return;
      if (!quoteOk(goals[g - 1] || '', q)) return;
      res.push({ goal:g, at });
    });
    return res;
  }

  // Chat missions (S3), second version (7 Dec, after the real-AI check): the chat reply's own "used" missed grammar points the learner said
  // (只会, 七点做早餐) and the browser pattern missed a few right uses (time and place before the verb). Now a separate short check, like the finale
  // judge, looks at the learner's latest line beside each reply. It must quote the words that use the point, and the app checks the quote is in
  // that line. Words still tick by themselves (the word is in what you said, and the correction kept it).
  const MIS_JUDGE_SYSTEM = [
    'You check one line a learner of Mandarin said in a conversation. You get the grammar points the learner is practising (numbered, each with an example) and the line before it from the native speaker for context.',
    'A point counts only when the learner\'s line itself uses that grammar point correctly, with its meaning (small mistakes elsewhere in the line are fine). Characters that only look like the point do not count: 常 inside 非常 is not 常 "often", 要 in 要不 is not 要 "want", a pattern word that the native speaker said and the learner did not repeat does not count.',
    'When unsure, leave it out.',
    'Reply with JSON only: {"done":[{"point":<1 or 2>,"quote":"<the exact words from the learner\'s line that use it>"}]}, an empty list if none.'
  ].join('\n');
  // points: [{t, ex}] (the open ones keep their number: 1 or 2), prev: Mingming's line before, line: the learner's line. Returns [point numbers].
  async function misJudgeAI(points, prev, line) {
    let out;
    if (typeof window.SHANLU_MIS_JUDGE === 'function') out = await window.SHANLU_MIS_JUDGE(points, line);   // tests: [{point, quote}] or bare numbers (= the whole line)
    else {
      const user = 'Grammar points:\n' + points.map(p => p.n + '. ' + p.t + ' (example: ' + p.ex + ')').join('\n') + '\n\nNative speaker: ' + (prev || '(none)') + '\nLearner: ' + line;
      const o = await aiJson(MIS_JUDGE_SYSTEM, user, 160, 'grammar');
      out = Array.isArray(o.done) ? o.done : [];
    }
    const res = [];
    (out || []).forEach(x => {
      const obj = typeof x === 'object' && x; const n = parseInt(obj ? x.point : x, 10);
      if (!points.some(p => p.n === n) || res.indexOf(n) >= 0) return;
      const q = finNorm(obj ? x.quote : line);
      if (q.length < 1 || finNorm(line).indexOf(q) < 0 || bareQuote(q)) return;
      res.push(n);
    });
    return res;
  }

  // ---------- Listening lab, Meaning: hear a clip, say what it means in English, the AI checks it ----------
  const M_SYSTEM = [
    'A learner of Mandarin (HSK 1 to 6) heard a short Chinese sentence and typed what they think it means in English. Reply with JSON only.',
    'You are given the Chinese, its pinyin, one model English translation, and the learner\'s answer.',
    'Judge only whether the learner\'s English carries the meaning of the Chinese. The wording does not have to match the model: synonyms, contractions, missing articles, spelling slips and other natural phrasings are fine, and so is a different tense where the Chinese does not show tense.',
    '"pass": the meaning is right, even if worded differently. "close": the main idea is right but one part is missing or slightly off (for example a detail such as the time, the number, who does it, or a small word like 吗 that makes it a question). "fix": the meaning is wrong, or most of it is missing.',
    'Do not be generous when a key word is wrong: "drink" for "eat", "tomorrow" for "yesterday", "I" for "you", a statement for a question, or a missing 不 or 没 all change the meaning.',
    'Format: {"verdict":"pass" or "close" or "fix","reason":"one short sentence in plain English. For close or fix, say what part to look at again, without just repeating the model answer. For pass, an empty string."}'
  ].join('\n');
  const mParse = (text) => {
    const i = text.indexOf('{'), j = text.lastIndexOf('}');
    if (i < 0 || j <= i) throw new Error('The reply was not in the expected format.');
    const o = JSON.parse(text.slice(i, j + 1)); const v = String(o.verdict || '').toLowerCase();
    if (v !== 'pass' && v !== 'close' && v !== 'fix') throw new Error('The reply was not in the expected format.');
    return { verdict:v, reason:String(o.reason || '') };
  };
  const mNorm = (t) => String(t || '').toLowerCase().replace(/[’']/g, '\'').replace(/\b(i|you|he|she|we|they|it|that|what|there|who|where|how|let)'(m|re|s|ll|ve|d)\b/g, (m0, a, b) => a + ' ' + ({ m:'am', re:'are', s:'is', ll:'will', ve:'have', d:'would' })[b]).replace(/\b(don|doesn|didn|isn|aren|can|won)'t\b/g, (m0, a) => (a === 'can' ? 'cannot' : a === 'won' ? 'will not' : a + ' not')).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  // the learner wrote the model answer, give or take punctuation, capitals and contractions: right, no AI needed
  const meanLocal = (clip, text) => (mNorm(text) && mNorm(text) === mNorm(clip.en) ? { verdict:'pass', reason:'' } : null);
  // Claude Haiku when an Anthropic key is saved; Qwen when only an Alibaba key is
  async function mAiCheck(clip, text) {
    const user = 'Chinese: ' + clip.zh + '\nPinyin: ' + clip.py + '\nModel English: ' + clip.en + '\nLearner\'s English: ' + text;
    if (AICFG.key) {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 30000);
      let res;
      try {
        res = await fetch('https://api.anthropic.com/v1/messages', { method:'POST', signal:ctl.signal,
          headers:{ 'x-api-key':AICFG.key, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true', 'content-type':'application/json' },
          body:JSON.stringify({ model:'claude-haiku-5-5', max_tokens:200, system:M_SYSTEM, messages:[{ role:'user', content:user }] }) });
      } catch (e) { throw new Error('Could not reach the AI service. Check your connection.'); } finally { clearTimeout(tm); }
      if (res.status === 401) throw new Error('The API key was rejected. Check it in Settings.');
      if (res.status === 429) throw new Error('Too many requests right now. Wait a moment.');
      if (!res.ok) throw new Error('The AI service had a problem (' + res.status + ').');
      const d = await res.json();
      return Object.assign(mParse((d.content || []).filter(b => b.type === 'text').map(b => b.text).join('')), { by:'Claude' });
    }
    if (aliUsable()) {
      const body = { model:'qwen-plus', max_tokens:200, messages:[{ role:'system', content:M_SYSTEM }, { role:'user', content:user }], response_format:{ type:'json_object' } };
      let data;
      try { data = await aliPost(body, 'meaning'); }
      catch (e) { if (e.status === 400 && /response_format|json/i.test(e.detail || '')) { delete body.response_format; data = await aliPost(body, 'meaning'); } else throw e; }
      return Object.assign(mParse(aiText(data)), { by:'Qwen' });
    }
    throw new Error('No AI key is saved on this device.');
  }

  function buildTest(S) {
    const pool = BANK_KEYS.filter(zh => DIMS.some(k => S.ws[zh][k].s > 0));
    if (pool.length < 3) return [];
    const n = Math.min(10, Math.max(5, pool.length));
    const ranked = pool.map(zh => ({ zh, r:winfo(S.ws[zh], 0).recallN + Math.random() * 25 })).sort((a, b) => a.r - b.r).map(x => x.zh);
    const picks = [];
    for (let i = 0; i < n; i++) picks.push(ranked[i % ranked.length]);
    const kinds = ['mc', 'listen', 'type', 'cloze', 'order'];
    const offset = Math.floor(Math.random() * kinds.length);
    return picks.map((zh, i) => {
      const kind = kinds[(i + offset) % kinds.length];
      const ex = kind === 'cloze' ? pickEx(zh, e => gapOk(e, zh))
        : kind === 'order' ? pickEx(zh, e => e.toks.length >= 3 && e.toks.length <= 8) : pickEx(zh);
      if (kind === 'listen') return qHearWord(zh, ex);
      if (kind === 'type') return qTypePinyin(zh, ex);
      if (kind === 'cloze' && gapOk(ex, zh)) return { type:'cloze', kicker:'Fill it', prompt:'Type the missing word', big:ex.zh.replace(bareZh(zh), '___'), sub:ex.en, placeholder:'Hanzi, or pinyin with tones', exp:{ zh, py:BANK[zh].py }, accepts:pinyinAccepts(BANK[zh].py, zh), cl:ex.cl || [], reveal:zh + ' · ' + BANK[zh].py, explain:ex.py + ' (' + TYPE_HELP + ')', word:zh, dim:'prod' };
      if (kind === 'order' && ex.toks.length >= 3 && ex.toks.length <= 8) return orderQ(ex.toks, { kicker:'Build it', prompt:'Put the words in order: ' + ex.en, reveal:ex.zh, explain:ex.py });
      return qMeaning(zh);
    });
  }

  // ---------- talking with an AI (bring-your-own-key, straight from the browser) ----------
  // every word the conversation may use: this level's words, plus the earlier levels' words (at HSK 2 that is HSK 1 too)
  const KB = {};
  for (let n = 1; n < (ALL ? TOPL : LV); n++) levelWords(n).forEach(w => { if (!w.rd2) KB[w.zh] = { py:w.py, en:w.en }; });
  WORDS.forEach(w => { if (!w.rd2) KB[w.zh] = { py:w.py, en:w.en }; });   // (a second-reading card is the same characters as its twin)
  const CHAR_GLOSS = window.CHAR_GLOSSES || {};
  const KB_KEYS = Object.keys(KB);
  const CHARSET = {};
  KB_KEYS.forEach(k => k.split('').forEach(ch => { CHARSET[ch] = true; }));
  // words of the next level (the 2025 syllabus) the conversation may use as a one-level-up preview; pinyin is checked in tools/build-preview.py
  const PV = window['HSK' + ((ALL ? TOPL : LV) + 1) + '_PREVIEW'] || {};   // the next level's words, shown with pinyin and English when used
  // the other spelling of a 儿 word (the 儿 form when the site shows plain forms, or the reverse) is fine too: the model may use either
  const ERH_ALT = {};
  if (window.HSK1_ERHUA) window.HSK1_ERHUA.pairs.forEach(pr => { [[pr.official, pr.officialPy], [pr.plain, pr.plainPy]].forEach(x => { if (!KB[x[0]] && x[1]) ERH_ALT[x[0]] = x[1]; }); });
  const MAXW = Math.max(KB_KEYS.reduce((n, k) => Math.max(n, k.length), 1), Object.keys(PV).reduce((n, k) => Math.max(n, k.length), 1), Object.keys(ERH_ALT).reduce((n, k) => Math.max(n, k.length), 1));
  // split a Chinese reply into known words, so pinyin comes from our own checked word list and outside words can be flagged
  const FILLER = { '嗯':'èn', '哦':'ò', '哎':'āi', '哈':'hā', '呀':'ya', '喂':'wèi' };
  const LEX = window.SHANLU_LEXICON || {};   // words written solid that are not on the HSK lists (每天, 前边 ...): spaced and spelt as one word
  const segHsk = (text) => {
    const out = [];
    for (let i = 0; i < text.length;) {
      let hit = null;
      for (let n = Math.min(MAXW, text.length - i); n >= 1; n--) { const w = text.substr(i, n); if (KB[w] || ERH_ALT[w] || PV[w]) { hit = w; break; } }
      let lx = ''; for (let n = Math.min(4, text.length - i); n >= 2; n--) { const w = text.substr(i, n); if (LEX[w]) { lx = w; break; } }
      if (lx && (!hit || lx.length > hit.length)) { out.push({ t:lx, py:LEX[lx], cjk:true, ok:true }); i += lx.length; continue; }   // a solid word: one unit, nothing to flag (its characters are on the lists)
      if (hit && !KB[hit] && ERH_ALT[hit]) { out.push({ t:hit, py:ERH_ALT[hit], cjk:true, ok:true }); i += hit.length; continue; }
      if (hit && KB[hit]) { out.push({ t:hit, py:KB[hit].py.split('/')[0].trim(), cjk:true, ok:true }); i += hit.length; continue; }
      if (hit) { out.push({ t:hit, py:PV[hit][0], en:PV[hit][1], cjk:true, ok:true, pv:true }); i += hit.length; continue; }
      const ch = text[i]; const cjk = /[\u4e00-\u9fff]/.test(ch);
      if (FILLER[ch] && !CHARSET[ch]) { out.push({ t:ch, py:FILLER[ch], cjk:true, ok:true }); i++; continue; }   // spoken fillers: not vocabulary, but nothing to flag
      out.push({ t:ch, py:'', cjk, ok:!cjk || !!CHARSET[ch] });
      i++;
    }
    return out;
  };
  // every toneless pinyin syllable (v = ü): used to split a run-on typed answer such as babarangwomaiyao into syllables before the AI reads it
  const PY_SYL = new Set((
    'a ai an ang ao ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu ca cai can cang cao ce cen ceng cha chai chan chang chao che ' +
    'chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo da dai dan dang dao de dei den deng di ' +
    'dia dian diao die ding diu dong dou du duan dui dun duo e ei en eng er fa fan fang fei fen feng fiao fo fou fu ga gai gan gang gao ge gei ' +
    'gen geng gong gou gu gua guai guan guang gui gun guo ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo ji jia ' +
    'jian jiang jiao jie jin jing jiong jiu ju juan jue jun ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo la ' +
    'lai lan lang lao le lei len leng li lia lian liang liao lie lin ling liu long lou lu luan lun luo lv lve ma mai man mang mao me mei men meng ' +
    'mi mian miao mie min ming miu mo mou mu na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nun nuo nv ' +
    'nve o ou pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun ' +
    'ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng ' +
    'shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo ta tai tan tang tao te tei teng ti tian tiao tie ting ' +
    'tong tou tu tuan tui tun tuo wa wai wan wang wei wen weng wo wu xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun ya yan yang ' +
    'yao ye yi yin ying yong you yu yuan yue yun za zai zan zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou ' +
    'zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo').split(' '));
  const pyBase = (ch) => /[üǖǘǚǜÜ]/.test(ch) ? 'v' : ch.normalize('NFD')[0].toLowerCase();
  const pySplit = (text) => String(text || '').split(/([^A-Za-züÜāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+)/).map(chunk => {
    if (!/^[A-Za-züÜāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+$/.test(chunk)) return chunk;
    const b = Array.from(chunk).map(pyBase).join(''), n = b.length; if (n < 2) return chunk;
    const best = new Array(n + 1).fill(null); best[0] = { c:0, from:-1 };
    for (let i = 1; i <= n; i++) for (let j = Math.max(0, i - 6); j < i; j++) {
      if (!best[j] || !PY_SYL.has(b.slice(j, i))) continue;
      const c = best[j].c + 1;
      if (!best[i] || c < best[i].c || (c === best[i].c && j < best[i].from)) best[i] = { c, from:j };   // fewest syllables; on a tie, the longer last syllable
    }
    if (!best[n]) return chunk;
    const cuts = []; for (let i = n; i > 0; i = best[i].from) cuts.unshift(i);
    const chars = Array.from(chunk); let prev = 0; const out = [];
    cuts.forEach(e => { out.push(chars.slice(prev, e).join('')); prev = e; });
    return out.join(' ');
  }).join('').replace(/\s+/g, ' ').trim();
  const aiPinyin = (toks) => {
    if (toks.some(t => t.cjk && !t.py)) return '';
    const line = toks.map(t => (t.cjk ? t.py : t.t.replace('。', '.').replace('，', ',').replace('？', '?').replace('！', '!'))).join(' ').replace(/ ([,.?!])/g, '$1').replace(/\s+/g, ' ').trim();
    return line.replace(/(^|[.?!] )([a-zà-ž])/g, (m, p, c) => p + c.toUpperCase());
  };
  // HSK 2 words in a line (shown with pinyin and English so a preview word is never a mystery)
  const aiPreview = (toks) => { const seen = {}; const out = []; toks.forEach(t => { if (t.pv && !seen[t.t]) { seen[t.t] = true; out.push({ t:t.t, py:t.py, en:t.en }); } }); return out; };
  const aiOutside = (toks) => { const seen = {}; const out = []; toks.forEach(t => { if (t.cjk && !t.ok && !seen[t.t]) { seen[t.t] = true; out.push(t.t); } }); return out; };
  // The recogniser offers several guesses for what it heard. Prefer the one made only of HSK 1 characters and closest to the suggested
  // reply (if one is showing); otherwise keep its own first choice. The other guesses are returned so they can be offered.
  const lcsRatio = (a, b) => {
    const x = Array.from(a), y = Array.from(b); if (!x.length || !y.length) return 0;
    const m = Array.from({ length:x.length + 1 }, () => new Array(y.length + 1).fill(0));
    for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++) m[i][j] = x[i - 1] === y[j - 1] ? m[i - 1][j - 1] + 1 : Math.max(m[i - 1][j], m[i][j - 1]);
    return m[x.length][y.length] / Math.max(x.length, y.length);
  };
  const aiBestGuess = (res, hint) => {
    const cands = [];
    for (let i = 0; i < res.length; i++) { const t = String(res[i].transcript || '').trim(); if (t && !cands.some(c => c.text === t)) cands.push({ text:t, conf:res[i].confidence || 0, rank:i }); }
    if (!cands.length) return { text:'', others:[] };
    const plain = (t) => t.replace(/[\s，。？！、,.?!]/g, '');
    cands.forEach(c => {
      const chars = Array.from(plain(c.text)); const cjk = chars.filter(ch => /[\u4e00-\u9fff]/.test(ch));
      const vocab = cjk.length ? cjk.filter(ch => CHARSET[ch]).length / cjk.length : 0;
      c.score = (c.rank === 0 ? 0.25 : 0) + vocab + (hint ? lcsRatio(plain(hint), plain(c.text)) : 0) + 0.3 * c.conf;
    });
    const best = cands.reduce((a, b) => (b.score > a.score + 0.15 ? b : a), cands[0]);
    return { text:best.text, others:cands.filter(c => c !== best).slice(0, 3).map(c => c.text) };
  };
  // Checking a spoken or typed reply against the suggested one. The microphone returns characters, not sounds, so this can only say
  // whether the same characters came back: a wrong tone often turns into a different character, but it is not a pronunciation score.
  const stripTone = (py) => String(py).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const charPy = (ch) => { const t = segHsk(ch)[0]; return t && t.cjk && t.ok && t.py ? t.py : ''; };
  const aiCompare = (sugZh, sugPy, said) => {
    const strip = (x) => Array.from(String(x).replace(/[\s，。？！、,.?!]/g, ''));
    const a = strip(sugZh), b = strip(said);
    const out = { same:a.join('') === b.join(''), sugZh, sugPy, diffs:[], lens:null };
    if (out.same) return out;
    if (a.length === b.length) a.forEach((c, i) => { if (c !== b[i]) { const pe = charPy(c), pg = charPy(b[i]); out.diffs.push({ exp:c, got:b[i], pe, pg, tone:!!(pe && pg && stripTone(pe) === stripTone(pg)) }); } });
    else out.lens = { exp:a.length, got:b.length };
    return out;
  };
  // S3 (4 Dec): a chat can carry a mission, 2 grammar points and 4 words the learner wants to use in their own replies (aiMisPick)
  // ---------- P1 chapter finales and can-do stamps (6 Dec) ----------
  // Each Path unit ends in a short AI role-play (content/finales.tsv -> data/finales.js, English only: the situation, three goals, the can-do).
  // The AI says which goals the learner's own lines achieved ("used": F1-F3); all three earn the unit's can-do stamp (person pref cando =
  // { <unit id>: { t first stamped, d day, n times passed, l last } }, merged per unit in sync.js). It never blocks the Path.
  const FIN_COINS = 30, FIN_AGAIN = 5;
  const finAll = () => window.SHANLU_FINALES || {};
  const finLv = (uid) => +String(uid || '').charAt(1) || 1;
  const finUnitOf = (uid) => { const us = (PATH[finLv(uid)] || {}).units || []; const i = us.findIndex(u => u.id === uid); return i < 0 ? null : { u:us[i], i }; };
  const candoGet = () => { const v = prefGet('cando', {}); return v && typeof v === 'object' ? v : {}; };
  const CD_MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const cdDate = (t) => { const d = new Date(t); return d.getDate() + ' ' + CD_MON[d.getMonth()] + ' ' + d.getFullYear(); };
  const cdTilt = (uid) => { let h = 7; for (const c of String(uid)) h = (h * 31 + c.charCodeAt(0)) % 997; return (h % 15) - 7; };   // each stamp sits at its own small angle
  const aiFinPrompt = (mis) => {
    const lv = finLv(mis.fin); const f = finAll()[mis.fin] || {}; const hit = finUnitOf(mis.fin);
    return 'This chat is a chapter finale: a short role-play that checks what the learner just studied in unit "' + (hit ? hit.u.title : '') + '" of the HSK ' + lv + ' course (can-do: ' + (f.can || '') + '). ' +
      'The learner has to do these three things in their OWN replies: ' + mis.f.map((x, i) => 'F' + (i + 1) + ' = ' + x.t).join('; ') + '. ' +
      'Play the other person naturally and give the learner a fair chance at each goal, one at a time (ask a question or create a moment that invites it). Never list the goals, never say which one to do next, and do not ask a question the learner can answer by copying your words. ' +
      (lv < TOPL ? 'Keep your own Chinese simple, at about HSK ' + lv + ' level. ' : '') +
      (mis.f.some(x => x.ok) ? 'Already done: ' + mis.f.map((x, i) => x.ok ? 'F' + (i + 1) : '').filter(Boolean).join(', ') + '. ' : '') +
      (mis.f.every(x => x.ok) ? 'All three are done: wrap the scene up kindly in a line or two. ' :
        'Still to do: ' + mis.f.map((x, i) => x.ok ? '' : 'F' + (i + 1)).filter(Boolean).join(', ') + '. Steer the conversation so the learner gets a natural chance at the next one still to do; if they try and do not quite manage it, give them another chance a little later. ');
  };
  const aiMisPrompt = (mis) => {
    if (mis && mis.fin) return aiFinPrompt(mis);
    if (!mis || (!mis.g.length && !mis.w.length)) return '';
    const items = mis.g.map((g, i) => 'G' + (i + 1) + ' = the grammar point "' + g.t + '" (for example: ' + g.ex + ')').concat(mis.w.map((w, i) => 'W' + (i + 1) + ' = the word ' + w.zh + ' (' + w.en + ')'));
    const open = mis.g.map((g, i) => (g.ok ? '' : 'G' + (i + 1))).concat(mis.w.map((w, i) => (w.ok ? '' : 'W' + (i + 1)))).filter(Boolean);
    // 7 Dec (real-AI check): she never invited the grammar points, and forced words with odd questions (您有爱人吗？ at a hotel desk)
    return 'Practice mission: the learner wants to use these in their OWN replies during this chat: ' + items.join('; ') + '. ' +
      // one target at a time, each for two replies, grammar points first (second real-AI run: with the whole list she steered to none of the grammar)
      (open.length ? 'Still to use: ' + open.join(', ') + '. Your target now: ' + open[Math.floor((mis.turn || 0) / 2) % open.length] + '. In this reply, ask a question or create a moment that the learner would naturally answer by using it (for a grammar point, ask the kind of question that point answers, so they can say it in their own words). ' : 'All of them are used: just chat. ') +
      'Stay in the setting: only steer when it fits the scene, never ask an odd or personal question just to bring a word in, and when one does not fit, move to the next. Never tell the learner which one to use, never mention the mission, and do not ask a question the learner can answer by just copying your own words.';
  };
  const aiSystem = (scn, mis) => {
    const known = KNOWN_LISTS;   // the lists the learner knows
    const nextN = 'HSK ' + (TOPL + 1);                        // the level the conversation may peek at
    const up = Object.keys(PV).length > 0;
    return [
      'You are Mingming (明明), a friendly Mandarin conversation partner for an adult English-speaking beginner who is studying for HSK ' + TOPL + (TOPL === 1 ? '' : ' (' + listJoin(LV_NAMES.slice(0, -1)) + ' words are known too)') + (up ? ' and is happy to see a little ' + nextN + ' as a preview.' : '.'),
      'Speak Simplified Chinese. Use mainly words from this ' + known + ' word list (plus punctuation and numbers): ' + KB_KEYS.join(' ') + '.',
      up ? 'You may also use a few words from this ' + nextN + ' list as a gentle preview, at most one or two in a reply, when they make the conversation more natural and realistic or let you cover more everyday situations (cafés, travel, directions, hobbies, health, school, work): ' + Object.keys(PV).join(' ') + '. Never use a word that is on neither list.' : 'Never use a word that is not on the list.',
      'If you need a word that is ' + (up ? 'on neither list' : 'not on the list') + ', say it another way with listed words. Never write pinyin in the Chinese. When you say your own name, say 我叫明明 (the standard way to give a name), not 我是明明. ' + LSN_LEVELS[lsnLvl() - 1].spec + ' Ask at most one simple question, so the learner can answer.',
      scn ? 'Role-play setting: ' + scn.title + '. Goals for the learner: ' + scn.goals.join('; ') + '. Stay in this setting and play the other person.' : 'Free chat: pick an everyday topic (food, family, school, weather, plans) and keep it simple.',
      'After each learner message, also judge it. Say "ok" if it is natural and understandable Mandarin. Say "fix" if it has a grammar, word choice or naturalness problem: then give the corrected sentence in Chinese (' + (up ? known + ' words, or a ' + nextN + ' word if it really helps' : known + ' words') + ') and a one-sentence reason in simple English. ' + (up ? 'Using a ' + nextN + ' word is never a mistake. ' : '') + 'Do not nitpick: only fix real problems. If the learner writes English, give "fix" with the Chinese they could say. The learner message may come from speech recognition and contain wrong characters: if it does not make sense, ask them to say it again as the reply.',
      aiMisPrompt(mis),
      'Answer with ONLY a JSON object, no other text: {"reply":{"zh":"<your Chinese>","en":"<English translation>"},"feedback":{"level":"ok"|"fix","better":"<corrected Chinese or empty>","why":"<short English reason or empty>","understood":true|false|null},"remember":["<a short English fact, or leave the list empty>"]' + '}. For the very first message of a conversation, set feedback to {"level":"ok","better":"","why":"","understood":null}.',
      'About "understood": it is about your PREVIOUS reply. Say true if the learner\'s message answers or reacts sensibly to it. Say false if the message shows they misheard or misunderstood it (an answer to a different question, or something unrelated), or if they ask you to repeat it. Say null if there was no previous reply or the learner only greeted you.',
      memOn() ? 'About "remember": if the learner just told you a lasting, everyday fact about themselves (a hobby, a food they like, a pet, a place, a plan, the kind of work they do), put it in "remember" as a short English phrase such as "learner likes hiking". At most one per reply, only what the learner actually said, never anything about health, money, politics, religion, documents or other sensitive matters. Otherwise use an empty list.' : 'Always use an empty list for "remember".',
      memOn() && memFacts().length ? 'Things the learner told you in earlier chats (use at most one, only when it fits naturally, never invent details, and never say that you remember): ' + memFacts().slice(-12).map(f => f.t).join('; ') + '.' : '',
    ].filter(Boolean).join('\n');
  };
  // A suggested reply is made only when the learner asks for one (7 Dec: taking it out of every reply makes Mingming answer sooner)
  const aiSugSystem = () => {
    const up = Object.keys(PV).length > 0;
    return ['You help an adult beginner who is studying HSK ' + TOPL + ' and is stuck in a Mandarin conversation with Mingming.',
      'Give ONE natural, short reply (about 12 characters or fewer) that the learner could say next to answer Mingming\'s last line. Use only words from this ' + KNOWN_LISTS + ' list' + (up ? ' (or at most one ' + 'HSK ' + (TOPL + 1) + ' word)' : '') + ': ' + KB_KEYS.join(' ') + '. No pinyin. Use 我叫… when giving a name.',
      'Reply with JSON only: {"zh":"<the reply>","en":"<its English meaning>"}'].join('\n');
  };
  async function aiSugCall(aim, scn) {
    if (typeof window.SHANLU_SUG_FAKE === 'function') return window.SHANLU_SUG_FAKE(aim);   // tests
    const user = (scn ? 'The setting: ' + scn + '\n' : '') + 'The conversation so far:\n' + aim.slice(-8).filter(m => m && m.zh).map(m => (m.who === 'ai' ? 'Mingming: ' : 'Learner: ') + m.zh).join('\n');
    if (aiProviderNow() === 'alibaba') {
      const body = { model:aliCfg().model || 'qwen-flash', max_tokens:120, messages:[{ role:'system', content:aiSugSystem() }, { role:'user', content:user }], response_format:{ type:'json_object' } };
      const t = aiText(await aliPost(body, 'chat')); const i = t.indexOf('{'), j = t.lastIndexOf('}');
      return JSON.parse(t.slice(i, j + 1));
    }
    const res = await fetch('https://api.anthropic.com/v1/messages', { method:'POST',
      headers:{ 'x-api-key':AICFG.key, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true', 'content-type':'application/json' },
      body:JSON.stringify({ model:AICFG.model || 'claude-haiku-5-5', max_tokens:120, system:aiSugSystem(), messages:[{ role:'user', content:user }] }) });
    if (!res.ok) throw new Error('the AI service answered ' + res.status);
    const d = await res.json(); const t = (d.content || []).filter(b => b.type === 'text').map(b => b.text).join(''); const i = t.indexOf('{'), j = t.lastIndexOf('}');
    return JSON.parse(t.slice(i, j + 1));
  }
  // How long a pause the microphone waits through before it stops by itself (7 Dec: it cut Alvin off while he was thinking). AICFG.pause:
  // quick 1.5 s, relaxed 3 s (the default), tap = never by itself (tap the button when you are done; 30 s at most for Qwen, 60 s otherwise).
  const MIC_PAUSE = { quick:1500, relaxed:3000, tap:0 };
  // the chat's timing log (localStorage shanlu-aitimes: the last 40 turns, {asr, reply, voice} in seconds; this device only), shown as averages
  const AIT_KEY = 'shanlu-aitimes';
  const aitGet = () => { try { const v = JSON.parse(localStorage.getItem(AIT_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const aitPut = (list) => { try { localStorage.setItem(AIT_KEY, JSON.stringify(list.slice(-40))); } catch (e) {} };
  const micPause = () => (Object.prototype.hasOwnProperty.call(MIC_PAUSE, AICFG.pause) ? MIC_PAUSE[AICFG.pause] : MIC_PAUSE.relaxed);
  const aiParse = (text) => {
    const i = text.indexOf('{'), j = text.lastIndexOf('}');
    if (i < 0 || j < i) throw new Error('The reply was not in the expected format.');
    const o = JSON.parse(text.slice(i, j + 1));
    if (!o.reply || typeof o.reply.zh !== 'string') throw new Error('The reply was not in the expected format.');
    return { zh:o.reply.zh, en:o.reply.en || '', sug:o.suggest && typeof o.suggest.zh === 'string' && o.suggest.zh.trim() ? { zh:o.suggest.zh.trim(), en:o.suggest.en || '' } : null, fb:o.feedback && o.feedback.level === 'fix' ? { better:o.feedback.better || '', why:o.feedback.why || '' } : null,
      understood:o.feedback && typeof o.feedback.understood === 'boolean' ? o.feedback.understood : null, used:(Array.isArray(o.used) ? o.used : o.feedback && Array.isArray(o.feedback.used) ? o.feedback.used : []).filter(x => typeof x === 'string' || typeof x === 'number').map(String).slice(0, 8), remember:Array.isArray(o.remember) ? o.remember.filter(x => typeof x === 'string').slice(0, 2) : [] };
  };
  // ---- the shared AI (friends server): status is kept on this device ({ on, used, limit, left, day, at }) so the AI features appear offline too ----
  const RELAY_KEY = 'shanlu-relay';
  const relayGet = () => { try { return JSON.parse(localStorage.getItem(RELAY_KEY) || 'null'); } catch (e) { return null; } };
  const relayPut = (v) => { try { localStorage.setItem(RELAY_KEY, JSON.stringify(v)); } catch (e) {} };
  function relayOn() {
    try { if (!FR || !FR.enabled() || !FR.identity()) return false; const c = relayGet(); return !!(c && c.on && Date.now() - c.at < 7 * 864e5); } catch (e) { return false; }
  }
  // asks the server (on start, after joining, and when Settings opens). Returns true when what the page should offer has changed.
  async function relayRefresh() {
    if (!FR || !FR.enabled() || !FR.identity()) return false;
    const before = relayOn();
    try { const s = await FR.aiStatus(); relayPut({ on:!!s.on, blocked:!!s.blocked, used:s.used, limit:s.limit, left:s.left, day:s.day, at:Date.now() }); }
    catch (e) { if (e && (e.status === 404 || e.status === 401)) relayPut({ on:false, at:Date.now() }); }   // an older server (no shared AI) or a key it no longer knows; a lost connection keeps what was saved
    return relayOn() !== before;
  }
  const relayUsed = (ai) => { const c = relayGet(); if (c && ai) relayPut(Object.assign({}, c, { used:ai.used, limit:ai.limit, left:ai.left })); };
  // what a refused or failed shared-AI call says (the err.status / err.detail pair mirrors aliPost, so its retry rules keep working)
  function relayError(e) {
    const code = e && e.code, j = (e && e.json) || {}, c = relayGet() || {};
    let msg;
    if (code === 'ai_limit') { relayPut(Object.assign({}, c, { left:0 })); msg = 'You have used today\'s AI allowance' + (c.limit ? ' (' + c.limit + ' calls)' : '') + '. It starts again after midnight Pacific time. Until then the browser\'s own voice and recogniser still work.'; }
    else if (code === 'ai_busy') msg = 'The whole group has used up the shared AI for today. It starts again after midnight Pacific time.';
    else if (code === 'ai_off') { relayPut(Object.assign({}, c, { on:false })); msg = 'The shared AI is switched off for you. Ask Alvin, or save a key of your own in Settings.'; }
    else if (code === 'ai_not_set_up') { relayPut(Object.assign({}, c, { on:false })); msg = 'The shared AI is not switched on yet.'; }
    else if (code === 'network') msg = 'Could not reach the AI service. Check your connection.';
    else if (code === 'upstream') msg = 'Alibaba had a problem' + (j.upstream ? ' (' + j.upstream + ')' : '') + (j.detail ? ': ' + j.detail : '') + '.';
    else msg = (e && e.message) || 'The shared AI had a problem.';
    const err = new Error(msg);
    if (code === 'upstream' && j.upstream) { err.status = j.upstream; err.detail = j.detail || ''; }
    err.code = code;
    return err;
  }
  // the line in Settings about the shared AI
  function relayShown() {
    if (!FR || !FR.enabled() || !FR.identity()) return { show:false, text:'' };
    const c = relayGet();
    if (relayOn()) {
      const used = c.used || 0, lim = c.limit || 0;
      return { show:true, text:'Your study group\'s shared AI is on, so Mingming, answer checking, the voice recogniser and the voice work without a key of your own. ' +
        (lim ? 'Today you have used ' + used + ' of ' + lim + ' calls (a chat message, an answer check, a recording or a spoken line is one call each). ' : '') +
        'The allowance starts again after midnight Pacific time.' + (aliOwn() ? ' You also have a key of your own: it is used first, and then nothing counts against the allowance.' : '') };
    }
    if (c && c.blocked) return { show:true, text:'The study group\'s shared AI is switched off for you. Ask Alvin, or save a key of your own below.' };
    return { show:false, text:'' };
  }
  async function relayPost(body, feature) {
    if (!relayOn()) throw new Error('No Alibaba key is saved on this device.');
    const b = Object.assign({}, body);
    if (feature !== 'asr' && !/^qwen-(flash|plus)$/.test(b.model || '')) b.model = 'qwen-flash';   // the shared key serves two chat models only
    try { const r = await FR.aiChat(feature, b); relayUsed(r.ai); return r.data; } catch (e) { throw relayError(e); }
  }
  // Alibaba Cloud Model Studio (OpenAI-compatible endpoint). Used for the conversation and for the voice recogniser.
  async function aliPost(body, feature) {
    if (!aliOwn()) return relayPost(body, feature || 'chat');
    let res;
    try {
      res = await fetch(aliBase() + '/chat/completions', { method:'POST', headers:{ 'Authorization':'Bearer ' + aliCfg().key, 'content-type':'application/json' }, body:JSON.stringify(body) });
    } catch (e) { throw new Error('Could not reach Alibaba from this page. It may be your connection, a wrong workspace ID, or Alibaba not allowing calls straight from a web page.'); }
    if (res.ok) return res.json();
    let detail = ''; try { const j = await res.json(); detail = (j.error && (j.error.message || j.error.code)) || j.message || j.code || ''; } catch (e) {}
    let msg;
    if (res.status === 401) msg = 'Alibaba rejected the API key. Use a key made in the Singapore region (International edition).';
    else if (res.status === 429) msg = 'Too many requests right now. Wait a moment and try again.';
    else if (/FreeTierOnly|free tier|free quota/i.test(detail)) msg = 'The free quota is used up. Alibaba needs identity verification and a top-up before it will go on.';
    else msg = 'Alibaba had a problem (' + res.status + ')' + (detail ? ': ' + detail : '') + '.';
    const err = new Error(msg); err.status = res.status; err.detail = detail; throw err;
  }
  const aiText = (data) => {
    const c = data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : '';
    return Array.isArray(c) ? c.map(x => x.text || '').join('') : String(c || '');
  };
  // The chat reply streamed through the shared AI (7 Dec): onEarly(zh) is called as soon as Mingming's Chinese is complete, so her voice can
  // start while the feedback on the learner's line is still being written. An older Worker answers in one piece (then no onEarly).
  async function relayChatStream(body, onEarly) {
    const b = Object.assign({}, body); if (!/^qwen-(flash|plus)$/.test(b.model || '')) b.model = 'qwen-flash';
    let text = '', early = false;
    const look = () => { const m = text.match(/"reply"\s*:\s*\{\s*"zh"\s*:\s*"((?:[^"\\]|\\.)*)"/); if (m) { early = true; try { onEarly(JSON.parse('"' + m[1] + '"')); } catch (e) {} } };
    let r;
    try {
      r = await FR.aiStream('/api/ai/chat', { feature:'chat', body:b }, (ev) => {
        if (ev.shanlu_ai) { relayUsed(ev.shanlu_ai); return; }
        const c = ev.choices && ev.choices[0] && ev.choices[0].delta && ev.choices[0].delta.content;
        if (typeof c === 'string' && c) { text += c; if (!early && onEarly) look(); }
      });
    } catch (e) { throw relayError(e); }
    if (r && r.json) { relayUsed(r.json.ai); return aiText(r.json.data); }
    return text;
  }
  async function aiCall(history, scn, mis, onEarly) {
    if (typeof window.SHANLU_AI_FAKE === 'function') { const text = await window.SHANLU_AI_FAKE(history, aiSystem(scn, mis)); return { raw:text, parsed:aiParse(text) }; }   // tests: a made-up Mingming
    if (aiProviderNow() === 'alibaba') {
      const body = { model:aliCfg().model || 'qwen-flash', max_tokens:600, messages:[{ role:'system', content:aiSystem(scn, mis) }].concat(history), response_format:{ type:'json_object' } };
      if (!aliOwn() && relayOn() && FR && FR.aiStream && AICFG.vstream !== false && !window.SHANLU_CHAT_STREAM_OFF) {
        try { const text = await relayChatStream(body, onEarly); return { raw:text, parsed:aiParse(text) }; }
        catch (e) { if (!(e && /\(400\)|stream|response_format/i.test(e.message || ''))) throw e; }   // Alibaba refused the streamed form (400): ask again the usual way
      }
      let data;
      try { data = await aliPost(body, 'chat'); }
      catch (e) { if (e.status === 400 && /response_format|json/i.test(e.detail || '')) { delete body.response_format; data = await aliPost(body, 'chat'); } else throw e; }
      const text = aiText(data);
      return { raw:text, parsed:aiParse(text) };
    }
    let res;
    try {
      res = await fetch('https://api.anthropic.com/v1/messages', { method:'POST',
        headers:{ 'x-api-key':AICFG.key, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true', 'content-type':'application/json' },
        body:JSON.stringify({ model:AICFG.model || 'claude-haiku-5-5', max_tokens:600, system:aiSystem(scn, mis), messages:history }) });
    } catch (e) { throw new Error('Could not reach the AI service. Check your connection.'); }
    if (res.status === 401) throw new Error('The API key was rejected. Check it in Settings.');
    if (res.status === 429) throw new Error('Too many requests right now. Wait a moment and try again.');
    if (res.status === 400 || res.status === 402 || res.status === 403) throw new Error('The AI service refused the request (often: no credits on the API account).');
    if (!res.ok) throw new Error('The AI service had a problem (' + res.status + ').');
    const data = await res.json();
    const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    return { raw:text, parsed:aiParse(text) };
  }

  // ---------- "Ask about this": questions about what is on the screen (a wrong answer, a card, any page) ----------
  // Claude Sonnet with an Anthropic key, otherwise Qwen Plus (own Alibaba key or the group's shared AI, counted as "ask").
  const ASK_SYSTEM = (lv) => [
    'You are a warm, careful Chinese teacher inside Shanlu, a site where an adult learns Mandarin for HSK 1 to 6 (the HSK 3.0 syllabus, simplified characters). ' + (lv ? 'The learner is studying HSK ' + lv + '.' : 'The learner may be at any level from HSK 1 to 5.'),
    'You are told what is on the learner\'s screen (a card, a question and their answer, or the text of a page) and their question. Answer that question about that screen.',
    'Reply with JSON only, in this format: {"answer":"...","examples":[{"zh":"...","en":"..."}],"card_wrong":false,"card_note":""}',
    'answer: plain, friendly English, at most 120 words. Get to the point. For a wrong answer, say what the learner\'s choice actually means or why it does not fit, and what makes the right answer right. When you mention a Chinese word, write the characters with the pinyin in brackets, for example 别 (bié). No markdown and no headings.',
    'examples: 0 to 2 short, natural sentences that help, using only common words at the learner\'s level or below, each with an English translation. Leave the list empty when examples would not help.',
    'You cannot hear the learner. Do not state HSK levels of words from memory. If you are not sure about something, say so plainly instead of guessing.',
    'The site\'s answer is usually right. Set card_wrong to true only when you are confident the card itself is wrong: a wrong answer marked right, a right answer marked wrong, wrong pinyin or English, or unnatural Chinese; or when the learner\'s answer should be accepted as right too. Then say exactly what is wrong in card_note, in one or two sentences for the person who maintains the site. Otherwise card_wrong is false and card_note is an empty string.',
    'If the question has nothing to do with learning Chinese or this site, answer in one sentence and offer to help with the screen instead.'
  ].join('\n');
  const askClean = (o) => ({
    answer:String((o && o.answer) || '').trim().slice(0, 2000),
    examples:(Array.isArray(o && o.examples) ? o.examples : []).filter(e => e && /[\u3400-\u9fff]/.test(String(e.zh || ''))).slice(0, 3).map(e => ({ zh:String(e.zh).trim().slice(0, 120), en:String(e.en || '').trim().slice(0, 200) })),
    card_wrong:!!(o && o.card_wrong), card_note:String((o && o.card_note) || '').trim().slice(0, 400)
  });
  const askParse = (text) => {
    const i = text.indexOf('{'), j = text.lastIndexOf('}');
    if (i < 0 || j <= i) throw new Error('The answer was not in the expected format. Try asking again.');
    const o = askClean(JSON.parse(text.slice(i, j + 1)));
    if (!o.answer) throw new Error('The answer came back empty. Try asking again.');
    return o;
  };
  const askNorm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]+/g, ' ').trim();
  const sha1hex = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(String(t))))).map(b => b.toString(16).padStart(2, '0')).join('');
  async function askCall(lv, msgs) {
    msgs = msgs.map(m => Object.assign({}, m, { content:typeof m.content === 'string' ? bareZh(m.content) : m.content }));   // (no word keys of second readings)
    if (window.SHANLU_ASK_FAKE) return askParse(await window.SHANLU_ASK_FAKE(lv, msgs, ASK_SYSTEM(lv)));   // tests
    if (AICFG.key) {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 45000);
      let res;
      try {
        res = await fetch('https://api.anthropic.com/v1/messages', { method:'POST', signal:ctl.signal,
          headers:{ 'x-api-key':AICFG.key, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true', 'content-type':'application/json' },
          body:JSON.stringify({ model:'claude-sonnet-5-5', max_tokens:700, system:ASK_SYSTEM(lv), messages:msgs }) });
      } catch (e) { throw new Error('Could not reach the AI service. Check your connection.'); } finally { clearTimeout(tm); }
      if (res.status === 401) throw new Error('The API key was rejected. Check it in Settings.');
      if (res.status === 429) throw new Error('Too many requests right now. Wait a moment.');
      if (!res.ok) throw new Error('The AI service had a problem (' + res.status + ').');
      const d = await res.json();
      return Object.assign(askParse((d.content || []).filter(b => b.type === 'text').map(b => b.text).join('')), { by:'Claude' });
    }
    if (aliUsable()) {
      const body = { model:'qwen-plus', max_tokens:700, messages:[{ role:'system', content:ASK_SYSTEM(lv) }].concat(msgs), response_format:{ type:'json_object' } };
      const go = async (f) => { try { return await aliPost(body, f); } catch (e) { if (e.status === 400 && /response_format|json/i.test(e.detail || '')) { delete body.response_format; return aliPost(body, f); } throw e; } };
      let data;
      try { data = await go('ask'); } catch (e) { if (e.code === 'bad_request') data = await go('chat'); else throw e; }   // a Worker from before "ask" existed takes it as a chat call
      return Object.assign(askParse(aiText(data)), { by:'Qwen' });
    }
    throw new Error('No AI is set up on this device.');
  }

  // ---- voice recogniser: record, turn the clip into a 16 kHz mono WAV, send it to Alibaba's Qwen3-ASR ----
  const wavBase64 = (pcm, rate) => {
    const buf = new ArrayBuffer(44 + pcm.length * 2); const v = new DataView(buf);
    const w = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) { const x = Math.max(-1, Math.min(1, pcm[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7FFF, true); }
    const bytes = new Uint8Array(buf); let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  // shadowing: cut the silence before and after you speak (keeping a little), and bring the loudest point to a steady level so your try is as loud as the clip
  const shTidy = (pcm, rate) => {
    const win = Math.round(rate * 0.02), n = Math.floor(pcm.length / win); let first = -1, last = -1, peak = 0;
    for (let k = 0; k < n; k++) { let sum = 0; for (let i = k * win; i < (k + 1) * win; i++) sum += pcm[i] * pcm[i]; if (Math.sqrt(sum / win) > 0.015) { if (first < 0) first = k; last = k; } }
    const a = first < 0 ? 0 : Math.max(0, (first - 8) * win), b = first < 0 ? pcm.length : Math.min(pcm.length, (last + 12) * win);
    const out = pcm.slice(a, b); for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    if (peak > 0.01) { const g = Math.min(8, 0.9 / peak); for (let i = 0; i < out.length; i++) out[i] *= g; }
    return out;
  };
  // iPhone's audio session: "playback" lets Web Audio sound with the silent switch on; "auto" again before the microphone is used
  const NAV_SKIP = { quiz:1, plesson:1 };   // screens the history never returns to (afterRender / navPop)
  // Journey tab icons (22 Dec), 24-unit line drawings like the rest of the app's icons
  const JY_TAB_IC = (() => { const w = (d) => '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>'; return {
    explore:w('<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>'),
    map:w('<path d="M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2z"/><path d="M9 4.5v13M15 6.5v13"/>'),
    pass:w('<rect x="5" y="3" width="14" height="18" rx="2"/><circle cx="12" cy="10.5" r="3"/><path d="M9 16.5h6"/>'),
    shelf:w('<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M3 9h18M12 9v11M12 9c-1.5-3-5-4-5-1.5S10 9 12 9zM12 9c1.5-3 5-4 5-1.5S14 9 12 9z"/>'),
    stops:w('<rect x="3.5" y="5.5" width="17" height="13" rx="1.5"/><path d="M14.5 8.5h3v3.5h-3zM6.5 10h5M6.5 13h5M6.5 16h8"/>'),
    food:w('<path d="M4 12.5h16a8 8 0 0 1-16 0z"/><path d="M9 9c0-1.5 1-1.5 1-3M13 9c0-1.5 1-1.5 1-3"/>') }; })();
  // the Listening modes (22 Dec: one switch button with a menu, opening on the one used last; pref lmode)
  const LAB_MODES = { dict:['写', 'Dictation', 'Hear it, type what you heard.'], mean:['意', 'Meaning', 'Hear it, then say what it means.'], shadow:['跟', 'Shadowing', 'Say it along with the voice.'],
    tone:['调', 'Tone trainer', 'Which tone did you hear?'], psg:['话', 'Dialogues', 'Replay the conversations from your Path.'] };
  const audioSess = (t) => { try { if (navigator.audioSession && navigator.audioSession.type !== t) navigator.audioSession.type = t; } catch (e) {} };
  // The microphone after a trip to another app (22 Dec): on the iPhone Home Screen app the mic could stay dead until Shanlu was closed and
  // reopened. micAway (the page went to the background) makes the next opening re-set the audio session, and getMic asks once more when iOS
  // hands back a track that is already ended or muted. A recording that gives only digital zeros says so (DEAD_MIC) instead of listening forever.
  let micAway = false;
  const DEAD_MIC = 'No sound is coming from the microphone. If you just came back from another app, close Shanlu completely and open it again.';
  const getMic = async (audio) => {
    const md = navigator.mediaDevices;
    if (micAway) { micAway = false; try { if (navigator.audioSession) { navigator.audioSession.type = 'play-and-record'; navigator.audioSession.type = 'auto'; } } catch (e) {} }
    for (let i = 0; i < 2; i++) {
      const st = await md.getUserMedia({ audio });
      const t = st.getAudioTracks()[0];
      if (t && t.readyState === 'live' && !t.muted) return st;
      try { st.getTracks().forEach(x => x.stop()); } catch (e) {}
      await new Promise(r => setTimeout(r, 400));
    }
    return md.getUserMedia({ audio });   // a third try is used whatever it looks like
  };
  // a base64 chunk of 16-bit little-endian PCM → samples
  const pcm16 = (b64) => { const bin = atob(b64), n = bin.length >> 1, out = new Float32Array(n); for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v >= 32768) v -= 65536; out[i] = v / 32768; } return out; };
  // Speed change that keeps the pitch (WSOLA), fed as the chunks arrive: push(samples) returns the output made so far, end() the rest.
  // 40 ms frames at half overlap; each frame is placed where it best continues the previous one (within ±8 ms).
  const makeStretch = (rate, sr) => {
    if (!(rate > 0) || Math.abs(rate - 1) < 0.03) return { push:(x) => x, end:() => new Float32Array(0) };
    const N = Math.round(sr * 0.04) & ~1, Hs = N / 2, Ha = Hs * rate, tol = Math.round(sr * 0.008);
    const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    let inp = new Float32Array(0), base = 0, k = 0, prev = -1; const acc = new Float32Array(N);
    const get = (i) => { const j = i - base; return j >= 0 && j < inp.length ? inp[j] : 0; };
    const cat = (list) => { let n = 0; list.forEach(a => { n += a.length; }); const o = new Float32Array(n); let p = 0; list.forEach(a => { o.set(a, p); p += a.length; }); return o; };
    const take = (final) => {
      const res = [];
      for (;;) {
        const nominal = Math.round(k * Ha), have = base + inp.length, nat = prev < 0 ? nominal : prev + Hs;
        if (!final && (nominal + tol + N > have || nat + N > have)) break;
        if (final && nominal >= have) break;
        let best = nominal;
        if (prev >= 0) {
          let bc = -Infinity;
          for (let d = -tol; d <= tol; d += 2) { const s0 = nominal + d; if (s0 < 0) continue; let c = 0; for (let i = 0; i < N; i += 4) c += get(s0 + i) * get(nat + i); if (c > bc) { bc = c; best = s0; } }
        }
        for (let i = 0; i < N; i++) acc[i] += win[i] * get(best + i);
        res.push(acc.slice(0, Hs)); acc.copyWithin(0, Hs); acc.fill(0, N - Hs);
        prev = best; k++;
      }
      const keep = Math.min(prev < 0 ? 0 : prev + Hs, Math.round(k * Ha) - tol) - 2;
      if (keep > base) { inp = inp.slice(keep - base); base = keep; }
      return cat(res);
    };
    return { push:(x) => { inp = cat([inp, x]); return take(false); }, end:() => { const r = take(true); return cat([r, acc.slice(0, N - Hs)]); } };
  };
  // a chat reply cut for the voice: the first sentence, then the rest ([text] when it is one sentence, or the first is a lone word like 好！)
  const ttsSplit = (text) => {
    const m = String(text || '').match(/[^。！？!?]+[。！？!?]*/g) || [];
    if (m.length < 2) return [text];
    let k = 1; while (k < m.length - 1 && m.slice(0, k).join('').replace(/[^\u4e00-\u9fff]/g, '').length < 2) k++;
    const first = m.slice(0, k).join(''), rest = m.slice(k).join('');
    if (first.replace(/[^\u4e00-\u9fff]/g, '').length < 2) return [text];
    return rest.replace(/[^\u4e00-\u9fff0-9]/g, '') ? [first, rest] : [text];
  };
  // the silence before and after a spoken line is cut before it is sent to be recognised (a smaller clip is sent and read sooner; with
  // "Mic waits: 3 s" every clip used to end in 3 s of silence)
  const asrTrim = (pcm, rate) => {
    const win = Math.round(rate * 0.02), n = Math.floor(pcm.length / win); let first = -1, last = -1;
    for (let k = 0; k < n; k++) { let sum = 0; for (let i = k * win; i < (k + 1) * win; i++) sum += pcm[i] * pcm[i]; if (Math.sqrt(sum / win) > 0.012) { if (first < 0) first = k; last = k; } }
    if (first < 0) return pcm;
    return pcm.slice(Math.max(0, (first - 15) * win), Math.min(pcm.length, (last + 25) * win));   // keep 0.3 s before and 0.5 s after
  };
  // average neighbouring samples down to 16 kHz (the recording is taken straight from the microphone, so nothing has to be decoded)
  const to16k = (pcm, rate) => {
    if (rate === 16000) return pcm;
    const ratio = rate / 16000, n = Math.floor(pcm.length / ratio), out = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const a = Math.floor(j * ratio), b = Math.max(a + 1, Math.min(pcm.length, Math.floor((j + 1) * ratio)));
      let sum = 0; for (let i = a; i < b; i++) sum += pcm[i];
      out[j] = sum / (b - a);
    }
    return out;
  };
  async function aliTranscribe(b64) {
    const body = { model:ALI_ASR_MODEL, stream:false, asr_options:{ enable_itn:false, language:'zh' },
      messages:[{ role:'user', content:[{ type:'input_audio', input_audio:{ data:'data:audio/wav;base64,' + b64 } }] }] };
    let data;
    try { data = await aliPost(body, 'asr'); }
    catch (e) { if (e.status === 400 && /language|asr_options/i.test(e.detail || '')) { delete body.asr_options.language; data = await aliPost(body, 'asr'); } else throw e; }
    return aiText(data).trim();
  }

  // made lines are remembered on this device for 20 of the 24 hours their link lives (a reload or a second look at a clip is not made, or billed, again)
  const TTS_KEPT = 'shanlu-tts-links';
  const ttsKept = (ck) => { try { const m = JSON.parse(localStorage.getItem(TTS_KEPT) || '{}'); const c = m[ck]; return c && c.exp > Date.now() ? c : null; } catch (e) { return null; } };
  const ttsKeep = (ck, c) => {
    try {
      const m = JSON.parse(localStorage.getItem(TTS_KEPT) || '{}'), now = Date.now();
      Object.keys(m).forEach(k => { if (!(m[k].exp > now)) delete m[k]; });
      m[ck] = c;
      const ks = Object.keys(m); if (ks.length > 250) ks.sort((a, b) => m[a].exp - m[b].exp).slice(0, ks.length - 250).forEach(k => delete m[k]);
      localStorage.setItem(TTS_KEPT, JSON.stringify(m));
    } catch (e) {}
  };

  // one line of text -> a link to a WAV file (valid for 24 hours); the page plays it with an <audio> element, so no cross-site download is needed
  async function aliTTS(text, voice) {
    if (typeof window.SHANLU_TTS_FAKE === 'function') return window.SHANLU_TTS_FAKE(text, voice);   // tests
    if (!aliOwn()) {   // no key of your own: the friends server makes the line
      if (!relayOn()) throw new Error('No Alibaba key is saved on this device.');
      let r; try { r = await FR.aiTts(text.slice(0, 600), voice); } catch (e) { throw relayError(e); }
      relayUsed(r.ai);
      const u = r.data && r.data.output && r.data.output.audio && r.data.output.audio.url;
      if (!u) throw new Error('Alibaba answered but sent no audio link.');
      return String(u).replace(/^http:\/\//, 'https://');
    }
    let res;
    try {
      res = await fetch(aliApi() + '/services/aigc/multimodal-generation/generation', { method:'POST', headers:{ 'Authorization':'Bearer ' + aliCfg().key, 'content-type':'application/json' },
        body:JSON.stringify({ model:ALI_TTS_MODEL, input:{ text:text.slice(0, 600), voice, language_type:'Chinese' } }) });
    } catch (e) { throw new Error('Could not reach Alibaba\'s voice service from this page (the browser may be blocking it).'); }
    let j = null; try { j = await res.json(); } catch (e) {}
    if (!res.ok) {
      const detail = (j && (j.message || j.code || (j.error && (j.error.message || j.error.code)))) || '';
      let msg;
      if (res.status === 401) msg = 'Alibaba rejected the API key.';
      else if (res.status === 429) msg = 'Too many requests right now.';
      else if (/FreeTierOnly|free tier|free quota/i.test(detail)) msg = 'The free quota for the voice model is used up.';
      else msg = 'Alibaba said ' + res.status + (detail ? ': ' + detail : '') + '.';
      const err = new Error(msg); err.status = res.status; throw err;
    }
    const url = j && j.output && j.output.audio && j.output.audio.url;
    if (!url) throw new Error('Alibaba answered but sent no audio link' + (j && j.message ? ' (' + j.message + ')' : '') + '.');
    return String(url).replace(/^http:\/\//, 'https://');
  }

  // ---------- the HSK 1 mock exam ----------
  // Layout follows the official HSK 1 sample papers: 4 listening parts and 4 reading parts, 5 questions each, listening played twice.
  const EXAMBANK = LV_DATA('EXAM') || null;
  // Photos for exam pictures (data/exam-media.js, chosen by hand from Wikimedia Commons). A picture without a photo, or whose photo did not load, stays an emoji.
  const EXAM_MEDIA = window.SHANLU_EXAM_MEDIA || {};
  const exBad = {};   // photo addresses that did not load
  // Drawings come first (data/exam-art.js, made by tools/exam-art.js, the same look as the souvenirs); a photo or the emoji is only the fallback for a picture that has no drawing.
  let EXAM_ART = window.SHANLU_EXAM_ART || {};   // (data/exam-art.js, loaded after the first draw)
  const exPhoto = (e) => { const k = e ? String(e).replace(/\uFE0F/g, '') : ''; const d = EXAM_ART[k]; if (d && d.u) return d; const m = k ? EXAM_MEDIA[k] : null; return m && m.u && !exBad[m.u] ? m : null; };
  const exPicNote = () => Object.keys(EXAM_ART).length ? 'drawings stand in for them' : Object.keys(EXAM_MEDIA).length ? 'photos (where a clear one is free to use) and emoji stand in for them' : 'emoji stand in for them';
  const EXAM_MIN = EXAMBANK && EXAMBANK.meta ? { listening:EXAMBANK.meta.listening.minutes, reading:EXAMBANK.meta.reading.minutes } : { listening:15, reading:20 };
  const EXAM_N = EXAMBANK && EXAMBANK.meta ? { listening:EXAMBANK.meta.listening.questions, reading:EXAMBANK.meta.reading.questions } : { listening:20, reading:20 };
  // HSK 3 also has a writing section; the site treats it as practice (it is not part of the 200 points or the seal)
  const HAS_WRITING = !!(EXAMBANK && EXAMBANK.meta && EXAMBANK.meta.writing);
  if (HAS_WRITING) { EXAM_MIN.writing = EXAMBANK.meta.writing.minutes; EXAM_N.writing = EXAMBANK.meta.writing.questions; }
  // HSK 4 and HSK 5 free writing (10 Dec): with an AI to mark it, the writing section is a picture sentence / story and an essay, and it counts
  // toward the pass (level.js needW). Without an AI it stays the tap-and-type practice above. 'shanlu-wmark' tells level.js which it is.
  const FREE = EXAMBANK && EXAMBANK.meta && EXAMBANK.meta.free && EXAMBANK.W3 && EXAMBANK.W3.length && EXAMBANK.W4 && EXAMBANK.W4.length ? EXAMBANK.meta.free : null;
  const canMark = () => aiReadyNow() || typeof window.SHANLU_GRADE_FAKE === 'function';
  const wMarkable = () => !!FREE && canMark();
  const wmarkFlag = () => { const v = canMark() ? '1' : '0'; try { if (localStorage.getItem('shanlu-wmark') !== v) lsSet('shanlu-wmark', v); } catch (e) {} };
  const passSecs = (n) => (LVL.needW && LVL.needW(n) ? 'listening, reading and writing' : 'listening and reading');
  const FW_N = LV === 4 ? 6 : 2;   // free-writing tasks per sitting (HSK 4: 5 sentences + an essay; HSK 5: a story + an essay; HSK 6: a practical text + an essay)
  // each section is worth 100 points, shared evenly by its questions (5 each at HSK 1; 100/35 and 4 each at HSK 2)
  const secPts = (correct, total) => Math.round(100 * correct / total);
  const PART_1 = {
    L1:{ sec:'listening', n:1, inst:'Listen. Does the picture match what you hear?' },
    L2:{ sec:'listening', n:2, inst:'Listen to the sentence. Choose the picture that matches.' },
    L3:{ sec:'listening', n:3, inst:'Listen to the short conversation. Choose the picture it is about.' },
    L4:{ sec:'listening', n:4, inst:'Listen to the conversation and the question. Choose the answer.' },
    R1:{ sec:'reading', n:1, inst:'Does the picture match the words?' },
    R2:{ sec:'reading', n:2, inst:'Choose the picture that matches the sentence.' },
    R3:{ sec:'reading', n:3, inst:'Choose the answer to the question.' },
    R4:{ sec:'reading', n:4, inst:'Choose the word that fills the blank.' }
  };
  const PART_2 = {
    L1:{ sec:'listening', n:1, inst:'Listen. Does the picture match the sentence?' },
    L2:{ sec:'listening', n:2, inst:'Listen to the conversation. Choose the picture it is about.' },
    L3:{ sec:'listening', n:3, inst:'Listen to the short conversation and the question. Choose the answer.' },
    L4:{ sec:'listening', n:4, inst:'Listen to the longer conversation and the question. Choose the answer.' },
    R1:{ sec:'reading', n:1, inst:'Choose the picture that matches each sentence.' },
    R2:{ sec:'reading', n:2, inst:'Choose the word that fills the blank.' },
    R3:{ sec:'reading', n:3, inst:'Do the two sentences mean the same?' },
    R4:{ sec:'reading', n:4, inst:'Choose the answer to each question.' }
  };
  const PART_3 = {
    L1:{ sec:'listening', n:1, inst:'Listen to the conversation. Choose the picture it is about.' },
    L2:{ sec:'listening', n:2, inst:'Listen to the passage. Does the sentence on the screen match what you heard?' },
    L3:{ sec:'listening', n:3, inst:'Listen to the short conversation and the question. Choose the answer.' },
    L4:{ sec:'listening', n:4, inst:'Listen to the longer conversation and the question. Choose the answer.' },
    R1:{ sec:'reading', n:1, inst:'Choose the reply that fits the sentence.' },
    R2:{ sec:'reading', n:2, inst:'Choose the word that fills the blank.' },
    R3:{ sec:'reading', n:3, inst:'Read the passage. Choose the answer to the question.' },
    W1:{ sec:'writing', n:1, inst:'Tap the words in the right order to make a sentence. Tap a word again to take it back.' },
    W2:{ sec:'writing', n:2, inst:'Type the missing character. The pinyin under the sentence tells you how it sounds.' }
  };
  const PART_4 = {
    L1:{ sec:'listening', n:1, inst:'Listen to the passage. Does the sentence on the screen match what you heard?' },
    L2:{ sec:'listening', n:2, inst:'Listen to the short conversation and the question. Choose the answer.' },
    L3:{ sec:'listening', n:3, inst:'Listen to the longer conversation and the question. Choose the answer.' },
    R1:{ sec:'reading', n:1, inst:'Choose the word that fills the blank.' },
    R2:{ sec:'reading', n:2, inst:'Tap the three pieces in the right order to make a sentence. Tap a piece again to take it back.' },
    R3:{ sec:'reading', n:3, inst:'Read the passage. Choose the answer to the question.' },
    W1:{ sec:'writing', n:1, inst:'Tap the words in the right order to make a sentence. Tap a word again to take it back.' },
    W2:{ sec:'writing', n:2, inst:'Type the missing character. The pinyin under the sentence tells you how it sounds.' },
    W3:{ sec:'writing', n:1, inst:'Look at the picture. Write one sentence that uses the word given.' },
    W4:{ sec:'writing', n:2, inst:'Write a short essay on the topic: at least 80 characters.' }
  };
  const PART_5 = {
    L1:{ sec:'listening', n:1, inst:'Listen to the short conversation and the question. Choose the answer.' },
    L2:{ sec:'listening', n:2, inst:'Listen to the longer conversation and the question. Choose the answer.' },
    R1:{ sec:'reading', n:1, inst:'Read the passage. Choose the word that fills each numbered blank.' },
    R2:{ sec:'reading', n:2, inst:'Read the passage. Choose the sentence that matches it.' },
    R3:{ sec:'reading', n:3, inst:'Read the passage. Choose the answer to the question.' },
    W1:{ sec:'writing', n:1, inst:'Tap the words in the right order to make a sentence. Tap a word again to take it back.' },
    W2:{ sec:'writing', n:2, inst:'Type the missing character. The pinyin under the sentence tells you how it sounds.' },
    W3:{ sec:'writing', n:1, inst:'Look at the four pictures. Write a short story that follows them: about 100 characters (80 at least).' },
    W4:{ sec:'writing', n:2, inst:'Write an essay on the topic: at least 150 characters.' }
  };
  const PART_6 = {
    L1:{ sec:'listening', n:1, inst:'Listen to the passage. Choose the sentence that matches it.' },
    L2:{ sec:'listening', n:2, inst:'Listen to the longer passage and the question. Choose the answer.' },
    L3:{ sec:'listening', n:3, inst:'Listen to the interview and the question. Choose the answer.' },
    R1:{ sec:'reading', n:1, inst:'Read the passage. Choose the word that fills each numbered blank.' },
    R2:{ sec:'reading', n:2, inst:'Five sentences were taken out of the passage. Choose the one that goes back in each gap. One sentence is left over.' },
    R3:{ sec:'reading', n:3, inst:'Read the passage. Choose the answer to the question.' },
    W1:{ sec:'writing', n:1, inst:'Tap the words in the right order to make a sentence. Tap a word again to take it back.' },
    W2:{ sec:'writing', n:2, inst:'Type the missing character. The pinyin under the sentence tells you how it sounds.' },
    W3:{ sec:'writing', n:1, inst:'Write the letter, email or notice the task asks for: at least 150 characters.' },
    W4:{ sec:'writing', n:2, inst:'Write an essay on the topic: at least 300 characters.' }
  };
  const PART = LV === 1 ? PART_1 : LV === 2 ? PART_2 : LV === 3 ? PART_3 : LV === 4 ? PART_4 : LV === 6 ? PART_6 : PART_5;
  const LETTERS = 'ABCDEF';
  function shuffleArr(arr) { const x = arr.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = x[i]; x[i] = x[j]; x[j] = t; } return x; }
  // E1: on a retake, questions you have not had yet come first, then the ones you had longest ago. The person pref 'exseen' keeps, per level and
  // part ('4.L3'), the ids of the items drawn in finished sections, oldest first (an id is a hash of the item, so an edited item counts as new).
  const EX_ID = new WeakMap();
  const exItemId = (e) => { let id = EX_ID.get(e); if (!id) { id = strHash(JSON.stringify(e)).toString(36); EX_ID.set(e, id); } return id; };
  let EX_DRAWN = [];   // 'L3:id' for every item the last examQs drew; exBegin keeps it with the sitting, exSubmit remembers it
  const freshOrder = (part, list) => {
    const at = {}; (((prefGet('exseen', {}) || {})[LV + '.' + part]) || []).forEach((id, i) => { at[id] = i; });
    const un = [], old = []; list.forEach(e => { (at[exItemId(e)] === undefined ? un : old).push(e); });
    old.sort((a, b) => at[exItemId(a)] - at[exItemId(b)]);
    return shuffleArr(un).concat(old);
  };
  const drew = (part, items) => { items.forEach(e => EX_DRAWN.push(part + ':' + exItemId(e))); return items; };
  const pickF = (part, bank, n) => drew(part, shuffleArr(freshOrder(part, bank).slice(0, n)));
  // listening questions: like pickF, but at most 40% of a sitting may be "easy" ones (ez: the answer is said word for word and no wrong option is heard;
  // marked by tools/build-exam.py). Questions not yet had still come first; among them the realistic ones are taken before the easy ones
  const EASY_MAX = 0.4;
  const pickMix = (part, bank, n) => {
    const seen = {}; (((prefGet('exseen', {}) || {})[LV + '.' + part]) || []).forEach(id => { seen[id] = 1; });
    const ord = freshOrder(part, bank), cap = Math.floor(n * EASY_MAX), out = [];
    let easy = 0;
    [ord.filter(e => !seen[exItemId(e)]), ord.filter(e => seen[exItemId(e)])].forEach(tier => {
      const skipped = [];
      tier.forEach(e => { if (out.length >= n) return; if (e.ez && easy >= cap) { skipped.push(e); return; } out.push(e); if (e.ez) easy++; });
      skipped.forEach(e => { if (out.length < n) out.push(e); });
    });
    return drew(part, shuffleArr(out));
  };
  // n true/false items, half of each kind at least (the rest from whichever kind is fresher)
  const pickTFF = (part, bank, n) => {
    const half = Math.floor(n / 2), t = freshOrder(part, bank.filter(e => e.ok)), f = freshOrder(part, bank.filter(e => !e.ok));
    const rest = freshOrder(part, t.slice(half).concat(f.slice(half)));
    return drew(part, shuffleArr(t.slice(0, half).concat(f.slice(0, half), rest.slice(0, n - 2 * half))));
  };
  const exRemember = (drawn) => {
    if (!drawn || !drawn.length) return;
    const all = Object.assign({}, prefGet('exseen', {}) || {});
    drawn.forEach(d => { const i = d.indexOf(':'), k = LV + '.' + d.slice(0, i), id = d.slice(i + 1); const l = (all[k] || []).filter(x => x !== id); l.push(id); all[k] = l.slice(-300); });
    prefSet('exseen', all);
  };
  const audioOf = (lines) => lines.map(l => ({ text:l.zh, pitch:l.s === '女' ? 1.25 : l.s === '男' ? 0.8 : 1 }));
  // HSK 2: listening 10 + 10 + 10 + 5, reading 5 + 5 + 5 + 10 (the layout of the 2012 HSK 2 sample papers)
  const examQsL2 = (sec) => {
    const out = [];
    const add = (part, q) => { out.push(Object.assign({ part, id:part + '-' + out.length, sec:PART[part].sec }, q)); };
    const E = EXAMBANK;
    const sayRev = (lines, q) => ({ zh:lines.map(l => l.zh).join(' ') + (q ? ' ' + q.zh : ''), py:lines.map(l => l.py).join(' ') + (q ? ' ' + q.py : ''), en:lines.map(l => l.en).join(' ') + (q ? ' ' + q.en : '') });
    const textQ = (part, bank, n) => (part[0] === 'L' ? pickMix : pickF)(part, bank, n).forEach(e => { const order = shuffleArr([0, 1, 2]); const opts = order.map((k, j) => ({ v:j, label:e.opts[k].zh })); add(part, { kind:'text', ez:!!e.ez, audio:audioOf(e.say).concat([{ text:e.q.zh, pitch:1 }]), opts, ans:order.indexOf(0), rev:sayRev(e.say, e.q), right:e.opts[0].zh }); });
    if (sec === 'listening') {
      pickTFF('L1', E.L1, 10).forEach(e => add('L1', { kind:'tf', pic:e.pic, audio:[{ text:e.zh }], ans:e.ok ? 'T' : 'F', opts:[{ v:'T', label:'✓ It matches' }, { v:'F', label:'✗ It does not match' }], rev:{ zh:e.zh, py:e.py, en:e.en, pic:e.pic }, right:e.ok ? 'It matches' : 'It does not match' }));
      pickF('L2', E.L2, 2).forEach(st => shuffleArr(st.items).forEach(it => add('L2', { kind:'match', audio:audioOf(it.say), opts:st.opts.map((p, k) => ({ v:k, label:p, emoji:true })), ans:it.ans, rev:sayRev(it.say), right:st.opts[it.ans] })));
      textQ('L3', E.L3, 10);
      textQ('L4', E.L4, 5);
    } else {
      const s1 = pickF('R1', E.R1, 1)[0];
      shuffleArr(s1.items).forEach(it => add('R1', { kind:'match', text:it.zh, opts:s1.opts.map((p, k) => ({ v:k, label:p, emoji:true })), ans:it.ans, rev:{ zh:it.zh, py:it.py, en:it.en }, right:s1.opts[it.ans] }));
      const s2 = pickF('R2', E.R2, 1)[0];
      const p2 = shuffleArr([0, 1, 2, 3, 4, 5]);
      shuffleArr(s2.items).forEach(it => add('R2', { kind:'match', text:it.zh, opts:p2.map((k, j) => ({ v:j, label:s2.opts[k].zh })), ans:p2.indexOf(it.ans), rev:{ zh:it.full, py:it.py, en:it.en }, right:s2.opts[it.ans].zh }));
      pickTFF('R3', E.R3.map(e => Object.assign({ ok:e.same }, e)), 5).forEach(e => add('R3', { kind:'tf', text:e.a.zh + '\n' + e.b.zh, ans:e.same ? 'T' : 'F', opts:[{ v:'T', label:'✓ Same meaning' }, { v:'F', label:'✗ Different meaning' }], rev:{ zh:e.a.zh + ' / ' + e.b.zh, py:e.a.py + ' / ' + e.b.py, en:e.a.en + ' / ' + e.b.en }, right:e.same ? 'Same meaning' : 'Different meaning' }));
      pickF('R4', E.R4, 2).forEach(st => {
        const p4 = shuffleArr([0, 1, 2, 3, 4]);
        st.items.forEach(it => add('R4', { kind:'match', text:it.zh, opts:p4.map((k, j) => ({ v:j, label:st.opts[k].zh })), ans:p4.indexOf(it.ans), rev:{ zh:it.zh + ' ' + st.opts[it.ans].zh, py:it.py + ' ' + st.opts[it.ans].py, en:it.en + ' ' + st.opts[it.ans].en }, right:st.opts[it.ans].zh }));
      });
    }
    return out;
  };
  // HSK 3: listening 10 + 10 + 10 + 10, reading 10 + 10 + 10 (the layout of the 2012 HSK 3 sample papers); writing practice 5 + 5
  const qRight = (q, a) => a !== undefined && (a === q.ans || (q.alts || []).indexOf(a) >= 0);
  const examQsL3 = (sec) => {
    const out = [];
    const add = (part, q) => { out.push(Object.assign({ part, id:part + '-' + out.length, sec:PART[part].sec }, q)); };
    const E = EXAMBANK;
    const sayRev = (lines, q) => ({ zh:lines.map(l => l.zh).join(' ') + (q ? ' ' + q.zh : ''), py:lines.map(l => l.py).join(' ') + (q ? ' ' + q.py : ''), en:lines.map(l => l.en).join(' ') + (q ? ' ' + q.en : '') });
    const textQ = (part, bank, n) => (part[0] === 'L' ? pickMix : pickF)(part, bank, n).forEach(e => { const order = shuffleArr([0, 1, 2]); const opts = order.map((k, j) => ({ v:j, label:e.opts[k].zh })); add(part, { kind:'text', ez:!!e.ez, audio:audioOf(e.say).concat([{ text:e.q.zh, pitch:1 }]), opts, ans:order.indexOf(0), rev:sayRev(e.say, e.q), right:e.opts[0].zh }); });
    if (sec === 'listening') {
      pickF('L1', E.L1, 2).forEach(st => shuffleArr(st.items).forEach(it => add('L1', { kind:'match', audio:audioOf(it.say), opts:st.opts.map((p, k) => ({ v:k, label:p, emoji:true })), ans:it.ans, rev:sayRev(it.say), right:st.opts[it.ans] })));
      pickTFF('L2', E.L2, 10).forEach(e => add('L2', { kind:'tf', text:e.st.zh, audio:audioOf(e.say), ans:e.ok ? 'T' : 'F', opts:[{ v:'T', label:'✓ It matches' }, { v:'F', label:'✗ It does not match' }],
        rev:{ zh:e.say.map(l => l.zh).join(' ') + ' / ' + e.st.zh, py:e.say.map(l => l.py).join(' ') + ' / ' + e.st.py, en:e.say.map(l => l.en).join(' ') + ' / ' + e.st.en }, right:e.ok ? 'It matches' : 'It does not match' }));
      textQ('L3', E.L3, 10);
      textQ('L4', E.L4, 10);
    } else if (sec === 'reading') {
      pickF('R1', E.R1, 2).forEach(st => { const p1 = shuffleArr([0, 1, 2, 3, 4, 5]); st.items.forEach(it => add('R1', { kind:'match', text:it.zh, opts:p1.map((k, j) => ({ v:j, label:st.opts[k].zh })), ans:p1.indexOf(it.ans), rev:{ zh:it.zh + ' ' + st.opts[it.ans].zh, py:it.py + ' ' + st.opts[it.ans].py, en:it.en + ' ' + st.opts[it.ans].en }, right:st.opts[it.ans].zh })); });
      pickF('R2', E.R2, 2).forEach(st => { const p2 = shuffleArr([0, 1, 2, 3, 4, 5]); st.items.forEach(it => add('R2', { kind:'match', text:it.zh, opts:p2.map((k, j) => ({ v:j, label:st.opts[k].zh })), ans:p2.indexOf(it.ans), rev:{ zh:it.full, py:it.py, en:it.en }, right:st.opts[it.ans].zh })); });
      pickF('R3', E.R3, 10).forEach(e => { const order = shuffleArr([0, 1, 2]); add('R3', { kind:'text', text:e.zh + '\n' + e.q.zh, opts:order.map((k, j) => ({ v:j, label:e.opts[k].zh })), ans:order.indexOf(0), rev:{ zh:e.zh + ' ' + e.q.zh, py:e.py + ' ' + e.q.py, en:e.en + ' ' + e.q.en }, right:e.opts[0].zh }); });
    } else {
      // the words are never shown already in a right order (two identical words could otherwise swap places)
      pickF('W1', E.W1, 5).forEach(e => { let order; const said = (o) => o.map(k => e.words[k]).join(''); do { order = shuffleArr(e.words.map((w, k) => k)); } while (said(order) === e.zh || (e.alts || []).indexOf(said(order)) >= 0); add('W1', { kind:'order', opts:order.map((k, j) => ({ v:j, label:e.words[k] })), ans:e.zh, alts:e.alts, rev:{ zh:e.zh, py:e.py, en:e.en }, right:e.zh }); });
      pickF('W2', E.W2, 5).forEach(e => add('W2', { kind:'type', text:e.zh, hint:e.hint, opts:[], ans:e.ans, rev:{ zh:e.full, py:e.py, en:e.en }, right:e.ans }));
    }
    return out;
  };
  // HSK 4: listening 10 + 15 + 20, reading 10 + 10 + 20 (the layout of the 2012 HSK 4 sample papers; every question has four choices); writing practice 10 + 5
  const examQsL4 = (sec) => {
    const out = [];
    const add = (part, q) => { out.push(Object.assign({ part, id:part + '-' + out.length, sec:PART[part].sec }, q)); };
    const E = EXAMBANK;
    const sayRev = (lines, q) => ({ zh:lines.map(l => l.zh).join(' ') + (q ? ' ' + q.zh : ''), py:lines.map(l => l.py).join(' ') + (q ? ' ' + q.py : ''), en:lines.map(l => l.en).join(' ') + (q ? ' ' + q.en : '') });
    // a conversation, a question, four choices (the first one in the bank is the right one; the order is shuffled)
    const textQ = (part, bank, n) => (part[0] === 'L' ? pickMix : pickF)(part, bank, n).forEach(e => { const order = shuffleArr(e.opts.map((o, k) => k)); const opts = order.map((k, j) => ({ v:j, label:e.opts[k].zh })); add(part, { kind:'text', ez:!!e.ez, audio:audioOf(e.say).concat([{ text:e.q.zh, pitch:1 }]), opts, ans:order.indexOf(0), rev:sayRev(e.say, e.q), right:e.opts[0].zh }); });
    const tfOpts = [{ v:'T', label:'✓ It matches' }, { v:'F', label:'✗ It does not match' }];
    if (sec === 'listening') {
      pickTFF('L1', E.L1, 10).forEach(e => add('L1', { kind:'tf', text:e.st.zh, audio:audioOf(e.say), ans:e.ok ? 'T' : 'F', opts:tfOpts,
        rev:{ zh:e.say.map(l => l.zh).join(' ') + ' / ' + e.st.zh, py:e.say.map(l => l.py).join(' ') + ' / ' + e.st.py, en:e.say.map(l => l.en).join(' ') + ' / ' + e.st.en }, right:e.ok ? 'It matches' : 'It does not match' }));
      textQ('L2', E.L2, 15);
      textQ('L3', E.L3, 20);
    } else if (sec === 'reading') {
      pickF('R1', E.R1, 2).forEach(st => { const p1 = shuffleArr([0, 1, 2, 3, 4, 5]); st.items.forEach(it => add('R1', { kind:'match', text:it.zh, opts:p1.map((k, j) => ({ v:j, label:st.opts[k].zh })), ans:p1.indexOf(it.ans), rev:{ zh:it.full, py:it.py, en:it.en }, right:st.opts[it.ans].zh })); });
      // three pieces of a sentence, tapped in order (never shown already in the right order)
      pickF('R2', E.R2, 10).forEach(e => { let order; const said = (o) => o.map(k => e.words[k]).join(''); do { order = shuffleArr(e.words.map((w, k) => k)); } while (said(order) === e.zh || (e.alts || []).indexOf(said(order)) >= 0); add('R2', { kind:'order', opts:order.map((k, j) => ({ v:j, label:e.words[k] })), ans:e.zh, alts:e.alts, rev:{ zh:e.zh, py:e.py, en:e.en }, right:e.zh }); });
      pickF('R3', E.R3, 20).forEach(e => { const order = shuffleArr(e.opts.map((o, k) => k)); add('R3', { kind:'text', text:e.zh + '\n' + e.q.zh, opts:order.map((k, j) => ({ v:j, label:e.opts[k].zh })), ans:order.indexOf(0), rev:{ zh:e.zh + ' ' + e.q.zh, py:e.py + ' ' + e.q.py, en:e.en + ' ' + e.q.en }, right:e.opts[0].zh }); });
    } else {
      pickF('W1', E.W1, 10).forEach(e => { let order; const said = (o) => o.map(k => e.words[k]).join(''); do { order = shuffleArr(e.words.map((w, k) => k)); } while (said(order) === e.zh || (e.alts || []).indexOf(said(order)) >= 0); add('W1', { kind:'order', opts:order.map((k, j) => ({ v:j, label:e.words[k] })), ans:e.zh, alts:e.alts, rev:{ zh:e.zh, py:e.py, en:e.en }, right:e.zh }); });
      pickF('W2', E.W2, 5).forEach(e => add('W2', { kind:'type', text:e.zh, hint:e.hint, opts:[], ans:e.ans, rev:{ zh:e.full, py:e.py, en:e.en }, right:e.ans }));
    }
    return out;
  };
  // HSK 5: listening 20 + 25, reading 15 + 10 + 20 (the layout of the 2012 HSK 5 sample papers; every question has four choices); writing practice 10 + 5
  const examQsL5 = (sec) => {
    const out = [];
    const add = (part, q) => { out.push(Object.assign({ part, id:part + '-' + out.length, sec:PART[part].sec }, q)); };
    const E = EXAMBANK;
    const sayRev = (lines, q) => ({ zh:lines.map(l => l.zh).join(' ') + (q ? ' ' + q.zh : ''), py:lines.map(l => l.py).join(' ') + (q ? ' ' + q.py : ''), en:lines.map(l => l.en).join(' ') + (q ? ' ' + q.en : '') });
    // a conversation, a question, four choices (the first one in the bank is the right one; the order is shuffled)
    const textQ = (part, bank, n) => (part[0] === 'L' ? pickMix : pickF)(part, bank, n).forEach(e => { const order = shuffleArr(e.opts.map((o, k) => k)); const opts = order.map((k, j) => ({ v:j, label:e.opts[k].zh })); add(part, { kind:'text', ez:!!e.ez, audio:audioOf(e.say).concat([{ text:e.q.zh, pitch:1 }]), opts, ans:order.indexOf(0), rev:sayRev(e.say, e.q), right:e.opts[0].zh }); });
    if (sec === 'listening') {
      textQ('L1', E.L1, 20);
      textQ('L2', E.L2, 25);
    } else if (sec === 'reading') {
      // three passages, five numbered blanks each; one question per blank, with the whole passage in view (the blank asked about is marked 【 】)
      pickF('R1', E.R1, 3).forEach(p => {
        const parts = p.zh.split('___'), fulls = p.full;
        p.blanks.forEach((bl, k) => {
          const text = parts.map((seg, i) => seg + (i < parts.length - 1 ? (i === k ? '【' + (i + 1) + '】' : '（' + (i + 1) + '）') : '')).join('');
          const order = shuffleArr(bl.map((o, j) => j));
          add('R1', { kind:'text', text:text + '\n\nChoose the word for blank 【' + (k + 1) + '】.', opts:order.map((j, n) => ({ v:n, label:bl[j].zh })), ans:order.indexOf(0), rev:{ zh:'(' + (k + 1) + ') ' + bl[0].zh + ' · ' + fulls, py:'(' + (k + 1) + ') ' + bl[0].py + ' · ' + p.py, en:'(' + (k + 1) + ') ' + p.en }, right:bl[0].zh });
        });
      });
      // a short passage, four sentences: which one matches it?
      pickF('R2', E.R2, 10).forEach(e => { const order = shuffleArr(e.opts.map((o, k) => k)); add('R2', { kind:'text', text:e.zh, opts:order.map((k, j) => ({ v:j, label:e.opts[k].zh })), ans:order.indexOf(0), rev:{ zh:e.zh + ' → ' + e.opts[0].zh, py:e.py + ' → ' + e.opts[0].py, en:e.en }, right:e.opts[0].zh }); });
      pickF('R3', E.R3, 20).forEach(e => { const order = shuffleArr(e.opts.map((o, k) => k)); add('R3', { kind:'text', text:e.zh + '\n' + e.q.zh, opts:order.map((k, j) => ({ v:j, label:e.opts[k].zh })), ans:order.indexOf(0), rev:{ zh:e.zh + ' ' + e.q.zh, py:e.py + ' ' + e.q.py, en:e.en + ' ' + e.q.en }, right:e.opts[0].zh }); });
    } else {
      pickF('W1', E.W1, 10).forEach(e => { let order; const said = (o) => o.map(k => e.words[k]).join(''); do { order = shuffleArr(e.words.map((w, k) => k)); } while (said(order) === e.zh || (e.alts || []).indexOf(said(order)) >= 0); add('W1', { kind:'order', opts:order.map((k, j) => ({ v:j, label:e.words[k] })), ans:e.zh, alts:e.alts, rev:{ zh:e.zh, py:e.py, en:e.en }, right:e.zh }); });
      pickF('W2', E.W2, 5).forEach(e => add('W2', { kind:'type', text:e.zh, hint:e.hint, opts:[], ans:e.ans, rev:{ zh:e.full, py:e.py, en:e.en }, right:e.ans }));
    }
    return out;
  };
  // HSK 6: listening 8 + 20 + 12, reading 10 + 10 + 20 (the layout of the HSK 3.0 level 6 test, 2026); typed practice 10 + 5 without an AI
  // L2, L3 and R3 are sets: one passage with four questions, asked one after the other. An interview or a passage counts as one item for "fresh first".
  const examQsL6 = (sec) => {
    const out = [];
    const add = (part, q) => { out.push(Object.assign({ part, id:part + '-' + out.length, sec:PART[part].sec }, q)); };
    const E = EXAMBANK;
    const sayRev = (lines, q) => ({ zh:lines.map(l => l.zh).join(' ') + (q ? ' ' + q.zh : ''), py:lines.map(l => l.py).join(' ') + (q ? ' ' + q.py : ''), en:lines.map(l => l.en).join(' ') + (q ? ' ' + q.en : '') });
    const mix = (opts) => { const order = shuffleArr(opts.map((o, k) => k)); return { opts:order.map((k, j) => ({ v:j, label:opts[k].zh })), ans:order.indexOf(0), right:opts[0].zh }; };
    if (sec === 'listening') {
      pickF('L1', E.L1, 8).forEach(e => add('L1', Object.assign({ kind:'text', audio:audioOf(e.say), rev:{ zh:sayRev(e.say).zh + ' → ' + e.opts[0].zh, py:sayRev(e.say).py + ' → ' + e.opts[0].py, en:sayRev(e.say).en } }, mix(e.opts))));
      [['L2', 5], ['L3', 3]].forEach(([part, n]) => pickF(part, E[part], n).forEach(e => e.qs.forEach(x => add(part, Object.assign({ kind:'text', ez:!!x.ez, audio:audioOf(e.say).concat([{ text:x.q.zh, pitch:1 }]), rev:sayRev(e.say, x.q) }, mix(x.opts))))));
    } else if (sec === 'reading') {
      pickF('R1', E.R1, 2).forEach(p => {
        const parts = p.zh.split('___');
        p.blanks.forEach((bl, k) => {
          const text = parts.map((seg, i) => seg + (i < parts.length - 1 ? (i === k ? '【' + (i + 1) + '】' : '（' + (i + 1) + '）') : '')).join('');
          add('R1', Object.assign({ kind:'text', text:text + '\n\nChoose the word for blank 【' + (k + 1) + '】.', rev:{ zh:'(' + (k + 1) + ') ' + bl[0].zh + ' · ' + p.full, py:'(' + (k + 1) + ') ' + bl[0].py + ' · ' + p.py, en:'(' + (k + 1) + ') ' + p.en } }, mix(bl)));
        });
      });
      // the six sentences keep one order for the whole passage (as on paper); the gap asked about is marked 【 】
      pickF('R2', E.R2, 2).forEach(p => {
        const order = shuffleArr([0, 1, 2, 3, 4, 5]), opts = order.map((k, j) => ({ v:j, label:p.sents[k].zh }));
        [0, 1, 2, 3, 4].forEach(k => add('R2', { kind:'text', text:p.zh.replace('（' + (k + 1) + '）', '【' + (k + 1) + '】') + '\n\nChoose the sentence for gap 【' + (k + 1) + '】.', opts, ans:order.indexOf(k), rev:{ zh:'(' + (k + 1) + ') ' + p.sents[k].zh + ' · ' + p.full, py:'(' + (k + 1) + ') ' + p.sents[k].py + ' · ' + p.py, en:'(' + (k + 1) + ') ' + p.en }, right:p.sents[k].zh }));
      });
      pickF('R3', E.R3, 5).forEach(e => e.qs.forEach(x => add('R3', Object.assign({ kind:'text', text:e.zh + '\n\n' + x.q.zh, rev:{ zh:e.zh + ' ' + x.q.zh, py:e.py + ' ' + x.q.py, en:e.en + ' ' + x.q.en } }, mix(x.opts)))));
    } else return examQsL5(sec);   // the same typed practice as HSK 5 (10 to order, 5 characters)
    return out;
  };
  // free writing (W3/W4): marked by the AI after the section (exMark)
  const examQsFree = () => {
    const out = [], E = EXAMBANK;
    const add = (part, q) => { out.push(Object.assign({ part, id:part + '-' + out.length, sec:'writing', opts:[] }, q)); };
    if (LV === 4) pickF('W3', E.W3, 5).forEach(e => add('W3', { kind:'wsent', pic:e.pic, cap:e.cap, word:e.word, wpy:e.wpy, model:e.model, mpy:e.py, men:e.en, pts:10 }));
    else if (LV === 6) pickF('W3', E.W3, 1).forEach(e => add('W3', { kind:'wessay', prac:true, zh:e.zh, py:e.py, en:e.en, task:e.task, tpy:e.tpy, task_en:e.task_en, model:e.model, mpy:e.mpy, men:e.model_en, pts:40, min:FREE.prac || 150 }));
    else pickF('W3', E.W3, 1).forEach(e => add('W3', { kind:'wstory', pics:e.pics, model:e.model, mpy:e.py, men:e.en, pts:40, min:FREE.story || 80 }));
    pickF('W4', E.W4, 1).forEach(e => add('W4', { kind:'wessay', zh:e.zh, py:e.py, en:e.en, task:e.task, tpy:e.tpy, task_en:e.task_en, model:e.model, mpy:e.mpy, men:e.model_en, pts:LV === 4 ? 50 : 60, min:FREE.min }));
    return out;
  };
  const examQs = (sec, free) => {
    EX_DRAWN = [];   // what this draw takes (see freshOrder)
    if (free && sec === 'writing' && FREE) return examQsFree();
    if (LV === 5) return examQsL5(sec);
    if (LV === 6) return examQsL6(sec);
    if (LV === 2) return examQsL2(sec);
    if (LV === 3) return examQsL3(sec);
    if (LV === 4) return examQsL4(sec);
    const out = [];
    const add = (part, q) => { out.push(Object.assign({ part, id:part + '-' + out.length, sec:PART[part].sec }, q)); };
    const E = EXAMBANK;
    if (sec === 'listening') {
      pickTFF('L1', E.L1, 5).forEach(e => add('L1', { kind:'tf', pic:e.pic, audio:[{ text:e.zh }], ans:e.ok ? 'T' : 'F', opts:[{ v:'T', label:'✓ It matches' }, { v:'F', label:'✗ It does not match' }], rev:{ zh:e.zh, py:e.py, en:e.en, pic:e.pic }, right:e.ok ? 'It matches' : 'It does not match' }));
      pickF('L2', E.L2, 5).forEach(e => { const order = shuffleArr([0, 1, 2]); const opts = order.map((k, j) => ({ v:j, label:e.opts[k], emoji:true })); add('L2', { kind:'pic', audio:[{ text:e.zh }], opts, ans:order.indexOf(0), rev:{ zh:e.zh, py:e.py, en:e.en }, right:e.opts[0] }); });
      const s3 = pickF('L3', E.L3, 1)[0];
      shuffleArr(s3.items).forEach(it => add('L3', { kind:'match', audio:audioOf(it.say), opts:s3.opts.map((p, k) => ({ v:k, label:p, emoji:true })), ans:it.ans, rev:{ zh:it.say.map(l => l.zh).join(' '), py:it.say.map(l => l.py).join(' '), en:it.say.map(l => l.en).join(' ') }, right:s3.opts[it.ans] }));
      pickMix('L4', E.L4, 5).forEach(e => { const order = shuffleArr([0, 1, 2]); const opts = order.map((k, j) => ({ v:j, label:e.opts[k].zh })); add('L4', { kind:'text', ez:!!e.ez, audio:audioOf(e.say).concat([{ text:e.q.zh, pitch:1 }]), opts, ans:order.indexOf(0), rev:{ zh:e.say.map(l => l.zh).join(' ') + ' ' + e.q.zh, py:e.say.map(l => l.py).join(' ') + ' ' + e.q.py, en:e.say.map(l => l.en).join(' ') + ' ' + e.q.en }, right:e.opts[0].zh }); });
    } else {
      pickTFF('R1', E.R1, 5).forEach(e => add('R1', { kind:'tf', pic:e.pic, text:e.zh, ans:e.ok ? 'T' : 'F', opts:[{ v:'T', label:'✓ It matches' }, { v:'F', label:'✗ It does not match' }], rev:{ zh:e.zh, py:e.py, en:e.en, pic:e.pic }, right:e.ok ? 'It matches' : 'It does not match' }));
      const s2 = pickF('R2', E.R2, 1)[0];
      shuffleArr(s2.items).forEach(it => add('R2', { kind:'match', text:it.zh, opts:s2.opts.map((p, k) => ({ v:k, label:p, emoji:true })), ans:it.ans, rev:{ zh:it.zh, py:it.py, en:it.en }, right:s2.opts[it.ans] }));
      const s3 = pickF('R3', E.R3, 1)[0];
      const p3 = shuffleArr([0, 1, 2, 3, 4]);
      s3.items.forEach(it => add('R3', { kind:'match', text:it.zh, opts:p3.map((k, j) => ({ v:j, label:s3.opts[k].zh })), ans:p3.indexOf(it.ans), rev:{ zh:it.zh + ' ' + s3.opts[it.ans].zh, py:it.py + ' ' + s3.opts[it.ans].py, en:it.en + ' ' + s3.opts[it.ans].en }, right:s3.opts[it.ans].zh }));
      const s4 = pickF('R4', E.R4, 1)[0];
      const p4 = shuffleArr([0, 1, 2, 3, 4]);
      s4.items.forEach(it => add('R4', { kind:'match', text:it.zh, opts:p4.map((k, j) => ({ v:j, label:s4.opts[k].zh })), ans:p4.indexOf(it.ans), rev:{ zh:it.full, py:it.py, en:it.en }, right:s4.opts[it.ans].zh }));
    }
    return out;
  };

  // ---------- Chinese voice (the browser's own text-to-speech) ----------
  // The old code used the first Chinese voice the browser listed, which on a phone is often a basic one
  // (or a Cantonese or Taiwan one) even when a better voice is installed. Now: Mandarin voices only, best quality first,
  // and the learner can pick one by hand.
  const VOICE_SAMPLE = '你好，很高兴认识你。';
  const QUALITY_LABEL = ['Compact', 'Standard', 'Enhanced', 'Premium'];
  const allVoices = () => { try { return (window.speechSynthesis && window.speechSynthesis.getVoices()) || []; } catch (e) { return []; } };
  const voiceLang = (v) => String(v.lang || '').replace('_', '-').toLowerCase();
  // Mandarin-capable voices. Cantonese (zh-HK, yue) is left out because it is a different language.
  const isMandarinVoice = (v) => /^(zh|cmn)/.test(voiceLang(v)) && !/^(zh-hk|zh-yue|yue)/.test(voiceLang(v));
  // iPhone and Mac voices carry "premium", "enhanced" or "compact" in their id or name; other platforms mostly do not say.
  const voiceQuality = (v) => {
    const id = String(v.voiceURI || '') + ' ' + String(v.name || '');
    if (/premium/i.test(id)) return 3;
    if (/enhanced|neural|natural/i.test(id)) return 2;
    if (/compact/i.test(id)) return 0;
    return 1;
  };
  const voiceRegion = (v) => (/^(zh-cn|zh-hans|cmn-cn|cmn-hans|zh-sg)/.test(voiceLang(v)) ? 2 : 1);
  const rankedVoices = () => allVoices().filter(isMandarinVoice).sort((a, b) =>
    voiceQuality(b) - voiceQuality(a) || voiceRegion(b) - voiceRegion(a) || String(a.name).localeCompare(String(b.name)));
  const pickVoice = (id) => (id && rankedVoices().find(v => v.voiceURI === id)) || rankedVoices()[0] || null;

  // The "Which word fits?" options are authored with the answer first, so they must be shuffled when shown.
  // The order is fixed for a question within one page load (so it does not jump around when you tap), and differs between visits.
  const GAP_SEED = Math.floor(Math.random() * 1e9);
  const seededShuffle = (arr, seed) => {
    const a = arr.slice();
    let t = seed >>> 0;
    const rnd = () => { t = (t + 0x6D2B79F5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  };

  // ---- sounds: tiny synthesised tones (no audio files). On by default; Settings has a switch. ----
  const SFX = (() => {
    let ctx = null;
    const ensure = () => {
      try {
        if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; ctx = new C(); }
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
      } catch (e) { return null; }
    };
    const tone = (c, f, at, dur, type, vol) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(f, at);
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g); g.connect(c.destination); o.start(at); o.stop(at + dur + 0.03);
    };
    // noise for the travel sounds (engine, wheels, steps, waves, wind), made once
    let nbuf = null;
    const noise = (c, at, dur, vol, ftype, f0, f1, q) => {
      if (!nbuf) { nbuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = nbuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
      const src = c.createBufferSource(); src.buffer = nbuf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = ftype || 'lowpass'; f.Q.value = q || 0.8; f.frequency.setValueAtTime(f0, at); if (f1) f.frequency.exponentialRampToValueAtTime(f1, at + dur);
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.4, dur * 0.3)); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      src.connect(f); f.connect(g); g.connect(c.destination); src.start(at, Math.random()); src.stop(at + dur + 0.05);
      return g;
    };
    const hit = (c, at, f0, vol, dur) => { const g = noise(c, at, dur || 0.09, vol, 'lowpass', f0); g.gain.cancelScheduledValues(at); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + (dur || 0.09)); };
    const SOUNDS = {
      // the travel moment: a plane climbing away, a train (horn, then wheels over the joints), footsteps; then the stamp
      plane:(c, t) => { noise(c, t, 2.6, 0.07, 'lowpass', 260, 1400); noise(c, t + 0.6, 1.8, 0.04, 'bandpass', 900, 300, 1.2); const o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(72, t); o.frequency.exponentialRampToValueAtTime(118, t + 2.2); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.018, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4); const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; o.connect(lp); lp.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 2.5); },
      train:(c, t) => { tone(c, 311.1, t, 0.55, 'triangle', 0.05); tone(c, 370, t, 0.55, 'triangle', 0.045); tone(c, 311.1, t + 0.62, 0.35, 'triangle', 0.04); tone(c, 370, t + 0.62, 0.35, 'triangle', 0.035);
        for (let i = 0; i < 5; i++) { const a = t + 1.1 + i * 0.3; hit(c, a, 1600, 0.06, 0.05); hit(c, a + 0.11, 1300, 0.05, 0.05); } },
      walk: (c, t) => { for (let i = 0; i < 6; i++) hit(c, t + i * 0.36, i % 2 ? 380 : 320, 0.13, 0.11); },
      stamp:(c, t) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.16); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22); o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.25); hit(c, t, 900, 0.12, 0.06); },
      pop:  (c, t) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(1250, t + 0.07); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12); o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.14); },
      // a must-see: a slower, glittering reveal; a souvenir: a little two-note "oh!"
      gold: (c, t) => { [1046.5, 1318.5, 1568, 2093, 2637, 3136].forEach((f, i) => tone(c, f, t + i * 0.06, 0.55, 'triangle', 0.045)); tone(c, 523.25, t, 1.1, 'sine', 0.06); tone(c, 784, t + 0.2, 1, 'sine', 0.05); noise(c, t, 1.2, 0.012, 'highpass', 6000); },
      found:(c, t) => { tone(c, 1174.66, t, 0.25, 'sine', 0.09); tone(c, 1760, t + 0.13, 0.45, 'sine', 0.09); tone(c, 2349.3, t + 0.13, 0.4, 'triangle', 0.03); },
      // a few seconds of where you land, under the moment: waves on the coast, wind on the plateaus and grasslands, birds in the hills
      waves:(c, t) => { for (let i = 0; i < 2; i++) noise(c, t + i * 1.5, 2.1, 0.05, 'lowpass', 380, 1100); noise(c, t, 3.6, 0.012, 'highpass', 3000); },
      wind: (c, t) => { noise(c, t, 3.6, 0.045, 'bandpass', 380, 900, 3); noise(c, t + 1, 2.6, 0.03, 'bandpass', 700, 420, 4); },
      birds:(c, t) => { [[0.3, 2600], [0.55, 3100], [1.4, 2900], [1.62, 3400], [2.5, 2700], [2.7, 3200]].forEach(b => { const o = c.createOscillator(), g = c.createGain(), a = t + b[0]; o.type = 'sine'; o.frequency.setValueAtTime(b[1], a); o.frequency.exponentialRampToValueAtTime(b[1] * 1.35, a + 0.07); o.frequency.exponentialRampToValueAtTime(b[1] * 0.9, a + 0.13); g.gain.setValueAtTime(0.0001, a); g.gain.exponentialRampToValueAtTime(0.03, a + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, a + 0.15); o.connect(g); g.connect(c.destination); o.start(a); o.stop(a + 0.17); }); noise(c, t, 3.4, 0.01, 'lowpass', 900); },
      ok:   (c, t) => { tone(c, 880, t, 0.14, 'sine', 0.11); tone(c, 1318.5, t + 0.085, 0.2, 'sine', 0.11); },
      bad:  (c, t) => { tone(c, 262, t, 0.16, 'triangle', 0.1); tone(c, 196, t + 0.1, 0.24, 'triangle', 0.1); },
      done: (c, t) => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, f, t + i * 0.11, 0.3, 'sine', 0.1)); tone(c, 1046.5, t + 0.44, 0.5, 'triangle', 0.06); },
      ach:  (c, t) => { [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => tone(c, f, t + i * 0.09, 0.45, 'sine', 0.09)); },
      chest:(c, t) => { tone(c, 110, t, 0.18, 'sawtooth', 0.05); tone(c, 165, t + 0.1, 0.16, 'sawtooth', 0.04); [1046.5, 1318.5, 1568, 2093, 1568, 2093, 2637].forEach((f, i) => tone(c, f, t + 0.55 + i * 0.07, 0.3, 'triangle', 0.07)); tone(c, 784, t + 0.55, 0.9, 'sine', 0.06); },
      fly:  (c, t) => { [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, f, t + i * 0.08, 0.4, 'triangle', 0.08)); tone(c, 1318.5, t + 0.5, 0.6, 'sine', 0.07); }
    };
    const play = (name, force) => {
      try {
        if (!force && prefGet('sound', true) === false) return;
        if (window.SHANLU_MUTE_SFX) { window.__sfxLog = (window.__sfxLog || []).concat([name]); return; }   // (the browser tests listen instead of playing)
        const c = ensure(); if (!c || !SOUNDS[name]) return;
        SOUNDS[name](c, c.currentTime + 0.01);
      } catch (e) {}
    };
    // browsers only let a page make sound after the first tap or key press
    const unlock = () => { ensure(); };
    ['pointerdown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, unlock, { once:true, passive:true }));
    return { play };
  })();
  // ---- milestones and achievements: each one is earned once, when its test becomes true. `m` is what achMetrics() measured; `prog` (optional) gives [now, goal] for the bar on the Achievements page ----
  const AGROUPS = ['Streaks', 'Words', 'Path', 'Grammar', 'Sounds', 'Habits', 'Collecting', 'Journey', 'Levels', 'Friends'];
  const streakM = (n, icon, title, desc) => ({ id:'streak' + n, grp:'Streaks', icon, title, desc, hint:'Study ' + n + ' days in a row.', test:m => m.streak >= n, prog:m => [m.streak, n] });
  const wordsM = (n, icon, title, desc) => ({ id:'words' + n, grp:'Words', icon, title, desc, hint:'Get ' + n.toLocaleString('en-US') + ' words into memory.', test:m => m.words >= n, prog:m => [m.words, n] });
  const MILESTONES = [
    streakM(3, '🔥', '3-day streak', 'Three days in a row. The habit is starting.'),
    streakM(7, '🔥', 'A full week', '7 days in a row. That is real consistency.'),
    streakM(14, '🔥', 'Two weeks strong', '14 days in a row.'),
    streakM(30, '🔥', 'A month of Chinese', '30 days in a row. Most people never get here.'),
    streakM(100, '🔥', '100-day streak', 'One hundred days. Remarkable.'),
    wordsM(10, '🌱', 'First 10 words', 'Ten words are in your memory.'),
    wordsM(50, '🌿', '50 words', 'Fifty words you can recall.'),
    wordsM(100, '🌳', '100 words', 'A hundred words in memory.'),
    wordsM(250, '⛰️', '250 words', 'A quarter of a thousand.'),
    wordsM(500, '🏔️', '500 words', 'Half a thousand words. You can read real sentences now.'),
    wordsM(1000, '🚀', '1,000 words', 'One thousand words in memory.'),
    { id:'lesson1', grp:'Grammar', icon:'📘', title:'First grammar lesson', desc:'You passed your first grammar lesson.', hint:'Pass a grammar lesson (80% or more).', test:m => m.lessons >= 1 },
    { id:'lessons10', grp:'Grammar', icon:'📚', title:'10 grammar lessons', desc:'Ten lessons passed.', hint:'Pass 10 grammar lessons.', test:m => m.lessons >= 10, prog:m => [m.lessons, 10] },
    { id:'gmaster1', grp:'Grammar', icon:'✍️', title:'First grammar point mastered', desc:'You wrote it yourself and got it right, more than once.', hint:'Master a grammar point in Grammar review: write it correctly more than once.', test:m => m.gmastered >= 1 },
    { id:'gmaster10', grp:'Grammar', icon:'🧩', title:'10 points mastered', desc:'Ten grammar points are truly yours.', hint:'Master 10 grammar points.', test:m => m.gmastered >= 10, prog:m => [m.gmastered, 10] },
    { id:'gmaster50', grp:'Grammar', icon:'🏛️', title:'50 points mastered', desc:'Fifty grammar points. That is a solid foundation.', hint:'Master 50 grammar points.', test:m => m.gmastered >= 50, prog:m => [m.gmastered, 50] },
    { id:'gwrite1', grp:'Grammar', icon:'💬', title:'Your own sentence', desc:'You wrote a sentence from scratch and the checker passed it.', hint:'Write a sentence in Grammar review that gets a pass.', test:m => m.gwrote >= 1 },
    { id:'perfect', grp:'Habits', icon:'💯', title:'Flawless session', desc:'A full Review session with every card right first time.', hint:'Finish a Review session of 10 or more cards without missing or struggling on any.', test:m => !!m.ev.perfect },
    { id:'comeback', grp:'Habits', icon:'👋', title:'Welcome back', desc:'You came back after a week or more away. That is what counts.', hint:'Study again after 7 or more days away.', test:m => !!m.ev.comeback },
    { id:'early', grp:'Habits', icon:'🌅', title:'Early bird', desc:'Studying before 8 in the morning.', hint:'Study between 4 and 8 in the morning.', test:m => !!m.ev.early },
    { id:'night', grp:'Habits', icon:'🌙', title:'Night owl', desc:'Studying late at night.', hint:'Study between 10 at night and 4 in the morning.', test:m => !!m.ev.night },
    { id:'rev100', grp:'Habits', icon:'⚡', title:'100 reviews in a day', desc:'One hundred cards answered in a single day.', hint:'Answer 100 Review cards in one day.', test:m => !!m.ev.rev100 },
    { id:'goal7', grp:'Habits', icon:'🎯', title:'Goal getter', desc:'Hit your daily goal 7 days in a row.', hint:'Reach your daily goal 7 days in a row.', test:m => m.goalRun >= 7, prog:m => [m.goalRun, 7] },
    { id:'path1', grp:'Path', icon:'👣', title:'First step on the Path', desc:'You finished your first stop on the Path.', hint:'Finish a stop on the Path.', test:m => m.pathStops >= 1 },
    { id:'path10', grp:'Path', icon:'🥾', title:'10 steps', desc:'Ten stops walked.', hint:'Finish 10 stops on the Path.', test:m => m.pathStops >= 10, prog:m => [m.pathStops, 10] },
    { id:'path50', grp:'Path', icon:'🧗', title:'50 steps', desc:'Fifty stops. The trail is behind you now.', hint:'Finish 50 stops on the Path.', test:m => m.pathStops >= 50, prog:m => [m.pathStops, 50] },
    { id:'path150', grp:'Path', icon:'🏕️', title:'150 steps', desc:'A hundred and fifty stops walked.', hint:'Finish 150 stops on the Path.', test:m => m.pathStops >= 150, prog:m => [m.pathStops, 150] },
    { id:'pathunit1', grp:'Path', icon:'🚩', title:'First unit finished', desc:'Every stop in a unit, done.', hint:'Finish every stop in one unit of the Path.', test:m => m.pathUnits >= 1 },
    { id:'pathunit5', grp:'Path', icon:'🗻', title:'5 units finished', desc:'Five units of the Path complete.', hint:'Finish 5 units of the Path.', test:m => m.pathUnits >= 5, prog:m => [m.pathUnits, 5] },
    { id:'pathlevel', grp:'Path', icon:'🏔️', title:'Whole level walked', desc:'You walked every stop of a level. The summit is next.', hint:'Finish every stop of one level on the Path.', test:m => m.pathLevels >= 1 },
    { id:'fullday', grp:'Path', icon:'📅', title:'A full day\'s plan', desc:'A Path step, your Review and your Grammar review, all in one day.', hint:'In one day: finish a Path step, a Review session and a Grammar review.', test:m => !!m.fullDay },
    { id:'py1', grp:'Sounds', icon:'🔤', title:'First Pinyin lesson', desc:'You finished your first Pinyin and tones lesson.', hint:'Finish a lesson in Pinyin and tones.', test:m => m.pyDone >= 1 },
    { id:'pyall', grp:'Sounds', icon:'🎼', title:'Pinyin and tones: done', desc:'Every lesson of the sound course finished.', hint:'Finish every Pinyin and tones lesson.', test:m => m.pyTotal > 0 && m.pyDone >= m.pyTotal, prog:m => [m.pyDone, m.pyTotal] },
    { id:'scene1', grp:'Sounds', icon:'🎙️', title:'First conversation', desc:'You said a whole scene out loud.', hint:'Finish a Speak scene.', test:m => m.scenes >= 1 },
    { id:'scene5', grp:'Sounds', icon:'🗣️', title:'5 conversations', desc:'Five scenes spoken.', hint:'Finish 5 Speak scenes.', test:m => m.scenes >= 5, prog:m => [m.scenes, 5] },
    { id:'sceneall', grp:'Sounds', icon:'🎭', title:'Every scene', desc:'All the Speak scenes of a level, done.', hint:'Finish every Speak scene of a level.', test:m => m.scenesAll },
    { id:'mean1', grp:'Sounds', icon:'💡', title:'First translation', desc:'You heard a clip and said what it means in English.', hint:'Get a clip right in the Meaning mode of the Listening lab.', test:m => m.meanings >= 1 },
    { id:'mean10', grp:'Sounds', icon:'🌟', title:'10 translations', desc:'Ten clips understood without reading a thing.', hint:'Get 10 clips right in the Meaning mode.', test:m => m.meanings >= 10, prog:m => [m.meanings, 10] },
    { id:'clip1', grp:'Sounds', icon:'🎧', title:'First clip', desc:'You tried your first Listening lab clip.', hint:'Try a clip in the Listening lab.', test:m => m.clips >= 1 },
    { id:'ta1', grp:'Grammar', icon:'🔀', title:'Told them apart', desc:'You played a round of Tell them apart.', hint:'Play a round of Tell them apart in Games.', test:m => m.taRounds >= 1 },
    { id:'taperfect', grp:'Grammar', icon:'🎯', title:'Sharp eye', desc:'Every card right in a round of Tell them apart.', hint:'Get every card right in a round of Tell them apart (Games).', test:m => m.taPerfect >= 1 },
    { id:'mw1', grp:'Grammar', icon:'🧮', title:'Counting things right', desc:'Every card right in a round of Measure words.', hint:'Get every card right in a round of Measure words (Games).', test:m => m.mwPerfect >= 1 },
    { id:'qfall', grp:'Sounds', icon:'🔢', title:'Numbers at speed', desc:'Every step of Quick-fire numbers is open: numbers, prices, times, dates and phone numbers.', hint:'Get 8 of 10 in each step of Quick-fire numbers (Games).', test:m => m.qfSteps >= 6, prog:m => [m.qfSteps, 6] },
    { id:'fast125', grp:'Sounds', icon:'🐇', title:'Quick ear', desc:'You cleared the 1.25× speed rung on a clip or a conversation.', hint:'Get every word of a Dictation clip, or every question of a listening passage, right after hearing it only at 1.25× or faster.', test:m => m.rung125 >= 1 },
    { id:'fast15', grp:'Sounds', icon:'⚡', title:'1.5× club', desc:'Every word or every answer right at one and a half times normal speed. Faster than most people talk.', hint:'Clear the 1.5× speed rung on a Dictation clip or a listening passage.', test:m => m.rung15 >= 1 },
    { id:'noisy', grp:'Sounds', icon:'☕', title:'Noisy room', desc:'Every word or every answer right with a busy room under the clip.', hint:'In the listening lab or a listening passage, pick a room (Café, Street or Metro) at Busy or Loud, then get a whole Dictation clip or every question of a passage right.', test:m => m.nzwin >= 1 },
    { id:'noisy10', grp:'Sounds', icon:'🚇', title:'Rush hour ear', desc:'Ten clips or conversations right in a busy room.', hint:'Get a Dictation clip or a listening passage all right with a Busy or Loud room under it, 10 times.', test:m => m.nzwin >= 10, prog:m => [m.nzwin, 10] },
    { id:'fast15x10', grp:'Sounds', icon:'🏎️', title:'1.5× regular', desc:'Ten clips or conversations cleared at 1.5×.', hint:'Clear the 1.5× speed rung 10 times (different clips or passages).', test:m => m.rung15 >= 10, prog:m => [m.rung15, 10] },
    { id:'clip10', grp:'Sounds', icon:'👂', title:'10 clips', desc:'Ten clips from the Listening lab.', hint:'Try 10 Listening lab clips.', test:m => m.clips >= 10, prog:m => [m.clips, 10] },
    { id:'hub1', grp:'Collecting', icon:'🌐', title:'Word family complete', desc:'Every word that shares one character, started.', hint:'Start every word in one Shared character family.', test:m => m.hubs >= 1 },
    { id:'hub10', grp:'Collecting', icon:'🪢', title:'10 word families', desc:'Ten shared characters, all their words started.', hint:'Finish 10 Shared character families.', test:m => m.hubs >= 10, prog:m => [m.hubs, 10] },
    { id:'sv1', grp:'Collecting', icon:'🎁', title:'First souvenir', desc:'You found a souvenir hidden in one of the stops.', hint:'Unlock a Journey stop that hides a souvenir.', test:m => m.jy.sv >= 1 },
    { id:'sv10', grp:'Collecting', icon:'🧧', title:'10 souvenirs', desc:'Ten keepsakes on the shelf.', hint:'Find 10 souvenirs.', test:m => m.jy.sv >= 10, prog:m => [m.jy.sv, 10] },
    { id:'sv25', grp:'Collecting', icon:'🏮', title:'25 souvenirs', desc:'Twenty-five keepsakes. The shelf is filling up.', hint:'Find 25 souvenirs.', test:m => m.jy.sv >= 25, prog:m => [m.jy.sv, 25] },
    { id:'sv50', grp:'Collecting', icon:'🪭', title:'50 souvenirs', desc:'Fifty keepsakes from all over China.', hint:'Find 50 souvenirs.', test:m => m.jy.sv >= 50, prog:m => [m.jy.sv, 50] },
    { id:'svregion', grp:'Collecting', icon:'🧺', title:'A region\'s shelf complete', desc:'Every souvenir hidden in one region, found.', hint:'Find every souvenir of one region.', test:m => m.jy.svRegions >= 1 },
    { id:'svall', grp:'Collecting', icon:'🏺', title:'Every souvenir', desc:'The whole shelf. Nothing is left hidden.', hint:'Find every souvenir.', test:m => m.jy.svTotal > 0 && m.jy.sv >= m.jy.svTotal, prog:m => [m.jy.sv, m.jy.svTotal] },
    { id:'topic1', grp:'Collecting', icon:'🕸️', title:'Topic complete', desc:'Every word in one topic web has been started.', hint:'Start every word of one topic. The Path and the Archive both get you there.', test:m => !!m.topic },
    { id:'jy1', grp:'Journey', icon:'✈️', title:'Boarding pass', desc:'Your first flight in. The Journey has begun.', hint:'Spend coins on your first stop.', test:m => m.jy.n >= 1 },
    { id:'jy10', grp:'Journey', icon:'🧭', title:'10 stops', desc:'Ten places, dishes and traditions discovered.', hint:'Unlock 10 stops.', test:m => m.jy.n >= 10, prog:m => [m.jy.n, 10] },
    { id:'jy50', grp:'Journey', icon:'🗺️', title:'50 stops', desc:'Fifty stops. The map is filling in.', hint:'Unlock 50 stops.', test:m => m.jy.n >= 50, prog:m => [m.jy.n, 50] },
    { id:'jy200', grp:'Journey', icon:'🚆', title:'200 stops', desc:'Two hundred stops along the way.', hint:'Unlock 200 stops.', test:m => m.jy.n >= 200, prog:m => [m.jy.n, 200] },
    { id:'jy500', grp:'Journey', icon:'🌏', title:'500 stops', desc:'Five hundred stops. You have seen a lot of the Chinese-speaking world.', hint:'Unlock 500 stops.', test:m => m.jy.n >= 500, prog:m => [m.jy.n, 500] },
    { id:'jy1000', grp:'Journey', icon:'🧳', title:'1,000 stops', desc:'A thousand stops. Seasoned traveller.', hint:'Unlock 1,000 stops.', test:m => m.jy.n >= 1000, prog:m => [m.jy.n, 1000] },
    { id:'jystamp1', grp:'Journey', icon:'🛂', title:'First stamp', desc:'You finished a region and your passport is stamped.', hint:'Unlock every stop in one region.', test:m => m.jy.stamps >= 1 },
    { id:'jystamp5', grp:'Journey', icon:'📕', title:'5 stamps', desc:'Five regions stamped.', hint:'Finish 5 regions.', test:m => m.jy.stamps >= 5, prog:m => [m.jy.stamps, 5] },
    { id:'jystamp10', grp:'Journey', icon:'📗', title:'10 stamps', desc:'Ten regions stamped.', hint:'Finish 10 regions.', test:m => m.jy.stamps >= 10, prog:m => [m.jy.stamps, 10] },
    { id:'jystamp20', grp:'Journey', icon:'📘', title:'20 stamps', desc:'Twenty regions stamped.', hint:'Finish 20 regions.', test:m => m.jy.stamps >= 20, prog:m => [m.jy.stamps, 20] },
    { id:'jystampall', grp:'Journey', icon:'🏅', title:'Every stamp', desc:'Every region in your passport. You have been everywhere.', hint:'Finish every region.', test:m => m.jy.total > 0 && m.jy.stamps >= m.jy.total, prog:m => [m.jy.stamps, m.jy.total] },
    { id:'jycity1', grp:'Journey', icon:'🏙️', title:'City explored', desc:'You saw every stop in a city.', hint:'Unlock every stop in one city.', test:m => m.jy.cities >= 1 },
    { id:'jycity25', grp:'Journey', icon:'🌆', title:'25 cities explored', desc:'Twenty-five cities, every stop seen.', hint:'Finish 25 cities.', test:m => m.jy.cities >= 25, prog:m => [m.jy.cities, 25] },
    { id:'jydish10', grp:'Journey', icon:'🥟', title:'10 dishes', desc:'Ten local dishes tried, in spirit.', hint:'Unlock 10 dishes.', test:m => m.jy.dish >= 10, prog:m => [m.jy.dish, 10] },
    { id:'jydish100', grp:'Journey', icon:'🍜', title:'100 dishes', desc:'A hundred dishes. You know what to order.', hint:'Unlock 100 dishes.', test:m => m.jy.dish >= 100, prog:m => [m.jy.dish, 100] },
    { id:'jyattr25', grp:'Journey', icon:'⛰️', title:'25 sights', desc:'Twenty-five attractions seen.', hint:'Unlock 25 attractions.', test:m => m.jy.attr >= 25, prog:m => [m.jy.attr, 25] },
    { id:'jycult25', grp:'Journey', icon:'🎎', title:'25 traditions', desc:'Twenty-five pieces of culture learned.', hint:'Unlock 25 culture stops.', test:m => m.jy.cult >= 25, prog:m => [m.jy.cult, 25] },
    { id:'exam1', grp:'Levels', icon:'🎓', title:'Level exam passed', desc:'You passed a level exam.', hint:'Pass both sections of a level exam.', test:m => m.exams >= 1 },
    { id:'friend1', grp:'Friends', icon:'🤝', title:'Study buddies', desc:'You are in a group with a friend.', hint:'Join a friends group with at least one other person.', test:m => m.frMembers >= 2 },
    { id:'leader', grp:'Friends', icon:'🏆', title:'Top of the board', desc:'Most study minutes this week in your group.', hint:'Study more minutes this week than every friend in your group.', test:m => !!m.frLeader }
  ];
  // one set per level: every lesson passed, every word started, and the first step into each level above HSK 1
  for (let n = 1; n <= LVL.MAX_LEVEL; n++) {
    ((k) => {
      MILESTONES.push({ id:'gram' + k, grp:'Grammar', icon:'📗', title:'All HSK ' + k + ' lessons', desc:'Every HSK ' + k + ' grammar lesson passed.', hint:'Pass every HSK ' + k + ' grammar lesson.', test:m => !!m.lv[k] && m.lv[k].lessonsTotal > 0 && m.lv[k].lessonsDone >= m.lv[k].lessonsTotal, prog:m => m.lv[k] ? [m.lv[k].lessonsDone, m.lv[k].lessonsTotal] : null });
      MILESTONES.push({ id:'all' + k, grp:'Collecting', icon:'🗂️', title:'Every HSK ' + k + ' word', desc:'All HSK ' + k + ' words have been started.', hint:'Start every HSK ' + k + ' word.', test:m => !!m.lv[k] && m.lv[k].total > 0 && m.lv[k].started >= m.lv[k].total, prog:m => m.lv[k] ? [m.lv[k].started, m.lv[k].total] : null });
      if (k > 1) MILESTONES.push({ id:'lvstart' + k, grp:'Levels', icon:'🪜', title:'On to HSK ' + k, desc:'Your first HSK ' + k + ' word.', hint:'Start your first HSK ' + k + ' word.', test:m => !!m.lv[k] && m.lv[k].started >= 1 });
    })(n);
  }
  // A small bar at the top (outside the page that is redrawn) that names an error, so a stuck page can be explained instead of just sitting there
  function showErr(e, kind) {
    try {
      const msg = String(e && e.message || e).slice(0, 200); const where = String((e && e.stack || '').split('\n')[1] || '').replace(/^\s*at\s+/, '').slice(-90);
      try { localStorage.setItem('shanlu-lasterr', JSON.stringify({ at:new Date().toISOString(), kind, msg, where, screen:window.shanlu && window.shanlu.state.screen, item:window.shanlu && window.shanlu.state.rq && window.shanlu.state.rq[0] })); } catch (x) {}
      let b = document.getElementById('render-err');
      if (!b) { b = document.createElement('div'); b.id = 'render-err'; b.className = 'banner bad'; b.setAttribute('role', 'alert'); document.body.insertBefore(b, document.body.firstChild); }
      b.dataset.kind = kind;
      b.textContent = (kind === 'draw' ? 'The page hit a snag and skipped a card. ' : 'Something went wrong. ') + 'If it keeps happening, send this: ' + msg + (where ? ' (' + where + ')' : '') + ' ';
      const r = document.createElement('button'); r.textContent = 'Reload'; r.onclick = () => location.reload(); b.appendChild(r);
      clearTimeout(showErr.t); showErr.t = setTimeout(() => { const o = document.getElementById('render-err'); if (o) o.remove(); }, 30000);
    } catch (x) {}
  }
  class Component extends DCLogic {
    state = loadState();
    timers = [];
    saveTimer = null;

    // If drawing the page ever throws, nothing on screen updates again and every button seems dead. So: catch it, say what happened
    // (the message is also kept in localStorage 'shanlu-lasterr'), drop the Review card that was being drawn, and carry on.
    rFails = 0;
    _render() {
      try { super._render(); this.rFails = 0; this.focusTyped(); this.sfxWatch(); this.pathJumpWatch(); }
      catch (e) {
        showErr(e, 'draw');
        const S = this.state; this.rFails++;
        if (this.rFails > 3) return;
        this.quizQs = []; this.rvKey = null; this.rLast = null;
        if (S.screen === 'review' && S.rq && S.rq.length) this.setState({ rq:S.rq.slice(1), rcomplete:S.rq.length <= 1, rflip:false, rpy:false, qchecked:false, qchoice:null, qtyped:'', qfeed:'' });
        else this.setState({ screen:'home' });
      }
    }

    setState(patch) {
      if (typeof patch === 'function') patch = patch(this.state);
      const S = this.state;
      if (patch.dayMin !== undefined && patch.dayMin !== S.dayMin && !this.noMin) {   // (not when a sync only brings in another device's numbers)
        const td = ymd(new Date());
        const ml = Object.assign({}, S.minLog); ml[td] = patch.dayMin;
        const ks = Object.keys(ml).sort(); while (ks.length > 60) delete ml[ks.shift()];
        const md = Object.assign({}, S.minDev); md[td] = Object.assign({}, md[td], { [DEVICE]: ((md[td] && md[td][DEVICE]) || 0) + Math.max(0, patch.dayMin - S.dayMin) });   // this device's own minutes: only what was added here
        const kd = Object.keys(md).sort(); while (kd.length > 60) delete md[kd.shift()];
        patch = Object.assign({}, patch, { minLog:ml, minDev:md });
        // today's minutes by plan row (Today shows them on a row once it is done): counted where the minutes were earned
        const sc = patch.screen || S.screen;
        const act = sc === 'review' ? 'review' : sc === 'greview' ? 'grv' : sc === 'path' || sc === 'plesson' || sc === 'passage' || sc === 'grammar' ? 'path' : sc === 'speak' || sc === 'sprint' ? 'speak' : '';
        const dm = patch.dayMin - S.dayMin;
        if (act && dm > 0) { const da = S.dayAct && S.dayAct.d === td ? Object.assign({}, S.dayAct) : { d:td }; da[act] = (da[act] || 0) + dm; patch.dayAct = da; }
      }
      // coins earned here go into this device's own count (see mergeCoins in sync.js); not when a sync brings in another device's coins
      if (patch.xp !== undefined && patch.xp > (S.xp || 0) && !this.noMin && !this.noSync && patch.xpDev === undefined) {
        let had = 0; Object.keys(S.xpDev || {}).forEach(k => { had += Number(S.xpDev[k]) || 0; });
        const base = typeof S.xpBase === 'number' ? S.xpBase : Math.max(0, (S.xp || 0) - had);   // a save from before the ledger: everything so far is the base
        const dev = Object.assign({}, S.xpDev); dev[DEVICE] = (Number(dev[DEVICE]) || 0) + (patch.xp - (S.xp || 0));
        patch = Object.assign({}, patch, { xpDev:dev, xpBase:base });
      } else if (patch.xp !== undefined && patch.xp < (S.xp || 0) && !this.noMin && !this.noSync && patch.xpDev === undefined) {
        // coins never go down in normal use (a reset starts a new save); if something lowers them here, the counts start again from the new total
        patch = Object.assign({}, patch, { xpDev:{}, xpBase:patch.xp });
      }
      const gained = (patch.xp !== undefined && patch.xp > S.xp) || (patch.dayMin !== undefined && patch.dayMin > S.dayMin);
      if (gained) {
        const t = ymd(new Date());
        { const h = new Date().getHours(); const ev = this.achEv || (this.achEv = {}); if (h >= 4 && h < 8) ev.early = 1; else if (h >= 22 || h < 4) ev.night = 1; }
        if (!S.activity[t]) {
          try { let last = ''; readAllStores().forEach(st => Object.keys(st.activity || {}).concat(st.lastActive ? [st.lastActive] : []).forEach(d => { if (d < t && d > last) last = d; })); if (last && (Date.parse(t) - Date.parse(last)) / 864e5 >= 7) (this.achEv || (this.achEv = {})).comeback = 1; } catch (e) {}
          const act = Object.assign({}, S.activity); act[t] = true;
          const keys = Object.keys(act).sort();
          while (keys.length > 60) delete act[keys.shift()];
          // the streak goes by the person's last study day on any level (each level keeps its own copy), and shields cover missed days (H1)
          let last = S.lastActive || '', base = S.streak || 0;
          try { readAllStores().forEach(st => { if (st.lastActive && st.lastActive > last) { last = st.lastActive; base = st.streak || 0; } else if (st.lastActive && st.lastActive === last) base = Math.max(base, st.streak || 0); }); } catch (e) {}
          let streak = 1; const sh = shieldGet(); let shCh = false, earned = false;
          if (last === t) streak = Math.max(1, base);   // already studied today, on another level
          else if (last === daysAgo(1)) streak = base + 1;
          else if (last && base > 0) { const miss = missedSince(last, t); if (miss <= sh.n) { streak = base + 1; for (let k = miss; k >= 1; k--) sh.used.push(daysAgo(k)); sh.n -= miss; shCh = true; } }
          if (last !== t && streak % SHIELD_EVERY === 0 && sh.e !== streak && sh.n < SHIELD_MAX) { sh.n++; sh.e = streak; shCh = earned = true; }
          if (shCh) { sh.used = sh.used.slice(-30); prefSet('shield', sh); }
          if (earned) { const n = sh.n; setTimeout(() => { this.setState({ msQueue:(this.state.msQueue || []).concat([{ icon:'🛡️', title:'Streak shield earned', desc:streak + ' days in a row. If you miss a day, a shield keeps your streak going (you hold ' + n + ').' }]) }); this.msArm(); }, 0); }
          patch = Object.assign({}, patch, { activity:act, streak, lastActive:t });
        }
      }
      // enough XP for another Journey stop: the XP pill glows (see jyView) and a small note says so for a few seconds
      if (patch.xp !== undefined && patch.xp > S.xp && JY && JWORLD) {
        try {
          const st = jyRead();
          if (st && st.reg) {
            const before = totalXp(S), after = before + (patch.xp - S.xp);
            if (JY.meter(after, st).ready > JY.meter(before, st).ready) {
              patch = Object.assign({}, patch, { jyPing:Date.now() });
              clearTimeout(this.pingTimer); this.pingTimer = setTimeout(() => { this.setState({ jyPing:0 }); }, 9000);
            }
          }
        } catch (e) {}
      }
      if (!this.fromPerson) SETTING_KEYS.forEach(k => { if (patch[k] !== undefined && patch[k] !== S[k]) prefSet('set.' + k, patch[k]); });   // a setting the person changed travels to their other devices
      super.setState(patch);
      this.persistSoon();
    }
    dueCounts = () => dueCountsNow(this.state);
    // Today's treasure chest: opens once, when everything in today's plan is done. The coins are paid at the tap; the animation only shows them.
    openChest = (roll) => {
      const S = this.state;
      if (S.dcPaid || S.day !== ymd(new Date()) || dueCountsNow(S).n > 0 || !(S.dcN > 0)) return;   // only on days that started with something due
      const c = chestRoll(typeof roll === 'number' ? roll : Math.random());
      this.setState({ xp:S.xp + c.amt, dayXp:S.dayXp + c.amt, dcPaid:true, dcAmt:c.amt, chestGo:true });
      SFX.play('chest');
      clearTimeout(this.chT); this.chT = setTimeout(() => { try { this.setState({ chestGo:false }); } catch (e) {} }, 4600);
    }
    persistSoon() {
      if (!this.persistAsked && this.state.xp > 0) this.ensurePersist(true);
      this.syncLater();
      this.friendsTick();
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.persistNow(), 250);
    }
    // the Review queue after a sync or an import: drop words that no longer exist, keep the word#l / #p / #h cards (a sync that dropped them emptied the queue mid-session and Continue did nothing)
    cleanQueue = (rq, ws, lrn) => (rq || []).filter(z => BANK[itemOf(z).zh] && !staleNew(z, ws, lrn) && !waitNew(z, lrn));
    frozen = false;   // set while the page is being reloaded after a reset, so the leaving page does not write the old progress back
    persistNow() {
      if (this.frozen) return;
      const f0 = lsFails;
      try {
        const out = {};
        PERSIST.forEach(k => { if (!ALL || SPLIT.indexOf(k) < 0) out[k] = this.state[k]; });
        if (out.ws && window.ShanluSync) out.ws = window.ShanluSync.compactWs(out.ws);   // only started words are stored; mergeSaved() fills the rest in
        lsSet(KEY, JSON.stringify(out));
        if (ALL) this.persistSplit();
        else if (LVL.passedList(this.state.exams || [], LV)) LVL.markPassed(LV);   // passing both sections (together or one at a time) opens the next level
      } catch (e) {}
      // a save that failed is tried again every 10 seconds until it works (the next action also saves, as usual); nothing is retried once it has worked
      clearTimeout(this.saveRetry); this.saveRetry = null;
      if (lsFails > f0) this.saveRetry = setTimeout(() => { this.saveRetry = null; this.persistNow(); }, SAVE_RETRY_MS);
      this.checkMilestones();
    }
    // ----- friends board: talks to the server rarely (on open, after a pause in studying, when you leave, and at most every ~10 minutes) -----
    frTimer = null;
    friendsTick() {
      if (!FR || !FR.enabled() || !FR.identity() || this.frTimer) return;
      const last = Number(localStorage.getItem(FR_PUSH_KEY) || 0);
      if (Date.now() - last < 10 * 60 * 1000) return;
      this.frTimer = setTimeout(() => { this.frTimer = null; this.friendsPush({ minGap:10 * 60 * 1000 }); }, 5000);
    }
    friendsPush = async (o) => {
      const opt = o || {};
      if (this.frozen || !FR || !FR.enabled() || !FR.identity()) return;
      const last = Number(localStorage.getItem(FR_PUSH_KEY) || 0);
      if (opt.minGap && Date.now() - last < opt.minGap) return;
      try {
        if (!opt.keepalive) await this.friendsProgressSync();   // merge your progress first, so the numbers below come from the same progress on every device
        this.persistNow();
        await FR.push(collectFriendStats(), opt.keepalive ? { keepalive:true } : undefined);
        try { localStorage.setItem(FR_PUSH_KEY, String(Date.now())); } catch (e) {}
        if (!opt.keepalive) this.remindRefresh();
      } catch (e) { this.friendsFailed(e); }
    };
    friendStats = () => collectFriendStats();
    // ---- F1 phone reminders (Web Push through the friends server). Per device, so kept in localStorage 'shanlu-remind' = { on, hour, ep, sig, at },
    // not in the synced person prefs. The server reminds at that hour (this device's time zone) on days the app was not used.
    remindCfg = () => { try { return Object.assign({ on:false, hour:19 }, JSON.parse(localStorage.getItem('shanlu-remind')) || {}); } catch (e) { return { on:false, hour:19 }; } };
    remindSave = (c) => { lsSet('shanlu-remind', JSON.stringify(c)); this.setState({ remindTick:(this.state.remindTick || 0) + 1 }); };
    remindEnv = () => {
      const ua = navigator.userAgent || '';
      const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
      const standalone = !!(navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches));
      const can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
      return { ios, standalone, can, member:!!(FR && FR.enabled() && FR.identity()) };
    };
    remindDueBy = (hour) => {   // words due by the next reminder time (the message says how many)
      const S = this.state; const t = new Date(); t.setHours(hour, 0, 0, 0); if (t.getTime() <= Date.now()) t.setTime(t.getTime() + DAY_MS);
      const off = (t.getTime() - Date.now()) / DAY_MS;
      return Object.keys(S.ws).filter(zh => BANK[zh] && ['see', 'hear', 'prod'].some(k => S.ws[zh][k] && S.ws[zh][k].s > 0 && dueIn(S.ws[zh][k], off) <= 0)).length;
    };
    remindBody = (sub, hour) => {
      const j = sub.toJSON(); const st = collectFriendStats();
      let tz = 'UTC'; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) {}
      return { endpoint:j.endpoint, p256dh:(j.keys || {}).p256dh, auth:(j.keys || {}).auth, hour, tz, n:this.remindDueBy(hour), streak:(st && st.streak) || 0, studied:this.state.dayMin > 0 ? ymd(new Date()) : null };
    };
    remindSub = async (make, key) => {
      if (window.SHANLU_PUSH_FAKE) return window.SHANLU_PUSH_FAKE(make, key);   // tests: headless browsers have no push service
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r, j) => setTimeout(() => j(new Error('This page has no offline helper (service worker) yet. Reload it once and try again.')), 8000))]);
      let sub = await reg.pushManager.getSubscription();
      if (!sub && make) {
        const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - key.length % 4) % 4));
        sub = await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:Uint8Array.from(raw, c => c.charCodeAt(0)) });
      }
      return sub;
    };
    remindOn = async () => {
      if (this.state.remindBusy) return;
      const env = this.remindEnv(); if (!env.can || !env.member) return;
      this.setState({ remindBusy:true, remindMsg:'Asking for permission…', remindErr:false });
      try {
        const info = await FR.pushGet();
        if (!info || !info.key) throw new Error('Reminders are not set up on the server yet: it needs its two reminder keys (see worker/README.md).');
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in your browser or phone settings, then try again.');
        const sub = await this.remindSub(true, info.key);
        const c = this.remindCfg(); const body = this.remindBody(sub, c.hour);
        await FR.pushPut(body);
        this.remindSave(Object.assign(c, { on:true, ep:body.endpoint, sig:[body.n, body.streak, body.studied, body.hour, body.tz].join('|'), at:Date.now() }));
        this.setState({ remindBusy:false, remindMsg:'Reminders are on.', remindErr:false });
      } catch (e) { this.setState({ remindBusy:false, remindMsg:(e && e.message) || 'Could not switch reminders on.', remindErr:true }); }
    };
    remindOff = async () => {
      const c = this.remindCfg(); this.setState({ remindBusy:true, remindMsg:'', remindErr:false });
      try { const sub = await this.remindSub(false); if (sub) { if (FR && FR.identity()) await FR.pushDel(sub.endpoint).catch(() => null); await sub.unsubscribe().catch(() => null); } else if (c.ep && FR && FR.identity()) await FR.pushDel(c.ep).catch(() => null); } catch (e) {}
      this.remindSave(Object.assign(c, { on:false, ep:'', sig:'' }));
      this.setState({ remindBusy:false, remindMsg:'Reminders are off.', remindErr:false });
    };
    remindHour = (e) => {
      const h = Math.max(0, Math.min(23, parseInt(e && e.target ? e.target.value : e, 10) || 0));
      const c = this.remindCfg(); c.hour = h; c.sig = ''; this.remindSave(c);
      if (c.on) this.remindRefresh(true);
    };
    remindTest = async () => {
      this.setState({ remindBusy:true, remindMsg:'Sending…', remindErr:false });
      try { const r = await FR.pushTest(); this.setState({ remindBusy:false, remindMsg:r && r.ok ? 'Sent. It should arrive in a few seconds.' : 'The push service did not take it. Try switching reminders off and on again.', remindErr:!(r && r.ok) }); }
      catch (e) { this.setState({ remindBusy:false, remindMsg:(e && e.message) || 'Could not send a test.', remindErr:true }); }
    };
    // keeps the server's copy fresh (words due, streak, studied today): only when something changed, or once in 12 hours
    remindRefresh = async (force) => {
      const c = this.remindCfg(); if (!c.on || !FR || !FR.identity() || !('serviceWorker' in navigator)) return;
      try {
        const sub = await this.remindSub(false); if (!sub) { this.remindSave(Object.assign(c, { on:false, ep:'', sig:'' })); return; }   // the browser dropped it
        const body = this.remindBody(sub, c.hour); const sig = [body.n, body.streak, body.studied, body.hour, body.tz].join('|');
        if (!force && sig === c.sig && Date.now() - (c.at || 0) < 12 * 3600000) return;
        await FR.pushPut(body);
        this.remindSave(Object.assign(c, { ep:body.endpoint, sig, at:Date.now() }));
      } catch (e) {}
    };
    // Your progress lives on the server too: every device merges into it (the same order-independent merge the GitHub sync uses),
    // so a word, an exam pass or a day's study on one device shows up on all of them.
    // One sync at a time. A call while one is out waits for it and then runs once more (several such calls share that one run), so what
    // changed since the running sync read this device is merged too. (It used to return at once without syncing: a "Sync now" right after
    // the start-up sync, or a test, could finish before anything was synced.)
    progRun = null; progAgain = null;
    friendsProgressSync = () => {
      if (this.progRun) {
        if (!this.progAgain) this.progAgain = this.progRun.catch(() => {}).then(() => { this.progAgain = null; return this.friendsProgressSync(); });
        return this.progAgain;
      }
      const run = this.progRun = this.friendsProgressSyncGuarded().finally(() => { if (this.progRun === run) this.progRun = null; });
      return run;
    };
    friendsProgressSyncGuarded = async () => {
      try {
        const r = await this.friendsProgressSyncRun();
        this.syncInfo = { ok:true, at:Date.now() };
        this.revlogUpload().catch(() => {});   // the full answer history, after the progress (never fails the sync)
        if (this.state.syncBadMsg) this.setState({ syncBadMsg:'' });
        return r;
      } catch (e) {
        const why = ((e && e.message) || 'Could not reach the server.') + (e && e.status ? ' (error ' + e.status + (e.code ? ', ' + e.code : '') + ')' : '');
        this.syncInfo = { ok:false, at:Date.now(), msg:why };
        try { if (this.state.syncBadMsg !== why) this.setState({ syncBadMsg:why }); } catch (e2) {}
        throw e;
      }
    };
    syncInfo = null;
    // B5: the app keeps only the newest 800 answers per level (rlog); every answer also goes to the Worker, which keeps them all (for a review schedule
    // fitted to the person, D6). localStorage 'shanlu-revlog-up' = { id, at }: the newest answer this device has sent for that member. Each upload sends what
    // is newer than that, less a day: answers synced in from another device are a little older, and the server stores an answer it already has only once.
    revlogUpload = async () => {
      if (!FR || !FR.enabled() || !FR.identity() || this.revlogBusy || !FR.revlogPut) return;
      const me = FR.identity().id, key = 'shanlu-revlog-up';
      let up = null; try { up = JSON.parse(localStorage.getItem(key)); } catch (e) {}
      // 25 Dec: a Worker from before then drops the new kinds (d, l, w) and the p and s of each answer. 'shanlu-revlog-held' keeps the first answer
      // sent to such a Worker; once a Worker answers v2, everything from there is sent again (it fills in what it lacks, never stores an answer twice).
      let held = 0; try { held = Number(localStorage.getItem('shanlu-revlog-held')) || 0; } catch (e) {}
      let from = up && up.id === me ? (Number(up.at) || 0) - 864e5 : 0;
      if (held && this.revlogV2) from = Math.min(from, held - 1);
      const all = [];
      Object.keys(LVL.PROGRESS_KEYS || {}).map(Number).forEach(n => {
        const st = readStore(n); (st && Array.isArray(st.rlog) ? st.rlog : []).forEach(e => { if (Array.isArray(e) && e[0] > from) all.push([e[0], n, e[1], e[2], e[3], e[4] || '', e[5] == null ? null : e[5], e[6] == null ? null : e[6]]); });
      });
      if (!all.length) return;
      all.sort((a, b) => a[0] - b[0]);
      this.revlogBusy = true;
      try {
        for (let i = 0; i < all.length; i += 1000) {
          const part = all.slice(i, i + 1000);
          const r = await FR.revlogPut(part);
          lsSet(key, JSON.stringify({ id:me, at:Math.max(up && up.id === me ? Number(up.at) || 0 : 0, part[part.length - 1][0]) }));
          up = JSON.parse(localStorage.getItem(key));
          if (r && typeof r.total === 'number') this.setState({ revlogN:r.total, revlogOld:false });
          if (r && r.v2) this.revlogV2 = true;
          else if (!held || part[0][0] < held) { held = part[0][0]; lsSet('shanlu-revlog-held', String(held)); }
        }
        if (this.revlogV2 && held) {
          // this run went back to the held answer (or was the catch-up run itself, if that answer has left this device): done; else one catch-up run
          if (all[0][0] <= held || this.revlogCatch) { held = 0; this.revlogCatch = false; try { localStorage.removeItem('shanlu-revlog-held'); } catch (e) {} }
          else { this.revlogCatch = true; setTimeout(() => this.revlogUpload(), 0); }
        }
      } catch (e) { if (e && e.status === 404) this.setState({ revlogOld:true }); }   // a Worker from before B5: nothing is lost, the answers go once it is updated (while still within the newest 800)
      finally { this.revlogBusy = false; }
    };
    revlogBusy = false;
    // "Sync now": merge with the server right away and say what happened (the numbers are this device's, after the merge)
    friendsSyncNow = async () => {
      if (!FR || !FR.enabled() || !FR.identity() || this.state.frSyncing) return;
      this.setState({ frSyncing:true, frErr:'', frMsg:'' });
      await this.friendsPush({});
      otherXp(true);
      const info = this.syncInfo, st = jyRead();
      this.setState({ frSyncing:false });
      if (info && info.ok) this.setState({ frMsg:'Synced. This device now has ' + totalXp(this.state).toLocaleString('en-US') + ' coins earned in total and ' + (st ? st.n : 0) + ' Journey stops.' });
      else if (info && !this.state.frErr) this.setState({ frErr:'Could not sync: ' + info.msg });
    };
    friendsProgressSyncRun = async () => {
      let changed = false;
      for (let attempt = 0; attempt < 3; attempt++) {   // a save the server refuses because another device saved in between is simply merged again
        const r = await this.friendsProgressSyncOnce();
        changed = changed || r.changed;
        if (!r.conflict) break;
      }
      return changed;
    };
    friendsProgressSyncOnce = async () => {
      const SY = window.ShanluSync;
      if (!FR || !FR.enabled() || !FR.identity() || !SY) return { changed:false, conflict:false };
      this.persistNow();
      const levels = Object.keys(LVL.PROGRESS_KEYS || {}).map(Number);
      const got = await FR.getProgress();
      // This device's progress is read only now, after the wait for the server: a word or a minute saved while the request was out is in it,
      // so the merge below cannot write an older copy over it (reading before the wait lost that change whenever the server had news).
      this.persistNow();
      const local = {};
      levels.forEach(n => { const st = readStore(n); if (st) local[n] = SY.pick(st); });
      const remote = (got && got.progress && got.progress.levels) || {};
      const merged = {}; let pushNeeded = !(got && got.progress), changed = false;
      // Coins earned while the "All levels" view is open are kept in that view's own saved copy, which is not one of the levels above:
      // they travel beside the levels (allXp, plus the per-device counts allXpDev / allXpBase) and merge like a level's coins (mergeCoins).
      const allKey = 'shanlu-progress-v1-all';
      const readAllSt = () => { try { return JSON.parse(localStorage.getItem(allKey)); } catch (e) { return null; } };
      const allSt = ALL ? this.state : (readAllSt() || {});
      const rp = (got && got.progress) || {};
      const localAll = { xp:Number(allSt.xp) || 0, xpDev:allSt.xpDev, xpBase:allSt.xpBase };
      const remoteAll = { xp:Number(rp.allXp) || 0, xpDev:rp.allXpDev, xpBase:rp.allXpBase };
      const mAll = SY.mergeCoins(localAll, remoteAll);
      const sameCoins = (x, y) => x.xp === y.xp && x.xpBase === y.xpBase && SY.same(x.xpDev || {}, y.xpDev || {});
      if (!sameCoins(mAll, localAll)) {
        if (ALL) { this.noSync = true; this.noMin = true; this.setState({ xp:mAll.xp, xpDev:mAll.xpDev, xpBase:mAll.xpBase }); this.noMin = false; this.noSync = false; this.persistNow(); }
        else if (mAll.xp > 0) { const st = readAllSt() || {}; Object.assign(st, mAll); lsSet(allKey, JSON.stringify(st)); }
        if (mAll.xp !== localAll.xp) { changed = true; otherXp(true); }
      }
      if (!sameCoins(mAll, remoteAll)) pushNeeded = true;
      Object.keys(Object.assign({}, local, remote)).forEach(k => {
        const n = Number(k);
        if (levels.indexOf(n) < 0) { merged[k] = remote[k]; return; }   // a level this version does not know: pass it through untouched
        const m = SY.merge(local[k], remote[k]);
        merged[k] = m;
        if (!SY.same(m, SY.merge(remote[k], remote[k]))) pushNeeded = true;
        if (!SY.same(m, SY.merge(local[k], local[k]))) changed = true;
      });
      if (changed) {
        levels.forEach(n => { if (merged[n]) { const st = readStore(n) || {}; lsSet(storeKey(n), JSON.stringify(SY.applyMerged(st, merged[n]))); if (LVL.passedList(merged[n].exams || [], n)) LVL.markPassed(n); } });
        // bring this view up to date
        let patch;
        if (ALL) { const tmp = Object.assign({}, this.state, readSplit()); fillWs(tmp.ws); carryOverErhua(tmp); patch = {}; SPLIT.forEach(k => { patch[k] = tmp[k]; }); }
        else if (merged[LV]) {
          const bumped = (merged[LV].epoch || 0) > (this.state.epoch || 0);   // another device reset this level: today's "words so far" baseline starts again too
          if (merged[LV].ws) fillWs(merged[LV].ws);   // the saved copy holds only started words; the day roll below counts every word
          const next = rollDay(Object.assign({}, this.state, merged[LV], bumped ? { mem0:null } : {}));
          carryOverErhua(next);
          patch = SY.pick(next); patch.rq = this.cleanQueue(patch.rq, patch.ws, patch.lrn); patch.ws = fillWs(patch.ws);
          if (bumped) patch.mem0 = next.mem0;
        }
        if (patch) { this.noSync = true; this.noMin = true; this.setState(patch); this.noMin = false; this.noSync = false; this.persistNow(); }
      }
      // the person's own settings and notes (listening level, what Mingming remembers, chat preferences) travel in the same bundle
      const remoteP = (got && got.progress && got.progress.person) || {};
      const mergedP = SY.mergePerson ? SY.mergePerson(PERSON, remoteP) : PERSON;
      if (SY.samePerson && !SY.samePerson(mergedP, PERSON)) { PERSON = mergedP; savePerson(false); this.personApply(); changed = true; }
      if (SY.samePerson && !SY.samePerson(mergedP, remoteP)) pushNeeded = true;
      if (pushNeeded) {
        try { await FR.putProgress({ v:1, levels:merged, person:mergedP, allXp:mAll.xp, allXpDev:mAll.xpDev, allXpBase:mAll.xpBase }, { base:got ? got.updated : undefined }); }
        catch (e) { if (e && e.status === 412) return { changed, conflict:true }; throw e; }
      }
      return { changed, conflict:false };
    };
    friendsFailed = (e) => {
      if (e && e.status === 401) { FR.forget(); this.setState({ fr:null, frErr:'This device is not in the group any more. Join again from Friends.' }); return; }
      this.setState({ frErr:(e && e.message) || 'Could not reach the friends board.' });
    };
    friendsRefresh = async (force) => {
      if (!FR || !FR.enabled() || !FR.identity()) return;
      const S = this.state;
      if (S.frBusy || (!force && S.fr && Date.now() - S.frAt < 2 * 60 * 1000)) return;
      this.setState({ frBusy:true });
      try { const g = await FR.group(); this.setState({ fr:g, frAt:Date.now(), frBusy:false, frErr:'' }); }
      catch (e) { this.setState({ frBusy:false }); this.friendsFailed(e); }
    };
    // the shared AI (see relayRefresh): ask the friends server whether this person can use it, then let the AI screens know
    relayCheck = async () => {
      let changed = false; try { changed = await relayRefresh(); } catch (e) {}
      this.setState({ relayAt:Date.now(), aiOn:aiReadyNow(), aiProvider:aiProviderNow(), asrMode:asrModeNow(), ttsMode:ttsModeNow() });
      return changed;
    };
    friendsJoin = async () => {
      const S = this.state;
      if (S.frBusy || !FR) return;
      this.setState({ frBusy:true, frErr:'' });
      try {
        await FR.join(S.frName);
        this.setState({ frBusy:false, frName:'', frMsg:'' });
        this.relayCheck();
        await this.friendsPush({});
        await this.friendsRefresh(true);
      } catch (e) { this.setState({ frBusy:false, frErr:(e && e.message) || 'Could not join.' }); }
    };
    // The Home Screen icon on iPhone has its own storage and links open in the browser, so a personal link has to be pasted in. Accepts the whole link, "#me=…" or just "id.key".
    friendsSignInLink = async () => {
      const S = this.state;
      if (S.frLinkBusy || !FR) return;
      const m = /([0-9a-f]{16})\.([0-9a-f]{48})/.exec(String(S.frLinkIn || '').trim().toLowerCase());
      if (!m) { this.setState({ frErr:'That is not a personal link. Copy it from Friends on the device that is already in the group ("Copy my link").', frMsg:'' }); return; }
      this.setState({ frLinkBusy:true, frErr:'', frMsg:'' });
      try {
        const g = await FR.restore({ id:m[1], key:m[2] });
        this.setState({ frLinkBusy:false, frLinkIn:'', fr:g, frAt:Date.now(), frMsg:'Signed in on this device.', frErr:'' });
        this.relayCheck();
        await this.friendsPush({});
        await this.friendsRefresh(true);
      } catch (e) { this.setState({ frLinkBusy:false, frErr:(e && e.message) || 'That link does not work.' }); }
    };
    // "Test connection" for the friends server: reachable from this browser, and does it still accept this device's key?
    friendsTest = async () => {
      if (!FR || this.state.frTesting) return;
      this.setState({ frTesting:true, frErr:'', frMsg:'Testing…' });
      try {
        const r = await FR.ping();
        let msg = 'The friends server answers (' + r.ms + ' ms).';
        if (r.signedIn === true) msg += ' This device is signed in' + (r.group ? ' to ' + r.group : '') + '.';
        else if (r.signedIn === false) { this.setState({ frTesting:false, frMsg:'', frErr:'The server answers, but it no longer accepts this device. Open your personal link again, or join again from Friends.' }); return; }
        this.setState({ frTesting:false, frMsg:msg });
      } catch (e) { this.setState({ frTesting:false, frMsg:'', frErr:(e && e.message) || 'Could not reach the friends server.' }); }
    };
    friendsCheer = async (id) => {
      try { await FR.cheer(id); await this.friendsRefresh(true); } catch (e) { this.friendsFailed(e); }
    };
    friendsLeave = async () => {
      if (!this.state.frLeaveAsk) { this.setState({ frLeaveAsk:true }); return; }
      try { await FR.leave(); this.setState({ fr:null, frLeaveAsk:false, frErr:'', frMsg:'You left the group.', aiOn:aiReadyNow(), aiProvider:aiProviderNow(), asrMode:asrModeNow(), ttsMode:ttsModeNow() }); } catch (e) { this.setState({ frLeaveAsk:false }); this.friendsFailed(e); }
    };
    friendsCopyLink = async () => {
      const id = FR && FR.identity();
      if (!id) return;
      const link = window.ShanluFriends.makeLink(location.href, id);
      try { await navigator.clipboard.writeText(link); this.setState({ frCopied:true }); setTimeout(() => this.setState({ frCopied:false }), 2500); } catch (e) { try { window.prompt('Copy your link', link); } catch (e2) {} }
    };
    // N9: the personal link as a QR code, so a new phone can sign in by pointing its camera at this screen. The QR library (vendor/qrcode-generator.js,
    // MIT) is only loaded when the code is first asked for.
    friendsQr = () => {
      if (this.state.frQrOpen) { this.setState({ frQrOpen:false }); return; }
      const id = FR && FR.identity();
      if (!id) return;
      const link = window.ShanluFriends.makeLink(location.href, id);
      this.setState({ frQrOpen:true, frQrErr:'' });
      const draw = () => {
        try {
          const q = window.qrcode(0, 'M'); q.addData(link); q.make();
          const svg = q.createSvgTag({ cellSize:4, margin:4, scalable:true });
          this.setState({ frQr:'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) });
        } catch (e) { this.setState({ frQr:'', frQrErr:'The QR code could not be made. Use "Copy my link" instead.' }); }
      };
      if (window.qrcode) { draw(); return; }
      if (!window.ShanluData || !window.ShanluData.load) { this.setState({ frQrErr:'The QR code could not be loaded. Use "Copy my link" instead.' }); return; }
      window.ShanluData.load(['vendor/qrcode-generator.js'], (ok) => { if (ok && window.qrcode) draw(); else this.setState({ frQrErr:'The QR code could not be loaded (are you offline?). Use "Copy my link" instead.' }); });
    };
    // a personal link (#me=...) signs this device in (invite links no longer exist: joining is open)
    friendsBoot = async () => {
      if (!FR || !FR.enabled()) return;
      const hit = window.ShanluFriends.parseHash(location.hash);
      if (hit.me) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} }
      if (hit.me) {
        const cur = FR.identity();
        if (cur && cur.id !== hit.me.id && !window.confirm('This device is already in the group as ' + (cur.name || 'someone') + '. Replace that with the link you opened?')) { this.setState({ screen:'friends' }); return; }
        try { const g = await FR.restore(hit.me); this.setState({ screen:'friends', fr:g, frAt:Date.now(), frMsg:'Signed in on this device.', frErr:'' }); this.relayCheck(); await this.friendsPush({}); }
        catch (e) { this.setState({ screen:'friends', frErr:(e && e.message) || 'That link does not work.' }); }
      }
      if (FR.identity()) { this.relayCheck(); await this.friendsRefresh(false); this.friendsProgressSync().catch(() => {}); setTimeout(() => this.friendsPush({ minGap:5 * 60 * 1000 }), 1500); }
    };

    // All levels: hand each level its own part of the progress, leaving the rest of that level's save alone
    persistSplit() {
      const S = this.state;
      let off = 0;
      LVLS.forEach(n => {
        const st = readStore(n) || {};
        const words = (window['HSK' + n + '_WORDS'] || []).map(w => w.zh);
        const ws = Object.assign({}, st.ws); words.forEach(z => { const cw = window.ShanluSync ? window.ShanluSync.compactWord(S.ws[z]) : S.ws[z]; if (cw) ws[z] = cw; else delete ws[z]; });
        const mis = Object.assign({}, st.misses); words.forEach(z => { if (S.misses[z] !== undefined) mis[z] = S.misses[z]; else delete mis[z]; });
        const pick = (src, ids) => { const o = {}; ids.forEach(id => { if (src[id] !== undefined) o[id] = src[id]; }); return o; };
        const lessons = ((window['HSK' + n + '_GRAMMAR'] || {}).lessons || []).map(l => l.id);
        const scns = ((window['HSK' + n + '_SPEAK'] || {}).scenarios || []).map(x => x.id);
        const gres = Object.assign({}, st.gres); lessons.forEach(id => { delete gres[id]; }); Object.assign(gres, pick(S.gres, lessons));
        const pts = ((window['HSK' + n + '_GRAMMAR'] || {}).points || []).map(x => x.id);
        const gpt = Object.assign({}, st.gpt); pts.forEach(id => { delete gpt[id]; }); Object.assign(gpt, pick(S.gpt || {}, pts));
        const sres = Object.assign({}, st.sres); scns.forEach(id => { delete sres[id]; }); Object.assign(sres, pick(S.sres, scns));
        const cnt = clipCount(n);
        const wset = {}; words.forEach(z => { wset[z] = true; });
        const lrn = {}; Object.keys(S.lrn || {}).forEach(z => { if (wset[z]) lrn[z] = S.lrn[z]; });
        st.lrn = lrn; st.rlog = (S.rlog || []).filter(e => wset[e[1]]);
        st.ws = ws; st.misses = mis; st.gres = gres; st.gpt = gpt; st.sres = sres; st.clipBest = S.clipBest.slice(off, off + cnt);
        off += cnt;
        lsSet(storeKey(n), JSON.stringify(st));
      });
    }
    later(fn, ms) { const id = setTimeout(fn, ms); this.timers.push(id); }

    lastSub = {};
    goGroup = (id) => {   // a phone tab: back to the screen last used in that section
      const first = { home:'home', learn:PATH_LVLS.length ? 'path' : 'library', review:'review', talk:'listen', journey:'journey' }[id];
      this.go(this.lastSub[id] || first);
    };
    // Search (22 Dec): a search button in the header on every screen finds places in the app (Shadowing, Food, Settings...), words of every
    // level, grammar lessons, speaking scenes and dialogues; a result goes there. The panel stays in the page (class srch-on) so the tap that
    // opens it can also focus the box, which an iPhone needs for the keyboard to come up.
    srchOpen = () => {
      try { const w = document.querySelector('.srch'); if (w) { w.classList.add('srch-on'); const i = w.querySelector('.srch-in'); if (i) { i.value = ''; i.focus(); } } } catch (e) {}
      this.setState({ srch:true, srq:'' });
    };
    srchClose = () => { try { const i = document.querySelector('.srch-in'); if (i) i.blur(); } catch (e) {} this.setState({ srch:false, srq:'' }); };
    srchGo = (fn) => () => { this.srchClose(); fn(); try { window.scrollTo(0, 0); } catch (e) {} };
    srchVals = () => {
      const S = this.state; const raw = String(S.srq || '').trim(); const q = raw.toLowerCase(), plain = toneless(q);
      if (!S.srch) return { srchOn:false, srHas:false, srEmpty:false, srHint:true, srGroups:[] };
      const hit = (...xs) => xs.some(x => { const t = String(x || '').toLowerCase(); return t && (t.indexOf(q) >= 0 || (plain.length > 1 && toneless(t).indexOf(plain) >= 0)); });
      const groups = [];
      if (q) {
        const go = this.srchGo;
        const P = [['Today', 'home today plan', () => this.go('home')], ['Path', 'path lessons next stop', () => this.go('path')], ['Library', 'library look up', () => this.go('library')],
          ['Games', 'games', () => this.go('games')], ['Can do', 'can do book stamps role-play', () => this.go('cando')], ['My words', 'my words list memory', () => this.go('words')],
          ['Grammar lessons', 'grammar lessons', () => this.go('grammar')], ['Grammar points', 'grammar points track', () => this.go('gtrack')], ['Pinyin and tones', 'pinyin tones sounds', () => this.go('pinyin')],
          ['Level exam', 'exam test level mock', () => this.go('exam')], ['Review words', 'review words cards due', () => this.go('review')], ['Grammar review', 'grammar review', () => this.go('greview')],
          ['Test', 'test quiz', () => this.go('testlobby')], ['Mistakes', 'mistakes wrong notebook', () => this.go('mistakes')],
          ['Listening · Dictation', 'listening dictation type hear', () => { this.go('listen'); this.setState({ lmode:'dict', mmix:false }); }],
          ['Listening · Meaning', 'listening meaning', () => { this.go('listen'); this.setMean(); }], ['Listening · Shadowing', 'listening shadowing shadow repeat', () => { this.go('listen'); this.setState({ lmode:'shadow' }); }],
          ['Listening · Tone trainer', 'listening tone trainer tones', () => { this.go('listen'); this.setState({ lmode:'tone' }); }], ['Listening · Dialogues', 'listening dialogues conversations passages', () => { this.go('listen'); this.setState({ lmode:'psg', role:null, spk:null }); }],
          ['Speaking', 'speaking scenes say out loud', () => { this.go('speak'); this.setAiMode(false); }], ['Talk with AI', 'talk with ai chat mingming conversation', () => { this.go('speak'); this.setAiMode(true); }],
          ['Sprint', 'sprint fluency', () => this.go('sprint')], ['Journey', 'journey travel coins trip', () => this.go('journey')],
          ['Journey · Map', 'map journey', () => { this.go('journey'); this.jyTabSet('map'); }], ['Journey · Food', 'food dishes feast journey', () => { this.go('journey'); this.jyTabSet('food'); }],
          ['Journey · Passport', 'passport stamps journey', () => { this.go('journey'); this.jyTabSet('pass'); }], ['Journey · Souvenirs', 'souvenirs gifts journey', () => { this.go('journey'); this.jyTabSet('shelf'); }],
          ['Journey · Postcards', 'postcards cards photos journey', () => { this.go('journey'); this.jyTabSet('stops'); }],
          ['Settings', 'settings sync backup voice microphone reminders theme', () => this.go('voice')], ['Account', 'account name picture numbers goals', () => this.go('acct')],
          ['Friends', 'friends board group', () => this.go('friends')], ['Achievements', 'achievements badges', () => this.go('ach')], ['How Shanlu works', 'help guide how', () => this.go('guide')]]
          .filter(x => (x[0] !== 'Friends' || !!(FR && FR.enabled())) && (x[0] + ' ' + x[1]).toLowerCase().split(/[\s·]+/).some(w => w.indexOf(q) === 0))
          .slice(0, 5).map(x => ({ t:x[0], d:'', zh:'', go:go(x[2]) }));
        if (P.length) groups.push({ h:'Places', items:P });
        const W = [];
        for (let n = 1; n <= (LVL.MAX_LEVEL || 5) && W.length < 40; n++) levelInfo(n).words.forEach(w => { if (W.length < 40 && (w.zh.indexOf(raw) >= 0 || hit(w.en) || (plain.length > 0 && toneless(String(w.py || '').toLowerCase()).replace(/\s+/g, '').indexOf(plain.replace(/\s+/g, '')) === 0))) W.push(Object.assign({ n }, w)); });
        // the word itself, its whole pinyin or its first English sense first; then pinyin or an English word that starts so; then the rest
        const pyOf = (w) => toneless(String(w.py || '').toLowerCase()).replace(/\s+/g, ''), qp = plain.replace(/\s+/g, '');
        const rank = (w) => (w.zh === raw || (qp && pyOf(w) === qp) || String(w.en || '').toLowerCase().split(/[,;(]\s*/)[0].trim().replace(/^to /, '') === q.replace(/^to /, '') ? 0
          : (qp && pyOf(w).indexOf(qp) === 0) || String(w.en || '').toLowerCase().split(/[^a-z']+/).indexOf(q) >= 0 ? 1 : 2);
        const words = W.sort((a, b) => rank(a) - rank(b) || a.n - b.n).slice(0, 6).map(w => {
          const here = !!BANK[w.zh];
          return { t:w.zh, py:w.py || '', d:w.en || '', lv:'HSK ' + w.n, zh:'zh', go:here ? go(() => { this.go('words'); this.setState({ wq:w.zh, wshow:wPage() }); }) : null, here }; });
        if (words.length) groups.push({ h:'Words', items:words });
        const G = LESSONS.map((l, i) => ({ l, i })).filter(o => hit(o.l.title, o.l.formula, o.l.covers)).slice(0, 4).map(o => ({ t:o.l.title, d:o.l.formula ? String(o.l.formula).replace(/<[^>]+>/g, '') : '', zh:'', go:go(() => { this.go('grammar'); this.setState({ glesson:o.i }); }) }));
        if (G.length) groups.push({ h:'Grammar', items:G });
        if (HAS_SCRIPTS) { const SC = SCEN_LIST.filter(o => hit(o.x.title, o.x.sub)).slice(0, 4).map(o => ({ t:o.x.title, d:o.x.sub || '', zh:'', go:go(() => { this.go('speak'); this.setAiMode(false); this.pickScenario(o.i); }) })); if (SC.length) groups.push({ h:'Speaking scenes', items:SC }); }
        const D = Object.keys(PSG_BY).map(k => PSG_BY[k]).filter(p => (ALL || (p.lv || 1) <= LV) && hit(p.title)).slice(0, 4).map(p => ({ t:p.title, d:'HSK ' + (p.lv || 1) + ' dialogue', zh:'', go:go(() => this.psgOpen(p.id, 'listen')) }));
        if (D.length) groups.push({ h:'Dialogues', items:D });
      }
      groups.forEach(g => g.items.forEach(it => { it.btn = !!it.go; it.row = !it.go; it.hasPy = !!it.py; it.hasD = !!it.d; it.hasLv = !!it.lv; it.zhCls = it.zh ? 'zh' : ''; }));
      return { srchOn:true, srHas:groups.length > 0, srEmpty:!!q && !groups.length, srHint:!q, srGroups:groups };
    };
    // Screen history (22 Dec): every new screen is an entry in the browser's history, so the iPhone's edge swipe in the Home Screen app (and
    // Android's Back) returns to the previous screen, through go() like a tab tap. Sub-tabs are not entries. A session screen (a quiz, a Path
    // lesson) cannot be reopened half-way, so going back or forward skips it. runtime.js calls afterRender after each update.
    navAt = 0; navN = 0; navScreen = ''; navFromPop = '';
    labSaved = '';
    afterRender = () => {
      { const lm = this.state.lmode;   // a Listening mode was picked: close the switch menu, and remember it for next time
        if (lm !== this.labSaved) { const first = !this.labSaved; this.labSaved = lm; if (!first) { if (prefGet('lmode', 'dict') !== lm) prefSet('lmode', lm); if (this.state.lmenu) this.setState({ lmenu:false }); } } }
      const sc = this.state.screen; if (!sc || sc === this.navScreen) return;
      const first = !this.navScreen; this.navScreen = sc;
      if (this.navFromPop === sc) { this.navFromPop = ''; return; }   // the screen came from the history: no new entry
      try {
        if (first) { history.replaceState({ shanlu:1, n:0, sc }, ''); return; }
        this.navAt = ++this.navN; history.pushState({ shanlu:1, n:this.navAt, sc }, '');
      } catch (e) {}
    };
    navPop = (e) => {
      const st = e && e.state; if (!st || !st.shanlu) return;
      const dir = st.n < this.navAt ? -1 : 1; this.navAt = st.n;
      if (NAV_SKIP[st.sc]) { try { history.go(dir); } catch (e2) {} return; }
      if (st.sc === this.state.screen) return;
      this.navFromPop = st.sc; this.go(st.sc);
    };
    go = (screen) => {
      { const grp = { mistakes:'review', path:'learn', library:'learn', games:'learn', cando:'learn', grammar:'learn', gtrack:'learn', pinyin:'learn', web:'learn', words:'learn', exam:'learn', review:'review', greview:'review', testlobby:'review', listen:'talk', speak:'talk', sprint:'talk', journey:'journey' }[screen]; if (grp) this.lastSub[grp] = ({ words:'library', grammar:'library', gtrack:'library', web:'library', pinyin:'library', exam:'path' })[screen] || screen; }
      { const sv = prefGet('sv', {}); if ((sv[screen] || 0) < 4) prefSet('sv', Object.assign({}, sv, { [screen]:(sv[screen] || 0) + 1 })); }   // how many times each page was opened: a page's one-line description fades after a few visits
      if (screen === 'guide' && !onbRead().g) this.onbSet({ g:Date.now() });
      if (screen === 'journey') { otherXp(true); this.jyEnsure(); this.friendsRefresh(false); }
      if (screen !== 'sprint') this.sprAbort();   // leaving a sprint round part-way drops it
      if (screen === 'sprint' && (!this.state.spr || this.state.spr.fin)) this.setState({ spr:this.sprFresh() });   // (finWarm sets its warm-up after this)
      if ((screen === 'voice' || screen === 'speak') && FR && FR.identity()) this.relayCheck();
      this.setState(screen === 'path' ? { screen, pstop:'', plNote:'', plAlt:'' } : screen === 'review' && this.state.screen !== 'review' && !this.state.qchecked ? { screen, qpicked:[] } : { screen });   // (a grammar anchor card must not start with another screen's tiles picked) try { window.scrollTo(0, 0); } catch (e) {}
      if (screen === 'speak' && !HAS_SCRIPTS) { const S = this.state; if (S.aiOn && !S.aim.length && !S.aiBusy) this.aiStart(S.aiScn); }   // no scripts at this level: go straight to the AI conversation
      // on phones the tab bar scrolls sideways: keep the current tab in view
      setTimeout(() => { try { const bar = document.querySelector('.navs'); const on = bar && bar.querySelector('.nav.on'); if (on) bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2; } catch (e) {} }, 60);
    };

    // audio (the browser's own text-to-speech; needs a click)
    // Desktop Chrome can clip the first fraction of a second of speech: the sound card or Bluetooth speaker is asleep and wakes
    // after the speech has started. So: wake the output with an almost silent sound, and wait a moment if it had been idle.
    // Also, Chrome sometimes drops or clips a speak() that comes straight after cancel(), so that gets a short gap too.
    audioCtx = null; lastWake = 0; sayTok = 0;
    wakeAudio = () => {
      try {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return 0;
        if (!this.audioCtx) this.audioCtx = new AC();
        const ctx = this.audioCtx;
        if (ctx.state === 'suspended') ctx.resume();
        const warm = Date.now() - this.lastWake < 5000;
        const len = Math.floor(ctx.sampleRate * 2);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.0005;   // about -66 dB: not audible, but not digital silence
        const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start();
        this.lastWake = Date.now();
        return warm ? 0 : 250;
      } catch (e) { return 0; }
    };
    // run doSpeak(ss) once the audio is ready; a newer request replaces one that is still waiting
    speakWhenReady = (doSpeak) => {
      const ss = window.speechSynthesis; if (!ss) return;
      const tok = ++this.sayTok;
      // phones are left exactly as they were: they do not clip, and iPhone only allows speech started right inside a tap
      let desktop = false; try { desktop = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches); } catch (e) {}
      if (!desktop) { try { ss.cancel(); } catch (e) {} doSpeak(ss); return; }
      let wait = this.wakeAudio();
      try { if (ss.speaking || ss.pending) { ss.cancel(); wait = Math.max(wait, 60); } } catch (e) {}
      if (!wait) { doSpeak(ss); return; }
      setTimeout(() => { if (tok === this.sayTok) { try { doSpeak(ss); } catch (e) {} } }, wait);
    };
    // recorded audio: the file of every text data/audio-manifest.js lists (audiolist.js works out its name); anything else is read by the browser voice
    nativeAudio = null;
    // tag 'm' is the man's voice (exam lines spoken by 男)
    nativeFile = (text, tag) => (window.ShanluAudio ? window.ShanluAudio.file(text, tag) : null);
    stopNative = () => { this.ttsTok++; if (this.ttsLiveStop) this.ttsLiveStop(); try { if (this.nativeAudio) { this.nativeAudio.pause(); this.nativeAudio = null; } } catch (e) {} try { if (this.ttsEl) this.ttsEl.pause(); } catch (e) {} };
    // D1: the room (noise.js) plays while an <audio> element plays a clip or passage line whose key is in NZ_KEYS and a room is chosen.
    // One set of listeners per element; the element's current key (a._nk) decides. Pauses between lines only fade it out after 0.7 s.
    noiseTrack = (a, key) => {
      if (!a) return;
      a._nk = key;
      if (a._nkOn) return; a._nkOn = 1;
      a.addEventListener('playing', () => { if (NZ_KEYS[a._nk] && nzScene() && window.ShanluNoise) window.ShanluNoise.start(nzScene(), nzLevel(), this.noiseChatter()); });
      ['pause', 'ended', 'error', 'emptied'].forEach(ev => a.addEventListener(ev, () => { if (window.ShanluNoise) window.ShanluNoise.stopSoon(); }));
    };
    // the café chatter: up to 6 other recordings of this level (lab clips and word examples), in any of the voices
    noiseChatter = () => {
      const pool = CLIPS.map(c => c.zh).concat(WORDS.slice(0, 400).map(w => w.ex && w.ex.zh).filter(Boolean));
      const out = [];
      for (let i = 0; i < 40 && out.length < 6 && pool.length; i++) {
        const t = pool[Math.floor(Math.random() * pool.length)], f = this.nativeFile(t, VOICE_TAGS[Math.floor(Math.random() * VOICE_TAGS.length)]) || this.nativeFile(t);
        if (f && out.indexOf(f) < 0) out.push(f);
      }
      return out;
    };
    noiseSet = (scene, level) => {
      if (scene !== undefined) prefSet('nz', scene);
      if (level !== undefined) prefSet('nzl', level);
      if (window.ShanluNoise) { window.ShanluNoise.unlock(); if (!nzScene()) window.ShanluNoise.stop(); }
      this.setState({ nzTick:(this.state.nzTick || 0) + 1 });
    };
    nzWin = () => { prefSet('nzwin', (Number(prefGet('nzwin', 0)) || 0) + 1); };   // all right with a busy or loud room under it (Noisy room achievements)
    voiceMixSet = (on) => { prefSet('vmix', !!on); this.setState({ dvoice:on ? this.pickVoiceTag(CLIPS[this.state.dclip]) : '' }); };
    // a voice for a clip when "Mix voices" is on: one of the four that has a recording of it (never the same twice in a row when it can help)
    pickVoiceTag = (clip) => {
      if (!clip || !prefGet('vmix', false)) return '';
      const have = VOICE_TAGS.filter(t => (t ? this.nativeFile(clip.zh, t) : this.nativeFile(clip.zh)));
      if (have.length < 2) return '';
      const others = have.filter(t => t !== this.lastVoiceTag);
      const t = others[Math.floor(Math.random() * others.length)];
      this.lastVoiceTag = t; return t;
    };
    // Mingming's voice: Qwen when an Alibaba key is saved (and it is switched on), otherwise the browser voice. Any failure falls back to the browser voice.
    ttsEl = null; ttsTok = 0; ttsOpen = false; ttsCache = {}; ttsWarned = false;
    ttsUnlock = () => {   // phones only allow sound that starts inside a tap: play a silent clip on the same <audio> element now, reuse it later
      try { if (nzScene() && window.ShanluNoise) window.ShanluNoise.unlock(); } catch (e) {}
      try { const AC = window.AudioContext || window.webkitAudioContext; if (AC && ttsModeNow() === 'qwen') { if (!this.audioCtx) this.audioCtx = new AC(); if (this.audioCtx.state !== 'running') this.audioCtx.resume(); } } catch (e) {}   // for the streamed voice
      try {
        if (ttsModeNow() !== 'qwen') return;
        if (!this.ttsEl) this.ttsEl = new Audio();
        if (this.ttsOpen) return; this.ttsOpen = true;
        this.ttsEl.src = 'data:audio/wav;base64,' + wavBase64(new Float32Array(800), 8000);
        const p = this.ttsEl.play(); if (p && p.catch) p.catch(() => { this.ttsOpen = false; });
      } catch (e) {}
    };
    // a second-reading card (还 huán …) is recorded under its own key; with no recording of its own (着 zháo, 得 děi: no same-sounding
    // character to record), any voice would read the first reading, so its first example sentence is said instead
    rd2Text = (text) => (/[\uFE01-\uFE03]/.test(String(text)) && !this.nativeFile(text) ? ((EX[text] || {}).zh || bareZh(text)) : text);
    sayAi = async (text, key, rate, after, tag) => {
      text = this.rd2Text(text);
      if (this.nativeFile(text) || ttsModeNow() !== 'qwen') { this.say(text, key, rate, undefined, after, tag); return; }   // a recording needs no key and costs nothing
      if (/^aim/.test(String(key))) {   // a chat reply: streamed when it can be (see ttsLiveStart)
        let lv = this.ttsLive && !this.ttsLive.dead && !this.ttsLive.attached && this.ttsLive.text === text ? this.ttsLive : null;   // the stream started early for this reply
        if (!lv && this.vstreamOk(text)) lv = this.ttsLiveStart(text, rate);
        if (lv && await this.ttsLiveAttach(lv, text, key, rate, after)) return;
      }
      this.sayAiUrl(text, key, rate, after, tag);
    };
    sayAiUrl = async (text, key, rate, after, tag) => {
      this.stopNative(); try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
      const tok = ++this.ttsTok;
      this.setState({ playing:key, ttsBusy:true });
      // The start of a line can be clipped when the speaker or headset has gone to sleep (worst after the microphone was open): so wake the output
      // right now, while the line is still being fetched, and do not start before it is awake and the clip is ready to play.
      const t0 = Date.now(), cold = this.wakeAudio() > 0;
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      // A chat reply of more than one sentence is voiced in two parts made side by side: the first sentence is short, so it is ready (and
      // playing) sooner, and the rest is ready by the time it ends (7 Dec: the voice was the slowest step, about 3 s).
      const voice = ttsVoiceNow();
      const whole = this.ttsCache[voice + '|' + text] || ttsKept(voice + '|' + text);   // a line already made in one piece (a streamed one) plays from that link
      const parts = /^aim/.test(String(key)) && !(whole && whole.exp >= Date.now()) ? ttsSplit(text) : [text];
      const urlOf = (t) => { const ck = voice + '|' + t; const c = this.ttsCache[ck] || ttsKept(ck);
        if (c && c.exp >= Date.now()) { this.ttsCache[ck] = c; return Promise.resolve(c.url); }
        return aliTTS(t, voice).then(url => { const n = this.ttsCache[ck] = { url, exp:Date.now() + 20 * 3600000 }; ttsKeep(ck, n); return url; }); };
      const urls = parts.map(urlOf); urls.forEach(p => p.catch(() => {}));
      const rest = (i) => parts.slice(i).join('');
      if (!this.ttsEl) this.ttsEl = new Audio();
      const a = this.ttsEl; this.noiseTrack(a, key);
      const load = async (i) => {
        const url = await urls[i];
        if (tok !== this.ttsTok) return false;
        a.preload = 'auto'; a.src = url; a.playbackRate = rate || this.state.speed || 1; try { a.preservesPitch = true; } catch (e) {}
        await new Promise((res) => { let done = false; const go = () => { if (!done) { done = true; res(); } }; a.addEventListener('canplaythrough', go, { once:true }); a.addEventListener('canplay', go, { once:true }); setTimeout(go, 4000); try { a.load(); } catch (e) {} });
        return tok === this.ttsTok;
      };
      let i = 0;
      const next = async () => {   // the next part, or the end of the line
        i++;
        if (i >= parts.length) { if (this.state.playing === key) this.setState({ playing:null }); if (after) after(); return; }
        try { if (!(await load(i))) return; try { a.currentTime = 0; } catch (e) {} await a.play(); }
        catch (e) { if (tok === this.ttsTok) { this.ttsFail(e); this.say(rest(i), key, rate, undefined, after); } }
      };
      try {
        if (!(await load(0))) return;
        a.onended = () => { if (tok === this.ttsTok) next(); };
        a.onerror = () => { if (tok === this.ttsTok) { this.ttsFail(new Error('the audio could not be played')); this.say(rest(i), key, rate, undefined, after); } };
        const lead = (cold ? 600 : 150) - (Date.now() - t0);   // time the speaker has had to wake up since this request began
        if (lead > 0) await sleep(lead);
        if (tok !== this.ttsTok) return;
        try { a.currentTime = 0; } catch (e) {}
        await a.play();
        this.ttsOpen = true;
        if (/^aim/.test(String(key)) && this.state.aiTime && this.state.aiTime.voice == null) {
          const tm = Object.assign({}, this.state.aiTime, { voice:Math.round((Date.now() - t0) / 100) / 10 });
          const L = aitGet(); if (L.length) { L[L.length - 1] = tm; aitPut(L); }
          this.setState({ aiTime:tm });
        }
        if (tok === this.ttsTok) this.setState({ ttsBusy:false });
      } catch (e) {
        if (tok !== this.ttsTok) return;
        this.ttsFail(e); this.say(text, key, rate, undefined, after);
      }
    };
    // ---- Streamed voice (7 Dec): Mingming's line plays while Alibaba is still making it ----
    // Only through the shared AI (the Worker passes Alibaba's chunks on, FR.aiStream) and only for chat replies (key aim…). The chunks are
    // 24 kHz 16-bit PCM, played with Web Audio on this.audioCtx; at a listening speed other than 1 they are stretched first (makeStretch,
    // the pitch stays). iPhone: the audio session is set to "playback" so the silent switch does not mute it (back to "auto" before the
    // microphone opens). If anything fails before the first sound, the usual way (the whole clip, then an <audio> element) takes over.
    vstreamOk = (text) => {
      try {
        if (AICFG.vstream === false || ttsModeNow() !== 'qwen' || aliOwn() || !relayOn() || !FR || !FR.aiStream || this.nativeFile(text)) return false;
        if (!(window.AudioContext || window.webkitAudioContext) || !window.ReadableStream) return false;
        const c = this.ttsCache[ttsVoiceNow() + '|' + text] || ttsKept(ttsVoiceNow() + '|' + text);
        return !(c && c.exp >= Date.now());   // a line already made plays from its link
      } catch (e) { return false; }
    };
    micPrep = () => { this.ttsLiveStop(); audioSess('auto'); };
    // the page went to the background (22 Dec): iOS cuts the microphone and interrupts audio, so a recording in progress is dropped (not sent,
    // not judged) and the long-lived audio players are closed, to be made fresh on the next use; the next mic opening re-sets the audio session
    micBackground = () => {
      micAway = true;
      const S = this.state;
      try { if (this.recStop) this.recStop('drop'); } catch (e) {}
      try { if (this.recogDrop && S.aiListen) { this.recogDrop(); this.recogDrop = null; this.setState({ aiListen:false }); } } catch (e) {}
      try { if (this.wrDrop && S.wrListen) { const f = this.wrDrop; this.wrDrop = null; f(); } } catch (e) {}
      try { if (this.spkStopRec) this.spkStopRec('drop'); } catch (e) {}
      try { if (S.say && S.say.rec === 'rec') { this.sayReset(); this.sayPatch({ rec:'idle' }); } } catch (e) {}
      try { if (S.shrec === 'rec') { this.shReset(); this.setState({ shrec:'idle' }); } } catch (e) {}
      try { if (this.audioCtx) { this.audioCtx.close(); this.audioCtx = null; } } catch (e) { this.audioCtx = null; }
      try { if (this.shCtx) { this.shCtx.close(); this.shCtx = null; } } catch (e) { this.shCtx = null; }
    };   // before any microphone opens: stop a streamed line, give the iPhone back its usual audio session
    ttsLiveStop = () => { const lv = this.ttsLive; if (lv && !lv.dead) lv.stop(); };
    ttsLiveStart = (text, rate) => {
      if (window.SHANLU_TTS_STREAM_OFF) return null;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!this.audioCtx) { try { this.audioCtx = new AC(); } catch (e) { return null; } }
      const ctx = this.audioCtx, SR = 24000, voice = ttsVoiceNow();
      if (this.ttsLive && !this.ttsLive.dead) this.ttsLive.stop();
      audioSess('playback');
      const cold = this.wakeAudio() > 0;
      let readyRes; const lv = { text, voice, rate:rate || 1, key:null, after:null, tok:null, dead:false, done:false, ended:false, firstAt:0, srcs:[], next:0, url:'', pend:[], pendN:0 };
      lv.ready = new Promise(r => { readyRes = r; });
      const st = makeStretch(lv.rate, SR);
      lv.stop = () => { lv.dead = true; lv.srcs.forEach(s => { try { s.stop(); } catch (e) {} }); lv.srcs = []; readyRes(false); };
      const live = () => !lv.dead && (lv.tok == null || lv.tok === this.ttsTok);
      const flush = (all) => {
        if (!live()) return;
        const minN = lv.firstAt ? SR * 0.2 : SR * 0.35;
        if (!all && lv.pendN < minN) return;
        if (!lv.pendN) return;
        const buf = new Float32Array(lv.pendN); let o = 0; lv.pend.forEach(p => { buf.set(p, o); o += p.length; }); lv.pend = []; lv.pendN = 0;
        const ab = ctx.createBuffer(1, buf.length, SR); ab.getChannelData(0).set(buf);
        const src = ctx.createBufferSource(); src.buffer = ab; src.connect(ctx.destination);
        const at = Math.max(lv.next, ctx.currentTime + (lv.firstAt ? 0.02 : (cold ? 0.35 : 0.06)));
        src.start(at); lv.srcs.push(src); lv.next = at + buf.length / SR;
        if (!lv.firstAt) { lv.firstAt = Date.now() + (at - ctx.currentTime) * 1000; readyRes(true); }
      };
      const add = (f) => { if (f && f.length) { lv.pend.push(f); lv.pendN += f.length; } };
      const finish = () => {
        if (lv.ended) return; lv.ended = true;
        if (lv.url) { const ck = voice + '|' + text, c = this.ttsCache[ck] = { url:lv.url, exp:Date.now() + 20 * 3600000 }; ttsKeep(ck, c); }
        if (lv.dead || (lv.tok != null && lv.tok !== this.ttsTok)) return;
        if (lv.key && this.state.playing === lv.key) this.setState({ playing:null });
        if (lv.after) lv.after();
      };
      lv.finish = finish;
      (async () => {
        try { if (ctx.state !== 'running') { ctx.resume(); await new Promise(r => setTimeout(r, 250)); } } catch (e) {}
        if (ctx.state !== 'running') { lv.dead = true; readyRes(false); return; }   // a phone that will not play Web Audio here: the usual way
        const r = await FR.aiStream('/api/ai/tts', { text:text.slice(0, 600), voice }, (ev) => {
          if (ev.shanlu_ai) { relayUsed(ev.shanlu_ai); return; }
          const au = ev.output && ev.output.audio; if (!au) return;
          if (au.url) lv.url = String(au.url).replace(/^http:\/\//, 'https://');
          if (au.data && live()) { add(st.push(pcm16(au.data))); flush(false); }
        });
        if (r && r.json) {   // an older Worker: it sent the whole clip's link, so the usual way plays it (from the cache)
          const u = r.json.data && r.json.data.output && r.json.data.output.audio && r.json.data.output.audio.url;
          if (u) { const ck = voice + '|' + text, c = this.ttsCache[ck] = { url:String(u).replace(/^http:\/\//, 'https://'), exp:Date.now() + 20 * 3600000 }; ttsKeep(ck, c); }
          relayUsed(r.json.ai); lv.dead = true; readyRes(false); return;
        }
        lv.done = true; add(st.end()); flush(true);
        if (!lv.firstAt) { lv.dead = true; readyRes(false); return; }
        setTimeout(finish, Math.max(0, (lv.next - ctx.currentTime) * 1000) + 40);
      })().catch(() => { if (!lv.firstAt) { lv.dead = true; readyRes(false); } else { lv.done = true; flush(true); setTimeout(finish, Math.max(0, (lv.next - ctx.currentTime) * 1000) + 40); } });
      this.ttsLive = lv;
      return lv;
    };
    // the reply's line, now known: play it from the stream already started for it (or start one); false = use the usual way
    ttsLiveAttach = async (lv, text, key, rate, after) => {
      try { if (this.nativeAudio) { this.nativeAudio.pause(); this.nativeAudio = null; } } catch (e) {} try { if (this.ttsEl) this.ttsEl.pause(); } catch (e) {}
      try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
      const tok = ++this.ttsTok; lv.tok = tok; lv.key = key; lv.after = after; lv.attached = true;
      this.setState({ playing:key, ttsBusy:!lv.firstAt });
      const ok = await lv.ready;
      if (tok !== this.ttsTok) { lv.stop(); return true; }
      if (!ok) { this.setState({ ttsBusy:false }); return false; }
      this.setState({ ttsBusy:false });
      if (/^aim/.test(String(key)) && this.state.aiTime && this.state.aiTime.voice == null) {
        const tm = Object.assign({}, this.state.aiTime, { voice:Math.max(0, Math.round((lv.firstAt - (this.aiReplyAt || lv.firstAt)) / 100) / 10) });
        const L = aitGet(); if (L.length) { L[L.length - 1] = tm; aitPut(L); }
        this.setState({ aiTime:tm });
      }
      if (lv.ended) { lv.ended = false; lv.finish(); }
      return true;
    };
    ttsFail = (e) => {
      this.setState({ ttsBusy:false });
      if (this.ttsWarned) return; this.ttsWarned = true;
      this.setState({ aiErr:'The Qwen voice did not work (' + ((e && e.message) || 'unknown problem').replace(/\.$/, '') + '), so this browser\'s voice is used for now. Settings has a Test connection button.' });
    };
    say = (text, key, rate, voice, after, tag) => {
      text = this.rd2Text(text);
      const file = voice ? null : ((tag && this.nativeFile(text, tag)) || this.nativeFile(text));      // a chosen voice (the voice sample in Settings) is always the browser voice
      if (!file) { this.sayTTS(text, key, rate, voice, after); return; }
      this.stopNative();
      try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
      let a = null;
      const fallback = () => { if (a && this.nativeAudio === a) { this.nativeAudio = null; this.sayTTS(text, key, rate, voice, after); } };
      try {
        a = new Audio(file);
        a.playbackRate = rate || this.state.speed || 1;
        try { a.preservesPitch = true; } catch (e) {}
        this.nativeAudio = a;
        this.noiseTrack(a, key);
        a.addEventListener('error', fallback);
        if (after) a.addEventListener('ended', () => { if (this.nativeAudio === a) after(); });
        const pr = a.play(); if (pr && pr.catch) pr.catch(fallback);
      } catch (e) { fallback(); return; }
      this.setState({ playing:key });
      this.later(() => { if (this.state.playing === key) this.setState({ playing:null }); }, 1400);
    };
    sayTTS = (text, key, rate, voice, after) => {
      this.stopNative();
      try {
        if (window.speechSynthesis) {
          const zh = voice || pickVoice(this.state.voiceId);
          if (allVoices().length && !zh) this.setState({ noVoice:true });
          this.speakWhenReady((ss) => {
            const u = new SpeechSynthesisUtterance(text);
            u.lang = zh ? zh.lang : 'zh-CN'; u.rate = rate || this.state.speed || 1;
            if (zh) u.voice = zh;
            if (after) { const tk = this.sayTok; u.onend = () => { if (tk === this.sayTok) after(); }; }
            ss.speak(u);
          });
        } else {
          this.setState({ noVoice:true });
        }
      } catch (e) {}
      this.setState({ playing:key });
      this.later(() => { if (this.state.playing === key) this.setState({ playing:null }); }, 1400);
    };
    // ----- the mock exam -----
    exTimer = null;
    examDraw = (sec, free) => examQs(sec, free);   // used by the browser test
    startExam = (mode) => { if (!EXAMBANK) return; wmarkFlag(); this.exBegin({ mode, sec:mode === 'reading' ? 'reading' : mode === 'writing' ? 'writing' : 'listening', results:{}, wfree:(mode === 'full' || mode === 'writing') && wMarkable() }); };
    exBegin = (base) => {
      const free = base.sec === 'writing' && !!base.wfree;
      const qs = examQs(base.sec, free);
      const exm = Object.assign({}, base, { stage:'run', free, qs, drawn:EX_DRAWN, ans:{}, picks:{}, typed:{}, i:0, plays:{}, confirm:false, marks:null, markErr:'', endAt:Date.now() + (free ? FREE.minutes : EXAM_MIN[base.sec]) * 60000 });
      clearInterval(this.exTimer);
      this.exTimer = setInterval(() => {
        const m = this.state.exm;
        if (!m || m.stage !== 'run') { clearInterval(this.exTimer); return; }
        if (Date.now() >= m.endAt) this.exSubmit(true); else this._schedule();
      }, 1000);
      try { window.scrollTo(0, 0); } catch (e) {}
      this.setState({ exm, screen:'exam' });
    };
    exPatch = (patch) => { const m = this.state.exm; if (m) this.setState({ exm:Object.assign({}, m, patch) }); };
    exPick = (v) => {
      const m = this.state.exm; if (!m || m.stage !== 'run') return;
      const q = m.qs[m.i];
      if (q.kind === 'order') {   // writing part 1: tap the words in turn; tap one again to take it back
        const picks = (m.picks && m.picks[q.id]) || [];
        this.exSetPicks(q, picks.indexOf(v) >= 0 ? picks.filter(x => x !== v) : picks.concat([v]));
        return;
      }
      const ans = Object.assign({}, m.ans); ans[q.id] = v; this.exPatch({ ans, confirm:false });
    };
    exSetPicks = (q, picks) => {
      const m = this.state.exm; if (!m) return;
      const ans = Object.assign({}, m.ans);
      if (picks.length) ans[q.id] = picks.map(k => q.opts[k].label).join(''); else delete ans[q.id];
      this.exPatch({ picks:Object.assign({}, m.picks, { [q.id]:picks }), ans, confirm:false });
    };
    exClearPicks = () => { const m = this.state.exm; if (m && m.stage === 'run') this.exSetPicks(m.qs[m.i], []); };
    exType = (e) => {   // writing part 2: the character is typed
      const m = this.state.exm; if (!m || m.stage !== 'run') return;
      const q = m.qs[m.i]; const raw = String(e.target.value || ''); const val = raw.replace(/\s/g, '');
      const ans = Object.assign({}, m.ans); if (val) ans[q.id] = val; else delete ans[q.id];
      this.exPatch({ ans, typed:Object.assign({}, m.typed, { [q.id]:raw }), confirm:false });
    };
    exWrite = (e) => {   // free writing: a sentence, a story or an essay
      const m = this.state.exm; if (!m || m.stage !== 'run') return;
      const q = m.qs[m.i]; const raw = String(e.target.value || '').slice(0, 1200);
      const ans = Object.assign({}, m.ans); if (raw.trim()) ans[q.id] = raw; else delete ans[q.id];
      this.exPatch({ ans, typed:Object.assign({}, m.typed, { [q.id]:raw }), confirm:false });
    };
    exGo = (i) => { const m = this.state.exm; if (!m) return; try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {} this.exPatch({ i:Math.max(0, Math.min(m.qs.length - 1, i)), confirm:false }); };
    exPlay = () => {
      const m = this.state.exm; if (!m) return;
      const q = m.qs[m.i]; if (!q.audio) return;
      const used = m.plays[q.id] || 0; if (used >= 2) return;
      this.ttsUnlock();
      const plays = Object.assign({}, m.plays); plays[q.id] = used + 1;
      this.exPatch({ plays });
      this.speakLines(q.audio, 'exq');
    };
    // several lines in a row (a conversation); the second voice is pitched higher where the browser allows it
    // rate (optional): a playback speed for these lines instead of the voice speed in Settings (the listening passages have their own)
    speakLines = (lines, key, rate) => {
      const files = lines.map(l => this.nativeFile(l.text, l.pitch < 0.95 ? 'm' : ''));
      if (files.length && files.every(Boolean)) { this.speakFiles(lines, files, key, rate); return; }
      if (ttsModeNow() === 'qwen') { this.speakLinesQwen(lines, key, rate); return; }
      this.speakLinesBrowser(lines, key, rate);
    };
    // exam conversations with the Qwen voices: a woman and a man, the same on every device (the browser voice differs from device to device)
    ttsUrl = async (text, voice) => {
      const ck = voice + '|' + text; let c = this.ttsCache[ck];
      if (!c || c.exp < Date.now()) { c = this.ttsCache[ck] = { url:await aliTTS(text, voice), exp:Date.now() + 20 * 3600000 }; }
      return c.url;
    };
    // a conversation from recordings (one <audio> element, so a phone that allowed the first line allows the rest)
    speakFiles = async (lines, files, key, rate) => {
      this.stopNative(); try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
      const tok = ++this.ttsTok;
      this.ttsRate = rate || 0;   // read for every line, so a speed change while it plays applies to the next lines too
      this.setState({ playing:key });
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      try {
        if (!this.ttsEl) this.ttsEl = new Audio();
        const a = this.ttsEl; this.noiseTrack(a, key);
        for (let i = 0; i < files.length; i++) {
          await new Promise((res, rej) => { a.onended = res; a.onerror = () => rej(new Error('the recording could not be played')); a.src = files[i]; a.playbackRate = this.ttsRate || this.state.speed || 1; try { a.preservesPitch = true; } catch (e) {} const pr = a.play(); if (pr && pr.catch) pr.catch(rej); });
          if (tok !== this.ttsTok) return;
          if (i < files.length - 1) await sleep(250);
        }
        if (tok === this.ttsTok && this.state.playing === key) this.setState({ playing:null });
      } catch (e) {
        if (tok !== this.ttsTok) return;
        if (this.state.playing === key) this.setState({ playing:null });
        if (ttsModeNow() === 'qwen') this.speakLinesQwen(lines, key, rate); else this.speakLinesBrowser(lines, key, rate);
      }
    };
    speakLinesQwen = async (lines, key, rate) => {
      this.stopNative(); try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
      const tok = ++this.ttsTok;
      this.ttsRate = rate || 0;
      this.setState({ playing:key });
      const voiceFor = (l) => (l.pitch > 1.05 ? 'Maia' : l.pitch < 0.95 ? 'Kai' : ttsVoiceNow());
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      try {
        this.wakeAudio();
        if (!this.ttsEl) this.ttsEl = new Audio();
        const a = this.ttsEl; this.noiseTrack(a, key);
        for (let i = 0; i < lines.length; i++) {
          const url = await this.ttsUrl(lines[i].text, voiceFor(lines[i]));
          if (tok !== this.ttsTok) return;
          await new Promise((res, rej) => { a.onended = res; a.onerror = () => rej(new Error('the audio could not be played')); a.src = url; a.playbackRate = this.ttsRate || this.state.speed || 1; try { a.preservesPitch = true; } catch (e) {} a.play().catch(rej); });
          if (tok !== this.ttsTok) return;
          if (i < lines.length - 1) await sleep(250);
        }
        if (tok === this.ttsTok && this.state.playing === key) this.setState({ playing:null });
      } catch (e) {
        if (tok !== this.ttsTok) return;
        this.ttsFail(e); this.speakLinesBrowser(lines, key, rate);
      }
    };
    speakLinesBrowser = (lines, key, rate) => {
      try {
        if (!window.speechSynthesis) return;
        const zh = pickVoice(this.state.voiceId);
        this.speakWhenReady((ss) => {
          lines.forEach(l => { const u = new SpeechSynthesisUtterance(l.text); u.lang = zh ? zh.lang : 'zh-CN'; u.rate = rate || this.state.speed || 1; u.pitch = l.pitch || 1; if (zh) u.voice = zh; ss.speak(u); });
        });
      } catch (e) {}
      const ms = lines.reduce((n, l) => n + l.text.length * 330 + 500, 0) / (rate || this.state.speed || 1);
      this.setState({ playing:key });
      this.later(() => { if (this.state.playing === key) this.setState({ playing:null }); }, ms);
    };
    exSubmit = (auto) => {
      const m = this.state.exm; if (!m || m.stage !== 'run') return;
      const open = m.qs.filter(q => m.ans[q.id] === undefined).length;
      if (!auto && open > 0 && !m.confirm) { this.exPatch({ confirm:true }); return; }
      clearInterval(this.exTimer);
      try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
      exRemember(m.drawn);   // these come last on the next sitting
      if (m.sec === 'writing' && m.free) { this.exMark(); return; }
      const byPart = {};
      const wrong = [];
      let correct = 0;
      m.qs.forEach((q, n) => {
        byPart[q.part] = byPart[q.part] || { c:0, t:0 };
        byPart[q.part].t += 1;
        if (qRight(q, m.ans[q.id])) { correct += 1; byPart[q.part].c += 1; } else wrong.push({ n:n + 1, q, yours:m.ans[q.id] });
      });
      const res = { sec:m.sec, correct, total:m.qs.length, byPart, wrong, auto:!!auto };
      const results = Object.assign({}, m.results); results[m.sec] = res;
      if (m.sec === 'writing') {   // practice only: it is saved in the history but never counts toward the seal or the next level
        const entry = { at:Date.now(), mode:'writing', w:correct, wt:m.qs.length };
        this.setState({ exm:Object.assign({}, m, { stage:'result', results }), exams:this.state.exams.concat([entry]).slice(-20), dayMin:this.state.dayMin + 10, xp:this.state.xp + Math.round(correct * 2), dayXp:this.state.dayXp + Math.round(correct * 2) });
        try { window.scrollTo(0, 0); } catch (e) {}
        return;
      }
      if (m.mode === 'full' && (m.sec === 'listening' || (m.sec === 'reading' && m.wfree))) { this.exPatch({ stage:'break', results }); return; }
      this.exSave(m, results, Math.round(correct * 2));
    };
    // saves the sitting: passing every section needed (together or one at a time) opens the next level straight away, and pays PASS_COINS once for
    // this level (the person pref 'lvlpass.N' is the receipt; it travels with the person, so a second device or a reset cannot pay it again)
    exSave = (m, results, coins) => {
      const W = results.writing && results.writing.free ? results.writing : null;
      const entry = { at:Date.now(), mode:m.mode, l:results.listening ? results.listening.correct : null, r:results.reading ? results.reading.correct : null, lt:results.listening ? results.listening.total : null, rt:results.reading ? results.reading.total : null };
      if (W) Object.assign(entry, { w:W.correct, wt:W.total, wm:1 });
      if (m.mode === 'writing') { delete entry.l; delete entry.r; delete entry.lt; delete entry.rt; }
      const sittings = this.state.exams.concat([entry]);
      wmarkFlag();
      const passed = LVL.passedList(sittings, LV);
      const bonus = LVL.passBonus(LV, sittings, prefGet('lvlpass.' + LV, 0));
      if (passed) LVL.markPassed(LV);
      if (bonus > 0) prefSet('lvlpass.' + LV, Date.now());
      const gain = coins + bonus;
      this.setState({ exm:Object.assign({}, m, { stage:'result', results, bonus, passed }), exams:sittings.slice(-20), dayMin:this.state.dayMin + (m.mode === 'full' ? 30 : 15), xp:this.state.xp + gain, dayXp:this.state.dayXp + gain });
      try { window.scrollTo(0, 0); } catch (e) {}
    };
    // free writing: the AI marks the sentences in one call and each long text in its own, side by side (about a minute with DeepSeek: 55 s for five sentences, 30-40 s an essay, measured 10 Dec)
    exMarkTok = 0;
    exMark = async () => {
      const m0 = this.state.exm; if (!m0) return;
      const tok = ++this.exMarkTok;
      clearInterval(this.exTimer);
      this.exPatch({ stage:'marking', markErr:'', markAt:Date.now() });
      const txt = (q) => String(m0.ans[q.id] || '');
      const sent = m0.qs.filter(q => q.kind === 'wsent'), long = m0.qs.filter(q => q.kind !== 'wsent');
      try {
        const [sm, lm] = await Promise.all([
          sent.length && sent.some(q => hanCount(txt(q))) ? gradeSentences(sent, sent.map(txt)) : Promise.resolve(sent.map(() => ({}))),
          Promise.all(long.map(q => (hanCount(txt(q)) ? gradeLong(q, txt(q), LV) : Promise.resolve({}))))
        ]);
        const m = this.state.exm; if (tok !== this.exMarkTok || !m) return;
        const marks = {}, byPart = {}; let pts = 0;
        sent.forEach((q, i) => { marks[q.id] = Object.assign({ max:q.pts }, scoreSentence(q, txt(q), sm[i])); });
        long.forEach((q, i) => { marks[q.id] = Object.assign({ max:q.pts }, scoreLong(q.pts, q.min, txt(q), lm[i])); });
        m.qs.forEach(q => { const k = marks[q.id]; byPart[q.part] = byPart[q.part] || { c:0, t:0 }; byPart[q.part].c += k.pts; byPart[q.part].t += k.max; pts += k.pts; });
        const results = Object.assign({}, m.results, { writing:{ sec:'writing', correct:pts, total:100, byPart, wrong:[], free:true, auto:false } });
        this.exSave(Object.assign({}, m, { marks }), results, Math.round(pts / 4));
      } catch (e) {
        if (tok === this.exMarkTok && this.state.exm) this.exPatch({ stage:'markfail', markErr:(e && e.message) || 'The marking did not work.' });
      }
    };
    // the marking failed and will not be tried again: a full exam is saved with listening and reading only; a writing sitting is dropped
    exMarkSkip = () => {
      const m = this.state.exm; if (!m) return;
      this.exMarkTok++;
      if (m.mode === 'full') { const results = Object.assign({}, m.results); delete results.writing; this.exSave(m, results, 0); }
      else this.exClose();
    };
    exContinue = () => { const m = this.state.exm; if (m) this.exBegin({ mode:'full', sec:m.results.reading ? 'writing' : 'reading', results:m.results, wfree:m.wfree }); };
    exClose = () => { clearInterval(this.exTimer); this.exMarkTok++; this.setState({ exm:null }); try { window.scrollTo(0, 0); } catch (e) {} };

    // ----- talk with AI -----
    setAiMode = (on) => { this.setState({ aiMode:on }); if (on && this.state.aiOn && !this.state.aim.length) this.aiStart(this.state.aiScn); };
    aiStart = (scnIdx) => {
      this.ttsUnlock();
      const on = prefGet('aimis', true) !== false;
      this.setState({ aiScn:scnIdx, aim:[], aiErr:'', aiInput:'', aiMis:null, aiMisOpen:null, aiBusy:true });
      this.aiGsLoad(() => { if (this.state.aiScn !== scnIdx || this.state.aim.length) return; this.setState({ aiMis:on ? this.aiMisPick() : null }); this.aiGo(scnIdx); });
    };
    // the grammar patterns (data/grammar-spots.js) are loaded after the first draw; a mission needs them, so the chat waits for them (at most 4 s)
    aiGsLoad = (go) => {
      let done = false; const once = () => { if (!done) { done = true; go(); } };
      if (window.SHANLU_GSPOTS || !window.ShanluData || !window.ShanluData.load) { once(); return; }
      try { window.ShanluData.load(['data/grammar-spots.js'], once); } catch (e) { once(); return; }
      setTimeout(once, 4000);
    };
    aiGo = (scnIdx) => { this.aiAsk([{ role:'user', content:'(Start the conversation with a short greeting and your first question.)' }], scnIdx, []); };
    // ---- "Ask about this": a sheet over any screen where you can ask the AI about what you see ----
    // The context is built from what the app knows (the question, your answer, the right one) or, on any other screen, from the page's text.
    // The first question about a screen is shared with the group (Worker /api/ai/ask, keyed by SHA-1 of the screen and the question); reports go to
    // the Worker's queue (/api/ai/report), which the "AI reports" workflow turns into a review pack. Without the friends board both are skipped.
    askLast = null; askTok = 0;
    askMember = () => !!(FR && FR.enabled() && FR.identity());
    // "I think mine's right" (22 Dec): send a typed answer that was marked wrong to the review queue (Worker /api/ai/report, why "right"). The Monday
    // "AI reports" workflow puts it in a pack, DeepSeek judges it, and a yes becomes an also-right pair or a fixed card. State dsp = the answer sent.
    dspKey = () => { const S = this.state; const q0 = this.quizQs[S.qi] || {}; return [S.screen, S.qi, String(this.quizYours(q0, ' ') || '').trim(), q0.prompt || '', q0.big || ''].join('|'); };
    dispute = async () => {
      const c = this.askMistakeCtx(); const k = this.dspKey();
      if (!c || !this.askMember() || this.state.dsp === k) return;
      this.setState({ dsp:k, dspMsg:'Sending…' });
      try {
        await FR.report({ why:'right', k:'', kind:c.kind, title:c.title, ctx:c.text, q:String(c.yours || '').replace(/^said \(as the recogniser heard it\): /, 'said: ').slice(0, 300), a:String(c.right || '').slice(0, 600), note:'The learner thinks their answer should count as right.' });
        if (this.state.dsp === k) this.setState({ dspMsg:'Sent. It gets checked, and if your answer is right, it will count from then on.' });
      } catch (e) {
        if (this.state.dsp === k) this.setState({ dsp:k + '!', dspMsg:'Could not send it (' + (e && e.message ? e.message : 'no connection') + '). Try again in a moment.' });
      }
    };
    // ---- Mistake notebook (Review > Mistakes): every wrong answer in Review, the Path and tests, kept with the same context the Ask sheet
    // uses, so it can be asked about later. The same mistake again counts up (n) and comes back to the top; "Got it" puts it away.
    nbLog = (c0) => {
      const c = c0 || this.askMistakeCtx(); if (!c || !c.mistake) return '';
      const e = nbAll().e.slice(); const k = String(c.key).slice(0, 240); const now = Date.now();
      const i = e.findIndex(x => x.k === k);
      const mixW = c.kind === 'path' ? c.diffA : c.yours;
      if (i >= 0) e[i] = Object.assign({}, e[i], { n:(e[i].n || 1) + (c0 ? 0 : 1), at:c0 ? e[i].at : now, got:0 });
      else e.push({ k, kind:c.kind, label:c.label, title:String(c.title || '').slice(0, 160), word:c.word || '', yours:String(c.yours || '').slice(0, 120), right:String(c.right || '').slice(0, 160),
        mix:mixW && BANK[mixW] && mixW !== c.word ? mixW : '', ctx:String(c.text || '').slice(0, 900), n:1, at:now, first:now, got:0, ai:null });
      nbPut(e); this.setState({ nbTick:(this.state.nbTick || 0) + 1 });
      return k;
    };
    nbGot = (k) => {
      const e = nbAll().e.map(x => (x.k === k ? Object.assign({}, x, x.got ? { got:0, at:Date.now() } : { got:Date.now() }) : x));
      nbPut(e); this.setState({ nbTick:(this.state.nbTick || 0) + 1 });
    };
    nbClear = () => { nbPut(nbAll().e, Date.now()); this.setState({ nbTick:(this.state.nbTick || 0) + 1, nbShowGot:false }); };
    nbCtx = (x) => ({ kind:x.kind, mistake:true, label:x.label, title:x.title, key:x.k, word:x.word, yours:x.yours, right:x.right, diffA:x.mix || x.yours, diffB:x.word || x.right,
      text:x.ctx + '\n(Opened from the learner\'s mistake notebook: this mistake happened ' + (x.n || 1) + ' time' + ((x.n || 1) === 1 ? '' : 's') + '.)' });
    nbAsk = (k) => { const x = nbAll().e.find(y => y.k === k); if (x) this.askOpenWith(this.nbCtx(x)); };
    // the Ask sheet's "Save to my mistakes": keep the AI's answer (and up to two examples) with the mistake
    nbSaveAi = (i) => {
      const A = this.state.ask; const m = A && A.msgs[i]; if (!m || !m.a || !A.ctx.mistake) return;
      const k = String(A.ctx.key).slice(0, 240);
      if (!nbAll().e.some(x => x.k === k)) this.nbLog(A.ctx);
      const ai = { a:String(m.a.answer || '').slice(0, 700), ex:(m.a.examples || []).slice(0, 2).map(x => ({ zh:String(x.zh).slice(0, 120), en:String(x.en || '').slice(0, 160) })) };
      nbPut(nbAll().e.map(x => (x.k === k ? Object.assign({}, x, { ai }) : x)));
      this.askMsgPatch(i, { saved:true });
    };
    // practise the words behind the open mistakes (and the tricky words) as one Review session
    nbWords = () => {
      const S = this.state; const seen = {}; const out = [];
      const add = (zh) => { if (zh && !seen[zh] && BANK[zh] && S.ws[zh] && S.ws[zh].see && S.ws[zh].see.s > 0) { seen[zh] = true; out.push(zh); } };
      nbAll().e.filter(x => !x.got).forEach(x => add(x.word));
      this.trickyWordIds().forEach(add);
      return out;
    };
    nbPractise = () => {
      const S = this.state; const words = this.nbWords().slice(0, 20); if (!words.length) return;
      const q = shuffle(words.map(zh => (S.ws[zh].hear && S.ws[zh].hear.s > 0 && Math.random() < 0.5 ? zh + '#h' : zh)));
      this.lapsed = {}; this.rvKey = null;
      this.go('review');
      this.setState({ rq:q, rtotal:q.length, qpicked:[], rdone:0, rxp:0, rcomplete:false, rflip:false, rpy:false, rcounts:{ again:0, hard:0, good:0, easy:0 }, rlast:null, rrun:0, rmiss:[], qchecked:false, qchoice:null, qtyped:'', qfeed:'' });
    };
    // tricky marks by hand: a word (Review) or a grammar point (quiz screens, Mistakes page)
    trickyToggle = (kind, id) => {
      const k = kind + ':' + id; const on = kind === 'w' ? trickyW(id) : trickyG(id);
      flagSet(k, !on, kind === 'w' ? lapseOf(id) : glapseOf(id));
      this.setState({ nbTick:(this.state.nbTick || 0) + 1 });
    };
    trickyGrammarIds = () => {
      const ids = {}; Object.keys(prefGet('glapse', {}) || {}).forEach(k => { ids[k] = 1; });
      Object.keys(prefGet('flag', {}) || {}).filter(k => k.startsWith('g:')).forEach(k => { ids[k.slice(2)] = 1; });
      const reg = gptReg(); return Object.keys(ids).filter(id => reg[id] && trickyG(id));
    };
    trickyWordIds = () => {
      const ids = {}; Object.keys(prefGet('lapse', {}) || {}).forEach(k => { ids[k] = 1; });
      Object.keys(prefGet('flag', {}) || {}).filter(k => k.startsWith('w:')).forEach(k => { ids[k.slice(2)] = 1; });
      return Object.keys(ids).filter(zh => BANK[zh] && trickyW(zh));
    };
    practiseTrickyGrammar = () => {
      const ids = this.trickyGrammarIds(); const list = gptSession(this.state, LVLS.slice(), Math.min(12, Math.max(ids.length, 1) * 2), true, false, ids);
      if (!list.length) return;
      this.quizQs = list; this.rvKey = null;
      this.setState({ screen:'quiz', qmode:'greview', glast:null, qi:0, qpicked:[], qtyped:'', qchoice:null, qfeed:'', qerr:'', qbusy:false, qchecked:false, qcorrect:false, qscore:0, qcombo:0, qbest:0, qxp:0, qgain:0, qres:[], qdone:false, qself:false });
      try { window.scrollTo(0, 0); } catch (e) {}
    };
    openLessonById = (id) => { if (LESSON_AT[id] === undefined) return; this.setState({ pstop:'', plNote:'', plAlt:'', ggopen:null, gq:'', glesson:LESSON_AT[id] }); this.go('grammar'); };
    nbVals = (S, rv) => {
      void S.nbTick;
      const all = nbAll().e; const open = all.filter(x => !x.got), got = all.filter(x => x.got);
      const LBL = { review:'Review', path:'Path stop', test:'Test', grammar:'Grammar' };
      const ago = (t) => { const d = Math.round((dayStartMs() - new Date(new Date(t).toDateString()).getTime()) / DAY_MS); return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? d + ' days ago' : new Date(t).toLocaleDateString(undefined, { month:'short', day:'numeric' }); };
      const wd = (zh) => (zh && BANK[zh] ? { zh, py:BANK[zh].py, en:BANK[zh].en } : null);
      const mixOf = (zh) => { const x = all.find(y => y.word === zh && y.mix); if (x) return x.mix; const c = confusers(zh); return c.look[0] || c.family[0] || ''; };
      const row = (x) => {
        const w = wd(x.word), m = wd(x.mix);
        const ex = x.ai && Array.isArray(x.ai.ex) ? x.ai.ex.map(e => ({ zh:e.zh, py:aiPinyin(segHsk(e.zh)), en:e.en })) : [];
        return { k:x.k, label:LBL[x.kind] || x.label || 'Mistake', when:ago(x.at), times:(x.n || 1) > 1 ? (x.n + ' times') : '', hasTimes:(x.n || 1) > 1,
          hasWord:!!w, zh:w ? w.zh : '', py:w ? w.py : '', en:w ? w.en : '', tricky:!!(x.word && BANK[x.word] && trickyW(x.word)),
          yours:x.yours || '(nothing)', right:x.right || '', hasRight:!!x.right,
          hasMix:!!m, mixZh:m ? m.zh : '', mixPy:m ? m.py : '', mixEn:m ? m.en : '', hearMix:() => m && this.sayAi(m.zh, 'nbm'),
          hasAi:!!(x.ai && x.ai.a), ai:x.ai ? x.ai.a : '', aiEx:ex, hasAiEx:ex.length > 0,
          hear:() => w && this.sayAi(w.zh, 'nb'), ask:() => this.nbAsk(x.k), got:() => this.nbGot(x.k), gotText:x.got ? 'Not yet' : 'Got it', cls:x.got ? 'nb-got' : '' };
      };
      const lps = prefGet('lapse', {}) || {};
      void lps; const tricky = this.trickyWordIds().sort((a, b) => lapseOf(b) - lapseOf(a) || (a < b ? -1 : 1)).slice(0, 12).map(zh => {
        const m = wd(mixOf(zh));
        return { zh, py:BANK[zh].py, en:BANK[zh].en, n:lapseOf(zh) >= LEECH_AT ? 'Forgotten ' + lapseOf(zh) + ' times' : 'Marked by you', unmark:() => this.trickyToggle('w', zh), hasMix:!!m, mixZh:m ? m.zh : '', mixPy:m ? m.py : '', mixEn:m ? m.en : '', hear:() => this.sayAi(zh, 'nb') };
      });
      const prac = S.screen === 'mistakes' ? this.nbWords().length : 0;
      const shown = S.nbShow || 20;
      // D7 on the Review card: a word forgotten LEECH_AT+ times gets a box with a second example and the word it gets mixed up with
      const lpN = rv && rv.rzh ? lapseOf(rv.rzh) : 0;
      const rAns = !!(rv && rv.rzh && BANK[rv.rzh] && S.screen === 'review' && S.rq.length && ((rv.rkind === 'flip' && S.rflip) || (rv.rAuto && S.qchecked)));   // a Review card showing its answer
      const leechOn = rAns && trickyW(rv.rzh);
      const lx = leechOn ? (EXS[rv.rzh] || []).find(e => e && e.zh && e.zh !== rv.shownEx) : null;
      const lm = leechOn ? wd(mixOf(rv.rzh)) : null;
      // after a grammar answer (Grammar review, lesson practice): mark the point tricky, and after a wrong one a rule box with its formula and an example
      const gq = S.screen === 'quiz' && S.qchecked && this.quizQs ? this.quizQs[S.qi] : null;
      const gpid = gq && gq.pt && gptReg()[gq.pt] ? gq.pt : '';
      const gpt0 = gpid ? gptReg()[gpid] : null; const gL = gpt0 ? lessonById(gpt0.lesson) : null;
      const gTr = gpid ? trickyG(gpid) : false, gN = gpid ? glapseOf(gpid) : 0;
      const gEx = gL ? (gL.examples.find(e => e.parts && e.parts.length) || gL.examples[0]) : null;
      const trG = this.trickyGrammarIds().map(id => { const pt = gptReg()[id]; const L = lessonById(pt.lesson); const n = glapseOf(id);
        return { title:pt.title, lv:'HSK ' + pt.level, n:n >= G_TRICKY_AT ? 'Missed ' + n + ' times' : 'Marked by you', hasLesson:LESSON_AT[pt.lesson] !== undefined, lesson:() => this.openLessonById(pt.lesson), unmark:() => this.trickyToggle('g', id), hasFormula:!!L, formula:L ? gChips(L) : [] };
      }).sort((a, b) => (a.title < b.title ? -1 : 1));
      return {
        nbOpenN:open.length, nbHasOpen:open.length > 0, nbRows:open.slice(0, shown).map(row), nbMoreShow:open.length > shown, nbMore:() => this.setState({ nbShow:shown + 30 }),
        nbGotN:got.length, nbHasGot:got.length > 0, nbShowGot:!!S.nbShowGot, nbGotRows:S.nbShowGot ? got.slice(0, 60).map(row) : [],
        nbGotToggle:() => this.setState({ nbShowGot:!S.nbShowGot }), nbGotLabel:(S.nbShowGot ? 'Hide' : 'Show') + ' the ' + got.length + ' you have got', nbClear:this.nbClear,
        nbEmpty:!all.length && !tricky.length && !trG.length, nbTricky:tricky, nbHasTricky:tricky.length > 0,
        nbCanPrac:prac > 0, nbPracText:'Practise ' + Math.min(prac, 20) + ' of these word' + (Math.min(prac, 20) === 1 ? '' : 's'), nbPractise:this.nbPractise,
        leechShow:leechOn, leechN:lpN >= LEECH_AT ? 'You have forgotten this word ' + lpN + ' times. Here is another way in.' : 'You marked this word as tricky. Here is another way in.', leechUnmark:() => rv && this.trickyToggle('w', rv.rzh),
        wFlagShow:rAns && !leechOn, wFlag:() => rv && this.trickyToggle('w', rv.rzh),
        leechHasEx:!!lx, leechExZh:lx ? lx.zh : '', leechExPy:lx ? lx.py : '', leechExEn:lx ? lx.en : '', leechHearEx:() => lx && this.sayAi(lx.zh, 'lx'),
        leechHasMix:!!lm, leechMixZh:lm ? lm.zh : '', leechMixPy:lm ? lm.py : '', leechMixEn:lm ? lm.en : '', leechHearMix:() => lm && this.sayAi(lm.zh, 'lm'),
        leechZh:leechOn ? rv.rzh : '', leechEn:leechOn ? BANK[rv.rzh].en : '',
        gFlagShow:!!gpid, gFlagText:gTr ? 'Tricky point · unmark' : 'Mark as tricky', gFlagCls:'trk-flag' + (gTr ? ' on' : ''), gFlag:() => gpid && this.trickyToggle('g', gpid),
        gRuleShow:!!(gpid && gL && !S.qcorrect), gRuleTitle:gL ? gL.title : '', gRuleTricky:gTr && gN >= G_TRICKY_AT ? 'Tricky point: missed ' + gN + ' times, so it comes up more often now.' : (gTr ? 'You marked this point as tricky, so it comes up more often.' : ''), gRuleHasTricky:gTr,
        gRuleFormula:gL ? gChips(gL) : [], gRuleHasEx:!!gEx, gRuleExParts:gEx && gEx.parts ? gEx.parts : [], gRuleExHasParts:!!(gEx && gEx.parts && gEx.parts.length), gRuleExNoParts:!!(gEx && !(gEx.parts && gEx.parts.length)), gRuleExZh:gEx ? gEx.zh : '', gRuleExPy:gEx ? gEx.py : '', gRuleExEn:gEx ? gEx.en : '',
        gRuleHear:() => gEx && this.say(gEx.zh, 'grule'), gRuleOpen:() => gpt0 && this.openLessonById(gpt0.lesson), gRuleCanOpen:!!(gpt0 && LESSON_AT[gpt0.lesson] !== undefined && S.qmode !== 'grammar'),
        nbTrG:trG, nbHasTrG:trG.length > 0, nbPracG:this.practiseTrickyGrammar,
      };
    };
    // what the learner answered on a checked question (tiles joined with `sep`), for the "Yours:" line and the Ask / mistakes context
    quizYours = (q0, sep) => {
      const S = this.state; if (!q0) return '';
      const lab = (id) => { const o = (q0.options || []).find(x => x.id === id); return o ? String(o.label) : ''; };
      if (q0.type === 'mc' || q0.type === 'listen') return lab(S.qchoice);
      if (q0.type === 'order') return (S.qpicked || []).map(i => q0.tiles[i]).join(sep);
      if (q0.type === 'spot') return q0.tokens && q0.tokens[S.qchoice] != null ? 'tapped “' + q0.tokens[S.qchoice] + '”' : '';
      if (q0.type === 'ssay') { const sp = S.spk; return sp && sp.heard ? 'said (as the recogniser heard it): ' + sp.heard : ''; }   // Say the sentence: what was heard
      return S.qtyped || '';
    };
    askMistakeCtx = () => {
      const S = this.state;
      if ((S.screen === 'review' || S.screen === 'quiz') && S.qchecked && !S.qcorrect && this.quizQs.length) {
        const q0 = this.quizQs[Math.min(S.qi, this.quizQs.length - 1)];
        const lab = (id) => { const o = (q0.options || []).find(x => x.id === id); return o ? String(o.label) : ''; };
        const yours = this.quizYours(q0, ' ');
        const word = q0.rv ? itemOf(q0.rit).zh : ''; const b = word ? BANK[word] : null;
        const kind = S.screen === 'review' ? 'review' : isG(S.qmode) ? 'grammar' : 'test';
        const right = [q0.type === 'mc' || q0.type === 'listen' ? lab(q0.correct) : '', q0.reveal, q0.py].filter((x, i, a) => x && a.indexOf(x) === i).join(' / ');
        const lines = [
          (kind === 'review' ? 'Review card' : kind === 'grammar' ? 'Grammar practice' + (q0.gtitle ? ' (' + q0.gtitle + ')' : '') : 'Test question') + (q0.kicker ? ': ' + q0.kicker : ''),
          b ? 'The word being practised: ' + word + ' (' + b.py + ') “' + b.en + '”' : '',
          'Question: ' + [q0.prompt, q0.big, q0.sub].filter(Boolean).join(' / '),
          q0.type === 'listen' ? 'A listening question: the learner heard the audio and picked what they heard.' : '',
          (q0.options || []).length ? 'Options: ' + q0.options.map(o => String(o.label)).join(' | ') : '',
          q0.type === 'order' ? 'Tiles to put in order: ' + (q0.tiles || []).join(' | ') : '',
          q0.type === 'spot' ? 'Sentence (the learner taps the part that is wrong): ' + (q0.tokens || []).join('') : '',
          'The learner answered: ' + (yours || '(nothing)'),
          'The site\'s right answer: ' + right,
          q0.model ? 'Model answer: ' + q0.model : '',
          q0.explain ? 'The site\'s explanation: ' + q0.explain : '',
          S.qfeed ? 'What the answer checker said: ' + S.qfeed : ''
        ].filter(Boolean);
        return { kind, mistake:true, label:kind === 'review' ? 'Review card' : kind === 'grammar' ? 'Grammar' : 'Test', title:(word ? word + ' · ' : '') + 'you answered ' + (yours || '(nothing)'),
          text:lines.join('\n'), key:[kind, q0.type, q0.prompt, q0.big, right, yours].join('|'), word, yours, right };
      }
      if (S.screen === 'plesson' && S.pl && !S.pl.done) {
        const pl = S.pl, st = pl.steps[pl.i];
        if (st && st.t !== 'meet' && pl.checked && pl.pick && pl.pick !== st.zh && BANK[st.zh] && BANK[pl.pick]) {
          const b = BANK[st.zh], pk = BANK[pl.pick];
          const prompt = st.kind === 'mean' ? 'What does this word mean? ' + st.zh + ' (' + b.py + ')' : st.kind === 'hear' ? 'Which word did you hear? (a listening question)' : st.kind === 'rev' ? 'Which word means “' + b.en + '”?' : 'Which word fits the gap? ' + st.ex.zh.replace(st.zh, '＿＿') + ' (' + st.ex.en + ')';
          const opt = (zh) => (st.kind === 'mean' ? '“' + BANK[zh].en + '”' : zh + ' (' + BANK[zh].py + ')');
          const yours = st.kind === 'mean' ? pk.en : pl.pick;
          const lines = ['Path stop question (the learner is meeting new words)', 'Question: ' + prompt, 'Options: ' + st.opts.map(opt).join(' | '),
            'The learner picked: ' + opt(pl.pick) + (st.kind === 'mean' ? ', which is the meaning of ' + pl.pick + ' (' + pk.py + ')' : ', which means “' + pk.en + '”'),
            'The right answer: ' + st.zh + ' (' + b.py + ') “' + b.en + '”'];
          return { kind:'path', mistake:true, label:'Path stop', title:st.zh + ' · you picked ' + yours, text:lines.join('\n'), key:['path', st.kind, st.zh, pl.pick].join('|'), word:st.zh, yours, right:st.zh, diffA:pl.pick, diffB:st.zh };
        }
      }
      return null;
    };
    askScreenCtx = () => {
      const S = this.state; const h1 = document.querySelector('.top h1'); const main = document.querySelector('main');
      const title = ((h1 && h1.textContent) || '').trim() || 'Shanlu';
      const parts = main ? Array.from(main.children).filter(el => !el.matches('header.top, footer, nav, .ask-wrap, .banner, .mstoast')).map(el => el.innerText || '') : [];
      const text = parts.join('\n').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 1800);
      return { kind:'screen', mistake:false, label:'This screen', title, text:'Screen: ' + title + '\nWhat the screen shows (its text):\n' + text, key:'screen|' + S.screen + '|' + title + '|' + text.slice(0, 600) };
    };
    askOpenWith = (ctx, q) => {
      this.askTok++;
      this.setState({ ask:{ ctx, msgs:[], busy:false, err:'', input:'', rep:false, repText:'', repMsg:'' } });
      setTimeout(() => { const el = document.querySelector('.ask-inp'); if (el && !q) { try { el.focus({ preventScroll:true }); } catch (e) {} } }, 60);
      if (q) this.askSend(q);
    };
    askWhy = () => { const c = this.askMistakeCtx(); if (!c) return; this.askLast = Object.assign({}, c, { at:Date.now() }); this.askOpenWith(c, 'Why was my answer wrong?'); };
    askBtn = () => this.askOpenWith(this.askMistakeCtx() || this.askScreenCtx());
    askClose = () => { this.askTok++; this.setState({ ask:null }); };
    askType = (e) => { const A = this.state.ask; if (A) this.setState({ ask:Object.assign({}, A, { input:e.target.value }) }); };
    askKey = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.askSend(); } else if (e.key === 'Escape') this.askClose(); };
    askSend = async (raw) => {
      const S = this.state, A = S.ask; if (!A || A.busy) return;
      const text = String(typeof raw === 'string' ? raw : A.input || '').trim().slice(0, 300); if (!text) return;
      if (!S.aiOn) { this.setState({ ask:Object.assign({}, A, { err:'The AI is not set up on this device yet.' }) }); return; }
      const first = !A.msgs.length;
      const msgs = A.msgs.concat([{ who:'me', text }]);
      const tok = ++this.askTok;
      this.setState({ ask:Object.assign({}, A, { msgs, busy:true, err:'', input:'' }) });
      const put = (patch) => { const cur = this.state.ask; if (!cur || this.askTok !== tok) return null; const nx = Object.assign({}, cur, patch); this.setState({ ask:nx }); return nx; };
      const member = this.askMember();
      try {
        const k = first ? await sha1hex(A.ctx.key + '\n' + askNorm(text)) : '';
        if (first && member) {   // the same first question about the same screen: the group's shared answer (no AI call)
          try { const r = await FR.askGet(k); if (r && r.hit && r.hit.a && r.hit.a.answer) { put({ busy:false, msgs:msgs.concat([{ who:'ai', a:askClean(r.hit.a), by:r.hit.by || 'AI', shared:true, k, q:text }]) }); return; } } catch (e) {}
        }
        const hist = msgs.map((m, i) => (m.who === 'me' ? { role:'user', content:(i === 0 ? 'On my screen:\n' + A.ctx.text + '\n\nMy question: ' : '') + m.text } : { role:'assistant', content:JSON.stringify(m.a) }));
        const out = await askCall(ALL ? 0 : LV, hist);
        const by = out.by || 'AI'; const a = askClean(out);
        const nx = put({ busy:false, msgs:msgs.concat([{ who:'ai', a, by, shared:false, k, q:text }]) });
        if (!nx) return;
        if (first && member && k) FR.askPut({ k, kind:A.ctx.kind, title:A.ctx.title, q:text, by, a }).catch(() => {});
        if (a.card_wrong) this.askFlag(nx.msgs.length - 1);
      } catch (e) { put({ busy:false, err:(e && e.message) || 'Something went wrong.' }); }
    };
    askMsgPatch = (i, patch) => { const A = this.state.ask; if (!A || !A.msgs[i]) return; const msgs = A.msgs.slice(); msgs[i] = Object.assign({}, msgs[i], patch); this.setState({ ask:Object.assign({}, A, { msgs }) }); };
    // the AI thinks the card is wrong: it goes to the review queue on its own (with the friends board), or is offered as a GitHub report
    askFlag = async (i) => {
      const A = this.state.ask; const m = A && A.msgs[i]; if (!m) return;
      if (!this.askMember()) { this.askMsgPatch(i, { flag:'local' }); return; }
      this.askMsgPatch(i, { flag:'busy' });
      try { await FR.report({ why:'ai', k:m.k || '', kind:A.ctx.kind, title:A.ctx.title, ctx:A.ctx.text, q:m.q || '', a:m.a.answer, note:m.a.card_note }); this.askMsgPatch(i, { flag:'sent' }); }
      catch (e) { this.askMsgPatch(i, { flag:'fail' }); }
    };
    askReportAnswer = async (i) => {
      const A = this.state.ask; const m = A && A.msgs[i]; if (!m || m.rep || !this.askMember()) return;
      this.askMsgPatch(i, { rep:'busy' });
      try { await FR.report({ why:'answer', k:m.k || '', kind:A.ctx.kind, title:A.ctx.title, ctx:A.ctx.text, q:m.q || '', a:m.a.answer, note:'A learner thinks this AI answer is wrong.' }); this.askMsgPatch(i, { rep:'sent' }); }
      catch (e) { this.askMsgPatch(i, { rep:'fail' }); }
    };
    askRepToggle = () => { const A = this.state.ask; if (A) this.setState({ ask:Object.assign({}, A, { rep:!A.rep, repMsg:'' }) }); };
    askRepType = (e) => { const A = this.state.ask; if (A) this.setState({ ask:Object.assign({}, A, { repText:e.target.value }) }); };
    askRepSend = async () => {
      const A = this.state.ask; if (!A || !this.askMember()) return;
      const note = String(A.repText || '').trim().slice(0, 600);
      if (!note) { this.setState({ ask:Object.assign({}, A, { repMsg:'Say what looks wrong first.' }) }); return; }
      this.setState({ ask:Object.assign({}, A, { repMsg:'Sending…' }) });
      const last = A.msgs.filter(m => m.who === 'ai').pop();
      try {
        await FR.report({ why:'card', k:'', kind:A.ctx.kind, title:A.ctx.title, ctx:A.ctx.text, q:'', a:last ? last.a.answer : '', note });
        const cur = this.state.ask; if (cur) this.setState({ ask:Object.assign({}, cur, { rep:false, repText:'', repMsg:'Thanks. It is on Alvin\'s list to check.' }) });
      } catch (e) { const cur = this.state.ask; if (cur) this.setState({ ask:Object.assign({}, cur, { repMsg:e && e.status === 429 ? 'That is a lot of reports for one day. Try again tomorrow.' : 'Could not send it: ' + ((e && e.message) || 'unknown problem') }) }); }
    };
    askVals(S) {
      const showing = (S.screen === 'review' || S.screen === 'quiz') ? !!(S.qchecked && !S.qcorrect && this.quizQs.length)
        : S.screen === 'plesson' ? !!(S.pl && !S.pl.done && S.pl.checked && S.pl.steps[S.pl.i] && S.pl.pick && S.pl.pick !== S.pl.steps[S.pl.i].zh) : false;
      if (showing) { const c = this.askMistakeCtx(); if (c) this.askLast = Object.assign(c, { at:Date.now() }); }   // remembered, so the Ask button can still offer it after you move on
      const A = S.ask;
      const out = { askWhyShow:showing, askWhy:this.askWhy, askBtn:this.askBtn, askOpen:!!A, askClose:this.askClose };
      if (!A) return Object.assign(out, { askMsgs:[], askChips:[], askHasChips:false, askBusy:false, askErr:'', askErrShow:false, askNoAi:false, askCtxLabel:'', askCtxTitle:'', askInput:'', askRepOpen:false, askRepMember:false, askRepGuest:false, askRepUrl:'', askRepText:'', askRepMsg:'', askRepMsgShow:false, askEmpty:false });
      const member = this.askMember();
      const c = A.ctx; const asked = {}; A.msgs.forEach(m => { if (m.who === 'me') asked[m.text] = true; });
      const chips = (c.mistake
        ? ['Why was my answer wrong?', (c.diffA || c.yours) && (c.diffB || c.right) ? 'How are “' + String(c.diffA || c.yours).slice(0, 24) + '” and “' + String(c.diffB || c.right).slice(0, 24) + '” different?' : '', 'Give me another example', 'How can I remember this?']
        : ['Explain what this screen is for', 'What should I practise here?', 'Help me read the Chinese on this screen']).filter(t => t && !asked[t]).map(t => ({ label:t, fn:() => this.askSend(t) }));
      const lm = this.askLast;
      if (!c.mistake && lm && Date.now() - lm.at < 30 * 60000) chips.unshift({ label:'About my last mistake (' + (lm.word || lm.label) + ')', fn:() => this.askOpenWith(lm, 'Why was my answer wrong?') });
      const flagText = (f) => ({ busy:'Sending it to the review list…', sent:'Sent to Alvin\'s review list.', fail:'Could not send it to the review list.', local:'You can report it with “Something wrong with this card?” below.' }[f] || '');
      return Object.assign(out, {
        askCtxLabel:c.label, askCtxTitle:c.title, askInput:A.input, askBusy:A.busy, askErr:A.err, askErrShow:!!A.err, askNoAi:!S.aiOn, askEmpty:!A.msgs.length && !A.busy,
        askSendFn:() => this.askSend(), askType:this.askType, askKey:this.askKey, askGoAi:() => { this.setState({ ask:null }); this.go('voice'); this.setSec('ai'); },
        askChips:A.busy ? [] : chips, askHasChips:!A.busy && chips.length > 0,
        askMsgs:A.msgs.map((m, i) => (m.who === 'me' ? { me:true, ai:false, text:m.text } : {
          me:false, ai:true, text:m.a.answer,
          examples:m.a.examples.map(e => { const toks = segHsk(e.zh); const hi = aiOutside(toks); return { zh:e.zh, py:aiPinyin(toks), en:e.en, hasWarn:hi.length > 0, warn:'Above your level: ' + hi.join(', ') }; }),
          hasEx:m.a.examples.length > 0, cardWrong:m.a.card_wrong, cardNote:m.a.card_note, flagText:flagText(m.flag), hasFlagText:!!flagText(m.flag),
          by:(m.shared ? 'Asked before in your group · ' : '') + 'Written by AI' + (m.by && m.by !== 'AI' ? ' (' + m.by + ')' : '') + ', not checked by a teacher',
          canRep:member, repText:m.rep === 'sent' ? 'Thanks, reported' : m.rep === 'busy' ? 'Sending…' : m.rep === 'fail' ? 'Could not send. Try again' : 'This answer seems wrong',
          canSave:!!c.mistake, saveText:m.saved ? 'Saved to your mistakes' : 'Save to my mistakes', saveOff:!!m.saved, save:() => this.nbSaveAi(i),
          repOff:m.rep === 'sent' || m.rep === 'busy', report:() => { if (m.rep === 'fail') this.askMsgPatch(i, { rep:'' }); this.askReportAnswer(i); }
        })),
        askRepOpen:!!A.rep, askRepToggle:this.askRepToggle, askRepMember:member, askRepGuest:!member, askRepText:A.repText, askRepType:this.askRepType, askRepSend:this.askRepSend,
        askRepUrl:report(c.label + ': ' + c.title, c.title, c.text), askRepMsg:A.repMsg, askRepMsgShow:!!A.repMsg
      });
    }
    aiAsk = async (history, scnIdx, shown) => {
      this.setState({ aiBusy:true, aiErr:'' });
      try {
        const mis0 = this.state.aiMis; const fin = mis0 && mis0.fin ? finAll()[mis0.fin] : null;   // a chapter finale plays its own situation
        if (fin && shown.length && shown[shown.length - 1].who === 'me') this.finJudge(shown);   // the goal check runs beside the reply
        else if (mis0 && mis0.g.some(x => !x.ok) && shown.length && shown[shown.length - 1].who === 'me') this.misJudge(shown);   // so does the missions' grammar check
        const tR = Date.now(); const rateNow = this.lsnRate();
        const early = (zh) => { if (this.vstreamOk(zh)) this.ttsLiveStart(zh, rateNow); };   // her voice starts before the feedback is written
        const misArg = mis0 && !mis0.fin ? Object.assign({}, mis0, { turn:shown.filter(m => m.who === 'ai').length }) : mis0;   // (which mission item to steer to now)
        const out = await aiCall(history, fin ? { title:'Chapter finale. ' + fin.sit, goals:fin.goals } : scnIdx >= 0 ? AISCN[scnIdx] : null, misArg, early);
        this.aiReplyAt = Date.now();
        const asrT = this.aiTasr != null ? this.aiTasr : null; this.aiTasr = null;
        const tm = { asr:asrT, reply:Math.round((Date.now() - tR) / 100) / 10, voice:null };
        aitPut(aitGet().concat([tm])); this.setState({ aiTime:tm });
        const p = out.parsed; const toks = segHsk(p.zh);
        let sug = null;
        if (p.sug) { const st = segHsk(p.sug.zh); if (!aiOutside(st).length && aiPinyin(st)) sug = { zh:p.sug.zh, en:p.sug.en, py:aiPinyin(st), open:false }; }   // only suggest what the site can show with pinyin
        const msg = { who:'ai', zh:p.zh, en:p.en, py:aiPinyin(toks), outside:aiOutside(toks), pv:aiPreview(toks), raw:out.raw, sug };
        const next = shown.slice();
        const last = next[next.length - 1];
        let kept = '';
        if (last && last.who === 'me') {
          if (memOn()) (p.remember || []).forEach(f => { const t = cleanFact(f); if (t && !kept && !memFacts().some(x => x.t.toLowerCase() === t.toLowerCase())) { kept = t; memAdd(t); } });
          const mt = this.aiMisTick(last, p);
          next[next.length - 1] = Object.assign({}, last, { judged:true, fb:p.fb, mem:kept || undefined, mis:mt.said.length ? mt.said : undefined, misF:!!mt.fin });   // the judgement is about the learner's last line
          this.lsnJudge(next[next.length - 2], p.understood);
          if (mt.patch) this.setState(mt.patch);
          const cl = (this.state.aim || []).filter(x => x.who === 'me').pop();   // keep what the finale's goal check or the missions' grammar check already marked on this line
          if (cl && cl.zh === last.zh && cl.mis) { const L = next[next.length - 1]; next[next.length - 1] = Object.assign({}, L, { misF:!!(cl.misF || L.misF), mis:(L.mis || []).concat(cl.mis.filter(t => !(L.mis || []).includes(t))) }); }
        }
        this.setState({ aim:next.concat([msg]), aiBusy:false, memFacts:memFacts().slice() });
        const n = next.length + 1;
        this.sayAi(p.zh, 'aim' + next.length, this.lsnRate(), () => this.aiHandsFree(n));
      } catch (e) { this.setState({ aiBusy:false, aiErr:(e && e.message) || 'Something went wrong.' }); }
    };
    // ----- S3: missions in the AI chat. 2 grammar points (tricky first, then due, then the ones you write least well; only points whose lesson
    // you passed and whose pattern the browser can confirm) and 4 words of this level you have learned (saying them is due first). Mingming
    // steers towards them. A grammar point ticks when the AI says you used it right AND its pattern is in what you said; a word ticks when it is
    // in what you said (and the AI's correction did not take it out). A reply you said after opening the suggested reply does not count.
    // Coins: 5 a grammar point (it also counts as a right "write it" for that point, gptRecord 'w'), 2 a word, 10 more when all are done.
    aiMisPick = () => {
      const S = this.state; const reg = gptReg(); const P = (window.SHANLU_GSPOTS || {}).pats || {}; const sp = window.ShanluSpeak; const top = Math.max.apply(null, LVLS);
      const gids = Object.keys(reg).filter(id => reg[id].level <= top && gptOpen(S, id) && P[id] && reg[id].anc && sp && sp.gram(P[id], reg[id].anc.zh));
      const gs = gids.map(id => [(trickyG(id) ? 4 : 0) + (gptDueNow(S, id) ? 2 : 0) + (1 - gptInfo(S.gpt[id]).wm / 100) + Math.random() * 0.8, id]).sort((a, b) => b[0] - a[0]).slice(0, 2)
        .map(x => { const r = reg[x[1]]; return { id:r.id, t:r.title, ex:r.anc.zh, py:r.anc.py || '', en:r.anc.en || '', ok:false }; });
      const ws = Object.keys(BANK).filter(zh => S.ws[zh] && S.ws[zh].see && S.ws[zh].see.s > 0 && ['n', 'v', 'adj'].indexOf(BANK[zh].pos) >= 0)
        .map(zh => { const pr = S.ws[zh].prod || { s:0 }; return [(pr.s <= 0 || dueIn(pr, 0) <= 0 ? 2 : 0) + (pr.s > 0 ? 1 - retr(pr) : 0.5) + Math.random() * 0.8, zh]; })
        .sort((a, b) => b[0] - a[0]).slice(0, 4).map(x => ({ zh:x[1], py:BANK[x[1]].py, en:BANK[x[1]].en, ok:false }));
      return gs.length || ws.length ? { g:gs, w:ws, paid:false } : null;
    };
    aiMisTick = (me, p) => {
      const S = this.state; const mis = S.aiMis; const P = (window.SHANLU_GSPOTS || {}).pats || {}; const sp = window.ShanluSpeak;
      if (mis && mis.fin) return this.finTick(me, p);
      if (!mis || !me || me.cmp || !sp) return { said:[], patch:null };   // me.cmp: the suggested reply was open for this turn
      const text = me.zh || ''; const better = p.fb && p.fb.better ? p.fb.better : '';
      const said = []; let gain = 0;
      const w = mis.w.map(x => { if (x.ok || text.indexOf(x.zh) < 0 || (better && better.indexOf(x.zh) < 0)) return x; said.push(x.zh); gain += 2; return Object.assign({}, x, { ok:true }); });   // (grammar points: misJudge)
      if (!said.length) return { said, patch:null };
      const g = this.state.aiMis.g;   // (misJudge may have ticked one meanwhile)
      const all = g.every(x => x.ok) && w.every(x => x.ok); const bonus = all && !mis.paid ? 10 : 0;
      const S2 = this.state; gain += bonus;
      return { said, patch:{ aiMis:{ g, w, paid:mis.paid || all }, xp:S2.xp + gain, dayXp:S2.dayXp + gain } };
    };
    // the missions' grammar check (misJudgeAI) on the learner's latest line, beside the reply. A line said with the suggested reply open never counts.
    misJudge = async (msgs) => {
      const m = this.state.aiMis; if (!m || m.fin) return;
      const k = msgs.length - 1; const me = msgs[k]; if (!me || me.who !== 'me' || me.cmp) return;
      const points = m.g.map((x, i) => ({ n:i + 1, t:x.t, ex:x.ex, ok:x.ok })).filter(x => !x.ok);
      if (!points.length) return;
      const prev = msgs[k - 1] && msgs[k - 1].who === 'ai' ? msgs[k - 1].zh : '';
      let done;
      try { done = await misJudgeAI(points, prev, me.zh || ''); } catch (e) { return; }
      const cur = this.state.aiMis; if (!cur || cur.fin || !done.length) return;
      const said = []; let gain = 0;
      const g = cur.g.map((x, i) => { if (x.ok || done.indexOf(i + 1) < 0) return x; said.push(x.t); gain += 5; this.gptRecord(x.id, 'w', true, 'good'); return Object.assign({}, x, { ok:true }); });
      if (!said.length) return;
      const all = g.every(x => x.ok) && cur.w.every(x => x.ok); if (all && !cur.paid) gain += 10;
      const aim = this.state.aim.slice(); const at = aim.findIndex((x, j) => j >= k - 1 && x.who === 'me' && x.zh === me.zh);
      if (at >= 0) aim[at] = Object.assign({}, aim[at], { mis:(aim[at].mis || []).concat(said.filter(t => !(aim[at].mis || []).includes(t))) });
      const S = this.state;
      this.setState({ aiMis:Object.assign({}, cur, { g, paid:cur.paid || all }), aim, xp:S.xp + gain, dayXp:S.dayXp + gain });
    };
    // ---- P1 chapter finales ----
    finOpen = (uid) => {
      const f = finAll()[uid]; if (!f) return;
      this.ttsUnlock();
      const mis = { g:[], w:[], f:f.goals.map(t => ({ t, ok:false })), fin:uid, paid:false };
      const ready = !!this.state.aiOn;
      this.setState({ aiMode:true, aiScn:-1, aim:[], aiErr:'', aiInput:'', aiMis:mis, aiMisOpen:null, aiBusy:ready, aiPick:false, finEnd:false, finWon:null, pstop:null, cdSel:null });
      this.go('speak');
      if (ready) this.aiAsk([{ role:'user', content:'(Start the role-play: greet the learner in this setting, in character, and ask your first question.)' }], -1, []);
    };
    finTick = (me, p) => {
      const mis = this.state.aiMis;
      return { said:[], patch:null, fin:true };   // goals are decided by finJudge (the chat reply's own judgement was too generous)
    };
    finWin = (uid, mis) => {
      const S = this.state; const all = candoGet(); const had = all[uid]; const now = Date.now(); const pay = had ? FIN_AGAIN : FIN_COINS;
      prefSet('cando', Object.assign({}, all, { [uid]:{ t:had ? had.t : now, d:had ? had.d : ymd(new Date()), n:(had ? had.n || 1 : 0) + 1, l:now } }));
      return { aiMis:Object.assign({}, mis, { paid:true }), finWon:{ uid, first:!had, coins:pay }, finEnd:false, xp:S.xp + pay, dayXp:S.dayXp + pay, spokeToday:true, dayMin:S.dayMin + (S.spokeToday ? 0 : 6) };   // three goals can take fewer than the chat's 4 lines
    };
    // the separate goal check (finJudgeAI) over the chat so far; it runs beside each finale reply and once more on Finish
    finJudge = async (msgs) => {
      const m = this.state.aiMis; if (!m || !m.fin || m.paid || m.f.every(x => x.ok)) return;
      const uid = m.fin;
      const idx = [], lines = [];
      (msgs || []).forEach((x, k) => { if (x && x.zh && (x.who === 'ai' || x.who === 'me')) { idx.push(k); lines.push({ me:x.who === 'me', hint:!!(x.who === 'me' && x.cmp && x.cmp.same), zh:x.zh }); } });
      if (!lines.some(l => l.me && !l.hint)) return;
      let done;
      try { done = await finJudgeAI(m.f.map(x => x.t), lines); } catch (e) { return; }
      const cur = this.state.aiMis; if (!cur || cur.fin !== uid || cur.paid) return;
      const aim = this.state.aim.slice(); let hit = false;
      const f = cur.f.map((x, i) => {
        const d = (done || []).find(z => z.goal === i + 1); if (x.ok || !d) return x;
        const k = idx[d.at]; hit = true;
        if (aim[k] && aim[k].who === 'me') aim[k] = Object.assign({}, aim[k], { mis:(aim[k].mis || []).concat([x.t]), misF:true });   // the note goes on the line that did it
        return Object.assign({}, x, { ok:true });
      });
      if (!hit) return;
      const next = Object.assign({}, cur, { f });
      const patch = f.every(x => x.ok) ? this.finWin(uid, next) : { aiMis:next };
      patch.aim = aim;
      this.setState(patch);
    };
    finFinish = () => { this.setState({ finEnd:true }); this.finJudge(this.state.aim); };
    finStay = () => this.setState({ finEnd:false, finWon:null });
    finAgain = () => { const m = this.state.aiMis; if (m && m.fin) this.finOpen(m.fin); };
    finQuit = () => { this.setState({ aiMis:null, finEnd:false, finWon:null }); this.go('path'); };
    finBook = () => { const m = this.state.aiMis; this.setState({ aiMis:null, finEnd:false, finWon:null, cdLv:m && m.fin ? finLv(m.fin) : this.state.cdLv, cdSel:null }); this.go('cando'); };
    aiMisOff = () => { prefSet('aimis', false); this.setState({ aiMis:null, aiMisOpen:null }); };
    aiMisOn = () => { prefSet('aimis', true); this.aiGsLoad(() => this.setState({ aiMis:this.aiMisPick(), aiMisOpen:null })); };   // from the next reply on, Mingming steers towards it
    aiMisShow = (k) => { this.setState({ aiMisOpen:this.state.aiMisOpen === k ? null : k }); };
    aiSend = () => {
      const S = this.state; const text = (S.aiInput || '').trim();
      if (!text || S.aiBusy || !S.aiOn) return;
      try { if (window.speechSynthesis) window.speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch (e) {}   // lets the reply play on iPhone
      this.ttsUnlock();
      const toks = segHsk(text);
      const lastAi = S.aim[S.aim.length - 1];
      const cmp = lastAi && lastAi.who === 'ai' && lastAi.sug && lastAi.sug.open ? aiCompare(lastAi.sug.zh, lastAi.sug.py, text) : null;
      const me = { who:'me', zh:text, en:'', py:aiPinyin(toks), outside:aiOutside(toks), pv:aiPreview(toks), cmp };
      const shown = S.aim.concat([me]);
      const hist = [{ role:'user', content:'(Start the conversation with a short greeting and your first question.)' }];
      shown.forEach(m => { if (m.who === 'ai') hist.push({ role:'assistant', content:m.raw }); else hist.push({ role:'user', content:m.zh }); });
      const days = Object.assign({}, S.aiDays); const t = ymd(new Date()); days[t] = (days[t] || 0) + 1;
      const patch = { aim:shown, aiInput:'', aiAlts:[], aiDays:days, xp:S.xp + 2, dayXp:S.dayXp + 2 };
      if (days[t] >= 4 && !S.spokeToday) { patch.spokeToday = true; patch.dayMin = S.dayMin + 6; }
      this.setState(patch);
      this.aiAsk(hist.slice(-13), S.aiScn, shown);
    };
    // Listening. Built to cope with normal speed: it keeps listening through short pauses (the default stops at the first one), shows the words
    // as they come in, asks the recogniser for several guesses and prefers the guess made only of HSK 1 characters that fits the suggested
    // reply, and lets you tap another guess if it still heard it wrong.
    aiMic = (auto) => {
      this.ttsUnlock(); try { if (window.speechSynthesis) window.speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch (e) {}   // the reply that follows a spoken turn starts outside a tap
      if (this.state.asrMode === 'alibaba') { this.aiRecord(auto === true); return; }
      const SR = window.webkitSpeechRecognition || window.SpeechRecognition;
      if (!SR) return;
      if (this.state.aiListen) { try { this.recog && this.recog.stop(); } catch (e) {} return; }
      const lastM = this.state.aim[this.state.aim.length - 1];
      const hint = lastM && lastM.who === 'ai' && lastM.sug && lastM.sug.open ? lastM.sug.zh : '';
      let silence = null, cap = null, heard = false, dropped = false;
      try {
        this.micPrep(); const r = new SR(); this.recog = r;
        r.lang = 'zh-CN'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 5;
        const done = () => { clearTimeout(silence); clearTimeout(cap); try { r.stop(); } catch (e) {} };
        // Start over (21 Dec): this take is thrown away; its late result, error and end events change nothing (a new take may be running)
        this.recogDrop = () => { dropped = true; clearTimeout(silence); clearTimeout(cap); try { r.abort(); } catch (e) {} };
        r.onresult = (e) => {
          if (dropped) return;
          heard = true;
          let fin = '', interim = '', alts = [], finals = 0;
          for (let i = 0; i < e.results.length; i++) {
            const res = e.results[i];
            if (res.isFinal) { const c = aiBestGuess(res, hint); fin += c.text; finals++; alts = c.others; } else if (res[0]) interim += res[0].transcript;
          }
          this.setState({ aiInput:fin + interim, aiAlts:finals === 1 && !interim ? alts : [] });
          clearTimeout(silence); const pm = micPause(); if (pm) silence = setTimeout(done, interim ? pm + 1200 : pm);   // stop on its own after a natural pause (not at all in tap mode)
        };
        r.onerror = (ev) => {
          clearTimeout(silence); clearTimeout(cap); if (dropped) return;
          const err = ev && ev.error;
          if (err === 'no-speech' || err === 'aborted') { this.setState({ aiListen:false }); return; }
          this.setState({ aiListen:false, aiErr:'The microphone did not work. Check the browser permission, or type instead.' });
        };
        r.onend = () => { clearTimeout(silence); clearTimeout(cap); if (dropped) return; this.setState({ aiListen:false }); this.aiAutoSend(); };
        this.setState({ aiListen:true, aiErr:'', aiAlts:[] });
        r.start();
        cap = setTimeout(done, micPause() ? 20000 : 60000);
      } catch (e) { this.setState({ aiListen:false, aiErr:'The microphone could not start. Type instead.' }); }
    };
    // listening level: Mingming's lines get faster and longer when you keep up, and easier when you do not
    lsnRate = () => Math.max(0.6, Math.min(1.5, (this.state.speed || 1) * LSN_LEVELS[lsnLvl() - 1].factor));
    lsnJudge = (prev, understood) => {   // prev: the Mingming line the learner has just answered
      if (!lsnAuto() || !prev || prev.who !== 'ai') return;
      const missed = understood === false || !!prev.slow;
      const needed = !!prev.rev || (prev.plays || 0) >= 2;
      let note = '';
      if (missed) {
        LSN.ok = 0; LSN.miss = (LSN.miss || 0) + 1;
        if (LSN.miss >= 2 && lsnLvl() > 1) { LSN.lvl = lsnLvl() - 1; LSN.miss = 0; note = 'A little easier now: listening level ' + lsnLvl() + ' of 5.'; }
      } else if (needed || understood !== true) { LSN.ok = 0; }
      else {
        LSN.miss = 0; LSN.ok = (LSN.ok || 0) + 1;
        if (LSN.ok >= 3 && lsnLvl() < 5) { LSN.lvl = lsnLvl() + 1; LSN.ok = 0; note = 'You kept up: listening level ' + lsnLvl() + ' of 5.'; }
      }
      saveLsn(); this.setState({ lsnLvl:lsnLvl(), lsnNote:note });
    };
    lsnStep = (d) => { LSN.lvl = Math.max(1, Math.min(5, lsnLvl() + d)); LSN.ok = 0; LSN.miss = 0; saveLsn(); this.setState({ lsnLvl:lsnLvl(), lsnNote:'' }); };
    lsnAutoToggle = () => { prefSet('lsnAuto', !lsnAuto()); this.setState({ lsnAuto:lsnAuto(), lsnNote:'' }); };
    aiPlay = (k) => {
      const a = this.state.aim.slice(); const m = a[k]; if (!m) return;
      a[k] = Object.assign({}, m, { plays:(m.plays || 0) + 1 }); this.setState({ aim:a });
      this.sayAi(m.zh, 'aim' + k, this.lsnRate());
    };
    aiSlower = (k) => {   // plays the line again, slower; this counts as "not caught"
      const a = this.state.aim.slice(); const m = a[k]; if (!m) return;
      a[k] = Object.assign({}, m, { slow:true, plays:(m.plays || 0) + 1 }); this.setState({ aim:a });
      this.sayAi(m.zh, 'aim' + k, Math.max(0.6, this.lsnRate() * 0.75));
    };
    // hands-free: when Mingming has finished speaking, the microphone opens by itself
    aiHandsFree = (n) => {
      setTimeout(() => {
        const S = this.state;
        if (!S.handsFree || S.screen !== 'speak' || S.aim.length !== n || S.aiBusy || S.aiListen || S.asrBusy || !S.aiOn || !this.voiceOnlyOn()) return;
        this.aiMic(true);
      }, 500);
    };
    aiPauseToggle = () => {
      const order = ['quick', 'relaxed', 'tap']; const cur = order.indexOf(AICFG.pause) >= 0 ? AICFG.pause : 'relaxed';
      AICFG.pause = order[(order.indexOf(cur) + 1) % 3]; saveAiCfg(); this.setState({ micPauseK:AICFG.pause });
    };
    aiHfToggle = () => {
      AICFG.handsFree = !this.state.handsFree; saveAiCfg(); prefSet('handsFree', !!AICFG.handsFree); this.setState({ handsFree:!!AICFG.handsFree });
      const S = this.state, last = S.aim[S.aim.length - 1];
      if (S.handsFree && last && last.who === 'ai' && !S.aiBusy && !S.aiListen && this.voiceOnlyOn()) this.aiMic(true);
    };
    // ----- API keys that follow the person: only when switched on, and only as an encrypted blob (secrets.js) -----
    // The passphrase stays on the person's devices (AICFG.syncPass, never synced). The server holds scrambled text it cannot read.
    keyVal = () => ({ key:AICFG.key || null, aliKey:aliCfg().key || null, aliWs:aliCfg().ws || '' });
    secretsChanged = () => { this.secretsPush(); };
    secretsPush = async () => {
      if (!prefGet('syncKeys', false)) return;
      const SX = window.ShanluSecrets;
      if (!SX || !SX.available() || !AICFG.syncPass) return;   // nothing leaves the device without a passphrase
      try {
        const sealed = await SX.seal(this.keyVal(), AICFG.syncPass);   // sealed even when empty, so removing a key reaches the other devices too
        PERSON.secrets = { v:sealed, at:Date.now() }; savePerson();
      } catch (e) { this.setState({ keyMsg:(e && e.message) || 'Could not encrypt the keys.' }); }
    };
    // keys that arrived from another device become this device's keys (encrypted: with the passphrase; the older plain copy: as it is)
    secretsOpen = async () => {
      const sec = PERSON.secrets && PERSON.secrets.v;
      if (!prefGet('syncKeys', false) || !sec || typeof sec !== 'object') return;
      const SX = window.ShanluSecrets;
      let v = null;
      if (SX && SX.isSealed(sec)) {
        if (!AICFG.syncPass) { this.setState({ keyLock:'need' }); return; }
        try { v = await SX.open(sec, AICFG.syncPass); } catch (e) { if (e && e.code === 'wrong') this.setState({ keyLock:'wrong' }); return; }
      } else if ('key' in sec || 'aliKey' in sec) { v = sec; }   // the older way: stored without a passphrase (the Settings screen offers to encrypt it)
      else return;
      if (v.key) AICFG.key = v.key; else delete AICFG.key;
      if (v.aliKey) AICFG.ali = Object.assign({ model:'qwen-flash' }, AICFG.ali, { key:v.aliKey, ws:v.aliWs || '' }); else delete AICFG.ali;
      const am = PERSON.prefs.aliModel; if (am && am.v !== undefined && AICFG.ali) AICFG.ali.model = am.v;
      saveAiCfg();
      this.setState({ keyLock:'', aiOn:aiReadyNow(), aliOn:!!aliCfg().key, aiProvider:aiProviderNow(), asrMode:asrModeNow(), ttsMode:ttsModeNow() });
    };
    keySyncToggle = () => {
      const on = !prefGet('syncKeys', false);
      prefSet('syncKeys', on);
      if (on) { this.setState({ syncKeys:true, keyPassInput:'', keyMsg:'', keyChanging:false }); if (AICFG.syncPass) this.secretsPush(); else this.secretsOpen(); }
      else {
        PERSON.secrets = { v:null, at:Date.now() }; savePerson();   // a newer empty copy takes the keys off the server
        delete AICFG.syncPass; saveAiCfg();
        this.setState({ syncKeys:false, keyLock:'', keyPassInput:'', keyMsg:'', keyChanging:false });
      }
    };
    keyChange = () => { this.setState({ keyChanging:true, keyPassInput:'', keyMsg:'' }); };
    keyPassGo = async () => {
      const SX = window.ShanluSecrets, pass = this.state.keyPassInput || '';
      if (!SX || !SX.available()) { this.setState({ keyMsg:'This browser cannot encrypt here (it needs a secure https page).' }); return; }
      if (pass.length < SX.MIN_LENGTH) { this.setState({ keyMsg:'The passphrase needs at least ' + SX.MIN_LENGTH + ' characters.' }); return; }
      const sec = PERSON.secrets && PERSON.secrets.v;
      this.setState({ keyBusy:true, keyMsg:'' });
      if (SX.isSealed(sec) && !this.state.keyChanging) {   // keys are already saved by another device: this passphrase must open them
        try { await SX.open(sec, pass); } catch (e) { this.setState({ keyBusy:false, keyMsg:'That passphrase does not open the saved keys.' }); return; }
        AICFG.syncPass = pass; saveAiCfg();
        await this.secretsOpen();
        this.setState({ keyBusy:false, keyPassInput:'', keyMsg:'Unlocked. Your keys are on this device now.' });
      } else {   // the first device, an older unencrypted copy, or a new passphrase
        AICFG.syncPass = pass; saveAiCfg();
        await this.secretsPush();
        this.setState({ keyBusy:false, keyPassInput:'', keyChanging:false, keyLock:'', keyMsg:'Saved, encrypted. On your other devices, enter the same passphrase once.' });
      }
    };
    // what arrived from the person's other devices becomes the live setting here
    personApply = () => {
      const g = (k) => (PERSON.prefs[k] ? PERSON.prefs[k].v : undefined);
      [['voiceOnly', 'voiceOnly'], ['handsFree', 'handsFree'], ['ttsMode', 'ttsMode'], ['ttsVoice', 'ttsVoice'], ['asr', 'asr'], ['provider', 'provider'], ['claudeModel', 'model']].forEach(p => { if (g(p[0]) !== undefined) AICFG[p[1]] = g(p[0]); });
      if (g('aliModel') !== undefined && AICFG.ali) AICFG.ali.model = g('aliModel');
      saveAiCfg();
      if (PERSON.lsn && PERSON.lsn.v) { LSN.lvl = PERSON.lsn.v.lvl || 1; LSN.ok = PERSON.lsn.v.ok || 0; LSN.miss = PERSON.lsn.v.miss || 0; }
      this.setState({ aiVoiceOnly:AICFG.voiceOnly !== false, handsFree:AICFG.handsFree === true, ttsMode:ttsModeNow(), ttsVoice:ttsVoiceNow(), asrMode:asrModeNow(), aiProvider:aiProviderNow(), aiOn:aiReadyNow(), aliOn:!!aliCfg().key,
        aiModel:AICFG.model || this.state.aiModel, aliModelInput:aliCfg().model || this.state.aliModelInput, lsnLvl:lsnLvl(), lsnAuto:lsnAuto(), memOn:memOn(), memFacts:memFacts(), syncKeys:prefGet('syncKeys', false) === true });
      this.secretsOpen();   // API keys (only if switched on): opened with the passphrase kept on this device
      this.settingsApply(true);
    };
    // Bring this device's settings in line with the person's saved ones. Study level and the reading style need a fresh page, which happens at most once per tab session.
    settingsApply = (fromSync) => {
      const g = (k) => (PERSON.prefs[k] ? PERSON.prefs[k].v : undefined);
      this.fromPerson = true;
      try { const sp = {}; SETTING_KEYS.forEach(k => { const v = g('set.' + k); if (v !== undefined && v !== this.state[k]) sp[k] = v; }); if (Object.keys(sp).length) this.setState(sp); }
      finally { this.fromPerson = false; }
      if (!fromSync) return;   // at start-up only the plain settings are applied; the page is never reloaded before anything has synced
      let guard = false; try { guard = sessionStorage.getItem('shanlu-setreload') === '1'; } catch (e) {}
      if (guard) return;
      let reload = false;
      const er = g('erhua');
      if ((er === 'on' || er === 'off') && er !== (ERHUA_ON ? 'on' : 'off')) { try { localStorage.setItem(ERHUA_KEY, er); reload = true; } catch (e) {} }
      const lv = g('level');
      if (typeof lv === 'number' && lv !== LV && (lv === 0 ? (LVL.unlockedLevels ? LVL.unlockedLevels().length : 0) >= 2 : lv >= 1 && LVL.unlocked(lv))) { try { localStorage.setItem('shanlu-level', String(lv)); reload = true; } catch (e) {} }
      if (reload) { try { sessionStorage.setItem('shanlu-setreload', '1'); } catch (e) {} this.persistNow(); try { location.reload(); } catch (e) {} }
    };
    // Settings chosen before they travelled: file them as the oldest value, so a later choice on any device wins.
    settingsSeed = () => {
      let changed = false;
      const S = this.state;
      Object.keys(SETTING_DEFAULT).forEach(k => { if (!PERSON.prefs['set.' + k] && S[k] !== undefined && S[k] !== SETTING_DEFAULT[k]) { PERSON.prefs['set.' + k] = { v:S[k], at:1 }; changed = true; } });
      if (!PERSON.prefs.erhua && ERHUA_ON) { PERSON.prefs.erhua = { v:'on', at:1 }; changed = true; }
      if (!PERSON.prefs.level && LV !== 1) { PERSON.prefs.level = { v:LV, at:1 }; changed = true; }
      if (changed) savePerson(false);
    };
    personTimer = null; personAt = 0;
    personChanged = () => {   // a change was made here: send it to the group's server soon, but not on every tap
      clearTimeout(this.personTimer);
      this.personTimer = setTimeout(() => {
        if (!FR || !FR.enabled() || !FR.identity()) return;
        if (Date.now() - this.personAt < 45000) { this.personChanged(); return; }
        this.personAt = Date.now();
        this.friendsProgressSync().catch(() => {});
      }, 20000);
    };
    // what Mingming remembers (follows the person)
    setRetention = (r) => { prefSet('retention', r); this.setState({ retTick:(this.state.retTick || 0) + 1 }); };
    toggleTones = () => { prefSet('tonesOptional', !tonesOptional()); this.setState({ retTick:(this.state.retTick || 0) + 1 }); };
    memRemember = (t) => { const c = cleanFact(t); if (c && memOn()) memAdd(c); this.setState({ memFacts:memFacts() }); };
    memToggle = () => { prefSet('memOn', !memOn()); this.setState({ memOn:memOn() }); };
    memForget = (i) => { const f = memFacts()[i]; if (f) memDrop(memKey(f.t)); this.setState({ memFacts:memFacts() }); };
    memClear = () => { memWipe(); this.setState({ memFacts:[] }); };
    // voice only: what the microphone heard is sent by itself (the recognised line stays on screen, with any correction under it)
    voiceOnlyOn = () => { const S = this.state; return !!S.aiVoiceOnly && !S.aiTyping && this.hasMicNow(); };
    hasMicNow = () => (this.state.asrMode === 'alibaba' ? !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext)) : !!(window.webkitSpeechRecognition || window.SpeechRecognition));
    aiAutoSend = () => { if (this.voiceOnlyOn() && (this.state.aiInput || '').trim() && !this.state.aiBusy) this.aiSend(); };
    aiVoToggle = () => {
      if (this.voiceOnlyOn()) { this.setState({ aiTyping:true }); return; }
      AICFG.voiceOnly = true; saveAiCfg(); prefSet('voiceOnly', true); this.setState({ aiVoiceOnly:true, aiTyping:false });
    };
    aiReveal = (k) => { const a = this.state.aim.slice(); if (!a[k]) return; a[k] = Object.assign({}, a[k], { rev:true }); this.setState({ aim:a }); };
    setTtsMode = (m) => {
      if (m === 'qwen' && !aliUsable()) { this.setState({ aliNote:'Save an Alibaba key first, then Qwen can speak for Mingming.' }); return; }
      AICFG.ttsMode = m; saveAiCfg(); prefSet('ttsMode', m); this.ttsWarned = false; this.setState({ ttsMode:ttsModeNow() });
    };
    setTtsVoice = (v) => { AICFG.ttsVoice = v; saveAiCfg(); prefSet('ttsVoice', v); this.setState({ ttsVoice:ttsVoiceNow() }); if (ttsModeNow() === 'qwen') this.sayAi('你好，我是明明。我们说中文吧。', 'ttsdemo'); };
    aiPickAlt = (t) => { this.setState({ aiInput:t, aiAlts:[] }); };
    aiShowSug = async () => {
      const a0 = this.state.aim; const i = a0.length - 1; if (i < 0 || a0[i].who !== 'ai') return;
      const open = (sug) => { const a = this.state.aim.slice(); if (a.length - 1 !== i) return; a[i] = Object.assign({}, a[i], { sug:Object.assign({}, sug, { open:true }) }); this.setState({ aim:a, aiSugBusy:false }); };
      if (a0[i].sug) { open(a0[i].sug); return; }
      if (this.state.aiSugBusy) return;
      this.setState({ aiSugBusy:true, aiErr:'' });   // made only now, when asked for (see aiSugCall)
      try {
        const S = this.state; const m = S.aiMis; const f = m && m.fin ? finAll()[m.fin] : null;
        const o = await aiSugCall(a0, f ? f.sit : S.aiScn >= 0 && SCEN[S.aiScn] ? SCEN[S.aiScn].title : '');
        const zh = String((o && o.zh) || '').trim(); const st = segHsk(zh); const py = zh && aiPinyin(st);
        if (!py) throw new Error('no suggestion');
        open({ zh, en:String((o && o.en) || ''), py });
      } catch (e) { this.setState({ aiSugBusy:false, aiErr:'I could not make a suggestion just now. Tap Suggest a reply to try again.' }); }
    };
    aiUseSug = () => { const a = this.state.aim; const m = a[a.length - 1]; if (m && m.sug) this.setState({ aiInput:m.sug.zh }); };
    aiSimpler = () => {
      const a = this.state.aim.slice(), i = a.length - 1;
      if (i >= 0 && a[i].who === 'ai') { a[i] = Object.assign({}, a[i], { slow:true }); this.setState({ aim:a }); }
      this.setState({ aiInput:'请再说一遍，慢一点。' }); this.aiSend();
    };
    aiSaveKey = () => {
      const k = (this.state.aiKeyInput || '').trim();
      if (!k) { this.setState({ aiNote:'Paste your API key first.' }); return; }
      AICFG.key = k; AICFG.model = this.state.aiModel; saveAiCfg(); prefSet('claudeModel', AICFG.model); this.secretsChanged();
      this.setState({ aiOn:aiReadyNow(), aiKeyInput:'', aiNote:'Saved on this device.' });
    };
    aiRemoveKey = () => { delete AICFG.key; delete AICFG.model; saveAiCfg(); this.secretsChanged(); this.setState({ aiOn:aiReadyNow(), aiNote:'The key was removed from this device.', aim:[] }); };
    aiSetModel = (m) => { AICFG.model = m; if (AICFG.key) saveAiCfg(); prefSet('claudeModel', m); this.setState({ aiModel:m }); };
    // which service writes Mingming's lines
    viewProvider = (p) => { this.setState({ aiTab:p, aiNote:'', aliNote:'' }); };   // which settings form is shown; nothing else changes
    setProvider = (p) => {
      const has = p === 'alibaba' ? aliUsable() : !!AICFG.key;
      if (!has) return;
      AICFG.provider = p; saveAiCfg(); prefSet('provider', p);
      this.setState({ aiTab:p, aiProvider:aiProviderNow(), aiOn:aiReadyNow(), aim:[], aiNote:'', aliNote:'', aiErr:'' });
    };
    aliSaveKey = () => {
      const k = (this.state.aliKeyInput || '').trim();
      const ws = (this.state.aliWsInput || '').trim();
      const model = (this.state.aliModelInput || '').trim() || 'qwen-flash';
      if (!/^[A-Za-z0-9_-]*$/.test(ws)) { this.setState({ aliNote:'The workspace ID should be letters, numbers, dashes and underscores only. Leave it empty if you are not sure.' }); return; }
      if (!k && !aliCfg().key) { this.setState({ aliNote:'Paste your Alibaba API key first.' }); return; }
      AICFG.ali = { key:k || aliCfg().key, ws, model };
      if (!AICFG.key || AICFG.provider === 'alibaba') { AICFG.provider = 'alibaba'; prefSet('provider', 'alibaba'); }
      saveAiCfg(); prefSet('aliModel', model); this.secretsChanged();
      this.setState({ aliOn:true, aliKeyInput:'', aliModelInput:model, aiTab:'alibaba', aiProvider:aiProviderNow(), aiOn:aiReadyNow(), aliNote:'Saved on this device. Press "Test connection" to check it.' });
    };
    aliRemoveKey = () => {
      delete AICFG.ali; if (AICFG.provider === 'alibaba') { AICFG.provider = 'anthropic'; prefSet('provider', 'anthropic'); } if (AICFG.asr === 'alibaba') { AICFG.asr = 'browser'; prefSet('asr', 'browser'); } saveAiCfg(); this.secretsChanged();
      this.setState({ aliOn:false, aliWsInput:'', aliModelInput:'qwen-flash', aiProvider:aiProviderNow(), aiOn:aiReadyNow(), asrMode:'browser', aliNote:'The Alibaba key was removed from this device.', aim:[] });
    };
    aliPreset = (m) => { this.setState({ aliModelInput:m }); };
    // "Test connection" for the Claude key: a free key check, then one tiny message (so a missing credit or a wrong model name shows up now, not in the middle of a chat)
    aiTestKey = async () => {
      if (!AICFG.key) { this.setState({ aiNote:'Save the key first.' }); return; }
      if (this.state.aiTesting) return;
      this.setState({ aiTesting:true, aiNote:'Testing…' });
      const H = { 'x-api-key':AICFG.key, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true', 'content-type':'application/json' };
      const model = AICFG.model || 'claude-haiku-5-5';
      const lines = []; let keyOk = false;
      try {
        const r = await fetch('https://api.anthropic.com/v1/models?limit=1', { headers:H });
        if (r.ok) { keyOk = true; lines.push('The key is accepted by Anthropic.'); }
        else if (r.status === 401) lines.push('Anthropic rejected the key. Check that all of it was copied, with no spaces.');
        else lines.push('Anthropic answered with an error (' + r.status + ') when checking the key.');
      } catch (e) { lines.push('Could not reach Anthropic from this browser. Check the connection, and that no blocker is stopping api.anthropic.com.'); }
      if (keyOk) {
        try {
          const r = await fetch('https://api.anthropic.com/v1/messages', { method:'POST', headers:H, body:JSON.stringify({ model, max_tokens:8, messages:[{ role:'user', content:'Reply with the single word OK.' }] }) });
          if (r.ok) lines.push('Chat model (' + model + '): working.');
          else if (r.status === 404) lines.push('Chat model (' + model + '): Anthropic does not know that model name. Pick another model above.');
          else if (r.status === 429) lines.push('Chat model: Anthropic says too many requests right now. Try again in a minute.');
          else if (r.status === 400 || r.status === 402 || r.status === 403) lines.push('Chat model: refused, which usually means the API account has no credit yet (add some at console.anthropic.com).');
          else lines.push('Chat model: Anthropic had a problem (' + r.status + ').');
        } catch (e) { lines.push('Chat model: could not reach Anthropic.'); }
      }
      this.setState({ aiTesting:false, aiNote:lines.join(' ') });
    };
    aliTest = async () => {
      if (!aliCfg().key) { this.setState({ aliNote:'Save the key first.' }); return; }
      this.setState({ aliTesting:true, aliNote:'Testing…' });
      const lines = [];
      try { await aliPost({ model:aliCfg().model || 'qwen-flash', max_tokens:8, messages:[{ role:'user', content:'Reply with the single word OK.' }] }); lines.push('Chat model (' + (aliCfg().model || 'qwen-flash') + '): working.'); }
      catch (e) { lines.push('Chat model: ' + e.message); }
      try { await aliTranscribe(wavBase64(new Float32Array(8000), 16000)); lines.push('Voice recogniser: working.'); }
      catch (e) { lines.push('Voice recogniser: ' + (e.status ? 'Alibaba answered, but said: ' + e.message : e.message)); }
      try { await aliTTS('你好', ttsVoiceNow()); lines.push('Voice (' + ALI_TTS_MODEL + '): working.'); }
      catch (e) { lines.push('Voice (' + ALI_TTS_MODEL + '): ' + e.message); }
      this.setState({ aliTesting:false, aliNote:lines.join(' ') });
    };
    setAsr = (m) => {
      if (m === 'alibaba' && !aliUsable()) { this.setState({ aliNote:'Save an Alibaba key first, then you can use it to hear you.' }); return; }
      AICFG.asr = m; saveAiCfg(); prefSet('asr', m); this.setState({ asrMode:asrModeNow() });
    };
    // recording for Alibaba's recogniser: stops by itself after a pause once you have spoken (or when you tap again)
    recStop = null;
    aiRecord = async (auto, to) => {
      const wr = to === 'wr';   // Write it's Say it button: the words go into the answer box, errors under it
      const LK = wr ? 'wrListen' : 'aiListen', EK = wr ? 'qerr' : 'aiErr';
      if (this.state[LK]) { if (this.recStop) this.recStop(true); return; }
      if (this.state.asrBusy || this.state.aiBusy) return;
      let stream;
      try { this.micPrep(); stream = await getMic(true); }
      catch (e) { this.setState({ [EK]:'The microphone is blocked. Allow microphone access for this site in the browser, or type instead.' }); return; }
      let actx = null, node = null;
      const release = () => { try { stream.getTracks().forEach(t => t.stop()); } catch (e) {} try { if (node) node.disconnect(); } catch (e) {} try { if (actx) actx.close(); } catch (e) {} };
      try {
        // the sound is taken straight from the microphone as raw samples (no MediaRecorder, so no compressed clip has to be decoded afterwards: that step fails on some browsers)
        const AC = window.AudioContext || window.webkitAudioContext;
        actx = new AC(); if (actx.resume) { try { await actx.resume(); } catch (e) {} }
        const rate = actx.sampleRate;
        const srcNode = actx.createMediaStreamSource(stream);
        const an = actx.createAnalyser(); an.fftSize = 1024; srcNode.connect(an);
        const buf = new Float32Array(an.fftSize);
        const parts = []; let total = 0;
        node = actx.createScriptProcessor(4096, 1, 1);
        node.onaudioprocess = (e) => { const d = e.inputBuffer.getChannelData(0); parts.push(new Float32Array(d)); total += d.length; };
        const mute = actx.createGain(); mute.gain.value = 0;   // keeps the processor running without playing the microphone back
        srcNode.connect(node); node.connect(mute); mute.connect(actx.destination);
        let heard = false, manual = false, stopped = false, live = false, lastVoice = Date.now(); const t0 = Date.now();
        const finish = async () => {
          const pcm = new Float32Array(total); let o = 0; parts.forEach(p => { pcm.set(p, o); o += p.length; });
          release(); this.recStop = null;
          if (!heard && !manual) { this.setState({ [LK]:false, [EK]:auto ? '' : 'I did not hear anything. Check your microphone, then try again.' }); return; }
          if (total < rate * 0.2) { this.setState({ [LK]:false, [EK]:'That was too short. Tap Speak and say a whole sentence.' }); return; }
          this.setState({ [LK]:false, asrBusy:true });
          try {
            const tA = Date.now();
            const text = await aliTranscribe(wavBase64(to16k(asrTrim(pcm, rate), rate), 16000));
            if (!wr) this.aiTasr = Math.round((Date.now() - tA) / 100) / 10;   // for the "Last turn" timing line in the chat
            const miss = text ? '' : 'I could not make out any words. Try again a little closer to the microphone.';
            if (wr) { if (!this.state.qchecked) this.setState({ qtyped:((this.state.qtyped || '').trim() ? this.state.qtyped.trim() + ' ' : '') + text, asrBusy:false, qerr:miss }); else this.setState({ asrBusy:false }); }
            else { this.setState({ aiInput:text, asrBusy:false, aiAlts:[], aiErr:miss }); this.aiAutoSend(); }
          } catch (e) { this.setState({ asrBusy:false, [EK]:(e && e.message) || 'The recording could not be read.' }); }
        };
        const stop = (byHand) => {
          if (stopped) return; stopped = true; clearInterval(timer);
          if (byHand === 'drop') { release(); this.recStop = null; this.setState({ [LK]:false }); return; }   // Start over: nothing is sent
          manual = !!byHand; finish();
        };
        const timer = setInterval(() => {
          an.getFloatTimeDomainData(buf); let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const now = Date.now();
          if (Math.sqrt(sum / buf.length) > 0.02) { heard = true; lastVoice = now; }
          if (sum > 0) live = true; else if (!live && now - t0 > 1500) { stop('drop'); this.setState({ [EK]:DEAD_MIC }); return; }   // only digital zeros: a dead microphone
          const pm = micPause();
          if ((pm && heard && now - lastVoice > pm) || now - t0 > 30000 || (!heard && now - t0 > (auto ? 12000 : 8000) && pm)) stop(false);
        }, 100);
        this.recStop = stop;
        this.setState({ [LK]:true, [EK]:'', aiAlts:[] });
      } catch (e) { release(); this.setState({ [LK]:false, [EK]:'The microphone could not start. Type instead.' }); }
    };

    // Start over (21 Dec): throw the recording in progress away and record again at once (inside the tap, which phones need for the microphone)
    aiRedo = () => {
      if (!this.state.aiListen) return;
      if (this.state.asrMode === 'alibaba') { if (this.recStop) this.recStop('drop'); }
      else { if (this.recogDrop) this.recogDrop(); this.recogDrop = null; this.setState({ aiListen:false, aiInput:'', aiAlts:[] }); }
      this.aiMic();
    };
    wrRedo = () => {
      if (!this.state.wrListen || this.state.qchecked) return;
      if (this.state.asrMode === 'alibaba') { if (this.recStop) this.recStop('drop'); }
      else if (this.wrDrop) { const f = this.wrDrop; this.wrDrop = null; f(); }
      this.wrMic();
    };
    goVoice = () => this.go('voice');
    // Settings opens one row at a time; a row that opens is scrolled to the top if the rows above it moved
    setSec = (id) => {
      this.setState({ stOpen:id || '' });
      if (id) requestAnimationFrame(() => { try { const el = document.querySelector('.st-item.open'); if (el && el.getBoundingClientRect().top < 60 && el.scrollIntoView) el.scrollIntoView({ block:'start' }); } catch (e) {} });
    };
    goSet = (id) => { this.go('voice'); this.setSec(id); setTimeout(() => { try { const el = document.querySelector('.st-item.open'); if (el && el.scrollIntoView) el.scrollIntoView({ block:'start' }); } catch (e) {} }, 60); };

    // ----- sync across devices (a private GitHub gist; see sync.js) -----
    syncTimer = null;
    syncLater = () => {
      if (!SYNCCFG.token || this.noSync) return;
      clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => this.syncNow(false), 30000);
    };
    syncNow = async (manual) => {
      const S0 = this.state;
      if (!SYNCCFG.token || S0.syncBusy || !window.ShanluSync) return;
      this.noSync = true;
      this.setState({ syncBusy:true, syncMsg:manual ? 'Syncing…' : S0.syncMsg });
      this.noSync = false;
      try {
        this.persistNow();
        let r, patch;
        if (ALL) {
          // every shown level syncs its own file; only the words, grammar, speaking and listening progress comes back into this view
          let gist = SYNCCFG.gist || null, created = false, personBack = null;
          for (const n of LVLS) {
            const st = readStore(n) || {};
            const rr = await window.ShanluSync.round({ token:SYNCCFG.token, gistId:gist, state:st, file:window.ShanluSync.fileFor(n), person:personBack ? null : PERSON });
            gist = rr.gistId; created = created || rr.created; if (rr.person) personBack = rr.person;
            lsSet(storeKey(n), JSON.stringify(window.ShanluSync.applyMerged(st, rr.merged)));
          }
          r = { gistId:gist, created, person:personBack };
          const tmp = Object.assign({}, this.state, readSplit());
          fillWs(tmp.ws);
          carryOverErhua(tmp);
          patch = {}; SPLIT.forEach(k => { patch[k] = tmp[k]; });
        } else {
          r = await window.ShanluSync.round({ token:SYNCCFG.token, gistId:SYNCCFG.gist || null, state:this.state, file:window.ShanluSync.fileFor(LV), person:PERSON });
          const bumped = (r.merged.epoch || 0) > (this.state.epoch || 0);
          let next = rollDay(Object.assign({}, this.state, r.merged, bumped ? { mem0:null } : {}));
          carryOverErhua(next);
          patch = window.ShanluSync.pick(next);
          patch.rq = this.cleanQueue(patch.rq, patch.ws, patch.lrn);
          patch.ws = fillWs(patch.ws);
          if (bumped) patch.mem0 = next.mem0;
        }
        SYNCCFG.gist = r.gistId; SYNCCFG.at = Date.now(); saveSyncCfg();
        // the person's own settings (listening level, what Mingming remembers, chat preferences) come back through the gist too
        if (r.person && window.ShanluSync.samePerson && !window.ShanluSync.samePerson(r.person, PERSON)) { PERSON = r.person; savePerson(false); this.personApply(); }
        this.noSync = true; this.noMin = true;
        this.setState(Object.assign(patch, { syncBusy:false, syncAt:SYNCCFG.at, syncBad:false, syncMsg:r.created ? 'Connected. Your progress is now saved in a private GitHub gist.' : 'Synced.' }));
        this.noSync = false;
        this.persistNow();
      } catch (e) {
        this.noSync = true;
        this.setState({ syncBusy:false, syncBad:true, syncMsg:(e && e.message) || 'Sync failed.' });
        this.noSync = false;
      }
    };
    syncConnect = () => {
      const t = (this.state.syncInput || '').trim();
      if (!t) { this.setState({ syncBad:true, syncMsg:'Paste the token first.' }); return; }
      SYNCCFG = { token:t, gist:'', at:0 }; saveSyncCfg();
      this.setState({ syncOn:true, syncInput:'', syncMsg:'', syncBad:false });
      this.syncNow(true);
    };
    // "Test connection" for the GitHub token: one read-only request, so a wrong, expired or under-permissioned token shows up now
    syncTest = async () => {
      if (!SYNCCFG.token || this.state.syncTesting || !window.ShanluSync) return;
      this.noSync = true; this.setState({ syncTesting:true, syncBad:false, syncMsg:'Testing…' }); this.noSync = false;
      let bad = false, msg = '';
      try {
        const api = window.ShanluSync.gistApi(SYNCCFG.token);
        const info = await api.check();
        const gid = SYNCCFG.gist || await api.find();
        msg = 'GitHub accepts the token.';
        if (typeof info.scopes === 'string' && !/(^|[\s,])gist(,|$)/.test(info.scopes)) { bad = true; msg = 'GitHub accepts the token, but it does not have the gist permission, so it cannot save your progress. Make a new token with the gist box ticked.'; }
        else {
          if (info.expires) { const d = new Date(info.expires.replace(' UTC', 'Z').replace(' ', 'T')); if (!isNaN(d)) msg += ' It expires ' + d.toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' }) + '.'; }
          msg += gid ? ' Your private progress gist is there.' : ' No progress gist yet; it is created at the first sync.';
        }
      } catch (e) { bad = true; msg = (e && e.message) || 'The test failed.'; }
      this.noSync = true; this.setState({ syncTesting:false, syncBad:bad, syncMsg:msg }); this.noSync = false;
    };
    syncDisconnect = () => { SYNCCFG = {}; saveSyncCfg(); clearTimeout(this.syncTimer); this.setState({ syncOn:false, syncAt:0, syncMsg:'This device is disconnected. Your progress here is kept.', syncBad:false }); };
    toggleErhua = () => {
      this.persistNow();
      try { localStorage.setItem(ERHUA_KEY, ERHUA_ON ? 'off' : 'on'); } catch (e) {}
      prefSet('erhua', ERHUA_ON ? 'off' : 'on');
      try { location.reload(); } catch (e) {}
    };
    setVoice = (id) => { this.setState({ voiceId:id }); };
    refreshVoices = () => { this.setState({ vtick:this.state.vtick + 1 }); };
    toggleAllVoices = () => { this.setState({ vall:!this.state.vall }); };

    // ----- review -----
    flip = () => { this.setState({ rflip:!this.state.rflip }); };
    toggleRpy = () => { this.setState({ rpy:!this.state.rpy }); };   // a peek at this card only: it is switched off again for the next card
    // every answer is logged: [time, word, skill (s/p/h), grade (a/h/g/e), kind (f flip, c choice, t typed, a audio)]; the newest 800 are kept
    // An answer in the log: [time, word, side, grade, kind, p, s]. p and s (25 Dec) are the side's recall chance and stability just BEFORE the answer
    // (null when the side was not started yet), so a calibration check can compare what the model expected with what happened (tools/calibration.py).
    // Kinds: f flip card (self-rated), c multiple choice, t typed, v said aloud, a listening choice, and since 25 Dec d dictation (per word), l a listening
    // clip understood (every word of it), w a Word web game. d0: the side's state before the answer (default: the word in this.state.ws);
    // base: the log to add to (default this.state.rlog), for several answers in one go.
    logAnswer = (zh, dim, r, kind, d0, base) => {
      const d = d0 !== undefined ? d0 : (this.state.ws[zh] || {})[dim]; const on = !!(d && d.s > 0);
      const e = [Date.now(), zh, dim === 'prod' ? 'p' : dim === 'hear' ? 'h' : 's', { again:'a', hard:'h', good:'g', easy:'e' }[r], kind, on ? Math.round(retr(d) * 1000) / 1000 : null, on ? Math.round(d.s * 1000) / 1000 : null];
      return (base || this.state.rlog || []).concat([e]).slice(-800);
    };
    recapClose = () => { const wr = weekRecap(); prefSet('recapSeen', wr.mon); this.setState({ recapOpen:false }); };
    recapToggle = () => { const wr = weekRecap(); if (!wr.has) return; const shown = this.state.recapOpen || prefGet('recapSeen', '') !== wr.mon; if (shown) this.recapClose(); else this.setState({ recapOpen:true }); };
    lapsed = {}; glapsed = {}; rvKey = null;   // glapsed: grammar points missed this page load (each counted once in pref glapse)
    // the card on top of the queue: which kind of card it is. Stable for a given card (a hash), so a re-render does not change it.
    rKind = (it) => {
      if (isSsay(it)) return 'ssay';
      if (isAnc(it)) { const p = ancPt(it); const e = (prefGet('gan', {}) || {})[String(it).slice(1)] || {}; return 'gorder'; }   // 4 Dec: always order the tiles; the listen-and-say card (gsay) asked nothing of you, so Alvin had it removed
      const S = this.state; const m = itemOf(it);
      if (m.t === 'l') { const e = S.lrn[m.zh] || { st:-1 }; return e.st < 0 ? 'intro' : e.st === 0 ? 'choice' : 'type'; }
      if (m.t === 'p') return 'type';
      if (m.t === 'h') return 'audio';
      const share = typeof window.SHANLU_AUTO_SHARE === 'number' ? window.SHANLU_AUTO_SHARE : 35;   // (the browser tests set it to 0)
      return (strHash(m.zh) + Math.floor(Date.now() / 864e5) + S.rstep * 7) % 100 < share ? 'choice' : 'flip';   // about a third of recognition cards are checked for you
    };
    // GR1 anchor cards: rebuild the sentence from its coloured tiles, or hear it and say it back (then check yourself)
    ancQuestion = (it, kind) => {
      const p = ancPt(it), a = p.anc;
      const base = { rv:true, rit:it, anc:p.id, kicker:'Grammar · ' + p.title, reveal:a.zh, py:a.py, explain:a.en, reportUrl:report('Grammar anchor for ' + p.id + ' (' + p.title + ')', a.zh + ' ' + a.en) };
      if (kind === 'gorder') {
        const ord = shuffle(a.tiles.map((t, i) => i)); if (a.tiles.length > 1 && ord.every((v, i) => v === i)) ord.push(ord.shift());
        const toks = a.tiles.map(t => t[0]);
        // a time word may also start the sentence (明天你能来吗 = 你明天能来吗): the first two pieces swapped count as right too
        const timey = (t) => t[1] === 'when' || /^(今天|明天|昨天|现在|晚上|早上|上午|下午|中午|以后|以前|后来|刚才|每天|周末|去年|明年|今年|最近|那时候)/.test(t[0]);
        const swapOk = toks.length > 2 && (timey(a.tiles[0]) || timey(a.tiles[1])) && a.tiles[0][1] !== 'k' && a.tiles[1][1] !== 'k' ? [toks[1], toks[0]].concat(toks.slice(2)).join('|') : '';
        return Object.assign(base, { type:'order', prompt:'Put it in order: ' + a.en, tiles:ord.map(i => a.tiles[i][0]), tileCls:ord.map(i => a.tiles[i][1] ? 'tk-' + a.tiles[i][1] : ''), toks, swapOk });
      }
      return Object.assign(base, { type:'gsay', prompt:'Listen, then say it out loud', audio:a.zh });
    };
    ancGrade = (it, r) => {
      const S = this.state; const pid = String(it).slice(1); const now = Date.now();
      const gan = Object.assign({}, prefGet('gan', {}) || {}); const e = Object.assign({ i:0, n:0, l:0 }, gan[pid] || {});
      let again = false;
      if (r === 'again') { e.l++; e.i = 0; e.d = now + 10 * 60000; again = !this.lapsed[it]; this.lapsed[it] = true; }   // once more later in this session
      else { e.i = e.n === 0 || !e.i ? (r === 'easy' ? 3 : 1) : Math.max(1, Math.round(e.i * (r === 'hard' ? 1.3 : r === 'easy' ? 3 : 2.2))); e.d = now + e.i * 864e5; }
      e.n++; e.t = now; gan[pid] = e; prefSet('gan', gan);
      this.gptRecord(pid, 'r', r !== 'again', r);   // the grammar point's own memory (Grammar review) and its tricky count move too
      return { rlog:[], ws:S.ws, lrn:S.lrn, gain:{ again:0, hard:2, good:4, easy:5 }[r], again, at:0, done:true, from:0, to:0 };
    };
    // S4 Say the sentence (see ssayQueue)
    ssayQuestion = (it) => {
      const zh = ssayWord(it); const ex = ssayEx(zh) || { zh:'', py:'', en:'' };
      return { rv:true, rit:it, type:'ssay', kicker:'Say the sentence · ' + zh + ' ' + (BANK[zh] ? BANK[zh].py : ''), prompt:'Say this in Chinese', big:ex.en, bigCls:'en', reveal:ex.zh, py:ex.py, revealPy:ex.py, explain:ex.en, audio:ex.zh, ssay:{ zh:ex.zh, py:ex.py, en:ex.en },
        reportUrl:report('Say the sentence card for ' + zh, ex.zh + ' (' + ex.py + ') ' + ex.en) };
    };
    ssayGrade = (it, r) => {
      const S = this.state; const zh = ssayWord(it); const now = Date.now();
      const mem = Object.assign({}, prefGet('ssay', {}) || {}); const e = Object.assign({ i:0, n:0, l:0 }, mem[zh] || {});
      if (r === 'again') { e.l++; e.i = 0; e.d = now + 864e5; }   // tomorrow (a sentence said again at once would only be repeated from memory)
      else { e.i = e.n === 0 || !e.i ? (r === 'hard' ? 2 : 4) : Math.max(1, Math.round(e.i * (r === 'hard' ? 1.3 : 2.2))); e.d = now + e.i * 864e5; }
      e.n++; e.t = now; mem[zh] = e; prefSet('ssay', mem);
      return { rlog:[], ws:S.ws, lrn:S.lrn, gain:{ again:0, hard:3, good:5, easy:5 }[r], again:false, at:0, done:true, from:0, to:0 };
    };
    ssaySkip = () => { if (this.spkStopRec) this.spkStopRec(true); this.rLast = null; this.setState({ spk:null }); this.rAdvance({ ws:this.state.ws, lrn:this.state.lrn, rlog:[], gain:0, done:false, again:false, at:0, from:0, to:0, rate:null }); };   // not now: no grade, it can come again
    ancSelf = (ok) => { const S = this.state; if (!S.rq.length || !isAnc(S.rq[0])) return; const g = this.ancGrade(S.rq[0], ok ? 'good' : 'again'); g.rate = ok ? 'good' : 'again'; this.rLast = null; this.rAdvance(g); };
    rQuestion = (it, kind) => {
      if (isSsay(it)) return this.ssayQuestion(it);
      if (isAnc(it)) return this.ancQuestion(it, kind);
      const m = itemOf(it); const ex = pickEx(m.zh);
      let q;
      if (kind === 'audio') {
        // a word you already hear well (hearing stability of 3 days or more) gets a whole sentence about half the time
        const S = this.state; const hs = S.ws[m.zh] && S.ws[m.zh].hear ? S.ws[m.zh].hear.s || 0 : 0; const seed = strHash(m.zh) + Math.floor(Date.now() / 864e5) + S.rstep;
        const se = hs >= 3 && (window.SHANLU_SENT_SHARE != null ? (seed % 100) < window.SHANLU_SENT_SHARE : seed % 2 === 0) ? hearSentenceEx(m.zh, seed) : null;
        q = se ? qHearSentence(m.zh, se) : qHearMeaning(m.zh);
      } else q = kind === 'choice' ? qMeaning(m.zh) : m.t === 'l' ? qTypePinyin(m.zh, ex) : qSayIt(m.zh, ex);
      return Object.assign(q, { rv:true, rit:it, reportUrl:report('Review card for ' + m.zh, m.zh + ' ' + BANK[m.zh].py + ' ' + BANK[m.zh].en) });
    };
    // one answer: changes the word's memory (or its learning step) and the log; returns what the queue should do next
    rGrade = (it, r, kind) => {
      if (isSsay(it)) return this.ssayGrade(it, r);
      if (isAnc(it)) return this.ancGrade(it, r);
      const S = this.state; const m = itemOf(it); const zh = m.zh;
      const patch = { rlog:[] }; let again = false, at = 0, done = true, gain = { again:0, hard:2, good:4, easy:5 }[r];
      let ws = S.ws; const from = wMastery(S.ws[zh]);
      if (staleNew(it, S.ws, S.lrn)) return { rlog:[], ws:S.ws, from, to:from, gain:0, again:false, at:0, done:true };   // already learned: nothing to grade, nothing to reset
      if (m.t === 'l') {
        const e = S.lrn[zh] || { st:-1, m:0 }; const lrn = Object.assign({}, S.lrn);
        if (e.st < 0) { lrn[zh] = { st:0, m:e.m || 0, at:Date.now() }; at = 3; done = false; gain = 0; }   // met it: the first recall comes a few cards later
        else if (r === 'good' || r === 'easy') {
          if (e.st + 1 >= LEARN_STEPS) {   // recalled twice: it graduates with a real interval and now counts in "words in memory"
            const cur = S.ws[zh]; const miss = (e.m || 0) > 0; const slept = !miss && !!e.nb;   // recalled after a night away (next-day first review): it has already lasted a day
            ws = Object.assign({}, S.ws); ws[zh] = { see:{ s:miss ? 1 : slept ? 2.5 : 1.5, t:Date.now(), d:5 }, hear:cur.hear, prod:{ s:miss ? 0.6 : slept ? 1.5 : 1, t:Date.now(), d:5 } };
            delete lrn[zh]; gain = 5;
          } else { lrn[zh] = { st:e.st + 1, m:e.m || 0, at:Date.now() }; again = true; gain = 3; done = false; }
        } else { lrn[zh] = { st:0, m:(e.m || 0) + 1, at:Date.now() }; at = 2; done = false; gain = 0; }
        patch.lrn = lrn;
        if (e.st >= 0) patch.rlog = this.logAnswer(zh, m.t === 'l' && e.st >= 1 ? 'prod' : 'see', r, kind);
      } else {
        const dim = m.t === 'p' ? 'prod' : m.t === 'h' ? 'hear' : 'see';
        const key = zh + '#' + dim;
        const cur = S.ws[zh]; const next = { see:cur.see, hear:cur.hear, prod:cur.prod };
        next[dim] = bump(cur[dim], r, { relearn:!!this.lapsed[key] && r !== 'again', side:dim });
        if (r === 'again' && !this.lapsed[zh + '#any']) {   // D7: a lapse of a word already in memory, counted once per session per word
          this.lapsed[zh + '#any'] = true;
          const lp = Object.assign({}, prefGet('lapse', {}) || {}); lp[zh] = (+lp[zh] || 0) + 1; prefSet('lapse', lp);
        }
        if (r === 'again') this.lapsed[key] = true;
        ws = Object.assign({}, S.ws); ws[zh] = next;
        if (r === 'again') again = true;
        patch.rlog = this.logAnswer(zh, dim, r, kind);
      }
      patch.ws = ws; patch.from = from; patch.to = wMastery(ws[zh]); patch.gain = gain; patch.again = again; patch.at = at; patch.done = done;
      return patch;
    };
    // the chip over the next card about the card just answered (10 Dec: it used to keep an old word's chip while new words were being learned,
    // and it was saved, so it came back after a reload): a word in memory shows its mastery change, a new word its learning step
    rLastOf = (zh, g) => {
      const lr = (g.lrn || this.state.lrn || {})[zh];
      if (lr) return { zh, step:Math.max(0, lr.st || 0), of:LEARN_STEPS };
      return { zh, from:g.from, to:g.to };
    };
    // after an answer: take the card off the queue (or put it back), count it, and finish the session when the queue is empty
    rAdvance = (g) => {
      const S = this.state;
      if (!S.rq.length) return;
      const it = S.rq[0];
      const anc = isXtra(it);   // an anchor or Say the sentence card: no word's mastery to show
      g = g || this.rLast || { ws:S.ws, lrn:S.lrn, rlog:[], gain:0, done:true, again:false, at:0, from:anc ? 0 : wMastery(S.ws[itemOf(it).zh]), to:anc ? 0 : wMastery(S.ws[itemOf(it).zh]), rate:null };   // (no grade kept: just move on, never throw)
      const q = S.rq.slice(1).filter(z => isXtra(z) ? xtraOk(z) : (BANK[itemOf(z).zh] && !staleNew(z, g.ws, g.lrn || S.lrn)));
      if (g.again) q.push(it); else if (g.at) q.splice(Math.min(g.at, q.length), 0, it);
      const counts = Object.assign({}, S.rcounts); const cr = g.rate || g.lrate; if (cr) counts[cr] = (counts[cr] || 0) + 1;
      const finished = q.length === 0;
      this.rvKey = null; this.rLast = null;
      if (g.rate) { try { const t = ymd(new Date()); let d = null; try { d = JSON.parse(localStorage.getItem('shanlu-achday')); } catch (e) {} if (!d || d.d !== t) d = { d:t, n:0 }; d.n++; if (d.n >= 100) this.achEv.rev100 = 1; localStorage.setItem('shanlu-achday', JSON.stringify(d)); } catch (e) {} }
      if (finished) { const c = (counts.again || 0) + (counts.hard || 0) + (counts.good || 0) + (counts.easy || 0); if (c >= 10 && !counts.again && !counts.hard) this.achEv.perfect = 1; }
      this.setState({
        rq:q, rflip:false, rpy:false, rdone:S.rdone + (g.done && !g.again ? 1 : 0), rstep:S.rstep + 1, rrun:g.rate ? ((g.rate === 'again' || g.rate === 'hard') ? 0 : (S.rrun || 0) + 1) : (S.rrun || 0), rmiss:!anc && (cr === 'again' || cr === 'hard') && (S.rmiss || []).indexOf(itemOf(it).zh) < 0 ? (S.rmiss || []).concat(itemOf(it).zh).slice(0, 8) : (S.rmiss || []), rxp:S.rxp + g.gain, rcomplete:finished, rcounts:counts,
        xp:S.xp + g.gain, dayXp:S.dayXp + g.gain, dayMin:S.dayMin + (finished ? Math.max(1, Math.round(S.rtotal * 0.5)) : 0),
        ws:g.ws, lrn:g.lrn || S.lrn, rlog:g.rlog.length ? g.rlog : S.rlog, woff:0, rlast:anc ? null : this.rLastOf(itemOf(it).zh, g),
        qchecked:false, qchoice:null, qtyped:'', qpicked:[], qcorrect:false, qfeed:''
      });
      if (finished && onbRead().s === 'go') this.onbSet({ s:'done', d:ymd(new Date()) });   // the Start here session is over
    };
    // a self-graded flip card (or the introduction of a new word)
    rate = (r) => {
      const S = this.state;
      if (!S.rq.length) return;
      const it = S.rq[0];
      const g = this.rGrade(it, r, 'f'); g.rate = itemOf(it).t === 'l' ? null : r; if (itemOf(it).t === 'l') g.lrate = r;
      this.rAdvance(g);
    };
    rIntroDone = () => { const S = this.state; if (!S.rq.length) return; const g = this.rGrade(S.rq[0], 'good', 'f'); g.rate = null; this.rAdvance(g); };
    // an auto-checked card (choice, audio or typed): graded the moment it is checked; Continue moves on
    rAnswer = (q, ok, grade, feed) => {
      const S = this.state; if (!S.rq.length) return;
      const r = ok ? 'good' : (grade === 'hard' ? 'hard' : 'again');
      const kind = q.type === 'listen' ? 'a' : q.type === 'mc' ? 'c' : 't';
      const g = this.rGrade(S.rq[0], r, kind); g.rate = itemOf(S.rq[0]).t === 'l' ? null : r; if (itemOf(S.rq[0]).t === 'l') g.lrate = r;   // a new word's answers count in the session score too (lrate), but not as a mastery change
      this.rLast = g;
      this.setState({ qchecked:true, qcorrect:ok, qfeed:feed });
      if (!ok && q.type !== 'ssay') this.nbLog();
    };
    // stop part-way: what is answered is already saved card by card; the rest simply stays due. With some cards done you get the normal summary.
    endSession = () => {
      const S = this.state; if (!S.rq.length || S.rcomplete) return;
      this.rvKey = null; this.rLast = null;
      if (!S.rdone) { this.setState({ rq:[], rtotal:0, rflip:false, rpy:false, qchecked:false, qchoice:null, qtyped:'', qfeed:'' }); return; }
      this.setState({ rq:[], rtotal:S.rdone, rcomplete:true, rflip:false, rpy:false, qchecked:false, qchoice:null, qtyped:'', qfeed:'', dayMin:S.dayMin + Math.max(1, Math.round(S.rdone * 0.5)) });
      if (onbRead().s === 'go') this.onbSet({ s:'done', d:ymd(new Date()) });
    };
    practiceAnyway = () => {
      const q = withFirstHear(buildQueue(this.state.ws, true, this.state.lrn), hearFirsts(this.state.ws, this.state.lrn, this.state.rlog));
      this.lapsed = {}; this.rvKey = null;
      this.setState({ rq:q, rtotal:q.length, qpicked:[], rdone:0, rxp:0, rcomplete:false, rflip:false, rpy:false, rcounts:{ again:0, hard:0, good:0, easy:0 }, rlast:null, rrun:0, rmiss:[], qchecked:false, qchoice:null, qtyped:'', qfeed:'' });
    };

    // ----- quiz engine (tests and grammar practice) -----
    quizQs = [];
    qs = () => this.quizQs;
    curQ = () => this.quizQs[this.state.qi] || this.quizQs[0];
    startQuiz = (mode, lessonIdx) => {
      const list = mode === 'grammar' ? prepGrammar(LESSONS[lessonIdx === undefined ? this.state.glesson : lessonIdx]) : buildTest(this.state);
      if (!list.length) return;
      this.quizQs = list;
      this.rvKey = null; this.setState({ screen:'quiz', qmode:mode, qi:0, qpicked:[], qtyped:'', qchoice:null, qfeed:'', qchecked:false, qcorrect:false, qscore:0, qcombo:0, qbest:0, qxp:0, qgain:0, qres:[], qdone:false, qself:false });
      try { window.scrollTo(0, 0); } catch (e) {}
    };
    norm = (s) => (s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[0-9\s.,!?]/g, '');
    canCheck = () => {
      const S = this.state; const q = this.curQ();
      if (!q) return false;
      if (q.type === 'write' && !aiReadyNow()) return !S.qself;   // check yourself: an empty box just shows the model answer (you said it in your head or out loud)
      if (q.type === 'type' || q.type === 'cloze' || q.type === 'write') return this.norm(S.qtyped).length > 0 || (q.type === 'write' && S.qtyped.trim().length > 0);
      if (q.type === 'order') return S.qpicked.length === q.tiles.length;
      if (q.type === 'gsay' || q.type === 'ssay') return true;
      return S.qchoice !== null;
    };
    check = () => {
      const S = this.state;
      if (S.qchecked || S.qbusy || !this.canCheck()) return;
      const q = this.curQ();
      if (q.type === 'write') { this.checkWrite(q); return; }
      if (q.type === 'gsay') { this.setState({ qchecked:true, qcorrect:true, qfeed:'' }); return; }   // shows the sentence; you say whether you got it
      if (q.type === 'ssay') { this.spkSay(); return; }   // S4: record, then spkJudge grades it
      let ok = false, grade = 'again', feed = '';
      if (q.type === 'type' || q.type === 'cloze') { const r = checkTyped(q, S.qtyped); ok = !!r.ok; grade = ok ? 'good' : (r.grade || 'again'); feed = r.note || ''; }
      else if (q.type === 'listen' || q.type === 'mc') ok = S.qchoice === q.correct;
      else if (q.type === 'order') {
        const got = S.qpicked.map(id => q.tiles[id]).join('|'); ok = got === q.toks.join('|');
        if (!ok && q.swapOk && got === q.swapOk) { ok = true; feed = 'Also right: the time can come first. The lesson\'s sentence is the one below.'; }
      }
      else if (q.type === 'spot') {
        ok = S.qchoice === q.spot || (q.also || []).indexOf(S.qchoice) >= 0;
        if (ok && S.qchoice !== q.spot) feed = 'Also right: the sentence works without ' + q.tokens[S.qchoice] + ' too. The model answer leaves out ' + q.tokens[q.spot] + '.';   // a second word that can go
      }
      if (q.rv) { this.rAnswer(q, ok, grade, feed); return; }   // a Review card: the answer goes to the word's memory and the review log, not to a test score
      if (q.pt) this.gptRecord(q.pt, 'r', ok, grade, q.gpool);   // a grammar-review card: the point's own memory moves on
      // Review > Test asks quick word questions (about 10 s each), so it pays like Review: 3 a right answer, 4 from the third in a row.
      // (It used to pay the grammar rate, 10 to 18, which made a 10-question test worth 100+ coins in a couple of minutes.) Grammar keeps 10 to 18: its questions are slower.
      const gain = !ok ? 0 : S.qmode === 'test' ? TEST_COIN + (S.qcombo >= 2 ? 1 : 0) : 10 + Math.min(S.qcombo, 4) * 2;
      const combo = ok ? S.qcombo + 1 : 0;
      const res = S.qres.slice(); res[S.qi] = ok;
      const patch = { qfeed:feed, qchecked:true, qcorrect:ok, qscore:S.qscore + (ok ? 1 : 0), qcombo:combo, qbest:Math.max(S.qbest, combo), qxp:S.qxp + gain, qgain:gain, qres:res, xp:S.xp + gain, dayXp:S.dayXp + gain };
      if (q.word && q.dim && S.ws[q.word]) {
        const cur = S.ws[q.word];
        const ws = Object.assign({}, S.ws);
        ws[q.word] = { see:cur.see, hear:cur.hear, prod:cur.prod };
        ws[q.word][q.dim] = bump(cur[q.dim], ok ? 'good' : (grade === 'hard' ? 'hard' : 'again'), { side:q.dim });
        patch.ws = ws;
        patch.rlog = this.logAnswer(q.word, q.dim, ok ? 'good' : (grade === 'hard' ? 'hard' : 'again'), q.type === 'listen' ? 'a' : q.type === 'mc' ? 'c' : 't');
      }
      this.setState(patch);
      if (!ok) this.nbLog();
    };
    next = () => {
      const S = this.state;
      if (this.curQ() && this.curQ().type === 'gsay') { this.ancSelf(true); return; }   // Continue on a heard-and-said card: you got it
      if (this.curQ() && this.curQ().rv) { this.rAdvance(); return; }
      const total = this.quizQs.length;
      if (S.qi + 1 >= total) {
        const patch = { qdone:true };
        const pct = Math.round(S.qscore / total * 100);
        if (S.qmode === 'test') {
          const hist = S.testHistory.concat([{ date:new Date().toLocaleDateString('en-US', { month:'short', day:'numeric' }), score:pct }]).slice(-5);
          patch.testHistory = hist; patch.tdone = true; patch.dayMin = S.dayMin + (S.tdone ? 0 : 3);
        } else if (S.qmode === 'greview') {
          patch.gdone = true; patch.grdone = true; patch.dayMin = S.dayMin + (S.gdone ? 0 : 4);   // the daily Grammar review task is its own flag, so a lesson does not tick it
        } else {
          const L = LESSONS[S.glesson];
          const gres = Object.assign({}, S.gres); gres[L.id] = Math.max(gres[L.id] || 0, pct);
          patch.gres = gres; patch.gdone = true; patch.dayMin = S.dayMin + (S.gdone ? 0 : 4);
        }
        this.setState(patch);
      } else {
        this.wrMicStop(); this.setState({ qi:S.qi + 1, qpicked:[], qtyped:'', qchoice:null, qchecked:false, qcorrect:false, qfeed:'', qerr:'', qbusy:false, qself:false });
      }
    };
    primary = () => { if (this.state.qchecked) this.next(); else this.check(); };
    // keyboard for Review words (the global key listener calls this). Returns true when it used the key.
    //   flip card: Space/Enter show the answer, then 1-4 rate (Space/Enter = Good); before showing: 1-4 rate it straight away (Y = Good, N = Again), P = pinyin; H / S hear the word / sentence
    //   new word: Space/Enter = got it.  Choice and listening cards: 1-4 or A-D answers at once, Enter or Space continues, P or R plays.  Typed cards: the box is already focused, Enter checks, Enter continues
    //   result screens: Enter presses the main button
    kbReview = (e) => {
      const S = this.state; const k = e.key; const lk = String(k).toLowerCase();
      const go = k === ' ' || k === 'Enter';
      if (S.rcomplete || !S.rq.length) { if (go) { const b = document.querySelector('.rev .res-act .btn.pri'); if (b) { b.click(); return true; } } return false; }
      const kind = this.rKind(S.rq[0]);
      if (kind === 'flip') {
        if (!S.rflip) {
          if (go) this.flip(); else if ('1234'.indexOf(k) >= 0 && k.length === 1) this.rate(['again', 'hard', 'good', 'easy'][Number(k) - 1]); else if (lk === 'y') this.rate('good'); else if (lk === 'n') this.rate('again'); else if (lk === 'p') this.toggleRpy(); else return false;
        } else if ('1234'.indexOf(k) >= 0 && k.length === 1) this.rate(['again', 'hard', 'good', 'easy'][Number(k) - 1]);
        else if (go) this.rate('good');
        else if (lk === 'h') this.sayAi(itemOf(S.rq[0]).zh, 'word');
        else if (lk === 's') { const zh = itemOf(S.rq[0]).zh; const l = EXS[zh]; if (l && l.length) this.sayAi(l[(strHash(zh) + Math.floor(Date.now() / 864e5) + S.rstep) % l.length].zh, 'ex'); }
        else return false;
        return true;
      }
      if (kind === 'intro') { if (go) { this.rIntroDone(); return true; } return false; }
      if (S.qchecked) { if (go) { this.next(); return true; } return false; }
      const q = this.curQ();
      if (q && q.options && (kind === 'choice' || kind === 'audio')) {
        const i = '1234'.indexOf(k) >= 0 && k.length === 1 ? Number(k) - 1 : 'abcd'.indexOf(lk) >= 0 && lk.length === 1 ? 'abcd'.indexOf(lk) : -1;
        if (i >= 0 && q.options[i]) { this.setState({ qchoice:q.options[i].id }); this.check(); return true; }   // one key answers: pick and check together
        if (kind === 'audio' && (lk === 'p' || lk === 'r')) { this.sayAi(q.audio || '', 'q'); return true; }
        if (go) { this.check(); return true; }
      } else if (go) { this.check(); return true; }
      return false;
    };
    // a typed card: put the cursor in the answer box so the whole session can be done from the keyboard (only where there is a real keyboard and mouse)
    // sounds follow what just changed on screen: an answer being marked, a card rated, a session finished
    sfxWatch() {
      try {
        const S = this.state; const p = this._sx;
        const rc = S.rcounts || {};
        const cur = { chk:S.qchecked, ok:S.qcorrect, rc:S.rcomplete, qd:S.qdone, step:S.rstep, again:rc.again || 0, pos:(rc.hard || 0) + (rc.good || 0) + (rc.easy || 0) };
        this._sx = cur;
        if (!p) return;
        if (cur.chk && !p.chk) { SFX.play(cur.ok ? 'ok' : 'bad'); return; }
        if (cur.rc && !p.rc) { SFX.play('done'); return; }
        if (cur.qd && !p.qd) { SFX.play('done'); return; }
        if (cur.step > p.step && !p.chk) { if (cur.again > p.again) SFX.play('bad'); else if (cur.pos > p.pos) SFX.play('ok'); }
      } catch (e) {}
    }
    // ---- Journey ----
    // numbers for the achievements
    jyCounts() {
      const o = { n:0, stamps:0, total:JWORLD ? JWORLD.order.length : 0, dish:0, attr:0, cult:0, cities:0, sv:0, svTotal:0, svRegions:0 };
      try {
        const st = jyRead(); if (!st || !JWORLD) return o;
        o.n = st.seen.length; o.stamps = Object.keys(st.done || {}).filter(id => JWORLD.byRegion[id]).length;
        const have = {}; st.seen.forEach(id => { have[id] = 1; const s = JWORLD.byStop[id]; if (!s) return; if (s.k === 'D') o.dish++; else if (s.k === 'A') o.attr++; else if (s.k === 'C') o.cult++; });
        const sl = SOUV.filter(x => JWORLD.byStop[x.stop]); o.svTotal = sl.length; o.sv = sl.filter(x => have[x.stop]).length;   // the souvenirs found by unlocking the stop that hides them
        const byR = {}; sl.forEach(x => { (byR[x.rid] = byR[x.rid] || []).push(x); }); o.svRegions = Object.keys(byR).filter(r => byR[r].length > 1 && byR[r].every(x => have[x.stop])).length;
        Object.keys(JWORLD.byCity).forEach(cid => { const C = JWORLD.byCity[cid]; if (C.stops.length > 1 && C.stops.every(x => have[x.id])) o.cities++; });
      } catch (e) {}
      return o;
    }
    // make sure a saved journey exists and points at a region (the first look, or after the stop lists changed)
    jyEnsure() {
      if (!JWORLD) return null;
      const cur = jyRead();
      const st = JY.ensure(JWORLD, cur, cur ? JY.rngFor(cur) : Math.random);
      if (!cur) st.sd = Math.random().toString(36).slice(2, 10);   // this journey's own seed (see journey.js rngFor)
      if (!cur || st.reg !== cur.reg || !cur.ms || (prefGet('jy', {}) || {}).v !== 2) jySave(st);   // (an older save is packed the first time it is opened)
      return st;
    }
    // spend the XP: unlock the next stop
    // the coin guide: what each activity pays, the stop prices, and (from Journey) how far the next stop is
    coinHelpOpen = () => {
      const S = this.state; const st = JWORLD ? this.jyEnsure() : null; let need = '';
      if (st && st.reg) { const mt = JY.meter(totalXp(S), st); if (mt.ready < 1 && mt.toGo > 0) need = 'You have ' + coinBalance(S, st).toLocaleString('en-US') + ' coins. Your next stop costs ' + mt.nextCost.toLocaleString('en-US') + ', so you need ' + mt.toGo.toLocaleString('en-US') + ' more.'; }
      this.setState({ coinHelp:{ need } });
    };
    coinHelpClose = () => this.setState({ coinHelp:null });
    coinHelpToday = () => { this.setState({ coinHelp:null }); this.go('home'); };
    jyTravel = () => {
      if (!JWORLD) return;
      const S = this.state; const st0 = this.jyEnsure(); if (!st0 || !st0.reg) return;
      if (JY.meter(totalXp(S), st0).ready < 1) return;
      const from = st0.seen.length ? st0.seen[st0.seen.length - 1] : null;
      const cost = JY.meter(totalXp(S), st0).nextCost;   // what this stop costs, shown as the coins that fly in
      const r = JY.step(JWORLD, st0, JY.rngFor(st0), ymd(new Date()));
      if (!r.stop) return;
      // X2: the trip plays in the world first (the road, or the country map for a flight). That needs the picture from just before you set off, taken before the save.
      const flew = r.ev.indexOf('arrive') >= 0, mode = flew ? 'fly' : (r.ev.indexOf('city') >= 0 ? 'leg' : 'walk');
      const playMode = this.jyMotionOk() ? mode : '';
      let go = null;
      if (playMode && window.JYSCENE && !this.state.jyFriend) {
        try {
          const snap = this.jyView0(Object.assign({}, this.state, { screen:'journey', jyTab:'explore', jyReg:flew ? null : this.state.jyReg, jyRv:null, jyOpen:null, jyTrip:'', jyPlay:'', jyDone:null, jyGo:null }));
          const rm = this.jyRoadM0;
          go = { mode:playMode, road:rm ? window.JYSCENE.svg(rm.rid, Object.assign({}, rm.model, { go:playMode }), rm.label) : '', fly:flew ? this.jyFlyArc(snap, r.stop.rid) : null };
          this.jyGoSnap = snap;
        } catch (e) { go = null; this.jyGoSnap = null; }
      }
      jySave(r.st);
      // a souvenir that completes a set: the set's seal, and its coins once
      { const sv = SV_BY_STOP[r.stop.id]; const t = sv ? SV_SET_OF[sv.id] : null;
        if (t) { const have = {}; r.st.seen.forEach(id => { have[id] = 1; });
          if (svSetGot(t, have) === t.ids.length && !prefGet('svset.' + t.id, 0)) { prefSet('svset.' + t.id, Date.now()); this.setState({ xp:this.state.xp + SV_SET_COINS, dayXp:this.state.dayXp + SV_SET_COINS, jySetDone:{ id:t.id, stop:r.stop.id } }); } } }
      { const n = jyNewRead(); jyFinds(r.stop, r.ev).forEach(f => { const l = n[f.tab].filter(k => k !== f.key); l.push(f.key); n[f.tab] = l.slice(-80); }); prefSet('jyNew', n); }
      this.friendsTick();
      SFX.play(flew ? 'fly' : 'ok');
      // a flight shows on the map of the whole country; a ride or a walk shows on the map of the region you are in
      this.setState({ jyGo:go, jyM1:'front', jyM1Nudge:0, jyTrip:mode, jyPlay:playMode, jyPlayStamp:r.ev.indexOf('stamp') >= 0, jyDone:r.ev.indexOf('stamp') >= 0 ? { rid:r.region, next:r.next, all:r.ev.indexOf('all') >= 0 } : null, jyRv:{ id:r.stop.id, ev:r.ev, region:r.region, next:r.next, from, cost, k:(this.jyK = ((this.jyK || 0) + 1) % 2) }, jyOpen:null, jyTab:'explore', jySel:null, jyFilter:'all', jyReg:flew || !JMAP.regions[r.stop.rid] ? null : r.stop.rid });   // (stays on Explore, where Travel is; the Map tab opens on that province)
      try { window.scrollTo(0, 0); } catch (e) {}
      const px = { gold:!!r.stop.sp, sv:!!SV_BY_STOP[r.stop.id], rid:r.stop.rid };
      if (go) this.jyGoRun(playMode, px); else if (playMode) this.jyPlayRun(playMode, px);
      else this.checkMilestones();   // (with the travel moment playing, achievements wait for it to end, so a "First souvenir" toast cannot give the reveal away)
    };
    // The travel moment, in two parts.
    // 1. X2, the trip in the world (jyGo): you walk along the Explore road, a train takes you to a new city, or a plane crosses the country map (on a phone the map
    //    takes the road's place for the flight). Everything else shows the picture from before you set off (jyGoSnap), so nothing gives the stop away. A tap or a key skips it.
    // 2. X3, the postcard (jyPlay): tap the mystery card to turn it over, then press and hold to stamp it (Enter does both from the keyboard). Escape or "See your new stop" skips.
    jyMotionOk = () => !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    jyBed = (rid) => {   // what you hear as you arrive somewhere new
      const BED = { waves:['fujian', 'guangdong', 'guangxi', 'hainan', 'hongkong', 'macau', 'singapore', 'taiwan', 'zhejiang', 'shandong', 'liaoning', 'jiangsu'], wind:['gansu', 'neimenggu', 'ningxia', 'qinghai', 'xinjiang', 'xizang', 'heilongjiang', 'jilin', 'shanxi', 'shaanxi', 'hebei'] };
      return BED.waves.indexOf(rid) >= 0 ? 'waves' : BED.wind.indexOf(rid) >= 0 ? 'wind' : 'birds';
    };
    // the flight's arc on the country map: from where you are (or, the first time, from home off the corner of the map) to the new region's airport
    jyFlyArc = (snap, rid) => {
      const RR = JWORLD.byRegion[rid]; const a = RR && (RR.cities[0].air || RR.cities[0].first); if (!a) return null;
      const xy = JY.projectCountry(a.lat, a.lon), b = [Math.max(6, Math.min(344, xy[0])), Math.max(6, Math.min(284, xy[1]))];
      let f = snap && snap.jyMeShow ? [snap.jyMeX, snap.jyMeY] : null;
      if (!f || Math.hypot(b[0] - f[0], b[1] - f[1]) < 14) f = [342, 284];
      const len = Math.hypot(b[0] - f[0], b[1] - f[1]), mx = (f[0] + b[0]) / 2, my = (f[1] + b[1]) / 2 - Math.min(46, len * 0.32), r1 = (n) => Math.round(n * 10) / 10;
      return { d:'M' + r1(f[0]) + ' ' + r1(f[1]) + ' Q' + r1(mx) + ' ' + r1(my) + ' ' + r1(b[0]) + ' ' + r1(b[1]), len:Math.ceil(len * 1.2), x:r1(b[0]), y:r1(b[1]) };
    };
    jyGoRun = (mode, x) => {
      const t0 = (this.jyGoAt = Date.now()); this.jyGoX = { mode, x:x || {} };
      this.jyGoStop();
      const at = (ms, f) => this.jyGoT.push(setTimeout(() => { if (this.jyGoAt === t0) f(); }, ms));
      const dur = mode === 'fly' ? 2700 : mode === 'leg' ? 2300 : 1900;
      at(150, () => SFX.play(mode === 'fly' ? 'plane' : mode === 'leg' ? 'train' : 'walk'));
      if (mode !== 'walk') at(dur - 800, () => SFX.play(this.jyBed((x || {}).rid)));   // you hear the new place as you arrive in it (a walk stays where you are)
      // the plane follows its arc (SVG animateMotion, started now: the map has been on the page longer than the flight)
      if (mode === 'fly') at(30, () => document.querySelectorAll('.jy-goplane animateMotion').forEach(el => { try { el.beginElement(); } catch (e) {} }));
      at(dur, () => this.jyGoEnd(t0));
      const skip = (e) => { if (e && e.type === 'click') { e.stopPropagation(); e.preventDefault(); } this.jyGoEnd(t0); };
      at(350, () => { document.addEventListener('click', skip, true); document.addEventListener('keydown', skip); this.jyGoUnarm = () => { document.removeEventListener('click', skip, true); document.removeEventListener('keydown', skip); }; });
    };
    jyGoStop = () => { (this.jyGoT || []).forEach(clearTimeout); this.jyGoT = []; if (this.jyGoUnarm) { this.jyGoUnarm(); this.jyGoUnarm = null; } };
    jyGoEnd = (t0) => {
      if (t0 !== this.jyGoAt) return;
      this.jyGoAt = 0; this.jyGoStop(); this.jyGoSnap = null;
      if (!this.state.jyGo) return;
      const g = this.jyGoX || {};
      this.setState({ jyGo:null });
      if (this.state.jyTrip && this.state.jyPlay) this.jyPlayRun(g.mode, g.x);
    };
    jyPlayRun = (mode, x) => {
      const t0 = (this.jyPlayAt = Date.now()); this.jyPlayXX = x || {};
      clearTimeout(this.jyPlayTimer); if (this.jyPlayOff) this.jyPlayOff();
      this.jySfxT = [];
      if (this.state.jyM1 !== 'front' || this.state.jyM1Nudge) this.setState({ jyM1:'front', jyM1Nudge:0 });
      const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); this.jyPlayEnd(t0); } };
      const menu = (e) => { if (e.target && e.target.closest && e.target.closest('.m1-card')) e.preventDefault(); };   // a long press on the card is the stamp, not the phone's menu
      document.addEventListener('keydown', key); document.addEventListener('contextmenu', menu);
      this.jyPlayOff = () => { (this.jySfxT || []).forEach(clearTimeout); this.jySfxT = []; clearTimeout(this.jyHoldT); if (this.jyHoldUp) this.jyHoldUp(); document.removeEventListener('keydown', key); document.removeEventListener('contextmenu', menu); this.jyPlayOff = null; };
      setTimeout(() => { const c = document.querySelector('.jy-trip .m1-card'); if (c && this.jyPlayAt === t0) { try { c.focus({ preventScroll:true }); } catch (e) {} } }, 80);
    };
    jyM1Flip = () => {
      if (!this.state.jyPlay || this.state.jyM1 !== 'front') return;
      SFX.play(this.jyPlayXX && this.jyPlayXX.gold ? 'gold' : 'ok'); this.setState({ jyM1:'back', jyM1Nudge:0 });
    };
    jyM1Stamp = () => {
      const S = this.state; if (!S.jyPlay || S.jyM1 === 'front' || S.jyM1 === 'stamp') return;
      const t0 = this.jyPlayAt, x = this.jyPlayXX || {};
      clearTimeout(this.jyHoldT); if (this.jyHoldUp) this.jyHoldUp();
      SFX.play('stamp'); this.setState({ jyM1:'stamp', jyM1Nudge:0 });
      if (x.sv) this.jySfxT.push(setTimeout(() => { if (this.jyPlayAt === t0) SFX.play('found'); }, 1250));
      clearTimeout(this.jyPlayTimer); this.jyPlayTimer = setTimeout(() => this.jyPlayEnd(t0), x.sv ? 3000 : 1500);   // a short rest on the stamped card, then the stop's page
    };
    // a tap turns the card over; once it is turned, a short tap only says to hold (a click from the keyboard stamps)
    jyM1Tap = (e) => {
      const m = this.state.jyM1; if (!this.state.jyPlay) return;
      if (m === 'front') this.jyM1Flip();
      else if (m === 'back') { if (e && e.detail === 0) this.jyM1Stamp(); else this.setState({ jyM1Nudge:(this.state.jyM1Nudge || 0) + 1 }); }
    };
    jyM1Down = (e) => {
      const S = this.state; if (!S.jyPlay || S.jyM1 !== 'back' || (e && e.button > 0)) return;
      const t0 = this.jyPlayAt;
      this.setState({ jyM1:'hold' });
      clearTimeout(this.jyHoldT); this.jyHoldT = setTimeout(() => { if (this.jyPlayAt === t0) this.jyM1Stamp(); }, JY_HOLD_MS);
      const up = () => { if (this.jyHoldUp) this.jyHoldUp(); if (this.state.jyM1 === 'hold') { clearTimeout(this.jyHoldT); this.setState({ jyM1:'back' }); } };
      window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      this.jyHoldUp = () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); this.jyHoldUp = null; };
    };
    jyM1Key = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault(); if (e.repeat) return;
      if (this.state.jyM1 === 'front') this.jyM1Flip(); else this.jyM1Stamp();
    };
    // when the stamp has landed (or the moment is skipped) it flows straight into the stop's page
    jyPlayEnd = (t0) => {
      if (t0 !== this.jyPlayAt) return;
      clearTimeout(this.jyPlayTimer); if (this.jyPlayOff) this.jyPlayOff();
      if (this.state.jyTrip) this.jyTripClose(); else if (this.state.jyPlay) this.setState({ jyPlay:'' });
    };
    // ---- onboarding ----
    onbSet = (p) => { prefSet('onb', Object.assign({}, onbRead(), p)); this.setState({ onbV:(this.state.onbV || 0) + 1 }); };
    onbSkipStart = () => this.onbSet({ s:'skip' });
    // the first session is the first stop of the Path: meet a few words, try them, a short check, and they go into Review
    // (an older first session still running in Review carries on there; with no Path, the five fixed words go through Review as before)
    onbStartPath = () => {
      const S = this.state;
      if (onbRead().s === 'go' && !S.rcomplete && S.rq.length) { this.onbSet({ w:Date.now() }); this.go('review'); return; }
      if (onbRead().s === 'go' && S.pl && !S.pl.done && S.pl.i > 0) { this.onbSet({ w:Date.now() }); this.setState({ screen:'plesson' }); try { window.scrollTo(0, 0); } catch (e) {} return; }
      const first = PATH_LVLS.length ? pathNextWord(S, pathFirstOpen(S)) : null;
      if (first) { this.onbSet({ w:Date.now(), s:'go' }); this.pathContinue(first.st.id); return; }   // the Path opens, glides to the stop and opens its card; Start there begins the lesson
      const lrn = Object.assign({}, S.lrn); const wl = Object.assign({}, S.wlearned);
      START_WORDS.forEach(z => { if (BANK[z] && !(S.ws[z].see.s > 0) && !lrn[z]) { lrn[z] = { st:-1, m:0, at:Date.now() }; wl[z] = true; } });
      this.setState(this.webCredit({ lrn, wlearned:wl, lrnNote:'' }));
      this.onbSet({ w:Date.now(), s:'go' });
      this.go('review'); this.reviewMore();
    };
    onbOpenGuide = () => { this.go('guide'); };
    goAbout = () => { this.go('guide'); setTimeout(() => { try { const el = document.getElementById('gd-about'); if (el && el.scrollIntoView) el.scrollIntoView({ block:'start' }); } catch (e) {} }, 60); };
    // ---- the first-visit flow ----
    // intro pop-up -> the free first flight on the Journey -> five guide cards -> where to start -> name and friends (or stay a guest) -> Home with Start here
    obIntroGo = () => { this.onbSet({ p:'fly' }); this.go('journey'); };
    obFlySkip = () => this.onbSet({ p:'done', w:Date.now() });
    obBackOpen = () => this.setState({ obBack:true, frErr:'', frMsg:'' });
    obBackClose = () => this.setState({ obBack:false, frErr:'' });
    // back on a new device: the personal link from the first device (Friends > "Copy my link") brings the progress here
    obBackGo = async () => {
      await this.friendsSignInLink();
      if (FR && FR.identity && FR.identity()) { this.setState({ obBack:false }); this.onbSet({ p:'done', w:Date.now() }); this.go('home'); }
    };
    obBackFile = () => { try { const el = document.getElementById('import-file'); if (el) el.click(); } catch (e) {} };
    obCardGo = (d) => {
      const n = this.state.obCard + d;
      if (n < 0) return;
      if (n > 5) { this.onbSet({ p:'level' }); this.setState({ obCard:0 }); return; }   // six guide cards
      this.setState({ obCard:n });
    };
    obGuideSkip = () => { this.onbSet({ p:'level' }); this.setState({ obCard:0 }); };
    obPickLvl = (k) => this.setState({ obLvl:k });
    obLevelGo = () => this.onbSet({ p:'me', l:this.state.obLvl === 'new' ? 'new' : 'some', ts:this.state.obLvl === 'test' ? 1 : 0 });   // test out: the name step comes first, then the check (the first-visit steps end when words are skipped)
    obMeBack = () => this.onbSet({ p:'level' });
    obJoinToggle = () => this.setState({ obJoin:!this.state.obJoin });
    obMeGo = async (guest) => {
      const S = this.state; if (S.obBusy) return;
      const name = String(S.obName || '').replace(/\s+/g, ' ').trim().slice(0, 20);
      const join = !guest && S.obJoin && !!FR && FR.enabled() && !FR.identity();
      if (join && !name) { this.setState({ obErr:'Type your first name to join the group, or stay a guest.' }); return; }
      if (!guest && name) prefSet('name', name);
      this.setState({ mins:S.obGoal || S.mins, obErr:'' });
      if (join) {
        this.setState({ obBusy:true });
        try { await FR.join(name); await this.friendsPush({}); await this.friendsRefresh(true); }
        catch (e) { this.setState({ obBusy:false, obErr:((e && e.message) || 'Could not join the group.') + ' Try again, or stay a guest and join later from Friends.' }); return; }
        this.setState({ obBusy:false });
      }
      const test = !!onbRead().ts;
      this.onbSet({ p:'done', w:Date.now(), ts:0 });
      this.go('home');
      if (test) this.pcOpen('onb', 1); else if (onbRead().l === 'some') this.qsOpen('onb');
    };
    obSoundsGo = () => { const l = (PYC.lessons || [])[0]; this.onbSet({ px:Date.now() }); if (l) this.pyOpenId(l.id); else this.go('pinyin'); };
    obSoundsLater = () => this.onbSet({ px:Date.now() });
    // ---- the level check ("test out", placement.js): pick the highest level you know, answer a short ladder of questions, start higher ----
    plData = () => ({ max:LVL.MAX_LEVEL, words:(n) => window['HSK' + n + '_WORDS'] || [], grammar:(n) => (window['HSK' + n + '_GRAMMAR'] || {}).lessons || [] });
    pcOpen = (from, claim) => {
      if (!window.ShanluPlacement) return;
      const c = claim || Math.max(1, ALL ? TOPL : LV);
      this.setState({ pcs:{ step:'claim', claim:Math.max(1, Math.min(LVL.MAX_LEVEL, c)), from:from || 'menu', run:null, py:false } });
      try { window.scrollTo(0, 0); } catch (e) {}
    };
    pcPick = (n) => { if (this.state.pcs) this.setState({ pcs:Object.assign({}, this.state.pcs, { claim:n }) }); };
    pcStart = () => {
      const p = this.state.pcs; if (!p || !window.ShanluPlacement || p.loading) return;
      // the check asks questions from the claimed level down to HSK 1, and plans the level above too: their full files are loaded first
      const lvls = Array.from({ length:Math.min(p.claim + 1, LVL.MAX_LEVEL) }, (_, i) => i + 1);
      const D = window.ShanluData;
      if (D && lvls.some(n => !window['HSK' + n + '_WORDS'] || !window['HSK' + n + '_GRAMMAR'])) {
        this.setState({ pcs:Object.assign({}, p, { loading:true, loadFail:false }) });
        D.need(lvls, ['words', 'grammar'], (ok, fresh) => {
          if (ERHUA && !ERHUA_ON && fresh.length) ERHUA.apply(window, fresh);
          const q = this.state.pcs; if (!q) return;
          if (!ok) { this.setState({ pcs:Object.assign({}, q, { loading:false, loadFail:true }) }); return; }
          this.setState({ pcs:Object.assign({}, q, { loading:false }) });
          this.pcStart();
        });
        return;
      }
      const run = window.ShanluPlacement.newRun(p.claim, this.plData());
      this.setState({ pcs:Object.assign({}, p, { step:run.done ? 'result' : 'ask', run }) });
    };
    pcAnswer = (i) => {
      const p = this.state.pcs; if (!p || p.step !== 'ask' || !p.run || p.run.done) return;
      window.ShanluPlacement.answer(p.run, i);
      this.setState({ pcs:Object.assign({}, p, { step:p.run.done ? 'result' : 'ask' }) });
    };
    pcPyToggle = () => { const p = this.state.pcs; if (p) this.setState({ pcs:Object.assign({}, p, { py:!p.py }) }); };
    pcCancel = () => this.setState({ pcs:null });
    // nothing passed: start at HSK 1. In the first-visit steps that person is most likely new to Chinese, so the "sounds of Chinese" card is offered
    pcStartLow = () => { const p = this.state.pcs; if (p && p.from === 'onb') this.onbSet({ l:'new' }); this.setState({ pcs:null }); };
    pcRetry = () => { const p = this.state.pcs; if (p) this.setState({ pcs:Object.assign({}, p, { step:'claim', run:null }) }); };
    // save the result: the words of the levels that passed go into those levels' own saves (as "probably known", 20 a day), the level opens,
    // and the page reloads on All levels so the skipped words can come back in Review
    pcApply = () => {
      const p = this.state.pcs; const PL = window.ShanluPlacement;
      if (!p || !p.run || !p.run.outcome || p.run.outcome.passedTop < 1 || !PL) { this.setState({ pcs:null }); return; }
      const out = p.run.outcome;
      this.persistNow();
      const plan = PL.seedPlan(p.run, this.plData(), Date.now());
      let probably = 0;
      Object.keys(plan).forEach(k => {
        const n = Number(k); const st = readStore(n) || {};
        const ws = Object.assign({}, st.ws || {});
        PL.applyPlan(ws, plan[k]);
        Object.keys(plan[k]).forEach(z => { if (plan[k][z].pk && ws[z] && ws[z].see && ws[z].see.pk) probably++; });
        st.ws = ws;
        lsSet(storeKey(n), JSON.stringify(st));
      });
      const placed = Math.max(LVL.placed(), out.passedTop);
      prefSet('placed', placed);
      const stay = ALL || LV >= out.placedAt;   // someone already at or past that level stays where they are
      const view = stay ? (ALL ? 0 : LV) : 0;
      if (view === 0 && !ALL) {   // All levels starts from the highest level's save: give that save the streak and settings (not the XP, which every save adds up on its own)
        const S0 = this.state; const st = readStore(out.placedAt) || {};
        ['streak', 'lastActive', 'activity', 'mins', 'nlimit', 'theme', 'sys', 'voiceId', 'speed', 'ascView'].forEach(k => { if (st[k] === undefined && S0[k] !== undefined) st[k] = S0[k]; });
        lsSet(storeKey(out.placedAt), JSON.stringify(st));
      }
      try { localStorage.setItem('shanlu-level', String(view)); localStorage.setItem('shanlu-rebase', '1'); localStorage.setItem('shanlu-placed-msg', JSON.stringify({ at:out.placedAt, top:out.passedTop, n:probably, perDay:PL.PER_DAY })); } catch (e) {}
      prefSet('level', view);
      this.frozen = true; clearTimeout(this.saveTimer);   // the leaving page must not write its old progress over the new words
      this.setState({ pcs:null });
      window.location.reload();
    };
    // a person who is new and has nothing yet starts on the Journey (with the intro pop-up) rather than Home
    onbBoot = () => {
      const S = this.state; const onb = onbRead();
      if (ONB_OFF() || LV !== 1 || onb.w || onb.p === 'done' || S.screen !== 'home' || totalXp(S) > 0) return;
      const started = Object.keys(S.ws || {}).some(z => S.ws[z] && S.ws[z].see && S.ws[z].see.s > 0);
      if (started || Object.keys(S.lrn || {}).length) return;
      this.go('journey');
    };
    onbFlight = () => { this.go('journey'); };
    jyCloseCard = () => this.setState({ jyRv:null, jyOpen:null, jyTrip:'' });
    // the travel window: the trip plays in the middle of the screen; closing it shows the new stop's card
    jyTripClose = () => {
      this.jyPlayAt = 0; this.jyGoAt = 0; this.jyGoStop(); this.jyGoSnap = null; clearTimeout(this.jyPlayTimer); clearTimeout(this.jyPlaneTimer); if (this.jyPlayOff) this.jyPlayOff();
      const anim = this.jyMotionOk(); this.setState({ jyTrip:'', jyPlay:'', jyGo:null, jyM1:'front', jyM1Nudge:0, jyCardIn:anim }); this.checkMilestones();
      if (anim) { clearTimeout(this.jyInTimer); this.jyInTimer = setTimeout(() => { if (this.state.jyCardIn) this.setState({ jyCardIn:false }); }, 1100); }
      requestAnimationFrame(() => { try { const el = document.querySelector('.jy-card'); if (el && el.scrollIntoView) el.scrollIntoView({ block:'start', behavior:this.jyMotionOk() ? 'smooth' : 'auto' }); } catch (e) {} });
      const rv = this.state.jyRv; if (anim && rv) { clearTimeout(this.jyFlyTimer); this.jyFlyTimer = setTimeout(() => this.jyFlyFinds(rv.id), 1150); }
    };
    // each find flies from the stop page into where it went: its tab when the tab bar is on screen, otherwise its button on the page; the target gives a little bump
    jyFlyFinds = (id) => {
      try {
        const S = this.state; if (!S.jyRv || S.jyRv.id !== id || S.screen !== 'journey' || !this.jyMotionOk()) return;
        const stop = JWORLD.byStop[id]; if (!stop) return;
        const from = document.querySelector('.jy-card .jy-zh') || document.querySelector('.jy-card'); if (!from || !from.animate) return;
        const fr = from.getBoundingClientRect(); const vh = window.innerHeight || 800;
        const seen = {};
        jyFinds(stop, S.jyRv.ev).filter(f => !f.more && !seen[f.tab] && (seen[f.tab] = 1)).forEach((f, i) => {
          const tab = document.querySelector('.jy-tabs button[data-tab="' + f.tab + '"]'); const bar = document.querySelector('.jy-tabs');
          let to = null;
          if (tab && bar) { const tr = tab.getBoundingClientRect(), br = bar.getBoundingClientRect(); if (tr.top >= 0 && tr.bottom <= vh && tr.left >= br.left - 2 && tr.right <= br.right + 2) to = tab; }
          if (!to) to = document.querySelector('.jy-lands button[data-tab="' + f.tab + '"]');
          if (!to) return;
          const tr = to.getBoundingClientRect();
          const el = document.createElement('span'); el.className = 'jy-flyer'; el.textContent = f.icon; el.setAttribute('aria-hidden', 'true');
          const x0 = fr.left + fr.width / 2 - 16 + (i - 1) * 26, y0 = fr.top + fr.height / 2 - 16, x1 = tr.left + tr.width / 2 - 16, y1 = tr.top + tr.height / 2 - 16;
          el.style.left = x0 + 'px'; el.style.top = y0 + 'px'; document.body.appendChild(el);
          const mx = (x1 - x0) * .5, my = Math.min(y1 - y0, 0) * .5 - 70;
          const a = el.animate([{ transform:'translate(0,0) scale(.4)', opacity:0 }, { transform:'translate(0,-24px) scale(1.25)', opacity:1, offset:.18 }, { transform:'translate(' + mx + 'px,' + my + 'px) scale(1)', opacity:1, offset:.55 }, { transform:'translate(' + (x1 - x0) + 'px,' + (y1 - y0) + 'px) scale(.5)', opacity:.2 }], { duration:1000, delay:i * 260, easing:'cubic-bezier(.45,0,.3,1)', fill:'both' });
          a.onfinish = () => { el.remove(); try { to.animate([{ transform:'scale(1)' }, { transform:'scale(1.16)' }, { transform:'scale(.96)' }, { transform:'scale(1)' }], { duration:420, easing:'ease-out' }); } catch (e) {} SFX.play('pop'); };
        });
      } catch (e) {}
    };
    // "Put it on the table / Pin it to the wall / Stamp the passport / Put it on the shelf": open the tab where the find went and let it arrive there with a bit of emphasis
    jyLand = (f) => {
      const S = this.state; if (!JWORLD) return; SFX.play('ok');
      const p = { jyRv:null, jyOpen:null, jyTrip:'', jyFilter:'all', jyMoreN:40, jyFlip:null, jyFoodOv:false, jyFoodPop:null, jyLandK:f.key, jyNewSeen:null, jyTab:f.tab, jyPg:null };
      if (f.tab === 'food') { const st = JWORLD.byStop[f.key]; if (st) Object.assign(p, { jyFoodRid:st.rid, jyFoodPg:this.jyFoodPageOf(st), jyFoodOv:true }); }   // the table opens big, the dish drops in, then its card opens
      else if (f.tab === 'pass') p.jyPsec = f.key.split(':')[0];
      else if (f.tab === 'shelf') Object.assign(p, { jySvSel:f.key, jySvFilter:'all' });
      this.setState(p);
      try { window.scrollTo(0, 0); } catch (e) {}
      const k = f.key; clearTimeout(this.jyLandTimer); clearTimeout(this.jyLandFlip);
      if (f.tab === 'food') this.jyLandFlip = setTimeout(() => { if (this.state.jyTab === 'food' && this.state.jyFoodOv && this.state.jyLandK === k) this.setState({ jyFoodPop:k }); }, this.jyMotionOk() ? 2300 : 0);
      if (f.tab === 'stops' && this.jyMotionOk()) this.jyLandFlip = setTimeout(() => { if (this.state.jyTab === 'stops' && this.state.jyLandK === k) { SFX.play('ok'); this.setState({ jyFlip:k }); } }, 1900);
      if (f.tab === 'shelf' || f.tab === 'food') setTimeout(() => { try { const el = document.querySelector(f.tab === 'shelf' ? '.sv-cell.land' : '.fz-wrap, .jy-food'); if (el && el.scrollIntoView) el.scrollIntoView({ block:'center', behavior:'auto' }); } catch (e) {} }, 60);
      this.jyLandTimer = setTimeout(() => { if (this.state.jyLandK === k) this.setState({ jyLandK:null }); }, 7000);
    };
    // the feast table is shown a course (page) at a time: which one holds this dish
    jyFoodPageOf = (stop) => {
      try { const R = JWORLD.byRegion[stop.rid]; const st = jyRead() || { seen:[] }; const have = {}; st.seen.forEach(i => { have[i] = 1; });
        const found = R.stops.filter(x => x.k === 'D').map(x => ({ id:x.id, zh:x.zh, py:x.py, en:x.en, kind:JY.sayKind(x), sp:!!x.sp, hid:!have[x.id] }));
        return window.FEAST && window.FEAST.pageOf ? window.FEAST.pageOf(found, stop.id) : 0; } catch (e) { return 0; }
    };
    jyOpenStop = (id) => { SFX.play('ok'); this.setState({ jyOpen:id, jyRv:null }); try { window.scrollTo(0, 0); } catch (e) {} };
    // a finished region: the pop-up closes, or takes you to the country map where the province fills in with its colour
    jyDoneClose = () => { SFX.play('ok'); this.setState({ jyDone:null }); };
    jyDoneMap = () => {
      const rid = this.state.jyDone && this.state.jyDone.rid; SFX.play('ok');
      this.setState({ jyDone:null, jyTab:'map', jyReg:null, jySel:null, jyOpen:null, jyRv:null, jyTrip:'', jyFill:rid || null });
      clearTimeout(this.jyFillTimer); this.jyFillTimer = setTimeout(() => { if (this.state.jyFill) this.setState({ jyFill:null }); }, 3200);
      requestAnimationFrame(() => { try { const m = document.querySelector(JY.SMALL.indexOf(rid) >= 0 ? '.jy-sm.fillnew' : '.jy-map') || document.querySelector('.jy-map'); if (m && m.scrollIntoView) m.scrollIntoView({ block:'center', behavior:'auto' }); } catch (e) {} });
    };
    jyShowReg = (id) => this.setState({ jyTab:'map', jyReg:id, jySel:null, jyFilter:'all', jyOpen:null, jyRv:null });
    jyBack = () => this.setState({ jyReg:null, jySel:null, jyFilter:'all' });
    jyPgGo = (d, cur, total) => { const to = Math.max(0, Math.min(total - 1, cur + d)); if (to === cur) return; SFX.play('ok'); this.setState({ jyPg:to }); };
    jyTabSet = (t) => this.setState({ jyTab:t, jyFilter:'all', jyMoreN:40, jyFlip:null, jyPg:null, jyFoodOv:false, jyFoodPop:null, jyLandK:null, jyNewSeen:null, jySetDone:null });
    jyFilterSet = (f) => this.setState({ jyFilter:f, jySel:null, jyMoreN:40 });
    jySvFilterSet = (f) => this.setState({ jySvFilter:f, jySvSel:null });
    jySvPick = (id) => { SFX.play('ok'); this.setState({ jySvSel:id }); setTimeout(() => { try { const el = document.querySelector('.sv-detail'); if (el && el.scrollIntoView) el.scrollIntoView({ block:'nearest', behavior:'smooth' }); } catch (e) {} }, 40); };

    // ---- the quick sort (N6): up to 30 words from where your Path goes next, "Know it" or "Not yet", about a minute ----
    // Every 4th "Know it" is checked with a 3-choice meaning question (a miss turns it into "Not yet"). Five "Not yet" in a row ends it early.
    // Saving marks the known words "probably known" (20 a day come back in Review from tomorrow; a checked one counts as known), the same as the level check,
    // so a Path stop whose words are all known counts as done (no coins), and the Path starts at the first stop with a word you did not know.
    qsOpen = (from) => {
      const S = this.state; const lv = PATH_LVLS.length ? pathFirstOpen(S) : 0; const deck = [], seen = {};
      (PATH_U[lv] || []).forEach(u => u.stops.forEach(st => stopWords(st).forEach(z => { if (deck.length < QS_MAX && !seen[z] && !wStarted(S, z)) { seen[z] = 1; deck.push(z); } })));
      this.setState({ qs:{ from:from || 'menu', lv, deck, i:0, marks:{}, run:0, kn:0, chk:null, step:'intro' } });
      try { window.scrollTo(0, 0); } catch (e) {}
    };
    qsBegin = () => { const q = this.state.qs; if (!q) return; this.setState({ qs:Object.assign({}, q, { step:q.deck.length ? 'card' : 'done' }) }); if (q.deck.length) this.qsSay(); };
    qsSay = () => { const q = this.state.qs; const z = q && q.deck[q.i]; if (z) this.say(z, 'qs'); };
    qsNext = (q) => { const i = q.i + 1; const end = i >= q.deck.length || q.run >= QS_RUN; this.setState({ qs:Object.assign({}, q, { i, chk:null, step:end ? 'done' : 'card' }) }); if (!end) setTimeout(() => this.qsSay(), 30); else SFX.play('done'); };
    qsMark = (know) => {
      const q0 = this.state.qs; if (!q0 || q0.step !== 'card') return; const z = q0.deck[q0.i]; const q = Object.assign({}, q0, { marks:Object.assign({}, q0.marks) });
      if (!know) { q.marks[z] = 'not'; q.run++; SFX.play('pop'); this.qsNext(q); return; }
      q.kn++; q.run = 0;
      if (q.kn % QS_CHECK === 0) {   // keep it honest: what does it mean?
        const PL = window.ShanluPlacement; const g = (x) => (PL ? PL.gloss(BANK[x].en) : BANK[x].en.split(/[;,]/)[0]);
        const right = g(z); const pool = levelWords(q.lv).map(w => w.zh).filter(x => x !== z && BANK[x] && g(x) && g(x).toLowerCase() !== right.toLowerCase());
        const same = pool.filter(x => BANK[x].pos === BANK[z].pos); const src = same.length >= 6 ? same : pool; const wrong = [];
        while (wrong.length < 2 && src.length) { const x = src.splice(Math.floor(Math.random() * src.length), 1)[0]; if (wrong.every(w => g(w) !== g(x))) wrong.push(x); }
        const opts = [{ t:right, ok:true }].concat(wrong.map(x => ({ t:g(x), ok:false }))).sort(() => Math.random() - 0.5);
        q.chk = { zh:z, opts, pick:-1, right }; q.step = 'check'; this.setState({ qs:q }); return;
      }
      q.marks[z] = 'know'; SFX.play('ok'); this.qsNext(q);
    };
    qsPick = (i) => {
      const q0 = this.state.qs; if (!q0 || q0.step !== 'check' || !q0.chk || q0.chk.pick >= 0) return;
      const ok = !!q0.chk.opts[i].ok; const q = Object.assign({}, q0, { marks:Object.assign({}, q0.marks), chk:Object.assign({}, q0.chk, { pick:i, ok }) });
      q.marks[q0.chk.zh] = ok ? 'sure' : 'not'; SFX.play(ok ? 'ok' : 'bad'); this.setState({ qs:q });
    };
    qsChkGo = () => { const q = this.state.qs; if (q && q.step === 'check' && q.chk && q.chk.pick >= 0) this.qsNext(q); };
    qsStop = () => { const q = this.state.qs; if (q) this.setState({ qs:Object.assign({}, q, { step:'done', chk:null }) }); };
    qsCancel = () => this.setState({ qs:null });
    qsToCheck = () => { const q = this.state.qs; this.setState({ qs:null }); this.pcOpen(q && q.from === 'onb' ? 'onb' : 'menu'); };
    qsApply = () => {
      const q = this.state.qs; const PL = window.ShanluPlacement; if (!q) return;
      const known = q.deck.filter(z => q.marks[z] === 'know' || q.marks[z] === 'sure');
      if (!known.length || !PL) { this.setState({ qs:null }); return; }
      const now = Date.now(); const tomorrow = new Date(now); tomorrow.setHours(24, 0, 0, 0); const plan = {}; let k = 0;
      known.forEach(z => { if (q.marks[z] === 'sure') { plan[z] = { s:PL.KNOWN_S, t:now, d:5 }; return; } const rel = new Date(tomorrow); rel.setDate(rel.getDate() + Math.floor(k / PL.PER_DAY)); k++; plan[z] = { s:PL.PROBABLY_S, t:now, d:5, pk:rel.getTime() }; });
      const ws = Object.assign({}, this.state.ws); PL.applyPlan(ws, plan);
      const next = Object.assign({}, this.state, { ws });
      // like the level check: the stops this skips are not today's work, so today's "steps done" and "words in memory" start again from here
      this.setState({ ws, qs:null, pbase:pathDoneCount(next), mem0:memOf(ws).words, pcNote:'Quick sort done: ' + known.length + (known.length === 1 ? ' word is' : ' words are') + ' marked as known. ' + (k ? k + ' of them come back in Review, ' + PL.PER_DAY + ' a day from tomorrow, to make sure. ' : '') + 'Your Path now starts at your first new word.' });
      if (q.from === 'onb') this.onbSet({ qs:Date.now() });
    };
    qsVals(S) {
      const q = S.qs; const v = { qsShow:!!q, qsIntroShow:false, qsCardShow:false, qsChkShow:false, qsDoneShow:false, qsOpenMenu:() => this.qsOpen('menu'), qsBegin:this.qsBegin, qsCancel:this.qsCancel, qsStop:this.qsStop,
        qsYes:() => this.qsMark(true), qsNo:() => this.qsMark(false), qsHear:this.qsSay, qsApply:this.qsApply, qsToCheck:this.qsToCheck, qsChkGo:this.qsChkGo };
      if (!q) return v;
      const N = q.deck.length; const marked = q.deck.filter(z => q.marks[z]); const known = marked.filter(z => q.marks[z] === 'know' || q.marks[z] === 'sure');
      Object.assign(v, { qsIntroShow:q.step === 'intro', qsCardShow:q.step === 'card', qsChkShow:q.step === 'check', qsDoneShow:q.step === 'done',
        qsLvl:'HSK ' + q.lv, qsMax:QS_MAX, qsCancelText:q.from === 'onb' ? 'Skip, start from the first words' : 'Not now', qsNone:N === 0,
        qsCount:'Word ' + Math.min(q.i + 1, N) + ' of up to ' + N + ' · ' + known.length + ' known', qsPct:Math.round(100 * q.i / Math.max(1, N)) + '%', qsZh:q.deck[q.i] || '' });
      if (q.step === 'check' && q.chk) { const c = q.chk; const done = c.pick >= 0;
        Object.assign(v, { qsZh:c.zh, qsChkDone:done, qsChkOk:done && c.ok, qsChkBad:done && !c.ok, qsChkPy:BANK[c.zh] ? BANK[c.zh].py : '', qsChkRight:c.right,
          qsOpts:c.opts.map((o, i) => ({ t:o.t, cls:'obm-opt pc-ans' + (done ? (o.ok ? ' right' : i === c.pick ? ' wrong' : ' dim') : ''), dis:done ? 'true' : 'false', fn:() => this.qsPick(i) })) }); }
      if (q.step === 'done') {
        const sure = known.filter(z => q.marks[z] === 'sure').length; const not = marked.length - known.length;
        const most = marked.length >= QS_MAX && known.length >= marked.length - 2;
        Object.assign(v, { qsHead:N === 0 ? 'Nothing to sort here' : known.length ? 'You know ' + known.length + ' of ' + marked.length : 'All new to you, and that is fine',
          qsLead:N === 0 ? 'Every word on your next Path stops is already started. Nothing to sort.' : known.length ? 'Those words are marked as known' + (sure ? ' (' + sure + ' checked)' : '') + '. Unchecked ones come back in Review, about 20 a day from tomorrow, and one you miss goes back to learning. Path stops whose words are all known count as done, without coins.' : 'Your Path starts with the first words, one stop at a time.',
          qsNotLine:not > 0 ? plural2(not, 'word', 'words') + ' you did not know yet: your Path starts with ' + (not === 1 ? 'it' : 'them') + '.' : '', qsNotShow:not > 0 && known.length > 0,
          qsSaveShow:known.length > 0, qsSaveText:'Save and start', qsMost:most, qsDoneCancel:known.length > 0 ? 'Do not save' : 'Close' });
      }
      return v;
    }
    pcVals(S) {
      const p = S.pcs; const PL = window.ShanluPlacement; const MAX = LVL.MAX_LEVEL;
      const cum = []; let tot = 0; for (let n = 1; n <= MAX; n++) { tot += levelWords(n).length; cum[n] = Math.round(tot / 10) * 10; }
      const v = {
        pcShow:!!p, pcClaimShow:!!p && p.step === 'claim', pcAskShow:false, pcResultShow:false,
        pcClaims:Array.from({ length:MAX }, (_, i) => i + 1).map(n => ({ t:'HSK ' + n, d:n === 1 ? 'The first ' + cum[1].toLocaleString('en-US') + ' words' : 'HSK 1 to ' + n + ', about ' + cum[n].toLocaleString('en-US') + ' words in all', cls:'obm-opt' + (p && p.claim === n ? ' on' : ''), pressed:p && p.claim === n ? 'true' : 'false', fn:() => this.pcPick(n) })),
        pcStart:this.pcStart, pcStartText:p && p.loading ? 'Loading the questions…' : 'Start the check', pcLoadFail:!!(p && p.loadFail), pcCancel:this.pcCancel, pcRetry:this.pcRetry, pcCancelText:p && p.from === 'onb' ? 'Skip, start at HSK 1' : 'Not now',
        pcLabel:'', pcPctN:0, pcPct:'0%', pcIsWord:false, pcIsGrammar:false, pcZh:'', pcPy:'', pcPyOn:false, pcPyText:'', pcPyToggle:this.pcPyToggle, pcPrompt:'', pcOpts:[], pcDontKnow:() => this.pcAnswer(-1),
        pcResHead:'', pcResLead:'', pcResPlaced:false, pcResWords:'', pcResGo:this.pcCancel, pcResGoText:'', pcResRetry:false,
        pcOpenMenu:() => this.pcOpen('menu')
      };
      if (!p || !PL || !p.run) return v;
      if (p.step === 'ask' && !p.run.done) {
        const it = PL.current(p.run); const pr = PL.progress(p.run);
        if (it) Object.assign(v, {
          pcAskShow:true, pcLabel:pr.label + ' · ' + pr.n + ' of ' + pr.of, pcPctN:pr.pct, pcPct:pr.pct + '%',
          pcIsWord:it.k === 'v', pcIsGrammar:it.k === 'g', pcZh:it.zh || '', pcPy:it.py || '', pcPyOn:!!p.py, pcPyText:p.py ? 'Hide pinyin' : 'Show pinyin', pcPrompt:it.prompt || '',
          pcOpts:it.opts.map((o, i) => ({ t:o, cls:it.k === 'g' ? 'zh' : '', fn:() => this.pcAnswer(i) }))
        });
      }
      if (p.step === 'result' && p.run.outcome) {
        const o = p.run.outcome; const placed = o.passedTop >= 1;
        const range = o.passedTop > 1 ? 'HSK 1 to ' + o.passedTop : 'HSK 1';
        let words = 0; for (let n = 1; n <= o.passedTop; n++) words += levelWords(n).length;
        Object.assign(v, {
          pcResultShow:true, pcResPlaced:placed,
          pcResHead:placed ? (o.passedTop >= MAX ? 'You know every level here' : 'You are ready for HSK ' + o.placedAt) : 'Start at HSK 1',
          pcResLead:placed ? 'You passed the check for ' + range + (o.passedTop >= MAX ? ', the highest level on the site so far.' : ', so you can start at HSK ' + o.placedAt + '.') : 'We could not confirm a level this time. That is fine: HSK 1 starts from the first words, and you can run the check again any time from Settings.',
          pcResWords:'About ' + words.toLocaleString('en-US') + ' words are marked probably known. They come back in Review, ' + PL.PER_DAY + ' a day starting tomorrow, and one you miss goes back to learning. We open All levels so they show up.',
          pcResGo:placed ? this.pcApply : this.pcStartLow, pcResGoText:placed ? 'Start at HSK ' + o.placedAt : (p.from === 'onb' ? 'Start at HSK 1' : 'Close'), pcResRetry:!placed
        });
      }
      return v;
    }

    // the feast table remembers (on this device) which dishes it has already shown, so only newly found ones play their arrival
    jyFoodSeen = (rid, fresh, nowIds) => {
      const key = rid + ':' + nowIds.length; if (this.jyFoodSeenKey === key) return; this.jyFoodSeenKey = key;
      setTimeout(() => { try { const m = fzRead(); m[rid] = nowIds; localStorage.setItem(FZ_KEY, JSON.stringify(m)); } catch (e) {} if (fresh && this.state.jyTab === 'food') this.setState({ jyFoodNew:{ rid, ids:fresh } }); }, 0);
    };
    // X2: while the trip plays in the world, the Journey shows the picture from just before you set off (so nothing gives the new stop away), plus the trip itself
    jyView(S) {
      const out = this.jyView0(S), g = S.jyGo, snap = this.jyGoSnap;
      if (!g || !snap || S.screen !== 'journey' || !out.jyOn) return out;
      Object.assign(out, snap, { jyPlayCls:'jy-going jyg-' + g.mode, jyTripShow:false, jyDoneShow:false, jyGoOff:true, jyEarnShow:false, jyCardShow:false,
        jyRoadSvg:g.road || snap.jyRoadSvg, jyGoFly:!!g.fly, jyGoFlyD:g.fly ? g.fly.d : '', jyGoFlyLen:g.fly ? g.fly.len : 0, jyGoFlyX:g.fly ? g.fly.x : 0, jyGoFlyY:g.fly ? g.fly.y : 0 });
      return out;
    }
    jyView0(S) {
      if (S.jyFoodNew && !(S.screen === 'journey' && S.jyTab === 'food')) setTimeout(() => { this.jyFoodSeenKey = ''; if (this.state.jyFoodNew && !(this.state.screen === 'journey' && this.state.jyTab === 'food')) this.setState({ jyFoodNew:null }); }, 0);
      const base = { isJourney:S.screen === 'journey', jySyncBad:!!S.syncBadMsg && !!(FR && FR.identity && FR.identity()), jySyncText:'This device could not sync with your other devices: ' + (S.syncBadMsg || '') + ' Open Friends and tap Sync now.', jyOff:false, jyOn:false, xpTotalText:totalXp(S).toLocaleString('en-US'), xpTip:'Your coins, from everything you study on every level. Spend them on the Journey.', goJourney:() => { this.setState({ jyTab:'explore' }); this.go('journey'); }, navJourney:'nav' + (S.screen === 'journey' ? ' on' : ''), xpPillCls:'pill xpp', jyPingShow:false, jyReadyShow:false, jyReadyN:0, jyReadyLabel:'' };
      if (!JWORLD || !JMAP) return Object.assign(base, { jyOff:S.screen === 'journey' });
      const st = jyRead() || JY.fresh();   // only read here;
      base.xpTotalText = coinBalance(S, st).toLocaleString('en-US');
      const xp = totalXp(S); const mt = JY.meter(xp, st); const bal = coinBalance(S, st); base.xpTotalText = bal.toLocaleString('en-US');
      const META = JY.META;
      const rName = (id) => (JWORLD.byRegion[id] ? JWORLD.byRegion[id].en : (META[id] ? META[id][1] : id));
      const R = st.reg ? JWORLD.byRegion[st.reg] : null;
      // between regions (one finished, the next not flown to yet) where you fly next is a secret until you land: everything shows the region you are still in
      const lastS = st.seen && st.seen.length ? JWORLD.byStop[st.seen[st.seen.length - 1]] : null;
      const secret = !!R && !st.started && !!lastS && !!JWORLD.byRegion[lastS.rid];
      const VR = secret ? JWORLD.byRegion[lastS.rid] : R;
      base.jyReadyShow = mt.ready > 0 && !!R; base.xpPillCls = 'pill xpp' + (mt.ready > 0 && R ? ' ready' : ''); base.jyPingShow = !!S.jyPing && S.screen !== 'journey' && !!R && mt.ready > 0; base.jyReadyN = mt.ready; base.jyReadyLabel = mt.ready + (mt.ready === 1 ? ' stop' : ' stops') + ' ready on the Journey';
      if (S.screen !== 'journey') return base;
      const have = {}; st.seen.forEach(id => { have[id] = 1; });
      const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
      const out = Object.assign(base, { jyTripShow:!!S.jyTrip && !!S.jyRv && !S.jyFriend, jyTripFly:S.jyTrip === 'fly', jyTripLeg:S.jyTrip === 'leg', jyTripKicker:S.jyTrip === 'fly' ? 'Flying to' : S.jyTrip === 'leg' ? 'On the train to' : 'Walking to', jyTripLabel:'Travelling to a new stop', jyTripClose:this.jyTripClose, jyGoFly:false, jyM1Tap:this.jyM1Tap, jyM1Down:this.jyM1Down, jyM1Key:this.jyM1Key, jyM1Hint:'', jyOn:true, jyFlip:S.jyRv && S.jyRv.k ? 'kb' : 'ka', jyPlayCls:(S.jyPlay ? 'jy-playing jyp-' + S.jyPlay + (S.jyPlayStamp ? ' jyp-st' : '') : '') + (S.jyCardIn ? ' jy-in' : ''), jyPlayOn:!!S.jyPlay, jyPlayFly:S.jyPlay === 'fly', jyPlayLeg:S.jyPlay === 'leg' });

      // friends: the people in your group who have started travelling. Looking at one shows their map and passport in place of yours.
      const fMembers = S.fr && S.fr.members ? S.fr.members.filter(m => m.id !== S.fr.me && m.stats && m.stats.jy && m.stats.jy.n > 0) : [];
      const fm = S.jyFriend ? fMembers.find(m => m.id === S.jyFriend) : null;
      const vs = fm ? { done:fm.stats.jy.done || {}, reg:fm.stats.jy.here || null, started:!!fm.stats.jy.here } : st;   // the journey being looked at
      const stampCount = (j) => Object.keys(j.done || {}).filter(id => JWORLD.byRegion[id]).length;
      // where someone is now: the city of the stop they reached last (or just the region, if their device has not shared that yet)
      const hereOf = (j) => {
        const stop = j.at ? JWORLD.byStop[j.at] : null; const C = stop ? JWORLD.byCity[stop.cid] : null; const rid = stop ? stop.rid : (j.here && JWORLD.byRegion[j.here] ? j.here : '');
        if (!rid) return null;
        const place = C ? (C.muni ? C.en : C.en + ', ' + rName(rid)) : rName(rid);
        let xy = null; const mr = JMAP.regions[rid];
        if (C && C.lat != null && mr && mr.cd) xy = JY.projectCountry(C.lat, C.lon); else if (mr && mr.cc) xy = mr.cc;
        return { place, rid, stop:stop && stop.k !== 'P' && stop.k !== 'T' ? stop.en : '', xy };
      };
      const fWhere = (m) => hereOf(m.stats.jy);
      Object.assign(out, { jyMine:!fm, jyFriendMode:!!fm, jyFriendsShow:!fm && fMembers.length > 0 && S.jyTab === 'explore',
        jyFriends:fMembers.map((m, i) => { const w = fWhere(m); return { name:m.name, initial:window.ShanluFriends.initial(m.name), avUrl:avUrlOf(m.stats.av), hasAv:!!avUrlOf(m.stats.av), noAv:!avUrlOf(m.stats.av), cls:'c' + (i % 4), sub:(w ? 'Now in ' + w.place + (w.stop ? ' · at ' + w.stop : '') + ' · ' : '') + plural(m.stats.jy.n, 'stop', 'stops') + ' · ' + plural(stampCount(m.stats.jy), 'stamp', 'stamps'),
          open:() => { SFX.play('ok'); this.setState({ jyFriend:m.id, jyTab:'map', jyReg:null, jySel:null, jyOpen:null, jyRv:null }); try { window.scrollTo(0, 0); } catch (e) {} } }; }),
        jyFriendBack:() => this.setState({ jyFriend:null, jyTab:'explore' }), jyDots:[], jyHasDots:false });
      // everyone's place on the country map (you and your friends), spread out a little where several are in the same city
      if (!fm) {
        const raw = [];
        const me = (st.started || secret) && st.seen.length ? hereOf({ here:VR.id, at:st.seen[st.seen.length - 1] }) : null;
        // you: your picture (or the region's landmark) on the map, from the very first day
        { const mr0 = JMAP.regions[VR ? VR.id : st.reg]; const xy0 = me && me.xy ? me.xy : (mr0 && mr0.cc ? mr0.cc : null);
          out.jyMeShow = !!xy0;
          if (xy0) {
            const seenSv0 = {}; st.seen.forEach(id => { seenSv0[id] = 1; }); const avSv1 = SOUV.find(sv => sv.id === String(prefGet('av', '') || '') && seenSv0[sv.stop]) || null;
            Object.assign(out, { jyMeX:Math.round(Math.max(15, Math.min(335, xy0[0])) * 10) / 10, jyMeY:Math.round(Math.max(15, Math.min(272, xy0[1])) * 10) / 10,
              jyMeImg:avSv1 ? svImg(avSv1) : '', jyMeHasImg:!!avSv1, jyMeNoImg:!avSv1, jyMeRef:'#jic-' + (JY_ICON[VR.id] || JY_ICONS[Array.from(VR.id).reduce((n, ch) => n + ch.charCodeAt(0), 0) % JY_ICONS.length]),
              jyMeText:st.started || secret ? 'You are here' : 'Start here', jyMeLabel:(st.started || secret ? 'You are in ' : 'You start in ') + rName(VR.id) + '.' });
          } }
        fMembers.forEach((m, i) => { const w = fWhere(m); if (w && w.xy) raw.push({ w, name:m.name, initial:window.ShanluFriends.initial(m.name), av:avUrlOf(m.stats.av), cls:'c' + (i % 4), open:() => this.setState({ jyFriend:m.id, jyTab:'map', jyReg:null, jySel:null, jyOpen:null, jyRv:null }) }); });
        const groups = {}; raw.forEach(r => { const k = Math.round(r.w.xy[0] / 9) + ',' + Math.round(r.w.xy[1] / 9); (groups[k] = groups[k] || []).push(r); });
        const dots = [];
        Object.keys(groups).forEach(k => { const g = groups[k]; g.forEach((r, j) => { const a = g.length > 1 ? j * 2 * Math.PI / g.length - Math.PI / 2 : 0; const rad = g.length > 1 ? 8 : 0; dots.push({ x:Math.round((r.w.xy[0] + Math.cos(a) * rad) * 10) / 10, y:Math.round((r.w.xy[1] + Math.sin(a) * rad) * 10) / 10, initial:r.initial === 'You' ? '我' : r.initial, avUrl:r.av, hasAv:!!r.av, noAv:!r.av, cls:r.cls, label:(r.name === 'You' ? 'You are' : r.name + ' is') + ' in ' + r.w.place, open:r.open }); }); });
        out.jyHasDots = dots.length > 0; out.jyDots = out.jyHasDots ? dots : [];
      }
      if (fm) { const fw = fWhere(fm); Object.assign(out, { jyFriendName:fm.name, jyFriendSub:(fw ? 'Now in ' + fw.place + ' · ' : '') + plural(fm.stats.jy.n, 'stop', 'stops') + ' · ' + stampCount(fm.stats.jy) + ' of ' + Object.keys(JY.META).length + ' regions stamped' }); }

      // where you are and the XP bar
      const done = !R;
      if (done) { Object.assign(out, { jyNowLabel:'Every region stamped', jyNowZh:'完', jyNowEn:'The whole map is yours', jyNowSub:'You finished the Journey. More stops can be added later.' }); }
      else if (secret) Object.assign(out, { jyNowLabel:'Next flight', jyNowZh:'？', jyNowEn:'Somewhere new', jyNowSub:'Where it goes stays a secret until you land.' });
      else if (!st.started) Object.assign(out, { jyNowLabel:'Next flight', jyNowZh:R.zh, jyNowEn:R.en, jyNowSub:'Fly in to ' + (R.air ? R.air.en + (R.air.code ? '' : '') : R.cities[0].en) + '.' });
      else {
        const rs = JY.regionStats(JWORLD, st, R.id); const C = st.cur && JWORLD.byCity[st.cur];
        Object.assign(out, { jyNowLabel:'Exploring', jyNowZh:R.zh, jyNowEn:R.en, jyNowSub:rs.got + ' of ' + rs.total + ' stops', jyProvW:Math.round(rs.got / Math.max(1, rs.total) * 100) + '%', jyProvShow:true });
      }
      // the stop you reached last, so you can see (and reopen) where you are without finding it on the map
      { const lastId = st.seen && st.seen.length ? st.seen[st.seen.length - 1] : null; const LS = lastId ? JWORLD.byStop[lastId] : null; const LC = LS ? JWORLD.byCity[LS.cid] : null;
        Object.assign(out, { jyLastShow:!!LS && !done, jyLastZh:LS ? LS.zh : '', jyLastEn:LS ? LS.en : '', jyLastKind:LS ? LS.kind + (LC ? ' · ' + LC.en : '') : '', jyLastOpen:() => { if (lastId) this.jyOpenStop(lastId); } }); }
      // a picture of the region you are in (or about to fly to) on top of the card: the same province photo its airport stop shows
      { const a0 = VR ? (VR.cities[0].air || VR.cities[0].first) : null; const hero = a0 && JMEDIA[a0.id] && JMEDIA[a0.id].u ? JMEDIA[a0.id] : null;
        Object.assign(out, { jyHeroShow:!!hero, jyHeroUrl:hero ? jyBig(hero.u) : '', jyHeroSmall:hero ? hero.u : '', jyHeroAlt:hero ? (hero.a || R.en) : '', jyHeroCredit:hero ? hero.c : '' }); }
      // the road ahead: a landscape of the region you are in (or about to fly to) with your next stop on it. The next stop shows its category only, never which stop it is.
      { const JS = window.JYSCENE; const NK = { P:'A flight', T:'A new city', A:'A sight', D:'A dish', C:'A cultural stop' };
        let road = ''; this.jyRoadM0 = null;
        if (JS && R && !done && !fm) {
          const sqLive = (st.sq || []).filter(id => JWORLD.byStop[id] && !have[id]); const cqLive = (st.cq || []).filter(id => JWORLD.byCity[id]);
          let nk = 'A';
          if (!st.started) nk = R.cities[0].air ? 'P' : 'T'; else if (sqLive.length) nk = JWORLD.byStop[sqLive[0]].k; else if (cqLive.length) nk = 'T'; else { const rest = R.stops.find(s => !have[s.id]); nk = rest ? rest.k : 'A'; }
          const rs0 = JY.regionStats(JWORLD, st, R.id); const CC0 = st.cur && JWORLD.byCity[st.cur];
          const goal = secret ? { kind:'region', zh:'？', label:'A new region' } : !st.started ? { kind:'region', zh:R.zh.slice(0, 2), label:rs0.total + ' stops in ' + R.en }
            : sqLive.length && CC0 ? { kind:'city', zh:CC0.zh.slice(0, 1), label:sqLive.length + ' left in ' + CC0.en }
            : { kind:'region', zh:R.zh.slice(0, 2), label:(rs0.total - rs0.got) + ' to stamp ' + R.en };
          const seenSv = {}; st.seen.forEach(id => { seenSv[id] = 1; }); const avSv0 = SOUV.find(sv => sv.id === String(prefGet('av', '') || '') && seenSv[sv.stop]) || null;
          const rmod = { done:st.started ? Math.min(2, rs0.got) : 0, mid:sqLive.length > 1 || (sqLive.length > 0 && cqLive.length > 0) || (!sqLive.length && cqLive.length > 1) ? 1 : 0, next:{ kind:nk, label:NK[nk] }, goal, pct:mt.pct / 100, ready:mt.ready > 0,
            avatar:avSv0 ? svImg(avSv0) : '', home:!st.started && st.n === 0, meLabel:!st.started && st.n > 0 ? 'Ready to fly' : '' };
          const rlab = secret ? 'Your road out of ' + VR.en + '. Next: a flight to somewhere new' : 'Your road in ' + R.en + '. Next: ' + NK[nk];
          this.jyRoadM0 = { rid:VR.id, model:rmod, label:rlab };   // (X2: the road as it was, for the trip played on it)
          road = JS.svg(VR.id, rmod, rlab);
          out.jyNextKind = NK[nk]; out.jyHomeLine = (mt.ready > 0 ? 'Enough coins for your next stop: ' : mt.toGo + ' coins from your next stop: ') + NK[nk].toLowerCase(); out.jyHomePct = Math.round(mt.pct) + '%'; out.jyGoalShow = true; out.jyGoalZh = goal.zh; out.jyGoalText = goal.label; out.jyGoalCls = goal.kind;
        }
        Object.assign(out, { jyRoadShow:!!road, jyRoadSvg:road, jyGoalShow:!!road }); if (road) out.jyHeroShow = false; }
      // a region just finished: the celebration pop-up (it waits until the travel moment has flowed into the stop page)
      { const dn = S.jyDone && !S.jyTrip && !fm && JWORLD.byRegion[S.jyDone.rid] ? S.jyDone : null; out.jyDoneShow = !!dn;
        if (dn) {
          const DR = JWORLD.byRegion[dn.rid]; const rs = JY.regionStats(JWORLD, st, dn.rid); const hueD = DR.hue != null ? DR.hue : (META[dn.rid] ? META[dn.rid][2] : 200);
          const svT = SOUV.filter(x => JWORLD.byStop[x.stop] && JWORLD.byStop[x.stop].rid === dn.rid); const svG = svT.filter(x => have[x.stop]).length;
          const stampedN = Object.keys(st.done).filter(id => JWORLD.byRegion[id]).length, allN = JWORLD.order.length;
          const conf = []; const cc = ['#C2362B', '#E0A526', '#2F78C4', '#3E9B4F', '#B044D0', '#FF8A5C']; for (let i = 0; i < 30; i++) { const h = (i * 2654435761) >>> 0; conf.push({ x:((h % 100) + (i % 3) * .3).toFixed(1) + '%', c:cc[i % cc.length], d:(((h >>> 7) % 90) / 100).toFixed(2) + 's', r:(((h >>> 13) % 360) - 180) + 'deg', w:6 + (h >>> 19) % 6 }); }
          Object.assign(out, { jyDoneLabel:DR.en + ' complete', jyDoneZh:DR.zh, jyDoneEn:DR.en, jyDoneHue:hueD, jyDoneArt:window.JYSCENE ? '<svg class="jd-scene" viewBox="0 0 360 150" preserveAspectRatio="xMidYMin slice" aria-hidden="true">' + window.JYSCENE.scene(dn.rid) + '</svg>' : '',
            jyDoneTitle:dn.all ? 'Every region stamped!' : DR.en + ' complete!', jyDoneSub:dn.all ? 'You have been everywhere. Well travelled.' : 'You have seen every stop. Your passport is stamped.',
            jyDoneStats:[{ n:String(rs.got), l:rs.got === 1 ? 'stop' : 'stops' }, { n:String(DR.cities.length), l:DR.cities.length === 1 ? 'city' : 'cities' }, { n:rs.byKind.Dish[0] + '/' + rs.byKind.Dish[1], l:'dishes' }, { n:svT.length ? svG + '/' + svT.length : String(stampedN), l:svT.length ? 'souvenirs' : 'stamps' }],
            ...(() => { const a = ffTier(stampedN), b = ffTier(stampedN - 1); const up = !dn.all && a.t.id !== b.t.id; return { jyDoneTierShow:up, jyDoneTierCls:'jd-tier ' + a.cls, jyDoneTierZh:a.t.zh, jyDoneTierEn:up ? 'New status: Shanlu Air ' + a.t.en : '', jyDoneTierSub:up ? 'Your boarding passes are ' + a.t.en.toLowerCase() + ' from now on.' : '' }; })(),
            jyDoneCount:stampedN + ' of ' + allN + ' regions stamped', jyDoneNextShow:!!dn.next && !dn.all, jyDoneNext:dn.next ? 'Next flight: somewhere new. You find out where when you land.' : '', jyDoneConf:conf, jyDoneClose:this.jyDoneClose, jyDoneMap:this.jyDoneMap, jyDoneMapText:'See ' + DR.en + ' fill in on the map' });
        } }
      // three lines about a region: on its airport card, and under its map
      const introOf = (RR) => (RR && RR.intro && RR.intro.length === 3 ? [{ k:'The land', t:RR.intro[0] }, { k:'The table', t:RR.intro[1] }, { k:'Good to know', t:RR.intro[2] }] : []);
      out.jyPct = (done ? 100 : mt.pct) + '%'; out.jyPctNum = done ? 100 : mt.pct;
      out.jyMeterCls = 'jy-meter' + (mt.ready > 0 && !done ? ' ready' : ''); out.jyMeterLabel = done ? 'Journey complete' : mt.ready > 0 ? plural(mt.ready, 'stop', 'stops') + ' ready' : mt.into + ' of ' + mt.nextCost + ' coins toward the next stop';
      out.jyGoOff = done || mt.ready < 1; out.jyGoText = done ? 'All done' : mt.ready > 0 ? (st.n === 0 ? 'Take your first flight (free)' : st.started ? 'Travel to the next stop' : 'Board the flight') : mt.toGo + ' more coins to go';
      out.jyEarnShow = !done && mt.ready < 1; out.jyEarnOpen = this.coinHelpOpen;   // short of coins: a small button beside the travel button opens the coin guide
      out.jyTravel = this.jyTravel;

      // the tint follows the region on screen: the one being looked at, else the one you are in
      const focusId = fm ? null : (S.jyReg || (VR ? VR.id : st.reg));
      out.jyHue = focusId && META[focusId] ? (JWORLD.byRegion[focusId] ? JWORLD.byRegion[focusId].hue : META[focusId][2]) : 205;

      // the card: a stop just unlocked, or one opened from the map or the list
      const rv = fm ? null : S.jyRv; const cardId = fm ? null : (rv ? rv.id : S.jyOpen); const stop = cardId ? JWORLD.byStop[cardId] : null;
      out.jyCardShow = !!stop;
      if (stop) {
        const CR = JWORLD.byRegion[stop.rid], CC = JWORLD.byCity[stop.cid];
        const banners = [];
        if (rv) {
          const ev = rv.ev;
          if (ev.indexOf('arrive') >= 0) banners.push({ t:'Welcome to ' + CR.en + '!', d:st.n === 1 ? 'Your first flight is on the house. From here on, each new stop costs coins, and studying earns them.' : 'You have landed. Your journey here begins at the airport.' });
          if (ev.indexOf('city') >= 0 && ev.indexOf('arrive') < 0) banners.push({ t:'New city: ' + CC.en, d:'Its stops will unlock one by one.' });
          if (ev.indexOf('muni') >= 0) banners.push({ t:CC.muni + ' is its own municipality.', d:(CR.munis && CR.munis[CC.muni]) || (CC.muni + ' is a municipality of its own, not part of ' + CR.en + '.') });
          if (ev.indexOf('citydone') >= 0 && ev.indexOf('stamp') < 0) banners.push({ t:CC.en + ' complete!', d:'You have seen every stop here. Its city stamp is in your passport.' });
          if (ev.indexOf('all') >= 0) banners.push({ t:'Every region stamped!', d:'You have been everywhere. Well travelled.' });
        }
        // the very first stop of someone who has not learned a word yet: the Path's story starts here (HSK 1 opens with a host waving on the platform)
        { const firstStop = st.seen && st.seen[0] === stop.id; const noWords = !Object.keys(S.lrn || {}).length && !BANK_KEYS.some(z => wStarted(S, z));
          const fw = firstStop && noWords && PATH_LVLS.length ? pathNextWord(S, pathFirstOpen(S)) : null;
          out.jyHostShow = !!fw;
          if (fw) { const o = onbRead(); const inFlow = !ONB_OFF() && o.p && o.p !== 'done' && !o.w; const hasHi = stopWords(fw.st).indexOf('你好') >= 0;
            Object.assign(out, { jyHostText:(hasHi ? 'Learn to greet them properly: your first stop on the Path teaches 你好 and a few more everyday words.' : 'Learn to greet them properly: your first stop on the Path teaches a few everyday words.') + (inFlow ? ' First, a quick look at how Shanlu works.' : ''),
              jyHostHi:hasHi, jyHostBtn:inFlow ? 'Continue' : 'Learn to greet them', jyHostGo:inFlow ? this.jyCloseCard : () => { this.jyCloseCard(); this.onbStartPath(); }, jyHostSay:() => this.say('你好', 'jyhost') }); } }
        // where this stop's finds went: one button per place (only right after travelling here)
        { const seenT = {}; out.jyLands = rv ? jyFinds(stop, rv.ev).filter(f => !f.more && !seenT[f.tab] && (seenT[f.tab] = 1)).map(f => ({ tab:f.tab, icon:f.icon, text:f.text, go:() => this.jyLand(f) })) : []; out.jyLandsShow = out.jyLands.length > 0; }
        Object.assign(out, { jyBanners:banners, jyBannerShow:banners.length > 0, jyStampShow:!!rv && rv.ev.indexOf('stamp') >= 0, jyKindCls:'k' + stop.k + (stop.sp ? ' sp' : ''),
          jyIsT:stop.k === 'T', jyIsA:stop.k === 'A', jyIsD:stop.k === 'D', jyIsC:stop.k === 'C', jyIsP:stop.k === 'P', jyKindLabel:(stop.sp ? '★ Must-see · ' : '') + stop.kind, jyPlace:CR.en + ' · ' + CC.en + (CC.muni ? ' (' + CC.muni + ' municipality)' : ''), jyCardZh:stop.zh, jyCardPy:stop.py, jyCardEn:stop.en, jyCardNote:stop.note, jyHasFun:!!stop.fun, jyCardFun:stop.fun,
          jyHasWords:stop.k === 'P', jyWords:'机场 jīchǎng airport · 护照 hùzhào passport · 登机牌 dēngjīpái boarding pass · 行李 xíngli luggage',
          jySay:() => this.say(stop.zh, 'jy:' + stop.id), jyCloseCard:this.jyCloseCard, jyCloseText:rv ? 'Keep exploring' : 'Close',
          jyMapBtn:!!JMAP.regions[stop.rid], jyOnMap:() => this.setState({ jyTab:'map', jyReg:stop.rid, jySel:[stop.id], jyFilter:'all', jyRv:null, jyOpen:null }) });
        // how you got here: a boarding pass, a ticket between two cities, or a walk (only on a stop just reached)
        const hp = rv ? JY.hop(JWORLD, st, rv.from, stop.id, rv.ev) : null;
        const kmT = (n) => n.toLocaleString('en-US');
        out.jyTkFly = !!hp && hp.mode === 'fly'; out.jyTkRide = !!hp && hp.mode === 'ride'; out.jyTkWalk = !!hp && hp.mode === 'walk';
        { const KL = { P:'A flight', T:'A new city', A:'A sight', D:'A dish', C:'A cultural stop' }; const cost = rv && rv.cost ? rv.cost : 0; const arriveEv = !!rv && rv.ev.indexOf('arrive') >= 0;
          const svM = rv && SV_BY_STOP[stop.id] ? SV_BY_STOP[stop.id] : null;
          Object.assign(out, { jyM1SvShow:!!svM, jyM1SvImg:svM ? svImg(svM) : '', jyM1SvEn:svM ? svM.en : '', jyM1Gold:!!stop.sp });
          const m1 = S.jyPlay ? (S.jyM1 || 'front') : 'stamp', nd = S.jyM1Nudge || 0;
          Object.assign(out, { jyM1Cls:(S.jyPlay ? 'play' + (m1 !== 'front' ? ' flipped' : '') + (m1 === 'hold' ? ' holding' : '') + (m1 === 'stamp' ? ' stamped' : '') + (nd ? ' nudge' + (nd % 2 ? 'a' : 'b') : '') : 'rest') + (stop.sp ? ' gold' : '') + (svM ? ' sv' : ''),
            jyM1Hint:!S.jyPlay ? '' : m1 === 'front' ? 'Tap the card to turn it over' : m1 === 'hold' ? 'Keep holding…' : m1 === 'stamp' ? 'Stamped!' : nd ? 'Press and hold a moment to stamp it' : 'Now press and hold to stamp it',
            jyM1HintCls:'m1-hint h-' + m1, jyM1PayText:cost > 0 ? 'The price of this stop' : 'Your first flight is free', jyM1PayCoins:cost > 0 ? cost.toLocaleString('en-US') + ' coins' : 'Free',
            jyM1Kind:KL[stop.k] || 'A stop', jyM1Icon:window.JYSCENE ? window.JYSCENE.kindSvg(stop.k) : '', jyM1Alt:'A mystery stop, then ' + stop.en,
            jyM1StampZh:CC.zh.slice(0, 2), jyM1StampEn:'ARRIVED' }); }
        if (S.jyTrip) { out.jyTripFly = !!hp && hp.mode === 'fly' && S.jyTrip === 'fly'; out.jyTripLeg = !!hp && hp.mode === 'ride' && S.jyTrip === 'leg'; out.jyTripKicker = hp && hp.mode === 'fly' ? 'Flying to' : hp && hp.mode === 'ride' ? 'On the train to' : 'Walking to'; }
        { const ft = ffTier(Object.keys(st.done || {}).filter(id => JWORLD.byRegion[id]).length); out.jyTkTier = ft.cls; out.jyTkTierEn = ft.t.en; }
        if (hp && hp.mode === 'fly') Object.assign(out, { jyTkFromCode:hp.from ? hp.from.code || '···' : '家', jyTkFromZh:hp.from ? hp.from.zh : '', jyTkFromPy:hp.from ? hp.from.py : 'jiā · home',
          jyTkToCode:hp.to.code || '···', jyTkToZh:hp.to.zh, jyTkToPy:hp.to.py, jyTkToEn:hp.to.en, jyTkNo:'SL ' + String(hp.no).padStart(3, '0'), jyTkDate:hp.date,
          jyTkHasKm:hp.km > 0, jyTkKm:'约 ' + kmT(hp.km) + ' 公里', jyTkKmEn:'about ' + kmT(hp.km) + ' km',
          jyTkLabel:'Boarding pass: ' + (hp.from ? hp.from.en : 'home') + ' to ' + hp.to.en + (hp.km ? ', about ' + kmT(hp.km) + ' km' : '') });
        if (hp && hp.mode === 'ride') Object.assign(out, { jyTkFromZh:hp.from.zh, jyTkFromPy:hp.from.py, jyTkFromEn:hp.from.en, jyTkToZh:hp.to.zh, jyTkToPy:hp.to.py, jyTkToEn:hp.to.en, jyTkNo:'第 ' + hp.no + ' 站', jyTkNoEn:'Stop ' + hp.no,
          jyTkHasKm:hp.km > 0, jyTkKm:(hp.dir ? '往' + hp.dir[0] + '，' : '') + '约 ' + kmT(hp.km) + ' 公里', jyTkKmPy:(hp.dir ? 'wǎng ' + hp.dir[1] + ', ' : '') + 'yuē ' + kmT(hp.km) + ' gōnglǐ', jyTkKmEn:'about ' + kmT(hp.km) + ' km' + (hp.dir ? ' to the ' + hp.dir[2] : '') + ', in a straight line',
          jyTkLabel:'Ticket: ' + hp.from.en + ' to ' + hp.to.en + (hp.km ? ', about ' + kmT(hp.km) + ' km' : '') });
        if (hp && hp.mode === 'walk') Object.assign(out, { jyTkWalkText:'On foot in ' + hp.to.en, jyTkWalkN:'stop ' + hp.inCity + ' of ' + hp.ofCity + ' here' });
        // a souvenir hidden in this stop: it appears the moment the stop is unlocked, and again whenever the stop is opened
        const sv = SV_BY_STOP[stop.id] && have[stop.id] ? SV_BY_STOP[stop.id] : null;
        out.jySvCardShow = !!sv;
        if (sv) { const t = SV_SET_OF[sv.id]; const g = t ? svSetGot(t, have) : 0; const fin = !!(rv && S.jySetDone && S.jySetDone.stop === stop.id);
          Object.assign(out, { jySvSetShow:!!t, jySvSetCls:'sv-setline' + (fin ? ' full' : ''), jySvSetZh:t ? t.zh : '', jySvSetText:!t ? '' : fin ? 'Set complete: ' + t.en + '! +' + SV_SET_COINS + ' coins' : t.en + ' set: ' + g + ' of ' + t.ids.length }); }
        if (sv) Object.assign(out, { jySvCardCls:rv ? 'new' : '', jySvCardTitle:rv ? 'You found a souvenir!' : 'A souvenir was hidden here', jySvCardImg:svImg(sv), jySvCardZh:sv.zh, jySvCardPy:sv.py, jySvCardEn:sv.en, jySvCardStory:sv.story,
          jySvCardShelf:rv ? () => this.jyLand({ tab:'shelf', key:sv.id }) : () => { SFX.play('ok'); this.setState({ jyTab:'shelf', jySvSel:sv.id, jySvFilter:'all', jyRv:null, jyOpen:null, jyFilter:'all' }); try { window.scrollTo(0, 0); } catch (e) {} } });
        // a sentence to say at this stop
        const sy = JY.sayFor(stop);
        Object.assign(out, { jySayTag:sy.tag, jySayZh:sy.zh, jySayPy:sy.py, jySayEn:sy.en, jySayIt:() => this.say(sy.zh, 'jysay:' + stop.id) });
        // stamps earned by this stop: the city is finished, or the stop is a must-see
        const cityDone = !!rv && rv.ev.indexOf('citydone') >= 0 && rv.ev.indexOf('stamp') < 0;
        Object.assign(out, { jyCityStampShow:cityDone, jyCityStampZh:CC.zh, jyCityStampCls:CC.zh.length > 4 ? 'long' : CC.zh.length === 4 ? 'l4' : '', jyCityStampEn:CC.en, jyCityStampHue:CR.hue, jyCityStampArt:cityDone && JART ? jyArt(JART.cityKey(CC), CR.hue, S.theme === 'dark') : '', jyStarNote:!!rv && stop.sp, jyStarArt:!!rv && stop.sp ? jyStopArt(stop, CR.hue, S.theme === 'dark') : '' });
        const intro = stop.k === 'P' ? introOf(CR) : [];
        Object.assign(out, { jyIntroShow:intro.length > 0, jyIntro:intro, jyIntroTitle:CR.en + ' in three lines', jyIntroCount:plural(CR.cities.length, 'city', 'cities') + ' · ' + CR.stops.length + ' stops · ' + plural(CR.stops.filter(x => x.sp).length, 'must-see', 'must-sees') + ' to find' });
        // a finished region: an album of its pictures, the must-sees first
        const stamped = !!rv && rv.ev.indexOf('stamp') >= 0;
        const pics = stamped ? CR.stops.filter(x => x.k !== 'P' && JMEDIA[x.id] && JMEDIA[x.id].u).sort((a, b) => (b.sp ? 1 : 0) - (a.sp ? 1 : 0)).slice(0, 6) : [];
        Object.assign(out, { jyAlbumShow:pics.length >= 3, jyAlbum:pics.map(x => ({ url:JMEDIA[x.id].u, alt:x.en })), jyAlbumTitle:'Your ' + CR.en + ' album' });
        const ph = JMEDIA[stop.id];
        out.jyHasPhoto = !!(ph && ph.u); out.jyNoPhoto = !out.jyHasPhoto; out.jyPhotoUrl = ph ? jyBig(ph.u) : ''; out.jyPhotoSmall = ph ? ph.u : ''; out.jyPhotoAlt = ph && ph.a ? ph.a : stop.en; out.jyPhotoCredit = ph ? ph.c : '';
        // the airport card already shows the province picture: don't show the same one twice
        if (out.jyHeroShow && out.jyPhotoUrl === out.jyHeroUrl) out.jyHeroShow = false;
        if (rv && rv.ev.indexOf('stamp') >= 0) {
          Object.assign(out, { jyStampHue:CR.hue, jyStampZh:CR.zh, jyStampEn:CR.en, jyStampCode:CR.air && CR.air.code ? CR.air.code : '', jyStampDate:st.done[CR.id] || '', jyStampPlane:jyArt(['plane', 0], CR.hue, S.theme === 'dark') });
        }
      }

      // tabs
      const tabNow = fm && (S.jyTab === 'stops' || S.jyTab === 'food' || S.jyTab === 'shelf' || S.jyTab === 'explore') ? 'map' : S.jyTab;
      const tabList = fm ? [['map', 'Map'], ['pass', 'Passport']] : [['explore', 'Explore'], ['map', 'Map'], ['pass', 'Passport'], ['shelf', 'Souvenirs'], ['stops', 'Postcards'], ['food', 'Food']];
         // a grid, not a scrolling strip: 3 across on a phone (two rows), all in one row on wide screens
      const jn = fm ? null : jyNewRead();
      out.jyTabs = tabList.map(t => { const dot = !!jn && !S.jyTrip && !S.jyPlay && tabNow !== t[0] && !!jn[t[0]] && jn[t[0]].length > 0;
        // (22 Dec) icon + short label, all six in one row on a phone; the full name stays in the button's label for screen readers
        const sh = { pass:'Pass', shelf:'Gifts', stops:'Cards' }[t[0]] || t[1];
        return { key:t[0], label:sh, ic:JY_TAB_IC[t[0]] || '', dot, aria:t[1] + (dot ? ', something new' : ''), cls:(tabNow === t[0] ? 'on' : '') + (dot ? ' has-new' : ''), sel:tabNow === t[0] ? 'true' : 'false', fn:() => this.jyTabSet(t[0]) }; });
      // looking at a tab uses up its "new" list: the ribbons stay on screen while you are here (jyNewSeen), the saved list empties
      if (jn && JY_NEW_TABS.indexOf(tabNow) >= 0 && jn[tabNow].length && S.screen === 'journey' && this.jyNewMv !== tabNow + jn[tabNow].join()) {
        const keys = jn[tabNow].slice(); this.jyNewMv = tabNow + keys.join();
        setTimeout(() => { const n = jyNewRead(); n[tabNow] = n[tabNow].filter(k => keys.indexOf(k) < 0); prefSet('jyNew', n); const cur = this.state.jyNewSeen && this.state.jyNewSeen.t === tabNow ? this.state.jyNewSeen.keys : [];
          this.setState({ jyNewSeen:{ t:tabNow, keys:cur.concat(keys) } }); this.jyNewMv = ''; }, 0);
      }
      const isNewK = (k) => !!(S.jyNewSeen && S.jyNewSeen.t === tabNow && S.jyNewSeen.keys.indexOf(k) >= 0) || !!(jn && jn[tabNow] && jn[tabNow].indexOf(k) >= 0);
      out.jyIsExplore = tabNow === 'explore'; out.jyExCls = tabNow === 'explore' ? 'jy-ex' : ''; out.jyNowShow = !fm && tabNow === 'explore';
      // under the road card on Explore: coins toward the next stop, and the journey so far at a glance (a phone otherwise shows empty space here)
      { const sv = {}; st.seen.forEach(id => { sv[id] = 1; });
        const dishes = st.seen.filter(id => JWORLD.byStop[id] && JWORLD.byStop[id].k === 'D').length;
        const souv = SOUV.filter(x => sv[x.stop]).length;
        const stamped = Object.keys(st.done || {}).filter(id => JWORLD.byRegion[id]).length;
        out.jyGlanceShow = out.jyNowShow;
        out.jyCoinsNow = bal.toLocaleString('en-US') + ' coins';
        out.jyGlance = [{ n:String(stamped), l:'of ' + JWORLD.order.length + ' regions stamped' }, { n:String(st.seen.length), l:st.seen.length === 1 ? 'stop visited' : 'stops visited' },
          { n:String(dishes), l:dishes === 1 ? 'dish tasted' : 'dishes tasted' }, { n:String(souv), l:souv === 1 ? 'souvenir' : 'souvenirs' }]; } out.jyIsMap = tabNow === 'map' || tabNow === 'explore'; out.jyIsStops = tabNow === 'stops'; out.jyIsFood = tabNow === 'food'; out.jyIsPass = tabNow === 'pass'; out.jyIsShelf = tabNow === 'shelf';
      // the souvenir shelf (your own journey only): found when the stop that hides it is unlocked; the rest show as dark shapes with their region
      if (tabNow === 'shelf' && !fm) {
        const list = SOUV.filter(x => JWORLD.byStop[x.stop]); const got = list.filter(x => have[x.stop]); const fl = S.jySvFilter || 'all';
        const sel = S.jySvSel ? list.find(x => x.id === S.jySvSel) : null;
                out.jySvChips = [['all', 'All', list.length], ['found', 'Found', got.length]].map(c => ({ label:c[1], count:c[2], cls:fl === c[0] ? 'on' : '', fn:() => this.jySvFilterSet(c[0]) }));
        // the sets: a seal for each, gold when complete; tapping one shows only its souvenirs
        const setNow = fl.indexOf('set:') === 0 ? SV_SETS.find(t => 'set:' + t.id === fl) : null;
        out.jySets = SV_SETS.map(t => { const g = svSetGot(t, have), full = g === t.ids.length;
          return { zh:t.zh, en:t.en, count:g + '/' + t.ids.length, cls:'sv-set' + (full ? ' full' : '') + (setNow === t ? ' on' : '') + (S.jySetDone && S.jySetDone.id === t.id ? ' land' : ''), pressed:setNow === t ? 'true' : 'false',
            label:t.en + ', ' + g + ' of ' + t.ids.length + ' found' + (full ? ', complete' : ''), fn:() => this.jySvFilterSet(setNow === t ? 'all' : 'set:' + t.id) }; });
        out.jySetsDone = SV_SETS.filter(t => svSetGot(t, have) === t.ids.length).length + ' of ' + SV_SETS.length + ' sets complete · ' + SV_SET_COINS + ' coins each';
        out.jySetNowShow = !!setNow; out.jySetNowText = setNow ? setNow.en + ': ' + svSetGot(setNow, have) + ' of ' + setNow.ids.length + ' found' + (svSetGot(setNow, have) === setNow.ids.length ? '. Complete!' : '. The rest are hidden in stops around the map.') : '';
        const shown = list.filter(x => setNow ? setNow.ids.indexOf(x.id) >= 0 : (fl === 'all' || (fl === 'found') === !!have[x.stop])).sort((a, b) => a.en.localeCompare(b.en, 'en', { sensitivity:'base' }) || (a.id < b.id ? -1 : 1));
        out.jySvItems = shown.map(x => { const has = !!have[x.stop]; const RR = JWORLD.byRegion[x.rid];
          const nw = has && isNewK(x.id), ld = has && S.jyLandK === x.id;
          return { isNew:nw, cls:(has ? 'got' : 'hid') + (sel && sel.id === x.id ? ' sel' : '') + (nw ? ' isnew' : '') + (ld ? ' land' : ''), img:svImg(x), name:has ? x.en : '', zh:has ? x.zh : '', label:has ? x.en + ', found' : 'A souvenir still to find in ' + (RR ? RR.en : 'China'), open:() => this.jySvPick(x.id) }; });
        out.jySvNone = shown.length === 0; out.jySvNoneText = fl === 'found' ? 'Nothing here yet. Travel on: each region hides a few souvenirs in its stops.' : 'You have found them all.';
        out.jySvSelShow = !!sel;
        if (sel) { const has = !!have[sel.stop]; const RR = JWORLD.byRegion[sel.rid]; const SP = JWORLD.byStop[sel.stop];
          Object.assign(out, { jySvSelCls:has ? 'got' : 'hid', jySvSelImg:svImg(sel), jySvSelZh:has ? sel.zh : '', jySvSelPy:has ? sel.py : '', jySvSelEn:has ? sel.en : 'Still to find',
            jySvSelStory:has ? sel.story : 'Waiting in a stop somewhere in ' + (RR ? RR.en : 'China') + '. Keep travelling there to find it.', jySvSelFound:has, jySvSelWhere:has ? 'Found at ' + SP.en + ' · ' + (RR ? RR.en : '') : '',
            jySvSelSet:SV_SET_OF[sel.id] ? 'Part of the ' + SV_SET_OF[sel.id].zh + ' ' + SV_SET_OF[sel.id].en + ' set (' + svSetGot(SV_SET_OF[sel.id], have) + ' of ' + SV_SET_OF[sel.id].ids.length + ')' : '', jySvSelSetShow:has && !!SV_SET_OF[sel.id],   // (a hidden one gives nothing away)
            jySvSelGo:() => this.jyOpenStop(sel.stop), jySvSelClose:() => this.setState({ jySvSel:null }), jySvSelLabel:has ? sel.en + ', ' + sel.story : 'A souvenir still to find in ' + (RR ? RR.en : 'China') }); }
      }
      const FILT = [['all', 'All'], ['S', '★ Must-see'], ['T', 'Cities'], ['A', 'Sights'], ['D', 'Dishes'], ['C', 'Culture'], ['P', 'Airports']];
      const filterChips = (stopsSeen, noDish) => FILT.filter(f => !(noDish && f[0] === 'D')).map(f => ({ label:f[1], count:f[0] === 'all' ? stopsSeen.length : stopsSeen.filter(s => f[0] === 'S' ? s.sp : s.k === f[0]).length, cls:S.jyFilter === f[0] ? 'on' : '', fn:() => this.jyFilterSet(f[0]) }));
      const pass = (s) => S.jyFilter === 'all' || (S.jyFilter === 'S' ? s.sp : s.k === S.jyFilter);
      const rowOf = (s, cls) => ({ kind:(s.sp ? '★ ' : '') + ({ T:'City', A:'Sight', D:'Dish', C:'Culture', P:'Airport' })[s.k], zh:s.zh, en:s.en, where:JWORLD.byRegion[s.rid].en + ' · ' + JWORLD.byCity[s.cid].en, cls:(cls || '') + (s.sp ? ' sp' : ''), open:() => this.jyOpenStop(s.id) });

      // map: the whole map, or one region with its pins
      out.jyCountry = !!fm || !S.jyReg || !JMAP.regions[S.jyReg]; out.jyProv = !out.jyCountry;
      if (out.jyCountry) {
        const regs = Object.keys(JMAP.regions);
        const status = (id) => vs.done[id] ? 'done' : (vs.reg === id && vs.started ? 'here' : (vs.reg === id && !fm && !secret ? 'next' : 'none'));
        const mk = (id) => {
          const has = !!JWORLD.byRegion[id]; const m = JMAP.regions[id]; const en = rName(id); const stt = has ? status(id) : 'none';
          const hue = has ? JWORLD.byRegion[id].hue : META[id][2];
          const word = stt === 'done' ? 'stamped' : stt === 'here' ? (fm ? 'there now' : 'you are here') : stt === 'next' ? 'next flight' : has ? 'not visited yet' : 'coming soon';
          return { id, cls:stt + (S.jyFill === id && stt === 'done' ? ' fillnew' : '') + (has ? '' : ' na') + (JY.SMALL.indexOf(id) >= 0 && id !== 'singapore' ? ' tiny' : ''), hue, d:m.cd || '', m:m.cm || '', hasM:!!m.cm, label:en + ', ' + word, en, open:has && !fm ? () => this.jyShowReg(id) : () => {} };
        };
        out.jyMapRegions = regs.filter(id => JMAP.regions[id].cd && id !== 'singapore').map(mk);
        // a little landmark badge on every stamped region (illustrated look): yurt, panda, pagoda, mountain, boat, wall or lantern
        out.jyIcons = regs.filter(id => JMAP.regions[id].cd && JMAP.regions[id].cc && vs.done[id] && JY.SMALL.indexOf(id) < 0).map(id => ({ x:JMAP.regions[id].cc[0], y:JMAP.regions[id].cc[1], ref:'#jic-' + (JY_ICON[id] || JY_ICONS[Array.from(id).reduce((n, ch) => n + ch.charCodeAt(0), 0) % JY_ICONS.length]) }));
        // the flights so far: an arc from each region to the next one flown to (the newest one draws itself)
        out.jyArcs = [];
        if (!fm) {
          const airXY = (rid) => { const RR = JWORLD.byRegion[rid]; const a = RR && (RR.cities[0].air || RR.cities[0].first); if (!a) return null; const xy = JY.projectCountry(a.lat, a.lon); return [Math.max(4, Math.min(346, xy[0])), Math.max(4, Math.min(286, xy[1]))]; };
          const rr = JY.regionRoute(JWORLD, st);
          for (let i = 1; i < rr.length; i++) {
            const a = airXY(rr[i - 1]), b = airXY(rr[i]); if (!a || !b) continue;
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 2) continue;
            const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 - Math.min(34, len * 0.28);
            const r1 = (n) => Math.round(n * 10) / 10;
            out.jyArcs.push({ d:'M' + r1(a[0]) + ' ' + r1(a[1]) + ' Q' + r1(mx) + ' ' + r1(my) + ' ' + r1(b[0]) + ' ' + r1(b[1]), len:Math.ceil(len * 1.25), cls:rv && rv.ev.indexOf('arrive') >= 0 && i === rr.length - 1 ? 'new' : '' });
          }
        }
        out.jyCHereShow = false;
        if (!fm && vs.started && vs.seen && vs.seen.length) { const ls = JWORLD.byStop[vs.seen[vs.seen.length - 1]]; const lc = ls && JWORLD.byCity[ls.cid]; if (lc) { const xy = JY.projectCountry(lc.lat, lc.lon); out.jyCHereShow = true; out.jyCHereX = Math.round(Math.max(6, Math.min(344, xy[0])) * 10) / 10; out.jyCHereY = Math.round(Math.max(6, Math.min(284, xy[1])) * 10) / 10; } }
        // the small regions are buttons under the map (Singapore is not on it at all), so the one you are in carries its own "you are here" tag
        const meRid = fm ? '' : (VR ? VR.id : st.reg);
        out.jySmall = JY.SMALL.map(id => { const r = Object.assign(mk(id), { d:JMAP.insets[id] || '', me:id === meRid, meText:st.started || secret ? 'You are here' : 'Start here' }); if (r.me) r.cls += ' jy-sm-here'; return r; });
      } else {
        const id = S.jyReg; const RR = JWORLD.byRegion[id]; const mp = JMAP.regions[id];
        const seenHere = RR.stops.filter(s => have[s.id]);
        Object.assign(out, { jyProvZh:RR.zh, jyProvEn:RR.en, jyProvCount:st.done[id] ? 'Stamped · ' + seenHere.length + ' stops' : seenHere.length + ' of ' + RR.stops.length + ' stops', jyBack:this.jyBack,
          jyProvD:mp.d, jyProvM:mp.m || '', jyProvHasM:!!mp.m, jyProvLabel:'Map of ' + RR.en + ' with ' + plural(seenHere.length, 'stop', 'stops') + ' found so far', jyFilters:filterChips(seenHere) });
        out.jyProvIntro = introOf(RR); out.jyProvIntroShow = out.jyProvIntro.length > 0;
        // pins: place each seen stop, then merge the ones that touch
        const pts = seenHere.filter(pass).map(s => { const ll = JY.pinLatLon(JWORLD, s); const xy = JY.project(mp, ll[0], ll[1]); return { s, x:xy[0], y:xy[1] }; });
        const groups = [];
        pts.forEach(p => { const g = groups.find(q => Math.hypot(q.x - p.x, q.y - p.y) < 11); if (g) { g.items.push(p); g.x = g.items.reduce((a, b) => a + b.x, 0) / g.items.length; g.y = g.items.reduce((a, b) => a + b.y, 0) / g.items.length; } else groups.push({ x:p.x, y:p.y, items:[p] }); });
        const sel = S.jySel || [];
        out.jyPins = groups.map(g => {
          const ids = g.items.map(i => i.s.id); const one = g.items.length === 1; const s = g.items[0].s;
          const x = Math.round(Math.max(8, Math.min(352, g.x)) * 10) / 10, y = Math.round(Math.max(8, Math.min(292, g.y)) * 10) / 10;
          return { x, y, isCluster:!one, count:g.items.length, isCity:one && s.k === 'T', isAttr:one && s.k === 'A', isDish:one && s.k === 'D', isCult:one && s.k === 'C', isAir:one && s.k === 'P',
            cls:(one ? 'k' + s.k + (s.sp ? ' sp' : '') : 'kx' + (g.items.some(i => i.s.sp) ? ' sp' : '')) + (ids.some(i => sel.indexOf(i) >= 0) ? ' sel' : ''), label:one ? s.kind + ': ' + s.en : plural(g.items.length, 'stop', 'stops') + ' close together',
            tap:one ? () => this.jyOpenStop(s.id) : () => this.setState({ jySel:ids }) };
        });
        // the route so far: a line through the cities in the order you reached them; the newest leg draws itself and a dot rides along it
        {
          const r1 = (n) => Math.round(n * 10) / 10;
          const cxy = (cid) => { const C = JWORLD.byCity[cid]; const xy = JY.project(mp, C.lat, C.lon); return [r1(Math.max(8, Math.min(352, xy[0]))), r1(Math.max(8, Math.min(292, xy[1])))]; };
          const cr = JY.cityRoute(JWORLD, st, id).filter(c => JWORLD.byCity[c]).map(cxy);
          out.jyRouteShow = cr.length > 1; out.jyRouteD = cr.map((p, i) => (i ? 'L' : 'M') + p[0] + ' ' + p[1]).join(' ');
          const newLeg = !!rv && rv.ev.indexOf('city') >= 0 && rv.ev.indexOf('arrive') < 0 && JWORLD.byStop[rv.id] && JWORLD.byStop[rv.id].rid === id && cr.length > 1;
          out.jyLegShow = newLeg;
          if (newLeg) { const a = cr[cr.length - 2], b = cr[cr.length - 1]; Object.assign(out, { jyLegD:'M' + a[0] + ' ' + a[1] + ' L' + b[0] + ' ' + b[1], jyLegLen:Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])) + 1, jyLegX1:a[0], jyLegY1:a[1], jyLegX2:b[0], jyLegY2:b[1] }); }
          const last = st.reg === id && st.started && st.seen.length ? JWORLD.byStop[st.seen[st.seen.length - 1]] : null;
          out.jyHereShow = !!last && last.rid === id;
          if (out.jyHereShow) { const p = cxy(last.cid); out.jyHereX = p[0]; out.jyHereY = p[1]; }
        }
        const selStops = sel.map(i => JWORLD.byStop[i]).filter(Boolean);
        out.jySelShow = selStops.length > 1 || (selStops.length === 1 && !S.jyOpen && !S.jyRv); out.jySelRows = selStops.map(s => rowOf(s));
        out.jyProvKey = seenHere.length ? 'Square: city · triangle: sight · circle: dish · diamond: culture · plane: airport · gold ring: a must-see. The dotted line is your route and the ripple is where you are. A numbered circle is several stops close together: tap it.' : 'Nothing here yet. Stops show up on the map as you unlock them.';
      }

      // stops: everything unlocked, newest first
      {
        const all = st.seen.slice().reverse().map(i => JWORLD.byStop[i]).filter(s => s && s.k !== 'D'); // dishes live in the Food diary, not on the postcard wall
        const shown = all.filter(pass);
        out.jyFilters = out.jyFilters || filterChips(all, true);
        if (S.jyTab === 'stops') out.jyFilters = filterChips(all, true);
        // every stop you have reached is a postcard: its photo (or its name, where there is no photo yet), gold for a must-see
        const KN = { T:'City', A:'Sight', D:'Dish', C:'Culture', P:'Airport' };
        const dk = S.theme === 'dark';
        const hsh = (str) => { let h = 0; for (let k = 0; k < str.length; k++) h = (h * 31 + str.charCodeAt(k)) | 0; return Math.abs(h); };
        // the day you were there, on the back of each postcard (only yours, and only when it is known: stops reached before dates were kept show none, except a region's first and last)
        const visitDay = {}; if (!fm && S.jyTab === 'stops') st.seen.forEach((id, i) => { const d = (st.dates || [])[i]; if (d) { const dt = new Date(d + 'T12:00:00'); visitDay[id] = { dm:dt.toLocaleDateString('en-GB', { day:'numeric', month:'short' }), y:String(dt.getFullYear()), full:dt.toLocaleDateString('en-GB', { day:'numeric', month:'long', year:'numeric' }) }; } });
        out.jyCards = S.jyTab === 'stops' ? shown.slice(0, S.jyMoreN).map(s => { const ph = JMEDIA[s.id]; const has = !!(ph && ph.u); const RR = JWORLD.byRegion[s.rid]; const CC = JWORLD.byCity[s.cid]; const fl = S.jyFlip === s.id;
          const nw = isNewK(s.id), ld = S.jyLandK === s.id;
          const vd = visitDay[s.id];
          return { whenDm:vd ? vd.dm : '', whenY:vd ? vd.y : '', whenLabel:vd ? 'You were here on ' + vd.full : '', hasWhen:!!vd, kind:(s.sp ? '★ ' : '') + KN[s.k], zh:s.zh, py:s.py, en:s.en, where:CC.en + ' · ' + RR.en, hue:RR.hue, rot:(((hsh(s.id) % 9) - 4) * 0.9).toFixed(1), dx:((hsh(s.id + 'x') % 9) - 4), dy:((hsh(s.id + 'y') % 11) - 5), cls:'k' + s.k + (hsh(s.id + 'p') % 3 === 0 ? ' pin' : '') + (s.sp ? ' sp' : '') + (fl ? ' flip' : '') + (s.zh.length > 6 ? ' long' : '') + (nw ? ' isnew' : '') + (ld ? ' land' : ''), isNew:nw,
            hasPhoto:has, noPhoto:!has, url:has ? ph.u : '', art:jyStopArt(s, RR.hue, dk), credit:has && ph.c ? ph.c : '', ft:fl ? '-1' : '0', kt:fl ? '0' : '-1', kh:fl ? 'false' : 'true',
            label:'Postcard: ' + s.en + ', ' + CC.en + (s.sp ? ', a must-see' : '') + '. Tap to turn it over.', flip:() => { SFX.play('ok'); this.setState({ jyFlip:fl ? null : s.id }); }, open:() => this.jyOpenStop(s.id) }; }) : [];
        out.jyMoreShow = shown.length > S.jyMoreN; out.jyMore = () => this.setState({ jyMoreN:S.jyMoreN + 40 });
        out.jyStopsNoteShow = !all.length; out.jyStopsNote = 'No postcards yet. Every stop you reach sends one here.';
      }

      // food diary: everything from the dish lists that you have found, written up as one menu per province (the newest province first)
      {
        const dk = S.theme === 'dark';
        const order = [], byR = {};
        st.seen.forEach(i => { const s = JWORLD.byStop[i]; if (!s || s.k !== 'D') return; if (!byR[s.rid]) { byR[s.rid] = []; order.push(s.rid); } byR[s.rid].push(s); });
        const G = [['菜', 'cài', 'Dishes', ['dish', 'near']], ['饮料', 'yǐnliào', 'Drinks', ['drink']], ['特产', 'tèchǎn', 'Local specialties', ['buy', 'ask']]];
        const tally = [0, 0, 0];
        const vis = [], seenR = {};   // every region you have been to, in the order you got there
        st.seen.forEach(i => { const s = JWORLD.byStop[i]; if (!s || seenR[s.rid]) return; seenR[s.rid] = 1; vis.push(s.rid); });
        const tables = order.slice().reverse().map(rid => {
          const R = JWORLD.byRegion[rid], mine = byR[rid], total = R.stops.filter(x => x.k === 'D').length, hue = R.hue;
          const item = (x) => { const C = JWORLD.byCity[x.cid];
            return { zh:x.zh, py:x.py + (C ? ' · ' + C.en : ''), en:x.en, cls:x.sp ? 'sp' : '', label:x.en + (C ? ', ' + C.en : '') + (x.sp ? ', a must-see' : ''), art:jyStopArt(x, hue, dk), open:() => this.jyOpenStop(x.id) }; };
          const groups = G.map((g, gi) => { const items = mine.filter(x => g[3].indexOf(JY.sayKind(x)) >= 0); tally[gi] += items.length;
            return { zh:g[0], py:g[1], en:g[2], items:items.map(item) }; }).filter(g => g.items.length);
          return { zh:R.zh, py:R.py, en:R.en, hue, sub:mine.length === total ? 'All ' + total + ' found' : mine.length + ' of ' + total + ' found', groups };
        });
        // J3: a line about your whole table at the bottom of the Food tab: what you have tasted, from how many provinces, the latest find and the fullest table
        { const n = tally[0] + tally[1] + tally[2]; const lastD = st.seen.slice().reverse().map(i => JWORLD.byStop[i]).find(x => x && x.k === 'D'); const LC = lastD && JWORLD.byCity[lastD.cid];
          const parts = [plural(tally[0], 'dish', 'dishes'), plural(tally[1], 'drink', 'drinks'), plural(tally[2], 'local specialty', 'local specialties')].filter((t, i) => tally[i] > 0);
          const best = order.length > 1 ? order.slice().sort((a, b) => byR[b].length - byR[a].length)[0] : null;
          Object.assign(out, { jyTabShow:n > 0, jyTabBig:parts.join(' · '), jyTabFrom:'from ' + plural(order.length, 'province', 'provinces') + (best ? '. Your fullest table: ' + JWORLD.byRegion[best].en + ' (' + byR[best].length + ')' : ''),
            jyTabLastZh:lastD ? lastD.zh : '', jyTabLastEn:lastD ? lastD.en + (LC && lastD.en.indexOf(LC.en) < 0 ? ', ' + LC.en : '') : '', jyTabLastOpen:() => { if (lastD) this.jyOpenStop(lastD.id); } }); }
        out.jyTables = S.jyTab === 'food' ? tables : []; out.jyFoodNone = vis.length === 0; out.jyFoodHas = vis.length > 0; out.jyTablesShow = tables.length > 0;
        // the feast table: one themed room per province, with every dish you have found set out in it
        out.jyFoodChips = []; out.jyFoodSvg = ''; out.jyFoodOvSvg = ''; out.jyFoodOvShow = false; out.jyFoodPopShow = false; out.jyFoodMulti = false;
        if (S.jyTab === 'food' && vis.length && window.FEAST) {
          const rids = vis.slice().reverse(), rid = rids.indexOf(S.jyFoodRid) >= 0 ? S.jyFoodRid : rids[0], R = JWORLD.byRegion[rid];
          // the whole table is laid out from the start; dishes you have not met yet are dark shapes
          // dishes found since this table was last opened join it with a little motion; this device remembers which it has shown (see jyFoodSeen)
          const nowIds = R.stops.filter(x => x.k === 'D' && have[x.id]).map(x => x.id);
          let fresh = S.jyFoodNew && S.jyFoodNew.rid === rid ? S.jyFoodNew.ids : null;
          if (!fresh) { const known = {}; (fzRead()[rid] || []).forEach(id => { known[id] = 1; }); const ids = nowIds.filter(id => !known[id]); if (ids.length) { fresh = {}; ids.forEach(id => { fresh[id] = 1; }); } this.jyFoodSeen(rid, fresh, nowIds); }
          const found = R.stops.filter(x => x.k === 'D').map(x => ({ id:x.id, zh:x.zh, py:x.py, en:x.en, kind:JY.sayKind(x), sp:!!x.sp, hid:!have[x.id], fresh:!!(fresh && fresh[x.id]) || (S.jyLandK === x.id && !!have[x.id]), nw:!!have[x.id] && isNewK(x.id), focus:S.jyLandK === x.id }));
          const nFound = found.filter(f => !f.hid).length;
          const total = found.length, n0 = Math.max(0, Math.min(window.FEAST.pagesFor(found.map(f => Object.assign({}, f, window.FEAST.classify(f, f.kind)))) - 1, S.jyFoodPg || 0));
          const sc = window.FEAST.scene(rid, found, n0);
          out.jyFoodChips = rids.map(r => { const RR = JWORLD.byRegion[r]; return { zh:RR.zh, en:RR.en, n:(byR[r] || []).length, pressed:r === rid, pick:() => this.setState({ jyFoodRid:r, jyFoodPg:0, jyFoodPop:null }) }; });
          out.jyFoodSvg = window.FEAST.wrap(sc, 'c', false);
          out.jyFoodLabel = 'The ' + R.en + ' table, ' + nFound + ' of ' + total + ' dishes found. Tap to look closer.';
          out.jyFoodCount = (nFound === total ? 'All ' + total + ' found' : nFound + ' of ' + total + ' found') + ' · ' + R.en;
          out.jyFoodMulti = sc.pages > 1; out.jyFoodCourse = 'Course ' + (sc.page + 1) + ' of ' + sc.pages; out.jyFoodPrevOff = sc.page <= 0; out.jyFoodNextOff = sc.page >= sc.pages - 1;
          out.jyFoodPrev = () => this.setState({ jyFoodPg:Math.max(0, sc.page - 1), jyFoodPop:null }); out.jyFoodNext = () => this.setState({ jyFoodPg:Math.min(sc.pages - 1, sc.page + 1), jyFoodPop:null });
          out.jyFoodOpenFn = () => { SFX.play('ok'); this.setState({ jyFoodOv:true, jyFoodPop:null }); };
          out.jyFoodKey = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); out.jyFoodOpenFn(); } };
          out.jyFoodOvShow = !!S.jyFoodOv; out.jyFoodClose = () => this.setState({ jyFoodOv:false, jyFoodPop:null });
          if (S.jyFoodOv) {
            out.jyFoodOvSvg = window.FEAST.wrap(sc, 'o', true);
            const ps = S.jyFoodPop && JWORLD.byStop[S.jyFoodPop];
            if (ps && ps.rid === rid && !have[ps.id]) {
              Object.assign(out, { jyFoodPopShow:true, jyPopArt:window.FEAST.portrait(ps, JY.sayKind(ps), true), jyPopZh:'', jyPopPy:'', jyPopEn:'Not found yet', jyPopWhere:'Somewhere in ' + R.en + '. Keep travelling to find it.', jyPopNote:'', jyPopFun:'', jyPopCanOpen:false, jyPopClose:() => this.setState({ jyFoodPop:null }), jyPopOpen:() => {} });
            } else if (ps && ps.rid === rid) { const PC = JWORLD.byCity[ps.cid], kd = JY.sayKind(ps);
              Object.assign(out, { jyFoodPopShow:true, jyPopCanOpen:true, jyPopArt:window.FEAST.portrait(ps, kd), jyPopZh:ps.zh, jyPopPy:ps.py, jyPopEn:ps.en, jyPopWhere:(PC ? PC.en + ' · ' : '') + R.en + ' · ' + (ps.sp ? '★ Must-see · ' : '') + ({ dish:'Dish', near:'Dish', drink:'Drink', buy:'Local specialty', ask:'Local specialty' })[kd],
                jyPopNote:ps.note || '', jyPopFun:ps.fun || '', jyPopClose:() => this.setState({ jyFoodPop:null }), jyPopOpen:() => { this.setState({ jyFoodOv:false, jyFoodPop:null }); this.jyOpenStop(ps.id); } }); }
          }
        }
        out.jyFoodSub = 'Nothing here yet. Once you land in a province, its table appears, and every dish you find fills it in.';
      }

      // passport: stamped regions first (in the order earned), then the one you are in, then the rest
      {
        const ids = Object.keys(META).filter(id => JMAP.regions[id]);
        const rank = (id) => (vs.done[id] ? '0' + vs.done[id] : (vs.reg === id && vs.started ? '1' : (JWORLD.byRegion[id] ? '2' : '3')) + rName(id));
        const sorted = ids.slice().sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0));
        const stamped = ids.filter(id => vs.done[id]).length;
        out.jyPassTitle = fm ? fm.name + '\'s passport' : 'Passport'; out.jyPassSub = stamped + ' of ' + ids.length + ' regions stamped';
        // the regions not visited yet stay folded away, so the passport shows what you have, not a wall of blanks
        const blank = sorted.filter(id => !vs.done[id] && !(vs.reg === id && vs.started)).length;
        const showAll = !!S.jyPassAll || blank === sorted.length;
        out.jyPassMoreShow = blank > 0 && blank < sorted.length; out.jyPassMoreText = S.jyPassAll ? 'Hide the regions still to visit' : 'Show the ' + plural(blank, 'region', 'regions') + ' still to visit';
        out.jyPassMore = () => this.setState({ jyPassAll:!S.jyPassAll });
        out.jyStamps = sorted.filter(id => showAll || vs.done[id] || (vs.reg === id && vs.started)).map(id => {
          const has = !!JWORLD.byRegion[id]; const RR = JWORLD.byRegion[id]; const got = !!vs.done[id]; const here = !got && vs.reg === id && vs.started;
          const nw = got && isNewK('reg:' + id), ld = S.jyLandK === 'reg:' + id;
          return { key:'reg:' + id, isNew:nw, hue:has ? RR.hue : META[id][2], cls:(got ? 'got' : here ? 'here' : 'empty') + (nw ? ' isnew' : '') + (ld ? ' land' : ''), zh:got || here ? (has ? RR.zh : META[id][0]) : '?', en:got || here ? rName(id) : 'Not yet', code:got || here ? (has && RR.air ? RR.air.code : '') : '', date:got ? vs.done[id] : here ? 'In progress' : '',
            label:got ? rName(id) + ', stamped' : here ? rName(id) + ', in progress' : 'Not visited yet', open:has && (got || here) && !fm ? () => this.jyShowReg(id) : () => {} };
        });
        // the passport is a little book with a cover and a bookmark on the side for each kind of stamp: regions (four to a page), cities and must-sees (nine to a page)
        {
          const dark = false; // the pages are always cream, so the drawings keep their dark ink
          const sec = fm ? 'reg' : (S.jyPsec === 'city' || S.jyPsec === 'star' ? S.jyPsec : 'reg');
          const regItems = out.jyStamps.map(x => Object.assign({}, x, { plane:jyArt(['plane', 0], x.hue, dark) }));
          let cityItems = [], starItems = [], cs = [], ms = [];
          if (!fm) {
            cs = JY.cityStamps(JWORLD, st); ms = JY.mustSeen(JWORLD, st);   // oldest first, like a real passport (7 Dec, Alvin: it filled the opposite way, newest first)
            const curC = st.started && st.cur && JWORLD.byCity[st.cur] && !cs.some(c => c.cid === st.cur) ? JWORLD.byCity[st.cur] : null;
            cityItems = cs.map(c => ({ C:JWORLD.byCity[c.cid], here:false })).concat(curC ? [{ C:curC, here:true }] : []).map(o => {   // the city you are in comes after the last stamp
              const got = o.C.stops.filter(x => have[x.id]).length;
              const ck = 'city:' + o.C.id, nw = !o.here && isNewK(ck), ld = !o.here && S.jyLandK === ck;
              return { key:ck, isNew:nw, art:JART ? jyArt(JART.cityKey(o.C), JWORLD.byRegion[o.C.rid].hue, dark) : '', zh:o.C.zh, en:o.C.en, hue:JWORLD.byRegion[o.C.rid].hue, cls:(o.here ? 'here' : 'got') + (o.C.zh.length > 4 ? ' long' : o.C.zh.length === 4 ? ' l4' : '') + (nw ? ' isnew' : '') + (ld ? ' land' : ''), sub:o.here ? got + ' / ' + o.C.stops.length : '', label:o.C.en + (o.here ? ', ' + got + ' of ' + o.C.stops.length + ' stops seen' : ', city stamp'), open:() => this.jyShowReg(o.C.rid) };
            });
            starItems = ms.map(x => { const nw = isNewK('star:' + x.id), ld = S.jyLandK === 'star:' + x.id;
              return { key:'star:' + x.id, isNew:nw, cls:'jy-sstamp' + (nw ? ' isnew' : '') + (ld ? ' land' : ''), art:jyStopArt(x, JWORLD.byRegion[x.rid].hue, dark), zh:x.zh, en:x.en, label:'Must-see: ' + x.en, open:() => this.jyOpenStop(x.id) }; });
            const nCities = Object.keys(JWORLD.byCity).length, nStar = Object.keys(JWORLD.byStop).filter(k => JWORLD.byStop[k].sp).length;
            out.jyPassSub += ' · ' + plural(cs.length, 'city stamp', 'city stamps') + ' of ' + nCities + ' · ' + plural(ms.length, 'must-see', 'must-sees') + ' of ' + nStar;
          }
          const SEC = { reg:{ items:regItems, per:4, head:'入境', title:'Regions', none:'No regions yet. Your first stamp comes when you board a flight.', sub:stampedAll => stampedAll + ' of ' + ids.length + ' regions' },
            city:{ items:cityItems, per:6, head:'城', title:'Cities', none:'None yet. Your first one comes when you see every stop in a city.', sub:() => cs.length + ' city stamps' },
            star:{ items:starItems, per:6, head:'★', title:'Must-sees', none:'None yet. Gold stops are the must-sees.', sub:() => ms.length + ' must-sees' } }[sec];
          const per = SEC.per, np = Math.max(1, Math.ceil(SEC.items.length / per)), total = np + 1;
          // the passport opens on its cover, except when a stamp has just been put in: then on the page that holds it (the page turns over to it)
          const landAt = S.jyLandK ? SEC.items.findIndex(x => x.key === S.jyLandK) : -1;
          const auto = landAt >= 0 ? Math.floor(landAt / per) + 1 : 0;
          const cur = Math.max(0, Math.min(total - 1, S.jyPg == null ? auto : S.jyPg));
          const stampedN = ids.filter(id => vs.done[id]).length;
          const facts = [{ k:'Regions', v:stampedN + ' / ' + ids.length }].concat(fm ? [] : [{ k:'Cities', v:cs.length + ' / ' + Object.keys(JWORLD.byCity).length }, { k:'Must-sees', v:ms.length + ' / ' + Object.keys(JWORLD.byStop).filter(k => JWORLD.byStop[k].sp).length }]);
          // a bookmark opens its section on the page that holds the newest stamps: every section runs in the order earned, so that is the last page with one
          const regLast = regItems.reduce((a, x, i) => x.cls === 'empty' ? a : i, 0), regPg = Math.floor(regLast / 4) + 1;
          out.jyPsecs = fm ? [] : [['reg', 'Regions'], ['city', 'Cities'], ['star', 'Must-sees']].map(x => ({ label:x[1], cls:'pp-mark ' + x[0] + (sec === x[0] ? ' on' : ''), pressed:sec === x[0] ? 'true' : 'false', fn:() => { if (sec !== x[0] || cur === 0) { SFX.play('ok'); this.setState({ jyPsec:x[0], jyPg:x[0] === 'reg' ? regPg : Math.max(1, Math.ceil((x[0] === 'city' ? cityItems : starItems).length / 6)) }); } } }));
          out.jyPsecShow = !fm; out.jyPassMoreShow = out.jyPassMoreShow && sec === 'reg';
          const ftP = ffTier(stampedN);
          out.jyPages = [{ cover:true, isPage:false, cls:(cur > 0 ? 'turned' : 'cur') + ' cv', z:cur > 0 ? 0 : total, hid:cur > 0 ? 'true' : 'false', sub:'', facts, who:fm ? fm.name : '',
            tierCls:'pp-cv-tier ' + ftP.cls, tierZh:ftP.t.zh, tierEn:'Shanlu Air ' + ftP.t.en, tierNext:ftP.nx ? plural(ftP.toGo, 'more region', 'more regions') + ' to ' + ftP.nx.en : 'The top status', title:'', no:'', tab:'-1', stamps:[], cstamps:[], sstamps:[], isReg:false, isCity:false, isStar:false, none:false, noneText:'' }].concat(Array.from({ length:np }, (_, p) => {
            const idx = p + 1, mine = SEC.items.slice(p * per, p * per + per);
            return { cover:false, isPage:true, cls:idx < cur ? 'turned' : idx === cur ? 'cur' : 'next', z:idx < cur ? idx : total - idx, hid:idx === cur ? 'false' : 'true', sub:'', facts:[], who:'', title:SEC.title, head:SEC.head, no:idx + ' / ' + np, tab:idx === cur ? '0' : '-1',
              isReg:sec === 'reg', isCity:sec === 'city', isStar:sec === 'star', stamps:sec === 'reg' ? mine : [], cstamps:sec === 'city' ? mine : [], sstamps:sec === 'star' ? mine : [], none:SEC.items.length === 0, noneText:SEC.none };
          }));
          out.jyPgNo = cur + 1; out.jyPgTotal = total; out.jyPgFirst = cur === 0; out.jyPgLast = cur === total - 1; out.jyPgSec = SEC.title;
          out.jyPgDots = total > 9 ? [] : Array.from({ length:total }, (_, k) => ({ cls:k === cur ? 'on' : '' }));
          out.jyPgText = total > 9 ? (cur === 0 ? 'Cover' : 'Page ' + cur + ' of ' + np) : '';
          out.jyPgPrev = () => this.jyPgGo(-1, cur, total); out.jyPgNext = () => this.jyPgGo(1, cur, total);
        }
      }
      return out;
    }

    // what the achievements are measured by: this view's numbers plus every other level's saved copy
    achEv = {};   // things that happened just now (a perfect session, studying at night...): set where they happen, used once by checkMilestones
    achMetrics() {
      const S = this.state; const today = ymd(new Date());
      const started = (w) => !!w && DIMS.some(k => w[k] && w[k].s > 0);
      const m = { streak:(S.lastActive === today || S.lastActive === daysAgo(1) || (S.lastActive && streakCovered(S.lastActive, today))) ? S.streak : 0, words:memOf(S.ws).words, lessons:LESSONS.filter(L => (S.gres[L.id] || 0) >= 80).length,
        gmastered:Object.keys(S.gpt || {}).filter(id => gptInfo(S.gpt[id]).mastered).length, exams:LVL.passedList(S.exams || [], LV) ? 1 : 0, gwrote:0, topic:false, goalRun:0, lv:{}, ev:{}, frMembers:0, frLeader:false, jy:this.jyCounts(), pathStops:0, pathUnits:0, pathLevels:0, fullDay:false, pyDone:0, pyTotal:0, meanings:0, scenes:0, scenesAll:false, clips:0, hubs:0 };
      let words = 0, lessons = 0, gm = 0, scenesSaved = 0, clipsSaved = 0, hubsSaved = 0;
      for (let n = 1; n <= LVL.MAX_LEVEL; n++) {
        const I = levelInfo(n), W = I.words;
        if (!W.length) continue;
        const st = readStore(n); if (!st) { m.lv[n] = { started:0, total:W.length, lessonsDone:0, lessonsTotal:I.lessons.length }; continue; }
        const ws = st.ws || {};
        try { words += memOf(fillWs(JSON.parse(JSON.stringify(ws)))).words; } catch (e) {}
        const L = I.lessons;
        const lessonsDone = L.filter(id => ((st.gres || {})[id] || 0) >= 80).length; lessons += lessonsDone;
        m.lv[n] = { started:W.filter(w => started(ws[w.zh])).length, total:W.length, lessonsDone, lessonsTotal:L.length };
        Object.keys(st.gpt || {}).forEach(id => { const e = st.gpt[id]; if (gptInfo(e).mastered) gm++; if (e && (e.wok || 0) >= 1) m.gwrote++; });
        scenesSaved += Object.keys(st.sres || {}).filter(id => st.sres[id]).length; clipsSaved += (st.clipBest || []).filter(x => x > 0).length;
        hubsSaved += I.hubs.filter(h => h.length > 0 && h.every(z => started(ws[z]))).length;
        if (I.topics.some(t => t.length > 0 && t.every(zh => started(ws[zh])))) m.topic = true;
      }
      m.words = Math.max(m.words, Math.round(words)); m.lessons = Math.max(m.lessons, lessons); m.gmastered = Math.max(m.gmastered, gm);
      // the Path (this view's levels), the Pinyin course, scenes, clips and word families
      { let stops = 0, units = 0, lvls = 0;
        PATH_LVLS.forEach(lv => { let all = true; (PATH_U[lv] || []).forEach(u => { let d = 0; u.stops.forEach(st => { if (stopState(S, st) === 'done') { stops++; d++; } }); if (u.stops.length && d === u.stops.length) units++; else all = false; }); if (all && (PATH_U[lv] || []).length) lvls++; });
        m.pathStops = stops; m.pathUnits = units; m.pathLevels = lvls; }
      m.pyTotal = (PYC.lessons || []).length; m.pyDone = (PYC.lessons || []).filter(l => pyDoneAt(l.id)).length;
      m.scenes = Math.max(scenesSaved, Object.keys(S.sres || {}).filter(id => S.sres[id]).length); m.scenesAll = HAS_SCRIPTS && SCEN_LIST.length > 0 && SCEN_LIST.every(o => S.sres[o.x.id]);
      m.meanings = Object.keys(S.mbest || {}).filter(z => S.mbest[z] >= 2).length;
      { let r125 = 0, r15 = 0;   // speed rungs, kept with the person (every level): 'cr.' + clip, 'psg.' + passage
        Object.keys(PERSON.prefs).forEach(k => { const r = k.indexOf('cr.') === 0 ? clipRung(k.slice(3)) : k.indexOf('psg.') === 0 ? psgRung(prefGet(k, null)) : 0; if (r >= 1.25) r125++; if (r >= 1.5) r15++; });
        m.rung125 = r125; m.rung15 = r15; m.nzwin = Number(prefGet('nzwin', 0)) || 0; }
      { let rounds = 0, perfect = 0; TA_SETS.forEach(s => { const r = taRes(s.id); if (r && r.n) { rounds += r.n; if (r.t && r.b === r.t) perfect++; } }); rounds += ((taRes('mix') || {}).n || 0); m.taRounds = rounds; m.taPerfect = perfect; }
      { let p = 0; for (let n = 1; n <= LVL.MAX_LEVEL; n++) { const r = mwRes(n); if (r && r.t && r.b === r.t) p++; } m.mwPerfect = p;
        m.qfSteps = NUMS ? NUMS.STEPS.filter(st => ((qfRes(st.id) || {}).b || 0) >= QF_PASS).length : 0; }
      m.clips = Math.max(clipsSaved, (S.clipBest || []).filter(x => x > 0).length); m.hubs = Math.max(hubsSaved, HUBS.filter(h => h.words.length && h.words.every(w => started(S.ws[w.zh]))).length);
      { const grOpen = (() => { const greg = gptReg(); return Object.keys(greg).filter(id => gptOpen(S, id)).length; })();
        m.fullDay = S.pbase != null && pathDoneCount(S) > S.pbase && !!S.rcomplete && (!grOpen || (!!S.grdone && !Object.keys(gptReg()).some(id => gptOpen(S, id) && gptDueNow(S, id)))); }
      m.gwrote = Math.max(m.gwrote, Object.keys(S.gpt || {}).filter(id => ((S.gpt[id] || {}).wok || 0) >= 1).length);
      // days in a row at (or over) the daily goal, counted back from today (or from yesterday if today is not done yet)
      try {
        const stores = readAllStores();
        const dayMin = (d) => stores.reduce((a, st) => a + (window.ShanluSync.dayMinutes(st, d) || (st.day === d ? (st.dayMin || 0) : 0)), 0);
        const goal = Math.max(1, S.mins || 1);
        let n = dayMin(today) >= goal ? 0 : 1, run = 0;
        for (; n < 60 && dayMin(daysAgo(n)) >= goal; n++) run++;
        m.goalRun = run;
      } catch (e) {}
      if (S.fr && S.fr.members && window.ShanluFriends) {
        m.frMembers = S.fr.members.length;
        const rows = S.fr.members.map(x => window.ShanluFriends.boardRow(x, today, S.fr.me)); const me = rows.filter(r => r.isMe)[0]; const others = rows.filter(r => !r.isMe);
        m.frLeader = !!me && me.minutes > 0 && others.length > 0 && others.every(r => me.minutes > r.minutes);
      }
      return m;
    }
    // earned milestones: a toast the first time, remembered in the person's saved preferences
    checkMilestones() {
      try {
        if (this.frozen) return;
        const have = prefGet('ach', {}) || {};
        if (MILESTONES.every(x => have[x.id])) return;
        const m = this.achMetrics(); m.ev = this.achEv; this.achEv = {};
        const fresh = MILESTONES.filter(x => !have[x.id] && x.test(m));
        if (!fresh.length) return;
        const next = Object.assign({}, have); const now = Date.now(); fresh.forEach(x => { next[x.id] = now; });
        prefSet('ach', next);
        if (!this.msStarted) { this.msStarted = true; if (fresh.length > 3) return; }   // the first look in a visit that finds a pile of them (an older learner, a new device) records them quietly instead of showering old news
        this.msStarted = true;
        this.setState({ msQueue:(this.state.msQueue || []).concat(fresh.map(x => ({ icon:x.icon, title:x.title, desc:x.desc }))) });
        this.msArm();   // (its sound plays when it actually shows)
      } catch (e) {}
    }
    // achievement toasts wait while something they would cover or give away is on screen: the first-visit flow, the quick sort or level check,
    // the travel moment, the stop page it opens onto, and the region pop-up. Then they show one at a time, each for a few seconds.
    msBusy() {
      const S = this.state;
      return !!(S.finWon || S.jyTrip || S.jyPlay || S.jyDone || S.qs || S.pcs || (S.screen === 'journey' && S.jyRv && (!S.jyTab || S.jyTab === 'explore' || S.jyTab === 'map')) || this.obPhNow);
    }
    msArm() {
      clearTimeout(this.msTimer);
      if (!(this.state.msQueue || []).length) { this.msHead = false; return; }
      if (this.msBusy()) { this.msHead = false; this.msTimer = setTimeout(() => this.msArm(), 700); return; }
      if (!this.msHead) { this.msHead = true; SFX.play('ach'); }
      this.msTimer = setTimeout(() => { const q = (this.state.msQueue || []).slice(1); this.msHead = false; this.setState({ msQueue:q }); if (q.length) this.msArm(); }, 6500);
    }
    focusTyped() {
      try {
        const S = this.state;
        if (S.screen === 'games' && S.gm && S.gm.view === 'play' && S.gm.pick < 0 && window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
          const gi = document.getElementById('gm-input'); if (gi && document.activeElement !== gi) gi.focus({ preventScroll:true }); return;
        }
        if ((S.screen !== 'review' && S.screen !== 'quiz') || S.qchecked) return;
        if (!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches)) return;
        if (document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('py-tryi')) return;   // typing in the tutorial's practice box
        const el = document.getElementById('answer-input');
        if (el && !el.readOnly && document.activeElement !== el) el.focus({ preventScroll:true });
      } catch (err) {}
    }
    pick = (id) => { const S = this.state; if (S.qchecked || S.qpicked.indexOf(id) >= 0) return; this.setState({ qpicked:S.qpicked.concat([id]) }); };
    unpick = (id) => { const S = this.state; if (S.qchecked) return; this.setState({ qpicked:S.qpicked.filter(x => x !== id) }); };
    // ----- grammar review: points, not lessons -----
    startGrammarReview = (force) => {
      const S = this.state;
      const levels = LVLS.slice();
      let list = gptSession(S, levels, G_DUE_MAX, true, true);   // only what is due, like the word review
      if (!list.length && force) list = gptSession(S, levels, 8, true, false);   // asked to practise anyway: a short set of the weakest points
      if (!list.length) { this.setState({ screen:'greview', qdone:false }); try { window.scrollTo(0, 0); } catch (e) {} return; }   // nothing due (or nothing unlocked yet): the all-caught-up page
      this.quizQs = list;
      this.rvKey = null; this.setState({ screen:'quiz', qmode:'greview', glast:null, qi:0, qpicked:[], qtyped:'', qchoice:null, qfeed:'', qerr:'', qbusy:false, qchecked:false, qcorrect:false, qscore:0, qcombo:0, qbest:0, qxp:0, qgain:0, qres:[], qdone:false, qself:false });
      try { window.scrollTo(0, 0); } catch (e) {}
    };
    // one answer about a point: its memory (recognise or write) moves on, with spaced repetition like a word
    gptRecord = (pid, dim, ok, grade, pool) => {
      if (!ok && !this.glapsed[pid]) { this.glapsed[pid] = true; const gl = Object.assign({}, prefGet('glapse', {}) || {}); gl[pid] = (+gl[pid] || 0) + 1; prefSet('glapse', gl); }
      const S = this.state; const e0 = S.gpt[pid] || {};
      const e = Object.assign({ rn:0, rok:0, wn:0, wok:0 }, e0);
      const key = dim === 'w' ? 'w' : 'r'; const cur = e[key] || { s:0 };
      const from = gptInfo(e0)[key === 'w' ? 'wm' : 'rm'];
      e[key] = bump(cur, ok ? 'good' : (grade === 'hard' ? 'hard' : 'again'));
      e[key + 'n'] = (e[key + 'n'] || 0) + 1; if (ok) e[key + 'ok'] = (e[key + 'ok'] || 0) + 1;
      if (pool !== undefined) {
        e.li = pool;
        const np = ((gptReg()[pid] || {}).pool || []).length;
        e.sn = (Array.isArray(e.sn) ? e.sn : []).filter(i => i !== pool).concat(pool).slice(-Math.max(1, Math.floor(np * 0.6)));   // the exercises used lately, so the next one is a different one
        const round = (Array.isArray(e.sc) ? e.sc : []).filter(i => i < np && i !== pool).concat(pool);
        e.sc = round.length >= np ? [] : round;   // the exercises shown in this round; empty again once every one has had a turn
      }
      e.at = Date.now();
      const reg = gptReg()[pid]; const to = gptInfo(e)[key === 'w' ? 'wm' : 'rm'];
      this.setState({ gpt:Object.assign({}, S.gpt, { [pid]: e }), glast:{ title:reg ? reg.title : 'This point', dim:key === 'w' ? 'writing' : 'recognising', from, to } });
    };
    // a sentence written from scratch: quick local checks, then the AI says whether it is right; with no AI set up you compare it with a model answer yourself (GR3)
    checkWrite = async (q) => {
      const S = this.state; if (S.qchecked || S.qbusy || S.qself) return;
      const text = (S.qtyped || '').trim();
      if (!text && aiReadyNow()) return;
      if (text && writeSame(q, text)) { this.writeDone(q, true, 'That is the model answer.', '', ''); return; }
      const local = text ? writeLocal(q, text) : null;
      if (local) { this.writeDone(q, false, local, q.model, ''); return; }
      if (!aiReadyNow()) { this.writeSelfStart(q); return; }
      this.setState({ qbusy:true, qerr:'' });
      try {
        const r = await gAiCheck(q, text);
        // a "fix" whose corrected sentence is the learner's own sentence corrects nothing (Qwen marked Huochedaole wrong and offered 火车到了, 21 Dec): it counts as right
        const selfFix = r.verdict === 'fix' && !!r.better && writeSame({ model:r.better }, text);
        const pass = r.verdict === 'pass' || selfFix;
        this.writeDone(q, pass, selfFix ? 'Right. The checker\'s own fix was your sentence.' + (r.reason ? ' Its note: ' + r.reason : '') : r.reason, pass ? '' : (r.better || q.model), r.by === 'qwen' ? 'Checked by Qwen, which is a little less strict than Claude.' : '');
      }
      catch (e) { this.setState({ qbusy:false, qerr:(e && e.message) || 'Could not check it.' }); }
    };
    // check yourself: the model answer shows (with its pinyin and sound), and you say whether yours does the same job
    writeSelfStart = (q0) => { const q = q0 && q0.type === 'write' ? q0 : this.curQ(); if (!q || q.type !== 'write' || this.state.qchecked) return; this.wrMicStop(); this.setState({ qself:true, qbusy:false, qerr:'' }); this.sayAi(q.model, 'wself'); };
    writeSelf = (ok) => {
      const q = this.curQ(); if (!q || !this.state.qself) return;
      this.setState({ qself:false });
      this.writeDone(q, ok, ok ? 'You checked it against the model answer and marked it right.' : 'You marked it as not quite there yet. Have another look at the model answer.', '', '');
    };
    // Say it (GR3): speak the sentence instead of typing; the words heard go into the box, where you can fix them before checking
    wrMic = () => {
      const S = this.state; if (S.qchecked || S.qbusy || S.qself) return;
      this.ttsUnlock();
      if (S.asrMode === 'alibaba') { this.aiRecord(false, 'wr'); return; }
      const SR = window.webkitSpeechRecognition || window.SpeechRecognition; if (!SR) return;
      if (S.wrListen) { this.wrMicStop(); return; }
      try {
        this.micPrep(); const r = new SR(); this.wrRecog = r; const before = (S.qtyped || '').trim();
        r.lang = 'zh-CN'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
        let silence = null, dropped = false; const cap = setTimeout(() => { try { r.stop(); } catch (e) {} }, 20000);
        // Start over: the words of this take come out of the box again (what was typed before it stays)
        this.wrDrop = () => { dropped = true; clearTimeout(silence); clearTimeout(cap); try { r.abort(); } catch (e) {} if (this.wrRecog === r) this.wrRecog = null; this.setState({ wrListen:false, qtyped:before }); };
        r.onresult = (e) => {
          if (dropped) return;
          let t = ''; for (let i = 0; i < e.results.length; i++) if (e.results[i][0]) t += e.results[i][0].transcript;
          if (!this.state.qchecked) this.setState({ qtyped:(before ? before + ' ' : '') + t });
          clearTimeout(silence); const pm = micPause(); if (pm) silence = setTimeout(() => { try { r.stop(); } catch (er) {} }, pm);
        };
        r.onerror = (ev) => { const err = ev && ev.error; if (dropped) return; if (err !== 'no-speech' && err !== 'aborted') this.setState({ qerr:'The microphone did not work. Check the browser permission, or type instead.' }); };
        r.onend = () => { clearTimeout(silence); clearTimeout(cap); if (dropped) return; this.wrRecog = null; this.wrDrop = null; this.setState({ wrListen:false }); };
        this.setState({ wrListen:true, qerr:'' });
        r.start();
      } catch (e) { this.setState({ wrListen:false, qerr:'The microphone could not start. Type instead.' }); }
    };
    wrMicStop = () => { try { if (this.wrRecog) this.wrRecog.stop(); } catch (e) {} if (this.recStop && this.state.wrListen) this.recStop(true); };
    writeDone = (q, ok, reason, better, note) => {
      const S = this.state;
      q.reveal = ok ? q.model : (better || q.model);
      q.explain = (ok ? 'A model answer: ' + q.model : (better && better !== q.model ? 'A model answer: ' + q.model : '')) + (q.sit ? (ok || (better && better !== q.model) ? ' · ' : '') + 'It means: ' + q.en : '');
      const res = S.qres.slice(); res[S.qi] = ok;
      const gain = ok ? 12 : 0;
      this.setState({ qbusy:false, qerr:'', qchecked:true, qcorrect:ok, qfeed:(reason || '') + (note ? ' ' + note : ''), qscore:S.qscore + (ok ? 1 : 0), qres:res, qxp:S.qxp + gain, qgain:gain, xp:S.xp + gain, dayXp:S.dayXp + gain });
      this.gptRecord(q.pt, 'w', ok);
      if (!ok) this.nbLog();
    };
    exitQuiz = () => { this.setState({ screen:this.state.qmode === 'greview' ? 'greview' : isG(this.state.qmode) ? 'grammar' : 'testlobby', qdone:false }); };
    pickLesson = (i) => { this.setState({ glesson:i, gramPick:false, ggopen:null, gq:'' }); try { window.scrollTo(0, 0); } catch (e) {} };
    pickTopic = (i) => { this.setState({ wtopic:i, wtmenu:false, wgopen:null, wtq:'' }); try { window.scrollTo(0, 0); } catch (e) {} };

    // ----- speaking practice: a scripted conversation you say out loud yourself -----
    sayIt = (alt) => {
      const S = this.state;
      const sc = SCEN[S.sidx] || NO_SC;
      const total = sc.you.length;
      if (S.sturn >= total) return;
      const t = S.sturn + 1;
      const pick = alt === true && sc.you[S.sturn].alt ? 1 : 0;   // a turn with a choice: which of the two lines you said
      if (S.srate[S.sturn] === undefined) return;   // Play a Part: her line is rated (Got it / Partly / Lost) before your turn
      const patch = { sturn:t, salt:Object.assign({}, S.salt, { [sc.id]:Object.assign({}, (S.salt || {})[sc.id], { [S.sturn]:pick }) }) };
      this.setState(patch);
      // Mingming's next line plays by itself (this runs inside your tap, so the browser allows the sound); after a choice, her answer to it
      if (t < sc.ai.length) this.say(scnLine(sc.ai[t], pick).zh, 'ai' + t);
    };
    // Play a Part (2 Dec): Mingming's newest line is heard, not read. You say how much you caught (g got it / p partly / l lost), then it shows.
    // After her last line come the questions about what she said (sc.qs, when reviewed), then the summary and the receipt (sres).
    spRate = (r) => {
      const S = this.state; const sc = SCEN[S.sidx] || NO_SC; const k = S.sturn;
      if (S.srate[k] !== undefined || S.sdone || S.sq) return;
      const srate = Object.assign({}, S.srate, { [k]:r });
      if (k < sc.you.length) { this.setState({ srate }); return; }
      if ((sc.qs || []).length) { this.setState({ srate, sq:{ qi:0, pick:null, checked:false, ans:[], ord:sc.qs.map(() => shuffle([0, 1, 2, 3])) } }); return; }
      this.spFinish({ srate });
    };
    spSlow = () => { const S = this.state; const sc = SCEN[S.sidx] || NO_SC; const k = S.sturn; const l = scnLine(sc.ai[k], k > 0 && scnPick(S, sc, k - 1)); if (l) this.say(l.zh, 'ai' + k, 0.7); };
    spQPick = (k) => {
      const S = this.state; const q = S.sq; const sc = SCEN[S.sidx] || NO_SC; if (!q || q.checked) return;
      const ok = q.ord[q.qi][k] === 0; SFX.play(ok ? 'ok' : 'bad');
      this.setState({ sq:Object.assign({}, q, { pick:k, checked:true, ans:q.ans.concat([ok]) }) });
      if (!ok) this.nbLog();
      this.psgShowAns('.chat .psg-ansb');
    };
    spQHear = () => { const S = this.state; const q = S.sq; const sc = SCEN[S.sidx] || NO_SC; if (!q) return; const ln = sc.qs[q.qi].line; this.ttsUnlock(); this.speakLines(ln.map(i => ({ text:sc.ai[i].zh, pitch:1.25 })), 'spq', 1); };   // each line is its own recording
    spQNext = () => {
      const S = this.state; const q = S.sq; const sc = SCEN[S.sidx] || NO_SC; if (!q || !q.checked) return;
      if (q.qi + 1 < sc.qs.length) { this.setState({ sq:Object.assign({}, q, { qi:q.qi + 1, pick:null, checked:false }) }); return; }
      this.spFinish({ sq:Object.assign({}, q, { done:true }) });
    };
    spFinish = (extra) => {
      const S = this.state; const sc = SCEN[S.sidx] || NO_SC;
      const sres = Object.assign({}, S.sres); sres[sc.id] = Date.now();
      const right = ((extra.sq || S.sq || {}).ans || []).filter(Boolean).length;
      const gain = 10 + right * 2 + this.spkCoins(Object.keys(S.sline || {}).map(k => S.sline[k]));   // + the lines you said (S1)
      this.setState(Object.assign({}, extra, { sdone:true, sres, xp:S.xp + gain, dayXp:S.dayXp + gain, sgain:gain, dayMin:S.dayMin + (S.spokeToday ? 0 : 6), spokeToday:true }));
    };
    spQVals = (S, sc) => {
      const q = S.sq; const qs = sc.qs || [];
      const out = { spInQ:false, spQOpts:[], spQOptsCls:'', spQLines:[] };
      const rated = Object.keys(S.srate || {}).map(Number).filter(k => k <= sc.you.length).sort((a, b) => a - b);
      const lost = rated.filter(k => S.srate[k] !== 'g');
      const got = rated.filter(k => S.srate[k] === 'g').length;
      const said = Object.keys(S.sline || {}).map(Number).filter(k => k < sc.you.length).sort((a, b) => a - b);
      const saidOk = said.filter(k => S.sline[k].v === 'right').length;
      const sayAgain = said.filter(k => S.sline[k].v !== 'right').map(k => { const l = scnLine(sc.you[k], scnPick(S, sc, k)); return { zh:l.zh, py:l.py, en:l.en, tag:{ close:'Close', miss:'Not quite', skip:'Skipped' }[S.sline[k].v] || '', pc:S.playing === 'sy' + k ? 'on' : '', play:() => this.say(l.zh, 'sy' + k) }; });
      Object.assign(out, {
        spStats:[{ v:got + '/' + rated.length, l:'her lines heard' }].concat(said.length ? [{ v:saidOk + '/' + said.length, l:'said right' }] : [], q && q.done ? [{ v:q.ans.filter(Boolean).length + '/' + q.ans.length, l:'questions' }] : [], [{ v:'+' + (S.sgain || 10), l:'coins' }]),
        spSumShow:S.sdone, spSumText:'You caught ' + got + ' of ' + rated.length + ' of her lines the first time' + (said.length ? ', said ' + saidOk + ' of ' + said.length + ' of your lines right' : '') + (q && q.done ? ', and got ' + q.ans.filter(Boolean).length + ' of ' + q.ans.length + ' questions right' : '') + '. +' + (S.sgain || 10) + ' coins.',
        spMine:sayAgain, spHasMine:S.sdone && sayAgain.length > 0,
        spLost:lost.map(k => { const l = scnLine(sc.ai[k], k > 0 && scnPick(S, sc, k - 1)); return { zh:l.zh, py:l.py, en:l.en, tag:{ p:'Partly', l:'Lost it' }[S.srate[k]], pc:S.playing === 'sl' + k ? 'on' : '', play:() => this.say(l.zh, 'sl' + k) }; }),
        spHasLost:S.sdone && lost.length > 0, spNoLost:S.sdone && !lost.length && rated.length > 0
      });
      if (!q || q.done || !qs.length) return out;
      const it = qs[q.qi]; const ord = q.ord[q.qi]; const ok = q.checked && ord[q.pick] === 0;
      return Object.assign(out, { spInQ:true, spQStep:'Question ' + (q.qi + 1) + ' of ' + qs.length + ': what did she say?', spQzh:it.zh, spQpy:it.py, spQen:it.en,
        spQOptsCls:it.opts.every(o => [...String(o.zh)].length <= 4) ? 'two' : '',
        spQOpts:ord.map((oi, k) => ({ k:k + 1, zh:it.opts[oi].zh, py:it.opts[oi].py, pick:() => this.spQPick(k), cls:q.checked ? (oi === 0 ? 'right' : k === q.pick ? 'wrong' : '') : '' })),
        spQChecked:q.checked, spQCls:ok ? 'right' : 'wrong', spQVerdict:ok ? 'Right! She said:' : 'Not quite. The answer is ' + it.opts[0].zh + '. She said:',
        spQLines:it.line.map(i => sc.ai[i]), spQHear:this.spQHear, spQNext:this.spQNext, spQNextText:q.qi + 1 < qs.length ? 'Next question' : 'Finish' });
    };
    // the opening line of a script plays as soon as it opens (always called from a tap)
    sayOpen = (i) => { const sc = SCEN[i]; if (sc && sc.ai && sc.ai.length) this.say(sc.ai[0].zh, 'ai0'); };
    resetSpeak = () => { this.setState({ sturn:0, sdone:false, srate:{}, sline:{}, spk:null, sq:null }); this.sayOpen(this.state.sidx); };
    pickScenario = (i) => { this.setState({ sidx:i, sturn:0, sdone:false, srate:{}, sline:{}, spk:null, sq:null, sview:'chat' }); this.sayOpen(i); try { window.scrollTo(0, 0); } catch (e) {} };
    // Good day / Bad day: the same place, the other version (from the start)
    pickDay = (bad) => { const sc = SCEN[this.state.sidx] || NO_SC; const base = sc.bad ? SCEN_AT[sc.bad] : this.state.sidx; const i = bad ? BAD_OF[SCEN[base].id] : base; if (i === undefined || i === this.state.sidx) return; this.pickScenario(i); };
    spBack = () => { this.setState({ sview:'pick' }); try { window.scrollTo(0, 0); } catch (e) {} };

    // ----- Say it for real (S1, Play a Part) and Take a role (S2, Talk > Listening > Dialogues), 4 Dec -----
    // Your line shows as English only. You say it, a recogniser writes down what it heard (Qwen through the shared AI or your own key,
    // else the browser's), and speakcheck.js compares that with the line (and with the other line on a turn with a choice).
    // Hints: pinyin, then the whole line. State spk = { k (which line), st: idle|rec|busy|done|nomic, hint 0-2, tries, heard, v, segs, i, err }.
    // Results per line: sline[turn] (scene) or role.res[line] = { v: right|close|miss|skip, h: a hint was used }.
    spkCtx = (S) => {
      S = S || this.state;
      if (S.screen === 'speak' && !S.aiMode && S.sview !== 'pick' && HAS_SCRIPTS) {
        const sc = SCEN[S.sidx] || NO_SC; const turns = sc.you.length;
        if (S.sdone || S.sq || S.sturn >= turns || S.srate[S.sturn] === undefined) return null;
        const you = sc.you[S.sturn]; const her = sc.ai[S.sturn] ? scnLine(sc.ai[S.sturn], scnPick(S, sc, S.sturn - 1)) : null;
        return { k:'s:' + sc.id + ':' + S.sturn, kind:'scene', targets:you.alt ? [scnLine(you, false), scnLine(you, true)] : [you], choice:!!you.alt, prev:her ? her.zh : '' };
      }
      if (S.screen === 'review' && S.rq.length && isSsay(S.rq[0]) && !S.rcomplete) {   // S4: a Say the sentence card in Review
        const q = this.quizQs[0]; if (!q || q.type !== 'ssay' || q.rit !== S.rq[0]) return null;
        return { k:'v:' + S.rq[0] + ':' + S.rstep, kind:'rsay', targets:[q.ssay], choice:false, need:ssayWord(S.rq[0]) };
      }
      if (S.screen === 'plesson' && S.pl && !S.pl.done) {   // H4: say a new word once on its Path card (no grade, Next is always there)
        const st = S.pl.steps[S.pl.i]; if (!st || st.t !== 'meet') return null;
        const w = BANK[st.zh]; return { k:'w:' + S.pl.id + ':' + S.pl.i, kind:'pword', targets:[{ zh:st.zh, py:(w && w.py) || st.py || '', en:(w && w.en) || st.en || '' }], choice:false, prev:'' };
      }
      if (S.screen === 'listen' && S.lmode === 'psg' && S.role && S.role.me && !S.role.done) {
        const p = PSG_BY[S.role.id]; const l = p && p.lines[S.role.i]; if (!l || l.s !== S.role.me) return null;
        const pl = S.role.i > 0 ? p.lines[S.role.i - 1] : null;
        return { k:'r:' + p.id + ':' + S.role.me + ':' + S.role.i, kind:'role', targets:[l], choice:false, prev:pl && pl.s !== S.role.me ? pl.zh : '' };
      }
      return null;
    };
    spkNow = (ctx) => { const sp = this.state.spk; return sp && ctx && sp.k === ctx.k ? sp : { k:ctx ? ctx.k : '', st:'idle', hint:0, tries:0, heard:'', v:'', segs:[], i:0, err:'' }; };
    spkPut = (ctx, patch) => { if (!ctx) return; this.setState({ spk:Object.assign({}, this.spkNow(ctx), patch) }); };
    spkHint = () => { const ctx = this.spkCtx(); if (!ctx) return; const sp = this.spkNow(ctx); if (sp.st === 'done' || sp.hint >= 2) return; this.spkPut(ctx, { hint:sp.hint + 1 }); };
    spkJudge = async (ctx, text) => {
      if (!ctx || (!window.ShanluSpeak && ctx.kind !== 'pword')) return;
      const r = ctx.kind === 'pword' ? pwJudge(text, ctx.targets[0].zh, ctx.targets[0].py) : window.ShanluSpeak.best(text, ctx.targets.map(t => t.zh));
      const sp = this.spkNow(ctx);
      let out = { v:r.v, segs:r.segs, i:r.i, ai:null, aiErr:'' };
      if (ctx.kind !== 'pword' && r.v !== 'right' && r.heard && (aiReadyNow() || typeof window.SHANLU_SAYAI_FAKE === 'function')) {   // not word for word: ask the AI whether it is right anyway
        this.spkPut(ctx, { st:'busy', heard:r.heard, err:'' });
        try {
          const a = await sayAiCheck(ctx, r.heard);
          if (this.spkNow(ctx).k !== ctx.k) return;
          const li = ctx.targets.length > 1 ? a.line - 1 : 0;
          if (a.verdict === 'pass') out = { v:'right', segs:[{ t:ctx.targets[li].zh, miss:false }], i:li, ai:{ v:'pass', why:a.reason } };
          else if (a.verdict === 'close' && r.v === 'miss') out = Object.assign(out, { v:'close', ai:{ v:'close', why:a.reason } });
          else out.ai = { v:a.verdict, why:a.reason };
        } catch (e) { if (this.spkNow(ctx).k !== ctx.k) return; out.aiErr = 'The AI could not check it (' + ((e && e.message) || 'an error') + '), so this is the word-for-word check only.'; }
      }
      this.spkPut(ctx, { st:'done', heard:r.heard, v:out.v, segs:out.segs, i:out.i, ai:out.ai, aiErr:out.aiErr, tries:sp.tries + 1, err:'' });
      const rv = out.v;
      if (rv === 'right' && sp.v !== 'right') dlogAdd(ctx.kind === 'pword' ? 'sayw' : 'say');   // H6: lines said right (once per line: not again on a retry after a right one), for the weekly recap
      if (ctx.kind === 'rsay' && !this.state.qchecked) {   // S4: the first try is the grade (Try again is practice): right good (hard with a hint), close hard, else again
        const S = this.state; const grade = rv === 'right' ? (sp.hint ? 'hard' : 'good') : rv === 'close' ? 'hard' : 'again';
        const g = this.rGrade(S.rq[0], grade, 'v'); g.rate = grade; this.rLast = g;
        this.setState({ qchecked:true, qcorrect:rv === 'right', qfeed:'' });
      }
      try { SFX.play(rv === 'right' ? 'ok' : 'bad'); } catch (e) {}
    };
    spkSay = () => {
      const ctx = this.spkCtx(); if (!ctx) return;
      const sp = this.spkNow(ctx);
      if (sp.st === 'rec') { if (this.spkStopRec) this.spkStopRec(true); return; }
      if (sp.st === 'busy') return;
      this.ttsUnlock(); this.stopNative();
      const fake = window.SHANLU_SPK_FAKE;   // tests: what the "recogniser" hears (a string, or a function of the line)
      if (fake != null) { this.spkJudge(ctx, typeof fake === 'function' ? fake(ctx) : String(fake)); return; }
      if (aliUsable()) { this.spkRecord(ctx); return; }
      const SR = window.webkitSpeechRecognition || window.SpeechRecognition;
      if (!SR) { this.spkPut(ctx, { st:'nomic', hint:2 }); return; }
      try {
        this.micPrep(); const r = new SR(); this.spkRecog = r; let said = '', ended = false, dropped = false;
        r.lang = 'zh-CN'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
        let silence = null; const cap = setTimeout(() => { try { r.stop(); } catch (e) {} }, 20000);
        r.onresult = (e) => { let t = ''; for (let i = 0; i < e.results.length; i++) if (e.results[i][0]) t += e.results[i][0].transcript; said = t; clearTimeout(silence); const pm = micPause(); if (pm) silence = setTimeout(() => { try { r.stop(); } catch (er) {} }, pm); };
        r.onerror = (ev) => { const err = ev && ev.error; if (err !== 'no-speech' && err !== 'aborted') { ended = true; this.spkPut(ctx, { st:'idle', err:'The microphone did not work. Check the browser permission for this site.' }); } };
        r.onend = () => { clearTimeout(silence); clearTimeout(cap); if (dropped) return; this.spkRecog = null; this.spkStopRec = null; if (ended) return; ended = true;
          if (this.spkNow(ctx).k !== ctx.k) return;
          if (!said.trim()) { this.spkPut(ctx, { st:'idle', err:'I did not hear anything. Tap Say it and try again.' }); return; }
          this.spkJudge(ctx, said); };
        this.spkStopRec = (why) => {
          if (why !== 'drop') { try { r.stop(); } catch (e) {} return; }
          dropped = true; ended = true; clearTimeout(silence); clearTimeout(cap); try { r.abort(); } catch (e) {}   // Start over: this take is thrown away
          if (this.spkRecog === r) this.spkRecog = null; this.spkStopRec = null; this.spkPut(ctx, { st:'idle', err:'' });
        };
        this.spkPut(ctx, { st:'rec', err:'' });
        r.start();
      } catch (e) { this.spkPut(ctx, { st:'idle', err:'The microphone could not start.' }); }
    };
    // a recording for Qwen's recogniser (the shared AI, or your own Alibaba key): stops by itself after a pause once you have spoken, or on a tap
    spkRecord = async (ctx) => {
      let stream;
      try { this.micPrep(); stream = await getMic(true); }
      catch (e) { this.spkPut(ctx, { st:'idle', err:'The microphone is blocked. Allow microphone access for this site in the browser.' }); return; }
      let actx = null, node = null;
      const release = () => { try { stream.getTracks().forEach(t => t.stop()); } catch (e) {} try { if (node) node.disconnect(); } catch (e) {} try { if (actx) actx.close(); } catch (e) {} };
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        actx = new AC(); if (actx.resume) { try { await actx.resume(); } catch (e) {} }
        const rate = actx.sampleRate;
        const srcNode = actx.createMediaStreamSource(stream);
        const an = actx.createAnalyser(); an.fftSize = 1024; srcNode.connect(an);
        const buf = new Float32Array(an.fftSize);
        const parts = []; let total = 0;
        node = actx.createScriptProcessor(4096, 1, 1);
        node.onaudioprocess = (e) => { const d = e.inputBuffer.getChannelData(0); parts.push(new Float32Array(d)); total += d.length; };
        const mute = actx.createGain(); mute.gain.value = 0;
        srcNode.connect(node); node.connect(mute); mute.connect(actx.destination);
        let heard = false, stopped = false, live = false, lastVoice = Date.now(); const t0 = Date.now();
        const finish = async (byHand) => {
          const pcm = new Float32Array(total); let o = 0; parts.forEach(p => { pcm.set(p, o); o += p.length; });
          release(); this.spkStopRec = null;
          if (this.spkNow(ctx).k !== ctx.k) return;   // moved on while recording
          if ((!heard && !byHand) || total < rate * 0.2) { this.spkPut(ctx, { st:'idle', err:'I did not hear anything. Check your microphone, then tap Say it again.' }); return; }
          this.spkPut(ctx, { st:'busy', err:'' });
          try {
            const text = await aliTranscribe(wavBase64(to16k(asrTrim(pcm, rate), rate), 16000));
            if (this.spkNow(ctx).k !== ctx.k) return;
            if (!text) { this.spkPut(ctx, { st:'idle', err:'I could not make out any words. Try again a little closer to the microphone.' }); return; }
            this.spkJudge(ctx, text);
          } catch (e) { this.spkPut(ctx, { st:'idle', err:(e && e.message) || 'The recording could not be checked.' }); }
        };
        const stop = (byHand) => {
          if (stopped) return; stopped = true; clearInterval(timer);
          if (byHand === 'drop') { release(); this.spkStopRec = null; this.spkPut(ctx, { st:'idle', err:'' }); return; }   // Start over: nothing is checked
          finish(byHand);
        };
        const timer = setInterval(() => {
          an.getFloatTimeDomainData(buf); let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const now = Date.now();
          if (Math.sqrt(sum / buf.length) > 0.02) { heard = true; lastVoice = now; }
          if (sum > 0) live = true; else if (!live && now - t0 > 1500) { stop('drop'); this.spkPut(ctx, { st:'idle', err:DEAD_MIC }); return; }   // only digital zeros: a dead microphone
          const pm = micPause();
          if ((pm && heard && now - lastVoice > pm) || now - t0 > 30000 || (!heard && now - t0 > 10000 && pm)) stop(false);
        }, 100);
        this.spkStopRec = stop;
        this.spkPut(ctx, { st:'rec', err:'' });
      } catch (e) { release(); this.spkPut(ctx, { st:'idle', err:'The microphone could not start.' }); }
    };
    spkRedo = () => {   // Start over (21 Dec): throw this take away and record again at once
      const ctx = this.spkCtx(); if (!ctx || this.spkNow(ctx).st !== 'rec' || !this.spkStopRec) return;
      this.spkStopRec('drop'); this.spkSay();
    };
    spkHear = () => {   // the line as it should sound
      const ctx = this.spkCtx(); if (!ctx) return; const sp = this.spkNow(ctx); const t = ctx.targets[sp.i] || ctx.targets[0];
      this.ttsUnlock();
      if (ctx.kind === 'role') { const p = PSG_BY[this.state.role.id]; this.speakLines(this.psgLines(p, this.state.role.i), 'spkh', 1); }
      else this.say(t.zh, 'spkh');
    };
    // done with this line (said, or skipped): note how it went and move on
    spkNext = (skip) => {
      const ctx = this.spkCtx(); if (!ctx) return; const sp = this.spkNow(ctx);
      if (sp.st === 'rec' || sp.st === 'busy') return;
      if (!skip && sp.st !== 'done' && sp.st !== 'nomic') return;
      const res = { v:skip || sp.st === 'nomic' ? 'skip' : sp.v, h:sp.hint > 0 };
      const pick = skip || sp.st === 'nomic' ? 0 : sp.i;
      if (ctx.kind === 'scene') {
        const S = this.state; this.setState({ sline:Object.assign({}, S.sline, { [S.sturn]:res }), spk:null });
        this.sayIt(pick === 1);
      } else {
        const R = this.state.role; this.setState({ spk:null, role:Object.assign({}, R, { res:Object.assign({}, R.res, { [R.i]:res }) }) });
        this.roleAdvance(R.i + 1);
      }
    };
    spkSkip = () => this.spkNext(true);
    // coins for lines said: 3 right (2 with a hint), 1 close
    spkCoins = (rs) => rs.reduce((a, r) => a + (r.v === 'right' ? (r.h ? 2 : 3) : r.v === 'close' ? 1 : 0), 0);
    spkVals = (S) => {
      const ctx = this.spkCtx(S);
      if (!ctx) return { spkOn:false, spkCues:[], spkSegs:[], spkDone:false, spkNoMic:false };
      const sp = this.spkNow(ctx); const done = sp.st === 'done', nomic = sp.st === 'nomic';
      const showPy = S.screen === 'speak' ? S.spy : true;
      const cues = ctx.targets.map((t, i) => {
        const mine = (done || nomic) && i === sp.i, other = (done || nomic) && ctx.choice && i !== sp.i;
        return { en:t.en, py:t.py, zh:t.zh, cls:other ? 'off' : mine ? 'mine' : '', k:ctx.choice ? String.fromCharCode(65 + i) : '', hasK:ctx.choice,
          showPy:!other && (sp.hint >= 1 || nomic || (done && mine && showPy)) && !(done && mine), showZh:!other && (sp.hint >= 2 || nomic) && !(done && mine) };
      });
      const right = done && sp.v === 'right', slip = right && sp.segs.some(g => g.miss);
      const t = ctx.targets[sp.i] || ctx.targets[0];
      return {
        spkOn:true, spkKick:ctx.choice ? 'Your turn: say one of these in Chinese' : 'Your turn: say this in Chinese', spkCues:cues,
        spkDone:done, spkNotDone:!done, spkNoMic:nomic, spkRec:sp.st === 'rec', spkBusy:sp.st === 'busy',
        spkResCls:done ? (right ? 'right' : sp.v === 'close' ? 'close' : 'wrong') : '',
        spkVerdict:!done ? '' : sp.ai && sp.ai.v === 'pass' ? 'Right! You said it a different way.' : right ? (slip ? 'Right, nearly word for word.' : 'Right!') : sp.v === 'close' ? 'Close. The marked part was missing or different.' : 'Not quite. The marked part was missing or different.',
        spkHasWhy:done && !!((sp.ai && sp.ai.why) || sp.aiErr), spkWhy:sp.aiErr || (sp.ai && sp.ai.why ? 'AI: ' + sp.ai.why : ''),
        spkHeard:sp.heard, spkSegs:sp.segs.map(g => ({ t:g.t, cls:g.miss ? 'miss' : '' })), spkPy:t.py, spkEn:t.en, spkShowEn:ctx.choice,
        spkSayText:sp.st === 'rec' ? 'Listening… tap when done' : sp.st === 'busy' ? 'Checking…' : done ? 'Try again' : sp.tries ? 'Say it again' : 'Say it',
        spkSayCls:(sp.st === 'rec' ? 'rec ' : '') + (done ? '' : 'pri'), spkCanSay:!nomic,
        spkHasHint:!done && !nomic && sp.hint < 2, spkShowSkip:!done && !nomic && sp.st !== 'rec' && sp.st !== 'busy', spkCanNext:done || nomic, spkHintText:sp.hint === 0 ? 'Show pinyin' : 'Show the line',
        spkErr:sp.err, spkHasErr:!!sp.err, spkSay:this.spkSay, spkRedo:this.spkRedo, spkHint:this.spkHint, spkHear:this.spkHear, spkNext:() => this.spkNext(false), spkSkip:this.spkSkip,
        spkNextCls:done && right ? 'pri' : '', spkNoMicText:'This browser cannot listen. Say the line out loud, compare it with the line above, then go on.'
      };
    };

    // ----- P2 Fluency sprint (see SPRINT_TOPICS) -----
    sprFresh = (keepTopic, avoid) => {
      const runs = ((prefGet('sprint', {}) || {}).runs) || [];
      const recent = runs.slice(-5).map(r => r.t);
      const fit = SPRINT_TOPICS.filter(t => t.lv <= TOPL && t.lv >= TOPL - 1);   // this level and the one below (28 Dec: "Your family" at HSK 3 was too basic)
      const pool = fit.filter(t => recent.indexOf(t.id) < 0 && t.id !== avoid);
      const L = pool.length ? pool : fit.filter(t => t.id !== avoid);
      const t = keepTopic || (L[Math.floor(Math.random() * L.length)] || SPRINT_TOPICS[0]).id;
      return { t, r:0, st:'idle', rounds:[], err:'', note:'', noteSt:'', left:SPRINT_SECS[0], gain:0, best:false };
    };
    // ----- the Speak row on Today (28 Dec) -----
    // What to say today, all in the learner's own words: a chapter role-play with goals, a timed talk, a chat with Mingming in a scene, one kind a day in turn.
    // Only this level and the one below. None of them is a Path stop. The day decides the kind, so it is the same on every device; plus = days ahead.
    // Without an AI there is only the timed talk and a scene done before (this level and the one below first).
    speakPick = (S, plus) => {
      const day = Math.floor(Date.parse(ymd(new Date()) + 'T12:00:00Z') / 86400000) + (plus || 0); const low = Math.max(1, TOPL - 1);
      const F = finAll(), cando = candoGet(); const units = [];
      for (let lv = TOPL; lv >= low; lv--) (lv < TOPL ? (PATH[lv] || {}).units || [] : PATH_U[lv] || []).slice().reverse().forEach(u => { if (F[u.id] && (lv < TOPL || (u.stops.length && u.stops.filter(st => stopState(S, st) === 'done').length * 2 >= u.stops.length))) units.push(u.id); });   // the newest first: units at least half walked, and every unit of the level below (it had to be passed)
      const u = units.find(id => !cando[id]) || units.slice().sort((a, b) => (cando[a].l || 0) - (cando[b].l || 0))[0];
      const kinds = [];
      if (S.aiOn && u) { const c = F[u].can.replace(/^I can /, '');
        kinds.push({ kind:'role', id:u, title:c.charAt(0).toUpperCase() + c.slice(1), meta:'Role-play in your own words, three goals · HSK ' + finLv(u) + ' · about 5 min', run:() => this.finOpen(u) }); }
      { const runs = ((prefGet('sprint', {}) || {}).runs) || []; const last = (id) => { for (let i = runs.length - 1; i >= 0; i--) if (runs[i].t === id) return i; return -1; };
        const t = SPRINT_TOPICS.filter(x => x.lv <= TOPL && x.lv >= low).sort((a, b) => last(a.id) - last(b.id) || b.lv - a.lv)[0] || SPRINT_TOPICS[0];
        kinds.push({ kind:'talk', id:t.id, title:t.en, meta:'Keep talking for 90, 60, then 45 seconds · about 5 min', run:() => { this.setState({ spr:this.sprFresh(t.id) }); this.go('sprint'); } }); }
      if (S.aiOn && u) { const lvOf = {}; Object.keys(STOP_BY).forEach(k => { const x = STOP_BY[k]; if (x.st.k === 's') lvOf[x.st.s] = x.lv; });
        const at = (lv) => SCEN.map((x, i) => ({ x, i })).filter(o => (lvOf[o.x.bad || o.x.id] || 0) === lv);
        const L = at(TOPL).length ? at(TOPL) : SCEN.map((x, i) => ({ x, i })); const o = L[Math.floor(day / 3) % L.length];   // the bad-day versions are settings too
        kinds.push({ kind:'chat', id:o.x.id, title:o.x.title, meta:'Chat with Mingming in your own words, 4 lines or more · about 5 min', run:() => { this.setState({ aiMode:true, aiPick:false, pstop:null, finEnd:false, finWon:null }); this.go('speak'); this.aiStart(o.i); } }); }
      if (!S.aiOn) { const done = SCEN_LIST.filter(o => sDone(S.sres, o.x.id)); const lvOf = (id) => { const k = Object.keys(STOP_BY).find(q => STOP_BY[q].st.k === 's' && STOP_BY[q].st.s === id); return k ? STOP_BY[k].lv : 0; };
        const near = done.filter(o => lvOf(o.x.id) >= low); const o = (near.length ? near : done).sort((a, b) => (Number(S.sres[a.x.id]) || 0) - (Number(S.sres[b.x.id]) || 0))[0];
        if (o) kinds.push({ kind:'scene', id:o.x.id, title:o.x.title, meta:'Play a Part again, say your lines out loud · about 5 min', run:() => { this.setState({ sidx:o.i, sturn:0, sdone:false, srate:{}, sline:{}, spk:null, sq:null, sview:'chat' }); this.go('speak'); this.sayOpen(o.i); } }); }
      return kinds[(day + SPEAK_TURN) % kinds.length];
    };
    sprNow = () => this.state.spr || this.sprFresh();
    sprPut = (patch) => this.setState({ spr:Object.assign({}, this.sprNow(), patch) });
    sprNewTopic = () => { const p = this.sprNow(); if (p.st !== 'idle' || p.r > 0) return; this.setState({ spr:this.sprFresh(null, p.t) }); };
    sprAgain = (same) => { const p = this.sprNow(); this.setState({ spr:same ? this.sprFresh(p.t) : this.sprFresh(null, p.t) }); };
    sprDone = () => { if (this.sprEnd) this.sprEnd(); };   // a tap: end the round early (the time so far counts)
    sprAbort = () => { if (this.sprKill) this.sprKill(); };
    sprStart = () => {
      const p = this.sprNow(); if (p.st !== 'idle' || p.r >= sprMax(p)) return;
      this.ttsUnlock(); this.stopNative();
      const secs = sprSecs(p, p.r);
      const fake = window.SHANLU_SPRINT_FAKE;   // tests: what the recogniser writes down for round r
      if (fake != null) { this.sprPut({ st:'rec', left:secs, err:'' }); this.sprEnd = () => { this.sprEnd = null; this.sprGot(typeof fake === 'function' ? fake(p.r) : String(fake), window.SHANLU_SPRINT_SECS || secs); }; this.sprKill = () => { this.sprEnd = null; this.sprPut({ st:'idle' }); }; return; }
      if (aliUsable()) { this.sprRecord(secs); return; }
      if (window.webkitSpeechRecognition || window.SpeechRecognition) { this.sprRecog(secs); return; }
      this.sprPut({ err:'This browser cannot listen, so the sprint cannot count your words here. Try Chrome or Safari, or turn on the shared AI.' });
    };
    // the round's clock: ticks the time left and ends the round when it runs out
    sprClock = (secs, end) => {
      const t0 = Date.now();
      const timer = setInterval(() => { const left = secs - (Date.now() - t0) / 1000; if (left <= 0) { clearInterval(timer); end(secs); } else this.sprPut({ left }); }, 250);
      return { stop:() => clearInterval(timer), took:() => Math.min(secs, (Date.now() - t0) / 1000) };
    };
    sprRecord = async (secs) => {
      let stream;
      try { this.micPrep(); stream = await getMic(true); }
      catch (e) { this.sprPut({ err:'The microphone is blocked. Allow microphone access for this site in the browser.' }); return; }
      let actx = null, node = null, done = false;
      const release = () => { try { stream.getTracks().forEach(t => t.stop()); } catch (e) {} try { if (node) node.disconnect(); } catch (e) {} try { if (actx) actx.close(); } catch (e) {} };
      try {
        const AC = window.AudioContext || window.webkitAudioContext; actx = new AC(); if (actx.resume) { try { await actx.resume(); } catch (e) {} }
        const rate = actx.sampleRate; const src = actx.createMediaStreamSource(stream);
        const parts = []; let total = 0;
        node = actx.createScriptProcessor(4096, 1, 1);
        node.onaudioprocess = (e) => { const d = e.inputBuffer.getChannelData(0); parts.push(new Float32Array(d)); total += d.length; };
        const mute = actx.createGain(); mute.gain.value = 0; src.connect(node); node.connect(mute); mute.connect(actx.destination);
        const finish = async (took) => {
          if (done) return; done = true; clk.stop(); this.sprEnd = null; this.sprKill = null;
          const pcm = new Float32Array(total); let o = 0; parts.forEach(x => { pcm.set(x, o); o += x.length; }); release();
          this.sprPut({ st:'busy', left:0 });
          try {
            const p16 = to16k(pcm, rate); const texts = [];
            for (const c of window.ShanluSpeak.cuts(p16, 16000, 25, 17)) { if (c[1] - c[0] < 16000 * 0.5) continue; texts.push(await aliTranscribe(wavBase64(p16.subarray(c[0], c[1]), 16000))); }
            this.sprGot(texts.join(''), took);
          } catch (e) { this.sprPut({ st:'idle', err:'The recording could not be written down (' + ((e && e.message) || 'an error') + '). Try the round again.' }); }
        };
        const clk = this.sprClock(secs, finish);
        this.sprEnd = () => finish(clk.took());
        this.sprKill = () => { if (done) return; done = true; clk.stop(); release(); this.sprEnd = null; this.sprKill = null; this.sprPut({ st:'idle', left:secs }); };
        this.sprPut({ st:'rec', left:secs, err:'' });
      } catch (e) { release(); this.sprPut({ st:'idle', err:'The microphone could not start.' }); }
    };
    // no Qwen: the browser's recogniser listens for the whole round (it is restarted if it stops at a pause)
    sprRecog = (secs) => {
      const SR = window.webkitSpeechRecognition || window.SpeechRecognition;
      let said = '', live = '', done = false, r = null;
      const mk = () => {
        this.micPrep(); r = new SR(); r.lang = 'zh-CN'; r.continuous = true; r.interimResults = true;
        r.onresult = (e) => { live = ''; for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) said += e.results[i][0].transcript; else live += e.results[i][0].transcript; } };
        r.onerror = (ev) => { if (ev && (ev.error === 'not-allowed' || ev.error === 'service-not-allowed')) { kill(); this.sprPut({ err:'The microphone is blocked. Allow microphone access for this site in the browser.' }); } };
        r.onend = () => { if (!done) { try { mk(); r.start(); } catch (e) {} } };
      };
      const finish = (took) => { if (done) return; done = true; clk.stop(); this.sprEnd = null; this.sprKill = null; try { r.stop(); } catch (e) {} setTimeout(() => this.sprGot(said + live, took), 700); };
      const kill = () => { if (done) return; done = true; clk.stop(); this.sprEnd = null; this.sprKill = null; try { r.abort(); } catch (e) {} this.sprPut({ st:'idle', left:secs }); };
      const clk = this.sprClock(secs, finish);
      this.sprEnd = () => finish(clk.took()); this.sprKill = kill;
      try { mk(); r.start(); this.sprPut({ st:'rec', left:secs, err:'' }); } catch (e) { kill(); this.sprPut({ err:'The microphone could not start.' }); }
    };
    sprGot = (text, took) => {
      const p = this.sprNow(); const c = window.ShanluSpeak.counts(text);
      if (!c.chars) { this.sprPut({ st:'idle', left:sprSecs(p, p.r), err:'I could not make out any Chinese in that round. Try it again.' }); return; }
      const secs = Math.max(5, took);
      const round = { secs:Math.round(secs), chars:c.chars, words:c.words, cpm:Math.round(c.chars / secs * 60), text:String(text || '').trim() };
      const r = p.r + 1, last = r >= sprMax(p); const gain = 5 + (r === 3 ? 5 : 0);
      const S = this.state;
      this.setState({ spr:Object.assign({}, p, { rounds:p.rounds.concat([round]), r, st:last ? 'done' : 'idle', left:last ? 0 : sprSecs(p, r), gain:p.gain + gain, err:'' }), xp:S.xp + gain, dayXp:S.dayXp + gain, spokeToday:true });   // a sprint round is speaking (H3)
      if (last && !p.fin) this.sprFinish();   // a warm-up is not a sprint run (one round), so it is not in the history
    };
    sprFinish = () => {
      const p = this.sprNow(); const t = SPRINT_TOPICS.find(x => x.id === p.t) || SPRINT_TOPICS[0];
      const h = Object.assign({ runs:[], best:0 }, prefGet('sprint', {}) || {});
      const top = Math.max.apply(null, p.rounds.map(x => x.cpm));
      const runs = (h.runs || []).concat([{ d:ymd(new Date()), t:p.t, c:p.rounds.map(x => x.cpm), w:p.rounds.map(x => x.words) }]).slice(-60);
      const isBest = top > (h.best || 0) && (h.runs || []).length > 0;
      prefSet('sprint', { runs, best:Math.max(h.best || 0, top) });
      this.sprPut({ best:isBest });
      if (!(aiReadyNow() || typeof window.SHANLU_SPRINT_NOTE === 'function')) return;
      this.sprPut({ noteSt:'busy' });
      const ask = typeof window.SHANLU_SPRINT_NOTE === 'function' ? Promise.resolve(window.SHANLU_SPRINT_NOTE(t.en, p.rounds.map(x => x.text))) : sprintNoteAI(t.en, p.rounds.map(x => x.text));
      ask.then(note => { if ((this.state.spr || {}).t === p.t && this.state.spr.r >= 3) this.sprPut({ note:note || '', noteSt:'done' }); })
        .catch(e => { if ((this.state.spr || {}).r >= 3) this.sprPut({ noteSt:'err', note:'' }); });
    };
    // ---- P1 the can-do book (screen cando): every unit's stamp, by level; a finale above the page's level opens that level first ----
    finPlay = (uid) => {
      const lv = finLv(uid);
      if (lv <= TOPL) { this.finOpen(uid); return; }
      try { localStorage.setItem('shanlu-open', 'fin:' + uid); } catch (e) {}
      this.switchLevel(lv);
    };
    // Spoken coverage (25 Dec): of the words people say in film and TV (SUBTLEX-CH, data/coverage.js, loaded when the book opens), the share you would
    // likely get right today, by ear (hear side) and by reading (see side). Each card counts as often as it is heard, times its recall chance on that
    // side (retr); a common word made of cards (一个) counts as the product of its parts. A side never started counts 0, so a word not yet checked
    // by ear adds nothing by ear. Worked out at most once an hour for the same words (covRes).
    covCalc = (S) => {
      const C = window.SHANLU_COVERAGE; if (!C || !C.w) return null;
      const hr = Math.floor(Date.now() / 36e5);
      if (this.covRes && this.covWs === S.ws && this.covHr === hr) return this.covRes;
      let ws = S.ws; try { ws = Object.assign({}, readSplit().ws, S.ws); } catch (e) {}
      const memo = {};
      const pr = (z, k) => { const c = z + '\u0001' + k; if (memo[c] === undefined) { const d = ws[z] && ws[z][k]; memo[c] = d && d.s > 0 ? retr(d) : 0; } return memo[c]; };
      let ear = 0, read = 0; const gaps = [];
      Object.keys(C.w).forEach(z => {
        const n = C.w[z]; ear += n * pr(z, 'hear'); read += n * pr(z, 'see');
        if (gaps.length < 8 && pr(z, 'see') > 0 && !(ws[z].hear && ws[z].hear.s > 0)) gaps.push(z);   // C.w runs from the most heard down
      });
      (C.c || []).forEach(r => { let e = r[0], g = r[0]; for (let i = 1; i < r.length; i++) { e *= pr(r[i], 'hear'); g *= pr(r[i], 'see'); } ear += e; read += g; });
      this.covWs = S.ws; this.covHr = hr;
      this.covRes = { ear:ear / C.total, read:read / C.total, ceil:(C.ceil || {})['6'] || 0, gaps };
      return this.covRes;
    };
    covVals = (S) => {
      if (!window.SHANLU_COVERAGE && !this.covLoading && !(Date.now() - (this.covFail || 0) < 6e4) && window.ShanluData && window.ShanluData.load) {   // a failed load waits a minute
        this.covLoading = true;
        setTimeout(() => window.ShanluData.load(['data/coverage.js'], (ok) => { this.covLoading = false; if (!ok) this.covFail = Date.now(); this.setState({ vtick:(this.state.vtick || 0) + 1 }); }), 0);
      }
      const r = this.covCalc(S); const pc = (x) => Math.round(100 * x) + '%';
      if (!r) return { covOn:false, covGaps:[], covGapsOn:false };
      return { covOn:true, covEar:pc(r.ear), covRead:pc(r.read), covCeil:pc(r.ceil), covEarW:'width:' + (100 * r.ear).toFixed(1) + '%', covReadW:'width:' + (100 * r.read).toFixed(1) + '%',
        covCeilL:'left:' + (100 * r.ceil).toFixed(1) + '%', covGaps:r.gaps.map(z => ({ zh:z })), covGapsOn:r.gaps.length > 0,
        covAria:'Everyday spoken Chinese: ' + pc(r.ear) + ' by ear, ' + pc(r.read) + ' by reading. Every HSK 1 to 6 word known would be about ' + pc(r.ceil) + '.' };
    };
    cdVals = (S) => {
      if (S.screen !== 'cando') return { isCando:false, cdTabs:[], cdCells:[], cdUnlocked:[] };
      const F = finAll(); const got = candoGet(); const open = (LVL.unlockedLevels ? LVL.unlockedLevels() : [1]);
      const lvs = [1, 2, 3, 4, 5, 6].filter(n => (PATH[n] || {}).units);
      const lv = lvs.indexOf(S.cdLv) >= 0 ? S.cdLv : (lvs.indexOf(TOPL) >= 0 ? TOPL : lvs[0] || 1);
      const ids = (n) => ((PATH[n] || {}).units || []).map(u => u.id).filter(id => F[id]);
      const total = lvs.reduce((a, n) => a + ids(n).length, 0), have = lvs.reduce((a, n) => a + ids(n).filter(id => got[id]).length, 0);
      const units = (PATH[lv] || {}).units || []; const isOpen = open.indexOf(lv) >= 0;
      const cells = units.filter(u => F[u.id]).map((u, i) => {
        const f = F[u.id], g = got[u.id];
        return { id:u.id, glyph:f.g, can:f.can, n:'Unit ' + (units.indexOf(u) + 1), got:!!g, not:!g, cls:(g ? 'got' : '') + (S.cdSel === u.id ? ' sel' : ''), tilt:g ? 'transform:rotate(' + cdTilt(u.id) + 'deg)' : '',
          top:g ? 'HSK ' + lv + ' · UNIT ' + (units.indexOf(u) + 1) : '', date:g ? cdDate(g.t) : '', aria:f.can + (g ? ', stamped ' + cdDate(g.t) : ', not stamped yet'), pick:() => this.setState({ cdSel:u.id }) };
      });
      const sel = S.cdSel && F[S.cdSel] && finLv(S.cdSel) === lv ? S.cdSel : null; const sf = sel ? F[sel] : null, sg = sel ? got[sel] : null, sh = sel ? finUnitOf(sel) : null;
      const lvHave = ids(lv).filter(id => got[id]).length, lvAll = ids(lv).length;
      return {
        ...this.covVals(S),
        isCando:true, cdLvCls:'cd-l' + lv, cdHave:String(have), cdTotal:String(total), cdLine:have === 0 ? 'Finish a Path unit, then play its finale to earn the first stamp.' : have === total ? 'Every can-do in the course. 了不起!' : have + ' of ' + total + ' can-dos stamped across the course',
        cdBar:'width:' + (total ? Math.round(have / total * 100) : 0) + '%',
        cdTabs:lvs.map(n => { const h = ids(n).filter(id => got[id]).length; return { label:'HSK ' + n, n:h + '/' + ids(n).length, cls:(n === lv ? 'on' : '') + ' cd-l' + n + (open.indexOf(n) < 0 ? ' locked' : ''), on:n === lv ? 'true' : 'false', fn:() => this.setState({ cdLv:n, cdSel:null }) }; }),
        cdLvHead:'HSK ' + lv + ' · ' + lvHave + ' of ' + lvAll, cdLvSub:isOpen ? (lvHave === lvAll ? 'Every page of this level is stamped.' : 'Tap a stamp to see its role-play.') : 'HSK ' + lv + ' opens after the HSK ' + (lv - 1) + ' exam.',
        cdCells:cells,
        cdSheet:!!sf, cdSheetCls:'cd-l' + lv + (sg ? ' got' : ''), cdSheetGlyph:sf ? sf.g : '', cdSheetCan:sf ? sf.can : '', cdSheetTilt:sel ? 'transform:rotate(' + cdTilt(sel) + 'deg)' : '',
        cdSheetTop:sel ? 'HSK ' + lv + ' · UNIT ' + (sh ? sh.i + 1 : '') : '', cdSheetDate:sg ? cdDate(sg.t) : '', cdSheetGot:!!sg, cdSheetNot:!sg,
        cdSheetKick:sh ? 'Unit ' + (sh.i + 1) + ' · ' + sh.u.title : '', cdSheetSit:sf ? sf.sit : '', cdSheetGoals:sf ? sf.goals.map(t => ({ t })) : [],
        cdSheetMeta:sg ? 'Stamped ' + cdDate(sg.t) + ((sg.n || 1) > 1 ? ' · passed ' + sg.n + ' times' : '') : 'Not stamped yet',
        cdSheetCan2:isOpen, cdSheetBtn:sg ? 'Play it again' : 'Play the finale', cdSheetGo:() => sel && this.finPlay(sel), cdSheetWarm:isOpen && lv <= TOPL, cdSheetWarmGo:() => sel && this.finWarm(sel), cdSheetClose:() => this.setState({ cdSel:null }),
        cdSheetLocked:!isOpen
      };
    };
    finWarm = (uid) => {
      if (!finAll()[uid]) return;
      this.setState({ pstop:null, cdSel:null });
      this.go('sprint');
      this.setState({ spr:Object.assign(this.sprFresh(), { fin:uid, t:'fin:' + uid, left:FIN_WARM_SECS }) });
      try { window.scrollTo(0, 0); } catch (e) {}
    };
    finFromWarm = () => { const p = this.state.spr; if (p && p.fin) { const uid = p.fin; this.setState({ spr:null }); this.finOpen(uid); } };
    sprVals = (S) => {
      if (S.screen !== 'sprint') return { isSprint:false, sprIdeas:[], sprRounds:[] };
      const p = S.spr || this.sprFresh(); const ff = p.fin ? finAll()[p.fin] : null; const warm = !!ff;
      const t = warm ? { en:ff.can, ideas:ff.goals } : SPRINT_TOPICS.find(x => x.id === p.t) || SPRINT_TOPICS[0];
      const done = p.r >= sprMax(p); const secs = sprSecs(p, p.r);
      const C = 2 * Math.PI * 44; const left = p.st === 'rec' ? Math.max(0, p.left) : secs;
      const h = prefGet('sprint', {}) || {}; const runs = (h.runs || []).slice(-20);
      const tops = runs.map(r => Math.max.apply(null, r.c));
      const hi = Math.max(60, Math.max.apply(null, tops.concat([0])) * 1.15);
      const pts = tops.map((v, i) => [10 + (tops.length > 1 ? i * 300 / (tops.length - 1) : 150), 110 - v / hi * 100]);
      const path = pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('');
      const growth = p.rounds.length >= 2 ? p.rounds[p.rounds.length - 1].cpm - p.rounds[0].cpm : 0;
      return {
        isSprint:true, sprTopic:t.en, sprIdeas:t.ideas.map(x => ({ t:x })), sprKick:warm ? (done ? 'Finale warm-up · done' : 'Finale warm-up · ' + secs + ' seconds') : done ? 'Fluency sprint · done' : 'Fluency sprint · round ' + (p.r + 1) + ' of 3 · ' + secs + ' seconds',
        sprWarm:warm, sprNotWarm:!warm, sprWarmCls:warm ? 'warm cd-l' + finLv(p.fin) : '', sprWarmSit:warm ? ff.sit : '', sprWarmGo:this.finFromWarm, sprWarmAgain:() => this.finWarm(p.fin),
        sprNotDone:!done, sprIdle:!done && p.st === 'idle', sprRec:p.st === 'rec', sprRecCls:p.st === 'rec' ? 'on' : '', sprBusy:p.st === 'busy', sprDoneAll:done, sprCanNew:!warm && p.r === 0 && p.st === 'idle',
        sprLeft:String(Math.ceil(left)), sprDash:C.toFixed(1), sprOff:(C * (1 - left / secs)).toFixed(1), sprStartText:'Start round ' + (p.r + 1),
        sprTip:warm ? 'Get ready for the role-play: for one minute, say anything you could use there. Use the goals as ideas. Simple is fine, just keep talking.' : p.r === 0 ? 'Talk about the topic for the whole time. Keep going even when it is not perfect: pauses and simple words are fine.' : 'Same topic again, in less time. Say the same things, faster and smoother.',
        sprRounds:p.rounds.map((x, i) => ({ head:'Round ' + (i + 1) + ' · ' + x.secs + ' s', cpm:x.cpm + ' characters a minute', words:x.words + ' different words', text:x.text })),
        sprHasRounds:p.rounds.length > 0,
        sprSum:warm ? (done ? 'Warmed up: ' + (p.rounds[0] ? p.rounds[0].cpm + ' characters a minute. ' : '') + '+' + p.gain + ' coins. Now use it with Mingming.' : '') : done ? (growth > 0 ? 'You got ' + growth + ' characters a minute faster from round 1 to round 3.' : 'Round 3 was not faster than round 1 this time. That happens; it gets easier with the same topic.') + ' +' + p.gain + ' coins.' : '',
        // the same as chips (10 Dec: short numbers instead of a sentence); sprSum stays as the chips' label for screen readers
        sprStats:!done ? [] : warm ? [{ v:String(p.rounds[0] ? p.rounds[0].cpm : 0), l:'characters a minute' }, { v:'+' + p.gain, l:'coins' }]
          : [{ v:(p.rounds[0] ? p.rounds[0].cpm : 0) + ' → ' + (p.rounds[2] ? p.rounds[2].cpm : 0), l:'a minute, round 1 → 3' }, { v:(growth > 0 ? '+' : '') + growth, l:growth > 0 ? 'faster' : 'not faster this time' }, { v:'+' + p.gain, l:'coins' }],
        sprBest:done && !!p.best, sprNoteBusy:p.noteSt === 'busy', sprHasNote:!!p.note, sprNote:p.note ? 'AI: ' + p.note : '', sprNoteErr:p.noteSt === 'err',
        sprHasHist:!warm && tops.length >= 2, sprHistPath:path, sprHistDots:pts.map(q => ({ x:q[0].toFixed(1), y:q[1].toFixed(1) })), sprHistText:'Your fastest round, the last ' + tops.length + ' sprints (best ever: ' + (h.best || 0) + ' a minute)',
        sprErr:p.err, sprHasErr:!!p.err, sprStart:this.sprStart, sprDoneFn:this.sprDone, sprNewTopic:this.sprNewTopic, sprSame:() => this.sprAgain(true), sprOther:() => this.sprAgain(false)
      };
    };

    // ----- Take a role (S2): you are one of the two speakers in a Path dialogue you have done; the other speaker's recordings play -----
    roleOpen = (id) => { this.stopNative(); this.setState({ role:{ id, me:null, i:0, res:{}, done:false, gain:0 }, spk:null }); try { window.scrollTo(0, 0); } catch (e) {} };
    roleBack = () => { this.stopNative(); if (this.spkStopRec) this.spkStopRec(true); this.setState({ role:null, spk:null, lrole:true }); };
    rolePick = (me) => { const R = this.state.role; if (!R) return; this.ttsUnlock(); this.setState({ role:{ id:R.id, me, i:0, res:{}, done:false, gain:0 }, spk:null }); this.roleAdvance(0, me); };
    roleAgain = (swap) => { const R = this.state.role; if (!R) return; this.rolePick(swap ? (R.me === '女' ? '男' : '女') : R.me); };
    // play the other speaker's lines from line `from` up to your next line (or the end), then wait for you
    roleAdvance = (from, meNow) => {
      const R = this.state.role; const p = R && PSG_BY[R.id]; if (!p) return;
      const me = meNow || R.me;
      let j = from; const theirs = [];
      while (j < p.lines.length && p.lines[j].s !== me) { theirs.push(j); j++; }
      if (theirs.length) this.speakLines(this.psgLines(p, theirs), 'rolel', 1);
      if (j >= p.lines.length) { this.roleFinish(j); return; }
      this.setState({ role:Object.assign({}, this.state.role, { me, i:j }) });
    };
    roleFinish = (end) => {
      const R = this.state.role; const p = PSG_BY[R.id];
      const mine = p.lines.map((l, k) => k).filter(k => p.lines[k].s === R.me);
      const rs = mine.map(k => R.res[k] || { v:'skip' });
      const right = rs.filter(r => r.v === 'right').length;
      const key = 'role.' + R.id; const was = prefGet(key, {}) || {}; const mineWas = was[R.me] || {};
      const today = ymd(new Date());
      let gain = this.spkCoins(rs); if (mineWas.d === today) gain = Math.floor(gain / 2);   // the same role again the same day pays half
      prefSet(key, Object.assign({}, was, { [R.me]:{ b:Math.max(mineWas.b || 0, right), n:mine.length, d:today, k:(mineWas.k || 0) + 1 } }));
      const S = this.state;
      this.setState({ role:Object.assign({}, R, { i:end, done:true, gain }), spk:null, xp:S.xp + gain, dayXp:S.dayXp + gain, dayMin:S.dayMin + (S.spokeToday ? 0 : 3), spokeToday:true });
    };
    roleVals = (S) => {
      const R = S.role; const p = R && PSG_BY[R.id];
      if (!p) return { roleOn:false, roleMsgs:[], roleWho:[], roleAgainLines:[] };
      const who = ['女', '男'].map(s => { const n = p.lines.filter(l => l.s === s).length; return { s, n, label:(s === '女' ? 'Be the woman' : 'Be the man') + ' (' + s + ')', sub:n === 1 ? '1 line to say' : n + ' lines to say', fn:() => this.rolePick(s) }; }).filter(x => x.n > 0);
      const upto = R.me ? (R.done ? p.lines.length : R.i) : 0;
      const msgs = p.lines.slice(0, upto).map((l, k) => {
        const mine = l.s === R.me; const r = R.res[k];
        return { who:mine ? 'me' : 'ai', mine, theirs:!mine, zh:l.zh, py:l.py, en:l.en, pc:S.playing === 'rl' + k ? 'on' : '', play:() => { this.ttsUnlock(); this.speakLines(this.psgLines(p, k), 'rl' + k, 1); },
          hasNote:mine && !!r, note:r ? { right:'Said right', close:'Close', miss:'Not quite', skip:'Skipped' }[r.v] + (r.h && r.v !== 'skip' ? ' (with a hint)' : '') : '', noteCls:r ? (r.v === 'right' ? 'good' : r.v === 'skip' ? 'pv' : 'fix') : '' };
      });
      const mineK = p.lines.map((l, k) => k).filter(k => p.lines[k].s === R.me);
      const rightN = mineK.filter(k => (R.res[k] || {}).v === 'right').length;
      const again = mineK.filter(k => (R.res[k] || {}).v !== 'right').map(k => ({ zh:p.lines[k].zh, py:p.lines[k].py, en:p.lines[k].en, pc:S.playing === 'rl' + k ? 'on' : '', play:() => { this.ttsUnlock(); this.speakLines(this.psgLines(p, k), 'rl' + k, 1); } }));
      return { roleOn:true, roleTitle:p.title, roleScene:p.scene || '', rolePicking:!R.me, roleShowScene:!!R.me && !!p.scene, roleWho:who, roleBack:this.roleBack, roleMsgs:msgs,
        roleDone:!!R.done, roleSum:'You said ' + rightN + ' of ' + mineK.length + ' of your lines right. +' + (R.gain || 0) + ' coins.', roleStats:[{ v:rightN + '/' + mineK.length, l:'said right' }, { v:'+' + (R.gain || 0), l:'coins' }],
        roleAgainLines:again, roleHasAgain:R.done && again.length > 0, roleAllRight:R.done && !again.length,
        roleAgain:() => this.roleAgain(false), roleSwap:() => this.roleAgain(true), roleSwapText:R.me === '女' ? 'Now be the man' : 'Now be the woman', roleCanSwap:who.length > 1,
        roleBusy:S.playing === 'rolel' };
    };

    // ----- the learning path and its stop lesson -----
    pathLevel = () => { const S = this.state; return S.plv && PATH_LVLS.indexOf(S.plv) >= 0 ? S.plv : pathFirstOpen(S); };
    pathSetLevel = (n) => { this.setState({ plv:n, pstop:'', plNote:'', plAlt:'' }); };
    // the "My next stop" button on the Path: an IntersectionObserver on the current stop; the button shows (pjShow) only while that stop is off screen
    pjShow = false; pjDir = 'down'; pjObs = null; pjEl = null;
    pathJumpWatch = () => {
      const cur = this.state.screen === 'path' ? document.querySelector('.pth-node.cur') : null;
      if (!cur || typeof IntersectionObserver === 'undefined') { if (this.pjObs) { this.pjObs.disconnect(); this.pjObs = null; this.pjEl = null; } if (this.pjShow) { this.pjShow = false; } return; }
      if (this.pjEl === cur) return;
      if (this.pjObs) this.pjObs.disconnect();
      this.pjEl = cur;
      this.pjObs = new IntersectionObserver((es) => {
        const e = es[es.length - 1]; const show = !e.isIntersecting, dir = e.boundingClientRect.top < 0 ? 'up' : 'down';
        if (show !== this.pjShow || dir !== this.pjDir) { this.pjShow = show; this.pjDir = dir; this.setState({}); }
      }, { rootMargin:'-60px 0px -90px 0px' });
      this.pjObs.observe(cur);
    };
    pathJump = () => { const el = document.querySelector('.pth-node.cur'); if (el) el.scrollIntoView({ behavior:this.jyMotionOk() ? 'smooth' : 'auto', block:'center' }); };
    pathUnitToggle = (id, open) => { const pu = Object.assign({}, this.state.pu); pu[id] = open; this.setState({ pu }); };
    // "Continue" from Today: the path opens, glides to the stop you are on and centres it, then the stop opens
    pathContinue = (id) => {
      this.go('path');
      const smooth = this.jyMotionOk();
      const open = () => { if (this.state.screen === 'path') this.setState({ pstop:id }); };
      const run = (n) => {
        if (this.state.screen !== 'path') return;
        const el = document.querySelector('.pth-node[data-stop="' + id + '"]') || document.querySelector('.pth-node.cur');
        if (!el) { if (n < 12) setTimeout(() => run(n + 1), 50); else open(); return; }
        try { el.scrollIntoView({ behavior:smooth ? 'smooth' : 'auto', block:'center' }); } catch (e) {}
        if (smooth) setTimeout(open, 750); else open();
      };
      requestAnimationFrame(() => run(0));
    };
    pathSelect = (id) => { this.setState({ pstop:id, plNote:'', plAlt:'' }); };
    pathClose = () => { this.setState({ pstop:'', plNote:'', plAlt:'' }); };
    // open a stop: a word stop starts its lesson (unless the daily limit or the waiting words say wait), a grammar stop opens its lesson
    pathStart = (id) => {
      const S = this.state; const hit = STOP_BY[id]; if (!hit) return;
      const st = hit.st;
      if (st.k === 'g') { this.setState({ pstop:'', plNote:'', plAlt:'', ggopen:null, gq:'', glesson:LESSON_AT[st.g] }); this.go('grammar'); return; }
      if (st.k === 's') { this.setState({ pstop:'', plNote:'', plAlt:'', aiMode:false, sidx:SCEN_AT[st.s], sturn:0, sdone:false, srate:{}, sline:{}, spk:null, sq:null, sview:'chat' }); this.go('speak'); this.sayOpen(SCEN_AT[st.s]); return; }
      if (st.k === 'l') { this.setState({ pstop:'', plNote:'', plAlt:'' }); this.psgOpen(st.l); return; }
      const words = stopWords(st);
      const fresh = words.filter(z => !wStarted(S, z)); const known = words.filter(z => wStarted(S, z));
      if (fresh.length) {
        const lim = limitOf(S);
        if (Object.keys(S.wlearned).length + fresh.length > lim) { this.setState({ pstop:id, plNote:'That would go past your limit of ' + lim + ' new words for today. Raise the limit in Settings, or come back tomorrow.', plAlt:'settings' }); return; }
        if (this.lrnRoom() < fresh.length) { this.setState({ pstop:id, plNote:'You already have ' + lrnLive(S.ws, S.lrn).length + ' words from the Path waiting in Review. Review those first, then come back for these. Words from today\'s stops come back tomorrow.', plAlt:'review' }); return; }
      }
      const steps = plBuild(fresh.length ? fresh : words, fresh.length ? known : []);
      this.setState({ screen:'plesson', pstop:'', plNote:'', plAlt:'', pl:{ id, steps, i:0, pick:null, checked:false, ok:0, bad:0, missed:{}, fresh, replay:!fresh.length, leave:false, done:false, gain:0 } });
      try { window.scrollTo(0, 0); } catch (e) {}
      this.plSay(steps[0]);
    };
    pathAlt = () => { const a = this.state.plAlt; this.setState({ pstop:'', plNote:'', plAlt:'' }); this.go(a === 'review' ? 'review' : 'voice'); };
    plSay = (st) => { if (st && (st.t === 'meet' || (st.t === 'q' && st.kind === 'hear'))) this.sayAi(st.zh, 'pl'); };
    plHear = () => { const pl = this.state.pl; const st = pl && pl.steps[pl.i]; if (st) this.sayAi(st.zh, 'pl'); };
    plHearEx = () => { const pl = this.state.pl; const st = pl && pl.steps[pl.i]; if (!st) return; const ex = st.t === 'meet' ? EX[st.zh] : st.ex; if (ex && ex.zh) this.sayAi(ex.zh, 'plx'); };
    plPick = (zh) => {
      const S = this.state; const pl = S.pl; const st = pl && pl.steps[pl.i];
      if (!st || st.t !== 'q' || pl.checked) return;
      const ok = zh === st.zh; const steps = pl.steps.slice(); const missed = Object.assign({}, pl.missed);
      let okN = pl.ok, badN = pl.bad;
      if (!st.again) { if (ok) okN++; else badN++; }
      if (!ok) {
        if (st.ph === 'final') missed[st.zh] = 'final'; else if (!missed[st.zh]) missed[st.zh] = 'try';
        if (!st.again) steps.splice(Math.min(pl.i + 4, steps.length), 0, Object.assign({}, st, { again:true, opts:shuffle(st.opts) }));   // it comes back once, a few questions later
      }
      SFX.play(ok ? 'ok' : 'bad');
      this.setState({ pl:Object.assign({}, pl, { steps, pick:zh, checked:true, ok:okN, bad:badN, missed }) });
      if (!ok) this.nbLog();
      this.sayAi(st.kind === 'cloze' && st.ex ? st.ex.zh : st.zh, 'pl');
    };
    plNext = () => {
      const S = this.state; const pl = S.pl; if (!pl || pl.done) return;
      const cur = pl.steps[pl.i];
      if (cur.t === 'q' && !pl.checked) return;
      const i = pl.i + 1;
      if (this.spkStopRec && S.spk && S.spk.st === 'rec') this.spkStopRec(true);
      if (i >= pl.steps.length) { this.plFinish(); return; }
      this.setState({ pl:Object.assign({}, pl, { i, pick:null, checked:false }), spk:null });
      this.plSay(pl.steps[i]);
      try { window.scrollTo(0, 0); } catch (e) {}
    };
    // the end: the new words go into Review (a word missed in the checkpoint will be introduced there again first)
    plFinish = () => {
      const S = this.state; const pl = S.pl; if (!pl || pl.done) return;
      const first = !prefGet('pth.' + pl.id, 0); const now = Date.now();
      const onbFirst = first && pl.fresh.length > 0 && onbRead().s === 'go';   // a new person's first session: it pays more and ends with what to do next
      const lrn = Object.assign({}, S.lrn); const wl = Object.assign({}, S.wlearned);
      const tmr = dayStartMs() + 864e5;   // the next study day
      pl.fresh.forEach(zh => { lrn[zh] = pl.missed[zh] ? { st:pl.missed[zh] === 'final' ? -1 : 0, m:0, at:now } : { st:LEARN_STEPS - 1, m:0, at:now, nb:tmr }; wl[zh] = true; });
      prefSet('pth.' + pl.id, now);
      const coins = onbFirst ? FIRST_SESSION_COINS : STOP_COINS;
      const patch = { lrn, wlearned:wl, webCredited:true, lrnNote:'', pl:Object.assign({}, pl, { done:true, gain:first ? coins : 0, onbDone:onbFirst }) };
      if (first) { patch.xp = S.xp + coins; patch.dayXp = S.dayXp + coins; patch.dayMin = S.dayMin + Math.max(2, Math.round(pl.steps.length / 5)); }
      if (onbFirst) this.onbSet({ s:'done', d:ymd(new Date()), v:'path' });   // v: it ended on the Path (its own what-next panel), not in Review
      SFX.play('done');
      this.setState(patch);
      try { window.scrollTo(0, 0); } catch (e) {}
    };
    plClose = () => {
      const pl = this.state.pl; if (!pl) return;
      if (pl.done || pl.i === 0) { this.setState({ screen:'path', pl:null }); return; }
      this.setState({ pl:Object.assign({}, pl, { leave:true }) });
    };
    plStay = () => { const pl = this.state.pl; if (pl) this.setState({ pl:Object.assign({}, pl, { leave:false }) }); };
    plLeave = () => { this.setState({ screen:'path', pl:null }); try { window.scrollTo(0, 0); } catch (e) {} };
    plAfter = () => {   // the stop that comes next on the path
      const S = this.state; const pl = S.pl; const hit = pl && STOP_BY[pl.id];
      const nx = hit ? pathNext(S, hit.lv) : null;
      this.setState({ screen:'path', pl:null });
      if (nx) this.pathStart(nx.st.id);
    };

    // ----- the account page -----
    acctEditOpen = () => { this.setState({ acctEdit:true, acctNameIn:prefGet('name', '') }); };
    acctCancel = () => { this.setState({ acctEdit:false }); };
    acctSave = () => {
      const v = String(this.state.acctNameIn || '').replace(/\s+/g, ' ').trim().slice(0, 30);
      prefSet('name', v);
      this.setState({ acctEdit:false });
    };
    acctVals = (S, c) => {
      const name = String(prefGet('name', '') || '');
      const keys = Object.keys(S.activity || {}).filter(k => S.activity[k]).sort();
      let since = '';
      if (keys.length) { const d = new Date(keys[0] + 'T12:00:00'); if (!isNaN(d.getTime())) since = d.toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' }); }
      let stopsDone = 0, stopsAll = 0;
      PATH_LVLS.forEach(n => (PATH_U[n] || []).forEach(u => u.stops.forEach(st => { stopsAll++; if (stopState(S, st) === 'done') stopsDone++; })));
      const gPassed = LESSONS.filter(L => (S.gres[L.id] || 0) >= 80).length;
      // the picture: a souvenir you have found on the Journey (only found ones can be chosen); saved as a person setting, so it follows you
      const jst = jyRead(); const seenAv = {}; (jst ? jst.seen : []).forEach(id => { seenAv[id] = 1; });
      const foundSv = SOUV.filter(sv => seenAv[sv.stop]);
      const avId = String(prefGet('av', '') || ''); const avSv = foundSv.find(sv => sv.id === avId) || null;
      const stat = (label, value) => ({ label, value });
      const links = [
        { glyph:'设', title:'Settings and sync', sub:'Keep one progress on every device, choose the level and the voice, saved data and backups.', go:() => this.go('voice') },
        { glyph:'友', title:'Friends', sub:'Study totals shared with your group.', go:() => this.go('friends'), show:!!(FR && FR.enabled()) },
        { glyph:'成', title:'Achievements', sub:'What you have earned and what is ahead.', go:() => this.go('ach') },
        { glyph:'问', title:'How Shanlu works', sub:'The daily loop and where your progress lives.', go:() => this.go('guide'), show:!!c.guide }
      ].filter(x => x.show !== false);
      return {
        isAcct:S.screen === 'acct', acctShowName:!S.acctEdit,
        acctName:name || 'Learner', acctInitial:name ? name.charAt(0).toUpperCase() : '学', acctHasName:!!name,
        hasAv:!!avSv, noAv:!avSv, avUrl:avSv ? svImg(avSv) : '', avAlt:avSv ? 'Your picture: ' + avSv.en : '',
        avPickOpen:!!S.avPick, avToggle:() => this.setState({ avPick:!this.state.avPick }), avNone:foundSv.length === 0, avHas:foundSv.length > 0,
        avPicks:foundSv.map(sv => ({ url:svImg(sv), en:sv.en, cls:sv.id === avId ? 'on' : '', fn:() => { SFX.play('ok'); prefSet('av', sv.id); this.friendsPush(); this.setState({ avPick:false, vtick:(this.state.vtick || 0) + 1 }); } })),
        avInitialCls:avSv ? '' : 'on', avUseInitial:() => { prefSet('av', ''); this.friendsPush(); this.setState({ avPick:false, vtick:(this.state.vtick || 0) + 1 }); },
        acctSub:c.level + (since ? ' · studying since ' + since : ''),
        acctEditing:!!S.acctEdit, acctNameIn:String(S.acctNameIn || ''), onAcctName:(e) => this.setState({ acctNameIn:e.target.value }),
        acctEditOpen:this.acctEditOpen, acctCancel:this.acctCancel, acctSave:this.acctSave,
        devOpen:!!S.devOpen, devExpanded:S.devOpen ? 'true' : 'false', devToggleText:S.devOpen ? 'Hide' : 'Show', toggleDev:() => this.setState({ devOpen:!this.state.devOpen }),
        acctStamps:[1, 2, 3, 4, 5, 6].filter(n => n <= (LVL.MAX_LEVEL || 6)).map(n => { const done = !!LVL.levelPassed(n); const cur = !done && n === LV; return { zh:'一二三四五六'.charAt(n - 1), cls:done ? 'got' : (cur ? 'cur' : 'no'), label:done ? 'HSK ' + n + ' passed' : (cur ? 'In progress' : 'Ahead') }; }),
        acctStats:[
          stat('Day streak', String(c.streak)), stat('Coins', c.coins), stat('Words in memory', String(c.mem)), stat('Words started', String(c.started)),
          stat('Path stops', PATH_LVLS.length ? String(stopsDone) : '0'), stat('Grammar lessons', String(gPassed))
        ],
        acctLinks:links
      };
    };

    // ----- Games (Learn > Games): Tell them apart, Measure words, Quick-fire numbers. A round is a deck of cards with one gap (or a sound) and
    // two to four answers; the same screen plays all three. gm = { view: 'hub' | 'play' | 'done', kind: 'ta' | 'mw' | 'qf', id, deck, qi, pick, ans }.
    taOther = null;   // grammar lessons passed in the saved progress of every level (read once: other levels do not change while this page is open)
    taPassed = (id, lv) => {
      if (!this.taOther) { this.taOther = {}; for (let n = 1; n <= LVL.MAX_LEVEL; n++) { const st = readStore(n); const g = (st && st.gres) || {}; Object.keys(g).forEach(k => { if (g[k] >= 80) this.taOther[k] = 1; }); } }
      return !!this.taOther[id] || (this.state.gres[id] || 0) >= 80 || (lv != null && LVL.levelPassed(lv));
    };
    gmKnown = (S, w) => w.every(z => !BANK[z] || wStarted(S, z));   // a word of another level counts as known; one of this level once it is started
    taInfo = (S, set) => {
      const miss = set.needs.map((id, i) => (this.taPassed(id, set.needL[i]) ? null : set.needT[i])).filter(Boolean);
      const open = []; set.items.forEach((it, i) => { if (this.gmKnown(S, it.w)) open.push(i); });
      return { miss, open, ready:!miss.length && open.length >= TA_MIN };
    };
    mwInfo = (S, lv) => {
      const cards = MW.cards.filter(c => c.lv === lv);
      const open = cards.filter(c => this.gmKnown(S, c.w));
      return { cards, open, ready:lv <= TOPL && open.length >= MW_MIN };
    };
    qfInfo = (i) => {
      if (!NUMS) return { ready:false, prev:'' };
      const prev = i > 0 ? NUMS.STEPS[i - 1] : null; const pr = prev ? qfRes(prev.id) : null;
      return { ready:!prev || !!(pr && pr.b >= QF_PASS), prev:prev ? prev.title : '' };
    };
    // one card of each kind, in the shape the play screen uses
    taCard = (set, i) => { const it = set.items[i]; return { key:i, pre:it.pre, post:it.post, a:it.a, also:it.also || [], zh:it.zh, py:it.py, preQ:it.preQ, postQ:it.postQ, en:it.en, why:it.why,
      opts:set.opts.map((o, k) => ({ zh:o, py:set.optPy[k], mean:set.means[k] })) }; };
    mwCard = (c) => {
      const bad = (x) => x === c.a || c.also.indexOf(x) >= 0;
      const pool = MW.mws.filter(m => m.lv <= TOPL && !bad(m.zh));
      const near = shuffle(MW_BY[c.a].near.filter(x => MW_BY[x] && MW_BY[x].lv <= TOPL && !bad(x)));
      const rest = shuffle(pool.map(m => m.zh).filter(x => near.indexOf(x) < 0));
      const opts = shuffle([c.a].concat(near.concat(rest).slice(0, 2)));
      return { key:c.zh, w:c.w, pre:c.pre, post:c.post, a:c.a, also:c.also, zh:c.zh, py:c.py, preQ:c.preQ, postQ:c.postQ, en:c.en, why:MW_BY[c.a].means + (c.also.length ? ' ' + c.also.join(' and ') + (c.also.length > 1 ? ' also work' : ' also works') + ' here.' : ''),
        opts:opts.map(x => ({ zh:x, py:MW_BY[x].py, mean:MW_BY[x].means })) };
    };
    // Quick-fire: you type what you heard (numbers.js reads the typed answer into the same form as the card's key)
    qfCard = (id) => { const c = NUMS.card(id, TOPL); return { key:c.key, step:id, pre:'', post:'', a:c.label, also:[], zh:c.zh, py:c.py, preQ:'', postQ:'', en:c.en, why:c.why, audio:true, typed:true, hint:c.hint, say:c.zh, opts:[] }; };
    // "Your mix-ups": the cards you got wrong in any open set (res.m), plus a couple from sets tied to your tricky grammar points, in one round
    taMixPool = (S) => {
      const tl = {}; this.trickyGrammarIds().forEach(pid => { const p = gptReg()[pid]; if (p) tl[p.lesson] = 1; });
      const out = [];
      TA_SETS.filter(s => s.lv <= TOPL).forEach(s => {
        const info = this.taInfo(S, s); if (!info.ready) return;
        const m = ((taRes(s.id) || {}).m || []).filter(i => info.open.indexOf(i) >= 0);
        m.forEach(i => out.push({ s, i, miss:true }));
        if (s.needs.some(l => tl[l])) shuffle(info.open.filter(i => m.indexOf(i) < 0)).slice(0, 2).forEach(i => out.push({ s, i, miss:false }));
      });
      return out;
    };
    taMixOpen = () => {
      const pool = this.taMixPool(this.state); if (pool.length < TA_MIX_MIN) return;
      const deck = shuffle(pool.filter(x => x.miss)).concat(shuffle(pool.filter(x => !x.miss))).slice(0, TA_ROUND);
      this.gmStart('ta', 'mix', shuffle(deck).map(x => Object.assign(this.taCard(x.s, x.i), { key:x.s.id + '#' + x.i, sid:x.s.id, set:x.s.title })));
    };
    gmStart = (kind, id, deck) => {
      this.stopNative();
      this.setState({ gm:{ view:'play', kind, id, deck, qi:0, pick:-1, ans:[], py:false, t0:Date.now(), minRate:0, inp:'', err:'' } });
      if (this.state.screen !== 'games') this.go('games'); else { try { window.scrollTo(0, 0); } catch (e) {} }
      if (kind === 'qf' || kind === 'fs') { this.ttsUnlock(); this.gmHear(); }
    };
    fsCard = (set, i, j) => {
      const it = set.items[i], e = it.ex[j];
      return { key:i + '.' + j, audio:true, say:e.zh, zh:e.zh, py:e.py, en:e.en, a:it.zh, also:[], why:it.note,
        opts:set.items.map(x => ({ zh:x.zh, py:x.py, mean:'You picked ' + x.zh + ' (' + x.en + '). ' + x.note })) };
    };
    fsOpen = (id) => {
      const set = FS_BY[id]; if (!set || set.lv > TOPL) return;
      const all = []; set.items.forEach((it, i) => it.ex.forEach((e, j) => all.push(i + '.' + j)));
      const m = ((fsRes(id) || {}).m || []).filter(k => all.indexOf(k) >= 0);
      const deck = shuffle(m).concat(shuffle(all.filter(k => m.indexOf(k) < 0))).slice(0, FS_ROUND);
      this.gmStart('fs', id, shuffle(deck).map(k => { const [i, j] = k.split('.').map(Number); return this.fsCard(set, i, j); }));
    };
    fsSetSpeed = (r) => { if (FS_SPEEDS.indexOf(r) >= 0) { prefSet('fsSpeed', r); this.setState({}); } };
    taOpen = (id) => {
      const S = this.state; const set = TA_BY[id]; if (!set) return;
      const info = this.taInfo(S, set); if (!info.ready) return;
      const res = taRes(id) || {};
      const missed = shuffle((res.m || []).filter(i => info.open.indexOf(i) >= 0));
      const rest = shuffle(info.open.filter(i => missed.indexOf(i) < 0));
      this.gmStart('ta', id, shuffle(missed.concat(rest).slice(0, TA_ROUND)).map(i => this.taCard(set, i)));
    };
    // measure words: the pairs you got right least often in a row come first (a light spaced repetition); new pairs count as 0
    // a level with fewer than MW_ROUND pairs fills the round with the weakest pairs of the levels below
    mwOpen = (lv) => {
      const S = this.state; const info = this.mwInfo(S, lv); if (!info.ready) return;
      const k = mwK();
      const weak = (list) => shuffle(list).sort((a, b) => (k[a.zh] || 0) - (k[b.zh] || 0));
      let deck = weak(info.open).slice(0, MW_ROUND);
      if (deck.length < MW_ROUND) deck = deck.concat(weak(MW.cards.filter(c => c.lv < lv && this.gmKnown(S, c.w))).slice(0, MW_ROUND - deck.length));
      this.gmStart('mw', lv, shuffle(deck).map(c => this.mwCard(c)));
    };
    qfOpen = (id) => {
      const i = NUMS ? NUMS.STEPS.findIndex(s => s.id === id) : -1; if (i < 0 || !this.qfInfo(i).ready) return;
      const deck = []; const seen = {};
      for (let t = 0; deck.length < QF_ROUND && t < 60; t++) { const c = this.qfCard(id); if (!seen[c.key]) { seen[c.key] = 1; deck.push(c); } }
      this.gmStart('qf', id, deck);
    };
    gmCur = () => { const g = this.state.gm; return g && g.deck ? g.deck[g.qi] : null; };
    gmPick = (k) => {
      const g = this.state.gm; const c = this.gmCur(); if (!c || g.view !== 'play' || g.pick >= 0) return;
      const o = c.opts[k]; if (!o) return;
      const ok = o.zh === c.a || c.also.indexOf(o.zh) >= 0;
      SFX.play(ok ? 'ok' : 'bad');
      this.setState({ gm:Object.assign({}, g, { pick:k, ans:g.ans.concat([{ key:c.key, a:c.a, ok, p:o.zh, w:g.kind === 'mw' ? (c.w || []).filter(z => !/^[一二两三四五六七八九十几百千万半这那每哪]+$/.test(z)) : [] }]) }) });
      if (!c.audio) this.sayAi(c.zh, 'gm', this.state.speed || 1);
    };
    taPick = (k) => this.gmPick(k);   // the old name, kept for the tests and the keyboard
    gmType = (e) => { const g = this.state.gm; if (g && g.pick < 0) this.setState({ gm:Object.assign({}, g, { inp:e.target.value, err:'' }) }); };
    gmTypeKey = (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const g = this.state.gm; if (g && g.pick >= 0) this.gmNext(); else this.gmCheck(); };
    gmCheck = () => {
      const g = this.state.gm; const c = this.gmCur(); if (!c || !c.typed || g.pick >= 0) return;
      const k = NUMS.read(c.step, g.inp);
      if (k == null) { this.setState({ gm:Object.assign({}, g, { err:g.inp.trim() ? c.hint + '.' : 'Type what you heard first.' }) }); return; }
      const ok = k === c.key;
      SFX.play(ok ? 'ok' : 'bad');
      this.setState({ gm:Object.assign({}, g, { pick:0, err:'', ans:g.ans.concat([{ key:c.key, a:c.a, ok, typed:g.inp.trim() }]) }) });
    };
    gmHear = () => {
      const g = this.state.gm; const c = this.gmCur(); if (!c) return;
      this.ttsUnlock();
      const r = c.audio ? (g.kind === 'fs' ? fsSpeed() : qfSpeed()) : (this.state.speed || 1);
      this.sayAi(c.say || c.zh, 'gm', r);
      if (c.audio && g.pick < 0) this.setState({ gm:Object.assign({}, g, { minRate:g.minRate ? Math.min(g.minRate, r) : r }) });
    };
    taHear = () => this.gmHear();
    qfSetSpeed = (r) => { if (QF_SPEEDS.indexOf(r) >= 0) { prefSet('qfSpeed', r); this.setState({}); } };
    gmNext = () => {
      const S = this.state; const g = S.gm; if (!g || g.view !== 'play' || g.pick < 0) return;
      this.stopNative();
      if (g.qi + 1 < g.deck.length) { this.setState({ gm:Object.assign({}, g, { qi:g.qi + 1, pick:-1, inp:'', err:'' }) }); if (g.kind === 'qf' || g.kind === 'fs') setTimeout(() => this.gmHear(), 0); return; }
      const right = g.ans.filter(a => a.ok).length, n = g.deck.length, today = ymd(new Date()), all = right === n;
      const best = (prev) => (!prev.t || right / n > (prev.b || 0) / prev.t ? { b:right, t:n } : { b:prev.b, t:prev.t });
      const per = g.kind === 'qf' ? qfCoin(g.minRate || 1) : GM_COIN[g.kind];
      const pkey = g.kind === 'ta' ? 'ta.' + g.id : g.kind === 'mw' ? 'mwg.' + g.id : g.kind === 'fs' ? 'fs.' + g.id : 'qf.' + g.id;
      const prev = prefGet(pkey, null) || {};
      const again = prev.d === today;   // the same round again today pays half
      let gain = right * per + (all ? GM_PERFECT : 0); if (again) gain = Math.ceil(gain / 2);
      const day = this.gmOfDay(S); let dayBonus = 0;
      if (day && day.key === pkey && !day.paid) { dayBonus = GM_DAY; prefSet('gmDay', Object.assign({}, prefGet('gmDay', {}), { paid:1 })); }
      gain += dayBonus;
      if (g.kind === 'ta' && g.id === 'mix') {
        // the mix-ups round updates each set's list of cards to fix: right ones leave it, wrong ones stay
        const by = {}; g.ans.forEach(a => { const [sid, i] = String(a.key).split('#'); (by[sid] = by[sid] || []).push({ i:+i, ok:a.ok }); });
        Object.keys(by).forEach(sid => { const r = taRes(sid) || {}; let m = (r.m || []).slice();
          by[sid].forEach(x => { m = m.filter(j => j !== x.i); if (!x.ok) m.push(x.i); }); prefSet('ta.' + sid, Object.assign({}, r, { m })); });
        prefSet(pkey, Object.assign(best(prev), { n:(prev.n || 0) + 1, d:today }));
      } else if (g.kind === 'ta' || g.kind === 'fs') prefSet(pkey, Object.assign(best(prev), { n:(prev.n || 0) + 1, m:g.ans.filter(a => !a.ok).map(a => a.key), d:today }));
      else if (g.kind === 'mw') {
        const k = Object.assign({}, mwK()); g.ans.forEach(a => { k[a.key] = a.ok ? (k[a.key] || 0) + 1 : 0; });
        prefSet('mwk', k); prefSet(pkey, Object.assign(best(prev), { n:(prev.n || 0) + 1, d:today }));
      } else {
        const fast = (g.minRate || 1) >= 1.25;
        prefSet(pkey, Object.assign(best(prev), { n:(prev.n || 0) + 1, d:today }, fast && all ? { f:Math.max(prev.f || 0, g.minRate) } : prev.f ? { f:prev.f } : {}));
      }
      g.coin = { per, again, dayBonus, perfect:all ? GM_PERFECT : 0 };
      if (all) SFX.play('ok');
      const nudge = gmNudge(S.ws, g);
      this.setState({ gm:Object.assign({}, g, { view:'done', right, gain, coin:g.coin, nudged:nudge.words }), ws:nudge.ws, xp:S.xp + gain, dayXp:S.dayXp + gain, dayMin:S.dayMin + Math.max(1, Math.round((Date.now() - g.t0) / 60000)) });
    };
    taNext = () => this.gmNext();
    gmAgain = () => { const g = this.state.gm; if (!g) return; if (g.kind === 'ta' && g.id === 'mix') this.taMixOpen(); else if (g.kind === 'ta') this.taOpen(g.id); else if (g.kind === 'mw') this.mwOpen(g.id); else if (g.kind === 'fs') this.fsOpen(g.id); else this.qfOpen(g.id); };
    taHub = () => { this.stopNative(); this.setState({ gm:{ view:'hub' } }); try { window.scrollTo(0, 0); } catch (e) {} };
    gmGame = (kind) => { this.stopNative(); this.setState({ gm:{ view:'game', game:kind, more:false } }); if (this.state.screen !== 'games') this.go('games'); else { try { window.scrollTo(0, 0); } catch (e) {} } };
    gmBackTo = () => { const g = this.state.gm; if (g && g.kind) this.gmGame(g.kind); else this.taHub(); };
    // every round that is open right now, for Game of the day
    gmReady = (S) => {
      const out = [];
      TA_SETS.forEach(s => { if (s.lv <= TOPL && this.taInfo(S, s).ready) out.push({ key:'ta.' + s.id, kind:'ta', title:s.title, sub:s.title + ' · Tell them apart', res:taRes(s.id), go:() => this.taOpen(s.id) }); });
      for (let n = 1; n <= TOPL; n++) if (this.mwInfo(S, n).ready) out.push({ key:'mwg.' + n, kind:'mw', title:'HSK ' + n + ' measure words', sub:'Measure words · HSK ' + n, res:mwRes(n), go:() => this.mwOpen(n) });
      if (NUMS) NUMS.STEPS.forEach((st, i) => { if (this.qfInfo(i).ready) out.push({ key:'qf.' + st.id, kind:'qf', title:st.title, sub:'Quick-fire numbers · ' + st.title, res:qfRes(st.id), go:() => this.qfOpen(st.id) }); });
      FS_SETS.forEach(s => { if (s.lv <= TOPL) out.push({ key:'fs.' + s.id, kind:'fs', title:s.title, sub:s.title + ' · Fast speech', res:fsRes(s.id), go:() => this.fsOpen(s.id) }); });
      return out;
    };
    // Game of the day on Today: a round that is open, preferring ones never played; the same one all day (picked by the date)
    // the choice is kept for the day (person pref 'gmDay' = { d, key, paid }), so playing it does not move it to another round
    gmOfDay = (S) => {
      const today = ymd(new Date());
      const ready = this.gmReady(S); if (!ready.length) return null;
      const memo = prefGet('gmDay', null);
      let r = memo && memo.d === today ? ready.find(x => x.key === memo.key) : null;
      if (!r) {
        const fresh = ready.filter(x => !(x.res && x.res.n)); const pool = fresh.length ? fresh : ready;
        let h = 0; for (let i = 0; i < today.length; i++) h = (h * 31 + today.charCodeAt(i)) >>> 0;
        r = pool[h % pool.length];
        prefSet('gmDay', { d:today, key:r.key });
      }
      return { key:r.key, kind:r.kind, title:r.title, sub:r.sub, go:r.go, done:!!(r.res && r.res.d === today), paid:!!(memo && memo.d === today && memo.key === r.key && memo.paid) };
    };
    gamesVals = (S) => {
      const out = { isGames:false, gmMixShow:false, gmMixReady:false, gmHub:false, gmPage:false, gmPlay:false, gmDone:false, gmTiles:[], gmRows:[], gmLocked:[], gmOpts:[], gmBreak:[], gmMissed:[], qfSpeeds:[], gmDots:[], gmFsShow:false, gmFsList:[], gmNudged:'', gmHasNudged:false };
      if (S.screen !== 'games') return out;
      const g = S.gm || { view:'hub' };
      const today = ymd(new Date());
      const GAME = { ta:{ name:'Tell them apart', glyph:'辨', cls:'g-ta', blurb:'One sentence, one gap, two or three patterns that look alike. A wrong pick tells you what your choice would have meant.' },
        mw:{ name:'Measure words', glyph:'量', cls:'g-mw', blurb:'一本书, 一张桌子, 一双鞋: pick the measure word that goes with the thing. Pairs you miss come back sooner.' },
        qf:{ name:'Quick-fire numbers', glyph:'数', cls:'g-qf', blurb:'Hear a number, price, time, date or phone number, and type it. Get 8 of 10 to open the next step.' },
        fs:{ name:'Fast speech', glyph:'快', cls:'g-fs', blurb:'Everyday words shrink when people talk fast: 这个 becomes zhèige, 我们 “wǒm”. Read how each one changes, then hear a sentence at speed and pick the word that was in it.' } };
      const coinLine = (k) => (k === 'qf' ? qfCoin(1) + ' coins a right answer (' + qfCoin(1.25) + ' at 1.25×, ' + qfCoin(1.5) + ' at 1.5×)' : GM_COIN[k] + ' coins a right card') + ', +' + GM_PERFECT + ' for a perfect round. Half again the same day.';
      // every round of a game, as rows: open ones (to play) and locked ones (with what opens them)
      const rowsOf = (k) => {
        const rows = [];
        const resRow = (res) => (res && res.n ? 'Best ' + res.b + ' of ' + res.t + (res.d === today ? ' · played today' : '') : '');
        if (k === 'ta') {
          for (let n = TOPL; n >= 1; n--) TA_SETS.filter(s => s.lv === n).forEach(s => {
            const info = this.taInfo(S, s); const res = taRes(s.id);
            rows.push({ title:s.title, tag:'HSK ' + n, ready:info.ready, played:!!(res && res.n), go:() => this.taOpen(s.id), btn:res && res.n ? 'Again' : 'Play',
              sub:info.miss.length ? 'Pass ' + info.miss.join(' and ') + ' to open' : !info.ready ? info.open.length + ' of ' + TA_MIN + ' cards ready: start more of its words'
                : (resRow(res) || Math.min(TA_ROUND, info.open.length) + ' cards') + (res && res.m && res.m.length ? ' · ' + res.m.length + ' to fix' : '') });
          });
        } else if (k === 'mw') {
          for (let n = TOPL; n >= 1; n--) {
            const info = this.mwInfo(S, n); const res = mwRes(n); if (!info.cards.length) continue;
            const strong = info.open.filter(c => (mwK()[c.zh] || 0) >= 3).length;
            rows.push({ title:'HSK ' + n + ' measure words', tag:'', ready:info.ready, played:!!(res && res.n), go:() => this.mwOpen(n), btn:res && res.n ? 'Again' : 'Play',
              sub:!info.ready ? info.open.length + ' of ' + MW_MIN + ' pairs ready: start more of its words'
                : (resRow(res) ? resRow(res) + ' · ' : '') + info.open.length + ' pairs' + (strong ? ', ' + strong + ' known well' : '') });
          }
        } else if (k === 'fs') {
          FS_SETS.forEach(s => { const res = fsRes(s.id), ready = s.lv <= TOPL;
            rows.push({ title:s.title, tag:'HSK ' + s.lv, ready, played:!!(res && res.n), go:() => this.fsOpen(s.id), btn:res && res.n ? 'Again' : 'Play',
              sub:!ready ? 'Opens at HSK ' + s.lv : (resRow(res) || Math.min(FS_ROUND, s.items.reduce((a, it) => a + it.ex.length, 0)) + ' sentences') + (res && res.m && res.m.length ? ' · ' + res.m.length + ' to hear again' : '') }); });
        } else if (NUMS) {
          NUMS.STEPS.forEach((st, i) => {
            const info = this.qfInfo(i); const res = qfRes(st.id);
            rows.push({ title:(i + 1) + '. ' + st.title, tag:'', ready:info.ready, played:!!(res && res.n), go:() => this.qfOpen(st.id), btn:res && res.n ? 'Again' : 'Play',
              sub:!info.ready ? 'Get ' + QF_PASS + ' of ' + QF_ROUND + ' in ' + info.prev + ' to open' : (resRow(res) ? resRow(res) + (res.f ? ' · all right at ' + rungX(res.f) : '') : st.sub) });
          });
        }
        return rows;
      };
      if ((g.view === 'play' || g.view === 'done') && g.deck && g.deck.length) {
        const G = GAME[g.kind]; const n = g.deck.length;
        const what = g.kind === 'ta' ? (g.id === 'mix' ? 'Your mix-ups' + (g.view === 'play' && g.deck && g.deck[g.qi] && g.deck[g.qi].set ? ': ' + g.deck[g.qi].set : '') : (TA_BY[g.id] || {}).title) : g.kind === 'mw' ? 'HSK ' + g.id : g.kind === 'fs' ? (FS_BY[g.id] || {}).title : (NUMS.STEPS.find(x => x.id === g.id) || {}).title;
        Object.assign(out, { isGames:true, gmCls:G.cls, gmGlyph:G.glyph, gmKick:G.name, gmWhat:what, gmBack:this.gmBackTo, gmBackText:G.name,
          gmDots:g.deck.map((c, i) => ({ cls:i < g.ans.length ? (g.ans[i].ok ? 'ok' : 'miss') : i === g.qi && g.view === 'play' ? 'now' : '' })) });
        if (g.view === 'play') {
          const c = g.deck[g.qi]; const picked = g.pick >= 0; const last = picked ? g.ans[g.ans.length - 1] : null;
          const o = picked && !c.typed ? c.opts[g.pick] : null;
          const ok = picked && (c.typed ? last.ok : (o.zh === c.a || c.also.indexOf(o.zh) >= 0)), also = ok && o && o.zh !== c.a;
          const ac = c.opts.find(x => x.zh === c.a) || {};
          Object.assign(out, { gmPlay:true, gmStep:(g.qi + 1) + ' / ' + n,
            gmAudio:!!c.audio && !picked, gmText:!c.audio || picked, gmTyped:!!c.typed, gmChoice:!c.typed,
            gmPre:c.audio ? c.zh : c.pre, gmPost:c.audio ? '' : c.post, gmGap:picked && !c.audio ? c.a : '', gmHasGap:!c.audio, gmGapCls:picked ? (ok ? 'ok' : 'miss') : '',
            gmPy:picked ? c.py : (c.preQ + ' ___ ' + c.postQ).trim(), gmShowPy:(!!g.py && !c.audio) || picked, gmPyBtn:g.py ? 'Hide pinyin' : 'Show pinyin',
            gmTogPy:() => this.setState({ gm:Object.assign({}, this.state.gm, { py:!this.state.gm.py }) }),
            gmEn:c.audio ? (g.kind === 'fs' ? (picked ? c.en : 'Listen (it plays fast), then pick the word that was in it. Play it again as often as you like.') : picked ? c.a : 'Listen, then type what you heard. Play it again as often as you like.') : c.en, gmPicked:picked, gmNotPicked:!picked, gmCanPy:!picked && !c.audio, gmOptN:c.opts.length,
            gmOpts:c.opts.map((x, k) => ({ zh:x.zh, py:x.py, hasPy:!!x.py, k:k + 1, pick:() => this.gmPick(k),
              cls:!picked ? '' : x.zh === c.a || c.also.indexOf(x.zh) >= 0 ? 'right' : k === g.pick ? 'wrong' : '' })),
            gmInp:g.inp || '', gmHint:c.hint || '', gmType:this.gmType, gmTypeKey:this.gmTypeKey, gmCheck:this.gmCheck, gmInpCls:picked ? (ok ? 'ok' : 'miss') : '',
            gmInpMode:c.step === 'time' || c.step === 'date' || c.step === 'price' ? 'decimal' : 'numeric', gmCheckOff:!String(g.inp || '').trim(),
            gmErr:g.err || '', gmHasErr:!!g.err,
            gmVerdict:!picked ? '' : also ? 'Also right here.' : ok ? 'Right!' : c.typed ? 'Not quite: it is ' + c.a + '.' : 'Not quite: it is ' + c.a + '.',
            gmYouTyped:picked && c.typed && !ok ? 'You typed ' + last.typed + '.' : '', gmHasYouTyped:!!(picked && c.typed && !ok),
            gmVerdictCls:ok ? 'right' : 'wrong', gmWhy:c.why || (ac.mean || ''), gmHasWhy:!!(c.why || ac.mean),
            gmYours:picked && !ok && o && o.mean ? o.mean : '', gmHasYours:!!(picked && !ok && o && o.mean),
            gmHear:this.gmHear, gmHearCls:S.playing === 'gm' ? 'on' : '', gmNext:this.gmNext, gmNextText:g.qi + 1 < n ? 'Next' : 'See how you did',
            gmKeys:c.typed ? 'Enter checks, then Enter goes on. P plays it again.' : 'Keys: 1 to ' + c.opts.length + ' pick, Enter next, H hear it.',
            gmIsQf:g.kind === 'qf' || g.kind === 'fs',
            qfSpeeds:g.kind === 'qf' ? QF_SPEEDS.map(r => ({ label:rungX(r), cls:r === qfSpeed() ? 'on' : '', pressed:r === qfSpeed() ? 'true' : 'false', fn:() => this.qfSetSpeed(r) }))
              : g.kind === 'fs' ? FS_SPEEDS.map(r => ({ label:rungX(r), cls:r === fsSpeed() ? 'on' : '', pressed:r === fsSpeed() ? 'true' : 'false', fn:() => this.fsSetSpeed(r) })) : [] });
          return out;
        }
        // done: the score, the coins and what they were for, how each pattern went, and the misses
        const groups = {}; g.ans.forEach(a => { const x = groups[a.a] || (groups[a.a] = { zh:a.a, r:0, t:0 }); x.t++; if (a.ok) x.r++; });
        const brk = g.kind === 'qf' ? [] : Object.keys(groups).map(z => groups[z]);
        const weak = brk.filter(b => b.r < b.t).sort((a, b) => a.r / a.t - b.r / b.t)[0];
        const missed = g.ans.map((a, i) => (a.ok ? null : Object.assign({ typed:a.typed }, g.deck[i]))).filter(Boolean);
        const cn = g.coin || {};
        const parts = [g.right + ' right × ' + (cn.per || 0) + ' coins'].concat(cn.perfect ? ['perfect round +' + cn.perfect] : []);
        Object.assign(out, { gmDone:true, gmStep:'Done',
          gmScore:g.right + ' / ' + n, gmScorePct:Math.round(g.right / n * 100) + '%',
          gmCoins:'+' + g.gain, gmCoinWhy:parts.join(', ') + (cn.again ? ' (played again today: half)' : '') + (cn.dayBonus ? ' · Game of the day +' + cn.dayBonus : ''),
          gmBreak:brk.map(b => ({ zh:b.zh, t:b.r + '/' + b.t, cls:b.r === b.t ? 'ok' : 'miss' })), gmHasBreak:brk.length > 0, gmNoBreak:!brk.length,
          gmWatch:g.kind === 'qf' ? (g.right >= QF_PASS ? (g.right === n ? 'Every one right' : 'Good ears') + (this.qfNextTitle(g.id) ? ' · ' + this.qfNextTitle(g.id) + ' is open' : ' · try it faster next time') : QF_PASS + ' of ' + n + ' opens the next step')
: weak ? 'To watch: ' + weak.zh + ' · ' + (g.kind === 'ta' || g.kind === 'fs' ? 'misses come first next time' : 'misses come back sooner') : 'Every one right',
          gmMissed:missed.map(c => ({ zh:c.zh, en:g.kind === 'fs' ? c.en + ' (' + c.a + ')' : c.audio ? c.a + ' · ' + c.py + (c.typed ? ' (you typed ' + c.typed + ')' : '') : c.en, why:c.why || '' })), gmHasMissed:missed.length > 0, gmNudged:(g.nudged || []).length ? 'Back in Review soon: ' + g.nudged.join(', ') : '', gmHasNudged:!!(g.nudged || []).length,
          gmAgain:this.gmAgain });
        return out;
      }
      // a game's own page: what is open, then the locked rounds folded into one line
      if (g.view === 'game' && GAME[g.game]) {
        const k = g.game, G = GAME[k], rows = rowsOf(k);
        const open = rows.filter(r => r.ready), locked = rows.filter(r => !r.ready);
        // Tell them apart: "Your mix-ups" sits above the sets (not counted as one of them) once you have played a round
        const mixN = k === 'ta' ? this.taMixPool(S).length : 0, mixRes = taRes('mix'), anyTa = k === 'ta' && (mixN > 0 || TA_SETS.some(s => { const r = taRes(s.id); return r && r.n; }));
        Object.assign(out, { gmMixShow:anyTa, gmMixReady:mixN >= TA_MIX_MIN, gmMixGo:this.taMixOpen, gmMixBtn:mixRes && mixRes.n ? 'Again' : 'Play',
          gmMixSub:mixN >= TA_MIX_MIN ? Math.min(mixN, TA_ROUND) + ' cards you got wrong before, from every set' : mixN ? mixN + ' of ' + TA_MIX_MIN + ' cards so far: the ones you get wrong in any set come back here' : 'Nothing to fix right now. Nice.' });
        Object.assign(out, { isGames:true, gmPage:true, gmCls:G.cls, gmGlyph:G.glyph, gmName:G.name, gmBlurb:G.blurb, gmCoinLine:coinLine(k), gmBack:this.taHub,
          gmRows:open, gmNoOpen:!open.length, gmProg:open.length + ' of ' + rows.length + ' open', gmProgW:Math.round(open.length / Math.max(1, rows.length) * 100) + '%',
          gmLocked:g.more ? locked : (k === 'qf' ? locked.slice(0, 1) : []), gmHasMore:locked.length > (k === 'qf' ? 1 : 0) && !g.more,
          gmMoreText:k === 'qf' ? '+ ' + (locked.length - 1) + ' more steps' : '+ ' + locked.length + ' locked ' + (k === 'ta' ? (locked.length === 1 ? 'set' : 'sets') : (locked.length === 1 ? 'round' : 'rounds')) + ': see what opens them',
          gmFsShow:k === 'fs', gmFsList:k !== 'fs' ? [] : FS_SETS.filter(s => s.lv <= TOPL).reduce((a, s) => a.concat(s.items.map((it, i) => ({ zh:it.zh, py:it.py, en:it.en, note:it.note, ex:it.ex[0].zh, exEn:it.ex[0].en,
            slowCls:S.playing === 'fsl.' + s.id + i ? 'on' : '', fastCls:S.playing === 'fsf.' + s.id + i ? 'on' : '',
            slow:() => { this.ttsUnlock(); this.sayAi(it.ex[0].zh, 'fsl.' + s.id + i, 0.8); }, fast:() => { this.ttsUnlock(); this.sayAi(it.ex[0].zh, 'fsf.' + s.id + i, 1.5); } }))), []),
          gmMore:() => this.setState({ gm:Object.assign({}, this.state.gm, { more:true }) }), gmHasLocked:(g.more ? locked : (k === 'qf' ? locked.slice(0, 1) : [])).length > 0 });
        return out;
      }
      // the hub: Game of the day, then a tile for each game with its progress
      const day = this.gmOfDay(S);
      Object.assign(out, { isGames:true, gmHub:true,
        gmDayShow:!!day, gmDaySub:day ? day.sub : '', gmDayGo:day ? day.go : null, gmDayDone:!!(day && day.done), gmDayCls:day ? GAME[day.kind].cls : '', gmDayGlyph:day ? GAME[day.kind].glyph : '',
        gmDayBtn:day && day.done ? 'Play again' : 'Play', gmDayNote:day ? (day.paid ? 'Done today. Its +' + GM_DAY + ' is in.' : '+' + GM_DAY + ' coins on top today') : '',
        gmTiles:['ta', 'mw', 'qf'].concat(FS_SETS.length ? ['fs'] : []).map(k => {
          const rows = rowsOf(k); const open = rows.filter(r => r.ready).length, played = rows.filter(r => r.played).length;
          return { cls:GAME[k].cls, glyph:GAME[k].glyph, name:GAME[k].name, go:() => this.gmGame(k), w:Math.round(open / Math.max(1, rows.length) * 100) + '%',
            line:open + ' of ' + rows.length + ' open', sub:played ? played + ' played' : open ? 'Ready to play' : 'Opens as you learn' };
        }) });
      return out;
    };
    qfNextTitle = (id) => { if (!NUMS) return ''; const i = NUMS.STEPS.findIndex(s => s.id === id); const nx = NUMS.STEPS[i + 1]; return nx && !(qfRes(nx.id) || {}).n ? nx.title : ''; };

    // ----- listening passages (a Path stop of kind "l") -----
    // only: one line index, or a list (a question whose answer needs two lines points at both)
    psgLines = (p, only) => (only == null ? p.lines : [].concat(only).map(i => p.lines[i]).filter(Boolean)).map(l => ({ text:l.zh, pitch:l.s === '男' ? 0.8 : 1.25 }));
    // GR2, grammar in the wild: with Show grammar on (person pref gshow), the grammar points of a passage's or scene's own level are underlined
    // in their lines (data/grammar-spots.js, built from content/grammar-spots.tsv, loaded the first time it is needed); a tap opens a sheet
    // with the point, its formula and a link to the lesson. Lessons say where on the Path their grammar shows up.
    gsOn = () => !!prefGet('gshow', false);
    gsToggle = () => { prefSet('gshow', !this.gsOn()); this.gsNeed(); this.setState({ vtick:(this.state.vtick || 0) + 1 }); };
    gsNeed = () => {
      if (window.SHANLU_GSPOTS || this.gsLoading || !window.ShanluData || !window.ShanluData.load) return;
      this.gsLoading = true;
      setTimeout(() => window.ShanluData.load(['data/grammar-spots.js'], () => { this.gsLoading = false; this.setState({ vtick:(this.state.vtick || 0) + 1 }); }), 0);
    };
    gsLoading = false;
    gsSegs = (zh, kind, id, key) => {
      const D = this.gsOn() ? window.SHANLU_GSPOTS : null;
      if (this.gsOn() && !D) this.gsNeed();
      const hits = D && D[kind] && D[kind][id] && D[kind][id][key];
      if (!hits || !hits.length) return [{ t:zh, on:false, off:true }];
      const own = new Array(zh.length).fill(-1);
      hits.forEach((h, n) => { for (let j = 1; j + 1 < h.length; j += 2) for (let c = h[j]; c < h[j + 1] && c < zh.length; c++) if (own[c] < 0) own[c] = n; });
      const segs = [];
      for (let i = 0; i < zh.length;) {
        let j = i; while (j < zh.length && own[j] === own[i]) j++;
        const n = own[i], t = zh.slice(i, j);
        if (n < 0) segs.push({ t, on:false, off:true });
        else { const h = hits[n], pt = gptReg()[h[0]]; segs.push({ t, on:true, off:false, cls:'gs gs' + (n % 4), lab:'Grammar: ' + (pt ? pt.title : h[0]), tap:() => this.gsOpen(h[0], zh, h) }); }
        i = j;
      }
      return segs;
    };
    gsOpen = (pid, zh, h) => { SFX.play('pop'); this.setState({ gsh:{ pid, zh, h } }); };
    gsClose = () => this.setState({ gsh:null });
    gsPlaces = (pids) => {   // where these points show up on the Path: [{ kind, title, lv }]
      const D = window.SHANLU_GSPOTS; if (!D) return [];
      const keys = []; pids.forEach(p => (D.seen[p] || []).forEach(k => { if (keys.indexOf(k) < 0) keys.push(k); }));
      return keys.map(k => ({ kind:k[0] === 'l' ? 'Listening' : 'Speaking', title:(D.at[k] || [0, k])[1], lv:'HSK ' + (D.at[k] || [0])[0], n:(D.at[k] || [0])[0] })).sort((a, b) => a.n - b.n);
    };
    gsVals = (S) => {
      const G = S.gsh, pt = G ? gptReg()[G.pid] : null;
      if (!G || !pt) return { gsShOn:false, gsSh:{ title:'', lv:'', formula:[], hasFormula:false, segs:[], py:'', hasLesson:false, open:() => {}, placesText:'', places:[], hasPlaces:false } };
      const L = lessonById(pt.lesson);
      const segs = []; let at = 0;
      for (let j = 1; j + 1 < G.h.length; j += 2) { if (G.h[j] > at) segs.push({ t:G.zh.slice(at, G.h[j]), on:false }); segs.push({ t:G.zh.slice(G.h[j], G.h[j + 1]), on:true }); at = G.h[j + 1]; }
      if (at < G.zh.length) segs.push({ t:G.zh.slice(at), on:false });
      const pl = this.gsPlaces([G.pid]);
      return { gsShOn:true, gsClose:this.gsClose, gsSh:{ title:pt.title, lv:'HSK ' + pt.level + ' grammar', formula:L ? gChips(L) : [], hasFormula:!!L,
        segs:segs.map(x => ({ t:x.t, cls:x.on ? 'gs-mk' : '' })),
        hasLesson:LESSON_AT[pt.lesson] !== undefined, open:() => { this.setState({ gsh:null }); this.openLessonById(pt.lesson); },
        placesText:pl.length > 1 ? 'It also shows up in ' + (pl.length - 1) + ' other ' + (pl.length - 1 === 1 ? 'place' : 'places') + ' on the Path.' : '', hasPlaces:pl.length > 1 } };
    };
    psgOpen = (id, from) => {   // from: 'listen' when opened from the Listening lab's list (Back then returns there), else the Path
      const p = PSG_BY[id]; if (!p) return;
      this.stopNative();
      const nx = p.next ? { at:p.next.at, ord:shuffle([0, 1, 2, 3]), pick:null, done:false, start:false } : null;   // "What comes next?": the first listen stops before line at
      this.setState({ psg:{ id, from:from === 'listen' ? 'listen' : 'path', stage:'intro', played:false, qi:0, pick:null, checked:false, ans:[], list:psgBuild(p), nx, otk:[], py:!!prefGet('psgpy', true), en:false, gain:0, right:0, t0:Date.now(), minRate:0 } });
      this.go('passage');
    };
    psgPlay = () => {
      const S = this.state; const g = S.psg; const p = g && PSG_BY[g.id]; if (!p) return;
      const r = psgSpeed();
      const nxOpen = g.nx && !g.nx.done;   // the first listen stops before the line to guess
      this.ttsUnlock(); this.speakLines(nxOpen ? p.lines.slice(0, g.nx.at).map(l => ({ text:l.zh, pitch:l.s === '男' ? 0.8 : 1.25 })) : this.psgLines(p), 'psg', r);
      // the slowest speed heard before the questions decides the fast-ear challenge
      const minRate = g.stage === 'intro' ? (g.minRate ? Math.min(g.minRate, r) : r) : g.minRate;
      const nz = g.stage === 'intro' && nzScene() ? Math.max(g.nz || 0, nzLevel()) : (g.nz || 0);   // D1: the loudest room it was heard in before the questions
      if (nxOpen) { this.setState({ psg:Object.assign({}, g, { nx:Object.assign({}, g.nx, { start:true }), minRate, nz }) }); return; }
      if (!g.played || minRate !== g.minRate || nz !== (g.nz || 0)) this.setState({ psg:Object.assign({}, g, { played:true, minRate, nz }) });
    };
    psgSetSpeed = (r) => {
      if (PSG_SPEEDS.indexOf(r) < 0 || r === psgSpeed()) return;
      prefSet('psgSpeed', r);
      const S = this.state; const g = S.psg;
      const live = S.playing === 'psg' || S.playing === 'psgl';
      if (live) { this.ttsRate = r; try { if (this.ttsEl) { this.ttsEl.playbackRate = r; this.ttsEl.preservesPitch = true; } } catch (e) {} }
      // slowing down while the conversation plays before the questions counts as hearing it slower
      const minRate = g && g.stage === 'intro' && live && S.playing === 'psg' && g.minRate ? Math.min(g.minRate, r) : g ? g.minRate : 0;
      this.setState(g ? { psg:Object.assign({}, g, { minRate }) } : {});
    };
    psgSpeedStep = () => { const i = PSG_SPEEDS.indexOf(psgSpeed()); this.psgSetSpeed(PSG_SPEEDS[(i + 1) % PSG_SPEEDS.length]); };
    psgAsk = () => { const g = this.state.psg; if (g && g.played && (!g.nx || g.nx.done)) { this.stopNative(); this.setState({ psg:Object.assign({}, g, { stage:'qs', qi:0, pick:null, checked:false, otk:[] }) }); } };
    // What comes next? (during the first listen): pick the next line, then hear the rest
    psgNxGo = () => { const g = this.state.psg; if (g && g.nx && g.nx.start && !g.nx.done) { this.stopNative(); this.setState({ psg:Object.assign({}, g, { stage:'next' }) }); } };
    psgNxPick = (k) => {
      const g = this.state.psg; if (!g || !g.nx || g.nx.pick !== null) return;
      const ok = g.nx.ord[k] === 0; SFX.play(ok ? 'ok' : 'bad');
      this.setState({ psg:Object.assign({}, g, { nx:Object.assign({}, g.nx, { pick:k, ok }) }) });
      if (!ok) this.nbLog();
      this.psgShowAns();
    };
    psgNxRest = () => {
      const g = this.state.psg; const p = g && PSG_BY[g.id]; if (!p || !g.nx || g.nx.pick === null) return;
      this.ttsUnlock(); this.speakLines(p.lines.slice(g.nx.at).map(l => ({ text:l.zh, pitch:l.s === '男' ? 0.8 : 1.25 })), 'psg', psgSpeed());
      this.setState({ psg:Object.assign({}, g, { stage:'intro', played:true, nx:Object.assign({}, g.nx, { done:true }) }) });
    };
    psgCur = () => { const g = this.state.psg; return g && g.list ? g.list[Math.min(g.qi, g.list.length - 1)] : null; };
    // the right answer's index among the shown options, for the kinds you answer with a tap
    psgRight = (it) => it.t === 'mc' || it.t === 'gram' ? it.ord.indexOf(0) : it.t === 'tf' ? ['对', '错', '没说'].indexOf(it.q.a) : it.t === 'who' ? (PSG_BY[this.state.psg.id].lines[it.line].s === '男' ? 0 : 1) : -1;
    psgDone1 = (ok, extra) => {
      const g = this.state.psg; SFX.play(ok ? 'ok' : 'bad');
      this.setState({ psg:Object.assign({}, g, extra || {}, { checked:true, ans:g.ans.concat([ok]) }) });
      if (!ok) this.nbLog();
      this.psgShowAns();
    };
    // after an answer, bring the answer box and its Next button into view (phones: no scrolling by hand)
    psgShowAns = (sel) => setTimeout(() => { try { const el = document.querySelector(typeof sel === 'string' ? sel : '.psg-ans .psg-ansb'); if (el) el.scrollIntoView({ block:'nearest', behavior:'smooth' }); } catch (e) {} }, 60);
    psgPick = (k) => {
      const g = this.state.psg; const it = this.psgCur(); if (!it || g.checked || g.stage !== 'qs') return;
      if (it.t === 'order') return;
      const n = it.t === 'tf' ? 3 : it.t === 'who' ? 2 : 4; if (k < 0 || k >= n) return;
      if (it.t === 'gram' && it.g.pid) { const seen = Object.assign({}, prefGet('gear', {}) || {}); seen[it.g.pid] = (+seen[it.g.pid] || 0) + 1; prefSet('gear', seen); dlogAdd('gram'); if (k === this.psgRight(it)) dlogAdd('gramok'); }
      this.psgDone1(k === this.psgRight(it), { pick:k });
    };
    // put the events in order: tap to add, tap a placed one to take it back
    psgOTap = (i) => { const g = this.state.psg; if (!g || g.checked) return; const o = g.otk.indexOf(i) >= 0 ? g.otk.filter(x => x !== i) : g.otk.concat([i]); this.setState({ psg:Object.assign({}, g, { otk:o }) }); };
    psgOCheck = () => { const g = this.state.psg; const it = this.psgCur(); if (!it || g.checked || g.otk.length !== it.ord.length) return; this.psgDone1(g.otk.every((x, j) => it.ord[x] === j)); };
    psgHearLine = () => {
      const g = this.state.psg; const p = g && PSG_BY[g.id]; const it = this.psgCur(); if (!p || !it) return;
      this.ttsUnlock(); this.speakLines(this.psgLines(p, psgItemLines(p, it)), 'psgl', psgSpeed());
      if (!g.checked && g.minRate && psgSpeed() < g.minRate) this.setState({ psg:Object.assign({}, g, { minRate:psgSpeed() }) });   // a slower replay before answering counts for the rung
    };
    psgNext = () => {
      const S = this.state; const g = S.psg; const p = g && PSG_BY[g.id]; if (!p || !g.checked) return;
      if (g.qi + 1 < g.list.length) { this.setState({ psg:Object.assign({}, g, { qi:g.qi + 1, pick:null, checked:false, otk:[] }) }); return; }
      const all = g.ans.concat(g.nx ? [!!g.nx.ok] : []);
      const right = all.filter(Boolean).length, n = all.length; const prev = psgRes(p.id);
      const was = psgRung(prev), now = right === n ? Math.max(was, rungOf(g.minRate || 0)) : was;   // speed rungs: all right after hearing it only at that speed or faster
      const rungGain = rungPay('psg', was, now);
      const gain = (prev ? right * PSG_AGAIN : right * PSG_COIN + (right === n ? PSG_BONUS : 0)) + rungGain;   // the first time pays most, so a passage is not a coin farm
      const better = !prev || right / n >= (prev.b || 0) / (prev.k || p.qs.length);
      prefSet('psg.' + p.id, Object.assign({ b:better ? right : prev.b, k:better ? n : (prev.k || p.qs.length), n:(prev ? prev.n : 0) + 1 }, now ? { r:now } : {}, now >= 1.25 ? { f:1 } : {}));
      if (right === n) SFX.play('ok');
      if (right === n && (g.nz || 0) >= 2) this.nzWin();
      this.setState({ psg:Object.assign({}, g, { stage:'done', right, total:n, gain, first:!prev, rungUp:now > was ? now : 0, rungGain }), xp:S.xp + gain, dayXp:S.dayXp + gain, dayMin:S.dayMin + Math.max(2, Math.round((Date.now() - g.t0) / 60000)) });
    };
    psgAgain = () => { const g = this.state.psg; if (g) this.psgOpen(g.id, g.from); };
    psgBack = () => { const g = this.state.psg; this.stopNative(); if (g && g.from === 'listen') { this.setState({ lmode:'psg' }); this.go('listen'); } else this.go('path'); };
    // Listening lab > Conversations: every passage you have heard on a Path (any level), to listen to and answer again.
    // The level on screen comes first, then the others from the top down; ones with a question missed say so.
    lpsgVals = () => {
      const role = !!this.state.lrole;
      const all = window.SHANLU_PASSAGES || {}; const cur = LV || Math.max.apply(null, LVLS);
      const lvs = Object.keys(all).map(Number).sort((a, b) => (a === cur ? -1 : b === cur ? 1 : b - a));
      let heard = 0, left = 0;
      const groups = lvs.map(n => {
        const rows = [];
        (all[n] || []).forEach(p => {
          const r = psgRes(p.id); if (!r) { if (LVLS.indexOf(n) >= 0) left++; return; }
          heard++; const k = r.k || p.qs.length; const rg = psgRung(r);
          if (role) {   // Take a role (S2): your best per role
            const rr = prefGet('role.' + p.id, {}) || {}; const done = ['女', '男'].filter(x => rr[x]);
            const best = done.map(x => (x === '女' ? 'woman ' : 'man ') + rr[x].b + '/' + rr[x].n).join(' · ');
            rows.push({ t:p.title, d:done.length ? 'Said right: ' + best : 'Not played yet', miss:false, missT:'', all:done.length > 0 && done.every(x => rr[x].b >= rr[x].n), fresh:!done.length, fn:() => this.roleOpen(p.id) });
            return;
          }
          rows.push({ t:p.title, d:'Best ' + r.b + ' of ' + k + ' right' + (r.n > 1 ? ' · heard ' + r.n + ' times' : '') + (rg ? ' · ' + rungX(rg) + ' rung' : ''),
            miss:r.b < k, missT:(k - r.b) + ' missed', all:r.b >= k, fn:() => this.psgOpen(p.id, 'listen') });
        });
        if (role) rows.sort((a, b) => (b.fresh ? 1 : 0) - (a.fresh ? 1 : 0));   // not played as a role yet: first
        else rows.sort((a, b) => (b.miss ? 1 : 0) - (a.miss ? 1 : 0));   // missed something: first
        return { h:'HSK ' + n, rows, n:rows.length };
      }).filter(g => g.n);
      return { lpsgGroups:groups, lpsgNone:!heard, lpsgSome:!!heard,
        lpsgSub:!heard ? '' : role ? 'Be one of the two speakers: the other one\'s lines play, and you say yours from the English. Each line is checked.' : plural2(heard, 'conversation', 'conversations') + ' heard on your Path. Tap one to listen and answer again (a try after the first pays 2 coins per right answer).',
        lpsgQCls:role ? '' : 'on', lpsgRoleCls:role ? 'on' : '', lpsgSetQ:() => this.setState({ lrole:false }), lpsgSetRole:() => this.setState({ lrole:true }),
        lpsgLeft:left ? plural2(left, 'more is', 'more are') + ' waiting on your ' + (LV ? 'HSK ' + LV + ' ' : '') + 'Path.' : '', lpsgHasLeft:!!left, lpsgGoPath:() => this.go('path') };
    };
    psgTog = (k) => { const g = this.state.psg; if (!g) return; if (k === 'py') prefSet('psgpy', !g.py); this.setState({ psg:Object.assign({}, g, { [k]:!g[k] }) }); };   // pinyin on/off is remembered (pref psgpy, on by default)
    // the speed-rung ladder shown on a passage (before you answer) and on a Dictation clip. best: the rung already cleared;
    // heard: the slowest speed heard on this try (0 when nothing has played yet)
    rungView = (kind, best, show, heard) => {
      const next = rungNext(best), pay = next ? RUNG_COIN[kind][next] || 0 : 0, can = heard ? rungOf(heard) : 0;
      const what = kind === 'psg' ? 'every question' : 'every word';
      const text = !next ? 'Every speed rung cleared. That is a fast ear.'
        : heard && can > best ? 'This try counts for the ' + rungX(can) + ' rung' + (rungPay(kind, best, can) ? ' (+' + rungPay(kind, best, can) + ' coins)' : '') + ' if you get ' + what + ' right.'
        : heard ? 'You heard it at ' + rungX(heard) + ', so this try cannot climb past ' + (best ? 'your ' + rungX(best) + ' rung' : 'the ' + rungX(can || 0.8) + ' rung') + '. Speed up and play it again to climb.'
        : 'Next rung: ' + rungX(next) + '. Get ' + what + ' right after hearing it only at ' + rungX(next) + ' or faster' + (pay ? ' for +' + pay + ' coins' : '') + '.';
      return { show, text, cls:heard && can <= best && next ? 'off' : (heard ? 'on' : ''),
        steps:RUNGS.map(r => ({ label:rungX(r), cls:r <= best ? 'got' : r === next ? 'next' : '', mark:r <= best ? '✓' : '' })) };
    };
    psgVals = (S) => {
      const g = S.psg; const p = g && PSG_BY[g.id];
      const out = { isPassage:false, psgIntro:false, psgIsQ:false, psgIsNext:false, psgIsDone:false, psgOpts:[], psgNxOpts:[], psgLines:[], psgChecked:false, psgRg:{ show:false, steps:[] }, psgOPicked:[], psgOBank:[], psgAnsLines:[] };
      if (S.screen !== 'passage' || !p) return out;
      const list = g.list || []; const n = list.length + (g.nx ? 1 : 0);
      const it = list[Math.min(g.qi, list.length - 1)] || { t:'mc', q:p.qs[0], ord:[0, 1, 2, 3] };
      const who = (sx) => (sx === '男' ? '男' : '女');
      const lineRow = (i) => { const l = p.lines[i]; return { who:who(l.s), zh:l.zh, py:l.py, segs:this.gsSegs(l.zh, 'l', p.id, 'line.' + i) }; };
      const nxOpen = !!(g.nx && !g.nx.done);
      // the question on screen, by kind
      const KIND = { mc:it.k === 'infer' ? "What's going on?" : 'Question', tf:'True, false or not said?', who:'Who said it?', order:'Put them in order', gram:'Grammar by ear' };
      let qzh = '', qpy = '', qen = '', opts = [], verdict = '', lines = psgItemLines(p, it), extraAns = '';
      const right = this.psgRight(it);
      const optCls = (k) => g.checked ? (k === right ? 'right' : k === g.pick ? 'wrong' : '') : '';
      if (it.t === 'mc') {
        qzh = it.q.zh; qpy = it.q.py; qen = it.q.en;
        opts = it.ord.map((oi, k) => ({ k:k + 1, zh:it.q.opts[oi].zh, py:it.q.opts[oi].py, pick:() => this.psgPick(k), cls:optCls(k) }));
        verdict = g.checked && g.pick === right ? 'Right! You heard it here:' : 'Not quite. It is ' + it.q.opts[0].zh + ':';
      } else if (it.t === 'tf') {
        qzh = it.q.zh; qpy = it.q.py; qen = it.q.en;
        opts = [['对', 'True'], ['错', 'False'], ['没说', 'Not said']].map((x, k) => ({ k:k + 1, zh:x[0], py:x[1], pick:() => this.psgPick(k), cls:optCls(k) }));
        const why = it.q.a === '没说' ? 'The conversation never says this.' : it.q.a === '对' ? 'It is true. You can hear it here:' : 'It is false. You can hear it here:';
        verdict = (g.checked && g.pick === right ? 'Right! ' : 'Not quite. ') + why;
      } else if (it.t === 'who') {
        const l = p.lines[it.line]; qzh = l.zh; qpy = l.py; qen = l.en;
        opts = [['男的', 'the man'], ['女的', 'the woman']].map((x, k) => ({ k:k + 1, zh:x[0], py:x[1], pick:() => this.psgPick(k), cls:optCls(k) }));
        verdict = (g.checked && g.pick === right ? 'Right! ' : 'Not quite. ') + (l.s === '男' ? 'The man' : 'The woman') + ' said it:';
      } else if (it.t === 'gram') {
        qzh = ''; qen = 'Play the line and pick the grammar pattern you hear in it.';
        opts = it.ord.map((oi, k) => ({ k:k + 1, zh:it.g.labels[oi], py:'', pick:() => this.psgPick(k), cls:optCls(k) + ' gopt' }));
        verdict = (g.checked && g.pick === right ? 'Right! ' : 'Not quite. ') + 'The pattern is ' + it.g.labels[0] + ':';
      } else if (it.t === 'order') {
        qzh = ''; qen = 'Tap them in the order they happen.';
        verdict = (g.checked && g.ans[g.ans.length - 1] ? 'Right! ' : 'Not quite. ') + 'This is the order:';
        extraAns = p.order.map((o, i) => (i + 1) + '. ' + o.zh).join('  ');
      }
      const okNow = g.checked && !!g.ans[g.ans.length - 1];
      // what comes next (during the first listen)
      const nxRight = g.nx ? g.nx.ord.indexOf(0) : -1;
      const nxOpts = g.nx ? g.nx.ord.map((oi, k) => { const o = oi === 0 ? p.lines[g.nx.at] : p.next.opts[oi - 1]; return { k:k + 1, zh:o.zh, py:o.py, pick:() => this.psgNxPick(k), cls:g.nx.pick === null ? '' : k === nxRight ? 'right' : k === g.nx.pick ? 'wrong' : '' }; }) : [];
      const nxWho = g.nx ? (p.lines[g.nx.at].s === '男' ? 'the man (男)' : 'the woman (女)') : '';
      Object.assign(out, {
        isPassage:true, psgCardCls:(g.stage === 'qs' && g.checked) || (g.stage === 'next' && g.nx && g.nx.pick !== null) ? 'ckd' : '', psgBack:this.psgBack, psgBackTo:g.from === 'listen' ? 'Listening' : 'Path', psgBackBtn:g.from === 'listen' ? 'Back to the list' : 'Back to the Path', psgKick:'Listening · HSK ' + p.lv, psgTitle:p.title, psgScene:p.scene, psgQn:n,
        psgStep:g.stage === 'qs' ? 'Question ' + (g.qi + 1 + (g.nx ? 1 : 0)) + ' of ' + n : g.stage === 'done' ? 'Done' : g.stage === 'next' ? 'Question 1 of ' + n : p.lines.length + ' lines',
        psgIntro:g.stage === 'intro', psgIsQ:g.stage === 'qs', psgIsNext:g.stage === 'next', psgIsDone:g.stage === 'done',
        psgPlay:this.psgPlay, psgPlayCls:(g.stage === 'intro' && !g.played && !(g.nx && g.nx.start) ? 'pri' : '') + (S.playing === 'psg' ? ' on' : ''),
        psgPlayText:S.playing === 'psg' ? 'Playing…' : nxOpen ? (g.nx.start ? 'Play the start again' : 'Play the start') : g.played ? 'Play again' : 'Play the conversation',
        psgNxOpen:nxOpen && g.stage === 'intro', psgNoNx:!(nxOpen && g.stage === 'intro'), psgNxGo:this.psgNxGo, psgNxOff:!(g.nx && g.nx.start),
        psgHowText:g.nx ? 'Listen first: there is no text yet. The conversation stops partway and you guess what comes next, then you hear the rest and answer ' + (n - 1) + ' questions.' : 'Listen first: there is no text yet. Then answer ' + n + ' questions. You can play it again as often as you like.',
        psgNxWho:nxWho, psgNxOpts:nxOpts, psgNxPicked:!!(g.nx && g.nx.pick !== null), psgNxCls:g.nx && g.nx.ok ? 'right' : 'wrong',
        psgNxVerdict:g.nx && g.nx.pick !== null ? (g.nx.ok ? 'Right! That is what comes next.' : 'Not quite. This is what comes next:') : '', psgNxLine:g.nx ? lineRow(g.nx.at) : { who:'', zh:'', py:'', segs:[] }, psgNxRest:this.psgNxRest,
        psgAsk:this.psgAsk, psgAskOff:!g.played,
        psgSpeeds:PSG_SPEEDS.map(r => ({ v:String(r), label:rungX(r), sel:r === psgSpeed(), cls:r === psgSpeed() ? 'on' : '', pressed:r === psgSpeed() ? 'true' : 'false', fn:() => this.psgSetSpeed(r) })),
        psgSpeedSel:(e) => this.psgSetSpeed(Number(e.target.value)),
        // the <select>s list their options in index.html (Safari drops template tags inside a <select>), so each option gets its own flag
        ...Object.fromEntries(PSG_SPEEDS.map((r, i) => ['psgSp' + i, r === psgSpeed()])),
        psgRg:this.rungView('psg', psgRung(psgRes(p.id)), g.stage === 'intro', g.played ? g.minRate : 0),
        psgShowPy:!!g.py, psgShowEn:!!g.en, psgPyCls:g.py ? 'on' : '', psgPyOn:g.py ? 'true' : 'false', psgEnCls:g.en ? 'on' : '', psgEnOn:g.en ? 'true' : 'false', gsCls:this.gsOn() ? 'on' : '', gsOnS:this.gsOn() ? 'true' : 'false',
        psgOptsCls:opts.length && opts.every(o => [...String(o.zh)].length <= 4) ? 'two' : '', psgNxOptsCls:nxOpts.length && nxOpts.every(o => [...String(o.zh)].length <= 4) ? 'two' : '', psgTogPy:() => this.psgTog('py'), psgTogEn:() => this.psgTog('en'),
        psgPyBtn:g.py ? 'Hide pinyin' : 'Show pinyin', psgEnBtn:g.en ? 'Hide English' : 'Show English',
        psgQKind:KIND[it.t], psgQzh:qzh, psgHasQzh:!!qzh, psgQpy:qpy, psgQen:qen, psgEnAlways:it.t === 'gram' || it.t === 'order',
        psgHasOpts:it.t === 'mc' || it.t === 'tf' || it.t === 'who' || it.t === 'gram', psgOpts:opts,
        psgIsOrder:it.t === 'order', psgCanHear:it.t === 'gram' && !g.checked,
        psgOPicked:it.t === 'order' ? g.otk.map(i => ({ zh:p.order[it.ord[i]].zh, py:p.order[it.ord[i]].py, fn:() => this.psgOTap(i) })) : [],
        psgOBank:it.t === 'order' ? it.ord.map((oi, i) => ({ zh:p.order[oi].zh, py:p.order[oi].py, cls:g.otk.indexOf(i) >= 0 ? 'used' : '', fn:() => this.psgOTap(i) })) : [],
        psgONone:it.t === 'order' && !g.otk.length, psgOCheck:this.psgOCheck, psgOOff:it.t !== 'order' || g.otk.length !== it.ord.length || g.checked,
        psgChecked:g.stage === 'qs' && g.checked, psgAnsCls:okNow ? 'right' : 'wrong', psgVerdict:verdict, psgExtraAns:extraAns, psgHasExtra:!!extraAns,
        psgAnsLines:lines.map(lineRow), psgHearLine:this.psgHearLine, psgHearText:lines.length > 1 ? 'Hear those lines' : 'Hear that line', psgHasHear:lines.length > 0,
        psgNext:this.psgNext, psgNextText:g.qi + 1 < list.length ? 'Next question' : 'See how you did',
        psgScore:(g.right || 0) + ' of ' + (g.total || n) + ' right',
        psgScoreSub:(g.gain ? '+' + g.gain + ' coins' + ([g.first && g.right === g.total ? 'all right: +' + PSG_BONUS : '', g.rungGain ? rungX(g.rungUp) + ' rung: +' + g.rungGain : ''].filter(Boolean).map(x => ' (' + x + ')').join('')) : 'No coins this time')
          + (g.rungUp && !g.rungGain ? '. New speed rung: ' + rungX(g.rungUp) : ''),
        gsBtn:this.gsOn() ? 'Hide grammar' : 'Show grammar', gsTog:this.gsToggle,
        psgLines:p.lines.map((l, i) => ({ who:who(l.s), zh:l.zh, py:l.py, en:l.en, segs:this.gsSegs(l.zh, 'l', p.id, 'line.' + i), cls:p.qs.some(x => [].concat(x.line).indexOf(i) >= 0) ? 'ans' : '',
          play:() => { this.ttsUnlock(); this.speakLines(this.psgLines(p, i), 'psgl', psgSpeed()); } })),
        psgAgain:this.psgAgain, psgReport:report('Listening passage ' + p.id, p.title)
      });
      return out;
    };

    // what the Path and the stop lesson show (the same keys every time, empty when the screen is not open)
    pathVals = (S) => {
      const sh0 = { kick:'', title:'', isDone:false, isW:false, isG:false, words:[], sub:'', cta:'', go:() => {}, hasNote:false, note:'', hasAlt:false, altText:'', hasBest:false, best:'' };
      const out = {
        isPath:S.screen === 'path', isPlesson:S.screen === 'plesson',
        pthHas:PATH_LVLS.length > 0, pthNone:!PATH_LVLS.length, pthHasTabs:PATH_LVLS.length > 1, pthTabs:[], pthSub:'', pthPct:'0%', pthName:'', pthBlurb:'', pthKCls:'', pthHasHero:false, pthHeroImg:'', pthHasTag:false, pthTag:'', pthRailPct:'0%',
        pthHasNext:false, pthAllDone:false, pthNextKick:'', pthNextTitle:'', pthNextSub:'', pthNextWords:'', pthNextBtn:'', pthNextGo:() => {},
        pthUnits:[], pthSheet:false, pthSh:sh0, pthClose:this.pathClose, pthAlt:this.pathAlt,
        pthFoldShow:false, pthFoldOpen:false, pthFoldText:'', pthFoldToggle:() => {}, pthJumpShow:false, pthJumpCls:'', pthJumpText:'', pthJump:() => {},
        pthSummit:false, smt:{ cls:'', title:'', sub:'', btn:'', go:() => {}, locked:false, unlocked:false, passed:false, early:() => {}, art:artUri('summit'), pct:'0%', hint:'' }
      };
      if (S.screen === 'path') {
        const lv = this.pathLevel(); const us = PATH_U[lv] || []; const nxt = pathNext(S, lv);
        let nTotal = 0, nDone = 0, wTotal = 0, wStart = 0;
        us.forEach(u => u.stops.forEach(st => { nTotal++; if (stopState(S, st) === 'done') nDone++; stopWords(st).forEach(z => { wTotal++; if (wStarted(S, z)) wStart++; }); }));
        out.pthName = 'HSK ' + lv + ' path'; out.pthBlurb = (PATH[lv] || {}).blurb || '';
        const th = (PATH[lv] || {}).theme || null;     // the look of this level: a day in a city (HSK 1), a rail line (HSK 2), a semester of chapters (HSK 3), a year of 24 solar terms (HSK 4), a climb up the five great mountains (HSK 5), the Silk Road (HSK 6)
        if (th) {
          out.pthKCls = 'k-' + th.kind; out.pthName = th.name; out.pthBlurb = th.blurb; out.pthHasTag = true; out.pthTag = 'HSK ' + lv + ' · ' + th.tag;
          out.pthHeroImg = PSCENE[th.hero] || ''; out.pthHasHero = !!out.pthHeroImg;
        }
        out.pthTabs = PATH_LVLS.map(n => ({ label:'HSK ' + n, cls:n === lv ? 'on' : '', fn:() => this.pathSetLevel(n) }));
        out.pthSub = nDone + ' of ' + nTotal + ' stops done · ' + wStart + ' of ' + wTotal + ' words started';
        out.pthPct = (nTotal ? Math.round(nDone / nTotal * 100) : 0) + '%';
        out.pthAllDone = !nxt && nTotal > 0;
        // the summit: the level exam is the last stop of every level's path, also in All levels and on another level's tab. It opens when that path
        // is nearly done (80%; "Open it early" before that); passing it plants the flag and opens the next level. The exam runs on its own level, so
        // a summit of another level switches to that level first (examAt)
        const lvExam = window['HSK' + lv + '_EXAM'];
        if (lvExam && LVL.unlocked(lv)) {
          const frac = nTotal ? nDone / nTotal : 0, passed = LVL.levelPassed(lv), open = passed || frac >= 0.8, nm = 'HSK ' + lv;
          out.pthSummit = true;
          out.smt = {
            cls:passed ? 'passed' : open ? 'open' : 'locked', passed, locked:!open, unlocked:open, title:nm + ' level exam',
            sub:passed ? nm + ' is behind you.' + (lv < LVL.MAX_LEVEL ? ' HSK ' + (lv + 1) + ' is open.' : '') : open ? 'You are near the top. Pass ' + passSecs(lv) + ' (' + LVL.PASS_PCT + '% in each) to plant the flag' + (lv < LVL.MAX_LEVEL ? ' and open HSK ' + (lv + 1) + '.' : '.') : 'The summit opens when the path is 80% done. You are at ' + Math.round(frac * 100) + '%.',
            btn:passed ? 'Take it again' : 'See the exam', go:() => this.examAt(lv), early:() => this.examAt(lv), art:artUri('summit'), pct:Math.round(frac * 100) + '%', hint:open ? '' : 'Open it early'
          };
        }
        if (nxt) {
          const ws = stopWords(nxt.st); const state = stopState(S, nxt.st);
          out.pthHasNext = true; out.pthNextKick = 'Next on your path · Unit ' + (nxt.ui + 1) + ': ' + nxt.u.title;
          out.pthNextTitle = stopTitle(nxt.st);
          out.pthNextSub = nxt.st.k === 'w' ? ws.length + ' words:' : nxt.st.k === 's' ? 'Say it out loud with Mingming, ' + (SCEN[SCEN_AT[nxt.st.s]].you.length) + ' turns' : nxt.st.k === 'l' ? 'Listen to a conversation, then answer ' + psgQN(PSG_BY[nxt.st.l]) + ' questions' : 'A grammar lesson, about 4 minutes';
          out.pthNextWords = nxt.st.k === 'w' ? ws.slice(0, 4).join(' · ') + (ws.length > 4 ? ' …' : '') : '';
          out.pthNextBtn = nxt.st.k === 'g' ? 'Open the lesson' : nxt.st.k === 's' ? 'Step into the scene' : nxt.st.k === 'l' ? 'Start listening' : state === 'part' ? 'Continue' : 'Start';
          out.pthNextGo = () => this.pathStart(nxt.st.id);
        }
        const unitDone = us.map(u => u.stops.every(st => stopState(S, st) === 'done'));
        if (th && (th.kind === 'rail' || th.kind === 'terms' || th.kind === 'peaks' || th.kind === 'road')) out.pthRailPct = (us.length > 1 ? Math.round(Math.min(unitDone.filter(Boolean).length, us.length - 1) / (us.length - 1) * 100) : 0) + '%';
        // finished units before the one you are on fold into one line ("✓ 8 units done"), until asked to show them
        const foldN = nxt ? unitDone.slice(0, nxt.ui).reduce((a, d, i) => (a === i && d ? i + 1 : a), 0) : 0;
        const showDone = !!S.pthShowDone;
        out.pthFoldShow = foldN >= 2; out.pthFoldOpen = showDone;
        out.pthFoldText = showDone ? 'Hide the ' + foldN + ' finished units' : '✓ ' + foldN + ' units done · ' + us.slice(0, foldN).reduce((a, u) => a + u.stops.length, 0) + ' stops. Show them';
        out.pthFoldToggle = () => this.setState({ pthShowDone:!showDone });
        const folded = (ui) => foldN >= 2 && !showDone && ui < foldN;
        // the jump button: shows when the stop you are on is off screen (watched by pathJumpWatch after each draw)
        out.pthJumpShow = !!nxt; out.pthJumpCls = this.pjShow ? 'show' : ''; out.pthJumpText = this.pjDir === 'up' ? '↑ My next stop' : '↓ My next stop'; out.pthJump = this.pathJump;
        const seenGroup = {}; const cando = candoGet();
        out.pthUnits = us.map((u, ui) => {
          if (folded(ui)) return { id:u.id, cls:'folded', folded:true, hasBand:false, stops:[], dlg:[], hasDlg:false, open:false, hasFin:false, fin:{}, toggle:() => {} };
          const states = u.stops.map(st => stopState(S, st));
          const tu = th && th.units ? th.units[u.id] : null;
          const grp = th && th.groups ? th.groups.find(g => { const a = us.findIndex(x => x.id === g.from), b = us.findIndex(x => x.id === g.to); return a >= 0 && ui >= a && ui <= b; }) : null;
          const first = !!grp && !seenGroup[grp.id]; if (grp) seenGroup[grp.id] = 1;   // (a folded unit returns above, so the band goes on the group's first unit that shows)
          const gIdx = grp ? us.map((x, xi) => xi).filter(xi => { const a = us.findIndex(y => y.id === grp.from), b = us.findIndex(y => y.id === grp.to); return xi >= a && xi <= b; }) : [];
          const gN = gIdx.length, gF = gIdx.filter(folded).length;   // units of the group folded into "✓ N units done" above: the header says so, instead of counting them as if they were below
          const th0 = th ? th.kind : '';
          const lines = th0 === 'story' && tu && tu.lines ? tu.lines : [];
          const nd = states.filter(x => x === 'done').length;
          const open = S.pu[u.id] !== undefined ? S.pu[u.id] : (!!nxt && (ui === nxt.ui || ui === nxt.ui + 1));
          return {
            id:u.id, num:th0 === 'rail' && tu ? tu.ch : th0 === 'terms' && tu ? tu.zh : ui + 1, numCls:th0 === 'rail' ? 'zh big' : th0 === 'terms' ? 'zh term' : th0 === 'peaks' ? 'pk' : th0 === 'road' ? 'rd' : '', title:u.title, blurb:u.blurb, prog:nd + ' of ' + u.stops.length, open, cls:(nd === u.stops.length ? 'done' : nxt && ui === nxt.ui ? 'cur' : ''),
            trailStyle:tu && PTILE[tu.tile] ? 'background-image:url("' + PTILE[tu.tile] + '"),linear-gradient(180deg,' + ((tu.bg || (grp && grp.bg) || ['#EDF0EC', '#EDF0EC'])[0]) + ',' + ((tu.bg || (grp && grp.bg) || ['#EDF0EC', '#EDF0EC'])[1]) + ')' : '',
            hasKick:!!tu && th0 !== '' && th0 !== 'day', kick:!tu ? '' : th0 === 'day' ? '' : th0 === 'rail' ? 'Station ' + (ui + 1) + ' · ' + tu.py : th0 === 'terms' ? tu.py + ' · ' + tu.en + ' · c. ' + tu.date : th0 === 'peaks' || th0 === 'road' ? tu.stage + ' · ' + tu.zh + ' · ' + tu.py + ' · ' + tu.en : 'Chapter ' + (ui + 1) + ' · ' + (tu.place || ''),
            hasScene:(th0 === 'day' || th0 === 'terms' || th0 === 'peaks' || th0 === 'road') && !!tu && !!tu.scene, scene:tu && tu.scene || '',
            hasBand:first, bandImg:grp && PSCENE[grp.scene] || '', bandZh:grp && grp.zh || '', bandTitle:grp ? (grp.sub ? grp.title + ' · ' + grp.sub : grp.title) : '', bandSub:'', bandN:gN + (gN === 1 ? ' unit' : ' units') + (gF ? ' · ' + gF + ' done' : ''), hasBandLine:!!grp && !!grp.line, bandLine:grp && grp.line || '',
            hasDlg:open && lines.length > 0, dlg:lines.map((l, li) => ({ who:l.who, zh:l.zh, py:l.py, en:l.en, cls:l.who === '你' ? 'me' : '', playCls:S.playing === 'pd:' + u.id + li ? 'on' : '', say:() => this.say(l.zh, 'pd:' + u.id + li) })),
            isDone:nd === u.stops.length, toggleText:open ? 'Hide' : 'Show', toggle:() => this.pathUnitToggle(u.id, !open),
            hasFin:open && !!finAll()[u.id], fin:(() => {   // P1: the unit's chapter finale, after its last stop
              const f = finAll()[u.id]; if (!open || !f) return {};
              const got = cando[u.id], all = nd === u.stops.length;
              return { glyph:f.g, can:f.can, got:!!got, cls:(got ? 'got' : all ? 'ready' : '') + ' cd-l' + finLv(u.id), tilt:'transform:rotate(' + cdTilt(u.id) + 'deg)',
                kick:got ? 'Stamped · ' + cdDate(got.t) : 'Chapter finale', sub:got ? 'In your can-do book.' : all ? 'A short role-play with Mingming: three goals, about 5 minutes.' : 'Best after the unit\'s stops, but you can try it now.',
                btn:got ? 'Play again' : 'Play the finale', btnCls:got ? 'linkbtn' : 'btn', warmOn:!got, go:() => this.finOpen(u.id), warm:() => this.finWarm(u.id), book:() => { this.setState({ cdLv:finLv(u.id), cdSel:u.id }); this.go('cando'); } };
            })(),
            stops:open ? u.stops.map((st, si) => {
              const state = states[si]; const isCur = !!nxt && nxt.st.id === st.id; const ws = stopWords(st);
              const x = PATH_XS[si % PATH_XS.length], xp = PATH_XS[(si + PATH_XS.length - 1) % PATH_XS.length];
              return {
                id:st.id, isW:st.k === 'w', isG:st.k === 'g', isS:st.k === 's', glyph:st.k === 'w' ? ws[0].charAt(0) : st.k === 's' ? '说' : st.k === 'l' ? '听' : '语', title:stopTitle(st),
                sub:st.k === 'w' ? ws.slice(0, 3).join(' · ') + (ws.length > 3 ? ' …' : '') : st.k === 's' ? SCEN[SCEN_AT[st.s]].sub : st.k === 'l' ? 'Listening' : 'Grammar',
                meta:st.k === 'l' ? (state === 'done' ? 'Heard it · ' + psgBestT(st.l) + ' right' + (psgRung(psgRes(st.l)) ? ' · ' + rungX(psgRung(psgRes(st.l))) : '') : 'Listen · ' + psgQN(PSG_BY[st.l]) + ' questions') : st.k === 'w' ? ws.length + ' words' + (state === 'part' ? ' · ' + ws.filter(z => wStarted(S, z)).length + ' started' : '') : st.k === 's' ? (state === 'done' ? 'Said it' : 'Speak · ' + SCEN[SCEN_AT[st.s]].you.length + ' turns') : (state === 'done' ? 'Passed' : state === 'part' ? 'Best ' + (S.gres[st.g] || 0) + '%' : 'Lesson'),
                cls:(state === 'done' ? 'done' : isCur ? 'cur' : state === 'part' ? 'part' : '') + (st.k === 'g' ? ' g' : st.k === 's' ? ' sp' : st.k === 'l' ? ' sp ls' : '') + (S.pstop === st.id ? ' sel' : ''),
                state, isDone:state === 'done', isCur, nodeStyle:'left:' + x + '%',
                labelStyle:x <= 50 ? 'left:calc(' + x + '% + 50px);width:calc(' + (100 - x) + '% - 58px);text-align:left' : 'right:calc(' + (100 - x) + '% + 50px);width:calc(' + x + '% - 58px);text-align:right',
                hasLink:si > 0, curve:'M ' + xp + ' 0 C ' + xp + ' 52 ' + x + ' 52 ' + x + ' 104', linkCls:states[si - 1] === 'done' ? 'on' : '',
                aria:stopTitle(st) + ', ' + (state === 'done' ? 'done' : isCur ? 'next' : state === 'part' ? 'started' : 'not started'),
                pick:() => this.pathSelect(st.id)
              };
            }) : []
          };
        });
        const hit = S.pstop ? STOP_BY[S.pstop] : null;
        if (hit) {
          const st = hit.st; const state = stopState(S, st); const ws = stopWords(st);
          const L = st.k === 'g' ? LESSONS[LESSON_AT[st.g]] : null; const SC = st.k === 's' ? SCEN[SCEN_AT[st.s]] : null; const PS = st.k === 'l' ? PSG_BY[st.l] : null;
          out.pthSheet = true;
          out.pthSh = {
            kick:'Unit ' + (hit.ui + 1) + ': ' + hit.u.title + ' · Stop ' + (hit.si + 1) + ' of ' + hit.u.stops.length,
            title:stopTitle(st), isW:st.k === 'w', isG:st.k === 'g', isS:st.k === 's', isDone:state === 'done',
            goalList:SC ? SC.goals.map(t => ({ t })) : [],
            words:ws.map(z => ({ zh:z, py:BANK[z].py, en:BANK[z].en, mark:wStarted(S, z) ? 'learned' : '', cls:wStarted(S, z) ? 'on' : '' })),
            sub:PS ? PS.scene + ' Listen as often as you like, then ' + psgQN(PS) + ' questions · about 5 min' : SC ? 'Say your lines out loud, Mingming answers · about 5 min' : L ? L.catBlurb || L.cat || '' : (state === 'done' ? 'Met already · practise any time' : 'About ' + Math.max(3, Math.round(ws.filter(z => !wStarted(S, z)).length * 0.8 + 1)) + ' min · meet the words, a few quick questions, then into Review'),
            cta:st.k === 'l' ? (state === 'done' ? 'Listen again' : 'Start listening') : st.k === 's' ? (state === 'done' ? 'Say it again' : 'Step into the scene') : st.k === 'g' ? (state === 'done' ? 'Open the lesson again' : 'Open the lesson') : state === 'done' ? 'Practise again' : state === 'part' ? 'Continue' : 'Start',
            go:() => this.pathStart(st.id),
            hasNote:!!S.plNote, note:S.plNote, hasAlt:!!S.plAlt, altText:S.plAlt === 'review' ? 'Go to Review' : 'Open Settings',
            hasBest:(!!L && (S.gres[L.id] || 0) > 0) || (!!PS && !!psgRes(PS.id)), best:L ? 'Best ' + (S.gres[L.id] || 0) + '% · pass at 80%' : PS && psgRes(PS.id) ? 'Best ' + psgBestT(PS.id) + ' right' + (psgRung(psgRes(PS.id)) ? ' · ' + rungX(psgRung(psgRes(PS.id))) + ' rung' : '') : ''
          };
        }
      }
      return Object.assign(out, this.lessonVals(S));
    };
    lessonVals = (S) => {
      const pl = S.pl;
      const emptyMeet = { zh:'', py:'', en:'', pos:'', exParts:[], exPy:'', exEn:'', hasEx:false, hasNote:false, note:'', hasBuilt:false, built:[], count:'' };
      const emptyQ = { kicker:'', prompt:'', hasBig:false, big:'', bigCls:'', hasSub:false, sub:'', isListen:false };
      const out = {
        plOn:!!pl && S.screen === 'plesson', plInside:!!pl && !pl.done, plTitle:'', plPhase:'', plPct:'0%', plIsMeet:false, plIsQ:false, plIsDone:false, plAsk:false,
        plSayOn:false, plSayTip:true, plSayBtn:'Say it', plSayCls:'btn sm pri pl-saybtn', plSayRes:'', plSayResCls:'pl-sayres', plSayHas:false, plSayTipShort:false, plSay:this.spkSay,
        plMeet:emptyMeet, plQuest:emptyQ, plOpts:[], plOptsCls:'', plChecked:false, plFbCls:'', plFbTitle:'', plFbZh:'', plFbPyEn:'', plFbMore:'', plHasFbMore:false,
        plHearCls:S.playing === 'pl' ? 'on' : '', plHearExCls:S.playing === 'plx' ? 'on' : '',
        plNext:this.plNext, plHear:this.plHear, plHearEx:this.plHearEx, plClose:this.plClose, plKeep:this.plStay, plExit:this.plLeave, plAfter:this.plAfter,
        plRes:{ n:0, gain:0, hasGain:false, words:[], hasMissed:false, missedText:'', headline:'', sub:'', replay:false, nextText:'', hasNext:false, nextCls:'btn pri big', onb:false, jyShow:false, jyText:'', jyBtn:'' }
      };
      if (!pl || S.screen !== 'plesson') return out;
      const hit = STOP_BY[pl.id]; const st = pl.steps[pl.i];
      out.plTitle = hit ? stopTitle(hit.st) : ''; out.plAsk = !!pl.leave;
      out.plPct = (pl.done ? 100 : Math.round(pl.i / pl.steps.length * 100)) + '%';
      if (pl.done) {
        out.plIsDone = true;
        const words = hit ? stopWords(hit.st) : [];
        const missed = words.filter(z => pl.missed[z]);
        const nx = hit ? pathNext(S, hit.lv) : null;
        out.plRes = {
          n:pl.fresh.length, gain:pl.gain, hasGain:pl.gain > 0, replay:pl.replay,
          words:words.map(z => ({ zh:z, py:BANK[z].py, en:BANK[z].en, cls:pl.missed[z] ? 'miss' : 'ok' })),
          hasMissed:missed.length > 0, missedText:'Worth another look: ' + missed.join(' · '),
          headline:pl.replay ? 'Practice done' : 'Stop complete',
          sub:pl.replay ? 'These words were already yours.' : (() => { const tm = pl.fresh.filter(z => !pl.missed[z]).length, td = pl.fresh.length - tm;
            return [tm ? tm + (tm === 1 ? ' new word' : ' new words') + ' back in Review tomorrow' : '', td ? td + ' to review today (missed here)' : ''].filter(Boolean).join(' · '); })(),
          hasNext:!!nx, nextText:nx ? 'Next: ' + stopTitle(nx.st) : '', nextCls:'btn big' + (pl.onbDone ? '' : ' pri'), onb:!!pl.onbDone, jyShow:false, jyText:'', jyBtn:''
        };
        if (pl.onbDone) {   // a new person's first stop: what next, and the Journey stop the 50 coins just paid for
          const js = jyRead(); const flownJ = !!(js && js.seen && js.seen.length); const mt = flownJ && js.reg ? JY.meter(totalXp(S), js) : null;
          if (!flownJ) Object.assign(out.plRes, { jyShow:true, jyText:'Your first flight on the Journey is free: study earns coins, and coins take you around the Chinese-speaking world.', jyBtn:'Take my first flight' });
          else if (mt && mt.ready >= 1) Object.assign(out.plRes, { jyShow:true, jyText:'Those ' + pl.gain + ' coins just paid for your next stop on the Journey.', jyBtn:'Travel to it' });
        }
        return out;
      }
      if (st.t === 'meet') {
        const b = BANK[st.zh]; const ex = EX[st.zh] || { zh:'', py:'', en:'' };
        const built = st.zh.length > 1 ? st.zh.split('').map(ch => ({ ch, en:KB[ch] && KB[ch].en ? KB[ch].en : (CHAR_GLOSS[ch] || '') })) : [];
        const parts = ex.zh && ex.zh.indexOf(st.zh) >= 0 ? ex.zh.split(st.zh).reduce((acc, seg, i, arr) => { if (seg) acc.push({ t:seg, cls:'' }); if (i < arr.length - 1) acc.push({ t:st.zh, cls:'hl' }); return acc; }, []) : [{ t:ex.zh, cls:'' }];
        out.plIsMeet = true; out.plPhase = 'Meet the words';
        { // H4: say it once (no grade; Next is always there)
          const ctx = this.spkCtx(S); const sp = ctx ? this.spkNow(ctx) : null; const can = ssayCan();
          out.plSayOn = !!(ctx && can); out.plSayTip = !out.plSayOn;
          if (sp) {
            const done = sp.st === 'done';
            out.plSayBtn = sp.st === 'rec' ? 'Stop' : sp.st === 'busy' ? 'Checking…' : done ? 'Say it again' : 'Say it';
            out.plSayCls = 'btn sm pl-saybtn' + (sp.st === 'rec' ? ' rec' : '') + (done ? '' : ' pri');
            out.plSayRes = done ? (sp.v === 'right' ? 'Right' : sp.v === 'close' ? 'Close' : 'Not quite') + (sp.heard ? ' · heard ' + sp.heard : ' · heard nothing') : sp.err || '';
            out.plSayResCls = 'pl-sayres ' + (done ? (sp.v === 'right' ? 'ok' : sp.v === 'close' ? 'mid' : 'bad') : '');
            out.plSayHas = !!out.plSayRes; out.plSayTipShort = !out.plSayHas;
          }
        }
        out.plMeet = { zh:st.zh, py:b.py, en:b.en, pos:POS_NAME[b.pos] || b.pos, exParts:parts, exPy:ex.py, exEn:ex.en, hasEx:!!ex.zh, hasNote:!!NOTE[st.zh], note:NOTE[st.zh] || '',
          hasBuilt:built.some(x => x.en), built:built.map(x => ({ ch:x.ch, en:x.en || '', hasEn:!!x.en })), count:'Word ' + st.n + ' of ' + st.of };
        return out;
      }
      // a question
      out.plIsQ = true; out.plPhase = st.ph === 'final' ? 'Checkpoint' : 'Try it';
      const b = BANK[st.zh];
      const q = { kicker:(st.again ? 'Once more' : st.ph === 'final' ? 'Checkpoint' : 'Try it'), prompt:'', hasBig:false, big:'', bigCls:'', hasSub:false, sub:'', isListen:false };
      if (st.kind === 'mean') { q.prompt = 'What does this word mean?'; q.hasBig = true; q.big = st.zh; q.bigCls = 'zh'; q.hasSub = true; q.sub = b.py; }
      else if (st.kind === 'hear') { q.prompt = 'Which word did you hear?'; q.isListen = true; }
      else if (st.kind === 'rev') { q.prompt = 'Which word means “' + b.en + '”?'; }
      else { q.prompt = 'Which word fits the gap?'; q.hasBig = true; q.big = st.ex.zh.replace(bareZh(st.zh), '＿＿'); q.bigCls = 'zh sm'; q.hasSub = true; q.sub = st.ex.en; }
      out.plQuest = q;
      out.plOpts = st.opts.map(zh => {
        const o = BANK[zh]; const isAns = zh === st.zh; const picked = pl.pick === zh;
        const cls = pl.checked ? (isAns ? 'right' : picked ? 'wrong' : '') : '';
        return st.kind === 'mean'
          ? { label:o.en, sub:'', hasSub:false, lcls:'', lang:'en', cls, pick:() => this.plPick(zh) }
          : { label:zh, sub:st.kind === 'cloze' ? '' : o.py, hasSub:st.kind !== 'cloze', lcls:'zh', lang:'zh-Hans', cls, pick:() => this.plPick(zh) };
      });
      out.plOptsCls = (pl.checked ? 'locked' : '') + (out.plOpts.length === 3 ? ' pl-three' : '');
      if (pl.checked) {
        const ok = pl.pick === st.zh;
        out.plChecked = true; out.plFbCls = ok ? 'good' : 'bad';
        out.plFbTitle = ok ? ['Yes!', 'Right.', 'Nice.', 'Exactly.'][(pl.i + st.zh.length) % 4] : 'Not quite';
        out.plFbZh = st.zh; out.plFbPyEn = b.py + ' · ' + b.en;
        out.plHasFbMore = !ok && !st.again; out.plFbMore = 'You will see this one again in a moment.';
      }
      return out;
    };

    // ----- word webs and word memory -----
    applyRating = (zh, r, dims) => {
      const cur = this.state.ws[zh];
      const next = { see:cur.see, hear:cur.hear, prod:cur.prod };
      let rlog = this.state.rlog || [];
      dims.forEach(k => { next[k] = bump(cur[k], r, { side:k }); rlog = this.logAnswer(zh, k, r, 'w', cur[k], rlog); });
      const ws = Object.assign({}, this.state.ws);
      ws[zh] = next;
      return { ws, rlog, from:wMastery(cur), to:wMastery(next) };
    };
    // Adding a word does not mean learning it. It enters a short learning phase in Review: meet it, recall it a few cards later, recall it again
    // (typed) before the session ends. Only then does it get a real interval and count in "words in memory". Adding earns no streak or minutes.
    // Adding new words from Word webs (a topic, a group, one word, a gap) counts towards the daily goal "Learn N new words with their relatives":
    // once the day's added words reach the goal, that task is ticked. (Adding words earns no minutes or XP: only recalling them in Review does.)
    webCredit = (patch) => {
      const S = this.state; const wl = patch.wlearned;
      if (!wl || S.webCredited || patch.webCredited) return patch;
      const prev = Object.keys(S.wlearned || {}).length;
      const left = BANK_KEYS.filter(z => !(S.ws[z].see.s > 0) && !(S.lrn || {})[z] && !(S.wlearned || {})[z]).length + prev;
      const need = Math.max(1, Math.min(4, limitOf(S), left));
      if (Object.keys(wl).length >= need) patch.webCredited = true;
      return patch;
    };
    lrnRoom = () => Math.max(0, LRN_MAX - lrnLive(this.state.ws, this.state.lrn).length);
    toLearning = (zh, known) => { const l = Object.assign({}, this.state.lrn); l[zh] = { st:known ? 0 : -1, m:0, at:Date.now() }; return l; };
    learnWord = (zh) => {
      const S = this.state;
      if (S.wlearned[zh] || S.lrn[zh] || S.ws[zh].see.s > 0 || Object.keys(S.wlearned).length >= limitOf(S)) return;
      if (!this.lrnRoom()) { this.setState({ lrnNote:'You already have ' + LRN_MAX + ' new words waiting in Review. Review those first, then add more.' }); return; }
      const wl = Object.assign({}, S.wlearned); wl[zh] = true;
      this.setState(this.webCredit({ lrn:this.toLearning(zh, false), wlearned:wl, lrnNote:'' }));
    };
    rateWeb = (zh, ok) => {
      const S = this.state;
      if (S.wrated[zh]) return;
      const wasNew = !(S.ws[zh].see.s > 0) && !S.lrn[zh];
      if (wasNew && !S.wlearned[zh] && Object.keys(S.wlearned).length >= limitOf(S)) return;
      const wr = Object.assign({}, S.wrated); wr[zh] = true;
      if (wasNew) {   // a word met here for the first time still has to be recalled in Review ("I knew it" skips the introduction)
        if (!this.lrnRoom()) { this.setState({ lrnNote:'You already have ' + LRN_MAX + ' new words waiting in Review. Review those first, then add more.' }); return; }
        const wl = Object.assign({}, S.wlearned); wl[zh] = true;
        this.setState(this.webCredit({ lrn:this.toLearning(zh, ok), wlearned:wl, wrated:wr, lrnNote:'' }));
        return;
      }
      const res = this.applyRating(zh, ok ? 'good' : 'again', ['see']);
      const wd = Object.assign({}, S.wdelta); wd[zh] = { from:res.from, to:res.to };
      this.setState({ ws:res.ws, rlog:res.rlog, wrated:wr, wdelta:wd, xp:S.xp + (ok ? 3 : 1), dayXp:S.dayXp + (ok ? 3 : 1) });
    };
    setLimit = (n) => { this.setState({ nlimit:n }); };
    // Adds every still-new word in a list (a shared-character group or a topic) to the learning phase, as many as there is room for.
    learnMany = (list) => {
      const S = this.state;
      const lim = limitOf(S);
      const wl = Object.assign({}, S.wlearned);
      const lrn = Object.assign({}, S.lrn);
      let room = this.lrnRoom();
      let n = 0;
      list.forEach(zh => {
        if (wl[zh] || lrn[zh] || S.ws[zh].see.s > 0 || Object.keys(wl).length >= lim || room <= 0) return;
        lrn[zh] = { st:-1, m:0, at:Date.now() }; wl[zh] = true; room--; n++;
      });
      if (!n) { if (!this.lrnRoom()) this.setState({ lrnNote:'You already have ' + LRN_MAX + ' new words waiting in Review. Review those first, then add more.' }); return; }
      this.setState(this.webCredit({ lrn, wlearned:wl, lrnNote:'' }));
    };
    setWordView = (v) => { if (v !== 'cards' && v !== 'list') return; prefSet('wview', v); this.setState({ wshow:Math.max(this.state.wshow || 0, v === 'list' ? 100 : 40) }); };
    reviewMore = () => {
      const clean = lrnPrune(this.state.ws, this.state.lrn);
      if (Object.keys(clean).length !== Object.keys(this.state.lrn || {}).length) this.setState({ lrn:clean });   // drop "learning" entries of words that are already learned
      const q = withAnc(buildQueue(this.state.ws, false, clean), ancQueue(this.state.gres || {}).concat(ssayQueue(this.state.ws)));   // no first by-ear checks: the button names how many words are due
      loadCoverage();
      if (!q.length) return;
      this.lapsed = {}; this.rvKey = null;
      this.setState({ rq:q, rtotal:q.length, qpicked:[], rdone:0, rxp:0, rcomplete:false, rflip:false, rpy:false, rcounts:{ again:0, hard:0, good:0, easy:0 }, rlast:null, rrun:0, rmiss:[], qchecked:false, qchoice:null, qtyped:'', qfeed:'' });
    };
    nextEx = (zh) => { const n = Object.assign({}, this.state.wexn); n[zh] = ((n[zh] || 0) + 1) % EXS[zh].length; this.setState({ wexn:n }); };
    toggleEx = (key) => { const x = Object.assign({}, this.state.wex); x[key] = !x[key]; this.setState({ wex:x }); };
    revealWord = (zh) => { const r = Object.assign({}, this.state.wreveal); r[zh] = true; this.setState({ wreveal:r }); };
    gapPick = (zh) => {
      const S = this.state;
      if (S.gfpick !== null) return;
      const g = HUBS[S.whub].gaps[S.gfq];
      const ok = zh === g.ans;
      if (!(S.ws[g.ans].see.s > 0)) {   // not recalled before: it is a hint that the word is worth learning, not proof it is known
        const patch = { gfpick:zh, xp:S.xp + (ok ? 2 : 0) };
        if (!S.lrn[g.ans] && this.lrnRoom()) { patch.lrn = this.toLearning(g.ans, ok); const wl = Object.assign({}, S.wlearned); wl[g.ans] = true; patch.wlearned = wl; }
        this.setState(this.webCredit(patch)); return;
      }
      const res = this.applyRating(g.ans, ok ? 'good' : 'again', ['see']);
      this.setState({ gfpick:zh, ws:res.ws, rlog:res.rlog, xp:S.xp + (ok ? 2 : 0) });
    };
    gapNext = () => { const S = this.state; this.setState({ gfq:(S.gfq + 1) % HUBS[S.whub].gaps.length, gfpick:null }); };

    // ----- shadowing: hear the clip, say it straight after (recorded when there is a microphone), then hear the clip and yourself back to back -----
    // The recording stays in this tab only (a WAV data: URL in state); nothing is uploaded or saved. Without a microphone it is the old three rounds.
    shadowGo = () => {
      const S = this.state;
      if (S.shround >= 3) return;
      this.shReset();
      const n = S.shround + 1;
      const patch = { shround:n, shrec:'idle', shurl:'', shnote:'', shcurve:null };
      if (n >= 3) { patch.xp = S.xp + 6; patch.dayXp = S.dayXp + 6; }
      this.setState(patch);
    };
    shEl = null; shCtx = null; shStop = null;
    shCanRec = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext));
    // stop a recording or a playback in progress (nothing is kept)
    shReset = () => {
      if (this.shStop) { const f = this.shStop; this.shStop = null; f('drop'); }
      try { if (this.shEl) this.shEl.pause(); } catch (e) {}
    };
    // the tap: unlock sound and the recorder while still inside the tap (phones need that), play the clip, and record as soon as it ends
    shStart = () => {
      const S = this.state; if (S.shround >= 3 || S.shrec === 'wait' || S.shrec === 'rec') return;
      this.shReset(); this.ttsUnlock();
      try {
        if (!this.shEl) this.shEl = new Audio();
        this.shEl.src = 'data:audio/wav;base64,' + wavBase64(new Float32Array(800), 8000); const pr = this.shEl.play(); if (pr && pr.catch) pr.catch(() => {});
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!this.shCtx || this.shCtx.state === 'closed') this.shCtx = new AC();
        if (this.shCtx.resume) this.shCtx.resume().catch(() => {});
      } catch (e) {}
      const clip = CLIPS[S.dclip]; if (!clip) return;
      this.setState({ shrec:'wait', shurl:'', shnote:'', shcurve:null });
      this.sayAi(clip.zh, 'clip', S.drate, () => { if (this.state.shrec === 'wait' && CLIPS[this.state.dclip] === clip) this.shRecord(clip); });
    };
    shRedo = () => {   // Start over (21 Dec): throw this take away and record again at once (the clip is not played again)
      const S = this.state; const clip = CLIPS[S.dclip]; if (S.shrec !== 'rec' || !clip) return;
      this.shReset(); this.shRecord(clip);
    };
    shRecord = async (clip) => {
      let stream;
      // (the browser tests use a fake microphone that plays a steady tone, which noise suppression would remove: SHANLU_SH_RAW turns it off)
      try { this.micPrep(); stream = await getMic(window.SHANLU_SH_RAW ? { echoCancellation:false, noiseSuppression:false, autoGainControl:false } : { echoCancellation:true, noiseSuppression:true }); }
      catch (e) { this.setState({ shrec:'idle', shnote:'The microphone is blocked, so nothing was recorded. Allow microphone access for this site in the browser to hear yourself back, or just say it and tap I said it.' }); return; }
      const actx = this.shCtx; let node = null, src = null;
      const release = () => { try { stream.getTracks().forEach(t => t.stop()); } catch (e) {} try { if (node) node.disconnect(); } catch (e) {} try { if (src) src.disconnect(); } catch (e) {} };
      try {
        if (actx.resume) { try { await actx.resume(); } catch (e) {} }
        const rate = actx.sampleRate;
        src = actx.createMediaStreamSource(stream);
        const parts = []; let total = 0, heard = false, lastVoice = Date.now(); const t0 = Date.now();
        // longest wait: about 0.45 s a character at the speed played, plus room to start and finish
        const maxMs = Math.min(20000, Math.round(clip.zh.length * 450 / Math.max(0.6, this.state.drate || 1)) + 4000);
        node = actx.createScriptProcessor(4096, 1, 1);
        node.onaudioprocess = (e) => {
          const d = e.inputBuffer.getChannelData(0); parts.push(new Float32Array(d)); total += d.length;
          let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] * d[i];
          if (Math.sqrt(sum / (d.length / 4)) > 0.02) { heard = true; lastVoice = Date.now(); }
        };
        const mute = actx.createGain(); mute.gain.value = 0;   // keeps the processor running without playing the microphone back
        src.connect(node); node.connect(mute); mute.connect(actx.destination);
        let stopped = false;
        const stop = (why) => {
          if (stopped) return; stopped = true; clearInterval(timer); release(); this.shStop = null;
          if (why === 'drop') return;
          if (!heard) { this.setState({ shrec:'idle', shnote:'I did not hear you. Check the microphone, then tap the button and say it right after the clip.' }); return; }
          const pcm = new Float32Array(total); let o = 0; parts.forEach(p => { pcm.set(p, o); o += p.length; });
          const tidy = shTidy(to16k(pcm, rate), 16000);
          const url = 'data:audio/wav;base64,' + wavBase64(tidy, 16000);
          // H2 (6 Dec): your pitch across the sentence, drawn over the recording's (no verdict: tones are judged per word, not per sentence)
          // (analysed as one piece: only the curve is used, and pitch.js cuts syllables for one- and two-syllable words only)
          let mine = null; try { const P = window.ShanluPitch; const r = P && P.analyse(window.SHANLU_SH_PCM || tidy, 16000, 1); if (r && r.ok) mine = r.curve; } catch (e) {}
          this.setState({ shrec:'done', shurl:url, shnote:'', shcurve:mine });
          this.shModel(clip);
          this.shBoth();
        };
        const timer = setInterval(() => {
          const now = Date.now();
          if ((heard && now - lastVoice > 1300) || now - t0 > maxMs || (!heard && now - t0 > 6000)) stop('auto');
        }, 100);
        this.shStop = stop;
        this.setState({ shrec:'rec', shnote:'' });
      } catch (e) { release(); this.setState({ shrec:'idle', shnote:'The microphone could not start here. Say it out loud and tap I said it.' }); }
    };
    shDone = () => { if (this.shStop) this.shStop('hand'); };
    // H2: the clip's own pitch curve, from its recording (decoded once per clip and kept for this visit; tests can set window.SHANLU_SH_MODEL)
    shModels = {};
    shModel = async (clip) => {
      if (!clip || this.shModels[clip.zh] !== undefined) return;
      this.shModels[clip.zh] = null;
      try {
        const P = window.ShanluPitch; if (!P) return;
        let ch, rate;
        if (window.SHANLU_SH_MODEL) { ch = window.SHANLU_SH_MODEL.pcm; rate = window.SHANLU_SH_MODEL.rate; }
        else {
          const f = this.nativeFile(clip.zh); if (!f || !this.shCtx) return;
          const buf = await (await fetch(f)).arrayBuffer();
          const ab = await new Promise((res, rej) => { const pr = this.shCtx.decodeAudioData(buf, res, rej); if (pr && pr.then) pr.then(res, rej); });
          ch = ab.getChannelData(0); rate = ab.sampleRate;
        }
        const r = P.analyse(ch, rate, 1);
        if (r.ok) { this.shModels[clip.zh] = r.curve; this.setState({ vtick:(this.state.vtick || 0) + 1 }); }
      } catch (e) {}
    };
    // the clip, then your try, back to back
    shBoth = () => {
      const S = this.state; const clip = CLIPS[S.dclip]; if (!clip || !S.shurl) return;
      try { if (this.shEl) this.shEl.pause(); } catch (e) {}
      this.setState({ shrec:'play' });
      this.sayAi(clip.zh, 'clip', S.drate, () => this.shMine(true));
    };
    shMine = (fromBoth) => {
      const S = this.state; if (!S.shurl) return;
      if (!fromBoth) { this.stopNative(); this.ttsUnlock(); }
      try {
        if (!this.shEl) this.shEl = new Audio();
        const a = this.shEl; a.onended = () => { if (this.state.playing === 'shy') this.setState({ playing:null, shrec:'done' }); };
        a.src = S.shurl; a.playbackRate = 1;
        const pr = a.play(); if (pr && pr.catch) pr.catch(() => this.setState({ playing:null, shrec:'done' }));
        this.setState({ playing:'shy', shrec:'play' });
      } catch (e) { this.setState({ playing:null, shrec:'done' }); }
    };
    // a new random clip (see pickClip); `reset` clears the dictation box
    newClip = (extra) => { const S = this.state; const i = pickClip(S.clipBest, S.drecent); this.shReset(); this.setState(Object.assign({ dclip:i, drecent:(S.drecent || []).concat([i]).slice(-8), dmin:0, dnz:0, drung:null, dvoice:this.pickVoiceTag(CLIPS[i]) }, extra || {})); };
    shadowNext = () => { this.newClip({ shround:0, shrec:'idle', shurl:'', shnote:'', shcurve:null }); };

    // ----- listening lab -----
    playClip = () => {
      const S = this.state; this.ttsUnlock(); this.sayAi(CLIPS[S.dclip].zh, 'clip', S.drate, undefined, S.dvoice || '');
      // the slowest speed heard before checking decides which speed rung a Dictation clip can clear
      const dmin = S.lmode === 'dict' && !S.dchecked ? (S.dmin ? Math.min(S.dmin, S.drate) : S.drate) : S.dmin;
      const dnz = S.lmode === 'dict' && !S.dchecked && nzScene() ? Math.max(S.dnz || 0, nzLevel()) : (S.dnz || 0);   // D1: the loudest room it was heard in
      this.setState({ dplays:S.dplays + 1, dmin, dnz });
    };
    checkDict = () => {
      const S = this.state;
      if (S.dchecked) return;
      const clip = CLIPS[S.dclip];
      const typed = S.dtyped.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
      if (!typed.length) return;
      let pos = 0;
      const marks = clip.words.map(w => { const i = typed.indexOf(w.key, pos); if (i >= 0) { pos = i + w.key.length; return true; } return false; });
      const patch = { dchecked:true, dmarks:marks, dreveal:2 };
      let wsNext = S.ws, rl = S.rlog || [];
      clip.words.forEach((w, i) => {
        if (wsNext[w.zh]) { const cur = wsNext[w.zh]; wsNext = Object.assign({}, wsNext); wsNext[w.zh] = { see:cur.see, hear:bump(cur.hear, marks[i] ? 'good' : 'again', { side:'hear' }), prod:cur.prod }; rl = this.logAnswer(w.zh, 'hear', marks[i] ? 'good' : 'again', 'd', cur.hear, rl); }
      });
      patch.ws = wsNext; patch.rlog = rl;
      const hits = marks.filter(m => m).length;
      const cb = S.clipBest.slice(); cb[S.dclip] = Math.max(cb[S.dclip] || 0, hits / clip.words.length);
      patch.clipBest = cb;
      const mis = Object.assign({}, S.misses);
      clip.words.forEach((w, i) => { if (!marks[i]) mis[w.zh] = (mis[w.zh] || 0) + 1; });
      patch.misses = mis;
      if (!S.ldone) { patch.ldone = true; patch.dayMin = S.dayMin + 4; }
      // speed rungs: every word right, nothing peeked, and heard only at a rung's speed or faster
      const was = clipRung(clip.zh), now = hits === clip.words.length && !S.dreveal && S.dmin ? Math.max(was, rungOf(S.dmin)) : was;
      const rungGain = rungPay('clip', was, now);
      if (now > was) prefSet('cr.' + clip.zh, now);
      patch.drung = now > was ? { r:now, gain:rungGain } : null;
      if (hits === clip.words.length && !S.dreveal && (S.dnz || 0) >= 2) this.nzWin();
      patch.xp = S.xp + hits + rungGain; patch.dayXp = S.dayXp + hits + rungGain;
      this.setState(patch);
    };
    nextClip = () => {
      const S = this.state; const mix = window.SHANLU_MEAN_MIX == null ? 0.25 : window.SHANLU_MEAN_MIX;
      // now and then a Dictation clip turns into "what does it mean?", checked by the AI (only when a key is saved)
      const toMean = S.lmode === 'dict' && S.aiOn && CLIPS.length > 3 && Math.random() < mix;
      this.newClip(Object.assign({ dplays:0, dtyped:'', dchecked:false, dmarks:[], dreveal:0, mtyped:'', mchecked:false, mbusy:false, mres:null, merr:'', mpeek:0 }, toMean ? { lmode:'mean', mmix:true } : {}));
    };
    // ----- Meaning: say what the clip means in English -----
    setMean = () => this.setState({ lmode:'mean', mmix:false });
    nextMean = () => {
      const back = this.state.mmix;
      this.newClip({ dplays:0, mtyped:'', mchecked:false, mbusy:false, mres:null, merr:'', mpeek:0, mmix:false, dtyped:'', dchecked:false, dmarks:[], dreveal:0, lmode:back ? 'dict' : 'mean' });
    };
    mFinish = (verdict, reason, by) => {
      const S = this.state; const clip = CLIPS[S.dclip]; if (!clip || (S.mchecked && !(S.mres && S.mres.verdict === 'self'))) return;   // a self-rated answer may still be settled once
      const peeked = S.mpeek > 0; const n = clip.words.length;
      const patch = { mchecked:true, mbusy:false, merr:'', mres:{ verdict, reason:reason || '', by:by || '', peeked } };
      const gain = peeked ? 0 : verdict === 'pass' ? n : verdict === 'close' ? Math.ceil(n / 2) : 0;
      if (!peeked && verdict === 'pass') {   // understanding the whole clip counts for the hearing skill of its words
        let wsNext = S.ws, rl = S.rlog || [];
        clip.words.forEach(w => { if (wsNext[w.zh]) { const cur = wsNext[w.zh]; wsNext = Object.assign({}, wsNext); wsNext[w.zh] = { see:cur.see, hear:bump(cur.hear, 'good', { side:'hear' }), prod:cur.prod }; rl = this.logAnswer(w.zh, 'hear', 'good', 'l', cur.hear, rl); } });
        patch.ws = wsNext; patch.rlog = rl;
      }
      const score = verdict === 'pass' ? 2 : verdict === 'close' ? 1 : 0;
      if (score) { const mb = Object.assign({}, S.mbest); mb[clip.zh] = Math.max(mb[clip.zh] || 0, peeked ? 1 : score); patch.mbest = mb; }
      if (!S.ldone) { patch.ldone = true; patch.dayMin = S.dayMin + 4; }
      patch.xp = S.xp + gain; patch.dayXp = S.dayXp + gain;
      this.setState(patch);
    };
    checkMean = async () => {
      const S = this.state; if (S.mchecked || S.mbusy) return;
      const clip = CLIPS[S.dclip]; const text = S.mtyped.trim(); if (!clip || !text) return;
      if (/[一-鿿]/.test(text)) { this.setState({ merr:'Answer in English: what does the clip mean?' }); return; }
      const local = meanLocal(clip, text);
      if (local) { this.mFinish(local.verdict, '', ''); return; }
      if (!S.aiOn) { this.setState({ mchecked:true, mres:{ verdict:'self', reason:'', by:'', peeked:S.mpeek > 0 }, merr:'' }); return; }
      this.setState({ mbusy:true, merr:'' });
      const idx = S.dclip;
      let r;
      try { r = await mAiCheck(clip, text); }
      catch (e) { if (this.state.dclip === idx) this.setState({ mbusy:false, merr:e.message || 'The check did not work. Try again.' }); return; }
      if (this.state.dclip !== idx || this.state.mchecked) return;
      this.mFinish(r.verdict, r.reason, r.by);
    };
    mSelfRate = (right) => this.mFinish(right ? 'pass' : 'fix', '', 'self');
    playTone = () => {
      const S = this.state;
      let idx = S.tidx;
      if (idx === null || S.tpick !== null) { idx = Math.floor(Math.random() * 4); this.setState({ tidx:idx, tpick:null }); }
      this.ttsUnlock(); this.sayAi(TONES[idx].zh, 'tone', 0.8);
    };
    playPair = () => {
      const S = this.state; const list = PAIR_LIST(); if (!list.length) return;
      let idx = S.t2idx;
      if (idx === null || idx >= list.length || (S.t2a !== null && S.t2b !== null)) {
        do { idx = Math.floor(Math.random() * list.length); } while (list.length > 1 && idx === S.t2idx);
        this.setState({ t2idx:idx, t2a:null, t2b:null });
      }
      this.ttsUnlock(); this.sayAi(list[idx].zh, 'tone2', 0.8);
    };
    pickPair = (slot, n) => {
      const S = this.state; const list = PAIR_LIST();
      if (S.t2idx === null || !list[S.t2idx] || (S.t2a !== null && S.t2b !== null)) return;
      const a = slot === 1 ? n : S.t2a, b = slot === 2 ? n : S.t2b;
      const patch = slot === 1 ? { t2a:n } : { t2b:n };
      if (a !== null && b !== null) {
        const t = list[S.t2idx].t;
        patch.t2total = S.t2total + 1; patch.t2right = S.t2right + (pairHit(t, 1, a) && pairHit(t, 2, b) ? 1 : 0);
      }
      this.setState(patch);
    };
    // ----- Say it (D2): you say a syllable or a word, the pitch of your voice is tracked here in the browser (pitch.js) and each tone is judged -----
    // Nothing is uploaded or kept. The model's pitch comes from its recording (decoded here), drawn beside yours.
    sayCtx = null; sayStop = null; sayModels = {};
    sayItems = () => {
      if (this._sayItems) return this._sayItems;
      const MK = { 'ā':1,'á':2,'ǎ':3,'à':4,'ē':1,'é':2,'ě':3,'è':4,'ī':1,'í':2,'ǐ':3,'ì':4,'ō':1,'ó':2,'ǒ':3,'ò':4,'ū':1,'ú':2,'ǔ':3,'ù':4,'ǖ':1,'ǘ':2,'ǚ':3,'ǜ':4 };
      const one = BANK_KEYS.filter(z => Array.from(z).length === 1 && !/[\/,\s]/.test(BANK[z].py) && '不一'.indexOf(z) < 0).map(z => { const m = Array.from(BANK[z].py).map(c => MK[c]).filter(Boolean); return m.length === 1 ? { zh:z, py:BANK[z].py, t:[m[0]] } : null; }).filter(Boolean);
      const two = PAIR_LIST().map(p => ({ zh:p.zh, py:(BANK[p.zh] || {}).py || '', t:p.t }));
      const rec = (x) => !!this.nativeFile(x.zh);   // only items with a recording, so the model's curve can be shown (fall back to all when there are none)
      const pick = (l) => { const r = l.filter(rec); return r.length >= 8 ? r : l; };
      return (this._sayItems = { one:pick(one), two:pick(two) });
    };
    sayNext = () => {
      const S = this.state; const L = this.sayItems(); const kind = S.say && S.say.kind === 'one' ? 'two' : 'one';   // one syllable and a word, in turn
      const list = L[kind].length ? L[kind] : L[kind === 'one' ? 'two' : 'one']; if (!list.length) return;
      const it = list[Math.floor(Math.random() * list.length)];
      this.sayReset(); this.setState({ say:{ kind:it.t.length === 1 ? 'one' : 'two', it, rec:'idle', res:null, note:'' } });
    };
    sayReset = () => { if (this.sayStop) { const f = this.sayStop; this.sayStop = null; f('drop'); } };
    sayHear = () => { const g = this.state.say; if (!g) return; this.ttsUnlock(); this.sayAi(g.it.zh, 'sayit', 0.9); };
    // the tap: open the audio context inside the tap (phones need it), then record until you stop speaking
    sayStart = async () => {
      const S = this.state; const g = S.say; if (!g || g.rec === 'rec') return;
      this.sayReset(); this.stopNative();
      try { const AC = window.AudioContext || window.webkitAudioContext; if (!this.sayCtx || this.sayCtx.state === 'closed') this.sayCtx = new AC(); if (this.sayCtx.resume) this.sayCtx.resume().catch(() => {}); } catch (e) {}
      if (window.SHANLU_SAY_PCM) { const f = window.SHANLU_SAY_PCM; this.sayJudge(f.pcm, f.rate); return; }   // tests: a made-up voice instead of the microphone
      let stream;
      try { this.micPrep(); stream = await getMic({ echoCancellation:true, noiseSuppression:true, autoGainControl:true }); }
      catch (e) { this.sayPatch({ rec:'idle', note:'The microphone is blocked. Allow microphone access for this site in the browser, then try again.' }); return; }
      const actx = this.sayCtx; let node = null, src = null;
      const release = () => { try { stream.getTracks().forEach(t => t.stop()); } catch (e) {} try { if (node) node.disconnect(); } catch (e) {} try { if (src) src.disconnect(); } catch (e) {} };
      try {
        if (actx.resume) { try { await actx.resume(); } catch (e) {} }
        src = actx.createMediaStreamSource(stream); node = actx.createScriptProcessor(4096, 1, 1);
        const parts = []; let total = 0, heard = false, lastVoice = Date.now(); const t0 = Date.now();
        node.onaudioprocess = (e) => { const d = e.inputBuffer.getChannelData(0); parts.push(new Float32Array(d)); total += d.length; let q = 0; for (let i = 0; i < d.length; i += 4) q += d[i] * d[i]; if (Math.sqrt(q / (d.length / 4)) > 0.02) { heard = true; lastVoice = Date.now(); } };
        const mute = actx.createGain(); mute.gain.value = 0; src.connect(node); node.connect(mute); mute.connect(actx.destination);
        let stopped = false;
        const stop = (why) => {
          if (stopped) return; stopped = true; clearInterval(timer); release(); this.sayStop = null;
          if (why === 'drop') return;
          if (!heard) { this.sayPatch({ rec:'idle', note:'I did not hear you. Check the microphone and say it right after tapping.' }); return; }
          const pcm = new Float32Array(total); let o = 0; parts.forEach(p => { pcm.set(p, o); o += p.length; });
          this.sayJudge(pcm, actx.sampleRate);
        };
        const timer = setInterval(() => { const now = Date.now(); if ((heard && now - lastVoice > 900) || now - t0 > 6000 || (!heard && now - t0 > 5000)) stop('auto'); }, 100);
        this.sayStop = stop; this.sayPatch({ rec:'rec', note:'', res:null });
      } catch (e) { release(); this.sayPatch({ rec:'idle', note:'The microphone could not start here.' }); }
    };
    sayDone = () => { if (this.sayStop) this.sayStop('hand'); };
    sayRedo = () => { const g = this.state.say; if (!g || g.rec !== 'rec') return; this.sayReset(); this.sayPatch({ rec:'idle' }); this.sayStart(); };   // Start over (21 Dec)
    sayPatch = (p) => { const g = this.state.say; if (g) this.setState({ say:Object.assign({}, g, p) }); };
    // your try: track the pitch, judge each syllable against its tone (a 3 before a 3 may be said as a 2: tone change), and count it
    sayJudge = (pcm, rate) => {
      const g = this.state.say; const P = window.ShanluPitch; if (!g || !P) return;
      const t = g.it.t, n = t.length;
      const r = P.analyse(pcm, rate, n, t.map(x => (x === 5 ? 0.6 : 1)));
      if (!r.ok) { this.sayPatch({ rec:'idle', res:null, note:'I could not hear a clear voice pitch. Say it a little louder and longer, in a quiet place.' }); return; }
      const syl = t.map((want, i) => { const ctx = { last:i === n - 1, next:t[i + 1], n }; let j = P.judge(r.syl[i], want, ctx); if (!j.ok && i === 0 && want === 3 && t[1] === 3) { const j2 = P.judge(r.syl[i], 2, ctx); if (j2.ok) j = j2; } return Object.assign({ want }, j); });
      const allOk = syl.every(x => x.ok);
      this.setState({ say:Object.assign({}, g, { rec:'done', note:'', res:{ curve:r.curve, cuts:r.cuts, syl } }), sayTotal:this.state.sayTotal + 1, sayRight:this.state.sayRight + (allOk ? 1 : 0) });
      this.sayModel(g.it);
    };
    // the model's curve, from its recording (decoded once per word and kept for this visit)
    sayModel = async (it) => {
      if (this.sayModels[it.zh] !== undefined) return;
      this.sayModels[it.zh] = null;
      try {
        const f = this.nativeFile(it.zh); const P = window.ShanluPitch; if (!f || !P || !this.sayCtx) return;
        const buf = await (await fetch(f)).arrayBuffer();
        const ab = await new Promise((res, rej) => { const pr = this.sayCtx.decodeAudioData(buf, res, rej); if (pr && pr.then) pr.then(res, rej); });
        const r = P.analyse(ab.getChannelData(0), ab.sampleRate, it.t.length, it.t.map(x => (x === 5 ? 0.6 : 1)));
        if (r.ok) { this.sayModels[it.zh] = r.curve; this.setState({ vtick:(this.state.vtick || 0) + 1 }); }
      } catch (e) {}
    };
    pickTone = (n) => {
      const S = this.state;
      if (S.tidx === null || S.tpick !== null) return;
      this.setState({ tpick:n, tright:S.tright + (n === S.tidx ? 1 : 0), ttotal:S.ttotal + 1 });
    };

    pyVals(S, navCls) {
      const lessons = PYC.lessons || [];
      const doneN = lessons.filter(l => pyDoneAt(l.id)).length;
      const out = {
        isPinyin:S.screen === 'pinyin', navPinyin:navCls('pinyin'), goPinyin:this.goPinyin,
        typShow:S.typOpen || !typSeen(), typLinkShow:typSeen() && !S.typOpen, typIn:S.typIn, typOut:S.typIn.trim() ? toMarks(S.typIn) : 'Your tone marks appear here',
        onTypIn:(e) => this.setState({ typIn:e.target.value }), typDone:this.typDone, typCourse:this.typCourse, typToggle:this.typToggle,
        pyIsList:false, pyIsLesson:false, pyIsChart:false, pySummary:'', pyPct:'0%', pyLessons:[], pyOpenChart:() => { this.setState({ pyView:'chart', pyInfo:null }); try { window.scrollTo(0, 0); } catch (e) {} }, pyBack:this.pyBack,
        pyLessonNo:'', pyGlyph:'', pyTitle:'', pyBlocks:[], pyFootWait:false, pyFootWaitText:'', pyCanFinish:false, pyFinish:this.pyFinish, pyFinishText:'', pyIsDone:false, pyDoneText:'', pyHasNext:false, pyNext:this.pyNext, pyNextText:'', pyNextCls:'',
        pyInis:[], pyChartNote:'', pySylls:[], pyHasInfo:false, pyInfoZh:'', pyInfoPy:'', pyInfoEn:''
      };
      if (S.screen !== 'pinyin') return out;
      const view = S.pyView;
      out.pyIsList = view === 'list'; out.pyIsLesson = view === 'lesson' && !!lessons[S.pyLs]; out.pyIsChart = view === 'chart';
      out.pySummary = doneN + ' of ' + lessons.length + ' lessons done';
      out.pyPct = Math.round(doneN / Math.max(1, lessons.length) * 100) + '%';
      const pyFirst = lessons.findIndex(l => !pyDoneAt(l.id));
      out.pyLessons = lessons.map((l, i) => ({ glyph:l.glyph, title:(i + 1) + '. ' + l.title, blurb:l.blurb + ' About ' + l.mins + ' min.', cls:pyDoneAt(l.id) ? 'done' : (i === pyFirst ? 'next' : ''), state:pyDoneAt(l.id) ? 'Done' : 'Start', open:() => this.pyOpen(i) }));
      out.pySounds = [['妈', 'mā'], ['麻', 'má'], ['马', 'mǎ'], ['骂', 'mà']].map(([zh, py]) => Object.assign({ zh, py }, { cls:S.playing === 'pys:' + zh ? 'on' : '', play:() => this.pySay(zh, 'pys:' + zh) }));
      const play = (text, key) => ({ cls:S.playing === key ? 'on' : '', play:() => this.pySay(text, key) });
      if (out.pyIsLesson) {
        const les = lessons[S.pyLs];
        let nq = 0, na = 0;
        const none = { isP:false, isTip:false, isParts:false, isSay:false, isGroups:false, isPair:false, isTable:false, isTones:false, isTyping:false, isCheck:false, x:'', items:[], qs:[], rows:[], tones:[], title:'', hasTitle:false, h0:'', h1:'', a:{}, b:{} };
        out.pyBlocks = les.blocks.map((b, bi) => {
          const o = Object.assign({}, none);
          if (b.t === 'p') { o.isP = true; o.x = b.x; }
          else if (b.t === 'tip') { o.isTip = true; o.x = b.x; }
          else if (b.t === 'parts') { o.isParts = true; o.items = b.items.map(it => ({ h:it.h, x:it.x })); }
          else if (b.t === 'say') {
            o.isSay = true; o.title = b.title || ''; o.hasTitle = !!b.title;
            o.items = b.items.map((it, i) => Object.assign({ zh:it.zh, py:it.py, en:it.en, split:it.split || '', hasSplit:!!it.split }, play(it.say || it.zh, 'py:' + les.id + ':' + bi + ':' + i)));
          }
          else if (b.t === 'groups') {
            o.isGroups = true;
            o.items = b.items.map((g, gi) => ({ h:g.h, note:g.note || '', hasNote:!!g.note,
              cells:g.cells.map((c, ci) => Object.assign({ s:c.s, zh:c.zh, py:c.py, en:c.en }, play(c.zh, 'py:' + les.id + ':' + bi + ':' + gi + ':' + ci))) }));
          }
          else if (b.t === 'pair') {
            o.isPair = true; o.title = b.title || '';
            o.a = Object.assign({ zh:b.a.zh, py:b.a.py, en:b.a.en }, play(b.a.zh, 'py:' + les.id + ':' + bi + ':a'));
            o.b = Object.assign({ zh:b.b.zh, py:b.b.py, en:b.b.en }, play(b.b.zh, 'py:' + les.id + ':' + bi + ':b'));
          }
          else if (b.t === 'table') { o.isTable = true; o.h0 = b.head[0]; o.h1 = b.head[1]; o.rows = b.rows.map(r => ({ c0:r[0], c1:r[1] })); }
          else if (b.t === 'tones') { o.isTones = true; o.tones = TONE_PANEL.map(t => Object.assign({ name:t.name, desc:t.desc, path:t.path, zh:t.zh, py:t.py, en:t.en }, play(t.zh, 'py:tone' + t.n))); }
          else if (b.t === 'typing') { o.isTyping = true; }
          else if (b.t === 'check') {
            o.isCheck = true;
            o.qs = b.qs.map((q, qi) => {
              const key = les.id + ':' + bi + ':' + qi; const ans = S.pyAns[key]; nq++; if (ans !== undefined) na++;
              return { q:q.q, answered:ans !== undefined, verdict:ans === q.a ? 'Right.' : 'Not quite.', whyCls:ans === q.a ? 'right' : 'wrong', why:q.why,
                opts:q.o.map((label, oi) => ({ label, cls:ans === undefined ? '' : 'lock ' + (oi === q.a ? 'right' : oi === ans ? 'wrong' : ''), pick:() => this.pyPick(key, oi) })) };
            });
          }
          return o;
        });
        const done = pyDoneAt(les.id) > 0;
        out.pyLessonNo = 'Lesson ' + (S.pyLs + 1) + ' of ' + lessons.length; out.pyGlyph = les.glyph; out.pyTitle = les.title;
        out.pyCanFinish = !done && na >= nq;
        out.pyFinishText = 'Finish lesson (+' + PY_COINS + ' coins)';
        out.pyFootWait = !done && na < nq; out.pyFootWaitText = 'Answer the questions above to finish this lesson (' + na + ' of ' + nq + ').';
        out.pyIsDone = done; out.pyDoneText = 'Lesson done' + (S.pyGain ? ' · ' + S.pyGain : '');
        const hasNext = S.pyLs + 1 < lessons.length;
        out.pyHasNext = done || !hasNext; out.pyNextText = hasNext ? 'Next: ' + lessons[S.pyLs + 1].title : 'Back to all lessons'; out.pyNextCls = done ? 'pri' : '';
      }
      if (out.pyIsChart) {
        const by = pyChartBy(); const cur = by[S.pyIni] || {};
        out.pyInis = PY_INIS.map(i => ({ label:i === '·' ? 'none' : i, cls:S.pyIni === i ? 'on' : '', pick:() => this.pyChartIni(i) }));
        const names = Object.keys(cur).sort();
        out.pyChartNote = (S.pyIni === 'y' ? 'y is how a syllable that starts with an i or ü sound is written (yi, ya, yue). ' : S.pyIni === 'w' ? 'w is how a syllable that starts with a u sound is written (wu, wo, wei). ' : S.pyIni === '·' ? 'Syllables with no initial: they start straight with the final. ' : '')
          + names.length + ' syllable' + (names.length === 1 ? '' : 's') + ' with this initial in HSK 1 to 4.';
        out.pySylls = names.map(n => ({ name:n.replace(/v/g, 'ü'), tones:[1, 2, 3, 4].map(t => {
          const e = cur[n][t]; const key = e ? 'py:chart:' + e.key : '';
          if (!e) return { cls:'off', mark:toMarks(n + t), zh:'·', label:n + t + ': no character in the lists', play:() => {} };
          return { cls:S.playing === key ? 'on' : '', mark:toMarks(n + t), zh:e.c, label:'Hear ' + toMarks(n + t) + ' (' + e.c + ')', play:() => { this.setState({ pyInfo:{ zh:e.c, py:toMarks(n + t), en:e.e + (e.w ? ' (in ' + e.w + ')' : '') } }); this.pySay(e.c, key); } };
        }) }));
        out.pyHasInfo = !!S.pyInfo; out.pyInfoZh = S.pyInfo ? S.pyInfo.zh : ''; out.pyInfoPy = S.pyInfo ? S.pyInfo.py : ''; out.pyInfoEn = S.pyInfo ? S.pyInfo.en : '';
      }
      return out;
    }

    // ----- pinyin course and the typing tutorial -----
    pySay = (text, key) => { try { this.say(text, key, 0.85); } catch (e) {} };
    goPinyin = () => { this.setState({ pyView:'list' }); this.go('pinyin'); };
    pyOpen = (i) => { this.setState({ pyView:'lesson', pyLs:i, pyAns:{}, pyGain:'' }); try { window.scrollTo(0, 0); } catch (e) {} };
    pyOpenId = (id) => { const i = (PYC.lessons || []).findIndex(l => l.id === id); this.setState({ pyView:i >= 0 ? 'lesson' : 'list', pyLs:Math.max(0, i), pyAns:{}, pyGain:'' }); this.go('pinyin'); };
    pyBack = () => { this.setState({ pyView:'list', pyGain:'' }); try { window.scrollTo(0, 0); } catch (e) {} };
    pyPick = (key, i) => { const S = this.state; if (S.pyAns[key] !== undefined) return; this.setState({ pyAns:Object.assign({}, S.pyAns, { [key]:i }) }); };
    pyFinish = () => {
      const S = this.state; const les = (PYC.lessons || [])[S.pyLs]; if (!les || pyDoneAt(les.id)) return;
      prefSet('pyc.' + les.id, Date.now());
      this.setState({ xp:S.xp + PY_COINS, dayXp:S.dayXp + PY_COINS, dayMin:S.dayMin + (les.mins || 3), pyGain:'+' + PY_COINS + ' coins' });
    };
    pyNext = () => { const S = this.state; const n = S.pyLs + 1; if (n < (PYC.lessons || []).length) this.pyOpen(n); else this.pyBack(); };
    pyChartIni = (ini) => { this.setState({ pyIni:ini, pyInfo:null }); };
    typToggle = () => { this.setState({ typOpen:!this.state.typOpen }); };
    typMarkSeen = () => { if (!typSeen()) prefSet('typT', Date.now()); };
    typDone = () => { this.typMarkSeen(); this.setState({ typOpen:false }); };
    typCourse = () => { this.typMarkSeen(); this.setState({ typOpen:false }); this.pyOpenId('typing'); };

    // ----- keeping the saved progress safe, offline and installable -----
    persistAsked = false;
    // Ask the browser not to clear this site's saved data (Chrome and Firefox may say yes; Safari decides on its own, mostly for installed apps).
    // The prompt (Firefox shows one) comes only once there is some progress to protect.
    ensurePersist = async (ask) => {
      try {
        if (!navigator.storage || !navigator.storage.persisted) return;
        let ok = await navigator.storage.persisted();
        if (!ok && ask && !this.persistAsked && navigator.storage.persist) { this.persistAsked = true; ok = await navigator.storage.persist(); }
        if (!!ok !== this.state.storagePersisted) this.setState({ storagePersisted:!!ok });
      } catch (e) {}
    };
    // one small card on Home at most: install the app (it protects the saved data and works offline), or make a backup when nothing syncs
    tipNow = () => {
      const S = this.state;
      if (S.screen !== 'home') return null;
      const t = tipRead(), day = 864e5, now = Date.now();
      const installDue = !isStandalone() && (isIos() || !!installEvt) && now - (t.install || 0) > 14 * day;
      const synced = !!((FR && FR.enabled() && FR.identity()) || SYNCCFG.token);
      const backupDue = !synced && now - (t.lastBackup || 0) > 14 * day && now - (t.backup || 0) > 7 * day;
      if (!installDue && !backupDue) return null;
      const words = memOf(S.ws).words;
      if (installDue && (words >= 5 || S.streak >= 2)) return { id:'install' };
      if (backupDue && words >= 20) return { id:'backup' };
      return null;
    };
    tipDismiss = () => { const t = this.tipNow(); if (t) tipStore(t.id, Date.now()); this.setState({ tipTick:(this.state.tipTick || 0) + 1 }); };
    tipInstall = async () => {
      if (installEvt) { try { installEvt.prompt(); await installEvt.userChoice; } catch (e) {} installEvt = null; }
      tipStore('install', Date.now()); this.setState({ tipTick:(this.state.tipTick || 0) + 1 });
    };
    // a new version was downloaded in the background (sw.js): switch to it when the person says so
    swReg = null; updating = false;
    updateNow = () => {
      this.persistNow(); this.updating = true;
      const w = this.swReg && this.swReg.waiting;
      if (w) w.postMessage('skip-waiting'); else { try { location.reload(); } catch (e) {} }
    };

    // ----- progress file and reset -----
    exportData = () => {
      try {
        this.persistNow();
        const out = {};
        PERSIST.forEach(k => { out[k] = this.state[k]; });
        const blob = new Blob([JSON.stringify({ app:'shanlu', version:1, level:LV, saved:new Date().toISOString(), data:out }, null, 2)], { type:'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'shanlu-progress-' + (LV === 1 ? '' : (ALL ? 'all-' : 'hsk' + LV + '-')) + ymd(new Date()) + '.json';
        document.body.appendChild(a); a.click(); a.remove();
        tipStore('lastBackup', Date.now());
        this.setState({ tipTick:(this.state.tipTick || 0) + 1 });
      } catch (e) {}
    };
    importData = () => { const el = document.getElementById('import-file'); if (el) el.click(); };
    importText = (text) => {
      try {
        const obj = JSON.parse(text);
        const data = obj && obj.data;
        if (!data || typeof data !== 'object' || !data.ws) throw new Error('not a progress file');
        const fileLv = obj.level == null ? 1 : obj.level;
        if (fileLv !== LV) { window.alert('That file is ' + (fileLv === 0 ? 'All levels' : 'HSK ' + fileLv) + ' progress, but this page is on ' + LVN + '. Switch level first, then import it.'); return; }
        const merged = mergeSaved(Object.assign({}, this.state), data);
        this.setState(rollDay(merged));
        this.persistNow();
      } catch (e) { window.alert('That file does not look like a Shanlu progress file.'); }
    };
    resetAll = () => {
      const synced = (FR && FR.enabled() && FR.identity()) || SYNCCFG.token;
      if (window.confirm((synced ? 'Your progress is also saved by sync, so this resets it on your other devices too, the next time they sync. ' : '') + (ALL ? 'Delete the progress of every level shown here (' + LVLS.map(n => 'HSK ' + n).join(' and ') + ') in this browser? Export it first if you want a copy.' : 'Delete all progress in this browser? Export it first if you want a copy.'))) {
        // A reset starts a new "epoch": the empty start is saved with a newer time stamp than any old progress, so syncing spreads the reset
        // to the other devices instead of bringing the old progress back (see merge() in sync.js).
        try {
          const SY = window.ShanluSync;
          (ALL ? LVLS : [LV]).forEach(n => { const st = readStore(n) || {}; lsSet(storeKey(n), JSON.stringify({ epoch:SY ? SY.nextEpoch(st.epoch) : 0 })); });
          if (ALL) localStorage.removeItem(KEY);
        } catch (e) {}
        this.frozen = true; clearTimeout(this.saveTimer);
        window.location.reload();
      }
    };
    // the level lock is a person's setting (saved with the rest, see level.js); the page reloads so the level list is worked out again
    setLock = (open) => {
      if (LVL.softLock() === open) return;
      prefSet('softLock', open); this.persistNow();
      try { window.location.reload(); } catch (e) {}
    };
    // open level n's exam: right here when this page is on level n, otherwise switch to level n (the exam runs on its own level) and open it after the reload
    examAt = (n) => {
      if (!ALL && n === LV) { this.go('exam'); return; }
      try { localStorage.setItem('shanlu-open', 'exam'); } catch (e) {}
      this.switchLevel(n);
    };
    switchLevel = (n) => {
      if (n === LV) return;
      this.persistNow();
      try { localStorage.setItem('shanlu-level', String(n)); } catch (e) {}
      prefSet('level', n);
      window.location.reload();
    };
    toggleTheme = () => { prefSet('themeSet', true); this.setState({ theme:this.state.theme === 'dark' ? 'light' : 'dark' }); };

    aiVals() {
      const S = this.state;
      const aiEff = S.aiMode || !HAS_SCRIPTS;   // without practice scripts, Speak is the AI conversation only
      const quiet = !S.szh && !S.spy && !S.sen;
      const hasMic0 = S.asrMode === 'alibaba' ? !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext)) : !!(window.webkitSpeechRecognition || window.SpeechRecognition);
      const vo = !!S.aiVoiceOnly && !S.aiTyping && hasMic0;   // voice only: Mingming's lines are heard, not read, until you tap Show text
      const lastAiIdx = (() => { for (let i = S.aim.length - 1; i >= 0; i--) if (S.aim[i].who === 'ai') return i; return -1; })();
      const msgs = S.aim.map((m, k) => ({
        who:m.who, isAi:m.who === 'ai', zh:m.zh, py:m.py, en:m.en,
        showZh:vo ? (m.who === 'me' || !!m.rev) : S.szh, showPy:vo ? (!!m.py && (m.who === 'me' || !!m.rev)) : S.spy && !!m.py, showEn:vo ? (!!m.rev && !!m.en && m.who === 'ai') : S.sen && !!m.en && m.who === 'ai',
        canReveal:vo && m.who === 'ai' && !m.rev, reveal:() => this.aiReveal(k), canSlow:vo && m.who === 'ai' && k === lastAiIdx, slower:() => this.aiSlower(k),
        hasMem:!!m.mem, memText:m.mem || '', hasMis:!!(m.mis && m.mis.length), misText:m.mis ? (m.misF ? 'Finale goal done: ' : 'Mission: you used ') + m.mis.join(', ') : '',
        quiet:vo ? (m.who === 'ai' && !m.rev) : quiet, quietText:m.who === 'ai' ? 'Listen to Mingming' : 'You said it', pc:S.playing === 'aim' + k ? 'on' : '', play:() => this.aiPlay(k),
        hasOutside:m.outside.length > 0, outsideText:'Not in this site\'s ' + (TOPL <= 2 ? 'HSK 1 or HSK 2' : LV_NAMES.slice(0, -1).join(', ') + ' or ' + LV_NAMES[LV_NAMES.length - 1]) + ' lists, so no pinyin: ' + m.outside.join(' '),
        hasPv:!!(m.pv && m.pv.length), pvText:'HSK ' + (TOPL + 1) + ' preview: ' + (m.pv || []).map(p => p.t + ' ' + p.py + ' = ' + p.en).join('  ·  '),
        hasFb:!!m.fb, fbBetter:m.fb ? m.fb.better : '', fbWhy:m.fb ? m.fb.why : '', hasOk:m.who === 'me' && !!m.judged && !m.fb,
        cmpGood:!!(m.cmp && m.cmp.same), cmpBad:!!(m.cmp && !m.cmp.same),
        cmpBadHead:m.cmp && !m.cmp.same ? 'Suggested: ' + m.cmp.sugZh + ' (' + m.cmp.sugPy + ')' : '',
        cmpBadDetail:m.cmp && !m.cmp.same ? (m.cmp.lens ? 'The suggestion has ' + m.cmp.lens.exp + ' characters and you had ' + m.cmp.lens.got + '.' : m.cmp.diffs.map(d => d.exp + (d.pe ? ' (' + d.pe + ')' : '') + ' → you: ' + d.got + (d.pg ? ' (' + d.pg + ')' : '') + (d.tone ? ' · same sound, different tone' : '')).join('  ·  ')) : ''
      }));
      const hasMic = S.asrMode === 'alibaba' ? !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext)) : !!(window.webkitSpeechRecognition || window.SpeechRecognition);
      const mis = S.aiMis;
      const misChips = mis ? mis.g.map((g, i) => ({ k:'g' + i, t:g.t.length > 14 ? g.t.slice(0, 13) + '…' : g.t, cls:'g' + (g.ok ? ' done' : '') + (S.aiMisOpen === 'g' + i ? ' open' : ''), on:S.aiMisOpen === 'g' + i ? 'true' : 'false', fn:() => this.aiMisShow('g' + i) }))
        .concat(mis.w.map((w, i) => ({ k:'w' + i, t:w.zh, cls:'w zh' + (w.ok ? ' done' : '') + (S.aiMisOpen === 'w' + i ? ' open' : ''), on:S.aiMisOpen === 'w' + i ? 'true' : 'false', fn:() => this.aiMisShow('w' + i) }))) : [];
      const mo = mis && S.aiMisOpen ? (S.aiMisOpen[0] === 'g' ? mis.g[+S.aiMisOpen.slice(1)] : mis.w[+S.aiMisOpen.slice(1)]) : null;
      const misN = mis ? mis.g.concat(mis.w).filter(x => x.ok).length : 0, misT = mis ? mis.g.length + mis.w.length : 0;
      const finU = mis && mis.fin ? mis.fin : '', fin = finU ? finAll()[finU] : null, finHit = finU ? finUnitOf(finU) : null, finN = fin ? mis.f.filter(x => x.ok).length : 0;
      const fw = S.finWon && finAll()[S.finWon.uid] ? S.finWon : null, fwF = fw ? finAll()[fw.uid] : null;
      const lastM = S.aim[S.aim.length - 1];
      const sgOk = lastM && lastM.who === 'ai' && !S.aiBusy; const sg = sgOk && lastM.sug ? lastM.sug : null;
      return {
        retOpts:[[0.9, '90% (recommended)'], [0.85, '85%'], [0.8, '80%']].map(o => ({ label:o[1], cls:Math.abs(retention() - o[0]) < 0.001 ? 'on' : '', fn:() => this.setRetention(o[0]) })),
        tonesLabel:tonesOptional() ? 'Optional (beginner)' : 'Required', stRevSum:'Recall target ' + Math.round(retention() * 100) + '% · tones ' + (tonesOptional() ? 'optional' : 'required'), tonesCls:tonesOptional() ? '' : 'on', toggleTones:this.toggleTones,
        personSyncOn:!!(FR && FR.enabled() && FR.identity()), personSyncOff:!(FR && FR.enabled() && FR.identity()),
        keySyncCls:S.syncKeys ? 'on' : '', keySyncLabel:S.syncKeys ? 'On: my keys follow me' : 'Off: keys stay on each device', keySyncToggle:this.keySyncToggle,
        ...(() => {
          const SX = window.ShanluSecrets, sec = PERSON.secrets && PERSON.secrets.v;
          const sealed = !!(sec && SX && SX.isSealed(sec)), plain = !!(sec && !sealed && typeof sec === 'object' && (sec.key || sec.aliKey));
          const ready = !!AICFG.syncPass && S.keyLock !== 'wrong';
          const mode = !S.syncKeys ? 'off' : ready ? 'ready' : sealed ? 'unlock' : 'set';
          const ask = mode === 'set' || mode === 'unlock' || (mode === 'ready' && !!S.keyChanging);
          const msg = S.keyMsg || (mode === 'unlock' ? (S.keyLock === 'wrong' ? 'The passphrase on this device no longer opens the saved keys (it was changed on another device). Enter the new one.' : 'Your keys are saved, encrypted. Enter your passphrase to use them on this device.') : (mode === 'set' && plain ? 'Your keys are stored on the server the older way, without a passphrase. Set one now to encrypt them.' : ''));
          return { keyOn:S.syncKeys === true, keyAsk:ask, keyReady:mode === 'ready' && !S.keyChanging, keyMsgShow:!!msg, keyMsgText:msg,
            keyPassInput:S.keyPassInput || '', onKeyPassInput:(e) => this.setState({ keyPassInput:e.target.value }), keyPassGo:this.keyPassGo, keyChange:this.keyChange,
            keyAskHint:mode === 'unlock' ? 'Your key passphrase' : 'Choose a passphrase (8+ characters)', keyGoLabel:S.keyBusy ? 'One moment…' : mode === 'unlock' ? 'Unlock my keys' : mode === 'ready' ? 'Change passphrase' : 'Encrypt and save my keys' };
        })(),
        lsnLine:'Listening level ' + S.lsnLvl + ' of 5 · ' + LSN_LEVELS[S.lsnLvl - 1].name, lsnEasier:() => this.lsnStep(-1), lsnHarder:() => this.lsnStep(1), lsnAutoLabel:'Auto-adjust: ' + (S.lsnAuto ? 'on' : 'off'), lsnAutoToggle:this.lsnAutoToggle,
        lsnNote:S.lsnNote, hasLsnNote:!!S.lsnNote, aiHfLabel:'Hands-free: ' + (S.handsFree ? 'on' : 'off'), aiHfToggle:this.aiHfToggle,
        memOnLabel:S.memOn ? 'On: Mingming remembers' : 'Off: nothing is kept', memCls:S.memOn ? 'on' : '', memToggle:this.memToggle, memClear:this.memClear, hasMemFacts:S.memFacts.length > 0, noMemFacts:S.memFacts.length === 0,
        memList:S.memFacts.map((f, i) => ({ t:f.t, d:f.d || '', forget:() => this.memForget(i) })),
        aiVo:vo, aiNotVo:!vo, aiVoToggleLabel:vo ? 'Type instead' : 'Voice only', aiVoToggle:this.aiVoToggle, aiCanVo:hasMic0,
        vstreamOpts:[[true, 'Start sooner'], [false, 'Whole line first']].map(o => ({ label:o[1], cls:(AICFG.vstream !== false) === o[0] ? 'on' : '', fn:() => { AICFG.vstream = o[0]; saveAiCfg(); this.setState({ vstreamK:o[0] }); } })),
        ttsOpts:[['qwen', 'Alibaba Qwen voice (needs an Alibaba key or the group\'s shared AI)'], ['browser', 'This browser\'s own voice']].map(o => ({ label:o[1], cls:S.ttsMode === o[0] ? 'on' : '', fn:() => this.setTtsMode(o[0]) })),
        ttsVoiceOpts:TTS_VOICES.map(v => ({ label:v[1], cls:S.ttsVoice === v[0] ? 'on' : '', fn:() => this.setTtsVoice(v[0]) })), ttsIsQwen:S.ttsMode === 'qwen',
        sugClosed:!!sgOk && !(sg && sg.open), sugOpen:!!sg && sg.open, sugBtn:S.aiSugBusy ? 'Thinking…' : 'Suggest a reply', sugBtnShort:S.aiSugBusy ? 'Thinking…' : 'Suggest', sugZh:sg ? sg.zh : '', sugPy:sg ? sg.py : '', sugEn:sg ? sg.en : '',
        hasAlts:S.aiAlts.length > 0, altList:S.aiAlts.map(t => ({ t, fn:() => this.aiPickAlt(t) })), sugShow:this.aiShowSug, sugUse:this.aiUseSug, sugPc:S.playing === 'sug' ? 'on' : '', sugPlay:() => sg && this.sayAi(sg.zh, 'sug'),
        scriptMode:!aiEff, aiModeOn:aiEff, scriptCls:aiEff ? '' : 'on', aiCls:aiEff ? 'on' : '', hasModeSwitch:HAS_SCRIPTS,
        setScript:() => this.setAiMode(false), setAi:() => this.setAiMode(true),
        aiMisOn:!!mis && !fin, aiMisChips:misChips, aiMisCount:misN + ' of ' + misT, aiMisAll:!!mis && misN === misT, aiMisOff:this.aiMisOff, aiMisTurnOn:this.aiMisOn, aiMisOffShow:!mis && prefGet('aimis', true) === false && S.aim.length > 0,
        finOn:!!fin, finGlyph:fin ? fin.g : '', finCan:fin ? fin.can : '', finKick:fin ? 'Chapter finale · HSK ' + finLv(finU) + ' · Unit ' + (finHit ? finHit.i + 1 : '') : '', finSit:fin ? fin.sit : '',
        finCount:finN + ' of 3', finLvCls:'cd-l' + finLv(finU), finGoals:fin ? mis.f.map(x => ({ t:x.t, cls:x.ok ? 'done' : '' })) : [], finFinish:this.finFinish,
        finEndOpen:!!fin && !!S.finEnd && !mis.paid, finEndHead:finN === 0 ? 'No goals yet' : finN + ' of 3 goals done', finEndAgain:this.finAgain, finEndQuit:this.finQuit, finStay:this.finStay,
        finEndList:fin ? mis.f.map(x => ({ t:x.t, cls:x.ok ? 'done' : 'miss', tag:x.ok ? 'Done' : 'Not yet' })) : [],
        finWonOpen:!!fw, finWonGlyph:fwF ? fwF.g : '', finWonCan:fwF ? fwF.can : '', finWonLvCls:fw ? 'cd-l' + finLv(fw.uid) : '', finWonTilt:fw ? 'transform:rotate(' + cdTilt(fw.uid) + 'deg)' : '',
        finWonTop:fw ? 'HSK ' + finLv(fw.uid) + ' · UNIT ' + ((finUnitOf(fw.uid) || { i:0 }).i + 1) : '', finWonDate:fw ? cdDate(Date.now()) : '',
        finWonHead:fw ? (fw.first ? 'Stamped!' : 'Stamped again') : '', finWonSub:fw ? (fw.first ? 'A new page in your can-do book. +' + fw.coins + ' coins.' : 'Still got it. +' + fw.coins + ' coins.') : '',
        finWonBook:this.finBook, finWonPath:this.finQuit, finWonStay:this.finStay,
        aiMisHasOpen:!!mo, aiMisOpenZh:mo ? (mo.ex || mo.zh) : '', aiMisOpenPy:mo ? mo.py : '', aiMisOpenEn:mo ? (mo.t ? mo.t + (mo.en ? ' · ' + mo.en : '') : mo.en) : '', aiMisOpenTag:mo ? (mo.t ? 'Grammar · for example' : 'Word') + (mo.ok ? ' · used' : '') : '',
        aiNoKey:aiEff && !S.aiOn, aiReady:aiEff && S.aiOn, aiMsgs:msgs, aiBusy:S.aiBusy, aiErr:S.aiErr, hasAiErr:!!S.aiErr,
        aiInput:S.aiInput, onAiInput:(e) => this.setState({ aiInput:e.target.value }), onAiKey:(e) => { if (e.key === 'Enter') this.aiSend(); },
        aiSend:this.aiSend, aiMic:this.aiMic, aiRec:!!S.aiListen && !S.asrBusy, aiRedo:this.aiRedo, aiHasMic:hasMic, aiNoMic:!hasMic, aiMicLabel:S.asrBusy ? 'Transcribing…' : (S.aiListen ? (micPause() ? 'Listening… tap to stop' : 'Listening… tap when done') : 'Speak'),
        aiPauseLabel:'Mic waits: ' + ({ quick:'1.5 s', relaxed:'3 s', tap:'until you tap' })[Object.prototype.hasOwnProperty.call(MIC_PAUSE, AICFG.pause) ? AICFG.pause : 'relaxed'], aiPauseToggle:this.aiPauseToggle, aiMoreOn:S.aiMore ? 'true' : 'false', aiMoreLabel:S.aiMore ? 'Less' : 'More', aiMoreToggle:() => this.setState({ aiMore:!S.aiMore }), aiDockCls:S.aiMore ? 'more' : '',
        aiTimeLine:S.aiTime ? (() => {   // averages over the logged turns (one line to copy), then the last turn's total
          const L = aitGet(); const avg = (k) => { const v = L.map(x => x && x[k]).filter(x => typeof x === 'number'); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 10) / 10 : null; };
          const a = { asr:avg('asr'), reply:avg('reply'), voice:avg('voice') }; const tot = (o) => Math.round(((o.asr || 0) + (o.reply || 0) + (o.voice || 0)) * 10) / 10;
          return 'Average of ' + L.length + (L.length === 1 ? ' turn: ' : ' turns: ') + [a.asr != null ? 'words ' + a.asr + ' s' : '', a.reply != null ? 'reply ' + a.reply + ' s' : '', a.voice != null ? 'voice ' + a.voice + ' s' : ''].filter(Boolean).join(' · ') +
            ' · total ' + tot(a) + ' s (last ' + tot(S.aiTime) + ' s)';
        })() : '', hasAiTime:!!S.aiTime, aiTimeReset:() => { aitPut([]); this.setState({ aiTime:null }); }, aiMicCls:S.aiListen ? 'on' : (vo ? 'pri' : ''),
        aiScnList:[{ title:'Free chat', sub:'Anything simple', cls:S.aiScn === -1 ? 'cur' : '', img:scnImg(SSCN.free), fn:() => { this.setState({ aiPick:false }); this.aiStart(-1); } }].concat(AISCN.map((x, i) => ({ x, i })).filter(o => !o.x.bad).map(({ x, i }) => ({ title:x.title, sub:x.sub, cls:S.aiScn === i ? 'cur' : '', img:scnImg(scnArt(x)), fn:() => { this.setState({ aiPick:false }); this.aiStart(i); } }))),
        aiToday:(S.aiDays[ymd(new Date())] || 0) + ' messages today · ' + (S.aiProvider === 'alibaba' ? 'Qwen' : 'Claude'), aiSimpler:this.aiSimpler,
        aiSet:!!AICFG.key, aiUnset:!AICFG.key, aiKeyInput:S.aiKeyInput, onAiKeyInput:(e) => this.setState({ aiKeyInput:e.target.value }), aiSaveKey:this.aiSaveKey, aiRemoveKey:this.aiRemoveKey,
        aiModelOpts:AI_MODELS.map(m => ({ label:m[1], cls:S.aiModel === m[0] ? 'on' : '', fn:() => this.aiSetModel(m[0]) })), aiNote:S.aiNote, hasAiNote:!!S.aiNote,
        provAnthropic:S.aiTab !== 'alibaba', provAlibaba:S.aiTab === 'alibaba',
        provOpts:[['anthropic', 'Claude (Anthropic)'], ['alibaba', 'Qwen (Alibaba)']].map(o => ({ label:o[1] + (S.aiProvider === o[0] && S.aiOn ? ' · in use' : ''), cls:S.aiTab === o[0] ? 'on' : '', fn:() => this.viewProvider(o[0]) })),
        hasRelay:relayShown().show, relayText:relayShown().text, stAiSum:S.aiOn ? (relayOn() && !aliOwn() && !AICFG.key ? 'On: your study group\'s shared AI' : 'On: ' + (S.aiProvider === 'alibaba' ? 'Qwen (Alibaba)' : 'Claude (Anthropic)')) : 'Not set up: needs an API key',
        aliSet:S.aliOn, aliUnset:!S.aliOn, aliKeyInput:S.aliKeyInput, onAliKeyInput:(e) => this.setState({ aliKeyInput:e.target.value }),
        aliWsInput:S.aliWsInput, onAliWsInput:(e) => this.setState({ aliWsInput:e.target.value }), aliModelInput:S.aliModelInput, onAliModelInput:(e) => this.setState({ aliModelInput:e.target.value }),
        aliModelOpts:ALI_MODELS.map(m => ({ label:m[1], cls:S.aliModelInput === m[0] ? 'on' : '', fn:() => this.aliPreset(m[0]) })),
        aliCanUse:S.aliOn && S.aiProvider !== 'alibaba', aiCanUse:!!AICFG.key && S.aiProvider === 'alibaba', useAli:() => this.setProvider('alibaba'), useAnth:() => this.setProvider('anthropic'),
        aiTestKey:this.aiTestKey, aiTestLabel:S.aiTesting ? 'Testing…' : 'Test connection', aliSaveKey:this.aliSaveKey, aliRemoveKey:this.aliRemoveKey, aliTest:this.aliTest, aliTestLabel:S.aliTesting ? 'Testing…' : 'Test connection', aliNote:S.aliNote, hasAliNote:!!S.aliNote,
        asrOpts:[['browser', 'This browser\'s own recogniser'], ['alibaba', 'Alibaba Qwen3-ASR (needs an Alibaba key or the group\'s shared AI)']].map(o => ({ label:o[1], cls:S.asrMode === o[0] ? 'on' : '', fn:() => this.setAsr(o[0]) }))
      };
    }

    examVals() {
      const S = this.state, m = S.exm;
      const secName = (s) => (s === 'listening' ? 'Listening' : s === 'writing' ? 'Writing' : 'Reading');
      const hist = (S.exams || []).slice(-5).reverse().map(h => {
        const pts = (h.l != null ? secPts(h.l, h.lt || 20) : 0) + (h.r != null ? secPts(h.r, h.rt || 20) : 0) + (h.wm && h.w != null ? secPts(h.w, h.wt || 100) : 0);
        const what = h.mode === 'full' ? 'Full exam' : h.mode === 'writing' ? (h.wm ? 'Writing' : 'Writing practice') : secName(h.mode);
        const parts = [];
        if (h.l !== null && h.l !== undefined) parts.push('Listening ' + h.l + '/' + (h.lt || 20));
        if (h.r !== null && h.r !== undefined) parts.push('Reading ' + h.r + '/' + (h.rt || 20));
        if (h.w !== null && h.w !== undefined) parts.push('Writing ' + h.w + '/' + (h.wt || 10));
        return { text:new Date(h.at).toLocaleDateString('en-US', { month:'short', day:'numeric' }) + ' · ' + what, score:h.mode === 'full' ? pts + ' / ' + (h.wm ? 300 : 200) : parts.join(' '), detail:h.mode === 'full' ? parts.join(' · ') : '' };
      });
const chartAll = (S.exams || []).filter(h => h.mode === 'full').slice(-6).map(h => { const pts = (h.l != null ? secPts(h.l, h.lt || 20) : 0) + (h.r != null ? secPts(h.r, h.rt || 20) : 0) + (h.wm && h.w != null ? secPts(h.w, h.wt || 100) : 0); const pct = Math.round(pts / (h.wm ? 3 : 2)); return { pct, label:pct + '%', date:new Date(h.at).toLocaleDateString('en-US', { month:'short', day:'numeric' }), barH:Math.round(pct * 1.6) + 'px', cls:pct >= 60 ? 'pass' : '' }; });
      const v = {
        examAvailable:!!EXAMBANK, exHome:!m, exRun:!!m && m.stage === 'run', exBreak:!!m && m.stage === 'break', exResult:!!m && m.stage === 'result',
        startFull:() => this.startExam('full'), startListening:() => this.startExam('listening'), startReading:() => this.startExam('reading'), startWriting:() => this.startExam('writing'), examHasWriting:HAS_WRITING, exWriteBtn:wMarkable() ? 'Writing only' : 'Writing practice',
        exMarking:!!m && m.stage === 'marking', exMarkFail:!!m && m.stage === 'markfail', exMarkErr:m && m.markErr ? m.markErr : '', exMarkAgain:this.exMark, exMarkSkip:this.exMarkSkip,
        exMarkSkipLabel:m && m.mode === 'full' ? 'Finish without writing' : 'Leave it', exMarkSkipNote:m && m.mode === 'full' ? 'Finishing without writing saves your listening and reading. Writing then has to be taken again on its own for the seal.' : 'Leaving drops this writing; nothing is saved.',
        exMarkText:'The AI is checking every sentence: about a minute. Your answers are kept.',
        histChart:chartAll, hasChart:chartAll.length > 0, chartNote:chartAll.length > 1 ? (chartAll[chartAll.length - 1].pct >= chartAll[0].pct ? '+' : '') + (chartAll[chartAll.length - 1].pct - chartAll[0].pct) + ' points since ' + chartAll[0].date : 'Your first full exam is on the chart.',
        histRows:hist, hasHist:hist.length > 0, noHist:hist.length === 0, exClose:this.exClose, exContinue:this.exContinue
      };
      if (!m) return v;
      if (m.stage === 'break') {
        const l = m.results.listening;
        const rd = m.results.reading;
        v.exBreakH = rd ? 'Reading is done' : 'Listening is done'; v.exBreakGo = rd ? 'Start Writing' : 'Start Reading';
        v.exBreakText = rd ? rd.correct + '/' + rd.total + ' right · Next: Writing, ' + FW_N + ' tasks, ' + (FREE ? FREE.minutes : 30) + ' min, marked by the AI'
          : l.correct + '/' + l.total + ' right · Next: Reading, ' + EXAM_N.reading + ' questions, ' + EXAM_MIN.reading + ' min';
      }
      if (m.stage === 'run') {
        const q = m.qs[m.i];
        const left = Math.max(0, m.endAt - Date.now());
        const used = m.plays[q.id] || 0;
        const chosen = m.ans[q.id];
        const picks = (m.picks && m.picks[q.id]) || [];
        const taken = {};
        if (q.kind === 'match') m.qs.forEach(o => { if (o.part === q.part && o.id !== q.id && m.ans[o.id] !== undefined) taken[m.ans[o.id]] = true; });
        Object.assign(v, {
          exSection:secName(m.sec) + ' · Part ' + PART[q.part].n, exInst:PART[q.part].inst, exN:m.i + 1, exTotal:m.qs.length,
          exTimer:Math.floor(left / 60000) + ':' + pad(Math.floor(left / 1000) % 60), exTimerCls:left < 60000 ? 'warn' : '',
          exListen:!!q.audio, exPlaysLeft:2 - used, exCanPlay:used < 2, exPlayDis:used < 2 ? 'false' : 'true', exPlayCls:S.playing === 'exq' ? 'on' : '', exPlay:this.exPlay,
          exHasPic:!!q.pic && !exPhoto(q.pic), exPic:q.pic || '', exHasPhoto:!!exPhoto(q.pic), exPhoto:exPhoto(q.pic) ? exPhoto(q.pic).u : '', exPhotoAlt:exPhoto(q.pic) ? exPhoto(q.pic).a : '', exHasText:!!q.text, exText:q.text || '', exTextCls:'zh ex-text' + ((q.text || '').length >= 90 ? ' passage' : ''),
          exHasHint:!!q.hint, exHint:q.hint ? 'Pinyin: ' + q.hint : '', exIsType:q.kind === 'type', exTypedVal:(m.typed && m.typed[q.id]) || '', exType:this.exType,
          exIsFree:/^w(sent|story|essay)$/.test(q.kind), exWriteVal:(m.typed && m.typed[q.id]) || '', exWrite:this.exWrite,
          exWPh:q.kind === 'wsent' ? 'Write one sentence with ' + q.word : q.kind === 'wstory' ? 'Write your story here' : q.prac ? 'Write your text here' : 'Write your essay here',
          exWRows:q.kind === 'wsent' ? 3 : 9, exHasWord:q.kind === 'wsent', exWord:q.word || '', exWordPy:q.wpy || '', exCap:q.cap || '', exHasCap:!!q.cap,
          exHasPics:q.kind === 'wstory', exPics:(q.pics || []).map((p, k) => ({ n:k + 1, img:exPhoto(p[0]) ? exPhoto(p[0]).u : '', has:!!exPhoto(p[0]), emo:p[0], cap:p[1] })),
          exHasTopic:q.kind === 'wessay', exTopic:q.zh || '', exTopicPy:q.py || '', exTopicEn:q.en || '', exTask:q.task || '', exTaskEn:q.task_en || '',
          exCount:q.min ? hanCount((m.typed && m.typed[q.id]) || '') + ' characters · at least ' + q.min : hanCount((m.typed && m.typed[q.id]) || '') + ' characters', exCountCls:q.min && hanCount((m.typed && m.typed[q.id]) || '') >= q.min ? 'ok' : '', exHasCount:/^w(sent|story|essay)$/.test(q.kind),
          exIsOrder:q.kind === 'order', exBuilt:picks.map(k => q.opts[k].label).join('') || '＿＿＿＿', exClear:this.exClearPicks, exCanClear:picks.length > 0,
          exOpts:q.opts.map((o, k) => ({ letter:(q.kind === 'tf' || q.kind === 'order') ? '' : LETTERS[k], label:o.label, emo:!!o.emoji, hasImg:!!(o.emoji && exPhoto(o.label)), noImg:!(o.emoji && exPhoto(o.label)), img:o.emoji && exPhoto(o.label) ? exPhoto(o.label).u : '', alt:o.emoji && exPhoto(o.label) ? exPhoto(o.label).a : '', big:(q.kind === 'pic' || o.emoji) ? 'true' : '',
            cls:((q.kind === 'order' ? picks.indexOf(o.v) >= 0 : chosen === o.v) ? 'on ' : '') + (taken[o.v] ? 'used ' : ''), pick:() => this.exPick(o.v) })),
          exOptsCls:'k-' + q.kind, exPal:m.qs.map((o, k) => ({ n:k + 1, cls:(k === m.i ? 'cur ' : '') + (m.ans[o.id] !== undefined ? 'done' : ''), go:() => this.exGo(k) })),
          exPrev:() => this.exGo(m.i - 1), exNext:() => this.exGo(m.i + 1), exCanPrev:m.i > 0, exCanNext:m.i < m.qs.length - 1,
          exSubmit:() => this.exSubmit(false), exSubmitLabel:'Submit ' + secName(m.sec).toLowerCase(), exOpen:m.qs.filter(o => m.ans[o.id] === undefined).length,
          hasConfirm:!!m.confirm, exConfirmMsg:m.qs.filter(o => m.ans[o.id] === undefined).length + ' question(s) are unanswered. Press submit again to finish anyway.'
        });
      }
      if (m.stage === 'result') {
        const secs = ['listening', 'reading', 'writing'].filter(s => m.results[s]).map(s => {
          const r = m.results[s]; const pct = Math.round(100 * r.correct / r.total);
          return { name:secName(s), text:r.free ? 'Marked by the AI' : r.correct + ' of ' + r.total + ' right', pts:secPts(r.correct, r.total) + ' / 100', pct:pct + '%', ok:pct >= LVL.PASS_PCT, cls:pct >= LVL.PASS_PCT ? 'good' : 'low', auto:r.auto,
            parts:Object.keys(r.byPart).map(p => ({ name:'Part ' + PART[p].n, score:r.byPart[p].c + ' / ' + r.byPart[p].t, cls:r.byPart[p].c === r.byPart[p].t ? 'good' : '' })) };
        });
        const fwr = m.results.writing && m.results.writing.free ? m.results.writing : null;
        const total = ['listening', 'reading'].concat(fwr ? ['writing'] : []).reduce((n, s) => n + (m.results[s] ? secPts(m.results[s].correct, m.results[s].total) : 0), 0);
        const outOf = fwr && m.mode === 'full' ? 300 : 200, passMark = outOf === 300 ? 180 : 120;
        const seal = (m.mode !== 'writing' || (!!fwr && !!m.passed)) && secs.length > 0 && secs.every(s => s.ok);
        const fwq = fwr && m.marks ? m.qs.filter(q => m.marks[q.id]) : [];
        const wrong = [];
        ['listening', 'reading', 'writing'].forEach(s => { if (m.results[s]) m.results[s].wrong.forEach(w => wrong.push(w)); });
        Object.assign(v, {
          exSecs:secs, exFull:m.mode === 'full', exSingle:m.mode !== 'full', exTotal200:total + ' / ' + outOf, exPassReal:total >= passMark,
          exVerdict:m.mode === 'writing' ? (fwr ? 'Marked by the AI. It is a careful guide, not an official score: read the corrections below, and say so if one looks wrong to you.' : 'Writing is practice here. It is not part of the 200 points or the seal.') : m.mode === 'full' ? (total >= passMark ? 'At or above ' + passMark + ' of ' + outOf + ', the pass mark of the official ' + LVN + ' test.' : 'Below ' + passMark + ' of ' + outOf + ', the pass mark of the official ' + LVN + ' test.') + (fwr ? ' Writing was marked by the AI: a careful guide, not an official score.' : '') : 'One section only. The official pass mark is on the total of all sections.',
          exUnlock:((seal && m.mode === 'full') || (!!fwr && !!m.passed)) && LV < LVL.MAX_LEVEL, exUnlockText:'You passed the ' + LVN + ' level exam. HSK ' + (LV + 1) + ' is now open.', exUnlockGo:() => this.switchLevel(LV + 1), exUnlockGoText:'Go to HSK ' + (LV + 1),
          exBonus:(m.bonus || 0) > 0, exBonusText:'+' + (m.bonus || 0).toLocaleString('en-US') + ' coins for passing ' + LVN + '.', exSealZh:'一二三四五六'.charAt(LV - 1) || '一', exSeal:seal, exNoSeal:!seal, exSealText:m.mode === 'writing' && !fwr ? 'Writing practice does not count toward the seal. The seal needs ' + LVL.PASS_PCT + '% in ' + passSecs(LV) + '.' : m.mode === 'writing' ? (seal ? 'You reached ' + LVL.PASS_PCT + '% in writing. With your best listening and reading, that passes ' + LVN + '.' : secs.every(s => s.ok) ? 'You reached ' + LVL.PASS_PCT + '% in writing. The seal also needs ' + LVL.PASS_PCT + '% in listening and in reading (your best result in each counts).' : 'Writing needs ' + LVL.PASS_PCT + '% for the seal. Read the corrections below and try another topic.') : seal ? (m.mode === 'full' ? 'You reached ' + LVL.PASS_PCT + '% in every section. That is this site\'s bar for the ' + LVN + ' seal.' : 'You reached ' + LVL.PASS_PCT + '% in the section you took. Take the full exam to open the next level.') : 'The seal here needs 80% in every section. Review the questions below and try again.',
          exWrong:wrong.map(w => ({ n:w.n, part:'Part ' + PART[w.q.part].n, zh:w.q.rev.zh, py:w.q.rev.py, en:w.q.rev.en, pic:w.q.rev.pic || '', hasPic:!!w.q.rev.pic && !exPhoto(w.q.rev.pic), hasPhoto:!!exPhoto(w.q.rev.pic), photo:exPhoto(w.q.rev.pic) ? exPhoto(w.q.rev.pic).u : '', photoAlt:exPhoto(w.q.rev.pic) ? exPhoto(w.q.rev.pic).a : '',
            right:w.q.right, yours:w.yours === undefined ? 'No answer' : (w.q.kind === 'order' || w.q.kind === 'type') ? String(w.yours) : (w.q.opts.find(o => o.v === w.yours) || { label:'' }).label })), hasWrong:wrong.length > 0, perfect:wrong.length === 0 && !(fwr && m.mode === 'writing'),
          exAgain:() => this.startExam(m.mode),
          exHasFw:fwq.length > 0, exFw:fwq.map((q, k) => {
            const mk = m.marks[q.id], yours = String(m.ans[q.id] || '').trim();
            const better = String(mk.better || '').trim();
            const scoreBits = q.kind === 'wsent' ? [] : mk.n ? ['Content ' + mk.content + '/10', 'Language ' + mk.lang + '/10', 'Range ' + mk.range + '/10'] : [];
            return { n:k + 1, part:'Part ' + PART[q.part].n, pts:mk.pts + ' / ' + mk.max, cls:mk.pts >= 0.8 * mk.max ? 'good' : mk.pts >= 0.5 * mk.max ? '' : 'low',
              hasPic:!!q.pic && !!exPhoto(q.pic), pic:q.pic && exPhoto(q.pic) ? exPhoto(q.pic).u : '', picAlt:q.cap || '', hasPics:q.kind === 'wstory', pics:(q.pics || []).map(p => ({ img:exPhoto(p[0]) ? exPhoto(p[0]).u : '', alt:p[1] })),
              ask:q.kind === 'wsent' ? 'Use ' + q.word + ' (' + q.wpy + '): ' + q.cap : q.kind === 'wstory' ? 'A story about the four pictures' : q.zh + ' · ' + q.en,
              yours:yours || 'No answer', why:mk.why || '', hasWhy:!!mk.why, bits:scoreBits.join(' · '), hasBits:scoreBits.length > 0,
              len:mk.n && q.min ? mk.n + ' characters (at least ' + q.min + ' asked' + (mk.short ? ', so the mark was scaled down' : '') + ')' : '', hasLen:!!(mk.n && q.min),
              cwhy:mk.contentWhy || '', hasCwhy:!!mk.contentWhy, note:mk.note || '', hasNote:!!mk.note,
              errs:(mk.errs || []).map(e => ({ quote:e.quote, fix:e.fix, why:e.why, tag:e.major ? 'Big' : 'Small', cls:e.major ? 'big' : 'small' })), hasErrs:!!(mk.errs && mk.errs.length), noErrs:!!yours && !(mk.errs && mk.errs.length),
              better, hasBetter:!!better && fwNorm(better) !== fwNorm(yours), model:q.model, mpy:q.mpy, men:q.men };
          })
        });
      }
      return v;
    }

    voiceVals() {
      const S = this.state;
      const all = allVoices();
      const ranked = rankedVoices();
      const chosen = pickVoice(S.voiceId);
      const manual = !!S.voiceId && ranked.some(v => v.voiceURI === S.voiceId);
      const rows = ranked.map(v => {
        const on = !!chosen && manual && v.voiceURI === chosen.voiceURI;
        return {
          name:v.name, cls:on ? 'on' : '',
          meta:v.lang + ' · ' + QUALITY_LABEL[voiceQuality(v)] + (v.localService ? '' : ' · online'),
          play:() => this.say(VOICE_SAMPLE, 'v:' + v.voiceURI, undefined, v), playCls:S.playing === 'v:' + v.voiceURI ? 'on' : '',
          use:() => this.setVoice(v.voiceURI), useLabel:on ? 'In use' : 'Use this voice', useCls:on ? 'on' : ''
        };
      });
      const everything = all.map(v => ({ line:v.name + ' · ' + v.lang + (v.localService ? '' : ' · online') }));
      let intro;
      if (!all.length) intro = 'Your browser has not listed any voices yet. If you just downloaded one, tap Refresh.';
      else if (!ranked.length) intro = 'Your browser lists ' + all.length + ' voices, but none of them is Mandarin Chinese, so audio on this site may be silent or in the wrong language.';
      else intro = 'Your browser lists ' + all.length + ' voices, ' + ranked.length + ' of them Mandarin. Unless you pick one, the site uses the best-sounding Mandarin voice it can find.';
      const speedOpts = [['Slow', 0.75], ['Relaxed', 0.9], ['Normal', 1], ['Quick', 1.15]].map(o => ({ label:o[0], cls:(S.speed || 1) === o[1] ? 'on' : '', fn:() => { this.setState({ speed:o[1] }); this.say(VOICE_SAMPLE, 'v:speed', o[1]); } }));
      return {
        stVoiSum:([['Slow', 0.75], ['Relaxed', 0.9], ['Normal', 1], ['Quick', 1.15]].find(o => o[1] === (S.speed || 1)) || ['Normal'])[0] + ' speed · device voice: ' + (chosen ? chosen.name : 'none found'),
        speedOpts, speedNote:'Audio on this site plays at the voice\'s normal pace. Pick Slow or Relaxed if you want it slower. The Listening lab has its own speed buttons.',
        voiceIntro:intro, voiceRows:rows, hasVoices:rows.length > 0,
        autoCls:manual ? '' : 'on', autoLabel:manual ? 'Use automatic' : 'In use',
        autoName:chosen ? 'Automatic: ' + chosen.name : 'Automatic',
        autoPlay:() => this.say(VOICE_SAMPLE, 'v:auto'), autoPlayCls:S.playing === 'v:auto' ? 'on' : '',
        useAuto:() => this.setVoice(''), refreshVoices:this.refreshVoices,
        showAllVoices:S.vall, allVoicesBtn:S.vall ? 'Hide the full list' : 'Show every voice the browser reports (' + all.length + ')',
        toggleAllVoices:this.toggleAllVoices, everyVoice:everything
      };
    }

    renderVals() { WINFO = new WeakMap(); try { return this.renderValsAll(); } finally { WINFO = null; } }
    renderValsAll() {
      this.state = rollDay(this.state);
      const S = this.state;
      const dark = S.theme === 'dark';
      const sd = SYS[S.sys];
      const today = ymd(new Date());
      const pc = (key) => (S.playing === key ? 'on' : '');

      // progress
      const bankKeys = Object.keys(BANK);
      const infos = bankKeys.map(zh => winfo(S.ws[zh], 0));
      const memNow = { words:Math.round(infos.reduce((a, i) => a + (i.started ? i.recallN / 100 : 0), 0)), avg:(() => { const st = infos.filter(i => i.started); return st.length ? Math.round(st.reduce((a, i) => a + i.recallN, 0) / st.length) : 0; })() };
      const weekDates = [0, 1, 2, 3, 4, 5, 6].map(daysAgo);
      const weekMin = weekDates.reduce((a, d) => a + (d === ymd(new Date()) ? Math.max(S.dayMin, window.ShanluSync.dayMinutes(S, d)) : window.ShanluSync.dayMinutes(S, d)), 0);
      const weekDays = weekDates.filter(d => S.activity[d]).length;
      const startedCount = infos.filter(i => i.started).length;
      const vocabPct = Math.round(infos.reduce((a, i) => a + i.m, 0) / bankKeys.length);
      const gramPassed = LESSONS.filter(L => (S.gres[L.id] || 0) >= 80).length;
      const gramPct = Math.round(gramPassed / LESSONS.length * 100);
      const testReady = BANK_KEYS.filter(zh => DIMS.some(k => S.ws[zh][k].s > 0)).length >= 3;
      const clipsTried = S.clipBest.filter(x => x > 0).length;
      const listenPct = HAS_LISTEN ? Math.round(S.clipBest.reduce((a, b) => a + b, 0) / CLIPS.length * 100) : 0;
      const spkDone = SCEN_LIST.filter(o => sDone(S.sres, o.x.id)).length;
      const spkPct = HAS_SCRIPTS ? Math.round(spkDone / SCEN_LIST.length * 100) : 0;
      const pctParts = [vocabPct, gramPct].concat(HAS_LISTEN ? [listenPct] : []).concat(HAS_SCRIPTS ? [spkPct] : []);
      const overall = Math.round(pctParts.reduce((a, b) => a + b, 0) / pctParts.length);
      const wm = {
        mastered:infos.filter(i => i.lv === 'mastered').length,
        familiar:infos.filter(i => i.lv === 'familiar' || i.lv === 'strong').length,
        learning:infos.filter(i => i.lv === 'learning').length
      };
      const streakShown = (S.lastActive === today || S.lastActive === daysAgo(1) || (S.lastActive && streakCovered(S.lastActive, today))) ? S.streak : 0;   // H1: a gap your shields cover keeps it
      const shNow = shieldGet(); const shUsed = {}; shNow.used.forEach(d => { shUsed[d] = true; });

      // the end-of-session celebration: how it went, in words that fit
      const rc = S.rcounts || {}; const rcN = (rc.again || 0) + (rc.hard || 0) + (rc.good || 0) + (rc.easy || 0);
      const rcAccN = rcN ? Math.round(((rc.good || 0) + (rc.easy || 0)) / rcN * 100) : 0;
      const rcAcc = rcAccN + '%';
      const rcPick = (list) => list[(S.rtotal + (S.rdone || 0)) % list.length];
      const rcHead = rcAccN >= 90 ? rcPick(['Flawless focus!', 'Superb session!', 'That was sharp!']) : rcAccN >= 70 ? rcPick(['Great session!', 'Nicely done!', 'Solid work!']) : rcAccN >= 40 ? rcPick(['Session complete!', 'Good effort, that counts!', 'You showed up, and it shows!']) : rcPick(['Done, and the misses are the learning', 'Tough one, and you finished it', 'Hard words are where memory grows']);
      const rcSub = rcAccN >= 90 ? 'Almost everything stuck. Those words will come back after longer gaps.' : rcAccN >= 70 ? 'Most of it is sticking. The ones you missed will be back soon.' : 'Words you missed will come back sooner. Seeing them again is how they stick.';
      const active = S.screen === 'quiz' ? (S.qmode === 'greview' ? 'greview' : isG(S.qmode) ? 'grammar' : 'testlobby') : S.screen === 'plesson' || S.screen === 'passage' ? 'path' : S.screen;
      const navCls = (k) => 'nav' + (active === k ? ' on' : '');
      // onboarding: who sees what (the browser tests run without it; see ONB_OFF)
      const onb = onbRead(); const onbOn = !ONB_OFF() && LV === 1;
      const noProg = totalXp(S) === 0 && startedCount === 0 && Object.keys(S.lrn || {}).length === 0;
      const flown = (() => { const j = jyRead(); return !!(j && j.seen && j.seen.length); })();   // the first flight has happened
      const guideAvail = true;   // the reference page is always one tap away
      // the first-visit flow: which step is on screen ('' once it is over, or for anyone with progress)
      const flowOn = onbOn && noProg && !onb.w && onb.p !== 'done';
      let obPh = flowOn ? (onb.p || 'intro') : '';
      if (obPh === 'fly' && flown) obPh = 'guide';
      this.obPhNow = obPh;   // (achievement toasts wait while the first-visit flow is on screen: msBusy)
      // each card shows a real screenshot of the screen it talks about (tour/*.jpg, made by tools/make-tour-shots.js); w and h are its size in pixels
      const obCards = [
        { zh:'见', tag:'Meet', title:'Meet a few words at a time', body:'The Path winds through small stops: a handful of related words, then a Grammar lesson, then Speaking practice. You meet each word, then try it. Meeting a word is not the same as knowing it.', chips:['Path', 'Grammar', 'Speaking', 'Archive'], img:'tour/path.jpg', w:748, h:760, alt:'The Path: a winding trail of word stops, grammar stops and speaking stops, some done and some still ahead' },
        { zh:'记', tag:'Recall', title:'Review brings them back in time', body:'Pick the meaning, then type it. Review returns each word just as you are about to forget it. Be honest with the buttons: Again, Hard, Good or Easy.', chips:['Review', 'My words'], img:'tour/review.jpg', w:748, h:802, alt:'A Review card showing a word, its meaning and the Again, Hard, Good and Easy buttons' },
        { zh:'用', tag:'Use', title:'Then use them', body:'Grammar lessons, listening and speaking practice. Today on Home plans a short session around your daily goal.', chips:['Grammar', 'Listening', 'Speak'], img:'tour/today.jpg', w:748, h:722, alt:'Today on Home: the daily goal, the plan button and more ways to study' },
        { zh:'路', tag:'Coins and Journey', title:'Coins take you somewhere real', body:'Everything you study earns coins. Spend them travelling to places across China, and collect passport stamps and souvenirs along the way. Your first stop was free, and you have already taken it.', chips:['Journey', 'Passport stamps', 'Souvenirs'], img:'tour/journey.jpg', w:748, h:847, alt:'A map of China with stamped regions and flight lines, a passport page of stamps and a shelf of souvenirs' },
        { zh:'友', tag:'Yours to keep', title:'Saved here, shared only if you say so', body:'Your progress lives in this browser, with a backup and sync in Settings. A friends group only ever sees your study totals.', chips:['Backup', 'Sync', 'Friends'], img:'tour/friends.jpg', w:748, h:723, alt:'The Friends board: three people with their minutes this week and streaks' },
        { zh:'家', tag:'Like an app', title:'Put Shanlu on your Home Screen', body:'In Safari, tap Share, then Add to Home Screen. In Chrome, tap Share in the top right, then Add to Home Screen. Shanlu gets its own icon, and in Safari it opens full screen, like an app.', chips:['Safari', 'Chrome', 'iPhone and iPad'], img:'tour/homescreen.svg', w:748, h:640, alt:'Three steps: tap Share, choose Add to Home Screen, then open Shanlu from its red icon on your Home Screen' }
      ];
      const obC = obCards[Math.max(0, Math.min(obCards.length - 1, S.obCard || 0))];
      const frOn = !!(FR && FR.enabled());
      const pyN = (PYC.lessons || []).filter(l => pyDoneAt(l.id)).length;
      const startShow = onbOn && S.screen === 'home' && !flowOn && ((!onb.s && Object.keys(S.lrn || {}).length === 0 && (startedCount === 0 ? (noProg || onb.p === 'done') : !!onb.qs)) || (onb.s === 'go' && !S.rcomplete && !(S.pl && S.pl.done)));
      // the first session is the first stop of the Path (see onbStartPath); its words are shown on the card
      const startStop = startShow && PATH_LVLS.length ? pathNextWord(S, pathFirstOpen(S)) : null;
      const startGoing = onb.s === 'go' && ((S.rq.length > 0 && !S.rcomplete) || (!!S.pl && !S.pl.done && S.pl.i > 0));
      const startList = startStop ? stopWords(startStop.st).filter(z => !wStarted(S, z)) : START_WORDS.filter(z => BANK[z]);
      const startWords = startList.map(z => ({ zh:z, py:BANK[z].py, en:BANK[z].en.split(/[,;]/)[0] }));
      const startLead = startStop ? (flown ? 'Your host is still waiting at arrivals. Learn to greet them: your' : 'Your') + ' first stop on the Path is ' + (startWords.length === 1 ? '1 everyday word' : startWords.length + ' everyday words') + '. You meet each one, try it, then a short check, and they go into your Review. Nothing to set up.'
        : 'Your first session is five everyday words, the same for everyone. You meet each one, pick its meaning, then type it. Nothing to set up.';
      // brand new to Chinese: the sounds course is offered on the same card (and as a row in Today's plan) instead of a card of its own
      const startSoundsShow = startShow && onb.l === 'new' && pyN === 0 && (PYC.lessons || []).length > 0;
      const obSoundsShow = false;
      const startDoneShow = onbOn && onb.s === 'done' && onb.v !== 'path' && onb.d === ymd(new Date()) && S.rcomplete;   // the end of the first session: what to do next
      // phones: five tabs, each opening a section whose screens are one tap away in a strip under the header
      const GROUPS = [['home', ['home']], ['learn', ['path', 'library', 'games', 'cando']], ['review', ['review', 'greview', 'testlobby', 'mistakes']], ['talk', ['listen', 'speak', 'sprint']], ['journey', ['journey']]];
      const SUBOF = { words:'library', grammar:'library', gtrack:'library', web:'library', pinyin:'library', exam:'path' };   // pages reached from another page of the same tab: that page stays lit
      const BRANCH = ['acct', 'friends', 'ach', 'voice', 'guide'];   // reached from the Account page (the avatar) or the quiet "You" links, not from a tab
      const SUBLABEL = { path:'Path', library:'Library', games:'Games', cando:'Can do', review:'Words', greview:'Grammar', testlobby:'Test', mistakes:'Mistakes', listen:'Listening', speak:'Speaking', sprint:'Sprint', home:'Today', journey:'Journey' };
      const curScreen = S.screen === 'quiz' ? (S.qmode === 'greview' ? 'greview' : isG(S.qmode) ? 'grammar' : 'testlobby') : S.screen === 'plesson' || S.screen === 'passage' ? 'path' : S.screen;
      const hlScreen = SUBOF[curScreen] || curScreen;
      const navGroup = BRANCH.indexOf(curScreen) >= 0 ? '' : (GROUPS.find(g => g[1].indexOf(hlScreen) >= 0) || GROUPS[0])[0];
      const inBranch = BRANCH.indexOf(curScreen) >= 0;
      const gcls = (id) => 'nav' + (navGroup === id ? ' on' : '');
      const subnavItems = ((GROUPS.find(g => g[0] === navGroup) || [0, []])[1]).map(id => [id, SUBLABEL[id]]);

      // friends board
      const frIdent = FR && FR.enabled() ? FR.identity() : null;
      const frToday = ymd(new Date());
      const frRows = S.fr ? window.ShanluFriends.sortRows(S.fr.members.map(m => window.ShanluFriends.boardRow(m, frToday, S.fr.me)), S.frSort) : [];
      const frWeekMin = frRows.reduce((a, r) => a + r.minutes, 0);
      const frBarMax = Math.max(100, ...frRows.map(r => r.minutes));
      const frMe = frRows.find(r => r.isMe), frLead = frRows.slice().sort((p, q) => q.minutes - p.minutes)[0];
      const frNudge = frMe && frLead && !frLead.isMe && frLead.minutes > frMe.minutes ? (frLead.minutes - frMe.minutes) + ' min behind ' + frLead.name : (frMe && frLead && frLead.isMe && frRows.length > 1 ? 'You lead this week' : '');
      const frGoal = Math.max(1, frRows.length) * 100;
      const frAgo = S.frAt ? Math.max(0, Math.round((Date.now() - S.frAt) / 60000)) : 0;
      const frSorts = [['week', 'This week'], ['streak', 'Streak'], ['mem', 'In memory']];
      const frVals = {
        frJoined:!!frIdent, frNotJoined:!!(FR && FR.enabled()) && !frIdent, frOff:!(FR && FR.enabled()),
        frName:S.frName, frErr:S.frErr, frHasErr:!!S.frErr, frMsg:S.frMsg, frHasMsg:!!S.frMsg, frBusy:S.frBusy, frJoinText:S.frBusy ? 'Joining…' : 'Join group',
        onFrName:(e) => this.setState({ frName:e.target.value }), friendsJoin:this.friendsJoin, frLinkIn:S.frLinkIn, onFrLink:(e) => this.setState({ frLinkIn:e.target.value }), friendsSignInLink:this.friendsSignInLink, frSignText:S.frLinkBusy ? 'Signing in…' : 'Sign in with my link',
        frLoaded:!!S.fr, frWaiting:!!frIdent && !S.fr, frMine:frIdent ? frIdent.name : '', frGroup:frIdent ? frIdent.group : '',
        frNudge, frHasNudge:!!frNudge, frNudgeSub:frNudge.indexOf('behind') > 0 ? 'A short session closes the gap.' : 'Keep it up. The week resets on Monday.',
        frWeekMin, frGoal, frGoalPct:Math.min(100, Math.round(frWeekMin / frGoal * 100)) + '%', frGoalText:frWeekMin + ' of ' + frGoal + ' min',
        frSortOpts:frSorts.map(x => ({ label:x[1], cls:S.frSort === x[0] ? 'on' : '', fn:() => this.setState({ frSort:x[0] }) })),
        frRows:frRows.map((r, i) => ({
          name:r.name, initial:r.initial, avCls:'c' + (i % 4), avUrl:avUrlOf(r.isMe ? prefGet('av', '') : r.av), hasAv:!!avUrlOf(r.isMe ? prefGet('av', '') : r.av), noAv:!avUrlOf(r.isMe ? prefGet('av', '') : r.av), isMe:r.isMe, you:r.isMe ? 'You' : r.name, hasLv:r.level > 0, lvTag:'HSK ' + r.level, lvCls:'cur l' + r.level,
          rank:i + 1, barW:Math.min(100, Math.round(r.minutes / frBarMax * 100)) + '%', strip:r.week.map(m => ({ cls:m > 0 ? 'on' : '' })), studied:r.studiedToday, cls:r.isMe ? 'me' : '',
          minutes:r.hasStats ? r.minutes + ' min' : 'New', sub:(r.hasStats ? (r.streak > 0 ? r.streak + ' day streak' : 'No streak yet') + ' · ' + r.mem + ' in memory' + (r.jy ? ' · ' + r.jy.n + (r.jy.n === 1 ? ' stop' : ' stops') + ' traveled' : '') : 'Has not shared yet') + (r.isMe && r.cheers > 0 ? ' · ' + r.cheers + (r.cheers === 1 ? ' cheer' : ' cheers') + ' for you' : ''),
          canCheer:!r.isMe, cheerCls:r.cheered ? 'on' : '', hasCheers:r.cheers > 0, cheers:r.cheers, cheerLabel:(r.cheered ? 'You cheered ' : 'Cheer for ') + r.name, cheer:() => this.friendsCheer(r.id)
        })),
        frStudied:frRows.filter(r => r.studiedToday).length, frCount:frRows.length,
        frAvatars:frRows.slice(0, 8).map((r, i) => ({ initial:r.initial, avUrl:avUrlOf(r.isMe ? prefGet('av', '') : r.av), hasAv:!!avUrlOf(r.isMe ? prefGet('av', '') : r.av), noAv:!avUrlOf(r.isMe ? prefGet('av', '') : r.av), cls:'fav c' + (i % 4) + (r.studiedToday ? ' done' : ' idle'), name:r.name + (r.studiedToday ? ' studied today' : ' has not studied today') })),
        frHomeShow:!!frIdent && !!S.fr && S.screen === 'home', frHomeText:frRows.filter(r => r.studiedToday).length + ' of ' + frRows.length + ' studied today',
        goFriendsHome:() => { this.go('friends'); this.friendsRefresh(false); },
        frSyncText:S.syncBadMsg ? 'Your progress could not sync: ' + S.syncBadMsg : (this.syncInfo && this.syncInfo.ok ? 'Progress last synced on this device ' + (Math.round((Date.now() - this.syncInfo.at) / 60000) < 1 ? 'just now' : Math.round((Date.now() - this.syncInfo.at) / 60000) + ' min ago') + '.' : 'Progress has not synced on this device yet in this session.'),
        frSyncBad:!!S.syncBadMsg, frHistLine:S.revlogOld ? 'Your full answer history is not kept on the server yet: the friends server needs the newest Worker code.' : (S.revlogN ? 'Every answer you have given is kept on the server: ' + S.revlogN.toLocaleString('en-US') + ' so far (this device keeps the newest 800 per level).' : ''), frHasHist:!!(S.revlogOld || S.revlogN), frSyncNow:this.friendsSyncNow, frSyncLabel:S.frSyncing ? 'Syncing…' : 'Sync now',
        frUpdated:S.fr ? (frAgo < 1 ? 'Updated just now' : 'Updated ' + frAgo + ' min ago') : '', frRefresh:() => this.friendsRefresh(true),
        frLinkText:S.frCopied ? 'Copied' : 'Copy my link', frCopy:this.friendsCopyLink, frQrLabel:S.frQrOpen ? 'Hide QR code' : 'Show QR code', frQrToggle:this.friendsQr, frQrShow:!!(S.frQrOpen && frIdent), frQrSrc:S.frQr, frQrHasImg:!!S.frQr, frQrErr:S.frQrErr, frQrHasErr:!!S.frQrErr, frMyLink:frIdent ? window.ShanluFriends.makeLink(location.href, frIdent) : '',
        frLeaveText:S.frLeaveAsk ? 'Tap again to leave' : 'Leave group', frLeave:this.friendsLeave, frTest:this.friendsTest, frTestLabel:S.frTesting ? 'Testing…' : 'Test connection',
        frOffText:'The friends board is not set up yet. Add the address of your friends server to config.js (see worker/README.md).'
      };

      // the Achievements page: every achievement by group, earned ones lit, the rest with a hint and (where it makes sense) a bar
      let achItems = [], achSummary = '', achPct = '0%', achNext = [];
      if (S.screen === 'ach') {
        const have = prefGet('ach', {}) || {}; const am = this.achMetrics(); am.ev = {};
        const earnedN = MILESTONES.filter(x => have[x.id]).length;
        achSummary = earnedN + ' of ' + MILESTONES.length + ' earned'; achPct = Math.round(earnedN / MILESTONES.length * 100) + '%';
        const af = S.achf || 'all'; const nextUp = [];
        AGROUPS.forEach(g => {
          const list = MILESTONES.filter(x => x.grp === g); if (!list.length) return;
          const shelf = [];
          list.forEach(x => {
            const got = !!have[x.id]; let pr = null; try { pr = !got && x.prog ? x.prog(am) : null; } catch (e) {}
            const pc = pr && pr[1] > 0 ? Math.max(0, Math.min(100, Math.round(pr[0] / pr[1] * 100))) : 0;
            if (!got && pr && pc > 0 && pc < 100) nextUp.push({ icon:x.icon, title:x.title, sub:x.hint, pc, barTxt:Math.min(pr[0], pr[1]).toLocaleString('en-US') + ' of ' + pr[1].toLocaleString('en-US'), ring:pc + '%' });
            if (af === 'earned' && !got) return; if (af === 'locked' && got) return;
            shelf.push({ isHead:false, isCard:true, cls:got ? 'got' : 'lock', ring:got ? '100%' : pc + '%', icon:x.icon, title:x.title, desc:got ? x.desc : x.hint, hasBar:!!pr && !got, barW:pc + '%', barTxt:pr ? Math.min(pr[0], pr[1]).toLocaleString('en-US') + ' / ' + pr[1].toLocaleString('en-US') : '', state:got ? 'Earned' : 'Not yet' });
          });
          if (!shelf.length) return;
          achItems.push({ isHead:true, head:g, headSub:list.filter(x => have[x.id]).length + ' of ' + list.length, isCard:false });
          shelf.forEach(x => achItems.push(x));
        });
        nextUp.sort((p, q) => q.pc - p.pc);
        achNext = nextUp.slice(0, 3);
      }
      const titles = {
        home:startShow ? ['Welcome to Shanlu', 'Five words, about five minutes. You do not pick anything.'] : ['Today', S.dayMin >= S.mins ? 'Your ' + S.mins + ' minutes are done for today.' : (S.mins - S.dayMin) + ' min to go for today\'s goal.'],
        review:['Review', 'Words that are due, based on how well you remember them.'],
        library:['Library', 'Everything you can look up: words, grammar, topics and sounds.'],
        greview:['Grammar review', 'The grammar points that are due, like the word review.'],
        gtrack:['Grammar points', 'How well you know each grammar point, and when it needs a refresh.'],
        mistakes:['Your mistakes', 'Wrong answers from Review, the Path and tests land here. Practise them, ask the AI about them, and put away the ones you have got.'],
        testlobby:[LVN + ' test', 'Mixed questions from the words you have started, so you are recalling words, not just recognizing them.'],
        grammar:['Grammar', ALL ? LESSONS.length + ' lessons from every unlocked level, one at a time.' : LV === 1 ? LESSONS.length + ' lessons that cover the HSK 1 grammar outline, one at a time.' : LESSONS.length + ' lessons on the grammar of the ' + LVN + ' words, one at a time.'],
        cando:['Can do', 'Each Path unit ends with a short role-play. Pass it and the unit\'s can-do goes in your book as a stamp.'],
        sprint:['Sprint', 'One topic, three times: 90, 60, then 45 seconds. Saying the same things again in less time is how known words become fast words.'],
        speak:[S.aiMode || !HAS_SCRIPTS ? 'Talk with AI' : 'Speaking', HAS_SCRIPTS ? 'Say a short conversation out loud.' : 'Talk with Mingming, the AI conversation partner.'],
        exam:[ALL ? 'Level exams' : LVN + ' level exam', ALL ? 'Each exam belongs to one level.' : EXAMBANK ? (LV < LVL.MAX_LEVEL ? 'Pass every section to climb to HSK ' + (LV + 1) + '.' : 'Pass every section to earn the ' + LVN + ' seal.') : 'Not built yet for ' + LVN + '.'],
        path:['Path', 'Words and grammar in order, from the basics up. The next stop is always one tap away.'],
        plesson:[S.pl && STOP_BY[S.pl.id] ? stopTitle(STOP_BY[S.pl.id].st) : 'Lesson', 'Meet the words, try them, then check them.'],
        passage:['Listening', 'Hear a conversation, then answer questions about it in Chinese.'],
        games:['Games', 'Quick rounds for the things that are easy to mix up. Each game opens bit by bit as you pass lessons and start words.'],
        acct:['Account', 'You, your numbers, and the settings behind Shanlu.'],
        web:S.wmode === 'char' ? ['Shared character', 'Words built from the same character, side by side. New words are best learned on your path.'] : S.wmode === 'opp' ? ['Word pairs', 'Opposites and look-alike words, side by side. New words are best learned on your path.'] : ['Topics', 'Every topic, to browse and review. New words are best learned on your path.'],
        words:['My words', 'How well you know each word, and when it needs a refresh.'],
        pinyin:['Pinyin and tones', 'Sounds, tones and the spelling rules, with audio you can tap.'],
        ach:['Achievements', 'Things you have earned, and what is still ahead.'],
        guide:['How Shanlu works', 'The daily loop, what each part is for, and where your progress lives.'],
        journey:['Journey', 'Spend the coins you earn on trips through the Chinese-speaking world.'],
        friends:['Friends', FR && FR.identity() && FR.identity().group ? FR.identity().group + '. Only your study totals are shared.' : 'Study together. Only your study totals are shared.'],
        listen:['Listening', HAS_LISTEN ? 'Train your ear for how people really talk, not just how lessons sound.' : 'Not built yet for ' + LVN + '.'],
        voice:['Settings', 'How you study, how Chinese sounds, and where your progress is kept. Tap a row to change it.'],
        quiz:S.qmode === 'greview' ? ['Grammar review', 'Points you are weakest on come first. Write your own sentence when it asks: that is how a point becomes mastered.'] : S.qmode === 'grammar' ? ['Grammar practice', LESSONS[S.glesson].title] : [LVN + ' test', 'Take your time. Wrong answers show you why.']
      };
      const tt = titles[S.screen];

      // week strip (Monday first)
      const now = new Date();
      const dow = (now.getDay() + 6) % 7;
      const week = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((l, i) => {
        const d = new Date(now); d.setDate(now.getDate() - dow + i);
        const key = ymd(d);
        const sh = !S.activity[key] && !!shUsed[key];   // H1: a day a streak shield covered
        return { l, cls:S.activity[key] ? 'd' : sh ? 'sh' : (key === today ? 't' : ''), img:artUri('lantern', S.activity[key] ? 'on' : 'off'), sh, lan:!sh };
      });

      // H6: the weekly recap card (Home, from Monday until dismissed; the lanterns open it again)
      const wr = S.screen === 'home' ? weekRecap(S.xp + '|' + S.epoch) : null;
      const recapShow = !!(wr && wr.has && (S.recapOpen || prefGet('recapSeen', '') !== wr.mon));

      // home
      const C = 2 * Math.PI * 46;
      const ringDash = (Math.min(S.dayMin / S.mins, 1) * C).toFixed(1) + 'px ' + C.toFixed(1) + 'px';
      const nextLesson = Math.max(0, LESSONS.findIndex(L => (S.gres[L.id] || 0) < 80));
      const nextScn = (SCEN_LIST.find(o => !sDone(S.sres, o.x.id)) || SCEN_LIST[0] || { i:0 }).i;
      const grvAllI = (() => { const greg = gptReg(); return Object.keys(greg).filter(id => gptOpen(S, id)).map(id => ({ due:gptDueNow(S, id) })); })();   // grammar points open to review (their lesson is passed)
      const grvOpenToday = grvAllI.length, grvDueToday = grvAllI.filter(i => i.due).length;
      // Today's plan: a step on the Path comes first every day, then the words and grammar points that are due. Everything else is a shortcut under "More ways to study".
      const pathLvNow = PATH_LVLS.length ? pathFirstOpen(S) : 0;
      const pathStep = pathLvNow ? pathNext(S, pathLvNow) : null;   // the next stop of the path, whatever its kind
      const pathDoneToday = Math.max(0, pathDoneCount(S) - (S.pbase == null ? pathDoneCount(S) : S.pbase));
      const stopMeta = (st) => st.k === 'w' ? (() => { const n = stopWords(st).filter(z => !wStarted(S, z)).length; return n === 1 ? '1 new word' : n + ' new words'; })() : st.k === 's' ? 'Speaking scene' : st.k === 'l' ? 'Listening' : 'Grammar lesson';
      const dueWordsN = BANK_KEYS.filter(zh => { const i = winfo(S.ws[zh], 0); return i.started && i.dueN <= 0; }).length;   // the same count My words shows: words, not the cards left in this session
      const pathNewN = lrnReady(S.ws, S.lrn).length;   // words just learned on the Path (or added from Word webs) that are in Review today: they come first in the queue
      const toReviewN = dueWordsN + pathNewN;
      // How many Path steps today's plan asks for: the daily goal minus the time the due reviews will take, at about 5 minutes a step. Reviews are counted from what was due when the day began
      // (about 18 seconds each, a rough average of a word and a grammar point), so the number does not move while you review. At least 1, at most 4; a big backlog (40+ due) keeps it at 1.
      // These are estimates, not measured. Steps beyond the target are a bonus: they stay open under "More ways to study" and on the finished-day card.
      const PATH_STEP_MIN = 5, PATH_STEPS_MAX = 4, PATH_BACKLOG = 40;
      const dueAtStart = S.dcN != null ? S.dcN : dueCountsNow(S).n;
      const pathTarget = dueAtStart >= PATH_BACKLOG ? 1 : Math.max(1, Math.min(PATH_STEPS_MAX, Math.round((S.mins - dueAtStart * 0.3) / PATH_STEP_MIN)));
      const pathAllDone = pathDoneToday >= pathTarget || (!pathStep && pathDoneToday > 0);
      // A brand-new person's first day: nothing on the Path was done before today and no earlier day has any activity. Then the Path row lists the day's first stops by name,
      // so a new account sees the whole kick-off set at once (the same stops the Path starts with, in order; nothing is picked for them).
      const pathFirstDay = !!pathLvNow && pathTarget >= 2 && (S.pbase == null ? pathDoneCount(S) : S.pbase) === 0 && Object.keys(S.activity || {}).every(k => !S.activity[k] || k >= today);
      const pathFirstList = [];
      if (pathFirstDay) { (PATH_U[pathLvNow] || []).forEach(u => u.stops.forEach(st => { if (pathFirstList.length < pathTarget) pathFirstList.push({ n:pathFirstList.length + 1, title:stopTitle(st), kind:stopMeta(st), cls:stopState(S, st) === 'done' ? 'done' : '' }); })); }
      const planRows = [];
      // brand new to Chinese (chosen in the first-visit flow): one lesson of the sounds course a day comes first, until the course is done
      { const pyL = PYC.lessons || []; const onbP = onbRead();
        if (onbOn && onbP.l === 'new' && pyL.length && pyN < pyL.length) {
          const pyToday = pyL.some(l => pyDoneAt(l.id) && ymd(new Date(pyDoneAt(l.id))) === today); const pyNext = pyL.find(l => !pyDoneAt(l.id));
          planRows.push({ glyph:'拼', title:pyToday ? 'Sounds of Chinese: a lesson done' : 'Sounds of Chinese: lesson ' + (pyN + 1) + ' of ' + pyL.length, meta:pyToday ? (pyNext ? 'Next: ' + pyNext.title : 'Course done') : (pyNext ? pyNext.title : '') + ' · about 5 min',
            done:pyToday, keepOpen:true, act:'pinyin', run:() => { if (pyNext) this.pyOpenId(pyNext.id); else this.go('pinyin'); } });
        } }
      if (pathStep || pathDoneToday > 0) planRows.push({ glyph:'路',
        title:pathAllDone ? 'Path: ' + (pathDoneToday === 1 ? 'a step' : pathDoneToday + ' steps') + ' done' : (pathTarget === 1 ? 'Path: ' + stopTitle(pathStep.st) : 'Path: ' + pathTarget + ' steps today'),
        meta:pathAllDone ? (pathStep ? 'Next: ' + stopTitle(pathStep.st) : 'You have walked the whole path') : (pathTarget === 1 ? stopMeta(pathStep.st) : pathFirstList.length > 1 ? 'Your first ' + pathFirstList.length + ' stops · ' + Math.min(pathDoneToday, pathFirstList.length) + ' of ' + pathFirstList.length + ' done' : pathDoneToday + ' of ' + pathTarget + ' done · Next: ' + stopTitle(pathStep.st)), done:pathAllDone,
        stops:pathFirstList.length > 1 ? pathFirstList : [], keepOpen:true, act:'path',
        run:pathStep ? () => this.pathContinue(pathStep.st.id) : () => this.go('path') });
      if (toReviewN > 0 || S.rq.length > 0 || S.rcomplete) planRows.push({ glyph:'词', title:'Review words', meta:toReviewN > 0 ? toReviewN + (S.rcomplete ? ' still to review' : ' to review') : 'All caught up', done:S.rcomplete && toReviewN === 0, act:'review',
        run:() => { if (!S.rq.length && toReviewN > 0) this.reviewMore(); this.go('review'); } });
      // H3 (7 Dec, Alvin: "so I get speaking every day"): a speaking row every day, ticked by anything spoken out loud today (Play a Part, Take a
      // role, a chat of 4+ lines or a finale, a sprint round). It opens the next Play a Part scene (your lines said and checked).
      // 8 Dec (Alvin: "I did the speaking and reviews, not the path, but still got the chest"): it never opens a scene not yet done, because scenes
      // are Path stops too. 28 Dec (Alvin: "the same stuff over and over and very basic"): it replayed the scene done longest ago, a loop of HSK 1-2
      // scripts; now it takes turns between a role-play with goals, a timed talk and a chat in a scene, at the person's level (speakPick).
      const speakRow = HAS_SCRIPTS && SCEN_LIST.length > 0;
      if (speakRow) { const sp = this.speakPick(S, 0); const nx = S.spokeToday ? this.speakPick(S, 1) : null;
        planRows.push({ glyph:'说', title:S.spokeToday ? 'Speaking: done' : 'Speak: ' + sp.title, meta:nx ? 'Next time: ' + nx.title : sp.meta, done:!!S.spokeToday, act:'speak', run:sp.run }); }
      if (grvOpenToday > 0) planRows.push({ glyph:'复', title:'Grammar review', meta:grvDueToday > 0 ? grvDueToday + (S.grdone ? ' still due' : ' due') : 'Nothing due, short practice', done:!!S.grdone && grvDueToday === 0, act:'grv', run:() => this.startGrammarReview(true) });
      // a done row shows a tick and the minutes it took today (minutes are counted per row from the first day this was added; before that it says Done)
      const actMin = (a) => (a && S.dayAct && S.dayAct.d === today ? S.dayAct[a] || 0 : 0);
      const tasks = planRows.map(t => ({ glyph:t.glyph, title:t.title, meta:t.meta, done:!!t.done, open:!t.done || !!t.keepOpen, cls:t.done ? 'done' : '', go:t.run, stops:t.stops || [], hasStops:!!(t.stops && t.stops.length),
        doneText:actMin(t.act) ? actMin(t.act) + ' min' : 'Done' }));
      const gmDay = S.screen === 'home' ? this.gmOfDay(S) : null;
      const moreWays = [
        pathStep && pathAllDone ? { glyph:'路', label:'Another stop', sub:stopTitle(pathStep.st), tint:'t-jade', cls:'', fn:() => this.pathContinue(pathStep.st.id) } : null,
        HAS_LISTEN ? { glyph:'听', label:'Listening', sub:'Dictation drill', tint:'t-jade', cls:S.ldone ? 'done' : '', fn:() => this.go('listen') } : null,
        HAS_SCRIPTS && !speakRow ? { glyph:'说', label:'Speak', sub:(SCEN[nextScn] || NO_SC).title, tint:'t-amber', cls:S.spokeToday ? 'done' : '', fn:() => { this.setState({ sidx:nextScn, sturn:0, sdone:false, srate:{}, sline:{}, spk:null, sq:null, sview:'chat' }); this.go('speak'); this.sayOpen(nextScn); } } : null,
        { glyph:'语', label:'Grammar lesson', sub:LESSONS[nextLesson].title, tint:'t-seal', cls:'', fn:() => { this.setState({ ggopen:null, gq:'', glesson:nextLesson }); this.go('grammar'); } },
        gmDay ? { glyph:'辨', label:'Game of the day', sub:gmDay.sub, tint:'t-amber', cls:gmDay.done ? 'done' : '', fn:gmDay.go } : null,
        testReady ? { glyph:'测', label:'Test', sub:'Mixed questions', tint:'t-ink', cls:S.tdone ? 'done' : '', fn:() => this.go('testlobby') } : null,
        { glyph:'书', label:'Library', sub:'Look things up', tint:'t-ink', cls:'', fn:() => this.go('library') }
      ].filter(Boolean);
      // The finished day: once every task of today's plan is done, Today shows this in place of the greeting and the plan (tomorrow's lantern, what is due tomorrow, a bonus round)
      const dayDone = !startShow && tasks.length > 0 && tasks.every(t => t.done);
      const finV = {};
      if (dayDone) {
        const stk = Math.max(1, streakShown);
        const dueTomorrow = BANK_KEYS.filter(zh => { const x = S.ws && S.ws[zh]; if (!x || !DIMS.every(k => x[k])) return false; const i = winfo(x, 1); return i.started && i.dueN <= 0; }).length;
        const bonusGo = pathStep ? () => this.pathContinue(pathStep.st.id) : null;
        Object.assign(finV, {
          finTmr:'Tomorrow: ' + (dueTomorrow > 0 ? dueTomorrow + (dueTomorrow === 1 ? ' word comes' : ' words come') + ' due' : 'nothing due yet') + ' · Light day ' + (stk + 1),
          finMin:S.dayMin + ' min', finGoal:'goal ' + S.mins + ' min', finCoins:'+' + (S.dayXp || 0), finStreak:'Day ' + stk, finStreakSub:stk === 1 ? 'streak started' : 'in a row',
          finBonusShow:!!bonusGo, finBonusGo:bonusGo || (() => {}), finBonusSub:pathStep ? 'Path: ' + stopTitle(pathStep.st) : '',
          chestCls:S.dcPaid ? 'ch-open' + (S.chestGo ? ' ch-go' : '') + ' ' + chestFor(S.dcAmt).tier : 'ch-closed', chestOpened:!!S.dcPaid, chestTap:() => this.openChest(),
          chestAmt:'+' + (S.dcAmt || 0) + ' coins',
          chestShow:S.dcPaid || S.dcN > 0, chestNone:!S.dcPaid && !(S.dcN > 0),
          chestLabel:S.dcPaid ? 'Treasure chest, opened: ' + (S.dcAmt || 0) + ' coins' : 'Open today\'s treasure chest',
          finMore:['Listening', 'Speak'].map(l => moreWays.find(c => c.label === l)).filter(Boolean).map(c => ({ label:c.label, fn:c.fn })).concat([{ label:'Journey', fn:() => this.go('journey') }])
        });
      }
      const minOpts = [10, 20, 30, 45].map(m => ({ label:m + ' min', cls:S.mins === m ? 'on' : '', fn:() => this.setState({ mins:m }) }));
      const skills = [
        { label:'Vocabulary', detail:startedCount + ' of ' + bankKeys.length + ' words started', w:vocabPct + '%' },
        { label:'Grammar', detail:gramPassed + ' of ' + LESSONS.length + ' lessons passed', w:gramPct + '%' }
      ].concat(HAS_LISTEN ? [{ label:'Listening', detail:clipsTried + ' of ' + CLIPS.length + ' clips tried', w:listenPct + '%' }] : [])
        .concat(HAS_SCRIPTS ? [{ label:'Speaking', detail:spkDone + ' of ' + SCEN_LIST.length + ' scripts done', w:spkPct + '%' }] : []);
      skills.forEach(k => { const n = parseInt(k.w, 10) || 0; k.pctN = n; k.dash = (n / 100 * 138.23).toFixed(1) + ' 138.23'; });
      const lvList = SYS['3.0'].levels.slice((ALL ? TOPL : LV) - 1);   // this level first, then every one above it, up to HSK 9

      // the ascent: trail and mist views (art in ascent.js)
      const AS = window.ShanluAscent;
      const ascDark = S.theme === 'dark';
      const apct = (v, tot) => (v / tot * 100).toFixed(2) + '%';
      const asLabels = (t) => t.labels.map(l => ({ left:apct(l.x, t.w), top:apct(l.y, t.h), cls:(l.center ? 'c' : '') + (l.soon ? ' soon' : ''), kind:l.kind, text:l.text, sub:l.sub, hasSub:!!l.sub }));
      const totalW = bankKeys.length;
      const trD = AS.trail({ started:startedCount, total:totalW, levels:lvList, dark:ascDark, built:LVL.MAX_LEVEL });
      const trP = AS.phoneTrail({ started:startedCount, total:totalW, levels:lvList, dark:ascDark, built:LVL.MAX_LEVEL });
      const youLabel = (t) => ({ left:t === trD ? 'max(72px, ' + apct(t.you.x, t.w) + ')' : apct(t.you.x, t.w), top:apct(t.you.y, t.h), cls:t === trD ? 'c' : '', kind:'you', text:'You are here', sub:startedCount + ' word' + (startedCount === 1 ? '' : 's') + ' kept', hasSub:true });
      const trailAlt = 'Mountain trail: ' + startedCount + ' of ' + totalW + ' words learned on the way to the ' + LVN + ' level exam';
      const nextM = AS.nextMilestone(startedCount, totalW);
      const toGo = nextM - startedCount;
      const prevM = [0].concat(AS.MILESTONES).filter(m => m < nextM).pop();
      const allStarted = startedCount >= totalW;
      const studiedToday = S.lastActive === today;
      const minsLeft = Math.max(0, S.mins - S.dayMin);
      const ascCta = toReviewN > 0 ? { text:'Review ' + toReviewN + ' word' + (toReviewN === 1 ? '' : 's'), to:'review' }
        : (minsLeft > 0 ? { text:'Study ' + minsLeft + ' more minute' + (minsLeft === 1 ? '' : 's'), to:(startedCount >= totalW ? 'testlobby' : 'web') } : (startedCount >= totalW ? { text:'Test yourself', to:'testlobby' } : { text:'Learn new words', to:'web' }));
      // Today: one big button that starts the next open step of the plan, a greeting that follows the time of day
      const nextOpenTask = tasks.find(t => t.open), anyTaskDone = tasks.some(t => t.done);
      const planGo = nextOpenTask ? nextOpenTask.go : () => this.go(ascCta.to);
      const planGoText = nextOpenTask ? (anyTaskDone ? 'Continue today\'s plan' : 'Start today\'s plan') : ascCta.text;
      const hourNow = new Date().getHours();
      const greet = hourNow >= 5 && hourNow < 12 ? ['早上好', 'zǎoshang hǎo', 'Good morning'] : hourNow >= 12 && hourNow < 18 ? ['下午好', 'xiàwǔ hǎo', 'Good afternoon'] : ['晚上好', 'wǎnshang hǎo', 'Good evening'];
      // the climb card (desktop right column): how far up this level's path you are
      const climbN = PATH_LVLS.length && !ALL && PATH_U[LV] ? (() => { let t = 0, d = 0; PATH_U[LV].forEach(u => u.stops.forEach(st => { t++; if (stopState(S, st) === 'done') d++; })); return t ? Math.round(d / t * 100) : 0; })() : overall;
      // mist: one mountain per Word web topic; the mist thins as its words are learned
      const tinfo = TOPICS.map((t, i) => {
        const got = t.words.filter(zh => S.ws[zh] && winfo(S.ws[zh], 0).started).length;
        const tot = t.words.length;
        return { i, name:t.name, got, tot, clear:got === tot, near:got > 0 && got < tot && tot - got <= 3 };
      });
      const mistClear = tinfo.filter(t => t.clear).length;
      const openTopic = (i) => { this.go('web'); this.setState({ wmode:'topic', wtopic:i, wgopen:null, wtq:'' }); };
      const nearBest = tinfo.filter(t => t.got > 0 && !t.clear).sort((a, b) => (a.tot - a.got) - (b.tot - b.got) || a.i - b.i)[0];
      const mistTiles = tinfo.map(t => ({
        name:t.name, count:t.got + ' of ' + t.tot + ' words' + (t.clear ? ' · clear' : ''), clear:t.clear, near:t.near, nearText:(t.tot - t.got) + ' to clear', ring:Math.round(t.got / Math.max(1, t.tot) * 100) + '%', ringTxt:Math.round(t.got / Math.max(1, t.tot) * 100),
        cls:t.near ? 'near' : '', art:AS.mist({ frac:t.got / t.tot, idx:t.i, dark:ascDark, w:212, h:84 }), go:() => openTopic(t.i)
      }));

      // review
      const rit = S.rq.length ? S.rq[0] : bankKeys[0];
      const ritAnc = isXtra(rit);
      const rzh = ritAnc ? bankKeys[0] : itemOf(rit).zh;   // (an anchor card has no word: the word fields below fill in harmlessly)
      const rkind = S.rq.length ? this.rKind(rit) : 'flip';
      const rAuto = rkind === 'choice' || rkind === 'audio' || rkind === 'type' || rkind === 'gorder' || rkind === 'gsay' || rkind === 'ssay';
      if (S.screen === 'review' && S.rq.length && rAuto) {   // an auto-checked card is a one-question quiz: the Review screen reuses the quiz card
        const key = rit + '|' + S.rstep;
        if (this.rvKey !== key || !this.quizQs[0] || !this.quizQs[0].rv) { this.rvKey = key; this.quizQs = [this.rQuestion(rit, rkind)]; }
      }
      const rflipV = S.rflip || rkind === 'intro';
      // Review plays the word by itself where there is something to hear: a new word, a listening card, and a flip card once it is turned over.
      // The front of a flip card stays silent: it asks you to recall, and hearing the word first would give half of it away.
      {
        let autoKey = '', autoText = '', autoSlot = 'word';
        if (S.screen === 'review' && S.rq.length && !S.rcomplete) {
          if (rkind === 'intro') { autoKey = rit + '|' + S.rstep + '|i'; autoText = rzh; }
          else if (rkind === 'flip' && S.rflip) { autoKey = rit + '|' + S.rstep + '|b'; autoText = rzh; }
          else if ((rkind === 'audio' || rkind === 'gsay') && this.quizQs[0] && this.quizQs[0].audio) { autoKey = rit + '|' + S.rstep + '|a'; autoText = this.quizQs[0].audio; autoSlot = 'q'; }
          else if (rkind === 'ssay' && S.qchecked && this.quizQs[0] && this.quizQs[0].audio) { autoKey = rit + '|' + S.rstep + '|s'; autoText = this.quizQs[0].audio; autoSlot = 'q'; }   // S4: once you have said it, hear how it goes
        }
        if (autoKey !== this.autoKey) {
          this.autoKey = autoKey;
          if (autoKey && autoText && prefGet('autoplay', true) !== false) setTimeout(() => { if (this.autoKey === autoKey) this.sayAi(autoText, autoSlot); }, 200);
        }
      }
      const lrnCount = lrnReady(S.ws, S.lrn).length, lrnAll = lrnLive(S.ws, S.lrn).length, lrnTmr = lrnAll - lrnCount;
      const cal = (() => { let fN = 0, fOk = 0, aN = 0, aOk = 0; (S.rlog || []).slice(-300).forEach(e => { const ok = e[3] === 'g' || e[3] === 'e'; if (e[4] === 'f') { fN++; if (ok) fOk++; } else { aN++; if (ok) aOk++; } }); return { fN, fOk, aN, aOk }; })();
      const calGap = cal.fN >= 6 && cal.aN >= 6 ? 100 * cal.fOk / cal.fN - 100 * cal.aOk / cal.aN : 0;
      const calText = calGap >= 15 ? 'You rated ' + Math.round(100 * cal.fOk / cal.fN) + '% of flip cards Good or Easy, but got ' + Math.round(100 * cal.aOk / cal.aN) + '% right on the checked ones. When unsure, tap Again or Hard.' : '';   // shown only when the self-ratings run well ahead of the checked cards
      const rw = BANK[rzh];
      const rexL = EXS[rzh]; const rex = rexL[(strHash(rzh) + Math.floor(Date.now() / 864e5) + S.rstep) % rexL.length];
      const cinfo = winfo(S.ws[rzh], 0);
      const card = Object.assign({ zh:rw.zh, py:rw.py, en:rw.en, stage:cinfo.chipCls, stageLabel:cinfo.mLabel, sizeCls:rw.zh.length > 1 ? 'two' : '', exZh:rex.zh, exPy:rex.py, exEn:rex.en, hasNote:!!NOTE[rzh], note:NOTE[rzh] || '', reportUrl:report('Review card for ' + rw.zh, rex.zh + ' (' + rex.py + ') ' + rex.en) }, cinfo);
      const rates = [
        { key:'again', label:'Again', cls:'again' },
        { key:'hard', label:'Hard', cls:'' },
        { key:'good', label:'Good', cls:'' },
        { key:'easy', label:'Easy', cls:'easy' }
      ].map(r => Object.assign({}, r, { hint:r.key === 'again' ? 'Later today' : fmtInterval(bump(S.ws[rzh].see, r.key, { side:'see', relearn:!!this.lapsed[rzh + '#see'] }).s), fn:() => this.rate(r.key) }));
      let nextDueText = lrnTmr && !startedCount ? lrnTmr + ' new word' + (lrnTmr === 1 ? '' : 's') + ' from the Path come back tomorrow.' : '';
      if (startedCount > 0) {
        const soon = infos.filter(i => i.started).sort((a, b) => a.dueN - b.dueN)[0];
        nextDueText = 'Next word to review: ' + soon.due.toLowerCase() + '.' + (lrnTmr ? ' ' + lrnTmr + ' new word' + (lrnTmr === 1 ? '' : 's') + ' from the Path tomorrow.' : '');
      }

      // quiz
      const qs = this.quizQs.length ? this.quizQs : [{ type:'mc', kicker:'', prompt:'', options:[], correct:'', reveal:'', explain:'' }];
      const q0 = qs[Math.min(S.qi, qs.length - 1)];
      const isTyped = q0.type === 'type' || q0.type === 'cloze' || q0.type === 'write';
      const isListen = q0.type === 'listen';
      const isChoice = isListen || q0.type === 'mc';
      const isOrder = q0.type === 'order';
      const isSpot = q0.type === 'spot';
      const q = {
        kicker:q0.kicker, prompt:q0.prompt, big:q0.big || '', hasBig:!!q0.big, hasBigZh:!!q0.big && q0.type !== 'write' && q0.type !== 'ssay', hasBigEn:!!q0.big && (q0.type === 'write' || q0.type === 'ssay'), isSsay:q0.type === 'ssay', notSsay:q0.type !== 'ssay', bigCls:(q0.big || '').length > 3 ? 'sm' : '',
        sub:q0.sub || '', hasSub:!!q0.sub, placeholder:q0.placeholder || '', bigZh:q0.bigCls !== 'en', bigEn:q0.bigCls === 'en', hasCue:!!q0.cueZh, cueZh:q0.cueZh || '', cueEn:q0.cueEn || '',
        isTyped:isTyped && !(S.qself && q0.type === 'write'), isPyType:q0.type === 'type' || q0.type === 'cloze', isListen, isChoice, isOrder, isSpot, isGsay:q0.type === 'gsay', notGsay:q0.type !== 'gsay', hasRevealEn:q0.type === 'gsay' || !!q0.anc, reveal:q0.reveal, explain:q0.explain, revealPy:q0.py || '', hasRevealPy:!!q0.py,
        reportUrl:q0.type === 'write'
          // a sentence written by the learner: the report carries what was typed and what the checker said, so a wrong verdict can be looked into
          ? report('Grammar practice question ' + (S.qi + 1) + ' (Write it)', 'Write it: ' + q0.big + ' (' + q0.gtitle + ')', 'Model answer: ' + q0.model + '\nWhat I typed: ' + (S.qtyped || '') +
              '\nVerdict: ' + (S.qchecked ? (S.qcorrect ? 'marked right' : 'marked wrong') : 'not checked yet') + (S.qfeed ? '\nWhat the checker said: ' + S.qfeed : ''))
          : report((isG(S.qmode) ? 'Grammar practice' : 'Test') + ' question ' + (S.qi + 1), q0.prompt + ' / ' + q0.reveal)
      };
      // "I think mine's right" (22 Dec): a typed answer marked wrong goes to the review queue with one tap (needs the friends board)
      // (every kind with an answer of the learner's own, 22 Dec: typed, Say the sentence = what was heard, a choice, tiles in order, a tapped part)
      if (S.qchecked && !S.qcorrect && this.askMember() && String(this.quizYours(q0, ' ') || '').trim()) {
        const dk = this.dspKey();
        q.canDispute = S.dsp !== dk; q.dspDone = S.dsp === dk || S.dsp === dk + '!'; q.dspText = S.dsp === dk || S.dsp === dk + '!' ? S.dspMsg || '' : ''; q.dispute = this.dispute;
      }
      const opts = (isChoice ? q0.options : []).map((o, oi) => {
        let cls = '';
        if (S.qchecked) { if (o.id === q0.correct) cls = 'right'; else if (o.id === S.qchoice) cls = 'wrong'; }
        else if (o.id === S.qchoice) cls = 'sel';
        return { label:o.label, k:oi + 1, cls, lang:/[\u3400-\u9fff]/.test(String(o.label || '')) ? 'zh-Hans' : 'en', lcls:isListen && !q0.optsLatin ? 'zh' : String(o.label || '').length > 34 ? 'long' : '', pick:() => { if (!this.state.qchecked) this.setState({ qchoice:o.id }); } };
      });
      const tileState = S.qchecked ? (S.qcorrect ? 'right' : 'wrong') : '';
      const pickedTiles = (isOrder ? S.qpicked : []).map(id => ({ label:q0.tiles[id], cls:(tileState + ' ' + ((q0.tileCls || [])[id] || '')).trim(), fn:() => this.unpick(id) }));
      const bankTiles = (isOrder ? q0.tiles : []).map((label, id) => ({ label, cls:(S.qpicked.indexOf(id) >= 0 ? 'ghost ' : '') + ((q0.tileCls || [])[id] || ''), fn:() => this.pick(id) }));
      const spotTokens = (isSpot ? q0.tokens : []).map((label, id) => {
        let cls = '';
        if (S.qchecked) { if (id === q0.spot || (id === S.qchoice && (q0.also || []).indexOf(id) >= 0)) cls = 'right'; else if (id === S.qchoice) cls = 'wrong'; }
        else if (id === S.qchoice) cls = 'sel';
        return { label, isTok:true, isPunct:false, cls, pick:() => { if (!this.state.qchecked) this.setState({ qchoice:id }); } };
      }).concat(isSpot && q0.punct ? [{ label:q0.punct, isTok:false, isPunct:true, cls:'', pick:() => {} }] : []);
      const segs = qs.map((_, i) => ({ cls:S.qres[i] === true ? 'ok' : S.qres[i] === false ? 'miss' : (i === S.qi ? 'cur' : '') }));
      // Grammar review shows lanterns like the word Review: one per tenth of the session, lit as cards are answered
      const qAnswered = qs.reduce((n, _, i) => n + (S.qres[i] === true || S.qres[i] === false ? 1 : 0), 0);
      const qLitN = qs.length ? Math.floor(qAnswered / qs.length * 10) : 0;
      const qLants = Array.from({ length:10 }, (_, i) => ({ cls:i < qLitN ? 'lit' : (i === qLitN ? 'now' : '') }));
      const canCheck = this.canCheck();
      const total = qs.length;
      const acc = Math.round(S.qscore / total * 100);
      const resTitle = acc >= 80 ? 'Strong run' : acc >= 60 ? 'Solid work' : 'Good start';
      const resSub = S.qmode === 'greview' ? 'Each point you answered has moved on in its own memory. Check the tracker to see which are strong and which are mastered.' : S.qmode === 'grammar'
        ? (acc >= 80 ? 'Lesson passed. It now counts toward your grammar progress.' : 'You need 80% to pass a lesson. Read the explanation again and have another go.')
        : 'Your score is saved to the list of recent tests.';
      const resGain = S.qmode === 'greview' ? 'Grammar review saved' : S.qmode === 'grammar' ? (acc >= 80 ? 'Lesson passed' : 'Not passed yet (80% needed)') : 'Test saved to your history';

      // speak (practice script)
      const sc = SCEN[S.sidx] || NO_SC;
      const turns = sc.you.length;
      const msgs = [];
      const listenOnly = !S.szh && !S.spy && !S.sen;   // everything hidden: just listen
      for (let k = 0; k <= turns; k++) {
        const aiL = scnLine(sc.ai[k], k > 0 && scnPick(S, sc, k - 1)), meL = k < turns ? scnLine(sc.you[k], scnPick(S, sc, k)) : null;   // after a choice, the line you chose and the answer to it
        const aiK = 'ai.' + k + (k > 0 && scnPick(S, sc, k - 1) && sc.ai[k] && sc.ai[k].alt ? '.alt' : ''), meK = 'you.' + k + (k < turns && scnPick(S, sc, k) && sc.you[k].alt ? '.alt' : '');
        const hid = S.srate[k] === undefined;   // Play a Part: not rated yet, so only heard
        const rk = { g:'Got it', p:'Partly', l:'Lost it' }[S.srate[k]] || '';
        if (S.sturn >= k) msgs.push({ segs:this.gsSegs(aiL.zh, 's', sc.id, aiK), who:'ai' + (hid ? ' hid' : ''), isAi:true, zh:aiL.zh, py:aiL.py, en:aiL.en, showZh:S.szh && !hid, showPy:S.spy && !hid, showEn:S.sen && !hid, quiet:listenOnly || hid, quietText:hid ? 'Listen: no text until you say how much you caught' : 'Listen to Mingming', hasNote:!!rk && S.srate[k] !== 'g', note:rk, noteCls:'rate-' + S.srate[k], pc:pc('ai' + k), play:() => this.say(aiL.zh, 'ai' + k) });
        const sl = (S.sline || {})[k];
        if (k < turns && S.sturn > k) msgs.push({ segs:this.gsSegs(meL.zh, 's', sc.id, meK), who:'me', isAi:false, zh:meL.zh, py:meL.py, en:meL.en, showZh:S.szh, showPy:S.spy, showEn:S.sen, quiet:listenOnly, quietText:'You said it',
          hasNote:!!sl, note:sl ? { right:'Said right', close:'Close', miss:'Not quite', skip:'Skipped' }[sl.v] + (sl.h && sl.v !== 'skip' ? ' (with a hint)' : '') : '', noteCls:sl ? (sl.v === 'right' ? 'good' : sl.v === 'skip' ? 'pv' : 'fix') : '', pc:'', play:() => {} });
      }
      const spNeedRate = !S.sdone && !S.sq && S.srate[S.sturn] === undefined;   // Play a Part: rate her newest line first
      const canTalk = S.sturn < turns && !spNeedRate;
      const target = sc.you[Math.min(S.sturn, turns - 1)];
      const goals = sc.goals.map((g, i) => ({ t:g, cls:S.sturn >= i + 1 ? 'ok' : '' }));
      const wchips = sc.words.map(x => ({ zh:x.zh, py:x.py, play:() => this.sayAi(x.zh, 'w' + x.zh) }));
      const scenarios = SCEN_LIST.map(({ x, i }) => ({ glyph:x.glyph, title:x.title, sub:x.sub, state:sDone(S.sres, x.id) ? 'Done' : (i === S.sidx ? 'Now' : 'Open'), cls:(sDone(S.sres, x.id) ? 'done ' : '') + (i === S.sidx ? 'cur' : ''), fn:() => this.pickScenario(i) }));

      // word webs and word memory
      const webCount = Object.keys(S.wlearned).length;
      const capReached = webCount >= limitOf(S);
      // a word in its learning phase counts as added (no Add button), but not as learned: it is not "in memory" until it has been recalled in Review
      const mini = (zh) => { const i = winfo(S.ws[zh], 0); return S.lrn[zh] && !i.started ? Object.assign({}, i, { lv:'learning', mLabel:'Learning', chipCls:'learning', started:true, recallText:'In your next Review', due:'Learn it in Review' }) : i; };
      // "Show example": the word's own example sentence (the same checked sentences used in My words and the tests)
      const exOf = (zh) => { const l = EXS[zh]; const e = l ? l[(S.wexn[zh] || 0) % l.length] : null; return e ? { zh:e.zh, py:e.py, en:e.en } : { zh:'', py:'', en:'' }; };
      const exFor = (zh, avail) => {
        const e = exOf(zh);
        const open = avail && !!S.wex[zh];
        return { hasExBtn:avail && !!e.zh, exOpen:open, exLabel:open ? 'Hide example' : 'Show example', exToggle:() => this.toggleEx(zh),
          exZh:e.zh, exPy:e.py, exEn:e.en, exPlay:() => this.sayAi(e.zh, 'x' + zh), exPc:pc('x' + zh),
          hasExMore:(EXS[zh] || []).length > 1, exNext:() => this.nextEx(zh), exCount:(((S.wexn[zh] || 0) % (EXS[zh] || [0]).length) + 1) + ' of ' + (EXS[zh] || []).length, hasExNote:!!NOTE[zh], exNote:NOTE[zh] || '' };
      };
      const dlt = (zh) => { const d = S.wdelta[zh]; return d ? { hasDelta:true, deltaText:'Mastery ' + d.from + '% → ' + d.to + '%', deltaCls:d.to >= d.from ? 'up' : 'down' } : { hasDelta:false, deltaText:'', deltaCls:'' }; };
      // Library pages: words are shown to read. "Study view" covers one side; tapping a covered side shows it for that entry only.
      const cvMode = S.wcover === 'en' || S.wcover === 'zh' ? S.wcover : 'all';
      const coverOf = (key) => { const open = cvMode === 'all' || !!(S.wpeek || {})[key]; return { showZh:open || cvMode !== 'zh', hideZh:!open && cvMode === 'zh', showEn:open || cvMode !== 'en', hideEn:!open && cvMode === 'en', peek:() => this.setState({ wpeek:Object.assign({}, S.wpeek, { [key]:true }) }) }; };
      const dotOf = (info) => info.lv === 'new' ? '' : (info.lv === 'learning' ? 'a' : 'g');
      const stackOf = (zhs) => { let l = 0, k = 0, n = 0; zhs.forEach(z => { const i = mini(z); if (i.lv === 'new') n++; else if (i.lv === 'learning') l++; else k++; }); const t = zhs.length || 1; return { l, k, n, kw:(k / t * 100).toFixed(1) + '%', lw:(l / t * 100).toFixed(1) + '%', label:k + ' known, ' + l + ' learning, ' + n + ' new' }; };
      const wordRow = (zh, key) => {
        const b = BANK[zh]; const info = mini(zh); const isNew = info.lv === 'new'; const ex = exOf(zh);
        return Object.assign({}, info, lvInfo(zh), {
          zh, py:b.py, en:b.en, cls:isNew ? 'new' : 'ok', dot:dotOf(info), notNew:!isNew, isNew, canAdd:isNew && !capReached, capHit:isNew && capReached,
          pc:pc('w' + zh), play:() => this.sayAi(zh, 'w' + zh), learn:() => this.learnWord(zh),
          hasEx:!!ex.zh, exZh:ex.zh, exPy:ex.py, exEn:ex.en, exPlay:() => this.sayAi(ex.zh, 'x' + zh), exPc:pc('x' + zh),
          hasExMore:(EXS[zh] || []).length > 1, exNext:() => this.nextEx(zh), exCount:(((S.wexn[zh] || 0) % (EXS[zh] || [0]).length) + 1) + ' of ' + (EXS[zh] || []).length, hasExNote:!!NOTE[zh], exNote:NOTE[zh] || ''
        }, coverOf(key || zh));
      };
      const coverOpts = [['all', 'Show all'], ['en', 'Cover English'], ['zh', 'Cover Chinese']].map(x => ({ label:x[1], cls:cvMode === x[0] ? 'on' : '', fn:() => this.setState({ wcover:x[0], wpeek:{} }) }));
      const hubNow = HUBS[S.whub];
      // the family, grouped by where the shared character sits (first, last, elsewhere) so the pattern shows: 学 + something, something + 学
      const hubPos = (w) => w.parts[0][0] === hubNow.hub ? 0 : (w.parts[1][0] === hubNow.hub ? 1 : 2);
      const hubGrpNames = [hubNow.hub + ' at the start', hubNow.hub + ' at the end', 'Related words'];
      const hubSorted = hubNow.words.map((w, i) => ({ w, i, g:hubPos(w) })).sort((a, b) => a.g - b.g || a.i - b.i);
      const hubCards = hubSorted.map((x, k) => {
        const w = x.w; const r = wordRow(w.zh); const hz = hubNow.hub;
        const hideP = (c) => (r.hideZh && c !== hz) ? '?' : c;
        return Object.assign(r, { showGrp:k === 0 || hubSorted[k - 1].g !== x.g, grpLabel:hubGrpNames[x.g] + ' (' + hubSorted.filter(y => y.g === x.g).length + ')',
          p1w:w.parts[0][0], p2w:w.parts[1][0],
          p1c:hideP(w.parts[0][0]), p1n:r.hideEn ? '·' : w.parts[0][1], p1cls:w.parts[0][0] === hz ? 'hub' : '',
          p2c:hideP(w.parts[1][0]), p2n:r.hideEn ? '·' : w.parts[1][1], p2cls:w.parts[1][0] === hz ? 'hub' : '',
          reportUrl:report('Word web card', w.zh + ' (' + BANK[w.zh].py + ') ' + BANK[w.zh].en + '; parts ' + w.parts.map(p => p[0] + '=' + p[1]).join(', '))
        }, exFor(w.zh, r.showZh && r.showEn));
      });
      const hubNewN = hubNow.words.filter(w => mini(w.zh).lv === 'new').length;
      const hubSum = hubNow.words.length + ' words share it' + (hubNewN > 0 ? ' · ' + hubNewN + ' not in My words yet' : ' · all in My words');
      const hubTiles = HUBS.map((h, i) => { const st = stackOf(h.words.map(w => w.zh)); return { zh:h.hub, n:h.words.length, label:h.hub + ', ' + h.words.length + ' words' + (st.n === 0 ? ', all started' : ''), cls:(S.whub === i ? 'on ' : '') + (st.n === 0 ? 'done' : (st.k + st.l > 0 ? 'part' : '')), fn:() => this.setState({ whub:i, gfq:0, gfpick:null, wpeek:{} }) }; });
      const hubStack = stackOf(hubNow.words.map(w => w.zh));
      const gapNow = hubNow.gaps[S.gfq % hubNow.gaps.length];
      const gapDone = S.gfpick !== null;
      const gapOpts = seededShuffle(gapNow.opts, GAP_SEED + S.whub * 131 + (S.gfq % hubNow.gaps.length) * 17).map(zh => ({ zh, py:BANK[zh].py, cls:!gapDone ? '' : (zh === gapNow.ans ? 'right' : (zh === S.gfpick ? 'wrong' : '')), fn:() => this.gapPick(zh) }));
      const fillLine = !gapDone ? '' : (S.gfpick === gapNow.ans ? 'Right. ' : 'Not quite. ') + gapNow.ans + ' (' + BANK[gapNow.ans].py + ') means ' + BANK[gapNow.ans].en + '.';
      const oppTabsAll = [['all', 'All', OPPS.length], ['opp', 'Opposites', OPPS.filter(o => !o.pair).length], ['pair', 'Partners', OPPS.filter(o => o.pair).length]];
      const oppTabs = !OPPS.some(o => o.pair) ? [] : oppTabsAll.filter(t => t[2] > 0).map(t => ({ label:t[1], n:t[2], cls:S.wopptab === t[0] ? 'on' : '', fn:() => this.setState({ wopptab:t[0] }) }));
      const oppSorted = OPPS.filter(o => S.wopptab === 'opp' ? !o.pair : (S.wopptab === 'pair' ? !!o.pair : true)).map((o, i) => ({ o, i })).sort((x, y) => (x.o.pair ? 1 : 0) - (y.o.pair ? 1 : 0) || x.i - y.i);
      const oppRows = oppSorted.map(({ o }, k) => {
        const A = BANK[o.a]; const B = BANK[o.b];
        const key = o.a + '|' + o.b;
        const ra = wordRow(o.a, key); const rb = wordRow(o.b, key);
        const side = (r, p) => ({ [p + 'zh']:r.zh, [p + 'py']:r.py, [p + 'en']:r.en, [p + 'Dot']:r.dot, [p + 'Status']:r.mLabel, [p + 'Pc']:r.pc, [p + 'Play']:r.play, [p + 'ShowZh']:r.showZh, [p + 'HideZh']:r.hideZh, [p + 'ShowEn']:r.showEn, [p + 'HideEn']:r.hideEn });
        const open = ra.showZh && ra.showEn;
        const exAvail = open && !!(exOf(o.a).zh || exOf(o.b).zh);
        const isPair = !!o.pair; const prevPair = k > 0 && !!oppSorted[k - 1].o.pair;
        return Object.assign({
          note:o.note, peek:ra.peek,
          showGrp:k === 0 || isPair !== prevPair, grpLabel:isPair ? 'Partners (' + oppSorted.filter(y => !!y.o.pair).length + ')' : 'Opposites (' + oppSorted.filter(y => !y.o.pair).length + ')',
          aAddLabel:open ? 'Add ' + A.zh : 'Add left word', bAddLabel:open ? 'Add ' + B.zh : 'Add right word',
          hasExBtn:exAvail, exOpen:exAvail && !!S.wex[A.zh + B.zh], exLabel:(exAvail && S.wex[A.zh + B.zh]) ? 'Hide examples' : 'Show examples', exToggle:() => this.toggleEx(A.zh + B.zh),
          aExZh:exOf(A.zh).zh, aExPy:exOf(A.zh).py, aExEn:exOf(A.zh).en, bExZh:exOf(B.zh).zh, bExPy:exOf(B.zh).py, bExEn:exOf(B.zh).en,
          aExPlay:() => this.sayAi(exOf(A.zh).zh, 'x' + A.zh), bExPlay:() => this.sayAi(exOf(B.zh).zh, 'x' + B.zh), aExPc:pc('x' + A.zh), bExPc:pc('x' + B.zh),
          canAddA:ra.canAdd, canAddB:rb.canAdd, hasAdd:ra.canAdd || rb.canAdd,
          canAddBoth:ra.canAdd && rb.canAdd && (limitOf(S) - webCount >= 2),
          learnA:() => this.learnWord(A.zh), learnB:() => this.learnWord(B.zh), learnBoth:() => this.learnMany([A.zh, B.zh]),
          capHit:(ra.capHit || rb.capHit),
          reportUrl:report('Pairs and opposites', A.zh + ' / ' + B.zh + ': ' + o.note)
        }, side(ra, 'a'), side(rb, 'b'));
      });
      const topicNow = TOPICS[S.wtopic];
      const topicChips = topicNow.words.map(zh => wordRow(zh));
      const topicStack = stackOf(topicNow.words);
      const grpTopics = TOPICS.map((t, i) => i).filter(i => TOPICS[i].group === topicNow.group);
      const topicKick = topicNow.group + ' · topic ' + (grpTopics.indexOf(S.wtopic) + 1) + ' of ' + grpTopics.length;
      const topicStarted = topicNow.words.filter(zh => mini(zh).started).length;
      const topicOpts = TOPICS.map((t, i) => ({ label:t.name, count:tinfo[i].got + '/' + tinfo[i].tot, cls:(S.wtopic === i ? 'on' : '') + (tinfo[i].clear ? ' clear' : ''), fn:() => this.pickTopic(i) }));
      // two tiers: a group opens to show its topics. The group of the topic you are on is open by default; a search opens every group that matches.
      const normQ = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\u4e00-\u9fff ]/g, '');
      const tq = normQ(S.wtq).trim();
      const tqc = tq.replace(/ /g, '');
      const topicMatch = (t) => {
        if (!tq || normQ(t.name).includes(tq)) return { ok:true, hint:'' };
        const hits = t.words.filter(z => { const b = BANK[z]; return z.includes(tq) || normQ(b.py).replace(/ /g, '').includes(tqc) || normQ(b.en).includes(tq); });
        return hits.length ? { ok:true, hint:hits.slice(0, 3).join(' ') } : { ok:false, hint:'' };
      };
      const curGroup = TOPICS[S.wtopic] ? TOPICS[S.wtopic].group : '';
      const openGroup = S.wgopen === null || S.wgopen === undefined ? curGroup : S.wgopen;
      let topicGroups = [];
      TOPICS.forEach((t, i) => {
        let g = topicGroups.find(x => x.label === t.group);
        if (!g) { g = { label:t.group, items:[], got:0, tot:0, n:0 }; topicGroups.push(g); }
        g.got += tinfo[i].got; g.tot += tinfo[i].tot; g.n++;
        const m = topicMatch(t);
        if (m.ok) g.items.push(Object.assign({}, topicOpts[i], { hint:m.hint, hasHint:!!m.hint }));
      });
      if (tq) topicGroups = topicGroups.filter(g => g.items.length);
      topicGroups.forEach(g => {
        const open = tq ? true : openGroup === g.label;
        Object.assign(g, { open, expanded:open ? 'true' : 'false', chev:open ? '▾' : '▸', cls:(open ? 'open ' : '') + (g.label === curGroup ? 'has-cur' : ''),
          countText:g.n + ' topics · ' + g.got + '/' + g.tot, toggle:() => { if (!tq) this.setState({ wgopen:open ? '' : g.label }); } });
      });
      const topicNoMatch = !!tq && topicGroups.length === 0;
      const capOpts = LIMIT_OPTIONS.map(n => ({ label:n === 0 ? 'No limit' : String(n), cls:S.nlimit === n ? 'on' : '', fn:() => this.setLimit(n) }));
      const hubNew = hubNow.words.filter(w => mini(w.zh).lv === 'new' && !S.wlearned[w.zh]).length;
      const topicNew = topicNow.words.filter(zh => mini(zh).lv === 'new' && !S.wlearned[zh]).length;
      const dueLeft = BANK_KEYS.filter(zh => { const i = winfo(S.ws[zh], 0); return i.started && i.dueN <= 0; }).length;

      // my words
      // B3: the word rows (one object per word, with its buttons) are made only on the screens that list words; the counts come from the infos
      const needRows = S.screen === 'words' || S.screen === 'library';
      const rowsAll = needRows ? BANK_KEYS.map(zh => Object.assign({ zh, py:BANK[zh].py, en:BANK[zh].en, pc:pc('w' + zh), play:() => this.sayAi(zh, 'w' + zh) }, winfo(S.ws[zh], S.woff))) : [];
      const lvKeys = ['new', 'learning', 'familiar', 'strong', 'mastered'];
      const lvCount = {}; let dueStartedN = 0;
      lvKeys.forEach(k => { lvCount[k] = 0; });
      BANK_KEYS.forEach(zh => { const i = winfo(S.ws[zh], S.woff); lvCount[i.lv] = (lvCount[i.lv] || 0) + 1; if (i.started && i.dueCls === 'due') dueStartedN++; });
      const filters = [{ key:'all', label:'All', n:BANK_KEYS.length }].concat(lvKeys.map(k => ({ key:k, label:LEVEL_LABEL[k], n:lvCount[k] })))
        .map(f => ({ label:f.label, n:f.n, cls:S.wfilter === f.key ? 'on' : '', fn:() => this.setState({ wfilter:f.key, wshow:wPage() }) }));
      const levelSegs = lvKeys.map(k => ({ cls:'lv-' + k, w:(lvCount[k] / (BANK_KEYS.length || 1) * 100).toFixed(1) + '%' }));
      const sorters = { weak:(a, b) => a.recallN - b.recallN, due:(a, b) => a.dueN - b.dueN, strong:(a, b) => b.m - a.m };
      const qWords = S.wq.trim().toLowerCase();
      const qPlain = toneless(qWords);
      const matchRow = (r) => !qWords || r.zh.indexOf(qWords) >= 0 || r.en.toLowerCase().indexOf(qWords) >= 0 || (qPlain.length > 0 && toneless(r.py).indexOf(qPlain) >= 0);
      // exact matches (the character itself, or the whole English gloss) come first, then the chosen sort order
      const matchRank = (r) => (!qWords ? 0 : (r.zh === qWords || r.en.toLowerCase() === qWords || r.en.toLowerCase().split(/[,;(]\s*/)[0].trim() === qWords ? 0 : 1));
      const rowsFiltered = rowsAll.filter(r => (S.wfilter === 'all' || r.lv === S.wfilter) && matchRow(r)).sort((a, b) => matchRank(a) - matchRank(b) || sorters[S.wsort](a, b));
      const rowsShown = rowsFiltered.slice(0, Math.max(S.wshow, wPage())).map(r => { const n = r.lv === 'new' ? 0 : Math.max(1, Math.min(5, Math.ceil((parseFloat(r.mW) || 0) / 20))); return Object.assign({}, r, lvInfo(r.zh), { dots:[0, 1, 2, 3, 4].map(i => ({ cls:i < n ? 'on' : '' })) }); });
      const dueAllN = dueStartedN + lrnReady(S.ws, S.lrn).filter(z => !(BANK[z] && S.ws[z] && winfo(S.ws[z], S.woff).started)).length;   // due words plus the ones just learned on the Path
      // Library: look a word up by Chinese, pinyin or English
      const libQ = S.screen === 'library' ? String(S.lq || '').trim().toLowerCase() : '', libPlain = toneless(libQ);
      const libMatches = !libQ ? [] : rowsAll.filter(r => r.zh.indexOf(libQ) >= 0 || r.en.toLowerCase().indexOf(libQ) >= 0 || (libPlain.length > 0 && toneless(r.py).indexOf(libPlain) >= 0)).slice(0, 8)
        .map(r => ({ zh:r.zh, py:r.py, en:r.en, play:r.play, pc:r.pc, open:() => { this.go('words'); this.setState({ wq:r.zh, wshow:wPage() }); } }));
      const lvNow = (k) => lvCount[k] || 0;
      const moreCount = rowsFiltered.length - rowsShown.length;
      const sortOpts = [['weak', 'Weakest first'], ['due', 'Due soonest'], ['strong', 'Strongest first']].map(x => ({ label:x[1], cls:S.wsort === x[0] ? 'on' : '', fn:() => this.setState({ wsort:x[0] }) }));
      // My words as big cards or a compact list (one line a word); saved with the person, so it follows them to other devices
      const wview = wPage() === 100 ? 'list' : 'cards';
      const viewOpts = [['cards', 'Cards'], ['list', 'List']].map(x => ({ label:x[1], cls:wview === x[0] ? 'on' : '', pressed:wview === x[0] ? 'true' : 'false', fn:() => this.setWordView(x[0]) }));
      const timeOpts = [[0, 'Today'], [7, 'In 1 week'], [30, 'In 1 month']].map(x => ({ label:x[1], cls:S.woff === x[0] ? 'on' : '', fn:() => this.setState({ woff:x[0] }) }));

      // grammar
      const gqn = String(S.gq || '').toLowerCase().trim();
      const curCat = LESSONS[S.glesson] ? LESSONS[S.glesson].cat : '';
      const openCat = S.ggopen === null || S.ggopen === undefined ? curCat : S.ggopen;
      let lessonGroups = [];
      LESSONS.forEach((l, i) => {
        let g = lessonGroups.find(x => x.label === l.cat);
        if (!g) { g = { label:l.cat, blurb:l.catBlurb, items:[], total:0, passed:0 }; lessonGroups.push(g); }
        const best = S.gres[l.id]; const passed = (best || 0) >= 80;
        g.total++; if (passed) g.passed++;
        if (gqn && !(l.title.toLowerCase().includes(gqn) || l.cat.toLowerCase().includes(gqn))) return;
        const n = LESSON_LV[l.id];
        g.items.push({ n:i + 1, title:l.title, cls:(i === S.glesson ? 'cur ' : '') + (passed ? 'done' : '') + (ALL ? ' rl' + n : ''), tag:best === undefined ? '' : best + '%', fn:() => this.pickLesson(i),
          hasLvTag:ALL, lvTag:'HSK ' + n, lvCls:(n === TOPL ? 'cur' : 'old') + ' l' + n });
      });
      if (gqn) lessonGroups = lessonGroups.filter(g => g.items.length);
      lessonGroups.forEach(g => {
        const open = gqn ? true : openCat === g.label;
        Object.assign(g, { progress:g.passed + '/' + g.total, open, expanded:open ? 'true' : 'false', chev:open ? '▾' : '▸', cls:(open ? 'open ' : '') + (g.label === curCat ? 'has-cur' : ''), toggle:() => { if (!gqn) this.setState({ ggopen:open ? '' : g.label }); } });
      });
      const gramNoMatch = !!gqn && lessonGroups.length === 0;
      const L = LESSONS[S.glesson];
      // grammar review panel and tracker
      const greg = gptReg();
      const grvLevels = S.grvLv && LVLS.indexOf(S.grvLv) >= 0 ? [S.grvLv] : LVLS.slice();
      const grvRowsAll = Object.keys(greg).filter(id => grvLevels.indexOf(greg[id].level) >= 0).map(id => {
        const info = gptInfo(S.gpt[id]); const pt = greg[id]; const open = gptOpen(S, id);
        return { id, info, pt, open, rank:(!open ? 20 : (info.started ? (info.due ? 0 : 1) : 2) + (info.mastered ? 5 : 0)) + (info.started ? info.rm / 1000 : 0) };
      }).sort((a, b) => a.rank - b.rank);
      const grvOpenN = grvRowsAll.filter(r => r.open).length;
      const lessonName = (lid) => { const l = LESSONS.find(x => x.id === lid); return l ? l.title : ''; };
      const grvStart = grvRowsAll.filter(r => r.open && r.info.started).length, grvDue = grvRowsAll.filter(r => r.open && (r.info.due || !r.info.started)).length, grvMastered = grvRowsAll.filter(r => r.open && r.info.mastered).length;
      const wordsDueN = S.rq.length > 0 && !S.rcomplete ? S.rq.length : 0, revBadgeN = wordsDueN + grvDue;   // the Review tab counts words and grammar points together
      const grvCanWrite = true;   // Write it works without an AI too (check yourself, GR3)
      const GSTAGES = ['new', 'learning', 'familiar', 'strong', 'mastered'], GSTAGE_LABEL = { new:'New', learning:'Learning', familiar:'Familiar', strong:'Strong', mastered:'Mastered' };
      const gOpenRows = grvRowsAll.filter(r => r.open);
      const gStageN = {}; GSTAGES.forEach(k => { gStageN[k] = gOpenRows.filter(r => r.info.state === k).length; });
      const gShown = grvRowsAll.filter(r => !S.gtf || S.gtf === 'all' || (r.open && r.info.state === S.gtf));
      const grvRows = (S.grvAll ? gShown : gShown.slice(0, 20)).map(r => ({
        title:r.pt.title, lv:'HSK ' + r.pt.level, hasLv:LVLS.length > 1, stage:r.open ? r.info.state : 'locked', rw:r.open ? r.info.rm + '%' : '0%', ww:r.open ? r.info.wm + '%' : '0%', label:r.open ? r.info.label : 'Locked: pass the lesson "' + lessonName(r.pt.lesson) + '"', cls:r.open ? r.info.state + (r.info.due ? ' due' : '') : 'locked',
        rtxt:r.open ? r.info.rm + '%' : '–', wtxt:!r.open ? '–' : r.pt.write.length ? (r.info.wm > 0 ? r.info.wm + '%' : 'not yet') : '–'
      }));
      const grvLvChips = (LVLS.length > 1 ? [{ label:'All', n:0 }].concat(LVLS.map(n => ({ label:'HSK ' + n, n }))) : []).map(c => ({ label:c.label, cls:(S.grvLv || 0) === c.n ? 'on' : '', fn:() => this.setState({ grvLv:c.n }) }));
      const lessonBest = S.gres[L.id];
      // how a lesson is built decides how its formula is drawn: word order gets role colours; frames, add-ons and pick-one lists stay plain, with only the key word marked
      const slotRole = gSlotRole;
      const shapeOf = gShape(L);
      const lpts = Object.keys(gptReg()).filter(k => gptReg()[k].lesson === L.id);
      if (S.screen === 'grammar' && lpts.length) this.gsNeed();
      const lPlaces = this.gsPlaces(lpts);
      const lesson = {
        seenOn:lPlaces.length > 0, seenText:'This grammar shows up in ' + lPlaces.length + (lPlaces.length === 1 ? ' listening passage or speaking scene' : ' listening passages and speaking scenes') + ' on the Path:',
        seenList:lPlaces.slice(0, 8).map(x => ({ t:x.kind + ': ' + x.title, lv:x.lv })), seenMore:lPlaces.length > 8 ? 'and ' + (lPlaces.length - 8) + ' more' : '', hasSeenMore:lPlaces.length > 8,
        kick:(L.cat ? L.cat + ' · ' : '') + 'Lesson ' + (S.glesson + 1) + ' of ' + LESSONS.length, hasLvTag:ALL, lvTag:'HSK ' + LESSON_LV[L.id], lvCls:(LESSON_LV[L.id] === TOPL ? 'cur' : 'old') + ' l' + LESSON_LV[L.id], title:L.title, pickLabel:(S.glesson + 1) + ' · ' + L.title,
        formula:L.formula.map(f => ({ t:f.t, cls:(f.k ? 'k ' : '') + (f.z ? 'zh ' : '') + (!f.k && shapeOf.k === 'slots' ? slotRole(f.t) : (!f.k && shapeOf.k !== 'slots' ? 'open' : '')), sep:f.sep, hasSep:f.sep !== '' })),
        explOpen:!S.explHide, explExpanded:S.explHide ? 'false' : 'true', explToggleText:S.explHide ? 'Show' : 'Hide', toggleExpl:() => this.setState({ explHide:!this.state.explHide }),
        shapeCls:'sh-' + shapeOf.k, shapeLabel:shapeOf.label, shapeHint:shapeOf.hint,
        explain:L.explain.map(t => ({ t })), hasMistakes:L.mistakes.length > 0, mistakes:L.mistakes.map(t => ({ t })),
        examples:L.examples.map((e, i) => ({ zh:e.zh, py:e.py, en:e.en, parts:e.parts || [], hasParts:!!(e.parts && e.parts.length), noParts:!(e.parts && e.parts.length), pc:pc('g' + i), play:() => this.say(e.zh, 'g' + i), reportUrl:report('Grammar lesson: ' + L.title, e.zh + ' (' + e.py + ') ' + e.en) })),
        count:L.q.length + ' exercises · about ' + Math.max(2, Math.round(L.q.length * 0.7)) + ' minutes',
        covers:'Official grammar outline points: ' + L.covers.join(', '),
        reportUrl:report('Grammar lesson: ' + L.title, 'the explanation or examples'),
        best:lessonBest === undefined ? 'Not tried yet' : (lessonBest >= 80 ? 'Passed with ' + lessonBest + '%' : 'Best so far: ' + lessonBest + '% (80% to pass)'),
        hasPrev:S.glesson > 0, hasNext:S.glesson < LESSONS.length - 1, prev:() => this.pickLesson(S.glesson - 1), next:() => this.pickLesson(S.glesson + 1)
      };

      // shadowing
      const shClip = CLIPS[S.dclip] || NO_CLIP;
      const shDone = S.shround >= 3;
      const shHelps = ['Read along and say it right after you hear it.', 'Same again, with characters only.', 'Now with no text. Say it from what you hear.', 'All three rounds done. Try the same clip again tomorrow.'];

      // listening lab
      const clip = CLIPS[S.dclip] || NO_CLIP;
      const clipBest = (S.clipBest && S.clipBest[S.dclip]) || 0;
      const lvInfo2 = (i) => (ALL && CLIP_LV[i] ? { hasClipLv:true, clipLv:'HSK ' + CLIP_LV[i], clipLvCls:(CLIP_LV[i] === TOPL ? 'cur' : 'old') + ' l' + CLIP_LV[i] } : { hasClipLv:false, clipLv:'', clipLvCls:'' });
      const wordsView = clip.words.map((w, i) => ({ py:S.dreveal >= 1 ? w.py : '', zh:S.dreveal >= 2 ? w.zh : '·', cls:S.dchecked ? (S.dmarks[i] ? 'ok' : 'miss') : '' }));
      const hits = S.dmarks.filter(m => m).length;
      const missed = clip.words.filter((w, i) => S.dchecked && !S.dmarks[i]);
      const typedOk = S.dtyped.replace(/[^a-zA-Z]/g, '').length > 0;
      const rateOpts = [0.6].concat(RUNGS).map(r => ({ label:rungX(r), cls:S.drate === r ? 'on' : '', fn:() => this.setState({ drate:r }) }));
      // D1: the room under the clip, and mixed voices (listening lab)
      const nzS = nzScene(), nzL = nzLevel(), vmix = !!prefGet('vmix', false);
      const nzVals = {
        nzSel:(e) => this.noiseSet(e.target.value), nzLvSel:(e) => this.noiseSet(undefined, Number(e.target.value)),
        ...Object.fromEntries(NZ_SCENES.map((x, i) => ['nzR' + i, x[0] === nzS])), ...Object.fromEntries(NZ_LEVELS.map((x, i) => ['nzL' + i, x[0] === nzL])),
        nzOpts:NZ_SCENES.map(x => ({ v:x[0], sel:x[0] === nzS, label:x[1], cls:x[0] === nzS ? 'on' : '', pressed:x[0] === nzS ? 'true' : 'false', fn:() => this.noiseSet(x[0]) })),
        nzOpen:!!S.nzOpen, nzOpenA:S.nzOpen ? 'true' : 'false', nzToggle:() => this.setState({ nzOpen:!this.state.nzOpen }),
        nzSum:(S.nzOpen ? '▾ ' : '▸ ') + 'Room and voices: ' + (nzS ? NZ_SCENES.find(x => x[0] === nzS)[1] + ' (' + NZ_LEVELS.find(x => x[0] === nzL)[1].toLowerCase() + ')' : 'quiet') + (vmix ? ', mixed voices' : ''),
        nzOn:!!nzS, nzLvOpts:NZ_LEVELS.map(x => ({ v:String(x[0]), sel:x[0] === nzL, label:x[1], cls:x[0] === nzL ? 'on' : '', pressed:x[0] === nzL ? 'true' : 'false', fn:() => this.noiseSet(undefined, x[0]) })),
        nzHint:!nzS ? 'Real life is rarely quiet. Pick a room to hear the clip over chatter, traffic or a train.' : nzL >= 2 ? 'Busy or loud and all right counts for the Noisy room achievements.' : 'Light: easy to hear through. Busy or Loud counts for the Noisy room achievements.',
        vmixOpts:[[false, 'One voice'], [true, 'Mix voices']].map(x => ({ label:x[1], cls:x[0] === vmix ? 'on' : '', pressed:x[0] === vmix ? 'true' : 'false', fn:() => this.voiceMixSet(x[0]) })),
        vmixNote:vmix ? (S.dvoice ? 'This clip: ' + ({ m:'a man', v2:'a second woman', v3:'a third woman' })[S.dvoice] + '.' : 'This clip: the usual voice (no other recording of it yet).') : 'Mix voices plays each clip in one of four voices, so your ear does not get used to one speaker.',
      };
      const toneOpts = TONES.map((t, i) => ({
        py:t.py, label:t.label,
        cls:S.tpick === null ? '' : (i === S.tidx ? 'right' : (i === S.tpick ? 'wrong' : '')),
        fn:() => this.pickTone(i)
      }));
      const pairList = PAIR_LIST(); const pair = S.t2idx !== null ? pairList[S.t2idx] : null;
      const pairDone = !!pair && S.t2a !== null && S.t2b !== null;
      const pairOk = pairDone && pairHit(pair.t, 1, S.t2a) && pairHit(pair.t, 2, S.t2b);
      const pairOpts = (slot) => Array.from({ length:slot === 1 ? 4 : 5 }, (_, i) => {
        const n = i + 1, mine = slot === 1 ? S.t2a : S.t2b;
        const good = !!pair && pairHit(pair.t, slot, n), chosen = mine === n;
        return { py:n === 5 ? 'ma' : TONES[i].py, label:n === 5 ? 'Light and short' : TONES[i].label,
          cls:pairDone ? (good && (chosen || !pairHit(pair.t, slot, mine)) ? 'right' : (chosen ? 'wrong' : '')) : (chosen ? 'right' : ''),
          fn:() => this.pickPair(slot, n) };
      });
      const tn = (n) => n === 5 ? 'light' : String(n);
      const pairW = pair ? BANK[pair.zh] : null;
      const pairLine = !pairDone ? '' : (pairOk ? 'Right. ' : 'Not quite. ') + pair.zh + ' ' + pairW.py + ' (' + pairW.en + ') is tone ' + tn(pair.t[0]) + ' + ' + tn(pair.t[1]) + '.'
        + (pair.t[0] === 3 && pair.t[1] === 3 ? ' Two third tones in a row: the first one is said as a rising tone, so it sounds like 2 + 3. Both answers count.' : '');
      const weak = Object.keys(S.misses).filter(zh => BANK[zh]).map(zh => ({ zh, n:S.misses[zh] })).sort((a, b) => b.n - a.n).slice(0, 3)
        .map(x => ({ t:x.zh + ' ' + (CLIP_PY[x.zh] || ''), d:'Missed ' + x.n + (x.n === 1 ? ' time' : ' times') + ' in dictation' }));
      const phrases = PHRASES.map((p, i) => ({ zh:p.zh, py:p.py, en:p.en, pc:pc('ph' + i), play:() => this.say(p.zh, 'ph' + i) }));

      const lowest = skills.reduce((a, b) => (parseInt(b.w, 10) < parseInt(a.w, 10) ? b : a));
      const gapLine = lowest.label + ' is your lowest at ' + lowest.w + '. Get it to 80% to unlock the exam.';
      const examParts = [
        { glyph:'听', name:'Listening', detail:'20 questions · about 15 min', note:'Each clip plays twice.', state:'Planned' },
        { glyph:'读', name:'Reading', detail:'20 questions · about 15 min', note:'Short texts and signs, characters only.', state:'Planned' },
        { glyph:'语', name:'Grammar', detail:'15 questions · about 10 min', note:'Build sentences, fix mistakes, fill gaps.', state:'Planned' },
        { glyph:'说', name:'Speaking', detail:'4 prompts · about 6 min', note:'You speak, then review the words that were flagged.', state:'Planned' }
      ];

      return {
        focusCls:(S.screen === 'speak' && S.aiMode && S.aiMis && S.aiMis.fin) || (S.exm && (S.exm.stage === 'run' || S.exm.stage === 'break') && S.screen === 'exam') || (S.screen === 'quiz' && !S.qdone) || (S.screen === 'plesson' && S.pl && !S.pl.done) ? 'focus' : '',
        scrCls:'scr-' + S.screen + (S.screen === 'review' || S.screen === 'listen' || S.screen === 'speak' || S.screen === 'quiz' || (S.screen === 'plesson' && S.pl && !S.pl.done) ? ' am' : '') + (S.screen === 'review' && S.rq.length && rAuto ? ' rq' : ''),   // am = app mode on a phone: these screens fill the screen and do not scroll as a page
        gHomeCls:gcls('home'), gLearnCls:gcls('learn'), gReviewCls:gcls('review'), gTalkCls:gcls('talk'), gJourneyCls:gcls('journey'),
        gHome:() => this.goGroup('home'), gLearn:() => this.goGroup('learn'), gReview:() => this.goGroup('review'), gTalk:() => this.goGroup('talk'), gJourney:() => this.goGroup('journey'),
        gLearnOpen:navGroup === 'learn', gReviewOpen:navGroup === 'review', gTalkOpen:navGroup === 'talk',
        acctMiniCls:inBranch ? 'on' : '', hasBack:inBranch && curScreen !== 'acct',
        hasSubnav:subnavItems.length > 1,
        // Talk: Speaking's two modes (practice script, Talk with AI) are their own items here, so a phone shows one row instead of two stacked pill bars
        subnav:(navGroup === 'talk' && HAS_SCRIPTS ? [['listen', 'Listening'], ['speak', 'Speaking'], ['speakai', 'Talk with AI'], ['sprint', 'Sprint']] : subnavItems).map(o => {
          const n = o[0] === 'review' ? wordsDueN : o[0] === 'greview' ? grvDue : 0;
          const aiNow = hlScreen === 'speak' && !!S.aiMode;
          const on = o[0] === 'speakai' ? aiNow : o[0] === 'speak' ? hlScreen === 'speak' && !aiNow : hlScreen === o[0];
          const fn = o[0] === 'speakai' ? () => { this.go('speak'); this.setAiMode(true); } : o[0] === 'speak' ? () => { this.go('speak'); this.setAiMode(false); } : () => this.go(o[0]);
          return { label:o[1], cls:on ? 'on' : '', fn, hasN:n > 0, n }; }),
        inLib:['words', 'gtrack', 'grammar', 'web', 'pinyin'].indexOf(S.screen) >= 0, goLibrary:() => this.go('library'), isLibrary:S.screen === 'library',
        youFriends:!!(FR && FR.enabled()), youFriendsCls:'ylink' + (curScreen === 'friends' ? ' on' : ''), youSetCls:'ylink' + (curScreen === 'voice' ? ' on' : ''), youGuideCls:'ylink' + (curScreen === 'guide' ? ' on' : ''), youAchCls:'ylink' + (curScreen === 'ach' ? ' on' : ''),
        goSettings:() => this.go('voice'), goAch:() => this.go('ach'),
        goStreak:() => this.go('home'), goMem:() => this.go('words'),
        recapShow, recapTitle:wr ? wr.title : '', 
        recapRange:wr ? wr.range : '', recapDays:wr ? wr.days : 0, recapDaysS:wr ? wr.daysS : '', recapDaysCls:wr && wr.daysC ? 'wr-ch ' + wr.daysC : 'wr-ch', recapBestShort:wr ? wr.bestShort : '', recapHasBest:!!(wr && wr.bestShort),
        recapWeek:wr ? wr.week.map(d => ({ lbl:d.lbl, cls:'wr-day' + (d.on ? ' on' : '') + (d.best ? ' best' : ''), tip:new Date(d.d + 'T12:00:00').toLocaleString('en-US', { weekday:'short' }) + ': ' + (d.on ? d.min + ' min' : 'no study') })) : [],
        recapAll:wr ? wr.tiles.filter(t => t.k !== 'days').map(t => ({ v:t.v, l:t.l, s:t.s, g:t.g, sc:'wr-ch' + (t.c ? ' ' + t.c : ''), hasS:!!t.s })) : [], recapCan:!!(wr && wr.has), recapLink:!!(wr && wr.has && !recapShow), recapClose:this.recapClose, recapToggle:this.recapToggle,
        homeHero:!startShow && !dayDone, planShow:!dayDone, dayDone, ...finV, planGo, planGoText, planGoCls:'btn big today-go' + (startShow ? '' : ' pri'), greetZh:greet[0], greetPy:greet[1], greetEn:greet[2], moreWays, climbPct:climbN + '%', climbN, climbTitle:'Climb to ' + (ALL ? 'the top' : 'the HSK ' + LV + ' summit'),
        climbNote:ALL ? 'Each level has its own exam, at the top of its path.' : EXAMBANK ? (LVL.levelPassed(LV) ? LVN + ' is behind you.' : climbN >= 80 ? 'The exam is waiting at the top of your path.' : 'The ' + LVN + ' exam sits at the top of your path. It opens at 80%.') : 'The exam for ' + LVN + ' is not built yet.',
        artToday:artUri('banner', 'today'), artLibrary:artUri('banner', 'library'), artReview:artUri('banner', 'review'), artTalk:artUri('banner', 'talk'), artJourney:artUri('banner', 'journey'), artPath:artUri('banner', 'path'), artSummit:artUri('summit'),
        mingWave:artUri('ming', 'wave'), mingThink:artUri('ming', 'think'), mingCheer:artUri('ming', 'cheer'), mingSleep:artUri('ming', 'sleep'), mingThumbs:artUri('ming', 'thumbs'),
        hasTopArt:!!TOPKEY[S.screen], topCls:TOPKEY[S.screen] ? 'arted' : '',
        topArt:TOPKEY[S.screen] ? artUri('banner', TOPKEY[S.screen]) : '',
        topArtWide:TOPKEY[S.screen] ? (artUri('bannerw', TOPKEY[S.screen]) || artUri('banner', TOPKEY[S.screen])) : '',   // drawn for a wide header: the scene sits between the title and the pills
        topArtBack:TOPKEY[S.screen] ? (artUri('bannerb', TOPKEY[S.screen]) || artUri('banner', TOPKEY[S.screen])) : '',   // the same without its scene, for a header with no room between the title and the pills
        libTiles:(() => {
          const pyL = PYC.lessons || [], pyD = pyL.filter(l => pyDoneAt(l.id)).length;
          const nxtL = LESSONS.find(L => (S.gres[L.id] || 0) < 80);
          const nxtPy = pyL.find(l => !pyDoneAt(l.id));
          const pct = (n, d) => Math.round(n / Math.max(1, d) * 100);
          const stMap = {}; bankKeys.forEach((zh, i) => { stMap[zh] = infos[i].started; });
          const countSet = (list) => { const set = new Set(); list.forEach(zh => { if (stMap[zh] !== undefined) set.add(zh); }); return { n:set.size, st:[...set].filter(zh => stMap[zh]).length }; };
          const hubC = countSet(HUBS.flatMap(h => h.words.map(w => w.zh))), oppC = countSet(OPPS.flatMap(o => [o.a, o.b]));
          const hubStarted = hubC.st, hubWordsN = hubC.n, oppStarted = oppC.st, oppWordsN = oppC.n;
          const openWeb = (mode) => { this.go('web'); this.setState({ wmode:mode }); };
          return [
            { key:'words', glyph:'词', title:'Words', sub:'How well you know each word', fn:() => this.go('words') },
            { key:'grammar', glyph:'语', title:'Grammar lessons', sub:'Step-by-step lessons', fn:() => this.go('grammar') },
            { key:'gpoints', glyph:'点', title:'Grammar points', sub:'Your record for each point', fn:() => this.go('gtrack') },
            { key:'topics', glyph:'题', title:'Topics', sub:'Words grouped by theme', fn:() => openWeb('topic') },
            { key:'char', glyph:'字', title:'Shared character', sub:'Words built from the same character', fn:() => openWeb('char') },
            { key:'opp', glyph:'对', title:'Word pairs', sub:'Opposites and look-alike words', fn:() => openWeb('opp') },
            { key:'pinyin', glyph:'音', title:'Pinyin and tones', sub:'Sounds, tones and spelling rules', fn:() => this.go('pinyin') }
          ];
        })(),
        ...this.srchVals(), srchCls:S.srch ? 'srch srch-on' : 'srch', srchRole:S.srch ? 'dialog' : 'none', srchModal:S.srch ? 'true' : 'false', srchHid:S.srch ? 'false' : 'true', srchOpen:this.srchOpen, srchClose:this.srchClose, srq:S.srq || '', onSrq:(e) => this.setState({ srq:e.target.value }),
        srchKey:(e) => { if (e.key === 'Escape') this.srchClose(); else if (e.key === 'Enter') { const b = document.querySelector('.srch-res button.srch-it'); if (b) b.click(); } },
        lq:S.lq || '', onLq:(e) => this.setState({ lq:e.target.value }), lqHas:libMatches.length > 0, lqNone:!!libQ && libMatches.length === 0, lqRows:libMatches,
        libBannerShow:(prefGet('sv', {}).library || 0) < 4,
        themeCls:dark ? 't-dark' : 't-light', themeLabel:dark ? 'Switch to light' : 'Switch to dark', toggleTheme:this.toggleTheme,
        noVoice:S.noVoice, week,
        ...(() => {
          const tp = this.tipNow();
          let swOn = false; try { swOn = !!(navigator.serviceWorker && navigator.serviceWorker.controller); } catch (e) {}
          const meta = document.querySelector('meta[name="shanlu-version"]');
          return { saveFail:S.saveFail, saveInfo:S.saveInfo || '', swReady:S.swReady, updateNow:this.updateNow,
            tipShow:!!tp, tipIsInstall:!!tp && tp.id === 'install', tipIsBackup:!!tp && tp.id === 'backup', tipCls:!!tp && tp.id === 'backup' ? 'bk-strip' : '', /* (22 Dec: the backup reminder is one line) */ tipCanPrompt:!!installEvt, tipIosHow:isIos() && !installEvt, tipDismiss:this.tipDismiss, tipInstall:this.tipInstall,
            storageText:S.storagePersisted === true ? 'Protected: the browser has agreed to keep this site\'s saved data.' : S.storagePersisted === false ? 'Not protected: the browser may clear this site\'s saved data when space is short or after a long time unused. A backup or sync keeps your progress safe.' : 'Not known on this browser.',
            installedText:isStandalone() ? 'Opened as an installed app.' : 'Opened in the browser. Installing it (Share, then Add to Home Screen on iPhone) gives a full-screen app and protects the saved data.',
            versionText:(meta && meta.content ? 'Version ' + meta.content : 'Version unknown') + (swOn ? ', works offline.' : ', offline copy not active.') };
        })(),
        gapLine, examParts, navExam:navCls('exam'), goExam:() => this.go('exam'), isExam:S.screen === 'exam' && !!EXAMBANK, isExamNA:S.screen === 'exam' && !EXAMBANK,

        ...this.pyVals(S, navCls),
        // word webs and word memory
        navWeb:navCls('web'), goWeb:() => this.go('web'), isWeb:S.screen === 'web',
        navWords:navCls('words'), goWords:() => this.go('words'), isWords:S.screen === 'words',
        friendsOn:!!(FR && FR.enabled()), navFriends:navCls('friends'), isFriends:S.screen === 'friends',
        goFriends:() => { this.go('friends'); this.friendsRefresh(false); },
        ...frVals,
        ...this.pathVals(S),
        ...this.psgVals(S),
        ...this.gsVals(S),
        ...this.gamesVals(S),
        ...this.acctVals(S, { level:LVN, streak:streakShown, coins:totalXp(S).toLocaleString('en-US'), mem:memNow.words, started:startedCount, total:bankKeys.length, guide:guideAvail }),
        ...this.jyView(S),
        ...this.askVals(S),
        ...this.nbVals(S, { rzh:ritAnc ? '' : rzh, rkind, rAuto, shownEx:rex.zh }),
        isWChar:S.wmode === 'char', isWOpp:S.wmode === 'opp', isWTopic:S.wmode === 'topic',
        wCharCls:S.wmode === 'char' ? 'on' : '', wOppCls:S.wmode === 'opp' ? 'on' : '', wTopicCls:S.wmode === 'topic' ? 'on' : '',
        setWChar:() => this.setState({ wmode:'char' }), setWOpp:() => this.setState({ wmode:'opp' }), setWTopic:() => this.setState({ wmode:'topic' }),
        coverOpts, oppTabs, hasOppTabs:oppTabs.length > 0,
        topicKick, topicLearnN:topicStack.l, topicKnownN:topicStack.k, topicNewN:topicStack.n, topicKnownW:topicStack.kw, topicLearnW:topicStack.lw, topicStackLabel:topicStack.label,
        hubLearnN:hubStack.l, hubKnownN:hubStack.k, hubNewN:hubStack.n, hubKnownW:hubStack.kw, hubLearnW:hubStack.lw, hubStackLabel:hubStack.label,
        topicPrevName:TOPICS[(S.wtopic + TOPICS.length - 1) % TOPICS.length].name, topicNextName:TOPICS[(S.wtopic + 1) % TOPICS.length].name,
        hubPrevName:HUBS[(S.whub + HUBS.length - 1) % HUBS.length].hub, hubNextName:HUBS[(S.whub + 1) % HUBS.length].hub,
        hubPrev:() => this.setState({ whub:(S.whub + HUBS.length - 1) % HUBS.length, gfq:0, gfpick:null, wpeek:{} }), hubNext:() => this.setState({ whub:(S.whub + 1) % HUBS.length, gfq:0, gfpick:null, wpeek:{} }),
        webCountText:limitOf(S) === Infinity ? webCount + ' added today' : webCount + ' of ' + S.nlimit + ' added today', capNote:capReached, capCount:S.nlimit, capOpts,
        hubHasNew:hubNew > 0 && !capReached && this.lrnRoom() > 0, hubAddAllText:(hubNew <= this.lrnRoom() ? 'Add all ' + hubNew : 'Add ' + this.lrnRoom() + ' of ' + hubNew) + ' new word' + (hubNew === 1 ? '' : 's'), hubAddAll:() => this.learnMany(hubNow.words.map(w => w.zh)),
        topicHasNew:topicNew > 0 && !capReached && this.lrnRoom() > 0, topicAddAllText:(topicNew <= this.lrnRoom() ? 'Add all ' + topicNew : 'Add ' + this.lrnRoom() + ' of ' + topicNew) + ' new word' + (topicNew === 1 ? '' : 's'), topicAddAll:() => this.learnMany(topicNow.words),
        moreDue:!S.rcomplete && S.rq.length === 0 && (dueLeft > 0 || lrnCount > 0), hasMoreDue:dueLeft > 0 || lrnCount > 0, reviewMore:this.reviewMore,
        moreDueText:'Review ' + (dueLeft + lrnCount) + ' word' + (dueLeft + lrnCount === 1 ? '' : 's'),
        dueLeftText:(() => { const n = lrnCount; const all = dueLeft + n;
          return n && dueLeft ? all + ' words are ready: ' + n + ' new and ' + dueLeft + ' due.' : n ? n + ' new word' + (n === 1 ? ' is' : 's are') + ' ready.' : dueLeft + ' word' + (dueLeft === 1 ? ' is' : 's are') + ' due.'; })(), topicProgress:topicStarted + ' of ' + topicNow.words.length + ' started',
        hubCards, hubSum, hubTiles, hubZh:hubNow.hub, hubPy:hubNow.py, hubEn:hubNow.en,
        fillEn:gapNow.en, fillZh:gapNow.zh, gapOpts, gapDone, gapOptsCls:gapDone ? 'locked' : '', fillLine, gapNext:this.gapNext,
        fillReport:report('Which word fits?', gapNow.zh + ' = ' + gapNow.ans + ' / ' + gapNow.en),
        oppRows, topicChips, topicOpts, topicGroups, topicName:topicNow.name, wtq:S.wtq, onTopicSearch:(e) => this.setState({ wtq:e.target.value }), topicNoMatch, topicPos:(S.wtopic + 1) + ' of ' + TOPICS.length, topicMenuOpen:S.wtmenu ? 'true' : 'false', topicMenuShow:S.wtmenu, toggleTopicMenu:() => this.setState({ wtmenu:!this.state.wtmenu }), topicPrev:() => this.pickTopic((S.wtopic + TOPICS.length - 1) % TOPICS.length), topicNext:() => this.pickTopic((S.wtopic + 1) % TOPICS.length), tsZh:topicNow.sentence.zh, tsPy:topicNow.sentence.py, tsEn:topicNow.sentence.en,
        tsReport:report('Topic sentence', topicNow.sentence.zh + ' ' + topicNow.sentence.en),
        topicCta:topicNow.cta, goTopic:() => this.go(topicNow.to),
        lrnBanner:lrnReady(S.ws, S.lrn).length > 0 || !!S.lrnNote, lrnBannerText:S.lrnNote || (lrnReady(S.ws, S.lrn).length + ' new word' + (lrnReady(S.ws, S.lrn).length === 1 ? ' is' : 's are') + ' waiting in Review. Adding a word does not mean you know it yet: Review will have you recall it.'), goLearn:() => { this.go('review'); if (!this.state.rq.length || this.state.rcomplete) this.reviewMore(); },
        hasGlast:S.qmode === 'greview' && !!S.glast, glastText:S.glast ? S.glast.title + ', ' + S.glast.dim + ': ' + S.glast.from + '% → ' + S.glast.to + '%' : '', glastCls:S.glast && S.glast.to < S.glast.from ? 'down' : 'up',
        hasRlast:!!S.rlast, rlastText:!S.rlast ? '' : S.rlast.of ? S.rlast.zh + ': new word, recalled ' + S.rlast.step + ' of ' + S.rlast.of : S.rlast.zh + ': mastery ' + S.rlast.from + '% → ' + S.rlast.to + '%', rlastCls:S.rlast && S.rlast.to < S.rlast.from ? 'down' : 'up',
        gardenStages:lvKeys.map(k => ({ key:k, label:({ new:'New', learning:'Learning', familiar:'Familiar', strong:'Strong', mastered:'Mastered' })[k], n:lvCount[k], cls:S.wfilter === k ? 'on' : '', fn:() => this.setState({ wfilter:S.wfilter === k ? 'all' : k, wshow:wPage() }) })),
        thirstCls:dueAllN > 0 ? '' : 'ok', thirstTitle:dueAllN > 0 ? dueAllN + (dueAllN === 1 ? ' word is thirsty' : ' words are thirsty') : 'The garden is watered', thirstSub:dueAllN > 0 ? 'A short review waters them before they fade.' : 'Nothing is due right now.',
        wordsSumLine:lvNow('mastered') + ' mastered · ' + lvNow('strong') + ' strong · ' + lvNow('familiar') + ' familiar · ' + lvNow('learning') + ' learning · ' + lvNow('new') + ' new',
        wordsReviewText:dueAllN > 0 ? 'Review ' + dueAllN + ' word' + (dueAllN === 1 ? '' : 's') : (startedCount >= totalW ? 'Practice all my words' : 'Learn new words'), wordsReviewGo:() => this.go(dueAllN > 0 || startedCount >= totalW ? 'review' : 'web'),
        bankCount:BANK_KEYS.length, filters, levelSegs, sortOpts, viewOpts, wrowsCls:wview === 'list' ? 'compact' : '', timeOpts, rows:rowsShown, hasMoreWords:moreCount > 0, moreWordsText:'Show ' + Math.min(moreCount, wview === 'list' ? 100 : 40) + ' more (' + moreCount + ' left)', showMoreWords:() => this.setState({ wshow:S.wshow + (wview === 'list' ? 100 : 40) }),
        wq:S.wq, onWSearch:(e) => this.setState({ wq:e.target.value, wshow:wPage() }), noRows:rowsShown.length === 0,

        // shadowing
        isShadow:S.lmode === 'shadow', lShadowCls:S.lmode === 'shadow' ? 'on' : '', setShadow:() => this.setState({ lmode:'shadow' }),
        shNow:Math.min(S.shround + 1, 3), shTitle:'Say it after you hear it', shHelp:shHelps[S.shround],
        shZh:shClip.zh, shPy:shClip.py,
        shShowZh:S.shround < 2 || shDone, shShowPy:S.shround === 0 || shDone, shHidden:S.shround === 2,
        shCanGo:!shDone && S.shrec !== 'wait' && S.shrec !== 'rec', shDone, shGoLabel:S.shurl ? (S.shround === 2 ? 'Finish' : 'Next round') : 'I said it',
        shGoCls:S.shurl ? 'pri' : (this.shCanRec() ? '' : 'pri'),
        shadowGo:this.shadowGo, shadowNext:this.shadowNext,
        shMic:this.shCanRec() && !shDone && S.shrec !== 'rec', shStart:this.shStart, shRec:S.shrec === 'rec', shRedo:this.shRedo, shDoneRec:this.shDone, shBoth:this.shBoth, shMine:() => this.shMine(false),
        shStartLabel:S.shrec === 'wait' ? 'Listen…' : S.shurl ? 'Try it again' : 'Hear it, then say it',
        shStartCls:(S.shurl ? '' : 'pri') + (S.shrec === 'wait' ? ' on' : ''), shStartOff:S.shrec === 'wait' || S.shrec === 'rec',
        shRecOn:S.shrec === 'rec', shHasMine:!!S.shurl && S.shrec !== 'rec' && S.shrec !== 'wait',
        shHasCurve:!!S.shurl && !!S.shcurve && S.shrec !== 'rec' && S.shrec !== 'wait', shMinePath:S.shcurve ? sayPath(S.shcurve) : '', shModelPath:this.shModels[shClip.zh] ? sayPath(this.shModels[shClip.zh]) : '', shModelOn:!!this.shModels[shClip.zh],
        shCurveNote:this.shModels[shClip.zh] ? 'Solid: you. Dashed: the recording. Higher is a higher pitch; each line is centred on its own voice, so a deep and a high voice line up. Look for where yours stays flat or goes the other way.' : 'Solid: you. Higher is a higher pitch. (The recording\'s line appears once it has loaded.)',
        shPlayNote:S.shrec === 'play' ? (S.playing === 'shy' ? 'Now you…' : 'The clip first…') : 'Compare: the clip, then you. Listen for the tones and the rhythm.',
        shHasNote:!!S.shnote, shNote:S.shnote,
        shRateOpts:[0.6].concat(RUNGS).map(r => ({ label:rungX(r), cls:S.drate === r ? 'on' : '', fn:() => this.setState({ drate:r }) })),

        // listening lab
        navListen:navCls('listen'), goListen:() => this.go('listen'), isListen:S.screen === 'listen' && HAS_LISTEN, isListenNA:S.screen === 'listen' && !HAS_LISTEN,
        isDict:S.lmode === 'dict', isTone:S.lmode === 'tone',
        lDictCls:S.lmode === 'dict' ? 'on' : '', lToneCls:S.lmode === 'tone' ? 'on' : '', lPsgCls:S.lmode === 'psg' ? 'on' : '', isLPsg:S.lmode === 'psg' && !(S.role && PSG_BY[S.role.id]), isRole:S.lmode === 'psg' && !!(S.role && PSG_BY[S.role.id]), labRoleCls:S.lmode === 'psg' && S.role ? 'role-on' : '', setLPsg:() => { this.stopNative(); this.setState({ lmode:'psg', role:null, spk:null }); },
        ...(S.screen === 'listen' && S.lmode === 'psg' ? this.lpsgVals() : { lpsgGroups:[], lpsgNone:false, lpsgSome:false, lpsgHasLeft:false, lpsgQCls:'', lpsgRoleCls:'' }),
        setDict:() => this.setState({ lmode:'dict', mmix:false }), setTone:() => this.setState({ lmode:'tone' }),
        labNowG:(LAB_MODES[S.lmode] || LAB_MODES.dict)[0], labNowName:(LAB_MODES[S.lmode] || LAB_MODES.dict)[1], labNowD:(LAB_MODES[S.lmode] || LAB_MODES.dict)[2],
        labMenu:!!S.lmenu, labMenuX:S.lmenu ? 'true' : 'false', labMenuToggle:() => this.setState({ lmenu:!this.state.lmenu }), labMenuClose:() => this.setState({ lmenu:false }),
        // the menu's items: close the menu, then switch (picking the mode already on just closes it)
        lpDict:() => { this.setState({ lmenu:false }); if (this.state.lmode !== 'dict') this.setState({ lmode:'dict', mmix:false }); },
        lpMean:() => { this.setState({ lmenu:false }); if (this.state.lmode !== 'mean') this.setMean(); },
        lpShadow:() => { this.setState({ lmenu:false }); if (this.state.lmode !== 'shadow') this.setState({ lmode:'shadow' }); },
        lpTone:() => { this.setState({ lmenu:false }); if (this.state.lmode !== 'tone') this.setState({ lmode:'tone' }); },
        lpPsg:() => { this.setState({ lmenu:false }); if (this.state.lmode !== 'psg') { this.stopNative(); this.setState({ lmode:'psg', role:null, spk:null }); } },
        // Meaning: say what the clip means
        isMean:S.lmode === 'mean', lMeanCls:S.lmode === 'mean' ? 'on' : '', setMean:this.setMean,
        mStep:S.mchecked ? 'Now read it, then listen again' : (S.dplays === 0 ? 'Listen without help' : 'Say what it means'),
        mMixTag:S.mmix, mTyped:S.mtyped, mInpCls:S.mchecked ? 'locked' : '',
        onMType:(e) => { if (!this.state.mchecked && !this.state.mbusy) this.setState({ mtyped:e.target.value, merr:'' }); },
        onMEnter:(e) => { if (e.key === 'Enter') { if (this.state.mchecked && !(this.state.mres && this.state.mres.verdict === 'self')) this.nextMean(); else this.checkMean(); } },
        mNotChecked:!S.mchecked, mChecked:S.mchecked, mBusy:S.mbusy, mCheckText:S.mbusy ? 'Checking…' : 'Check my answer',
        mCheckCls:S.mtyped.trim() && !S.mbusy ? '' : 'dis', mCheckAria:S.mtyped.trim() && !S.mbusy ? 'false' : 'true', checkMean:this.checkMean,
        hasMErr:!!S.merr, mErr:S.merr, nextMean:this.nextMean, mNextText:S.mmix ? 'Back to Dictation' : 'Next clip',
        mCanPeek:!S.mchecked && S.mpeek < 2, mPeekLabel:S.mpeek === 0 ? 'Peek at the pinyin' : 'Peek at the characters', mPeek:() => this.setState({ mpeek:Math.min(2, this.state.mpeek + 1) }),
        mShowPy:S.mpeek >= 1 || S.mchecked, mShowZh:S.mpeek >= 2 || S.mchecked, mPy:clip.py, mZh:clip.zh, mModel:clip.en,
        mHasRes:!!S.mres, mVerdict:!S.mres ? '' : ({ pass:'Right', close:'Close', fix:'Not quite', self:'Check it yourself' })[S.mres.verdict], mVerdictCls:!S.mres ? '' : ({ pass:'ok', close:'close', fix:'miss', self:'' })[S.mres.verdict],
        mSelfPending:!!S.mres && S.mres.verdict === 'self', mSelfYes:() => this.mSelfRate(true), mSelfNo:() => this.mSelfRate(false),
        mHasReason:!!S.mres && !!S.mres.reason, mReason:S.mres ? S.mres.reason : '',
        mPeeked:!!S.mres && S.mres.peeked && S.mres.verdict !== 'self', mBy:S.mres && S.mres.by && S.mres.by !== 'self' ? 'Checked by ' + S.mres.by + '.' : '', mHasBy:!!S.mres && !!S.mres.by && S.mres.by !== 'self',
        mNoAi:!S.aiOn,
        stepText:S.dchecked ? 'Step 3 of 3 · Read it, then listen again' : (S.dplays === 0 ? 'Step 1 of 3 · Listen without help' : 'Step 2 of 3 · Type what you heard'),
        clipBadge:clipBest > 0 ? 'Best so far ' + Math.round(clipBest * 100) + '%' : 'New clip', clipBadgeCls:clipBest >= 0.99 ? 'done' : (clipBest > 0 ? 'again' : 'new'),
        clipTried:clipsTried + ' of ' + CLIPS.length + ' clips tried', skipClip:this.nextClip, canSkip:!S.dchecked,
        ...lvInfo2(S.dclip), playedText:S.dplays === 0 ? 'Not played yet.' : 'Played ' + S.dplays + (S.dplays === 1 ? ' time.' : ' times.'),
        rateHint:S.drate < 1 ? 'Slow clip, good for catching every sound.' : (S.drate === 1 ? 'Normal speed.' : S.drate >= 1.5 ? 'Native speed, and then some.' : 'Faster than a textbook.'),
        clipRg:S.lmode === 'dict' ? Object.assign(this.rungView('clip', clipRung(clip.zh), !S.dchecked, S.dreveal ? 0 : S.dmin || 0),
          S.dreveal && !S.dchecked && rungNext(clipRung(clip.zh)) ? { text:'You peeked, so this try does not count for a speed rung.', cls:'off' } : {}) : { show:false, steps:[] },
        dRungShow:!!(S.dchecked && S.drung), dRungText:S.drung ? 'New speed rung: ' + rungX(S.drung.r) + (S.drung.gain ? ' (+' + S.drung.gain + ' coins)' : '') + (S.drung.r >= 1.5 ? '. Welcome to the 1.5× club!' : '') : '',
        rateOpts, ...nzVals, playClip:this.playClip, clipPlayCls:pc('clip'),
        dtyped:S.dtyped, dInpCls:S.dchecked ? 'locked' : '',
        onDType:(e) => { if (!this.state.dchecked) this.setState({ dtyped:e.target.value }); },
        onDEnter:(e) => { if (e.key === 'Enter') { if (this.state.dchecked) this.nextClip(); else this.checkDict(); } },
        showWords:S.dreveal >= 1, wordsView, canPeek:S.dreveal < 2 && !S.dchecked,
        peekLabel:S.dreveal === 0 ? 'Peek at the pinyin' : 'Peek at the characters',
        peek:() => this.setState({ dreveal:Math.min(2, this.state.dreveal + 1) }),
        dNotChecked:!S.dchecked, dchecked:S.dchecked, dCheckCls:typedOk ? '' : 'dis', dCheckAria:typedOk ? 'false' : 'true',
        checkDict:this.checkDict, nextClip:this.nextClip,
        dSummary:hits + ' of ' + clip.words.length + ' words', clipEn:clip.en, notes:clip.notes.map(t => ({ t })),
        clipReport:report('Listening clip ' + clip.zh, clip.zh + ' / ' + clip.en + ' / ' + clip.notes.join(' | ')),
        clearPlay:() => { this.ttsUnlock(); this.sayAi(clip.zh, 'clear', 0.7); }, naturalPlay:() => { this.ttsUnlock(); this.sayAi(clip.zh, 'nat', 1.1); },
        clearCls:pc('clear') ? 'ink' : '', natCls:pc('nat') ? 'ink' : '',
        hasMissed:missed.length > 0, missedList:missed.map(w => w.py + ' ' + w.zh).join(', '),
        toneOpts, playTone:this.playTone, tonePlayCls:pc('tone'),
        toneOne:S.tmode === 'one', toneTwo:S.tmode === 'two', tOneCls:S.tmode === 'one' ? 'on' : '', tTwoCls:S.tmode === 'two' ? 'on' : '',
        setTone1:() => this.setState({ tmode:'one' }), setTone2:() => this.setState({ tmode:'two' }),
        toneSay:S.tmode === 'say', tSayCls:S.tmode === 'say' ? 'on' : '', setToneSay:() => { this.setState({ tmode:'say' }); if (!this.state.say) this.sayNext(); },
        playPair:this.playPair, pairPlayCls:pc('tone2'), pairOpts1:pairOpts(1), pairOpts2:pairOpts(2),
        pairIdle:S.t2idx === null, pairAnswered:pairDone, pairLine, hasPairStats:S.t2total > 0, pairStats:S.t2right + ' of ' + S.t2total + ' right', hasPairs:pairList.length > 0,
        toneIdle:S.tidx === null, toneAnswered:S.tpick !== null,
        ...sayView(S, this),
        toneLine:S.tpick === null ? '' : (S.tpick === S.tidx ? 'Right. ' : 'Not quite. ') + 'That was ' + TONES[S.tidx].py + ': ' + TONES[S.tidx].label.toLowerCase() + '.',
        hasToneStats:S.ttotal > 0, toneStats:S.tright + ' of ' + S.ttotal + ' right',
        weak, hasWeak:weak.length > 0, noWeak:weak.length === 0, phrases,
        overall, streak:streakShown, streakText:streakShown + (streakShown === 1 ? ' day' : ' days'), shieldOn:shNow.n > 0, shieldN:String(shNow.n), shieldTip:shNow.n === 1 ? 'You hold 1 streak shield: a missed day is covered. Every 7 days in a row earns one (2 at most).' : 'You hold ' + shNow.n + ' streak shields: up to ' + shNow.n + ' missed days are covered. Every 7 days in a row earns one (2 at most).', xpText:S.xp.toLocaleString('en-US'), dayXp:S.dayXp,
        memText:memNow.words.toLocaleString('en-US') + ' in memory', memTip:'Words in memory counts each word you have started by its recall chance right now, so it rises when you learn and review and falls if reviews slide. Average recall is over the words you started. The bars show your minutes on each of the last 7 days.',
        memShow:memNow.words > 0,   // N5: no 0 / 0% / 0 min on day one; the card appears with the first word in memory
        memInfo:!!S.memInfo, memInfoTog:() => this.setState({ memInfo:!S.memInfo }),
        memDCls:memNow.words > (S.mem0 == null ? memNow.words : S.mem0) ? 'up' : memNow.words < (S.mem0 == null ? memNow.words : S.mem0) ? 'down' : 'flat',
        ...(() => { const td = ymd(new Date()); const mins = weekDates.slice().reverse().map(d => d === td ? Math.max(S.dayMin, window.ShanluSync.dayMinutes(S, d)) : window.ShanluSync.dayMinutes(S, d)); const top = Math.max(S.mins || 20, ...mins);
          const days = weekDates.slice().reverse(); const L = 'SMTWTFS';
          return { weekBars:days.map((d, i) => ({ h:(mins[i] > 0 ? Math.max(5, Math.round(mins[i] / top * 38)) : 4) + 'px', l:L[new Date(d + 'T12:00:00').getDay()], cls:(d === td ? 'today ' : '') + (mins[i] > 0 ? 'on' : '') })),
            weekLabel:'Minutes on each of the last 7 days: ' + days.map((d, i) => mins[i]).join(', ') + '. Studied on ' + weekDays + ' of 7 days.' }; })(),
        memWords:memNow.words.toLocaleString('en-US'), memToday:(memNow.words - (S.mem0 == null ? memNow.words : S.mem0) > 0 ? '+' : memNow.words - (S.mem0 == null ? memNow.words : S.mem0) < 0 ? '−' : '±') + Math.abs(memNow.words - (S.mem0 == null ? memNow.words : S.mem0)) + ' today', memRecall:memNow.avg + '%',
        weekMin:weekMin, weekDays:weekDays,
        title:tt[0], subtitle:tt[1], subShow:!(['home', 'path', 'library', 'review', 'greview', 'testlobby', 'listen', 'speak', 'journey', 'words', 'gtrack', 'web', 'grammar', 'pinyin'].indexOf(S.screen) >= 0) || (prefGet('sv', {})[S.screen] || 0) < 3 || startShow,
        obIntroShow:obPh === 'intro' && !S.obBack, obBackShow:obPh === 'intro' && !!S.obBack, obFlyShow:obPh === 'fly' && S.screen === 'journey',
        coinHelpShow:!!S.coinHelp && !S.jyPlay, coinNeed:S.coinHelp ? S.coinHelp.need : '', coinNeedShow:!!(S.coinHelp && S.coinHelp.need),
        coinRows:COIN_WAYS().map(r => ({ zh:r[0], t:r[1], d:r[2], amt:r[3] })), coinHelpClose:this.coinHelpClose, coinHelpToday:this.coinHelpToday,
        coinPrices:'Prices: your first flight is free, then ' + JY.LADDER.join(', ') + ' coins, and ' + JY.FLAT + ' for every stop after that. Coins you spend still count as earned, so your total in Account never goes down.',
        obGuideShow:obPh === 'guide' && !S.jyPlay && !(S.screen === 'journey' && S.jyRv), obLevelShow:obPh === 'level', obMeShow:obPh === 'me',
        obIntroGo:this.obIntroGo, obFlySkip:this.obFlySkip, obBackOpen:this.obBackOpen, obBackClose:this.obBackClose, obBackGo:this.obBackGo, obBackFile:this.obBackFile, obFrOn:frOn,
        obLinkIn:S.frLinkIn, onObLink:(e) => this.setState({ frLinkIn:e.target.value }), obLinkText:S.frLinkBusy ? 'Signing in…' : 'Bring my progress here', obHasErr:!!S.frErr, obErrText:S.frErr,
        obCZh:obC.zh, obCTag:obC.tag, obCTitle:obC.title, obCBody:obC.body, obCChips:obC.chips, obCCount:((S.obCard || 0) + 1) + ' of ' + obCards.length, obCArt:'a' + (S.obCard || 0), obCShot:'aspect-ratio:' + obC.w + '/' + obC.h, obCImg:'background-image:url(' + obC.img + ')', obCAlt:obC.alt,
        obCDots:obCards.map((_, i) => ({ cls:'obm-dot' + (i === (S.obCard || 0) ? ' on' : '') })), obCPrev:(S.obCard || 0) > 0, obCBtn:(S.obCard || 0) === obCards.length - 1 ? 'Choose where to start' : 'Next', obCardNext:() => this.obCardGo(1), obCardPrev:() => this.obCardGo(-1), obGuideSkip:this.obGuideSkip,
        obLvlOpts:[['new', 'I am brand new to Chinese', 'Start with the sounds of Chinese (pinyin and tones, about 30 minutes), then your first words.', 'Recommended if Chinese is new to you'], ['some', 'I know a little', 'A one-minute sort of your first words (Know it or Not yet), so the Path starts where you need it. The pinyin course is always there if you want it.', '']].map(([k, t, d, tag]) => ({ k, t, d, tag, hasTag:!!tag, cls:'obm-opt' + (S.obLvl === k ? ' on' : ''), pressed:S.obLvl === k ? 'true' : 'false', fn:() => this.obPickLvl(k) })), obLevelGo:this.obLevelGo,
        obName:S.obName, onObName:(e) => this.setState({ obName:e.target.value }), obFrShow:frOn && !(FR && FR.identity()), obJoinChk:S.obJoin ? 'true' : 'false', obJoinCls:'obm-chk' + (S.obJoin ? ' on' : ''), obJoinToggle:this.obJoinToggle,
        obGoals:[10, 20, 30, 45].map(m => ({ label:m + ' min', cls:(S.obGoal || S.mins) === m ? 'on' : '', fn:() => this.setState({ obGoal:m }) })), obHasMeErr:!!S.obErr, obMeErr:S.obErr, obMeBusy:S.obBusy, obGoText:S.obBusy ? 'Joining…' : ((S.obJoin && frOn && !(FR && FR.identity())) ? 'Save and join the group' : 'Save and start'), obMeGo:() => this.obMeGo(false), obGuideGo:() => this.obMeGo(true), obMeBack:this.obMeBack,
        guideLevels:[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({ n, h:(46 + n * 22) + 'px', cls:'gd-rg' + (n <= LVL.MAX_LEVEL ? ' on' : '') })),
        obSoundsShow, obSoundsGo:this.obSoundsGo, obSoundsLater:this.obSoundsLater, pyTotal:(PYC.lessons || []).length,
        startShow, startWords, startGoing, startFresh:!startGoing, startBtnText:startGoing ? 'Continue my first stop' : startStop ? 'Start my first stop' : 'Learn my first 5 words', startDoneShow, startLead, startSoundsShow, guideAvail, isGuide:S.screen === 'guide',
        onbSkipStart:this.onbSkipStart, onbStartPath:this.onbStartPath, onbOpenGuide:this.onbOpenGuide, onbFlight:this.onbFlight,
        onbFlightShow:startDoneShow && !flown, guideSideCls:'linkbtn guide-link' + (S.screen === 'guide' ? ' on' : ''),
        isAch:S.screen === 'ach', achSummary:achSummary, achPct:achPct, achItems:achItems, achNext, hasAchNext:achNext.length > 0,
        achFilters:[['all', 'All'], ['earned', 'Earned'], ['locked', 'Not yet']].map(([k, l]) => ({ label:l, cls:(S.achf || 'all') === k ? 'on' : '', fn:() => this.setState({ achf:k }) })),
        navHome:navCls('home'), navPath:navCls('path'), goPath:() => this.go('path'), navAcct:active === 'acct' ? 'on' : '', goAcct:() => this.go('acct'), navReview:navCls('review'), navTest:navCls('testlobby'), navGrv:navCls('greview'), navGrammar:navCls('grammar'), navSpeak:navCls('speak'),
        goHome:() => this.go('home'), goReview:() => this.go('review'), goTest:() => this.go('testlobby'), goGrv:() => this.go('greview'), goGrammar:() => this.go('grammar'), goSpeak:() => this.go('speak'),
        hasDue:revBadgeN > 0, dueCount:revBadgeN,
        exTitle:LVN + ' mock exam',
        exIntro:LV === 6 ? 'Laid out like the HSK 3.0 level 6 test: 40 listening and 40 reading questions in three parts each, and two writing tasks. Listening and reading take about 85 minutes. No hints and no pinyin while you answer. Each exam is drawn from a bank of 210+ questions; passages come back before questions do, with the ones you have not had first.' : LV === 5 ? 'Built like the HSK 5 sample papers of the 2012 test: 45 listening questions in two parts and 45 reading questions in three parts, about 80 minutes. Every question has four choices. No hints and no pinyin while you answer. Writing is separate practice. Each exam is drawn from a bank of 190+ questions, so it is different every time.' : LV === 1 ? 'Built like the official HSK 1 sample papers: 20 listening and 20 reading questions in four parts each, about 35 minutes. No hints and no pinyin while you answer. Each exam is drawn from a bank of 120+ questions, so it is different every time.' : LV === 4 ? 'Built like the HSK 4 sample papers of the 2012 test: 45 listening questions in three parts and 40 reading questions in three parts, about 75 minutes. Every question has four choices. No hints and no pinyin while you answer (the real paper has pinyin). Writing is separate practice. Each exam is drawn from a bank of 150+ questions, so it is different every time.' : LV === 3 ? 'Built like the HSK 3 sample papers of the 2012 test: 40 listening questions in four parts and 30 reading questions in three parts, about 65 minutes. No hints and no pinyin while you answer (the real paper has pinyin). Writing is separate practice. Each exam is drawn from a bank of 130+ questions, so it is different every time.' : 'Built like the HSK 2 sample papers of the 2012 test: 35 listening and 25 reading questions in four parts each, about 47 minutes. No hints and no pinyin while you answer (the real paper has pinyin). Each exam is drawn from a bank of 140+ questions, so it is different every time.',
        exListenT:'Listening · ' + EXAM_N.listening + ' questions · ' + EXAM_MIN.listening + ' min',
        exListenD:LV === 6 ? 'Part 1 (8): a short passage; choose the sentence that matches it. Part 2 (20): five longer passages, four questions each. Part 3 (12): three interviews, four questions each. Each clip can be played twice for every question.' : LV === 5 ? 'Part 1 (20): a short conversation, a question, four answers. Part 2 (25): a longer conversation, a question, four answers. Each clip can be played twice.' : LV === 1 ? 'Part 1: does the picture match? Part 2: pick the picture for a sentence. Part 3: match five conversations to pictures. Part 4: a conversation, a question, three answers. Each clip can be played twice.' : LV === 4 ? 'Part 1 (10): does the sentence match the passage? Part 2 (15): a short conversation, a question, four answers. Part 3 (20): a longer conversation, a question, four answers. Each clip can be played twice.' : LV === 3 ? 'Part 1 (10): match conversations to pictures. Part 2 (10): does the sentence match the passage? Part 3 (10): a short conversation, a question, three answers. Part 4 (10): a longer conversation, a question, three answers. Each clip can be played twice.' : 'Part 1 (10): does the picture match the sentence? Part 2 (10): match conversations to pictures. Part 3 (10): a short conversation, a question, three answers. Part 4 (5): a longer conversation, a question, three answers. Each clip can be played twice.',
        exWriteT:wMarkable() ? 'Writing · ' + FW_N + ' tasks · ' + FREE.minutes + ' min · marked by the AI' : HAS_WRITING ? 'Writing · ' + EXAM_N.writing + ' questions · ' + EXAM_MIN.writing + ' min · practice' : '',
        exWriteD:wMarkable() ? (LV === 4 ? 'Part 1 (5): a picture and a word; write one sentence with the word. Part 2 (1): an essay on a topic, at least 80 characters. ' : LV === 6 ? 'Part 1: a letter, an email or a notice, at least 150 characters. Part 2: an essay on a topic, at least 300 characters. ' : 'Part 1: write a short story about four pictures, about 100 characters. Part 2: an essay on a topic, at least 150 characters. ') + 'You type your answers; the AI marks them and shows each correction. It counts toward the seal: ' + LVL.PASS_PCT + '% like the other sections.' : (LV >= 4 ? 'Part 1 (10): tap the words in the right order. Part 2 (5): type the missing character.' : 'Part 1 (5): tap the words in the right order. Part 2 (5): type the missing character.') + ' Practice only: it does not count toward the 200 points or the seal.',
        exReadT:'Reading · ' + EXAM_N.reading + ' questions · ' + EXAM_MIN.reading + ' min',
        exReadD:LV === 6 ? 'Part 1 (10): fill five blanks in each of two passages. Part 2 (10): put five sentences back into each of two passages (one of the six is left over). Part 3 (20): five long passages, four questions each.' : LV === 5 ? 'Part 1 (15): read three passages and fill five numbered blanks in each. Part 2 (10): read a short passage and choose the sentence that matches it. Part 3 (20): read a passage and answer a question with four choices.' : LV === 1 ? 'Part 1: does the picture match the words? Part 2: match five sentences to pictures. Part 3: match five questions to answers. Part 4: fill five blanks from a word list.' : LV === 4 ? 'Part 1 (10): fill blanks from word lists. Part 2 (10): put three pieces in the right order to make a sentence. Part 3 (20): read a passage and answer a question with four choices.' : LV === 3 ? 'Part 1 (10): choose the reply that fits each sentence. Part 2 (10): fill blanks from a word list. Part 3 (10): read a passage and answer a question.' : 'Part 1 (5): match sentences to pictures. Part 2 (5): fill blanks from a word list. Part 3 (5): do two sentences mean the same? Part 4 (10): match questions to answers.',
        exCreditsOn:Object.keys(EXAM_MEDIA).length > 0, exCredits:Object.keys(EXAM_MEDIA).map(k => ({ a:EXAM_MEDIA[k].a, c:EXAM_MEDIA[k].c })),
        exNote:LV === 6 ? 'This layout follows the description of the new level 6 test (82 questions, about 125 minutes), which was new in 2026; the real paper may differ in the details. All the questions here are new, written for this site and not taken from a real exam. Listening gets 35 minutes because you press play yourself. Without an AI set up, the writing section is 15 tap-and-type practice questions instead.' : LV === 5 ? 'There are no pictures in this exam. This layout follows the 2012 (HSK 2.0) HSK 5 sample papers (45 listening, 45 reading, 10 writing questions). The new 2025 exam may be laid out differently. Listening gets 35 minutes because you press play yourself. The real writing section is written by hand and includes writing a short passage; here you tap and type 15 practice questions, and the site cannot judge a hand-written character or a free text.' : LV === 4 ? 'The real test has no pictures in its sample papers, and none here. This layout follows the 2012 (HSK 2.0) HSK 4 sample papers (45 listening, 40 reading, 15 writing questions). The new 2025 exam may be laid out differently. Listening gets 35 minutes because you press play yourself. The real writing section is written by hand; here you tap and type, and the site cannot judge a hand-written character or a free sentence.' : LV === 1 ? 'The real test has pictures; here ' + exPicNote() + '. The official 2025 test is said to have 20 listening questions (about 12 minutes of audio) and 20 reading questions (20 minutes); the part-by-part layout above is from the official sample papers, and the 2025 version may differ in the details. Listening gets 15 minutes here because you press play yourself.' : LV === 3 ? 'The real test has pictures; here ' + exPicNote() + '. This layout follows the 2012 (HSK 2.0) sample papers. The new 2025 exam may be laid out differently. Listening gets 35 minutes because you press play yourself. The real writing section is written by hand; here you tap and type, and the site cannot judge a hand-written character.' : 'The real test has pictures; here ' + exPicNote() + '. This layout follows the 2012 (HSK 2.0) sample papers. The new 2025 exam may be laid out differently. Listening gets 25 minutes because you press play yourself.',
        exScore:wMarkable() ? 'Listening and reading are each worth 100 points, shared evenly by their questions. Writing is worth 100 too: ' + (LV === 4 ? 'five sentences of 10 points each and an essay of 50' : LV === 6 ? 'a practical text of 40 points and an essay of 60' : 'a story of 40 points and an essay of 60') + '. The AI finds the mistakes and judges content and range; the site turns that into points the same way every time (a big mistake costs more than a small one, and a text shorter than asked is scaled down). A full exam is out of 300. The official ' + LVN + ' pass mark is 180 of 300 (the 2025 version may have changed it). This site\'s seal is stricter: ' + LVL.PASS_PCT + '% in listening, reading and writing (your best result in each section counts), and it opens ' + (LV < LVL.MAX_LEVEL ? 'HSK ' + (LV + 1) : 'the next level') + '.' : (LV === 6 ? 'Each section is worth 100 points, shared evenly by its questions (2.5 points a question), so the total is out of 200. Writing practice is not scored in points.' : LV === 5 ? 'Each section is worth 100 points, shared evenly by its questions (about 2.2 points a question in listening and in reading), so the total is out of 200. Writing practice is not scored in points.' : LV === 1 ? 'Each question is worth 5 points, so each section is out of 100 and the total out of 200.' : LV === 4 ? 'Each section is worth 100 points, shared evenly by its questions (listening about 2.2 points a question, reading 2.5), so the total is out of 200. Writing practice is not scored in points.' : LV === 3 ? 'Each section is worth 100 points, shared evenly by its questions (listening 2.5 points a question, reading about 3.3), so the total is out of 200. Writing practice is not scored in points.' : 'Each section is worth 100 points, shared evenly by its questions (listening about 2.9 points a question, reading 4), so the total is out of 200.') + ' The official ' + LVN + ' pass mark is ' + (LV >= 3 ? '180 of 300, which is 60% and so 120 of the 200 here' : '120 of 200') + ' (the 2025 version may have changed it). This site\'s ' + LVN + ' seal is stricter: ' + LVL.PASS_PCT + '% in ' + passSecs(LV) + ' (your best result in each section counts), and it opens ' + (LV < LVL.MAX_LEVEL ? 'HSK ' + (LV + 1) : 'the next level') + '.',
        chatVocab:KNOWN_LISTS + ' vocabulary only', lvName:LVN, nextLvName:'HSK ' + (TOPL + 1), lvIs1:TOPL === 1, lvIs2:TOPL !== 1, hasExamCard:!!EXAMBANK, noExamCard:!EXAMBANK,
        examCardTitle:ALL ? 'Level exams' : EXAMBANK ? LVN + ' level exam' : LVN + ' progress', examCardNote:ALL ? 'Each level has its own exam. Switch to that level in the header to take it; passing it opens the next level. The rings show your progress across all the levels shown here.' : EXAMBANK ? (LVL.levelPassed(LV) ? LVN + ' exam passed.' + (LV < LVL.MAX_LEVEL ? ' HSK ' + (LV + 1) + ' is open.' : '') : (LV < LVL.MAX_LEVEL ? 'Pass the full exam (' + LVL.PASS_PCT + '% in ' + passSecs(LV) + ') to open HSK ' + (LV + 1) + '. The rings show how ready you are.' : 'Reach ' + LVL.PASS_PCT + '% in ' + passSecs(LV) + ' to pass.')) : 'The ' + LVN + ' level exam, listening lab and practice scripts are not built yet. These rings show the parts that are.',
        examBtnText:'See the ' + LVN + ' level exam',
        examNaTitle:ALL ? 'Level exams are taken one level at a time' : LVN + ' mock exam: not built yet',
        examNaText:ALL ? 'Each mock exam belongs to one level. Switch to that level in the header, take its exam there, and passing it opens the next level. Everything else on this page mixes all the levels you have unlocked.' : 'The mock exam is modelled on the official HSK 1 sample papers and exists for HSK 1 only so far. For ' + LVN + ', the Tests screen gives mixed questions from the words you have started, and Grammar has practice for every lesson.',
        footShow:S.screen === 'acct' || S.screen === 'voice',   // the AI note and the Settings / Export / Import / Reset links appear only on Account and Settings
        lvLabel:ALL ? 'All levels' : 'HSK ' + LV, lvMenuOpen:!!S.lvMenu, lvMenuToggle:() => this.setState({ lvMenu:!S.lvMenu }),
        lvItems:Array.from({ length:LVL.MAX_LEVEL }, (_, i) => i + 1).concat([0]).map(n => {
          if (n === 0) { const openAll = LVL.unlockedLevels().length >= 2; return { label:'All levels', sub:openAll ? 'Every level you have opened, together' : 'Opens when two levels are unlocked', cls:(ALL ? 'on' : '') + (openAll ? '' : ' locked'), isOn:ALL, fn:() => { this.setState({ lvMenu:false }); if (openAll) this.switchLevel(0); else this.setState({ lvMsg:99 }); } }; }
          const open = LVL.unlocked(n);
          let sub = 'Locked: pass the HSK ' + (n - 1) + ' exam';
          if (open) {
            let got = 0; const tot = levelWords(n).length;
            try { const ws = n === LV && !ALL ? S.ws : ((readStore(n) || {}).ws || {}); Object.keys(ws).forEach(z => { if (ws[z] && ws[z].see && ws[z].see.s > 0) got++; }); } catch (e) {}
            sub = got + ' of ' + tot + ' words in memory';
          }
          return { label:'HSK ' + n, sub, cls:(!ALL && LV === n ? 'on' : '') + (open ? '' : ' locked'), isOn:!ALL && LV === n, fn:() => { this.setState({ lvMenu:false }); if (open) this.switchLevel(n); else this.setState({ lvMsg:n }); } };
        }),
        lvMsgShow:S.lvMsg > 0 && (S.lvMsg === 99 ? LVL.unlockedLevels().length < 2 : !LVL.unlocked(S.lvMsg)) ? true : false, lvMsgText:S.lvMsg === 99 ? 'All levels shows every level you have unlocked together, so it needs at least two. Pass the HSK 1 level exam (at least ' + LVL.PASS_PCT + '% in listening and in reading; each section can be taken separately) to unlock HSK 2. Already know HSK 1? Check your level (about 3 minutes) to start higher, or take the exam to earn its seal. You can also set all levels open in Settings.' : 'HSK ' + S.lvMsg + ' is locked. It opens when you pass the HSK ' + (S.lvMsg - 1) + ' level exam: at least ' + LVL.PASS_PCT + '% in listening and ' + LVL.PASS_PCT + '% in reading (each section can be taken separately and retaken). Already know HSK ' + (S.lvMsg - 1) + '? Check your level (about 3 minutes) to start higher, or take the exam to earn its seal. You can also set all levels open in Settings.',
        lvMsgGo:() => { const tgt = S.lvMsg === 99 ? 1 : S.lvMsg - 1; this.setState({ lvMsg:0 }); if (LV === tgt) this.go('exam'); else { try { localStorage.setItem('shanlu-level', String(tgt)); } catch (e) {} prefSet('level', tgt); window.location.reload(); } },
        lvMsgClose:() => this.setState({ lvMsg:0 }), lvMsgGoText:LV === (S.lvMsg === 99 ? 1 : S.lvMsg - 1) ? 'Go to the HSK ' + LV + ' exam' : 'Open HSK ' + (S.lvMsg === 99 ? 1 : S.lvMsg - 1),
        lvNote:'You are studying ' + LVN + '. Each level keeps its own progress on this device and its own copy when you sync. ' + (LVL.softLock() ? 'The lock is set to open: every level can be studied, and passing an exam only earns that level\'s seal.' : 'A level opens when you pass the exam of the level before it: at least ' + LVL.PASS_PCT + '% in listening and ' + LVL.PASS_PCT + '% in reading. You can sit each section on its own and retake it; your best result for each section counts. If you already know a level, check your level below to start higher (the check opens levels but earns no seal), or take the level exam. A lock on a button means it is not open yet.'),
        ...(() => {   // Start Path listening and speaking over (2 Dec): one tap, then a confirm
          const nP = Object.keys(PERSON.prefs).filter(k => /^psg\./.test(k) && psgRes(k.slice(4))).length;
          const nS = SCEN_LIST.filter(o => sDone(S.sres, o.x.id)).length;
          const at = lsReset();
          return { lsrAsk:!!S.lsrAsk, lsrBtn:!S.lsrAsk, lsrGo:() => this.setState({ lsrAsk:true }), lsrNo:() => this.setState({ lsrAsk:false }),
            lsrYes:() => { prefSet('lsreset', Date.now()); this.setState({ lsrAsk:false, sdone:false, sturn:0, srate:{}, sline:{}, spk:null, sq:null, psg:null }); },
            lsrText:'Clears your results for the listening conversations (' + nP + ' done) and speaking scenes (' + nS + ' done on this level) on every level\'s Path, on all your devices, so you can do them again. Coins and achievements stay.' + (at ? ' Last started over ' + new Date(at).toLocaleDateString() + '.' : '') };
        })(),
        ...(() => { const sec = S.stOpen || ''; const o = {}; [['Rev', 'reviews'], ['Lvl', 'level'], ['Snd', 'sounds'], ['Erh', 'erhua'], ['Voi', 'voice'], ['Ai', 'ai'], ['Syn', 'sync'], ['Rem', 'remind'], ['Dat', 'data']].forEach(([c, id]) => { o['st' + c + 'Open'] = sec === id; o['st' + c + 'Cls'] = sec === id ? 'open' : ''; o['st' + c + 'Tog'] = () => this.setSec(sec === id ? '' : id); }); return o; })(),   // Settings: one row open at a time
        stLvlSum:LVN + ' · ' + (LVL.softLock() ? 'all levels open' : 'the next level opens with its exam'),
        stSndSum:prefGet('sound', true) !== false ? 'On' : 'Off',
        ...(() => {   // F1 phone reminders (Settings > Reminders)
          void S.remindTick; const c = this.remindCfg(); const env = this.remindEnv();
          const hl = (h) => (h === 0 ? '12 am' : h < 12 ? h + ' am' : h === 12 ? '12 pm' : (h - 12) + ' pm');
          const iosHome = env.ios && !env.standalone;
          return {
            stRemSum:c.on ? 'On, at ' + hl(c.hour) : 'Off', remOn:c.on, remOff:!c.on,
            remIosHome:iosHome, remNoSupport:!iosHome && !env.can, remNeedGroup:!iosHome && env.can && !env.member, remReady:!iosHome && env.can && env.member,
            remHourLabel:hl(c.hour),
            remSwitch:c.on ? this.remindOff : this.remindOn, remSwitchText:c.on ? 'Switch reminders off' : 'Remind me', remBusy:!!S.remindBusy,
            remHourDown:() => this.remindHour((c.hour + 23) % 24), remHourUp:() => this.remindHour((c.hour + 1) % 24), remTest:this.remindTest, remMsg:S.remindMsg, remMsgShow:!!S.remindMsg, remMsgCls:S.remindErr ? 'banner bad' : 'muted',
            remGoFriends:() => this.go('friends')
          };
        })(),
        stErhSum:ERHUA_ON ? 'On: 这儿, 一点儿 (Beijing style)' : 'Off: plain forms such as 这里, 一点',
        stSynSum:S.syncOn ? 'On: your progress follows you through a GitHub gist' : 'Off: your progress is in this browser only',
        stDatSum:(S.storagePersisted === true ? 'Protected on this device. ' : '') + 'Download or import a backup',
        lockOpts:[[false, 'Locked until the exam is passed'], [true, 'All levels open']].map(o => ({ label:o[1], cls:LVL.softLock() === o[0] ? 'on' : '', fn:() => this.setLock(o[0]) })),
        isHome:S.screen === 'home', isVoice:S.screen === 'voice', isReview:S.screen === 'review', isLobby:S.screen === 'testlobby', isMistakes:S.screen === 'mistakes', isGrammar:S.screen === 'grammar', isGrv:S.screen === 'greview', isGtrack:S.screen === 'gtrack', isSpeak:S.screen === 'speak', isQuiz:S.screen === 'quiz',

        // home
        ringDash, todayLine:titles.home[1], tasks, minOpts, dayMin:S.dayMin, mins:S.mins, skills, wordTarget:bankKeys.length, wmTotal:startedCount, wm,
        wMastered:(wm.mastered / bankKeys.length * 100).toFixed(1) + '%', wFamiliar:(wm.familiar / bankKeys.length * 100).toFixed(1) + '%', wLearning:(wm.learning / bankKeys.length * 100).toFixed(1) + '%',
        todayShort:S.dayMin + ' of ' + S.mins + ' min' + (S.mins > S.dayMin ? ' · ' + (S.mins - S.dayMin) + ' to go' : ' · done'),
        webCapOpen:S.webCapOpen, toggleCapOpen:() => this.setState({ webCapOpen:!S.webCapOpen }),
        ascSub:'Every word you learn moves you along the path, all the way to HSK 9.',
        trailD:{ src:trD.src, alt:trailAlt, labels:asLabels(trD).concat([youLabel(trD)]) }, trailP:{ src:trP.src, h:trP.h, alt:trailAlt, labels:asLabels(trP).concat(trP.hideYou ? [] : [youLabel(trP)]) },
        dcShow:tasks.length > 0 && (S.dcPaid || S.dcN > 0), dcCls:S.dcPaid ? 'got' : '', dcText:S.dcPaid ? '✓ Treasure chest opened · +' + (S.dcAmt || 0) + ' coins' : 'Finish today\'s plan to open a treasure chest · ' + tasks.filter(t => !t.done).length + ' left',

        todayBig:S.dayMin + ' of ' + S.mins + ' min', todaySub:minsLeft > 0 ? minsLeft + ' more minute' + (minsLeft === 1 ? '' : 's') + ' closes today\'s ring.' : 'Today\'s ring is closed: ' + S.mins + ' minutes done.', todayBarShow:S.dayMin > 0,   // an empty bar right above the divider read as two stray lines
        todayPct:Math.min(100, Math.round(S.dayMin / Math.max(1, S.mins) * 100)) + '%',
        mistClearText:mistClear + ' of ' + TOPICS.length + ' fully started', mistTiles, mistHasNear:!!nearBest, mistOpen:S.wmist, toggleMist:() => this.setState({ wmist:!this.state.wmist }), mistToggleText:S.wmist ? 'Hide the topic map' : 'Show all ' + TOPICS.length + ' topics',
        mistNearText:nearBest ? 'Finish ' + nearBest.name + ' (' + (nearBest.tot - nearBest.got) + ' to go)' : '', mistNearGo:() => nearBest && openTopic(nearBest.i),
        mistNote:'A topic is fully started when you have started every word in it.',
        sys2Cls:S.sys === '2.0' ? 'on' : '', sys3Cls:S.sys === '3.0' ? 'on' : '',
        setSys2:() => this.setState({ sys:'2.0' }), setSys3:() => this.setState({ sys:'3.0' }),

        // review
        msShow:(S.msQueue || []).length > 0 && !this.msBusy(), msIcon:(S.msQueue || [])[0] ? S.msQueue[0].icon : '', msTitle:(S.msQueue || [])[0] ? S.msQueue[0].title : '', msDesc:(S.msQueue || [])[0] ? S.msQueue[0].desc : '', msMore:(S.msQueue || []).length > 1 ? '+' + (S.msQueue.length - 1) + ' more' : '', msClose:() => { const q = (this.state.msQueue || []).slice(1); this.setState({ msQueue:q }); if (q.length) this.msArm(); else clearTimeout(this.msTimer); },
        dgPct:Math.min(100, Math.round(S.dayMin / Math.max(1, S.mins) * 100)) + '%', dgText:S.dayMin >= S.mins ? S.mins + '-minute goal reached (' + S.dayMin + ' min today)' : 'Daily goal: ' + S.dayMin + ' of ' + S.mins + ' min', dgDone:S.dayMin >= S.mins,
        autoplayLabel:prefGet('autoplay', true) !== false ? 'Words play by themselves. Turn off' : 'Words wait for a tap. Turn on', autoplayToggle:() => { prefSet('autoplay', prefGet('autoplay', true) === false); this.setState({ soundTick:(this.state.soundTick || 0) + 1 }); },
        soundOn:prefGet('sound', true) !== false, soundLabel:prefGet('sound', true) !== false ? 'Sounds are on. Turn off' : 'Sounds are off. Turn on', soundToggle:() => { const on = prefGet('sound', true) !== false; prefSet('sound', !on); this.setState({ soundTick:(this.state.soundTick || 0) + 1 }); if (!on) SFX.play('ok', true); }, soundTest:() => SFX.play('ok', true), soundTestDone:() => SFX.play('done', true),
        rcHead:rcHead, rcSub:rcSub, rcAcc:rcAcc, rcAccN:rcAccN, rcStreak:streakShown, hasHard:(S.rcounts.hard || 0) > 0, rcConfetti:rcAccN >= 60,
        revCls:S.qchecked && rAuto ? 'ckd' : '', inReview:!S.rcomplete && S.rq.length > 0, endSession:this.endSession, rcomplete:S.rcomplete, rdone:S.rdone, rtotal:S.rtotal, rxp:S.rxp, rcounts:S.rcounts,
        rPct:(S.rtotal ? Math.round(S.rdone / S.rtotal * 100) : 0) + '%',
        lants:(() => { const lit = S.rtotal ? Math.floor(S.rdone / S.rtotal * 10) : 0; return Array.from({ length:10 }, (_, i) => ({ cls:i < lit ? 'lit' : (i === lit ? 'now' : '') })); })(),
        rmissList:(S.rmiss || []).map(zh => ({ zh })), hasRmiss:(S.rmiss || []).length > 0,
        toneNote:tonesOptional() ? 'Tones are optional for you in typed pinyin.' : 'Tones count in typed pinyin: nǐ or ni3.', toneNoteCls:tonesOptional() ? 'opt' : '', qToneShow:S.qmode === 'greview' && isTyped,   // only where you type pinyin
        rrunShow:(S.rrun || 0) >= 3, rrunText:(S.rrun || 0) + ' right in a row',
        emptyNew:!S.rcomplete && S.rq.length === 0 && startedCount === 0 && lrnAll === 0,
        hasCalib:!!calText, calText,
        caughtUp:!S.rcomplete && S.rq.length === 0 && (startedCount > 0 || lrnAll > 0) && dueLeft === 0 && lrnCount === 0, nextDueText, practiceAnyway:this.practiceAnyway,
        card, flip:this.flip, rflip:rflipV, flipCls:rflipV ? 'flip' : '', flipLabel:rflipV ? 'Flip the card back' : 'Show the answer',
        kbHint:S.rcomplete ? '' : rkind === 'flip' ? (S.rflip ? 'Keys: 1 Again · 2 Hard · 3 Good · 4 Easy · Space = Good · H hear word · S hear sentence' : 'Keys: Space show answer · 1 Again · 2 Hard · 3 Good · 4 Easy · P pinyin') : rkind === 'intro' ? 'Keys: Space or Enter = got it' : S.qchecked ? 'Keys: Space or Enter = continue' : rkind === 'type' ? 'Keys: type your answer, Enter to check' : rkind === 'audio' ? 'Keys: 1-4 to answer · P play again' : 'Keys: 1-4 to answer',
        rIsFlip:rkind === 'flip' || rkind === 'intro', rIsAuto:rAuto, rIsIntro:rkind === 'intro', rIsPlain:rkind === 'flip', rIntroDone:this.rIntroDone,
        cardAnim:S.rstep % 2 === 0 ? 'ea' : 'eb', showAnswerBtn:!S.rflip && rkind === 'flip', rates, rateGrid:rates, qfeed:rkind === 'ssay' && S.spk && S.spk.st === 'done' ? 'I heard: ' + (S.spk.heard || '(nothing)') + (S.spk.aiErr ? ' · ' + S.spk.aiErr : S.spk.ai && S.spk.ai.why ? ' · AI: ' + S.spk.ai.why : '') : S.qfeed, hasQfeed:rkind === 'ssay' ? !!(S.spk && S.spk.st === 'done') : !!S.qfeed, ssaySkip:this.ssaySkip, ssayAgain:this.spkSay, ssayAgainText:S.spk && S.spk.st === 'rec' ? 'Listening… tap when done' : S.spk && S.spk.st === 'busy' ? 'Checking…' : 'Try again', ssayHear:() => this.sayAi((this.quizQs[0] || {}).audio || '', 'q'),
        rpyShow:S.rpy && !rflipV && rkind === 'flip', toggleRpy:this.toggleRpy, pyBtnText:S.rpy ? 'Hide pinyin' : 'Show pinyin', quickNo:rates[0], quickYes:rates[2],
        playWord:() => this.sayAi(rw.zh, 'word'), playWordCls:pc('word') ? 'ink' : '',
        playEx:() => this.sayAi(rex.zh, 'ex'), playExCls:pc('ex') ? 'ink' : '',

        // lobby
        startTest:() => this.startQuiz('test'), testReady, testBlocked:!testReady,
        testInfo:(Math.min(10, Math.max(5, BANK_KEYS.filter(zh => DIMS.some(k => S.ws[zh][k].s > 0)).length))) + ' questions · about 4 minutes',
        recent:S.testHistory.map((r, i, a) => ({ date:r.date, score:r.score, h:Math.round(r.score * 1.4) + 'px', cls:i === a.length - 1 ? 'last' : '' })),
        hasRecent:S.testHistory.length > 0, noRecent:S.testHistory.length === 0,

        // grammar
        grvLvChips, hasGrvChips:grvLvChips.length > 0, grvSub:grvOpenN + ' of ' + grvRowsAll.length + ' points open · ' + grvStart + ' started · ' + grvDue + ' due · ' + grvMastered + ' mastered',
        grvStartLabel:grvOpenN === 0 ? 'Pass a grammar lesson to unlock' : grvDue > 0 ? 'Review ' + grvDue + ' due' : 'Nothing due: practise anyway', grvStart:() => (grvOpenN === 0 ? this.go('grammar') : this.startGrammarReview()), grvGoReview:() => this.go('greview'), 
        grvNote:grvOpenN === 0 ? 'Grammar points join this review once you pass their lesson (80% or more in the lesson practice), just as words join Review words once you have learned them.' : aiReadyNow() ? 'It also asks you to write your own sentence. The AI checks it, and that is how a point becomes mastered.' : 'It also asks you to write your own sentence, and you check it against a model answer. That is how a point becomes mastered. (With an AI set up in Settings, the AI checks it instead.)',
        grvRows, gtGarden:GSTAGES.map(k => ({ key:k, label:GSTAGE_LABEL[k], n:gStageN[k], cls:S.gtf === k ? 'on' : '', fn:() => this.setState({ gtf:S.gtf === k ? 'all' : k, grvAll:false }) })),
        gtCount:gOpenRows.length + ' of ' + grvRowsAll.length + ' points open', gtNone:gShown.length === 0,
        gtThirstCls:grvDue > 0 ? '' : 'ok', gtThirstTitle:grvOpenN === 0 ? 'No points yet' : grvDue > 0 ? grvDue + (grvDue === 1 ? ' point is thirsty' : ' points are thirsty') : 'The garden is watered', gtThirstSub:grvOpenN === 0 ? 'A point joins this garden once you pass its lesson.' : grvDue > 0 ? 'A short review waters them before they fade.' : 'Nothing is due right now.',
        gtReviewText:grvOpenN === 0 ? 'Go to grammar lessons' : grvDue > 0 ? 'Review ' + grvDue + ' due' : 'Practise anyway', gtReview:() => (grvOpenN === 0 ? this.go('grammar') : this.startGrammarReview(true)), gtOpenTracker:() => this.go('gtrack'),
        grvLocked:grvOpenN === 0, grvCaught:grvOpenN > 0 && grvDue === 0, grvMoreDue:grvOpenN > 0 && grvDue > 0,
        grvMoreText:'Review ' + grvDue + ' point' + (grvDue === 1 ? '' : 's'), grvDueText:grvDue + (grvDue === 1 ? ' point is' : ' points are') + ' still due.', grvNextText:(() => { const ds = gOpenRows.filter(r => r.info.started).map(r => { const e = S.gpt[r.id] || {}; return Math.min(e.r && e.r.s > 0 ? dueIn(e.r, 0) : 1e9, e.w && e.w.s > 0 && grvCanWrite ? dueIn(e.w, 0) : 1e9); }).filter(d => d < 1e8); if (!ds.length) return ''; const d = Math.min(...ds); return d <= 1 ? 'Next point to review: tomorrow.' : 'Next point to review: in ' + Math.ceil(d) + ' days.'; })(),
        grvMoreShow:gShown.length > 20, grvMoreLabel:S.grvAll ? 'Show fewer' : 'Show all ' + gShown.length, grvMore:() => this.setState({ grvAll:!S.grvAll }),
        lessonGroups, gramNoMatch, gq:S.gq, onGramSearch:(e) => this.setState({ gq:e.target.value }), lesson, gramPickOpen:S.gramPick ? 'true' : 'false', gramListCls:S.gramPick ? 'open' : '', toggleGramPick:() => this.setState({ gramPick:!S.gramPick }),
        startGrammar:() => this.startQuiz('grammar'),

        // speak
        spPick:S.sview === 'pick', spChat:S.sview !== 'pick', spBack:this.spBack,
        spCards:SCEN_LIST.map(({ x, i }) => { const im = scnArt(x); return { glyph:x.glyph, title:x.title, sub:x.sub + (BAD_OF[x.id] !== undefined ? ' · and a bad day' : ''), turns:x.you.length + ' lines to say', img:im ? 'background-color:' + im.c + ';background-image:url("' + im.u + '")' : '', state:sDone(S.sres, x.id) ? 'Done' : '', cls:sDone(S.sres, x.id) ? 'done' : '', fn:() => this.pickScenario(i), aria:x.title + (S.sres[x.id] ? ', done' : '') }; }),
        spDoneText:SCEN_LIST.filter(o => sDone(S.sres, o.x.id)).length + ' of ' + SCEN_LIST.length + ' places visited',
        stageStyle:scnArt(sc) ? '--sc:' + scnArt(sc).c + ';--scene:url("' + scnArt(sc).u + '")' : '', stageCls:scnArt(sc) ? 'staged' : '',
        // Good day / Bad day (E3), and a turn where you choose what to say
        spDayShow:!!sc.bad || BAD_OF[sc.id] !== undefined, spGoodCls:sc.bad ? '' : 'on', spBadCls:sc.bad ? 'on' : '', spGood:() => this.pickDay(false), spBad:() => this.pickDay(true),
        spChoice:canTalk && !!target.alt, spPlain:!(canTalk && target.alt), spOptA:target, spOptB:target.alt || target, spSayA:() => this.sayIt(false), spSayB:() => this.sayIt(true),
        aiStageStyle:aiSceneOf(S) ? '--sc:' + aiSceneOf(S).c + ';--scene:url("' + aiSceneOf(S).u + '")' : '', aiStageCls:(aiSceneOf(S) ? 'staged' : '') + (S.aiMis && S.aiMis.fin ? ' fin-mode' : '') + (S.aiVoiceOnly && !S.aiTyping ? ' vo' : ''),
        aiSitLabel:S.aiMis && S.aiMis.fin && finAll()[S.aiMis.fin] ? 'Finale: ' + finAll()[S.aiMis.fin].can : S.aiScn >= 0 && SCEN[S.aiScn] ? SCEN[S.aiScn].title : 'Free chat', aiPickOpen:!!S.aiPick, aiPickToggle:() => this.setState({ aiPick:!this.state.aiPick }), aiPickClose:() => this.setState({ aiPick:false }), aiSitImg:scnImg(aiSceneOf(S)),
        spShowPy:S.spy, spShowEn:S.sen, spQCls2:S.sq && !S.sq.done && !S.sdone ? 'sp-qmode' : S.sdone ? 'sp-summode' : (S.spk && S.spk.st === 'done' ? 'sp-resmode ' : '') + (S.sturn > 0 || Object.keys(S.srate || {}).length ? 'sp-going' : ''),   // phone layouts (10 Dec, Alvin was stuck with Next below the screen): sp-going hides the day switch, sp-resmode lets the chat shrink to make room for the result, sp-summode shows the summary on its own
        spNeedRate, spRateG:() => this.spRate('g'), spRateP:() => this.spRate('p'), spRateL:() => this.spRate('l'), spSlow:this.spSlow, spHearNow:() => { const k = S.sturn; const l = scnLine(sc.ai[k], k > 0 && scnPick(S, sc, k - 1)); if (l) this.say(l.zh, 'ai' + k); },
        ...this.spQVals(S, sc), ...this.spkVals(S), ...this.roleVals(S), ...this.sprVals(S), ...this.cdVals(S),
        msgs, typing:false, canTalk, sdone:S.sdone, target, goals, wchips, scenarios, chatGlyph:sc.glyph, chatTitle:sc.title, chatSub:sc.sub, turnsText:turns + ' turns',
        shint:S.shint, noHint:!S.shint, toggleHint:() => this.setState({ shint:!this.state.shint }),
        zhCls:S.szh ? 'on' : '', pyCls:S.spy ? 'on' : '', enCls:S.sen ? 'on' : '', listenOnly:!S.szh && !S.spy && !S.sen,
        gsCls:this.gsOn() ? 'on' : '', gsTogChat:this.gsToggle,
        toggleZh:() => this.setState({ szh:!this.state.szh }), listenOnlyNow:() => this.setState({ szh:false, spy:false, sen:false }),
        togglePy:() => this.setState({ spy:!this.state.spy }), toggleEn:() => this.setState({ sen:!this.state.sen }),
        sayIt:() => this.sayIt(false), resetSpeak:this.resetSpeak,

        // quiz
        inQuestions:!S.qdone, qdone:S.qdone, q, segs, qLanShow:S.qmode === 'greview', qSegShow:S.qmode !== 'greview', qLants, qAnswered, qTotal:qs.length, opts, optsCls:S.qchecked ? 'locked' : '', pickedTiles, noPicked:S.qpicked.length === 0, bankTiles, spotTokens,
        qAnim:S.qi % 2 === 0 ? 'qa' : 'qb', qtyped:S.qtyped, inpCls:S.qchecked ? (S.qcorrect ? 'locked right' : 'locked wrong') : '',
        onType:(e) => { if (!this.state.qchecked && !this.state.qself) this.setState({ qtyped:e.target.value }); },
        onEnter:(e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !e.repeat && !this.state.qself) this.primary(); },
        playQ:() => this.sayAi(q0.audio || '', 'q'), listenCls:pc('q'),
        // a wrong answer keeps what you put in view next to the right one (on phones the card above can be scrolled out of sight)
        fbMine:S.qchecked && !S.qcorrect ? this.quizYours(q0, q0.type === 'order' && /[\u3400-\u9fff]/.test((q0.tiles || []).join('')) ? '' : ' ') : '', hasFbMine:!!(S.qchecked && !S.qcorrect && this.quizYours(q0, '')),
        showCheck:!S.qchecked && !S.qself, checkLabel:S.qbusy ? 'Checking…' : q0.type === 'ssay' ? (((S.spk || {}).st === 'rec') ? 'Listening… tap when done' : ((S.spk || {}).st === 'busy') ? 'Checking…' : 'Say it') : q0.type === 'gsay' ? 'Show it' : (q0.type === 'write' && !aiReadyNow() && !String(S.qtyped || '').trim()) ? 'Show the answer' : 'Check',
        // Write it (GR3): Say it, check yourself (no AI, or the AI could not be reached), the situation's plain meaning after the answer
        wrIs:q0.type === 'write', wrMicShow:q0.type === 'write' && !S.qchecked && !S.qself && this.hasMicNow(), wrMic:this.wrMic, wrRec:!!S.wrListen, wrRedo:this.wrRedo, wrMicCls:S.wrListen ? 'on' : '', wrMicLabel:S.wrListen ? 'Listening… tap to stop' : (S.asrBusy && q0.type === 'write') ? 'Working it out…' : 'Say it',
        wrSelfNote:q0.type === 'write' && !S.qchecked && !S.qself && !aiReadyNow(), wrSelfOffer:q0.type === 'write' && !!S.qerr && !S.qchecked && !S.qself && aiReadyNow() && !!String(S.qtyped || '').trim(), wrSelfGo:this.writeSelfStart,
        qself:!!S.qself && q0.type === 'write', wrModel:q0.model || '', wrModelPy:q0.model ? aiPinyin(segHsk(q0.model)) : '', wrModelEn:q0.en || '', wrMine:String(S.qtyped || '').trim(), wrHasMine:!!String(S.qtyped || '').trim(),
        wrHear:() => this.sayAi(q0.model || '', 'wself'), wrHearCls:pc('wself'), wrYes:() => this.writeSelf(true), wrNo:() => this.writeSelf(false), wrNeed:q0.need ? 'It should use ' + q0.need.split('|').map(alt => alt.split('+').join(' and ')).join(' or ') + '.' : '', hasQerr:!!S.qerr, qerr:S.qerr || '', checkCls:(canCheck && !S.qbusy) ? '' : 'dis', checkAria:canCheck ? 'false' : 'true', check:this.check,
        rvSayRec:q0.type === 'ssay' && !S.qchecked && !!S.spk && S.spk.st === 'rec',   // Say the sentence in Review is recording: Start over beside the Check button (22 Dec)
        qchecked:S.qchecked, qcorrect:S.qcorrect, qwrong:!S.qcorrect, fbCls:q0.type === 'ssay' && S.spk && S.spk.st === 'done' ? (S.spk.v === 'right' ? 'good' : 'bad') : S.qcorrect ? 'good' : 'bad', checkMicCls:q0.type === 'ssay' ? 'spk-mic' + ((S.spk || {}).st === 'rec' ? ' rec' : '') : '',
        ancNo:() => this.ancSelf(false), goLabel:q0.type === 'gsay' && S.qchecked ? 'Got it' : 'Continue',
        fbTitle:q0.type === 'ssay' ? ((S.spk || {}).v === 'right' ? (S.spk.ai && S.spk.ai.v === 'pass' ? 'Right, said a different way' : 'Right!') : (S.spk || {}).v === 'close' ? 'Close' : 'Not quite') : q0.type === 'gsay' ? 'Did you say it like this?' : S.qcorrect ? (S.qcombo >= 3 ? S.qcombo + ' in a row!' : ['Correct', 'Nice', 'Right on', 'Spot on', 'Exactly', 'Yes'][(S.qi + S.rstep) % 6]) : (S.qfeed && /Right sounds|real word|check the tone|is a word too|only part of the word/.test(S.qfeed) ? 'So close' : 'Not quite'),
        next:this.next, nextLabel:S.qi + 1 >= total ? 'See results' : 'Continue',
        qcombo:S.qcombo, comboCls:S.qcombo >= 2 ? 'on' : '', exitQuiz:this.exitQuiz,
        resTitle, resSub, resScore:S.qscore + '/' + total, qbest:S.qbest, resGain,
        again:() => (S.qmode === 'greview' ? this.startGrammarReview(true) : this.startQuiz(S.qmode)),

        // footer
        exportData:this.exportData, importData:this.importData, resetAll:this.resetAll, goVoice:this.goVoice, goAbout:this.goAbout, goSetAi:() => this.goSet('ai'), goSetSync:() => this.goSet('sync'), goSetVoice:() => this.goSet('voice'),
        ...this.voiceVals(),
        ...this.examVals(),
        ...this.aiVals(),
        ...this.pcVals(S), ...this.qsVals(S),
        obTestCls:'obm-opt' + (S.obLvl === 'test' ? ' on' : ''), obTestPressed:S.obLvl === 'test' ? 'true' : 'false', obTestPick:() => this.obPickLvl('test'),
        lvMsgCheck:() => { const m = S.lvMsg; this.setState({ lvMsg:0 }); this.pcOpen('menu', m === 99 || !m ? 1 : m - 1); },
        pcNoteShow:!!S.pcNote, pcNoteText:S.pcNote, pcNoteClose:() => this.setState({ pcNote:'' }),
        syncOn:S.syncOn, syncOff:!S.syncOn, syncBusy:S.syncBusy, syncMsg:S.syncMsg, hasSyncMsg:!!S.syncMsg, syncMsgCls:S.syncBad ? 'bad' : 'good',
        syncInput:S.syncInput, onSyncInput:(e) => this.setState({ syncInput:e.target.value }), syncConnect:this.syncConnect, syncNow:() => this.syncNow(true), syncTest:this.syncTest, syncTestLabel:S.syncTesting ? 'Testing…' : 'Test connection', syncDisconnect:this.syncDisconnect,
        syncAtText:S.syncAt ? 'Last synced ' + new Date(S.syncAt).toLocaleString('en-US', { month:'short', day:'numeric', hour:'numeric', minute:'2-digit' }) + '.' : 'Not synced yet.',
        syncTokenUrl:'https://github.com/settings/tokens/new?scopes=gist&description=Shanlu%20progress',
        erhuaOn:ERHUA_ON, erhuaOff:!ERHUA_ON, erhuaAvailable:!!ERHUA, toggleErhua:this.toggleErhua,
        erhuaNow:ERHUA_ON ? 'Now: 儿 endings are on (exam style).' : 'Now: plain forms, no 儿 endings.',
        erhuaBtn:ERHUA_ON ? 'Switch to plain forms' : 'Switch to 儿 endings',
        repoUrl:'https://github.com/' + REPO
      };
    }
  }

  const root = document.getElementById('app');
  const tpl = document.getElementById('app-template');
  const app = DCMount(root, tpl, Component);
  onPersonChange = () => { try { app.personChanged(); } catch (e) {} };
  // Pictures and photo addresses no first screen needs (about 1 MB: path scenes, speaking scenes, exam drawings, Journey photos) load
  // right after the first draw instead of before it (tools/build-site.js LATER). The Journey's photos come first when the Journey is open
  // (a newcomer lands there). When they have arrived, the screens are drawn again with them. app.lateReady() is a promise for tests.
  { const LATE = { 'data/journey-media.js':'journey', 'data/path-scenes.js':'path', 'data/speak-scenes.js':'', 'data/exam-art.js':'' };
    const bind = () => { PSCENE = window.SHANLU_PATH_SCENES || {}; PTILE = window.SHANLU_PATH_TILES || {}; SSCN = window.SHANLU_SPEAK_SCENES || {}; JMEDIA = window.JOURNEY_MEDIA || {}; EXAM_ART = window.SHANLU_EXAM_ART || {}; };
    const D = window.ShanluData;
    const files = Object.keys(LATE).sort((a, b) => (LATE[b] === app.state.screen ? 1 : 0) - (LATE[a] === app.state.screen ? 1 : 0));
    const p = new Promise((res) => {
      if (!D || !D.load) { res(); return; }
      const go = () => D.load(files, () => { bind(); try { app.setState({ vtick:(app.state.vtick || 0) + 1 }); } catch (e) {} res(); });
      if (window.requestAnimationFrame) requestAnimationFrame(() => setTimeout(go, 0)); else setTimeout(go, 0);
    });
    app.lateReady = () => p; }
  app.testApi = { dlogAdd, pwJudge, scoreSentence, scoreLong, fwErrors, hanCount, wMarkable, recapReset:() => { wrCache = { k:'', v:null }; }, scen:() => SCEN, prefSet, prefGet, ttsSplit, asrTrim, makeStretch, pcm16, collectFriendStats, shieldGet, ancQueue, withAnc, ANC_DAY, staleNew, comparePinyin, toneInfo, checkTyped, qSayIt, hasRival, cueOf, rivalWords:() => Object.keys(BANK).filter(hasRival), bankSize:() => Object.keys(BANK).length, bump, buildQueue, itemOf, retK, retention, segHsk, aiPinyin, plChoices, confusers, choiceOptions, exRemember, exDrawn:() => EX_DRAWN.slice(), ffTier, jyFinds, jyRead, SV_SETS, winfo:winfo0, gmNudge, dueIn, gptReg };   // for the browser tests
  window.shanlu = app;
  // an exam photo that does not load (offline, blocked, removed) is dropped and its emoji shows instead
  document.addEventListener('error', (ev) => {
    const t = ev.target;
    const u = t && t.tagName === 'IMG' && t.getAttribute && t.getAttribute('data-exu');
    if (u && !exBad[u]) { exBad[u] = 1; app.setState({ exBadN:Object.keys(exBad).length }); }
    // a large Journey photo that does not load: show the smaller copy instead
    const jy = t && t.tagName === 'IMG' && t.getAttribute && t.getAttribute('data-jyu');
    if (jy && !jyBad[jy] && t.getAttribute('src') !== jy) { jyBad[jy] = 1; app.setState({ jyBadN:Object.keys(jyBad).length }); }
  }, true);
  try { if (app.jyEnsure()) app.setState({ jyTick:1 }); } catch (e) {}   // the Journey points at a first region from the first visit, so the free first flight is waiting
  window.addEventListener('error', (ev) => { if (ev && ev.error) showErr(ev.error, 'run'); });
  window.addEventListener('unhandledrejection', (ev) => { if (ev && ev.reason && ev.reason.message && !/fetch|network|Failed to|aborted|AbortError|NotAllowed/i.test(ev.reason.message)) showErr(ev.reason, 'run'); });
  // app mode (a phone): the chat scrolls inside its own box, so keep the newest line in view
  if (window.MutationObserver && window.matchMedia) {
    const amQuery = window.matchMedia('(max-width:700px)'); let amQueued = false;
    new MutationObserver(() => {
      if (amQueued || !amQuery.matches) return;
      amQueued = true;
      requestAnimationFrame(() => { amQueued = false; document.querySelectorAll('.app.am .msgs').forEach(el => { if (el._amN !== el.children.length) { el._amN = el.children.length; el.scrollTop = el.scrollHeight; } }); });
    }).observe(document.body, { childList:true, subtree:true });
  }

  // keyboard: Space flips a review card, 1-4 rate it; in the exam, arrows move and A-F or 1-6 choose
  // the quick sort: → Know it, ← Not yet; on the meaning check 1-3 answer and Enter goes on. A swipe on the word does the same as the arrows.
  document.addEventListener('keydown', (e) => {
    const q = app.state.qs; if (!q || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (q.step === 'card' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); e.stopImmediatePropagation(); app.qsMark(e.key === 'ArrowRight'); }
    else if (q.step === 'check' && q.chk && q.chk.pick < 0 && /^[1-3]$/.test(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); app.qsPick(Number(e.key) - 1); }
    else if (q.step === 'check' && q.chk && q.chk.pick >= 0 && e.key === 'Enter' && !(e.target && e.target.tagName === 'BUTTON' && !e.target.classList.contains('pc-ans'))) { e.preventDefault(); e.stopImmediatePropagation(); app.qsChkGo(); }
  }, true);
  { let sx = null, sy = 0, el = null;
    document.addEventListener('pointerdown', (e) => { el = e.target && e.target.closest ? e.target.closest('.qs-card') : null; if (!el || e.target.closest('button')) { el = null; return; } sx = e.clientX; sy = e.clientY; }, { passive:true });
    document.addEventListener('pointermove', (e) => { if (el && sx != null) { const dx = e.clientX - sx; if (Math.abs(dx) > Math.abs(e.clientY - sy)) el.style.transform = 'translateX(' + dx + 'px) rotate(' + (dx / 20) + 'deg)'; } }, { passive:true });
    const up = (e) => { if (!el || sx == null) return; const dx = (e.clientX || sx) - sx; el.style.transform = ''; const was = el; el = null; sx = null; if (e.type === 'pointerup' && Math.abs(dx) > 70 && was.isConnected) app.qsMark(dx > 0); };
    document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up); }
  document.addEventListener('keydown', (e) => {
    const t = e.target; if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const S = app.state;
    if (S.screen === 'review') {
      if (e.repeat && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); return; }   // holding a key must not race through cards
      if ((e.key === ' ' || e.key === 'Enter') && t && (t.tagName === 'BUTTON' || t.tagName === 'A')) return;   // a focused button handles its own Space and Enter
      if (app.kbReview(e)) e.preventDefault();
    } else if (S.screen === 'passage' && S.psg) {   // listening passage: P plays, 1-4 answer, Enter goes on
      const g = S.psg;
      if (e.repeat) return;
      if ((e.key === ' ' || e.key === 'Enter') && t && (t.tagName === 'BUTTON' || t.tagName === 'A')) return;
      if (e.key === 'p' || e.key === 'P') { e.preventDefault(); app.psgPlay(); }
      else if (e.key === 's' || e.key === 'S') { e.preventDefault(); app.psgSpeedStep(); }
      else if (g.stage === 'intro' && e.key === 'Enter' && g.played) { e.preventDefault(); app.psgAsk(); }
      else if (g.stage === 'next' && /^[1-4]$/.test(e.key)) { e.preventDefault(); app.psgNxPick(Number(e.key) - 1); }
      else if (g.stage === 'next' && g.nx && g.nx.pick !== null && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); app.psgNxRest(); }
      else if (g.stage === 'qs' && !g.checked && /^[1-4]$/.test(e.key)) { e.preventDefault(); app.psgPick(Number(e.key) - 1); }
      else if (g.stage === 'qs' && g.checked && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); app.psgNext(); }
      else if (g.stage === 'qs' && g.checked && (e.key === 'h' || e.key === 'H')) { e.preventDefault(); app.psgHearLine(); }
    } else if (S.screen === 'games' && S.gm && S.gm.view === 'play') {   // Games: 1-4 pick, Enter goes on, H (or P) hears it
      const g = S.gm;
      if (e.repeat) return;
      if ((e.key === ' ' || e.key === 'Enter') && t && (t.tagName === 'BUTTON' || t.tagName === 'A')) return;
      if (g.pick < 0 && /^[1-4]$/.test(e.key)) { e.preventDefault(); app.gmPick(Number(e.key) - 1); }
      else if (e.key === 'p' || e.key === 'P') { e.preventDefault(); app.gmHear(); }
      else if (g.pick >= 0 && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); app.taNext(); }
      else if (e.key === 'h' || e.key === 'H') { e.preventDefault(); app.taHear(); }
    } else if (S.screen === 'exam' && S.exm && S.exm.stage === 'run') {
      const m = S.exm;
      if (e.key === 'ArrowRight') { e.preventDefault(); app.exGo(m.i + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); app.exGo(m.i - 1); }
      else {
        const q = m.qs[m.i]; const k = /^[a-fA-F]$/.test(e.key) ? 'abcdef'.indexOf(e.key.toLowerCase()) : (/^[1-6]$/.test(e.key) ? Number(e.key) - 1 : -1);
        if (k >= 0 && k < q.opts.length) app.exPick(q.opts[k].v);
      }
    }
  });
  // Journey view bar: one row that scrolls sideways. Edge fades and arrows (has-l / has-r) tell you more views are off-screen; the chosen view is brought into sight.
  const jyTabsSync = () => {
    try {
      document.querySelectorAll('.jy-tabw, .hs-wrap').forEach((w) => {
        const sc = w.firstElementChild; if (!sc) return;
        const max = sc.scrollWidth - sc.clientWidth;
        w.classList.toggle('has-l', sc.scrollLeft > 2); w.classList.toggle('has-r', max > 2 && sc.scrollLeft < max - 2);
        const on = sc.querySelector('.on'), key = on ? on.textContent : '';
        if (sc.dataset.seen !== key && sc.clientWidth > 0) { sc.dataset.seen = key; if (on && (on.offsetLeft < sc.scrollLeft || on.offsetLeft + on.offsetWidth > sc.scrollLeft + sc.clientWidth)) { sc.scrollLeft = on.offsetLeft - (sc.clientWidth - on.offsetWidth) / 2; w.classList.toggle('has-l', sc.scrollLeft > 2); w.classList.toggle('has-r', sc.scrollLeft < max - 2); } }
      });
    } catch (err) {}
  };
  let jyTabsQ = 0; const jyTabsSoon = () => { if (!jyTabsQ) jyTabsQ = requestAnimationFrame(() => { jyTabsQ = 0; jyTabsSync(); }); };
  document.addEventListener('scroll', (e) => { if (e.target && e.target.classList && (e.target.classList.contains('jy-tabs') || e.target.classList.contains('hs-scroll'))) jyTabsSoon(); }, true);
  window.addEventListener('resize', jyTabsSoon);
  try { new MutationObserver(jyTabsSoon).observe(document.documentElement, { childList:true, subtree:true, attributes:true, attributeFilter:['class'] }); } catch (err) {}
  document.addEventListener('click', (e) => { try { const a = e.target.closest && e.target.closest('[data-jy-scroll]'); if (a) { const sc = a.parentNode.firstElementChild; if (sc) sc.scrollBy({ left:Number(a.getAttribute('data-jy-scroll')) * Math.max(120, sc.clientWidth * 0.6), behavior:'smooth' }); } } catch (err) {} });
  document.addEventListener('click', (e) => { try { const h = e.target.closest && e.target.closest('.fz-hit'); if (h && window.shanlu && window.shanlu.state.jyFoodOv) { e.stopPropagation(); window.shanlu.setState({ jyFoodPop:h.getAttribute('data-id') }); } } catch (err) {} }, true);
  document.addEventListener('click', (e) => { try { if (window.shanlu && window.shanlu.state.lvMenu && !(e.target.closest && e.target.closest('.lvmenu'))) window.shanlu.setState({ lvMenu:false }); } catch (err) {} });
  document.addEventListener('keydown', (e) => { try { if (e.key === 'Escape' && window.shanlu && window.shanlu.state.jyTrip && window.shanlu.state.jyRv) window.shanlu.jyTripClose(); if (e.key === 'Escape' && window.shanlu && window.shanlu.state.lvMenu) window.shanlu.setState({ lvMenu:false }); if (e.key === 'Escape' && window.shanlu && window.shanlu.state.jyFoodOv) { if (window.shanlu.state.jyFoodPop) window.shanlu.setState({ jyFoodPop:null }); else window.shanlu.setState({ jyFoodOv:false }); } if (e.key === 'Escape' && window.shanlu && window.shanlu.state.pstop) window.shanlu.pathClose(); } catch (err) {} });
  // after a mouse click on a Review button, drop the focus so Space and Enter go to the card, not back to that button
  document.addEventListener('click', (e) => { try { const b = e.target && e.target.closest && e.target.closest('.rev button'); if (b && e.detail > 0) b.blur(); } catch (err) {} });
  window.addEventListener('pagehide', () => { app.persistNow(); app.friendsPush({ minGap:2 * 60 * 1000, keepalive:true }); });
  app.settingsSeed();
  app.settingsApply();
  app.friendsBoot();
  try { const o = localStorage.getItem('shanlu-open') || ''; if (o.indexOf('fin:') === 0) { localStorage.removeItem('shanlu-open'); app.finOpen(o.slice(4)); } } catch (e) {}   // a finale of a higher level switched here to play it
  try { if (localStorage.getItem('shanlu-open') === 'exam') { localStorage.removeItem('shanlu-open'); if (EXAMBANK) app.go('exam'); } } catch (e) {}   // a path summit of another level switched here to take its exam
  if (location.hash === '#review') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} app.go('review'); }   // opened from a reminder
  app.onbBoot();
  // a failed save raises the banner; the next successful save clears it
  onSaveState = (bad) => { try { app.setState({ saveFail:bad, saveInfo:bad ? saveInfo : '' }); } catch (e) {} };
  if (saveFailed) onSaveState(true);
  app.ensurePersist(false);
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; try { app.setState({ tipTick:(app.state.tipTick || 0) + 1 }); } catch (e2) {} });
  window.addEventListener('appinstalled', () => { installEvt = null; });
  // the offline copy (sw.js): a new version waits until the person taps Reload, so a page never mixes old and new files
  if ('serviceWorker' in navigator && !window.SHANLU_NO_SW && /^https:|^http:\/\/(localhost|127\.0\.0\.1)/.test(location.protocol + '//' + location.hostname)) {
    const start = () => navigator.serviceWorker.register('sw.js').then((reg) => {
      app.swReg = reg;
      const ready = () => { if (navigator.serviceWorker.controller) app.setState({ swReady:true }); };
      if (reg.waiting) ready();
      reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') ready(); }); });
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { try { reg.update().catch(() => {}); } catch (e) {} } });
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (app.updating) { try { location.reload(); } catch (e) {} } });
    if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
  }
  if (SYNCCFG.token) setTimeout(() => app.syncNow(false), 1200);
  // coming back to the app (switching from another app or device): pick up what the other devices did, at most once a minute
  let lastBack = 0;
  document.addEventListener('visibilitychange', () => { try { if (document.visibilityState === 'visible' && Date.now() - lastBack > 60000 && FR && FR.identity && FR.identity()) { lastBack = Date.now(); app.friendsProgressSync().catch(() => {}); } } catch (e) {} });
  // the day's due list is fixed at midnight: when the page is open across it, or comes back to the front the next morning, start the new day
  { const midnight = () => { const n = new Date(); setTimeout(() => { try { app.setState({ day:app.state.day }); } catch (e) {} midnight(); }, new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1).getTime() - n.getTime() + 1500); }; midnight(); }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { try { if (app.state.day !== ymd(new Date())) app.setState({ day:app.state.day }); } catch (e) {} } });
  window.addEventListener('popstate', (e) => { try { app.navPop(e); } catch (err) {} });   // the iPhone edge swipe / Back: the previous screen (22 Dec)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { try { app.micBackground(); } catch (e) {} app.persistNow(); app.friendsPush({ minGap:2 * 60 * 1000, keepalive:true }); } else { app._schedule(); if (SYNCCFG.token) app.syncNow(false); } });
  const fileInput = document.getElementById('import-file');
  if (fileInput) {
    fileInput.addEventListener('change', () => {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => { app.importText(String(reader.result)); fileInput.value = ''; };
      reader.readAsText(f);
    });
  }
  try { if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = () => { app.setState({ vtick:app.state.vtick + 1 }); }; } catch (e) {}
});
