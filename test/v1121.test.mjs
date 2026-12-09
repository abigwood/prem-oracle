// v1.12.1 — football's side of the items that touch it (4, 6, 7), booted as a device.
//   4 · The League card's footer: ONE row — "⇧ Invite · CODE" (fills), "⚙ Manage", "＋ New".
//       ⚙ Manage opens Manage leagues with League settings expanded; ＋ New is create, as before.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bootDevice } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });
const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const V1121 = CSS.slice(CSS.indexOf("v1.12.1 (Adam, 9 Dec)"));
const DEVICE = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" };
const text = (el) => el.textContent.replace(/\s+/g, " ").trim();

export async function footballWorld({ owner = "me", members = 3 } = {}) {
  const nicks = ["Taff", "Biggers", "Kav", "Duey", "Hoops", "Sully"];
  const people = Array.from({ length: members }, (_, i) => ({ uid: i ? `m${i}` : "me", nick: nicks[i] || `Mate ${i}`, since: i + 1 }));
  const md = [done(fx("PL", 22, 1, at(-100)), [1, 1]), fx("PL", 23, 1, at(48))];
  const s = world({ fixtures: md, cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people }] });
  await s.refresh();
  const league = JSON.parse(s.kv.store.get("league:AAAAAA"));
  s.kv.store.set("league:AAAAAA", JSON.stringify({ ...league, name: "Sports Media Prem", owner }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  s.kv.store.set(`picks:${md[0].id}`, JSON.stringify(Object.fromEntries(people.map((p, i) => [p.uid, { p1: i % 3, p2: 1, ts: Date.parse(md[0].startAt) - HOUR }]))));
  await s.loop(Date.now());
  return s;
}

test("1.12.1 · 4 — football League footer: one row '⇧ Invite · CODE' · '⚙ Manage' · '＋ New'; ⚙ Manage opens Manage leagues with League settings expanded; ＋ New creates as before", async () => {
  const s = await footballWorld();
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  const row = d.doc.querySelector(".invite-row-d");
  assert.deepEqual([...row.children].map((el) => text(el)), ["⇧Invite · AAAAAA", "⚙ Manage", "＋ New"]);
  assert.ok(row.querySelector(".invite-pill-d[data-share-league='AAAAAA']"));
  assert.equal(row.querySelector(".invite-spacer"), null);
  // ⚙ Manage: Manage leagues, League settings open, with Invite mates, Change my name and (admin) Delete league.
  await d.tap(".invite-row-d [data-manage-settings]");
  await d.settle();
  assert.match(text(d.doc.querySelector(".section-head")), /Manage leagues/);
  const settings = d.doc.querySelector("details[data-league-settings]");
  assert.ok(settings?.open, "League settings expanded");
  assert.ok(settings.querySelector("[data-share-league='AAAAAA']") && settings.querySelector("[data-league-nick='AAAAAA']") && settings.querySelector("[data-delete-league='AAAAAA']"));
  // ＋ New: create, as now.
  await d.tap("[data-manage-close]");
  await d.settle();
  await d.tap(".invite-row-d [data-create-own]");
  await d.settle();
  assert.ok(d.doc.querySelector("[data-manage-panel]"));
  // The look: 32pt outlined pills in the sport's colour, the invite filling, never wrapping; ⇧ CODE at ≤320pt.
  assert.match(V1121, /\.invite-row-d \{ flex-wrap: nowrap;/);
  assert.match(V1121, /\.invite-row-d \.invite-pill-d \{ flex: 1 1 auto; min-width: 0;/);
  assert.match(V1121, /height: 32px; min-height: 32px;[^}]*border: 1\.5px solid #420A42;[^}]*color: #420A42;[^}]*white-space: nowrap;/);
  assert.match(V1121, /\.foot-pill\.dk-ghost \{ border-color: #16181D; color: #16181D; \}/);
  assert.match(V1121, /@media \(max-width: 340px\) \{[^@]*\.invite-row-d \.invite-word \{ display: none; \}/);
  // At ≤320pt the table card may shrink so the row is never under the tab bar (568pt-tall screens).
  assert.match(V1121, /@media \(max-width: 340px\) \{[^@]*\.board-d \{ min-height: 12rem; \}/);
});

test("1.12.1 · 4 — a member (not the admin) gets the same footer; their League settings has no Delete league", async () => {
  const s = await footballWorld({ owner: "m1" });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  assert.deepEqual([...d.doc.querySelector(".invite-row-d").children].map((el) => text(el)), ["⇧Invite · AAAAAA", "⚙ Manage", "＋ New"]);
  await d.tap(".invite-row-d [data-manage-settings]");
  await d.settle();
  const settings = d.doc.querySelector("details[data-league-settings]");
  assert.ok(settings?.open);
  assert.equal(settings.querySelector("[data-delete-league]"), null);
});

test("1.12.1 · 6 — share/export picture cards, football and darts: no '(you)', no own-name colour (and no own-row wash); the leader keeps the gold row; personal cards keep the name in the title; in-app screens unchanged", async () => {
  const { sourceOf, sourceIn } = await import("./harness.mjs");
  const DARTS = readFileSync(new URL("../darts.js", import.meta.url), "utf8");
  const football = ["drawResultCard", "drawRevealCard", "revealCardRows", "drawBoardCard", "drawPodiumCard", "drawWeekCard"].map((n) => [n, sourceOf(n)]);
  const darts = ["drawDartsTableCard", "drawDartsPodiumCard", "drawDartsMatchCard", "drawDartsMyDayCard", "drawDartsChampionCard", "dartsShareMatch"].map((n) => [n, sourceIn(DARTS, n)]);
  for (const [n, src] of [...football, ...darts]) {
    assert.doesNotMatch(src, /\(you\)/, `${n}: no '(you)'`);
    assert.doesNotMatch(src, /CARD\.you|PODIUM_CARD_STYLE\.you|youInk|row\.you \?|step\.you \?|=== me \?|=== uid\(\) \?/, `${n}: no own-name colour or row`);
  }
  assert.doesNotMatch(sourceOf("revealCardRows"), /b\.you - a\.you/, "nobody first on the picks card");
  assert.match(sourceIn(DARTS, "dartsShareMatch"), /\.sort\(\(a, b\) => String\(a\.nick\)\.localeCompare/);
  assert.match(sourceIn(DARTS, "drawDartsTableCard"), /leader \? DCARD\.goldWash :/, "the darts leader's gold row");
  assert.match(sourceOf("drawBoardCard"), /BOARD_GOLD/, "football's gold leader row");
  assert.match(sourceOf("drawWeekCard"), /\$\{model\.who\}'s week/, "the personal card names its player");
  assert.match(sourceIn(DARTS, "drawDartsMyDayCard"), /\$\{nick\}'s/);
  // In-app: still "(you)" on the darts table, and football's sr-only "(you)".
  assert.match(sourceIn(DARTS, "tableRows"), /\(you\)/);
});

test("1.12.1 · 7 — share cards with short tables: rows grow to 140px, then the card gets shorter (never below square) and what's left is split above and below; a table that fills the frame is as before", async () => {
  const { load } = await import("./harness.mjs");
  const made = [];
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === "measureText" ? (s) => ({ width: String(s).length * 12 }) : k === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const document = { createElement: () => { const c = { width: 0, height: 0, getContext: () => ctx }; made.push(c); return c; } };
  const b = load(["CARD_W", "CARD_PAD", "CARD_W_PX", "CARD_H_PX", "CARD_H_45", "CARD_H_SQUARE", "CARD", "CARD_TYPE_FLOOR", "CARD_GAP", "TEAM_MARKERS", "TEAM_CODES",
    "cardFont", "fitText", "ellipsise", "drawFitted", "roundedRect", "cardCanvas", "teamInitials", "teamCode", "drawCardCrest", "roundTag",
    "RESULT_CARD", "RESULT_45", "BADGE_STYLE", "drawCardBadge", "drawSlimFooter", "drawCardSlimHead", "resultCardLayout", "shortCardHeight", "finalScore",
    "drawResultCard", "CARD_PICKS_WASH", "drawRevealCard", "BOARD_GOLD", "drawBoardCard"], { document, inviteLinkFor: (c) => `https://x/?league=${c}` });
  const names = (n) => Array.from({ length: n }, (_, i) => `Mate ${i + 1}`);
  const board = (n) => { b.drawBoardCard({ league: { name: "L", code: "AAAAAA" }, kind: "season", tag: "SEASON", sub: "SEASON", rows: names(n).map((nick, i) => ({ pos: String(i + 1), nick, leader: !i, mv: 0, pts: 100 - i })) }); return made.at(-1).height; };
  const result = (n) => { b.drawResultCard({ league: { name: "L", code: "AAAAAA" }, fixture: { player1: "Arsenal", player2: "Chelsea", matchday: 1, result: [1, 0] }, model: { rows: names(n).map((nick) => ({ nick, p1: 1, p2: 0, pts: 5, exact: true })), summary: "" } }); return made.at(-1).height; };
  const picks = (n) => { const rows = names(n).map((nick) => ({ nick, p1: 1, p2: 0 })); b.drawRevealCard({ league: { name: "L", code: "AAAAAA", weekLabel: "Matchweek 1" }, fixture: { id: "f", player1: "Arsenal", player2: "Chelsea", total: n, rows } }, rows); return made.at(-1).height; };
  // A short table: a shorter card, down to square, never an empty band.
  assert.equal(board(3), 1080);
  assert.equal(picks(3), 1080);
  assert.equal(result(3), 1086);   // 4:5 → as tall as three 180px rows need
  assert.ok(board(6) < 1920 && board(6) > 1080);
  // A table that fills the frame: exactly as before (1920; the result card 4:5).
  for (const n of [12, 20]) { assert.equal(board(n), 1920); assert.equal(picks(n), 1920); }
  assert.equal(result(7), 1350);
  assert.equal(result(20), 1350);
  const DARTS = readFileSync(new URL("../darts.js", import.meta.url), "utf8");
  assert.match(DARTS, /const H = fullRow < ROW \? DCARD_H : Math\.max\(1080, Math\.min\(DCARD_H,/, "the darts table card");
  assert.match(DARTS, /const H = fullRow < ROW \? DCARD_H_45 : Math\.max\(1080, Math\.min\(DCARD_H_45,/, "the darts match card");
});

test("1.12.1 · build 69 · A — the League footer is the card's last row, outside the rows' scroller (football and darts); the rows scroll inside the card, which takes what the page leaves", async () => {
  for (const n of [3, 11, 20]) {
    const s = await footballWorld({ owner: "m1", members: Math.min(n, 6) });
    const d = await bootDevice(s, { storage: DEVICE });
    await d.tap('.bottom-nav button[data-view="league"]');
    await d.settle();
    const card = d.doc.querySelector(".board-d");
    assert.equal(card.lastElementChild.className, "invite-row-d", `${n}: the card's last row`);
    assert.equal(card.querySelector(".board-body .invite-row-d"), null, `${n}: not in the scroller`);
    d.close();
  }
  const css = CSS.slice(CSS.indexOf("v1.12.1 build 69 (Adam, 9 Dec)"));
  assert.match(css, /\.board-d > \.invite-row-d \{ flex: none;/);
  assert.match(css, /\.dk-league \.dk-tbody \{ flex: 1 1 auto; min-height: 0; overflow-y: auto;/);
  assert.match(css, /\.dk-league \.dk-board > \.invite-row-d \{ flex: none;/);
  const DARTS = readFileSync(new URL("../darts.js", import.meta.url), "utf8");
  assert.match(DARTS, /<div class="dk-page dk-league">/);
  assert.match(DARTS, /<div class="dk-tbody">\$\{body\}<\/div>\s*<div class="invite-row-d">/);
});

test("1.12.1 · build 70 — no table notes under rows that show (football '–' week, darts Day N and Tournament 0s); the League footer sits ~8pt above the tab bar, ~7pt under its pills; the pills unchanged", async () => {
  const APPJS = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  const DARTS = readFileSync(new URL("../darts.js", import.meta.url), "utf8");
  assert.doesNotMatch(APPJS, /Table starts at the first full time|tr-pending/);
  assert.doesNotMatch(DARTS, /starts at 0 for everyone|Everyone starts at 0/);
  assert.match(DARTS, /The first podium appears when the first day settles/, "Podiums, with no rows at all, keeps its line");
  const css = CSS.slice(CSS.indexOf("v1.12.1 build 70 (Adam, 9 Dec)"));
  assert.match(css, /main:has\(\.league-d\) \{ padding-bottom: calc\(var\(--nav-total-height\) \+ 8px\); \}/);
  assert.match(css, /\.dk-page\.dk-league \{ padding-bottom: 0; \}/);
  assert.match(css, /\.dk-league \.dk-board > \.invite-row-d \{ padding-bottom: 6px; \}/);
  assert.doesNotMatch(css, /foot-pill|invite-pill-d \{/, "the pills' own size and spacing untouched");
  // Build 69 · A still holds: the footer is the card's last row, outside the scroller.
  const s = await footballWorld({ owner: "m1", members: 6 });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  assert.equal(d.doc.querySelector(".board-d").lastElementChild.className, "invite-row-d");
  d.close();
});
