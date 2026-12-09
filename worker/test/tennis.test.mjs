// v1.12 tennis, Phase 1: the ESPN normaliser, the pure day rules, the ingest
// and the flag. Fixture: AO 2026 (event 154-2026), trimmed from the Phase 0
// trial's raw scoreboard — public match data.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normaliseScoreboard, normaliseStatus, countryFromFlag, dayIndex } from "../src/tennis/normalise.js";
import { dayLock, advanceLocks, picksForDay, autoPick, rankMatches, cutOff, orderOfPlayKnown, applyWalkovers, validatePick, setWinner, setsWon, score } from "../src/tennis/logic.js";
import { SLAMS, espnEventId, pollPhase, dueSlams, localDate, tournamentDate, dayNumber, DEFAULT_DAY_ROLLOVER_HOUR, currentOrNextSlam } from "../src/tennis/slams.js";
import { pollSlam, tennisTick, tennisEnabled, tennisRead, snapshotKey, daysKey, locksKey, TENNIS_CRON } from "../src/tennis/ingest.js";
import worker from "../src/worker.js";
import { kvShim } from "./notify_harness.mjs";

const RAW = readFileSync(new URL("./fixtures/tennis/ao2026_espn_trimmed.json", import.meta.url), "utf8");
const FEED = JSON.parse(RAW);
const AO = normaliseScoreboard(FEED, "ao", 2026);
const SHOW = SLAMS.ao.showCourts;
const HOUR = 3_600_000;
const day = (n, list = AO.matches) => list.filter((m) => m.day === n);
const find = (a, b) => AO.matches.find((m) => [m.p1?.name, m.p2?.name].join("|").includes(a) && [m.p1?.name, m.p2?.name].join("|").includes(b));
// The matches as they stood before the day began: what autoPick actually sees.
const preDay = (list) => list.map((m) => ({ ...m, status: "scheduled", sets: [], winner: null }));

// ── normaliser ────────────────────────────────────────────────────────────

test("normalise: main-draw singles only — 127 men's + 127 women's; qualifying, doubles and mixed dropped", () => {
  assert.equal(AO.eventId, "154-2026");
  assert.equal(AO.matches.length, 254);
  assert.equal(AO.matches.filter((m) => m.draw === "M").length, 127);
  assert.equal(AO.matches.filter((m) => m.draw === "W").length, 127);
  assert.ok(AO.matches.every((m) => m.round >= 1 && m.round <= 7));
  // The fixture carries qualifying, doubles and mixed samples; none survive.
  const all = FEED.events[0].groupings.flatMap((g) => g.competitions).length;
  assert.ok(all > 254);
});

test("normalise: bestOf comes from the draw (M=5, W=3), never format.regulation", () => {
  // The /atp/ endpoint says periods: 5 on every match, women's included.
  const women = FEED.events[0].groupings.find((g) => g.grouping.slug === "womens-singles").competitions;
  assert.ok(women.some((c) => c.format?.regulation?.periods === 5));
  assert.ok(AO.matches.filter((m) => m.draw === "M").every((m) => m.bestOf === 5));
  assert.ok(AO.matches.filter((m) => m.draw === "W").every((m) => m.bestOf === 3));
});

test("normalise: players, countries from the flag URL, seeds from curatedRank or null", () => {
  const f = find("Djokovic", "Alcaraz");
  assert.equal(f.round, 7);
  const alcaraz = f.p1.name.includes("Alcaraz") ? f.p1 : f.p2;
  const djokovic = f.p1.name.includes("Djokovic") ? f.p1 : f.p2;
  assert.deepEqual([alcaraz.seed, alcaraz.country], [1, "ESP"]);
  // ESPN's flag file for Serbia is "ser" — the feed's own code, not always the IOC one (SRB).
  assert.deepEqual([djokovic.seed, djokovic.country], [4, "SER"]);
  assert.equal(countryFromFlag("https://a.espncdn.com/i/teamlogos/countries/500/chi.png"), "CHI");
  assert.equal(countryFromFlag(""), null);
  const unseeded = AO.matches.flatMap((m) => [m.p1, m.p2]).filter((p) => p.seed === null);
  assert.ok(unseeded.length > 100);
  const seeds = (d) => new Set(AO.matches.filter((m) => m.draw === d).flatMap((m) => [m.p1.seed, m.p2.seed]).filter(Boolean));
  assert.equal(seeds("M").size, 32);
  assert.equal(seeds("W").size, 31); // Phase 0: one women's seed is missing from the feed
});

test("normalise: statuses, winners and p1 = competitor order 1", () => {
  const n = (s) => AO.matches.filter((m) => m.status === s).length;
  assert.deepEqual([n("final"), n("retired"), n("walkover"), n("scheduled"), n("live")], [244, 8, 2, 0, 0]);
  assert.ok(AO.matches.every((m) => m.winner === 1 || m.winner === 2));
  const wo = find("Djokovic", "Mensik");
  assert.equal(wo.status, "walkover");
  assert.deepEqual(wo.sets, []);
  assert.equal(wo.court, null);
  assert.equal((wo.winner === 1 ? wo.p1 : wo.p2).name, "Novak Djokovic");
  assert.equal(normaliseStatus({ type: { name: "STATUS_IN_PROGRESS", state: "in" } }), "live");
  assert.equal(normaliseStatus({ type: { name: "STATUS_SCHEDULED", state: "pre" } }), "scheduled");
  assert.equal(normaliseStatus({ type: { name: "STATUS_POSTPONED", state: "pre" } }), "scheduled");
  assert.equal(normaliseStatus({ type: { name: "STATUS_WITHDRAWN", state: "post" } }), "walkover");
  assert.equal(normaliseStatus({ type: { name: "STATUS_ODD", state: "post" } }, [{ linescores: [{ value: 6 }] }]), "final");
  assert.equal(normaliseStatus({ type: { name: "STATUS_ODD", state: "post" } }, [{}]), "walkover");
});

test("normalise: sets with tie-breaks, including the deciding-set 10-pointer", () => {
  const m = find("Jacquemot", "Kostyuk");
  const jac = m.p1.name.includes("Jacquemot") ? "a" : "b";
  const other = jac === "a" ? "b" : "a";
  const tb = (s, side) => s[side === "a" ? "tbA" : "tbB"];
  // Jacquemot 6-7 (4-7) 7-6 (7-4) 7-6 (10-7)
  assert.deepEqual(m.sets.map((s) => [s[jac], s[other], tb(s, jac), tb(s, other)]), [[6, 7, 4, 7], [7, 6, 7, 4], [7, 6, 10, 7]]);
  assert.equal(m.sets.filter((s) => s.tbA === null).length, 0);
  assert.equal(find("Sinner", "Gaston").sets.every((s) => s.tbA === null && s.tbB === null), true);
});

test("normalise: tournamentDay is Melbourne-local; day 1 = 18 Jan, day 15 = 1 Feb; 15 days", () => {
  assert.equal(localDate(Date.parse("2026-01-18T00:10:00Z"), "Australia/Melbourne"), "2026-01-18");
  assert.equal(localDate(Date.parse("2026-01-17T12:59:00Z"), "Australia/Melbourne"), "2026-01-17");
  assert.equal(dayNumber("ao", 2026, "2026-01-18"), 1);
  const idx = dayIndex(AO.matches);
  assert.deepEqual(idx.map((d) => d.day), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.deepEqual(idx.map((d) => [d.M, d.W]), [[16, 16], [28, 28], [20, 20], [16, 16], [16, 16], [8, 8], [8, 8], [4, 4], [4, 4], [2, 2], [2, 2], [0, 2], [2, 0], [0, 1], [1, 0]]);
  assert.equal(idx[0].date, "2026-01-18");
  assert.equal(idx[14].date, "2026-02-01");
});

// ── (a) dayLock, (b) matches per day ─────────────────────────────────────

test("(a) dayLock = the earliest startUtc of the day's main-draw singles", () => {
  for (let n = 1; n <= 15; n++) {
    const ms = day(n);
    assert.equal(dayLock(ms), ms.map((m) => m.startUtc).sort()[0]);
  }
  assert.equal(dayLock([]), null);
  // Qualifying or doubles never set it.
  assert.equal(dayLock([{ draw: "M", round: 11, startUtc: "2026-01-01T00:00:00.000Z" }]), null);
});

test("(b) matches per day, by round: R1–R3 admin 6 · R16 all 8 · QF–F all", () => {
  const rules = Array.from({ length: 15 }, (_, i) => picksForDay(day(i + 1)));
  for (let n = 1; n <= 7; n++) assert.deepEqual(rules[n - 1], { mode: "admin", count: 6 }, `day ${n}`);
  assert.deepEqual(rules[7], { mode: "all", count: 8 });
  assert.deepEqual(rules[8], { mode: "all", count: 8 });
  assert.deepEqual(rules.slice(9).map((r) => [r.mode, r.count]), [["all", 4], ["all", 4], ["all", 2], ["all", 2], ["all", 1], ["all", 1]]);
  // By round, not day number: an R16 match on "day 3" still makes it an all day…
  const r4 = day(8).map((m) => ({ ...m, day: 3 }));
  assert.equal(picksForDay(r4).mode, "all");
  // …and a day mixing R3 and R4 stays an admin day, flagged.
  assert.deepEqual(picksForDay([...day(7).slice(0, 4), ...day(8).slice(0, 2)]), { mode: "admin", count: 6, mixed: true });
});

// ── (c) autoPick ──────────────────────────────────────────────────────────

// The Phase 0 table (REPORT.md §4), days 1–9: men's then women's, best first.
const PHASE0 = {
  1: [["Walton", "Alcaraz"], ["Diallo", "Zverev"], ["Brooksby", "Bublik"], ["Rakotomanga", "Sabalenka"], ["Paolini", "Sasnovich"], ["Sonmez", "Alexandrova"]],
  2: [["Djokovic", "Martinez"], ["de Minaur", "McDonald"], ["Auger-Aliassime", "Borges"], ["Swiatek", "Yuan"], ["Rakhimova", "Gauff"], ["Anisimova", "Waltert"]],
  3: [["Sinner", "Gaston"], ["Collignon", "Musetti"], ["Humbert", "Shelton"], ["Juvan", "Rybakina"], ["Keys", "Oliynykova"], ["Bencic", "Boulter"]],
  4: [["Hanfmann", "Alcaraz"], ["Muller", "Zverev"], ["de Minaur", "Medjedovic"], ["Zhuoxuan", "Sabalenka"], ["Danilovic", "Gauff"], ["Paolini", "Frech"]],
  5: [["Sinner", "Duckworth"], ["Djokovic", "Maestrelli"], ["Sonego", "Musetti"], ["Swiatek", "Bouzkova"], ["Anisimova", "Siniakova"], ["Gracheva", "Rybakina"]],
  6: [["Moutet", "Alcaraz"], ["Norrie", "Zverev"], ["de Minaur", "Tiafoe"], ["Potapova", "Sabalenka"], ["Baptiste", "Gauff"], ["Paolini", "Jovic"]],
  7: [["Sinner", "Spizzirri"], ["Djokovic", "Van De Zandschulp"], ["Machac", "Musetti"], ["Swiatek", "Kalinskaya"], ["Anisimova", "Stearns"], ["Valentova", "Rybakina"]],
  8: [["Paul", "Alcaraz"], ["Cerundolo", "Zverev"], ["de Minaur", "Bublik"], ["Mboko", "Sabalenka"], ["Muchova", "Gauff"], ["Andreeva", "Svitolina"]],
  9: [["Sinner", "Darderi"], ["Djokovic", "Mensik"], ["Fritz", "Musetti"], ["Swiatek", "Inglis"], ["Anisimova", "Xinyu"], ["Mertens", "Rybakina"]],
};
const hasBoth = (m, [a, b]) => { const s = `${m.p1.name}|${m.p2.name}`; return s.includes(a) && s.includes(b); };

test("(c) autoPick reproduces the Phase 0 table for days 1–9", () => {
  for (let n = 1; n <= 9; n++) {
    const picks = autoPick(preDay(day(n)), { showCourts: SHOW });
    assert.equal(picks.length, 6, `day ${n}`);
    assert.deepEqual(picks.map((m) => m.draw), ["M", "M", "M", "W", "W", "W"], `day ${n}`);
    PHASE0[n].forEach((pair, i) => assert.ok(hasBoth(picks[i], pair), `day ${n} pick ${i + 1}: wanted ${pair.join(" v ")}, got ${picks[i].p1.name} v ${picks[i].p2.name}`));
  }
});

test("(c) QF to final: autoPick returns every match of the day", () => {
  for (let n = 10; n <= 15; n++) {
    const ms = preDay(day(n));
    assert.deepEqual(autoPick(ms, { showCourts: SHOW }).map((m) => m.id).sort(), ms.map((m) => m.id).sort(), `day ${n}`);
  }
});

test("(c) a draw with fewer than 3 is filled from the other draw", () => {
  const men = preDay(day(1)).filter((m) => m.draw === "M").slice(0, 1);
  const women = preDay(day(1)).filter((m) => m.draw === "W");
  const picks = autoPick([...men, ...women], { showCourts: SHOW });
  assert.equal(picks.length, 6);
  assert.deepEqual(picks.map((m) => m.draw), ["M", "W", "W", "W", "W", "W"]);
  assert.deepEqual(picks.slice(1).map((m) => m.id), rankMatches(women, { showCourts: SHOW }).W.slice(0, 5).map((m) => m.id));
});

test("(c) ordering: best seed, then combined seeds, unseeded last, then show court, then earlier start", () => {
  const p = (seed) => ({ name: `P${seed ?? "u"}`, seed: seed ?? null });
  const mk = (id, s1, s2, court, startUtc) => ({ id, draw: "M", round: 1, status: "scheduled", court, startUtc, p1: p(s1), p2: p(s2) });
  const ms = [
    mk("u-early-outer", null, null, "Court 9", "2026-01-18T00:00:00Z"),
    mk("u-late-show", null, null, "Margaret Court Arena", "2026-01-18T09:00:00Z"),
    mk("u-later-rla", null, null, "Rod Laver Arena", "2026-01-18T10:00:00Z"),
    mk("s5", 5, null, "Court 9", "2026-01-18T00:00:00Z"),
    mk("s2", 2, null, "Court 9", "2026-01-18T00:00:00Z"),
    mk("s7v9", 7, 9, "Court 9", "2026-01-18T00:00:00Z"),
  ];
  assert.deepEqual(rankMatches(ms, { showCourts: SHOW }).M.map((m) => m.id), ["s2", "s5", "s7v9", "u-later-rla", "u-late-show", "u-early-outer"]);
  // With no show courts configured, unseeded matches fall back to earlier start.
  assert.deepEqual(rankMatches(ms).M.slice(3).map((m) => m.id), ["u-early-outer", "u-late-show", "u-later-rla"]);
  // Combined seeds break a best-seed tie (only possible with hand-made data).
  const tie = [mk("2v30", 2, 30, "Court 9", "x"), mk("2v10", 2, 10, "Court 9", "x")];
  assert.deepEqual(rankMatches(tie).M.map((m) => m.id), ["2v10", "2v30"]);
  // Walkovers are never candidates.
  assert.deepEqual(rankMatches([{ ...ms[4], status: "walkover" }]).M, []);
});

// ── (d) cut-off ───────────────────────────────────────────────────────────

test("(d) cutOff = dayLock − 2h; order of play unknown at the cut-off → dayLock − 1h, logged", () => {
  const ms = preDay(day(1));
  const lock = Date.parse(dayLock(ms));
  assert.equal(orderOfPlayKnown(ms), true);
  assert.deepEqual(cutOff(ms), { cutOffUtc: new Date(lock - 2 * HOUR).toISOString(), fallback: false });
  const logs = [];
  const noCourt = ms.map((m, i) => (i === 3 ? { ...m, court: null } : m));
  assert.equal(orderOfPlayKnown(noCourt), false);
  assert.deepEqual(cutOff(noCourt, { log: (e) => logs.push(e) }), { cutOffUtc: new Date(lock - HOUR).toISOString(), fallback: true });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].event, "tennis.cutoff.fallback");
  // The caller's view at the −2h cut-off wins over the matches given.
  assert.equal(cutOff(ms, { orderOfPlayKnown: false }).fallback, true);
  assert.equal(cutOff([]), null);
});

// ── (e) walkovers ─────────────────────────────────────────────────────────

test("(e) Djokovic–Mensik (AO 2026, day 9): walkover before the lock → replaced, admin told; after → void", () => {
  const before = preDay(day(9));
  const selected = autoPick(before, { showCourts: SHOW }).map((m) => m.id);
  const wo = find("Djokovic", "Mensik");
  assert.ok(selected.includes(wo.id));
  const lock = Date.parse(dayLock(before));
  // The withdrawal is now in the feed (status walkover, no court).
  const after = before.map((m) => (m.id === wo.id ? { ...m, status: "walkover", court: null } : m));
  const menLeft = rankMatches(after, { showCourts: SHOW }).M.filter((m) => !selected.includes(m.id));
  assert.equal(menLeft.length, 1); // R4 day: 4 men's matches, 3 picked, Djokovic's gone
  const early = applyWalkovers(selected, after, lock - 3 * HOUR, { showCourts: SHOW });
  assert.deepEqual(early.replaced, [{ out: wo.id, in: menLeft[0].id }]);
  assert.equal(early.notifyAdmin, true);
  assert.deepEqual(early.voided, []);
  assert.equal(early.selected.length, 6);
  assert.ok(!early.selected.includes(wo.id) && early.selected.includes(menLeft[0].id));
  assert.equal(early.selected.indexOf(menLeft[0].id), selected.indexOf(wo.id)); // takes its slot
  // At or after the lock: void, nothing replaced, nobody scores.
  for (const t of [lock, lock + HOUR]) {
    const late = applyWalkovers(selected, after, t, { showCourts: SHOW });
    assert.deepEqual([late.replaced, late.voided, late.notifyAdmin], [[], [wo.id], false]);
    assert.deepEqual(late.selected, selected);
  }
  assert.deepEqual(score({ a: 3, b: 0 }, wo), { points: 0, void: true });
});

test("(e) no candidate left in the draw → the other draw; none at all → dropped, admin told", () => {
  const ms = preDay(day(10)); // QF day: 2 + 2
  const sel = ms.filter((m) => m.draw === "M").map((m) => m.id).concat(ms.find((m) => m.draw === "W").id);
  const out = ms.map((m) => (m.id === sel[0] ? { ...m, status: "walkover" } : m));
  const lock = Date.parse(dayLock(ms));
  const r = applyWalkovers(sel, out, lock - HOUR);
  const spareW = ms.find((m) => m.draw === "W" && !sel.includes(m.id)).id;
  assert.deepEqual(r.replaced, [{ out: sel[0], in: spareW }]);
  const all = ms.map((m) => m.id);
  const r2 = applyWalkovers(all, ms.map((m) => (m.id === all[0] ? { ...m, status: "walkover" } : m)), lock - HOUR);
  assert.deepEqual([r2.replaced, r2.selected.length, r2.notifyAdmin], [[{ out: all[0], in: null }], 3, true]);
});

// ── (f) scoring, (g) tie-break edges ─────────────────────────────────────

test("(f) valid picks: men 3-0/3-1/3-2 either way, women 2-0/2-1 either way; nothing else", () => {
  const ok5 = [[3, 0], [3, 1], [3, 2], [0, 3], [1, 3], [2, 3]];
  const ok3 = [[2, 0], [2, 1], [0, 2], [1, 2]];
  for (const [a, b] of ok5) assert.equal(validatePick({ a, b }, 5), true, `${a}-${b} bo5`);
  for (const [a, b] of ok3) assert.equal(validatePick({ a, b }, 3), true, `${a}-${b} bo3`);
  const bad5 = [[3, 3], [4, 1], [2, 1], [2, 0], [0, 0], [3, -1], [3.5, 0], ["3", "0"]];
  const bad3 = [[3, 0], [2, 2], [1, 1], [3, 1], [2, -1]];
  for (const [a, b] of bad5) assert.equal(validatePick({ a, b }, 5), false, `${a}-${b} bo5`);
  for (const [a, b] of bad3) assert.equal(validatePick({ a, b }, 3), false, `${a}-${b} bo3`);
  assert.equal(validatePick(null, 5), false);
  assert.equal(validatePick({ a: 2, b: 0 }, 4), false);
});

test("(f) score: 5 exact sets, 2 right winner, 0 otherwise; void for walkovers and retirements; pending until final", () => {
  const final = find("Alcaraz", "Djokovic"); // Alcaraz won the final
  const alc = final.p1.name.includes("Alcaraz") ? "a" : "b";
  const r = setsWon(final);
  const exact = { a: r.a, b: r.b };
  assert.deepEqual(score(exact, final), { points: 5, exact: true });
  const winnerOther = alc === "a" ? { a: 3, b: r.b === 0 ? 1 : 0 } : { a: r.a === 0 ? 1 : 0, b: 3 };
  assert.deepEqual(score(winnerOther, final), { points: 2 });
  const wrong = alc === "a" ? { a: 1, b: 3 } : { a: 3, b: 1 };
  assert.deepEqual(score(wrong, final), { points: 0 });
  assert.deepEqual(score({ a: 4, b: 0 }, final), { points: 0, invalid: true });
  // Women's final, best of 3.
  const wf = find("Rybakina", "Sabalenka");
  assert.equal(wf.bestOf, 3);
  const w = setsWon(wf);
  assert.ok(w.a + w.b <= 3 && Math.max(w.a, w.b) === 2);
  assert.equal(score({ a: w.a, b: w.b }, wf).points, 5);
  // Retirements are void (they happen after the lock).
  const ret = find("Djokovic", "Musetti");
  assert.equal(ret.status, "retired");
  assert.deepEqual(score({ a: 3, b: 0 }, ret), { points: 0, void: true });
  assert.deepEqual(score({ a: 3, b: 0 }, { ...final, status: "live" }), { points: null, pending: true });
  assert.deepEqual(score({ a: 3, b: 0 }, { ...final, status: "scheduled" }), { points: null, pending: true });
});

test("(f) scores every final in the fixture from sets alone, agreeing with ESPN's winner flag", () => {
  for (const m of AO.matches.filter((x) => x.status === "final")) {
    const r = setsWon(m);
    const need = m.bestOf === 5 ? 3 : 2;
    assert.equal(Math.max(r.a, r.b), need, `${m.id} ${m.p1.name} v ${m.p2.name}`);
    assert.equal(r.a > r.b ? 1 : 2, m.winner, m.id);
    assert.equal(score({ a: r.a, b: r.b }, m).points, 5);
  }
});

test("(g) tie-break-only edges: 7-6 (10-7) is a normal set; equal games fall back to tie-break points", () => {
  assert.equal(setWinner({ a: 7, b: 6, tbA: 10, tbB: 7 }), 1);
  assert.equal(setWinner({ a: 6, b: 7, tbA: 8, tbB: 10 }), 2);
  assert.equal(setWinner({ a: 6, b: 6, tbA: 10, tbB: 8 }), 1);  // a feed showing the tie-break only in tb points
  assert.equal(setWinner({ a: 6, b: 6, tbA: null, tbB: null }), null); // unfinished: not counted
  const decider = { status: "final", bestOf: 3, winner: 1, sets: [{ a: 6, b: 4, tbA: null, tbB: null }, { a: 3, b: 6, tbA: null, tbB: null }, { a: 7, b: 6, tbA: 10, tbB: 7 }] };
  assert.deepEqual(setsWon(decider), { a: 2, b: 1 });
  assert.equal(score({ a: 2, b: 1 }, decider).points, 5);
  assert.equal(score({ a: 2, b: 0 }, decider).points, 2);
  const m = find("Jacquemot", "Kostyuk");
  assert.deepEqual(setsWon(m)[m.p1.name.includes("Jacquemot") ? "a" : "b"], 2);
});

// ── slam config and poll schedule ────────────────────────────────────────

test("slams: ESPN event ids per year; AO 2027 runs 17–31 Jan", () => {
  assert.deepEqual(["ao", "rg", "wimbledon", "uso"].map((k) => espnEventId(k, 2027)), ["154-2027", "172-2027", "188-2027", "189-2027"]);
  assert.equal(espnEventId("nope", 2027), null);
  assert.deepEqual(SLAMS.ao.mainDraw[2027], { start: "2027-01-17", end: "2027-01-31", confirmed: true });
});

test("poll schedule: 5 min while live, hourly in the opening week, otherwise not at all", () => {
  const at = (iso) => Date.parse(iso);
  assert.equal(pollPhase("ao", 2027, at("2026-12-07T12:00:00Z")), null);
  assert.equal(pollPhase("ao", 2027, at("2027-01-09T12:00:00Z")), null);       // 9 Jan Melbourne: 8 days out
  assert.equal(pollPhase("ao", 2027, at("2027-01-10T12:00:00Z")), "opening");  // 10 Jan Melbourne
  assert.equal(pollPhase("ao", 2027, at("2027-01-16T12:00:00Z")), "opening");  // 16 Jan 23:00 Melbourne
  assert.equal(pollPhase("ao", 2027, at("2027-01-16T13:30:00Z")), "live");     // 17 Jan 00:30 Melbourne
  assert.equal(pollPhase("ao", 2027, at("2027-02-01T10:00:00Z")), "live");     // 1 Feb Melbourne: final + 1
  assert.equal(pollPhase("ao", 2027, at("2027-02-01T14:00:00Z")), null);       // 2 Feb Melbourne
  // Opening week: only the top-of-hour 5-minute tick polls.
  assert.deepEqual(dueSlams(at("2027-01-12T03:00:00Z")).map((d) => [d.slam, d.year, d.phase]), [["ao", 2027, "opening"]]);
  assert.deepEqual(dueSlams(at("2027-01-12T03:05:00Z")), []);
  // Live: every tick.
  assert.equal(dueSlams(at("2027-01-20T03:35:00Z")).length, 1);
  assert.deepEqual(dueSlams(at("2026-12-07T12:00:00Z")), []);
});

// ── ingest ───────────────────────────────────────────────────────────────

function espnFetch(bodies) {
  const calls = [];
  const fn = async (url) => {
    calls.push(String(url));
    const body = bodies.length > 1 ? bodies.shift() : bodies[0];
    return new Response(body, { status: 200 });
  };
  return { fn, calls };
}
async function withFetch(fn, run) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  try { return await run(); } finally { globalThis.fetch = original; }
}
const quiet = { log: () => {} };

test("ingest: writes one snapshot + one day index only when the content hash changes", async () => {
  const kv = kvShim();
  const env = { KV: kv };
  const changed = JSON.parse(RAW);
  changed.events[0].groupings[1].competitions[0].venue.court = "Court 99";
  const { fn, calls } = espnFetch([RAW, RAW, JSON.stringify(changed)]);
  const now = Date.parse("2026-01-20T03:00:00Z");
  const first = await withFetch(fn, () => pollSlam(env, "ao", 2026, now, quiet));
  assert.equal(first.status, "written");
  assert.equal(kv.counts.put, 3); // snapshot + day index + the first day locks
  assert.deepEqual([...kv.store.keys()].sort(), [snapshotKey("ao", 2026), daysKey("ao", 2026), locksKey("ao", 2026)].sort());
  const gets = kv.counts.get;
  const second = await withFetch(fn, () => pollSlam(env, "ao", 2026, now + 300_000, quiet));
  assert.equal(second.status, "unchanged");
  assert.equal(kv.counts.put, 3); // no writes
  assert.equal(kv.counts.get, gets + 1); // and only the hash read: locks are untouched
  const third = await withFetch(fn, () => pollSlam(env, "ao", 2026, now + 600_000, quiet));
  assert.equal(third.status, "written");
  assert.equal(kv.counts.put, 5); // a court change: snapshot + index; the locks did not move
  assert.match(calls[0], /^https:\/\/site\.api\.espn\.com\/apis\/site\/v2\/sports\/tennis\/atp\/scoreboard\?dates=20260120$/);
  const snap = JSON.parse(kv.store.get(snapshotKey("ao", 2026)));
  assert.equal(snap.matches.length, 254);
  assert.ok(JSON.stringify(snap).length < 150_000);
  const days = JSON.parse(kv.store.get(daysKey("ao", 2026)));
  assert.equal(days.days.length, 15);
  assert.ok(JSON.stringify(days).length < 5_000);
});

test("ingest: an HTTP error, a missing event or bad JSON writes nothing", async () => {
  const kv = kvShim();
  const now = Date.parse("2026-01-20T03:00:00Z");
  const logs = [];
  const log = (e) => logs.push(e.event);
  assert.equal((await withFetch(async () => new Response("no", { status: 503 }), () => pollSlam({ KV: kv }, "ao", 2026, now, { log }))).status, "http");
  assert.equal((await withFetch(async () => new Response('{"events":[]}'), () => pollSlam({ KV: kv }, "ao", 2026, now, { log }))).status, "no-event");
  assert.equal((await withFetch(async () => new Response("{bad"), () => pollSlam({ KV: kv }, "ao", 2026, now, { log }))).status, "error");
  assert.equal(kv.counts.put, 0);
  assert.deepEqual(logs, ["tennis.poll.http", "tennis.poll.error"]);
});

test("ingest: the dates= value stays inside the slam's window", async () => {
  const { fn, calls } = espnFetch(['{"events":[]}']);
  await withFetch(fn, () => pollSlam({ KV: kvShim() }, "ao", 2027, Date.parse("2027-01-10T12:00:00Z"), quiet));
  await withFetch(fn, () => pollSlam({ KV: kvShim() }, "ao", 2027, Date.parse("2027-02-01T10:00:00Z"), quiet));
  assert.deepEqual(calls.map((u) => u.split("dates=")[1]), ["20270110", "20270131"]);
});

test("tennisTick polls only what is due", async () => {
  const { fn, calls } = espnFetch([RAW]);
  const off = await withFetch(fn, () => tennisTick({ KV: kvShim() }, Date.parse("2026-12-07T12:00:00Z"), quiet));
  assert.deepEqual([off, calls.length], [[], 0]);
  const live = await withFetch(fn, () => tennisTick({ KV: kvShim() }, Date.parse("2026-01-20T03:00:00Z"), quiet));
  assert.equal(calls.length, 1);
  assert.equal(live[0].phase, "live");
});

// ── the flag, end to end through the worker ──────────────────────────────

const get = (env, path) => worker.fetch(new Request(`https://w.test${path}`), env);
const dump = async (r) => ({ status: r.status, headers: [...r.headers.entries()], body: await r.text() });

test("flag: default OFF; only on/true/1 turn it on", () => {
  for (const v of [undefined, "", "off", "false", "0", "no", "yes"]) assert.equal(tennisEnabled({ TENNIS_ENABLED: v }), false, String(v));
  for (const v of ["on", "true", "1", " ON "]) assert.equal(tennisEnabled({ TENNIS_ENABLED: v }), true, v);
  assert.equal(tennisEnabled(undefined), false);
});

test("flag off: /tennis/* is byte-identical to the ordinary 404, and reads no KV", async () => {
  const kv = kvShim();
  const env = { KV: kv, ALLOWED_ORIGIN: "https://abigwood.github.io" };
  const plain = await dump(await get(env, "/no-such-path"));
  for (const p of ["/tennis/ao/2026/days", "/tennis/ao/2026/day/9", "/tennis/x"]) {
    assert.deepEqual(await dump(await get(env, p)), plain, p);
  }
  assert.equal(plain.status, 404);
  assert.deepEqual(kv.counts, { get: 0, put: 0, delete: 0, list: 0 });
});

test("flag off: the tennis cron tick does nothing at all — no fetch, no KV", async () => {
  const kv = kvShim();
  const jobs = [];
  let fetched = 0;
  await withFetch(async () => { fetched++; return new Response("{}"); }, async () => {
    await worker.scheduled({ cron: TENNIS_CRON, scheduledTime: Date.parse("2026-01-20T03:00:00Z") }, { KV: kv }, { waitUntil: (p) => jobs.push(p) });
    await Promise.all(jobs);
  });
  assert.deepEqual([jobs.length, fetched], [0, 0]);
  assert.deepEqual(kv.counts, { get: 0, put: 0, delete: 0, list: 0 });
});

test("flag on: the tennis tick ingests and touches nothing else; the 15-minute cron never polls ESPN", async () => {
  const kv = kvShim();
  const env = { KV: kv, TENNIS_ENABLED: "on" };
  const jobs = [];
  const { fn, calls } = espnFetch([RAW]);
  await withFetch(fn, async () => {
    await worker.scheduled({ cron: TENNIS_CRON, scheduledTime: Date.parse("2026-01-20T03:00:00Z") }, env, { waitUntil: (p) => jobs.push(p) });
    await Promise.all(jobs);
  });
  assert.equal(jobs.length, 1);
  assert.equal(calls.length, 1);
  // The feed's three keys, plus the (empty) league batch record of Phase 2a fixes.
  assert.deepEqual([...kv.store.keys()].sort(), [daysKey("ao", 2026), locksKey("ao", 2026), snapshotKey("ao", 2026), "tcron:ao:2026"].sort());
  // The ordinary cron with the flag on: no ESPN call (its own work fails closed without feeds here).
  const espn = [];
  const jobs2 = [];
  await withFetch(async (url) => { if (String(url).includes("espn")) espn.push(url); throw new Error("offline"); }, async () => {
    await worker.scheduled({ cron: "*/15 * * * *", scheduledTime: Date.parse("2026-01-20T03:00:00Z") }, env, { waitUntil: (p) => jobs2.push(p.catch(() => {})) });
    await Promise.all(jobs2);
  });
  assert.equal(espn.length, 0);
});

test("flag on: GET /tennis/{slam}/{year}/days and /day/{n}", async () => {
  const kv = kvShim();
  const env = { KV: kv, TENNIS_ENABLED: "on" };
  await withFetch(espnFetch([RAW]).fn, () => pollSlam(env, "ao", 2026, Date.parse("2026-01-20T03:00:00Z"), quiet));
  const days = await get(env, "/tennis/ao/2026/days");
  assert.equal(days.status, 200);
  const d = await days.json();
  assert.equal(d.days.length, 15);
  assert.deepEqual(d.days[8].rule, { mode: "all", count: 8 });
  const nine = await (await get(env, "/tennis/ao/2026/day/9")).json();
  assert.equal(nine.matches.length, 8);
  assert.equal(nine.lockUtc, dayLock(day(9)));
  assert.equal(nine.cutOff.cutOffUtc, new Date(Date.parse(nine.lockUtc) - 2 * HOUR).toISOString());
  assert.equal(nine.autoPick.length, 6);
  for (const p of ["/tennis/ao/2026/day/20", "/tennis/ao/2025/days", "/tennis/zz/2026/days", "/tennis/ao/2026", "/tennis/ao/2026/day/x"]) {
    assert.equal((await get(env, p)).status, 404, p);
  }
  // Direct, for the read's own contract.
  assert.equal((await tennisRead(env, "/tennis/ao/2026/day/1")).body.matches.length, 32);
});

// ── follow-up 1: day rollover ────────────────────────────────────────────

const USO = normaliseScoreboard(JSON.parse(readFileSync(new URL("./fixtures/tennis/uso2026_days1-2_trimmed.json", import.meta.url), "utf8")), "uso", 2026);

test("rollover: a slam-local start before 05:00 belongs to the previous tournament day (all four slams)", () => {
  assert.equal(DEFAULT_DAY_ROLLOVER_HOUR, 5);
  for (const k of ["ao", "rg", "wimbledon", "uso"]) assert.equal(SLAMS[k].dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR, 5, k);
  assert.equal(tournamentDate(Date.parse("2026-08-31T04:10:00Z"), "uso"), "2026-08-30"); // 00:10 New York
  assert.equal(tournamentDate(Date.parse("2026-08-31T08:59:00Z"), "uso"), "2026-08-30"); // 04:59
  assert.equal(tournamentDate(Date.parse("2026-08-31T09:00:00Z"), "uso"), "2026-08-31"); // 05:00
  assert.equal(tournamentDate(Date.parse("2026-01-25T17:30:00Z"), "ao"), "2026-01-25");  // 04:30 Melbourne, 26 Jan
  assert.equal(tournamentDate(Date.parse("2026-01-25T18:00:00Z"), "ao"), "2026-01-26");  // 05:00 Melbourne
  assert.equal(tournamentDate(Date.parse("2026-07-03T00:30:00Z"), "wimbledon"), "2026-07-02"); // 01:30 London (BST)
  assert.equal(tournamentDate(Date.parse("2026-05-30T23:30:00Z"), "rg"), "2026-05-30");  // 01:30 Paris (CEST), 31 May
});

test("rollover: US Open 2026 — the 00:10 night match is day 1's; day 2 locks at its real first morning match", () => {
  const night = USO.matches.find((m) => [m.p1.name, m.p2.name].includes("Venus Williams"));
  assert.equal(night.startUtc, "2026-08-31T04:10:00.000Z");     // 00:10 on 31 Aug, New York
  assert.equal(night.tournamentDay, "2026-08-30");
  assert.equal(night.day, 1);
  const d1 = USO.matches.filter((m) => m.day === 1);
  const d2 = USO.matches.filter((m) => m.day === 2);
  assert.deepEqual([d1.length, d2.length], [33, 55]);
  assert.equal(dayLock(d1), "2026-08-30T15:05:00.000Z");        // 11:05 on 30 Aug
  assert.equal(dayLock(d2), "2026-08-31T15:05:00.000Z");        // 11:05 on 31 Aug — not 00:10
  assert.ok(d2.every((m) => m.startUtc >= "2026-08-31T15:05:00.000Z"));
  // The hour is per-slam config: at 0 the night match would fall to day 2 and
  // pull day 2's lock back to 00:10.
  SLAMS.uso.dayRolloverHour = 0;
  try {
    const raw = normaliseScoreboard(JSON.parse(readFileSync(new URL("./fixtures/tennis/uso2026_days1-2_trimmed.json", import.meta.url), "utf8")), "uso", 2026);
    assert.equal(dayLock(raw.matches.filter((m) => m.day === 2)), "2026-08-31T04:10:00.000Z");
  } finally { delete SLAMS.uso.dayRolloverHour; }
});

// ── the day lock: both ways → earlier only → frozen ───────────────────────

test("advanceLocks: before the cut-off both ways; cut-off to lock earlier only; frozen once passed", () => {
  const ms = (day, startUtc) => ({ day, draw: "M", round: 1, startUtc });
  const T = "2026-01-26T00:40:00.000Z";
  const L = Date.parse(T);
  const iso = (t) => new Date(t).toISOString();
  const logs = [];
  const log = (e) => logs.push(e.event);
  const first = advanceLocks(undefined, [ms(9, T), ms(9, "2026-01-26T03:00:00.000Z")], L - 12 * HOUR, { log });
  assert.equal(first.changed, true);
  assert.equal(first.locks[9].lockUtc, T);
  assert.deepEqual(advanceLocks(first.locks, [ms(9, T)], L - 4 * HOUR, { log }), { locks: first.locks, changed: false });
  // Stage 1, before the cut-off (lock − 2h): the feed wins, either way.
  for (const [now, to] of [[L - 4 * HOUR, L + HOUR], [L - 4 * HOUR, L - HOUR], [L - 2 * HOUR - 1, L + 30 * 60_000]]) {
    const r = advanceLocks(first.locks, [ms(9, iso(to))], now, { log });
    assert.deepEqual([r.changed, r.locks[9].lockUtc], [true, iso(to)], `now L${(now - L) / 60_000}m → ${iso(to)}`);
  }
  // Stage 2, from the cut-off until the lock: earlier only.
  for (const now of [L - 2 * HOUR, L - HOUR, L - 1]) {
    const later = advanceLocks(first.locks, [ms(9, iso(L + HOUR))], now, { log });
    assert.deepEqual([later.changed, later.locks[9].lockUtc], [false, T]);
    const earlier = advanceLocks(first.locks, [ms(9, iso(L - 30 * 60_000))], now, { log });
    assert.deepEqual([earlier.changed, earlier.locks[9].lockUtc], [true, iso(L - 30 * 60_000)]);
  }
  // Stage 3, at/after the lock: frozen both ways.
  for (const now of [L, L + HOUR]) {
    for (const to of [L + 2 * HOUR, L - 3 * HOUR]) {
      const r = advanceLocks(first.locks, [ms(9, iso(to))], now, { log });
      assert.deepEqual([r.changed, r.locks[9].lockUtc], [false, T]);
    }
  }
  assert.deepEqual(logs, ["tennis.lock.later", "tennis.lock.earlier", "tennis.lock.later",
    "tennis.lock.later_ignored", "tennis.lock.earlier", "tennis.lock.later_ignored", "tennis.lock.earlier", "tennis.lock.later_ignored", "tennis.lock.earlier"]);
  // A day missing from a later feed keeps its record.
  assert.deepEqual(advanceLocks(first.locks, [], L).locks, first.locks);
});

// Through the real ingest, on AO 2026 day 9 (first match 11:40 Melbourne = 00:40 UTC).
const D9 = dayLock(day(9));
const D9MS = Date.parse(D9);
const espnDate = (ms) => new Date(ms).toISOString().replace(":00.000Z", "Z");
/** The feed with every main-draw match that starts at `fromMs` moved to `toMs`. */
function feedMoving(fromMs, toMs) {
  const f = JSON.parse(RAW);
  let moved = 0;
  for (const g of f.events[0].groupings) for (const c of g.competitions) {
    if (Number(c.round.id) <= 7 && c.date === espnDate(fromMs)) { c.date = espnDate(toMs); moved++; }
  }
  assert.ok(moved >= 1);
  return JSON.stringify(f);
}
async function lockRun(polls) {
  const kv = kvShim();
  const env = { KV: kv, TENNIS_ENABLED: "on" };
  const logs = [];
  for (const [body, at] of polls) await withFetch(async () => new Response(body), () => pollSlam(env, "ao", 2026, at, { log: (e) => logs.push(e) }));
  const locks = JSON.parse(kv.store.get(locksKey("ao", 2026))).days;
  const index = JSON.parse(kv.store.get(daysKey("ao", 2026))).days.find((d) => d.day === 9);
  const read = await (await get(env, "/tennis/ao/2026/day/9")).json();
  return { locks, index, read, logs, snap: JSON.parse(kv.store.get(snapshotKey("ao", 2026))) };
}

test("lock stage 3: the first match is delayed by rain after the lock — the lock stays put", async () => {
  const rain = feedMoving(D9MS, D9MS + 2 * HOUR);
  const r = await lockRun([[RAW, D9MS - 3 * HOUR], [rain, D9MS + 30 * 60_000]]);
  // The feed now says the day starts two hours later…
  assert.equal(dayLock(r.snap.matches.filter((m) => m.day === 9)) > D9, true);
  // …but the lock had passed: persisted and never recomputed.
  assert.equal(r.locks[9].lockUtc, D9);
  assert.equal(r.index.lockUtc, D9);
  assert.equal(r.read.lockUtc, D9);
  assert.equal(r.read.cutOff.cutOffUtc, new Date(D9MS - 2 * HOUR).toISOString());
  assert.deepEqual(r.logs.map((e) => e.event), []);
});

test("lock stage 1: the night before, a placeholder time is replaced by the later real order of play", async () => {
  // The feed first shows the day starting at 09:00 Melbourne (22:00 UTC the day
  // before) — a placeholder — then the real order of play at 11:40.
  const placeholder = D9MS - 160 * 60_000;
  const r = await lockRun([[feedMoving(D9MS, placeholder), D9MS - 14 * HOUR], [RAW, D9MS - 10 * HOUR]]);
  assert.equal(r.locks[9].lockUtc, D9);
  assert.equal(r.index.lockUtc, D9);
  assert.equal(r.read.lockUtc, D9);
  assert.deepEqual(r.logs.map((e) => [e.event, e.from, e.to]), [["tennis.lock.later", new Date(placeholder).toISOString(), D9]]);
});

test("lock stage 1: before the cut-off, the feed makes the first match earlier — the lock moves earlier", async () => {
  const early = D9MS - HOUR;
  const r = await lockRun([[RAW, D9MS - 5 * HOUR], [feedMoving(D9MS, early), D9MS - 4 * HOUR]]);
  const want = new Date(early).toISOString();
  assert.equal(r.locks[9].lockUtc, want);
  assert.equal(r.index.lockUtc, want);
  assert.equal(r.read.lockUtc, want);
  assert.deepEqual(r.logs.map((e) => [e.event, e.day, e.from, e.to]), [["tennis.lock.earlier", 9, D9, want]]);
});

test("lock stage 2: between the cut-off and the lock, earlier moves it; later is ignored (logged)", async () => {
  // Earlier, 90 minutes before the lock: follows.
  const early = D9MS - 30 * 60_000;
  const e = await lockRun([[RAW, D9MS - 5 * HOUR], [feedMoving(D9MS, early), D9MS - 90 * 60_000]]);
  assert.equal(e.locks[9].lockUtc, new Date(early).toISOString());
  assert.deepEqual(e.logs.map((x) => x.event), ["tennis.lock.earlier"]);
  // Later, 90 minutes before the lock: kept.
  const r = await lockRun([[RAW, D9MS - 5 * HOUR], [feedMoving(D9MS, D9MS + HOUR), D9MS - 90 * 60_000]]);
  assert.equal(dayLock(r.snap.matches.filter((m) => m.day === 9)) > D9, true);
  assert.equal(r.locks[9].lockUtc, D9);
  assert.equal(r.index.lockUtc, D9);
  assert.equal(r.read.lockUtc, D9);
  assert.equal(r.read.cutOff.cutOffUtc, new Date(D9MS - 2 * HOUR).toISOString());
  const ignored = r.logs.filter((x) => x.event === "tennis.lock.later_ignored");
  assert.equal(ignored.length, 1);
  assert.deepEqual([ignored[0].slam, ignored[0].year, ignored[0].day, ignored[0].lockUtc], ["ao", 2026, 9, D9]);
  assert.ok(ignored[0].feed > D9);
  // The walkover rule reads the persisted lock too.
  const ms9 = r.snap.matches.filter((m) => m.day === 9);
  const sel = autoPick(preDay(ms9), { showCourts: SHOW }).map((m) => m.id);
  const wo = ms9.map((m) => (m.id === sel[1] ? { ...m, status: "walkover" } : m));
  assert.deepEqual(applyWalkovers(sel, wo, D9MS + 30 * 60_000, { lockUtc: r.locks[9].lockUtc }).voided, [sel[1]]);
});

// ── slam skins and the Home Tennis card ──────────────────────────────────

test("slams: skins (header / accent) from the 1.12 prototype live in the config", () => {
  // Oz has two blues: #0092D3 for buttons and the Home card, #5BC2E7 for the header underline.
  assert.deepEqual(SLAMS.ao.skin, { header: "#0B2A4A", accent: "#0092D3", underline: "#5BC2E7" });
  assert.deepEqual(SLAMS.rg.skin, { header: "#00503C", accent: "#F4A574", accentDeep: "#C1502E", underline: "#F4A574" });
  assert.deepEqual(SLAMS.wimbledon.skin, { header: "#143D2B", accent: "#C6DF5C", underline: "#C6DF5C" });
  assert.deepEqual(SLAMS.uso.skin, { header: "#001D67", accent: "#FFD400", underline: "#FFD400" });
});

test("currentOrNextSlam: the slam being played, else the next in calendar order; one at a time", () => {
  const at = (iso) => currentOrNextSlam(Date.parse(iso));
  const pick = (iso) => { const c = at(iso); return c && [c.slam, c.year, c.phase]; };
  assert.deepEqual(pick("2026-12-07T12:00:00Z"), ["ao", 2027, "upcoming"]);
  assert.deepEqual(pick("2027-01-12T12:00:00Z"), ["ao", 2027, "upcoming"]);   // qualifying week
  assert.deepEqual(pick("2027-01-17T00:00:00Z"), ["ao", 2027, "live"]);       // 11:00 Melbourne, day 1
  assert.deepEqual(pick("2027-01-31T10:00:00Z"), ["ao", 2027, "live"]);       // final day, Melbourne
  assert.deepEqual(pick("2027-01-31T13:30:00Z"), ["rg", 2027, "upcoming"]);   // 1 Feb Melbourne
  assert.deepEqual(pick("2027-05-23T10:00:00Z"), ["rg", 2027, "live"]);
  assert.deepEqual(pick("2027-06-07T10:00:00Z"), ["wimbledon", 2027, "upcoming"]);
  assert.deepEqual(pick("2027-07-11T20:00:00Z"), ["wimbledon", 2027, "live"]);
  assert.deepEqual(pick("2027-07-12T10:00:00Z"), ["uso", 2027, "upcoming"]);
  assert.deepEqual(pick("2027-09-12T23:00:00Z"), ["uso", 2027, "live"]);      // 19:00 New York, final day
  assert.equal(at("2027-09-14T12:00:00Z"), null);                             // nothing configured after USO 2027
  assert.deepEqual(at("2026-12-07T12:00:00Z").skin, SLAMS.ao.skin);
  assert.equal(at("2026-12-07T12:00:00Z").eventId, "154-2027");
});

test("GET /tennis/slams (flag on): the calendar, skins and the Home card's slam; 404 with the flag off", async () => {
  const on = await tennisRead({ KV: kvShim() }, "/tennis/slams", Date.parse("2026-12-07T12:00:00Z"));
  assert.equal(on.status, 200);
  assert.deepEqual([on.body.current.slam, on.body.current.year, on.body.current.phase], ["ao", 2027, "upcoming"]);
  assert.deepEqual(on.body.slams.map((x) => x.slam), ["ao", "rg", "wimbledon", "uso"]);
  assert.deepEqual(on.body.slams[1].skin, SLAMS.rg.skin);
  assert.deepEqual(on.body.slams[0].years.find((y) => y.year === 2027), { year: 2027, start: "2027-01-17", end: "2027-01-31", confirmed: true });
  assert.equal(on.body.current.drawAbout, "2027-01-14"); // TOzPre: "picks open when the draw is out, about Thu 14 Jan"
  // Nothing configured ahead: Oz colours and "dates coming soon".
  const none = await tennisRead({ KV: kvShim() }, "/tennis/slams", Date.parse("2027-10-01T12:00:00Z"));
  assert.deepEqual([none.body.current.slam, none.body.current.phase, none.body.current.start, none.body.current.year], ["ao", "coming_soon", null, null]);
  assert.deepEqual(none.body.current.skin, SLAMS.ao.skin);
  const kv = kvShim();
  const live = await get({ KV: kv, TENNIS_ENABLED: "on" }, "/tennis/slams");
  assert.equal(live.status, 200);
  assert.equal(kv.counts.get, 0); // config only, no KV
  const off = await dump(await get({ KV: kvShim() }, "/tennis/slams"));
  assert.deepEqual(off, await dump(await get({ KV: kvShim() }, "/no-such-path")));
});
