// v1.12 tennis, Phase 2a: leagues, the admin's day selection, picks, scoring
// and tables — an AO 2026 full replay through the real worker (fetch +
// scheduled), with six fake members, a time-sliced ESPN feed, the real
// LeagueRegistrar and PickStore Durable Objects over SQLite, and KV shimmed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";
import { kvShim } from "./notify_harness.mjs";
import { registrarNamespace } from "./registrar_harness.mjs";
import { pickNamespace } from "./slots_harness.mjs";
import { TENNIS_CRON } from "../src/tennis/ingest.js";
import { normaliseScoreboard } from "../src/tennis/normalise.js";
import { dayLock, score, setsWon } from "../src/tennis/logic.js";
import { placeRows, todayTable, tournamentTable, podium, champions } from "../src/tennis/tables.js";
import { tselKey, tdayKey, tpicksKey, tleagueKey } from "../src/tennis/leagues.js";

const RAW = readFileSync(new URL("./fixtures/tennis/ao2026_espn_trimmed.json", import.meta.url), "utf8");
const FINAL = normaliseScoreboard(JSON.parse(RAW), "ao", 2026); // the results as they ended
const byId = new Map(FINAL.matches.map((m) => [m.id, m]));
const HOUR = 3_600_000;
const MIN = 60_000;
const MATCH_MS = 2 * HOUR; // a match is "in progress" for two hours after its start
const DAYS = [...new Set(FINAL.matches.map((m) => m.day))].sort((a, b) => a - b);
const dayMatches = (d) => FINAL.matches.filter((m) => m.day === d);
const LOCK = Object.fromEntries(DAYS.map((d) => [d, Date.parse(dayLock(dayMatches(d)))]));
const LAST_START = Object.fromEntries(DAYS.map((d) => [d, Math.max(...dayMatches(d).map((m) => Date.parse(m.startUtc)))]));
const find = (a, b) => FINAL.matches.find((m) => `${m.p1?.name}|${m.p2?.name}`.includes(a) && `${m.p1?.name}|${m.p2?.name}`.includes(b));
const DJOKOVIC_MENSIK = find("Djokovic", "Mensik").id;
const INGLIS_OSAKA = find("Inglis", "Osaka").id;

/**
 * The ESPN feed as it would have read at `t`: a match not yet started is
 * scheduled (no score), one started < 2h ago is in progress, after that it is
 * final. A round's players are known once every match of the round before (in
 * that draw) has finished. A walkover shows as scheduled until `walkovers[id]`.
 */
function feedAt(t, walkovers) {
  const f = JSON.parse(RAW);
  const groups = f.events[0].groupings;
  const finishedRound = (slug, round) => groups.find((g) => g.grouping.slug === slug).competitions
    .filter((c) => Number(c.round.id) === round).every((c) => Date.parse(c.date.replace("Z", ":00Z")) + MATCH_MS <= t);
  for (const g of groups) {
    for (const c of g.competitions) {
      const round = Number(c.round.id);
      if (round > 7) continue;
      const start = Date.parse(c.date.replace("Z", ":00Z"));
      const isWalkover = c.status.type.name === "STATUS_WALKOVER";
      const woAt = walkovers[c.id];
      const known = round === 1 || finishedRound(g.grouping.slug, round - 1);
      const scheduled = isWalkover ? !(woAt != null && t >= woAt) : t < start;
      if (scheduled || (!isWalkover && t < start + MATCH_MS)) {
        c.status = { type: scheduled ? { name: "STATUS_SCHEDULED", state: "pre" } : { name: "STATUS_IN_PROGRESS", state: "in" } };
        for (const x of c.competitors) { x.winner = false; delete x.linescores; }
      }
      if (!known) for (const x of c.competitors) { delete x.athlete; delete x.curatedRank; }
    }
  }
  return JSON.stringify(f);
}

function makeWorld({ walkovers = {} } = {}) {
  const kv = kvShim();
  const env = { KV: kv, TENNIS_ENABLED: "on", LEAGUE_REGISTRAR: registrarNamespace(), ALLOWED_ORIGIN: "https://abigwood.github.io" };
  env.PICK_STORE = pickNamespace(env);
  const w = { env, kv, clock: Date.parse("2026-01-10T00:00:00Z"), walkovers, espnCalls: 0 };
  const realNow = Date.now;
  const realFetch = globalThis.fetch;
  w.run = async (fn) => {
    Date.now = () => w.clock;
    globalThis.fetch = async (url) => {
      if (String(url).startsWith("https://site.api.espn.com/")) { w.espnCalls++; return new Response(feedAt(w.clock, w.walkovers)); }
      throw new Error(`unexpected fetch ${url}`);
    };
    try { return await fn(); } finally { Date.now = realNow; globalThis.fetch = realFetch; }
  };
  w.req = (method, path, body) => w.run(async () => {
    const r = await worker.fetch(new Request(`https://w.test${path}`, method === "GET" ? {} : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env);
    return { status: r.status, body: await r.json() };
  });
  w.get = (path) => w.req("GET", path);
  w.post = (path, body) => w.req("POST", path, body);
  w.tick = (t) => { w.clock = t; return w.run(async () => {
    const jobs = [];
    await worker.scheduled({ cron: TENNIS_CRON, scheduledTime: t }, env, { waitUntil: (p) => jobs.push(p) });
    await Promise.all(jobs);
  }); };
  w.kvJson = (key) => { const v = kv.store.get(key); return v == null ? null : JSON.parse(v); };
  return w;
}

// The six fake members and how they pick.
const NICKS = { t1: "Ace", t2: "Birch", t3: "Cedar", t4: "Dune", t5: "Echo", t6: "Fern" };
const need = (m) => (m.bestOf === 5 ? 3 : 2);
const seedOf = (p) => p?.seed ?? 999;
const favouriteIsP1 = (m) => seedOf(m.p1) <= seedOf(m.p2);
const STRATEGY = {
  t1: (m) => (favouriteIsP1(m) ? { a: need(m), b: 0 } : { a: 0, b: need(m) }),                  // favourite, straight sets
  t2: (m) => { const fin = byId.get(m.id); const r = setsWon(fin); return fin.status === "final" ? r : { a: need(m), b: 0 }; }, // knows the result
  t3: (m) => (favouriteIsP1(m) ? { a: need(m) - 1, b: need(m) } : { a: need(m), b: need(m) - 1 }), // underdog in a decider
  t4: (m) => STRATEGY.t3(m),                                                                       // Cedar's twin: always tied
  t5: (m) => (favouriteIsP1(m) ? { a: need(m), b: 1 } : { a: 1, b: need(m) }),                    // favourite, one set dropped (odd days only)
  t6: () => ({ a: 2, b: 1 }),                                                                       // p1 in three (joins on day 5); invalid for men → rejected
};
const ADMIN_PUBLISHES = new Set([1, 2, 4, 6]); // days 3, 5, 7 forgotten → the Oracle at the cut-off

let REPLAY; // shared by the replay tests below
async function replay() {
  if (REPLAY) return REPLAY;
  const w = makeWorld({ walkovers: { [DJOKOVIC_MENSIK]: LOCK[9] - 3 * HOUR, [INGLIS_OSAKA]: LOCK[7] - 4 * HOUR } });
  const log = { publish: {}, rejected: [], preLockViews: {}, postLockViews: {}, swaps: {}, tickTimes: [] };
  w.clock = Date.parse("2026-01-12T00:00:00Z");
  const created = await w.post("/tennis/league", { uid: "t1", nickname: "Ace", name: "Replay Club", slam: "ao", year: 2026 });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const code = created.body.code;
  for (const uid of ["t2", "t3", "t4", "t5"]) {
    const j = await w.post("/tennis/join", { uid, code, nick: NICKS[uid], nickname: NICKS[uid] });
    assert.equal(j.status, 200, JSON.stringify(j.body));
  }
  // The opening week: the hourly poll fetches the draw.
  await w.tick(Date.parse("2026-01-14T00:00:00Z"));
  const members = () => ["t1", "t2", "t3", "t4", "t5", ...(log.fernJoined ? ["t6"] : [])];
  const pickAll = async (day) => {
    const view = await w.get(`/tennis/league/${code}/day/${day}?uid=t1`);
    for (const uid of members()) {
      if (uid === "t5" && day % 2 === 0) continue; // Echo forgets even days
      for (const m of view.body.matches) {
        const r = await w.post("/tennis/pick", { uid, code, matchId: m.id, ...STRATEGY[uid](m) });
        if (r.status !== 200) log.rejected.push({ day, uid, matchId: m.id, status: r.status, error: r.body.error });
      }
    }
  };
  for (const day of DAYS) {
    const L = LOCK[day];
    if (day === 5) {
      w.clock = L - 7 * HOUR;
      const j = await w.post("/tennis/join", { uid: "t6", code, nick: "Fern", nickname: "Fern" });
      assert.equal(j.status, 200);
      log.fernJoined = true;
    }
    await w.tick(L - 6 * HOUR);                      // auto-publish R16+ days once their matches are known
    if (day >= 8) { w.clock = L - 5 * HOUR; await pickAll(day); } // early birds on the auto days
    if (ADMIN_PUBLISHES.has(day)) {
      w.clock = L - 5 * HOUR;
      const opts = await w.get(`/tennis/league/${code}/day/${day}/options?uid=t1`);
      assert.equal(opts.status, 200);
      // The admin keeps the Oracle's men, swaps the last women's pick for the next women's match.
      const pre = opts.body.preTicked;
      const spare = opts.body.matches.filter((m) => m.draw === "W" && !pre.includes(m.id) && m.status === "scheduled")
        .sort((a, b) => (Math.min(a.p1?.seed ?? 999, a.p2?.seed ?? 999) - Math.min(b.p1?.seed ?? 999, b.p2?.seed ?? 999)) || a.startUtc.localeCompare(b.startUtc))[0];
      const ids = [...pre.slice(0, 5), spare.id];
      const pub = await w.post("/tennis/league/publish", { uid: "t1", code, day, matchIds: ids });
      assert.equal(pub.status, 200, JSON.stringify(pub.body));
      log.publish[day] = { ids, preTicked: pre };
    }
    await w.tick(L - 2 * HOUR + MIN);                // the cut-off: the Oracle publishes forgotten days
    w.clock = L - 90 * MIN;
    await pickAll(day);
    if (day === 4) {
      // A swap after the cut-off, before the lock: picks on the swapped-out match are dropped.
      w.clock = L - 60 * MIN;
      const sel = w.kvJson(tselKey(code, day));
      const out = sel.matchIds[0];
      const spare = dayMatches(day).find((m) => !sel.matchIds.includes(m.id) && m.draw === byId.get(out).draw);
      const before = w.kvJson(tpicksKey("ao", 2026, out));
      const swap = await w.post("/tennis/league/publish", { uid: "t1", code, day, matchIds: [...sel.matchIds.slice(1), spare.id] });
      log.swaps[day] = { out, in: spare.id, status: swap.status, body: swap.body, pickersBefore: Object.keys(before || {}).length, after: w.kvJson(tpicksKey("ao", 2026, out)) };
      await pickAll(day);
    }
    log.preLockViews[day] = await w.get(`/tennis/league/${code}/day/${day}?uid=t2`);
    await w.tick(L + MIN);                           // the lock: reveal
    log.postLockViews[day] = await w.get(`/tennis/league/${code}/day/${day}?uid=t2`);
    w.clock = L + 2 * MIN;
    const m0 = log.postLockViews[day].body.matches[0];
    log.rejected.push({ day, uid: "t2", afterLock: true, ...(await w.post("/tennis/pick", { uid: "t2", code, matchId: m0.id, ...STRATEGY.t2(m0) })) });
    await w.tick(LAST_START[day] + MATCH_MS + 5 * MIN); // results in: settle
  }
  REPLAY = { w, code, log };
  return REPLAY;
}

// ── the replay ───────────────────────────────────────────────────────────

test("replay: 15 days settle; the selection rules — admin (days 1, 2, 4, 6), Oracle at the cut-off (3, 5, 7), auto (8–15)", async () => {
  const { w, code, log } = await replay();
  for (const day of DAYS) {
    const sel = w.kvJson(tselKey(code, day));
    assert.ok(sel, `day ${day} published`);
    const want = day <= 7 ? (ADMIN_PUBLISHES.has(day) ? "admin" : "oracle") : "auto";
    assert.equal(sel.source, want, `day ${day} source`);
    if (day <= 7) assert.equal(sel.matchIds.length, 6, `day ${day}`);
    assert.ok(w.kvJson(tdayKey(code, day)), `day ${day} settled`);
  }
  // R16 and later: every match of the day (day 9 loses the walkover → 7).
  assert.deepEqual(DAYS.filter((d) => d >= 8).map((d) => w.kvJson(tselKey(code, d)).matchIds.length), [8, 7, 4, 4, 2, 2, 1, 1]);
  // Admin days are exactly what was published (day 4 then swapped).
  for (const day of [1, 2, 6]) assert.deepEqual(w.kvJson(tselKey(code, day)).matchIds, log.publish[day].ids);
  // Oracle days are the autoPick at the cut-off.
  const events = (await w.get(`/tennis/league/${code}/events?uid=t3`)).body.events;
  assert.deepEqual(events.filter((e) => e.type === "day_oracle_published").map((e) => e.day), [3, 5, 7]);
  assert.deepEqual(events.filter((e) => e.type === "day_published").map((e) => e.day), [1, 2, 4, 6]);
  assert.deepEqual(events.filter((e) => e.type === "day_auto_published").map((e) => e.day), [8, 9, 10, 11, 12, 13, 14, 15]);
  assert.deepEqual(events.filter((e) => e.type === "day_revealed").map((e) => e.day), DAYS);
  assert.deepEqual(events.filter((e) => e.type === "day_settled").map((e) => e.day), DAYS);
  // Oracle events tell the admin and the members; the cut-off is lock − 2h.
  const o3 = events.find((e) => e.type === "day_oracle_published" && e.day === 3);
  assert.deepEqual(o3.notify, ["admin", "members"]);
  assert.equal(o3.cutOffUtc, new Date(LOCK[3] - 2 * HOUR).toISOString());
  assert.ok(Date.parse(o3.at) >= LOCK[3] - 2 * HOUR && Date.parse(o3.at) < LOCK[3]);
  assert.equal(w.espnCalls > 30, true);
});

test("replay: the Djokovic–Mensik walkover (day 9, before the lock) leaves the R16 day; its picks are dropped; admin told", async () => {
  const { w, code } = await replay();
  const sel = w.kvJson(tselKey(code, 9));
  assert.ok(!sel.matchIds.includes(DJOKOVIC_MENSIK));
  assert.deepEqual(sel.replaced.map((r) => [r.out, r.in]), [[DJOKOVIC_MENSIK, null]]);
  const events = (await w.get(`/tennis/league/${code}/events?uid=t1`)).body.events;
  const wo = events.filter((e) => e.type === "walkover_replaced");
  assert.equal(wo.length, 1);
  assert.deepEqual([wo[0].day, wo[0].replaced, wo[0].notify], [9, [{ out: DJOKOVIC_MENSIK, in: null }], ["admin"]]);
  assert.ok(Date.parse(wo[0].at) < LOCK[9]);
  // Members had picked it at the 6h tick (8 matches published); those picks are gone.
  assert.deepEqual(w.kvJson(tpicksKey("ao", 2026, DJOKOVIC_MENSIK)), {});
  assert.deepEqual(w.kvJson(tdayKey(code, 9)).voided, []);
});

test("replay: a pick after the lock is rejected on every day; picks before it are valid only per draw", async () => {
  const { log } = await replay();
  const late = log.rejected.filter((r) => r.afterLock);
  assert.equal(late.length, 15);
  for (const r of late) assert.deepEqual([r.status, r.body.error], [403, "picks are locked for this day"]);
  // Fern's "2-1" is a women's pick: on men's matches it is rejected, nothing else is.
  const early = log.rejected.filter((r) => !r.afterLock);
  assert.ok(early.length > 0);
  for (const r of early) {
    assert.equal(r.uid, "t6");
    assert.equal(byId.get(r.matchId).draw, "M");
    assert.deepEqual([r.status, r.error], [400, "pick 3-0, 3-1 or 3-2 either way"]);
  }
});

test("replay: mates' picks are hidden before the lock (counts only) and revealed at it", async () => {
  const { log } = await replay();
  for (const day of DAYS) {
    const pre = log.preLockViews[day].body;
    assert.equal(pre.locked, false);
    for (const [id, v] of Object.entries(pre.mates)) {
      assert.deepEqual(Object.keys(v), ["count"], `day ${day} ${id}`);
      assert.ok(v.count >= 4);
    }
    assert.ok(Object.keys(pre.myPicks).length > 0);
    assert.ok(Object.values(pre.myPicks).every((p) => p.points === undefined));
    const post = log.postLockViews[day].body;
    assert.equal(post.locked, true);
    assert.equal(post.revealed, true);
    for (const rows of Object.values(post.mates)) {
      assert.ok(Array.isArray(rows));
      assert.ok(rows.some((r) => r.nick === "Cedar" && r.a != null));
      assert.ok(!rows.some((r) => r.uid === "t2")); // your own pick is in myPicks, not mates
    }
  }
});

test("replay: a swap before the lock drops picks on the swapped-out match", async () => {
  const { log, w, code } = await replay();
  const s = log.swaps[4];
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.deepEqual([s.body.swapped, s.body.out, s.body.in], [true, [s.out], [s.in]]);
  assert.equal(s.pickersBefore, 4); // Ace, Birch, Cedar, Dune (Echo skips even days; Fern joins on day 5)
  assert.deepEqual(s.after, {});
  assert.ok(w.kvJson(tselKey(code, 4)).matchIds.includes(s.in));
  const events = (await w.get(`/tennis/league/${code}/events?uid=t1`)).body.events;
  assert.equal(events.find((e) => e.type === "day_swapped").droppedPicks, s.pickersBefore);
});

/** The tables, worked out independently from the final results and the stored picks. */
function expected(w, code) {
  const people = Object.entries(NICKS).map(([uid, nick]) => ({ uid, nick }));
  const days = [];
  for (const day of DAYS) {
    const sel = w.kvJson(tselKey(code, day));
    const points = Object.fromEntries(people.map((p) => [p.uid, 0]));
    const exact = Object.fromEntries(people.map((p) => [p.uid, 0]));
    for (const id of sel.matchIds) {
      const picks = w.kvJson(tpicksKey("ao", 2026, id)) || {};
      for (const p of people) {
        if (!picks[p.uid]) continue;
        const s = score(picks[p.uid], byId.get(id));
        points[p.uid] += s.points;
        if (s.exact) exact[p.uid] += 1;
      }
    }
    days.push({ day, points, exact });
  }
  return { people, days };
}

test("replay: Today and Tournament tables, movement, every daily podium and the champion", async () => {
  const { w, code } = await replay();
  const { people, days } = expected(w, code);
  let prevPlaces = null;
  for (const day of DAYS) {
    const t = await w.get(`/tennis/league/${code}/table?uid=t4&day=${day}`);
    assert.equal(t.status, 200);
    const exp = days.find((d) => d.day === day);
    // Today.
    const today = Object.fromEntries(t.body.today.rows.map((r) => [r.uid, r]));
    const onTheDay = people.filter((p) => day >= 5 || p.uid !== "t6"); // Fern joins on day 5
    for (const p of onTheDay) assert.equal(today[p.uid].points, exp.points[p.uid], `day ${day} ${p.nick}`);
    assert.deepEqual(t.body.today.rows, todayTable(onTheDay, exp.points, exp.exact));
    // Birch knows every result: 5 a match on every non-void match.
    const sel = w.kvJson(tselKey(code, day));
    const scorable = sel.matchIds.filter((id) => byId.get(id).status === "final").length;
    assert.equal(today.t2.points, 5 * scorable, `day ${day} Birch`);
    // Cedar and Dune pick alike: always the same points and a shared place, shown with "=".
    assert.equal(today.t3.points, today.t4.points);
    assert.equal(today.t3.place, today.t4.place);
    assert.equal(today.t3.placeLabel, `=${today.t3.place}`);
    // Echo forgets even days.
    if (day % 2 === 0) assert.equal(today.t5.points, 0);
    // Fern isn't on a day's table before she joined (day 5).
    if (day < 5) assert.equal(today.t6, undefined);
    // Podium: everyone placed 1st–3rd on the day; ties share a place.
    assert.deepEqual(t.body.podium, podium(t.body.today.rows));
    assert.ok(t.body.podium.length >= 3);
    assert.equal(t.body.podium[0].uid === "t2" || t.body.podium[0].place === 1, true);
    assert.ok(t.body.podium.some((r) => r.uid === "t2" && r.place === 1));
    // Tournament: running totals and movement against the previous settled day.
    const totals = Object.fromEntries(people.map((p) => [p.uid, days.filter((d) => d.day <= day).reduce((s, d) => s + d.points[p.uid], 0)]));
    const placed = placeRows(people.map((p) => ({ ...p, total: totals[p.uid] })), "total");
    const places = Object.fromEntries(placed.map((r) => [r.uid, r.place]));
    for (const r of t.body.tournament.rows) {
      assert.equal(r.total, totals[r.uid], `day ${day} total ${r.nick}`);
      assert.equal(r.place, places[r.uid]);
      if (prevPlaces) {
        const moveBy = prevPlaces[r.uid] - r.place;
        assert.deepEqual([r.move, r.moveBy], [moveBy > 0 ? "up" : moveBy < 0 ? "down" : "same", moveBy], `day ${day} move ${r.nick}`);
      } else assert.equal(r.move, "new");
    }
    assert.equal(t.body.tournament.previousDay, day === 1 ? null : day - 1);
    prevPlaces = places;
    // Champion only once the final day has settled.
    if (day < 15) assert.equal(t.body.champion, null);
  }
  const fin = await w.get(`/tennis/league/${code}/table?uid=t1`);
  assert.equal(fin.body.day, 15);
  assert.deepEqual(fin.body.champion.map((c) => c.nick), ["Birch"]);
  assert.deepEqual(fin.body.champion, champions(tournamentTable(people, days, 15).rows));
  const events = (await w.get(`/tennis/league/${code}/events?uid=t1`)).body.events;
  const champ = events.filter((e) => e.type === "champion");
  assert.equal(champ.length, 1);
  assert.deepEqual([champ[0].day, champ[0].champions.map((c) => c.nick)], [15, ["Birch"]]);
  // Each settled day's event carries that day's podium.
  for (const day of DAYS) {
    const ev = events.find((e) => e.type === "day_settled" && e.day === day);
    const t = await w.get(`/tennis/league/${code}/table?uid=t1&day=${day}`);
    assert.deepEqual(ev.podium, t.body.podium);
  }
});

test("replay: retirements in the selection are void — 0 for everyone, shown as void", async () => {
  const { w, code } = await replay();
  const voidDays = DAYS.filter((d) => w.kvJson(tdayKey(code, d)).voided.length);
  assert.ok(voidDays.length >= 1); // e.g. Djokovic–Musetti QF (retired)
  for (const day of voidDays) {
    const settled = w.kvJson(tdayKey(code, day));
    for (const id of settled.voided) assert.ok(["retired", "walkover"].includes(byId.get(id).status));
    const view = await w.get(`/tennis/league/${code}/day/${day}?uid=t2`);
    for (const id of settled.voided) {
      const m = view.body.matches.find((x) => x.id === id);
      assert.equal(m.void, true);
      for (const r of view.body.mates[id]) assert.equal(r.points, 0);
      if (view.body.myPicks[id]) assert.deepEqual([view.body.myPicks[id].points, view.body.myPicks[id].void], [0, true]);
    }
  }
  const qf = find("Djokovic", "Musetti");
  assert.ok(w.kvJson(tdayKey(code, qf.day)).voided.includes(qf.id));
});

// ── the after-lock walkover ──────────────────────────────────────────────

test("walkover AFTER the lock (Djokovic–Mensik, day 9): the match stays, is void, scores 0 for everyone", async () => {
  const w = makeWorld({ walkovers: { [DJOKOVIC_MENSIK]: LOCK[9] + 30 * MIN } });
  w.clock = LOCK[9] - 30 * HOUR;
  const { body: { code } } = await w.post("/tennis/league", { uid: "a1", nickname: "Ash", slam: "ao", year: 2026 });
  await w.post("/tennis/join", { uid: "a2", code, nick: "Bay" });
  await w.tick(LOCK[9] - 6 * HOUR);
  const sel = w.kvJson(tselKey(code, 9));
  assert.equal(sel.matchIds.length, 8);
  assert.ok(sel.matchIds.includes(DJOKOVIC_MENSIK));
  w.clock = LOCK[9] - HOUR;
  for (const uid of ["a1", "a2"]) assert.equal((await w.post("/tennis/pick", { uid, code, matchId: DJOKOVIC_MENSIK, a: 3, b: 0 })).status, 200);
  await w.tick(LOCK[9] + MIN);
  await w.tick(LOCK[9] + 35 * MIN);
  const after = w.kvJson(tselKey(code, 9));
  assert.equal(after.matchIds.length, 8);
  assert.deepEqual(after.voided, [DJOKOVIC_MENSIK]);
  assert.deepEqual(after.replaced, []);
  const events = (await w.get(`/tennis/league/${code}/events?uid=a1`)).body.events;
  assert.deepEqual(events.filter((e) => e.type === "walkover_void").map((e) => [e.day, e.matchIds]), [[9, [DJOKOVIC_MENSIK]]]);
  assert.equal(events.filter((e) => e.type === "walkover_replaced").length, 0);
  await w.tick(LAST_START[9] + MATCH_MS + 5 * MIN);
  const settled = w.kvJson(tdayKey(code, 9));
  assert.ok(settled.voided.includes(DJOKOVIC_MENSIK));
  const view = await w.get(`/tennis/league/${code}/day/9?uid=a1`);
  assert.deepEqual([view.body.myPicks[DJOKOVIC_MENSIK].points, view.body.myPicks[DJOKOVIC_MENSIK].void], [0, true]);
  assert.equal(view.body.mates[DJOKOVIC_MENSIK][0].points, 0);
});

// ── publishing rules ─────────────────────────────────────────────────────

test("publish: exactly 6, all that day, none started, admin only, before the cut-off; swaps until the lock", async () => {
  const w = makeWorld();
  w.clock = LOCK[2] - 30 * HOUR;
  const { body: { code } } = await w.post("/tennis/league", { uid: "p1", nickname: "Pat", slam: "ao", year: 2026 });
  await w.post("/tennis/join", { uid: "p2", code, nick: "Quin" });
  await w.tick(LOCK[2] - 10 * HOUR);
  w.clock = LOCK[2] - 5 * HOUR;
  const opts = (await w.get(`/tennis/league/${code}/day/2/options?uid=p1`)).body;
  assert.deepEqual([opts.rule, opts.canPublish, opts.canSwap, opts.preTicked.length, opts.matches.length], [{ mode: "admin", count: 6 }, true, false, 6, 56]);
  assert.equal((await w.get(`/tennis/league/${code}/day/2/options?uid=p2`)).status, 403);
  const six = opts.preTicked;
  const pub = (body) => w.post("/tennis/league/publish", { uid: "p1", code, day: 2, ...body });
  assert.equal((await pub({ matchIds: six.slice(0, 5) })).status, 400);
  assert.equal((await pub({ matchIds: [...six, opts.matches.find((m) => !six.includes(m.id)).id] })).status, 400);
  assert.equal((await pub({ matchIds: [...six.slice(0, 5), dayMatches(1)[0].id] })).status, 400); // not that day
  assert.equal((await w.post("/tennis/league/publish", { uid: "p2", code, day: 2, matchIds: six })).status, 403);
  assert.equal((await pub({ day: 9, matchIds: six })).status, 409); // an "all" day: nothing to choose
  assert.equal((await pub({ matchIds: six })).status, 200);
  assert.deepEqual((await pub({ matchIds: six })).body.unchanged, true);
  // After the cut-off a swap is still allowed (it is published), until the lock.
  w.clock = LOCK[2] - HOUR;
  const other = opts.matches.find((m) => !six.includes(m.id) && Date.parse(m.startUtc) > w.clock).id;
  const swap = await pub({ matchIds: [...six.slice(1), other] });
  assert.equal(swap.status, 200);
  w.clock = LOCK[2];
  assert.deepEqual([(await pub({ matchIds: six })).status, (await pub({ matchIds: six })).body.error], [409, "this day has locked"]);
  // A first publish after the cut-off is refused: the Oracle chooses.
  w.clock = LOCK[3] - 90 * MIN;
  await w.tick(LOCK[3] - 3 * HOUR); // index refresh, nothing published yet
  w.clock = LOCK[3] - 90 * MIN;
  const late = await w.post("/tennis/league/publish", { uid: "p1", code, day: 3, matchIds: (await w.get(`/tennis/league/${code}/day/3/options?uid=p1`)).body.preTicked });
  assert.deepEqual([late.status, late.body.cutOffUtc], [409, new Date(LOCK[3] - 2 * HOUR).toISOString()]);
  // A started match can't be chosen (a match moved earlier than the lock would show it).
  assert.equal((await w.post("/tennis/pick", { uid: "p2", code, matchId: six[0], a: 3, b: 0 })).status, 409); // swapped out of day 2
});

test("picks: members only, the league's published matches only, validated per draw", async () => {
  const w = makeWorld();
  w.clock = LOCK[1] - 30 * HOUR;
  const { body: { code } } = await w.post("/tennis/league", { uid: "q1", nickname: "Ria", slam: "ao", year: 2026 });
  await w.tick(LOCK[1] - 10 * HOUR);
  w.clock = LOCK[1] - 3 * HOUR;
  const opts = (await w.get(`/tennis/league/${code}/day/1/options?uid=q1`)).body;
  await w.post("/tennis/league/publish", { uid: "q1", code, day: 1, matchIds: opts.preTicked });
  const men = byId.get(opts.preTicked[0]);
  const women = byId.get(opts.preTicked[5]);
  assert.deepEqual([men.draw, women.draw], ["M", "W"]);
  const pick = (body) => w.post("/tennis/pick", { uid: "q1", code, ...body });
  assert.equal((await pick({ matchId: men.id, a: 3, b: 2 })).status, 200);
  assert.equal((await pick({ matchId: men.id, a: 2, b: 1 })).status, 400);
  assert.equal((await pick({ matchId: women.id, a: 2, b: 1 })).status, 200);
  assert.equal((await pick({ matchId: women.id, a: 3, b: 0 })).status, 400);
  const notChosen = dayMatches(1).find((m) => !opts.preTicked.includes(m.id)).id;
  assert.equal((await pick({ matchId: notChosen, a: 3, b: 0 })).status, 409);
  assert.equal((await w.post("/tennis/pick", { uid: "stranger", code, matchId: men.id, a: 3, b: 0 })).status, 403);
  assert.equal((await pick({ matchId: "nope", a: 3, b: 0 })).status, 404);
  // The stored pick is the latest (PickStore, ordered).
  assert.equal((await pick({ matchId: men.id, a: 0, b: 3 })).status, 200);
  assert.deepEqual(w.kvJson(tpicksKey("ao", 2026, men.id)).q1.a, 0);
});

// ── "Add tennis" to a football league ────────────────────────────────────

test("Add tennis: the football admin creates a linked tennis league with the same members and nicknames; they can leave it", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2026-12-07T12:00:00Z");
  const fb = await w.post("/league", { uid: "f1", nickname: "Gus", name: "Sunday Lot", competitions: ["PL"] });
  assert.equal(fb.status, 200, JSON.stringify(fb.body));
  const football = fb.body.code;
  for (const [uid, nick] of [["f2", "Hal"], ["f3", "Ivy"], ["f4", "Jo"]]) {
    const j = await w.post("/join", { uid, code: football, nick, nickname: nick });
    assert.equal(j.status, 200, JSON.stringify(j.body));
  }
  const meBefore = await w.get("/me?uid=f2");
  // Only the admin may add tennis.
  assert.equal((await w.post("/tennis/league/link", { uid: "f2", code: football })).status, 403);
  // /tennis/me offers the admin their football league.
  const offer = await w.get("/tennis/me?uid=f1");
  assert.deepEqual(offer.body.canAddTennis, [{ code: football, name: "Sunday Lot", members: 4 }]);
  assert.deepEqual([offer.body.slam.slam, offer.body.slam.year], ["ao", 2027]);
  const link = await w.post("/tennis/league/link", { uid: "f1", code: football });
  assert.equal(link.status, 200, JSON.stringify(link.body));
  const tcode = link.body.code;
  assert.deepEqual([link.body.slam, link.body.year, link.body.linkedFrom, link.body.members, link.body.name], ["ao", 2027, football, 4, "Sunday Lot"]);
  assert.notEqual(tcode, football);
  // Idempotent.
  const again = await w.post("/tennis/league/link", { uid: "f1", code: football });
  assert.deepEqual([again.body.existing, again.body.code], [true, tcode]);
  assert.deepEqual((await w.get("/tennis/me?uid=f1")).body.canAddTennis, []);
  // Same members, same nicknames, through the registrar-backed roster.
  const summary = await w.get(`/tennis/league/${tcode}?uid=f3`);
  assert.equal(summary.status, 200);
  assert.deepEqual(summary.body.members.map((m) => m.nick).sort(), ["Gus", "Hal", "Ivy", "Jo"]);
  assert.deepEqual([summary.body.owner, summary.body.isAdmin, summary.body.linkedFrom], ["f1", false, football]);
  const tme = await w.get("/tennis/me?uid=f3");
  assert.deepEqual(tme.body.leagues.map((l) => [l.code, l.linkedFrom]), [[tcode, football]]);
  // Football is untouched: the same /me, the same roster.
  assert.deepEqual(await w.get("/me?uid=f2"), meBefore);
  assert.deepEqual(w.kvJson("user:f3").leagues, [football]);
  assert.deepEqual(w.kvJson("user:f3").tennisLeagues, [tcode]);
  // A member leaves the tennis league only.
  const left = await w.post("/tennis/league/leave", { uid: "f3", code: tcode });
  assert.equal(left.status, 200, JSON.stringify(left.body));
  assert.deepEqual((await w.get(`/tennis/league/${tcode}?uid=f1`)).body.members.map((m) => m.nick).sort(), ["Gus", "Hal", "Jo"]);
  assert.deepEqual(w.kvJson("user:f3").leagues, [football]);
  assert.deepEqual(w.kvJson("user:f3").tennisLeagues, []);
  assert.ok(w.kvJson("user:f3").recovery);
  assert.equal((await w.get(`/state?code=${football}&uid=f3&appVersion=1.11.0`)).status, 200);
  // Nicknames stay unique per league: a newcomer can't take "Hal" in the tennis league.
  const clash = await w.post("/tennis/join", { uid: "z9", code: tcode, nick: "Hal" });
  assert.equal(clash.status, 409);
  // And rejoining under their own name works.
  assert.equal((await w.post("/tennis/join", { uid: "f3", code: tcode, nick: "Ivy" })).status, 200);
});

test("one invite-code space, two sports: each join route refuses the other sport's code", async () => {
  const w = makeWorld();
  w.clock = Date.parse("2026-12-07T12:00:00Z");
  const fb = (await w.post("/league", { uid: "k1", nickname: "Kit", competitions: ["PL"] })).body.code;
  const tn = (await w.post("/tennis/league", { uid: "k1" })).body.code;
  assert.notEqual(fb, tn);
  // A 1.11 app typing a tennis code into football /join: "league not found", nothing written.
  const before = w.kvJson("user:k2");
  const j = await w.post("/join", { uid: "k2", code: tn, nick: "Lou" });
  assert.deepEqual([j.status, j.body.error], [404, "league not found"]);
  assert.deepEqual(w.kvJson("user:k2"), before);
  const t = await w.post("/tennis/join", { uid: "k2", code: fb, nick: "Lou" });
  assert.deepEqual([t.status, t.body.sport], [409, "football"]);
  // Football reads never see the tennis league.
  assert.deepEqual((await w.get("/me?uid=k1")).body.leagues, [fb]);
  assert.equal((await w.get(`/state?code=${tn}&uid=k1&appVersion=1.11.0`)).status, 404);
  // Same account, same recovery code for both sports.
  assert.equal((await w.get("/tennis/me?uid=k1")).body.recovery, (await w.get("/me?uid=k1")).body.recovery);
  assert.ok(w.kvJson(tleagueKey(tn)));
  assert.equal(w.kvJson(`league:${tn}`), null);
});

test("flag off: every tennis league route is the ordinary 404", async () => {
  const w = makeWorld();
  w.env.TENNIS_ENABLED = undefined;
  const plain = await w.get("/no-such-path");
  for (const p of ["/tennis/me?uid=x", "/tennis/league/ABCDEF?uid=x", "/tennis/league/ABCDEF/table?uid=x", "/tennis/league/ABCDEF/day/1?uid=x", "/tennis/league/ABCDEF/day/1/options?uid=x", "/tennis/league/ABCDEF/events?uid=x"]) {
    assert.deepEqual(await w.get(p), plain, p);
  }
  for (const p of ["/tennis/league", "/tennis/league/link", "/tennis/join", "/tennis/league/leave", "/tennis/league/nick", "/tennis/league/kick", "/tennis/league/publish", "/tennis/pick"]) {
    assert.deepEqual(await w.post(p, { uid: "x", code: "ABCDEF" }), plain, p);
  }
  assert.equal(w.kv.counts.put, 0);
});

// TENNIS_REPLAY_SUMMARY=1 prints the replay's final table (for the report).
test("replay summary (printed only on request)", { skip: !process.env.TENNIS_REPLAY_SUMMARY }, async () => {
  const { w, code } = await replay();
  const fin = (await w.get(`/tennis/league/${code}/table?uid=t1`)).body;
  const lines = [`champion: ${fin.champion.map((c) => `${c.nick} (${c.total})`).join(", ")}`];
  lines.push(`tournament: ${fin.tournament.rows.map((r) => `${r.placeLabel} ${r.nick} ${r.total} ${r.move}`).join(" · ")}`);
  for (const day of DAYS) {
    const t = (await w.get(`/tennis/league/${code}/table?uid=t1&day=${day}`)).body;
    const sel = w.kvJson(tselKey(code, day));
    lines.push(`day ${String(day).padStart(2)} ${sel.source.padEnd(6)} ${String(sel.matchIds.length).padStart(2)} games${t.today.voided.length ? `, ${t.today.voided.length} void` : ""} | podium ${t.podium.map((r) => `${r.placeLabel} ${r.nick} ${r.points}`).join(", ")}`);
  }
  console.log(lines.join("\n"));
});
