#!/usr/bin/env python3
"""Builds data/passages.js (the listening passages: short dialogues with questions, a Path stop of kind "l") from content/listening-passages.json.

  python3 tools/build-passages.py           write data/passages.js
  python3 tools/build-passages.py --check   only check; exit 1 if data/passages.js is out of date or a rule is broken

Pinyin is generated (tools/pinyin_engine.py), never typed. Rules checked here (the level, meaning and pinyin checks of every line and question
run in tools/check-content.py through tools/dump-sentences.js):
  - every passage has an id, a level (1 to 5), a title, a scene, 3 to 10 lines spoken by 女 or 男, and 3 to 5 questions
  - every question has 4 different options (the first one in the file is the right one) and a `line` that exists
  - "pending": true (E4) marks a new passage that waits for its review by a Chinese AI (DeepSeek or Qwen, CLAUDE.md "DeepSeek review workflow").
    It is checked like the others but left out of data/passages.js, so the site never shows it. SHANLU_PENDING=1 puts it in, for the sentence checks
    (tools/check-content.py) and the review pack (tools/make-passages-review.py --pending); build again without it afterwards. After the review, delete "pending".
  - "words": the words of the passage's own level that it uses, in the order they appear. tools/build-path.py places the passage on the Path
    right after the stop that teaches the last of them, so a passage only comes once all of its words have been met.
"""
import hashlib, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
SRC = os.path.join(ROOT, 'content', 'listening-passages.json')
OUT = os.path.join(ROOT, 'data', 'passages.js')
FILES = {1: 'hsk1-official-300.txt', 2: 'hsk2-official-197.txt', 3: 'hsk3-official-491.txt', 4: 'hsk4-official-990.txt', 5: 'hsk5-official-1579.txt'}


def words_of(n):
    return [l.strip() for l in open(os.path.join(ROOT, 'content', FILES[n]), encoding='utf-8') if l.strip()]


HAN = re.compile(r'[\u4e00-\u9fff]')
SKIP_FILL = set('小明 小红 小王 小张 小李 我们 你们 他们 她们 我 你 他 她 它 的 了 吗 呢 吧 是 在 有 不 没 也 都 很 这 那 这个 那个 一 二 三 四 五 六 七 八 九 十 两 个'.split())


def stable(s):
    return int(hashlib.sha1(s.encode('utf-8')).hexdigest()[:8], 16)


def auto_items(p, lines, eng, own, known_lv, spot, gpts):
    """who said it, fill in the missing word, grammar by ear: made from the reviewed lines themselves"""
    who, fill, gram = [], [], []
    if len({l['s'] for l in lines}) == 2:
        cand = [i for i, l in enumerate(lines) if len(HAN.findall(l['zh'])) >= 6]
        cand.sort(key=lambda i: stable(p['id'] + 'w%d' % i))
        for s_ in ('男', '女'):
            for i in cand:
                if lines[i]['s'] == s_:
                    who.append({'line': i}); break
    for i, l in enumerate(lines):
        _, toks = eng.sentence(l['zh'])
        pys = [w.strip('，。！？、：；,.!?“”"') for w in l['py'].split()]
        if len(pys) != len(toks): continue
        at = 0
        for t, py in zip(toks, pys):
            j = l['zh'].find(t, at)
            if j < 0: break
            at = j + len(t)
            if t in SKIP_FILL or len(t) < 2 or not all(HAN.match(c) for c in t) or t not in known_lv: continue
            fill.append({'line': i, 'w': t, 'at': j, 'py': py, 'own': t in own})
    fill.sort(key=lambda f: (not f['own'], stable(p['id'] + f['w'] + str(f['line']))))
    seen, out = set(), []
    for f in fill:
        if f['line'] in seen or f['w'] in [x['w'] for x in out]: continue
        seen.add(f['line']); out.append({k: f[k] for k in ('line', 'w', 'at', 'py')})
        if len(out) == 3: break
    fill = out
    lv = p['level']
    found_all = set()
    per_line = []
    for i, l in enumerate(lines):
        f = [pid for pid, _ in spot.find(l['zh']) if pid in gpts and gpts[pid]['level'] <= lv]
        found_all.update(f); per_line.append(f)
    cands = []
    for i, f in enumerate(per_line):
        for pid in f:
            cands.append((gpts[pid]['level'] != lv, stable(p['id'] + pid), i, pid))
    cands.sort()
    used = set()
    for _, _, i, pid in cands:
        if pid in used or i in [g['line'] for g in gram]: continue
        pool = [q for q in gpts if gpts[q]['level'] == gpts[pid]['level'] and q not in found_all and gpts[q]['title'] != gpts[pid]['title']]
        pool.sort(key=lambda q: stable(p['id'] + pid + q))
        opts, titles = [], {gpts[pid]['title']}
        for q in pool:
            if gpts[q]['title'] in titles: continue
            titles.add(gpts[q]['title']); opts.append(q)
            if len(opts) == 3: break
        if len(opts) < 3: continue
        used.add(pid); gram.append({'line': i, 'pid': pid, 'opts': [pid] + opts, 'labels': [gpts[x]['title'] for x in [pid] + opts]})
        if len(gram) == 2: break
    return who, fill, gram


def main():
    check = '--check' in sys.argv
    src = json.load(open(SRC, encoding='utf-8'))
    problems, out, engines, seen, known_of = [], {}, {}, set(), {}
    with_pending, pending = os.environ.get('SHANLU_PENDING') == '1', []
    import listen_more
    from grammar_spots import Spotter, points as g_points
    spot = Spotter()
    gpts = {g['id']: g for g in g_points() if HAN.search(g['title'])}   # grammar by ear: only points that are a pattern you can hear
    more, more_pending = {}, []
    for n in FILES:
        pend, m, pr = listen_more.read('listen', n)
        problems += pr
        if pend: more_pending.append(n)
        if listen_more.included(pend):
            more.update(m)
        else:
            for k in m: m[k]['_off'] = True
            more.update({k: dict(v) for k, v in m.items()})
    more_written = {n for n in FILES if os.path.exists(os.path.join(ROOT, 'content', 'listen-more', 'hsk%d.txt' % n))}
    for k in more:
        if not any(p.get('id') == k for p in src['passages']): problems.append('listen-more: no passage ' + k)
    for p in src['passages']:
        pid, lv = p.get('id'), p.get('level')
        where = 'passage %s' % pid
        if not pid or pid in seen: problems.append(where + ': missing or repeated id'); continue
        seen.add(pid)
        if lv not in FILES: problems.append(where + ': level must be 1 to 5'); continue
        for k in ('title', 'scene'):
            if not p.get(k): problems.append(where + ': needs a ' + k)
        if lv not in engines:
            os.environ['LEVEL'] = str(lv)
            from pinyin_engine import Engine
            known = []
            for n in range(1, lv + 1): known += words_of(n)
            engines[lv] = (Engine(known), set(words_of(lv)))
            known_of[lv] = set(known)
        eng, own = engines[lv]
        lines, qs, used = [], [], []
        if not 3 <= len(p.get('lines', [])) <= 10: problems.append(where + ': needs 3 to 10 lines')
        for i, l in enumerate(p.get('lines', [])):
            if l.get('s') not in ('女', '男'): problems.append('%s line %d: the speaker must be 女 or 男' % (where, i + 1))
            if not l.get('zh') or not l.get('en'): problems.append('%s line %d: needs zh and en' % (where, i + 1)); continue
            py, toks = eng.sentence(l['zh'])
            for t in toks:
                if t in own and t not in used: used.append(t)
            lines.append({'s': l['s'], 'zh': l['zh'], 'py': py, 'en': l['en']})
        if not 3 <= len(p.get('qs', [])) <= 5: problems.append(where + ': needs 3 to 5 questions')
        for j, q in enumerate(p.get('qs', [])):
            w = '%s question %d' % (where, j + 1)
            opts = q.get('opts') or []
            if len(opts) != 4 or len(set(opts)) != 4: problems.append(w + ': needs 4 different options')
            ql = q.get('line'); ql = ql if isinstance(ql, list) else [ql]   # one line, or a list when the answer needs two lines
            if not ql or not all(isinstance(x, int) and 0 <= x < len(p.get('lines', [])) for x in ql) or len(set(ql)) != len(ql): problems.append(w + ': line must point at a line of the passage (or a list of lines)')
            if not q.get('zh') or not q.get('en'): problems.append(w + ': needs zh and en'); continue
            py, toks = eng.sentence(q['zh'])
            for t in toks:
                if t in own and t not in used: used.append(t)
            qs.append({'zh': q['zh'], 'py': py, 'en': q['en'], 'opts': [{'zh': o, 'py': eng.sentence(o)[0]} for o in opts], 'line': q.get('line', 0)})
        nl = len(lines)
        def sent(zh):   # the questions' own words do not move the passage on the Path (only its lines do)
            return eng.sentence(zh)[0]
        def lines_ok(ls, w):
            if not all(isinstance(x, int) and 0 <= x < nl for x in ls): problems.append(w + ': line out of range')
        extra = {}
        m = more.get(pid)
        if m:
            w0 = where + ' (more)'
            tf = []
            for j, t in enumerate(m['tf']):
                lines_ok(t['line'], w0 + ' T%d' % (j + 1))
                if t['a'] != '没说' and not t['line']: problems.append(w0 + ' T%d: a true or false statement needs its line' % (j + 1))
                tf.append({'zh': t['zh'], 'py': sent(t['zh']), 'en': t['en'], 'a': t['a'], 'line': t['line']})
            if tf and len(tf) < 3: problems.append(w0 + ': write 3 T statements')
            if tf and len({t['a'] for t in tf}) < 2: problems.append(w0 + ': the T statements should not all have the same answer')
            order = [{'zh': o['zh'], 'py': sent(o['zh']), 'en': o['en']} for o in m['order']]
            nx = None
            if m['next']:
                k = m['next']['at']
                if not 2 <= k < nl: problems.append(w0 + ': N must stop before a line from the 3rd on')
                else:
                    real = p['lines'][k]['zh']
                    o3 = m['next']['opts']
                    if len(o3) != 3 or len({o['zh'] for o in o3} | {real}) != 4: problems.append(w0 + ': N needs 3 different wrong lines')
                    nx = {'at': k, 'opts': [{'zh': o['zh'], 'py': sent(o['zh']), 'en': o['en']} for o in o3]}
            infer = []
            for j, q in enumerate(m['infer']):
                lines_ok(q['line'], w0 + ' I%d' % (j + 1))
                if len(set(q['opts'])) != 4: problems.append(w0 + ' I%d: needs 4 different options' % (j + 1))
                infer.append({'zh': q['zh'], 'py': sent(q['zh']), 'en': q['en'], 'opts': [{'zh': o, 'py': eng.sentence(o)[0]} for o in q['opts']], 'line': q['line']})
            if not m.get('_off'):
                extra.update(tf=tf, order=order, next=nx, infer=infer)
            missing = [k for k, v in (('T', tf), ('O', order), ('N', nx), ('I', infer)) if not v]
            if missing: problems.append(w0 + ': missing ' + ' '.join(missing))
        elif lv in more_written:
            problems.append(where + ': no block in content/listen-more/hsk%d.txt' % lv)
        who, fill, gram = auto_items(p, lines, eng, own, known_of[lv], spot, gpts)
        extra.update(who=who, fill=fill, gram=gram)
        if p.get('pending'):
            pending.append(pid)
            if not with_pending: continue
        out.setdefault(str(lv), []).append(dict({'id': pid, 'lv': lv, 'title': p['title'], 'scene': p['scene'], 'lines': lines, 'qs': qs, 'words': used}, **extra))
    js = ('/* Listening passages for Shanlu: short dialogues, then questions in Chinese (option 0 is the right one; the site shuffles them).\n'
          ' * GENERATED by tools/build-passages.py from content/listening-passages.json. Do not edit by hand.\n'
          ' * Each passage is a Path stop of kind "l", placed after the stop that teaches the last of its "words" (tools/build-path.py).\n'
          ' * AI-written and checked by rules (tools/check-content.py); not reviewed by a person yet. */\n'
          'window.SHANLU_PASSAGES = ' + json.dumps(out, ensure_ascii=False, indent=1) + ';\n')
    if problems:
        print('\n'.join(problems)); sys.exit(1)
    old = open(OUT, encoding='utf-8').read() if os.path.exists(OUT) else ''
    n = sum(len(v) for v in out.values())
    if more_pending: print('new question types wait for their review (%s data/passages.js) for HSK %s' % ('IN' if with_pending else 'not in', ', '.join(map(str, more_pending))))
    if pending: print('%d passages wait for their review and are %s data/passages.js: %s' % (len(pending), 'IN' if with_pending else 'not in', ' '.join(pending)))
    if check:
        if old != js: print('data/passages.js is out of date: run python3 tools/build-passages.py'); sys.exit(1)
        print('passages: %d, up to date' % n); return
    if old != js: open(OUT, 'w', encoding='utf-8').write(js)
    print('wrote data/passages.js: %s' % ', '.join('HSK %s: %d passages' % (k, len(v)) for k, v in sorted(out.items())))


if __name__ == '__main__':
    main()
