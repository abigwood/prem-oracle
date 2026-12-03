# Build 45 report (items 27 and 28)

Branch `release/1.10`. Spec: `docs/build45_items.md`, appended verbatim to `docs/build41_spec.md` as "Build 45 additions" in `23e261f`, committed first.

**Upload: done at 19:05 on 3 December.** 1.10.0 (45) went to App Store Connect with "TestFlight Internal Only" off. Xcode reported "Upload succeeded" and the export finished with exit 0; Xcode's sign-in held.

The archive is at `~/Library/Developer/Xcode/Archives/2026-12-03/PremOracle-1.10.0-45.xcarchive`.

**Not done:** nothing was pushed, merged, deployed, submitted or released. The worker is unchanged. The season tie fix (`a517843`) is still undeployed.

## Commits

| Commit | What |
|---|---|
| `23e261f` | docs: build 45 spec additions (items 27, 28) |
| `6d3dcc2` | build45: Who's in enhanced + the nudge picture card (27); Results sheet "⇧ Share this result", never "0 exact" (28); tests, sim stages, screenshots |
| `4654bc4` | build(ios): freeze v1.10.0 (45); cache tags `20261203d`; production native sync |
| (this) | docs: build 45 report |

## 27 · Who's in, enhanced

**Countdown pill:** "🔒 Locks in 1h 37m", gold (#FFF4D6, 1.5px #F2C14E, #5A3D00, 13px 900), on the right of the team-circle row.
- It ticks every second while the screen is open, through the app's one lock ticker.
- A day or more away it reads "🔒 Locks Sat 12:30"; after kick-off, "🔒 Locked".
- Minutes round down, and the last minute reads "in 1m", never "in 0m".
- The old "Thu 20:00" text is gone.

**Heading:** "N of M picked", with the progress bar unchanged under it.

**Names:** chips in one white card:
- "PICKED · N" (green), then "✓ Name" chips. The "you" chip has its own colours.
- A divider, then "NOT YET · N" (#8A3D00) and grey chips.
- Chips use the spec's sizes and colours: 26px, padding 0 9px, 12px 800, no wrap inside a chip, rows wrap with 6px/5px gaps.
- The PICKED count is the heading's N, from the same count.
- With nobody picked, it reads "PICKED · 0" and "Nobody yet". With everyone picked, there is no NOT YET section and no nudge.

**Screen fills to the tab bar:** the column spreads its sections evenly (space-between), with Share (44px) and "Prem Oracle never messages your mates itself." just above the tab bar.
- On an iPhone SE, a 21-player league is taller than the screen, so the whole column scrolls. It ends cleanly on Share and the footnote just above the tab bar (`03`, `03b`).
- On an iPhone 17, 21 players fit exactly; 7 players spread to the tab bar.

**Nudge preview:** "{names}: (MUN) v (BRE) locks in 1h 37m and you're not in. 8 of 21 picked so far 👀", with 22px team circles inline.
- The names are the mates still to pick, exactly as set in the league. The sender is never named.
- The link sits on one line under it, without https://, and ends in … when too long.

**Share sends a picture card plus the text,** through the existing share sheet:
- **Card:** 1080×1920, #420A42 with the #14E77C bar along the top. League name on the left, "WHO'S IN" on the right, then:
  - the real team circles (club colours, ring and code; 34px drawn at the card's 3× scale);
  - the countdown pill;
  - "N of M picked" and the bar;
  - the "NOT YET · N" chips on a white card;
  - the footer "PREM ORACLE · Get your pick in".
- **Big leagues:** the chips shrink before they ever spill. In a very big league the last chip reads "+N more", and the NOT YET count stays the whole count.
- **Text:** "{names}: MUN v BRE locks in 1h 37m and you're not in. 8 of 21 picked so far 👀 {link}" (team codes, because chat apps can't show circles).
- **No pick ever appears:** the card is drawn only from names and counts.
- **No picture:** if one can't be had, the same text goes alone. It carries the link, so it still works when the target app drops the picture.

**One thing to know:** Spurs and Fulham play in white, so their circles are white-filled with their navy or red ring and code, exactly as in the app. They are never blank; the code and ring are always drawn.

## 28 · Results mates' sheet: "⇧ Share this result"

**The button:** green, 42px, 12px radius, 15px 900, #14E77C with a 3px #0B8A4B bottom edge.
- It sits at the foot of the sheet, under the list. Only the list scrolls, so the button stays put in big leagues.
- The sheet still ends above the tab bar (item 6).

**The card:** item 15's `drawResultCard`, the same renderer, called with a model built from the round the Results tab is showing. That makes it work in "as it stands" weeks and settled weeks alike. No second renderer was built.

**Text:** "NEW 1-1 FUL · 8 of 15 got it. Next one's LIV v AVL at 19:25 👀 {link}".
- "got it" counts everyone with points.
- The next game is the league's next one still to kick off: "at 19:25" if it's today (UK time), otherwise "on Sat at 12:30".
- With no game left, the "Next one's…" part is dropped.

**Settled games only:** the button and the share both need a game that is revealed and settled. A kicked-off, unsettled game's sheet has no button; a test opens one directly to check.

**"🎯 N exact" only when N > 0.** I checked every summary:
- **Sheet, item 15 card and the "Picks and points" head** already used `pickPointsSummary`, which never says "0 exact".
- **Week complete line** already did the same.
- **Fixed:** the older "Your results" line ("+7 pts across 1 league · 🎯 0 exact scores · …"). It now leaves the 🎯 part out at 0. That line is from the 1.9-era Results summary. Your "everywhere" rule is newer than "1.9 stays byte-identical", so I applied it; it only changes text when the count is 0.

**Two things to know:**
- **Card header:** the reused card's header says "MW14 · FT", as item 15 drew it, not "FULL-TIME". I left the renderer as it was because the item said to reuse it. Changing it to FULL-TIME is a one-line change to both shares.
- **Item 15's own share:** "Share this result" on an opened played match still sends its old text ("League · Team v Team — join league …"). Only the Results sheet uses the new wording. I can switch item 15 to it too if you want them to match.

## Tests

| Suite | Before | After |
|---|---|---|
| Client | 988 | **1004** pass (+16: `test/build45.test.mjs`) |
| Worker | 955 | **955** pass (untouched) |
| Python | 274 | **274** OK |

**New tests:**
- **27:**
  - the countdown wording (under a day, a day or more, the last minute, locked);
  - the screen's structure and counts;
  - nobody picked, and everyone picked;
  - the nudge preview (names, 22px circles, link without https://);
  - the pill and preview ticking;
  - the fill and chip CSS;
  - the card's contents, order, colours and real circles, with no picks;
  - 21 players fit the card, and a huge league ends in "+N more";
  - the native share with card plus text;
  - the text-only fallback;
  - nothing awaited before the sheet.
- **28:**
  - the button's place and CSS, with item 6 holding;
  - the share sends item 15's card and the new text;
  - the 7-player league, and no "Next one's" when nothing is left;
  - no button before a result;
  - never "0 exact".

**Older tests updated on purpose:** `build41_h1` and `slice_d_boot` pinned the old wording ("mates have picked", "Two of us are"), the 40px Share button and the "·"-separated names. Item 27 replaces all three.

**Simulator scenario:** `scripts/sim/scenario.mjs` gained two stages:
- `whos`: the first game locks in about 1h 38m; Sports Media Prem has 21 players and Five-a-side Lads has 7.
- `res45`: as s3, with Five-a-side Lads at 7 players.

**Items file:** `docs/build45_items.md` ends with a few leftover lines from item 26 after item 28. They were appended to the spec verbatim with the rest.

## Release checks

- **Toolchain:** Xcode 27.2, iOS 27.2 SDK.
- **Archive:** 1.10.0 / 45, `ITSAppUsesNonExemptEncryption` false, `APP_BUILD` `20261203d`, production API.
- **Web files:** byte-identical to the repo. `native/www` matches too.
- **Upload:** succeeded at 19:05, App Store Connect, not Internal Only.

## Screenshots (`docs/build45/`)

| File | Shows |
|---|---|
| `01-iphone17-whos-in-21.png` | iPhone 17, 21 players: pill, "8 of 21 picked", chips, nudge preview, Share just above the tab bar |
| `02-iphone17-whos-in-7.png` | iPhone 17, 7 players: the sections spread evenly to the tab bar |
| `03-se-whos-in-21-top.png` | iPhone SE, 21 players: the top of the screen |
| `03b-se-whos-in-21-scrolled.png` | iPhone SE, 21 players, scrolled: ends on Share and the footnote above the tab bar |
| `04-se-whos-in-7.png` | iPhone SE, 7 players: all on one screen |
| `05-nudge-share-sheet.png` | The share sheet preview: the card as a PNG |
| `06-nudge-card-7.png` | The generated nudge card, 7 players |
| `07-nudge-card-21.png` | The generated nudge card, 21 players |
| `08-iphone17-results-sheet-15.png` | iPhone 17, 15 players: the sheet with "⇧ Share this result" under the scrolling list |
| `09-iphone17-results-sheet-7.png` | iPhone 17, 7 players |
| `10-se-results-sheet-15.png` | iPhone SE, 15 players |
| `11-se-results-sheet-7.png` | iPhone SE, 7 players |
| `12-result-share-sheet.png` | The share sheet from the Results sheet |
| `13-result-card-15.png` | The generated result card, 15 players (item 15's renderer) |
| `14-result-card-7.png` | The generated result card, 7 players |
