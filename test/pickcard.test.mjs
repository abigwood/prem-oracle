// My Picks: what tapping a card opens.
//
// v1.7 mounted the Next card here. Build 41 · 3 (Adam, 2 Dec) replaces it with
// one pick screen that fits an iPhone: the card enlarged, one info line
// (matchweek, venue, weather, calendar), teams and form, the forecast, the pick
// state with Who's in, the steppers and the save. What has not changed is the
// boundary: an editable fixture has not locked, so nobody else's prediction may
// be on it — only WHO has picked, never what.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { load, APP, sourceOf } from "./harness.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const HOUR = 3600000;
const now = Date.now();

const fx = (id, o = {}) => ({
  id, player1: o.h || "Arsenal", player2: o.a || "Coventry City", matchday: 7,
  startAt: new Date(now + (o.hours ?? 30) * HOUR).toISOString(),
  venue: o.venue === null ? undefined : (o.venue || "Emirates Stadium"),
  broadcaster: o.broadcaster ?? "Sky Sports",
  ...(o.result ? { result: o.result, status: "complete" } : {}),
  ...(o.lockAt ? { lockAt: o.lockAt } : {}),
});
const OPEN = fx("f-open");
const LOCKED = fx("f-locked", { hours: 3, lockAt: new Date(now - HOUR).toISOString(), h: "Hull City", a: "Man Utd" });
const SETTLED = fx("f-settled", { hours: -26, result: [2, 1], h: "Brighton", a: "Aston Villa" });

const NAMES = ["picksView", "pickActionSummary", "pickCounts", "launchBranch", "pickRow", "pickRowKickoff", "pickRowMark", "pickRowBody", "pickRowLabel", "pickJustSaved", "pickListState",
  "pickDeadlineLine", "pickEditable", "expandPick", "matchCard", "matchIntelStrip",
  "resultText", "matchOpen", "isSettledCard", "resultState", "RESULT_FIRST_STATES",
  "matchweekLeagueState", "matchweekSlate", "matchweekSlots", "matchweekContext", "matchweekEmpty",
  "matchweekUnavailable", "matchweekLeagueName", "matchweekRowState", "MATCHWEEK_ROW_LINE",
  "finalScore", "isVoidFixture", "isPostponed", "VOID_STATUSES", "closedStatus", "clientLockMs",
  "shortKickoff", "noteMatchweekCountMismatch", "matchweekMismatchLines"];

function cardBox({ picks = {}, fixtures = [OPEN, LOCKED, SETTLED], ids = null, over = {} } = {}) {
  const dom = new JSDOM(`<!doctype html><body><div id="app"></div></body>`);
  const { document } = dom.window;
  const calls = { api: 0, render: 0, fetch: 0 };
  const box = load(NAMES, {
    document,
    fixtures,
    picks,
    activeLeague: "AAA",
    leagueCodes: ["AAA"],
    leagueNames: {},
    leagueStates: {},
    playerName: "Adam",
    expandedPickId: null,
    matchweekCountMismatches: new Map(),
    leagueState: { code: "AAA", name: "Sunday Six", currentPeriod: "7",
      currentSlate: { period: "7", status: "published",
        fixtureIds: (ids || fixtures.map((f) => f.id)), count: (ids || fixtures).length } },
    periodLabel: (p) => `Matchweek ${p}`,
    pulsingStatus: (m) => `<p>${m}</p>`,
    picksDue: () => [],
    periodOfFixture: (fixture) => (fixture?.matchday == null ? null : String(fixture.matchday)),
    currentPeriodKey: () => "3",
    installNotice: () => "",
    slateNotice: () => "",
    hero: () => "",
    preseasonState: () => `<div class="preseason"></div>`,
    inviteCode: "",
    onboardingState: () => "",
    leagueSwitcher: () => "",
    pickShareRow: () => "",
    // Everything the shared card is made of, stubbed once — so what this file
    // proves is that My Picks mounts THE CARD, not what the card is made of.
    calendarLink: (m) => ({ href: `#${m.id}`, download: `${m.id}.ics` }),
    matchTime: (m) => `Sat 12 Sept · 15:00`,
    teamBadge: (n) => `<i class="badge" data-badge="${n}"></i>`,
    weatherIntel: (m) => (m.venue ? { icon: "☀", temp: 18, desc: "Clear", provisional: false } : null),
    probabilityStrip: (m) => `<div class="prob-strip" data-prob="${m.id}"></div>`,
    formGuide: (m) => (m.venue ? `<div class="form-guide" data-form="${m.id}">WWDLW</div>`
      : `<p class="form-guide form-guide-empty">Form guide unavailable.</p>`),
    pickStatus: (m, pick) => `<p class="pick-status">Your pick ${pick.p1}-${pick.p2}</p>`,
    scorePicker: (m, open) => `<div class="score-picker" data-picker="${m.id}" data-open="${!!open}">
      <button type="button" data-score-step="p1,1" aria-label="Increase ${m.player1} score">＋</button>
      <span data-score-value="p1">0</span><span data-score-value="p2">0</span>
      <button type="button" data-lock-score="${m.id}">Save prediction</button></div>`,
    fixtureRevealSection: (m) => `<section class="fixture-reveal" data-reveal="${m.id}">MATES</section>`,
    resultCard: (m) => `<article class="result-card" data-match-card="${m.id}"></article>`,
    pickRevealSection: () => "",
    api: async () => { calls.api += 1; return {}; },
    fetch: async () => { calls.fetch += 1; return {}; },
    render: () => { calls.render += 1; },
    ...over,
  });
  document.getElementById("app").innerHTML = box.picksView();
  return { box, document, calls,
    row: (id) => document.querySelector(`[data-pick-row="${id}"]`),
    body: (id) => document.querySelector(`[data-pick-row="${id}"] .pick-row-body`) };
}

// --- 1 and 2 · the same card as Next --------------------------------------

test("C1 · build 41 · 3: an editable fixture opens the pick screen, top to bottom", () => {
  const app = cardBox();
  app.box.expandPick(OPEN.id);
  const body = app.body(OPEN.id);
  const html = body.innerHTML;
  assert.ok(body.querySelector('[data-pick-detail="f-open"]'), "it is not the pick screen");
  // One info line: matchweek, venue, weather — and the calendar button.
  assert.equal(body.querySelector(".pd-info-line").textContent.replace(/\s+/g, " ").trim(), "Matchweek 7·📍 Emirates Stadium·☀ 18°");
  assert.ok(body.querySelector(".pd-cal[data-calendar-add]"), "no calendar button");
  // Teams with their FULL names, and their form.
  assert.deepEqual([...body.querySelectorAll(".pd-team-name")].map((n) => n.textContent), ["Arsenal", "Coventry City"]);
  assert.ok(body.querySelector(".pd-forecast"), "no forecast");
  // The pick state, the steppers, the save.
  assert.equal(body.querySelector(".pd-lock").textContent.trim(), "Tap + or − to set each score");
  assert.equal(body.querySelectorAll("[data-score-step]").length, 4);
  assert.equal(body.querySelector("[data-lock-score]").textContent, "Lock it in");
  // Apple's own Weather mark and the legal link, because weather shows here.
  assert.ok(body.querySelector('.pd-attribution img[alt="Apple Weather"][src^="icons/weather/Apple_Weather"]'));
  assert.equal(body.querySelector(".pd-legal").getAttribute("href"), "https://weatherkit.apple.com/legal-attribution.html");
  // What item 3 removed.
  for (const gone of ["venue-pill", "weather-pill", "Hidden from your mates", ">Home<", ">Away<", "SAVED", "pick-lock-card"]) {
    assert.ok(!html.includes(gone), `${gone} is back`);
  }
});

test("C2 · one pick screen, and it can never show anybody else's pick", () => {
  assert.equal((APP.match(/^function pickDetailD\(/gm) || []).length, 1, "a second pick screen renderer exists");
  assert.match(sourceOf("pickRowBody"), /if \(editable\) return pickDetailD\(match\);/);
  // The privacy boundary: no mates section, no reveal, no other league's rows.
  for (const banned of ["fixtureRevealSection", "pickRevealSection", "matesCardBody", "reveal", "picksAndPoints"]) {
    assert.ok(!sourceOf("pickDetailD").includes(banned), `the pick screen reaches ${banned}`);
  }
});

// --- 3 · the existing prediction ------------------------------------------

test("C3 · an existing prediction is shown on the pick screen", () => {
  const app = cardBox({ picks: { [OPEN.id]: { p1: 2, p2: 1 } } });
  app.box.expandPick(OPEN.id);
  const body = app.body(OPEN.id);
  assert.deepEqual([...body.querySelectorAll("[data-score-value]")].map((v) => v.textContent), ["2", "1"], "the saved prediction is not on the steppers");
  assert.match(body.querySelector(".pd-lock").textContent, /Your pick is locked in/);
  assert.equal(body.querySelector("[data-lock-score]").textContent, "Update pick");
  // The card above it carries it too: the filled boxes.
  assert.match(app.row(OPEN.id).innerHTML, /<span class="pk-box">2<\/span><span class="pk-dash">–<\/span><span class="pk-box">1<\/span>/);
});

// --- 4 · editing in place --------------------------------------------------

test("C4 · the score controls are live and open, with no navigation", () => {
  const app = cardBox();
  app.box.expandPick(OPEN.id);
  const body = app.body(OPEN.id);
  assert.ok(body.querySelector('[data-score-window="f-open"]'), "the steppers are not wired to the save handler");
  for (const b of body.querySelectorAll("[data-score-step], [data-lock-score]")) assert.equal(b.disabled, false, "a control is disabled");
  // Nothing about expanding navigates or renders globally.
  assert.equal(app.calls.render, 0, "expanding rendered globally");
  assert.equal(app.calls.api, 0);
  const expand = sourceOf("expandPick");
  for (const banned of ["navigateToView", "currentView =", "render(", "scrollIntoView"]) {
    assert.ok(!expand.includes(banned), `expandPick reaches ${banned}`);
  }
  // Build 44 · 18: an opened card is its own screen ("‹ All picks"), so opening
  // one — and only opening — starts it at the top. Nothing else moves the page.
  assert.equal(expand.match(/scrollTo\(/g)?.length || 0, 1);
  assert.match(expand, /if \(wanted\) \{[^}]*scrollTo\(\{ top: 0 \}\)/);
});

test("C4 · a score step edits retained DOM, never the whole page", () => {
  // The stepper writes into the value it finds and returns; the save is the
  // only thing that goes further.
  const handler = APP.slice(APP.indexOf('const step = event.target.closest("[data-score-step]");'));
  const branch = handler.slice(0, handler.indexOf('if (event.target.closest("[data-lock-score]"))'));
  assert.match(branch, /value\.textContent = Math\.max\(0, Math\.min\(9,/);
  assert.ok(!branch.includes("render("), "a score step renders the page");
  assert.ok(!branch.includes("scrollTo"), "a score step moves the scroller");
});

// --- 5 · one at a time -----------------------------------------------------

test("C5 · opening a second card closes the first", () => {
  const app = cardBox({ fixtures: [OPEN, fx("f-open2", { h: "Everton", a: "Fulham" }), LOCKED, SETTLED] });
  app.box.expandPick(OPEN.id);
  assert.ok(app.body(OPEN.id).innerHTML.includes("data-pick-detail"), "the first did not open");
  app.box.expandPick("f-open2");
  assert.equal(app.body(OPEN.id).innerHTML, "", "the first card stayed mounted");
  assert.ok(app.body("f-open2").innerHTML.includes("data-pick-detail"), "the second did not open");
  assert.equal(
    app.document.querySelectorAll("[data-pick-row] .pick-row-body [data-pick-detail]").length, 1,
    "two cards are mounted at once");
  // And the accessible state follows.
  assert.equal(app.row(OPEN.id).querySelector("[data-expand-pick]").getAttribute("aria-expanded"), "false");
  assert.equal(app.row("f-open2").querySelector("[data-expand-pick]").getAttribute("aria-expanded"), "true");
});

// --- 6 · zero requests -----------------------------------------------------

test("C6 · expanding makes no request of any kind", () => {
  const app = cardBox({ picks: { [OPEN.id]: { p1: 1, p2: 1 } } });
  for (const id of [OPEN.id, LOCKED.id, SETTLED.id, OPEN.id]) app.box.expandPick(id);
  assert.equal(app.calls.api, 0, "expanding asked the API something");
  assert.equal(app.calls.fetch, 0, "expanding fetched something");
  assert.equal(app.calls.render, 0, "expanding rendered globally");
  // The card is built from what the app already holds.
  for (const fn of ["pickDetailD", "forecastD", "formDotsD", "picksAndPointsD", "picksAndPointsModel", "pickRowBody"]) {
    const src = sourceOf(fn);
    for (const banned of ["await ", "api(", "fetch("]) {
      assert.ok(!src.includes(banned), `${fn} reaches ${banned}`);
    }
  }
});

// --- 7 · locked and settled ------------------------------------------------

test("C7 · a locked fixture never regains editing controls", () => {
  const app = cardBox({ picks: { [LOCKED.id]: { p1: 3, p2: 0 } } });
  app.box.expandPick(LOCKED.id);
  const body = app.body(LOCKED.id).innerHTML;
  assert.ok(!body.includes("data-picker="), "a locked fixture offered score controls");
  assert.ok(!body.includes("data-lock-score"), "a locked fixture offered a save action");
  assert.match(body, /data-reveal="f-locked"/, "the mates section is what a locked row opens");
  assert.equal(app.box.pickEditable(LOCKED), false);
});

test("C7 · a settled fixture opens the mates' sheet (1.11), never an editor", () => {
  const app = cardBox({ picks: { [SETTLED.id]: { p1: 2, p2: 1 } } });
  app.box.expandPick(SETTLED.id);
  const body = app.body(SETTLED.id).innerHTML;
  assert.ok(!body.includes("data-picker="), "a settled fixture offered score controls");
  // 1.11 (build 47): nothing opens in place; the card's button is the sheet's door.
  assert.equal(body, "");
  assert.equal(app.row(SETTLED.id).querySelector(".pick-row-head").dataset.resultsGame, SETTLED.id);
  // The row still leads with its result, unchanged by this correction.
  assert.match(app.row(SETTLED.id).className, /pick-row-result/);
});

test("C7 · the editable branch is the only one that mounts controls", () => {
  const body = sourceOf("pickRowBody");
  assert.match(body, /if \(editable\) return pickDetailD\(match\);/);
  // Past the lock nothing mounts controls: a played game gets PICKS AND POINTS
  // (build 41 · 2), the other result-first states the read-only result card,
  // everything else the mates section.
  assert.match(body, /if \(matchweekRowState\(match\) === "settled"\) return picksAndPointsD\(match\);/);
  assert.match(body, /if \(isSettledCard\(match\)\) return `\$\{resultCard\(match, null, \{ social: false \}\)\}\$\{fixtureRevealSection\(match\)\}`;/);
  assert.match(body, /return fixtureRevealSection\(match\);/);
  assert.doesNotMatch(sourceOf("picksAndPointsD") + sourceOf("picksAndPointsModel"), /data-score|data-lock-score/);
  // pickEditable is the one gate, shared with the row's own state.
  assert.match(sourceOf("pickRow"), /const editable = pickEditable\(match\);/);
  assert.match(sourceOf("expandPick"), /pickRowBody\(fixture, pickEditable\(fixture\)\)/);
});

// --- 8 · honest fallbacks --------------------------------------------------

test("C8 · missing venue, weather or form leaves the pick screen usable and honest", () => {
  const bare = fx("f-bare", { venue: null, broadcaster: null });
  const app = cardBox({ fixtures: [bare, LOCKED, SETTLED] });
  app.box.expandPick("f-bare");
  const body = app.body("f-bare");
  assert.ok(!body.innerHTML.includes("📍"), "a venue was drawn with no venue");
  // No forecast, so no weather and no Apple attribution.
  assert.equal(body.querySelector(".pd-wx"), null);
  assert.equal(body.querySelector(".pd-attribution"), null);
  // The point of the screen still works.
  assert.ok(body.querySelector('[data-score-window="f-bare"]'), "the prediction became unusable");
  assert.ok(body.querySelector("[data-lock-score]"));
  // An unknown form is one neutral dash, never invented dots (the real helper).
  const b = load(["formDotsD", "validForm", "formClass"], { teamIntel: {} });
  assert.match(b.formDotsD("Nowhere FC"), /form-dot-empty" aria-label="Form unavailable">—</);
});

// --- 9 · league switching --------------------------------------------------

test("C9 · a league switch cannot leave another league's card open", () => {
  assert.match(sourceOf("forgetRevealState"), /expandedPickId = null;/);
  assert.match(sourceOf("setActiveLeague"), /expandedPickId = null;/);
  // And a rebuilt list carries no mounted card until one is asked for.
  const app = cardBox();
  app.box.expandPick(OPEN.id);
  assert.ok(app.body(OPEN.id).innerHTML.includes("data-pick-detail"));
  app.box.evalIn(`expandedPickId = null;`);
  app.document.getElementById("app").innerHTML = app.box.picksView();
  assert.equal(app.document.querySelectorAll(".pick-row-body [data-pick-detail]").length, 0,
    "a card survived into a fresh paint");
});

// --- 10 · accessibility ----------------------------------------------------

test("C10 · the disclosure, the controls and the save action are all named", () => {
  const app = cardBox({ picks: { [OPEN.id]: { p1: 2, p2: 1 } } });
  const head = app.row(OPEN.id).querySelector("[data-expand-pick]");
  assert.equal(head.getAttribute("aria-expanded"), "false");
  assert.equal(head.getAttribute("aria-controls"), `pk-${OPEN.id}`);
  assert.match(head.getAttribute("aria-label"), /^Arsenal against Coventry City, \w{3} \d{1,2} \w{3} \d{2}:\d{2}, your prediction 2-1, editable until kick-off$/);
  assert.equal(app.body(OPEN.id).id, `pk-${OPEN.id}`, "the body is not what aria-controls names");

  app.box.expandPick(OPEN.id);
  assert.equal(head.getAttribute("aria-expanded"), "true", "the expanded state is not announced");
  const body = app.body(OPEN.id).innerHTML;
  assert.match(body, /aria-label="Increase Arsenal score"/, "the stepper is unnamed");
  assert.match(body, /aria-label="Decrease Coventry City score"/, "the stepper is unnamed");
  assert.match(body, />Update pick</, "the save action is unnamed");
  // The row control is a real target.
  const headCss = CSS.slice(CSS.indexOf(".pick-row-head {"), CSS.indexOf("}", CSS.indexOf(".pick-row-head {")));
  // v1.8.1: the compact row is taller than the 44px minimum, never shorter.
  const minHeight = Number((headCss.match(/min-height: (\d+)px/) || [])[1]);
  assert.ok(minHeight >= 44, `the row target is ${minHeight}px`);
});

test("C10 · the card is announced as one region per fixture", () => {
  const app = cardBox();
  app.box.expandPick(OPEN.id);
  const cards = app.document.querySelectorAll(".pick-row-body [data-pick-detail]");
  assert.equal(cards.length, 1, "more than one disclosure holds a pick screen");
  assert.equal(cards[0].dataset.pickDetail, OPEN.id, "the screen is not the one that was tapped");
});
