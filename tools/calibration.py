#!/usr/bin/env python3
"""Calibration check (25 Dec 2026): when the word memory model says "84% likely to remember", does the learner get about 84% right?

Run: python3 tools/calibration.py LOG.json [--progress PROGRESS.json] [--since YYYY-MM-DD]

LOG.json: one person's answer history from the Worker's revlog table, any of
  - a D1 query result: [{"results": [{"at":…, "w":…, "sk":…, "lv":…, "g":…, "k":…, "p":…, "s":…}, …]}]
      (SELECT at, w, sk, lv, g, k, p, s FROM revlog WHERE member_id = '<id>' ORDER BY at)
  - the reply of GET /api/me/revlog ({"e": [[at, lv, w, sk, g, k, p, s], …]}), or a list of such rows.
PROGRESS.json (optional): the same person's synced progress (SELECT updated_at, data FROM progress WHERE member_id = '<id>'), as a D1 result or
  the decoded object ({"levels": {"1": {"ws": …}, …}}).

Where an answer carries p (the app logs it since 25 Dec) that is the prediction, exactly. Older answers have none: with --progress, each word's
history is run BACKWARDS from its synced state through the model's update rule (bump in app.js), which gives the stability before each answer and
so the prediction (only for word-sides with no answer logged since 25 Dec, when the rule became per side). That needs the synced state to be the one left by the word's last logged answer, and it stops at the first answer of a word's
log (the time before it is unknown) or where the rule cannot be run backwards (a lapse of a strong word, whose drop is capped). Relearning is walked through. So it is an estimate,
and the rebuilt rows under-count lapses of strong words (the line "stopped at a capped lapse" says how many); exact rows win.

Counted as remembered: Good and Easy, and Hard on a self-rated flip card (f), where Hard means "remembered, with effort". On a typed card (t)
or one said aloud (v) Hard means "so close" (a near miss) and counts as not remembered. Answers within 8 hours of the previous one on the same side are left out
(relearning in the same session, where the model's chance is near 1 by design).

The table: by predicted chance, by card kind and by side. A kind whose "right" sits far from "predicted" is mis-scored by the model; the 95% range
says how sure the "right" figure is with that many answers."""
import base64, collections, datetime, gzip, json, math, sys, zlib

KIND = {'f': 'flip (self-rated)', 'c': 'multiple choice', 't': 'typed / said', 'a': 'listening choice', 'v': 'said aloud', 'd': 'dictation', 'l': 'clip understood', 'w': 'word web game', '': '(no kind)'}
SIDE = {'s': 'see (reading)', 'h': 'hear (by ear)', 'p': 'produce (say / type)'}
DIM = {'s': 'see', 'h': 'hear', 'p': 'prod'}
GRADE = {'a': 'again', 'h': 'hard', 'g': 'good', 'e': 'easy'}
NEW_S = {'again': 0.4, 'hard': 1, 'good': 1.5, 'easy': 3}
DAY = 864e5
STOPS = collections.Counter()   # why a backwards walk stopped early


def load_log(path):
    j = json.load(open(path, encoding='utf-8'))
    if isinstance(j, list) and j and isinstance(j[0], dict) and 'results' in j[0]:
        j = j[0]['results']
    elif isinstance(j, dict) and 'e' in j:
        j = j['e']
    out = []
    for r in j:
        if isinstance(r, dict):
            out.append(dict(at=r['at'], w=r['w'], sk=r['sk'], g=r['g'], k=r.get('k') or '', p=r.get('p'), s=r.get('s')))
        else:   # [at, lv, w, sk, g, k, p, s]
            out.append(dict(at=r[0], w=r[2], sk=r[3], g=r[4], k=(r[5] if len(r) > 5 else '') or '', p=r[6] if len(r) > 6 else None, s=r[7] if len(r) > 7 else None))
    return sorted(out, key=lambda r: r['at'])


def load_ws(path):
    j = json.load(open(path, encoding='utf-8'))
    if isinstance(j, list) and j and 'results' in j[0]:
        j = j[0]['results'][0]
    if 'data' in j:
        j = json.loads(j['data'])
    if 'gz' in j:
        raw = base64.b64decode(j['gz'])
        for f in (gzip.decompress, zlib.decompress, lambda b: zlib.decompress(b, -15)):
            try:
                j = json.loads(f(raw)); break
            except Exception:
                pass
    ws = {}
    for st in (j.get('levels') or {}).values():
        ws.update((st or {}).get('ws') or {})
    return ws


def remembered(g, k):
    return g in ('g', 'e') or (g == 'h' and k == 'f')


def grow(f, dif):
    return 1 + (f - 1) * max(0.5, 1.3 - 0.06 * dif)


def backwards(es, real):
    """predictions for a word-side's answers (newest first), by running bump (app.js) backwards from its synced state"""
    out = []
    if not real or not real.get('s') or abs(real.get('t', 0) - es[-1]['at']) > 2000:
        return out
    rel, lapsed = [], None   # relearning: answered again on the day of a lapse (the app's own rule, run forwards)
    for e in es:
        r = GRADE[e['g']]
        rel.append(lapsed is not None and lapsed == e['at'] // DAY and r != 'again')
        if r == 'again':
            lapsed = e['at'] // DAY
    post = {'s': real['s'], 'd': real.get('d', 5) or 5}
    for i in range(len(es) - 1, 0, -1):    # the first answer of the log has no known time before it
        e, prev = es[i], es[i - 1]
        r, nd, sn = GRADE[e['g']], post['d'], post['s']
        el = (e['at'] - prev['at']) / DAY
        if rel[i]:   # relearning leaves stability and difficulty as they were: walk through it (it is within 8 hours, so not counted)
            out.append(dict(e, p=(1 + 19 / 81 * el / sn) ** -0.5, el=el, src='rebuilt'))
            continue
        dif = {'again': nd - 0.8 if nd < 10 else None, 'hard': nd - 0.3 if nd < 10 else None, 'good': (nd - 0.25) / 0.95, 'easy': nd + 0.5 if nd > 1 else None}[r]
        if dif is None:
            break
        dif = round(dif * 100) / 100
        if abs(sn - NEW_S[r]) < 1e-6 and abs(dif - 5) < 0.02:
            break   # it was a new side: no prediction before it
        if r == 'again':
            if sn <= 0.4 + 1e-9 or sn >= 6 - 1e-9:
                STOPS['capped lapse'] += 1
                break
            s = sn / 0.35
        elif r == 'hard':
            if sn <= 0.8 + 1e-9:
                break
            s = sn / grow(1.25, dif)
        else:
            base, k = (2.2, 1.4) if r == 'good' else (3.2, 1.8)
            f = lambda x: x * grow(base + k * (1 - (1 + 19 / 81 * el / x) ** -0.5), dif) - sn
            lo, hi = 1e-4, sn
            if f(lo) > 0 or f(hi) < 0:
                break
            for _ in range(80):
                m = (lo + hi) / 2
                lo, hi = (lo, m) if f(m) > 0 else (m, hi)
            s = (lo + hi) / 2
        out.append(dict(e, p=(1 + 19 / 81 * el / s) ** -0.5, el=el, src='rebuilt'))
        post = {'s': s, 'd': dif}
    return out


def wilson(k, n):
    if not n:
        return (0, 0)
    z, ph = 1.96, k / n
    c = (ph + z * z / (2 * n)) / (1 + z * z / n)
    h = z * math.sqrt(ph * (1 - ph) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return (max(0, c - h), min(1, c + h))


def table(title, groups):
    print('\n' + title)
    print('  %-26s %6s %10s %8s %14s' % ('', 'n', 'predicted', 'right', '95% range'))
    for name, rows in groups:
        if not rows:
            continue
        n, k = len(rows), sum(1 for r in rows if remembered(r['g'], r['k']))
        lo, hi = wilson(k, n)
        print('  %-26s %6d %9.1f%% %7.1f%% %6.0f-%3.0f%%' % (name, n, 100 * sum(r['p'] for r in rows) / n, 100 * k / n, 100 * lo, 100 * hi))


def main():
    args = sys.argv[1:]
    if not args or args[0].startswith('-'):
        sys.exit(__doc__)
    log = load_log(args[0])
    since = 0
    if '--since' in args:
        since = datetime.datetime.strptime(args[args.index('--since') + 1], '%Y-%m-%d').timestamp() * 1000
    rows = []
    exact = [r for r in log if r['p'] is not None and r['s']]
    for r in exact:   # the time since the side's last review, from p and s: p = (1 + 19/81 * el / s) ** -0.5
        r['el'] = r['s'] * (r['p'] ** -2 - 1) * 81 / 19 if r['p'] > 0 else 99
        r['src'] = 'logged'
    rows += exact
    if '--progress' in args:
        ws = load_ws(args[args.index('--progress') + 1])
        by = collections.defaultdict(list)
        for r in log:
            by[(r['w'], r['sk'])].append(r)
        have = {(r['at'], r['w'], r['sk']) for r in exact}
        for (w, sk), es in by.items():
            # a word-side with any answer logged since 25 Dec is left out: from then on the update rule differs by side (SIDE_GAIN in app.js),
            # so the old rule cannot be run backwards through those answers (they are counted exactly anyway)
            if any(e['p'] is not None for e in es):
                continue
            rows += [x for x in backwards(es, (ws.get(w) or {}).get(DIM[sk])) if (x['at'], x['w'], x['sk']) not in have]
    rows = [r for r in rows if r['at'] >= since and r['el'] >= 1 / 3 and r['p'] > 0]
    if not rows:
        sys.exit('No answers with a prediction yet (the app logs p since 25 Dec; for older answers pass --progress).')
    span = [datetime.date.fromtimestamp(x / 1000) for x in (min(r['at'] for r in rows), max(r['at'] for r in rows))]
    print('Calibration: %d answers with a prediction, %s to %s (%d logged exactly, %d rebuilt from the synced state)' % (
        len(rows), span[0], span[1], sum(r['src'] == 'logged' for r in rows), sum(r['src'] == 'rebuilt' for r in rows)))
    if STOPS['capped lapse']:
        print('  (rebuilding stopped at %d capped lapses of strong words: those wrong answers are missing, so "right" may read a little high)' % STOPS['capped lapse'])
    table('All answers', [('all', rows)])
    bins = [(0, .6), (.6, .75), (.75, .85), (.85, .9), (.9, .95), (.95, 1.01)]
    table('By predicted chance', [('%.0f-%.0f%%' % (100 * a, min(100, 100 * b)), [r for r in rows if a <= r['p'] < b]) for a, b in bins])
    table('By card kind', [(KIND.get(k, k), [r for r in rows if r['k'] == k]) for k in KIND])
    table('By side', [(SIDE[k], [r for r in rows if r['sk'] == k]) for k in SIDE])


if __name__ == '__main__':
    main()
