// v1.12 tennis: the pure rules (no I/O). Every function takes normalised
// matches (see normalise.js) for ONE tournament day.

const HOUR_MS = 3_600_000;
const UNSEEDED = 999; // an unseeded player's weight in "combined seeds"

const isMainSingles = (m) => (m.draw === "M" || m.draw === "W") && m.round >= 1 && m.round <= 7;

/**
 * (a) The day's lock: the earliest startUtc of its main-draw singles matches.
 * Every pick for the day locks then. A walkover still counts: its slot was
 * published, and letting a withdrawal move the lock later could reopen picks
 * that had already locked.
 */
export function dayLock(dayMatches) {
  let lock = null;
  for (const m of dayMatches) {
    if (isMainSingles(m) && m.startUtc && (!lock || m.startUtc < lock)) lock = m.startUtc;
  }
  return lock;
}

/** The admin cut-off is this long before a day's lock. */
export const CUTOFF_BEFORE_LOCK_MS = 2 * HOUR_MS;

/**
 * The day lock, in three stages by `nowMs` against the RECORDED lock:
 *   before the cut-off (lock − 2h)  → follows the feed both ways  (tennis.lock.earlier / tennis.lock.later)
 *   cut-off … lock                  → may only move earlier        (tennis.lock.earlier / tennis.lock.later_ignored)
 *   at/after the lock               → frozen: never recomputed (a rain delay moves nothing)
 * So a placeholder time posted the night before cannot pin the lock early:
 * the real order of play replaces it, later, while the cut-off is still ahead.
 * `prev` is the persisted { [day]: { lockUtc, setAt } }; with no record a
 * day's dayLock is recorded. Returns { locks, changed }. Days absent from the
 * feed keep their record.
 */
export function advanceLocks(prev, matches, nowMs, { log = () => {}, groupOf = (m) => m.day, lockOf = dayLock } = {}) {
  // Grouped by day for tennis; darts passes its session as the group.
  const byDay = new Map();
  for (const m of matches) {
    const g = groupOf(m);
    if (g == null) continue;
    if (!byDay.has(g)) byDay.set(g, []);
    byDay.get(g).push(m);
  }
  const locks = { ...(prev || {}) };
  let changed = false;
  const at = new Date(nowMs).toISOString();
  for (const [day, ms] of byDay) {
    const computed = lockOf(ms);
    const rec = locks[day];
    if (!computed) continue;
    if (!rec) {
      locks[day] = { lockUtc: computed, setAt: at };
      changed = true;
      continue;
    }
    if (computed === rec.lockUtc) continue;
    const lockMs = Date.parse(rec.lockUtc);
    if (nowMs >= lockMs) continue; // passed: frozen
    const beforeCutOff = nowMs < lockMs - CUTOFF_BEFORE_LOCK_MS;
    if (computed < rec.lockUtc) {
      log({ event: "tennis.lock.earlier", day, from: rec.lockUtc, to: computed });
    } else if (beforeCutOff) {
      log({ event: "tennis.lock.later", day, from: rec.lockUtc, to: computed });
    } else {
      log({ event: "tennis.lock.later_ignored", day, lockUtc: rec.lockUtc, feed: computed });
      continue;
    }
    locks[day] = { lockUtc: computed, setAt: at };
    changed = true;
  }
  return { locks, changed };
}

/**
 * (b) How many matches the day carries, decided by ROUND, not day number:
 *   every match R1–R3            → the admin picks 6   { mode: "admin", count: 6 }
 *   R16 (round 4) and later only → all of them          { mode: "all", count: n }  (R16: 8; QF: 4; …)
 *   a mix of ≤R3 and ≥R4         → treated as an admin day (flagged `mixed`)
 */
export function picksForDay(dayMatches) {
  const ms = dayMatches.filter(isMainSingles);
  if (!ms.length) return null;
  const early = ms.filter((m) => m.round <= 3).length;
  if (early === ms.length) return { mode: "admin", count: Math.min(6, ms.length) };
  if (early === 0) return { mode: "all", count: ms.length };
  return { mode: "admin", count: Math.min(6, ms.length), mixed: true };
}

/** The autoPick order key for one match. */
function rankKey(m, showCourts) {
  const seeds = [m.p1?.seed, m.p2?.seed].filter((s) => Number.isInteger(s));
  const court = showCourts.indexOf(m.court);
  return [
    seeds.length ? 0 : 1,                                         // unseeded-only matches last
    seeds.length ? Math.min(...seeds) : UNSEEDED,                 // best seed first
    (m.p1?.seed ?? UNSEEDED) + (m.p2?.seed ?? UNSEEDED),          // then combined seeds
    court === -1 ? showCourts.length : court,                     // then show court first
    m.startUtc || "~",                                            // then earlier start
    m.id,                                                         // stable
  ];
}
const cmp = (x, y) => {
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
};

/** Every pickable match of the day, per draw, in autoPick order. Walkovers are never candidates. */
export function rankMatches(dayMatches, { showCourts = [] } = {}) {
  const out = { M: [], W: [] };
  for (const m of dayMatches) if (isMainSingles(m) && m.status !== "walkover") out[m.draw].push(m);
  for (const d of ["M", "W"]) out[d] = out[d].map((m) => [rankKey(m, showCourts), m]).sort((a, b) => cmp(a[0], b[0])).map(([, m]) => m);
  return out;
}

/**
 * (c) autoPick: 3 men's + 3 women's matches. If a draw has fewer than 3, the
 * other draw fills the gap (its next best). Returns the picked matches, men's
 * first, each draw in rank order, fills last.
 */
export function autoPick(dayMatches, { showCourts = [], perDraw = 3 } = {}) {
  const ranked = rankMatches(dayMatches, { showCourts });
  const men = ranked.M.slice(0, perDraw);
  const women = ranked.W.slice(0, perDraw);
  const fillMen = ranked.M.slice(perDraw, perDraw + Math.max(0, perDraw - women.length));
  const fillWomen = ranked.W.slice(perDraw, perDraw + Math.max(0, perDraw - men.length));
  return [...men, ...women, ...fillMen, ...fillWomen];
}

/**
 * Is the day's order of play known? Every match that will be played has a
 * start time, a court and two named players. (Heuristic: ESPN has no explicit
 * "order of play published" flag — Phase 0 risk 1.)
 */
export function orderOfPlayKnown(dayMatches) {
  const live = dayMatches.filter((m) => isMainSingles(m) && m.status !== "walkover");
  return live.length > 0 && live.every((m) => m.startUtc && m.court && m.p1?.name && m.p2?.name);
}

/**
 * (d) The admin's cut-off: dayLock − 2h. If the order of play is not known at
 * that cut-off, it moves to dayLock − 1h, and the fallback is logged.
 * `orderOfPlayKnown` is the caller's view AT the −2h cut-off; omitted, it is
 * read from the matches given. `lockUtc` is the day's persisted lock (see
 * advanceLocks); omitted, it is read from the matches.
 */
export function cutOff(dayMatches, { orderOfPlayKnown: known, lockUtc, log = () => {} } = {}) {
  const lock = lockUtc ?? dayLock(dayMatches);
  if (!lock) return null;
  const lockMs = Date.parse(lock);
  const isKnown = known ?? orderOfPlayKnown(dayMatches);
  if (isKnown) return { cutOffUtc: new Date(lockMs - CUTOFF_BEFORE_LOCK_MS).toISOString(), fallback: false };
  const cutOffUtc = new Date(lockMs - HOUR_MS).toISOString();
  log({ event: "tennis.cutoff.fallback", lockUtc: lock, cutOffUtc, reason: "order of play not known at lock − 2h" });
  return { cutOffUtc, fallback: true };
}

/**
 * (e) The walkover rule, for the day's selected match ids at `nowMs`.
 * A selected match that is a walkover (or withdrawn):
 *   before dayLock → replaced by the next autoPick candidate (its own draw
 *                    first, then the other), and the admin is to be told;
 *   at/after lock  → void (scored 0 for everyone, shown as void).
 * Returns { selected, replaced: [{ out, in }], voided, notifyAdmin }.
 * `lockUtc` is the day's persisted lock (see advanceLocks); omitted, it is read
 * from the matches given.
 */
export function applyWalkovers(selectedIds, dayMatches, nowMs, { showCourts = [], lockUtc } = {}) {
  const byId = new Map(dayMatches.map((m) => [m.id, m]));
  const lock = lockUtc ?? dayLock(dayMatches);
  const beforeLock = lock ? nowMs < Date.parse(lock) : true;
  const ranked = rankMatches(dayMatches, { showCourts });
  const selected = [...selectedIds];
  const replaced = [];
  const voided = [];
  for (let i = 0; i < selected.length; i++) {
    const m = byId.get(selected[i]);
    if (!m || m.status !== "walkover") continue;
    if (!beforeLock) { voided.push(m.id); continue; }
    const taken = new Set(selected);
    const other = m.draw === "M" ? "W" : "M";
    const next = ranked[m.draw].find((c) => !taken.has(c.id)) ?? ranked[other].find((c) => !taken.has(c.id)) ?? null;
    replaced.push({ out: m.id, in: next ? next.id : null });
    if (next) selected[i] = next.id; else { selected.splice(i, 1); i -= 1; }
  }
  return { selected, replaced, voided, notifyAdmin: replaced.length > 0 };
}

/** (f) A pick is sets won by p1 (`a`) and p2 (`b`): men 3-0/3-1/3-2 either way, women 2-0/2-1. */
export function validatePick(pick, bestOf) {
  const need = bestOf === 5 ? 3 : bestOf === 3 ? 2 : null;
  const a = pick?.a, b = pick?.b;
  if (!need || !Number.isInteger(a) || !Number.isInteger(b)) return false;
  return (a === need && b >= 0 && b < need) || (b === need && a >= 0 && a < need);
}

/**
 * (g) Who won a set: on games, and only on equal games by the tie-break points.
 * A deciding-set tie-break arrives as e.g. 7-6 with tb 10-7 — it is just a set.
 */
export function setWinner(set) {
  if (set.a > set.b) return 1;
  if (set.b > set.a) return 2;
  if (Number.isFinite(set.tbA) && Number.isFinite(set.tbB) && set.tbA !== set.tbB) return set.tbA > set.tbB ? 1 : 2;
  return null;
}

/** Sets won by each side in a finished match. */
export function setsWon(match) {
  let a = 0, b = 0;
  for (const s of match.sets || []) {
    const w = setWinner(s);
    if (w === 1) a += 1; else if (w === 2) b += 1;
  }
  return { a, b };
}

/**
 * (f) score(pick, match):
 *   5 exact sets · 2 right winner · 0 otherwise
 *   void (0 for everyone, shown as void) — walkovers and retirements after the lock
 *   pending (points null) — not finished yet
 *   invalid pick → 0, flagged
 */
export function score(pick, match) {
  if (match.status === "walkover" || match.status === "retired") return { points: 0, void: true };
  if (match.status !== "final") return { points: null, pending: true };
  if (!validatePick(pick, match.bestOf)) return { points: 0, invalid: true };
  const r = setsWon(match);
  const winner = match.winner ?? (r.a > r.b ? 1 : r.b > r.a ? 2 : null);
  if (pick.a === r.a && pick.b === r.b) return { points: 5, exact: true };
  const pickWinner = pick.a > pick.b ? 1 : 2;
  return { points: pickWinner === winner ? 2 : 0 };
}
