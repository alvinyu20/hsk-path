#!/usr/bin/env python3
"""Review pack for Tell them apart sets that are still `pending` (new sets wait off the site until a DeepSeek/Qwen review is applied).

Run:  python3 tools/make-review-tellapart.py
It builds data/games.js once with the pending sets in (for their pinyin), writes
review/chinese-ai-new-items/tellapart-new-<date>.md, then builds data/games.js again without them, so the site data is unchanged.
After the review: apply the fixes, delete "pending" from the sets, and run python3 -W ignore tools/build-games.py.
"""
import datetime, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'review', 'chinese-ai-new-items')

HEAD = ('你好！我正在做一个 HSK 学习网站（按 2025 年新版《HSK 考试大纲》）。小游戏“Tell them apart”（分辨相近的语法词）：每张卡片是一个句子，中间有一个空，'
        '学习者要从两三个容易混淆的词里选一个。选错时，网站会用英文解释为什么。下面是新做的几组卡片。请你以中国母语者和汉语老师的身份检查。\n'
        '**只报告有问题的地方**，不要夸奖，也不要重复没问题的内容。对每个问题，请写：编号 / 原文 / 哪里不好（简单中文，再加一句英文）/ 更好的说法（只用该级别及以下的词）。\n'
        '**最重要的一点：每个空里，别的选项是不是其实也对？** 如果另一个选项也自然、也正确（意思可能稍有不同但和英文翻译相符），请一定指出，因为学习者选了它会被判错。'
        '（有些卡片已经写了 also：那些词也算对。）\n'
        '另外请注意：1) 英文解释（means / why）有没有说错或说得太绝对；2) 句子是否自然、地道；3) 语法错误；4) 英文翻译和中文是否一致；'
        '5) 拼音是否正确（多音字、轻声、变调、词与词之间的空格）；6) 对该级别来说太难的词（以 2025 年新版大纲为准，不是旧版 HSK 2.0）。\n'
        '如果某一组全部没问题，请回答“没有发现问题”。\n\n'
        'Hello! I am building an HSK study site (2025 syllabus). Mini-game "Tell them apart": each card is a sentence with one gap, and the learner picks '
        'one of two or three easily confused words. A wrong pick gets an English explanation. Below are new sets. Please check every card as a native '
        'speaker and Chinese teacher.\n'
        '**Report only the problems.** For each: number / the item / what is wrong (simple Chinese plus one line of English) / a better version using only '
        'words of that level or below.\n'
        '**Most important: for each gap, is another option ALSO correct?** If another option is natural and fits the English, say so: the learner would be '
        'marked wrong for good Chinese. (Cards marked "also" already accept those words.)\n'
        'Also check: 1) the English explanations (means / why): wrong or too strong; 2) natural wording; 3) grammar mistakes; 4) English that does not match '
        'the Chinese; 5) pinyin (multiple readings, neutral tones, tone changes, spacing); 6) words too hard for the level (2025 syllabus, not HSK 2.0).\n'
        'If a set has no problems, answer "No problems found".\n\n---\n')


def build(pending):
    env = dict(os.environ)
    if pending:
        env['SHANLU_PENDING'] = '1'
    else:
        env.pop('SHANLU_PENDING', None)
    subprocess.run([sys.executable, '-W', 'ignore', os.path.join(ROOT, 'tools', 'build-games.py')], cwd=ROOT, env=env, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main():
    pend = set()
    for n in range(1, 6):
        p = os.path.join(ROOT, 'content', 'tellapart.json' if n == 1 else 'l%d/tellapart.json' % n)
        if os.path.exists(p):
            pend |= {s['id'] for s in json.load(open(p, encoding='utf-8')) if s.get('pending')}
    if not pend:
        print('no pending sets'); return
    build(True)
    try:
        js = open(os.path.join(ROOT, 'data', 'games.js'), encoding='utf-8').read()
        data = json.loads(js[js.index('=') + 1:].strip().rstrip(';'))
    finally:
        build(False)
    out = [HEAD]
    for n in sorted(data['tellapart'], key=int):
        for s in data['tellapart'][n]:
            if s['id'] not in pend:
                continue
            tag = 'T%s-%s' % (n, s['id'])
            out.append('\n## %s. HSK %s: %s  (options: %s)\n' % (tag, n, s['title'], ' / '.join(s['opts'])))
            out.append('**What each option means (shown when it is picked by mistake):**\n')
            out += ['- %s: %s\n' % (o, m) for o, m in zip(s['opts'], s['means'])]
            out.append('\n**Cards** (the right answer is in 【 】):\n')
            for i, it in enumerate(s['items'], 1):
                zh = it['pre'] + '【' + it['a'] + '】' + it['post']
                also = ('  [also accepted: %s]' % ', '.join(it['also'])) if it.get('also') else ''
                out.append('%s.%d. %s  (%s)  — %s%s\n   - why: %s\n' % (tag, i, zh, it['py'], it['en'], also, it['why']))
    name = 'tellapart-new-%s.md' % datetime.date.today().isoformat()
    open(os.path.join(OUT, name), 'w', encoding='utf-8').write(''.join(out))
    print('wrote review/chinese-ai-new-items/%s (%d sets)' % (name, len(pend)))


if __name__ == '__main__':
    main()
