// Darts: Round 2 players from the Draw (15 Dec 2026). On the live 2027 page every
// Round 2 Schedule row is blank while the Draw already pairs 9 of them. Schedule
// match numbers do not follow the bracket's order (last year: 65 → pair 12,
// 66 → 15, 67 → 10 …), so a blank row is never filled by position. The Draw only
// completes a row that already names one player: that player's own pair.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePage, normalise } from "../src/darts/ingest.js";
import { parseDraw, parseSchedule, nameKey } from "../src/darts/parse.js";
import { eventYears } from "../src/darts/config.js";
import { FINAL_2026 } from "./darts_harness.mjs";

const E27 = eventYears().find((e) => e.year === 2027);
const E26 = eventYears().find((e) => e.year === 2026);
const LIVE = readFileSync(new URL("./fixtures/darts/worlds2027_2026-12-15_rev1391743315.wikitext", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-15T20:00:00Z");
const byNo = (out, no) => out.matches.find((m) => m.no === no);
const names = (m) => [m.p1?.name ?? null, m.p2?.name ?? null];
/** The live page with one Schedule cell of match `no` set: side 1 or 2. */
function nameIn(page, no, side, cell) {
  const re = new RegExp(`(\\| '''${no}''' \\|\\|(?: rowspan="\\d+" \\| 2 \\|\\|)? style="text-align:center;" \\|)  \\|\\|  \\|\\| (style="text-align:center;" \\|)  \\|\\|`);
  assert.ok(re.test(page), `row ${no} found blank`);
  return page.replace(re, (_, a, b) => side === 1 ? `${a} ${cell} ||  || ${b}  ||` : `${a}  ||  || ${b} ${cell} ||`);
}

test("the live page (rev 1391743315): every Round 2 Schedule row is blank; the Draw pairs 9 — none is filled by guessing", () => {
  const sch = parseSchedule(LIVE, E27.first).filter((r) => r.round === "2");
  assert.equal(sch.length, 32);
  assert.equal(sch.filter((r) => r.p1 || r.p2).length, 0);
  const r2 = parseDraw(LIVE).filter((m) => m.round === 2);
  assert.equal(r2.filter((m) => m.p1 && m.p2).length, 9);
  const out = normalise(parsePage(LIVE, E27), E27, {}, {}, NOW);
  const round2 = out.matches.filter((m) => m.round === 2);
  assert.equal(round2.length, 32);
  assert.equal(round2.filter((m) => m.p1 || m.p2).length, 0, "no row with no name gets one");
});

test("fill from the Draw: a row naming one player gets that player's Draw opponent, on the other side (either side)", () => {
  let page = nameIn(LIVE, 65, 1, "[[Luke Littler]]");
  page = nameIn(page, 70, 2, "{{PDCFlag|ENG|txt=Rob Cross}}");   // half-known pair: stays half
  page = nameIn(page, 66, 2, "[[Gary Anderson]]");
  const out = normalise(parsePage(page, E27), E27, {}, {}, NOW);
  assert.deepEqual(names(byNo(out, 65)), ["Luke Littler", "Adam Sevada"]);
  assert.deepEqual(names(byNo(out, 70)), [null, "Rob Cross"]);
  assert.deepEqual(names(byNo(out, 66)), ["Michael Smith", "Gary Anderson"], "the Schedule's side kept, the Draw fills the other");
  assert.equal(byNo(out, 65).p2.key, `n:${nameKey("Adam Sevada")}`);
  assert.equal(byNo(out, 65).p1.seed, 1);
  // Everything else about the match is the Schedule's.
  const m = byNo(out, 65);
  assert.deepEqual([m.tournamentDay, m.sessionStart, m.needSets, m.status], ["2026-12-20", "12:30", 3, "scheduled"]);
});

test("half-known stays hidden: the Draw has no opponent yet → the row keeps one player (not publishable: autoPartial needs both)", () => {
  const page = nameIn(LIVE, 70, 2, "[[Rob Cross]]");
  const m = byNo(normalise(parsePage(page, E27), E27, {}, {}, NOW), 70);
  assert.deepEqual(names(m), [null, "Rob Cross"]);
  assert.equal(!!(m.p1?.name && m.p2?.name), false);
});

test("the Schedule wins: a row naming both players is never changed by the Draw, even when the Draw pairs them differently", () => {
  let page = nameIn(LIVE, 67, 1, "[[Luke Littler]]");
  page = page.replace(/(\| '''67''' \|\| style="text-align:center;" \| \[\[Luke Littler\]\] \|\|  \|\| style="text-align:center;" \|)  \|\|/, "$1 [[Joe Cullen]] ||");
  const m = byNo(normalise(parsePage(page, E27), E27, {}, {}, NOW), 67);
  assert.deepEqual(names(m), ["Luke Littler", "Joe Cullen"]);
});

test("an admin fixture override wins over the Draw too", () => {
  const page = nameIn(LIVE, 68, 1, "[[Luke Littler]]");
  const m = byNo(normalise(parsePage(page, E27), E27, {}, { 68: { fixture: { p2: "Someone Else" } } }, NOW), 68);
  assert.deepEqual(names(m), ["Luke Littler", "Someone Else"]);
});

test("ambiguous: a player in two pairs of the same round is not used to fill", () => {
  const parsed = parsePage(nameIn(LIVE, 65, 1, "[[Luke Littler]]"), E27);
  parsed.draw = [...parsed.draw, { round: 2, p1: "Luke Littler", p2: "Joe Cullen", seed1: "1", seed2: "32", s1: null, s2: null, walkover: false }];
  assert.deepEqual(names(byNo(normalise(parsed, E27, {}, {}, NOW), 65)), ["Luke Littler", null]);
});

test("last year's finished page: the fill changes nothing (every row was named by the Schedule)", () => {
  const p = parsePage(FINAL_2026, E26);
  const t = Date.parse("2026-01-05T12:00:00Z");
  const out = normalise(p, E26, {}, {}, t);
  for (const m of out.matches) {
    const r = p.schedule.find((x) => x.no === m.no);
    assert.deepEqual(names(m), [r.p1?.name ?? null, r.p2?.name ?? null], `#${m.no}`);
  }
});
