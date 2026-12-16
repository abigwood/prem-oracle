// 1.12.3 (Adam + Ally's live feedback, 15 Dec): League's default tabs, "Mates' picks"
// for both sports, every mate on football's match picks, and image-only shares.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { sourceOf, load } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { buildScenario } from "../scripts/sim/scenario.mjs";

const APP = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const DARTS = readFileSync(new URL("../darts.js", import.meta.url), "utf8");
const text = (el) => (el?.textContent || "").replace(/\s+/g, " ").trim();
/** A row's cells, spaced (the markup has no spaces between spans). */
const cells = (el) => [...el.children].map(text).filter(Boolean).join(" ");

async function full() {
  const { s, enrol } = await buildScenario("s3r", { log: () => {} });
  await enrol("t123");
  const storage = { prem_oracle_uid: "t123", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA", "BBBBBB", "CCCCCC", "DDDDDD"]),
    prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:t123": "1" };
  return { s, storage };
}

// --- 1 · League's default tab --------------------------------------------------------

test("1.12.3 · 1: football League opens on Season; This week is one tap away and is remembered for the session (memory only, never stored)", async () => {
  const { s, storage } = await full();
  const d = await bootDevice(s, { storage });
  await d.tap('.bottom-nav [data-view="league"]');
  await d.settle();
  const on = () => d.doc.querySelector('.board-pill[aria-pressed="true"]')?.dataset.board;
  assert.equal(on(), "season");
  assert.equal(d.doc.querySelector(".board-share").dataset.shareBoard, "season");
  await d.tap('[data-board="week"]');
  assert.equal(on(), "week");
  await d.tap('.bottom-nav [data-view="picks"]');
  await d.tap('.bottom-nav [data-view="league"]');
  await d.settle();
  assert.equal(on(), "week", "the last choice stands for the session");
  assert.ok(!Object.keys(d.win.localStorage).some((k) => /board/i.test(k) && d.win.localStorage.getItem(k) === "week"), "not written to storage");
  assert.match(APP, /\nlet leagueBoard = "season";/);
  d.close();
});

// --- the darts sandbox (darts.js alone, football's pieces stubbed) ---------------------

function dartsBox({ now = Date.parse("2026-12-12T20:00:00Z") } = {}) {
  class D extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } }
  const dom = new JSDOM("<!doctype html><body><main id=app></main></body>", { url: "https://abigwood.github.io/prem-oracle/" });
  const store = new Map();
  const calls = [];
  const lift = (name) => APP.match(new RegExp(`\\nfunction ${name}\\([\\s\\S]*?\\n}\\n`))[0];
  const ctx = {
    window: dom.window, document: dom.window.document, location: dom.window.location,
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    URL, Intl, Date: D, Math, JSON, Promise, Set, Map, Number, String, Array, Object, console, setInterval: () => 0, setTimeout,
    currentView: "picks", playerName: "Adam", leagueCodes: [], launchRouted: false, inviteCopiedAt: 0, API: "https://api.test",
    STORAGE: { recovery: "prem_oracle_recovery", name: "prem_oracle_name" },
    normaliseView: (v) => v, escapeHTML: (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
    uid: () => "me", render: () => {}, flash: () => "", setFlash: (m) => calls.push(["flash", m]),
    shareNow: (x) => calls.push(["shareNow", x]), navigateToView: (v) => calls.push(["nav", v]),
    isNativeApp: () => true, WEB_BASE: "https://abigwood.github.io/prem-oracle/",
    api: async (path) => { calls.push(["GET", path]); return {}; },
  };
  vm.createContext(ctx);
  vm.runInContext(`${["movementD", "leagueStatusBarD"].map(lift).join("\n")}\n${DARTS}\n;globalThis.__d = { darts, setSport, dartsView, dartsTabHeaderHtml, dartsMatesPicksView, dartsPicksView, dartsLeagueView, dartsWhosListView, dartsStatusModel, openDartsMatesPicks, dartsShareCard, dartsShareTable, dartsShareMatch, dartsShareMyDay };`, ctx);
  return { d: ctx.__d, ctx, calls };
}

const P = (name, country = "ENG") => ({ name, country });
/** Day 2: the afternoon locked and played (3–1, a result), the evening still to lock at 19:00 tomorrow-ish. */
function dayView({ eveningLocked = false } = {}) {
  return {
    day: 2, dayNumber: 2, date: "2026-12-12", locked: false,
    sessions: [{ session: "afternoon", start: "12:30", lockUtc: "2026-12-12T12:30:00Z", locked: true },
      { session: "evening", start: "19:00", lockUtc: "2026-12-13T19:00:00Z", locked: eveningLocked }],
    matches: [
      { id: "m1", order: 1, round: 1, needSets: 3, session: "afternoon", sessionStart: "12:30", locked: true, status: "final", s1: 3, s2: 1, p1: P("Ian White"), p2: P("Kam Weng Cheng", "HKG") },
      { id: "m2", order: 2, round: 1, needSets: 3, session: "evening", sessionStart: "19:00", locked: eveningLocked, status: "upcoming", p1: P("Luke Littler"), p2: P("Christian Kist", "NED") },
    ],
    myPicks: { m1: { a: 3, b: 0, points: 2, exact: false }, m2: { a: 3, b: 1 } },
    mates: {
      m1: [{ uid: "o1", nick: "Biggers", a: 3, b: 1, points: 5, exact: true }, { uid: "x", nick: "Kav", a: null, b: null, points: null, missed: true }],
      m2: eveningLocked ? [{ uid: "o1", nick: "Biggers", a: 3, b: 2 }, { uid: "x", nick: "Kav", a: 1, b: 3 }] : { count: 2, picked: ["me", "o1"] },
    },
  };
}
function seed(d, dv = dayView()) {
  d.setSport("darts");
  d.darts.me = { leagues: [{ code: "DDDDDD", name: "Oche Club", isAdmin: false, owner: "o1" }], canAddDarts: [], event: { name: "the Worlds" } };
  d.darts.summary.DDDDDD = { days: [{ day: 2, dayNumber: 2, date: "2026-12-12", published: true, count: 2 }], members: [{ uid: "me", nick: "Adam" }, { uid: "o1", nick: "Biggers" }, { uid: "x", nick: "Kav" }] };
  d.darts.selDay = 2;
  d.darts.day["DDDDDD:2"] = dv;
}

test("1.12.3 · 1: darts League opens on Tournament (the main table); Day is one tap away; the choice is kept in memory only", () => {
  const { d } = dartsBox();
  seed(d);
  assert.equal(d.darts.tableTab, "tournament");
  assert.match(d.dartsLeagueView(), /data-darts-tab="tournament" aria-pressed="true">Tournament</);
  assert.match(DARTS, /tableTab: "tournament",/);
  assert.doesNotMatch(DARTS, /localStorage\.setItem\([^)]*tableTab/);
});

// --- 2 · Mates' picks (darts) ----------------------------------------------------------

test("1.12.3 · 2: darts 'See mates' picks ›' (My Picks, League's status bar, Who's in's 'See picks ›') opens Mates' picks for that day — never the League table", () => {
  const { d } = dartsBox();
  seed(d);
  assert.match(d.dartsPicksView(), /<button type="button" class="dk-cta" data-darts-mates="2">See mates' picks ›<\/button>/);
  assert.doesNotMatch(d.dartsPicksView(), /data-view="league">See mates' picks/);
  assert.equal(d.dartsStatusModel("DDDDDD", dayView(), { isAdmin: false }).attrs, 'data-darts-mates="2"');
});

test("1.12.3 · 2: darts Mates' picks before the evening lock — the locked match with everyone's pick, result and points (you highlighted); the other 'Picks hidden until …', no picks", () => {
  const { d, calls } = dartsBox();
  seed(d);
  d.openDartsMatesPicks(2);
  assert.deepEqual(calls.find((c) => c[0] === "nav"), ["nav", "picks"]);
  assert.equal(d.darts.matesDay, 2);
  assert.match(d.dartsTabHeaderHtml("picks"), /data-darts-mates-close aria-label="Back to My Picks"><span aria-hidden="true">‹ My Picks<\/span><\/button>\s*<span class="tab-title">Mates' picks<\/span>/);
  const html = d.dartsView("picks");
  const doc = new JSDOM(html).window.document;
  assert.match(text(doc.querySelector(".dk-mp-top")), /^Day 2 · 1 of 2 matches locked$/);
  const [first, second] = doc.querySelectorAll(".dk-mp");
  // Locked: the result, everyone (me included, highlighted), points; a no-pick scores 0 once final.
  assert.match(cells(first.querySelector(".dk-mp-players")), /Ian White 3–1 .*Kam Weng Cheng/);
  const rows = [...first.querySelectorAll(".dk-rrow")].map(cells);
  assert.deepEqual(rows, ["Biggers 3–1 🎯 +5", "Adam (you) 3–0 +2", "Kav No pick 0"]);
  assert.ok(first.querySelector(".dk-rrow.is-you"));
  assert.match(text(first.querySelector(".dk-lb")), /EVERYONE'S PICKS · 2 OF 3/);
  // Not locked: nothing but when they show.
  assert.ok(second.classList.contains("is-hidden"));
  assert.match(text(second), /🔒 Picks hidden until Sun 19:00/);
  assert.equal(second.querySelector(".dk-rrow"), null, "no picks before the lock — not even mine");
});

test("1.12.3 · 2: darts Mates' picks after every lock — both matches' picks; '‹ My Picks' closes it; a darts tab tap clears it", () => {
  const { d } = dartsBox({ now: Date.parse("2026-12-13T20:00:00Z") });
  seed(d, dayView({ eveningLocked: true }));
  d.openDartsMatesPicks(2);
  const doc = new JSDOM(d.dartsView("picks")).window.document;
  assert.equal(doc.querySelectorAll(".dk-mp.is-hidden").length, 0);
  const second = doc.querySelectorAll(".dk-mp")[1];
  assert.deepEqual([...second.querySelectorAll(".dk-rrow")].map(cells), ["Adam (you) 3–1", "Biggers 3–2", "Kav 1–3"], "you first, then by name, until results");
  d.darts.matesDay = null;   // what data-darts-mates-close does
  assert.doesNotMatch(d.dartsView("picks"), /dk-mates-picks/);
});

test("1.12.3 · 2: football Mates' picks — a game still to lock says 'Picks hidden until <time>' and shows no rows; a locked one shows every member, you highlighted", () => {
  const b = load(["matesPicksGameD", "scoredPickRows", "pickPointsSummary", "dayTime", "ukPart", "crestD"], {
    uid: () => "me", escapeHTML: (v) => String(v), matchweekRowState: () => "open", finalScore: () => null,
    pointsBadge: () => "", scorePickLocal: () => ({ pts: 0, exact: false }),
  });
  const fx = { id: "f1", player1: "Fulham", player2: "Chelsea", startAt: "2026-12-19T15:00:00Z" };
  const later = b.matesPicksGameD(fx, { id: "f1", lockAt: fx.startAt, revealed: false }, Date.parse("2026-12-19T10:00:00Z"));
  assert.match(later, /class="mp-game is-hidden"/);
  assert.match(later, /🔒 Picks hidden until Sat 15:00/);
  assert.doesNotMatch(later, /sheet-d-row/);
  const picks = Array.from({ length: 13 }, (_, i) => ({ uid: i ? `u${i}` : "me", nick: i ? `Mate ${String(i).padStart(2, "0")}` : "Taff", p1: i % 3, p2: 1 }));
  const open = b.matesPicksGameD(fx, { id: "f1", lockAt: fx.startAt, revealed: true, picks }, Date.parse("2026-12-19T15:30:00Z"));
  assert.equal((open.match(/class="sheet-d-row/g) || []).length, 13, "all 13, never '+N more'");
  assert.match(open, /<div class="sheet-d-list mp-list"><div class="sheet-d-row is-you"><span class="sheet-d-name">Taff \(you\)<\/span>/, "no result yet: you lead the list");
  assert.doesNotMatch(open, /more mate/);
});

// --- 3 · every mate on football's match picks ------------------------------------------

test("1.12.3 · 3: no '+N more mates' on any football match's picks; the lists scroll inside their card", () => {
  for (const fn of ["matchdayRowList", "revealCardView", "matesPicksGameD", "resultsSheetD"]) assert.doesNotMatch(sourceOf(fn), /more mate/, fn);
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(css, /\.md-rows\.md-scroll \{ max-height: 420px; overflow-y: auto;/);
  assert.match(css, /\.mp-list \{ flex: none; max-height: 360px; \}/);
  // At 320pt a long summary leaves no room for the PICKS & POINTS tag: the tag goes, the words stay.
  assert.match(css, /@media \(max-width: 359px\) \{ \.sheet-d-sumrow > \.sheet-d-tag \{ display: none; \} \}/);
});

// --- SHARES: the picture only, everywhere ------------------------------------------------

test("shares · the native primitive hands iOS the image file(s) ONLY — Share.share({ files }), no title, text, url or dialogTitle", async () => {
  const shared = [];
  const b = load(["shareCardNatively", "cardShareFailed"], {
    window: { Capacitor: { Plugins: {
      Filesystem: { writeFile: async () => {}, getUri: async (f) => ({ uri: `file:///cache/${f.path}` }) },
      Share: { share: async (data) => { shared.push(data); } },
    } } },
    setFlash: () => {}, render: () => {},
  });
  await b.shareCardNatively([{ filename: "a.png", base64: "AAAA" }, { filename: "b.png", base64: "BBBB" }]);
  assert.equal(shared.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(shared[0])), { files: ["file:///cache/a.png", "file:///cache/b.png"] });
});

test("shares · a failed picture is said on screen — never swapped for typed text", async () => {
  const flashes = [];
  const sent = [];
  const b = load(["shareCardNatively", "cardShareFailed"], {
    window: { Capacitor: { Plugins: {
      Filesystem: { writeFile: async () => { throw new Error("disk full"); }, getUri: async () => ({}) },
      Share: { share: async (d) => sent.push(d) },
    } } },
    setFlash: (m) => flashes.push(m), render: () => {}, shareNow: (x) => sent.push(x),
  });
  await b.shareCardNatively([{ filename: "a.png", base64: "AAAA" }]);
  assert.deepEqual(sent, []);
  assert.deepEqual(flashes, ["Couldn't share the picture. Try again."]);
});

test("shares · the web primitive calls navigator.share({ files }) only", () => {
  const sent = [];
  const file = { name: "a.png" };
  const b = load(["shareCardFile"], {
    isNativeApp: () => false, shareCardNatively: () => assert.fail("native on the web"),
    navigator: { canShare: () => true, share: (d) => { sent.push(d); return Promise.resolve(); } },
    downloadCard: () => assert.fail("downloaded"), setFlash: () => {},
  });
  b.shareCardFile([{ file }]);
  assert.equal(sent.length, 1);
  assert.deepEqual(Object.keys(sent[0]), ["files"]);
  assert.equal(sent[0].files[0], file);
});

// One per football share path: the call into the sheet is the image(s) alone.
const FOOTBALL_PATHS = [
  ["League table — This week / Season / 🏆 Cabinet (League's ⇧ Share)", "shareBoardNow", /shareCardFile\(\[cardPng\(canvas, `prem-oracle-\$\{board\}-\$\{code\}\.png`\)\]\);/],
  ["Week card / Season table / champion (the export card)", "shareCardNow", /shareCardFile\(\[png\]\);/],
  ["Scorecard (a day's)", "shareScorecardNow", /shareCardFile\(\[cardPng\(plan\.page\(0\), nameFor\(0\)\)\]\);/],
  ["Share picks (Everyone's picks, the reveal)", "shareRevealNow", /shareCardFile\(\[cardPng\(canvas, `prem-oracle-picks-\$\{pair\.fixture\.id\}\.png`\)\]\);/],
  ["Match result (item 15)", "shareResultNow", /shareCardFile\(\[cardPng\(canvas, `prem-oracle-result-\$\{fixture\.id\}\.png`\)\]\);/],
  ["Match result (the mates' sheet's ⇧ Share)", "shareSheetResult", /if \(png\) shareCardFile\(\[png\]\);\n  else cardShareFailed\(\);/],
  ["My week", "shareMyWeekNow", /shareCardFile\(\[cardPng\(canvas, `prem-oracle-week-/],
  ["Podium", "sharePodiumNow", /shareCardFile\(\[cardPng\(canvas, `prem-oracle-podium-/],
  ["Who's in · Nudge the rest (with its card)", "shareNudge", /\{ shareCardFile\(\[png\]\); return; \}/],
  ["Multi-page tables", "sharePagesSequentially", /shareCardFile\(pages\);/],
];
for (const [what, fn, call] of FOOTBALL_PATHS) {
  test(`shares · football · ${what}: the picture only (${fn})`, () => {
    const src = sourceOf(fn);
    assert.match(src, call);
    // Every hand-off in it takes the image(s) and nothing else.
    for (const m of src.matchAll(/shareCard(?:File|Natively)\(([^\n]*)\)/g)) assert.doesNotMatch(m[1], /title|text|url|caption/, `${fn}: ${m[0]}`);
    assert.doesNotMatch(src, /navigator\.share\(\{[^}]*(title|text|url)/);
  });
}

// One per darts share path: run it, capture what reaches the sheet.
const DARTS_PATHS = [
  ["Day table", (d) => { d.darts.tableTab = "tonight"; d.dartsShareTable(); }],
  ["Tournament table", (d) => { d.darts.tableTab = "tournament"; d.dartsShareTable(); }],
  ["Champion", (d) => { d.darts.tableTab = "tournament"; d.darts.table["DDDDDD:latest"] = { champion: [{ nick: "Adam" }], tournament: { rows: [{ uid: "me", nick: "Adam", total: 9, placeLabel: "1" }] } }; d.dartsShareTable(); }],
  ["Podium", (d) => { d.darts.tableTab = "podiums"; d.darts.summary.DDDDDD.days = [{ day: 2, dayNumber: 2, date: "2026-12-12", settled: true, provisional: false }]; d.darts.table["DDDDDD:2"] = { podium: [{ place: 1, nicks: ["Adam"] }], today: { rows: [] } }; d.dartsShareTable(); }],
  ["Share this match (result + everyone's picks)", (d) => d.dartsShareMatch("m1")],
  ["Share my day (my picks)", (d) => d.dartsShareMyDay()],
];
for (const [what, run] of DARTS_PATHS) {
  test(`shares · darts · ${what}: the picture only`, () => {
    const { d, ctx, calls } = dartsBox();
    seed(d);
    const handed = [];
    for (const k of ["drawDartsTableCard", "drawDartsPodiumCard", "drawDartsChampionCard", "drawDartsMatchCard", "drawDartsMyDayCard"]) ctx[k] = () => ({ card: k });
    ctx.cardPng = (canvas, filename) => ({ filename, canvas });
    ctx.shareCardFile = (...args) => handed.push(args);
    run(d);
    assert.equal(handed.length, 1, "one share");
    assert.equal(handed[0].length, 1, "the image list and NOTHING else (no title/text options)");
    assert.equal(handed[0][0].length, 1);
    assert.match(handed[0][0][0].filename, /^darts-oracle-.+\.png$/);
    assert.equal(calls.filter((c) => c[0] === "shareNow").length, 0, "no text share beside it");
  });
}

test("shares · exceptions with no picture keep their one join link: football 'Invite · CODE' / the share-after-save prompt, darts 'Invite · CODE'", () => {
  assert.match(sourceOf("leagueInvite"), /url, text: `Join my Prem Oracle league \$\{code\} on the web or in the app: \$\{url\}`/);
  assert.match(DARTS, /shareNow\(\{ title: "Darts Oracle", text: `Join my Darts Oracle league for the Worlds\. Code \$\{code\}`, url: dartsInviteLink\(code\) \}\);/);
});

test("shares · every card prints the join code + link ('Join league CODE · link'): football's footers, the Who's in card, darts' footers", () => {
  assert.match(sourceOf("drawCardFooter"), /Join league \$\{model\.code\} · \$\{model\.link\}/);
  assert.match(sourceOf("drawSlimFooter"), /Join league \$\{code\} · \$\{link\}/);
  assert.match(sourceOf("drawWhosInCard"), /Join league \$\{code\} · \$\{inviteLinkFor\(code\)\}/);
  for (const fn of ["drawResultCard", "drawRevealCard", "drawWeekCard", "drawBoardCard"]) assert.match(sourceOf(fn), /drawSlimFooter\(/, fn);
  for (const fn of ["drawWeeklyPage", "drawSeasonPage", "drawPodiumCard"]) assert.match(sourceOf(fn), /drawCardFooter\(/, fn);
  for (const fn of ["drawDartsTableCard", "drawDartsPodiumCard", "drawDartsMyDayCard", "drawDartsChampionCard"]) {
    assert.match(DARTS.slice(DARTS.indexOf(`function ${fn}(`)).split("\n}\n")[0], /dCardFooter\(ctx/, fn);
  }
  assert.match(DARTS.slice(DARTS.indexOf("function drawDartsMatchCard(")).split("\n}\n")[0], /dCardFooterSlim\(ctx/);
  assert.match(DARTS, /`Join league \$\{code\} · \$\{dartsInviteLink\(code\)\}`/);
});

// --- build 76 · football My Picks' "See mates' picks ›" -----------------------------------

function picksBox({ selected = "w2026-12-15", starts = {}, expanded = null } = {}) {
  const fx = (id) => ({ id, player1: "Fulham", player2: "Chelsea", startAt: starts[id] });
  return load(["picksSliceD"], {
    picksRounds: () => ({ open: [{ period: "w2026-12-15" }, { period: "w2026-12-22" }], selected: { period: selected } }),
    lineupIdsFor: (state, period) => (period === "w2026-12-22" ? ["c", "d"] : ["a", "b"]),
    matchweekSlots: () => [], matchweekSlate: () => null, fixtureById: (id) => fx(id), nextLockOf: () => null,
    installNotice: () => "", lockBarD: () => "", yourWeekStripD: () => "", footballWeeksRow: () => "<nav data-weeks></nav>", roundSwitcherD: () => "",
    pickCardD: (slot) => `<div data-card="${slot.id}"></div>`, expandedPickId: expanded, activeLeague: "AAAAAA", resultsSheetId: null, picksSheetD: () => "",
    escapeHTML: (v) => String(v),
  });
}
const past = new Date(Date.now() - 3600e3).toISOString();
const later = new Date(Date.now() + 86400e3).toISOString();

test("build 76: football My Picks — no 'See mates' picks ›' before any game in the week shown has locked", () => {
  const html = picksBox({ starts: { a: later, b: later } }).picksSliceD({ currentPeriod: "w2026-12-15" });
  assert.doesNotMatch(html, /data-mates-picks|See mates' picks/);
});

test("build 76: football My Picks — once one game has locked, darts' bottom button in football green opens that week's Mates' picks", () => {
  const html = picksBox({ starts: { a: past, b: later } }).picksSliceD({ currentPeriod: "w2026-12-15" });
  assert.match(html, /<button type="button" class="cta-d pk-mates-cta" data-mates-picks="w2026-12-15"><span class="cta-d-main">See mates' picks ›<\/span><\/button>/);
  assert.ok(html.indexOf("data-mates-picks") > html.indexOf('data-card="b"'), "at the bottom, under the games");
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(css, /\.cta-d\.pk-mates-cta \{ flex: none; box-sizing: border-box; min-height: 50px; margin-top: 7px; border-bottom-width: 4px; border-radius: 14px;/);
  assert.match(css, /\.cta-d\.pk-mates-cta \.cta-d-main \{ font-size: 1\.0625rem; font-weight: 900; \}/);
});

test("build 76: football My Picks — the week picked on the weeks row is the week the button opens; hidden while a game's detail is open", () => {
  const box = picksBox({ selected: "w2026-12-22", starts: { a: past, b: past, c: past, d: later } });
  assert.match(box.picksSliceD({ currentPeriod: "w2026-12-15" }), /data-mates-picks="w2026-12-22"/);
  const none = picksBox({ selected: "w2026-12-22", starts: { c: later, d: later } }).picksSliceD({ currentPeriod: "w2026-12-15" });
  assert.doesNotMatch(none, /data-mates-picks/, "that week has nothing locked yet");
  const open = picksBox({ starts: { a: past, b: later }, expanded: "b" }).picksSliceD({ currentPeriod: "w2026-12-15" });
  assert.doesNotMatch(open, /data-mates-picks/);
});

test("build 76: football My Picks' button opens the week's Mates' picks on My Picks (‹ My Picks back); darts' own button is unchanged", async () => {
  const { s, storage } = await full();
  const d = await bootDevice(s, { storage });
  await d.tap('.bottom-nav [data-view="picks"]');
  await d.settle();
  const btn = d.doc.querySelector(".pk-mates-cta[data-mates-picks]");
  assert.ok(btn, "the week has kicked off");
  await d.tap(".pk-mates-cta");
  await d.settle(); await d.settle();
  assert.equal(d.activeTab(), "picks");
  assert.equal(d.headerTitle(), "Mates' picks");
  assert.ok(d.doc.querySelector(".mates-picks-d .mp-game"));
  await d.tap("[data-mates-picks-close]");
  assert.ok(d.doc.querySelector(".pk-mates-cta"), "back on My Picks, the button again");
  d.close();
  assert.match(DARTS, /<button type="button" class="dk-cta" data-darts-mates="\$\{dEsc\(view\.day\)\}">See mates' picks ›<\/button>/);
});
