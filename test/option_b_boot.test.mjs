// v1.10 Option B, end to end: the RELEASED 1.9 app (index.html + app.js at
// d0a5a7d, from git) and this 1.10 app, booted side by side in JSDOM against
// ONE worker with round slots ON, in the same mixed league.
//
// The apps run on the real clock, so the week is laid out relative to now:
// next Tuesday a two-game Championship midweek round, that Saturday a
// three-game Premier League round — two round slots inside one Tuesday–Monday
// week.
import test from "node:test";
import assert from "node:assert/strict";
import { bootDevice, buildFromGit } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";
import { slotIdForKickoff, weekOfSlot } from "../worker/src/rounds.js";

const V19 = buildFromGit("d0a5a7d");
const REFUSAL = "Update Prem Oracle to set this league's rounds — this version can't show them. We'll pick at random if they're not set.";

function nextWeek() {
  const day = 86400e3;
  let t = Date.now() + 2 * day;
  while (new Date(t).getUTCDay() !== 2) t += day;                 // a Tuesday (GMT in winter)
  const tuesday = new Date(t).toISOString().slice(0, 10);
  const saturday = new Date(Date.parse(`${tuesday}T12:00:00Z`) + 4 * day).toISOString().slice(0, 10);
  const mid = [fx("ELC", 32, 1, `${tuesday}T19:45:00Z`), fx("ELC", 32, 2, `${tuesday}T20:00:00Z`)];
  const wkd = [fx("PL", 24, 1, `${saturday}T12:30:00Z`), fx("PL", 24, 2, `${saturday}T15:00:00Z`), fx("PL", 24, 3, `${saturday}T17:30:00Z`)];
  return { tuesday, mid, wkd, cutoff: `${tuesday}T00:00:00Z` };
}

async function scene() {
  const { tuesday, mid, wkd, cutoff } = nextWeek();
  const s = world({ fixtures: [...mid, ...wkd], cutoff, leagues: [
    { code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "d110", since: 1 }, { uid: "d19", since: 2 }] },
    { code: "MIX19A", competitions: ["PL", "ELC"], members: [{ uid: "d19", since: 1 }, { uid: "d110", since: 2 }] },
  ] });
  await s.refresh();
  await s.loop(Date.now());
  const midSlot = slotIdForKickoff(Date.parse(mid[0].startAt));
  const wkdSlot = slotIdForKickoff(Date.parse(wkd[0].startAt));
  const week = weekOfSlot(midSlot);
  assert.equal(week, `w${tuesday}`);
  assert.equal(weekOfSlot(wkdSlot), week, "two slots, one 1.9 week");
  for (const [period, list] of [[midSlot, mid], [wkdSlot, wkd]]) {
    const r = await s.post("/league/slate", { uid: "d110", code: "MIXAAA", period, mode: "custom", fixtureIds: list.map((f) => f.id) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  for (const uid of ["d110", "d19"]) {
    s.kv.store.set(`user:${uid}`, JSON.stringify({ uid, nickname: uid, leagues: ["MIXAAA", "MIX19A"], recovery: "a-b-c" }));
  }
  return { s, mid, wkd, midSlot, wkdSlot, week };
}

const device = (uidValue) => ({
  prem_oracle_uid: uidValue, prem_oracle_name: uidValue, prem_oracle_leagues: JSON.stringify(["MIXAAA", "MIX19A"]),
  prem_oracle_active_league: "MIXAAA", [`prem_oracle_recovery_ack:${uidValue}`]: "1",
});
const rows = (d) => [...d.doc.querySelectorAll("[data-pick-row]")].map((row) => row.dataset.pickRow);

test("Option B · same league, same moment: the 1.9 app sees the week (both slots), the 1.10 app sees the slot", async (t) => {
  if (!V19) { t.skip("the 1.9 app (d0a5a7d) is not in local history"); return; }
  const { s, mid, wkd, midSlot } = await scene();
  const old = await bootDevice(s, { storage: device("d19"), build: V19 });
  const neu = await bootDevice(s, { storage: device("d110") });
  // 1.9: one week, five games — the union of both slots, every one a row.
  assert.deepEqual(rows(old).sort(), [...mid, ...wkd].map((f) => f.id).sort());
  const text = old.doc.getElementById("app").textContent;
  assert.doesNotMatch(text, /r\d{4}-\d{2}-\d{2}-(we|mw)/, "no slot id ever reaches the 1.9 screen");
  assert.doesNotMatch(text, /Matchweek r/);
  assert.ok(old.requests.some((r) => r.startsWith("/state?code=MIXAAA") && !r.includes("appVersion")), "the 1.9 app names no version");
  // 1.10: the midweek slot is the open round on My Picks, named by the server.
  assert.deepEqual(rows(neu).sort(), mid.map((f) => f.id).sort());
  assert.equal(neu.doc.querySelector("#tabHead .status-pill [aria-hidden]").textContent, "0 OF 2");
  assert.equal(neu.run(`leagueStateFor("MIXAAA").currentPeriod`), midSlot);
  assert.deepEqual(neu.unversioned, []);
  old.close();
  neu.close();
});

test("Option B · a 1.9 pick saves per fixture through the 1.9 app's own code, and counts once", async (t) => {
  if (!V19) { t.skip("the 1.9 app (d0a5a7d) is not in local history"); return; }
  const { s, wkd } = await scene();
  const old = await bootDevice(s, { storage: device("d19"), build: V19 });
  const neu = await bootDevice(s, { storage: device("d110") });
  // Both apps save the SAME fixture in the same instant: the v1.10 PickStore
  // orders the writes, so neither erases the other (Slice D server fix 1).
  old.run(`savePick(${JSON.stringify(wkd[0].id)}, 2, 1)`);
  neu.run(`savePick(${JSON.stringify(wkd[0].id)}, 2, 1)`);
  await Promise.all([old.settle(), neu.settle()]);
  const stored = JSON.parse(s.kv.store.get(`picks:${wkd[0].id}`));
  assert.deepEqual(Object.keys(stored).sort(), ["d110", "d19"]);
  assert.deepEqual([stored.d19.p1, stored.d19.p2], [2, 1]);
  assert.equal(old.doc.querySelectorAll(".flash-error").length, 0);
  // Final: one pick each, one fixture, scored once in its slot and once in the season.
  s.feed.fixtures = s.feed.fixtures.map((f) => (f.id === wkd[0].id ? { ...f, status: "complete", result: [2, 1] } : f));
  await s.refresh();
  const state19 = await s.get19("/state?code=MIXAAA&uid=d19");
  const state110 = await s.get("/state?code=MIXAAA&uid=d19");
  // Same table, except the rank: the two are level on points, exacts and correct,
  // so a 1.10 app shares the place (=1) while a 1.9 app keeps its 1, 2 numbering.
  const noRank = (table) => JSON.parse(JSON.stringify(table)).map(({ rank, ...row }) => row);
  assert.deepEqual(noRank(state19.table), noRank(state110.table));
  assert.deepEqual(state110.table.map((r) => r.rank), [1, 1]);
  assert.deepEqual(state19.table.map((r) => r.rank), [1, 2]);
  assert.deepEqual(state110.table.map((r) => [r.uid, r.pts]).sort(), [["d110", 5], ["d19", 5]]);
  old.close(); neu.close();
});

test("Option B · a 1.9 admin setting the week is refused with the update message — in the 1.9 app's own words", async (t) => {
  if (!V19) { t.skip("the 1.9 app (d0a5a7d) is not in local history"); return; }
  const { s, mid, week } = await scene();
  const old = await bootDevice(s, { storage: { ...device("d19"), prem_oracle_active_league: "MIX19A" }, build: V19 });
  old.run(`navigateToView("league")`);
  await old.settle();
  old.run(`openFixturePicker(${JSON.stringify(week)}); pickerSelection = new Set([${JSON.stringify(mid[0].id)}]); commitSlate();`);
  await old.settle();
  assert.equal(old.doc.querySelector(".flash-error")?.textContent, REFUSAL);
  assert.equal(s.kv.store.has(`custom_slate:MIX19A:${week}`), false);
  old.close();
});
