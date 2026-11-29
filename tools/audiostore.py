#!/usr/bin/env python3
"""Where the recordings live (B4). Imported by make-audio.py and build-audio.py; run it to download recordings (see below).

Until audio/r2.json exists, every recording is a file in audio/ in this repo, which GitHub Pages serves with the site.
The "Audio to R2" workflow (.github/workflows/audio-r2.yml) copies them to a Cloudflare R2 bucket and writes audio/r2.json:
  {"base": "https://pub-<id>.r2.dev/", "only": false}
  - base: the bucket's public address. The site plays <base>audio/<file> (build-audio.py writes it into data/audio-manifest.js as SHANLU_AUDIO_BASE).
  - only: false while the files are still in the repo as well (nothing else changes); true once the workflow has taken them out of the repo.
    Then audio/index.json is the record of what exists, new recordings go straight to the bucket, and a tool that needs the sound itself
    (verify-audio.py, eval-pitch.js, test-pitch) downloads it first:

  python3 tools/audiostore.py fetch [N]      download the recordings that are not in audio/ yet (only the first N with a number)
"""
import json, os, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO = os.path.join(ROOT, 'audio')


def remote():
    """audio/r2.json as a dict, or None while the recordings only live in the repo"""
    p = os.path.join(AUDIO, 'r2.json')
    if not os.path.exists(p):
        return None
    r = json.load(open(p, encoding='utf-8'))
    if not str(r.get('base', '')).startswith('https://'):
        raise SystemExit('audio/r2.json: "base" must be the https address of the bucket')
    if not r['base'].endswith('/'):
        r['base'] += '/'
    return r


def only_remote():
    r = remote()
    return bool(r and r.get('only'))


def have(file):
    """is there a recording in this file? Once the files have left the repo, audio/index.json is the record (the caller checks the index)."""
    return only_remote() or os.path.exists(os.path.join(AUDIO, file))


def in_shard(f, shard):
    """shard = (k, n): this file belongs to part k of n. Split by the first hex digit of the file name (a hash), so a part is a set of
    name patterns ('0*', '8*' for part 0 of 8) that `aws s3 sync --include` can fetch too; n = 2, 4, 8 or 16 gives even parts."""
    if not shard:
        return True
    k, n = shard
    return int(os.path.basename(f)[0], 16) % n == k


def parse_shard(s):
    if not s:
        return None
    k, n = (int(x) for x in s.split('/'))
    assert 0 <= k < n <= 16, s
    return (k, n)


def fetch(limit=0, shard=None):
    r = remote()
    if not r:
        print('audio/r2.json does not exist: the recordings are in audio/ already'); return 0
    idx = json.load(open(os.path.join(AUDIO, 'index.json'), encoding='utf-8'))
    todo = sorted({f for f in idx.values() if in_shard(f, shard) and not os.path.exists(os.path.join(AUDIO, f))})
    if limit:
        todo = todo[:limit]
    from concurrent.futures import ThreadPoolExecutor

    def one(f):
        try:
            # the bucket's public address answers 403 to Python's default User-Agent, so say who we are
            req = urllib.request.Request(r['base'] + 'audio/' + f, headers={'User-Agent': 'Mozilla/5.0 (Shanlu audio check)', 'Accept': 'audio/mpeg,*/*'})
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = resp.read()
            open(os.path.join(AUDIO, f), 'wb').write(data)
            return 0
        except Exception as e:
            print('could not download', f, e)
            return 1
    bad = 0
    with ThreadPoolExecutor(4) as ex:   # the public r2.dev address rate-limits (429); the workflows use the S3 API instead
        for i, b in enumerate(ex.map(one, todo)):
            bad += b
            if (i + 1) % 1000 == 0:
                print('%d of %d' % (i + 1, len(todo)), flush=True)
    print('downloaded %d recordings (%d failed)' % (len(todo) - bad, bad))
    return 1 if bad else 0


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'fetch':
        # fetch [limit] [--shard k/n]
        rest = sys.argv[2:]; shard = None
        if '--shard' in rest:
            i = rest.index('--shard'); shard = parse_shard(rest[i + 1]); del rest[i:i + 2]
        sys.exit(fetch(int(rest[0]) if rest else 0, shard))
    print(__doc__)
