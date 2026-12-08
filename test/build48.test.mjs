// Build 48 (1.11.0): the two doors to Share my week.
//   1  during the round: "YOUR WEEK +N pts" on the strip shares the week AS IT
//      STANDS — finished games with their score, your pick and points; games
//      still to play as "v · to play", never with your pick (picks stay hidden
//      until kick-off, and the card goes anywhere)
//   2  Week complete: a quiet "Share my week ›" directly under YOU FINISHED;
//      "Share the podium" stays the button
// Booted against the real worker; worker/ is unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP, sourceOf } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { twoRounds, DEVICE } from "./build47_world.mjs";

/** Records every string drawn on any canvas, and every share. */
function capture(d) {
  const drawn = [];
  const shared = [];
  const state = {};
  const ctx = new Proxy({
    fillText: (t) => drawn.push(String(t)),
    measureText: (t) => ({ width: String(t).length * 14 }),
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (t, k) => (k in t ? t[k] : k in state ? state[k] : () => {}), set: (t, k, v) => { state[k] = v; return true; } });
  d.win.HTMLCanvasElement.prototype.getContext = () => ctx;
  d.win.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,AAAA";
  d.win.Capacitor.isNativePlatform = () => true;
  Object.assign(d.win.Capacitor.Plugins, {
    Filesystem: { writeFile: async () => {}, getUri: async (f) => ({ uri: `file:///cache/${f.path}` }) },
    Share: { share: async (data) => { shared.push(data); } },
  });
  return { drawn, shared };
}

test("48 · 1: during the round, 'YOUR WEEK +N pts' shares the week as it stands — never a pick for a game still to play", async () => {
  const s = await twoRounds();
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  const door = d.doc.querySelector(".yw-strip button.yw-me");
  assert.ok(door, "the points are not a button");
  assert.match(door.getAttribute("aria-label"), /^Your round, plus 5 points so far\. Share my round$/);
  const { drawn, shared } = capture(d);
  await d.tap(".yw-strip button.yw-me");
  await d.settle();
  assert.equal(shared.length, 1, "nothing was shared");
  assert.match(shared[0].title, /^Sports Media Prem · Taff's .+ so far$/);
  assert.match(shared[0].text, /think you can beat that\? Join league AAAAAA: https:\/\/abigwood\.github\.io\/prem-oracle\/\?league=AAAAAA$/);
  assert.match([...shared[0].files][0], /^file:\/\/\/cache\/prem-oracle-week-AAAAAA-.+\.png$/);
  // The card: AS IT STANDS, the finished game in full, the one to play without a pick.
  assert.ok(drawn.includes("Taff's week · 2 games · as it stands"), drawn.join(" | "));
  assert.ok(drawn.includes("MY WEEK SO FAR"));
  assert.ok(drawn.includes("+5 pts"));
  assert.ok(drawn.includes("as it stands"));
  assert.ok(drawn.includes("2-1") && drawn.includes("you 2-1"), "the finished game");
  assert.ok(drawn.includes("v") && drawn.includes("to play"), "the game still to play");
  assert.ok(!drawn.includes("you 1-1"), "my pick for a game still to play is on the card");
  assert.ok(!drawn.includes("full time"));
  d.close();
});

test("48 · 1: the model — a game not at full time has no pick and no points; nothing to share before the first full time", () => {
  const src = sourceOf("weekCardModel");
  assert.match(src, /if \(!settled && !finishedOne\) return null;/);
  assert.match(src, /pending: rowState === "in-progress" \|\| rowState === "locked" \? "in play" : "to play", you: null, pts: 0, exact: false/);
  // The drawing never puts a badge or a pick on a pending game.
  const draw = sourceOf("drawWeekCard");
  assert.match(draw, /if \(!g\.voided && !g\.pending\) drawCardBadge/);
  assert.match(draw, /g\.pending \? g\.pending : g\.you \? `you \$\{g\.you\}`/);
});

test("48 · 2: Week complete — 'Share my week ›' directly under YOU FINISHED shares the full-time card; Share the podium stays the button", async () => {
  const s = await twoRounds({ settled: true });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  for (let i = 0; i < 3 && !d.doc.querySelector(".board-body [data-round-complete]"); i++) await d.tap('[data-league-round="prev"]');
  await d.tap(".board-body [data-round-complete]");
  await d.settle();
  const you = d.doc.querySelector(".you-finished");
  assert.ok(you, "no YOU FINISHED");
  const link = you.nextElementSibling;
  assert.ok(link.matches("button.link-d.podium-myweek[data-share-my-week]"), `under YOU FINISHED: ${link.outerHTML.slice(0, 120)}`);
  assert.match(link.textContent, /^Share my (week|round) ›$/);
  // Quiet: a text link; the primary is still Share the podium.
  assert.ok(!link.classList.contains("cta-d"));
  const primary = d.doc.querySelector(".podium-actions .cta-d");
  assert.equal(primary.textContent.trim(), "Share the podium");
  assert.ok(link.compareDocumentPosition(primary) & 4, "the link sits above the buttons");
  const { drawn, shared } = capture(d);
  await d.tap(".podium-myweek");
  await d.settle();
  assert.equal(shared.length, 1);
  assert.match(shared[0].title, /^Sports Media Prem · Taff's .+[^r]$/);
  assert.doesNotMatch(shared[0].title, /so far$/);
  assert.ok(drawn.includes("Taff's week · 2 games · full time"), drawn.join(" | "));
  assert.ok(drawn.includes("MY WEEK"));
  assert.ok(drawn.includes("you 1-1"), "a finished game shows the pick");
  // Still on the podium: sharing moves nothing.
  assert.ok(d.doc.querySelector(".podium-d"));
  d.close();
});

test("48 · 2: the CSS — a quiet green text link, centred, a 36px target", () => {
  assert.match(APP, /<button type="button" class="link-d podium-myweek" data-share-my-week="\$\{escapeHTML\(String\(period\)\)\}">Share my \$\{unit\} ›<\/button>/);
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(css, /\.link-d \{[^}]*color: #0B8A4B;/);
  assert.match(css, /\.link-d\.podium-myweek \{[^}]*align-self: center;[^}]*min-height: 36px;/);
});
