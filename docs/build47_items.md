# Builds 47 and 48: 1.11.0, Results folded into My Picks

Branch `release/1.11`, made from `v1.10.0` (`60d088e`). Uploaded to App Store Connect at 17:04 GMT on 4 December 2026, with "TestFlight Internal Only" off. Nothing is merged, pushed or deployed, and the worker is unchanged.

| Commit | What |
|---|---|
| `5df07e3` | All the changes below, plus their tests |
| `4a7b1bb` | Freeze: 1.11.0 (47), `APP_VERSION` 1.11.0, cache tags `20261204a`, production native sync |

## Build 48 (follow-up): Share my week's two doors

Uploaded to App Store Connect at 17:35 GMT on 4 December as 1.11.0 (48), with "TestFlight Internal Only" off. It is the same branch, and still only local commits.

| Commit | What |
|---|---|
| `034b005` | Both doors, plus their tests and screenshots |
| `43e4790` | Freeze: 1.11.0 (48), cache tags `20261204b`, production native sync |

1. **During the round: "YOUR WEEK +N pts" on the strip is a button. It shares the week as it stands.**
   - **Why it needed work:** build 47 hadn't wired it, because the week card only existed for a settled week.
   - **The card as it stands:**
     - The header says "· as it stands" and the hero says "MY WEEK SO FAR", with the place "as it stands".
     - Finished games show their score, your pick and the badge.
     - A game not yet at full time shows "v" and "to play" or "in play", with no pick and no badge. A pick is never shown before its kick-off, and the card can go anywhere.
   - **The share title** ends "so far".
   - **The settled card** is unchanged.
2. **Week complete:** a quiet green "Share my week ›" text link sits directly under the YOU FINISHED card and shares the full-time card. "Share the podium" stays the main button.

**Tests:**
- `test/build48.test.mjs` adds 4 tests:
  - Mid-round, the strip's points share the card. It says "as it stands" and "to play", and never shows "you 1-1", the pick for the game still to play.
  - The model gives an unfinished game no pick and no points.
  - On the podium, the link is directly under YOU FINISHED, it is not a button-style CTA, and Share the podium is still the main button. It shares the full-time card.
  - A check of the link's markup and CSS.
- Four build 47 tests that asserted "no Share my week mid-round" now assert the door.
- **Totals:** 1036 app (was 1032), 955 worker (no worker file changed), 274 Python, all passing.

**Simulator:** both doors opened the iOS share sheet with `prem-oracle-week-AAAAAA-14.png`.

**Screenshots (`docs/build48/`):**

| File | Shows |
|---|---|
| `01-iphone17-strip-mid-weekend.png` | Mid-weekend, the strip |
| `02-iphone17-strip-share-sheet.png` | After tapping "YOUR WEEK +6 pts": the share sheet with the week card |
| `03-week-card-as-it-stands.png` | The card as it stands (rendered from `app.js`'s own drawing code): three finished games, then "v · in play" and "v · to play", no picks |
| `04-iphone17-podium-share-my-week-link.png` | Week complete: "Share my week ›" under YOU FINISHED; Share the podium below |
| `05-iphone17-podium-share-sheet.png` | After tapping the link: the share sheet |

**Release checks:**
- **Toolchain:** Xcode 27.2.
- **Archive:** 1.11.0 / 48, `ITSAppUsesNonExemptEncryption` false, production API.
- **Web files:** the root, `native/www` and the archive are byte-identical.
- **Archive location:** copied to `~/Library/Developer/Xcode/Archives/2026-12-04/`.

## Pre-check

- The 1.10 web release finished: `main` is `60d088e` (release/1.10 merged in), tag `v1.10.0` points at it, and GitHub Pages went live with 1.10 at 23:53:24 GMT on 3 December.
- Since then the forecast bot has added `0c62b99` (data files only). Build 47 starts from `v1.10.0`, so it doesn't include that commit.

## What changed

### 1. The nav bar has three tabs: League · My Picks · Rules
- The Results tab is gone, along with its route, its screen and its header pill.
- **Old links and saved tabs:** `?view=results`, a phone that last had Results open, and an old cached page's Results button all open My Picks.
- **Matchday results alert:** it opens My Picks on the round that day's games belong to. The same applies to `?view=scorecard&d=…`.
  - If My Picks no longer shows that round, it opens on the round it would show anyway.
  - The in-app "Tuesday's scorecard ›" button still opens the scorecard, as in 1.10.
- **Round complete alert:** it opens the podium on League. "‹ League" goes back to that week's table.
- **The podium's new home:** "🏆 Week N podium ›" sits under League's week table once that week has settled. The podium had no other way in once Results went, and Adam chose League for it.

### 2. My Picks cards
- The order and the card designs are 1.10's.
- The only change to a played card is a small › after the points badge.

### 3. A played card opens the mates' picks sheet
- It is the same sheet Results used in builds 45 and 46 (`resultsSheetD`), reused rather than rebuilt: picks and points, the 🎯 exact count, "N of M got the result", and ⇧ Share with the 4:5 card.
- Unplayed cards still open their match card.
- **When the next week isn't set yet:** My Picks shows last week's finished games in 1.10's "results mode". Those rows open the sheet too.
- **If the sheet can't load** and nothing is saved, it says "Couldn't load your mates' picks · Retry".

### 4. The YOUR WEEK strip
- **Where:** directly under the lock bar, the same height (38px), plum.
- **What:** `YOUR WEEK +N pts ···· [=2nd] as it stands › | [5th] season ›`, in gold for this week's place and white for the season.
- **When:** only once a game in the round on screen has finished. It is hidden before that.
- **The numbers are the League tab's own:**
  - **This week:** the round's table, with "=" for shared places.
  - **Season:** the season table's rank, with "=" for shared places.
- **Taps:** "as it stands ›" opens League on that week; "season ›" opens League's Season table.
- **It follows** the weekend/midweek switch and the league switch.
- **Narrow screens:**
  - On screens under 400pt wide, the type steps down one size, so "+15 pts =12th … =10th season ›" fits on an iPhone SE at 375pt.
  - Under 360pt, the "YOUR WEEK" label drops out.
- **Rounds (weekend/midweek):** these leagues say "YOUR ROUND", as the rest of the app does. Adam's leagues are all matchweek leagues today, so they show "YOUR WEEK".

### 4b. Adam's addition (4 Dec): once the round on screen has fully settled
- The strip becomes `WEEK N COMPLETE · [place] [medal if top 3] · Podium ›`, with the same height and style.
- The medal is the one the server awards, the same as on the podium and in the Trophy cabinet.
- Tapping it opens the podium on My Picks, with "‹ My Picks" to step back. The podium opened from League still says "‹ League".
- It goes back to the normal strip when the next round's games are published, because My Picks then shows that round, which has no finished game yet.

### 5. The lock bar is unchanged

### 6. "Next results after the 15:00 game" is gone
It was on the Results screen and went with it.

### 7. Rules
- No Rules wording mentioned the Results tab.
- To help players find the sheet, I added a sentence to the existing reveal line: "Picks lock at scheduled kick-off and then reveal to the league: tap a played game on My Picks to see everyone's pick."

## Decisions for Adam

1. **Share my week has no way in.** *Resolved in build 48 (above): the strip's points mid-round, and "Share my week ›" on the podium.*
   - **Why:** its card is only for a settled week (it says "full time"), and a settled week's strip is now the podium's door, per your 4 Dec addition.
   - **What's left:** the card and its share are still in the code. The podium screen still has "Share the podium".
   - **Options:** put a "Share my week" button on the podium screen, or let YOUR WEEK share an "as it stands" week card mid-weekend.
2. **Last week's games leave My Picks once the next week is published.**
   - **Why:** My Picks shows the open round, so it moves on, and with Results gone so does the in-app way to last week's mates' picks.
   - **What's left:** the podium and League's week table, using ‹ to step back.
3. **"=4th" and "4th" disagree.**
   - **Where:** the strip and League say "=4th" when places are shared.
   - **What still says "4th":** 1.10's "Your results" card in results mode and the podium's "You finished".
   - **Status:** this is 1.10 wording, unchanged; changing it is a small follow-up.

## Guardrails

- **1.9 unchanged:** the worker isn't touched, with no worker file changed and no deploy. Its 955 tests pass as before. The app reports `appVersion` 1.11.0, and the worker compares versions numerically, so every 1.10 feature stays on.
- **Picks stay hidden until kick-off:** only a played (full-time) card opens the sheet, and the sheet lists only picks the server has revealed. The strip carries only points, places and the server's medal.
- **Weather:** unchanged, still only on the opened card of an unplayed game, with Apple's mark.
- **Lock screen alerts:** the alert text is unchanged, so there are no league or club names. Only where a tap lands has changed.

## Tests

| Suite | Before (1.10.0) | Now |
|---|---|---|
| App (`node --test test/*.test.mjs`) | 1020 | **1032**, all pass |
| Worker (`cd worker && npm test`) | 955 | **955**, all pass, no worker file changed |
| Python (`test_app.py`) | 274 | **274**, all pass |

**New: `test/build47.test.mjs` (13 tests), on a real-worker world with two open rounds and two leagues (`test/build47_world.mjs`):**
- The nav has 3 tabs, and the Results route and screen are gone.
- `?view=results`, a saved "results" tab and an old shell's button all land on My Picks.
- The Matchday results alert, from a closed or a backgrounded app, lands on My Picks on the right round.
- A played card shows the › and opens the sheet with Share. An unplayed card opens its match card.
- Picks stay hidden in the sheet before kick-off.
- The strip is hidden before the first full time and shown after, under the lock bar.
- The strip's numbers match League's week and season tables.
- The weekend/midweek switch and the league switch update the strip ("1st" becomes "=1st" in Family Cup).
- The settled COMPLETE strip shows the place, the medal and "Podium ›", and the podium's back says "‹ My Picks".
- There is no "Next results after" line, and the Rules wording is in place.

**Also new, in `build41_h2` and `slice_d_boot`:**
- Boot tests on the windows fixture: the strip, the sheet, the COMPLETE strip leading to the podium on My Picks, and the strip reverting once the next week is published.
- The podium from League's link, and from the alert onto League.

**Changed:** about 50 tests that asserted 1.10's Results tab or the old in-place played card now check the same thing where it lives in 1.11. Most were nav counts (4 to 3), Results boot tests (moved to My Picks or League), and played-card expansion (moved to the sheet). The full list is in the commit diff.
- **Retired:** the 1.10 checks for Results' window-by-window game cards and the "Next results after" line. Those things no longer exist; tests in `build47` now check they are gone.

**Fault check:** with the "first full time" condition removed from the strip, a `build47` test fails. With played cards opening in place again, two fail.

## Web check (local, the real worker in a sim, never production)

The web files were served from this branch, with the API behind the same origin.

- **Chrome** at 320, 360, 375, 393 and 402pt, light and dark.
  - **Pages:** My Picks before any full time, mid-weekend, the sheet open, "as it stands ›" landing on League, Rules, and the COMPLETE strip.
  - **Measurements:** the strip is 38px at every width, the same as the lock bar, and nothing in it is cut off at any of those widths, including the longest numbers.
- **Dark mode:** the app has no dark theme (1.10 has none either), so dark renders the same as light.
- **Safari:** Mobile Safari in the iOS Simulator, before any full time and mid-weekend. It rendered the same as Chrome.
  - **Limit:** I couldn't drive taps in Safari. The Simulator tap tool brings the app forward, and desktop Safari's remote automation is off on this Mac. Safari is checked for rendering only; the taps were checked in Chrome and in the app.

## Release checks

- **Toolchain:** Xcode 27.2, the same as builds 35 to 46.
- **Archive:** 1.11.0 / 47, `ITSAppUsesNonExemptEncryption` false, `APP_BUILD` `20261204a`, `APP_VERSION` 1.11.0, production API.
- **Web files:** the root, `native/www` and the archive are byte-identical.
- **Archive location:** copied to `~/Library/Developer/Xcode/Archives/2026-12-04/`.
- **Upload:** succeeded at 17:04 GMT, to App Store Connect, not Internal Only.

## Screenshots (`docs/build47/`)

| File | Shows |
|---|---|
| `01-iphone17-mypicks-pre-ft.png` | Before any full time: the lock bar, no strip, 1.10's cards |
| `02-iphone17-mypicks-mid-weekend.png` | Mid-weekend: the strip "YOUR WEEK +6 pts · =8th as it stands › \| 5th season ›" under the lock bar; played cards with › |
| `03-iphone17-mates-sheet-open.png` | Tapping MUN 2-1 BRE: the mates' sheet, 🎯 4 exact · 8 of 15, ⇧ Share |
| `04-se-mypicks-mid-weekend.png` | iPhone SE (375pt): the strip whole on one line |
| `05-iphone17-week-complete-strip.png` | Week settled, next not yet set: "WEEK 14 COMPLETE · =4th · Podium ›" |
| `06-iphone17-podium-from-mypicks.png` | The podium over My Picks, "‹ My Picks" |
| `07-web-chrome-pre-ft.png` | Web (Chrome): before any full time |
| `08-web-chrome-mid-weekend.png` | Web (Chrome): mid-weekend |
| `09-web-chrome-sheet-open.png` | Web (Chrome): the sheet |
| `10`, `11-web-chrome-dark-…` | Web (Chrome) in dark mode: the same as light |
| `12-web-chrome-as-it-stands-to-league.png` | After "as it stands ›": League This week, "=8 … 6", matching the strip |
| `13-web-chrome-rules.png` | Rules, with the new sentence |
| `14-web-375-worst-case-strip.png` | 375pt with "+15 pts =12th … =10th season ›": it fits |
| `15-web-chrome-week-complete-strip.png` | Web (Chrome): the COMPLETE strip |
| `16-web-safari-pre-ft.png`, `17-web-safari-mid-weekend.png` | Mobile Safari (Simulator) |

**Simulator notes:**
- On the web, "Taff" appears several times in tables. Each new sim device is enrolled as Taff.
- The web view also shows the "Home Screen app" card, which is normal for a browser.

---

## Earlier brief in this file (item 32, shipped in build 46, kept as written)

# Build 47 items (Adam's TestFlight review of build 45, 3 Dec) — PRIORITY

## 32. "Couldn't refresh." blank League screen (regression from build 44 · item 26) — MUST FIX
- Adam's iPhone, build 45, League tab (Massive Prem, SETTLED): the whole tab is just a card "Couldn't refresh." plus "Manage leagues". No table, no Retry, no last-known data. He sees it "quite a bit".
- Cause (from the code): item 26 put a 4s timeout + one retry on EVERY read (API_TIMEOUT_MS = 4000 in app.js). Production reads (the /state chain, Durable Object wake, KV) can take longer than that on a real phone network, so a first load that used to succeed slowly now fails, and the League tab has nothing cached to fall back on, so it shows only the error.
- Fix:
  1. A screen must NEVER be replaced by "Couldn't refresh." If anything was ever shown for that league (table, picks, results), show it from the phone's saved copy and put the small "Couldn't refresh · Retry" line under it. Keep a saved copy for the League tab (table, this week, season, cabinet) and Results per league, like Mates' picks.
  2. Timeouts: 4s only for a BACKGROUND refresh when a saved copy is already on screen. When nothing is on screen yet (first load, league switch with no saved copy, app launch), wait up to 15s with the skeleton/loading state, then retry once.
  3. If it still fails with nothing saved: show a friendly state with a real Retry button ("Couldn't load Massive Prem · Retry"), and auto-retry when the app comes back to the foreground or the network returns. Never a dead end.
  4. Measure real production times: read the build 44 diagnostics on a device/simulator against PRODUCTION for /state (season and round), /picks, /reveal-slot; put the numbers in the report. If any production read is regularly over ~2s, write down the worker fix (e.g. one combined /state, KV snapshot) for Adam to decide; do NOT change or deploy the worker.
  5. Check every other screen (My Picks, Results, Who's in, Mates' picks, Profile, admin screens) for the same "error replaces the screen" pattern and fix the same way.
- Tests: a slow read (6s, 10s) on first load still renders; a slow background refresh keeps the saved view with the Retry line; a failure with nothing saved shows the Retry state and Retry works; no screen ever shows only "Couldn't refresh.".
- Proof: screenshots of League with a slow network (first load, saved copy + failed refresh, nothing saved + failure) and the production timing table.
