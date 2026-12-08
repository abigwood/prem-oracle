// Build 54 (1.11.0, Adam 5 Dec) — the opened match screen, a kicked-off game:
//   1  "Show all N" is gone. KICKED OFF · PICKS REVEALED lists EVERY league
//      member: you first (highlighted), then everyone with a pick, then the
//      "No pick" players at the bottom (greyed). The page is the one scroller.
//   2  "‹ All picks" sat half under the header when an alert opened the match:
//      the card was centred (scrollIntoView), which scrolled a long reveal list
//      up under the header. It now opens at the top, like a tap; a 44pt target.
//   3  The header's status badge (AS IT STANDS…) never truncates: 10pt; the
//      title and the league name give way with "…"; when even a short title and
//      the badge cannot share the line, the badge drops below the title.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, APP } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { buildScenario } from "../scripts/sim/scenario.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const sourceOf = (name) => { const at = APP.indexOf(`function ${name}(`); assert.ok(at >= 0, name); return APP.slice(at, APP.indexOf("\n}\n", at) + 2); };
const B54 = CSS.slice(CSS.indexOf("Build 54 (Adam, 5 Dec)"));

// --- 1 · every member, no button -----------------------------------------------------------------

const NAMES = ["matesFixtureView", "matesCardBody", "matesRowList", "matesRow", "matesPickCell", "matesPointsCell",
  "revealRows", "sharedRankByUid", "clientLockMs", "MATES_STATE_LINE", "MATES_UNAVAILABLE"];
const ME = "u-me";
const FIXTURE = { id: "pl-x-mun-cov", player1: "Manchester United", player2: "Coventry City", startAt: new Date(Date.now() - 30 * 60_000).toISOString(), status: "live" };

/** A kicked-off game in a league of `n`: you, then `picked` with picks, the rest no pick (mixed up on purpose). */
function league(n, picked) {
  const picks = [];
  for (let i = 1; i < n; i++) {
    const has = i <= picked;
    picks.push({ uid: `u${i}`, nick: `Player ${String(i).padStart(2, "0")}`, none: !has, p1: has ? i % 4 : null, p2: has ? i % 3 : null, pts: null, exact: false, settled: false });
  }
  picks.reverse();                               // the server's order must not matter
  picks.splice(Math.floor(n / 2), 0, { uid: ME, nick: "Taff", none: false, p1: 2, p2: 1, pts: null, exact: false, settled: false });
  const table = picks.map((p, i) => ({ uid: p.uid, nick: p.nick, points: 100 - i }));
  return { entry: { matchId: FIXTURE.id, revealed: true, settled: false, voided: false, eligible: n, lockedIn: picked + 1, picks }, table };
}

function render(n, picked) {
  const box = load(NAMES, { uid: () => ME });
  const { entry, table } = league(n, picked);
  const card = { id: FIXTURE.id, ...box.matesFixtureView(FIXTURE, entry, table, ME) };
  const html = box.matesCardBody(card, true);
  const rows = [...html.matchAll(/<li class="mates-row([^"]*)">([\s\S]*?)<\/li>/g)].map(([, cls, inner]) => ({
    you: / is-you/.test(cls), none: / is-none/.test(cls), nick: inner.match(/<span class="mates-nick">([^<]*)/)[1].trim(),
  }));
  return { html, rows, state: card.state };
}

for (const [n, picked] of [[11, 7], [30, 21]]) {
  test(`54 · 1: a league of ${n} (${picked + 1} picked, ${n - picked - 1} no pick) — every member listed, no "Show all"`, () => {
    const { html, rows, state } = render(n, picked);
    assert.equal(state, "revealed");
    assert.equal(rows.length, n, "every league member is on the screen");
    assert.doesNotMatch(html, /Show all|mates-more|data-mates-more/);
    // You first, highlighted.
    assert.deepEqual([rows[0].you, rows[0].nick], [true, "Taff"]);
    assert.equal(rows.filter((r) => r.you).length, 1);
    // Then everyone with a pick, then every "No pick", greyed, at the bottom.
    const firstNone = rows.findIndex((r) => r.none);
    assert.equal(firstNone, picked + 1);
    assert.ok(rows.slice(1, firstNone).every((r) => !r.none));
    assert.ok(rows.slice(firstNone).every((r) => r.none));
    assert.equal((html.match(/<span class="mates-pick is-none">No pick<\/span>/g) || []).length, n - picked - 1);
    // All of them visible: nothing hides rows past the eighth any more.
    assert.doesNotMatch(CSS, /nth-child\(n\+9\)/);
  });
}

test("54 · 1: the list is part of the page — no inner scroll box; main scrolls, the nav stays fixed", () => {
  assert.match(B54, /\.pk-list\.has-detail \.mates-rows \{ max-height: none; overflow: visible; \}/);
  assert.match(CSS, /\.pk-list\.has-detail \{ overflow: visible; container-type: normal; \}/);
  assert.doesNotMatch(APP, /MATES_ROWS_SHOWN|data-mates-more/);
  assert.match(CSS, /\.bottom-nav \{[^}]*position: fixed;/);
});

// --- 2 · "‹ All picks" ----------------------------------------------------------------------------

test("54 · 2: an alert opens the match at its top, as a tap does — no scrollIntoView after expandPick", () => {
  const open = sourceOf("openNotificationTarget");
  assert.match(open, /expandPick\(fixtureId\);\n  return "opened";/);
  assert.doesNotMatch(open, /row\.scrollIntoView/);
  // expandPick is what puts the opened screen at its top.
  assert.match(sourceOf("expandPick"), /if \(wanted\) \{ if \(list\) list\.scrollTop = 0; if \(typeof appScroller === "function"\) appScroller\(\)\?\.scrollTo\(\{ top: 0 \}\); \}/);
});

test("54 · 2: '‹ All picks' is a 44pt target everywhere, the short-phone 24pt rule included", () => {
  assert.match(B54, /\.pk-detail-back \.link-d,\nmain:has\(\.pk-list\.has-detail \.pk-detail\) \.pk-detail-back \.link-d \{\n  display: inline-flex; align-items: center; min-width: 44px; min-height: 44px;/);
  // The later rule wins over build 44's (max-height: 740px) 24pt one.
  assert.ok(CSS.lastIndexOf("min-height: 44px;\n  padding: 0 12px 0 0;") > CSS.indexOf(".pk-detail-back .link-d { min-height: 24px; }"));
});

const UID = "t54";
const STORAGE = { prem_oracle_uid: UID, prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA", "BBBBBB", "CCCCCC", "DDDDDD"]),
  prem_oracle_active_league: "AAAAAA", [`prem_oracle_recovery_ack:${UID}`]: "1" };

test("54 · 1+2: on the real worker, an in-play game opened from its alert — every member, no button, '‹ All picks' at the top", { timeout: 40000 }, async () => {
  const { s, enrol } = await buildScenario("s3r", { log: () => {} });   // the next game kicked off 2 minutes ago
  await enrol(UID);
  const d = await bootDevice(s, { storage: STORAGE });
  await d.settle();
  d.doc.querySelector('.bottom-nav [data-view="picks"]').dispatchEvent(new d.win.MouseEvent("click", { bubbles: true, cancelable: true }));
  await d.settle();
  // The in-play game: kicked off, not finished.
  const id = d.run(`String([...document.querySelectorAll(".pk-card")].find((c) => !c.classList.contains("is-finished") && /pick-row-result/.test(c.className))?.querySelector("[data-expand-pick]")?.dataset.expandPick || "")`);
  assert.ok(id, "an in-play game on My Picks");
  d.run(`void openNotificationTarget({ fixtureId: ${JSON.stringify(id)}, league: "AAAAAA" }); "ok"`);
  await d.settle();
  await new Promise((r) => setTimeout(r, 300));
  const state = d.doc.querySelector(".mates-state")?.textContent;
  assert.equal(state, "Kicked off · Picks revealed");
  const members = Number(d.run(`String((leagueStateFor("AAAAAA").table || []).length)`));
  const rows = d.doc.querySelectorAll(".mates-row");
  assert.ok(members >= 11, `a big league (${members})`);
  assert.equal(rows.length, members, "every league member is listed");
  assert.equal(d.doc.querySelector(".mates-row")?.classList.contains("is-you"), true);
  assert.equal(d.doc.querySelector(".mates-more"), null);
  assert.ok(d.doc.querySelector(".pk-list.has-detail"), "the match is open as its own screen");
  assert.ok(d.doc.querySelector(".pk-detail-back [data-pk-back]"));
  assert.equal(d.run(`String(document.querySelector("main").scrollTop)`), "0");
  d.close();
});

// --- 3 · the header badge -------------------------------------------------------------------------

test("54 · 3: the header badge never truncates — 10pt, no ellipsis; the title gives way with '…'; the badge wraps below as a last resort", () => {
  assert.match(B54, /\.tab-title-row \{ flex-wrap: wrap; row-gap: 3px; \}/);
  assert.match(B54, /\.tab-title-row > \.tab-title \{ flex: 1 1 5\.5em; min-width: 0; max-width: max-content; \}/);
  assert.match(B54, /\.tab-title-row > \.status-pill \{ flex: none; min-width: auto; max-width: none; padding: 3px 8px; font-size: 10px; overflow: visible; text-overflow: clip; \}/);
  assert.match(B54, /\.tab-title-row > \.status-pill > span\[aria-hidden\] \{ overflow: visible; text-overflow: clip; \}/);
  // The title still ellipsises (its own rule), and so does the league name on the line below.
  assert.match(CSS, /\.tab-title \{ flex: 0 1 auto; min-width: 0; overflow: hidden; font-size: 1\.125rem; font-weight: 800; line-height: 1\.15; text-overflow: ellipsis; white-space: nowrap; \}/);
  assert.match(CSS, /\.tab-league-name \{ min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; \}/);
  // Who's in's back row keeps its one line.
  assert.match(B54, /\.tab-title-row\.is-back \{ flex-wrap: nowrap; \}/);
});
