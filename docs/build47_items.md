# Builds 47 to 52: 1.11.0, Results folded into My Picks

Branch `release/1.11`, made from `v1.10.0` (`60d088e`). Uploaded to App Store Connect at 17:04 GMT on 4 December 2026, with "TestFlight Internal Only" off. Nothing is merged, pushed or deployed, and the worker is unchanged.

| Commit | What |
|---|---|
| `5df07e3` | All the changes below, plus their tests |
| `4a7b1bb` | Freeze: 1.11.0 (47), `APP_VERSION` 1.11.0, cache tags `20261204a`, production native sync |

## Build 59 (follow-up): the two "Set the games" buttons always match

Uploaded to App Store Connect as 1.11.0 (59) at 14:52 GMT on 7 December, with "TestFlight Internal Only" off ("Upload succeeded", "EXPORT SUCCEEDED"; the package is processing).

| Commit | What |
|---|---|
| `c77b0c1` | The shared rule and its tests |
| `deed806` | Freeze: 1.11.0 (59), cache tags `20261207f` |

### Why 58 differed
- **At 320pt in build 58:** League showed the full label at 13.5pt, and My Picks showed the short label at 15pt.
- **The cause:** each button was fitted to its own width. My Picks' button sits inside the host card, which is 16pt narrower on each side (15pt padding plus a 1pt border). The same text could fit League's button but not My Picks'.

### The rule (build 59)
- **One decision for both:** every "Set the games" button is fitted to the room My Picks' button has inside the card. League's button subtracts the card's inset before fitting, since both span the same column.
- **The result:** the same label at the same size on both tabs at any width. The full label is used if it fits at 13pt or more in both; otherwise the short label is used in both.
- **One source for the inset:** a single CSS variable, `--pick-games-card-inset: 16px`. The card's padding is built from it and the fitter reads it, so the two can't drift apart.

### Proof (simulator, the archived build 59's own web files, local sim worker)

| Width | League | My Picks |
|---|---|---|
| **320pt** (iPhone 16, Display Zoom) | "Set Week 15 games · 8–14 Dec", **15pt**, one line, centred | the same, **15pt**, one line, centred |
| **393pt** (iPhone 16) | "Set the games for Week 15 · 8–14 Dec", **16pt**, one line | the same, **16pt**, one line |

The simulator was set back to Default Display Zoom afterwards.

### Tests
- **`test/build59.test.mjs` adds 3 tests:**
  - **Every column width from 220 to 420:** League and My Picks produce the same label at the same size, always between 13 and 16pt.
  - **The thresholds:** the full label while it fits at 13pt or more in the card's room, and the short label in both just below that.
  - **The CSS:** the card's padding comes from the one inset variable.
- **Updated:** the build 55 fitter test now measures the button's own room inside the card.
- **Totals:** **1088** app, **962** worker, **274** Python, all passing.

### Screenshots (`docs/build59/`)
- `320-league-and-picks-side-by-side.png`, `393-league-and-picks-side-by-side.png`: League (left) and My Picks (right) at each width, with the readout.
- `320-league.png`, `320-picks.png`, `393-league.png`, `393-picks.png`: the four on their own.

## Build 58 (follow-up, text only): "Set the games for Week N · dates"

Uploaded to App Store Connect as 1.11.0 (58) at 14:14 GMT on 7 December, with "TestFlight Internal Only" off ("Upload succeeded", "EXPORT SUCCEEDED"; the package is processing).

| Commit | What |
|---|---|
| `3546560` | The wording and its tests |
| `50687ee` | Freeze: 1.11.0 (58), cache tags `20261207e` |

### The change
- **The admin's green button, on League and My Picks:** "Pick the games for Week 15 · 8–14 Dec" is now **"Set the games for Week 15 · 8–14 Dec"**.
- **The short label:** "Set Week 15 games · 8–14 Dec".
- **Unchanged rules:** one centred line, 16pt shrinking to 13pt at the least, then the short label, never "…".
- **Also changed, for the same action:** the grey secondary admin button shown in round-based leagues for other rounds still waiting for their games. It now says "Set the games for <round>".
- **Untouched:** My Picks' card heading, "Set this week's fixtures for <league>".

### Proof (simulator, the archived build 58's own web files, local sim worker)

| Width | League | My Picks (inside the card, so narrower) |
|---|---|---|
| **320pt** (iPhone 16, Display Zoom) | "Set the games for Week 15 · 8–14 Dec", **13.5pt**, one line, 260/260 text | short label "Set Week 15 games · 8–14 Dec", 15pt, one line |
| **393pt** (iPhone 16) | full label, **16pt**, one line, 301/301 | full label, 16pt, one line |

The text is centred in every case. The simulator was set back to Default Display Zoom afterwards.

### Tests
- **`test/build58.test.mjs` adds 1 test:** the two labels, and no "Pick the games" left in the app.
- **Updated to the new wording:** the build 55, build 41 · 10 and P1 tests, and the Python surface list.
- **The fitter test's expected sizes went up half a point** (15pt and 15.5pt). "Set" is one letter shorter than "Pick", so the same width fits a slightly larger size.
- **Totals:** **1085** app, **962** worker, **274** Python, all passing.

### Screenshots (`docs/build58/`)
- `320-` / `393-league-admin.png`, `320-` / `393-picks-admin.png`: an admin with the week not set, on League and on My Picks.
- `*-readout-*.png`: the same, with the debug readout (font size, lines, text width against room, alignment).

## Builds 56 and 57 (follow-up): League has no "‹ My Picks" back button; Your results shows the week's medal

**Build 57 is the one to test.** Both were uploaded to App Store Connect with "TestFlight Internal Only" off ("Upload succeeded", "EXPORT SUCCEEDED"):
- **1.11.0 (56):** 13:47 GMT on 7 December. It has the emoji in the wrong place (see below).
- **1.11.0 (57):** 13:53 GMT, the same build with that fixed.

An earlier upload of 56 was stopped before it delivered anything (it was still at 0%, waiting on App Store Connect's analysis) so the emoji could go into 56 as well. 56 was then re-archived with the emoji.

| Commit | What |
|---|---|
| `264aed0` | No back button on League |
| `d7d716f` | The emoji on the Your results cards |
| `984e0a2`, `b3b54e3` | Freeze 56 (cache tags `20261207b`, then `20261207c` once the emoji was added) |
| `5ad71e4` | Build 57: the emoji's position fixed |
| `9c01c01` | Freeze 57, cache tags `20261207d` |

### League opened from a Your results row: no back button
- **Gone:** the grey "‹ My Picks" button at the top. Everything moves up.
- **The way back:** the My Picks tab in the bottom bar.
- **Unchanged:** a row still opens that league on "This week", stepped back to the settled week, with the podium and games links.

### Your results: the week's medal
- **Where:** each league card, on the right before the ›, 28pt.
- **Which:** 1st / =1st 🏆, 2nd / =2nd 🥈, 3rd / =3rd 🥉. 4th and below get nothing, but keep the empty 36pt slot so every › lines up.
- **Same as the Cabinet:** the same emoji set (`PLACE_EMOJI`), from the same place rule as "This week Nth".
- **Unchanged:** the WEEK WINNER badge. VoiceOver reads the card as before.
- **Build 56's bug:**
  - **What it did:** the emoji sat on its own line at the top left of the card.
  - **The cause:** an older rule, `.results-league > span:not(.results-go) { grid-column: 1 }`, was more specific than the new `.results-medal` rule.
  - **Why the tests missed it:** they checked the new rule's text, not which rule wins.
  - **Fixed in 57:** the old rule is replaced. A new test checks that exactly one rule puts a card element in column 1, and that it excludes the emoji. That test fails on build 56's stylesheet and passes on 57's.

### Tests
- **`test/build56.test.mjs` adds 2 tests:**
  - places from real tables: 1st, =1st, 2nd, =2nd, 3rd and =3rd get their medal; 4th and 8th get none;
  - the rendered cards: 🏆 🥈 🥉 and an empty slot, each just before the ›, WEEK WINNER kept, 28pt, the column rules.
- **Updated:** the build 55 row-tap test (no back button; the My Picks tab returns), and the matchday test's list of functions.
- **Totals:** **1084** app, **962** worker, **274** Python, all passing.

### Screenshots (`docs/build56/`, the archived build 57's own files, local sim worker)
The sim's `medals` stage puts Taff (14 pts) =1st, 2nd, 3rd and 4th in four leagues.

| File | Shows |
|---|---|
| `393-your-results-medals.png`, `393-your-results-medals-scrolled.png` | 🏆 =1st (WEEK WINNER), 🥈 2nd, 🥉 3rd, nothing for 4th, each › lined up |
| `320-your-results-medals-scrolled.png` | The same at 320pt (Display Zoom) |
| `393-results-row-opens-league-no-back.png` | The row opens League on Week 14 · settled, with no back button |

## Build 55 (follow-up): the admin's "Pick the games" button; League without the purple bar; the invite pill; My Picks' settled week tidied

Archived as 1.11.0 (55), cache tags `20261207a`. Uploaded to App Store Connect at 12:51 GMT on 7 December, with "TestFlight Internal Only" off ("Upload succeeded", "EXPORT SUCCEEDED"; the package is processing).

| Commit | What |
|---|---|
| `9136971` | All the changes below, plus their tests |
| `e69cca6` | Freeze: 1.11.0 (55), cache tags `20261207a`, production native sync |

### 1–3. The admin's "Pick the games" button (week not set)
- **League:** "Set matches for Week 15" is now **"Pick the games for Week 15 · 8–14 Dec"**, still green. The "Not picked by Mon 19:45? We'll pick a random 6 for you." line stays under it.
- **My Picks:** the card keeps its heading "Set this week's fixtures for <league>". Its old purple "Pick fixtures for …" button is now the same green button as League's: the same style, height (44pt), text and picker.
  - When last week's results are showing (results mode), an admin now gets this card above them as well.
- **Always one centred line, never "…":** `white-space: nowrap; text-align: center`, 16pt by default.
  - On a narrower button it shrinks to fit, down to 13pt at the least.
  - If it still doesn't fit at 13pt, it switches to the short label **"Pick Week 15 games · 8–14 Dec"**.
  - It refits on rotation and resize. VoiceOver always reads the full label.
- **A matchweek league** (not split into weeks) names its days the same way, e.g. "Pick the games for Matchweek 24 · 13–14 Dec".
- **A league that has never published a round** keeps "Set your first matches".
- **Admins:** "Waiting on your host to publish this week's fixtures" is gone. Players still see it.

| Width | League | My Picks (inside the card, so narrower) |
|---|---|---|
| **320pt** (Display Zoom) | full label, **13pt**, one line, 258/258 text in a 288pt button | **short label**, 14.5pt, one line, in a 256pt button |
| **375pt** | full label, 16pt, one line | full label, 14.5pt, one line |
| **393pt** | full label, 16pt, one line | full label, 15.5pt, one line |

### League: no purple position bar, in any state
- **Removed:** the bar with place, last result, "you X-X", points and "Season Nth", including:
  - the "YOUR WEEK · 6 of 6 picked · Season Nth" version;
  - the between-weeks version;
  - the "opens when … picks the games" note.
- **What moves up:** the header, the green button (Pick the games / See mates' picks / Week N is live), the pills and the table.
- **Where your place shows now:** your highlighted row in the table.
- **Not affected:** the YOUR WEEK strip on My Picks.
- **The other variants you named:** I couldn't find the "Week N final / won the week" text or an admin "WEEK N SETTLED · You won it" card anywhere in the League code. All of League's bar variants came from the one function, which is now deleted. The header's own SETTLED / AS IT STANDS badge stays.

### League: the invite row
- **Left:** one green pill, **"⇧ Invite · CODE"**: #E8F8EE fill, #9FE3BD border, 44pt high, 14pt text (13pt at 340pt and below).
  - **Tap:** the same share sheet "Share link" opened, with the invite link and code.
  - **Touch and hold (0.5s):** copies the code and shows "Invite code BBBBBB copied". The hold doesn't also open the share sheet.
- **Right:** "＋ New league", unchanged, pushed to the far right by a spacer.
- **Gone:** the separate "Invite · CODE" text and "Share link ›".
- **One row at every width:**

| Width | Pill | "＋ New league" |
|---|---|---|
| **320pt** | 149×44 at 13pt | at 194–297 of 303 |
| **375pt** | 165×44 at 14pt | at 243–346 of 358 |
| **393pt** | 164×44 at 14pt | at 262–364 of 376 |

### My Picks: settled week
- **Gone, in every state:** the "WEEK N COMPLETE · place · Podium ›" strip. The "WEEK N · SETTLED / Your results" card and its league rows are unchanged.
- **Gone:** the "Wednesday's / Saturday's … scorecard ›" links at the bottom, and the background fetch they triggered.
  - The day scorecard screen itself is kept. The Matchday results alert and the `?view=scorecard&d=…` link route exactly as before, and their tests still pass.
- **A league row** (e.g. "Sports Media Prem · This week 8th") opens League for that league, per your later instruction, which replaces "opens the podium":
  - on "This week";
  - stepped back to the week the row refers to (Week 14), even after Week 15 is published;
  - with "🏆 Week 14 podium ›" and "Week 14 games ›" below the table;
  - with "‹ My Picks" at the top to go back.
- **The podium is still reachable** from the Round complete alert, League's "🏆 Week N podium ›", and the Week 14 view these rows open.
- **The white band when scrolling:**
  - **The cause:** the old sticky context bar, which is always empty now, was still taking up a 16pt cream box at the top of the settled list. As you scrolled, the top card slid under it. It was hidden only on the open-week list.
  - **The fix:** an empty bar takes up no space anywhere. Cards now scroll cleanly under the header.
  - `before-b54-393-picks-settled-mid.png` shows the band on build 54's own files. The 55 shots at the same scroll show no band.

### Proof (simulator, the archived build 55's own web files)
- **Sim worker:** the local sim worker in `scripts/sim/build55_server.mjs`, never production. Its leagues are split into weeks (PL + Championship), so the button reads "Week 15 · 8–14 Dec" as it does on your phone.
- **The debug readout (never shipped)** measured: font size, number of lines, text width against room, alignment, the invite row's positions, the sticky bar's height (0), and that the bar is absent (`bar 0`).
- **Phones:**
  - **320pt:** iPhone 16 with Display Zoom set to Larger Text, switched on through Settings by a UI test (`innerWidth 320`).
  - **375pt:** iPhone SE (3rd gen).
  - **393pt:** iPhone 16.

### Tests
- **`test/build55.test.mjs` adds 8 tests:**
  - the labels;
  - the one-line CSS and the fitter (16pt → shrink → short label);
  - League and My Picks for an admin with the week not set: the same button and destination, and no "Waiting on your host";
  - My Picks' host card;
  - no bar on League in any state;
  - the invite pill (tap shares, hold copies without sharing);
  - the settled week with no strip, no scorecard links and no sticky band;
  - **a row tap** goes to the right league, the "This week" pill, and the Week 14 settled table with its podium and games links, even with Week 15 published. Back returns to My Picks.
- **Updated to the new rules:** tests that pinned the bar, "Set matches for", the COMPLETE strip, the scorecard links and prefetch, "Share link ›", and the purple host button, across 11 test files including the Python test.
- **Totals:** **1082** app, **962** worker, **274** Python, all passing.

### Screenshots (`docs/build55/`)

| File | Shows |
|---|---|
| `320-` / `375-` / `393-league-admin-week-not-set.png` | League, admin, week not set: the green button, the auto-pick line, no bar |
| `320-` / `375-` / `393-picks-admin-week-not-set.png` | My Picks, admin: "Set this week's fixtures for Burtons Premier" and the same button (short label at 320) |
| `*-readout-*.png` | The same, with the readout |
| `320-` / `375-` / `393-league-invite-row.png` | The invite row on one line |
| `393-league-mid-round-player.png`, `320-league-mid-round-player.png` | League mid-round (player): "See mates' picks ›", the pills and the table at the top |
| `393-league-settled-player.png` | League, settled week, player: no bar |
| `393-picks-player-waiting.png` | My Picks, player: "Waiting on your host…" (unchanged) |
| `393-picks-settled-top.png`, `393-picks-settled-mid.png`, `320-picks-settled-mid.png` | The settled list: no COMPLETE strip, scrolls cleanly, no scorecard links |
| `393-` / `320-results-row-opens-league-week14.png` | A Your results row opens League on Week 14 · settled, with "‹ My Picks", the podium and games links |
| `before-b54-393-picks-settled-mid.png` | Before (build 54): the band across the top card, and the scorecard links |

## Build 54 (follow-up): the opened kicked-off match lists everyone; "‹ All picks" never under the header; the header badge never truncates

Archived as 1.11.0 (54). Uploaded to App Store Connect at 21:15 GMT on 6 December, with "TestFlight Internal Only" off ("Upload succeeded", "EXPORT SUCCEEDED"). The first try, at 16:05 GMT on 5 December, had stopped with "Failed to Use Accounts" while the Mac was locked; a retry at 20:49 on 6 December failed the same way until Adam signed back in to Xcode → Accounts.

| Commit | What |
|---|---|
| `9ce1d88` | The three changes and their tests |
| `9993b41` | Freeze: 1.11.0 (54), cache tags `20261205a` |

### 1. Every member, no "Show all N"
- **Now:** KICKED OFF · PICKS REVEALED lists every league member.
  - You come first, highlighted, then everyone with a pick, then the "No pick" players at the bottom, greyed.
  - The server already sent every member in that order. The app hid everything past the eighth behind "Show all N", and that button is gone.
- **Scrolling:** the list is part of the page. The page is the only scroller, there's no box inside a box, and the bottom nav stays fixed.
- **Big leagues:** this works the same for 30 or more players. The tests cover 11 and 30.

### 2. "‹ All picks" half under the header
- **The cause:** when an alert, such as "picks revealed" at kick-off, opened the match, `openNotificationTarget` centred the card (`scrollIntoView`).
  - With a long reveal list, that scrolled the page up under the header.
  - Reproduced at 320×693: a 115pt scroll, with the link and the top of the card hidden. A smaller scroll leaves half the link showing, which is what Adam saw.
- **The fix:** the match now opens at its top, as it does when tapped.
- **The link:** a 44pt target, including on short phones, where build 44 had shrunk it to 24pt.
- **On the archived build at 375pt, opened from the alert path:** the link sits at 113, below the header's bottom at 95, and is 44pt high. A tap at the link hits the link.

### 3. The header badge (AS IT STANDS, SETTLED, 6 OF 6…)
- **Never truncates:** 10pt, shown in full.
- **What gives way instead:** the title and the league name, each ending in "…".
- **Last resort:** when even 5.5em of title can't sit beside the badge, the badge drops to its own line under the title. With the current titles this isn't needed at 320pt.
- **At a 320px layout with "Spreadsheet Phil's Mega League":** "My League" in full, "AS IT STANDS" in full at 10px beside it, and "Spreadsheet Phil's Mega …" on the line below.

### Proof
- **Native, the archived build's own files:** 393pt (iPhone 16) and 375pt (iPhone SE), against the local sim worker's s3r stage, with LIV v AVL kicked off two minutes earlier. The league has 15 members: 13 with a pick, plus Kav and Gaz with none.
  - **393pt:** 15 of 15 rows; the back link is fully visible and 44pt; the only scroller is `main`; the nav is fixed.
  - **375pt:** the same.
  - **375pt, opened from the alert path:** the same.
- **Header at 320pt:** the Mac's display was locked, so Display Zoom couldn't be switched on (it has to be clicked in Settings).
  - Instead, the same native WebKit was given a 320px layout viewport through the viewport tag in a debug-only staging. That is the width Display Zoom gives the web view (`innerWidth` 320).
  - The league name was set in the page for the screenshot. Neither change is in the shipped files.

### Tests
- **`test/build54.test.mjs` adds 7 tests:**
  - **Leagues of 11 and 30:** every member listed, you first, picks then "No pick", no button, and no CSS hiding rows.
  - **Scrolling:** no inner scroll box.
  - **The alert path:** no centring.
  - **The link:** 44pt.
  - **On the real worker (s3r):** the in-play game opened from its alert, with every member, no button, and the page at its top.
  - **The header badge:** the rules above.
- **Updated to the new rule:** the Python test and the worker-side app tests (`worker/test/mates_view.test.mjs`, test file only, no worker code) that pinned "Show all", and the N3 deep-link test that pinned the centring.
- **Totals:** **1075** app, **962** worker, **274** Python, all passing.

### Screenshots (`docs/build54/`)

| File | Shows |
|---|---|
| `match-393pt-top.png`, `match-375pt-top.png` | The opened in-play match: "‹ All picks", the card, the list starting with you |
| `match-393pt-bottom-no-picks.png`, `match-375pt-bottom-no-picks.png` | Scrolled to the end: the rest of the list, "No pick" greyed at the bottom, the nav fixed |
| `readout-393pt.png`, `readout-375pt.png`, `readout-375pt-opened-from-alert.png` | The same with the debug readout (the numbers above) |
| `header-320pt-long-league-name.png`, `readout-header-320pt.png` | The League header at a 320px layout with a long league name |
| `before-web-320-alert-open-back-link-hidden.png` | Before (build 53, web at 320×693): opened from an alert, the link is hidden under the header |

## Build 53 (follow-up): League's pills stay on one row at every width

Uploaded to App Store Connect at 15:30 GMT on 5 December as 1.11.0 (53), with "TestFlight Internal Only" off ("Upload succeeded", "EXPORT SUCCEEDED").

| Commit | What |
|---|---|
| `7538eca` | The change and its tests |
| `d1edcde` | Freeze: 1.11.0 (53), cache tags `20261204g` |

### Why builds 51 and 52 wrapped
- **Adam's phone runs Display Zoom, so the web view is about 320pt wide.** Measured at 393pt, build 52's native app was one row; at 320pt the fourth pill dropped to a second line.
- **The cause:** the row was `flex-wrap: wrap` with padded pills sized to their text. Four of them, plus Share's word, didn't fit in 286pt.
- **Not the cause:** caching. The device loaded build 52's stylesheet.

### The fix (Adam's spec)
- **Three equal text pills:** This week · Season · 🏆 Cabinet, each `flex: 1 1 0`, 44pt high.
- **Share:** a round green ⇧ icon button, 44×44pt, `aria-label "Share this table"`, at the end of the same row.
- **Text:** 14pt, dropping to 13pt only at 340pt and below. It never wraps and is never cut off.
  - **The row:** `flex-wrap: nowrap`, with a 6pt gap (4pt at 340pt and below).
  - **Cabinet:** the cup sits in its own span with a 3pt gap (2pt at 340pt and below), so "🏆 Cabinet" keeps its space.
- **Unchanged:** VoiceOver still reads "Cabinet", and the table, the ‹ Week › row and Share's behaviour are as before.

### Proof on the simulator: archived build 53's own web files
The files were byte-identical to the repo and the archive, with stylesheet `styles.css?v=20261204g`. A debug-only readout (never shipped) measured what WebKit laid out:

| Width | Device | Text | This week | Season | 🏆 Cabinet | Share | One row |
|---|---|---|---|---|---|---|---|
| **320pt** | iPhone 16, Display Zoom (Larger Text) | 13pt | 66.1 of 70.0 | 48.3 of 70.0 | **68.4 of 70.0** | 44×44 | yes |
| **375pt** | iPhone SE (3rd gen) | 14pt | 70.6 of 80.0 | 51.6 of 80.0 | **77.9 of 80.0** | 44×44 | yes |
| **393pt** | iPhone 16 | 14pt | 70.6 of 86.0 | 51.6 of 86.0 | 77.9 of 86.0 | 44×44 | yes |
| **430pt** | iPhone 15 Pro Max | 14pt | 70.6 of 98.0 | 51.6 of 98.0 | 77.9 of 98.0 | 44×44 | yes |

- **How to read it:** "text of room" is the label's laid-out width against the pill's inner width. Every pill fits and every pill is 44pt high.
- **Share:** ends at the row's right edge at every width.
- **"lines 3" in the readouts:** this is the three text pieces of "🏆 Cabinet" (cup, gap, word) on one line, not three lines.

### Tests
- **`test/build53.test.mjs` adds 5 tests:** the row doesn't wrap, with its 6pt gap; the pills are equal; Share is 44pt, round, green, with its aria-label; the ≤340pt rule (13pt); and on boot, the order This week · Season · 🏆 Cabinet, then Share, on one row.
- **Updated:** the build 41/51 test and the build 51 test that pinned the markup and rules this build replaced.
- **Totals:** **1068** app, **962** worker (including the season snapshot, committed but not deployed), **274** Python, all passing.

### Screenshots (`docs/build53/`)

| File | Shows |
|---|---|
| `league-320pt.png` | 320pt (Display Zoom): one row, 13pt |
| `league-375pt.png` | 375pt (iPhone SE) |
| `league-393pt.png` | 393pt (iPhone 16) |
| `league-430pt.png` | 430pt (iPhone 15 Pro Max) |
| `readout-320pt.png` … `readout-430pt.png` | The same screens with the debug readout showing the measurements above |

### Noticed, not changed
At 320pt the header's gold "AS IT STANDS" badge is cut to "AS IT STAN…" next to a long league name. This was already there before build 53 and isn't part of this build's brief.

## Build 52 (follow-up): past-week links fill the row; "Couldn't refresh" on good Wi-Fi fixed

Uploaded to App Store Connect at 18:55 GMT on 4 December as 1.11.0 (52), with "TestFlight Internal Only" off.

| Commit | What |
|---|---|
| `69f6e4f` | Both changes, the tests, screenshots and production timings |
| `9ce354c` | Freeze: 1.11.0 (52), cache tags `20261204f` |

### 1. Past-week links fill the row
- **What's new:** "🏆 Week N podium ›" and "Week N games ›" are now two equal pills (flex: 1 each), with an 8pt gap and the table rows' 12pt side padding. They are 44pt high with centred text.
  - **At 375pt:** two pills of 155pt and 154pt, filling the card from edge to edge.
- **The cause:** build 51 set `flex: none` on the pills, which shrank them to their text and left 47pt of dead space on the right at 375pt. At 320pt the second pill ran past the card.
- **Text:** 12pt, whole words, never cut off with "…". It fits on one line from 375pt up and wraps to two centred lines on a narrower phone. At 13pt the podium label was cut off at 375pt.

### 2. "Couldn't refresh · Retry" on League (Adam's phone, builds 50 and 51, good Wi-Fi)
- **When the line shows:** only when the League tab's background refresh of the season fails, while the saved copy is already on screen.
- **That refresh's budget:** 4s, then one more 4s try (build 46 · 32).
- **Production, measured 4 Dec (GET only, Adam's uid, from this Mac):**
  - **One read at a time:** season `/state` median 3.2–3.8s per league, slowest 10% 4.4–7.4s. Round `/state` 0.3–0.5s. `/picks` 2.5s.
  - **All six leagues at once,** which is what the League tab does: median **4.4s, 60% over 4s (29 of 48)**, slowest 7.9s, none over 8s.
  - Raw output: `docs/build52/prod-reads-sequential.txt` and `prod-reads-parallel.txt`.
- **Cause:** both 4s tries often time out, even on good Wi-Fi. A phone adds network time on top.
  - **Not the cause:** build 49's past weeks and Season "as it stands". They add no season reads; stepping back adds one round read of about 0.3s.
- **Fix (client-side):** the background budget is now 12s, then one more try. The saved table stays on screen while it waits, so nothing is held up. A first load still gets 15s.
- **Proposed worker fix, not done (Adam's call, as in build 46):** the season `/state` is slow because the worker reads each fixture's picks from KV separately (`allPicks`).
  - A per-league season snapshot, updated at settlement, would make it a single read of roughly 0.3s, like round reads.
  - That would remove the problem at the source and lighten the worker.

### 3. Checked, no change: the Week N table under the ‹ Week › row
At 320pt, 375pt and 393pt, on the current week and a past week, the table's first row sits fully inside the card, directly under its headings. Nothing is hidden under the ‹ Week › row or the one-row pills.

### Tests
- **`test/build52.test.mjs` adds 3 tests:**
  - **The links' layout:** equal flex, the 8pt gap, 12pt padding, 44pt, centred, and no `flex: none` or "…".
  - **The refresh:** with a saved table on screen, every season read is made to take 6s, production's slow end. Over 10s, no "Couldn't refresh · Retry" appears, the saved table never leaves the screen, and the read isn't aborted and sent again.
    - **Fault check:** back at 4s, this test fails with the line showing. That is Adam's bug reproduced.
  - **The budgets:** 12s for a background refresh, 15s for a first load.
- **Updated:** the build 46 test that pinned 4s, and the build 51 test that pinned the rule this build replaced.
- **Totals:** **1063** app, **955** worker, **274** Python, all passing.

### Screenshots (`docs/build52/`)

| File | Shows |
|---|---|
| `01-web-375-past-week-links-full-row.png` | 375pt: the two pills fill the row, one line each |
| `02-web-320-past-week-links-two-lines.png` | 320pt: "🏆 Week 13 / podium ›" on two centred lines |
| `03-web-393-past-week-links.png` | 393pt |

## Build 51 (follow-up): ties on points only, League sizes, Who's in at 80pt

Uploaded to App Store Connect at 18:28 GMT on 4 December as 1.11.0 (51), with "TestFlight Internal Only" off.

| Commit | What |
|---|---|
| `789b939` | The changes, their tests and screenshots |
| `2a1575d` | Fix: the older season renderers guard the new helpers, because the worker's tests lift those functions on their own. The worker suite showed 9 failures after `789b939`; this brings it back to 955 of 955. |
| `4423df7` | Freeze: 1.11.0 (51), cache tags `20261204e` |

### The tie bug (Burtons Premier, Adam's phone on build 50)
- **What was wrong:** Spreadsheet Phil v.2 on 48 showed "1" and Adam on 48 showed "2"; the strip said "1st".
- **Why:** the app printed the server's season rank. The 1.10 worker deliberately splits players level on points by exact scores, then correct results (Phil 5 exact v Adam 2), so it sent 1 and 2. Build 49's formatter followed that rank.
- **Adam's ruling:** ties are by **points only**. Equal points means an equal place, and the next place skips: 48, 48, 15 → =1, =1, 3.
- **How it's done:** one rule (`pointsPlaces`) feeds the one formatter (`placeText`). The server's rank still decides the **order** of rows within a tie, but never the number shown.
- **Where it applies:**
  - The Season table, where both 48s are now gold leader rows
  - The season share card
  - The strip: the season place, the "as it stands" place, and WEEK COMPLETE
  - Week complete's "You finished"
  - The My Leagues sheet and "Your results"
  - The week card's season place
  - The older season table and season export
  - The day scorecard's table
  - The start-of-round arrows, which now place both ends on points too
- **App-side only:** the worker is unchanged and nothing was deployed. The worker still sends 1.9 apps the same table and ranks as before, and a test checks that.
- **Note:** the worker's 1.10 tie-break (deployed yesterday as `347fb3ce`) now only orders rows inside a tie. It no longer decides a number anyone sees.

### League
- **The green button:** "Week N is live ›" and "See mates' picks ›" are 40pt high with 15pt text.
- **The pills:** This week, Season, "🏆 Cabinet" (renamed from "🏆 Trophy cabinet") and Share are 44pt high with 14pt text.
  - **Measured in Chrome:** one row at 375pt and 393pt; at 320pt the row wraps rather than being cut off.
- **Past-week links:** "🏆 Week N podium ›" and "Week N games ›" keep their full height inside the scrolling card. Measured at 375pt, they are fully inside the card when it's scrolled to the bottom.
- **A size I couldn't reproduce:** before this build, the green button already measured 40pt and the pills 26pt (not 64pt and 38pt) at every iPhone width in Chrome. The app doesn't scale with iOS text size. The new sizes are fixed in pt, so they hold whatever the cause was.

### Season
- The gold AS IT STANDS chip inside the table is removed. The gold AS IT STANDS badge in the header stays, and so does "Updated at full time".
- VoiceOver still hears "Season table, as it stands. Arrows since the round began" while a round is open.

### Who's in
- **Circles:** 80pt, with 19pt code text, a 5pt ring and a 17pt "v".
- **The lock pill:** two lines, "🔒 Locks" over "1h 38m" (or "Sun 14:00" a day or more out; "🔒 Locked" alone once locked). Both lines update every second.
- **Fit:** both circles fit beside the pill at 375pt and at 320pt.
- **Unchanged:** the nudge card keeps its one-line pill.

### Tests
- **`test/build51.test.mjs` adds 9 tests.** The tie test uses Burtons Premier's exact numbers: 48, 48, 15, 6, 5, 0, 0, with the server's ranks 1 and 2 for the 48s.
  - **Mid-round (as it stands) and settled:** the Season table reads =1, =1, 3, 4, 5, =6, =6, with both 48s gold. The season card says the same, and the My Leagues sheet says "Season rank: =1st".
  - **The strip:** "=1st as it stands" and "=1st season" mid-round; "WEEK 14 COMPLETE · =1st 🏆" when settled.
  - **Code checks:** no place anywhere is printed from the server's rank.
  - **Sizes and labels:** the League sizes and "🏆 Cabinet", the links' layout, the chip gone, and the Who's in sizes and two-line pill.
- **Fault check:** putting the server's rank back makes 5 of these tests fail.
- **Updated tests:** build 49 and 50 tests that encoded the old tie rule, the chip, or 60pt circles; the season-ties test that described the 1.9 shape (it now also checks the worker's 1.9 table is unchanged); and the pill name and size tests.
- **Totals:** **1060** app, **955** worker, **274** Python, all passing.

### Screenshots (`docs/build51/`)

| File | Shows |
|---|---|
| `01-web-375-league-button-and-pills.png` | 375pt: the 40pt button; This week, Season, 🏆 Cabinet and Share in one row at 44pt |
| `02-web-375-past-week-links-visible.png` | 375pt: a settled past week, card scrolled: both links whole |
| `03-web-375-season-no-chip.png` | 375pt: Season mid-round, the header badge only |
| `04-web-375-whos-in-80pt.png`, `05-web-320-whos-in-80pt.png` | Who's in: 80pt circles beside the two-line pill |

## Build 50 (follow-up): bigger Who's in circles

Adam sent this as an addition to build 49, but build 49 had already been uploaded (17:57), so it shipped as build 50. Uploaded to App Store Connect at 18:03 GMT on 4 December as 1.11.0 (50), with "TestFlight Internal Only" off.

| Commit | What |
|---|---|
| `1793f75` | The change, its tests and screenshots |
| `f1d468b` | Freeze: 1.11.0 (50), cache tags `20261204d` |

- **The change:** on the Who's in screen, the two team circles at the top go from 40pt to 60pt: code text 15pt, ring 4pt, "v" 15pt.
- **Layout:** they share the row with the lock pill. On a narrow screen the pill wraps below, and the two circles always stay together.
  - **Checked:** one row at 393pt and 375pt; at 320pt the pill wraps below.
- **Unchanged:** the nudge card (its constants are byte-identical) and the small circles in the nudge preview (22pt).
- **Tests:** `test/build50.test.mjs` adds 3 tests (the markup, the CSS, nudge card and preview unchanged). Totals: **1051** app, **955** worker (no worker file changed), **274** Python, all passing.
- **Screenshots (`docs/build50/`):** `01-web-393-whos-in-60pt.png`, `02-web-375-whos-in-one-row.png`, `03-web-320-whos-in-pill-wraps.png`.

## Build 49 (follow-up): past weeks on League, "=" for every tie, Season as it stands

Uploaded to App Store Connect at 17:57 GMT on 4 December as 1.11.0 (49), with "TestFlight Internal Only" off.

| Commit | What |
|---|---|
| `b323b8b` | The three changes, their tests and screenshots |
| `08835fe` | Freeze: 1.11.0 (49), cache tags `20261204c` |

### 1. Past weeks on League → This week
- **When it shows:** when the week shown under the table has settled (step back with ‹).
- **What shows:** two buttons side by side under the table:
  - **"🏆 Week N podium ›"** opens that week's podium. "‹ League" goes back to the same week's table.
  - **"Week N games ›"** opens that week's played cards, read-only. They are the same cards as on My Picks (same component). A tap opens the mates' picks sheet with ⇧ Share, and the header reads "Week N games".
- **My Picks** stays on the current round. A tab tap, a league switch and "Full table ›" all close the games list.

### 2. Ties: one shared formatter
- **The formatter:** `placeText(rank, tied)` gives "=2nd", or "=2" in a table's position column. Two helpers feed it:
  - `weekPlaceOf`: a week's places are shared when players are level on points.
  - `seasonPlaceOf`: a season place follows the server's own rank and tie-breaks.
- **Where it's now used:**
  - The strip
  - Week complete's "You finished"
  - League's week bar, week and Season tables, and Trophy cabinet table
  - The My Leagues sheet ("Season rank: =1st")
  - The 1.10 "Your results" card
  - The week, season and cabinet share cards
- **The rule is enforced:** no other code in the app writes "=". A test checks this.
- **Visible change:** places that really are shared now show "=" where they didn't before, for example "This week =1st" for a joint week winner and "Season =1st".
- *Superseded in build 51: season places are now by points only (Adam), not the server's rank.*
- **Not changed:** the Trophy cabinet's older "Week by week" list. 1.11 doesn't show it, and the server's data for it doesn't say when a place was shared.

### 3. Season "as it stands" (Adam, 4 Dec)
- **No worker change was needed.** I checked the worker (read only) and a real-worker test: its season table already counts every game at full time, this round's included. Mid-round, Taff's season total was Matchweek 22's 5 plus Matchweek 23's 10 so far. So the points and places on the Season table, the strip's season place and the season share card were already "as it stands".
- **What changed, in the app only:**
  - While the current round is open (started, not settled), Season shows a gold **AS IT STANDS** tag. VoiceOver reads "Season as it stands, Matchweek 23 in play. Arrows since the round began".
  - Its movement arrows, on the table and the season share card, now compare against the **start of the round**. The app works the start out as the season minus this round's points, exact scores and correct results, ranked by the server's own 1.10 tie rule.
  - The worker's own arrows compare against the table before the last finished game, so mid-round they can differ.
- **After the round settles:** the tag goes, and the table and arrows are the server's, unchanged.
- **1.9 apps:** untouched. The worker isn't changed and nothing is deployed.

### Tests and screenshots
- **`test/build49.test.mjs` adds 12 tests:**
  - The past-week links appear only on a settled week. The podium's back is "‹ League". The games list shows My Picks' played cards, read-only, opening the sheet with Share. My Picks stays on the current round.
  - The formatter and both helpers, "You finished =4th", the My Leagues sheet and Season table "=", and the check that nothing else writes "=".
  - Season mid-round with 3 of 6 games settled:
    - Taff 15, Biggers 10, Kav 5, including this round's +15, on the table, the strip and the season card.
    - The AS IT STANDS tag shows.
    - The arrows are ▲2 ▼1 ▼1 since the round began.
  - After the round settles, the tag goes and the table is the server's final table.
- **Fault check:** with the start-of-round arrows switched off, two of these tests fail.
- **Existing tests updated:** a few that expected a shared place without "=".
- **Totals:** **1048** app, **955** worker, **274** Python, all passing.
- **Screenshots (`docs/build49/`):** `01-web-league-past-week-links.png`, `02-web-week-games-list.png`, `03-web-week-games-sheet.png`, `04-web-season-as-it-stands.png`.
- **Noticed, not changed:** a long date such as "Sat 28 Nov" is cut to "Sat 28 …" on a card. That is the existing 1.10 card at its fixed width, on My Picks as well.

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
2. **Last week's games leave My Picks once the next week is published.** *Resolved in build 49: League → This week, a settled week → "Week N games ›".*
   - **Why:** My Picks shows the open round, so it moves on, and with Results gone so does the in-app way to last week's mates' picks.
   - **What's left:** the podium and League's week table, using ‹ to step back.
3. **"=4th" and "4th" disagree.** *Resolved in build 49: one shared place formatter.*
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
