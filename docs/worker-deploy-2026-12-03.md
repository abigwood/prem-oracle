# Worker deploy, 3 December 2026: season ties (`a517843`)

Adam gave the go to deploy. Only the worker changed: nothing was pushed, merged or put on GitHub Pages.

## Versions

| | Version | Source |
|---|---|---|
| **Old (rollback)** | `2a72c63b-f039-4b70-9332-67ae680bb992` | `4223594`, deployed 2026-12-01 22:17 UTC |
| **New (live, 100%)** | `347fb3ce-55c7-4355-a116-b84382474ceb` | `release/1.10` at `e9121f2`, deployed 2026-12-03 20:34 UTC, message "v1.10 season ties a517843 (release/1.10)" |

**Tool:** wrangler 4.171.0 via `npx` (the 1 December deploy used 4.170.0).

## Checks before deploying

- **Live version:** `wrangler deployments status` showed `2a72c63b` at 100%.
- **Only change:** `git log 4223594..HEAD -- worker/` lists `a517843` alone; nothing under `worker/` was uncommitted.
- **What it changes:** `worker/src/logic.js`, `worker/src/worker.js` and `worker/test/season_ties.test.mjs`. A 1.10 app's season table now gives players level on points, exact scores and correct results the same rank. A 1.9 app is unchanged.
- **Worker tests:** 955 of 955 pass.
- **Dry run:** the same bindings as the live version, with no new ones; the bundle is 369 KiB.

## Smoke test (production, GET requests only, nothing written)

Requests were made as Adam's player, the same way as `docs/v1.10-deploy/tools/capture.mjs`.

| Check | Result |
|---|---|
| `/me` | 200; the same 6 leagues as before the deploy |
| `/state` season, Massive Prem | 200; 11 rows; ranks the same as before. Nobody is level, so there was no tie to share. |
| `/state` season, Burtons Premier (1.10 app) | jinpachi ego and Luke (0 pts, 0 exact, 0 correct) were 6 and 7; **now both are 6** |
| Same league, level on points only | Spreadsheet Phil and Adam (48 pts; exacts 5 v 2) stay **1 and 2** |
| Burtons Premier as a 1.9 app (no `appVersion`) | still 6 and 7; the 1.9 table is unchanged |
| Every other league (BVW Premier, Barasti Prem, Dob3 Conf., Sports Media Prem) | 200; no rank changes |

## Rollback

```
cd worker && npx wrangler rollback 2a72c63b-f039-4b70-9332-67ae680bb992 --message "roll back season ties"
```
