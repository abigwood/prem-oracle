// v1.10 Slice C · 8 (HARD TEST) — every alert type and the invite link open
// the right league AND the right screen, from a FULLY CLOSED app and from a
// BACKGROUNDED one. The whole app boots in JSDOM against the real worker
// (boot_harness.mjs); Capacitor delivers taps and links the way iOS does.
//
// Also here, because they need a real boot: joining survives an app kill in
// the middle of Quick pick (C7), the opening screen on a real launch (C6), and
// the offline bar (C10).
import test from "node:test";
import assert from "node:assert/strict";
import { bootDevice, tapOf } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const HOUR = 3600e3;
const iso = (h) => new Date(Date.now() + h * HOUR).toISOString();
const MATRIX = [];

/** Two leagues this device plays (it runs BBBBBB), one it was invited to. */
async function server() {
  const fixtures = [
    fx("PL", 23, 1, iso(20)), fx("PL", 23, 2, iso(22)), fx("PL", 23, 3, iso(26)),
    fx("PL", 24, 1, iso(170)), fx("PL", 24, 2, iso(172)),
  ];
  const s = world({
    fixtures, cutoff: null, leagues: [
      { code: "AAAAAA", competitions: ["PL"], members: [{ uid: "host-a" }, { uid: "me" }] },
      { code: "BBBBBB", competitions: ["PL"], members: [{ uid: "me" }, { uid: "mate" }] },
      { code: "CCCCCC", competitions: ["PL"], members: [{ uid: "host-c" }] },
    ],
  });
  await s.refresh();
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA", "BBBBBB"], recovery: "amber-score-oracle" }));
  for (const [uid, code] of [["host-a", "AAAAAA"], ["me", "BBBBBB"]]) {
    const r = await s.post("/league/slate", { uid, code, period: "23", mode: "custom", fixtureIds: fixtures.slice(0, 3).map((f) => f.id) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  s.fixtures = fixtures;
  return s;
}

const DEVICE = {
  prem_oracle_uid: "me", prem_oracle_name: "Taff",
  prem_oracle_leagues: JSON.stringify(["AAAAAA", "BBBBBB"]), prem_oracle_active_league: "AAAAAA",
};

/** Puts a running app somewhere ELSE first: Rules tab, Profile open — so a tap has to move it. */
async function busyElsewhere(device) {
  await device.tap('.bottom-nav button[data-view="rules"]');
  device.doc.getElementById("profileButton").click();
  await device.settle();
  assert.equal(device.doc.getElementById("profileDialog").open, true);
}

function expectScreen(device, want, label) {
  const p = device.peek();
  const got = {
    league: p.league, tab: device.activeTab(), header: device.headerLeague(),
    matchday: p.matchday?.view ?? null, card: p.expanded, picker: p.picker,
  };
  for (const [key, value] of Object.entries(want)) assert.deepEqual(got[key], value, `${label}: ${key}`);
  // Nothing is left over the destination.
  for (const id of ["profileDialog", "leaguesSheet"]) assert.equal(device.doc.getElementById(id).open, false, `${label}: ${id} left open`);
  assert.equal(p.quickPick, null, `${label}: Quick pick left over the screen`);
  assert.deepEqual(device.errors, [], `${label}: page errors`);
  assert.deepEqual(device.unversioned, [], `${label}: a request without appVersion`);
  return got;
}

const CASES = (s) => {
  const [f1, f2] = s.fixtures;
  const t = Date.parse(f1.startAt);
  return [
    ["Games in", { aps: {}, po: { v: 1, l: "BBBBBB" } },
      { league: "BBBBBB", tab: "picks", header: "Secret BBBBBB Club", matchday: null, card: null }],
    ["1-hour lock · 1 game", { po: { v: 2, k: "lock", t, r: "match", f: f1.id, l: "BBBBBB", m: [{ f: f1.id, h: "ARS", a: "BRE" }] } },
      { league: "BBBBBB", tab: "picks", header: "Secret BBBBBB Club", matchday: null, card: f1.id }],
    ["1-hour lock · 2+ games", { po: { v: 2, k: "lock", t, r: "mypicks", l: "BBBBBB", m: [{ f: f1.id }, { f: f2.id }] } },
      { league: "BBBBBB", tab: "picks", header: "Secret BBBBBB Club", matchday: null, card: null }],
    ["Picks revealed", { po: { v: 2, k: "reveal", t } },
      { tab: "picks", matchday: "reveal" }],
    // 1.11 (build 47): a day's results open My Picks on that day's round (no scorecard);
    // Round complete opens Week complete on League (here no round has settled, so League).
    ["Results", { po: { v: 2, k: "results", d: f1.startAt.slice(0, 10) } },
      { tab: "picks", matchday: null, card: null }],
    ["Round complete", { po: { v: 2, k: "round", r: "round-complete", s: "r2027-02-05-we", places: [{ l: "BBBBBB", place: 1, of: 2, pts: 5 }] } },
      { league: "BBBBBB", tab: "league", header: "Secret BBBBBB Club", matchday: null }],
    ["Admin reminder", { po: { v: 1, l: "BBBBBB", r: "picker", p: "24" } },
      { league: "BBBBBB", tab: "league", header: "Secret BBBBBB Club", picker: "24" }],
    ["Succession", { po: { v: 1, l: "BBBBBB", r: "league" } },
      { league: "BBBBBB", tab: "league", header: "Secret BBBBBB Club", picker: null }],
  ];
};

for (const state of ["closed", "backgrounded"]) {
  test(`C8 · every alert type from a ${state.toUpperCase()} app opens the right league and screen`, async () => {
    const s = await server();
    for (const [name, payload, want] of CASES(s)) {
      const device = state === "closed"
        ? await bootDevice(s, { storage: DEVICE, pushTap: tapOf(payload) })
        : await bootDevice(s, { storage: DEVICE });
      if (state === "backgrounded") {
        await busyElsewhere(device);
        await device.pushWhileRunning(tapOf(payload));
      }
      const got = expectScreen(device, want, `${name} (${state})`);
      if (want.card) assert.ok(device.doc.querySelector(`[data-pick-row="${want.card}"]`), `${name}: the card is on screen`);
      if (want.picker) assert.ok(device.doc.querySelector("[data-picker-commit], .picker-layer, [data-picker-close]"), `${name}: the picker is drawn`);
      MATRIX.push([name, state, `${got.tab}${got.matchday ? ` › ${got.matchday}` : ""}${got.card ? " › match card" : ""}${got.picker ? ` › picker (${got.picker})` : ""}`,
        want.league ? got.league : "every league it covers (one screen)"]);
      device.close();
    }
  });
}

// --- the invite link ---------------------------------------------------------------

const INVITE = (code) => `https://abigwood.github.io/prem-oracle/?league=${code}`;

test("C8 · invite link from a CLOSED app (the 1.9 fix re-checked): the join sheet, named, over a league that did not move", async () => {
  const s = await server();
  const device = await bootDevice(s, { storage: DEVICE, launchUrl: INVITE("CCCCCC") });
  const sheet = device.doc.getElementById("joinDialog");
  assert.equal(sheet.open, true, "the join sheet is open");
  assert.equal(device.doc.getElementById("joinLeagueName").textContent, "Join Secret CCCCCC Club");
  assert.equal(device.doc.getElementById("joinDisplayName").value, "Taff", "prefilled, and not cleared by the boot that followed");
  assert.equal(device.peek().league, "AAAAAA", "an invitation is not a switch");
  assert.equal(device.peek().launchRouted, true, "the opening-screen rule leaves it alone");
  // The 1.9 fix: the link is followed BEFORE identity settles, and only once.
  const ids = device.requests.filter((r) => r.startsWith("/state?code=CCCCCC"));
  assert.equal(ids.length, 1, `identified once: ${ids}`);
  assert.ok(device.requests.indexOf(ids[0]) < device.requests.indexOf("/me?uid=me") + 1 || device.requests.indexOf(ids[0]) < 3,
    "followed at launch, not after /me");
  MATRIX.push(["Invite link (not yet a member)", "closed", "join sheet", "CCCCCC"]);
  // Typing while nothing else happens is not undone.
  device.doc.getElementById("joinDisplayName").value = "Taffy";
  await device.settle();
  assert.equal(device.doc.getElementById("joinDisplayName").value, "Taffy");
  device.close();
});

test("C8 · invite link from a BACKGROUNDED app, and a link to a league already played (both states)", async () => {
  const s = await server();
  const running = await bootDevice(s, { storage: DEVICE });
  await busyElsewhere(running);
  running.doc.getElementById("profileDialog").close();
  await running.linkWhileRunning(INVITE("CCCCCC"));
  assert.equal(running.doc.getElementById("joinDialog").open, true);
  assert.equal(running.doc.getElementById("joinLeagueName").textContent, "Join Secret CCCCCC Club");
  MATRIX.push(["Invite link (not yet a member)", "backgrounded", "join sheet", "CCCCCC"]);
  running.close();
  for (const state of ["closed", "backgrounded"]) {
    const device = state === "closed"
      ? await bootDevice(s, { storage: DEVICE, launchUrl: INVITE("BBBBBB") })
      : await bootDevice(s, { storage: DEVICE });
    if (state === "backgrounded") { await device.tap('.bottom-nav button[data-view="rules"]'); await device.linkWhileRunning(INVITE("BBBBBB")); }
    assert.equal(device.doc.getElementById("joinDialog").open, false, "a member is not asked to join");
    assert.equal(device.peek().league, "BBBBBB");
    assert.equal(device.activeTab(), "picks");
    assert.equal(device.headerLeague(), "Secret BBBBBB Club");
    MATRIX.push(["Invite link (already a member)", state, "picks", "BBBBBB"]);
    device.close();
  }
});

// --- C7 · joining survives an app kill mid-Quick-pick ---------------------------------

test("C7 · join from a closed-app invite, kill the app mid-Quick-pick, relaunch: still a member, nothing lost", async () => {
  const s = await server();
  const fresh = { prem_oracle_uid: "newbie", prem_oracle_leagues: "[]" };
  const device = await bootDevice(s, { storage: fresh, launchUrl: INVITE("BBBBBB") });
  assert.equal(device.doc.getElementById("joinDialog").open, true);
  device.doc.getElementById("joinDisplayName").value = "Newbie";
  await device.tap("#joinSubmit");
  // In Quick pick, header and count as specified.
  const layer = device.doc.getElementById("quickPickLayer");
  assert.equal(layer.hidden, false);
  assert.equal(layer.querySelector(".qp-in").textContent, "✓ You're in Secret BBBBBB Club");
  assert.equal(layer.querySelector("#qpTitle").textContent, "QUICK PICK · 1 OF 3");
  // The membership already exists — on the server and on the phone.
  assert.ok(s.kv.store.has("member:BBBBBB:newbie"), "the server membership was made by the nickname tap");
  assert.deepEqual(JSON.parse(device.storage().prem_oracle_leagues), ["BBBBBB"]);
  // One pick saved, then the app is killed on match 2.
  await device.tap('[data-qp-step="0"][data-qp-delta="1"]');
  await device.tap('[data-qp-step="1"][data-qp-delta="-1"]');
  await device.tap("[data-qp-save]");
  assert.equal(layer.querySelector("#qpTitle").textContent, "QUICK PICK · 2 OF 3");
  const saved = device.storage();
  device.close();                                    // killed
  assert.deepEqual(device.unversioned, [], "join, Quick pick and its picks all name the version");
  const relaunched = await bootDevice(s, { storage: saved });
  assert.deepEqual([...relaunched.peek().leagues], ["BBBBBB"], "still in the league");
  assert.equal(relaunched.peek().league, "BBBBBB");
  assert.equal(relaunched.peek().quickPick, null, "Quick pick does not come back by itself");
  assert.equal(relaunched.activeTab(), "picks", "two games still owed: the opening screen is My Picks");
  assert.equal(relaunched.headerTitle(), "My Picks");
  assert.equal(relaunched.doc.querySelector("#tabHead .status-pill [aria-hidden]").textContent, "1 OF 3");
  const pick = JSON.parse(s.kv.store.get(`picks:${s.fixtures[0].id}`) || "{}").newbie;
  assert.deepEqual([pick?.p1, pick?.p2], [1, 0], "the pick saved before the kill is on the server");
  relaunched.close();
});

test("C7 · Finish later lands on League with the pick kept; Skip leaves that game unpicked", async () => {
  const s = await server();
  const device = await bootDevice(s, { storage: { prem_oracle_uid: "late", prem_oracle_leagues: "[]" }, launchUrl: INVITE("BBBBBB") });
  device.doc.getElementById("joinDisplayName").value = "Late";
  await device.tap("#joinSubmit");
  await device.tap("[data-qp-skip]");
  assert.equal(device.doc.querySelector("#qpTitle").textContent, "QUICK PICK · 2 OF 3");
  await device.tap('[data-qp-step="0"][data-qp-delta="1"]');
  await device.tap('[data-qp-step="1"][data-qp-delta="1"]');
  await device.tap("[data-qp-save]");
  await device.tap("[data-qp-later]");
  // The recovery moment (first join issued a code), then League.
  const recovery = device.doc.getElementById("recoveryDialog");
  assert.equal(recovery.open, true, "the recovery moment comes as Quick pick is left");
  assert.equal(device.doc.getElementById("recoveryCode").textContent, JSON.parse(s.kv.store.get("user:late")).recovery);
  // Continue submits the dialog's own form (method="dialog"), which closes it on
  // iOS; JSDOM does not implement that submission, so the close is the platform's.
  recovery.close();
  await device.settle();
  assert.equal(device.activeTab(), "league");
  assert.equal(device.peek().quickPick, null);
  assert.ok(s.kv.store.has("member:BBBBBB:late"));
  assert.equal(JSON.parse(s.kv.store.get(`picks:${s.fixtures[0].id}`) || "{}").late, undefined, "the skipped game has no pick");
  assert.ok(JSON.parse(s.kv.store.get(`picks:${s.fixtures[1].id}`)).late, "the saved one stands");
  device.close();
});

// --- C6 · the opening screen, on a real launch ---------------------------------------------

test("C6 · real launch: games owed → My Picks; everything picked → League", async () => {
  const s = await server();
  const owed = await bootDevice(s, { storage: DEVICE });
  assert.equal(owed.activeTab(), "picks");
  owed.close();
  for (const f of s.fixtures.slice(0, 3)) {
    s.kv.store.set(`picks:${f.id}`, JSON.stringify({ me: { p1: 1, p2: 1, ts: Date.now() - 1000 } }));
  }
  const done = await bootDevice(s, { storage: DEVICE });
  assert.equal(done.activeTab(), "league", "nothing owed in either league");
  assert.equal(done.headerTitle(), "My League");
  done.close();
});

// --- C10 · offline ---------------------------------------------------------------------

const visibleText = (device) => device.doc.getElementById("app").textContent.replace(/\s+/g, " ").trim();

test("C10 · the network drops mid-session: cached screens stay, ONE quiet bar, no pop-ups; Retry; back online", async () => {
  const s = await server();
  const device = await bootDevice(s, { storage: DEVICE });
  const bar = device.doc.getElementById("offlineBar");
  assert.equal(bar.hidden, true, "online: no bar");
  assert.deepEqual(device.unversioned, []);
  const picksBefore = device.doc.querySelectorAll("[data-pick-row]").length;
  assert.ok(picksBefore >= 3);
  device.setOnline(false);
  await device.settle();
  assert.equal(bar.hidden, false);
  assert.equal(bar.querySelector("span").textContent, "Offline · showing what this phone last saw");
  assert.equal(bar.querySelector("[data-offline-retry]").textContent, "Retry");
  // Every tab, a league switch and a Retry while still offline: content stays,
  // nothing pops up.
  for (const tab of ["league", "rules", "picks"]) {
    await device.tap(`.bottom-nav button[data-view="${tab}"]`);
    assert.ok(visibleText(device).length > 40, `${tab}: not blank`);
    assert.equal(device.doc.querySelectorAll(".flash-error").length, 0, `${tab}: an error pop-up`);
  }
  await device.tap('.bottom-nav button[data-view="league"]');
  // v1.10 D: the league's name is the header's; the body is its table.
  assert.equal(device.headerLeague(), "Secret AAAAAA Club");
  assert.match(visibleText(device), /Nick-host-a/, "the cached league table is shown");
  await device.tap("[data-open-leagues]");
  await device.tap('[data-choose-league="BBBBBB"]');
  assert.equal(device.headerLeague(), "Secret BBBBBB Club");
  assert.match(visibleText(device), /Invite · BBBBBB/, "the other league, from this phone's cache");
  assert.match(visibleText(device), /Nick-mate/, "its season, from this phone's cache");
  await device.tap('.bottom-nav button[data-view="picks"]');
  assert.equal(device.doc.querySelectorAll("[data-pick-row]").length, 3, "the cached week, not a blank");
  await device.tap("[data-offline-retry]");
  assert.equal(bar.hidden, false, "still offline after Retry");
  assert.equal(device.doc.querySelectorAll(".flash-error").length, 0);
  assert.deepEqual(device.errors, []);
  // The connection comes back: one refresh, the bar goes.
  const before = device.requests.length;
  device.setOnline(true);
  await device.settle();
  assert.equal(bar.hidden, true);
  assert.ok(device.requests.length > before, "it refreshed");
  device.close();
});

test("C10 · a relaunch with no connection opens on what the phone last saw, with the bar", async () => {
  const s = await server();
  const first = await bootDevice(s, { storage: DEVICE });
  const saved = first.storage();
  first.close();
  const device = await bootDevice(s, { storage: saved, online: false });
  assert.equal(device.doc.getElementById("offlineBar").hidden, false);
  assert.equal(device.headerLeague(), "Secret AAAAAA Club");
  assert.ok(visibleText(device).length > 40, "not a blank screen");
  assert.equal(device.doc.querySelectorAll(".flash-error").length, 0);
  device.close();
});

test("C8 · the deep-link matrix", (t) => {
  t.diagnostic("\n" + ["| Alert / link | App state | Screen | League |", "|---|---|---|---|",
    ...MATRIX.map((row) => `| ${row.join(" | ")} |`)].join("\n"));
  assert.ok(MATRIX.length >= 20);
});
