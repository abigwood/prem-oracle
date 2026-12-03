// v1.10 B7 — the worker is shared with live 1.9 apps. Deploying it before 1.10
// is live must change nothing for a 1.9 device; every new alert and payload
// field goes only to a device that reports 1.10 or later.
//
// Part A drives a 1.9 device and a 1.10 device through the same leagues and
// asserts what each receives, alert by alert. Part B is DIFFERENTIAL: the same
// season is run through the v1.9 worker as released (main, d0a5a7d — extracted
// from git) and through this one, and every push and preference answer a 1.9
// device gets must be byte-identical. Part B skips only if that commit is not
// in the local history (a shallow CI checkout).
import test from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _resetTokenCache } from "../src/apns.js";
import { A, ms, fx, world, SEASON, PL1, PL2, PL3, E1, CURRENT } from "./slots_harness.mjs";

const V19 = (token, extra = {}) => ({ token, ...extra });                         // 1.9 reports no version
const V110 = (token, extra = {}) => ({ token, appVersion: "1.10.0", ...extra });

/** The two leagues every scenario uses; slates published as a host would. */
async function publish(w, mixedPeriod) {
  for (const [uid, code, period, ids] of [["d19", "MIXAAA", mixedPeriod, [PL1, PL2, E1]], ["d19", "PLONLY", "23", [PL1, PL2]]]) {
    const r = await w.post("/league/slate", { uid, code, period, mode: "custom", fixtureIds: ids });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
}

function compatWorld(t, { cutoff = null, extraLeagues = [] } = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-02T09:00:00Z") });
  _resetTokenCache();
  return world({ client: "1.9",
    fixtures: SEASON(), cutoff, ledger: true,
    leagues: [
      { code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "d19" }, { uid: "d110" }] },
      { code: "PLONLY", competitions: ["PL"], members: [{ uid: "d19" }, { uid: "d110" }] },
      ...extraLeagues,
    ],
    push: { d19: V19("t19", { reveal: true, results: true }), d110: V110("t110", { reveal: true, results: true }) },
  });
}
const kinds = (sent, token) => sent.filter((s) => s.to === token);

test("7A · kick-off: a 1.9 device gets its v1 per-fixture reminder; a 1.10 device the lock alert; never both", async (t) => {
  const w = compatWorld(t);
  await w.refresh();
  await publish(w, "w2027-02-02");
  w.sent();
  t.mock.timers.setTime(ms("2027-02-06T11:45:00Z"));
  await w.cron();
  await w.deliver();
  const sent = w.sent();
  const old = kinds(sent, "t19");
  const neu = kinds(sent, "t110");
  assert.equal(old.length, 1);
  assert.equal(old[0].title, "Your league");
  assert.match(old[0].body, /kicks off at 12:30 — Your league is waiting for your prediction\.$/);
  assert.deepEqual(old[0].po, { v: 1, f: PL1, l: "MIXAAA" }, "the v1.9 payload, unchanged");
  assert.equal(neu.length, 1);
  assert.deepEqual([neu[0].title, neu[0].po.k, neu[0].po.v], ["Locks in 1 hour", "lock", 2]);
});

test("7A · a device that drops back to 1.9 between planning and sending gets the v1.9 reminder, not the lock alert", async (t) => {
  const w = compatWorld(t);
  await w.refresh();
  await publish(w, "w2027-02-02");
  w.sent();
  t.mock.timers.setTime(ms("2027-02-06T11:45:00Z"));
  await w.cron();
  // Re-registered by a 1.9 app (no version) before the queue runs.
  assert.equal((await w.post("/push-token", { uid: "d110", token: "t110" })).status, 200);
  await w.deliver();
  // Exactly one alert, and the one its (now 1.9) app understands: the lock job
  // drops it at send time, and the v1 reminder — re-checked at send time too —
  // goes instead.
  const got = kinds(w.sent(), "t110");
  assert.equal(got.length, 1);
  assert.deepEqual(got[0].po, { v: 1, f: PL1, l: "MIXAAA" });
});

test("7A · preferences: a 1.9 app gets the v1.9 answer (default off, no new field); a 1.10 app the per-type map", async (t) => {
  const w = compatWorld(t);
  const old = await w.get("/notification-prefs?uid=fresh19");
  assert.deepEqual(Object.keys(old).sort(), ["competitions", "mute", "offers", "registered", "results", "reveal", "uid", "updatedAt"]);
  assert.deepEqual([old.reveal, old.results], [false, false]);
  const neu = await w.get("/notification-prefs?uid=fresh110&appVersion=1.10.0");
  assert.deepEqual(neu.alerts, { gamesIn: true, lock: true, reveal: true, results: true, roundComplete: true, adminReminder: true });
  // A 1.9 app's write stays a v1.9 write; registering keeps it v1.9.
  let r = await w.post("/notification-prefs", { uid: "fresh19", reveal: true, updatedAt: 1 });
  assert.deepEqual([r.body.reveal, r.body.results, r.body.alerts], [true, false, undefined]);
  await w.post("/push-token", { uid: "fresh19", token: "tf" });
  const rec = JSON.parse(w.kv.store.get("push:fresh19"));
  assert.deepEqual([rec.alerts, rec.appVersion, rec.results], [undefined, undefined, undefined]);
  // The same player upgrading to 1.10: the new types ON, their OFF kept.
  await w.post("/push-token", { uid: "fresh19", token: "tf", appVersion: "1.10.0" });
  assert.deepEqual(JSON.parse(w.kv.store.get("push:fresh19")).alerts,
    { gamesIn: true, lock: true, reveal: true, results: false, roundComplete: true, adminReminder: true });
  r = await w.post("/notification-prefs", { uid: "x", appVersion: "one-ten" });
  assert.equal(r.status, 400);
});

test("7A · results: a 1.9 device keeps the 'and … is complete' variant; a 1.10 device does not", async (t) => {
  const w = compatWorld(t);
  await w.refresh();
  await publish(w, "w2027-02-02");
  t.mock.timers.setTime(ms("2027-02-06T19:00:00Z"));
  for (const id of [PL1, PL2, E1]) w.feed.fixtures = w.feed.fixtures.map((f) => (f.id === id ? { ...f, status: "complete", result: [1, 0] } : f));
  await w.refresh();
  w.sent();
  await w.cron();
  await w.deliver();
  const sent = w.sent().filter((s) => s.po?.k === "results");
  assert.match(kinds(sent, "t19")[0].body, /^You scored \+0 today — and .+ is complete\. See everyone's picks, points and the tables\.$/);
  assert.equal(kinds(sent, "t110")[0].body, "You scored +0 from 3 matches. See everyone's picks and points.");
  assert.deepEqual(kinds(sent, "t19")[0].po, kinds(sent, "t110")[0].po, "the results payload itself is the v1.9 one for both");
});

test("7A · slots ON: a 1.9 device keeps the podium alert and the admin nudge; 1.10 gets Round complete and the reminder; neither gets the other's", async (t) => {
  const w = compatWorld(t, {
    cutoff: "2027-02-02T00:00:00Z",
    extraLeagues: [{ code: "MIX110", competitions: ["PL", "ELC"], members: [{ uid: "d110" }, { uid: "d19" }] }],
  });
  t.mock.timers.setTime(ms("2027-02-01T12:00:00Z"));
  await w.refresh();
  await w.loop(Date.now());
  // Admin nudges: d19 administers MIXAAA (1.9) and d110 MIX110 (1.10).
  for (const at of ["2027-02-02T00:30:00Z", "2027-02-04T13:00:00Z", "2027-02-04T20:00:00Z"]) {
    t.mock.timers.setTime(ms(at));
    await w.loop(Date.now());
  }
  let sent = w.sent();
  assert.deepEqual(kinds(sent, "t19").map((s) => s.body), ["Set this week's fixtures for your league", "Matchweek 23 is open — set your fixtures"],
    "1.9: the nudges it has always had (slot A opened Mon 1 Feb; matchweek 23 on Tue)");
  assert.ok(kinds(sent, "t19").every((s) => !s.po || s.po.v === 1), "and only v1 routing");
  assert.deepEqual(kinds(sent, "t110").map((s) => s.body), [
    "Your mates are waiting. Set 1 round by Fri 5 Feb at 12:30, or we'll pick at random. 2 more rounds need setting after that."]);
  // Play slot A: publish, settle the whole weekend.
  t.mock.timers.setTime(ms("2027-02-04T21:00:00Z"));
  await publish(w, A);
  assert.equal((await w.post("/league/slate", { uid: "d110", code: "MIX110", period: A, mode: "custom", fixtureIds: [PL1, PL2, PL3] })).status, 200);
  assert.equal((await w.post("/pick", { uid: "d19", matchId: PL1, p1: 1, p2: 0 })).status, 200);
  assert.equal((await w.post("/pick", { uid: "d110", matchId: PL1, p1: 1, p2: 0 })).status, 200);
  t.mock.timers.setTime(ms("2027-02-07T19:00:00Z"));
  w.feed.fixtures = w.feed.fixtures.map((f) => (f.startAt < "2027-02-08" ? { ...f, status: "complete", result: [1, 0] } : f));
  await w.refresh();
  w.sent();
  await w.cron();
  await w.cron();
  await w.deliver();
  sent = w.sent();
  const podium19 = kinds(sent, "t19").filter((s) => /See who made the podium/.test(s.body));
  const podium110 = kinds(sent, "t110").filter((s) => /See who made the podium/.test(s.body));
  assert.ok(podium19.length >= 1, "1.9 keeps the podium alert");
  assert.ok(podium19.every((s) => s.po.v === 1 && Object.keys(s.po).length === 2), "the v1 podium payload, one per league");
  assert.equal(podium110.length, 0, "1.10 gets Round complete instead");
  assert.equal(kinds(sent, "t110").filter((s) => s.po?.k === "round").length, 1);
  assert.equal(kinds(sent, "t19").filter((s) => s.po?.k === "round" || s.po?.k === "lock").length, 0);
});

test("7A · a 1.9 heir is never sent the new succession alert", async (t) => {
  const w = compatWorld(t);
  w.kv.store.set("member:MIXAAA:d19", JSON.stringify({ nick: "Old", since: 1 }));
  w.kv.store.set("member:MIXAAA:d110", JSON.stringify({ nick: "New", since: 2 }));
  // d19 is the admin; d110 (1.10) leaves first, then d19 leaves -> heir? none: add a 1.9 heir.
  w.kv.store.set("member:MIXAAA:h19", JSON.stringify({ nick: "Heir", since: 3 }));
  w.kv.store.set("push:h19", JSON.stringify(V19("th19")));
  assert.equal((await w.post("/league/leave", { uid: "d110", code: "MIXAAA" })).status, 200);
  const r = await w.post("/league/leave", { uid: "d19", code: "MIXAAA" });
  assert.equal(r.body.owner, "h19");
  assert.deepEqual(w.sent().filter((s) => s.to === "th19"), []);
});

// ===========================================================================
// Part B — differential against the released v1.9 worker
// ===========================================================================

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const BASELINE = "d0a5a7d";

async function loadBaseline() {
  try {
    execSync(`git -C "${REPO}" cat-file -e ${BASELINE}^{commit}`, { stdio: "ignore" });
  } catch { return null; }
  const dir = mkdtempSync(join(tmpdir(), "po-v19-"));
  execSync(`git -C "${REPO}" archive ${BASELINE} worker/src | tar -x -C "${dir}"`);
  const src = join(dir, "worker", "src");
  const imp = (p) => import(new URL(`file://${join(src, p)}`).href);
  const [w, reveal, ledger, apns] = await Promise.all([imp("worker.js"), imp("reveal.js"), imp("notify/ledger.js"), imp("apns.js")]);
  return { worker: w.default, weeklyLoop: w.weeklyLoop, RevealSlot: reveal.RevealSlot, NotifyLedger: ledger.NotifyLedger, resetTokens: apns._resetTokenCache };
}

/** One season for 1.9 devices only, slots unset — what is live today. */
async function season(t, modules) {
  t.mock.timers.setTime(ms("2027-02-02T09:00:00Z"));
  modules.resetTokens();
  const w = world({ client: "1.9",
    fixtures: SEASON(), cutoff: null, ledger: true, modules,
    leagues: [
      { code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "a19" }, { uid: "b19" }, { uid: "c19" }] },
      { code: "PLONLY", competitions: ["PL"], members: [{ uid: "b19" }, { uid: "a19" }] },
      { code: "SETFGT", competitions: ["PL"], rule: { method: "allEligible", competitionScope: "PL", count: 6 },
        members: [{ uid: "c19" }, { uid: "a19" }] },
    ],
    push: {
      a19: V19("ta", { reveal: true, results: true }), b19: V19("tb"), c19: V19("tc", { results: true, mute: ["ELC"] }),
    },
  });
  const transcript = [];
  const record = (phase) => {
    for (const a of w.apns.splice(0)) {
      const h = a.headers || {};
      transcript.push(JSON.stringify([phase, a.token, a.body,
        h["apns-collapse-id"] ?? null, h["apns-expiration"] ?? null, h["apns-push-type"] ?? null, h["apns-priority"] ?? null]));
    }
  };
  const answer = async (phase, path, body) => {
    const r = body ? await w.post(path, body) : { body: await w.get(path) };
    transcript.push(JSON.stringify([phase, path, r.body]));
  };
  const at = async (iso) => { t.mock.timers.setTime(ms(iso)); await w.refresh(); };
  // Every read a 1.9 app makes, as it makes it (no appVersion): the season and
  // round views of all three leagues, and both fixture feeds.
  const reads = async (phase) => {
    for (const path of [
      "/state?code=MIXAAA&uid=a19", "/state?code=PLONLY&uid=b19", "/state?code=SETFGT&uid=c19",
      "/state?code=MIXAAA&period=w2027-02-02&uid=a19", "/state?code=PLONLY&period=23&uid=b19",
      "/fixtures?competition=PL&wx=1", "/fixtures?competition=ELC&wx=1",
    ]) await answer(`read:${phase}`, path);
  };
  const tick = async (phase) => { await w.cron(); await w.deliver(); record(phase); };
  const reveal = async (phase) => {
    for (const name of ["slot:" + ms("2027-02-06T12:30:00Z"), "slot:" + ms("2027-02-06T15:00:00Z")]) {
      const slot = w.ns.instance(name);
      if (slot.status()) await w.call(() => slot.alarm());
    }
    await w.deliver();
    record(phase);
  };

  await w.refresh();
  for (const uid of ["a19", "b19", "c19", "nobody"]) await answer("prefs", `/notification-prefs?uid=${uid}`);
  await answer("prefs-post", "/notification-prefs", { uid: "b19", results: true, updatedAt: 5 });
  await answer("prefs-post", "/notification-prefs", { uid: "b19", offers: { reveal: true } });
  await answer("prefs-post", "/notification-prefs", { uid: "a19", mute: ["ELC"] });
  await tick("tue-open");                                              // nudges, set-and-forget publishes
  await reads("tue");
  await at("2027-02-03T10:00:00Z");
  await answer("slate", "/league/slate", { uid: "a19", code: "MIXAAA", period: "w2027-02-02", mode: "custom", fixtureIds: [PL1, E1] });
  await answer("slate", "/league/slate", { uid: "a19", code: "MIXAAA", period: "w2027-02-02", mode: "custom", fixtureIds: [PL1, PL2, E1] });
  record("published");
  await reads("published");
  await at("2027-02-05T13:00:00Z");
  await tick("fallback");                                              // PLONLY auto-published
  await answer("pick", "/pick", { uid: "a19", matchId: PL1, p1: 2, p2: 1 });
  await answer("pick", "/pick", { uid: "c19", matchId: PL2, p1: 0, p2: 0 });
  await at("2027-02-06T11:45:00Z");
  await tick("reminders-1230");
  await at("2027-02-06T12:05:00Z");
  await tick("arm-1230");
  await at("2027-02-06T12:32:00Z");
  await reveal("reveal-1230");
  await at("2027-02-06T14:15:00Z");
  await tick("reminders-1500");
  await at("2027-02-06T14:40:00Z");
  await tick("arm-1500");
  await at("2027-02-06T15:02:00Z");
  await reveal("reveal-1500");
  await reads("reveal");
  await at("2027-02-06T19:00:00Z");
  for (const [id, result] of [[PL1, [2, 1]], [PL2, [1, 1]], [E1, [0, 2]]]) w.feed.fixtures = w.feed.fixtures.map((f) => (f.id === id ? { ...f, status: "complete", result } : f));
  await w.refresh();
  await tick("results-sat");
  await at("2027-02-07T18:00:00Z");
  w.feed.fixtures = w.feed.fixtures.map((f) => (f.id === PL3 ? { ...f, status: "complete", result: [0, 0] } : f));
  await w.refresh();
  await tick("results-sun");
  await tick("results-sun-again");
  await reads("final");
  return transcript;
}

test("7B · differential: every push and preference answer a 1.9 device gets is byte-identical to the v1.9 worker's", async (t) => {
  const baseline = await loadBaseline();
  if (!baseline) { t.skip(`v1.9 worker (${BASELINE}) not in local history`); return; }
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-02T09:00:00Z") });
  const before = await season(t, baseline);
  const after = await season(t, CURRENT);
  const pushes = before.filter((line) => line.includes('"aps"')).length;
  const readCount = before.filter((line) => line.startsWith('["read:')).length;
  t.diagnostic(`${before.length} observations (${pushes} pushes, ${readCount} /state and /fixtures reads) across nudges, publishes, fallback, reminders, reveals, results and podiums`);
  assert.ok(pushes >= 15, `the season exercises the alert paths (${pushes} pushes)`);
  for (const kind of ["kicks off at", "Mates' picks|kicked off", "results are in", "is set", "open", "podium"]) {
    assert.ok(before.some((line) => new RegExp(kind).test(line)), `the season covers: ${kind}`);
  }
  // Each entry is [phase, device, payload, headers…]. Within one phase, pushes
  // to several devices go out concurrently (Promise.all) in either build, so
  // their ORDER is not a contract; the set of (phase, device, bytes) is.
  assert.equal(after.length, before.length);
  assert.deepEqual([...after].sort(), [...before].sort());
});

// ===========================================================================
// Part C — Option B: the 1.9 compatibility view with round slots ON
// ===========================================================================

import { readFileSync } from "node:fs";
import { SEASON as SLOT_SEASON, B as SLOT_B, C as SLOT_C, M1, M2 } from "./slots_harness.mjs";

const REFUSAL = "Update Prem Oracle to set this league's rounds — this version can't show them. We'll pick at random if they're not set.";
const idOf = (comp, md, n) => fx(comp, md, n, "2027-01-01T00:00:00Z").id;
const ids = (list) => list.map((f) => f.id);
const strip = (state) => JSON.parse(JSON.stringify(state));

/** A mixed league, admin on 1.10, one member on 1.9; slots A, B, C published. */
async function slotWeek(t) {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  _resetTokenCache();
  const w = world({
    fixtures: SLOT_SEASON(),
    leagues: [
      { code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "d110", since: 1 }, { uid: "d19", since: 2 }, { uid: "x110", since: 3 }] },
      { code: "MIX19A", competitions: ["PL", "ELC"], members: [{ uid: "d19", since: 1 }, { uid: "d110", since: 2 }] },
      { code: "PLONLY", competitions: ["PL"], members: [{ uid: "d19", since: 1 }, { uid: "d110", since: 2 }] },
    ],
  });
  await w.refresh();
  await w.loop(Date.now());
  const all = SLOT_SEASON();
  const pickSlot = { [A]: ids(all.slice(0, 4)), [SLOT_B]: [M1, M2], [SLOT_C]: ids(all.slice(7, 10)) };
  for (const [period, fixtureIds] of Object.entries(pickSlot)) {
    const r = await w.post("/league/slate", { uid: "d110", code: "MIXAAA", period, mode: "custom", fixtureIds });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  return { w, pickSlot };
}

test("B · a 1.9 device sees the Tuesday–Monday week holding the earliest open slot; 1.10 sees the slot", async (t) => {
  const { w, pickSlot } = await slotWeek(t);
  // Slot A (6–7 Feb) is played and settled; B (Tue 9 Feb) and C (Sat 13 Feb) share the week of Tue 9 Feb.
  t.mock.timers.setTime(ms("2027-02-08T10:00:00Z"));
  w.feed.fixtures = w.feed.fixtures.map((f) => (pickSlot[A].includes(f.id) || f.startAt < "2027-02-08" ? { ...f, status: "complete", result: [1, 0] } : f));
  await w.refresh();
  const v110 = await w.get("/state?code=MIXAAA&uid=d110");
  const v19 = await w.get19("/state?code=MIXAAA&uid=d19");
  assert.equal(v110.currentPeriod, SLOT_B);
  assert.equal(v19.currentPeriod, "w2027-02-09", "the week, not the slot id");
  assert.equal(v19.currentWindowLabel, "Tue 9 – Mon 15 Feb");
  assert.equal(v19.currentMatchday, null);
  const start = new Map(SLOT_SEASON().map((f) => [f.id, Date.parse(f.startAt)]));
  const byKick = (list) => [...list].sort((x, y) => start.get(x) - start.get(y) || x.localeCompare(y));
  const union = byKick([...pickSlot[SLOT_B], ...pickSlot[SLOT_C]]);
  assert.deepEqual(v19.currentSlate.fixtureIds, union, "the union of both slots' line-ups, by kickoff (then id)");
  assert.equal(v19.currentSlate.period, "w2027-02-09");
  assert.equal(v19.currentSlate.lockAt, "2027-02-09T19:45:00.000Z", "locks at the earliest kickoff of the union");
  assert.equal(v19.currentSlate.locked, false);
  assert.equal(v19.awaitingPublish, false);
  assert.equal(v19.currentDraft, null);
  for (const key of ["openSlots", "currentSlotLabel", "periodLabels"]) assert.equal(key in v19, false, key);
  assert.equal("autoPicked" in v19.currentSlate, false);
  // The 1.9 fixture feed carries no slot field at all; 1.10's does.
  const feed19 = await w.get19("/fixtures?competition=ELC");
  const feed110 = await w.get("/fixtures?competition=ELC");
  assert.ok(feed19.fixtures.every((f) => !("slot" in f) && !("roundRef" in f) && !("slotEra" in f)));
  assert.ok(feed110.fixtures.some((f) => f.slot === SLOT_B));
  // The union locks per its own earliest kickoff: Tue 20:00 it reads locked.
  t.mock.timers.setTime(ms("2027-02-09T20:00:00Z"));
  assert.equal((await w.get19("/state?code=MIXAAA&uid=d19")).currentSlate.locked, true);
});

test("B · a 1.9 pick saves per fixture, and counts in its slot exactly as a 1.10 pick does", async (t) => {
  const { w, pickSlot } = await slotWeek(t);
  t.mock.timers.setTime(ms("2027-02-08T10:00:00Z"));
  const [cFirst] = pickSlot[SLOT_C];
  assert.equal((await w.post19("/pick", { uid: "d19", matchId: cFirst, p1: 2, p2: 0 })).status, 200);
  assert.equal((await w.post("/pick", { uid: "d110", matchId: cFirst, p1: 2, p2: 0 })).status, 200);
  assert.deepEqual(Object.keys(JSON.parse(w.kv.store.get(`picks:${cFirst}`))).sort(), ["d110", "d19"]);
  assert.equal((await w.post19("/pick", { uid: "d19", matchId: M1, p1: 1, p2: 1 })).status, 200, "a midweek slot pick too");
});

test("B · DISPLAY-ONLY: week = sum of its slots; season tables, medals and the cabinet identical for 1.9 and 1.10; no fixture twice", async (t) => {
  const { w, pickSlot } = await slotWeek(t);
  t.mock.timers.setTime(ms("2027-02-05T10:00:00Z"));
  const everyone = ["d110", "d19", "x110"];
  const all = SLOT_SEASON();
  // Everyone predicts everything (varied), via their own app version.
  for (const [i, f] of all.entries()) {
    for (const [k, uid] of everyone.entries()) {
      const send = uid === "d19" ? w.post19 : w.post;
      assert.equal((await send("/pick", { uid, matchId: f.id, p1: (i + k) % 3, p2: (i * k) % 2 })).status, 200);
    }
  }
  // All three slots finish.
  t.mock.timers.setTime(ms("2027-02-15T10:00:00Z"));
  w.feed.fixtures = w.feed.fixtures.map((f, i) => ({ ...f, status: "complete", result: [i % 3, (i + 1) % 2] }));
  await w.refresh();
  // Season: byte-identical standings, medals, wins and cabinet whichever app reads.
  const s110 = await w.get("/state?code=MIXAAA&uid=d19");
  const s19 = await w.get19("/state?code=MIXAAA&uid=d19");
  assert.deepEqual(strip(s19.table), strip(s110.table), "season table, wins and podium counts");
  assert.deepEqual(strip(s19.cabinet), strip(s110.cabinet), "trophy cabinet");
  // The week a 1.9 app opens is exactly its two slots, added — never more.
  const week = await w.get19("/state?code=MIXAAA&period=w2027-02-09&uid=d19");
  const b = await w.get(`/state?code=MIXAAA&period=${SLOT_B}&uid=d19`);
  const c = await w.get(`/state?code=MIXAAA&period=${SLOT_C}&uid=d19`);
  assert.equal(week.complete, true);
  const weekIds = week.reveal.map((r) => r.id);
  assert.deepEqual([...weekIds].sort(), [...pickSlot[SLOT_B], ...pickSlot[SLOT_C]].sort());
  assert.equal(new Set(weekIds).size, weekIds.length, "each fixture once");
  const pts = (state) => Object.fromEntries(state.table.map((row) => [row.uid, row.pts]));
  for (const uid of everyone) {
    assert.equal(pts(week)[uid], pts(b)[uid] + pts(c)[uid], `${uid}: the week is its slots added`);
    // Per fixture: each counted once, in the week as in its slot.
    const perFixture = week.reveal.map((r) => r.picks.find((p) => p.uid === uid)?.pts || 0);
    assert.equal(perFixture.reduce((x, y) => x + y, 0), pts(week)[uid]);
  }
  // And the season total is every slot's, once: A + B + C (no week double-count).
  const a = await w.get(`/state?code=MIXAAA&period=${A}&uid=d19`);
  for (const uid of everyone) {
    assert.equal(s19.table.find((row) => row.uid === uid).pts, pts(a)[uid] + pts(b)[uid] + pts(c)[uid], `${uid}: season = A + B + C`);
  }
  // Medals stay per slot: three podiums' worth across A, B, C — the week's
  // combined podium is a display and awards nothing.
  const medalCount = s19.table.reduce((n, row) => n + row.podiums.gold + row.podiums.silver + row.podiums.bronze, 0);
  const slotPodiums = [a, b, c].reduce((n, state) => n + state.podium.length, 0);
  assert.equal(medalCount, slotPodiums);
  assert.deepEqual(strip((await w.get19("/state?code=MIXAAA&uid=d19")).table), strip(s110.table), "reading the week changed nothing");
});

test("B · a 1.9 admin's week line-up is refused with the update message; nothing written; the auto-pick still publishes", async (t) => {
  const { w } = await slotWeek(t);
  for (const action of ["publish", "draft"]) {
    const r = await w.post19("/league/slate", { uid: "d19", code: "MIX19A", period: "w2027-02-09", mode: "custom", fixtureIds: [M1], action });
    assert.equal(r.status, 426, action);
    assert.equal(r.body.error, REFUSAL);
    assert.equal(w.kv.store.has("custom_slate:MIX19A:w2027-02-09"), false, `${action}: nothing written`);
  }
  // The same admin on 1.10 sets slot rounds normally.
  assert.equal((await w.post("/league/slate", { uid: "d19", code: "MIX19A", period: SLOT_C, mode: "custom", fixtureIds: [idOf("PL", 24, 1)] })).status, 200);
  // Slot B was never set: the auto-pick publishes it 24 h before its first kickoff.
  t.mock.timers.setTime(ms("2027-02-08T20:00:00Z"));
  w.feed.fixtures = w.feed.fixtures.map((f) => (f.startAt < "2027-02-08" ? { ...f, status: "complete", result: [1, 0] } : f));
  await w.refresh();
  await w.loop(Date.now());
  const auto = JSON.parse(w.kv.store.get(`custom_slate:MIX19A:${SLOT_B}`));
  assert.equal(auto.autoPicked, true);
  // And the 1.9 app is then shown that line-up in its week.
  const v19 = await w.get19("/state?code=MIX19A&uid=d19");
  assert.equal(v19.currentPeriod, "w2027-02-09");
  assert.ok(auto.fixtureIds.every((id) => v19.currentSlate.fixtureIds.includes(id)));
});

test("B · single-competition leagues are untouched with slots ON: a 1.9 device reads exactly what the v1.9 worker gives", async (t) => {
  const baseline = await loadBaseline();
  if (!baseline) { t.skip(`v1.9 worker (${BASELINE}) not in local history`); return; }
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  const run = async (modules) => {
    modules.resetTokens();
    const w = world({
      client: "1.9", modules, fixtures: SLOT_SEASON(),
      leagues: [{ code: "PLONLY", competitions: ["PL"], members: [{ uid: "d19", since: 1 }, { uid: "m", since: 2 }] }],
    });
    await w.refresh();
    if (modules === CURRENT) await w.loop(Date.now());          // slots ON and frozen in this world
    await w.post19("/league/slate", { uid: "d19", code: "PLONLY", period: "23", mode: "custom", fixtureIds: [idOf("PL", 23, 1), idOf("PL", 23, 2)] });
    await w.post19("/pick", { uid: "m", matchId: idOf("PL", 23, 1), p1: 1, p2: 0 });
    t.mock.timers.setTime(ms("2027-02-08T12:00:00Z"));
    w.feed.fixtures = w.feed.fixtures.map((f) => (f.startAt < "2027-02-08" ? { ...f, status: "complete", result: [1, 0] } : f));
    await w.refresh();
    const out = [];
    for (const path of ["/state?code=PLONLY&uid=d19", "/state?code=PLONLY&period=23&uid=d19", "/state?code=PLONLY&period=24&uid=d19", "/fixtures?competition=PL&wx=1"]) {
      out.push(JSON.stringify(await w.get19(path)));
    }
    t.mock.timers.setTime(ms("2027-02-01T12:00:00Z"));
    return out;
  };
  const before = await run(baseline);
  const after = await run(CURRENT);
  assert.deepEqual(after, before);
});

test("B · festive (real feed): 29–30 Dec and 1–3 Jan are ONE 1.9 week; its line-up is both slots", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2026-12-20T12:00:00Z") });
  _resetTokenCache();
  const read = (file) => JSON.parse(readFileSync(new URL(`../../data/${file}`, import.meta.url), "utf8")).fixtures;
  const festive = [...read("fixtures.json"), ...read("fixtures-elc.json")]
    .filter((f) => f.startAt >= "2026-12-26" && f.startAt < "2027-01-08");
  const w = world({ fixtures: festive, cutoff: "2026-12-22T00:00:00Z",
    leagues: [{ code: "XMAS", competitions: ["PL", "ELC"], members: [{ uid: "d110", since: 1 }, { uid: "d19", since: 2 }] }] });
  await w.refresh();
  await w.loop(Date.now());
  const inSlot = (from, to) => festive.filter((f) => f.startAt >= from && f.startAt < to).map((f) => f.id);
  const boxing = inSlot("2026-12-26", "2026-12-28");
  const mid = inSlot("2026-12-29", "2026-12-31").slice(0, 4);
  const newYear = inSlot("2027-01-01", "2027-01-04").slice(0, 5);
  for (const [period, fixtureIds] of [["r2026-12-25-we", boxing.slice(0, 3)], ["r2026-12-29-mw", mid], ["r2027-01-01-we", newYear]]) {
    const r = await w.post("/league/slate", { uid: "d110", code: "XMAS", period, mode: "custom", fixtureIds });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  // Boxing Day played; it is now Mon 28 Dec.
  t.mock.timers.setTime(ms("2026-12-28T12:00:00Z"));
  w.feed.fixtures = w.feed.fixtures.map((f) => (boxing.includes(f.id) ? { ...f, status: "complete", result: [2, 1] } : f));
  await w.refresh();
  const v110 = await w.get("/state?code=XMAS&uid=d110");
  const v19 = await w.get19("/state?code=XMAS&uid=d19");
  assert.equal(v110.currentPeriod, "r2026-12-29-mw");
  assert.equal(v19.currentPeriod, "w2026-12-29");
  assert.equal(v19.currentWindowLabel, "Tue 29 Dec – Mon 4 Jan");
  const start = new Map(festive.map((f) => [f.id, Date.parse(f.startAt)]));
  const both = [...mid, ...newYear].sort((x, y) => start.get(x) - start.get(y) || x.localeCompare(y));
  assert.deepEqual(v19.currentSlate.fixtureIds, both, "both festive slots, in kickoff order");
  assert.equal(v19.currentSlate.lockAt, new Date(Math.min(...[...mid, ...newYear].map((id) => Date.parse(festive.find((f) => f.id === id).startAt)))).toISOString());
  const week = await w.get19("/state?code=XMAS&period=w2026-12-29&uid=d19");
  assert.deepEqual(week.slate.fixtureIds, both);
  assert.equal(week.windowLabel, "Tue 29 Dec – Mon 4 Jan");
  // Boxing Day's slot sits in the week before, for a 1.9 app.
  const boxingWeek = await w.get19("/state?code=XMAS&period=w2026-12-22&uid=d19");
  assert.deepEqual([...boxingWeek.slate.fixtureIds].sort(), boxing.slice(0, 3).sort());
  assert.equal(boxingWeek.complete, true);
});
