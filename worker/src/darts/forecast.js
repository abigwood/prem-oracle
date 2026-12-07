// v1.12 darts: the Oracle forecast — our own small model, no betting odds.
//
//   1. Match win probability from the gap in recent 3-dart averages (logistic:
//      a 5-point edge is about 65%), plus a small head-to-head nudge (at most
//      ±4 points, scaled by how one-sided and how long the record is).
//   2. That match probability is turned back into a per-set probability for the
//      match's format (first to `needSets`), by bisection.
//   3. The set-score distribution follows (negative binomial), and the most
//      likely final score is the single most probable one.
//
// Pure: no I/O. The app shows "Littler 71% · Most likely: Littler 3–1 · Kist 29%".

const K_AVG = 0.124;        // logistic slope per point of 3-dart average
const H2H_MAX = 0.04;       // the head-to-head nudge never moves more than 4 points
const H2H_FULL_AT = 10;     // …and reaches its full size at 10 meetings

const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };

/** P(first to n sets is won by the player who wins each set with probability q). */
export function matchFromSet(q, n) {
  let p = 0;
  for (let l = 0; l < n; l++) p += choose(n - 1 + l, l) * q ** n * (1 - q) ** l;
  return p;
}

/** The per-set probability that gives match probability p in a first-to-n match. */
export function setFromMatch(p, n) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (matchFromSet(mid, n) < p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/** Every final score's probability: { a, b, p } for a first-to-n match, p1 winning each set with q. */
export function scoreDistribution(q, n) {
  const out = [];
  for (let l = 0; l < n; l++) {
    out.push({ a: n, b: l, p: choose(n - 1 + l, l) * q ** n * (1 - q) ** l });
    out.push({ a: l, b: n, p: choose(n - 1 + l, l) * (1 - q) ** n * q ** l });
  }
  return out;
}

/**
 * The forecast for one match, or null without the data for it.
 *   avg1, avg2  recent 3-dart averages (numbers, 60–120)
 *   h2h         optional { p1Wins, p2Wins }
 *   needSets    sets to win (3–7)
 * → { p1Pct, p2Pct, likely: { a, b } }   (percentages are whole numbers summing to 100)
 */
export function forecast({ avg1, avg2, h2h = null, needSets }) {
  const ok = (x) => Number.isFinite(x) && x >= 60 && x <= 120;
  if (!ok(avg1) || !ok(avg2) || !Number.isInteger(needSets) || needSets < 1 || needSets > 13) return null;
  let p = 1 / (1 + Math.exp(-K_AVG * (avg1 - avg2)));
  const w1 = Number(h2h?.p1Wins) || 0, w2 = Number(h2h?.p2Wins) || 0;
  if (w1 + w2 > 0) p += H2H_MAX * ((w1 - w2) / (w1 + w2)) * Math.min(1, (w1 + w2) / H2H_FULL_AT);
  p = Math.min(0.97, Math.max(0.03, p));
  const q = setFromMatch(p, needSets);
  const best = scoreDistribution(q, needSets).reduce((x, y) => (y.p > x.p ? y : x));
  const p1Pct = Math.round(p * 100);
  return { p1Pct, p2Pct: 100 - p1Pct, likely: { a: best.a, b: best.b } };
}
