// /restore rate limits (restore_guard.js): ~10 failed tries per IP per hour, a
// global cap per minute and per hour with a log line and KV record when it
// trips, and successful restores never counted. Runs the REAL LeagueRegistrar
// over node:sqlite, as production binds it.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { registrarNamespace } from "./registrar_harness.mjs";
import { IP_FAIL_LIMIT, GLOBAL_MINUTE_LIMIT, GLOBAL_HOUR_LIMIT, restoreIpKey } from "../src/restore_guard.js";

const T0 = Date.parse("2026-12-11T12:00:00Z");
const S = 1000, MIN = 60 * S, HOUR = 60 * MIN;

function memoryKV(store = new Map()) {
  return {
    async get(key, type) {
      if (!store.has(key)) return null;
      return type === "json" || type === undefined ? JSON.parse(store.get(key)) : store.get(key);
    },
    async put(key, value) { store.set(key, value); },
    async delete(key) { store.delete(key); },
    async list({ prefix = "" } = {}) {
      return { keys: [...store.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true };
    },
  };
}

function setup({ guard = true } = {}) {
  const store = new Map();
  store.set("user:u1", JSON.stringify({ nickname: "Ada", leagues: [], recovery: "ace-amber-apple" }));
  store.set("recovery:ace-amber-apple", JSON.stringify("u1"));
  const env = { KV: memoryKV(store), ...(guard ? { LEAGUE_REGISTRAR: registrarNamespace() } : {}) };
  return { store, env };
}

let clock = T0;
mock.method(Date, "now", () => clock);
const at = (t) => { clock = t; };

const restore = (env, code, ip = "203.0.113.7") => worker.fetch(new Request("https://worker.test/restore", {
  method: "POST",
  headers: { "content-type": "application/json", ...(ip ? { "cf-connecting-ip": ip } : {}) },
  body: JSON.stringify({ code }),
}), env);
const GOOD = "ace-amber-apple";
const bad = (i) => `wrong-guess-${i}`;

async function snapshot(res) {
  return { status: res.status, headers: [...res.headers].sort(), body: await res.text() };
}

test("under the limits, success and failure answer byte-for-byte as before the guard", async () => {
  at(T0);
  const plain = setup({ guard: false }), guarded = setup();
  assert.deepEqual(await snapshot(await restore(guarded.env, GOOD)), await snapshot(await restore(plain.env, GOOD)));
  assert.deepEqual(await snapshot(await restore(guarded.env, bad(1))), await snapshot(await restore(plain.env, bad(1))));
});

test(`one IP: ${IP_FAIL_LIMIT} failures in an hour, then 429 for everything — a correct code too`, async () => {
  const { env, store } = setup();
  for (let i = 0; i < IP_FAIL_LIMIT; i++) {
    at(T0 + i * 10 * S); // 10s apart: never near the global per-minute cap
    assert.equal((await restore(env, bad(i))).status, 404, `failure ${i + 1} was refused early`);
  }
  at(T0 + 5 * MIN);
  const blocked = await restore(env, GOOD);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get("retry-after"), String(HOUR / S - 5 * MIN / S)); // until the first failure ages out
  assert.equal(blocked.headers.get("cache-control"), "no-store");
  assert.match((await blocked.json()).error, /Too many tries with recovery codes\. Please try again in an hour\./);
  // Another address is unaffected.
  assert.equal((await restore(env, GOOD, "198.51.100.9")).status, 200);
  // The block tripped no global alarm.
  assert.equal(store.has("ops:restore-guard:trips"), false);
});

test("the per-IP window rolls: an hour after a failure, its slot is free again", async () => {
  const { env } = setup();
  for (let i = 0; i < IP_FAIL_LIMIT; i++) { at(T0 + i * 10 * S); await restore(env, bad(i)); }
  at(T0 + HOUR - S);
  assert.equal((await restore(env, GOOD)).status, 429, "freed too early");
  at(T0 + HOUR + S); // the first failure (at T0) has aged out; nine remain
  assert.equal((await restore(env, GOOD)).status, 200);
  assert.equal((await restore(env, bad(99))).status, 404, "the freed slot takes one more failure");
  assert.equal((await restore(env, GOOD)).status, 429, "back at the limit");
});

test("successful restores never count, per IP or globally", async () => {
  const { env } = setup();
  for (let i = 0; i < 3 * GLOBAL_HOUR_LIMIT; i++) {
    at(T0 + i * S);
    assert.equal((await restore(env, GOOD)).status, 200, `success ${i + 1} refused`);
  }
  for (let i = 0; i < IP_FAIL_LIMIT; i++) {
    at(T0 + 10 * MIN + i * 10 * S);
    assert.equal((await restore(env, bad(i))).status, 404, `failure ${i + 1} refused after only successes`);
  }
});

test("IPv6 is limited by /64: any address in it shares the count, however it is written", async () => {
  const { env } = setup();
  const same64 = ["2001:db8:1:2::1", "2001:0db8:0001:0002:ffff::9", "2001:DB8:1:2:a:b:c:d"];
  for (let i = 0; i < IP_FAIL_LIMIT; i++) { at(T0 + i * 10 * S); await restore(env, bad(i), same64[i % 3]); }
  at(T0 + 5 * MIN);
  assert.equal((await restore(env, GOOD, "2001:db8:1:2::abcd")).status, 429);
  assert.equal((await restore(env, GOOD, "2001:db8:1:3::1")).status, 200, "the next /64 is someone else");
  assert.equal(await restoreIpKey(new Request("https://x", { headers: { "cf-connecting-ip": "2001:db8:1:2::1" } })),
    await restoreIpKey(new Request("https://x", { headers: { "cf-connecting-ip": "2001:db8:1:2:9:9:9:9" } })));
});

test("the stored key is a hash, never the address", async () => {
  const key = await restoreIpKey(new Request("https://x", { headers: { "cf-connecting-ip": "203.0.113.7" } }));
  assert.match(key, /^[0-9a-f]{32}$/);
  assert.ok(!key.includes("203"));
});

// Fill the global minute cap from distinct addresses (none near its own limit).
async function tripMinuteCap(env, base = T0) {
  for (let i = 0; i < GLOBAL_MINUTE_LIMIT; i++) {
    at(base + i * 1000);
    assert.equal((await restore(env, bad(i), `192.0.${Math.floor(i / 200)}.${(i % 200) + 1}`)).status, 404, `failure ${i + 1}`);
  }
}

function captureErrors() {
  const errors = [];
  const spy = mock.method(console, "error", (...a) => { errors.push(a.join(" ")); });
  return { errors, restore: () => spy.mock.restore() };
}

test(`global minute cap (${GLOBAL_MINUTE_LIMIT}) tripped: a CLEAN address still restores, and can still fail once`, async () => {
  const { env } = setup();
  const log = captureErrors();
  try {
    await tripMinuteCap(env);
    at(T0 + 40 * S);
    assert.equal((await restore(env, GOOD, "198.51.100.1")).status, 200, "a clean address was locked out");
    assert.equal((await restore(env, GOOD, "198.51.100.2")).status, 200);
    // A clean address with a typo gets its honest 404, not a 429...
    assert.equal((await restore(env, bad(900), "198.51.100.3")).status, 404);
    // ...and only then, having failed inside the tripped window, is it refused.
    const again = await restore(env, GOOD, "198.51.100.3");
    assert.equal(again.status, 429);
    assert.match((await again.json()).error, /Too many restore attempts right now\. Please try again in a few minutes\./);
  } finally { log.restore(); }
});

test("global minute cap tripped: an address that failed in the window is blocked, until the cap lifts", async () => {
  const { env } = setup();
  const log = captureErrors();
  try {
    await tripMinuteCap(env);
    at(T0 + 40 * S);
    const res = await restore(env, GOOD, "192.0.0.5"); // failed at T0+4s
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("retry-after"), "20"); // the cap lifts when the T0 failure ages out (T0+60s)
    assert.equal(res.headers.get("cache-control"), "no-store");
    at(T0 + MIN + S);
    assert.equal((await restore(env, GOOD, "192.0.0.5")).status, 200, "still blocked after the cap lifted");
  } finally { log.restore(); }
});

test("a tripped cap alerts exactly once (log line + KV record), whether the first request after it is allowed or refused", async () => {
  for (const firstIp of ["198.51.100.1" /* clean: allowed */, "192.0.0.1" /* failed: refused */]) {
    const { env, store } = setup();
    const log = captureErrors();
    try {
      await tripMinuteCap(env);
      at(T0 + 40 * S);
      await restore(env, GOOD, firstIp);
      await restore(env, GOOD, "192.0.0.2");
      await restore(env, GOOD, "198.51.100.9");
      const alerts = log.errors.filter((e) => e.startsWith("ALERT restore-guard global cap tripped"));
      assert.equal(alerts.length, 1, `first request from ${firstIp}`);
      assert.match(alerts[0], /"scope":"minute"/);
      const trips = JSON.parse(store.get("ops:restore-guard:trips"));
      assert.equal(trips.length, 1);
      assert.equal(trips[0].scope, "minute");
      assert.equal(trips[0].failures, GLOBAL_MINUTE_LIMIT);
    } finally { log.restore(); }
  }
});

test(`global hour cap (${GLOBAL_HOUR_LIMIT}) under the minute cap: blocks only addresses that failed this hour`, async () => {
  const { env, store } = setup();
  const log = captureErrors();
  try {
    const per = Math.floor(HOUR / GLOBAL_HOUR_LIMIT); // evenly over the hour: far under the minute cap
    for (let i = 0; i < GLOBAL_HOUR_LIMIT; i++) {
      at(T0 + i * per);
      assert.equal((await restore(env, bad(i), `10.${Math.floor(i / 250)}.${i % 250}.1`)).status, 404, `failure ${i + 1}`);
    }
    at(T0 + HOUR - S);
    const blocked = await restore(env, GOOD, "10.0.7.1"); // failed earlier this hour
    assert.equal(blocked.status, 429);
    assert.match((await blocked.json()).error, /Please try again later\./);
    assert.equal((await restore(env, GOOD, "198.51.100.1")).status, 200, "a clean address was locked out");
    assert.equal(log.errors.length, 1);
    assert.match(log.errors[0], /"scope":"hour"/);
    assert.equal(JSON.parse(store.get("ops:restore-guard:trips"))[0].scope, "hour");
  } finally { log.restore(); }
});

test("an address clean this minute but failing earlier this hour is refused while the hour cap is tripped", async () => {
  const { env } = setup();
  const log = captureErrors();
  try {
    const per = Math.floor(HOUR / GLOBAL_HOUR_LIMIT);
    for (let i = 0; i < GLOBAL_HOUR_LIMIT; i++) { at(T0 + i * per); await restore(env, bad(i), `10.${Math.floor(i / 250)}.${i % 250}.1`); }
    at(T0 + HOUR - S); // 10.0.0.1 failed at T0: an hour-window failure, not a minute-window one
    assert.equal((await restore(env, GOOD, "10.0.0.1")).status, 429);
  } finally { log.restore(); }
});

test("successes never count toward a global cap, even in bulk from many addresses", async () => {
  const { env, store } = setup();
  const log = captureErrors();
  try {
    for (let i = 0; i < GLOBAL_HOUR_LIMIT + GLOBAL_MINUTE_LIMIT; i++) {
      at(T0 + i * 100); // all within one minute
      assert.equal((await restore(env, GOOD, `172.16.${Math.floor(i / 250)}.${i % 250}`)).status, 200, `success ${i + 1}`);
    }
    assert.equal(log.errors.length, 0, "successes tripped a cap");
    assert.equal(store.has("ops:restore-guard:trips"), false);
  } finally { log.restore(); }
});

test("a parallel burst from one IP gets at most the limit through to the lookup", async () => {
  const { env } = setup();
  at(T0);
  const results = await Promise.all(Array.from({ length: 40 }, (_, i) => restore(env, bad(i))));
  const statuses = results.map((r) => r.status);
  assert.equal(statuses.filter((s) => s === 404).length, IP_FAIL_LIMIT);
  assert.equal(statuses.filter((s) => s === 429).length, 40 - IP_FAIL_LIMIT);
});

test("guard unavailable: fails closed with 503 and never looks the code up", async () => {
  const { env } = setup();
  env.LEAGUE_REGISTRAR = { idFromName: (name) => ({ name }), get: () => ({ fetch: async () => { throw new Error("down"); } }) };
  const reads = [];
  const get = env.KV.get;
  env.KV.get = async (key, type) => { reads.push(key); return get(key, type); };
  at(T0);
  const res = await restore(env, GOOD);
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("retry-after"), "60");
  assert.deepEqual(reads.filter((k) => k.startsWith("recovery:")), []);
});

test("a request with no client address is limited as one 'unknown' client", async () => {
  const { env } = setup();
  for (let i = 0; i < IP_FAIL_LIMIT; i++) { at(T0 + i * 10 * S); await restore(env, bad(i), null); }
  at(T0 + 5 * MIN);
  assert.equal((await restore(env, GOOD, null)).status, 429);
  assert.equal((await restore(env, GOOD)).status, 200);
});
