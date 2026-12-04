#!/usr/bin/env python3
"""Grammar in the wild (GR2): where the grammar points show up in the Path's listening passages and speaking scenes.

    python3 tools/build-grammar-spots.py        # writes data/grammar-spots.js (SHANLU_PENDING=1 also takes the items still waiting for review)

window.SHANLU_GSPOTS = {
  l: { passage id: { 'line.3': [[point id, start, end, start, end, ...], ...] } },   # the pieces to underline, as character offsets
  s: { scene id:   { 'ai.0': [...], 'you.2': [...], 'you.2.alt': [...] } },
  at: { 'l:passage id' | 's:scene id': [level, title] },
  seen: { point id: ['l:passage id', ...] },                                         # "Seen in N places" on a lesson (any level from the point's own on)
  pats: { point id: [[piece, piece, ...], ...] }                                     # the patterns themselves (~ dropped), for the AI chat missions (S3)
}
Only the points of the item's own level are underlined (the lower levels' grammar would cover every line: 是, 的, 很). The patterns are content/grammar-spots.tsv (tools/grammar_spots.py).
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from grammar_spots import Spotter, corpus, points, ROOT

PENDING = os.environ.get('SHANLU_PENDING') == '1'
sp = Spotter()
lvl = {p['id']: p['level'] for p in points()}
out = {'l': {}, 's': {}, 'at': {}, 'seen': {}}
n = 0
for it in corpus(pending=PENDING):
    lines = {}
    key = it['kind'] + ':' + it['id']
    for zh, where in it['lines']:
        found = [(pid, spans) for pid, spans in sp.find(zh) if lvl[pid] <= it['level']]
        for pid, spans in found:
            if key not in out['seen'].setdefault(pid, []):
                out['seen'][pid].append(key)
                out['at'][key] = [it['level'], it['title']]
        hits = [[pid] + [x for span in spans for x in span] for pid, spans in found if lvl[pid] == it['level']]
        if hits:
            lines[where] = hits
            n += len(hits)
    if lines:
        out[it['kind']][it['id']] = lines
# S3: the browser checks whether a learner's own sentence in the AI chat uses a mission's grammar point. It has no word cutter, so it matches
# the pieces anywhere (looser than here); the AI's own judgement decides first. tools/test-grammar-spots-js.js checks they compile in JavaScript.
import re as _re
out['pats'] = {pid: [[_re.sub(r'(^|\|)~', r'\1', rx.pattern) for rx, loose in pieces] for pieces in alts] for pid, alts in sp.pats.items()}
with open(os.path.join(ROOT, 'data', 'grammar-spots.js'), 'w', encoding='utf-8') as f:
    f.write('// Built by tools/build-grammar-spots.py from content/grammar-spots.tsv. Do not edit.\n')
    f.write('window.SHANLU_GSPOTS = ' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n')
print('wrote data/grammar-spots.js: %d spots in %d passages and %d scenes; %d points seen' % (n, len(out['l']), len(out['s']), len(out['seen'])))
