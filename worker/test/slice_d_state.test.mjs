// v1.10 Slice D — the new /state fields: the Trophy cabinet table (Olympic
// order, movement only when a round settles), who has picked (never what), and
// each round slot's official rounds. All 1.10-only: a 1.9 request sees none.
import test from "node:test";
import assert from "node:assert/strict";
import { cabinetTable, officialRoundsOf, pickedByFor } from "../src/slice_d.js";
import { world, SEASON, A, PL1, PL2, PL3, E1, E2 } from "./slots_harness.mjs";

const done = (id, result, startAt) => ({ id, matchday: 1, startAt, status: "complete", result, period: "1" });

test("officialRoundsOf names each competition's matchweek once, PL first", () => {
  const list = [{ id: "elc-2026-27-3101-x", matchday: 31, startAt: "2027-02-06T12:00:00Z" },
    { id: "pl-2026-27-2301-x", matchday: 23, startAt: "2027-02-06T15:00:00Z" },
    { id: "pl-2026-27-2302-x", matchday: 23, startAt: "2027-02-06T17:00:00Z" }];
  assert.equal(officialRoundsOf(list), "PL MW23 · ELC MW31");
  assert.equal(officialRoundsOf(list.slice(1)), "PL MW23");
});

test("cabinetTable: Olympic order, ties shared, movement against the round before, NEW for a joiner", () => {
  const members = [{ uid: "a", nick: "Ann" }, { uid: "b", nick: "Bob" }, { uid: "c", nick: "Cat" }, { uid: "d", nick: "Dee", since: Date.parse("2027-01-12T16:00:00Z") }];
  const fixtures = [
    { ...done("f1", [1, 0], "2027-01-02T15:00:00Z"), matchday: 1, period: "1" },
    { ...done("f2", [2, 2], "2027-01-12T15:00:00Z"), matchday: 2, period: "2" },
  ];
  const picks = {
    f1: { a: { p1: 1, p2: 0, ts: 1 }, b: { p1: 2, p2: 0, ts: 1 }, c: { p1: 0, p2: 1, ts: 1 } },
    f2: { c: { p1: 2, p2: 2, ts: 1 }, b: { p1: 1, p2: 1, ts: 1 }, d: { p1: 0, p2: 3, ts: 1 }, a: { p1: 0, p2: 2, ts: 1 } },
  };
  const { rows, settledPeriod } = cabinetTable(members, fixtures, picks);
  assert.equal(settledPeriod, "2");
  const by = Object.fromEntries(rows.map((r) => [r.uid, r]));
  // Week 1: Ann gold, Bob silver, Cat bronze. Week 2: Cat gold, Bob silver, Ann/Dee bronze-or-none.
  // Ann and Cat each have a gold: they share first place (=1), by name.
  assert.deepEqual(rows.slice(0, 2).map((r) => [r.uid, r.rank, r.tied]), [["a", 1, true], ["c", 1, true]], JSON.stringify(rows));
  assert.equal(by.c.movement, 2, "Cat was third before the latest round settled");
  assert.equal(by.b.rank, 3, "two silvers sit below one gold");
  assert.equal(by.d.movement, null, "joined after week 1: NEW");
  assert.equal(typeof by.a.movement, "number");
  // Ranks follow golds, then silvers, then bronzes.
  for (let i = 1; i < rows.length; i++) {
    const [x, y] = [rows[i - 1], rows[i]];
    assert.ok(x.gold > y.gold || (x.gold === y.gold && (x.silver > y.silver || (x.silver === y.silver && x.bronze >= y.bronze))));
  }
});

test("cabinetTable with nothing settled: every row, no medals, no movement", () => {
  const { rows, settledPeriod } = cabinetTable([{ uid: "a", nick: "A" }], [{ id: "f", matchday: 1, startAt: "2027-01-01T15:00:00Z", status: "upcoming" }], {});
  assert.equal(settledPeriod, null);
  assert.deepEqual(rows.map((r) => [r.uid, r.podiums, r.movement]), [["a", 0, null]]);
});

test("pickedByFor names who, never what; skips finished games and pre-void picks", () => {
  const out = pickedByFor(["x", "y", "z"], [
    { id: "x", status: "upcoming" }, { id: "y", status: "complete", result: [1, 0] }, { id: "z", status: "upcoming", pickAfter: 100 },
  ], { x: { a: { p1: 1, p2: 0, ts: 5 }, b: { p1: null, p2: null } }, z: { a: { p1: 1, p2: 1, ts: 50 }, b: { p1: 0, p2: 0, ts: 500 } } },
  [{ uid: "a" }, { uid: "b" }, { uid: "c" }]);
  assert.deepEqual(out, { x: ["a"], z: ["b"] });
});

test("/state carries the fields for 1.10, and NONE of them for a 1.9 app", async () => {
  const s = world({ fixtures: SEASON(), leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "a" }, { uid: "b" }] }] });
  await s.refresh();
  const r = await s.post("/league/slate", { uid: "a", code: "MIXAAA", period: A, mode: "custom", fixtureIds: [PL1, PL2, E1] });
  assert.equal(r.status, 200);
  await s.post("/pick", { uid: "b", matchId: PL1, p1: 1, p2: 0 });
  const v110 = await s.get("/state?code=MIXAAA&uid=a");
  assert.equal(v110.slotRounds[A], "PL MW23 · ELC MW31");
  assert.deepEqual(v110.pickedBy[PL1], ["b"]);
  assert.deepEqual(v110.pickedBy[E1], []);
  assert.equal(v110.memberCount, 2);
  assert.equal(v110.cabinetTable.length, 2);
  const v19 = await s.get19("/state?code=MIXAAA&uid=a");
  for (const key of ["slotRounds", "pickedBy", "memberCount", "cabinetTable", "cabinetSettledPeriod"]) assert.ok(!(key in v19), `${key} leaked to 1.9`);
  void PL3; void E2;
});
