# CLAUDE.md: Shanlu (hsk-path)

**Start here**
1. Shanlu is a static HSK 1–6 study site; **a push to `main` deploys** it (GitHub Pages). Live: https://alvinyu20.github.io/hsk-path/
2. After any site change run `node tools/build-site.js`, then the smallest check (`sh tools/check-quick.sh ui|content|lN`). CI fails if the stamp step was skipped.
3. Never hand-edit `data/` (generated) or `sw.js` (written by `build-site.js`); edit `content/` or `tools/sw-template.js`, then rebuild.
4. New Chinese content stays `pending` until Alvin's DeepSeek review is applied ("DeepSeek review workflow" below).
5. Details by feature: `docs/AGENT-REFERENCE.md` (big; grep it). Open items and decisions: `HANDOFF.md`. Read nothing else by default.

## What it is
- Shanlu (山路) is a free HSK 1–6 study site (HSK 3.0, 2025 lists): Path, spaced Review, grammar, listening, speaking, AI chat, mock exams, and a Journey side game paid with coins. For Alvin and a few friends, mostly on an iPhone Home Screen app.
- HSK 6 went in on 1 Jan 2027, its DeepSeek review was applied on 2 Jan; the 46 packs are `review/chinese-ai-new-items/hsk6-*.md` (`tools/make-review-l6.py`). Never suggest stroke order, radicals, Word of the day or a Home redesign (full list: HANDOFF.md section 6). No teacher has read the content: it is AI-written, checked by tools and DeepSeek.

## Stack and key files
- No framework. `index.html` = one template with every screen; `runtime.js` renders it (morphdom); `app.js` (~0.9 MB: grep it, never read it whole) holds state `S`, handlers and `renderVals()`. Also `level.js` (`MAX_LEVEL` 6, `PASS_PCT` 80), `sync.js` (pref merging), `friends.js` (Worker client).
- `content/` (hand-edited, Chinese + English, **never pinyin**; HSK 1 at top level, `content/l2`…`l6`) → Python builders `tools/build-*.py` (pinyin via `tools/pinyin_engine.py`) → `data/*.js`.
- `worker/worker.js`: Cloudflare Worker + D1 (friends, sync, AI relay, reminders, answer log). **Deployed by GitHub** (`worker-deploy.yml`, since 22 Dec): a push to `worker/` runs its tests and puts it live (`worker/wrangler.toml` keeps the live setup); `/api/health` answers `v` = the live commit. Needs the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID; until Alvin adds them the job warns and Alvin pastes it by hand. After a change: `cd worker && node test.mjs`, update `worker/README.md`.
- Audio: over 25,000 Qwen recordings in a Cloudflare R2 bucket (`audio/r2.json` has `only: true`); `audio/index.json` is the record.
- `review/`: review packs and replies. `tools/`: builders, checks, `test-*.js` (unit), `smoke-test-*.js` (browser, Playwright via `tools/pw.js`).

## Run, test, deploy
- Local: `python3 -m http.server 8000` in the repo root.
- Fresh sandbox: `pip install --break-system-packages pypinyin jieba` (CI pins 0.55.0 / 0.42.1); `git clone https://github.com/drkameleon/complete-hsk-vocabulary ../hsk-dataset`, check out `HSK_DATASET_REF` from `ci.yml`; `npm ci`; `cd worker && npm install` (else `smoke-test-friends.js` says "skipped" and exits 0).
- Which check:
  - `sh tools/check-quick.sh ui` for app.js / index.html / styles.css (long; stops at the first failure).
  - `sh tools/check-quick.sh l2|l3|l4|l5|l6 ../hsk-dataset/complete.json` for one level's content; `content` for several levels; `full` before a big release.
  - **Every test is in `tools/tests.json`** (the one list, 22 Dec): CI, Safari, `npm run test:unit` and check-quick all run from it via `tools/run-tests.js` (`--unit`, `--group <g>`, `--quick`, `--list [--webkit]`, or file names). A new test file must go on it (`test-tests-list.js` fails otherwise), with a group, and `webkit: false` + `why` if Safari can't run it. One test: `node tools/run-tests.js smoke-test-<name>`. `ui` runs only tests marked `quick`: run the feature's own test too.
  - Full content run: `bash tools/check-all.sh ../hsk-dataset/complete.json --no-browser` (dataset path first). ~10 min; commit everything it rebuilds or CI's content job fails ("a fresh build changed committed files").
- CI (`ci.yml` "checks": stamp, unit, Worker, content rebuild, every browser test by group in Chromium; `safari.yml`: the same groups in WebKit) runs on every push and daily. From the sandbox use `gh api` (REST); `gh workflow run` fails. Deploy = push to `main`; no staging.

## Rules that break things if missed
- **Round-trip formats** or you get a huge diff: `content/topics.json`, `content/l*/gmore.json` = `json.dumps(d, ensure_ascii=False, indent=1) + '\n'`; `content/path-theme.json` indent=2; `content/path.json` hand-formatted (edit as text); `content/l*/exam-*.json` (HSK 3–5) indent=1, no trailing newline.
- **Word levels come from the site's own lists** (`content/hsk*-official-*`), never from DeepSeek or HSK 2.0 memory. Examples may only use words at or below their level.
- **Pinyin**: sentence-dependent readings are rules in `tools/pinyin_engine.py` `sentence()`. `check-content.py` only compares with pypinyin, so after a rule change diff `node tools/dump-sentences.js N` before and after and read every change.
- **Pending**: new exam items, passages, clips, scenes, game sets carry `"pending": true`; Write it situations, listen-more, speak-more and `wrong` files use a `# pending` first line. Check with `SHANLU_PENDING=1`, then **build again without it before committing**. After the review: delete `pending`, rebuild, record audio.
- **Audio**: dispatch `audio.yml` one level at a time and wait (shared `audio/index.json`). Dry run first: `python3 -W ignore tools/make-audio.py --scope all --level N --dry-run`. Never run `build-audio.py` without `audio/` while `audio/r2.json` `only` is false.
- **`.nojekyll`** (empty, top of `main`, since 30 Oct): GitHub Pages serves the files as they are, with no Jekyll build. Since 22 Dec, when GitHub turned off Actions for Alvin's account, it is also what lets the site publish at all (Pages: "your Pages site requires a Jekyll build step" otherwise). Never delete it. Check a publish by the live `sw.js` VERSION, not the Actions tab.
- **CSP** is written by `tools/build-site.js` (edit its `csp` list, never the tag in `index.html`). Browser tests strip it, so they won't catch policy mistakes.
- **Saved data shapes**: Journey only via `jySave()`/`jyRead()` (packed); coins `xp` are lifetime, never spent; reset a grammar lesson's scores only by a new id (see reference); never reorder `content/readings.tsv`; a Journey stop changing kind is written `C(D) | …`; `PREF_MERGE` prefs (sync.js) merge per entry.
- **Word cards feed `data/coverage.js`** (spoken coverage in the Can-do book, 25 Dec): after adding, removing or renaming a card run `python3 tools/build-coverage.py` (needs `npm ci`: SUBTLEX-CH comes from the npm package `hanzi`).
- **Content links**: every grammar example needs a line in `content/example-parts.tsv` that joins back into it (`build-grammar.py` dies otherwise); every Path unit needs a line in `content/finales.tsv`; Path rebuild order is `build-webs.py` then `build-path.py`; adding or splitting topics changes the stop counts in `smoke-test-path.js`/`smoke-test-l5.js`/`smoke-test-l6.js`.
- **Exams**: draw with `pickF`/`pickTFF`, never `shuffle` a bank; keep each part's bank ≥ 2× one sitting.
- **Late data** (`data/path-scenes.js`, `speak-scenes.js`, `exam-art.js`, `journey-media.js`) loads after the first draw: nothing at start-up may depend on them.
- **Markup**: no template tags inside `<select>` (Safari drops them; `test-template.js` catches it); selects use 16px text. Tests find elements by class: grep `tools/smoke-test-*.js` before renaming a class.
- **Phone layout** (Alvin): no page scrolling in Review, dialogues or Play a Part; never shrink text to make room, remove what isn't needed; check at 390×763.
- **AI judgments need evidence**: goals and mission points tick only on a quote the app finds in the learner's own line, never on the model's claim.

## DeepSeek review workflow
For each claim: verify it before applying (level list, pinyin engine, web for place facts), keep the card's headword, and run the level check. Report to Alvin what was applied and what was rejected, with the reason. DeepSeek judges levels by HSK 2.0 even when told otherwise, so its level claims are usually wrong. Log each round in `CONTENT-CHECKS.md` plus a **short new** Project note; don't rewrite the long Project docs.
- **Packs go to DeepSeek by themselves** (22 Dec): pushing a pack to `review/chinese-ai-new-items/` runs the "deepseek review" workflow (`tools/deepseek-review.js`, DeepSeek V4 Pro with thinking, secret DASHSCOPE_API_KEY), which commits the reply as `review/chinese-ai-new-items/replies/<pack>.txt` (`[no deepseek]` in the commit message skips it; by hand: dispatch with `packs`). Pull, then check claim by claim as below. Alvin no longer pastes packs; send him a pack only if the job failed. What DeepSeek doesn't mention counts as approved. Qwen is less accurate; its audits are a first look only. (from chats)
- The Monday "AI reports" workflow also sends its pack (Report a mistake, "I think mine's right") to DeepSeek; reply in `review/ai-reports/replies/`.
- Packs go in `review/chinese-ai-new-items/` (scripts: HANDOFF.md section 8).

## Working with Alvin
- He works on the site through claude.ai chats (Project "Shanlu"), not Claude Code; don't suggest switching. (from chats)
- **Commit and push finished work straight to `main`** without asking, after the smallest check that covers it. End commit messages with the trailers in docs/AGENT-REFERENCE.md "Working cheaply".
- Token-efficient, never at the cost of accuracy. Casual tone, plain English for users, honest uncertainty; check the code before saying something isn't built.
- Visual work: one scoping question first; screenshot only the changed view, sent as a file. Don't start big backlog items unprompted.
- Update HANDOFF.md only when he asks.

## Status on 2026-12-15
- Live: HSK 1–6 (word cards 300 / 197 / 496 / 993 / 1,587 / 1,789), 151 finales, mock exams for every level. HSK 6 (1 Jan 2027): DeepSeek review applied 2 Jan, no recordings yet (the device voice reads it); progress in the Project note `claude/hsk6-progress.md`. Nothing marked pending.
- Newest (2026-12-07 to 12-10): HSK 4–5 free writing marked by DeepSeek, weekly recap, Say the new word, Speak row, second readings, Safari CI. Full list: top of HANDOFF.md.

## Known issues
- Live Worker (checked 27 Dec): the 25 Dec Worker, pasted by Alvin on 26 Dec (`revlog` has `p` and `s`, and exact answers arrive from 26 Dec 10:14 on). `/api/health` `v` may still show f50cf5c after a hand paste.
- DeepSeek Write it audit: all 919 lines done (27 Dec, CONTENT-CHECKS.md). The looser `need` rules have not been tried with the real AI marker; watch the "I think mine's right" reports.
- Journey photos (28 Dec): 1,595 of 2,000 stops have one; the rest show the tile. Every photo was looked at once. Same-name places are the trap (虹桥 was Tokyo's, 金沙滩 Bulgaria's): check the file name AND the picture before adding one.
- One small HSK 3 Play a Part question (`newterm` Q2, 她问的是谁？) has had no DeepSeek review; it is in `2027-01-02-hsk6-also-right.md` (sent 2 Jan).
- Reminders: VAPID keys and cron on the Worker unconfirmed (HANDOFF.md section 3).
- Tests left out of WebKit, each with its reason: `node tools/run-tests.js --list --webkit` (the HSK 1 to 6 passes, fake-microphone tests, pwa, remind, friends, ai-stream, today-plan).
- `smoke-test-weekly-recap.js` fails now and then on the second "Got it" / "Last week" click (seen 1 Jan, also on the code before HSK 6): the Today card with that button is not always there. Not looked into.
- Locally `smoke-test-say-tones.js` fails "pitch curve dashed" (sandbox can't reach the bucket); CI passes it.
- The speaking checks (Say it for real, Take a role, Say the sentence), the sprint and free-writing marking have had little real-phone use; ask Alvin how they feel before building on them.

## Next steps (prioritized)
0. HSK 6: all 46 DeepSeek packs reviewed and applied on 2 Jan; two small packs are left, both with Alvin (`2027-01-02-hsk6-rewordings.md`, and `2027-01-02-hsk6-also-right.md` with the 32 "also right" pairs and `newterm` Q2); then record the audio (dry run: 8,372 files, about 72,000 characters); try the writing marker on the real AI (`tools/grade-check.js` has HSK 6 cases).
1. Ask Alvin whether the 2026-12-10 Worker is pasted and reminders are set up (suggested).
2. Put `newterm` Q2 into the next DeepSeek pack (from HANDOFF.md).
3. Real-iPhone checks of the 12-07 to 12-10 features (HANDOFF.md section 7 plus the new ones) (suggested).
4. Backlog, Alvin picks (HANDOFF.md section 4; H3, H4, H6, C2, B6, E5, C7 there are now built): D5 fading pinyin, D6 FSRS (needs weeks of answer log), P3 word puzzle, P4 friends round 2, N7/N10/N13, B7 split `app.js`.

## Read only when needed
| File | For |
|---|---|
| `docs/AGENT-REFERENCE.md` (61 KB) | Per-feature state, prefs, tests, traps; all commands |
| `HANDOFF.md` (30 KB) | Since 2026-12-07, open items, decisions, coins, phone checks |
| `ADDING-A-LEVEL.md` | How HSK 6 was added (and a next level) |
| `CONTENT-CHECKS.md` (125 KB) | Every content check and review round; grep it |
| `worker/README.md` | Worker setup, secrets, endpoints |
| `docs/FEATURES.md` (40 KB) | Old user-facing feature log |
