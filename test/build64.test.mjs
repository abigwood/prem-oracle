// Build 64 · 14 — football pick cards: the date never truncates (1.11 showed "Sat 12 D…").
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const block = CSS.slice(CSS.indexOf("Build 64 · 14"));

test("14 · the left column is a fixed 92px for every pick card, opened or not", () => {
  assert.match(block, /\.pk-card \.pk-when,\n\.pk-card\.is-open:not\(\.is-finished\) \.pk-when,\n\.pk-card\.is-open:not\(\.is-finished\):not\(\.is-void\) \.pk-when \{ flex: 0 0 92px; width: 92px; min-width: 92px; overflow: visible; white-space: nowrap; \}/);
});

test("14 · date and time share one style: 15px, regular, primary ink, one line, never an ellipsis", () => {
  const rule = /\.pick-row\.pk-card\.is-finished \.pk-when \.pick-row-date \{([^}]*)\}/.exec(block)?.[1] || "";
  for (const want of ["overflow: visible", "text-overflow: clip", "white-space: nowrap", "color: #141A26", "font-size: 15px", "font-weight: 400"]) assert.ok(rule.includes(want), want);
  // It is the last word on these elements: nothing after it brings back the ellipsis or bold.
  const after = block.slice(block.indexOf(rule));
  assert.doesNotMatch(after.slice(rule.length), /pick-row-(date|time)[^{]*\{[^}]*(ellipsis|font-weight: (8|9)00)/);
});

test("20 · at 320pt (≤340px) a closed card grows to fit Locks next + date + time + Full-time — never above 340px", () => {
  const i = CSS.indexOf("Build 65 · 20");
  assert.ok(i > 0);
  const block65 = CSS.slice(i, CSS.indexOf("\n}\n", i) + 3);
  assert.match(block65, /@media \(max-width: 340px\) \{/);
  assert.match(block65, /> \.pk-face \{\n\s+height: auto; min-height: clamp\([^;]+\); overflow: visible;/);
  assert.match(block65, /\.pick-row-time \{ line-height: 1\.15; \}/);
});
