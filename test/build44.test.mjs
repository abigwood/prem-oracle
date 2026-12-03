// Build 44 (docs/build44_items.md): 18 reopened (the opened pick screen fills
// the screen in every state, with no display: contents chain), 25 (My Picks
// scores stay inside the card; 44px centred circles) and 26 (every screen
// opens at once: timeouts with one retry, Mates' picks shown from the last
// answer and refreshed behind, prefetched, a "Couldn't refresh · Retry" line,
// and nothing kept or shown before kick-off).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { load, sourceOf } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { buildScenario } from "../scripts/sim/scenario.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const ruleIn = (sel) => {
  const at = CSS.lastIndexOf(`${sel} {`);   // the latest rule for it (build 44's)
  assert.ok(at >= 0, `no rule for ${sel}`);
  return CSS.slice(at, CSS.indexOf("}", at));
};

// --- 18 · the full-data pick screen ------------------------------------------------

const FULL = { id: "f9", player1: "Manchester United", player2: "Coventry City", startAt: new Date(Date.now() + 5 * 3600e3).toISOString(),
  matchday: 14, venue: "Old Trafford", probabilities: [36, 26, 38] };
function fullDetail() {
  const b = load(["pickDetailD", "WEATHER_LEGAL_URL", "forecastD", "hasProbabilities", "formDotsD", "validForm", "formClass", "PROB_FALLBACK_MARKER"], {
    teamSegmentColours: () => ({}), segmentFillStyle: () => "",
    picks: { f9: { p1: 2, p2: 1 } }, busyMatch: "", weatherIntel: () => ({ temp: 9, desc: "Rain", icon: "🌧" }),
    calendarLink: () => ({ href: "data:text/calendar,x" }), calendarAdded: () => false, leagueStateFor: () => ({ code: "AAAAAA" }),
    activeLeague: "AAAAAA", memberCountOf: () => 16, pickedUids: () => ["a", "b"], uid: () => "me",
    crestD: (t) => `<span class="crest-d">${t}</span>`, teamCode: (t) => t.slice(0, 3).toUpperCase(), TEAM_MARKERS: {},
    teamIntel: { "Manchester United": { form: "WWDLWD" }, "Coventry City": { form: "LDWWDL" } },
  });
  return new JSDOM(`<main>${b.pickDetailD(FULL)}</main>`).window.document;
}

test("build 44 · 18: with weather, venue, form and forecast, every piece is a direct child of ONE column, the bottom group last", () => {
  const doc = fullDetail();
  const detail = doc.querySelector(".pk-detail");
  assert.equal(detail.dataset.scoreWindow, "f9", "the column is the score window the save reads");
  assert.deepEqual([...detail.children].map((c) => c.classList[0]), ["pd-info", "pd-card", "pd-card", "pd-state", "pd-steppers", "pd-bottom"]);
  assert.ok(detail.children[1].classList.contains("pd-teams") && detail.children[2].classList.contains("pd-forecast"));
  assert.equal(detail.querySelectorAll(".pd-dots .form-dot").length, 12, "form dots for both teams");
  assert.ok(detail.querySelector(".pd-rail"), "the forecast bar");
  assert.match(detail.querySelector(".pd-info-line").textContent, /Old Trafford.*9°/);
  const bottom = detail.lastElementChild;
  assert.deepEqual([...bottom.children].map((c) => c.className), ["lock-pick-button pd-save", "pd-attribution"]);
  assert.equal(bottom.querySelector(".weather-attribution img").getAttribute("alt"), "Apple Weather");
});

test("build 44 · 18: the column is a real flex chain (main → list → open card → body → detail), no display: contents anywhere", () => {
  assert.doesNotMatch(CSS, /\{[^}]*display: contents;/);
  assert.match(ruleIn(".pk-list.has-detail:has(.pk-detail)"), /display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0;/);
  assert.match(ruleIn(".pk-list.has-detail > .pk-card.is-open:has(.pk-detail)"), /display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0;/);
  assert.match(ruleIn(".pk-card.is-open > .pick-row-body:has(.pk-detail)"), /display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0;/);
  assert.match(CSS, /\.pk-list\.has-detail \.pk-detail \{ flex: 1 1 auto; justify-content: space-between; margin-top: 0; \}/);
  assert.match(ruleIn(".pk-list.has-detail .pk-detail::before"), /content: ""; flex: none;/);
  // main is the same definite-height flex column item 20's list fills.
  assert.match(CSS, /main:has\(\.pk-list\), main:has\(\.results-games-d\), main:has\(\.league-d\) \{ display: flex; flex-direction: column; \}/);
});

test("build 44 · 18: 'has-detail' follows the cards actually drawn (not the line-up ids), and opening starts the screen at its top", () => {
  assert.match(sourceOf("picksSliceD"), /expandedPickId && slots\.some\(\(slot\) => slot\.fixture && String\(slot\.id\) === expandedPickId\) \? " has-detail"/);
  assert.doesNotMatch(sourceOf("picksSliceD"), /ids\.includes\(expandedPickId\)/);
  assert.match(sourceOf("expandPick"), /if \(wanted\) \{ if \(list\) list\.scrollTop = 0;/);
});

async function full() {
  const { s, enrol } = await buildScenario("s3r", { log: () => {} });
  await enrol("t44");
  const storage = { prem_oracle_uid: "t44", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA", "BBBBBB", "CCCCCC", "DDDDDD"]),
    prem_oracle_active_league: "AAAAAA", "prem_oracle_recovery_ack:t44": "1" };
  return { s, storage };
}

test("build 44 · 18: tapped from the list with full data, then repainted (as when data lands) — still one column, bottom group last", async () => {
  const { s, storage } = await full();
  const d = await bootDevice(s, { storage });
  await d.tap('.bottom-nav [data-view="picks"]');
  const open = [...d.doc.querySelectorAll(".pk-card:not(.is-finished)")].find((c) => c.dataset.rowState === "open");
  await d.tap(`[data-pick-row="${open.dataset.pickRow}"] [data-expand-pick]`);
  const check = () => {
    const list = d.doc.querySelector(".pk-list");
    assert.ok(list.classList.contains("has-detail"));
    const detail = list.querySelector(".pk-card.is-open > .pick-row-body > .pk-detail");
    assert.ok(detail, "the detail sits straight in the open card's body");
    assert.equal(detail.lastElementChild.className, "pd-bottom");
    assert.ok(detail.querySelector(".pd-attribution .weather-attribution img"), "weather on: Apple's mark");
    assert.equal(detail.querySelectorAll(".pd-dots .form-dot").length, 12);
    assert.ok(detail.querySelector(".pd-rail"));
    assert.equal(list.querySelectorAll(".pk-card:not(.is-open)").length, 5, "the others are hidden by .has-detail, not removed");
  };
  check();
  d.run("render()");                       // a repaint after data lands
  await d.settle();
  check();
  d.close();
});

// --- 25 · scores inside the card ------------------------------------------------------

test("build 44 · 25: nothing past the card's right edge — flexible date column, 44px centred circles, 32px boxes flush right", () => {
  assert.match(CSS, /\.pk-face \{ overflow: hidden; \}/);
  assert.match(CSS, /\.pk-card, \.pk-face \{ min-width: 0; \}/);
  assert.match(ruleIn(".pk-card .pk-when"), /flex: 0 1 4\.5rem; width: auto; min-width: 0; overflow: hidden; white-space: nowrap;/);
  assert.match(CSS, /\.pk-card \.pk-when \.pick-row-date, \.pk-card \.pk-when \.pick-row-time \{ overflow: hidden; font-size: \.84375rem;/);
  assert.match(ruleIn(".pk-card .pk-teams"), /flex: 1 1 auto; justify-content: center; min-width: 0;/);
  assert.match(CSS, /\.pk-teams \.crest-d \.team-crest \{ border-width: 3px; font-size: \.71875rem; \}/);
  assert.match(sourceOf("pickCardD"), /crestD\(match\.player1, 44\)/);
  assert.match(ruleIn(".pk-card .pick-row-mark.pk-score"), /flex: none; justify-content: flex-end;/);
  assert.match(CSS, /\.pk-card \.pk-box \{ width: 2rem; height: 2rem;/);    // 32px boxes
});

// --- 26 · every screen opens at once ----------------------------------------------------

function apiBox(fetchImpl, { online = true } = {}) {
  return load(["api", "fetchWithTimeout"], {
    API: "https://api.test", API_TIMEOUT_MS: 30, API_FIRST_LOAD_MS: 30, API_WRITE_TIMEOUT_MS: 30, backgroundReads: new Set(), fetch: fetchImpl,
    withAppVersion: (p) => p, bodyWithAppVersion: (b) => b, setOffline: () => {}, isNetworkError: () => false,
    navigator: { onLine: online }, AbortController, Response, setTimeout, clearTimeout,
  });
}
const hang = (_url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
const ok = (data) => async () => new Response(JSON.stringify(data), { status: 200 });

test("build 44 · 26: a read that hangs is cut off at the timeout and retried ONCE; the retry's answer is used", async () => {
  let calls = 0;
  const b = apiBox((url, init) => (++calls === 1 ? hang(url, init) : ok({ fine: true })()));
  assert.deepEqual(await b.api("/state?code=A"), { fine: true });
  assert.equal(calls, 2);
});

test("build 44 · 26: two timeouts give up with 'Couldn't refresh' (never 'offline'); a write is not retried", async () => {
  let calls = 0;
  const b = apiBox((url, init) => { calls++; return hang(url, init); });
  await assert.rejects(b.api("/state?code=A"), (e) => e.timeout === true && e.message === "Couldn't refresh.");
  assert.equal(calls, 2, "one retry, then stop");
  calls = 0;
  await assert.rejects(b.api("/league/join", { code: "A" }), (e) => e.timeout === true);
  assert.equal(calls, 1, "a POST is never sent twice");
});

test("build 44 · 26: Mates' picks keeps the server's answer only after kick-off, per player; nothing for a kick-off to come", () => {
  const store = new Map();
  const b = load(["revealCacheRead", "revealCacheWrite", "revealCached", "REVEAL_CACHE_KEY", "REVEAL_CACHE_MAX"], {
    uid: () => "me", localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
  });
  const past = Date.now() - 60e3;
  const future = Date.now() + 3600e3;
  b.revealCacheWrite(future, { leagues: [{ code: "A" }] });
  assert.equal(store.size, 0, "nothing is kept for a kick-off still to come");
  b.revealCacheWrite(past, { leagues: [{ code: "A" }] });
  assert.equal(b.revealCached(past).data.leagues[0].code, "A");
  assert.equal(b.revealCached(future), null);
  assert.match(sourceOf("revealCached"), /if \(!\(Number\(t\) <= Date\.now\(\)\)\) return null;/);
  assert.match(sourceOf("revealCached"), /`\$\{uid\(\)\}\|\$\{Number\(t\)\}`/);
  // Prefetch only for a kick-off already played; the button itself only exists then.
  assert.match(sourceOf("prefetchReveal"), /if \(!API \|\| !\(Number\(t\) <= Date\.now\(\)\)\) return;/);
  assert.match(sourceOf("matesPicksButtonD"), /t <= Date\.now\(\)[\s\S]*prefetchReveal\(t\)/);
});

async function revealDevice() {
  const { s, storage } = await full();
  const d = await bootDevice(s, { storage });
  await d.tap('.bottom-nav [data-view="league"]');
  return { s, d };
}

test("build 44 · 26: the League tab prefetches Mates' picks; a FIRST tap paints from it — even with the network gone", async () => {
  const { d } = await revealDevice();
  assert.ok(d.doc.querySelector("[data-see-mates]"), "the round has kicked off: the button is there");
  assert.ok(d.requests.some((r) => r.startsWith("/reveal-slot")), "prefetched before any tap");
  // Never opened before, and no network now: only the prefetched answer can paint it.
  d.setOnline(false);
  await d.tap("[data-see-mates]");
  assert.equal(d.doc.querySelector("[data-pick-skeleton]"), null, "no skeleton");
  assert.ok(d.doc.querySelector(".md-rows li, .md-hub-row"), "content from the prefetch");
  // Offline: the offline bar says it (one message, not two).
  assert.equal(d.doc.querySelector(".refresh-failed-d"), null);
  d.close();
});

test("build 44 · 26: a failed refresh keeps Mates' picks on screen with 'Couldn't refresh · Retry'; Retry fetches again", async () => {
  const { d } = await revealDevice();
  await d.tap("[data-see-mates]");
  await d.tap("[data-md-close]");
  await d.tap('.bottom-nav [data-view="league"]');
  // The server answers with an error this time (not offline): the kept view stays, with the line.
  d.run(`window.__realFetch = window.fetch; window.fetch = (u, i) => String(u).includes("/reveal-slot") ? Promise.resolve(new Response("{}", { status: 503 })) : window.__realFetch(u, i);`);
  await d.tap("[data-see-mates]");
  assert.ok(d.doc.querySelector(".md-rows li, .md-hub-row"), "the kept view stays");
  const line = d.doc.querySelector(".refresh-failed-d");
  assert.ok(line, "the failure line");
  assert.equal(line.textContent.replace(/\s+/g, " ").trim(), "Couldn't refresh · Retry");
  d.run("window.fetch = window.__realFetch;");
  const before = d.requests.length;
  await d.tap("[data-reveal-retry]");
  assert.ok(d.requests.slice(before).some((r) => r.startsWith("/reveal-slot")));
  assert.equal(d.doc.querySelector(".refresh-failed-d"), null, "gone once it refreshed");
  d.close();
});

test("build 44 · 26: a first-ever open with nothing kept still shows the skeleton only until the answer (never stuck)", async () => {
  const { s, storage } = await full();
  const d = await bootDevice(s, { storage: { ...storage, prem_oracle_reveal_cache: "{}" } });
  d.run("openMatchdayScreen({ view: 'reveal', t: Date.now() - 1000 })");
  await d.settle();
  assert.equal(d.doc.querySelector("[data-pick-skeleton]"), null, "the skeleton has gone");
  d.close();
});
