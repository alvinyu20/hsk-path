#!/usr/bin/env python3
"""Review packs for the new passage question kinds and the Play a Part scene questions (content/listen-more, content/speak-more).
Needs data built WITH the pending content: SHANLU_PENDING=1 build-passages.py and build-speech.py for every level, then this, then build again
without the variable. Writes review/chinese-ai-new-items/listen-more-HSK<n>[-k].md (split at about 38 KB)."""
import json, os, subprocess, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'review', 'chinese-ai-new-items')
LIMIT = 38000

JS = r"""
global.window = {};
require('./data/passages.js');
for (const n of [1, 2, 3, 4, 5, 6]) { try { require('./data/hsk' + n + '-speak.js'); } catch (e) {} }
const sp = {}; for (const n of [1, 2, 3, 4, 5, 6]) { const d = window['HSK' + n + '_SPEAK']; if (d) sp[n] = d.scenarios; }
process.stdout.write(JSON.stringify({ p: window.SHANLU_PASSAGES, s: sp }));
"""


def head(n):
    return ('以下是我为 HSK %d 学习网站写的听力和口语练习的新题目。请你作为母语者和中文老师检查。\n'
            '**只列出有问题的地方**，不用表扬。每个问题请写：编号 / 原文 / 问题是什么（简单的中文，加一行英文）/ 更好的说法（只用 HSK 1 到 HSK %d 的词）。\n'
            '题型：T = 判断（对 / 错 / 没说：对话里没提到）；O = 按事情发生的先后排列（下面的顺序就是正确顺序）；N = 对话停在这里，选下一句（✓ 是原文的下一句，另外三句要明显不对，但不能太傻）；'
            'I = 推断题（在哪儿、什么关系、心情、为什么），✓ 是正确答案；Q（口语）= 学习者和明明对话以后，回答关于明明说的话的问题，✓ 是正确答案。\n'
            '需要特别注意：1) 答案是不是真的只有一个对，能不能只靠听对话回答；2) “没说”的句子是不是对话里真的没说，也推不出来；3) 语法和自然度；4) 英文和中文意思是否一致；5) 对 HSK %d 来说太难的词；6) 拼音。\n'
            '如果全部没问题，请回答“没有发现问题”。\n\n'
            'Hello! These are new question types for the listening and speaking practice of an HSK %d study site. Please check them as a native speaker and Chinese teacher. '
            '**Report only the problems**: number / item / what is wrong (simple Chinese plus one line of English) / a better version (HSK 1 to %d words only).\n'
            'Types: T = true / false / not said (not mentioned in the dialogue); O = events in the order they happen (the order shown is the right one); '
            'N = the dialogue stops here, pick the next line (✓ is the real next line; the other three must be clearly wrong but not silly); '
            'I = inference (where, relationship, feelings, why), ✓ is right; Q (speaking) = after the learner\'s conversation with Mingming, questions about what Mingming said, ✓ is right.\n'
            'Watch for: one right answer only, answerable from the dialogue; "not said" really not said or implied; grammar and naturalness; English matching the Chinese; words too hard; pinyin.\n'
            'If there are no problems, answer "No problems found".\n\n---\n\n') % (n, n, n, n, n)


def main():
    d = json.loads(subprocess.run(['node', '-e', JS], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    levels = [int(a) for a in sys.argv[1:]] or [1, 2, 3, 4, 5, 6]
    for n in levels:
        blocks = []
        for i, p in enumerate(d['p'].get(str(n), []), 1):
            if not p.get('tf'): continue
            b = ['## P%d. %s (%s)' % (i, p['title'], p['id']), '']
            for j, l in enumerate(p['lines']): b.append('%d. %s：%s' % (j + 1, l['s'], l['zh']))
            b.append('')
            for j, t in enumerate(p['tf'], 1):
                b.append('- T%d [%s] %s  (%s) = %s%s' % (j, t['a'], t['zh'], t['py'], t['en'], ('  ← 第 %s 句' % ','.join(str(x + 1) for x in t['line'])) if t['line'] else ''))
            b.append('- O（正确顺序）: ' + ' → '.join('%s (%s)' % (o['zh'], o['en']) for o in p['order']))
            nx = p['next']
            b.append('- N 对话停在第 %d 句以前。下一句是谁说？%s。✓ %s' % (nx['at'] + 1, p['lines'][nx['at']]['s'], p['lines'][nx['at']]['zh']))
            for o in nx['opts']: b.append('    ✗ %s  (%s) = %s' % (o['zh'], o['py'], o['en']))
            for j, q in enumerate(p['infer'], 1):
                b.append('- I%d %s  (%s) = %s' % (j, q['zh'], q['py'], q['en']))
                b.append('    ✓ ' + q['opts'][0]['zh'] + ' / ' + ' / '.join(o['zh'] for o in q['opts'][1:]))
            blocks.append('\n'.join(b) + '\n')
        for i, s in enumerate(d['s'].get(str(n)) or d['s'].get(n) or [], 1):
            if not s.get('qs'): continue
            b = ['## S%d. 口语：%s (%s)' % (i, s['title'], s['id']), '']
            for j, a in enumerate(s['ai']):
                b.append('明明 %d：%s' % (j + 1, a['zh']))
                if j < len(s['you']): b.append('学习者：%s' % s['you'][j]['zh'])
            b.append('')
            for j, q in enumerate(s['qs'], 1):
                b.append('- Q%d %s  (%s) = %s  ← 明明第 %s 句' % (j, q['zh'], q['py'], q['en'], ','.join(str(x + 1) for x in q['line'])))
                b.append('    ✓ ' + q['opts'][0]['zh'] + ' / ' + ' / '.join(o['zh'] for o in q['opts'][1:]))
            blocks.append('\n'.join(b) + '\n')
        parts, cur = [], ''
        for b in blocks:
            if cur and len((head(n) + cur + b).encode('utf-8')) > LIMIT:
                parts.append(cur); cur = ''
            cur += b + '\n'
        if cur: parts.append(cur)
        for k, body in enumerate(parts, 1):
            name = 'listen-more-HSK%d%s.md' % (n, '-%d' % k if len(parts) > 1 else '')
            open(os.path.join(OUT, name), 'w', encoding='utf-8').write(head(n) + body)
            print('wrote', name, len((head(n) + body).encode('utf-8')), 'bytes')


if __name__ == '__main__':
    main()
