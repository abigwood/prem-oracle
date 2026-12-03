// v1.10 P2 — Adam's latest prototype (boards 07 Picks → Midweek round, and
// 11 League mid-weekend). Booted against the real worker unless a test only
// reads source or CSS.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sourceOf } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";
import { slotIdForKickoff } from "../worker/src/rounds.js";
import { slotName } from "../worker/src/reveal.js";
import { planRevealSlots } from "../worker/src/worker.js";

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (f, result) => ({ ...f, status: "complete", result });
const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const NICKS = ["Taff", "Biggers", "Kav", "Duey", "Eddie McKie", "Hoops", "Sully", "Rich", "Benaud", "Big Jim", "Mo", "Gaz", "Spence", "Deano", "Wardy"];
const slate = (period, list) => JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: period, fixtureIds: list.map((f) => f.id), setBy: "m1",
  lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: list.map((f) => f.id), mode: "custom" }] });
const DEVICE = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" };

/**
 * League AAAAAA (15 players): Matchweek 22 settled over two games, the later
 * one 2-1; Matchweek 23 still to come (or under way: `live`). `myLast` is my
 * pick on 22's last game (null: no pick).
 */
async function server({ myLast = [2, 1], live = false, members = 15, next = true } = {}) {
  const md22 = [done(fx("PL", 22, 1, at(-50)), [0, 0]), done(fx("PL", 22, 2, at(-48)), [2, 1])];
  const md23 = [1, 2, 3].map((n) => fx("PL", 23, n, at(20 + n)));
  if (live) {
    md23[0] = done({ ...md23[0], startAt: at(-3) }, [1, 0]);
    md23[1] = { ...md23[1], startAt: new Date(Math.floor((Date.now() - 2 * 60e3) / 60e3) * 60e3).toISOString(), status: "in_play" };
  }
  const people = NICKS.slice(0, members).map((nick, i) => ({ uid: i === 0 ? "me" : `m${i}`, nick, since: 1 }));
  const s = world({ fixtures: [...md22, ...md23], cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people }] });
  await s.refresh();
  const l = JSON.parse(s.kv.store.get("league:AAAAAA"));
  s.kv.store.set("league:AAAAAA", JSON.stringify({ ...l, name: "Sports Media Prem", owner: "m1" }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  s.kv.store.set("custom_slate:AAAAAA:22", slate("22", md22));
  if (next) {
    s.kv.store.set("custom_slate:AAAAAA:23", slate("23", md23));
    for (const f of md23) await s.kv.put(`slatefx:${f.id}:AAAAAA`, JSON.stringify({ period: "23" }), { metadata: { period: "23" } });
  }
  // Matchweek 22: Biggers 7 (two exact... 5 + 2), me as chosen; the rest 0.
  const ts = (f) => Date.parse(f.startAt) - HOUR;
  s.kv.store.set(`picks:${md22[0].id}`, JSON.stringify({ m1: { p1: 1, p2: 1, ts: ts(md22[0]) }, me: { p1: 3, p2: 0, ts: ts(md22[0]) } }));
  s.kv.store.set(`picks:${md22[1].id}`, JSON.stringify({ m1: { p1: 2, p2: 1, ts: ts(md22[1]) }, ...(myLast ? { me: { p1: myLast[0], p2: myLast[1], ts: ts(md22[1]) } } : {}) }));
  // Matchweek 23: everyone has picked everything (no "Pick N more").
  for (const f of md23) s.kv.store.set(`picks:${f.id}`, JSON.stringify(Object.fromEntries(people.map((p, k) => [p.uid, { p1: k % 3, p2: 1, ts: Date.parse(f.startAt) - 2 * HOUR }]))));
  s.md22 = md22; s.md23 = md23;
  return s;
}
const bar = (d) => d.doc.querySelector("[data-week-bar]");
const text = (el) => el.textContent.replace(/\s+/g, " ").trim();

// --- 2 · the your-week bar ---------------------------------------------------------------

for (const [label, myLast, badge, tier, you] of [
  ["exact (5)", [2, 1], "🎯 +5", 5, "you 2-1"],
  ["right goal difference (2)", [3, 2], "+2", 2, "you 3-2"],
  ["right result (1)", [3, 0], "+1", 1, "you 3-0"],
  ["wrong (0)", [0, 1], "0", 0, "you 0-1"],
  ["no pick", null, "0", 0, "no pick"],
]) {
  // Build 41: between rounds (the next not yet set) the bar is ONE line — the
  // place, the latest result, the season place. No "N pts · behind …" line (11).
  test(`P2 · the your-week bar, settled: the latest result in our badges — ${label}`, async () => {
    const s = await server({ myLast, next: false });
    const d = await bootDevice(s, { storage: DEVICE });
    await d.tap('.bottom-nav button[data-view="league"]');
    await d.settle(); await sleep(20); await d.settle();
    const b = bar(d);
    assert.ok(b, "the bar");
    const res = b.querySelector(".wb-res");
    // (MUN) 2-1 (BRE): two small team circles around the score.
    const crests = [...res.querySelectorAll(".wb-teams .crest-d")];
    assert.equal(crests.length, 2);
    assert.ok(crests.every((c) => c.getAttribute("style") === "--crest:20px"), "small circles");
    assert.deepEqual(crests.map((c) => c.getAttribute("aria-label")), [s.md22[1].player1, s.md22[1].player2]);
    assert.equal(res.querySelector(".wb-score").textContent, "2-1");
    assert.equal(text(res.querySelector(".wb-you")), `· ${you}`);
    const pill = res.querySelector(".pts-badge");
    assert.equal(pill.textContent, badge, "pointsBadge's own text");
    assert.ok(pill.classList.contains(`pts-${tier}`), `pts-${tier}`);
    assert.equal(b.querySelector(".wb-line"), null, "no points-and-gap line");
    assert.ok(b.classList.contains("is-one"));
    assert.match(b.querySelector(".wb-place").textContent, /^=?\d+(st|nd|rd|th)$/);
    assert.ok(b.querySelector(".wb-season .wb-season-place"), "the season place, on the same line");
    assert.equal(d.doc.querySelector(".hero-season"), null);
    assert.equal(d.doc.querySelector(".hero-d"), null);
    d.close();
  });
}

test("P2 · the bar: '=2nd', 'top of the week', 'joint top with …' and the place a tie shares", async () => {
  const s = await server({ myLast: [2, 1], next: false });
  // Me 5 + 2 = 7, level with Biggers.
  s.kv.store.set(`picks:${s.md22[0].id}`, JSON.stringify({ m1: { p1: 1, p2: 1, ts: Date.parse(s.md22[0].startAt) - HOUR }, me: { p1: 2, p2: 2, ts: Date.parse(s.md22[0].startAt) - HOUR } }));
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle(); await sleep(20); await d.settle();
  assert.equal(bar(d).querySelector(".wb-place").textContent, "=1st");
  assert.equal(bar(d).querySelector(".wb-line"), null, "build 41 · 11: no 'joint top with …' line");
  d.close();
  const s2 = await server({ myLast: [2, 1], next: false });
  s2.kv.store.set(`picks:${s2.md22[1].id}`, JSON.stringify({ me: { p1: 2, p2: 1, ts: Date.parse(s2.md22[1].startAt) - HOUR } }));
  s2.kv.store.set(`picks:${s2.md22[0].id}`, JSON.stringify({}));
  const d2 = await bootDevice(s2, { storage: DEVICE });
  await d2.tap('.bottom-nav button[data-view="league"]');
  await d2.settle(); await sleep(20); await d2.settle();
  assert.equal(bar(d2).querySelector(".wb-place").textContent, "1st");

  d2.close();
});

// --- 2/3 · as it stands, and "See mates' picks ›" ------------------------------------------

test("P2 · as it stands: the bar speaks for the round in play; 'See mates' picks ›' opens that kick-off's reveal", async () => {
  const s = await server({ live: true });
  const kick = Date.parse(s.md23[1].startAt);
  await s.call(() => planRevealSlots(s.env, kick - 20 * 60e3));
  await s.call(() => s.ns.instance(slotName(kick)).alarm());
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle(); await sleep(20); await d.settle();
  const b = bar(d);
  assert.ok(b.classList.contains("is-live"));
  // Matchweek 23's own full time (1-0), not last week's.
  assert.equal(b.querySelector(".wb-score").textContent, "1-0");
  const btn = d.doc.querySelector("[data-see-mates]");
  assert.ok(btn, "the button");
  assert.equal(text(btn), "See mates' picks ›");
  assert.equal(Number(btn.dataset.seeMates), kick, "the latest kick-off");
  // It follows the bar, before the table.
  assert.ok(b.compareDocumentPosition(btn) & d.win.Node.DOCUMENT_POSITION_FOLLOWING);
  await d.tap("[data-see-mates]");
  await d.settle(); await sleep(50); await d.settle();
  // The reveal for that kick-off: one league, so straight to the game's picks.
  const screen = text(d.doc.querySelector("#app"));
  assert.match(screen, /Sports Media Prem · Matchweek 23/);
  assert.match(screen, /Picks locked at \d\d:\d\d/);
  assert.match(screen, /Taff YOU/);
  d.close();
});

test("P2 · no 'See mates' picks ›' before the round kicks off", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  assert.equal(d.doc.querySelector("[data-see-mates]"), null);
  d.close();
});

test("P2 · the bar and the button: one height (~56px), one corner radius", () => {
  const rule = (sel) => new RegExp(`${sel.replace(/[.]/g, "\\.")} \\{[^}]*\\}`).exec(CSS)?.[0] || "";
  const barRule = rule(".week-bar-d");
  const btnRule = rule(".cta-d.mates-cta-d");
  assert.match(barRule, /min-height: 3\.5rem/);
  assert.match(btnRule, /min-height: 3\.5rem/);
  assert.match(barRule, /border-radius: 14px/);
  assert.match(btnRule, /border-radius: 14px/);
});

// --- 4/5 · the table ---------------------------------------------------------------------

test("P2 · 'Updated at full time' sits in the table's header row, left of PTS; the old note under the table is gone", async () => {
  const s = await server({ live: true });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle(); await sleep(20); await d.settle();
  const head = d.doc.querySelector(".tr-headings");
  assert.equal(head.querySelector(".tr-updated").textContent, "Updated at full time");
  const spans = [...head.children];
  assert.ok(spans.indexOf(head.querySelector(".tr-head-label")) < spans.indexOf(head.querySelector(".tr-pts")), "left of PTS");
  assert.equal(head.querySelector(".tr-pts").textContent, "PTS");
  assert.ok(![...d.doc.querySelectorAll(".board-note")].some((n) => /Updated at full time/.test(n.textContent)), "no separate note");
  // Season says it too.
  await d.tap('[data-board="season"]');
  assert.equal(d.doc.querySelector(".tr-headings .tr-updated").textContent, "Updated at full time");
  d.close();
  // An empty week keeps E's line, and no "Updated" label (nothing has updated yet).
  const e = await bootDevice(await server(), { storage: DEVICE });
  await e.tap('.bottom-nav button[data-view="league"]');
  await e.settle(); await sleep(20); await e.settle();
  assert.equal(e.doc.querySelector(".tr-headings .tr-updated"), null);
  assert.equal(e.doc.querySelector(".board-note.tr-pending").textContent, "Table starts at the first full time.");
  e.close();
  assert.doesNotMatch(sourceOf("leagueSliceD"), /<p class="board-note">Updated at full time\.<\/p>/);
});

test("P2 · the table card takes the rest: invite and create scroll with the rows, inside the table's own scroller", async () => {
  const s = await server({ live: true });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  const body = d.doc.querySelector(".board-body");
  assert.ok(body.querySelector(".tr-list"));
  assert.ok(body.querySelector(".invite-row-d"), "invite row inside the scroller");
  // Build 41 · 9: ONE row after the last player — Invite · CODE · Share link › · ＋ New league.
  const row = body.querySelector(".invite-row-d");
  assert.deepEqual([...row.children].map((el) => el.textContent.trim()), ["Invite · AAAAAA", "Share link ›", "＋ New league"]);
  assert.ok(row.querySelector("[data-share-league]") && row.querySelector("[data-create-own]"));
  assert.equal(body.lastElementChild, row, "after the last player");
  assert.equal(body.querySelector(".create-row-d"), null);
  assert.equal(body.querySelectorAll(".tr-d").length, 15);
  d.close();
  assert.match(CSS, /\.board-d \{ display: flex; flex: 1 1 auto;/);
  assert.match(CSS, /\.board-body \{ display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0; overflow-y: auto; \}/);
});

// --- 1 · My Picks: one card for every round ----------------------------------------------

test("P2 · midweek and weekend cards are the one renderer: same parts, 44px circles (build 44 · 25), 'Locks next' on the first", async () => {
  const day = 86400e3;
  let t = Date.now() + day;
  while (new Date(t).getUTCDay() !== 2) t += day;
  const tue = new Date(t).toISOString().slice(0, 10);
  const sat = new Date(Date.parse(`${tue}T12:00:00Z`) + 4 * day).toISOString().slice(0, 10);
  const nextTue = new Date(Date.parse(`${tue}T12:00:00Z`) + 7 * day).toISOString().slice(0, 10);
  const weekend = [fx("PL", 14, 1, `${sat}T12:30:00Z`), fx("ELC", 19, 1, `${sat}T15:00:00Z`), fx("PL", 14, 2, `${sat}T17:30:00Z`)];
  const midweek = [fx("PL", 15, 1, `${nextTue}T19:45:00Z`), fx("PL", 15, 2, `${nextTue}T20:00:00Z`)];
  const s = world({ fixtures: [...weekend, ...midweek], cutoff: `${tue}T00:00:00Z`, leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "me", nick: "Taff" }, { uid: "m1", nick: "Biggers" }] }] });
  await s.refresh();
  await s.loop(Date.now());
  for (const list of [weekend, midweek]) {
    const r = await s.post("/league/slate", { uid: "me", code: "MIXAAA", period: slotIdForKickoff(Date.parse(list[0].startAt)), mode: "custom", fixtureIds: list.map((f) => f.id) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["MIXAAA"], recovery: "a-b-c" }));
  const d = await bootDevice(s, { storage: { ...DEVICE, prem_oracle_leagues: '["MIXAAA"]', prem_oracle_active_league: "MIXAAA" } });
  const shape = (card) => ({
    classes: [...card.classList].filter((c) => !["is-needed", "is-open"].includes(c)).sort().join(" "),
    // Build 41 · 1: the face, the label slot, the when column, 38px circles and
    // the fixed score group — and no mates pill or weather on the list card.
    parts: ["pk-face", "pk-label", "pk-head", "pk-row", "pk-when", "pick-row-date", "pick-row-time", "pk-teams", "pk-score", "pk-boxes"].map((c) => !!card.querySelector(`.${c}`)),
    crests: [...card.querySelectorAll(".pk-teams .crest-d")].map((c) => c.getAttribute("style")),
    noMates: !card.querySelector(".pk-mates, [data-whos-in]"),
  });
  const cards = () => [...d.doc.querySelectorAll(".pk-card")];
  const weekendCards = cards().map(shape);
  const weekendFirst = cards()[0].querySelector(".pk-label").textContent;
  await d.tap(".round-switch-tab:not(.is-on)");
  const midweekCards = cards().map(shape);
  const midweekFirst = cards()[0].querySelector(".pk-label").textContent;
  assert.equal(weekendCards.length, 3);
  assert.equal(midweekCards.length, 2);
  for (const c of [...weekendCards, ...midweekCards]) {
    assert.deepEqual(c, weekendCards[0], "every card, both rounds: the same shape");
    assert.deepEqual(c.crests, ["--crest:44px", "--crest:44px"]);
    assert.ok(c.noMates);
  }
  assert.equal(weekendFirst, "Locks next");
  assert.equal(midweekFirst, "Locks next");
  d.close();
  // In code: My Picks draws every card, whatever the round, with pickCardD.
  assert.match(sourceOf("picksSliceD"), /slots\.map\(\(slot\) => pickCardD\(slot, \{ state, first, code: activeLeague \}\)\)/);
  const APP_SRC = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.equal((APP_SRC.match(/"pk-card"/g) || []).length, 1, "the pk-card class is made in one place");
  assert.match(sourceOf("pickCardD"), /"pk-card"/, "…and that place is pickCardD");
  // …and in CSS: a short round keeps the six-card height instead of stretching.
  assert.match(CSS, /\.pk-list:not\(\.has-detail\) \.pk-card:not\(\.is-open\) \{ flex: none; height: max\(5\.6rem, calc\(\(100cqh - 25px\) \/ 6\)\); \}/);
});
