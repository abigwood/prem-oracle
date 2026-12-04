// The season read's picks snapshot (Adam, 4 Dec 2026).
//
// WHY. The season /state read every fixture's `picks:<id>` key — ~380 KV reads
// for a Premier League league, more for a mixed one — and took 3–8s in
// production. The answer only ever reads the picks of fixtures that have
// KICKED OFF (the tables, podiums, cabinet, reveals) and of the open line-up
// (who has picked). The rest are read and thrown away.
//
// WHAT. One snapshot per competition, `picksnap:v1:<COMP>`: the stored picks of
// every fixture that locked at least SETTLE_MS ago, each recorded with the
// kick-off it was frozen at. A season read takes a fixture's picks from the
// snapshot only while that fixture STILL has that kick-off and is still locked;
// anything else it needs — a fixture that only just locked, one rescheduled
// since, the open line-up, a snapshot that is missing, stale or malformed — it
// reads live, exactly as before. So the picks it computes from are the same
// picks, and the answer is the same answer, byte for byte.
//
// WHY IT IS SAFE TO FREEZE. A pick write is refused once its fixture is locked
// ("predictions are locked"), and only a pick made BEFORE kick-off ever counts
// (pickValid: ts < kick-off). So a locked fixture's picks cannot change — unless
// it is rescheduled (it unlocks), which the per-entry kick-off check catches.
// SETTLE_MS covers KV's propagation (≤ ~60s): a pick saved at 14:59:59 is
// visible everywhere long before the fixture can be frozen.
//
// Results are NOT in the snapshot: they are read from the fixtures as before,
// so a result correction can never meet a stale number here.

import { matchLocked } from "./logic.js";

export const PICKSNAP_VERSION = 1;
/** A fixture is frozen only once it locked this long ago (KV propagates within ~60s). */
export const PICKSNAP_SETTLE_MS = 10 * 60 * 1000;
/** Reads one season answer may add on top of the locked set: fixtures locking in the next few minutes. */
export const PICKSNAP_AHEAD_MS = 5 * 60 * 1000;
/** New entries one cron run adds per competition (the rest wait for the next run). */
export const PICKSNAP_MAX_ADD = 150;

export const picksnapKey = (competition) => `picksnap:v${PICKSNAP_VERSION}:${competition}`;

/** The kick-off a fixture locks at, as the worker reads it everywhere. */
export const lockAtOf = (match) => match?.lockAt || match?.startAt || null;

/** Locked at `nowMs`: the worker's own test (the one the pick endpoint refuses writes by). */
const lockedAt = (match, nowMs) => matchLocked(match, nowMs);

/**
 * The fixtures whose picks the season answer can read: every fixture locked a
 * few minutes from now (a margin over the reveal's own clock), and the line-up.
 */
export function seasonPickIds(matchList, lineupIds, nowMs) {
  const ids = new Set((lineupIds || []).map(String));
  for (const match of matchList || []) {
    if (lockedAt(match, nowMs + PICKSNAP_AHEAD_MS)) ids.add(String(match.id));
  }
  return ids;
}

/** A snapshot this build can read, or null. */
export function usableSnapshot(snapshot) {
  return snapshot && snapshot.v === PICKSNAP_VERSION && snapshot.entries && typeof snapshot.entries === "object" ? snapshot : null;
}

/** The snapshot entry for a fixture, only while that fixture still has the kick-off it was frozen at and is locked. */
export function frozenPicks(snapshot, match, nowMs) {
  const entry = snapshot?.entries?.[String(match.id)];
  if (!entry || typeof entry.picks !== "object" || entry.picks === null) return null;
  if (entry.at !== lockAtOf(match)) return null;            // rescheduled since: read live
  if (!lockedAt(match, nowMs)) return null;           // unlocked again: read live
  return entry.picks;
}

/**
 * Every fixture's picks, as allPicks returned them — `{}` where none — read
 * from the snapshot where it is still true, live where it is not, and not at
 * all for fixtures the season answer never reads (they stay `{}`).
 */
export async function seasonPicks({ matchList, lineupIds, nowMs, snapshots, readPicks }) {
  const needed = seasonPickIds(matchList, lineupIds, nowMs);
  const byId = new Map((matchList || []).map((match) => [String(match.id), match]));
  const live = [];
  const out = {};
  for (const id of needed) {
    const match = byId.get(id);
    let frozen = null;
    if (match) for (const snap of snapshots) { frozen = frozenPicks(snap, match, nowMs); if (frozen) break; }
    if (frozen) out[id] = frozen;
    else live.push(id);
  }
  const fetched = await Promise.all(live.map(async (id) => [id, (await readPicks(id)) || {}]));
  for (const [id, picks] of fetched) out[id] = picks;
  // allPicks keyed every fixture of the list; keep the same keys, in the same order.
  return {
    picks: Object.fromEntries((matchList || []).map((match) => [match.id, out[String(match.id)] || {}])),
    stats: { needed: needed.size, frozen: needed.size - live.length, live: live.length },
  };
}

/**
 * The cron's update for one competition: drop entries no longer true (fixture
 * gone, rescheduled, unlocked), add fixtures locked at least SETTLE_MS ago.
 * Returns the snapshot to write, or null when nothing changed.
 */
export async function nextSnapshot({ previous, fixtures, nowMs, readPicks, maxAdd = PICKSNAP_MAX_ADD }) {
  const prev = usableSnapshot(previous);
  const entries = {};
  let changed = !prev;
  const byId = new Map((fixtures || []).map((match) => [String(match.id), match]));
  for (const [id, entry] of Object.entries(prev?.entries || {})) {
    const match = byId.get(id);
    if (match && entry?.at === lockAtOf(match) && lockedAt(match, nowMs)) entries[id] = entry;
    else changed = true;
  }
  const due = (fixtures || []).filter((match) => {
    if (entries[String(match.id)]) return false;
    const at = lockAtOf(match);
    const lockMs = Date.parse(at);
    // Frozen only once it has been locked by its kick-off for SETTLE_MS (KV has propagated).
    return Number.isFinite(lockMs) && lockMs <= nowMs - PICKSNAP_SETTLE_MS && lockedAt(match, nowMs);
  }).slice(0, maxAdd);
  const read = await Promise.all(due.map(async (match) => [String(match.id), lockAtOf(match), (await readPicks(String(match.id))) || {}]));
  for (const [id, at, picks] of read) { entries[id] = { at, picks }; changed = true; }
  if (!changed) return null;
  return { v: PICKSNAP_VERSION, builtAt: new Date(nowMs).toISOString(), entries };
}
