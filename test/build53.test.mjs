// Build 53 (1.11.0, Adam 5 Dec): League's pill row on ONE line at every width.
//   Three equal text pills (This week · Season · 🏆 Cabinet) and Share as a round
//   green ⇧ icon button, 44×44pt, aria-label "Share this table", at the end of the
//   row. 14pt text; 13pt only on the narrowest screens (≤340pt: Display Zoom);
//   never wraps, never truncates.
// Why it wrapped on build 51/52: the row could wrap and Adam's phone renders at
// ~320pt (Display Zoom) — four content-sized pills didn't fit; Share dropped.
// Measured in the iOS Simulator (WebKit) at 320 (iPhone 16, Display Zoom), 375,
// 393 and 430pt: one row, every label whole (docs/build47_items.md, build 53).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { sourceOf } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { buildScenario } from "../scripts/sim/scenario.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const lastRule = (sel) => {
  const all = [...CSS.matchAll(new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "g"))];
  assert.ok(all.length, `no rule for ${sel}`);
  return all[all.length - 1][2];
};
const media340 = () => {
  // The last ≤340pt block that sets the board pills (later builds add other ≤340pt blocks).
  let i = CSS.lastIndexOf("@media (max-width: 340px) {");
  while (i > 0 && !CSS.slice(i, CSS.indexOf("\n}\n", i)).includes(".board-pills")) i = CSS.lastIndexOf("@media (max-width: 340px) {", i - 1);
  assert.ok(i > 0, "no ≤340pt rule");
  return CSS.slice(i, CSS.indexOf("\n}\n", i));
};

test("53 · the row: one line, never wrapping", () => {
  const row = lastRule(".board-pills");
  assert.match(row, /flex-wrap: nowrap;/);
  assert.match(row, /gap: 6px;/);
});

test("53 · three equal text pills — flex: 1 1 0, min-width: 0, 44pt high, 14pt text, never wrapping or truncating", () => {
  const pill = lastRule(".board-pills .board-pill");
  assert.match(pill, /flex: 1 1 0;/);
  assert.match(pill, /min-width: 0;/);
  assert.match(pill, /height: 44px; min-height: 44px;/);
  assert.match(pill, /font-size: 14px;/);
  assert.match(pill, /white-space: nowrap;/);
  assert.match(pill, /overflow: visible;/, "a label is never clipped");
  assert.doesNotMatch(pill, /ellipsis/);
});

test("53 · Share: a round green ⇧ icon button, 44×44pt, at the end of the row", () => {
  const share = lastRule(".board-pills .board-share");
  assert.match(share, /flex: none;/);
  assert.match(share, /width: 44px; min-width: 44px; height: 44px; min-height: 44px;/);
  assert.match(share, /border-radius: 50%;/);
  assert.match(lastRule(".board-pills .board-share-word"), /display: none;/);
  // Green, as before (build 41's rule still colours it).
  assert.match(CSS, /\.board-share \{[^}]*background: #14E77C;/);
  const slice = sourceOf("leagueSliceD");
  assert.match(slice, /<button type="button" class="board-share" data-share-board="\$\{leagueBoard\}" aria-label="Share this table">/);
  assert.match(slice, /\$\{pill\("week", isSlotKey\(current\) \? "This round" : "This week"\)\}\$\{pill\("season", "Season"\)\}\$\{pill\("cabinet", '<span class="pill-cup">🏆<\/span> Cabinet'\)\}\s*<button type="button" class="board-share"/);
});

test("53 · ≤340pt (Display Zoom): 13pt and a little less air — still one line, still 44pt", () => {
  const narrow = media340();
  assert.match(narrow, /\.board-pills \{ gap: 4px; padding-left: 4px; padding-right: 4px; \}/);
  assert.match(narrow, /\.board-pills \.board-pill \{ padding: 0 1px; gap: 2px; font-size: 13px; \}/);
  assert.doesNotMatch(narrow, /font-size: 1[0-2]px/, "never below 13pt");
  assert.doesNotMatch(narrow, /white-space: normal|flex-wrap: wrap|height:/);
});

test("53 · on screen: This week · Season · 🏆 Cabinet, then the Share button — in that order, in one row", async () => {
  const { s, enrol } = await buildScenario("s3", { log: () => {} });
  await enrol("t53");
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "t53", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
    prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:t53": "1" } });
  d.doc.querySelector('.bottom-nav [data-view="league"]').dispatchEvent(new d.win.MouseEvent("click", { bubbles: true }));
  await d.settle();
  const kids = [...d.doc.querySelector(".board-pills").children];
  assert.deepEqual(kids.map((k) => k.className.split(" ")[0]), ["board-pill", "board-pill", "board-pill", "board-share"]);
  assert.deepEqual(kids.slice(0, 3).map((k) => k.textContent), ["This week", "Season", "🏆 Cabinet"]);
  assert.equal(kids[3].getAttribute("aria-label"), "Share this table");
  assert.equal(kids[3].querySelector("svg").getAttribute("aria-hidden"), "true");
  // It still shares the highlighted table — 1.12.3 · 1: Season, where League opens.
  assert.equal(kids[3].dataset.shareBoard, "season");
  assert.equal(kids[1].getAttribute("aria-pressed"), "true", "Season is on");
  d.close();
});
