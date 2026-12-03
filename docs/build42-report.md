# Build 42 report (Adam's TestFlight 41 review, items 18–22)

Branch `release/1.10`. Items 18–22 of `docs/build41_spec.md` ("Build 42 additions", added verbatim in `1127d02`).

**Status:** 1.10.0 (42) is uploaded to App Store Connect, with "TestFlight Internal Only" off. Xcode reported "Upload succeeded" at 10:31:34 on 3 Dec, and the build is processing.

**Not done:** nothing was pushed, merged, deployed, submitted or released. The worker is unchanged. The season tie fix (`a517843`) is still undeployed.

## Commits

| Commit | What |
|---|---|
| `1127d02` | docs: build 42 spec additions |
| `b9df4ee` | build42: items 18–22, tests, screenshots |
| `092e33b` | build(ios): freeze v1.10.0 (42); cache tags `20261203a`; production native sync |

## What changed

| Item | Change |
|---|---|
| 18 · opened pick screen fills the screen | **Option A.** Every element keeps its item 3 size.<br>The screen is now one full-height column. Spare height becomes equal gaps, 8px at least, between "‹ All picks", the hero, the info line, teams/form, the forecast, the lock row and the steppers.<br>"Update pick" and the Apple Weather line are one group, pinned just above the tab bar. The group sits inside the score window, so the save handler is unchanged.<br>**Short iPhone (SE, height ≤ 740pt):** only padding gives (gaps 6px, hero padding 8px, the back link's tap area 24px), so the whole screen fits with no overflow. It has about 55pt to spare, which covers the Apple Weather line. |
| 19 · picker title | `.picker-head h2` ("Edit line-up" / "Pick your fixtures") is now Inter 800, letter-spacing -0.01em, same 1.3rem size. Nothing else on the screen changed. |
| 20 · My Picks cards fill the screen | **Replaces item 1's fixed 70px.** Every card in a round shares one height: (list height − gaps) ÷ cards, at least 64px and at most 100px.<br>Circles, boxes and text keep their sizes and sit centred. A played card's result row and footer stay together. Cards stay 6px apart.<br>More games than fit at 64px scroll inside the list. A midweek of four stops at 100px and leaves a gap.<br>The compact card at the top of an opened played match stays 70px. |
| 21 · "Full-time" footer | **Replaces item 1's FT pill.** The pill beside the final-score boxes is gone.<br>A played card's footer reads "Full-time" on the left (11px, weight 900, `#3A4152`, .04em) and "You 2-1 [badge]" on the right (`#141A26`, weight 700). The divider stays.<br>The compact card on the opened played match uses the same renderer, so it has the same footer. |
| 22 · "Week N is live" fits one screen | **Spacing:** "‹ League" sits 8px under the lock bar.<br>**Banner:** padding 10px 14px, 36px tick, 20px title, 13px subline.<br>**Games card:** head padding 9px 14px. Rows are 50px and shrink to 44px when space is short; beyond that the list scrolls inside the card. Times are 14px bold; team circles stay 34px.<br>**"You can change these until the first kick-off":** padding 7px 14px.<br>**"N of M picked" card:** 17px title; "Picks stay hidden until each kick-off" on one line, cut with "…" when needed; "Who's in ›" 40px.<br>No wording changes. |
| 18 · 20 · 22 | These three screens now run to 8px above the tab bar instead of the usual 28px. |

## Item 19: where the other Georgia rules show (not changed)

| Rule | Where it shows in 1.10 |
|---|---|
| `.league-form h3` | **Visible.** Manage leagues (League → "＋ New league", or the screen you get with no leagues): the "Create a league" and "Join a league" headings. |
| `.league-card h2` | **Never drawn.** Its only renderer is the pre-1.10 League view, and the 1.10 League view returns before reaching it. |
| `.pick-section-head h3` | **Never drawn.** `pickSection()` is defined but never called. |
| `.day-card summary strong` | **Dead CSS.** Nothing in `app.js` or `index.html` uses `.day-card`. |
| `.action-card h3` | **Dead CSS.** Nothing uses `.action-card`. |

So the only Georgia text left in 1.10 is the two Manage leagues headings.

## Found on the Simulator

- **iPhone SE, opened pick screen:** the first version overflowed by about 20pt, putting "Update pick" under the tab bar even with 8px gaps. Fixed with the short-screen rule in item 18: padding gives, sizes don't.
- **About 28pt left above the tab bar** on My Picks: this was `main`'s usual bottom padding. These screens now use 8px.
- **Not fixed, not in this build's items: the League tab's "⇧ Share" pill is clipped on an iPhone SE** (build 41 · item 17). At 375pt wide the four pills don't fit on one line, and the rule says they never wrap, so the share pill shows as "Shar". See `10-se-league-share-pill-clipped.png`. It's fine on the iPhone 17. The fix needs a decision: either a narrower share pill (icon only on small screens) or a row that scrolls sideways.

## Tests

| Suite | Before | After |
|---|---|---|
| Client | 968 (965 + 3 from the tie fix) | **973** pass (+5: `test/build42.test.mjs`) |
| Worker | 955 (951 + 4 from the tie fix) | **955** pass |
| Python | 274 | **274** OK |

**New tests:**
- **18:** the bottom group's content and order, with and without weather; the full-height column CSS; the short-screen rule changes padding only; item 3's sizes are unchanged.
- **19:** Inter 800 on the picker title; the other five Georgia rules are unchanged.
- **22:** every value above; no wording changes.

**Older tests updated, because items 20 and 21 replace item 1's rules on purpose:**
- `build41_h1`: the shared, growing height; no FT pill; the Full-time footer; the compact played card.
- `compact_rows`, `calm_launch_and_outcome`, `slicebcd`: no "FT" before the final score; the footer leads with "Full-time".

## Release checks

- **Toolchain:** Xcode 27.2 (27B52), iOS 27.2 SDK, the same as builds 40 and 41.
- **Archive:** `PremOracle-1.10.0-42.xcarchive` shows 1.10.0 / 42, `ITSAppUsesNonExemptEncryption` false, `APP_BUILD` `20261203a`, and the production API.
- **Web files:** the archive's `app.js`, `styles.css`, `index.html` and `sw.js` are byte-identical to the repo. `native/www` matches too.
- **Archive copy:** saved to `~/Library/Developer/Xcode/Archives/2026-12-03/` so it shows in Organizer.
- **Upload:** `xcodebuild -exportArchive`, `method=app-store-connect`, `destination=upload`, `testFlightInternalTestingOnly=false`: Upload succeeded.

## Screenshots (`docs/build42/`)

Taken on the Simulator against the real worker running locally (`scripts/sim/build41_h2_server.mjs`, stages `s3`, `mid` and `pre`). Kick-off times are relative to when the run happened.

| File | Shows |
|---|---|
| `01-my-picks-weekend.png` | iPhone 17: three played and three open cards, one shared height (~88pt) filling to the tab bar; "Full-time" footers |
| `02-my-picks-midweek.png` | iPhone 17: a midweek of four, cards capped at 100px, a gap below |
| `03-opened-played-match.png` | The opened played match: the compact card with the "Full-time" footer, then PICKS AND POINTS |
| `04-opened-unplayed-match.png` | The opened unplayed match: equal gaps, "Update pick" just above the tab bar. No Apple Weather line here, because the Simulator has no WeatherKit forecast; the tests cover it. |
| `05-edit-lineup-title.png` | "Edit line-up" in Inter 800 |
| `06-admin-week-live.png` | iPhone 17: "Matchweek 14 is live", six games, the whole screen with no scroll |
| `07-se-opened-unplayed-match.png` | iPhone SE (3rd gen): the same pick screen, everything above the tab bar |
| `08-se-my-picks.png` | iPhone SE: six cards at about 65px, no overlap |
| `09-se-admin-week-live.png` | iPhone SE: game rows at 44px, the last two scroll inside the card; the picked card is fully above the tab bar |
| `10-se-league-share-pill-clipped.png` | iPhone SE: the build 41 "⇧ Share" pill clipped (see "Found on the Simulator") |
