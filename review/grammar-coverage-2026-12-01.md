# Grammar in the Path's speaking scenes and listening passages (1 Dec 2026)

Question (Alvin): do the Path's speaking scenes and listening passages use the grammar points, or only the vocabulary? Make sure every grammar point shows up, without losing the vocabulary side.

## How it was measured
- `content/grammar-spots.tsv`: one or more patterns per grammar point (365 points, HSK 1–5), matched on the engine's word cut by `tools/grammar_spots.py` (pieces joined by `…`, `~` for a piece that may sit inside a word).
- `tools/report-grammar-coverage.py [--list] [--pending]`: counts, per level, the points of that level used somewhere in that level's scenes (Mingming's lines, your lines and their A/B alternatives) and passages (every line).

## Before
| Level | Points | Used | Missing |
|---|---|---|---|
| HSK 1 | 42 | 35 | 7 |
| HSK 2 | 51 | 25 | 26 |
| HSK 3 | 75 | 21 | 54 |
| HSK 4 | 99 | 19 | 80 |
| HSK 5 | 98 | 14 | 84 |

So mostly vocabulary: the scenes and passages were written around the word lists, and the grammar that showed up did so by chance (mostly the basic points).

## What was added (pending until the DeepSeek review)
24 passages and 10 speaking scenes, each written to carry several of the missing points of its level while staying inside the level's word list (the usual level, pinyin, English-meaning and tie checks all pass):
- Passages: HSK 1 p1-firstday; HSK 2 p2-newflat, p2-trip, p2-present; HSK 3 p3-roommate, p3-lostbag, p3-running, p3-university, p3-neighbour; HSK 4 p4-hometown, p4-newjob, p4-keys, p4-market, p4-dumplings, p4-race, p4-teacher, p4-grandpa; HSK 5 p5-startup, p5-trick, p5-mountain, p5-language, p5-evening, p5-trainlate, p5-hotpot2.
- Scenes: HSK 1 newstudent; HSK 2 classmate; HSK 3 dinnerout, newterm; HSK 4 movehelp, oldphone; HSK 5 roommate5, mumworry, kidsparty, freetickets. Scene goals name the pattern to use (e.g. "Thank her (对…好)").
- With them: **every point of every level is used** (42/42, 51/51, 75/75, 99/99, 98/98).

## Placement (the vocabulary side stays)
- New items enter the Path the usual way, after a word stop (`{ "s": id, "after": word }` in `content/path.json`), so they still come after the words they use.
- New rule in `tools/build-path.py` (HSK 2 and up): a scene or passage also moves to after the **last grammar lesson of its own level that it uses**, so you meet the grammar in a lesson before you hear it in the wild. 57 existing items moved. At most 2 practice stops in a row (any extra spill forward).

## GR2: Show grammar
A "Show grammar" switch (passages after listening, and the Grammar toggle in speaking chats; person pref `gshow`) underlines the grammar points of the item's own level. A tap opens the point: title, formula, the sentence with the point marked, and Open the lesson. Each grammar lesson lists where its grammar shows up on the Path ("Spot it in the wild"). Data: `data/grammar-spots.js` (loaded on demand).

## GR1: grammar anchors in Review
One anchor sentence per point (`content/grammar-anchors.tsv`, from the lesson's own examples; 365 anchors). Once a lesson has a score its points join the daily Review, **at most 5 a day**, as "put it in order" (tiles in the lesson's colours, the point in red) or "listen and say it" (check yourself). Memory: person pref `gan`.
