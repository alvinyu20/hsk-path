#!/usr/bin/env python3
"""DeepSeek review pack for "also right" pairs (17 Dec 2026): words a learner might type for each other on a Type it card.
Reads review/also-right-candidates.tsv (card word, other word, source) and the word lists (data/levels-index.js) plus the word files'
first example; writes review/chinese-ai-new-items/also-right-N-of-M.md (each under ~38 KB). The yes answers go into content/also-right.tsv.
With --meaning (21 Dec): pairs for the English-prompt cards only (回 card, typed 回去), from review/also-right-meaning-candidates.tsv,
written as meaning-cards-N-of-M.md; the yes answers go into content/also-right.tsv with "meaning cards" in the 4th column.

    python3 tools/make-review-also-right.py [--meaning]
"""
import glob, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'review', 'chinese-ai-new-items')
LIMIT = 38000
HEAD = ('我在一个学中文的网站上做闪卡练习。卡片上只给英文，学生要打出对应的中文词。下面每一组是两个意思很接近的词：卡片要的是 A，'
        '如果学生打的是 B，算不算对？\n'
        '请作为中文老师判断：B 在大多数句子里能不能直接换成 A、意思和用法基本一样（像 怎样 / 怎么样 这样）？\n'
        '- **是**：大多数情况下可以互换，算对（两个方向都算）。\n'
        '- **否**：意思、用法、语气或搭配有明显不同，或者只在少数句子里能换（例如 很 / 非常 强度不同，帮 / 帮助 语法不同）。\n'
        '每组回答一行，格式：`编号 | 是/否 | 一句很短的英文说明`（“是”的说明会显示给学生看，比如 "They mean the same; 早餐 is a little more formal."；'
        '“否”的说明只要说出主要区别）。请每组都回答，不要跳过。\n\n'
        'For each pair: the flash card shows the English of A, and the learner typed B. Should B count as right (they mean the same and work in '
        'most of the same sentences, like 怎样 / 怎么样)? Answer every item on one line: `number | 是/否 | one short English note` '
        '(the note for 是 is shown to the learner, e.g. "They mean the same; 早餐 is a little more formal."; for 否 just say the main difference).\n')

HEAD_MEANING = ('我在一个学中文的网站上做闪卡练习。有一种卡片只显示一个词的英文意思，学生要打出这个中文词（不是填句子）。'
        '下面每一组：卡片要的是 A（显示的是 A 的英文），学生打的是 B。\n'
        '这类词往往意思一样但语法不同（例如 回 后面要接地方：回家；回去 可以单独用：我回去了），所以在句子里不能互换，'
        '但在“看英文打中文”的卡片上，B 可能也是一个合理的答案。（填空句子的卡片还是只算 A，这里不用考虑句子。）\n'
        '请作为中文老师判断：只看英文意思，学生打 B 算不算对？\n'
        '- **是**：B 也是这个英文意思的一个正确、常用的说法，算对。\n'
        '- **否**：B 的意思明显不同、更窄或更宽，或者是另一个意思，不应该算对。\n'
        '每组回答一行，格式：`编号 | 是/否 | 一句很短的英文说明`（“是”的说明会显示给学生看，最好说出用法区别，'
        '比如 "回去 means go back (there) and can stand alone; 回 takes a place: 回家."；“否”的说明只要说出主要区别）。请每组都回答，不要跳过。\n\n'
        'For each item: the card shows only the English of A (no sentence) and the learner typed B. Many of these mean the same but differ in '
        'grammar (回 needs a place after it: 回家; 回去 stands alone), so they do not swap in sentences, and the fill-in-the-sentence cards stay strict. '
        'Judging by the English meaning only, should B count as right here? Answer every item on one line: `number | 是/否 | one short English note` '
        '(the note for 是 is shown to the learner and should say how they are used differently; for 否 just say the main difference).\n')


def main():
    meaning = '--meaning' in sys.argv[1:]
    src = open(os.path.join(ROOT, 'data', 'levels-index.js'), encoding='utf-8').read()
    idx = json.loads(src[src.index('window.SHANLU_INDEX = ') + len('window.SHANLU_INDEX = '):].rstrip().rstrip(';'))
    W = {}
    for lv, d in idx.items():
        for w in d['w']:
            W.setdefault(w[0], (w[1], w[2], lv))
    ex = {}
    for f in sorted(glob.glob(os.path.join(ROOT, 'content', 'words-*.tsv')) + glob.glob(os.path.join(ROOT, 'content', 'l*', 'words-*.tsv'))):
        for line in open(f, encoding='utf-8'):
            p = line.rstrip('\n').split('\t')
            if len(p) >= 4:
                ex.setdefault(p[0], p[3])
    items = []
    head, prefix = (HEAD_MEANING, 'meaning-cards') if meaning else (HEAD, 'also-right')
    for line in open(os.path.join(ROOT, 'review', 'also-right-meaning-candidates.tsv' if meaning else 'also-right-candidates.tsv'), encoding='utf-8'):
        if line.startswith('#') or not line.strip():
            continue
        a, b = line.split('\t')[:2]
        pa, ea, la = W[a]
        pb, eb, lb = W[b]
        n = len(items) + 1
        items.append('**%d** A = %s (%s, HSK %s): "%s"%s\n   B = %s (%s, HSK %s): "%s"\n' % (
            n, a, pa, la, ea, ('  例：' + ex[a]) if a in ex and not meaning else '', b, pb, lb, eb))
    packs, cur = [], ''
    for t in items:
        if cur and len((head + cur + t).encode('utf-8')) > LIMIT:
            packs.append(cur)
            cur = ''
        cur += t + '\n'
    if cur:
        packs.append(cur)
    for f in os.listdir(OUT):
        if re.match(re.escape(prefix) + r'-\d+-of-\d+\.md$', f):   # only the packs, not a saved reply
            os.remove(os.path.join(OUT, f))
    for k, p in enumerate(packs):
        name = '%s-%d-of-%d.md' % (prefix, k + 1, len(packs))
        open(os.path.join(OUT, name), 'w', encoding='utf-8').write(head + '\n' + p)
        print('wrote review/chinese-ai-new-items/%s (%d KB)' % (name, len(p.encode('utf-8')) // 1000))
    print('%d pairs' % len(items))


if __name__ == '__main__':
    main()
