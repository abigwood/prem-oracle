// v1.10 Slice C · 1–4, 9 — the four tabs, their headers, the shared league,
// the My Leagues sheet and the one status pill. Real app.js functions over a
// fixed clock; markup read back through JSDOM.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { load, APP, constOf } from "./harness.mjs";

const HTML = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const plain = (v) => JSON.parse(JSON.stringify(v));
const NOW = Date.parse("2027-02-04T12:00:00Z");
class FakeDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}
const game = (id, startAt, extra = {}) => ({ id, startAt, player1: "Arsenal", player2: "Chelsea", matchday: 23, ...extra });

const NAMES = ["statusPill", "PILL_TONES", "leagueDisplayName", "picksPill", "weekStatusPill", "TAB_TITLES", "tabHeaderModel",
  "tabHeaderHtml", "leagueBadgeColour", "LEAGUE_BADGE_COLOURS", "leagueSheetRow", "leaguesSheetRowsHtml",
  "isSlotKey", "mixedPeriodOf", "slotLabelFor", "openLineupFixtures", "hasCountingPick", "unpickedFor", "openPeriodsFor",
  "otherLeaguesNeedingPicks", "leagueStateFor", "windowKeyFor", "isWindowKey", "comparePeriods", "periodLabel",
  "weekNumberFor", "periodIndex", "windowLabel", "matchOpen", "closedStatus", "isVoidFixture", "isPostponed", "VOID_STATUSES",
  "periodOfFixture", "normaliseView", "LEGACY_VIEWS", "sharedRankByUid", "ordinal", "previousPeriod", "weekWording",
  "roundSettled", "roundIds", "slateIdsOf", "ORDINALS"];

function world({ states, active, picks = {}, fixtures = [], view = "picks", rounds = {}, codes = Object.keys(states) }) {
  return load(NAMES, {
    Date: FakeDate, fixtures, extraFixtures: {}, picks, leagueStates: states, leagueState: states[active] || null,
    leagueCodes: codes, activeLeague: active, currentView: view, matchdayScreen: null,
    leagueNames: Object.fromEntries(Object.values(states).map((s) => [s.code, s.name])),
    isMixedActive: () => !!states[active]?.mixed, periodIndexCache: { source: null, list: [], index: new Map() },
    cachedRoundState: (code, period) => rounds[`${code}:${period}`] || null,
    uid: () => "me", playerName: "Taff",
  });
}

const FIX = [game("pl-a", "2027-02-06T12:30:00Z"), game("pl-b", "2027-02-06T15:00:00Z"), game("pl-c", "2027-02-07T14:00:00Z")];
const table = (n, meAt) => Array.from({ length: n }, (_, i) => ({ uid: i === meAt ? "me" : `u${i}`, nick: `N${i}`, pts: 100 - i }));
const STATES = {
  AAA: { code: "AAA", name: "Sports Media Prem", mixed: false, currentPeriod: "23", lineupFixtureIds: ["pl-a", "pl-b", "pl-c"], table: table(15, 14) },
  BBB: { code: "BBB", name: "Sunday Five-a-side Lads Extremely Long League Name", mixed: false, currentPeriod: "23", lineupFixtureIds: ["pl-a"], table: table(22, 7) },
  CCC: { code: "CCC", name: "Barasti Prem", mixed: false, currentPeriod: "23", lineupFixtureIds: [], table: table(4, 0) },
};

// --- 1 · the tab bar ---------------------------------------------------------------

test("C1 · four tabs (1.12), Home · League · My Picks · Rules, each a labelled button with a line icon", () => {
  const { document } = new JSDOM(HTML).window;
  const nav = document.querySelector("nav.bottom-nav");
  assert.equal(nav.getAttribute("aria-label"), "Main navigation");
  const buttons = [...nav.querySelectorAll("button")];
  assert.deepEqual(buttons.map((b) => [b.dataset.view, b.textContent.trim()]),
    [["home", "Home"], ["league", "League"], ["picks", "My Picks"], ["rules", "Rules"]]);
  for (const b of buttons) assert.equal(b.querySelector("svg").getAttribute("aria-hidden"), "true");
  // 1.11 (build 47): Results folded into My Picks; ?view=results is a legacy id for My Picks.
  assert.match(APP, /const views = \{ picks: picksView, league: leagueView, rules: rulesView \};/);
  assert.match(APP, /return \["picks", "league", "rules"\]\.includes\(view\) \? view : null;/);
  assert.match(APP, /const normaliseView = \(view\) => LEGACY_VIEWS\[view\] \|\| \(view === "results" \? "picks" : view\);/);
});

// --- 2 · the header -----------------------------------------------------------------

test("C2 · every tab's header: title, status pill, the league in green with ⌄, the profile circle", () => {
  const { document } = new JSDOM(HTML).window;
  const header = document.querySelector("header.tab-header");
  assert.equal(header.querySelector(".brand-mark").textContent, "PO");
  assert.ok(header.querySelector("#tabHead"));
  assert.equal(header.querySelector("#profileButton").getAttribute("aria-label"), "Profile");
  const w = world({ states: STATES, active: "AAA", fixtures: FIX, picks: { "pl-a": { p1: 1, p2: 0, savedAt: 1 } } });
  for (const [view, title] of [["league", "My League"], ["picks", "My Picks"], ["rules", "Rules"]]) {
    const html = w.tabHeaderHtml(w.tabHeaderModel(view));
    const head = new JSDOM(`<div>${html}</div>`).window.document;
    assert.equal(head.querySelector(".tab-title").textContent, title);
    const league = head.querySelector("button.tab-league[data-open-leagues]");
    assert.equal(league.querySelector(".tab-league-name").textContent, "Sports Media Prem");
    assert.ok(league.querySelector("svg.tab-league-chev[aria-hidden=true]"), "the ⌄ is drawn, and silent");
    assert.equal(league.getAttribute("aria-haspopup"), "dialog");
  }
  assert.match(CSS, /\.tab-league \{[^}]*color: #14E77C;/, "the league name is green");
  assert.doesNotMatch(CSS.match(/\.tab-league \{[^}]*\}/)[0], /border: [1-9]/, "no outlined pill");
});

test("C2 · the My Picks pill: orange while picks are owed, green when done; spoken by meaning", () => {
  const owed = world({ states: STATES, active: "AAA", fixtures: FIX, picks: { "pl-a": { p1: 1, p2: 0, savedAt: 1 } } });
  assert.deepEqual(plain(owed.tabHeaderModel("picks").pill), { text: "1 OF 3", tone: "act", spoken: "1 of 3 picked, 2 still to pick" });
  const all = world({ states: STATES, active: "AAA", picks: Object.fromEntries(FIX.map((f) => [f.id, { p1: 0, p2: 0, savedAt: 1 }])), fixtures: FIX });
  assert.deepEqual(plain(all.tabHeaderModel("picks").pill), { text: "3 OF 3", tone: "done", spoken: "All 3 picked" });
  const pill = new JSDOM(`<div>${owed.statusPill("1 OF 3", "act", "1 of 3 picked, 2 still to pick")}</div>`).window.document;
  assert.equal(pill.querySelector(".status-pill.is-act [aria-hidden=true]").textContent, "1 OF 3");
  assert.equal(pill.querySelector(".status-pill .sr-only").textContent, "1 of 3 picked, 2 still to pick");
});

test("C2/C9 · League: AS IT STANDS (amber) while a round is in play, 'SETTLED' (green) after (1.11: Results' pill went with its tab)", () => {
  const live = world({ states: { ...STATES, AAA: { ...STATES.AAA, currentMatchdayHasResults: true } }, active: "AAA", fixtures: FIX });
  assert.deepEqual(plain(live.tabHeaderModel("league").pill), { text: "AS IT STANDS", tone: "live", spoken: "Matchweek 23 in progress, as it stands" });
  // Kicked off with no result yet is live too; a round still to start is not.
  const kicked = world({ states: { ...STATES, AAA: { ...STATES.AAA, currentSlate: { lockAt: "2027-02-04T11:00:00Z", locked: false } } }, active: "AAA", fixtures: FIX });
  assert.equal(kicked.tabHeaderModel("league").pill.text, "AS IT STANDS");
  const notYet = world({ states: { ...STATES, AAA: { ...STATES.AAA, currentSlate: { lockAt: "2027-02-06T12:30:00Z", locked: false }, currentMatchdayStatus: "in progress" } },
    active: "AAA", fixtures: FIX, rounds: { "AAA:23": { status: "in progress" } } });
  assert.equal(notYet.tabHeaderModel("league").pill, null, "pending games alone are not 'as it stands'");
  const settled = world({ states: STATES, active: "AAA", fixtures: FIX,
    rounds: { "AAA:22": { complete: true, slate: { fixtureIds: ["pl-x"] }, fixtureIds: ["pl-x"] } } });
  // v1.10 D: the header's short form never truncates; the full label is spoken (and in the body).
  assert.deepEqual(plain(settled.tabHeaderModel("league").pill), { text: "SETTLED", tone: "done", spoken: "Matchweek 22 settled" });
  assert.equal(settled.tabHeaderModel("rules").pill, null, "Rules has no status to state");
});

// --- 3 · the My Leagues sheet ---------------------------------------------------------

test("C3 · My Leagues rows: badge, name, 'Season rank: 15th · 15 players', and the pill", () => {
  const w = world({ states: STATES, active: "AAA", fixtures: FIX, picks: { "pl-a": { p1: 1, p2: 0, savedAt: 1 } } });
  const doc = new JSDOM(`<div>${w.leaguesSheetRowsHtml()}</div>`).window.document;
  const rows = [...doc.querySelectorAll("button.sheet-row[data-choose-league]")];
  assert.deepEqual(rows.map((r) => [
    r.dataset.chooseLeague, r.querySelector(".league-badge").textContent, r.querySelector(".sheet-row-name").textContent,
    r.querySelector(".sheet-row-line").textContent, r.querySelector(".status-pill [aria-hidden]").textContent,
    r.querySelector(".status-pill").classList.contains("is-act") ? "orange" : "green"]), [
    ["AAA", "S", "Sports Media Prem", "Season rank: 15th · 15 players", "2 to pick", "orange"],
    ["BBB", "S", "Sunday Five-a-side Lads Extremely Long League Name", "Season rank: 8th · 22 players", "✓ All picked", "green"],
    ["CCC", "B", "Barasti Prem", "Season rank: 1st · 4 players", "✓ All picked", "green"],
  ]);
  assert.equal(rows[0].getAttribute("aria-pressed"), "true", "the selected league is marked, not by colour alone");
  assert.match(rows[0].textContent, /season rank 15th of 15 players, selected/);
  assert.ok(rows.every((r) => r.querySelector(".league-badge").getAttribute("aria-hidden") === "true"));
  // Long names truncate, never wrap the row out of shape.
  assert.match(CSS, /\.sheet-row-name, \.sheet-row-line \{[^}]*text-overflow: ellipsis;[^}]*white-space: nowrap;/);
  assert.match(CSS, /\.tab-league-name \{[^}]*text-overflow: ellipsis;/);
});

test("C3 · the sheet is a real modal dialog: titled, a Done button, the backdrop closes it", () => {
  const { document } = new JSDOM(HTML).window;
  const sheet = document.querySelector("dialog#leaguesSheet");
  assert.equal(sheet.getAttribute("aria-labelledby"), "leaguesSheetTitle");
  assert.equal(document.getElementById("leaguesSheetTitle").textContent, "My Leagues");
  assert.ok(sheet.querySelector("[data-leagues-close]"));
  assert.match(APP, /getElementById\("leaguesSheet"\)\?\.addEventListener\("click", \(event\) => \{\n  if \(event\.target === event\.currentTarget\) closeLeaguesSheet\(\);/);
});

// --- 3 · one league, every tab, every relaunch ----------------------------------------------

function chooser(start, view) {
  const store = new Map([["prem_oracle_active_league", start]]);
  const calls = [];
  const box = load(["chooseLeague", "normaliseView", "LEGACY_VIEWS"], {
    leagueCodes: ["AAA", "BBB", "CCC"], activeLeague: start, currentView: view, leagueManageOpen: false,
    closeLeaguesSheet: () => calls.push("close"),
    switchLeaguePill: async (code) => { calls.push(`pill:${code}`); box.evalIn(`activeLeague = ${JSON.stringify(code)}`); store.set("prem_oracle_active_league", code); },
    setActiveLeague: (code) => { calls.push(`set:${code}`); box.evalIn(`activeLeague = ${JSON.stringify(code)}`); store.set("prem_oracle_active_league", code); },
    ensurePicksRound: () => calls.push("picks-round"), ensureResultsRounds: async () => calls.push("results-rounds"),
    render: () => calls.push("render"),
  });
  return { box, store, calls };
}

test("C3 · choosing a league sets the ONE shared value — on League and My Picks — and it persists", async () => {
  for (const view of ["league", "picks"]) {
    const { box, store, calls } = chooser("AAA", view);
    assert.equal(await box.chooseLeague("BBB"), true);
    assert.equal(box.evalIn("activeLeague"), "BBB", view);
    assert.equal(store.get("prem_oracle_active_league"), "BBB", `${view}: stored for the next launch`);
    assert.equal(calls[0], "close", "the sheet closes first");
    if (view === "league") assert.ok(calls.includes("pill:BBB"), "League takes its fast in-place switch");
    if (view === "picks") assert.ok(calls.includes("picks-round"));
  }
  const { box } = chooser("AAA", "picks");
  assert.equal(await box.chooseLeague("ZZZ"), false, "a league this device does not play is never selected");
  assert.equal(box.evalIn("activeLeague"), "AAA");
});

test("C3 · relaunch opens on the stored league: the boot reads it before anything else", () => {
  assert.match(APP, /let activeLeague = localStorage\.getItem\(STORAGE\.activeLeague\) \|\| leagueCodes\[0\] \|\| "";/);
  // setActiveLeague is the single writer, and every chooser goes through it.
  assert.match(APP, /if \(activeLeague\) localStorage\.setItem\(STORAGE\.activeLeague, activeLeague\);/);
  const choose = APP.slice(APP.indexOf("async function chooseLeague("), APP.indexOf("\n}\n", APP.indexOf("async function chooseLeague(")));
  assert.match(choose, /setActiveLeague\(code\)/);
  assert.match(choose, /switchLeaguePill\(code\)/);
});

test("C3 · Profile lists the leagues and choosing one sets the shared league", () => {
  const { document } = new JSDOM(HTML).window;
  assert.ok(document.querySelector("#profileDialog #profileLeagues #profileLeaguesList"));
  const handler = APP.slice(APP.indexOf('document.getElementById("profileDialog").addEventListener("click"'));
  assert.match(handler.slice(0, 500), /closest\("\[data-profile-league\]"\)[\s\S]*chooseLeague\(pickLeague\.dataset\.profileLeague\)/);
  const box = load(["renderProfileLeagues", "leagueBadgeColour", "LEAGUE_BADGE_COLOURS", "leagueDisplayName", "leagueStateFor"], {
    leagueCodes: ["AAA", "BBB"], activeLeague: "BBB", leagueStates: STATES, leagueState: null,
    leagueNames: { AAA: "Sports Media Prem", BBB: "Sunday" },
    document: new JSDOM(HTML).window.document,
  });
  box.renderProfileLeagues();
  const rows = [...box.document.querySelectorAll("#profileLeaguesList [data-profile-league]")];
  assert.deepEqual(rows.map((r) => [r.dataset.profileLeague, r.getAttribute("aria-pressed"), r.type]), [["AAA", "false", "button"], ["BBB", "true", "button"]]);
});

// --- 4 · the badge -------------------------------------------------------------------

test("C4 · the header badge: the number of OTHER leagues owed picks, read in words; hidden at 0", () => {
  const fixtures = FIX;
  const states = {
    AAA: { ...STATES.AAA, lineupFixtureIds: ["pl-a"] },
    BBB: { ...STATES.BBB, lineupFixtureIds: ["pl-b"] },
    CCC: { ...STATES.CCC, lineupFixtureIds: ["pl-c"] },
  };
  const two = world({ states, active: "AAA", fixtures });
  const html = two.tabHeaderHtml(two.tabHeaderModel("picks"));
  const doc = new JSDOM(`<div>${html}</div>`).window.document;
  assert.equal(doc.querySelector(".other-badge").textContent, "2");
  assert.equal(doc.querySelector("[data-open-leagues]").getAttribute("aria-label"),
    "Sports Media Prem. Switch league. 2 other leagues need picks");
  const none = world({ states, active: "AAA", fixtures, picks: { "pl-b": { p1: 0, p2: 0, savedAt: 1 }, "pl-c": { p1: 1, p2: 1, savedAt: 1 } } });
  const quiet = new JSDOM(`<div>${none.tabHeaderHtml(none.tabHeaderModel("picks"))}</div>`).window.document;
  assert.equal(quiet.querySelector(".other-badge"), null);
  assert.equal(quiet.querySelector("[data-open-leagues]").getAttribute("aria-label"), "Sports Media Prem. Switch league");
  assert.match(CSS, /\.other-badge \{[^}]*background: #F28C28;/, "orange");
});

// --- 9 · one pill ---------------------------------------------------------------------

test("C9 · one pill, one size and style, three tones — and the match badges use it too", () => {
  const rule = CSS.match(/\.status-pill \{([^}]*)\}/)[1];
  for (const prop of ["padding: 4px 10px", "border-radius: 999px", "font-size: .6875rem", "font-weight: 900"]) assert.ok(rule.includes(prop), prop);
  assert.match(CSS, /\.status-pill\.is-done \{ background: #14E77C; color: #0B3D22; \}/);
  assert.match(CSS, /\.status-pill\.is-act \{ background: #F28C28; color: #2A1200; \}/);
  assert.match(CSS, /\.status-pill\.is-live \{ background: #FFC93C; color: #3D2A00; \}/);
  // FINAL (done) and IN PLAY (in progress) on a match card match the pill.
  assert.match(CSS, /\.result-badge \{ color: #0B3D22; background: #14E77C; \}/);
  assert.match(CSS, /\.result-badge-pending \{ color: #3D2A00; background: #FFC93C; \}/);
  // Contrast (WCAG relative luminance) of each tone's text on its fill ≥ 4.5:1.
  const lum = (hex) => { const c = hex.match(/\w\w/g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  for (const [bg, fg] of [["14E77C", "0B3D22"], ["F28C28", "2A1200"], ["FFC93C", "3D2A00"], ["DDE1E8", "3A4152"]]) {
    const [a, b] = [lum(bg), lum(fg)].sort((x, y) => y - x);
    assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${fg} on ${bg}`);
  }
  // Orange (act) and amber (in progress) differ in lightness, not hue alone.
  assert.ok(Math.abs(lum("F28C28") - lum("FFC93C")) > 0.15);
});
