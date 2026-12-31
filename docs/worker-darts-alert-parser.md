# Worker: darts alerts instead of freezing silently, and a parser that reads rounds by position (not deployed)

Branch `server/darts-alert`, on main 5b7ecd1. The live worker is `ce51229d` (5aa3109).

This is the follow-up to the 21 Dec freeze (docs/worker-darts-parse-refs.md).

## 1. Alert: a stuck poll pushes Adam

`worker/src/darts/ops_alert.js`, called from `pollEvent` (ingest.js).

- **Stuck spell.** It starts at the first poll that fails and ends at the next good one. A failed poll is either a revision that fails its checks or a poll that errors (Wikipedia down).
  - The spell is kept in `dpoll:<ev>:<year>` as `stuck: { since, revid, problems | error, alertedAt, notified }`.
  - The existing `bad` field still holds only the latest failure.
- **When it pushes:**
  - Once a spell has lasted **30 minutes** and a session is on. "On" means from 30 minutes before a session's first match, as the 2-minute poll already uses.
  - Then a reminder every **2 hours** while it lasts.
  - Then one "Darts updating again" push when it ends.
  - A spell outside sessions is kept and alerts when the next session nears. On 20–21 Dec that would have been 12:00 on the 21st, plus about 23:15 on the 20th during the evening session.
- **Push text.**
  - Title: "Darts not updating".
  - Body: how long it has been stuck, then the failing check. For example: "Darts has not updated for 32 min. Wikipedia revision 1392669128 rejected: draw round 1 has 56 matches, expected 64". A poll error reads "the Wikipedia poll is failing (wikipedia 503)".
- **Where it goes.** It uses the existing Apple push sender, to the device token stored under the uid in the new **`OPS_ALERT_UID`** secret. The uid is never in the repo, in logs or in chat. The push is a plain alert with no route, so a tap opens the app.
  - Pushes share one collapse id, so "updating again" replaces "not updating" on the lock screen.
- **When the push doesn't go.** No secret, no token, or Apple refuses or throws: it is retried 10 minutes later. It never fails or delays the poll.
- **Logs.** `darts.parse.stuck` and `darts.parse.recovered` are logged with `level: "error"` through `console.error`, with `pushed: true/false`.
- **Admin page.** `/admin/darts` shows a red "NOT UPDATING since …: <check>" while a spell is on.

## 2. Parser: rounds from the bracket's position

`worker/src/darts/parse.js`.

- **Rounds come from structure.**
  - The section brackets are the repeated size that holds the whole field (8 × 16 this year, 4 × 32 for the 2026 in-progress page, = 128). Their column 1 is Round 1.
  - A bracket on its own is the finals, ending at the Final, so an 8-team bracket is the quarter-finals on.
  - Labels are **only a cross-check**: a label naming another round is logged as `darts.parse.label_mismatch`, never obeyed.
  - An unknown shape (for example a single bracket on its own) still falls back to labels, as before. The checks before a parse is used are unchanged.
- **Clean before reading.** `cleanWikitext` removes HTML comments, citations (paired, self-closing, and unclosed tags) and note or maintenance templates (`{{efn}}`, `{{refn}}`, `{{sfn}}`, `{{#tag:ref}}`, `{{cn}}`, `{{clarify}}` …), with braces balanced.
  - Layout wrappers (`{{nowrap}}`, `{{nobr}}`, `{{small}}`, `{{sortname}}`) are unwrapped in cells and labels.
- **Brackets are cut out with balanced braces.** Their parameters are split at the top level, so two parameters on one line, or a template spanning lines, are read correctly.
  - `{{16TeamBracket}}`, `{{#invoke:bracket|…}}` and `{{#invoke:Bracket|…}}` are all read, with an optional `-variant` suffix.
- **Schedule cells split on `||` only outside templates and links.**
  - Row 21 (`{{PDCFlag|Kim Huybrechts||avg=86.93}}`) and row 33 (Białecki v Perez, the same typo) are now named by English itself. Before, the Hungarian backup or bracket fill covered them.
- **Headings** `== Draw ==` and `== Schedule ==` (with spaces) are found too.

### Effect on live data

- **The current live revision.** The new parser on 1392753864 (22 Dec) passes its checks and gives exactly the live snapshot's players, scores and statuses for all 127 matches (0 differences, no revision logs).
- **The 13 saved pages.** That's every saved fixture plus the six revisions from 20–21 Dec. The Draw is identical to the old parser's on all of them. The Schedule differs only in rows 21 and 33 on the 2027 pages, which are now named.

## Tests

- `worker/test/darts_parse_hardening.test.mjs`, 16 tests.
  - 12 odd-but-valid edits of the live page. Each must parse exactly as the clean page and pass its checks:
    - citations everywhere (some containing `||`);
    - `{{efn}}`, `{{cn}}` and `{{#tag:ref}}`;
    - comments;
    - no labels, wrong labels, and "Round of 128" / "Last 64" / "3rd round";
    - `{{nowrap}}` around teams;
    - two parameters on one line;
    - the template forms;
    - the finals bracket moved;
    - a stray `||` in another template;
    - spaced headings.
  - Plus: wrong labels are reported and not obeyed; every saved page reads the same by position as by label; an unknown shape falls back to labels; `splitCells` and `cleanWikitext`.
  - New fixture: `worlds2027_2026-12-20_rev1392581565.wikitext`, one of the revisions that failed on 20–21 Dec.
- `worker/test/darts_ops_alert.test.mjs`, 6 tests:
  - the 30-minute, 2-hour and recovery timing;
  - outside sessions;
  - poll errors, and the 10-minute retry;
  - the poll end to end with the 21 Dec failure rebuilt;
  - a push that throws never fails the poll;
  - `pushOperator` (secret, token, payload, collapse id).
- `worker/test/darts_parse_refs.test.mjs`: the live page now has 64 Round 1 finals (was 63, because of row 21).

Results:

- **Worker:** 1,127 tests, 1,126 pass, 1 skipped (was 1,105, 1,104 pass).
- **App:** 1,204 pass plus 1 todo (unchanged; `test_app.py` and `node --check` pass).
- **Parity:** `scripts/perf/darts_engine_parity.mjs` against main 5b7ecd1 is byte-identical, for last year's darts replay and the football reads.

## Deploy

Window: **today 16:30–19:00 UK**, with Adam's go. It is separate from the held batch, which goes tonight after 23:30 with its own rollback.

1. Note the live version (`ce51229d` expected).
2. Capture football reads before the deploy (`docs/v1.10-deploy/tools/capture.mjs`).
3. `wrangler deploy` from `worker/`.
4. `wrangler secret put OPS_ALERT_UID`. The value is piped from a private local file, never typed or printed. This creates a second version, which is the one to check.
5. Checks:
   1. Version id, with crons `*/15` and `*/2`, and `OPS_ALERT_UID` in `wrangler secret list` (name only).
   2. Football reads identical to before.
   3. `/darts/event` and a day view load.
   4. The next darts poll writes `dpoll` with `bad: null` and `stuck: null`.
   5. `push:<uid>` for the alert uid has a token (checked for presence only). If not, Adam opens the app once with notifications allowed.

## Rollback

`wrangler rollback ce51229d`. Cron triggers are not versioned and are unchanged.

- Older code ignores the new `dpoll.stuck` field and the `OPS_ALERT_UID` secret, so nothing needs cleaning.
- After a rollback, rows 21 and 33 go back to their backup and bracket-fill names. Those names are the same as English's, so nothing visible changes.

## Deployed 29 Dec 2026, 23:32 UK (Adam's go)

- `wrangler deploy` made 57cc3406. `secret put OPS_ALERT_UID` then made **3122c08c**, the live version. The value was piped from a private file and never printed.
- **Checks:**
  - Crons are `*/15` and `*/2`, and `OPS_ALERT_UID` appears in `secret list` (by name).
  - Football reads are identical before and after, all 7 (`docs/worker-deploy-2026-12-29-darts-alert/`).
  - `/darts/event` returns 200, and a darts day view returns 200 with 6 matches.
  - The first poll after the deploy (23:34:41) wrote `dpoll` on rev 1393937022 with `bad: null, stuck: null`.
  - The alert uid's `push:` record has a token (checked for presence only).
- Before the deploy, the new parser on that day's live rev 1393884152 read the Draw exactly as the old one did and passed its checks. Rows 21 and 33 are now named by English.
- **Rollback:** `wrangler rollback ce51229d`.
