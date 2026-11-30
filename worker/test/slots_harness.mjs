// Shared world for the v1.10 slot tests: the real worker over shimmed KV, real
// RevealSlot and LeagueRegistrar Durable Objects on SQLite, APNs at fetch.
import { DatabaseSync } from "node:sqlite";
import currentWorker, { weeklyLoop as currentWeeklyLoop } from "../src/worker.js";
import { RevealSlot as CurrentRevealSlot } from "../src/reveal.js";
import { NotifyLedger as CurrentNotifyLedger } from "../src/notify/ledger.js";
import { PickStore as CurrentPickStore } from "../src/pick_store.js";
import { _resetTokenCache as currentResetTokens } from "../src/apns.js";

/** The worker under test. A differential test passes another build's modules. */
export const CURRENT = {
  worker: currentWorker, weeklyLoop: currentWeeklyLoop, RevealSlot: CurrentRevealSlot,
  NotifyLedger: CurrentNotifyLedger, resetTokens: currentResetTokens,
};
import { kvShim } from "./notify_harness.mjs";
import { sqlShim, registrarNamespace } from "./registrar_harness.mjs";

export const PL_FEED = "https://feed.test/pl.json";
export const ELC_FEED = "https://feed.test/elc.json";
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const ms = (iso) => Date.parse(iso);
export const CUTOFF = "2027-02-02T00:00:00Z";
export const A = "r2027-02-05-we";
export const B = "r2027-02-09-mw";
export const C = "r2027-02-12-we";
export const R = "r2027-02-16-mw";

export async function pem() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  return `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString("base64").replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----\n`;
}
export const KEY = await pem();

export function slotNamespace(RevealSlot = CurrentRevealSlot) {
  const instances = new Map();
  const ns = {
    env: null,
    idFromName(name) { return { name }; },
    instance(name) {
      if (!instances.has(name)) {
        const db = new DatabaseSync(":memory:");
        instances.set(name, new RevealSlot({ storage: {
          sql: sqlShim(db),
          transactionSync(fn) { db.exec("BEGIN IMMEDIATE"); try { const o = fn(); db.exec("COMMIT"); return o; } catch (e) { db.exec("ROLLBACK"); throw e; } },
          async setAlarm() {}, async getAlarm() { return null; },
        } }, ns.env));
      }
      return instances.get(name);
    },
    get(id) { const inst = ns.instance(id.name); return { fetch: (url, init) => inst.fetch(new Request(url, init)) }; },
  };
  return ns;
}

export const fx = (comp, md, n, iso, extra = {}) => ({
  id: `${comp.toLowerCase()}-2026-27-${String(md).padStart(2, "0")}${String(n).padStart(2, "0")}-home-away`,
  matchday: md, round: `Matchweek ${md}`, player1: comp === "PL" ? ["Arsenal", "Chelsea", "Everton", "Fulham", "Liverpool", "Sunderland"][n % 6] : ["Burnley", "Millwall", "Watford", "Wrexham"][n % 4],
  player2: comp === "PL" ? ["Brentford", "Leeds United", "Hull City", "Ipswich Town", "Coventry City", "Tottenham Hotspur"][n % 6] : ["Stoke City", "Derby County", "Portsmouth", "Norwich City"][n % 4],
  startAt: new Date(ms(iso)).toISOString(), status: "upcoming", ...extra,
});

/** The D2 reminder ledger (a singleton DO), over SQLite. */
export function ledgerNamespace(NotifyLedger = CurrentNotifyLedger) {
  const db = new DatabaseSync(":memory:");
  const ledger = new NotifyLedger({ storage: {
    sql: sqlShim(db),
    transactionSync(fn) { db.exec("BEGIN IMMEDIATE"); try { const o = fn(); db.exec("COMMIT"); return o; } catch (e) { db.exec("ROLLBACK"); throw e; } },
  } });
  return { idFromName: (name) => ({ name }), get: () => ({ fetch: (url, init) => ledger.fetch(new Request(url, init)) }) };
}

/** v1.10: one PickStore per fixture, over SQLite. A world without it is the 1.9 KV path. */
export function pickNamespace(env) {
  const instances = new Map();
  return {
    idFromName: (name) => ({ name }),
    get(id) {
      if (!instances.has(id.name)) instances.set(id.name, new CurrentPickStore({ storage: { sql: sqlShim(new DatabaseSync(":memory:")) } }, env));
      const inst = instances.get(id.name);
      return { fetch: (url, init) => inst.fetch(new Request(url, init)) };
    },
  };
}

export function world({ fixtures, cutoff = CUTOFF, leagues = [], push = {}, modules = CURRENT, ledger = false, client = "1.10", pickStore = true }) {
  const { worker, weeklyLoop } = modules;
  const seed = {};
  for (const l of leagues) {
    seed[`league:${l.code}`] = {
      code: l.code, name: `Secret ${l.code} Club`, owner: l.members[0].uid, competitions: l.competitions,
      weeklyRule: l.rule || { method: "manual", competitionScope: l.competitions.length > 1 ? "mixed" : l.competitions[0], count: 3 },
    };
    for (const m of l.members) seed[`member:${l.code}:${m.uid}`] = { nick: m.nick || `Nick-${m.uid}`, since: m.since ?? 1 };
  }
  for (const [uid, record] of Object.entries(push)) seed[`push:${uid}`] = record;
  const kv = kvShim(seed);
  const ns = slotNamespace(modules.RevealSlot);
  const queued = [];
  const apns = [];
  const feed = { fixtures };
  const env = {
    KV: kv, FIXTURES_URL: PL_FEED, FIXTURES_URL_ELC: ELC_FEED, REVEAL_SLOT: ns,
    NOTIFY_QUEUE: { async send(job, options) { queued.push({ body: structuredClone(job), options: options || null }); } },
    APNS_KEY: KEY, APNS_KEY_ID: "KEYID12345", APNS_TEAM_ID: "Y98F87NK7D",
    LEAGUE_REGISTRAR: registrarNamespace(), MIGRATION_SECRET: "sekrit",
    ...(cutoff ? { ROUND_SLOTS_FROM: cutoff } : {}),
    ...(ledger ? { NOTIFY_LEDGER: ledgerNamespace(modules.NotifyLedger) } : {}),
  };
  ns.env = env;
  if (pickStore) env.PICK_STORE = pickNamespace(env);
  const fetcher = async (url, init = {}) => {
    const href = String(url);
    if (href.startsWith(PL_FEED) || href.startsWith(ELC_FEED)) {
      const prefix = href.startsWith(PL_FEED) ? "pl-" : "elc-";
      return new Response(JSON.stringify({ fixtures: feed.fixtures.filter((f) => f.id.startsWith(prefix)) }), { status: 200 });
    }
    if (href.startsWith("https://api.push.apple.com/")) {
      apns.push({ token: href.split("/").pop(), headers: init.headers, body: JSON.parse(init.body) });
      return new Response("", { status: 200 });
    }
    throw new Error(`unexpected fetch ${href}`);
  };
  const w = { env, kv, ns, queued, apns, feed, fetcher };
  w.call = async (fn) => {
    const original = globalThis.fetch;
    globalThis.fetch = fetcher;
    try { return await fn(); } finally { globalThis.fetch = original; }
  };
  w.refresh = () => w.call(async () => {
    await worker.fetch(new Request("https://w.test/fixtures?competition=PL&refresh=1"), env);
    await worker.fetch(new Request("https://w.test/fixtures?competition=ELC&refresh=1"), env);
  });
  // The app on the other end: a 1.10 app states its version on every request
  // (Option B); a 1.9 app states none. get19/post19 are a 1.9 device in a 1.10 world.
  const as = (version, path) => (version && !/[?&]appVersion=/.test(path)
    ? `${path}${path.includes("?") ? "&" : "?"}appVersion=${version}` : path);
  const bodyAs = (version, body) => (version && body && typeof body === "object" && !("appVersion" in body) ? { ...body, appVersion: version } : body);
  const V = client === "1.10" ? "1.10.0" : null;
  w.get = (path, version = V) => w.call(async () => (await worker.fetch(new Request(`https://w.test${as(version, path)}`), env)).json());
  w.get19 = (path) => w.get(path, null);
  w.post19 = (path, body) => w.post(path, body, null);
  w.post = (path, body, version = V) => w.call(async () => {
    const response = await worker.fetch(new Request(`https://w.test${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(bodyAs(version, body)),
    }), env);
    return { status: response.status, body: await response.json() };
  });
  w.loop = (now) => w.call(() => weeklyLoop(env, now));
  w.deliver = () => w.call(async () => {
    for (const { body } of w.queued.splice(0)) {
      const message = { body, attempts: 1, ack() {}, retry() {} };
      await worker.queue({ messages: [message] }, env);
    }
  });
  w.sent = () => w.apns.splice(0).map((a) => ({ to: a.token, title: a.body.aps.alert.title ?? null, body: a.body.aps.alert.body ?? a.body.aps.alert, po: a.body.po ?? null, collapse: a.headers?.["apns-collapse-id"] ?? null }));
  w.cron = async (now = Date.now()) => {
    const jobs = [];
    await w.call(async () => {
      await worker.scheduled({ scheduledTime: now }, env, { waitUntil: (p) => jobs.push(p) });
      await Promise.all(jobs);
    });
  };
  w.setFixture = async (id, change) => {
    feed.fixtures = feed.fixtures.map((f) => (f.id === id ? { ...f, ...change } : f));
    await w.refresh();
  };
  return w;
}

export const SEASON = () => [
  fx("PL", 23, 1, "2027-02-06T12:30:00Z"), fx("PL", 23, 2, "2027-02-06T15:00:00Z"), fx("PL", 23, 3, "2027-02-07T14:00:00Z"),
  fx("ELC", 31, 1, "2027-02-06T15:00:00Z"), fx("ELC", 31, 2, "2027-02-06T15:00:00Z"),
  fx("ELC", 32, 1, "2027-02-09T19:45:00Z"), fx("ELC", 32, 2, "2027-02-09T19:45:00Z"),
  fx("PL", 24, 1, "2027-02-13T15:00:00Z"), fx("PL", 24, 2, "2027-02-13T15:00:00Z"), fx("ELC", 33, 1, "2027-02-13T15:00:00Z"),
];
export const id = (comp, md, n) => fx(comp, md, n, "2027-01-01T00:00:00Z").id;
export const PL1 = id("PL", 23, 1); export const PL2 = id("PL", 23, 2); export const PL3 = id("PL", 23, 3);
export const E1 = id("ELC", 31, 1); export const E2 = id("ELC", 31, 2);
export const M1 = id("ELC", 32, 1); export const M2 = id("ELC", 32, 2);

