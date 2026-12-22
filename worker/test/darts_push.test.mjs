// 1.12.2 · darts pushes from the server: "Day N is open" and "Picks lock in 1
// hour", behind DARTS_PUSH. Replays last year's Worlds (the darts harness) with
// the real RevealSlot claims, the real queue consumer and APNs at fetch.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { dartsPushTick } from "../src/worker.js";
import { makeWorld, MIN, HOUR } from "./darts_harness.mjs";
import { slotNamespace, KEY } from "./slots_harness.mjs";
import { DARTS_CRON } from "../src/darts/ingest.js";
import {
  dueDays, dartsOpenPayload, dartsLockPayload, dartsPushOn, dartsPushTickDue, DARTS_LOCK_LEAD_MS,
  dartsOpenKey, dartsOpenInstance,
} from "../src/darts/push.js";
import { eventData, dayLockSpan, dayNumberOf } from "../src/sports/engine.js";
import { DARTS } from "../src/darts/leagues.js";

const T = (iso) => Date.parse(iso);

/** The app's own reader (1.12.1 darts.js), run as is on what the server sends. */
const dartsNotificationRoute = (() => {
  const src = readFileSync(new URL("../../darts.js", import.meta.url), "utf8");
  const fn = /function dartsNotificationRoute\(block\) \{[\s\S]*?\n\}/.exec(src)[0];
  return new Function(`${fn}; return dartsNotificationRoute;`)();
})();

/** The darts world, plus pushes: the RevealSlot claims, a queue and APNs. */
function pushWorld({ flag = "on" } = {}) {
  const w = makeWorld();
  const ns = slotNamespace();
  ns.env = w.env;
  const queued = [];
  const slotCalls = [];
  const realGet = ns.get.bind(ns);
  ns.get = (id) => { slotCalls.push(id.name); return realGet(id); };
  Object.assign(w.env, {
    REVEAL_SLOT: ns,
    NOTIFY_QUEUE: { async send(job, options) { queued.push({ body: structuredClone(job), options: options || null }); } },
    APNS_KEY: KEY, APNS_KEY_ID: "KEYID12345", APNS_TEAM_ID: "Y98F87NK7D",
    ...(flag == null ? {} : { DARTS_PUSH: flag }),
  });
  w.queued = queued;
  w.slotCalls = slotCalls;
  w.apns = [];
  w.deliver = async ({ twice = false } = {}) => {
    const realNow = Date.now;
    const realFetch = globalThis.fetch;
    Date.now = () => w.clock;
    globalThis.fetch = async (url, init = {}) => {
      const href = String(url);
      if (!href.startsWith("https://api.push.apple.com/")) throw new Error(`unexpected fetch ${href}`);
      w.apns.push({ at: w.clock, token: href.split("/").pop(), collapse: init.headers?.["apns-collapse-id"], expiration: Number(init.headers?.["apns-expiration"]), body: JSON.parse(init.body) });
      return new Response("", { status: 200 });
    };
    try {
      for (const { body } of queued.splice(0)) {
        for (let i = 0; i < (twice ? 2 : 1); i++) {
          await worker.queue({ messages: [{ body, attempts: 1 + i, ack() {}, retry() {} }] }, w.env);
        }
      }
    } finally { Date.now = realNow; globalThis.fetch = realFetch; }
  };
  w.setPush = (uid, record) => w.kv.put(`push:${uid}`, JSON.stringify({ token: `tok-${uid}`, appVersion: "1.12.1", ...record }));
  return w;
}

async function leagues(w) {
  await w.tick(T("2025-12-09T12:00:00Z"));
  const a = await w.post("/darts/league", { uid: "a1", nickname: "Ann", event: "worlds", year: 2026 });
  const b = await w.post("/darts/league", { uid: "b1", nickname: "Bob", event: "worlds", year: 2026 });
  for (const [uid, code] of [["a2", a], ["a3", a], ["old", a], ["off", a], ["notok", a], ["both", a], ["both", b], ["b2", b]]) {
    assert.equal((await w.post("/darts/join", { uid, code: code.body.code, nick: uid, nickname: uid })).status, 200);
  }
  for (const uid of ["a1", "a2", "a3", "both", "b1", "b2"]) await w.setPush(uid);
  await w.setPush("old", { appVersion: "1.12.0" });          // predates the darts tap: never sent one
  await w.setPush("off", { alerts: { gamesIn: false, lock: false, reveal: true, results: true, roundComplete: true, adminReminder: true } });
  await w.kv.put("push:notok", JSON.stringify({ appVersion: "1.12.1" }));
  return { A: a.body.code, B: b.body.code };
}

/** Ticks every 10 minutes (the planner's cadence) from `from` to `to`, delivering after each. */
async function run(w, from, to, { every = 10 * MIN, twice = false, before = null } = {}) {
  for (let t = from; t < to; t += every) {
    if (before) await before(t);
    await w.tick(t);
    await w.deliver({ twice });
  }
}

async function days(w) {
  const data = await eventData(DARTS, w.env, "worlds", 2026);
  return data.days.map((day) => ({ day, n: dayNumberOf(data, day), first: T(dayLockSpan(DARTS, data, day).first), last: T(dayLockSpan(DARTS, data, day).last), ms: data.byDay.get(day) }));
}

// One long replay, shared by the end-to-end checks below.
const replay = (async () => {
  const w = pushWorld();
  const codes = await leagues(w);
  // a3 picks every match of the second day as soon as it is open, so is owed no lock alert for it.
  let a3Picked = false;
  const before = async (t) => {
    if (a3Picked) return;
    const all = await days(w);
    const d2 = all[1];
    if (!d2 || t < d2.first - 20 * HOUR) return;
    const view = await w.get(`/darts/league/${codes.A}/day/${d2.day}?uid=a3`);
    if (view.status !== 200 || !view.body.matches?.length) return;
    for (const m of view.body.matches) {
      const n = m.needSets;
      assert.equal((await w.post("/darts/pick", { uid: "a3", code: codes.A, matchId: m.id, a: n, b: 0 })).status, 200);
    }
    a3Picked = true;
  };
  await run(w, T("2025-12-09T12:10:00Z"), T("2025-12-14T00:00:00Z"), { before, twice: true });
  return { w, codes, days: await days(w), a3Picked };
})();

const sendsTo = (w, uid) => w.apns.filter((a) => a.token === `tok-${uid}`);
const kindOf = (a) => a.body.po.k;

test("flag on · every member with pushes on gets exactly one 'Day N is open' and one 'Picks lock in 1 hour' per day, deduplicated", { timeout: 300_000 }, async () => {
  const { w, days: all } = await replay;
  const played = all.filter((d) => d.last < T("2025-12-14T00:00:00Z"));
  assert.ok(played.length >= 3, `days replayed: ${played.length}`);
  for (const uid of ["a1", "a2", "b1", "b2", "both"]) {
    const mine = sendsTo(w, uid);
    for (const d of played) {
      const open = mine.filter((a) => kindOf(a) === "open" && a.body.po.d === d.day);
      const lock = mine.filter((a) => kindOf(a) === "lock" && a.body.po.d === d.day);
      assert.equal(lock.length, 1, `${uid} day ${d.n}: lock alerts ${lock.length}`);
      // Day 1's open window began before the replay's leagues existed only if it opened earlier; it did not.
      assert.equal(open.length, 1, `${uid} day ${d.n}: open alerts ${open.length}`);
    }
    // Nothing else, ever: no repeats from later ticks or redelivered jobs.
    assert.equal(mine.length, played.length * 2 + mine.filter((a) => !played.some((d) => d.day === a.body.po.d)).length);
  }
});

test("flag on · timing: open before the lock hour, lock inside it, none at or after a lock", { timeout: 300_000 }, async () => {
  const { w, days: all } = await replay;
  const byDay = new Map(all.map((d) => [d.day, d]));
  assert.ok(w.apns.length > 0);
  for (const a of w.apns) {
    const d = byDay.get(a.body.po.d);
    if (kindOf(a) === "lock") {
      assert.ok(a.at >= d.first - DARTS_LOCK_LEAD_MS && a.at < d.first, `lock alert at ${new Date(a.at).toISOString()} for a lock at ${new Date(d.first).toISOString()}`);
      assert.equal(a.expiration, Math.floor(d.first / 1000), "APNs discards it at the lock");
    } else {
      assert.ok(a.at < d.first - DARTS_LOCK_LEAD_MS, "an open alert inside the lock hour");
      // Never before the previous play day's last lock.
      const prev = all.filter((x) => x.day < d.day).at(-1);
      if (prev) assert.ok(a.at >= prev.last, "an open alert before the day before had locked");
    }
  }
});

test("flag on · the payload is exactly the shape the 1.12.1 app reads, and the copy names no league or mate", { timeout: 300_000 }, async () => {
  const { w, codes, days: all } = await replay;
  const byDay = new Map(all.map((d) => [d.day, d]));
  for (const a of w.apns) {
    const po = a.body.po;
    assert.deepEqual(Object.keys(po).sort(), ["c", "d", "k", "s", "v"]);
    assert.equal(po.s, "darts");
    assert.equal(po.v, 1);
    assert.ok(Number.isInteger(po.d));
    const route = dartsNotificationRoute(po);
    assert.deepEqual(route, { sport: "darts", code: po.c, day: po.d, kind: po.k });
    const d = byDay.get(po.d);
    if (po.k === "open") assert.equal(a.body.aps.alert.title, `Day ${d.n} is open`);
    else assert.equal(a.body.aps.alert.title, "Picks lock in 1 hour");
    assert.match(a.body.aps.alert.body, new RegExp(`Day ${d.n}\\b`));
    assert.equal(a.body.aps.sound, "default");
    assert.ok(!/Ann|Bob|a2|b2|league/i.test(`${a.body.aps.alert.title} ${a.body.aps.alert.body}`), a.body.aps.alert.body);
    assert.match(a.collapse, po.k === "open" ? /^po-do-worlds-2026-\d+$/ : /^po-dl-worlds-2026-\d+$/);
  }
  // A player in two leagues: one alert per day, routed to the lowest code.
  const both = sendsTo(w, "both");
  assert.ok(both.length);
  for (const a of both) assert.equal(a.body.po.c, [codes.A, codes.B].sort()[0]);
  for (const a of sendsTo(w, "b2")) assert.equal(a.body.po.c, codes.B);
});

test("flag on · preferences and devices: 1.12.0 apps, switched-off types and no token get nothing", { timeout: 300_000 }, async () => {
  const { w } = await replay;
  assert.equal(sendsTo(w, "old").length, 0, "a 1.12.0 app cannot route the tap");
  assert.equal(sendsTo(w, "off").length, 0, "gamesIn and lock are off");
  assert.equal(w.apns.filter((a) => !a.token.startsWith("tok-")).length, 0);
  assert.equal(sendsTo(w, "notok").length, 0);
});

test("flag on · a player who has picked every match of a day gets that day's open alert but no lock alert", { timeout: 300_000 }, async () => {
  const { w, days: all, a3Picked } = await replay;
  assert.ok(a3Picked, "the replay never let a3 pick day 2");
  const d2 = all[1];
  const mine = sendsTo(w, "a3").filter((a) => a.body.po.d === d2.day);
  assert.deepEqual(mine.map(kindOf), ["open"]);
  // …while the others in the same league did get it.
  assert.equal(sendsTo(w, "a2").filter((a) => a.body.po.d === d2.day && kindOf(a) === "lock").length, 1);
});

test("flag on · a lock alert planned before a pick is dropped if every match is picked by send time", async () => {
  const w = pushWorld();
  const { A } = await leagues(w);
  const [d1] = await days(w);
  const t = d1.first - 50 * MIN;
  await w.tick(t - (t % (10 * MIN)));
  const planned = w.queued.filter((q) => q.body.kind === "dartsLock");
  assert.ok(planned.length, "nothing planned");
  const view = await w.get(`/darts/league/${A}/day/${d1.day}?uid=a2`);
  for (const m of view.body.matches) assert.equal((await w.post("/darts/pick", { uid: "a2", code: A, matchId: m.id, a: m.needSets, b: 1 })).status, 200);
  await w.deliver();
  assert.equal(sendsTo(w, "a2").filter((a) => kindOf(a) === "lock").length, 0);
  assert.equal(sendsTo(w, "a1").filter((a) => kindOf(a) === "lock").length, 1);
});

test("flag OFF · the darts tick queues nothing, claims nothing and sends nothing; KV is the same as a world without pushes", { timeout: 300_000 }, async () => {
  const off = pushWorld({ flag: null });
  const bare = makeWorld();
  const codes = await leagues(off);
  // The same leagues in a world with no push infrastructure at all.
  await bare.tick(T("2025-12-09T12:00:00Z"));
  const a = await bare.post("/darts/league", { uid: "a1", nickname: "Ann", event: "worlds", year: 2026 });
  const b = await bare.post("/darts/league", { uid: "b1", nickname: "Bob", event: "worlds", year: 2026 });
  for (const [uid, code] of [["a2", a], ["a3", a], ["old", a], ["off", a], ["notok", a], ["both", a], ["both", b], ["b2", b]]) await bare.post("/darts/join", { uid, code: code.body.code, nick: uid, nickname: uid });
  assert.equal(a.body.code.length, codes.A.length);
  for (let t = T("2025-12-09T12:10:00Z"); t < T("2025-12-12T13:00:00Z"); t += 10 * MIN) {
    await off.tick(t);
    await bare.tick(t);
  }
  await off.deliver();
  assert.equal(off.queued.length, 0);
  assert.equal(off.apns.length, 0);
  assert.deepEqual(off.slotCalls, []);
  for (const value of ["off", "false", "", "0"]) assert.equal(dartsPushOn({ DARTS_PUSH: value }), false);
  assert.equal(dartsPushOn({}), false);
  // Same darts state as a world that never had pushes (league codes are random: compare shapes, not codes).
  const shape = (kv) => [...kv.store.keys()].filter((k) => !k.startsWith("push:")).map((k) => k.replace(/^recovery:.*/, "recovery:<R>").replace(/[A-Z2-9]{6}/g, "<C>")).sort();
  assert.deepEqual(shape(off.kv), shape(bare.kv));
});

test("flag off after jobs are queued · the consumer drops them unsent", async () => {
  const w = pushWorld();
  await leagues(w);
  const [d1] = await days(w);
  const t = d1.first - 50 * MIN;
  await w.tick(t - (t % (10 * MIN)));
  assert.ok(w.queued.length > 0);
  delete w.env.DARTS_PUSH;
  await w.deliver();
  assert.equal(w.apns.length, 0);
});

test("the planner runs only every 10 minutes of the 2-minute tick, and only with the infrastructure bound", async () => {
  assert.equal(dartsPushTickDue(T("2025-12-11T18:00:00Z")), true);
  assert.equal(dartsPushTickDue(T("2025-12-11T18:02:00Z")), false);
  assert.equal(dartsPushTickDue(T("2025-12-11T18:10:00Z")), true);
  const w = pushWorld();
  await leagues(w);
  const [d1] = await days(w);
  const t = d1.first - 40 * MIN;
  await w.tick(t - (t % (10 * MIN)) + 2 * MIN);    // a non-planning tick inside the lock hour
  assert.equal(w.queued.length, 0);
  const { REVEAL_SLOT, ...noSlots } = w.env;
  assert.equal(await dartsPushTick(noSlots, t, { force: true }), null);
  const { APNS_KEY, ...noApns } = w.env;
  assert.equal(await dartsPushTick(noApns, t, { force: true }), null);
  assert.equal(w.queued.length, 0);
});

test("exactly-once across cron runs: a key already sent is never planned or sent again", async () => {
  const w = pushWorld();
  await leagues(w);
  const [d1] = await days(w);
  const t0 = d1.first - 60 * MIN;
  for (let t = t0; t < d1.first; t += 10 * MIN) { await w.tick(t); await w.deliver({ twice: true }); }
  assert.equal(sendsTo(w, "a1").filter((a) => kindOf(a) === "lock").length, 1);
  // A job re-sent by hand (a duplicate enqueue) finds the key sent and sends nothing.
  const before = w.apns.length;
  w.queued.push({ body: { v: 2, kind: "dartsLock", ev: "worlds", year: 2026, day: d1.day, n: 1, lockMs: d1.first, recipients: [{ uid: "a1", codes: ["ZZZZZZ"], m: ["x"] }] } });
  w.clock = d1.first - 5 * MIN;
  await w.deliver();
  assert.equal(w.apns.length, before);
});

// --- pure ---------------------------------------------------------------------

const M = (id, day, session, startIso, p1 = "Alpha", p2 = "Beta", extra = {}) => ({ id, day, session, startUtc: startIso, p1: p1 ? { name: p1 } : {}, p2: p2 ? { name: p2 } : {}, status: "scheduled", ...extra });
function data(matches) {
  const byDay = new Map();
  for (const m of matches) { if (!byDay.has(m.day)) byDay.set(m.day, []); byDay.get(m.day).push(m); }
  const days = [...byDay.keys()].sort((a, b) => a - b);
  return { snap: { matches }, locks: {}, byDay, days, finalDay: days.at(-1) };
}

test("dueDays · open from the previous day's last lock, lock in the last hour, nothing for a day without a draw", () => {
  const d = data([
    M("m1", 1, "s1", "2026-12-11T19:00:00.000Z"),
    M("m2", 2, "s2", "2026-12-12T12:30:00.000Z"), M("m3", 2, "s3", "2026-12-12T19:00:00.000Z"),
    M("m4", 3, "s4", "2026-12-13T12:30:00.000Z", null, null),                  // no draw yet
    M("m5", 5, "s5", "2026-12-15T19:00:00.000Z", "Gamma", null),                 // half a draw: still no match
    M("m6", 5, "s5", "2026-12-15T19:00:00.000Z", "Gamma", "Delta", { status: "walkover" }),
  ]);
  const at = (iso) => dueDays(d, T(iso)).map((x) => `${x.kind}:${x.day}:${x.n}`);
  assert.deepEqual(at("2026-12-09T18:00:00Z"), []);                         // more than 48h before day 1
  assert.deepEqual(at("2026-12-10T12:00:00Z"), ["open:1:1"]);
  assert.deepEqual(at("2026-12-11T18:10:00Z"), ["lock:1:1"]);
  // Day 2 is within 48 hours from 10 Dec 12:30, but opens only at day 1's LAST lock.
  assert.deepEqual(at("2026-12-11T12:00:00Z"), ["open:1:1"]);
  assert.deepEqual(at("2026-12-11T18:59:00Z"), ["lock:1:1"]);
  assert.deepEqual(at("2026-12-11T19:00:00Z"), ["open:2:2"]);              // day 1 locked: day 2 opens
  assert.deepEqual(at("2026-12-12T08:00:00Z"), ["open:2:2"]);
  assert.deepEqual(at("2026-12-12T11:29:00Z"), ["open:2:2"]);
  assert.deepEqual(at("2026-12-12T11:30:00Z"), ["lock:2:2"]);              // the lock hour: open is over
  assert.deepEqual(at("2026-12-12T11:40:00Z"), ["lock:2:2"]);
  assert.deepEqual(at("2026-12-12T12:30:00Z"), []);
  for (const iso of ["2026-12-12T20:00:00Z", "2026-12-13T11:40:00Z", "2026-12-14T20:00:00Z", "2026-12-15T18:30:00Z"]) {
    assert.deepEqual(at(iso), [], `${iso}: a day without a draw owes nothing`);
  }
});

test("payloads · exact copy and routing block", () => {
  const lockMs = T("2026-12-12T12:30:00Z");
  assert.deepEqual(dartsOpenPayload({ day: 2, n: 2, lockMs, code: "ABCDEF" }), {
    aps: { alert: { title: "Day 2 is open", body: "Darts Oracle: make your picks for the Worlds. Day 2 locks Sat 12 Dec at 12:30." }, sound: "default" },
    po: { s: "darts", v: 1, k: "open", c: "ABCDEF", d: 2 },
  });
  assert.deepEqual(dartsLockPayload({ day: 2, n: 2, lockMs, code: "ABCDEF" }), {
    aps: { alert: { title: "Picks lock in 1 hour", body: "Darts Oracle: Day 2 starts at 12:30 and you haven't picked every match yet." }, sound: "default" },
    po: { s: "darts", v: 1, k: "lock", c: "ABCDEF", d: 2 },
  });
  assert.throws(() => dartsOpenPayload({ day: 2, n: 2, lockMs }), /explicit league code/);
  assert.equal(dartsOpenInstance("worlds", 2027, 3), "dopen:worlds:2027:3");
  assert.equal(dartsOpenKey("u", "worlds", 2027, 3), "do:u:worlds:2027:3");
});

test("shipped config · wrangler.toml leaves DARTS_PUSH unset (commented out), so a deploy of this code sends no darts pushes", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  const live = toml.split("\n").filter((line) => /^\s*DARTS_PUSH\s*=/.test(line));
  assert.deepEqual(live, [], "an uncommented DARTS_PUSH line would switch darts pushes on at deploy");
  assert.match(toml, /^#\s*DARTS_PUSH = "on"$/m, "the switch stays documented, commented out");
  assert.equal(dartsPushOn({ DARTS_ENABLED: "on", TENNIS_HOME: "soon" }), false, "the shipped vars alone mean off");
});
