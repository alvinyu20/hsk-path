#!/usr/bin/env python3
"""Compare the pinyin the site will show for the HSK 6 words with the readings taken from the official list
(content/hsk6-official-readings.tsv: all single characters and every word with a doubtful reading), then with two other sources
(the dataset's pinyin and pypinyin) for the rest. Usage: audit-official-pinyin-l6.py <complete.json>"""
import os, sys, re, json, unicodedata
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.environ['LEVEL'] = '6'
os.environ['PARTIAL'] = '1'
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import levelcfg
from pinyin_engine import Engine
eng = Engine(levelcfg.known())


def norm(s):
    return re.sub(r"[\s'\-’·]", '', unicodedata.normalize('NFC', s.lower()).replace('u:', 'ü').replace('lüe', 'lüe'))


off = {}
for l in open(os.path.join(ROOT, 'content', 'hsk6-official-readings.tsv'), encoding='utf-8'):
    if '|' in l:
        p = l.split('|')
        off.setdefault(p[1], []).append(p[2])
words = levelcfg.official()
bad = 0
for w in words:
    if w in off and norm(eng.wpy.get(w, '')) not in [norm(x) for x in off[w]]:
        bad += 1
        print('OFFICIAL\t%s\tshown=%s\tofficial=%s' % (w, eng.wpy.get(w), ' / '.join(off[w])))
if len(sys.argv) > 1:
    d = {}
    for w in json.load(open(sys.argv[1], encoding='utf-8')):
        d[w['simplified']] = [f['transcriptions']['pinyin'] for f in w['forms']]
    for w in words:
        if w not in off and w in d and norm(eng.wpy.get(w, '')) not in [norm(x) for x in d[w]]:
            print('dataset\t%s\tshown=%s\tdataset=%s' % (w, eng.wpy.get(w), ' / '.join(d[w])))
    print('not in either:', ' '.join('%s=%s' % (w, eng.wpy.get(w)) for w in words if w not in off and w not in d))
print('words that differ from the official list:', bad, 'of', len([w for w in words if w in off]), 'checked')
