# Build 41 · Slice H3 report (share images)

Branch `release/1.10`. Items 8, 14 and 17 of `docs/build41_spec.md`, plus the item 15 tidy from the H1 review.

Every card is one purple 1080×1920 image through the `drawRevealCard` pipeline (`cardCanvas` → `cardPng` → `shareCardFile`). Each has:
- the slim header (`#38003C`, green `#00FF87` bar);
- rows that fill the frame;
- the "PREM ORACLE · …" footer with the join code and link.

The worker is unchanged.

## What changed

| Item | Change |
|---|---|
| 8 · picks card | **One image for every mate.** One column up to 22 players, two above that; never "1 of 2".<br>**Header:** the league name (cut with "…") with "MW14" on the right; then small team circles, "picks locked · 15 players".<br>**Rows:** name left, pick right ("No pick" muted), "you" in green.<br>**Removed:** the big circles, the big title, the eyebrow and "1 of 2".<br>The body keeps slice E's `#180020 → #420A42` wash. |
| 8 · where the picks come from | **The worker's reveal slot sends only the first 8 picks** per game (plus a count). The round this phone already reads (`/state?period=`, the same data as the Results sheet) carries every eligible member's pick once the game has locked.<br>So the reveal screen now asks for that round. The card uses it when it holds this fixture revealed with every row; otherwise it falls back to the 8 plus "+ N more mates".<br>**No worker change, and nothing can appear early:** both sources are the server's, after lock. |
| 14 · Share my week | The header reads "Sports Media Prem · MW14", then "Taff's week · 6 games · full time".<br>"MY WEEK +12 pts" sits beside "=4th this week" (gold) and "4th season".<br>Then all six games: (HOME) score (AWAY) · you 2-1 · a fixed-width badge, with a postponed game marked "postponed".<br>Footer: "PREM ORACLE · Think you can beat that next week?". There is no exact/results summary line.<br>It is offered only once the week is settled: the button is drawn only then, and the model returns nothing before. |
| 15 · tidy | The result card's rows now grow to fill the frame, capped at 112px for a small league. Type and badge scale with the row, so 14–15 players no longer leave an empty band. |
| 17 · League "⇧ Share" pill | **Placement:** a green pill at the end of This week / Season / 🏆 Trophy cabinet. The pills never wrap (11px, padding 3px 9px).<br>**What it shares:** the highlighted view, one image each, on every League view (single league, multi-league, live weekend).<br>**Week card:** "MATCHWEEK 14 · FINAL" or "· AS IT STANDS"; every player with week points.<br>• Medals use the podium's own rule (`podiumStepsD`, slice E), as Prompt 3 overrides: 1, =2, =2, =4 → 🏆 🥈 🥈 none; 9-9-7 → 🏆 🏆 🥉.<br>• Medals appear only once the week is complete.<br>**Season card:** "SEASON · AS IT STANDS", no medals, and a frosted (.55) movement column: ▲N green, ▼N red, – grey, NEW green.<br>**Trophy cabinet card:** PLAYER · 🏆 · 🥈 · 🥉 · PODIUMS, every player in cabinet order, frosted movement, "–" for none.<br>**On every card:** leader rows are gold (`#FFE07A→#F2C14E`, `#3D2A00`, name weight 900; joint leaders all gold), "you" is green, and long names are cut with "…". |

## Found and fixed on the Simulator
- **Week card name:** it said "Sim's week", the phone's stored name. It now uses the name this league knows you by ("Taff's week").
- **Week card rows:** they left a band above the footer; they now fill it.
- **Picks card header:** the "v" between the two small circles was cramped; it is now spaced.

## Tests

| Suite | Before | After |
|---|---|---|
| Client | 955 | **965** pass (+10: `test/build41_h3.test.mjs`) |
| Worker | 951 | **951** |
| Python | 274 | **274** |

**Updated older tests:**
- `slice_e`: the picks card's footer is now the one-line "PREM ORACLE · Think you can call it?".
- `build41_h2`: Share my week's title.

## Screenshots (`docs/build41-H3/`)

| File | Shows |
|---|---|
| `01-picks-screen.png`, `02-picks-share-sheet.png`, `03-picks-card.png` | Mates' picks: the screen, the share sheet, the card (all 15 players) |
| `04-result-share-sheet.png`, `05-result-card.png` | Share this result: 15 players filling the card |
| `06-week-share-sheet.png`, `07-week-card.png` | Share my week |
| `08-league-share-pill.png` | The League tab: four pills on one line |
| `09-league-{week,season,cabinet}-share-sheet.png`, `10-league-{week,season,cabinet}-card.png` | The three League shares and their cards |
