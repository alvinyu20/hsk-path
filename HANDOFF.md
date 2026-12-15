# Handoff: 7 Dec 2026

## Since 2026-12-07 (added 2026-12-15)

Commits after this handoff (6322a2f), through 7467344 on 2026-12-10. The rest of this file is unchanged from 2026-12-07 (except the pointer in the first bullet below), so where it disagrees with this list, this list wins. Per-feature notes moved from `CLAUDE.md` to `docs/AGENT-REFERENCE.md` on 2026-12-15; `CLAUDE.md` is now a short entry point.

- **2026-12-07 (later that day):**
  - Games: a missed card nudges its words back into word Review (cb4a0d6); Tell them apart and measure-word sentences recorded (audio scope `games`). New workflow "AI check" (`tools/ai-check.js`, real Qwen) for finales and missions; browser tests now go through `tools/pw.js`.
  - **H3 built:** a Speak row in Today's plan every day (89ca8df); on 2026-12-08 it stopped opening new Path scenes, so speaking can't tick the Path row (81fe6be). Finale judge refuses filler quotes; number goals need a number. Missions use a separate grammar check.
  - Same-meaning sweep round 2 (88 groups) and **E5 second readings** (16 cards, e.g. 还 huán, 行 háng): DeepSeek review applied, 10 of 12 points (11b6d61); second readings live (61b035c).
  - **B6 built:** Safari (WebKit) CI, `safari.yml` (269f44d); today-plan, `smoke-test.js` and `smoke-test-l5.js` left out for now (526c70a).
- **2026-12-08 to 12-09:** grammar by ear planned across each level, every own-level point heard in a dialogue gets a question, accuracy pass (2aae257, 191f557, a1cc8d9); 13 new grammar-coverage dialogues live after DeepSeek review (fb8cbdc); workflow "Grammar audit" (Qwen, report only) and the DeepSeek pack script `tools/make-review-gram.py`; DeepSeek review of all grammar-by-ear questions and the longer "what comes next" wrong lines applied (1ca5152). Passage audio recorded by the Qwen audio workflow.
- **2026-12-10:**
  - **H6 built:** weekly recap card on Today (3bb4777), restyled as the 周报 postcard Alvin picked (2544e1c). **H4 built:** Say the new word on Path word cards.
  - **C2 built:** free writing in the HSK 4–5 mock exams, typed and marked by DeepSeek V4 Pro with thinking via the Worker feature `grade` (922e250); counts toward the pass once an AI is set up. DeepSeek review of the tasks applied, live (a0bc453). New workflows "Model probe" and "Writing marks check" (`tools/grade-check.js`); pack script `tools/make-review-exam-writing.py`.
  - **Worker changed** (922e250, feature `grade`): Alvin needs to paste it; an older Worker falls back to qwen-plus. Unconfirmed whether he has (from chats).
  - Play a Part fits a phone; Review's chip follows new words (7e384ad). Shorter wording around the practice (ed8e180). Path words answered right come back in Review the next day (7467344).
- **Section 4 items now done:** H3, H4, H6/F7, C2, B6, two of the three Games follow-ups (misses into Review, recorded audio; timing real play for coin rates is still open), two of the E5 items (second readings, same-meaning round 2; Fill it beyond the classic pairs and real time-on-task are still open).
- **Still open from this file:** the DeepSeek review of HSK 3 `newterm` Q2 (她问的是谁？; checked 2026-12-15: it is in no pack yet), reminders setup, and the phone checks in section 7, plus the new ones above (weekly recap, Say the new word, free-writing marking, Play a Part on a phone). Nothing in `content/` is marked pending (checked 2026-12-15).

This is for the next agent working on Shanlu (this repo). It covers what the project is, what's built, what's still open, and what Alvin has already decided.

- **Read `CLAUDE.md` first.** It has the file map, commands, content formats and traps. Every feature built since November has a line with its state names, prefs and test in `docs/AGENT-REFERENCE.md` (moved there from `CLAUDE.md` on 2026-12-15).
- **Adding a level (HSK 6 is the next one):** follow `ADDING-A-LEVEL.md` (updated today with the steps the December features added). Section 5 below has the short version.
- The detailed history is in Alvin's claude.ai Project docs (`claude/session-*.md`, `claude/deepseek-review-*.md`, `claude/hsk5-progress.md`, `claude/review-2026-12-04-learning-and-fun.md`). You may not be able to read those; this file has what you need from them.

**State on 7 Dec:** the last commit before this handoff was ff36a28 on `main`, with CI green. **Nothing is pending review, nothing is half-finished, and every text is recorded.** The one exception is the Play a Part question changed today (HSK 3 `newterm` Q2, 她问的是谁？). It is small new Chinese that hasn't been through DeepSeek; it isn't voiced, so there's no audio to make.

---

## 1. The project in short
- **What it is:** Shanlu (山路, "mountain road") is a free study site for HSK 1–5 on the HSK 3.0 syllabus (the November 2025 exam word lists).
  - It's a static HTML/JS site that GitHub Pages serves from `main`, so **a push to `main` deploys**.
  - Repo `alvinyu20/hsk-path`, live at https://alvinyu20.github.io/hsk-path/.
- **Who it's for:** Alvin, the owner, and a small group of friends learning Chinese. He wants it to feel like a game you come back to daily, with real learning underneath. He studies mostly on his iPhone, from the Home Screen app.
- **How it's built:**
  - **No framework.** `index.html` is one template holding every screen. `runtime.js` renders it and diffs the page (morphdom). `app.js` (about 9,300 lines) holds the state `S`, the handlers and `renderVals()`.
  - **Content:** hand-edited in `content/`, in Chinese and English only. Python builders in `tools/` turn it into `data/*.js`, adding pinyin (`tools/pinyin_engine.py`: pypinyin + jieba + the site's own rules), levels and checks.
  - **Cloudflare Worker** (`worker/worker.js`, D1 database): runs friends, sync, the shared AI relay (chat, voice and speech-to-text with Qwen, streamed since 7 Dec), the shared Ask answers, phone reminders and the full answer log. **Alvin pastes `worker.js` into the Cloudflare dashboard himself** after it changes.
  - **Recorded audio:** about 25,650 recordings in the Qwen voice longanhuan, kept in a **Cloudflare R2 bucket**, not in the repo. `audio/index.json` is the record; the `audio.yml` workflow records and uploads new ones.
  - **AI features** (Talk with AI, Ask, Say it checks, finales, sprint notes) use the shared relay by default: qwen-plus, qwen-flash and Qwen ASR/TTS on Alvin's DashScope key, with a daily allowance per person. A person can also use their own Claude or Qwen key.
- **Checking:** there's no teacher.
  - New content goes through review packs that Alvin pastes into DeepSeek or Qwen, often from his phone, so **send the packs as files**. We verify each claim before applying it.
  - CI runs on every push:
    - the content checks: all data rebuilt, every sentence checked, and the build must match what's committed;
    - the unit and Worker tests;
    - about 59 browser smoke tests.

## 2. Where things stand

### Content (HSK 1–5, complete against the official lists)
| | HSK 1 | HSK 2 | HSK 3 | HSK 4 | HSK 5 |
|---|---|---|---|---|---|
| Words (3 examples each) | 300 | 197 | 491 | 990 | 1,579 |
| Grammar lessons / points | 26 / 42 | 24 / 51 | 34 / 75 | 37 / 99 | 36 / 98 |
| Path units / stops | 13 / 120 | 10 / 110 | 17 / 174 | 24 / 304 | 39 / 415 |
| Path dialogues | 26 | 30 | 34 | 64 | 62 |
| Speaking scenes (Play a Part) | 13 | 13 | 15 | 16 | 19 |
| Listening lab clips | 48 | 54 | 60 | 66 | 72 |
- **Chapter finales:** 103, one per Path unit (`content/finales.tsv`).
- **Mock exams:** every level, every part at 4 or more sittings.
- **Grammar coverage:** each level's scenes and dialogues use 100% of its grammar points (`python3 tools/report-grammar-coverage.py`). Keep it at 100%.
- HSK 6 hasn't been started.

### Sections of the site
- **Today (Home):**
  - Today's plan (1–4 Path steps) and the mountain trail;
  - the level / streak / coins row (streak shields show in the streak pill).
- **Learn:**
  - the Path: word stops, grammar lessons, dialogues, scenes, and a **chapter finale** at the end of each unit;
  - the Library;
  - Games: Tell them apart, Measure words, Quick-fire numbers, Fast speech;
  - the **Can do** book of stamps.
- **Review:**
  - words, plus grammar anchor cards (order the tiles) and **Say the sentence** cards for strong words;
  - Grammar review (including Write it);
  - the Test (mock exam);
  - Mistakes.
- **Talk:**
  - Listening lab: tone trainer, Room and voices, shadowing with pitch lines, and **Dialogues**, which has a **Take a role** mode;
  - Speaking: Play a Part, where you **say your own line, checked**;
  - Talk with AI: missions, suggestions only when asked, streamed voice;
  - **Sprint**: fluency rounds of 90, 60 and 45 seconds.
- **Journey:** Explore, Map, Passport, Souvenirs, Postcards, Food. It's a side game paid for with coins.
- **Everywhere:** the **Ask** button (AI help about the screen or your last mistake).

### Built 4–7 Dec (since the last handoff)
- **4 Dec, checked speaking:** this was the gap the 4 Dec site review found.
  - **S1 Say it for real (Play a Part):** your line shows in English only. You say it, and `speakcheck.js` compares what the recogniser heard with the line. Hints give the pinyin, then the line. When the words don't match, the AI gives a second opinion.
  - **S2 Take a role (Talk > Dialogues):** the other speaker's recordings play and you say your lines.
  - **S3 Chat missions:** each AI chat picks 2 grammar points and 4 words. A point ticks only when the AI says it was used **and** the JS pattern finds it in what you said.
  - **S4 Say the sentence (Review):** up to 5 a day for Strong and Mastered words; English shows, and you say the example sentence.
  - Bug fixed: your own chat lines never showed on phones because `.me` was hidden.
- **6 Dec:**
  - **H1 streak shields:** 7 days in a row earns one, up to 2, and missed days use them up. The streak now counts study on any level.
  - **H2 pitch lines in shadowing:** your curve beside the recording's, with no verdict.
  - **P2 Fluency sprint** (Talk > Sprint).
  - **P1 chapter finales:**
    - Each unit ends in an AI role-play with 3 goals, all in English. Mingming's Chinese is live from the AI.
    - All 3 goals stamp a can-do in the **Can do** book (Learn > Can do): 30 coins the first time, 5 after.
    - **Warm up first** runs a 60-second sprint on the finale's topic.
    - **Finale goals are decided by a separate judge** (`finJudge`). It must quote the learner's own words with a line number, and the app checks the quote. The chat model's own "used" list was dropped: first it never ticked goals, then it ticked goals Alvin hadn't said. Mingming is told which goals are left and steers to them.
  - **Grammar by ear:** a hand pass over all 432 questions. A match inside a bigger pattern isn't the answer (太贵了 is 太…了, not "change"), and no two 了 options appear together.
- **7 Dec:**
  - **AI chat speed** (Alvin: "the conversations feel unrealistic in pace"):
    - suggestions are made only on request;
    - "Mic waits" setting: 1.5 s, 3 s (default), or until you tap;
    - recordings are trimmed before they're sent;
    - the reply's voice is made in two parts, then **streamed** through the Worker (Settings > AI: "Start sooner" or "Whole line first").
    - Measured on his phone: words 2.2 → 1.6 s, reply 1.3 → 1.1 s, voice 3.2 → 1.5 s. He's happy with it, and the timing line was removed.
  - **Chat on a phone, decluttered:**
    - one row at the bottom: Speak (wide), Suggest, More; the rest sits under More;
    - a finale is a focus screen (no app bars) whose header is the goals strip with a back button.
  - **Full pass** (Alvin asked for "any bugs and language learning content errors"):
    - eslint, every screen crawled for missing template values, all checks;
    - about 190 pinyin fixes through new rules in the pinyin engine: surnames capitalised (Xiǎo Zhāng), 种 zhòng, 干 gān, 还 huán, 转 zhuàn, 当 dàng, 为止 wéizhǐ and more;
    - 2 content fixes and 1 stale test.
    - Details are in `CONTENT-CHECKS.md` under "Full pass, 7 Dec 2026". **A person still hasn't read every sentence.**

### Built before 4 Dec (short)
- **30 Nov – 4 Dec:**
  - Write it situations (GR3); HSK 5 mock exam reading and writing (C1 done for every level); the full answer log (B5); drawing about 5× faster (B3).
  - Grammar anchors in Review (GR1) and Show grammar in dialogues (GR2).
  - New dialogue question kinds and Play a Part questions; doubled Path dialogues (+108).
  - Phone layout of dialogues, and the Safari `<select>` fix.
- **21–30 Nov:**
  - Travel moment and postcards; audio moved to R2; Ask about this; Mistakes; tricky words; phone reminders; Your mix-ups; mock exams with fresh retakes; realistic listening; Room and voices; Fast speech.
  - First session = first Path stop; quick sort; Journey finds; secret next region; souvenir sets; packed Journey save; tone feedback; colour-cut grammar examples; smarter wrong answers.

---

## 3. Alvin's setup to-dos (not code; ask whether he has done them)
1. **The Worker is pasted (7 Dec).** Streaming voice works on his phone, which needs the 7 Dec Worker, so the earlier code (Ask cache and reports, reminders, answer log) is live too.
2. **Reminders:** unconfirmed whether the VAPID keys and the cron are set.
   - Steps: make a key pair (`node tools/make-vapid-keys.js`, or the browser snippet in `worker/README.md`), add `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` as Worker secrets, and add a Cron Trigger `7 * * * *`.
   - Quick test: Settings > Reminders > switch on. An error about the server's two reminder keys means the keys are missing.
   - He keeps the private key to himself. Never ask him to paste it.
3. **GitHub secret `SHANLU_ADMIN_KEY`:** set (the `AI reports` workflow ran on 1 Dec).
4. **Settings > Backups and storage > "Start Path listening and speaking over":** a one-time tap so the HSK 1–2 dialogues use the new question kinds. Ask if he's done it; the sandbox can't reach his account.

---

## 4. Open items
Effort: **S** = under 1 hour, **M** = one session, **L** = several sessions. 🟡 = partly done.

Alvin picks what comes next. **Don't start big items unprompted.** Ask which one, and ask one scoping question before any visual work.

### Suggested next (from the 4 Dec review; most of it is now built)
Built: S1–S4, H1, H2, P1 (= old F2), P2. What's left:

| # | Item | Effort |
|---|---|---|
| H3 | **A speaking row in Today's plan** on days with no speaking. Needs his OK, because Home is sensitive (section 6). | S |
| H4 | **Say each new word once in Path word stops**, using the S1 checker. | S–M |
| H6 / F7 | **Weekly recap card** with fluency numbers (sprint chars/min, lines said right). | S–M |
| D5 | **Pinyin that fades:** tap to peek on word cards seen 3+ times. | S |
| D6 | **Review schedule fitted to the person (FSRS).** The answer log (B5) is now live; wait a few weeks for it to fill. | M–L |
| P3 | **Daily word puzzle** (a Wordle for one HSK word: initials, finals, tones; the same word for everyone). | M |
| P4 | **Friends round 2:** a weekly group goal, ghost duels on Take a role, the 1.5× club on the board (F4, F5 🟡). | S–M |
| P5 | **Road events and the "while you were studying" unpack** (Journey X6, X7). | M |

**Not yet tried with a real voice:** Say it for real, Take a role, Say the sentence and the sprint. Only the AI chat microphone and streaming have been used on his phone. Ask how the checks feel before building more on the checker.

### Content gaps
| # | Item | Effort |
|---|---|---|
| C7 | **HSK 6**: see section 5 and `ADDING-A-LEVEL.md`. | L |
| C2 | **Free writing in the mock exam?** The real HSK 4–5 may have a picture sentence and short essays. Check the 2025–26 format first; the AI could grade. | M |
| C5 | **A native speaker spot-check** of a sample per level, if Alvin knows someone. Everything is AI-reviewed only. | — |
| L1 | **More speaking scenes or lab clips?** The 3–4 Dec doubling covered Path dialogues only. Ask before doing it. | M–L |
| — | **DeepSeek review of today's one new line** (HSK 3 `newterm` Q2, 她问的是谁？). Bundle it into the next pack. | S |

### Minigame ideas (brainstormed 27 Nov, none chosen)
- My top three: **Word chain** (接龙), **Sentence snap** (uses the colour cuts) and the **daily word puzzle** (P3).
- Also: Odd one out, Memory pairs, Opposites duel, What time is it?, Price check, Directions.
- Stroke order and radicals are on the never-suggest list.

### Small fixes and follow-ups
| # | Item | Effort |
|---|---|---|
| D2+ | **Tone feedback on real voices:** loosen any check that rejects tones he says right. Tune with `node tools/eval-pitch.js 600` and keep the 96% / 93% figures. | S–M |
| Fin | **Finale judge:** confirm on his phone that goals tick when said and not otherwise. It was rebuilt 6 Dec; he hasn't reported back since. | S |
| Mis | **Chat missions:** check whether real Mingming steers to the mission points and fills `"used"`. Untested beyond the fake. | S |
| Games | Feed game misses into Review; recorded audio for Tell them apart and measure-word sentences; time real play to check coin rates. | S–M |
| E5 | Older items: separate records for two-reading characters (还 / 行 / 得); same-meaning sweep round 2 (558 groups, ask first); Fill it beyond the classic pairs; real time-on-task. | mixed |

### First visit (new friends)
- **N7** A planned first week through Today's plan rows. S–M.
- **N10** A "tomorrow" line and a reminder opt-in after the first session. S.
- **N11** A first-week passport page. Ask first: it's close to a "daily quest", which he rejected for Home. M.
- **N13** The onboarding step in friends stats. S.

### Journey (a side game; Chinese learning inside it is low priority)
- **X6** Road events. **X7** The coins unpack. **X8** Region ranks. **X10** A night's rest scene. **X11** A friends feed line. **X12** A shop of looks (needs a spending record, since coins are lifetime earnings).
- **J4** Earn button text. **J5** Province finale. **J7** Dish tags. **J8** Choose your road. **J9** Send a postcard. **J10** A pace line. **J13** Friend meet-ups. **J14 / F6** Festival events (check the 2027 Spring Festival date). **F3** "Order it" at dishes. **J2** A Chinese moment per stop.

### Speed and infrastructure
- **B6 Run tests in WebKit (Safari) in CI.** The 3 Dec `<select>` bug only showed in Safari. WebKit can't be downloaded in the sandbox. M.
- **B7 Split `app.js`** into modules. Low urgency. L.

### Parked (only if Alvin brings them up)
- Taken off the list by him: N3, J1, D3, F9, the typed missing word in dialogues, the listen-and-say grammar card. Don't re-propose them.
- Also parked: the Fill it first-letter hint, photos for the 387 dishes without one, an og:image preview, an own domain, the combo meter (F8).

---

## 5. Adding a level (HSK 6): the short version
The full checklist is `ADDING-A-LEVEL.md`. HSK 5 took about a day and a half; HSK 6 is bigger (about 1,800 entries).

1. **Settle four things with Alvin first:**
   - **The word list:** the 2025 syllabus band 6, entries 3601–5400. Build it from a full table cross-checked with PyPI `hsk30`, not the dataset's `newest-6` tag alone.
   - **The mock exam layout:** the real HSK 6 has long reading and summary writing.
   - **The Path theme:** HSK 5 climbs the 五岳. Offer 2–3 ideas for HSK 6.
   - **The audio budget:** about 6,000+ recordings on his DashScope key.
2. **Words:**
   - Add `content/hsk6-official-*.tsv|txt` and add level 6 to `tools/levelcfg.py`.
   - Write `content/l6/words.tsv` and `examples.tsv` in chunks of about 75 words, each one built and checked.
   - Add character meanings.
3. **Grammar:**
   - Outline, `grammar.json`, `gmore.json`, `gpoints.json`, `gwrite.tsv` and `gwrite-sit.tsv`.
   - A colour cut in `example-parts.tsv` for every example.
   - The patterns in `grammar-spots.tsv` and the anchors in `grammar-anchors.tsv`.
   - Compare with the official list.
4. **Webs and topics; listening and speaking:**
   - Webs and topics.
   - Clips and scenes; dialogues (`pending`) with their `listen-more/hsk6.txt` blocks; `speak-more/hsk6.txt`.
   - Keep the grammar coverage report at 100%.
5. **Mock exam** (every part's bank at least 2× a sitting, ideally 4×) and **games** (Tell them apart, measure words, Fast speech).
6. **Path and theme:** units in `content/path.json`, the theme, the level colour, and **a line in `content/finales.tsv` for every new unit**.
7. **Preview words** for HSK 5's AI chat.
8. **Every spot in the code that lists levels 1–5** (the list is in `ADDING-A-LEVEL.md` step 10), a browser test `smoke-test-l6.js`, and the CI matrix row.
9. **DeepSeek packs** for everything; apply only what checks out.
10. **Last steps:**
    - The full content check across **all** levels (a new headword can change how older sentences are cut and read).
    - Diff the pinyin of the older levels before and after.
    - Raise `MAX_LEVEL`.
    - Push, then record the audio one level at a time and run `Audio verify`.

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
- Theme: "Illustrated Adventure". Real photos on postcards (a cork-board wall); the passport book and Food feast room stay as they are.
- About 2,000 stops. Food matters most to Alvin.

**Coins:**

| What | Pays |
|---|---|
| Path word stop | 10 (the first session: 50) |
| Review card | 2–5 |
| Review > Test | 3–4 |
| Grammar | 10–18 (keep as is) |
| Games | 3–4 a card, +10 for a perfect round |
| Say it for real | 3 right, 2 with a hint, 1 close |
| Chat missions | 5 a grammar point, 2 a word, +10 for all six |
| Sprint | 5 a round, +5 |
| Chapter finale | 30 the first stamp, 5 again |
| Level exam pass | 5,000 once |
| Treasure chest | 50 / 100 / 200 / 500 at 40 / 30 / 20 / 10% |
| Souvenir set | 100 once |

**Home:** keep the HSK level / streak / coins row. Today's plan has 1–4 Path steps. No Home redesign that takes attention from the tasks (H3, the speaking row, needs his OK).

**Content:**
- Word levels come from the site's own lists, never from DeepSeek or HSK 2.0 memory.
- No 儿 forms in the plain style.
- New content waits off the site (`pending`) until its DeepSeek/Qwen review is applied (Alvin's rule). When he pastes a reply, anything DeepSeek didn't mention counts as approved.
- Exam pass mark: 80%. Retakes are always allowed, and the best result per section counts.
- Journey: a Dish must be something you eat or drink. Move a stop to another kind with `C(D)` so its id stays.
- Month names are one word in pinyin (èryuè). Surnames get a capital (Xiǎo Zhāng, Zhāng lǎoshī).
- **Every question must ask something of him.** Dropped at his request, don't bring back: the typed missing word in dialogues and the listen-and-say grammar card.
- "What comes next" wrong options must clash with something already heard, never be a reply that could also work.
- Grammar by ear: a match inside a bigger pattern isn't the answer, and no wrong option may share its key word with the answer.
- **AI judgments need evidence.** Finale goals and mission points tick only on proof the app can check: a quote in the learner's own line, or a pattern match. Never trust the model's own claim.
- No teacher has read any content.

**Audio:** everything is recorded in Qwen longanhuan (neutral, textbook style) and stored in R2. Mix voices for the lab clips are v2 longanlingxin_v3.1 and v3 longanfengyue_v3.1.

**Working with Alvin:**
- Casual tone. Say plainly when you're unsure rather than guessing, and check the code before saying something isn't built.
- Work token-efficiently, without cutting corners on accuracy.
- Update the handoff only when he asks.
- For visual work, ask one scoping question first, then screenshot only the changed view. **Send him the screenshot** as a file.
- **Phone layouts:**
  - Never shrink text to make things fit when there is empty space; remove what's no longer needed instead.
  - No scrolling on dialogues and Play a Part. He likes pinyin on.
  - Test at 390×763 (his Home Screen app).
  - He reported "very crammed" on the finale chat (7 Dec, fixed).
- **Always commit and push to `main`** (his standing rule). Run the smallest check that covers the change first, because a push deploys.
- He often works from his phone: **send review packs as downloadable files**. Links he can tap are fine; file paths are not.
- When the Worker changes, tell him clearly that it needs pasting, and bundle Worker changes when you can. He prefers doing setup "all at once".

---

## 7. Things to check on the real iPhone
- **New this round, ask how they feel:**
  - Say it for real (Play a Part), Take a role, Say the sentence (Review): does the recogniser hear him, and are Right / Close fair?
  - The sprint: do the counts look right with Qwen splitting long recordings?
  - Shadowing pitch lines.
  - Finale goals: do they tick on what he says and only then?
  - The Can do stamps and the "Stamped!" card.
  - Streak shields when he misses a day.
- **AI chat:**
  - the More menu and the one-row dock;
  - Mic waits "until you tap";
  - streamed voice at slower listening speeds (the WSOLA stretch);
  - Speak right after Mingming finishes (the audio session switch back for the microphone).
- **From before:**
  - dialogue drop-downs (they list their options and don't zoom the page on tap);
  - dialogues and Play a Part questions fit without scrolling;
  - Say it tone feedback; reminders once set up; the travel moment;
  - Ask, Mistakes and the rule box; the postcard wall; Room and voices noise levels;
  - Review fit with a long example; the QR code.

## 8. Practical notes for a new session
- **Clone:** the mp3s are in R2, but old ones are still in git history, so use a blobless clone: `git clone --filter=blob:none <repo>`. To get recordings locally (for `eval-pitch.js`): `python3 tools/audiostore.py fetch`.
- **Before checks and browser tests:**
  - `pip install --break-system-packages pypinyin jieba` (CI pins pypinyin 0.55.0 and jieba 0.42.1);
  - `git clone https://github.com/drkameleon/complete-hsk-vocabulary ../hsk-dataset`, then check out the commit CI pins (`HSK_DATASET_REF` in `.github/workflows/ci.yml`, currently 7ac65bf);
  - `cd worker && npm install` for the friends, Ask, reminder and streaming tests;
  - Playwright with Chromium (pre-installed in cloud sessions).
- **Content checks:** `bash tools/check-all.sh ../hsk-dataset/complete.json --no-browser`. **The dataset path comes first**: putting `--no-browser` first makes it fail with "--dataset: expected one argument". It takes about 10 minutes, rebuilds every data file, and you must commit what it rebuilds, or CI fails with "a fresh build changed committed files".
- **After any site change:** run `node tools/build-site.js`, then the smallest check: `sh tools/check-quick.sh ui|content|lN`.
  - `ui` stops at the first failure and can take over 30 minutes.
  - Locally, `smoke-test-say-tones.js` fails one check ("pitch curve dashed"): the sandbox can't reach the bucket, but CI passes it.
  - `smoke-test.js` and `smoke-test-l2..l5.js` run in `full` and in CI, not in `ui`.
- **Pinyin rules:** a reading that depends on the sentence is a rule in `tools/pinyin_engine.py` `sentence()`. `check-content.py` only compares with pypinyin, so it can't see pypinyin's own mistakes.
  - After a rule change, dump the sentences before and after (`node tools/dump-sentences.js N`, using a `git worktree` of HEAD for "before") and read every change.
  - A new alternative reading may need a line in `content/pinyin-reviewed.tsv` (character, numbered reading, reason).
  - The 7 Dec checking scripts (dataset word readings, polyphones by neighbours) aren't in the repo; the method is described in `CONTENT-CHECKS.md`.
- **GitHub API from the sandbox:** use `gh api repos/alvinyu20/hsk-path/...` (REST). `gh workflow run` fails because GraphQL is blocked; dispatch with `gh api -X POST .../actions/workflows/<file>/dispatches -f ref=main -f 'inputs[...]=...'`. `gh run list` works.
- **Recording audio:**
  1. Dry run first: `python3 -W ignore tools/make-audio.py --scope all --level N --dry-run`.
  2. Dispatch `audio.yml` one level at a time (`scope=all`, `level=N`) and wait for each run.
  3. Then run `Audio verify` and listen to the flagged ones at https://alvinyu20.github.io/hsk-path/review/audio-check.html.
- **Review packs:**
  - `tools/make-review-parts.py`;
  - `tools/make-review-additions.py <git ref> <tag>`;
  - `tools/make-review-unseen.py <round>`;
  - `tools/make-review-tellapart.py`;
  - `tools/make-passages-review.py N --pending`;
  - `tools/make-review-new-passages.py <levels>`;
  - `tools/make-review-listen-more.py`;
  - `tools/make-review-gwrite-sit.py`.
  - Packs go in `review/chinese-ai-new-items/`; send them to Alvin as files.
- **Pending flags:** exam items, passages, scenarios, clips, Tell them apart sets, measure-word cards and Fast speech sets take `"pending": true`. Write it situations, listen-more and speak-more files use a `# pending` first line. Check with `SHANLU_PENDING=1`, then **build again without it** before committing.
- **Worker:** edit `worker/worker.js`, run `cd worker && node test.mjs`, and update `worker/README.md`. Then tell Alvin to paste it.
- **Test hooks for AI and the microphone** (no real AI or mic in tests):
  - `SHANLU_AI_FAKE`, `SHANLU_ASK_FAKE`, `SHANLU_SUG_FAKE`, `SHANLU_FIN_JUDGE`, `SHANLU_SAYAI_FAKE`;
  - `SHANLU_SPK_FAKE`, `SHANLU_SPRINT_FAKE`;
  - `SHANLU_TTS_FAKE`, `SHANLU_TTS_STREAM_OFF`, `SHANLU_CHAT_STREAM_OFF`;
  - `SHANLU_PUSH_FAKE`, `SHANLU_SAY_PCM`, `SHANLU_SH_PCM`, `SHANLU_SH_MODEL`.
- **Questions waiting on a Chinese teacher:** is the 不 in A-not-A questions read bú or bu? Also the 增 card, and whether HSK 1 "or" questions should read 还是 as háishi (it's an HSK 2 word, so at HSK 1 it shows as hái shì).
