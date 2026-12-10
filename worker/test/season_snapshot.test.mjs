// The season read's picks snapshot (season_snapshot.js) — Adam's guardrails, 4 Dec 2026:
//   2  1.9 and 1.10 answers byte-identical: every route, before (the deployed
//      worker, f2abf22 = live 347fb3ce) vs after, over one scripted season
//   3  the snapshot updates at each full time and on a result correction; a
//      missing, stale or rescheduled entry falls back to the live read
import test from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PICKSNAP_SETTLE_MS, PICKSNAP_VERSION, frozenPicks, nextSnapshot, picksnapKey, seasonPickIds, seasonPicks, usableSnapshot,
} from "../src/season_snapshot.js";
import { world, fx, ms, CURRENT, HOUR, MIN } from "./slots_harness.mjs";

// --- the rules, on their own ------------------------------------------------------------------

const NOW = ms("2027-01-16T16:00:00Z");
const at = (iso, extra = {}) => ({ id: `x-${iso}`, startAt: iso, status: "upcoming", ...extra });
const PLAYED = at("2027-01-09T15:00:00Z", { status: "complete", result: [1, 0] });
const JUST = at("2027-01-16T15:55:00Z");          // locked 5 minutes ago: too fresh to freeze
const LOCKED = at("2027-01-16T15:00:00Z");        // locked an hour ago, still playing
const FUTURE = at("2027-01-23T15:00:00Z");        // not locked, not in the line-up
const LINEUP = at("2027-01-16T17:30:00Z");        // not locked, in the line-up
const SOON = at("2027-01-16T16:03:00Z");          // locks in 3 minutes (within the reveal margin)
const ALL = [PLAYED, JUST, LOCKED, FUTURE, LINEUP, SOON];
const store = { [PLAYED.id]: { a: { p1: 1, p2: 0, ts: 1 } }, [JUST.id]: { a: { p1: 2, p2: 2, ts: 1 } }, [LOCKED.id]: { b: { p1: 0, p2: 0, ts: 1 } },
  [FUTURE.id]: { a: { p1: 3, p2: 3, ts: 1 } }, [LINEUP.id]: { c: { p1: 1, p2: 1, ts: 1 } }, [SOON.id]: { d: { p1: 4, p2: 0, ts: 1 } } };

test("snapshot · the season answer reads kicked-off fixtures, the line-up, and what locks within 5 minutes — never the rest", () => {
  const ids = seasonPickIds(ALL, [LINEUP.id], NOW);
  assert.deepEqual([...ids].sort(), [PLAYED.id, JUST.id, LOCKED.id, LINEUP.id, SOON.id].sort());
  assert.equal(ids.has(FUTURE.id), false);
});

test("snapshot · built from fixtures locked ≥10 minutes ago, each with the kick-off it was frozen at", async () => {
  const reads = [];
  const snap = await nextSnapshot({ previous: null, fixtures: ALL, nowMs: NOW, readPicks: async (id) => { reads.push(id); return store[id]; } });
  assert.equal(snap.v, PICKSNAP_VERSION);
  assert.deepEqual(Object.keys(snap.entries).sort(), [PLAYED.id, LOCKED.id].sort(), "JUST locked 5 min ago, FUTURE/LINEUP/SOON not locked");
  assert.deepEqual(snap.entries[LOCKED.id], { at: LOCKED.startAt, picks: store[LOCKED.id] });
  assert.deepEqual(reads.sort(), [PLAYED.id, LOCKED.id].sort());
  // Ten minutes on, JUST joins; nothing else is read again.
  reads.length = 0;
  const later = await nextSnapshot({ previous: snap, fixtures: ALL, nowMs: NOW + 10 * MIN, readPicks: async (id) => { reads.push(id); return store[id]; } });
  assert.ok(later.entries[JUST.id]);
  assert.deepEqual(reads, [JUST.id]);
  // Nothing new: no write.
  assert.equal(await nextSnapshot({ previous: later, fixtures: ALL, nowMs: NOW + 11 * MIN, readPicks: async () => ({}) }), null);
  assert.ok(PICKSNAP_SETTLE_MS >= 2 * 60_000, "longer than KV's propagation");
});

test("snapshot · a rescheduled fixture (new kick-off, unlocked again) is never taken from the snapshot, and leaves it at the next update", async () => {
  const snap = await nextSnapshot({ previous: null, fixtures: ALL, nowMs: NOW, readPicks: async (id) => store[id] });
  const moved = { ...LOCKED, startAt: "2027-01-20T19:45:00Z" };
  assert.equal(frozenPicks(snap, moved, NOW), null, "rescheduled: read live");
  assert.deepEqual(frozenPicks(snap, LOCKED, NOW), store[LOCKED.id]);
  const next = await nextSnapshot({ previous: snap, fixtures: ALL.map((f) => (f.id === LOCKED.id ? moved : f)), nowMs: NOW, readPicks: async (id) => store[id] });
  assert.equal(next.entries[LOCKED.id], undefined);
  // A fixture postponed to a later date at the same kick-off string is unlocked: read live too.
  assert.equal(frozenPicks(snap, { ...LOCKED, startAt: LOCKED.startAt }, ms("2027-01-16T14:00:00Z")), null);
});

test("snapshot · a kick-off moved but still in the past (15:00 → 15:30, noticed at 15:10): the frozen entry is refused — picks reopened in between", () => {
  const original = at("2027-01-16T15:00:00Z");
  const snap = { v: PICKSNAP_VERSION, builtAt: "2027-01-16T15:10:00Z", entries: { [original.id]: { at: original.startAt, picks: { a: { p1: 1, p2: 1, ts: 1 } } } } };
  const moved = { ...original, startAt: "2027-01-16T15:30:00Z" };
  // At 15:40 both kick-offs are past, so the fixture is locked either way — only the kick-off check catches it.
  assert.equal(frozenPicks(snap, moved, ms("2027-01-16T15:40:00Z")), null);
  assert.deepEqual(frozenPicks(snap, original, ms("2027-01-16T15:40:00Z")), { a: { p1: 1, p2: 1, ts: 1 } });
});

test("snapshot · missing, stale-versioned or malformed — the live read, never a wrong number", async () => {
  for (const bad of [null, undefined, {}, { v: PICKSNAP_VERSION + 1, entries: {} }, { v: PICKSNAP_VERSION }, { v: PICKSNAP_VERSION, entries: { [PLAYED.id]: { at: PLAYED.startAt } } }]) {
    const live = [];
    const { picks } = await seasonPicks({ matchList: ALL, lineupIds: [LINEUP.id], nowMs: NOW, snapshots: [usableSnapshot(bad)].filter(Boolean),
      readPicks: async (id) => { live.push(id); return store[id]; } });
    assert.deepEqual(picks[PLAYED.id], store[PLAYED.id], JSON.stringify(bad));
    assert.ok(live.includes(PLAYED.id), "read live");
  }
  // A usable snapshot: frozen fixtures are not read; the line-up, the fresh lock and SOON are.
  const snap = await nextSnapshot({ previous: null, fixtures: ALL, nowMs: NOW, readPicks: async (id) => store[id] });
  const live = [];
  const { picks, stats } = await seasonPicks({ matchList: ALL, lineupIds: [LINEUP.id], nowMs: NOW, snapshots: [snap], readPicks: async (id) => { live.push(id); return store[id]; } });
  assert.deepEqual(live.sort(), [JUST.id, LINEUP.id, SOON.id].sort());
  assert.deepEqual(stats, { needed: 5, frozen: 2, live: 3 });
  // Every fixture keyed, in the list's order, as allPicks did; the unread one is {}.
  assert.deepEqual(Object.keys(picks), ALL.map((f) => f.id));
  assert.deepEqual(picks[FUTURE.id], {});
});

// --- guardrail 2: the deployed worker vs this one, every route --------------------------------

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const BASELINE = "f2abf22";   // worker/src identical to e9121f2, deployed as 347fb3ce (live)

async function loadBaseline() {
  try { execSync(`git -C "${REPO}" cat-file -e ${BASELINE}^{commit}`, { stdio: "ignore" }); } catch { return null; }
  const dir = mkdtempSync(join(tmpdir(), "po-snap-"));
  execSync(`git -C "${REPO}" archive ${BASELINE} worker/src | tar -x -C "${dir}"`);
  const src = join(dir, "worker", "src");
  const imp = (p) => import(new URL(`file://${join(src, p)}`).href);
  const [w, reveal, ledger, apns] = await Promise.all([imp("worker.js"), imp("reveal.js"), imp("notify/ledger.js"), imp("apns.js")]);
  return { worker: w.default, weeklyLoop: w.weeklyLoop, RevealSlot: reveal.RevealSlot, NotifyLedger: ledger.NotifyLedger, resetTokens: apns._resetTokenCache };
}

const T = (iso) => ms(iso);
/** Matchweeks 20–23 (PL, six each) and the ELC's 28–31, Saturdays from 9 Jan 2027. */
function season() {
  const list = [];
  for (let k = 0; k < 4; k++) {
    const sat = T("2027-01-09T00:00:00Z") + k * 7 * 24 * HOUR;
    for (let n = 1; n <= 6; n++) list.push(fx("PL", 20 + k, n, new Date(sat + (12 + n) * HOUR).toISOString()));
    for (let n = 1; n <= 4; n++) list.push(fx("ELC", 28 + k, n, new Date(sat + (11 + n) * HOUR + 30 * MIN).toISOString()));
  }
  return list;
}
const UIDS = ["ua", "ub", "uc", "ud", "ue", "uf"];
const LEAGUES = [
  { code: "PLFULL", competitions: ["PL"], members: [{ uid: "ua", since: 1 }, { uid: "ub", since: 1 }, { uid: "uc", since: 1 }, { uid: "ud", since: T("2027-01-12T00:00:00Z") }] },
  { code: "PLMIXS", competitions: ["PL"], members: [{ uid: "ua", since: 1 }, { uid: "ub", since: 1 }, { uid: "ue", since: 1 }] },
  { code: "MIXEDX", competitions: ["PL", "ELC"], members: [{ uid: "ua", since: 1 }, { uid: "uc", since: 1 }, { uid: "uf", since: 1 }] },
];

/** Raw request through a build: status, content type and the exact body text. */
async function raw(w, modules, path, { method = "GET", body = null, version = "1.10.0" } = {}) {
  const v = version && !/[?&]appVersion=/.test(path) ? `${path}${path.includes("?") ? "&" : "?"}appVersion=${version}` : path;
  const request = method === "GET"
    ? new Request(`https://w.test${v}`)
    : new Request(`https://w.test${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(version && body ? { ...body, appVersion: version } : body) });
  return w.call(async () => {
    const r = await modules.worker.fetch(request, w.env);
    return `${r.status} ${r.headers.get("content-type") || ""}\n${await r.text()}`;
  });
}

/** Every GET route, every uid, both app versions. */
async function readEverything(w, modules, label) {
  const out = [];
  const periods = { PLFULL: ["20", "21", "22", "23"], PLMIXS: ["20", "21", "22", "23"] };
  for (const version of ["1.10.0", null]) {
    const tag = (p) => `${label} ${version ? "1.10" : "1.9"} ${p}`;
    for (const p of ["/", "/health", "/apple-app-site-association", "/.well-known/apple-app-site-association",
      "/fixtures?competition=PL", "/fixtures?competition=ELC", "/fixtures?competition=PL&wx=1", "/stats?secret=stats-s"]) {
      out.push([tag(p), await raw(w, modules, p, { version })]);
    }
    for (const uid of UIDS) {
      for (const p of [`/me?uid=${uid}`, `/picks?uid=${uid}`, `/notification-prefs?uid=${uid}`]) out.push([tag(p), await raw(w, modules, p, { version })]);
      for (const l of LEAGUES) {
        out.push([tag(`/state ${l.code} ${uid}`), await raw(w, modules, `/state?code=${l.code}&uid=${uid}`, { version })]);
        for (const period of periods[l.code] || []) out.push([tag(`/state ${l.code} ${period} ${uid}`), await raw(w, modules, `/state?code=${l.code}&period=${period}&uid=${uid}`, { version })]);
      }
    }
    for (const l of LEAGUES) out.push([tag(`/join/${l.code}`), await raw(w, modules, `/join/${l.code}`, { version })]);
    for (const f of season().slice(0, 3)) out.push([tag(`/ics/${f.id}`), await raw(w, modules, `/ics/${f.id}`, { version })]);
    for (const iso of ["2027-01-09T13:00:00Z", "2027-01-16T13:00:00Z"]) {
      out.push([tag(`/reveal-slot ${iso}`), await raw(w, modules, `/reveal-slot?uid=ua&t=${T(iso)}`, { version })]);
    }
  }
  return out;
}

/** One scripted season through a build; every answer, in order, and the KV at the end. */
async function runSeason(t, modules) {
  modules.resetTokens();
  // The same "random" numbers for both builds (recovery codes, tokens), so only the build differs.
  let seed = 0x2468ace;
  const next = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed; };
  t.mock.method(crypto, "getRandomValues", (array) => { for (let i = 0; i < array.length; i++) array[i] = next() & 0xff; return array; });
  t.mock.method(crypto, "randomUUID", () => [8, 4, 4, 4, 12].map((n) => Array.from({ length: n }, () => (next() & 15).toString(16)).join("")).join("-"));
  t.mock.timers.setTime(T("2027-01-04T09:00:00Z"));
  const fixtures = season();
  const w = world({ fixtures, cutoff: null, ledger: true, modules, leagues: LEAGUES });
  Object.assign(w.env, { SETTLE_SECRET: "settle-s", STATS_SECRET: "stats-s" });
  await w.refresh();
  const log = [];
  const step = async (label, fn) => { const r = await fn(); if (r !== undefined) log.push([label, r]); };
  // Slates for the custom league, published by its owner (ua); a 1.9 app sets one too.
  for (const [md, n, version] of [["20", [1, 2, 3, 5], "1.10.0"], ["21", [1, 3, 4, 6], null], ["22", [2, 4, 6], "1.10.0"]]) {
    const ids = n.map((k) => fixtures.find((f) => f.matchday === Number(md) && f.id.startsWith("pl-") && f.id.endsWith(`${String(k).padStart(2, "0")}-home-away`)).id);
    await step(`slate ${md}`, () => raw(w, modules, "/league/slate", { method: "POST", version, body: { uid: "ua", code: "PLMIXS", period: md, mode: "custom", fixtureIds: ids } }));
  }
  // Picks: everyone, across the season, including FUTURE fixtures and a late (invalid) one.
  for (const [i, f] of fixtures.entries()) {
    for (const [k, uid] of UIDS.entries()) {
      if ((i + k) % 3 === 0) continue;
      const p1 = (i * 7 + k * 3) % 4;
      const p2 = (i * 5 + k) % 3;
      await step(`pick ${uid} ${f.id}`, () => raw(w, modules, "/pick", { method: "POST", version: k % 2 ? null : "1.10.0", body: { uid, matchId: f.id, p1, p2 } }));
    }
  }
  const checkpoint = async (iso, label) => {
    t.mock.timers.setTime(T(iso));
    await w.cron(T(iso));
    log.push(...await readEverything(w, modules, label));
  };
  const finish = async (predicate) => {
    w.feed.fixtures = w.feed.fixtures.map((f, i) => (predicate(f) ? { ...f, status: "complete", result: [i % 3, (i * 2) % 3] } : f));
    await w.refresh();
  };
  await checkpoint("2027-01-08T12:00:00Z", "pre");
  // Mid-round: matchweek 20's first four games (and the ELC's first two) at full time.
  await finish((f) => f.startAt < "2027-01-09T17:00:00Z");
  await checkpoint("2027-01-09T17:40:00Z", "mid20");
  await checkpoint("2027-01-09T18:00:00Z", "mid20+20m");
  // The round settles.
  await finish((f) => f.startAt < "2027-01-10T00:00:00Z");
  await checkpoint("2027-01-11T12:00:00Z", "settled20");
  // A result correction (manual settlement), as an admin would.
  const corrected = fixtures.find((f) => f.matchday === 20 && f.id.startsWith("pl-"));
  await step("settle", () => raw(w, modules, "/settle", { method: "POST", version: null, body: { secret: "settle-s", results: { [corrected.id]: { p1: 4, p2: 4 } } } }));
  await checkpoint("2027-01-11T12:30:00Z", "corrected");
  // Matchweek 21 under way; then one of its kicked-off games is postponed and rescheduled (unlocked again).
  await finish((f) => f.startAt < "2027-01-16T16:30:00Z" && !(f.matchday === 21 && f.id.endsWith("06-home-away")));
  await checkpoint("2027-01-16T17:20:00Z", "mid21");
  const moved = fixtures.find((f) => f.matchday === 21 && f.id.startsWith("pl-") && f.id.endsWith("02-home-away"));
  w.feed.fixtures = w.feed.fixtures.map((f) => (f.id === moved.id ? { ...f, status: "upcoming", result: undefined, startAt: "2027-01-20T19:45:00Z" } : f));
  await w.refresh();
  await checkpoint("2027-01-16T17:30:00Z", "rescheduled");
  // A new pick on the rescheduled game, then it is played.
  await step("pick after reschedule", () => raw(w, modules, "/pick", { method: "POST", body: { uid: "ub", matchId: moved.id, p1: 3, p2: 2 } }));
  await finish((f) => f.startAt < "2027-01-21T00:00:00Z");
  await checkpoint("2027-01-21T09:00:00Z", "replayed");
  // Admin and member writes still answer the same.
  await step("nick", () => raw(w, modules, "/league/nick", { method: "POST", body: { uid: "ub", code: "PLFULL", nickname: "Benno" } }));
  await step("profile", () => raw(w, modules, "/profile", { method: "POST", body: { uid: "uc", nickname: "Cee" } }));
  await step("kick", () => raw(w, modules, "/league/kick", { method: "POST", body: { uid: "ua", code: "PLFULL", target: "ud" } }));
  await checkpoint("2027-01-23T16:30:00Z", "mid22");
  // The KV at the end, minus the snapshot's own keys.
  const kv = Object.fromEntries([...w.kv.store.entries()].filter(([key]) => !key.startsWith("picksnap:")).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return { log, kv, snapshots: Object.fromEntries([...w.kv.store.entries()].filter(([key]) => key.startsWith("picksnap:"))), w };
}

// 1.12.2: recovery codes are now three words of the 2,048-word list (five
// random bytes, not three), so a freshly minted code differs from the deployed
// build's BY DESIGN, and every later draw from the shared seeded stream shifts.
// The guardrail compares everything else byte for byte: each code is replaced
// by a stand-in for its owner, and the current build's codes are checked to be
// three words of the new list.
const RECOVERY_IN_TEXT = /"recovery":"([a-z]+(?:-[a-z]+){2})"/g;
function recoveryOwners(kv) {
  const owners = new Map();
  for (const [key, value] of Object.entries(kv)) if (key.startsWith("recovery:")) owners.set(key.slice(9), JSON.parse(value));
  return owners;
}
function withoutRecoveryCodes(run) {
  const owners = recoveryOwners(run.kv);
  const stand = (code) => `<recovery of ${owners.get(code) ?? "?"}>`;
  const log = run.log.map(([label, text]) => [label, typeof text === "string" ? text.replace(RECOVERY_IN_TEXT, (_, code) => `"recovery":"${stand(code)}"`) : text]);
  const kv = {};
  for (const [key, value] of Object.entries(run.kv)) {
    if (key.startsWith("recovery:")) { kv[`recovery:${stand(key.slice(9))}`] = value; continue; }
    kv[key] = value.replace(RECOVERY_IN_TEXT, (_, code) => `"recovery":"${stand(code)}"`);
  }
  return { ...run, log, kv };
}

test("snapshot · guardrail 2: every route's answer, 1.9 and 1.10, is byte-identical to the deployed worker's, across a season", { timeout: 300_000 }, async (t) => {
  const baseline = await loadBaseline();
  if (!baseline) { t.skip(`deployed worker (${BASELINE}) not in local history`); return; }
  t.mock.timers.enable({ apis: ["Date"], now: T("2027-01-04T09:00:00Z") });
  const before = withoutRecoveryCodes(await runSeason(t, baseline));
  const rawAfter = await runSeason(t, CURRENT);
  const { RECOVERY_WORDS } = await import("../src/recovery_words.js");
  const minted = [...recoveryOwners(rawAfter.kv).keys()];
  assert.ok(minted.length >= 6, `recovery codes minted: ${minted.length}`);
  for (const code of minted) assert.ok(code.split("-").length === 3 && code.split("-").every((w) => RECOVERY_WORDS.includes(w)), code);
  const after = withoutRecoveryCodes(rawAfter);
  assert.equal(after.log.length, before.log.length);
  const diffs = [];
  for (let i = 0; i < before.log.length; i++) {
    const [label, a] = before.log[i];
    const [, b] = after.log[i];
    if (a !== b) diffs.push(label);
  }
  if (diffs.length && process.env.SNAP_DEBUG) {
    const i = before.log.findIndex(([label]) => label === diffs[0]);
    console.log("BEFORE", before.log[i][1].slice(0, 600)); console.log("AFTER ", after.log[i][1].slice(0, 600));
  }
  assert.deepEqual(diffs, [], `answers differ: ${diffs.slice(0, 10).join(" | ")}`);
  assert.deepEqual(after.kv, before.kv, "the KV differs (beyond the snapshot's own keys)");
  // It was really used: the snapshots exist and hold the played fixtures.
  assert.ok(Object.keys(after.snapshots).includes(picksnapKey("PL")));
  const pl = JSON.parse(after.snapshots[picksnapKey("PL")]);
  assert.ok(Object.keys(pl.entries).length >= 10, `PL snapshot entries: ${Object.keys(pl.entries).length}`);
  const seasonAnswers = before.log.filter(([label]) => /\/state [A-Z]+ u[a-f]$/.test(label)).length;
  assert.ok(seasonAnswers >= 100, `season answers compared: ${seasonAnswers}`);
  t.diagnostic(`compared ${before.log.length} answers (${seasonAnswers} season reads) and ${Object.keys(before.kv).length} KV keys`);
});

test("snapshot · the season read makes far fewer picks reads with the snapshot, and the same answer with it off", { timeout: 120_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T("2027-01-04T09:00:00Z") });
  const { w } = await runSeason(t, CURRENT);
  const count = async (env) => {
    let reads = 0;
    const get = w.env.KV.get.bind(w.env.KV);
    w.env.KV.get = async (key, ...rest) => { if (String(key).startsWith("picks:")) reads++; return get(key, ...rest); };
    const body = await raw(w, CURRENT, "/state?code=PLFULL&uid=ua");
    w.env.KV.get = get;
    return { reads, body };
  };
  const fast = await count();
  w.env.SEASON_SNAPSHOT = "off";
  const slow = await count();
  delete w.env.SEASON_SNAPSHOT;
  assert.equal(fast.body, slow.body, "the snapshot changed the answer");
  t.diagnostic(`picks reads per season read: ${slow.reads} without the snapshot, ${fast.reads} with it`);
  assert.ok(fast.reads < slow.reads / 4, `${fast.reads} vs ${slow.reads}`);
});
