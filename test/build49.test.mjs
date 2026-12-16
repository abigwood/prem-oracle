// Build 49 (1.11.0):
//   1  League → This week, a settled past week: "🏆 Week N podium ›" (the podium,
//      "‹ League") and "Week N games ›" (that week's played cards, read-only, My
//      Picks' own design; a tap opens the mates' sheet with ⇧ Share). My Picks
//      stays on the current round.
//   2  Ties: "=" wherever a shared place is shown — the strip, Week complete's
//      "You finished", League, the share cards — through ONE formatter.
// Booted against the real worker; worker/ is unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { APP, load, sourceOf } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { twoRounds, DEVICE } from "./build47_world.mjs";

const text = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : null);

/** League → This week, stepped back to the settled round 1. */
async function pastWeek() {
  const s = await twoRounds({ settled: true });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  await d.tap('[data-board="week"]');   // 1.12.3 · 1: League opens on Season
  for (let i = 0; i < 3 && !d.doc.querySelector(".past-week-links"); i++) await d.tap('[data-league-round="prev"]');
  return { s, d };
}

// --- 1 · past weeks on League -----------------------------------------------------------

test("49 · 1: a settled past week on League shows '🏆 … podium ›' and '… games ›' under its table; a week still to play shows neither", async () => {
  const { d } = await pastWeek();
  assert.match(text(d.doc.querySelector(".round-nav-label")), /· settled$/);
  const links = d.doc.querySelector(".board-body .past-week-links");
  assert.ok(links, "no links under the settled week's table");
  const [podium, games] = links.children;
  assert.match(text(podium), /^🏆 .+ podium ›$/);
  assert.match(text(games), /^.+ games ›$/);
  assert.ok(games.hasAttribute("data-week-games"));
  // Under the table, above the invite row.
  assert.ok(d.doc.querySelector(".board-body .tr-list").compareDocumentPosition(links) & 4);
  await d.tap('[data-league-round="next"]');
  assert.equal(d.doc.querySelector(".past-week-links"), null, "the round still to play has links");
  d.close();
});

test("49 · 1: '… podium ›' opens that week's podium, '‹ League' steps back to that week's table", async () => {
  const { d } = await pastWeek();
  const label = text(d.doc.querySelector(".round-nav-label"));
  await d.tap(".past-week-links [data-round-complete]");
  assert.ok(d.doc.querySelector(".podium-d"), "no podium");
  assert.equal(text(d.doc.querySelector("[data-round-complete-close]")), "‹ League");
  await d.tap("[data-round-complete-close]");
  assert.equal(d.activeTab(), "league");
  assert.equal(text(d.doc.querySelector(".round-nav-label")), label, "not back on that week");
  d.close();
});

test("49 · 1: '… games ›' lists that week's played cards (My Picks' design, read-only); a tap opens the mates' sheet with ⇧ Share; '‹ League' goes back", async () => {
  const { s, d } = await pastWeek();
  await d.tap(".past-week-links [data-week-games]");
  assert.equal(d.activeTab(), "league");
  assert.match(d.headerTitle(), / games$/);
  const cards = [...d.doc.querySelectorAll(".week-games-d [data-pick-row]")];
  assert.deepEqual(cards.map((c) => c.dataset.pickRow), s.r1.map((f) => f.id), "the week's games, in its order");
  for (const c of cards) {
    // The same card as My Picks' played card: finished, the result boxes, Full-time, you and the badge, the ›.
    assert.ok(c.matches(".pk-card.is-finished"));
    assert.equal(c.querySelector("[data-row-mark]").dataset.rowMark, "result");
    assert.equal(c.querySelector(".pk-fulltime").textContent, "Full-time");
    assert.ok(c.querySelector(".pk-foot .pts-badge + .pk-chev"));
    // Read-only: no editor, no match-card disclosure.
    assert.equal(c.querySelector("[data-expand-pick], [data-score-window], [data-picker]"), null);
  }
  assert.equal(text(cards[0].querySelector(".pk-foot")), "Full-timeYou 2-1🎯 +5›");
  await d.tap(`.week-games-d [data-results-game="${s.r1[0].id}"]`);
  const sheet = d.doc.querySelector(".sheet-d");
  assert.ok(sheet, "no mates' sheet");
  assert.equal(sheet.querySelector(".sheet-d-score").textContent, "2-1");
  assert.ok(sheet.querySelector("[data-sheet-share]"), "no ⇧ Share");
  await d.tap(".sheet-d-done");
  assert.equal(d.doc.querySelector(".sheet-d"), null);
  await d.tap("[data-week-games-close]");
  assert.ok(d.doc.querySelector(".past-week-links"), "not back on that week's table");
  d.close();
});

test("49 · 1: My Picks stays on the current round — visiting a past week's games moves nothing there", async () => {
  const { s, d } = await pastWeek();
  await d.tap(".past-week-links [data-week-games]");
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  const shown = [...d.doc.querySelectorAll("[data-pick-row]")].map((r) => r.dataset.pickRow);
  assert.deepEqual(shown, s.r2.map((f) => f.id), "My Picks is not on the current round");
  assert.equal(d.doc.querySelector(".week-games-d"), null);
  // And back on League, the games list has closed (a tab tap lands on the tab itself).
  await d.tap('.bottom-nav button[data-view="league"]');
  assert.equal(d.doc.querySelector(".week-games-d"), null);
  d.close();
});

// --- 2 · one tie formatter -------------------------------------------------------------------

test("49 · 2: placeText — '=' only when shared; '2nd' or '=2' (a table's column); '–' for no place", () => {
  const b = load(["placeText", "ordinal", "ORDINALS"]);
  assert.equal(b.placeText(2, true), "=2nd");
  assert.equal(b.placeText(2, false), "2nd");
  assert.equal(b.placeText(11, true), "=11th");
  assert.equal(b.placeText(4, true, { short: true }), "=4");
  assert.equal(b.placeText(4, false, { short: true }), "4");
  assert.equal(b.placeText(null, true), "–");
});

test("49 · 2 / 51: weekPlaceOf and seasonPlaceOf both share on POINTS ONLY (build 51, Adam)", () => {
  const b = load(["placeText", "pointsPlaces", "placeIn", "weekPlaceOf", "seasonPlaceOf", "ordinal", "ORDINALS"]);
  const week = [{ uid: "a", pts: 9 }, { uid: "me", pts: 7 }, { uid: "c", pts: 7 }, { uid: "d", pts: 2 }];
  assert.deepEqual({ ...b.weekPlaceOf(week, "me") }, { rank: 2, tied: true, text: "=2nd" });
  assert.equal(b.weekPlaceOf(week, "a").text, "1st");
  assert.equal(b.weekPlaceOf(week, "d").text, "4th");
  assert.equal(b.weekPlaceOf(week, "nobody").text, "–");
  // Build 51: level on points is shared, whatever the server's tie-break said (rank 1 / 2).
  const season = [{ uid: "a", pts: 48, rank: 1 }, { uid: "me", pts: 48, rank: 2 }, { uid: "c", pts: 30, rank: 3 }, { uid: "d", pts: 30, rank: 3 }];
  assert.equal(b.seasonPlaceOf(season, "me").text, "=1st");
  assert.equal(b.seasonPlaceOf(season, "a").text, "=1st");
  assert.equal(b.seasonPlaceOf(season, "c").text, "=3rd");
  assert.equal(b.seasonPlaceOf([{ uid: "me", pts: 5 }], "me").text, "1st", "no rank sent: the table's order");
});

test("49 · 2: Week complete's 'You finished' says '=4th' when shared", () => {
  const b = load(["youFinishedModel", "weeklyRanks", "sharedRankByUid", "PLACE_EMOJI"], { uid: () => "me" });
  const round = { unit: "week", podium: [{ uid: "a", place: "gold", pts: 9 }], table: [
    { uid: "a", nick: "A", pts: 9 }, { uid: "b", nick: "B", pts: 8 }, { uid: "c", nick: "C", pts: 7 }, { uid: "me", nick: "Me", pts: 5 }, { uid: "e", nick: "E", pts: 5 }] };
  const you = b.youFinishedModel(round, "me");
  assert.equal(you.placeShown, "=4th");
  assert.match(sourceOf("roundCompleteView"), /<div class="yf-place">\$\{escapeHTML\(you\.placeShown\)\} <span>of \$\{you\.of\}<\/span><\/div>/);
  const alone = b.youFinishedModel({ ...round, table: round.table.filter((r) => r.uid !== "e") }, "me");
  assert.equal(alone.placeShown, "4th");
});

test("49 · 2: the strip, League's sheet rows, 'Your results', the week card and every table position use the formatter — and nothing else writes '='", () => {
  // The only "=" for a place in the app is the formatter's own.
  const ad = APP.match(/\? "=" : ""/g) || [];
  assert.equal(ad.length, 1, `an ad-hoc "=" survives: ${ad.length}`);
  assert.match(sourceOf("placeText"), /return `\$\{tied \? "=" : ""\}\$\{short \? rank : ordinal\(rank\)\}`;/);
  assert.match(sourceOf("yourWeekModel"), /weekPlaceOf\(table, me\)/);
  // Build 55: League's your-week bar (weekBarModel) is gone; the place is your table row.
  assert.doesNotMatch(APP, /function weekBarModel/);
  assert.match(sourceOf("weekCardModel"), /week: weekPlace\.text,/);
  assert.match(sourceOf("seasonPlaceD"), /seasonPlaceOf\(state\.table, uid\(\)\)\.text/);
  assert.match(sourceOf("leagueSheetRow"), /Season rank: \$\{place\.text\}/);
  assert.match(sourceOf("yourResultsBlock"), /This week \$\{escapeHTML\(card\.weekPlace\)\}/);
  for (const fn of ["weekTableD", "seasonTableD", "boardCardModel"]) assert.match(sourceOf(fn), /placeText\(/, fn);
});

test("49 · 2: League's sheet row and the season card say '=' for a shared season place", () => {
  const b = load(["leagueSheetRow"], {
    leagueStateFor: () => ({ table: [{ uid: "a", nick: "A", pts: 20, rank: 1 }, { uid: "u1", nick: "Me", pts: 20, rank: 1 }, { uid: "c", nick: "C", pts: 4, rank: 3 }] }),
    leagueDisplayName: () => "Sports Media Prem", unpickedFor: () => [], activeLeague: "AAA",
  });
  const row = b.leagueSheetRow("AAA");
  assert.equal(row.line, "Season rank: =1st · 3 players");
  assert.equal(row.rankWords, "season rank joint 1st of 3 players");
  const d = new JSDOM(`<div>${load(["seasonTableD", "tableRowD", "movementD"], { uid: () => "u1" }).seasonTableD({ table: [
    { uid: "a", nick: "A", pts: 20, rank: 1 }, { uid: "u1", nick: "Me", pts: 20, rank: 1 }, { uid: "c", nick: "C", pts: 4, rank: 3 }] })}</div>`).window.document;
  assert.deepEqual([...d.querySelectorAll(".tr-pos")].map((e) => e.textContent), ["=1", "=1", "3"]);
});

// --- 3 · the Season table AS IT STANDS (Adam, 4 Dec) ----------------------------------------

import { world, fx } from "../worker/test/slots_harness.mjs";

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });
/**
 * Matchweek 22 settled: Biggers 10 (2 exact), Kav 5, Taff 0.
 * Matchweek 23, six games: `played` of them at full time — Taff exact on the
 * first three (+15), nobody else scores; the rest Taff misses.
 */
async function seasonWorld(played) {
  const R22 = [[2, 1], [1, 1], [0, 2]];
  const md22 = R22.map((r, i) => done(fx("PL", 22, i + 1, at(-200 + i)), r));
  const R23 = [[1, 0], [2, 2], [0, 1], [3, 1], [1, 2], [0, 0]];
  const md23 = R23.map((r, i) => (i < played ? done(fx("PL", 23, i + 1, at(-20 + i)), r) : fx("PL", 23, i + 1, at(10 + i))));
  const md24 = [fx("PL", 24, 1, at(200))];
  const people = [{ uid: "me", nick: "Taff" }, { uid: "m1", nick: "Biggers" }, { uid: "m2", nick: "Kav" }];
  const s = world({ fixtures: [...md22, ...md23, ...md24], cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people }] });
  await s.refresh();
  const league = JSON.parse(s.kv.store.get("league:AAAAAA"));
  s.kv.store.set("league:AAAAAA", JSON.stringify({ ...league, name: "Sports Media Prem", owner: "m1" }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  const slate = (md, list) => JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: md, fixtureIds: list.map((f) => f.id), setBy: "m1",
    lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: list.map((f) => f.id), mode: "custom" }] });
  s.kv.store.set("custom_slate:AAAAAA:22", slate("22", md22));
  s.kv.store.set("custom_slate:AAAAAA:23", slate("23", md23));
  const ts = (f) => Math.min(Date.now(), Date.parse(f.startAt)) - HOUR;
  // A certain miss: the other side wins (a draw becomes a home win).
  const miss = (r) => (r[0] > r[1] ? [0, 3] : [3, 0]);
  md22.forEach((f, i) => s.kv.store.set(`picks:${f.id}`, JSON.stringify({
    me: { p1: miss(R22[i])[0], p2: miss(R22[i])[1], ts: ts(f) },
    m1: i < 2 ? { p1: R22[i][0], p2: R22[i][1], ts: ts(f) } : { p1: miss(R22[i])[0], p2: miss(R22[i])[1], ts: ts(f) },
    m2: i === 2 ? { p1: R22[i][0], p2: R22[i][1], ts: ts(f) } : { p1: miss(R22[i])[0], p2: miss(R22[i])[1], ts: ts(f) } })));
  md23.forEach((f, i) => s.kv.store.set(`picks:${f.id}`, JSON.stringify({
    me: i < 3 ? { p1: R23[i][0], p2: R23[i][1], ts: ts(f) } : { p1: miss(R23[i])[0], p2: miss(R23[i])[1], ts: ts(f) },
    m1: { p1: miss(R23[i])[0], p2: miss(R23[i])[1], ts: ts(f) }, m2: { p1: miss(R23[i])[0], p2: miss(R23[i])[1], ts: ts(f) } })));
  await s.loop(Date.now());
  return s;
}
const SDEVICE = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" };
const seasonRows = (d) => [...d.doc.querySelectorAll(".tr-list .tr-d")].map((r) => [r.querySelector(".tr-pos").textContent,
  r.querySelector(".tr-name").textContent.replace(" (you)", ""), r.querySelector(".tr-mv").textContent.trim(), r.querySelector(".tr-pts").textContent]);

test("49 · 3: mid-round (3 of 6 at full time) the Season table, the strip and the season card include this round's +15; AS IT STANDS (the header's badge, build 51); arrows since the round began", async () => {
  const d = await bootDevice(await seasonWorld(3), { storage: SDEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  await d.tap('[data-board="season"]');
  // Season to date INCLUDING this round's three games: Taff 0 + 15.
  const rows = seasonRows(d);
  assert.deepEqual(rows.map((r) => [r[0], r[1], r[3]]), [["1", "Taff", "15"], ["2", "Biggers", "10"], ["3", "Kav", "5"]]);
  // Against the START of the round (Biggers 1st, Kav 2nd, Taff 3rd): Taff ▲2, the others ▼1.
  assert.deepEqual(rows.map((r) => r[2]), ["▲2", "▼1", "▼1"]);
  // Build 51: no chip in the table; the header's gold badge says it, and the table's name.
  assert.equal(d.doc.querySelector(".season-standing-tag"), null, "the in-table chip is back");
  assert.equal(d.doc.querySelector("#tabHead .status-pill [aria-hidden]").textContent, "AS IT STANDS");
  assert.equal(d.doc.querySelector(".tr-list").getAttribute("aria-label"), "Season table, as it stands. Arrows since the round began");
  assert.equal(d.doc.querySelector(".tr-updated").textContent, "Updated at full time");
  // The season share card: the same rows and arrows.
  const card = JSON.parse(d.run('JSON.stringify(boardCardModel(leagueStateFor("AAAAAA"), "season"))'));
  assert.equal(card.sub, "SEASON · AS IT STANDS");
  assert.deepEqual(card.rows.map((r) => [r.pos, r.nick, r.pts, r.mv]), [["1", "Taff", 15, 2], ["2", "Biggers", 10, -1], ["3", "Kav", 5, -1]]);
  // The strip's season place is the same table's.
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  assert.equal(d.doc.querySelector(".yw-strip .is-season .yw-white").textContent, "1st");
  assert.equal(d.doc.querySelector(".yw-strip .yw-pts").textContent, "+15 pts");
  // This week's table carries no season tag.
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.tap('[data-board="week"]');
  assert.equal(d.doc.querySelector(".season-standing-tag"), null);
  d.close();
});

test("49 · 3: once the round settles the tag goes; the numbers are the final table's, the arrows the server's", async () => {
  const s = await seasonWorld(6);
  const d = await bootDevice(s, { storage: SDEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  await d.tap('[data-board="season"]');
  assert.equal(d.doc.querySelector(".tr-list").getAttribute("aria-label"), "Season table", "as it stands after the round settled");
  const state = JSON.parse(d.run('JSON.stringify(leagueStateFor("AAAAAA"))'));
  const rows = seasonRows(d);
  assert.deepEqual(rows.map((r) => [r[1], Number(r[3])]), state.table.map((r) => [r.nick, r.pts]), "not the final table");
  assert.deepEqual(rows.map((r) => r[1]), ["Taff", "Biggers", "Kav"]);
  assert.equal(rows[0][3], "15");
  assert.equal(d.run('String(seasonStanding(leagueStateFor("AAAAAA")))'), "null");
  d.close();
});

test("49 · 3 / 51: app-side only — the start of the round is the season less this round; both ends placed on points only", () => {
  const src = sourceOf("seasonStanding");
  assert.match(src, /roundSettled\(round\) \|\| !roundStarted\(state, period, round\)\) return null;/);
  assert.match(src, /return \{ uid: r\.uid, pts: num\(r\.pts\) - num\(x\.pts\) \};/);
  assert.match(src, /const start = pointsPlaces\(before\);\s*const now = pointsPlaces\(state\.table\);/);
  // Level on all three shares a start place.
  const b = load(["seasonStanding", "pointsPlaces"], {
    roundSettled: () => false, roundStarted: () => true,
    cachedRoundState: () => ({ table: [{ uid: "a", pts: 5, exact: 1, correct: 1 }, { uid: "b", pts: 0, exact: 0, correct: 0 }] }),
  });
  const st = b.seasonStanding({ code: "X", currentPeriod: "23", table: [
    { uid: "a", pts: 15, exact: 3, correct: 3, rank: 1 }, { uid: "b", pts: 10, exact: 2, correct: 2, rank: 2 }] });
  // Start: a 10/2/2, b 10/2/2 — level, both =1. Now a 1st (=), b 2nd (▼1).
  assert.equal(st.movement.get("a"), 0);
  assert.equal(st.movement.get("b"), -1);
});
