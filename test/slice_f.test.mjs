// v1.10 Slice F — the admin flow, growth, and alert settings.
//
// Booted against the real worker (test/boot_harness.mjs): the admin's League
// tab, the picker to "Week N is live", a brand-new league, create-league for
// a player who runs nothing, the admin-left handover, Profile → Alerts (and
// iOS notifications off), the invite page's Open Graph tags, and when the iOS
// permission is asked.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { bootDevice, buildFromGit, API } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (d) => d.doc.querySelector("#app").textContent.replace(/\s+/g, " ");
const ukDayTime = (ms) => {
  const part = (o) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", ...o }).format(new Date(ms));
  return `${part({ weekday: "short" })} ${part({ hour: "2-digit", minute: "2-digit" })}`;
};

/**
 * Matchweek 23, six games from ~40 hours out, nothing published yet (unless
 * `slate`). `leagues` as the slots world takes them; the first member owns.
 */
async function server({ leagues, slate = null, count = 3 } = {}) {
  const md23 = [1, 2, 3, 4, 5, 6].map((n) => fx("PL", 23, n, at(40 + n * 2)));
  const s = world({ fixtures: md23, cutoff: null, leagues: leagues.map((l) => ({ ...l, rule: { method: "manual", competitionScope: "PL", count } })) });
  await s.refresh();
  const users = {};
  for (const l of leagues) {
    const league = JSON.parse(s.kv.store.get(`league:${l.code}`));
    s.kv.store.set(`league:${l.code}`, JSON.stringify({ ...league, name: l.name || league.name }));
    for (const m of l.members) (users[m.uid] ||= { uid: m.uid, nickname: m.nick, leagues: [], recovery: `rec-${m.uid}-code` }).leagues.push(l.code);
  }
  // Each member's account, as the worker keeps it (the app reconciles its leagues against it).
  for (const [uid, user] of Object.entries(users)) s.kv.store.set(`user:${uid}`, JSON.stringify(user));
  if (slate) {
    const ids = md23.slice(0, slate.n).map((f) => f.id);
    s.kv.store.set(`custom_slate:${slate.code}:23`, JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: "23", fixtureIds: ids,
      setBy: slate.auto ? null : leagues[0].members[0].uid, lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: ids, mode: "custom" }],
      ...(slate.auto ? { autoPicked: true, ruleSource: "auto-published:fallback-random" } : {}) }));
  }
  s.md23 = md23;
  return s;
}
const people = (...nicks) => nicks.map((nick, i) => ({ uid: i === 0 ? "me" : `m${i}`, nick, since: i + 1 }));
const device = (codes, uid = "me", nick = "Taff") => ({ prem_oracle_uid: uid, prem_oracle_name: nick, prem_oracle_leagues: JSON.stringify(codes),
  prem_oracle_active_league: codes[0], [`prem_oracle_recovery_ack:${uid}`]: "1" });

// --- 1 · the admin's League tab --------------------------------------------------------

test("F1 · admin League tab, a new league: 'Set your first matches' on one line (days spoken), and the real auto-pick deadline and count", async () => {
  const s = await server({ leagues: [{ code: "AAAAAA", name: "Sports Media Prem", competitions: ["PL"], members: people("Taff", "Kav", "Duey") }] });
  const d = await bootDevice(s, { storage: device(["AAAAAA"]) });
  await d.tap('.bottom-nav button[data-view="league"]');
  // v1.12.1 build 69 · B: the shared status bar — "Set Matchweek 23's games ›" / "Admin · before <deadline>".
  const cta = d.doc.querySelector(".lsb.lsb-set");
  assert.ok(cta, "the admin's door is on the League tab");
  assert.equal(cta.dataset.openPicker, "23");
  assert.equal(cta.querySelector(".lsb-main").textContent, "Set Matchweek 23's games ›");
  assert.doesNotMatch(cta.textContent, /usually/);
  // The deadline is the worker's fallback: a day before the round's first kick-off.
  const deadline = Date.parse(s.md23[0].startAt) - 24 * HOUR;
  assert.equal(cta.querySelector(".lsb-sub").textContent, `Admin · before ${ukDayTime(deadline)}`);
  d.close();
});

test("F1 · a league the player only plays in shows no admin controls; the switcher moves between them", async () => {
  const s = await server({ leagues: [
    { code: "AAAAAA", name: "Sports Media Prem", competitions: ["PL"], members: people("Taff", "Kav") },
    { code: "BBBBBB", name: "Office Predictor", competitions: ["PL"], members: [{ uid: "m9", nick: "Kav", since: 1 }, { uid: "me", nick: "Taff", since: 2 }] },
  ] });
  const d = await bootDevice(s, { storage: device(["AAAAAA", "BBBBBB"]) });
  await d.tap('.bottom-nav button[data-view="league"]');
  assert.ok(d.doc.querySelector(".lsb.lsb-set"), "admin in Sports Media Prem");
  d.run('chooseLeague("BBBBBB")');
  await d.settle();
  assert.equal(d.headerLeague(), "Office Predictor");
  for (const sel of [".lsb.lsb-set", ".lsb-edit", ".admin-pick-d", ".admin-live-cta", "[data-open-picker]", ".admin-deadline-d", "[data-manage-open].ghost-pill", ".kick-btn"]) {
    assert.equal(d.doc.querySelector(`#app ${sel}`), null, `${sel} shown to a player`);
  }
  assert.ok(d.doc.querySelector("[data-create-own]"), "anyone can still start their own league");
  d.close();
});

// --- 2 + 3 · the picker, then "Matchweek 23 is live" --------------------------------------

test("F2/F3 · picker as live (tap, 🎲 Surprise me, Use all N, publish confirm) → 'Matchweek 23 is live': games, Edit line-up, N of M picked, Who's in", async () => {
  const s = await server({ leagues: [{ code: "AAAAAA", name: "Sports Media Prem", competitions: ["PL"], members: people("Taff", "Kav", "Duey") }] });
  const d = await bootDevice(s, { storage: device(["AAAAAA"]) });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.tap(".lsb.lsb-set");
  assert.ok(d.doc.querySelector("[data-picker-surprise]").textContent.includes("Surprise me"));
  assert.equal(d.doc.querySelector("[data-picker-all]").textContent, "Use all 6 this week");
  await d.tap("[data-picker-surprise]");
  assert.equal(d.doc.querySelectorAll(".picker-row.is-selected").length, 3, "🎲 deals the usual count");
  // Tap to select: one more.
  await d.tap(".picker-row:not(.is-selected)");
  assert.equal(d.doc.querySelectorAll(".picker-row.is-selected").length, 4);
  await d.tap("[data-picker-set]");
  const confirm = d.doc.querySelector(".picker-confirm");
  assert.ok(confirm, "the publish confirm");
  assert.equal(confirm.querySelector("p").textContent, "You can change the games until the first kick-off.");
  await d.tap("[data-picker-commit]");
  // Published: straight to the round's live screen.
  const live = d.doc.querySelector(".admin-live-d2");
  assert.ok(live, "lands on 'is live'");
  assert.equal(live.querySelector(".live-big").textContent, "Matchweek 23 is live");
  assert.equal(live.querySelector(".live-sub").textContent, "4 games · 3 players");
  assert.equal(live.querySelectorAll(".live-game").length, 4);
  assert.ok(live.querySelector('[data-open-picker="23"][data-amend]'), "Edit line-up ›");
  assert.equal(live.querySelector(".live-note").textContent, "You can change these until the first kick-off");
  assert.equal(live.querySelector(".admin-live-big").textContent, "0 of 3 picked");
  assert.equal(live.querySelector(".live-auto"), null, "the admin picked these");
  await d.tap(".admin-live-d2 [data-whos-in]");
  assert.equal(d.doc.querySelector("#tabHead [data-whos-back]").textContent.trim(), "‹ Matchweek 23");
  await d.tap("#tabHead [data-whos-back]");
  assert.ok(d.doc.querySelector(".admin-live-d2"), "back returns to the live screen");
  await d.tap("[data-admin-live-close]");
  // v1.12.1 build 69 · B: back on League, the shared bar — picks owed — with the admin's Edit link.
  assert.equal(d.doc.querySelector(".lsb.lsb-picks .lsb-main").textContent, "Make your picks ›");
  assert.equal(d.doc.querySelector(".lsb.lsb-picks .lsb-sub").textContent, "Matchweek 23 · 0 of 4 picked");
  assert.match(d.doc.querySelector(".lsb-edit").textContent, /^Edit Matchweek 23's games · until (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d$/);
  // The server holds the admin's four.
  assert.equal(JSON.parse(s.kv.store.get("custom_slate:AAAAAA:23")).fixtureIds.length, 4);
  d.close();
});

test("F3 · a round Prem Oracle picked says '🎲 Picked by Prem Oracle this week' on the live screen", async () => {
  const s = await server({ leagues: [{ code: "AAAAAA", name: "Sports Media Prem", competitions: ["PL"], members: people("Taff", "Kav") }],
    slate: { code: "AAAAAA", n: 3, auto: true } });
  const d = await bootDevice(s, { storage: device(["AAAAAA"]) });
  await d.tap('.bottom-nav button[data-view="league"]');
  // v1.12.1 build 69 · B: League's bar opens My Picks now; the live screen is opened directly here.
  d.win.eval(`adminLiveOpen = { code: "AAAAAA", period: "23" }; render();`);
  await d.settle();
  assert.equal(d.doc.querySelector(".live-auto").textContent, "🎲 Picked by Prem Oracle this week");
  assert.equal(d.doc.querySelectorAll(".live-game").length, 3);
  d.close();
});

// --- 4 · a brand-new league ----------------------------------------------------------------

test("F4 · a brand-new league: 'Just you so far · invite mates ›' (opens the share sheet) and the empty cabinet", async () => {
  const s = await server({ leagues: [{ code: "NEWONE", name: "Barasti Prem", competitions: ["PL"], members: people("Taff") }] });
  const d = await bootDevice(s, { storage: device(["NEWONE"]) });
  await d.tap('.bottom-nav button[data-view="league"]');
  const lonely = d.doc.querySelector(".lonely-d");
  assert.equal(lonely.textContent, "Just you so far · invite mates ›");
  assert.equal(lonely.dataset.shareLeague, "NEWONE");
  assert.match(d.doc.querySelector(".board-d .cabinet-empty-d").textContent, /^🏆 No trophies yet\. Win a weekly podium to earn one\./);
  // A second member: gone.
  await s.post("/join", { uid: "m7", nickname: "Kav", code: "NEWONE" });
  const again = await bootDevice(s, { storage: d.storage() });
  await again.tap('.bottom-nav button[data-view="league"]');
  assert.equal(again.doc.querySelector(".lonely-d"), null);
  d.close(); again.close();
});

// --- 5 · create, open to every player -------------------------------------------------------

test("F5 · a player who runs nothing creates a league: 2 steps, the recovery pop-up's words, then the admin's door", async () => {
  const s = await server({ leagues: [{ code: "AAAAAA", name: "Sports Media Prem", competitions: ["PL"], members: [{ uid: "m1", nick: "Kav", since: 1 }, { uid: "me", nick: "Taff", since: 2 }] }] });
  const d = await bootDevice(s, { storage: device(["AAAAAA"]) });
  await d.tap('.bottom-nav button[data-view="league"]');
  assert.equal(d.doc.querySelector(".lsb.lsb-set"), null, "not an admin yet");
  await d.tap("[data-create-own]");
  await d.tap("[data-wizard-open]");
  d.doc.querySelector("[data-wizard-name]").value = "Barasti Prem";
  await d.tap("[data-wizard-next]");      // step 1: name + competitions
  await d.tap("[data-wizard-next]");      // step 2: how the week works → create
  const code = JSON.parse(d.storage().prem_oracle_leagues).find((c) => c !== "AAAAAA");
  assert.ok(code, "the new league is on the phone");
  assert.equal(JSON.parse(s.kv.store.get(`league:${code}`)).owner, "me", "the creator runs it");
  const pop = d.doc.getElementById("recoveryDialog");
  assert.equal(pop.open, true);
  assert.equal(d.doc.getElementById("recoveryEyebrow").textContent, "League created");
  assert.equal(d.doc.getElementById("recoveryWhy").textContent, "If you change phone, this brings back your name, leagues and points. Don't share it.");
  assert.doesNotMatch(pop.textContent, /one-time|keep this safe/i);
  assert.equal(d.doc.getElementById("recoveryCode").textContent, JSON.parse(s.kv.store.get("user:me")).recovery);
  d.close();
});

test("F5 · Profile keeps the recovery code hidden until tapped", async () => {
  const s = await server({ leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people("Taff", "Kav") }] });
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "amber-score-oracle" }));
  const d = await bootDevice(s, { storage: { ...device(["AAAAAA"]), prem_oracle_recovery: "amber-score-oracle" } });
  await d.tap("#profileButton");
  assert.equal(d.doc.getElementById("profileRecoveryRevealed").hidden, true);
  assert.doesNotMatch(d.doc.getElementById("profileDialog").textContent.replace(/\s+/g, " "), /amber-score-oracle/);
  d.close();
});

// --- 6 · the admin leaves -------------------------------------------------------------------

test("F6 · the admin leaves: the longest-standing member runs it, and sees the admin controls on next launch", async () => {
  // Kav (m1) runs it; Taff (me) joined next, Duey last.
  const members = [{ uid: "m1", nick: "Kav", since: 1 }, { uid: "me", nick: "Taff", since: 2 }, { uid: "m2", nick: "Duey", since: 3 }];
  const s = await server({ leagues: [{ code: "AAAAAA", name: "Sports Media Prem", competitions: ["PL"], members }] });
  const before = await bootDevice(s, { storage: device(["AAAAAA"]) });
  await before.tap('.bottom-nav button[data-view="league"]');
  assert.equal(before.doc.querySelector(".lsb.lsb-set"), null, "a player before the handover");
  const stored = before.storage();
  before.close();
  const left = await s.post("/league/leave", { uid: "m1", code: "AAAAAA" });
  assert.equal(left.status, 200, JSON.stringify(left.body));
  assert.equal(JSON.parse(s.kv.store.get("league:AAAAAA")).owner, "me", "slice B rule: the longest-standing member who stays");
  const after = await bootDevice(s, { storage: stored });
  await after.tap('.bottom-nav button[data-view="league"]');
  assert.equal(after.doc.querySelector(".lsb.lsb-set .lsb-main").textContent, "Set Matchweek 23's games ›");   // v1.12.1 b69 · B
  assert.ok(after.doc.querySelector(".invite-row-d [data-create-own]"), "Manage leagues, through ＋ New league");
  // Duey, still a player.
  const duey = await bootDevice(s, { storage: device(["AAAAAA"], "m2", "Duey") });
  await duey.tap('.bottom-nav button[data-view="league"]');
  assert.equal(duey.doc.querySelector(".lsb.lsb-set"), null);
  after.close(); duey.close();
});

// --- 8 · Profile → Alerts ----------------------------------------------------------------------

const switches = (d) => Object.fromEntries([...d.doc.querySelectorAll("[data-alert-pref]")].map((b) => [b.dataset.alertPref, b.checked]));

test("F8 · Alerts: five switches, all ON for a new player; one switched off reaches the server, counts one anonymous opt-out, and sticks", async () => {
  const s = await server({ leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people("Taff", "Kav") }] });
  const d = await bootDevice(s, { storage: device(["AAAAAA"]) });
  await d.tap("#profileButton");
  await d.settle();
  assert.deepEqual(switches(d), { gamesIn: true, lock: true, reveal: true, results: true, roundComplete: true });
  assert.equal(d.doc.querySelector("#matchdayAlerts .eyebrow").textContent, "Alerts");
  const box = d.doc.querySelector("[data-alert-pref='lock']");
  box.checked = false;
  box.dispatchEvent(new d.win.Event("change", { bubbles: true }));
  await d.settle(); await sleep(20); await d.settle();
  const record = JSON.parse(s.kv.store.get("push:me"));
  assert.equal(record.alerts.lock, false, "the server has it");
  assert.deepEqual(Object.entries(record.alerts).filter(([, on]) => !on).map(([k]) => k), ["lock"]);
  const day = new Date().toISOString().slice(0, 10);
  assert.equal(s.kv.store.get(`alertswitch:off:lock:${day}`), "1", "one anonymous switch-off event");
  assert.ok(![...s.kv.store.keys()].some((k) => k.startsWith("alertswitch:") && /me|AAAAAA/.test(k)), "no player or league in the count");
  // Relaunch on a phone that forgot everything local: the server's answer.
  const fresh = await bootDevice(s, { storage: device(["AAAAAA"]) });
  await fresh.tap("#profileButton");
  await fresh.settle(); await sleep(20); await fresh.settle();
  assert.equal(switches(fresh).lock, false);
  assert.equal(switches(fresh).gamesIn, true);
  d.close(); fresh.close();
});

test("F8 · Alerts with notifications off in iOS: 'Notifications are off for Prem Oracle · Turn on in Settings ›' instead of the switches", async () => {
  const s = await server({ leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people("Taff", "Kav") }] });
  const d = await bootDevice(s, { storage: device(["AAAAAA"]), permission: "denied" });
  await d.tap("#profileButton");
  await d.settle();
  const off = d.doc.getElementById("notificationsDenied");
  assert.equal(off.hidden, false);
  assert.equal(off.textContent, "Notifications are off for Prem Oracle · Turn on in Settings ›");
  assert.equal(d.doc.getElementById("matchdayAlertsList").hidden, true);
  assert.equal(d.notify.asks, 0, "never asks iOS from here");
  d.close();
});

test("F8 · See examples › shows each alert as the lock screen would: no league or mate named", async () => {
  const s = await server({ leagues: [{ code: "AAAAAA", name: "Sports Media Prem", competitions: ["PL"], members: people("Taff", "Kav") }] });
  const d = await bootDevice(s, { storage: device(["AAAAAA"]) });
  await d.tap("#profileButton");
  await d.tap("[data-alert-examples]");
  const sheet = d.doc.getElementById("alertExamples");
  assert.equal(sheet.open, true);
  assert.deepEqual([...sheet.querySelectorAll(".ax-k")].map((e) => e.textContent), ["Games are in", "1 hour before a lock", "Picks revealed", "Results", "Week complete"]);
  assert.doesNotMatch(sheet.textContent, /Sports Media Prem|Kav|Taff/);
  await d.tap("[data-alert-examples-close]");
  assert.equal(sheet.open, false);
  d.close();
});

// --- 9 · when iOS is asked ------------------------------------------------------------------

const INVITE = (code) => `https://abigwood.github.io/prem-oracle/?league=${code}`;

test("F9 · the permission ask: not at launch, not on the join, not during Quick pick — after the first picks ('You're in'), once", async () => {
  const s = await server({ leagues: [{ code: "AAAAAA", name: "Sports Media Prem", competitions: ["PL"], members: people("Kav", "Duey") }],
    slate: { code: "AAAAAA", n: 2 } });
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "newbie", prem_oracle_leagues: "[]" }, launchUrl: INVITE("AAAAAA"), permission: "prompt" });
  const ask = d.doc.getElementById("notifyDialog");
  assert.equal(d.notify.asks, 0, "launch never asks");
  assert.equal(ask.open, false);
  d.doc.getElementById("joinDisplayName").value = "Newbie";
  await d.tap("#joinSubmit");
  assert.equal(ask.open, false, "not on the join");
  await d.tap('[data-qp-step="0"][data-qp-delta="1"]');
  await d.tap('[data-qp-step="1"][data-qp-delta="1"]');
  await d.tap("[data-qp-save]");
  await sleep(1000); await d.settle();
  assert.equal(ask.open, false, "not over Quick pick");
  await d.tap('[data-qp-step="0"][data-qp-delta="1"]');
  await d.tap('[data-qp-step="1"][data-qp-delta="1"]');
  await d.tap("[data-qp-save]");                       // the last game: Quick pick ends
  // The recovery code first; the ask never covers it.
  assert.equal(d.doc.getElementById("recoveryDialog").open, true);
  await sleep(1000); await d.settle();
  assert.equal(ask.open, false, "not over the recovery code");
  await d.tap("[data-recovery-continue]");
  await sleep(1000); await d.settle();
  assert.equal(ask.open, true, "You're in: the ask");
  assert.equal(d.doc.getElementById("notifyEyebrow").textContent, "You're in");
  assert.equal(d.notify.asks, 0, "iOS itself only on Remind me");
  await d.tap("[data-notify-allow]");
  assert.equal(d.notify.asks, 1);
  assert.equal(d.notify.registers, 1);
  // Never again on this phone, whatever is saved next.
  const stored = d.storage();
  d.close();
  const again = await bootDevice(s, { storage: stored, permission: "granted" });
  await sleep(1000); await again.settle();
  assert.equal(again.doc.getElementById("notifyDialog").open, false);
  assert.equal(again.notify.asks, 0);
  again.close();
});

test("F9 · 'Not now' is final, and a player who already answered iOS (allowed or not) is never asked", async () => {
  const s = await server({ leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people("Kav", "Duey") }], slate: { code: "AAAAAA", n: 1 } });
  // Not now.
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "n1", prem_oracle_leagues: "[]" }, launchUrl: INVITE("AAAAAA"), permission: "prompt" });
  d.doc.getElementById("joinDisplayName").value = "N1";
  await d.tap("#joinSubmit");
  await d.tap('[data-qp-step="0"][data-qp-delta="1"]');
  await d.tap('[data-qp-step="1"][data-qp-delta="1"]');
  await d.tap("[data-qp-save]");
  await d.tap("[data-recovery-continue]");
  await sleep(1000); await d.settle();
  assert.equal(d.doc.getElementById("notifyDialog").open, true);
  await d.tap("[data-notify-later]");
  assert.equal(d.notify.asks, 0);
  const stored = d.storage();
  d.close();
  const later = await bootDevice(s, { storage: stored, permission: "prompt" });
  later.run(`scheduleReminderOffer("save")`);
  await sleep(1000); await later.settle();
  assert.equal(later.doc.getElementById("notifyDialog").open, false, "a dismissal is never re-pressured");
  later.close();
  // Existing players who answered iOS: granted or denied, never asked.
  for (const permission of ["granted", "denied"]) {
    const e = await bootDevice(s, { storage: { prem_oracle_uid: `x-${permission}`, prem_oracle_leagues: "[]" }, launchUrl: INVITE("AAAAAA"), permission });
    e.doc.getElementById("joinDisplayName").value = `Existing ${permission}`;
    await e.tap("#joinSubmit");
    await e.tap('[data-qp-step="0"][data-qp-delta="1"]');
    await e.tap('[data-qp-step="1"][data-qp-delta="1"]');
    await e.tap("[data-qp-save]");
    await e.tap("[data-recovery-continue]");
    await sleep(1000); await e.settle();
    assert.equal(e.doc.getElementById("notifyDialog").open, false, `asked although iOS already said ${permission}`);
    assert.equal(e.notify.asks, 0);
    e.close();
  }
});

// --- 7 · the invite link preview (the GitHub Pages page) ------------------------------------

test("F7 · the invite page carries Open Graph tags: 'Join a Prem Oracle league', the tagline, the 1200×630 banner", () => {
  const doc = new JSDOM(readFileSync(new URL("../index.html", import.meta.url), "utf8")).window.document;
  const og = (p) => doc.querySelector(`meta[property="og:${p}"]`)?.getAttribute("content");
  assert.equal(og("title"), "Join a Prem Oracle league");
  assert.equal(og("description"), "Call the score. Beat your mates.");
  assert.equal(og("image"), "https://abigwood.github.io/prem-oracle/og/invite.png");
  assert.equal(og("image:width"), "1200");
  assert.equal(og("image:height"), "630");
  assert.equal(doc.querySelector('meta[name="twitter:card"]').getAttribute("content"), "summary_large_image");
  // The banner exists and is the size the tags say.
  const png = readFileSync(new URL("../og/invite.png", import.meta.url));
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  // The shared invite link is unchanged (GitHub Pages: opening the app is untouched).
  assert.match(readFileSync(new URL("../app.js", import.meta.url), "utf8"), /return `\$\{base\}\?league=\$\{code\}`;/);
  assert.ok(API);
});

test("F9 · a player who already allowed notifications is registered for push on EVERY launch, token sent to the worker — only the question moved", async () => {
  const s = await server({ leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people("Taff", "Kav") }] });
  const first = await bootDevice(s, { storage: device(["AAAAAA"]), permission: "granted", apnsToken: "a".repeat(64) });
  await sleep(50); await first.settle();
  assert.equal(first.notify.registers, 1, "register() at launch");
  assert.equal(first.notify.asks, 0, "never asked: already allowed");
  assert.equal(first.requests.filter((r) => r.startsWith("/push-token")).length, 1, "token sent");
  assert.equal(JSON.parse(s.kv.store.get("push:me")).token, "a".repeat(64));
  const stored = first.storage();
  first.close();
  const again = await bootDevice(s, { storage: stored, permission: "granted", apnsToken: "b".repeat(64) });
  await sleep(50); await again.settle();
  assert.equal(again.notify.registers, 1, "registered again on the next launch");
  assert.equal(JSON.parse(s.kv.store.get("push:me")).token, "b".repeat(64), "a new token reaches the worker");
  again.close();
  // Never asked yet: launch neither asks nor registers (unchanged since v1.8).
  const fresh = await bootDevice(s, { storage: device(["AAAAAA"]), permission: "prompt", apnsToken: "c".repeat(64) });
  await sleep(50); await fresh.settle();
  assert.equal(fresh.notify.asks, 0);
  assert.equal(fresh.notify.registers, 0);
  fresh.close();
});

test("F9 · launch registration is the same as Slice E's build (00062f0): register() and token on each launch", async (t) => {
  const sliceE = buildFromGit("00062f0");
  if (!sliceE) { t.skip("00062f0 not in local history"); return; }
  const s = await server({ leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people("Taff", "Kav") }] });
  const seen = [];
  for (const build of [sliceE, null]) {
    const d = await bootDevice(s, { storage: device(["AAAAAA"]), permission: "granted", apnsToken: "d".repeat(64), build });
    await sleep(50); await d.settle();
    seen.push({ registers: d.notify.registers, asks: d.notify.asks, tokens: d.requests.filter((r) => r.startsWith("/push-token")).length });
    d.close();
  }
  assert.deepEqual(seen[1], seen[0], "Slice F launches exactly as Slice E did");
  assert.deepEqual(seen[0], { registers: 1, asks: 0, tokens: 1 });
});
