#!/usr/bin/env python3
"""Build data/hsk1-speak.js (practice scripts) and data/hsk1-listen.js (listening clips) from content/speaking.json
and content/listening.json. Pinyin, word splits and dictation keys are generated.
Run:  python3 tools/build-speech.py
"""
import json, os, re, sys, unicodedata
from pypinyin import lazy_pinyin, Style
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pinyin_engine import Engine
import levelcfg

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
C = os.path.join(ROOT, 'content')


def toneless(py):
    s = unicodedata.normalize('NFD', py)
    return re.sub(r"[^a-z]", '', ''.join(c for c in s if not unicodedata.combining(c)).lower())


MARKS = {'\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4}


def tone_pair(zh, py):
    """The tones of a two-character word, read from the pinyin the site shows (so the neutral tones set by hand count).
    Returns [t1, t2] with 1-4 for the four tones and 5 for the light (neutral) tone, or None when it is not clear."""
    letters = []
    for ch in unicodedata.normalize('NFD', py.lower()):
        if ch in MARKS:
            if not letters:
                return None
            letters[-1][1] = MARKS[ch]
        elif unicodedata.combining(ch):
            continue
        elif ch.isalpha():
            letters.append([ch, 0])
    n1 = len(re.sub('[^a-z\u00fc]', '', lazy_pinyin(zh[0], style=Style.NORMAL)[0]))
    n2 = len(re.sub('[^a-z\u00fc]', '', lazy_pinyin(zh[1], style=Style.NORMAL)[0]))
    if n1 + n2 != len(letters) or n1 == 0 or n2 == 0:
        return None
    def tone(seg):
        t = max(x[1] for x in seg)
        return t if t else 5
    t1 = tone(letters[:n1])
    if t1 == 5:
        return None                      # a word that starts with a light syllable cannot be a pair to listen for
    return [t1, tone(letters[n1:])]


def die(m):
    sys.exit('build-speech: ' + m)


def lower_first(py):
    return py[:1].lower() + py[1:]


def main():
    LV = levelcfg.LEVEL
    eng = Engine(levelcfg.known())

    sp = json.load(open(os.path.join(levelcfg.CONTENT, 'speaking.json'), encoding='utf-8'))
    scenarios = []
    ids = [s['id'] for s in sp['scenarios']]
    if len(set(ids)) != len(ids):
        die('two scenarios share an id')
    PENDING_IN = os.environ.get('SHANLU_PENDING') == '1'   # C4: new scenarios and clips carry "pending": true until their review is applied
    import listen_more   # Play a Part (2 Dec): questions at the end about what Mingming said (content/speak-more/hskN.txt)
    q_pend, q_more, q_probs = listen_more.read('speak', LV)
    if q_probs: die('\n'.join(q_probs))
    q_in = listen_more.included(q_pend)
    for k in q_more:
        if k not in ids: die('speak-more: no scenario ' + k)
    for s in sp['scenarios']:
        if len(s['ai']) != len(s['you']) + 1:
            die('scenario %s: needs one more speaker line than your lines' % s['id'])
        if len(s['goals']) != len(s['you']):
            die('scenario %s: one goal per line of yours' % s['id'])
        # A choice (E3): a line of yours can have "alt", a second thing you could say; then Mingming's next line has "alt" too, her
        # answer to it. After that the conversation goes on the same way. Mingming's other lines never have "alt".
        for k, y in enumerate(s['you']):
            if bool(y.get('alt')) != bool(s['ai'][k + 1].get('alt')):
                die('scenario %s: your line %d and the reply after it must both have "alt" or neither' % (s['id'], k + 1))
        if s['ai'][0].get('alt'):
            die('scenario %s: the opening line cannot have "alt"' % s['id'])
        # a "bad day" version of another scenario of this level (things go wrong); it is reached from that scenario, not listed on its own
        if s.get('bad') and (s['bad'] not in ids or next(x for x in sp['scenarios'] if x['id'] == s['bad']).get('bad')):
            die('scenario %s: "bad" must name an ordinary scenario of this level' % s['id'])
        def line(l):
            out = dict(zh=l['zh'], py=eng.sentence(l['zh'])[0], en=l['en'])
            if l.get('alt'):
                out['alt'] = dict(zh=l['alt']['zh'], py=eng.sentence(l['alt']['zh'])[0], en=l['alt']['en'])
            return out
        def conv(lines):
            return [line(l) for l in lines]
        words = [dict(zh=w, py=lower_first(eng.sentence(w)[0])) for w in s['words']]
        sc = dict(id=s['id'], glyph=s['glyph'], title=s['title'], sub=s['sub'], goals=s['goals'], words=words, ai=conv(s['ai']), you=conv(s['you']))
        qs = []
        if os.path.exists(os.path.join(levelcfg.ROOT, 'content', 'speak-more', 'hsk%d.txt' % LV)):
            m = q_more.get(s['id'])
            if not m or not 2 <= len(m['qs']) <= 4:
                die('scenario %s: needs 2 to 4 Q lines in content/speak-more/hsk%d.txt' % (s['id'], LV))
            for j, q in enumerate(m['qs']):
                if len(q['line']) < 1 or not all(0 <= x < len(s['ai']) for x in q['line']) or any(s['ai'][x].get('alt') for x in q['line']):
                    die('scenario %s Q%d: line must point at Mingming\'s lines (not one with "alt")' % (s['id'], j + 1))
                if len(set(q['opts'])) != 4: die('scenario %s Q%d: 4 different options' % (s['id'], j + 1))
                qs.append(dict(zh=q['zh'], py=eng.sentence(q['zh'])[0], en=q['en'], opts=[dict(zh=o, py=eng.sentence(o)[0]) for o in q['opts']], line=q['line']))
        if qs and q_in:
            sc['qs'] = qs
        for k in ('bad', 'scene'):   # scene: the id of the backdrop to borrow (data/speak-scenes.js) when the scenario has none of its own
            if s.get(k):
                sc[k] = s[k]
        if s.get('pending') and not PENDING_IN:
            continue   # checked above, left off the site until reviewed
        scenarios.append(sc)
    phrases = [dict(zh=p['zh'], py=eng.sentence(p['zh'])[0], en=p['en']) for p in sp['phrases']]

    li = json.load(open(os.path.join(levelcfg.CONTENT, 'listening.json'), encoding='utf-8'))
    clips = []
    for c in li['clips']:
        if c.get('pending') and not PENDING_IN:
            continue
        py, toks = eng.sentence(c['zh'])
        def reading(t):
            # a word with several readings ("guo / guò") shows the one this sentence uses
            alts = eng.word_py(t).split(' / ')
            return next((a for a in alts if a in py.lower()), alts[0])
        words = [dict(zh=t, py=reading(t), key=toneless(reading(t))) for t in toks]
        clips.append(dict(zh=c['zh'], py=py, en=c['en'], words=words, notes=c.get('notes', [])))
    tones = li['tones']

    # two-syllable words for the tone-pair trainer: every two-character word of this level and the levels before it
    # (not words with 不 or 一, whose tone changes, nor 儿 words)
    pairs = []
    for z in levelcfg.known():
        if len(z) != 2 or re.search('[\u4e0d\u4e00\u513f]', z):
            continue
        py = eng.word_py(z)
        if not py or '/' in py or ' ' in py:
            continue
        t = tone_pair(z, py)
        if t:
            pairs.append(dict(zh=z, t=t))

    print('tone pairs: %d two-syllable words' % len(pairs))
    with open(levelcfg.data_path('speak'), 'w', encoding='utf-8') as f:
        f.write('/* HSK %d speaking practice scripts for Shanlu. GENERATED by tools/build-speech.py from the speaking.json of this level. Do not edit by hand.\n' % LV)
        f.write(' * These are fixed scripts you say out loud yourself. There is no speech recognition or feedback yet. AI-written, not reviewed by a human teacher. */\n')
        f.write('window.HSK%d_SPEAK = ' % LV + json.dumps(dict(scenarios=scenarios, phrases=phrases), ensure_ascii=False, indent=1) + ';\n')
    with open(levelcfg.data_path('listen'), 'w', encoding='utf-8') as f:
        f.write('/* HSK %d listening clips for Shanlu. GENERATED by tools/build-speech.py from the listening.json of this level. Do not edit by hand.\n' % LV)
        f.write(' * Clips are read aloud by the browser\'s own voice. The "what to listen for" notes are AI-written and not reviewed by a human teacher. */\n')
        f.write('window.HSK%d_LISTEN = ' % LV + json.dumps(dict(clips=clips, tones=tones, pairs=pairs), ensure_ascii=False, indent=1) + ';\n')
    print('wrote data/hsk%d-speak.js (%d scenarios) and data/hsk%d-listen.js (%d clips)' % (LV, len(scenarios), LV, len(clips)))


if __name__ == '__main__':
    main()
