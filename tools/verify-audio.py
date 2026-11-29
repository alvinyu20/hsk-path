#!/usr/bin/env python3
"""Checks the recordings without listening: a speech recogniser listens to each one and we compare what it HEARD with the text we MEANT.

  python3 tools/verify-audio.py [--limit N]      (writes audio/verify.json; the "Audio verify" workflow runs it)

Recogniser: FunASR paraformer-zh (open model, Chinese, downloaded on first use; no key, no cost). Statuses per recording:
  ok          the recogniser wrote exactly the text we meant (儿 and punctuation ignored)
  homophone   different characters but the same syllables (toneless), e.g. it picked 事 for 是: the sounds are right
  differs     different syllables: the recording probably sounds wrong (a swallowed or changed sound such as 如果 heard as 书果, a cut-off word)
  extra       it heard our text PLUS more (a stray syllable before or after): either the recogniser made it up from the tail, or the recording has a stray sound
  unsure      it answered in Latin letters (it does that for a bare one-syllable word, e.g. "when" for 万): not counted as wrong, not counted as right
Limits, so nobody trusts it too far: a recogniser is helped by context and can "fix" a bad sound in a sentence; it does NOT check tones (it only
sees the characters it chose); numerals it writes as digits are skipped. So "ok" is good news but not proof, and "differs" means listen to this one.
audio/verify.json keeps only what needs a look: {"model","when","checked","ok","homophone"/"differs"/"extra"/"unsure":{key:heard},"trial2":{file:{heard,status}} (every trial file, ok or not)}.
"""
import argparse, json, os, re, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO = os.path.join(ROOT, 'audio')
HAN = re.compile(r'[一-鿿]')


def han(s):
    return ''.join(c for c in s if HAN.match(c) and c != '儿')


def syl_sets(text):
    from pypinyin import pinyin, Style
    return [set(x) for x in pinyin(text, style=Style.NORMAL, heteronym=True)]


def syl_heard(text):
    from pypinyin import lazy_pinyin
    return lazy_pinyin(text)


def judge(meant, heard):
    """-> 'ok' | 'homophone' | 'extra' | 'differs' | 'unsure' | 'skip'"""
    if re.search(r'[0-9]', heard):
        return 'skip'
    if re.search(r'[A-Za-z]', heard):
        return 'unsure'
    m, h = han(meant), han(heard)
    if m == h:
        return 'ok'
    if m and m in h:
        return 'extra'
    if len(m) == len(h):
        sets, got = syl_sets(m), syl_heard(h)
        if all(g in s for g, s in zip(got, sets)):
            return 'homophone'
    return 'differs'


class Asr:
    def __init__(self):
        from funasr import AutoModel
        self.m = AutoModel(model='paraformer-zh', disable_update=True)

    def __call__(self, mp3):
        with tempfile.TemporaryDirectory() as d:
            wav = os.path.join(d, 'a.wav')
            r = subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', mp3, '-ac', '1', '-ar', '16000', wav], capture_output=True)
            if r.returncode != 0:
                return ''
            res = self.m.generate(input=wav)
        return (res[0].get('text', '') if res else '') or ''


def items(shard=None):
    """-> [(key, text, file)] for every recording in audio/index.json (key starts with "m|" for the man's voice); shard (k, n) = only part k of n"""
    sys.path.insert(0, os.path.join(ROOT, 'tools'))
    from audiostore import in_shard
    idx = json.load(open(os.path.join(AUDIO, 'index.json'), encoding='utf-8'))
    out = []
    for k, f in idx.items():
        p = os.path.join(AUDIO, f)
        if in_shard(f, shard) and os.path.exists(p):
            out.append((k, k[2:] if k.startswith('m|') else k, p))
    return out


def merge(files, out):
    res = {'model': 'funasr paraformer-zh', 'when': time.strftime('%Y-%m-%d'), 'checked': 0, 'ok': 0, 'skipped': 0,
           'remade': 0, 'remade_keys': [], 'homophone': {}, 'differs': {}, 'extra': {}, 'unsure': {}}
    for f in files:
        r = json.load(open(f, encoding='utf-8'))
        for k in ('checked', 'ok', 'skipped'):
            res[k] += r.get(k, 0)
        for k in ('homophone', 'differs', 'extra', 'unsure'):
            res[k].update(r.get(k, {}))
    json.dump(res, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=0, sort_keys=True)
    print('merged %d parts: checked %d: %d ok, %d same sounds, %d DIFFER, %d with extra sounds, %d unsure, %d skipped'
          % (len(files), res['checked'], res['ok'], len(res['homophone']), len(res['differs']), len(res['extra']), len(res['unsure']), res['skipped']))
    for k, h in list(res['differs'].items())[:80]:
        print('  DIFFERS %s  heard: %s' % (k, h))


def main(asr=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--shard', default='', help='k/n: check only part k of n (the workflow runs the parts side by side)')
    ap.add_argument('--out', default=os.path.join(AUDIO, 'verify.json'))
    ap.add_argument('--merge', nargs='+', help='join the result files of the parts into --out, then stop')
    a = ap.parse_args()
    if a.merge:
        return merge(a.merge, a.out)
    sys.path.insert(0, os.path.join(ROOT, 'tools'))
    from audiostore import parse_shard
    todo = items(parse_shard(a.shard))
    if a.limit:
        todo = todo[:a.limit]
    asr = asr or Asr()
    res = {'model': 'funasr paraformer-zh', 'when': time.strftime('%Y-%m-%d'), 'checked': 0, 'ok': 0, 'skipped': 0,
           'remade': 0, 'remade_keys': [], 'homophone': {}, 'differs': {}, 'extra': {}, 'unsure': {}}
    t0 = time.time()
    for n, (key, meant, p) in enumerate(todo):
        try:
            heard = asr(p)
        except Exception as e:
            print('  asr failed for', key, repr(e)); continue
        st = judge(meant, heard)
        res['checked'] += 1
        if st == 'ok':
            res['ok'] += 1
        elif st == 'skip':
            res['skipped'] += 1
        else:
            res[st][key] = heard
        if (n + 1) % 100 == 0:
            print('  %d / %d  (%.0f s)' % (n + 1, len(todo), time.time() - t0), flush=True)
    json.dump(res, open(a.out, 'w', encoding='utf-8'), ensure_ascii=False, indent=0, sort_keys=True)
    print('checked %d: %d ok, %d same sounds, %d DIFFER, %d with extra sounds, %d unsure, %d skipped'
          % (res['checked'], res['ok'], len(res['homophone']), len(res['differs']), len(res['extra']), len(res['unsure']), res['skipped']))
    for k, h in list(res['differs'].items())[:60]:
        print('  DIFFERS %s  heard: %s' % (k, h))


if __name__ == '__main__':
    main()
