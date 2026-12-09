# App Review: the darts reviewer league

Created on production on 8 December 2026, at Adam's request, for the App Review notes.

**Join code:** `WK4EDQ`. The league is called "Review League", for the Worlds 2027.

**Members:** four made-up accounts. None of them is a real person.

| Nickname | Role | uid |
|---|---|---|
| Double Top | admin (created the league) | `prem_30963001-114c-411b-8c8a-6efa56685768` |
| Treble Twenty | member | `prem_ee4e9fc8-9970-495c-8d9b-680caadada93` |
| Oche Owl | member | `prem_ad346cd1-5f40-4505-89e2-abbca8a04752` |
| Arrows Ace | member | `prem_ad257cea-d89e-4fb1-b9df-7a4da3a37da3` |

**Day 1:** Fri 11 Dec, cut-off 17:00 UTC. It was published by the admin (source `admin`) with all four matches:
- Cullen v Morris
- Hopp v Ritchie
- Littler v Kist
- de Graaf v Fidler

No picks have been made.

**A reviewer** joins with the code and any nickname. They can pick Day 1 until its first session locks. They are not the admin.

**Removal after review:** call `POST /account/delete {"uid": …}` for each uid above, starting with the admin, so the league closes.

## Removed, 9 December 2026

App Review is finished, so the league was removed with `POST /account/delete`. The three members went first and the admin last, so the league closed with no admin handover.
- All four deletes returned `ok`. The admin's delete closed `WK4EDQ`.
- `/darts/league/WK4EDQ` now returns 404, and each uid's `/darts/me` shows no nickname and no leagues.
- No reviewer or real person had joined, and no other league was touched.
