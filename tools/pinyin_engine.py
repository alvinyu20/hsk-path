"""Shared pinyin engine: word pinyin, sentence pinyin with tone changes, and word splitting.

Used by build-words.py and build-grammar.py so every piece of content gets pinyin the same way.
Pinyin is generated (pypinyin + content/pinyin-overrides.tsv + rules for 不 and 一), never typed by hand.
"""
import os, re, tempfile
from math import log
import jieba
from pypinyin import lazy_pinyin, Style

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
C = os.path.join(ROOT, 'content')

NAMES = ['小明']
P_MAP = {'，': ',', '。': '.', '？': '?', '！': '!', '、': ',', '：': ':', '；': ';', '“': '"', '”': '"', '（': '(', '）': ')', '…': '...'}
NUMBER_PREV = '第月期十二三四五六七八九零'
DIGITS = '二三四五六七八九'
NUM_CHARS = '一二两三四五六七八九十百千零'
GEREN_AFTER = NUM_CHARS + '万每几'        # a token ending in one of these makes 个 a measure word (一个人, 每个人, 第一个人, 三十个人)
PROPER = {'中国', '中国人', '汉语', '中文', '小明', '美国', '日本', '西藏'}
DEI_PREV = {'我', '你', '他', '她', '它', '我们', '你们', '他们', '她们', '大家', '也', '还', '都', '就', '先', '再', '今天', '明天', '现在', '晚上', '早上', '下午', '中午', '以后'}   # before 得 these make it děi
ZHI_ONLY_NEXT = '是有能会想要好在可需用知爱喜吃去来看说做' + ''     # after 这/那 these start a verb, so 只 means "only"
ATTACH = {'们'}
TONES = {'ā': 1, 'ē': 1, 'ī': 1, 'ō': 1, 'ū': 1, 'ǖ': 1, 'á': 2, 'é': 2, 'í': 2, 'ó': 2, 'ú': 2, 'ǘ': 2,
         'ǎ': 3, 'ě': 3, 'ǐ': 3, 'ǒ': 3, 'ǔ': 3, 'ǚ': 3, 'à': 4, 'è': 4, 'ì': 4, 'ò': 4, 'ù': 4, 'ǜ': 4}
# words that are not in the HSK 1 list but are allowed in grammar lessons (explained in content/check-waivers.tsv)
EXTRA_TOKENS = ['杯']


# verbs that are said twice to mean "do it a little" (看看, 想想 ...); the second syllable is light
REDUP_VERBS = set('看走学想画问数听试说尝聊晒谈逛练')
# verbs said as V一V (走一走 "take a little walk"): the 一 between them is light, yi
V1V_VERBS = REDUP_VERBS | set('等洗读写找摸闻动坐跳笑查量比练算猜擦停歇讲念唱跑翻拍转挑选')
_PLAIN = {c: b for b, cs in {'a': 'āáǎà', 'e': 'ēéěè', 'i': 'īíǐì', 'o': 'ōóǒò', 'u': 'ūúǔù'}.items() for c in cs}


def strip_tone(syl):
    """xiǎng -> xiang (the light tone is written with no mark)."""
    return ''.join(_PLAIN.get(ch, ch) for ch in syl)


def tone_of(syl):
    for ch in syl:
        if ch in TONES:
            return TONES[ch]
    return 0


# words that start with 一 and are said "yì-" / "yí-" like 不 (a 一 that means the number one, as in 一月 or 第一, stays yī)
ONE_WORDS = {'一样', '一共', '一边', '一定', '一般', '一直', '一起', '一块儿', '一会儿', '一半', '一些', '一下', '一点儿', '一切'}


VOWEL_START = 'aeoāáǎàēéěèōóǒò'


def join_syl(sylls):
    """Joins the syllables of one word. A syllable that starts with a, e or o gets a separating apostrophe (shí'èr, kě'ài, nǚ'ér)."""
    out = ''
    for k, x in enumerate(sylls):
        if k and x[:1].lower() in VOWEL_START:
            out += "'"
        out += x
    return out


def cat_py(a, b):
    """Puts two pieces of pinyin together (shí + èr), with the apostrophe when the second one starts with a, e or o."""
    return a + ("'" if a and b[:1].lower() in VOWEL_START and a[-1] != "'" else '') + b


def sandhi_word(z, py):
    """不 and 一 at the start of a longer word change tone before the next syllable, as they do on their own:
    不 is bú before a fourth tone (不错 búcuò, 不但 búdàn, 不用 búyòng) and bù otherwise; 一 is yí before a fourth tone and yì before the others
    (一样 yíyàng, 一共 yígòng, 一边 yìbiān)."""
    if len(z) < 2 or not py:
        return py
    if z[0] == '不' and py[:2] in ('b\u00f9', 'b\u00fa'):
        return ('b\u00fa' if tone_of(py[2:]) == 4 else 'b\u00f9') + py[2:]
    if z[0] == '一' and z in ONE_WORDS and py[:2] in ('y\u012b', 'y\u00ec', 'y\u00ed'):
        t = tone_of(py[2:])
        if t == 4:
            return 'y\u00ed' + py[2:]
        if t in (1, 2, 3):
            return 'y\u00ec' + py[2:]
    return py


def read_tsv(path):
    rows = []
    with open(path, encoding='utf-8') as f:
        for n, line in enumerate(f, 1):
            line = line.rstrip('\n')
            if line.strip() and not line.startswith('#'):
                rows.append((n, line.split('\t')))
    return rows


class _Tokenizer(jieba.Tokenizer):
    """jieba's own cut, with its ties made deterministic.
    The weights here are 1000*len**3, so two ways of cutting a string often score exactly the same
    (马路|上 and 马|路上, 不但|是 and 不|但是, 常常|用 and 常|常用). jieba breaks such a tie towards the longer
    first word, but it compares floats, so adding any word to the dictionary could flip the result by
    rounding noise alone. Rounding the scores keeps the tie a tie and so the cut always goes to the longer first word."""
    def calc(self, sentence, DAG, route):
        N = len(sentence)
        route[N] = (0, 0)
        logtotal = log(self.total)
        for idx in range(N - 1, -1, -1):
            route[idx] = max((round(log(self.FREQ.get(sentence[idx:x + 1]) or 1) - logtotal + route[x + 1][0], 8), x)
                             for x in DAG[idx])


class _TokenizerRight(_Tokenizer):
    """The same cut with ties going to the shorter first word. Only used by tools/check-ties.py to find the sentences where a tie exists."""
    def calc(self, sentence, DAG, route):
        N = len(sentence)
        route[N] = (0, 0)
        logtotal = log(self.total)
        for idx in range(N - 1, -1, -1):
            best = max((round(log(self.FREQ.get(sentence[idx:x + 1]) or 1) - logtotal + route[x + 1][0], 8), -x) for x in DAG[idx])
            route[idx] = (best[0], -best[1])


class Engine:
    def __init__(self, official):
        self.official = list(official)
        self.overrides = {r[0]: r[1] for _, r in read_tsv(os.path.join(C, 'pinyin-overrides.tsv'))}
        self.wpy = {}
        for z in self.official:
            self.wpy[z] = self.overrides.get(z) or join_syl(lazy_pinyin(z, style=Style.TONE, v_to_u=True))
        entries = {}
        for z in self.official + NAMES + EXTRA_TOKENS:
            entries[z] = 1000 * len(z) ** 3
        for z in self.official + EXTRA_TOKENS:
            for ch in z:
                entries.setdefault(ch, 50)
        entries['你好'] = 10          # "你好吗" splits as 你 / 好 / 吗
        # words written solid that are not on the HSK list (每天, 前边, 外国人 ...): content/lexicon-words.tsv
        self.lex = {}
        lp = os.path.join(C, 'lexicon-words.tsv')
        if os.path.exists(lp):
            lvl = int(os.environ.get('LEVEL', '1'))
            for _, r in read_tsv(lp):
                if len(r) > 3 and r[3].strip().isdigit() and lvl < int(r[3]):
                    continue    # joined only from that level on: in an earlier level it would steal a cut (新手表, 和平常, 半天才)
                if r[0] and r[0] not in entries:
                    self.lex[r[0]] = r[1] if len(r) > 1 else ''
                    entries[r[0]] = 1000 * len(r[0]) ** 3 + 500
        # words that win a tie: 有时间 is 有 + 时间, not 有时 + 间 (content/segment-prefer.tsv)
        pp = os.path.join(C, 'segment-prefer.tsv')
        if os.path.exists(pp):
            for _, r in read_tsv(pp):
                if r[0] in entries:
                    entries[r[0]] += 1
        tmp = tempfile.NamedTemporaryFile('w', suffix='.txt', delete=False, encoding='utf-8')
        for k, v in entries.items():
            tmp.write('%s %d\n' % (k, v))
        tmp.close()
        self.tk = _Tokenizer(dictionary=tmp.name)
        self.tk.initialize()
        os.unlink(tmp.name)

    def word_py(self, z):
        if z in self.wpy:
            return sandhi_word(z, self.wpy[z])
        if self.lex.get(z):
            return sandhi_word(z, self.lex[z])
        if z in self.overrides:     # a reading fixed for a piece that is not a word on the list, e.g. 觉 jiào split off 睡觉 (睡了一个好觉)
            return sandhi_word(z, self.overrides[z])
        return sandhi_word(z, join_syl(lazy_pinyin(z, style=Style.TONE, v_to_u=True)))

    @staticmethod
    def _measure_geren(toks):
        """个人 (an individual) is on the HSK 5 list, so from HSK 5 on the cutter would join 一个人, 两个人, 每个人 into 个人.
        After a number, 每 or 几 the 个 is a measure word and 人 is "person": yí ge rén, měi ge rén (as at HSK 1 to 4)."""
        out = []
        for t in toks:
            if t == '个人' and out and out[-1][-1] in GEREN_AFTER:
                out += ['个', '人']
            else:
                out.append(t)
        return out

    @staticmethod
    def _fraction(toks):
        """之一 (one of) is on the HSK 5 list, so the cutter joins it in fractions: 三分之一 is sān fēn zhī yī, not sān fēn zhīyī."""
        out = []
        for t in toks:
            if t == '之一' and out and out[-1].endswith('分'):
                out += ['之', '一']
            else:
                out.append(t)
        return out

    def tokens(self, zh):
        return self._fraction(self._measure_geren([t for t in self.tk.cut(zh, HMM=False) if t.strip()]))

    def tokens_right(self, zh):
        """The cut with ties going the other way (see _TokenizerRight)."""
        if not hasattr(self, '_tk_right'):
            import copy
            self._tk_right = copy.copy(self.tk)
            self._tk_right.__class__ = _TokenizerRight
        return self._fraction(self._measure_geren([t for t in self._tk_right.cut(zh, HMM=False) if t.strip()]))

    def word_tokens(self, zh):
        return [t for t in self.tokens(zh) if t not in P_MAP and t not in ('—', '——')]

    def sentence(self, zh):
        """Returns (pinyin string, list of word tokens without punctuation)."""
        toks = self.tokens(zh)
        parts = []
        for ti, t in enumerate(toks):
            if t in P_MAP:
                parts.append(('p', t, P_MAP[t]))
            elif t in ('—', '——'):
                parts.append(('d', t, '—'))
            elif t == '了' and parts and parts[-1][0] == 'w' and parts[-1][1] == '不':
                parts.append(('w', t, 'liǎo'))        # verb + 不 + 了 (走不了, 吃不了): "cannot", read liǎo, not le
            elif (t == '了' and len(parts) >= 2 and parts[-1][0] == 'w' and parts[-1][1] == '得' and parts[-2][0] == 'w'
                  and (ti + 1 >= len(toks) or toks[ti + 1] in P_MAP or toks[ti + 1] in ('吗', '呢', '吧'))):
                parts.append(('w', t, 'liǎo'))        # verb + 得 + 了 at the end of a clause (吃得了吗, 做得了): "can", read liǎo
            elif t == '着' and len(parts) >= 2 and parts[-1][0] == 'w' and parts[-1][1] in ('不', '得') and parts[-2][0] == 'w':
                parts.append(('w', t, 'zháo'))        # verb + 不/得 + 着 (睡不着, 找不着, 睡得着): "can / cannot", read zháo, not zhe
            else:
                parts.append(('w', t, self.word_py(t)))
        merged = []
        for p in parts:
            if p[0] == 'd' and merged and merged[-1][0] == 'd':
                continue
            merged.append(p)
        parts = merged
        # numbers 11-99 are one word (shíèr, èrshí)
        i = 0
        while i < len(parts):
            p = parts[i]
            if p[0] == 'w' and p[1] == '十':
                lo = hi = i
                py = p[2]
                if i > 0 and parts[i - 1][0] == 'w' and parts[i - 1][1] in DIGITS:
                    lo = i - 1
                    py = cat_py(parts[i - 1][2], py)
                if i + 1 < len(parts) and parts[i + 1][0] == 'w' and parts[i + 1][1] in DIGITS + '一':
                    hi = i + 1
                    py = cat_py(py, 'yī' if parts[i + 1][1] == '一' else parts[i + 1][2])
                if hi > lo or lo < i:
                    parts[lo:hi + 1] = [('w', ''.join(x[1] for x in parts[lo:hi + 1]), py)]
                    i = lo
            i += 1
        # suffix 们 attaches to the word before
        i = 1
        while i < len(parts):
            if parts[i][0] == 'w' and parts[i][1] in ATTACH and parts[i - 1][0] == 'w':
                parts[i - 1] = ('w', parts[i - 1][1] + parts[i][1], parts[i - 1][2] + parts[i][2])
                del parts[i]
            else:
                i += 1
        # 只: zhī (the measure word) after a number, or after 几 这 那 哪 每 when a noun follows; zhǐ ("only") otherwise
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '只':
                prev = parts[i - 1][1] if i > 0 and parts[i - 1][0] == 'w' else ''
                nxt = parts[i + 1][1] if i + 1 < len(parts) and parts[i + 1][0] == 'w' else ''
                measure = bool(prev) and not prev.startswith(('星期', '礼拜')) and (prev[-1] in NUM_CHARS or (prev[-1] in '几这那哪每' and nxt[:1] not in ZHI_ONLY_NEXT))
                parts[i] = ('w', '只', 'zhī' if measure else 'zhǐ')
        # 过: guo (the "have done it before" particle, 去过 吃过) after a verb; guò (the verb: to spend time, to cross) before 得 马路 生日 日子 and at the start of a clause
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '过':
                nxt = parts[i + 1][1] if i + 1 < len(parts) and parts[i + 1][0] == 'w' else ''
                # at the start of a clause it is the verb (过了红绿灯 "once past the lights"): the particle always follows a verb
                first = i == 0 or parts[i - 1][0] != 'w'
                # the word entry lists both readings ("guo / guò"); a sentence gets exactly one
                # after a modal or a time word it is the verb too (只能过一天是一天, 每天过一天是一天): the particle never follows these
                prev = parts[i - 1][1] if i > 0 and parts[i - 1][0] == 'w' else ''
                verb_ctx = prev in ('能', '只能', '可以', '会', '要', '想', '每天', '才')
                parts[i] = ('w', '过', 'guò' if first or verb_ctx or nxt in ('得', '马路', '生日', '日子') else 'guo')
        # 调: diào (to transfer, the HSK 5 card); tiáo (to adjust) right before a size or level word: 调小 调大 调高 调低 调好
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '调':
                nxt = parts[i + 1][1] if i + 1 < len(parts) and parts[i + 1][0] == 'w' else ''
                if nxt[:1] in ('小', '大', '高', '低', '好'):
                    parts[i] = ('w', '调', 'tiáo')
        # 得: děi ("must") before a verb after a pronoun, a time word, an adverb like 也 还 都 就 先 or at the start of a clause;
        #     dé ("to get") in 得了 + a number (他考试得了一百分); de (the particle) after a verb (跑得很快), which is the default reading
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '得':
                prev = parts[i - 1] if i > 0 else None
                pw = prev[1] if prev and prev[0] == 'w' else ''
                nxt = parts[i + 1] if i + 1 < len(parts) else None
                nw = nxt[1] if nxt and nxt[0] == 'w' else ''
                nn = parts[i + 2][1] if i + 2 < len(parts) and parts[i + 2][0] == 'w' else ''
                if nw == '了' and nn and nn[0] in NUM_CHARS:
                    parts[i] = ('w', '得', 'dé')
                elif nw and nw != '了' and (prev is None or prev[0] == 'p' or pw in DEI_PREV):
                    parts[i] = ('w', '得', 'děi')
        # proper nouns get a capital
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] in PROPER:
                parts[i] = ('w', p[1], p[2][:1].upper() + p[2][1:])
        # 呀: yā when it opens a clause (呀，你怎么在这儿？ surprise); a soft "ya" after a word (好呀 = 好啊)
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '呀':
                parts[i] = ('w', p[1], 'yā' if i == 0 or parts[i - 1][0] in ('p', 'd') else 'ya')
        # a verb said twice ("a little") has a light second syllable: xiǎngxiang, zǒuzou, wènwen (not 天天, 常常: those are full tones)
        i = 1
        while i < len(parts):
            if parts[i][0] == 'w' and parts[i - 1][0] == 'w' and parts[i][1] == parts[i - 1][1] and parts[i][1] in REDUP_VERBS:
                parts[i - 1:i + 1] = [('w', parts[i][1] * 2, parts[i - 1][2] + strip_tone(parts[i][2]))]
            else:
                i += 1
        # V了V (笑了笑, 想了想 "did it briefly"): the second verb is light, xiào le xiao
        for i in range(1, len(parts) - 1):
            a, b, c = parts[i - 1], parts[i], parts[i + 1]
            if b[0] == 'w' and b[1] == '了' and a[0] == 'w' and c[0] == 'w' and a[1] == c[1] and a[1] in V1V_VERBS:
                parts[i + 1] = ('w', c[1], strip_tone(c[2]))
        # 不 and 一 tone changes
        for i, p in enumerate(parts):
            if p[0] == 'w' and len(p[1]) > 1 and p[1].endswith('不') and (p[2].endswith('bù') or p[2].endswith('bú')):
                nxt = parts[i + 1] if i + 1 < len(parts) else None
                nxt_tone = tone_of(nxt[2]) if nxt and nxt[0] == 'w' else 0
                parts[i] = ('w', p[1], p[2][:-2] + ('bú' if nxt_tone == 4 else 'bù'))       # 从不骗人 cóng bú piàn rén, 并不是 bìng bú shì: a 不 that ends a word still changes tone
                continue
            if p[0] != 'w' or p[1] not in ('不', '一'):
                continue
            nxt = parts[i + 1] if i + 1 < len(parts) else None
            nxt_tone = tone_of(nxt[2]) if nxt and nxt[0] == 'w' else 0
            prev = parts[i - 1][1] if i > 0 and parts[i - 1][0] == 'w' else ''
            if p[1] == '不':
                parts[i] = ('w', p[1], 'bú' if nxt_tone == 4 else 'bù')
            elif prev and nxt and nxt[0] == 'w' and prev == nxt[1] and prev in V1V_VERBS:
                parts[i] = ('w', p[1], 'yi')   # V一V (走一走, 看一看): the 一 is light; not 一个一个 or 一天一天 (个, 天 are not verbs)
            elif nxt is None or nxt[0] != 'w' or (prev and prev[-1] in NUMBER_PREV) or prev == '之':   # 三分之一: the number one, yī
                parts[i] = ('w', p[1], 'yī')
            else:
                parts[i] = ('w', p[1], 'yí' if nxt_tone == 4 else 'yì')
        out = ''
        for p in parts:
            if p[0] == 'p' and p[1] == '“':
                out += '"'                        # an opening quote sticks to the word after it: shuō: "Xièxie."
            elif p[0] == 'p' and p[1] == '”':
                out = out.rstrip() + '" '         # a closing quote sticks to the word (or full stop) before it
            elif p[0] == 'p':
                out += p[2] + ' '
            elif p[0] == 'd':
                out = out.rstrip() + ' — '
            else:
                out += ('ge' if p[1] == '个' else p[2]) + ' '
        out = out.strip()
        for a in (' ,', ' .', ' ?', ' !', ' :', ' ;'):
            out = out.replace(a, a[1])
        # a capital starts each sentence, also one that starts after a closing quote (…kuàilè." Wǒ…) and quoted speech after a colon (shuō: "Nǐ…)
        out = re.sub(r'(^"?|[.?!]"?\s+"?|—\s+|:\s+")([a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ])', lambda m: m.group(1) + m.group(2).upper(), out)
        words = [p[1] for p in parts if p[0] == 'w']
        # tokens for "put the words in order": split merged numbers/suffixes back into the original tokens
        return out, [t for t in toks if t not in P_MAP and t not in ('—', '——')]
