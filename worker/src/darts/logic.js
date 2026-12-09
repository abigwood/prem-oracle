// v1.12 darts: the pure rules for the Worlds.
//   picks   the winner on the round's sets-to-win (N), the loser on 0..N-1, either player
//   score   5 exact · 2 right winner · 0 otherwise · void (0 for all) for a walkover/withdrawal
//   a day   every match counts, open for picks as soon as both its players are known (8 in
//           R1–R2 … 1 on the final); the admin may untick / re-tick until the cut-off
//           (football's "Set the games": at least one, at most all); picks on a removed match drop
//   cut-off 2 hours before the day's first session: the day's selection then stands

// Leagues made by builds 61–63 carry a perDay (4 / 6 / 8): it is ignored. Those builds
// read a league's perDay for "N a day", so the server still sends one (LEGACY_PER_DAY).
export const LEGACY_PER_DAY = 8;
const HOUR_MS = 3_600_000;

export const isWalkover = (m) => m.status === "walkover";

export function validatePick(pick, match) {
  const need = match?.needSets;
  const a = pick?.a, b = pick?.b;
  if (!Number.isInteger(need) || !Number.isInteger(a) || !Number.isInteger(b)) return false;
  return (a === need && b >= 0 && b < need) || (b === need && a >= 0 && a < need);
}

export function pickError(match) {
  const n = match?.needSets;
  return `pick ${n}-0 to ${n}-${n - 1} for either player`;
}

export function score(pick, match) {
  if (isWalkover(match)) return { points: 0, void: true };
  if (match.status !== "final") return { points: null, pending: true };
  if (!validatePick(pick, match)) return { points: 0, invalid: true };
  if (pick.a === match.s1 && pick.b === match.s2) return { points: 5, exact: true };
  const pickWinner = pick.a > pick.b ? 1 : 2;
  const winner = match.winner ?? (match.s1 > match.s2 ? 1 : 2);
  return { points: pickWinner === winner ? 2 : 0 };
}

/**
 * A day: every match, and the admin may choose fewer (`choose`). mode "all" keeps
 * builds 61–63 on their all-matches path (no 4 / 6 picker).
 */
export function dayRule(dayMatches) {
  return { mode: "all", count: dayMatches.length, choose: true, min: 1, max: dayMatches.filter((m) => !isWalkover(m)).length };
}

/** The Oracle's choice when nobody chose: every match of the day (never a walkover). */
export function autoPick(dayMatches) {
  return dayMatches.filter((m) => !isWalkover(m));
}

export function cutOff(_dayMatches, lockUtc) {
  return { cutOffUtc: new Date(Date.parse(lockUtc) - 2 * HOUR_MS).toISOString(), fallback: false };
}

/** Every player of every playable match is known. */
export const known = (ms) => ms.length > 0 && ms.every((m) => isWalkover(m) || (m.p1?.name && m.p2?.name));

/** A session's lock: its start (every match in a session shares it). */
export function sessionLock(ms) {
  let lock = null;
  for (const m of ms) if (m.startUtc && (!lock || m.startUtc < lock)) lock = m.startUtc;
  return lock;
}
