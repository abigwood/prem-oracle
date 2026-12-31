// 22 Dec 2026: darts must never freeze silently. A spell of failed polls longer
// than 30 minutes during a session pushes the operator (the failing check in the
// body), reminds every 2 hours, and says when it is updating again.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pollEvent, dpollKey, dparseKey } from "../src/darts/ingest.js";
import { stuckStep, afterAlert, pushOperator, STUCK_MS, REMIND_MS, RETRY_MS } from "../src/darts/ops_alert.js";
import { eventYears } from "../src/darts/config.js";
import { _resetTokenCache } from "../src/apns.js";
import { kvShim } from "./notify_harness.mjs";

const E27 = eventYears().find((e) => e.year === 2027);
const MIN = 60_000;
const LIVE = readFileSync(new URL("./fixtures/darts/worlds2027_2026-12-21_rev1392669128.wikitext", import.meta.url), "utf8");
// The 21 Dec failure, rebuilt: Section 1's First round column read as another round.
const BROKEN = LIVE.replace("{{#invoke:bracket|16TeamBracket", "{{#invoke:bracket|16TeamBracketX");
const FAIL = { revid: 9, problems: ["draw round 1 has 56 matches, expected 64"] };

test("stuckStep: nothing before 30 minutes; then one alert with the failing check, a reminder every 2 hours, and 'updating again'", () => {
  const t0 = Date.parse("2026-12-21T10:12:00Z");
  let s = stuckStep(null, FAIL, { nowMs: t0, session: true });
  assert.equal(s.alert, null);
  assert.equal(s.stuck.since, t0);
  s = stuckStep(s.stuck, FAIL, { nowMs: t0 + STUCK_MS - MIN, session: true });
  assert.equal(s.alert, null, "29 minutes");
  s = stuckStep(s.stuck, FAIL, { nowMs: t0 + STUCK_MS, session: true });
  assert.equal(s.alert.kind, "stuck");
  assert.match(s.alert.body, /not updated for 30 min\. Wikipedia revision 9 rejected: draw round 1 has 56 matches, expected 64/);
  let stuck = afterAlert(s.stuck, true, t0 + STUCK_MS);
  s = stuckStep(stuck, FAIL, { nowMs: t0 + STUCK_MS + REMIND_MS - MIN, session: true });
  assert.equal(s.alert, null, "no reminder inside 2 hours");
  s = stuckStep(s.stuck, FAIL, { nowMs: t0 + STUCK_MS + REMIND_MS, session: true });
  assert.equal(s.alert.kind, "remind");
  stuck = afterAlert(s.stuck, true, t0 + STUCK_MS + REMIND_MS);
  s = stuckStep(stuck, null, { nowMs: t0 + 3 * 3_600_000, session: true });
  assert.equal(s.stuck, null);
  assert.equal(s.alert.kind, "recovered");
  assert.match(s.alert.body, /updating again after 180 min/);
});

test("stuckStep: outside a session the spell is kept but nobody is woken; it alerts once the session is near", () => {
  const t0 = Date.parse("2026-12-20T22:45:00Z");
  let s = stuckStep(null, FAIL, { nowMs: t0, session: false });
  s = stuckStep(s.stuck, FAIL, { nowMs: t0 + 5 * 3_600_000, session: false });
  assert.equal(s.alert, null);
  assert.equal(s.stuck.since, t0);
  s = stuckStep(s.stuck, FAIL, { nowMs: t0 + 13 * 3_600_000, session: true });
  assert.equal(s.alert.kind, "stuck");
  assert.match(s.alert.body, /not updated for 780 min/);
  // A good poll with no alert ever sent ends the spell quietly.
  assert.deepEqual(stuckStep({ since: t0 }, null, { nowMs: t0 + MIN, session: true }), { stuck: null, alert: null });
});

test("stuckStep: a failing poll (not a rejected page) says so; a push that did not go is retried 10 minutes later", () => {
  const t0 = Date.parse("2026-12-21T12:00:00Z");
  let s = stuckStep({ since: t0 - STUCK_MS }, { error: "wikipedia 503" }, { nowMs: t0, session: true });
  assert.match(s.alert.body, /the Wikipedia poll is failing \(wikipedia 503\)/);
  const stuck = afterAlert(s.stuck, false, t0);
  assert.equal(stuck.notified, false);
  assert.equal(stuckStep(stuck, { error: "x" }, { nowMs: t0 + RETRY_MS - MIN, session: true }).alert, null);
  s = stuckStep(stuck, { error: "x" }, { nowMs: t0 + RETRY_MS, session: true });
  assert.equal(s.alert.kind, "stuck", "still the first alert: none has arrived");
  // Never notified → no "updating again".
  assert.equal(stuckStep(stuck, null, { nowMs: t0 + RETRY_MS, session: true }).alert, null);
});

function stubWiki(state) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    if (u.hostname !== "en.wikipedia.org") throw new Error(`unexpected fetch ${url}`);
    if (state.down) return new Response("down", { status: 503 });
    if (u.searchParams.get("action") === "query") return Response.json({ query: { pages: [{ revisions: [{ revid: state.revid }] }] } });
    return Response.json({ parse: { revid: state.revid, wikitext: state.page } });
  };
  return () => { globalThis.fetch = real; };
}

test("the poll: rejected revisions through a session push the operator once after 30 minutes, with the check; recovery pushes once", async () => {
  const env = { KV: kvShim() };
  const logs = [], pushes = [];
  const opts = { log: (l) => logs.push(l), sleep: async () => {}, force: true, pushOps: async (_env, a) => { pushes.push(a); return true; } };
  const w = { revid: 100, page: LIVE };
  const restore = stubWiki(w);
  try {
    const t = Date.parse("2026-12-21T12:00:00Z"); // 30 minutes before the afternoon session
    assert.equal((await pollEvent(env, E27, t, opts)).status, "written");
    assert.ok(await env.KV.get(dparseKey("worlds", 2027)));
    Object.assign(w, { revid: 101, page: BROKEN });
    for (const m of [2, 10, 20, 30]) assert.equal((await pollEvent(env, E27, t + m * MIN, opts)).status, "bad");
    assert.equal(pushes.length, 0, "28 minutes stuck");
    await pollEvent(env, E27, t + 32 * MIN, opts);
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0].title, "Darts not updating");
    assert.match(pushes[0].body, /revision 101 rejected: .*draw round 1 has 56 matches, expected 64/);
    const stuckLog = logs.find((l) => l.event === "darts.parse.stuck");
    assert.equal(stuckLog.level, "error");
    assert.equal(stuckLog.pushed, true);
    for (const m of [34, 60, 90]) await pollEvent(env, E27, t + m * MIN, opts);
    assert.equal(pushes.length, 1, "once per spell until the 2-hour reminder");
    const poll = await env.KV.get(dpollKey("worlds", 2027), "json");
    assert.equal(poll.stuck.since, t + 2 * MIN);
    assert.equal(poll.stuck.revid, 101);
    Object.assign(w, { revid: 102, page: LIVE });
    assert.equal((await pollEvent(env, E27, t + 92 * MIN, opts)).status, "written");
    assert.equal(pushes.length, 2);
    assert.equal(pushes[1].title, "Darts updating again");
    assert.equal((await env.KV.get(dpollKey("worlds", 2027), "json")).stuck, null);
    assert.ok(logs.some((l) => l.event === "darts.parse.recovered"));
  } finally { restore(); }
});

test("the poll: a Wikipedia outage counts too, and a push that throws never fails the poll", async () => {
  const env = { KV: kvShim() };
  const w = { revid: 100, page: LIVE };
  const restore = stubWiki(w);
  let tries = 0;
  const opts = { log: () => {}, sleep: async () => {}, force: true, pushOps: async () => { tries++; throw new Error("apns down"); } };
  try {
    const t = Date.parse("2026-12-21T12:00:00Z");
    await pollEvent(env, E27, t, opts);
    w.down = true;
    for (const m of [2, 20, 33]) assert.equal((await pollEvent(env, E27, t + m * MIN, opts)).status, "error");
    assert.equal(tries, 1);
    const poll = await env.KV.get(dpollKey("worlds", 2027), "json");
    assert.equal(poll.stuck.error, "wikipedia 503");
    assert.equal(poll.stuck.notified, false);
    await pollEvent(env, E27, t + 40 * MIN, opts);
    assert.equal(tries, 1, "retried only after 10 minutes");
    await pollEvent(env, E27, t + 43 * MIN, opts);
    assert.equal(tries, 2);
  } finally { restore(); }
});

test("pushOperator: the OPS_ALERT_UID secret's own device, as a plain alert; nothing without the secret or a token", async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const der = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64");
  const apns = { APNS_KEY: `-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----`, APNS_KEY_ID: "KID0000001", APNS_TEAM_ID: "TEAM000001" };
  _resetTokenCache();
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), init }); return new Response(null, { status: 200 }); };
  try {
    const KV = kvShim();
    await KV.put("push:ops-uid", JSON.stringify({ token: "devtoken1" }));
    const alert = { title: "Darts not updating", body: "b" };
    assert.equal(await pushOperator({ KV, ...apns }, alert), false, "no secret");
    assert.equal(await pushOperator({ KV, ...apns, OPS_ALERT_UID: "nobody" }, alert), false, "no token");
    assert.equal(sent.length, 0);
    assert.equal(await pushOperator({ KV, ...apns, OPS_ALERT_UID: "ops-uid" }, alert), true);
    assert.equal(sent.length, 1);
    assert.match(sent[0].url, /\/3\/device\/devtoken1$/);
    assert.deepEqual(JSON.parse(sent[0].init.body), { aps: { alert, sound: "default" } });
    assert.equal(sent[0].init.headers["apns-collapse-id"], "darts-ops");
  } finally { globalThis.fetch = real; _resetTokenCache(); }
});
