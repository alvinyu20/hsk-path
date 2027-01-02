"""Finds the grammar points in a Chinese sentence (GR2), with the patterns in content/grammar-spots.tsv.

    from grammar_spots import Spotter
    sp = Spotter()
    sp.find('我把门关上了。')        # -> [('g3-1', [(1, 2)]), ('g1-le2', [(5, 6)]), ...]

Also reads what the Path's speaking scenes and listening passages say (corpus), so the coverage report and the data builder share it.
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
C = os.path.join(ROOT, 'content')
sys.path.insert(0, HERE)

GAP = 14                      # the most characters between two pieces of one pattern
BREAK = re.compile('[。！？!?；;]')
LEVEL_DIR = {1: C, 2: os.path.join(C, 'l2'), 3: os.path.join(C, 'l3'), 4: os.path.join(C, 'l4'), 5: os.path.join(C, 'l5'), 6: os.path.join(C, 'l6')}


def points():
    """Every grammar point, in level order: id, level, title and the lessons that teach it."""
    out = []
    for lv in sorted(LEVEL_DIR):
        for p in json.load(open(os.path.join(LEVEL_DIR[lv], 'gpoints.json'), encoding='utf-8')):
            out.append(dict(id=p['id'], level=lv, title=p['title'], lessons=list(p['src'])))
    return out


def _top_bar(x):
    depth, cls = 0, False
    for i, c in enumerate(x):
        if i and x[i - 1] == '\\':
            continue
        if c == '[':
            cls = True
        elif c == ']':
            cls = False
        elif not cls and c == '(':
            depth += 1
        elif not cls and c == ')':
            depth -= 1
        elif not cls and depth == 0 and c == '|':
            return True
    return False


def load_patterns():
    pats = {}
    for line in open(os.path.join(C, 'grammar-spots.tsv'), encoding='utf-8'):
        line = line.rstrip('\n')
        if not line or line.startswith('#'):
            continue
        pid, pat = line.split('\t')[:2]
        pieces = []
        if '…' in pat and _top_bar(pat):
            raise SystemExit('grammar-spots.tsv: %s: a | outside brackets in a pattern with … (write each choice on its own line): %s' % (pid, pat))
        for raw in pat.split('…'):
            loose = raw.startswith('~') or '|~' in raw     # a ~ on any alternative makes the whole piece loose
            pieces.append((re.compile(re.sub(r'(^|\|)~', r'\1', raw)), loose))
        pats.setdefault(pid, []).append(pieces)
    return pats


class Spotter:
    def __init__(self):
        os.environ.setdefault('LEVEL', '6')     # cut with every word up to HSK 6, the same for all levels
        from pinyin_engine import Engine
        import levelcfg
        self.eng = Engine(levelcfg.known())
        self.pats = load_patterns()
        self.order = [p['id'] for p in points()]
        missing = [p for p in self.order if p not in self.pats]
        if missing:
            raise SystemExit('grammar-spots.tsv has no pattern for: ' + ', '.join(missing))
        self._cuts = {}

    def cuts(self, s):
        if s not in self._cuts:
            toks = self.eng.tokens(s)
            b, at = {0, len(s)}, 0
            for t in toks:
                i = s.find(t, at)
                if i < 0:
                    continue
                b.add(i); b.add(i + len(t)); at = i + len(t)
            self._cuts[s] = b
        return self._cuts[s]

    def _piece(self, s, rx, loose, start, first):
        cuts = None if loose else self.cuts(s)
        for m in rx.finditer(s, start):
            if m.end() == m.start():
                continue
            if not first and (m.start() - start > GAP or BREAK.search(s, start, m.start())):
                return None
            if cuts is not None and (m.start() not in cuts or m.end() not in cuts):
                continue
            return m
        return None

    def find(self, s, only=None):
        """[(point id, [(start, end), ...]), ...] for every point found in s (the spans are the pattern's pieces)."""
        out = []
        for pid in (only or self.order):
            for pieces in self.pats[pid]:
                hit = self._one(s, pieces)
                if hit:
                    out.append((pid, hit))
                    break
        return out

    def _one(self, s, pieces):
        rx0, loose0 = pieces[0]
        cuts = None if loose0 else self.cuts(s)
        for m in rx0.finditer(s):
            if m.end() == m.start() or (cuts is not None and (m.start() not in cuts or m.end() not in cuts)):
                continue
            spans, at, ok = [(m.start(), m.end())], m.end(), True
            for rx, loose in pieces[1:]:
                n = self._piece(s, rx, loose, at, False)
                if not n:
                    ok = False
                    break
                spans.append((n.start(), n.end())); at = n.end()
            if ok:
                return spans
        return None


def corpus(levels=(1, 2, 3, 4, 5, 6), pending=False):
    """The speaking scenes and listening passages: [dict(kind 's'|'l', id, level, title, lines=[(zh, where)])]."""
    out = []
    for lv in levels:
        sp = json.load(open(os.path.join(LEVEL_DIR[lv], 'speaking.json'), encoding='utf-8'))
        for s in sp['scenarios']:
            if s.get('pending') and not pending:
                continue
            lines = []
            for who in ('ai', 'you'):
                for i, x in enumerate(s[who]):
                    lines.append((x['zh'], '%s.%d' % (who, i)))
                    if x.get('alt'):
                        lines.append((x['alt']['zh'], '%s.%d.alt' % (who, i)))
            out.append(dict(kind='s', id=s['id'], level=lv, title=s['title'], bad=s.get('bad'), lines=lines))
    ps = json.load(open(os.path.join(C, 'listening-passages.json'), encoding='utf-8'))
    for p in ps['passages']:
        lv = int(p['level'])
        if lv not in levels or (p.get('pending') and not pending):
            continue
        out.append(dict(kind='l', id=p['id'], level=lv, title=p['title'], lines=[(x['zh'], 'line.%d' % i) for i, x in enumerate(p['lines'])]))
    return out
