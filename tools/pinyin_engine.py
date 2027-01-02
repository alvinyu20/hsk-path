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
PLANT_FIRST = set('花树菜草麦稻瓜果豆粮庄苗竹玉西土葡苹茶')   # 种 before these is the verb "to plant" (zhòng)
GEREN_AFTER = NUM_CHARS + '万每几'        # a token ending in one of these makes 个 a measure word (一个人, 每个人, 第一个人, 三十个人)
SURNAMES = set('张马高周王李刘陈林黄吴赵孙杨')   # the names the content uses (张 马 高 周); 王 李 刘 are off the lists but cost nothing here
TITLES = {'先生', '老师', '女士', '经理', '医生', '阿姨', '师傅', '大夫', '同学', '教授', '叔叔', '小姐', '主任', '大爷', '奶奶', '爷爷', '大妈', '校长', '律师', '记者', '老板', '总', '姐', '哥'}
GAN_DEGREE = {'很', '太', '比较', '非常', '特别', '有点儿', '有点', '又', '更', '最', '真', '挺', '不太'}   # not 这么 / 那么: 别那么干 is "don't do it like that"
GAN_THINGS = {'衣服', '皮肤', '空气', '天气', '眼睛', '嘴', '嘴唇', '头发', '毛巾', '鞋', '袜子'}
PROPER = {'中国', '中国人', '汉语', '中文', '英语', '英文', '北京', '西安', '兰州', '敦煌', '新疆', '唐朝', '小明', '美国', '日本', '西藏'}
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
            elif t == '什么' and out and out[-1] == '人为':      # 人为 (man-made) is an HSK 6 word: 年轻人为什么 … is 年轻人 | 为什么 (1 Jan 2027)
                out.pop()
                if out and out[-1] in ('年轻', '老', '男', '女', '别', '工', '客', '大', '病', '商', '主'):
                    out[-1] += '人'
                else:
                    out.append('人')
                out.append('为什么')
            else:
                out.append(t)
        return out

    @staticmethod
    def _youkong(toks):
        """有空 (free time) is in the lexicon and scores higher than 空调 (air conditioner), so 有空调 would be cut 有空 + 调 (yǒukòng diào)."""
        out = []
        for t in toks:
            if out and out[-1] == '有空' and t[:1] == '调':
                out[-1:] = ['有', '空调'] + ([t[1:]] if len(t) > 1 else [])
            else:
                out.append(t)
        return out

    def tokens(self, zh):
        return self._fraction(self._measure_geren(self._youkong([t for t in self.tk.cut(zh, HMM=False) if t.strip()])))

    def tokens_right(self, zh):
        """The cut with ties going the other way (see _TokenizerRight)."""
        if not hasattr(self, '_tk_right'):
            import copy
            self._tk_right = copy.copy(self.tk)
            self._tk_right.__class__ = _TokenizerRight
        return self._fraction(self._measure_geren(self._youkong([t for t in self._tk_right.cut(zh, HMM=False) if t.strip()])))

    def word_tokens(self, zh):
        return [t for t in self.tokens(zh) if t not in P_MAP and t not in ('—', '——')]

    def sentence(self, zh, force=None):
        """Returns (pinyin string, list of word tokens without punctuation).
        force: {character: reading} for a second-reading card's own examples (content/readings.tsv, 7 Dec 2026): a token that is
        just that character gets that reading, whatever the rules below decide (还 huán in 我明天还你钱, 行 háng in 第三行)."""
        toks = self.tokens(zh)
        parts = []
        for ti, t in enumerate(toks):
            if t in P_MAP:
                parts.append(('p', t, P_MAP[t]))
            elif t in ('—', '——'):
                parts.append(('d', t, '—'))
            elif (t == '了' and parts and parts[-1][0] == 'w' and parts[-1][1] == '不' and (len(parts) < 2 or parts[-2][0] != 'w')
                  and (ti + 1 >= len(toks) or toks[ti + 1] in P_MAP)):
                parts.append(('w', t, 'le'))          # a 不了 on its own ("不了，我坐出租车去。" = no thanks): bù le, not "cannot"
            elif t == '了' and parts and parts[-1][0] == 'w' and parts[-1][1] == '不':
                parts.append(('w', t, 'liǎo'))        # verb + 不 + 了 (走不了, 吃不了): "cannot", read liǎo, not le
            elif (t == '了' and len(parts) >= 2 and parts[-1][0] == 'w' and parts[-1][1] == '得' and parts[-2][0] == 'w'
                  and (ti + 1 >= len(toks) or toks[ti + 1] in P_MAP or toks[ti + 1] in ('吗', '呢', '吧'))):
                parts.append(('w', t, 'liǎo'))        # verb + 得 + 了 at the end of a clause (吃得了吗, 做得了): "can", read liǎo
            elif (t == '得' and len(parts) >= 2 and parts[-1][0] == 'w' and parts[-1][1] == '不' and parts[-2][0] == 'w'
                  and (ti + 1 >= len(toks) or toks[ti + 1] in P_MAP)):
                parts[-1] = ('w', '不', 'bu')
                parts.append(('w', t, 'dé'))          # verb + 不得 at the end of a clause (错不得, 打也打不得 = must not): bu dé, not bù de (8 Dec)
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
                # 怎么过中秋节, 又过上了 …, 过着平凡的生活, 过不去: the verb; 度过, 渡过, 侧过身, 扭过头, 拐过, 流过: the direction "across, past, round" (HSK 6 read, 1 Jan 2027)
                verb_ctx = verb_ctx or prev in ('怎么', '怎样', '又', '度', '渡', '侧', '扭', '拐', '流') or nxt in ('着', '上', '不去', '不来')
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
                elif nw == '出' and nn == '了':
                    parts[i] = ('w', '得', 'dé')      # 得出了一个结论 "reached a conclusion": dé, not děi
                elif nw and nw != '了' and (prev is None or prev[0] == 'p' or pw in DEI_PREV):
                    parts[i] = ('w', '得', 'děi')
        # 量 after 的 is the noun "amount" (适合自己的量): liàng. 吐 tù "to vomit" after 想 / 恶心. 卷 juàn: a test paper (交卷) or a volume (第一卷, 一共三卷 ending a clause);
        # juǎn otherwise (一卷胶带, 卷起来). 干 gān after 变 / 晒 / 擦 / 吹 / 晾 (水泥变干以后). All from the hand read of the HSK 6 polyphones, 1 Jan 2027.
        for i, p in enumerate(parts):
            if p[0] != 'w' or p[1] not in ('量', '吐', '卷', '干', '冲', '扇'):
                continue
            pw = parts[i - 1][1] if i > 0 and parts[i - 1][0] == 'w' else ''
            p2 = parts[i - 2][1] if i > 1 and parts[i - 2][0] == 'w' else ''
            end = i + 1 >= len(parts) or parts[i + 1][0] != 'w'
            if p[1] == '量' and pw == '的':
                parts[i] = ('w', '量', 'liàng')
            elif p[1] == '吐' and (pw in ('想', '恶心') or (pw == '想' and p2 == '恶心')):
                parts[i] = ('w', '吐', 'tù')
            elif p[1] == '卷' and (pw in ('交', '答', '第') or (p2 == '第' and end) or (pw and pw[-1] in NUM_CHARS and end)):
                parts[i] = ('w', '卷', 'juàn')
            elif p[1] == '干' and pw in ('变', '晒', '擦', '吹', '晾'):
                parts[i] = ('w', '干', 'gān')
            elif p[1] == '冲' and not end and pw not in ('一', '请', '用') and (parts[i + 1][1] == '着' or parts[i + 1][1][0] not in '出一走断进上下过了向到来去破洗开个杯点好坏咖茶水澡厕'):
                parts[i] = ('w', '冲', 'chòng')      # "towards": 冲我笑, 冲镜头笑了笑, 门口冲着一条河; chōng before a result, a direction or a drink (DeepSeek, 2 Jan 2027)
            elif p[1] == '扇' and not (not end and parts[i + 1][1] in ('扇子', '风', '了')):
                parts[i] = ('w', '扇', 'shàn')       # the measure word: 一扇门
        # More from that read: 中 zhòng "to win, to hit" before 了 / 过 / 奖 (中了大奖, 没中过彩票); 为 wéi in the passive 为 … 所 (为大家所接受); 还 huán after 分期 or before a number after 要
        # (贷款要还二十年); 数 shǔ in 数不过来 / 数不清; 调 tiáo before 声音 / 音量 / 温度 / 时间; 当 dàng in 把 … 当 … (把我当朋友看); 空 kòng before 地 (空地上)
        for i, p in enumerate(parts):
            if p[0] != 'w' or p[1] not in ('中', '为', '还', '数', '调', '当', '空'):
                continue
            left = []
            j = i - 1
            while j >= 0 and parts[j][0] == 'w':
                left.insert(0, parts[j][1]); j -= 1
            right = []
            j = i + 1
            while j < len(parts) and parts[j][0] == 'w':
                right.append(parts[j][1]); j += 1
            pw, nw, rest = left[-1] if left else '', right[0] if right else '', ''.join(right)
            r = None
            if p[1] == '中' and nw in ('了', '过', '奖', '大奖'):
                r = 'zhòng'
            elif p[1] == '为' and '所' in right[1:6]:
                r = 'wéi'
            elif p[1] == '还' and (pw == '分期' or (pw == '要' and nw[:1] in NUM_CHARS)):
                r = 'huán'
            elif p[1] == '数' and rest.startswith(('不过来', '不清')):
                r = 'shǔ'
            elif p[1] == '调' and nw in ('声音', '音量', '温度', '时间'):
                r = 'tiáo'
            elif p[1] == '当' and '把' in left and nw and nw not in ('了', '成', '作', '着'):
                r = 'dàng'
            elif p[1] == '空' and nw[:1] == '地':
                r = 'kòng'
            if r:
                parts[i] = ('w', p[1], r)
        # 种: zhǒng ("kind") after 这 那 哪 各 每 某 多 or a number (这种花, 三种茶); zhòng ("to plant") before a plant word or a verb ending
        # (喜欢种花, 她种的花, 种子种在地里). Anything else keeps the word list's zhǒng.
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '种':
                pw = parts[i - 1][1] if i > 0 and parts[i - 1][0] == 'w' else ''
                nw = parts[i + 1][1] if i + 1 < len(parts) and parts[i + 1][0] == 'w' else ''
                if pw and (pw[-1] in NUM_CHARS + '这那哪各每某多几' or pw == '什么'):
                    continue
                if nw[:1] in PLANT_FIRST or nw[:1] in NUM_CHARS or nw in ('了', '过', '着', '的', '在', '出', '下', '满', '好', '起', '以前', '以后', '水稻', '水果', '小麦'):
                    parts[i] = ('w', '种', 'zhòng')
        # 为 wéi after a verb of choosing, dividing or naming (HSK 6, 1 Jan 2027): 当选为, 评选他为, 划分为, 划为, 称为, 视为, 定为: "as, into", not "for"
        WEI_V = {'当选', '评选', '选', '划分', '划', '分', '称', '视', '定', '改', '命名', '转换', '变', '译', '设', '列', '评', '看作', '改编', '融化', '合并', '转化'}
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '为' and i > 0:
                prev = [q[1] for q in parts[max(0, i - 2):i] if q[0] == 'w']
                if prev and (prev[-1] in WEI_V or (len(prev) == 2 and prev[0] in ('评选', '选') and prev[1] in ('他', '她', '我', '你', '他们', '我们'))):
                    parts[i] = ('w', '为', 'wéi')
        # 为止 (到今年为止 "up to"): 为 is wéi; the cut keeps 为 and 止 apart (止 is an HSK 5 word the grammar lessons blank on its own)
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '为' and i + 1 < len(parts) and parts[i + 1][0] == 'w' and parts[i + 1][1] == '止':
                parts[i] = ('w', '为', 'wéi')
        # 空: kòng ("free time") when it ends a clause after 有 / 没有 / 没 (明天我没有空。有没有空？); kōng otherwise
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '空':
                pw = parts[i - 1][1] if i > 0 and parts[i - 1][0] == 'w' else ''
                nx = parts[i + 1] if i + 1 < len(parts) else None
                if pw in ('有', '没有', '没', '有没有') and (nx is None or nx[0] != 'w' or nx[1] in ('吗', '呢', '了', '吧', '啊', '的话')):
                    parts[i] = ('w', '空', 'kòng')
        # 干: gān ("dry") after a degree word or a thing that dries (皮肤很干, 又干又疼, 天气比较干, 衣服干了, 衣服还没有干。);
        # gàn ("to do") otherwise (能干, 干活儿, 在公司干了几年)
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '干':
                pw = parts[i - 1][1] if i > 0 and parts[i - 1][0] == 'w' else ''
                nx = parts[i + 1] if i + 1 < len(parts) else None
                nw = nx[1] if nx and nx[0] == 'w' else ''
                end = nx is None or nx[0] != 'w'
                if (pw in GAN_DEGREE or nw == '又' or pw in GAN_THINGS
                        or (pw in ('没', '没有', '还没', '还没有') and end)):
                    parts[i] = ('w', '干', 'gān')
        # single-character verbs whose reading the word list gets wrong in some sentences (each checked against the content, 7 Dec):
        #   转 zhuàn "to spin, go round" after 在 or ending a clause with 围绕 (地球围绕太阳转。地球在转。); zhuǎn otherwise (向左转, 转一下身)
        #   数 shǔ "to count" after 去 / 来 at the end, or before a pronoun (都去数。班里数你最…); shù ("a number") otherwise
        #   背 bèi "to learn by heart" before what is learned (背很多单词, 背课文); bēi ("to carry") otherwise
        #   当 dàng "to treat as" in 就当是 and before a meal (买一个面包当早饭); dāng otherwise
        PRON = ('我', '你', '他', '她', '它', '我们', '你们', '他们')
        for i, p in enumerate(parts):
            if p[0] != 'w' or p[1] not in ('转', '数', '背', '当'):
                continue
            pw = parts[i - 1][1] if i > 0 and parts[i - 1][0] == 'w' else ''
            nx = parts[i + 1] if i + 1 < len(parts) else None
            nw = nx[1] if nx and nx[0] == 'w' else ''
            end = nx is None or nx[0] != 'w'
            around = False
            j = i - 1
            while j >= 0 and parts[j][0] == 'w':
                around = around or parts[j][1] in ('围绕', '绕着', '围着', '绕')
                j -= 1
            if p[1] == '转' and (pw in ('在', '着') or (end and around)):   # not 向左转 (turn left: zhuǎn)
                parts[i] = ('w', '转', 'zhuàn')
            elif p[1] == '数' and ((end and pw[-1:] in ('去', '来')) or (nw in PRON and pw[-1:] not in '这那个的' and not (pw and pw[-1] in NUM_CHARS))):
                parts[i] = ('w', '数', 'shǔ')
            elif p[1] == '背' and (nw in ('单词', '生词', '课文', '很多', '下来', '书', '诗', '句子', '汉字', '熟', '会')
                                  or (nw == '很' and i + 2 < len(parts) and parts[i + 2][1] == '多')):
                parts[i] = ('w', '背', 'bèi')
            elif p[1] == '当' and ((pw == '就' and nw == '是') or nw in ('早饭', '午饭', '晚饭', '早餐', '午餐', '晚餐', '礼物')):
                parts[i] = ('w', '当', 'dàng')
        #   还 huán "to give back" before what is returned, or before a person at the end (忘了还他钱, 什么时候还伞, 明天还你。, 看完就还回来)
        #   为 wéi in 以…为主 / 以…为准 / 以…为例 ("take … as"): 公司以年轻人为主要顾客
        THINGS_BACK = ('钱', '书', '伞', '车', '东西', '给')
        for i, p in enumerate(parts):
            if p[0] != 'w' or p[1] not in ('还', '为'):
                continue
            pw = parts[i - 1][1] if i > 0 and parts[i - 1][0] == 'w' else ''
            nx = parts[i + 1] if i + 1 < len(parts) else None
            nw = nx[1] if nx and nx[0] == 'w' else ''
            n2 = parts[i + 2] if i + 2 < len(parts) else None
            n2w = n2[1] if n2 and n2[0] == 'w' else ''
            n2end = n2 is None or n2[0] != 'w'
            if p[1] == '还':
                if (nw in THINGS_BACK or (nw in PRON and (n2end or n2w in THINGS_BACK))
                        or (nw in ('回来', '回去') and pw in ('就', '要', '得', '必须', '记得', '按时', '会', '再', '了'))):
                    parts[i] = ('w', '还', 'huán')
            elif nw[:1] in ('主', '准', '例'):
                j = i - 1
                while j >= 0 and parts[j][0] == 'w' and parts[j][1] != '以':
                    j -= 1
                if j >= 0 and parts[j][0] == 'w':
                    parts[i] = ('w', '为', 'wéi')
        # 长 before 出 (长出来, 长出新叶子) or 满 is the verb "to grow": zhǎng, not cháng ("long")
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '长' and i + 1 < len(parts) and parts[i + 1][0] == 'w' and parts[i + 1][1][:1] in ('出', '满'):
                parts[i] = ('w', '长', 'zhǎng')
        # 地 before 里 is the ground, a field (在地里干活儿): dì, not the particle de
        for i, p in enumerate(parts):
            if p[0] == 'w' and p[1] == '地' and ((i + 1 < len(parts) and parts[i + 1][0] == 'w' and parts[i + 1][1] == '里')
                                                 or (i > 0 and parts[i - 1][0] == 'w' and parts[i - 1][1] == '心')):   # 心地善良: a noun; 小心地 and 热心地 are cut 小心 | 地
                parts[i] = ('w', '地', 'dì')
        if force:   # a second-reading card's own examples: the card's reading for the character standing alone
            for i, p in enumerate(parts):
                if p[0] == 'w' and p[1] in force:
                    parts[i] = ('w', p[1], force[p[1]])
                elif p[0] == 'w' and p[1][:1] in force and p[1][1:] in ('着', '了', '过'):   # 看着 kānzhe: the card's character plus a particle
                    parts[i] = ('w', p[1], force[p[1][:1]] + self.word_py(p[1][1:]))
        # a surname is a name and gets a capital, like 小明: 小张 Xiǎo Zhāng, 老高 Lǎo Gāo, 姓高 xìng Gāo, 张老师 Zhāng lǎoshī
        for i, p in enumerate(parts):
            if p[0] != 'w' or p[1] not in SURNAMES:
                continue
            pw = parts[i - 1][1] if i > 0 and parts[i - 1][0] == 'w' else ''
            nw = parts[i + 1][1] if i + 1 < len(parts) and parts[i + 1][0] == 'w' else ''
            if pw in ('小', '老'):
                parts[i - 1] = ('w', pw, parts[i - 1][2][:1].upper() + parts[i - 1][2][1:])
            elif not (pw == '姓' or (nw in TITLES and not (pw and pw[-1] in NUM_CHARS + '这那哪几每很太真更最'))):
                continue
            parts[i] = ('w', p[1], p[2][:1].upper() + p[2][1:])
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
                if p[2] == 'bu':
                    continue                   # a light 不 set by a rule above (错不得 cuò bu dé) stays light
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
