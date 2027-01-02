#!/usr/bin/env python3
"""Build data/hsk1-words.js from the hand-written word files in content/.

Authoring files (tab separated):  zh, part of speech, English gloss, example sentence, example English.
Pinyin is NOT typed by hand. It is generated here from pypinyin plus content/pinyin-overrides.tsv (neutral tones,
erhua, words the library gets wrong) and the tone-change rules for 不 and 一. Each sentence is also split into words
using only the HSK 1 list, so the app can build "put the words in order" questions.

Run:  python3 tools/build-words.py
Needs: pip install pypinyin jieba
"""
import glob, json, os, re, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pinyin_engine import Engine
import levelcfg

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
C = os.path.join(ROOT, 'content')

NAMES = ['小明']                       # names allowed in example sentences
PUNCT = '，。？！、：；“”（）…'
P_MAP = {'，': ',', '。': '.', '？': '?', '！': '!', '、': ',', '：': ':', '；': ';', '“': '"', '”': '"', '（': '(', '）': ')', '…': '...'}
NUMBER_PREV = '第月期十二三四五六七八九零'
DIGITS = '二三四五六七八九'
NUM_CHARS = '一二两三四五六七八九十百千零'
PROPER = {'中国', '中国人', '汉语', '中文', '英语', '英文', '北京', '西安', '兰州', '敦煌', '新疆', '唐朝', '小明', '美国', '日本', '西藏'}     # capitalised in pinyin
ATTACH = {'们'}                              # suffix written together with the word before it

TONES = {'ā': 1, 'ē': 1, 'ī': 1, 'ō': 1, 'ū': 1, 'ǖ': 1, 'á': 2, 'é': 2, 'í': 2, 'ó': 2, 'ú': 2, 'ǘ': 2,
         'ǎ': 3, 'ě': 3, 'ǐ': 3, 'ǒ': 3, 'ǔ': 3, 'ǚ': 3, 'à': 4, 'è': 4, 'ì': 4, 'ò': 4, 'ù': 4, 'ǜ': 4}


def tone_of(syl):
    for ch in syl:
        if ch in TONES:
            return TONES[ch]
    return 0


def read_tsv(path):
    rows = []
    with open(path, encoding='utf-8') as f:
        for n, line in enumerate(f, 1):
            line = line.rstrip('\n')
            if not line.strip():
                continue
            rows.append((n, line.split('\t')))
    return rows


# Second readings (E5, 7 Dec 2026): content/readings.tsv holds the cards for a character's second reading on the official lists
# (还 huán, 行 háng …), written 还[huán]. Each becomes its own word, keyed as the character plus a variation selector (U+FE01; a third
# reading of the same character U+FE02), which shows as the plain character but is a different key for progress, sync, Review and audio.
# The app strips the selector wherever text is shown or matched (bareZh in app.js). A first line "# pending" keeps the file off the site
# unless SHANLU_PENDING=1. Every card must be on this level's official .tsv with that reading.
VS = '\ufe01\ufe02\ufe03'
HEAD = re.compile(r'^(.)\[([a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+)\]$')


def readings(L):
    path = os.path.join(C, 'readings.tsv')
    if not os.path.exists(path):
        return [], {}
    lines = open(path, encoding='utf-8').read().split('\n')
    if lines and lines[0].strip() == '# pending' and not os.environ.get('SHANLU_PENDING'):
        return [], {}
    keys, words, extras = {}, [], {}
    for n, line in enumerate(lines, 1):
        if not line.strip() or line.startswith('#'):
            continue
        p = line.split('\t')
        m = HEAD.match(p[1]) if len(p) > 1 else None
        if not m:
            sys.exit('readings.tsv line %d: the headword must be written like 还[huán], got %r' % (n, p[1] if len(p) > 1 else line))
        ch, rd = m.group(1), m.group(2)
        if not keys:                      # keys are given in file order, whatever the level, so they never change (levelcfg.second_readings)
            keys = {(c, r): k for _, k, c, r in levelcfg.second_readings()}
        key = keys[(ch, rd)]
        if int(p[0]) != L:
            continue
        if p[2] == 'ex':
            if len(p) != 5 or ch not in p[3]:
                sys.exit('readings.tsv line %d: an extra example is level, headword, ex, Chinese (with the character), English' % n)
            extras.setdefault(key, []).append((n, key, p[3], p[4]))
        else:
            if len(p) not in (6, 7) or ch not in p[4]:
                sys.exit('readings.tsv line %d: a card is level, headword, pos, English, example (with the character), example English, note' % n)
            words.append(dict(zh=key, ch=ch, rd=rd, pos=p[2], en=p[3], ex_zh=p[4], ex_en=p[5], note=(p[6].strip() if len(p) > 6 else '')))
    on_list = set()
    for f in glob.glob(os.path.join(C, 'hsk%d-official-*.tsv' % L)):
        for line in open(f, encoding='utf-8'):
            if line.startswith('#') or not line.strip():
                continue
            q = line.rstrip('\n').split('\t' if '\t' in line else '|')
            if len(q) > 2:
                on_list.add((q[1], q[2].replace(' ', '')))
    for w in words:
        if (w['ch'], w['rd']) not in on_list:
            sys.exit('readings.tsv: %s %s is not on the HSK %d official list with that reading' % (w['ch'], w['rd'], L))
    return words, extras


def main():
    L = levelcfg.LEVEL
    CC = levelcfg.CONTENT
    official = levelcfg.official()

    words = []
    for path in sorted(glob.glob(os.path.join(CC, 'words-*.tsv'))):
        for n, p in read_tsv(path):
            if len(p) not in (5, 6) or any(not x.strip() for x in p[:5]):
                sys.exit('%s line %d: expected 5 filled columns plus an optional note, got %r' % (os.path.basename(path), n, p))
            words.append(dict(zh=p[0], pos=p[1], en=p[2], ex_zh=p[3], ex_en=p[4], note=(p[5].strip() if len(p) > 5 else '')))

    have = [w['zh'] for w in words]
    missing = [w for w in official if w not in have]
    extra = [w for w in have if w not in official]
    dups = sorted({w for w in have if have.count(w) > 1})
    if os.environ.get('PARTIAL'):
        missing = []          # while content is still being written: check only what is there
    if missing or extra or dups:
        sys.exit('word list does not match the official list for this level: missing=%s extra=%s dups=%s' % (missing, extra, dups))

    rwords, rextras = readings(L)
    # extra example sentences (content/examples-*.tsv: word, Chinese, English)
    extras = {}
    for path in sorted(glob.glob(os.path.join(CC, 'examples-*.tsv'))):
        for n, p in read_tsv(path):
            if p[0].startswith('#'):
                continue
            if len(p) != 3 or any(not x.strip() for x in p):
                sys.exit('%s line %d: expected word, Chinese, English, got %r' % (os.path.basename(path), n, p))
            if p[0] not in have:
                sys.exit('%s line %d: %r is not one of the words of this level' % (os.path.basename(path), n, p[0]))
            if p[0] not in p[1]:
                sys.exit('%s line %d: the sentence %r does not contain the word %r' % (os.path.basename(path), n, p[1], p[0]))
            extras.setdefault(p[0], []).append(p)

    # Fill it: other words a learner may type in a sentence's gap (content/cloze-alts.tsv, shared by all levels; checked by tools/check-cloze-alts.py)
    cloze = {}
    cpath = os.path.join(C, 'cloze-alts.tsv')
    if os.path.exists(cpath):
        for n, p in read_tsv(cpath):
            if p[0].startswith('#'):
                continue
            if len(p) != 5 or any(not x.strip() for x in p) or p[2] not in ('also', 'wrong'):
                sys.exit('cloze-alts.tsv line %d: expected answer, other word, also/wrong, sentence, note, got %r' % (n, p))
            cloze.setdefault((p[0], p[3]), []).append(p)

    words = words + rwords
    for k, rows in rextras.items():
        extras.setdefault(k, []).extend((k, z, e) for _, _, z, e in rows)
    eng = Engine(levelcfg.known())
    def with_cl(word, d):   # {w, py, v, n}: the other word, its pinyin, also/wrong, the teaching note
        rows = cloze.get((word, d['zh']))
        if rows:
            d['cl'] = [dict(w=o, py=eng.word_py(o), v=v, n=note) for _, o, v, _, note in rows]
        return d
    lines = []
    for w in words:
        force = {w['ch']: w['rd']} if w.get('rd') else None   # a second-reading card: its own reading, in its own examples too
        w['py'] = w['rd'] if force else eng.word_py(w['zh'])
        py, toks = eng.sentence(w['ex_zh'], force)
        ex = with_cl(w['zh'], dict(zh=w['ex_zh'], py=py, en=w['ex_en'], toks=toks))
        entry = dict(zh=w['zh'], py=w['py'], pos=w['pos'], en=w['en'], ex=ex)
        if force:
            entry['rd2'] = 1     # a second reading (the app: no Fill it on these, and the reading is the point of the card)
        more = []
        seen = {w['ex_zh']}
        for _, zh, en in extras.get(w['zh'], []):
            if zh in seen:
                continue
            seen.add(zh)
            py2, toks2 = eng.sentence(zh, force)
            more.append(with_cl(w['zh'], dict(zh=zh, py=py2, en=en, toks=toks2)))
        if more:
            entry['more'] = more
        if w['note']:
            entry['note'] = w['note']
        lines.append(json.dumps(entry, ensure_ascii=False))

    out_path = levelcfg.data_path('words')
    with open(out_path, 'w', encoding='utf-8') as f:
        f.write('/* HSK %d words for Shanlu. GENERATED by tools/build-words.py from the word files in content/. Do not edit by hand.\n' % L)
        f.write(' * Word list: the new words of level %d in the November 2025 HSK 3.0 exam syllabus (see content/hsk%d-official-*.txt).\n' % (L, L))
        f.write(' * Status: glosses and example sentences were written and checked by AI (see CONTENT-CHECKS.md). They have NOT been reviewed by a human teacher. */\n')
        f.write('window.HSK%d_WORDS = [\n' % L + ',\n'.join(lines) + '\n];\n')
    print('wrote %s (%d words)' % (out_path, len(lines)))


if __name__ == '__main__':
    main()
