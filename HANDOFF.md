# Handoff: 4 Dec 2026

This is for the next agent working on Shanlu (this repo): what the project is, what's built, what's still open, and what Alvin has already decided.

- **Read `CLAUDE.md` first.** It has the file map, commands, content formats and traps.
- **Adding a level (HSK 6 may be next):** follow `ADDING-A-LEVEL.md`.
- The detailed history is in Alvin's claude.ai Project docs (`claude/session-*.md`, `claude/deepseek-review-*.md`, `claude/hsk5-progress.md`). You may not be able to read those; this file has what you need from them.

**Latest commit:** 418b18c on `main` (4 Dec: HSK 5 audio for the new dialogues). CI was green on e53cfd0, the last code commit. **Nothing is pending review and nothing is half-finished.**

---

## 1. The project in short
- **Shanlu (山路, "mountain road")** is a free study site for HSK 1–5 on the HSK 3.0 syllabus (the November 2025 exam word lists). It's a static HTML/JS site that GitHub Pages serves from `main`, so **a push to `main` deploys**. Repo `alvinyu20/hsk-path`, live at https://alvinyu20.github.io/hsk-path/.
- **Who it's for:** Alvin (the owner) and a small group of friends learning Chinese. He wants it to feel like a game you come back to daily, with real learning underneath.
- **How it's built:**
  - No framework. `index.html` is one template with all screens, `runtime.js` diffs it (morphdom), and `app.js` (~7.7k lines) holds the state `S`, the handlers and `renderVals()`.
  - Content is hand-edited in `content/` (Chinese and English only). Python builders in `tools/` turn it into `data/*.js`, adding pinyin, levels and checks.
  - Friends, sync, the AI relay, the shared "Ask" answers and phone reminders run on a Cloudflare Worker (`worker/worker.js`, D1 database). Alvin pastes `worker.js` into the Cloudflare dashboard himself after it changes.
  - Recorded audio (about 22,250 recordings, Qwen voice longanhuan) lives in a **Cloudflare R2 bucket**, not in the repo. `audio/index.json` is the record; `audio.yml` records and uploads new ones.
- **Checking:** there's no teacher. New content goes through review packs that Alvin pastes into DeepSeek or Qwen (often from his phone; send the packs as files); we verify each claim before applying it. CI runs the content checks on every push (all data rebuilt, every sentence checked), the unit and Worker tests, and about 48 browser smoke tests.

## 2. Where things stand
- **Live** on GitHub Pages from `main`. No `pending` content anywhere; every text is recorded.
- **Content:** HSK 1–5 are open and complete against the official lists: every word (300 / 197 / 491 / 990 / 1,579) with three example sentences, every grammar point, all text recorded. HSK 6 hasn't been started.
  - **Path listening dialogues:** 26 / 30 / 34 / 64 / 62 at HSK 1–5 (doubled 3–4 Dec). Speaking scenes (Play a Part): 76. Listening lab clips: 48 / 54 / 60 / 66 / 72.
  - **Path stops:** 120 / 110 / 174 / 304 / 415.
  - **Grammar coverage:** the scenes and dialogues of each level use 100% of that level's grammar points (`python3 tools/report-grammar-coverage.py`). Keep it at 100% when adding or changing them.
- **Sections:**
  - Today (Home): Today's plan and the mountain trail;
  - Learn: the Path (lessons), the Library and Games (Tell them apart, Measure words, Quick-fire numbers, Fast speech);
  - Review: words (plus grammar anchor cards), grammar, the Test (mock exam) and **Mistakes**;
  - Talk: listening lab (tone trainer, Room and voices, **Dialogues**: replay any Path dialogue you've done), speaking scenes (Play a Part) and AI chat;
  - Journey: Explore, Map, Passport, Souvenirs, Postcards, Food.
  - Everywhere: the **Ask** button (AI help about the screen or your last mistake).

### Built 30 Nov – 4 Dec (this round)
- **30 Nov evening:** Write it situations for HSK 4–5 (GR3 done), HSK 5 mock exam reading and writing +89 (C1 done for every level), full answer log to the Worker (B5, needs Alvin's Worker paste), drawing about 5× faster (B3).
- **1 Dec, grammar:**
  - **GR1 grammar anchors in Review:** one sentence per grammar point joins the word Review once its lesson has a score, at most 5 a day. **4 Dec: always "put the tiles in order"**; Alvin had the listen-and-say card (`gsay`) removed because it asked nothing of him. Anchors without tiles are left out.
  - **GR2 grammar in the wild:** a Show grammar switch marks grammar points in dialogues and chats; tap one for its formula and lesson; lessons list where they appear.
  - 24 dialogues and 10 scenes written so every level's practice uses every grammar point; the Path places a dialogue or scene after the last own-level grammar lesson it uses.
- **2–3 Dec, listening and speaking:**
  - **Dialogue question kinds:** a try draws up to 3 detail questions, "what's going on", 2 true / false / not said, who said it, put the events in order, grammar by ear, and "what comes next" (the first listen stops partway). The typed missing word was dropped (Alvin: it didn't train listening). Hand-written kinds live in `content/listen-more/hskN.txt`.
  - **"What comes next" rule (from DeepSeek):** every wrong option must clash with something already heard (a stated fact, a question already answered, or the other speaker's line), never a reply that could also work.
  - **Play a Part:** in speaking scenes you hear Mingming's line before you see it (Got it / Partly / Lost it), answer 2–4 questions at the end (`content/speak-more/hskN.txt`), and get a list of lines to hear again.
  - **Talk > Listening > Dialogues:** replay the Path dialogues you've done, outside the Path.
  - **Settings > Backups and storage > "Start Path listening and speaking over":** clears dialogue and scene results once (coins stay). Alvin wanted to redo HSK 1–2 with the new kinds.
- **3–4 Dec, doubled the Path dialogues:** +108 dialogues (HSK 1 +13, 2 +15, 3 +17, 4 +32, 5 +31), each with 4 detail questions plus T / O / N / I. All reviewed by DeepSeek and recorded. Doubling meant Path dialogues only; scenes and lab clips were not doubled (Alvin's scope).
- **3–4 Dec, phone layout (Alvin: "I don't want to scroll"):**
  - Dialogue card: the back button is in the card's top row; speed, room and noise are drop-downs; Pinyin / English / Grammar are pills beside the question kind; **pinyin is on by default and remembered** (he likes it on); short options go two to a row; once answered, the play and room rows hide and the Next button scrolls into view.
  - Play a Part questions: the scene picture, the good/bad day switch and the section tabs hide once the questions start; short options two to a row.
  - **Safari bug found:** template tags inside a `<select>` are dropped by Safari, so the menus came out empty on his iPhone while Chromium tests passed. `tools/test-template.js` now guards it (see CLAUDE.md).

### Built before 30 Nov (short)
- 29–30 Nov: mock exams for HSK 3–4 (C1), realistic listening (at most 40% easy questions a sitting, C8), Write it without an AI and with situations (GR3), wrong answers show what you put, the Path summit in All levels, unseen review round 3, the QR code (N9), Room and voices and Fast speech (D1), more Tell them apart / measure-word / clip / speaking content (C3, C4), Review fits a phone, the Say it hint, pinyin fixes, 25 Journey dishes moved to Culture.
- 26–29 Nov: the travel moment (walk, train, plane, then the postcard), audio moved to Cloudflare R2, 24 more listening passages at HSK 4–5, Ask about this (AI help), the mistake notebook, tricky words and grammar with marks by hand, phone reminders (needs Alvin's setup in section 3), Your mix-ups plus 14 Tell them apart sets, the content check in CI, a full audio check of every recording.
- 23–26 Nov: friends sync fix, lighter start-up (audio list 152 KB, pictures loaded after the first draw), coloured grammar examples (all 671), smarter wrong answers (look-alikes, families, tones, opposites), mock exam retakes that draw unseen questions first, 10 speaking scenes with choices plus 10 "bad day" versions, tone feedback (Say it), the postcard wall.
- 21–23 Nov: first session = first Path stop (50 coins), the sounds course, the host box, quick sort ("I know a little"), Journey finds with arrival animations, Shanlu Air tiers, secret next region, souvenir sets, packed Journey save.

---

## 3. Alvin's setup to-dos (not code; ask whether he has done them)
1. **Paste the new `worker/worker.js`** into the Cloudflare dashboard. It has the Ask endpoints (shared answers, reports) and phone reminders. Until then the Ask sheet works without the shared cache and reports, and reminders can't be switched on.
2. **Reminders:** make a VAPID key pair (`node tools/make-vapid-keys.js`, or the browser snippet in `worker/README.md`), add `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` as Worker secrets, and add a Cron Trigger `7 * * * *`.
3. **GitHub secret `SHANLU_ADMIN_KEY`** (the Worker's admin key) for the weekly `AI reports` workflow.
4. The Worker paste in item 1 also turns on the **full answer log (B5)**; until then the Friends page says the Worker needs updating.
5. **Tap Settings > Backups and storage > "Start Path listening and speaking over"** once, if he hasn't yet (I can't reach his account from the sandbox).

---

## 4. Open items
Effort: **S** < 1 h, **M** = one session, **L** = several. 🟡 partly done.

Alvin picks what comes next. **Don't start big items unprompted.** Ask which one, and ask one scoping question before visual work.

### Content gaps
| # | Item | Effort |
|---|---|---|
| C2 | **Free writing in the mock exam?** The real HSK 4–5 may have a picture sentence and short essays (handwritten). Check the 2025–26 format first; the AI could grade. | M |
| C5 | **A native speaker spot-check** of a sample per level, if Alvin knows someone. Everything so far is AI-reviewed only. | — |
| C7 | **HSK 6:** see `ADDING-A-LEVEL.md`. | L |
| L1 | **More speaking scenes or lab clips?** The 3–4 Dec doubling covered Path dialogues only. Ask before doing it. | M–L |

Grammar GR1–GR3 are all done (anchors, grammar in the wild, Write it situations). Already built, don't re-propose: the grammar contrast game (it's Tell them apart), Write it, grammar anchors, Show grammar.

### Minigame ideas (brainstormed 27 Nov, none chosen yet)
- **Word chain (接龙):** each word starts with the last character of the one before; against the clock or friends.
- **Sentence snap:** chunks of a real grammar example fall in mixed up; snap them in order (uses the 671 colour cuts).
- **Daily word puzzle:** a Wordle for one HSK word with feedback on initials, finals and tones; the same word for everyone each day.
- **Odd one out**, **Memory pairs**, **Opposites duel** (all from existing data).
- **What time is it?**, **Price check**, **Directions** (generated like Quick-fire numbers).
My top 3 were Word chain, Sentence snap and the daily puzzle. (The brainstorm also listed stroke order and radicals; both are on the never-suggest list in section 6, so leave them out.)

### Small fixes
| # | Item | Effort |
|---|---|---|
| D2+ | **Tone feedback on real voices:** once Alvin has tried Say it on his phone, loosen whichever checks reject tones he says right. Tune with `node tools/eval-pitch.js 600` (needs the recordings: `python3 tools/audiostore.py fetch`) and keep the 96% / 93% figures. | S–M |

### First visit (new friends)
| # | Item | Effort |
|---|---|---|
| N7 | **A planned first week** through Today's plan rows. The sounds row is done; the rest isn't. No new Home sections. | S–M |
| N10 | **"Tomorrow" line and reminder opt-in:** the first session's result says what tomorrow holds, plus "remind me tomorrow?" (F1 is built now, so this is unblocked). | S |
| N11 | **First-week passport page:** 7 day boxes, souvenirs on day 3 and 7. Ask first: it's close to a "daily quest" he rejected for Home. | M |
| N13 | **Onboarding step in friends stats**, to see where friends drop off. | S |

### Journey (a fun side game that brings him back daily; Chinese learning inside it is a low priority)
| # | Item | Effort |
|---|---|---|
| X6 | **Road events:** about 1 stop in 12 brings a small event (tea with a local +60 coins, a street snack, a rainy postcard, a festival). | M |
| X7 | **"While you were studying" unpack:** coins earned since the last visit pour out when the Journey opens. | S–M |
| X8 | **Region ranks** at 25 / 50 / 75 / 100% (游客 / 旅人 / 本地人 / 海南通). | S–M |
| X10 | **Night's rest scene** when no stop is ready, instead of only a grey button. | S |
| X11 | **Friends feed line on Explore:** "Lin just landed in Yunnan". | S |
| X12 | **Shop of looks** (boarding passes, passport covers, frames). Coins are lifetime earnings, so this needs a separate spending record in the balance and in sync. | M–L |
| J4 | **Earn button text:** "50 coins ≈ one Path stop". | S |
| J5 | **Province finale:** a short listening passage set in the region. | M–L |
| J7 | **Dish tags:** flavour and type tags, a "your palate" view, food badges. | S–M |
| J8 | **Choose your road** between two cities sometimes (station signs in Chinese). The province stays random. | M |
| J9 | **Send a postcard** to a friend with a one-line message. Uses the Worker. | M |
| J10 | **Pace line on Explore:** "Hainan stamped around [date] at your pace". | S |
| J13 | **Friend meet-ups** when two friends are in the same region. | M |
| J14 / F6 | **Festival stops and events** tied to real dates (check the 2027 Spring Festival date). | M each |
| F3 | **"Order it" at dishes:** a 30-second mini-dialogue at Feast dishes. | M |
| J2 | **A small Chinese moment per stop.** Low priority. | S–M each |

### Speed and infrastructure
| # | Item | Effort |
|---|---|---|
| B6 | **Run tests in WebKit (Safari)** in CI, plus screenshot comparisons. More urgent now: the 3 Dec drop-down bug only showed in Safari. WebKit could not be downloaded in the sandbox (network blocked); CI may manage it. | M |
| B7 | **Split `app.js`** into ES modules. Low urgency. | L |

### Learning
| # | Item | Effort |
|---|---|---|
| D5 | **Pinyin that fades:** hide pinyin on "what does it mean" after the first meeting, tap to peek. | S |
| D6 | **Review schedule fitted to the person (FSRS).** B5 is built; needs Alvin's Worker paste first so the log fills. | M–L |
| E5 | **Older open items:** separate records for two-reading characters (还 / 行 / 得); same-meaning sweep round 2 (558 groups, ask first); Fill it beyond the classic pairs; spoken re-practice of mistakes; real time-on-task. | mixed |
| Games | **Games follow-ups:** feed game misses into Review / Grammar review (Your mix-ups only replays them inside the game); recorded audio for Tell them apart and measure-word sentences (the browser voice reads them; Fast speech is recorded); time real play on a phone to check coin rates. | S–M |
| D1+ | **Listening ladder, maybe later:** Common Voice clips (real people, CC0, unverified); more Fast speech sets. Tune the noise levels once Alvin has heard them on his phone. | S–M |

### Fun and coming back
| # | Item | Effort |
|---|---|---|
| F2 | **A role-play to finish each Path chapter.** Could reuse the speaking choice lines. | M–L |
| F4 | **Friends:** a weekly group goal, ghost duels, voice cheers. | M |
| F5 🟡 | **1.5× club on the friends board.** The achievements exist; the board comparison doesn't. | S |
| F7 | **Weekly recap card.** | S–M |
| F8 | **Combo meter in Review** (auto-graded cards only; risk: it rewards speed). | S |
| G | **Wild ideas:** a comprehension meter, label your home, the AI chat steering to due words, a subtitle player, mountain seasons, an own domain. | M–L |

### Parked (only if Alvin brings them up)
- Taken off the list by Alvin on 29 Nov: fewer first-visit screens (N3), travel all ready stops at once (J1), graded reading on postcards (D3), listening radio (F9). Don't re-propose.
- The Fill it first-letter hint. Photos for the 387 dishes without one. An og:image share preview. An own domain.

### Done since the 30 Nov handoff
C1 (all levels), GR1, GR2, GR3, B3, B5 (needs the Worker paste), listening question kinds and Play a Part, Dialogues in the listening lab, the one-time listening/speaking start-over, doubled Path dialogues, phone layout of dialogues and Play a Part questions, grammar anchors as order cards only.

---

## 5. Adding a level
`ADDING-A-LEVEL.md` has the full checklist: settle the word list (2025 syllabus band 6, about 1,800 entries, from a full table cross-checked with PyPI `hsk30`, not the dataset alone), exam layout and Path theme with Alvin first; then words, grammar, webs, listening and speaking, exam, games, Path, preview words, the code spots that list the levels, a browser test, the DeepSeek packs; raise `MAX_LEVEL` last; then record the audio. HSK 5 took about a day and a half.

---

## 6. Decisions to respect

**Never suggest:**
- stroke order or handwriting, radicals, Word of the day;
- a redesign of Home's task list (a single next-task hero, lanterns, quests, a road hero);
- map teasers (fog, ghost landmarks, a first-flight quest, zoom to home, postcard teasers, a Ming guide);
- back-paying level coins;
- progress counts on Library tiles.

**Journey rules:**
- Each next province is random and stays a secret until you land.
- The next stop shows only its category, and never hints at a souvenir.
- Price ladder: 0, 50, 100, 200, 300, 400, then 500 per stop.
- Theme: "Illustrated Adventure". Real photos on postcards (a cork-board wall), and the passport book and Food feast room as they are.
- About 2,000 stops. Food matters most to Alvin.

**Coins:**

| What | Pays |
|---|---|
| Path word stop | 10 (the first session: 50) |
| Review card | 2–5 |
| Review > Test | 3–4 |
| Grammar | 10–18 (keep as is) |
| Games | 3–4 a card, +10 for a perfect round |
| Level exam pass | 5,000 once |
| Treasure chest | 50 / 100 / 200 / 500 at 40 / 30 / 20 / 10% |
| Souvenir set | 100 once |

**Home:** keep the HSK level / streak / coins row; Today's plan has 1–4 Path steps; no Home redesign that takes attention from the tasks.

**Content:**
- Word levels come from the site's own lists, never from DeepSeek or HSK 2.0 memory.
- No 儿 forms in the plain style.
- New content waits off the site (`pending`) until its DeepSeek/Qwen review is applied (Alvin's rule: new content is double-checked by DeepSeek). When he pastes a reply, anything DeepSeek did not mention counts as approved.
- Exam pass mark: 80% (Alvin confirmed 29 Nov). Retakes are always allowed; the best result per section counts.
- Journey kinds: a Dish must be something you eat or drink. Move a stop to another kind with `C(D)` so its id stays.
- Month names are written as one word in pinyin (èryuè), site-wide.
- **Listening and Review questions must ask something of him.** Dropped at his request, don't bring back: the typed missing word in dialogues (2 Dec) and the listen-and-say grammar card in Review (4 Dec).
- "What comes next" wrong options must clash with something already heard (see section 2).
- No teacher has read any content.

**Audio:** all recorded in Qwen longanhuan (neutral, textbook style), stored in R2.

**Working with Alvin:**
- Casual tone. Say plainly when you're unsure rather than guessing; check the code before saying something isn't built (twice this round an idea turned out to exist already).
- Work token-efficiently, without cutting corners on accuracy.
- Update the handoff only when he asks.
- For visual work, ask one scoping question first, then screenshot only the changed view.
- Phone layouts: never shrink text to make things fit when there is empty space; remove what is no longer needed instead (his feedback on Review, 30 Nov). On 3 Dec he asked that dialogues and Play a Part need no scrolling on his phone; he likes pinyin on. He sends screenshots from the Home Screen app; test at 390×763.
- **Always commit and push to `main`** (his standing rule): finished, checked work goes straight to `main` without asking. Run the smallest check that covers the change first, because a push deploys.
- He often works from his phone: **send review packs as downloadable files** (he asked for files, not links, 29 Nov); other links he can tap (the audio check page) are fine, file paths are not.

---

## 7. Things to check on the real iPhone
- **Dialogue drop-downs (speed, room, noise):** fixed 3 Dec after they showed empty in Safari; confirm they list their options and that tapping one doesn't zoom the page.
- **Dialogue card and Play a Part questions:** does a question plus its answer and Next fit without scrolling? (Checked at 390×763 in Chromium only.)
- **Say it (tone feedback):** does it accept tones said right, and does the microphone start? Only tested with Chromium's fake microphone and synthetic voices.
- **Reminders** (after the section 3 setup): switching on from the Home Screen app, "Send a test", and the daily one arriving.
- **The travel moment:** the walk, train and plane on a phone, tap-to-turn and hold-to-stamp on the postcard.
- **Ask sheet, Mistakes page, tricky marks and the rule box** on a small screen.
- **The postcard wall**, **speaking scenes** (choices, Good day / Bad day), travel sounds and their volume, shadowing with a real microphone, the quick sort swipe, game coin rates in real play.
- **Room and voices:** do the café, street and metro play under clips on the iPhone (Web Audio needs a tap first), and are Light, Busy and Loud set at sensible levels? Only tested in Chromium; never tuned by ear.
- **Review fit:** answered cards on his phone, including a wrong answer with a long example, Ask the AI showing, and a tricky-word box.
- **The QR code** scanned from another phone, and Write it's Say it microphone.

## 8. Practical notes for a new session
- **Clone:** the mp3s are in R2 now, but old ones are still in git history, so a blobless clone is faster: `git clone --filter=blob:none <repo>`. To get recordings locally (for `eval-pitch.js`): `python3 tools/audiostore.py fetch` (the public address rate-limits big downloads; CI uses the R2 S3 API instead).
- **Before checks and browser tests:**
  - `pip install --break-system-packages pypinyin jieba` (CI pins pypinyin 0.55.0 and jieba 0.42.1);
  - `git clone --depth 1 https://github.com/drkameleon/complete-hsk-vocabulary ../hsk-dataset` for the content checks;
  - `cd worker && npm install` for the friends, Ask and reminder tests;
  - Playwright with Chromium (pre-installed in cloud sessions).
- **After any site change:** `node tools/build-site.js`, then the smallest check (`sh tools/check-quick.sh ui|content|lN`). `ui` can take over 30 minutes. Locally `smoke-test-say-tones.js` fails one check because the sandbox can't reach the bucket; CI passes it. `smoke-test.js` (HSK 1) runs in `full` and in CI, not in `ui`.
- **GitHub API from the sandbox:** use `gh api repos/alvinyu20/hsk-path/...` (REST). `gh workflow run` fails (GraphQL is blocked); dispatch with `gh api -X POST .../actions/workflows/<file>/dispatches -f ref=main -f 'inputs[...]=...'`.
- **Recording audio:** dispatch `audio.yml` one level at a time (`scope=all`, `level=N`) and wait for each run. Dry run first: `python3 -W ignore tools/make-audio.py --scope all --level N --dry-run`. Then `Audio verify` (`inputs[limit]=0`), results in `audio/verify.json`, listen at https://alvinyu20.github.io/hsk-path/review/audio-check.html.
- **Review packs:** `tools/make-review-parts.py` (colour cuts, look-alikes), `tools/make-review-additions.py <git ref> <tag>` (exam items, speaking scenes), `tools/make-review-unseen.py <round>`, `tools/make-review-tellapart.py` (pending game sets), `tools/make-passages-review.py N --pending`, `tools/make-review-gwrite-sit.py`. Clips, Fast speech and measure-word cards had hand-made packs on 30 Nov (see the files in `review/chinese-ai-new-items/` dated 2026-11-30). Packs go in `review/chinese-ai-new-items/`; send them to Alvin as files.
- **Pending flags:** exam items, listening passages, speaking scenarios, listening clips, Tell them apart sets, measure-word cards and Fast speech sets all take `"pending": true` (Write it situations: a `# pending` first line). Check with `SHANLU_PENDING=1`, then **build again without it** before committing.
- **Where the code lives** (app.js unless noted):
  - Ask: `askVals` / `askSend` / `askMistakeCtx`; mistakes: `nbLog` / `nbVals`; tricky: `trickyW` / `trickyG` / `flagSet`, `G_TRICKY_AT`, `LEECH_AT`; rule box: `gChips`;
  - reminders: `remindOn` / `remindRefresh` (app.js), `pushTick` / `pushSend` (worker.js), push handlers in `tools/sw-template.js`;
  - travel moment: `jyTravel`, `jyGoRun` / `jyGoEnd`, `jyPlay`, `jyM1*`; road animation in jyscene.js `roadSvg`;
  - games: `gmStart` / `gamesVals`, `taMixPool` / `taMixOpen`, Fast speech `fsOpen` / `fsCard`;
  - noise and voices: `noise.js`, `noiseTrack` / `noiseSet` / `pickVoiceTag`; exam mix: `pickMix`; Say it hint: `hasRival` / `cueOf`; Write it: `checkWrite` / `writeSelfStart`;
  - first visit: `onbStartPath`, `obGuideShow`; quick sort: `qsOpen` / `qsVals`;
  - Journey finds: `jyFinds` / `jyLand`; status tiers `FF_TIERS`; sets `SV_SETS`; toast holding `msBusy`; packed save `JY.pack` / `JY.unpack` (journey.js), `jyRead` / `jySave`;
  - wrong answers: `confusers(zh)`; exam retakes: `freshOrder` / `pickF` / `pickTFF`; tone feedback: `pitch.js`, `sayStart` / `sayJudge`.
- **New dialogues (doubling, 3 Dec):** write them in `/tmp`-style working files, merge into `content/listening-passages.json` with `"pending": true` and the T / O / N / I blocks into `content/listen-more/hskN.txt`, check each level with `SHANLU_PENDING=1` (dump-sentences + check-content + check-ties + **check-lexicon on the whole level**: its errors don't name the passage, so a filter by passage id hides them, which is how 里边 reached CI). Pack: `python3 tools/make-review-new-passages.py <levels>`. Most HSK 4–5 drafting slips were words above level (报告, 退, 剪, 拔, 保姆, 投诉…): check the lists, not memory. HSK 5 waivers exist for 万 numbers, 年代, 百分之 and 去不了 in `check-waivers.tsv`.
- **Lexicon:** adding a word to `content/lexicon-words.tsv` changes the pinyin engine, so run the full content check (`bash tools/check-all.sh ../hsk-dataset/complete.json --no-browser`) and commit everything it rebuilds (data files and the `review/chinese-ai/` packets), or CI fails on "a fresh build changed committed files".
- **Questions waiting on a Chinese teacher:** is the 不 in A-not-A questions read bú or bu? And the 增 card.
