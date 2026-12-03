# Build 43 report (items 23–24)

Branch `release/1.10`. Items 23 and 24 of `docs/build41_spec.md` ("Build 43 additions", added verbatim in `f5ff5cf`).

**Status:** 1.10.0 (43) is uploaded to App Store Connect, with "TestFlight Internal Only" off. Xcode reported "Upload succeeded" at 10:53:49 on 3 Dec.

**Not done:** nothing was pushed, merged, deployed, submitted or released. The worker is unchanged. The season tie fix (`a517843`) is still undeployed.

## Commits

| Commit | What |
|---|---|
| `f5ff5cf` | docs: build 43 spec additions |
| `da364d4` | build43: items 23 and 24, tests, screenshots |
| `8b421d8` | build(ios): freeze v1.10.0 (43); cache tags `20261203b`; production native sync |

## What changed

| Item | Change |
|---|---|
| 23 · League "⇧ Share" pill | **Markup:** the pill is now the ⇧ icon plus a separate "Share" word.<br>**Narrow row** (21.75rem of row or less: iPhone SE, 13 mini): a container query hides the word and the pill becomes a 30×26 icon-only green pill. All four pills stay on one line, and the row never scrolls sideways.<br>**Fallback** for anything else, such as Larger Text: the pill may shrink, and the word then wraps onto a clipped second line, leaving the icon.<br>**Wider iPhones** keep "⇧ Share". |
| 23 · found while measuring | On the iPhone 17 the row was about 1pt too narrow for "⇧ Share". In builds 41 and 42 the pill overflowed by that 1pt where nobody could see it, so the new shrinking pill hid the word. The row's gaps are now 5px (were 6) and its sides 8px (were 10). That frees 7pt, so the iPhone 17 keeps "⇧ Share" with about 6pt to spare. |
| 24 · admin card | "Picks stay hidden until each kick-off" now reads "Hidden until each kick-off", and fits on one line on an iPhone 17. The one-line + "…" rule stays as a fallback. |

**Check for Adam: the share pill's spoken name.** Item 23 says the aria-label "stays 'Share this table'". In builds 41 and 42 it actually varied by view: "Share this week's table", "Share the season table", "Share the Trophy cabinet". Build 43 uses "Share this table" for all three, as the spec says.

## Tests

| Suite | Before | After |
|---|---|---|
| Client | 973 | **977** pass (+4: `test/build43.test.mjs`) |
| Worker | 955 | **955** pass |
| Python | 274 | **274** OK |

**What the new tests check:**
- the pill's markup and its single name;
- the narrow-row query (30px icon-only pill, word hidden) and the wrap fallback;
- the row never wraps or scrolls sideways;
- the 5px / 8px spacing;
- item 24's wording and its one-line rule.

`build42`'s wording check now expects item 24's text.

## Release checks

- **Toolchain:** Xcode 27.2, iOS 27.2 SDK, unchanged.
- **Archive:** 1.10.0 / 43, `ITSAppUsesNonExemptEncryption` false, `APP_BUILD` `20261203b`, production API.
- **Web files:** the archive's copies are byte-identical to the repo. `native/www` matches too.
- **Organizer copy:** `~/Library/Developer/Xcode/Archives/2026-12-03/PremOracle-1.10.0-43.xcarchive`.

## Screenshots (`docs/build43/`)

| File | Shows |
|---|---|
| `01-se-league-week.png`, `02-se-league-season.png`, `03-se-league-cabinet.png` | iPhone SE: four pills on one line, the share pill icon-only (30×26), in each view |
| `04-se-icon-pill-share-sheet.png` | iPhone SE: the icon-only pill opens the share sheet (Trophy cabinet image) |
| `05-iphone17-league-week.png`, `06-iphone17-league-season.png`, `07-iphone17-league-cabinet.png` | iPhone 17: "⇧ Share" in full, in each view |
| `08-iphone17-admin-week-live.png` | iPhone 17: "7 of 8 picked · Hidden until each kick-off" on one line |
