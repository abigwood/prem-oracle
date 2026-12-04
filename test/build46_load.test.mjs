// Build 46 · 32 (docs/build47_items.md, folded into build 46): the League tab
// was replaced by "Couldn't refresh." — build 44's 4s timeout on EVERY read cut
// off production's slower season reads, and a timeout dropped the phone's saved
// copy. Now: a screen is never replaced by the error; a saved copy stays with a
// small "Couldn't refresh · Retry" line; 4s only for a background refresh; up to
// 15s + one retry when nothing is on screen; with nothing saved a real Retry
// state; and an automatic retry on the foreground and when the network returns.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, sourceOf } from "./harness.mjs";
import { bootDevice } from "./boot_harness.mjs";
import { buildScenario } from "../scripts/sim/scenario.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const UID = "t46";
const FRESH = { prem_oracle_uid: UID, prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA", "BBBBBB", "CCCCCC", "DDDDDD"]),
  prem_oracle_active_league: "AAAAAA", [`prem_oracle_recovery_ack:${UID}`]: "1" };
const isSeason = (href) => /\/state\?/.test(href) && !/[?&]period=/.test(href) && /code=AAAAAA/.test(href);
const isRound = (href) => /\/state\?/.test(href) && /[?&]period=/.test(href) && /code=AAAAAA/.test(href);
const appText = (d) => d.doc.getElementById("app").textContent.replace(/\s+/g, " ").trim();

async function world(stage = "s3") {
  const { s, enrol } = await buildScenario(stage, { log: () => {} });
  await enrol(UID);
  return s;
}
/** Waits (real time) for `test`, watching that the app never shows only the error meanwhile. */
async function until(d, test, limit = 14000) {
  const t0 = Date.now();
  while (Date.now() - t0 < limit) {
    assert.notEqual(appText(d), "Couldn't refresh.", "the screen was replaced by the error");
    assert.ok(!/^Couldn't refresh\.\s*Manage leagues$/.test(appText(d)), "the build 45 dead end");
    if (test()) return Date.now() - t0;
    await new Promise((r) => setTimeout(r, 25));
  }
  return null;
}
const rows = (d) => d.doc.querySelectorAll(".tr-d").length;
async function leagueTab(d) {
  d.doc.querySelector('.bottom-nav [data-view="league"]').dispatchEvent(new d.win.MouseEvent("click", { bubbles: true, cancelable: true }));
}

// --- timeouts -------------------------------------------------------------------------

test("build 46 · 32: 4s only for a background refresh with a saved copy on screen; 15s (+ one retry) when nothing is on screen", async () => {
  // The constants and where they apply.
  const src = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  // Build 52: a background refresh waits 12s (production season reads run 3–8s); a first load 15s.
  assert.match(src, /const API_TIMEOUT_MS = 12000;\nconst API_FIRST_LOAD_MS = 15000;/);
  assert.match(sourceOf("api"), /if \(timeoutMs == null\) timeoutMs = background \|\| backgroundReads\.has\(path\) \? API_TIMEOUT_MS : API_FIRST_LOAD_MS;/);
  assert.match(sourceOf("fetchState"), /if \(background && typeof backgroundReads !== "undefined"\) backgroundReads\.add\(path\);\s*const flight = api\(path\)\.finally/);
  assert.match(sourceOf("loadLeagueState"), /fetchState\(seasonStatePath\(requested\), savedState \? \{ background: true \} : undefined\)/);
  assert.match(sourceOf("loadRoundState"), /fetchState\(roundStatePath\(requested, period\), cached \? \{ background: true \} : undefined\)/);
  assert.match(sourceOf("loadMatchdayRound"), /fetchState\(roundStatePath\(code, period\), cached \? \{ background: true \} : undefined\)/);
  assert.match(sourceOf("syncUserPicks"), /timeoutMs: Object\.keys\(picks\)\.length \? API_TIMEOUT_MS : API_FIRST_LOAD_MS/);
  assert.match(sourceOf("fetchReveal"), /revealCached\(t\) \? API_TIMEOUT_MS : API_FIRST_LOAD_MS/);
  // api() honours the timeout it is given, and retries a read once with the same one.
  let calls = 0;
  const hang = (_url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
  const b = load(["api", "fetchWithTimeout"], {
    API: "https://api.test", API_TIMEOUT_MS: 40, API_FIRST_LOAD_MS: 200, API_WRITE_TIMEOUT_MS: 40, backgroundReads: new Set(),
    fetch: (u, i) => { calls++; return hang(u, i); }, withAppVersion: (p) => p, bodyWithAppVersion: (x) => x, setOffline: () => {},
    isNetworkError: () => false, navigator: { onLine: true }, AbortController, Response, setTimeout, clearTimeout,
  });
  let t0 = Date.now();
  await assert.rejects(b.api("/state?code=A", undefined, { timeoutMs: 40 }), (e) => e.timeout);
  const background = Date.now() - t0;
  t0 = Date.now();
  await assert.rejects(b.api("/state?code=A"), (e) => e.timeout);
  const first = Date.now() - t0;
  assert.equal(calls, 4, "one retry each");
  assert.ok(background < 200, `background gave up fast (${background}ms)`);
  assert.ok(first >= 400, `a first load waits its full time, twice (${first}ms)`);
});

// --- slow first loads -------------------------------------------------------------------

for (const slow of [6000, 10000]) {
  test(`build 46 · 32: a ${slow / 1000}s season read on a first load (nothing saved) still renders the table`, { timeout: 30000 }, async () => {
    const s = await world();
    const net = { log: [], delayMs: (href) => (isSeason(href) ? slow : 0) };
    const d = await bootDevice(s, { storage: FRESH, net });
    await leagueTab(d);
    const took = await until(d, () => rows(d) > 0);
    assert.ok(took != null, "the table arrived");
    assert.equal(d.doc.querySelector(".load-failed-d"), null);
    assert.equal(d.doc.querySelector(".refresh-failed-d"), null);
    await d.settle();
    d.close();
  });
}

// --- a failed refresh over a saved copy ---------------------------------------------------

test("build 46 · 32: a failed refresh keeps the SAVED table, with a small 'Couldn't refresh · Retry' line; Retry fetches again", { timeout: 30000 }, async () => {
  const s = await world();
  const first = await bootDevice(s, { storage: FRESH });
  await leagueTab(first);
  await first.settle();
  assert.ok(rows(first) > 0);
  const saved = first.storage();
  first.close();
  let failing = true;
  const net = { log: [], delayMs: () => 0, status: (href) => (failing && isSeason(href) ? 503 : 0) };
  const d = await bootDevice(s, { storage: { ...saved, prem_oracle_active_league: "AAAAAA" }, net });
  await leagueTab(d);
  await until(d, () => d.doc.querySelector(".refresh-failed-d"), 6000);
  assert.ok(rows(d) > 0, "the saved table is on screen");
  const line = d.doc.querySelector(".refresh-failed-d");
  assert.equal(line.textContent.replace(/\s+/g, " ").trim(), "Couldn't refresh · Retry");
  assert.ok(line.querySelector("[data-load-retry]"));
  assert.equal(d.doc.querySelector(".load-failed-d"), null, "never the Retry state over saved data");
  // Retry, with the server back.
  failing = false;
  const before = net.log.length;
  await d.tap("[data-load-retry]");
  await until(d, () => !d.doc.querySelector(".refresh-failed-d"), 6000);
  assert.equal(d.doc.querySelector(".refresh-failed-d"), null, "the line goes once the refresh lands");
  assert.ok(net.log.slice(before).some((r) => isSeason(r.path)), "Retry asked again");
  assert.ok(rows(d) > 0);
  await d.settle();
  d.close();
});

// --- nothing saved and the read fails ------------------------------------------------------

test("build 46 · 32: nothing saved + failure → 'Couldn't load …' with a real Retry (not 'Couldn't refresh.'); Retry works", { timeout: 30000 }, async () => {
  const s = await world();
  let failing = true;
  const net = { log: [], delayMs: () => 0, status: (href) => (failing && isSeason(href) ? 503 : 0) };
  const d = await bootDevice(s, { storage: FRESH, net });
  await leagueTab(d);
  await until(d, () => d.doc.querySelector(".load-failed-d"), 6000);
  const box = d.doc.querySelector(".load-failed-d");
  assert.match(box.querySelector("strong").textContent, /^Couldn't load /);
  assert.equal(box.querySelector("[data-load-retry]").textContent, "Retry");
  assert.doesNotMatch(appText(d), /Couldn't refresh\./);
  failing = false;
  await d.tap("[data-load-retry]");
  const took = await until(d, () => rows(d) > 0, 8000);
  assert.ok(took != null, "Retry brought the table");
  assert.equal(d.doc.querySelector(".load-failed-d"), null);
  await d.settle();
  d.close();
});

test("build 46 · 32: it retries by itself when the app comes back to the foreground, and when the network returns", { timeout: 30000 }, async () => {
  for (const how of ["foreground", "online"]) {
    const s = await world();
    let failing = true;
    const net = { log: [], delayMs: () => 0, status: (href) => (failing && isSeason(href) ? 503 : 0) };
    const d = await bootDevice(s, { storage: FRESH, net });
    await leagueTab(d);
    await until(d, () => d.doc.querySelector(".load-failed-d"), 6000);
    assert.ok(d.doc.querySelector(".load-failed-d"), how);
    failing = false;
    if (how === "foreground") d.doc.dispatchEvent(new d.win.Event("visibilitychange"));
    else d.win.dispatchEvent(new d.win.Event("online"));
    const took = await until(d, () => rows(d) > 0, 8000);
    assert.ok(took != null, `${how}: the table came back without a tap`);
    await d.settle();
    d.close();
  }
});

// --- Results, and every other screen ---------------------------------------------------------

test("1.11 · the mates' sheet with its round failing and nothing saved offers Retry — never an empty sheet", { timeout: 30000 }, async () => {
  const s = await world();
  let failing = true;
  const net = { log: [], delayMs: () => 0, status: (href) => (failing && isRound(href) ? 503 : 0) };
  const d = await bootDevice(s, { storage: FRESH, net });
  d.doc.querySelector('.bottom-nav [data-view="picks"]').dispatchEvent(new d.win.MouseEvent("click", { bubbles: true, cancelable: true }));
  const door = await until(d, () => d.doc.querySelector("[data-results-game]"), 6000);
  assert.ok(door, "no played card on My Picks");
  await d.tap("[data-results-game]");
  await until(d, () => d.doc.querySelector(".sheet-d [data-load-retry]"), 6000);
  assert.match(d.doc.querySelector(".sheet-d").textContent, /Couldn't load your mates' picks · Retry/);
  assert.equal(d.doc.querySelector(".sheet-d-row"), null);
  failing = false;
  await d.tap(".sheet-d [data-load-retry]");
  const took = await until(d, () => d.doc.querySelector(".sheet-d .sheet-d-row"), 8000);
  assert.ok(took != null, "Retry brought the picks");
  await d.settle();
  d.close();
});

test("build 46 · 32: no view can render only the error — the League error branch is the Retry state; the podium, week table and mates' sheet say Retry", () => {
  assert.match(sourceOf("leagueView"), /state\.loadFailed\s*\n?\s*\? loadFailedD\(`Couldn't load \$\{leagueDisplayName\(state\.code\)\}`\)/);
  assert.match(sourceOf("loadLeagueState"), /if \(savedState && !\/league not found\/i\.test\(error\.message\)\) \{\s*leagueState = savedState;/);
  assert.match(sourceOf("weekTableD"), /Couldn't load this table · <button type="button" class="link-d" data-load-retry>Retry<\/button>/);
  assert.match(sourceOf("roundCompleteView"), /loadFailedD\(`Couldn't load the \$\{label\} podium`\)/);
  // 1.11 (build 47): the Results screen is gone; the mates' sheet on My Picks says Retry.
  assert.match(sourceOf("picksSheetD"), /Couldn't load your mates' picks · <button type="button" class="link-d" data-load-retry>Retry<\/button>/);
  // My Picks already had its own Retry ("Couldn't load your picks · Try again"); its backstop now outlasts a 15s first load and its retry.
  assert.match(readFileSync(new URL("../app.js", import.meta.url), "utf8"), /const PICKS_LOAD_TIMEOUT_MS = 32000;/);
  // The Retry state's button is a real 44px button.
  assert.match(CSS, /\.cta-d\.load-failed-retry \{[^}]*min-height: 44px;/);
});

test("build 46 · 32: Retry tapped while an automatic retry is still running is not dropped — it runs once that one ends", { timeout: 30000 }, async () => {
  const s = await world();
  let failing = true;
  // Failing AND slow, so the automatic retry is still in flight when Retry is tapped.
  const net = { log: [], delayMs: (href) => (isSeason(href) ? 400 : 0), status: (href) => (failing && isSeason(href) ? 503 : 0) };
  const d = await bootDevice(s, { storage: FRESH, net });
  await leagueTab(d);
  await until(d, () => d.doc.querySelector(".load-failed-d"), 6000);
  d.doc.dispatchEvent(new d.win.Event("visibilitychange"));        // the app comes back: an automatic retry starts (still failing)
  await new Promise((r) => setTimeout(r, 50));
  failing = false;                                                  // the network recovers mid-flight…
  // …and a Retry is asked for while the first is still running (the League's
  // button is hidden then, but the Results line and the "online" event aren't).
  assert.equal(d.run("String(!!retryingLoads)"), "true", "the automatic retry is still in flight");
  d.run("retryFailedLoads()");
  const took = await until(d, () => rows(d) > 0, 8000);
  assert.ok(took != null, "the tapped Retry ran after the first, and the table came back");
  assert.match(sourceOf("retryFailedLoads"), /if \(retryingLoads\) \{ retryQueued = true; return retryingLoads; \}/);
  await d.settle();
  d.close();
});
