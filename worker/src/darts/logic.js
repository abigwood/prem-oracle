// v1.12 darts: the pure rules for the Worlds.
//   picks   the winner on the round's sets-to-win (N), the loser on 0..N-1, either player
//   score   5 exact · 2 right winner · 0 otherwise · void (0 for all) for a walkover/withdrawal
//   a day   the league's matches-a-day (4, 6 or 8, default 4) chosen by the admin; a day with no
//           more matches than that, or with any match from the fourth round on, plays them all
//   Oracle  the top seeds: best seed in the match, then combined seeds, unseeded last, then
//           the earlier session and the order of play
//   cut-off 2 hours before the day's first session

export const DEFAULT_PER_DAY = 4;
export const PER_DAY_CHOICES = [4, 6, 8];
const UNSEEDED = 999;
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

/** How many of a day's matches a league plays, and who chooses them. */
export function dayRule(dayMatches, perDay = DEFAULT_PER_DAY) {
  const n = PER_DAY_CHOICES.includes(perDay) ? perDay : DEFAULT_PER_DAY;
  if (dayMatches.length <= n || dayMatches.some((m) => m.round >= 4)) return { mode: "all", count: dayMatches.length };
  return { mode: "admin", count: n };
}

function rankKey(m) {
  const seeds = [m.p1?.seed, m.p2?.seed].filter((s) => Number.isInteger(s));
  return [
    seeds.length ? 0 : 1,
    seeds.length ? Math.min(...seeds) : UNSEEDED,
    (m.p1?.seed ?? UNSEEDED) + (m.p2?.seed ?? UNSEEDED),
    m.startUtc || "~",
    m.no ?? 0,
  ];
}
const cmp = (x, y) => { for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; };

/** The Oracle's choice: the day's top-seeded `count` matches (never a walkover). */
export function autoPick(dayMatches, count) {
  return dayMatches.filter((m) => !isWalkover(m)).map((m) => [rankKey(m), m]).sort((a, b) => cmp(a[0], b[0])).slice(0, count).map(([, m]) => m);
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
