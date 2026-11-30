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
import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";
import worker, { weeklyLoop, planLockAlerts, planRoundComplete } from "../src/worker.js";
import { RevealSlot } from "../src/reveal.js";
import { _resetTokenCache } from "../src/apns.js";
import { kvShim } from "./notify_harness.mjs";
import { sqlShim, registrarNamespace } from "./registrar_harness.mjs";

const PL_FEED = "https://feed.test/pl.json";
const ELC_FEED = "https://feed.test/elc.json";
const MIN = 60_000;
const HOUR = 60 * MIN;
const ms = (iso) => Date.parse(iso);
const CUTOFF = "2027-02-02T00:00:00Z";
const A = "r2027-02-05-we";        // Sat 6 – Sun 7 Feb: PL 23 + ELC 31
const B = "r2027-02-09-mw";        // Tue 9 Feb: ELC 32 alone
const C = "r2027-02-12-we";        // Sat 13 Feb: PL 24 + ELC 33
const R = "r2027-02-16-mw";        // where the postponed ELC 31 game is replayed

async function pem() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  return `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString("base64").replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----\n`;
}
const KEY = await pem();

function slotNamespace() {
  const instances = new Map();
  const ns = {
    env: null,
    idFromName(name) { return { name }; },
    instance(name) {
      if (!instances.has(name)) {
        const db = new DatabaseSync(":memory:");
        instances.set(name, new RevealSlot({ storage: {
          sql: sqlShim(db),
          transactionSync(fn) { db.exec("BEGIN IMMEDIATE"); try { const o = fn(); db.exec("COMMIT"); return o; } catch (e) { db.exec("ROLLBACK"); throw e; } },
          async setAlarm() {}, async getAlarm() { return null; },
        } }, ns.env));
      }
      return instances.get(name);
    },
    get(id) { const inst = ns.instance(id.name); return { fetch: (url, init) => inst.fetch(new Request(url, init)) }; },
  };
  return ns;
}

const fx = (comp, md, n, iso, extra = {}) => ({
  id: `${comp.toLowerCase()}-2026-27-${String(md).padStart(2, "0")}${String(n).padStart(2, "0")}-home-away`,
  matchday: md, round: `Matchweek ${md}`, player1: comp === "PL" ? ["Arsenal", "Chelsea", "Everton", "Fulham", "Liverpool", "Sunderland"][n % 6] : ["Burnley", "Millwall", "Watford", "Wrexham"][n % 4],
  player2: comp === "PL" ? ["Brentford", "Leeds United", "Hull City", "Ipswich Town", "Coventry City", "Tottenham Hotspur"][n % 6] : ["Stoke City", "Derby County", "Portsmouth", "Norwich City"][n % 4],
  startAt: new Date(ms(iso)).toISOString(), status: "upcoming", ...extra,
});

function world({ fixtures, cutoff = CUTOFF, leagues = [], push = {} }) {
  const seed = {};
  for (const l of leagues) {
    seed[`league:${l.code}`] = {
      code: l.code, name: `Secret ${l.code} Club`, owner: l.members[0].uid, competitions: l.competitions,
      weeklyRule: { method: "manual", competitionScope: l.competitions.length > 1 ? "mixed" : l.competitions[0], count: 3 },
    };
    for (const m of l.members) seed[`member:${l.code}:${m.uid}`] = { nick: m.nick || `Nick-${m.uid}`, since: m.since ?? 1 };
  }
  for (const [uid, record] of Object.entries(push)) seed[`push:${uid}`] = record;
  const kv = kvShim(seed);
  const ns = slotNamespace();
  const queued = [];
  const apns = [];
  const feed = { fixtures };
  const env = {
    KV: kv, FIXTURES_URL: PL_FEED, FIXTURES_URL_ELC: ELC_FEED, REVEAL_SLOT: ns,
    NOTIFY_QUEUE: { async send(job, options) { queued.push({ body: structuredClone(job), options: options || null }); } },
    APNS_KEY: KEY, APNS_KEY_ID: "KEYID12345", APNS_TEAM_ID: "Y98F87NK7D",
    LEAGUE_REGISTRAR: registrarNamespace(), MIGRATION_SECRET: "sekrit",
    ...(cutoff ? { ROUND_SLOTS_FROM: cutoff } : {}),
  };
  ns.env = env;
  const fetcher = async (url, init = {}) => {
    const href = String(url);
    if (href.startsWith(PL_FEED) || href.startsWith(ELC_FEED)) {
      const prefix = href.startsWith(PL_FEED) ? "pl-" : "elc-";
      return new Response(JSON.stringify({ fixtures: feed.fixtures.filter((f) => f.id.startsWith(prefix)) }), { status: 200 });
    }
    if (href.startsWith("https://api.push.apple.com/")) {
      apns.push({ token: href.split("/").pop(), headers: init.headers, body: JSON.parse(init.body) });
      return new Response("", { status: 200 });
    }
    throw new Error(`unexpected fetch ${href}`);
  };
  const w = { env, kv, ns, queued, apns, feed, fetcher };
  w.call = async (fn) => {
    const original = globalThis.fetch;
    globalThis.fetch = fetcher;
    try { return await fn(); } finally { globalThis.fetch = original; }
  };
  w.refresh = () => w.call(async () => {
    await worker.fetch(new Request("https://w.test/fixtures?competition=PL&refresh=1"), env);
    await worker.fetch(new Request("https://w.test/fixtures?competition=ELC&refresh=1"), env);
  });
  w.get = (path) => w.call(async () => (await worker.fetch(new Request(`https://w.test${path}`), env)).json());
  w.post = (path, body) => w.call(async () => {
    const response = await worker.fetch(new Request(`https://w.test${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }), env);
    return { status: response.status, body: await response.json() };
  });
  w.loop = (now) => w.call(() => weeklyLoop(env, now));
  w.deliver = () => w.call(async () => {
    for (const { body } of w.queued.splice(0)) {
      const message = { body, attempts: 1, ack() {}, retry() {} };
      await worker.queue({ messages: [message] }, env);
    }
  });
  w.sent = () => w.apns.splice(0).map((a) => ({ to: a.token, title: a.body.aps.alert.title ?? null, body: a.body.aps.alert.body ?? a.body.aps.alert, po: a.body.po ?? null, collapse: a.headers?.["apns-collapse-id"] ?? null }));
  w.setFixture = async (id, change) => {
    feed.fixtures = feed.fixtures.map((f) => (f.id === id ? { ...f, ...change } : f));
    await w.refresh();
  };
  return w;
}

const SEASON = () => [
  fx("PL", 23, 1, "2027-02-06T12:30:00Z"), fx("PL", 23, 2, "2027-02-06T15:00:00Z"), fx("PL", 23, 3, "2027-02-07T14:00:00Z"),
  fx("ELC", 31, 1, "2027-02-06T15:00:00Z"), fx("ELC", 31, 2, "2027-02-06T15:00:00Z"),
  fx("ELC", 32, 1, "2027-02-09T19:45:00Z"), fx("ELC", 32, 2, "2027-02-09T19:45:00Z"),
  fx("PL", 24, 1, "2027-02-13T15:00:00Z"), fx("PL", 24, 2, "2027-02-13T15:00:00Z"), fx("ELC", 33, 1, "2027-02-13T15:00:00Z"),
];
const id = (comp, md, n) => fx(comp, md, n, "2027-01-01T00:00:00Z").id;
const PL1 = id("PL", 23, 1); const PL2 = id("PL", 23, 2); const PL3 = id("PL", 23, 3);
const E1 = id("ELC", 31, 1); const E2 = id("ELC", 31, 2);
const M1 = id("ELC", 32, 1); const M2 = id("ELC", 32, 2);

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
    push: { ann: { token: "t-ann" }, bob: { token: "t-bob" }, cat: { token: "t-cat" }, dan: { token: "t-dan", results: true } },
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
      // bob: MIXBBB's three unset slots, earliest auto-pick Fri 5 Feb 12:30.
      ["t-bob", "Your league", "Your mates are waiting. Set 3 rounds by Fri 5 Feb at 12:30, or we'll pick at random."],
      // cat: PLONLY's matchweek 23.
      ["t-cat", "Your league", "Your mates are waiting. Set 1 round by Fri 5 Feb at 12:30, or we'll pick at random."],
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
    w.kv.store.set("push:eve", JSON.stringify({ token: "t-eve" }));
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
    push: { bob: { token: "t-bob" } },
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

test("opt-out tracking and slot names, through the endpoints", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: ms("2027-02-01T12:00:00Z") });
  const w = world({ fixtures: SEASON(), leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "ann" }] }], push: { ann: { token: "t" } } });
  await w.refresh();
  let r = await w.post("/notification-prefs", { uid: "ann", alerts: { lock: false, roundComplete: false } });
  assert.equal(r.status, 200);
  assert.equal(r.body.alerts.lock, false);
  assert.equal(r.body.alerts.gamesIn, true);
  r = await w.post("/notification-prefs", { uid: "ann", alerts: { lock: true } });
  r = await w.post("/admin/alerts", { secret: "sekrit", action: "optouts" });
  assert.deepEqual(r.body.counts.lock, { off: { "2027-02-01": 1 }, on: { "2027-02-01": 1 } });
  assert.deepEqual(r.body.counts.roundComplete, { off: { "2027-02-01": 1 }, on: {} });
  assert.ok(![...w.kv.store.keys()].some((k) => k.startsWith("alertstats:") && k.includes("ann")), "anonymous");
  assert.equal((await w.post("/admin/alerts", { secret: "nope", action: "optouts" })).status, 403);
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
  w.kv.store.set("push:old", JSON.stringify({ token: "x", results: true }));
  r = await w.post("/admin/alerts", { secret: "sekrit", action: "migrate" });
  assert.ok(r.body.migrated >= 1);
  assert.deepEqual(JSON.parse(w.kv.store.get("push:old")).alerts,
    { gamesIn: true, lock: true, roundComplete: true, adminReminder: true, reveal: false, results: true });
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
