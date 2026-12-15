// v1.12 — Home and Darts Oracle in the app (darts.js), run in a sandbox with
// app.js's globals stubbed: the launch's sport, the Home cards from /sports,
// set chips from the round, the darts screens, the admin picker's 4 / 6 switch,
// and the IP rule (only "Darts Oracle" and "the Worlds").
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { JSDOM } from "jsdom";

const SRC = readFileSync(new URL("../darts.js", import.meta.url), "utf8");
const HTML = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
// Football's helpers darts reuses, lifted from app.js as they are.
const APP = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const lift = (name) => APP.match(new RegExp(`\\nfunction ${name}\\([\\s\\S]*?\\n}\\n`))[0];
const FOOTBALL = ["movementD", "leagueStatusBarD"].map(lift).join("\n");
const J = (x) => JSON.parse(JSON.stringify(x));

// A frozen clock: Sat 12 Dec 2026, 09:00 UK — the fixtures' second day is "Tonight".
const NOW = Date.parse("2026-12-12T09:00:00Z");
class FrozenDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}
function sandbox({ storage = {}, view = "home", name = "Adam", codes = [], api = async () => ({}), now = null } = {}) {
  const D = now == null ? FrozenDate : class extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };
  const dom = new JSDOM("<!doctype html><body><main id=app></main></body>", { url: "https://abigwood.github.io/prem-oracle/" });
  const store = new Map(Object.entries(storage));
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const calls = [];
  const ctx = {
    window: dom.window, document: dom.window.document, location: dom.window.location, localStorage, URL, Intl, Date: D, Math, JSON, Promise, Set, Map, Number, String, Array, Object, console,
    setInterval: () => 0, setTimeout,
    currentView: view, playerName: name, leagueCodes: codes, launchRouted: false, inviteCopiedAt: 0, API: "https://api.test",
    STORAGE: { recovery: "prem_oracle_recovery", name: "prem_oracle_name" },
    normaliseView: (v) => v, escapeHTML: (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
    uid: () => "me", render: () => {}, flash: () => "", setFlash: () => {}, shareNow: (x) => calls.push(["share", x]), navigateToView: (v) => calls.push(["nav", v]),
    isNativeApp: () => false, WEB_BASE: "https://abigwood.github.io/prem-oracle/",
    api: async (path, body) => { calls.push([body ? "POST" : "GET", path, body]); return api(path, body); },
  };
  vm.createContext(ctx);
  vm.runInContext(`${FOOTBALL}\n${SRC}\n;globalThis.__d = { darts, currentSport, setSport, sportOnLaunch, dartsOwns, sportHomeView, homeHeaderHtml, dartsTabHeaderHtml, dartsView, setChips, dartsRulesView, dartsPickerView, dartsLinkFromUrl, pickTonight, dartsPicksView, dartsLeagueView, dartsMatchView, currentDayView, dartsLockIn, dartsSyncDialog, dartsSheetBody, tennisSoonCard, tennisStartsText, dartsSessionLive, dartsInviteLink, dartsWhosInView, dartsWhosInModel, dartsLiveTables, dartsDeleteLeague, dartsNotificationRoute, openDartsNotification, dartsRefresh, sportHomeView, dartsFlag, playerTextD, dayStrip, dayCardState, onNowId, dartsPlaceStrips, dartsWhosListView, dartsStatusModel, dartsTarget, dartsUsesSteppers, stepCaps, stepValid, stepApply, stepHelp };`, ctx);
  return { d: ctx.__d, ctx, store, calls, dom };
}

test("launch: a remembered sport stands; an existing football player updating opens on Football; a new install on Home", () => {
  assert.equal(sandbox({ storage: { prem_oracle_sport: "darts" } }).d.sportOnLaunch(), "darts");
  const updating = sandbox({ storage: { prem_oracle_uid: "u1", prem_oracle_leagues: '["AAAAAA"]' }, codes: ["AAAAAA"] });
  assert.equal(updating.d.sportOnLaunch(), "football");
  assert.equal(updating.store.get("prem_oracle_sport"), "football");
  const fresh = sandbox({ name: "" });
  assert.equal(fresh.d.sportOnLaunch(), "");
  assert.equal(fresh.store.has("prem_oracle_sport"), false);
});

test("Home: 'Hi <nickname>' / 'Choose your sport', big cards from /sports — tennis hidden unless listed; Football alone when nothing else is on", () => {
  const { d } = sandbox();
  assert.match(d.homeHeaderHtml(), /Hi Adam 👋.*Choose your sport/s);
  // Nothing from the server yet (or /sports is off): Football alone.
  let html = d.sportHomeView();
  assert.deepEqual([...html.matchAll(/data-sport="(\w+)"/g)].map((m) => m[1]), ["football"]);
  d.darts.sports = [
    { id: "football", name: "Football", emoji: "⚽", skin: { header: "#420A42" } },
    { id: "darts", name: "Darts", emoji: "🎯", skin: { header: "#16181D", accent: "#E2231A" } },
  ];
  html = d.sportHomeView();
  assert.deepEqual([...html.matchAll(/data-sport="(\w+)"/g)].map((m) => m[1]), ["football", "darts"]);
  assert.match(html, /--card-bg:#420A42;--card-line:#14E77C/);
  assert.match(html, /--card-bg:#16181D;--card-line:#E2231A/);
  assert.match(html, /🎯<\/span><span class="sport-name">Darts/);
  // A later server can add tennis without an app change.
  d.darts.sports.push({ id: "tennis", name: "Tennis", emoji: "🎾", skin: { header: "#0B2A4A", accent: "#0092D3" } });
  assert.match(d.sportHomeView(), /data-sport="tennis"/);
});

test("the sport owns League / My Picks / Rules only in darts; Home is always its own", () => {
  const { d } = sandbox();
  assert.equal(d.dartsOwns("home"), true);
  for (const v of ["picks", "league", "rules"]) assert.equal(d.dartsOwns(v), false);
  d.setSport("darts");
  for (const v of ["picks", "league", "rules"]) assert.equal(d.dartsOwns(v), true);
  d.setSport("football");
  assert.equal(d.dartsOwns("picks"), false);
});

test("set chips come from the round: first to 3 → six chips, first to 7 (the final) → fourteen", () => {
  const { d } = sandbox();
  const m = (need) => ({ needSets: need, p1: { name: "Luke Littler" }, p2: { name: "Gian van Veen" } });
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(d.setChips(m(3)).map((c) => c.label)), ["Littler 3–0", "Littler 3–1", "Littler 3–2", "van Veen 3–0", "van Veen 3–1", "van Veen 3–2"]);
  assert.deepEqual(plain(d.setChips(m(3)).map((c) => [c.a, c.b])), [[3, 0], [3, 1], [3, 2], [0, 3], [1, 3], [2, 3]]);
  assert.equal(d.setChips(m(7)).length, 14);
  assert.deepEqual(plain(d.setChips(m(4)).at(-1)), { a: 3, b: 4, label: "van Veen 4–3" });
});

const day = (over = {}) => ({
  code: "DDDDDD", event: "worlds", year: 2027, day: 2, dayNumber: 2, date: "2026-12-12", rule: { mode: "all", count: 2, choose: true, min: 1, max: 2 },
  lockUtc: "2099-12-12T12:30:00.000Z", cutOffUtc: "2099-12-12T10:30:00.000Z", locked: false,
  sessions: [{ session: "2026-12-12-A", name: "Afternoon", start: "12:30", label: "AFTERNOON · 12:30", lockUtc: "2099-12-12T12:30:00.000Z", locked: false },
    { session: "2026-12-12-E", name: "Evening", start: "19:00", label: "EVENING · 19:00", lockUtc: "2099-12-12T19:00:00.000Z", locked: false }],
  selection: { matchIds: ["worlds-2027-005", "worlds-2027-009"], source: "admin", version: 1, voided: [] },
  matches: [
    { id: "worlds-2027-005", no: 5, round: 1, needSets: 3, bestOf: 5, session: "2026-12-12-A", sessionName: "Afternoon", sessionStart: "12:30", order: 1, tournamentDay: "2026-12-12", status: "scheduled", p1: { name: "Ian White", seed: null }, p2: { name: "Kam Weng Cheng", seed: null }, locked: false, void: false },
    { id: "worlds-2027-009", no: 9, round: 1, needSets: 3, bestOf: 5, session: "2026-12-12-E", sessionName: "Evening", sessionStart: "19:00", order: 1, tournamentDay: "2026-12-12", status: "scheduled", p1: { name: "Luke Littler", seed: 1 }, p2: { name: "Christian Kist", seed: null }, locked: false, void: false },
  ],
  myPicks: { "worlds-2027-009": { a: 3, b: 1 } }, mates: { "worlds-2027-005": { count: 2 }, "worlds-2027-009": { count: 3 } },
  ...over,
});
function seeded(d, dv = day(), league = { code: "DDDDDD", name: "Oche Club", perDay: 4, isAdmin: false, owner: "o1" }) {
  d.setSport("darts");
  d.darts.me = { leagues: [league], canAddDarts: [], event: { name: "the Worlds" } };
  d.darts.summary.DDDDDD = { days: [{ day: 1, dayNumber: 1, date: "2026-12-11", settled: false, published: true, count: 4, rule: { mode: "all", count: 4 } }, { day: 2, dayNumber: 2, date: "2026-12-12", settled: false, published: true, count: 2, rule: { mode: "all", count: 2 } }], members: [{ uid: "me" }, { uid: "o1" }, { uid: "x" }] };
  d.darts.selDay = 2;
  d.darts.day["DDDDDD:2"] = dv;
}

test("My Picks: session headers, a card per match with its set boxes, the day set notice, 'Pick N more'", () => {
  const { d } = sandbox({ view: "picks" });
  seeded(d);
  const html = d.dartsPicksView();
  assert.match(html, /AFTERNOON · 12:30/);
  assert.match(html, /EVENING · 19:00/);
  assert.ok(html.indexOf("AFTERNOON") < html.indexOf("EVENING"));
  assert.match(html, /Ian White/);
  assert.match(html, /Luke Littler <span class="dk-seed">\[1\]<\/span><\/span><span class="dk-bx">3<\/span>/);
  assert.doesNotMatch(html, /dk-notice|matches are set|Oracle set|Waiting on your admin/);   // 21: no day notice bar
  assert.match(html, /Pick 1 more/);
  assert.match(html, /Picks lock 12:30<span class="dk-strip-extra"> · afternoon session<\/span>/);
  assert.match(d.dartsTabHeaderHtml("picks"), /My Picks.*1 OF 2.*Oche Club/s);
});

test("the opened match: chips from the round, '‹ All picks', mates' count before the lock, 'Back to my picks'", () => {
  const { d } = sandbox({ view: "picks" });
  seeded(d);
  d.darts.matchOpen = "worlds-2027-009";
  const html = d.dartsMatchView();
  assert.match(html, /‹ All picks/);
  assert.match(html, /First to 3 sets<span class="dk-wide"> · Each set first to 3 legs<\/span>/);
  assert.equal((html.match(/data-darts-select=/g) || []).length, 6);
  assert.match(html, /class="dk-chip is-on"[^>]*data-a="3" data-b="1"/);
  assert.match(html, /3 of 3 <span class="dk-wide">mates <\/span>picked/);
  // Football's states: a saved pick is "locked in" and the button offers "Update pick".
  assert.match(html, /🔒<\/span>Your pick is locked in/);
  assert.match(html, /data-darts-lock="worlds-2027-009">Update pick</);
  assert.doesNotMatch(html, /Back to my picks/);
});

test("football's pick flow: a chip only selects; 'Lock it in' saves, returns to My Picks and the card says 'Pick saved'", async () => {
  const { d, calls } = sandbox({ view: "picks", api: async (path) => (path === "/darts/pick" ? { ok: true } : {}) });
  seeded(d);
  const open = (d.currentDayView().matches || []).find((m) => !d.currentDayView().myPicks?.[m.id] && !m.locked);
  d.darts.matchOpen = open.id;
  let html = d.dartsMatchView();
  assert.match(html, /Tap a score to pick it/);
  assert.match(html, new RegExp(`data-darts-lock="${open.id}" disabled>Lock it in<`));
  d.darts.draft = { matchId: open.id, a: 3, b: 0 };            // the chip tap
  html = d.dartsMatchView();
  assert.match(html, /class="dk-chip is-on"[^>]*data-a="3" data-b="0"/);
  assert.match(html, new RegExp(`data-darts-lock="${open.id}">Lock it in<`));
  assert.equal(calls.filter((c) => c[1] === "/darts/pick").length, 0, "selecting saves nothing");
  await d.dartsLockIn(open.id);
  const saved = calls.filter((c) => c[1] === "/darts/pick");
  assert.equal(saved.length, 1);
  assert.deepEqual([saved[0][2].matchId, saved[0][2].a, saved[0][2].b], [open.id, 3, 0]);
  assert.equal(d.darts.matchOpen, null, "back to My Picks");
  assert.match(d.dartsPicksView(), /<span class="pk-saved" role="status" data-pick-saved[^>]*>Pick saved<\/span>/);
});

test("admin: 'Edit Day N's matches · until <cut-off>' under League's status bar before the cut-off (1.12.1 b69 · B: no big red button, on League or My Picks); the picker is football's Set the games — all pre-ticked, 1 to all, a confirmation", () => {
  const { d } = sandbox({ view: "picks" });
  seeded(d, day({ selection: null, canPublish: true }), { code: "DDDDDD", name: "Oche Club", isAdmin: true, owner: "me" });
  const btn = /<button type="button" class="lsb-edit is-darts" data-darts-picker="2" aria-label="Edit Day 2(&#39;|')s matches until (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d"><span aria-hidden="true">✎ Edit Day 2(&#39;|')s matches<span class="lsb-until"> · until (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d<\/span><\/span><\/button>/;
  assert.doesNotMatch(d.dartsPicksView(), /data-darts-picker=|dk-admin-cta/);
  assert.match(d.dartsLeagueView(), btn);
  const ids = day().matches.map((m) => m.id);
  d.darts.picker = { day: 2, selection: new Set(ids), preTicked: ids, loading: false,
    options: { day: 2, dayNumber: 2, date: "2026-12-12", rule: { mode: "all", count: 2, choose: true, min: 1, max: 2 }, cutOffUtc: "2099-12-12T10:30:00.000Z", lockUtc: "2099-12-12T12:30:00.000Z", matches: day().matches, selection: null } };
  let p = d.dartsPickerView();
  assert.match(p, /Set Day 2's matches/);
  assert.doesNotMatch(p, /a day<|data-darts-perday/);
  assert.match(p, /Select 1–2 · 2 selected/);
  assert.match(p, /<button type="button" class="dk-cta" data-darts-set>Publish to league<\/button>/);
  d.darts.picker.confirm = true;
  assert.match(d.dartsPickerView(), /Publish all 2 matches\?.*You can change the matches until the first session.*>Back<.*>Publish</s);
  d.darts.picker.selection = new Set([ids[0]]);
  assert.match(d.dartsPickerView(), /Publish these 1 match\?/);
  d.darts.picker.selection = new Set();
  d.darts.picker.confirm = false;
  assert.match(d.dartsPickerView(), /data-darts-set disabled/);   // nothing ticked: no publish (football's floor of one)
  // Amending a set day: "Update".
  d.darts.picker.options.selection = { matchIds: ids, source: "admin" };
  d.darts.picker.selection = new Set(ids);
  assert.match(d.dartsPickerView(), /Update line-up/);
  // A player (not the admin) waits — never the admin button.
  const { d: d2 } = sandbox({ view: "picks" });
  seeded(d2, day({ selection: null }));
  assert.doesNotMatch(d2.dartsPicksView(), /Set Day 2's matches/);
  assert.doesNotMatch(d2.dartsPicksView(), /Waiting on your admin|dk-notice/);
  // 21: once set, the admin keeps the button until the cut-off — then it goes.
  const { d: d3 } = sandbox({ view: "picks" });
  seeded(d3, day({ canSwap: true }), { code: "DDDDDD", name: "Oche Club", isAdmin: true, owner: "me" });
  assert.match(d3.dartsLeagueView(), btn);
  const { d: d4 } = sandbox({ view: "picks" });
  seeded(d4, day({ canSwap: false, canPublish: false }), { code: "DDDDDD", name: "Oche Club", isAdmin: true, owner: "me" });   // the server: past the cut-off
  assert.doesNotMatch(d4.dartsPicksView(), /data-darts-picker=/);
  assert.doesNotMatch(d4.dartsLeagueView(), /data-darts-picker=|lsb-edit/);
});

test("21 · no day notice bar for anyone: not 'Oracle set', not 'matches are set', not 'Waiting on your admin'; the day tab status stays", () => {
  for (const [source, isAdmin] of [["auto", false], ["admin", false], ["admin", true], [null, false], [null, true]]) {
    const { d } = sandbox({ view: "picks" });
    seeded(d, day({ selection: source ? { matchIds: ["worlds-2027-005", "worlds-2027-009"], source, version: 1, voided: [] } : null }), { code: "DDDDDD", name: "Oche Club", isAdmin, owner: isAdmin ? "me" : "o1" });
    for (const html of [d.dartsPicksView(), d.dartsLeagueView()]) assert.doesNotMatch(html, /dk-notice|Oracle set|matches are set|Waiting on your admin|weren't set/, `${source} ${isAdmin}`);
    // 1.12.2 · A1: the day cards say how many ("All 2 matches").
    assert.match(d.dartsPicksView(), /<span class="dk-dno">DAY 2<\/span><b>Sat 12 Dec<\/b><span class="dk-dstate">All 2 matches<\/span>/);
  }
});

test("League: Day N · Tournament · Podiums · Share, 'Day N is live ›', and the football invite row", () => {
  const { d } = sandbox({ view: "league" });
  seeded(d);
  d.darts.table["DDDDDD:latest"] = { tournament: { rows: [{ uid: "o1", nick: "Biggers", total: 12, place: 1, placeLabel: "1", move: "up", moveBy: 1 }, { uid: "me", nick: "Adam", total: 7, place: 2, placeLabel: "2", move: "down", moveBy: -1 }] } };
  d.darts.tableTab = "tournament";
  const html = d.dartsLeagueView();
  assert.match(html, /data-darts-tab="tonight"[^>]*>Day<.*>Tournament<.*>Podiums<.*⇧<span class="dk-share-word"> Share<\/span>/s);   // build 73: the pill is "Day"
  // v1.12.1 build 69 · B: football's League status bar, darts' red — 1 of 2 picked, so "Make your picks ›".
  assert.match(html, /<button type="button" class="lsb is-darts lsb-picks" data-darts-live="2"><span class="lsb-main">Make your picks ›<\/span><span class="lsb-sub">Day 2 · 1 of 2 picked<\/span><\/button>/);
  assert.ok(html.indexOf("dk-strip") < html.indexOf("lsb-wrap") && html.indexOf("lsb-wrap") < html.indexOf("dk-board"), "under the lock bar, over the table");
  assert.match(html, /Biggers.*▲1.*12/s);
  assert.match(html, /Adam \(you\).*▼1/s);
  assert.match(html, /<span class="invite-word">Invite · <\/span><b>DDDDDD<\/b>/);
  assert.match(html, /data-invite-copy="DDDDDD"/);
  assert.match(html, /＋ New<\/button>/);
});

test("Rules: per-session locks, sets to win per round, and the credit 'Draw & results: Wikipedia (CC BY-SA)'", () => {
  const { d } = sandbox({ view: "rules" });
  const html = d.dartsRulesView();
  assert.match(html, /Picks lock when each session starts/);
  assert.match(html, /Rounds 1–2: 3 · Rounds 3–4: 4 · Quarter-finals: 5 · Semi-finals: 6 · Final: 7/);
  assert.match(html, /Draw &amp; results: <a href="https:\/\/www\.wikipedia\.org"[^>]*>Wikipedia \(CC BY-SA\)<\/a>/);
});

test("IP: the app says only 'Darts Oracle' and 'the Worlds' — no organiser, sponsor, venue or its nickname anywhere in the darts code or shell", () => {
  for (const text of [SRC, HTML]) {
    for (const banned of [/\bPDC\b/, /Professional Darts/i, /Paddy Power/i, /Alexandra Palace/i, /Ally Pally/i, /World Darts Championship/i]) {
      assert.doesNotMatch(text, banned, String(banned));
    }
  }
  assert.match(SRC, /Darts Oracle/);
  assert.match(SRC, /the Worlds/);
});

test("links: ?darts=CODE is a darts invite; the Home tab is first in the bar; darts.js loads before app.js", () => {
  const { d } = sandbox();
  assert.equal(d.dartsLinkFromUrl("https://abigwood.github.io/prem-oracle/?darts=abc123"), "ABC123");
  assert.equal(d.dartsLinkFromUrl("https://abigwood.github.io/prem-oracle/?league=AAAAAA"), "");
  assert.ok(HTML.indexOf('src="darts.js') < HTML.indexOf('src="app.js'));
  const nav = HTML.slice(HTML.indexOf('<nav class="bottom-nav"'), HTML.indexOf("</nav>"));
  assert.ok(nav.indexOf('data-view="home"') < nav.indexOf('data-view="league"'));
  assert.match(CSS, /body\.sport-darts \.tab-header \{ background: #16181D; border-bottom-color: #E2231A; \}/);
});

test("Tonight is today's play while it is still to settle, else the next day with play", () => {
  const { d } = sandbox();
  const days = [{ day: 1, date: "2000-01-01", settled: true }, { day: 2, date: "2099-01-01", settled: false }, { day: 3, date: "2099-01-02", settled: false }];
  assert.equal(d.pickTonight(days), 2);
  assert.equal(d.pickTonight([{ day: 1, date: "2000-01-01", settled: true }]), 1);
});

test("darts.js and app.js share one global scope: no top-level name may be declared in both", () => {
  const APP = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  const names = (src) => new Set([...src.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1] || m[2]));
  const app = names(APP);
  const clash = [...names(SRC)].filter((n) => app.has(n));
  assert.deepEqual(clash, [], `declared in both: ${clash.join(", ")}`);
});

test("day numbers: tabs 'DAY N' over 'Fri 11 Dec' over the state; the lock bar names a day that isn't today; DAY N strip; table 'Day N · Sat 12 Dec'; podiums 'Day N podium'", () => {
  const { d } = sandbox({ view: "picks", now: Date.parse("2026-12-10T09:00:00Z") });
  seeded(d);
  d.darts.selDay = 2;
  const html = d.dartsPicksView();
  assert.match(html, /<span class="dk-dno">DAY 1<\/span><b>Fri 11 Dec<\/b><span class="dk-dstate">All 4 matches<\/span>/);   // 1.12.2 · A1
  assert.match(html, /<span class="dk-dno">DAY 2<\/span><b>Sat 12 Dec<\/b><span class="dk-dstate">All 2 matches<\/span>/);
  assert.match(html, /Picks lock Sat 12:30/);
  assert.match(html, /YOUR DAY 2<\/span><span>starts Sat</);
  d.darts.summary.DDDDDD.days[1] = { ...d.darts.summary.DDDDDD.days[1], published: false };
  assert.match(d.dartsPicksView(), /DAY 2<\/span><b>Sat 12 Dec<\/b><span class="dk-dstate">Not set yet<\/span>/);
  d.darts.tableTab = "tonight";
  // 22: League is on the CURRENT day (Day 1, Thu 10 Dec) even though My Picks was browsed to Day 2.
  d.darts.day["DDDDDD:1"] = day({ day: 1, dayNumber: 1, date: "2026-12-11" });
  const league = d.dartsLeagueView();
  assert.match(league, /data-darts-tab="tonight"[^>]*>Day</);   // build 73: "Day" — the row under it names Day 1
  // 1.12.2 · A1: the compact day row — only Day 1 (the current day), selected; no later day.
  assert.match(league, /data-darts-lday="1" data-dstrip-anchor aria-label="Day 1, Fri 11 Dec/);
  assert.doesNotMatch(league, /data-darts-lday="2"/);
  assert.match(league, /<span class="lsb-sub">Day 1 · 1 of 2 picked<\/span>/);   // v1.12.1 b69 · B
  assert.doesNotMatch(league, /Day 2 is live|Picks lock Sat/);
  // Days of play: the server's dayNumber, not the calendar (25 Dec is not a day).
  d.darts.summary.DDDDDD.days = [{ day: 17, dayNumber: 14, date: "2026-12-27", settled: true, published: true }];
  d.darts.table["DDDDDD:17"] = { podium: [{ place: 1, nick: "Adam", points: 9 }] };
  d.darts.tableTab = "podiums";
  assert.match(d.dartsLeagueView(), /DAY 14 PODIUM · SUN 27 DEC/);
  // A provisional day has no podium yet.
  d.darts.summary.DDDDDD.days[0].provisional = true;
  assert.doesNotMatch(d.dartsLeagueView(), /PODIUM ·/);
});

test("League before any result lists every member on 0, all equal; football's invite chip; '＋ New league' in darts black; cards say '2nd', not 'Match 2'", () => {
  const { d } = sandbox({ view: "league" });
  seeded(d);
  d.darts.table = {};
  d.darts.summary.DDDDDD.members = [{ uid: "me", nick: "Adam" }, { uid: "o1", nick: "Biggers" }, { uid: "x", nick: "Kav" }];
  d.darts.tableTab = "tonight";
  let html = d.dartsLeagueView();
  assert.equal((html.match(/class="dk-trow/g) || []).length, 3);
  assert.equal((html.match(/<span class="dk-tpos">=1<\/span>/g) || []).length, 3);
  // 1.12.1 b70: the 0 rows say it — no note under them (Day N or Tournament).
  assert.doesNotMatch(html, /starts at 0 for everyone|fills in as the matches finish|dk-empty/);
  d.darts.tableTab = "tournament";
  html = d.dartsLeagueView();
  assert.equal((html.match(/class="dk-trow/g) || []).length, 3);
  assert.doesNotMatch(html, /Everyone starts at 0|dk-empty/, "1.12.1 b70: no note under the Tournament's 0 rows");
  // Podiums with none yet: no rows to show, so its one line stays.
  d.darts.tableTab = "podiums";
  assert.match(d.dartsLeagueView(), /<p class="dk-empty">The first podium appears when the first day settles\.<\/p>/);
  d.darts.tableTab = "tournament";
  assert.match(html, /class="invite-pill-d" data-darts-invite/);
  assert.doesNotMatch(html, /dk-invite/);
  assert.match(html, /class="ghost-pill foot-pill dk-ghost" data-darts-sheet="create"/);
  const card = d.dartsPicksView();
  assert.doesNotMatch(card, /Match \d/);
});

test("head to head and Oracle forecast: in football's MatchCard order, and hidden without whole data", () => {
  const { d } = sandbox({ view: "picks" });
  seeded(d);
  const view = d.currentDayView();
  const m = view.matches.find((x) => x.p1?.name === "Luke Littler");
  d.darts.matchOpen = m.id;
  assert.doesNotMatch(d.dartsMatchView(), /HEAD TO HEAD|ORACLE FORECAST/);   // nothing from the server: hidden
  m.h2h = { meetings: 7, p1Wins: 5, p2Wins: 2 };
  m.forecast = { p1Pct: 71, p2Pct: 29, likely: { a: 3, b: 1 } };
  const html = d.dartsMatchView();
  assert.match(html, /Littler leads 5–2/);
  // Side by side: "Luke Littler 5" left, "2 Christian Kist" right; the leader's count red (is-top); the bar under it.
  assert.match(html, /<span class="dk-h2h-side"><span class="dk-h2h-name">Luke Littler<\/span><span class="dk-h2h-n is-top">5<\/span><\/span><span class="dk-h2h-side is-r"><span class="dk-h2h-n">2<\/span><span class="dk-h2h-name">Christian Kist<\/span>/);
  assert.ok(html.indexOf("dk-h2h-row") < html.indexOf('<div class="dk-bar"'), "names line, then the bar");
  assert.ok(html.indexOf("dk-fc-row") < html.lastIndexOf('<div class="dk-bar"'), "forecast: names and percentages, then the bar");
  assert.match(html, /<span class="is-top">Littler 71%<\/span><span class="dk-fc-likely">Most likely: Littler 3–1<\/span><span>Kist 29%/);
  const at = (re) => html.search(re);
  assert.ok(at(/dk-mhead/) < at(/HEAD TO HEAD/) && at(/HEAD TO HEAD/) < at(/ORACLE FORECAST/) && at(/ORACLE FORECAST/) < at(/dk-tapline/)
    && at(/dk-tapline/) < at(/dk-chips/) && at(/dk-chips/) < at(/data-darts-lock/), "match card → h2h → forecast → chips → Lock it in");
  m.forecast.basis = "Based on averages this week";
  assert.match(d.dartsMatchView(), /<p class="dk-fc-basis"><span class="dk-narrow">Most likely: Littler 3–1 · <\/span>Based on averages this week<\/p>/);
  m.h2h = { meetings: 4, p1Wins: 2, p2Wins: 2 };
  const level = d.dartsMatchView();
  assert.match(level, /Level 2–2/);
  assert.doesNotMatch(level.slice(level.indexOf("dk-h2h"), level.indexOf("ORACLE")), /is-top|is-a/);   // level: both halves grey
  m.h2h = { meetings: 0 };
  const first = d.dartsMatchView();
  assert.match(first, /First meeting/);
  assert.doesNotMatch(first.slice(first.indexOf("dk-h2h"), first.indexOf("ORACLE")), /dk-bar|dk-h2h-n/);
  m.h2h = { meetings: 3, p1Wins: "x" };
  m.forecast = { p1Pct: 140 };
  assert.doesNotMatch(d.dartsMatchView(), /HEAD TO HEAD|ORACLE FORECAST/);   // malformed: hidden
});

test("no matches-a-day anywhere: not in the picker, the create or add sheets, or the league rows; '1 mate' singular", () => {
  const { d } = sandbox({ view: "picks" });
  seeded(d, day({ selection: null }), { code: "DDDDDD", name: "Oche Club", perDay: 8, isAdmin: true, owner: "me" });
  d.darts.picker = { day: 2, selection: new Set(), preTicked: [], loading: false, options: null };
  assert.doesNotMatch(d.dartsPickerView(), /a day<|perday/i);
  for (const k of ["create", "add", "leagues"]) assert.doesNotMatch(d.dartsSheetBody(k), /a day<|perday|Matches a day/i, k);
  d.darts.me.canAddDarts = [{ code: "F1", name: "Sunday Five", members: 1 }];
  assert.match(d.dartsSheetBody("leagues"), /1 mate</);
  assert.match(d.dartsRulesView(), /every match/i);
  assert.doesNotMatch(d.dartsRulesView(), /4, 6 or 8|top seeds/);
});

test("Tennis (1.12 placeholder): the card opens ONE 'soon' screen on Home — countdown, three lines, Back to Home; no league, join, pick or notify; the sport is untouched", () => {
  const OZ = { id: "tennis", name: "Tennis", emoji: "🎾", title: "Tennis Oracle",
    event: { event: "oz", year: 2027, name: "Oz", app: "Tennis Oracle", first: "2027-01-17", last: "2027-01-31", phase: "soon" },
    skin: { header: "#0B2A4A", accent: "#0092D3", underline: "#5BC2E7" } };
  const tap = (s, sel) => { const doc = s.dom.window.document; const b = doc.createElement("button"); b.setAttribute(...sel); doc.body.appendChild(b); b.click(); b.remove(); };
  // An older server lists no tennis card (or a tennis card that isn't a placeholder): nothing to open.
  const old = sandbox({ storage: { prem_oracle_sport: "football" } });
  old.d.darts.sports = [{ id: "football", name: "Football" }, { id: "tennis", name: "Tennis", emoji: "🎾" }];
  assert.equal(old.d.tennisSoonCard(), null);
  tap(old, ["data-sport", "tennis"]);
  assert.equal(old.d.darts.tennisOpen, false);
  assert.equal(old.store.get("prem_oracle_sport"), "football");

  const s = sandbox({ storage: { prem_oracle_sport: "football" } });
  s.d.darts.sports = [{ id: "football", name: "Football" }, { id: "darts", name: "Darts" }, OZ];
  assert.deepEqual([...s.d.sportHomeView().matchAll(/data-sport="(\w+)"/g)].map((m) => m[1]), ["football", "darts", "tennis"]);
  tap(s, ["data-sport", "tennis"]);
  assert.equal(s.d.darts.tennisOpen, true);
  assert.equal(s.store.get("prem_oracle_sport"), "football");   // football's first-open behaviour is untouched
  assert.deepEqual(s.calls.filter((c) => c[0] === "nav"), []);
  const page = s.d.sportHomeView(), head = s.d.homeHeaderHtml();
  assert.match(head, /Tennis Oracle · Oz/);
  assert.match(page, /Starts in 36 days/);                       // Sat 12 Dec 2026 → Sun 17 Jan 2027
  assert.match(page, /17 – 31 Jan/);
  assert.match(page, /Pick the score in sets for 6 matches a day/);
  assert.match(page, /5 for the exact score, 2 for the winner/);
  assert.match(page, /Play with your football mates/);
  assert.match(page, /data-tennis-back[^>]*>Back to Home</);
  assert.doesNotMatch(page, /data-darts-|data-sport=|Notify|Remind|Join|Create|league code/i);
  for (const banned of ["Australian", "Melbourne", "Rod Laver", "Grand Slam"]) assert.ok(!(page + head).includes(banned), banned);
  // The countdown's last days (UK date).
  assert.equal(s.d.tennisStartsText("2027-01-17", "2027-01-16"), "Starts tomorrow");
  assert.equal(s.d.tennisStartsText("2027-01-17", "2027-01-17"), "Starts today");
  assert.equal(s.d.tennisStartsText("2027-01-17", "2027-01-15"), "Starts in 2 days");
  // Back to Home, and the Home tab, both return to the cards.
  tap(s, ["data-tennis-back", ""]);
  assert.equal(s.d.darts.tennisOpen, false);
  assert.match(s.d.sportHomeView(), /data-sport="tennis"/);
  tap(s, ["data-sport", "tennis"]);
  tap(s, ["data-view", "home"]);
  assert.equal(s.d.darts.tennisOpen, false);
  // The card vanishing (a later /sports) falls back to the cards.
  s.d.darts.tennisOpen = true;
  s.d.darts.sports = [{ id: "football", name: "Football" }];
  assert.match(s.d.sportHomeView(), /data-sport="football"/);
  assert.match(s.d.homeHeaderHtml(), /Choose your sport/);
});

test("19 · a provisional result: a small grey 'provisional' tag on the card's result and on the match page, gone once final; a live session refetches every minute", () => {
  const { d } = sandbox({ view: "picks" });
  const locked = { locked: true, sessions: day().sessions.map((s) => ({ ...s, locked: true })) };
  const m5 = { ...day().matches[0], status: "final", s1: 3, s2: 1, winner: 1, provisional: true, locked: true };
  seeded(d, day({ ...locked, matches: [m5, { ...day().matches[1], locked: true }], myPicks: { [m5.id]: { a: 3, b: 1, points: 5, exact: true } } }));
  let html = d.dartsPicksView();
  // 1.12.2 · A3: the real score in the boxes, and "provisional" on the card's verdict line.
  assert.match(html, /<span class="dk-rtag">RESULT<\/span>.*<span class="dk-bx">3<\/span>.*<span class="dk-bx">1<\/span>.*<span class="dk-verdict">You 3–1 · exact score <span class="dk-prov">provisional<\/span>/s);
  d.darts.matchOpen = m5.id;
  assert.match(d.dartsMatchView(), /Result: Ian White 3–1 Kam Weng Cheng <span class="dk-prov">provisional<\/span>/);
  assert.equal(d.dartsSessionLive(), true);
  d.darts.matchOpen = null;
  delete m5.provisional;
  html = d.dartsPicksView();
  assert.doesNotMatch(html, /dk-prov/);
  d.darts.matchOpen = m5.id;
  assert.match(d.dartsMatchView(), /Final: Ian White 3–1/);
  // Nothing locked yet: no live session.
  const { d: d2 } = sandbox({ view: "picks" });
  seeded(d2);
  assert.equal(d2.dartsSessionLive(), false);
});

test("22 · League's Day table: football's ‹ Day N · date › stepper over the days of play — back to a finished day (its final table, movement, 🏆 Day N podium ›), forward no further than the current day; Tournament has none", () => {
  const { d, ctx } = sandbox({ view: "league", now: Date.parse("2026-12-13T09:00:00Z") });
  seeded(d);
  d.darts.summary.DDDDDD.days = [
    { day: 1, dayNumber: 1, date: "2026-12-11", settled: true, published: true },
    { day: 2, dayNumber: 2, date: "2026-12-12", settled: true, published: true },
    { day: 3, dayNumber: 3, date: "2026-12-13", settled: false, published: true },
  ];
  d.darts.summary.DDDDDD.members = [{ uid: "me", nick: "Adam" }, { uid: "o1", nick: "Biggers" }];
  d.darts.selDay = 3;
  d.darts.day["DDDDDD:3"] = day({ day: 3, dayNumber: 3, date: "2026-12-13" });
  d.darts.tableTab = "tonight";
  let html = d.dartsLeagueView();
  // 1.12.2 · A1: the compact day row, Day 3 (today) selected, Days 1–2 behind it.
  assert.match(html, /data-darts-lday="3" data-dstrip-anchor/);
  assert.match(html, /data-darts-lday="1"[^>]*>.*data-darts-lday="2"[^>]*>/s);
  // Back one: Day 2, settled — final table with movement and the podium link.
  d.darts.leagueDay = 2;
  d.darts.table["DDDDDD:2"] = { settled: true, today: { rows: [{ uid: "o1", nick: "Biggers", points: 7, placeLabel: "1" }, { uid: "me", nick: "Adam", points: 5, placeLabel: "2" }] } };
  d.darts.day["DDDDDD:2"] = day({ day: 2, dayNumber: 2, date: "2026-12-12",
    sessions: [{ session: "A", locked: true }, { session: "E", locked: true }],
    matches: [{ id: "a", session: "A", status: "final" }, { id: "e", session: "E", status: "final" }],
    myPicks: { a: { points: 5 }, e: { points: 0 } }, mates: { a: [{ uid: "o1", points: 2 }], e: [{ uid: "o1", points: 5 }] } });
  html = d.dartsLeagueView();
  assert.match(html, /class="dk-dcard is-settled is-on" data-darts-lday="2" data-dstrip-anchor aria-label="Day 2, Sat 12 Dec, Settled"/);
  assert.match(html, /data-darts-lday="3"/);
  assert.match(html, /Biggers.*▲1.*7/s);      // overtook Adam in the evening session
  assert.match(html, /Adam \(you\).*▼1.*5/s);
  assert.match(html, /🏆 Day 2 podium ›/);
  // Tournament: no stepper.
  d.darts.tableTab = "tournament";
  assert.doesNotMatch(d.dartsLeagueView(), /round-nav-d|dk-dstrip/);
});

test("1.12.1 · 1 — Day N and Tournament ▲▼ after every settled match (a provisional result counts), against the standings before that match; football's arrows", () => {
  const { d } = sandbox({ view: "league", now: Date.parse("2026-12-13T15:00:00Z") });
  seeded(d);
  d.darts.summary.DDDDDD.days = [
    { day: 2, dayNumber: 2, date: "2026-12-12", settled: true, published: true },
    { day: 3, dayNumber: 3, date: "2026-12-13", settled: false, published: true },
  ];
  d.darts.summary.DDDDDD.members = [{ uid: "me", nick: "Adam" }, { uid: "o1", nick: "Biggers" }, { uid: "o2", nick: "Kav" }];
  d.darts.selDay = 3;
  // After Day 2: Kav 10, Adam 8, Biggers 4.
  d.darts.table["DDDDDD:latest"] = { day: 2, today: { rows: [] }, tournament: { throughDay: 2, rows: [{ uid: "o2", nick: "Kav", total: 10 }, { uid: "me", nick: "Adam", total: 8 }, { uid: "o1", nick: "Biggers", total: 4 }] } };
  const sessions = [{ session: "A", locked: true }, { session: "E", locked: false }];
  const m = (id, order, status, extra = {}) => ({ id, session: "A", order, status, ...extra });
  // Day 3, two of four afternoon matches done: the first final, the second provisional.
  d.darts.day["DDDDDD:3"] = day({ day: 3, dayNumber: 3, date: "2026-12-13", sessions,
    matches: [m("a1", 1, "final"), m("a2", 2, "final", { provisional: true }), m("a3", 3, "live"), m("a4", 4, "scheduled", { locked: true })],
    myPicks: { a1: { points: 2 }, a2: { points: 0 } },
    mates: { a1: [{ uid: "o1", points: 5 }, { uid: "o2", points: 0 }], a2: [{ uid: "o1", points: 5 }, { uid: "o2", points: 0 }], a3: [], a4: [] } });
  const live = d.dartsLiveTables("DDDDDD", d.darts.day["DDDDDD:3"]);
  // Day: before a2 Biggers 5, Adam 2, Kav 0 → after a2 Biggers 10, Adam 2, Kav 0: no change of place.
  assert.deepEqual(J(live.day.map((r) => [r.nick, r.points, r.placeLabel, r.move])), [["Biggers", 10, "1", "same"], ["Adam", 2, "2", "same"], ["Kav", 0, "3", "same"]]);
  // Tournament: before a2 Kav 10, Adam 10 (=1), Biggers 9 → after Biggers 14 ▲2, Adam 10, Kav 10.
  assert.deepEqual(J(live.tour.map((r) => [r.nick, r.total, r.placeLabel, r.move, r.moveBy])), [["Biggers", 14, "1", "up", 2], ["Adam", 10, "=2", "down", -1], ["Kav", 10, "=2", "down", -1]]);
  assert.equal(live.provisional, true);
  d.darts.tableTab = "tonight";
  let html = d.dartsLeagueView();
  assert.match(html, /data-darts-lday="3" data-dstrip-anchor.*<span class="dk-prov dk-strip-prov">provisional<\/span>/s);
  assert.match(html, /Biggers.*mv-same.*10/s);
  d.darts.tableTab = "tournament";
  html = d.dartsLeagueView();
  assert.match(html, /Biggers<\/span><span class="dk-tmove"><span class="mv-d mv-up" aria-label="up 2 places">▲2<\/span>/);
  assert.match(html, /Kav<\/span><span class="dk-tmove"><span class="mv-d mv-down" aria-label="down 1 place">▼1<\/span>/);
  // Nothing settled yet today: no live table (the server's, as before).
  d.darts.day["DDDDDD:3"].matches.forEach((x) => { x.status = "scheduled"; });
  assert.equal(d.dartsLiveTables("DDDDDD", d.darts.day["DDDDDD:3"]), null);
  // A walkover alone moves nobody.
  d.darts.day["DDDDDD:3"].matches[0].status = "walkover";
  assert.equal(d.dartsLiveTables("DDDDDD", d.darts.day["DDDDDD:3"]).moved, false);
});

test("1.12.1 · 3/4 — darts ⚙ Manage: Manage leagues with League settings expanded (code, Invite mates, Change my name; Delete league for the admin only); the confirm sheet; delete and rename call the engine", async () => {
  const calls = [];
  const { d, ctx } = sandbox({ view: "league", api: async (path, body) => { calls.push([path, body]); return path.endsWith("/nick") ? { ok: true, nick: body.nick } : path.endsWith("/delete") ? { ok: true } : {}; } });
  seeded(d, undefined, { code: "DDDDDD", name: "Oche Club", isAdmin: true, owner: "me" });
  d.darts.summary.DDDDDD.members = [{ uid: "me", nick: "Adam" }, { uid: "o1", nick: "Biggers" }, { uid: "o2", nick: "Kav" }];
  const league = d.dartsLeagueView();
  assert.match(league, /<button type="button" class="ghost-pill foot-pill dk-ghost" data-darts-sheet="manage" aria-label="Manage leagues">⚙ Manage<\/button><button type="button" class="ghost-pill foot-pill dk-ghost" data-darts-sheet="create" aria-label="New league">＋ New<\/button><\/div>/);
  let html = d.dartsSheetBody("manage");
  assert.match(html, /<h2>Manage leagues<\/h2>/);
  assert.match(html, /<details class="league-settings dk-settings" open>/);
  assert.match(html, /League settings<\/span><span class="league-settings-config">Oche Club · 3 members/);
  assert.match(html, /League code<\/span><strong>DDDDDD/);
  assert.match(html, /data-darts-invite="DDDDDD">Invite mates/);
  assert.match(html, /data-darts-sheet="nick">Change my name in this league/);
  assert.match(html, /data-darts-sheet="delete">Delete league/);
  html = d.dartsSheetBody("delete");
  assert.match(html, /<h2>Delete Oche Club\?<\/h2>/);
  assert.match(html, /Removes the league and its tables for all 3 members\. Can&#39;t be undone\.|Removes the league and its tables for all 3 members\. Can't be undone\./);
  assert.match(html, /data-darts-sheet="manage">Cancel/);
  assert.match(d.dartsSheetBody("nick"), /value="Adam"/);
  // A member sees nothing of it.
  const { d: m } = sandbox({ view: "league" });
  seeded(m, undefined, { code: "DDDDDD", name: "Oche Club", isAdmin: false, owner: "o1" });
  assert.doesNotMatch(m.dartsSheetBody("manage"), /Delete league|data-darts-sheet="delete"/);
  assert.match(m.dartsSheetBody("manage"), /Change my name in this league/);
  // Delete: the engine's /darts/league/delete, the league gone from this phone.
  d.darts.sheet = "delete";
  await d.dartsDeleteLeague();
  assert.deepEqual(J(calls.find(([p]) => p === "/darts/league/delete")), ["/darts/league/delete", { uid: "me", code: "DDDDDD" }]);
  assert.equal((d.darts.me.leagues || []).some((l) => l.code === "DDDDDD"), false);
  assert.equal(d.darts.sheet, null);
  // A member's delete never reaches the server.
  const before = calls.length;
  await m.dartsDeleteLeague();
  assert.equal(calls.length, before);
});

test("1.12.1 · 5 — darts cards: a small grey 'v' on its own line between the names (My Picks list and the opened match); set boxes stay on the players' rows; the admin picker unchanged", () => {
  const { d } = sandbox({ view: "picks" });
  seeded(d);
  const list = d.dartsPicksView();
  assert.match(list, /<span class="dk-prow"><span class="dk-pname">[^<]+(<span class="dk-seed">[^<]*<\/span>)?<\/span><span class="dk-bx[^"]*"[^>]*>[^<]*<\/span><\/span>\s*<span class="dk-v" aria-hidden="true">v<\/span>\s*<span class="dk-prow">/);
  d.darts.matchOpen = d.currentDayView().matches[0].id;
  assert.match(d.dartsMatchView(), /<\/div>\s*<span class="dk-v" aria-hidden="true">v<\/span>\s*<div class="dk-mrow">/);
  const v = CSS.slice(CSS.indexOf("v1.12.1 (Adam, 9 Dec)")).match(/\n\.dk-v \{([^}]*)\}/)[1];
  for (const want of [/font-size: 11px;/, /font-weight: 700;/, /color: #9A958C;/, /letter-spacing: 1px;/, /align-self: flex-start;/]) assert.match(v, want);
  assert.doesNotMatch(SRC.match(/class="dk-pick-row[^\n]*/)[0], /dk-v/);   // the admin picker: unchanged
});

test("1.12.1 · 2 (app side) — a darts alert's tap { s: 'darts', v: 1, c, d } opens that league's My Picks on that day; an unknown version is ignored; football's routes untouched", async () => {
  const { d, calls } = sandbox({ view: "home" });
  seeded(d);
  assert.deepEqual(J(d.dartsNotificationRoute({ s: "darts", v: 1, k: "lock", c: "dddddd", d: 1 })), { sport: "darts", code: "DDDDDD", day: 1, kind: "lock" });
  assert.equal(d.dartsNotificationRoute({ s: "darts", v: 2, c: "DDDDDD", d: 1 }), null);
  d.darts.selDay = 2;
  const out = await d.openDartsNotification({ sport: "darts", code: "DDDDDD", day: 1, kind: "open" });
  assert.equal(out, "darts:DDDDDD:1");
  assert.equal(d.darts.selDay, 1);
  assert.equal(d.currentSport(), "darts");
  assert.ok(calls.some(([k, v]) => k === "nav" && v === "picks"));
  // Not this phone's league: darts My Picks, the day untouched.
  d.darts.selDay = 2;
  assert.equal(await d.openDartsNotification({ sport: "darts", code: "ZZZZZZ", day: 5 }), "darts:picks:5");
  assert.equal(d.darts.selDay, 2);
  const APP = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.match(APP, /if \(block\.s === "darts" && typeof dartsNotificationRoute === "function"\) return dartsNotificationRoute\(block\);/);
  assert.match(APP, /if \(route\.sport === "darts" && typeof openDartsNotification === "function"\) return openDartsNotification\(route\);/);
});

test("1.12.1 · build 68 — no 'MOVE' heading anywhere in darts (Day N, Tournament, the table card); the ▲▼ stay, in football's columns", () => {
  const { d } = sandbox({ view: "league" });
  seeded(d);
  d.darts.table["DDDDDD:latest"] = { tournament: { rows: [{ uid: "o1", nick: "Biggers", total: 12, placeLabel: "1", move: "up", moveBy: 1 }, { uid: "me", nick: "Adam", total: 7, placeLabel: "2", move: "down", moveBy: -1 }] } };
  for (const tab of ["tournament", "tonight"]) {
    d.darts.tableTab = tab;
    const html = d.dartsLeagueView();
    assert.doesNotMatch(html, /MOVE/, tab);
    assert.match(html, /<div class="dk-thead"><span class="dk-tpos">#<\/span><span class="dk-tname">PLAYER<\/span><span class="dk-tmove"><\/span><span class="dk-tpts">PTS<\/span><\/div>/, tab);
  }
  d.darts.tableTab = "tournament";
  assert.match(d.dartsLeagueView(), /▲1/);
  assert.doesNotMatch(SRC, /fillText\("MOVE"/, "the card has no MOVE heading");
  const card = SRC.slice(SRC.indexOf("function drawDartsTableCard"), SRC.indexOf("function drawDartsPodiumCard"));
  assert.match(card, /const R = DCARD_W - DCARD_PAD - 24;/);
  assert.match(card, /ctx\.fillText\(mv\[0\], R - 200, base\)/, "▲▼ where football's card puts them");
  const tail = CSS.slice(CSS.indexOf("1.12.1 (build 68)"));
  for (const want of [/\.dk-thead, \.dk-trow \{ gap: 8px; \}/, /\.dk-tpos \{ width: 1\.75rem; \}/, /\.dk-tmove \{ width: 2\.375rem; \}/, /\.dk-tpts \{ width: 2\.5rem; \}/]) assert.match(tail, want);
});

test("1.12.1 · build 68 — the last darts view paints at once from this phone's copy (never 'Loading the day…'), a passed lock is locked, then the server's copy updates it in place; the refresh asks for /me, the league and the day together", async () => {
  // A first session: the server answers, and the phone keeps a copy.
  const answers = {};
  const gate = { release: null };
  const { d, store, calls } = sandbox({ view: "picks", api: async (path) => {
    if (path.startsWith("/darts/me")) { if (gate.wait) await new Promise((r) => { gate.release = r; }); return answers.me; }
    if (path === "/darts/event") return { event: "worlds", year: 2027, name: "the Worlds" };
    if (/\/darts\/league\/DDDDDD\?/.test(path)) return answers.summary;
    if (/\/day\/2\?/.test(path)) return answers.day;
    if (path.includes("/table")) return { settled: false, today: { rows: [] }, tournament: { rows: [] } };
    return {};
  } });
  seeded(d);
  answers.me = J(d.darts.me);
  answers.summary = J(d.darts.summary.DDDDDD);
  answers.day = J(d.darts.day["DDDDDD:2"]);
  d.darts.me = null; d.darts.summary = {}; d.darts.day = {};
  await d.dartsRefresh();
  await new Promise((r) => setTimeout(r, 300));          // the save is batched
  const key = [...store.keys()].find((k) => k.startsWith("prem_oracle_darts_cache:"));
  assert.equal(key, "prem_oracle_darts_cache:me", "per account");
  const copy = JSON.parse(store.get(key));
  assert.ok(copy.me && copy.summary.DDDDDD && copy.day["DDDDDD:2"]);
  // A later session (the web view reloaded, e.g. back from WhatsApp): the copy paints at once.
  const later = sandbox({ view: "picks", storage: Object.fromEntries(store), api: async (path) => {
    calls2.push(path);
    if (path.startsWith("/darts/me")) { await new Promise((r) => { gate.release = r; }); return answers.me; }
    if (path === "/darts/event") return { event: "worlds", year: 2027, name: "the Worlds" };
    if (/\/darts\/league\/DDDDDD\?/.test(path)) return answers.summary;
    if (/\/day\/2\?/.test(path)) return { ...answers.day, myPicks: { ...answers.day.myPicks, fresh: { a: 3, b: 0 } } };
    return { settled: false, today: { rows: [] }, tournament: { rows: [] } };
  } });
  const calls2 = [];
  later.d.setSport("darts");
  const html = later.d.dartsView("picks");
  assert.doesNotMatch(html, /Loading the day|Loading darts/);
  assert.match(html, /dk-picks/);
  // The refresh: the league and its day go out before /me has answered.
  const run = later.d.dartsRefresh();
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(calls2.some((p) => p.startsWith("/darts/me")));
  assert.ok(calls2.some((p) => /\/darts\/league\/DDDDDD\?/.test(p)), "the summary alongside /me");
  assert.ok(calls2.some((p) => /\/darts\/league\/DDDDDD\/day\/2\?/.test(p)), "the day alongside /me");
  gate.release();
  await run;
  assert.ok(later.d.darts.day["DDDDDD:2"].myPicks.fresh, "updated in place");
  // A lock that has passed since the copy was saved: locked on paint.
  const past = JSON.parse(store.get(key));
  past.day["DDDDDD:2"].matches[0].lockUtc = "2000-01-01T00:00:00Z";
  past.day["DDDDDD:2"].matches[0].locked = false;
  const third = sandbox({ view: "picks", storage: { ...Object.fromEntries(store), [key]: JSON.stringify(past) }, api: async () => new Promise(() => {}) });
  third.d.setSport("darts");
  third.d.dartsView("picks");
  assert.equal(third.d.darts.day["DDDDDD:2"].matches[0].locked, true);
  // Another account on this phone never sees it.
  const other = sandbox({ view: "picks", storage: Object.fromEntries(store), api: async () => new Promise(() => {}) });
  other.ctx.uid = () => "someone-else";
  other.d.setSport("darts");
  assert.match(other.d.dartsView("picks"), /Loading darts/);
});

test("1.12.1 · build 68 — Home's Darts card and the league switcher warm each league's current day (quietly, at most once a minute a league)", async () => {
  const calls = [];
  const { d } = sandbox({ view: "home", api: async (path) => { calls.push(path); if (/\/darts\/league\/DDDDDD\?/.test(path)) return J(d.darts.summary.DDDDDD); if (path.includes("/day/")) return J(d.darts.day["DDDDDD:2"]); return { tournament: { rows: [] } }; } });
  seeded(d);
  d.darts.sports = [{ id: "football", name: "Football" }, { id: "darts", name: "Darts", skin: {} }];
  d.sportHomeView();
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(calls.some((p) => /\/darts\/league\/DDDDDD\?/.test(p)));
  assert.ok(calls.some((p) => /\/darts\/league\/DDDDDD\/day\/2\?/.test(p)));
  const n = calls.length;
  d.sportHomeView();
  d.dartsSheetBody("leagues");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(calls.length, n, "not again within the minute");
});

test("1.12.1 · build 69 · B — darts' League status bar, every state: picks owed → 'Make your picks ›'; all picked → OUTLINED 'Day N is live ✓' / 'change until'; under way → 'See mates' picks ›'; never 'not set'; the admin's Edit link only before the cut-off, in picks/done", () => {
  const html = (dv, league) => { const { d } = sandbox({ view: "league" }); seeded(d, dv, league); return d.dartsLeagueView(); };
  const admin = { code: "DDDDDD", name: "Oche Club", isAdmin: true, owner: "me" };
  const all = { "worlds-2027-005": { a: 3, b: 0 }, "worlds-2027-009": { a: 3, b: 1 } };
  // 2 · picks owed (the server: still before the cut-off).
  let h = html(day({ canSwap: true }), admin);
  assert.match(h, /class="lsb is-darts lsb-picks" data-darts-live="2"><span class="lsb-main">Make your picks ›<\/span><span class="lsb-sub">Day 2 · 1 of 2 picked<\/span>/);
  assert.match(h, /class="lsb-edit is-darts" data-darts-picker="2"[^>]*><span aria-hidden="true">✎ Edit Day 2(&#39;|')s matches<span class="lsb-until"> · until /);
  // 3 · all picked, nothing locked: outlined, "change until" the next session's lock.
  h = html(day({ myPicks: all, canSwap: true }), admin);
  assert.match(h, /class="lsb is-darts lsb-done" data-darts-live="2" aria-label="Day 2 is live\. All 2 picked\. Open My Picks"><span class="lsb-main">Day 2 is live ✓<\/span><span class="lsb-sub">All 2 picked · change until (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d<\/span>/);
  assert.match(h, /lsb-edit/);
  // …a member: no Edit link.
  assert.doesNotMatch(html(day({ myPicks: all }), undefined), /lsb-edit/);
  // …past the cut-off (the server says so): no Edit link.
  assert.doesNotMatch(html(day({ myPicks: all, canSwap: false, canPublish: false }), admin), /lsb-edit/);
  // 4 · under way (a session locked), nothing owed: "See mates' picks ›", no Edit.
  const lockedA = day().sessions.map((x, i) => (i === 0 ? { ...x, locked: true } : x));
  const matches = day().matches.map((m, i) => (i === 0 ? { ...m, locked: true } : m));
  h = html(day({ sessions: lockedA, matches, myPicks: all, canSwap: true }), admin);
  assert.match(h, /class="lsb is-darts lsb-mates" data-darts-mates="2"><span class="lsb-main">See mates' picks ›<\/span><span class="lsb-sub">Day 2 · as it stands<\/span>/);
  assert.doesNotMatch(h, /lsb-edit/);
  // …but a pick still owed on the open session outranks it.
  h = html(day({ sessions: lockedA, matches, myPicks: { "worlds-2027-005": { a: 3, b: 0 } } }), admin);
  assert.match(h, /lsb-picks/);
  // Never "not set" / "Waiting for" in darts; no old bars.
  for (const x of [html(day({ selection: null }), undefined), html(day({ selection: null }), admin)]) assert.doesNotMatch(x, /lsb-set|lsb-wait|Waiting for|dk-admin-cta|dk-live-cta/);
  // The same component as football's (leagueStatusBarD), darts' colours.
  const tail = CSS.slice(CSS.indexOf("v1.12.1 build 69 (Adam, 9 Dec)"));
  assert.match(tail, /\.lsb\.is-darts \{ background: #E2231A; color: #fff; border-bottom-color: #A3140F; \}/);
  assert.match(tail, /\.lsb\.is-football \{ background: #2EE07F;/);
  assert.match(tail, /\.lsb\.lsb-done\.is-darts \{ border-color: #E2231A; color: #E2231A; \}/);
});

test("23 · a saved pick never vanishes on a stale read (KV lag), and a failed save says 'Couldn't save your pick, try again' and never looks saved", async () => {
  // The server's copy of the day, read straight after the save, doesn't show the pick yet.
  let serverDay = null;
  const { d, ctx } = sandbox({ view: "picks", api: async (path, body) => {
    if (path === "/darts/pick") return { ok: true, matchId: body.matchId, pick: { a: body.a, b: body.b } };
    if (path.includes("/day/")) return serverDay;
    return {};
  } });
  seeded(d);
  const open = d.currentDayView().matches.find((m) => !d.currentDayView().myPicks?.[m.id] && !m.locked);
  serverDay = JSON.parse(JSON.stringify(d.currentDayView()));          // stale: no pick for `open`
  d.darts.matchOpen = open.id;
  d.darts.draft = { matchId: open.id, a: 3, b: 2 };
  await d.dartsLockIn(open.id);
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual([d.currentDayView().myPicks[open.id].a, d.currentDayView().myPicks[open.id].b], [3, 2], "kept over the stale read");
  assert.match(d.dartsTabHeaderHtml("picks"), /2 OF 2/);
  // Once the server's copy shows it, the phone's note is dropped.
  serverDay = JSON.parse(JSON.stringify(serverDay));
  serverDay.myPicks[open.id] = { a: 3, b: 2 };
  ctx.__d = null;

  // A failed save: an error, the boxes as they were, the choice kept to retry.
  const flashes = [];
  const { d: d2, ctx: ctx2 } = sandbox({ view: "picks", api: async (path) => {
    if (path === "/darts/pick") { const e = new Error("Request failed (500)"); e.status = 500; throw e; }
    return {};
  } });
  ctx2.setFlash = (m, kind) => flashes.push([m, kind]);
  seeded(d2);
  const m2 = d2.currentDayView().matches.find((m) => !d2.currentDayView().myPicks?.[m.id] && !m.locked);
  d2.darts.matchOpen = m2.id;
  d2.darts.draft = { matchId: m2.id, a: 3, b: 0 };
  await d2.dartsLockIn(m2.id);
  assert.deepEqual(flashes, [["Couldn't save your pick, try again", "error"]]);
  assert.equal(d2.currentDayView().myPicks[m2.id], undefined, "not saved");
  assert.equal(d2.darts.matchOpen, m2.id, "still on the match");
  assert.deepEqual([d2.darts.draft.a, d2.darts.draft.b], [3, 0], "the choice is kept to retry");
  d2.darts.matchOpen = null;
  assert.doesNotMatch(d2.dartsPicksView(), /Pick saved/);
  // Locked: the reason is given.
  const { d: d3, ctx: ctx3 } = sandbox({ view: "picks", api: async (path) => {
    if (path === "/darts/pick") { const e = new Error("picks are locked for this session"); e.status = 403; throw e; }
    return {};
  } });
  const f3 = [];
  ctx3.setFlash = (m) => f3.push(m);
  seeded(d3);
  const m3 = d3.currentDayView().matches.find((m) => !d3.currentDayView().myPicks?.[m.id]);
  d3.darts.draft = { matchId: m3.id, a: 3, b: 0 };
  await d3.dartsLockIn(m3.id);
  assert.deepEqual(f3, ["Couldn't save your pick, try again — picks are locked for this session"]);
});

test("24 · darts links and previews: /prem-oracle/darts/?join=CODE everywhere, ?darts= still works, a football ?join= stays football; the darts page has its own preview", () => {
  const { d } = sandbox();
  assert.equal(d.dartsInviteLink("WK4EDQ"), "https://abigwood.github.io/prem-oracle/darts/?join=WK4EDQ");
  assert.equal(d.dartsLinkFromUrl("https://abigwood.github.io/prem-oracle/darts/?join=wk4edq"), "WK4EDQ");
  assert.equal(d.dartsLinkFromUrl("https://abigwood.github.io/prem-oracle/?darts=WK4EDQ"), "WK4EDQ");
  assert.equal(d.dartsLinkFromUrl("https://abigwood.github.io/prem-oracle/?join=ABCDEF"), "", "football's ?join= is football's");
  const page = readFileSync(new URL("../darts/index.html", import.meta.url), "utf8");
  for (const want of [/og:title" content="Join a Darts Oracle league"/, /og:image" content="https:\/\/abigwood\.github\.io\/prem-oracle\/og\/og-darts\.png"/, /og:image:width" content="1200"/, /og:image:height" content="630"/,
    /twitter:card" content="summary_large_image"/, /Call the sets\. Beat your mates\./, /"\.\.\/" \+ \(code \? "\?darts=" \+ encodeURIComponent\(code\) : ""\)/]) assert.match(page, want);
  for (const banned of ["PDC", "Paddy", "Alexandra", "Ally Pally", "Premier League", "Prem Oracle"]) assert.ok(!page.includes(banned), banned);
  const og = readFileSync(new URL("../scripts/og/invite-darts.html", import.meta.url), "utf8");
  assert.match(og, /exact/);
  assert.match(og, /winner/);
  assert.doesNotMatch(og, /goal diff|\+1|result</);
  // The text share: "Darts Oracle · <league> · Day N", the table, the darts link.
  seededLeague(d);
  // 1.12.3 (Adam): no share text at all — the card carries "Join league CODE · link".
  assert.equal(typeof d.dartsShareText, "undefined");
});

function seededLeague(d) {
  d.darts.me = { leagues: [{ code: "DDDDDD", name: "Oche Club", isAdmin: false }], canAddDarts: [] };
  try { d.ctx = null; } catch {}
}

test("24 · football's share cards and links are untouched (guard)", () => {
  const APP = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.match(APP, /function inviteLinkFor\(code\) \{\n  const base = isNativeApp\(\) \? WEB_BASE : `\$\{location\.origin\}\$\{location\.pathname\}`;\n  return `\$\{base\}\?league=\$\{code\}`;\n\}/);
  assert.match(APP, /ctx\.fillText\("PREM ORACLE", CARD_PAD, y \+ 62\);/);
  assert.ok(!/DARTS ORACLE|darts\/\?join/.test(APP), "no darts in football's cards");
});

test("25 · 'N of M mates picked' opens Who's in: Picked / Still to pick (names only), the day overall, the lock countdown, 'Nudge the rest' with the darts link; after the lock, everyone's picks", () => {
  const shares = [];
  const { d, ctx } = sandbox({ view: "picks" });
  ctx.shareNow = (x) => shares.push(x);
  seeded(d);
  d.darts.summary.DDDDDD.members = [{ uid: "me", nick: "Adam" }, { uid: "o1", nick: "Biggers" }, { uid: "x", nick: "Kav" }];
  const v = d.currentDayView();
  const m = v.matches.find((x) => x.p1.name === "Luke Littler");      // Adam has picked it
  v.mates[m.id] = { count: 1, picked: ["o1"] };
  v.mates["worlds-2027-005"] = { count: 1, picked: ["o1"] };
  d.darts.matchOpen = m.id;
  assert.match(d.dartsMatchView(), new RegExp(`<button type="button" class="dk-mates" data-darts-whos="${m.id}"[^>]*>1 of 3 <span class="dk-wide">mates </span>picked ›</button>`));
  d.darts.whosIn = m.id;
  const html = d.dartsView("picks");
  assert.match(html, /2 of 3 picked/);                                   // Biggers + me
  assert.match(html, /PICKED · 2<\/p>.*Adam \(you\).*Biggers/s);
  assert.match(html, /STILL TO PICK · 1<\/p>.*Kav/s);
  assert.match(html, /Day 2: 1 of 3 mates have picked everything/);    // Biggers picked both; Adam only one
  assert.match(html, /NUDGE THE REST/);
  assert.match(html, /abigwood\.github\.io\/prem-oracle\/darts\/\?join=DDDDDD/);
  assert.doesNotMatch(html, /3–1|3-1/, "never a pick before the lock");
  assert.match(d.dartsTabHeaderHtml("picks"), /‹ Match.*Who's in/s);
  const doc = d.dartsView;
  // Nudge → the share sheet with the darts link.
  const b = ctx.document.createElement("button"); b.setAttribute("data-darts-nudge", ""); ctx.document.body.appendChild(b); b.click();
  assert.equal(shares.length, 1);
  assert.equal(shares[0].url, "https://abigwood.github.io/prem-oracle/darts/?join=DDDDDD");
  assert.match(shares[0].text, /^Kav: Littler v Kist locks .* and you're not in\. 2 of 3 picked so far/);
  // After the lock: the chip shows everyone's picks.
  m.locked = true;
  v.mates[m.id] = [{ uid: "o1", nick: "Biggers", a: 3, b: 0, points: null }];
  d.darts.whosIn = null;
  assert.match(d.dartsMatchView(), /data-darts-reveal[^>]*>See everyone's picks ›/);
});


// ─── 1.12.2 · Slice A ─────────────────────────────────────────────────────────

const ENG = String.fromCodePoint(0x1F3F4, 0xE0067, 0xE0062, 0xE0065, 0xE006E, 0xE0067, 0xE007F);
const SCO = String.fromCodePoint(0x1F3F4, 0xE0067, 0xE0062, 0xE0073, 0xE0063, 0xE0074, 0xE007F);
const WAL = String.fromCodePoint(0x1F3F4, 0xE0067, 0xE0062, 0xE0077, 0xE006C, 0xE0073, 0xE007F);

test("A1 · swipe the days: one card per day of play, the selected one dark and anchored, dots underneath", () => {
  const { d } = sandbox({ view: "picks" });
  seeded(d);
  d.darts.summary.DDDDDD.days.push({ day: 3, dayNumber: 3, date: "2026-12-13", settled: false, published: false, count: null, rule: { mode: "all", count: 8 }, drawn: 0 });
  const html = d.dartsPicksView();
  const cards = [...html.matchAll(/<button type="button" role="tab" aria-selected="(\w+)" class="dk-dcard ([^"]*)" data-darts-day="(\d+)"/g)].map((m) => [m[3], m[1], m[2]]);
  assert.deepEqual(cards, [["1", "false", "is-open"], ["2", "true", "is-open is-on"], ["3", "false", "is-nodraw"]]);
  assert.match(html, /data-darts-day="2" data-dstrip-anchor/);
  assert.equal((html.match(/class="dk-dotp/g) || []).length, 3);
  assert.match(html, /class="dk-dotp"><\/span><span class="dk-dotp is-on"><\/span><span class="dk-dotp"><\/span>/);
  assert.match(html, /DAY 3<\/span><b>Sun 13 Dec<\/b><span class="dk-dstate">Draw not out<\/span>/);
  assert.match(html, /data-dstrip="DDDDDD:p"/);
  // The old three-tile row and the "Round 1 · 1 of 2 picked" line are gone; the round is in the section label.
  assert.doesNotMatch(html, /class="dk-days"|class="dk-sub"/);
  assert.match(html, /ROUND 1 · AFTERNOON · 12:30/);
});

test("A1 · card states: settled with your points, provisional, live (results or points so far), part-set, not set, no draw", () => {
  const { d } = sandbox({ view: "picks" });
  seeded(d);
  const st = (x) => JSON.parse(JSON.stringify(d.dayCardState({ day: 9, dayNumber: 9, date: "2026-12-20", ...x }, "DDDDDD")));
  assert.deepEqual(st({ settled: true, myPoints: 7 }), { kind: "settled", text: "Settled · 7 pts" });
  assert.deepEqual(st({ settled: true, provisional: true, myPoints: 4 }), { kind: "settled", text: "Provisional · 4 pts" });
  assert.deepEqual(st({ settled: true }), { kind: "settled", text: "Settled" });   // an older server: no myPoints
  assert.deepEqual(st({ published: true, count: 4, rule: { count: 4 } }), { kind: "open", text: "All 4 matches" });
  assert.deepEqual(st({ published: true, count: 3, rule: { count: 8 } }), { kind: "open", text: "3 matches" });
  assert.deepEqual(st({ published: false, drawn: 4 }), { kind: "open", text: "Not set yet" });
  assert.deepEqual(st({ published: false }), { kind: "open", text: "Not set yet" });   // older server: no drawn
  assert.deepEqual(st({ published: false, drawn: 0 }), { kind: "nodraw", text: "Draw not out" });
  // The current day once its first session has locked: live.
  const live = day({ locked: true, sessions: day().sessions.map((x) => ({ ...x, locked: true })) });
  live.matches = live.matches.map((m) => ({ ...m, locked: true }));
  d.darts.day["DDDDDD:2"] = live;
  d.darts.summary.DDDDDD.days = [{ day: 2, dayNumber: 2, date: "2026-12-12", locked: true, published: true, count: 2, rule: { count: 2 } }];
  const cur = () => JSON.parse(JSON.stringify(d.dayCardState(d.darts.summary.DDDDDD.days[0], "DDDDDD")));
  assert.deepEqual(cur(), { kind: "live", text: "Live · 0 of 2" });
  live.matches[0] = { ...live.matches[0], status: "final", s1: 3, s2: 0 };
  assert.deepEqual(cur(), { kind: "live", text: "Live · 1 of 2" });
  live.myPicks = { [live.matches[0].id]: { a: 3, b: 1, points: 2 } };
  assert.deepEqual(cur(), { kind: "live", text: "Live · 2 pts" });
  assert.match(d.dayStrip(d.darts.summary.DDDDDD, "DDDDDD"), /class="dk-dcard is-live is-on"[^>]*><span class="dk-dno"><i class="dk-ddot" aria-hidden="true"><\/i>DAY 2/);
});

test("A1 · a tap selects the day; a swipe only scrolls (selection unchanged, position kept across repaints)", async () => {
  const { d, dom, calls } = sandbox({ view: "picks" });
  seeded(d);
  dom.window.document.getElementById("app").innerHTML = d.dartsPicksView();
  const strip = dom.window.document.querySelector("[data-dstrip]");
  strip.dataset.placed = "1";
  strip.scrollLeft = 120;
  strip.dispatchEvent(new dom.window.Event("scroll"));
  assert.equal(d.darts.selDay, 2, "a swipe changed the selected day");
  assert.equal(d.darts.stripScroll["DDDDDD:p"].left, 120);
  assert.equal(d.darts.stripScroll["DDDDDD:p"].sel, 2);
  dom.window.document.querySelector('[data-darts-day="1"]').click();
  assert.equal(d.darts.selDay, 1, "a tap did not select the day");
  assert.ok(calls.some(([verb, path]) => verb === "GET" && /\/darts\/league\/DDDDDD\/day\/1/.test(path)));
});

test("A1 · fit: a 4-match day is one section label per session and no extra line; the list gap is 7pt", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(css, /\.dk-page\.dk-picks \{ margin: 0 -16px; padding-left: 16px; padding-right: 16px; gap: 7px; \}/);
  assert.match(css, /\.dk-dcard \{ flex: 0 0 112px; scroll-snap-align: center;/);
  assert.match(css, /\.dk-dstrip \{[^}]*scroll-snap-type: x mandatory;/);
});

test("A1 · League: the compact day row (approved) replaces ‹ Day N ›; only days up to the current one; a tap shows that day", () => {
  const { d, dom } = sandbox({ view: "league" });
  seeded(d);
  d.darts.tableTab = "tonight";
  d.darts.day["DDDDDD:1"] = day({ day: 1, dayNumber: 1, date: "2026-12-11" });
  d.darts.summary.DDDDDD.days.push({ day: 3, dayNumber: 3, date: "2026-12-13", published: false, drawn: 0 });
  const html = d.dartsLeagueView();
  assert.doesNotMatch(html, /data-darts-step=/);
  assert.match(html, /<div class="dk-dstrip-wrap is-compact">/);
  assert.match(html, /data-darts-lday="1"/);
  assert.match(html, /data-darts-lday="2" data-dstrip-anchor/);
  assert.doesNotMatch(html, /data-darts-lday="3"/, "a future day in the League row");
  assert.doesNotMatch(html, /class="dk-dstate"/, "compact cards carry no state line");
  // build 72: "Day N" alone on one line — no date, no state.
  assert.match(html, /data-darts-lday="1"[^>]*><span class="dk-dno">Day 1<\/span><\/button>/);
  assert.doesNotMatch(html.slice(html.indexOf("is-compact")), /<b>Fri 11 Dec<\/b>/);
  dom.window.document.getElementById("app").innerHTML = html;
  dom.window.document.querySelector('[data-darts-lday="1"]').click();
  assert.equal(d.darts.leagueDay, 1);
});

test("dates: real 2026 fixture dates format to their weekday in Europe/London (11 Dec = Fri, 20 Dec = Sun)", () => {
  const { d } = sandbox({ view: "picks", now: Date.parse("2026-12-10T09:00:00Z") });
  seeded(d);
  d.darts.summary.DDDDDD.days = [
    { day: 1, dayNumber: 1, date: "2026-12-11", published: true, count: 4, rule: { count: 4 } },
    { day: 2, dayNumber: 2, date: "2026-12-12", published: true, count: 2, rule: { count: 2 } },
    { day: 9, dayNumber: 9, date: "2026-12-20", published: false, drawn: 0 },
  ];
  const html = d.dartsPicksView();
  assert.match(html, /DAY 1<\/span><b>Fri 11 Dec<\/b>/);
  assert.match(html, /DAY 2<\/span><b>Sat 12 Dec<\/b>/);
  assert.match(html, /DAY 9<\/span><b>Sun 20 Dec<\/b>/);
  // The lock bar's weekday, from a UTC lock in Europe/London: Fri 11 Dec 19:00 GMT.
  d.darts.selDay = 1;
  d.darts.day["DDDDDD:1"] = day({ day: 1, dayNumber: 1, date: "2026-12-11", sessions: [{ session: "2026-12-11-E", name: "Evening", start: "19:00", label: "EVENING · 19:00", lockUtc: "2026-12-11T19:00:00.000Z", locked: false }],
    matches: [{ ...day().matches[1], session: "2026-12-11-E", tournamentDay: "2026-12-11" }] });
  assert.match(d.dartsPicksView(), /Picks lock Fri 19:00/);
});

test("A2 · flags: England, Scotland, Wales by their own flags; NIR as 🇬🇧; IOC codes; unknown → nothing and no gap", () => {
  const { d } = sandbox({ view: "picks" });
  assert.equal(d.dartsFlag("ENG"), ENG);
  assert.equal(d.dartsFlag("SCO"), SCO);
  assert.equal(d.dartsFlag("WAL"), WAL);
  assert.equal(d.dartsFlag("NIR"), "🇬🇧");
  assert.equal(d.dartsFlag("NED"), "🇳🇱");
  assert.equal(d.dartsFlag("GER"), "🇩🇪");
  assert.equal(d.dartsFlag("IRL"), "🇮🇪");
  assert.equal(d.dartsFlag("MAC"), "🇲🇴");
  assert.equal(d.dartsFlag("PHL"), "🇵🇭");
  assert.equal(d.dartsFlag("RSA"), "🇿🇦");
  assert.equal(d.dartsFlag("XYZ"), "");
  assert.equal(d.dartsFlag(undefined), "");
  assert.equal(d.playerTextD({ name: "Luke Littler", country: "ENG" }), `${ENG} Luke Littler`);
  assert.equal(d.playerTextD({ name: "Luke Littler" }), "Luke Littler");
});

test("A2 · flags before every darts player's name: My Picks, the opened match, Who's in, the admin picker", () => {
  const { d } = sandbox({ view: "picks" });
  const dv = day();
  dv.matches[0] = { ...dv.matches[0], p1: { name: "Ian White", country: "ENG" }, p2: { name: "Kam Weng Cheng", country: "MAC" } };
  dv.matches[1] = { ...dv.matches[1], p1: { name: "Luke Littler", seed: 1, country: "ENG" }, p2: { name: "Christian Kist" } };
  seeded(d, dv);
  const html = d.dartsPicksView();
  assert.match(html, new RegExp(`<span class="dk-pname"><span class="dk-flag" aria-hidden="true">${ENG}</span>Luke Littler <span class="dk-seed">\\[1\\]</span></span>`));
  assert.match(html, /<span class="dk-flag" aria-hidden="true">🇲🇴<\/span>Kam Weng Cheng/);
  assert.match(html, /<span class="dk-pname">Christian Kist<\/span>/, "no country: no flag and no gap");
  d.darts.matchOpen = dv.matches[1].id;
  assert.match(d.dartsMatchView(), new RegExp(`<span class="dk-flag" aria-hidden="true">${ENG}</span>Luke Littler`));
  d.darts.matchOpen = null;
  d.darts.whosIn = dv.matches[0].id;
  assert.match(d.dartsWhosInView(), /🇲🇴<\/span>Kam Weng Cheng/);
  d.darts.whosIn = null;
  d.darts.picker = { day: 2, selection: new Set(), options: { matches: dv.matches, rule: { min: 1, max: 2 }, date: "2026-12-12", cutOffUtc: dv.cutOffUtc, lockUtc: dv.lockUtc } };
  assert.match(d.dartsPickerView(), new RegExp(`${ENG}</span>Ian White`));
});

function afterFirstResult() {
  const { d } = sandbox({ view: "picks" });
  const sessions = day().sessions.map((x) => ({ ...x, locked: true }));
  const m5 = { ...day().matches[0], status: "final", s1: 3, s2: 1, locked: true };
  const m9 = { ...day().matches[1], locked: true };
  const dv = day({ locked: true, sessions, matches: [m5, m9], myPicks: { [m5.id]: { a: 3, b: 0, points: 2, exact: false }, [m9.id]: { a: 3, b: 1 } },
    mates: { [m5.id]: [{ uid: "o1", nick: "Biggers", a: 1, b: 3, points: 0 }, { uid: "x", nick: "Xan", a: 3, b: 1, points: 5, exact: true }], [m9.id]: [] } });
  seeded(d, dv);
  d.darts.summary.DDDDDD.members = [{ uid: "me", nick: "Adam" }, { uid: "o1", nick: "Biggers" }, { uid: "x", nick: "Xan" }];
  return { d, dv, m5, m9 };
}

test("A3 · after a result: RESULT tag, the real score in the boxes, the loser greyed, 'You 3–0 · right winner' and +2", () => {
  const { d, m5 } = afterFirstResult();
  const html = d.dartsPicksView();
  const card = html.slice(html.indexOf(`data-darts-match="${m5.id}"`), html.indexOf("</button>", html.indexOf(`data-darts-match="${m5.id}"`)));
  assert.match(card, /<span class="dk-rtag">RESULT<\/span><span class="dk-time">12:30<\/span>/);
  assert.match(card, /<span class="dk-pname">Ian White<\/span><span class="dk-bx">3<\/span>/);
  assert.match(card, /<span class="dk-pname is-lost">Kam Weng Cheng<\/span><span class="dk-bx">1<\/span>/);
  assert.match(card, /<span class="dk-verdict">You 3–0 · right winner<\/span><span class="pick-pill pick-pill-result pts-badge pts-2 dk-badge"[^>]*>\+2<\/span>/);
});

test("A3 · verdicts: exact score, wrong winner (grey 0), no pick, void", () => {
  const { d, dv, m5 } = afterFirstResult();
  const verdict = (mine, m = m5) => { dv.myPicks = mine ? { [m.id]: mine } : {}; const h = d.dartsPicksView(); return /<span class="dk-verdict">([^<]*)/.exec(h)[1]; };
  assert.equal(verdict({ a: 3, b: 1, points: 5, exact: true }), "You 3–1 · exact score");
  assert.equal(verdict({ a: 1, b: 3, points: 0 }), "You 1–3 · wrong winner");
  assert.match(d.dartsPicksView(), /pick-pill-miss pts-badge pts-0 dk-badge"[^>]*>0</);
  assert.equal(verdict(null), "No pick");
  dv.matches[0] = { ...m5, status: "walkover", s1: null, s2: null, void: true };
  assert.equal(verdict(null, dv.matches[0]), "Void · 0 for everyone");
});

test("A3 · the match on now: red outline and '● On now' — the first unfinished match of a locked session", () => {
  const { d, dv, m9 } = afterFirstResult();
  assert.equal(d.onNowId(dv), m9.id);
  const html = d.dartsPicksView();
  assert.match(html, new RegExp(`class="dk-match is-now" data-darts-match="${m9.id}"`));
  assert.match(html, /<span class="dk-first is-now"><i aria-hidden="true"><\/i>On now<\/span>/);
  // Before any lock nothing is on.
  assert.equal(d.onNowId(day()), null);
  // A live status from the server wins.
  assert.equal(d.onNowId({ ...dv, matches: [{ ...m9, status: "live" }] }), m9.id);
});

test("A3 · YOUR DAY shows points so far and your place ▲; the header pill says N PTS; the lock bar counts played; the button goes to mates' picks", () => {
  const { d } = afterFirstResult();
  const html = d.dartsPicksView();
  // Everyone starts level (=1st); after the first result Xan has 5, you 2: 2nd, down.
  assert.match(html, /<span class="dk-night-lb">YOUR DAY 2<\/span><span>2 pts so far<\/span><span class="dk-grow"><\/span><span class="dk-night-day is-down">2nd ▼<\/span>/);
  assert.match(d.dartsTabHeaderHtml("picks"), /<span class="dk-pill">2 PTS<\/span>/);
  assert.match(html, /<span class="dk-strip-main">Picks locked · Day 2 under way<\/span><span>1 of 2 played<\/span>/);
  assert.match(html, /<button type="button" class="dk-cta" data-darts-mates="2">See mates' picks ›<\/button>/);
  assert.doesNotMatch(html, /Pick \d+ more/);
});

test("A3 · YOUR DAY's arrow goes up when the last result lifts you", () => {
  const { d, dv, m5, m9 } = afterFirstResult();
  dv.matches[1] = { ...m9, status: "final", s1: 3, s2: 1 };
  dv.myPicks = { [m5.id]: { a: 1, b: 3, points: 0 }, [m9.id]: { a: 3, b: 1, points: 5, exact: true } };
  dv.mates = { [m5.id]: [{ uid: "o1", nick: "Biggers", points: 2 }, { uid: "x", nick: "Xan", points: 5 }], [m9.id]: [{ uid: "o1", nick: "Biggers", points: 0 }, { uid: "x", nick: "Xan", points: 0 }] };
  assert.match(d.dartsPicksView(), /<span>5 pts so far<\/span><span class="dk-grow"><\/span><span class="dk-night-day is-up">=1st ▲<\/span>/);
});

test("A3 · before any result the header pill still counts picks and no card is a result", () => {
  const { d } = sandbox({ view: "picks" });
  seeded(d);
  assert.match(d.dartsTabHeaderHtml("picks"), /<span class="dk-pill">1 OF 2<\/span>/);
  assert.doesNotMatch(d.dartsPicksView(), /dk-rtag|is-now|See mates' picks/);
});

test("A2 · every country code on last year's and this year's live Worlds pages maps to a flag (the page mixes LIT/LTU, LAT/LVA)", () => {
  const { d } = sandbox({ view: "picks" });
  const codes = new Set();
  for (const f of ["worlds2026_live_rev1390551896.wikitext", "worlds2027_2026-12-10_rev1390609022.wikitext"]) {
    const w = readFileSync(new URL(`../worker/test/fixtures/darts/${f}`, import.meta.url), "utf8");
    for (const m of w.matchAll(/\{\{flagathlete\|.*?\|([A-Z]{3})(?:\|[^}]*)?\}\}/g)) codes.add(m[1]);
  }
  assert.ok(codes.size >= 30);
  assert.deepEqual([...codes].filter((c) => !d.dartsFlag(c)), []);
});

test("B1 · Home's Darts card says what's next there, from the League status bar ('Make your picks ›', then 'See mates' picks ›')", () => {
  const { d } = sandbox({ view: "home" });
  seeded(d);
  d.darts.summary.DDDDDD.days = [{ day: 2, dayNumber: 2, date: "2026-12-12", published: true, count: 2, rule: { count: 2 } }];
  d.darts.sports = [{ id: "football", name: "Football", emoji: "⚽", skin: {} }, { id: "darts", name: "Darts", emoji: "🎯", skin: { header: "#16181D", accent: "#E2231A" } }];
  let html = d.sportHomeView();
  assert.match(html, /data-sport="darts"[^>]*aria-label="Darts\. Make your picks"><span class="sport-emoji"[^>]*>🎯<\/span><span class="sport-name">Darts<\/span><span class="sport-next" aria-hidden="true">Make your picks ›<\/span>/);
  const dv = d.darts.day["DDDDDD:2"];
  dv.myPicks = { [dv.matches[0].id]: { a: 3, b: 0 }, [dv.matches[1].id]: { a: 3, b: 1 } };
  dv.sessions = dv.sessions.map((s) => ({ ...s, locked: true }));
  html = d.sportHomeView();
  assert.match(html, /<span class="sport-next" aria-hidden="true">See mates' picks ›<\/span>/);
  // No darts league: just the name.
  d.darts.me.leagues = [];
  assert.doesNotMatch(d.sportHomeView(), /data-sport="darts"[^>]*>[^]*?sport-next[^]*?<\/button>(?![^]*data-sport)/);
});

// --- 1.12.2 build 73 (Adam, 11 Dec) ------------------------------------------

test("build 73 · League: the top pill is 'Day'; one day alone has no dots, two or more do", () => {
  const { d } = sandbox({ view: "league" });
  seeded(d);
  // 1.12.3 · 1: League opens on Tournament; Day is one tap away.
  assert.match(d.dartsLeagueView(), /data-darts-tab="tournament" aria-pressed="true">Tournament<\/button>/);
  d.darts.tableTab = "tonight";
  const html = d.dartsLeagueView();
  assert.match(html, /data-darts-tab="tonight" aria-pressed="true">Day<\/button>/);
  assert.doesNotMatch(html, /data-darts-tab="tonight"[^>]*>Day \d/);
  const one = d.dayStrip({ days: [{ day: 1, dayNumber: 1, date: "2026-12-11", published: true, count: 4 }] }, "DDDDDD", { compact: true, selected: 1, attr: "data-darts-lday" });
  assert.doesNotMatch(one, /dk-dots|dk-dotp/);
  assert.match(one, /dk-dstrip-wrap is-compact is-single/);
  const two = d.dayStrip(d.darts.summary.DDDDDD, "DDDDDD", { compact: true, selected: 2, attr: "data-darts-lday" });
  assert.equal((two.match(/class="dk-dotp/g) || []).length, 2);
});

test("build 73 · darts links row: the admin gets '✎ Edit Day N's matches · until …' | '👥 Who's in ›' with a divider; a member '👥 Who's in · every match ›' alone", () => {
  const html = (league) => { const { d } = sandbox({ view: "league" }); seeded(d, day({ canSwap: true }), league); return d.dartsLeagueView(); };
  const a = html({ code: "DDDDDD", name: "Oche Club", isAdmin: true, owner: "me" });
  assert.match(a, /<div class="lsb-links is-two"><button type="button" class="lsb-edit is-darts" data-darts-picker="2"[^>]*><span aria-hidden="true">✎ Edit Day 2's matches<span class="lsb-until"> · until (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d<\/span><\/span><\/button><span class="lsb-div" aria-hidden="true"><\/span><button type="button" class="lsb-whos is-darts" data-darts-whos-all="2" aria-label="Who's in, every match"><span aria-hidden="true">👥 Who's in ›<\/span><\/button><\/div>/);
  const m = html(undefined);
  assert.match(m, /<div class="lsb-links"><button type="button" class="lsb-whos is-darts" data-darts-whos-all="2"[^>]*><span aria-hidden="true">👥 Who's in · every match ›<\/span><\/button><\/div>/);
  assert.doesNotMatch(m, /lsb-edit|lsb-div|is-two/);
  // Under way: still Who's in, never Edit.
  const lockedA = day().sessions.map((x, i) => (i === 0 ? { ...x, locked: true } : x));
  const { d } = sandbox({ view: "league" });
  seeded(d, day({ sessions: lockedA, myPicks: { "worlds-2027-005": { a: 3, b: 0 }, "worlds-2027-009": { a: 3, b: 1 } }, canSwap: true }), { code: "DDDDDD", name: "Oche Club", isAdmin: true, owner: "me" });
  const u = d.dartsLeagueView();
  assert.match(u, /lsb-mates/);
  assert.match(u, /👥 Who's in · every match ›/);
});

test("build 73 · darts 'Who's in · every match': the day's matches, each 'N/M in ›' (live shape: names before the lock, rows after), opening the darts Who's in; back returns to the list, then League", () => {
  const { d, dom } = sandbox({ view: "league" });
  const lockedA = day().sessions.map((x, i) => (i === 0 ? { ...x, locked: true } : x));
  // The live server: a locked match's mates are rows (without me), an open one's names who picked (with me).
  seeded(d, day({ sessions: lockedA, matches: day().matches.map((m, i) => (i === 0 ? { ...m, locked: true } : m)),
    myPicks: { "worlds-2027-005": { a: 3, b: 0 } },
    mates: { "worlds-2027-005": [{ uid: "o1", nick: "Kav", a: 3, b: 1 }, { uid: "x", nick: "Duey", a: null, b: null, missed: true }], "worlds-2027-009": { count: 2, picked: ["o1", "x"] } } }));
  d.darts.summary.DDDDDD.members = [{ uid: "me", nick: "Taff" }, { uid: "o1", nick: "Kav" }, { uid: "x", nick: "Duey" }];
  dom.window.document.getElementById("app").innerHTML = d.dartsLeagueView();
  dom.window.document.querySelector("[data-darts-whos-all]").click();
  assert.equal(d.darts.whosList, 2);
  const list = d.dartsView("league");
  assert.match(list, /class="admin-live-d2 dk-whos-list"/);
  assert.match(list, /DAY 2'S MATCHES · WHO'S IN/);
  assert.match(list, /<span class="live-time">12:30<\/span>.*Ian White.*data-darts-whos="worlds-2027-005"[^>]*><span aria-hidden="true">2\/3 in ›/s);
  assert.match(list, /<span class="live-time">19:00<\/span>.*Luke Littler.*data-darts-whos="worlds-2027-009"[^>]*><span aria-hidden="true">2\/3 in ›/s);
  assert.ok(list.indexOf("12:30") < list.indexOf("19:00"));
  dom.window.document.getElementById("app").innerHTML = list;
  dom.window.document.querySelector('[data-darts-whos="worlds-2027-009"]').click();
  assert.equal(d.darts.whosIn, "worlds-2027-009");
  const whos = d.dartsView("league");
  assert.match(whos, /dk-whos/);
  assert.match(whos, /2 of 3 picked/);
  assert.match(d.dartsTabHeaderHtml("league"), /data-darts-whos-back[^>]*><span aria-hidden="true">‹ Matches<\/span>/);
  dom.window.document.getElementById("app").innerHTML = d.dartsTabHeaderHtml("league");   // the back is the header's
  dom.window.document.querySelector("[data-darts-whos-back]").click();
  assert.equal(d.darts.whosIn, null);
  assert.match(d.dartsView("league"), /dk-whos-list/);
  dom.window.document.getElementById("app").innerHTML = d.dartsView("league");
  dom.window.document.querySelector("[data-darts-whos-list-close]").click();
  assert.equal(d.darts.whosList, null);
  assert.match(d.dartsView("league"), /dk-league/);
});

test("build 74 · darts 'Who's in · every match' is football's live screen: hero 'Day N is live ✓ · N matches · N players' (locked: 'Day N · as it stands'), the admin's 'Edit line-up ›' before the cut-off, footer 'N of M picked · Hidden until …' + 'Who's in ›' (all locked: 'All picks revealed')", () => {
  const members = [{ uid: "me", nick: "Taff" }, { uid: "o1", nick: "Kav" }, { uid: "x", nick: "Duey" }];
  const admin = { code: "DDDDDD", name: "Oche Club", isAdmin: true, owner: "me" };
  const list = (dv, league) => { const { d } = sandbox({ view: "league" }); seeded(d, dv, league); d.darts.summary.DDDDDD.members = members; d.darts.whosList = 2; return d.dartsView("league"); };
  // Before the lock, the admin, before the cut-off.
  let h = list(day({ canSwap: true }), admin);
  assert.match(h, /<div class="live-hero dk-live-hero"><span class="live-tick" aria-hidden="true">✓<\/span><div><div class="live-big">Day 2 is live<\/div><div class="live-sub">2 matches · 3 players<\/div>/);
  assert.match(h, /class="live-card-head"><span>DAY 2'S MATCHES · WHO'S IN<\/span><button type="button" class="link-d" data-darts-picker="2">Edit line-up ›<\/button>/);
  assert.match(h, /<div class="admin-live-big">2 of 3 picked<\/div><div class="admin-live-sub">Hidden until (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d<\/div>/);
  assert.match(h, /data-darts-whos="worlds-2027-005"[^>]*><span class="cta-d-main" aria-hidden="true">Who's in ›/);
  assert.ok(h.indexOf("live-hero") < h.indexOf("live-games") && h.indexOf("live-games") < h.indexOf("dk-live-foot"));
  // A member, or past the cut-off: no Edit line-up.
  assert.doesNotMatch(list(day({ canSwap: true }), undefined), /Edit line-up/);
  assert.doesNotMatch(list(day({ canSwap: false, canPublish: false }), admin), /Edit line-up/);
  // The afternoon locked: "as it stands", no tick; the footer moves to the evening's match.
  const lockedA = day().sessions.map((x, i) => (i === 0 ? { ...x, locked: true } : x));
  h = list(day({ sessions: lockedA, matches: day().matches.map((m, i) => (i === 0 ? { ...m, locked: true } : m)) }), admin);
  assert.match(h, /<div class="live-hero dk-live-hero is-locked"><div><div class="live-big">Day 2 · as it stands<\/div>/);
  assert.match(h, /<div class="admin-live-big">3 of 3 picked<\/div>/);
  assert.match(h, /class="cta-d is-small dk-cta-small" data-darts-whos="worlds-2027-009"/);
  // Everything locked: "All picks revealed".
  const allLocked = day().sessions.map((x) => ({ ...x, locked: true }));
  h = list(day({ sessions: allLocked, locked: true, matches: day().matches.map((m) => ({ ...m, locked: true })) }), admin);
  assert.match(h, /<div class="admin-live-big">All picks revealed<\/div><div class="admin-live-sub">Every match locked<\/div>/);
  assert.doesNotMatch(h, /Hidden until/);
  assert.match(h, /data-darts-mates="2"><span class="cta-d-main">See picks ›/);
});

// --- 1.12.3 build 77: Round 2 onwards picks with football's − / + steppers -------------

const r2 = (over = {}) => ({ id: "worlds-2027-070", no: 70, round: 2, needSets: 3, bestOf: 5, session: "2026-12-12-E", sessionName: "Evening", sessionStart: "19:00", order: 2, tournamentDay: "2026-12-12", status: "scheduled", p1: { name: "Luke Littler", seed: 1 }, p2: { name: "Gian van Veen", seed: 9 }, locked: false, void: false, ...over });
function seededR2(d, m, myPicks = {}) {
  const dv = day();
  dv.matches = [...dv.matches, m];
  dv.myPicks = { ...dv.myPicks, ...myPicks };
  dv.mates[m.id] = { count: 0 };
  seeded(d, dv);
  d.darts.matchOpen = m.id;
}

test("build 77 · the cap: a player on the target holds the other at target−1; nobody goes below 0 or above the target", () => {
  const { d } = sandbox();
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(d.stepCaps(0, 0, 3)), { a: 3, b: 3 });
  assert.deepEqual(plain(d.stepCaps(3, 1, 3)), { a: 3, b: 2 });
  assert.deepEqual(plain(d.stepCaps(2, 4, 4)), { a: 3, b: 4 });
  assert.deepEqual(plain(d.stepCaps(7, 6, 7)), { a: 7, b: 6 });
  // − at 0 stays 0; + at the cap stays put; + up to the target, then the other stops one short.
  assert.deepEqual(plain(d.stepApply(null, "a", -1, 3)), { a: 0, b: 0 });
  assert.deepEqual(plain(d.stepApply({ a: 3, b: 0 }, "a", 1, 3)), { a: 3, b: 0 });
  assert.deepEqual(plain(d.stepApply({ a: 2, b: 0 }, "a", 1, 3)), { a: 3, b: 0 });
  assert.deepEqual(plain(d.stepApply({ a: 3, b: 2 }, "b", 1, 3)), { a: 3, b: 2 }, "the other player caps at N−1");
  assert.deepEqual(plain(d.stepApply({ a: 3, b: 2 }, "a", -1, 3)), { a: 2, b: 2 });
  assert.deepEqual(plain(d.stepApply({ a: 2, b: 2 }, "b", 1, 3)), { a: 2, b: 3 }, "then the other can win it");
  assert.deepEqual(plain(d.stepApply({ a: 7, b: 5 }, "b", 1, 7)), { a: 7, b: 6 });
  assert.deepEqual(plain(d.stepApply({ a: 7, b: 6 }, "b", 1, 7)), { a: 7, b: 6 });
});

test("build 77 · valid only when exactly one player reaches the target", () => {
  const { d } = sandbox();
  for (const [a, b] of [[3, 0], [3, 2], [0, 3], [2, 3]]) assert.equal(d.stepValid(a, b, 3), true, `${a}–${b}`);
  for (const [a, b] of [[0, 0], [2, 2], [2, 1], [3, 3], [4, 0], [-1, 3], [1.5, 3]]) assert.equal(d.stepValid(a, b, 3), false, `${a}–${b}`);
  assert.equal(d.stepValid(7, 6, 7), true);
  assert.equal(d.stepValid(6, 6, 7), false);
  const m = { p1: { name: "Luke Littler" }, p2: { name: "Gian van Veen" } };
  assert.equal(d.stepHelp(m, 0, 0, 3), "One player needs 3 sets to win");
  assert.equal(d.stepHelp(m, 2, 2, 4), "One player needs 4 sets to win");
  assert.equal(d.stepHelp(m, 3, 1, 3), "Your pick: Luke Littler 3–1");
  assert.equal(d.stepHelp(m, 6, 7, 7), "Your pick: Gian van Veen 7–6");
});

test("build 77 · the target: the match's own needSets, else the round's (R1–R2 3, R3–R4 4, QF 5, SF 6, Final 7); only Round 1 keeps the grid", () => {
  const { d } = sandbox();
  assert.equal(d.dartsTarget({ round: 7, needSets: 7 }), 7);
  assert.equal(d.dartsTarget({ round: 3, needSets: 5 }), 5, "the feed's format wins");
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((round) => d.dartsTarget({ round })), [3, 3, 4, 4, 5, 6, 7]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((round) => d.dartsUsesSteppers({ round })), [false, true, true, true, true, true, true]);
  assert.equal(d.dartsUsesSteppers({}), false, "no round: the grid, as before");
});

test("build 77 · Round 1 is unchanged: six chips, no steppers", () => {
  const { d } = sandbox({ view: "picks" });
  seeded(d);
  d.darts.matchOpen = "worlds-2027-009";
  const html = d.dartsMatchView();
  assert.equal((html.match(/data-darts-select=/g) || []).length, 6);
  assert.match(html, /PICK THE SCORE IN SETS/);
  assert.doesNotMatch(html, /data-dk-step|dk-step-help/);
});

test("build 77 · Round 2: steppers beside each set box from 0–0, − off at 0, the helper line, and no save until valid", () => {
  const { d } = sandbox({ view: "picks" });
  const m = r2();
  seededR2(d, m);
  let html = d.dartsMatchView();
  assert.doesNotMatch(html, /data-darts-select=|PICK THE SCORE IN SETS/);
  assert.equal((html.match(/data-dk-step=/g) || []).length, 4);
  assert.match(html, /class="pd-step dk-step" data-dk-step="worlds-2027-070,a,-1"[^>]* disabled>−</);
  assert.match(html, /data-dk-step="worlds-2027-070,a,1"[^>]*>\+</);
  assert.doesNotMatch(html, /data-dk-step="worlds-2027-070,a,1"[^>]* disabled/);
  assert.match(html, /Luke Littler <span class="dk-seed">\[1\]<\/span><\/span><span class="dk-steps"[^>]*>.*?<span class="dk-bx is-big" data-dk-value="a">0<\/span>/);
  assert.match(html, /Round 2 · First to 3 sets/);
  assert.match(html, /<p class="dk-step-help" role="status">One player needs 3 sets to win<\/p>/);
  assert.match(html, /Tap \+ or −<span class="dk-wide"> to set each score<\/span><span class="dk-narrow"> to pick<\/span>/);
  assert.match(html, /data-darts-lock="worlds-2027-070" disabled>Lock it in</);
  d.darts.draft = { matchId: m.id, a: 3, b: 2 };
  html = d.dartsMatchView();
  assert.match(html, /<p class="dk-step-help is-valid" role="status">Your pick: Luke Littler 3–2<\/p>/);
  assert.match(html, /data-darts-lock="worlds-2027-070">Lock it in</);
  assert.match(html, /data-dk-step="worlds-2027-070,a,1"[^>]* disabled>\+</, "+ off at the target");
  assert.match(html, /data-dk-step="worlds-2027-070,b,1"[^>]* disabled>\+</, "+ off at N−1 for the other");
});

test("build 77 · a stepper pick saves in the grid's format ({ a, b } to /darts/pick); an invalid one is never sent", async () => {
  const { d, calls } = sandbox({ view: "picks", api: async (path) => (path === "/darts/pick" ? { ok: true } : {}) });
  const m = r2({ round: 3, needSets: 4 });
  seededR2(d, m);
  d.darts.draft = { matchId: m.id, a: 2, b: 2 };
  await d.dartsLockIn(m.id);
  assert.equal(calls.filter((c) => c[1] === "/darts/pick").length, 0);
  d.darts.draft = { matchId: m.id, a: 1, b: 4 };
  await d.dartsLockIn(m.id);
  const saved = calls.filter((c) => c[1] === "/darts/pick");
  assert.equal(saved.length, 1);
  assert.deepEqual(J({ matchId: saved[0][2].matchId, a: saved[0][2].a, b: saved[0][2].b }), { matchId: m.id, a: 1, b: 4 });
  assert.deepEqual(Object.keys(saved[0][2]).sort(), ["a", "b", "code", "matchId", "uid"]);
});

test("build 77 · an existing pick prefills the steppers (Update pick); a locked match shows the pick read-only, no steppers", () => {
  const { d } = sandbox({ view: "picks" });
  const m = r2({ round: 7, needSets: 7, roundLabel: "F" });
  seededR2(d, m, { [m.id]: { a: 7, b: 6 } });
  let html = d.dartsMatchView();
  assert.match(html, /data-dk-value="a">7<.*data-dk-value="b">6</s);
  assert.match(html, /Final · First to 7 sets/);
  assert.match(html, /Your pick: Luke Littler 7–6/);
  assert.match(html, /data-darts-lock="worlds-2027-070">Update pick</);
  m.locked = true;
  html = d.dartsMatchView();
  assert.doesNotMatch(html, /data-dk-step|dk-step-help/);
  assert.match(html, /<span class="dk-bx is-big">7<\/span>.*<span class="dk-bx is-big">6<\/span>/s);
  assert.match(html, /Your pick 7–6/);
  assert.match(html, /Back to my picks/);
});

test("build 77 · a stepper tap goes through the darts click handler (never football's data-score-step)", () => {
  assert.match(SRC, /on\("\[data-dk-step\]"\)/);
  assert.match(SRC, /darts\.draft = \{ matchId, \.\.\.stepApply\(from, side, Number\(delta\), dartsTarget\(m\)\) \};/);
  assert.doesNotMatch(SRC, /data-score-step/);
  assert.match(CSS, /\.dk-steps \.pd-step:disabled \{ opacity: \.35;/);
});

test("build 77 · taps on the real buttons: + to the target, the other's + stops at N−1, − at 0 does nothing; locked ignores taps", () => {
  const { d, ctx, dom } = sandbox({ view: "picks" });
  const m = r2({ round: 3, needSets: 4 });
  seededR2(d, m);
  const app = dom.window.document.getElementById("app");
  ctx.render = () => { app.innerHTML = d.dartsMatchView(); };
  ctx.render();
  const tap = (side, delta) => app.querySelector(`[data-dk-step="${m.id},${side},${delta}"]`).dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const shown = () => [...app.querySelectorAll("[data-dk-value]")].map((el) => Number(el.textContent));
  tap("a", -1);
  assert.deepEqual(shown(), [0, 0]);
  for (let i = 0; i < 6; i++) tap("a", 1);
  assert.deepEqual(shown(), [4, 0]);
  for (let i = 0; i < 6; i++) tap("b", 1);
  assert.deepEqual(shown(), [4, 3]);
  assert.match(app.querySelector(".dk-step-help").textContent, /^Your pick: Luke Littler 4–3$/);
  assert.equal(app.querySelector("[data-darts-lock]").disabled, false);
  tap("a", -1);
  assert.deepEqual(shown(), [3, 3]);
  assert.equal(app.querySelector(".dk-step-help").textContent, "One player needs 4 sets to win");
  assert.equal(app.querySelector("[data-darts-lock]").disabled, true);
});
