#!/usr/bin/env python3
"""Writes data/path.js (the learning path) from content/path.json, and checks it.

The path is a list of units, each an ordered list of stops. A stop is a small group of related words (at most 8) or one grammar lesson.
Every word of a level is in exactly one word stop, and every grammar lesson of the level is one grammar stop, so nothing is left out and
nothing is taught twice. Topics (data/hsk*-webs.js) supply the groups; content/path.json supplies the order.

  python3 tools/build-path.py            write data/path.js (and check)
  python3 tools/build-path.py --check    only check; exit 1 if data/path.js is out of date or a rule is broken
  python3 tools/build-path.py --report   also print every unit with its stops and words
"""
import json, math, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAX_STOP = 8      # most words in one stop
TARGET = 6        # a topic bigger than MAX_STOP is cut evenly into stops of about this size
MIN_STOP = 3      # a topic with fewer words than this is merged with its neighbour (when they fit together)


def load_levels():
    out = subprocess.check_output(['node', '-e', r"""
const vm=require('vm'),fs=require('fs');const ctx={window:{}};vm.createContext(ctx);
const res={};
for(const n of [1,2,3,4,5,6]){
  for(const f of ['words','webs','grammar','speak'])vm.runInContext(fs.readFileSync('data/hsk'+n+'-'+f+'.js','utf8'),ctx);
  const W=ctx.window['HSK'+n+'_WORDS'],T=ctx.window['HSK'+n+'_WEBS'].topics,G=ctx.window['HSK'+n+'_GRAMMAR'].lessons;
  res[n]={words:W.map(w=>w.zh),topics:T.map(t=>({name:t.name,words:t.words})),lessons:G.map(g=>({id:g.id,title:g.title})),scenarios:((ctx.window['HSK'+n+'_SPEAK']||{}).scenarios||[]).map(x=>({id:x.id,title:x.title,bad:x.bad||''}))};
}
if(fs.existsSync('data/passages.js')){vm.runInContext(fs.readFileSync('data/passages.js','utf8'),ctx);const PS=ctx.window.SHANLU_PASSAGES||{};for(const n of [1,2,3,4,5,6])res[n].passages=(PS[n]||[]).map(p=>({id:p.id,title:p.title,words:p.words}));}
console.log(JSON.stringify(res));
"""], cwd=ROOT).decode('utf-8')
    return json.loads(out)


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
PENDING = os.environ.get('SHANLU_PENDING') == '1'
PENDING_SCENES = set()
for _f in ('speaking.json', 'l2/speaking.json', 'l3/speaking.json', 'l4/speaking.json', 'l5/speaking.json', 'l6/speaking.json'):
    for _x in json.load(open(os.path.join(ROOT, 'content', _f), encoding='utf-8'))['scenarios']:
        if _x.get('pending'):
            PENDING_SCENES.add(_x['id'])
_SPOTS = None


def grammar_needs(n):
    """{('s'|'l', id): set of lesson ids}: the lessons of this level that teach the grammar each scene or passage of the level uses (GR2)."""
    global _SPOTS
    from grammar_spots import Spotter, corpus, points
    if _SPOTS is None:
        sp = Spotter()
        les = {p['id']: p['lessons'] for p in points()}
        lvl = {p['id']: p['level'] for p in points()}
        _SPOTS = {}
        for it in corpus(pending=PENDING):
            need = set()
            for zh, _ in it['lines']:
                for pid, _sp in sp.find(zh):
                    if lvl[pid] == it['level']:
                        need.update(les[pid])
            _SPOTS[(it['level'], it['kind'], it['id'])] = need
    return {(k, i): v for (lv, k, i), v in _SPOTS.items() if lv == n}


def place_after_grammar(n, units, report):
    """A scene or passage also waits for the grammar lessons of its level that it uses: it moves to just after the last of them
    (after any scene or passage already waiting there), so the grammar in it has been taught when you get to it."""
    if n == 1:
        return      # HSK 1 scenes and passages are set phrases met before their grammar lesson; from HSK 2 on the grammar comes first
    need = grammar_needs(n)
    def flat():
        return [(u, i, st) for u in units for i, st in enumerate(u['stops'])]
    for key, lessons in need.items():
        if not lessons:
            continue
        f = flat()
        at = [j for j, (u, i, st) in enumerate(f) if st['k'] == key[0] and st.get(key[0]) == key[1]]
        if not at:
            continue
        g = [j for j, (u, i, st) in enumerate(f) if st['k'] == 'g' and st['g'] in lessons]
        if not g or max(g) < at[0]:
            continue
        u0, i0, st0 = f[at[0]]
        u0['stops'].remove(st0)
        f = flat()
        j = max(jj for jj, (u, i, st) in enumerate(f) if st['k'] == 'g' and st['g'] in lessons)
        gl = f[j][2]['g']
        run = 0     # at most two practice stops in a row: past two, it waits for the next stop after them (in the next unit if need be)
        while j + 1 < len(f):
            if f[j + 1][2]['k'] in ('s', 'l'):
                run += 1
            elif run >= 2:
                run = 0
            else:
                break
            j += 1
        u1, i1, _ = f[j]
        u1['stops'].insert(i1 + 1, st0)
        report.append('  note: HSK %s %s "%s" moved after grammar lesson %s (it uses that grammar)' % (n, 'scene' if key[0] == 's' else 'passage', key[1], gl))


def build_level(n, cfg, data, problems, report):
    pre = 'h%s' % n
    topics = {t['name']: t['words'] for t in data['topics']}
    lessons = {g['id']: g['title'] for g in data['lessons']}
    scns = {x['id']: x['title'] for x in data.get('scenarios', []) if not x.get('bad')}   # a bad-day version is reached from its scenario, not from the path
    used_scns = {}
    later = []          # practice scripts that wait for a word: (stop, word)
    place = cfg.get('place', {})
    names = cfg.get('names', {})
    splits = cfg.get('splits', {})

    order = []   # topic names in path order
    for u in cfg['units']:
        for item in u['topics']:
            if isinstance(item, str):
                order.append(item)
    for name in order:
        if name not in topics:
            problems.append('HSK %s: topic "%s" does not exist' % (n, name))
    seen_t = {}
    for name in order:
        seen_t[name] = seen_t.get(name, 0) + 1
    for name in topics:
        if seen_t.get(name, 0) != 1:
            problems.append('HSK %s: topic "%s" is in the path %d times (needs exactly 1)' % (n, name, seen_t.get(name, 0)))
    for w, t in place.items():
        if t not in seen_t:
            problems.append('HSK %s: place says %s goes to "%s", which is not in the path' % (n, w, t))

    assigned = {}   # word -> topic name
    units, used_lessons, ids = [], {}, {}
    for ui, u in enumerate(cfg['units']):
        stops = []
        run = []   # the groups of topics since the last grammar stop (tiny ones merge only inside a run)

        def flush():
            out, pending = [], None
            for g in run:
                if not g['words']:
                    continue
                if pending:
                    if len(pending['words']) + len(g['words']) <= MAX_STOP:
                        g = {'names': pending['names'] + g['names'], 'words': pending['words'] + g['words']}
                    else:
                        out.append(pending)
                    pending = None
                if len(g['words']) < MIN_STOP:
                    if out and len(out[-1]['words']) + len(g['words']) <= MAX_STOP and len(out[-1]['names']) == 1:
                        out[-1] = {'names': out[-1]['names'] + g['names'], 'words': out[-1]['words'] + g['words']}
                    else:
                        pending = g
                else:
                    out.append(g)
            if pending:
                out.append(pending)
            for g in out:
                nm = ' + '.join(g['names'])
                if len(g['names']) > 1:
                    title = names.get(nm)
                    if not title:
                        title = ' & '.join(g['names'])
                        report.append('  note: merged stop "%s" has no name in "names"; using "%s"' % (nm, title))
                    stops.append({'id': '%s.%s' % (pre, '+'.join(slug(x) for x in g['names'])), 'k': 'w', 't': title, 'w': g['words']})
                    continue
                name = g['names'][0]
                ws = g['words']
                if name in splits:
                    spec = splits[name]
                    left = list(ws)
                    for i, s in enumerate(spec):
                        if 'words' in s:
                            part = s['words']
                            for w in part:
                                if w not in left:
                                    problems.append('HSK %s: split "%s" of "%s": %s is not left in the topic' % (n, s['title'], name, w))
                            left = [w for w in left if w not in part]
                        else:
                            part, left = left, []
                        if part:
                            stops.append({'id': '%s.%s.%d' % (pre, slug(name), i + 1), 'k': 'w', 't': s['title'], 'w': part})
                    if left:
                        problems.append('HSK %s: split of "%s" leaves out %s' % (n, name, ' '.join(left)))
                    continue
                k = 1 if len(ws) <= MAX_STOP else int(math.ceil(len(ws) / float(TARGET)))
                base, extra, at = len(ws) // k, len(ws) % k, 0
                for i in range(k):
                    size = base + (1 if i < extra else 0)
                    st = {'id': '%s.%s%s' % (pre, slug(name), '' if k == 1 else '.%d' % (i + 1)), 'k': 'w', 't': name, 'w': ws[at:at + size]}
                    if k > 1:
                        st['p'] = [i + 1, k]
                    stops.append(st)
                    at += size
            del run[:]

        for item in u['topics']:
            if isinstance(item, dict) and 's' in item:   # a speaking stop: one practice script, said out loud with Mingming
                flush()
                sid = item['s']
                if sid not in scns and sid in PENDING_SCENES:   # still waiting for its review: left out unless SHANLU_PENDING=1
                    continue
                if sid not in scns:
                    problems.append('HSK %s: practice script "%s" does not exist' % (n, sid))
                    continue
                used_scns[sid] = used_scns.get(sid, 0) + 1
                sp = {'id': '%s.s.%s' % (pre, sid), 'k': 's', 't': scns[sid], 's': sid}
                if 'after' in item:      # placed right after the stop that teaches this word, wherever in the level that is
                    later.append((sp, item['after']))
                else:
                    stops.append(sp)
                continue
            if isinstance(item, dict):
                flush()
                gid = item['g']
                if gid not in lessons:
                    problems.append('HSK %s: grammar lesson "%s" does not exist' % (n, gid))
                    continue
                used_lessons[gid] = used_lessons.get(gid, 0) + 1
                stops.append({'id': '%s.g.%s' % (pre, gid), 'k': 'g', 't': lessons[gid], 'g': gid})
                continue
            own = topics.get(item, [])
            words = []
            for w in own:
                if w in assigned or place.get(w, item) != item:
                    continue
                assigned[w] = item
                words.append(w)
            for w, t in place.items():   # words moved in from other topics (or from none): after the topic's own words
                if t == item and w not in assigned:
                    assigned[w] = item
                    words.append(w)
            run.append({'names': [item], 'words': words})
            if not words:
                report.append('  note: topic "%s" has no words left of its own (all are placed elsewhere)' % item)
        flush()
        units.append({'id': '%su%d' % (pre, ui + 1), 'title': u['title'], 'blurb': u['blurb'], 'stops': stops})

    # ---- checks ----
    want = data['words']
    for w in want:
        if w not in assigned:
            problems.append('HSK %s: word %s is in no stop' % (n, w))
    for w in assigned:
        if w not in want:
            problems.append('HSK %s: %s is in a stop but is not a word of this level' % (n, w))
    for g in lessons:
        if used_lessons.get(g, 0) != 1:
            problems.append('HSK %s: grammar lesson "%s" is in the path %d times (needs exactly 1)' % (n, g, used_lessons.get(g, 0)))
    given = {}          # how many scripts were already put after the same stop (they keep the order they are written in)
    for sp, word in later:
        spot = None
        for u in units:
            for i, st in enumerate(u['stops']):
                if st['k'] == 'w' and word in st['w']:
                    spot = (u, st['id'], i)
        if not spot:
            problems.append('HSK %s: practice script "%s" waits for "%s", which is in no word stop' % (n, sp['s'], word))
            continue
        u, sid_, i = spot
        k = given.get(sid_, 0); given[sid_] = k + 1
        u['stops'].insert(i + 1 + k, sp)
    # listening passages (data/passages.js): each goes right after the stop that teaches the last of its words, so every word in it has been met
    pos = {}
    k = 0
    for u in units:
        for i, st in enumerate(u['stops']):
            k += 1
            if st['k'] == 'w':
                for w in st['w']:
                    pos[w] = (k, u, st['id'])
    for p in data.get('passages', []):
        hits = [pos[w] for w in p['words'] if w in pos]
        lp = {'id': '%s.l.%s' % (pre, p['id']), 'k': 'l', 't': p['title'], 'l': p['id']}
        if not hits:
            problems.append('HSK %s: listening passage "%s" uses no word of the level, so it has no place on the path' % (n, p['id']))
            continue
        _, u, sid_ = max(hits, key=lambda h: h[0])
        i = [s['id'] for s in u['stops']].index(sid_)
        while i + 1 < len(u['stops']) and u['stops'][i + 1]['k'] in ('s', 'l'):   # after any speaking scene or passage already waiting there
            i += 1
        u['stops'].insert(i + 1, lp)
    place_after_grammar(n, units, report)
    for g in scns:
        if used_scns.get(g, 0) != 1:
            problems.append('HSK %s: practice script "%s" is in the path %d times (needs exactly 1)' % (n, g, used_scns.get(g, 0)))
    for u in units:
        if not u['stops']:
            problems.append('HSK %s: unit "%s" has no stops' % (n, u['title']))
        for st in u['stops']:
            if st['id'] in ids:
                problems.append('HSK %s: stop id %s is used twice' % (n, st['id']))
            ids[st['id']] = 1
            if st['k'] == 'w' and not (1 <= len(st['w']) <= MAX_STOP):
                problems.append('HSK %s: stop %s has %d words (1 to %d allowed)' % (n, st['id'], len(st['w']), MAX_STOP))

    return {'title': cfg['title'], 'blurb': cfg['blurb'], 'units': units}

PUNCT = {'，': ',', '。': '.', '！': '!', '？': '?', '、': ',', '：': ':', '；': ';'}
PROPER = {'杭州', '西湖', '北京', '梅'}    # names get a capital letter in the pinyin
EXTRA = {'每天', '有点', '好喝', '爬山', '看到', '带上', '多长', '下雪', '不但', '而且', '怎么样'}   # words of the lines that are not in the lists on their own
SPLIT = {'你好'}                          # the site writes these as two words (Nǐ hǎo)
_WORDSET = None


def _wordset():
    """Every word of HSK 1-4 plus the place names, used to cut a line into words."""
    global _WORDSET
    if _WORDSET is None:
        out = subprocess.check_output(['node', '-e', r"""
const vm=require('vm'),fs=require('fs');const c={window:{}};vm.createContext(c);const o=[];
for(const n of [1,2,3,4,5,6]){vm.runInContext(fs.readFileSync('data/hsk'+n+'-words.js','utf8'),c);c.window['HSK'+n+'_WORDS'].forEach(w=>o.push(w.zh));}
console.log(JSON.stringify(o));"""], cwd=ROOT).decode('utf-8')
        _WORDSET = (set(json.loads(out)) | PROPER | EXTRA) - SPLIT
    return _WORDSET


def _cut(zh):
    """Longest word first, from the left, among the words of HSK 1-4 (a character that is in no word stands alone)."""
    ws = _wordset()
    toks, i = [], 0
    while i < len(zh):
        for j in range(min(len(zh), i + 4), i, -1):
            if zh[i:j] in ws or j == i + 1:
                toks.append(zh[i:j])
                i = j
                break
    return toks


def make_pinyin(zh):
    """Pinyin for a short line: pypinyin reads the whole line (so 一 and 不 change tone as they should), words are cut by _cut and
    set apart by spaces. Punctuation sticks to the word before it; sentences and names start with a capital."""
    from pypinyin import lazy_pinyin, Style
    syl = lazy_pinyin(zh, style=Style.TONE)
    assert len(syl) == len(zh), zh
    tone = lambda x: next((d for d, ch in ((1, 'āēīōū'), (2, 'áéíóú'), (3, 'ǎěǐǒǔ'), (4, 'àèìòù')) if any(c in ch for c in x)), 0)
    for i, ch in enumerate(zh):        # the site writes 不 and 一 as they sound (bú, yí, yì), but not the 3-3 change of nǐ hǎo; 个 after a number is neutral
        nxt = tone(syl[i + 1]) if i + 1 < len(zh) else 0
        if ch == '不' and nxt == 4:
            syl[i] = 'bú'
        elif ch == '一' and i + 1 < len(zh) and zh[i + 1] not in '月年' and (i == 0 or zh[i - 1] not in '第十二三四五六七八九'):
            syl[i] = 'yí' if nxt == 4 else 'yì'
        elif ch == '个' and i > 0 and zh[i - 1] in '一二两三四五六七八九十几':
            syl[i] = 'ge'
        elif ch == '长' and i > 0 and zh[i - 1] == '多':
            syl[i] = 'cháng'
        elif ch == '得' and zh[i:i + 2] == '得很':
            syl[i] = 'de'
        elif zh[i:i + 2] == '哪里' and ch == '里':
            syl[i] = 'li'
    out, at, cap = [], 0, True
    for t in _cut(zh):
        part = syl[at:at + len(t)]
        at += len(t)
        if t in PUNCT:
            if out:
                out[-1] += PUNCT[t]
            cap = t in '。！？'
            continue
        txt = part[0]
        for x in part[1:]:
            txt += ('\u2019' if x[0] in 'aāáǎàoōóǒòeēéěè' else '') + x
        if cap or t in PROPER:
            txt = txt[:1].upper() + txt[1:]
        cap = False
        out.append(txt)
    return ' '.join(out)


def build_theme(n, th, units, problems):
    """The look of one level's path (content/path-theme.json), checked against the level's real units."""
    ids = [u['id'] for u in units]
    kind = th.get('kind')
    if kind not in ('day', 'rail', 'story', 'terms', 'peaks', 'road'):
        problems.append('HSK %s theme: kind must be day, rail, story, terms, peaks or road' % n)
        return None
    for k in ('name', 'tag', 'blurb', 'hero'):
        if not th.get(k):
            problems.append('HSK %s theme: "%s" is missing' % (n, k))
    tu = th.get('units', {})
    for i in ids:
        if i not in tu:
            problems.append('HSK %s theme: unit %s has no entry' % (n, i))
    for i in tu:
        if i not in ids:
            problems.append('HSK %s theme: "%s" is not a unit of this level' % (n, i))
    groups = th.get('phases') or th.get('seasons') or []
    if kind in ('day', 'story', 'terms', 'peaks', 'road'):
        covered = []
        for g in groups:
            if g['from'] not in ids or g['to'] not in ids or ids.index(g['from']) > ids.index(g['to']):
                problems.append('HSK %s theme: group %s has a bad range' % (n, g.get('id')))
                continue
            covered += ids[ids.index(g['from']):ids.index(g['to']) + 1]
        if covered != ids:
            problems.append('HSK %s theme: the groups must cover every unit once, in order' % n)
    if kind == 'terms':
        for i, u in tu.items():
            for k in ('zh', 'py', 'en', 'date', 'scene', 'tile'):
                if not u.get(k):
                    problems.append('HSK %s theme: unit %s has no "%s"' % (n, i, k))
    if kind in ('peaks', 'road'):
        for i, u in tu.items():
            for k in ('zh', 'py', 'en', 'stage', 'scene', 'tile'):
                if not u.get(k):
                    problems.append('HSK %s theme: unit %s has no "%s"' % (n, i, k))
    out = {'kind': kind, 'name': th['name'], 'tag': th['tag'], 'blurb': th['blurb'], 'hero': th['hero'], 'groups': groups, 'units': {}}
    for i, u in tu.items():
        v = dict(u)
        if 'lines' in v:
            v['lines'] = [{'who': w, 'zh': zh, 'py': make_pinyin(zh), 'en': en} for w, zh, en in v['lines']]
        out['units'][i] = v
    return out


def main():
    check = '--check' in sys.argv
    verbose = '--report' in sys.argv
    cfg = json.load(open(os.path.join(ROOT, 'content', 'path.json'), encoding='utf-8'))
    data = load_levels()
    problems, report, out = [], [], {}
    for n in sorted(cfg['levels']):
        out[n] = build_level(int(n), cfg['levels'][n], data[n], problems, report)
    theme = json.load(open(os.path.join(ROOT, 'content', 'path-theme.json'), encoding='utf-8'))['levels']
    for n in sorted(theme):
        if n not in out:
            problems.append('HSK %s has a theme but no path' % n)
            continue
        t = build_theme(n, theme[n], out[n]['units'], problems)
        if t:
            out[n]['theme'] = t
    if verbose or True:
        for n in sorted(out):
            nstops = sum(len(u['stops']) for u in out[n]['units'])
            ng = sum(1 for u in out[n]['units'] for s in u['stops'] if s['k'] == 'g')
            nw = sum(len(s['w']) for u in out[n]['units'] for s in u['stops'] if s['k'] == 'w')
            nws = sum(1 for u in out[n]['units'] for s in u['stops'] if s['k'] == 'w')
            nsp = sum(1 for u in out[n]['units'] for s in u['stops'] if s['k'] == 's')
            print('HSK %s: %d units, %d stops (%d word stops with %d words, %d grammar stops, %d speak stops)' % (n, len(out[n]['units']), nstops, nws, nw, ng, nsp))
        for line in report:
            print(line)
    if verbose:
        for n in sorted(out):
            print('\n=== HSK %s' % n)
            for u in out[n]['units']:
                print('\n-- %s (%d stops)' % (u['title'], len(u['stops'])))
                for s in u['stops']:
                    if s['k'] == 'g':
                        print('   [G] %s' % s['t'])
                    elif s['k'] == 's':
                        print('   [S] %s' % s['t'])
                    else:
                        part = ' (%d/%d)' % tuple(s['p']) if 'p' in s else ''
                        print('   %2d  %s%s: %s' % (len(s['w']), s['t'], part, ' '.join(s['w'])))
    if problems:
        print('\nPROBLEMS:')
        for p in problems:
            print('  ' + p)
        sys.exit(1)
    text = ('/* The learning path (Learn > Path) for Shanlu. GENERATED by tools/build-path.py from content/path.json and content/path-theme.json. Do not edit by hand.\n'
            ' * Each level: units, each an ordered list of stops. A stop is {id, k:"w", t:title, w:[words], p:[part, parts]?} (a small group of related words)\n'
            ' * or {id, k:"g", t:title, g:lessonId} (one grammar lesson). Every word of the level is in exactly one word stop.\n'
            ' * theme (optional): the look of the level (kind day/rail/story/terms/peaks/road, groups, per-unit scene text, notes and dialogue). */\n'
            'window.SHANLU_PATH = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n')
    target = os.path.join(ROOT, 'data', 'path.js')
    have = open(target, encoding='utf-8').read() if os.path.exists(target) else None
    if check:
        if have != text:
            print('data/path.js is out of date. Run: python3 tools/build-path.py')
            sys.exit(1)
        print('data/path.js is up to date.')
        return
    if have != text:
        open(target, 'w', encoding='utf-8').write(text)
        print('wrote data/path.js')


if __name__ == '__main__':
    main()
