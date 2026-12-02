# Build 41 · Slice H1 report

Branch `release/1.10`. Items 1, 2, 3, 5, 12 and 15 of `docs/build41_spec.md`.

## Not done (as instructed)
- Item 1's last bullet, the "All 6 played · Your week: 14 pts" lock-bar line, is not approved yet.
- Nothing pushed or deployed.
- The worker is unchanged: no API change was needed.

## What changed

| Item | Change |
|---|---|
| 1 · My Picks list | **One card renderer for every card.** Each card is a fixed 70px face (`4.375rem`), 6px apart, never stretched: played or not, weekend or midweek.<br>**Layout:** 38px circles, 32px boxes, and "Locks next" in small text above the date. The when column and the score group each have a fixed width, so circles and boxes line up down the list.<br>**Played card:** `#C8CDD6` / `#AEB5C1`. The final score sits in white boxes, and an "FT" pill is pinned 6px to their left, out of the row's flow. The slim footer, right-aligned, dark and bold, reads "You 2-1 [badge]".<br>**Removed from the list:** weather, the mates pill, and the Apple Weather credit. |
| 2 · Opened played match | The same 70px card on top. Under it, **PICKS AND POINTS · 🎯 N exact · X of Y got the result**, which never says "0 exact".<br>Picks sit in a centred 34px column and every badge is 56×24. The "you" row is `#F1E6F5` with a `#E3D2EC` border.<br>The big FINAL box, weather and the mates pill are gone.<br>Scoring and order come from one helper now shared with the Results sheet. |
| 3 · Opened pick screen | **Top to bottom:**<br>• "‹ All picks", with no lock bar or round switcher;<br>• the card enlarged (52px circles, 38px filled boxes, no "SAVED");<br>• one info line (Matchweek · 📍 venue · weather) plus the calendar ＋/✓;<br>• teams and form;<br>• the Oracle forecast, **above** the pick, showing percentages only;<br>• "🔒 Your pick is locked in" (or the tap hint) with "N of M mates picked ›", which opens Who's in;<br>• white steppers;<br>• the green `#0B7A4B` save button;<br>• **Apple's official Weather mark image + "Data sources" legal link**, shown only when there's weather.<br>The privacy boundary is unchanged: this screen never reaches the mates' picks. |
| 5 · Pick saved | **The banner is gone.** After saving, the app goes back to the list. That game's card shows green "Pick saved" (11px, `#0B7A4B`) in its top-right corner with `role="status"`; it fades over ~2.4s and is out of flow.<br>It isn't shown while the save is still in flight, and a re-render mid-fade doesn't restart it. |
| 12 · Who's in | The explainer line is removed, so the bar runs straight into PICKED / NOT YET.<br>The nudge button reads "Share": one line, 40px, 15px bold, 12px radius.<br>**Count fix:** the headline and the nudge now use one picked set, which includes this phone's own just-saved pick. |
| 15 · Share this result | A green 40px button under PICKS AND POINTS, on played games only.<br>It shares one purple 1080×1920 card (same canvas pipeline as `drawRevealCard`):<br>• header "League · MW13 · FT";<br>• (HOME) 2 – 0 (AWAY) with the summary;<br>• every player's pick and fixed-width badge, with "you" in green;<br>• the footer "PREM ORACLE · Think you can call it?" plus the join code and link.<br>One column up to 22 players, two above that. |

**About the "Fourteen of us are" bug (item 12).** The app already used one count for both lines. The off-by-one comes from the prototype's own logic: it adds "you" on top of the mates for the nudge, but not for the headline. In the app the real gap was different: a pick just saved on this phone wasn't counted until the server's list caught up. That's fixed and tested, and a 13-of-14 league reads "Thirteen of us are" (tested).

## Found and fixed on the Simulator
- **Played-card score boxes stacked vertically.** The 1.9 `.pick-row-mark` rule sets a column; the score group now forces a row.
- **The last rows of a long PICKS AND POINTS, and its Share button, were hidden behind the tab bar.** The opened list now takes its own height, so the page scrolls to the end.
- **The share card's join line ran past the right margin.** It is now fitted to the margins.

## Tests

| Suite | Before | After |
|---|---|---|
| Client | 928 | **942** pass, 0 fail (+14: `test/build41_h1.test.mjs`) |
| Worker | 951 | **951** pass (worker untouched; `v19_compat` included) |
| Python | 274 | **274** OK |

**Older tests updated, because the behaviour they pinned changed on purpose:**
- `pickcard.test.mjs`: C1–C10, rewritten from "the Next card" to the pick screen. They keep privacy, no requests, one-at-a-time and named controls.
- `compact_rows.test.mjs`, `consolidation.test.mjs`, `slicebcd.test.mjs`, `calm_launch_and_outcome.test.mjs`: the new card markup, and the opened played card is now PICKS AND POINTS.
- `slice_d_boot.test.mjs`, `slice_p2.test.mjs`: 38px circles; the mates pill moves to the opened card.
- `presentation.test.mjs`: the "no column machinery" ruling is scoped to the table exports. Items 8 and 15 bring two columns to the one-fixture cards by design.
- `test_app.py`: two checks now read "no success banner" and "the pick screen".

**Mutation-checked:** putting back the old Who's in count, or the old "Pick saved." banner, makes the new tests fail.

## Screenshots (`docs/build41-H1/`)
iPhone 17 Simulator (iOS 27.2) running this commit's `app.js` and `styles.css`, plus `index.html` with only the API line pointed at a local copy of the real worker (`scripts/sim/build41_server.mjs`). Round slots are switched on in that local world only; production stays unset.

| File | Shows |
|---|---|
| `01-mypicks-midweek.png` | Midweek round: the played card (FT 2 – 0, You 2-1 +1) over three open cards |
| `02-mypicks-weekend.png` | Weekend round: six cards on one screen, two picked |
| `03-opened-unplayed-match.png` | The pick screen (Man Utd v Brentford, 🌥 9°, Apple Weather mark) |
| `04-pick-saved.png`, `04b-pick-saved-faded.png` | "Pick saved" on the saved card, then gone |
| `05-opened-played-match.png`, `05b-…-end.png` | PICKS AND POINTS, top and end, with Share this result |
| `06-share-result-sheet.png` | The iOS share sheet with the card |
| `07-share-result-card.png` | The 1080×1920 card itself |
| `08-whos-in.png` | Who's in: 6 of 14, "Six of us are", one-line Share |

The form dots show "—" because the local world carries no team form data. The real feed has it.

`native/www` and the iOS `public` folder are not re-synced. That happens at the build 41 freeze.
