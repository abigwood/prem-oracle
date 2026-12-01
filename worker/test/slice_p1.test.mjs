// v1.10 P1 · the worker's side of the polish slice.
//
// 1. The admin card's count: /state reports `autoPickCount`, worked out by the
//    same resolveRuleSelection the fallback runs, so the number the card shows
//    and the number of games the fallback deals are one figure. Last week's
//    size (the picker preload) no longer decides it.
// 2. The per-competition mute still filters which games the 1-hour lock alert
//    names (and a 1.9 device's kick-off reminder): the reason it stays in the
//    1.10 app, as one row under Alerts. Nothing about it changed on the server.
import test from "node:test";
import assert from "node:assert/strict";
import { _resetTokenCache } from "../src/apns.js";
import { autoPickCount } from "../src/worker.js";
import { ms, fx, world, SEASON, PL1, PL2, E1, E2 } from "./slots_harness.mjs";

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();

/** Matchweek 22 published with `lastWeek` games; Matchweek 23 (`pool` games, ~40h out) not yet. */
async function plWorld({ count, pool = 6, lastWeek = 4 }) {
  const md22 = [1, 2, 3, 4, 5, 6].map((n) => ({ ...fx("PL", 22, n, at(-100 + n)), status: "complete", result: [1, 0] }));
  const md23 = Array.from({ length: pool }, (_, i) => fx("PL", 23, i + 1, at(40 + i * 2)));
  const w = world({ fixtures: [...md22, ...md23], cutoff: null,
    leagues: [{ code: "AAAAAA", competitions: ["PL"], members: [{ uid: "me", nick: "Taff" }, { uid: "m1", nick: "Kav" }], rule: { method: "manual", competitionScope: "PL", count } }] });
  await w.refresh();
  const ids = md22.slice(0, lastWeek).map((f) => f.id);
  w.kv.store.set("custom_slate:AAAAAA:22", JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: "22", fixtureIds: ids, setBy: "me",
    lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: ids, mode: "custom" }] }));
  w.md23 = md23;
  return w;
}

for (const [label, count, pool, expected] of [["the league's count", 6, 6, 6], ["capped by the games available", 8, 5, 5], ["fewer than the pool", 3, 6, 3]]) {
  test(`P1 · autoPickCount is what the fallback deals — ${label} (count ${count}, pool ${pool})`, async () => {
    const w = await plWorld({ count, pool });
    const st = await w.get("/state?code=AAAAAA&uid=me");
    assert.equal(st.currentPeriod, "23");
    assert.equal(st.autoPickCount, expected, "what /state reports");
    // The old source of "you usually pick": last week's size. Not the same number — which was the bug.
    const round = await w.get("/state?code=AAAAAA&uid=me&period=23");
    assert.equal(round.preload.source, "lastWeek");
    assert.equal(round.preload.count, Math.min(4, pool));
    // The fallback, a day before the first kick-off: exactly that many games.
    await w.loop(Date.parse(w.md23[0].startAt) - 24 * HOUR + 60e3);
    const slate = JSON.parse(w.kv.store.get("custom_slate:AAAAAA:23"));
    assert.equal(slate.status, "published");
    assert.equal(slate.autoPicked, true);
    assert.equal(slate.fixtureIds.length, expected, "the dice dealt the number the card showed");
  });
}

test("P1 · a 1.9 app's /state carries no autoPickCount (1.9 byte-identical)", async () => {
  const w = await plWorld({ count: 6 });
  const old = await w.get19("/state?code=AAAAAA&uid=me");
  assert.ok(!("autoPickCount" in old));
  assert.ok(!("openSlots" in old));
});

test("P1 · round slots: every open slot's autoPickCount is what that slot's fallback deals", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-02T09:00:00Z") });
  _resetTokenCache();
  const w = world({ fixtures: SEASON(), leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "me" }, { uid: "m1" }],
    rule: { method: "manual", competitionScope: "mixed", count: 4 } }] });
  await w.refresh();
  const st = await w.get("/state?code=MIXAAA&uid=me");
  assert.ok(st.openSlots.length >= 2, "more than one slot open");
  for (const slot of st.openSlots) {
    assert.equal(slot.autoPickCount, Math.min(4, slot.poolSize), slot.period);
    t.mock.timers.setTime(Date.parse(slot.autoPickAt) + 60e3);
    await w.loop(Date.now());
    const slate = JSON.parse(w.kv.store.get(`custom_slate:MIXAAA:${slot.period}`));
    assert.equal(slate.fixtureIds.length, slot.autoPickCount, `${slot.period}: the dice dealt what the card said`);
  }
});

test("P1 · the pure helper agrees with the fallback's own rule on an empty pool and a scoped league", () => {
  const league = { code: "X", competitions: ["PL", "ELC"], weeklyRule: { method: "manual", competitionScope: "PL", count: 3 } };
  assert.equal(autoPickCount(league, "23", []), 0);
  // Scoped to PL: the ELC games in the pool never count.
  const pool = [fx("PL", 23, 1, "2027-02-06T12:30:00Z"), fx("PL", 23, 2, "2027-02-06T15:00:00Z"), fx("ELC", 31, 1, "2027-02-06T15:00:00Z"), fx("ELC", 31, 2, "2027-02-06T15:00:00Z")];
  assert.equal(autoPickCount(league, "23", pool), 2);
});

// --- 2 · the per-competition mute: what it controls in 1.10 -----------------------------

const V19 = (token, extra = {}) => ({ token, ...extra });
const V110 = (token, extra = {}) => ({ token, appVersion: "1.10.0", ...extra });

async function muteWorld(t, push) {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-02T09:00:00Z") });
  _resetTokenCache();
  const uids = Object.keys(push);
  const w = world({ client: "1.9", fixtures: SEASON(), cutoff: null, ledger: true,
    leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "host" }, ...uids.map((uid) => ({ uid }))] }], push });
  await w.refresh();
  const r = await w.post("/league/slate", { uid: "host", code: "MIXAAA", period: "w2027-02-02", mode: "custom", fixtureIds: [PL1, PL2, E1, E2] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  w.sent();
  return w;
}

test("P1 · the mute still filters a 1.10 player's 1-hour lock alert: a muted Championship game is never named", async (t) => {
  const w = await muteWorld(t, {
    on: V110("t-on", { mute: [] }),
    off: V110("t-off", { mute: ["ELC"] }),
  });
  // The Championship games kick off at 15:00: an hour before, the lock alert.
  t.mock.timers.setTime(ms("2027-02-06T14:15:00Z"));
  await w.cron();
  await w.deliver();
  const sent = w.sent();
  const games = (token) => sent.filter((s) => s.to === token && s.po?.k === "lock").flatMap((s) => s.po.m.map((g) => g.f)).sort();
  // PL2 kicks off at 15:00 too: the muted player is still told about it, just not the Championship games.
  assert.deepEqual(games("t-on"), [E1, E2, PL2].sort(), "not muted: every game still to pick");
  assert.deepEqual(games("t-off"), [PL2], "muted: the Championship games are never named");
});

test("P1 · …and a 1.9 device's kick-off reminder, exactly as in 1.9", async (t) => {
  const w = await muteWorld(t, {
    old: V19("t-old", { mute: [] }),
    oldMuted: V19("t-old-muted", { mute: ["ELC"] }),
  });
  t.mock.timers.setTime(ms("2027-02-06T14:15:00Z"));
  await w.cron();
  await w.deliver();
  const sent = w.sent();
  assert.ok(sent.some((s) => s.to === "t-old" && s.po?.f === E1), "the v1 reminder for the Championship game");
  assert.ok(!sent.some((s) => s.to === "t-old-muted" && (s.po?.f === E1 || s.po?.f === E2)), "muted: none");
});

test("P1 · the app's competitions row writes the same thing the 1.9 checkbox did: POST /notification-prefs { mute }", async () => {
  const w = world({ fixtures: SEASON(), cutoff: null, leagues: [] });
  const r = await w.post("/notification-prefs", { uid: "p", mute: ["ELC"] });
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(w.kv.store.get("push:p")).mute, ["ELC"]);
  const back = await w.post("/notification-prefs", { uid: "p", mute: [] });
  assert.equal(back.status, 200);
  assert.deepEqual(JSON.parse(w.kv.store.get("push:p")).mute, []);
});
