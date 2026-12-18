// 1.11 (build 47): Results folded into My Picks; three tabs (League · My Picks ·
// Rules). docs/build47_items.md.
//
//   1  the bar is three tabs; the Results route and screen are gone; every old
//      door (?view=results, a stored "results", the Matchday results alert,
//      ?view=scorecard) lands on My Picks, on the right round
//   2  My Picks' cards are 1.10's; a played card's one change is a › after the badge
//   3  a played card opens the mates' sheet (builds 45/46: picks & points, 🎯,
//      "N of M got the result", ⇧ Share); an unplayed card opens its match card
//   4  YOUR WEEK under the lock bar, once a game in the round in view is FT; the
//      League tab's numbers; follows the round and the league
//   6  no "Next results after …" line
//   7  Rules: "tap a played game on My Picks to see everyone's pick"
//
// Booted against the real worker (worker/ is unchanged by this build).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { APP, load } from "./harness.mjs";
import { bootDevice, tapOf, shiftClock } from "./boot_harness.mjs";
import { twoRounds, DEVICE } from "./build47_world.mjs";

const HTML = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const text = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : null);
const strip = (d) => d.doc.querySelector(".yw-strip");
const stripModel = (d) => {
  const el = strip(d);
  return el && {
    pts: el.querySelector(".yw-pts").textContent,
    place: el.querySelector(".yw-gold").textContent,
    cap: el.querySelector(".yw-place .yw-cap").textContent,
    season: el.querySelector(".is-season .yw-white").textContent,
  };
};
const ukDay = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(iso));
async function picksTab(s, storage = DEVICE) {
  const d = await bootDevice(s, { storage });
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  return d;
}
const onTab = (d) => text(d.doc.querySelector(".round-switch-tab.is-on .round-switch-name"));
/** League's row for "you", in the table on screen: [pos, pts]. */
const leagueMine = (d) => {
  const row = d.doc.querySelector(".tr-d.is-you");
  return [row.querySelector(".tr-pos").textContent, row.querySelector(".tr-pts").textContent];
};

// --- 1 · three tabs; the Results route is gone -------------------------------------------

test("1 · the nav bar has League · My Picks · Rules (1.12: after Home) and no Results anywhere in the shell", () => {
  const doc = new JSDOM(HTML).window.document;
  const tabs = [...doc.querySelectorAll(".bottom-nav button")];
  assert.deepEqual(tabs.map((b) => [b.dataset.view, b.textContent.trim()]), [["home", "Home"], ["league", "League"], ["picks", "My Picks"], ["rules", "Rules"]]);
  assert.equal(doc.querySelector('[data-view="results"]'), null);
  // The Results screen, its header pill, its "Next results after …" line and its game cards went with it.
  for (const gone of ["function resultsSliceD(", "function resultsSliceDBody(", "function resultGameD(", "function resultsHeaderPill(",
    "function standingLockLine(", "function resultsView(", "Next results after"]) {
    assert.ok(!APP.includes(gone), `${gone} survived`);
  }
  assert.match(APP, /const views = \{ picks: picksView, league: leagueView, rules: rulesView \};/);
  assert.match(APP, /const TAB_TITLES = \{ league: "My League", picks: "My Picks", rules: "Rules" \};/);
});

test("1 · 'results' — stored, linked or tapped on an old shell — resolves to My Picks", () => {
  const b = load(["normaliseView", "LEGACY_VIEWS", "requestedView"], { location: { search: "" }, URLSearchParams });
  assert.equal(b.normaliseView("results"), "picks");
  assert.equal(b.requestedView("?view=results"), "picks");
  assert.equal(b.requestedView("?view=league"), "league");
  assert.equal(b.normaliseView("schedule"), "picks", "the older ids still resolve");
});

test("1 · ?view=results and a stored 'results' tab open My Picks, never a blank screen", async () => {
  const s = await twoRounds();
  for (const opts of [{ launchUrl: "https://abigwood.github.io/prem-oracle/?view=results" }, { url: "https://abigwood.github.io/prem-oracle/?view=results" }]) {
    const d = await bootDevice(s, { storage: DEVICE, ...opts });
    await d.settle();
    assert.equal(d.activeTab(), "picks", JSON.stringify(opts));
    assert.equal(d.headerTitle(), "My Picks");
    assert.ok(d.doc.querySelector(".pk-list"), "My Picks drew its cards");
    assert.deepEqual(d.errors, []);
    d.close();
  }
  // An old shell's Results button still goes somewhere real.
  const d = await picksTab(s);
  d.run('navigateToView("results")');
  await d.settle();
  assert.equal(d.activeTab(), "picks");
  assert.ok(d.doc.querySelector(".pk-list"));
  d.close();
});

// A fixed clock: Wed 16 Dec 2026 12:00 UK. Round 1's played game kicks off at 09:00 and its
// other game at 14:00 the same day (twoRounds builds both from "now"), whatever hour the suite runs.
// (Run after about 22:00 UK, that second game fell after midnight and this test failed: see the todo below.)
const MIDWEEK_NOON = Date.parse("2026-12-16T12:00:00Z");

test("1 · the Matchday results alert (closed or backgrounded) opens My Picks on that day's round", async () => {
  const restore = shiftClock(MIDWEEK_NOON);
  try { await resultsAlertOpensItsRound(); } finally { restore(); }
});

// The app finds the alert's round by a game on that UK day still to kick off
// (openPicksForResults → openLineupFixtures → matchOpen). After the day's last
// game there is none, so the alert stays on the round already selected. Found
// 18 Dec 2026 while fixing the clock above; an app change for a later release.
test("1 · todo: a results alert finds its round when every game that day has kicked off (the round's other game after midnight)", { todo: "app: openPicksForResults ignores games already kicked off" }, async () => {
  const restore = shiftClock(Date.parse("2026-12-16T23:37:00Z"));
  try { await resultsAlertOpensItsRound(); } finally { restore(); }
});

async function resultsAlertOpensItsRound() {
  const s = await twoRounds();
  const payload = tapOf({ aps: { alert: { title: "Today's results are in", body: "x" } }, po: { v: 2, k: "results", d: ukDay(s.r1[0].startAt) } });
  const closed = await bootDevice(s, { storage: DEVICE, pushTap: payload });
  await closed.settle();
  assert.equal(closed.activeTab(), "picks");
  assert.equal(closed.peek().matchday, null, "no scorecard, no Results");
  assert.ok(closed.doc.querySelector(`[data-pick-row="${s.r1[0].id}"]`), "that day's game is on screen");
  closed.close();
  // Backgrounded, on the OTHER round and another tab: the alert brings it back to the day's round.
  const d = await picksTab(s);
  const first = onTab(d);
  await d.tap(".round-switch-tab:not(.is-on)");
  assert.notEqual(onTab(d), first);
  await d.tap('.bottom-nav button[data-view="rules"]');
  await d.pushWhileRunning(payload);
  await d.settle();
  assert.equal(d.activeTab(), "picks");
  assert.equal(onTab(d), first, "not the round that game belongs to");
  assert.ok(d.doc.querySelector(`[data-pick-row="${s.r1[0].id}"] [data-results-game]`));
  assert.deepEqual(d.errors, []);
  d.close();
}

// --- 2/3 · the cards; played → the mates' sheet; unplayed → the match card ------------------

test("2/3 · a played card: 1.10's card plus a › after the badge; tap → the mates' sheet with ⇧ Share; unplayed → its match card", async () => {
  const s = await twoRounds();
  const d = await picksTab(s);
  const [a, b] = s.r1;
  const played = d.doc.querySelector(`[data-pick-row="${a.id}"]`);
  assert.equal(played.dataset.rowState, "settled");
  assert.ok(played.classList.contains("is-finished"));
  assert.equal(played.querySelector(".pk-foot").textContent, "Full-timeYou 2-1🎯 +5›");
  assert.equal(played.querySelector(".pk-foot .pts-badge").nextElementSibling.className, "pk-chev");
  // Played cards first, in kick-off order, then the rest (1.10's order).
  assert.deepEqual([...d.doc.querySelectorAll("[data-pick-row]")].map((r) => r.dataset.pickRow), [a.id, b.id]);
  await d.tap(`[data-results-game="${a.id}"]`);
  const sheet = d.doc.querySelector(".sheet-d");
  assert.ok(sheet);
  assert.equal(sheet.querySelector(".sheet-d-score").textContent, "2-1");
  // This league's members only (Biggers plays in Family Cup): highest first.
  assert.equal(sheet.querySelector(".sheet-d-sum").textContent, "🎯 1 exact · 2 of 3 got the result");
  assert.deepEqual([...sheet.querySelectorAll(".sheet-d-row")].map((r) => [text(r.querySelector(".sheet-d-name")), r.querySelector(".sheet-d-pick").textContent]),
    [["Taff (you)", "2-1"], ["Kav", "1-0"], ["Duey", "0-2"]]);
  assert.equal(sheet.querySelector("[data-sheet-share]").getAttribute("aria-label"), "Share this result");
  await d.tap(".sheet-d-done");
  // The unplayed card opens its match card, and no sheet.
  const unplayed = d.doc.querySelector(`[data-pick-row="${b.id}"]`);
  assert.equal(unplayed.querySelector("[data-results-game]"), null, "a game still to play is a door to mates' picks");
  assert.equal(unplayed.querySelector(".pk-chev"), null);
  await d.tap(`[data-expand-pick="${b.id}"]`);
  assert.ok(d.doc.querySelector(`[data-pick-row="${b.id}"]`).classList.contains("is-open"));
  assert.equal(d.doc.querySelector(".sheet-d"), null);
  d.close();
});

test("3 · picks stay hidden until kick-off: only a played game opens the sheet, and the sheet only lists revealed picks", async () => {
  const s = await twoRounds();
  const d = await picksTab(s);
  // Force the sheet open on the game still to play: nobody's pick is on it.
  d.run(`resultsSheetId = ${JSON.stringify(s.r1[1].id)}; render()`);
  await d.settle();
  const sheet = d.doc.querySelector(".sheet-d");
  assert.ok(sheet);
  assert.equal(sheet.querySelectorAll(".sheet-d-row").length, 0);
  assert.equal(sheet.querySelector("[data-sheet-share]"), null);
  assert.doesNotMatch(sheet.textContent, /1-1/, "my own unplayed pick leaked into the sheet");
  d.close();
});

// --- 4 · YOUR WEEK ----------------------------------------------------------------------------

test("4 · YOUR WEEK: under the lock bar once a game is FT; gold place as it stands, white season; the League tab's numbers", async () => {
  const s = await twoRounds();
  const d = await picksTab(s);
  const el = strip(d);
  assert.ok(el);
  assert.equal(d.doc.querySelector(".lock-bar-d").nextElementSibling, el, "directly under the lock bar");
  assert.match(text(d.doc.querySelector(".lock-bar-d")), /^Next lock /, "the lock bar is unchanged");
  // Slot rounds say "round", as the rest of the app does; matchweek leagues say "WEEK".
  assert.equal(el.querySelector(".yw-k").textContent, "YOUR ROUND");
  assert.deepEqual(stripModel(d), { pts: "+5 pts", place: "1st", cap: "as it stands ›", season: "1st" });
  assert.equal(el.querySelector(".yw-place").getAttribute("aria-label"), "1st as it stands. Open this round's table");
  // The numbers are the League tab's: tap "as it stands ›" — This round, that round.
  await d.tap(".yw-place[data-open-table='week']");
  await d.settle();
  assert.equal(d.activeTab(), "league");
  assert.equal(d.doc.querySelector(".board-pill.is-on").dataset.board, "week");
  assert.deepEqual(leagueMine(d), ["1", "5"]);
  d.close();
  const e = await picksTab(s);
  await e.tap(".yw-place.is-season");
  await e.settle();
  assert.equal(e.doc.querySelector(".board-pill.is-on").dataset.board, "season");
  assert.equal(leagueMine(e)[0], "1");
  e.close();
});

test("4 · hidden before the round's first full time; the weekend / midweek switch updates it", async () => {
  const s = await twoRounds();
  const d = await picksTab(s);
  assert.ok(strip(d), "round 1 has a full time");
  await d.tap(".round-switch-tab:not(.is-on)");
  assert.equal(strip(d), null, "round 2 has no full time yet");
  assert.ok(d.doc.querySelector(".lock-bar-d"), "its lock bar is still there");
  await d.tap(".round-switch-tab:not(.is-on)");
  assert.deepEqual(stripModel(d), { pts: "+5 pts", place: "1st", cap: "as it stands ›", season: "1st" });
  d.close();
});

test("4 · the league switch updates it: Family Cup, where Biggers matched the exact score, is '=1st' — as League says", async () => {
  const s = await twoRounds();
  const d = await picksTab(s);
  assert.equal(stripModel(d).place, "1st");
  d.run('chooseLeague("BBBBBB")');
  await d.settle();
  assert.equal(d.headerLeague(), "Family Cup");
  assert.deepEqual(stripModel(d), { pts: "+5 pts", place: "=1st", cap: "as it stands ›", season: "=1st" });
  await d.tap(".yw-place[data-open-table='week']");
  await d.settle();
  assert.deepEqual(leagueMine(d), ["=1", "5"]);
  await d.tap('[data-board="season"]');
  assert.equal(leagueMine(d)[0], "=1");
  d.close();
});

test("4 · as it stands: the points share the week (build 48); settled: 'WEEK N COMPLETE · [place] [medal] · Podium ›' (Adam, 4 Dec) — never a pick", () => {
  const b = load(["yourWeekStripD", "escapeHTML"], {
    yourWeekModel: (state, period) => ({ period, pts: 7, settled: period.startsWith("done"), unit: "week", place: "=2nd", season: "5th",
      medal: period === "done-medal" ? "🥈" : "", label: "Week 14" }),
  });
  const live = new JSDOM(b.yourWeekStripD({}, "live", [])).window.document;
  // Build 48: the points are Share my week's door, as it stands.
  assert.equal(live.querySelector("[data-round-complete]"), null);
  assert.equal(live.querySelector("button.yw-me").dataset.shareMyWeek, "live");
  assert.equal(live.querySelector(".yw-me").getAttribute("aria-label"), "Your week, plus 7 points so far. Share my week");
  assert.equal(text(live.querySelector(".yw-strip")), "YOUR WEEK+7 pts =2ndas it stands › 5thseason ›");
  // Build 55: a settled week has no strip at all (medal or not).
  assert.equal(b.yourWeekStripD({}, "done-medal", []), "");
  assert.equal(b.yourWeekStripD({}, "done", []), "");
  // Only places, points and the server's medal: never a pick.
  assert.doesNotMatch(APP.slice(APP.indexOf("function yourWeekModel("), APP.indexOf("function picksSheetD(")), /picks\[/);
  // The medal is the server's award (the podium's and the cabinet's), not a rank guess.
  assert.match(APP, /const award = settled \? \(round\.podium \|\| \[\]\)\.find\(\(entry\) => entry\.uid === me\)\?\.place : null;/);
});

test("4 · the COMPLETE strip's podium has '‹ My Picks'; League's podium link keeps '‹ League'", () => {
  const view = APP.slice(APP.indexOf("function roundCompleteView("), APP.indexOf("function handleSliceDClick("));
  assert.match(view, /const from = typeof podiumFrom !== "undefined" && podiumFrom === "picks" \? "My Picks" : "League";/);
  assert.match(APP, /podiumFrom = complete\.dataset\.podiumFrom === "picks" \? "picks" : "league";/);
  // An alert's Week complete is League's.
  assert.match(APP, /roundCompleteOpen = null;\n    podiumFrom = "league";/);
});

// --- 6/7 · the old line; Rules ------------------------------------------------------------------

test("6/7 · no 'Next results after' line on My Picks; Rules points at My Picks for everyone's pick", async () => {
  const s = await twoRounds();
  const d = await picksTab(s);
  assert.doesNotMatch(text(d.doc.getElementById("app")), /Next results after|settles after the last/);
  await d.tap('.bottom-nav button[data-view="rules"]');
  assert.match(text(d.doc.getElementById("app")), /Picks lock at scheduled kick-off and then reveal to the league: tap a played game on My Picks to see everyone's pick\./);
  assert.doesNotMatch(text(d.doc.getElementById("app")), /Results tab/);
  d.close();
});
