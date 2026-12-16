# Darts: Round 2 "Draw not out" — diagnosis and fix (15 Dec 2026)

Branch `server/darts-bracket-fill` (from main `f3c5175`). **Not deployed.**

## Diagnosis

The live Wikipedia page was checked at rev 1391743315 (15 Dec, ~20:45). That page is now the test fixture `worker/test/fixtures/darts/worlds2027_2026-12-15_rev1391743315.wikitext`.

- **Schedule section:** all 32 Round 2 rows (matches 65–96, 20–23 Dec) are blank. No row names either player.
- **Draw (bracket) section:** 9 Round 2 pairs have both players known, and 11 have one player.

  Both players known:
  - Littler v Sevada
  - Cullen v S. Williams
  - Dekker v White
  - Greaves v Clemens
  - Drayton v de Graaf
  - Gilding v Muramatsu
  - Anderson v M. Smith
  - Zonneveld v Nebrida
  - Nijman v Hopp

- **Our feed:** the worker builds each match from its Schedule row. Its own `normalise()` run on this page gives `p1 = p2 = null` for all 32, so `drawn = 0` and autoPartial publishes nothing.

  I couldn't read the live league day views: they need a member's uid or the admin token, and I didn't use Adam's.

**No link between Schedule match numbers and bracket slots.** Last year's page (`worlds2026_live`) shows the order of play is not the bracket order:
- match 65 was bracket pair 12
- 66 was pair 15
- 67 was pair 10
- 68 was pair 16
- and so on.

The 2027 page gives no other link: the rows have no names, comments or "winner of" notes. Filling a blank row from the bracket would put a pair on a guessed day and session, with the wrong lock time.

## The fix on the branch (no guessing)

`normalise()` in `worker/src/darts/ingest.js`:
- When a Schedule row names exactly one player, the Draw fills the other side from that player's own pair: same round, exactly one pair holding that player.
- The Schedule wins whenever it names both players, and an admin fixture override wins too.
- A half-known pair stays half-known, so autoPartial still waits for both players.
- A row with no name stays blank.

This fills rows only when the page names one player per row. It does **not** fill today's rows, which name nobody.

**Getting Round 2 published before Wikipedia fills its Schedule** needs the official order of play: which pair plays in match 65, 66 and so on. Once that's known, the admin page's existing **fixture** override (`/admin/darts/api/override`, `action: "fixture"`, `fixture: { p1, p2 }`) sets the players per match number. It needs the admin token but no deploy.

## Tests

New file `worker/test/darts_bracket_fill.test.mjs`, 7 tests:
- the live page: nothing filled by guessing
- fill from the Draw, on either side
- half-known stays hidden
- the Schedule wins
- an admin fixture wins
- an ambiguous pair is not used
- last year's page is unchanged

Suite results:
- Worker: 1,088 pass, 1 skipped (was 1,081).
- App: 1,164 pass (main's count, unchanged).
- Python: 274 OK.

Football is untouched: the only source change is `worker/src/darts/ingest.js`, and the football byte-identical guards pass.

## Deploy (only on Adam's go)

- Deploy only outside darts sessions (12:30–16:30, 19:00–23:30 UK). The earliest window is after 23:30.
- Adam has asked for server changes to be batched. This could go with the held batch (C1, C3, the reveal-slot cap) or on its own, as Adam decides.

## Rollback

`wrangler rollback 80a4a320` (the live version before this).

Cron triggers are unchanged by this branch.

After a rollback, the next darts tick re-normalises from the stored parse:
- Any player filled from the Draw disappears from its match again until the Schedule names them.
- Picks already saved stay, keyed by match id. Those matches just show no players again.
