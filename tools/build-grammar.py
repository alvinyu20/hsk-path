#!/usr/bin/env python3
"""Build data/hsk1-grammar.js from content/grammar-*.json.

Lessons are written with Chinese + English only. Pinyin, word tiles ("put the words in order"), toneless answers for
fill-in questions and the position of the wrong word in "spot the mistake" are all generated here, then checked:
  - a fill-in blank must be a whole word and appear once in its sentence
  - a "spot the mistake" word must be a word of the wrong sentence
  - a multiple-choice answer must point at an option, and the correct option must equal the lesson sentence

Run:  python3 tools/build-grammar.py
"""
import glob, json, os, re, sys, unicodedata
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pypinyin import pinyin, Style
from pinyin_engine import Engine, P_MAP
import levelcfg

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
C = os.path.join(ROOT, 'content')
CJK = re.compile(r'[一-鿿]')


def toneless(py):
    s = unicodedata.normalize('NFD', py)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[\s'/-]", '', s).lower().replace('ü', 'u')


def die(msg):
    sys.exit('build-grammar: ' + msg)


CATS = json.load(open(os.path.join(levelcfg.C, 'categories-grammar.json'), encoding='utf-8'))['categories']
CAT_OF = {}
for _i, _c in enumerate(CATS):
    for _id in _c['lessons']:
        if _id in CAT_OF:
            sys.exit('build-grammar: lesson %s is in two categories' % _id)
        CAT_OF[_id] = _i



# ---- example sentences coloured like the lesson's formula: content/example-parts.tsv (hand-cut, so a colour is never a guess) ----
PART_ROLES = {'who', 'when', 'does', 'thing', 'k'}


def example_parts_table():
    """{(lesson id, example Chinese): [{t, c}]} from content/example-parts.tsv (every level's lessons are in the one file)."""
    p = os.path.join(levelcfg.C, 'example-parts.tsv')
    out = {}
    if not os.path.exists(p):
        return out
    for n, line in enumerate(open(p, encoding='utf-8'), 1):
        line = line.rstrip('\n')
        if not line.strip() or line.startswith('#'):
            continue
        lid, cut = line.split('\t')
        parts = []
        for piece in cut.split(' | '):
            m = re.match(r'^(who|when|does|thing|k)=(.*)$', piece)
            parts.append(dict(t=m.group(2), c=m.group(1)) if m else dict(t=piece, c=''))
        merged = []
        for p_ in parts:
            if merged and merged[-1]['c'] == p_['c']:
                merged[-1]['t'] += p_['t']
            else:
                merged.append(dict(p_))
        out[(lid, ''.join(p_['t'] for p_ in merged))] = merged
    return out


def main():
    LV = levelcfg.LEVEL
    eng = Engine(levelcfg.known())
    lessons_in = []
    for path in sorted(glob.glob(os.path.join(levelcfg.CONTENT, 'grammar-*.json'))):
        lessons_in += json.load(open(path, encoding='utf-8'))
    ids = [L['id'] for L in lessons_in]
    if len(ids) != len(set(ids)):
        die('duplicate lesson ids')

    def sent(zh, en):
        py, toks = eng.sentence(zh)
        return dict(zh=zh, py=py, en=en), toks


    def build_q(where, q, pt):
        t = q['t']
        s, toks = sent(q['zh'], q['en'])
        out = dict(sentence=s, explain=q.get('explain', ''))
        if pt:
            out['pt'] = pt
        if t == 'order':
            if not 3 <= len(toks) <= 9:
                die('%s: order sentence has %d words' % (where, len(toks)))
            out.update(type='order', kicker='Build it', prompt='Put the words in order: ' + q['en'], toks=toks, reveal=q['zh'])
        elif t == 'cloze':
            b = q['blank']
            if b not in toks:
                die('%s: blank %r is not a whole word of %r (words: %s)' % (where, b, q['zh'], '/'.join(toks)))
            if q['zh'].count(b) != 1:
                die('%s: blank %r appears %d times in %r' % (where, b, q['zh'].count(b), q['zh']))
            # a word with several readings ("guo / guò") accepts the toneless form of each one, not all of them run together
            alts = [toneless(a) for a in eng.word_py(b).split(' / ')]
            acc = set(alts) | {b}
            if b.endswith('儿'):
                acc.add(alts[0].replace('r', 'er', 1) if alts[0].endswith('r') else alts[0])
            # also: other words that fit this gap just as well (a reviewer found 都 fits where the lesson wrote 也); typing one is marked right
            also = q.get('also', [])
            for w in also:
                if not w or w == b:
                    die('%s: bad "also" word %r' % (where, w))
                acc |= {w} | {toneless(a) for a in eng.word_py(w).split(' / ')}
            # the reading shown is the one in this sentence, not the word's usual one: 第一卷 juàn, 别冲我喊 chòng, 种了很多花 zhòng (DeepSeek, 2 Jan 2027)
            rd = eng.word_py(b)
            if len(b) == 1 and b not in '不一个过':
                said = re.findall(r'[^\W\d_]+', s['py'].lower())
                if rd not in said:
                    rd = next((r for r in pinyin(b, style=Style.TONE, heteronym=True)[0] if r in said), rd)
                    acc.add(toneless(rd))
            reveal = '%s · %s' % (b, rd) + ('  (also right: %s)' % ', '.join(also) if also else '')
            out.update(type='cloze', kicker='Fill it', prompt='Type the missing word', big=q['zh'].replace(b, '___', 1), sub=q['en'],
                       placeholder='Pinyin or character', accepts=sorted(acc), reveal=reveal)
        elif t == 'spot':
            wtoks = eng.word_tokens(q['wrong'])
            if q['remove'] not in wtoks or q['wrong'].count(q['remove']) != 1:
                die('%s: %r is not a single word of %r (words: %s)' % (where, q['remove'], q['wrong'], '/'.join(wtoks)))
            punct = q['wrong'][-1] if q['wrong'][-1] in P_MAP else ''
            # also: other words whose removal ALSO leaves a correct sentence (很非常快: either 很 or 非常 can go); tapping one is marked right
            also = []
            for w in q.get('also', []):
                if w not in wtoks or q['wrong'].count(w) != 1 or w == q['remove']:
                    die('%s: the "also" word %r is not a single word of %r (words: %s)' % (where, w, q['wrong'], '/'.join(wtoks)))
                also.append(wtoks.index(w))
            out.update(type='spot', kicker='Spot the mistake', prompt='Tap the word that does not belong', tokens=wtoks, punct=punct,
                       spot=wtoks.index(q['remove']), reveal=q['zh'], levelOnly=[q['wrong']])
            if also:
                out['also'] = also
        elif t == 'mc':
            opts = q['options']
            if q['zh'] not in opts or opts[q['correct']] != q['zh']:
                die('%s: the correct option must equal the lesson sentence %r' % (where, q['zh']))
            ids_ = 'abcd'
            out.update(type='mc', kicker='Choose', prompt=q['prompt'], options=[dict(id=ids_[i], label=o) for i, o in enumerate(opts)],
                       correct=ids_[q['correct']], reveal=q['zh'], levelOnly=[o for o in opts if o != q['zh']])
        else:
            die('%s: unknown question type %r' % (where, t))
        return out

    # points: which exercises belong to which point, the write-your-own prompts, and extra exercises (content/gpoints.json, gwrite.tsv, gmore.json)
    pts_in = json.load(open(os.path.join(levelcfg.CONTENT, 'gpoints.json'), encoding='utf-8')) if os.path.exists(os.path.join(levelcfg.CONTENT, 'gpoints.json')) else []
    PT_OF = {}
    for pt in pts_in:
        for lid_, ix in pt['src'].items():
            for i_ in ix:
                if (lid_, i_) in PT_OF:
                    die('exercise %s q%d is in two points' % (lid_, i_ + 1))
                PT_OF[(lid_, i_)] = pt['id']
    pt_ids = [p_['id'] for p_ in pts_in]
    if len(pt_ids) != len(set(pt_ids)):
        die('duplicate point ids')
    LESSON_OF_PT = {p_['id']: list(p_['src'])[0] for p_ in pts_in}
    for p_ in pts_in:
        for lid_ in p_['src']:
            if lid_ not in ids:
                die('point %s names the lesson %r, which does not exist' % (p_['id'], lid_))
    more_in = []
    mp = os.path.join(levelcfg.CONTENT, 'gmore.json')
    if os.path.exists(mp):
        more_in = json.load(open(mp, encoding='utf-8'))
    MORE_BY_LESSON = {}
    for q_ in more_in:
        if q_.get('p') not in LESSON_OF_PT:
            die('extra exercise %r names an unknown point %r' % (q_.get('zh'), q_.get('p')))
        MORE_BY_LESSON.setdefault(LESSON_OF_PT[q_['p']], []).append(q_)

    PARTS = example_parts_table(); PARTS_USED = set()
    lessons = []
    for L in lessons_in:
        lid = L['id']
        formula, first = [], True
        for item in L['formula']:
            key = item.startswith('*')
            res = item.startswith('=')
            text = item.lstrip('*=')
            formula.append(dict(t=text, k=key, z=bool(CJK.search(text)), sep='' if first else ('=' if res else '+')))
            first = False
        examples = [sent(e['zh'], e['en'])[0] for e in L['examples']]
        for ex in examples:
            parts = PARTS.get((lid, ex['zh']))
            if parts:
                ex['parts'] = parts
                PARTS_USED.add((lid, ex['zh']))
        qs = []
        for n, q in enumerate(L['q'], 1):
            qs.append(build_q('%s q%d' % (lid, n), q, PT_OF.get((lid, n - 1))))
        qx = [build_q('%s extra%d' % (lid, n), q, q['p']) for n, q in enumerate(MORE_BY_LESSON.get(lid, []), 1)]
        if lid not in CAT_OF:
            die('lesson %s is in no category of content/categories-grammar.json' % lid)
        ci = CAT_OF[lid]
        lessons.append(dict(id=lid, title=L['title'], cat=CATS[ci]['name'], catOrder=ci, catBlurb=CATS[ci]['blurb'], covers=L['covers'], formula=formula, explain=L['explain'], examples=examples,
                            mistakes=L.get('mistakes', []), q=qs, qx=qx))

    for (lid_, zh_) in PARTS:
        if lid_ in ids and (lid_, zh_) not in PARTS_USED:
            die('content/example-parts.tsv: %s has no example %r (the pieces must join back into an example of the lesson)' % (lid_, zh_))
    # write-your-own prompts: content/gwrite.tsv  =  point id <TAB> English prompt <TAB> a model answer <TAB> words the answer needs (a+b = both, a|b = either; a+b|c = both or c)
    WRITE = {}
    wp = os.path.join(levelcfg.CONTENT, 'gwrite.tsv')
    if os.path.exists(wp):
        for n_, line in enumerate(open(wp, encoding='utf-8'), 1):
            line = line.rstrip('\n')
            if not line.strip() or line.startswith('#'):
                continue
            f_ = line.split('\t')
            if len(f_) < 3 or f_[0] not in LESSON_OF_PT:
                die('gwrite.tsv line %d: need "point<TAB>English<TAB>Chinese<TAB>needs" with a known point id' % n_)
            need = f_[3].strip() if len(f_) > 3 else ''
            if need and not any(all(part in f_[2] for part in alt.split('+')) for alt in need.split('|')):
                die('gwrite.tsv line %d: the model answer %r does not satisfy its own needs %r' % (n_, f_[2], need))
            sent(f_[2], f_[1])          # the model answer must be made of words of this level
            WRITE.setdefault(f_[0], []).append(dict(en=f_[1], zh=f_[2], need=need))
    # situations for Write it (GR3): content/gwrite-sit.tsv  =  point id <TAB> the model answer of a gwrite.tsv line <TAB> a situation in English
    # (shown instead of the direct translation: "Your friend asks ... Tell them ..."). A file whose first line is "# pending" waits off the site
    # (checked all the same) until its DeepSeek/Qwen review is applied; SHANLU_PENDING=1 builds it in.
    sp = os.path.join(levelcfg.CONTENT, 'gwrite-sit.tsv')
    if os.path.exists(sp):
        lines_ = open(sp, encoding='utf-8').read().split('\n')
        use_ = not (lines_ and lines_[0].strip().lower() == '# pending') or os.environ.get('SHANLU_PENDING') == '1'
        for n_, line in enumerate(lines_, 1):
            if not line.strip() or line.startswith('#'):
                continue
            f_ = line.split('\t')
            hit = [w_ for w_ in WRITE.get(f_[0], []) if len(f_) == 3 and w_['zh'] == f_[1]]
            if len(f_) != 3 or not hit or not f_[2].strip():
                die('gwrite-sit.tsv line %d: need "point<TAB>model answer<TAB>situation", matching a gwrite.tsv line of that point' % n_)
            if re.search(r'[㐀-鿿]', f_[2]):
                die('gwrite-sit.tsv line %d: the situation is English only' % n_)
            if use_:
                hit[0]['sit'] = f_[2].strip()
    # anchor sentences (GR1): content/grammar-anchors.tsv = point id <TAB> Chinese <TAB> English; one per point, met in the daily word Review.
    # Its tiles (for "rebuild it") are the colour parts of the same sentence when it is a lesson example, else its words with the point's own
    # pieces marked (tools/grammar_spots.py); 3 to 7 tiles.
    ANC = {}
    for line in open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'content', 'grammar-anchors.tsv'), encoding='utf-8'):
        if line.strip() and not line.startswith('#'):
            f_ = line.rstrip('\n').split('\t')
            ANC[f_[0]] = (f_[1], f_[2])
    PARTS_BY_ZH = {}
    for (lid_, zh_), parts_ in PARTS.items():
        PARTS_BY_ZH.setdefault(zh_, parts_)
    SPOT = []
    def anchor(pid):
        if pid not in ANC:
            die('content/grammar-anchors.tsv has no line for %s (run tools/make-grammar-anchors.py)' % pid)
        zh, en = ANC[pid]
        s_, toks = sent(zh, en)
        if not SPOT:
            from grammar_spots import Spotter
            SPOT.append(Spotter())
        hit = SPOT[0].find(zh, only=[pid])
        if not hit:
            report_.append('  note: anchor of %s does not show the point to tools/grammar_spots.py: %s' % (pid, zh))
        spans = hit[0][1] if hit else []
        tiles = []
        parts = PARTS_BY_ZH.get(zh)
        if parts:
            for pr in parts:
                if re.fullmatch(r'[，。！？、：；,.!?]+', pr['t']):
                    if tiles and pr['t'] not in '。！？.!?':
                        tiles[-1][0] += pr['t']
                    continue
                tiles.append([pr['t'], pr['c']])
        if tiles:      # cut each coloured piece further at the engine's word breaks (more pieces to order), keeping its colour
            fine, at = [], 0
            cuts, pos = set(), 0
            for t_ in toks:
                i_ = zh.find(t_, pos)
                if i_ < 0:
                    continue
                cuts.add(i_); cuts.add(i_ + len(t_)); pos = i_ + len(t_)
            for t_ in tiles:
                i_ = zh.find(t_[0], at)
                if i_ < 0:
                    fine = None; break
                st_ = i_
                for j_ in range(i_ + 1, i_ + len(t_[0])):
                    if j_ in cuts and not re.match(r'[，。！？、：；,.!?]', zh[j_]):
                        fine.append([zh[st_:j_], t_[1]]); st_ = j_
                fine.append([zh[st_:i_ + len(t_[0])], t_[1]]); at = i_ + len(t_[0])
            if fine:
                tiles = fine
        if len(tiles) < 3:
            tiles, at = [], 0
            for t_ in toks:
                i_ = zh.find(t_, at)
                if i_ < 0:
                    continue
                k_ = any(a_ < i_ + len(t_) and i_ < b_ for a_, b_ in spans)
                tiles.append([t_, 'k' if k_ else '']); at = i_ + len(t_)
        if tiles:      # anything the tiles skipped (inner punctuation) goes back onto the tile before it
            fixed, at = [], 0
            for t_ in tiles:
                i_ = zh.find(t_[0], at)
                if i_ < 0:
                    fixed = None; break
                if i_ > at and fixed:
                    fixed[-1][0] += zh[at:i_]
                fixed.append([t_[0], t_[1]]); at = i_ + len(t_[0])
            if fixed is None:
                tiles = []
            else:
                fixed[-1][0] += zh[at:]; tiles = fixed
        for i_ in range(len(tiles)):      # punctuation stays with the tile before it; the sentence's last mark is not a tile
            m_ = re.match(r'^([，。！？、：；,.!?]+)(.*)$', tiles[i_][0])
            if m_ and i_ > 0:
                tiles[i_ - 1][0] += m_.group(1); tiles[i_][0] = m_.group(2)
        tiles = [t_ for t_ in tiles if t_[0]]
        if tiles:
            tiles[-1][0] = re.sub(r'[。！？.!?]+$', '', tiles[-1][0])
            tiles = [t_ for t_ in tiles if t_[0]]
        while len(tiles) > 7:      # join the two shortest neighbours that are not the point itself
            best = min((len(tiles[i][0]) + len(tiles[i + 1][0]) + (99 if 'k' in (tiles[i][1], tiles[i + 1][1]) else 0) + (30 if tiles[i][1] != tiles[i + 1][1] else 0), i) for i in range(len(tiles) - 1))[1]
            tiles[best:best + 2] = [[tiles[best][0] + tiles[best + 1][0], tiles[best][1] or tiles[best + 1][1]]]
        s_['tiles'] = tiles if len(tiles) >= 3 else []
        return s_
    report_ = []
    points = []
    for p_ in pts_in:
        nq = sum(len(ix) for ix in p_['src'].values()) + sum(1 for q_ in more_in if q_['p'] == p_['id'])
        points.append(dict(id=p_['id'], title=p_['title'], lesson=LESSON_OF_PT[p_['id']], n=nq, write=WRITE.get(p_['id'], []), anc=anchor(p_['id'])))
    for r_ in report_:
        print(r_)

    out_path = levelcfg.data_path('grammar')
    with open(out_path, 'w', encoding='utf-8') as f:
        f.write('/* HSK %d grammar lessons for Shanlu. GENERATED by tools/build-grammar.py from the grammar-*.json files of this level. Do not edit by hand.\n' % LV)
        if LV == 1:
            f.write(' * Structure follows the grammar outline of the November 2025 HSK 3.0 exam syllabus (level 1, band 1, 70 points, taken from a third-party\n')
            f.write(' * transcription, not the official PDF). Explanations were written by AI and cross-checked against the Chinese Grammar Wiki\n')
        else:
            f.write(' * The points are NOT the official numbered list. They are chosen from the grammar of the HSK %d words and from the Chinese Grammar Wiki list of\n' % LV)
            f.write(' * HSK %d points (content/l%d/grammar-outline.txt). Explanations were written by AI and cross-checked against the Chinese Grammar Wiki\n' % (LV, LV))
            if LV in (2, 3):
                f.write(' * (and, on 20 Nov 2026, compared with the official 2025 syllabus grammar list; the points it had that were missing here were added at the end of the outline)\n')
        f.write(' * where noted in CONTENT-CHECKS.md. They have NOT been reviewed by a human teacher. */\n')
        f.write('window.HSK%d_GRAMMAR = { lessons: [' % LV + '\n' + ',\n'.join(json.dumps(l, ensure_ascii=False) for l in lessons) + '\n],\npoints: ' + json.dumps(points, ensure_ascii=False) + ' };\n')
    covered = sorted({p for l in lessons for p in l['covers']})
    if LV == 1:
        NP = 70
    else:
        NP = len([l for l in open(os.path.join(levelcfg.CONTENT, 'grammar-outline.txt'), encoding='utf-8') if l.strip()])
    missing = [p for p in range(1, NP + 1) if p not in covered]
    print('wrote %s: %d lessons, %d exercises (+%d extra), %d review points (%d with write prompts), outline points covered: %d of %d%s' % (
        out_path, len(lessons), sum(len(l['q']) for l in lessons), sum(len(l['qx']) for l in lessons), len(points), sum(1 for p_ in points if p_['write']), len(covered), NP, (' (missing %s)' % missing) if missing else ''))
    if missing:
        sys.exit(1)

if __name__ == '__main__':
    main()
