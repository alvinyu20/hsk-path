#!/usr/bin/env python3
"""Review packs for NEW (pending) listening passages with every hand-written question kind in one place (3 Dec 2026, doubling).

  SHANLU_PENDING=1 python3 tools/build-passages.py
  python3 tools/make-review-new-passages.py 1 2 3      -> review/chinese-ai-new-items/listening-new-HSK<n>[-k].md (split at about 38 KB)
  python3 tools/build-passages.py                      (build again without the variable)

Each passage shows its lines (with pinyin and English), the detail questions, and the T / O / N / I items from content/listen-more.
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'review', 'chinese-ai-new-items')
LIMIT = 38000


def head(n):
    return ('以下是我为 HSK %d 学习网站写的新听力对话和题目。学习者先听录音（看不到文字），再回答问题。请你作为母语者和中文老师检查。\n'
            '**只列出有问题的地方**，不用表扬，也不用重复没问题的内容。每个问题请写：编号 / 原文 / 问题是什么（简单的中文，加一行英文）/ 更好的说法（只用 HSK 1 到 HSK %d 的词）。\n'
            '题型：Q = 选择题（✓ 是正确答案）；T = 判断（对 / 错 / 没说：对话里没提到，也推不出来）；O = 按事情发生的先后排列（下面的顺序就是正确顺序）；'
            'N = 对话停在这里，选下一句（✓ 是原文的下一句；另外三句一定要和前面已经听到的内容矛盾，或者重复已经回答过的问题，或者是另一个人才会说的话，不能是“也可以这么说”的句子）；'
            'I = 推断题（在哪儿、什么关系、心情、为什么），✓ 是正确答案。\n'
            '需要特别注意：1) 对话是否自然、像真的生活里的对话；2) 语法错误；3) 英文和中文意思是否一致；4) 每题是不是只有一个对的答案，能不能只靠听对话回答；'
            '5) “答案在第几句”是否指对了；6) 对 HSK %d 来说太难的词；7) 拼音（多音字、轻声、变调）。\n'
            '如果全部没问题，请回答“没有发现问题”。\n\n'
            'Hello! These are new listening dialogues with questions for an HSK %d study site. The learner hears the audio without seeing the text, then answers. '
            'Please check them as a native speaker and Chinese teacher. **Report only the problems**: number / item / what is wrong (simple Chinese plus one line of English) / '
            'a better version (HSK 1 to %d words only).\n'
            'Types: Q = multiple choice (✓ is right); T = true / false / not said (not mentioned and not implied); O = events in the order they happen (the order shown is right); '
            'N = the dialogue stops here, pick the next line (✓ is the real next line; each wrong line must clash with something already heard, repeat a question already answered, '
            'or be something only the other speaker would say, never a reply that would also work); I = inference (where, relationship, feelings, why), ✓ is right.\n'
            'Watch for: natural dialogue; grammar; English matching the Chinese; one right answer only, answerable from the dialogue; the "line" pointers; words too hard; pinyin.\n'
            'If there are no problems, answer "No problems found".\n\n---\n\n') % (n, n, n, n, n)


def main():
    src = open(os.path.join(ROOT, 'data', 'passages.js'), encoding='utf-8').read()
    data = json.loads(src[re.search(r'window\.SHANLU_PASSAGES\s*=', src).end():].strip().rstrip(';'))
    pend = {p['id'] for p in json.load(open(os.path.join(ROOT, 'content', 'listening-passages.json'), encoding='utf-8'))['passages'] if p.get('pending')}
    for n in [int(a) for a in sys.argv[1:]] or [1, 2, 3, 4, 5, 6]:
        blocks, k = [], 0
        for p in data.get(str(n), []):
            if p['id'] not in pend: continue
            k += 1
            b = ['## P%d. %s (%s)' % (k, p['title'], p['id']), p['scene'], '']
            for i, l in enumerate(p['lines']):
                b.append('%d. %s：%s  (%s)\n   - %s' % (i + 1, l['s'], l['zh'], l['py'], l['en']))
            b.append('')
            for j, q in enumerate(p['qs'], 1):
                ln = q['line'] if isinstance(q['line'], list) else [q['line']]
                b.append('- Q%d %s  (%s) = %s  ← 第 %s 句' % (j, q['zh'], q['py'], q['en'], ','.join(str(x + 1) for x in ln)))
                b.append('    ✓ ' + q['opts'][0]['zh'] + ' / ' + ' / '.join(o['zh'] for o in q['opts'][1:]))
            for j, t in enumerate(p.get('tf') or [], 1):
                b.append('- T%d [%s] %s  (%s) = %s%s' % (j, t['a'], t['zh'], t['py'], t['en'], ('  ← 第 %s 句' % ','.join(str(x + 1) for x in t['line'])) if t['line'] else ''))
            if p.get('order'):
                b.append('- O（正确顺序）: ' + ' → '.join('%s (%s)' % (o['zh'], o['en']) for o in p['order']))
            nx = p.get('next')
            if nx:
                b.append('- N 对话停在第 %d 句以前。下一句是%s说的。✓ %s' % (nx['at'] + 1, p['lines'][nx['at']]['s'], p['lines'][nx['at']]['zh']))
                for o in nx['opts']: b.append('    ✗ %s  (%s) = %s' % (o['zh'], o['py'], o['en']))
            for j, q in enumerate(p.get('infer') or [], 1):
                b.append('- I%d %s  (%s) = %s' % (j, q['zh'], q['py'], q['en']))
                b.append('    ✓ ' + q['opts'][0]['zh'] + ' / ' + ' / '.join(o['zh'] for o in q['opts'][1:]))
            blocks.append('\n'.join(b) + '\n')
        if not blocks:
            print('HSK %d: no pending passages in data/passages.js (build with SHANLU_PENDING=1)' % n); continue
        parts, cur = [], ''
        for b in blocks:
            if cur and len((head(n) + cur + b).encode('utf-8')) > LIMIT:
                parts.append(cur); cur = ''
            cur += b + '\n'
        if cur: parts.append(cur)
        for i, body in enumerate(parts, 1):
            name = 'listening-new-HSK%d%s.md' % (n, '-%d' % i if len(parts) > 1 else '')
            open(os.path.join(OUT, name), 'w', encoding='utf-8').write(head(n) + body)
            print('wrote', name, len((head(n) + body).encode('utf-8')), 'bytes')


if __name__ == '__main__':
    main()
