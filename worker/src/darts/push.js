// 1.12.2 — darts push notifications: "Day N is open" and "Picks lock in 1 hour".
//
// Behind DARTS_PUSH (default absent = OFF). With it off nothing here runs: the
// */2 darts tick is exactly what it was, nothing is queued, APNs is never
// called. With it on, the planner runs on the darts tick (every 10 minutes of
// it, see DARTS_PUSH_EVERY_MS) and queues jobs that the EXISTING queue
// consumer delivers (worker.js deliverAlertJob, kinds "dartsOpen" and
// "dartsLock"), with the same exactly-once machinery as football's 1-hour lock
// alert: RevealSlot claims on an instance per kind and day (dopen:/dlock:),
// one key per player and day. A player in several darts leagues gets ONE of
// each per day, routed to the lowest code (as football's alerts choose).
//
// The app side is 1.12.1's (darts.js dartsNotificationRoute): the tap reads
//   po = { s: "darts", v: 1, k: "open" | "lock", c: <league code>, d: <day> }
// where `d` is the engine's day key (what /darts/league/{code}/day/{d} takes)
// and the copy's "Day N" is its dayNumber (Day 1 … N among days with play).
//
// Lock-screen rule (D2): never a league name, never a mate, never a pick.
import { eventYears, inWindow } from "./config.js";
import { isWalkover } from "./logic.js";
import { eventData, dayLockSpan, dayNumberOf } from "../sports/engine.js";
import { DARTS, dselKey, dleagueKey, dpicksKey } from "./leagues.js";
import { deadlineLabel } from "../alerts.js";

export const DARTS_PUSH_VERSION = 1;
/** The first app that routes a darts tap (1.12.1). Older apps are never sent one. */
export const DARTS_PUSH_MIN_VERSION = "1.12.1";
/** "Picks lock in 1 hour": planned from an hour before the day's first lock. */
export const DARTS_LOCK_LEAD_MS = 60 * 60_000;
/** "Day N is open": no earlier than this before the day's first lock … */
export const DARTS_OPEN_AHEAD_MS = 48 * 60 * 60_000;
/** … and only for this long after the day opened (in a league), so nobody is told late. */
export const DARTS_OPEN_WINDOW_MS = 3 * 60 * 60_000;
/** The planner runs on darts ticks whose minute is a multiple of 10. */
export const DARTS_PUSH_EVERY_MS = 10 * 60_000;
/** KV operations one planning pass may spend (the 2-minute darts tick shares a 1,000-op invocation with the leagues pass's 450). */
export const DARTS_PUSH_KV_BUDGET = 300;

export const dartsPushOn = (env) => ["on", "true", "1"].includes(String(env?.DARTS_PUSH ?? "").trim().toLowerCase());
export const dartsPushTickDue = (nowMs) => Math.floor(nowMs / 60_000) % (DARTS_PUSH_EVERY_MS / 60_000) === 0;

export const dartsOpenInstance = (ev, year, day) => `dopen:${ev}:${year}:${day}`;
export const dartsLockInstance = (ev, year, day) => `dlock:${ev}:${year}:${day}`;
export const dartsOpenKey = (uid, ev, year, day) => `do:${uid}:${ev}:${year}:${day}`;
export const dartsLockKey = (uid, ev, year, day) => `dl:${uid}:${ev}:${year}:${day}`;
export const dartsOpenCollapseId = (ev, year, day) => `po-do-${ev}-${year}-${day}`.slice(0, 64);
export const dartsLockCollapseId = (ev, year, day) => `po-dl-${ev}-${year}-${day}`.slice(0, 64);

const clockTime = (ms) => new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/London",
}).format(new Date(ms));

const route = (k, code, day) => ({ s: "darts", v: DARTS_PUSH_VERSION, k, c: String(code), d: Number(day) });

/** "Day 3 is open". `n` is the day's number (Day 1 … N); `day` the engine's day key. */
export function dartsOpenPayload({ day, n, lockMs, code }) {
  if (!code) throw new Error("dartsOpenPayload requires an explicit league code");
  return {
    aps: { alert: { title: `Day ${n} is open`, body: `Darts Oracle: make your picks for the Worlds. Day ${n} locks ${deadlineLabel(lockMs)}.` }, sound: "default" },
    po: route("open", code, day),
  };
}

/** "Picks lock in 1 hour" — only ever sent to a player with a match still unpicked. */
export function dartsLockPayload({ day, n, lockMs, code }) {
  if (!code) throw new Error("dartsLockPayload requires an explicit league code");
  return {
    aps: { alert: { title: "Picks lock in 1 hour", body: `Darts Oracle: Day ${n} starts at ${clockTime(lockMs)} and you haven't picked every match yet.` }, sound: "default" },
    po: route("lock", code, day),
  };
}

const hasDraw = (ms) => (ms || []).some((m) => !isWalkover(m) && m.p1?.name && m.p2?.name);

/**
 * Which days owe which alert at `nowMs`. Pure.
 *   lock  the hour before the day's first lock (and never at or after it)
 *   open  from the later of the previous play day's LAST lock and 48 hours
 *         before this day's first lock, until the lock alert's hour begins
 * A day with no match whose two players are known (no draw yet) owes nothing.
 */
export function dueDays(data, nowMs) {
  const out = [];
  let prevLast = null;
  for (const day of data.days) {
    const span = dayLockSpan(DARTS, data, day);
    if (!span) continue;
    const first = Date.parse(span.first);
    const last = Date.parse(span.last);
    if (hasDraw(data.byDay.get(day)) && Number.isFinite(first)) {
      const n = dayNumberOf(data, day);
      if (nowMs >= first - DARTS_LOCK_LEAD_MS && nowMs < first) out.push({ kind: "lock", day, n, lockMs: first });
      else {
        const openFrom = Math.max(prevLast ?? -Infinity, first - DARTS_OPEN_AHEAD_MS);
        if (nowMs >= openFrom && nowMs < first - DARTS_LOCK_LEAD_MS) out.push({ kind: "open", day, n, lockMs: first, openFrom });
      }
    }
    if (Number.isFinite(last)) prevLast = last;
  }
  return out;
}

function counted(env) {
  const kv = env.KV;
  const c = { ops: 0 };
  const tally = (fn) => (...args) => { c.ops += 1; return fn(...args); };
  return { env: { ...env, KV: { get: tally(kv.get.bind(kv)), put: tally(kv.put.bind(kv)), delete: tally(kv.delete.bind(kv)), list: tally(kv.list.bind(kv)) } }, c };
}

/** The event's darts leagues (codes), from the list's metadata — no reads. */
async function leagueCodes(env, ev, year) {
  const out = [];
  let cursor;
  do {
    const page = await env.KV.list({ prefix: "dleague:", cursor });
    for (const k of page.keys) if (DARTS.metaMatches(k.metadata, ev, year)) out.push(k.name.slice("dleague:".length));
    cursor = page.cursor;
    if (page.list_complete || !cursor) break;
  } while (cursor);
  return out.sort();
}

const getJ = (env, key) => env.KV.get(key, "json");

/**
 * Plan the darts pushes due now and queue them. `deps`:
 *   members(env, league)  football's roster read (member:<CODE>:<uid> rows)
 *   slot(name)            a RevealSlot client ({ call(op, args) })
 *   send(job)             NOTIFY_QUEUE.send
 *   alertOn(push, type)   the football preference reader
 *   atLeast(version, min) version compare
 *   pack(base, list)      packAlertJobs
 */
export async function planDartsPushes(rawEnv, nowMs, deps, { budget = DARTS_PUSH_KV_BUDGET } = {}) {
  const { env, c } = counted(rawEnv);
  const outcome = { open: 0, lock: 0, jobs: 0, ops: 0, skippedLeagues: 0 };
  for (const e of eventYears()) {
    if (!inWindow(e, nowMs)) continue;
    const data = await eventData(DARTS, env, e.key, e.year);
    if (!data.snap) continue;
    const due = dueDays(data, nowMs);
    if (!due.length) continue;
    const all = await leagueCodes(env, e.key, e.year);
    if (!all.length) continue;
    // Rotate the starting league tick by tick, so a budget cut never starves the same tail.
    const start = Math.floor(nowMs / DARTS_PUSH_EVERY_MS) % all.length;
    const codes = [...all.slice(start), ...all.slice(0, start)];
    const byId = new Map((data.snap.matches || []).map((m) => [m.id, m]));
    const picks = new Map();
    const readPicks = async (id) => {
      if (!picks.has(id)) picks.set(id, (await getJ(env, dpicksKey(e.key, e.year, id))) || {});
      return picks.get(id);
    };
    for (const item of due) {
      // Per player: the leagues the day is due in, and (lock) the matches still unpicked.
      const byUid = new Map();
      for (const code of codes) {
        if (c.ops > budget) { outcome.skippedLeagues++; continue; }
        const sel = await getJ(env, dselKey(code, item.day));
        const ids = (sel?.matchIds || []).filter((id) => byId.has(id) && !isWalkover(byId.get(id)) && !(sel.voided || []).includes(id));
        if (!ids.length) continue;                       // no draw in this league yet: nothing is open
        if (item.kind === "open") {
          const opened = Math.max(item.openFrom, Date.parse(sel.publishedAt) || item.openFrom);
          if (nowMs < opened || nowMs >= opened + DARTS_OPEN_WINDOW_MS) continue;
        }
        const league = await getJ(env, dleagueKey(code));
        if (!league) continue;
        for (const m of await deps.members(env, { ...league, code })) {
          if (!byUid.has(m.uid)) byUid.set(m.uid, { codes: new Set(), ids: new Set() });
          const entry = byUid.get(m.uid);
          entry.codes.add(code);
          for (const id of ids) entry.ids.add(id);
        }
      }
      const recipients = [];
      for (const [uid, entry] of [...byUid].sort((a, b) => a[0].localeCompare(b[0]))) {
        const push = await getJ(env, `push:${uid}`);
        if (!push?.token || !deps.atLeast(push.appVersion, DARTS_PUSH_MIN_VERSION)) continue;
        if (!deps.alertOn(push, item.kind === "open" ? "gamesIn" : "lock")) continue;
        const r = { uid, codes: [...entry.codes].sort() };
        if (item.kind === "lock") {
          const unpicked = [];
          for (const id of [...entry.ids].sort()) if (!(await readPicks(id))[uid]) unpicked.push(id);
          if (!unpicked.length) continue;                // everything picked: no alert
          r.m = unpicked;
        }
        recipients.push(r);
      }
      if (!recipients.length) continue;
      const instance = item.kind === "open" ? dartsOpenInstance(e.key, e.year, item.day) : dartsLockInstance(e.key, e.year, item.day);
      const keyOf = (r) => (item.kind === "open" ? dartsOpenKey : dartsLockKey)(r.uid, e.key, e.year, item.day);
      const pending = new Set(await deps.slot(instance).call("pending", { keys: recipients.map(keyOf) }));
      const owed = recipients.filter((r) => pending.has(keyOf(r)));
      if (!owed.length) continue;
      const jobs = deps.pack({ v: 2, kind: item.kind === "open" ? "dartsOpen" : "dartsLock", ev: e.key, year: e.year, day: item.day, n: item.n, lockMs: item.lockMs }, owed);
      for (const job of jobs) await deps.send(job);
      outcome[item.kind] += owed.length;
      outcome.jobs += jobs.length;
    }
  }
  outcome.ops = c.ops;
  return outcome;
}


/** The two queued kinds, for worker.js's ALERT_KINDS (deliverAlertJob). */
export function dartsAlertKinds({ lowestCode }) {
  return {
    dartsOpen: {
      pref: "gamesIn",
      minVersion: DARTS_PUSH_MIN_VERSION,
      enabled: dartsPushOn,
      instance: (job) => dartsOpenInstance(job.ev, job.year, job.day),
      key: (job, r) => dartsOpenKey(r.uid, job.ev, job.year, job.day),
      // Not once the lock alert's hour has begun: that one says it.
      expiresAt: (job) => Number(job.lockMs) - DARTS_LOCK_LEAD_MS,
      expiration: (job, now, expiresAt) => expiresAt,
      collapseId: (job) => dartsOpenCollapseId(job.ev, job.year, job.day),
      payload: (job, r) => dartsOpenPayload({ day: job.day, n: job.n, lockMs: job.lockMs, code: lowestCode(r.codes) }),
    },
    dartsLock: {
      pref: "lock",
      minVersion: DARTS_PUSH_MIN_VERSION,
      enabled: dartsPushOn,
      instance: (job) => dartsLockInstance(job.ev, job.year, job.day),
      key: (job, r) => dartsLockKey(r.uid, job.ev, job.year, job.day),
      expiresAt: (job) => Number(job.lockMs),
      expiration: (job, now, expiresAt) => expiresAt,
      collapseId: (job) => dartsLockCollapseId(job.ev, job.year, job.day),
      emptyReason: "picked",
      // Picks are re-read immediately before APNs: a player who has picked everything since planning gets nothing.
      async payload(job, r, deps) {
        let open = false;
        for (const id of r.m || []) {
          const picks = await deps.readDartsPicks(job.ev, job.year, id);
          if (!picks?.[r.uid]) { open = true; break; }
        }
        return open ? dartsLockPayload({ day: job.day, n: job.n, lockMs: job.lockMs, code: lowestCode(r.codes) }) : null;
      },
    },
  };
}
