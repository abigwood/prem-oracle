// Build 59 (1.11.0, Adam 7 Dec): the two "Set the games" buttons — League's and
// My Picks' (inside the host card) — decide together: the same label at the same
// size at every width. Full label if it fits at ≥13pt in BOTH, else the short
// label in BOTH. League's button is fitted to the room the card leaves My Picks'
// (--pick-games-card-inset narrower each side, the card's padding + border).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { load } from "./harness.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const FULL = "Set the games for Week 15 · 8–14 Dec";
const SHORT = "Set Week 15 games · 8–14 Dec";

/** Both tabs' buttons at one column width: League spans it, My Picks' sits in the card. */
function bothAt(column, { inset = 16, pad = 12, charW = 0.55 } = {}) {
  const dom = new JSDOM(`<style>:root { --pick-games-card-inset: ${inset}px; }</style>
    <div id="league"><button class="pick-games-d" style="padding: 0 ${pad}px"><span class="cta-d-main" data-full="${FULL}" data-short="${SHORT}">x</span></button></div>
    <div class="slate-notice-host"><button class="pick-games-d" style="padding: 0 ${pad}px"><span class="cta-d-main" data-full="${FULL}" data-short="${SHORT}">x</span></button></div>`);
  const doc = dom.window.document;
  const [league, picks] = [...doc.querySelectorAll(".pick-games-d")];
  Object.defineProperty(league, "clientWidth", { get: () => column });
  Object.defineProperty(picks, "clientWidth", { get: () => column - 2 * inset });
  for (const el of doc.querySelectorAll(".cta-d-main")) {
    Object.defineProperty(el, "scrollWidth", { get: () => el.textContent.length * parseFloat(el.style.fontSize || "16") * charW });
  }
  const b = load(["fitPickGamesButtons", "pickGamesCardInset", "PICK_GAMES_MAX_PX", "PICK_GAMES_MIN_PX"], { getComputedStyle: dom.window.getComputedStyle, document: doc });
  b.fitPickGamesButtons(doc);
  const read = (btn) => { const l = btn.querySelector(".cta-d-main"); return [l.textContent, l.style.fontSize]; };
  return { league: read(league), picks: read(picks) };
}

test("59 · League and My Picks: the same label at the same size at every width (288 = 320pt, 343 = 375pt, 361 = 393pt…)", () => {
  for (let column = 220; column <= 420; column += 1) {
    const { league, picks } = bothAt(column);
    assert.deepEqual(league, picks, `column ${column}: League ${league} vs My Picks ${picks}`);
    const px = parseFloat(league[1]);
    assert.ok(px >= 13 && px <= 16, `column ${column}: ${px}px`);
  }
});

test("59 · full label when it fits at ≥13pt in both; otherwise the short label in both", () => {
  // The room is the card's: column − 2×16 inset − 2×12 padding.
  // Full label (36 chars × 0.55 per pt): 16pt needs 316.8 of room; 13pt needs 257.4.
  assert.deepEqual(bothAt(381).league, [FULL, "16px"]);          // room 325
  assert.deepEqual(bothAt(361).league, [FULL, "15px"]);          // 393pt: room 305
  assert.deepEqual(bothAt(313).league, [FULL, "13px"]);          // room 257 (+0.5 rounding): just fits at 13
  assert.deepEqual(bothAt(312).league[0], SHORT);                // room 256: short, in both
  assert.deepEqual(bothAt(312).picks[0], SHORT);
  assert.deepEqual(bothAt(288).league, [SHORT, "15px"]);         // 320pt: room 232
  assert.deepEqual(bothAt(288).picks, [SHORT, "15px"]);
});

test("59 · the card's padding + border is the one inset the fitter reads", () => {
  assert.match(CSS, /:root \{ --pick-games-card-inset: 16px; \}/);
  assert.match(CSS, /\.slate-notice-host \{ padding-left: calc\(var\(--pick-games-card-inset\) - 1px\); padding-right: calc\(var\(--pick-games-card-inset\) - 1px\); border-left-width: 1px; border-right-width: 1px; \}/);
});
