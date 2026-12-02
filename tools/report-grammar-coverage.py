#!/usr/bin/env python3
"""Which grammar points the Path's speaking scenes and listening passages use (GR2), level by level.

    python3 tools/report-grammar-coverage.py [--pending] [--list]   # --list prints every point with where it is found

A point counts as covered when a scene or passage of its own level uses it. Missing points are printed at the end.
"""
import collections, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from grammar_spots import Spotter, corpus, points

pending, listing = '--pending' in sys.argv, '--list' in sys.argv
sp = Spotter()
P = points()
found = collections.defaultdict(list)      # point -> [(item id, kind, sentence)]
for it in corpus(pending=pending):
    if it['kind'] == 's' and it.get('bad'):
        pass
    for zh, where in it['lines']:
        for pid, spans in sp.find(zh):
            found[(pid, it['level'])].append((it['kind'], it['id'], zh))
missing = []
for lv in range(1, 6):
    pts = [p for p in P if p['level'] == lv]
    cov = [p for p in pts if found.get((p['id'], lv))]
    print('HSK %d: %d of %d points used in this level\'s scenes and passages' % (lv, len(cov), len(pts)))
    for p in pts:
        hits = found.get((p['id'], lv), [])
        if listing:
            items = sorted(set('%s:%s' % (k, i) for k, i, _ in hits))
            print('  %-7s %-40s %3d  %s' % (p['id'], p['title'][:40], len(hits), ' '.join(items[:6])))
        if not hits:
            missing.append(p)
print('\nMissing (%d):' % len(missing))
for p in missing:
    print('  %s\t%s' % (p['id'], p['title']))
