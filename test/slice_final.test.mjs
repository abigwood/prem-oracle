// v1.10 final fixes — softer movement arrows, the admin's saved-draft deadline
// line, and filled boxes for saved picks on My Picks. Booted against the real
// worker where behaviour is involved; CSS read where the fix is a style.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (f, result) => ({ ...f, status: "complete", result });
const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const ukDayTime = (ms) => {
  const part = (o) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", ...o }).format(new Date(ms));
  return `${part({ weekday: "short" })} ${part({ hour: "2-digit", minute: "2-digit" })}`;
};
const published = (period, list) => JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: period, fixtureIds: list.map((f) => f.id), setBy: "me",
  lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: list.map((f) => f.id), mode: "custom" }] });
const ADMIN = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" };

/** The admin's league: Matchweek 22 played, Matchweek 23 (6 games, ~40h out) not yet published. */
async function adminServer() {
  const md22 = [1, 2, 3, 4].map((n) => done(fx("PL", 22, n, at(-100 + n)), [1, 0]));
  const md23 = Array.from({ length: 6 }, (_, i) => fx("PL", 23, i + 1, at(40 + i * 2)));
  const s = world({ fixtures: [...md22, ...md23], cutoff: null,
    leagues: [{ code: "AAAAAA", competitions: ["PL"], members: [{ uid: "me", nick: "Taff", since: 1 }, { uid: "m1", nick: "Kav", since: 2 }],
      rule: { method: "manual", competitionScope: "PL", count: 6 } }] });
  await s.refresh();
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  s.kv.store.set("custom_slate:AAAAAA:22", published("22", md22));
  s.md23 = md23;
  return s;
}
// v1.12.1 build 69 · B: the League's deadline is the status bar's subline ("Admin · before <deadline>");
// the old "Not picked by …? We'll pick a random N / publish your saved draft" line is gone.
const deadlineLine = (d) => d.doc.querySelector(".lsb.lsb-set .lsb-sub").textContent;

// --- 2 · the admin's deadline line --------------------------------------------------------

test("final · admin with a saved, unpublished draft: 'Not published by <deadline>? We'll publish your saved draft.' — and the fallback does publish it", async () => {
  const s = await adminServer();
  const draftIds = s.md23.slice(1, 4).map((f) => f.id);
  const saved = await s.post("/league/slate", { uid: "me", code: "AAAAAA", period: "23", action: "draft", mode: "custom", fixtureIds: draftIds });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const d = await bootDevice(s, { storage: ADMIN });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle(); await sleep(20); await d.settle();
  const deadline = Date.parse(s.md23[0].startAt) - 24 * HOUR;
  assert.equal(deadlineLine(d), `Admin · before ${ukDayTime(deadline)}`);
  d.close();
  // What the line promises is what happens: the draft goes out, not the dice.
  await s.loop(deadline + 60e3);
  const slate = JSON.parse(s.kv.store.get("custom_slate:AAAAAA:23"));
  assert.equal(slate.status, "published");
  assert.deepEqual(slate.fixtureIds, draftIds);
  assert.notEqual(slate.autoPicked, true);
});

test("final · no draft (or a dead one): the random-N line, as before", async () => {
  const s = await adminServer();
  const d = await bootDevice(s, { storage: ADMIN });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  const deadline = Date.parse(s.md23[0].startAt) - 24 * HOUR;
  assert.equal(deadlineLine(d), `Admin · before ${ukDayTime(deadline)}`);
  d.close();
  // The pure rule: an empty draft, or one whose games have all left the pool, is not "your saved draft".
  const b = load(["adminSavedDraft"], { cachedRoundState: () => null });
  const pool = [{ id: "a" }, { id: "b" }];
  const st = (draft) => ({ code: "X", currentPeriod: "23", currentDraft: draft });
  assert.equal(b.adminSavedDraft(st(null), "23", pool), null);
  assert.equal(b.adminSavedDraft(st({ status: "draft", period: "23", fixtureIds: [] }), "23", pool), null);
  assert.equal(b.adminSavedDraft(st({ status: "draft", period: "23", fixtureIds: ["gone"] }), "23", pool), null);
  assert.equal(b.adminSavedDraft(st({ status: "draft", period: "22", fixtureIds: ["a"] }), "23", pool), null, "another round's draft");
  assert.equal(b.adminSavedDraft(st({ status: "draft", period: "23", fixtureIds: ["a", "gone"] }), "23", pool).liveCount, 1);
});

// --- 1 · softer movement arrows ------------------------------------------------------------

test("final · movement arrows are softer (opacity .55, 11px, weight 800) and keep their colours and spoken words", () => {
  const rule = /\.mv-d\.mv-up, \.mv-d\.mv-down, \.mv-d\.mv-same \{ ([^}]*) \}/.exec(CSS);
  assert.ok(rule, "one rule for every arrow");
  assert.match(rule[1], /font-size: \.6875rem/);   // 11px
  assert.match(rule[1], /font-weight: 800/);
  assert.match(rule[1], /opacity: \.55/);
  // Defined after the base .mv-d rule, so it wins.
  assert.ok(CSS.indexOf(rule[0]) > CSS.indexOf(".mv-d { display: inline-block;"));
  // Colours unchanged.
  assert.match(CSS, /\.mv-up \{ color: #0B8A4B; \}/);
  assert.match(CSS, /\.mv-down \{ color: #B3261E; \}/);
  assert.match(CSS, /\.mv-same \{ color: #8A93A3; \}/);
  // The words, unchanged: every table (week, season, cabinet) draws them through movementD.
  const b = load(["movementD"]);
  assert.match(b.movementD(6), /class="mv-d mv-up" aria-label="up 6 places">▲6</);
  assert.match(b.movementD(-1), /class="mv-d mv-down" aria-label="down 1 place">▼1</);
  assert.match(b.movementD(0), /class="mv-d mv-same" aria-label="no change">–</);
});

test("final · every 1.10 league table's arrows come from movementD (so the softer style reaches them all)", async () => {
  const s = await adminServer();
  const d = await bootDevice(s, { storage: ADMIN });
  await d.tap('.bottom-nav button[data-view="league"]');
  for (const board of ["week", "season", "cabinet"]) {
    await d.tap(`[data-board="${board}"]`);
    await d.settle();
    const marks = [...d.doc.querySelectorAll(".tr-mv > *, .cab-d .mv-d")];
    for (const m of marks) assert.ok(m.classList.contains("mv-d"), `${board}: ${m.outerHTML}`);
  }
  d.close();
});

// --- 3 · filled boxes for saved picks -------------------------------------------------------

test("final · My Picks: a saved pick is a filled box (#420A42, white digits); an unpicked game stays dashed", async () => {
  const s = await adminServer();
  s.kv.store.set("custom_slate:AAAAAA:23", published("23", s.md23));
  s.kv.store.set(`picks:${s.md23[0].id}`, JSON.stringify({ me: { p1: 2, p2: 0, ts: Date.now() - HOUR } }));
  const d = await bootDevice(s, { storage: ADMIN });
  await d.settle();
  const boxes = (id) => [...d.doc.querySelectorAll(`[data-pick-row="${id}"] .pk-box`)];
  const picked = boxes(s.md23[0].id);
  assert.deepEqual(picked.map((b) => [b.textContent, b.classList.contains("is-empty")]), [["2", false], ["0", false]]);
  const open = boxes(s.md23[1].id);
  assert.deepEqual(open.map((b) => [b.textContent, b.classList.contains("is-empty")]), [["–", true], ["–", true]]);
  d.close();
  const filled = /\.pk-box:not\(\.is-empty\) \{ ([^}]*) \}/.exec(CSS);
  assert.ok(filled);
  assert.match(filled[1], /background: #420A42/);
  assert.match(filled[1], /color: #fff/);
  assert.ok(CSS.indexOf(filled[0]) > CSS.indexOf(".pk-box {"), "after the base rule, so it wins");
  assert.match(CSS, /\.pk-box\.is-empty \{ border-style: dashed;/);
});
