# Build 41 · Slice H2 report

Branch `release/1.10`. Items 4, 6, 7, 9, 10, 11, 13 and 16 of `docs/build41_spec.md`.

## Not done (as instructed)
- Nothing pushed or deployed.
- The worker is unchanged. Item 16 needed no API change: it runs on the round's reveal, which the app already reads.
- "Share my week" still shares the existing weekly results card (`drawWeeklyResultCard`). H3 replaces it with the item 14 card.
- The League tab's "⇧ Share" pill (item 17) is H3.

## What changed

| Item | Change |
|---|---|
| 4 · My Leagues sheet | **No focus ring on open.** The sheet takes focus itself (`tabindex="-1" autofocus`). If the browser still focuses something inside, it is blurred and focus moves to the sheet, so "Done" never wears iOS's ring. The ring shows only on `:focus-visible` (keyboard or Switch Control).<br>"Done" is plain green 16px text with no box.<br>There is a 14px gap under the title, and the rows are tighter (56px).<br>The sheet ends above the tab bar.<br>The same sheet serves the league switcher on League, My Picks, Results and Week complete. |
| 6 · mates' sheet | "Done" sits top right on the grip's row, and the bottom "Close" button is gone.<br>An "FT" tag follows the second circle (12px, `#5E6676` on `#ECEEF2`, 6px radius).<br>The panel ends above the tab bar and grows to just below the header. Only the picks list scrolls.<br>Nothing takes focus on open. |
| 7 · Results | **Lock bar:** one line, "Week 15 opens when Biggers picks the games", with "· we'll ping you" dropped. It is cut with "…" if long.<br>**Badges:** they read "🎯 +5". Every badge on the cards and in the mates' sheet shares one rule, 4.25rem × 1.5rem, with the colours and glow kept. A missed game is a grey "0", next to "no pick". The spoken label is still "Exact score, 5 points".<br>**Label:** "YOUR 6 GAMES · TAP ONE FOR YOUR MATES' PICKS".<br>**Bottom row:** two equal 40px buttons, "🏆 Week 14 podium ›" (gold outline) and "Share my week" (green, one line). The old podium pill under the hero is gone.<br>**Cards:** each takes a sixth of the space between the label and the buttons. The list scrolls instead of overlapping on a short screen. |
| 9 · League, table first | **Week bar:** one slim line, "YOUR WEEK · 6 of 6 picked …… Season 3rd ▼1". No big heading and no chase line.<br>**Table:** the pills are 26px; rows have 6px padding; the table fills down to the tab bar.<br>**Invite row:** "Invite · CODE · Share link › · ＋ New league" is one row at the end of the scrolling table, for every player. "＋ New league" opens Manage leagues, which the admin-only "Manage leagues" pill used to do.<br>**Pick N more games:** still shown when picks are owed, now one line, 44px. |
| 10 · admin button | One style for all states: one line, 44px, 16px bold, 12px radius, no second line.<br>**Admin, week not set:** "Set matches for Matchweek 14". The "Not picked by …? We'll pick a random 6 for you." line stays. The day range is still spoken through the button's label.<br>**Admin, league that has never published a round:** "Set your first matches".<br>**Admin, week published:** "Matchweek 14 is live ›".<br>**Player in someone else's league, all picked:** "6 of 6 picked ✓", which opens My Picks.<br>The "you usually pick N" text is gone, which also removes the 1 Dec draft-count mismatch. |
| 11 · League during the week | **Bar:** one line, the big place then the latest game, "=8th (ARS) 2-0 (EVE) · you 1-0 [+1]". The "N pts · behind …" line is removed.<br>**Mates' button:** "See mates' picks ›" is 40px, one line. |
| 13 · Week complete | The footnote is removed; the screen ends with Share the podium / Full table.<br>The podium grows to fill the screen, up to 430px. The blocks keep the 215 / 160 / 115 proportions of it, so "You finished" and the buttons sit just above the tab bar.<br>A fixed 430px pushed the buttons under the tab bar on an iPhone 17, so the height flexes. |
| 16 · Results "as it stands" | **Window by window:** Results fills in on the League tab's own settle events, `settlementWindows()` over the round's reveal, the same windows the week table's movement uses. A game counts only once its whole kick-off window is final.<br>**Until the last window settles:** the header pill is gold "AS IT STANDS · WED 22:42", the time this phone read the round. The bar names the next window: "Next results after the 23:12 game · LIV v AVL", then "Week settles after the last game · TOT v BHA 23:13".<br>**While it stands:** the hero is "YOUR WEEK SO FAR +N pts" with "=8th as it stands ›", both from completed windows only. Games to come show "v" and their kick-off in a dashed grey pill, with your pick still shown and no door to the picks. There is no podium or share row.<br>**At the last full time:** green "MATCHWEEK 14 SETTLED", the final place, and the podium + Share my week row. |

## Found and fixed on the Simulator
- **Results, settled week:** the new bottom row overlapped the sixth card, because six cards at their minimum height didn't fit above it. The minimum is now 3.5rem and the list scrolls rather than overlap.
- **"🏆 Matchweek 14 podium ›" was clipped** at half width. It now reads "🏆 Week 14 podium ›", the spec's wording, and is spoken in full as "Matchweek 14 podium".
- **The new league's bar note** ("Matchweek 14 opens when you pick the games") was cut with "…" at 16px. It is now 13px.
- **Week complete:** a fixed 430px podium put the buttons under the tab bar (see item 13).

## Tests

| Suite | Before | After |
|---|---|---|
| Client | 942 | **955** pass, 0 fail (+13: `test/build41_h2.test.mjs`) |
| Worker | 951 | **951** pass |
| Python | 274 | **274** OK |

**The worker suite briefly failed (7)** during this slice. Its `league_switch` tests lift the client's `loadRoundState`, and my first version stamped the round's read time there. The stamp now lives in `cacheRoundState`, as a non-enumerable property: it is never stored or compared, and a round restored from this phone's copy shows no time until it is read again. The worker suite is back to 951.

**Mutation-checked:**
- counting every game regardless of its window fails the item 16 test;
- removing the sheet's focus hand-off fails the item 4 test.

**Older tests updated, because the behaviour they pinned changed on purpose:**
- `slice_d_boot`, `slice_e`: the Results header, label, badges, the mates' sheet's Done, and the lock-bar wording.
- `slice_f`, `slice_p1`: the admin button's wording and one line; the auto-pick count is still checked through the deadline line, the picker and the worker's fallback.
- `slice_p2`: the week bar is one line between rounds; the invite row.
- `slice_c_boot`, `manage_leagues_behaviour`: "Invite · CODE"; Manage leagues through "＋ New league".

## Screenshots (`docs/build41-H2/`)
iPhone 17 Simulator, this commit's `app.js`, `styles.css` and `index.html` (API line pointed at the local real worker, `scripts/sim/build41_h2_server.mjs STAGE`). Kick-offs are relative to the time of the run, so the clock times are the Simulator's, not a Saturday's.

| File | Shows |
|---|---|
| `01-league-week.png` | League before the round: one-line week bar, "6 of 6 picked ✓" (player), table to the tab bar |
| `02-league-season.png` | Season view |
| `03-league-cabinet.png` | Trophy cabinet view |
| `04-my-leagues-sheet.png` | My Leagues: plain Done, no ring, ends above the tab bar |
| `05-admin-set-matches.png` | Admin, week not set: "Set matches for Matchweek 14" + the random-6 line |
| `06-admin-week-live.png` | Admin, published: "Matchweek 14 is live ›" |
| `07-admin-first-matches.png` | Admin, new league: "Set your first matches" |
| `08-league-live.png` | League live: "=8th (ARS) 2-0 (EVE) · you 1-0 +1", 40px "See mates' picks ›" |
| `09-results-3-settled.png` | Results as it stands, 3 settled |
| `10-mates-sheet.png` | The mates' sheet: Done top right, FT, ends above the tab bar |
| `11-results-5-settled.png` | Results as it stands, 5 settled: "Week settles after the last game · TOT v BHA" |
| `12-results-settled.png` | Results settled: "MATCHWEEK 14 SETTLED", podium + Share my week row |
| `13-week-complete.png` | Week complete: no footnote, podium fills to the buttons |

**Notes on the screenshots:**
- The podium shows a shared gold and a bronze, with no silver: two players tied on 17 points. That's the slice E tie rule applied to this scenario's data.
- The new league shows a cabinet entry because the local world deals it a default round. Its button state, the point of that shot, is unaffected.

`native/www` and the iOS `public` folder are not re-synced. That happens at the build 41 freeze.
