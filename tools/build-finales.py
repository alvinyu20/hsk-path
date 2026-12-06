#!/usr/bin/env python3
"""Builds data/finales.js (window.SHANLU_FINALES) from content/finales.tsv: P1, the chapter finale at the end of each Path unit and its
can-do stamp.

Each line: unit id, glyph, can-do, situation, goal 1, goal 2, goal 3 (tab-separated; lines starting with # are comments).
Everything but the glyph is English (a goal may name a pattern word in brackets, such as (把)): Mingming's Chinese is made live by the AI chat, at the learner's level.
Checked: every unit of data/path.js has exactly one line and every line names a unit; the glyph is one character that appears in a word of
the unit's level or below (the site's own lists); the can-do starts with "I can" and has at most 38 characters; three goals.

Run: python3 tools/build-finales.py [--check]   (--check: build in memory and compare with data/finales.js; exit 1 if it differs)"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import levelcfg

ROOT = levelcfg.ROOT
SRC = os.path.join(levelcfg.C, 'finales.tsv')
OUT = os.path.join(ROOT, 'data', 'finales.js')
errors = []

units = re.findall(r'"id":"(h(\d)u\d+)","title"', open(os.path.join(ROOT, 'data', 'path.js'), encoding='utf-8').read())
unit_lv = {u: int(lv) for u, lv in units}
chars = {}
for n in range(1, 6):
    chars[n] = set(''.join(levelcfg.read_list(n)))
    if n > 1:
        chars[n] |= chars[n - 1]

out = {}
for i, line in enumerate(open(SRC, encoding='utf-8'), 1):
    line = line.rstrip('\n')
    if not line.strip() or line.startswith('#'):
        continue
    f = line.split('\t')
    if len(f) != 7:
        errors.append('line %d: %d fields, want 7' % (i, len(f)))
        continue
    uid, glyph, can, sit, g1, g2, g3 = [x.strip() for x in f]
    if uid not in unit_lv:
        errors.append('line %d: no Path unit %s' % (i, uid)); continue
    if uid in out:
        errors.append('line %d: %s twice' % (i, uid)); continue
    lv = unit_lv[uid]
    if len(glyph) != 1 or glyph not in chars[lv]:
        errors.append('%s: glyph %s is not a character of an HSK %d-or-below word' % (uid, glyph, lv))
    if not can.startswith('I can ') or len(can) > 38:
        errors.append('%s: can-do "%s" must start with "I can" and have at most 38 characters' % (uid, can))
    if re.search(r'[一-鿿]', sit + can):
        errors.append('%s: keep the situation and can-do in English' % uid)
    bad = [c for c in re.findall(r'[一-鿿]', g1 + g2 + g3) if c not in chars[lv]]
    if bad:
        errors.append('%s: a goal names %s, which is above HSK %d' % (uid, ''.join(bad), lv))
    if not all([sit, g1, g2, g3]):
        errors.append('%s: empty field' % uid)
    out[uid] = {'g': glyph, 'can': can, 'sit': sit, 'goals': [g1, g2, g3]}
missing = [u for u in unit_lv if u not in out]
if missing:
    errors.append('units without a finale: ' + ' '.join(missing))
if errors:
    print('\n'.join(errors))
    sys.exit(1)

ordered = {u: out[u] for u, _ in units}
js = ('// Built by tools/build-finales.py from content/finales.tsv. Do not edit by hand.\n'
      'window.SHANLU_FINALES = ' + json.dumps(ordered, ensure_ascii=False, separators=(',', ':')) + ';\n')
if '--check' in sys.argv:
    old = open(OUT, encoding='utf-8').read() if os.path.exists(OUT) else ''
    if old != js:
        print('data/finales.js is out of date: run python3 tools/build-finales.py')
        sys.exit(1)
    print('finales: %d units, up to date' % len(ordered))
else:
    open(OUT, 'w', encoding='utf-8').write(js)
    print('finales: %d units written' % len(ordered))
