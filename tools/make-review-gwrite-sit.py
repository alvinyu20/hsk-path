#!/usr/bin/env python3
"""Review pack for the Write it situations (GR3) that are still pending (content/[lN/]gwrite-sit.tsv whose first line is "# pending").
Run:  python3 tools/make-review-gwrite-sit.py
Writes review/chinese-ai-new-items/gwrite-sit-HSKN.md, one file per level with pending situations. Only the situations are new; the Chinese
model answers were reviewed before (gwrite.tsv), so the reviewer is asked whether each answer fits its situation.
After the review: apply the fixes to the situations (keep the model answers unless a reply shows they are wrong), delete the "# pending" line,
and rebuild the grammar (LEVEL=N python3 -W ignore tools/build-grammar.py).
With --audit (21 Dec): every situation of every level, asking one thing: does the situation call for the grammar point, or can a natural
answer skip it (火车到了 for "到 + place" when the situation never asks for the place)? Writes gwrite-audit-N-of-M.md; items are numbered
by level (2-17 = HSK 2, its 17th situation in file order).
"""
import os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'review', 'chinese-ai-new-items')
HEAD = ('你好！我正在做一个 HSK 学习网站（按 2025 年新版《HSK 考试大纲》）。练习“Write it”：学习者看到一个英文的情景（Situation），'
        '要用正在学的语法点写一句中文。网站给一个参考答案（Model answer），学习者的句子不必一模一样。中文参考答案以前已经检查过了，这次新加的是英文情景。'
        '请你以中国母语者和汉语老师的身份检查。\n'
        '**只报告有问题的地方**，不要夸奖，也不要重复没问题的内容。对每个问题，请写：编号 / 哪里不好（简单中文，再加一句英文）/ 更好的英文情景（参考答案不变）。\n'
        '请注意：1) 在这个情景里，中国人会不会真的这样说？参考答案是否自然、合适；2) 情景和参考答案的意思是否一致（人、时间、数字、肯定还是否定、是不是问句）；'
        '3) 情景是否会让学习者自然地用到这个语法点，还是会让人用别的说法；4) 英文是否清楚。\n'
        '如果全部没问题，请回答“没有发现问题”。\n\n'
        'Hello! I am building an HSK study site (2025 syllabus). Exercise "Write it": the learner sees a situation in English and writes one Chinese '
        'sentence using the grammar point being practised. The site shows a model answer; the learner\'s sentence does not have to match it word for word. '
        'The Chinese model answers were reviewed before; the English situations are new. Please check them as a native speaker and Chinese teacher.\n'
        '**Report only the problems.** For each: number / what is wrong (simple Chinese plus one line of English) / a better English situation (the model answer stays).\n'
        'Check: 1) would a Chinese speaker really say the model answer in this situation, and is it natural there; 2) do the situation and the answer match '
        '(who, when, numbers, positive or negative, question or statement); 3) does the situation lead naturally to this grammar point, or would people '
        'say it another way; 4) is the English clear.\n'
        'If there are no problems, answer "No problems found".\n\n---\n')


def titles(n):
    import json
    js = open(os.path.join(ROOT, 'data', 'hsk%d-grammar.js' % n), encoding='utf-8').read()
    pts = js[js.index('points: ') + len('points: '):].rstrip().rstrip(';').rstrip().rstrip('}').rstrip()
    return {p['id']: p['title'] for p in json.loads(pts)}


def main():
    os.makedirs(OUT, exist_ok=True)
    wrote = 0
    for n in range(1, 6):
        p = os.path.join(ROOT, 'content', 'gwrite-sit.tsv' if n == 1 else 'l%d/gwrite-sit.tsv' % n)
        if not os.path.exists(p):
            continue
        lines = open(p, encoding='utf-8').read().split('\n')
        if not lines or lines[0].strip().lower() != '# pending':
            continue
        en = {}
        for line in open(os.path.join(os.path.dirname(p), 'gwrite.tsv'), encoding='utf-8'):
            f = line.rstrip('\n').split('\t')
            if len(f) >= 3 and not line.startswith('#'):
                en[(f[0], f[2])] = f[1]
        tt = titles(n)
        out = [HEAD, '\n## HSK %d\n' % n]
        k = 0
        for line in lines:
            if not line.strip() or line.startswith('#'):
                continue
            pid, zh, sit = line.split('\t')
            k += 1
            out.append('%d. [%s] Situation: %s\n   Model answer: %s (%s)\n' % (k, tt.get(pid, pid), sit, zh, en.get((pid, zh), '')))
        # files of about 38 KB, like the other packs (each with the instructions on top)
        items, parts, cur = out[2:], [], []
        for it in items:
            if cur and len((HEAD + ''.join(cur) + it).encode('utf-8')) > 38000:
                parts.append(cur); cur = []
            cur.append(it)
        parts.append(cur)
        for f0 in os.listdir(OUT):
            if f0.startswith('gwrite-sit-HSK%d' % n):
                os.remove(os.path.join(OUT, f0))
        for i, part in enumerate(parts, 1):
            name = 'gwrite-sit-HSK%d.md' % n if len(parts) == 1 else 'gwrite-sit-HSK%d-%d-of-%d.md' % (n, i, len(parts))
            f = os.path.join(OUT, name)
            open(f, 'w', encoding='utf-8').write('\n'.join([HEAD, '\n## HSK %d%s\n' % (n, '' if len(parts) == 1 else ' (part %d of %d)' % (i, len(parts)))] + part))
            print('wrote %s (%d situations)' % (os.path.relpath(f, ROOT), len(part)))
        wrote += 1
    if not wrote:
        print('no pending situations')


AUDIT_HEAD = ('你好！我在做一个 HSK 学习网站。练习“Write it”：学习者看到一个英文情景，要用正在练习的语法点写一句中文（汉字或拼音），'
        '然后由 AI 判断对不对。AI 的规则是：句子要自然、要符合情景、**而且要用到这个语法点**。\n'
        '问题是：有些情景并不需要这个语法点。例如语法点是“到 + 地方”，情景是“火车进站了，告诉奶奶火车到了”，学习者写“火车到了”，'
        '很自然也完全正确，但没有地方，所以被判错。这对学习者不公平。\n'
        '请你作为汉语老师检查下面每一个情景：**一个学习者能不能写出一句自然、正确、符合情景的话，但是不用这个语法点（或者省掉语法点里必需的部分，比如地方、宾语、数量、补语）？**\n'
        '另外，如果参考答案本身不自然（例如“火车到火车站了”重复，一般说“火车到站了”），也请指出。\n'
        '**只报告有问题的条目**，没问题的不要写。每个问题一行，格式：\n'
        '`编号 | 问题（简单中文） | 新的英文情景（要让这个语法点变成自然的说法，最好在情景里说出需要的部分，比如地方或时间） | 新参考答案（只在原答案不自然或要跟着新情景改时才写，否则写“不变”）`\n'
        '新的情景不要变成逐字翻译，要像真实生活里会说的话。参考答案只用简单的词（和原句同一个水平）。\n\n'
        'Hello! Exercise "Write it": the learner sees a situation in English and writes one Chinese sentence using the grammar point being practised; an AI '
        'then marks it, and it requires the grammar point. Some situations do not call for the point: for "到 + place", the situation "the train pulls in, '
        'tell grandma it has arrived" gets the natural, correct answer 火车到了, which has no place, so it is marked wrong. That is unfair.\n'
        'For each situation below: **could a learner write a natural, correct sentence that fits the situation but does not use the grammar point (or leaves out '
        'a part the point needs, such as the place, the object, the amount or the complement)?** Also flag a model answer that is itself unnatural.\n'
        '**Report only the items with a problem**, one per line: `number | problem (simple Chinese) | a new English situation that makes the point the natural '
        'thing to say (ideally naming the needed part) | a new model answer (only if the old one is unnatural or must change with the new situation; otherwise 不变)`. '
        'Keep situations like real life, not a word-for-word translation, and keep the Chinese at the same simple level.\n\n---\n')


def audit():
    items = []
    for n in range(1, 6):
        p = os.path.join(ROOT, 'content', 'gwrite-sit.tsv' if n == 1 else 'l%d/gwrite-sit.tsv' % n)
        tt = titles(n); k = 0
        for line in open(p, encoding='utf-8'):
            if not line.strip() or line.startswith('#'):
                continue
            pid, zh, sit = line.rstrip('\n').split('\t')
            k += 1
            items.append('%d-%d. [%s] %s\n   答: %s\n' % (n, k, tt.get(pid, pid), sit, zh))
    parts, cur = [], []
    for it in items:
        if cur and len((AUDIT_HEAD + ''.join(cur) + it).encode('utf-8')) > 38000:
            parts.append(cur); cur = []
        cur.append(it)
    parts.append(cur)
    for f0 in os.listdir(OUT):
        if f0.startswith('gwrite-audit-') and f0.endswith('.md'):
            os.remove(os.path.join(OUT, f0))
    for i, part in enumerate(parts, 1):
        name = 'gwrite-audit-%d-of-%d.md' % (i, len(parts))
        open(os.path.join(OUT, name), 'w', encoding='utf-8').write(AUDIT_HEAD + '\n' + '\n'.join(part))
        print('wrote %s (%d situations, %s to %s)' % (name, len(part), part[0].split('.')[0], part[-1].split('.')[0]))


if __name__ == '__main__':
    audit() if '--audit' in sys.argv[1:] else main()
