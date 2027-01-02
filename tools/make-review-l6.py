#!/usr/bin/env python3
"""The first DeepSeek review of HSK 6 (1 Jan 2027): every word card, grammar lesson, dialogue, scene, clip, exam item, game and Path stop,
in packs of about 30 KB: review/chinese-ai-new-items/hsk6-<part>-N-of-M.md. HSK 6 went live before this review (Alvin, 1 Jan), so the packs
read what the site shows now (data/hsk6-*.js, data/passages.js, data/games.js, content/l6/, content/path-theme.json).

  python3 tools/make-review-l6.py            writes every pack (old hsk6-* packs are removed first; replies stay)
  DASHSCOPE_API_KEY=... node tools/deepseek-review.js review/chinese-ai-new-items/hsk6-*.md      sends them and saves the replies
"""
import glob, json, os, re, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'review', 'chinese-ai-new-items')
LIMIT = 30000
C = lambda *p: json.load(open(os.path.join(ROOT, 'content', *p), encoding='utf-8'))
D = json.loads(subprocess.check_output(['node', '-e', '''const w={};global.window=w;const fs=require("fs"),R=process.argv[1]+"/data/";
["hsk6-words","hsk6-grammar","hsk6-webs","hsk6-speak","hsk6-listen","hsk6-exam","passages","games"].forEach(f=>(0,eval)(fs.readFileSync(R+f+".js","utf8")));
console.log(JSON.stringify({W:w.HSK6_WORDS,G:w.HSK6_GRAMMAR,B:w.HSK6_WEBS,S:w.HSK6_SPEAK,L:w.HSK6_LISTEN,E:w.HSK6_EXAM,P:w.SHANLU_PASSAGES[6],T:w.SHANLU_GAMES}))''', ROOT]).decode())

INTRO_ZH = ('你好！这是一个 HSK 学习网站（新版 HSK 3.0 大纲，2025 年词表）六级的内容，由 AI 写成，还没有中国老师看过。请你作为母语者和中文老师仔细检查。\n'
            '**只列出有问题的地方**，不用表扬，也不用重复没问题的内容。每个问题请写：编号 / 原文 / 问题是什么（简单的中文，再加一行英文）/ 更好的说法。\n'
            '请只报告真正的错误：不自然或没有人这么说的中文、语法错误、用词不当、中文和英文意思不一致、拼音错误、题目有两个对的答案或者没有对的答案、事实错误。\n'
            '不要报告难度：六级的词表是网站自己核对过的（不是 HSK 2.0 的六级）。“更好的说法”请尽量只用常用词。\n')
INTRO_EN = ('Hello! This is HSK 6 content (HSK 3.0, the 2025 word lists) for a study site. It was written by an AI and no Chinese teacher has read it. Please check it as a native speaker and Chinese teacher. '
            '**Report only the problems**: number / the text / what is wrong (simple Chinese plus one line of English) / a better version. Real mistakes only: Chinese nobody would say, grammar, wrong word choice, '
            'English that does not match, wrong pinyin, a question with two right answers or none, wrong facts. Do not report difficulty: the word lists are already checked.\n'
            'If there are no problems, answer "没有发现问题 / No problems found".\n\n---\n\n')
packs = []


def write(part, what, blocks):
    parts, cur = [], ''
    for b in blocks:
        if cur and len((cur + b).encode('utf-8')) > LIMIT - 3500:
            parts.append(cur); cur = ''
        cur += b.rstrip('\n') + '\n\n'
    if cur:
        parts.append(cur)
    for i, body in enumerate(parts, 1):
        name = 'hsk6-%s-%d-of-%d.md' % (part, i, len(parts))
        with open(os.path.join(OUT, name), 'w', encoding='utf-8') as f:
            f.write(INTRO_ZH + '\n这一份是：' + what + '\n\n' + INTRO_EN + body)
        packs.append(name)


for f in glob.glob(os.path.join(OUT, 'hsk6-*.md')):
    os.remove(f)

# 1. word cards
bl = []
for i, w in enumerate(D['W'], 1):
    b = ['%d. **%s** %s (%s) = %s' % (i, w['zh'], w['py'], w.get('pos') or '-', w['en'])]
    if w.get('note'):
        b.append('   - 说明 note: ' + w['note'])
    for e in [w['ex']] + (w.get('more') or []):
        b.append('   - %s = %s' % (e['zh'], e['en']))
    bl.append('\n'.join(b))
write('words', '单词卡：词、拼音、词性、英文意思、用法说明和三个例句。请特别看：英文意思对不对、例句自然不自然、拼音对不对。', bl)

# 2. grammar
def lean(o):      # without pinyin and the site's own bookkeeping
    if isinstance(o, dict):
        return {k: lean(v) for k, v in o.items() if not re.search(r'(^py|py$|Py$|^id$|^tokens$|^toks$|^w$|^words$|^parts$|^accepts$|^cat|^lv$|^src$)', k) and v not in (None, '', [], {})}
    return [lean(x) for x in o] if isinstance(o, list) else o


bl = []
for l in D['G']['lessons']:
    bl.append('## 语法 ' + l['id'] + '\n```json\n' + json.dumps(lean(l), ensure_ascii=False, separators=(',', ':')) + '\n```')
write('grammar', '语法课：解释、例句和练习题（英文解释也请看）。', bl)
pts = {p['id']: p['title'] for p in C('l6', 'gpoints.json')}
rows = [x.rstrip('\n').split('\t') for x in open(os.path.join(ROOT, 'content', 'l6', 'gwrite.tsv'), encoding='utf-8') if x.strip() and not x.startswith('#')]
sit = {}
for x in open(os.path.join(ROOT, 'content', 'l6', 'gwrite-sit.tsv'), encoding='utf-8'):
    if x.strip() and not x.startswith('#'):
        p = x.rstrip('\n').split('\t'); sit[(p[0], p[1])] = p[2]
bl = ['- %s [%s] %s%s' % (r[0], pts.get(r[0], ''), ' | '.join(r[1:]), ('\n  情境 situation: ' + next((v for (a, z), v in sit.items() if a == r[0] and z in r), '')) if any(a == r[0] and z in r for (a, z) in sit) else '') for r in rows]
write('write-it', '造句练习：英文提示、标准答案（和别的可以接受的答案）、必须用到的结构，有的还有情境。请看答案自然不自然，是不是还有很常见的别的说法应该算对。', bl)

# 3. dialogues
bl = []
for k, p in enumerate(D['P'], 1):
    b = ['## P%d. %s (%s): %s' % (k, p['title'], p['id'], p['scene'])]
    b += ['%d. %s：%s = %s' % (i, l['s'], l['zh'], l['en']) for i, l in enumerate(p['lines'], 1)]
    for j, q in enumerate(p['qs'], 1):
        b.append('- Q%d %s ✓ %s' % (j, q['zh'], ' / '.join(o['zh'] for o in q['opts'])))
    for j, t in enumerate(p.get('tf') or [], 1):
        b.append('- T%d [%s] %s' % (j, t['a'], t['zh']))
    if p.get('order'):
        b.append('- O: ' + ' → '.join(o['zh'] for o in p['order']))
    nx = p.get('next')
    if nx:
        b.append('- N（第 %d 句以前停下，选下一句）✗ ' % (nx['at'] + 1) + ' / '.join(o['zh'] for o in nx['opts']))
    for j, q in enumerate(p.get('infer') or [], 1):
        b.append('- I%d %s ✓ %s' % (j, q['zh'], ' / '.join(o['zh'] for o in q['opts'])))
    bl.append('\n'.join(b))
write('dialogues', '听力对话和题目。✓ 后面的第一个选项是对的。T = 对 / 错 / 没说；O = 事情的先后；N = 下一句（✗ 是三个错的选项，不能也说得通）；I = 推断。', bl)

# 4. scenes, clips, phrases
bl = []
for s in D['S']['scenarios']:
    b = ['## %s (%s)' % (s['title'], s['id']), '目标 goals: ' + ' | '.join(s['goals'])]
    for i, a in enumerate(s['ai']):
        b.append('- 明明：%s = %s' % (a['zh'], a['en']))
        if i < len(s['you']):
            b.append('- 你：%s = %s' % (s['you'][i]['zh'], s['you'][i]['en']))
    for q in s.get('qs') or []:
        b.append('- Q %s ✓ %s' % (q['zh'], ' / '.join(o['zh'] if isinstance(o, dict) else o for o in q['opts'])))
    bl.append('\n'.join(b))
bl.append('## 常用句 phrases\n' + '\n'.join('- %s = %s' % (p['zh'], p['en']) for p in D['S']['phrases']))
bl.append('## 听写句 clips（后面是发音说明）\n' + '\n'.join('- %s = %s (%s)' % (c['zh'], c['en'], ' / '.join(C('l6', 'listening.json')['clips'][i]['notes'])) for i, c in enumerate(D['L']['clips'])))
write('scenes', '角色扮演对话、常用句和听写句。', bl)

# 5. exam
E = D['E']
o4 = lambda o: '✓ ' + ' / '.join(x['zh'] for x in o)
bl = []
for i, e in enumerate(E['L1'], 1):
    bl.append('L1-%d. %s\n   = %s\n   %s' % (i, e['say'][0]['zh'], e['say'][0]['en'], o4(e['opts'])))
for p in ('L2', 'L3'):
    for i, e in enumerate(E[p], 1):
        bl.append('%s-%d.\n' % (p, i) + '\n'.join('%s：%s = %s' % (l['s'], l['zh'], l['en']) for l in e['say']) + '\n' + '\n'.join('- %s %s' % (q['q']['zh'], o4(q['opts'])) for q in e['qs']))
write('exam-listening', '模拟考试听力：短文、长文和采访。✓ 后面的第一个选项是对的，另外三个必须是错的。', bl)
bl = []
for i, e in enumerate(E['R1'], 1):
    bl.append('R1-%d. %s\n   = %s\n' % (i, e['zh'], e['en']) + '\n'.join('- （%d）%s' % (k, o4(b)) for k, b in enumerate(e['blanks'], 1)))
for i, e in enumerate(E['R2'], 1):
    bl.append('R2-%d. %s\n   = %s\n   （1）到（5）的答案按顺序是前五句，第六句多余：%s' % (i, e['zh'], e['en'], ' / '.join(s['zh'] for s in e['sents'])))
for i, e in enumerate(E['R3'], 1):
    bl.append('R3-%d. %s\n   = %s\n' % (i, e['zh'], e['en']) + '\n'.join('- %s %s' % (q['q']['zh'], o4(q['opts'])) for q in e['qs']))
bl.append('W1 连词成句（空格分开）:\n' + '\n'.join('- %s = %s' % (' '.join(e['words']), e['en']) for e in E['W1']))
bl.append('W2 写汉字:\n' + '\n'.join('- %s (%s) = %s' % (e['zh'], e['ans'], e['en']) for e in E['W2']))
for p in ('W3', 'W4'):
    for i, e in enumerate(E[p], 1):
        bl.append('%s-%d. %s = %s\n任务：%s = %s\n范文：%s\n   = %s' % (p, i, e['zh'], e['en'], e['task'], e['task_en'], e['model'], e['model_en']))
write('exam-reading-writing', '模拟考试阅读和写作：选词填空（✓ 后面第一个是对的，另外三个放进去必须不对）、把句子放回短文、长文阅读、写作任务和范文。也请检查文章里的事实。', bl)

# 6. games, webs, path
bl = []
for s in C('l6', 'tellapart.json'):
    bl.append('## %s\n' % s['title'] + '\n'.join('- %s: %s' % x for x in s['means'].items()) + '\n' + '\n'.join('- %s = %s (%s)' % (i['zh'], i['en'], i['why']) for i in s['items']))
bl.append('## 量词\n' + '\n'.join('- %s = %s（也可以 also: %s）' % (c['zh'], c['en'], ' '.join(c.get('also') or []) or '-') for c in C('measure-words.json')['cards'] if c['lv'] == 6))
bl.append('## 反义词 opposites\n' + '\n'.join('- %s ↔ %s' % (o['a'], o['b']) for o in D['B']['opps']))
for h in D['B']['hubs']:
    bl.append('## 共同的字 %s\n' % h['hub'] + ' '.join(x['zh'] for x in h['words']) + '\n' + '\n'.join('- %s ✓ %s（选项 %s）' % (g['zh'], g['ans'], ' '.join(g['opts'])) for g in h['gaps']))
write('games', '“哪一个对”小游戏（方括号里的是答案，另外的选项放进去必须不对）、量词、反义词、同一个字的词和填空。', bl)
th = C('path-theme.json')['levels']['6']
bl = ['## 学习路线：从西安到喀什的丝绸之路。请检查：地名、拼音、英文名、先后顺序（从东往西）和每一句英文介绍里的事实。']
bl += ['- %s (%s): %s' % (s['zh'], s['title'], s['line']) for s in th['seasons']]
bl += ['%d. %s %s = %s (%s): %s' % (i, u['zh'], u['py'], u['en'], u['stage'], u['scene']) for i, u in enumerate(th['units'].values(), 1)]
g6 = {c for z in D['W'] for c in z['zh']}
low = set(''.join(open(os.path.join(ROOT, 'content', f), encoding='utf-8').read() for f in ('hsk1-official-300.txt', 'hsk2-official-197.txt', 'hsk3-official-491.txt', 'hsk4-official-990.txt', 'hsk5-official-1579.txt')))
new = ['- ' + l.rstrip('\n').replace('\t', ' = ', 1) for l in open(os.path.join(ROOT, 'content', 'char-glosses.tsv'), encoding='utf-8') if l[:1] in g6 and l[:1] not in low]
bl.append('## 单个汉字的意思（显示在词的下面）\n' + '\n'.join(new))
write('path-and-characters', '学习路线上的真实地点，和新汉字的英文意思。', bl)

print('%d packs, %d KB' % (len(packs), sum(os.path.getsize(os.path.join(OUT, p)) for p in packs) // 1024))
for p in packs:
    print('  ' + p, os.path.getsize(os.path.join(OUT, p)))
