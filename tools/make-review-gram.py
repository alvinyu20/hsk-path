#!/usr/bin/env python3
"""DeepSeek review pack of every "grammar by ear" question (8 Dec 2026). Alvin: Qwen is less accurate than DeepSeek for checking
learning content, so the accuracy check of these questions is a pack for DeepSeek (tools/audit-gram.js stays only as a quick first look).

Reads data/passages.js (build it first) and content/grammar-anchors.tsv; writes review/chinese-ai-new-items/grammar-by-ear-*.md,
grouped by grammar point, each file under ~38 KB.

    python3 tools/make-review-gram.py
"""
import json, os, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'review', 'chinese-ai-new-items')
LIMIT = 38000

HEAD = ('以下是听力练习里的“听语法”题。学习者听一句对话，从四个语法点里选出这句话用到的那一个。每题给出：这句话、正确答案（和这个语法点在课文里的例句）、三个错误选项。\n'
        '请作为母语者和中文老师检查。**只列出有问题的题**：\n'
        '1) 这句话其实没有用到这个语法点，或者只是碰巧有这个字/词，意思和课文讲的不一样（例如“外边下雪了”里的“外边”不是在讲“东西在哪儿”，“下雪”的“下”也不是方位）；\n'
        '2) 某个错误选项其实这句话里也用到了；\n'
        '3) 学习者有充分理由选别的选项。\n'
        '格式：编号 / 问题（简单中文 + 一行英文）。全部没问题就回答“没有发现问题”。\n\n'
        'These are "grammar by ear" questions: the learner hears one line and picks which of four grammar points it uses. Each item shows '
        'the line, the right answer (with the lesson\'s own example sentence) and three wrong options. Check as a native speaker and teacher. '
        '**Report only problem items**: 1) the line does not really use the point, or the word is there only by chance with another meaning '
        '(e.g. 外边 in 外边下雪了 is not about where things are; the 下 in 下雪 is not a position); 2) a wrong option is also used in the line; '
        '3) a learner would have good reason to pick another option. Format: number / problem.\n')


def main():
    data = json.loads(subprocess.check_output(['node', '-e',
        "global.window={};require('./data/passages.js');const o=[];for(const l in window.SHANLU_PASSAGES)window.SHANLU_PASSAGES[l]"
        ".forEach(p=>(p.gram||[]).forEach(g=>o.push([+l,p.id,g.pid,g.labels,p.lines[g.line].zh])));console.log(JSON.stringify(o))"], cwd=ROOT))
    anc = {}
    for line in open(os.path.join(ROOT, 'content', 'grammar-anchors.tsv'), encoding='utf-8'):
        c = line.rstrip('\n').split('\t')
        if len(c) >= 2 and not line.startswith('#'):
            anc[c[0]] = c[1]
    by = {}
    for lv, pid, gid, labels, zh in data:
        by.setdefault((gid, labels[0]), []).append((lv, pid, labels, zh))
    blocks, n = [], 0
    for (gid, title), items in sorted(by.items(), key=lambda kv: (kv[1][0][0], kv[0][0])):
        b = ['## %s（例句：%s）' % (title, anc.get(gid, '—'))]
        for lv, pid, labels, zh in items:
            n += 1
            b.append('%d. HSK %d `%s`：%s' % (n, lv, pid, zh))
            b.append('   ✗ ' + ' | '.join(labels[1:]))
        blocks.append('\n'.join(b) + '\n')
    files, cur = [], ''
    for b in blocks:
        if cur and len((cur + b).encode()) > LIMIT - len(HEAD.encode()) - 200:
            files.append(cur); cur = ''
        cur += b + '\n'
    if cur:
        files.append(cur)
    for old in os.listdir(OUT):
        if old.startswith('grammar-by-ear-'):
            os.remove(os.path.join(OUT, old))
    for i, body in enumerate(files, 1):
        path = os.path.join(OUT, 'grammar-by-ear-%d-of-%d.md' % (i, len(files)))
        open(path, 'w', encoding='utf-8').write('# 听语法题检查 %d/%d\n\n' % (i, len(files)) + HEAD + '\n' + body)
        print(path, len(open(path, encoding='utf-8').read().encode()))
    print(n, 'questions')


if __name__ == '__main__':
    main()
