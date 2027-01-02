"""Which HSK level a build or check is for. Set LEVEL=2, LEVEL=3, LEVEL=4, LEVEL=5 or LEVEL=6 in the environment (default 1).

Level 1 content lives in content/; level 2 content in content/l2/; level 3 content in content/l3/; level 4 content in content/l4/; level 5 content in content/l5/; level 6 content in content/l6/.
Data files are data/hsk1-*.js ... data/hsk6-*.js.
Sentences of level N may use the words of every level up to N, so the pinyin engine is given the lists of all of them.
"""
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
C = os.path.join(ROOT, 'content')
LEVEL = int(os.environ.get('LEVEL', '1'))
CONTENT = C if LEVEL == 1 else os.path.join(C, 'l%d' % LEVEL)
OFFICIAL_FILES = {1: 'hsk1-official-300.txt', 2: 'hsk2-official-197.txt', 3: 'hsk3-official-491.txt', 4: 'hsk4-official-990.txt', 5: 'hsk5-official-1579.txt', 6: 'hsk6-official-1777.txt'}


def read_list(n):
    return [l.strip() for l in open(os.path.join(C, OFFICIAL_FILES[n]), encoding='utf-8') if l.strip()]


def official():            # the words learned at this level
    return read_list(LEVEL)


def second_readings(n=None):
    """The second-reading cards (content/readings.tsv, 7 Dec 2026) as [(level, key, character, reading)], keys in file order:
    the character plus U+FE01, or U+FE02 for a third reading of the same character. Empty while the file starts with "# pending"
    (unless SHANLU_PENDING=1). n: only that level's."""
    import re
    path = os.path.join(C, 'readings.tsv')
    if not os.path.exists(path):
        return []
    lines = open(path, encoding='utf-8').read().split('\n')
    if lines and lines[0].strip() == '# pending' and not os.environ.get('SHANLU_PENDING'):
        return []
    keys, per, out = {}, {}, []
    for line in lines:
        p = line.split('\t')
        if line.startswith('#') or len(p) < 3 or p[2] == 'ex':
            continue
        m = re.match(r'^(.)\[(.+)\]$', p[1])
        if not m or (m.group(1), m.group(2)) in keys:
            continue
        k = per.get(m.group(1), 0)
        per[m.group(1)] = k + 1
        keys[(m.group(1), m.group(2))] = m.group(1) + '\ufe01\ufe02\ufe03'[k]
        out.append((int(p[0]), keys[(m.group(1), m.group(2))], m.group(1), m.group(2)))
    return [x for x in out if n is None or x[0] == n]


def known():               # every word a sentence of this level may use
    out = []
    for n in range(1, LEVEL + 1):
        out += read_list(n)
    return out


def data_path(name):
    return os.path.join(ROOT, 'data', 'hsk%d-%s.js' % (LEVEL, name))
