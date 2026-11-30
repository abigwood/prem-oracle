/**
 * v1.10 Slice D — the few facts the new League, My Picks, Who's in and Results
 * screens need that /state did not already carry. Pure functions over data
 * state() has already read: no extra KV reads. Every field is 1.10-only and is
 * stripped for a 1.9 app (forLegacyClient).
 */
import { computePodiumTotals, groupByPeriod, periodOf, roundComplete, slateFixtures } from "./logic.js";
import { competitionOfFixture } from "./competitions.js";

/** "PL MW14 · ELC MW19": the official rounds a round slot is made of, in kick-off order. */
export function officialRoundsOf(list) {
  const seen = new Map();
  for (const match of [...(list || [])].sort((a, b) => (Date.parse(a.startAt) || 0) - (Date.parse(b.startAt) || 0))) {
    const comp = competitionOfFixture(match.id);
    if (!comp || match.matchday == null) continue;
    const key = `${comp} MW${match.matchday}`;
    if (!seen.has(key)) seen.set(key, comp);
  }
  // Premier League first, then the Championship — how the prototype names them.
  const order = (key) => (key.startsWith("PL ") ? 0 : 1);
  return [...seen.keys()].sort((a, b) => order(a) - order(b) || a.localeCompare(b, "en", { numeric: true })).join(" · ");
}

/** { <slot>: "PL MW14 · ELC MW19" } for every round slot a mixed league has. */
export function slotRoundsFor(byPeriod, isSlot) {
  const out = {};
  for (const [period, list] of byPeriod) if (isSlot(period)) out[period] = officialRoundsOf(list);
  return out;
}

/** The settled round that most recently finished, or null. */
export function latestSettledPeriod(fixtures, slatesByPeriod = {}, keyOf = periodOf) {
  let best = null;
  let bestEnd = -Infinity;
  for (const [period, all] of groupByPeriod(fixtures, keyOf)) {
    const round = slateFixtures(slatesByPeriod[period] || null, all);
    if (!roundComplete(round)) continue;
    const end = Math.max(...round.map((m) => Date.parse(m.startAt) || 0));
    if (end > bestEnd) { bestEnd = end; best = { period, end, first: Math.min(...round.map((m) => Date.parse(m.startAt) || 0)) }; }
  }
  return best;
}

const olympic = (a, b) => (b.gold - a.gold) || (b.silver - a.silver) || (b.bronze - a.bronze);

function ranked(members, totals) {
  const rows = members.map((m) => {
    const t = totals[m.uid] || { gold: 0, silver: 0, bronze: 0 };
    return { uid: m.uid, nick: m.nick, gold: t.gold, silver: t.silver, bronze: t.bronze, podiums: t.gold + t.silver + t.bronze };
  });
  rows.sort((a, b) => olympic(a, b) || a.nick.localeCompare(b.nick));
  for (const row of rows) {
    row.rank = rows.filter((o) => olympic(o, row) < 0).length + 1;
    row.tied = rows.filter((o) => olympic(o, row) === 0).length > 1;
  }
  return rows;
}

/**
 * The Trophy cabinet as a table: every member, Olympic order (golds, then
 * silvers, then bronzes), with movement since the round before the latest
 * settled one — so it changes only when a round settles. A member who was not
 * in the league for that round is NEW (movement null).
 */
export function cabinetTable(members, fixtures, picksByMatch, slatesByPeriod = {}, keyOf = periodOf) {
  const now = ranked(members, computePodiumTotals(members, fixtures, picksByMatch, slatesByPeriod, keyOf));
  const last = latestSettledPeriod(fixtures, slatesByPeriod, keyOf);
  if (!last) return { rows: now.map((r) => ({ ...r, movement: null })), settledPeriod: null };
  const before = fixtures.filter((m) => keyOf(m) !== last.period);
  const prev = ranked(members, computePodiumTotals(members, before, picksByMatch, slatesByPeriod, keyOf));
  const prevRank = new Map(prev.map((r) => [r.uid, r.rank]));
  return {
    settledPeriod: last.period,
    rows: now.map((r) => {
      const member = members.find((m) => m.uid === r.uid);
      const isNew = !!member?.since && member.since > last.first;
      return { ...r, movement: isNew ? null : prevRank.get(r.uid) - r.rank };
    }),
  };
}

/**
 * Who has picked each fixture this league is asking about — WHO, never what.
 * Only fixtures not yet finished; only current members; a pick made before a
 * rescheduled game's void does not count.
 */
export function pickedByFor(fixtureIds, matchList, picksByMatch, members) {
  const out = {};
  const byId = new Map(matchList.map((m) => [String(m.id), m]));
  for (const id of fixtureIds) {
    const match = byId.get(String(id));
    if (!match || match.result || String(match.status || "").toLowerCase() === "complete") continue;
    const stored = picksByMatch[String(id)] || picksByMatch[id] || {};
    out[id] = members.filter((m) => {
      const pick = stored[m.uid];
      if (!pick || pick.p1 == null || pick.p2 == null) return false;
      if (Number.isFinite(match.pickAfter) && !(Number(pick.ts) > match.pickAfter)) return false;
      return true;
    }).map((m) => m.uid);
  }
  return out;
}
