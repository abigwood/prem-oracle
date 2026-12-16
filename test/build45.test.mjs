// Build 45 (docs/build45_items.md) · 27: Who's in, enhanced, and the shared
// nudge picture card. The countdown pill, "N of M picked", the name chips in
// one white card, the nudge preview with small team circles, a screen that
// spreads to the tab bar, and Share sending a PICTURE CARD plus the text.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, sourceOf } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const ruleIn = (sel) => {
  const at = CSS.lastIndexOf(`${sel} {`);
  assert.ok(at >= 0, `no rule for ${sel}`);
  return CSS.slice(at, CSS.indexOf("}", at));
};
const MIN = 60e3;
const HOUR = 60 * MIN;
const NICKS = ["Taff", "Biggers", "Kav", "Duey", "Hoops", "Lloydy", "Bryn"];

/**
 * League AAAAAA: TOT v FUL locks in 1h 37m (plus a little, so the minute holds
 * for the test), a second game a day and a half away. Only Biggers has picked
 * the first game, unless `picked` says otherwise.
 */
async function server({ members = 7, picked = ["m1"], lead = 97 * MIN + 40e3 } = {}) {
  const g1 = fx("PL", 23, 1, new Date(Date.now() + lead).toISOString(), { player1: "Tottenham Hotspur", player2: "Fulham" });
  const g2 = fx("PL", 23, 2, new Date(Date.now() + 36 * HOUR).toISOString());
  const people = Array.from({ length: members }, (_, i) => ({ uid: i === 0 ? "me" : `m${i}`, nick: NICKS[i] || `Mate ${i}`, since: i + 1 }));
  const s = world({ fixtures: [g1, g2], cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people }] });
  await s.refresh();
  const league = JSON.parse(s.kv.store.get("league:AAAAAA"));
  s.kv.store.set("league:AAAAAA", JSON.stringify({ ...league, name: "Sports Media Prem", owner: "m1" }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  const slate = { status: "published", version: 1, mode: "custom", periodKey: "23", fixtureIds: [g1.id, g2.id], setBy: "m1",
    lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: [g1.id, g2.id], mode: "custom" }] };
  s.kv.store.set("custom_slate:AAAAAA:23", JSON.stringify(slate));
  const ts = Date.now() - HOUR;
  s.kv.store.set(`picks:${g1.id}`, JSON.stringify(Object.fromEntries(picked.map((u, i) => [u, { p1: 3, p2: i, ts }]))));
  s.g1 = g1;
  s.g2 = g2;
  return s;
}
const DEVICE = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" };
const chips = (d, i) => [...d.doc.querySelectorAll(".whos-chips")[i].querySelectorAll(".whos-chip")].map((c) => c.textContent);

async function openWhos(s, opts = {}) {
  const d = await bootDevice(s, { storage: DEVICE, ...opts });
  d.run(`openWhosIn("AAAAAA", ${JSON.stringify(s.g1.id)}, "picks")`);
  await d.settle();
  return d;
}

// --- the countdown -------------------------------------------------------------------

test("build 45 · 27: the countdown says 'in 1h 37m' under a day, the kick-off a day or more away, and 'Locked' after", () => {
  const b = load(["lockInText", "lockPillText", "dayTime", "ukPart"]);
  const now = Date.parse("2026-12-05T10:53:00Z");
  assert.equal(b.lockInText(now + 97 * MIN + 59e3, now), "in 1h 37m", "minutes round down");
  assert.equal(b.lockInText(now + 2 * HOUR, now), "in 2h");
  assert.equal(b.lockInText(now + 37 * MIN, now), "in 37m");
  assert.equal(b.lockInText(now + 20e3, now), "in 1m", "the last minute is never 'in 0m'");
  assert.equal(b.lockInText(now + 23 * HOUR + 59 * MIN, now), "in 23h 59m");
  const sat = Date.parse("2026-12-05T12:30:00Z");
  assert.equal(b.lockInText(sat, sat - 25 * HOUR), "Sat 12:30");
  assert.equal(b.lockPillText(sat, sat - 25 * HOUR), "🔒 Locks Sat 12:30");
  assert.equal(b.lockPillText(now + 97 * MIN, now), "🔒 Locks in 1h 37m");
  assert.equal(b.lockPillText(now, now + 1), "🔒 Locked");
});

// --- the screen ----------------------------------------------------------------------

test("build 45 · 27: Who's in — pill on the circle row, 'N of M picked', PICKED · N and NOT YET · N chips in ONE white card", async () => {
  const s = await server({ picked: ["m1", "me"] });
  const d = await openWhos(s);
  const row = d.doc.querySelector(".whos-match");
  assert.equal(row.querySelectorAll(".crest-d").length, 2);
  const pill = row.lastElementChild;
  // Build 51: the pill on two lines beside the 80pt circles — "🔒 Locks" over "1h 37m".
  assert.equal(pill.className, "whos-lock is-stacked");
  assert.deepEqual([...pill.children].map((e) => e.textContent), ["🔒 Locks", "1h 37m"]);
  assert.equal(pill.getAttribute("aria-label"), "🔒 Locks in 1h 37m");
  assert.equal(d.doc.querySelector(".whos-when"), null, "the old 'Thu 20:00' text is gone");
  assert.equal(d.doc.querySelector(".whos-headline").textContent, "2 of 7 picked");
  assert.equal(d.doc.querySelector(".whos-headline").nextElementSibling.className, "whos-bar", "the bar under it");
  const lists = d.doc.querySelector(".whos-lists");
  assert.deepEqual([...lists.children].map((c) => c.className), ["whos-tag is-in", "whos-chips", "whos-divider", "whos-tag is-out", "whos-chips"]);
  assert.equal(lists.querySelector(".is-in").textContent, "PICKED · 2", "the PICKED count is the heading's N");
  assert.equal(lists.querySelector(".whos-tag.is-out").textContent, "NOT YET · 5");
  // In the league table's order (alphabetical while everyone is on 0).
  assert.deepEqual(chips(d, 0), ["✓\u00a0Biggers", "✓\u00a0Taff (you)"]);
  assert.deepEqual(chips(d, 1), ["Bryn", "Duey", "Hoops", "Kav", "Lloydy"]);
  assert.ok(lists.querySelector(".whos-chip.is-in.is-you"), "the 'you' chip has its own colours");
  assert.doesNotMatch(d.doc.getElementById("app").textContent, /\b3\s*[-–]\s*[01]\b/, "never what anyone picked");
  d.close();
});

test("build 45 · 27: nobody picked reads 'PICKED · 0 / Nobody yet'; everyone picked has no NOT YET and no nudge", async () => {
  const none = await openWhos(await server({ picked: [] }));
  assert.equal(none.doc.querySelector(".whos-headline").textContent, "0 of 7 picked");
  assert.equal(none.doc.querySelector(".whos-tag.is-in").textContent, "PICKED · 0");
  assert.equal(none.doc.querySelector(".whos-none").textContent, "Nobody yet");
  assert.equal(none.doc.querySelector(".whos-tag.is-out").textContent, "NOT YET · 7");
  none.close();
  const all = await openWhos(await server({ members: 3, picked: ["me", "m1", "m2"] }));
  assert.equal(all.doc.querySelector(".whos-headline").textContent, "3 of 3 picked");
  assert.equal(all.doc.querySelector(".whos-tag.is-out"), null);
  assert.equal(all.doc.querySelector(".whos-divider"), null);
  assert.equal(all.doc.querySelector("[data-nudge-share]"), null);
  all.close();
});

test("build 45 · 27: the nudge preview — names as set, small team circles inline, 'locks in 1h 37m', the link on one line without https://", async () => {
  const s = await server();
  const d = await openWhos(s);
  const msg = d.doc.querySelector(".whos-msg");
  assert.equal(msg.textContent, "Bryn, Duey, Hoops, Kav, Lloydy: TOT v FUL locks in 1h 37m and you're not in. 1 of 7 picked so far 👀");
  const crests = msg.querySelectorAll(".crest-d");
  assert.equal(crests.length, 2);
  assert.deepEqual([...crests].map((c) => c.getAttribute("style")), ["--crest:22px", "--crest:22px"]);
  assert.deepEqual([...crests].map((c) => c.getAttribute("aria-label")), ["Tottenham Hotspur", "Fulham"]);
  assert.doesNotMatch(msg.textContent, /Taff/, "never names the person sending it");
  const link = d.doc.querySelector(".whos-bubble .whos-link");
  assert.equal(link.textContent, "abigwood.github.io/prem-oracle/?league=AAAAAA");
  assert.match(ruleIn(".whos-bubble .whos-link"), /display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;/);
  // Share sits last, with the footnote, at 44px.
  const bottom = d.doc.querySelector(".whos-in-d").lastElementChild;
  assert.equal(bottom.className, "whos-bottom");
  assert.deepEqual([...bottom.children].map((c) => c.className), ["cta-d whos-share", "whos-foot"]);
  assert.match(CSS, /\.cta-d\.whos-share \{ min-height: 44px;/);
  d.close();
});

test("build 45 · 27: the pill and the preview's countdown tick while the screen is open", async () => {
  const s = await server();
  const d = await openWhos(s);
  const soon = Date.now() + 2 * HOUR + 30e3;
  // Build 51: the stacked pill ticks too, both lines and its spoken name.
  const pill = d.doc.querySelector("[data-lock-pill-lines]");
  const word = d.doc.querySelector("[data-lock-in]");
  pill.dataset.lockPillLines = String(soon);
  word.dataset.lockIn = String(soon);
  await new Promise((r) => setTimeout(r, 1150));
  assert.deepEqual([...pill.children].map((e) => e.textContent), ["🔒 Locks", "2h"]);
  assert.equal(pill.getAttribute("aria-label"), "🔒 Locks in 2h");
  assert.equal(word.textContent, "in 2h");
  d.close();
});

test("build 45 · 27: the screen spreads its sections to the tab bar, and scrolls whole when a big league needs more", () => {
  assert.match(CSS, /main:has\(\.whos-in-d\) \{ display: flex; flex-direction: column; padding-bottom: calc\(var\(--nav-total-height\) \+ 8px\);/);
  assert.match(CSS, /\.whos-in-d \{ flex: 1 0 auto; justify-content: space-between;/);
  assert.match(ruleIn(".whos-in-d > *"), /flex: none;/);
  assert.match(ruleIn(".whos-lock"), /border: 1\.5px solid #F2C14E;[^}]*background: #FFF4D6; color: #5A3D00; font-size: \.8125rem; font-weight: 900;/);
  const chip = ruleIn(".whos-chip");
  for (const want of [/height: 26px;/, /padding: 0 9px;/, /font-size: \.75rem; font-weight: 800;/, /white-space: nowrap;/]) assert.match(chip, want);
  assert.match(ruleIn(".whos-chips"), /flex-wrap: wrap; gap: 6px 5px;/);
  assert.match(ruleIn(".whos-chip.is-in"), /border-color: #BFE9D0; background: #F1FBF5; color: #0B6B3A;/);
  assert.match(ruleIn(".whos-chip.is-in.is-you"), /border-color: #9FE3BD; background: #DDF7E9; color: #420A42;/);
  assert.match(ruleIn(".whos-chip.is-out"), /border-color: #DDE1E8; background: #EDEFF3; color: #3A4152;/);
  assert.match(ruleIn(".whos-tag.is-out"), /color: #8A3D00;/);
});

// --- the card ------------------------------------------------------------------------

function recorder() {
  const marks = [];
  const fills = [];
  const state = { font: "", fillStyle: "", textAlign: "left" };
  const ctx = new Proxy({
    fillText: (t, x, y) => marks.push({ text: String(t), x, y, fill: state.fillStyle, font: state.font }),
    measureText: (t) => ({ width: String(t).length * (Number(/(\d+)px/.exec(state.font)?.[1] || 24) * 0.58) }),
    setTransform: () => {}, fillRect: (x, y, w, h) => fills.push({ x, y, w, h, fill: state.fillStyle }),
    beginPath: () => {}, closePath: () => {}, moveTo: () => {}, arcTo: () => {}, arc: () => {}, stroke: () => {},
    fill: () => fills.push({ path: true, fill: state.fillStyle }),
  }, { get: (t, k) => (k in t ? t[k] : state[k]), set: (t, k, v) => { state[k] = v; return true; } });
  return { canvas: { width: 0, height: 0, getContext: () => ctx, toDataURL: () => "data:image/png;base64,AAAA" }, marks, fills };
}
const CARD_NAMES = ["CARD_H_45", "drawWhosInCard", "whosCardChips", "WHOS_CARD", "lockPillText", "lockInText", "dayTime", "ukPart", "drawCardCrest",
  "teamCode", "teamInitials", "TEAM_CODES", "TEAM_MARKERS", "cardCanvas", "drawFitted", "fitText", "ellipsise", "roundedRect", "cardFont",
  "CARD", "CARD_W", "CARD_W_PX", "CARD_H_PX", "CARD_PAD", "CARD_TYPE_FLOOR", "inviteLinkFor", "WEB_BASE"];
function card(model) {
  const made = [];
  const b = load(CARD_NAMES, { isNativeApp: () => true, document: { createElement: () => { const r = recorder(); made.push(r); return r.canvas; } } });
  const now = Date.parse("2026-12-05T10:53:00Z");
  b.drawWhosInCard({ league: "Sports Media Prem", home: "Tottenham Hotspur", away: "Fulham", lockAt: now + 97 * MIN, picked: 1, total: 7,
    notYet: ["Kav", "Duey", "Hoops", "Lloydy", "Bryn", "Taff"], now, ...model });
  return { ...made.at(-1), b };
}
const FOOT_TOP = 1350 - 120;   // build 46 · 29: 4:5

test("build 45 · 27: the card — #420A42 with the #14E77C top bar; league + WHO'S IN; real team circles; pill; count + bar; NOT YET chips; footer", () => {
  const { marks, fills, b } = card({});
  const text = marks.map((m) => m.text);
  assert.equal(fills[0].fill, "#420A42", "the body");
  assert.deepEqual(fills[1], { x: 0, y: 0, w: 1080, h: 14, fill: "#14E77C" }, "the top bar");
  for (const t of ["Sports Media Prem", "WHO'S IN", "v", "🔒 Locks in 1h 37m", "1 of 7 picked", "NOT YET · 6", "Kav", "Duey", "Hoops", "Lloydy", "Bryn", "Taff",
    "PREM ORACLE", " · Get your pick in"]) assert.ok(text.includes(t), t);
  const at = (t) => marks.find((m) => m.text === t);
  assert.ok(at("Sports Media Prem").x < at("WHO'S IN").x, "league left, WHO'S IN right");
  // The team circles: the live badge's colours, ring and code — never blank.
  for (const [code, team] of [["TOT", "Tottenham Hotspur"], ["FUL", "Fulham"]]) {
    assert.equal(at(code).fill, b.TEAM_MARKERS[team].fg, `${code} drawn in its club colour`);
    assert.ok(fills.some((f) => f.path && f.fill === b.TEAM_MARKERS[team].bg), `${code} circle filled`);
  }
  assert.ok(at("TOT").x < at("FUL").x);
  // Top to bottom: circles, pill, count, NOT YET, footer.
  const order = ["TOT", "🔒 Locks in 1h 37m", "1 of 7 picked", "NOT YET · 6", "Kav", "PREM ORACLE"].map((t) => at(t).y);
  assert.deepEqual(order, [...order].sort((p, q) => p - q));
  // Who, never what: nothing that looks like a score, and nothing but names and counts goes in.
  assert.ok(!text.some((t) => /\d\s*[-–]\s*\d/.test(t)));
  assert.deepEqual(Object.keys(load(["whosInCardModel"]).whosInCardModel({ match: { player1: "A", player2: "B" }, lockAt: 1, inn: [{}], total: 2, out: [{ name: "X", uid: "x" }] }, "L")).sort(),
    ["away", "code", "home", "league", "lockAt", "notYet", "picked", "total"]);
});

test("1.12.3: the Who's in card prints 'Join league CODE · link' under PREM ORACLE, as every card does", () => {
  const { marks } = card({ code: "AAAAAA" });
  const join = marks.find((m) => m.text === "Join league AAAAAA · https://abigwood.github.io/prem-oracle/?league=AAAAAA");
  assert.ok(join, "the join line");
  assert.ok(join.y > marks.find((m) => m.text === "PREM ORACLE").y && join.y < 1350, "under the brand, on the card");
  const { marks: none } = card({});
  assert.ok(!none.some((m) => /^Join league/.test(m.text)), "no code, no line");
});

test("build 45 · 27: a 21-player league's chips all fit above the footer; a huge one shrinks, then ends with '+N more', never off the card", () => {
  const names = (n) => Array.from({ length: n }, (_, i) => `Mate number ${i + 1}`);
  const fits = (marks) => marks.filter((m) => /^Mate number|^\+\d+ more$/.test(m.text)).every((m) => m.y < FOOT_TOP - 10);
  const twenty = card({ notYet: names(20), total: 21 });
  assert.equal(twenty.marks.filter((m) => /^Mate number/.test(m.text)).length, 20, "all twenty named");
  assert.ok(fits(twenty.marks));
  const huge = card({ notYet: names(120), total: 121 });
  assert.ok(huge.marks.some((m) => /^\+\d+ more$/.test(m.text)), "the rest are counted, not dropped silently");
  assert.ok(fits(huge.marks));
  const shown = huge.marks.filter((m) => /^Mate number/.test(m.text)).length;
  assert.equal(huge.marks.find((m) => /more$/.test(m.text)).text, `+${120 - shown} more`);
  assert.ok(huge.marks.some((m) => m.text === "NOT YET · 120"), "the count is still the whole count");
  const long = card({ notYet: ["Bartholomew-Fitzwilliam the Unbelievably Long-Named Goalkeeper of Llanelli"] });
  assert.ok(long.marks.some((m) => /…$/.test(m.text)), "a name too long for one chip is cut with …");
});

// --- sharing -------------------------------------------------------------------------

test("build 45 · 27 (1.12.3): Share sends the PICTURE CARD only, through the share sheet (native); Prem Oracle sends nothing itself", async () => {
  const s = await server();
  const d = await openWhos(s);
  const shared = [];
  const written = [];
  const r = recorder();
  d.win.HTMLCanvasElement.prototype.getContext = function () { return r.canvas.getContext(); };
  d.win.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,AAAA";
  d.win.Capacitor.isNativePlatform = () => true;
  Object.assign(d.win.Capacitor.Plugins, {
    Filesystem: { writeFile: async (f) => { written.push(f.path); }, getUri: async (f) => ({ uri: `file:///cache/${f.path}` }) },
    Share: { share: async (data) => { shared.push(data); } },
  });
  const before = s.queued.length + s.apns.length;
  await d.tap("[data-nudge-share]");
  await d.settle();
  assert.equal(shared.length, 1);
  assert.deepEqual([...shared[0].files], ["file:///cache/prem-oracle-whos-in-AAAAAA.png"]);
  assert.deepEqual(Object.keys(shared[0]), ["files"], "1.12.3: the picture only — no title, text or url");
  assert.ok(r.marks.some((m) => m.text === "NOT YET · 6"), "the card drawn is this match's");
  assert.ok(r.marks.some((m) => m.text === "Taff"), "the card is plain names (no '(you)')");
  assert.equal(s.queued.length + s.apns.length, before, "nothing was sent by the app");
  d.close();
});

test("build 45 · 27: with no picture to be had, the text alone still goes (the same words, the link included)", async () => {
  const s = await server();
  const d = await openWhos(s);
  const sent = [];
  d.win.navigator.share = async (data) => { sent.push(data); };
  d.win.HTMLCanvasElement.prototype.getContext = () => null;
  await d.tap("[data-nudge-share]");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, "Bryn, Duey, Hoops, Kav, Lloydy: TOT v FUL locks in 1h 37m and you're not in. 1 of 7 picked so far 👀 https://abigwood.github.io/prem-oracle/?league=AAAAAA");
  assert.equal(sent[0].files, undefined);
  d.close();
});

test("build 45 · 27: the share is built inside the tap — nothing awaited before the sheet", () => {
  const src = sourceOf("shareNudge");
  assert.doesNotMatch(src, /\bawait\b/);
  assert.match(src, /drawWhosInCard\(whosInCardModel\(model, /);
  assert.match(src, /cardPng\(canvas, /);
});

// --- 28 · the Results mates' sheet: "⇧ Share this result" ------------------------------

import { buildScenario } from "../scripts/sim/scenario.mjs";

async function results(stage, league = "AAAAAA") {
  const { s, enrol } = await buildScenario(stage, { log: () => {} });
  await enrol("t45");
  const storage = { prem_oracle_uid: "t45", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA", "BBBBBB", "CCCCCC", "DDDDDD"]),
    prem_oracle_active_league: league, "prem_oracle_recovery_ack:t45": "1" };
  const d = await bootDevice(s, { storage });
  // 1.11 (build 47): the mates' sheet opens from My Picks' played cards.
  await d.tap('.bottom-nav [data-view="picks"]');
  await d.settle();
  return { s, d };
}
function nativeShare(d) {
  const shared = [];
  const r = recorder();
  d.win.HTMLCanvasElement.prototype.getContext = function () { return r.canvas.getContext(); };
  d.win.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,AAAA";
  d.win.Capacitor.isNativePlatform = () => true;
  Object.assign(d.win.Capacitor.Plugins, {
    Filesystem: { writeFile: async () => {}, getUri: async (f) => ({ uri: `file:///cache/${f.path}` }) },
    Share: { share: async (data) => { shared.push(data); } },
  });
  return { shared, r };
}
const gotIt = (d) => [...d.doc.querySelectorAll(".sheet-d-row .sheet-d-pts")].filter((c) => !/^\s*0\s*$/.test(c.textContent) && c.textContent.trim()).length;

test("build 46 · 31 (replaces 28's bottom button): '⇧ Share' pill on the score row, PICKS & POINTS on the summary line, no bottom button", async () => {
  const { d } = await results("s3");
  await d.tap("[data-results-game]");
  const panel = d.doc.querySelector(".sheet-d-panel");
  const head = panel.querySelector(".sheet-d-head");
  const pill = head.lastElementChild;
  assert.equal(pill.className, "sheet-d-sharepill");
  assert.equal(pill.previousElementSibling.className, "sheet-d-ft", "after FT, where PICKS & POINTS was");
  assert.equal(pill.textContent, "⇧ Share");
  assert.equal(pill.getAttribute("aria-label"), "Share this result");
  assert.equal(head.querySelector(".sheet-d-tag"), null, "PICKS & POINTS has moved down");
  const sum = panel.querySelector(".sheet-d-sumrow");
  assert.deepEqual([...sum.children].map((c) => c.className), ["sheet-d-sum", "sheet-d-tag"]);
  assert.equal(sum.lastElementChild.textContent, "PICKS & POINTS");
  assert.equal(sum.nextElementSibling.className, "sheet-d-list", "just above the list");
  assert.equal(panel.lastElementChild.className, "sheet-d-list", "the list takes the bottom; no big button");
  assert.equal(panel.querySelector(".sheet-d-share"), null);
  assert.equal(panel.querySelectorAll(".sheet-d-row").length, 15, "every mate in a 15-player league");
  assert.match(ruleIn(".sheet-d-sharepill"), /height: 32px; margin-left: auto; padding: 0 13px; border: 0; border-bottom: 2px solid #0B8A4B; border-radius: 999px; background: #14E77C; color: #0B3D22; font-size: \.84375rem; font-weight: 900;/);
  assert.match(ruleIn(".sheet-d-sumrow .sheet-d-tag"), /margin-left: auto; color: #0B8A4B; font-size: \.625rem; font-weight: 900; letter-spacing: \.12em;/);
  assert.match(ruleIn(".sheet-d-sumrow"), /display: flex;[^}]*justify-content: space-between;/);
  assert.doesNotMatch(CSS, /\.cta-d\.sheet-d-share/, "the bottom button's rule is gone");
  // Item 6 holds: the panel sits on the tab bar, only the list scrolls.
  assert.match(CSS, /\.sheet-d-panel \{ margin-bottom: var\(--nav-total-height\);/);
  assert.match(CSS, /\.sheet-d-list \{ flex: 1 1 auto; min-height: 0; overflow-y: auto;/);
  d.close();
});

test("build 45 · 28: Share sends item 15's card (the same renderer) and 'MUN 2-1 BRE · N of 15 got it. Next one's LIV v AVL … 👀 {link}'", async () => {
  const { s, d } = await results("s3");
  await d.tap("[data-results-game]");
  const n = gotIt(d);
  const { shared, r } = nativeShare(d);
  const before = s.queued.length + s.apns.length;
  await d.tap("[data-sheet-share]");
  await d.settle();
  assert.equal(shared.length, 1);
  assert.match(shared[0].files[0], /^file:\/\/\/cache\/prem-oracle-result-.*\.png$/);
  assert.deepEqual(Object.keys(shared[0]), ["files"], "1.12.3: the picture only");
  const text = r.marks.map((m) => m.text);
  assert.ok(text.includes("MW14 · FT"), "item 15's header");
  assert.ok(text.includes("Sports Media Prem"));
  assert.ok(text.includes("Taff") && !text.some((t) => /\(you\)/.test(t)), "you, on the card, like everyone (v1.12.1 · 6)");
  assert.ok(text.some((t) => /^Think you can call it\?|· Think you can call it\?$/.test(t)), "item 15's footer");
  assert.equal(s.queued.length + s.apns.length, before, "nothing sent by the app");
  // One renderer, not two.
  assert.match(sourceOf("shareSheetResult"), /drawResultCard\(\{ league, fixture: match, model \}\)/);
  d.close();
});

test("build 45 · 28: a 7-player league's sheet and card; with no game left to kick off the 'Next one's…' part is dropped", async () => {
  const seven = await results("res45", "CCCCCC");
  await seven.d.tap("[data-results-game]");
  assert.equal(seven.d.doc.querySelectorAll(".sheet-d-row").length, 7, "six lads and Taff");
  assert.ok(seven.d.doc.querySelector("[data-sheet-share]"));
  seven.d.close();
  const { d } = await results("done");
  await d.tap("[data-results-game]");
  const n = gotIt(d);
  const { shared } = nativeShare(d);
  await d.tap("[data-sheet-share]");
  await d.settle();
  assert.equal(shared.length, 1);
  assert.deepEqual(Object.keys(shared[0]), ["files"], "1.12.3: the picture only");
  d.close();
});

test("build 45 · 28: never before the result — a kicked-off, unsettled game's sheet has no Share button", async () => {
  const { d } = await results("s3r");
  // My Picks only lets a played game be tapped; open the live one's sheet anyway.
  d.run(`resultsSheetId = "pl-2026-27-1404-home-away"; render()`);
  await d.settle();
  assert.ok(d.doc.querySelector(".sheet-d-panel"), "the live game's sheet is open");
  assert.equal(d.doc.querySelector(".sheet-d-ft"), null, "not full-time");
  assert.equal(d.doc.querySelector("[data-sheet-share]"), null, "no share before the result");
  d.run(`resultsSheetId = "pl-2026-27-1401-home-away"; render()`);
  await d.settle();
  assert.ok(d.doc.querySelector("[data-sheet-share]"), "the settled one has it");
  // And the model the share draws from refuses anything not revealed AND settled.
  assert.match(sourceOf("picksAndPointsFrom"), /if \(!entry\?\.revealed \|\| matchweekRowState\(match\) !== "settled"\) return null;/);
  d.close();
});

test("build 45 · 28: '🎯 N exact' only when N > 0, everywhere — the sheet, the card, and the 1.9 'Your results' line", () => {
  const b = load(["pickPointsSummary"]);
  assert.equal(b.pickPointsSummary([{ pts: 1, exact: false }, { pts: 0, exact: false }]), "1 of 2 got the result");
  assert.equal(b.pickPointsSummary([{ pts: 5, exact: true }, { pts: 0, exact: false }]), "🎯 1 exact · 1 of 2 got the result");
  const line = sourceOf("yourResultsBlock");
  assert.match(line, /\$\{s\.exact \? ` · 🎯 \$\{plural\(s\.exact, "exact score"\)\}` : ""\}/);
});
