# Worker deploy, 6 December 2026: season picks snapshot (`8441425`)

Adam gave the go to deploy. Only the worker changed: nothing was pushed, merged or put on GitHub Pages.

## Versions

| | Version | Source |
|---|---|---|
| **Old (rollback)** | `347fb3ce-55c7-4355-a116-b84382474ceb` | `release/1.10` at `e9121f2` (season ties), deployed 2026-12-03 20:34 UTC |
| **New (live, 100%)** | `1385d4a5-6c55-4389-bf8b-a94334fd23a5` | `release/1.11` at `3246419`, deployed 2026-12-06 20:58 UTC, message "v1.11 season picks snapshot 8441425 (release/1.11)" |

**Tool:** wrangler 4.171.0 via `npx`.

## Checks before deploying

- **Live version:** `wrangler deployments status` showed `347fb3ce` at 100%, the rollback id Adam gave.
- **Only change:** `worker/src` at `HEAD` is identical to `8441425`. The only other commit touching `worker/` since `e9121f2` is `9ce1d88`, and it changes a test file only (`worker/test/mates_view.test.mjs`). Nothing under `worker/` was uncommitted.
- **What it changes:** a season `/state` reads frozen picks from one KV record per competition (`picksnap:v1:<COMP>`) instead of one `picks:` key per fixture. The 15-minute cron keeps the record up to date. `SEASON_SNAPSHOT="off"` restores the old read exactly.
- **Worker tests:** 962 of 962 pass.
- **Dry run:** the same bindings as the live version (5 Durable Objects, KV, the queue, 3 variables), with no new ones; the bundle is 374 KiB.

## After the deploy

**The snapshot fills in on the cron, not at deploy time.** It adds at most 150 fixtures per competition per run.
- **21:00 cron:** filled PL (140 entries).
- **21:15 cron:** finished the Championship (228 entries).
- **Checked read-only at 21:3x:** both match the number of fixtures locked for 10 minutes or more (140 and 228).

### Timings (production, GET only, Adam's player, from this Mac, 10 runs each)

Raw output: `worker-deploy-2026-12-06/prod-reads-before.txt` (20:53) and `prod-reads-after.txt` (21:17), both from `measure.mjs`.

| Read | Before: median (p90) | After: median (p90) |
|---|---|---|
| Season `/state`, one league at a time (six leagues) | 2.77–3.03s (3.8–5.4s) | **0.95–1.08s** (1.6–2.0s) |
| Season `/state`, all six leagues at once (60 reads) | 3.63s; 22 of 60 over 4s; slowest 8.4s | **1.54s; none over 4s**; slowest 3.3s |
| Round `/state` (unchanged path) | 0.27–0.46s | 0.27–0.35s |

**Season reads are about 3× faster, but not the ~0.3s estimated in the build 52 report.**
- **Not the cause:** the snapshot is complete, so the picks reads are gone.
- **The ~1s left:** the rest of the season answer, which is about 0.7s more than a round read.
- **Next step, if wanted:** finding where that time goes needs a timed trace of the season branch.
- **What it means for the app:** a League tab refresh of all six leagues now finishes well inside the 12s background budget, and inside the old 4s one.

### 1.9 and 1.10 responses unchanged

The same 26 production responses were saved before (20:53) and after (21:17) the deploy, and compared field by field: **26 identical, 0 different**.

Each was fetched as a 1.9 app (no `appVersion`) and as a 1.10 app (`appVersion=1.10.0`):
- `/picks`
- season `/state` for each of the 6 leagues
- round `/state` for each of the 6 leagues (`w2026-12-08`)

The response bodies are not committed, because they contain other players' picks.

## Rollback

```
cd worker && npx wrangler rollback 347fb3ce-55c7-4355-a116-b84382474ceb --message "roll back season picks snapshot"
```

The `picksnap:v1:*` keys can stay: the old version never reads them.
