// v1.12 darts: head to head (dartsapi, free key) and the Oracle forecast on the day view.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSchedule } from "../src/darts/parse.js";
import { previousAverage, enrichDay, statsTick, readH2H, pickPlayer, dstatsKey, h2hFor } from "../src/darts/stats.js";
import { dparseKey, dsnapKey } from "../src/darts/ingest.js";

const SCHED = parseSchedule(readFileSync(new URL("./fixtures/darts/worlds2026_final.wikitext", import.meta.url), "utf8"), "2025-12-11");
const kv = (init = {}) => {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return { m, get: async (k, t) => (m.has(k) ? (t === "json" ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); } };
};
const row = (no) => SCHED.find((r) => r.no === no);

test("Schedule averages: every played match of last year has both; none before a match is played", () => {
  const played = SCHED.filter((r) => r.s1 != null && !r.walkover);
  assert.equal(played.length, 126);
  assert.ok(played.every((r) => r.a1 != null && r.a2 != null));
  assert.deepEqual([row(3).a1, row(3).a2], [101.54, 95.25]);
  const live = parseSchedule(readFileSync(new URL("./fixtures/darts/worlds2027_2026-12-07.wikitext", import.meta.url), "utf8"), "2026-12-11");
  assert.ok(live.every((r) => r.a1 == null && r.a2 == null));
});

test("previous average: the player's last completed match at this event before this one", () => {
  const m79 = row(79);   // Littler's second match; his first was no. 3 (101.54)
  assert.equal(previousAverage(SCHED, "Luke Littler", 79, m79.date), 101.54);
  assert.equal(previousAverage(SCHED, "Luke Littler", 102, row(102).date), 97.15);
  assert.equal(previousAverage(SCHED, "Luke Littler", 3, row(3).date), null, "first match: nothing before it");
});

const match = (no, extra = {}) => { const r = row(no); return { id: `w-${no}`, no, tournamentDay: r.date, needSets: extra.needSets ?? 3, status: "scheduled", p1: { name: r.p1.name }, p2: { name: r.p2.name }, ...extra }; };

test("the day view: this week's averages first, then their meetings' averages, else head to head alone", async () => {
  const pair = (a, b) => [a, b].map((n) => n.toLowerCase()).sort().join("|");
  const env = { KV: kv({
    [dparseKey("worlds", 2026)]: { schedule: SCHED },
    [dstatsKey("worlds", 2026)]: { pairs: {
      [pair("Luke Littler", "David Davies")]: { meetings: 3, wins: { "luke littler": 3, "david davies": 0 }, avgs: null, at: 0 },
      [pair("Kim Huybrechts", "Arno Merk")]: { meetings: 2, wins: { "kim huybrechts": 1, "arno merk": 1 }, avgs: { "kim huybrechts": 94, "arno merk": 90 }, at: 0 },
      [pair("Michael Smith", "Lisa Ashton")]: { meetings: 0, at: 0 },
    } },
  }) };
  const body = { matches: [match(79), match(1), match(2), match(3, { status: "final" })] };
  await enrichDay(env, "worlds", 2026, body);
  const [m79, m1, m2, m3] = body.matches;
  assert.deepEqual(m79.h2h, { meetings: 3, p1Wins: 3, p2Wins: 0 });
  assert.equal(m79.forecast.basis, "Based on averages this week");           // both played no. 3 / their first match
  assert.ok(m79.forecast.p1Pct > 50);
  assert.equal(m1.forecast.basis, "Based on averages in their meetings");   // first round: no averages this week yet
  assert.deepEqual(m2.h2h, { meetings: 0, p1Wins: 0, p2Wins: 0 });
  assert.equal(m2.forecast, undefined, "first round, no meeting averages: head to head only");
  assert.equal(m3.h2h, undefined); assert.equal(m3.forecast, undefined, "finished: nothing added");
});

test("reading dartsapi: wins from the meetings or the players' records; averages only when both are there", () => {
  const a = readH2H({ meetings: 3, matches: [{ winner: { player_id: "pl_A" } }, { winner: { player_id: "pl_A" } }, { winner: { player_id: "pl_B" } }] }, "pl_A", "pl_B", "a", "b");
  assert.deepEqual(a, { meetings: 3, wins: { a: 2, b: 1 }, avgs: null });
  const b = readH2H({ data: { meetings: 7, matches: [], players: [{ player_id: "pl_A", wins: 5, average: 99.1 }, { player_id: "pl_B", wins: 2, average: 95.4 }] } }, "pl_A", "pl_B", "a", "b");
  assert.deepEqual(b, { meetings: 7, wins: { a: 5, b: 2 }, avgs: { a: 99.1, b: 95.4 } });
  assert.deepEqual(readH2H({ meetings: 0, matches: [] }, "x", "y", "a", "b"), { meetings: 0, wins: { a: 0, b: 0 }, avgs: null });
  // The live shape (7 Dec 2026): wins and average per player; best_average is never used.
  const live = { data: { meetings: 1, matches: [], players: [
    { player_id: "pl_L", name: "Luke Littler", wins: 1, average: 106.12, meetings_with_average: 1, best_average: 106.12 },
    { player_id: "pl_K", name: "Christian Kist", wins: 0, average: null, meetings_with_average: 0, best_average: 111.0 } ] } };
  assert.deepEqual(readH2H(live, "pl_L", "pl_K", "l", "k"), { meetings: 1, wins: { l: 1, k: 0 }, avgs: null }, "one side without an average: no averages");
  live.data.players[1].average = 90.55;
  assert.deepEqual(readH2H(live, "pl_L", "pl_K", "l", "k").avgs, { l: 106.12, k: 90.55 });
  assert.equal(readH2H({ unexpected: true }, "x", "y", "a", "b"), null);
  assert.equal(pickPlayer({ data: [{ player_id: "pl_1", name: "Gian van Veen" }, { player_id: "pl_2", name: "Gian van Veen Jr" }] }, "Gian van Veen"), "pl_1");
  assert.equal(pickPlayer({ data: [{ player_id: "pl_1", name: "A" }, { player_id: "pl_2", name: "B" }] }, "C"), null);
});

function fakeApi({ h2hStatus = 200, rateAfter = Infinity } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, auth: init.headers.authorization });
    const json = (o, status = 200) => ({ status, ok: status === 200, headers: new Map([["retry-after", "30"]]), json: async () => o });
    if (calls.length > rateAfter) return json({ error: "rate_limited" }, 429);
    const u = new URL(url);
    if (u.pathname.endsWith("/players")) { const q = u.searchParams.get("q"); return json({ data: [{ player_id: `pl_${q.replace(/\W/g, "").slice(0, 6)}`, name: q }] }); }
    if (u.pathname.endsWith("/head-to-head")) return h2hStatus === 200 ? json({ meetings: 1, matches: [{ winner: { player_id: u.searchParams.get("player_id") } }] }) : json({ error: "upgrade_required" }, h2hStatus);
    return json({}, 404);
  };
  return { calls, fetchImpl };
}
const snapEnv = (key = "da_live_test") => {
  const ms = [];
  for (let i = 0; i < 20; i++) ms.push({ no: i + 1, tournamentDay: "2026-12-11", status: "scheduled", p1: { name: `Player A${i}` }, p2: { name: `Player B${i}` } });
  return { DARTSAPI_KEY: key, KV: kv({ [dsnapKey("worlds", 2027)]: { matches: ms } }) };
};
const E = { key: "worlds", year: 2027 };
const NOW = Date.parse("2026-12-10T12:00:00Z");

test("fetching: only with the key, the key in a header, at most 12 calls a tick, a pair refreshed at most daily", async () => {
  assert.deepEqual(await statsTick(snapEnv(""), E, NOW, { fetchImpl: async () => { throw new Error("no call without a key"); }, log: () => {} }), { status: "no-key" });
  const env = snapEnv();
  const api = fakeApi();
  const r = await statsTick(env, E, NOW, { fetchImpl: api.fetchImpl, log: () => {} });
  assert.equal(r.calls, 12);
  assert.ok(api.calls.every((c) => c.auth === "Bearer da_live_test" && !c.url.includes("da_live")), "the key only in the header");
  assert.equal(r.fetched, 4);                                     // 3 calls a new pair
  const again = await statsTick(env, E, NOW + 60e3, { fetchImpl: api.fetchImpl, log: () => {} });
  assert.equal(again.fetched, 4, "the next tick carries on, not repeating the first four");
  const stats = JSON.parse(env.KV.m.get(dstatsKey("worlds", 2027)));
  assert.equal(stats.budget.n, 24);
  assert.ok(h2hFor(stats, { p1: { name: "Player A0" }, p2: { name: "Player B0" } }));
  // Every pair cached: a day later only refreshes; within the day, nothing.
  for (let t = 2; t < 10; t++) await statsTick(env, E, NOW + t * 60e3, { fetchImpl: api.fetchImpl, log: () => {} });
  const n = api.calls.length;
  const idle = await statsTick(env, E, NOW + 3600e3, { fetchImpl: api.fetchImpl, log: () => {} });
  assert.equal(idle.calls, 0); assert.equal(api.calls.length, n);
});

test("fetching: a 429 ends the tick; a 402 is recorded and not retried; 45 a day at most (the free key's 50)", async () => {
  const rl = fakeApi({ rateAfter: 2 });
  const r = await statsTick(snapEnv(), E, NOW, { fetchImpl: rl.fetchImpl, log: () => {} });
  assert.equal(r.stop, "rate"); assert.equal(rl.calls.length, 3);
  const env = snapEnv();
  const plan = fakeApi({ h2hStatus: 402 });
  await statsTick(env, E, NOW, { fetchImpl: plan.fetchImpl, log: () => {} });
  assert.equal(plan.calls.filter((c) => c.url.includes("head-to-head")).length, 1, "one 402, then no more head-to-head calls that day");
  const capped = snapEnv();
  await capped.KV.put(dstatsKey("worlds", 2027), JSON.stringify({ pids: {}, pairs: {}, budget: { date: "2026-12-10", n: 45 } }));
  const c = await statsTick(capped, E, NOW, { fetchImpl: fakeApi().fetchImpl, log: () => {} });
  assert.equal(c.calls, 0); assert.equal(c.stop, "day");
});

// 21 Dec 2026: the free key is 50 calls a UTC day (it was assumed 500). A 429 was
// retried every 2-minute tick — 300+ refused calls a day — and every tick wrote KV.
test("a 429 holds every call until its Retry-After; a tick that calls nothing writes nothing", async () => {
  const env = snapEnv();
  const rl = fakeApi({ rateAfter: 0 });   // refused at once, Retry-After 30 s
  const r = await statsTick(env, E, NOW, { fetchImpl: rl.fetchImpl, log: () => {} });
  assert.equal(r.stop, "rate"); assert.equal(rl.calls.length, 1);
  let writes = 0;
  const put = env.KV.put;
  env.KV.put = async (...a) => { writes++; return put(...a); };
  const held = await statsTick(env, E, NOW + 20e3, { fetchImpl: rl.fetchImpl, log: () => {} });
  assert.equal(held.calls, 0); assert.equal(held.stop, "rate"); assert.equal(rl.calls.length, 1, "no call inside Retry-After");
  assert.equal(writes, 0, "nothing written");
  const ok = fakeApi();
  const resumed = await statsTick(env, E, NOW + 31e3, { fetchImpl: ok.fetchImpl, log: () => {} });
  assert.ok(resumed.calls > 0, "calls resume after Retry-After");
});

test("45 calls a UTC day at most, over many ticks; the next UTC day starts again", async () => {
  const env = snapEnv();
  const api = fakeApi();
  for (let t = 0; t < 20; t++) await statsTick(env, E, NOW + t * 120e3, { fetchImpl: api.fetchImpl, log: () => {} });
  assert.equal(api.calls.length, 45);
  const next = await statsTick(env, E, Date.parse("2026-12-11T00:02:00Z"), { fetchImpl: api.fetchImpl, log: () => {} });
  assert.ok(next.calls > 0);
});

test("today's and tomorrow's matches are fetched first, whatever their match numbers", async () => {
  const ms = [];
  for (let i = 0; i < 6; i++) ms.push({ no: i + 1, tournamentDay: "2026-12-13", status: "scheduled", p1: { name: `Later A${i}` }, p2: { name: `Later B${i}` } });
  for (let i = 0; i < 2; i++) ms.push({ no: 20 + i, tournamentDay: "2026-12-10", status: "scheduled", p1: { name: `Today A${i}` }, p2: { name: `Today B${i}` } });
  for (let i = 0; i < 2; i++) ms.push({ no: 30 + i, tournamentDay: "2026-12-11", status: "scheduled", p1: { name: `Tomorrow A${i}` }, p2: { name: `Tomorrow B${i}` } });
  const env = { DARTSAPI_KEY: "da_live_test", KV: kv({ [dsnapKey("worlds", 2027)]: { matches: ms } }) };
  const api = fakeApi();
  await statsTick(env, E, NOW, { fetchImpl: api.fetchImpl, log: () => {} });
  const asked = api.calls.filter((c) => c.url.includes("/players")).map((c) => new URL(c.url).searchParams.get("q"));
  assert.deepEqual(asked.slice(0, 8), ["Today A0", "Today B0", "Today A1", "Today B1", "Tomorrow A0", "Tomorrow B0", "Tomorrow A1", "Tomorrow B1"]);
});
