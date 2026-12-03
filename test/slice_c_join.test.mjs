// v1.10 Slice C · 7 — joining. The membership is made when the nickname is
// confirmed; Quick pick follows it and can be left at any moment without
// losing anything. (A kill mid-Quick-pick and a relaunch: slice_c_boot.)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { load, sourceOf } from "./harness.mjs";

const HTML = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const NOW = Date.parse("2027-02-04T12:00:00Z");
class FakeDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}
const game = (id, startAt, p1, p2) => ({ id, startAt, player1: p1, player2: p2, matchday: 23 });
const FIX = [
  game("pl-1", "2027-02-06T12:30:00Z", "Manchester United", "Brentford"),
  game("elc-2", "2027-02-06T15:00:00Z", "Derby County", "Watford"),
  game("pl-3", "2027-02-07T14:00:00Z", "Liverpool", "Aston Villa"),
];

function qp({ api = async () => ({ ok: true }), picks = {} } = {}) {
  const dom = new JSDOM(HTML);
  const calls = { nav: [], recovery: [], api: [], flash: [], ask: [] };
  const store = new Map();
  const box = load(["startQuickPick", "finishQuickPick", "quickPickAdvance", "quickPickStep", "saveQuickPick", "quickPickHtml",
    "renderQuickPick", "isNetworkError", "clamp", "unpickedFor", "openLineupFixtures", "hasCountingPick", "leagueStateFor",
    "matchOpen", "closedStatus", "isVoidFixture", "isPostponed", "VOID_STATUSES", "byKickoffAsc", "competitionOfFixture",
    "competitionMeta", "COMPETITIONS", "DEFAULT_COMPETITION", "shortKickoff", "teamBadge", "teamCode", "teamInitials",
    "TEAM_CODES", "TEAM_MARKERS", "offerRecovery", "recoveryOwed", "recoveryAcknowledged", "recoveryAckKey", "screenIsBusy",
    // v1.10 D: Quick pick carries the 1.9 match details again — the same renderers the match card uses.
    "matchIntelStrip", "weatherIntel", "fixtureDayDiff", "calendarDayDiff", "londonDateKey", "formGuide", "teamFormRow", "validForm", "formClass",
    "probabilityStrip", "hasProbabilities"], {
    teamIntel: {}, teamSegmentColours: () => ({ text: "#000" }), segmentFillStyle: () => "", PROB_FALLBACK_MARKER: {},
    Date: FakeDate, document: dom.window.document, fixtures: FIX, extraFixtures: {}, picks,
    leagueStates: { NEWLG: { code: "NEWLG", name: "Sports Media Prem", lineupFixtureIds: FIX.map((f) => f.id) } },
    leagueState: null, leagueNames: { NEWLG: "Sports Media Prem" }, API: "https://api.test", uid: () => "me", playerName: "Taff",
    STORAGE: { picks: "p", recovery: "rec" }, localStorage: { setItem: (k, v) => store.set(k, v), getItem: (k) => store.get(k) ?? null },
    navigator: { onLine: true },
    loadLeagueState: async () => {}, loadFixturesForLeagues: async () => {},
    api: async (path, body) => { calls.api.push([path, body]); return api(path, body); },
    navigateToView: async (v) => { calls.nav.push(v); },
    openRecoveryOnboarding: (code, cont) => { calls.recovery.push(code); cont(); },
    setFlash: (m) => calls.flash.push(m),
    // v1.10 F: the one-time alerts ask, after the first picks are saved.
    scheduleReminderOffer: (moment) => calls.ask.push(moment),
    quickPick: null,
  });
  const layer = () => dom.window.document.getElementById("quickPickLayer");
  const click = (sel) => layer().querySelector(sel);
  return { box, dom, calls, store, layer, click };
}

test("C7 · the nickname button: 'Join & make my picks', 'You're in straight away · picks take a minute'", () => {
  const { document } = new JSDOM(HTML).window;
  const button = document.getElementById("joinSubmit");
  assert.equal(button.querySelector(".join-cta-main").textContent, "Join & make my picks");
  assert.equal(button.querySelector(".join-cta-sub").textContent, "You're in straight away · picks take a minute");
  // The membership is saved before Quick pick is even started.
  const submit = sourceOf("submitJoinSheet");
  assert.ok(submit.indexOf("saveLeague(data.code);") < submit.indexOf("await startQuickPick("), "saved first");
});

test("C7 · Quick pick header: '✓ You're in <league>', the count, Back and Finish later", async () => {
  const { box, layer } = qp();
  await box.startQuickPick("NEWLG", "Sports Media Prem", null);
  const doc = layer();
  assert.equal(doc.getAttribute("role"), "dialog");
  assert.equal(doc.getAttribute("aria-modal"), "true");
  assert.equal(doc.querySelector(".qp-in").textContent, "✓ You're in Sports Media Prem");
  assert.equal(doc.querySelector("#qpTitle").textContent, "QUICK PICK · 1 OF 3");
  assert.equal(doc.querySelector("[data-qp-later]").textContent, "Finish later");
  assert.equal(doc.querySelector("[data-qp-skip]").textContent, "Skip this match for now");
  assert.equal(doc.querySelector("[data-qp-back]").disabled, true, "nothing to go back to on the first match");
  // Team circles are silent; the club's full name sits beside each, read in full.
  assert.deepEqual([...doc.querySelectorAll(".qp-side .team-crest")].map((c) => c.getAttribute("aria-hidden")), ["true", "true"]);
  assert.deepEqual([...doc.querySelectorAll(".qp-team")].map((t) => t.textContent), ["Manchester United", "Brentford"]);
  assert.equal(doc.querySelector(".qp-up").getAttribute("aria-label"), "Manchester United: one more goal");
  assert.equal(doc.querySelector(".qp-score").getAttribute("aria-label"), "Manchester United no score yet");
});

test("C7 · + and − set a score; Save stores it and moves on; Skip moves on without saving", async () => {
  const { box, layer, calls, store } = qp();
  await box.startQuickPick("NEWLG", "Sports Media Prem", null);
  assert.equal(layer().querySelector("[data-qp-save]").disabled, true);
  assert.equal(layer().querySelector("[data-qp-save]").textContent, "Set both scores to save");
  box.quickPickStep(0, 1); box.quickPickStep(0, 1); box.quickPickStep(1, -1);
  assert.equal(layer().querySelector("[data-qp-save]").textContent, "Save 2-0 · next match ›");
  await box.saveQuickPick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.api)), [["/pick", { uid: "me", nickname: "Taff", matchId: "pl-1", p1: 2, p2: 0 }]]);
  assert.match(store.get("p"), /"pl-1":\{"p1":2,"p2":0/);
  assert.equal(layer().querySelector("#qpTitle").textContent, "QUICK PICK · 2 OF 3");
  box.quickPickAdvance();   // Skip this match for now
  assert.equal(layer().querySelector("#qpTitle").textContent, "QUICK PICK · 3 OF 3");
  assert.equal(calls.api.length, 1, "a skipped match is not saved");
  box.quickPickStep(0, 1); box.quickPickStep(1, 1);
  assert.equal(layer().querySelector("[data-qp-save]").textContent, "Save 1-1 · finish");
  await box.saveQuickPick();
  assert.deepEqual(calls.nav, ["picks"], "finished: My Picks");
  assert.equal(layer().hidden, true);
});

test("C7 · Finish later → League, nothing lost; the recovery moment comes first while it is owed", async () => {
  const { box, calls, layer, store } = qp();
  store.set("rec", "amber-score-oracle");             // the join stored the code it issued
  await box.startQuickPick("NEWLG", "Sports Media Prem", "amber-score-oracle");
  box.quickPickStep(0, 1); box.quickPickStep(1, 1);
  await box.saveQuickPick();
  box.finishQuickPick("league");
  assert.deepEqual(calls.recovery, ["amber-score-oracle"]);
  assert.deepEqual(calls.nav, ["league"]);
  assert.equal(layer().hidden, true);
  assert.equal(box.evalIn("quickPick"), null);
  assert.equal(calls.api.length, 1, "the saved pick stands");
  // v1.10 F: "You're in" — the alerts ask follows the recovery code, never before it.
  assert.deepEqual(calls.ask, ["youre-in"]);
});

test("C7 · a save that fails offline says so once, keeps the score, and lets them retry or skip", async () => {
  let fail = true;
  const { box, layer } = qp({ api: async () => { if (fail) throw new TypeError("Load failed"); return { ok: true }; } });
  await box.startQuickPick("NEWLG", "Sports Media Prem", null);
  box.quickPickStep(0, 1); box.quickPickStep(1, 1);
  await box.saveQuickPick();
  assert.equal(layer().querySelector("[role=alert]").textContent, "No connection — this pick isn't saved yet. Try again, or skip it for now.");
  assert.equal(layer().querySelector("#qpTitle").textContent, "QUICK PICK · 1 OF 3", "still on the match");
  assert.equal(layer().querySelector("[data-qp-save]").textContent, "Save 1-1 · next match ›", "score kept");
  fail = false;
  await box.saveQuickPick();
  assert.equal(layer().querySelector("#qpTitle").textContent, "QUICK PICK · 2 OF 3");
  assert.equal(layer().querySelector("[role=alert]"), null);
});

test("C7 · nothing to pick in the new league: straight on to League", async () => {
  const { box, calls } = qp({ picks: Object.fromEntries(FIX.map((f) => [f.id, { p1: 0, p2: 0, savedAt: 1 }])) });
  await box.startQuickPick("NEWLG", "Sports Media Prem", null);
  assert.deepEqual(calls.nav, ["league"]);
});
