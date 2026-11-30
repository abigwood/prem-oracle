// v1.10 Slice B — round slots, the pure rules (worker/src/rounds.js).
//
// Numbered as in the brief: 1 normal weekend round, 2 standalone midweek,
// 3 a round split across two calendar weeks, 4 a TV move across the
// midweek/weekend line, 6 two competitions in one week, 7 a one-competition
// slot, 8 the median tie-break, 9 schedule changes before vs after
// publication, 11 no fixture in two slots, 16 the festive run on the real
// feed. The end-to-end cases (5, 10, 12–15) are in round_slots_e2e.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ADMIN_HORIZON_MS, annotateFixtures, assignSlots, chooseHeir, compareSlotKeys, cutoffFromEnv,
  isSlotKey, roundRefOf, slotDefaultLabel, slotForRound, slotIdForKickoff, slotLabel, slotLeagueView,
  summariseSlots, validateCutoff, withoutStalePicks,
} from "../src/rounds.js";
import { comparePeriods, periodKeyOf, poolByPeriod, windowKeyFor } from "../src/competitions.js";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const ms = (iso) => Date.parse(iso);
// February 2027: GMT, so London wall-clock = UTC. Fri 5 Feb is a Friday.
const fx = (comp, md, n, iso, extra = {}) => ({
  id: `${comp.toLowerCase()}-2026-27-${String(md).padStart(2, "0")}${String(n).padStart(2, "0")}-home-away`,
  matchday: md, player1: `${comp} H${md}.${n}`, player2: `${comp} A${md}.${n}`,
  startAt: new Date(ms(iso)).toISOString(), status: "upcoming", ...extra,
});
const round = (comp, md, isos) => isos.map((iso, i) => fx(comp, md, i + 1, iso));
const CUTOFF = ms("2027-02-02T00:00:00Z");      // a Tuesday 00:00, between rounds
const FAR = ms("2027-01-01T00:00:00Z");          // "now" a month out: nothing frozen
const slotsOf = (fixtures, registry = null, nowMs = FAR) => {
  const out = assignSlots(fixtures, registry, { cutoffMs: CUTOFF, nowMs });
  return { ...out, slot: (f) => out.annotations.get(f.id)?.slot };
};

test("round references: competition:season:matchday, from the id; fixture ids unchanged", () => {
  const f = fx("PL", 13, 1, "2027-02-06T15:00:00Z");
  assert.equal(roundRefOf(f), "PL:2026-27:13");
  assert.equal(roundRefOf(fx("ELC", 31, 2, "2027-02-06T15:00:00Z")), "ELC:2026-27:31");
  assert.equal(roundRefOf({ id: "12345", matchday: 1 }), null, "an unnamespaced id has no round");
  const { annotations } = assignSlots([f], null, { cutoffMs: null });
  const [tagged] = annotateFixtures([f], annotations);
  assert.equal(tagged.id, f.id);
  assert.equal(tagged.roundRef, "PL:2026-27:13", "every fixture is tagged, even with slots off");
  assert.equal(tagged.slotEra, undefined);
});

test("slot ids: Fri–Mon is a weekend anchored on Friday; Tue–Thu a midweek anchored on Tuesday", () => {
  for (const [iso, id] of [
    ["2027-02-05T19:45:00Z", "r2027-02-05-we"], ["2027-02-06T12:30:00Z", "r2027-02-05-we"],
    ["2027-02-07T16:30:00Z", "r2027-02-05-we"], ["2027-02-08T20:00:00Z", "r2027-02-05-we"],
    ["2027-02-09T19:45:00Z", "r2027-02-09-mw"], ["2027-02-10T20:00:00Z", "r2027-02-09-mw"],
    ["2027-02-11T20:00:00Z", "r2027-02-09-mw"],
    // London, not UTC: 23:30 UTC on Thu 1 Apr 2027 is 00:30 BST on Friday.
    ["2027-04-01T23:30:00Z", "r2027-04-02-we"],
  ]) assert.equal(slotIdForKickoff(ms(iso)), id, iso);
  assert.ok(isSlotKey("r2027-02-05-we") && !isSlotKey("w2027-02-02") && !isSlotKey("13"));
});

test("1 · a normal weekend round is one weekend slot", () => {
  const r = round("PL", 24, ["2027-02-06T12:30:00Z", "2027-02-06T15:00:00Z", "2027-02-06T15:00:00Z",
    "2027-02-06T17:30:00Z", "2027-02-07T14:00:00Z", "2027-02-07T16:30:00Z", "2027-02-08T20:00:00Z"]);
  const { slot } = slotsOf(r);
  assert.deepEqual([...new Set(r.map(slot))], ["r2027-02-05-we"]);
  assert.equal(slotDefaultLabel("r2027-02-05-we", r.map((f) => ms(f.startAt))), "Weekend round · 6–8 Feb");
});

test("2 · a standalone midweek round is one midweek slot", () => {
  const r = round("PL", 25, ["2027-02-09T19:30:00Z", "2027-02-09T20:00:00Z", "2027-02-10T19:30:00Z", "2027-02-10T20:00:00Z"]);
  const { slot } = slotsOf(r);
  assert.deepEqual([...new Set(r.map(slot))], ["r2027-02-09-mw"]);
  assert.equal(slotDefaultLabel("r2027-02-09-mw", r.map((f) => ms(f.startAt))), "Midweek round · 9–10 Feb");
});

test("3 · an official round split across two calendar weeks stays whole, in the slot most of it is in", () => {
  // Sat/Sun of one week, plus two games the following Tuesday: never split.
  const r = round("ELC", 31, ["2027-02-06T15:00:00Z", "2027-02-06T15:00:00Z", "2027-02-06T15:00:00Z",
    "2027-02-07T12:00:00Z", "2027-02-09T19:45:00Z", "2027-02-09T19:45:00Z"]);
  const { slot } = slotsOf(r);
  assert.deepEqual([...new Set(r.map(slot))], ["r2027-02-05-we"], "the Tuesday games ride with their round");
  // And a weekend that runs Sunday into Monday crosses an ISO week line but is one slot.
  const s = round("PL", 26, ["2027-02-14T14:00:00Z", "2027-02-15T20:00:00Z"]);
  assert.deepEqual([...new Set(s.map(slotsOf(s).slot))], ["r2027-02-12-we"]);
});

test("4 · a TV move across the midweek/weekend line stays in its round's slot once published", () => {
  const r = round("PL", 24, ["2027-02-06T15:00:00Z", "2027-02-06T15:00:00Z", "2027-02-07T14:00:00Z"]);
  const now = ms("2027-01-30T00:00:00Z");      // inside the 14-day horizon: freezes
  const first = slotsOf(r, null, now);
  assert.equal(first.registry.rounds["PL:2026-27:24"], "r2027-02-05-we");
  // Sky moves BOTH Saturday games to Thursday night: by count the round would
  // now be a midweek round. Status is unchanged, so it stays where it was.
  const moved = r.map((f, i) => (i < 2 ? { ...f, startAt: "2027-02-04T19:45:00.000Z" } : f));
  const after = slotsOf(moved, first.registry, now + DAY);
  assert.deepEqual([...new Set(moved.map(after.slot))], ["r2027-02-05-we"]);
  assert.equal(after.annotations.get(moved[0].id).slotVoid, undefined, "a time change never voids");
});

test("6 · two competitions in one week: PL weekend + ELC midweek are two slots; both at the weekend share one", () => {
  const pl = round("PL", 24, ["2027-02-06T15:00:00Z", "2027-02-07T14:00:00Z"]);
  const elcMid = round("ELC", 32, ["2027-02-09T19:45:00Z", "2027-02-10T19:45:00Z"]);
  const elcWe = round("ELC", 31, ["2027-02-06T15:00:00Z", "2027-02-06T15:00:00Z"]);
  const all = [...pl, ...elcMid, ...elcWe];
  const { annotations } = slotsOf(all);
  const rows = summariseSlots(all, annotations);
  assert.deepEqual(rows.map((r) => [r.slot, r.rounds, r.competitions]), [
    ["r2027-02-05-we", ["ELC:2026-27:31", "PL:2026-27:24"], ["ELC", "PL"]],
    ["r2027-02-09-mw", ["ELC:2026-27:32"], ["ELC"]],
  ]);
});

test("7 · a one-competition slot is normal: it is a slot like any other", () => {
  const elc = round("ELC", 32, ["2027-02-09T19:45:00Z", "2027-02-09T19:45:00Z", "2027-02-10T20:00:00Z"]);
  const { annotations } = slotsOf(elc);
  const [row] = summariseSlots(elc, annotations);
  assert.equal(row.slot, "r2027-02-09-mw");
  assert.deepEqual(row.competitions, ["ELC"]);
  assert.equal(row.label, "Midweek round · 9–10 Feb");
  // A mixed league's pool for that slot is just those games.
  const pool = poolByPeriod(annotateFixtures(elc, annotations), { competitions: ["PL", "ELC"] });
  assert.deepEqual([...pool.keys()], ["r2027-02-09-mw"]);
});

test("8 · a tie goes to the slot holding the median kickoff — not simply the earliest", () => {
  // Two Thursday games and two weekend games: 2–2. Sorted kickoffs: Thu 19:45,
  // Thu 19:45, Fri 20:00, Sun 16:30; the median is midway between Thu 19:45 and
  // Fri 20:00 — Fri 07:52 — which is the weekend.
  const r = round("ELC", 33, ["2027-02-11T19:45:00Z", "2027-02-11T19:45:00Z", "2027-02-12T20:00:00Z", "2027-02-14T16:30:00Z"]);
  assert.equal(slotForRound(r), "r2027-02-12-we");
  // The other way round: the median falls in the midweek.
  const s = round("ELC", 34, ["2027-02-14T12:00:00Z", "2027-02-16T19:45:00Z", "2027-02-16T19:45:00Z", "2027-02-13T12:00:00Z"]);
  assert.equal(slotForRound(s), "r2027-02-12-we", "Sat 12:00, Sun 12:00 | Tue, Tue → median Mon 15:52 is the weekend");
  const t = round("ELC", 35, ["2027-02-12T19:45:00Z", "2027-02-16T19:45:00Z", "2027-02-17T19:45:00Z", "2027-02-15T19:45:00Z"]);
  // Fri, Mon | Tue, Wed — median Mon 19:45–Tue 19:45 → Tue 07:45: midweek.
  assert.equal(slotForRound(t), "r2027-02-16-mw");
});

test("9 · schedule changes: recomputed before publication, never after", () => {
  const r = round("PL", 27, ["2027-02-20T15:00:00Z", "2027-02-20T15:00:00Z", "2027-02-21T14:00:00Z"]);
  const early = ms("2027-01-20T00:00:00Z");      // 31 days out: not yet published
  const before = slotsOf(r, null, early);
  assert.equal(before.registry.rounds["PL:2026-27:27"], undefined, "nothing frozen outside the horizon");
  // Before publication the round follows its fixtures: two moved to Tuesday.
  const moved = r.map((f, i) => (i < 2 ? { ...f, startAt: "2027-02-23T19:45:00.000Z" } : f));
  assert.equal(slotsOf(moved, before.registry, early).slot(moved[2]), "r2027-02-23-mw");
  // Published (inside 14 days of the first kickoff): frozen where it was.
  const pubNow = ms("2027-02-20T15:00:00Z") - ADMIN_HORIZON_MS + HOUR;
  const published = slotsOf(r, null, pubNow);
  assert.equal(published.registry.rounds["PL:2026-27:27"], "r2027-02-19-we");
  assert.equal(slotsOf(moved, published.registry, pubNow + DAY).slot(moved[2]), "r2027-02-19-we");
});

test("5 (rules) · postponed → void in its slot; rescheduled → a future slot, original round, fresh pick only", () => {
  const r = round("PL", 28, ["2027-02-27T15:00:00Z", "2027-02-27T15:00:00Z", "2027-02-28T14:00:00Z"]);
  const now = ms("2027-02-20T00:00:00Z");
  const published = slotsOf(r, null, now);
  const off = r.map((f, i) => (i === 0 ? { ...f, status: "POSTPONED" } : f));
  const voided = slotsOf(off, published.registry, now + DAY);
  assert.deepEqual(voided.annotations.get(r[0].id), { roundRef: "PL:2026-27:28", slotEra: true, slot: "r2027-02-26-we", slotVoid: true });
  assert.deepEqual(voided.registry.moved[r[0].id], { from: ["r2027-02-26-we"], at: now + DAY, status: "postponed" });
  // Its slot view: void, so it scores nothing and holds nothing open.
  assert.equal(slotLeagueView(annotateFixtures(off, voided.annotations)[0]).void, true);
  // Rescheduled to a Wednesday three weeks later.
  const back = off.map((f, i) => (i === 0 ? { ...f, status: "upcoming", startAt: "2027-03-17T19:45:00.000Z" } : f));
  const later = slotsOf(back, voided.registry, now + 3 * DAY);
  const a = later.annotations.get(r[0].id);
  assert.equal(a.slot, "r2027-03-16-mw", "selectable in a future slot");
  assert.equal(a.roundRef, "PL:2026-27:28", "with its original matchweek badge");
  assert.equal(a.slotPickAfter, now + DAY, "and only a pick made after the void counts");
  assert.equal(later.registry.moved[r[0].id].to, "r2027-03-16-mw", "frozen there");
  // Never back into the slot it left, even if rescheduled within it.
  const same = off.map((f, i) => (i === 0 ? { ...f, status: "upcoming", startAt: "2027-02-28T19:00:00.000Z" } : f));
  assert.equal(slotsOf(same, voided.registry, now + 2 * DAY).annotations.get(r[0].id).slot, null);
  // The pick rule: a pick from before the void never transfers.
  const view = slotLeagueView(annotateFixtures(back, later.annotations)[0]);
  const picks = { [r[0].id]: { old: { p1: 1, p2: 0, ts: now }, fresh: { p1: 2, p2: 2, ts: now + 2 * DAY } } };
  assert.deepEqual(Object.keys(withoutStalePicks(picks, [view])[r[0].id]), ["fresh"]);
});

test("cancelled and abandoned are removals too; a slot already under way takes no newcomers", () => {
  const r = round("ELC", 36, ["2027-03-06T15:00:00Z", "2027-03-06T15:00:00Z"]);
  const now = ms("2027-03-01T00:00:00Z");
  const base = slotsOf(r, null, now);
  for (const status of ["cancelled", "ABANDONED"]) {
    const gone = slotsOf(r.map((f, i) => (i === 1 ? { ...f, status } : f)), base.registry, now);
    assert.equal(gone.annotations.get(r[1].id).slotVoid, true, status);
  }
  // Postponed, then rescheduled into a midweek slot whose games already began.
  const mid = round("PL", 29, ["2027-03-09T19:30:00Z", "2027-03-10T19:30:00Z"]);
  const off = [...r.map((f, i) => (i === 0 ? { ...f, status: "postponed" } : f)), ...mid];
  const voided = slotsOf(off, base.registry, now);
  const late = off.map((f) => (f.id === r[0].id ? { ...f, status: "upcoming", startAt: "2027-03-10T20:00:00.000Z" } : f));
  const tooLate = slotsOf(late, voided.registry, ms("2027-03-09T21:00:00Z"));
  assert.equal(tooLate.annotations.get(r[0].id).slot, null, "the midweek slot's composition froze at its first kickoff");
});

test("11 · no fixture is ever in two slots — on the real feed, across a season of postponements", () => {
  const pl = JSON.parse(readFileSync(new URL("../../data/fixtures.json", import.meta.url), "utf8")).fixtures;
  const elc = JSON.parse(readFileSync(new URL("../../data/fixtures-elc.json", import.meta.url), "utf8")).fixtures;
  let all = [...pl, ...elc];
  const cutoff = ms("2026-12-22T00:00:00Z");
  let registry = null;
  let now = ms("2026-12-20T00:00:00Z");
  // Postpone every 17th fixture, then reschedule each a week on.
  for (let step = 0; step < 3; step++) {
    if (step === 1) all = all.map((f, i) => (i % 17 === 0 && Date.parse(f.startAt) > now ? { ...f, status: "postponed" } : f));
    if (step === 2) all = all.map((f) => (f.status === "postponed" ? { ...f, status: "upcoming", startAt: new Date(Date.parse(f.startAt) + 7 * DAY).toISOString() } : f));
    const out = assignSlots(all, registry, { cutoffMs: cutoff, nowMs: now });
    registry = out.registry;
    const seen = new Map();
    for (const f of all) {
      const a = out.annotations.get(f.id);
      assert.ok(a, `${f.id} is annotated`);
      if (!a.slot) continue;
      assert.ok(!seen.has(f.id), `${f.id} placed twice`);
      seen.set(f.id, a.slot);
    }
    // And no round is split: every non-moved fixture of a round shares a slot.
    const byRound = new Map();
    for (const f of all) {
      const a = out.annotations.get(f.id);
      if (!a.slotEra || registry.moved[f.id]) continue;
      (byRound.get(a.roundRef) || byRound.set(a.roundRef, new Set()).get(a.roundRef)).add(a.slot);
    }
    for (const [ref, set] of byRound) assert.equal(set.size, 1, `${ref} split across ${[...set]}`);
    now += 2 * DAY;
  }
});

test("migration · before the cutoff nothing changes: window keys, byte for byte", () => {
  const legacy = round("PL", 22, ["2027-01-30T15:00:00Z", "2027-01-31T14:00:00Z"]);
  const fresh = round("PL", 23, ["2027-02-06T15:00:00Z"]);
  const { annotations } = slotsOf([...legacy, ...fresh]);
  const tagged = annotateFixtures([...legacy, ...fresh], annotations);
  for (const [raw, f] of legacy.map((r, i) => [r, tagged[i]])) {
    assert.equal(periodKeyOf(f, true), windowKeyFor(raw.startAt), "a legacy fixture keeps its window");
    assert.equal(periodKeyOf(f, true), "w2027-01-26");
    assert.equal(f.slotEra, undefined);
  }
  assert.equal(periodKeyOf(tagged[2], true), "r2027-02-05-we");
  assert.equal(periodKeyOf(tagged[2], false), "23", "single-competition leagues keep official matchweeks");
  // Windows and slots order chronologically across the cutoff.
  assert.deepEqual(["r2027-02-05-we", "w2027-01-26", "r2027-02-09-mw", "w2027-01-19"].sort(comparePeriods),
    ["w2027-01-19", "w2027-01-26", "r2027-02-05-we", "r2027-02-09-mw"]);
  assert.equal(compareSlotKeys("r2027-02-05-we", "r2027-02-09-mw"), -1);
});

test("migration · a cutoff that splits a round or a legacy window is refused", () => {
  const r = round("PL", 24, ["2027-02-06T15:00:00Z", "2027-02-07T14:00:00Z"]);
  assert.equal(validateCutoff(r, CUTOFF).ok, true);
  const mid = validateCutoff(r, ms("2027-02-07T00:00:00Z"));
  assert.equal(mid.ok, false);
  assert.deepEqual(mid.splitRounds, ["PL:2026-27:24"]);
  assert.deepEqual(mid.splitWindows, ["w2027-02-02"]);
  assert.equal(cutoffFromEnv({}), null, "unset: slots off");
  assert.equal(cutoffFromEnv({ ROUND_SLOTS_FROM: "2027-02-02T00:00:00Z" }), CUTOFF);
});

test("slot names: an admin override wins, the default otherwise", () => {
  const kicks = [ms("2026-12-26T12:30:00Z"), ms("2026-12-27T16:30:00Z")];
  assert.equal(slotLabel("r2026-12-25-we", kicks, {}), "Weekend round · 26–27 Dec");
  assert.equal(slotLabel("r2026-12-25-we", kicks, { "r2026-12-25-we": "Boxing Day round" }), "Boxing Day round");
  assert.equal(slotDefaultLabel("r2026-12-29-mw", [ms("2026-12-29T19:45:00Z"), ms("2026-12-30T20:00:00Z")]), "Midweek round · 29–30 Dec");
  assert.equal(slotDefaultLabel("r2027-01-29-we", [ms("2027-01-30T15:00:00Z"), ms("2027-02-01T20:00:00Z")]), "Weekend round · 30 Jan – 1 Feb");
  assert.equal(slotDefaultLabel("r2027-02-09-mw", [ms("2027-02-09T19:45:00Z")]), "Midweek round · 9 Feb");
});

test("admin leaves: the longest-standing member takes over (earliest join, then nickname, then uid)", () => {
  const members = [
    { uid: "admin", nick: "Ad", since: 100 }, { uid: "b", nick: "Zed", since: 300 },
    { uid: "c", nick: "Amy", since: 200 }, { uid: "d", nick: "Bea", since: 200 },
  ];
  assert.equal(chooseHeir(members, "admin").uid, "c", "200 beats 300; Amy beats Bea at 200");
  assert.equal(chooseHeir([{ uid: "admin", since: 1 }, { uid: "old", nick: "x", since: 0 }], "admin").uid, "old",
    "a legacy member with no recorded join time predates the record");
  assert.equal(chooseHeir([{ uid: "admin", since: 1 }], "admin"), null);
});

test("16 · the festive run, 26 Dec 2026 – 7 Jan 2027, from the real feed", (t) => {
  const pl = JSON.parse(readFileSync(new URL("../../data/fixtures.json", import.meta.url), "utf8")).fixtures;
  const elc = JSON.parse(readFileSync(new URL("../../data/fixtures-elc.json", import.meta.url), "utf8")).fixtures;
  const all = [...pl, ...elc];
  const cutoff = ms("2026-12-22T00:00:00Z");
  assert.equal(validateCutoff(all, cutoff).ok, true, "Tue 22 Dec 00:00 falls between rounds and between windows");
  const { annotations } = assignSlots(all, null, { cutoffMs: cutoff, nowMs: ms("2026-12-20T00:00:00Z") });
  const rows = summariseSlots(all, annotations, { "r2026-12-25-we": "Boxing Day round" })
    .filter((row) => row.first >= "2026-12-26" && row.first < "2027-01-08");
  t.diagnostic("\n" + rows.map((r) => `${r.slot}  ${r.label.padEnd(26)} ${r.rounds.join(" + ").padEnd(30)} ${String(r.fixtures).padStart(2)} games  ${r.first.slice(0, 16)} → ${r.last.slice(0, 16)}`).join("\n"));
  assert.deepEqual(rows.map((r) => [r.slot, r.label, r.rounds, r.fixtures]), [
    ["r2026-12-25-we", "Boxing Day round", ["ELC:2026-27:23", "PL:2026-27:17"], 22],
    ["r2026-12-29-mw", "Midweek round · 29–30 Dec", ["ELC:2026-27:24", "PL:2026-27:18"], 22],
    ["r2027-01-01-we", "Weekend round · 1–3 Jan", ["ELC:2026-27:25", "PL:2026-27:19"], 22],
    ["r2027-01-05-mw", "Midweek round · 5–7 Jan", ["PL:2026-27:20"], 10],
  ]);
  // Every festive fixture is in exactly one of them; PL 20 is a one-competition slot.
  const festive = all.filter((f) => f.startAt >= "2026-12-26" && f.startAt < "2027-01-08");
  assert.equal(festive.length, 76);
  assert.ok(festive.every((f) => rows.some((r) => r.slot === annotations.get(f.id).slot)));
});
