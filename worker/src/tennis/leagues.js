// v1.12 tennis leagues: the shared league engine (../sports/engine.js) with the
// tennis DESCRIPTION — slams, the per-day lock, picksForDay / autoPick with show
// courts, the walkover replacement rule, sets out of 3 or 5. Every route sits
// behind TENNIS_ENABLED (the worker only calls in with the flag on).
//
// KV: tleague:, tlink:, tsel:, tday:, tstate:, tcron:, ttrace:, tev:, tpicks:,
// tintent:account:, user:<uid>.tennisLeagues — see the engine's header.
import { SLAMS, currentOrNextSlam } from "./slams.js";
import { dayLock, picksForDay, autoPick, cutOff, applyWalkovers, validatePick, score } from "./logic.js";
import { snapshotKey, locksKey } from "./ingest.js";
import { tennisEnv, leagueMetadata } from "./kvview.js";
import * as engine from "../sports/engine.js";

const allKnown = (ms) => ms.length > 0 && ms.every((m) => m.status === "walkover" || (m.p1?.name && m.p2?.name));
const showCourts = (league) => SLAMS[league.slam].showCourts;

function targetSlam(body, nowMs) {
  if (body.slam != null || body.year != null) {
    const slam = String(body.slam || "");
    const year = Number(body.year);
    return SLAMS[slam]?.mainDraw?.[year] ? { key: slam, year } : null;
  }
  const c = currentOrNextSlam(nowMs);
  return c ? { key: c.slam, year: c.year } : null;
}

export const TENNIS = {
  id: "tennis", p: "t", path: "/tennis", userField: "tennisLeagues",
  view: (env, mode) => tennisEnv(env, mode),
  metadata: (league) => leagueMetadata(league),
  metaMatches: (meta, ev, year) => meta?.slam === ev && Number(meta?.year) === year,
  metaLeague: (meta, ev, year) => ({ slam: ev, year }),
  ev: (league) => ({ key: league.slam, year: league.year }),
  evFields: (e) => ({ slam: e.key, year: e.year }),
  snapshotKey, locksKey,
  groupOf: (m) => String(m.day),
  groupLock: (ms) => dayLock(ms),
  rule: (ms) => picksForDay(ms),
  autoPick: (ms, league) => autoPick(ms, { showCourts: showCourts(league) }),
  cutOff: (ms, lockUtc) => cutOff(ms, { lockUtc }),
  walkovers: (ids, ms, nowMs, { lockUtc, league }) => applyWalkovers(ids, ms, nowMs, { showCourts: showCourts(league), lockUtc }),
  validatePick: (pick, m) => validatePick(pick, m.bestOf),
  pickError: (m) => (m.bestOf === 5 ? "pick 3-0, 3-1 or 3-2 either way" : "pick 2-0 or 2-1 either way"),
  score: (pick, m) => score(pick, m),
  isWalkover: (m) => m.status === "walkover",
  isVoid: (m) => m.status === "walkover" || m.status === "retired",
  known: allKnown,
  target: targetSlam,
  current: (nowMs) => { const c = currentOrNextSlam(nowMs); return c ? { ...c, key: c.slam } : null; },
  currentPublic: ({ key, ...rest }) => rest,
  meCurrentField: "slam", meCanAddField: "canAddTennis",
  defaultName: (t) => `${SLAMS[t.key].name} Oracle`,
  skin: (slam) => SLAMS[slam].skin,
  revealEvent: () => ({ type: "day_revealed", data: {} }),
  msg: {
    noEvent: "no slam is scheduled", onlyAdminAdd: "only the league's admin can add tennis",
    onlyAdminChoose: "only the league's admin can choose the games", locked: "picks are locked for this day",
  },
};

const K = engine.keysFor(TENNIS);
export const tleagueKey = K.league;
export const tlinkKey = K.link;
export const tselKey = K.sel;
export const tdayKey = K.day;
export const tstateKey = K.state;
export const tcronKey = K.cron;
export const ttraceKey = K.trace;
export const teventPrefix = K.events;
export const tpicksKey = K.picks;
export const scrubUid = engine.scrubUid;
export const TICK_KV_BUDGET = engine.TICK_KV_BUDGET;
export const listEvents = (env, code) => engine.listEvents(TENNIS, env, code);
export const leaguesTick = (env, slam, year, nowMs, deps, options) => engine.leaguesTick(TENNIS, env, slam, year, nowMs, deps, options);
export const tennisLeagueRoute = (env, method, path, url, body, deps, nowMs = Date.now()) => engine.leagueRoute(TENNIS, env, method, path, url, body, deps, nowMs);
/** The tennis pass of POST /account/delete: { response } on failure, else { tennis }. */
export async function tennisAccountDelete(env, body, deps, nowMs = Date.now()) {
  const r = await engine.accountDelete(TENNIS, env, body, deps, nowMs);
  return r.response ? r : { tennis: r.result };
}
