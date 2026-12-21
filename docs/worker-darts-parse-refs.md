# Worker: darts frozen by a citation in the Draw (21 Dec 2026), plus the dartsapi daily budget (not deployed)

Branch `server/darts-parse-refs`, on main 2caf7e4. The live worker is `3ed1d27f` (2ce7da0).

## What users saw

Darts pages stopped updating. Football kept working: every Premier League and Championship game since 18 Dec is `complete`, and both leagues settled week `w2026-12-15`.

## Cause

Cron jobs, plan limits and the football source are all fine:

- Both crons run: `*/15` and `*/2` were seen at 11:24–11:30, `ok`, with no exceptions.
- The account is on **Workers Paid**, so there is no daily KV cap. KV writes are about 2,000–2,800 a day.
- Worker invocations logged 0 errors every day from 14 to 21 Dec.

The darts poll **rejected every new English Wikipedia revision**, with "draw round 1 has 56 matches, expected 64".

- In Section 1 of the Draw, an editor added the day reports as citations inside the bracket's First round label. One citation reads "Day One: Littler opens bid for **third** consecutive World Championship crown".
- `roundFromLabel` (parse.js) stripped HTML tags but not citation text. It read "third" and made those 8 Round 1 matches Round 3, so the counts became R1 56 and R3 24.
- A parse that fails its checks is never used, by design. Darts therefore stayed on the last good parse.

Timeline (UTC):

| Time | What happened |
|---|---|
| by 20 Dec 22:45 | Revisions with the citations fail |
| 21 Dec 02:44 | rev 1392620962 removed the citations; parsed at 02:58 (the last good parse) |
| 21 Dec 10:12 | The citations were restored; every revision since fails (1392669128 at 11:20, …) |

Results through 20 Dec had settled. 18 Dec (afternoon and evening) and 20 Dec (Round 2, both sessions) are all `final`. Today's matches (21 Dec, from 12:30 UK) would not settle until this is fixed.

## Fix

1. **Parser.** `stripRefs` removes `<ref …>…</ref>` and `<ref … />` from a bracket round label before it is read.
   - All 6 recent revisions now pass their checks, including live 1392669128.
   - The live revision is kept as a test fixture.
2. **dartsapi budget** (stats.js). The free key allows **50 calls a UTC day** (the 21 Dec email). The code assumed 500.
   - The daily budget is now 45.
   - Today's and tomorrow's matches are fetched first.
   - After a 429, no call is made until Retry-After has passed. Before, it retried every 2-minute tick: 303 refused calls by 11:30 today.
   - A tick that makes no call writes nothing. Before, it wrote one KV record every tick, about 720 a day.

## Seen, not changed

Row 21 on the English page reads `{{PDCFlag|Kim Huybrechts||avg=86.93}}`. The stray `||` splits the cell, so English names nobody on that row. The Hungarian backup fills it (Huybrechts v Muramatsu), and its result (0–3) had settled earlier.

## Tests

- `worker/test/darts_parse_refs.test.mjs`, 3 tests:
  - The live page parses 64 · 32 · 16 · 8 · 4 · 2 · 1 and passes its checks.
  - stripRefs.
  - Last year's final page is unchanged.
- `worker/test/darts_stats.test.mjs`: the daily cap test now uses 45, plus 3 new tests:
  - Retry-After hold, with no write.
  - 45 a day over many ticks.
  - Today and tomorrow first.

Results:

- Worker: 1,105 tests, 1,104 pass, 1 skipped (was 1,099, 1,098 pass).
- App: 1,204 pass plus 1 todo.
- `scripts/perf/darts_engine_parity.mjs` against main 2caf7e4: byte-identical (darts replay and football reads).

## Deploy

Needs Adam's go. Windows: before 12:30 UK, or 16:30–19:00 UK.

Checks after a deploy:

1. Version id, with crons `*/15` and `*/2`.
2. Football reads before and after identical.
3. `/darts/event` and a day view load.
4. Within 30 minutes, the darts poll stores a revision newer than 1392620962 with `bad: null`.

## Rollback

`wrangler rollback 3ed1d27f`. Cron triggers are not versioned and are unchanged.

The stats record's new `budget.retryAt` field is ignored by older code.
