# Worker: the held server batch (C1, C3, reveal-slot cap) — not deployed

Branch `server/held-batch`, on main 5b7ecd1 (live as worker `ce51229d`). It will be rebased onto the darts alert and parser branch (A) once A is ready, so it deploys on top of A with its own rollback.

This supersedes `docs/1.12.2-slice-c-deploy.md`, which came across with C3 and names older versions.

## What's in it

| Commit | Change |
|---|---|
| C1 | **Recovery codes from the 2,048-word list.** New codes are 3 words, 11 random bits a word (33 bits, no modulo bias). The list is `worker/src/recovery_words.js`, pinned to `docs/recovery-wordlist-candidate.txt`. The licences (BIP39 MIT, EFF CC BY 3.0 US) are in `scripts/wordlist/NOTICE.md`, with a one-line credit on `privacy.html` and `support.html`. |
| C3 | **Darts pushes** ("Day N is open", "Picks lock in 1 hour") behind `DARTS_PUSH`, **off**. `wrangler.toml` only has it commented out, and a test now proves that. With it off, the `*/2` darts tick is unchanged: nothing is queued and APNs is never called. |
| cap | **`/reveal-slot` sends every member's row**, not the first 8. `more` stays, always `0`. |

Also cherried:

- C1 keeps `/admin/recovery-reset` safe across the change. A reset started before the deploy resumes with the old list (v1). New resets use v2. A rollback refuses to resume a v2 reset (no change) instead of finishing it with a different code.
- C1 keeps old 3-of-49 codes working. `/restore` looks up whatever code it's given, and `normRecovery` leaves every new word unchanged: all 2,048 are lowercase a–z.

**Left out:** `4bab59c` (the Workers Logs `[observability]` config). Main already carries a Workers Logs comment, but this batch doesn't turn logs on.

### Older apps and the cap

1.12.1, 1.12.2 and 1.12.3 all read `rows`, `total` and `more` from `/reveal-slot`:

- **Hub (1.12.1 and 1.12.2):** shows `rows`, plus a "+`more`" line when `more > 0`. They now show everyone, with no "+N".
- **Picks card (all three):** `more = total − rows.length`, which is now 0, so the card is laid out for all rows. The card already paginates into columns.
- **1.12.3:** re-reads the round for names only when `more > 0`. It no longer needs to.

## Tests

- **Worker:** 1,135 tests, 1,134 pass, 1 skipped (main: 1,105, 1,104 pass, 1 skipped).
  - C1 brings `recovery_words.test.mjs` plus additions to `recovery_reset.test.mjs`.
  - C3 brings `darts_push.test.mjs`, plus the new `wrangler.toml` test.
  - The cap: the 11-member card now has 11 rows in order (you first), plus a 40-member test.
- **App:** 1,204 pass plus 1 todo (unchanged). `test_app.py` passes. `node --check` passes for app.js and darts.js.
- **Parity:** `scripts/perf/darts_engine_parity.mjs`, this branch against main 5b7ecd1. The darts replay and football reads are **byte-identical**. Recovery words are masked in that script, as before.

## Deploy

**Tonight after 23:30 UK only, with Adam's go.** This is a separate deploy from A, so each has its own rollback.

Before deploying, note the live version id. That is the rollback target: A's version if A went out at 16:30, otherwise `ce51229d`.

### Recovery-code check (throwaway accounts only, never a real one)

`/restore` returns a whole account (leagues, picks), so never test it with a real person's code.

1. **Before the deploy,** make throwaway account T1:
   - `POST /profile {"uid":"prem_opscheck-<random uuid>","nickname":"Ops check"}`
   - Then `GET /me?uid=<T1>` and note its code. It is 3 words from the old 49-word list.
2. **After the deploy:**
   - `POST /restore {"code":"<T1 code>"}` must return T1's uid (an old code still restores).
   - Make throwaway T2 the same way. All 3 words of its code must be in `worker/src/recovery_words.js`, and at least one outside the old 49-word list.
   - `POST /restore` with T2's code returns T2.

Notes:

- Keep the codes out of chat and logs: compare them inside a script.
- These are 2 restore calls. They are successes, so they don't count toward the restore guard's caps (only failed restores are counted).
- T1 and T2 stay in KV as 2 `user:` and 2 `recovery:` keys with no leagues. They are harmless, and can be removed later.

### Checks after the deploy

1. The new version id, with crons `*/15` and `*/2` intact.
2. Football reads before and after identical: `docs/v1.10-deploy/tools/capture.mjs <dir> <label> 1.12.3` before and after, then compare by body sha1.
3. `/darts/event` and a day view load (`darts_check.mjs`).
4. The recovery-code check above.
5. No darts push activity:
   - No `NOTIFY_QUEUE` jobs of kinds `dartsOpen` or `dartsLock`.
   - `wrangler secret list` shows no `DARTS_PUSH`. A secret would also switch it on.
6. `/reveal-slot` (next football lock slot): the hub and card show every member. No "+N" on 1.12.3.

## Rollback

`wrangler rollback <the version live before this deploy>`: A's version if A deployed at 16:30, otherwise `ce51229d`. Cron triggers are not versioned and are unchanged.

Data written by the new code that older code must still handle:

- **New-list codes minted between deploy and rollback still restore under the old code.** Old `/restore` does `normRecovery` and then reads `recovery:<code>`, with no word-list check. Old `normRecovery` (main 5b7ecd1, logic.js) is the same function, and every new word is lowercase a–z, so the lookup is the same. Accounts keep their new codes after a rollback. The app only shows the code and never checks its words.
- **A v2 `/admin/recovery-reset` in progress during a rollback** is refused by the old code (its resume-tag check fails) and nothing changes. It can be finished after redeploying. Completed resets are just `user:` and `recovery:` records and work under either version.
- **Darts pushes:** off, so nothing is queued. Older code ignores the push-claim keys (`do:`/`dopen:`) if any exist.
- **`/reveal-slot`:** no stored data. After a rollback it sends 8 rows plus `more` again, which every app already handles.
