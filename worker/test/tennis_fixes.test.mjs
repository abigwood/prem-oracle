// v1.12 tennis, Phase 2a fixes: account deletion covers tennis, tennis league
// deletion, recovery reset through a tennis league, and the batched cron
// (400 leagues inside the KV budget, no cut-off or reveal missed).
import test from "node:test";
import assert from "node:assert/strict";
import { HOUR, MIN, MATCH_MS, LOCK, LAST_START, dayMatches, autoPickIds, makeWorld } from "./tennis_harness.mjs";
import { tselKey, tdayKey, tpicksKey, tleagueKey, tlinkKey, scrubUid } from "../src/tennis/leagues.js";

const X = "uid-del-q9z"; // the player who deletes their account
const allText = (w) => [...w.kv.store.entries()].map(([k, v]) => `${k} ${v}`).concat([...w.kv.meta.entries()].map(([k, v]) => `${k} ${JSON.stringify(v)}`));
const keysWith = (w, prefix) => [...w.kv.store.keys()].filter((k) => k.startsWith(prefix));

async function playDayOne(w, leagues, pickers) {
  await w.tick(LOCK[1] - 10 * HOUR);
  w.clock = LOCK[1] - 90 * MIN;
  for (const [code, uids] of Object.entries(pickers)) {
    const view = await w.get(`/tennis/league/${code}/day/1?uid=${uids[0]}`);
    for (const uid of uids) for (const m of view.body.matches) {
      const r = await w.post("/tennis/pick", { uid, code, matchId: m.id, a: m.bestOf === 5 ? 3 : 2, b: 0 });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  }
  await w.tick(LOCK[1] + MIN);
  await w.tick(LAST_START[1] + MATCH_MS + 5 * MIN);
  for (const code of leagues) assert.ok(w.kvJson(tdayKey(code, 1)), `day 1 settled in ${code}`);
}

// ── 1. account deletion ──────────────────────────────────────────────────

test("account delete: a player in 2 football + 2 tennis leagues leaves nothing of theirs in any key", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2026-01-12T00:00:00Z");
  // Football: X runs F1 (with Pip); X plays in Rue's F2.
  const F1 = (await w.post("/league", { uid: X, nickname: "Quill", name: "F One", competitions: ["PL"] })).body.code;
  assert.equal((await w.post("/join", { uid: "p1", code: F1, nick: "Pip" })).status, 200);
  const F2 = (await w.post("/league", { uid: "p2", nickname: "Rue", name: "F Two", competitions: ["PL"] })).body.code;
  assert.equal((await w.post("/join", { uid: X, code: F2, nick: "Quill" })).status, 200);
  // Tennis: X runs T1 (Yara, then Yuki join); X plays in Zed's T2.
  const T1 = (await w.post("/tennis/league", { uid: X, nickname: "Quill", name: "T One", slam: "ao", year: 2026 })).body.code;
  assert.equal((await w.post("/tennis/join", { uid: "y1", code: T1, nick: "Yara" })).status, 200);
  w.clock += MIN;
  assert.equal((await w.post("/tennis/join", { uid: "y2", code: T1, nick: "Yuki" })).status, 200);
  const T2 = (await w.post("/tennis/league", { uid: "z1", nickname: "Zed", name: "T Two", slam: "ao", year: 2026 })).body.code;
  assert.equal((await w.post("/tennis/join", { uid: X, code: T2, nick: "Quill" })).status, 200);
  // Day 1: X publishes in T1; the Oracle in T2. Everyone picks; the day settles.
  await w.tick(LOCK[1] - 10 * HOUR);
  w.clock = LOCK[1] - 5 * HOUR;
  assert.equal((await w.post("/tennis/league/publish", { uid: X, code: T1, day: 1, matchIds: autoPickIds(1) })).status, 200);
  await w.tick(LOCK[1] - 2 * HOUR + MIN);
  await playDayOne(w, [T1, T2], { [T1]: [X, "y1", "y2"], [T2]: ["z1", X] });
  assert.ok(allText(w).some((t) => t.includes(X)));
  // The name is taken in T1 while X is there.
  assert.equal((await w.post("/tennis/join", { uid: "n0", code: T1, nick: "Quill" })).status, 409);

  const before = { y1: w.kvJson("user:y1"), p1: w.kvJson("user:p1") };
  const del = await w.post("/account/delete", { uid: X });
  assert.equal(del.status, 200, JSON.stringify(del.body));
  // Football's answer, plus the tennis side.
  assert.deepEqual(Object.keys(del.body), ["ok", "uid", "closed", "succession", "tennis"]);
  assert.deepEqual(del.body.succession.map((s) => [s.code, s.owner]), [[F1, "p1"]]);
  assert.deepEqual(del.body.tennis.closed, []);
  assert.deepEqual(del.body.tennis.succession.map((s) => [s.code, s.owner, s.nick]), [[T1, "y1", "Yara"]]); // longest-standing

  // Nothing of X anywhere: no key, no value, no metadata.
  const left = allText(w).filter((t) => t.includes(X));
  assert.deepEqual(left, []);
  // Everyone else intact.
  assert.equal(w.kvJson(tleagueKey(T1)).owner, "y1");
  assert.deepEqual(w.kvJson("user:y1"), before.y1);
  assert.deepEqual(w.kvJson("user:p1").leagues, before.p1.leagues);
  for (const id of w.kvJson(tselKey(T1, 1)).matchIds) {
    const picks = w.kvJson(tpicksKey("ao", 2026, id));
    assert.ok(picks.y1 && picks.y2 && !(X in picks));
  }
  const t1Table = await w.get(`/tennis/league/${T1}/table?uid=y1&day=1`);
  assert.deepEqual(t1Table.body.today.rows.map((r) => r.nick).sort(), ["Yara", "Yuki"]);
  assert.deepEqual(t1Table.body.tournament.rows.map((r) => r.nick).sort(), ["Yara", "Yuki"]);
  assert.deepEqual((await w.get(`/tennis/league/${T2}?uid=z1`)).body.members.map((m) => m.nick), ["Zed"]);
  // The registrar released the name in both tennis leagues.
  assert.equal((await w.post("/tennis/join", { uid: "n1", code: T1, nick: "Quill" })).status, 200);
  assert.equal((await w.post("/tennis/join", { uid: "n2", code: T2, nick: "Quill" })).status, 200);
  // The new admin is told (an event; Phase 3 sends it).
  const events = (await w.get(`/tennis/league/${T1}/events?uid=y1`)).body.events;
  assert.deepEqual(events.filter((e) => e.type === "admin_succession").map((e) => [e.owner, e.notify]), [["y1", ["admin"]]]);
  // Idempotent.
  const again = await w.post("/account/delete", { uid: X });
  assert.deepEqual([again.status, again.body], [200, { ok: true, uid: X, closed: [], succession: [] }]);
});

test("account delete: a tennis league the player was alone in is closed and purged; a football-only player gets football's answer unchanged", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2026-01-12T00:00:00Z");
  const solo = (await w.post("/tennis/league", { uid: "s1", nickname: "Sol", slam: "ao", year: 2026 })).body.code;
  await w.tick(LOCK[1] - 10 * HOUR);
  w.clock = LOCK[1] - 5 * HOUR;
  await w.post("/tennis/league/publish", { uid: "s1", code: solo, day: 1, matchIds: autoPickIds(1) });
  const del = await w.post("/account/delete", { uid: "s1" });
  assert.equal(del.status, 200);
  assert.deepEqual(del.body.tennis, { closed: [solo], succession: [] });
  for (const p of [`tleague:${solo}`, `member:${solo}:`, `tsel:${solo}:`, `tev:${solo}:`, "user:s1", "ttrace:s1"]) assert.deepEqual(keysWith(w, p), [], p);
  assert.deepEqual(allText(w).filter((t) => t.includes("s1")), []);
  // Football only: football's body, byte for byte (no tennis field).
  const f = (await w.post("/league", { uid: "f9", nickname: "Fay", competitions: ["PL"] })).body.code;
  const fdel = await w.post("/account/delete", { uid: "f9" });
  assert.deepEqual(fdel.body, { ok: true, uid: "f9", closed: [f], succession: [] });
});

test("recovery reset located through a tennis league: same account, new code, tennis and football memberships intact", async () => {
  const w = makeWorld();
  w.env.RECOVERY_ADMIN_SECRET = "test-recovery-secret-0123456789";
  w.clock = Date.parse("2026-12-07T12:00:00Z");
  const T = (await w.post("/tennis/league", { uid: "r1", nickname: "Ren" })).body.code;
  const oldCode = w.kvJson("user:r1").recovery;
  const reset = await w.run(async () => {
    const r = await (await import("../src/worker.js")).default.fetch(new Request("https://w.test/admin/recovery-reset", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${w.env.RECOVERY_ADMIN_SECRET}` },
      body: JSON.stringify({ requestId: "0f8fad5b-d9cb-469f-a165-70867728950e", leagueCode: T, memberUid: "r1" }),
    }), w.env);
    return { status: r.status, body: await r.json() };
  });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  const user = w.kvJson("user:r1");
  assert.equal(user.recovery, reset.body.recovery);
  assert.notEqual(user.recovery, oldCode);
  assert.equal(w.kvJson(`recovery:${user.recovery}`), "r1");
  assert.equal(w.kv.store.get(`recovery:${oldCode}`), undefined);
  assert.deepEqual([user.leagues, user.tennisLeagues], [[], [T]]);
  assert.equal((await w.get("/tennis/me?uid=r1")).body.leagues[0].code, T);
});

// ── 2. tennis league deletion ────────────────────────────────────────────

test("league delete: the admin deletes (football's rules and answer); the league's data goes, picks stay but show nowhere", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2026-01-12T00:00:00Z");
  const fb = (await w.post("/league", { uid: "d1", nickname: "Dee", name: "Footy", competitions: ["PL"] })).body.code;
  await w.post("/join", { uid: "d2", code: fb, nick: "Eli" });
  const T = (await w.post("/tennis/league/link", { uid: "d1", code: fb, slam: "ao", year: 2026 })).body.code;
  assert.equal(w.kv.store.get(tlinkKey(fb, "ao", 2026)), T);
  await w.tick(LOCK[1] - 10 * HOUR);
  w.clock = LOCK[1] - 2 * HOUR + MIN;
  await w.tick(LOCK[1] - 2 * HOUR + MIN);
  await playDayOne(w, [T], { [T]: ["d1", "d2"] });
  const picked = w.kvJson(tselKey(T, 1)).matchIds;

  const notAdmin = await w.post("/tennis/league/delete", { uid: "d2", code: T });
  assert.deepEqual([notAdmin.status, notAdmin.body], [403, { error: "only the league owner can delete it" }]);
  const del = await w.post("/tennis/league/delete", { uid: "d1", code: T });
  assert.deepEqual([del.status, del.body], [200, { ok: true, code: T }]); // football's delete answer
  for (const p of [`tleague:${T}`, `member:${T}:`, `tsel:${T}:`, `tday:${T}:`, `tstate:${T}`, `tev:${T}:`, `tlink:${fb}:`]) assert.deepEqual(keysWith(w, p), [], p);
  assert.deepEqual([w.kvJson("user:d1").tennisLeagues, w.kvJson("user:d2").tennisLeagues], [[], []]);
  assert.deepEqual([w.kvJson("user:d1").leagues, w.kvJson("user:d2").leagues], [[fb], [fb]]); // football untouched
  // Picks stay (per match, shared) — nothing shows them for a league that is gone.
  for (const id of picked) assert.ok(w.kvJson(tpicksKey("ao", 2026, id)).d2);
  assert.equal((await w.get(`/tennis/league/${T}?uid=d1`)).status, 404);
  assert.equal((await w.get(`/tennis/league/${T}/day/1?uid=d2`)).status, 404);
  assert.deepEqual((await w.post("/tennis/join", { uid: "d3", code: T, nick: "Fin" })).status, 404);
  // The registrar was purged and the next tick forgets the league.
  await w.tick(LOCK[2] - 10 * HOUR);
  assert.equal(T in (w.kvJson("tcron:ao:2026").leagues), false);
  // The football admin can add tennis again.
  w.clock = Date.parse("2026-12-07T12:00:00Z");
  assert.deepEqual((await w.get("/tennis/me?uid=d1")).body.canAddTennis.map((l) => l.code), [fb]);
});

test("league delete: the sole last member's leave deletes the league", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2026-12-07T12:00:00Z");
  const T = (await w.post("/tennis/league", { uid: "o1", nickname: "Oz" })).body.code;
  const left = await w.post("/tennis/league/leave", { uid: "o1", code: T });
  assert.deepEqual([left.status, left.body], [200, { ok: true, code: T }]);
  assert.deepEqual(keysWith(w, `tleague:${T}`), []);
  assert.deepEqual(keysWith(w, `member:${T}:`), []);
  assert.deepEqual(w.kvJson("user:o1").tennisLeagues, []);
  // With others still there, a leave is an ordinary leave.
  const U = (await w.post("/tennis/league", { uid: "o2", nickname: "Ola" })).body.code;
  await w.post("/tennis/join", { uid: "o3", code: U, nick: "Pia" });
  const leave = await w.post("/tennis/league/leave", { uid: "o2", code: U });
  assert.deepEqual([leave.status, leave.body.owner], [200, "o3"]);
  assert.ok(w.kvJson(tleagueKey(U)));
});

test("scrubUid removes keys, values and rows carrying the uid, nothing else", () => {
  const v = { by: "u1", points: { u1: 5, u2: 3 }, podium: [{ uid: "u1", nick: "A" }, { uid: "u2", nick: "B" }], list: ["u1", "u2"], n: 1 };
  assert.deepEqual(scrubUid(v, "u1"), { by: null, points: { u2: 3 }, podium: [{ uid: "u2", nick: "B" }], list: [null, "u2"], n: 1 });
});

// ── 3. the batched cron: 400 leagues ─────────────────────────────────────

test("cron batching: 400 leagues, every tick ≤ 500 KV ops, no league misses a cut-off publish or a reveal", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2026-01-12T00:00:00Z");
  const codes = [];
  for (let i = 0; i < 400; i++) {
    const r = await w.post("/tennis/league", { uid: `c${i}`, nickname: `Cap${i}`, slam: "ao", year: 2026 });
    assert.equal(r.status, 200);
    codes.push(r.body.code);
  }
  // A tenth of the admins publish day 1 themselves; the rest forget.
  await w.tick(LOCK[1] - 10 * HOUR);
  w.clock = LOCK[1] - 5 * HOUR;
  for (let i = 0; i < 40; i++) assert.equal((await w.post("/tennis/league/publish", { uid: `c${i}`, code: codes[i], day: 1, matchIds: autoPickIds(1) })).status, 200);
  const ops = () => Object.values(w.kv.counts).reduce((a, b) => a + b, 0);
  const ticks = [];
  // Every 5 minutes from 30 minutes before the cut-off to the end of day 1's play.
  for (let t = LOCK[1] - 150 * MIN; t <= LAST_START[1] + MATCH_MS + 120 * MIN; t += 5 * MIN) {
    const before = ops();
    await w.tick(t);
    ticks.push({ t, ops: ops() - before });
  }
  const max = Math.max(...ticks.map((x) => x.ops));
  assert.ok(max <= 500, `max ${max} KV ops in one tick`);
  const lock = LOCK[1];
  const cut = lock - 2 * HOUR;
  for (const [i, code] of codes.entries()) {
    const sel = w.kvJson(tselKey(code, 1));
    assert.ok(sel, `league ${i} has day 1`);
    assert.equal(sel.source, i < 40 ? "admin" : "oracle");
    assert.ok(Date.parse(sel.publishedAt) < lock, `league ${i} published before the lock`);
    if (i >= 40) assert.ok(Date.parse(sel.publishedAt) >= cut, `league ${i}: the Oracle waited for the cut-off`);
    const ev = [...w.kv.store.keys()].filter((k) => k.startsWith(`tev:${code}:`) && k.includes(":day_revealed:1"));
    assert.equal(ev.length, 1, `league ${i} revealed once`);
    assert.ok(w.kvJson(tdayKey(code, 1)), `league ${i} settled`);
  }
  const lastOracle = Math.max(...codes.slice(40).map((c) => Date.parse(w.kvJson(tselKey(c, 1)).publishedAt)));
  const reveals = codes.map((c) => Date.parse(JSON.parse(w.kv.store.get([...w.kv.store.keys()].find((k) => k.startsWith(`tev:${c}:`) && k.includes(":day_revealed:1")))).at));
  const settled = codes.map((c) => Date.parse(w.kvJson(tdayKey(c, 1)).settledAt));
  w.batching = {
    ticks: ticks.length, maxOps: max, meanOps: Math.round(ticks.reduce((s, x) => s + x.ops, 0) / ticks.length),
    oracleDoneAfterCutOffMin: (lastOracle - cut) / MIN, revealsDoneAfterLockMin: (Math.max(...reveals) - lock) / MIN,
    settlementSpanMin: (Math.max(...settled) - Math.min(...settled)) / MIN,
    busiest: ticks.filter((x) => x.ops > 100).map((x) => `${new Date(x.t).toISOString().slice(11, 16)} ${x.ops}`),
  };
  if (process.env.TENNIS_BATCH_SUMMARY) console.log(JSON.stringify(w.batching, null, 1));
  assert.ok(w.batching.oracleDoneAfterCutOffMin < 60);
  assert.ok(w.batching.revealsDoneAfterLockMin < 60);
  assert.ok(w.batching.settlementSpanMin < 60);
});
