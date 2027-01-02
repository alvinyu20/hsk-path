#!/bin/sh
# Runs only the checks a change needs, so a small change does not pay for the whole suite.
#
#   sh tools/check-quick.sh content /path/to/complete.json   # words, sentences, grammar, review packets (no browser)
#   sh tools/check-quick.sh ui                               # version stamp + data --check builders + worker tests + every unit test + the browser tests marked quick in tools/tests.json (HSK 1 to 5 passes included); for changes to app.js, index.html, styles.css
#   sh tools/check-quick.sh l2 /path/to/complete.json        # only HSK 2: build, sentence checks and the HSK 2 browser pass (for changes to content/l2)
#   sh tools/check-quick.sh l3 /path/to/complete.json        # only HSK 3: build, sentence checks and the HSK 3 browser pass (for changes to content/l3)
#   sh tools/check-quick.sh l4 /path/to/complete.json        # only HSK 4: build, sentence checks and the HSK 4 browser pass (for changes to content/l4)
#   sh tools/check-quick.sh l5 /path/to/complete.json        # only HSK 5: the same for content/l5
#   sh tools/check-quick.sh l6 /path/to/complete.json        # only HSK 6: the same for content/l6
#   sh tools/check-quick.sh full /path/to/complete.json      # everything (use before a bigger release or when unsure)
set -e
cd "$(dirname "$0")/.."
# last CMD...: run a command, show only its last line, and stop everything if it fails (a pipe into tail would hide the failure)
last() { _o=$(mktemp); if "$@" > "$_o" 2>&1; then tail -n 1 "$_o"; rm -f "$_o"; else cat "$_o"; rm -f "$_o"; echo "FAILED: $*"; exit 1; fi; }
MODE="${1:-ui}"
DATASET="${2:-../hsk-dataset/complete.json}"
case "$MODE" in
  content) bash tools/check-all.sh "$DATASET" --no-browser ;;
  ui)
    node tools/build-site.js --check
    python3 tools/build-path.py --check | tail -n 1
    python3 tools/build-journey.py --check
    last python3 tools/build-char-glosses.py --check
    last python3 -W ignore tools/build-games.py --check
    last python3 tools/build-confusers.py --check
    last python3 tools/build-finales.py --check
    last python3 tools/build-coverage.py --check
    python3 tools/check-pinyin-course.py | tail -n 1
    (cd worker && [ -d node_modules ] && node test.mjs | tail -1) || true
    # every unit test, then the quick browser tests, from tools/tests.json (the one list of tests)
    node tools/run-tests.js --unit --short --stop
    node tools/run-tests.js --quick --short --stop
    echo "ui checks passed (plain style only; run 'full' to also check the 儿-style pass and the content)" ;;
  l2)
    last env LEVEL=2 python3 -W ignore tools/build-words.py
    last env LEVEL=2 python3 -W ignore tools/build-grammar.py
    last env LEVEL=2 python3 -W ignore tools/check-grammar-vocab.py
    last env LEVEL=2 python3 -W ignore tools/build-webs.py
    last env LEVEL=2 python3 -W ignore tools/build-speech.py
    last env LEVEL=2 python3 -W ignore tools/build-exam.py
    node tools/dump-sentences.js 2 > /tmp/shanlu-sentences-l2.json
    python3 -W ignore tools/check-content.py /tmp/shanlu-sentences-l2.json --level 2 --dataset "$DATASET"
    node tools/dump-sentences.js 2 --plain > /tmp/shanlu-sentences-l2-plain.json
    python3 -W ignore tools/check-content.py /tmp/shanlu-sentences-l2-plain.json --level 2 --dataset "$DATASET" --plain
    NODE_PATH="$(npm root -g)" node tools/smoke-test-l2.js ;;
  l3)
    last env LEVEL=3 python3 -W ignore tools/build-words.py
    last env LEVEL=3 python3 -W ignore tools/build-grammar.py
    last env LEVEL=3 python3 -W ignore tools/check-grammar-vocab.py
    last env LEVEL=3 python3 -W ignore tools/build-webs.py
    last env LEVEL=3 python3 -W ignore tools/build-speech.py
    last env LEVEL=3 python3 -W ignore tools/build-exam.py
    node tools/dump-sentences.js 3 > /tmp/shanlu-sentences-l3.json
    python3 -W ignore tools/check-content.py /tmp/shanlu-sentences-l3.json --level 3 --dataset "$DATASET"
    LEVEL=3 python3 -W ignore tools/check-ties.py /tmp/shanlu-sentences-l3.json
    node tools/dump-sentences.js 3 --plain > /tmp/shanlu-sentences-l3-plain.json
    python3 -W ignore tools/check-content.py /tmp/shanlu-sentences-l3-plain.json --level 3 --dataset "$DATASET" --plain
    NODE_PATH="$(npm root -g)" node tools/smoke-test-l3.js ;;
  l4)
    last env LEVEL=4 python3 -W ignore tools/build-words.py
    last env LEVEL=4 python3 -W ignore tools/build-grammar.py
    last env LEVEL=4 python3 -W ignore tools/check-grammar-vocab.py
    last env LEVEL=4 python3 -W ignore tools/build-webs.py
    last env LEVEL=4 python3 -W ignore tools/build-speech.py
    last env LEVEL=4 python3 -W ignore tools/build-exam.py
    node tools/dump-sentences.js 4 > /tmp/shanlu-sentences-l4.json
    python3 -W ignore tools/check-content.py /tmp/shanlu-sentences-l4.json --level 4 --dataset "$DATASET"
    LEVEL=4 python3 -W ignore tools/check-ties.py /tmp/shanlu-sentences-l4.json
    node tools/dump-sentences.js 4 --plain > /tmp/shanlu-sentences-l4-plain.json
    python3 -W ignore tools/check-content.py /tmp/shanlu-sentences-l4-plain.json --level 4 --dataset "$DATASET" --plain
    NODE_PATH="$(npm root -g)" node tools/smoke-test-l4.js ;;
  l5)
    last env LEVEL=5 python3 -W ignore tools/build-words.py
    last env LEVEL=5 python3 -W ignore tools/build-grammar.py
    last env LEVEL=5 python3 -W ignore tools/check-grammar-vocab.py
    last env LEVEL=5 python3 -W ignore tools/build-webs.py
    last env LEVEL=5 python3 -W ignore tools/build-speech.py
    last env LEVEL=5 python3 -W ignore tools/build-exam.py
    node tools/dump-sentences.js 5 > /tmp/shanlu-sentences-l5.json
    python3 -W ignore tools/check-content.py /tmp/shanlu-sentences-l5.json --level 5 --dataset "$DATASET"
    LEVEL=5 python3 -W ignore tools/check-ties.py /tmp/shanlu-sentences-l5.json
    node tools/dump-sentences.js 5 --plain > /tmp/shanlu-sentences-l5-plain.json
    python3 -W ignore tools/check-content.py /tmp/shanlu-sentences-l5-plain.json --level 5 --dataset "$DATASET" --plain
    NODE_PATH="$(npm root -g)" node tools/smoke-test-l5.js ;;
  l6)
    last env LEVEL=6 python3 -W ignore tools/build-words.py
    last env LEVEL=6 python3 -W ignore tools/build-grammar.py
    last env LEVEL=6 python3 -W ignore tools/check-grammar-vocab.py
    last env LEVEL=6 python3 -W ignore tools/build-webs.py
    last env LEVEL=6 python3 -W ignore tools/build-speech.py
    last env LEVEL=6 python3 -W ignore tools/build-exam.py
    node tools/dump-sentences.js 6 > /tmp/shanlu-sentences-l6.json
    python3 -W ignore tools/check-content.py /tmp/shanlu-sentences-l6.json --level 6 --dataset "$DATASET"
    LEVEL=6 python3 -W ignore tools/check-ties.py /tmp/shanlu-sentences-l6.json
    node tools/dump-sentences.js 6 --plain > /tmp/shanlu-sentences-l6-plain.json
    python3 -W ignore tools/check-content.py /tmp/shanlu-sentences-l6-plain.json --level 6 --dataset "$DATASET" --plain
    NODE_PATH="$(npm root -g)" node tools/smoke-test-l6.js ;;
  full) bash tools/check-all.sh "$DATASET" ;;
  *) echo "usage: check-quick.sh content|ui|l2|l3|l4|l5|l6|full [dataset]"; exit 2 ;;
esac
