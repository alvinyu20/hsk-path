# Handoff: 29 Nov 2026

This is for the next agent working on Shanlu (this repo): what the project is, what's built, what's still open, and what Alvin has already decided.

- **Read `CLAUDE.md` first.** It has the file map, commands, content formats and traps.
- **Adding a level (HSK 6 may be next):** follow `ADDING-A-LEVEL.md`.
- The detailed history is in Alvin's claude.ai Project docs (`claude/session-*.md`, `claude/deepseek-review-*.md`, `claude/hsk5-progress.md`). You may not be able to read those; this file has what you need from them.

**Latest commit:** edec317 on `main` (the 14 new Tell them apart sets go live). CI was green on it, including the new content job.

---

## 1. The project in short
- **Shanlu (山路, "mountain road")** is a free study site for HSK 1–5 on the HSK 3.0 syllabus (the November 2025 exam word lists). It's a static HTML/JS site that GitHub Pages serves from `main`, so **a push to `main` deploys**. Repo `alvinyu20/hsk-path`, live at https://alvinyu20.github.io/hsk-path/.
- **Who it's for:** Alvin (the owner) and a small group of friends learning Chinese. He wants it to feel like a game you come back to daily, with real learning underneath.
- **How it's built:**
  - No framework. `index.html` is one template with all screens, `runtime.js` diffs it (morphdom), and `app.js` (~7.7k lines) holds the state `S`, the handlers and `renderVals()`.
  - Content is hand-edited in `content/` (Chinese and English only). Python builders in `tools/` turn it into `data/*.js`, adding pinyin, levels and checks.
  - Friends, sync, the AI relay, the shared "Ask" answers and phone reminders run on a Cloudflare Worker (`worker/worker.js`, D1 database). Alvin pastes `worker.js` into the Cloudflare dashboard himself after it changes.
  - Recorded audio (about 22,250 recordings, Qwen voice longanhuan) lives in a **Cloudflare R2 bucket**, not in the repo. `audio/index.json` is the record; `audio.yml` records and uploads new ones.
- **Checking:** there's no teacher. New content goes through review packs that Alvin pastes into DeepSeek or Qwen (often from his phone, through `review/pack.html`); we verify each claim before applying it. CI runs the content checks on every push (all data rebuilt, every sentence checked), the unit and Worker tests, and about 43 browser smoke tests.

## 2. Where things stand
- **Live** on GitHub Pages from `main`. **Nothing is half-finished.**
- **Content:** HSK 1–5 are open and complete against the official lists: every word (300 / 197 / 491 / 990 / 1,579) with three example sentences, every grammar point on the official list, all text recorded. HSK 6 hasn't been started.
- **Sections:**
  - Today (Home): Today's plan and the mountain trail;
  - Learn: the Path (lessons), the Library and Games (Tell them apart, Measure words, Quick-fire numbers);
  - Review: words, grammar, the Test (mock exam) and **Mistakes**;
  - Talk: listening lab (with the tone trainer), speaking scenes and AI chat;
  - Journey: Explore, Map, Passport, Souvenirs, Postcards, Food.
  - Everywhere: the **Ask** button (AI help about the screen or your last mistake).

### Built 26–29 Nov (this round)
- **Travel moment (X2, X3):** a trip now plays in the world: 我 walks along the Explore road, a train runs to a new city, a plane flies on the country map (phones show the map for a flight). Then the postcard: tap to turn it, hold to stamp it (Enter does both, Escape skips). The step pills and self-lighting button are gone.
- **Food tab (J3):** the empty bottom now shows a line about your table.
- **Audio moved to R2 (B4):** all recordings are in the bucket (public `r2.dev` address); the repo no longer holds the mp3s. The page's Content-Security-Policy includes the bucket (written by `tools/build-site.js`).
- **24 new listening passages at HSK 4 and 5 (E4):** each level went from 12 to 24. Reviewed by DeepSeek and recorded.
- **Ask about this (AI help):** a "Why? Ask the AI" link under wrong answers in Review, quiz screens and Path stops, and an Ask button on every screen. The first question per screen is shared through the Worker so friends get it instantly; "this card is wrong" / "this answer is wrong" reports go to a queue that the weekly `AI reports` workflow turns into a review file.
- **Day-one Home (N5):** "Your memory" stays hidden until there's a word in memory.
- **Mistake notebook (Review > Mistakes):** every wrong answer in Review, tests, grammar practice and Path stops is logged, with the word mixed up. You can ask the AI about it later, save the AI's answer with it, practise those words as a Review session, and put mistakes away with "Got it".
- **Tricky words (D7):** a word forgotten 4 times in Review gets a box on its card after the answer: a second example and the word it gets mixed up with.
- **Tricky grammar and marks by hand:** a grammar point missed 3 times (or marked by hand) is tricky and comes up about twice as often in Grammar review. Words and points can be marked or unmarked by hand. A wrong grammar answer shows the rule box: the point's coloured formula and an example. The Mistakes page lists tricky words and tricky grammar, with Practise buttons.
- **Phone reminders (F1):** Settings > Reminders. One notification a day at the hour you pick, only on days you haven't studied, saying how many words are due. Per device. iPhone needs the Home Screen app. **Not working until Alvin finishes the setup in section 3.**
- **Tell them apart:** a "Your mix-ups" round (the cards you missed in any set) and 14 new sets (会/能, 二/两, 有点儿/一点儿, 怎么/怎么样, 时候/时间, 次/遍, 以后/后来, 终于/最后, 本来/原来, 其实/确实, 从来/一直, 尽量/尽快, 万一/如果, 显得/显然), reviewed by DeepSeek. Now 6 sets per level (9 at HSK 3).
- **Content fixes** from the first full content check in a while: 3 above-level answer options, 11 words with wrongly spaced pinyin, and pinyin around quote marks (`shuō: "Xièxie."`).
- **Checks:** CI now runs the content checks (dataset and libraries pinned) and fails if a fresh build would change committed files. The `Audio verify` workflow checks all recordings with a speech recogniser in 8 parts side by side: 20,312 heard exactly right, 1,660 same sounds, 232 different (nearly all false alarms: single characters, 的/地/得, Journey place names). Alvin listened to the short list: all fine.
- **Phone review:** `review/pack.html?f=<pack>` shows a review pack with a Copy all button.

### Built before 26 Nov (short)
- 23–26 Nov: friends sync fix, lighter start-up (audio list 152 KB, pictures loaded after the first draw), coloured grammar examples (all 671), smarter wrong answers (look-alikes, families, tones, opposites), mock exam retakes that draw unseen questions first, 10 speaking scenes with choices plus 10 "bad day" versions, tone feedback (Say it), the postcard wall.
- 21–23 Nov: first session = first Path stop (50 coins), the sounds course, the host box, quick sort ("I know a little"), Journey finds with arrival animations, Shanlu Air tiers, secret next region, souvenir sets, packed Journey save.

---

## 3. Alvin's setup to-dos (not code; ask whether he has done them)
1. **Paste the new `worker/worker.js`** into the Cloudflare dashboard. It has the Ask endpoints (shared answers, reports) and phone reminders. Until then the Ask sheet works without the shared cache and reports, and reminders can't be switched on.
2. **Reminders:** make a VAPID key pair (`node tools/make-vapid-keys.js`, or the browser snippet in `worker/README.md`), add `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` as Worker secrets, and add a Cron Trigger `7 * * * *`.
3. **GitHub secret `SHANLU_ADMIN_KEY`** (the Worker's admin key) for the weekly `AI reports` workflow.

---

## 4. Open items
Effort: **S** < 1 h, **M** = one session, **L** = several. 🟡 partly done.

Alvin picks what comes next. **Don't start big items unprompted.** Ask which one, and ask one scoping question before visual work.

### Content gaps (from the 28 Nov audit)
| # | Item | Effort |
|---|---|---|
| C1 🟡 | **More mock exams:** HSK 3 (+144) and HSK 4 (+183) are live at 4 sittings per part (DeepSeek-reviewed 29 Nov, audio recorded). **Left: HSK 5** (about 190 items: L1 +40, L2 +50, R1 +4 passages, R2 +20, R3 +40, W1 +20, W2 +4). | M |
| C8 ✅ | **Realistic listening** (Alvin got 100% on his first HSK 2 mock): every sitting now has at most 40% "easy" listening questions (answer said word for word, no wrong option heard). New realistic questions, reviewed by DeepSeek and live: HSK 1 +10, HSK 2 +30, HSK 3 +20, HSK 4 +30, HSK 5 +90 (L1 +40, L2 +50, which also finishes C1's HSK 5 listening). Easy share of each bank is now 12/25, 17/60, 42/100, 53/171 and 30/180. | L |
| C2 | **Free writing in the mock exam?** The real HSK 4–5 may have a picture sentence and short essays (handwritten). Check the 2025–26 format first; the AI could grade. | M |
| C3 🟡 | **More Tell them apart at HSK 4–5** and **more measure-word cards**. Written 30 Nov, pending DeepSeek: 6 sets at HSK 4 and 6 at HSK 5 (`tellapart-new-2026-11-30.md`), 13 measure-word cards (5 at HSK 2, 8 at HSK 5; `measure-words-new-2026-11-30.md`). **Left:** apply the replies, drop `pending`, rebuild games. | M |
| C4 🟡 | **Listening clips and speaking scenes scale with the level.** Written 30 Nov, pending DeepSeek: clips 48 → 54 / 60 / 66 / 72 at HSK 2–5 (`listening-clips-new-2026-11-30.md`), scenes +1 at HSK 3, +2 at HSK 4, +3 at HSK 5 (`speaking-additions-c4.md`). **Left:** apply the replies, drop `pending`, rebuild speech, record audio (`lab`, `extra` and `voices` scopes). | M–L |
| C5 | **A native speaker spot-check** of a sample per level, if Alvin knows someone. Everything so far is AI-reviewed only. | — |
| C6 | **Unseen review round 3:** done 29 Nov (replies for HSK 2, 4, 5 applied; none came back for HSK 1 and 3). | — |
| C7 | **HSK 6:** see `ADDING-A-LEVEL.md`. | L |

### Grammar ideas (discussed 27 Nov; Alvin said grammar is harder for him than vocab)
| # | Item | Effort |
|---|---|---|
| GR1 | **One anchor sentence per grammar point in the daily word Review:** hear it and say it back, or rebuild it from tiles. Vocab sticks for Alvin, so grammar rides along. | M |
| GR2 | **Spot it in the wild:** mark grammar points where they appear in passages, speaking scenes and examples; tap to see it in the lesson's colours; "seen in 6 places" on the lesson. | M |
| GR3 🟡 | **Write it, improved:** check yourself (no AI), Say it and situation prompts are built (29 Nov). The 506 HSK 1–3 situations are reviewed and live. Left: situations for HSK 4–5. | S |

Already built, don't re-propose: the grammar contrast game (it's Tell them apart) and Write it.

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
| N9 ✅ | **QR code** of the personal link in Friends, for moving to a new device. Done 30 Nov: "Show QR code" beside "Copy my link"; the library (`vendor/qrcode-generator.js`, MIT) loads only when asked; tested in `smoke-test-friends.js`. | S–M |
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
| B3 | **Render only the open screen:** every tap rebuilds every screen's values (`renderVals`). | M |
| B5 | **Keep the full review log** in the Worker's D1 (only the newest 800 answers are kept). Unlocks D6. | M |
| B6 | **Run tests in WebKit (Safari)** in CI, plus screenshot comparisons. | M |
| B7 | **Split `app.js`** into ES modules. Low urgency. | L |

### Learning
| # | Item | Effort |
|---|---|---|
| D5 | **Pinyin that fades:** hide pinyin on "what does it mean" after the first meeting, tap to peek. | S |
| D6 | **Review schedule fitted to the person (FSRS).** Needs B5. | M–L |
| D1 🟡 | **Listening ladder, the rest.** Done 30 Nov: Room and voices in the listening lab and passages (café / street / metro noise at three levels, Noisy room achievements; Mix voices plays lab clips in 4 voices once the `voices` audio is recorded). Fast speech (natural reductions) is a new game, 5 sets pending DeepSeek (`fast-speech-2026-11-30.md`). **Left:** apply the Fast speech replies; noise and voices untested on a real iPhone. | M each |
| E5 | **Older open items:** separate records for two-reading characters (还 / 行 / 得); same-meaning sweep round 2 (558 groups, ask first); Fill it beyond the classic pairs; spoken re-practice of mistakes; real time-on-task. | mixed |
| Games | **Games follow-ups:** feed game misses into Review / Grammar review (Your mix-ups only replays them inside the game); recorded audio for game sentences (the browser voice reads them now); time real play on a phone to check coin rates. | S–M |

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

### Done since the 26 Nov handoff
X2, X3, J3, B4, E4 (HSK 4–5 listening doubled), N5, D7, F1, the mistake notebook, Ask about this, tricky grammar and marks, Your mix-ups, 14 Tell them apart sets, the content check in CI, the full audio check.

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
- New content waits off the site (`pending`) until its DeepSeek/Qwen review is applied (Alvin's rule: new content is double-checked by DeepSeek).
- Month names are written as one word in pinyin (èryuè), site-wide.
- No teacher has read any content.

**Audio:** all recorded in Qwen longanhuan (neutral, textbook style), stored in R2.

**Working with Alvin:**
- Casual tone. Say plainly when you're unsure rather than guessing; check the code before saying something isn't built (twice this round an idea turned out to exist already).
- Work token-efficiently, without cutting corners on accuracy.
- Update the handoff only when he asks.
- For visual work, ask one scoping question first, then screenshot only the changed view.
- **Always commit and push to `main`** (his standing rule): finished, checked work goes straight to `main` without asking. Run the smallest check that covers the change first, because a push deploys.
- He often works from his phone: give links he can tap (review packs through `review/pack.html?f=…`, the audio check page), not file paths.

---

## 7. Things to check on the real iPhone
- **Say it (tone feedback):** does it accept tones said right, and does the microphone start? Only tested with Chromium's fake microphone and synthetic voices.
- **Reminders** (after the section 3 setup): switching on from the Home Screen app, "Send a test", and the daily one arriving.
- **The travel moment:** the walk, train and plane on a phone, tap-to-turn and hold-to-stamp on the postcard.
- **Ask sheet, Mistakes page, tricky marks and the rule box** on a small screen.
- **The postcard wall**, **speaking scenes** (choices, Good day / Bad day), travel sounds and their volume, shadowing with a real microphone, the quick sort swipe, game coin rates in real play.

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
- **Review packs:** `tools/make-review-parts.py` (colour cuts, look-alikes), `tools/make-review-additions.py <git ref>` (exam items, speaking scenes), `tools/make-review-unseen.py 3`, `tools/make-review-tellapart.py` (pending game sets), `tools/make-passages-review.py N --pending`. Packs go in `review/chinese-ai-new-items/`; give Alvin `https://alvinyu20.github.io/hsk-path/review/pack.html?f=<file>`.
- **Where the code lives** (app.js unless noted):
  - Ask: `askVals` / `askSend` / `askMistakeCtx`; mistakes: `nbLog` / `nbVals`; tricky: `trickyW` / `trickyG` / `flagSet`, `G_TRICKY_AT`, `LEECH_AT`; rule box: `gChips`;
  - reminders: `remindOn` / `remindRefresh` (app.js), `pushTick` / `pushSend` (worker.js), push handlers in `tools/sw-template.js`;
  - travel moment: `jyTravel`, `jyGoRun` / `jyGoEnd`, `jyPlay`, `jyM1*`; road animation in jyscene.js `roadSvg`;
  - games: `gmStart` / `gamesVals`, `taMixPool` / `taMixOpen`;
  - first visit: `onbStartPath`, `obGuideShow`; quick sort: `qsOpen` / `qsVals`;
  - Journey finds: `jyFinds` / `jyLand`; status tiers `FF_TIERS`; sets `SV_SETS`; toast holding `msBusy`; packed save `JY.pack` / `JY.unpack` (journey.js), `jyRead` / `jySave`;
  - wrong answers: `confusers(zh)`; exam retakes: `freshOrder` / `pickF` / `pickTFF`; tone feedback: `pitch.js`, `sayStart` / `sayJudge`.
- **Questions waiting on a Chinese teacher:** is the 不 in A-not-A questions read bú or bu? And the 增 card.
