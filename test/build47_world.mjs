// 1.11 (build 47) test world: two leagues, two open rounds (slots). Round 1 has
// one game at full time and one still to play; round 2 is all to play. Slot
// boundaries come from the worker's own slotIdForKickoff, so it holds on any day.
import assert from "node:assert/strict";
import { world, fx } from "../worker/test/slots_harness.mjs";
import { slotIdForKickoff } from "../worker/src/rounds.js";

export const HOUR = 3600e3;
const iso = (ms) => new Date(ms).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });

/** The first instant from `from` (stepping an hour) whose slot differs from (or equals) `slot`. */
function find(from, test) {
  for (let t = from; t < from + 30 * 24 * HOUR; t += HOUR) if (test(slotIdForKickoff(t))) return t;
  throw new Error("no slot found");
}

/** `settled`: build 48 — round 1's second game is played too (1-1), so round 1 is complete. */
export async function twoRounds({ settled = false } = {}) {
  const now = Date.now();
  // Round 1: A kicked off 3h ago (2-1); B later in the SAME slot, still to play.
  const aAt = now - 3 * HOUR;
  const slot1 = slotIdForKickoff(aAt);
  const bAt = settled ? aAt + HOUR : find(now + 2 * HOUR, (id) => id === slot1);
  // Round 2: the next slot after round 1, two games.
  const cAt = find(Math.max(bAt, now) + HOUR, (id) => id !== slot1);
  const slot2 = slotIdForKickoff(cAt);
  const r1 = [done(fx("PL", 14, 1, iso(aAt)), [2, 1]), settled ? done(fx("PL", 14, 2, iso(bAt)), [1, 1]) : fx("PL", 14, 2, iso(bAt))];
  const r2 = [fx("PL", 15, 1, iso(cAt)), fx("PL", 15, 2, iso(cAt + HOUR))];
  // Sports Media Prem: Taff, Kav, Duey. Family Cup: Taff and Biggers — who
  // matched Taff's exact score, so there Taff is "=1st".
  const me = { uid: "me", nick: "Taff" };
  const smp = [me, { uid: "m2", nick: "Kav" }, { uid: "m3", nick: "Duey" }];
  const family = [me, { uid: "m1", nick: "Biggers" }];
  const s = world({ fixtures: [...r1, ...r2], cutoff: iso(now - 10 * 24 * HOUR), leagues: [
    { code: "AAAAAA", competitions: ["PL", "ELC"], members: smp },
    { code: "BBBBBB", competitions: ["PL", "ELC"], members: family },
  ] });
  await s.refresh();
  await s.loop(now);
  for (const code of ["AAAAAA", "BBBBBB"]) {
    const league = JSON.parse(s.kv.store.get(`league:${code}`));
    s.kv.store.set(`league:${code}`, JSON.stringify({ ...league, name: code === "AAAAAA" ? "Sports Media Prem" : "Family Cup", owner: "me" }));
    for (const list of [r1, r2]) {
      const r = await s.post("/league/slate", { uid: "me", code, period: slotIdForKickoff(Date.parse(list[0].startAt)), mode: "custom", fixtureIds: list.map((f) => f.id) });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  }
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA", "BBBBBB"], recovery: "a-b-c" }));
  const before = (f) => Math.min(now, Date.parse(f.startAt)) - HOUR;
  // A ended 2-1: Taff 2-1 and Biggers 2-1 (exact, 5 each); Kav 1-0 (winner and goal difference, 2); Duey 0-2 (0).
  const pick = (p1, p2) => ({ p1, p2, ts: before(r1[0]) });
  s.kv.store.set(`picks:${r1[0].id}`, JSON.stringify({ me: pick(2, 1), m1: pick(2, 1), m2: pick(1, 0), m3: pick(0, 2) }));
  s.kv.store.set(`picks:${r1[1].id}`, JSON.stringify({ me: { p1: 1, p2: 1, ts: before(r1[1]) } }));
  await s.loop(now);
  Object.assign(s, { r1, r2, slot1, slot2 });
  return s;
}

export const DEVICE = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA", "BBBBBB"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" };
