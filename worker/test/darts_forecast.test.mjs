import test from "node:test";
import assert from "node:assert/strict";
import { forecast, matchFromSet, setFromMatch, scoreDistribution } from "../src/darts/forecast.js";

test("set ↔ match probability round-trips, and the score distribution sums to 1", () => {
  for (const n of [3, 4, 5, 6, 7]) for (const p of [0.2, 0.5, 0.71, 0.9]) {
    assert.ok(Math.abs(matchFromSet(setFromMatch(p, n), n) - p) < 1e-9);
    const total = scoreDistribution(setFromMatch(p, n), n).reduce((s, x) => s + x.p, 0);
    assert.ok(Math.abs(total - 1) < 1e-9);
  }
  assert.ok(Math.abs(matchFromSet(0.5, 3) - 0.5) < 1e-12);
});

test("equal averages and no head to head: 50–50; a 5-point edge is about 65%", () => {
  assert.deepEqual(forecast({ avg1: 95, avg2: 95, needSets: 3 }).p1Pct, 50);
  const f = forecast({ avg1: 100, avg2: 95, needSets: 3 });
  assert.ok(f.p1Pct >= 63 && f.p1Pct <= 67, String(f.p1Pct));
  assert.equal(f.p1Pct + f.p2Pct, 100);
});

test("the favourite's most likely score is a win in the match's format; a big edge is a whitewash", () => {
  const f = forecast({ avg1: 101.4, avg2: 94.2, needSets: 3 });
  assert.ok(f.p1Pct > 65);
  assert.equal(f.likely.a, 3); assert.ok(f.likely.b < 3);
  const big = forecast({ avg1: 105, avg2: 85, needSets: 3 });
  assert.deepEqual(big.likely, { a: 3, b: 0 });
  const final = forecast({ avg1: 99, avg2: 97, needSets: 7 });
  assert.equal(Math.max(final.likely.a, final.likely.b), 7);
});

test("head to head nudges by at most 4 points; the underdog side mirrors", () => {
  const base = forecast({ avg1: 96, avg2: 96, needSets: 4 }).p1Pct;
  const lop = forecast({ avg1: 96, avg2: 96, needSets: 4, h2h: { p1Wins: 12, p2Wins: 0 } }).p1Pct;
  assert.equal(lop - base, 4);
  const few = forecast({ avg1: 96, avg2: 96, needSets: 4, h2h: { p1Wins: 1, p2Wins: 0 } }).p1Pct;
  assert.ok(few - base <= 1);
  const flip = forecast({ avg1: 94, avg2: 100, needSets: 3 });
  assert.ok(flip.p2Pct > flip.p1Pct && flip.likely.b === 3);
});

test("no data, no forecast", () => {
  assert.equal(forecast({ avg1: null, avg2: 95, needSets: 3 }), null);
  assert.equal(forecast({ avg1: 95, avg2: 300, needSets: 3 }), null);
  assert.equal(forecast({ avg1: 95, avg2: 95 }), null);
});
