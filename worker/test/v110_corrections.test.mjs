// v1.10 Slice B — adversarial correction pass. One section per numbered item.
// Real worker, real Durable Objects on SQLite, APNs intercepted at fetch, and
// node:test's mock clock throughout.
import test from "node:test";
import assert from "node:assert/strict";
import { planRoundComplete } from "../src/worker.js";
import { _resetTokenCache } from "../src/apns.js";
import { A, ms, fx, world, PL1, PL2 } from "./slots_harness.mjs";

const v110 = (token) => ({ token, appVersion: "1.10.0" });

// ===========================================================================
// 1 · Round complete after a final void
// ===========================================================================

function voidWorld(t, finalStatus) {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-06T10:00:00Z") });
  _resetTokenCache();
  return world({
    fixtures: [fx("PL", 23, 1, "2027-02-06T12:30:00Z"), fx("PL", 23, 2, "2027-02-07T14:00:00Z")],
    leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "ann" }, { uid: "bob" }] }],
    push: { ann: v110("t-ann"), bob: v110("t-bob") },
  });
}

for (const finalStatus of ["POSTPONED", "cancelled", "ABANDONED"]) {
  test(`1 · the slot's last open game is ${finalStatus} with no new result: Round complete sends exactly once`, async (t) => {
    const w = voidWorld(t, finalStatus);
    await w.refresh();
    await w.loop(Date.now());
    assert.equal((await w.post("/league/slate", { uid: "ann", code: "MIXAAA", period: A, mode: "custom", fixtureIds: [PL1, PL2] })).status, 200);
    assert.equal((await w.post("/pick", { uid: "bob", matchId: PL1, p1: 1, p2: 0 })).status, 200);
    w.sent();
    // Saturday: one result.
    t.mock.timers.setTime(ms("2027-02-06T16:00:00Z"));
    await w.setFixture(PL1, { status: "complete", result: [1, 0] });
    // Sunday 16:30: the last game's kickoff has passed and it has no result yet.
    // A checkpoint IS recorded now (the slot is past its last kickoff).
    t.mock.timers.setTime(ms("2027-02-07T16:30:00Z"));
    await w.cron();
    assert.equal(w.queued.filter((q) => q.body.kind === "round").length, 0, "not complete yet");
    const before = w.ns.instance(`round:${A}`).status();
    assert.ok(before, "a checkpoint was recorded while the game was open");
    // 17:00: that final open game is ${finalStatus} — and NO new result arrives,
    // so the settled-result count the old checkpoint used is unchanged (one).
    t.mock.timers.setTime(ms("2027-02-07T17:00:00Z"));
    await w.setFixture(PL2, { status: finalStatus });
    await w.cron();
    await w.cron();
    await w.call(() => planRoundComplete(w.env, Date.now()));
    const jobs = w.queued.filter((q) => q.body.kind === "round");
    assert.equal(jobs.length, 1, "planned once");
    assert.notEqual(w.ns.instance(`round:${A}`).status().settled, before.settled, "the checkpoint moved on a void alone");
    w.queued.push(...structuredClone(jobs));   // a redelivery
    await w.deliver();
    const rounds = w.sent().filter((s) => s.po?.k === "round");
    assert.deepEqual(rounds.map((s) => s.to).sort(), ["t-ann", "t-bob"], "one each, never two");
    const bob = rounds.find((s) => s.to === "t-bob");
    assert.deepEqual([bob.title, bob.body], ["Weekend round · 6 Feb is complete 🏆", "You finished 1st of 2 with 5 pts. See the podium."]);
    // Later ticks: nothing more.
    t.mock.timers.setTime(ms("2027-02-07T19:00:00Z"));
    await w.cron();
    await w.deliver();
    assert.equal(w.sent().filter((s) => s.po?.k === "round").length, 0);
  });
}

// ===========================================================================
// 2 · Admin-leave ownership race
// ===========================================================================

function leaveWorld(t) {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  _resetTokenCache();
  const w = world({
    fixtures: [],
    leagues: [{ code: "LEAGUE", competitions: ["PL", "ELC"], members: [{ uid: "A", since: 10 }, { uid: "H", since: 20 }, { uid: "Z", since: 30 }] }],
    push: { A: v110("t-A"), H: v110("t-H"), Z: v110("t-Z") },
  });
  for (const uid of ["A", "H", "Z"]) w.kv.store.set(`user:${uid}`, JSON.stringify({ uid, leagues: ["LEAGUE"], nickname: uid }));
  w.owner = () => JSON.parse(w.kv.store.get("league:LEAGUE")).owner;
  w.isMember = (uid) => w.kv.store.has(`member:LEAGUE:${uid}`);
  w.alerts = () => w.sent().filter((s) => /now the admin/.test(s.body)).map((s) => s.to);
  /** Pause the next write of `key` until released; resolves `reached` when hit. */
  w.pauseWrite = (key, { fail = false } = {}) => {
    const put = w.kv.put.bind(w.kv);
    let release; let reached;
    const gate = new Promise((r) => { release = r; });
    const hit = new Promise((r) => { reached = r; });
    w.kv.put = async (k, v, o) => {
      if (k === key) {
        w.kv.put = put;
        reached();
        await gate;
        if (fail) throw new Error("injected crash");
      }
      return put(k, v, o);
    };
    return { release, reached: hit };
  };
  return w;
}
const leave = (w, uid) => w.post("/league/leave", { uid, code: "LEAGUE" });

test("2 · admin then heir: ownership passes twice, each new admin told once, never to a departed member", async (t) => {
  const w = leaveWorld(t);
  assert.equal((await leave(w, "A")).body.owner, "H");
  assert.deepEqual(w.alerts(), ["t-H"]);
  assert.equal((await leave(w, "H")).body.owner, "Z");
  assert.deepEqual(w.alerts(), ["t-Z"]);
  assert.equal(w.owner(), "Z");
  assert.ok(w.isMember("Z") && !w.isMember("A") && !w.isMember("H"));
  // The last member cannot strand the league.
  assert.equal((await leave(w, "Z")).status, 409);
  assert.equal(w.owner(), "Z");
});

test("2 · heir then admin: the departed heir is never chosen, and never told", async (t) => {
  const w = leaveWorld(t);
  assert.equal((await leave(w, "H")).body.owner, "A");
  assert.deepEqual(w.alerts(), []);
  const r = await leave(w, "A");
  assert.deepEqual(r.body.succession, { owner: "Z", rule: "longest-standing member" });
  assert.equal(w.owner(), "Z");
  assert.deepEqual(w.alerts(), ["t-Z"]);
});

test("2 · truly concurrent: while the admin's departure holds the lease, the heir's waits — then runs against the new owner", async (t) => {
  const w = leaveWorld(t);
  const paused = w.pauseWrite("league:LEAGUE");
  const admin = leave(w, "A");
  await paused.reached;                                   // A has decided (heir H) and holds the lease
  const heir = await leave(w, "H");
  assert.equal(heir.status, 409, "the heir's departure is refused while A's is in flight");
  assert.equal(heir.body.retryable, true);
  assert.ok(w.isMember("H"), "and changes nothing");
  paused.release();
  assert.equal((await admin).body.owner, "H");
  assert.deepEqual(w.alerts(), ["t-H"]);
  // The heir retries: now THEY are the owner of record, so Z takes over.
  assert.equal((await leave(w, "H")).body.owner, "Z");
  assert.equal(w.owner(), "Z");
  assert.deepEqual(w.alerts(), ["t-Z"]);
});

test("2 · the other order, concurrently: the heir's departure in flight, the admin's waits, then skips them", async (t) => {
  const w = leaveWorld(t);
  const paused = w.pauseWrite("league:LEAGUE");
  const heir = leave(w, "H");
  await paused.reached;
  assert.equal((await leave(w, "A")).status, 409);
  paused.release();
  assert.equal((await heir).status, 200);
  assert.equal((await leave(w, "A")).body.owner, "Z");
  assert.equal(w.owner(), "Z");
  assert.deepEqual(w.alerts(), ["t-Z"], "H was never told");
});

test("2 · a stale KV owner cannot let the heir walk out as a mere member", async (t) => {
  const w = leaveWorld(t);
  await leave(w, "A");
  w.sent();
  // KV still says A (a lagging replica); the registrar knows it is H.
  const league = JSON.parse(w.kv.store.get("league:LEAGUE"));
  w.kv.store.set("league:LEAGUE", JSON.stringify({ ...league, owner: "A" }));
  const r = await leave(w, "H");
  assert.equal(r.body.owner, "Z", "H is the owner of record, so a successor is chosen");
  assert.equal(w.owner(), "Z");
  // And A — gone — cannot act as owner through the stale copy either.
  assert.equal((await w.post("/league/kick", { uid: "A", code: "LEAGUE", memberUid: "Z" })).status, 403);
});

test("2 · interrupted after the decision: a retry resumes the SAME decision; one alert", async (t) => {
  const w = leaveWorld(t);
  const crash = w.pauseWrite("league:LEAGUE", { fail: true });
  const first = leave(w, "A");
  await crash.reached;
  crash.release();
  assert.equal((await first).status, 500);
  assert.deepEqual(w.alerts(), [], "nothing announced for an unfinished departure");
  // Meanwhile Z tries to leave: the lease is still A's.
  assert.equal((await leave(w, "Z")).status, 409);
  const retry = await leave(w, "A");
  assert.equal(retry.status, 200);
  assert.equal(retry.body.owner, "H");
  assert.equal(w.owner(), "H");
  assert.deepEqual(w.alerts(), ["t-H"]);
  assert.equal((await leave(w, "A")).status, 404, "a further retry is a no-op");
  assert.deepEqual(w.alerts(), []);
});

test("2 · a crash that strands the lease: it expires; the heir's departure then succeeds; the late retry tells nobody", async (t) => {
  const w = leaveWorld(t);
  const crash = w.pauseWrite("league:LEAGUE", { fail: true });
  const first = leave(w, "A");
  await crash.reached;
  crash.release();
  assert.equal((await first).status, 500);
  t.mock.timers.setTime(ms("2027-02-01T12:03:00Z"));      // past the 2-minute lease
  // H (owner of record since A's decision) leaves: A is on the way out, so Z.
  assert.equal((await leave(w, "H")).body.owner, "Z");
  assert.deepEqual(w.alerts(), ["t-Z"]);
  // A's retry finishes A's own removal as a plain member; no alert to H.
  const late = await leave(w, "A");
  assert.equal(late.status, 200);
  assert.equal(late.body.owner, "Z");
  assert.equal(late.body.succession, undefined);
  assert.deepEqual(w.alerts(), []);
  assert.equal(w.owner(), "Z");
  assert.ok(w.isMember("Z") && !w.isMember("A") && !w.isMember("H"));
});

test("2 · account deletion of the heir races the admin's leave: serialized, never ownerless", async (t) => {
  const w = leaveWorld(t);
  const paused = w.pauseWrite("league:LEAGUE");
  const admin = leave(w, "A");
  await paused.reached;
  const del = await w.post("/account/delete", { uid: "H" });
  assert.equal(del.status, 503, "the deletion waits for the departure");
  paused.release();
  assert.equal((await admin).body.owner, "H");
  // H's deletion retries: H is now the owner of record, so the league passes on.
  const retried = await w.post("/account/delete", { uid: "H" });
  assert.equal(retried.status, 200, JSON.stringify(retried.body));
  assert.deepEqual(retried.body.succession, [{ code: "LEAGUE", owner: "Z", nick: "Nick-Z" }]);
  assert.equal(w.owner(), "Z");
  assert.ok(w.isMember("Z"));
});

// ===========================================================================
// 3 · Stranded reschedules
// ===========================================================================

import { assignSlots, unplayableFixtures, annotateFixtures, slotLeagueView, withoutStalePicks } from "../src/rounds.js";

const CUT = ms("2027-02-02T00:00:00Z");
const run = (fixtures, registry, now) => assignSlots(fixtures, registry, { cutoffMs: CUT, nowMs: ms(now) });

function postponedRound() {
  const r = [fx("PL", 28, 1, "2027-02-27T15:00:00Z"), fx("PL", 28, 2, "2027-02-27T15:00:00Z")];
  const published = run(r, null, "2027-02-20T00:00:00Z");
  const off = [{ ...r[0], status: "POSTPONED" }, r[1]];
  const voided = run(off, published.registry, "2027-02-21T00:00:00Z");
  return { r, off, voided };
}

test("3 · back on the feed with its OLD kickoff (already past): no slot yet — then the new date arrives and it is placed", () => {
  const { r, off, voided } = postponedRound();
  // The provider flips the status back before it publishes the new date.
  const back = [{ ...off[0], status: "upcoming" }, off[1]];
  const stuck = run(back, voided.registry, "2027-03-01T00:00:00Z");
  assert.equal(stuck.annotations.get(r[0].id).slot, null);
  assert.equal(stuck.annotations.get(r[0].id).unplayable, "kickoff-passed");
  assert.deepEqual(unplayableFixtures(back, stuck.annotations), [{
    fixtureId: r[0].id, roundRef: "PL:2026-27:28", home: r[0].player1, away: r[0].player2,
    reason: "kickoff-passed", voidedOutOf: "r2027-02-26-we", observedKickoff: "2027-02-27T15:00:00.000Z",
  }]);
  // Nothing changes on a later tick with the same kickoff.
  const same = run(back, stuck.registry, "2027-03-02T00:00:00Z");
  assert.equal(same.changed, false);
  // The new date arrives: re-evaluated, placed, original badge, fresh pick only.
  const dated = [{ ...back[0], startAt: "2027-03-17T19:45:00.000Z" }, back[1]];
  const placed = run(dated, same.registry, "2027-03-03T00:00:00Z");
  const a = placed.annotations.get(r[0].id);
  assert.deepEqual([a.slot, a.roundRef, a.unplayable], ["r2027-03-16-mw", "PL:2026-27:28", undefined]);
  assert.equal(a.slotPickAfter, ms("2027-02-21T00:00:00Z"));
  assert.deepEqual(unplayableFixtures(dated, placed.annotations), []);
  const view = slotLeagueView(annotateFixtures(dated, placed.annotations)[0]);
  const picks = { [r[0].id]: { old: { p1: 1, p2: 0, ts: ms("2027-02-20T00:00:00Z") }, fresh: { p1: 0, p2: 0, ts: ms("2027-03-05T00:00:00Z") } } };
  assert.deepEqual(Object.keys(withoutStalePicks(picks, [view])[r[0].id]), ["fresh"]);
});

test("3 · rescheduled INTO its original slot: refused — and re-evaluated when the provider moves it again", () => {
  const { r, off, voided } = postponedRound();
  const intoOld = [{ ...off[0], status: "upcoming", startAt: "2027-02-28T19:00:00.000Z" }, off[1]];
  const refused = run(intoOld, voided.registry, "2027-02-22T00:00:00Z");
  assert.equal(refused.annotations.get(r[0].id).unplayable, "original-slot");
  const moved = [{ ...intoOld[0], startAt: "2027-03-09T19:45:00.000Z" }, off[1]];
  const ok = run(moved, refused.registry, "2027-02-23T00:00:00Z");
  assert.equal(ok.annotations.get(r[0].id).slot, "r2027-03-09-mw");
  // Never back into the original even if it is moved there LATER: placed means frozen.
  const later = [{ ...moved[0], startAt: "2027-02-28T19:00:00.000Z" }, off[1]];
  assert.equal(run(later, ok.registry, "2027-02-24T00:00:00Z").annotations.get(r[0].id).slot, "r2027-03-09-mw");
});

test("3 · rescheduled into a slot already under way: refused; re-evaluated on the next move", () => {
  const { r, off, voided } = postponedRound();
  const mid = [fx("ELC", 40, 1, "2027-03-09T19:30:00Z"), fx("ELC", 40, 2, "2027-03-10T19:30:00Z")];
  const reg = run([...off, ...mid], voided.registry, "2027-03-01T00:00:00Z").registry;
  const late = [{ ...off[0], status: "upcoming", startAt: "2027-03-10T20:00:00.000Z" }, off[1], ...mid];
  const refused = run(late, reg, "2027-03-09T21:00:00Z");
  assert.equal(refused.annotations.get(r[0].id).unplayable, "slot-under-way");
  assert.deepEqual(unplayableFixtures(late, refused.annotations).map((u) => [u.fixtureId, u.reason]), [[r[0].id, "slot-under-way"]]);
  const again = [{ ...late[0], startAt: "2027-03-13T15:00:00.000Z" }, off[1], ...mid];
  assert.equal(run(again, refused.registry, "2027-03-10T09:00:00Z").annotations.get(r[0].id).slot, "r2027-03-12-we");
});

test("3 · the admin report lists every slot-era fixture with no playable slot", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  const w = world({ fixtures: [fx("PL", 23, 1, "2027-02-06T12:30:00Z"), fx("PL", 23, 2, "2027-02-06T15:00:00Z"),
    fx("ELC", 31, 1, "2027-02-06T15:00:00Z")], leagues: [] });
  await w.refresh();
  await w.loop(Date.now());
  await w.setFixture(PL1, { status: "POSTPONED" });
  await w.loop(Date.now());
  const elc = fx("ELC", 31, 1, "2027-01-01T00:00:00Z").id;
  await w.setFixture(elc, { status: "postponed" });
  await w.loop(Date.now());
  t.mock.timers.setTime(ms("2027-02-08T12:00:00Z"));
  await w.setFixture(elc, { status: "upcoming" });   // back, but no new date yet
  await w.loop(Date.now());
  const report = (await w.post("/admin/round-slots", { secret: "sekrit", action: "report", days: 30 })).body;
  assert.deepEqual(report.unplayable.map((u) => [u.fixtureId, u.reason, u.observedKickoff, u.voidedOutOf]), [
    [elc, "kickoff-passed", "2027-02-06T15:00:00.000Z", "r2027-02-05-we"],
    [PL1, "postponed-awaiting-reschedule", "2027-02-06T12:30:00.000Z", "r2027-02-05-we"],
  ]);
  assert.ok(report.unplayable.every((u) => u.home && u.away));
  // The provider dates the ELC game: the next tick re-evaluates and it leaves the list.
  await w.setFixture(elc, { startAt: "2027-02-17T19:45:00.000Z" });
  await w.loop(Date.now());
  const after = (await w.post("/admin/round-slots", { secret: "sekrit", action: "report", days: 30 })).body;
  assert.deepEqual(after.unplayable.map((u) => u.fixtureId), [PL1]);
  assert.equal(JSON.parse(w.kv.store.get("rounds:registry")).moved[elc].to, "r2027-02-16-mw");
});

// ===========================================================================
// 4 · Cutoff revalidation
// ===========================================================================

import { SEASON, PL3 } from "./slots_harness.mjs";

function cutoffWorld(t, cutoff = "2027-02-02T00:00:00Z") {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  return world({
    fixtures: [fx("PL", 22, 1, "2027-01-30T15:00:00Z"), fx("PL", 22, 2, "2027-01-31T14:00:00Z"), ...SEASON()],
    cutoff,
    leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "ann" }] }],
  });
}
const PL22b = fx("PL", 22, 2, "2027-01-01T00:00:00Z").id;
const report = async (w) => (await w.post("/admin/round-slots", { secret: "sekrit", action: "report", days: 30 })).body;

test("4 · a schedule correction that splits a round turns slots OFF at the feed change — no cron needed — and back ON when corrected", async (t) => {
  const w = cutoffWorld(t);
  await w.refresh();
  await w.loop(Date.now());
  let state = await w.get("/state?code=MIXAAA&uid=ann");
  assert.equal(state.openSlots[0]?.period, A, "slots active");
  // The provider moves a Matchweek 22 game (a pre-cutoff round) to Wed 3 Feb.
  await w.setFixture(PL22b, { startAt: "2027-02-03T19:45:00.000Z" });
  state = await w.get("/state?code=MIXAAA&uid=ann");
  assert.deepEqual(state.openSlots, [], "back on calendar weeks at once");
  const pl = await w.get("/fixtures?competition=PL");
  assert.ok(pl.fixtures.every((f) => f.slotEra === undefined), "no fixture carries a slot");
  let r = await report(w);
  assert.equal(r.active, false);
  assert.deepEqual([r.status.ok, r.status.locked, r.status.splitRounds], [false, false, ["PL:2026-27:22"]]);
  assert.match(r.status.reason, /disabled.*PL:2026-27:22 would have fixtures on both sides/);
  // A cron run does not switch them back on while the split stands.
  await w.loop(Date.now());
  assert.deepEqual((await w.get("/state?code=MIXAAA&uid=ann")).openSlots, []);
  // Corrected back: on again, the same slot ids.
  await w.setFixture(PL22b, { startAt: "2027-01-31T14:00:00.000Z" });
  assert.equal((await w.get("/state?code=MIXAAA&uid=ann")).openSlots[0]?.period, A);
  r = await report(w);
  assert.deepEqual([r.active, r.status.ok, r.status.reason], [true, true, null]);
});

test("4 · a correction that would split a legacy calendar week (and a round) keeps slots off, and says both", async (t) => {
  const w = cutoffWorld(t, "2027-02-06T00:00:00Z");   // Saturday 00:00: valid while the week's games are Sat/Sun
  await w.refresh();
  await w.loop(Date.now());
  assert.equal((await report(w)).active, true);
  await w.setFixture(PL3, { startAt: "2027-02-04T19:45:00.000Z" });   // Thursday, before the cutoff
  const r = await report(w);
  assert.equal(r.active, false);
  assert.deepEqual(r.status.splitRounds, ["PL:2026-27:23"]);
  assert.deepEqual(r.status.splitWindows, ["w2027-02-02"]);
  assert.match(r.status.reason, /official round PL:2026-27:23.*legacy calendar week w2027-02-02 would be split/);
});

test("4 · once its instant has passed while valid, the cutoff LOCKS: later corrections never turn slots off", async (t) => {
  const w = cutoffWorld(t);
  await w.refresh();
  t.mock.timers.setTime(ms("2027-02-02T00:15:00Z"));
  await w.loop(Date.now());
  let r = await report(w);
  assert.deepEqual([r.active, r.status.locked], [true, true]);
  await w.setFixture(PL22b, { startAt: "2027-02-03T19:45:00.000Z" });
  await w.loop(Date.now());
  r = await report(w);
  assert.deepEqual([r.active, r.status.locked, r.status.ok], [true, true, true], "never re-judged once locked");
  assert.equal((await w.get("/state?code=MIXAAA&uid=ann")).openSlots[0].period, A);
  // Unsetting the variable is still the rollback.
  delete w.env.ROUND_SLOTS_FROM;
  await w.refresh();
  assert.equal((await w.get("/state?code=MIXAAA&uid=ann")).openSlots.length, 0);
});

test("4 · invalid before activation means OFF even if it was once valid; a cron run never locks an invalid cutoff", async (t) => {
  const w = cutoffWorld(t);
  await w.refresh();
  await w.setFixture(PL22b, { startAt: "2027-02-03T19:45:00.000Z" });
  t.mock.timers.setTime(ms("2027-02-02T00:15:00Z"));
  await w.loop(Date.now());
  const r = await report(w);
  assert.deepEqual([r.active, r.status.locked], [false, false]);
  const registry = JSON.parse(w.kv.store.get("rounds:registry"));
  assert.deepEqual(registry.rounds, {}, "nothing frozen under an invalid cutoff");
});

// ===========================================================================
// 8 · No double reminders for single-competition admins
// ===========================================================================

test("8 · a single-competition admin gets ONE reminder per deadline — the existing nudge, never the new one too", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-02T09:00:00Z") });
  _resetTokenCache();
  const w = world({
    fixtures: SEASON(),
    leagues: [
      { code: "PLONLY", competitions: ["PL"], members: [{ uid: "cat" }] },
      { code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "cat" }, { uid: "ann" }] },
    ],
    push: { cat: v110("t-cat") },
  });
  await w.refresh();
  // Every tick from the pool opening to the auto-pick.
  for (const at of ["2027-02-02T09:00:00Z", "2027-02-03T09:00:00Z", "2027-02-04T13:00:00Z", "2027-02-04T20:00:00Z", "2027-02-05T09:00:00Z"]) {
    t.mock.timers.setTime(ms(at));
    await w.loop(Date.now());
  }
  const toCat = w.sent().filter((s) => s.to === "t-cat").map((s) => s.body);
  const nudges = toCat.filter((b) => /Matchweek 23 is open/.test(b));
  const reminders = toCat.filter((b) => /mates are waiting/.test(b));
  assert.equal(nudges.length, 1, "the existing single-competition nudge, once");
  // The new reminder covers ONLY cat's round-slot league, and only its slot.
  assert.deepEqual(reminders, ["Your mates are waiting. Set 1 round by Fri 5 Feb at 12:30, or we'll pick at random. 2 more rounds need setting after that."]);
});
