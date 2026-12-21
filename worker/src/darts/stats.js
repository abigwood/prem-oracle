// v1.12 darts: head to head (dartsapi.com, free key) and the Oracle forecast on
// the day view. History only: the free key's seven-day delay does not matter.
//
// Forecast inputs, in Adam's order of preference:
//   1. this event's averages — each player's 3-dart average in their previous
//      match at the Worlds, from Wikipedia's Schedule (the page we already parse);
//   2. failing that, their averages across their meetings, from the dartsapi
//      head-to-head, when it carries them.
// Neither (most first-round matches): no forecast; head to head alone.
//
// Fetching (on the darts cron tick, only while DARTSAPI_KEY is set): player ids
// and head-to-heads for matches in the next four days whose players are known.
// A pair is fetched once and refreshed at most daily; a player id at most weekly.
// At most 12 calls a tick and 45 a UTC day (the free key allows 50 a day, reset
// at 00:00 UTC — 21 Dec 2026; this said 500). Today's and tomorrow's matches go
// first. A 429 ends the tick and no call is made until its Retry-After has passed
// (it was retried every tick, 300+ refused calls a day); a 402 is recorded, not
// retried that day. A tick that makes no call writes nothing.
// Everything lives in one KV record per event-year: dstats:v1:<ev>:<year>.
import { forecast } from "./forecast.js";
import { nameKey } from "./parse.js";
import { dparseKey, dsnapKey } from "./ingest.js";

export const DARTSAPI_BASE = "https://api.dartsapi.com/v1";
const UA = "PremOracle/1.12 (https://abigwood.github.io/prem-oracle/support.html)";
const PER_TICK = 12;
const PER_DAY = 45;
const PAIR_TTL_MS = 24 * 3600e3;
const PID_TTL_MS = 7 * 24 * 3600e3;
const AHEAD_MS = 4 * 24 * 3600e3;
const SAMPLE_TTL_S = 7 * 24 * 3600;

export const dstatsKey = (ev, year) => `dstats:v1:${ev}:${year}`;
const pairKey = (a, b) => [nameKey(a), nameKey(b)].sort().join("|");
const getJ = (env, k) => env.KV.get(k, "json");

// --- reading: the day view ------------------------------------------------------

/**
 * Each player's average in their previous completed match at this event, before
 * match `no` (Schedule order: by date, then match number).
 */
export function previousAverage(schedule, name, no, date) {
  const k = nameKey(name);
  let best = null;
  for (const r of schedule || []) {
    if (r.no === no || r.s1 == null || r.walkover) continue;
    const before = r.date < date || (r.date === date && r.no < no);
    if (!before) continue;
    const avg = nameKey(r.p1?.name) === k ? r.a1 : nameKey(r.p2?.name) === k ? r.a2 : null;
    if (avg == null) continue;
    if (!best || r.date > best.date || (r.date === best.date && r.no > best.no)) best = { date: r.date, no: r.no, avg };
  }
  return best ? best.avg : null;
}

/** The h2h record for a match, oriented to its p1 / p2, or null. */
export function h2hFor(stats, m) {
  const e = stats?.pairs?.[pairKey(m.p1?.name, m.p2?.name)];
  if (!e || !Number.isInteger(e.meetings)) return null;
  const k1 = nameKey(m.p1.name), k2 = nameKey(m.p2.name);
  if (e.meetings === 0) return { meetings: 0, p1Wins: 0, p2Wins: 0, a1: null, a2: null };
  const w1 = e.wins?.[k1], w2 = e.wins?.[k2];
  if (!Number.isInteger(w1) || !Number.isInteger(w2)) return null;
  return { meetings: e.meetings, p1Wins: w1, p2Wins: w2, a1: e.avgs?.[k1] ?? null, a2: e.avgs?.[k2] ?? null };
}

/** Adds h2h and forecast to a day view's matches (the engine's enrichDay hook). */
export async function enrichDay(env, ev, year, body) {
  if (!body?.matches?.length) return body;
  const [parsed, stats] = await Promise.all([getJ(env, dparseKey(ev, year)), getJ(env, dstatsKey(ev, year))]);
  const schedule = parsed?.schedule || [];
  for (const m of body.matches) {
    if (!m.p1?.name || !m.p2?.name || m.status === "final" || m.status === "walkover") continue;
    const h = h2hFor(stats, m);
    if (h) m.h2h = { meetings: h.meetings, p1Wins: h.p1Wins, p2Wins: h.p2Wins };
    const date = m.tournamentDay || m.date;
    const w1 = previousAverage(schedule, m.p1.name, m.no, date), w2 = previousAverage(schedule, m.p2.name, m.no, date);
    let input = null;
    if (w1 != null && w2 != null) input = { avg1: w1, avg2: w2, basis: "Based on averages this week" };
    else if (h?.a1 != null && h?.a2 != null) input = { avg1: h.a1, avg2: h.a2, basis: "Based on averages in their meetings" };
    if (!input) continue;
    const f = forecast({ avg1: input.avg1, avg2: input.avg2, h2h: h, needSets: m.needSets });
    if (f) m.forecast = { ...f, basis: input.basis };
  }
  return body;
}

// --- fetching: the cron tick ----------------------------------------------------

/** One dartsapi head-to-head answer → { meetings, wins: {k1, k2}, avgs } or null (unreadable). */
export function readH2H(json, id1, id2, k1, k2) {
  const d = json?.data && typeof json.data === "object" && !Array.isArray(json.data) ? json.data : json;
  const meetings = Number.isInteger(d?.meetings) ? d.meetings : null;
  const matches = Array.isArray(d?.matches) ? d.matches : [];
  if (meetings == null) return null;
  if (meetings === 0) return { meetings: 0, wins: { [k1]: 0, [k2]: 0 }, avgs: null };
  const idOf = (x) => x?.player_id ?? x?.id ?? null;
  let w1 = 0, w2 = 0;
  for (const m of matches) {
    const w = idOf(m?.winner);
    if (w === id1) w1++; else if (w === id2) w2++;
  }
  // When the meetings list is only a page, a per-player won count is the better source.
  const players = Array.isArray(d?.players) ? d.players : [];
  const pOf = (id) => players.find((p) => idOf(p) === id) || null;
  const won = (p) => [p?.won, p?.wins, p?.record?.won].find((x) => Number.isInteger(x));
  const p1 = pOf(id1), p2 = pOf(id2);
  if (won(p1) != null && won(p2) != null) { w1 = won(p1); w2 = won(p2); }
  if (w1 + w2 === 0) return null;
  // The live answer (checked 7 Dec 2026): data.players[] { player_id, wins, average,
  // meetings_with_average, best_average, … }. Their average across the meetings is
  // `average` (null when none of the meetings had one); never best_average.
  const avg = (p) => {
    if (!p) return null;
    for (const v of [p.average, p.three_dart_avg, p.average?.three_dart, p.average?.value]) {
      if (v != null && typeof v !== "object" && Number.isFinite(Number(v)) && Number(v) >= 40 && Number(v) <= 130) return Number(v);
    }
    return null;
  };
  const a1 = avg(p1), a2 = avg(p2);
  return { meetings, wins: { [k1]: w1, [k2]: w2 }, avgs: a1 != null && a2 != null ? { [k1]: a1, [k2]: a2 } : null };
}

/** The dartsapi player id for a name: an exact (folded) name match, else the only result, else null. */
export function pickPlayer(json, name) {
  const items = Array.isArray(json?.data) ? json.data : Array.isArray(json?.players) ? json.players : Array.isArray(json?.items) ? json.items : [];
  const k = nameKey(name);
  const exact = items.filter((p) => nameKey(p?.name) === k);
  if (exact.length === 1) return exact[0].player_id ?? exact[0].id ?? null;
  return items.length === 1 ? items[0].player_id ?? items[0].id ?? null : null;
}

/** The stats pass for one event-year. Returns a small summary for the tick's log. */
export async function statsTick(env, e, nowMs, { fetchImpl = fetch, log = (x) => console.log(JSON.stringify(x)) } = {}) {
  if (!env.DARTSAPI_KEY) return { status: "no-key" };
  const snap = await getJ(env, dsnapKey(e.key, e.year));
  if (!snap?.matches?.length) return { status: "no-snapshot" };
  const key = dstatsKey(e.key, e.year);
  const stats = (await getJ(env, key)) || { pids: {}, pairs: {}, budget: null };
  const today = new Date(nowMs).toISOString().slice(0, 10);
  if (stats.budget?.date !== today) stats.budget = { date: today, n: 0, blocked: null };
  const upto = new Date(nowMs + AHEAD_MS).toISOString().slice(0, 10);
  const wanted = snap.matches.filter((m) => m.p1?.name && m.p2?.name && m.status !== "final" && m.status !== "walkover"
    && (m.tournamentDay || m.date) >= today && (m.tournamentDay || m.date) <= upto)
    .sort((a, b) => String(a.tournamentDay || a.date).localeCompare(String(b.tournamentDay || b.date)) || a.no - b.no);
  let calls = 0, stop = null;
  const call = async (path) => {
    if (stats.budget.blocked) { stop = "plan"; return null; }   // the free key doesn't reach it: not again today
    if (stats.budget.retryAt && nowMs < stats.budget.retryAt) { stop = "rate"; return null; }
    if (calls >= PER_TICK) { stop = "tick"; return null; }
    if (stats.budget.n >= PER_DAY) { stop = "day"; return null; }
    calls++; stats.budget.n++;
    const r = await fetchImpl(`${DARTSAPI_BASE}${path}`, { headers: { authorization: `Bearer ${env.DARTSAPI_KEY}`, accept: "application/json", "user-agent": UA } });
    if (r.status === 429) {
      stop = "rate";
      const after = Number(r.headers.get("retry-after"));
      stats.budget.retryAt = nowMs + (Number.isFinite(after) && after > 0 ? after : 60) * 1000;
      log({ event: "darts.stats.rate_limited", retryAfter: r.headers.get("retry-after") });
      return null;
    }
    if (r.status === 402) { stats.budget.blocked = path.split("?")[0]; log({ event: "darts.stats.plan", path: path.split("?")[0] }); return { status: 402 }; }
    if (!r.ok) { log({ event: "darts.stats.http", status: r.status, path: path.split("?")[0] }); return { status: r.status }; }
    return { status: 200, json: await r.json() };
  };
  const pid = async (name) => {
    const k = nameKey(name);
    const have = stats.pids[k];
    if (have && nowMs - have.at < PID_TTL_MS) return have.id;
    const r = await call(`/players?q=${encodeURIComponent(name)}&limit=5`);
    if (!r) return undefined;
    const id = r.status === 200 ? pickPlayer(r.json, name) : null;
    stats.pids[k] = { id, at: nowMs };
    return id;
  };
  let fetched = 0;
  for (const m of wanted) {
    if (stop) break;
    const pk = pairKey(m.p1.name, m.p2.name);
    const have = stats.pairs[pk];
    if (have && nowMs - have.at < PAIR_TTL_MS) continue;
    const id1 = await pid(m.p1.name); if (stop || id1 === undefined) break;
    const id2 = await pid(m.p2.name); if (stop || id2 === undefined) break;
    if (!id1 || !id2) { stats.pairs[pk] = { meetings: null, at: nowMs, err: "player not found" }; continue; }
    const r = await call(`/head-to-head?player_id=${encodeURIComponent(id1)}&opponent_id=${encodeURIComponent(id2)}&limit=200`);
    if (!r) break;
    const k1 = nameKey(m.p1.name), k2 = nameKey(m.p2.name);
    const h = r.status === 200 ? readH2H(r.json, id1, id2, k1, k2) : null;
    if (r.status === 200 && !(await env.KV.get("dapi:sample:h2h"))) {
      // One raw answer kept a week, to check the documented shape against the real one.
      await env.KV.put("dapi:sample:h2h", JSON.stringify({ at: new Date(nowMs).toISOString(), pair: [m.p1.name, m.p2.name], body: r.json }).slice(0, 20000), { expirationTtl: SAMPLE_TTL_S });
    }
    stats.pairs[pk] = h ? { ...h, at: nowMs } : { meetings: null, at: nowMs, err: r.status === 200 ? "unreadable" : `http ${r.status}` };
    fetched++;
  }
  if (calls) await env.KV.put(key, JSON.stringify(stats));
  const out = { status: "ok", calls, fetched, wanted: wanted.length, dayCalls: stats.budget.n, stop };
  if (calls) log({ event: "darts.stats.tick", event_key: e.key, year: e.year, ...out });
  return out;
}
