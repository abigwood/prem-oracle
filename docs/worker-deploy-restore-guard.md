# Worker deploy: /restore rate limits (restore guard)

Status: **approved by Adam with one change (global caps never lock everyone out), which is now built and checked. NOT deployed: waiting for Adam's go.**
Live worker before this deploy: `fc20f3cc-4dc6-4eb6-8cb5-28334667a061` (code = `bb0ba32`).

## What changes

`/restore` turns a recovery code into an account. It had no limit, so at
294 recovery codes in a 117,649-code space (3 of 49 words), about 1 random guess in 400 opened someone's account.

- **Per IP:** 10 failed restores per rolling hour (IPv6 counted per /64). After
  that, every restore from that address gets `429` "Too many tries with recovery
  codes. Please try again in an hour.", with `Retry-After`. That includes a
  correct code, otherwise the limit would not stop a guess that lands.
- **Global:** 30 failed restores per rolling minute, or 300 per rolling hour,
  across everyone. **A tripped cap never locks everyone out.**
  - It refuses only addresses that already failed inside that cap's window, with
    `429` "Too many restore attempts right now. Please try again in a few
    minutes." (or "…later." for the hourly cap).
  - A clean address still restores, and can still get its honest 404 for a typo;
    only after that is it refused.
  - So while a cap is tripped, each new address gets one guess.
- **Alert:** when a cap trips, one line is logged, `ALERT restore-guard global
  cap tripped {...}`, and the trip is appended to KV `ops:restore-guard:trips`
  (the last 50 entries are kept).
  - That happens once per cap and window, whether the first request after the
    trip is allowed or refused.
  - `wrangler.toml` has no logging (observability) set up, so for now the log
    line only shows under `wrangler tail`; the KV record is what can be checked
    later.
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
  - worker 1,074 of 1,075, with 1 skipped as always. That includes 15 tests in
    `worker/test/restore_guard.test.mjs`:
    - the per-IP limit and its rolling window;
    - IPv6 /64 and hashed keys;
    - **with the minute cap tripped, a clean address still restores**;
    - **an address that failed in the window is blocked** (Retry-After included)
      until the cap lifts;
    - the hourly cap blocks only addresses that failed that hour, including one
      clean this minute;
    - **exactly one alert per trip**, whether the first request after it is
      allowed or refused;
    - **successes never count**, per IP or globally (330 successes in a minute
      trip nothing);
    - a 40-request parallel burst lets exactly 10 through;
    - fail-closed 503;
    - byte-identical answers under the limits.
  - app 1,131 of 1,131; Python OK.
- Mutation check, each change caught:
  - blocking everyone when a cap trips: 2 tests fail;
  - blocking no one: 4 fail;
  - counting successes: 3 fail.
- Flag parity (`scripts/tennis_flag_parity.mjs`):
  - Against 1.11 (`1385d4a5`): 137 of 137 identical with flags off, and the
    usual 17 darts-only differences.
  - Against the live code (`bb0ba32`): 137 of 137 with flags off. With darts on,
    135 of 137: the 2 are `POST /darts/league` and `/darts/league/link`, which
    differ even when this checkout is compared against itself (random league
    codes).
  - KV operation counts are identical.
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
