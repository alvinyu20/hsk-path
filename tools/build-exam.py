#!/usr/bin/env python3
"""Build data/hsk1-exam.js (the HSK 1 mock exam question bank) from content/exam-1.json.
Pinyin is generated. The bank follows the layout of the official HSK 1 sample papers (4 listening parts and 4 reading parts, 5 questions each);
the app draws one exam of 40 questions from it. Run:  python3 tools/build-exam.py
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pinyin_engine import Engine
import levelcfg

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
C = os.path.join(ROOT, 'content')


def mark_easy(out):
    """Listening questions whose answer is said word for word and whose wrong options are never heard get "ez": 1.
    The exam draws at most 40% of those per sitting (pickMix in app.js), so a sitting has the official sample papers' mix:
    answers to work out (times, places, what someone means) and wrong options said out loud."""
    for part, items in out.items():
        if not part.startswith('L'):
            continue
        for e in items:
            if isinstance(e, dict) and 'say' in e and 'qs' in e:      # HSK 6: one passage, several questions
                text = ''.join(l['zh'] for l in e['say'])
                for q in e['qs']:
                    o = [x['zh'] for x in q['opts']]
                    if o[0] in text and not any(x in text for x in o[1:]):
                        q['ez'] = 1
                continue
            if not (isinstance(e, dict) and 'say' in e and 'q' in e and isinstance(e.get('opts'), list)):
                continue
            text = ''.join(l['zh'] for l in e['say'])
            opts = [o['zh'] if isinstance(o, dict) else o for o in e['opts']]
            if opts[0].rstrip('。') in text and not any(o and o in text for o in opts[1:]):
                e['ez'] = 1
    return out


def die(m):
    sys.exit('build-exam: ' + m)


LV = levelcfg.LEVEL
eng = Engine(levelcfg.known())
if LV in (3, 4, 5, 6):
    # the HSK 3 to HSK 6 banks are kept in three files (listening, reading, writing) so each stays readable
    src = {}
    for part in ('listening', 'reading', 'writing'):
        src.update(json.load(open(os.path.join(levelcfg.CONTENT, 'exam-%d-%s.json' % (LV, part)), encoding='utf-8')))
else:
    src = json.load(open(os.path.join(levelcfg.CONTENT, 'exam-%d.json' % LV), encoding='utf-8'))
# new items (or sets) carry "pending": true until their DeepSeek/Qwen review is applied: they are left out of the bank unless SHANLU_PENDING=1
# (the content checks build with it, so they are checked all the same). After the review, delete "pending" and build.
PENDING_IN = os.environ.get('SHANLU_PENDING') == '1'   # EXAM_OUT: tests build a copy with the pending items elsewhere
N_PENDING = sum(1 for k in src for e in src[k] if isinstance(e, dict) and e.get('pending'))
if not PENDING_IN:
    src = {k: [e for e in v if not (isinstance(e, dict) and e.get('pending'))] for k, v in src.items()}


def py(zh):
    return eng.sentence(zh.replace('___', '＿'))[0] if '___' in zh else eng.sentence(zh)[0]


def say(lines):
    return [dict(s=l['s'], zh=l['zh'], py=py(l['zh']), en=l['en']) for l in lines]


# W3/W4 (free writing, 10 Dec): marked by an AI in the app (gradeWriting in app.js) and counted toward the HSK 4 and HSK 5 pass when an AI is set up.
# The pictures must have a drawing in data/exam-art.js; the model answers are checked like any other sentence (dump-sentences.js, check-content.py).
HAN = re.compile(r'[\u4e00-\u9fff]')
ART = None


def art_keys():
    global ART
    if ART is None:
        t = open(os.path.join(ROOT, 'data', 'exam-art.js'), encoding='utf-8').read()
        ART = set(json.loads(t[t.index('{'):t.rindex('}') + 1]).keys())
    return ART


def pic_ok(p):
    if p.replace('\ufe0f', '') not in art_keys():
        die('free writing picture %s has no drawing in data/exam-art.js' % p)
    return p.replace('\ufe0f', '')


def nhan(s):
    return len(HAN.findall(s))


def free_writing(out, lv):
    """HSK 4: W3 a picture and a given word (one sentence), W4 an essay of at least 80 characters.
    HSK 5: W3 four pictures (a story of about 100 characters), W4 an essay of 150 characters or more."""
    out['W3'], out['W4'] = [], []
    for e in src.get('W3', []):
        if lv == 4:
            if e['word'] not in e['model']:
                die('W3 model answer must use the given word %s: %s' % (e['word'], e['model']))
            if not 8 <= nhan(e['model']) <= 30:
                die('W3 model answer should be one sentence of 8 to 30 characters: ' + e['model'])
            out['W3'].append(dict(pic=pic_ok(e['pic']), cap=e['cap'], word=e['word'], wpy=eng.word_py(e['word']), model=e['model'], py=py(e['model']), en=e['en']))
        else:
            if len(e['pics']) != 4:
                die('W3 needs four pictures: ' + e['model'][:20])
            if not 80 <= nhan(e['model']) <= 130:
                die('W3 model story should be 80 to 130 characters (%d): %s' % (nhan(e['model']), e['model'][:20]))
            out['W3'].append(dict(pics=[[pic_ok(a), b] for a, b in e['pics']], model=e['model'], py=py(e['model']), en=e['en']))
    least = 80 if lv == 4 else 150
    for e in src.get('W4', []):
        if nhan(e['model']) < least:
            die('W4 model essay needs at least %d characters (%d): %s' % (least, nhan(e['model']), e['zh']))
        out['W4'].append(dict(zh=e['zh'], py=py(e['zh']), en=e['en'], task=e['task'], tpy=py(e['task']), task_en=e['task_en'], model=e['model'], mpy=py(e['model']), model_en=e['model_en']))
    if (out['W3'] or out['W4']) and (len(out['W3']) < (10 if lv == 4 else 6) or len(out['W4']) < 6):
        die('free writing needs at least %d W3 items and 6 W4 topics (or none of either)' % (10 if lv == 4 else 6))
    return dict(minutes=30 if lv == 4 else 40, min=least, story=80 if lv == 5 else 0) if out['W3'] else None


def free_writing_l6(out):
    """HSK 6: W3 a practical text (a letter, a notice; 150 characters or more), W4 an essay (300 or more)."""
    for part, least in (('W3', 150), ('W4', 300)):
        out[part] = []
        for e in src.get(part, []):
            if nhan(e['model']) < least:
                die('%s model answer needs at least %d characters (%d): %s' % (part, least, nhan(e['model']), e['zh']))
            out[part].append(dict(zh=e['zh'], py=py(e['zh']), en=e['en'], task=e['task'], tpy=py(e['task']), task_en=e['task_en'], model=e['model'], mpy=py(e['model']), model_en=e['model_en']))
    if len(out['W3']) < 6 or len(out['W4']) < 6:
        die('free writing needs at least 6 W3 tasks and 6 W4 topics')
    return dict(minutes=55, min=300, prac=150)


def build_l1():
    out = {}
    # L1 / R1: picture + phrase, true or false
    for part in ('L1', 'R1'):
        items = []
        for pic, zh, en, ok in src[part]:
            items.append(dict(pic=pic, zh=zh, py=py(zh), en=en, ok=bool(ok)))
        if sum(1 for i in items if i['ok']) < 5 or sum(1 for i in items if not i['ok']) < 5:
            die(part + ' needs at least 5 true and 5 false items')
        out[part] = items
    # L2: sentence, three pictures (first is the answer)
    out['L2'] = []
    for zh, en, opts in src['L2']:
        if len(opts) != 3 or len(set(opts)) != 3:
            die('L2 needs 3 different pictures: ' + zh)
        out['L2'].append(dict(zh=zh, py=py(zh), en=en, opts=opts))
    # L3: sets of five dialogues and six pictures
    out['L3'] = []
    for s in src['L3']:
        if len(s['opts']) != 6 or len(set(s['opts'])) != 6 or sorted(i['ans'] for i in s['items']) != [0, 1, 2, 3, 4]:
            die('L3 set must have 6 different pictures and five items answering pictures 0-4 once each')
        out['L3'].append(dict(opts=s['opts'], items=[dict(say=say(i['say']), ans=i['ans']) for i in s['items']]))
    # L4: dialogue, question, three written answers (first is right)
    out['L4'] = []
    for i in src['L4']:
        if len(i['opts']) != 3 or len(set(i['opts'])) != 3:
            die('L4 needs 3 different options: ' + i['q']['zh'])
        out['L4'].append(dict(say=say(i['say']), q=dict(zh=i['q']['zh'], py=py(i['q']['zh']), en=i['q']['en']), opts=[dict(zh=o, py=py(o)) for o in i['opts']]))
    # R2: sentences matched to pictures
    out['R2'] = []
    for s in src['R2']:
        if len(s['opts']) != 6 or len(set(s['opts'])) != 6 or sorted(i['ans'] for i in s['items']) != [0, 1, 2, 3, 4]:
            die('R2 set must have 6 different pictures and five items answering pictures 0-4 once each')
        out['R2'].append(dict(opts=s['opts'], items=[dict(zh=i['zh'], py=py(i['zh']), en=i['en'], ans=i['ans']) for i in s['items']]))
    # R3: questions matched to answers
    out['R3'] = []
    for s in src['R3']:
        if len(s['opts']) != 5 or sorted(i['ans'] for i in s['items']) != [0, 1, 2, 3, 4]:
            die('R3 set must have 5 answers matched once each')
        out['R3'].append(dict(opts=[dict(zh=o, py=py(o), en=s['items'][k]['aen']) for k, o in enumerate(s['opts'])],
                              items=[dict(zh=i['zh'], py=py(i['zh']), en=i['en'], ans=i['ans']) for i in s['items']]))
    # R4: sentence completion with five words
    out['R4'] = []
    for s in src['R4']:
        if len(s['opts']) != 5 or sorted(i['ans'] for i in s['items']) != [0, 1, 2, 3, 4]:
            die('R4 set must use each of the five words once')
        items = []
        for i in s['items']:
            word = s['opts'][i['ans']]
            if '___' not in i['zh']:
                die('R4 sentence needs a blank: ' + i['zh'])
            items.append(dict(zh=i['zh'], full=i['zh'].replace('___', word), py=py(i['zh'].replace('___', word)), en=i['en'], ans=i['ans']))
        out['R4'].append(dict(opts=[dict(zh=o, py=eng.word_py(o)) for o in s['opts']], items=items))

    meta = dict(listening=dict(questions=20, minutes=15), reading=dict(questions=20, minutes=20))
    with open(os.path.join(ROOT, 'data', 'hsk1-exam.js'), 'w', encoding='utf-8') as f:
        f.write('/* HSK 1 mock exam question bank for Shanlu. GENERATED by tools/build-exam.py from content/exam-1.json. Do not edit by hand.\n')
        f.write(' * Modelled on the official HSK 1 sample papers (4 listening and 4 reading parts, 5 questions each). Pictures are stored as emoji keys and shown as drawings (data/exam-art.js). AI-written, not reviewed by a teacher. */\n')
        f.write('window.HSK1_EXAM = ' + json.dumps(dict(meta=meta, **mark_easy(out)), ensure_ascii=False, indent=1) + ';\n')
    n = len(out['L1']) + len(out['L2']) + sum(len(s['items']) for s in out['L3']) + len(out['L4']) + len(out['R1']) + sum(len(s['items']) for s in out['R2']) + sum(len(s['items']) for s in out['R3']) + sum(len(s['items']) for s in out['R4'])
    print('wrote data/hsk1-exam.js: %d questions in the bank' % n)


def build_l2():
    out = {}
    out['L1'] = []
    for pic, zh, en, ok in src['L1']:
        out['L1'].append(dict(pic=pic, zh=zh, py=py(zh), en=en, ok=bool(ok)))
    if sum(1 for i in out['L1'] if i['ok']) < 6 or sum(1 for i in out['L1'] if not i['ok']) < 6:
        die('L1 needs at least 6 true and 6 false items')
    for part in ('L2', 'R1'):
        out[part] = []
        for st in src[part]:
            if len(st['opts']) != 6 or len(set(st['opts'])) != 6 or sorted(i['ans'] for i in st['items']) != [0, 1, 2, 3, 4]:
                die(part + ' set must have 6 different pictures and five items answering pictures 0-4 once each')
            if part == 'L2':
                out[part].append(dict(opts=st['opts'], items=[dict(say=say(i['say']), ans=i['ans']) for i in st['items']]))
            else:
                out[part].append(dict(opts=st['opts'], items=[dict(zh=i['zh'], py=py(i['zh']), en=i['en'], ans=i['ans']) for i in st['items']]))
    for part, nlines in (('L3', 2), ('L4', 4)):
        out[part] = []
        for i in src[part]:
            if len(i['opts']) != 3 or len(set(i['opts'])) != 3 or len(i['say']) != nlines:
                die('%s needs %d lines and 3 different options: %s' % (part, nlines, i['q']['zh']))
            out[part].append(dict(say=say(i['say']), q=dict(zh=i['q']['zh'], py=py(i['q']['zh']), en=i['q']['en']), opts=[dict(zh=o, py=py(o)) for o in i['opts']]))
    out['R2'] = []
    for st in src['R2']:
        if len(st['opts']) != 6 or len(set(st['opts'])) != 6 or sorted(i['ans'] for i in st['items']) != [0, 1, 2, 3, 4]:
            die('R2 set must have 6 words and five blanks, each with a different answer')
        items = []
        for i in st['items']:
            word = st['opts'][i['ans']]
            if i['zh'].count('___') != 1:
                die('R2 sentence needs exactly one blank: ' + i['zh'])
            full = i['zh'].replace('___', word)
            items.append(dict(zh=i['zh'], full=full, py=py(full), en=i['en'], ans=i['ans']))
        out['R2'].append(dict(opts=[dict(zh=o, py=eng.word_py(o)) for o in st['opts']], items=items))
    out['R3'] = []
    for a, b, aen, ben, same in src['R3']:
        out['R3'].append(dict(a=dict(zh=a, py=py(a), en=aen), b=dict(zh=b, py=py(b), en=ben), same=bool(same)))
    if sum(1 for i in out['R3'] if i['same']) < 4 or sum(1 for i in out['R3'] if not i['same']) < 4:
        die('R3 needs at least 4 pairs of each kind')
    out['R4'] = []
    for st in src['R4']:
        if len(st['opts']) != 5 or sorted(i['ans'] for i in st['items']) != [0, 1, 2, 3, 4]:
            die('R4 set must match five answers once each')
        out['R4'].append(dict(opts=[dict(zh=o, py=py(o), en=st['items'][k]['aen']) for k, o in enumerate(st['opts'])],
                              items=[dict(zh=i['zh'], py=py(i['zh']), en=i['en'], ans=i['ans']) for i in st['items']]))
    meta = dict(listening=dict(questions=35, minutes=25), reading=dict(questions=25, minutes=22))
    n = len(out['L1']) + sum(len(x['items']) for x in out['L2']) + len(out['L3']) + len(out['L4']) + sum(len(x['items']) for x in out['R1']) + sum(len(x['items']) for x in out['R2']) + len(out['R3']) + sum(len(x['items']) for x in out['R4'])
    with open(os.environ.get('EXAM_OUT') or levelcfg.data_path('exam'), 'w', encoding='utf-8') as f:
        f.write('/* HSK 2 mock exam question bank for Shanlu. GENERATED by tools/build-exam.py from content/l2/exam-2.json. Do not edit by hand.\n')
        f.write(' * Modelled on the HSK 2 sample papers of the 2012 (HSK 2.0) test: listening 10 + 10 + 10 + 5, reading 5 + 5 + 5 + 10. The layout of the 2025 test was not available to me. Pictures are stored as emoji keys and shown as drawings (data/exam-art.js). AI-written, not reviewed by a teacher. */\n')
        f.write('window.HSK2_EXAM = ' + json.dumps(dict(meta=meta, **mark_easy(out)), ensure_ascii=False, indent=1) + ';\n')
    print('wrote data/hsk2-exam.js: %d questions in the bank' % n)


def build_l3():
    from pypinyin import lazy_pinyin, Style
    out = {}
    # L1: five two-line dialogues for each set of six pictures (as at HSK 2)
    out['L1'] = []
    for st in src['L1']:
        if len(st['opts']) != 6 or len(set(st['opts'])) != 6 or sorted(i['ans'] for i in st['items']) != [0, 1, 2, 3, 4]:
            die('L1 set must have 6 different pictures and five items answering pictures 0-4 once each')
        for i in st['items']:
            if len(i['say']) != 2:
                die('L1 dialogues have two lines: ' + i['say'][0]['zh'])
        out['L1'].append(dict(opts=st['opts'], items=[dict(say=say(i['say']), ans=i['ans']) for i in st['items']]))
    # L2: a short passage and a printed sentence: does the sentence match what was said?
    out['L2'] = []
    for e in src['L2']:
        out['L2'].append(dict(say=say(e['say']), st=dict(zh=e['st'][0], py=py(e['st'][0]), en=e['st'][1]), ok=bool(e['ok'])))
    if sum(1 for e in out['L2'] if e['ok']) < 10 or sum(1 for e in out['L2'] if not e['ok']) < 10:
        die('L2 needs at least 10 true and 10 false items')
    for part, nlines, least in (('L3', 2, 20), ('L4', 4, 14)):
        out[part] = []
        for i in src[part]:
            if len(i['opts']) != 3 or len(set(i['opts'])) != 3 or len(i['say']) != nlines:
                die('%s needs %d lines and 3 different options: %s' % (part, nlines, i['q']['zh']))
            out[part].append(dict(say=say(i['say']), q=dict(zh=i['q']['zh'], py=py(i['q']['zh']), en=i['q']['en']), opts=[dict(zh=o, py=py(o)) for o in i['opts']]))
        if len(out[part]) < least:
            die('%s needs at least %d items' % (part, least))
    # R1: five sentences, six possible replies (one is not used)
    out['R1'] = []
    for st in src['R1']:
        if len(st['opts']) != 6 or len(set(st['opts'])) != 6 or len(st['oen']) != 6 or len(set(i['ans'] for i in st['items'])) != 5 or len(st['items']) != 5:
            die('R1 set must have 6 different replies (with English) and five sentences, each with a different reply')
        out['R1'].append(dict(opts=[dict(zh=o, py=py(o), en=st['oen'][k]) for k, o in enumerate(st['opts'])],
                              items=[dict(zh=i['zh'], py=py(i['zh']), en=i['en'], ans=i['ans']) for i in st['items']]))
    # R2: six words, five blanks (one word is not used)
    out['R2'] = []
    for st in src['R2']:
        if len(st['opts']) != 6 or len(set(st['opts'])) != 6 or len(st['items']) != 5 or len(set(i['ans'] for i in st['items'])) != 5:
            die('R2 set must have 6 words and five blanks, each with a different answer')
        items = []
        for i in st['items']:
            if i['zh'].count('___') != 1:
                die('R2 sentence needs exactly one blank: ' + i['zh'])
            full = i['zh'].replace('___', st['opts'][i['ans']])
            items.append(dict(zh=i['zh'], full=full, py=py(full), en=i['en'], ans=i['ans']))
        out['R2'].append(dict(opts=[dict(zh=o, py=eng.word_py(o)) for o in st['opts']], items=items))
    # R3: a short passage, a question and three answers (the first is right)
    out['R3'] = []
    for e in src['R3']:
        if len(e['opts']) != 3 or len(set(e['opts'])) != 3:
            die('R3 needs 3 different options: ' + e['q']['zh'])
        out['R3'].append(dict(zh=e['zh'], py=py(e['zh']), en=e['en'], q=dict(zh=e['q']['zh'], py=py(e['q']['zh']), en=e['q']['en']), opts=[dict(zh=o, py=py(o)) for o in e['opts']]))
    # W1: put the words in order (practice, typed or tapped)
    out['W1'] = []
    for e in src['W1']:
        main = ''.join(e['words'])
        alts = [''.join(a) for a in e.get('alts', [])]
        for a in e.get('alts', []):
            if sorted(a) != sorted(e['words']):
                die('W1 alternative must use the same words: ' + main)
        if len(e['words']) < 4 or main in alts:
            die('W1 needs at least 4 words and a different order for each alternative: ' + main)
        out['W1'].append(dict(words=e['words'], zh=main, alts=alts, py=py(main), en=e['en']))
    # W2: write the missing character; the pinyin hint comes from pypinyin and must appear in the sentence's own pinyin
    out['W2'] = []
    for e in src['W2']:
        if e['zh'].count('___') != 1 or len(e['ans']) != 1:
            die('W2 needs one blank and a one-character answer: ' + e['zh'])
        full = e['zh'].replace('___', e['ans'])
        hint = lazy_pinyin(e['ans'], style=Style.TONE, v_to_u=True)[0]
        sentence_py = py(full)
        light = lazy_pinyin(e['ans'], style=Style.NORMAL, v_to_u=True)[0]
        if hint.lower() not in sentence_py.lower().replace(' ', '') and re.search(r'(?<![a-zü])' + light + r'(?![a-zü])', sentence_py.lower()):
            hint = light   # the character is light in this word (打算 dǎsuan): the hint follows the sentence
        if hint.lower() not in sentence_py.lower().replace(' ', ''):
            die('W2 pinyin hint %s for %s is not in the sentence pinyin: %s' % (hint, e['ans'], sentence_py))
        out['W2'].append(dict(zh=e['zh'], full=full, ans=e['ans'], hint=hint, py=sentence_py, en=e['en']))
    meta = dict(listening=dict(questions=40, minutes=35), reading=dict(questions=30, minutes=30), writing=dict(questions=10, minutes=15))
    n = sum(len(x['items']) for x in out['L1']) + len(out['L2']) + len(out['L3']) + len(out['L4']) + sum(len(x['items']) for x in out['R1']) + sum(len(x['items']) for x in out['R2']) + len(out['R3']) + len(out['W1']) + len(out['W2'])
    with open(os.environ.get('EXAM_OUT') or levelcfg.data_path('exam'), 'w', encoding='utf-8') as f:
        f.write('/* HSK 3 mock exam question bank for Shanlu. GENERATED by tools/build-exam.py from content/l3/exam-3-*.json. Do not edit by hand.\n')
        f.write(' * Modelled on the HSK 3 sample papers of the 2012 (HSK 2.0) test: listening 10 + 10 + 10 + 10, reading 10 + 10 + 10, writing 5 + 5. The layout of the 2025 test was not available to me. Pictures are stored as emoji keys and shown as drawings (data/exam-art.js). AI-written, not reviewed by a teacher. */\n')
        f.write('window.HSK3_EXAM = ' + json.dumps(dict(meta=meta, **mark_easy(out)), ensure_ascii=False, indent=1) + ';\n')
    print('wrote data/hsk3-exam.js: %d questions in the bank%s' % (n, (' (%d pending items %s)' % (N_PENDING, 'built in' if PENDING_IN else 'left out')) if N_PENDING else ''))


def build_l4():
    from pypinyin import lazy_pinyin, Style
    out = {}
    # L1: a short passage and a printed sentence: does the sentence match what was said?
    out['L1'] = []
    for e in src['L1']:
        out['L1'].append(dict(say=say(e['say']), st=dict(zh=e['st'][0], py=py(e['st'][0]), en=e['st'][1]), ok=bool(e['ok'])))
    if sum(1 for e in out['L1'] if e['ok']) < 8 or sum(1 for e in out['L1'] if not e['ok']) < 8:
        die('L1 needs at least 8 true and 8 false items')
    # L2: a two-line conversation, a question and four answers (the first is right); L3: a longer conversation or a short passage
    for part, nlines, least in (('L2', (2,), 15), ('L3', (1, 2, 3, 4), 20)):
        out[part] = []
        for i in src[part]:
            if len(i['opts']) != 4 or len(set(i['opts'])) != 4 or len(i['say']) not in nlines:
                die('%s needs %s lines and 4 different options: %s' % (part, nlines, i['q']['zh']))
            out[part].append(dict(say=say(i['say']), q=dict(zh=i['q']['zh'], py=py(i['q']['zh']), en=i['q']['en']), opts=[dict(zh=o, py=py(o)) for o in i['opts']]))
        if len(out[part]) < least:
            die('%s needs at least %d items' % (part, least))
    # R1: six words, five blanks (one word is not used)
    out['R1'] = []
    for st in src['R1']:
        if len(st['opts']) != 6 or len(set(st['opts'])) != 6 or len(st['items']) != 5 or len(set(i['ans'] for i in st['items'])) != 5:
            die('R1 set must have 6 words and five blanks, each with a different answer')
        items = []
        for i in st['items']:
            if i['zh'].count('___') != 1:
                die('R1 sentence needs exactly one blank: ' + i['zh'])
            full = i['zh'].replace('___', st['opts'][i['ans']])
            items.append(dict(zh=i['zh'], full=full, py=py(full), en=i['en'], ans=i['ans']))
        out['R1'].append(dict(opts=[dict(zh=o, py=eng.word_py(o)) for o in st['opts']], items=items))
    # R2: three pieces of a text to put in order (tapped, like the HSK 3 word-order practice)
    out['R2'] = []
    for e in src['R2']:
        main = ''.join(e['words'])
        if len(e['words']) != 3 or len(set(e['words'])) != 3:
            die('R2 needs three different pieces: ' + main)
        out['R2'].append(dict(words=e['words'], zh=main, alts=[], py=py(main), en=e['en']))
    # R3: a passage, a question and four answers (the first is right)
    out['R3'] = []
    for e in src['R3']:
        if len(e['opts']) != 4 or len(set(e['opts'])) != 4:
            die('R3 needs 4 different options: ' + e['q']['zh'])
        out['R3'].append(dict(zh=e['zh'], py=py(e['zh']), en=e['en'], q=dict(zh=e['q']['zh'], py=py(e['q']['zh']), en=e['q']['en']), opts=[dict(zh=o, py=py(o)) for o in e['opts']]))
    if len(out['R3']) < 20:
        die('R3 needs at least 20 items')
    # W1: put the words in order (practice, typed or tapped)
    out['W1'] = []
    for e in src['W1']:
        main = ''.join(e['words'])
        alts = [''.join(a) for a in e.get('alts', [])]
        for a in e.get('alts', []):
            if sorted(a) != sorted(e['words']):
                die('W1 alternative must use the same words: ' + main)
        if len(e['words']) < 4 or main in alts:
            die('W1 needs at least 4 words and a different order for each alternative: ' + main)
        out['W1'].append(dict(words=e['words'], zh=main, alts=alts, py=py(main), en=e['en']))
    # W2: write the missing character; the pinyin hint comes from pypinyin and must appear in the sentence's own pinyin
    out['W2'] = []
    for e in src['W2']:
        if e['zh'].count('___') != 1 or len(e['ans']) != 1:
            die('W2 needs one blank and a one-character answer: ' + e['zh'])
        full = e['zh'].replace('___', e['ans'])
        hint = lazy_pinyin(e['ans'], style=Style.TONE, v_to_u=True)[0]
        sentence_py = py(full)
        light = lazy_pinyin(e['ans'], style=Style.NORMAL, v_to_u=True)[0]
        if hint.lower() not in sentence_py.lower().replace(' ', '') and re.search(r'(?<![a-zü])' + light + r'(?![a-zü])', sentence_py.lower()):
            hint = light   # the character is light in this word (打算 dǎsuan): the hint follows the sentence
        if hint.lower() not in sentence_py.lower().replace(' ', ''):
            die('W2 pinyin hint %s for %s is not in the sentence pinyin: %s' % (hint, e['ans'], sentence_py))
        out['W2'].append(dict(zh=e['zh'], full=full, ans=e['ans'], hint=hint, py=sentence_py, en=e['en']))
    meta = dict(listening=dict(questions=45, minutes=35), reading=dict(questions=40, minutes=40), writing=dict(questions=15, minutes=25))
    fw = free_writing(out, 4)
    if fw:
        meta['free'] = fw
    n = len(out['L1']) + len(out['L2']) + len(out['L3']) + sum(len(x['items']) for x in out['R1']) + len(out['R2']) + len(out['R3']) + len(out['W1']) + len(out['W2'])
    with open(os.environ.get('EXAM_OUT') or levelcfg.data_path('exam'), 'w', encoding='utf-8') as f:
        f.write('/* HSK 4 mock exam question bank for Shanlu. GENERATED by tools/build-exam.py from content/l4/exam-4-*.json. Do not edit by hand.\n')
        f.write(' * Modelled on the HSK 4 sample papers of the 2012 (HSK 2.0) test: listening 10 + 15 + 20, reading 10 + 10 + 20, writing 10 + 5. The layout of the 2025 test was not available to me. There are no pictures at this level. AI-written, not reviewed by a teacher. */\n')
        f.write('window.HSK4_EXAM = ' + json.dumps(dict(meta=meta, **mark_easy(out)), ensure_ascii=False, indent=1) + ';\n')
    print('wrote data/hsk4-exam.js: %d questions in the bank%s' % (n, (' (%d pending items %s)' % (N_PENDING, 'built in' if PENDING_IN else 'left out')) if N_PENDING else ''))


def build_l5():
    # PARTIAL=1 lets the bank be built while it is still being written (no minimum sizes, missing parts are empty)
    partial = bool(os.environ.get('PARTIAL'))
    S = lambda k: src.get(k, []) if partial else src[k]
    from pypinyin import lazy_pinyin, Style
    out = {}
    # L1: a short two-line conversation, a question and four answers (the first is right); L2: a longer conversation or a short passage
    for part, nlines, least in (('L1', (2,), 28), ('L2', (1, 2, 3, 4, 5, 6), 32)):
        out[part] = []
        for i in src[part]:
            if len(i['opts']) != 4 or len(set(i['opts'])) != 4 or len(i['say']) not in nlines:
                die('%s needs %s lines and 4 different options: %s' % (part, nlines, i['q']['zh']))
            out[part].append(dict(say=say(i['say']), q=dict(zh=i['q']['zh'], py=py(i['q']['zh']), en=i['q']['en']), opts=[dict(zh=o, py=py(o)) for o in i['opts']]))
        if not partial and len(out[part]) < least:
            die('%s needs at least %d items' % (part, least))
    # R1: a passage with five blanks (___), each blank with four words to choose from (the first is right)
    out['R1'] = []
    for e in S('R1'):
        if e['zh'].count('___') != 5 or len(e['blanks']) != 5:
            die('R1 passage needs five blanks and five lists of words: ' + e['zh'][:20])
        full = e['zh']
        for b in e['blanks']:
            if len(b) != 4 or len(set(b)) != 4:
                die('R1 blank needs 4 different words: ' + str(b))
            full = full.replace('___', b[0], 1)
        out['R1'].append(dict(zh=e['zh'], full=full, py=py(full), en=e['en'], blanks=[[dict(zh=o, py=eng.word_py(o)) for o in b] for b in e['blanks']]))
    if not partial and len(out['R1']) < 6:
        die('R1 needs at least 6 passages')
    # R2: a short text and four statements (the first is the one that agrees with the text)
    out['R2'] = []
    for e in S('R2'):
        if len(e['opts']) != 4 or len(set(e['opts'])) != 4:
            die('R2 needs 4 different statements: ' + e['zh'][:20])
        out['R2'].append(dict(zh=e['zh'], py=py(e['zh']), en=e['en'], opts=[dict(zh=o, py=py(o)) for o in e['opts']]))
    if not partial and len(out['R2']) < 16:
        die('R2 needs at least 16 items')
    # R3: a passage, a question and four answers (the first is right)
    out['R3'] = []
    for e in S('R3'):
        if len(e['opts']) != 4 or len(set(e['opts'])) != 4:
            die('R3 needs 4 different options: ' + e['q']['zh'])
        out['R3'].append(dict(zh=e['zh'], py=py(e['zh']), en=e['en'], q=dict(zh=e['q']['zh'], py=py(e['q']['zh']), en=e['q']['en']), opts=[dict(zh=o, py=py(o)) for o in e['opts']]))
    if not partial and len(out['R3']) < 28:
        die('R3 needs at least 28 items')
    # W1: put the words in order (practice, typed or tapped)
    out['W1'] = []
    for e in S('W1'):
        main = ''.join(e['words'])
        alts = [''.join(a) for a in e.get('alts', [])]
        for a in e.get('alts', []):
            if sorted(a) != sorted(e['words']):
                die('W1 alternative must use the same words: ' + main)
        if len(e['words']) < 4 or main in alts:
            die('W1 needs at least 4 words and a different order for each alternative: ' + main)
        out['W1'].append(dict(words=e['words'], zh=main, alts=alts, py=py(main), en=e['en']))
    if not partial and len(out['W1']) < 16:
        die('W1 needs at least 16 items')
    # W2: write the missing character; the pinyin hint comes from pypinyin and must appear in the sentence's own pinyin
    out['W2'] = []
    for e in S('W2'):
        if e['zh'].count('___') != 1 or len(e['ans']) != 1:
            die('W2 needs one blank and a one-character answer: ' + e['zh'])
        full = e['zh'].replace('___', e['ans'])
        hint = lazy_pinyin(e['ans'], style=Style.TONE, v_to_u=True)[0]
        sentence_py = py(full)
        light = lazy_pinyin(e['ans'], style=Style.NORMAL, v_to_u=True)[0]
        if hint.lower() not in sentence_py.lower().replace(' ', '') and re.search(r'(?<![a-zü])' + light + r'(?![a-zü])', sentence_py.lower()):
            hint = light   # the character is light in this word (打算 dǎsuan): the hint follows the sentence
        if hint.lower() not in sentence_py.lower().replace(' ', ''):
            die('W2 pinyin hint %s for %s is not in the sentence pinyin: %s' % (hint, e['ans'], sentence_py))
        out['W2'].append(dict(zh=e['zh'], full=full, ans=e['ans'], hint=hint, py=sentence_py, en=e['en']))
    if not partial and len(out['W2']) < 10:
        die('W2 needs at least 10 items')
    meta = dict(listening=dict(questions=45, minutes=35), reading=dict(questions=45, minutes=45), writing=dict(questions=15, minutes=30))
    fw = free_writing(out, 5)
    if fw:
        meta['free'] = fw
    n = len(out['L1']) + len(out['L2']) + 5 * len(out['R1']) + len(out['R2']) + len(out['R3']) + len(out['W1']) + len(out['W2'])
    with open(os.environ.get('EXAM_OUT') or levelcfg.data_path('exam'), 'w', encoding='utf-8') as f:
        f.write('/* HSK 5 mock exam question bank for Shanlu. GENERATED by tools/build-exam.py from content/l5/exam-5-*.json. Do not edit by hand.\n')
        f.write(' * Modelled on the HSK 5 sample papers of the 2012 (HSK 2.0) test: listening 20 + 25, reading 15 + 10 + 20, writing practice 10 + 5. The layout of the 2025 test was not available to me. There are no pictures at this level. AI-written, not reviewed by a teacher. */\n')
        f.write('window.HSK5_EXAM = ' + json.dumps(dict(meta=meta, **mark_easy(out)), ensure_ascii=False, indent=1) + ';\n')
    print('wrote data/hsk5-exam.js: %d questions in the bank%s' % (n, (' (%d pending items %s)' % (N_PENDING, 'built in' if PENDING_IN else 'left out')) if N_PENDING else ''))


def build_l6():
    """HSK 6 (HSK 3.0, the level 6 test that starts in 2026): listening 8 + 20 + 12, reading 10 + 10 + 20, writing 2 (both marked by the AI).
    L2, L3 and R3 are sets: one passage with four questions, all asked in the same sitting."""
    out = {}
    def opts4(o, w):
        if len(o) != 4 or len(set(o)) != 4:
            die('%s needs 4 different options: %s' % (w, o))
        return [dict(zh=x, py=py(x)) for x in o]
    def para_py(zh):
        return ' '.join(py(x) for x in zh.split('\n'))
    def qset(e, w):
        if len(e['qs']) != 4:
            die('%s needs 4 questions a set: %s' % (w, e['qs'][0]['q']['zh']))
        return [dict(q=dict(zh=q['q']['zh'], py=py(q['q']['zh']), en=q['q']['en']), opts=opts4(q['opts'], w + ' ' + q['q']['zh'])) for q in e['qs']]
    # L1: a short passage and four statements (the first is the one that agrees with it)
    out['L1'] = [dict(say=say(e['say']), opts=opts4(e['opts'], 'L1')) for e in src['L1']]
    # L2: a longer passage (one voice); L3: an interview (two voices)
    for part, two in (('L2', False), ('L3', True)):
        for e in src[part]:
            if (len(e['say']) >= 6) != two:
                die('%s: %s' % (part, 'an interview needs at least 6 lines' if two else 'a passage is one voice'))
        out[part] = [dict(say=say(e['say']), qs=qset(e, part)) for e in src[part]]
    # R1: a passage with five blanks, four words each (the first is right)
    out['R1'] = []
    for e in src['R1']:
        if e['zh'].count('___') != 5 or len(e['blanks']) != 5:
            die('R1 passage needs five blanks and five lists of words: ' + e['zh'][:20])
        full = e['zh']
        for b in e['blanks']:
            if len(b) != 4 or len(set(b)) != 4:
                die('R1 blank needs 4 different words: ' + str(b))
            full = full.replace('___', b[0], 1)
        out['R1'].append(dict(zh=e['zh'], full=full, py=py(full), en=e['en'], blanks=[[dict(zh=o, py=eng.word_py(o)) for o in b] for b in e['blanks']]))
    # R2: a passage with five numbered gaps and six sentences: the first five fill the gaps in order, the sixth is left over
    out['R2'] = []
    for e in src['R2']:
        if len(e['sents']) != 6 or len(set(e['sents'])) != 6 or any('（%d）___' % (k + 1) not in e['zh'] for k in range(5)):
            die('R2 needs five numbered gaps （1）___ to （5）___ and six sentences: ' + e['zh'][:20])
        full = e['zh']
        for k in range(5):
            full = full.replace('（%d）___' % (k + 1), e['sents'][k])
        out['R2'].append(dict(zh=e['zh'].replace('___', ''), full=full, py=py(full), en=e['en'], sents=[dict(zh=x, py=py(x)) for x in e['sents']]))
    # R3: a long passage and four questions
    out['R3'] = [dict(zh=e['zh'], py=para_py(e['zh']), en=e['en'], qs=qset(e, 'R3')) for e in src['R3']]
    for part, least in (('L1', 16), ('L2', 10), ('L3', 6), ('R1', 4), ('R2', 4), ('R3', 10)):
        if len(out[part]) < least:
            die('%s needs at least %d' % (part, least))
    # W1, W2: typed practice for a learner without an AI (not part of the official test)
    from pypinyin import lazy_pinyin, Style
    out['W1'] = []
    for e in src['W1']:
        main = ''.join(e['words']); alts = [''.join(a) for a in e.get('alts', [])]
        if any(sorted(a) != sorted(e['words']) for a in e.get('alts', [])) or len(e['words']) < 4 or main in alts:
            die('W1: ' + main)
        out['W1'].append(dict(words=e['words'], zh=main, alts=alts, py=py(main), en=e['en']))
    out['W2'] = []
    for e in src['W2']:
        full = e['zh'].replace('___', e['ans']); sp = py(full)
        hint = lazy_pinyin(e['ans'], style=Style.TONE, v_to_u=True)[0]; light = lazy_pinyin(e['ans'], style=Style.NORMAL, v_to_u=True)[0]
        if hint.lower() not in sp.lower().replace(' ', '') and re.search(r'(?<![a-zü])' + light + r'(?![a-zü])', sp.lower()):
            hint = light
        if e['zh'].count('___') != 1 or len(e['ans']) != 1 or hint.lower() not in sp.lower().replace(' ', ''):
            die('W2: %s (%s)' % (e['zh'], sp))
        out['W2'].append(dict(zh=e['zh'], full=full, ans=e['ans'], hint=hint, py=sp, en=e['en']))
    meta = dict(listening=dict(questions=40, minutes=35), reading=dict(questions=40, minutes=50), writing=dict(questions=15, minutes=30), free=free_writing_l6(out))
    n = len(out['L1']) + 4 * (len(out['L2']) + len(out['L3']) + len(out['R3'])) + 5 * (len(out['R1']) + len(out['R2'])) + sum(len(out[k]) for k in ('W1', 'W2', 'W3', 'W4'))
    with open(os.environ.get('EXAM_OUT') or levelcfg.data_path('exam'), 'w', encoding='utf-8') as f:
        f.write('/* HSK 6 mock exam question bank for Shanlu. GENERATED by tools/build-exam.py from content/l6/exam-6-*.json. Do not edit by hand.\n')
        f.write(' * Modelled on the layout of the HSK 3.0 level 6 test: listening 8 + 20 + 12, reading 10 + 10 + 20, writing 2. Every question is new. */\n')
        f.write('window.HSK6_EXAM = ' + json.dumps(dict(meta=meta, **mark_easy(out)), ensure_ascii=False, indent=1) + ';\n')
    print('wrote data/hsk6-exam.js: %d questions in the bank' % n)


if LV == 1:
    build_l1()
elif LV == 2:
    build_l2()
elif LV == 4:
    build_l4()
elif LV == 5:
    build_l5()
elif LV == 6:
    build_l6()
else:
    build_l3()
