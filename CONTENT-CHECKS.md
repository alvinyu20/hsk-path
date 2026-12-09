# How content is checked

A study site that teaches wrong Chinese is worse than no site. This file says how every sentence, lesson and gloss is checked, what the checks can and cannot prove, and what a new level has to pass before it goes live.

**The honest limit:** everything here was written by AI and checked by tools and by AI. That catches a lot, but it does not replace a person who reads Chinese. The site says so in its footer and every example has a "Report a mistake" link. The review packet (`review/`) exists to make a human check cheap.

## How content flows

```
content/*.tsv, *.json     what a person edits: Chinese + English only, no pinyin
        |  tools/build-*.py   pinyin, word splitting, quiz answers are generated
        v
data/hsk1-*.js            what the site loads (generated, committed, never edited by hand)
        |  tools/dump-sentences.js   every sentence on every screen, in one list
        v
tools/check-content.py    the checks below
```

Run everything with `sh tools/check-all.sh /path/to/complete.json`. It rebuilds the data, runs the checks and clicks through the site in a browser.

## The checks

| # | Check | Catches | Tool |
|---|---|---|---|
| 1 | **Word list** | A word missing, extra or duplicated against the official 300 | `build-words.py` |
| 2 | **Level** | A word above HSK 1 inside a sentence, an unknown character | `check-content.py` `[level]` |
| 3 | **Pinyin** | A wrong syllable or tone. Pinyin is generated, then compared with a second reading from pypinyin (tone changes of 不 and 一 and neutral tones are allowed) | `[pinyin]` |
| 4 | **Chinese vs English** | The English says something the Chinese does not. Rules: want / would like needs 想 or 要; can / may needs 会, 能 or 可以; negatives; he / she / we; numbers, clock times and dates; today / tomorrow and the other time words; question marks; 吗 next to a question word; the right measure word for the noun; please / thanks / sorry; past tense without 了 | `[meaning]` |
| 5 | **Gloss** | The word a sentence is meant to teach does not show up in its English | `[gloss]` |
| 6 | **Build rules for lessons** | A fill-in blank that is not a whole word, a "spot the mistake" word that is not in the sentence, a multiple-choice answer that is not an option, a word in no topic | `build-grammar.py`, `build-webs.py` |
| 7 | **Self-test** | The rules above stop working. It replays the real mistakes found so far and fails if any is no longer caught | `check-content.py --selftest` |
| 8 | **Browser test** | A broken screen. Reads each quiz question from the running site and answers it, right and wrong | `smoke-test.js` |
| 8b | **App checks** (not about content) | Sync losing or resurrecting progress, a reset not reaching other devices, a friends-server change, a too-loose security policy, a broken offline copy or update, a save that fails silently, a connection test that lies | `test-sync.js`, `test-secrets.js`, `test-friends.js`, `worker/test.mjs`, `smoke-test-friends.js`, `smoke-test-pwa.js` (run on every push by `.github/workflows/ci.yml`) |
| 9 | **Blind back-translation** (by hand, per level) | What a rule cannot see. Translate each Chinese sentence cold, without looking at the English, then compare | see the log |
| 10 | **High-risk word read** (by hand, per level) | List every sentence with 了, 在, 呢, 吧, 会, 能, 可以, 想, 要, 还, 再, 也, 都 and read each one against its English | see the log |
| 6b | **Second right answer in "spot the extra word"** | A question where removing a different word also leaves a correct sentence (他吃得很非常快: either 很 or 非常 can go), which would mark a right answer wrong. Certain cases (the shorter sentence is used as correct elsewhere on the site) and likely ones (both words are degree words, 也/都, 来/去 ...) must be listed as `also` in the item (then both are marked right) or, if the second word does not work, in `content/spot-reviewed.tsv` with a reason | `check-spot-alternatives.py` (check-all step 3f) |
| 11b | **Grammar review vocabulary** | A grammar-review exercise (extra exercises, write prompts) that uses a word above its level or not on the lists | `check-grammar-vocab.py` (run per level in `check-all.sh` and `check-quick.sh`) |
| 11 | **Cross-check of grammar explanations** | An explanation that is wrong. Each point is compared with the official outline's example sentences and the Chinese Grammar Wiki | see the log |
| 12 | **Teacher review** | Everything above. Natural-sounding Chinese, tone of phrases, whether an explanation will mislead | `review/` packet |

Known false alarms go in `content/check-waivers.tsv`, each with a reason. Questions only a native speaker can answer go in `content/ask-a-teacher.tsv`.

## A level goes live only when

1. `sh tools/check-all.sh` ends with "all checks passed" (0 errors; every warning fixed or waived with a reason).
2. Blind back-translation (9) is done for every new sentence, and findings are fixed and logged below.
3. The high-risk word read (10) is done and logged.
4. Every grammar point is matched to the official outline and every explanation was cross-checked (11). Points that could not be cross-checked are listed in the log.
5. The review packet is regenerated and the log says whether a person has reviewed it.
6. Nothing is labelled "teacher-checked" unless a person actually did it.

## Rules learned the hard way

- A plain verb question is not an offer. 你喝茶吗？ asks whether you drink tea. Offers and "what would you like" need 想: 你想喝茶吗？ (reported by the learner, 30 Oct 2026; now rule `[meaning]` and a lesson).
- Never write pinyin by hand. Generate it.
- Keep Chinese and English as separate fields so the checker can compare them.
- A sentence can have correct words and correct grammar and still say the wrong thing. Only comparing the meaning catches that.
- When an explanation says "never" or "always", look for a counter-example. (Example: 不要 is not only a command; it can be a firm "I don't want to", so the lesson teaches 不想 as the safe form.)

- Rewriting words in bulk is dangerous. The "plain" version of the content (no 儿 endings) is made by swapping 7 words, but the notes said things like "这儿 / 这里" and "在哪儿 or 在哪里", which a blind swap turns into "这里 / 这里". So the swap collapses those patterns, one note about 儿 itself is replaced by hand (`content/erhua-overrides.tsv`), the 儿 word of a pair that already has a plain twin is dropped instead of renamed, and every changed line is listed in `review/HSK1-plain-forms.md` to be read. The checks run on the plain version exactly as the learner sees it.
- 汉语 and 中文 are not "spoken" and "written". The characters hint at it (语 speech, 文 writing) but in modern use both mean "Chinese (the language)" and are mostly interchangeable; 中文 is the more everyday word and is also used for speaking, 汉语 sounds a bit more formal. Both words carry a note saying so (reported by the learner, 30 Oct 2026, who guessed the split; the sources checked say it does not hold).
- If an example box can show an extra note, give it its own CSS class. A new `.exbox` class silently restyled the review card.

- A scheduler that never looks at the clock never schedules anything. The first version stored "days since review" as a fixed number, so reviewed words never came due. Each skill now stores the time of its last review and the days are computed from the clock; the browser test sets a word reviewed three days ago and checks it is due.
- Two Chinese AIs (Qwen, DeepSeek) agreed that a bare 前, 后, 下 or 外 after a noun (学校前, 桌子下) is not natural. A lesson I wrote had taught it. Everything now uses 前边, 后边, 下边, 外边. Single-character localizers were a trap created by the HSK 1 word limit: the natural form (前面) needs a character that is not on the list.
- Example sentences multiply the surface for mistakes. All ~800 extras go through the same checker, and the false alarms are either fixed or waived with a reason (check-waivers.tsv); nothing is waived silently.
- Picture questions need an unambiguous answer. Grouped parts (matching five items to six pictures or five answers) use fixed, hand-checked sets rather than random combinations, because a random mix can make two answers fit one blank.
- A review pack for a Chinese AI is generated from what the learner actually sees (plain style): review/chinese-ai/.
- **The pinyin check accepts any reading a dictionary lists for a character.** So 长 (cháng, "long") was shown as zhǎng, 教 (jiāo, "to teach") as jiào, and the particles 得, 地 and 过 as dé, dì and guò, and every check passed (found 31 Oct 2026, while preparing the HSK 2 review packs). Fixes: `content/pinyin-overrides.tsv` (what the site shows); `content/pinyin-reviewed.tsv` (tells the checker that for these characters pypinyin's usual reading is not the taught one, so both readings are accepted); a self-test that fails if the shown readings regress; and a scan that compares every token's reading with the context reading from pypinyin and lists the differences for a human to read (the differences that remain are neutral tones and 一/不 changes, by design). Read the list again for every new level.
- Neutral tones: the site follows the dictionary (爷爷 yéye, 还是 háishi, 回来 huílai); a Chinese AI should say whether a beginner should see them.
- **Whole-sentence pinyin rules are separate from word readings.** Reading each token on its own with pypinyin hid errors that the sentence rules fix (只 zhī/zhǐ, 过 guo/guò, 得 děi/dé/de). The HSK 3 scan found 星期六只开半天 read with zhī (a measure word) and 过得, 过马路, 过生日 read with guo, which also affected the live HSK 2 exam. They are now rules in `tools/pinyin_engine.py`. When you scan for polyphones, scan the finished sentences, not the tokens.
- **A solid word in the lexicon wins over context.** 还给 is entered as huán gěi ("give back"), so 我买了一双新鞋，还给朋友写了一封信 ("... and also wrote a letter to a friend") was shown as huángěi. The sentence was reworded (也给朋友写了…). If a lexicon word can also be two ordinary words in a sentence, do not write the second reading.
- **A random draw can hand out the answer.** The word-order exam question shuffles the words; for a sentence with repeated words the shuffle sometimes came out in the right order (1 failed browser run in about 5). The shuffle now rejects any order that is right or in the list of accepted orders, and the test checks it.
- **A `//` comment at the end of a line of generated JavaScript swallowed the next statement** and the page stopped loading. Comments go on their own line.

## HSK 2 (added 31 Oct 2026)

HSK 2 is a separate level (`content/l2/`, tools run with `LEVEL=2`). The level checker allows words from HSK 1 and HSK 2 only; every check runs in both the 儿 style and the plain style. What is different from HSK 1:
- **Words: 197 of the official 200.** The open dataset tags 197 words as new at level 2; the three others could not be identified. DeepSeek and Qwen were asked and named different words (and Qwen's answer doubted itself), so the list was not changed on their say-so. Glosses, example sentences (three per word) and notes were written by AI.
- **Grammar outline is my own, not the official list** (`content/l2/grammar-outline.txt`, 36 points). It is based on the grammar of the HSK 2 words and the Chinese Grammar Wiki's HSK 2 list (79 points, written for the older test). The official numbered outline for band 2 was not available. `tools/build-grammar.py` fails if any point is not covered by a lesson. DeepSeek and Qwen reviewed the 18 first lessons; what they agreed on was applied, and a lesson on 多 questions, …的时候 and doubled verbs was added.
- **Mock exam layout** follows the HSK 2 sample papers of the 2012 test (listening 10 + 10 + 10 + 5, reading 5 + 5 + 5 + 10, pass mark 120 of 200). I could not find the layout of the 2025 band 2 exam. Pictures are emoji; every picture set was written to have one answer per picture, but emoji can be ambiguous (the exam pack in `review/chinese-ai-hsk2/` asks a Chinese AI to look for that).
- **Waivers.** 130 findings of the meaning checks were waived with a reason each (mostly 了 and 要 in the "about to" and "already" patterns, numbers like 两万 and prices, past-time context words, a few idioms). They are in `content/check-waivers.tsv`.
- **Neutral tones.** Words are shown with the dictionary's neutral tones (爷爷 yéye, 还是 háishi), but the direction compounds (回来, 回去, 上来, 下来, 起来 ...) all show their full tones so there is one rule. 一会儿 is shown with the tone change (yíhuìr), like 一起 yìqǐ at HSK 1.
- **HSK 3 preview words** for the AI conversation at HSK 2 come from the dataset's level-3 words (481 of 487; six whose sense I was unsure of were left out).
- Nothing has been read by a person who reads Chinese. `tools/make-ai-review-pack-l2.py` builds the packs for that (`review/chinese-ai-hsk2/`).

## HSK 3 (added 5 Nov 2026)

HSK 3 is the third level (`content/l3/`, tools run with `LEVEL=3`). The level checker allows words from HSK 1, 2 and 3 only (小明 is the one name allowed; 没 and 杯 come in through `content/allowed-extra.tsv`); every check runs in both the 儿 style and the plain style. What is different from HSK 1 and HSK 2:
- **Words: 491 cards from the 500 band 3 entries.** The list was read from a third-party copy of the syllabus PDF (`content/hsk3-official-500.tsv`) in two independent passes by a summarising fetch tool; both passes agree on all 500 headwords. It was **not compared with the official document**. Nine entries reuse a headword from a lower level with a different sense or reading (得 dé and děi, 地, 过去, 还, 会, 站, 长, 只); they are taught in a grammar lesson on new meanings, not as separate cards. Glosses, parts of speech, notes and three example sentences per word were written by AI.
- **Grammar outline is my own, not the official list** (`content/l3/grammar-outline.txt`, 52 points, 28 lessons, 140 exercises), built from the grammar of the HSK 3 words and the Chinese Grammar Wiki's lists. `tools/build-grammar.py` fails if a point has no lesson. Only four lessons were compared page by page with the Wiki.
- **Mock exam layout** follows the HSK 3 sample papers of the 2012 test (listening 10 + 10 + 10 + 10 = 40 questions, reading 10 + 10 + 10 = 30), because the 2025 layout was not available to me. The bank has 78 listening and 56 reading questions. Each section is scored out of 100; 120 of 200 (60%) is the official-style pass mark and the site's lock asks for 80% in both sections. Pictures are emoji (every set was written to have one answer per picture; emoji can still be ambiguous).
- **Writing practice** (10 questions: put 5 word sets in order, type one missing character in 5 sentences; bank of 32) is offered on its own. It is practice, typed or tapped: it cannot judge handwriting, and it does **not** count towards the seal.
- **Pinyin rules added:** 只 after 星期X is zhǐ; 过 is guò before 得, 马路, 生日, 日子; solid words 长得 (zhǎng de), 从来, 对面, 热水, 车上 (and others) in `content/lexicon-words.tsv`. Re-scanned with a list of 141 distinct polyphone tokens (below).
- **Topics were re-thought, as the process above says.** "Phones and the internet" became "Phones, email and the internet", "Movies, music and TV" became "Movies, music, TV and news", and "Body and health" was split into "Parts of the body" and "Health and illness". Progress is saved by word, so nothing is lost. The word webs have 28 shared-character groups, 29 opposite pairs and 72 topics at HSK 3.
- **Unlocking.** HSK 3 stays behind the lock: it opens when the HSK 2 exam is passed (80% in both sections), and "open lock" in Settings still lets anyone in.
- Nothing has been read by a person who reads Chinese. `tools/make-ai-review-pack-l3.py` builds the packs for that (`review/chinese-ai-hsk3/`); they have not yet been run past DeepSeek or Qwen.

## HSK 4 (added 13 Nov 2026)

HSK 4 is the fourth level (`content/l4/`, tools run with `LEVEL=4`). The level checker allows words from HSK 1 to 4 only (小明 is the one name allowed); every check runs in both the 儿 style and the plain style. What is different from the lower levels:
- **Words: 990 cards from the 1,000 band 4 entries.** The list was read through a summarising page reader (`content/hsk4-official-1000.tsv`) and cross-checked with the open dataset's 2025 band tag; it was **not compared with the official document**. Ten entries reuse a headword from a lower level with a different sense (重 空 生 啊 等 干 两 为 着 种); they are taught in one grammar lesson ("Words you know, with a new meaning") and are not separate cards.
- **Grammar outline is my own, not the official list** (`content/l4/grammar-outline.txt`, 58 points, 27 lessons, 135 exercises), built from the grammar of the HSK 4 words and limited to patterns that use HSK 1 to 4 words. `tools/build-grammar.py` fails if a point has no lesson. Not compared with a second source.
- **Mock exam layout** follows the HSK 4 sample papers of the 2012 test (listening 10 + 15 + 20 = 45 questions: true/false on a passage, a short dialogue, a long dialogue; reading 10 + 10 + 20 = 40: blanks, three pieces to put in order, passages; every multiple-choice question has four options), because the 2025 layout was not available to me. There are no picture questions. The bank has 151 questions. Each section is scored out of 100; the site's lock asks for 80% in both sections. The writing practice (15 questions: 10 put words in order, 5 type one missing character) is practice only and does not count towards the seal.
- **Pinyin readings added** in `content/pinyin-overrides.tsv` / `pinyin-reviewed.tsv`: 量 liáng, 背 bēi, 待 dāi, 血 xiě, 弹 tán, 应 yìng (in 适应, 答应), 只 zhī (after 两), 肚子 dùzi, 大夫 dàifu, 相 xiāng (相同, 互相), 好 hǎo (after a verb), 降 jiàng, and some forty neutral-tone words (部分, 窗户, 麻烦, 客气 ...). 有空 and 没空 are solid words (yǒu kòng, méi kòng). 嗯 is shown as ń; the syllabus prints ǹg or ńg (a question for a native speaker). 说话人为什么 is waived: pypinyin reads 人为 as one word.
- **53 word boundaries were decided** in `content/lexicon-words.tsv` and `content/lexicon-split.tsv` (e.g. 大海, 钱包, 一口气 solid; 身上, 台上 written separately), and 21 segmentation ties were settled (two by a rule: 最好吃 and 一下课).
- **Character meanings.** 290 characters that appear in HSK 4 words and are not words of their own at this level got a short English meaning for the "Built from" chips (`content/char-glosses.tsv`, AI-written, not reviewed).
- **The Learn path** has a solar-term theme: 24 units, one per term (立春 to 大寒), each unit with its usual date and a story line. The names, dates and English meanings of the terms and the story lines were written by me from general knowledge, not checked against a source; the dates can be a day off.
- **Unlocking.** HSK 4 stays behind the lock: it opens when the HSK 3 exam is passed (80% in both sections), and "open lock" in Settings still lets anyone in.
- **Audio.** HSK 4 has no recorded voice files yet (the browser voice is used); `node tools/audio-texts.js` already lists its texts for the audio workflow.
- Nothing has been read by a person who reads Chinese. `tools/make-ai-review-pack-l4.py` builds the packs for that (`review/chinese-ai-hsk4/`); they have not yet been run past DeepSeek or Qwen.

## HSK 5 (added 16 Nov 2026)

HSK 5 is the fifth level (`content/l5/`, tools run with `LEVEL=5`). The level checker allows words and characters from HSK 1 to 5 only. What is different from the lower levels:
- **Words: 1,579 cards for the 1,600 band 5 entries.** 16 entries reuse a headword from a lower level with a different sense or reading (为 倒 别 喂 头 好 当 才 数 本 省 看 背 行 量 面); they are taught in one grammar lesson (`newmean5`, "Words you know, with a new meaning") and are not separate cards. 5 entries are one spelling with two readings (称 处 调 系 批); each is one card that notes both readings.
- **Grammar outline is my own** (`content/l5/grammar-outline.txt`, 78 points, 32 lessons, 160 exercises, 156 extra exercises, 156 write prompts). It is built from the grammar of the HSK 5 words, my own list, and two open grammar sites (mandarintemple.com HSK 5 pages and the Chinese Grammar Wiki). It is limited to patterns that can be written with HSK 1 to 5 words, so some patterns are not taught (see below).
- **Not taught, on purpose.** Patterns whose key word is above HSK 5 (大都 不时 偏偏 无非 以免 与否 呗 则 兼 and similar); patterns already taught at HSK 4 (随着 尽管 即使 要是…否则 差点儿 竟然 不得不); and very abstract points. The pattern 把 + verb + 成 (翻译成, 写成, 切成) cannot be shown because 成 is a level 6 character, so only 当作 / 当成 / 看作 / 变成 / 成为 are taught.
- **Explanations cross-checked against the Chinese Grammar Wiki (16 Nov 2026):** 反而 (second half of the sentence, result opposite to what you expect, no comma after it), 毕竟 (reason or fact that explains), 万一 (unlikely and usually unwelcome), 再也不 / 再也没 (never again; 不 for a decision, 没 for what did not happen), 凭 (on the basis of), 够…的 (also checked on mandarintemple.com; the wording was widened to "surprise, sympathy or complaint"), 简直 / 根本 / 难以 (three web searches). All other grammar explanations rely on my own knowledge and the outline's examples. They were written by me and have not been read by a teacher.
- **Pinyin rules added to the engine:** 了 after a verb + 得 at the end of a clause reads liǎo (吃得了吗); 将 read jiāng in the formal 把 use (`content/pinyin-reviewed.tsv`). Words with a second reading that pypinyin gets wrong went to `content/lexicon-words.tsv` (摔倒 上当 看家 看门 数数 背书 对称 中文系 水面 本月 安全性 重要性 积极性 可能性 之一 上海).
- **Extra exercises are level-checked at every level.** `tools/dump-sentences.js` includes the review-point extras (gmore.json) for HSK 1 to 5. When they were first included, the extras of HSK 2 to 4 had 8 errors and a handful of warnings (for example 常常 in an HSK 2 extra, 早点儿 with a stray 儿, English without the pronoun or number); all were fixed or waived with a reason.
- **Word webs and character meanings.** 105 topics, 40 shared-character groups and 36 opposite pairs (`content/l5/webs.json`, topics in the shared `content/topics.json`); every one of the 1,579 words is in a topic. 272 characters that appear in HSK 5 words and are not words of their own at this level got a short English meaning for the "Built from" chips (`content/char-glosses.tsv`, AI-written, not reviewed).
- **Listening, speaking, exam.** 48 listening clips (24 added on 16 Nov, see the entry below) and 8 practice scripts (`content/l5/listening.json`, `speaking.json`); an ask-a-teacher list; a preview list of HSK 5 words for HSK 4 learners (`content/preview-hsk5.tsv`). **Mock exam: 45 listening (20 short dialogues + 25 longer ones), 45 reading (3 cloze passages with 5 blanks each + 10 matching a text to a sentence + 20 passages), writing practice 15 (10 word-order + 5 type the missing character); bank of 192 questions.** The layout is my own, in the spirit of the 2012 papers; the official 2025 HSK 5 paper is different and its writing part is handwritten, which the site cannot judge.
- **The Learn path** is a pilgrimage up the Five Great Mountains (五岳): 39 units and 331 stops, five mountains (Tai, Hua, Heng in the south, Heng in the north, Song), and the level exam is the summit. The stop names are real places (岱宗坊, 红门宫 ...) written by me from general knowledge, **not checked against a source**.
- **A reward for passing a level.** The first time the HSK 5 exam is passed (80% in listening and in reading, in one sitting or in two) the learner gets 5,000 coins, once per level. The receipt is the person preference `lvlpass.N` (it is synced between devices and a reset of one level does not clear it). Levels passed before the feature existed pay on their next pass. `ShanluLevel.passBonus` holds the rule and `smoke-test-l5.js` tests it.
- **Word boundaries decided for HSK 5** (found by `check-lexicon.py` and `check-ties.py` on the full item set, extras included): 74 words written solid and 10 deliberately split in `content/lexicon-words.tsv` and `content/lexicon-split.tsv`, 15 words that win a cut in `content/segment-prefer.tsv`, 63 cuts approved one by one in `content/segment-reviewed.tsv`. The engine's cut was **wrong** in about 25 sentences until the preferences were added (的话 + 费 for 话费, 从不 + 同, 说明 + 天, 书包 + 含, 地面 + 对, 常见 + 面 ...).
- **Engine fixes found while doing it.** (1) **个人 is a headword from HSK 5 on, so the cutter joined 一个人, 两个人 and 每个人 ("yí gèrén", about 60 sentences).** Now a 个人 after a number, 每 or 几 is cut as 个 + 人 (`yí ge rén`, as at HSK 1 to 4). (2) 美国 (and 日本, 西藏) were cut per character and written in lower case ("měi guó") in HSK 4 and HSK 5; they are now solid words with a capital letter. (3) A lexicon word can now carry a first level (fourth column): 和平 and 天才 join only from HSK 5, because in HSK 3 and 4 they would steal 和平常 and 半天才. **A lexicon word beats an HSK word of the same length** (+500), so 新手 was left out (it would have turned 新手机 and 新手套 into 新手 + 机/套) and the one HSK 5 text that used it was reworded. (4) 没法儿 is in the 儿 table (plain style: 没法).
- **Fixed 17 Nov.** 中国人 is now one word (Zhōngguórén) and 天天 is tiāntiān (`content/lexicon-words.tsv`). The review-point extras are level-checked at every level (see above); the write-your-own model answers were not until 17 Nov (see the 17 Nov evening entry).

## Review log

### 30 Oct 2026, HSK 1 (300 words, 26 grammar lessons)

**Sources used**
- Word list: the 300 words of band 1 in the November 2025 HSK 3.0 exam syllabus, from two community transcriptions that agree (a dataset with 294 and a package with 300; the 6 phrase-like entries 一下, 你好, 哪个, 没事, 这个, 那个 were added). Not checked against the official PDF.
- Grammar outline: 70 points for band 1, from a third-party transcription of the 2025 syllabus (one source says 70 points, another says 66; not resolved). The 2021 standard had 48. Not checked against the official PDF.
- Explanations cross-checked against the Chinese Grammar Wiki (free; its levels follow the older HSK test): 了 (finished action, change of state, "now"), 呢, 吧, 想 and 要, 会 / 能 / 可以, 都, 也, 在 (in progress). All other points rely on the official outline's example sentences and my own knowledge, not a second source.

**Errors found and fixed**
1. 你喝热茶吗？ was translated "Do you want hot tea?" and 你吃东西吗？ "Will you eat anything?" in the café script, and the replies matched. Reported by the learner. Fixed to use 想. Also found by the new rules in a sentence written minutes later (女士，您喝茶吗？).
2. 我的电话在桌子上 sounded unnatural (手机 is the usual word). Fixed earlier.
3. A lesson used 面条 (HSK 2 form) instead of the listed 面条儿.
4. Early translations that were too loose: 认识你，我很高兴 ("I am glad" is literal), 你们家人都很好吧？ (吧 is "right?", not "I hope"), 喂，你好！ had a question mark in English but not in Chinese, 今天下雪了 ("it snowed" vs "it is snowing").
5. English glosses polished after blind translation: 读书 shown as "studying", "over by the school", "wearing new clothes".
6. Pinyin layout bugs found while reading the generated output: 只 (zhī or zhǐ by context), numbers like 二十 split in two, 们 not attached, no capitals for 中国 and 汉语, 谁 as shéi.
7. A claim in my own draft was wrong: 不要 never means "don't want to". The Wiki's own example shows it can. The lesson now teaches 不想 for a plain "I don't want to".

**Passes done**
- Automated rules: 1,901 items, 0 errors, 0 unexplained warnings, 9 waivers (all with reasons in `content/check-waivers.tsv`).
- Blind back-translation: all 300 word sentences and 155 distinct grammar sentences. Result: no mistranslations, 5 English polish items (above).
- High-risk word read: every sentence with 了, 在, 呢, 吧, 会, 能, 可以, 想, 要, 还, 再, 也 or 都 (about 140 listings across six groups, some sentences in two). One change (下雪了).
- Browser test: every screen, all question types (right and wrong answers), saving across reloads, phone width.

**Not done**
- No human has reviewed any of it. The packet is in `review/`.
- The word list and grammar outline were not compared with the official PDFs.
- Character glosses inside the word webs (for example 脑 = brain inside 电脑) and the "what to listen for" notes were written by AI and have no second source.
- The browser's voice is used for all audio. Its Chinese can be wrong or odd, especially in context, and the quality varies by device.
- Questions only a native speaker can settle: `content/ask-a-teacher.tsv`.

### 5 Nov 2026, HSK 3 (491 words, 28 grammar lessons, 24 listening clips, mock exam)

**Sources used**
- Word list: the band 3 entries of the November 2025 syllabus from a third-party copy of the PDF, read twice by a summarising tool (agree on all 500). Not compared with the official document.
- Grammar: my own outline (52 points). Four lessons compared with the Chinese Grammar Wiki; the others rely on my own knowledge.
- Exam layout: the 2012 HSK 3 sample papers.

**Errors found and fixed**
1. 长 was read cháng in 他长得又高又瘦 (the verb 长得 "to look", zhǎng de). Fixed with a solid lexicon entry.
2. 星期六只开半天 showed 只 as zhī. Fixed in the engine (after 星期 and 礼拜 it is zhǐ).
3. 过 was read guo in 过得, 过马路, 过生日. Fixed in the engine; this also corrected the live HSK 2 exam ("guo shēngrì").
4. 还给朋友写了一封信 was read huángěi ("give back"). Reworded with 也. Found by the polyphone scan of the finished sentences.
5. The exam bank, when first checked, contained words above HSK 3, names other than 小明, 儿 endings in the wrong style, English that did not match, and 的哥 (a pypinyin misreading). All reworded.
6. Word-boundary check: 面条, 对面, 热水, 车上 were split into single characters; they are now written 面条儿 in the sources and entered as solid words (with 从来).
7. The word-order exam question could shuffle into the right order. Fixed in the app; the test now checks it.
8. The first HSK 3 plain-style checks were not valid until the 儿 switch covered HSK 3. Fixed, and re-run (0 errors in both styles).
9. About a dozen small corrections found by reading every sentence next to its English (below). Chinese: 这个楼, 这个铅笔 and 这个酒 (measure words that sound off) became 我们楼, 我的铅笔 and 这种酒; 花已经开花了 became 树已经开花了; 什么事发生了 became 发生什么事了; 一块是十毛 became 一块钱是十毛; 我们三年不见了 became 我们好久不见了. English: "There are my clothes in this suitcase", the answer to 是啊 that began "No", "Please switch it off in class" (nothing for "it" to refer to), and the spellings "metro", "lift", "Mum" and curly apostrophes now match the rest of the site.

**Passes done**
- Automated rules (level, pinyin, Chinese against English, gloss, word boundaries, segmentation ties) on 4,199 items (2,234 distinct sentences): 0 errors, 0 unexplained warnings, 4 waivers (each with a reason in `content/check-waivers.tsv`), in both styles.
- A read of **every distinct sentence next to its English** (2,234). This is **not a blind back-translation**: the sentences were written in the same project, so the read is biased towards agreeing with them. It found the small items above and nothing that changes a meaning.
- A read of all 28 grammar explanations and mistake lines for claims that are wrong or too strong. Two lines were reworded: 又 is "not for a plan or a request" (not "not for the future", since 明天又是星期一 is fine) and the 刚 mistake example 我刚吃饭 (incomplete as a sentence) became 我刚到家.
- A polyphone scan of the finished sentences: 141 distinct tokens with more than one possible reading (的, 得, 地, 了, 着, 过, 还, 行, 长, 会, 重, 发, 数, 好, 都, 为, 觉, 假 ...) were read with an example. One real error (还给) and one false alarm (a word note that is shown without pinyin).
- Browser tests (`smoke-test-l3.js`, 80 checks of the exam alone) for every screen, in both styles, with all three levels together, and the level lock.

**Not done**
- No human has reviewed any of it. The packs are in `review/chinese-ai-hsk3/`.
- The word list was not compared with the official document; the grammar outline is not the official one; only four lessons were cross-checked against a second source.
- The separate "high-risk word read" (了, 在, 呢, 吧, 会, 能, 可以, 想, 要, 还, 再, 也, 都) was not done as its own pass; those sentences were covered by the full read above and by the automated meaning rules.
- 园里的花都开了 (the example for the word 园) is a little unusual because 园 is mostly used inside words; the word's note says so. A teacher should say whether to keep it.
- The exam layout is from older papers; exam pictures are emoji; the writing practice cannot judge handwriting.
- The pinyin of the "what to listen for" notes in the listening clips was only checked by script.
- `review/audio-script-hsk2.tsv` has not been regenerated and is out of date.

### 5 Nov 2026, HSK 3 second-opinion round (Qwen and DeepSeek)

**What was done.** The HSK 3 review packs (`review/chinese-ai-hsk3/`) were run past Qwen and DeepSeek, three answers from each. Every finding was checked against the real data before anything was changed. A finding was applied only when it held up (both reviewers agreed, or the sentence was clearly wrong, unnatural or misleading). Reviewers are AI, so each claim was treated as a lead to verify, not as a verdict.

**Applied (about 50 content edits)**
- Rewordings of sentences that were stiff or slightly off in Chinese, and English that did not show the taught word's meaning, in the example files, grammar lessons, speaking lines and word webs. Every rewrite went through the same automated checks again; several were bounced by the checker and redone (a word above HSK 3, 三百米 without "300", 了 without a finished action in the English, "I" without 我).
- Word topics: several words moved to the topic where a learner would look for them; one topic sentence made more natural.
- Word-order exam questions: five items now accept the other correct orders (他一边看电视一边吃饭, 我对中国文化很感兴趣, 如果你不舒服就回家休息吧, 他刚到家就接到了电话, 我没听懂他说的话). The app shows only the tiles for these, so two valid orders must both count.
- **Neutral tones (real, systematic).** Fourteen words showed full tones although the official list and the card's own note say neutral: 爱人, 地方, 行李, 头发, 电子书, 大人, 耳朵, 故事, 凉快, 明白, 清楚, 叔叔, 月亮. Added to `content/pinyin-overrides.tsv`.
- **照片** was shown zhàopiān (pypinyin's spoken form). Now zhàopiàn, as printed in the official list; `content/pinyin-reviewed.tsv` accepts it for 片.
- **Separating apostrophe (found while checking, not by a reviewer).** The engine joined syllables without it, so 十二 showed shíèr, 可爱 kěài, 喜爱 xǐài. It now writes shí'èr, kě'ài, xǐ'ài, xīngqī'èr (`join_syl` in `tools/pinyin_engine.py`). This also changed HSK 1 (十二, 十二月, 星期二); nothing else in HSK 1 or HSK 2 changed (compared file by file).
- After the changes, all 491 card pinyin readings were compared with `content/hsk3-official-500.tsv`: 0 differences (apart from hyphen and apostrophe style).

**Declined, with reasons**
- DeepSeek's "wrong answer key" on the listening question about who drives the other to the station (pack items 13-1 and 13-2): a false alarm. The review pack did not print who says each line (男 / 女), so the reviewer guessed the speakers. In the real file the woman is the second speaker and says 不用，我开车送你, so the key is right. **Fix:** the pack now prints 男： / 女： before each line.
- Qwen's tone claim that 只能 needs a different sandhi note: wrong. A third tone before a second tone is read as a "half third" (low dip), so the note is correct.
- Qwen's remarks on files 10 and 11: unreliable. It answered about grammar chunks and not about the sentences in those files, so those two batches have effectively had one reviewer (DeepSeek) only.
- Style preferences with no error (a sentence that is correct but could be more idiomatic) were left; the cards must stay inside the HSK 1 to 3 vocabulary, which limits rewording.
- Suggestion to explain in the app that HSK 3 has 500 official entries but 491 cards: not done yet (it is in the README and in this file). Optional.

**Not verified**
- Still no teacher or native speaker has read any of it. Two AI reviewers each had gaps, as above.
- The official word list was read from a third-party copy of the PDF and not compared with the document from the exam body.
- The new rewrites were read by me and by the automated rules, not by anyone else.
- The picture questions in the exam still use emoji; replacing them with drawn pictograms is queued.

### 13 Nov 2026, HSK 4 (990 words, 27 grammar lessons, 24 listening clips, mock exam, solar-term path)

**Sources used**
- Word list: the band 4 entries of the November 2025 syllabus (1,000 entries) read through a summarising page reader and cross-checked with the open dataset's 2025 band tag. Not compared with the official document. Twenty of the 990 words could not be confirmed against the dataset (窗 袋子 动车 换乘 聚餐 嗯 入住 扫码 身 使馆 售票员 头痛 网购 味 线上 线下 血 纸巾 转发 自习); they stay in the list and are left out of the HSK 3 preview words.
- Grammar: my own outline (58 points). No second source.
- Exam layout: the 2012 HSK 4 sample papers.

**Passes done**
- Automated rules (level, pinyin, Chinese against English, gloss, word boundaries, segmentation ties) on 6,684 items (5,595 distinct sentences): 0 errors, 0 unexplained warnings, 7 waivers (each with a reason in `content/check-waivers.tsv`), in both styles.
- Everything that decides how the site reads the sentences was settled by hand: 53 word boundaries, 21 segmentation ties, 12 pinyin readings that pypinyin gets wrong, 290 short meanings for characters ("Built from").
- Browser tests (`smoke-test-l4.js`) for every screen, in both styles, with all four levels together, the level lock, the exam and the writing practice; `smoke-test-path.js` opens the HSK 4 path (24 units, 219 stops).
- Two checks that were already out of date before HSK 4 were fixed on the way: the readings self-test still expected 过 to be only "guo" (the word has listed "guo / guò" since 9 Nov), and the checker raised a pinyin alarm on the word form 过 (now waived with a reason).

**Not done**
- No human has reviewed any of it. The packs are in `review/chinese-ai-hsk4/` (24 files; the first five to send are the word list, the grammar lessons, the exam, the character meanings and the solar terms).
- The word list was not compared with the official document; the grammar outline is not the official one.
- No recorded voice files for HSK 4 yet (the browser voice is used); the audio workflow has to be run with the Qwen key.
- The solar-term names, dates, English meanings and story lines are mine and not checked against a source.
- The exam layout is from older papers; there are no picture questions at HSK 4; the writing practice cannot judge handwriting.

### 16 Nov 2026, HSK 5 (1,579 words, 32 grammar lessons, 24 listening clips (48 since the doubling below), mock exam, Five Great Mountains path)

**Sources used**
- Word list: the band 5 entries of the November 2025 syllabus (1,600 entries, 1,579 distinct spellings), from three sources that agree (a full table, the `hsk30` package extracted from the official PDF, and the open dataset's 2025 band tag). Not compared with the official document by a person.
- Grammar: my own outline (78 points) built from the HSK 5 words and two open grammar sites; nine explanations (反而 毕竟 万一 再也不 凭 简直 根本 难以 够…的) were cross-checked against the Chinese Grammar Wiki, the rest rest on my own knowledge.
- Exam layout: my own (see above).

**Passes done**
- Automated rules (level, pinyin, Chinese against English, gloss, word boundaries, segmentation ties) on 14,562 items (5,413 distinct sentences visible to the learner, extras and write prompts included): 0 errors, 0 unexplained warnings, 1 waiver, in both styles. The extras of HSK 2 to 4 were never run through the checker (found on the way, not fixed).
- The official pinyin was compared with what the site shows for every word (`tools/audit-official-pinyin-l5.py`): 43 differences, all fixed except the 10 headwords that HSK 5 reuses from a lower level.
- Everything that decides how the site reads the sentences was settled by hand: 84 word boundaries, 63 segmentation cuts approved and about 25 wrong ones fixed, 272 short meanings for characters, and the pinyin readings and neutral tones found by the official-pinyin audit.
- Browser tests (`smoke-test-l5.js`, 97 checks) in both styles, for every screen, the exam (45 + 45 + writing practice), the level lock, all five levels together and the 5,000-coin reward; `smoke-test-path.js` opens the HSK 5 path.
- Engine bugs found and fixed: 不 before a tone-4 syllable after another character (从不), 着 as zháo (睡不着), 得了 / 不了 as liǎo, 个人 joined in 一个人, 美国 cut per character. HSK 1 to 4 data were rebuilt after each change; the only change was 美国 → Měiguó in four HSK 4 sentences and the 着 fix.

**Not done**
- No human has reviewed any of it. The packs are in `review/chinese-ai-hsk5/` (24 files: three word-list files, grammar, 14 sentence batches, word webs, exam, scripts and clips, character meanings, mountains). Send first: the grammar lessons, the exam, the word list, the character meanings and the mountains.
- The word list was not compared with the official document; the grammar outline is not the official one; the exam is not the official layout.
- No recorded voice files for HSK 5 yet (the browser voice is used); the audio workflow has to be run.
- The Five Great Mountains stop names, the story lines and the English names are mine and not checked against a source.

## Word web topics (content/topics.json)
One shared list of topics for every level, written by hand: each topic has a group, the words (from any level), and a sentence per level. A level shows only its own words in a topic; a topic with fewer than 3 words at a level is hidden unless it is the only home of one of them (tools/topics.py). All Word web topic sentences go through the same sentence checks. `node tools/test-topics.js` checks that every word is in a topic and that known bad groupings do not come back (万 with numbers, dog/cat with animals, 从小 not with weather, left/right not with shops). When adding a word to a topic, ask: would a learner see why these words belong together? A word may sit in more than one topic.

## When a new HSK level is added: revisit the categories
The Word web topics (content/topics.json) and the Grammar categories (content/categories-grammar.json) are meant to be re-thought whenever a level is added, not just extended. Moving words, topics or lessons around is fine if it helps learning. For each new level:
1. Put every new word in at least one topic where a learner would see why the words belong together. Add topics when a group does not fit (do not stretch a topic to fit). Check the new words against the old topics: a new family or animal word belongs with the old family or animal words, not in a topic of its own.
2. Re-read the whole topic list: split a topic that has become too big or mixed (a topic should stay about one idea), merge ones that have become tiny, and rename if the name no longer fits. Add a sentence for the new level to every topic that has new words (it may use earlier words).
3. Put every new grammar lesson in a category (or add one), and check that the lessons inside each category still run from easy to harder and the category blurbs are still true.
4. Run `node tools/test-topics.js` and the content checks for every level, then look at Word webs and Grammar in All levels mode.
5. Tell the learner what moved. Progress is saved by word and lesson id, so moving things between topics or categories does not lose progress (never rename a lesson id or a word).


## Word boundaries in the pinyin (spacing)
The pinyin engine knows the HSK lists plus `content/lexicon-words.tsv`: words written solid that are not on the lists (每天 měitiān, 前边 qiánbian, 外国人 wàiguórén, weekday and month names ...). Without an entry, a natural word outside the lists would be split per character (měi tiān) and learners copy that spacing. `tools/check-lexicon.py` fails when a noun, time, place or localizer word from the big dataset is split in a sentence and is in neither `lexicon-words.tsv` (written solid) nor `lexicon-split.tsv` (reviewed, stays split, with the reason). Verbs and adverbs (在家, 吃饭, 回家 ...) are not checked: whether they are one word is a matter of taste. The same list feeds the pinyin of the AI conversation (`data/lexicon.js`, built by `tools/build-lexicon.py`).
- Decisions that were AI-made and not read by a teacher: the entries in both files; the neutral tone on 前边/后边/下边 (like 外边, 左边, 右边).
- **Measure word 个** is shown with a neutral tone (`yí ge`, `liǎng ge`), as spoken after a number. Some textbooks print `gè`. Deliberate, not an oversight.

### 16 and 17 Nov 2026, more practice items: all five levels (HSK 5, 4, 3, 2, then 1), one level at a time
Why: the same grammar review questions came round too often and the listening clips ran out. For each level the grammar review pool per point and the listening clips are doubled, and the review picker now goes round every exercise of a point once per round (a per-point list `sc` of the exercises shown in the round, next to `sn`, the last few shown) before any comes again. Browser test `smoke-test-grv-variety.js` runs for HSK 1 to 5 (no repeat within the window, every exercise shown, each round of N questions shows each exercise once); it is in `check-all.sh` and CI.
- **HSK 5 grammar review:** +314 extra exercises in `content/l5/gmore.json` (4 per point, 6 for the "words you know" point; mix of choose, fill, build and spot), so each of the 78 points now has 8 to 11 exercises (before: 4 to 7). **Write-your-own prompts:** +157 in `content/l5/gwrite.tsv` (2 per point, 3 for the last), now 4 to 5 per point.
- **HSK 5 listening:** +24 clips (48 in all), each with two "what to listen for" notes (third-tone change, 不 and 一 changes, words with two readings, light syllables).
- **Checks:** every new sentence passed the level check (words and characters up to HSK 5), the meaning check, the pinyin check, the build rules (blank is a whole word that appears once; the extra word appears once; build sentences have 3 to 9 words) and the plain-style (no 儿) run. Two waivers were added: 三万 (the checker cannot match "30,000") and 场 in 一场比赛 (chǎng, third tone; pypinyin gives cháng). The checkers now include the extras at every level; that found 13 sentences in HSK 2 to 4 extras (an HSK 3 word in an HSK 2 sentence, 儿 endings that are not on the erhua list, English without the pronoun, number or "now"), which are fixed.
- **HSK 4:** +247 extra exercises in `content/l4/gmore.json` (4 per point for pools of 3 or 4, 5 or 6 for the larger ones), so every one of the 58 points now has 7 to 12 exercises (before: 3 to 6). +118 write-your-own prompts in `content/l4/gwrite.tsv` (4 per point, 6 for the two points that had three). +24 clips (48 in all) with two notes each; the clips cover 银行 háng, 还 huán, 重新 chóng, 爱好 hào, 长 cháng and zhǎng, 觉得 jué, 一个 yí ge and the third-tone changes. All level, meaning and pinyin checks pass. New reviewed word boundaries: 好事 (written solid, HSK 5 batch), 要点 (stays split: 您要点什么 is 要 + 点). The checker cannot tell erhua 儿 from a following syllable that starts with e (我有点儿饿了 fails), so that sentence was reworded.
- **HSK 3:** +219 extra exercises in `content/l3/gmore.json` (4 per point, 5 for the two larger ones), so every one of the 52 points now has 8 to 10 exercises (before: 4 to 5). +104 write-your-own prompts in `content/l3/gwrite.tsv` (2 per point, so 4 each in all). +24 clips (48 in all) with two notes each; the clips cover 银行 háng, 还 huán, 长 zhǎng, 得 děi, 还是 hái, 自行车 xíng, light second syllables (东西, 清楚, 有意思), 不 and 一 changes (不难, 不贵, 一般, 一起, 一直, 一遍, 一家) and third-tone changes (比我, 雨伞, 很有). All level, meaning and pinyin checks pass; no new word-boundary approvals were needed. Words that sit one level up and were reworded away: 重, 黑.
- **HSK 2:** +160 extra exercises in `content/l2/gmore.json` (4 per point, 5 for the eight points that had five), so every one of the 38 points now has 8 to 10 exercises (before: 4 to 5). +76 write-your-own prompts in `content/l2/gwrite.tsv` (2 per point, so 4 each in all). +24 clips (48 in all) with two notes each; the clips cover 两 liǎng, 还是 hái, 觉得 jué, 不 and 一 changes (一个 yí ge, 一本 yì běn, 一杯 yì bēi), third-tone changes (比我, 手表, 几点, 给你, 很晚) and light syllables (便宜, 弟弟, 眼睛, 在做饭). All level, meaning and pinyin checks pass. Words that sit one level up and were reworded away: 北京, 羊肉, 西瓜, 红, 周末, 报纸. The 三万 waiver now points at `lesson:mw:extra13` (the extras were renumbered when the new ones were added).
- **HSK 1:** +181 extra exercises in `content/gmore.json` (4 per point, 5 or 6 for the points that had five or six), so every one of the 42 points now has 8 to 12 exercises (before: 4 to 6). +85 write-your-own prompts in `content/gwrite.tsv` (2 per point, 3 for the question-words point, so 4 to 6 each in all). +24 clips (48 in all) with two notes each, using only HSK 1 words; they cover third-tone changes (你喜欢, 我想, 很好, 请你, 几点), 不 and 一 changes (不在 bú zài, 一杯 yì bēi), light syllables (妈妈, 哥哥, 朋友, 衣服, 们, 呢) and 儿 (这儿, 哪儿). All level, meaning and pinyin checks pass. HSK 1 words only: 高, 进来, 等 and 今天 without "today" in the English were reworded away.
- **Known and not changed:** 不 in a potential complement is written with the tone change (听不清楚 tīng bù qīngchu, 拿不动 ná bú dòng), as in the rest of the site; some dictionaries write it light (bu). Ask a teacher.
- **For the AI check:** `python3 tools/make-review-delta.py 5 e9176e1a` writes `review/chinese-ai-new-items/HSK5-new-review-items-1-of-4.md` to `-4-of-4.md` (only the new items, about 39 KB each, instructions on top). Not yet run past DeepSeek or Qwen; no human has reviewed the new items.
- **For the AI check, HSK 4:** `python3 tools/make-review-delta.py 4 ab1f56f4` writes `review/chinese-ai-new-items/HSK4-new-review-items-1-of-3.md` to `-3-of-3.md`. Not yet run past DeepSeek or Qwen. DeepSeek reviewed it on 16 Nov: eight spot items whose "extra" word can read as acceptable (即使因为, 尽管因为, 比如是, 赶紧快, 老是一直, 仍然还 ...) became order items, 有的人是喜欢 became a clearly wrong 了, and five write prompts were reworded (同时, 开着门, 不太清楚, 水平, 睡了整个下午). Its 还给 spelling claim is rejected as for HSK 3.
- **For the AI check, HSK 3:** `python3 tools/make-review-delta.py 3 7aa5c3f7` writes `review/chinese-ai-new-items/HSK3-new-review-items-1-of-N.md` onward. Not yet run past DeepSeek or Qwen. DeepSeek reviewed it on 16 Nov: seven spot items whose "extra" word can be read as acceptable (如果因为, 再然后, 不很, 好像是, 大概可能, 几乎差不多, 得要) became order items or got a clearly wrong inserted word; the write prompt 这本书很容易看 became 看懂. 雨伞 is now a solid word (`content/lexicon-words.tsv`, yǔsǎn) and the 看看 clip note says kànkan. Not changed: 还给 stays solid (huángěi is 还 huán + 给 gěi, written together like 还书 huánshū).
- **For the AI check, HSK 2:** `python3 tools/make-review-delta.py 2 57040784` writes `review/chinese-ai-new-items/HSK2-new-review-items-1-of-N.md` onward. DeepSeek reviewed it on 16 Nov: four spot items had two removable words (now order items) and two notes were wrong (已经 works with negatives, 太 is not "maybe"), so they were rewritten; one write prompt's English was loosened ("go right", not "turn right"). Its claims that 女孩儿, 一会儿 and 门口 are beyond HSK 2 were wrong: all three are in `content/hsk2-official-197.txt`. Its point that a doubled verb has a light second syllable was right, so `tools/pinyin_engine.py` now writes xiǎngxiang, zǒuzou, wènwen, kànkan (verbs in `REDUP_VERBS`; 天天 and 常常 keep full tones) at every level. Not yet run past Qwen. One more HSK 2 spot (虽然 + 因为, which DeepSeek listed in its HSK 4 reply) became an order item.
- **For the AI check, HSK 1:** `python3 tools/make-review-delta.py 1 6aae35df` writes `review/chinese-ai-new-items/HSK1-new-review-items-1-of-N.md` onward. DeepSeek reviewed it on 16 Nov: 10 spot/choose items were redesigned (a 是 before an adjective can be read as emphatic, and one spot sentence had a misplaced word, not an extra one). Its ~19 "above HSK 1" claims were all wrong: every word is in `content/hsk1-official-300.txt` (the 300-word band 1 list), so give reviewers that list, not the old 150-word one. Open for a teacher: DeepSeek wants 不 written light ("bu") inside A-not-A (你去不去); the site writes the tone-changed form ("bú") everywhere, in old and new items alike (57 places across levels), and sources disagree, so it was left as is. Not yet run past Qwen.

### 16 Nov 2026 (evening), DeepSeek review of the HSK 5 word list, grammar explanations, word webs and sentences

Alvin ran the HSK 5 pack (`review/chinese-ai-hsk5/`) past DeepSeek in parts: word list (3 files), grammar and webs, sentences 05 to 10. He reached his usage limit after sentence file 10, so sentence files 11 to 18, the exam and the scripts are still to do. Each claim was checked before anything changed.
- **Applied:** 91 example sentences reworded (each keeps the headword; 28 got a new English line), 23 word-list glosses and notes (加工 gloss, 简直 / 建筑 / 开通 / 克服 / 恋爱 / 路人 / 名片 examples, 结 now says jiē for bearing fruit, 连忙 / 奇迹 / 全体 / 软件 / 酸甜苦辣 / 特殊 / 提升 / 体力 / 调整 / 退还 / 保安 / 被子 / 长久 / 大爷), grammar lessons 4 (以便我们联系你), 11 (令人 + adjective: 人 means people in general) and 28 (the word order sentence now says the verb comes last), 11 word-web character meanings (业, 应用, 运用, 宠物, 体验, 体会, 果然, 情景, 装修, 度) and 47 words moved to a better topic in `content/topics.json` (个人, 私人, 家务, 天空, 邮局 ...). New words 好奇心 (lexicon) and 不断 (segment-prefer) were added.
- **Replacements are level-checked:** DeepSeek's own fixes often used words above HSK 5 (花瓶, 旋律, 充沛, 柔和, 进展, 同龄, 消耗); those were swapped for in-level words.
- **Rejected, with the reason:** every "too easy for HSK 5" claim (the site follows the official HSK 3.0 band 5 list, which includes 白, 黑, 被子, 老板, 政府 ...); 口袋 kǒudai, 队伍 duìwu and 大爷 dàye (they match `content/hsk5-official-1600.tsv`); extra parts of speech (the site shows one label, like the official list); 较 as a preposition (it is one); sentences where the "fix" would drop the headword (必, 便, 伙, 或是, 届, 近代, 久远, 似的, 特征, 访问, 更换 ...) or the original is fine Chinese (安下心来, 天空很红, 第五节车厢, 称赞他学得很认真, 快一点起床 ...); 公司逐步扩大了 (扩大 can be intransitive); the pairs 乐观/悲观 and 前进/后退 (悲观 and 后退 are not in the HSK 5 list); the item "这个城市有三十多个省份" (not in the site; the real sentence already says 中国).
- **Not done (a design decision for Alvin):** splitting the big word-web topics (Money and shopping, Directions and positions, How things are done ...) into new ones, and the missing-grammar-points list (it is a list of common teaching points, not of the official HSK 3.0 outline).

### Tools for adding practice items (17 Nov 2026)
The scripts used to double the practice items now live in `tools/` instead of a scratch folder:
- `python3 tools/view-grammar-points.py LEVEL FROM TO` shows every grammar point with all of its existing exercises, extras and write prompts, so new ones do not repeat them.
- `python3 tools/add-practice-items.py LEVEL batch.txt ... [--check]` checks and adds review extras (mc, cloze, order, spot with an optional `also`), write prompts and listening clips from batch files (format in the script's header). Then rebuild (`build-grammar.py`, `build-speech.py`, `build-site.js`), run check-all, and make the AI-check file with `make-review-delta.py`.

### 17 Nov 2026, listening passages (HSK 1 and 2) and "Hear the sentence"
- **Listening passages** (`content/listening-passages.json`, built by `tools/build-passages.py` into `data/passages.js`): 12 HSK 1 and 12 HSK 2 short dialogues (女 and 男 voices), each with 3 (HSK 1) or 4 (HSK 2) questions in Chinese, four options each, and the line that holds the answer. They are Path stops of kind `l`: `tools/build-path.py` puts each one right after the stop that teaches the last of its own-level words, so a passage only comes once all its words have been met (some were simplified so they spread over the units instead of all landing in the last ones). Every line and question goes through `check-content.py` (level, pinyin, Chinese vs English) via `dump-sentences.js`; options get the level and pinyin checks. Five false alarms waived (是……的 questions, 喝了睡不着, 就到了, 老师说 + report); one segmentation tie approved (早上 去).
- Coins: 10 a right answer and 10 more when all are right, the first time; 2 a right answer after that. The result is a person pref `psg.<id>` (best, times), so it follows the person to every device.
- Audio: the lines are in the recorded-audio list (`tools/audio-texts.js`, group `passages`, part of the `core` scope), man's voice for 男; until the recordings exist the browser or Qwen voice reads them.
- For the AI check: `python3 tools/make-passages-review.py 1 2` writes `review/chinese-ai-new-items/listening-passages-HSK1-2.md` (one message). Not yet run past DeepSeek or Qwen.
- Browser test: `tools/smoke-test-passages.js` (placement, no text before the questions, right and wrong answers, transcript, coins, the repeat rate, the saved result), in check-all and CI.
- **Hear the sentence** (Review): a word whose hearing is stable for 3 days or more gets, about half the time, a recorded example sentence instead of the word alone; you pick what the whole sentence means. Only sentences with a recording are used (HSK 1 to 4 now; HSK 5 examples are not recorded yet). Test: `tools/smoke-test-hear-sentence.js`.

### 17 Nov 2026, listening passages for HSK 3, 4 and 5 (live since 17 Nov, after the DeepSeek review below)
- 12 passages per level added to `content/listening-passages.json`: HSK 3 dialogues with 4 questions, HSK 4 dialogues with 4 questions, HSK 5 dialogues, announcements and a radio talk with 5 questions (one asks for a small sum: an internship year plus two years of work). All lines, questions and options pass `check-content.py` in both styles; 16 false alarms waived with reasons (V不了 = cannot, 要看 = depends, 要 + price, 零下 = minus, 别……了, (是)……的 and so on); 4 nouns joined in `content/lexicon-words.tsv` (羊肉, 行李箱, 小路, 上次); 7 word cuts approved (早上 去, 推迟 到, 多少 年, 飞机 票, 马上 去).
- Placement: some lines were simplified (但是 for 可是/不过, 如果 for 要是, no 按照/肯定/好像) so the passages spread over the Path instead of all landing in the last units: HSK 3 units 5 to 16, HSK 4 units 8 to 20, HSK 5 units 8 to 37.
- Kept on a branch on purpose: Alvin wants the DeepSeek check first, because a changed line means a new recording. No audio made yet. Review files: `review/chinese-ai-new-items/listening-passages-HSK3.md`, `-HSK4.md`, `-HSK5.md` (one message each).
- To put them live after the review: apply the fixes, merge the branch into main, run check-all, then start the audio workflow with scope `passages` (it only records lines that have no recording yet).

### 17 Nov 2026 (afternoon), DeepSeek review of the listening passages (HSK 1 to 5) and HSK 5 sentence files 11 to 16

Each claim was checked before anything changed; replacements were level-checked (DeepSeek's own fixes often used words above the level).
- **Passages, applied:** 你的家人; 一条鱼; 还在下雨; purpose clause first (为了提高我的汉语水平，我打算…); 银行就在路边，旁边有一个超市; p2-gift 太长 became 太大 so that 小一点儿 follows (短 is HSK 3); p4-online 网购 became 在网上买; p4-flight's impossible option 晚上三点 became 下午四点; p5-accident 暂停驾照 became 一段时间不能开车 (暂扣 and 吊销 are above HSK 5); p5-login 发一个号码 became 发一条短信，里面有几个数字 (验证 is HSK 6). A question's `line` may now be a list when the answer needs two lines (p1-fruit Q1, p1-weather Q2, p4-forest Q2); the answer box shows and plays both.
- **Passages, rejected:** 明天下雨 (natural as it is), 多大年纪 (年纪 is HSK 5), 零下三度 (度 is HSK 5; 摄氏度 is on the HSK 4 list).
- **Pinyin engine:** 过 at the start of a clause is the verb guò (过了红绿灯, 过海关, 过安检, 过了桥, 过几天, 过了很多年 were read as the particle guo); 调 right before 小/大/高/低/好 is tiáo (to adjust; the HSK 5 card is diào), with waivers because pypinyin says diào (clip 29 was wrong before).
- **HSK 5 sentences 11 to 16, applied (104):** each keeps its headword; about half use DeepSeek's wording, the rest are my own rewrite where its fix dropped the headword or used a word above HSK 5 (进度, 金额, 恐惧, 均衡, 场面, 清晰, 提拔, 节奏 are HSK 6 or 7). Examples: 地球上，海比陆地大 (the old text read as 上海), 据说他是…, 他的手机没有接收到短信, 纪念 now about a teacher who died, 伙 sentences fit its gang feel (那伙人在车站骗钱) or a casual 我们这伙人, 中期 no longer in 中期考试 (also fixed in its card note), 增了一倍. Four word-web gap sentences too (媒体, 主持, 制造, 便利).
- **HSK 5 sentences, rejected (about 50):** fixes that drop the headword where the original is fine Chinese (广大, 规模, 简单化, 缓慢, 或是, 及, 集中, 建立学校, 接收学生, 久远, 具有, 扩大操场, 良好, 领, 名牌, 平衡, 普及, 其, 如此, 如同, 善良, 爱摄影的人, 省会, 胜了对手, 使得, 随手放在了, 一所医院 (所 is the measure for hospitals), 同, 维持关系, 是伟大的, 需, 迎客人, 语音, 众多, 阻止这件事发生, 遵守时间, 赠我的, 赠送客人), 升到三年级, 不去的理由, 跳得高 and 小小的失误 (style only), and 增了三公斤 (left for the teacher question already open on 增).
- Still to review by DeepSeek: HSK 5 sentence files 17 and 18, the exam, scripts and clips, character meanings, the Five Mountains path.

### 17 Nov 2026 (evening): write prompts checked, pinyin audit for HSK 2 to 4, spacing, smaller topics

- **Write-your-own model answers are now checked** (`tools/dump-sentences.js` adds them as `write:<point>:<n>`, every level). The first run found 13 errors and 32 warnings across HSK 1 to 5: words above the level (今晚 at HSK 3: 今 is not on the lists; 有空 at HSK 3: 空 is HSK 4; 年纪 at HSK 4; 谢 alone at HSK 5) and English that did not match (a missing negative, "can" with no 能, a missing pronoun, tense). All fixed or waived with a reason. 一起床 is now cut 一 + 起床 (`segment-prefer.tsv`).
- **Pinyin audit against the official lists** (`tools/audit-official-pinyin.py LEVEL`, which replaces the HSK 5-only script). HSK 3 and 4 use the official files; HSK 2 has no official pinyin file here, so it is compared with the dataset (a weaker check; the install of the `hsk30` package with the official HSK 2 pinyin was not possible in this session). Fixed: the tone change of 不 and 一 in headwords, as the official lists print them: 不必 不便 不断 不够 不过 不论 不但 不用 不错 bú-, 一切 一共 一样 yí-, 一边 yì- (`content/pinyin-overrides.tsv`). What still differs is only a lower-level word reused with a new reading (得 dé, 地 dì, 还 huán, 长 zhǎng, 重 chóng, 干 gān, 为 wéi, 着 zháo, 种 zhòng ...), as for HSK 5.
- **Smaller Word web topics.** 21 big topics were split into 36 new ones (`content/topics.json`, each new topic placed right after its parent in `content/path.json`), for example Feelings -> Love and friendship, Stress and calm, Being moved; Money and shopping -> Prices and paying, Earning and saving, Online shopping and delivery. The biggest topic at HSK 4 and 5 went from 47 words to 29, the median from 17-18 to 14. Every new topic has its own level-checked sentence. Path stop ids of split topics changed; a stop counts as done when all its words are started, so progress is kept.

### 18 Nov 2026, DeepSeek review of HSK 5 sentence files 17 and 18 and the HSK 5 review items (A grammar questions, B write prompts, C clips)

- **Applied:** 41 sentence claims checked. Topic sentences took DeepSeek's wording where it was level-safe (系领带, 病情好转, 词汇量也很大, 手上有汗, 和…相比, 一个现代化的城市 ...); 天气变暖 became 变暖和 (暖 is HSK 6) and 事实 became 经过 (真相 is above the level). Word-web gaps keep their answer and stay one-answer-only, so they were rewritten rather than taking a fix that drops the word (偶然 我们是___认识的; 表情 看她的___; 形象 这位演员的___; 录音 我用手机___; 增强 ___了他的信心; 设立 在上海___了一个新的办公室; 开展 经常___各种活动; 展览 这次___持续一个月, which avoids reading 展览会). Grammar items keep their point: 依据 + data or rules (not 天气 or 老师的话), 从…来看 as "judging from", 如此 with a reason, 稍冷一点儿 in a comparison, 没有努力就没有成功, 公司逐步扩大了规模, 本公司有一百名员工. The 以便 blank is now the whole word. A132 (可太不简单 is natural with 了) now has a clearly wrong 了; A185's wrong option is 少尽量看 (尽力少看 is acceptable). Write prompts: 依据新的规定, 逐渐变大了, 连续病了三天, 请帮我问一下他是否有空.
- **Pinyin:** 以便 yǐbiàn and 为的是 wèideshì are written as one unit (`lexicon-words.tsv`, from HSK 5; 以便 is on the HSK 6 list, 为的是 on none, and dictionaries differ on spacing 为的是). V一V has a light 一 (zǒu yi zǒu, kàn yi kàn; not 一个一个, 一天一天). C6 调小 and C22 看看 were already right after the 17 Nov engine rules.
- **Rejected:** 早点 → 早点儿 (both fine; the plain style drops 儿 anyway), 请稍坐一会儿 (natural as it is).
- **New tool:** `tools/make-review-unseen.py` lists every sentence with an English line that never appeared in the first version of any review file (what was actually sent). First run: 1,205 sentences across HSK 1 to 5 (mostly the original grammar exercise sentences and mock exams of HSK 2 to 4, and the rewrites since the reviews), in `review/chinese-ai-new-items/unseen-HSK*.md`.

### 19 Nov 2026, Fill it: other words that fit a gap (content/cloze-alts.tsv)
- A dry run found that about 30% of the 10,594 "Fill it" sentences (HSK 1 to 5) have a second word that fits the gap and the English (estimate 2,300 to 4,300, from a hand-read sample of 100). Alvin chose to cover only the classic pairs for now; a first-letter pinyin hint is parked.
- `content/cloze-alts.tsv`: 348 rows on 253 sentences, judged one by one by Claude (not a teacher). 263 "also" rows (会/能, 很/非常/真, 想/要 with a verb, 常常/经常, 但是/可是/不过, 立刻/马上 ...) are marked right with a short note on the difference. 85 "wrong" rows are classic mix-ups that do not fit that sentence (认识/知道, 再/又/还, 二/两, 以后/后来, 刚/刚才, 向/对, 想 + a thing) and count as a miss, with the reason.
- `tools/build-words.py` attaches the rows to the example sentence (`cl`); `tools/check-cloze-alts.py` (in check-all) checks that each row matches a usable Fill it sentence of that word, that the other word is on the lists at that level or lower, and that nothing is listed twice or both ways.
- Path's multiple-choice gaps never offer an "also" word as a wrong answer. Test: `tools/smoke-test-cloze-alts.js` (in CI).
- Not covered: the rest of the ~30%. A real word that is not listed still gets the old "a real word, but not the one this gap was written for" (Hard), with the Report a mistake link.

### 19 Nov 2026, DeepSeek review of the unseen HSK 4 and 5 items, the HSK 5 exam (pack 20), scripts (21), character meanings (22) and the Five Mountains path (23)
- **Unseen files:** its HSK 1 to 3 section repeated the 18 Nov round. HSK 4: all 12 "too hard for HSK 4" claims rejected (大大 来自 此外 例如 究竟 竟然 本来 原来 偶尔 更加 作为 任何 are HSK 4 or lower on the site's lists; its 居然 is HSK 5). Six items it listed under HSK 4 were HSK 5 sentences reviewed twice. Applied: 于是早点睡了 (written without 儿: 早点儿 is not a listed word in the 儿 style), 手段 "all sorts of tricks" (the word leans negative), exam gap 所以他非常高兴. Rejected: written-style claims on headwords that are written words (行走 赠 至 疼痛), 克服…心理, 身材很瘦, 自从去年来到中国, 热到了…的程度.
- **Exam (pack 20):** option 有点儿长 (the dialogue says a bit long), 从上午改到下午三点 (so 提前了 cannot also be right), 上海大学毕业, 为什么还没有登机, 对每个人的影响不一样, a third accepted order for W1-8. Rejected: 等了半个小时的公交车 (natural).
- **Scripts (21):** the shop assistant says 您 throughout; 我们的活动有…; 卡里的钱超过一百块.
- **Character meanings (22):** 傍 傍晚, 统 lineage, 腐 豆腐, 茄 eggplant, 婆 老婆, 昆 昆虫 (each 30 characters or fewer for the chip). Kept: 橡 rubber tree; oak.
- **Five Mountains path (23), facts checked on the web first:** 悬空寺 is on 翠屏峰 (Datong government site); on Mount Heng (south) 半山亭 comes before 磨镜台, so stops 18 to 22 were reordered and their scenes rewritten to fit each unit's topic; 千尺幢 Thousand-Foot Precipice; Mount Song is two mountains (Taishi with 峻极峰, Shaoshi with Shaolin), said in the 少林寺 and 峻极峰 scenes; 峻极峰 is the traditional summit, not the highest peak (连天峰 on Shaoshi, 1,512 m, is); stop names now use place-name pinyin (name joined, generic part apart, capitalised: Dàizōng Fāng). Rejected: 北岳庙 is on Mount Heng (the main temple, also called 恒宗殿).
- **19 Nov, round 2 (82 unseen sentences) and a second pass on pack 21:** HSK 1 我家有三口人：爸爸、妈妈和我。我今年八岁 (who 他/她 were was unclear), 还在下雨, 你对我很好，我给你一个苹果 (因为 is HSK 2), gap 书店在学校___; HSK 3 西: 太阳下山了，西边的天变成了红色 (its 落 is HSK 4, 红 alone HSK 5), 向: 他向我走了过来 (向我笑了笑 flagged twice); HSK 5 我们的活动包括…; listening tips: bí wǒ spaced, x described with the tongue body too. HSK 2 and 4: no problems. Its repeated points on packs 22 and 23 were already applied (北岳庙 still rejected). Waivers added for 手段 "tricks" and 上海大学毕业 without 了.

### 19 Nov 2026, second topic split (content/topics.json, content/path.json)
- 12 level sections that still had 26 to 29 words were split into 13 new topics, each placed right after its parent on the Path: HSK 4 People → Audiences, customers and fans; Writers, singers and other roles. Food and meals → Tastes and cooking. Travel and countries → Countries and the world. Character and manner → Temper, attitude and style. Linking ideas → First, next and in addition. HSK 5 Before, after and just now → Past, present and future. Sports and exercise → Winning and competing. Society and community → Groups and teams. Character and manner → Courage, calm and strength. Seeing, hearing, speaking → Asking, persuading and praising. Same and different → Special, single and original. How things are done → Quickly, gradually, step by step.
- New topic sentences (checked like all others); People's HSK 4 sentence moved to Writers, singers and other roles, and People has a new one (这些青年都是今年的毕业生).
- `place` points 国籍 签证 使馆 国际 首都 全球 (with 亚洲) to Countries and the world, and 此外 另外 例如 举例 to First, next and in addition; without it those words land on earlier stops and the new stops were one or two words.
- Topics: HSK 4 112, HSK 5 143. Path stops: HSK 4 236, HSK 5 352 (stops were already cut into parts of about 5 words, so the split mostly changes the names and grouping).

### 19 Nov 2026, 游 vs 游泳 (Alvin: a Path gap question marked 游泳 wrong in 鱼在水里游)
- Both cards said just "to swim". Now 游 = "to swim (how, where or how far)" and 游泳 = "to swim; swimming (the activity, the sport)", each with a note on when to use which (游得很快 / 游到这里 vs 去游泳 / 会游泳; 游泳得很快 is wrong).
- Examples: 游 had 我们去游泳吧 (really a 游泳 sentence) and 鱼在水里游 (游泳 also works there, so the gap had two right answers). Replaced with 小鱼游到我这里来了 and 他在水里游得很快; 游泳's 我们星期天去游泳 (跑步 fits too) became 天气太热了，我们去游泳吧.
- cloze-alts: 游 is a `wrong` row for the 去游泳 sentence, 游泳 a `wrong` row for 游得很快 (both with notes); 跑步 an `also` row for 我喜欢游泳 so the Path never offers it as a wrong option there.

### 19 Nov 2026 (night), same-meaning sweep: 119 groups, 248 words that had identical English (Alvin)
- Every group of words whose English was exactly the same (list in `content/same-meaning-groups.tsv`, plus 游/游泳) now has a short label in brackets that tells them apart (register, grammar, or a different sense): 今天 "today (everyday word)" vs 今日 "today (written: news, signs)", 失去 "to lose (something you had)" vs 输 "to lose (a game or a bet)". The bracket is stripped by the sense matching (`senseSet`) and the gloss check, so "a real word too" feedback still works.
- Usage notes ("when to use which", with short examples) added or rewritten for the words that had none or a thin one; good existing notes were kept. Notes only use Chinese at or below their word's level, so a contrast note sits on the higher-level word and the lower one gets a plain label (北京, 王, 门 and 恭喜 were taken out of HSK 1/4 notes for that reason). The 这儿/那儿/哪儿 notes are on the 儿 words, which plain style drops.
- Preview lists (`content/preview-hsk*.tsv`) got the same labels (131 rows). All five levels pass `check-content.py` in both styles.
- Review pack for DeepSeek/Qwen: `python3 tools/make-meaning-pairs-review.py` writes `review/chinese-ai-new-items/same-meaning-{1,2,3}-of-3.md` (40 groups each). Not yet reviewed.
- Not done: the broader set of words that share only their first sense (558 groups, 1,366 words), many of which are not true synonyms.
- 20 Nov, DeepSeek on the same-meaning pack: 9 points, all checked. Applied: 入 example (学生从东门入 sounded classical; now 请问，入口在哪里？, gloss waiver since "entrance" is right for 入口), 极 also goes before the adjective (极好, formal), 答 example now shows its real solo use with a result (这个问题我答错了), 确实 as an adjective is 确实的消息 (not 这个消息确实), 剧院 is not a theatre company, 竟然/居然 both common in speech and writing (竟然 a little more written; "more spoken" for 居然 was wrong), 儿女 neutral, 渐渐 descriptive/narrative rather than spoken (note now points to 慢慢 for speech). Partly applied: 咳, kept a standalone use (他咳了几声) rather than DeepSeek's 咳嗽 sentence, which would teach the other word; the note now says 咳 is for a cough or two and 咳嗽 for one that goes on.
- Also found: the sweep had only rebuilt the HSK 2 preview data; HSK 3–5 previews rebuilt now.

### 20 Nov 2026, HSK 2 and 3 grammar compared with the official 2025 list
- Source: the grammar list of 《HSK 考试大纲》 (Nov 2025), as mirrored from chinesetest.cn in `github.com/ofou/hsk` (`语法.csv`: 70 / 78 / 96 / 95 / 70 points for HSK 1–5). Compared point by point with the lessons (regex search plus judgment). Full list of gaps for HSK 2–5: Project doc `claude/grammar-coverage-check-2026-11-20.md`.
- HSK 1: complete (built from that list). HSK 2: 13 points added (outline 37–49). HSK 3: 23 points added (outline 53–75), including the HSK 3 points the site taught later (对…来说, …什么啊, things appearing/leaving, 上 for reaching a goal). HSK 4 and 5: not done yet.
- New lessons: HSK 2 `asoon` (一…就…), `lihe` (split verbs), `adjdouble` (AA/AABB, 多…啊), `biyou` (有 comparison, 比 with 得), `topic2` (topic first, 什么的); HSK 3 `tone3` (不是…吗, 是…的, …什么啊), `redup3` (个个, 一个一个, 不A不B), `phrases3` (看上去, 一般来说, 不一会儿, 不怎么样), `frames3` (从…起, 在…上/中, 对…来说), `attr3` (order of describing words), `result3` (到/住/走, 上).
- Lessons that got a new section were given new ids, so their old scores no longer count (Alvin asked for a one-time reset on changed lessons): `yijing→yijing2` (都…了, 还没…呢), `rang→rang2` (叫/请), `dao→dao2` (送给/拿给), `mw→mw2` (三楼), `duration→duration3` (打球打了一个下午, 开学两个星期了), `xian→xian3` (一会儿…一会儿), `yiyang→yiyang3` (不比, 早到十分钟), `qword2→qword3` (在哪儿见过, 吃一点儿什么吗), `direction2→direction3` (来了一个新同学). Their waivers were renamed with them.
- Each new point: lesson exercises, 3–5 extra exercises, 4 write prompts. Doubled adjectives (大大, 慢慢, 早早, 高高兴兴) were added to `lexicon-words.tsv` so their pinyin is written solid. Level waivers: split-verb halves (话, 觉, 泳) and 高高兴兴.
- Written by AI and checked only by the rule checks (`check-grammar-vocab.py`, `check-content.py`, both styles). Not yet reviewed by DeepSeek/Qwen or a teacher.
- Pinyin fixes found while making the review pack: 觉 split off 睡觉 (睡了一个好觉) read jué; now jiào (`pinyin-overrides.tsv` entries now also apply to pieces that are not list words, see `pinyin_engine.word_py`; `pinyin-reviewed.tsv` accepts jiao4). 个个 and 张张 are written solid with full tones (gègè, zhāngzhāng) via `lexicon-words.tsv`.
- Review pack for DeepSeek/Qwen: `review/chinese-ai-new-items/grammar-gaps-HSK2-1-of-1.md`, `grammar-gaps-HSK3-1-of-2.md`, `grammar-gaps-HSK3-2-of-2.md` (explanations, examples, lesson exercises, extra questions and write prompts added on 20 Nov). Not yet reviewed.
- 20 Nov, DeepSeek on the grammar-gaps packs: 5 points, all checked and applied. 不比 explanation softened (A is about the same or may be less, not "about the same"; it no longer claims "it does not say A is worse"); 爱上 split from the "reaching a goal" sense of 上 (start of a new state); the 还没…呢 note no longer says "never 了 with 没" (that would contradict 三年没见了); 不一会儿 "often goes with" 就 instead of "needs".
- HSK 4 (same day, evening): 41 points added (outline 59–99): new lessons `num4` (fractions, %, 倍, 三十来个, 一脸), `pairs4` (不仅…还, 一方面…另一方面, 不是…就是), `jiaorang` (叫/让 passive, more 把), `qiang4` (累死了, 谁不…？, 没有…不…, 够…的), `frames4` (在…方面, 为了…而, 拿…来说), `fixed4` (一A一B, 无A无B, 有A有B), `phrases4` (有的是, 说不定, 不怎么, 就是说), `never4` (得了/不了, 再也不, 怎么也…不), `kouyu4a` and `kouyu4b` (11 spoken patterns); new sections and ids `gengjia→gengjia4` (一天比一天), `jishi→jishi4` (就是…也, 不…也), `anzhao→anzhao4` (表扬/选 + person + verb). Six of these were taught only at HSK 5 before (够…的, 拿…来说, 再也不, 怎么都不, 得了/不了, 有A有B) and now appear at both levels. 说不定 and 就是说 written solid from HSK 4 (`lexicon-words.tsv`). Many false alarms of the meaning check (不是…就是, 说不定, 不了, double negatives, 百分之) are waived with reasons.
- HSK 5 (same evening): 20 points added (outline 79–98): new lessons `napa5` (哪怕…也, 不是…还, 不…不…), `bei5` (被…给, 把…一扔, 把钱买了衣服, 挂有), `kouyu5a` (用不着, 闲着也是闲着, 不管怎么说, 真有你的, 不看白不看), `kouyu5b` (打也打不得, 好是它坏也是它, 想来想去, 说什么就是什么); new sections and ids `zhuangtai→zhuangtai5` (开不得), `youa→youa5` (没日没夜, 大的大小的小), `xiangbi→xiangbi5` (高我一头). 玩笑 and 用不着 written solid from HSK 5. Two older approved cuts in `segment-reviewed.tsv` updated for 慢慢 (now one word).
- With this, every point of the official 2025 grammar list for HSK 1–5 is taught on the site (by the regex-plus-judgment comparison; see the Project doc). Not yet reviewed by DeepSeek/Qwen: the HSK 4 and 5 additions.
- Review packs for the HSK 4 and 5 additions: `review/chinese-ai-new-items/grammar-gaps-HSK4-{1,2,3}-of-3.md` and `grammar-gaps-HSK5-{1,2}-of-2.md`. Not yet reviewed.
- 20 Nov (night), DeepSeek on the HSK 4–5 grammar-gaps packs: 25 points, all checked and applied. Most were fill-in gaps where another word also fits; grammar fill-ins now take an `also` list (`build-grammar.py`; accepted when typed, shown as "also right" in the answer): 也/都, 有/着, 用不着/不必/不用, 不管/无论, 都/还, 是/算 (走一步算一步, also added to the explanation), 看/读, 可是/就是/但是, 洗一洗/洗了洗, 死/极/坏, 不仅/不光/不但, 就是/即使/哪怕, 方面/上, 说不定/不一定, 没有/没. 为了梦想而努力 now blanks 为了 (also 为), because the sentence works without 而. 明天就是下雨 → 就是明天下雨. 一左一右坐在他旁边 → 他两边. Pinyin: 过 after a modal or 每天 is the verb guò (只能过一天是一天; also fixes 这座桥可以过十吨的车 in the HSK 5 words); fractions read sān fēn zhī yī (之一 after 分 is split, and 一 after 之 is yī).

### 20 Nov 2026 (night), Games: Tell them apart (content/tellapart.json, content/lN/tellapart.json)
- 19 sets, 167 cards: HSK 1 都/也, 不/没, 吗/呢/吧; HSK 2 了/过/着, 的/地/得, 比/没有/最, 从/离/往; HSK 3 就/才, 再/又, 把/被, 或者/还是, 刚/刚才, 只要/只有; HSK 4 不管/如果/即使, 然后/而且/然而, 既然/要是; HSK 5 果然/居然, 反而/而且, 根本/简直/绝对.
- `tools/build-games.py` builds `data/games.js` and checks: one [gap] per sentence and it is an option, `also` are options, lesson ids exist, and every word is on the lists of the set's level or below (same rule as `check-grammar-vocab.py`). Pinyin from the engine; before you answer, the pinyin of the parts before and after the gap is shown, so the gap word is not given away.
- Self-review before the pack: 还是 also fits "明天还是后天去都可以" and "星期六还是星期天，我都有时间" (a whichever-reading with 都), so those cards were rewritten; 刚才 accepted in 这件衣服是我刚买的; 绝对 accepted in 一天根本做不完; 既然 would fit "要是你不舒服，就早点回家", rewritten to a future case.
- Written by AI; not yet reviewed by DeepSeek/Qwen or a teacher. Packs: `review/chinese-ai-new-items/tellapart-HSK1-3.md`, `tellapart-HSK4-5.md` (the main question for the reviewer: is another option also right in any gap?).
- 20 Nov (late), DeepSeek on the Tell them apart packs: 4 points, all checked. (1) 慢慢 was spaced màn màn: `build-games.py` built every level with the HSK 1 lexicon (the engine reads LEVEL from the environment); it now sets LEVEL per level, and only that card's pinyin changed. (2) 刚才 in 他刚到家就下雨了: borderline (刚…就 is the pattern; 刚才…就 is marginal), so the card was replaced with 我刚学了一个月汉语 (刚 + length of time, where 刚才 cannot go) rather than accepting 刚才 and blurring the point. (3, 4) 而且 after 不但没… in the two 反而 cards: fair, 不但没好，而且更重了 does occur. Both cards were replaced with ones where only 反而 fits (我以为他会生气，他反而笑了; 休息了一天，他反而更累了).

### 20 Nov 2026 (night), Games: Measure words and Quick-fire numbers
- Measure words: `content/measure-words.json`, 37 measure words (each with a level, a one-line note and `near` look-alikes) and 53 phrases with the measure word as the gap. `build-games.py` checks that each measure word is on the lists (or inside a listed word, like 杯 in 杯子) at its level, the phrase's words are at or below the card's level, and `also` names other measure words. `also` given where another measure word is just as right: 两只狗/条, 三口人/个, 一家饭店/个, 这个学生/位, 一位老师/个, 一间教室/个, 三位客人/个, 一把椅子/个, 一台电脑/个/部, 一部电影/个, 一道题/个, 一片面包/块, 一幅画/张, 一扇门/个/道, 一套房子/个. Wrong options are only measure words of the learner's level or below, never an `also` one.
- Quick-fire numbers: made by `numbers.js` (not hand-written), checked by `tools/test-numbers.js` (readings such as 一百零五, 一千零五十, 两千, 一万零一十, 两万三千, short forms 一百二, pinyin with 一 yì/yí/yī, and 1,800 generated cards: four different answers, the right one included, no HSK 3 words below HSK 3). ¥100 to ¥100.90 is not generated (一百块六 is not how it is said).
- Written by AI; not reviewed yet. Pack: `review/chinese-ai-new-items/games-measure-numbers.md` (all 53 phrases and 108 generated number cards).
- 21 Nov, DeepSeek on the measure words and numbers pack: 5 points, all applied after checking. 一只手表 (只 also accepted with 块) and 一把花 (把 also accepted with 束) are both in common use. Pinyin of 一 on its own before a unit in `numbers.js`: yí kuài, yì máo, yì fēn, and yì diǎn for one o'clock (the site's engine already reads 现在一点 as yì diǎn); 一 inside a number (十一点, 零一分) and in dates (一月一号) stays yī. `test-numbers.js` covers these.


### 23–24 Nov 2026, coloured grammar examples (C4), look-alike wrong answers (D4), new exam items (E1), new speaking scenes (E3)
- C4: all 671 grammar examples cut by hand into the formula's colours (`content/example-parts.tsv`). D4: look-alike characters (`content/look-alikes.tsv`). E1: 98 new mock-exam items at HSK 3–5. E3: 10 new speaking scenes with a choice and 10 bad-day versions. Written by AI; all pass `check-content.py` (both styles) and `check-ties.py`.
- Packs: `review/chinese-ai-new-items/colours-HSK{1-2,3,4-5}.md`, `look-alikes.md`, `exam-additions-HSK{3,4,5}.md`, `speaking-additions.md`.
- 24 Nov, DeepSeek on all eight packs. Exam packs: no problems.
  - Look-alikes, applied: dropped 年 (from 午/牛), 们 (from 门/问), 时 (from 寺 group; also ends the 时/等 pair), 进 (from 隹 group), 今 (from 会/合); added 八, 退, 零, 池, 员, 泳, 郊, 冲, 堆, 友, 勉 to their groups (王 and 埋 were already listed but are in no HSK 1–5 word). 国画 / 图画 are never options together any more (new `≠` lines in the table: 国画 is also a 图画). Rejected: 他/她/它 and 左/右 "can both be right" does not apply, since these cards show the Chinese with English choices, or the English with Chinese choices, never a sentence that leaves it open; and the listening cards already never offer 他/她 (same sound).
  - Speaking, applied: 那家商店; the caller in the film scene says 是我 (Mingming is not a list word, 小明 clashed with the partner's name); 中国电影 without 个 (部 is HSK 4, too hard for HSK 2); 可能两点半到; 作业什么时候要写完 (交 is HSK 4, too hard for HSK 3); the bad-day hotel now says 第三天没有房间了; 音乐声; 订…十个人的桌子. Rejected: 高铁 / 检票 "above HSK 3" (both are HSK 3 on the site's lists, and the base train scene uses them); 关小 → 调小 (调 is HSK 5; 把声音关小 is common speech and the HSK 4 exam bank already uses it).
  - Colour cuts, applied (17 cuts): 爸爸给小明一本书 (book coloured), 我给妈妈打电话 (给妈妈 plain, not an action), 他回家去了 (回 + 家 apart), 除了 lessons now also mark 都/还/以外, 我等了半个小时 (等了 coloured), 大的大，小的小 and 看起来 and 摔倒 and 闲着也是闲着 and 什么就是什么 as whole key words, 我去商店买东西 / 他坐飞机去上海 (去 + place apart, 坐飞机 plain), 高我一头 / 大我三岁 split into describing word + amount.
  - Colour cuts, rejected (on purpose, the colours follow each lesson's formula, which names roles by meaning, not grammar): the blue "who" is the doer or owner (他 in 杯子被他打坏了, 我 in 我的书), purple "thing" is the thing done to or counted (杯子 in a 被 sentence, numbers in measure-word lessons, 汉语 in 汉语不难学), so "subject and object reversed" is by design; 我们 cut as 我 + 们 in the 们 lesson is the lesson's point; formula slots without a colour (A / B, manner, comparisons) stay plain; 对，我是学生, 为什么 and 只好 are taught in their lessons (对 = right, 为什么 asks for the reason, 只好 next to 不得不); 晚上在家 is one piece because time and place share a colour; split-verb lessons mark only the inserted part (the formula's red slot).

### 26–27 Nov 2026, 24 new listening passages at HSK 4 and 5 (E4)
- 12 new passages at HSK 4 and 12 at HSK 5, about twice as long as the old ones, written by AI (Claude). Packs: `review/chinese-ai-new-items/listening-passages-HSK{4,5}-new.md`. They were `pending` (off the site) until this review.
- 27 Nov, DeepSeek on both packs: 9 points, checked one by one.
  - Applied: 最好先在周末去别人的店里打工 (先周末去 was awkward); 每座楼下面 (not 每个楼); 喝茶也要注意一些礼貌 (有一些礼貌 was unnatural); 我半年前申请的 (申请了半年 did not match "applied half a year ago"); the questions 男的的朋友 / 女的的朋友 now say 他的朋友 / 她的朋友 (its pinyin point was really about the doubled 的).
  - Applied differently: 还给父母买了些水果 was read huángěi ("give back") where 还 means "also": reworded to 也给父母买了些水果 rather than changing the shared reading of 还给, which is right in 把书还给他. The same misreading was live in an HSK 5 reading item (老人们……还给我们讲了很多过去的故事): now 还跟我们讲了, and 老人们 is read lǎorénmen (it was cut 老 + 人们; added to `content/lexicon-words.tsv`).
  - Partly applied: 两个比赛 → 项目 is right for a sports meeting, but 项目 is HSK 5 on the site's list and this is an HSK 4 passage, so it says 两项比赛 / 几项比赛 (项 is HSK 4).
- Also: p5-lost-boy used no HSK 5 word, so it had no Path stop; added 尽快 ("please bring him … as soon as possible"). Ties settled: 从小学 is 从 + 小学 (`segment-prefer.tsv`); 马上去, 多少年 cut as the engine has them (`segment-reviewed.tsv`).
- All level, meaning, pinyin and tie checks pass. HSK 4 and 5 now have 24 passages each; the Path has 260 stops at HSK 4 and 370 at HSK 5.

### 28 Nov 2026, Tell them apart additions and a full content check
- 14 new Tell them apart sets (113 cards), written by AI: HSK 1 会/能, 二/两, 有点儿/一点儿; HSK 2 怎么/怎么样, 时候/时间; HSK 3 次/遍, 以后/后来, 终于/最后; HSK 4 本来/原来, 其实/确实, 从来/一直; HSK 5 尽量/尽快, 万一/如果, 显得/显然. They pass `build-games.py` (levels, gaps, `also`) and are marked `pending` (off the site) until reviewed. `also` is given where another option is also natural (遍 cards accept 次; two 万一 cards accept 如果; one 本来 card accepts 原来). Pack: `review/chinese-ai-new-items/tellapart-new-2026-11-28.md`. Not yet reviewed.
- First full run of `check-all.sh` with the dataset in a while (it is not in CI). Found and fixed: HSK 5 words in HSK 4 options (玩具 → 花, 年纪 → 年龄 in two reading items; 博物馆 → 图书馆 in the p4-rain-plan question); words whose pinyin was spaced now written solid (`lexicon-words.tsv`: 大人们, 平平安安, 场边, 剧场, 用心, 票价, 一点点, 生活费, 发票, 开头, 音乐会); split on purpose (`lexicon-split.tsv`): 一方面 (yì fāngmiàn), 大笔 (一大笔钱), 天地 (一天一天地), 日夜 (only in a deliberately wrong option); waived: word notes that point ahead to a higher-level word (差点儿, 极其, 剧场, 不然, 要不然, 居然).
- Pinyin engine: quotes now stick to their words and quoted speech starts with a capital (shuō: "Xièxie." instead of shuō: " xièxie. "). This changed 14 live items, mostly HSK 5 reading texts.
- The 37 "meaning" warnings per level at HSK 4 and 5 are all in listening passages and were read one by one: dropped subjects, 了/要 without an English match, embedded questions with 吗. None needs a change.

### 29 Nov 2026, DeepSeek review of the 14 new Tell them apart sets
DeepSeek read `tellapart-new-2026-11-28.md` and raised 7 points; Alvin also listened to the audio short list from the 29 Nov audio check and found nothing wrong.
- Applied: 这个汉语怎么说 is unnatural (DeepSeek's fix 这个用汉语怎么说 needs 用, HSK 3, so the card is now 你[怎么]知道的？); 最后 also accepted in 我找了很久，最后找到了我的手机; the 原来 explanation now gives its "originally" sense too (one card already accepted it); 我确实不想去 is also natural, so that card became 他说他不累，[其实]他很累 (确实 would mean agreeing with him); 如果 also accepted on the two remaining 万一…呢 cards.
- Rejected: write 二月 as èr yuè. The site writes month names as one word everywhere (lexicon-words.tsv: 一月…十二月, èryuè), as dictionaries do for 正月 zhēngyuè; changing one card would make it inconsistent.
- The 14 sets are live (no longer pending): HSK 1 6 sets, HSK 2 6, HSK 3 9, HSK 4 6, HSK 5 6.

### 29 Nov 2026, DeepSeek review: C1 exam additions, Write it situations, unseen round 3
DeepSeek read `exam-additions-c1-HSK3/4-*.md` (327 new mock-exam questions), `gwrite-sit-HSK1..3*.md` (506 Write it situations), `unseen3-HSK*.md`, and the older `exam-additions-HSK3/4/5.md`. Each claim was checked against the level lists before applying.
- **C1, applied:** 一位有名的画家 (not 一名有名的); the 张老师 ordering item reordered so only one order works (张老师最近生病了 / 如果你明天有时间的话 / 我们一起去看看他吧; HSK 4 R2 has no second-order support); distractor 东西很便宜 → 东西很贵 (too close to 价格也不贵); distractor 八点 → 九点半 (八点 is also "before 8:30"); second orders accepted for 6 HSK 4 word-order items and 他这次考试终于通过了 (HSK 5); 把手机关掉 (not 关上) in the word-order item and the plane announcement; four W2 gaps that also took 历 / 制 / 好 / 量 rewritten (很有经___, 散___ in place of 复印, 正在修___, 很按___); English "a little of the food" for 一点儿菜; 现在的公司太远了; 早上路上车多; 他过得最开心的一个生日; the accepted order 我把作业已经写完了 dropped; 准备考研 → 准备考试; 毛笔字 → 汉字 (毛笔 dropped from lexicon-words.tsv again); 一次性的杯子 → 纸杯.
- **Older exam items, applied:** 飞机晚点了两个小时 (HSK 4, not 推迟); the 3,500-yuan flat's English says "a month, including water and electricity" (包括 is HSK 5, so the Chinese stays); HSK 5 question 女的觉得年卡怎么样？ (she never suggests it).
- **Rejected:** 过年 → 春节 (HSK 4 reading): 春 is not on the HSK 1–4 lists, and 过年 is the everyday name for the festival.
- **Situations, applied (10):** HSK 1 "the two of you go to school" (no 都 in the model), "the car you are standing next to" (这), the student waiting outside the classroom; HSK 2 "why you are drinking water", 请再来一次 now asks a friend to repeat a magic trick, gwrite.tsv gloss "The bus is about to come"; HSK 3 "going to China" (not moving), "tea or coffee" (no "either is fine"), "this restaurant's dishes", the ice-cream-van brother made clear. **Rejected:** HSK 2 #44 "model lacks 就": the model is 我们八点就到学校了.
- **Unseen round 3, applied:** soup English "tastes really good" (味道 is taste; 咸/香/味道 kept for the Tastes topic); 古代人的生活和如今的很不一样 (古代 and 如今 kept for the topic); 他一直努力争取，最后拿到了冠军 (争取 and 冠军 kept); passage "someone else's shop"; 喝茶也要注意礼貌; speaking English "Our activities include …".
- **Unseen round 3, rejected:** 青年 → 年轻人 (the People topic sentence is there to show 青年, which is correct, if a little formal); 贵是它，便宜也是它 (it is the official 2025 syllabus pattern X是它，Y也是它, g5-92); 他比我跑得快 → 他跑得比我快 (both orders are correct, and this g2-47 card shows the second on purpose); passage question "What will his friend be in charge of?" kept (the passage is about a café they plan to open).
- No replies came back for `unseen3-HSK1` and `unseen3-HSK3`.
- All level, meaning, pinyin, tie and lexicon checks pass. The C1 items and the HSK 1–3 situations are live (no longer pending): every part of the HSK 3 and HSK 4 mock exams now holds 4 sittings.

### 29 Nov 2026, DeepSeek review: realistic listening (180 items, HSK 1–5)
DeepSeek read `exam-additions-real-HSK*.md` and raised 5 points, all taken:
- HSK 4 "姐姐的孩子": the answer said 女儿 but the Chinese only says 孩子; the answer is now 姐姐家的孩子.
- HSK 4 restaurant booking: the woman never accepted 七点半; the dialogue now has her agree.
- HSK 5 flight announcement: 关好手机 is now 关掉手机.
- HSK 2 (two items): 一个鱼 / 一个米饭 used the wrong measure words. These now use 一条鱼, with rice left without a measure word, because 碗 is above HSK 2.
Nothing else was flagged, so all 180 went live.

### 29 Nov 2026, DeepSeek review: unseen round 3, HSK 1 and HSK 3
DeepSeek read both packs and raised nothing.

### 30 Nov 2026, DeepSeek review: Fast speech, Tell them apart HSK 4–5, measure words, clips, scenes (C3, C4, D1)
Taken:
- Pinyin light tones 打算 dǎsuan, 态度 tàidu, 关系 guānxi, 道理 dàoli, now in `pinyin-overrides.tsv`, so they change everywhere. An HSK 4 W2 hint (算 in 打算) now follows the light tone.
- Measure word 扇 is shàn, so 一扇 reads yí shàn. The HSK 5 word 扇 "to fan" stays shān, so the fix is `MW_READ` in build-games.py, not the overrides.
- "Also right" answers added: 个 for 那位先生, 两间房间 and 一家饭馆, and 片 for 一朵云. 支 and 身 are not measure words in the game, so they can never be options.
- Tell them apart: 到底 with 吗 is possible, so the note no longer says "not with 吗".
- Fast speech: the 这个 note uses zhèige rather than "jeige", and says "in the north, many people". The 不知道 note now says 道 keeps its falling tone.
- HSK 5 bargain scene: now 我们的东西都是最好的，别的地方卖的是假的.

Changed differently:
- HSK 4 tour scene: DeepSeek suggested 价格包括…, but 包括 is HSK 5. It is now 每人八千块，机票、宾馆和门票都算在里面.

Not changed:
- 一杯牛奶: the English already says "a glass of milk".

Everything else counted as approved, and all of it went live.

### 30 Nov 2026, Journey: non-food stops filed as dishes
Alvin found 玉树赛马节 (a horse festival) shown as a Dish. A sweep of all 737 D lines, plus the D_THING / D_PLACE lists in journey.js, found 25 that are not food: crafts (iron painting, jade cups, combs, calico, porcelain, jade, coal carving, agate, lacquer, embroidery, brushes, clay figures, fish-skin craft, pearls, butter sculptures), flowers (narcissus, peonies), animals (crane, reindeer, the protected Qinghai Lake carp), the horse festival, a herb market, a medicine-processing school, and two places to eat (茶餐厅, 小贩中心). All of them are now C(D) (culture, same id). Edible local products (ginseng, goji, fungus, salt, mineral water) stay dishes.


### 30 Nov 2026, DeepSeek review: Write it situations HSK 4–5 (GR3) and HSK 5 mock-exam reading and writing (C1)
New: 591 Write it situations (HSK 4: 297, HSK 5: 294, three per point) and 89 HSK 5 exam items (R1 +4 cloze passages, R2 +20, R3 +41, W1 +20, W2 +4). Before the review the level check had swapped out words that are not on the lists (疲劳, 马虎, 俱乐部, 山顶, 英语, 北京, 春节, the names 王/李/刘/林 and more); 坏事 / 照相机 / 半路 joined the HSK 5 lexicon and 调 tiáo the reviewed readings (pypinyin reads 空调 as kōngdiào in some sentences). DeepSeek raised 11 points, all applied:
- Situations whose English did not match the model answer: HSK 5 以…为… (now "you're taking the school as the centre"), 毕竟 (pronouns), 渐渐 ("life there" vs 这里 → "here"), X也不是，Y也不是 (already at the party vs 去 → an invitation you don't want to accept); HSK 4 从此 ("Shanghai" vs 这个城市 → "this city"), 叫/让 passive (unclear "he" → "point at your brother"), 有的是 (办法 is "ways to solve it", not "ideas"), 说什么也 ("whatever you say" vs 他说什么 → "whatever he is told").
- Exam: R3 English "Why don't fish drown?" left over from an edit (the Chinese is 鸟为什么会飞), now "Why can birds fly?"; "over 60" → "aged 60 and over" (六十岁以上 includes 60); W1 我们公司他是最年轻的经理 also accepted.
Everything else counts as approved; the `pending` marks are gone and all of it is live.

### 1 Dec 2026, grammar coverage of scenes and passages (GR1, GR2)
- Measured with `tools/report-grammar-coverage.py` (patterns in `content/grammar-spots.tsv`): before, the Path's scenes and passages used 35/42, 25/51, 21/75, 19/99, 14/98 of each level's grammar points. Write-up: `review/grammar-coverage-2026-12-01.md`.
- Added 24 passages and 10 speaking scenes (all `pending`) that carry the missing points; with them every level is at 100%. Level, pinyin, meaning, tie and lexicon checks pass. Waivers: `passage:p4-grandpa:line0` (儿 in 无儿无女), `scenario:mumworry:you0` (一来…二来…). Reviewed reading: 上当 shàngdàng (`pinyin-reviewed.tsv`).
- Packs: `review/chinese-ai-new-items/listening-passages-HSK*-gr.md` and `speaking-additions-gr-scenes.md`. DeepSeek reply 1 Dec: HSK 1 and HSK 3 passages no problems.
  - Applied: scenes dinnerout (是…的 kept: 你放心，…是很好吃的), roommate5 (说玩就玩), mumworry (一来我…), freetickets (就 removed, 换好票, word order, 说什么就是什么 kept the point, 好是它坏也是它 moved to the choice of film); HSK 5 passages: startup (这几年, 熟悉了它的名字, Q4 option), trick (得到了一个大奖 so 得 reads dé; Q4 without 男的的), mountain (一旦下雨，山路…, 过于着急, 稍等一会儿 keeps 稍), language (根据 for the verb, 依据 kept as a noun), evening (Q2/Q3 without 男的的), trainlate (Q3 line), hotpot2 (或是 in a suggestion, Q1, 反而 now against what was expected, 不试不知道 replaced by 不尝不知道 about a new shop); HSK 4 hometown (还修了火车站; 建 is HSK 5), grandpa Q2; HSK 2 present (你明天来吃吧).
  - Rejected (level claims by HSK 2.0): 用一天是一天 (HSK 4 point g4-94; 能 added), 无儿无女 (HSK 4 point g4-79), 就是…也 (HSK 4 point g4-76, correct "even if"; 他说 dropped so it reads smoothly), HSK 2 没有…那么 / 便宜多了 / 开着 (HSK 2 points g2-3, g2-2, g2-12).
  - Live 1 Dec (pending removed). Path: newstudent after 能, oldphone after 规定, roommate5 after 吵 (line now has 太吵了), freetickets after 火锅; oldphone borrows the meeting backdrop. Coverage still 100% at every level.
- 365 grammar anchors (`content/grammar-anchors.tsv`) come from already reviewed lesson examples (352), Write it model answers (10) and first model answers (3); not sent for review.

### 2 Dec 2026, new listening question kinds and Play a Part questions
- Hand-written for all 108 passages (`content/listen-more/hsk1-5.txt`, pending): 3 true / false / not said statements, the events in order, 3 wrong next lines for "what comes next", 1 or 2 "what's going on" questions. 2 to 4 end questions for each of the 76 speaking scenes (`content/speak-more/hsk1-5.txt`, pending). Level, meaning, tie and lexicon checks pass (ties: 推迟到, 早上去 ×2 added to `segment-reviewed.tsv`); 男的的 avoided (DeepSeek found it awkward before).
- Made from the reviewed lines and live at once: who said it, the missing word (typed in pinyin), grammar by ear (patterns from `grammar-spots.tsv`, 3 other points of the same level that the passage does not use).
- Packs: `review/chinese-ai-new-items/listen-more-HSK*.md`. Waiting for the DeepSeek reply.
- DeepSeek reply 3 Dec (HSK 4-3 no problems). Main finding: many "what comes next" wrong options were plausible replies. Rewrote the wrong options of all 97 passages that had the problem (flagged or not) by one rule: a wrong option must clash with something already heard (a fact, the speaker, a question already answered). 11 sets already met it and were kept.
  - Applied: HSK 1 time T3, dogs order, weather scene (天气冷 / 天气热), cafe-bad Q4 option; HSK 2 cafe2 Q1 (她问你要什么茶？ 热的还是冷的…), class order; HSK 3 move lines 4-5 (你搬家那天…, 是下个月第一个星期六), move and roommate order, lostbag line 2 (也都在里面), dinnerout (是…的 dropped; coverage stays 100%); HSK 4 interview Q2/Q3, oldphone (慢一点有什么好担心的); HSK 5 lostphone Q1, freetickets (是今天晚上最好的座位), lost-boy T2 (走丢), presentation, trainlate and rubbish order (only things said, in time order).
  - Rejected: 小区, 高铁, 检票, 护照 above level (HSK 3 on the site's 3.0 list); HSK 2 有这儿这么大 (point g2 有…这么); 能用一天是一天 (natural set phrase, HSK 4 point); p4-race order (the 去年 practice did happen first).
  - Live 3 Dec (pending removed); re-recorded lines: speaking weather (HSK 1), move, lostbag, dinnerout (HSK 3), oldphone (HSK 4), freetickets (HSK 5).

### 3 Dec 2026, doubling the Path dialogues (HSK 1-3 first)
- Fill in the missing word removed from passages (Alvin: typing one word did not train listening).
- 45 new passages, all `pending`: HSK 1 +13 (13 → 26), HSK 2 +15 (15 → 30), HSK 3 +17 (17 → 34), each with 4 detail questions and T / O / N / I in `content/listen-more/hskN.txt`. HSK 2 ones lean on the points that had only one use before (离, 着, 快要, 一…就…, 虽然…但是…, 条, …的时候). Level, meaning, pinyin, tie and lexicon checks pass; grammar coverage stays 100%.
- Packs: `review/chinese-ai-new-items/listening-new-HSK1-1/2.md`, `-HSK2-1/2.md`, `-HSK3-1/2.md`. Waiting for the DeepSeek reply. HSK 4 and 5 next.
- DeepSeek reply 3 Dec (HSK 2-2 no problems). Applied: HSK 1 cat 椅子上, taxi 找您, hospital N option (医院在大学前边，对吗？), cooking N option (我不做饭。); HSK 2 washroom 从左边上去 and 往右走 (and its order item); HSK 3 summer N option (我不喜欢旅游。), phoneoff N option (我把手机丢了。). Rejected every "too hard" level claim (鸡蛋, 超市, 包子, 下雪 are HSK 1; 个子, 商场, 阴, 打车, 奶茶, 从小, 药店, 笑, 着 HSK 2; 高铁, 检票, 得分, 外卖 HSK 3 on the site's lists); 笑着的 kept (HSK 2 point 着); 检票口 kept (what stations say). HSK 1-3 new passages live 3 Dec (`pending` removed; Path HSK 1 120 stops, HSK 2 110, HSK 3 174).
- HSK 4 +32 and HSK 5 +31 new passages (all `pending`), same question set. Many first drafts used HSK 5-7 words (报告, 退, 剪, 拔, 骨头, 保姆, 投诉…) and were rewritten until the level check passed; HSK 5 waivers for 万 numbers, 年代, 百分之 and 去不了 (`check-waivers.tsv`). Packs: `listening-new-HSK4-1..4.md`, `listening-new-HSK5-1..4.md`. Waiting for the DeepSeek reply.
- DeepSeek reply 4 Dec for HSK 4-5 new passages. Applied: HSK 4 deposit (收拾得很干净; 保持 is HSK 5), diet 刚开始, return 你先问问店里，跟他们说一下, praise 一些数字, printer 纸还有很多 / 我十分钟以后开会要用这些材料, catsit question (要怎么给猫吃东西？), driving 昨天的考试又没有通过 (驾照 is HSK 5), beach 上次回来以后; HSK 5 renovation (影响大家休息了; 添 is above HSK 5), allergy 用的可能是同一口锅, grandmapay 输入要付多少钱, fine N option (一百二十), buyrent Q4 option, vet 拍片子, ebook / reunion / rentrise N options, 共享自行车, 牛肉面的汤, 你要是下班早, powercut order (only things said), dentist 开始, credit 几份材料, wrongdish 旁边那张桌子点的菜, smoking 少抽很多了, flight 正在下大雪, babycare English. Rejected: deposit N option (a wrong-speaker line is allowed), parttime N (我每天都去 clashes with 每个周末, already heard).
- Lexicon check also found 音乐会, 总经理, 片子, 记号, 人行道 split (added to lexicon-words.tsv) and 人家, 来电, 太极 (reworded). My per-level check script had filtered these out because the message names no passage; it now prints all lexicon errors. HSK 4 (64) and HSK 5 (62) live 4 Dec. Path: HSK 4 304 stops, HSK 5 415.

### Grammar by ear pass (6 Dec, Alvin's reports)
- Alvin: in 我来了。 "了 after a verb" and "了 at the end" are both right; in 太贵了！ the 了 is 太…了 (emphasis), not "something has changed". I went through all 432 grammar-by-ear questions (HSK 1-5) by hand and fixed the builder (`tools/build-passages.py`, not the spotter, so the Path placement and grammar-in-the-wild do not change):
  - a point whose match sits inside a bigger pattern's match is not the answer (太贵了 → 太…了);
  - `EAR_MASK`: uses that are not the lesson's meaning: 是 = yes / 是…的 / 特别是, 就是; 很 + verb; 会 = will (不会晚的); 和 = with; 就 = right there / only / exactly; 了 before 吗, and 了 after a verb with nothing showing a change (看见了。吃完了。通过了。); 要 = it takes / need to (还要开会); 下次 (not counting actions); 什么…吗 (= any); 不好意思; 难看; 四点二十 (time, not a decimal); 一位 / 几个 (only 这 / 那 / 哪 + measure word); 一点儿没变 (= not at all); 请 = hire / treat; 总不能; 保持得很干净 (not 得很); 接下来; 能不能 (not 不…不…); 退给您 (not 让…给 + verb); 有没有放; …也好 needs two;
  - topic first is never used (not something you hear);
  - no wrong option whose word is said in the line at all (both 了s, 的 in 您的空调, 慢慢走, 住在, 里, 疼了好几天).
  About 60 questions changed; all 432 read again after the fix.


### Full pass, 7 Dec 2026 (Alvin: "find any bugs and language learning content errors")
- All checks (`check-all.sh` with the pinned dataset), eslint over the site and Worker code, and a crawl of every screen for template values that do not exist: no code errors found beyond a stale test (`smoke-test-restructure.js` counted the Path without its passages, so the summit never opened) and a stray `,,`.
- English: scans for question/statement mismatches, 他/她 vs he/she, weekdays, months, family words, digits, a/an, negation: one fix (甲 "The Party A" → "Party A").
- Chinese: one awkward question fixed (Play a Part newterm Q2 她问你认识谁吗？ → 她问的是谁？, "Who is she asking about?").
- Pinyin, checked two ways the existing check cannot see (it compares with pypinyin, which made the mistakes): every HSK dataset word inside a sentence against the dataset's own reading, and every polyphone single character by its neighbours. About 190 sentences fixed through new context rules in `tools/pinyin_engine.py` (no hand-typed pinyin):
  - surnames are names: 小张 Xiǎo Zhāng, 老高 Lǎo Gāo, 姓高 xìng Gāo, 张老师 Zhāng lǎoshī (was xiǎo zhāng …, ~150 sentences);
  - 种 zhòng "to plant" (喜欢种花, 种了一棵树), 空 kòng (明天我没有空), 有空调 (was yǒukòng diào), 干 gān "dry" (皮肤很干, 又干又疼, 衣服干了), 转 zhuàn "go round" (地球围绕太阳转, but 向左转 stays zhuǎn), 数 shǔ "count", 背 bèi "learn by heart", 当 dàng (当早饭, 就当是), 还 huán "give back" (还伞, 明天还你, 还回来), 为 wéi in 为止 and 以…为主, 长 zhǎng before 出, 地 dì in 地里, 得 dé in 得出了, 不了 bù le ("no thanks"), 为了解渴 (was wèi liǎojiě kě);
  - lexicon: 行李箱 xínglixiāng, 解渴 jiěkě; `pinyin-reviewed.tsv`: 还 huan2.
- Not done: a person reading every sentence. The 24,000 sentence/English pairs were reviewed by DeepSeek/Qwen in rounds; this pass only finds the kinds of mistake a script can point at.

### Same-meaning sweep round 2 and second readings, 7 Dec 2026
- **Round 2 of the same-meaning sweep:** 88 groups whose words shared their first English meaning and still read the same (大约 / 左右 / 上下, 以后 / 之后, 刚刚 / 刚才, 赶紧 / 赶快, 原因 / 理由, …) got a label in brackets that tells them apart. Groups listed under "# Round 2" in `content/same-meaning-groups.tsv` (never offered as wrong answers for each other). Pack: `python3 tools/make-meaning-pairs-review.py 2` → `same-meaning2-*.md`.
- **Second readings (E5):** 16 draft cards in `content/readings.tsv` (`# pending`, not built). Pack `second-readings-1-of-1.md`.
- **DeepSeek's reply (both packs, pasted by Alvin the same day), checked one by one:**
  - Applied: 同时's note (in 我们同时到了 it is an adverb, not a noun); 四处 "more formal than 到处" (not "written"); 园's example → 公园里的花都开了 (园 rarely stands alone); 增's example → 增加了 (增了 alone is unnatural; this also settles the old "增 card" question in `ask-a-teacher.tsv`, line removed); 女子's example without the second 位; 仍's note (仍然 is also a little formal; speech uses 还 / 还是); 停止's example (请停止说话 → 因为下大雨，比赛停止了。); 教材 "textbook; teaching material" (not "for teachers"); 看 kān example → 请帮我看着行李 (看一下 reads kàn); 量 liàng example → 一次的用量.
  - Not applied: 早晨 zǎochén. The official HSK 3.0 list (`content/hsk4-official-1000.tsv`) and the 现代汉语词典 both give zǎochen, with a light second syllable. 作用's example 水对身体有很大的作用: "对…有很大的作用" is an ordinary, natural pattern, so it stays.
- **Second readings built (7 Dec, evening):** the 16 cards are live. Checked: each (character, reading) is on its level's official .tsv; every example reads the card's reading (the builder sets it; the pinyin engine alone read 衣服干了 as gàn, 第三行 as xíng, 数一数 as shù); the full content check passes (pypinyin's other tone on these characters shows as warnings, which are expected). Three English lines were reworded for the meaning check (好 hào, 当 dàng, 数 shǔ). 行 háng added to `pinyin-reviewed.tsv`; 一行 and 工作量 to `lexicon-split.tsv`. The recordings are made through same-sounding characters (`audio-say.tsv`), so `Audio verify` may flag them (it hears 环 for 还 huán): that is expected.

## 8 Dec: grammar by ear spread across each level
Alvin: "I keep selecting the same few grammar points" (HSK 1 listening). Before: 52 HSK 1 questions had 22 different answers (吗 8, question words 7, 很/太/真 5), 12 hearable points never came up (11 of them were in the dialogues but lost to 吗 etc.), and those 11 were the wrong options again and again (第 9 times, 和/对/不要 8). `build-passages.py` `plan_gram` now plans each level at once (least-used point first, own level first, wrong options rotate, extra questions for unused own-level points). After: HSK 1 32 answers in 54 questions (most 3), wrong options at most 5; HSK 2 49/65, HSK 3 63/77, HSK 4 116/143, HSK 5 118/138 (不然/要不 7: it is the only own-level point in those dialogues). Read every new HSK 1 question and every question on a point never asked before (HSK 2–5); one bad match found and masked: g3-65 不A不B was matching 不但不累, 会不会不高兴, 能不能不放 (`EAR_MASK`). Only 不要 is in no HSK 1 dialogue (needs a new line and a review).
Later on 8 Dec (Alvin: "exposure to as many grammar points as possible"): no cap on a passage's grammar questions for own-level points no other passage asks, so every own-level point heard in a dialogue is now asked (HSK 1 33, HSK 2 46, HSK 3 64, HSK 4 82, HSK 5 69; questions 55 / 68 / 90 / 165 / 161). Read all 61 questions on newly asked points; all fine. Points in no dialogue (1 / 4 / 9 / 16 / 23) still need new lines and a review. The app asks the point you were asked least (`gearPick`).

## 8 Dec: dialogues for the grammar points no dialogue had (pending)
13 new passages, all `pending` until their DeepSeek review (packs `review/chinese-ai-new-items/listening-grammar-HSK1..5.md`): p1-cold, p2-oldfriend, p3-reunion, p3-history, p4-survey, p4-hotel, p4-sickmom, p4-newcar, p5-examnight, p5-concert, p5-dinnerbill, p5-interview, p5-twokids, each with detail questions and T/O/N/I blocks (after the `# ---- grammar coverage` marker in `content/listen-more/hskN.txt`). With them every hearable point is asked by ear at every level (34 / 50 / 73 / 98 / 92). Found on the way: (1) the "bigger pattern hides a smaller one" filter let HSK 1 "question words" and 在 hide 谁不, 急什么急, 着急什么啊, 有什么好…的, 住在, and HSK 5 与…相比 hide HSK 4 相比: now only a point of the same or higher level, not above the passage's level, can hide one; that exposed two bad live matches, masked (请问附近哪儿有 is a real question; 会不会不高兴 is not a double negative) and X来X去还是 now needs 还是/都 after it; (2) g3-51 (两三个) gained 页; (3) pinyin: verb + 不得 at the end of a clause is bu dé (7 sentences fixed, e.g. 错不得, 急不得, 骂也骂不得); (4) check-content read 百分之 as the number 0. The Path needs an own-level word in each passage (熬夜, 改天, 待遇 added at HSK 5).

## 8 Dec: grammar-by-ear accuracy pass, "what comes next" lengths
Alvin: 你看，外边下雪了！ was asked as "Positions" (the 下 in 下雪 is not a position; the line's grammar is 了). Qwen audit of all 593 questions (`tools/audit-gram.js`, workflow "Grammar audit") flagged 62, most of them Qwen's own mistakes (it missed the 外边下雪了 case too), so every question was then read by hand, grouped by point. Fixed in the ear check: Positions needs 在/从/到/往… before the place or 有/是/的 after it; 通过 only as "by means of"; 将 only as 把; 在…上 only abstract (not 在飞机上); …也好，…也好 needs two (that rule never ran); masked 好的, 多久了, 快…了, 是啊, 就 + number, 还没有 + noun, 只要 + amount, 那倒是, 有点儿问题; X着也是X着 needs the verb twice. "What comes next": the right line was the longest option in ~80% of items; `next_opts` now also uses lines already heard (said again) and longer hand-written wrong lines (`content/listen-more/hskN-wrong.txt`, 46 lines, pending; pack `review/chinese-ai-new-items/listening-next-wrong.md`) to spread the answer's length rank. Live now (repeats only): longest in 15/26, 7/30, 11/34, 32/64, 32/62; with the reviewed lines about 25-35%.

## 8 Dec: DeepSeek review of the 13 grammar-coverage dialogues, applied (all live)
HSK 1 and 3: no problems. Applied with changes: p5-concert 说走就走 moved to where she agrees on the spot (她说"不看白不看" → 男：你真是说走就走！), last line rewritten (DeepSeek's 说穿就穿 is not natural); p5-examnight "who is she" option 老师 → 姐姐 (with 您 only 妈妈 fits); p5-dinnerbill 男 now says 我已经付过了 (who paid was only inferred; N option updated to match); p5-interview 好是它，坏也是它，就它了; p4-sickmom the doctor never told *him* to rest → 我让你休息你就休息 (DeepSeek's version dropped the 让你X你就X pattern); p2-oldfriend 快乐地 → 高兴地 (not 高高兴兴地, which would be heard as doubled adjectives and hide 地; g2-21's spotter now accepts 兴 before 地). Path: HSK 1 121, HSK 2 111, HSK 3 176, HSK 4 309, HSK 5 421 stops.

## 9 Dec: DeepSeek review of all grammar-by-ear questions and the longer "what comes next" wrong lines (applied, live)
Grammar by ear (595 questions, 3 problems): 首先 alone is not 首先…其次… (now needs both; moved to 首先是兴趣，其次是工资); 不来也得来 is X也得X，不X也得X, not 不…也… (moved to 他不吃饭也要吃肉); a single 或是 is not 或是…或是… (needs two; no dialogue has two now, so not asked). Wrong lines (46, 4 problems): p1-dogs did not clash (her own home) → 你家有两只猫…我也喜欢猫 (contradicts his two dogs; DeepSeek's 我家没有猫… did not clash either); p2-cloudy pronoun → 我可以走路去车站; p3-neighbour 没有新邻居; p4-beach 不用担心太阳太大. `hskN-wrong.txt` no longer pending. The answer is now the longest option in 8/27, 5/31, 6/36, 22/68, 25/67 items (was ~80%).
