/* Checks a line you said against the line you meant to say (S1 Play a Part, S2 Take a role).
 *   ShanluSpeak.judge(heard, target)        -> { v:'right'|'close'|'miss', recall, precision, segs:[{t, miss}], heard }
 *   ShanluSpeak.best(heard, [target, alt])  -> the same, plus i: which target it matched best (a turn with a choice)
 * heard is what a speech recogniser wrote down (Qwen ASR or the browser's), target the line in characters.
 * Only Chinese characters are compared, in order (longest common subsequence). Numbers written as digits are read as Chinese first
 * (28 -> 二十八, 2025年 -> 二〇二五 read digit by digit). A few characters that sound exactly the same and that a recogniser
 * picks at random are treated as one (他/她/它, 的/得/地, 在/再, 做/作, 吗/嘛). A recogniser writes the sentence it thinks it heard,
 * so this checks words and word order, not tones: a wrong tone that still sounds like the right word can pass. */
(function (root) {
  const SAME = ['他她它', '的得地', '在再', '做作', '吗嘛'];
  const CANON = {};
  SAME.forEach(g => Array.from(g).forEach(c => { CANON[c] = g[0]; }));
  const DIG = '零一二三四五六七八九';
  const isHan = (c) => /[㐀-鿿〇]/.test(c);

  // a whole number as it is read: 105 -> 一百零五, 2000 -> 两千, 12 -> 十二. Up to 99,999,999.
  function readInt(s) {
    const n = parseInt(s, 10);
    if (!(n >= 0) || s.length > 8) return Array.from(s).map(d => DIG[+d]).join('');
    if (n === 0) return '零';
    const four = (x, top) => {   // 0..9999; top: no higher group in front (so 10..19 read 十, not 一十)
      const u = ['千', '百', '十', ''];
      const ds = String(x).padStart(4, '0').split('').map(Number);
      let out = '', zero = false, started = false;
      ds.forEach((d, i) => {
        if (d === 0) { if (started) zero = true; return; }
        if (zero) { out += '零'; zero = false; }
        if (!started && top && i === 2 && d === 1) out += '十';
        else out += (d === 2 && (i === 0 || i === 1) ? '两' : DIG[d]) + u[i];
        started = true;
      });
      return out;
    };
    if (n < 10000) return four(n, true);
    const hi = Math.floor(n / 10000), lo = n % 10000;
    return four(hi, true) + '万' + (lo ? (lo < 1000 ? '零' : '') + four(lo, false) : '');
  }
  function numbers(text) {
    return String(text || '')
      .replace(/(\d{4})(?=年)/g, (m) => Array.from(m).map(d => (d === '0' ? '〇' : DIG[+d])).join(''))   // years: digit by digit
      .replace(/(\d+)\.(\d+)/g, (m, a, b) => readInt(a) + '点' + Array.from(b).map(d => DIG[+d]).join(''))
      .replace(/\d+/g, (m) => (m.length > 1 && m[0] === '0') || m.length >= 7 ? Array.from(m).map(d => DIG[+d]).join('') : readInt(m));   // phone-like numbers: digit by digit
  }
  const canon = (c) => (c === '〇' ? '零' : CANON[c] || c);
  // the characters to compare: Chinese only, numbers read, 儿 dropped from what was heard when the line itself has none
  function chars(text, dropEr) {
    return Array.from(numbers(text)).filter(isHan).filter(c => !(dropEr && c === '儿')).map(canon);
  }

  function lcs(a, b) {   // which positions of b are matched by a, in order
    const n = a.length, m = b.length;
    const L = [];
    for (let i = 0; i <= n; i++) L.push(new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const hit = new Array(m).fill(false);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { hit[j] = true; i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) i++;
      else j++;
    }
    return { n:L[0][0], hit };
  }

  function judge(heard, target) {
    const t = String(target || '');
    const tc = chars(t, false);
    const hc = chars(heard, t.indexOf('儿') < 0);
    const r = lcs(hc, tc);
    const recall = tc.length ? r.n / tc.length : 0;
    const precision = hc.length ? r.n / hc.length : 0;
    const v = !hc.length ? 'miss' : recall >= 0.9 && precision >= 0.7 ? 'right' : recall >= 0.6 ? 'close' : 'miss';
    // the line as written, with the characters that were not heard marked (punctuation is never marked)
    const segs = []; let k = 0;
    Array.from(t).forEach(c => {
      const miss = isHan(c) ? !r.hit[k++] : false;
      const last = segs[segs.length - 1];
      if (last && last.miss === miss) last.t += c; else segs.push({ t:c, miss });
    });
    return { v, recall, precision, segs, heard:String(heard || '').trim() };
  }
  const RANK = { right:2, close:1, miss:0 };
  function best(heard, targets) {
    let out = null;
    (targets || []).forEach((t, i) => {
      if (!t) return;
      const r = Object.assign(judge(heard, t), { i });
      if (!out || RANK[r.v] > RANK[out.v] || (RANK[r.v] === RANK[out.v] && r.recall + r.precision > out.recall + out.precision)) out = r;
    });
    return out || Object.assign(judge(heard, ''), { i:0 });
  }

  // S3: does a sentence use a grammar point? alts = the point's patterns from data/grammar-spots.js (pats): each a list of pieces (regular
  // expressions), found in order in one sentence, each at most GAP characters after the last and never across 。！？；. This is looser than
  // tools/grammar_spots.py (no word cutter here), so the AI chat asks the AI first and uses this only to confirm.
  const GAP = 14, BREAK = /[。！？!?；;]/;
  const RX = {};
  const rx = (src) => { if (!(src in RX)) { try { RX[src] = new RegExp(src, 'g'); } catch (e) { RX[src] = null; } } return RX[src]; };
  function gram(alts, text) {
    const s = String(text || '');
    return (alts || []).some(pieces => {
      const r0 = rx(pieces[0]); if (!r0) return false;
      r0.lastIndex = 0; let m;
      while ((m = r0.exec(s))) {
        if (m[0] === '') { r0.lastIndex++; continue; }
        let at = m.index + m[0].length, ok = true;
        for (let k = 1; k < pieces.length && ok; k++) {
          const r = rx(pieces[k]); if (!r) { ok = false; break; }
          r.lastIndex = at; const n = r.exec(s);
          if (!n || n.index - at > GAP || BREAK.test(s.slice(at, n.index))) ok = false; else at = n.index + n[0].length;
        }
        if (ok) return true;
      }
      return false;
    });
  }

  // P2 (fluency sprint): cut a long recording into pieces of at most maxSec seconds for the recogniser (the shared AI takes about 35 s of
  // audio a request). Each cut goes at the quietest 100 ms between minSec and maxSec into the piece, so it falls in a pause, not in a word.
  // Returns [[start, end], ...] sample positions covering the whole recording.
  function cuts(pcm, rate, maxSec, minSec) {
    const n = pcm.length, max = Math.round(maxSec * rate), min = Math.round((minSec || maxSec * 0.7) * rate), win = Math.round(rate * 0.1);
    const out = []; let at = 0;
    while (n - at > max) {
      let best = at + max, bestE = Infinity;
      for (let k = at + min; k + win <= at + max; k += Math.round(win / 2)) {
        let e = 0; for (let i = k; i < k + win; i += 4) e += pcm[i] * pcm[i];
        if (e < bestE) { bestE = e; best = k + Math.round(win / 2); }
      }
      out.push([at, best]); at = best;
    }
    out.push([at, n]);
    return out;
  }
  // P2: Chinese characters, and different words (the browser's word cutter where there is one, else different characters)
  function counts(text) {
    const t = numbers(text); const han = Array.from(t).filter(isHan);
    let words = 0;
    try {
      const Seg = typeof Intl !== 'undefined' && Intl.Segmenter;
      if (Seg) { const seen = {}; Array.from(new Seg('zh', { granularity:'word' }).segment(t)).forEach(x => { if (x.isWordLike && /[\u3400-\u9fff]/.test(x.segment)) seen[x.segment] = 1; }); words = Object.keys(seen).length; }
    } catch (e) { words = 0; }
    if (!words) words = Object.keys(han.reduce((o, c) => { o[c] = 1; return o; }, {})).length;
    return { chars:han.length, words };
  }

  const api = { judge, best, numbers, readInt, gram, cuts, counts };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShanluSpeak = api;
})(typeof window !== 'undefined' ? window : this);
