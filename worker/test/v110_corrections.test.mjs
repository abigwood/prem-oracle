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
