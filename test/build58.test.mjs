// Build 58 (1.11.0, Adam 7 Dec), text only: the admin's green button says "Set the
// games for Week N · dates" (League and My Picks); its short label is "Set Week N
// games · dates". The one-line rules (centred, 16pt → 13pt, never "…") are build 55's.
import test from "node:test";
import assert from "node:assert/strict";
import { load, APP } from "./harness.mjs";

test("58 · 'Set the games for Week 15 · 8–14 Dec', short 'Set Week 15 games · 8–14 Dec' — no 'Pick the games' left", () => {
  const b = load(["pickGamesLabels", "compactDayRange"], {
    roundNameD: () => "Week 15", isWindowKey: () => true, weekDateRange: () => "8–14 Dec", dayDate: () => "", adminPickModel: () => null,
  });
  assert.deepEqual({ ...b.pickGamesLabels({}, "w2026-12-08", null) }, { full: "Set the games for Week 15 · 8–14 Dec", short: "Set Week 15 games · 8–14 Dec" });
  assert.doesNotMatch(APP, /Pick the games|Pick \$\{name\} games/);
});
