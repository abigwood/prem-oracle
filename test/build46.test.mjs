// Build 46 (docs/build46_items.md): 29 (the nudge preview never splits
// "(CHE) v (LIV)"; the nudge card is 4:5 with ~180px circles, everything
// centred), 30 (the result card is 4:5, fills its space, bigger header circles,
// keeps "MWN · FT"; item 15's share sends the sheet's words) and 31 (the Results
// sheet's "⇧ Share" pill on the score row — see also build45.test.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, sourceOf } from "./harness.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const ruleIn = (sel) => {
  const at = CSS.lastIndexOf(`${sel} {`);
  assert.ok(at >= 0, `no rule for ${sel}`);
  return CSS.slice(at, CSS.indexOf("}", at));
};

function recorder() {
  const marks = [];
  const fills = [];
  const arcs = [];
  const state = { font: "", fillStyle: "", textAlign: "left" };
  const canvas = { width: 0, height: 0, toDataURL: () => "data:image/png;base64,AAAA" };
  const ctx = new Proxy({
    fillText: (t, x, y) => marks.push({ text: String(t), x, y, fill: state.fillStyle, font: state.font, align: state.textAlign }),
    measureText: (t) => ({ width: String(t).length * (Number(/(\d+)px/.exec(state.font)?.[1] || 24) * 0.58) }),
    setTransform: () => {}, fillRect: (x, y, w, h) => fills.push({ x, y, w, h, fill: state.fillStyle }),
    beginPath: () => {}, closePath: () => {}, moveTo: () => {}, arcTo: () => {}, arc: (x, y, r) => arcs.push({ x, y, r }), stroke: () => {},
    fill: () => fills.push({ path: true, fill: state.fillStyle }), save: () => {}, restore: () => {}, lineTo: () => {}, clip: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
  }, { get: (t, k) => (k in t ? t[k] : state[k]), set: (t, k, v) => { state[k] = v; return true; } });
  canvas.getContext = () => ctx;
  return { canvas, marks, fills, arcs };
}
const box = (names, extra = {}) => {
  const made = [];
  const b = load(names, { inviteLinkFor: (c) => `https://abigwood.github.io/prem-oracle/?league=${c}`,
    document: { createElement: () => { const r = recorder(); made.push(r); return r.canvas; } }, ...extra });
  b.__made = made;
  return b;
};
const size = (m) => Number(/(\d+)px/.exec(m.font)?.[1]);

// --- 29 · the nudge preview ---------------------------------------------------------

test("build 46 · 29: '(CHE) v (LIV)' is one unbreakable group in the nudge preview", () => {
  const src = sourceOf("whosInView");
  assert.match(src, /<span class="whos-fixture">\$\{crestD\(match\.player1, 22\)\} v \$\{crestD\(match\.player2, 22\)\}<\/span> locks/);
  assert.match(ruleIn(".whos-fixture"), /white-space: nowrap;/);
});

// --- 29 · the nudge card -------------------------------------------------------------

const WHOS = ["CARD_H_45", "drawWhosInCard", "whosCardChips", "WHOS_CARD", "lockPillText", "lockInText", "dayTime", "ukPart", "drawCardCrest",
  "teamCode", "teamInitials", "TEAM_CODES", "TEAM_MARKERS", "cardCanvas", "drawFitted", "fitText", "ellipsise", "roundedRect", "cardFont",
  "CARD", "CARD_W", "CARD_W_PX", "CARD_H_PX", "CARD_PAD"];
const SAT = Date.parse("2026-12-05T12:30:00Z");
function nudgeCard(notYet) {
  const b = box(WHOS);
  b.drawWhosInCard({ league: "Massive Prem", home: "Chelsea", away: "Liverpool", lockAt: SAT, picked: 11 - notYet.length, total: 11, notYet, now: SAT - 41 * 3600e3 });
  return { ...b.__made.at(-1), b };
}
const MATES = ["Gaz", "Deano", "Lloydy", "Bryn", "Eddie McKie", "Tommo", "Rhodri", "Jacko", "Big Jim", "Spence", "Wardy", "Mo", "Gethin", "Sully", "Benaud"];

test("build 46 · 29: the nudge card is 4:5 (1080×1350), circles ~180px with ~46px codes, everything centred", () => {
  const { canvas, marks, arcs, b } = nudgeCard(MATES.slice(0, 6));
  assert.equal(canvas.width, 1080);
  assert.equal(canvas.height, 1350);
  const at = (t) => marks.find((m) => m.text === t);
  // Two club circles, r = 90 (180px), centred either side of the middle, with a "v".
  const circles = arcs.filter((a) => a.r === 90);
  assert.equal(circles.length, 2);
  assert.equal(circles[0].x + circles[1].x, 1080, "centred as a pair");
  assert.equal(circles[0].y, circles[1].y, "on their own row");
  assert.equal(at("v").x, 540);
  for (const [code, team] of [["CHE", "Chelsea"], ["LIV", "Liverpool"]]) {
    assert.equal(size(at(code)), 46);
    assert.equal(at(code).fill, b.TEAM_MARKERS[team].fg, `${code} in its club colours, never blank`);
  }
  // Pill, count and the NOT YET label all centred, in that order under the circles.
  for (const t of ["🔒 Locks Sat 12:30", "5 of 11 picked", "NOT YET · 6"]) {
    assert.equal(at(t).x, 540, `${t} centred`);
    assert.equal(at(t).align, "center");
  }
  const ys = ["CHE", "🔒 Locks Sat 12:30", "5 of 11 picked", "NOT YET · 6", "Gaz", "PREM ORACLE"].map((t) => at(t).y);
  assert.deepEqual(ys, [...ys].sort((p, q) => p - q));
  // The footer, centred as one line.
  const brand = at("PREM ORACLE");
  const tail = at(" · Get your pick in");
  const end = tail.x + tail.text.length * 36 * 0.58;
  assert.ok(Math.abs((brand.x + end) / 2 - 540) < 1, "footer centred");
  // League (left) and WHO'S IN (right) stay in the header.
  assert.ok(at("Massive Prem").y < 160 && at("WHO'S IN").y < 160);
});

test("build 46 · 29: NOT YET chips in a white box, each row centred; 1, 6 and 15 players all fit, sections spread evenly", () => {
  const b = load(["whosCardChips", "ellipsise", "cardFont"]);
  const ctx = recorder().canvas.getContext();
  const lay = b.whosCardChips(ctx, MATES.slice(0, 15), 936, 1);
  for (const row of new Set(lay.placed.map((c) => c.row))) {
    const chips = lay.placed.filter((c) => c.row === row);
    const left = chips[0].x;
    const right = 936 - (chips.at(-1).x + chips.at(-1).w);
    assert.ok(Math.abs(left - right) < 1, `row ${row} centred`);
  }
  for (const n of [1, 6, 15]) {
    const { marks, fills } = nudgeCard(MATES.slice(0, n));
    const names = marks.filter((m) => MATES.includes(m.text));
    assert.equal(names.length, n, `${n}: all named`);
    assert.ok(names.every((m) => m.y < 1350 - 120 - 10), `${n}: above the footer`);
    assert.ok(fills.some((f) => f.path && f.fill === "#FFFFFF"), `${n}: the white box`);
    // Even spread: the gaps between circle row, pill, count and box are equal (no big empty band).
    const y = (t) => marks.find((m) => m.text === t || m.text.startsWith(t)).y;
    const gaps = [y("🔒") - y("CHE"), y(`${11 - n} of 11`) - y("🔒"), y("NOT YET") - y(`${11 - n} of 11`)];
    assert.ok(Math.max(...gaps) - Math.min(...gaps) < 140, `${n}: sections spread evenly (${gaps.map(Math.round)})`);
  }
  const huge = nudgeCard(Array.from({ length: 80 }, (_, i) => `Mate number ${i + 1}`));
  assert.ok(huge.marks.some((m) => /^\+\d+ more$/.test(m.text)), "a big league ends in '+N more'");
  assert.ok(huge.marks.filter((m) => /^Mate number|more$/.test(m.text)).every((m) => m.y < 1350 - 120 - 10));
});

// --- 30 · the result card ------------------------------------------------------------

const RESULT = ["CARD_H_45", "drawResultCard", "RESULT_45", "resultCardLayout", "shortCardHeight", "CARD_H_SQUARE", "drawCardCrest", "drawCardBadge", "drawSlimFooter", "RESULT_CARD", "BADGE_STYLE",
  "cardCanvas", "drawFitted", "fitText", "ellipsise", "roundedRect", "cardFont", "CARD", "CARD_W", "CARD_W_PX", "CARD_H_PX", "CARD_PAD",
  "CARD_GAP", "CARD_TYPE_FLOOR", "finalScore", "teamCode", "teamInitials", "TEAM_CODES", "TEAM_MARKERS"];
function resultCard(n) {
  const b = box(RESULT);
  const rows = Array.from({ length: n }, (_, i) => ({ nick: `Mate ${i + 1}`, p1: 1, p2: 0, pts: i ? 0 : 5, exact: !i, you: i === 2 }));
  b.drawResultCard({ league: { name: "Massive Prem", code: "MASSIV" }, fixture: { player1: "Leeds United", player2: "Coventry City", matchday: 14, result: [3, 0] },
    model: { rows, summary: "🎯 1 exact · 1 of 7 got the result" } });
  return { ...b.__made.at(-1), b };
}

test("build 46 · 30: the result card is 4:5, keeps 'MWN · FT', with bigger header circles either side of the centred score", () => {
  const { canvas, marks, arcs } = resultCard(7);
  assert.equal(canvas.width, 1080);
  assert.equal(canvas.height, 1350);
  const at = (t) => marks.find((m) => m.text === t);
  assert.ok(at("MW14 · FT"), "keeps FT, not FULL-TIME");
  assert.ok(!marks.some((m) => /FULL-TIME/.test(m.text)));
  const big = arcs.filter((a) => a.r === 60);
  assert.equal(big.length, 2, "120px circles in the header (were 60px)");
  assert.equal(big[0].x + big[1].x, 1080, "centred either side of the score");
  assert.equal(at("3 – 0").x, 540);
  assert.equal(at("🎯 1 exact · 1 of 7 got the result").x, 540);
  for (const t of ["LEE", "COV", "Massive Prem", "Mate 3", "PREM ORACLE", " · Think you can call it?"]) assert.ok(at(t), t);
});

test("build 46 · 30: rows grow to fill the card — 7 players leave no empty bottom third; big leagues shrink, two columns past 16", () => {
  const b = load(["CARD_H_45", "resultCardLayout", "shortCardHeight", "CARD_H_SQUARE", "RESULT_CARD", "RESULT_45", "CARD_W", "CARD_PAD", "CARD_GAP"]);
  const R = b.RESULT_45;
  const top = R.headH + b.CARD_GAP;
  const bottom = R.h - R.footH - b.CARD_GAP;
  const seven = b.resultCardLayout(7, top, bottom, { maxRow: R.maxRow, single: R.single });
  assert.ok(seven.rowH * 7 >= (bottom - top) * 0.95, `7 rows fill the card (${seven.rowH * 7} of ${bottom - top})`);
  assert.equal(b.resultCardLayout(16, top, bottom, { maxRow: R.maxRow, single: R.single }).columns, 1);
  assert.equal(b.resultCardLayout(17, top, bottom, { maxRow: R.maxRow, single: R.single }).columns, 2);
  for (const n of [1, 7, 11, 16, 17, 30, 44]) {
    const lay = b.resultCardLayout(n, top, bottom, { maxRow: R.maxRow, single: R.single });
    assert.ok(lay.perColumn * lay.rowH <= bottom - top, `${n} overflow`);
    assert.ok(lay.perColumn * lay.columns >= n, `${n} don't all fit`);
  }
  // Drawn: the last of 7 rows ends near the footer.
  const { fills } = resultCard(7);
  const rows = fills.filter((f) => !f.path && f.x === 64 && f.w === 952 && f.h > 40);
  assert.equal(rows.length, 7);
  assert.ok(rows.at(-1).y + rows.at(-1).h > bottom - 40, "the bottom third is filled");
});

test("build 46 · 30: both result shares send the same words (item 15's now uses the sheet's text)", () => {
  assert.match(sourceOf("shareResultNow"), /const text = resultShareText\(fixture, model\.rows, league\.code\);/);
  assert.match(sourceOf("shareSheetResult"), /const text = resultShareText\(match, model\.rows, code\);/);
  // And both draw item 15's renderer.
  assert.match(sourceOf("shareResultNow"), /drawResultCard\(/);
  assert.match(sourceOf("shareSheetResult"), /drawResultCard\(/);
});

test("build 46 · keep: 'Your results' never says '🎯 0 exact scores' (Adam accepts the 1.9 exception)", () => {
  assert.match(sourceOf("yourResultsBlock"), /\$\{s\.exact \? ` · 🎯 \$\{plural\(s\.exact, "exact score"\)\}` : ""\}/);
});
