// v1.10 Slice D — League, My Picks, Who's in, Results and Quick pick as the
// prototype draws them. The whole app booted in JSDOM against the real worker
// (boot_harness.mjs), a league with a settled last round and an open one.
import test from "node:test";
import assert from "node:assert/strict";
import { bootDevice } from "./boot_harness.mjs";
import { world, fx } from "../worker/test/slots_harness.mjs";
import { slotIdForKickoff } from "../worker/src/rounds.js";

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });
const NICKS = ["Taff", "Biggers", "Kav", "Duey", "Hoops"];

/** League AAAAAA: five players, Matchweek 22 settled, Matchweek 23 open (one game postponed). */
async function server({ members = NICKS.length, owner = "m1", underway = false, games = 4 } = {}) {
  const md22 = [1, 2, 3].map((n) => done(fx("PL", 22, n, at(-60 + n)), [[2, 1], [1, 1], [0, 2]][n - 1]));
  const md23 = Array.from({ length: games }, (_, i) => fx("PL", 23, i + 1, at(20 + (i + 1) * 2)));
  md23[3] = { ...md23[3], status: "postponed" };
  if (underway) md23[0] = done({ ...md23[0], startAt: at(-3) }, [1, 0]);
  const people = Array.from({ length: members }, (_, i) => ({ uid: i === 0 ? "me" : `m${i}`, nick: i < NICKS.length ? NICKS[i] : `Mate ${i}`, since: i + 1 }));
  const s = world({ fixtures: [...md22, ...md23], cutoff: null, leagues: [{ code: "AAAAAA", competitions: ["PL"], members: people }] });
  await s.refresh();
  const league = JSON.parse(s.kv.store.get("league:AAAAAA"));
  s.kv.store.set("league:AAAAAA", JSON.stringify({ ...league, name: "Sports Media Prem", owner }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["AAAAAA"], recovery: "a-b-c" }));
  const slate = (md, list) => ({ status: "published", version: 1, mode: "custom", periodKey: md, fixtureIds: list.map((f) => f.id), setBy: owner,
    lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: list.map((f) => f.id), mode: "custom" }] });
  s.kv.store.set("custom_slate:AAAAAA:22", JSON.stringify(slate("22", md22)));
  s.kv.store.set("custom_slate:AAAAAA:23", JSON.stringify(slate("23", md23)));
  // Last round: everyone picked, except me on game 3.
  for (const [i, f] of md22.entries()) {
    const picks = Object.fromEntries(people.map((p, k) => [p.uid, { p1: (k + i) % 3, p2: (k * 2 + i) % 3, ts: Date.parse(f.startAt) - HOUR }]));
    if (i === 2) delete picks.me;
    s.kv.store.set(`picks:${f.id}`, JSON.stringify(picks));
  }
  // This round: I've picked game 1; Biggers and Kav have picked game 2.
  const before = (f) => Math.min(Date.now(), Date.parse(f.startAt)) - HOUR;
  s.kv.store.set(`picks:${md23[0].id}`, JSON.stringify({ me: { p1: 2, p2: 1, ts: before(md23[0]) }, m1: { p1: 1, p2: 0, ts: before(md23[0]) } }));
  s.kv.store.set(`picks:${md23[1].id}`, JSON.stringify({ m1: { p1: 1, p2: 1, ts: before(md23[1]) }, m2: { p1: 0, p2: 0, ts: before(md23[1]) } }));
  s.md22 = md22;
  s.md23 = md23;
  return s;
}

const DEVICE = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA"]),
  prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:me": "1" };
const text = (d) => d.doc.getElementById("app").textContent.replace(/\s+/g, " ").trim();
const pill = (d) => d.doc.querySelector("#tabHead .status-pill");
const shares = (d) => { const got = []; d.win.navigator.share = async (data) => { got.push(data); }; return got; };

// --- My Picks -------------------------------------------------------------------

test("D · My Picks: 'My Picks' + 'N OF M', the league under it; no chase line, no 'What counts'", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  assert.equal(d.activeTab(), "picks");
  assert.equal(d.headerTitle(), "My Picks");
  assert.equal(pill(d).querySelector("[aria-hidden]").textContent, "1 OF 4");
  assert.match(pill(d).textContent, /1 of 4 picked, 3 still to pick/);
  assert.equal(d.headerLeague(), "Sports Media Prem");
  const visible = [...d.doc.querySelectorAll("#app *")].filter((e) => !e.closest(".sr-only, .tab-dup")).map((e) => e.textContent).join(" ");
  assert.doesNotMatch(visible, /still needed|What counts/i);
  d.close();
});

test("D · each card: date and time on two lines, 44px circles (build 44 · 25) named in full; the pick screen (with 'N of M mates picked ›') behind it", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const [f1, f2] = s.md23;
  const card = d.doc.querySelector(`[data-pick-row="${f2.id}"]`);
  // Build 41 · 1: the small label slot (empty here), then date over time.
  const when = [...card.querySelectorAll(".pk-when > span")].map((e) => e.className);
  assert.deepEqual(when, ["pk-label", "pick-row-date", "pick-row-time"], "date over time");
  const circles = [...card.querySelectorAll(".pk-teams .crest-d")];
  assert.deepEqual(circles.map((c) => c.getAttribute("aria-label")), [f2.player1, f2.player2]);
  assert.ok(circles.every((c) => c.getAttribute("style").includes("--crest:44px")));
  // No mates pill and no weather on the list card.
  assert.equal(card.querySelector("[data-whos-in]"), null);
  assert.equal(d.doc.querySelector(`[data-pick-row="${f1.id}"] .pk-label`).textContent, "Locks next", "v1.10 P2: the prototype's words");
  // The rest of the card opens the pick screen; "‹ All picks" closes it.
  await d.tap(`[data-pick-row="${f2.id}"] [data-expand-pick]`);
  assert.ok(card.querySelector("[data-pick-detail]"), "the pick screen is open");
  const mates = card.querySelector("[data-whos-in]");
  assert.equal(mates.textContent.trim(), "2 of 5 mates picked ›");
  assert.equal(mates.getAttribute("aria-label"), "2 of 5 mates picked. See who's in");
  // Build 41 · 3: the Oracle forecast sits ABOVE the pick.
  assert.ok(card.querySelector(".pd-forecast").compareDocumentPosition(card.querySelector(".pd-steppers")) & 4, "the forecast sits above your pick");
  assert.ok(d.doc.querySelector(".pk-list").classList.contains("has-detail"));
  await d.tap("[data-pk-back]");
  assert.equal(card.querySelector("[data-pick-detail]"), null);
  d.close();
});

test("D · a postponed game: greyed, 'Postponed', 'Doesn't count', no pick needed and not counted", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const card = d.doc.querySelector(`[data-pick-row="${s.md23[3].id}"]`);
  assert.ok(card.classList.contains("is-void"));
  // Build 41 · 1: "Postponed" where the score goes, "Doesn't count" in the label slot.
  assert.equal(card.querySelector(".pk-void-note").textContent, "Doesn’t count");
  assert.equal(card.querySelector("[data-row-mark]").textContent, "Postponed");
  assert.equal(card.querySelector("[data-whos-in]"), null);
  assert.equal(card.querySelector("[data-expand-pick]").disabled, true);
  assert.match(card.querySelector("[data-expand-pick]").getAttribute("aria-label"), /postponed, doesn't count, no pick needed$/);
  d.close();
});

test("D · the lock bar: next lock, small circles, 'N days to go' over 24 hours, else hh:mm:ss", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const bar = d.doc.querySelector(".lock-bar-d");
  assert.match(bar.getAttribute("aria-label"), new RegExp(`^Next lock \\w{3} \\d\\d:\\d\\d, ${s.md23[0].player1} v ${s.md23[0].player2}$`));
  assert.equal(bar.querySelectorAll(".crest-d[style*='--crest:24px']").length, 2);
  assert.match(bar.querySelector(".lock-bar-clock").textContent, /^\d\d:\d\d:\d\d$/, "inside a day: a clock");
  assert.equal(d.run("lockClockText(3 * 86400e3 + 5000)"), "3 days to go");
  assert.equal(d.run("lockClockText(86400e3)"), "1 day to go");
  assert.equal(d.run("lockClockText(3725e3)"), "01:02:05");
  d.close();
});

test("D · more than six games keep the six-game height and scroll (thin bar); six or fewer keep that height too (P2)", async () => {
  const four = await bootDevice(await server(), { storage: DEVICE });
  assert.equal(four.doc.querySelector(".pk-list").classList.contains("is-scrolling"), false, "four: no scrolling");
  four.close();
  const nine = await bootDevice(await server({ games: 9 }), { storage: DEVICE });
  const list = nine.doc.querySelector(".pk-list");
  assert.equal(list.classList.contains("is-scrolling"), true);
  assert.equal(list.querySelectorAll("[data-pick-row]").length, 9);
  nine.close();
  // The CSS that makes it so: each card a sixth of the list, a 4px bar.
  const css = (await import("node:fs")).readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(css, /\.pk-list\.is-scrolling \.pk-card \{ flex: none; height: max\(5\.6rem, calc\(\(100cqh - 25px\) \/ 6\)\); \}/);
  assert.match(css, /\.pk-list\.is-scrolling::-webkit-scrollbar \{ width: 4px; \}/);
  // v1.10 P2: a short round's cards are the same height, not stretched.
  assert.match(css, /\.pk-list:not\(\.has-detail\) \.pk-card:not\(\.is-open\) \{ flex: none; height: max\(5\.6rem, calc\(\(100cqh - 25px\) \/ 6\)\); \}/);
});


test("D · an auto-picked round says so under the league name", async () => {
  const s = await server();
  const slate = JSON.parse(s.kv.store.get("custom_slate:AAAAAA:23"));
  s.kv.store.set("custom_slate:AAAAAA:23", JSON.stringify({ ...slate, autoPicked: true }));
  const d = await bootDevice(s, { storage: DEVICE });
  assert.equal(d.doc.querySelector("#tabHead .tab-auto").textContent, "🎲 Picked by Prem Oracle this week");
  d.close();
});

test("D · a league with two open rounds: the switcher, defaulting to the one that locks soonest; count, lock bar and cards follow it", async () => {
  const day = 86400e3;
  let t = Date.now() + day;
  while (new Date(t).getUTCDay() !== 2) t += day;
  const tue = new Date(t).toISOString().slice(0, 10);
  const sat = new Date(Date.parse(`${tue}T12:00:00Z`) + 4 * day).toISOString().slice(0, 10);
  const nextTue = new Date(Date.parse(`${tue}T12:00:00Z`) + 7 * day).toISOString().slice(0, 10);
  const weekend = [fx("PL", 14, 1, `${sat}T12:30:00Z`), fx("ELC", 19, 1, `${sat}T15:00:00Z`)];
  const midweek = [fx("PL", 15, 1, `${nextTue}T19:45:00Z`), fx("PL", 15, 2, `${nextTue}T20:00:00Z`), fx("PL", 15, 3, `${nextTue}T20:00:00Z`)];
  const s = world({ fixtures: [...weekend, ...midweek], cutoff: `${tue}T00:00:00Z`, leagues: [{ code: "MIXAAA", competitions: ["PL", "ELC"], members: [{ uid: "me", nick: "Taff" }, { uid: "m1", nick: "Biggers" }] }] });
  await s.refresh();
  await s.loop(Date.now());
  for (const list of [weekend, midweek]) {
    const r = await s.post("/league/slate", { uid: "me", code: "MIXAAA", period: slotIdForKickoff(Date.parse(list[0].startAt)), mode: "custom", fixtureIds: list.map((f) => f.id) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  s.kv.store.set(`picks:${weekend[0].id}`, JSON.stringify({ me: { p1: 1, p2: 0, ts: Date.now() - HOUR } }));
  s.kv.store.set(`picks:${weekend[1].id}`, JSON.stringify({ me: { p1: 2, p2: 2, ts: Date.now() - HOUR } }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["MIXAAA"], recovery: "a-b-c" }));
  const d = await bootDevice(s, { storage: { ...DEVICE, prem_oracle_leagues: '["MIXAAA"]', prem_oracle_active_league: "MIXAAA" } });
  const tabs = [...d.doc.querySelectorAll(".round-switch-tab")];
  assert.equal(tabs.length, 2);
  assert.deepEqual(tabs.map((b) => b.textContent.replace(/\s+/g, " ").trim()), ["Weekend round PL MW14 · ELC MW19 · 2 of 2", "Midweek round PL MW15 · 0 of 3"]);
  assert.equal(tabs[0].getAttribute("aria-selected"), "true", "the round that locks soonest");
  assert.equal(pill(d).querySelector("[aria-hidden]").textContent, "2 OF 2");
  assert.equal(pill(d).className.includes("is-done"), true);
  assert.deepEqual([...d.doc.querySelectorAll("[data-pick-row]")].map((r) => r.dataset.pickRow), weekend.map((f) => f.id));
  // Each tab is named in words for VoiceOver.
  assert.match(tabs[1].getAttribute("aria-label"), /^Midweek round · \d{1,2} \w{3}, PL MW15, 0 of 3 picked$/);
  await d.tap(".round-switch-tab:not(.is-on)");
  assert.equal(pill(d).querySelector("[aria-hidden]").textContent, "0 OF 3");
  assert.deepEqual([...d.doc.querySelectorAll("[data-pick-row]")].map((r) => r.dataset.pickRow), midweek.map((f) => f.id));
  assert.match(d.doc.querySelector(".lock-bar-d").getAttribute("aria-label"), new RegExp(`, ${midweek[0].player1} v ${midweek[0].player2}$`));
  assert.deepEqual(d.unversioned, []);
  d.close();
  // On League: this round is all picked, so "Pick 3 more games" names the
  // midweek round and its own lock, and lands on it.
  const l = await bootDevice(s, { storage: { ...DEVICE, prem_oracle_leagues: '["MIXAAA"]', prem_oracle_active_league: "MIXAAA" } });
  await l.tap('.bottom-nav button[data-view="league"]');
  // v1.12.1 build 69 · B: the shared bar's "Make your picks ›", naming the round that owes them.
  const cta = l.doc.querySelector(".lsb.lsb-picks[data-pick-more]");
  assert.equal(cta.querySelector(".lsb-main").textContent, "Make your picks ›");
  assert.match(cta.querySelector(".lsb-sub").textContent, /^Midweek round · 0 of 3 picked$/);
  await l.tap("[data-pick-more]");
  assert.equal(l.activeTab(), "picks");
  assert.equal(l.doc.querySelector(".round-switch-tab.is-on .round-switch-name").textContent, "Midweek round");
  l.close();
});

// --- Who's in --------------------------------------------------------------------

test("D · Who's in: per match, per league; who has picked (never what); the nudge names only that match's stragglers", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const sent = shares(d);
  const f2 = s.md23[1];
  // Build 41 · 1/3: the pill lives on the opened card now.
  await d.tap(`[data-pick-row="${f2.id}"] [data-expand-pick]`);
  await d.tap(`[data-pick-row="${f2.id}"] [data-whos-in]`);
  assert.equal(d.headerTitle(), "Who's in");
  assert.equal(d.doc.querySelector("#tabHead [data-whos-back]").getAttribute("aria-label"), "Back to Picks");
  assert.equal(d.doc.querySelector(".whos-headline").textContent, "2 of 5 picked");
  assert.equal(d.doc.querySelector(".whos-bar").getAttribute("aria-valuenow"), "2");
  const [inn, out] = [...d.doc.querySelectorAll(".whos-chips")].map((r) => [...r.querySelectorAll(".whos-chip")].map((c) => c.textContent));
  // In the league table's order; who, never what. (Build 45 · 27: chips.)
  assert.deepEqual(inn.sort(), ["✓\u00a0Biggers", "✓\u00a0Kav"]);
  assert.deepEqual(out.sort(), ["Duey", "Hoops", "Taff (you)"]);
  assert.doesNotMatch(text(d), /1-1|0-0/, "what anyone picked is never shown before kick-off");
  assert.equal(d.doc.querySelector(".whos-nudge-head").textContent, "NUDGE WHO'S STILL TO PICK");
  const message = d.doc.querySelector(".whos-msg").textContent;
  assert.match(message, /^Duey, Hoops: [A-Z]{3} v [A-Z]{3} locks (in \d+h( \d+m)?|in \d+m|\w{3} \d\d:\d\d) and you're not in\. 2 of 5 picked so far 👀$/);
  assert.doesNotMatch(message, /Taff/, "never names the person sending it");
  // Build 41 · 12: the explainer line is gone; the button just says "Share".
  assert.equal(d.doc.querySelector(".whos-note"), null);
  assert.equal(d.doc.querySelector("[data-nudge-share]").textContent.trim(), "Share");
  // Share: the share sheet, filled in. Prem Oracle sends nothing.
  const before = s.queued.length + s.apns.length;
  await d.tap("[data-nudge-share]");
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /^Duey, Hoops: [A-Z]{3} v [A-Z]{3} locks .* 2 of 5 picked so far 👀 https:\/\/abigwood\.github\.io\/prem-oracle\/\?league=AAAAAA$/);
  assert.equal(s.queued.length + s.apns.length, before, "nothing was sent by the app");
  await d.tap("[data-whos-back]");
  assert.equal(d.activeTab(), "picks");
  assert.equal(d.headerTitle(), "My Picks");
  d.close();
});

test("D · Who's in: no nudge once everyone has picked; from League it says '‹ League'", async () => {
  const s = await server({ members: 2 });
  const f1 = s.md23[0];
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.tap(".lock-bar-d[data-whos-in]");
  assert.equal(d.doc.querySelector("#tabHead [data-whos-back]").getAttribute("aria-label"), "Back to League");
  assert.equal(d.doc.querySelector(".whos-headline").textContent, "2 of 2 picked");
  assert.equal(d.doc.querySelector(".whos-nudge-head"), null);
  assert.equal(d.doc.querySelector("[data-nudge-share]"), null);
  void f1;
  d.close();
});

test("D/F · the admin's live round: 'Matchweek 23 is live ›' opens it — 'N of M picked', Who's in for it, back says the round's name", async () => {
  const s = await server({ owner: "me" });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  // v1.10 F: the round's live screen. v1.12.1 build 69 · B: League's bar opens My Picks now; the
  // admin lands on this screen after publishing (as before), so it's opened that way here.
  d.win.eval(`adminLiveOpen = { code: "AAAAAA", period: "23" }; render();`);
  await d.settle();
  const card = d.doc.querySelector(".admin-live-d");
  assert.equal(card.querySelector(".admin-live-big").textContent, "2 of 5 picked");
  await d.tap(".admin-live-d [data-whos-in]");
  assert.equal(d.doc.querySelector("#tabHead [data-whos-back]").textContent.trim(), "‹ Matchweek 23");
  d.close();
});

// --- League ------------------------------------------------------------------------

test("D · League: This week | Season | 🏆 Cabinet (build 51); PTS above the points; no PICKED column; arrows in words", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  assert.deepEqual([...d.doc.querySelectorAll(".board-pill")].map((b) => b.textContent), ["This week", "Season", "🏆 Cabinet"]);
  assert.equal(d.doc.querySelector(".tr-headings .tr-pts").textContent, "PTS");
  assert.doesNotMatch(text(d), /PICKED|Review my picks/);
  // Before kick-off the round's table is everyone on 0.
  assert.equal(d.doc.querySelectorAll(".tr-list .tr-d").length, 5);
  await d.tap('[data-board="season"]');
  const rows = [...d.doc.querySelectorAll(".tr-list .tr-d")];
  assert.equal(rows.length, 5);
  assert.ok(rows[0].classList.contains("is-leader"), "the leader's row is light gold");
  for (const mv of d.doc.querySelectorAll(".tr-list .mv-d")) assert.match(mv.getAttribute("aria-label"), /^(up|down) \d+ places?$|^no change$|^new$/);
  assert.ok(d.doc.querySelector(".tr-d.is-you .sr-only").textContent.includes("(you)"));
  d.close();
});

test("D · League: 'Pick N more games' only while picks are missing; Share link; ＋ New league for all (build 41: one row, admins included)", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  const sent = shares(d);
  await d.tap('.bottom-nav button[data-view="league"]');
  assert.equal(d.doc.querySelector(".league-d .lsb.lsb-picks .lsb-main").textContent, "Make your picks ›");   // v1.12.1 b69 · B
  assert.ok(d.doc.querySelector(".invite-row-d [data-create-own]"));
  assert.equal(d.doc.querySelector("[data-manage-open]"), null, "one row for everybody");
  await d.tap(".invite-row-d [data-share-league]");
  assert.match(sent[0].text, /^Join my Prem Oracle league AAAAAA on the web or in the app: https:\/\/abigwood\.github\.io\/prem-oracle\/\?league=AAAAAA$/);
  d.close();
  const admin = await bootDevice(await server({ owner: "me" }), { storage: DEVICE });
  await admin.tap('.bottom-nav button[data-view="league"]');
  assert.ok(admin.doc.querySelector(".invite-row-d [data-create-own]"), "the same row for the admin");
  admin.close();
  // All picked: no green button.
  const all = await server();
  for (const f of all.md23.slice(1, 3)) {
    const picks = JSON.parse(all.kv.store.get(`picks:${f.id}`) || "{}");
    all.kv.store.set(`picks:${f.id}`, JSON.stringify({ ...picks, me: { p1: 1, p2: 1, ts: Date.now() - HOUR } }));
  }
  const full = await bootDevice(all, { storage: DEVICE });
  await full.tap('.bottom-nav button[data-view="league"]');
  assert.equal(full.doc.querySelector(".league-d .cta-d"), null);
  full.close();
});

test("D · League: ‹ › browses past rounds, never a future one", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.tap('[data-board="week"]');   // 1.12.3 · 1: League opens on Season
  assert.equal(d.doc.querySelector('[data-league-round="next"]').disabled, true, "nothing after this round");
  assert.match(d.doc.querySelector(".round-nav-label").textContent, /^Matchweek 23 · this week$/);
  await d.tap('[data-league-round="prev"]');
  await d.settle();
  assert.equal(d.doc.querySelector(".round-nav-label").textContent, "Matchweek 22 · settled");
  assert.equal(d.doc.querySelector('[data-league-round="next"]').disabled, false);
  await d.tap('[data-league-round="next"]');
  assert.match(d.doc.querySelector(".round-nav-label").textContent, /^Matchweek 23/);
  d.close();
});

test("D · Trophy cabinet: Olympic order with movement; empty cabinet says when the first week ends", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.tap('[data-board="cabinet"]');
  const rows = [...d.doc.querySelectorAll(".cab-d .tr-d")];
  assert.equal(rows.length, 5);
  const medals = rows.map((r) => [...r.querySelectorAll(".cab-n")].map((c) => Number(c.textContent) || 0));
  for (let i = 1; i < medals.length; i++) {
    const [a, b] = [medals[i - 1], medals[i]];
    assert.ok(a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] >= b[2]))), "Olympic order");
  }
  assert.equal(rows[0].querySelector(".cab-n").getAttribute("aria-label"), `${medals[0][0]} gold`);
  assert.ok(rows[0].classList.contains("is-leader"));
  d.close();
  // A league with no settled round.
  const fresh = await server();
  for (const f of fresh.md22) fresh.kv.store.delete(`picks:${f.id}`);
  fresh.kv.store.delete("custom_slate:AAAAAA:22");
  const empty = await bootDevice(fresh, { storage: DEVICE });
  await empty.tap('.bottom-nav button[data-view="league"]');
  await empty.tap('[data-board="cabinet"]');
  assert.match(empty.doc.querySelector(".cabinet-empty-d").textContent, /^🏆 No trophies yet\. Win a weekly podium to earn one\. Your first week ends \w{3} \d{1,2} \w{3}\.$/);
  empty.close();
});

test("D · League works for one player and for thirty-two", async () => {
  for (const members of [1, 32]) {
    const s = await server({ members, owner: "me" });
    const d = await bootDevice(s, { storage: DEVICE });
    await d.tap('.bottom-nav button[data-view="league"]');
    await d.tap('[data-board="season"]');
    assert.equal(d.doc.querySelectorAll(".tr-list .tr-d").length, members);
    assert.deepEqual(d.errors, []);
    d.close();
  }
});

test("D · header pills never truncate: short forms in the header, the full label spoken", async () => {
  const s = await server({ underway: true });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  assert.equal(pill(d).querySelector("[aria-hidden]").textContent, "AS IT STANDS");
  assert.ok(pill(d).classList.contains("is-live"));
  assert.match(pill(d).textContent, /Matchweek 23 in progress, as it stands/);
  const settled = await bootDevice(await server(), { storage: DEVICE });
  await settled.tap('.bottom-nav button[data-view="league"]');
  await settled.settle();
  // 1.11 (build 47): the Results header pill went with its tab; League says SETTLED.
  assert.equal(pill(settled).querySelector("[aria-hidden]").textContent, "SETTLED");
  assert.match(pill(settled).textContent, /Matchweek 22 settled/);
  d.close();
  settled.close();
});

// --- 1.11 (build 47): Results folded into My Picks ---------------------------------------

test("1.11 · My Picks: no YOUR WEEK before a full time; after one, the strip's places link to League's tables; a missed game says 'No pick · 0'", async () => {
  const before = await bootDevice(await server(), { storage: DEVICE });
  await before.tap('.bottom-nav button[data-view="picks"]');
  await before.settle();
  assert.equal(before.doc.querySelector(".yw-strip"), null, "YOUR WEEK before any full time");
  before.close();
  const s = await server({ underway: true });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  assert.equal(d.headerTitle(), "My Picks");
  const strip = d.doc.querySelector(".yw-strip");
  // Game 1 ended 1-0: my 2-1 is the winner and the goal difference (+2); Biggers' 1-0 is exact.
  assert.equal(strip.querySelector(".yw-pts").textContent, "+2 pts");
  assert.equal(strip.querySelector(".yw-gold").textContent, "2nd");
  assert.equal(strip.querySelector(".yw-place").getAttribute("aria-label"), "2nd as it stands. Open this week's table");
  const played = d.doc.querySelector(`[data-pick-row="${s.md23[0].id}"]`);
  assert.equal(played.querySelector(".pk-foot .pick-row-you").textContent, "You 2-1");
  assert.equal(played.querySelector(".pk-foot .pts-badge").textContent, "+2");
  // The season place opens the Season table on the League tab, same league.
  await d.tap('.yw-strip [data-open-table="season"]');
  assert.equal(d.activeTab(), "league");
  assert.equal(d.doc.querySelector('.board-pill.is-on').dataset.board, "season");
  assert.equal(d.headerLeague(), "Sports Media Prem");
  d.close();
  // No pick on a played game: an honest grey 0 on the card (results mode: Matchweek 23 not set).
  const r = await server();
  r.kv.store.delete("custom_slate:AAAAAA:23");
  const m = await bootDevice(r, { storage: DEVICE });
  await m.tap('.bottom-nav button[data-view="picks"]');
  await m.settle();
  const missed = m.doc.querySelector(`[data-pick-row="${r.md22[2].id}"]`);
  assert.match(missed.querySelector("[data-results-game]").getAttribute("aria-label"), /no pick\. See your mates' picks$/);
  m.close();
});

test("1.11 · My Picks: a played game's sheet lists every mate's pick and points, highest first, you highlighted; Done collapses it", async () => {
  const s = await server({ underway: true });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  await d.tap(`[data-results-game="${s.md23[0].id}"]`);
  const rows = [...d.doc.querySelectorAll(".sheet-d-row")];
  assert.equal(rows.length, 5);
  const pts = rows.map((r) => Number((r.querySelector(".sheet-d-pts").textContent.match(/\d+/) || [0])[0]));
  assert.deepEqual(pts, [...pts].sort((a, b) => b - a), "highest first");
  assert.equal(rows.filter((r) => r.classList.contains("is-you")).length, 1);
  assert.match(rows.find((r) => r.classList.contains("is-you")).textContent, /Taff \(you\)/);
  // Picks never shown early: the games still to kick off are not doors to anyone's pick.
  for (const f of s.md23.slice(1)) assert.equal(d.doc.querySelector(`[data-results-game="${f.id}"]`), null, f.id);
  assert.equal(d.doc.querySelector(".sheet-d-close"), null);
  await d.tap(".sheet-d-done");
  assert.equal(d.doc.querySelector(".sheet-d"), null);
  d.close();
});

test("1.11 · as it stands: the strip's gold place while the round plays; Week complete from League's podium link", async () => {
  const s = await server({ underway: true });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  assert.equal(d.doc.querySelector(".yw-place .yw-cap").textContent, "as it stands ›");
  assert.equal(d.doc.querySelector("[data-round-complete]"), null, "no podium until it settles");
  // Build 48: YOUR WEEK +N pts shares the week as it stands.
  assert.equal(d.doc.querySelector(".yw-strip .yw-me[data-share-my-week]").dataset.shareMyWeek, "23");
  d.close();
  const done22 = await bootDevice(await server(), { storage: DEVICE });
  await done22.tap('.bottom-nav button[data-view="league"]');
  await done22.settle();
  await done22.tap('[data-board="week"]');   // 1.12.3 · 1: League opens on Season
  await done22.tap('[data-league-round="prev"]');
  assert.equal(done22.doc.querySelector(".board-body [data-round-complete]").getAttribute("aria-label"), "Matchweek 22 podium");
  await done22.tap(".board-body [data-round-complete]");
  assert.match(text(done22), /THE MATCHWEEK 22 PODIUM/);
  assert.match(text(done22), /YOU FINISHED/);
  assert.equal(done22.headerTitle(), "Matchweek 22");
  await done22.tap("[data-round-complete-close]");
  assert.equal(done22.activeTab(), "league");
  assert.ok(done22.doc.querySelector(".board-body .podium-link-d"));
  done22.close();
});

test("D · no games published: My Picks says who sets them; League says what opens next, and who picks the games", async () => {
  const s = await server();
  s.kv.store.delete("custom_slate:AAAAAA:23");
  for (const f of s.md22) s.kv.store.delete(`picks:${f.id}`);
  s.kv.store.delete("custom_slate:AAAAAA:22");
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  assert.match(text(d), /Waiting for Biggers to set this week's fixtures/);
  assert.equal(d.doc.querySelector(".yw-strip"), null);
  await d.tap('.bottom-nav button[data-view="league"]');
  await d.settle();
  // Build 55: League has no your-week bar in any state, so its "opens when …"
  // note went with it; My Picks (above) says who sets the games.
  assert.equal(d.doc.querySelector("[data-week-bar]"), null);
  assert.doesNotMatch(text(d), /we'll ping you/);
  d.close();
});

// --- Quick pick ------------------------------------------------------------------------

test("D · Quick pick keeps the 1.9 match details: date and competition, circles with full names, form, steppers, Oracle Forecast below the score", async () => {
  const s = await server();
  const d = await bootDevice(s, { storage: { prem_oracle_uid: "n1", prem_oracle_leagues: "[]", "prem_oracle_recovery_ack:n1": "1" },
    launchUrl: "https://abigwood.github.io/prem-oracle/?league=AAAAAA" });
  d.doc.getElementById("joinDisplayName").value = "Newbie";
  await d.tap("#joinSubmit");
  const layer = d.doc.getElementById("quickPickLayer");
  assert.equal(layer.hidden, false);
  assert.match(layer.querySelector(".qp-in").textContent, /^✓ You're in Sports Media Prem$/);
  assert.match(layer.querySelector(".qp-count").textContent, /^QUICK PICK · 1 OF \d$/);
  assert.match(layer.querySelector(".qp-when").textContent, /· Premier League$/);
  assert.equal(layer.querySelectorAll(".qp-team").length, 2);
  assert.ok(layer.querySelector(".form-guide"), "last-5 form");
  assert.equal(layer.querySelectorAll("[data-qp-step]").length, 4, "+/− steppers");
  const sides = layer.querySelector(".qp-sides");
  assert.ok(sides.compareDocumentPosition(layer.querySelector(".qp-forecast .oracle-prob")) & 4, "the forecast below the score");
  for (const sel of ["[data-qp-back]", "[data-qp-later]", "[data-qp-save]", "[data-qp-skip]"]) assert.ok(layer.querySelector(sel), sel);
  assert.equal(layer.querySelector("[data-qp-skip]").textContent, "Skip this match for now");
  d.close();
});

test("1.11 · switching league redoes My Picks: an open mates' sheet closes", async () => {
  const s = await server({ underway: true });
  const d = await bootDevice(s, { storage: DEVICE });
  await d.tap('.bottom-nav button[data-view="picks"]');
  await d.settle();
  await d.tap("[data-results-game]");
  assert.ok(d.doc.querySelector(".sheet-d"));
  // Choosing a league (even the same one) closes the sheet: the screen is redone.
  d.run(`chooseLeague("AAAAAA")`);
  await d.settle();
  assert.equal(d.doc.querySelector(".sheet-d"), null);
  d.close();
});
