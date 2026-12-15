// v1.10 Slice E — Week complete, the podium share card, purple share cards, 🎯 exact
// score and points colours, and the empty week table.
//
// Unit tests on the pure pieces (the tie rule, the badge, the exact counts, the
// card drawing) and boot tests of the whole app against the real worker.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { load, sourceOf, APP } from "./harness.mjs";
import { bootDevice, tapOf } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const plain = (v) => JSON.parse(JSON.stringify(v));
const PODIUM = ["podiumStepsD", "podiumAwardsD", "podiumOrderD", "podiumNamesD", "podiumStepSpoken", "youFinishedModel", "ordinal", "weeklyRanks", "sharedRankByUid", "PLACE_EMOJI", "ORDINALS"];
const box = () => load(PODIUM, { uid: () => "me" });

/** The server's podium rule (worker/src/logic.js podiumFromTable), for the fixtures below. */
const PLACES = ["gold", "silver", "bronze"];
function serverPodium(table) {
  if (!table.length || Math.max(...table.map((r) => r.pts)) <= 0) return [];
  const places = Math.min(3, table.length);
  return table.filter((r) => r.pts > 0).map((r) => ({ uid: r.uid, rank: table.filter((o) => o.pts > r.pts).length + 1, pts: r.pts }))
    .filter((r) => r.rank <= places).map((r) => ({ ...r, place: PLACES[r.rank - 1] }));
}
const table = (...pts) => pts.map((p, i) => ({ uid: i === 0 ? "me" : `u${i}`, nick: ["Taff", "Benaud", "Kav", "Duey", "Hoops", "Robbo", "Gav", "Sis"][i] || `Mate ${i}`, pts: p, exact: 0 }));
const steps = (t) => plain(box().podiumStepsD(t, serverPodium(t), t.length, "me"));
const summary = (s) => s.map((x) => ({ label: x.label, medal: x.medal, who: x.people.map((p) => p.nick), pts: x.pts }));

// --- the tie rule ------------------------------------------------------------------

test("E · ties: no tie — 1st, 2nd, 3rd on their steps with 🏆 🥈 🥉", () => {
  assert.deepEqual(summary(steps(table(14, 12, 11, 8))), [
    { label: "1", medal: "🏆", who: ["Taff"], pts: 14 },
    { label: "2", medal: "🥈", who: ["Benaud"], pts: 12 },
    { label: "3", medal: "🥉", who: ["Kav"], pts: 11 },
  ]);
});

test("E2 · ties: two tied for 1st share the gold step, the next player is bronze on the 3rd step; no 2nd step, no 4th", () => {
  const s = steps(table(9, 9, 7, 6));
  assert.deepEqual(summary(s), [
    { label: "1", medal: "🏆", who: ["Taff", "Benaud"], pts: 9 },
    { label: "3", medal: "🥉", who: ["Kav"], pts: 7 },
  ]);
  // Two names: both on the step, one line each (never "+1").
  assert.deepEqual(plain(box().podiumNamesD(s[0])), { lines: ["Taff", "Benaud"], more: 0 });
  assert.match(box().podiumStepSpoken(s[0]), /^Joint 1st, gold medal: Taff \(you\) and Benaud, 9 points$/);
});

test("E2 · ties: four tied for 1st is ONE gold step — 'Taff +3' (first in table order), the full list one tap away; nobody else stands", () => {
  const s = steps(table(10, 10, 10, 10, 6, 4));
  assert.deepEqual(summary(s), [{ label: "1", medal: "🏆", who: ["Taff", "Benaud", "Kav", "Duey"], pts: 10 }]);
  assert.deepEqual(plain(box().podiumNamesD(s[0])), { lines: ["Taff +3"], more: 3 });
  // Three tied for 1st: still one step, the three names one per line.
  const three = steps(table(9, 9, 9, 5));
  assert.deepEqual(summary(three), [{ label: "1", medal: "🏆", who: ["Taff", "Benaud", "Kav"], pts: 9 }]);
  assert.deepEqual(plain(box().podiumNamesD(three[0])), { lines: ["Taff", "Benaud", "Kav"], more: 0 });
});

test("E2 · ties: a tie for 2nd shares the silver step; no bronze step, because the server awards none", () => {
  assert.deepEqual(summary(steps(table(12, 10, 10, 8))), [
    { label: "1", medal: "🏆", who: ["Taff"], pts: 12 },
    { label: "2", medal: "🥈", who: ["Benaud", "Kav"], pts: 10 },
  ]);
  // Three tied for 2nd: one per line on the silver step.
  const s = steps(table(12, 10, 10, 10, 8));
  assert.deepEqual(summary(s).map((x) => x.label), ["1", "2"]);
  assert.deepEqual(plain(box().podiumNamesD(s[1])), { lines: ["Benaud", "Kav", "Duey"], more: 0 });
});

test("E · ties: a tie for 3rd — both on the 3rd step, both bronze", () => {
  const s = steps(table(12, 10, 8, 8, 5));
  assert.deepEqual(summary(s), [
    { label: "1", medal: "🏆", who: ["Taff"], pts: 12 },
    { label: "2", medal: "🥈", who: ["Benaud"], pts: 10 },
    { label: "3", medal: "🥉", who: ["Kav", "Duey"], pts: 8 },
  ]);
});

test("E · a 2-player league shows two steps, a 1-player league one; nobody scoring shows none", () => {
  assert.deepEqual(summary(steps(table(7, 3))), [
    { label: "1", medal: "🏆", who: ["Taff"], pts: 7 },
    { label: "2", medal: "🥈", who: ["Benaud"], pts: 3 },
  ]);
  // Level in a league of two: one gold step for both.
  assert.deepEqual(summary(steps(table(7, 7))), [{ label: "1", medal: "🏆", who: ["Taff", "Benaud"], pts: 7 }]);
  assert.deepEqual(summary(steps(table(4))), [{ label: "1", medal: "🏆", who: ["Taff"], pts: 4 }]);
  assert.deepEqual(steps(table(0, 0, 0)), []);
  // A 0 is never a podium finish: it doesn't stand on a step.
  assert.deepEqual(summary(steps(table(5, 0))), [{ label: "1", medal: "🏆", who: ["Taff"], pts: 5 }]);
  assert.deepEqual(summary(steps(table(9, 9, 0, 0))), [{ label: "1", medal: "🏆", who: ["Taff", "Benaud"], pts: 9 }]);
});

test("E2 · only medal places stand: the people on the steps are exactly the server's award list, every step has its medal", () => {
  for (const pts of [[9, 9, 9], [9, 7, 7], [10, 10, 10, 10, 6], [8, 8, 6, 6, 6, 2], [3, 2, 1, 1], [12, 10, 10, 8], [6, 5, 4, 3, 2, 1]]) {
    const t = table(...pts);
    const awarded = serverPodium(t);
    const s = steps(t);
    assert.deepEqual(s.flatMap((x) => x.people.map((p) => p.uid)).sort(), awarded.map((p) => p.uid).sort(), String(pts));
    for (const step of s) {
      assert.ok(step.medal, `${pts}: step ${step.label} has a medal`);
      for (const p of step.people) assert.equal(awarded.find((a) => a.uid === p.uid).place, step.place, `${pts}: ${p.nick}`);
    }
  }
  // An older cache with no award list: the server's own rule, the same answer.
  const t = table(9, 9, 7, 6);
  assert.deepEqual(plain(box().podiumStepsD(t, undefined, t.length, "me")), steps(t));
});

// --- YOU FINISHED ------------------------------------------------------------------

test("E · YOU FINISHED: place of N, points, gap to the podium, 🎯 exact only when there is one", () => {
  const t = table(8, 14, 12, 11, 7);
  const round = { table: t, podium: serverPodium(t), unit: "week" };
  let you = plain(box().youFinishedModel(round, "me"));
  assert.equal(you.rank, 4);
  assert.equal(you.of, 5);
  assert.equal(you.line, "8 pts · 3 off the podium");
  t[0].exact = 1;
  you = plain(box().youFinishedModel(round, "me"));
  assert.equal(you.line, "8 pts · 3 off the podium · 🎯 1 exact");
  // The winner: gold, and the cabinet.
  const w = table(14, 9, 7);
  w[0].exact = 2;
  you = plain(box().youFinishedModel({ table: w, podium: serverPodium(w), unit: "week" }, "me"));
  assert.equal(you.won, true);
  assert.equal(you.line, "You won the week with 14 pts. 🏆 added to your cabinet. · 🎯 2 exact");
});

// --- points badges -----------------------------------------------------------------

test("E · points badges: 5 gold '🎯 +5 exact', 2 green '+2', 1 pale '+1', 0 grey '0' — never '+0' — each said in words", () => {
  const b = load(["pointsBadge", "pointsSpoken"], {});
  const read = (html) => { const el = new JSDOM(html).window.document.querySelector(".pts-badge"); return { text: el.textContent, cls: el.className, label: el.getAttribute("aria-label"), role: el.getAttribute("role") }; };
  assert.deepEqual(read(b.pointsBadge(5, { exact: true })), { text: "🎯 +5 exact", cls: "pick-pill pick-pill-exact pts-badge pts-5", label: "Exact score, 5 points", role: "img" });
  assert.deepEqual(read(b.pointsBadge(5, { exact: true, short: true })), { text: "🎯 +5", cls: "pick-pill pick-pill-exact pts-badge pts-5", label: "Exact score, 5 points", role: "img" });
  assert.deepEqual(read(b.pointsBadge(2, { exact: false })), { text: "+2", cls: "pick-pill pick-pill-result pts-badge pts-2", label: "2 points", role: "img" });
  assert.deepEqual(read(b.pointsBadge(1, { exact: false })), { text: "+1", cls: "pick-pill pick-pill-result pts-badge pts-1", label: "1 point", role: "img" });
  assert.deepEqual(read(b.pointsBadge(0, { exact: false })), { text: "0", cls: "pick-pill pick-pill-miss pts-badge pts-0", label: "No points", role: "img" });
  // 🎯 is for exact scores and nothing else.
  for (const pts of [0, 1, 2]) assert.doesNotMatch(b.pointsBadge(pts, { exact: false }), /🎯/);
});

test("E · the badge colours are the brief's, in one rule set", () => {
  const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const rule = (sel) => new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(CSS)?.[1] || "";
  assert.match(rule(".pts-badge.pts-5"), /linear-gradient\(135deg, #FFE07A, #F2C14E\).*color: #3D2A00.*0 0 0 2px #FFF4D6/);
  assert.match(rule(".pts-badge.pts-2"), /background: #14E77C; color: #0B3D22/);
  assert.match(rule(".pts-badge.pts-1"), /background: #DDF7E9; color: #0B6B3A/);
  assert.match(rule(".pts-badge.pts-0"), /background: #ECEFF4; color: #3A4152/);
});

test("E · every points badge in the app is pointsBadge: game cards, the mates' sheet, My Picks rows, matchday, Rules", () => {
  // 1.11 (build 47): the Results game cards went with the tab; My Picks' played cards (pkFootD) wear it.
  for (const fn of ["pkFootD", "resultsSheetD", "pickRowOutcome", "pointsPill", "rulesView"]) assert.match(sourceOf(fn), /pointsBadge\(/, fn);
  // The scoring table: 🎯 +5, +2, +2, +1, 0.
  const b = load(["rulesView", "rulesAutoPickLine", "pointsBadge", "pointsSpoken"], { escapeHTML: (v) => String(v), uid: () => "me", leagueState: null });
  const doc = new JSDOM(b.rulesView()).window.document;
  assert.deepEqual([...doc.querySelectorAll(".score-row .pts-badge")].map((e) => e.textContent), ["🎯 +5", "+2", "+2", "+1", "0"]);
  // Invite: how it works.
  const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const how = new JSDOM(index).window.document.querySelector("#joinDialog .join-how");
  assert.deepEqual([...how.querySelectorAll(".pts-badge")].map((e) => [e.textContent, e.getAttribute("aria-label")]),
    [["🎯 +5", "Exact score, 5 points"], ["+2", "2 points"], ["+1", "1 point"]]);
  // Quick pick's hint; nothing on the lock screen (no alert copy changed).
  assert.match(APP, /Tap <b>\+<\/b> and <b>\\u2212<\/b> \\u00b7 🎯 exact score = 5 points/);
});

test("E2 · Rules: 'How Prem Oracle works' wears the app's heading face, not the 1.9 serif (the last rule for it wins)", () => {
  const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const rules = [...CSS.matchAll(/(^|\})\s*([^{}]*\.rules-card h2[^{}]*)\{([^}]*)\}/g)].filter((m) => !/@media/.test(m[2]));
  const families = rules.map((m) => /font-family:\s*([^;]+)/.exec(m[3])?.[1]).filter(Boolean);
  assert.equal(families.at(-1), "inherit");
  assert.match(CSS, /body \{[^}]*font-family: Inter, ui-sans-serif/);
  assert.match(sourceOf("rulesView"), /<h2>How Prem Oracle works<\/h2>/);
});

// --- share cards -------------------------------------------------------------------

function recorder() {
  const marks = [];
  const fills = [];
  const state = { font: "", fillStyle: "", textAlign: "left" };
  const ctx = new Proxy({
    fillText: (t, x, y) => marks.push({ text: String(t), x, y, fill: state.fillStyle }),
    measureText: (t) => ({ width: String(t).length * (Number(/(\d+)px/.exec(state.font)?.[1] || 24) * 0.58) }),
    setTransform: () => {}, fillRect: (x, y, w, h) => fills.push({ x, y, w, h, fill: state.fillStyle }),
    save: () => {}, restore: () => {}, beginPath: () => {}, closePath: () => {}, moveTo: () => {}, lineTo: () => {},
    arcTo: () => {}, arc: () => {}, fill: () => {}, stroke: () => {}, clip: () => {}, quadraticCurveTo: () => {},
    createLinearGradient: (...args) => { const g = { args, stops: [], addColorStop: (o, c) => g.stops.push([o, c]) }; return g; },
  }, { get: (t, k) => (k in t ? t[k] : state[k]), set: (t, k, v) => { state[k] = v; return true; } });
  return { canvas: { width: 0, height: 0, getContext: () => ctx, toDataURL: () => "data:image/png;base64,AAAA" }, marks, fills };
}
const CARD_NAMES = ["drawPodiumCard", "podiumCardLayout", "PODIUM_STEP_RATIO", "drawRevealCard", "drawCardSlimHead", "roundTag", "drawCardCrest", "drawSlimFooter", "resultCardLayout", "shortCardHeight", "CARD_H_SQUARE", "CARD_H_45", "RESULT_CARD", "podiumNamesD", "podiumOrderD", "cardCanvas", "drawCardHeader", "drawCardFooter", "drawFitted", "fitText", "ellipsise",
  "roundedRect", "cardFont", "CARD", "CARD_W", "CARD_W_PX", "CARD_H_PX", "CARD_PAD", "CARD_HEAD_H", "CARD_GAP", "CARD_FOOT_H", "CARD_ROW_H",
  "CARD_TYPE_FLOOR", "PODIUM_CARD_STYLE", "CARD_PICKS_WASH", "MATCHDAY_ROWS_SHOWN"];
function cardBox() {
  const made = [];
  const b = load(CARD_NAMES, { inviteLinkFor: (c) => `https://abigwood.github.io/prem-oracle/?league=${c}`,
    document: { createElement: () => { const r = recorder(); made.push(r); return r.canvas; } } });
  b.__made = made;
  return b;
}
const LONG = "Bartholomew-Fitzwilliam the Unbelievably Long-Named";

test("E · the podium card: #420A42 body, brand header with the green bar, 'WEEK N PODIUM', steps, invite footer", () => {
  const b = cardBox();
  const s = steps(table(14, 12, 11, 8));
  b.drawPodiumCard({ league: { name: "Sports Media Prem", code: "AAAAAA" }, label: "Matchweek 13", steps: s });
  const { marks, fills } = b.__made.at(-1);
  const text = marks.map((m) => m.text);
  assert.equal(fills[0].fill, "#420A42", "the body");
  assert.ok(fills.some((f) => f.fill === "#38003C"), "the header");
  assert.ok(fills.some((f) => f.fill === "#00FF87" && f.h === 8), "the green bar");
  for (const t of ["Sports Media Prem", "MATCHWEEK 13 PODIUM", "🏆", "🥈", "🥉", "Taff", "Benaud", "Kav", "14 pts", "12 pts", "11 pts", "Think you can call it?"]) assert.ok(text.includes(t), t);
  assert.ok(text.some((t) => t === "Join league AAAAAA · https://abigwood.github.io/prem-oracle/?league=AAAAAA"), "the footer's code and link");
  // 2nd · 1st · 3rd, left to right.
  const x = (t) => marks.find((m) => m.text === t).x;
  assert.ok(x("Benaud") < x("Taff") && x("Taff") < x("Kav"));
});

test("E2 · the podium card uses the same tie rule: a 4-way tie is one wider gold step; never throws or overflows on long names", () => {
  const b = cardBox();
  const t = table(10, 10, 10, 10, 6, 4).map((r) => ({ ...r, nick: `${LONG} ${r.nick}` }));
  assert.doesNotThrow(() => b.drawPodiumCard({ league: { name: LONG.repeat(2), code: "ZZZZZZ" }, label: "Weekend round", steps: steps(t) }));
  const { marks } = b.__made.at(-1);
  assert.ok(marks.some((m) => /^Bartholomew.*… \+3$/.test(m.text)), "four tied: one name, cut with …, and the +3 is never cut");
  for (const gone of ["2", "3", "4th", "5th", "6th", "🥈", "🥉", "6 pts", "4 pts"]) assert.ok(!marks.some((m) => m.text === gone), `no ${gone}`);
  assert.equal(marks.filter((m) => m.text === "🏆").length, 1);
  // Centred, and wider than a third: the name gets more room than a three-step card gives.
  const name = marks.find((m) => /\+3$/.test(m.text));
  assert.equal(name.x, b.CARD_W / 2);
  // Each name stays inside its column, cut with … if needed.
  for (const m of marks.filter((m) => m.text.startsWith("Bartholomew"))) assert.match(m.text, /…$|\+3$/);
  for (const n of [1, 2]) {
    const small = table(...[7, 3].slice(0, n)).map((r) => ({ ...r, nick: LONG }));
    assert.doesNotThrow(() => b.drawPodiumCard({ league: { name: "Two", code: "TWOTWO" }, label: "Matchweek 1", steps: steps(small) }));
  }
});

test("E2 · the podium card, 2-way tie for 1st: both names on gold, then bronze; no silver, no 4th", () => {
  const b = cardBox();
  b.drawPodiumCard({ league: { name: "Family Cup", code: "BBBBBB" }, label: "Matchweek 22", steps: steps(table(9, 9, 7, 6)) });
  const text = b.__made.at(-1).marks.map((m) => m.text);
  for (const t of ["🏆", "🥉", "Taff", "Benaud", "Kav", "1", "3", "9 pts", "7 pts"]) assert.ok(text.includes(t), t);
  for (const t of ["🥈", "Duey", "6 pts", "4th", "2"]) assert.ok(!text.includes(t), `no ${t}`);
  // Tie for 2nd: a shared silver step, no bronze.
  b.drawPodiumCard({ league: { name: "Family Cup", code: "BBBBBB" }, label: "Matchweek 22", steps: steps(table(12, 10, 10, 8)) });
  const t2 = b.__made.at(-1).marks.map((m) => m.text);
  for (const t of ["🏆", "🥈", "Benaud", "Kav"]) assert.ok(t2.includes(t), t);
  for (const t of ["🥉", "Duey", "8 pts"]) assert.ok(!t2.includes(t), `no ${t}`);
});

test("E · the picks card's body runs #180020 → #420A42; header and footer as before; long names don't throw", () => {
  const b = cardBox();
  const fixture = { id: "f1", player1: "Wolverhampton Wanderers", player2: "Brighton & Hove Albion", more: 3,
    rows: Array.from({ length: 8 }, (_, i) => ({ nick: i ? `${LONG} ${i}` : "Taff", you: !i, p1: i % 3, p2: 1, noPick: i === 7 })) };
  assert.doesNotThrow(() => b.drawRevealCard({ league: { name: LONG, code: "AAAAAA", weekLabel: "Matchweek 13" }, fixture }));
  const { fills, marks } = b.__made.at(-1);
  assert.deepEqual(fills[0].fill.stops, [[0, "#180020"], [1, "#420A42"]]);
  assert.ok(fills.some((f) => f.fill === "#38003C") && fills.some((f) => f.fill === "#00FF87"), "the header is unchanged");
  // Build 41 · 8: the footer is the one-line "PREM ORACLE · Think you can call it?".
  assert.ok(marks.some((m) => m.text === " · Think you can call it?"), "the footer");
});

// --- the empty week table ----------------------------------------------------------

test("E · before the first full time, the week table is the members with '–' (1.12.1 b70: and no 'Table starts at the first full time.' note)", () => {
  const b = load(["weekTableD", "weekTablePending", "tableRowD", "movementD", "weeklyRanks", "sharedRankByUid", "roundStarted"], {
    escapeHTML: (v) => String(v), uid: () => "me", API: "x", offline: false, resultsRoundDone: new Set(),
    weeklyMovement: () => new Map(), slateIdsOf: () => [], PLACE_EMOJI: {}, pulsingStatus: (t) => t,
    roundStarted: () => false, roundIds: (r) => r.ids || [], fixtureById: (id) => ({ id, state: id === "s" ? "settled" : "open" }),
    matchweekRowState: (f) => f.state,
  });
  const state = { code: "A", table: [{ uid: "me", nick: "Taff", pts: 40 }, { uid: "u1", nick: "Benaud", pts: 50 }] };
  const rows = (html) => [...new JSDOM(html).window.document.querySelectorAll(".tr-d")].map((r) => [r.querySelector(".tr-pos").textContent, r.querySelector(".tr-name").textContent, r.querySelector(".tr-pts").textContent]);
  // Not started.
  assert.equal(b.weekTablePending(null, state, "13"), true);
  assert.deepEqual(rows(b.weekTableD(null, "A", "13", state)), [["–", "Benaud", "–"], ["–", "Taff (you)", "–"]]);
  // Started, games in play, nothing at full time yet: still no table.
  const playing = { ids: ["p"], table: [{ uid: "me", nick: "Taff", pts: 0 }, { uid: "u1", nick: "Benaud", pts: 0 }] };
  assert.equal(b.weekTablePending(playing, state, "13"), true);
  // The first full time: the table starts.
  const first = { ids: ["s", "p"], table: [{ uid: "me", nick: "Taff", pts: 0 }, { uid: "u1", nick: "Benaud", pts: 0 }] };
  assert.equal(b.weekTablePending(first, state, "13"), false);
  assert.deepEqual(rows(b.weekTableD(first, "A", "13", state)).map((r) => r[0]), ["=1", "=1"]);
  assert.doesNotMatch(sourceOf("leagueSliceD"), /tr-pending|Table starts at the first full time/);
});

// --- the whole app ------------------------------------------------------------------

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });

/**
 * League AAAAAA, Matchweek 22 settled over three games, Matchweek 23 open.
 * `scores` is each member's picks, chosen so the table comes out as wanted.
 */
async function server({ nicks = ["Taff", "Biggers", "Kav", "Duey", "Hoops"], picks: pickFor, second = false } = {}) {
  const md22 = [1, 2, 3].map((n) => done(fx("PL", 22, n, at(-60 + n)), [[2, 1], [1, 1], [0, 2]][n - 1]));
  const md23 = [1, 2, 3].map((n) => fx("PL", 23, n, at(20 + n * 2)));
  const people = nicks.map((nick, i) => ({ uid: i === 0 ? "me" : `m${i}`, nick, since: i + 1 }));
  const leagues = [{ code: "AAAAAA", competitions: ["PL"], members: people }];
  if (second) leagues.push({ code: "BBBBBB", competitions: ["PL"], members: people.slice(0, 2) });
  const s = world({ fixtures: [...md22, ...md23], cutoff: null, leagues });
  await s.refresh();
  const name = (code, n) => { const l = JSON.parse(s.kv.store.get(`league:${code}`)); s.kv.store.set(`league:${code}`, JSON.stringify({ ...l, name: n, owner: "m1" })); };
  name("AAAAAA", "Sports Media Prem");
  if (second) name("BBBBBB", "Family Cup");
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: second ? ["AAAAAA", "BBBBBB"] : ["AAAAAA"], recovery: "a-b-c" }));
  const slate = (md, list) => ({ status: "published", version: 1, mode: "custom", periodKey: md, fixtureIds: list.map((f) => f.id), setBy: "m1",
    lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: list.map((f) => f.id), mode: "custom" }] });
  for (const code of second ? ["AAAAAA", "BBBBBB"] : ["AAAAAA"]) {
    s.kv.store.set(`custom_slate:${code}:22`, JSON.stringify(slate("22", md22)));
    s.kv.store.set(`custom_slate:${code}:23`, JSON.stringify(slate("23", md23)));
  }
  for (const [i, f] of md22.entries()) {
    const picks = {};
    people.forEach((p, k) => { const got = pickFor(k, i); if (got) picks[p.uid] = { p1: got[0], p2: got[1], ts: Date.parse(f.startAt) - HOUR }; });
    s.kv.store.set(`picks:${f.id}`, JSON.stringify(picks));
  }
  s.md22 = md22;
  return s;
}
const RESULTS = [[2, 1], [1, 1], [0, 2]];
const exactly = (i) => RESULTS[i];
// The wrong outcome every time: 0 points.
const miss = (i) => [[0, 3], [3, 0], [3, 0]][i];
const DEVICE = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" };
const ROUND_TAP = tapOf({ aps: { alert: { title: "Matchweek 22 complete", body: "x" } }, po: { v: 2, k: "round", r: "round-complete", s: "22", places: [{ l: "AAAAAA", place: 1, of: 5, pts: 15 }] } });
const pill = (d) => d.doc.querySelector("#tabHead .status-pill");
const podium = (d) => [...d.doc.querySelectorAll(".podium-steps .pod-col")].map((c) => ({
  block: c.querySelector(".pod-block").textContent, medal: c.querySelector(".pod-medal").textContent.trim(),
  names: [...c.querySelectorAll(".pod-name-line")].map((e) => e.textContent), pts: c.querySelector(".pod-pts").textContent }));

test("E · the Round complete alert opens Week complete: 'Matchweek 22' + COMPLETE + the league; podium 2nd · 1st · 3rd; YOU FINISHED", async () => {
  // Taff exact ×3 (15), Biggers exact ×2 (10), Kav ×1 (5), Duey and Hoops nothing.
  const s = await server({ picks: (k, i) => (k === 0 || (k === 1 && i < 2) || (k === 2 && i === 0) ? exactly(i) : miss(i)) });
  const d = await bootDevice(s, { storage: DEVICE, pushTap: ROUND_TAP });
  await d.settle();
  // 1.11 (build 47): Week complete stands on League now.
  assert.equal(d.activeTab(), "league");
  assert.equal(d.headerTitle(), "Matchweek 22");
  assert.equal(pill(d).querySelector("[aria-hidden]").textContent, "COMPLETE");
  assert.ok(pill(d).classList.contains("is-done"), "green");
  assert.equal(d.headerLeague(), "Sports Media Prem");
  assert.deepEqual(podium(d), [
    { block: "2", medal: "🥈", names: ["Biggers"], pts: "10 pts" },
    { block: "1", medal: "🏆", names: ["Taff"], pts: "15 pts" },
    { block: "3", medal: "🥉", names: ["Kav"], pts: "5 pts" },
  ]);
  assert.ok(d.doc.querySelector(".pod-step-1").classList.contains("has-you"), "you, highlighted");
  const yf = d.doc.querySelector(".you-finished");
  assert.ok(yf.classList.contains("is-won"), "gold when you won");
  assert.equal(yf.querySelector(".yf-place").textContent, "1st of 5");
  assert.equal(yf.querySelector(".yf-line").textContent, "You won the week with 15 pts. 🏆 added to your cabinet. · 🎯 3 exact");
  assert.equal(yf.querySelector(".yf-season-place").textContent, "1st");
  for (const sel of ["[data-share-podium]", '[data-open-table="week"]']) assert.ok(d.doc.querySelector(sel), sel);
  // Full table › is the League tab, This week, on that round.
  await d.tap('[data-open-table="week"]');
  assert.equal(d.activeTab(), "league");
  assert.equal(d.doc.querySelector(".board-pill.is-on").dataset.board, "week");
  assert.match(d.doc.querySelector(".round-nav-label").textContent, /^Matchweek 22/);
  d.close();
});

test("E · Week complete from a BACKGROUNDED app, and from League's podium link (1.11): the same screen", async () => {
  const s = await server({ picks: (k, i) => (k <= 1 ? exactly(i) : miss(i)) });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.pushWhileRunning(ROUND_TAP);
  await d.settle();
  assert.equal(d.headerTitle(), "Matchweek 22");
  const viaAlert = JSON.stringify(podium(d));
  await d.tap("[data-round-complete-close]");
  assert.equal(d.headerTitle(), "My League");
  // "‹ League" lands on that week's own table, which carries the podium's door.
  assert.match(d.doc.querySelector(".round-nav-label").textContent, /^Matchweek 22/);
  assert.equal(d.doc.querySelector(".board-body [data-round-complete]").textContent.trim(), "🏆 Week 22 podium ›");
  // A week still to play has none.
  await d.tap('[data-league-round="next"]');
  assert.equal(d.doc.querySelector(".board-body [data-round-complete]"), null, "a week still to play has a podium link");
  await d.tap('[data-board="week"]');   // 1.12.3 · 1: League opens on Season
  await d.tap('[data-league-round="prev"]');
  await d.tap(".board-body [data-round-complete]");
  assert.equal(JSON.stringify(podium(d)), viaAlert);
  d.close();
});

test("E2 · a 2-way tie for 1st on screen: both names on gold, then the bronze step only; a 4-way tie: one gold step, 'Taff +3' opens the full list", async () => {
  const two = await server({ picks: (k, i) => (k <= 1 ? exactly(i) : k === 2 && i === 0 ? exactly(i) : miss(i)) });
  let d = await bootDevice(two, { storage: DEVICE, pushTap: ROUND_TAP });
  await d.settle();
  assert.deepEqual(podium(d), [
    // The server's table order on a shared step (its tie-breaks, then the name).
    { block: "1", medal: "🏆", names: ["Biggers", "Taff"], pts: "15 pts" },
    { block: "3", medal: "🥉", names: ["Kav"], pts: "5 pts" },
  ]);
  d.close();
  const four = await server({ nicks: ["Taff", "Benaud", "Kav", "Duey", "Hoops", "Robbo"], picks: (k, i) => (k <= 3 ? exactly(i) : k === 4 && i < 2 ? exactly(i) : miss(i)) });
  d = await bootDevice(four, { storage: DEVICE, pushTap: ROUND_TAP });
  await d.settle();
  const got = podium(d);
  assert.equal(got.length, 1, "one step: only the gold");
  assert.equal(got[0].block, "1");
  assert.equal(got[0].medal, "🏆");
  assert.ok(d.doc.querySelector(".podium-steps").classList.contains("is-1"), "the lone step is centred and wider");
  assert.equal(got[0].names.length, 1);
  assert.match(got[0].names[0], /^\S+ \+3$/, "one name, +3");
  assert.ok(!d.doc.querySelector(".podium-steps").textContent.includes("Hoops"), "5th is only in the table");
  assert.equal(d.doc.querySelector(".pod-all"), null);
  await d.tap("[data-podium-all]");
  const all = [...d.doc.querySelectorAll(".pod-all li")].map((e) => e.textContent);
  assert.deepEqual([...all].sort(), ["Benaud", "Duey", "Kav", "Taff (you)"]);
  assert.equal(got[0].names[0], `${all[0].replace(" (you)", "")} +3`, "the step names the list's first");
  assert.equal(d.doc.querySelector("[data-podium-all]").getAttribute("aria-expanded"), "true");
  await d.tap(".pod-all-close");
  assert.equal(d.doc.querySelector(".pod-all"), null);
  d.close();
});

test("E · Share the podium: the podium card through the iOS share sheet", async () => {
  const s = await server({ picks: (k, i) => (k === 0 ? exactly(i) : k === 1 && i ? exactly(i) : miss(i)) });
  const d = await bootDevice(s, { storage: DEVICE, pushTap: ROUND_TAP });
  await d.settle();
  const shared = [];
  const written = [];
  d.win.HTMLCanvasElement.prototype.getContext = function () { return recorder().canvas.getContext(); };
  d.win.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,AAAA";
  Object.assign(d.win.Capacitor.Plugins, {
    Filesystem: { writeFile: async (f) => { written.push(f.path); }, getUri: async (f) => ({ uri: `file:///cache/${f.path}` }) },
    Share: { share: async (data) => { shared.push(data); } },
  });
  await d.tap("[data-share-podium]");
  await d.settle();
  assert.equal(shared.length, 1);
  assert.deepEqual(Object.keys(shared[0]), ["files"], "1.12.3: the picture only — no title, text or url");
  assert.deepEqual([...shared[0].files], ["file:///cache/prem-oracle-podium-AAAAAA-22.png"]);
  d.close();
});

test("E · the mates' sheet: 🎯 +5, +2, +1 and 0 side by side; '🎯 N exact · X of Y got the result'; a game with no exact has no 🎯", async () => {
  // Game 1 ends 2-1: Taff 2-1 (5), Biggers 3-2 (2, goal difference), Kav 3-0 (1, winner only), Duey 0-1 (0), Hoops no pick.
  const g1 = [[2, 1], [3, 2], [3, 0], [0, 1], null];
  const s = await server({ picks: (k, i) => (i === 0 ? g1[k] : miss(i)) });
  // 1.11 (build 47): from My Picks — Matchweek 23 not yet set, so its rows are Matchweek 22's.
  s.kv.store.delete("custom_slate:AAAAAA:23");
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  await d.tap(`[data-results-game="${s.md22[0].id}"]`);
  const rows = [...d.doc.querySelectorAll(".sheet-d-row")].map((r) => [r.querySelector(".sheet-d-name").textContent, r.querySelector(".sheet-d-pts").textContent,
    r.querySelector(".pts-badge")?.getAttribute("aria-label") || ""]);
  assert.deepEqual(rows, [
    ["Taff (you)", "🎯 +5", "Exact score, 5 points"], ["Biggers", "+2", "2 points"], ["Kav", "+1", "1 point"],
    ["Duey", "0", "No points"], ["Hoops", "0", "No points"]]);
  assert.equal(d.doc.querySelector(".sheet-d-sum").textContent, "🎯 1 exact · 3 of 5 got the result");
  // The played row says it in words too, and where it goes.
  assert.match(d.doc.querySelector(`[data-results-game="${s.md22[0].id}"]`).getAttribute("aria-label"), /your pick 2-1, 5 points, exact score\. See your mates' picks$/);
  await d.tap(".sheet-d-done");
  await d.tap(`[data-results-game="${s.md22[1].id}"]`);
  // E2: no exact score, no "0 exact" — just who got the result.
  assert.equal(d.doc.querySelector(".sheet-d-sum").textContent, "0 of 5 got the result");
  d.close();
});

test("E · switching league on Week complete shows that league's podium", async () => {
  // Biggers 15, Taff 5, Kav 1 (3-0 on 2-1: the winner only); Family Cup is Taff and Biggers.
  const s = await server({ second: true, picks: (k, i) => (k === 1 ? exactly(i) : k === 0 && i === 0 ? exactly(i) : k === 2 && i === 0 ? [3, 0] : miss(i)) });
  const d = await bootDevice(s, { storage: { ...DEVICE, prem_oracle_leagues: JSON.stringify(["AAAAAA", "BBBBBB"]) }, pushTap: ROUND_TAP });
  await d.settle();
  assert.equal(podium(d).length, 3);
  d.run(`chooseLeague("BBBBBB")`);
  await d.settle();
  assert.equal(d.headerLeague(), "Family Cup");
  assert.equal(d.headerTitle(), "Matchweek 22");
  assert.deepEqual(podium(d).map((c) => c.names[0]), ["Taff", "Biggers"], "two players, two steps");
  d.close();
});

test("E · the League week table before the first full time: members with '–' and the line under it", async () => {
  const s = await server({ picks: () => null });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.tap('[data-board="week"]');   // 1.12.3 · 1: League opens on Season
  await d.settle();
  const rows = [...d.doc.querySelectorAll(".tr-list .tr-d")].map((r) => [r.querySelector(".tr-pos").textContent, r.querySelector(".tr-pts").textContent]);
  assert.equal(rows.length, 5);
  assert.ok(rows.every(([pos, pts]) => pos === "–" && pts === "–"), JSON.stringify(rows));
  assert.equal(d.doc.querySelector(".tr-pending"), null, "1.12.1 b70: no note");
  assert.doesNotMatch(d.doc.body.textContent, /Table starts at the first full time/);
  d.close();
});

test("E · Profile: '🎯 N exact score(s) this season', a fixture counted once however many leagues share it", async () => {
  // Taff exact on games 1 and 2 (in two leagues that share them): 2, not 4.
  const s = await server({ second: true, picks: (k, i) => (k === 0 && i < 2 ? exactly(i) : miss(i)) });
  const d = await bootDevice(s, { storage: { ...DEVICE, prem_oracle_leagues: JSON.stringify(["AAAAAA", "BBBBBB"]) } });
  await d.settle();
  await d.tap("#profileButton");
  const stats = d.doc.getElementById("profileStats");
  assert.equal(stats.hidden, false);
  assert.equal(stats.textContent, "🎯 2 exact scores this season");
  d.close();
  const none = await bootDevice(await server({ picks: (k, i) => miss(i) }), { storage: DEVICE });
  await none.settle();
  await none.tap("#profileButton");
  assert.equal(none.doc.getElementById("profileStats").hidden, true, "nothing before the first");
  none.close();
});
