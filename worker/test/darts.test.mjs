// v1.12 darts ("the Worlds"): the parser on every page layout seen, the rules,
// the 10-minute hold, and a full replay of last year's event (2025/26) through
// the real worker — Wikipedia answered from the time-sliced page.
import test from "node:test";
import assert from "node:assert/strict";
import { parseSchedule, parseDraw, nameKey } from "../src/darts/parse.js";
import { validateParse, normalise, parsePage, dsnapKey } from "../src/darts/ingest.js";
import { eventYears, currentOrNextEvent, ukToUtc, NEED_SETS } from "../src/darts/config.js";
import { validatePick, score, dayRule, autoPick } from "../src/darts/logic.js";
import { dselKey, ddayKey, dpicksKey, dleagueKey } from "../src/darts/leagues.js";
import { FINAL_2026, PAGE_2027, INPROGRESS_2026, MATCHES, DAYS, byNo, SEEDS, MIN, HOUR, DRAW_LAG_MS, makeWorld } from "./darts_harness.mjs";

const E26 = eventYears().find((e) => e.year === 2026);
const E27 = eventYears().find((e) => e.year === 2027);

// ── parser ───────────────────────────────────────────────────────────────

test("parser: last year's settled page — 127 matches on the Schedule and the Draw, all agreeing", () => {
  const p = parsePage(FINAL_2026, E26);
  assert.deepEqual(validateParse(p, E26), []);
  assert.equal(p.schedule.length, 127);
  assert.equal(p.draw.length, 127);
  const wo = p.schedule.filter((r) => r.walkover);
  assert.deepEqual(wo.map((r) => [r.no, r.p1.name, r.p2.name, r.winner]), [[72, "Jonny Clayton", "Dom Taylor", 1]]);
  // Every played match: legal, and the Draw agrees.
  const draw = new Map(p.draw.map((d) => [`${d.round}|${[nameKey(d.p1), nameKey(d.p2)].sort().join("|")}`, d]));
  let agree = 0;
  for (const r of p.schedule.filter((x) => !x.walkover)) {
    const round = { 1: 1, 2: 2, 3: 3, 4: 4, QF: 5, SF: 6, F: 7 }[r.round];
    assert.equal(Math.max(r.s1, r.s2), NEED_SETS[round], `#${r.no}`);
    const d = draw.get(`${round}|${[nameKey(r.p1.name), nameKey(r.p2.name)].sort().join("|")}`);
    const [d1, d2] = nameKey(d.p1) === nameKey(r.p1.name) ? [d.s1, d.s2] : [d.s2, d.s1];
    if (d1 === r.s1 && d2 === r.s2) agree += 1;
  }
  assert.equal(agree, 126);
  // Sessions and times (UK = GMT in winter).
  const r1 = p.schedule.find((r) => r.no === 1);
  assert.deepEqual([r1.date, r1.session, r1.start], ["2025-12-11", "Evening", "19:00"]);
  assert.equal(new Date(ukToUtc("2025-12-11", "19:00")).toISOString(), "2025-12-11T19:00:00.000Z");
});

test("parser: the page as edited mid-event (templates in the Schedule, 32-team brackets, a commented-out final) and this year's page", () => {
  const mid = parsePage(INPROGRESS_2026, E26);
  assert.deepEqual(validateParse(mid, E26), []);
  const r13 = mid.schedule.find((r) => r.no === 13);
  assert.deepEqual([r13.p1.name, r13.p2.name, r13.s1, r13.sets], ["Mario Vandenbogaerde", "David Davies", null, [{ a: 2, b: 3 }]]);
  const now = parsePage(PAGE_2027, E27);
  assert.deepEqual(validateParse(now, E27), []);
  assert.equal(now.schedule.length, 127);
  assert.equal(now.schedule.filter((r) => r.p1 && r.p2).length, 64);
  assert.deepEqual(now.schedule.slice(0, 1).map((r) => [r.date, r.session, r.start, r.tz]), [["2026-12-11", "Evening", "19:00", "GMT"]]);
  // A {{PDCFlag|txt=…}} entry and an accent both match.
  assert.ok(now.draw.some((d) => d.p1 === "Dawid Herberg" || d.p2 === "Dawid Herberg"));
  assert.equal(nameKey("Dominik Grüllich"), nameKey("Dominik Gruellich"));
  assert.equal(nameKey("Mensur Suljović"), nameKey("Mensur Suljovic"));
});

test("parser: a broken page fails validation (and would never be used)", () => {
  const broken = FINAL_2026.replace(/^\| 05 \|\|.*$/m, "");
  const p = parsePage(broken, E26);
  const problems = validateParse(p, E26);
  assert.ok(problems.some((x) => /schedule has 126 matches/.test(x)));
  assert.ok(problems.some((x) => /match numbers/.test(x)));
});

// ── rules ────────────────────────────────────────────────────────────────

test("rules: picks are the winner on the round's number and the loser below it; 5 / 2 / 0; walkovers void", () => {
  const m = (need, s1, s2, status = "final") => ({ needSets: need, s1, s2, status, winner: s1 > s2 ? 1 : 2 });
  for (const need of [3, 4, 5, 6, 7]) {
    for (let l = 0; l < need; l++) {
      assert.equal(validatePick({ a: need, b: l }, m(need)), true);
      assert.equal(validatePick({ a: l, b: need }, m(need)), true);
    }
    assert.equal(validatePick({ a: need, b: need }, m(need)), false);
    assert.equal(validatePick({ a: need + 1, b: 0 }, m(need)), false);
    assert.equal(validatePick({ a: need - 1, b: 0 }, m(need)), false);
  }
  assert.deepEqual(score({ a: 3, b: 1 }, m(3, 3, 1)), { points: 5, exact: true });
  assert.deepEqual(score({ a: 3, b: 2 }, m(3, 3, 1)), { points: 2 });
  assert.deepEqual(score({ a: 1, b: 3 }, m(3, 3, 1)), { points: 0 });
  assert.deepEqual(score({ a: 3, b: 0 }, { ...m(3), status: "walkover" }), { points: 0, void: true });
  assert.deepEqual(score({ a: 3, b: 0 }, m(3, null, null, "live")), { points: null, pending: true });
});

test("rules: every match of a day by default, the admin may choose fewer (1 to all); unset, the Oracle sets them all", () => {
  const ms = (n, round = 1) => Array.from({ length: n }, (_, i) => ({ id: `x${i}`, no: i + 1, round, status: "scheduled", startUtc: "2025-12-12T12:00:00Z", p1: { name: `A${i}` }, p2: { name: `B${i}` } }));
  assert.deepEqual(dayRule(ms(8)), { mode: "all", count: 8, choose: true, min: 1, max: 8 });
  assert.deepEqual(dayRule(ms(6, 3)), { mode: "all", count: 6, choose: true, min: 1, max: 6 });
  assert.deepEqual(dayRule(ms(1, 7)), { mode: "all", count: 1, choose: true, min: 1, max: 1 });
  const wo = [...ms(3), { id: "w", no: 9, round: 1, status: "walkover" }];
  assert.equal(dayRule(wo).max, 3);
  assert.deepEqual(autoPick(wo).map((m) => m.id), ["x0", "x1", "x2"]);
});

// ── the hold ─────────────────────────────────────────────────────────────

test("settle: provisional at once (Schedule and Draw agree), final after 5 unchanged minutes; Schedule-only provisional at once, final after 15; a disagreement is held", () => {
  const m = byNo.get(13); // Vandenbogaerde 0-3 Davies, 13 Dec
  const parsedAt = async (t) => parsePage((await import("./darts_harness.mjs")).pageAt(t), E26);
  return (async () => {
    const t1 = m.end + MIN; // Schedule final, Draw not yet: provisional on the Schedule alone
    let r = normalise(await parsedAt(t1), E26, {}, {}, t1);
    const a = r.matches.find((x) => x.no === 13);
    assert.deepEqual([a.status, a.s1, a.s2, a.provisional, a.scheduleOnly, a.held], ["final", 0, 3, true, true, undefined]);
    const t2 = m.end + DRAW_LAG_MS + MIN; // both agree: provisional, final 5 minutes on
    r = normalise(await parsedAt(t2), E26, r.obs, {}, t2);
    const b = r.matches.find((x) => x.no === 13);
    assert.deepEqual([b.status, b.provisional, b.finalAt, b.scheduleOnly], ["final", true, new Date(t2 + 5 * MIN).toISOString(), undefined]);
    assert.deepEqual(r.logs, []);   // the same score, now confirmed by the Draw: not a revision
    const t3 = t2 + 4 * MIN;
    r = normalise(await parsedAt(t3), E26, r.obs, {}, t3);
    assert.equal(r.matches.find((x) => x.no === 13).provisional, true);
    const t4 = t2 + 5 * MIN;
    r = normalise(await parsedAt(t4), E26, r.obs, {}, t4);
    const c = r.matches.find((x) => x.no === 13);
    assert.deepEqual([c.status, c.s1, c.s2, c.winner, c.provisional, c.held], ["final", 0, 3, 2, undefined, undefined]);
    // The Draw never catches up: provisional at once, final after 15 unchanged minutes, flagged and logged.
    const lagPage = (await import("./darts_harness.mjs")).pageAt(m.end + MIN);
    let lag = normalise(parsePage(lagPage, E26), E26, {}, {}, m.end + MIN);
    lag = normalise(parsePage(lagPage, E26), E26, lag.obs, {}, m.end + MIN + 14 * MIN);
    assert.deepEqual([lag.matches.find((x) => x.no === 13).status, lag.matches.find((x) => x.no === 13).provisional], ["final", true]);
    lag = normalise(parsePage(lagPage, E26), E26, lag.obs, {}, m.end + MIN + 15 * MIN);
    const lm = lag.matches.find((x) => x.no === 13);
    assert.deepEqual([lm.status, lm.s1, lm.s2, lm.scheduleOnly, lm.provisional], ["final", 0, 3, true, undefined]);
    assert.deepEqual(lag.logs.map((l) => l.event), ["darts.settle.schedule_only"]);
    // A Draw showing a DIFFERENT score is a conflict, not lag: held however long.
    const parsedConflict = parsePage(lagPage, E26);
    const dm = parsedConflict.draw.find((x) => x.round === 1 && [x.p1, x.p2].includes("David Davies"));
    Object.assign(dm, dm.p1 === "David Davies" ? { s1: 1, s2: 3 } : { s1: 3, s2: 1 });
    let cf = normalise(parsedConflict, E26, {}, {}, m.end + MIN);
    cf = normalise(parsedConflict, E26, cf.obs, {}, m.end + 3 * HOUR);
    const cm = cf.matches.find((x) => x.no === 13);
    assert.deepEqual([cm.status, cm.heldReason], ["live", "schedule and draw disagree"]);
    // In progress (half its sets): never settled.
    const t0 = m.start + 20 * MIN;
    const live = normalise(await parsedAt(t0), E26, {}, {}, t0 + HOUR).matches.find((x) => x.no === 13);
    assert.deepEqual([live.status, live.held, live.sets.length > 0], ["live", undefined, true]);
  })();
});

test("settle: a provisional score that changes or vanishes is revised (logged); a final one is only flagged", async () => {
  const m = byNo.get(13);
  const page = (await import("./darts_harness.mjs")).pageAt(m.end + DRAW_LAG_MS + MIN);
  const t = m.end + DRAW_LAG_MS + MIN;
  let r = normalise(parsePage(page, E26), E26, {}, {}, t);
  assert.equal(r.matches.find((x) => x.no === 13).provisional, true);
  // An editor changes it to 1-3 on both: provisional 1-3, logged as revised.
  const edited = parsePage(page, E26);
  const row = edited.schedule.find((x) => x.no === 13);
  Object.assign(row, { s1: 1, s2: 3 });
  const dm = edited.draw.find((x) => x.round === 1 && [x.p1, x.p2].includes("David Davies"));
  Object.assign(dm, dm.p1 === "David Davies" ? { s1: 3, s2: 1 } : { s1: 1, s2: 3 });
  r = normalise(edited, E26, r.obs, {}, t + MIN);
  const x = r.matches.find((y) => y.no === 13);
  assert.deepEqual([x.status, x.s1, x.s2, x.provisional], ["final", 1, 3, true]);
  assert.deepEqual(r.logs.map((l) => [l.event, l.from.s1, l.to.s1]), [["darts.settle.revised", 0, 1]]);
  // Then removed from both: back to live, logged.
  const gone = parsePage(page, E26);
  Object.assign(gone.schedule.find((y) => y.no === 13), { s1: null, s2: null });
  Object.assign(gone.draw.find((y) => y.round === 1 && [y.p1, y.p2].includes("David Davies")), { s1: null, s2: null });
  r = normalise(gone, E26, r.obs, {}, t + 2 * MIN);
  assert.notEqual(r.matches.find((y) => y.no === 13).status, "final");
  assert.deepEqual(r.logs.map((l) => [l.event, l.to]), [["darts.settle.revised", null]]);
  // The operator's override still wins over everything.
  const ov = normalise(gone, E26, r.obs, { 13: { result: { s1: 0, s2: 3 } } }, t + 3 * MIN).matches.find((y) => y.no === 13);
  assert.deepEqual([ov.status, ov.s1, ov.s2, ov.overridden, ov.provisional], ["final", 0, 3, true, undefined]);
});

// ── the replay ───────────────────────────────────────────────────────────

const PERFECT = "pX";
const L4_MEMBERS = [["a1", "Ash"], ["a2", "Bex"], ["a3", "Cal"], [PERFECT, "Pip"]];
const L6_MEMBERS = [["b1", "Dot"], ["b2", "Eve"], [PERFECT, "Pip"]];
const pickFor = (uid, m) => {
  const f = byNo.get(m.no);
  const need = m.needSets;
  if (uid === PERFECT) return f.walkover ? { a: need, b: 0 } : { a: f.s1, b: f.s2 };
  const s1 = SEEDS.get(nameKey(m.p1?.name)) ?? 999, s2 = SEEDS.get(nameKey(m.p2?.name)) ?? 999;
  const fav1 = s1 <= s2;
  if (uid === "a1" || uid === "b1") return fav1 ? { a: need, b: 0 } : { a: 0, b: need };
  if (uid === "a2" || uid === "b2") return fav1 ? { a: need, b: need - 1 } : { a: need - 1, b: need };
  return fav1 ? { a: need - 1, b: need } : { a: need, b: need - 1 }; // a3: the underdog in a decider
};
const ADMIN_DAYS = { L4: ["2025-12-12", "2025-12-20"], L6: ["2025-12-13"] };

let REPLAY;
async function replay() {
  if (REPLAY) return REPLAY;
  const vandal = { no: 101, from: byNo.get(101).end, s1: 9, s2: 0 }; // an illegal score that never gets fixed
  const w = makeWorld({ vandal });
  const log = { sessionChecks: [], rejected: [], published: {}, hold: [], overrides: [] };
  const L = {};
  for (const [name, members, perDay] of [["L4", L4_MEMBERS, undefined], ["L6", L6_MEMBERS, 6]]) {
    const [owner, ...rest] = members;
    const c = await w.post("/darts/league", { uid: owner[0], nickname: owner[1], name, event: "worlds", year: 2026, ...(perDay ? { perDay } : {}) });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    L[name] = c.body.code;
    for (const [uid, nick] of rest) assert.equal((await w.post("/darts/join", { uid, code: c.body.code, nick, nickname: nick })).status, 200);
  }
  // A timeline of ticks and actions, run in time order.
  const steps = [];
  const at = (t, fn) => steps.push({ t, fn });
  at(Date.parse("2025-12-09T12:00:00Z"), () => w.tick(Date.parse("2025-12-09T12:00:00Z")));
  for (const d of DAYS) {
    const cut = d.first - 2 * HOUR;
    at(cut - 60 * MIN, () => w.tick(cut - 60 * MIN));
    for (const [name, days] of Object.entries(ADMIN_DAYS)) {
      if (!days.includes(d.date)) continue;
      at(cut - 50 * MIN, async () => {
        const uid = name === "L4" ? "a1" : "b1";
        const opts = await w.get(`/darts/league/${L[name]}/day/${d.day}/options?uid=${uid}`);
        assert.equal(opts.status, 200, JSON.stringify(opts.body));
        assert.equal(opts.body.canPublish || opts.body.canSwap, true);   // Option A: often already open in full; the admin may still change it
        assert.deepEqual(opts.body.preTicked.length, opts.body.rule.max);   // every match pre-ticked
        // The admin unticks some: L4 keeps 4, L6 keeps 6.
        let ids = opts.body.preTicked.slice(0, name === "L4" ? 4 : 6);
        // On 20 Dec the L4 admin keeps the Clayton–Taylor match (which becomes a walkover).
        if (d.date === "2025-12-20" && name === "L4" && !ids.includes("worlds-2026-072")) ids = [...ids.slice(0, ids.length - 1), "worlds-2026-072"];
        const pub = await w.post("/darts/league/publish", { uid, code: L[name], day: d.day, matchIds: ids });
        assert.equal(pub.status, 200, JSON.stringify(pub.body));
        log.published[`${name}:${d.day}`] = ids;
      });
    }
    at(cut + MIN, () => w.tick(cut + MIN));
    at(cut + 30 * MIN, async () => {
      for (const [name, members] of [["L4", L4_MEMBERS], ["L6", L6_MEMBERS]]) {
        const view = await w.get(`/darts/league/${L[name]}/day/${d.day}?uid=${members[0][0]}`);
        assert.equal(view.status, 200, JSON.stringify(view.body));
        for (const [uid] of members) {
          // On the mixed day, Bex leaves her evening picks until after the afternoon locks.
          for (const m of view.body.matches) {
            if (uid === "a2" && d.date === "2025-12-29" && m.sessionName === "Evening") continue;
            const r = await w.post("/darts/pick", { uid, code: L[name], matchId: m.id, ...pickFor(uid, m) });
            assert.equal(r.status, 200, `${uid} #${m.no}: ${JSON.stringify(r.body)}`);
          }
        }
      }
    });
    for (const s of d.sessions) {
      at(s + MIN, () => w.tick(s + MIN));
      // Per-session lock and reveal, checked on the mixed day.
      if (d.date === "2025-12-29" && s === d.sessions[0]) {
        at(s + 5 * MIN, async () => {
          const view = await w.get(`/darts/league/${L.L4}/day/${d.day}?uid=a3`);
          const aft = view.body.matches.filter((m) => m.sessionName === "Afternoon");
          const eve = view.body.matches.filter((m) => m.sessionName === "Evening");
          log.sessionChecks.push({ view: view.body, aft, eve });
          for (const m of eve) log.rejected.push({ kind: "evening-before-lock", ...(await w.post("/darts/pick", { uid: "a2", code: L.L4, matchId: m.id, ...pickFor("a2", m) })) });
          log.rejected.push({ kind: "afternoon-after-lock", ...(await w.post("/darts/pick", { uid: "a2", code: L.L4, matchId: aft[0].id, ...pickFor("a2", aft[0]) })) });
        });
      }
    }
    for (const m of d.matches) {
      at(m.end + DRAW_LAG_MS + MIN, () => w.tick(m.end + DRAW_LAG_MS + MIN));
      at(m.end + DRAW_LAG_MS + 2 * MIN, async () => log.hold.push({ no: m.no, phase: "held", match: w.match(m.no) }));
      at(m.end + DRAW_LAG_MS + 12 * MIN, () => w.tick(m.end + DRAW_LAG_MS + 12 * MIN));
      at(m.end + DRAW_LAG_MS + 13 * MIN, async () => log.hold.push({ no: m.no, phase: "after", match: w.match(m.no) }));
    }
    // The vandal's match: the operator sets the right score.
    if (d.matches.some((m) => m.no === vandal.no)) {
      const t = byNo.get(vandal.no).end + 40 * MIN;
      at(t, async () => {
        const f = byNo.get(vandal.no);
        log.overrides.push({ before: w.match(vandal.no) });
        const nope = await w.post("/admin/darts/api/override", { event: "worlds", year: 2026, no: vandal.no, action: "result", s1: f.s1, s2: f.s2 });
        const bad = await w.post("/admin/darts/api/override", { event: "worlds", year: 2026, no: vandal.no, action: "result", s1: 9, s2: 0 }, { authorization: "Bearer test-admin-token-0123456789" });
        const ok = await w.post("/admin/darts/api/override", { event: "worlds", year: 2026, no: vandal.no, action: "result", s1: f.s1, s2: f.s2 }, { authorization: "Bearer test-admin-token-0123456789" });
        log.overrides.push({ nope, bad, ok, after: w.match(vandal.no) });
      });
    }
    const end = Math.max(...d.matches.map((m) => m.end)) + 30 * MIN;
    at(end, () => w.tick(end));
  }
  steps.sort((a, b) => a.t - b.t);
  for (const s of steps) { w.clock = Math.max(w.clock, s.t); await s.fn(); }
  REPLAY = { w, L, log, vandal };
  return REPLAY;
}

test("replay: 20 days settle in both leagues; the admin's days as they chose them, every other day in full", async () => {
  const { w, L, log } = await replay();
  for (const d of DAYS) {
    for (const name of ["L4", "L6"]) {
      const sel = w.kvJson(dselKey(L[name], d.day));
      assert.ok(sel, `${name} day ${d.day} published`);
      if (ADMIN_DAYS[name].includes(d.date)) {
        assert.equal(sel.source, "admin", `${name} day ${d.day} (${d.date}) source`);
        assert.deepEqual(sel.matchIds, log.published[`${name}:${d.day}`]);
      } else {
        assert.equal(sel.source, "auto", `${name} day ${d.day} (${d.date}) source`);
        // Every match that was played (a walkover drops out), and nothing before the cut-off.
        const played = d.matches.filter((m) => !m.walkover).map((m) => `worlds-2026-${String(m.no).padStart(3, "0")}`);
        for (const id of played) assert.ok(sel.matchIds.includes(id), `${name} day ${d.day} holds ${id}`);
      }
      assert.ok(w.kvJson(ddayKey(L[name], d.day)), `${name} day ${d.day} settled`);
    }
  }
  assert.equal(log.published["L4:2"].length, 4);
  assert.equal(w.kvJson(dselKey(L.L4, DAYS.find((x) => x.date === "2025-12-27").day)).source, "auto");
});

test("replay: per-session locks and reveals on the mixed R3/R4 night (29 Dec)", async () => {
  const { log } = await replay();
  const [c] = log.sessionChecks;
  assert.ok(c.aft.length && c.eve.length);
  assert.deepEqual([...new Set(c.view.matches.map((m) => m.roundLabel))].sort(), ["R3", "R4"]);
  assert.ok(c.view.matches.every((m) => m.needSets === 4));
  assert.deepEqual(c.view.sessions.map((s) => [s.label, s.locked]), [["AFTERNOON · 12:30", true], ["EVENING · 19:00", false]]);
  for (const m of c.aft) { assert.equal(m.locked, true); assert.ok(Array.isArray(c.view.mates[m.id])); }
  for (const m of c.eve) { assert.equal(m.locked, false); assert.deepEqual(Object.keys(c.view.mates[m.id]), ["count", "picked"]); assert.ok(!("a" in c.view.mates[m.id])); }
  const evening = log.rejected.filter((r) => r.kind === "evening-before-lock");
  assert.ok(evening.length > 0 && evening.every((r) => r.status === 200));
  const afternoon = log.rejected.find((r) => r.kind === "afternoon-after-lock");
  assert.deepEqual([afternoon.status, afternoon.body.error], [403, "picks are locked for this session"]);
});

test("replay: results count provisionally at once and are final after 5 unchanged minutes", async () => {
  const { log, vandal } = await replay();
  const first = log.hold.filter((h) => h.phase === "held" && h.no !== vandal.no);
  const after = log.hold.filter((h) => h.phase === "after" && h.no !== vandal.no);
  assert.equal(first.length, 126);
  for (const h of first) {
    const f = byNo.get(h.no);
    if (f.walkover) continue;
    assert.deepEqual([h.match.status, h.match.provisional, h.match.s1, h.match.s2], ["final", true, f.s1, f.s2], `#${h.no} provisional`);
  }
  for (const h of after) {
    const f = byNo.get(h.no);
    if (f.walkover) assert.equal(h.match.status, "walkover");
    else assert.deepEqual([h.match.status, h.match.s1, h.match.s2, h.match.provisional], ["final", f.s1, f.s2, undefined], `#${h.no} final`);
  }
});

test("replay: the Clayton walkover is void — in the league that played it, 0 for everyone", async () => {
  const { w, L } = await replay();
  const d = DAYS.find((x) => x.date === "2025-12-20");
  const sel = w.kvJson(dselKey(L.L4, d.day));
  assert.ok(sel.matchIds.includes("worlds-2026-072"));
  assert.deepEqual(w.kvJson(ddayKey(L.L4, d.day)).voided, ["worlds-2026-072"]);
  const view = await w.get(`/darts/league/${L.L4}/day/${d.day}?uid=a1`);
  const m = view.body.matches.find((x) => x.id === "worlds-2026-072");
  assert.deepEqual([m.status, m.void], ["walkover", true]);
  assert.deepEqual([view.body.myPicks[m.id].points, view.body.myPicks[m.id].void], [0, true]);
  for (const r of view.body.mates[m.id]) assert.equal(r.points, 0);
  const events = (await w.get(`/darts/league/${L.L4}/events?uid=a1`)).body.events;
  assert.deepEqual(events.filter((e) => e.type === "walkover_void").map((e) => e.matchIds), [["worlds-2026-072"]]);
});

test("replay: a vandal's illegal score is held, never settled; the operator's override wins and is logged", async () => {
  const { w, log, vandal } = await replay();
  const before = log.overrides[0].before;
  assert.deepEqual([before.status, before.held, before.heldReason], ["live", true, "illegal score"]);
  assert.ok(w.logs.some((l) => l.event === "darts.result.illegal" && l.no === vandal.no));
  const { nope, bad, ok, after } = log.overrides[1];
  assert.equal(nope.status, 404); // no token, no page
  assert.equal(bad.status, 400);  // an illegal override is refused too
  assert.equal(ok.status, 200);
  const f = byNo.get(vandal.no);
  assert.deepEqual([after.status, after.s1, after.s2, after.overridden], ["final", f.s1, f.s2, true]);
  const logged = [...w.kv.store.keys()].filter((k) => k.startsWith("dadmin:worlds:2026:"));
  assert.equal(logged.length, 1);
  assert.deepEqual(w.kvJson(logged[0]).after.result, { s1: f.s1, s2: f.s2 });
  assert.ok(w.logs.some((l) => l.event === "darts.override" && l.no === vandal.no));
});

test("replay: Tonight and Tournament tables, nightly podiums and the champion", async () => {
  const { w, L } = await replay();
  for (const [name, members] of [["L4", L4_MEMBERS], ["L6", L6_MEMBERS]]) {
    let prevTotals = null;
    for (const d of DAYS) {
      const t = await w.get(`/darts/league/${L[name]}/table?uid=${members[0][0]}&day=${d.day}`);
      assert.equal(t.status, 200);
      assert.equal(t.body.settled, true, `${name} day ${d.day}`);
      // Pip knows every result: 5 for each played (non-void) match.
      const sel = w.kvJson(dselKey(L[name], d.day));
      const played = sel.matchIds.filter((id) => !byNo.get(Number(id.slice(-3))).walkover).length;
      assert.equal(t.body.today.rows.find((r) => r.uid === PERFECT).points, 5 * played, `${name} day ${d.day} Pip`);
      assert.ok(t.body.podium.some((r) => r.uid === PERFECT && r.place === 1));
      // Running totals add up.
      const totals = Object.fromEntries(t.body.tournament.rows.map((r) => [r.uid, r.total]));
      if (prevTotals) for (const r of t.body.today.rows) assert.equal(totals[r.uid], prevTotals[r.uid] + r.points);
      prevTotals = totals;
    }
    const fin = await w.get(`/darts/league/${L[name]}/table?uid=${members[0][0]}`);
    assert.deepEqual(fin.body.champion.map((c) => c.nick), ["Pip"]);
    const events = (await w.get(`/darts/league/${L[name]}/events?uid=${members[0][0]}`)).body.events;
    assert.equal(events.filter((e) => e.type === "champion").length, 1);
    assert.equal(events.filter((e) => e.type === "day_settled").length, DAYS.length);
    assert.equal(events.filter((e) => e.type === "session_revealed").length, DAYS.reduce((s, d) => s + d.sessions.length, 0));
  }
});

test("replay: Wikipedia — the revision checked first, the page re-parsed only when it changed, our User-Agent", async () => {
  const { w } = await replay();
  assert.ok(w.calls.revisions > w.calls.parse);
  assert.ok(w.calls.parse > 100);
  assert.equal(w.calls.other, 0);
  assert.deepEqual([...w.uaSeen], ["PremOracle/1.12 (https://abigwood.github.io/prem-oracle/support.html)"]);
});

// ── leagues, flags, settings ─────────────────────────────────────────────

test("leagues: no matches-a-day setting — a perDay from builds 61–63 is accepted and ignored; a day opens in full once its draw is known; the admin may untick / re-tick (1 to all) until the cut-off, then it stands", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2025-12-09T12:00:00Z");
  await w.tick(w.clock);
  const c = await w.post("/darts/league", { uid: "s1", nickname: "Sam", event: "worlds", year: 2026 });
  assert.deepEqual([c.status, c.body.perDay, c.body.sport, c.body.event], [200, 8, "darts", "worlds"]);
  assert.equal((await w.post("/darts/league", { uid: "s2", nickname: "Sue", perDay: 5 })).status, 200);
  assert.equal((await w.post("/darts/league/settings", { uid: "nobody", code: c.body.code, perDay: 6 })).status, 403);
  const s = await w.post("/darts/league/settings", { uid: "s1", code: c.body.code, perDay: 6 });
  assert.deepEqual([s.status, s.body.perDay], [200, 8]);
  assert.equal((await w.get("/darts/event")).body.perDayChoices, undefined);
  await w.post("/darts/join", { uid: "s3", code: c.body.code, nick: "Gaz", nickname: "Gaz" });
  const d2 = DAYS.find((x) => x.date === "2025-12-13");
  // Open at once with every match (no admin action): a member can pick now.
  const view0 = await w.get(`/darts/league/${c.body.code}/day/${d2.day}?uid=s3`);
  assert.deepEqual([view0.body.selection.source, view0.body.matches.length, view0.body.dayNumber], ["auto", 8, 3]);
  const all = view0.body.selection.matchIds;
  assert.equal((await w.post("/darts/pick", { uid: "s3", code: c.body.code, matchId: all[7], a: 3, b: 1 })).status, 200);
  const opts = await w.get(`/darts/league/${c.body.code}/day/${d2.day}/options?uid=s1`);
  assert.deepEqual(opts.body.rule, { mode: "all", count: 8, choose: true, min: 1, max: 8 });
  assert.deepEqual([opts.body.preTicked.length, opts.body.canPublish, opts.body.canSwap], [8, false, true]);
  const pub = (ids) => w.post("/darts/league/publish", { uid: "s1", code: c.body.code, day: d2.day, matchIds: ids });
  assert.equal((await pub([])).status, 400);
  assert.equal((await w.post("/darts/league/publish", { uid: "s3", code: c.body.code, day: d2.day, matchIds: all.slice(0, 2) })).status, 403);
  // Untick to three: Gaz's pick on a removed match is dropped.
  const three = await pub(all.slice(0, 3));
  assert.deepEqual([three.status, three.body.source, three.body.matchIds.length], [200, "admin", 3]);
  assert.equal((await w.get(`/darts/league/${c.body.code}/day/${d2.day}?uid=s3`)).body.myPicks[all[7]], undefined);
  // Re-tick to five.
  const five = await pub(all.slice(0, 5));
  assert.deepEqual([five.status, five.body.matchIds.length], [200, 5]);
  // The cut-off passes and the tick runs: the admin's five stand (never topped up), and no more changes.
  await w.tick(d2.first - 2 * HOUR + MIN);
  assert.equal(w.kvJson(dselKey(c.body.code, d2.day)).matchIds.length, 5);
  assert.equal((await pub(all.slice(0, 2))).status, 409);
  const after = await w.get(`/darts/league/${c.body.code}/day/${d2.day}/options?uid=s1`);
  assert.deepEqual([after.body.canPublish, after.body.canSwap], [false, false]);
  // No Oracle event, ever.
  const events = (await w.get(`/darts/league/${c.body.code}/events?uid=s1`)).body.events;
  assert.equal(events.filter((e) => /oracle/.test(e.type)).length, 0);
  const meta = w.kv.meta.get(dleagueKey(c.body.code));
  assert.deepEqual(meta, { event: "worlds", year: 2026 });
});

test("Add darts to a football league: admin only, same members and nicknames; /darts/me offers it", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2026-12-08T12:00:00Z");
  const fb = await w.post("/league", { uid: "f1", nickname: "Gus", name: "Sunday Lot", competitions: ["PL"] });
  for (const [uid, nick] of [["f2", "Hal"], ["f3", "Ivy"]]) await w.post("/join", { uid, code: fb.body.code, nick, nickname: nick });
  assert.deepEqual((await w.get("/darts/me?uid=f1")).body.canAddDarts, [{ code: fb.body.code, name: "Sunday Lot", members: 3 }]);
  assert.equal((await w.post("/darts/league/link", { uid: "f2", code: fb.body.code })).status, 403);
  const link = await w.post("/darts/league/link", { uid: "f1", code: fb.body.code, perDay: 6 });
  assert.deepEqual([link.status, link.body.event, link.body.year, link.body.perDay, link.body.members], [200, "worlds", 2027, 8, 3]);
  const sum = await w.get(`/darts/league/${link.body.code}?uid=f3`);
  assert.deepEqual(sum.body.members.map((m) => m.nick).sort(), ["Gus", "Hal", "Ivy"]);
  assert.deepEqual(sum.body.skin, { header: "#16181D", accent: "#E2231A", accentDeep: "#A3140F", underline: "#A3140F", green: "#1A8F4A", background: "#F5F3EE" });
  const me = (await w.get("/darts/me?uid=f2")).body;
  assert.deepEqual([me.leagues[0].code, me.leagues[0].perDay, me.event.name, me.canAddDarts], [link.body.code, 8, "the Worlds", []]);
  // Football untouched; the code space is shared and each join refuses the other sport's code.
  assert.deepEqual(w.kvJson("user:f2").leagues, [fb.body.code]);
  assert.deepEqual((await w.post("/join", { uid: "z1", code: link.body.code, nick: "Zed" })).status, 404);
  assert.deepEqual((await w.post("/darts/join", { uid: "z1", code: fb.body.code, nick: "Zed" })).body.sport, "football");
});

test("/sports and /darts/event: what the app shows (no 'PDC', no venue), the credit, and 404s with the flag off", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2026-12-08T12:00:00Z");
  const sports = (await w.get("/sports")).body.sports;
  assert.deepEqual(sports.map((s) => s.id), ["football", "darts"]);
  assert.deepEqual([sports[1].emoji, sports[1].title, sports[1].event.name, sports[1].event.first], ["🎯", "Darts Oracle", "the Worlds", "2026-12-11"]);
  const ev = (await w.get("/darts/event")).body;
  assert.deepEqual(ev.credit, { text: "Draw & results: Wikipedia (CC BY-SA)", url: "https://www.wikipedia.org" });
  assert.deepEqual(ev.rounds.map((r) => r.needSets), [3, 3, 4, 4, 5, 6, 7]);
  const text = JSON.stringify([sports, ev]);
  for (const banned of ["PDC", "Paddy", "Alexandra", "Ally Pally", "wikipedia.org/wiki"]) assert.ok(!text.includes(banned), banned);
  assert.equal(currentOrNextEvent(Date.parse("2026-12-08T12:00:00Z")).year, 2027);
  // Flag off: the ordinary 404 everywhere.
  w.env.DARTS_ENABLED = undefined;
  const plain = await w.get("/no-such-path");
  for (const p of ["/sports", "/darts/event", "/darts/me?uid=x", "/admin/darts", "/admin/darts/api/matches"]) assert.deepEqual(await w.get(p), plain, p);
  for (const p of ["/darts/league", "/darts/pick", "/admin/darts/api/override"]) assert.deepEqual(await w.post(p, {}), plain, p);
});

test("darts cron: flag off does nothing; outside the window never polls; in the window 30 minutes idle, 2 in a session", async () => {
  const w = makeWorld();
  w.env.DARTS_ENABLED = undefined;
  await w.tick(Date.parse("2025-12-11T19:01:00Z"));
  assert.deepEqual(w.calls, { revisions: 0, parse: 0, other: 0 });
  w.env.DARTS_ENABLED = "on";
  await w.tick(Date.parse("2025-11-20T12:00:00Z")); // before last year's window (and this year's)
  assert.equal(w.calls.revisions, 0);
  await w.tick(Date.parse("2025-12-09T12:00:00Z"));
  await w.tick(Date.parse("2025-12-09T12:10:00Z")); // idle: not due
  assert.equal(w.calls.revisions, 1);
  await w.tick(Date.parse("2025-12-09T12:31:00Z"));
  assert.equal(w.calls.revisions, 2);
  await w.tick(Date.parse("2025-12-11T19:01:00Z"));
  await w.tick(Date.parse("2025-12-11T19:03:00Z")); // in a session: every 2 minutes
  assert.equal(w.calls.revisions, 4);
});

test("a day opens as its draw becomes known: each match as soon as both its players are known; picks for it open then; an unknown one can't be picked", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2025-12-27T09:00:00Z");
  const c = await w.post("/darts/league", { uid: "g1", nickname: "Gil", event: "worlds", year: 2026 });
  const d30 = DAYS.find((x) => x.date === "2025-12-30");
  const r4 = d30.matches;
  await w.tick(Date.parse("2025-12-28T18:00:00Z"));
  const partial = await w.get(`/darts/league/${c.body.code}/day/${d30.day}?uid=g1`);
  const knownNow = partial.body.matches.map((m) => m.no);
  assert.ok(knownNow.length > 0 && knownNow.length < r4.length, `known ${knownNow.length} of ${r4.length}`);
  assert.equal(partial.body.selection.source, "auto");
  const m0 = partial.body.matches[0];
  assert.equal((await w.post("/darts/pick", { uid: "g1", code: c.body.code, matchId: m0.id, a: 4, b: 2 })).status, 200);
  const unknown = r4.find((m) => !knownNow.includes(m.no));
  assert.equal((await w.post("/darts/pick", { uid: "g1", code: c.body.code, matchId: `worlds-2026-${String(unknown.no).padStart(3, "0")}`, a: 4, b: 2 })).status, 409);
  await w.tick(Date.parse("2025-12-30T08:00:00Z"));
  const full = await w.get(`/darts/league/${c.body.code}/day/${d30.day}?uid=g1`);
  assert.deepEqual(full.body.matches.map((m) => m.no).sort((a, b) => a - b), r4.map((m) => m.no).sort((a, b) => a - b));
  assert.ok(full.body.selection.version >= 2);
});

test("/sports: TENNIS_HOME=soon adds a Tennis placeholder after Darts (Oz colours, public names only) while every /tennis route stays off", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2026-12-08T12:00:00Z");
  w.env.TENNIS_HOME = "soon";
  const sports = (await w.get("/sports")).body.sports;
  assert.deepEqual(sports.map((s) => s.id), ["football", "darts", "tennis"]);
  assert.deepEqual(sports[2], { id: "tennis", name: "Tennis", emoji: "🎾", title: "Tennis Oracle",
    event: { event: "oz", year: 2027, name: "Oz", app: "Tennis Oracle", first: "2027-01-17", last: "2027-01-31", phase: "soon" },
    skin: { header: "#0B2A4A", accent: "#0092D3", underline: "#5BC2E7" } });
  for (const banned of ["Australian", "Melbourne", "Rod Laver", "Tennis Australia"]) assert.ok(!JSON.stringify(sports).includes(banned), banned);
  const plain = await w.get("/no-such-path");
  for (const p of ["/tennis/slams", "/tennis/me?uid=x", "/tennis/league/ABC/table"]) assert.deepEqual(await w.get(p), plain, p);
  // Gone after its last day; and /sports answers on TENNIS_HOME alone (darts off).
  w.clock = Date.parse("2027-02-01T12:00:00Z");
  assert.deepEqual((await w.get("/sports")).body.sports.map((s) => s.id), ["football", "darts"]);
  w.clock = Date.parse("2026-12-08T12:00:00Z");
  w.env.DARTS_ENABLED = undefined;
  assert.deepEqual((await w.get("/sports")).body.sports.map((s) => s.id), ["football", "tennis"]);
  w.env.TENNIS_HOME = "on";
  assert.deepEqual(await w.get("/sports"), plain);
});

test("settle: a day settles provisionally on its first results (tables as it stands, no podium), then final (podium, day_settled once)", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2025-12-09T12:00:00Z");
  const c = await w.post("/darts/league", { uid: "p1", nickname: "Pat", event: "worlds", year: 2026 });
  const d = DAYS.find((x) => x.date === "2025-12-14");
  await w.tick(d.first - 2 * HOUR + MIN);
  const view = await w.get(`/darts/league/${c.body.code}/day/${d.day}?uid=p1`);
  for (const m of view.body.matches) assert.equal((await w.post("/darts/pick", { uid: "p1", code: c.body.code, matchId: m.id, a: m.needSets, b: 0 })).status, 200);
  for (const s of d.sessions) await w.tick(s + MIN);
  const last = Math.max(...d.matches.map((m) => m.end));
  for (const m of [...d.matches].sort((a, b) => a.end - b.end)) await w.tick(m.end + DRAW_LAG_MS + MIN);
  const prov = await w.get(`/darts/league/${c.body.code}/table?uid=p1&day=${d.day}`);
  assert.deepEqual([prov.body.settled, prov.body.today.provisional, prov.body.podium, prov.body.dayNumber], [true, true, null, 4]);
  // A provisional score revised (an editor's fix): the day re-scores at once, on the next tick.
  const T = last + DRAW_LAG_MS + MIN;
  const before = w.kvJson(ddayKey(c.body.code, d.day)).points.p1;
  const snapK = dsnapKey("worlds", 2026);
  const snap = w.kvJson(snapK);
  const lastM = snap.matches.find((m) => m.provisional && view.body.matches.some((v) => v.id === m.id));
  assert.ok(lastM, "a provisional match in the day");
  const flip = (m) => ({ ...m, s1: m.s2, s2: m.s1, winner: m.winner === 1 ? 2 : 1 });
  w.kv.store.set(snapK, JSON.stringify({ ...snap, matches: snap.matches.map((m) => (m.id === lastM.id ? flip(m) : m)) }));
  await w.tick(T + 20_000);
  const revised = w.kvJson(ddayKey(c.body.code, d.day));
  assert.notEqual(revised.points.p1, before);
  assert.equal(revised.provisional, true);
  // …and vanished (back to live): the day is unsettled until it returns.
  w.kv.store.set(snapK, JSON.stringify({ ...snap, matches: snap.matches.map((m) => (m.id === lastM.id ? { ...m, status: "live", s1: null, s2: null, provisional: undefined } : m)) }));
  await w.tick(T + 40_000);
  assert.equal(w.kvJson(ddayKey(c.body.code, d.day)), null);
  w.kv.store.set(snapK, JSON.stringify(snap));
  await w.tick(T + 60_000);
  assert.equal(w.kvJson(ddayKey(c.body.code, d.day)).points.p1, before);
  const sum = await w.get(`/darts/league/${c.body.code}?uid=p1`);
  assert.equal(sum.body.days.find((x) => x.day === d.day).provisional, true);
  let events = (await w.get(`/darts/league/${c.body.code}/events?uid=p1`)).body.events;
  assert.equal(events.filter((e) => e.type === "day_settled" && e.day === d.day).length, 0);
  await w.tick(last + DRAW_LAG_MS + 7 * MIN);
  await w.tick(last + DRAW_LAG_MS + 9 * MIN);
  const fin = await w.get(`/darts/league/${c.body.code}/table?uid=p1&day=${d.day}`);
  assert.deepEqual([fin.body.today.provisional, !!fin.body.podium], [undefined, true]);
  await w.tick(last + DRAW_LAG_MS + 20 * MIN);
  events = (await w.get(`/darts/league/${c.body.code}/events?uid=p1`)).body.events;
  assert.equal(events.filter((e) => e.type === "day_settled" && e.day === d.day).length, 1);
});

test("Option A · an existing league's day published under the old rules stays open with its picks; the admin may change it until the cut-off", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2025-12-09T12:00:00Z");
  await w.tick(w.clock);
  const c = await w.post("/darts/league", { uid: "r1", nickname: "Ria", event: "worlds", year: 2026 });
  const code = c.body.code;
  await w.post("/darts/join", { uid: "r2", code, nick: "Rob", nickname: "Rob" });
  const d1 = DAYS[0];
  const ids = d1.matches.filter((m) => !m.walkover).map((m) => `worlds-2026-${String(m.no).padStart(3, "0")}`);
  w.kv.store.set(dselKey(code, d1.day), JSON.stringify({ matchIds: ids, source: "auto", version: 1, publishedAt: new Date(w.clock).toISOString() }));
  assert.equal((await w.post("/darts/pick", { uid: "r2", code, matchId: ids[0], a: 3, b: 0 })).status, 200);
  const view = await w.get(`/darts/league/${code}/day/${d1.day}?uid=r2`);
  assert.deepEqual([view.body.selection.source, view.body.matches.length, view.body.myPicks[ids[0]].a], ["auto", ids.length, 3]);
  const sum = await w.get(`/darts/league/${code}?uid=r1`);
  assert.deepEqual([sum.body.days[0].published, sum.body.days[0].source], [true, "auto"]);
  const opts = await w.get(`/darts/league/${code}/day/${d1.day}/options?uid=r1`);
  assert.deepEqual([opts.body.canPublish, opts.body.canSwap], [false, true]);
  const kept = await w.post("/darts/league/publish", { uid: "r1", code, day: d1.day, matchIds: ids.slice(0, 2) });
  assert.deepEqual([kept.status, kept.body.source], [200, "admin"]);
  assert.equal((await w.get(`/darts/league/${code}/day/${d1.day}?uid=r2`)).body.myPicks[ids[0]].a, 3, "a kept match keeps its picks");
});

test("25 · before a match locks the day view says WHO has picked it (uids), never what; after the lock the picks as before", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2025-12-09T12:00:00Z");
  await w.tick(w.clock);
  const c = await w.post("/darts/league", { uid: "w1", nickname: "Wyn", event: "worlds", year: 2026 });
  await w.post("/darts/join", { uid: "w2", code: c.body.code, nick: "Wil", nickname: "Wil" });
  const d1 = DAYS[0];
  const v = await w.get(`/darts/league/${c.body.code}/day/${d1.day}?uid=w1`);
  const m = v.body.matches[0];
  await w.post("/darts/pick", { uid: "w2", code: c.body.code, matchId: m.id, a: 3, b: 1 });
  const v2 = await w.get(`/darts/league/${c.body.code}/day/${d1.day}?uid=w1`);
  assert.deepEqual(v2.body.mates[m.id], { count: 1, picked: ["w2"] });
  assert.ok(!JSON.stringify(v2.body.mates).includes('"a"'), "no pick before the lock");
});

test("1.12.1 · 3: the admin's Delete league (the engine's /darts/league/delete) — a member can't; the admin's removes the league, its picks' league data and tables for everyone; nickname change works", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2025-12-09T12:00:00Z");
  await w.tick(w.clock);
  const c = await w.post("/darts/league", { uid: "a1", nickname: "Ada", name: "Oche Club", event: "worlds", year: 2026 });
  const code = c.body.code;
  await w.post("/darts/join", { uid: "b1", code, nick: "Bo", nickname: "Bo" });
  // Change my name in this league.
  const n = await w.post("/darts/league/nick", { uid: "b1", code, nick: "Bobby" });
  assert.equal(n.status, 200);
  assert.ok((await w.get(`/darts/league/${code}?uid=b1`)).body.members.some((m) => m.uid === "b1" && m.nick === "Bobby"));
  // A member's delete is refused; the league stands.
  const no = await w.post("/darts/league/delete", { uid: "b1", code });
  assert.ok(no.status >= 400 && no.status < 500, String(no.status));
  assert.equal((await w.get(`/darts/league/${code}?uid=a1`)).status, 200);
  // The admin's: gone for both.
  assert.equal((await w.post("/darts/league/delete", { uid: "a1", code })).status, 200);
  assert.equal((await w.get(`/darts/league/${code}?uid=a1`)).status, 404);
  for (const u of ["a1", "b1"]) assert.equal(((await w.get(`/darts/me?uid=${u}`)).body.leagues || []).some((l) => l.code === code), false);
  assert.equal([...w.env.KV.store.keys()].some((k) => k.includes(code) && /^darts|^dsel|^dday|day:|sel:/.test(k)), false);
});

// ─── 1.12.2 · A1 / A2: additive darts fields ──────────────────────────────────
import { parseCountries, looseKey } from "../src/darts/parse.js";
import { readFileSync } from "node:fs";
import { DARTS } from "../src/darts/leagues.js";

const LIVE_2027 = readFileSync(new URL("./fixtures/darts/worlds2027_2026-12-10_rev1390609022.wikitext", import.meta.url), "utf8");

test("A2 · the live 2027 page: every Schedule player gets a country from the participants list (NIR as listed)", () => {
  const p = parsePage(LIVE_2027, E27);
  assert.deepEqual(validateParse(p, E27), []);
  const players = new Set(p.schedule.flatMap((r) => [r.p1?.name, r.p2?.name]).filter(Boolean));
  assert.equal(players.size, 128);
  const missing = [...players].filter((n) => !p.countries[looseKey(n)]);
  assert.deepEqual(missing, [], "players without a country");
  const c = (n) => p.countries[looseKey(n)];
  assert.equal(c("Luke Littler"), "ENG");
  assert.equal(c("Daryl Gurney"), "NIR");          // the page says NIR; the app shows 🇬🇧
  assert.equal(c("Anton Ostlund"), "SWE");         // the Schedule's spelling; the list has Östlund
  assert.equal(c("William O’Connor"), "IRL");      // curly apostrophe in the Schedule
  assert.equal(c("Kam Weng Cheng"), "MAC");
  assert.equal(c("Max Hopp"), "GER");
  // ...and normalise puts it on each player, additive.
  const { matches } = normalise(p, E27, {}, {}, Date.parse("2026-12-10T12:00:00Z"));
  const first = matches.find((m) => m.p1?.name === "Joe Cullen");
  assert.equal(first.p1.country, "ENG");
  assert.ok(matches.filter((m) => m.p1 && m.p2).every((m) => /^[A-Z]{3}$/.test(m.p1.country) && /^[A-Z]{3}$/.test(m.p2.country)));
});

test("A2 · parseCountries: flagathlete links and plain names, PDCFlag txt/flag, a name listed with two codes is left out", () => {
  const w = `# {{flagathlete|[[Joe Cullen (darts player)|Joe Cullen]]|ENG}}
# {{flagathlete|[[Anton Östlund]]|SWE}}
# {{flagathlete|Plain Name|NED}}
# {{flagathlete|[[Two Codes]]|ENG}}
# {{flagathlete|[[Two Codes]]|SCO}}
| {{PDCFlag|txt=Templ Player|flag=WAL}} <!-- {{flagathlete|[[Hidden]]|USA}} -->`;
  const c = parseCountries(w);
  assert.equal(c[looseKey("Joe Cullen")], "ENG");
  assert.equal(c[looseKey("Anton Ostlund")], "SWE");
  assert.equal(c[looseKey("Plain Name")], "NED");
  assert.equal(c[looseKey("Templ Player")], "WAL");
  assert.equal(c[looseKey("Two Codes")], undefined);
  assert.equal(c[looseKey("Hidden")], undefined, "a commented-out entry");
  assert.equal(looseKey("William O'Connor"), looseKey("William O’Connor"));
  assert.equal(looseKey("Joe Cullen (darts player)"), looseKey("Joe Cullen"));
});

test("A2 · a parse saved before 1.12.2 (no countries) still normalises, with no country field", () => {
  const p = parsePage(PAGE_2027, E27);
  delete p.countries;
  const { matches } = normalise(p, E27, {}, {}, Date.parse("2026-12-08T12:00:00Z"));
  assert.ok(matches.length > 0);
  assert.ok(matches.every((m) => !("country" in (m.p1 || {})) && !("country" in (m.p2 || {}))));
});

test("A1 · darts' day summary counts the matches whose draw is out (drawn); 0 means 'Draw not out'", () => {
  const g = (ms) => ({ group: "s", lockUtc: "2099-01-01T00:00:00Z", ms });
  const known = { p1: { name: "A" }, p2: { name: "B" } }, tbd = { p1: null, p2: null };
  assert.equal(DARTS.daySummary([g([known, known]), g([known, tbd])], 0).drawn, 3);
  assert.equal(DARTS.daySummary([g([tbd, tbd])], 0).drawn, 0);
});

test("A1 · the league summary gives each settled day the asker's own points (myPoints); others' never", async () => {
  const { w, L } = await replay();
  const s = await w.get(`/darts/league/${L.L4}?uid=${PERFECT}`);
  assert.equal(s.status, 200);
  const settled = s.body.days.filter((d) => d.settled);
  assert.ok(settled.length > 0);
  for (const d of settled) {
    const t = await w.get(`/darts/league/${L.L4}/table?uid=${PERFECT}&day=${d.day}`);
    assert.equal(d.myPoints, t.body.today.rows.find((r) => r.uid === PERFECT).points, `day ${d.day}`);
  }
  assert.ok(s.body.days.every((d) => Number.isInteger(d.drawn)));
  // A non-member asking: no points of anyone's.
  const outsider = await w.get(`/darts/league/${L.L4}?uid=nobody-here`);
  assert.ok(outsider.status !== 200 || outsider.body.days.every((d) => d.myPoints === undefined));
});

test("A2 · last year's live page too: every player has a country, incl. a name inside {{ill|…}} (Darren Beveridge, SCO)", () => {
  const W26 = readFileSync(new URL("./fixtures/darts/worlds2026_live_rev1390551896.wikitext", import.meta.url), "utf8");
  const p = parsePage(W26, E26);
  const players = new Set(p.schedule.flatMap((r) => [r.p1?.name, r.p2?.name]).filter(Boolean));
  assert.equal(players.size, 128);
  assert.deepEqual([...players].filter((n) => !p.countries[looseKey(n)]), []);
  assert.equal(p.countries[looseKey("Darren Beveridge")], "SCO");
  assert.equal(p.countries[looseKey("Arno Merk")], "GER");
  assert.equal(p.countries[looseKey("Andreas Harrysson")], "SWE");
});

test("A2 · a parse saved by an older build (no countries) is read again once at the same revision, then not again", async () => {
  const w = makeWorld();
  const t = DAYS[0].first - 6 * HOUR;
  await w.tick(t);
  const key = "dparse:worlds:2026";
  const saved = w.kvJson(key);
  assert.ok(saved && "countries" in saved);
  delete saved.countries;                                  // as the build before 1.12.2 stored it
  w.kv.store.set(key, JSON.stringify(saved));
  const before = w.calls.parse;
  await w.tick(t + 31 * MIN);
  assert.equal(w.calls.parse, before + 1, "the stale parse was not read again");
  assert.ok("countries" in w.kvJson(key));
  assert.equal(w.kvJson(key).revid, saved.revid, "same revision");
  await w.tick(t + 62 * MIN);
  assert.equal(w.calls.parse, before + 1, "read again with countries already there");
});
