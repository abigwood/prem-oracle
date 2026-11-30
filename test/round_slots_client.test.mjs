// v1.10 Slice B — the app groups a mixed league by the worker's ROUND SLOT
// from the cutoff, and by its legacy Tuesday–Monday window before it. These run
// the real app.js functions (lifted by the harness) over slot-stamped fixtures.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./harness.mjs";

// Arrays built inside the vm sandbox carry that realm's prototype.
const plain = (value) => JSON.parse(JSON.stringify(value));

const slotted = (id, startAt, slot, extra = {}) => ({ id, startAt, matchday: 17, slotEra: true, slot, ...extra });
const legacy = (id, startAt) => ({ id, startAt, matchday: 16 });

function box(fixtures, mixed = true) {
  return load(["periodOfFixture", "windowKeyFor", "isWindowKey", "periodLabel", "periodLabelLong", "weekNumberFor",
    "periodIndex", "periodsInOrder", "comparePeriods", "windowLabel", "weekDateRange", "weekBounds", "MONTHS_SHORT",
    "pickWeekGroups"], {
    fixtures,
    periodIndexCache: { source: null, list: [], index: new Map(), slotLabels: new Map() },
    isMixedActive: () => mixed,
  });
}

test("a mixed league keys slot-era fixtures on their slot, legacy fixtures on their window", () => {
  const fixtures = [
    legacy("pl-a", "2026-12-19T15:00:00Z"),
    slotted("pl-b", "2026-12-26T12:30:00Z", "r2026-12-25-we"),
    slotted("elc-c", "2026-12-26T15:00:00Z", "r2026-12-25-we"),
    slotted("pl-d", "2026-12-29T19:45:00Z", "r2026-12-29-mw"),
    slotted("pl-e", "2027-01-20T19:45:00Z", null),   // rescheduled with nowhere to go
  ];
  const b = box(fixtures);
  assert.deepEqual(fixtures.map((f) => b.periodOfFixture(f)), ["w2026-12-15", "r2026-12-25-we", "r2026-12-25-we", "r2026-12-29-mw", null]);
  assert.deepEqual(plain(b.periodsInOrder()), ["w2026-12-15", "r2026-12-25-we", "r2026-12-29-mw"], "chronological across the cutoff");
  assert.equal(b.periodLabel("r2026-12-25-we"), "Weekend round · 26 Dec");
  assert.equal(b.periodLabel("r2026-12-29-mw"), "Midweek round · 29 Dec");
  assert.equal(b.periodLabelLong("r2026-12-29-mw"), "Midweek round · 29 Dec");
  assert.equal(b.periodLabel("w2026-12-15"), "Week 1", "a legacy window keeps its week number");
  // Single-competition leagues keep official matchweeks.
  assert.equal(box(fixtures, false).periodOfFixture(fixtures[1]), "17");
});

test("an operator's slot name wins, and My Picks groups by slot with the same label", () => {
  const fixtures = [
    slotted("pl-b", "2026-12-26T12:30:00Z", "r2026-12-25-we", { slotName: "Boxing Day round" }),
    slotted("pl-c", "2026-12-27T16:30:00Z", "r2026-12-25-we", { slotName: "Boxing Day round" }),
    slotted("pl-d", "2026-12-31T19:45:00Z", "r2026-12-29-mw"),
    slotted("pl-e", "2027-01-02T15:00:00Z", "r2027-01-01-we"),
    slotted("pl-f", "2027-01-03T15:00:00Z", "r2027-01-01-we"),
  ];
  const b = box(fixtures);
  assert.equal(b.periodLabel("r2026-12-25-we"), "Boxing Day round");
  assert.deepEqual(plain(b.pickWeekGroups(fixtures, true).map((g) => [g.period, g.label, g.matches.length])), [
    ["r2026-12-25-we", "Boxing Day round", 2],
    ["r2026-12-29-mw", "Midweek round · 31 Dec", 1],
    ["r2027-01-01-we", "Weekend round · 2–3 Jan", 2],
  ]);
});
