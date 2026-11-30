// v1.10 — the recovery moment is shown once per player and cannot be skipped
// for good by any route. The flag is written only by Continue. Every
// interruption path, through the whole app booted against the real worker.
import test from "node:test";
import assert from "node:assert/strict";
import { bootDevice, tapOf } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";

const HOUR = 3600e3;
const iso = (h) => new Date(Date.now() + h * HOUR).toISOString();
const INVITE = (code) => `https://abigwood.github.io/prem-oracle/?league=${code}`;
const WHY = "If you change phone, this brings back your name, leagues and points. Don't share it.";

async function server() {
  const fixtures = [fx("PL", 23, 1, iso(20)), fx("PL", 23, 2, iso(22)), fx("PL", 23, 3, iso(26))];
  const s = world({ fixtures, cutoff: null, leagues: [
    { code: "BBBBBB", competitions: ["PL"], members: [{ uid: "host", since: 1 }] },
  ] });
  await s.refresh();
  const r = await s.post("/league/slate", { uid: "host", code: "BBBBBB", period: "23", mode: "custom", fixtureIds: fixtures.map((f) => f.id) });
  assert.equal(r.status, 200);
  s.fixtures = fixtures;
  return s;
}

const moment = (d) => d.doc.getElementById("recoveryDialog");
const acked = (d, uidValue) => d.storage()[`prem_oracle_recovery_ack:${uidValue}`] === "1";

async function join(d, name) {
  d.doc.getElementById("joinDisplayName").value = name;
  await d.tap("#joinSubmit");
  assert.equal(d.doc.getElementById("quickPickLayer").hidden, false, "in Quick pick");
}

test("the moment's words, and the code beside them", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "n1", prem_oracle_leagues: "[]" }, launchUrl: INVITE("BBBBBB") });
  await join(d, "One");
  await d.tap("[data-qp-later]");
  assert.equal(moment(d).open, true);
  assert.equal(d.doc.getElementById("recoveryWhy").textContent, WHY);
  assert.equal(d.doc.getElementById("recoveryCode").textContent, JSON.parse(s.kv.store.get("user:n1")).recovery);
  d.close();
});

test("finished Quick pick → shown → Continue acknowledges → never again (relaunch, another Quick pick)", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "n2", prem_oracle_leagues: "[]" }, launchUrl: INVITE("BBBBBB") });
  await join(d, "Two");
  for (let i = 0; i < 3; i++) await d.tap("[data-qp-skip]");
  assert.equal(moment(d).open, true, "shown as Quick pick ends");
  assert.equal(acked(d, "n2"), false, "not yet acknowledged");
  await d.tap("[data-recovery-continue]");
  assert.equal(moment(d).open, false);
  assert.equal(acked(d, "n2"), true);
  assert.equal(d.activeTab(), "picks", "and on to where Quick pick was going");
  const saved = d.storage();
  d.close();
  const again = await bootDevice(s, { storage: saved });
  assert.equal(moment(again).open, false, "never twice");
  again.close();
});

test("dismissed without Continue (Escape / closed) is NOT acknowledged: shown again at the next launch", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "n3", prem_oracle_leagues: "[]" }, launchUrl: INVITE("BBBBBB") });
  await join(d, "Three");
  await d.tap("[data-qp-later]");
  assert.equal(moment(d).open, true);
  moment(d).close();                                    // Escape: the platform's cancel
  await d.settle();
  assert.equal(acked(d, "n3"), false);
  const saved = d.storage();
  d.close();
  const next = await bootDevice(s, { storage: saved });
  assert.equal(moment(next).open, true, "offered once the opening screen settles");
  await next.tap("[data-recovery-continue]");
  assert.equal(acked(next, "n3"), true);
  next.close();
});

test("killed mid-Quick-pick: shown on the next launch, once the opening screen settles", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "n4", prem_oracle_leagues: "[]" }, launchUrl: INVITE("BBBBBB") });
  await join(d, "Four");
  assert.equal(moment(d).open, false, "not during Quick pick");
  const saved = d.storage();
  d.close();                                            // killed
  const next = await bootDevice(s, { storage: saved });
  assert.equal(next.activeTab(), "picks", "the opening screen first");
  assert.equal(moment(next).open, true, "then the moment");
  assert.equal(next.doc.getElementById("recoveryCode").textContent, JSON.parse(s.kv.store.get("user:n4")).recovery);
  next.close();
});

test("an alert tap interrupting Quick pick: the alert's screen, NOT covered; shown at the next launch", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "n5", prem_oracle_leagues: "[]" }, launchUrl: INVITE("BBBBBB") });
  await join(d, "Five");
  await d.pushWhileRunning(tapOf({ po: { v: 1, l: "BBBBBB", f: s.fixtures[1].id } }));
  assert.equal(d.peek().quickPick, null);
  assert.equal(d.activeTab(), "picks");
  assert.equal(d.peek().expanded, s.fixtures[1].id, "the alert's card");
  assert.equal(moment(d).open, false, "not put over the alert's screen");
  assert.equal(acked(d, "n5"), false);
  const saved = d.storage();
  d.close();
  const next = await bootDevice(s, { storage: saved });
  assert.equal(moment(next).open, true);
  next.close();
});

test("an alert arriving WHILE the moment is open closes it unacknowledged; it comes back next launch", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "n6", prem_oracle_leagues: "[]" }, launchUrl: INVITE("BBBBBB") });
  await join(d, "Six");
  await d.tap("[data-qp-later]");
  assert.equal(moment(d).open, true);
  await d.pushWhileRunning(tapOf({ po: { v: 1, l: "BBBBBB", r: "league" } }));
  assert.equal(moment(d).open, false);
  assert.equal(d.activeTab(), "league", "the alert's screen, not Quick pick's");
  assert.equal(acked(d, "n6"), false);
  const saved = d.storage();
  d.close();
  const next = await bootDevice(s, { storage: saved });
  assert.equal(moment(next).open, true);
  next.close();
});

test("a launch from an alert or a link never shows it over that screen; the next plain launch does", async () => {
  const s = await server();
  s.kv.store.set("user:n7", JSON.stringify({ uid: "n7", nickname: "Seven", leagues: ["BBBBBB"], recovery: "seven-eight-nine" }));
  s.kv.store.set("member:BBBBBB:n7", JSON.stringify({ nick: "Seven", since: 2 }));
  const base = { prem_oracle_uid: "n7", prem_oracle_leagues: JSON.stringify(["BBBBBB"]), prem_oracle_active_league: "BBBBBB" };
  const viaAlert = await bootDevice(s, { storage: base, pushTap: tapOf({ po: { v: 1, l: "BBBBBB" } }) });
  assert.equal(moment(viaAlert).open, false);
  const saved = viaAlert.storage();
  viaAlert.close();
  const viaLink = await bootDevice(s, { storage: saved, launchUrl: INVITE("BBBBBB") });
  assert.equal(moment(viaLink).open, false);
  viaLink.close();
  const plain = await bootDevice(s, { storage: saved });
  assert.equal(moment(plain).open, true, "an existing player who never acknowledged it sees it once");
  plain.close();
});

test("a manual join by code goes through Quick pick and the moment too", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "n8", prem_oracle_name: "Eight", prem_oracle_leagues: "[]" } });
  assert.equal(d.activeTab(), "league", "no league: League (create / join)");
  const form = d.doc.querySelector("form[data-join-league]");
  form.querySelector("[name=leagueCode]").value = "BBBBBB";
  form.querySelector("[name=joinNick]").value = "Eight";
  form.dispatchEvent(new d.win.Event("submit", { bubbles: true, cancelable: true }));
  await d.settle();
  assert.equal(d.doc.getElementById("quickPickLayer").hidden, false, "Quick pick after a manual join");
  assert.ok(s.kv.store.has("member:BBBBBB:n8"), "already a member");
  await d.tap("[data-qp-later]");
  assert.equal(moment(d).open, true);
  d.close();
});

test("a restore is acknowledged (they typed the code); Profile still reveals the code", async () => {
  const s = await server();
  s.kv.store.set("user:old", JSON.stringify({ uid: "old", nickname: "Old", leagues: ["BBBBBB"], recovery: "old-red-boot" }));
  s.kv.store.set("recovery:old-red-boot", JSON.stringify("old"));
  s.kv.store.set("member:BBBBBB:old", JSON.stringify({ nick: "Old", since: 2 }));
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "fresh", prem_oracle_leagues: "[]" } });
  const form = d.doc.querySelector("form[data-restore]");
  form.querySelector("[name=recovery]").value = "old-red-boot";
  form.dispatchEvent(new d.win.Event("submit", { bubbles: true, cancelable: true }));
  await d.settle();
  assert.equal(d.storage().prem_oracle_uid, "old");
  assert.equal(acked(d, "old"), true);
  assert.equal(moment(d).open, false);
  d.doc.getElementById("profileButton").click();
  await d.tap("[data-profile-recovery-view]");
  assert.equal(d.doc.getElementById("profileRecoveryCode").textContent, "old-red-boot");
  d.close();
});
