// v1.10 Slice B — round slots and the new alerts, END TO END through the real
// worker: the real endpoints, the real cron loop, the real queue consumer, the
// real RevealSlot claims over SQLite, and APNs signed with a real key and
// intercepted at fetch. The clock is node:test's mock — no test reads the wall
// clock — so every boundary is the one asserted.
//
//   5  a postponed game voided, then rescheduled into a future slot (fresh pick)
//   10 per-fixture locking across overlapping slots
//   12 independent settlement and podiums per slot
//   13 auto-pick, alerts and the admin reminder each fire exactly once
//   14 a mixed PL+ELC league end to end
//   15 legacy calendar-window history byte-identical
//   +  lock-alert de-dup across leagues, round-complete copy, voided games,
//      the admin leaving, opt-out counts, slot display names
import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import worker, { planLockAlerts } from "../src/worker.js";
import { _resetTokenCache } from "../src/apns.js";
import {
  A, B, C, R, CUTOFF, MIN, HOUR, ms, fx, world, SEASON, PL1, PL2, PL3, E1, E2, M1, M2,
} from "./slots_harness.mjs";

const samples = {};

test("14 · a mixed PL+ELC league, end to end — with 5, 10, 12, 13 and the alerts along the way", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-01-22T12:00:00Z") });
  const at = (iso) => t.mock.timers.setTime(ms(iso));
  _resetTokenCache();
  const w = world({
    fixtures: SEASON(),
    leagues: [
      { code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "ann", since: 1 }, { uid: "bob", since: 2 }, { uid: "cat", since: 3 }] },
      { code: "MIXBBB", competitions: ["PL", "ELC"], members: [{ uid: "bob", since: 1 }, { uid: "dan", since: 2 }] },
      { code: "PLONLY", competitions: ["PL"], members: [{ uid: "cat", since: 1 }, { uid: "ann", since: 2 }] },
    ],
    // v1.9-shaped records: reveal/results absent (OFF) except dan's results.
    // 1.10 devices on v1.9-shaped records (never re-registered since): reveal/
    // results absent (OFF) except dan's results; the new types ON.
    push: { ann: { token: "t-ann", appVersion: "1.10.0" }, bob: { token: "t-bob", appVersion: "1.10.0" },
      cat: { token: "t-cat", appVersion: "1.10.0" }, dan: { token: "t-dan", results: true, appVersion: "1.10.0" } },
  });
  await w.refresh();

  await t.test("the cutoff is validated, and rounds freeze only as they come inside 14 days", async () => {
    await w.loop(Date.now());
    const registry = JSON.parse(w.kv.store.get("rounds:registry"));
    assert.equal(registry.cutoff.ok, true);
    assert.deepEqual(registry.rounds, {}, "15 days out: nothing published yet");
    at("2027-02-01T12:00:00Z");
    await w.loop(Date.now());
    assert.deepEqual(JSON.parse(w.kv.store.get("rounds:registry")).rounds, {
      "ELC:2026-27:31": A, "ELC:2026-27:32": B, "ELC:2026-27:33": C, "PL:2026-27:23": A, "PL:2026-27:24": C,
    });
    assert.equal(w.sent().length, 0, "no per-slot nudge to a slot league's admin");
  });

  await t.test("several slots are open at once; the admin sets two in one visit", async () => {
    const state = await w.get("/state?code=MIXAAA&uid=ann");
    assert.deepEqual(state.openSlots.map((s) => [s.period, s.label, s.competitions, s.poolSize, s.published]), [
      [A, "Weekend round · 6–7 Feb", ["ELC", "PL"], 5, false],
      [B, "Midweek round · 9 Feb", ["ELC"], 2, false],
      [C, "Weekend round · 13 Feb", ["ELC", "PL"], 3, false],
    ]);
    assert.equal(state.currentPeriod, A);
    assert.equal(state.currentSlotLabel, "Weekend round · 6–7 Feb");
    let r = await w.post("/league/slate", { uid: "ann", code: "MIXAAA", period: A, mode: "custom", fixtureIds: [PL1, PL2, E1, E2] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await w.post("/league/slate", { uid: "ann", code: "MIXAAA", period: B, mode: "custom", fixtureIds: [M1, M2] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // A fixture from another slot is not selectable in this one.
    r = await w.post("/league/slate", { uid: "ann", code: "MIXAAA", period: C, mode: "custom", fixtureIds: [M1] });
    assert.equal(r.status, 400);
    const sent = w.sent();
    assert.deepEqual(sent.filter((s) => s.to === "t-bob").map((s) => s.body), [
      "Weekend round · 6–7 Feb is set — 4 fixtures are open. Get your picks in!",
      "Midweek round · 9 Feb is set — 2 fixtures are open. Get your picks in!",
    ]);
    samples.gamesIn = sent[0];
    assert.ok(!sent.some((s) => s.to === "t-ann"), "not the admin who set it");
  });

  await t.test("13 · ONE last-chance reminder per admin, a day before the earliest auto-pick — exactly once", async () => {
    at("2027-02-04T13:00:00Z");
    await w.loop(Date.now());
    await w.loop(Date.now());
    at("2027-02-04T13:15:00Z");
    await w.loop(Date.now());
    const sent = w.sent();
    const reminders = sent.filter((s) => /mates are waiting/.test(s.body));
    assert.deepEqual(reminders.map((s) => [s.to, s.title, s.body]), [
      // bob: MIXBBB's three unset slots — ONE due at the earliest auto-pick
      // (Fri 5 Feb 12:30), two with later deadlines (v1.10 B5: never implied
      // to share the first one).
      ["t-bob", "Your league", "Your mates are waiting. Set 1 round by Fri 5 Feb at 12:30, or we'll pick at random. 2 more rounds need setting after that."],
      // cat (PLONLY, a single-competition league) is NOT here: their admin
      // keeps the existing "Matchweek 23 is open" nudge instead (B8).
    ]);
    assert.deepEqual(reminders[0].po, { v: 1, l: "MIXBBB", r: "picker", p: A });
    samples.adminReminder = reminders[0];
    assert.ok(!sent.some((s) => s.to === "t-ann" && /mates are waiting/.test(s.body)), "ann's only unset slot auto-picks next week");
  });

  await t.test("13 · auto-pick runs once per slot, 24 h out, random N balanced across competitions; autoPicked is stored", async () => {
    at("2027-02-05T12:45:00Z");
    await w.loop(Date.now());
    await w.loop(Date.now());
    const slate = JSON.parse(w.kv.store.get(`custom_slate:MIXBBB:${A}`));
    assert.equal(slate.autoPicked, true);
    assert.equal(slate.version, 1, "published once");
    assert.equal(slate.fixtureIds.length, 3);
    const comps = new Set(slate.fixtureIds.map((f) => f.split("-")[0]));
    assert.deepEqual([...comps].sort(), ["elc", "pl"], "balanced across both competitions");
    assert.ok(!w.kv.store.has(`custom_slate:MIXBBB:${B}`), "slot B auto-picks on its own clock");
    const plonly = JSON.parse(w.kv.store.get("custom_slate:PLONLY:23"));
    assert.equal(plonly.autoPicked, true, "a single-competition matchweek is auto-picked the same way");
    const sent = w.sent().filter((s) => /is set/.test(s.body));
    assert.equal(sent.filter((s) => s.to === "t-dan").length, 1, "one games-in push per member per slot");
    // The admin edits the auto-pick before the first kickoff: the flag stays.
    const r = await w.post("/league/slate", { uid: "bob", code: "MIXBBB", period: A, mode: "custom", fixtureIds: [PL1, PL2, E1, E2] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const edited = JSON.parse(w.kv.store.get(`custom_slate:MIXBBB:${A}`));
    assert.equal(edited.autoPicked, true);
    assert.equal(edited.version, 2);
    w.sent();
    const state = await w.get("/state?code=MIXBBB&uid=bob");
    assert.equal(state.openSlots.find((s) => s.period === A).autoPicked, true);
    assert.equal(state.currentSlate.autoPicked, true);
  });

  await t.test("picks go in", async () => {
    at("2027-02-05T18:00:00Z");
    for (const [uid, matchId, p1, p2] of [
      ["ann", PL1, 1, 0], ["ann", PL2, 1, 1], ["ann", E1, 0, 1], ["ann", E2, 1, 1],
      ["bob", PL2, 2, 2], ["dan", E1, 0, 1],
    ]) {
      const r = await w.post("/pick", { uid, matchId, p1, p2 });
      assert.equal(r.status, 200, `${uid} ${matchId}`);
    }
  });

  await t.test("5 · a game POSTPONED on the day is voided in its slot: dropped, its pick never scores", async () => {
    at("2027-02-06T09:00:00Z");
    await w.setFixture(E2, { status: "POSTPONED" });
    await w.loop(Date.now());
    assert.deepEqual(JSON.parse(w.kv.store.get("rounds:registry")).moved[E2],
      { from: [A], at: ms("2027-02-06T09:00:00Z"), status: "postponed" });
    assert.deepEqual(JSON.parse(w.kv.store.get(`custom_slate:MIXAAA:${A}`)).fixtureIds, [PL1, E1, PL2], "kickoff order, E2 gone");
    const notice = w.sent().filter((s) => /postponed/.test(s.body));
    assert.ok(notice.length >= 1);
    assert.match(notice[0].body, /no longer counts\. Weekend round · 6–7 Feb now scores 3 fixtures\./);
    const round = await w.get(`/state?code=MIXAAA&uid=ann&period=${A}`);
    assert.equal(round.slotLabel, "Weekend round · 6–7 Feb");
  });

  await t.test("lock alert · one push per player per kickoff, de-duplicated across leagues, exactly once", async () => {
    at("2027-02-06T11:45:00Z");
    // The cron fires on every tick inside the hour: planning twice sends once.
    await w.call(() => planLockAlerts(w.env, Date.now()));
    await w.call(() => planLockAlerts(w.env, Date.now()));
    await w.deliver();
    at("2027-02-06T12:00:00Z");
    await w.call(() => planLockAlerts(w.env, Date.now()));
    await w.deliver();
    const sent = w.sent();
    // ann picked it. bob plays it in BOTH mixed leagues: one push, one game.
    // cat plays it in MIXAAA and PLONLY: one push. dan: one.
    assert.deepEqual(sent.map((s) => s.to).sort(), ["t-bob", "t-cat", "t-dan"]);
    const bob = sent.find((s) => s.to === "t-bob");
    assert.deepEqual([bob.title, bob.body], ["Locks in 1 hour", "Kicks off at 12:30 and you haven't picked it yet."]);
    assert.deepEqual(bob.po, { v: 2, k: "lock", t: ms("2027-02-06T12:30:00Z"), r: "match", f: PL1, l: "MIXAAA",
      m: [{ f: PL1, h: "CHE", a: "LEE" }] });
    assert.equal(bob.collapse, `po-lk-${ms("2027-02-06T12:30:00Z")}`);
    assert.ok(!/Secret|Nick-/.test(JSON.stringify(sent)), "no league names, mates' names or picks");
    samples.lockOne = bob;
  });

  await t.test("lock alert · several games at one kickoff are one push; a pick made after planning is honoured", async () => {
    at("2027-02-06T14:15:00Z");
    await w.call(() => planLockAlerts(w.env, Date.now()));
    // cat picks one of the two between the plan and the send.
    at("2027-02-06T14:20:00Z");
    assert.equal((await w.post("/pick", { uid: "cat", matchId: PL2, p1: 0, p2: 0 })).status, 200);
    await w.deliver();
    const sent = w.sent();
    const by = Object.fromEntries(sent.map((s) => [s.to, s]));
    assert.deepEqual(Object.keys(by).sort(), ["t-bob", "t-cat", "t-dan"], "ann picked both; nobody is alerted for the voided game");
    assert.deepEqual([by["t-cat"].title, by["t-cat"].body], ["Locks in 1 hour", "Kicks off at 15:00 and you haven't picked it yet."]);
    assert.equal(by["t-bob"].po.f, E1);
    assert.equal(by["t-dan"].po.f, PL2);
  });

  await t.test("lock alert · 2 and 3 games say so", async () => {
    // A fresh player in MIXAAA who has picked nothing, for the 15:00 kickoff.
    // (Proved with the copy function's output through the same consumer.)
    at("2027-02-06T14:16:00Z");
    w.kv.store.set("member:MIXAAA:eve", JSON.stringify({ nick: "Eve", since: 1 }));
    w.kv.store.set("push:eve", JSON.stringify({ token: "t-eve", appVersion: "1.10.0" }));
    await w.call(() => planLockAlerts(w.env, Date.now()));
    await w.deliver();
    const eve = w.sent().find((s) => s.to === "t-eve");
    assert.deepEqual([eve.title, eve.body], ["2 games lock in 1 hour", "Both kick off at 15:00 and you haven't picked them yet."]);
    assert.equal(eve.po.r, "mypicks");
    assert.deepEqual(eve.po.m.map((m) => m.f).sort(), [E1, PL2].sort());
    samples.lockMany = eve;
    w.kv.store.delete("member:MIXAAA:eve");
  });

  await t.test("10 · picks lock per fixture across overlapping slots; each slot's line-up freezes at its own first kickoff", async () => {
    at("2027-02-06T13:00:00Z");
    assert.equal((await w.post("/pick", { uid: "bob", matchId: PL1, p1: 1, p2: 1 })).status, 403, "12:30 has kicked off");
    assert.equal((await w.post("/pick", { uid: "dan", matchId: PL2, p1: 3, p2: 0 })).status, 200, "15:00 has not");
    assert.equal((await w.post("/pick", { uid: "bob", matchId: M1, p1: 2, p2: 1 })).status, 200, "slot B is open at the same time");
    let r = await w.post("/league/slate", { uid: "ann", code: "MIXAAA", period: A, mode: "custom", fixtureIds: [PL1, PL2] });
    assert.equal(r.status, 409, "slot A's line-up froze at 12:30");
    r = await w.post("/league/slate", { uid: "ann", code: "MIXAAA", period: B, mode: "custom", fixtureIds: [M1] });
    assert.equal(r.status, 200, "slot B's has not");
    r = await w.post("/league/slate", { uid: "ann", code: "MIXAAA", period: B, mode: "custom", fixtureIds: [M1, M2] });
    assert.equal(r.status, 200);
    w.sent();
  });

  await t.test("12 · each slot settles and podiums on its own; Round complete is one push per player per slot", async () => {
    const settle = async (pairs) => {
      for (const [fid, result] of pairs) {
        w.feed.fixtures = w.feed.fixtures.map((f) => (f.id === fid ? { ...f, status: "complete", result } : f));
      }
      await w.refresh();
    };
    const cron = async () => {
      const jobs = [];
      await w.call(async () => {
        await worker.scheduled({ scheduledTime: Date.now() }, w.env, { waitUntil: (p) => jobs.push(p) });
        await Promise.all(jobs);
      });
    };
    // Saturday evening: Saturday's games are in. The day's results alert goes;
    // the round is not complete (Sunday's game), so no Round complete yet.
    at("2027-02-06T19:00:00Z");
    await settle([[PL1, [1, 0]], [PL2, [2, 2]], [E1, [0, 1]]]);
    await cron();
    assert.deepEqual(w.queued.map((q) => q.body.kind), ["results"]);
    await w.deliver();
    const saturday = w.sent().filter((s) => s.po?.k === "results");
    assert.deepEqual(saturday.map((s) => [s.to, s.title, s.body]),
      [["t-dan", "Saturday's results are in", "You scored +5 from 3 matches. See everyone's picks and points."]],
      "minus the old 'and Week N is complete' clause");
    samples.results = saturday[0];
    // Sunday: the last game of the slot settles.
    at("2027-02-07T18:00:00Z");
    await settle([[PL3, [2, 1]]]);
    const a = await w.get(`/state?code=MIXAAA&uid=ann&period=${A}`);
    const b = await w.get(`/state?code=MIXAAA&uid=ann&period=${B}`);
    assert.equal(a.complete, true);
    assert.deepEqual(a.podium.map((p) => [p.uid, p.pts, p.place]), [["ann", 12, "gold"], ["bob", 5, "silver"], ["cat", 2, "bronze"]]);
    assert.equal(b.complete, false, "slot B is untouched by slot A settling");
    assert.deepEqual(b.podium, []);
    // The cron, twice: round complete is planned once, delayed behind results.
    await cron();
    await cron();
    const roundJobs = w.queued.filter((q) => q.body.kind === "round");
    assert.equal(roundJobs.length, 1, "planned once");
    assert.deepEqual(roundJobs[0].options, { delaySeconds: 120 }, "after the results alert");
    w.queued.push(...structuredClone(roundJobs));     // a redelivery
    await w.deliver();
    const sent = w.sent();
    const rounds = Object.fromEntries(sent.filter((s) => s.po?.k === "round").map((s) => [s.to, s]));
    assert.deepEqual(Object.keys(rounds).sort(), ["t-ann", "t-bob", "t-cat", "t-dan"], "exactly one each");
    assert.equal(sent.filter((s) => s.po?.k === "round").length, 4);
    const L = "Weekend round · 6–7 Feb is complete";
    assert.deepEqual([rounds["t-ann"].title, rounds["t-ann"].body], [`${L} 🏆`, "You won both of your leagues! See the podiums."]);
    assert.deepEqual([rounds["t-bob"].title, rounds["t-bob"].body], [`${L} 🏆`, "You won a league and finished 2nd in your other one. See the podiums."]);
    assert.deepEqual([rounds["t-cat"].title, rounds["t-cat"].body], [L, "Your best finish was 🥈 2nd. See the podiums."]);
    assert.deepEqual([rounds["t-dan"].title, rounds["t-dan"].body], [`${L} 🏆`, "You finished 1st of 2 with 5 pts. See the podium."]);
    assert.deepEqual(rounds["t-bob"].po, { v: 2, k: "round", r: "round-complete", s: A,
      places: [{ l: "MIXAAA", place: 2, of: 3, pts: 5 }, { l: "MIXBBB", place: 1, of: 2, pts: 5 }] });
    samples.roundComplete = rounds["t-bob"];
    assert.ok(!sent.some((s) => /is settled\. See who made the podium/.test(s.body)), "the podium alert is upgraded, not doubled");
  });

  await t.test("5 · rescheduled: a future slot, its original matchweek badge, and a FRESH pick only", async () => {
    at("2027-02-08T10:00:00Z");
    await w.setFixture(E2, { status: "upcoming", startAt: "2027-02-17T19:45:00.000Z" });
    await w.loop(Date.now());
    assert.equal(JSON.parse(w.kv.store.get("rounds:registry")).moved[E2].to, R);
    const fixtures = await w.get("/fixtures?competition=ELC");
    const moved = fixtures.fixtures.find((f) => f.id === E2);
    assert.deepEqual([moved.slot, moved.roundRef, moved.matchday], [R, "ELC:2026-27:31", 31]);
    const state = await w.get("/state?code=MIXAAA&uid=ann");
    assert.deepEqual(state.openSlots.find((s) => s.period === R)?.fixtureIds, [E2]);
    // Slot A no longer lists it, and its podium is unchanged.
    const a = await w.get(`/state?code=MIXAAA&uid=ann&period=${A}`);
    assert.ok(!a.reveal.some((r) => r.id === E2));
    assert.deepEqual(a.podium.map((p) => [p.uid, p.pts]), [["ann", 12], ["bob", 5], ["cat", 2]]);
    assert.equal((await w.post("/league/slate", { uid: "ann", code: "MIXAAA", period: R, mode: "custom", fixtureIds: [E2] })).status, 200);
    // bob picks it fresh; ann's 1-1 from before the postponement stands in KV but is never reused.
    at("2027-02-15T12:00:00Z");
    assert.equal((await w.post("/pick", { uid: "bob", matchId: E2, p1: 1, p2: 1 })).status, 200);
    w.sent();
    // The lock alert treats ann as unpicked.
    at("2027-02-17T18:50:00Z");
    await w.call(() => planLockAlerts(w.env, Date.now()));
    await w.deliver();
    assert.deepEqual(w.sent().filter((s) => s.po?.k === "lock").map((s) => s.to).sort(), ["t-ann", "t-cat"]);
    at("2027-02-17T22:00:00Z");
    await w.setFixture(E2, { status: "complete", result: [1, 1] });
    const replay = await w.get(`/state?code=MIXAAA&uid=ann&period=${R}`);
    assert.equal(replay.complete, true);
    assert.deepEqual(replay.table.map((r) => [r.uid, r.pts]).filter(([, p]) => p > 0), [["bob", 5]], "only the fresh pick scores");
    assert.equal(replay.table.find((r) => r.uid === "ann").pts, 0);
  });

  if (process.env.SLICE_B_SAMPLES) writeFileSync(process.env.SLICE_B_SAMPLES, JSON.stringify(samples, null, 2));
});

test("15 · legacy calendar-window history is byte-identical with slots on", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  const legacy = [
    fx("PL", 22, 1, "2027-01-30T15:00:00Z", { status: "complete", result: [2, 0] }),
    fx("PL", 22, 2, "2027-01-30T17:30:00Z", { status: "complete", result: [1, 1] }),
    fx("ELC", 30, 1, "2027-01-30T15:00:00Z", { status: "complete", result: [0, 0] }),
  ];
  const run = async (cutoff) => {
    _resetTokenCache();
    const w = world({
      fixtures: [...legacy, ...SEASON()], cutoff,
      leagues: [{ code: "LEGACY", competitions: ["PL", "ELC"], members: [{ uid: "ann", since: 1 }, { uid: "bob", since: 1 }] }],
    });
    const W = "w2027-01-26";
    w.kv.store.set(`custom_slate:LEGACY:${W}`, JSON.stringify({
      status: "published", version: 1, mode: "custom", fixtureIds: legacy.map((f) => f.id), periodKey: W,
      versions: [{ version: 1, fixtureIds: legacy.map((f) => f.id), mode: "custom" }],
    }));
    w.kv.store.set(`picks:${legacy[0].id}`, JSON.stringify({ ann: { p1: 2, p2: 0, ts: 1 }, bob: { p1: 1, p2: 0, ts: 1 } }));
    w.kv.store.set(`picks:${legacy[1].id}`, JSON.stringify({ ann: { p1: 0, p2: 0, ts: 1 }, bob: { p1: 1, p2: 1, ts: 1 } }));
    w.kv.store.set(`picks:${legacy[2].id}`, JSON.stringify({ bob: { p1: 0, p2: 0, ts: 1 } }));
    await w.refresh();
    const before = new Map([...w.kv.store].filter(([k]) => k.startsWith("picks:") || k.startsWith("custom_slate:")));
    await w.loop(Date.now());
    await w.refresh();
    const round = await w.get(`/state?code=LEGACY&uid=ann&period=${W}`);
    const full = await w.get("/state?code=LEGACY&uid=ann");
    const after = new Map([...w.kv.store].filter(([k]) => k.startsWith("picks:") || k.startsWith(`custom_slate:LEGACY:${W}`)));
    for (const [k, v] of after) if (before.has(k)) assert.equal(v, before.get(k), `${k} rewritten`);
    return { round, table: full.table, cabinet: full.cabinet, store: w.kv.store };
  };
  const off = await run(null);
  const on = await run(CUTOFF);
  assert.ok(on.store.has("rounds:registry") && !off.store.has("rounds:registry"));
  assert.equal(JSON.stringify(on.round), JSON.stringify(off.round), "the legacy week answers byte for byte");
  assert.equal(JSON.stringify(on.table), JSON.stringify(off.table), "season scores identical");
  assert.equal(JSON.stringify(on.cabinet), JSON.stringify(off.cabinet), "podium history identical");
  // bob: 1 (right result) + 5 + 5; ann: 5 + 2 (a draw).
  assert.deepEqual(on.round.podium.map((p) => [p.uid, p.pts, p.place]), [["bob", 11, "gold"], ["ann", 7, "silver"]]);
});

test("admin leaves · the longest-standing member takes over and is told, without the league's name", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  _resetTokenCache();
  const w = world({
    fixtures: SEASON(),
    leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "ann", since: 10 }, { uid: "zed", since: 30 }, { uid: "bob", since: 20 }] }],
    push: { bob: { token: "t-bob", appVersion: "1.10.0" } },
  });
  await w.refresh();
  const r = await w.post("/league/leave", { uid: "ann", code: "MIXAAA" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.succession, { owner: "bob", rule: "longest-standing member" });
  assert.equal(JSON.parse(w.kv.store.get("league:MIXAAA")).owner, "bob");
  assert.ok(!w.kv.store.has("member:MIXAAA:ann"));
  assert.deepEqual(w.sent().map((s) => [s.to, s.title, s.body]), [["t-bob", "Your league", "You're now the admin — you set the rounds."]]);
  // A member who is not the admin just leaves.
  assert.equal((await w.post("/league/leave", { uid: "zed", code: "MIXAAA" })).body.owner, "bob");
  // The last member cannot leave an ownerless league behind.
  assert.equal((await w.post("/league/leave", { uid: "bob", code: "MIXAAA" })).status, 409);
});

test("switch-event tracking and slot names, through the endpoints", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  const w = world({ fixtures: SEASON(), leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "ann" }] }], push: { ann: { token: "t", appVersion: "1.10.0" } } });
  await w.refresh();
  let r = await w.post("/notification-prefs", { uid: "ann", appVersion: "1.10.0", alerts: { lock: false, roundComplete: false } });
  assert.equal(r.status, 200);
  assert.equal(r.body.alerts.lock, false);
  assert.equal(r.body.alerts.gamesIn, true);
  r = await w.post("/notification-prefs", { uid: "ann", alerts: { lock: true } });
  // ann switches lock off, on, and off again: three EVENTS, one player.
  r = await w.post("/notification-prefs", { uid: "ann", alerts: { lock: false } });
  r = await w.post("/admin/alert-switch-events", { secret: "sekrit" });
  assert.equal(r.body.measure, "switch events (approximate)");
  assert.match(r.body.note, /not unique players/);
  assert.deepEqual(r.body.events.lock, { switchedOff: { "2027-02-01": 2 }, switchedOn: { "2027-02-01": 1 } });
  assert.deepEqual(r.body.events.roundComplete, { switchedOff: { "2027-02-01": 1 }, switchedOn: {} });
  // Privacy: the counter keys carry a type and a day and nothing else.
  const counters = [...w.kv.store.keys()].filter((k) => k.startsWith("alertswitch:"));
  assert.ok(counters.length > 0);
  for (const key of counters) assert.match(key, /^alertswitch:(off|on):[a-zA-Z]+:\d{4}-\d{2}-\d{2}$/, key);
  assert.ok(!JSON.stringify(r.body).includes("ann") && !JSON.stringify(r.body).includes("MIXAAA"));
  assert.equal((await w.post("/admin/alert-switch-events", { secret: "nope" })).status, 403);
  // Slot display names.
  await w.loop(Date.now());
  r = await w.post("/admin/round-slots", { secret: "sekrit", action: "name", slot: A, name: "Super Saturday" });
  assert.equal(r.status, 200);
  await w.refresh();
  const state = await w.get("/state?code=MIXAAA&uid=ann");
  assert.equal(state.openSlots.find((s) => s.period === A).label, "Super Saturday");
  const report = await w.post("/admin/round-slots", { secret: "sekrit", action: "report", days: 30 });
  assert.equal(report.body.valid, true);
  assert.equal(report.body.active, true);
  assert.deepEqual(report.body.slots.map((s) => [s.slot, s.label]), [[A, "Super Saturday"], [B, "Midweek round · 9 Feb"], [C, "Weekend round · 13 Feb"]]);
  const bad = await w.post("/admin/round-slots", { secret: "sekrit", action: "report", cutoff: "2027-02-06T14:00:00Z" });
  assert.equal(bad.body.valid, false);
  assert.deepEqual(bad.body.splitRounds, ["PL:2026-27:23"], "12:30 before, 15:00 after");
  assert.deepEqual(bad.body.splitWindows, ["w2027-02-02"]);
  // Migration of existing records: new types ON, an OFF kept.
  w.kv.store.set("push:old", JSON.stringify({ token: "x", results: true, appVersion: "1.10.0" }));
  w.kv.store.set("push:old19", JSON.stringify({ token: "y", results: true }));
  r = await w.post("/admin/alerts", { secret: "sekrit", action: "migrate" });
  assert.ok(r.body.migrated >= 1);
  assert.deepEqual(JSON.parse(w.kv.store.get("push:old")).alerts,
    { gamesIn: true, lock: true, roundComplete: true, adminReminder: true, reveal: false, results: true });
  assert.equal(JSON.parse(w.kv.store.get("push:old19")).alerts, undefined, "a 1.9 device's record is left as v1.9 wrote it");
});

test("slots off (ROUND_SLOTS_FROM unset): a mixed league runs on its windows exactly as before", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  const w = world({ fixtures: SEASON(), cutoff: null, leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "ann" }] }] });
  await w.refresh();
  await w.loop(Date.now());
  const state = await w.get("/state?code=MIXAAA&uid=ann");
  assert.equal(state.currentPeriod, "w2027-02-02");
  assert.deepEqual(state.openSlots, []);
  const list = await w.get("/fixtures?competition=PL");
  assert.ok(list.fixtures.every((f) => f.roundRef && f.slotEra === undefined), "tagged with rounds, no slots");
});
