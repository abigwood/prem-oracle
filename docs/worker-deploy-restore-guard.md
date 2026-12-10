# Worker deploy: /restore rate limits (restore guard)

Status: **built and checked, NOT deployed — waiting for Adam's go.**
Live worker before this deploy: `fc20f3cc-4dc6-4eb6-8cb5-28334667a061` (code = `bb0ba32`).

## What changes

`/restore` turns a recovery code into an account. It had no limit, so at
294 recovery codes in a 117,649-code space (3 of 49 words), about 1 random guess in 400 opened someone's account.

- **Per IP:** 10 failed restores per rolling hour (IPv6 counted per /64). After
  that, every restore from that address gets `429` "Too many tries with recovery
  codes. Please try again in an hour.", with `Retry-After`. That includes a
  correct code, otherwise the limit would not stop a guess that lands.
- **Global:** 10 failed restores per rolling minute, or 60 per rolling hour,
  across everyone. Past either cap, every restore gets `429` "Too many restore
  attempts right now. Please try again in a few minutes."
- **Alert:** the first refusal in a tripped window logs one line,
  `ALERT restore-guard global cap tripped {...}`, and appends it to KV
  `ops:restore-guard:trips` (the last 50 entries are kept).
- **Successes never count.** Every attempt reserves a slot before the lookup, so
  a parallel burst cannot get past the limit, and a successful restore gives its
  slot back.
- **Guard unavailable:** `503` "Restore is unavailable right now…" with
  `Retry-After: 60`. It fails closed and never looks the code up.
- Under the limits, responses are byte-identical to before.
- No app change. Every app version shows the server's `error` text as it is.

Where it lives:
- `worker/src/restore_guard.js` (new): the counting, run in ONE dedicated
  `LeagueRegistrar` instance named `restore-guard`.
- `league_registrar.js`: forwards two new ops to it.
- `worker.js`: `restore()`.

No new Durable Object class, so no migration. Cloudflare refuses `wrangler
rollback` across a DO class migration, and a new class would have cut off both
rollback targets. Only hashed IPs are stored, never raw addresses, and rows older
than an hour are deleted.

## Checks run before the go (11 Dec 2026)

- Tests:
  - worker 1,070 of 1,071, with 1 skipped as always. That includes the 11 new
    tests in `worker/test/restore_guard.test.mjs`: the per-IP limit and its
    rolling window, successes never counting, IPv6 /64, hashed keys, the global
    minute and hour caps with exactly one alert, a 40-request parallel burst
    letting exactly 10 through, fail-closed 503, and byte-identical answers
    under the limits.
  - app 1,131 of 1,131; Python OK.
- Mutation check: with the guard disabled, 7 of the 11 tests fail; with release
  disabled, 2 fail.
- Flag parity against 1.11 (`scripts/tennis_flag_parity.mjs`): 137 of 137
  identical with flags off, and the usual 17 darts-only differences.
- `/restore` parity against the live code (`bb0ba32`), under the limits:
  - 25 of 25 responses identical: success, normalised code, wrong code, empty
    and null, each as a 1.9, 1.10, 1.11, 1.12.0 and 1.12.1 client.
  - KV identical afterwards.
- Football: no other route changed (the worker diff against `bb0ba32` is
  `restore()`, its route line and the registrar dispatch). After the deploy,
  `spot112.mjs` must give 60 of 60 identical against `after-b68.json`.
- `wrangler deploy --dry-run`: builds; the bindings are unchanged; no migration.

## Deploy (after the go)

1. `cd worker && WRANGLER_SEND_METRICS=false <wrangler> deploy`
2. Check:
   - `node docs/worker-deploy-2026-12-07-darts/spot112.mjs <out>`: 60 of 60
     against `after-b68.json`.
   - The darts reads.
   - One live wrong-code restore returns `404` "recovery code not found". It
     uses one of this IP's 10 tries.

## Rollback

- `wrangler rollback fc20f3cc-4dc6-4eb6-8cb5-28334667a061`. This is allowed
  because there was no migration.
- The `restore-guard` instance's tables and the KV key
  `ops:restore-guard:trips` stay behind; old code never reads them.
- The 1.11 target `1385d4a5` is unchanged: drop the `*/2` trigger first.
