// Build 42 (docs/build41_spec.md, "Build 42 additions"): Adam's TestFlight 41
// review — 18 (the opened pick screen fills the screen), 19 (the picker title in
// Inter), 20 (My Picks cards grow to fill; see build41_h1 for the face rule),
// 21 ("Full-time" footer; see build41_h1) and 22 (the admin's "Week N is live"
// fits one screen).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { load, sourceOf } from "./harness.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const B42 = CSS.slice(CSS.indexOf("Build 42 — Adam's TestFlight 41 review"));
const ruleIn = (text, sel) => {
  const at = text.indexOf(`${sel} {`);
  assert.ok(at >= 0, `no rule for ${sel}`);
  return text.slice(at, text.indexOf("}", at));
};
const rule = (sel) => ruleIn(B42, sel);

const MATCH = { id: "f2", player1: "Manchester United", player2: "Brentford", startAt: new Date(Date.now() + 3 * 3600e3).toISOString(), matchday: 23, venue: "Old Trafford" };
function detail({ weather = { temp: 9, desc: "rain", icon: "🌧" }, pick = null } = {}) {
  const b = load(["pickDetailD", "WEATHER_LEGAL_URL"], {
    picks: pick ? { f2: pick } : {}, busyMatch: "", weatherIntel: () => weather, calendarLink: () => ({ href: "data:text/calendar,x" }), calendarAdded: () => false,
    leagueStateFor: () => ({ code: "AAAAAA" }), activeLeague: "AAAAAA", memberCountOf: () => 5, pickedUids: () => ["a", "b"], uid: () => "me",
    crestD: (t) => `<span class="crest-d">${t}</span>`, formDotsD: () => "", forecastD: () => `<div class="pd-card pd-forecast"></div>`,
  });
  return new JSDOM(`<main>${b.pickDetailD(MATCH)}</main>`).window.document;
}

test("build 42 · 18: 'Update pick' and the Apple Weather line are ONE group, last on the screen, still inside the score window", () => {
  const doc = detail({ pick: { p1: 2, p2: 1 } });
  const bottom = doc.querySelector(".pd-bottom");
  assert.ok(bottom, "no bottom group");
  assert.deepEqual([...bottom.children].map((c) => c.className), ["lock-pick-button pd-save", "pd-attribution"]);
  assert.equal(bottom.querySelector("[data-lock-score]").textContent, "Update pick");
  // Apple's official mark (the image) and the legal link, never plain text.
  assert.equal(bottom.querySelector(".weather-attribution img").getAttribute("alt"), "Apple Weather");
  assert.equal(bottom.querySelector(".pd-legal").getAttribute("href"), "https://weatherkit.apple.com/legal-attribution.html");
  // The save still sits in the score window (its click handler reads the steppers there), after the steppers.
  const win = doc.querySelector("[data-score-window]");
  assert.ok(win.contains(bottom));
  assert.ok(win.querySelector(".pd-steppers").compareDocumentPosition(bottom) & 4);
  // Nothing follows the group: it is the bottom of the screen.
  const all = [...doc.querySelectorAll(".pk-detail *")];
  assert.ok(all.slice(all.indexOf(bottom) + 1).every((el) => bottom.contains(el)));
});

test("build 42 · 18: without a forecast the group is the button alone (no weather line, no Apple mark)", () => {
  const doc = detail({ weather: null });
  assert.deepEqual([...doc.querySelector(".pd-bottom").children].map((c) => c.className), ["lock-pick-button pd-save"]);
  assert.equal(doc.querySelector(".pd-attribution, .weather-attribution"), null);
});

test("build 42 · 18 (option A): the column is full height, spare height is equal gaps (8px minimum); sizes untouched", () => {
  const scope = "main:has(.pk-list.has-detail .pk-detail)";
  assert.match(rule(scope), /justify-content: space-between; gap: 8px;/);
  // The wrappers step aside, so "‹ All picks", the hero, info line, teams, forecast, lock row, steppers and the bottom group are the column's own items.
  for (const sel of [".pk-list.has-detail", ".pk-list.has-detail > .pk-card.is-open", ".pk-card.is-open > .pick-row-body", ".pk-detail", ".pk-detail .score-window"]) {
    assert.ok(B42.includes(`${scope} ${sel}`), `${sel} does not step aside`);
  }
  assert.match(B42, /\{ display: contents; \}/);
  assert.match(B42, /\.pk-detail \.score-window > \* \{ flex: none; \}/, "no element grows (option B was not chosen)");
  // Only the opened UNPLAYED game: the played one (item 2) has no .pk-detail.
  assert.match(sourceOf("pickDetailD"), /class="pk-detail"/);
  // A short iPhone (SE): only the padding gives — gaps 6px, the hero's padding 8px — so it all fits above the tab bar.
  const se = B42.slice(B42.indexOf("@media (max-height: 740px)"));
  assert.match(se, /main:has\(\.pk-list\.has-detail \.pk-detail\) \{ gap: 6px; padding-top: 6px; \}/);
  assert.match(se, /\.pk-face \{ padding: 8px 12px; \}/);
  assert.doesNotMatch(se.slice(0, se.indexOf("\n}\n")), /width|(?<![a-z-])height: \d|font-size/, "no element is resized on a short screen (only the back link's tap area and padding give)");
  // Item 3's sizes stand: hero 52px circles, 38px boxes, 46px save, 40px steppers.
  assert.match(CSS, /\.pk-card\.is-open:not\(\.is-finished\) \.pk-box \{ width: 2\.375rem; height: 2\.375rem;/);
  assert.match(CSS, /\.pk-detail \.pd-save \{ width: 100%; min-height: 46px;/);
  assert.match(CSS, /\.pd-step \{[^}]*width: 2\.5rem; height: 2\.5rem;/);
});

test("build 42 · 19: the picker title is Inter 800, -0.01em, same size; the other Georgia leftovers are untouched", () => {
  const h2 = ruleIn(CSS, ".picker-head h2");
  assert.match(h2, /font-family: Inter,/);
  assert.doesNotMatch(h2, /Georgia/);
  assert.match(h2, /font-size: 1\.3rem; font-weight: 800; letter-spacing: -0\.01em;/);
  for (const sel of [".day-card summary strong", ".league-card h2, .rules-card h2", ".action-card h3, .league-form h3", ".pick-section-head h3"]) {
    assert.match(ruleIn(CSS, sel), /font-family: Georgia, serif;/, `${sel} changed without Adam's go`);
  }
});

test("build 42 · 22: 'Week N is live' fits one screen — slim banner, 44–50px shared rows that scroll in the card, compact picked card", () => {
  assert.match(B42, /\nmain:has\(\.admin-live-d2\) \{ display: flex; flex-direction: column; \}/);
  // These screens run to just above the tab bar (8px), not the usual 28px.
  assert.match(B42, /main:has\(\.pk-list\), main:has\(\.admin-live-d2\) \{ padding-bottom: calc\(var\(--nav-total-height\) \+ 8px\); \}/);
  assert.match(rule(".admin-live-d2"), /flex: 1 1 auto; gap: 8px; min-height: 0;/);
  assert.match(rule(".admin-live-d2 .whos-back"), /min-height: 28px;/);
  assert.match(rule(".admin-live-d2 .live-hero"), /padding: 10px 14px;/);
  assert.match(rule(".admin-live-d2 .live-tick"), /width: 36px; height: 36px;/);
  assert.match(rule(".admin-live-d2 .live-big"), /font-size: 1\.25rem;/);       // 20px
  assert.match(rule(".admin-live-d2 .live-sub"), /font-size: \.8125rem;/);      // 13px
  assert.match(rule(".admin-live-d2 .live-card-head"), /padding: 9px 14px;/);
  assert.match(rule(".admin-live-d2 .live-card"), /flex: 0 1 auto;[^}]*min-height: 0;/);
  assert.match(rule(".admin-live-d2 .live-games"), /min-height: 0; overflow-y: auto;/);
  assert.match(rule(".admin-live-d2 .live-game"), /flex: 0 1 50px;[^}]*min-height: 44px;/);
  assert.match(rule(".admin-live-d2 .live-time"), /font-size: \.875rem; font-weight: 800;/); // 14px bold
  assert.match(rule(".admin-live-d2 .live-note"), /padding: 7px 14px;/);
  assert.match(rule(".admin-live-d2 .admin-live-big"), /font-size: 1\.0625rem;/); // 17px
  assert.match(rule(".admin-live-d2 .admin-live-sub"), /overflow: hidden; text-overflow: ellipsis; white-space: nowrap;/);
  assert.match(rule(".admin-live-d2 .cta-d.is-small"), /min-height: 40px; height: 40px;/);
  // 34px team circles and no wording changes.
  const src = sourceOf("adminLiveView");
  assert.match(src, /crestD\(f\.player1, 34\)/);
  for (const words of ["is live", "THIS ${unit.toUpperCase()}'S GAMES", "You can change these until the first kick-off", "picked</div>", "Hidden until each kick\\u2011off" /* build 43 · 24 */, "Who's in ›"]) {
    assert.ok(src.includes(words), `wording changed: ${words}`);
  }
});
