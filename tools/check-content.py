#!/usr/bin/env python3
"""Content checks for every Chinese sentence in the app (all levels, all screens).

    node tools/dump-sentences.js 1 > /tmp/sentences.json
    python3 tools/check-content.py /tmp/sentences.json --level 1 --dataset /path/to/complete.json
    python3 tools/check-content.py --selftest          # proves the rules catch known past mistakes

What it checks (rule ids in brackets, so findings can be traced and waived):
  [level]     every word is at or below the level (dataset "newest" tags + the official list), no unknown characters
  [pinyin]    the shown pinyin matches an independent pypinyin reading (tone changes for 不/一 and neutral tones allowed)
  [meaning]   the English really says what the Chinese says: want/would like, can, negation, pronouns, numbers, times,
              dates, question marks, 吗 with question words, measure words, please/thank/sorry, tense hints
  [gloss]     every content word's gloss shows up in the English (catches wrong or missing translations)
  [style]     capital letters, final punctuation

ERROR findings fail the run. WARN findings need a human look. Known false alarms go in content/check-waivers.tsv
with a reason (where-prefix <TAB> rule <TAB> reason).
This tool can catch a lot. It cannot catch everything. A person who reads Chinese must still review the content.
"""
import argparse, collections, csv, json, os, re, sys

try:
    from pypinyin import lazy_pinyin, Style
except ImportError:
    sys.exit('pip install pypinyin')

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUNCT_ZH = '，。？！、：；“”（）…—'
NAMES = {'小明'}

# ---------------------------------------------------------------- helpers
def en_words(en):
    return re.findall(r"[a-z]+(?:'[a-z]+)?", en.lower().replace('’', "'"))


def has(en, pattern):
    return re.search(pattern, en.lower().replace('’', "'")) is not None


def strip_punct(zh):
    return ''.join(c for c in zh if c not in PUNCT_ZH and not c.isspace())


CN = {'零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9}
EN_NUM = {w: i for i, w in enumerate('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split())}
EN_NUM.update({'twice': 2, 'thirty': 30, 'forty': 40, 'fifty': 50, 'sixty': 60, 'seventy': 70, 'eighty': 80, 'ninety': 90, 'hundred': 100, 'thousand': 1000,
               'first': 1, 'second': 2, 'third': 3, 'fourth': 4, 'fifth': 5, 'sixth': 6, 'seventh': 7, 'eighth': 8, 'ninth': 9, 'tenth': 10})
MONTHS = 'january february march april may june july august september october november december'.split()


def parse_cn(s):
    total = cur = 0
    for ch in s:
        if ch in CN:
            cur = CN[ch]
        elif ch == '十':
            total += (cur or 1) * 10
            cur = 0
        elif ch == '百':
            total += cur * 100
            cur = 0
        elif ch == '千':
            total += cur * 1000
            cur = 0
    return total + cur


def en_number_set(en):
    t = en.lower()
    def big(m):                                # "three hundred" is 300 and "ten thousand" is 10000, not 3 and 100
        return str(EN_NUM[m.group(1)] * EN_NUM[m.group(2)])
    t = re.sub(r'\b(%s)[ -](hundred|thousand)\b' % '|'.join(w for w in EN_NUM if w not in ('hundred', 'thousand', 'twice', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth')), big, t)
    def hundred_and(m):                        # "three hundred and fifty" is 350, "a hundred and fifty" is 150
        return str((100 if m.group(1) in ('a hundred', 'one hundred') else int(m.group(1))) + EN_NUM[m.group(2)])
    t = re.sub(r'\b(a hundred|one hundred|[1-9]00) and (ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b', hundred_and, t)
    t = re.sub(r'\b(\d+) thousand (\d+)\b', lambda m: str(int(m.group(1)) * 1000 + int(m.group(2))), t)
    nums = set()
    for h, m in re.findall(r'(\d{1,2}):(\d{2})', t):
        nums.add(int(h))
        nums.add(int(m))
    t2 = re.sub(r'\d{1,2}:\d{2}', ' ', t)
    for d in re.findall(r'\d[\d,]*', t2):
        nums.add(int(d.replace(',', '')))
    for tens, ones in re.findall(r'\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)\b', t2):
        if tens in EN_NUM and ones in EN_NUM:      # twenty-five is 25, not 20 and 5
            nums.add(EN_NUM[tens] + EN_NUM[ones])
    t2 = re.sub(r'\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)\b', ' ', t2)
    for w in re.findall(r'[a-z]+', t2):
        if w in EN_NUM:
            nums.add(EN_NUM[w])
    return nums


# ---------------------------------------------------------------- meaning rules
PRONOUN_MAP = [
    ('我们', r"\b(we|us|our|ours|let's)\b"), ('你们', r'\b(you|your|yours)\b'), ('他们', r'\b(they|them|their|theirs)\b'),
    ('她们', r'\b(they|them|their|theirs)\b'), ('它们', r'\b(they|them|their|theirs)\b'),
]
SINGLE_PRON = [
    ('我', r"\b(i|me|my|mine|myself|i'm|i'll|i'd|i've)\b"), ('你', r"\b(you|your|yours|you're)\b"), ('您', r"\b(you|your)\b"),
    ('他', r"\b(he|him|his|he's)\b"), ('她', r"\b(she|her|hers|she's)\b"), ('它', r"\b(it|its|it's)\b"),
]
TIME_WORDS = [
    ('今天', r'today|this (morning|evening)|tonight'), ('明天', r'tomorrow'), ('昨天', r'yesterday|last night'), ('今年', r"this year|this (?:winter|summer|spring|autumn)"),
    ('明年', r'next year'), ('去年', r'last year'), ('早上', r'morning'), ('上午', r'morning'), ('中午', r'noon|midday|lunch'),
    ('下午', r'afternoon'), ('晚上', r'evening|night|tonight|dinner'), ('白天', r'day|daytime'),
    ('星期天', r'sunday'), ('星期日', r'sunday'), ('前天', r'dbyx'), ('后天', r'datx|day after'),
]
EN_TIME_BACK = [
    (r'\btomorrow\b', '明天'), (r'\byesterday\b', '昨天'), (r'\bnext year\b', '明年'), (r'\blast year\b', '去年'),
    (r'\bthis year\b', '今年'), (r'\bsunday\b', '星期'), (r'\bafternoon\b', '下午'),
]
MEASURE_NEEDS = {'书(?![画法店架包籍])': '本', '衣服': '件', '猫': '只', '狗': '只'}   # noun -> required measure word (instead of the all-purpose 个)
QUESTION_WORDS = ['什么', '谁', '哪', '几', '多少', '怎么', '怎么样', '哪儿', '哪里']
LEXICAL_NEG = ['无条件', '无声', '放着大学不上', '识别', '淹没', '类别', '性价比', '不顾', '不禁', '不料', '不时', '不已', '不止', '不耐烦', '不停', '看不起', '好不', '不安', '不适', '不曾', '无疑', '无所谓', '自言自语', '恨不得', '不由得', '未必', '不成', '了不起', '不客气', '对不起', '没关系', '没事', '不好意思', '不见了', '不早了', '不同', '来不及', '不一样', '不错', '不久', '差不多', '不对', '特别', '别人', '别的', '不断', '不便', '不得不', '不如', '不满', '不过', '不管', '不论', '不光', '不仅', '无聊', '无论', '区别', '性别', '分别', '告别', '差别', '个别', '不利', '不幸', '不良', '不得了', '不小心', '不礼貌', '不少', '没电', '无数', '无限', '无奈', '无效', '无关', '无法', '不足', '不然', '不安', '不满意', '舍不得', '说不定', '要不']   # 别人 "other people" and 别的 "other" use 别 without a negative meaning
PAST_EN = r"\b(ate|bought|saw|heard|went|was|were|did|drank|had|got|said|took|came|made|read|wrote|studied|worked|lived|asked|called|finished|\w+ed)\b"
IRREGULAR_PAST = 'overcame|overtook|forgave|dreamt|ate|bought|saw|heard|went|drank|had|got|said|took|came|made|wrote|was|were|did|told|sent|gave|found|lost|left|met|paid|brought|taught|began|ran|sat|stood|forgot|knew|thought|felt|kept|won|fell|spoke|woke|rode|drove|broke|bit|read|blew|grew|drew|threw|wore|chose|swam|sang|slept|spent|sold|held|led|lay|fed|hid|shook|stole|flew|dug|rang|built|caught|cut|hurt|let|lit|meant|put|set|shut|sank|sat|sent|shot|slid|spun|stuck|swept|tore|understood|woke|lent|rose|beat|cast'
PAST_ADJ = {'congested', 'stored', 'developed', 'coloured', 'colored', 'produced', 'repaired', 'allowed', 'compared', 'detailed', 'steamed', 'grilled', 'roasted', 'baked', 'complicated', 'irritated', 'fried', 'succeed', 'exceed', 'proceed', 'varied', 'used', 'aged', 'related', 'pleased', 'satisfied', 'scared', 'worried', 'annoyed', 'relaxed', 'delighted', 'disappointed', 'tired', 'excited', 'interested', 'married', 'bored', 'surprised', 'crowded', 'need', 'seed', 'speed', 'red', 'bed', 'weed', 'indeed', 'hundred', 'thousand', 'based', 'connected', 'assured', 'united', 'limited', 'advanced', 'unlimited', 'crowded', 'needed', 'wicked', 'naked', 'sacred', 'hundred', 'shared', 'fixed', 'expected', 'recycled', 'boxed', 'imported', 'boiled', 'conflicted', 'balanced', 'hearted', 'skilled', 'devoted', 'absorbed', 'slanted', 'printed', 'unexpected', 'experienced'}


def meaning_checks(zh, en):
    out = []                                   # (severity, rule, message)
    e = en.lower().replace('’', "'")
    e_full = e                                                 # keeps "may" for the month check
    e = re.sub(r'\b(of|in|late|early|mid|by|since) may\b', r'\1 MONTH', e)
    e = re.sub(r'\bmay (\d)', r'MONTH \1', e)               # May 1st is a month, not "may"
    e = e.replace('excuse me', 'excuse')                       # "me" in "excuse me" is not the pronoun
    z = zh
    zc = strip_punct(zh)
    if re.search(r'\bboth\b|\bon two sides\b', e):
        zc = re.sub('两边|两旁|两侧|两岸|两头', 'XXX', zc)       # 两边 = both sides: the English says "both"
    if re.search(r'hundreds|thousands|several (hundred|thousand|dozen)|dozens|tens of', e):
        zc = re.sub('[几数好][十百千]|成百上千|成千上万|千家万户', 'XXX', zc)      # 几百年 = hundreds of years, not a number to compare
    zc = re.sub('二氧化碳|四川|千家万户|十足|再三', 'XXX', zc)
    if re.search('million', e):
        zc = re.sub('[零一二两三四五六七八九十百千几]+万', 'XXX', zc)     # 一百万 = a million
    zc = re.sub('[零一二三四五六七八九]{4}(?=年)', lambda m: 'XXX' if ''.join('零一二三四五六七八九'.index(c) and str('零一二三四五六七八九'.index(c)) or '0' for c in m.group(0)) in e else m.group(0), zc)      # 一九九八年 = 1998
    zc = re.sub('零花钱|零钱|零食|零件|千万|千克|十字路口|二维码|老百姓|百姓|百货|四处|四周|四面|五颜六色', 'XXX', zc).replace('二手', '旧手')   # 二 in 二手 / 二维码 is not a number       # 零 here is part of the word, not the number 0

    # want / would like
    if re.search(r"\b(want|wants|wanted|would (?:you |he |she |they )?like|'d like|wish)\b", e) and not re.search('想|要|希望|愿|祝', z):
        out.append(('ERROR', 'meaning', 'English says "want / would like" but the Chinese has no 想 or 要'))
    if re.search('想', re.sub('理想|梦想|想法|感想|思想|联想|想象|想起', '', z)) and not re.search(r"want|would (?:you |he |she |they )?like|'d like|think|thought|miss|feel|plan|wish|going to|will|need|hope", e):
        out.append(('WARN', 'meaning', '想 in the Chinese but no want/think/miss in the English'))
    if re.search('要', re.sub('不要|需要|重要|主要|只要|要求|必要|要是|想要|要不是|要不', '', z)) and not re.search(r"want|would (?:you |he |she |they )?like|'d like|need|will|going to|about to|have|take|'ll|must|should|order|get|require|has to|had to|supposed to", e):
        out.append(('WARN', 'meaning', '要 in the Chinese but no want/need/will in the English'))
    # habitual vs offer
    if re.search(r'^(would you|do you want|would he|would she)\b', e) and not re.search('想|要|可以|愿意', z):
        out.append(('ERROR', 'meaning', 'English is an offer ("would you / do you want") but the Chinese is a plain habit question (needs 想/要)'))

    # can / may
    z_pot = re.search('[听看吃找买做写说记搬拿读喝走跑学爬睡等想受抬打提挤忘忍放][得不](懂|见|清楚|完|到|住|动|起|出|好|对|会|了|通|着|上|进|下)', z)     # 听得懂 / 听不懂: the 得 / 不 + result form already means can / cannot
    z_pot = z_pot or re.search('[一-龥]不(了|成|住|动|起|到|完|下|开|好|出|上|进|清|懂|见|及|过|掉|着|去|来|得)|[一-龥]得(了|住|动|起|到|完|下|开|出|上|进|懂|见|及|过|走)|不禁|忍不住|不得|不许|以便|难以|无法|未必|得以', z)      # the same with the verbs of HSK 6
    if re.search(r"\b(can|can't|cannot|could|able to|may|allowed|know how)\b", e) and not re.search('会|能|可以|可见|懂得|无法|允许|没法|没办法', z) and not z_pot and not re.search('知道怎么|不知怎么|懂怎么', z):
        out.append(('ERROR', 'meaning', 'English says can/may/able but the Chinese has no 会 / 能 / 可以'))
    z_modal = re.sub('开会|会议|晚会|运动会|机会|一会儿|一会|社会|会话|开会|学会|懂得|会员|家长会|大会|会面|聚会|宴会|舞会|约会|能力|误会|可能性|会上|会场|会后|会前|国会|协会|商会|博览会|展览会|发布会|座谈会|研讨会|能源|能量|才能|本能|性能|功能|智能|技能|职能|万能|能干|省会|体会', '', z)       # 会 inside these words is not the modal verb
    if re.search('会|能|可以', z_modal) and not re.search(r"can|could|able|may|allowed|know how|will|would|might|should|be able|please|fine|okay|\bok\b|all right|alright|either|good at|skilled|clever at|great at|capable", e):
        out.append(('WARN', 'meaning', '会/能/可以 in the Chinese but no can/may/will in the English'))

    # negation
    zneg = re.sub(r'早不([^，]{1,2})，?晚不\1', '', z)      # 早不来，晚不来 = of all the times to come (HSK 6)
    for p in LEXICAL_NEG:
        zneg = zneg.replace(p, '')
    zneg = re.sub(r'(.{1,2})[不没]\1', '', zneg)   # A-not-A questions: 是不是, 有没有, 喜欢不喜欢
    zneg = zneg.replace('不要', '不要')
    en_neg = re.search(r"\b(not|no|never|don't|doesn't|isn't|aren't|won't|can't|cannot|didn't|nothing|nobody|without|isn't)\b|n't", re.sub(r"\boh,? no\b", "", e, flags=re.I))
    en_neg_soft = re.search(r"\b(unhappy|unpleasant|unable|unwell|uncomfortable|unfriendly|stopped|stops?|hardly|any more|anymore|no longer|dislike|dislikes|disliked|instead of|neither)\b", e)   # 不开心 "unhappy", 不说话了 "stopped talking"
    if re.search('不|没|别|无', zneg) and not en_neg and not en_neg_soft and not re.search(r"\b(don't|do not|never|few|little|nothing|nobody)\b", e):
        # 没有 meaning "don't have" always shows up as a negative; 没 in 没事 is stripped above
        out.append(('ERROR', 'meaning', 'Chinese has a negative (不/没) but the English has no negative'))
    if en_neg and not re.search('不|没|别|无|少|才|未|免|难以|除非|净|哪有|早就', z) and not re.search(r'\bno problem\b', e):      # 才 can be "not until" in English
        out.append(('ERROR', 'meaning', 'English has a negative but the Chinese has no 不/没/别'))

    # pronouns (Chinese -> English)
    zp = re.sub(r'你好|您好|你们好|大家好|其他|他人|自我|你一.，?我一.', '', z)      # 你一句我一句: everyone in turn
    for pz, pat in PRONOUN_MAP:
        if pz in zp:
            if not re.search(pat, e):
                out.append(('ERROR', 'meaning', '%s in the Chinese but no matching pronoun in the English' % pz))
            zp = zp.replace(pz, '')
    imperative = re.match(r"^(please |let's |have |come |take |go |listen|sit |look |wait|read |write |say |speak |eat |drink |try |give |call |ask |tell |stop|don't|do not|be |buy |open |close |turn )", e)
    for pz, pat in SINGLE_PRON:
        if pz in zp and not re.search(pat, e) and not (imperative and pz in '你您'):
            out.append(('ERROR', 'meaning', '%s in the Chinese but no matching pronoun in the English' % pz))
    # pronouns (English -> Chinese), only for the clear ones
    # (possessives like "his room" are often left out in Chinese, so only subject pronouns are checked this way)
    if re.search(r"\b(he|she)\b", e) and not re.search('他|她', z):
        out.append(('WARN', 'meaning', 'English has he/she but the Chinese has no 他/她'))
    if re.search(r"\bi\b|\bi'm\b", e) and '我' not in z and not re.search('恐怕|祝', z):
        out.append(('WARN', 'meaning', 'English has "I" but the Chinese has no 我'))
    if (re.search(r"\bwe\b", e) or (re.search(r"\blet's\b", e) and '吧' not in z)) and not re.search('我们|咱们', z):
        out.append(('WARN', 'meaning', 'English has "we" but the Chinese has no 我们'))

    # question marks and 吗
    if zh.count('？') != en.count('?'):
        out.append(('ERROR', 'meaning', 'question mark count differs between Chinese (%d) and English (%d)' % (zh.count('？'), en.count('?'))))
    if any('吗' in seg and any(q in re.sub('什么时候', '', seg) for q in QUESTION_WORDS) for seg in re.split('[。！？!?；]', zh)):   # one sentence at a time: 在哪儿？…吗？ are two questions
        out.append(('WARN', 'meaning', '吗 together with a question word: usually a mistake (unless 什么/哪 means "some/any")'))
    if '吗' in z and re.search(r'(.{1,2})[不没]\1', z):
        out.append(('ERROR', 'meaning', '吗 together with an A-not-A question'))

    # times, dates, numbers
    e_t = e.replace('the day before yesterday', 'dbyx').replace('day before yesterday', 'dbyx').replace('the day after tomorrow', 'datx').replace('day after tomorrow', 'datx')
    for tz, pat in TIME_WORDS:
        if tz in z and not re.search(pat, e_t):
            out.append(('ERROR', 'meaning', '%s in the Chinese but the English does not say it' % tz))
    for pat, tz in EN_TIME_BACK:
        if re.search(pat, e_t) and tz not in z:
            out.append(('ERROR', 'meaning', 'English says "%s" but the Chinese has no %s' % (pat.strip('\\b'), tz)))
    if 'per cent' in e:
        zc = re.sub('([一二两三四五六七八九])成(?![功为立长语本年绩熟果])', r'\1十', zc)      # 八成 = 80 per cent
    zvals = set()
    if re.search(r'thousand', e):                # 五万 = fifty thousand: one number, 50000
        for m in re.finditer('([一二两三四五六七八九十])万(?![一二三四五六七八九])', zc):
            if parse_cn(m.group(1)) * 10000 in en_number_set(en):
                zvals.add(parse_cn(m.group(1)) * 10000)
                zc = zc.replace(m.group(0), 'XXX', 1)
    if '俩' in z:
        zvals.add(2)         # 俩 = 两个
    for m in re.finditer(r'([零一二两三四五六七八九十百千]+)分之([零一二两三四五六七八九十百千]+)', zc):
        if m.group(1) != '百':                # 百分之九十 is 90%: only the 90 counts (百 alone read as 0, 8 Dec)
            zvals.add(parse_cn(m.group(1)))      # 三分之一: both numbers count (the English says "one third")
        zvals.add(parse_cn(m.group(2)))
    zc = re.sub(r'([零一二两三四五六七八九十百千]+)分之([零一二两三四五六七八九十百千]+)', 'XXX', zc)
    zord = set()
    for m in re.finditer(r'[零一二两三四五六七八九十百千]+', zc):
        s, st, ed = m.group(0), m.start(), m.end()
        before = zc[st - 1] if st > 0 else ''
        after = zc[ed] if ed < len(zc) else ''
        if (before in '第期' and before) or (before == '周' and (not after or after not in '次个天年')):
            zord.add(parse_cn(s))
            continue   # 第一, 星期五: ordinals and weekdays are not counted (but the English may spell them: page ten)
        if after in '月号日点' and after:
            continue
        if after == '分' and not zc[ed:ed + 2] == '分钟' and (before == '点' or s in ('十', '百', '千')):
            continue      # 三点二十分 is a time and 十分 means "very"; 六十分 is 60 points, so it counts
        if len(s) >= 2 and not re.search('[零十百千]', s):       # 两三个, 七八天, 一两次: two numbers side by side = "about", each one counts
            for ch in s:
                if parse_cn(ch) != 1:
                    zvals.add(parse_cn(ch))
            continue
        v = parse_cn(s)
        if v == 1:
            continue
        zvals.add(v)
    # times and dates
    for m in re.finditer(r'([零一二两三四五六七八九十]+)点(半|([零一二三四五六七八九十]+)分)?', zc):
        zvals.add(parse_cn(m.group(1)))
        if m.group(2) == '半':
            if not re.search(r'half|:30|thirty', e):
                out.append(('ERROR', 'meaning', '半 in the time but the English does not say half past / :30'))
        elif m.group(3):
            zvals.add(parse_cn(m.group(3)))
    for m in re.finditer(r'([零一二三四五六七八九十]+)月', zc):
        mo = parse_cn(m.group(1))
        if not (1 <= mo <= 12) or MONTHS[mo - 1] not in e_full:
            if 1 <= mo <= 12:
                out.append(('ERROR', 'meaning', 'month %s should be %s in the English' % (m.group(1), MONTHS[mo - 1].title())))
    for m in re.finditer(r'月([零一二三四五六七八九十]+)[号日]', zc):
        zvals.add(parse_cn(m.group(1)))
    for m in re.finditer(r'([零一二三四五六七八九十]+)[号日]', zc):
        zvals.add(parse_cn(m.group(1)))
    evals = en_number_set(re.sub(r'hundred million|million|billion', '', re.sub(r'second-hand|second hand|secondhand', 'used', en, flags=re.I)) if '亿' in z else re.sub(r'second-hand|second hand|secondhand', 'used', en, flags=re.I))
    evals.discard(1)
    for v in zvals:
        if v != 1 and v not in evals:
            out.append(('ERROR', 'meaning', 'number %d in the Chinese is not in the English' % v))
    month_nums = set()
    for m in re.finditer(r'([零一二三四五六七八九十]+)月', zc):
        month_nums.add(parse_cn(m.group(1)))
    for v in evals:
        if v not in zvals and v not in zord and v not in (1,) and not ('其次' in z and v == 2) and not any(w in e for w in ('half',)):
            out.append(('WARN', 'meaning', 'number %d in the English is not in the Chinese' % v))
    if '半' in z.replace('半天', '').replace('半夜', '').replace('半路', '').replace('半岛', '') + ('半天' if '半天' in z and not re.search(r'\bages\b|long time|a while|for hours|half a day|half day|all day', e) else '') and not re.search(r'half|:30|thirty', e):
        out.append(('ERROR', 'meaning', '半 in the Chinese but the English does not say half'))
    if re.search(r'\bhalf\b', e) and '半' not in z:
        out.append(('ERROR', 'meaning', 'English says half but the Chinese has no 半'))

    # measure words
    for noun, needs in MEASURE_NEEDS.items():
        if re.search('[零一二两三四五六七八九十几]个' + noun, z):
            out.append(('ERROR', 'meaning', '%s takes the measure word %s, not 个' % (noun, needs)))
    for mw, nouns in (('本', '书字词笔杂'), ('件', '衣事'), ('口', '人')):
        for m in re.finditer(r'[零一二两三四五六七八九十几]' + mw + r'(.)', zc):
            nxt = m.group(1)
            ok = nxt in nouns or (mw == '口' and zc[m.end() - 1:m.end() + 1] in ('流利', '气')) or (mw == '件' and (nxt in '新衬大小好礼快' or zc[m.end() - 1:m.end() + 1] in ('上衣', '大衣', '雨衣'))) or (mw == '本' and zc[m.end() - 1:m.end() + 1] == '关于')
            if mw == '口' and nxt not in '人' and zc[m.end() - 1:m.end() + 1] not in ('流利', '气'):
                ok = False
            if not ok and not (mw == '本' and nxt in '新好小大老旧厚薄二'):
                out.append(('WARN', 'meaning', 'measure word %s followed by %s: check it fits' % (mw, nxt)))

    # please, thanks, sorry, hello
    if re.search(r'\bplease\b', e) and '请' not in z:
        out.append(('ERROR', 'meaning', 'English says please but the Chinese has no 请'))
    if re.search(r'\bthank', e) and '谢' not in z and not (re.search(r'thanks to', e) and re.search('亏|靠|因为|由于', z)):
        out.append(('ERROR', 'meaning', 'English says thanks but the Chinese has no 谢'))
    if re.search(r'\bsorry\b', e) and not re.search('对不起|不好意思|抱歉', z):
        out.append(('ERROR', 'meaning', 'English says sorry but the Chinese has no 对不起'))
    if '请' in z.replace('聘请', '').replace('请问', '').replace('请假', '').replace('请客', '').replace('邀请', '').replace('申请', '').replace('请求', '') and not re.search(r'please|invite|ask|excuse', e):
        out.append(('WARN', 'meaning', '请 in the Chinese but no please/invite in the English'))

    # tense hints
    e = e.replace('had better', 'HADBETTER')
    e_tense = re.sub(r"\b(?:is|are|am|be|'s|'re|'m)\s+(?:(?:\w+ly|often|usually|always|also|not|never|still|just)\s+)?(?:\w+ed|made up)\b", ' ', e)       # "is loved", "are interested": a present passive or state, not a past tense
    e_tense = e_tense.replace('made up', ' ')
    e = e.replace('made up', 'MADEUP')
    e = re.sub(r"\b(?:is|are) said\b", 'IS REPORTED', e)       # "it is said" (据说) is not a past tense
    toks_past = [w for w in re.findall(r"[a-z]+", e_tense) if re.fullmatch(r'\w+ed', w) and w not in PAST_ADJ] + [w for w in re.findall(r'[a-z]+', e) if w in ('ate', 'bought', 'saw', 'heard', 'went', 'drank', 'had', 'got', 'said', 'took', 'came', 'made', 'wrote', 'was', 'were', 'did')]
    if toks_past and re.search(r'\bif\b', e) and re.search('如果|假如|要是|要不是|假设|若', z):
        toks_past = []      # "if I were / if you had": the English past is the unreal conditional, not a past time
    if toks_past and not re.search('了|没|曾|当年|古代|那个年代|那时|过去|昨天|昨晚|前天|去年|上个|上星期|过|以前|从前|当时|后来|小时候|是.*的|看见|听见|才|已经|刚|以为|听说', z) and not re.search(r"\b(has|have|had been)\b", e):
        out.append(('WARN', 'meaning', 'English is in the past (%s) but the Chinese has no 了 or past time word' % toks_past[0]))
    if '了' in z.replace('了解', '').replace('别忘了', '').replace('不要忘了', '').replace('为了', '').replace('除了', '').replace('极了', '').replace('怎么了', '').replace('多了', '').replace('死了', '').replace('不了', '').replace('得了', '').replace('充满了', '').replace('不得了', '').replace('了不起', '').replace('想起了', '想起').replace('记载了', '记载').replace('讲述了', '讲述').replace('介绍了', '介绍').replace('描写了', '描写').replace('反映了', '反映') and '太' not in z and not re.search(r"\b(\w+ed|" + IRREGULAR_PAST + r"|is now|are now|has|have|already|now|'s|turned|become|became|got|over|finished|ill|sick|snowed|raining|late|broken|any more|anymore|any longer|no longer|getting|growing|about to|going to|stop|get to|arrive|arrives|arriving|arrival|reach|reaches|come to|soon)\b", e):
        out.append(('WARN', 'meaning', '了 in the Chinese: English shows no completed action or change of state'))
    # ZH 在 + verb = in progress
    if re.search('正在|(?<![不要])在(看|吃|喝|做|写|读|听|打|找|玩|睡|说话)', z) and not re.search(r'\b\w+ing\b|\bright now\b|\bat\b|\bin\b', e):
        out.append(('WARN', 'meaning', '在 + verb (in progress) but the English has no -ing form'))
    return out


# ---------------------------------------------------------------- style
def style_checks(zh, en):
    out = []
    if not re.search(r'[。？！]$', zh.strip()):
        out.append(('WARN', 'style', 'Chinese does not end with 。？！'))
    if en and not re.search(r'[.?!")]$', en.strip()):
        out.append(('WARN', 'style', 'English does not end with punctuation'))
    if en and not re.match(r'[A-Z"]', en.strip()):
        out.append(('WARN', 'style', 'English does not start with a capital letter'))
    return out


# ---------------------------------------------------------------- level
def load_vocab(dataset_path, level, official_dir):
    higher, allowed = {}, set(NAMES)
    if dataset_path and os.path.exists(dataset_path):
        for w in json.load(open(dataset_path, encoding='utf-8')):
            lv = [int(t.split('-')[1]) for t in w['level'] if t.startswith('newest-') and t.split('-')[1].isdigit()]
            if t.startswith('newest-7') if False else False:
                pass
            lv2 = [7 if t == 'newest-7' else int(t.split('-')[1]) for t in w['level'] if t.startswith('newest-')]
            if not lv2:
                continue
            m = min(lv2)
            if m <= level:
                allowed.add(w['simplified'])
            else:
                higher[w['simplified']] = m
    for n in range(1, level + 1):
        for fn in os.listdir(official_dir):
            if re.match(r'hsk%d-official.*\.txt$' % n, fn):
                for l in open(os.path.join(official_dir, fn), encoding='utf-8'):
                    if l.strip():
                        allowed.add(l.strip())
    extra = os.path.join(official_dir, 'allowed-extra.tsv')
    if os.path.exists(extra):
        for line in open(extra, encoding='utf-8'):
            p = line.rstrip('\n').split('\t')
            if p and p[0] and not line.startswith('#'):
                allowed.add(p[0])
    return allowed, higher


def segment(zh, allowed, higher):
    """Cheapest split into words: allowed word = 0, higher-level word = 1, unknown single character = 3."""
    text = ''.join(c for c in zh if c not in PUNCT_ZH and not c.isspace() and not c.isascii())
    n = len(text)
    best = [(0, [])] + [None] * n
    for i in range(1, n + 1):
        cands = []
        for j in range(max(0, i - 6), i):
            w = text[j:i]
            if best[j] is None:
                continue
            if w in allowed:
                cost = 0
            elif w in higher and len(w) > 1:
                cost = 1
            elif len(w) == 1:
                cost = 3
            else:
                continue
            cands.append((best[j][0] + cost, len(best[j][1]) + 1, best[j][1] + [w]))
        if cands:
            c = min(cands, key=lambda x: (x[0], x[1]))
            best[i] = (c[0], c[2])
    return best[n][1] if best[n] else list(text)


# ---------------------------------------------------------------- pinyin
TONE_MARKS = {'ā': ('a', 1), 'á': ('a', 2), 'ǎ': ('a', 3), 'à': ('a', 4), 'ē': ('e', 1), 'é': ('e', 2), 'ě': ('e', 3), 'è': ('e', 4),
              'ī': ('i', 1), 'í': ('i', 2), 'ǐ': ('i', 3), 'ì': ('i', 4), 'ō': ('o', 1), 'ó': ('o', 2), 'ǒ': ('o', 3), 'ò': ('o', 4),
              'ū': ('u', 1), 'ú': ('u', 2), 'ǔ': ('u', 3), 'ù': ('u', 4), 'ǖ': ('v', 1), 'ǘ': ('v', 2), 'ǚ': ('v', 3), 'ǜ': ('v', 4), 'ü': ('v', 0),
              'ń': ('n', 2), 'ň': ('n', 3), 'ǹ': ('n', 4)}


def split_display(py, exp):
    """Cut the displayed pinyin into syllables, guided by the expected toneless syllables. Returns list of (letters, tone) or None."""
    s = re.sub(r"[\s'.,!?;:\"—/-]", '', py)
    letters, tones = [], []
    for ch in s.lower():          # a capital letter with a tone mark (Āyí at the start of a sentence) counts as its small letter
        if ch in TONE_MARKS:
            base, t = TONE_MARKS[ch]
            letters.append(base)
            tones.append(t)
        else:
            letters.append(ch.lower())
            tones.append(0)
    res, pos = [], 0
    for syl in exp:
        if syl == 'er' and pos < len(letters) and letters[pos] == 'r' and (pos + 1 >= len(letters) or letters[pos + 1] != 'e'):
            res.append(('r', tones[pos]))   # erhua written as r
            pos += 1
            continue
        L = len(syl)
        if ''.join(letters[pos:pos + L]) != syl:
            return None
        t = next((tones[k] for k in range(pos, pos + L) if tones[k]), 0)
        res.append((syl, t))
        pos += L
    if pos != len(letters):
        return None
    return res


def load_reviewed():
    out = {}
    p = os.path.join(ROOT, 'content', 'pinyin-reviewed.tsv')
    if os.path.exists(p):
        for line in open(p, encoding='utf-8'):
            if line.strip() and not line.startswith('#'):
                f = line.rstrip('\n').split('\t')
                if len(f) >= 2:
                    out.setdefault(f[0], []).append(f[1])      # a character may have several reviewed readings (得: de, děi, dé)
    return out


REVIEWED = load_reviewed()
ONE_WORDS = ['一样', '一共', '一边', '一定', '一般', '一直', '一起', '一块', '一会', '一半', '一些', '一下', '一点', '一切']   # 一块儿 and 一会儿 are matched by their first two characters


def _pinyin_variant(chars, py, pick):
    """One reading of the sentence from pypinyin; `pick` maps a position to the reviewed reading for that character."""
    zc = ''.join(chars)
    exp = lazy_pinyin(zc, style=Style.TONE3, v_to_u=False, neutral_tone_with_five=True)
    for k, r in pick.items():
        exp[k] = r
    exp_syl = [re.sub(r'\d', '', x).replace('ü', 'v') for x in exp]
    exp_syl = ['shei' if chars[k] == '谁' else x for k, x in enumerate(exp_syl)]
    exp_tone = [int(re.findall(r'\d', x)[0]) if re.findall(r'\d', x) else 0 for x in exp]
    exp_tone = [0 if t == 5 else t for t in exp_tone]
    for k, ch in enumerate(chars):          # 只 is the measure word zhī in 这只猫, 那只狗, 哪只, 几只 (pypinyin reads it zhǐ "only")
        if ch == '只' and k > 0 and chars[k - 1] in '这那哪几每' and (k + 1 >= len(chars) or chars[k + 1] not in '是有能会想要好在可需用知爱喜吃去来看说做'):
            exp_tone[k] = 1
    disp = split_display(py, exp_syl)
    if disp is None:
        return [('ERROR', 'pinyin', 'pinyin letters do not match pypinyin (%s)' % ' '.join(exp))]
    out = []
    # 不 is bú before a fourth tone and bù before the others; the words that start with 一 (一样, 一共, 一边 ...) are yí before a fourth tone and yì before the others
    zc = ''.join(chars)
    one_at = set()
    for w in ONE_WORDS:
        for m in re.finditer(re.escape(w), zc):
            if m.start() > 0 and zc[m.start() - 1] in '万统唯同第十零二三四五六七八九':
                continue          # 万一下雨: this 一 ends 万一 and keeps tone 1, as in 统一 唯一 同一 第一
            one_at.add(m.start())
    for k, (syl, t) in enumerate(disp):
        if k + 1 >= len(disp) or t == 0 or disp[k + 1][1] == 0:
            continue
        nt = disp[k + 1][1]
        if chars[k] == '不':
            want = 2 if nt == 4 else 4
        elif k in one_at:
            want = 2 if nt == 4 else 4
        else:
            continue
        if t != want:
            out.append(('WARN', 'pinyin', 'tone change: %s before a tone-%d syllable should be tone %d, shown %d' % (chars[k], nt, want, t)))
    for k, ((syl, t), et) in enumerate(zip(disp, exp_tone)):
        ch = chars[k]
        if t == et or t == 0 or ch in '不一' or (et == 0):
            continue
        if ch in '个了的们吗吧呢么':
            continue
        out.append(('WARN', 'pinyin', 'tone differs at %s: shown %s, pypinyin %s' % (ch, t, et)))
    return out


def _greedy_pick(chars, py):
    """For a long text: walk along the shown pinyin and, at a character that has reviewed readings, take the reading that matches what is shown (letters first, then tone)."""
    s = re.sub(r"[\s'.,!?;:\"—/-]", '', py)
    letters, tones = [], []
    for ch in s.lower():
        if ch in TONE_MARKS:
            letters.append(TONE_MARKS[ch][0])
            tones.append(TONE_MARKS[ch][1])
        else:
            letters.append(ch)
            tones.append(0)
    exp = lazy_pinyin(''.join(chars), style=Style.TONE3, v_to_u=False, neutral_tone_with_five=True)
    pick, pos = {}, 0
    for k, ch in enumerate(chars):
        cands = [(None, exp[k])] + [(r, r) for r in REVIEWED.get(ch, [])]
        hits = []
        for r, full in cands:
            syl = re.sub(r'\d', '', full).replace('ü', 'v')
            tone = int((re.findall(r'\d', full) or ['0'])[0])
            tone = 0 if tone == 5 else tone
            if syl == 'er' and pos < len(letters) and letters[pos] == 'r' and (pos + 1 >= len(letters) or letters[pos + 1] != 'e'):
                hits.append((r, 1, tone))
            elif ''.join(letters[pos:pos + len(syl)]) == syl:
                hits.append((r, len(syl), tone))
        if not hits:
            return pick            # the letters stop matching here: let the normal check report it
        shown = next((tones[j] for j in range(pos, pos + hits[0][1]) if tones[j]), 0)
        best = next((h for h in hits if h[2] == shown), hits[0])
        if best[0]:
            pick[k] = best[0]
        pos += best[1]
    return pick


def pinyin_check(zh, py):
    if not py:
        return []
    chars = [c for c in zh if c not in PUNCT_ZH and not c.isspace()]
    best = _pinyin_variant(chars, py, {})
    if not best:
        return best
    # Characters with a reviewed reading (content/pinyin-reviewed.tsv) may be shown with either reading; take the reading that fits.
    spots = [k for k, c in enumerate(chars) if c in REVIEWED]
    if len(spots) > 6:
        # a long passage has too many reviewed characters (了 都 地 长 ...) to try every combination: read the shown pinyin from left to right instead
        pick = _greedy_pick(chars, py)
        if pick:
            best = _pinyin_variant(chars, py, pick)
        return best
    if spots and len(spots) <= 6:
        import itertools
        for choice in itertools.product(*[[None] + REVIEWED[chars[k]] for k in spots]):
            pick = {k: r for k, r in zip(spots, choice) if r}
            res = _pinyin_variant(chars, py, pick)
            if (len(res), any(f[0] == 'ERROR' for f in res)) < (len(best), any(f[0] == 'ERROR' for f in best)):
                best = res
            if not best:
                break
    return best


# ---------------------------------------------------------------- gloss coverage
STOP = set('to a an the of in on for be one something someone it is as with your by used also before after its and or at from into than that this these those you your his her their my me i we us'.split())


def gloss_keys(gloss, extra):
    keys = set()
    for w in re.findall(r"[a-z]+", re.sub(r'\(.*?\)', ' ', gloss.lower())):
        if w not in STOP and len(w) >= 3:
            keys.add(w)
    for w in extra:
        keys.add(w.strip().lower())
    return keys


IRREG_FORMS = {w.split(':')[0]: tuple(w.split(':')[1].split('|')) for w in (
    'take:took|taken lead:led freeze:froze|frozen hold:held break:broke|broken get:got|gotten see:saw|seen go:went|gone give:gave|given '
    'run:ran find:found buy:bought speak:spoke|spoken begin:began|begun lose:lost send:sent think:thought teach:taught write:wrote|written '
    'eat:ate|eaten drink:drank|drunk sit:sat stand:stood tell:told say:said make:made come:came know:knew|known feel:felt keep:kept '
    'leave:left meet:met pay:paid bring:brought build:built catch:caught choose:chose|chosen draw:drew|drawn drive:drove|driven fall:fell|fallen '
    'fly:flew|flown forget:forgot|forgotten grow:grew|grown hide:hid|hidden rise:rose|risen sell:sold shake:shook|shaken shoot:shot '
    'sing:sang|sung sleep:slept spend:spent steal:stole swim:swam throw:threw|thrown understand:understood wake:woke|woken wear:wore|worn win:won '
    'overtake:overtook|overtaken'.split())}


def en_has_key(en_tokens, key):
    k = key.lower()
    stems = {k[:-1] if k.endswith('e') and len(k) > 3 else k}
    if k.endswith('y') and len(k) > 3:
        stems.add(k[:-1])                      # enemy -> enemies, pastry -> pastries
    stems = {s if len(s) >= 3 else k for s in stems}
    forms = IRREG_FORMS.get(k, ())             # irregular verbs: take -> took, lead -> led
    return any(t == k or t in forms or any(t.startswith(s) for s in stems) for t in en_tokens)


def load_words_for_gloss(level):
    p = os.path.join(ROOT, 'data', 'hsk%d-words.js' % level)
    if not os.path.exists(p):
        return {}
    txt = open(p, encoding='utf-8').read()
    body = txt[txt.index('['):txt.rindex(']') + 1]
    data = json.loads(body)
    return {w['zh']: w for w in data}


# ---------------------------------------------------------------- self test
SELFTEST_BAD = [
    ('你喝热茶吗？', 'Do you want hot tea?', 'meaning'),
    ('好的。你想喝热茶吗？', 'Okay. Would you like hot tea?', None),
    ('你吃东西吗？', 'Would you like something to eat?', 'meaning'),
    ('我有三个书。', 'I have three books.', 'meaning'),
    ('我有两只书。', 'I have two books.', None),   # not covered by rule table on purpose: documented limitation
    ('我想去中国。', 'I go to China.', 'meaning'),
    ('他是我的老师。', 'She is my teacher.', 'meaning'),
    ('我们都是学生。', 'They are all students.', 'meaning'),
    ('我不是老师。', 'I am a teacher.', 'meaning'),
    ('现在是八点零五分。', 'It is 8:15 now.', 'meaning'),
    ('明天你去学校吗？', 'Did you go to school yesterday?', 'meaning'),
    ('你是学生吗？', 'You are a student.', 'meaning'),
    ('你想吃什么吗？', 'What do you want to eat?', 'meaning'),
    ('请坐。', 'Sit down.', 'meaning'),
]
SELFTEST_GOOD = [
    ('你想喝热茶吗？', 'Would you like hot tea?'), ('我有三本书。', 'I have three books.'), ('谢谢！——不客气。', "Thank you! You're welcome."),
    ('今天是十月三十号。', 'Today is October 30th.'), ('现在七点半。', 'It is half past seven now.'), ('我会说一点儿汉语。', 'I can speak a little Chinese.'),
    ('我有一只猫。', 'I have a cat.'), ('你好，我叫小明。', 'Hello, my name is Xiaoming.'),
]


def selftest():
    fails = 0
    for zh, en, expect in SELFTEST_BAD:
        found = [f for f in meaning_checks(zh, en) if f[0] == 'ERROR' or f[0] == 'WARN']
        if expect and not found:
            print('SELFTEST FAIL: not caught:', zh, '/', en)
            fails += 1
        elif expect is None and found and zh == '好的。你想喝热茶吗？':
            print('SELFTEST FAIL: false alarm on a correct pair:', zh, '/', en, found)
            fails += 1
    for zh, en in SELFTEST_GOOD:
        found = [f for f in meaning_checks(zh, en) if f[0] == 'ERROR']
        if found:
            print('SELFTEST FAIL: false alarm:', zh, '/', en, found)
            fails += 1
    # Words whose most common reading in the dictionary is NOT the one that goes with the meaning taught. The pinyin check accepts any
    # reading a dictionary lists, so these slipped through once (31 Oct 2026): 长 showed zhǎng for "long", 教 jiào for "to teach".
    READINGS = [('长', 'cháng'), ('教', 'jiāo'), ('地', 'de'), ('得', 'de'), ('过', 'guo / guò'), ('着', 'zhe'), ('一会儿', 'yíhuìr'), ('还是', 'háishi')]
    try:
        from pinyin_engine import Engine
        eng = Engine([w for w, _ in READINGS])
        for w, py in READINGS:
            if eng.word_py(w) != py:
                print('SELFTEST FAIL: %s should be read %s but the engine gives %s' % (w, py, eng.word_py(w)))
                fails += 1
    except Exception as e:
        print('SELFTEST FAIL: could not test readings:', e)
        fails += 1
    print('selftest: %s' % ('FAILED (%d)' % fails if fails else 'ok'))
    return fails


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('sentences', nargs='?')
    ap.add_argument('--level', type=int, default=1)
    ap.add_argument('--dataset', default='')
    ap.add_argument('--selftest', action='store_true')
    ap.add_argument('--quiet', action='store_true', help='only print ERRORs and the summary')
    ap.add_argument('--plain', action='store_true', help='the sentences were dumped with the 儿 endings switched off: plain forms (面条, 这里 ...) count as official words')
    ap.add_argument('--show-waived', dest='show_waived', action='store_true', help='also print the findings that a waiver hides')
    a = ap.parse_args()
    if a.selftest:
        sys.exit(1 if selftest() else 0)
    if not a.sentences:
        ap.error('give the sentences json (from tools/dump-sentences.js)')
    items = json.load(open(a.sentences, encoding='utf-8'))

    waivers = []
    wp = os.path.join(ROOT, 'content', 'check-waivers.tsv')
    if os.path.exists(wp):
        for line in open(wp, encoding='utf-8'):
            p = line.rstrip('\n').split('\t')
            if len(p) >= 3 and not line.startswith('#'):
                waivers.append((p[0], p[1], p[2], p[3] if len(p) > 3 else ''))   # optional 4th column: the Chinese the waiver is for (the same label is used by every level)

    allowed, higher = load_vocab(a.dataset, a.level, os.path.join(ROOT, 'content'))
    if a.plain:
        for line in open(os.path.join(ROOT, 'content', 'erhua.tsv'), encoding='utf-8'):
            if line.strip() and not line.startswith('#'):
                allowed.add(line.split('\t')[1])
    allowed_chars = {c for w in allowed for c in w}
    gwords = load_words_for_gloss(a.level)
    syn = {}
    sp = os.path.join(ROOT, 'content', 'gloss-synonyms.tsv')
    if os.path.exists(sp):
        for line in open(sp, encoding='utf-8'):
            p = line.rstrip('\n').split('\t')
            if len(p) >= 2 and not line.startswith('#'):
                syn.setdefault(p[0], []).extend(p[1].split(','))      # a headword may have several lines: they add up

    findings = []
    for it in items:
        zh, py, en, where = it['zh'], it.get('py', ''), it.get('en', ''), it['where']
        found = []
        # level
        for w in segment(zh, allowed, higher):
            if w in allowed:
                continue
            if it.get('levelOnly') and len(w) == 1 and w in allowed_chars:
                continue                                  # a single character quoted from a word of the level
            if w in higher:
                found.append(('ERROR', 'level', 'word above level %d: %s (level %d)' % (a.level, w, higher[w])))
            else:
                found.append(('ERROR', 'level', 'unknown or out-of-list character: %s' % w))
        if en and not it.get('levelOnly'):
            found += meaning_checks(zh, en)
            if not it.get('fragment'):
                found += style_checks(zh, en)   # phrases (打电话, 苹果) are not sentences
        if not it.get('levelOnly'):
            found += pinyin_check(zh, py)
        # gloss coverage
        if en and gwords and it.get('word') in gwords:
            toks = en_words(en)
            w = it['word']
            g = gwords[w]
            if g['pos'] in ('n', 'v', 'adj', 'time'):
                keys = gloss_keys(g['en'], syn.get(w, []))
                if keys and not any(en_has_key(toks, k) for k in keys):
                    found.append(('WARN', 'gloss', 'the word being taught, %s (%s), is not reflected in the English' % (w, g['en'])))
        for sev, rule, msg in found:
            waived = next((r for p, ru, r, need in waivers if (where == p or (where.startswith(p) and (p[-1] in ':.' or where[len(p)] in ':.'))) and ru == rule and (not need or need in zh)), None)   # a waiver for 懂 must not swallow 懂得 (found 5 Nov 2026)
            findings.append((sev, rule, where, zh, en, msg, waived))

    errors = [f for f in findings if f[0] == 'ERROR' and not f[6]]
    warns = [f for f in findings if f[0] == 'WARN' and not f[6]]
    waived = [f for f in findings if f[6]]
    for f in sorted(findings, key=lambda x: (x[0] != 'ERROR', x[1], x[2])):
        if f[6]:
            if a.show_waived:
                print('WAIVED [%s] %s\n    %s  /  %s\n    -> %s\n    waiver: %s' % (f[1], f[2], f[3], f[4], f[5], f[6]))
            continue
        if a.quiet and f[0] != 'ERROR':
            continue
        print('%s [%s] %s\n    %s  /  %s\n    -> %s' % (f[0], f[1], f[2], f[3], f[4], f[5]))
    print('\nchecked %d sentences: %d errors, %d warnings to review, %d waived' % (len(items), len(errors), len(warns), len(waived)))
    sys.exit(1 if errors else 0)


if __name__ == '__main__':
    main()
