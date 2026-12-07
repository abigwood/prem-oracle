// v1.12 tennis test harness: the real worker over shimmed KV, the real
// LeagueRegistrar and PickStore Durable Objects over SQLite, a frozen clock,
// and an ESPN feed time-sliced from the AO 2026 fixture.
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";
import { kvShim } from "./notify_harness.mjs";
import { registrarNamespace } from "./registrar_harness.mjs";
import { pickNamespace } from "./slots_harness.mjs";
import { TENNIS_CRON } from "../src/tennis/ingest.js";
import { normaliseScoreboard } from "../src/tennis/normalise.js";
import { dayLock, autoPick } from "../src/tennis/logic.js";
import { SLAMS } from "../src/tennis/slams.js";

export const RAW = readFileSync(new URL("./fixtures/tennis/ao2026_espn_trimmed.json", import.meta.url), "utf8");
export const FINAL = normaliseScoreboard(JSON.parse(RAW), "ao", 2026); // the results as they ended
export const byId = new Map(FINAL.matches.map((m) => [m.id, m]));
export const HOUR = 3_600_000;
export const MIN = 60_000;
export const MATCH_MS = 2 * HOUR; // a match is "in progress" for two hours after its start
export const DAYS = [...new Set(FINAL.matches.map((m) => m.day))].sort((a, b) => a - b);
export const dayMatches = (d) => FINAL.matches.filter((m) => m.day === d);
export const LOCK = Object.fromEntries(DAYS.map((d) => [d, Date.parse(dayLock(dayMatches(d)))]));
export const LAST_START = Object.fromEntries(DAYS.map((d) => [d, Math.max(...dayMatches(d).map((m) => Date.parse(m.startUtc)))]));
export const find = (a, b) => FINAL.matches.find((m) => `${m.p1?.name}|${m.p2?.name}`.includes(a) && `${m.p1?.name}|${m.p2?.name}`.includes(b));
export const DJOKOVIC_MENSIK = find("Djokovic", "Mensik").id;
export const autoPickIds = (d) => autoPick(dayMatches(d), { showCourts: SLAMS.ao.showCourts }).map((m) => m.id);
export const INGLIS_OSAKA = find("Inglis", "Osaka").id;

/**
 * The ESPN feed as it would have read at `t`: a match not yet started is
 * scheduled (no score), one started < 2h ago is in progress, after that it is
 * final. A round's players are known once every match of the round before (in
 * that draw) has finished. A walkover shows as scheduled until `walkovers[id]`.
 */
export function feedAt(t, walkovers) {
  const f = JSON.parse(RAW);
  const groups = f.events[0].groupings;
  const finishedRound = (slug, round) => groups.find((g) => g.grouping.slug === slug).competitions
    .filter((c) => Number(c.round.id) === round).every((c) => Date.parse(c.date.replace("Z", ":00Z")) + MATCH_MS <= t);
  for (const g of groups) {
    for (const c of g.competitions) {
      const round = Number(c.round.id);
      if (round > 7) continue;
      const start = Date.parse(c.date.replace("Z", ":00Z"));
      const isWalkover = c.status.type.name === "STATUS_WALKOVER";
      const woAt = walkovers[c.id];
      const known = round === 1 || finishedRound(g.grouping.slug, round - 1);
      const scheduled = isWalkover ? !(woAt != null && t >= woAt) : t < start;
      if (scheduled || (!isWalkover && t < start + MATCH_MS)) {
        c.status = { type: scheduled ? { name: "STATUS_SCHEDULED", state: "pre" } : { name: "STATUS_IN_PROGRESS", state: "in" } };
        for (const x of c.competitors) { x.winner = false; delete x.linescores; }
      }
      if (!known) for (const x of c.competitors) { delete x.athlete; delete x.curatedRank; }
    }
  }
  return JSON.stringify(f);
}

export function makeWorld({ walkovers = {} } = {}) {
  const kv = kvShim();
  const env = { KV: kv, TENNIS_ENABLED: "on", LEAGUE_REGISTRAR: registrarNamespace(), ALLOWED_ORIGIN: "https://abigwood.github.io" };
  env.PICK_STORE = pickNamespace(env);
  const w = { env, kv, clock: Date.parse("2026-01-10T00:00:00Z"), walkovers, espnCalls: 0 };
  const realNow = Date.now;
  const realFetch = globalThis.fetch;
  w.run = async (fn) => {
    Date.now = () => w.clock;
    globalThis.fetch = async (url) => {
      if (String(url).startsWith("https://site.api.espn.com/")) { w.espnCalls++; return new Response(feedAt(w.clock, w.walkovers)); }
      throw new Error(`unexpected fetch ${url}`);
    };
    try { return await fn(); } finally { Date.now = realNow; globalThis.fetch = realFetch; }
  };
  w.req = (method, path, body) => w.run(async () => {
    const r = await worker.fetch(new Request(`https://w.test${path}`, method === "GET" ? {} : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env);
    return { status: r.status, body: await r.json() };
  });
  w.get = (path) => w.req("GET", path);
  w.post = (path, body) => w.req("POST", path, body);
  w.tick = (t) => { w.clock = t; return w.run(async () => {
    const jobs = [];
    await worker.scheduled({ cron: TENNIS_CRON, scheduledTime: t }, env, { waitUntil: (p) => jobs.push(p) });
    await Promise.all(jobs);
  }); };
  w.kvJson = (key) => { const v = kv.store.get(key); return v == null ? null : JSON.parse(v); };
  return w;
}
