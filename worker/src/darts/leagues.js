// v1.12 darts leagues: the shared league engine (../sports/engine.js) with the
// darts DESCRIPTION — the Worlds, per-session locks and reveals, every match of
// a day open for picks as soon as its draw is known (the admin may untick and
// re-tick until the cut-off, then the selection stands), sets-to-win by round,
// and walkovers void (never replaced). Every route sits behind DARTS_ENABLED.
//
// KV: dleague:, dlink:, dsel:, dday:, dcron:, dtrace:, dev:, dpicks:,
// dintent:account:, user:<uid>.dartsLeagues — see the engine's header.
import * as engine from "../sports/engine.js";
import { sportEnv, SPORT_VIEWS } from "../tennis/kvview.js";
import { DARTS_EVENTS, DARTS_SKIN, NEED_SETS, ROUND_LABELS, currentOrNextEvent } from "./config.js";
import { dsnapKey, dlocksKey, eventYear } from "./ingest.js";
import { enrichDay as statsEnrichDay } from "./stats.js";
import { LEGACY_PER_DAY, validatePick, pickError, score, dayRule, autoPick, cutOff, known, sessionLock, isWalkover } from "./logic.js";
import { SLAMS } from "../tennis/slams.js";

function target(body, nowMs) {
  if (body.event != null || body.year != null) {
    const e = eventYear(String(body.event || ""), Number(body.year));
    return e ? { key: e.key, year: e.year } : null;
  }
  const c = currentOrNextEvent(nowMs);
  return c ? { key: c.key, year: c.year } : null;
}

/** No league settings any more: a perDay from builds 61–63 is accepted and ignored. */
function leagueExtras() {
  return { perDay: LEGACY_PER_DAY };
}

const sessionLabel = (name, start) => `${String(name || "").toUpperCase()} · ${start}`;

export const DARTS = {
  id: "darts", p: "d", path: "/darts", userField: "dartsLeagues",
  view: (env, mode) => sportEnv(env, SPORT_VIEWS.darts, mode),
  metadata: (league) => SPORT_VIEWS.darts.metadata(league),
  metaMatches: (meta, ev, year) => meta?.event === ev && Number(meta?.year) === year,
  metaLeague: (meta, ev, year) => ({ event: ev, year }),
  ev: (league) => ({ key: league.event, year: league.year }),
  evFields: (e) => ({ event: e.key, year: e.year }),
  snapshotKey: dsnapKey, locksKey: dlocksKey,
  groupOf: (m) => m.session,
  groupLock: (ms) => sessionLock(ms),
  rule: (ms) => dayRule(ms),
  autoPick: (ms) => autoPick(ms),
  adminTrim: true,    // an all-matches day (open as soon as its draw is known) the admin may change until the cut-off
  cutOff: (ms, lockUtc) => cutOff(ms, lockUtc),
  walkovers: null, // a walkover or withdrawal is void, never replaced
  autoPartial: true, // an all-matches day publishes each match once both its players are known
  validatePick, pickError, score,
  isWalkover, isVoid: isWalkover,
  known,
  target,
  current: (nowMs) => currentOrNextEvent(nowMs),
  currentPublic: (c) => ({ event: c.key, year: c.year, name: c.name, app: c.app, first: c.first, last: c.last, phase: c.phase }),
  meCurrentField: "event", meCanAddField: "canAddDarts",
  // Head to head and the Oracle forecast on the day view (read-only; hidden in the app when absent).
  enrichDay: (env, league, body) => { const { key, year } = DARTS.ev(league); return statsEnrichDay(env, key, year, body); },
  defaultName: () => "Darts Oracle",
  skin: () => ({ ...DARTS_SKIN }),
  leagueExtras,
  publicExtras: () => ({ perDay: LEGACY_PER_DAY }),   // builds 61–63 show "N a day"
  perMatchLock: true,
  provisional: true,
  whoPicked: true,    // before a lock, the day view names who has picked (never what)  // results count provisionally at once; a day re-settles when one is revised
  daySummary: (groups, nowMs) => ({
    // 1.12.2 · A1: how many of the day's matches have both players known ("Draw not out" at 0). Additive.
    drawn: groups.reduce((n, g) => n + g.ms.filter((m) => m.p1?.name && m.p2?.name).length, 0),
    sessions: groups.map((g) => ({
      session: g.group, name: g.ms[0]?.sessionName ?? null, start: g.ms[0]?.sessionStart ?? null,
      label: sessionLabel(g.ms[0]?.sessionName, g.ms[0]?.sessionStart), lockUtc: g.lockUtc, locked: nowMs >= Date.parse(g.lockUtc),
    })),
  }),
  revealEvent: (d, g) => ({ type: "session_revealed", data: { session: g.group } }),
  msg: {
    noEvent: "the Worlds isn't scheduled", onlyAdminAdd: "only the league's admin can add darts",
    onlyAdminChoose: "only the league's admin can choose the matches", locked: "picks are locked for this session",
  },
};

const K = engine.keysFor(DARTS);
export const dleagueKey = K.league;
export const dlinkKey = K.link;
export const dselKey = K.sel;
export const ddayKey = K.day;
export const dcronKey = K.cron;
export const dtraceKey = K.trace;
export const deventPrefix = K.events;
export const dpicksKey = K.picks;
export const listDartsEvents = (env, code) => engine.listEvents(DARTS, env, code);
export const dartsLeaguesTick = (env, ev, year, nowMs, deps, options) => engine.leaguesTick(DARTS, env, ev, year, nowMs, deps, options);
export async function dartsAccountDelete(env, body, deps, nowMs = Date.now()) {
  const r = await engine.accountDelete(DARTS, env, body, deps, nowMs);
  return r.response ? r : { darts: r.result };
}

/** GET /darts/event — the Worlds as the app shows it: dates, phase, sets per round, skin, credit. */
function eventInfo(nowMs) {
  const c = currentOrNextEvent(nowMs);
  return {
    event: c ? DARTS.currentPublic(c) : { event: "worlds", year: null, name: DARTS_EVENTS.worlds.name, app: DARTS_EVENTS.worlds.app, phase: "coming_soon" },
    rounds: Object.entries(NEED_SETS).map(([r, need]) => ({ round: Number(r), label: ROUND_LABELS[r], needSets: need, bestOf: 2 * need - 1 })),
    skin: { ...DARTS_SKIN },
    credit: { text: "Draw & results: Wikipedia (CC BY-SA)", url: "https://www.wikipedia.org" },
  };
}

/** The darts routes: the league engine's, plus /darts/event. Null when the path is not one of them. */
export async function dartsRoute(env, method, path, url, body, deps, nowMs = Date.now()) {
  if (method === "GET" && path === "/darts/event") return deps.json(eventInfo(nowMs), 200, env);
  return engine.leagueRoute(DARTS, env, method, path, url, body, deps, nowMs);
}

/** TENNIS_HOME = "soon": Home lists a Tennis placeholder (1.12; no tennis gameplay, TENNIS_ENABLED stays off). */
export const tennisHomeOn = (env) => String(env.TENNIS_HOME ?? "").toLowerCase() === "soon";

/**
 * The placeholder Tennis card: Oz 2027 in its colours, until its last day. Public
 * names only ("Tennis Oracle", "Oz"): never the event's own name or its organiser.
 */
export function tennisHomeCard(env, nowMs) {
  if (!tennisHomeOn(env)) return null;
  const d = SLAMS.ao.mainDraw[2027];
  if (new Date(nowMs).toISOString().slice(0, 10) > d.end) return null;
  return { id: "tennis", name: "Tennis", emoji: "🎾", title: "Tennis Oracle",
    event: { event: "oz", year: 2027, name: "Oz", app: "Tennis Oracle", first: d.start, last: d.end, phase: "soon" }, skin: { ...SLAMS.ao.skin } };
}

/**
 * GET /sports — the Home tab's cards. Football always; darts with DARTS_ENABLED;
 * tennis only with TENNIS_ENABLED and TENNIS_VISIBLE (hidden in 1.12). New sports
 * appear here without an app change.
 */
export function sportsList(env, nowMs, { darts, tennis }) {
  const sports = [{ id: "football", name: "Football", emoji: "⚽", skin: { header: "#420A42", underline: "#14E77C" } }];
  if (darts) {
    const c = currentOrNextEvent(nowMs);
    sports.push({ id: "darts", name: "Darts", emoji: "🎯", title: DARTS_EVENTS.worlds.app, event: c ? DARTS.currentPublic(c) : null, skin: { ...DARTS_SKIN } });
  }
  if (tennis && ["on", "true", "1"].includes(String(env.TENNIS_VISIBLE ?? "").toLowerCase())) sports.push({ id: "tennis", name: "Tennis", emoji: "🎾" });
  else { const t = tennisHomeCard(env, nowMs); if (t) sports.push(t); }
  return { sports };
}
