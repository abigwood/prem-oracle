// v1.10 Slice D server fix 2 — the reveal's failure copy. A reveal the server
// refuses because it is not sealed yet says "check back", never "check your
// connection"; only a genuine network failure says that. The worker is
// untouched (its 409 is 1.9's), so the 1.9 app's behaviour cannot change.
import test from "node:test";
import assert from "node:assert/strict";
import { bootDevice, tapOf } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const HOUR = 3600e3;
const iso = (h) => new Date(Date.now() + h * HOUR).toISOString();
const NOT_YET = "Picks reveal at kick-off — check back in a moment.";
const CONNECTION = /Check your connection/;

async function server() {
  const fixtures = [fx("PL", 23, 1, iso(20)), fx("PL", 23, 2, iso(22))];
  const s = world({ fixtures, cutoff: null, leagues: [{ code: "BBBBBB", competitions: ["PL"], members: [{ uid: "me" }, { uid: "mate" }] }] });
  await s.refresh();
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["BBBBBB"], recovery: "a-b-c" }));
  s.t = Date.parse(fixtures[0].startAt);
  return s;
}
const DEVICE = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["BBBBBB"]),
  prem_oracle_active_league: "BBBBBB", "prem_oracle_recovery_ack:me": "1" };
const text = (d) => d.doc.getElementById("app").textContent;

test("not sealed (the server's 409): 'Picks reveal at kick-off', never 'Check your connection'", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE, pushTap: tapOf({ po: { v: 2, k: "reveal", t: s.t } }) });
  assert.equal(d.peek().matchday?.view, "reveal");
  assert.equal(d.doc.querySelector("[data-reveal-not-yet] strong")?.textContent, NOT_YET);
  assert.doesNotMatch(text(d), CONNECTION);
  assert.equal(d.doc.querySelector("#offlineBar")?.hidden ?? true, true, "and the offline bar is not raised");
  // Check again: still not sealed, still the same calm words.
  await d.tap("[data-retry-picks]");
  assert.equal(d.doc.querySelector("[data-reveal-not-yet] strong")?.textContent, NOT_YET);
  d.close();
});

test("a genuine network failure keeps 'Check your connection'", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  d.setOnline(false);
  await d.pushWhileRunning(tapOf({ po: { v: 2, k: "reveal", t: s.t } }));
  assert.equal(d.peek().matchday?.view, "reveal");
  assert.match(text(d), CONNECTION);
  assert.equal(d.doc.querySelector("[data-reveal-not-yet]"), null);
  d.close();
});

test("any other server error is ours, not the player's connection", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const real = s.env.REVEAL_SLOT;
  s.env.REVEAL_SLOT = { idFromName: real.idFromName, get: () => ({ fetch: async () => new Response("boom", { status: 500 }) }) };
  await d.pushWhileRunning(tapOf({ po: { v: 2, k: "reveal", t: s.t } }));
  assert.ok(d.doc.querySelector("[data-server-failed]"));
  assert.doesNotMatch(text(d), CONNECTION);
  s.env.REVEAL_SLOT = real;
  d.close();
});

test("the worker's not-sealed answer is unchanged for 1.9 (the copy is the 1.10 app's alone)", async () => {
  const s = await server();
  const r19 = await s.call(async () => {
    const { default: worker } = await import("../worker/src/worker.js");
    const res = await worker.fetch(new Request(`https://w.test/reveal-slot?uid=me&t=${s.t}`), s.env);
    return { status: res.status, body: await res.text() };
  });
  assert.deepEqual(r19, { status: 409, body: JSON.stringify({ locked: false }) });
});
