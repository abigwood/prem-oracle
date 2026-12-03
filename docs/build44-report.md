# Build 44 report (item 18 reopened, items 25 and 26)

Branch `release/1.10`. Spec: `docs/build44_items.md`, appended verbatim to `docs/build41_spec.md` in `1311d82`.

**Upload: done at 17:44 on 3 December.** 1.10.0 (44) went to App Store Connect with "TestFlight Internal Only" off. Xcode reported "Upload succeeded" and "Uploaded package is processing", and the export finished with exit 0.

The first two tries were refused (exit 70) with "Failed to Use Accounts — App Store Connect access for "Y98F87NK7D" is required". The 17:44 retry succeeded after Adam signed in again under Xcode → Settings → Accounts.

The archive is at `~/Library/Developer/Xcode/Archives/2026-12-03/PremOracle-1.10.0-44.xcarchive`.

**Not done:** nothing was pushed, merged, deployed, submitted or released. The worker is unchanged. The season tie fix (`a517843`) is still undeployed.

## Commits

| Commit | What |
|---|---|
| `b296414` | docs: build 43 report |
| `1311d82` | docs: build 44 spec additions |
| `8fa9eaf` | build44: items 18, 25, 26, tests, timing script, screenshots |
| `9e28904` | build(ios): freeze v1.10.0 (44); cache tags `20261203c`; production native sync |
| `8bbaf33` | docs: build 44 report |

## 18 · The opened pick screen, every state

**Finding the cause.** I could not make build 42/43's layout fail on the Simulator. Every state I could build held:
- iOS 27.2 and iOS 26.5;
- full MUN v COV-style data: 9° rain, venue, form dots, 36/26/38 forecast;
- opened by tapping a card in the list;
- a 10-game round where the list scrolls;
- after saving;
- after a repaint.

So I can't name the cause on Adam's phone with certainty. What I found were the fragile points the spec suspected, and build 44 removes all three:

1. **The `display: contents` chain is gone.** The screen is now one real column: main → list → open card → body → `.pk-detail`, each `flex: 1`. That is the same mechanism item 20's cards use to fill the list, which works on Adam's phone. `.pk-detail` is itself the score window, and every piece of the screen is its own direct child:
   - info line;
   - teams and form;
   - forecast;
   - lock row;
   - steppers;
   - the "Update pick" + Apple Weather group, last.

   They are spread with `justify-content: space-between`.
2. **`has-detail` was decided by the line-up ids.** It is the class that switches the whole layout on. A repaint where the league's line-up ids didn't include the open game (for example a line-up the phone didn't hold yet) dropped it silently. It now follows the cards actually drawn.
3. **Scroll position.** Opening a card now starts the screen at its top, whatever the list's or page's scroll was.

**Proof.** Full data, opened by tapping from the list, after the data had loaded: `02-iphone17-opened-full-data.png` and `04-se-opened-full-data.png`. Tests cover the full-data structure, and tapping from the list then repainting.

**Not changed:** the gap between "‹ All picks" and the hero is the fixed 8px. Every gap below the hero takes an even share of the spare height.

## 25 · Scores stay inside the card

**Card container:** `min-width: 0` and `overflow: hidden` on the card face.

**Date column:** `flex: 0 1 72px`, never wraps, shrinks first, text 13.5px.

The spec said 64px, but on the Simulator 64px cut "Thu 3 Dec" to "Thu 3 …", because it needs about 70px at that size. A text-sized column instead nudges the circles out of line between "Thu" and "Fri" rows, so it is one shared 72px.

**Circles:** 44px (11.5px code, 3px ring), in a centred middle group, so they line up down the list.

**Boxes:** 32px, flush right. Played cards use the same widths.

## 26 · Every screen opens at once

### Measuring first

`scripts/perf/measure_screens.mjs` drives the real app against the real worker (in-process) with a 4G-like 170ms round trip per request. It times each tap until content, not skeletons, is on screen, and lists the requests made meanwhile. A second run adds 2.5s to `/reveal-slot` to model a slow answer on a real phone (a Durable Object waking, production KV).

| Screen (tap → content) | Before, 4G | After, 4G | Before, slow reveal | After, slow reveal |
|---|---|---|---|---|
| **Mates' picks, first visit** | 183 ms | **27 ms** | **2688 ms** | **27 ms** |
| **Mates' picks, second visit** | 182 ms | **25 ms** | **2683 ms** | **24 ms** |
| League tab | 37 ms | 39 ms | 39 ms | 37 ms |
| My Picks tab | 39 ms | 40 ms | 38 ms | 37 ms |
| Opened played match (picks and points) | 0 ms | 0 ms | 0 ms | 0 ms |
| Opened unplayed match (pick screen) | 0 ms | 1 ms | 0 ms | 1 ms |
| Who's in | 1 ms | 1 ms | 0 ms | 1 ms |
| Results tab | 40 ms | 38 ms | 39 ms | 34 ms |
| Results → mates' sheet | 1 ms | 0 ms | 0 ms | 1 ms |
| App open, first ever (to network quiet) | 1227 ms | **1055 ms** | 1230 ms | 2642 ms\* |
| App open, again (to network quiet) | 784 ms | **620 ms** | 786 ms | 2543 ms\* |

\* "To network quiet" now includes the background prefetch of Mates' picks. The waterfall shows that nothing waits on it: every launch request starts at the same time as before.

**Why Mates' picks was slow:**
- It was the only screen with no copy on the phone ("no cache, by design").
- Every visit, the second included, waited for one `/reveal-slot` round trip, with skeletons up.
- `api()` had no timeout, so a slow or hung answer left the skeletons up for as long as it took, or for ever.

On Adam's phone that answer comes from production (a Durable Object plus KV), which the in-process worker here answers in 5–35ms. So the seconds are production worker and network time.

### The fixes (client only)

**Timeout and retry:**
- every read gets a 4s timeout and one retry;
- writes get 10s and no retry, so a join or create is never sent twice;
- a timeout is reported as "Couldn't refresh", never as "offline".

**Mates' picks opens on the last answer:**
- it opens on the server's last answer for that kick-off, then refreshes in place;
- the answer is kept per player, at most 6 kick-offs;
- it is only ever kept or shown for a kick-off already played;
- it is never built from anything but the server's `/reveal-slot` answer;
- picks stay hidden until kick-off exactly as before.

**Prefetch:** the League tab prefetches Mates' picks as soon as its "See mates' picks" button exists, which is only after a kick-off. So the first tap paints from it too: `07` shows the first tap with the network gone entirely.

**Never stuck:** a failed refresh keeps the view and adds one small "Couldn't refresh · Retry" line. When offline, the existing offline bar says it instead (one message, not two).

**Launch:** `/picks` now goes alongside the league's `/state` instead of after it, so there is one round trip less on every launch.

**Diagnostics:** Mates' picks opens are now timed in Profile's diagnostics: first paint, whether it came from the kept copy or the network, and the refresh time. No uid, league or picks are included. Copying them from Adam's phone gives real-network numbers for the worker question below.

**Targets:**
- Every screen opened before shows content in under 50ms.
- No screen can be stuck on skeletons.
- A first-ever launch settles in about 1.05s on modelled 4G, against the "under 1s" target. The rest is the chain of `/state` reads described below.

### The worker (not changed; Adam decides)

**What I couldn't measure.** Production `/reveal-slot` time can't be measured from here without a real player's id. The new diagnostics will show it from Adam's phone.

**If it's the slow part:** answer `/reveal-slot` from a KV snapshot written when the slot seals, instead of waking the reveal Durable Object on every read. That is a worker change for Adam's go.

**The remaining launch chain** is `/state` (season) → `/state` (round) → the other leagues' `/state`, one after another. One combined endpoint, or allowing the reads in parallel, would cut about 2 round trips.

## Tests

| Suite | Before | After |
|---|---|---|
| Client | 977 | **988** pass (+11: `test/build44.test.mjs`) |
| Worker | 955 | **955** pass (untouched) |
| Python | 274 | **274** OK |

**New tests:**
- **18:** the full-data structure; the flex chain and no `display: contents`; `has-detail` from drawn cards; tapped from the list, then repainted.
- **25:** the card layout.
- **26:**
  - a hung read is timed out and retried once;
  - two timeouts give up with "Couldn't refresh", and a write is never retried;
  - nothing is kept for a kick-off to come, and keeping is per player;
  - the League tab prefetches, so a first tap paints with the network gone;
  - a server error keeps the view with the line, and Retry fetches again;
  - a first-ever open is never stuck on skeletons.

**Fault check:** with the prefetch disabled, the prefetch test fails.

**Older tests updated, because these items replace their rule on purpose:**
- 44px circles: `build41_h1`, `slice_d_boot`, `slice_p2`, `compact_rows`;
- the detail is the score window: `build41_h1`, `slice_d_boot`;
- no `display: contents`: `build42`;
- Mates' picks may keep the server's answer: `matchday`;
- opening a card scrolls to top: `pickcard` C4 and one Python assertion.

**Harness:** the boot harness gained a `net` option (latency + request log) for the timing script. It also now drops the page's AbortSignal before the in-process call, because Node's `Request` rejects one from another realm.

## Release checks

- **Toolchain:** Xcode 27.2, iOS 27.2 SDK, unchanged.
- **Archive:** 1.10.0 / 44, `ITSAppUsesNonExemptEncryption` false, `APP_BUILD` `20261203c`, production API.
- **Web files:** byte-identical to the repo. `native/www` matches too.
- **Upload:** succeeded at 17:44, App Store Connect, not Internal Only (see top).

## Screenshots (`docs/build44/`)

| File | Shows |
|---|---|
| `01-iphone17-my-picks.png` | iPhone 17: 44px circles lined up down the list, whole dates, boxes inside the card |
| `02-iphone17-opened-full-data.png` | iPhone 17: CHE v BOU with weather, venue, form and forecast, tapped from the list; even gaps, "Update pick" + Apple Weather just above the tab bar |
| `03-se-my-picks.png` | iPhone SE: the same list, nothing clipped |
| `04-se-opened-full-data.png` | iPhone SE: the same full-data screen, all above the tab bar |
| `05-mates-picks-card.png` | Mates' picks for a fixture |
| `06-mates-picks-second-visit-0.3s.png` | Mates' picks 0.3s after the tap on a second visit: content, no skeleton |
| `07-mates-picks-first-tap-no-network.png` | A first tap with the server stopped: the prefetched answer paints at once (the offline bar explains) |
