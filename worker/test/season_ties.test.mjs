// Season ties (build 41 follow-up): two players level on points, exact scores and
// correct results share a season rank on 1.10 ("=1", both leaders). The name only
// orders rows within a tie. A 1.9 app keeps its row numbers byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import { computeTableWithMovement, seasonRanks } from "../src/logic.js";
import { world, fx } from "./slots_harness.mjs";

const row = (nick, pts, exact, correct) => ({ uid: nick.toLowerCase(), nick, pts, exact, correct });

test("seasonRanks: level on points, exacts and correct share a rank; 1.9 numbering unchanged", () => {
  const table = [row("Deano", 34, 6, 10), row("Rich", 34, 6, 10), row("Mo", 32, 6, 8), row("Taff", 28, 4, 10)];
  assert.deepEqual(seasonRanks(table, { shareTies: true }), [1, 1, 3, 4]);
  assert.deepEqual(seasonRanks(table), [1, 2, 3, 4]);
});

test("seasonRanks: exacts, then correct results, still separate players level on points", () => {
  const table = [row("A", 20, 4, 8), row("B", 20, 3, 9), row("C", 20, 3, 7), row("D", 18, 2, 8), row("E", 18, 2, 8), row("F", 18, 2, 8), row("G", 5, 0, 5)];
  assert.deepEqual(seasonRanks(table, { shareTies: true }), [1, 2, 3, 4, 4, 4, 7]);
});

const members = [{ uid: "r", nick: "Rich", since: 0 }, { uid: "d", nick: "Deano", since: 0 }, { uid: "m", nick: "Mo", since: 0 }];
const completed = [
  { id: "m1", startMs: 1000, result: { p1: 2, p2: 0 }, voided: false },
  { id: "m2", startMs: 2000, result: { p1: 1, p2: 1 }, voided: false },
];
const picks = {
  // m1: Mo exact; Rich and Deano the right result.
  m1: { m: { p1: 2, p2: 0, ts: 900 }, r: { p1: 1, p2: 0, ts: 900 }, d: { p1: 1, p2: 0, ts: 900 } },
  // m2: Rich and Deano exact; Mo wrong.
  m2: { m: { p1: 0, p2: 1, ts: 1900 }, r: { p1: 1, p2: 1, ts: 1900 }, d: { p1: 1, p2: 1, ts: 1900 } },
};

test("computeTableWithMovement: Deano and Rich =1 on 1.10, with movement from shared previous ranks", () => {
  const shared = computeTableWithMovement(members, completed, picks, { shareTies: true });
  assert.deepEqual(shared.map((r) => [r.nick, r.pts, r.rank, r.previousRank, r.movement]), [
    ["Deano", 6, 1, 2, 1], ["Rich", 6, 1, 2, 1], ["Mo", 5, 3, 1, -2],
  ]);
  const legacy = computeTableWithMovement(members, completed, picks);
  assert.deepEqual(legacy.map((r) => [r.nick, r.rank, r.previousRank, r.movement]), [
    ["Deano", 1, 2, 1], ["Rich", 2, 3, 1], ["Mo", 3, 1, -2],
  ]);
});

test("/state: a 1.10 app gets shared season ranks; a 1.9 app's table is unchanged", async () => {
  const at = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const done = (f, result) => ({ ...f, status: "complete", result });
  const fixtures = [done(fx("PL", 13, 1, at(30), { player1: "Arsenal", player2: "Everton" }), [2, 0]),
    done(fx("PL", 13, 2, at(28), { player1: "Fulham", player2: "Burnley" }), [1, 1])];
  const w = world({ fixtures, cutoff: null, leagues: [{ code: "TIESAA", competitions: ["PL"], members: members.map((m) => ({ ...m, since: 1 })) }] });
  await w.refresh();
  const ts = (f) => Date.parse(f.startAt) - 3600e3;
  const [a, b] = fixtures;
  w.kv.store.set(`picks:${a.id}`, JSON.stringify({ m: { p1: 2, p2: 0, ts: ts(a) }, r: { p1: 1, p2: 0, ts: ts(a) }, d: { p1: 1, p2: 0, ts: ts(a) } }));
  w.kv.store.set(`picks:${b.id}`, JSON.stringify({ m: { p1: 0, p2: 1, ts: ts(b) }, r: { p1: 1, p2: 1, ts: ts(b) }, d: { p1: 1, p2: 1, ts: ts(b) } }));
  const v110 = await w.get("/state?code=TIESAA&uid=r");
  assert.deepEqual(v110.table.map((r) => [r.nick, r.pts, r.rank, r.movement]), [["Deano", 6, 1, 1], ["Rich", 6, 1, 1], ["Mo", 5, 3, -2]]);
  const v19 = await w.get19("/state?code=TIESAA&uid=r");
  assert.deepEqual(v19.table.map((r) => [r.nick, r.pts, r.rank, r.movement]), [["Deano", 6, 1, 1], ["Rich", 6, 2, 1], ["Mo", 5, 3, -2]]);
});
