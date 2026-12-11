# Worker deploy, 11 Dec 2026: 1.12.2 Slice A darts fields and Workers Logs

Adam's go: the Slice A darts fields only, finished by 16:00, with no worker
changes 18:00–23:30. Recovery codes (C1) and darts pushes (C3) are on hold
until after the weekend.

| Time (UTC) | Version | What |
|---|---|---|
| 12:16 | `3a9df18f-5a80-451f-b133-149515d65ee6` | Darts players' `country`, summary days' `drawn` and the asker's `myPoints` (all additive); `[observability] enabled` (Workers Logs) |
| 12:34 | `80a4a320-bba5-4899-9678-b7820e93abb8` | A parse saved by an older build (no `countries`) is read again once at the same revision |

Before these: `51e294aa` (the restore guard).

## Rollback

`wrangler rollback 51e294aa-ecb7-4063-ac3f-4227b2563469`. Nothing to undo in KV:
the stored parse and snapshot only gained fields that the older code ignores.
There was no DO migration. Older targets are unchanged: `fc20f3cc`, and 1.11
`1385d4a5` (drop the `*/2` trigger first).

## Checks

**Before (release/1.12.2 + the Workers Logs commit):**
- worker 1,081 passed, with 1 skipped as always;
- parity against the live code: 137 of 137 with flags off. With darts on, 135 of
  137: the two random-code darts creates, which also differ self against self.
  KV operations identical;
- against 1.11: 137 of 137;
- darts engine: 58 of 58 with the three new fields stripped;
- `/restore`: 25 of 25;
- the live Worlds page at revision 1390906120 parses cleanly, and all 128
  players have a country.

**After:**
- football reads 60 of 60 identical, against just before and against build 68;
- public darts reads 5 of 5;
- crons `*/15`, `*/2` and the notify queue intact.

**Flags in live data:** the stored parse was made at 11:30, by the old code, of
the latest revision. So the first deploy alone left it without countries until
the next page edit, which is why TestFlight 71 showed no flags at 12:23. The
12:34 fix re-reads it once. At the 13:00:41 poll, all 64 matches with both
players known had both countries (e.g. Hopp GER v Ritchie SCO).

**Workers Logs:** free at our volume on either plan (Paid includes 50 GB a month;
Free stops logging at 0.5 GB a day rather than charging). Every request is
logged, including request URLs, which contain uids.
