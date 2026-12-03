# Build 46 report (items 29, 30, 31 and 32)

Branch `release/1.10`. Spec: `docs/build46_items.md` (items 29–31) and item 32 from `docs/build47_items.md`, folded into build 46 as asked. All four are appended verbatim to `docs/build41_spec.md` under "Build 46 additions", committed first (`f90cf23`, `702ab0d`).

**Upload: done at 20:12 on 3 December.** 1.10.0 (46) went to App Store Connect with "TestFlight Internal Only" off. Xcode reported "Upload succeeded" and the export finished with exit 0; Xcode's sign-in held.

The archive is at `~/Library/Developer/Xcode/Archives/2026-12-03/PremOracle-1.10.0-46.xcarchive`.

**Not done:** nothing was pushed, merged, deployed, submitted or released. The worker is unchanged (no file under `worker/` was touched). The season tie fix (`a517843`) is still undeployed. There is no separate build 47.

## Commits

| Commit | What |
|---|---|
| `f90cf23` | docs: build 46 additions, items 29–31 |
| `a61175f` | items 29, 30, 31 |
| `702ab0d` | docs: build 46 additions, item 32 |
| `aa67a23` | item 32, plus the production timing script |
| `6779e6e` | item 32: a Retry during a running retry is queued; sim network switch; card renderer; screenshots |
| `795fa37` | build(ios): freeze v1.10.0 (46); cache tags `20261203e`; production native sync |
| (this) | docs: build 46 report |

## 32 · "Couldn't refresh." blank League screen (PRIORITY)

### The cause

Two things combined.

1. **Build 44 cut every read off at 4 seconds** (`API_TIMEOUT_MS = 4000`). Production season reads take 3.2–5.7 seconds from here (table below), so on a phone a timeout is likely.
2. **A timeout threw away the saved copy.** In `loadLeagueState`, the phone's saved copy of the league was kept only when the phone was *offline*. A timeout isn't offline, so it set `leagueState = { error: "Couldn't refresh." }`, and the League tab drew that error in place of everything. That is exactly the screen you saw: the error card plus "Manage leagues", with no table and no Retry.

Results had two more dead ends:
- If its week failed with nothing saved, it said "No results yet in …", which was wrong.
- A failed week was never asked for again in that session.

### The fix

**1 · A screen is never replaced by the error.**
- When a League or Results refresh fails and the phone has a saved copy, the saved copy stays on screen with one small line above it, "Couldn't refresh · Retry" (`11`).
- Both were already saved on the phone; the failure path just ignored them:
  - League (table, this week, season, cabinet) comes from the saved season and round state.
  - Results comes from the saved rounds per league.
- Offline, the offline bar says it instead, so the message never appears twice.

**2 · Timeouts.**
- 4s applies only to a **background refresh**: League's season read, a round, `/picks` or `/reveal-slot`, when their saved copy is already on screen.
- When nothing is on screen (first load, a league switch with nothing saved, a fresh launch), a read gets **15s, then one more try**, with the skeleton or loading state meanwhile (`09`, `10`).
- My Picks' own backstop now waits for both tries (32s), not 15.

**3 · Nothing saved and still failing: a real Retry state.**
- League shows "Couldn't load {league}", a line saying it will try again, and a 44px **Retry** button (`12` → `13`).
- Results, the podium and the week table say the same, with Retry.
- It also **retries by itself** when the app comes back to the foreground or the network returns.
- A Retry asked for while one is already running is queued, not dropped. I hit that once on the Simulator, so it has its own test.

**4 · Every other screen checked:**

| Screen | Before | Now |
|---|---|---|
| League | error replaced the screen | saved copy plus line, or the Retry state |
| Results | "No results yet" on failure; never retried | saved copy plus line, or the Retry state |
| Podium (Week complete) | "isn't complete yet" on failure | the Retry state |
| Week table (League board) | "isn't on this phone yet … back online", even when online | "Couldn't load this table · Retry" |
| My Picks | already had "Couldn't load your picks · Try again" | unchanged, plus the foreground/online retry and the longer backstop |
| Mates' picks | build 44 line | unchanged; its read is 4s only when the kept answer is on screen |
| Who's in, Profile, admin "Week N is live" | read from the league's state | inherit the League fix; no read of their own to fail |

### Production read times (item 32 · 4)

These are read-only GETs against production from this Mac, 6 runs each, at 19:36 UTC on 3 December, with your uid and every league from your `/me`. Nothing was written. The script is `scripts/perf/prod_reads.mjs`.

| Read | min | median | p90 / max | size |
|---|---|---|---|---|
| `/me` | 0.07 s | 0.15 s | 0.28 s | 0.2 KB |
| `/picks` | 2.53 s | **3.54 s** | 3.96 s | 19 KB |
| `/state` season · Burtons Premier | 3.69 s | **4.20 s** | 4.95 s | 37 KB |
| `/state` season · BVW Premier | 3.90 s | **4.44 s** | 5.53 s | 27 KB |
| `/state` season · Barasti Prem | 3.70 s | **4.39 s** | 4.71 s | 17 KB |
| `/state` season · Massive Prem | 3.58 s | **5.04 s** | 5.68 s | 51 KB |
| `/state` season · Dob3 Conf. | 3.16 s | **3.65 s** | 3.76 s | 34 KB |
| `/state` season · Sports Media Prem | 3.81 s | **4.75 s** | 5.20 s | 25 KB |
| `/state` round (each of the 6 leagues) | 0.26 s | 0.28–0.46 s | ≤ 0.64 s | 4–6 KB |
| `/reveal-slot` | 2.66 s | **3.50 s** | **8.80 s** | 1 KB |

On a phone network each figure is higher. With build 44's 4-second limit, the season read for Massive Prem was cut off more often than not, which matches "quite a bit".

**Not measured:** your phone's own numbers. I didn't sign a device into production.

### The worker (not changed; your call)

Three reads are regularly over 2 seconds. I read the code to see why, but changed nothing.

1. **Season `/state` (3.2–5.7 s).**
   - **Why:** every season read rebuilds the whole season. It reads one KV key per fixture in the league's competitions (`allPicks(env, matchList…)`), and then the slates. Round reads take 0.3 seconds because a settled week is served from its cached record (`roundCacheKey`, with a fingerprint).
   - **Fix:** give the season the same treatment. Write a season snapshot when a week settles or a pick or slate changes, then serve it with one KV read. One combined launch endpoint (`/me` plus active-league season plus round) would also save the round trips.
2. **`/picks` (2.5–4.0 s).**
   - **Why:** it scans one `picks:{fixture}` key per fixture of every competition the player plays (380 for the Premier League) to find one player's picks.
   - **Fix:** keep a per-player picks index, written when a pick is saved, and answer from that one key.
3. **`/reveal-slot` (2.7–8.8 s).** As in build 44's report: answer from a KV snapshot written when the slot seals, instead of waking the reveal Durable Object on every read.

The app is now safe whatever you decide. With a saved copy it shows it at once and refreshes behind; with none it waits up to 15 seconds and tries again.

## 29 · Who's in nudge: circles on one line, bigger circles on the card

**Preview:** "(CHE) v (LIV)" is one group that never wraps (`white-space: nowrap`). When it doesn't fit at the end of a line, the whole group moves down. The SE shot (`02`) shows exactly that.

**Card:**
- **Size:** 1080×1350 (4:5).
- **Circles:** about 180px each (the live badge's colours, ring and 46px code), centred on their own row with a "v".
- **Under them, all centred:**
  - the countdown pill;
  - "N of M picked" with the bar;
  - "NOT YET · N" and the chips in a white box, each row centred;
  - the footer, centred.
- **Spacing:** sections spread evenly, with no empty bands.
- **Big leagues:** the chips shrink, then end in "+N more", as before.

**Your case:** CHE v LIV, "Locks Sat 12:30", 6 not yet, on iPhone 17 (`01`) and SE (`02`). The card for 6 comes from the device (`04`); the cards for 1, 6 and 15 are in `14`.

## 30 · Result card (item 15's renderer, used by both result shares)

- **Shape:** 1080×1350 (4:5).
- **Header:** keeps "MWN · FT". The circles are bigger (120px), either side of a centred score, with the summary on its own line under them.
- **Rows** grow to fill the card. 7 players fill it to the footer (`15`, and the 11-player card from the device in `08`). Big leagues shrink their rows, with two columns past 16.
- **Item 15's own share** (opened played match) now sends the Results sheet's words, so both shares match: "LEE 3-0 COV · 6 of 11 got it. Next one's CHE v LIV on Sat at 12:30 👀 {link}".

## 31 · Results mates' sheet: Share pill in the header

- **Score row:** (HOME) score (AWAY) [FT], then a green "⇧ Share" pill on the right: 32px, padding 0 13px, 999px radius, #14E77C with a 2px #0B8A4B edge, #0B3D22 text at 13.5px 900, aria-label "Share this result". It opens the same share as item 28.
- **Summary line:** "6 of 11 got the result" on the left, "PICKS & POINTS" right-aligned (10px, 900, .12em, #0B8A4B), just above the list.
- **Bottom button:** removed, and the list takes the space. On iPhone 17, all 11 of Massive Prem show without scrolling (`05`). On the SE the list scrolls inside the sheet (`06`).
- **Before a result:** no pill (tested).

**Keep:** the build 45 fix to the 1.9-era "Your results" line stays (no "🎯 0 exact scores"). Thank you for accepting the exception.

## Tests

| Suite | Before | After |
|---|---|---|
| Client | 1004 | **1020** pass (+7 `test/build46.test.mjs`, +9 `test/build46_load.test.mjs`) |
| Worker | 955 | **955** pass (no worker file touched) |
| Python | 274 | **274** OK |

**New tests for 32:**
- the timeout split (4s background, 15s plus one retry for a first load);
- 6s and 10s first-load reads still render the table, and the screen is never only the error meanwhile;
- a failed refresh keeps the saved table with the line, and Retry fetches again;
- nothing saved shows the Retry state, and Retry works;
- the automatic retry on foreground and on `online`;
- Results offers Retry, never "No results yet";
- a Retry during a running retry is queued.

**Fault checks:**
- with the saved copy not kept on failure, the saved-table test fails;
- with the queue off, the queue test fails.

**New tests for 29–31:**
- the preview's one-line group;
- the 4:5 nudge card's size, 180px circles, 46px codes, centring and order, and 1, 6 and 15 not-yet players fitting evenly;
- the 4:5 result card's header, bigger circles and "MW14 · FT";
- rows filling the card, and two columns past 16;
- both shares sending the same words;
- the sheet's pill, the summary line and no bottom button (replaces build 45's item 28 test).

**Older tests updated on purpose:**
- **Lift lists** (`build41_h1`, `build45`, `matchday`, `build44`) gained the new constants and stubs.
- **`calm_launch_and_outcome`** now pins the 32s backstop.
- **`build41_h1`:** item 15's share sends the new words.
- **`test_app.py`:** one assertion now matches the call's prefix, since it gained an argument.

**Worker suite, no worker file touched:** the worker's suite also lifts client code out of `app.js` by its exact text. I kept `function fetchState(path)` and its single `api(path)` call literally as they were, and guarded the new sets with `typeof`. Its 955 pass unchanged.

**Harness:** `net.status(href)` makes a read fail as a server error would.

**Simulator:**
- **New stage:** `scripts/sim/scenario.mjs` gained `adam46`, with Massive Prem (11 players), LEE 3-0 COV and CHE v LIV at Sat 12:30.
- **Network switch:** the sim server gained `/__net?season=ok|fail|slow`.
- **Card renderer:** `scripts/sim/render_cards.mjs` draws the cards from `app.js`'s own functions in headless Chrome.

## Release checks

- **Toolchain:** Xcode 27.2, iOS 27.2 SDK.
- **Archive:** 1.10.0 / 46, `ITSAppUsesNonExemptEncryption` false, `APP_BUILD` `20261203e`, production API.
- **Web files:** byte-identical to the repo. `native/www` matches too.
- **Upload:** succeeded at 20:12, App Store Connect, not Internal Only.

## Screenshots (`docs/build46/`)

| File | Shows |
|---|---|
| `01-iphone17-whos-in-che-liv.png` | iPhone 17, Massive Prem: CHE v LIV, "Locks Sat 12:30", 6 not yet; circles on one line |
| `02-se-whos-in-che-liv.png` | iPhone SE: the "(CHE) v (LIV)" group moves to the next line whole |
| `03-nudge-share-sheet.png` | The share sheet with the 4:5 card |
| `04-nudge-card-6-device.png` | The nudge card the Simulator generated (1080×1350) |
| `05-iphone17-results-sheet-lee-cov-11.png` | iPhone 17: LEE 3-0 COV, "⇧ Share" on the score row, PICKS & POINTS on the summary line, all 11 rows without scrolling |
| `06-se-results-sheet-lee-cov-11.png` | iPhone SE: the same sheet; the list scrolls inside it |
| `07-result-share-sheet.png` | The share sheet from the pill |
| `08-result-card-11-device.png` | The result card the Simulator generated, 11 players, 4:5 |
| `09-league-slow-first-load-skeleton.png` | Fresh install, a 12s season read: the skeleton at about 3s, no error |
| `10-league-slow-first-load-arrived.png` | The League table after that 12s read |
| `11-league-saved-copy-refresh-failed.png` | Season reads failing, saved copy: the table stays, with "Couldn't refresh · Retry" |
| `12-league-nothing-saved-retry-state.png` | Fresh install, season reads failing: "Couldn't load …" with Retry |
| `13-league-after-retry.png` | After Retry, with the server back: the table |
| `14-nudge-card-1.png`, `-6`, `-15` | Nudge cards for 1, 6 and 15 not-yet players (app.js's own drawing code, rendered in Chrome) |
| `15-result-card-7.png`, `-11` | Result cards for 7 and 11 players (the same way) |

**Simulator notes:**
- In `10` and `13`, "Taff" appears more than once. Each fresh install is a new sim player, and the sim enrols every new player as "Taff".
- In `12`, the league shows by its code because a fresh install has never learned its name. On your phone it reads "Couldn't load Massive Prem".
