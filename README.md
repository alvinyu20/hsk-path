# Shanlu · HSK study path

Shanlu (山路, "mountain road") is a free, personal study site for Chinese HSK levels 1–5 on the new HSK 3.0 syllabus (the 2025 word lists). It has a daily Path of word stops, grammar lessons, dialogues and speaking scenes; spaced-repetition Review; listening and speaking practice with checks; AI conversation and help; mock exams for every level; and a Journey side game paid for with coins. HSK 6 is not started.

**Live site:** https://alvinyu20.github.io/hsk-path/ (it can be installed on a phone's Home Screen and keeps an offline copy).

## Accuracy

Everything was written by AI and checked by tools and by AI reviewers (mainly DeepSeek). **No human teacher has reviewed it.** Every example has a "Report a mistake" link. [CONTENT-CHECKS.md](CONTENT-CHECKS.md) lists every check, what the checks cannot catch, and every error found so far.

## Run it locally

It is a static site. Serve the folder with any static server:

```
python3 -m http.server 8000
```

Then open http://localhost:8000. Progress is saved in the browser (localStorage).

## Change, test, deploy

- Content lives in `content/` (Chinese and English only; pinyin is generated). Python builders in `tools/` turn it into `data/*.js`; never edit `data/` by hand.
- After changing any script, style, font, icon or `index.html`, run `node tools/build-site.js` (version stamps, security policy, `sw.js`). CI fails if this was skipped.
- Checks: `sh tools/check-quick.sh ui` for app changes; `sh tools/check-quick.sh content ../hsk-dataset/complete.json` for content (needs a clone of [complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary) next to this repo, plus `pip install pypinyin jieba` and Playwright).
- `.github/workflows/ci.yml` rebuilds the content and runs the unit, Worker and browser tests on every push and every morning; `safari.yml` runs the browser tests again in WebKit.
- **Deploy:** GitHub Pages serves `main`, so a push to `main` is a deploy.
- The optional friends / sync / shared-AI server is a Cloudflare Worker in `worker/` (setup in [worker/README.md](worker/README.md)); it is deployed by pasting `worker/worker.js` into the Cloudflare dashboard.

## Documentation

| File | What it is |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Entry point for coding agents: rules, commands, status, next steps ([AGENTS.md](AGENTS.md) points here) |
| [HANDOFF.md](HANDOFF.md) | Project handoff: what's built, open items, decisions (dated) |
| [docs/AGENT-REFERENCE.md](docs/AGENT-REFERENCE.md) | Detailed per-feature notes for agents |
| [docs/FEATURES.md](docs/FEATURES.md) | The full feature description (the former README) |
| [ADDING-A-LEVEL.md](ADDING-A-LEVEL.md) | How to add an HSK level (HSK 6 next) |
| [CONTENT-CHECKS.md](CONTENT-CHECKS.md) | Every content check and review round |
| [worker/README.md](worker/README.md) | Setting up the Cloudflare Worker |

## Credits

- Word lists were cross-checked against [complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary) (MIT) and the `hsk30` Python package, used for checking only.
- Grammar explanations were compared with the free [Chinese Grammar Wiki](https://resources.allsetlearning.com/chinese/grammar) (consulted, not copied; its content is CC BY-NC-SA).
- [morphdom](https://github.com/patrick-steele-idem/morphdom) (MIT) is included in `vendor/`. Build tools use pypinyin and jieba.
- Fonts: Bricolage Grotesque, Source Sans 3 and Noto Serif SC (SIL Open Font License 1.1; licence texts in `fonts/`), subset and served from this site (built from the Fontsource packages).
