# Worker: Hungarian Wikipedia as a names-only backup for darts (not deployed)

Branch `server/darts-hu-backup`, on main at 490d0d9 (which includes cb00207, live as worker `7279c916`).

## Why

On 16 Dec 2026 at 20:45 UTC, English Wikipedia (rev 1391933600) still names no Round 2 match: 0 of 32 Schedule rows. The Draw pairs 13 of the 32.
The Hungarian page (rev 29597793) is blank for Round 2 as well, so **deploying this changes nothing today**. It is there for the day Hungarian names a match before English does.

## What it does

- **Source.** `worker/src/darts/hu.js` reads the Hungarian page's Schedule ("Menetrend"). It parses match number, round and the two player names. It never reads results: scores and settling stay English-only.
- **Merge rule.** `backupNames` fills a row only when all of these hold:
  1. English's row names nobody, and no admin fixture names it.
  2. The Hungarian row has the same match number and round.
  3. Its names match English Draw players of that round, one each. Surname-first and accented spellings match too.
  4. If both are named, they are one known Draw pair. If only one is recognised, that player's single Draw pair names the opponent, as cb00207 does for English. If that opponent is unknown, the row stays hidden.
  5. Neither player is already on another English or admin row of that round, and the pair isn't on two Hungarian rows. If any of these fails, neither name is used and the row is logged as `darts.backup.skipped`.
- **Names and order.** Names and their order come from the English Draw, never from Hungarian. English's Schedule lists every pair in Draw order (126 of 126 last year, 64 of 64 so far this year), so a pick's sides (player 1 sets / player 2 sets) stay put when English catches up.
- **Numbering check.** `validateHu` runs on every Hungarian parse. It requires all 127 matches, numbered 1 to 127, with rounds that agree with English for every number. Round 1 pairs must agree by number, with at most 2 allowed to differ in spelling only (today 63 of 64: "Szakai Motomu" is Motomu Sakai). A page that fails is logged as `darts.backup.bad` and not kept.
- **Polling.**
  - Hungarian is read only while an English row with no names starts within 3 days, at most every 10 minutes: a revision check, then the page only when it changed.
  - The last good parse is kept in KV as `dhu:worlds:2027`.
  - A Hungarian failure is logged as `darts.backup.error` and never stops English's poll.
  - Only the 2027 event has `huTitle`, so last year's replay never asks.
- **Logs.** `darts.backup.filled` (no, p1, p2) and `darts.backup.skipped` (no, reason), once per change per row.

## Known limit

If Hungarian puts a real Draw pair on the wrong match number, and English later puts a different pair there, English wins. Any picks made in between then sit on that match number's new pair.

The numbering check, the Draw-pair rule and the uniqueness rule make this unlikely, but can't rule it out. Watch for `darts.backup.filled` followed by a different English pair on the same number; the admin fixture override can pin a row.

## Tests

`worker/test/darts_hu_backup.test.mjs`, 10 tests, using the live Hungarian page as a fixture (`worlds2027_hu_2026-12-16_rev29597793.wikitext`):

- The live page parses and validates, and changes nothing.
- Spelling matches.
- Fill in Draw order, logged once.
- One recognised name plus the Draw.
- Half-known stays hidden.
- English wins, and an admin fixture wins.
- Not a Draw pair, already placed, or a pair on two rows each take neither.
- Bad numbering is rejected.
- The poll's 3-day / 10-minute gate, and a Hungarian failure leaving English written.
- A bad page is not kept.

Results:

- Worker: 1,099 tests, 1,098 pass, 1 skipped (was 1,089, 1,088 pass).
- App: 1,204 pass.
- `scripts/perf/darts_engine_parity.mjs` against main 490d0d9: byte-identical (last year's darts replay and football reads).

## Deploy

Not deployed: this needs Adam's go. The earliest windows are after 23:30 UK or before 12:30 UK, never during a darts session (12:30–16:30, 19:00–23:30).

Checks after a deploy:

1. The new version id, with crons `*/15` and `*/2`.
2. Football reads unchanged (capture.mjs before and after, then compare.mjs).
3. `/darts/event` and a day view load.

## Rollback

`wrangler rollback 7279c916` (the version live now: cb00207). Cron triggers are not versioned and are unchanged.

The `dhu:` KV key and the `backup` / `loggedBackup` poll fields are ignored by older code, so nothing needs cleaning.
