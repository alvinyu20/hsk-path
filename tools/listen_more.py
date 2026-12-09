"""More question types for the listening passages and questions for the speaking scenes (written by hand, 2 Dec 2026).

content/listen-more/hskN.txt, one block per passage:
    == <passage id>
    T 对|错|没说 [line,line] | statement = English            true / false / not said
    O | event = English | event = English | event = English    things that happen, in the order they happen (3 or 4)
    N <k> | wrong line = English | ... (3)                     the dialogue stops before line k (0-based); the real line k is the answer
    I [line,line] | question = English | right | wrong | wrong | wrong    what's going on (where, who, how they feel, why)
content/speak-more/hskN.txt, one block per scenario:
    == <scenario id>
    Q <ai line> | question = English | right | wrong | wrong | wrong
A file whose first line is "# pending" waits for its DeepSeek review: the builders check it, but leave it out unless SHANLU_PENDING=1.
Lines starting with # are comments.
"""
import os
import re

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
TF = ('对', '错', '没说')


def _pair(s, where, probs):
    if ' = ' not in s:
        probs.append('%s: "%s" needs "Chinese = English"' % (where, s.strip())); return None
    zh, en = s.split(' = ', 1)
    return {'zh': zh.strip(), 'en': en.strip()}


def _lines(spec, where, probs):
    spec = spec.strip()
    if not spec or spec == '-':
        return []
    try:
        return [int(x) for x in spec.split(',')]
    except ValueError:
        probs.append('%s: bad line list "%s"' % (where, spec)); return []


def read(kind, level):
    """kind 'listen' or 'speak' -> (pending, {id: {...}}, problems)"""
    path = os.path.join(ROOT, 'content', kind + '-more', 'hsk%d.txt' % level)
    if not os.path.exists(path):
        return False, {}, []
    text = open(path, encoding='utf-8').read().split('\n')
    pending = bool(text) and text[0].strip() == '# pending'
    out, probs, cur = {}, [], None
    for n, raw in enumerate(text, 1):
        line = raw.strip()
        where = '%s line %d' % (os.path.relpath(path, ROOT), n)
        if not line or line.startswith('#'):
            continue
        if line.startswith('=='):
            cur = line[2:].strip()
            if cur in out: probs.append(where + ': ' + cur + ' appears twice')
            out[cur] = {'tf': [], 'order': [], 'next': None, 'infer': [], 'qs': []}
            continue
        if cur is None:
            probs.append(where + ': no "== id" line before this'); continue
        parts = [p.strip() for p in line.split(' | ')]
        head = parts[0].split()
        tag = head[0] if head else ''
        e = out[cur]
        if kind == 'listen' and tag == 'T':
            if len(head) < 2 or head[1] not in TF or len(parts) != 2:
                probs.append(where + ': T 对|错|没说 [lines] | statement = English'); continue
            p = _pair(parts[1], where, probs)
            if p: e['tf'].append(dict(p, a=head[1], line=_lines(head[2] if len(head) > 2 else '', where, probs)))
        elif kind == 'listen' and tag == 'O':
            ev = [_pair(p, where, probs) for p in parts[1:]]
            if not 3 <= len(ev) <= 4: probs.append(where + ': O needs 3 or 4 events'); continue
            if e['order']: probs.append(where + ': one O per passage'); continue
            e['order'] = [x for x in ev if x]
        elif kind == 'listen' and tag == 'N':
            if len(head) != 2 or not head[1].isdigit() or len(parts) != 4:
                probs.append(where + ': N <line> | wrong = English | wrong = English | wrong = English'); continue
            if e['next']: probs.append(where + ': one N per passage'); continue
            e['next'] = {'at': int(head[1]), 'opts': [x for x in (_pair(p, where, probs) for p in parts[1:]) if x]}
        elif (kind == 'listen' and tag == 'I') or (kind == 'speak' and tag == 'Q'):
            if len(parts) != 6:
                probs.append(where + ': ' + tag + ' [lines] | question = English | right | wrong | wrong | wrong'); continue
            q = _pair(parts[1], where, probs)
            if not q: continue
            q.update(opts=parts[2:], line=_lines(head[1] if len(head) > 1 else '', where, probs))
            (e['infer'] if kind == 'listen' else e['qs']).append(q)
        else:
            probs.append(where + ': unknown line "%s"' % line[:40])
    return pending, out, probs


def extra_wrong(level):
    """content/listen-more/hskN-wrong.txt (8 Dec): more wrong lines for "what comes next", longer ones, so the real next line is not always the
    longest option. Blocks: "== <passage id>" then "W <wrong line> = English" (each must clash with something already heard). A first line
    "# pending" keeps the file off the site until its review. -> (pending, {id: [{zh, en}]}, problems)"""
    path = os.path.join(ROOT, 'content', 'listen-more', 'hsk%d-wrong.txt' % level)
    if not os.path.exists(path):
        return False, {}, []
    text = open(path, encoding='utf-8').read().split('\n')
    pending = bool(text) and text[0].strip() == '# pending'
    out, probs, cur = {}, [], None
    for n, raw in enumerate(text, 1):
        line = raw.strip()
        where = '%s line %d' % (os.path.relpath(path, ROOT), n)
        if not line or line.startswith('#'):
            continue
        if line.startswith('=='):
            cur = line[2:].strip(); out.setdefault(cur, []); continue
        if cur is None or not line.startswith('W '):
            probs.append(where + ': expected "== id" or "W line = English"'); continue
        p = _pair(line[2:], where, probs)
        if p: out[cur].append(p)
    return pending, out, probs


def included(pending):
    return not pending or os.environ.get('SHANLU_PENDING') == '1'
