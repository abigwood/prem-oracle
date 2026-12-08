// Season ties (build 41 follow-up): Deano and Rich level on points, exact scores
// and correct results. The 1.10 worker gives them one rank, so the season share
// card and the in-app Season table both show "=1", both rows gold. Before, the
// name split them (1 Deano gold, 2 Rich).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const HOUR = 3600e3;
const done = (f, result) => ({ ...f, status: "complete", result });

async function seasonFromWorker() {
  const at = (h) => new Date(Date.now() - h * HOUR).toISOString();
  const fixtures = [done(fx("PL", 13, 1, at(30), { player1: "Arsenal", player2: "Everton" }), [2, 0]),
    done(fx("PL", 13, 2, at(28), { player1: "Fulham", player2: "Burnley" }), [1, 1])];
  const members = [{ uid: "r", nick: "Rich", since: 1 }, { uid: "d", nick: "Deano", since: 1 }, { uid: "m", nick: "Mo", since: 1 }];
  const w = world({ fixtures, cutoff: null, leagues: [{ code: "TIESAA", competitions: ["PL"], members }] });
  await w.refresh();
  const ts = (f) => Date.parse(f.startAt) - HOUR;
  const [a, b] = fixtures;
  w.kv.store.set(`picks:${a.id}`, JSON.stringify({ m: { p1: 2, p2: 0, ts: ts(a) }, r: { p1: 1, p2: 0, ts: ts(a) }, d: { p1: 1, p2: 0, ts: ts(a) } }));
  w.kv.store.set(`picks:${b.id}`, JSON.stringify({ m: { p1: 0, p2: 1, ts: ts(b) }, r: { p1: 1, p2: 1, ts: ts(b) }, d: { p1: 1, p2: 1, ts: ts(b) } }));
  return { v110: await w.get("/state?code=TIESAA&uid=m"), v19: await w.get19("/state?code=TIESAA&uid=m") };
}

const app = () => load(["boardCardModel", "seasonTableD", "tableRowD", "movementD"], { uid: () => "m", leagueDisplayName: (c) => c });

test("season ties: the season share card shows Deano and Rich =1, both gold (1.10 worker)", async () => {
  const { v110 } = await seasonFromWorker();
  const m = app().boardCardModel({ ...v110, name: "Sports Media Prem" }, "season");
  assert.deepEqual(m.rows.map((r) => [r.pos, r.nick, r.leader, r.pts]),
    [["=1", "Deano", true, 6], ["=1", "Rich", true, 6], ["3", "Mo", false, 5]]);
});

test("season ties: the in-app Season table agrees — =1 Deano and =1 Rich, both leader rows", async () => {
  const { v110 } = await seasonFromWorker();
  const html = app().seasonTableD(v110);
  const rows = [...html.matchAll(/<div class="tr-d([^"]*)" role="row">\s*<span class="tr-pos" role="cell">([^<]*)<\/span><span class="tr-name" role="cell">([^<]*)/g)]
    .map(([, cls, pos, nick]) => [pos, nick, cls.includes("is-leader")]);
  assert.deepEqual(rows, [["=1", "Deano", true], ["=1", "Rich", true], ["3", "Mo", false]]);
});

test("season ties: build 51 — the 1.11 app shares on points even where the server's rank splits them; a 1.9 app's worker table is unchanged", async () => {
  const { v19 } = await seasonFromWorker();
  // The worker still ranks a 1.9 app's table by name within a tie (1, 2): untouched.
  assert.deepEqual(v19.table.map((r) => [r.nick, r.rank]), [["Deano", 1], ["Rich", 2], ["Mo", 3]]);
  // The 1.11 app's places are on points only, whatever rank arrives: =1, =1, 3, both gold.
  const m = app().boardCardModel({ ...v19, name: "Sports Media Prem" }, "season");
  assert.deepEqual(m.rows.map((r) => [r.pos, r.nick, r.leader]), [["=1", "Deano", true], ["=1", "Rich", true], ["3", "Mo", false]]);
});
