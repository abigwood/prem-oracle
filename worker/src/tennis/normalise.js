// v1.12 tennis: ESPN scoreboard → our match records.
//
// Main-draw men's and women's singles only (round.id 1–7; qualifying is 11/12/14
// in the same grouping, doubles and mixed are their own groupings). Scores come
// from linescores plus status ONLY — the notes text is never parsed (Phase 0:
// it is truncated or drops the unfinished set on retirements).
import { SLAMS, espnEventId, tournamentDate, dayNumber } from "./slams.js";
import { dayLock, picksForDay } from "./logic.js";

const DRAWS = { "mens-singles": "M", "womens-singles": "W" };
// From the draw, never from format.regulation.periods: that field follows the
// endpoint (5 on /atp/, 3 on /wta/) rather than the match.
export const BEST_OF = { M: 5, W: 3 };

/** ESPN status → scheduled | live | final | retired | walkover. */
export function normaliseStatus(status, competitors = []) {
  const name = String(status?.type?.name || "");
  const state = status?.type?.state;
  if (name === "STATUS_RETIRED") return "retired";
  if (name === "STATUS_WALKOVER" || /WITHDRAW|FORFEIT|CANCEL/.test(name)) return "walkover";
  if (name === "STATUS_FINAL") return "final";
  if (state === "in") return "live";
  if (state === "post") {
    // An unrecognised finished state: a result with sets is a final, one without is void.
    return competitors.some((c) => (c.linescores || []).length) ? "final" : "walkover";
  }
  return "scheduled";
}

/** Three-letter country code from the flag URL (…/countries/500/chi.png → "CHI"). */
export function countryFromFlag(href) {
  const m = /\/countries\/\d+\/([a-z]{3})\.png/i.exec(String(href || ""));
  return m ? m[1].toUpperCase() : null;
}

function player(c) {
  if (!c?.athlete) return null;
  const seed = c.curatedRank?.current;
  return {
    espnId: String(c.id),
    name: c.athlete.displayName || c.athlete.fullName || null,
    country: countryFromFlag(c.athlete.flag?.href),
    seed: Number.isInteger(seed) && seed > 0 ? seed : null,
  };
}

const num = (v) => (Number.isFinite(v) ? v : null);

/** One match. `ctx` = { slam, year, timeZone }. Returns null for anything not main-draw singles. */
export function normaliseMatch(c, draw, ctx) {
  const round = Number(c?.round?.id);
  if (!(round >= 1 && round <= 7)) return null;
  const comps = Array.isArray(c.competitors) ? c.competitors : [];
  const one = comps.find((x) => x.order === 1) ?? comps[0];
  const two = comps.find((x) => x.order === 2) ?? comps.find((x) => x !== one);
  const status = normaliseStatus(c.status, comps);
  const la = one?.linescores || [];
  const lb = two?.linescores || [];
  const sets = [];
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    sets.push({ a: num(la[i]?.value) ?? 0, b: num(lb[i]?.value) ?? 0, tbA: num(la[i]?.tiebreak), tbB: num(lb[i]?.tiebreak) });
  }
  const startMs = Date.parse(c.date || c.startDate || "");
  const startUtc = Number.isFinite(startMs) ? new Date(startMs).toISOString() : null;
  // Slam-local date, with the rollover: a start before 05:00 is the previous day's.
  const tournamentDay = startUtc ? tournamentDate(startMs, ctx.slam) : null;
  const done = status === "final" || status === "retired" || status === "walkover";
  return {
    id: String(c.id), slam: ctx.slam, year: ctx.year, draw, round, bestOf: BEST_OF[draw],
    startUtc, tournamentDay, day: tournamentDay ? dayNumber(ctx.slam, ctx.year, tournamentDay) : null,
    court: c.venue?.court || null,
    p1: player(one), p2: player(two),
    status, sets,
    winner: done ? (one?.winner === true ? 1 : two?.winner === true ? 2 : null) : null,
  };
}

/** The whole slam-year from one scoreboard response, sorted by start then id. */
export function normaliseScoreboard(feed, slamKey, year) {
  const slam = SLAMS[slamKey];
  const eventId = espnEventId(slamKey, year);
  const event = (feed?.events || []).find((e) => e.id === eventId);
  if (!slam || !event) return null;
  const ctx = { slam: slamKey, year, timeZone: slam.timeZone };
  const matches = [];
  for (const g of event.groupings || []) {
    const draw = DRAWS[g?.grouping?.slug];
    if (!draw) continue;
    for (const c of g.competitions || []) {
      const m = normaliseMatch(c, draw, ctx);
      if (m) matches.push(m);
    }
  }
  matches.sort((x, y) => (x.startUtc || "~").localeCompare(y.startUtc || "~") || x.id.localeCompare(y.id));
  return { slam: slamKey, year, eventId, name: event.name, matches };
}

/** The per-day index: one row per tournament day that has matches. */
export function dayIndex(matches) {
  const days = new Map();
  for (const m of matches) {
    if (m.day == null) continue;
    if (!days.has(m.day)) days.set(m.day, []);
    days.get(m.day).push(m);
  }
  return [...days.entries()].sort((a, b) => a[0] - b[0]).map(([day, ms]) => ({
    day, date: ms[0].tournamentDay,
    M: ms.filter((m) => m.draw === "M").length, W: ms.filter((m) => m.draw === "W").length,
    rounds: [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b),
    lockUtc: dayLock(ms), rule: picksForDay(ms),
    finished: ms.filter((m) => m.status !== "scheduled" && m.status !== "live").length,
  }));
}
