# Adding an HSK level (HSK 6 next)

How HSK 2, 3, 4 and 5 were added, written down so HSK 6 can follow the same road. HSK 5 took about a day and a half of work (15–16 Nov 2026, about 45 commits); HSK 6 is bigger (about 1,800 word entries against 1,600). The level only opens to learners at the very end (step 13), so everything before that can be pushed to `main` safely.

Throughout, **N** is the new level (6) and **P** the one before it (5). `content/lN/` is the new level's folder.

---

## Before starting: what to settle with Alvin
1. **Word list.** The site follows the November 2025 exam syllabus (CLEC). HSK 5 was band 5 = 1,600 entries (numbered 2001–3600), 1,579 distinct spellings. Band 6 should be entries 3601–5400 (the trail art already labels HSK 6 "5,400" words in total), but **check this against a real copy of the syllabus**. For HSK 5 the list came from the studycli.org full table, cross-checked with PyPI `hsk30` (machine-extracted from the official PDF) and the open dataset tag `newest-5`. The dataset tags 1,684 words as `newest-6`; for HSK 5 it missed 32 newer words, so don't use it alone.
2. **Exam layout.** For HSK 5 the 2025 exam layout was not found, so the mock exam layout is our own (listening 45, reading 45, writing practice 15). The real HSK 6 has long reading and a summary-writing task; decide what the mock exam covers (handwritten essays can't be graded without the AI).
3. **Path theme.** Each level has its own look: HSK 5 climbs the 五岳 (Five Great Mountains, theme kind `peaks`). Ask Alvin for HSK 6's idea, or offer two or three.
4. **Grammar outline.** The HSK 2–5 outlines are our own (built from the level's words, the Chinese Grammar Wiki and mandarintemple), cross-checked where possible, not the official numbered list. The 20 Nov comparison (`claude/grammar-coverage-check-2026-11-20.md` in the Project) then filled the gaps against the official list. Do the same: outline first, then compare with the official list.
5. **Audio budget.** HSK 5 added roughly 6,000 recordings. Recording runs on Alvin's DashScope (Qwen) key, one level at a time.

---

## The steps

### 1. Word list and level config
- `content/hskN-official-XXXX.tsv` (the full table: number | word | pinyin | part of speech) and `content/hskN-official-YYYY.txt` (one distinct spelling per line).
- `tools/levelcfg.py`: add N to `OFFICIAL_FILES`; update the docstring.
- Headwords that repeat a lower-level word (HSK 5 had 16, like 为 倒 别 行) get no new card; a grammar lesson can cover the new meaning (HSK 5 has `newmean5`). Same-spelling pairs share one card.
- Run the pinyin audit against the official list, as `tools/audit-official-pinyin-l5.py` did (copy it for N), and fix real differences with overrides.

### 2. Word cards
- `content/lN/words.tsv` (word, part of speech, English, example Chinese, example English, [note]) and `content/lN/examples.tsv` (two more examples per word). Sentences **and notes** may only use words of levels 1 to N (`check-content.py` enforces it; a note that names a higher word on purpose needs a waiver).
- Write in chunks of about 75 words, each committed, each passing `env LEVEL=N python3 -W ignore tools/build-words.py` and the level's `check-content.py` run. Expect to teach `check-content.py` new exceptions as you go (HSK 5 needed many).
- `content/char-glosses.tsv`: meanings for the new characters (30 characters max each), then `tools/build-char-glosses.py`; `tools/test-char-glosses.js` covers the level.

### 3. Grammar
- `content/lN/grammar-outline.txt` (the points), `content/lN/grammar.json` (lessons with exercises), `content/lN/gmore.json` (extra exercises; round-trips with `indent=1`), `content/lN/gpoints.json` (points for Grammar review), `content/lN/gwrite.tsv` (Write it prompts, 1–2 per point).
- `content/categories-grammar.json`: put the new lessons in categories.
- `content/example-parts.tsv`: a colour cut for **every** grammar example (`build-grammar.py` dies on a line that doesn't join back into its example).
- `env LEVEL=N python3 -W ignore tools/build-grammar.py` and `tools/check-grammar-vocab.py`.
- Lesson ids must be unique across levels.
- Since December, also per point (`docs/AGENT-REFERENCE.md` has the details):
  - `content/lN/gwrite-sit.tsv`: Write it situations (`# pending` first line until reviewed).
  - `content/grammar-spots.tsv`: the patterns for Show grammar and chat missions. Then run `tools/build-grammar-spots.py`; `tools/test-grammar-spots-js.js` wants 90%+ of the points' own sentences matched in the browser.
  - `content/grammar-anchors.tsv`: one Review anchor per point, from `tools/make-grammar-anchors.py`.

### 4. Word webs and topics
- `content/lN/webs.json` (character hubs, extends, opposites) and the level's topics in `content/topics.json` (round-trips with `indent=1`). `env LEVEL=N python3 -W ignore tools/build-webs.py`; `tools/test-topics.js` lists levels (add N).

### 5. Listening and speaking
- `content/lN/listening.json` (clips) and `content/lN/speaking.json` (scenes; ids unique across levels; a scene can have `alt` lines and a `bad` version). `env LEVEL=N python3 -W ignore tools/build-speech.py`.
- Listening passages: add level-N entries to `content/listening-passages.json` with `"pending": true`, then review (`docs/AGENT-REFERENCE.md`, "Commands", the E4 steps).
- Speaking backdrops: `tools/speak-scenes.js`.
- Dialogue questions beyond the detail ones: `content/listen-more/hskN.txt` (T / O / N / I blocks, `# pending` first line until reviewed; format in `tools/listen_more.py`). Who-said-it and grammar-by-ear questions are made by `build-passages.py`: read the new `gram` questions.
- Play a Part questions: `content/speak-more/hskN.txt`.
- Grammar coverage: `python3 tools/report-grammar-coverage.py` must show 100% of the level's points used in its scenes and dialogues. The Path places a dialogue or scene after the last own-level grammar lesson it uses.

### 6. Mock exam
- `content/lN/exam-N-listening.json`, `exam-N-reading.json`, `exam-N-writing.json`. `tools/build-exam.py` has per-level layouts (HSK 5 added its own block): add N's.
- **Every part's bank must be at least twice what one sitting draws** (`smoke-test-exam-fresh.js` fails otherwise; add N to its level list). Aim higher: 2× gives only two fresh mocks.
- Exam pictures: `tools/test-exam-art.js` loops over levels (add N).

### 7. Games and wrong answers
- `content/lN/tellapart.json` (Tell them apart sets; new sets `pending` until reviewed), measure-word cards in `content/measure-words.json` (`lv`), `tools/build-games.py` loops `range(1, 6)`: make it 7.
- Look-alikes (`content/look-alikes.tsv`), same-meaning groups (`content/same-meaning-groups.tsv`): add the new level's pairs.
- Fast speech sets (`content/fast-speech.json`, `lv`: N), `pending` until reviewed.

### 8. Path and theme
- `content/path.json` (hand-formatted, edit as text): the level's units (topics + grammar stops `{"g": "<lesson id>"}`), and `place` overrides where a word must sit elsewhere.
- `content/path-theme.json` (`indent=2`): the theme (kind `day`, `rail`, `story`, `terms` or `peaks`; a new kind needs code in `tools/build-path.py`, app.js rail rendering and CSS).
- Scenes: `tools/path-scenes.js`. Level colour: `--lvN`/`--lvNs` in `styles.css` (light and dark, around line 150) and `.lvtag.lN`.
- Chapter finales: a line in `content/finales.tsv` for **every** new unit: unit id, glyph (a character of level N or below), can-do ("I can …", 38 characters at most), situation, 3 goals, all in English. Then run `tools/build-finales.py`, which loops `range(1, 6)`; make it 7. It fails if a unit has no line.
- Can do book: an ink colour per level, `.cd-lN` (light and dark) in `styles.css` next to `.cd-l5`. Sprint topics: `SPRINT_TOPICS` in app.js have `lv`; add a few for N.
- Build: `tools/build-webs.py`, then `tools/build-path.py` (it loops `[1,2,3,4,5]` twice: add N). `smoke-test-path.js` expects stop counts per level: add N's.

### 9. Preview words for the level below
- `content/preview-hskN.tsv`: the new level's words the HSK P AI chat may use as a preview; `tools/build-preview.py <dataset> N`.

### 10. Code that lists the levels
Search for `[1, 2, 3, 4, 5]`, `range(1, 6)`, `<= 5` and `l5` before opening the level. Known spots (checked again 7 Dec with `grep -n "\[1, 2, 3, 4, 5\]\|range(1, 6)\|<= 5"`):
- `level.js`: `PROGRESS_KEYS` (add `N: 'shanlu-progress-v1-lN'`) and, last of all, `MAX_LEVEL`.
- `app.js`: `lessonById` (loops `n <= 5`), `acctStamps` (`[1, 2, 3, 4, 5]`; the 一二三四五六 labels already go to 6).
- `erhua.js`: the level loop `[1, 2, 3, 4, 5]` (and `content/erhua.tsv` for any new 儿 word on the official list).
- `app.js` also: the Path level list (`[1, 2, 3, 4, 5].filter(n => (PATH[n] || {}).units)`).
- `tools/audio-texts.js` (two loops), `tools/make-review-unseen.py`, `tools/build-path.py` (two loops), `tools/build-games.py`, `tools/build-finales.py`, `tools/make-grammar-anchors.py`, `tools/report-grammar-coverage.py`, `tools/test-exam-art.js`, `tools/test-topics.js`, `tools/test-char-glosses.js`, `tools/test-grammar-spots-js.js`.
- Review pack makers: `make-review-listen-more.py`, `make-review-new-passages.py`, `make-review-gwrite-sit.py`, `make-review-tellapart.py`, `make-meaning-pairs-review.py`.
- Tests: `smoke-test-exam-fresh.js`, `smoke-test-exam-mix.js`, `smoke-test-grv-variety.js`, `smoke-test-grammar-wild.js`.
- `sync.js` loops `page <= 5` when reading the gist's progress files; check it picks up `shanlu-progress-hskN.json`.
- `tools/build-site.js` already looks for levels up to 9.
- `tools/check-all.sh`: copy the "3e. HSK 5" block as "HSK N" (it needs bash). `tools/check-quick.sh`: copy the `l5)` case as `lN)` and add the new browser test to `ui`.
- `.github/workflows/ci.yml`: a browser-test matrix row "HSK N". `.github/workflows/audio.yml`: the level input's description.
- `placement.js` (the level check) reads `MAX_LEVEL`, so it picks up the level when it opens; `smoke-test-placement.js` may need its expectations moved.

### 11. Browser test for the level
- `tools/smoke-test-lN.js`, copied from `smoke-test-l5.js` (about 480 lines) and adjusted: word counts, Path stops, exam layout, theme. Add it to `check-quick.sh` and the CI matrix.

### 12. Review by DeepSeek / Qwen
- A pack generator like `tools/make-ai-review-pack-l5.py` (HSK 5's pack was 23 files in `review/chinese-ai-hsk5/`: word list, grammar explanations, sentences in batches, webs, exam, scripts and clips, character meanings, the Path). Alvin pastes them on his phone through `review/pack.html?f=...` (that page reads `review/chinese-ai-new-items/`; extend it if the pack lives elsewhere).
- Apply only what checks out (CLAUDE.md, "DeepSeek review workflow"); DeepSeek's level claims follow HSK 2.0 and are usually wrong. Log in `CONTENT-CHECKS.md` and a short Project note.

### 13. Open the level
- Run `bash tools/check-all.sh ../hsk-dataset/complete.json` (the full run, browser tests included) and the CI content job.
- Raise `MAX_LEVEL` in `level.js` to N. The 5,000-coin level reward (`PASS_COINS`) and the lock (`PASS_PCT` 80%) work for any level.
- `node tools/build-site.js`, check, commit, push.

### 14. Record the audio
- Dry run: `python3 -W ignore tools/make-audio.py --scope all --level N --dry-run`. Then dispatch `audio.yml` with `level=N` (one level at a time; wait for it). New files go straight to the R2 bucket. Then run the `Audio verify` workflow and look at the flagged ones in `review/audio-check.html`.

### 15. Afterwards
- The feature list in `docs/FEATURES.md`, `CLAUDE.md` and `docs/AGENT-REFERENCE.md` (file map, level lists), the Project note (`claude/hsk6-progress.md`, like `claude/hsk5-progress.md`), and the handoff when Alvin asks.

---

## Traps found while adding HSK 5 (from `claude/hsk5-progress.md`)
- The pinyin engine's context rules (`tools/pinyin_engine.py`, 7 Dec: 种, 干, 还, 当, surnames …) were checked on HSK 1–5 sentences only. After the HSK 6 words go in, dump the HSK 1–5 sentences before and after, read every pinyin change, and read the HSK 6 polyphones by hand (`CONTENT-CHECKS.md`, "Full pass, 7 Dec 2026", has the method).
- A new headword can change how older sentences are read. 个人 (an HSK 5 word) made 一个人 read "yí gèrén" in about 60 sentences until the engine learned `_measure_geren`. Run the **full** content check, all levels, after adding the words.
- `check-lexicon` and `check-ties` found 77 words cut per character and 87 sentences with two equally good cuts (25 cut wrongly). Fix with `lexicon-words.tsv` (with a first-level column, so a new word doesn't steal older text), `segment-prefer.tsv` and `segment-reviewed.tsv`.
- Proper names (美国, 日本, 西藏) need to be lexicon words and in `PROPER` to get a capital.
- A word on the official list in its 儿 form (没法儿) must be in `content/erhua.tsv`, or the plain style still shows 儿.
- Some patterns can't be taught because a key character is from a higher level (把 + verb + 成 needed 成 as a level-6 character).
- The CI content job rebuilds everything and fails if the committed data is stale, so commit the rebuilt `data/` files and review packets.
