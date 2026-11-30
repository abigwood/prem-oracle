// v1.10 server fix 1 — LOST PICKS. Two saves of the same fixture at the same
// instant must never erase each other. Adversarial bursts through the real
// worker, with the PickStore Durable Object over SQLite — and the same bursts
// without it, to show the 1.9 path really did lose picks.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/worker.js";
import { PickStore } from "../src/pick_store.js";
import { kvShim } from "./notify_harness.mjs";
import { sqlShim } from "./registrar_harness.mjs";

const FEED = "https://feed.test/pl.json";
const kickoff = new Date(Date.now() + 48 * 3600e3).toISOString();
const FIX = [{ id: "pl-2026-27-231-a-b", matchday: 23, player1: "Arsenal", player2: "Chelsea", startAt: kickoff, status: "upcoming" },
  { id: "pl-2026-27-232-c-d", matchday: 23, player1: "Everton", player2: "Fulham", startAt: kickoff, status: "upcoming" }];

function storeNamespace(env) {
  const instances = new Map();
  return {
    idFromName: (name) => ({ name }),
    get(id) {
      if (!instances.has(id.name)) instances.set(id.name, new PickStore({ storage: { sql: sqlShim(new DatabaseSync(":memory:")) } }, env));
      const inst = instances.get(id.name);
      return { fetch: (url, init) => inst.fetch(new Request(url, init)) };
    },
  };
}

async function env({ store = true, seed = {} } = {}) {
  const kv = kvShim(seed);
  const e = { KV: kv, FIXTURES_URL: FEED };
  if (store) e.PICK_STORE = storeNamespace(e);
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ fixtures: FIX }), { status: 200 });
  await worker.fetch(new Request("https://w.test/fixtures?refresh=1"), e);
  e.restore = () => { globalThis.fetch = original; };
  e.feed = () => { globalThis.fetch = async () => new Response(JSON.stringify({ fixtures: FIX }), { status: 200 }); };
  return e;
}
const pick = (e, uid, matchId, p1, p2, extra = {}) => worker.fetch(new Request("https://w.test/pick", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uid, matchId, p1, p2, ...extra }),
}), e);
const stored = (e, id) => JSON.parse(e.KV.store.get(`picks:${id}`) || "{}");

test("a burst of 60 players saving the SAME fixture at the same instant: all 60 picks kept", async () => {
  const e = await env();
  try {
    const uids = Array.from({ length: 60 }, (_, i) => `u${i}`);
    const responses = await Promise.all(uids.map((uid, i) => pick(e, uid, FIX[0].id, i % 10, (i * 3) % 10)));
    assert.ok(responses.every((r) => r.status === 200));
    const map = stored(e, FIX[0].id);
    assert.deepEqual(Object.keys(map).sort(), [...uids].sort(), "nobody's pick was lost");
    for (const [i, uid] of uids.entries()) assert.deepEqual([map[uid].p1, map[uid].p2], [i % 10, (i * 3) % 10]);
  } finally { e.restore(); }
});

test("the SAME burst through the 1.9 path (no store) loses picks — the bug this fixes", async () => {
  const e = await env({ store: false });
  try {
    const uids = Array.from({ length: 60 }, (_, i) => `u${i}`);
    await Promise.all(uids.map((uid, i) => pick(e, uid, FIX[0].id, i % 10, 1)));
    const kept = Object.keys(stored(e, FIX[0].id)).length;
    assert.ok(kept < 60, `the unlocked read-modify-write kept ${kept} of 60`);
  } finally { e.restore(); }
});

test("one player's double tap: the LAST write to arrive wins, deterministically; others untouched", async () => {
  const e = await env();
  try {
    await pick(e, "mate", FIX[0].id, 3, 3);
    // Ten concurrent edits by one player, mixed with other players' saves.
    const edits = Array.from({ length: 10 }, (_, i) => [i % 4, (i + 1) % 4]);
    await Promise.all([
      ...edits.map(([p1, p2]) => pick(e, "me", FIX[0].id, p1, p2)),
      pick(e, "other", FIX[0].id, 1, 0),
    ]);
    const map = stored(e, FIX[0].id);
    assert.deepEqual([map.mate.p1, map.mate.p2], [3, 3], "a pick from before the burst is never touched");
    assert.deepEqual([map.other.p1, map.other.p2], [1, 0]);
    // Requests reach the store in the order they were issued: the last issued wins.
    assert.deepEqual([map.me.p1, map.me.p2], edits[edits.length - 1]);
    // And sequentially, of course, the later save wins.
    await pick(e, "me", FIX[0].id, 7, 7);
    await pick(e, "me", FIX[0].id, 2, 0);
    assert.deepEqual([stored(e, FIX[0].id).me.p1, stored(e, FIX[0].id).me.p2], [2, 0]);
  } finally { e.restore(); }
});

test("fixtures are independent; picks saved before the store existed are adopted, never dropped", async () => {
  const e = await env({ seed: { [`picks:${FIX[1].id}`]: { legacy: { p1: 1, p2: 1, ts: 1 } } } });
  try {
    await Promise.all([pick(e, "a", FIX[0].id, 1, 0), pick(e, "a", FIX[1].id, 0, 1), pick(e, "b", FIX[1].id, 2, 2)]);
    assert.deepEqual(Object.keys(stored(e, FIX[0].id)), ["a"]);
    assert.deepEqual(Object.keys(stored(e, FIX[1].id)).sort(), ["a", "b", "legacy"]);
  } finally { e.restore(); }
});

test("the /pick answer is exactly 1.9's, store or no store; the locks and validation are unchanged", async () => {
  for (const store of [true, false]) {
    const e = await env({ store });
    try {
      const r = await pick(e, "u1", FIX[0].id, 2, 1);
      assert.equal(r.status, 200);
      assert.equal(await r.text(), JSON.stringify({ ok: true, matchId: FIX[0].id, p1: 2, p2: 1 }));
      assert.equal((await pick(e, "u1", FIX[0].id, 12, 1)).status, 400);
      assert.equal((await pick(e, "u1", "12345", 1, 1)).status, 404);
    } finally { e.restore(); }
  }
});

// --- the other way picks looked lost: a mixed league's Championship picks ----
import { world as slotsWorld, SEASON, PL1, E1 } from "./slots_harness.mjs";

test("a mixed league's Championship picks come back from /picks and /restore (1.10); 1.9's answer is unchanged", async () => {
  const s = slotsWorld({ fixtures: SEASON(), cutoff: null, leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "a" }] }] });
  await s.refresh();
  s.kv.store.set("user:a", JSON.stringify({ uid: "a", nickname: "A", leagues: ["MIXAAA"], recovery: "red-blue-green" }));
  s.kv.store.set("recovery:red-blue-green", JSON.stringify("a"));
  for (const id of [PL1, E1]) s.kv.store.set(`picks:${id}`, JSON.stringify({ a: { p1: 1, p2: 0, ts: 1 } }));
  const v110 = await s.get("/picks?uid=a");
  assert.deepEqual(Object.keys(v110.picks).sort(), [E1, PL1].sort(), "both competitions");
  const restored = await s.post("/restore", { code: "red-blue-green" });
  assert.deepEqual(Object.keys(restored.body.picks).sort(), [E1, PL1].sort());
  // 1.9: exactly what it always got (its own device keeps the rest locally).
  const v19 = await s.get19("/picks?uid=a");
  assert.deepEqual(Object.keys(v19.picks), [PL1]);
  const restored19 = await s.post19("/restore", { code: "red-blue-green" });
  assert.deepEqual(Object.keys(restored19.body.picks), [PL1]);
});
