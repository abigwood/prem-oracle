// v1.10 Slice C · 6 — the opening screen. On a cold launch: My Picks if any
// open period in ANY league has the player's unpicked games; otherwise League.
// Alerts and links go to their own screen instead (boot matrix: slice_c_boot).
import test from "node:test";
import assert from "node:assert/strict";
import { load, sourceOf, APP } from "./harness.mjs";

const NOW = Date.parse("2027-02-04T12:00:00Z");
class FakeDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}
const game = (id, startAt, extra = {}) => ({ id, startAt, player1: "Arsenal", player2: "Chelsea", matchday: 23, ...extra });
const NAMES = ["openingView", "applyLaunchBranch", "isSlotKey", "mixedPeriodOf", "openLineupFixtures", "hasCountingPick",
  "unpickedFor", "leagueStateFor", "windowKeyFor", "matchOpen", "closedStatus", "isVoidFixture", "isPostponed", "VOID_STATUSES"];

const run = ({ states, picks = {}, fixtures, routed = false }) => {
  const box = load(NAMES, { Date: FakeDate, fixtures, extraFixtures: {}, picks, leagueStates: states, leagueState: null,
    leagueCodes: Object.keys(states), currentView: "picks", launchRouted: routed });
  box.applyLaunchBranch();
  return box.evalIn("currentView");
};
const OPEN = game("pl-open", "2027-02-06T15:00:00Z");
const ELC = game("elc-open", "2027-02-09T19:45:00Z", { slotEra: true, slot: "r2027-02-09-mw" });
const GONE = game("pl-gone", "2027-02-01T15:00:00Z");

test("C6 · unpicked games in ANY league's open period → My Picks", () => {
  assert.equal(run({ fixtures: [OPEN], states: { AAA: { code: "AAA", lineupFixtureIds: ["pl-open"] } } }), "picks");
  // Only the second league is owed — still My Picks.
  assert.equal(run({ fixtures: [OPEN, ELC], picks: { "pl-open": { p1: 1, p2: 0, savedAt: 1 } }, states: {
    AAA: { code: "AAA", lineupFixtureIds: ["pl-open"] }, MIX: { code: "MIX", mixed: true, lineupFixtureIds: ["elc-open"] } } }), "picks");
});

test("C6 · nothing owed anywhere (all picked, nothing published, only kicked-off games) → League", () => {
  assert.equal(run({ fixtures: [OPEN], picks: { "pl-open": { p1: 1, p2: 0, savedAt: 1 } },
    states: { AAA: { code: "AAA", lineupFixtureIds: ["pl-open"] } } }), "league");
  assert.equal(run({ fixtures: [OPEN], states: { AAA: { code: "AAA", lineupFixtureIds: [] } } }), "league");
  assert.equal(run({ fixtures: [GONE], states: { AAA: { code: "AAA", lineupFixtureIds: ["pl-gone"] } } }), "league");
});

test("C6 · no league at all → League (where create and join live)", () => {
  assert.equal(run({ fixtures: [OPEN], states: {} }), "league");
});

test("C6 · a viewer, alert or link that has already chosen is never moved", () => {
  assert.equal(run({ fixtures: [OPEN], routed: true, states: { AAA: { code: "AAA", lineupFixtureIds: ["pl-open"] } } }), "picks");
  const settle = sourceOf("settleOpeningView");
  assert.equal((settle.match(/if \(launchRouted\) return;/g) || []).length, 2, "checked before AND after the network");
  // Alerts and links set the flag (navigateToView does; an invite does too).
  assert.match(sourceOf("navigateToView"), /launchRouted = true;/);
  assert.match(sourceOf("followLinkRoute"), /launchRouted = true;\n  const dialog = document\.getElementById\("joinDialog"\);/);
  // Boot: the first answer from memory, then confirmed once leagues answer.
  assert.match(APP, /if \(opening === undefined\) applyLaunchBranch\(\);/);
  assert.match(APP, /settleOpeningView\(\)\.then\(\(\) => \{[\s\S]*?if \(!externallyRouted\) offerRecovery\(\);[\s\S]*?registerServiceWorker\(\);/);
});
