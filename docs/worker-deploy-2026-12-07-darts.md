# Worker deploy, 7 December 2026: darts on (`248eacb`)

Adam gave the go to deploy the **worker only**, with darts on and tennis off. Nothing was pushed or merged, and GitHub Pages is untouched (the web goes live Friday on a separate go).

## Versions

| | Version | Source |
|---|---|---|
| **Old (rollback)** | `1385d4a5-6c55-4389-bf8b-a94334fd23a5` | `release/1.11` (season picks snapshot `8441425`), deployed 2026-12-06 20:58 UTC |
| **Deployed** | `79ee1c7b-7a99-4442-be2d-46f5a0f43038` | `release/1.12` at `248eacb`, 2026-12-07 19:52:48 UTC, message "v1.12 darts on 248eacb (release/1.12)" |
| **Live (100%)** | `ea16ec9f-69d7-4ace-885a-06702c35d966` | the same code plus the `ADMIN_TOKEN` secret, 2026-12-07 19:53:19 UTC |

- **Configuration:** `DARTS_ENABLED = "on"`; `TENNIS_ENABLED` unset (off). Crons are `*/15 * * * *` (football, unchanged) and `*/2 * * * *` (darts only).
- **Bindings:** the same 5 Durable Objects, KV and queue as before. There are no new Durable Object migrations.
- **Tool:** wrangler 4.171.0.

## Before deploying

- **Live version:** `1385d4a5` at 100%, from `8441425`. That commit is in `release/1.12`. `worker/src` only adds code on top of it; its 5 removed lines are account delete and recovery reset moving into the routes that cover every sport.
- **Parity:** the exact build against the live source (`git archive 8441425`), using `scripts/tennis_flag_parity.mjs`.
  - **Flags unset, or "off":** 137 of 137 responses identical, and KV, the queue and APNs identical.
  - **The deploy's configuration (`darts-only`):** 120 of 137 identical. The 17 that differ:
    - **16 are darts routes** (`/sports`, `/darts/*`). 1.9–1.11 apps never call them.
    - **`POST /account/delete`** gains a `darts: {closed, succession}` field next to the unchanged football fields. No app reads that reply.
  - **KV differences** come only from the darts writes in the test world: `dleague:`/`dlink:`/`dtrace:` keys, `member:` rows under darts codes, and `dartsLeagues` on the user record.
- **Live "before" snapshot:** saved at 19:52 (`worker-deploy-2026-12-07-darts/before.json`).

## After deploying

1. **Football is unchanged for 1.9, 1.10 and 1.11 apps.**
   - **What was compared:** 12 reads per app version, 36 in all: `/`, `/health`, `/fixtures`, `/me`, `/picks`, `/notification-prefs`, `/state`, `/join`, `/apple-app-site-association`, an unknown path, `/tennis/slams` and `/stats`.
   - **How:** each read was made as a 1.9 app (no `appVersion`), as 1.10 and as 1.11. Status, length and a SHA-256 of the body were compared with the 19:52 snapshot.
   - **Result:** 36 of 36 identical, both after the deploy (`after.json`) and after the secret (`after2.json`).
   - **Limit:** these use no real player, because the uid the 6 December check used isn't recorded. Run `docs/worker-deploy-2026-12-06/measure.mjs` with `PREM_UID` for the per-league `/state` comparison.
2. **`/sports`** lists Football (⚽, `#420A42` / `#14E77C`) and Darts (🎯 "Darts Oracle", "the Worlds", 11 Dec – 3 Jan, phase `upcoming`).
3. **The first live Wikipedia parse** ran at 20:00:41 UTC, revision 1390144405, with no problems flagged.
   - **Schedule:** 127 matches (64 / 32 / 16 / 8 / 4 / 2 / 1).
   - **Draw:** 120 bracket rows, and all 64 first-round matches have both players.
   - **Snapshot:** 127 matches over 20 days, all `scheduled`. The first is 11 Dec, evening, 19:00.
   - **Timing:** the first darts tick came about 8 minutes after the trigger was registered.
4. **`/admin/darts`:**
   - **The page** loads (200).
   - **The API** returns 200 with the token, and the ordinary 404 with no token or a wrong one.
   - **Propagation:** the page returned 404 for a few seconds right after the secret was set, until the new version reached the edge.
5. **IP:** the public darts replies name no organiser, sponsor or venue. The only outside name is the credit "Draw & results: Wikipedia (CC BY-SA)" linking to `https://www.wikipedia.org`. The page title stays in server config.

**The token:** a 56-character random value, generated in the shell and piped straight into `wrangler secret put ADMIN_TOKEN`. Adam saw it once, in a macOS dialog, and it was put on his clipboard. It was not printed, logged, committed or written to a file. To replace it: `cd worker && npx wrangler secret put ADMIN_TOKEN`.

## Rollback

Cron triggers are not part of a version, and the 1.11 code runs the whole football sweep on **every** cron event. So drop the `*/2` trigger **first**, then roll back:

```
cd worker
# 1. Football's trigger only (darts stops polling; harmless while the new code is still live)
sed -i '' 's|crons = \["\*/15 \* \* \* \*", "\*/2 \* \* \* \*"\]|crons = ["*/15 * * * *"]|' wrangler.toml
npx wrangler triggers deploy
# 2. Back to 1.11
npx wrangler rollback 1385d4a5-6c55-4389-bf8b-a94334fd23a5 --message "roll back darts on"
```

**What a rollback leaves behind:**
- **The darts KV keys** (`dpoll`/`dparse`/`dsnap`/`dlocks`, and any `dleague:` keys) and the `ADMIN_TOKEN` secret can stay: the 1.11 code never reads them.
- **The 1.12 app** then sees `/sports` as a 404 and shows Football alone.

**To switch darts off without rolling back:** set `DARTS_ENABLED` to anything but `"on"` (or remove it) and redeploy this commit. `/sports`, `/darts/*` and `/admin/darts` then return the ordinary 404, and the `*/2` tick does nothing.

## Later the same evening

### `DARTSAPI_KEY` set (Adam's request), 20:34 UTC

- **How it was set:** Adam pasted the dartsapi.com free key into a hidden macOS dialog, which piped it straight into `wrangler secret put DARTSAPI_KEY`. It was never printed, logged or saved.
- **Shape check:** it starts with `da_live_` and is 40 characters long.
- **Version:** the secret produced **`7f43519d-637b-4126-8e34-64abfccf2d65`** (100%), the same code as `ea16ec9f`.
- **Football unchanged:** 36 of 36 live spot checks still identical.
- **Code use:** no live code reads the key yet.

**Rollback** is unchanged. Drop the `*/2` trigger first, then roll back to `1385d4a5`.

### A test account briefly on production, removed (20:22–20:28 UTC)

- **What happened:** a simulator staging script failed to point the app at the local sim server. A `#` in a step selector broke its `sed` command, so one test run talked to production as the made-up uid `simtaff`.
  - The app opened in football and typed "Oche N" into the join-a-league code box.
  - The join failed with "league not found", so no league was touched.
  - The join attempt did create `user:simtaff` and its recovery lookup.
- **Removed:** both keys were deleted through the worker's own `POST /account/delete` (`{"uid":"simtaff"}`). Both now read 404.
- **Prevented:** staging now substitutes with `perl` and refuses to install unless the app points at `127.0.0.1`. The debug helper does nothing unless its API is local.

### Head to head and the Oracle forecast (Adam's go), 21:22 and 21:24 UTC

| | Version | Source |
|---|---|---|
| Before | `7f43519d-637b-4126-8e34-64abfccf2d65` | `248eacb` plus `DARTSAPI_KEY` |
| Deployed | `534b9bc2-7918-48ff-a95e-509bed330883` | `5942d07`, 21:22 UTC |
| **Live** | **`4e391174-1e65-41bc-8e3a-5022ec08dbc0`** | `6fb051c`, 21:24 UTC: reads the head-to-head `average` field exactly, as checked against the live answer |

- **What it adds:** the darts day view gains `h2h` and `forecast` (with `basis`) on unplayed matches. Nothing else changes.
- **Forecast inputs, in order:**
  1. each player's average in their previous Worlds match, from Wikipedia's Schedule;
  2. the averages across their meetings, from dartsapi's head-to-head;
  3. neither: head to head only.
- **dartsapi calls:** made from the `*/2` tick only, while `DARTSAPI_KEY` is set.
  - At most 12 a tick and 400 a UTC day, under the free key's 60/min and 500/day.
  - A pair is refreshed at most daily, a player id at most weekly.
  - A 429 ends the tick; a 402 stops all calls for that day.
  - Everything is cached in `dstats:v1:<ev>:<year>`. One raw answer is kept for a week (`dapi:sample:h2h`) to check its shape.
- **Parity on the exact build**, against the live 1.11 source:
  - flags off: 137 of 137 identical;
  - darts on: the same 17 darts-only differences as before, and KV differences only in darts keys.
- **Football:** 36 of 36 live spot checks identical after each deploy (`before-stats.json`, `after-stats.json`, `after-stats2.json`).
- **First live fetch, 21:23 UTC:** 8 players found, 4 head-to-heads read, 12 calls.
  - The answer's real shape is `data.players[]` with `wins` and `average`, plus `meetings` and `matches`.
  - A read-only run of `enrichDay` over live KV gave:
    - Hopp v Ritchie: 79% · 3–0 ("Based on averages in their meetings");
    - Littler v Kist: 88% · 3–0;
    - two first meetings: head to head only, forecast hidden.
- **Rollback:** unchanged. Drop the `*/2` trigger, then `npx wrangler rollback 1385d4a5-6c55-4389-bf8b-a94334fd23a5`. To go back only to darts without stats, roll back to `7f43519d-637b-4126-8e34-64abfccf2d65` (keep the trigger). The `dstats:` and `dapi:` keys can stay.

## 8 December 2026: matches a day 4 / 6 / 8 (Adam's go), 05:14 UTC

| | Version | Source |
|---|---|---|
| Before | `4e391174-1e65-41bc-8e3a-5022ec08dbc0` | `6fb051c` |
| **Live** | **`88c439ee-495e-4492-900b-dcae33d8d19f`** | `85f06c7` (the `24fc139` server change, plus comment-only wording) |

- **What it changes:** darts leagues accept 8 matches a day. Publishing still requires exactly the league's number of matches, and a day with that many matches or fewer fills itself. `/darts/event` now lists `perDayChoices` `[4,6,8]`, where before it listed `[4,6]`. Nothing else changes.
- **Parity on the exact build**, against the live 1.11 source:
  - flags off: 137 of 137 identical, with KV, the queue and APNs identical;
  - darts on: the same 17 darts-only differences as before.
- **Football:** a fresh before-snapshot was taken at 05:13. Afterwards, 36 of 36 reads were identical across 1.9, 1.10 and 1.11 (`before-perday.json`, `after-perday.json`).
- **Darts:** `/sports` returns 200. `/darts/event` and `/darts/me` both answer normally, and the read wrote no user record. `/admin/darts` without the token still returns 404.
- **Rollback:**
  - **Undo this change only:** `npx wrangler rollback 4e391174-1e65-41bc-8e3a-5022ec08dbc0` (keep the trigger). A league already set to 8 would then fail validation on publish until it is changed back to 4 or 6.
  - **Undo everything to 1.11:** as above, drop the `*/2` trigger first, then roll back to `1385d4a5`.

## 8 December 2026: Tennis placeholder on Home (Adam's go), 05:21 UTC

| | Version | Source |
|---|---|---|
| Before | `88c439ee-495e-4492-900b-dcae33d8d19f` | `85f06c7` |
| **Live** | **`d1394cb7-e44d-4f46-84a6-4c08f7d00c7f`** | `23dc2cc`, with new config `TENNIS_HOME = "soon"` |

- **What it changes:** `/sports` adds a third card after Darts: `{id:"tennis", name:"Tennis", emoji:"🎾", title:"Tennis Oracle", event:{name:"Oz", first:"2027-01-17", last:"2027-01-31", phase:"soon"}, skin: Oz colours}`.
  - The card drops off after 31 January.
  - `TENNIS_ENABLED` stays off, so every `/tennis/*` route still gives the ordinary 404 (checked on `/tennis/slams` and `/tennis/me`).
  - The card text names no organiser, event, sponsor or venue.
- **Parity on the exact build**, against the live 1.11 source:
  - flags off: 137 of 137 identical, with KV, the queue and APNs identical;
  - darts on (`darts-only`) and darts on plus `TENNIS_HOME` (`darts-tennis-home`): the same 17 darts-only differences.
- **Football:** a fresh before-snapshot was taken just before the deploy. Afterwards, 36 of 36 reads were identical across 1.9, 1.10 and 1.11 (`before-tennis.json`, `after-tennis.json`).
- **Darts unchanged:** `/darts/event`, `/darts/me`, an unknown `/darts/league/…` and `/admin/darts` were byte-identical before and after. Only `/sports` changed, as intended (`darts-reads.mjs`, `darts-before-tennis.json`, `darts-after-tennis.json`).
- **Rollback:**
  - **Remove the card only:** delete `TENNIS_HOME` from `wrangler.toml` and redeploy, or run `npx wrangler rollback 88c439ee-495e-4492-900b-dcae33d8d19f` (keep the trigger). The app then shows no Tennis card.
  - **Undo everything to 1.11:** as above, drop the `*/2` trigger first, then roll back to `1385d4a5`.

## 8 December 2026: darts items 15, 18 and 19 (Adam's go), 13:25 UTC

| | Version | Source |
|---|---|---|
| Before | `d1394cb7-e44d-4f46-84a6-4c08f7d00c7f` | `23dc2cc` |
| **Live** | **`4959c3c2-f78c-44ef-8344-f43f7727a446`** | `d5534c1` |

### What changes

**18 · Matches a day: the setting is gone.**
- Every match of a day counts by default.
- Before the cut-off, the admin may cut the day down to anywhere from 1 match to all of them, and can change that until the day's first lock. This is football's "Set the games".
- A day nobody set publishes in full at the cut-off. Before that, nothing publishes on its own.
- `perDay` from builds 61–63 is accepted and ignored.
  - Those builds still receive `perDay: 8`, so their league rows read "8 a day".
  - With `mode: "all"` on every day, they show no 4 / 6 picker.
- `/darts/event` no longer lists `perDayChoices`.

**15 · Day numbers.** `dayNumber`, counting days of play only (Day 1 = 11 Dec, Day 20 = 3 Jan), is added to the league summary, the day view, the day options and the table. The summary days also carry `count`.

**19 · Settling.**
- A result where the Schedule and the Draw agree counts provisionally at once (`provisional: true`), and becomes final after 5 unchanged minutes (was 10).
- On the Schedule-only path, a result is provisional at once and final after 15 minutes (was 30), logged as `darts.settle.schedule_only`.
- A provisional score that changes or disappears is logged as `darts.settle.revised`. The day then re-settles, or un-settles if a result has gone.
- The day's podium, the `day_settled` event and the champion wait until all of the day's results are final.
- An operator override still wins.

### Checks

- **Parity on the exact build**, against the live 1.11 source:
  - flags off: 137 of 137 identical, with KV, the queue and APNs identical;
  - darts on plus `TENNIS_HOME`: the same 17 darts-only differences as before.
- **Football:** a fresh before-snapshot (`before-b64.json`) was compared with `after-b64.json`: 36 of 36 identical across 1.9, 1.10 and 1.11.
- **Darts reads:**
  - `/darts/me`, an unknown `/darts/league/…`, `/admin/darts` and `/sports` are byte-identical before and after.
  - `/darts/event` changed only by dropping `perDayChoices` (`darts-before-b64.json`, `darts-after-b64.json`).

### Rollback

- **Darts before these changes:** `npx wrangler rollback d1394cb7-e44d-4f46-84a6-4c08f7d00c7f` (keep the trigger).
  - A day an admin cut down stays as published.
  - A league created after this deploy has `perDay: 8`, so it plays 8 a day on the old rules.
- **Back to 1.11:** as above, drop the `*/2` trigger first, then roll back to `1385d4a5`.

## 8 December 2026: darts days Option A, plus 22 and 23 (Adam's go), 15:35 UTC

| | Version | Source |
|---|---|---|
| Before | `4959c3c2-f78c-44ef-8344-f43f7727a446` | `d5534c1` |
| **Live** | **`03c9c14d-37dc-4c97-b18f-168d0b142879`** | `f0dbe07` |

### What changes

**Option A (Adam's decision, 15:30).**
- A day opens for picks with all of its matches as soon as its draw is known. The admin doesn't need to do anything.
- The admin may untick or re-tick matches until the cut-off. Picks on a match that is removed are dropped. After the cut-off the day's selection stands.
- There is no "Oracle" event.
- Existing leagues keep their open days and their picks.
- **Rolled back from item 21:** the server change that hid automatic days until the cut-off. It was never deployed.

**The admin's edit window ends at the cut-off** (it used to run to the first lock). Both the app's button and the server's publish route enforce this.

**22 and 23:** these are app fixes. The server work they needed is the cut-off window above.

### Checks

- **Parity:** flags off, 137 of 137 identical. Darts on plus `TENNIS_HOME`, the same 17 darts-only differences.
- **Football:** 36 of 36 identical across 1.9, 1.10 and 1.11 (`before-optA.json`, `after-optA.json`).
- **Darts reads:** `/darts/event`, `/darts/me`, an unknown league, `/admin/darts` and `/sports` are all byte-identical before and after.
- **Review League (WK4EDQ):** unchanged. Day 1 is still the admin's 4 matches.

### Rollback

- **To the previous darts:** `npx wrangler rollback 4959c3c2-f78c-44ef-8344-f43f7727a446` (keep the trigger).
- **To 1.11:** drop the `*/2` trigger first, then roll back to `1385d4a5`.

## 8 December 2026: darts 25, Who's in (Adam's go)

| | Version | Source |
|---|---|---|
| Before | `03c9c14d-37dc-4c97-b18f-168d0b142879` | `f0dbe07` |
| **Live** | **`0cc26479-d39a-4fd7-bb7a-df8d464e1a71`** | `43b208d` |

### What changes

- **25:** before a match locks, the darts day view lists who has picked it (`mates[matchId].picked`, uids only), never what they picked. After the lock, picks are shown as before.
- Football is not touched.

### Checks

- **Parity:** flags off, 137 of 137 identical. Darts on plus `TENNIS_HOME`, the same 17 darts-only differences.
- **Football:** 36 of 36 identical across 1.9, 1.10 and 1.11 (`before-b66.json`, `after-b66.json`).
- **Darts reads:** `/darts/event`, `/darts/me`, an unknown league, `/admin/darts` and `/sports` are all byte-identical before and after.
- Worker tests: 1,058 of 1,058.

### Rollback

- **To the previous darts:** `npx wrangler rollback 03c9c14d-37dc-4c97-b18f-168d0b142879` (keep the trigger). Builds with 25 then show only your own pick under "Picked".
- **To 1.11:** drop the `*/2` trigger first, then roll back to `1385d4a5`.

## 9 December 2026: darts reads in parallel, for build 68 (Adam's go)

| | Version | Source |
|---|---|---|
| Before | `0cc26479-d39a-4fd7-bb7a-df8d464e1a71` | `43b208d` |
| **Live** | **`fc20f3cc-4dc6-4eb6-8cb5-28334667a061`** | `release/1.12.1`, build 68 |

### What changes

The darts engine's reads now go out together instead of one after another. Every answer is the same, in the same order.
- **League summary:** each day's selection and settled flag were read one by one (about 40 reads in sequence). They are now read all at once, and the event data and the roster are read together.
- **`/darts/me`:** every league at once, and the "Add darts" football leagues at once.
- **Tables:** the settled days are read at once, and the event data and roster together.
- **Day view:** the roster is read alongside the picks.
- **Every league route:** the league record and the membership check are read together. A missing league is still a 404 first.

Head-to-head and the forecast were already cached: the day view only reads them from KV, and dartsapi is called only from the cron.

### Checks

- **Darts responses, byte for byte:** `scripts/perf/darts_engine_parity.mjs` replays last year's Worlds through the new and the previous worker. 58 darts responses are identical: summaries, `/me`, 12 day views and tables at two points in the event, a 403 and a 404.
- **Parity against 1.11:** flags off, 137 of 137 identical. Darts on plus `TENNIS_HOME`, the same 17 darts-only differences.
- **Football live:** 60 of 60 reads identical for 1.9, 1.10, 1.11, 1.12.0 and 1.12.1 (`spot112.mjs`, `before-b68.json` / `after-b68.json`).
- **Darts public reads:** identical before and after.
- **Worker tests:** 1,059 of 1,059.

### Timings, production, from this machine (ms)

Read-only, as one real account (`PO_UID=… scripts/perf/darts_reads.mjs`). Its three darts leagues are shown as A, B and C. "Warm" is the median of 5 runs.

| Read | Cold before | Warm before | Cold after | Warm after |
|---|---|---|---|---|
| me | 1171 | 267 | 688 | 188 |
| event | 32 | 53 | 91 | 59 |
| league A | 1770 | 352 | 460 | 234 |
| day A:1 | 199 | 155 | 214 | 159 |
| table A:1 | 261 | 249 | 174 | 174 |
| table A:latest | 268 | 249 | 178 | 201 |
| league B | 1658 | 372 | 548 | 226 |
| day B:1 | 140 | 154 | 142 | 190 |
| table B:1 | 226 | 263 | 178 | 192 |
| table B:latest | 280 | 265 | 168 | 192 |
| league C | 1968 | 364 | 368 | 270 |
| day C:1 | 142 | 137 | 167 | 123 |
| table C:1 | 223 | 226 | 280 | 198 |
| table C:latest | 213 | 221 | 192 | 196 |

### Rollback

- **To the previous darts:** `npx wrangler rollback 0cc26479-d39a-4fd7-bb7a-df8d464e1a71` (keep the trigger).
- **To 1.11:** drop the `*/2` trigger first, then roll back to `1385d4a5`.
