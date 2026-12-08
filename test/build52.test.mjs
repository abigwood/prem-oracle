// Build 52 (1.11.0, Adam 4 Dec):
//   1  League's past-week links fill the row: two equal pills (flex: 1 each),
//      an 8pt gap, the table rows' 12pt side padding, 44pt high, centred
//   2  "Couldn't refresh · Retry" on good Wi-Fi: a background season refresh
//      had 4s (then one more 4s try); production season reads take 3–8s
//      (median 4.4s when League refreshes every league at once). It waits 12s.
//   3  (checked, no change) the Week N table's first row is fully visible
//      under the ‹ Week › row
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { buildScenario } from "../scripts/sim/scenario.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const lastRule = (sel) => {
  const all = [...CSS.matchAll(new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "g"))];
  assert.ok(all.length, `no rule for ${sel}`);
  return all[all.length - 1][2];
};

// --- 1 · the past-week links ------------------------------------------------------------------

test("52 · 1: the past-week links are two equal pills filling the row — flex: 1, 8pt gap, 12pt side padding, 44pt, centred", () => {
  const row = lastRule(".board-body > .past-week-links");
  assert.match(row, /display: flex; gap: 8px;/);
  assert.match(row, /width: 100%;/);
  assert.match(row, /padding: 0 12px;/);
  // The table rows' own side padding is 12pt.
  assert.match(CSS, /\.tr-headings \{[^}]*padding: 4px 12px;/);
  const pill = lastRule(".past-week-links > .podium-link-d.is-board, .past-week-links > .week-games-link");
  assert.match(pill, /flex: 1 1 0; min-width: 0;/);
  assert.match(pill, /height: 44px; min-height: 44px;/);
  assert.match(pill, /align-items: center; justify-content: center; text-align: center;/);
  // Build 51's `flex: none` on the pills — the dead space on the right — is gone.
  assert.doesNotMatch(CSS, /\.past-week-links > \* \{ flex: none; \}|, \.past-week-links > \* \{ flex: none; \}/);
  // Whole words, never "…": the label wraps onto two centred lines on a narrow phone.
  assert.match(pill, /white-space: normal;/);
  assert.doesNotMatch(lastRule(".past-week-links > * > span"), /ellipsis/);
});

// --- 2 · the background refresh's budget -------------------------------------------------------

const UID = "t52";
const STORAGE = { prem_oracle_uid: UID, prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA", "BBBBBB", "CCCCCC", "DDDDDD"]),
  prem_oracle_active_league: "AAAAAA", [`prem_oracle_recovery_ack:${UID}`]: "1" };
const isSeason = (href) => /\/state\?/.test(href) && !/[?&]period=/.test(href) && /code=AAAAAA/.test(href);
const leagueTab = (d) => d.doc.querySelector('.bottom-nav [data-view="league"]').dispatchEvent(new d.win.MouseEvent("click", { bubbles: true, cancelable: true }));

test("52 · 2: a background refresh waits 12s — a 6s season read (production's slow end) lands once, with no 'Couldn't refresh' line", { timeout: 40000 }, async () => {
  const { s, enrol } = await buildScenario("s3", { log: () => {} });
  await enrol(UID);
  // A first visit leaves the saved copy, as on Adam's phone.
  const first = await bootDevice(s, { storage: STORAGE });
  leagueTab(first);
  await first.settle();
  const saved = first.storage();
  first.close();
  // Now every season read for this league takes 6s.
  const net = { log: [], delayMs: (href) => (isSeason(href) ? 6000 : 0) };
  const d = await bootDevice(s, { storage: { ...saved, prem_oracle_active_league: "AAAAAA" }, net });
  leagueTab(d);
  // The saved table paints first (the tab's shell is up for an instant before it).
  for (let i = 0; i < 60 && !d.doc.querySelectorAll(".tr-d").length; i++) await new Promise((r) => setTimeout(r, 50));
  const t0 = Date.now();
  let sawLine = false;
  while (Date.now() - t0 < 10000) {     // past the old budget's 4s + 4s
    if (d.doc.querySelector(".refresh-failed-d")) sawLine = true;
    assert.ok(d.doc.querySelectorAll(".tr-d").length > 0, "the saved table left the screen");
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(sawLine, false, "\"Couldn't refresh · Retry\" showed for a 6s read");
  // One season request each time League refreshes — none aborted and sent again.
  const asked = net.log.filter((r) => isSeason(r.path ?? r));
  assert.ok(asked.length >= 1);
  assert.equal(new Set(asked.map((r) => r.path ?? r)).size, 1);
  assert.equal(d.run("String(leagueRefreshFailed.has('AAAAAA'))"), "false");
  await d.settle();
  d.close();
});

test("52 · 2: the budgets — 12s for a background refresh, 15s for a first load, each with one more try", () => {
  assert.match(APP, /const API_TIMEOUT_MS = 12000;\nconst API_FIRST_LOAD_MS = 15000;/);
  assert.match(APP, /if \(timeoutMs == null\) timeoutMs = background \|\| backgroundReads\.has\(path\) \? API_TIMEOUT_MS : API_FIRST_LOAD_MS;/);
});
