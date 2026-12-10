#!/usr/bin/env python3
"""DeepSeek review pack for the free-writing tasks of the HSK 4 and HSK 5 mock exams (10 Dec 2026): the pictures and given words, the
story pictures, the essay topics and tasks, and every model answer. Reads content/l4/exam-4-writing.json and content/l5/exam-5-writing.json
(items with "pending": true); writes review/chinese-ai-new-items/exam-writing-N-of-M.md, each under ~38 KB.

    python3 tools/make-review-exam-writing.py
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'review', 'chinese-ai-new-items')
LIMIT = 38000
HEAD = ('以下是 HSK 4 和 HSK 5 模拟考试的写作题（题目和范文）。HSK 4：看图，用给的词写一个句子；写一篇短文（80字以上）。HSK 5：看四张图写一个小故事（约100字）；写一篇短文（150字以上）。\n'
        '请作为母语者和中文老师检查，**只列出有问题的地方**：\n'
        '1) 范文有语法、用词、汉字错误，或者不自然、不地道；\n'
        '2) HSK 4 句子：范文没有自然地用到给的词，或者和图片（英文描述）不符；\n'
        '3) 故事范文没有按四张图的顺序讲，或者题目要求、写作提示写得不清楚；\n'
        '4) 英文翻译和中文意思不一致。\n'
        '格式：编号 / 问题 / 建议的改法（简单中文 + 一行英文）。全部没问题就回答“没有发现问题”。\n'
        '（词的等级以本网站自己的 HSK 3.0 词表为准，不用检查等级。）\n\n'
        'These are the writing tasks of the HSK 4 and HSK 5 mock exams with their model answers. Check as a native speaker and teacher. '
        '**Report only problems**: 1) a mistake or something unnatural in a model answer; 2) an HSK 4 sentence that does not use the given word '
        'naturally or does not fit the picture; 3) a story that does not follow the four pictures in order, or an unclear task; 4) English that '
        'does not match the Chinese. Format: number / problem / suggested fix. Word levels follow the site\'s own HSK 3.0 lists: do not check them.\n')


def items():
    out = []
    w4 = json.load(open(os.path.join(ROOT, 'content', 'l4', 'exam-4-writing.json'), encoding='utf-8'))
    w5 = json.load(open(os.path.join(ROOT, 'content', 'l5', 'exam-5-writing.json'), encoding='utf-8'))
    for i, e in enumerate(w4.get('W3', [])):
        if e.get('pending'):
            out.append('**4S%d** 图片 picture: %s · 词 word: **%s**\n- 范文: %s\n- English: %s\n' % (i + 1, e['cap'], e['word'], e['model'], e['en']))
    for i, e in enumerate(w4.get('W4', [])):
        if e.get('pending'):
            out.append('**4E%d** 题目: %s (%s)\n- 要求: %s (%s)\n- 范文: %s\n- English: %s\n' % (i + 1, e['zh'], e['en'], e['task'], e['task_en'], e['model'], e['model_en']))
    for i, e in enumerate(w5.get('W3', [])):
        if e.get('pending'):
            out.append('**5S%d** 四张图 pictures: %s\n- 范文: %s\n- English: %s\n' % (i + 1, '；'.join('%d) %s' % (k + 1, p[1]) for k, p in enumerate(e['pics'])), e['model'], e['en']))
    for i, e in enumerate(w5.get('W4', [])):
        if e.get('pending'):
            out.append('**5E%d** 题目: %s (%s)\n- 要求: %s (%s)\n- 范文: %s\n- English: %s\n' % (i + 1, e['zh'], e['en'], e['task'], e['task_en'], e['model'], e['model_en']))
    return out


def main():
    its = items()
    packs, cur = [], ''
    for t in its:
        if cur and len((HEAD + cur + t).encode('utf-8')) > LIMIT:
            packs.append(cur); cur = ''
        cur += t + '\n'
    if cur:
        packs.append(cur)
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.startswith('exam-writing-'):
            os.remove(os.path.join(OUT, f))
    for k, p in enumerate(packs):
        name = 'exam-writing-%d-of-%d.md' % (k + 1, len(packs))
        open(os.path.join(OUT, name), 'w', encoding='utf-8').write(HEAD + '\n' + p)
        print('wrote review/chinese-ai-new-items/%s (%d KB)' % (name, len(p.encode('utf-8')) // 1000))
    print('%d items' % len(its))


if __name__ == '__main__':
    main()
