// Build 56 (1.11.0, Adam 7 Dec):
//   · League opened from a My Picks "Your results" row has no "‹ My Picks" back
//     button (the tab bar is the way back) — test/build55.test.mjs.
//   · Your results' league cards show the week-finish emoji, 28pt, before the ›:
//     1st/=1st 🏆, 2nd/=2nd 🥈, 3rd/=3rd 🥉, 4th and below nothing (the column
//     kept, so every › lines up). The Cabinet's emoji. WEEK WINNER stays.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { load, sourceOf, APP } from "./harness.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const lastRule = (sel) => [...CSS.matchAll(new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "g"))].at(-1)?.[2] || "";

// Me and seven mates on points: places 1st, =2nd, 3rd… depending on my points.
const table = (mine) => [
  { uid: "me", pts: mine }, { uid: "a", pts: 14 }, { uid: "b", pts: 12 }, { uid: "c", pts: 12 },
  { uid: "d", pts: 9 }, { uid: "e", pts: 7 }, { uid: "f", pts: 5 }, { uid: "g", pts: 3 },
];
const PLACES = ["resultsMedal", "PLACE_EMOJI", "placeIn", "pointsPlaces", "placeText", "ordinal", "ORDINALS"];

test("56 · the medal from the week's place: 1st 🏆, =2nd 🥈, 3rd 🥉, 4th nothing (and =1st, =3rd)", () => {
  const b = load(PLACES, {});
  const medalFor = (pts) => { const p = b.placeIn(table(pts), "me"); return [p.text, b.resultsMedal(p.rank)]; };
  assert.deepEqual(medalFor(20), ["1st", "🏆"]);
  assert.deepEqual(medalFor(14), ["=1st", "🏆"]);
  assert.deepEqual(medalFor(12), ["=2nd", "🥈"]);
  assert.deepEqual(medalFor(13), ["2nd", "🥈"]);
  assert.deepEqual(medalFor(10), ["4th", ""]);
  assert.deepEqual(medalFor(1), ["8th", ""]);
  // 3rd, alone and shared.
  const third = [{ uid: "a", pts: 9 }, { uid: "b", pts: 8 }, { uid: "me", pts: 7 }, { uid: "c", pts: 1 }];
  assert.equal(b.placeIn(third, "me").text, "3rd");
  assert.equal(b.resultsMedal(b.placeIn(third, "me").rank), "🥉");
  const shared3 = [{ uid: "a", pts: 9 }, { uid: "b", pts: 8 }, { uid: "me", pts: 7 }, { uid: "c", pts: 7 }];
  assert.equal(b.placeIn(shared3, "me").text, "=3rd");
  assert.equal(b.resultsMedal(b.placeIn(shared3, "me").rank), "🥉");
  // The Cabinet's emoji set, the one constant.
  assert.match(APP, /const PLACE_EMOJI = \{ gold: "🏆", silver: "🥈", bronze: "🥉" \};/);
  assert.match(sourceOf("resultsCard"), /weekMedal: resultsMedal\(weekPlaceOf\(round\.table, me\)\.rank\),/);
});

test("56 · the cards: emoji before the ›, an empty slot for 4th+, WEEK WINNER kept", () => {
  const b = load(["yourResultsBlock", "escapeHTML"], {
    activeLeague: "A",
    resultsSummary: () => ({ pts: 30, leagues: 4, exact: 1, won: 1 }),
    ordinal: (n) => `${n}th`, pointsWords: (n) => `${n} points`,
    movementMark: () => ({ label: "No change" }), resultsMoveBadge: () => "",
  });
  const card = (code, weekPlace, weekMedal, winner = false) => ({ code, name: `League ${code}`, period: "w", label: "Week 14",
    weekRank: 1, weekPts: 10, weekPlace, weekMedal, winner, seasonRank: 2, seasonPlace: "2nd", seasonMove: 0 });
  const doc = new JSDOM(b.yourResultsBlock([card("A", "1st", "🏆", true), card("B", "=2nd", "🥈"), card("C", "3rd", "🥉"), card("D", "4th", "")])).window.document;
  const rows = [...doc.querySelectorAll(".results-league")];
  assert.deepEqual(rows.map((r) => r.querySelector(".results-medal").textContent), ["🏆", "🥈", "🥉", ""]);
  for (const r of rows) {
    const kids = [...r.children].map((el) => el.className);
    assert.equal(kids.at(-1), "results-go", "› last");
    assert.equal(kids.at(-2), "results-medal", "the emoji (or its empty slot) just before ›");
    assert.equal(r.querySelector(".results-medal").getAttribute("aria-hidden"), "true");
  }
  assert.ok(rows[0].querySelector(".results-winner"), "WEEK WINNER kept");
  assert.match(rows[0].textContent, /WEEK WINNER/);
  // 28pt, in a fixed column so the › lines up with or without an emoji.
  assert.match(lastRule(".results-league"), /grid-template-columns: minmax\(0, 1fr\) 36px auto;/);
  const medal = lastRule(".results-medal");
  assert.match(medal, /grid-column: 2;/);
  assert.match(medal, /width: 36px;/);
  assert.match(medal, /font-size: 28px;/);
  assert.match(lastRule(".results-go"), /grid-column: 3;/);
  // Build 57: no rule sends the emoji (a span) to column 1. Build 56 shipped with an
  // older ".results-league > span:not(.results-go)" rule, more specific than
  // ".results-medal", that put it on its own line, top left.
  const col1 = [...CSS.matchAll(/(^|\n)([^{}\n]*\.results-league[^{}\n]*) \{[^}]*grid-column: 1;/g)].map((m) => m[2].trim());
  assert.deepEqual(col1, [".results-league > span:not(.results-go):not(.results-medal)"]);
});
