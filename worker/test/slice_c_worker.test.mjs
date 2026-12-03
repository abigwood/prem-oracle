// v1.10 Slice C — the worker half: succession copy per app version (C11), the
// succession route (C8) and the server's slot labels (C5).
import test from "node:test";
import assert from "node:assert/strict";
import { _resetTokenCache } from "../src/apns.js";
import { A, B, ms, world, SEASON } from "./slots_harness.mjs";

function deletionWorld(t, heirRecord) {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  _resetTokenCache();
  const w = world({
    fixtures: [],
    leagues: [{ code: "LEAGUE", competitions: ["PL"], members: [{ uid: "A", since: 1 }, { uid: "H", since: 2 }] }],
    push: { H: heirRecord },
  });
  w.kv.store.set("user:A", JSON.stringify({ uid: "A", leagues: ["LEAGUE"] }));
  w.kv.store.set("user:H", JSON.stringify({ uid: "H", leagues: ["LEAGUE"] }));
  // A league name a lock screen must never show to a 1.10 device.
  const league = JSON.parse(w.kv.store.get("league:LEAGUE"));
  w.kv.store.set("league:LEAGUE", JSON.stringify({ ...league, name: "Taff's Secret Sunday Club" }));
  return w;
}

test("C11 · account-deletion succession: a 1.10 heir gets the clean copy and a League route, no league name", async (t) => {
  const w = deletionWorld(t, { token: "tH", appVersion: "1.10.0" });
  const r = await w.post("/account/delete", { uid: "A" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const sent = w.sent();
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].title, sent[0].body], ["Your league", "You're now the admin — you set the rounds."]);
  assert.deepEqual(sent[0].po, { v: 1, l: "LEAGUE", r: "league" });
  assert.doesNotMatch(JSON.stringify(w.apns), /Secret Sunday/);
});

test("C11 · account-deletion succession: a 1.9 heir gets the v1.9 push byte for byte", async (t) => {
  const w = deletionWorld(t, { token: "tH" });
  w.apns.length = 0;
  const r = await w.post("/account/delete", { uid: "A" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(w.apns.length, 1);
  assert.deepEqual(w.apns[0].body, {
    aps: { alert: "You're now the host of Taff's Secret Sunday Club — you pick the fixtures each matchweek.", sound: "default" },
  }, "exactly what v1.9 sends: a bare string, no title, no route");
});

test("C8 · the leave succession alert routes to the League tab", async (t) => {
  const w = deletionWorld(t, { token: "tH", appVersion: "1.10.0" });
  const r = await w.post("/league/leave", { uid: "A", code: "LEAGUE" });
  assert.equal(r.status, 200);
  assert.deepEqual(w.sent().map((s) => s.po), [{ v: 1, l: "LEAGUE", r: "league" }]);
});

test("C5 · /state names every round slot from the server; with slots off there is no field at all", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  const on = world({ fixtures: SEASON(), leagues: [{ code: "MIX", competitions: ["PL", "ELC"], members: [{ uid: "a" }] }] });
  await on.refresh();
  await on.loop(Date.now());
  const state = await on.get("/state?code=MIX&uid=a");
  assert.equal(state.periodLabels[A], "Weekend round · 6–7 Feb");
  assert.equal(state.periodLabels[B], "Midweek round · 9 Feb");
  for (const slot of state.openSlots) assert.equal(slot.label, state.periodLabels[slot.period], "one name everywhere");
  const off = world({ fixtures: SEASON(), cutoff: null, leagues: [{ code: "MIX", competitions: ["PL", "ELC"], members: [{ uid: "a" }] }] });
  await off.refresh();
  const legacy = await off.get("/state?code=MIX&uid=a");
  assert.equal("periodLabels" in legacy, false);
  assert.deepEqual(legacy.openSlots, []);
});
