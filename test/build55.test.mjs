// Build 55 (1.11.0, Adam 7 Dec):
//   1–3 · the admin's "Set the games for Week 15 · 8–14 Dec" (build 58 wording; was "Pick the games") on League and My
//         Picks (one centred line; 16pt → 13pt → short label); no "Waiting on your
//         host" for the admin.
//   ·    League: no purple your-week bar in any state.
//   ·    League's invite row: "⇧ Invite · CODE" pill + "＋ New league".
//   ·    My Picks, settled week: no COMPLETE strip, no scorecard links, no sticky band;
//         a Your results row opens League on that league's settled week.
//   56 ·  …with no "‹ My Picks" back button (the tab bar is the way back).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { sourceOf, APP, load } from "./harness.mjs";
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

// --- build 55 ----------------------------------------------------------------------------

const WIN = ["pickGamesLabels", "compactDayRange", "weekDateRange", "weekBounds", "MONTHS_SHORT", "isWindowKey", "isSlotKey"];

test("55 · 1–2: the admin's button — 'Set the games for Week 15 · 8–14 Dec', short 'Set Week 15 games · 8–14 Dec'", () => {
  const b = load(["pickGamesLabels", "compactDayRange"], {
    roundNameD: (state, p) => (p === "w2026-12-08" ? "Week 15" : "Matchweek 24"),
    isWindowKey: (p) => /^w\d{4}-\d\d-\d\d$/.test(p),
    weekDateRange: () => "8–14 Dec",
    dayDate: (ms) => new Date(ms).toUTCString().replace(/^(\w+), 0?(\d+) (\w+).*$/, "$1 $2 $3"),
    adminPickModel: () => null,
  });
  assert.deepEqual({ ...b.pickGamesLabels({}, "w2026-12-08", null) }, { full: "Set the games for Week 15 · 8–14 Dec", short: "Set Week 15 games · 8–14 Dec" });
  // A matchweek league names the days its games are on.
  const m = { firstKick: Date.parse("2026-12-13T12:30:00Z"), lastKick: Date.parse("2026-12-14T20:00:00Z") };
  assert.equal(b.pickGamesLabels({}, "24", m).full, "Set the games for Matchweek 24 · 13–14 Dec");
  assert.equal(b.compactDayRange(Date.parse("2026-11-29T15:00:00Z"), Date.parse("2026-12-05T15:00:00Z")), "29 Nov – 5 Dec");
  assert.equal(b.compactDayRange(Date.parse("2026-12-13T15:00:00Z"), Date.parse("2026-12-13T19:00:00Z")), "13 Dec");
});

test("55 · the button is ONE centred line: 16pt, shrinking to 13pt, then the short label — never '…'", () => {
  const rule = (sel) => { const all = [...CSS.matchAll(new RegExp(`${sel.replace(/[.]/g, "\\.")} \\{([^}]*)\\}`, "g"))]; return all.at(-1)?.[1] || ""; };
  const label = rule(".cta-d.cta-one.pick-games-d .cta-d-main");
  for (const want of [/white-space: nowrap;/, /text-align: center;/, /font-size: 16px;/, /text-overflow: clip;/]) assert.match(label, want);
  assert.match(rule(".cta-d.cta-one.pick-games-d"), /justify-content: center;/);
  // The fitter, with a fake layout: width = characters × size × 0.55.
  // Build 59: the room is the button's own, inside the host card (as My Picks' is).
  const fit = (room) => {
    const dom = new JSDOM(`<div class="slate-notice-host"><button class="pick-games-d"><span class="cta-d-main" data-full="Set the games for Week 15 · 8–14 Dec" data-short="Set Week 15 games · 8–14 Dec">x</span></button></div>`);
    const el = dom.window.document.querySelector(".cta-d-main");
    Object.defineProperty(el.parentElement, "clientWidth", { get: () => room });
    Object.defineProperty(el, "scrollWidth", { get: () => el.textContent.length * parseFloat(el.style.fontSize || "16") * 0.55 });
    const b = load(["fitPickGamesButtons", "pickGamesCardInset", "PICK_GAMES_MAX_PX", "PICK_GAMES_MIN_PX"], { getComputedStyle: dom.window.getComputedStyle, document: dom.window.document });
    b.fitPickGamesButtons(dom.window.document);
    return [el.textContent, el.style.fontSize];
  };
  assert.deepEqual(fit(400), ["Set the games for Week 15 · 8–14 Dec", "16px"]);       // 393pt and wider
  assert.deepEqual(fit(300), ["Set the games for Week 15 · 8–14 Dec", "15px"]);       // shrinks (build 58: one letter shorter than "Pick")
  assert.deepEqual(fit(240), ["Set Week 15 games · 8–14 Dec", "15.5px"]);             // short label
});

test("55 · 1–3: admin, week not set — League and My Picks carry the same green button; no 'Waiting on your host' for the admin; no bar", async () => {
  const s = await windows({ stage: 3, owner: "me" });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  const league = d.doc.querySelector(".league-d .pick-games-d");
  assert.ok(league, "League's button");
  assert.match(text(league), /^Set the games for Matchweek 24 · \d/);
  assert.ok(league.classList.contains("cta-d") && league.classList.contains("cta-one"));
  assert.match(d.doc.querySelector(".admin-deadline-d").textContent, /^Not picked by .+\? We'll pick a random \d+ for you\.$/);
  assert.equal(d.doc.querySelector("[data-week-bar]"), null, "no purple bar");
  const dest = league.dataset.openPicker;
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  // My Picks' card — here above last week's results: the same button, the same door.
  const mine = d.doc.querySelector(".slate-notice-host .pick-games-d");
  assert.ok(mine, "My Picks' button");
  assert.equal(text(mine), text(league));
  assert.equal(mine.className, league.className);
  assert.equal(mine.dataset.openPicker, dest);
  assert.match(text(d.doc.querySelector(".slate-notice-host")), /^(Set this week's fixtures for |Matchweek 24 is open — set your fixtures)/);
  assert.ok(d.doc.querySelector("[data-your-results]"), "Your results stay");
  assert.doesNotMatch(text(d.doc.getElementById("app")), /Waiting on your host/);
  d.close();
});

test("55 · 2: My Picks' host card — the green button (not the old purple 'Pick fixtures for …'), heading kept", () => {
  const src = sourceOf("slateNotice");
  assert.match(src, /\$\{adminPickButtonD\(leagueState, period\)\}/);
  assert.doesNotMatch(src, /Pick fixtures for/);
  assert.match(src, /Set this week's fixtures for \$\{escapeHTML\(leagueState\.name\)\}/);
});

test("55 · League has no your-week bar in any state (before, during, settled, admin)", async () => {
  for (const [stage, owner] of [[1, "m1"], [3, "m1"], [3, "me"]]) {
    const s = await windows({ stage, owner });
    const d = await bootDevice(s, { storage: DEVICE });
    await d.tap('.bottom-nav button[data-view="league"]');
    await d.settle();
    assert.equal(d.doc.querySelector("[data-week-bar], .week-bar-d"), null, `stage ${stage} ${owner}`);
    assert.doesNotMatch(text(d.doc.querySelector(".league-d")), /YOUR WEEK|You won it|won the week|SETTLED ·/);
    assert.ok(d.doc.querySelector(".tr-d.is-you"), "your row, highlighted");
    d.close();
  }
  assert.doesNotMatch(APP, /function weekBarD|function weekBarModel/);
});

test("55 · invite row: '⇧ Invite · CODE' pill (tap shares, hold copies), '＋ New league' far right; no 'Share link ›'", async () => {
  const s = await windows({ stage: 1 });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  const row = d.doc.querySelector(".invite-row-d");
  const pillEl = row.querySelector(".invite-pill-d");
  assert.equal(text(pillEl), "⇧Invite · AAAAAA");   // the icon's gap is CSS
  assert.equal(pillEl.dataset.shareLeague, "AAAAAA");
  assert.equal(pillEl.dataset.inviteCopy, "AAAAAA");
  assert.match(pillEl.getAttribute("aria-label"), /Touch and hold to copy the code/);
  // v1.12.1 · 4: ONE row — the invite fills, then ⚙ Manage and ＋ New.
  assert.deepEqual([...row.children].map((el) => el.className), ["invite-pill-d", "ghost-pill foot-pill", "ghost-pill foot-pill"]);
  assert.doesNotMatch(text(row), /Share link/);
  assert.equal(row.querySelector(".invite-code-d"), null);
  const rule = (sel) => [...CSS.matchAll(new RegExp(`(^|\\n)${sel.replace(/[.]/g, "\\.")} \\{([^}]*)\\}`, "g"))].at(-1)?.[2] || "";
  const p = rule(".invite-pill-d");
  for (const want of [/height: 44px; min-height: 44px;/, /background: #E8F8EE;/, /border: 1\.5px solid #9FE3BD;/, /font-size: 14px;/, /white-space: nowrap;/]) assert.match(p, want);
  assert.match(rule(".invite-row-d .invite-pill-d"), /flex: 1 1 auto; min-width: 0;/);
  assert.match(CSS, /@media \(max-width: 340px\) \{[^@]*\.invite-row-d \.invite-pill-d \{ gap: 4px; padding: 0 11px; font-size: 13px; \}/);
  // Hold: copies the code, and the click it ends in does not also share.
  const copied = [];
  Object.defineProperty(d.win.navigator, "clipboard", { value: { writeText: async (t) => { copied.push(t); } }, configurable: true });
  const shared = [];
  d.win.navigator.share = async (x) => { shared.push(x); };
  const ev = (type, extra = {}) => { const e = new d.win.Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { clientX: 10, clientY: 10, ...extra }); return e; };
  const D = d.win.Date;
  const realNow = D.now;
  let t = realNow();
  D.now = () => t;
  try {
    pillEl.dispatchEvent(ev("pointerdown"));
    t += 700;
    pillEl.dispatchEvent(ev("pointerup"));
    pillEl.dispatchEvent(new d.win.MouseEvent("click", { bubbles: true, cancelable: true }));
  } finally { D.now = realNow; }
  await d.settle();
  assert.deepEqual(copied, ["AAAAAA"]);
  assert.equal(shared.length, 0, "a hold does not share");
  d.close();
});

test("55 · My Picks, settled week: no 'WEEK N COMPLETE' strip, no scorecard links; the sticky bar is no box when empty", async () => {
  const s = await windows({ stage: 3 });
  const d = await results(s);
  assert.ok(d.doc.querySelector("[data-your-results]"));
  assert.equal(d.doc.querySelector(".yw-strip"), null);
  assert.doesNotMatch(text(d.doc.getElementById("app")), /COMPLETE ·|scorecard ›/);
  assert.equal(d.doc.querySelector("[data-open-scorecard]"), null);
  assert.match(CSS, /\.matchweek-context:empty \{ display: none; \}/);
  d.close();
});

test("55/56 · a Your results row opens League for THAT league on 'This week', stepped back to the settled week — even with the next week published; no back button (56)", async () => {
  const s = await windows({ stage: 3 });
  const d = await results(s);
  const row = d.doc.querySelector('[data-your-results] [data-results-league="AAAAAA"]');
  assert.equal(row.dataset.resultsPeriod, "23");
  // Matchweek 24 is published (and unpicked) before the tap.
  s.kv.store.set("custom_slate:AAAAAA:24", slate("24", [fx("PL", 24, 1, at(120))]));
  await d.tap('[data-your-results] [data-results-league="AAAAAA"]');
  await d.settle(); await d.settle();
  assert.equal(d.activeTab(), "league");
  assert.equal(d.doc.querySelector('.board-pill[data-board="week"]').getAttribute("aria-pressed"), "true", "This week");
  assert.match(text(d.doc.querySelector(".round-nav-label")), /^Matchweek 23 · settled$/);
  assert.ok(d.doc.querySelector('.board-body [data-round-complete="23"]'), "🏆 Matchweek 23 podium ›");
  assert.ok(d.doc.querySelector('.board-body [data-week-games="23"]'), "Matchweek 23 games ›");
  assert.match(text(d.doc.querySelector('.board-body [data-round-complete="23"]')), /🏆 .*23 podium ›/);
  // Build 56: no "‹ My Picks" back button — League's first thing is the pills' card;
  // the My Picks tab in the bottom bar is the way back.
  assert.equal(d.doc.querySelector("[data-league-back-picks], .league-d > .whos-back"), null);
  // The first thing in League is its own content (here Week 24's "Pick 1 more game"), not a back button.
  assert.doesNotMatch(d.doc.querySelector(".league-d").firstElementChild.className, /whos-back/);
  assert.doesNotMatch(text(d.doc.querySelector(".league-d")), /‹ My Picks/);
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  assert.equal(d.activeTab(), "picks");
  // Matchweek 24 is published now, so My Picks has moved on to it.
  assert.ok(d.doc.querySelector('[data-pick-row="pl-2026-27-2401-home-away"]'), "My Picks, on Matchweek 24");
  d.close();
});
