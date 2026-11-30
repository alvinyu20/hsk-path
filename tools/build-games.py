#!/usr/bin/env python3
"""Builds data/games.js (window.SHANLU_GAMES) from the Minigames content and checks it (Tell them apart, Measure words, Fast speech).

Tell them apart (content/tellapart.json for HSK 1, content/lN/tellapart.json for HSK N): sets of 2 or 3 grammar words or patterns that
are easy to mix up. Each card is a sentence with the gap in square brackets, e.g. "我去[过]北京。"; the gap word must be one of the set's options.
  set:  id, title, opts (2 or 3), needs (lesson ids that must be passed first, from this level or below), means (one line per option:
        what it means, shown when it is picked by mistake), items
  item: zh (with exactly one [gap]), en, why, also (optional: other options that are just as right here)
  pending: true on a set keeps it off the site until its AI review is applied (it is still checked; SHANLU_PENDING=1 builds it in)
Checked: ids unique across levels, lesson ids exist, one gap per sentence and it is an option, `also` are options, and every word
of the sentence is on the lists of its level or below (the same rule as tools/check-grammar-vocab.py).

Run: python3 tools/build-games.py [--check]   (--check: build in memory and compare with data/games.js; exit 1 if it differs)"""
import glob, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pinyin_engine import Engine
import levelcfg

ROOT = levelcfg.ROOT
C = levelcfg.C
CJK = re.compile(r'[一-鿿]')
GAP = re.compile(r'\[([^\]]+)\]')
OUT = os.environ.get('GAMES_OUT') or os.path.join(ROOT, 'data', 'games.js')   # GAMES_OUT: tests build a copy with the pending sets elsewhere
errors = []


def err(m):
    errors.append(m)


def level_dir(n):
    return C if n == 1 else os.path.join(C, 'l%d' % n)


def known(n):
    out = []
    for k in range(1, n + 1):
        out += levelcfg.read_list(k)
    return out


def extra_words():
    p = os.path.join(C, 'allowed-extra.tsv'); s = set()
    if os.path.exists(p):
        for line in open(p, encoding='utf-8'):
            w = line.split('\t')[0].strip()
            if w and not w.startswith('#'):
                s.add(w)
    return s


def lesson_ids(n):
    ids = {}   # id -> [level, short title (the part before the colon)]
    for k in range(1, n + 1):
        for f in glob.glob(os.path.join(level_dir(k), 'grammar-*.json')):
            for L in json.load(open(f, encoding='utf-8')):
                ids[L['id']] = [k, L['title'].split(':')[0].strip()]
    return ids


MW_READ = {'扇': ('shān', 'shàn')}   # as a measure word 扇 is shàn (一扇门 yí shàn mén); the HSK 5 word 扇 is the verb shān (pinyin-overrides.tsv)


def mw_py(py, a):
    """Fix the reading of a measure word that the engine reads as another word, and 一 before it (yì → yí before a falling tone)."""
    if a not in MW_READ or not py:
        return py
    old, new = MW_READ[a]
    toks = py.split(' ')
    for i, t in enumerate(toks):
        if t.lower().strip(',.?!') == old:
            toks[i] = t.replace(old, new).replace(old.capitalize(), new.capitalize())
            if i and toks[i - 1].lower() == 'yì' and any(ch in new for ch in 'àèìòùǜ'):   # 一 rises before a falling tone
                toks[i - 1] = toks[i - 1].replace('yì', 'yí').replace('Yì', 'Yí')
    return ' '.join(toks)


def measure_words(extra):
    """Measure words (content/measure-words.json): mws = the measure words (zh, lv, near = look-alikes used as wrong options first, means);
    cards = a phrase with the measure word as the [gap], its level and English, and `also` (other measure words that are just as right)."""
    p = os.path.join(C, 'measure-words.json')
    if not os.path.exists(p):
        return {'mws': [], 'cards': []}
    d = json.load(open(p, encoding='utf-8'))
    by = {m['zh']: m for m in d['mws']}
    os.environ['LEVEL'] = '5'
    eng5 = Engine(known(5))
    mws = []
    for m in d['mws']:
        w = 'measure word %s' % m['zh']
        lv = m['lv']; allowed = set(known(lv)); chars = set(''.join(allowed))
        if m['zh'] not in allowed and m['zh'] not in chars:
            err(w + ': not on the lists (or in a listed word) at HSK %d' % lv)
        for x in m['near']:
            if x not in by or x == m['zh']:
                err(w + ': near %s is not another measure word' % x)
        mws.append({'zh': m['zh'], 'lv': lv, 'py': MW_READ[m['zh']][1] if m['zh'] in MW_READ else eng5.word_py(m['zh']).split(' / ')[0], 'near': m['near'], 'means': m['means']})
    cards = []
    seen = set()
    for i, c in enumerate(d['cards'], 1):
        w = 'measure card %d %s' % (i, c['zh'])
        n = c['lv']; gaps = GAP.findall(c['zh'])
        if len(gaps) != 1 or gaps[0] not in by:
            err(w + ': needs one [gap] that is a measure word'); continue
        a = gaps[0]
        if by[a]['lv'] > n:
            err(w + ': %s is HSK %d, above the card' % (a, by[a]['lv']))
        if c['zh'] in seen:
            err(w + ': twice')
        seen.add(c['zh'])
        for x in c.get('also', []):
            if x not in by or x == a:
                err(w + ': also %s must be another measure word' % x)
        full = GAP.sub(r'\1', c['zh']); pre, post = c['zh'].split('[' + a + ']')
        os.environ['LEVEL'] = str(n)
        words = known(n); allowed = set(words); chars = set(''.join(allowed)); eng = Engine(words)
        lw = []
        for t in eng.word_tokens(full):
            if not CJK.search(t) or t in extra:
                continue
            if t in allowed:
                if t != a and t not in lw:
                    lw.append(t)
                continue
            if len(t) <= 4 and all(ch in chars for ch in t):
                continue
            err(w + ': %s is not on the lists of HSK %d or below' % (t, n))
        if c.get('pending') and not os.environ.get('SHANLU_PENDING'):
            continue   # a new card waits off the site (checked all the same) until its review is applied
        cards.append({'lv': n, 'zh': full, 'pre': pre, 'post': post, 'a': a, 'also': c.get('also', []), 'en': c['en'], 'w': lw,
                      'py': mw_py(eng.sentence(full)[0].rstrip('.'), a), 'preQ': eng.sentence(pre)[0].rstrip('.') if CJK.search(pre) else '',
                      'postQ': (lambda q: q[:1].lower() + q[1:])(eng.sentence(post)[0].rstrip('.')) if CJK.search(post) else ''})
    return {'mws': mws, 'cards': cards}


def fast_speech(extra):
    """Fast speech (D1 natural reductions, content/fast-speech.json): sets of 2-3 phrases that shrink in quick speech (这个 zhèige, 什么 shem…),
    each with a note on what real speech does and example sentences. The game plays an example at speed and asks which phrase was in it, so an
    example must hold its own phrase and no other phrase of its set (unless that one is part of its own: 怎么 in 怎么样).
    pending: true keeps a set off the site (checked all the same) until its review is applied; SHANLU_PENDING=1 builds it in."""
    p = os.path.join(C, 'fast-speech.json')
    if not os.path.exists(p):
        return []
    sets = []; seen = set()
    for S in json.load(open(p, encoding='utf-8')):
        sid = S['id']; n = S['lv']; where = 'fast speech %s' % sid
        if sid in seen:
            err(where + ': the id is used twice')
        seen.add(sid)
        words = known(n); allowed = set(words); chars = set(''.join(allowed))
        os.environ['LEVEL'] = str(n)
        eng = Engine(words)
        opts = [it['zh'] for it in S['items']]
        if not 2 <= len(opts) <= 4 or len(set(opts)) != len(opts):
            err(where + ': needs 2 to 4 different phrases')
        items = []
        for it in S['items']:
            w = '%s %s' % (where, it['zh'])
            if not it.get('en') or not it.get('note') or len(it.get('ex', [])) < 2:
                err(w + ': needs en, note and at least 2 examples')
            exs = []
            for e in it.get('ex', []):
                z = e['zh']
                if it['zh'] not in z:
                    err(w + ': the example %s does not hold the phrase' % z)
                for o in opts:
                    if o != it['zh'] and o not in it['zh'] and o in z:
                        err(w + ': the example %s also holds %s, another phrase of the set' % (z, o))
                for t in eng.word_tokens(z):
                    if not CJK.search(t) or t in allowed or t in extra:
                        continue
                    if len(t) <= 4 and all(c in chars for c in t):
                        continue
                    err(w + ': %s is not on the lists of HSK %d or below (%s)' % (t, n, z))
                if not e.get('en'):
                    err(w + ': the example %s needs en' % z)
                exs.append({'zh': z, 'py': eng.sentence(z)[0], 'en': e.get('en', '')})
            ppy = eng.sentence(it['zh'])[0].rstrip('。.')
            items.append({'zh': it['zh'], 'py': ppy[:1].lower() + ppy[1:], 'en': it['en'], 'note': it['note'], 'ex': exs})
        if S.get('pending') and not os.environ.get('SHANLU_PENDING'):
            continue
        sets.append({'id': sid, 'lv': n, 'title': S['title'], 'items': items})
    return sets


def main():
    extra = extra_words()
    out = {'tellapart': {}}
    seen = set()
    for n in range(1, 6):
        p = os.path.join(level_dir(n), 'tellapart.json')
        if not os.path.exists(p):
            continue
        words = known(n); allowed = set(words); chars = set(''.join(allowed))
        os.environ['LEVEL'] = str(n)   # the engine reads lexicon-words.tsv entries up to this level (慢慢 mànmàn is an HSK 2 entry)
        eng = Engine(words); lids = lesson_ids(n)
        sets = []
        for S in json.load(open(p, encoding='utf-8')):
            sid = S['id']; where = 'HSK %d %s' % (n, sid)
            if sid in seen:
                err(where + ': the id is used twice')
            seen.add(sid)
            opts = S['opts']
            if not 2 <= len(opts) <= 3 or len(set(opts)) != len(opts):
                err(where + ': needs 2 or 3 different options')
            for lid in S['needs']:
                if lid not in lids:
                    err(where + ': lesson %s is not a lesson of HSK %d or below' % (lid, n))
            if sorted(S['means']) != sorted(opts):
                err(where + ': `means` needs one line for each option')
            items = []
            for i, it in enumerate(S['items'], 1):
                w = '%s card %d' % (where, i)
                gaps = GAP.findall(it['zh'])
                if len(gaps) != 1:
                    err(w + ': needs exactly one [gap]'); continue
                a = gaps[0]
                if a not in opts:
                    err(w + ': the gap %s is not an option' % a)
                also = it.get('also', [])
                for x in also:
                    if x not in opts or x == a:
                        err(w + ': also %s must be another option' % x)
                full = GAP.sub(r'\1', it['zh'])
                pre, post = it['zh'].split('[' + a + ']')
                for t in eng.word_tokens(full):
                    if not CJK.search(t) or t in allowed or t in extra:
                        continue
                    if len(t) <= 4 and all(c in chars for c in t):
                        continue
                    err(w + ': %s is not on the lists of HSK %d or below (%s)' % (t, n, full))
                if not it.get('en') or not it.get('why'):
                    err(w + ': needs en and why')
                py, _ = eng.sentence(full)

                def part_py(z, first):
                    # the pinyin of the words before and after the gap (shown before you answer, so the gap word's pinyin is not given away);
                    # the part after the gap is not a new sentence, so it starts in lower case unless its first word is a name (Zhōngguó)
                    if not CJK.search(z):
                        return ''
                    q = eng.sentence(z)[0]
                    if not first:
                        t0 = next((t for t in eng.word_tokens(z) if CJK.search(t)), '')
                        if t0 and eng.word_py(t0)[:1].islower():
                            q = q[:1].lower() + q[1:]
                    return q
                lw = []
                for t in eng.word_tokens(full):
                    if t in allowed and t not in lw and t != a:
                        lw.append(t)
                items.append({'w': lw, 'zh': full, 'pre': pre, 'post': post, 'a': a, 'also': also, 'en': it['en'], 'why': it['why'], 'py': py,
                              'preQ': part_py(pre, True), 'postQ': part_py(post, False)})
            if len(items) < 6:
                err(where + ': needs at least 6 cards (has %d)' % len(items))
            if S.get('pending') and not os.environ.get('SHANLU_PENDING'):
                continue   # new sets wait off the site (checked all the same) until their DeepSeek/Qwen review is applied; SHANLU_PENDING=1 builds them in
            sets.append({'id': sid, 'lv': n, 'title': S['title'], 'opts': opts, 'optPy': [eng.word_py(o).split(' / ')[0] for o in opts],
                         'means': [S['means'][o] for o in opts], 'needs': S['needs'],
                         'needT': [lids[x][1] if x in lids else x for x in S['needs']], 'needL': [lids[x][0] if x in lids else n for x in S['needs']], 'items': items})
        out['tellapart'][str(n)] = sets
    out['mw'] = measure_words(extra)
    out['fs'] = fast_speech(extra)
    if errors:
        print('\n'.join(errors)); print('%d problem(s)' % len(errors)); sys.exit(1)
    js = '// generated by tools/build-games.py from content/tellapart.json and content/l*/tellapart.json: do not edit by hand\nwindow.SHANLU_GAMES = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n'
    if '--check' in sys.argv:
        cur = open(OUT, encoding='utf-8').read() if os.path.exists(OUT) else ''
        if cur != js:
            print('data/games.js is out of date: run python3 tools/build-games.py'); sys.exit(1)
        print('games data up to date'); return
    open(OUT, 'w', encoding='utf-8').write(js)
    print('wrote data/games.js: %s; measure words: %d words, %d cards' % (', '.join('HSK %s %d sets / %d cards' % (k, len(v), sum(len(s['items']) for s in v)) for k, v in out['tellapart'].items()), len(out['mw']['mws']), len(out['mw']['cards'])))


if __name__ == '__main__':
    main()
