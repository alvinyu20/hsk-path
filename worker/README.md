# Friends board server (Cloudflare Worker + D1)

A tiny server so you and your friends can see each other's study totals. It is **optional**: until you put its address in `config.js`, the Friends tab stays hidden and the site works exactly as before.

**What it stores** (per person): a first name, a few totals shown to the group (minutes studied each of the last 7 days, streak, words in memory, level, exam passes), and a private copy of that person's own study progress (words, exam passes, minutes) plus their own settings and notes (listening level, what the AI chat remembers about them, chat preferences, and API keys only if that person switches key sharing on), so every device of the same person shows the same thing. Friends can see only the totals, never the progress copy. You, as the owner, could read it in the database console, so only invite people you trust. The server throws away anything it does not recognise in the totals.

**How people get in, without accounts or passwords:** joining is open: you send each friend the plain site address, they type their first name, done. The app keeps a secret key on their device (the server stores only a hash of it). To use a second device, they copy "their link" from the Friends screen and open it there.

**Cost:** free. Cloudflare's free plan (no credit card needed) is far above what 5 friends use: about 500 requests a day against a limit of 100,000.

## Set it up in the Cloudflare dashboard (no terminal)

Menu names change now and then; look for the closest match.

1. Make a free account at <https://dash.cloudflare.com>.
2. **Workers & Pages → Create → Start with Hello World**. Name it `shanlu-friends` and deploy. Then **Edit code**, delete everything there, paste the whole of [`worker.js`](worker.js), and **Deploy**.
3. **Storage & Databases → D1 → Create database**, name `shanlu-friends`. (The tables are created automatically the first time the server runs.)
4. Open your Worker → **Settings → Bindings → Add → D1 database**. The variable name must be exactly `DB`. Pick `shanlu-friends`.
5. Same Settings page → **Variables and Secrets**. Add these (type **Secret** for `ADMIN_KEY`). Do **not** add `INVITE_CODE`: joining is open, so anyone who opens the site can join with a first name:

   | Name | Value |
   |---|---|
   | `ADMIN_KEY` | a long random string (32+ characters) |
   | `GROUP_NAME` | what the group is called, for example `Shanlu crew` |
   | `ALLOWED_ORIGINS` | `https://alvinyu20.github.io` (the site's address, no slash at the end, no path) |
   | `MAX_MEMBERS` | optional; default is 12. Raise it (for example `40`) if more people will join |

   Deploy again after changing variables.
6. Open `https://<your-worker>.<your-subdomain>.workers.dev/api/health` in a browser. You should see `{"ok":true}`.
7. Put that address (without `/api/health`) in [`config.js`](../config.js):

   ```js
   window.SHANLU_FRIENDS_URL = 'https://shanlu-friends.your-subdomain.workers.dev';
   ```

   Commit and push. After the site updates, the Friends tab appears.
8. Send each friend the plain site address, `https://alvinyu20.github.io/hsk-path/`. On their first visit they are asked for a first name and whether to join the study group (or they can join later from Friends). There are no invite links any more.

## Shared AI for the group (optional)

With one Alibaba key kept on this Worker, everyone in the group can use the AI features (Mingming chat, grammar and meaning answer checking, the voice recogniser and Mingming's voice) **without a key of their own**. The app sends each request to the Worker, the Worker adds the key, counts the call and passes Alibaba's answer back. The key never reaches anybody's browser. Without it nothing changes: the AI stays "bring your own key". Claude (Anthropic) is not shared: it is only used with a person's own key.

**Turn it on:** in the Worker's Settings, Variables and Secrets, add a **secret** `ALI_KEY` (a Model Studio key from the Singapore region; the same kind you paste in the app's Settings). If your key needs a workspace ID, add a text variable `ALI_WS`. Then paste the new `worker.js` into the Worker and Deploy (the two new tables are made on their own). Friends see "Your study group's shared AI is on" in Settings, with how much of today's allowance they have used.

**The allowance:** one number per person per day, counted across all the AI features together. A chat message, an answer check, a voice recording and a spoken line are one call each (a spoken line that was made before and kept on the device is not asked for again). The default is **200 a day**; change it with the text variable `AI_DAILY_LIMIT` (`0` switches the shared AI off). A second number protects your Alibaba bill: `AI_GLOBAL_DAILY_LIMIT` (default 1000) is the most the whole group can use in a day. The day ends at midnight in `AI_TIMEZONE` (default `America/Los_Angeles`). A call that Alibaba could not answer is not counted. The Worker only passes on the two chat models `qwen-flash` and `qwen-plus`, the Qwen3-ASR model and the Qwen3-TTS model, caps the answer length and refuses anything else.

**Watching the usage:** in a terminal, `curl -H "X-Admin-Key: YOUR_ADMIN_KEY" https://YOUR-WORKER.workers.dev/api/admin/ai` shows today's calls per person and per feature, and the totals for the last 7 days (to see whether 200 fits). To switch one person off: `curl -X POST -H "X-Admin-Key: ..." https://YOUR-WORKER.workers.dev/api/admin/ai/PERSON_ID` (ids are in `/api/admin/members`); `-X DELETE` switches them back on.

**Worth knowing:** joining the group is open (a first name is enough), so anyone who finds the site's address can join and get an allowance. The group-wide limit above is what caps the cost, and the app's own free-quota setting in Model Studio is a second safety net. If that worries you, setting `INVITE_CODE` closes the group to new people (the app's join form is then refused until you remove it again).

## "Ask about this": shared answers and the report queue

The app's **Ask** button (top bar) and the **Why? Ask the AI** link under a wrong answer open a sheet where you ask the AI about what is on your screen. With this Worker:

- **Shared answers.** The first question someone asks about a screen (say "Why was my answer wrong?" after picking 您 for 再见) is kept, and the next person in the group with the same mistake and question gets that answer straight away, with no AI call. An answer someone marks "This answer seems wrong" is not handed out again.
- **The report queue.** When the AI thinks a card itself is wrong it is queued on its own; a learner can also queue "Something wrong with this card?" with a note, or "This answer seems wrong". Each person can send 40 reports a day.
- **Getting the reports:** the **AI reports** workflow (Actions tab; it also runs every Monday) turns the open reports into a review pack in `review/ai-reports/`, sends it to DeepSeek (reply in `review/ai-reports/replies/`, 22 Dec), and marks them sent. Reports include "I think mine's right" (why `right`: a typed answer marked wrong; `q` = what was typed, `a` = the site's answer). It needs the repo secret **`SHANLU_ADMIN_KEY`** = this Worker's `ADMIN_KEY` (GitHub: Settings → Secrets and variables → Actions). Or look yourself: `curl -H "X-Admin-Key: YOUR_ADMIN_KEY" https://YOUR-WORKER.workers.dev/api/admin/reports` (add `?status=all` for the sent ones too), and `/api/admin/ask` lists the shared answers.

Nothing to set up beyond pasting the new `worker.js` (the two tables are made on their own). "Ask" calls through the shared AI count against the same daily allowance as the other AI features; reading a shared answer and sending a report do not. Until the new `worker.js` is pasted, the app still works: it skips the shared answers and the queue (reports go to GitHub instead) and its AI calls are counted as chat.

## Streamed AI chat (7 Dec)

The app asks for the AI chat's replies and Mingming's voice with `stream: true`; this Worker then passes Alibaba's answer on as it is made (server-sent events), so her voice starts sooner. Nothing to set up beyond pasting the new `worker.js`. Until it is pasted, the app gets the old one-piece answers and works as before.

## Phone reminders (optional)

Settings > Reminders sends one notification a day, at the hour each person picks, only on days they have not used the app yet. It needs three things:

1. **A key pair.** Either run `node tools/make-vapid-keys.js`, or paste this into the console of any browser tab (F12 > Console) and press Enter:
   ```js
   (async()=>{const k=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']);const j=await crypto.subtle.exportKey('jwk',k.privateKey);const r=new Uint8Array(await crypto.subtle.exportKey('raw',k.publicKey));const b=x=>btoa(String.fromCharCode(...x)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');console.log('VAPID_PUBLIC_KEY '+b(r));console.log('VAPID_PRIVATE_KEY '+j.d)})()
   ```
2. **Two secrets** in the Worker's *Settings > Variables and Secrets*: `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (type Secret). Keep the private one to yourself; if it leaks, make a new pair and everyone switches reminders on again. Optional: `VAPID_SUBJECT` = `mailto:you@example.com` (push services use it to reach you about problems; the site address is used otherwise).
3. **A cron trigger** in *Settings > Triggers > Cron Triggers*: `7 * * * *` (every hour, at 7 minutes past). Each run sends the reminders due in that hour of each person's own time zone.

Paste the new `worker.js` too (it adds the `push_subs` table by itself). On an iPhone, reminders only work in the Home Screen app (Share > Add to Home Screen), iOS 16.4 or later.

## Updating a Worker you already set up

**From GitHub, by itself (22 Dec 2026).** The **worker deploy** workflow runs the Worker tests on every push that changes `worker/` and, if they pass, puts `worker.js` live with [`wrangler.toml`](wrangler.toml) (the database, `keep_vars` so the dashboard's variables stay, no cron or routes so the reminder schedule and the workers.dev address stay; secrets are never touched). Afterwards it asks `/api/health` which commit is live (`v`) and fails if it is not the new one. One-time setup, two repo secrets (GitHub: Settings → Secrets and variables → Actions):
- **`CLOUDFLARE_API_TOKEN`**: Cloudflare dashboard → My Profile → API Tokens → Create Token → template **Edit Cloudflare Workers** → for your account (and All zones, or none) → Create. Copy it straight into the GitHub secret.
- **`CLOUDFLARE_ACCOUNT_ID`**: the Account ID on the right of the Workers & Pages overview page.
Then run **worker deploy** once from the Actions tab. Until the secrets are there, the job says so and nothing changes.

**Keys must be of type Secret, not Text** (Settings → Variables and Secrets): `ALI_KEY`, `ADMIN_KEY`, `INVITE_CODE`, `VAPID_PRIVATE_KEY`. A Text variable is readable by anyone who can see the Worker's settings, and wrangler prints Text variables in its deploy output (22 Dec 2026: the first GitHub deploy put three of them in the public Actions log; they were replaced). The workflow now hides wrangler's output, but keep keys as secrets anyway. Plain settings (`GROUP_NAME`, `ALLOWED_ORIGINS`, `MAX_MEMBERS`, `VAPID_PUBLIC_KEY`) can stay Text.

**By hand:** paste the whole new file over the old one (**Edit code**) and **Deploy**. Nothing else changes: the variables, the database and everyone's links stay.

**Moving to open joining (the site's join form no longer asks for an invite code):** after pasting the new `worker.js`, delete the `INVITE_CODE` secret (Settings → Variables and Secrets). While `INVITE_CODE` is still set, the site's join form is refused with "closed to new people". Open joining is limited to 20 joins an hour per network address and 200 an hour for the whole server, and the group stops at `MAX_MEMBERS`.

Earlier versions added:

- **Single-use invite codes** (only used if you set `INVITE_CODE` to close the group). `curl -X POST -H "X-Admin-Key: <your ADMIN_KEY>" https://<your-worker>.workers.dev/api/admin/invites` answers `{"code":"ABCD-EFGH-JKLM","valid_days":7}`. Send that person `https://alvinyu20.github.io/hsk-path/#join=ABCD-EFGH-JKLM`. The code works once and for 7 days, so a forwarded or leaked link is useless after the friend has joined. `INVITE_CODE` still works as before (it is the shared code for the whole group); delete it once everyone is in if you only want single-use codes.
- **A brake on guessing.** Wrong codes are limited to 8 an hour per network address and 60 an hour for the whole server (answer `slow_down` / HTTP 429). Joining is also atomic, so many people racing for the last seat cannot go over `MAX_MEMBERS`.
- **Checked saves.** A progress save must be real JSON of the expected shape and not too big (about 400,000 characters plain, or a compressed copy that unpacks to the same). The app adds `?base=<version>` so that if your other device saved in between, the server answers 412 (`conflict`) and the app merges again instead of overwriting.
- **Full answer history (B5).** The app keeps only the newest 800 answers per level; every answer is also sent to `PUT /api/me/revlog` and kept in the `revlog` table (one small row per answer: time, level, word, skill, grade, kind; at most 1,000,000 per person). Read it back with `GET /api/me/revlog?after=<time>`. It is for a review schedule fitted to the person later (D6). The tables are made by the Worker itself; an older Worker answers 404 and the app says so on the Friends page, and sends the answers once the Worker is updated (still within the newest 800).
- **Predictions in the answer history (25 Dec).** Each answer can also carry `p` (the model's recall chance just before it, 0 to 1) and `s` (the stability in days), for the calibration check (`tools/calibration.py`), and the kinds `d` (dictation), `l` (a listening clip understood) and `w` (a Word web game) are accepted. The Worker adds the two columns to an older `revlog` table by itself, and fills `p` and `s` into an answer it already had when the app sends it again. Its upload reply says `v2: true`; until the app sees that, it remembers the first answer it sent (`shanlu-revlog-held`) and sends everything from there again once the new Worker is live. Nothing to set up beyond deploying (or pasting) the new `worker.js`.
- **Compressed saves.** The app sends large progress copies gzip-compressed (`{"v":2,"gz":"..."}`). An older Worker answers 400 to that and the app falls back to the plain form by itself, so updating the site first is safe; update the Worker to get the smaller, faster saves.
- A Cloudflare **rate-limiting rule** (Security → WAF → Rate limiting rules, free plan: 1 rule) in front of the Worker, for example 100 requests per minute per address, is a good extra brake. It is a dashboard setting and is not part of this repository.

**In the app:** Friends → *Test connection* checks that this browser can reach the server and that it still accepts this device. If it says the server may not allow this site, `ALLOWED_ORIGINS` must be exactly the address in the browser's address bar, with no slash and no path (for example `https://alvinyu20.github.io`).

## Day to day

- **Remove someone, or see who is in:** in the dashboard open the D1 database → **Console** and run `SELECT id, name FROM members;` then `DELETE FROM cheers WHERE from_id = '<id>' OR to_id = '<id>'; DELETE FROM progress WHERE member_id = '<id>'; DELETE FROM revlog WHERE member_id = '<id>'; DELETE FROM revlog_n WHERE member_id = '<id>'; DELETE FROM members WHERE id = '<id>';`. (Or call `GET /api/admin/members` and `DELETE /api/admin/members/<id>` with the header `X-Admin-Key: <your ADMIN_KEY>`.) A removed person's device is signed out at its next sync.
- **Stop new people joining:** set `INVITE_CODE` to any long random value (people already in are not affected; the site's join form will then say the group is closed). Delete it again to reopen joining.
- **If someone loses their link:** they can join again from Friends with their name; you can remove their old entry.
- **Free limits:** if a daily limit were ever hit, the Friends tab shows an error until the reset (00:00 UTC). The rest of the app keeps working, because everyone's progress also lives on their own device.

## Set it up with the terminal instead

```sh
cd worker
npm install
npx wrangler login
npx wrangler d1 create shanlu-friends            # copy the database_id it prints into wrangler.toml
npx wrangler secret put ADMIN_KEY
npx wrangler deploy
```

Fill in `wrangler.toml` (copy `wrangler.example.toml`) first.

## Tests

`cd worker && npm install && node test.mjs` runs this exact `worker.js` against a real local D1 database (checks, conflicts, the guessing brake, single-use codes, racing joins). `node tools/smoke-test-friends.js` (from the repo root) clicks through the whole feature in a browser with several friends. All of these also run on every push (see `.github/workflows/ci.yml`).

## Notes on safety

- Joining is open, so the brakes on strangers are the hourly join limits, `MAX_MEMBERS`, and your ability to remove anyone (`ADMIN_KEY`). If a stranger ever joins, remove them and set `INVITE_CODE` to close the group. (If you do set an `INVITE_CODE`, it is checked once, in constant time; make it long and random.)
- A key is 192 random bits and is stored only as a SHA-256 hash. Treat "your link" like a password. It lives after the `#` in the address, which browsers never send to the website host.
- The server only answers requests from the sites listed in `ALLOWED_ORIGINS` (browsers enforce this). Requests need the secret key anyway.
- **Other pages under `alvinyu20.github.io` share this site's browser storage.** Browsers keep saved data per address up to the host name, so any other project page you publish at `alvinyu20.github.io/<something>` runs in the same space as Shanlu and could read the saved progress, API keys and friend key on a device. That is fine while every page there is yours. If you ever host something you do not fully control on that host, first move Shanlu to its own address (a custom domain, or a Cloudflare Pages project) and change `ALLOWED_ORIGINS` to match. Until then, the site's security policy (written into `index.html` by `tools/build-site.js`) keeps Shanlu's own pages from loading code from anywhere else, and API keys can be kept on every device only if you set a passphrase (they are stored encrypted).
- The server has not been tried on Cloudflare itself from the place it was written; it was tested against Cloudflare's own local runtime (workerd) and a local D1 database. Do the first real test with one friend before inviting everyone.
