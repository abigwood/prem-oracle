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
import { sourceOf } from "./harness.mjs";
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
async function results(s) {
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="results"]');
  await d.settle();
  return d;
}

// --- 16 · Results as it stands, window by window ------------------------------------------

test("build 41 · 16: Results fills in window by window — a game counts once its kick-off window has settled", async () => {
  const s = await windows({ stage: 1 });
  const d = await results(s);
  // Window A is complete: its game shows the score and the badge, and opens the mates' sheet.
  const a = d.doc.querySelector(`[data-results-game="${s.md23[0].id}"]`);
  assert.equal(a.querySelector(".rg-score b").textContent, "1-0");
  assert.equal(a.querySelector(".pts-badge").textContent, "🎯 +5");
  // Window B: game 2 is final but game 3 is still being played — neither counts yet.
  const cards = [...d.doc.querySelectorAll(".results-games-d > .rg-card")];
  assert.equal(cards.length, 4);
  for (const k of [1, 2, 3]) {
    const card = cards[k];
    assert.ok(card.classList.contains("is-tocome"), `game ${k + 1} still to come`);
    assert.equal(card.tagName, "DIV", "not a door: its picks and points come with its window");
    assert.equal(card.querySelector(".rg-score b").textContent, "v");
    assert.match(card.querySelector(".rg-kick").textContent, new RegExp(`^${DAY_TIME.source}$`), "its kick-off where the badge goes");
    assert.match(card.querySelector(".rg-you").textContent, /^you \d-\d$/, "your pick still shown");
    assert.equal(card.querySelector(".pts-badge"), null);
  }
  // Only window A's points: 5, not the 10 the server's table already holds.
  assert.equal(d.doc.querySelector(".results-hero .hero-k").textContent, "YOUR WEEK SO FAR");
  assert.equal(d.doc.querySelector(".results-hero .hero-big").textContent, "+5 pts");
  assert.equal(d.doc.querySelector(".place-gold").textContent, "1st");
  assert.equal(d.doc.querySelector(".place-link .place-cap").textContent, "as it stands ›");
  // The header: gold AS IT STANDS · DAY HH:MM. The lock bar names the next window.
  assert.match(pill(d).querySelector("[aria-hidden]").textContent, /^AS IT STANDS · (MON|TUE|WED|THU|FRI|SAT|SUN) \d\d:\d\d$/);
  assert.ok(pill(d).classList.contains("is-standing"));
  assert.match(d.doc.querySelector(".lock-bar-d.is-one").textContent, /^Next results after the \d\d:\d\d games$/);
  // No podium, no share row, until the week settles.
  assert.equal(d.doc.querySelector(".results-actions-d"), null);
  assert.equal(d.doc.querySelector(".podium-link-d"), null);
  d.close();
});

test("build 41 · 16: window B settles — its games fill in together; the last window is named in the lock bar", async () => {
  const s = await windows({ stage: 2 });
  const d = await results(s);
  for (const k of [0, 1, 2]) assert.ok(d.doc.querySelector(`[data-results-game="${s.md23[k].id}"] .pts-badge`), `game ${k + 1} counts`);
  assert.equal(d.doc.querySelector(".results-hero .hero-big").textContent, "+15 pts");
  const last = s.md23[3];
  const bar = d.doc.querySelector(".lock-bar-d.is-one").textContent;
  assert.match(bar, /^Week settles after the last game · \S+ v \S+ \d\d:\d\d$/);
  assert.match(d.doc.querySelector(".rg-card.is-tocome").getAttribute("aria-label"), new RegExp(`^${last.player1} v ${last.player2}, kicks off`));
  assert.match(pill(d).textContent, /AS IT STANDS/);
  d.close();
});

test("build 41 · 16: the last game settles — WEEK SETTLED (green), the final place, the podium + Share my week row", async () => {
  const s = await windows({ stage: 3 });
  const d = await results(s);
  assert.equal(pill(d).querySelector("[aria-hidden]").textContent, "MATCHWEEK 23 SETTLED");
  assert.ok(pill(d).classList.contains("is-done"));
  assert.equal(d.doc.querySelector(".results-hero .hero-k").textContent, "YOUR WEEK");
  assert.equal(d.doc.querySelector(".results-hero .hero-big").textContent, "+20 pts");
  assert.equal(d.doc.querySelector(".place-link .place-cap").textContent, "this week ›");
  assert.equal(d.doc.querySelectorAll(".rg-card.is-tocome").length, 0);
  const row = d.doc.querySelector(".results-actions-d");
  assert.deepEqual([...row.children].map((b) => text(b)), ["🏆 Week 23 podium ›", "Share my week"]);
  d.close();
});

test("build 41 · 16: the same settle events as the League tab — settlementWindows over the round's reveal, nothing new from the worker", () => {
  const src = sourceOf("resultsStanding");
  assert.match(src, /settlementWindows\(round\?\.reveal, slateIdsOf\(round\)\)/);
  assert.match(src, /windowPointsByUid/);
  assert.match(sourceOf("weeklyMovement"), /settlementWindows\(reveal, slateIds, lookup\)/, "the League tab's movement uses the same windows");
});

// --- 7 · Results -------------------------------------------------------------------------

test("build 41 · 7: one-line lock bar, '🎯 +5' badges all one fixed size, the short label, two equal 40px buttons", async () => {
  const s = await windows({ stage: 3 });
  const d = await results(s);
  // Matchweek 23 is settled; the bar says when 24 opens, in one line ("we'll ping you" dropped).
  const bar = d.doc.querySelector(".lock-bar-d.is-one");
  assert.equal(text(bar), "Matchweek 24 opens when Biggers picks the games");
  assert.match(rule(".lock-bar-d.is-one > span"), /text-overflow: ellipsis; white-space: nowrap;/);
  assert.equal(d.doc.querySelector(".games-head-d").textContent, "YOUR 4 GAMES · TAP ONE FOR YOUR MATES' PICKS");
  // Every badge on the cards and in the mates' sheet: ONE rule, one width and height.
  assert.match(H2, /\.rg-pill \.pts-badge, \.sheet-d-pts \.pts-badge \{[^}]*width: 4\.25rem; height: 1\.5rem;/);
  assert.match(rule(".rg-kick"), /width: 4\.25rem; height: 1\.5rem;[^}]*border: 1\.5px dashed #C9CED6;/);
  assert.match(rule(".results-actions-d > *"), /flex: 1 1 0;[^}]*min-height: 40px;[^}]*border-radius: 12px; font-size: \.875rem; font-weight: 900;/);
  assert.match(rule(".results-actions-d"), /gap: 8px;/);
  // The result cards take the freed height: a sixth of the list each.
  assert.match(rule(".rg-card"), /height: max\(3\.5rem, calc\(\(100cqh - 30px\) \/ 6\)\);/);
  // The spoken label is unchanged.
  assert.match(d.doc.querySelector("[data-results-game] .pts-badge").getAttribute("aria-label"), /^Exact score, 5 points$/);
  d.close();
});

test("build 41 · 7: 'Share my week' shares the existing weekly card for the settled round, inside the tap", async () => {
  const s = await windows({ stage: 3 });
  const d = await results(s);
  const shared = [];
  // A drawing context that only records (JSDOM has no canvas).
  const ctx = new Proxy({ measureText: (t) => ({ width: String(t).length * 14 }),
    createLinearGradient: () => ({ addColorStop: () => {} }) }, { get: (t, k) => (k in t ? t[k] : () => {}), set: () => true });
  d.win.HTMLCanvasElement.prototype.getContext = () => ctx;
  d.win.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,AAAA";
  Object.assign(d.win.Capacitor.Plugins, {
    Filesystem: { writeFile: async () => {}, getUri: async (f) => ({ uri: `file:///cache/${f.path}` }) },
    Share: { share: async (data) => { shared.push(data); } },
  });
  await d.tap("[data-share-my-week]");
  await d.settle();
  assert.equal(shared.length, 1);
  assert.equal(shared[0].title, "Sports Media Prem Matchweek 23 result");
  assert.match([...shared[0].files][0], /prem-oracle-week-AAAAAA-23\.png$/);
  d.close();
});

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
  const bar = d.doc.querySelector("[data-week-bar]");
  assert.ok(bar.classList.contains("is-live") && bar.classList.contains("is-one"));
  assert.deepEqual([...bar.children].map((el) => el.className), ["wb-place", "wb-res"]);
  assert.equal(bar.querySelector(".wb-line"), null, "no 'N pts · behind …' line");
  assert.match(bar.querySelector(".wb-you").textContent, /^· you \d-\d$/);
  assert.ok(bar.querySelector(".pts-badge"));
  const mates = d.doc.querySelector(".mates-cta-d");
  assert.ok(mates.classList.contains("cta-one"));
  assert.equal(mates.querySelector(".cta-d-sub"), null);
  assert.match(rule(".cta-d.cta-one.mates-cta-d"), /min-height: 2\.5rem;/);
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
  const bar = d.doc.querySelector("[data-week-bar]");
  assert.ok(bar.classList.contains("is-one"));
  assert.equal(bar.querySelector(".wb-k").textContent, "YOUR WEEK");
  assert.equal(bar.querySelector(".wb-line").textContent, "1 of 2 picked");
  assert.match(text(bar.querySelector(".wb-season")), /^Season\s*\d+(st|nd|rd|th)/);
  assert.doesNotMatch(text(bar), /Beat |won /, "no chase line");
  assert.match(rule(".week-bar-d.is-one"), /min-height: 2\.5rem;/);
  assert.match(rule(".board-pill"), /min-height: 26px; padding: 3px 10px;/);
  assert.match(rule(".tr-d"), /padding-top: 6px; padding-bottom: 6px;/);
  // "Pick N more games" still shows, kept compact (one line, 44px).
  const owed = d.doc.querySelector(".cta-d.is-owed");
  assert.equal(owed.querySelector(".cta-d-main").textContent, "Pick 1 more game");
  assert.match(rule(".cta-d.cta-one"), /flex-direction: row;[^}]*min-height: 2\.75rem;[^}]*border-radius: 12px;/);
  assert.match(rule(".cta-d.cta-one .cta-d-main"), /font-size: 1rem;/);
  // The invite row is the table's last row, for every player.
  const body = d.doc.querySelector(".board-body");
  assert.equal(body.lastElementChild.className, "invite-row-d");
  assert.equal(d.doc.body.textContent.includes("Scroll for all"), false);
  d.close();
});

// --- 10 · the admin's button: three states, one style ------------------------------------

test("build 41 · 10: 'Set matches for Matchweek 24' (a league that has played) · 'Set your first matches' (a new one) — one line, the deadline line kept", async () => {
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
  const cta = d.doc.querySelector(".admin-pick-d");
  assert.equal(text(cta), "Set matches for Matchweek 24");
  assert.ok(cta.classList.contains("cta-one"));
  assert.equal(cta.querySelector(".cta-d-sub"), null);
  assert.match(d.doc.querySelector(".admin-deadline-d").textContent, /^Not picked by .+\? We'll pick a random 2 for you\.$/);
  d.close();
  // A league that has never published a round.
  s2.kv.store.delete("custom_slate:AAAAAA:23");
  const fresh = await league(s2);
  assert.equal(text(fresh.doc.querySelector(".admin-pick-d")), "Set your first matches");
  fresh.close();
  assert.doesNotMatch(sourceOf("adminRoundCta"), /usually pick/);
});

test("build 41 · 10: 'Matchweek 23 is live ›' for the admin; '2 of 2 picked ✓' for a player — one line each, the same 44px style", async () => {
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
  const admin = await league(await mk("me"));
  const liveBtn = admin.doc.querySelector(".admin-live-cta");
  assert.equal(text(liveBtn), "Matchweek 23 is live ›");
  assert.ok(liveBtn.classList.contains("cta-one"));
  assert.equal(admin.doc.querySelector(".player-done-d"), null);
  admin.close();
  const player = await league(await mk("m1"));
  const doneBtn = player.doc.querySelector(".player-done-d");
  assert.equal(text(doneBtn), "2 of 2 picked ✓");
  assert.ok(doneBtn.classList.contains("cta-one"));
  assert.equal(doneBtn.getAttribute("aria-label"), "2 of 2 picked. Open My Picks");
  assert.equal(player.doc.querySelector(".is-owed"), null);
  await player.tap(".player-done-d");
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
  await d.tap("[data-round-complete]");
  const app = d.doc.getElementById("app");
  assert.match(text(app), /THE MATCHWEEK 23 PODIUM/);
  assert.doesNotMatch(text(app), /Trophy cabinet\.|opens when/);
  assert.equal(app.lastElementChild.className, "podium-actions", "the screen ends with Share the podium / Full table");
  d.close();
});
