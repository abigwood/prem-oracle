// Build 50 (1.11.0, Adam 4 Dec): Who's in's top team circles 40pt → 60pt —
// code 15pt, ring 4pt, "v" 15pt — on the lock pill's row; on a narrow screen
// the pill wraps below and the circles stay together. The nudge card (the
// shared image) and the nudge preview's small circles are unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP, sourceOf, constOf } from "./harness.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const lastRule = (sel) => {
  const all = [...CSS.matchAll(new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "g"))];
  assert.ok(all.length, `no rule for ${sel}`);
  return all[all.length - 1][2];
};

test("50 / 51 · the top circles are 80pt (build 51), grouped, beside the stacked lock pill", () => {
  const view = sourceOf("whosInView");
  assert.match(view, /<div class="whos-match"><span class="whos-teams">\$\{crestD\(match\.player1, 80\)\}<span class="pk-v">v<\/span>\$\{crestD\(match\.player2, 80\)\}<\/span>\$\{lockPillStackD\(lockAt\)\}<\/div>/);
  assert.doesNotMatch(view, /crestD\(match\.player[12], (40|60)\)/, "a smaller circle survives");
});

test("50 / 51 · code 19pt, ring 5pt, 'v' 17pt (build 51); the row wraps on a narrow screen, the circles never split", () => {
  assert.match(lastRule(".whos-teams .crest-d .team-crest"), /border-width: 5px; font-size: 19px;/);
  assert.match(lastRule(".whos-teams .pk-v"), /font-size: 17px;/);
  assert.match(lastRule(".whos-match"), /flex-wrap: wrap;/);
  assert.match(lastRule(".whos-teams"), /display: inline-flex; flex: none;/);
  // The pill keeps its place at the right of the row when it fits.
  assert.match(lastRule(".whos-lock"), /flex: none; margin-left: auto;/);
});

test("50 · the nudge card and the nudge preview's circles are unchanged", () => {
  // The preview's circles in the bubble stay 22pt.
  assert.match(sourceOf("whosInView"), /<span class="whos-fixture">\$\{crestD\(match\.player1, 22\)\} v \$\{crestD\(match\.player2, 22\)\}<\/span>/);
  // The shared card's geometry is build 45's.
  const card = constOf("WHOS_CARD");
  assert.match(card, /h: CARD_H_45/);
  assert.match(card, /r: 90/);
  assert.doesNotMatch(APP.slice(APP.indexOf("function drawWhosInCard("), APP.indexOf("function drawWhosInCard(") + 4000), /whos-teams/);
});
