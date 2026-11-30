// v1.10 Slice C · 5 — the slot-aware client data layer.
//
// The app understands round-slot periods (r<date>-we / r<date>-mw) alongside
// legacy w<date> weeks and single-competition matchweeks, holds several open
// periods per league, and takes every slot's NAME from the server. With
// ROUND_SLOTS_FROM unset nothing changes: proved by running v1.9's own
// functions (app.js at d0a5a7d, read from git) and this build's over the real
// 2026/27 feeds and comparing every answer. With slots on, the same real feeds
// are stamped by the worker's own rounds.js and the periods are checked.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { load, loadFrom } from "./harness.mjs";
import { assignSlots, annotateFixtures, summariseSlots } from "../worker/src/rounds.js";

const plain = (value) => JSON.parse(JSON.stringify(value));
const ROOT = new URL("..", import.meta.url);
const feed = (file) => JSON.parse(readFileSync(new URL(`data/${file}`, ROOT), "utf8")).fixtures;
const REAL = [...feed("fixtures.json"), ...feed("fixtures-elc.json")]
  .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || a.id.localeCompare(b.id));
const PERIODS = ["periodOfFixture", "windowKeyFor", "isWindowKey", "periodLabel", "periodLabelLong", "weekNumberFor",
  "periodIndex", "periodsInOrder", "comparePeriods", "windowLabel", "weekDateRange", "weekBounds", "MONTHS_SHORT",
  "currentPeriodKey", "pickWeekGroups"];

function v19App() {
  try { return execSync("git show d0a5a7d:app.js", { cwd: new URL(".", ROOT), maxBuffer: 1 << 26 }).toString(); }
  catch { return null; }
}

const box = (fixtures, mixed, { text = null, stubs = {} } = {}) => {
  const names = text ? PERIODS : PERIODS;
  const base = { fixtures, isMixedActive: () => mixed, periodIndexCache: { source: null, list: [], index: new Map() }, ...stubs };
  return text ? loadFrom(text, names, base) : load(names, base);
};

test("C5 · slots OFF: every period answer is byte-identical to v1.9's over the whole real season, mixed and single", (t) => {
  const old = v19App();
  if (!old) { t.skip("v1.9 app.js (d0a5a7d) not in local history"); return; }
  for (const mixed of [true, false]) {
    const list = mixed ? REAL : REAL.filter((f) => f.id.startsWith("pl-"));
    const now = box(list, mixed);
    const then = box(list, mixed, { text: old });
    assert.deepEqual(plain(list.map((f) => now.periodOfFixture(f))), plain(list.map((f) => then.periodOfFixture(f))));
    assert.deepEqual(plain(now.periodsInOrder()), plain(then.periodsInOrder()));
    for (const period of then.periodsInOrder()) {
      assert.equal(now.periodLabel(period), then.periodLabel(period), period);
      assert.equal(now.periodLabelLong(period), then.periodLabelLong(period), period);
    }
    assert.deepEqual(plain(now.pickWeekGroups(list, mixed).map((g) => [g.period, g.label, g.matches.length])),
      plain(then.pickWeekGroups(list, mixed).map((g) => [g.period, g.label, g.matches.length])));
    t.diagnostic(`${mixed ? "mixed" : "PL only"}: ${then.periodsInOrder().length} periods identical`);
  }
});

function slotsOnFeed() {
  // The worker's own assignment over the real feeds, cutoff Tue 22 Dec 2026.
  const { annotations } = assignSlots(REAL, null, { cutoffMs: Date.parse("2026-12-22T00:00:00Z"), nowMs: Date.parse("2026-12-20T00:00:00Z") });
  return { list: annotateFixtures(REAL, annotations), annotations };
}

test("C5 · slots ON (real feed): windows before the cutoff, round slots after, in order — named by the server", () => {
  const { list, annotations } = slotsOnFeed();
  const server = Object.fromEntries(summariseSlots(REAL, annotations, { "r2026-12-25-we": "Boxing Day round" }).map((r) => [r.slot, r.label]));
  const leagueState = { code: "MIX", mixed: true, periodLabels: server };
  const b = box(list, true, { stubs: { leagueState, leagueStates: { MIX: leagueState } } });
  const periods = b.periodsInOrder();
  const cut = periods.indexOf("r2026-12-25-we");
  assert.ok(cut > 0);
  assert.ok(periods.slice(0, cut).every((p) => /^w\d{4}-\d{2}-\d{2}$/.test(p)), "legacy weeks before");
  assert.ok(periods.slice(cut).every((p) => /^r\d{4}-\d{2}-\d{2}-(we|mw)$/.test(p)), "round slots after");
  assert.equal(periods[cut - 1], "w2026-12-15", "the last legacy week is the one before the cutoff");
  assert.deepEqual(plain(periods.slice(cut, cut + 4)), ["r2026-12-25-we", "r2026-12-29-mw", "r2027-01-01-we", "r2027-01-05-mw"]);
  // Labels: the server's, verbatim — including an operator's name.
  assert.equal(b.periodLabel("r2026-12-25-we"), "Boxing Day round");
  assert.equal(b.periodLabel("r2026-12-29-mw"), "Midweek round · 29–30 Dec");
  assert.equal(b.periodLabelLong("r2027-01-01-we"), "Weekend round · 1–3 Jan");
  // A legacy week is still numbered against the league's own ordering.
  assert.equal(b.periodLabel(periods[0]), "Week 1");
  assert.equal(b.periodLabel(periods[1]), "Week 2");
  // Every festive game sits in exactly one period, and My Picks groups by it.
  const festive = list.filter((f) => f.startAt >= "2026-12-26" && f.startAt < "2027-01-08");
  const groups = b.pickWeekGroups(festive, true).map((g) => [g.period, g.label, g.matches.length]);
  assert.deepEqual(plain(groups), [
    ["r2026-12-25-we", "Boxing Day round", 22], ["r2026-12-29-mw", "Midweek round · 29–30 Dec", 22],
    ["r2027-01-01-we", "Weekend round · 1–3 Jan", 22], ["r2027-01-05-mw", "Midweek round · 5–7 Jan", 10],
  ]);
});

test("C5 · before /state names a slot the device shows only the kind the slot id states — never a computed date", () => {
  const { list } = slotsOnFeed();
  const b = box(list, true, { stubs: { leagueState: null, leagueStates: {} } });
  assert.equal(b.periodLabel("r2026-12-25-we"), "Weekend round");
  assert.equal(b.periodLabel("r2026-12-29-mw"), "Midweek round");
  // An operator's name riding on the fixtures is the server's word too.
  const named = list.map((f) => (f.slot === "r2026-12-25-we" ? { ...f, slotName: "Boxing Day round" } : f));
  assert.equal(box(named, true, { stubs: { leagueState: null, leagueStates: {} } }).periodLabel("r2026-12-25-we"), "Boxing Day round");
  // And the code that names slots has no calendar arithmetic in it.
  const src = load(["slotLabelFor"]).slotLabelFor.toString();
  assert.doesNotMatch(src, /getUTC|getDay|Intl\.DateTimeFormat|toISOString|weekday/);
});

test("C5 · a single-competition league ignores slot stamps entirely: official matchweeks", () => {
  const { list } = slotsOnFeed();
  const pl = list.filter((f) => f.id.startsWith("pl-"));
  const b = box(pl, false);
  assert.ok(b.periodsInOrder().every((p) => /^\d+$/.test(p)));
  assert.equal(b.periodLabel("17"), "Matchweek 17");
});

// --- several open periods, unpicked counts, the badge --------------------------

const DATA = ["isSlotKey", "mixedPeriodOf", "slotLabelFor", "openLineupFixtures", "hasCountingPick", "unpickedFor",
  "openPeriodsFor", "otherLeaguesNeedingPicks", "leagueStateFor", "windowKeyFor", "isWindowKey", "comparePeriods",
  "periodLabel", "weekNumberFor", "periodIndex", "windowLabel", "matchOpen", "closedStatus", "isVoidFixture",
  "isPostponed", "VOID_STATUSES", "periodOfFixture"];

const NOW = Date.parse("2027-02-04T12:00:00Z");
class FakeDate extends Date {
  constructor(...args) { if (args.length) super(...args); else super(NOW); }
  static now() { return NOW; }
}
const game = (id, startAt, extra = {}) => ({ id, startAt, player1: "Arsenal", player2: "Chelsea", matchday: 23, ...extra });

function world({ states, picks = {}, fixtures }) {
  return load(DATA, {
    Date: FakeDate, fixtures, extraFixtures: {}, picks, leagueStates: states, leagueState: null,
    leagueCodes: Object.keys(states), activeLeague: Object.keys(states)[0], isMixedActive: () => true,
    periodIndexCache: { source: null, list: [], index: new Map() },
  });
}

test("C5 · a round-slot league can have several open periods at once, each counted, each named by the server", () => {
  const fixtures = [
    game("pl-a", "2027-02-06T15:00:00Z", { slotEra: true, slot: "r2027-02-05-we" }),
    game("pl-b", "2027-02-07T14:00:00Z", { slotEra: true, slot: "r2027-02-05-we" }),
    game("elc-c", "2027-02-09T19:45:00Z", { slotEra: true, slot: "r2027-02-09-mw" }),
    game("pl-old", "2027-02-01T20:00:00Z", { slotEra: true, slot: "r2027-01-29-we" }),        // kicked off
    game("elc-gone", "2027-02-06T15:00:00Z", { slotEra: true, slot: "r2027-02-05-we", status: "postponed" }),
    game("elc-stranded", "2027-02-10T19:45:00Z", { slotEra: true, slot: null }),
  ];
  const MIX = { code: "MIX", mixed: true, lineupFixtureIds: fixtures.map((f) => f.id),
    periodLabels: { "r2027-02-05-we": "Weekend round · 6–7 Feb", "r2027-02-09-mw": "Midweek round · 9 Feb" } };
  const w = world({ states: { MIX }, fixtures, picks: { "pl-a": { p1: 1, p2: 0, ts: 1 } } });
  assert.deepEqual(plain(w.openPeriodsFor("MIX").map((p) => [p.period, p.label, p.fixtures.length, p.unpicked])), [
    ["r2027-02-05-we", "Weekend round · 6–7 Feb", 2, 1],
    ["r2027-02-09-mw", "Midweek round · 9 Feb", 1, 1],
  ]);
  assert.deepEqual(plain(w.unpickedFor("MIX").map((f) => f.id)), ["pl-b", "elc-c"]);
});

test("C5 · a rescheduled slot game needs a FRESH pick in a slot league (not in a single-competition one)", () => {
  const f = game("elc-r", "2027-02-17T19:45:00Z", { slotEra: true, slot: "r2027-02-16-mw", slotPickAfter: 5000 });
  const states = {
    MIX: { code: "MIX", mixed: true, lineupFixtureIds: ["elc-r"] },
    ONE: { code: "ONE", mixed: false, lineupFixtureIds: ["elc-r"] },
  };
  const old = world({ states, fixtures: [f], picks: { "elc-r": { p1: 1, p2: 1, ts: 4000 } } });
  assert.equal(old.unpickedFor("MIX").length, 1, "the pre-void pick does not count");
  assert.equal(old.unpickedFor("ONE").length, 0);
  const fresh = world({ states, fixtures: [f], picks: { "elc-r": { p1: 1, p2: 1, ts: 6000 } } });
  assert.equal(fresh.unpickedFor("MIX").length, 0);
});

test("C4 · the badge counts OTHER leagues with unpicked games in any open period; 0 when none", () => {
  const fixtures = [game("pl-a", "2027-02-06T15:00:00Z"), game("pl-b", "2027-02-06T17:30:00Z"), game("pl-c", "2027-02-03T15:00:00Z")];
  const states = {
    AAA: { code: "AAA", mixed: false, lineupFixtureIds: ["pl-a"] },          // the active league, unpicked
    BBB: { code: "BBB", mixed: false, lineupFixtureIds: ["pl-a", "pl-b"] },  // unpicked
    CCC: { code: "CCC", mixed: false, lineupFixtureIds: ["pl-c"] },          // only a kicked-off game
    DDD: { code: "DDD", mixed: false, lineupFixtureIds: ["pl-b"] },          // unpicked
  };
  const w = world({ states, fixtures });
  assert.equal(w.otherLeaguesNeedingPicks("AAA"), 2, "BBB and DDD; never the active league; CCC has nothing open");
  assert.equal(w.otherLeaguesNeedingPicks("BBB"), 2, "AAA and DDD");
  const picked = world({ states, fixtures, picks: { "pl-a": { p1: 0, p2: 0, savedAt: 1 }, "pl-b": { p1: 2, p2: 1, savedAt: 1 } } });
  assert.equal(picked.otherLeaguesNeedingPicks("AAA"), 0, "one pick per match counts in every league that has it");
});
