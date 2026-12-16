// Build 41 · H2 (Adam's TestFlight review, 2 Dec 2026; docs/build41_spec.md):
// items 4 (My Leagues sheet), 6 (the mates' sheet), 7 (Results), 9 and 11
// (League, table first), 10 (the admin's one-line button), 13 (Week complete)
// and 16 (Results "as it stands", window by window).
//
// Booted against the real worker where behaviour is involved; the CSS is read
// where the item is a size or a colour.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sourceOf, APP } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });
const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const H2 = CSS.slice(CSS.indexOf("Build 41 · H2"));
const rule = (sel) => {
  const i = H2.indexOf(`${sel} {`);
  assert.ok(i >= 0, `no rule for ${sel}`);
  return H2.slice(i, H2.indexOf("}", i));
};
const HTML = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const NICKS = ["Taff", "Biggers", "Kav", "Duey", "Hoops"];
const people = (n = NICKS.length) => Array.from({ length: n }, (_, i) => ({ uid: i ? `m${i}` : "me", nick: NICKS[i] || `Mate ${i}`, since: i + 1 }));
const DEVICE = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" };
const slate = (md, list, setBy = "m1") => JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: md, fixtureIds: list.map((f) => f.id), setBy,
  lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: list.map((f) => f.id), mode: "custom" }] });
const text = (el) => el.textContent.replace(/\s+/g, " ").trim();
const pill = (d) => d.doc.querySelector("#tabHead .status-pill");
const DAY_TIME = /(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d/;

/**
 * Matchweek 23 in three kick-off windows:
 *   A (6h ago)   game 1, 1-0
 *   B (2h ago)   games 2 (2-2) and 3 (0-1 once `stage` >= 2; in play before)
 *   C            game 4, still to come — or 3-1 and played at `stage` 3
 * Taff picked 1-0, 2-2, 0-1 and 3-1 (all exact); Biggers 0-0, 1-1, no pick, 3-1.
 * Matchweek 22 settled before it, so the league has a season.
 */
async function windows({ stage = 1, owner = "m1" } = {}) {
  const md22 = [done(fx("PL", 22, 1, at(-100)), [1, 1])];
  const B = at(-2);
  let md23 = [fx("PL", 23, 1, at(-6)), fx("PL", 23, 2, B), fx("PL", 23, 3, B), fx("PL", 23, 4, at(stage >= 3 ? -1 : 30))];
  md23 = [done(md23[0], [1, 0]), done(md23[1], [2, 2]),
    stage >= 2 ? done(md23[2], [0, 1]) : { ...md23[2], status: "in_play" },
    stage >= 3 ? done({ ...md23[3], startAt: at(-3.5) }, [3, 1]) : md23[3]];
  if (stage >= 3) md23[3] = { ...md23[3], startAt: at(-3.5) };
  // Matchweek 24 is on the calendar (not yet set), so the season goes on.
  const md24 = [fx("PL", 24, 1, at(120))];
  const s = world({ fixtures: [...md22, ...md23, ...md24], cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people() }] });
  await s.refresh();
  const league = JSON.parse(s.kv.store.get("league:AAAAAA"));
  s.kv.store.set("league:AAAAAA", JSON.stringify({ ...league, name: "Sports Media Prem", owner }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  s.kv.store.set("custom_slate:AAAAAA:22", slate("22", md22, owner));
  s.kv.store.set("custom_slate:AAAAAA:23", slate("23", md23, owner));
  const ts = (f) => Math.min(Date.now(), Date.parse(f.startAt)) - HOUR;
  s.kv.store.set(`picks:${md22[0].id}`, JSON.stringify({ me: { p1: 1, p2: 1, ts: ts(md22[0]) }, m1: { p1: 0, p2: 0, ts: ts(md22[0]) } }));
  const mine = [[1, 0], [2, 2], [0, 1], [3, 1]];
  const biggers = [[0, 0], [1, 1], null, [3, 1]];
  md23.forEach((f, k) => s.kv.store.set(`picks:${f.id}`, JSON.stringify({
    me: { p1: mine[k][0], p2: mine[k][1], ts: ts(f) }, ...(biggers[k] ? { m1: { p1: biggers[k][0], p2: biggers[k][1], ts: ts(f) } } : {}) })));
  await s.loop(Date.now());
  s.md23 = md23;
  return s;
}
// 1.11 (build 47): Results folded into My Picks — these items now live there.
async function results(s) {
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  return d;
}
/** The League week table's row for "you": [pos, pts]. */
async function leagueMine(d) {
  const row = d.doc.querySelector(".tr-d.is-you");
  return [row.querySelector(".tr-pos").textContent, row.querySelector(".tr-pts").textContent];
}

// --- 16 · Results as it stands, window by window ------------------------------------------

test("1.11 · YOUR WEEK under the lock bar once a game is FT: +N pts, gold place as it stands, white season — the League tab's numbers", async () => {
  const s = await windows({ stage: 1 });
  const d = await results(s);
  const strip = d.doc.querySelector(".yw-strip");
  assert.ok(strip, "no YOUR WEEK strip after a full time");
  // Directly under the lock bar, which is unchanged.
  const lock = d.doc.querySelector(".lock-bar-d");
  assert.equal(lock.nextElementSibling, strip);
  assert.match(text(lock), /^Next lock (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d · /);
  assert.equal(strip.querySelector(".yw-k").textContent, "YOUR WEEK");
  // The server's table, as League shows it: games 1 and 2 are final (5 + 5).
  assert.equal(strip.querySelector(".yw-pts").textContent, "+10 pts");
  assert.equal(strip.querySelector(".yw-gold").textContent, "1st");
  assert.equal(strip.querySelector(".yw-place .yw-cap").textContent, "as it stands ›");
  assert.equal(strip.querySelector(".is-season .yw-white").textContent, "1st");
  assert.equal(strip.querySelector(".is-season .yw-cap").textContent, "season ›");
  // Build 48: the points are Share my week's door, as it stands.
  assert.equal(strip.querySelector(".yw-me").dataset.shareMyWeek, "23");
  // No "Next results after …" line anywhere (the lock bar covers it).
  assert.doesNotMatch(text(d.doc.getElementById("app")), /Next results after|settles after the last/);
  // "as it stands ›" opens League on this week; the numbers agree.
  await d.tap(".yw-place[data-open-table='week']");
  await d.settle();
  assert.equal(d.doc.querySelector('.bottom-nav button.active').dataset.view, "league");
  assert.equal(d.doc.querySelector(".board-pill.is-on").dataset.board, "week");
  assert.deepEqual(await leagueMine(d), ["1", "10"]);
  d.close();
});

test("1.11 · played cards open the mates' sheet (with a › after the badge); the in-play and unplayed ones open their match card", async () => {
  const s = await windows({ stage: 1 });
  const d = await results(s);
  const row = (k) => d.doc.querySelector(`[data-pick-row="${s.md23[k].id}"]`);
  for (const k of [0, 1]) {
    assert.ok(row(k).querySelector(`.pk-head[data-results-game="${s.md23[k].id}"]`), `game ${k + 1} is not the sheet's door`);
    assert.ok(row(k).querySelector(".pk-foot .pts-badge + .pk-chev"), `game ${k + 1} has no ›`);
  }
  for (const k of [2, 3]) {
    assert.ok(row(k).querySelector(`.pk-head[data-expand-pick="${s.md23[k].id}"]`), `game ${k + 1} lost its match card`);
    assert.equal(row(k).querySelector(".pk-chev"), null);
  }
  await d.tap(`[data-results-game="${s.md23[0].id}"]`);
  const sheet = d.doc.querySelector(".sheet-d");
  assert.ok(sheet, "the played card did not open the sheet");
  assert.equal(sheet.querySelector(".sheet-d-score").textContent, "1-0");
  assert.match(sheet.querySelector(".sheet-d-sum").textContent, /^🎯 1 exact · 1 of 5 got the result$/);
  assert.ok(sheet.querySelector("[data-sheet-share]"), "no ⇧ Share on a settled game");
  await d.tap(".sheet-d-done");
  assert.equal(d.doc.querySelector(".sheet-d"), null);
  // The unplayed card opens its match card, as before.
  await d.tap(`[data-expand-pick="${s.md23[3].id}"]`);
  assert.ok(row(3).classList.contains("is-open"));
  assert.equal(d.doc.querySelector(".sheet-d"), null);
  d.close();
});

test("1.11 · window B settles — the strip follows (+15 pts); the last game settles — 'WEEK 23 COMPLETE · 1st 🏆 · Podium ›'", async () => {
  const two = await results(await windows({ stage: 2 }));
  assert.equal(two.doc.querySelector(".yw-pts").textContent, "+15 pts");
  assert.equal(two.doc.querySelector(".yw-place .yw-cap").textContent, "as it stands ›");
  two.close();
  const s = await windows({ stage: 3 });
  const d = await results(s);
  // Build 55: no "WEEK 23 COMPLETE · 1st 🏆 · Podium ›" strip; Your results' rows are the podium's door.
  assert.equal(d.doc.querySelector(".yw-strip"), null);
  assert.ok(d.doc.querySelector("[data-your-results] [data-results-league]"));
  // Results mode's played rows open the sheet as well.
  assert.ok(d.doc.querySelector(`[data-pick-row="${s.md23[3].id}"] [data-results-game]`));
  // The place is League's: its week table says 1st on 20.
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  await d.tap('[data-board="week"]');   // 1.12.3 · 1: League opens on Season
  if (!d.doc.querySelector(".board-body [data-round-complete]")) await d.tap('[data-league-round="prev"]');
  assert.deepEqual(await leagueMine(d), ["1", "20"]);
  d.close();
});

test("1.11 · the strip's numbers are the League tab's: the round's table and the season's, places on points (build 51), '=' where shared", () => {
  const src = sourceOf("yourWeekModel");
  assert.match(src, /const table = round\.table \|\| \[\];/);
  // Build 49: through the one place formatter — the week's shared ranks, the season's server rank.
  assert.match(src, /const weekPlace = weekPlaceOf\(table, me\);/);
  assert.match(src, /season: seasonPlaceOf\(state\.table, me\)\.text,/);
  assert.match(sourceOf("weekTableD"), /const ranks = weeklyRanks\(table\);/);
  // Build 51 (Adam): season places on points only, the same rule as the week's.
  assert.match(APP, /const seasonPlaceOf = \(table, who\) => placeIn\(table, who\);/);
  assert.match(sourceOf("seasonTableD"), /const places = pointsPlaces\(table\);/);
  // Shown only once a game in the round in view has gone full time.
  assert.match(src, /matchweekRowState\(f\) === "settled"/);
  // The same height as the lock bar (7px + 24px circles + 7px), plum.
  assert.match(CSS, /\.yw-strip \{[^}]*height: 38px;[^}]*background: #420A42;/);
  assert.match(CSS, /\.lock-bar-d \{[^}]*padding: 7px 12px;/);
});

// Build 55: the COMPLETE strip and its podium-over-My-Picks door are gone; a Your
// results row opens League on that week (test/build55.test.mjs).

// --- 6 · the mates' sheet ----------------------------------------------------------------

test("build 41 · 6: the mates' sheet — Done top right on the grip's row, FT after the second circle, no Close; ends above the tab bar", async () => {
  const s = await windows({ stage: 1 });
  const d = await results(s);
  await d.tap(`[data-results-game="${s.md23[0].id}"]`);
  const sheet = d.doc.querySelector(".sheet-d");
  const top = sheet.querySelector(".sheet-d-top");
  assert.deepEqual([...top.children].map((el) => el.className), ["", "sheet-grip", "sheet-done sheet-d-done"]);
  assert.equal(top.querySelector(".sheet-d-done").textContent, "Done");
  const head = sheet.querySelector(".sheet-d-head");
  assert.equal(head.querySelectorAll(".crest-d")[1].nextElementSibling.className, "sheet-d-ft");
  assert.equal(head.querySelector(".sheet-d-ft").textContent, "FT");
  assert.equal(sheet.querySelector(".sheet-d-close"), null);
  // Nothing in the sheet takes focus when it opens.
  assert.ok(!sheet.contains(d.doc.activeElement));
  assert.match(rule(".sheet-d-panel"), /margin-bottom: var\(--nav-total-height\);/);
  assert.match(rule(".sheet-d-ft"), /border-radius: 6px; background: #ECEEF2; color: #5E6676; font-size: \.75rem;/);
  // Swipe/scrim and Done both close it.
  await d.tap(".sheet-d-done");
  assert.equal(d.doc.querySelector(".sheet-d"), null);
  d.close();
});

// --- 4 · My Leagues -----------------------------------------------------------------------

test("build 41 · 4: My Leagues — the sheet takes focus itself, never Done; Done is plain 16px green text; 14px under the title", async () => {
  assert.match(HTML, /<dialog id="leaguesSheet" class="sheet" aria-labelledby="leaguesSheetTitle" tabindex="-1" autofocus>/);
  assert.match(sourceOf("openLeaguesSheet"), /document\.activeElement\.blur\?\.\(\);\s*sheet\.focus\?\.\(\{ preventScroll: true \}\);/);
  assert.match(rule(".sheet-done"), /border: 0; border-radius: 0; background: none; box-shadow: none; color: #0B8A4B; font-size: 1rem;/);
  assert.match(H2, /\.sheet-done:focus:not\(:focus-visible\), dialog\.sheet:focus \{ outline: none; \}/);
  assert.match(rule("dialog.sheet"), /inset: auto 0 var\(--nav-total-height\) 0;/, "ends above the tab bar");
  assert.match(rule(".sheet-head"), /margin-bottom: 14px;/);
  assert.match(rule(".sheet-row"), /min-height: 56px;/);
  // On a real boot: whatever the browser focused on open, Done does not keep it.
  const s = await windows({ stage: 1 });
  const d = await bootDevice(s, { storage: DEVICE });
  const sheet = d.doc.getElementById("leaguesSheet");
  sheet.showModal = function () { this.open = true; this.querySelector(".sheet-done").focus(); };
  await d.tap("[data-open-leagues]");
  assert.notEqual(d.doc.activeElement?.className, "sheet-done");
  d.close();
});

// --- 9 / 11 · League ----------------------------------------------------------------------

async function league(s, storage = DEVICE) {
  const d = await bootDevice(s, { storage });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  return d;
}

test("build 41 · 11: during the week the bar is ONE line — the big place, then the latest game and your badge; mates' button 40px", async () => {
  const s = await windows({ stage: 1 });
  const d = await league(s);
  // Build 55: no your-week bar on League; your place is your highlighted row.
  assert.equal(d.doc.querySelector("[data-week-bar]"), null);
  assert.ok(d.doc.querySelector(".tr-d.is-you"));
  // v1.12.1 build 69 · B: the shared status bar — under way, nothing owed: "See mates' picks ›".
  const mates = d.doc.querySelector(".lsb.lsb-mates");
  assert.equal(mates.querySelector(".lsb-main").textContent, "See mates' picks ›");
  assert.equal(mates.querySelector(".lsb-sub").textContent, "Matchweek 23 · as it stands");
  assert.equal(mates.dataset.matesPicks, "23", "1.12.3 · 2: the week's Mates' picks");
  d.close();
});

test("build 41 · 9: before the round, 'YOUR WEEK · N of M picked …… Season 2nd'; small pills, tighter rows, invite at the table's end", async () => {
  const s = await windows({ stage: 1 });
  // Matchweek 24 published and not started; Taff has picked one of two.
  const md24 = [fx("PL", 24, 1, at(50)), fx("PL", 24, 2, at(52))];
  const s2 = world({ fixtures: [...s.md23.map((f) => done({ ...f, startAt: at(-20) }, [1, 0])), ...md24], cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people() }] });
  await s2.refresh();
  const l = JSON.parse(s2.kv.store.get("league:AAAAAA"));
  s2.kv.store.set("league:AAAAAA", JSON.stringify({ ...l, name: "Sports Media Prem", owner: "m1" }));
  s2.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  s2.kv.store.set("custom_slate:AAAAAA:23", slate("23", s.md23));
  s2.kv.store.set("custom_slate:AAAAAA:24", slate("24", md24));
  s2.kv.store.set(`picks:${md24[0].id}`, JSON.stringify({ me: { p1: 1, p2: 0, ts: Date.now() - HOUR } }));
  await s2.loop(Date.now());
  const d = await league(s2);
  // Build 55: no "YOUR WEEK · N of M picked · Season Nth" bar on League.
  assert.equal(d.doc.querySelector("[data-week-bar]"), null);
  assert.doesNotMatch(text(d.doc.querySelector(".league-d")), /YOUR WEEK|Season \d/);
  assert.match(rule(".board-pill"), /min-height: 26px; padding: 3px 10px;/);
  assert.match(rule(".tr-d"), /padding-top: 6px; padding-bottom: 6px;/);
  // v1.12.1 build 69 · B: picks owed — "Make your picks ›" / "Matchweek 24 · 1 of 2 picked".
  const owed = d.doc.querySelector(".lsb.lsb-picks");
  assert.equal(owed.querySelector(".lsb-main").textContent, "Make your picks ›");
  assert.equal(owed.querySelector(".lsb-sub").textContent, "Matchweek 24 · 1 of 2 picked");
  assert.equal(d.doc.querySelector(".cta-d.is-owed"), null);
  // v1.12.1 build 69 · A: the invite row is the CARD's last row, outside the rows' scroller.
  assert.equal(d.doc.querySelector(".board-d").lastElementChild.className, "invite-row-d");
  assert.equal(d.doc.querySelector(".board-body .invite-row-d"), null);
  assert.equal(d.doc.body.textContent.includes("Scroll for all"), false);
  d.close();
});

// --- 10 · the admin's button: three states, one style ------------------------------------

test("build 41 · 10 → 1.12.1 b69 · B: not set — the admin's 'Set Matchweek 24's games ›' (new league too); a member's grey 'Waiting for <admin> to set Matchweek 24'", async () => {
  const s = await windows({ stage: 3, owner: "me" });
  const md24 = [fx("PL", 24, 1, at(60)), fx("PL", 24, 2, at(62))];
  // Matchweek 23 settled; 24 is on, not yet set.
  const s2 = world({ fixtures: [...s.md23, ...md24], cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people(), rule: { method: "manual", competitionScope: "PL", count: 2 } }] });
  await s2.refresh();
  const l = JSON.parse(s2.kv.store.get("league:AAAAAA"));
  s2.kv.store.set("league:AAAAAA", JSON.stringify({ ...l, name: "Sports Media Prem", owner: "me" }));
  s2.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  s2.kv.store.set("custom_slate:AAAAAA:23", slate("23", s.md23, "me"));
  await s2.loop(Date.now());
  const d = await league(s2);
  // v1.12.1 build 69 · B: not set — the admin's solid "Set Matchweek 24's games ›" + "Admin · before <deadline>".
  const cta = d.doc.querySelector(".lsb.lsb-set");
  assert.equal(cta.querySelector(".lsb-main").textContent, "Set Matchweek 24's games ›");
  assert.match(cta.querySelector(".lsb-sub").textContent, /^Admin · before (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d$/);
  assert.equal(cta.dataset.openPicker, "24");
  assert.equal(d.doc.querySelector(".admin-deadline-d"), null);
  d.close();
  // A league that has never published a round: the same bar.
  s2.kv.store.delete("custom_slate:AAAAAA:23");
  const fresh = await league(s2);
  assert.equal(fresh.doc.querySelector(".lsb.lsb-set .lsb-main").textContent, "Set Matchweek 24's games ›");
  fresh.close();
  // A member of a league whose week isn't set: grey "Waiting for <admin> to set Matchweek 24" (not a button).
  const l2 = JSON.parse(s2.kv.store.get("league:AAAAAA"));
  s2.kv.store.set("league:AAAAAA", JSON.stringify({ ...l2, owner: "m1" }));
  const member = await league(s2);
  const wait = member.doc.querySelector(".lsb.lsb-wait");
  assert.equal(wait.tagName, "DIV");
  assert.equal(wait.textContent, "Waiting for Biggers to set Matchweek 24");
  member.close();
  assert.doesNotMatch(sourceOf("adminRoundCta"), /usually pick/);
});

test("build 41 · 10 → 1.12.1 b69 · B: open and all picked — 'Matchweek 23 is live ✓' outlined for all; the admin's Edit link; a tap opens My Picks", async () => {
  const md23 = [fx("PL", 23, 1, at(30)), fx("PL", 23, 2, at(32))];
  const mk = async (owner) => {
    const s = world({ fixtures: md23, cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people() }] });
    await s.refresh();
    const l = JSON.parse(s.kv.store.get("league:AAAAAA"));
    s.kv.store.set("league:AAAAAA", JSON.stringify({ ...l, name: "Sports Media Prem", owner }));
    s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
    s.kv.store.set("custom_slate:AAAAAA:23", slate("23", md23, owner));
    for (const f of md23) s.kv.store.set(`picks:${f.id}`, JSON.stringify({ me: { p1: 1, p2: 1, ts: Date.now() - HOUR } }));
    return s;
  };
  // v1.12.1 build 69 · B: open, all picked — the OUTLINED "Matchweek 23 is live ✓", for everyone;
  // the admin alone gets "Edit Matchweek 23's games · until <first kick-off>" under it.
  const admin = await league(await mk("me"));
  const liveBtn = admin.doc.querySelector(".lsb.lsb-done");
  assert.equal(liveBtn.querySelector(".lsb-main").textContent, "Matchweek 23 is live ✓");
  assert.match(liveBtn.querySelector(".lsb-sub").textContent, /^All 2 picked · change until (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d$/);
  const edit = admin.doc.querySelector(".lsb-edit");
  assert.match(edit.textContent, /^✎ Edit games · until (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d$/);
  assert.equal(edit.dataset.openPicker, "23");
  assert.equal(edit.dataset.amend, "1");
  admin.close();
  const player = await league(await mk("m1"));
  const doneBtn = player.doc.querySelector(".lsb.lsb-done");
  assert.equal(doneBtn.querySelector(".lsb-main").textContent, "Matchweek 23 is live ✓");
  assert.equal(doneBtn.getAttribute("aria-label"), "Matchweek 23 is live. All 2 picked. Open My Picks");
  assert.equal(player.doc.querySelector(".lsb-edit"), null, "members never see Edit");
  await player.tap(".lsb.lsb-done");
  assert.equal(player.activeTab(), "picks");
  player.close();
});

// --- 13 · Week complete -------------------------------------------------------------------

test("build 41 · 13: Week complete — no footnote; the podium fills the screen (430px; blocks 215 / 160 / 115)", async () => {
  assert.doesNotMatch(sourceOf("roundCompleteView"), /podium-note|Medals go into/);
  // Up to 430px, filling the screen; the blocks keep 215 / 160 / 115 of it.
  assert.match(rule(".podium-steps"), /flex: 1 1 auto;[^}]*max-height: 26\.875rem; container-type: size;/);
  assert.match(rule(".podium-d"), /flex: 1 1 auto;/);
  assert.match(rule(".pod-block.is-gold"), /height: 50cqh;/);
  assert.match(rule(".pod-block.is-silver"), /height: 37\.2cqh;/);
  assert.match(rule(".pod-block.is-bronze"), /height: 26\.7cqh;/);
  const s = await windows({ stage: 3 });
  const d = await results(s);
  // 1.11 (build 47): the podium's door is under League's settled week table.
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  await d.tap('[data-board="week"]');   // 1.12.3 · 1: League opens on Season
  if (!d.doc.querySelector(".board-body [data-round-complete]")) await d.tap('[data-league-round="prev"]');
  await d.tap(".board-body [data-round-complete]");
  const app = d.doc.getElementById("app");
  assert.match(text(app), /THE MATCHWEEK 23 PODIUM/);
  assert.doesNotMatch(text(app), /Trophy cabinet\.|opens when/);
  assert.equal(app.lastElementChild.className, "podium-actions", "the screen ends with Share the podium / Full table");
  assert.equal(text(app.querySelector("[data-round-complete-close]")), "‹ League");
  d.close();
});
