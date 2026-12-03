// Build 43 (docs/build41_spec.md, "Build 43 additions"): 23 — the League
// "⇧ Share" pill is the ⇧ icon alone when the pill row is too narrow (iPhone SE /
// 13 mini), "⇧ Share" on wider iPhones, never a sideways-scrolling row; 24 — the
// admin's "N of M picked" card says "Hidden until each kick-off".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sourceOf } from "./harness.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const B43 = CSS.slice(CSS.indexOf("Build 43 — two small fixes"));
const ruleIn = (text, sel) => {
  const at = text.indexOf(`${sel} {`);
  assert.ok(at >= 0, `no rule for ${sel}`);
  return text.slice(at, text.indexOf("}", at));
};

test("build 43 · 23: the pill is the ⇧ icon plus a separate 'Share' word, named 'Share this table' on every board", () => {
  const src = sourceOf("leagueSliceD");
  assert.match(src, /<button type="button" class="board-share" data-share-board="\$\{leagueBoard\}" aria-label="Share this table"><svg [^>]*aria-hidden="true">.*?<\/svg><span class="board-share-word">Share<\/span><\/button>/);
  // One name whichever view is highlighted (week, season, cabinet): no per-board label left.
  assert.doesNotMatch(src, /Share the season table|Share the Trophy cabinet|Share this week's table/);
});

test("build 43 · 23: a narrow row (≤ 21.75rem: iPhone SE / 13 mini) shows the icon alone in a 30×26 pill; wider rows keep '⇧ Share'", () => {
  assert.match(B43, /\.board-pills \{ container-type: inline-size; \}/);
  const at = B43.indexOf("@container (max-width: 21.75rem) {");
  assert.ok(at >= 0, "no narrow-row query");
  const narrow = B43.slice(at, B43.indexOf("\n}\n", at));
  assert.match(narrow, /\.board-pills \.board-share \{ flex: none; width: 30px; padding-right: 0; padding-left: 0; \}/);
  assert.match(narrow, /\.board-share-word \{ display: none; \}/);
  // Still the same green 26px pill.
  assert.match(ruleIn(B43, ".board-pills .board-share"), /height: 26px;/);
  assert.match(CSS, /\.board-share \{[^}]*min-height: 26px;[^}]*background: #14E77C;/);
});

test("build 43 · 23: fallback for anything else (Larger Text): the pill may shrink and the word wraps onto a clipped second line; the row never wraps or scrolls", () => {
  const pill = ruleIn(B43, ".board-pills .board-share");
  assert.match(pill, /display: block; flex: 0 1 auto;[^}]*height: 26px; min-width: 30px; overflow: hidden;/);
  assert.match(pill, /line-height: 20px; text-align: center; white-space: normal;/);
  assert.match(ruleIn(B43, ".board-share-word"), /display: inline-block; margin-left: 4px; white-space: nowrap;/);
  assert.match(ruleIn(B43, ".board-share svg"), /display: inline-block;/);
  // The other three pills never shrink; the row is one line and does not scroll sideways.
  assert.match(CSS, /\.board-pill \{ flex: none;[^}]*white-space: nowrap; \}/);
  assert.match(CSS, /\.board-pills \{ flex-wrap: nowrap;/);
  assert.doesNotMatch(CSS, /\.board-pills[^{]*\{[^}]*overflow-x: (auto|scroll)/);
  // 7pt freed so an iPhone 17 (~352px of row) keeps the word.
  assert.match(B43, /\.board-pills \{ gap: 5px; padding-left: 8px; padding-right: 8px; \}/);
});

test("build 43 · 24: the admin's picked card reads 'Hidden until each kick-off', still one line with … as a fallback", () => {
  const src = sourceOf("adminLiveView");
  assert.ok(src.includes('<div class="admin-live-sub">Hidden until each kick\\u2011off</div>'));
  assert.doesNotMatch(src, /Picks stay hidden/);
  assert.match(CSS, /\.admin-live-d2 \.admin-live-sub \{ overflow: hidden; text-overflow: ellipsis; white-space: nowrap; \}/);
});
