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
  return world({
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
  const w = world({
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
  await at("2027-02-03T10:00:00Z");
  await answer("slate", "/league/slate", { uid: "a19", code: "MIXAAA", period: "w2027-02-02", mode: "custom", fixtureIds: [PL1, E1] });
  await answer("slate", "/league/slate", { uid: "a19", code: "MIXAAA", period: "w2027-02-02", mode: "custom", fixtureIds: [PL1, PL2, E1] });
  record("published");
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
  await at("2027-02-06T19:00:00Z");
  for (const [id, result] of [[PL1, [2, 1]], [PL2, [1, 1]], [E1, [0, 2]]]) w.feed.fixtures = w.feed.fixtures.map((f) => (f.id === id ? { ...f, status: "complete", result } : f));
  await w.refresh();
  await tick("results-sat");
  await at("2027-02-07T18:00:00Z");
  w.feed.fixtures = w.feed.fixtures.map((f) => (f.id === PL3 ? { ...f, status: "complete", result: [0, 0] } : f));
  await w.refresh();
  await tick("results-sun");
  await tick("results-sun-again");
  return transcript;
}

test("7B · differential: every push and preference answer a 1.9 device gets is byte-identical to the v1.9 worker's", async (t) => {
  const baseline = await loadBaseline();
  if (!baseline) { t.skip(`v1.9 worker (${BASELINE}) not in local history`); return; }
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-02T09:00:00Z") });
  const before = await season(t, baseline);
  const after = await season(t, CURRENT);
  const pushes = before.filter((line) => line.includes('"aps"')).length;
  t.diagnostic(`${before.length} observations (${pushes} pushes) across nudges, publishes, fallback, reminders, reveals, results and podiums`);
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
