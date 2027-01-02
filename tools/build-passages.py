#!/usr/bin/env python3
"""Builds data/passages.js (the listening passages: short dialogues with questions, a Path stop of kind "l") from content/listening-passages.json.

  python3 tools/build-passages.py           write data/passages.js
  python3 tools/build-passages.py --check   only check; exit 1 if data/passages.js is out of date or a rule is broken

Pinyin is generated (tools/pinyin_engine.py), never typed. Rules checked here (the level, meaning and pinyin checks of every line and question
run in tools/check-content.py through tools/dump-sentences.js):
  - every passage has an id, a level (1 to 6), a title, a scene, 3 to 10 lines spoken by 女 or 男, and 3 to 5 questions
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
FILES = {1: 'hsk1-official-300.txt', 2: 'hsk2-official-197.txt', 3: 'hsk3-official-491.txt', 4: 'hsk4-official-990.txt', 5: 'hsk5-official-1579.txt', 6: 'hsk6-official-1777.txt'}


def words_of(n):
    return [l.strip() for l in open(os.path.join(ROOT, 'content', FILES[n]), encoding='utf-8') if l.strip()]


HAN = re.compile(r'[\u4e00-\u9fff]')
SKIP_FILL = set('小明 小红 小王 小张 小李 我们 你们 他们 她们 我 你 他 她 它 的 了 吗 呢 吧 是 在 有 不 没 也 都 很 这 那 这个 那个 一 二 三 四 五 六 七 八 九 十 两 个'.split())


def stable(s):
    return int(hashlib.sha1(s.encode('utf-8')).hexdigest()[:8], 16)


# Grammar by ear is stricter than the spotter (6 Dec, Alvin's pass): the answer must be THE pattern in the line, and no wrong option may be in it too.
EAR_NEVER = {'g2-48'}   # topic first: not something you can pick out by ear
EAR_MASK = {            # uses of the word that are not this lesson's meaning; masked before the point is looked for again
    'g1-shi': [r'^是(?=[，。！])', r'(?:^|(?<=[，。！？]))是(?=[啊呀])', r'是(?=[^，。！？]{1,10}的[，。！？])', r'不是[^，。！？]*，是',              # 是 = yes; 是…的; not A, (it's) B
               r'(?:(?<=特别)|(?<=尤其)|(?<=[就还可但要或总只于真老像正也]))是'],                                  # 特别是, 就是, 还是 … (other words)
    'g1-hen': [r'很(?=喜欢|想|爱|希望|要|会|能|可以|认识)'],                                             # 很 + a verb, not an adjective
    'g1-hui': [r'会(?!说|写|做|游泳|开|唱|跳|打|用|画|骑|读|一点|汉语|中文|英语|弹|修)'],                   # 会 = will, likely (不会晚的)
    'g1-he': [r'和(?=(我|你|他|她|朋友|家人|同学|妈妈|爸爸|老师)[一-鿿]{0,3}(一起|去|来|说|玩|吃|看|见|学|住))'],   # 和 = with
    'g2-15': [r'就(?=是|在|这|那|我|你|他|她|它|们|要|一个|两|一点|[三四五六七八九十几百千万])'],                                    # 就 = exactly, right (there), only
    'g1-le2': [r'了(?=吗|呢)', r'(?<=多久)了|(?<=多长时间)了', r'快[一-鿿]{1,6}了'],   # 你坚持多久了 = how long so far, not a change (8 Dec)   # (and a bare verb + 了 at the end, see le2_verb)
    'g1-measure': [r'[一两几](?=个(小时|月|星期|钟头))'],                                                   # 一个小时: a length of time                                                                       # 看见了吗: a done action, asked about
    'g1-yao': [r'要(?=[一两三四五六七八九十几半多][一-鿿]{0,3}(小时|分钟|天|星期|月|年|钟头))', r'要(?=多长|多久|多少时间)',   # 要一个小时 = it takes
               r'要(?![一两三四五六七八九十几这那个杯碗瓶本件张点什么吗。！？，])'],                                    # 要 + verb = need to, will (还要开会)
    'g1-hai': [r'还(?=是)'],
    'g1-qword': [r'(什么|谁|哪儿|哪里|哪|几|多少)(?=[^。！？]*吗)'],                                         # 需要我准备什么材料吗: "any", not a question word
    'g3-30': [r'难(?=看|过|受)'],                                                                       # 难看 = ugly: a word of its own
    'g4-59': [r'(?<=[一二三四五六七八九十])点'],                                                          # 四点二十 is a time, not a decimal
    'g1-measure': [r'[一两几二三四五六七八九十](?=个|本|件|只|杯|张|位|口|些|条|家|辆|台|双|瓶|碗|班)'],       # only 这 / 那 / 哪 + measure word (一位, 几个 are too weak)
    'g1-yixie': [r'一点儿?(?=[也都]?[不没])'],                                                             # 一点儿没变 = not at all
    'g1-qing': [r'(?<=[一-鿿])请(?!问)', r'请(?=阿姨|一个|个|客)'],                                         # 请 = hire, treat (请我喝咖啡), not please
    'g3-25': [r'总(?=不能|不会|得|算|之|共|而言)'],                                                        # 总不能 = can't very well
    'g5-61': [r'得很(?=[一-鿿])'],                                                                         # 保持得很干净: 得 + 很 + adjective, not "得很"
    'g5-64': [r'接下来'],
    'g1-you': [r'有没有(?=放|做|去|吃|买|看|听|说|用|带|来)'],                                              # 有没有放 = did you put (not having)                                                                                  # a word: next
    'g5-81': [r'(能|是|会|要|好|行|对)不\1'],                                                              # 能不能不放: an A-not-A question
    'g5-82': [r'给(?=您|你|我|他|她|它|我们|你们|他们|对方)'],                                              # 退给您: 给 + the person who gets it, not 给 + verb
    'g1-neg': [r'不(?=好意思|客气|错|用谢)', r'(能|是|会|要|好|行|对)不\1'],                                                                           # 还是 = or / still is (its own lesson)
    'g2-25': [r'(?<=[下上这那每])次'],
    'g1-de': [r'(?<=好)的(?=[，。！？,.!?]|$)', r'^的'],                                              # 好的 = OK, not belonging or describing (8 Dec)
    'g2-38': [r'还没有(?=[一-鿿])'],                                                                     # 还没有座位 = there is no seat, not "not yet" (8 Dec)
    'g3-6': [r'只要(?=[一二两三四五六七八九十几半0-9])'],                                                  # 只要半个小时 = only takes, not 只要…就 (8 Dec)
    'g4-40': [r'(?<=[那这])倒是'],                                                                       # 那倒是 = that's true, not 却/倒 (8 Dec)
    'g4-38': [r'有点儿(?=问题|事|钱|时间|东西)'],                                                        # 有点儿问题 = has a slight problem, not the adverb (8 Dec)
    'g4-69': [r'(请问|附近|你知道|这儿|那儿)哪儿有'],                                                   # 请问附近哪儿有超市？ is a real question, not a rhetorical one (8 Dec)
    'g4-70': [r'(?<=会)不会(?=不)', r'(?<=能)不能(?=不)'],                                             # 会不会不高兴, 能不能不放: A-not-A + 不, not a double negative (8 Dec)
    'g3-65': [r'不(?=[但会能是要用得仅只敢可应该过太再])'],                                          # 不但不累, 会不会不高兴, 能不能不放: not 不A不B (8 Dec)                                                                    # 下次 = next time, not counting actions
}
EAR_ALSO = {            # signs the spotter misses that a point is in a line, so it is never a wrong option there
    'g2-44': r'(慢慢|好好|快快|高高|轻轻|早早|多多|大大|小小|远远|长长)',
    'g2-10': r'(住|站|坐|放|写|躺|停|走|跑|生|挂)在',
    'g3-34': r'了好?(几|[一二两三四五六七八九十半]+)个?(天|小时|分钟|年|月|星期)',
    'g1-loc': r'(?<![这那哪公])里|上边|下边|外边|里边|前边|后边|旁边|外面|里面|上面|下面',
}


def le2_verb(zh):
    """mask a 了 at the end of a clause with a verb in it and nothing showing a change (看见了。我来了。吃完了。做手术了。): there it is
    'done' and 'changed' at once, so "了 at the end: something has changed" is not the clear answer. Kept: after an adjective, a time or a
    number (中午了, 好多了), or with 不 / 没 / 能 / 要 / 已经 … (不能打电话了, 没有肉了)"""
    import jieba.posseg as ps
    out, clause, prev, ctoks = [], '', None, []
    toks = list(ps.cut(zh))
    for k, t in enumerate(toks):
        nxt = toks[k + 1].word if k + 1 < len(toks) else ''
        verbs = [x for x in ctoks if x.flag[:1] in ('v', 'p')]
        if t.word == '了' and prev is not None and (nxt == '' or nxt[0] in '。！？，!?,') and prev.flag[:1] not in ('a', 't', 'm') \
                and verbs and not re.search(r'不|没|别|能|会|要|想|可以|已经|快|就', clause):
            out.append('〇')
        else:
            out.append(t.word)
        clause = '' if t.word in '。！？，!?,；' else clause + t.word
        ctoks = [] if t.word in '。！？，!?,；' else ctoks + [t]
        prev = t
    return ''.join(out)


def heard_in(title, zh):
    """True when a word the lesson is named after is said in the line (了, 的, 在, 一…就…): such a lesson is never a wrong option there,
    even when the line uses the word another way, so every wrong option is something you do not hear at all"""
    head = re.split(r'[:(（]', title)[0]
    for item in re.split(r',| and | / ', head):
        pieces = [x for x in re.findall(r'[一-鿿]+', item)]
        if pieces and all(x in zh for x in pieces):
            return True
    return False


def ear_ok(pid, zh, spot):
    if pid in EAR_NEVER:
        return False
    if pid == 'g5-97' and not re.search(r'([一-鿿])来\1去[，,]?[一-鿿]{0,4}(还是|都是|都)', zh):
        return False                                 # X来X去，还是… (thought it over, and still…), not plain pacing 走来走去, which is A来A去 (8 Dec)
    if pid == 'g5-4' and zh.count('也好') < 2:   # …也好，…也好 needs both (对身体也好 = good for you too; this check sat below the early return until 8 Dec)
        return False
    if pid == 'g1-loc':                           # where things are: 在/从/到/往 + place, or place + 有/是/的 (8 Dec, Alvin: 外边下雪了 is not about position)
        hit = spot.find(zh, only=['g1-loc'])
        if not hit:
            return False
        a, b = hit[0][1][0][0], hit[0][1][-1][1]
        if not (re.search(r'(在|从|到|往|去|回|放|住|坐|站)[一-鿿]{0,6}$', zh[max(0, a - 8):a]) or re.match(r'(有|是|的|放|坐|站|没有)', zh[b:])):
            return False
    if pid == 'g3-71' and not re.search(r'在[一-鿿]{0,6}(学习|工作|生活|方面|问题|过程|比赛|考试|心里|思想|经济|文化|历史|教育|技术|管理|社会|家庭|感情|时间)(上|中)', zh) and '中' not in ''.join(re.findall(r'在[一-鿿]{1,6}中', zh)):
        return False                                 # 在…上 is the abstract one (在学习上), not literally on something (在飞机上) (8 Dec)
    if pid == 'g5-93' and not re.search(r'([一-鿿])着也是\1着', zh):
        return False                                 # X着也是X着 needs the verb twice (闲着也是闲着) (8 Dec)
    if pid == 'g4-14' and not ('首先' in zh and re.search(r'其次|然后|再|最后', zh)):
        return False                                 # 首先…其次… needs both halves, not 首先 alone (DeepSeek, 9 Dec)
    if pid == 'g5-3' and zh.count('或是') < 2:
        return False                                 # 或是…或是… needs two (火锅或是饺子 is plain "or") (DeepSeek, 9 Dec)
    if pid == 'g4-77' and re.search(r'不([一-鿿])也得\1', zh):
        return False                                 # 不来也得来 is X也得X，不X也得X, not 不…也… (DeepSeek, 9 Dec)
    if pid == 'g4-43' and not re.search(r'通过[一-鿿]{2,12}[，,]', zh):
        return False                                 # 通过 = by means of (通过看电影，他…), not "pass" (考试又没有通过) (8 Dec)
    if pid == 'g5-24' and not re.search(r'将(这|那|它|他|她|我|你|书|东西|门|窗|[一-鿿]{1,4}(放|送|交|带|拿|寄|改|变|分|翻译|写|告诉|看作|当作))', zh):
        return False                                 # 将 = 把 (请将书放在桌子上), not the future 将 (列车将晚点) (8 Dec)
    if pid not in EAR_MASK:
        return True
    m = le2_verb(zh) if pid == 'g1-le2' else zh
    for rx in EAR_MASK[pid]:
        m = re.sub(rx, lambda x: '〇' * len(x.group()), m)
    return bool(spot.find(m, only=[pid]))


def auto_items(p, lines):
    """who said it: made from the reviewed lines themselves (grammar by ear is planned for the whole level in plan_gram; the missing-word kind was dropped 3 Dec)"""
    who = []
    if len({l['s'] for l in lines}) == 2:
        cand = [i for i, l in enumerate(lines) if len(HAN.findall(l['zh'])) >= 6]
        cand.sort(key=lambda i: stable(p['id'] + 'w%d' % i))
        for s_ in ('男', '女'):
            for i in cand:
                if lines[i]['s'] == s_:
                    who.append({'line': i}); break
    return who


def gram_cands(p, spot, gpts):
    """the grammar points a passage's lines show by ear: [(line, point)], and every point heard anywhere in it (never a wrong option there)"""
    lines, lv = p.get('lines', []), p['level']
    found_all, cands = set(), []
    for i, l in enumerate(lines):
        if not l.get('zh'): continue
        hits = spot.find(l['zh'])
        # a point whose match is part of a bigger pattern's match is not what the line shows (太贵了 is 太…了, not "了 at the end", 6 Dec)
        def size(sp): return (len(sp), sum(b - a for a, b in sp))
        def inside(sp, sp2): return any(a < d and c < b for a, b in sp for c, d in sp2)
        # only a point of the same or a higher level, and not above the passage's level, can hide one (8 Dec: HSK 5 与…相比 hid HSK 4 相比; "question words" 谁…？ hid 谁不 (HSK 4), 急什么急 (HSK 5); 在 hid 住在)
        mine = [pid for pid, sp in hits if not any(q != pid and inside(sp, sp2) and size(sp2) > size(sp) and (q not in gpts or pid not in gpts or gpts[pid]['level'] <= gpts[q]['level'] <= lv) for q, sp2 in hits)]
        cands += [(i, pid) for pid in mine if pid in gpts and gpts[pid]['level'] <= lv and ear_ok(pid, l['zh'], spot)]
        found_all.update(pid for pid, _ in hits if pid in gpts)
        found_all.update(q for q, rx in EAR_ALSO.items() if re.search(rx, l['zh']))
    return cands, found_all


def next_opts(p, k, hand, extra=()):
    """The 3 wrong lines of "what comes next" (8 Dec, Alvin: "the answer is very often the longest sentence"). The real next line was the longest
    option in about 80% of items (hand-written wrong lines are short). Wrong lines may also be lines already heard, said again word for word
    (they clash: they were already said). Each item gets a target rank for the answer by length (shortest, 2nd, 3rd, longest, spread evenly by
    passage), and the wrong lines are picked to hit it: hand-written ones first, then repeats close to the answer's length."""
    real = p['lines'][k]['zh']
    n = lambda z: len(HAN.findall(z))
    L = n(real)
    seen = {o['zh'] for o in list(hand) + list(extra)} | {real}
    rep = []
    for j in range(k):
        z = p['lines'][j]['zh']
        if z not in seen and n(z) >= 4:
            seen.add(z); rep.append({'zh': z, 'en': p['lines'][j]['en'], '_r': 1})
    pool = [dict(o, _r=0) for o in list(hand) + list(extra)] + rep
    want = stable(p['id'] + 'nrank') % 4
    short = sorted([o for o in pool if n(o['zh']) < L], key=lambda o: (o['_r'], L - n(o['zh'])))
    longx = sorted([o for o in pool if n(o['zh']) >= L], key=lambda o: (o['_r'], n(o['zh']) - L))
    best = None
    for r in sorted(range(4), key=lambda r: abs(r - want)):   # r = how many wrong lines are shorter than the answer
        if len(short) >= r and len(longx) >= 3 - r:
            best = short[:r] + longx[:3 - r]; break
    out = best or hand
    return [{'zh': o['zh'], 'en': o['en']} for o in out]


GRAM_PER = 2   # grammar-by-ear questions every passage gets; then rounds go on (no cap, 8 Dec) while some passage can add an own-level point no passage asks yet. One try asks one: the point the person was asked least (app.js gearPick)


def plan_gram(passages, spot, gpts):
    """Grammar by ear for a whole level at once (8 Dec, Alvin: "I keep selecting the same few grammar points"). Picked passage by passage, the points that
    are in nearly every dialogue (吗, question words) won again and again, while points heard in only one or two lines (第, 可以, 能, 一下…) never came
    up as answers and turned up as the same wrong options instead. Now: each round gives every passage one more question, the passages with the fewest
    choices pick first, and each picks the point used least so far as an answer (own level first); wrong options rotate the same way. Live passages
    are planned before pending ones, so building with or without pending passages never changes a live passage's questions."""
    by = {}
    for p in passages:
        if p.get('id') and p.get('level') in FILES: by.setdefault(p['level'], []).append(p)
    out = {}
    for lv, ps in by.items():
        ans_n, wrong_n = {}, {}
        for group in ([p for p in ps if not p.get('pending')], [p for p in ps if p.get('pending')]):
            info = {p['id']: gram_cands(p, spot, gpts) for p in group}
            got = {p['id']: [] for p in group}
            rnd = -1
            while True:   # rounds past GRAM_PER only take own-level points no passage has as an answer yet (a dialogue rich in them, like p1-firstday, keeps more), on any of its lines
                rnd += 1; before = sum(len(v) for v in got.values())
                order = sorted(group, key=lambda p: (len({q for _, q in info[p['id']][0]} - {g['pid'] for g in got[p['id']]}), stable(p['id'] + 'gord')))
                for p in order:
                    pid0, lines = p['id'], p['lines']
                    cands, found_all = info[pid0]
                    taken_l, taken_p = {g['line'] for g in got[pid0]}, {g['pid'] for g in got[pid0]}
                    opts_l = sorted([(gpts[q]['level'] != lv, ans_n.get(q, 0), stable(pid0 + q), i, q) for i, q in cands if q not in taken_p and (i not in taken_l or rnd >= GRAM_PER) and (rnd < GRAM_PER or (not ans_n.get(q) and gpts[q]['level'] == lv))])
                    for _, _, _, i, pid in opts_l:
                        # no wrong option that shares a character with the answer's pattern (了 after a verb / 了 at the end: in 我来了。 the two are one 了, 6 Dec)
                        mine = set(HAN.findall(gpts[pid]['title']))
                        pool = [q for q in gpts if gpts[q]['level'] == gpts[pid]['level'] and q not in found_all and gpts[q]['title'] != gpts[pid]['title'] and q not in EAR_NEVER
                                and not (set(HAN.findall(gpts[q]['title'])) & mine) and not heard_in(gpts[q]['title'], lines[i]['zh'])]
                        pool.sort(key=lambda q: (wrong_n.get(q, 0), stable(pid0 + pid + q)))
                        wrong, titles = [], {gpts[pid]['title']}
                        for q in pool:
                            if gpts[q]['title'] in titles: continue
                            titles.add(gpts[q]['title']); wrong.append(q)
                            if len(wrong) == 3: break
                        if len(wrong) < 3: continue
                        ans_n[pid] = ans_n.get(pid, 0) + 1
                        for q in wrong: wrong_n[q] = wrong_n.get(q, 0) + 1
                        got[pid0].append({'line': i, 'pid': pid, 'opts': [pid] + wrong, 'labels': [gpts[x]['title'] for x in [pid] + wrong]})
                        break
                if rnd >= GRAM_PER and sum(len(v) for v in got.values()) == before: break
            for k, v in got.items(): out[k] = sorted(v, key=lambda g: g['line'])
    return out


def main():
    check = '--check' in sys.argv
    src = json.load(open(SRC, encoding='utf-8'))
    problems, out, engines, seen, known_of = [], {}, {}, set(), {}
    with_pending, pending = os.environ.get('SHANLU_PENDING') == '1', []
    import listen_more
    from grammar_spots import Spotter, points as g_points
    spot = Spotter()
    gpts = {g['id']: g for g in g_points() if HAN.search(g['title'])}   # grammar by ear: only points that are a pattern you can hear
    gram_plan = plan_gram(src['passages'], spot, gpts)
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
    xwrong = {}
    for n in FILES:
        pend, m, pr = listen_more.extra_wrong(n)
        problems += pr
        if listen_more.included(pend): xwrong.update(m)
    more_written = {n for n in FILES if os.path.exists(os.path.join(ROOT, 'content', 'listen-more', 'hsk%d.txt' % n))}
    for k in more:
        if not any(p.get('id') == k for p in src['passages']): problems.append('listen-more: no passage ' + k)
    for p in src['passages']:
        pid, lv = p.get('id'), p.get('level')
        where = 'passage %s' % pid
        if not pid or pid in seen: problems.append(where + ': missing or repeated id'); continue
        seen.add(pid)
        if lv not in FILES: problems.append(where + ': level must be 1 to 6'); continue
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
                    for o in xwrong.get(pid, []):
                        if o['zh'] == real or o['zh'] in {x['zh'] for x in o3}: problems.append(w0 + ': a W line repeats the answer or an N line')
                    o3 = next_opts(p, k, o3, xwrong.get(pid, []))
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
        who, gram = auto_items(p, lines), gram_plan.get(pid, [])
        extra.update(who=who, gram=gram)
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
