#!/usr/bin/env python3
"""DeepSeek review pack for "also right" pairs (17 Dec 2026): words a learner might type for each other on a Type it card.
Reads review/also-right-candidates.tsv (card word, other word, source) and the word lists (data/levels-index.js) plus the word files'
first example; writes review/chinese-ai-new-items/also-right-N-of-M.md (each under ~38 KB). The yes answers go into content/also-right.tsv.

    python3 tools/make-review-also-right.py
"""
import glob, json, os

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


def main():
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
    for line in open(os.path.join(ROOT, 'review', 'also-right-candidates.tsv'), encoding='utf-8'):
        if line.startswith('#') or not line.strip():
            continue
        a, b = line.split('\t')[:2]
        pa, ea, la = W[a]
        pb, eb, lb = W[b]
        n = len(items) + 1
        items.append('**%d** A = %s (%s, HSK %s): "%s"%s\n   B = %s (%s, HSK %s): "%s"\n' % (
            n, a, pa, la, ea, ('  例：' + ex[a]) if a in ex else '', b, pb, lb, eb))
    packs, cur = [], ''
    for t in items:
        if cur and len((HEAD + cur + t).encode('utf-8')) > LIMIT:
            packs.append(cur)
            cur = ''
        cur += t + '\n'
    if cur:
        packs.append(cur)
    for f in os.listdir(OUT):
        if f.startswith('also-right-'):
            os.remove(os.path.join(OUT, f))
    for k, p in enumerate(packs):
        name = 'also-right-%d-of-%d.md' % (k + 1, len(packs))
        open(os.path.join(OUT, name), 'w', encoding='utf-8').write(HEAD + '\n' + p)
        print('wrote review/chinese-ai-new-items/%s (%d KB)' % (name, len(p.encode('utf-8')) // 1000))
    print('%d pairs' % len(items))


if __name__ == '__main__':
    main()
