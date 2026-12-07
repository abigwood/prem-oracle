// v1.10 P1 — polish before TestFlight.
//
// Booted against the real worker (test/boot_harness.mjs) unless a test only
// needs pure numbers: the admin card's ONE count, Profile → Alerts' folded-in
// competitions row, the one gentle second ask, and the podium card's layout
// for 1, 2 and 3 steps.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./harness.mjs";
import { bootDevice, tapOf } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (f, result) => ({ ...f, status: "complete", result });
const published = (period, list, setBy = "me") => JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: period, fixtureIds: list.map((f) => f.id), setBy,
  lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: list.map((f) => f.id), mode: "custom" }] });

// --- 1 · the admin's count ---------------------------------------------------------------

/** The admin's league: Matchweek 22 played with `lastWeek` games, Matchweek 23 (`pool` games) not yet picked. */
async function adminServer({ count, pool = 6, lastWeek = 4 }) {
  const md22 = [1, 2, 3, 4, 5, 6].map((n) => done(fx("PL", 22, n, at(-100 + n)), [1, 0]));
  const md23 = Array.from({ length: pool }, (_, i) => fx("PL", 23, i + 1, at(40 + i * 2)));
  const s = world({ fixtures: [...md22, ...md23], cutoff: null,
    leagues: [{ code: "AAAAAA", competitions: ["PL"], members: [{ uid: "me", nick: "Taff", since: 1 }, { uid: "m1", nick: "Kav", since: 2 }],
      rule: { method: "manual", competitionScope: "PL", count } }] });
  await s.refresh();
  const league = JSON.parse(s.kv.store.get("league:AAAAAA"));
  s.kv.store.set("league:AAAAAA", JSON.stringify({ ...league, name: "Sports Media Prem" }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  s.kv.store.set("custom_slate:AAAAAA:22", published("22", md22.slice(0, lastWeek)));
  s.md23 = md23;
  return s;
}
const ADMIN = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" };

for (const [label, count, pool, n] of [["last week 4, the league plays 6", 6, 6, 6], ["the league plays 8, only 5 games on", 8, 5, 5]]) {
  test(`P1 · admin count: the line, the picker and the worker's fallback all say ${n}; the button is one line (${label})`, async () => {
    const s = await adminServer({ count, pool });
    const d = await bootDevice(s, { storage: ADMIN });
    await d.tap('.bottom-nav button[data-view="league"]');
    const cta = d.doc.querySelector(".admin-pick-d");
    assert.ok(cta, "the admin's door");
    // Build 41 · 10: the button is one line, "Set matches for Matchweek 23" (this
    // league has played before); the count lives in the line under it alone.
    // Build 55/58: "Set the games for Matchweek 23 · <days>".
    assert.match(cta.querySelector(".cta-d-main").textContent, /^Set the games for Matchweek 23 · \d/);
    assert.doesNotMatch(cta.textContent, /usually/);
    const random = Number(/We'll pick a random (\d+) for you\.$/.exec(d.doc.querySelector(".admin-deadline-d").textContent)?.[1]);
    assert.equal(random, n, "the line");
    // The picker opens on the same number (last week's 4 no longer leaks in).
    await d.tap(".admin-pick-d");
    const note = d.doc.querySelector(".picker-overlay").textContent;
    if (count <= pool) assert.match(note, new RegExp(`Your league usually plays ${n} fixtures`));
    else assert.match(note, new RegExp(`Only ${n} fixtures on this week — fewer than your usual ${count}\\.`));
    d.close();
    // The worker's fallback, a day before the first kick-off, deals exactly that many.
    await s.loop(Date.parse(s.md23[0].startAt) - 24 * HOUR + 60e3);
    const slate = JSON.parse(s.kv.store.get("custom_slate:AAAAAA:23"));
    assert.equal(slate.autoPicked, true);
    assert.equal(slate.fixtureIds.length, n, "the dice");
  });
}

test("P1 · admin count with an older worker (no autoPickCount): the same rule worked out in the app, button and line agree", () => {
  const b = load(["adminAutoPickCount"], { DEFAULT_FIXTURE_COUNT: 5 });
  assert.equal(b.adminAutoPickCount({ currentPeriod: "23", weeklyRule: { count: 6 }, preload: { count: 4 } }, "23", 6), 6, "never last week's 4");
  assert.equal(b.adminAutoPickCount({ currentPeriod: "23", weeklyRule: { count: 8 } }, "23", 5), 5, "capped by the pool");
  assert.equal(b.adminAutoPickCount({ currentPeriod: "23", autoPickCount: 3, weeklyRule: { count: 8 } }, "23", 5), 3, "the worker's figure wins");
  assert.equal(b.adminAutoPickCount({ currentPeriod: "s", openSlots: [{ period: "r1", autoPickCount: 2, poolSize: 9 }], weeklyRule: { count: 6 } }, "r1", 9), 2, "a slot's own figure");
});

// --- 2 · Profile: one notifications section ----------------------------------------------

const comps = (d) => [...d.doc.querySelectorAll("#alertCompetitions [data-notif-competition]")].map((b) => `${b.textContent}|${b.getAttribute("aria-pressed")}`);

test("P1 · Profile: the 1.9 'Kick-off reminders, per competition' block is gone; the same mute is one row under the Alerts switches", async () => {
  const s = await adminServer({ count: 6 });
  const d = await bootDevice(s, { storage: { ...ADMIN, prem_oracle_muted_competitions: JSON.stringify(["ELC"]) } });
  await d.tap("#profileButton");
  await d.settle();
  const dialog = d.doc.getElementById("profileDialog");
  assert.doesNotMatch(dialog.textContent, /Kick-off reminders, per competition/);
  assert.equal(d.doc.getElementById("notificationPrefs"), null, "no second Notifications section");
  assert.equal(dialog.querySelectorAll(".eyebrow").length, [...dialog.querySelectorAll(".eyebrow")].filter((e) => e.textContent !== "Notifications").length);
  const row = d.doc.getElementById("alertCompetitions");
  assert.equal(row.hidden, false);
  assert.ok(row.closest("#matchdayAlerts"), "inside Alerts");
  assert.ok(row.compareDocumentPosition(d.doc.getElementById("matchdayAlertsList")) & d.win.Node.DOCUMENT_POSITION_PRECEDING, "under the switches");
  assert.equal(row.textContent.replace(/\s+/g, " ").trim(), "Competitions: Premier League ✓ · Championship ✕", "the player's existing mute, as it was");
  assert.deepEqual(comps(d), ["Premier League ✓|true", "Championship ✕|false"]);
  // Tap Championship: on, saved exactly as the 1.9 checkbox saved it.
  await d.tap('#alertCompetitions [data-notif-competition="ELC"]');
  await d.settle(); await sleep(20); await d.settle();
  assert.deepEqual(comps(d), ["Premier League ✓|true", "Championship ✓|true"]);
  assert.deepEqual(JSON.parse(s.kv.store.get("push:me")).mute, []);
  assert.equal(d.storage().prem_oracle_muted_competitions, "[]");
  await d.tap('#alertCompetitions [data-notif-competition="PL"]');
  await d.settle(); await sleep(20); await d.settle();
  assert.deepEqual(JSON.parse(s.kv.store.get("push:me")).mute, ["PL"]);
  d.close();
});

test("P1 · an existing player's delivery is unchanged: opening Profile writes nothing; their mute stays as stored", async () => {
  const s = await adminServer({ count: 6 });
  s.kv.store.set("push:me", JSON.stringify({ token: "tok", appVersion: "1.10.0", mute: ["ELC"], reveal: true, results: true }));
  const before = s.kv.store.get("push:me");
  const d = await bootDevice(s, { storage: { ...ADMIN, prem_oracle_muted_competitions: JSON.stringify(["ELC"]) } });
  await d.tap("#profileButton");
  await d.settle(); await sleep(20); await d.settle();
  assert.deepEqual(JSON.parse(s.kv.store.get("push:me")).mute, ["ELC"], "the server still mutes the Championship");
  assert.equal(JSON.parse(s.kv.store.get("push:me")).token, JSON.parse(before).token);
  d.close();
});

test("P1 · iOS notifications off: the competitions row hides with the switches", async () => {
  const s = await adminServer({ count: 6 });
  const d = await bootDevice(s, { storage: ADMIN, permission: "denied" });
  await d.tap("#profileButton");
  await d.settle();
  assert.equal(d.doc.getElementById("notificationsDenied").hidden, false);
  assert.equal(d.doc.getElementById("alertCompetitions").hidden, true);
  d.close();
});

// --- 3 · the one gentle second ask -------------------------------------------------------

/** League AAAAAA: Matchweek 22 settled (Taff top), Matchweek 23 open. */
async function podiumServer() {
  const md22 = [1, 2, 3].map((n) => done(fx("PL", 22, n, at(-60 + n)), [[2, 1], [1, 1], [0, 2]][n - 1]));
  const md23 = [1, 2, 3].map((n) => fx("PL", 23, n, at(20 + n * 2)));
  const people = ["Taff", "Biggers", "Kav"].map((nick, i) => ({ uid: i === 0 ? "me" : `m${i}`, nick, since: i + 1 }));
  const s = world({ fixtures: [...md22, ...md23], cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people }] });
  await s.refresh();
  const l = JSON.parse(s.kv.store.get("league:AAAAAA"));
  s.kv.store.set("league:AAAAAA", JSON.stringify({ ...l, name: "Sports Media Prem", owner: "m1" }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  s.kv.store.set("custom_slate:AAAAAA:22", published("22", md22, "m1"));
  s.kv.store.set("custom_slate:AAAAAA:23", published("23", md23, "m1"));
  const RESULTS = [[2, 1], [1, 1], [0, 2]];
  md22.forEach((f, i) => s.kv.store.set(`picks:${f.id}`, JSON.stringify({
    me: { p1: RESULTS[i][0], p2: RESULTS[i][1], ts: Date.parse(f.startAt) - HOUR }, m1: { p1: 3, p2: 0, ts: Date.parse(f.startAt) - HOUR } })));
  return s;
}
const ASK = "prem_oracle_notify_ask";
/** A player who saw the first ask and tapped "Not now" (or one who never saw it: `first: false`). */
const player = ({ first = true, declined = true } = {}) => ({
  prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1",
  ...(first ? { [`${ASK}:me`]: "shown" } : {}), ...(first && declined ? { [`${ASK}:declined:me`]: "1" } : {}),
});
const ROUND_TAP = tapOf({ aps: { alert: { title: "Matchweek 22 complete", body: "x" } }, po: { v: 2, k: "round", r: "round-complete", s: "22", places: [{ l: "AAAAAA", place: 1, of: 3, pts: 15 }] } });

// 1.11 (build 47): the podium's door is under League's settled week table.
async function openWeekComplete(d) {
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle(); await sleep(20); await d.settle();
  if (!d.doc.querySelector("[data-round-complete]")) { await d.tap('[data-league-round="prev"]'); await d.settle(); }
  await d.tap("[data-round-complete]");
  await d.settle(); await sleep(1000); await d.settle();
}
const askOpen = (d) => d.doc.getElementById("notifyDialog").open;

test("P1 · second ask: after a 'Not now', the first Week complete the player opens asks once — 'Want a ping when the podium's in?'", async () => {
  const s = await podiumServer();
  const d = await bootDevice(s, { storage: player(), permission: "prompt" });
  await sleep(1000); await d.settle();
  assert.equal(askOpen(d), false, "never at launch");
  await openWeekComplete(d);
  assert.ok(d.doc.querySelector(".podium-steps"), "on Week complete");
  assert.equal(askOpen(d), true, "the second ask");
  assert.equal(d.doc.getElementById("notifyTitle").textContent, "Want a ping when the podium's in?");
  assert.equal(d.doc.querySelector("[data-notify-allow]").textContent, "Remind me");
  assert.equal(d.doc.querySelector("[data-notify-later]").textContent, "Not now");
  assert.equal(d.doc.getElementById("notifyEyebrow").hidden, true);
  assert.equal(d.doc.getElementById("notifyHint").hidden, true);
  assert.equal(d.notify.asks, 0, "iOS only on Remind me");
  await d.tap("[data-notify-later]");
  assert.equal(askOpen(d), false);
  // Back and in again; then a new launch: never again.
  await d.tap("[data-round-complete-close]");
  await d.tap("[data-round-complete]");
  await d.settle(); await sleep(1000); await d.settle();
  assert.equal(askOpen(d), false, "never twice");
  const stored = d.storage();
  d.close();
  const again = await bootDevice(s, { storage: stored, permission: "prompt" });
  await openWeekComplete(again);
  assert.equal(askOpen(again), false, "never again after the second Not now");
  assert.equal(again.notify.asks, 0);
  // Profile → Alerts still works: switching one on asks iOS on that tap.
  await again.tap("#profileButton");
  await again.settle();
  const box = again.doc.querySelector("[data-alert-pref='lock']");
  box.checked = false; box.dispatchEvent(new again.win.Event("change", { bubbles: true }));
  await again.settle();
  box.checked = true; box.dispatchEvent(new again.win.Event("change", { bubbles: true }));
  await again.settle(); await sleep(20); await again.settle();
  assert.equal(again.notify.asks, 1, "Profile → Alerts can still ask iOS");
  again.close();
});

test("P1 · second ask: 'Remind me' asks iOS once, and registers", async () => {
  const s = await podiumServer();
  const d = await bootDevice(s, { storage: player(), permission: "prompt", afterAsk: "granted" });
  await openWeekComplete(d);
  assert.equal(askOpen(d), true);
  await d.tap("[data-notify-allow]");
  await d.settle();
  assert.equal(d.notify.asks, 1);
  assert.equal(d.notify.registers, 1);
  d.close();
});

test("P1 · second ask: never without a prior 'Not now', never once iOS has answered", async () => {
  const s = await podiumServer();
  // Never shown the first ask (or shown it with no Not now recorded): no second.
  for (const storage of [player({ first: false }), player({ declined: false })]) {
    const d = await bootDevice(s, { storage, permission: "prompt" });
    await openWeekComplete(d);
    assert.equal(askOpen(d), false);
    d.close();
  }
  // Said Not now, then iOS answered some other way (Profile → Alerts, Settings): never.
  for (const permission of ["granted", "denied"]) {
    const d = await bootDevice(s, { storage: player(), permission });
    await openWeekComplete(d);
    assert.equal(askOpen(d), false, permission);
    assert.equal(d.notify.asks, 0);
    d.close();
  }
});

test("P1 · second ask: never at launch — not when the Round complete alert opens Week complete — and never over another sheet", async () => {
  const s = await podiumServer();
  const d = await bootDevice(s, { storage: player(), permission: "prompt", pushTap: ROUND_TAP });
  await d.settle(); await sleep(1000); await d.settle();
  assert.ok(d.doc.querySelector(".podium-steps"), "the alert opened Week complete");
  assert.equal(askOpen(d), false, "not from the alert or at launch");
  // Over a sheet: the Profile opens before the ask would; it waits for another visit.
  await d.tap("[data-round-complete-close]");
  await d.tap("[data-round-complete]");
  d.doc.getElementById("profileDialog").showModal();
  await d.settle(); await sleep(1000); await d.settle();
  assert.equal(askOpen(d), false, "never over another sheet");
  d.doc.getElementById("profileDialog").close();
  assert.equal(d.storage()[`${ASK}:second:me`], undefined, "not used up");
  await d.tap("[data-round-complete-close]");
  await d.tap("[data-round-complete]");
  await d.settle(); await sleep(1000); await d.settle();
  assert.equal(askOpen(d), true, "the next visit asks");
  d.close();
});

test("P1 · the first ask's 'Not now' and × both earn the second ask", async () => {
  const s = await podiumServer();
  for (const button of ["[data-notify-later]", "[data-notify-dismiss]"]) {
    const d = await bootDevice(s, { storage: player({ first: false }), permission: "prompt" });
    d.run(`scheduleReminderOffer("save")`);
    await sleep(1000); await d.settle();
    assert.equal(askOpen(d), true, "the first ask");
    await d.tap(button);
    assert.equal(d.storage()[`${ASK}:declined:me`], "1", button);
    d.close();
  }
});

// --- 4 · the podium card -----------------------------------------------------------------

function recorder() {
  const marks = [];
  const fills = [];
  const rects = [];
  const state = { font: "", fillStyle: "", textAlign: "left" };
  const ctx = new Proxy({
    fillText: (t, x, y) => marks.push({ text: String(t), x, y, font: state.font }),
    measureText: (t) => ({ width: String(t).length * (Number(/(\d+)px/.exec(state.font)?.[1] || 24) * 0.58) }),
    setTransform: () => {}, fillRect: (x, y, w, h) => fills.push({ x, y, w, h, fill: state.fillStyle }),
    save: () => {}, restore: () => {}, beginPath: () => {}, closePath: () => {}, moveTo: () => {}, lineTo: () => {},
    arcTo: () => {}, arc: () => {}, fill: () => {}, stroke: () => {}, clip: () => {}, quadraticCurveTo: () => {},
    createLinearGradient: () => ({ addColorStop() {} }),
  }, { get: (t, k) => (k in t ? t[k] : state[k]), set: (t, k, v) => { state[k] = v; return true; } });
  return { canvas: { width: 0, height: 0, getContext: () => ctx, toDataURL: () => "data:image/png;base64,AAAA" }, marks, fills, rects };
}
const CARD_NAMES = ["drawPodiumCard", "podiumCardLayout", "PODIUM_STEP_RATIO", "podiumNamesD", "podiumOrderD", "podiumStepsD", "podiumAwardsD", "cardCanvas", "drawCardHeader", "drawCardFooter",
  "drawFitted", "fitText", "ellipsise", "roundedRect", "cardFont", "CARD", "CARD_W", "CARD_W_PX", "CARD_H_PX", "CARD_PAD", "CARD_HEAD_H", "CARD_GAP", "CARD_FOOT_H",
  "CARD_ROW_H", "CARD_TYPE_FLOOR", "PODIUM_CARD_STYLE", "PLACE_EMOJI", "ORDINALS", "ordinal", "weeklyRanks", "sharedRankByUid"];
function cardBox() {
  const made = [];
  const b = load(CARD_NAMES, { uid: () => "me", inviteLinkFor: (c) => `https://abigwood.github.io/prem-oracle/?league=${c}`,
    document: { createElement: () => { const r = recorder(); made.push(r); return r.canvas; } } });
  b.__made = made;
  return b;
}
const PLACES = ["gold", "silver", "bronze"];
function serverPodium(table) {
  const places = Math.min(3, table.length);
  return table.filter((r) => r.pts > 0).map((r) => ({ uid: r.uid, rank: table.filter((o) => o.pts > r.pts).length + 1, pts: r.pts }))
    .filter((r) => r.rank <= places).map((r) => ({ ...r, place: PLACES[r.rank - 1] }));
}
const table = (...pts) => pts.map((p, i) => ({ uid: i === 0 ? "me" : `u${i}`, nick: ["Taff", "Benaud", "Kav", "Duey", "Hoops", "Robbo"][i], pts: p, exact: 0 }));

for (const [n, pts] of [[1, [10, 10, 10, 10, 6]], [2, [9, 9, 7, 6]], [3, [14, 12, 11, 8]]]) {
  test(`P1 · podium card, ${n} step${n === 1 ? "" : "s"}: doesn't throw, and the steps fill the frame between header and footer`, () => {
    const b = cardBox();
    const t = table(...pts);
    const steps = JSON.parse(JSON.stringify(b.podiumStepsD(t, serverPodium(t), t.length, "me")));
    assert.equal(steps.length, n);
    assert.doesNotThrow(() => b.drawPodiumCard({ league: { name: "Office Sweepstake", code: "TIEFOR" }, label: "Matchweek 22", steps }));
    const { marks } = b.__made.at(-1);
    const top = b.CARD_HEAD_H + b.CARD_GAP;
    const stepsH = b.CARD_H_PX - b.CARD_HEAD_H - b.CARD_GAP * 2 - b.CARD_FOOT_H;
    const floor = top + stepsH;
    // The highest thing drawn in the steps area (the top medal) sits close under the header…
    const inSteps = marks.filter((m) => m.y > top && m.y < floor);
    const highest = Math.min(...inSteps.map((m) => m.y));
    const medalSize = Number(/(\d+)px/.exec(inSteps.find((m) => m.y === highest).font)[1]);
    assert.ok(highest - medalSize - top <= 120, `${n} step(s): ${highest - medalSize - top}px of empty space under the header`);
    // …and the steps area is used from there to the floor: at least 85% of it.
    assert.ok((floor - (highest - medalSize)) / stepsH >= 0.85);
    // Nothing drawn above the header or into the footer.
    assert.ok(inSteps.every((m) => m.y - medalSize >= top - 1));
    // The layout keeps the podium's shape: 1st tallest, then 2nd, then 3rd.
    const layout = b.podiumCardLayout(b.podiumOrderD(steps), stepsH);
    const hs = Object.entries(layout.blockH).sort((x, y) => x[0] - y[0]).map(([, h]) => h);
    for (let i = 1; i < hs.length; i++) assert.ok(hs[i] < hs[i - 1], "each step lower than the one before");
    // Fewer steps: wider columns and larger type.
    if (n < 3) assert.ok(layout.colW > (b.CARD_W - b.CARD_PAD * 2 - 56) / 3);
  });
}

test("P1 · podium card: long names and big ties still fit for 1, 2 and 3 steps", () => {
  const b = cardBox();
  const LONG = "Bartholomew-Fitzwilliam the Unbelievably Long-Named";
  for (const pts of [[5, 5, 5, 5, 5, 5], [9, 9, 9, 7, 7], [9, 8, 8, 7, 7, 7]]) {
    const t = table(...pts).map((r) => ({ ...r, nick: `${LONG} ${r.nick}` }));
    const steps = JSON.parse(JSON.stringify(b.podiumStepsD(t, serverPodium(t), t.length, "me")));
    assert.doesNotThrow(() => b.drawPodiumCard({ league: { name: LONG, code: "LONGXX" }, label: "Weekend round", steps }));
    const top = b.CARD_HEAD_H + b.CARD_GAP;
    const { marks } = b.__made.at(-1);
    // The top medal (the highest thing on the steps) still starts below the header.
    const medal = marks.find((m) => m.text === "🏆");
    assert.ok(medal.y - Number(/(\d+)px/.exec(medal.font)[1]) >= top, "nothing pushed up into the header");
  }
});
