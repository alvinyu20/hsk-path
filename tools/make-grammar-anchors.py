#!/usr/bin/env python3
"""Picks one anchor sentence per grammar point (GR1) and writes content/grammar-anchors.tsv (point, Chinese, English).

    python3 tools/make-grammar-anchors.py          # adds the points that have no line yet; lines already there (hand-edited ones too) are kept

The pick: the shortest example of the point's own lesson (5 to 16 characters) in which tools/grammar_spots.py finds the point, an example with
colour parts first; else the shortest Write it model answer of the point in which it is found; else the first model answer.
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from grammar_spots import Spotter, points, LEVEL_DIR, C, ROOT

OUT = os.path.join(C, 'grammar-anchors.tsv')
have = {}
if os.path.exists(OUT):
    for line in open(OUT, encoding='utf-8'):
        if line.strip() and not line.startswith('#'):
            f = line.rstrip('\n').split('\t')
            have[f[0]] = f
sp = Spotter()
data = {}
for lv in range(1, 6):
    src = open(os.path.join(ROOT, 'data', 'hsk%d-grammar.js' % lv), encoding='utf-8').read()
    lessons = json.loads('[' + src[src.index('lessons: [') + 10:src.index('\n],\npoints:')] + ']')
    pts = json.loads(src[src.index('\npoints: ') + 9:src.rindex(' };')])
    data[lv] = ({l['id']: l for l in lessons}, {p['id']: p for p in pts})
rows, picked = [], {'example': 0, 'write': 0, 'first': 0, 'kept': 0}
for p in points():
    if p['id'] in have:
        rows.append(have[p['id']]); picked['kept'] += 1
        continue
    L, PT = data[p['level']]
    pt = PT.get(p['id'], {})
    cands = []
    for lid in p['lessons']:
        for e in (L.get(lid) or {}).get('examples', []):
            n = len(re.sub(r'[，。！？、：；]', '', e['zh']))
            if 5 <= n <= 16 and sp.find(e['zh'], only=[p['id']]):
                cands.append((0 if e.get('parts') else 1, n, e['zh'], e['en']))
    how = 'example'
    if not cands:
        how = 'write'
        for w in pt.get('write', []):
            if sp.find(w['zh'], only=[p['id']]):
                cands.append((0, len(w['zh']), w['zh'], w['en']))
    if not cands and pt.get('write'):
        how = 'first'; w = pt['write'][0]; cands.append((0, 0, w['zh'], w['en']))
    if not cands:
        print('no anchor for', p['id']); continue
    c = sorted(cands)[0]
    picked[how] += 1
    rows.append([p['id'], c[2], c[3]])
with open(OUT, 'w', encoding='utf-8') as f:
    f.write('# One anchor sentence per grammar point (GR1): point id <TAB> Chinese <TAB> English. It comes up in the daily word Review (at most 5 a day),\n')
    f.write('# to rebuild from its coloured tiles or to hear and say back. Picked by tools/make-grammar-anchors.py from the lesson examples and the Write it\n')
    f.write('# model answers (already reviewed sentences); edit by hand freely. tools/build-grammar.py checks that the point is found in it.\n')
    for r in rows:
        f.write('\t'.join(r[:3]) + '\n')
print('wrote %s: %d anchors %s' % (OUT, len(rows), picked))
