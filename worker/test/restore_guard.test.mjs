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

test(`global: ${GLOBAL_MINUTE_LIMIT} failures in a minute from many IPs blocks the next minute, alerts once`, async () => {
  const { env, store } = setup();
  const errors = [];
  const spy = mock.method(console, "error", (...a) => { errors.push(a.join(" ")); });
  try {
    for (let i = 0; i < GLOBAL_MINUTE_LIMIT; i++) {
      at(T0 + i * S);
      assert.equal((await restore(env, bad(i), `192.0.2.${i + 1}`)).status, 404);
    }
    at(T0 + 20 * S);
    for (const ip of ["198.51.100.1", "198.51.100.2", "198.51.100.3"]) {
      const res = await restore(env, GOOD, ip);
      assert.equal(res.status, 429);
      assert.equal(res.headers.get("retry-after"), "40"); // the first failure leaves the minute at T0+60s
      assert.match((await res.json()).error, /Too many restore attempts right now/);
    }
    assert.equal(errors.length, 1, "one alert per tripped window, not one per refusal");
    assert.match(errors[0], /^ALERT restore-guard global cap tripped .*"scope":"minute"/);
    const trips = JSON.parse(store.get("ops:restore-guard:trips"));
    assert.equal(trips.length, 1);
    assert.equal(trips[0].scope, "minute");
    assert.equal(trips[0].failures, GLOBAL_MINUTE_LIMIT);
    // A minute after the first failure the cap lifts.
    at(T0 + MIN + S);
    assert.equal((await restore(env, GOOD, "198.51.100.1")).status, 200);
  } finally { spy.mock.restore(); }
});

test(`global: ${GLOBAL_HOUR_LIMIT} failures in an hour (under the minute cap) blocks, alerts once`, async () => {
  const { env, store } = setup();
  const errors = [];
  const spy = mock.method(console, "error", (...a) => { errors.push(a.join(" ")); });
  try {
    for (let i = 0; i < GLOBAL_HOUR_LIMIT; i++) {
      at(T0 + i * 30 * S); // 2 a minute: well under the minute cap
      assert.equal((await restore(env, bad(i), `10.0.${Math.floor(i / 5)}.${i % 5}`)).status, 404, `failure ${i + 1}`);
    }
    at(T0 + GLOBAL_HOUR_LIMIT * 30 * S);
    assert.equal((await restore(env, GOOD, "198.51.100.1")).status, 429);
    assert.equal((await restore(env, GOOD, "198.51.100.2")).status, 429);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /"scope":"hour"/);
    assert.equal(JSON.parse(store.get("ops:restore-guard:trips"))[0].scope, "hour");
  } finally { spy.mock.restore(); }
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
