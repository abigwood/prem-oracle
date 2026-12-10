// Build 41 · H3 (docs/build41_spec.md): the share images — 8 (the picks card,
// every mate on one image), 14 (Share my week), 15's tidy (the result card
// fills the frame) and 17 (the League tab's "⇧ Share" pill: week, season,
// Trophy cabinet). All one purple 1080×1920 image through the drawRevealCard
// pipeline, with the PREM ORACLE footer and the join code and link.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, sourceOf } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });
const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const H3 = CSS.slice(CSS.indexOf("Build 41 · H3"));
const LINK = (c) => `https://abigwood.github.io/prem-oracle/?league=${c}`;

function recorder() {
  const marks = [];
  const fills = [];
  const state = { font: "", fillStyle: "", textAlign: "left", globalAlpha: 1 };
  const ctx = new Proxy({
    fillText: (t, x, y) => marks.push({ text: String(t), x, y, fill: state.fillStyle, font: state.font, alpha: state.globalAlpha }),
    measureText: (t) => ({ width: String(t).length * (Number(/(\d+)px/.exec(state.font)?.[1] || 24) * 0.58) }),
    setTransform: () => {}, fillRect: (x, y, w, h) => fills.push({ x, y, w, h, fill: state.fillStyle }),
    save: () => {}, restore: () => {}, beginPath: () => {}, closePath: () => {}, moveTo: () => {}, lineTo: () => {},
    arcTo: () => {}, arc: () => {}, fill: () => {}, stroke: () => {}, clip: () => {}, quadraticCurveTo: () => {},
    createLinearGradient: () => { const g = { stops: [], addColorStop: (o, c) => g.stops.push([o, c]) }; return g; },
  }, { get: (t, k) => (k in t ? t[k] : state[k]), set: (t, k, v) => { state[k] = v; return true; } });
  return { canvas: { width: 0, height: 0, getContext: () => ctx, toDataURL: () => "data:image/png;base64,AAAA" }, marks, fills };
}
const DRAW = ["drawCardSlimHead", "roundTag", "drawCardCrest", "drawCardBadge", "drawSlimFooter", "resultCardLayout", "shortCardHeight", "CARD_H_SQUARE", "CARD_H_45", "RESULT_CARD", "BADGE_STYLE",
  "cardCanvas", "drawFitted", "fitText", "ellipsise", "roundedRect", "cardFont", "CARD", "CARD_W", "CARD_W_PX", "CARD_H_PX", "CARD_PAD",
  "CARD_GAP", "CARD_TYPE_FLOOR", "CARD_PICKS_WASH", "BOARD_GOLD"];
function box(names, stubs = {}) {
  const made = [];
  const b = load([...DRAW, ...names], { inviteLinkFor: LINK, TEAM_MARKERS: {}, ...stubs,
    document: { createElement: () => { const r = recorder(); made.push(r); return r.canvas; } } });
  b.__made = made;
  return b;
}
const LONG = "Bartholomew-Fitzgerald Wolverhampton Wanderers Supporters Club";

// --- 8 · the picks card ---------------------------------------------------------------

test("build 41 · 8: the picks card — slim header (league … MW13; circles · picks locked · N players), every mate, two columns past 22, one image", () => {
  const b = box(["drawRevealCard"]);
  const rows = Array.from({ length: 30 }, (_, i) => ({ nick: i ? `Mate ${i}` : "Taff", you: !i, p1: i % 4, p2: 1, noPick: i === 29 }));
  b.drawRevealCard({ league: { name: "Sports Media Prem", code: "AAAAAA", weekLabel: "Matchweek 13" },
    fixture: { id: "f1", player1: "Manchester United", player2: "Brentford", total: 30, rows } }, rows);
  assert.equal(b.__made.length, 1, "one image");
  const { marks, fills } = b.__made[0];
  const text = marks.map((m) => m.text);
  for (const t of ["Sports Media Prem", "MW13", "picks locked · 30 players", "Taff", "Mate 1", "Mate 28", "No pick", "PREM ORACLE", " · Think you can call it?",
    `Join league AAAAAA · ${LINK("AAAAAA")}`]) assert.ok(text.includes(t), `missing: ${t}`);
  assert.ok(!text.some((t) => /more mate/.test(t)), "every mate is on it: no '+ N more'");
  assert.ok(!text.some((t) => /PREM ORACLE$/.test(t) && t !== "PREM ORACLE"), "no eyebrow over the title");
  assert.ok(!text.includes("1 of 2"), "never split");
  // Two columns: Mate 1 and Mate 16 side by side.
  const x = (t) => marks.find((m) => m.text === t).x;
  assert.ok(x("Mate 16") > x("Mate 1") + 300, "the second column");
  assert.deepEqual(fills[0].fill.stops, [[0, "#180020"], [1, "#420A42"]], "the body (slice E)");
  assert.ok(fills.some((f) => f.fill === "#38003C") && fills.some((f) => f.fill === "#00FF87" && f.h === 8), "header and bar");
  // v1.12.1 · 6: every name alike — no "(you)", no own-name colour.
  assert.ok(!text.some((t) => /\(you\)/.test(t)), "no '(you)'");
  assert.equal(marks.find((m) => m.text === "Taff").fill, marks.find((m) => m.text === "Mate 1").fill, "you, like everyone");
  assert.ok(!text.some((t) => /exact|\+5|got the result/.test(t)), "picks only: no points before a result");
});

test("build 41 · 8: rows come from the round's own reveal (every eligible pick, after lock) when this phone holds it — else the slot's eight + '+N more'", () => {
  const slotRows = Array.from({ length: 8 }, (_, i) => ({ nick: `S${i}`, p1: 1, p2: 0 }));
  const fixture = { id: "f1", total: 12, rows: slotRows };
  const league = { code: "AAAAAA", period: "13" };
  const picks = Array.from({ length: 12 }, (_, i) => ({ uid: i ? `m${i}` : "me", nick: i ? `Mate ${String(i).padStart(2, "0")}` : "Taff", p1: i ? 1 : 2, p2: i === 5 ? null : 1 }));
  const withRound = (entry) => load(["revealCardRows"], { uid: () => "me", cachedRoundState: () => ({ reveal: [entry] }) });
  const full = withRound({ id: "f1", revealed: true, picks }).revealCardRows(league, fixture);
  assert.equal(full.length, 12);
  // v1.12.1 · 6: by name, nobody first (you included).
  assert.deepEqual(full.map((r) => r.nick), [...full.map((r) => r.nick)].sort((a, b) => a.localeCompare(b)));
  assert.deepEqual(JSON.parse(JSON.stringify(full.find((r) => r.nick === "Taff"))), { nick: "Taff", you: true, p1: 2, p2: 1, noPick: false });
  assert.equal(full.find((r) => r.nick === "Mate 05").noPick, true);
  // Not revealed (or short): the slot's own rows, never the round's.
  assert.equal(withRound({ id: "f1", revealed: false, picks }).revealCardRows(league, fixture), slotRows);
  assert.equal(withRound({ id: "f1", revealed: true, picks: picks.slice(0, 9) }).revealCardRows(league, fixture), slotRows);
  assert.equal(load(["revealCardRows"], { uid: () => "me", cachedRoundState: () => null }).revealCardRows(league, fixture), slotRows);
  // …and the card says how many more there are.
  const b = box(["drawRevealCard"]);
  b.drawRevealCard({ league: { name: "L", code: "AAAAAA", weekLabel: "Matchweek 13" }, fixture: { ...fixture, player1: "A", player2: "B" } }, slotRows);
  assert.ok(b.__made[0].marks.some((m) => m.text === "+ 4 more mates"));
  assert.match(sourceOf("shareRevealNow"), /drawRevealCard\(pair, revealCardRows\(pair\.league, pair\.fixture\)\)/);
  assert.match(sourceOf("loadRevealScreen"), /requestResultsRound\(league\.code, league\.period\)/);
});

// --- 15 · the result card fills the frame ------------------------------------------------

test("build 41 · 15 tidy: the result card's rows grow to fill the frame (14 players: no empty band), capped for a small league", () => {
  const b = load(["resultCardLayout", "shortCardHeight", "CARD_H_SQUARE", "CARD_H_45", "RESULT_CARD", "CARD_W", "CARD_PAD"]);
  const [top, bottom] = [258, 1742];
  const fourteen = b.resultCardLayout(14, top, bottom);
  assert.ok(fourteen.rowH * 14 >= (bottom - top) * 0.95, `14 rows fill the card (${fourteen.rowH * 14} of ${bottom - top})`);
  assert.equal(b.resultCardLayout(5, top, bottom).rowH, 112, "a small league is capped");
  assert.match(sourceOf("drawResultCard"), /Math\.min\(44, lay\.rowH \* 0\.44\)/, "the type grows with the row");
  assert.match(sourceOf("drawResultCard"), /Math\.min\(60, lay\.rowH \* 0\.58\)/, "and the badge");
});

// --- 14 · Share my week --------------------------------------------------------------------

test("build 41 · 14: the week card — header, MY WEEK +N pts with week and season places, every game (score, you, fixed badge), the footer; no summary line", () => {
  const b = box(["drawWeekCard"]);
  const games = [
    { home: "Manchester United", away: "Brentford", score: [2, 1], you: "2-1", pts: 5, exact: true },
    { home: "Newcastle United", away: "Fulham", score: [1, 1], you: "2-1", pts: 0, exact: false },
    { home: "Arsenal", away: "Everton", score: [2, 0], you: "1-0", pts: 1, exact: false },
    { home: "Liverpool", away: "Aston Villa", score: [3, 1], you: null, pts: 0, exact: false },
    { home: "Chelsea", away: "AFC Bournemouth", score: null, voided: true, you: "1-1", pts: 0 },
    { home: "Tottenham Hotspur", away: "Brighton & Hove Albion", score: [1, 2], you: "0-2", pts: 2, exact: false },
  ];
  b.drawWeekCard({ league: { name: "Sports Media Prem", code: "AAAAAA" }, tag: "MW13", who: "Taff", label: "Matchweek 13", pts: 8, week: "=2nd", season: "4th", games });
  assert.equal(b.__made.length, 1);
  const { marks, fills } = b.__made[0];
  const text = marks.map((m) => m.text);
  for (const t of ["Sports Media Prem", "MW13", "Taff's week · 6 games · full time", "MY WEEK", "+8 pts", "=2nd", "this week", "4th", "season",
    "2-1", "1-1", "you 2-1", "you 1-0", "no pick", "postponed", "🎯 +5", "+2", "+1", "0", "PREM ORACLE", " · Think you can beat that next week?",
    `Join league AAAAAA · ${LINK("AAAAAA")}`]) assert.ok(text.includes(t), `missing: ${t}`);
  assert.ok(!text.some((t) => /exact|got the result/.test(t)), "no exact / results summary line");
  assert.equal(fills[0].fill, "#420A42");
  assert.equal(marks.find((m) => m.text === "=2nd").fill, "#FFC94A", "the week place in gold");
});

test("build 41 · 14 / 48: Share my week — the settled week, or (build 48) the week as it stands once a game has finished", async () => {
  assert.match(sourceOf("shareMyWeekNow"), /weekCardModel\(leagueStateFor\(code\), period\)/);
  assert.match(sourceOf("weekCardModel"), /if \(!settled && !finishedOne\) return null;/);
  // Build 47: a settled round's strip is the podium's door (Adam, 4 Dec); build 48: the
  // round in play shares from "YOUR WEEK +N pts", and the podium has "Share my week ›".
  // Build 55: the settled strip is gone; the podium is a Your results row away.
  assert.match(sourceOf("yourWeekStripD"), /if \(m\.settled\) return "";/);
  assert.match(sourceOf("yourWeekStripD"), /<button type="button" class="yw-me" data-share-my-week=/);
  assert.match(sourceOf("roundCompleteView"), /class="link-d podium-myweek" data-share-my-week=/);
});

// --- 17 · the League tab's Share pill -------------------------------------------------------

const MODEL = ["boardCardModel", "roundTag", "podiumStepsD", "podiumAwardsD", "PLACE_EMOJI", "weeklyRanks", "sharedRankByUid", "leagueRoundPeriod"];
const boardBox = (round, state, { settled = true } = {}) => load(MODEL, {
  uid: () => "me", cachedRoundState: () => round, roundSettled: () => settled, weekTablePending: () => false,
  roundNameD: () => "Matchweek 13", leagueDisplayName: (c) => c, memberCountOf: () => (state.table || []).length, leagueRoundSel: {},
});
const STATE = { code: "AAAAAA", name: "Sports Media Prem", currentPeriod: "13", table: [
  { uid: "m1", nick: "Biggers", pts: 120, rank: 1, previousRank: 2, movement: 1 },
  { uid: "me", nick: "Taff", pts: 110, rank: 2, previousRank: 1, movement: -1 },
  { uid: "m2", nick: "Kav", pts: 110, rank: 2, previousRank: 3, movement: 0 },
  { uid: "m3", nick: "Duey", pts: 90, rank: 4, previousRank: null, movement: 0 },
] };

test("build 41 · 17: week medals follow the podium's rule — 1, =2, =2, =4 → 🏆 🥈 🥈 none; ties share; leader rows gold", () => {
  const round = { table: [{ uid: "m1", nick: "Biggers", pts: 12 }, { uid: "me", nick: "Taff", pts: 9 }, { uid: "m2", nick: "Kav", pts: 9 }, { uid: "m3", nick: "Duey", pts: 7 }] };
  const m = boardBox(round, STATE).boardCardModel(STATE, "week");
  assert.equal(m.sub, "MATCHWEEK 13 · FINAL");
  assert.equal(m.tag, "MW13");
  assert.deepEqual(m.rows.map((r) => [r.pos, r.nick, r.medal, r.leader]),
    [["1", "Biggers", "🏆", true], ["=2", "Taff", "🥈", false], ["=2", "Kav", "🥈", false], ["4", "Duey", "", false]]);
  // Joint leaders all gold; 9-9-7 is gold for two, then bronze (no silver) — exactly as Week complete.
  const tie = { table: [{ uid: "m1", nick: "Biggers", pts: 9 }, { uid: "me", nick: "Taff", pts: 9 }, { uid: "m2", nick: "Kav", pts: 7 }, { uid: "m3", nick: "Duey", pts: 0 }] };
  const t = boardBox(tie, STATE).boardCardModel(STATE, "week");
  assert.deepEqual(t.rows.map((r) => [r.medal, r.leader]), [["🏆", true], ["🏆", true], ["🥉", false], ["", false]]);
  // The same answer the podium screen gives (podiumStepsD), never a separate rule.
  assert.match(sourceOf("boardCardModel"), /podiumStepsD\(table, round\.podium, memberCount, me\)/);
  // A week still being played has no medals yet.
  const live = boardBox(round, STATE, { settled: false }).boardCardModel(STATE, "week");
  assert.equal(live.sub, "MATCHWEEK 13 · AS IT STANDS");
  assert.ok(live.rows.every((r) => r.medal === ""));
});

test("build 41 · 17: the season card — 'SEASON · AS IT STANDS', no medals, movement (NEW for a first week); the cabinet card — every player, 🏆 🥈 🥉 PODIUMS", () => {
  const b = boardBox(null, STATE);
  const season = b.boardCardModel(STATE, "season");
  assert.equal(season.sub, "SEASON · AS IT STANDS");
  assert.deepEqual(season.rows.map((r) => [r.pos, r.nick, r.mv, r.leader]), [["1", "Biggers", 1, true], ["=2", "Taff", -1, false], ["=2", "Kav", 0, false], ["4", "Duey", 0, false]]);
  assert.ok(season.rows.every((r) => !("medal" in r)), "no medals");
  const cab = { ...STATE, cabinetTable: [
    { uid: "m1", nick: "Biggers", rank: 1, tied: false, gold: 2, silver: 1, bronze: 0, podiums: 3, movement: 0 },
    { uid: "me", nick: "Taff", rank: 2, tied: false, gold: 1, silver: 0, bronze: 1, podiums: 2, movement: null },
    { uid: "m2", nick: "Kav", rank: 3, tied: true, gold: 0, silver: 0, bronze: 0, podiums: 0, movement: -1 },
    { uid: "m3", nick: "Duey", rank: 3, tied: true, gold: 0, silver: 0, bronze: 0, podiums: 0, movement: -1 },
  ] };
  const c = b.boardCardModel(cab, "cabinet");
  assert.equal(c.rows.length, 4, "every player");
  assert.deepEqual(c.rows.map((r) => [r.pos, r.leader, r.podiums]), [["1", true, 3], ["2", false, 2], ["=3", false, 0], ["=3", false, 0]]);
});

test("build 41 · 17: drawn — gold leader rows (#FFE07A→#F2C14E, #3D2A00), frosted movement (.55), you like everyone (v1.12.1 · 6), long names cut with …, one image", () => {
  const b = box(["drawBoardCard"]);
  const rows = [
    { pos: "1", nick: "Biggers", leader: true, mv: 1, pts: 120 },
    { pos: "2", nick: "Taff", you: true, leader: false, mv: null, pts: 110 },
    { pos: "3", nick: LONG, leader: false, mv: -2, pts: 90 },
  ];
  b.drawBoardCard({ league: { name: "Sports Media Prem", code: "AAAAAA" }, kind: "season", tag: "SEASON", sub: "SEASON · AS IT STANDS", rows });
  const { marks, fills } = b.__made[0];
  const text = marks.map((m) => m.text);
  for (const t of ["Sports Media Prem", "SEASON · AS IT STANDS", "PLAYER", "PTS", "Biggers", "Taff", "▲1", "NEW", "▼2", "120", "PREM ORACLE"]) assert.ok(text.includes(t), `missing: ${t}`);
  assert.ok(!text.some((t) => /🏆|🥈|🥉/.test(t)), "no medals on the season card");
  for (const t of ["▲1", "NEW", "▼2"]) assert.equal(marks.find((m) => m.text === t).alpha, 0.55, `${t} is frosted`);
  assert.equal(marks.find((m) => m.text === "Biggers").fill, "#3D2A00", "the leader's ink");
  assert.match(marks.find((m) => m.text === "Biggers").font, /^900 /, "the leader's name weight 900");
  assert.deepEqual(fills.find((f) => f.fill?.stops).fill.stops, [[0, "#FFE07A"], [1, "#F2C14E"]], "the gold row");
  assert.ok(!text.some((t) => /\(you\)/.test(t)), "v1.12.1 · 6: no '(you)'");
  assert.notEqual(marks.find((m) => m.text === "Taff").fill, "#00FF87", "v1.12.1 · 6: no own-name colour");
  assert.equal(marks.find((m) => m.text === "Taff").fill, marks.find((m) => m.text.startsWith("Bartholomew")).fill, "you, like any other non-leader");
  assert.ok(text.some((t) => t.startsWith("Bartholomew") && t.endsWith("…")), "a long name is cut with …");
  // The cabinet card's heads.
  const c = box(["drawBoardCard"]);
  c.drawBoardCard({ league: { name: "L", code: "AAAAAA" }, kind: "cabinet", tag: "TROPHY CABINET", sub: "TROPHY CABINET · 2 PLAYERS",
    rows: [{ pos: "1", nick: "A", leader: true, mv: 0, gold: 1, silver: 0, bronze: 0, podiums: 1 }, { pos: "2", nick: "B", mv: null, gold: 0, silver: 0, bronze: 0, podiums: 0 }] });
  const ct = c.__made[0].marks.map((m) => m.text);
  for (const t of ["PLAYER", "🏆", "🥈", "🥉", "PODIUMS", "–"]) assert.ok(ct.includes(t), `cabinet: ${t}`);
});

test("build 41 · 17 / 51: '⇧ Share' at the end of This week / Season / 🏆 Cabinet — 44pt pills, 14pt text (build 51)", () => {
  // Build 41's rules are still there; build 51's last rules win: 44px high, 14px text.
  assert.match(H3, /\.board-share \{[^}]*margin-left: auto;[^}]*background: #14E77C;/);
  assert.match(H3, /\.board-pill \{ box-sizing: border-box; height: 44px; min-height: 44px; padding: 0 10px; font-size: 14px; line-height: 1; \}/);
  assert.match(H3, /\.board-pills \.board-share \{ height: 44px; min-height: 44px; min-width: 44px; padding: 0 12px; font-size: 14px; line-height: 44px; \}/);
  // Build 53: the cup sits in its own span (so it can shrink at 320pt); Share follows on the same row.
  assert.match(sourceOf("leagueSliceD"), /pill\("cabinet", '<span class="pill-cup">🏆<\/span> Cabinet'\)\}\s*<button type="button" class="board-share" data-share-board="\$\{leagueBoard\}"/);
});

/** A league with a settled Matchweek 22 and a published, unplayed 23. */
async function server() {
  const md22 = [done(fx("PL", 22, 1, at(-60)), [2, 1]), done(fx("PL", 22, 2, at(-58)), [0, 0])];
  const md23 = [fx("PL", 23, 1, at(30))];
  const people = ["Taff", "Biggers", "Kav", "Duey"].map((nick, i) => ({ uid: i ? `m${i}` : "me", nick, since: i + 1 }));
  const s = world({ fixtures: [...md22, ...md23], cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people }] });
  await s.refresh();
  const l = JSON.parse(s.kv.store.get("league:AAAAAA"));
  s.kv.store.set("league:AAAAAA", JSON.stringify({ ...l, name: "Sports Media Prem", owner: "m1" }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  const slate = (md, list) => JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: md, fixtureIds: list.map((f) => f.id), setBy: "m1",
    lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: list.map((f) => f.id), mode: "custom" }] });
  s.kv.store.set("custom_slate:AAAAAA:22", slate("22", md22));
  s.kv.store.set("custom_slate:AAAAAA:23", slate("23", md23));
  const ts = (f) => Date.parse(f.startAt) - HOUR;
  s.kv.store.set(`picks:${md22[0].id}`, JSON.stringify({ me: { p1: 2, p2: 1, ts: ts(md22[0]) }, m1: { p1: 1, p2: 0, ts: ts(md22[0]) }, m2: { p1: 2, p2: 1, ts: ts(md22[0]) } }));
  s.kv.store.set(`picks:${md22[1].id}`, JSON.stringify({ me: { p1: 1, p2: 1, ts: ts(md22[1]) }, m3: { p1: 3, p2: 0, ts: ts(md22[1]) } }));
  await s.loop(Date.now());
  return s;
}

test("build 41 · 17: on the League tab the pill shares whichever view is highlighted — one image each, inside the tap", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
    prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" } });
  const shared = [];
  const ctx = new Proxy({ measureText: (t) => ({ width: String(t).length * 14 }), createLinearGradient: () => ({ addColorStop: () => {} }) },
    { get: (t, k) => (k in t ? t[k] : () => {}), set: () => true });
  d.win.HTMLCanvasElement.prototype.getContext = () => ctx;
  d.win.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,AAAA";
  Object.assign(d.win.Capacitor.Plugins, {
    Filesystem: { writeFile: async () => {}, getUri: async (f) => ({ uri: `file:///cache/${f.path}` }) },
    Share: { share: async (data) => { shared.push(data); } },
  });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  for (const [board, title] of [["week", "Sports Media Prem · Matchweek 23 table"], ["season", "Sports Media Prem · Season table"], ["cabinet", "Sports Media Prem · Trophy cabinet"]]) {
    if (board !== "week") await d.tap(`[data-board="${board}"]`);
    const pill = d.doc.querySelector(".board-pills > .board-share");
    assert.equal(pill.dataset.shareBoard, board);
    assert.equal(pill.parentElement.lastElementChild, pill, "at the end of the row");
    await d.tap(".board-share");
    await d.settle();
    const last = shared.at(-1);
    assert.equal(last.title, title);
    assert.deepEqual([...last.files], [`file:///cache/prem-oracle-${board}-AAAAAA.png`], "one image");
  }
  assert.equal(shared.length, 3);
  d.close();
});
