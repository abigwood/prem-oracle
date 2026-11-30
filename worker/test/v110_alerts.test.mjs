// v1.10 Slice B — alert copy, defaults and migration (worker/src/alerts.js and
// the PrefsStore's use of them). The delivery paths are exercised end to end
// in round_slots_e2e.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ALERT_TYPES, ALL_ON, adminReminderMessage, alertOn, alertTransitions, effectiveAlerts, lockAlertPayload,
  migrateAlerts, ordinal, switchOffEventKey, readAlertsBody, roundCompleteCopy, roundCompletePayload,
} from "../src/alerts.js";
import { applyPrefs, PrefsStore } from "../src/prefs_store.js";
import { teamCode, TEAM_CODES } from "../src/team_codes.js";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { sqlShim } from "./registrar_harness.mjs";

const L = "Weekend round · 26–27 Dec";
const f = (place, of = 10, pts = 10, code = `L${place}${of}`) => ({ code, place, of, pts });

test("round complete · the copy matrix", () => {
  const cases = [
    // one league
    [[f(4, 15, 14)], `${L} is complete`, "You finished 4th of 15 with 14 pts. See the podium."],
    [[f(1, 15, 20)], `${L} is complete 🏆`, "You finished 1st of 15 with 20 pts. See the podium."],
    [[f(9, 9, 1)], `${L} is complete`, "You finished 9th of 9 with 1 pt. See the podium."],
    // won 1 of 2
    [[f(1), f(6)], `${L} is complete 🏆`, "You won a league and finished 6th in your other one. See the podiums."],
    // won 1 of 3
    [[f(1), f(6), f(3)], `${L} is complete 🏆`, "You won a league and finished 3rd and 6th in your other two. See the podiums."],
    // won 1 of 4+
    [[f(1), f(6), f(3), f(11)], `${L} is complete 🏆`, "You won a league. Best of the rest: 3rd. See the podiums."],
    [[f(1), f(6), f(3), f(11), f(2)], `${L} is complete 🏆`, "You won a league. Best of the rest: 2nd. See the podiums."],
    // won 2+, not all
    [[f(1), f(1), f(6)], `${L} is complete 🏆`, "You won 2 leagues and finished 6th in your other one. See the podiums."],
    [[f(1), f(1), f(6), f(4)], `${L} is complete 🏆`, "You won 2 leagues and finished 4th and 6th in your other two. See the podiums."],
    [[f(1), f(1), f(1), f(6), f(4), f(5)], `${L} is complete 🏆`, "You won 3 leagues. Best of the rest: 4th. See the podiums."],
    // won all
    [[f(1), f(1)], `${L} is complete 🏆`, "You won both of your leagues! See the podiums."],
    [[f(1), f(1), f(1)], `${L} is complete 🏆`, "You won all 3 of your leagues! See the podiums."],
    // won none
    [[f(3), f(7)], `${L} is complete`, "Your best finish was 🥉 3rd. See the podiums."],
    [[f(2), f(5), f(2)], `${L} is complete`, "Your best finish was 🥈 2nd. See the podiums."],
    [[f(4), f(7)], `${L} is complete`, "Your best finish was 4th. See the podiums."],
    // A first place on zero points is not a win (the podium rule), nor a medal.
    [[f(1, 10, 0), f(5)], `${L} is complete`, "Your best finish was 1st. See the podiums."],
  ];
  for (const [finishes, title, body] of cases) {
    assert.deepEqual(roundCompleteCopy(L, finishes), { title, body }, JSON.stringify(finishes));
  }
  // Never hard-coded: no "other two" unless exactly two others.
  for (let n = 2; n <= 7; n++) {
    const list = [f(1), ...Array.from({ length: n - 1 }, (_, i) => f(i + 3))];
    const { body } = roundCompleteCopy(L, list);
    assert.equal(/other two/.test(body), n - 1 === 2, `${n} leagues: ${body}`);
    assert.equal(/other one/.test(body), n - 1 === 1, `${n} leagues: ${body}`);
  }
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal),
    ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th"]);
});

test("round complete · the payload carries the player's own places, one per league, and no names", () => {
  const payload = roundCompletePayload({ slotId: "r2026-12-25-we", label: L, finishes: [f(1, 15, 20, "BBBBBB"), f(6, 8, 9, "AAAAAA")] });
  assert.deepEqual(payload.po, {
    v: 2, k: "round", r: "round-complete", s: "r2026-12-25-we",
    places: [{ l: "AAAAAA", place: 6, of: 8, pts: 9 }, { l: "BBBBBB", place: 1, of: 15, pts: 20 }],
  });
  assert.equal(payload.aps.alert.title, `${L} is complete 🏆`);
});

test("1-hour lock · one game vs several; de-duplicated by match; team codes; no league or mate", () => {
  const T = Date.parse("2026-12-26T12:30:00Z");
  const one = lockAlertPayload({ kickoffMs: T, fixtures: [{ id: "pl-1", homeCode: "ARS", awayCode: "CHE" }], leagueCode: "AAAAAA" });
  assert.deepEqual(one.aps.alert, { title: "Locks in 1 hour", body: "Kicks off at 12:30 and you haven't picked it yet." });
  assert.deepEqual(one.po, { v: 2, k: "lock", t: T, r: "match", f: "pl-1", l: "AAAAAA", m: [{ f: "pl-1", h: "ARS", a: "CHE" }] });
  const g = (id) => ({ id, homeCode: "H", awayCode: "A" });
  const two = lockAlertPayload({ kickoffMs: Date.parse("2027-01-02T15:00:00Z"), fixtures: [g("b"), g("a"), g("a")] });
  assert.deepEqual(two.aps.alert, { title: "2 games lock in 1 hour", body: "Both kick off at 15:00 and you haven't picked them yet." });
  assert.equal(two.po.r, "mypicks");
  assert.deepEqual(two.po.m.map((m) => m.f), ["a", "b"], "the same match from two leagues is one game");
  const three = lockAlertPayload({ kickoffMs: Date.parse("2027-01-02T15:00:00Z"), fixtures: [g("a"), g("b"), g("c")] });
  assert.deepEqual(three.aps.alert, { title: "3 games lock in 1 hour", body: "They kick off at 15:00 and you haven't picked them yet." });
  assert.equal(lockAlertPayload({ kickoffMs: T, fixtures: [] }), null, "nothing unpicked: no push");
  // BST: the clock is London's.
  assert.match(lockAlertPayload({ kickoffMs: Date.parse("2027-04-03T14:00:00Z"), fixtures: [g("x")] }).aps.alert.body, /at 15:00/);
});

test("team codes match the app's table", () => {
  const app = readFileSync(new URL("../../app.js", import.meta.url), "utf8");
  const table = app.slice(app.indexOf("const TEAM_CODES = {"), app.indexOf("\n};", app.indexOf("const TEAM_CODES = {")));
  for (const [name, code] of Object.entries(TEAM_CODES)) assert.ok(table.includes(`"${name}": "${code}"`), name);
  assert.equal((table.match(/": "/g) || []).length, Object.keys(TEAM_CODES).length);
  assert.equal(teamCode("Arsenal"), "ARS");
  assert.equal(teamCode("Some New Club"), "SNC");
});

test("admin reminder · one line, the round count and the earliest deadline", () => {
  const deadline = Date.parse("2026-12-25T12:30:00Z");
  assert.deepEqual(adminReminderMessage({ count: 2, deadlineMs: deadline }), {
    title: "Your league", body: "Your mates are waiting. Set 2 rounds by Fri 25 Dec at 12:30, or we'll pick at random.",
  });
  assert.equal(adminReminderMessage({ count: 1, deadlineMs: deadline }).body,
    "Your mates are waiting. Set 1 round by Fri 25 Dec at 12:30, or we'll pick at random.");
  // Rounds due later are never folded into the first deadline.
  assert.equal(adminReminderMessage({ count: 1, deadlineMs: deadline, later: 2 }).body,
    "Your mates are waiting. Set 1 round by Fri 25 Dec at 12:30, or we'll pick at random. 2 more rounds need setting after that.");
  assert.equal(adminReminderMessage({ count: 2, deadlineMs: deadline, later: 1 }).body,
    "Your mates are waiting. Set 2 rounds by Fri 25 Dec at 12:30, or we'll pick at random. 1 more round needs setting after that.");
});

test("defaults · every type ON for a new 1.10 player; the migration keeps an OFF and adds the new types ON", () => {
  assert.deepEqual(ALERT_TYPES, ["gamesIn", "lock", "reveal", "results", "roundComplete", "adminReminder"]);
  // What a 1.10 device's record is materialised to.
  assert.deepEqual(migrateAlerts(null), ALL_ON);
  assert.deepEqual(migrateAlerts({}), ALL_ON);
  assert.deepEqual(migrateAlerts({ mute: [] }), ALL_ON);
  // A v1.9 record: reveal/results absent meant OFF, and stay OFF.
  assert.deepEqual(migrateAlerts({ token: "t", mute: [] }),
    { gamesIn: true, lock: true, roundComplete: true, adminReminder: true, reveal: false, results: false });
  assert.deepEqual(migrateAlerts({ token: "t", reveal: true }),
    { gamesIn: true, lock: true, roundComplete: true, adminReminder: true, reveal: true, results: false });
  assert.deepEqual(migrateAlerts({ token: "t", mute: ["ELC"], results: true }).results, true);
  // Without a materialised map a record is read exactly as v1.9 read it.
  assert.deepEqual(effectiveAlerts(null), { ...ALL_ON, reveal: false, results: false });
  assert.deepEqual(effectiveAlerts({ token: "t", reveal: true }), { ...ALL_ON, results: false });
  // Once materialised, the stored map is the answer, and an omitted type is ON.
  assert.deepEqual(effectiveAlerts({ alerts: { lock: false } }), { ...ALL_ON, lock: false });
  assert.equal(alertOn({ alerts: { roundComplete: false } }, "roundComplete"), false);
});

test("prefs · applyPrefs takes a per-type map, mirrors reveal/results, honours the choice clock", () => {
  const legacy = { token: "t", reveal: true, choiceAt: 50 };
  // A 1.9 client's write is exactly the v1.9 write: no map appears.
  const v19 = applyPrefs(legacy, { results: true, updatedAt: 55 }, 100).record;
  assert.equal(v19.alerts, undefined);
  assert.deepEqual([v19.reveal, v19.results], [true, true]);
  const { record } = applyPrefs(legacy, { alerts: { lock: false, results: true }, updatedAt: 60 }, 100);
  assert.deepEqual(record.alerts, { gamesIn: true, lock: false, reveal: true, results: true, roundComplete: true, adminReminder: true });
  assert.equal(record.reveal, true);
  assert.equal(record.results, true);
  const off = applyPrefs(record, { reveal: false, updatedAt: 70 }, 100).record;
  assert.equal(off.alerts.reveal, false);
  assert.equal("reveal" in off, false, "the legacy mirror follows");
  const stale = applyPrefs(off, { alerts: { lock: true }, updatedAt: 65 }, 100);
  assert.equal(stale.stale, true);
  assert.equal(stale.record.alerts.lock, false, "an older choice is ignored");
  assert.deepEqual(readAlertsBody({ lock: "no" }), { error: "alerts.lock must be true or false" });
  assert.deepEqual(readAlertsBody({ podium: true }), { error: "unknown alert type: podium" });
});

test("switch-event tracking · transitions are counted by type and day, never by player", () => {
  assert.deepEqual(alertTransitions({ token: "t" }, { alerts: { ...ALL_ON, reveal: false, results: false, lock: false } }),
    { off: ["lock"], on: [] }, "reveal was already OFF on the legacy record");
  assert.deepEqual(alertTransitions({ alerts: { lock: false } }, { alerts: {} }), { off: [], on: ["lock"] });
  assert.equal(switchOffEventKey("lock", "2026-12-26"), "alertswitch:off:lock:2026-12-26");
});

test("migration · the PrefsStore materialises on first registration, and the backfill is idempotent", async () => {
  const kvStore = new Map();
  const env = { KV: {
    async get(key) { return kvStore.get(key) ?? null; },
    async put(key, value) { kvStore.set(key, value); },
    async delete(key) { kvStore.delete(key); },
  } };
  const store = (seed) => {
    const db = new DatabaseSync(":memory:");
    if (seed) kvStore.set(`push:${seed.uid}`, JSON.stringify(seed.record));
    return new PrefsStore({ storage: { sql: sqlShim(db) } }, env);
  };
  // A brand-new player registering a 1.10 device: everything ON.
  const fresh = await store().op("new1", "token", { token: "tok", appVersion: "1.10.0" });
  assert.deepEqual(fresh.record.alerts, ALL_ON);
  assert.equal(fresh.record.reveal, true);
  assert.equal(fresh.record.appVersion, "1.10.0");
  // A brand-new player on a 1.9 device: exactly the v1.9 record (default off).
  const fresh19 = await store().op("new19", "token", { token: "tok19" });
  assert.deepEqual([fresh19.record.alerts, fresh19.record.reveal, fresh19.record.appVersion], [undefined, undefined, undefined]);
  // A v1.9 player (results OFF, reveal ON) upgrades: re-registers on 1.10.
  const legacy = await store({ uid: "old1", record: { token: "old", reveal: true, mute: ["ELC"] } }).op("old1", "token", { token: "tok2", appVersion: "1.10.0" });
  assert.deepEqual(legacy.record.alerts, { gamesIn: true, lock: true, reveal: true, results: false, roundComplete: true, adminReminder: true });
  assert.deepEqual(legacy.record.mute, ["ELC"]);
  // The backfill: only records with a token (notification permission), once.
  const s = store({ uid: "old2", record: { token: "t3", results: true, appVersion: "1.10.0" } });
  const first = await s.op("old2", "migrateAlerts");
  assert.equal(first.migrated, true);
  assert.deepEqual(first.record.alerts, { gamesIn: true, lock: true, reveal: false, results: true, roundComplete: true, adminReminder: true });
  assert.equal((await s.op("old2", "migrateAlerts")).migrated, false, "idempotent");
  const noPermission = store({ uid: "old3", record: { mute: [] , choiceAt: 5 } });
  assert.equal((await noPermission.op("old3", "migrateAlerts")).migrated, false, "no token: not migrated");
  const onV19 = store({ uid: "old4", record: { token: "t4", reveal: true } });
  assert.equal((await onV19.op("old4", "migrateAlerts")).migrated, false, "a 1.9 device: left as v1.9 wrote it");
});
