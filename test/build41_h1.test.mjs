// Build 41 · H1 (Adam's TestFlight review, 2 Dec 2026; docs/build41_spec.md):
// items 1 (My Picks list), 2 (opened played match), 3 (opened pick screen),
// 5 (Pick saved), 12 (Who's in) and 15 (Share this result).
//
// Booted against the real worker where behaviour is involved; the CSS is read
// where the item is a size or a colour.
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
const H1 = CSS.slice(CSS.indexOf("Build 41 · H1"));
const rule = (sel) => {
  const at = H1.indexOf(`${sel} {`);
  assert.ok(at >= 0, `no rule for ${sel}`);
  return H1.slice(at, H1.indexOf("}", at));
};
const NICKS = ["Taff", "Biggers", "Kav", "Duey", "Hoops"];
const DEVICE = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" };

/**
 * League AAAAAA, Matchweek 23 under way: game 1 played (2-0, picks from four of
 * five), games 2–4 to come; game 2 carries a WeatherKit forecast.
 */
async function server({ members = NICKS.length, games = 4, pickedSecond = ["m1", "m2"] } = {}) {
  const md23 = Array.from({ length: games }, (_, i) => fx("PL", 23, i + 1, at(20 + (i + 1) * 2)));
  md23[0] = done({ ...md23[0], startAt: at(-3) }, [2, 0]);
  md23[1] = { ...md23[1], venue: "Old Trafford", weather: { icon: "🌧", temp: 9, desc: "Rain" } };
  const people = Array.from({ length: members }, (_, i) => ({ uid: i ? `m${i}` : "me", nick: NICKS[i] || `Mate ${i}`, since: i + 1 }));
  const s = world({ fixtures: md23, cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people }] });
  await s.refresh();
  const league = JSON.parse(s.kv.store.get("league:AAAAAA"));
  s.kv.store.set("league:AAAAAA", JSON.stringify({ ...league, name: "Sports Media Prem", owner: "m1" }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  s.kv.store.set("custom_slate:AAAAAA:23", JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: "23",
    fixtureIds: md23.map((f) => f.id), setBy: "m1", lockedAt: new Date().toISOString(),
    versions: [{ version: 1, fixtureIds: md23.map((f) => f.id), mode: "custom" }] }));
  const ts = Date.parse(md23[0].startAt) - HOUR;
  s.kv.store.set(`picks:${md23[0].id}`, JSON.stringify({ me: { p1: 2, p2: 1, ts }, m1: { p1: 2, p2: 0, ts }, m2: { p1: 3, p2: 1, ts }, m3: { p1: 1, p2: 1, ts } }));
  s.kv.store.set(`picks:${md23[1].id}`, JSON.stringify(Object.fromEntries(pickedSecond.map((u) => [u, { p1: 1, p2: 1, ts: Date.now() - HOUR }]))));
  await s.loop(Date.now());
  s.md23 = md23;
  return s;
}
const card = (d, f) => d.doc.querySelector(`[data-pick-row="${f.id}"]`);

// --- 1 · the list -------------------------------------------------------------------

test("build 41 · 1 / 42 · 20: every card is ONE shared face height (played included) that grows to fill the list, 64–100px, 6px apart", () => {
  // Build 42 · 20 replaces item 1's fixed 70px: (list height − gaps) ÷ cards, never under 64px nor over 100px.
  assert.match(rule(".pk-face"), /height: clamp\(4rem, calc\(\(100cqh - \(var\(--pk-n, 6\) - 1\) \* 6px\) \/ var\(--pk-n, 6\)\), 6\.25rem\);/);
  assert.doesNotMatch(rule(".pk-face"), /min-height|flex: 1/);
  assert.match(rule(".pk-card.is-finished .pk-face"), /border-color: #AEB5C1; background: #C8CDD6;/);
  assert.doesNotMatch(rule(".pk-card.is-finished .pk-face"), /height/, "a played card is not taller");
  // More games than fit at 64px: the list scrolls. Content stays its size, centred.
  assert.match(rule(".pk-list:not(.has-detail)"), /overflow-y: auto;/);
  assert.match(rule(".pk-row"), /flex: none;/);
  assert.match(rule(".pk-face"), /justify-content: center;/);
  assert.match(sourceOf("picksSliceD"), /--pk-n:\$\{Math\.max\(1, slots\.length\)\}/);
  assert.match(rule(".pk-list"), /gap: 6px;/);
  // The P2 "a sixth of the list" stretch is gone: the card wrapper sizes to its face.
  assert.match(H1, /\.pk-list:not\(\.has-detail\) \.pk-card:not\(\.is-open\), \.pk-list\.is-scrolling \.pk-card \{[^}]*flex: none;[^}]*height: auto;/);
  // Circles and boxes line up down the list: fixed when column, fixed score group.
  assert.match(rule(".pk-card .pk-when"), /width: 5\.25rem;/);
  assert.match(rule(".pk-card .pick-row-mark.pk-score"), /flex: none; flex-direction: row;[^}]*width: 5\.25rem;/);
  assert.match(rule(".pk-card .pk-box"), /width: 2rem; height: 2rem;/);              // 32px boxes
  assert.match(sourceOf("pickCardD"), /crestD\(match\.player1, 44\)/);               // build 44 · 25: 44px circles
});

test("build 41 · 1 / 42 · 21: a played card — the white result boxes with no FT pill; footer 'Full-time' left, 'You 2-1 [badge]' right in dark", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const c = card(d, s.md23[0]);
  assert.ok(c.classList.contains("is-finished"));
  const mark = c.querySelector("[data-row-mark]");
  assert.equal(mark.dataset.rowMark, "result");
  assert.deepEqual([...mark.querySelectorAll(".pk-box.is-final")].map((b) => b.textContent), ["2", "0"]);
  assert.equal(mark.querySelector(".pk-ft"), null, "no FT pill");
  assert.equal(mark.textContent, "2–0");
  // The footer: "Full-time" on the left; "You 2-1" and the badge on the right (no team names).
  const foot = c.querySelector(".pk-foot");
  assert.equal(foot.textContent, "Full-timeYou 2-1+1");
  assert.equal(foot.firstElementChild.className, "pk-fulltime");
  assert.equal(foot.lastElementChild.className, "pk-foot-you");
  assert.equal(foot.querySelector(".pts-badge").getAttribute("aria-label"), "1 point");
  // The words are said once, in the card's name.
  assert.match(c.querySelector("[data-expand-pick]").getAttribute("aria-label"), /final score 2-0, your pick 2-1, 1 point$/);
  d.close();
  // The CSS: no FT rule; the boxes white with #B7BDC8; the footer split left/right over the divider.
  assert.doesNotMatch(CSS, /\.pk-ft\b/);
  assert.match(rule(".pk-card .pk-box.is-final"), /border: 1\.5px solid #B7BDC8; background: #fff; color: #141A26;/);
  assert.match(rule(".pk-foot"), /justify-content: space-between;[^}]*border-top: 1px solid #AEB5C1; font-size: \.6875rem;/);
  assert.match(rule(".pk-fulltime"), /color: #3A4152; font-size: \.6875rem; font-weight: 900; letter-spacing: \.04em;/);
  assert.match(rule(".pk-you"), /color: #141A26; font-weight: 700;/);
});

test("build 41 · 1: no weather, no 'N of M mates picked' and no Apple Weather credit on the list — even when a game has a forecast", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const list = d.doc.querySelector(".pk-list");
  assert.ok(list);
  assert.equal(d.doc.querySelectorAll(".pk-list .pk-mates, .pk-list [data-whos-in], .pk-wx").length, 0);
  assert.doesNotMatch(list.textContent, /9°|🌧|mates picked/);
  assert.equal(d.doc.querySelector(".wx-credit-d"), null);
  assert.doesNotMatch(d.doc.getElementById("app").textContent, /Forecasts: Apple Weather/);
  // "Locks next" in small text over the next game's date.
  assert.equal(card(d, s.md23[1]).querySelector(".pk-label").textContent, "Locks next");
  d.close();
});

// --- 3 · the opened, unplayed game ---------------------------------------------------

test("build 41 · 3: the pick screen — hero, info line with weather and calendar, teams and form, forecast ABOVE the pick, Who's in pill, steppers, save, Apple's mark", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const f = s.md23[1];
  await d.tap(`[data-pick-row="${f.id}"] [data-expand-pick]`);
  const c = card(d, f);
  const detail = c.querySelector("[data-pick-detail]");
  assert.ok(detail);
  // No lock bar on this view; "‹ All picks" goes back.
  assert.ok(d.doc.querySelector(".pk-list").classList.contains("has-detail"));
  assert.match(CSS, /main:has\(\.pk-list\.has-detail\) \.lock-bar-d, main:has\(\.pk-list\.has-detail\) \.round-switch-d \{ display: none; \}/);
  assert.ok(d.doc.querySelector("[data-pk-back]"));
  // The hero: "Locks next", 52px circles and 38px boxes (CSS), no "SAVED".
  assert.equal(c.querySelector(".pk-label").textContent, "Locks next");
  assert.doesNotMatch(c.textContent, /SAVED/i);
  // One info line: Matchweek, venue, weather; and the calendar button.
  assert.equal(detail.querySelector(".pd-info-line").textContent.replace(/\s+/g, " ").trim(), "Matchweek 23·📍 Old Trafford·🌧 9°");
  assert.ok(detail.querySelector(".pd-cal[data-calendar-add]"));
  // Teams in full, then the forecast, then the pick state and the steppers — in that order.
  // Build 44 · 18: the detail is itself the score window; the steppers follow the lock row.
  assert.equal(detail.dataset.scoreWindow, f.id);
  const order = [".pd-teams", ".pd-forecast", ".pd-state", ".pd-steppers", ".pd-bottom", ".pd-attribution"].map((sel) => detail.querySelector(sel));
  order.reduce((a, b) => { assert.ok(a.compareDocumentPosition(b) & 4, "out of order"); return b; });
  assert.deepEqual([...detail.querySelectorAll(".pd-team-name")].map((n) => n.textContent), [f.player1, f.player2]);
  assert.equal(detail.querySelector(".pd-vs").textContent, "vs");
  assert.doesNotMatch(detail.textContent, /\bHOME\b|\bAWAY\b|Hidden from your mates|Change it anytime/);
  // Nobody has... this player hasn't picked: the hint; the pill opens Who's in (2 of 5).
  assert.equal(detail.querySelector(".pd-lock").textContent.trim(), "Tap + or − to set each score");
  assert.equal(detail.querySelector("[data-whos-in]").textContent.trim(), "2 of 5 mates picked ›");
  assert.equal(detail.querySelector("[data-lock-score]").textContent, "Lock it in");
  // Apple's official mark (the image, not text) and the legal link.
  const mark = detail.querySelector(".pd-attribution .weather-attribution img");
  assert.equal(mark.getAttribute("alt"), "Apple Weather");
  assert.match(mark.getAttribute("src"), /^icons\/weather\/Apple_Weather_blk_en_1X/);
  assert.equal(detail.querySelector(".pd-legal").getAttribute("href"), "https://weatherkit.apple.com/legal-attribution.html");
  d.close();
  assert.match(H1, /\.pk-card\.is-open:not\(\.is-finished\) \.pk-face \.crest-d \.team-crest \{ width: 3\.25rem; height: 3\.25rem;/);   // 52px
  assert.match(H1, /\.pk-card\.is-open:not\(\.is-finished\) \.pk-box \{ width: 2\.375rem; height: 2\.375rem;/);                     // 38px
  assert.match(rule(".pk-detail .pd-save"), /background: #0B7A4B;/);
});

test("build 41 · weather: a played card and an opened played card never show weather", () => {
  const played = { id: "p", player1: "A", player2: "B", startAt: at(-3), result: [1, 0], weather: { icon: "☀", temp: 14, desc: "Clear" } };
  const b = load(["picksAndPointsD", "picksAndPointsModel", "pickRowBody"], { matchweekRowState: () => "settled", currentRoundReveal: () => null,
    fixtureRevealSection: () => "<section>MATES</section>" });
  assert.doesNotMatch(b.pickRowBody(played, false), /☀|14°|Apple Weather|weather/i);
  // Weather appears only through pickDetailD, which only an editable (unplayed) game opens.
  assert.match(sourceOf("pickRowBody"), /if \(editable\) return pickDetailD\(match\);/);
  for (const fn of ["pickCardD", "pkScoreD", "pkFootD", "picksAndPointsD", "picksSliceD"]) assert.doesNotMatch(sourceOf(fn), /weatherIntel|weather/, fn);
});

// --- 5 · Pick saved -----------------------------------------------------------------

test("build 41 · 5: saving shows 'Pick saved' on THAT card (top right, role=status) — no banner, back to the list", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const f = s.md23[2];
  await d.tap(`[data-pick-row="${f.id}"] [data-expand-pick]`);
  await d.tap(`[data-pick-row="${f.id}"] [data-score-step="p1,1"]`);
  await d.tap(`[data-pick-row="${f.id}"] [data-lock-score]`);
  await d.settle();
  // Saved on the server.
  assert.deepEqual(JSON.parse(s.kv.store.get(`picks:${f.id}`)).me && { p1: JSON.parse(s.kv.store.get(`picks:${f.id}`)).me.p1, p2: JSON.parse(s.kv.store.get(`picks:${f.id}`)).me.p2 }, { p1: 1, p2: 0 });
  // Back on the list, the card says so; no other card does; no banner anywhere.
  assert.equal(d.doc.querySelector(".pk-list").classList.contains("has-detail"), false);
  const saved = [...d.doc.querySelectorAll("[data-pick-saved]")];
  assert.equal(saved.length, 1);
  assert.equal(saved[0].closest("[data-pick-row]").dataset.pickRow, f.id);
  assert.equal(saved[0].textContent, "Pick saved");
  assert.equal(saved[0].getAttribute("role"), "status");
  assert.doesNotMatch(d.doc.body.textContent, /Pick saved\./);
  assert.equal(d.doc.querySelector(".flash, [data-flash]")?.textContent?.trim() || "", "");
  // The card's boxes show the new pick, filled.
  assert.deepEqual([...card(d, f).querySelectorAll(".pk-box")].map((b) => b.textContent), ["1", "0"]);
  d.close();
  // It fades after ~2 seconds, out of flow, so the card never changes size.
  assert.match(rule(".pk-saved"), /position: absolute; top: 5px; right: 12px;[^}]*color: #0B7A4B; font-size: \.6875rem;[^}]*animation: pk-saved-fade 2\.4s linear forwards;/);
  assert.match(H1, /@keyframes pk-saved-fade \{ 0%, 70% \{ opacity: 1; \} 100% \{ opacity: 0; \} \}/);
  // Not while the save is still in flight, and not long after.
  const b = load(["pickCardD", "pkScoreD", "pkFootD"], { pickRowLabel: () => "x", pickRowKickoff: () => ({ date: "Sat 5 Dec", time: "15:00" }),
    matchweekRowState: () => "open", pickEditable: () => true, isSettledCard: () => false, shortKickoff: () => "", pickJustSaved: () => true,
    expandedPickId: null, finalScore: () => null });
  const m = { id: "g1", player1: "A", player2: "B", startAt: at(5) };
  b.picks.g1 = { p1: 1, p2: 0, savedAt: Date.now() };
  assert.match(b.pickCardD({ id: "g1", fixture: m }, { state: {}, first: null }), /Pick saved/);
  b.evalIn(`busyMatch = "g1";`);
  assert.doesNotMatch(b.pickCardD({ id: "g1", fixture: m }, { state: {}, first: null }), /Pick saved/, "shown while saving");
  b.evalIn(`busyMatch = "";`);
  b.picks.g1 = { p1: 1, p2: 0, savedAt: Date.now() - 5000 };
  assert.doesNotMatch(b.pickCardD({ id: "g1", fixture: m }, { state: {}, first: null }), /Pick saved/, "still there after 5s");
});

// --- 2 · the opened played game -------------------------------------------------------

test("build 41 · 2: opened played game — the same compact card, then PICKS AND POINTS: summary, highest first, fixed columns, 'you' highlighted", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const f = s.md23[0];
  await d.tap(`[data-pick-row="${f.id}"] [data-expand-pick]`);
  await d.settle();
  const c = card(d, f);
  // The top is the same compact played card (70px, is-finished), with the same "Full-time" footer (42 · 21).
  assert.equal(c.querySelector(".pk-foot").textContent, "Full-timeYou 2-1+1");
  assert.match(rule(".pk-list.has-detail .pk-card.is-finished .pk-face"), /height: 4\.375rem;/);
  const pp = c.querySelector(".pp-d");
  assert.ok(pp, "no PICKS AND POINTS");
  assert.equal(pp.querySelector(".pp-head").textContent, "PICKS AND POINTS · 🎯 1 exact · 3 of 5 got the result");
  const rows = [...pp.querySelectorAll(".pp-row")].map((r) => [r.querySelector(".pp-name").textContent, r.querySelector(".pp-pick").textContent, r.querySelector(".pts-badge").textContent]);
  assert.deepEqual(rows, [["Biggers", "2-0", "🎯 +5"], ["Kav", "3-1", "+2"], ["TaffYOU", "2-1", "+1"], ["Duey", "1-1", "0"], ["Hoops", "No pick", "0"]]);
  assert.ok(pp.querySelector(".pp-row.is-you"));
  // Removed: the big FINAL box, the weather, the mates pill.
  assert.equal(c.querySelector(".result-card, .pd-attribution, [data-whos-in]"), null);
  assert.doesNotMatch(c.textContent, /FINAL ·|Your pick 2-1 ·/);
  d.close();
  // Columns: picks in a fixed 34px centred column, badges one 56×24 size, the you row bordered.
  assert.match(rule(".pp-pick"), /width: 2\.125rem;[^}]*font-variant-numeric: tabular-nums; text-align: center;/);
  assert.match(rule(".pts-badge.pp-badge"), /width: 3\.5rem; height: 1\.5rem;/);
  assert.match(rule(".pp-row.is-you"), /border-color: #E3D2EC; background: #F1E6F5;/);
  assert.match(rule(".pp-row"), /border: 1px solid #E6E8EE;/);
  // A long list scrolls to its end above the tab bar: the opened list takes its own height.
  assert.match(H1, /\.pk-list\.has-detail \{ flex: none; \}/);
});

test("build 41 · 2: the summary never says '0 exact'", () => {
  const b = load(["pickPointsSummary"]);
  assert.equal(b.pickPointsSummary([{ pts: 2, exact: false }, { pts: 0, exact: false }]), "1 of 2 got the result");
  assert.equal(b.pickPointsSummary([{ pts: 5, exact: true }, { pts: 5, exact: true }, { pts: 1 }]), "🎯 2 exact · 3 of 3 got the result");
});

// --- 15 · Share this result ---------------------------------------------------------

function recorder() {
  const marks = [];
  const fills = [];
  const state = { font: "", fillStyle: "", textAlign: "left" };
  const ctx = new Proxy({
    fillText: (t, x, y) => marks.push({ text: String(t), x, y, fill: state.fillStyle }),
    measureText: (t) => ({ width: String(t).length * (Number(/(\d+)px/.exec(state.font)?.[1] || 24) * 0.58) }),
    setTransform: () => {}, fillRect: (x, y, w, h) => fills.push({ x, y, w, h, fill: state.fillStyle }),
    save: () => {}, restore: () => {}, beginPath: () => {}, closePath: () => {}, moveTo: () => {}, lineTo: () => {},
    arcTo: () => {}, arc: () => {}, fill: () => {}, stroke: () => {}, clip: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
  }, { get: (t, k) => (k in t ? t[k] : state[k]), set: (t, k, v) => { state[k] = v; return true; } });
  return { canvas: { width: 0, height: 0, getContext: () => ctx, toDataURL: () => "data:image/png;base64,AAAA" }, marks, fills };
}
const CARD_NAMES = ["CARD_H_45", "drawResultCard", "resultCardLayout", "drawCardCrest", "drawCardBadge", "drawSlimFooter", "RESULT_CARD", "BADGE_STYLE",
  "cardCanvas", "drawFitted", "fitText", "ellipsise", "roundedRect", "cardFont", "CARD", "CARD_W", "CARD_W_PX", "CARD_H_PX", "CARD_PAD",
  "CARD_GAP", "CARD_TYPE_FLOOR", "finalScore", "teamCode", "teamInitials", "RESULT_45"];

test("build 41 · 15: the result card — purple, slim header 'League · MW23 · FT', score with circles, the summary, every player with pick and badge, the one-line footer", () => {
  const made = [];
  const b = load(CARD_NAMES, { inviteLinkFor: (c) => `https://abigwood.github.io/prem-oracle/?league=${c}`, TEAM_MARKERS: {}, TEAM_CODES: { "Manchester United": "MUN", Brentford: "BRE" },
    document: { createElement: () => { const r = recorder(); made.push(r); return r.canvas; } } });
  const rows = [
    { nick: "Biggers", p1: 2, p2: 0, pts: 5, exact: true }, { nick: "Kav", p1: 3, p2: 1, pts: 2 },
    { nick: "Taff", you: true, p1: 2, p2: 1, pts: 1 }, { nick: "Hoops", none: true, pts: 0 },
  ];
  b.drawResultCard({ league: { name: "Sports Media Prem", code: "AAAAAA" }, fixture: { player1: "Manchester United", player2: "Brentford", matchday: 23, result: [2, 0] },
    model: { rows, summary: "🎯 1 exact · 3 of 4 got the result" } });
  const { marks, fills } = made.at(-1);
  const text = marks.map((m) => m.text);
  assert.equal(fills[0].fill, "#420A42", "the purple body");
  assert.ok(fills.some((f) => f.fill === "#38003C"), "the header");
  assert.ok(fills.some((f) => f.fill === "#00FF87" && f.h === 8), "the green bar");
  for (const t of ["Sports Media Prem", "MW23 · FT", "2 – 0", "MUN", "BRE", "🎯 1 exact · 3 of 4 got the result",
    "Biggers", "Kav", "Taff (you)", "Hoops", "2-0", "3-1", "2-1", "No pick", "🎯 +5", "+2", "+1", "0",
    "PREM ORACLE", " · Think you can call it?", "Join league AAAAAA · https://abigwood.github.io/prem-oracle/?league=AAAAAA"]) {
    assert.ok(text.includes(t), `missing: ${t}`);
  }
  assert.equal(marks.find((m) => m.text === "Taff (you)").fill, "#00FF87", "'you' in green");
  // The join line is fitted inside the margins (seen running off the edge on the Simulator).
  assert.match(sourceOf("drawSlimFooter"), /drawFitted\(ctx, `Join league \$\{code\} · \$\{link\}`, CARD_PAD, y \+ 110, CARD_W - CARD_PAD \* 2,/);
  // One fixed badge size for every row.
  assert.equal(new Set(fills.filter((f) => f.w === 140).map((f) => f.h)).size <= 1, true);
});

test("build 41 · 15: one card up to 22 players, two columns above — never a second image", () => {
  const b = load(["resultCardLayout", "RESULT_CARD", "CARD_W", "CARD_PAD"]);
  assert.equal(b.resultCardLayout(22, 258, 1742).columns, 1);
  assert.equal(b.resultCardLayout(23, 258, 1742).columns, 2);
  assert.equal(b.resultCardLayout(40, 258, 1742).perColumn, 20);
  for (const n of [1, 5, 15, 22, 23, 30, 44]) {
    const lay = b.resultCardLayout(n, 258, 1742);
    assert.ok(lay.perColumn * lay.rowH <= 1742 - 258, `${n} players overflow the card`);
    assert.ok(lay.perColumn * lay.columns >= n, `${n} players don't all fit`);
  }
});

test("build 41 · 15: 'Share this result' (green, one line, 40px) shares that game's card; played games only", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const shared = [];
  d.win.HTMLCanvasElement.prototype.getContext = function () { return recorder().canvas.getContext(); };
  d.win.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,AAAA";
  Object.assign(d.win.Capacitor.Plugins, {
    Filesystem: { writeFile: async () => {}, getUri: async (f) => ({ uri: `file:///cache/${f.path}` }) },
    Share: { share: async (data) => { shared.push(data); } },
  });
  const f = s.md23[0];
  await d.tap(`[data-pick-row="${f.id}"] [data-expand-pick]`);
  await d.settle();
  const button = card(d, f).querySelector("[data-share-result]");
  assert.equal(button.textContent, "Share this result");
  // Directly under PICKS AND POINTS.
  assert.ok(card(d, f).querySelector(".pp-rows").compareDocumentPosition(button) & 4);
  await d.tap(`[data-share-result="${f.id}"]`);
  await d.settle();
  assert.equal(shared.length, 1);
  assert.equal(shared[0].title, `Sports Media Prem · ${f.player1} v ${f.player2}`);
  assert.deepEqual([...shared[0].files], [`file:///cache/prem-oracle-result-${f.id}.png`]);
  // Build 46 · 30: the same words as the Results sheet's share.
  assert.match(shared[0].text, /^[A-Z]{3} \d-\d [A-Z]{3} · \d+ of \d+ got it\.( Next one's [A-Z]{3} v [A-Z]{3} (at|on \w{3} at) \d\d:\d\d 👀)? https:\/\/abigwood\.github\.io\/prem-oracle\/\?league=AAAAAA$/);
  // An unplayed game has no button and the share refuses it.
  const open = s.md23[1];
  assert.equal(card(d, open).querySelector("[data-share-result]"), null);
  d.run(`shareResultNow(${JSON.stringify(open.id)})`);
  await d.settle();
  assert.equal(shared.length, 1, "an unplayed game was shared");
  d.close();
  assert.match(rule(".pp-share"), /min-height: 40px;[^}]*border-radius: 12px; background: #14E77C;[^}]*font-weight: 900;/);
  // Built only from revealed, settled rows — the same gate PICKS AND POINTS uses.
  assert.match(sourceOf("picksAndPointsModel"), /if \(!entry\?\.revealed \|\| matchweekRowState\(match\) !== "settled"\) return null;/);
  assert.match(sourceOf("shareResultNow"), /if \(!fixture \|\| matchweekRowState\(fixture\) !== "settled"\) return;/);
});

// --- 12 · Who's in -------------------------------------------------------------------

test("build 41 · 12 (build 45 · 27: 44px): Who's in — no explainer line; the nudge button is one-line 'Share', still the share sheet", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const sent = [];
  d.win.navigator.share = async (data) => { sent.push(data); };
  const f = s.md23[1];
  await d.tap(`[data-pick-row="${f.id}"] [data-expand-pick]`);
  await d.tap(`[data-pick-row="${f.id}"] [data-whos-in]`);
  assert.equal(d.headerTitle(), "Who's in");
  assert.doesNotMatch(d.doc.getElementById("app").textContent, /You see who has picked|Nobody sees what anyone picked/);
  // The bar (with its headline) goes straight into the PICKED / NOT YET box.
  assert.equal(d.doc.querySelector(".whos-bar").parentElement.nextElementSibling.className, "whos-lists");
  const button = d.doc.querySelector("[data-nudge-share]");
  assert.equal(button.textContent, "Share");
  assert.equal(button.querySelector(".cta-d-sub"), null, "a second line survives");
  await d.tap("[data-nudge-share]");
  assert.equal(sent.length, 1);
  d.close();
  assert.match(rule(".cta-d.whos-share"), /min-height: 44px;[^}]*border-radius: 12px; font-size: \.9375rem; font-weight: 900;/);
});

test("build 41 · 12 (build 45 · 27 wording): the nudge uses the REAL picked count — '13 of 14 picked so far', never 14", async () => {
  // Fourteen players; thirteen picked (the viewer included); Hoops hasn't.
  const members = 14;
  const pickedSecond = Array.from({ length: members }, (_, i) => (i ? `m${i}` : "me")).filter((u) => u !== "m4");
  const s = await server({ members, pickedSecond });
  const d = await bootDevice(s, { storage: DEVICE });
  const f = s.md23[1];
  d.run(`openWhosIn("AAAAAA", ${JSON.stringify(f.id)}, "picks")`);
  await d.settle();
  assert.equal(d.doc.querySelector(".whos-headline").textContent, "13 of 14 picked");
  assert.match(d.doc.querySelector(".whos-msg").textContent, /^Hoops: .* and you're not in\. 13 of 14 picked so far 👀$/);
  d.close();
});

test("build 41 · 12: a pick just saved on this phone counts once, in the headline AND the nudge, before the server's list catches up", () => {
  const b = load(["whosInModel", "lockInText", "teamCode", "teamInitials", "TEAM_CODES", "pickedUids", "memberCountOf", "dayTime", "ukPart"], {
    uid: () => "me", inviteLinkFor: () => "https://x/?league=AAA",
    fixtureById: () => ({ id: "g", player1: "Arsenal", player2: "Everton", startAt: at(5) }),
    leagueStateFor: () => ({ memberCount: 3, pickedBy: { g: ["m1"] },
      table: [{ uid: "me", nick: "Taff" }, { uid: "m1", nick: "Kav" }, { uid: "m2", nick: "Duey" }] }),
  });
  b.picks.g = { p1: 1, p2: 0 };
  const model = b.whosInModel("AAA", "g");
  assert.equal(model.inn.length, 2, "the viewer's saved pick is not counted");
  assert.match(model.message, /^Duey: ARS v EVE locks in \d+h( \d+m)? and you're not in\. 2 of 3 picked so far 👀$/);
  // …and never twice once the server has it too.
  const again = load(["whosInModel", "lockInText", "teamCode", "teamInitials", "TEAM_CODES", "pickedUids", "memberCountOf", "dayTime", "ukPart"], {
    uid: () => "me", inviteLinkFor: () => "x", fixtureById: () => ({ id: "g", player1: "A", player2: "B", startAt: at(5) }),
    leagueStateFor: () => ({ memberCount: 3, pickedBy: { g: ["m1", "me"] }, table: [{ uid: "me", nick: "Taff" }, { uid: "m1", nick: "Kav" }, { uid: "m2", nick: "Duey" }] }),
  });
  again.picks.g = { p1: 1, p2: 0 };
  assert.equal(again.whosInModel("AAA", "g").inn.length, 2);
});
