// Build 51 (1.11.0, Adam 4 Dec):
//   1  League: the green button 40pt, 15pt text; the pills 44pt, 14pt text,
//      "🏆 Cabinet"; the past-week links never clipped
//   2  Season: no in-table AS IT STANDS chip (the header badge stays)
//   3  Who's in: 80pt circles (code 19pt, ring 5pt, "v" 17pt); the lock pill
//      on two lines
//   4  THE TIE BUG (Burtons Premier, Adam's phone on build 50): Spreadsheet
//      Phil v.2 48 and Adam 48 showed "1" and "2", the strip "1st". Ties are
//      by POINTS ONLY: 48, 48, 15, 6, 5, 0, 0 → =1, =1, 3, 4, 5, =6, =6 —
//      everywhere, through one formatter.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { APP, load, sourceOf } from "./harness.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const lastRule = (sel) => {
  const all = [...CSS.matchAll(new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "g"))];
  assert.ok(all.length, `no rule for ${sel}`);
  return all[all.length - 1][2];
};

// --- 4 · the tie bug, with exactly Burtons Premier's numbers ---------------------------------

/**
 * Burtons Premier as the 1.10 worker sends it to a 1.11 app: Phil and Adam on
 * 48, split by exact scores (5 v 2) into ranks 1 and 2 — then 15, 6, 5, 0, 0.
 * Adam is "me". Mid-round, this round's table has Adam and Phil level too.
 */
const ME = "adam";
const SEASON = [
  { uid: "phil", nick: "Spreadsheet Phil v.2", pts: 48, exact: 5, correct: 14, rank: 1, previousRank: 1, movement: 0 },
  { uid: ME, nick: "Adam", pts: 48, exact: 2, correct: 20, rank: 2, previousRank: 2, movement: 0 },
  { uid: "c", nick: "Lloydy", pts: 15, exact: 1, correct: 7, rank: 3, previousRank: 3, movement: 0 },
  { uid: "d", nick: "Bryn", pts: 6, exact: 0, correct: 4, rank: 4, previousRank: 4, movement: 0 },
  { uid: "e", nick: "Gaz", pts: 5, exact: 0, correct: 3, rank: 5, previousRank: 5, movement: 0 },
  { uid: "f", nick: "jinpachi ego", pts: 0, exact: 0, correct: 0, rank: 6, previousRank: 6, movement: 0 },
  { uid: "g", nick: "Luke", pts: 0, exact: 0, correct: 0, rank: 6, previousRank: 7, movement: 1 },
];
const WANT_POS = ["=1", "=1", "3", "4", "5", "=6", "=6"];
const ROUND = (settled) => ({
  complete: settled,
  table: SEASON.map((r) => ({ uid: r.uid, nick: r.nick, pts: r.uid === "phil" || r.uid === ME ? 7 : 0, exact: r.uid === ME ? 1 : 0, correct: r.uid === "phil" || r.uid === ME ? 2 : 0 })),
  podium: settled ? [{ uid: "phil", place: "gold", pts: 7 }, { uid: ME, place: "gold", pts: 7 }] : [],
});
const STATE = { code: "BURTON", name: "Burtons Premier", currentPeriod: "14", table: SEASON };
const FIX = [{ id: "g1", startAt: new Date(Date.now() - 3 * 3600e3).toISOString() }, { id: "g2", startAt: new Date(Date.now() + 20 * 3600e3).toISOString() }];

/** The app's own renderers over that state; `settled` decides whether the round is open or done. */
function burtons(settled) {
  const round = ROUND(settled);
  return load(["seasonTableD", "tableRowD", "movementD", "boardCardModel", "seasonStanding", "seasonMovementOf", "yourWeekModel", "yourWeekStripD",
    "leagueSheetRow", "seasonPlaceD", "PLACE_EMOJI", "ordinal", "ORDINALS"], {
    uid: () => ME, leagueStateFor: () => STATE, leagueDisplayName: () => "Burtons Premier", unpickedFor: () => [], activeLeague: "BURTON",
    cachedRoundState: () => round, roundSettled: (r) => !!r?.complete, roundStarted: () => true, roundIds: () => ["g1", "g2"],
    fixtureById: (id) => FIX.find((f) => f.id === id), matchweekRowState: (f) => (f.id === "g1" || settled ? "settled" : "open"),
    roundNameD: () => "Matchweek 14", isSlotKey: () => false, requestResultsRound: () => {}, roundTag: () => "MW14",
  });
}
const tableRows = (html) => [...new JSDOM(`<div>${html}</div>`).window.document.querySelectorAll(".tr-d")]
  .map((r) => [r.querySelector(".tr-pos").textContent, r.querySelector(".tr-name").textContent.replace(" (you)", ""), r.querySelector(".tr-pts").textContent]);

for (const settled of [false, true]) {
  const when = settled ? "settled" : "mid-round, as it stands";
  test(`51 · 4: Burtons Premier, ${when} — the Season table reads =1, =1, 3, 4, 5, =6, =6 (48, 48, 15, 6, 5, 0, 0)`, () => {
    const b = burtons(settled);
    const rows = tableRows(b.seasonTableD(STATE));
    assert.deepEqual(rows.map((r) => r[0]), WANT_POS);
    assert.deepEqual(rows.map((r) => r[2]), ["48", "48", "15", "6", "5", "0", "0"]);
    assert.deepEqual(rows.slice(0, 2).map((r) => r[1]), ["Spreadsheet Phil v.2", "Adam"]);
    // Both 48s are leader rows (gold).
    const leaders = [...new JSDOM(`<div>${b.seasonTableD(STATE)}</div>`).window.document.querySelectorAll(".tr-d.is-leader")].length;
    assert.equal(leaders, 2);
    // The season share card says the same.
    const card = b.boardCardModel(STATE, "season");
    assert.deepEqual(card.rows.map((r) => r.pos), WANT_POS);
    assert.deepEqual(card.rows.map((r) => r.leader), [true, true, false, false, false, false, false]);
    // And the My Leagues sheet and the week card's season place.
    assert.equal(b.leagueSheetRow("BURTON").line, "Season rank: =1st · 7 players");
    assert.equal(b.seasonPlaceD(STATE).place, "=1st");
  });

  test(`51 · 4: Burtons Premier, ${when} — the strip says "=1st"`, () => {
    const b = burtons(settled);
    const doc = new JSDOM(b.yourWeekStripD(STATE, "14", ["g1", "g2"])).window.document;
    if (!settled) {
      // YOUR WEEK +7 pts · =1st as it stands › | =1st season ›
      assert.equal(doc.querySelector(".yw-gold").textContent, "=1st");
      assert.equal(doc.querySelector(".is-season .yw-white").textContent, "=1st");
    } else {
      // WEEK 14 COMPLETE · =1st 🏆 · Podium ›
      assert.equal(doc.querySelector(".yw-strip.is-complete .yw-gold").textContent, "=1st 🏆");
    }
    assert.equal(b.yourWeekModel(STATE, "14", ["g1", "g2"]).season, "=1st");
  });
}

test("51 · 4: one formatter, points only — no place anywhere is printed from the server's rank", () => {
  // The only "=" for a place is the formatter's.
  assert.equal((APP.match(/\? "=" : ""/g) || []).length, 1);
  // pointsPlaces: equal points, equal place; the next place skips.
  const b = load(["pointsPlaces", "placeText", "ordinal", "ORDINALS"]);
  const places = b.pointsPlaces(SEASON);
  assert.deepEqual(SEASON.map((r) => b.placeText(places.get(r.uid).rank, places.get(r.uid).tied, { short: true })), WANT_POS);
  // Every season renderer reads pointsPlaces, never `row.rank` for the number.
  for (const fn of ["seasonTableD", "boardCardModel", "seasonCardModel", "seasonStanding", "seasonTableHtml"]) {
    assert.match(sourceOf(fn), /pointsPlaces\(/, fn);
  }
  assert.doesNotMatch(sourceOf("seasonTableD"), /row\.rank/);
  assert.match(APP, /const seasonPlaceOf = \(table, who\) => placeIn\(table, who\);/);
  assert.match(APP, /const weekPlaceOf = \(table, who\) => placeIn\(table, who\);/);
});

// --- 1 · League sizes ----------------------------------------------------------------------

test("51 · 1: League's green button 40pt high, 15pt text; the four pills 44pt, 14pt text; '🏆 Cabinet'", () => {
  assert.match(lastRule(".league-d .cta-d.cta-one.admin-live-cta, .league-d .cta-d.cta-one.mates-cta-d"), /height: 40px; min-height: 40px;/);
  assert.match(lastRule(".league-d .cta-d.cta-one.admin-live-cta .cta-d-main, .league-d .cta-d.cta-one.mates-cta-d .cta-d-main"), /font-size: 15px;/);
  assert.match(lastRule(".board-pill"), /height: 44px; min-height: 44px;[^}]*font-size: 14px;/);
  // Build 53: Share became a round 44×44 icon button (see build53.test.mjs).
  assert.match(lastRule(".board-pills .board-share"), /width: 44px; min-width: 44px; height: 44px; min-height: 44px;/);
  assert.match(sourceOf("leagueSliceD"), /pill\("cabinet", '<span class="pill-cup">🏆<\/span> Cabinet'\)/);
  assert.doesNotMatch(sourceOf("leagueSliceD"), /🏆 Trophy cabinet/);
  // Build 53: one row at every width — it no longer wraps (it did at ~320pt, Adam's phone).
  assert.match(lastRule(".board-pills"), /flex-wrap: nowrap;/);
});

test("51 · 1: the past-week links keep their height inside the scrolling card — never clipped", () => {
  // Build 52: the row keeps its height (flex: none); the pills are 44pt, sharing the row equally.
  assert.match(CSS, /\.board-body > \.past-week-links \{ flex: none; \}/);
  assert.match(lastRule(".past-week-links > .podium-link-d.is-board, .past-week-links > .week-games-link"), /height: 44px; min-height: 44px;/);
  assert.match(lastRule(".board-body"), /padding-bottom: 10px;/);
  assert.match(CSS, /\.board-body \{ display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0; overflow-y: auto; \}/);
});

// --- 2 · no in-table chip ---------------------------------------------------------------------

test("51 · 2: Season has no in-table AS IT STANDS chip; 'Updated at full time' stays; the table's name says it", () => {
  const slice = sourceOf("leagueSliceD");
  assert.doesNotMatch(slice, /season-standing-tag/);
  assert.match(slice, /<span class="tr-updated">Updated at full time<\/span>/);
  assert.match(slice, /seasonOpen \? "Season table, as it stands\. Arrows since the round began" : "Season table"/);
});

// --- 3 · Who's in -------------------------------------------------------------------------------

test("51 · 3: Who's in — 80pt circles, code 19pt, ring 5pt, 'v' 17pt; the lock pill on two lines", () => {
  assert.match(sourceOf("whosInView"), /crestD\(match\.player1, 80\)/);
  assert.match(lastRule(".whos-teams .crest-d .team-crest"), /border-width: 5px; font-size: 19px;/);
  assert.match(lastRule(".whos-teams .pk-v"), /font-size: 17px;/);
  assert.match(lastRule(".whos-lock.is-stacked"), /flex-direction: column;/);
  const b = load(["lockPillLines", "lockPillText", "lockInText", "dayTime", "ukPart"]);
  const now = Date.parse("2026-12-05T12:00:00Z");
  assert.deepEqual([...b.lockPillLines(now + (18 * 60 + 36) * 60e3, now)], ["🔒 Locks", "18h 36m"]);
  assert.deepEqual([...b.lockPillLines(Date.parse("2026-12-06T14:00:00Z"), now)], ["🔒 Locks", "Sun 14:00"]);
  assert.deepEqual([...b.lockPillLines(now - 1, now)], ["🔒 Locked", ""]);
  // The nudge card keeps its one-line pill.
  assert.match(sourceOf("drawWhosInCard"), /lockPillText\(/);
});
