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
