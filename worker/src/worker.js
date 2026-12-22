import {
  appendSlateVersion,
  applySlates,
  buildFixtureIcs,
  buildReveals,
  buildRoundReveal,
  buildSlateSnapshot,
  canAdvanceSlate,
  computeCabinet,
  computePodium,
  computeRoundTable,
  computePodiumTotals,
  computeTable,
  computeTableWithMovement,
  withSharedRank,
  fixturesByMatchweek,
  fixturesNeedingNotification,
  isDraftSlate,
  isEmptyDelta,
  isPublishedSlate,
  isVoided,
  matchLocked,
  makeCode,
  makeRecovery,
  makeLegacyRecovery,
  DEFAULT_NICK,
  normNick,
  normaliseJoinNick,
  normRecovery,
  normaliseResult,
  normaliseSlate,
  parsePickParam,
  preloadSelection,
  randomSelection,
  reconcileSlate,
  refreshSnapshot,
  earliestUnplayedPeriod,
  fixtureLockMs,
  pickValid,
  scorePick,
  roundComplete,
  roundStatus,
  roundWinners,
  slateDelta,
  slateFixtures,
  slateIsLocked,
  slateKey,
  slateLockAt,
  slateStatus,
  slateVersion,
  slateVersions,
  validFootballScore,
  validateSlate,
} from "./logic.js";
import { apnsConfigured, sendPush } from "./apns.js";
import { mergeWeather, withoutWeather, weatherConfigured, weatherKey, weatherPass, isDailyPassTick } from "./weather.js";
import { NotifyLedger, utcDay } from "./notify/ledger.js";
import { LeagueRegistrar } from "./league_registrar.js";
import { PrefsStore, applyPrefs, withAlerts } from "./prefs_store.js";
import { invitePreview } from "./invite_preview.js";
import { PickStore } from "./pick_store.js";
import { cabinetTable, pickedByFor, slotRoundsFor } from "./slice_d.js";
import {
  RevealSlot, PLAN_AHEAD_MS, REVEAL_EXPIRY_MS, RESULTS_EXPIRY_MS,
  slotName, dayName, revealKey, resultsAlertKey, revealCollapseId, resultsCollapseId,
  revealPayload, resultsPayload, packAlertJobs,
  ukDate, previousUkDate, resultsDeadlineMs,
} from "./reveal.js";
import {
  dueFixtures, planWindow, slateFixtureKey, slateFixturePrefix,
} from "./notify/planner.js";
import { deliverJob } from "./notify/consumer.js";
import {
  verify as verifySlateIndex, repair as repairSlateIndex,
  cleanupOrphans as cleanupOrphanSlates, CleanupRefused,
} from "./notify/backfill.js";
import { RETRY_DELAY_S as NOTIFY_RETRY_DELAY_S } from "./notify/ledger.js";
import { autoSettleResults, feedForCompetition } from "./results_feed.js";
import {
  COMPETITIONS,
  COMPETITION_CODES,
  DEFAULT_COMPETITION,
  FIXTURE_MODES,
  MAX_FIXTURE_COUNT,
  MIN_FIXTURE_COUNT,
  comparePeriods,
  competitionOfFixture,
  orderedPeriods,
  weekNumberOf,
  defaultScopeFor,
  effectiveFixtureCount,
  isCompetition,
  isMixedLeague,
  isSetAndForget,
  leagueCompetition,
  leagueCompetitions,
  leagueFixturePlan,
  leagueWeeklyRule,
  normaliseCompetition,
  periodKeyForLeague,
  periodKeyOf,
  periodOpensAt,
  poolByPeriod,
  resultsKey,
  scopeCompetitions,
  validateWeeklyRule,
  windowKeyFor,
  windowLabel,
  isWindowKey,
} from "./competitions.js";
import { readMigration, readResults, resultsWriteKey, rollback, runStage } from "./migration.js";
import {
  ADMIN_HORIZON_MS, ADMIN_REMINDER_LEAD_MS, AUTO_PICK_LEAD_MS, REGISTRY_KEY, SLOT_NAME_MAX,
  annotateFixtures, assignSlots, cutoffFromEnv, emptyRegistry, isRemovedStatus, isSlotKey, kickoffOf as slotKickoffOf,
  normaliseRegistry, slotLabel, slotLeagueView, slotOpensAt, validateCutoff, withoutStalePicks,
  chooseHeir, summariseSlots, completionFingerprint, unplayableFixtures, evaluateCutoff,
  weekOfSlot, compatPeriodsOf, withoutSlotFields,
} from "./rounds.js";
import {
  ALERT_TYPES, LOCK_ALERT_LEAD_MS, ROUND_COMPLETE_DELAY_S, ROUND_COMPLETE_EXPIRY_MS,
  adminReminderMessage, alertOn, alertTransitions, effectiveAlerts, lockAlertPayload, lockCollapseId,
  lockInstance, lockKey, migrateAlerts, isV110Client, isV110Version, validAppVersion, compareVersions, normaliseAlerts, switchOnEventKey, switchOffEventKey, SWITCH_EVENTS_NOTE, readAlertsBody, roundCollapseId,
  roundCompletePayload, roundInstance, roundKey,
} from "./alerts.js";
import { teamCode } from "./team_codes.js";
import { RESTORE_GUARD_NAME, restoreIpKey } from "./restore_guard.js";
import { nextSnapshot, picksnapKey, seasonPicks, usableSnapshot } from "./season_snapshot.js";
// v1.12 tennis. Reached only with TENNIS_ENABLED on; off, nothing below calls in.
import { TENNIS_CRON, tennisEnabled, tennisTick, tennisRead } from "./tennis/ingest.js";
import { tennisLeagueRoute, leaguesTick, tleagueKey, tennisAccountDelete } from "./tennis/leagues.js";
import { tennisEnv, sportEnv, SPORT_VIEWS } from "./tennis/kvview.js";
// v1.12 darts. Reached only with DARTS_ENABLED on; off, nothing below calls in.
import { DARTS_CRON, dartsEnabled, dartsTick } from "./darts/ingest.js";
import { dartsPushOn, dartsPushTickDue, planDartsPushes, dartsAlertKinds } from "./darts/push.js";
import { statsTick as dartsStatsTick } from "./darts/stats.js";
import { dartsRoute, dartsLeaguesTick, dartsAccountDelete, dleagueKey, dpicksKey, sportsList, tennisHomeOn } from "./darts/leagues.js";
import { dartsAdminRoute } from "./darts/admin.js";


// Fixtures, results and intel are cached per competition. Everything that used
// to be a single module-level slot is now keyed by competition code, which is
// what stops a Championship refresh from evicting the Premier League's cache.
const fixtureCaches = new Map();
const CACHE_MS = 60_000;

const cacheFor = (competition) => {
  const code = normaliseCompetition(competition);
  if (!fixtureCaches.has(code)) {
    fixtureCaches.set(code, { list: null, at: 0, intel: { teams: {}, modelVersion: null } });
  }
  return fixtureCaches.get(code);
};

const clearFixtureCache = (competition) => {
  if (competition) cacheFor(competition).list = null;
  else for (const cache of fixtureCaches.values()) cache.list = null;
};

// ---------------------------------------------------------------------------
// v1.10 round slots — the registry and the switch
//
// Slots are ON only when ROUND_SLOTS_FROM is set AND the cron has validated
// that cutoff against the whole feed (between rounds, between legacy windows).
// Unset it and every fixture falls back to its legacy window: the registry is
// left on disk, unread, so turning slots back on restores the same slot ids.
// ---------------------------------------------------------------------------

/** Display names an operator set, from the last registry read. */
let roundNames = {};

/** The effective cutoff, or null when slots are off. */
function slotsCutoff(env, registry) {
  const ms = cutoffFromEnv(env);
  const record = registry?.cutoff;
  if (ms == null || !record) return null;                 // unset: off (the rollback)
  if (record.locked) return record.ms;                    // locked: never re-judged
  return record.ms === ms && record.ok === true ? ms : null;
}

async function annotateRounds(env, code, list, nowMs) {
  let stored = cutoffFromEnv(env) != null ? await kvGet(env, REGISTRY_KEY) : null;
  // v1.10: until the cutoff locks, a changed feed re-judges it HERE, against
  // every competition's schedule — not on the next cron tick — so a correction
  // that would split a round or a legacy week turns slots off at once.
  if (cutoffFromEnv(env) != null && !stored?.cutoff?.locked) stored = await revalidateCutoff(env, code, list, stored, nowMs);
  const cutoff = slotsCutoff(env, stored);
  const registry = cutoff == null ? emptyRegistry() : normaliseRegistry(stored);
  if (cutoff != null) roundNames = registry.names || {};
  const { annotations } = assignSlots(list, registry, { cutoffMs: cutoff, nowMs });
  return annotateFixtures(list, annotations, registry.names);
}

/** Re-judge the cutoff against every configured competition's raw schedule. */
async function revalidateCutoff(env, code, list, stored, nowMs) {
  const cutoff = cutoffFromEnv(env);
  const lists = [];
  let fetched = false;
  for (const other of COMPETITION_CODES) {
    if (!competitionConfigured(env, other)) continue;
    if (other === normaliseCompetition(code)) { lists.push(list); continue; }
    if (!cacheFor(other).raw) {
      fetched = true;
      try { await fixtures(env, other); } catch { /* judged on what is known */ }
    }
    lists.push(cacheFor(other).raw || []);
  }
  // A sibling fetched just now has already judged (and stored) the same feed.
  if (fetched) stored = await kvGet(env, REGISTRY_KEY);
  const registry = normaliseRegistry(stored);
  const before = registry.cutoff || null;
  const record = evaluateCutoff(before, cutoff, lists.flat(), nowMs);
  if (record === before) return stored;
  const next = { ...registry, cutoff: record };
  await kvPut(env, REGISTRY_KEY, next);
  // Another competition's cached annotations were made under the old verdict.
  if (!before || before.ok !== record.ok || before.locked !== record.locked) {
    for (const other of COMPETITION_CODES) if (other !== normaliseCompetition(code)) cacheFor(other).list = null;
  }
  return next;
}

/**
 * The cron's half: validate the cutoff once per value, then freeze rounds as
 * they come inside the admin horizon and record status removals. The only
 * writer of the registry besides the operator's slot names.
 */
export async function syncRoundRegistry(env, nowMs = Date.now()) {
  const cutoff = cutoffFromEnv(env);
  if (cutoff == null) return { enabled: false, reason: "ROUND_SLOTS_FROM unset" };
  const registry = normaliseRegistry(await kvGet(env, REGISTRY_KEY));
  // The cached feed (≤ 60 s old) — the same reads the loop already makes.
  const all = await allFixtures(env);
  // Every run, until it locks: revalidate (a schedule correction since the
  // last look), and lock it once its instant has passed while valid.
  const record = evaluateCutoff(registry.cutoff || null, cutoff, all, nowMs);
  const dirty = record !== registry.cutoff;
  registry.cutoff = record;
  if (!slotsCutoff(env, registry)) {
    if (dirty) { await kvPut(env, REGISTRY_KEY, registry); clearFixtureCache(); }
    return { enabled: false, reason: record.reason || "cutoff not valid", cutoff: record };
  }
  const effective = record.ms;
  const result = assignSlots(all, registry, { cutoffMs: effective, nowMs });
  if (result.changed || dirty) {
    await kvPut(env, REGISTRY_KEY, { ...result.registry, cutoff: registry.cutoff });
    clearFixtureCache();
  }
  return { enabled: true, changed: result.changed || dirty };
}

const CORS_ALLOWLIST = ["https://abigwood.github.io", "premoracle://localhost", "capacitor://localhost"];

const allowedOrigin = (env, request) => {
  const origin = request?.headers.get("origin");
  if (!origin) return null;
  const allowlist = [...CORS_ALLOWLIST, env.ALLOWED_ORIGIN].filter(Boolean);
  return allowlist.includes(origin) ? origin : null;
};

const cors = (env) => ({
  "access-control-allow-origin": env.ALLOWED_ORIGIN || "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
});

const applyCors = (response, env, request) => {
  const origin = allowedOrigin(env, request);
  if (origin) {
    response.headers.set("access-control-allow-origin", origin);
    response.headers.set("vary", "origin");
  }
  return response;
};
const json = (body, status, env, extraHeaders = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors(env), ...extraHeaders } });

/**
 * A revision for a fixture list: it changes when anything a client would draw
 * changes, and not otherwise. Clients put it in the URL, so a changed feed
 * busts every cache at once while an unchanged one stays a hit.
 */
function fixtureRevision(list) {
  let hash = 2166136261;
  const bite = (text) => {
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
  };
  bite(String(list.length));
  for (const match of list) {
    bite(String(match.id));
    bite(String(match.status || ""));
    bite(String(match.startAt || ""));
    bite(String(match.result ? match.result.join("-") : ""));
    // A new forecast is a changed answer, so it moves the ETag too.
    if (match.weather) bite(`${match.weather.temp}${match.weather.icon}${match.weather.at}`);
  }
  return (hash >>> 0).toString(36);
}
const appleAppSiteAssociation = () =>
  new Response(JSON.stringify({
    applinks: {
      apps: [],
      details: [{
        appID: "Y98F87NK7D.com.abigwood.premoracle",
        paths: ["/prem-oracle/*", "/prem-oracle/"],
      }],
    },
  }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=3600",
    },
  });
const kvGet = (env, key) => env.KV.get(key, "json");
const kvPut = (env, key, value) => env.KV.put(key, JSON.stringify(value));
const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));
const leagueMemberPrefix = (code) => `member:${code}:`;
const leagueMemberKey = (code, uid) => `${leagueMemberPrefix(code)}${uid}`;
const CUSTOM_MIX_INDEX = "index:custom_mix";

/**
 * The published-slate reverse index: slatefx:<fixtureId>:<leagueCode>.
 *
 * One key per (fixture, league) pair, written only by the league that owns the
 * slate — so concurrent publishes touch disjoint keys and cannot lose each
 * other's updates. Discovery reads the league code out of the KEY NAME, so
 * finding "who published this fixture" costs a list and no value reads at all.
 *
 * It is a DISCOVERY HINT and never an authority: the consumer re-reads the real
 * slate before sending, so a stale entry costs a wasted job, never a wrong send.
 */
async function syncSlateFixtureIndex(env, code, { added = [], removed = [], period }) {
  if (!env.KV) return;
  const value = JSON.stringify({ period: String(period) });
  await Promise.all([
    // The period goes in the METADATA as well as the value. KV.list returns
    // metadata, so the planner learns which period each league published this
    // fixture in without a value read per league — which is the difference
    // between "per league = 0 reads" being true and being a wish.
    ...added.map((id) => env.KV.put(slateFixtureKey(String(id), code), value,
      { metadata: { period: String(period) } })),
    ...removed.map((id) => env.KV.delete(slateFixtureKey(String(id), code))),
  ]);
}

/**
 * Every league whose published slate lists this fixture, with the period it
 * published in — from ONE list, reading key names and metadata only.
 *
 * A key without metadata predates the metadata-carrying writes and is skipped
 * rather than chased with a value read: the backfill's verify pass reports
 * those, and the ship gate refuses to open while any remain.
 */
async function leaguesForFixture(env, fixtureId) {
  if (!env.KV?.list) return [];
  const prefix = slateFixturePrefix(String(fixtureId));
  const found = [];
  let cursor;
  for (;;) {
    const page = await env.KV.list({ prefix, cursor });
    for (const key of page.keys) {
      const period = key.metadata?.period;
      if (period == null) continue;
      found.push({ code: key.name.slice(prefix.length), period: String(period) });
    }
    if (page.list_complete) break;
    cursor = page.cursor;
  }
  return found.sort((a, b) => a.code.localeCompare(b.code));
}

// A league reads its slates when it publishes one every week (v1.5: any league
// with a stored weekly rule), when it is running Custom Mix, or when it ever
// has — turning the toggle off must never silently rewrite the history of weeks
// that were genuinely played on a curated slate.
//
// A legacy record has none of the three until its first slate is published, so
// it keeps exactly the v1.4 read profile until the weekly loop gives it one.
const slateAware = (league) =>
  !!league?.weeklyRule || league?.customMix === true || league?.hadSlates === true;

// Every PUBLISHED slate for a league. Drafts share the key space but are the
// host's working copy and must never reach a scoring path — this is the one
// choke point that keeps them out, so no caller has to remember.
async function readSlates(env, code, periods = null) {
  if (periods) {
    const rows = await Promise.all(periods.map(async (period) =>
      [String(period), await kvGet(env, slateKey(code, period))]));
    return Object.fromEntries(rows.filter(([, slate]) => isPublishedSlate(slate)));
  }
  if (!env.KV.list) return {};
  const prefix = `custom_slate:${code}:`;
  const slates = {};
  let cursor;
  for (;;) {
    const page = await env.KV.list({ prefix, cursor });
    const rows = await Promise.all(page.keys.map(async (key) =>
      // The suffix is the period: a matchweek number for a single-competition
      // league, a window key like w2026-08-11 for a mixed one. Kept as a string
      // either way, because parsing it as a number would silently drop windows.
      [key.name.slice(prefix.length), await kvGet(env, key.name)]));
    for (const [period, slate] of rows) {
      if (period && isPublishedSlate(slate)) slates[period] = slate;
    }
    if (page.list_complete) break;
    cursor = page.cursor;
  }
  return slates;
}

/** The published slate for one period, or null — drafts never qualify. */
async function readPublishedSlate(env, code, period) {
  const slate = await kvGet(env, slateKey(code, period));
  return isPublishedSlate(slate) ? slate : null;
}

async function updateCustomMixIndex(env, code, member) {
  const current = (await kvGet(env, CUSTOM_MIX_INDEX)) || [];
  const next = member ? [...new Set([...current, code])] : current.filter((entry) => entry !== code);
  if (next.length === current.length && next.every((entry, i) => entry === current[i])) return;
  await kvPut(env, CUSTOM_MIX_INDEX, next);
}

// Sends one alert to a specific set of members. Everything league-scoped rides
// the existing APNs path and the existing push:<uid> token records.
async function pushToUids(env, uids, message, route = null, type = null, only = null) {
  if (!apnsConfigured(env) || !uids?.length) return 0;
  // A plain string is the body on its own; an object carries a title too, which
  // is what lets an amendment announce itself as "Line-up updated" rather than
  // arriving as another anonymous line of text.
  const alert = typeof message === "string" ? message : { title: message.title, body: message.body };
  // A league code rides privately in `po` so the tap opens that league's My
  // Picks; it is never rendered. No `f`: builds up to 35 read it as no route
  // and open My Picks as they always have.
  const payload = { aps: { alert, sound: "default" }, ...(route ? { po: route } : {}) };
  let sent = 0;
  await Promise.all([...new Set(uids)].map(async (uid) => {
    const record = await kvGet(env, `push:${uid}`);
    if (!record?.token) return;
    // v1.10: a typed alert honours that type's preference (all default ON).
    if (type && !alertOn(record, type)) return;
    if (only && !only(record)) return;
    try {
      const response = await sendPush(record.token, payload, env);
      if (response.status === 410) await dropPushToken(env, uid, record.token);
      else sent++;
    } catch { /* transient APNs failure; retried on the next cron tick */ }
  }));
  return sent;
}


export function mergeResultOverlay(match, overlay) {
  if (!overlay) return match;
  const officialResult = normaliseResult(match);
  const merged = { ...match, ...overlay };
  const overlayResult = normaliseResult(merged);
  if ((officialResult || isVoided(match)) && !overlayResult && !isVoided(merged)) return match;
  return merged;
}

// The URL a competition's fixture feed lives at. Only the Premier League has a
// guaranteed one; a competition whose feed is not configured simply has no
// fixtures rather than breaking the request.
const fixturesUrlFor = (env, competition) => env[COMPETITIONS[normaliseCompetition(competition)].fixturesEnv] || null;

export const competitionConfigured = (env, competition) => !!fixturesUrlFor(env, competition);

async function fixtures(env, competition = DEFAULT_COMPETITION, fresh = false) {
  const code = normaliseCompetition(competition);
  const cache = cacheFor(code);
  const now = Date.now();
  if (!fresh && cache.list && now - cache.at < CACHE_MS) return cache.list;
  const url = fixturesUrlFor(env, code);
  if (!url) return [];
  const response = await fetch(`${url}${fresh ? `?t=${now}` : ""}`, { cf: { cacheTtl: fresh ? 0 : 60 } });
  if (!response.ok) throw new Error(`fixture fetch ${response.status}`);
  const body = await response.json();
  const resultStore = await currentResults(env, code);
  // v1.9 §B: stored WeatherKit forecasts ride on the fixture objects the client
  // already fetches. One read of weather:<COMP> per cache refresh — the same
  // cadence as the results read above, never per request and never per user —
  // and none at all while the feature's secrets are absent.
  const weatherStore = weatherConfigured(env) ? await kvGet(env, weatherKey(code)) : null;
  const merged = mergeWeather(
    (body.fixtures || []).map((match) => mergeResultOverlay(match, resultStore[match.id])),
    weatherStore,
  );
  // v1.10: every fixture carries its round reference; a round in the slot era
  // also carries its slot. One registry read per cache refresh, like results.
  cache.raw = merged;
  cache.list = await annotateRounds(env, code, merged, now);
  cache.intel = {
    teams: body.teams && typeof body.teams === "object" ? body.teams : {},
    modelVersion: body.modelVersion || null,
  };
  cache.at = now;
  return cache.list;
}

/** The effective results map for a competition at the current migration stage. */
async function currentResults(env, competition) {
  const { stage } = await readMigration(env);
  return readResults(env, normaliseCompetition(competition), stage);
}

/** Every configured competition's fixtures, for the id-addressed endpoints. */
async function allFixtures(env, fresh = false) {
  const lists = await Promise.all(COMPETITION_CODES
    .filter((code) => competitionConfigured(env, code))
    .map((code) => fixtures(env, code, fresh)));
  return lists.flat();
}

/**
 * Every fixture a league can draw on, across all its competitions. A
 * single-competition league gets exactly what it always got.
 */
async function leagueFixtures(env, league, fresh = false) {
  const competitions = leagueCompetitions(league).filter((code) => competitionConfigured(env, code));
  const lists = await Promise.all(competitions.map((code) => fixtures(env, code, fresh)));
  // v1.10: a mixed league sees its round slots' rules — a game taken out of a
  // slot is void there, and a rescheduled one needs a pick made after that.
  // A single-competition league sees the feed exactly as before.
  return competitions.length > 1 ? lists.flat().map(slotLeagueView) : lists.flat();
}

/**
 * Results for a league, unioned across its competitions. Each competition's
 * results come from its own key; a fixture id names which one covers it, so
 * there is never any ambiguity in the union.
 */
async function leagueResults(env, league) {
  const competitions = leagueCompetitions(league);
  const maps = await Promise.all(competitions.map((code) => currentResults(env, code)));
  return Object.assign({}, ...maps);
}

/** The period a fixture falls in for this league: matchweek, or window key. */
const leaguePeriodOf = (league) => {
  const mixed = isMixedLeague(league);
  return (fixture) => periodKeyOf(fixture, mixed);
};

/**
 * Locates one fixture by id. The id names its own competition, so this is a
 * single-feed lookup rather than a scan, and an id we do not own resolves to
 * nothing at all.
 */
async function findFixture(env, fixtureId) {
  const competition = competitionOfFixture(fixtureId);
  if (!competition) return { competition: null, match: null };
  const list = await fixtures(env, competition);
  return { competition, match: list.find((item) => String(item.id) === String(fixtureId)) || null };
}

async function getFixtures(env, request) {
  const url = new URL(request.url);
  const requested = url.searchParams.get("competition");
  if (requested && !isCompetition(requested)) return json({ error: "unknown competition" }, 400, env);
  const competition = normaliseCompetition(requested);
  const fresh = url.searchParams.get("refresh") === "1";
  // v1.9: forecasts only to a client that shows Apple's attribution (?wx=1).
  const attributes = url.searchParams.get("wx") === "1";
  const cached = await fixtures(env, competition, fresh);
  // v1.10 B7/Option B: a 1.9 app (no appVersion) gets the fixtures it always
  // got — no round-slot fields, which it cannot read.
  const legacyClient = !isV110Version(url.searchParams.get("appVersion"));
  const shaped = legacyClient ? cached.map(withoutSlotFields) : cached;
  const list = attributes ? shaped : withoutWeather(shaped);
  const cache = cacheFor(competition);
  const revision = fixtureRevision(list);
  // 467KB was re-downloaded on every launch and every three-minute tick,
  // because the client cache-busted the URL and the response carried no
  // caching policy at all. Five minutes of freshness with a day of
  // stale-while-revalidate makes a launch a cache hit; the revision in the URL
  // is what lands a changed feed promptly rather than waiting out max-age.
  const headers = fresh
    ? { "cache-control": "no-store" }
    : { "cache-control": "public, max-age=300, stale-while-revalidate=86400", etag: `W/"${revision}"` };
  return json({
    ok: true,
    competition,
    competitionName: COMPETITIONS[competition].name,
    revision,
    fixtures: list,
    teams: cache.intel.teams,
    modelVersion: cache.intel.modelVersion,
    settlement: "manual",
  }, 200, env, headers);
}

// GET /ics/<matchId>[?pick=2-1] — one fixture as a calendar event.
//
// The native app can't do a browser-style .ics download inside WKWebView, so it
// links here instead; iOS opens the URL itself and offers "Add to Calendar" off
// the back of the text/calendar content type. Deliberately not an attachment —
// a Content-Disposition download would give the user a file to manage rather
// than the add-event sheet.
async function fixtureIcs(env, url, path) {
  const matchId = decodeURIComponent(path.slice("/ics/".length));
  if (!matchId) return json({ error: "not found" }, 404, env);
  const { match } = await findFixture(env, matchId);
  if (!match) return json({ error: "not found" }, 404, env);
  const body = buildFixtureIcs(match, parsePickParam(url.searchParams.get("pick")));
  if (!body) return json({ error: "fixture has no start time" }, 409, env);
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}

async function uniqueRecovery(env) {
  for (let i = 0; i < 10; i++) {
    const code = makeRecovery(randomBytes);
    if (!(await kvGet(env, `recovery:${code}`))) return code;
  }
  throw new Error("could not allocate recovery code");
}

/** Thrown by a read that cannot verify membership visibility because the atomic
 *  authority is unavailable. The router maps it to a retryable 503 so a
 *  provisional or released row is never served from a stale fallback (Slice A/B). */
class RegistrarUnavailableError extends Error {}

// Crash-idempotent account creation. The selected recovery code is PERSISTED in
// the user record BEFORE its recovery lookup is published, so a crash between the
// two repairs the missing lookup for the already-chosen code on retry rather than
// minting a second one — and an unowned mapping is never left, because the user
// record (carrying the code) is always written first. Existing users and codes
// are preserved byte-for-byte.
async function ensureUser(env, uid, nickname) {
  const user = (await kvGet(env, `user:${uid}`)) || { nickname: "", leagues: [] };
  let dirty = false;
  if (nickname) {
    const n = normNick(nickname);
    if (user.nickname !== n) { user.nickname = n; dirty = true; }
  }
  if (!user.recovery) { user.recovery = await uniqueRecovery(env); dirty = true; }
  if (dirty) await kvPut(env, `user:${uid}`, user);      // persist the selection first
  if ((await kvGet(env, `recovery:${user.recovery}`)) !== uid) {
    await kvPut(env, `recovery:${user.recovery}`, uid);  // publish or repair the lookup
  }
  return user;
}

async function members(env, league) {
  const code = String(league.code || "").toUpperCase();
  const found = new Map();
  if (code && env.KV.list) {
    let cursor;
    do {
      const page = await env.KV.list({ prefix: leagueMemberPrefix(code), cursor });
      const rows = await Promise.all(page.keys.map(async (key) => {
        const value = await kvGet(env, key.name);
        const uid = key.name.slice(leagueMemberPrefix(code).length);
        return value ? { uid, ...value } : null;
      }));
      for (const row of rows) {
        if (row?.uid) found.set(row.uid, {
          uid: row.uid,
          nick: row.nick || "Anon",
          since: row.since || row.joinedAt || 0,
        });
      }
      cursor = page.cursor;
      if (page.list_complete) break;
    } while (cursor);
  }
  for (const uid of league.members || []) {
    if (found.has(uid)) continue;
    const user = await kvGet(env, `user:${uid}`);
    found.set(uid, {
      uid,
      nick: league.names?.[uid] || user?.nickname || "Anon",
      since: league.joinedAt?.[uid] || 0,
    });
  }
  // The registrar is the authority on which memberships are LIVE: a provisional
  // (not-yet-activated) join and a released (torn-down) member are hidden from
  // ordinary reads even if their KV row still exists, so a provisional row is
  // never shown and no late write can resurrect a torn-down member (Slice A/B).
  //
  // This FAILS CLOSED. When the registrar is bound but cannot classify (down or
  // malformed), a player-visible roster must never risk showing a provisional or
  // released row, so the read is refused (retryably) rather than falling back to
  // the raw KV view. Only when no registrar is configured at all — a world with
  // no provisional rows to hide — do we serve the KV view directly.
  if (registrarEnabled(env)) {
    let cls;
    try { cls = await registrarCall(env, code, "classify", { uids: [...found.keys()] }); }
    catch { throw new RegistrarUnavailableError("membership visibility is temporarily unavailable"); }
    for (const uid of cls.hide || []) found.delete(uid);
    // Overlay the authoritative committed roster: the registrar's uid, nick AND
    // join time win, and a committed member whose KV row was clobbered or lost is
    // still shown with its real `since`. So a losing attempt's stale write can
    // never repaint, erase or mistime the winner (Slice A/B, A/C). The KV `since`
    // is used only when the authoritative one is absent.
    for (const m of cls.members || []) {
      // Once a claim is committed the registrar is the authority for uid, nick
      // AND join time — UNCONDITIONALLY, even when a (possibly stale/clobbered)
      // KV row is present. So a stale row can never repaint a member, move their
      // join time backwards to expose pre-lock reveals, or distort succession
      // (Slice A/C). KV supplies timing only for legacy members the registrar has
      // not yet reconciled (handled by the non-overlaid rows above).
      found.set(m.uid, { uid: m.uid, nick: m.nick, since: Number.isFinite(m.since) && m.since >= 0 ? m.since : 0 });
    }
  }
  return [...found.values()].sort((a, b) => (a.since || 0) - (b.since || 0) || a.nick.localeCompare(b.nick));
}

/** The raw set of member-row uids in KV, unfiltered by registrar liveness — for
 *  teardown, which must remove every row regardless of DO state. */
async function allMemberUids(env, code) {
  const uids = [];
  if (!(code && env.KV.list)) return uids;
  let cursor;
  do {
    const page = await env.KV.list({ prefix: leagueMemberPrefix(code), cursor });
    for (const key of page.keys) uids.push(key.name.slice(leagueMemberPrefix(code).length));
    cursor = page.cursor;
    if (page.list_complete) break;
  } while (cursor);
  return uids;
}

/** The raw {uid, nick} rows in KV — fed to the registrar so it can reconcile
 *  legacy (pre-registrar) members into its claims before an authoritative
 *  fence/departure decision. */
async function allMemberRows(env, code) {
  const rows = [];
  for (const uid of await allMemberUids(env, code)) {
    const value = await kvGet(env, leagueMemberKey(code, uid));
    if (value) rows.push({ uid, nick: value.nick || DEFAULT_NICK, since: value.since || value.joinedAt || 0 });
  }
  return rows;
}

async function allPicks(env, ids) {
  return Object.fromEntries(await Promise.all(ids.map(async (id) => [id, (await kvGet(env, `picks:${id}`)) || {}])));
}

/**
 * The season read's picks (season_snapshot.js): the competition snapshots where
 * they are still true, live reads for the rest of what the answer reads. With
 * SEASON_SNAPSHOT = "off" it is allPicks over every fixture, exactly as before.
 */
async function seasonPicksFor(env, league, matchList, lineupIds, nowMs) {
  if (String(env.SEASON_SNAPSHOT || "").toLowerCase() === "off") return allPicks(env, matchList.map((match) => match.id));
  const competitions = leagueCompetitions(league).filter((code) => competitionConfigured(env, code));
  const snapshots = (await Promise.all(competitions.map(async (code) => {
    try { return usableSnapshot(await kvGet(env, picksnapKey(code))); } catch { return null; }
  }))).filter(Boolean);
  const { picks } = await seasonPicks({
    matchList, lineupIds, nowMs, snapshots, readPicks: async (id) => kvGet(env, `picks:${id}`),
  });
  return picks;
}

/**
 * The cron's snapshot update, one competition at a time: drop what is no
 * longer true, add fixtures locked at least PICKSNAP_SETTLE_MS ago. Also run
 * after a manual result correction (not needed for correctness — results are
 * not in the snapshot — but it keeps the snapshot current). Never throws.
 */
export async function refreshPicksSnapshots(env, nowMs = Date.now(), only = null) {
  if (String(env.SEASON_SNAPSHOT || "").toLowerCase() === "off") return { skipped: true };
  const out = {};
  for (const code of Object.keys(COMPETITIONS)) {
    if (only && !only.includes(code)) continue;
    if (!competitionConfigured(env, code)) continue;
    try {
      const [previous, list] = await Promise.all([kvGet(env, picksnapKey(code)), fixtures(env, code)]);
      const next = await nextSnapshot({ previous, fixtures: list, nowMs, readPicks: async (id) => kvGet(env, `picks:${id}`) });
      if (next) await kvPut(env, picksnapKey(code), next);
      out[code] = { entries: Object.keys((next || usableSnapshot(previous) || { entries: {} }).entries).length, written: !!next };
    } catch (error) {
      out[code] = { error: String(error?.message || error) };
    }
  }
  return out;
}


/**
 * The competitions a player actually plays, from their own league list.
 *
 * Costs one user read plus one read per league, and saves scanning every
 * fixture of a competition they have nothing in — which for a Premier League
 * player is 552 pointless KV reads on the Championship.
 */
async function userCompetitions(env, uid, { every = false } = {}) {
  const user = await kvGet(env, `user:${uid}`);
  const codes = [...new Set(user?.leagues || [])];
  if (!codes.length) return [DEFAULT_COMPETITION];
  const leagues = await Promise.all(codes.map((code) => kvGet(env, `league:${code}`)));
  // v1.10 D: EVERY competition of a mixed league, not only its first — a
  // Championship pick in a PL + Championship league was never sent back, so
  // a restored or reinstalled phone showed it as missing. 1.9 is unchanged.
  const competitions = [...new Set(leagues.filter(Boolean).flatMap((league) => (every ? leagueCompetitions(league) : [leagueCompetition(league)])))];
  return competitions.length ? competitions : [DEFAULT_COMPETITION];
}

async function userPicks(env, uid, { every = false } = {}) {
  if (!uid) return {};
  // A player's picks span every competition they play in — but only those. This
  // endpoint runs on every launch, so scanning a competition they have no
  // league in would be the chattiest per-user read in the whole app.
  const competitions = (await userCompetitions(env, uid, { every })).filter((code) => competitionConfigured(env, code));
  const lists = await Promise.all(competitions.map((code) => fixtures(env, code)));
  const matchList = lists.flat();
  const picksByMatch = await allPicks(env, matchList.map((match) => match.id));
  return Object.fromEntries(Object.entries(picksByMatch)
    .map(([matchId, matchPicks]) => [matchId, matchPicks[uid]])
    .filter(([, pick]) => pick && pick.p1 != null && pick.p2 != null)
    .map(([matchId, pick]) => [matchId, { p1: pick.p1, p2: pick.p2, savedAt: pick.ts || Date.now() }]));
}

async function createLeague(env, body) {
  const uid = String(body.uid || "").trim();
  if (!uid) return json({ error: "uid required" }, 400, env);
  const user = await ensureUser(env, uid, body.nickname);
  let code;
  // Never reuse a code that is live OR has an outstanding deletion intent — a
  // reborn league must not inherit a half-purged registrar (Slice A/C).
  do code = makeCode(randomBytes);
  while ((await kvGet(env, `league:${code}`)) || (await kvGet(env, leagueIntentKey(code)))
    // v1.12: one invite-code space across sports. Only read with tennis on.
    || (tennisEnabled(env) && (await kvGet(env, tleagueKey(code))))
    || (dartsEnabled(env) && (await kvGet(env, dleagueKey(code)))));
  const name = String(body.name || "Saturday Super 6").trim().slice(0, 40);
  const setup = readLeagueSetup(env, body);
  if (setup.error) return json({ error: setup.error }, 400, env);
  const now = Date.now();
  await kvPut(env, `league:${code}`, {
    code, name, owner: uid,
    ...setup.record,
    createdAt: now,
  });
  if (setup.record.fixtureMode === "limited") await updateCustomMixIndex(env, code, true);
  const hostNick = user.nickname || "Anon";
  await kvPut(env, leagueMemberKey(code, uid), { nick: hostNick, since: now });
  user.leagues = [...new Set([...(user.leagues || []), code])];
  await kvPut(env, `user:${uid}`, user);
  // Seed the host's claim so the registrar is authoritative from creation. Best
  // effort: if it is unavailable the first join reconciles the host in from the
  // roster anyway, so league creation itself never fails closed (Slice A/D).
  if (registrarEnabled(env)) {
    try {
      const seed = await registrarCall(env, code, "begin", { uid, nick: hostNick, roster: [], now });
      if (seed.ok && !seed.committed) await registrarCall(env, code, "commit", { uid, norm: seed.norm, fence: seed.fence, since: now, now });
    } catch { /* reconciled from the roster on first join */ }
  }
  return json({
    ok: true, code, name,
    ...setup.record,
    // Kept for older clients that still read a single competition string.
    competition: setup.record.competitions[0],
    customMix: setup.record.fixtureMode === "limited",
    recovery: user.recovery,
  }, 200, env);
}

/**
 * POST /league/weekly-rule — the host switches between picking each week and a
 * set-and-forget rule, at any time. Only the rule changes: periods already
 * published keep the slate they were published with, because members hold picks
 * against them.
 */
async function setWeeklyRule(env, body) {
  const uid = String(body.uid || "").trim();
  const code = String(body.code || "").trim().toUpperCase();
  if (!uid || !code) return json({ error: "uid and code required" }, 400, env);
  const league = await kvGet(env, `league:${code}`);
  if (!league) return json({ error: "league not found" }, 404, env);
  if (uid !== league.owner) return json({ error: "only the league host can change the weekly rule" }, 403, env);
  const validated = validateWeeklyRule(body.weeklyRule, leagueCompetitions(league));
  if (validated.error) return json({ error: validated.error }, 400, env);
  league.weeklyRule = validated.rule;
  // The legacy fields are kept in step so an older client reading this record
  // still sees a coherent league, but the rule is now the authority.
  league.fixtureMode = validated.rule.method === "allEligible" || validated.rule.method === "allCompetition"
    ? "all"
    : "limited";
  league.fixtureLimit = league.fixtureMode === "limited" ? validated.rule.count : null;
  await kvPut(env, `league:${code}`, league);
  await updateCustomMixIndex(env, code, league.fixtureMode === "limited");
  return json({ ok: true, code, weeklyRule: validated.rule }, 200, env);
}

/**
 * Validates the competition set and fixture plan a host submitted.
 *
 * At least one competition is required and both are allowed. `fixtureMode` is
 * an explicit stored intent: "all" plays the whole pool, "limited" plays a
 * fixed number the host chose. Neither is ever inferred from absence.
 */
function readLeagueSetup(env, body) {
  const requested = Array.isArray(body.competitions)
    ? body.competitions
    : body.competition != null ? [body.competition] : [DEFAULT_COMPETITION];
  const unknown = requested.find((code) => !isCompetition(code));
  if (unknown != null) return { error: "unknown competition" };
  const competitions = [...new Set(requested.map(String))];
  if (!competitions.length) return { error: "choose at least one competition" };
  const unavailable = competitions.find((code) =>
    code !== DEFAULT_COMPETITION && !competitionConfigured(env, code));
  if (unavailable) return { error: `${COMPETITIONS[unavailable].name} is not available yet` };

  // Legacy clients send customMix instead of a fixture mode.
  const requestedMode = body.fixtureMode != null
    ? String(body.fixtureMode)
    : body.customMix === true ? "limited" : "all";
  if (!FIXTURE_MODES.includes(requestedMode)) {
    return { error: `fixtureMode must be ${FIXTURE_MODES.join(" or ")}` };
  }
  let fixtureLimit = null;
  if (requestedMode === "limited" && body.fixtureLimit != null) {
    const limit = Number(body.fixtureLimit);
    if (!Number.isInteger(limit) || limit < MIN_FIXTURE_COUNT || limit > MAX_FIXTURE_COUNT) {
      return { error: `fixtureLimit must be a whole number between ${MIN_FIXTURE_COUNT} and ${MAX_FIXTURE_COUNT}` };
    }
    fixtureLimit = limit;
  }
  // COMPETITION_CODES order keeps the stored array stable regardless of the
  // order the client happened to tick the boxes in.
  const ordered = COMPETITION_CODES.filter((code) => competitions.includes(code));

  // The wizard's third step. A client that doesn't send one (an older build) is
  // a host who picks each week, with whatever count they set — which is exactly
  // what the legacy read boundary would have inferred anyway.
  const submitted = body.weeklyRule ?? {
    method: requestedMode === "limited" ? "manual" : "allEligible",
    competitionScope: defaultScopeFor(ordered),
    count: fixtureLimit ?? undefined,
  };
  const rule = validateWeeklyRule(submitted, ordered);
  if (rule.error) return { error: rule.error };
  return {
    record: {
      competitions: ordered,
      fixtureMode: requestedMode,
      fixtureLimit,
      weeklyRule: rule.rule,
    },
  };
}

// Hosts can turn Custom Mix on (or back off) after the league exists. Existing
// slates are never touched — `hadSlates` keeps already-played weeks scored on
// the slate they were actually played on.
async function setCustomMix(env, body) {
  const uid = String(body.uid || "").trim();
  const code = String(body.code || "").trim().toUpperCase();
  if (!uid || !code) return json({ error: "uid and code required" }, 400, env);
  if (typeof body.enabled !== "boolean") return json({ error: "enabled must be true or false" }, 400, env);
  const league = await kvGet(env, `league:${code}`);
  if (!league) return json({ error: "league not found" }, 404, env);
  if (uid !== league.owner) return json({ error: "only the league host can change custom matchweek picks" }, 403, env);
  league.customMix = body.enabled;
  league.fixtureMode = body.enabled ? "limited" : "all";
  if (!body.enabled) league.fixtureLimit = null;
  await kvPut(env, `league:${code}`, league);
  await updateCustomMixIndex(env, code, body.enabled);
  return json({ ok: true, code, customMix: body.enabled, fixtureMode: league.fixtureMode }, 200, env);
}

/**
 * How a period is named to members. A window league counts its own weeks —
 * "Week 11" — matching the app exactly; a single-competition league keeps its
 * official matchweek. If the week ordering isn't to hand the date range is
 * still true, so it falls back to that rather than to "Week null".
 */
const periodTitleFor = (league, period, weekNo = null, pool = null) => {
  if (!isMixedLeague(league)) return `Matchweek ${period}`;
  // v1.10: a round slot names itself — "Weekend round · 26–27 Dec", or the
  // display name an operator gave it ("Boxing Day round").
  if (isSlotKey(period)) {
    // Named from the games actually played in it: a game voided out of the slot
    // keeps its old kickoff on the feed and must not stretch the dates.
    const playing = (pool || []).filter((match) => !match.slotVoid && !isVoided(match));
    return slotLabel(period, playing.map(slotKickoffOf), roundNames);
  }
  return weekNo == null ? `Your week of ${windowLabel(period)}` : `Week ${weekNo}`;
};

/** Rejects a period that isn't shaped like one for this league. */
function readPeriod(league, body) {
  const period = String(body.period ?? body.matchweek ?? "").trim();
  if (!period) return { error: "period required" };
  if (!isMixedLeague(league)) {
    const matchweek = Number(period);
    if (!Number.isInteger(matchweek) || matchweek < 1) return { error: "matchweek required" };
  }
  return { period };
}

/**
 * Writes a published slate and tells the league. The one place a slate becomes
 * final, so publishing from the picker, from a set-and-forget rule and from the
 * fallback all snapshot the same things and all announce the same way.
 *
 * Idempotent by construction: it refuses to write over a slate that is already
 * published, so a background job that runs twice publishes once. `expected`
 * carries the record the caller read, and a mismatch means somebody else got
 * there first.
 */
async function publishSlate(env, league, period, { fixtureIds, mode, ruleSource, setBy, pool, weekNo = null, announce = true, autoPicked = false }) {
  const code = league.code;
  const existing = await kvGet(env, slateKey(code, period));
  if (isPublishedSlate(existing)) return { published: false, reason: "alreadyPublished", slate: normaliseSlate(existing) };
  if (!canAdvanceSlate(existing, "published")) {
    return { published: false, reason: "notAdvanceable", slate: normaliseSlate(existing) };
  }
  const now = new Date().toISOString();
  const snapshot = buildSlateSnapshot(fixtureIds, pool, period, ruleSource);
  const slate = {
    status: "published",
    version: 1,
    mode,
    fixtureIds,
    periodKey: String(period),
    ruleSource,
    snapshot,
    lockedAt: now,
    publishedAt: now,
    setBy: setBy || null,
    // v1.10: nobody chose this line-up; the auto-pick did. Admin edits before
    // the first kickoff append versions and keep it (appendSlateVersion
    // carries every top-level field across).
    ...(autoPicked ? { autoPicked: true } : {}),
    // The chain starts here. Every later amendment appends; nothing rewrites.
    versions: [{
      version: 1, fixtureIds, mode, ruleSource, snapshot,
      publishedAt: now, setBy: setBy || null, changed: null,
    }],
  };
  await kvPut(env, slateKey(code, period), slate);
  await syncSlateFixtureIndex(env, code, { added: fixtureIds, period });
  if (!league.hadSlates) {
    league.hadSlates = true;
    await kvPut(env, `league:${code}`, league);
  }
  if (!announce) return { published: true, slate };
  const memberList = await members(env, league);
  const audience = memberList.filter((member) => member.uid !== setBy).map((member) => member.uid);
  await pushToUids(env, audience,
    weekSetMessage(periodTitleFor(league, period, weekNo, pool), fixtureIds.length), leagueRoute(code), "gamesIn");
  return { published: true, slate };
}

/**
 * Amends a published line-up. Appends a version rather than rewriting one, so
 * what the league was asked to predict at any point stays on the record.
 *
 * Refused outright once the latest version has locked — Ashton's rule: the
 * first kickoff of that version freezes it, with no grace window and no
 * override. Members hold picks against fixtures that are under way.
 */
async function amendSlate(env, league, period, { fixtureIds, mode, setBy, pool, weekNo = null }) {
  const code = league.code;
  const existing = await kvGet(env, slateKey(code, period));
  if (!isPublishedSlate(existing)) return { amended: false, reason: "notPublished" };

  const lockAt = slateLockAt(existing, pool);
  if (slateIsLocked(existing, Date.now(), pool)) {
    return { amended: false, reason: "locked", lockAt, slate: normaliseSlate(existing) };
  }

  const delta = slateDelta(existing.fixtureIds, fixtureIds);
  if (isEmptyDelta(delta)) {
    return { amended: false, reason: "unchanged", slate: normaliseSlate(existing), delta };
  }

  const next = appendSlateVersion(existing, {
    fixtureIds,
    mode,
    ruleSource: "host-amend",
    snapshot: buildSlateSnapshot(fixtureIds, pool, period, "host-amend"),
    setBy,
  });
  await kvPut(env, slateKey(code, period), next);
  // The delta the amendment already computed is exactly the index delta.
  await syncSlateFixtureIndex(env, code, {
    added: delta.added, removed: delta.removed, period,
  });

  // One push per committed amendment, deduped on league + period + version so
  // a retry cannot double-notify.
  const memberList = await members(env, league);
  await pushOnce(
    env,
    `amend-v${next.version}`,
    code,
    period,
    memberList.filter((member) => member.uid !== setBy).map((member) => member.uid),
    { title: "Line-up updated", body: `Your league: ${describeDelta(delta)} — update your picks before kick-off.` },
    leagueRoute(code),
    "gamesIn",
  );
  return { amended: true, slate: next, delta, lockAt: slateLockAt(next, pool), weekNo };
}

/**
 * v1.9 §E — what a "the week is set" alert says, on every publish path.
 *
 * The lock screen says "Your league", never the name somebody gave it (the D2
 * rule reminders already follow); the code travels privately in `po.l`.
 */
export function weekSetMessage(periodTitle, count) {
  return {
    title: "Your league",
    body: `${periodTitle} is set — ${count} ${count === 1 ? "fixture is" : "fixtures are"} open. Get your picks in!`,
  };
}

export const leagueRoute = (code) => ({ v: 1, l: String(code) });
/** v1.10: the succession alert (1.10 devices only) and where its tap goes — the League tab. */
export const SUCCESSION_MESSAGE = { title: "Your league", body: "You're now the admin — you set the rounds." };
export const successionRoute = (code) => ({ v: 1, l: String(code), r: "league" });

/** "2 fixtures added, 1 removed" — the delta as a member reads it. */
function describeDelta(delta) {
  const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const parts = [];
  if (delta.added.length) parts.push(`${count(delta.added.length, "fixture")} added`);
  if (delta.removed.length) parts.push(`${count(delta.removed.length, "fixture")} removed`);
  return parts.join(", ");
}

// POST /league/slate — the host's working copy, and the moment it goes live.
//
// `action` is the lifecycle step: "draft" saves the host's selection so the
// picker can be reopened, and may be rewritten as often as they like; "publish"
// (the default, and what every older client sends) freezes it, snapshots it and
// tells the league. Publishing is one-way — a later write to that period is a
// 409, because members already hold picks against it.
async function setSlate(env, body) {
  const uid = String(body.uid || "").trim();
  const code = String(body.code || "").trim().toUpperCase();
  if (!uid || !code) return json({ error: "uid and code required" }, 400, env);
  const league = await kvGet(env, `league:${code}`);
  if (!league) return json({ error: "league not found" }, 404, env);
  if (uid !== league.owner) return json({ error: "only the league host can set the fixtures" }, 403, env);
  const action = String(body.action || "publish");
  if (!["draft", "publish"].includes(action)) return json({ error: "action must be draft or publish" }, 400, env);

  // A mixed league keys on its own week window; a single-competition league
  // still keys on the official matchweek number, so existing slates are intact.
  const read = readPeriod(league, body);
  if (read.error) return json({ error: read.error }, 400, env);
  const { period } = read;

  const existing = await kvGet(env, slateKey(code, period));
  const matchList = await leagueFixtures(env, league);
  const byPeriod = poolByPeriod(matchList, league);
  // v1.10 Option B: a 1.9 admin's week is made of round slots it cannot show;
  // rounds are set per slot, from 1.10 — and the auto-pick still covers them.
  if (!isV110Version(body.appVersion) && isMixedLeague(league) && isWindowKey(period)
    && compatPeriodsOf(byPeriod.keys(), period)) {
    return json({ error: LEGACY_SLOT_WRITE_REFUSAL, updateRequired: true }, 426, env);
  }
  // v1.10: a game voided out of a round slot is never selectable there again.
  const pool = selectablePool(period, byPeriod.get(period));
  const weekNo = weekNumberOf(period, orderedPeriods(byPeriod));
  // The single validation path: floor one, ceiling the pool. The league's own
  // count is what the picker OPENS on — it is never a cap on the week the host
  // actually publishes, whatever rule the league normally runs on. A host who
  // opens the picker and takes six from a full-card league has overridden the
  // rule for that week, deliberately, and that is allowed.
  const bounds = { min: Math.min(MIN_FIXTURE_COUNT, pool.length), max: pool.length };
  const mode = String(body.mode || "custom");
  const validated = validateSlate(mode, body.fixtureIds, pool, bounds);
  if (validated.error) return json({ error: validated.error }, 400, env);

  // A published line-up can still be edited, right up to the first kickoff of
  // its latest version — an amendment appends a version rather than rewriting
  // one. After that moment it is frozen, and this is where that is enforced.
  if (isPublishedSlate(existing)) {
    if (action === "draft") {
      return json({ error: "this week is already published; edit the line-up instead", slate: normaliseSlate(existing) }, 409, env);
    }
    const amended = await amendSlate(env, league, period, {
      fixtureIds: validated.fixtureIds, mode, setBy: uid, pool, weekNo,
    });
    if (amended.reason === "locked") {
      return json({
        error: "the first fixture has kicked off — this week's line-up is final",
        lockAt: amended.lockAt ? new Date(amended.lockAt).toISOString() : null,
        slate: amended.slate,
      }, 409, env);
    }
    if (amended.reason === "unchanged") {
      return json({ ok: true, unchanged: true, code, period, slate: amended.slate }, 200, env);
    }
    if (!amended.amended) {
      return json({ error: "this matchweek's fixtures are already set", slate: amended.slate }, 409, env);
    }
    return json({
      ok: true, amended: true, code, period, matchweek: Number(period) || null,
      slate: amended.slate, changed: amended.delta,
      lockAt: amended.lockAt ? new Date(amended.lockAt).toISOString() : null,
    }, 200, env);
  }

  if (action === "draft") {
    const draft = {
      status: "draft",
      mode,
      fixtureIds: validated.fixtureIds,
      periodKey: String(period),
      ruleSource: "host-draft",
      savedAt: new Date().toISOString(),
      setBy: uid,
    };
    await kvPut(env, slateKey(code, period), draft);
    return json({ ok: true, code, period, matchweek: Number(period) || null, slate: draft }, 200, env);
  }

  const result = await publishSlate(env, league, period, {
    fixtureIds: validated.fixtureIds,
    mode,
    ruleSource: "host",
    setBy: uid,
    pool,
    weekNo,
  });
  if (!result.published) {
    return json({ error: "this matchweek's fixtures are already set", slate: result.slate }, 409, env);
  }
  return json({ ok: true, code, period, matchweek: Number(period) || null, slate: result.slate }, 200, env);
}

// Account deletion, and with it host succession: a league never ends up ownerless.
// Authority passes to the longest-standing remaining member (the member list is
// already ordered by join time), who is told they are now the host.
async function deleteAccount(env, body) {
  const uid = String(body.uid || "").trim();
  if (!uid) return json({ error: "uid required" }, 400, env);
  const user = await kvGet(env, `user:${uid}`);
  const intentKey = accountIntentKey(uid);
  const intent = await kvGet(env, intentKey);
  // Already fully gone and nothing outstanding: idempotent success.
  if (!user && !intent) return json({ ok: true, uid, closed: [], succession: [] }, 200, env);
  // Without atomic authority we cannot free the account's names, so we must not
  // erase it and silently skip cleanup — fail closed (Slice A/C).
  if (!registrarEnabled(env)) return teardownIncomplete(env, "account deletion");

  // The leagues to clean and the recovery to revoke come from the intent when
  // resuming (the user record may already be gone), else from the live user.
  const codes = intent?.codes ?? [...new Set(user?.leagues || [])];
  const recovery = intent?.recovery ?? user?.recovery ?? null;
  // A stable operation token so this account deletion owns its own teardown
  // fences (reused verbatim on retry).
  const token = intent?.token || crypto.randomUUID();

  // 1 · Record the intent, carrying enough context (codes + recovery + token) to
  // finish every league's cleanup and revoke the credential even after the user
  // record is erased.
  await kvPut(env, intentKey, { op: "account", uid, codes, recovery, token, at: Date.now() });

  // 2 · Per-league teardown. For a league this account OWNS, the CLOSE-vs-succeed
  // decision is linearised in the Durable Object: fenceLeague atomically raises
  // the whole-league fence and returns the authoritative committed set, so a
  // fresh different UID that committed first legitimately becomes the heir, and
  // one that arrives after the fence is refused — a closing league can never be
  // revived, orphaned or left ownerless. Non-owner (and post-succession) leagues
  // get the departing member's own fence + release. Every branch is idempotent,
  // so a retry — even after the user record or a league record is gone —
  // converges. Any failure leaves the intent (and user record) for the retry.
  const succession = [];
  const closed = [];
  try {
    for (const code of codes) {
      const league = await kvGet(env, `league:${code}`);
      if (!league) {
        // Resume: the league was already closed (or deleted by its owner). Purge
        // any residual claims/fence and drop a lingering member row.
        await registrarCall(env, code, "purge");
        await env.KV.delete(leagueMemberKey(code, uid));
        continue;
      }
      // v1.10: an account deletion is a departure too — it takes the league's
      // departure lease (serialized with /league/leave) and the owner of record
      // decides whether this account owns the league, not the KV mirror.
      const begun = await registrarCall(env, code, "departBegin",
        { uid, token, kind: "account", kvOwner: league.owner, roster: await allMemberRows(env, code), now: Date.now() });
      if (begun.busy) throw new Error("another departure holds this league; retry");
      const ownsIt = begun.deferred ? league.owner === uid : (begun.wasOwner || begun.sole);
      const leased = !begun.deferred && !begun.sole;
      if (ownsIt) {
        // ONE atomic op decides close-vs-succeed AND hands off the fence:
        // reconciles the raw roster (legacy + pending), then either keeps the
        // whole-league fence up (closing) or converts it directly into a fence on
        // the departing uid (succession) — no unfenced gap, no stranded fence.
        const dep = await registrarCall(env, code, "ownerDeparture",
          { uid, roster: await allMemberRows(env, code), token, now: Date.now() });
        if (dep.deferred) {
          // A dominant league deletion already owns this league; it tears this
          // account's membership down too. Defer entirely and move on.
          continue;
        }
        // The closing verdict must agree with whether another committed member
        // exists — an internally inconsistent answer fails closed (Slice A/D).
        if (dep.closing !== (dep.committed.filter((m) => m.uid !== uid).length === 0)) {
          throw new Error("ownerDeparture closing verdict inconsistent with committed set");
        }
        if (dep.closing) {
          // CLOSE — the whole-league fence blocks any racing join; the teardown
          // (every known uid's row + link, slates and their reverse index) then
          // purge clears it. Matches ordinary league deletion.
          const teardownUids = [...new Set([...(dep.uids || []), ...(await allMemberUids(env, code))])];
          const closeCommitted = new Set((dep.committed || []).map((m) => m.uid));
          await Promise.all(teardownUids.map(async (memberUid) => {
            const u = await kvGet(env, `user:${memberUid}`);
            if (u) {
              const had = u.leagues?.includes(code);
              if (had) u.leagues = u.leagues.filter((e) => e !== code);
              // A provisional-only account created by a mid-join loser leaves no orphan.
              if (!closeCommitted.has(memberUid) && memberUid !== uid && (u.leagues || []).length === 0) {
                await env.KV.delete(`user:${memberUid}`);
                if (u.recovery) await env.KV.delete(`recovery:${u.recovery}`);
              } else if (had) {
                await kvPut(env, `user:${memberUid}`, u);
              }
            }
            await env.KV.delete(leagueMemberKey(code, memberUid));
            await env.KV.delete(abortIntentKey(code, memberUid)); // /join can't resume once the league is gone
          }));
          if (env.KV.list) {
            const slateKeys = await listAllKeys(env, `custom_slate:${code}:`);
            const published = new Set();
            for (const key of slateKeys) {
              const slate = await kvGet(env, key);
              for (const id of slate?.fixtureIds || []) published.add(String(id));
            }
            await Promise.all([
              ...slateKeys.map((key) => env.KV.delete(key)),
              ...[...published].map((id) => env.KV.delete(slateFixtureKey(id, code))),
            ]);
          }
          await updateCustomMixIndex(env, code, false);
          await env.KV.delete(`league:${code}`);
          await registrarCall(env, code, "purge");
          closed.push(code);
          continue;
        }
        // SUCCESSION — the fence is already converted to the departing uid's;
        // hand the league to the longest-standing committed heir. The league
        // lives on for everyone else, and the departing account cannot rejoin
        // while its row is torn down (no unfenced gap).
        // The heir is the registrar's choice (longest-standing staying member).
        // If it found none while others remain, they are all on their way out:
        // retry once they have gone rather than hand the league to one of them.
        if (!begun.heir) throw new Error("every other member is departing; retry");
        const memberList = await members(env, league);
        const heir = memberList.find((m) => m.uid === begun.heir) || { uid: begun.heir, nick: DEFAULT_NICK };
        league.owner = heir.uid;
        league.members = (league.members || []).filter((entry) => entry !== uid);
        await kvPut(env, `league:${code}`, league);
        succession.push({ code, name: league.name, uid: heir.uid, nick: heir.nick });
      }
      // Departing member's own teardown, owned by (account, token). The fence is
      // already up (converted by ownerDeparture for a succession; raised here for
      // a non-owner league — idempotent). Drop the row, then release (which lifts
      // only this account op's own fence).
      await registrarFenceMember(env, code, uid, "account", token);
      await env.KV.delete(leagueMemberKey(code, uid));
      await registrarRelease(env, code, uid, "account", token);
      if (leased) await registrarCall(env, code, "departEnd", { token });
    }
  } catch { return teardownIncomplete(env, "account deletion"); }

  // 5 · Only now erase the credential, push token and user record.
  if (recovery) await env.KV.delete(`recovery:${recovery}`);
  await erasePushRecord(env, uid);
  await env.KV.delete(`user:${uid}`);

  // 6 · Both sides done — clear the intent, then notify any new hosts.
  await env.KV.delete(intentKey);
  for (const entry of succession) {
    // v1.10 C11: a 1.10 device gets the clean copy — no league name on the lock
    // screen — and a route to that league's League tab. A 1.9 device gets the
    // v1.9 push byte for byte (B7).
    await pushToUids(env, [entry.uid], SUCCESSION_MESSAGE, successionRoute(entry.code), null, (record) => isV110Client(record));
    await pushToUids(env, [entry.uid], `You're now the host of ${entry.name} — you pick the fixtures each matchweek.`,
      null, null, (record) => !isV110Client(record));
  }
  return json({
    ok: true,
    uid,
    closed,
    succession: succession.map(({ code, uid: heirUid, nick }) => ({ code, owner: heirUid, nick })),
  }, 200, env);
}

/** The atomic registrar. Its ABSENCE is a broken configuration, not a mode: a
 *  named write must fail closed rather than proceed non-atomically (Slice A/A).
 *  Rollback is reverting this worker AND the config together, never deleting the
 *  binding under this code. */
const registrarEnabled = (env) => !!env.LEAGUE_REGISTRAR;

/** Operation-specific success shapes. A response that does not match one is
 *  malformed and must fail closed — an unrecognised begin or a commit with no
 *  boolean verdict cannot be trusted to mean "it worked". */
/** A committed roster must be an array of non-empty {uid, nick} identities each
 *  carrying a finite non-negative `since` — malformed authoritative data must
 *  fail closed, never become an empty or mistimed set. */
function validMemberList(members) {
  return Array.isArray(members) && members.every((m) =>
    m && typeof m.uid === "string" && m.uid && typeof m.nick === "string" && m.nick
    && Number.isFinite(m.since) && m.since >= 0);
}

/** committed members must all appear in the full uid set — an internally
 *  inconsistent authoritative response fails closed. */
function committedWithinUids(data) {
  const all = new Set(data.uids || []);
  return (data.committed || []).every((m) => all.has(m.uid));
}

function validRegistrarShape(op, data) {
  if (!data || typeof data !== "object") return false;
  switch (op) {
    case "begin":
      // Either a refusal (taken / error) or a grant that carries the identity
      // (norm) needed to prove it is this operation's — plus a fence, unless it
      // is an already-committed idempotent grant.
      if (data.ok === false) return data.taken === true || typeof data.error === "string";
      if (data.ok !== true || typeof data.norm !== "string" || !data.norm) return false;
      return data.committed === true || typeof data.fence === "string";
    case "commit":
      // A trustworthy verdict, and on a positive verdict the identity to prove
      // it is this operation's — never a generic {ok:true}.
      if (typeof data.committed !== "boolean") return false;
      return data.committed === false || typeof data.norm === "string";
    case "release":
      return typeof data.completed === "boolean";
    case "cancelRename":
      return typeof data.cancelled === "boolean";
    case "purge":
      return data.purged === true || data.ok === true;
    case "fenceMember":
    case "unfenceLeague":
      return data.ok === true;
    case "classify":
      // Authoritative committed roster: hide list plus valid {uid,nick} members.
      return Array.isArray(data.hide) && validMemberList(data.members);
    case "fenceLeague":
      return data.ok === true && Array.isArray(data.uids) && data.uids.every((u) => typeof u === "string" && u)
        && validMemberList(data.committed) && committedWithinUids(data);
    case "ownerDeparture":
      return data.ok === true && typeof data.closing === "boolean"
        && Array.isArray(data.uids) && data.uids.every((u) => typeof u === "string" && u)
        && validMemberList(data.committed) && committedWithinUids(data);
    case "abort":
      return typeof data.authorised === "boolean" && typeof data.uid === "string" && typeof data.fence === "string";
    case "finishAbort":
      return typeof data.finished === "boolean" && typeof data.uid === "string" && typeof data.fence === "string";
    case "check":
      return typeof data.available === "boolean";
    case "departBegin":
      return data.ok === true && (data.busy === true || data.deferred === true
        || (typeof data.sole === "boolean" && typeof data.owner === "string"));
    case "owner":
      return data.ok === true && typeof data.owner === "string" && Array.isArray(data.departing);
    default:
      return data.ok === true;
  }
}

/** One RPC to a league's registrar instance. Throws on transport or shape
 *  failure so every caller can fail closed. */
async function registrarCall(env, code, op, args = {}) {
  const stub = env.LEAGUE_REGISTRAR.get(env.LEAGUE_REGISTRAR.idFromName(code));
  const response = await stub.fetch("https://league-registrar/rpc", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, ...args }),
  });
  if (!response.ok) throw new Error(`registrar ${op} failed: ${response.status}`);
  const data = await response.json();
  if (!validRegistrarShape(op, data)) throw new Error(`registrar ${op} malformed`);
  return data;
}

/** Free a member's name. NOT best-effort: throws on failure so the caller can
 *  refuse to report a final success while the release is still outstanding, and
 *  a retry (KV membership already gone) still finishes the registrar cleanup —
 *  release is idempotent on the uid. */
async function registrarRelease(env, code, uid, kind, token) {
  // Release completes only through its own (kind, token) fence. If it does not
  // complete — a wrong/absent token against a still-live claim — treat it as a
  // failure so the caller fails closed rather than assuming the name is freed.
  const res = await registrarCall(env, code, "release", { uid, kind, token, now: Date.now() });
  if (!res.completed) throw new Error("release did not complete: fence not owned");
}

/** Raise the DO teardown fence for a member BEFORE their live teardown, owned by
 *  (kind, token) so only this operation's own release lifts it. Throws on
 *  failure so the caller can fail closed; idempotent, so a retry re-raises it. */
async function registrarFenceMember(env, code, uid, kind, token) {
  await registrarCall(env, code, "fenceMember", { uid, kind, token, now: Date.now() });
}

/** Raise the DO teardown fence for the whole league BEFORE its live teardown. The
 *  raw KV roster is reconciled in the SAME atomic op so legacy/pending members are
 *  included; it returns the full known-uid set (teardown) and committed members
 *  (succession) — never trust a KV list alone. */
async function registrarFenceLeague(env, code) {
  return await registrarCall(env, code, "fenceLeague", { roster: await allMemberRows(env, code), now: Date.now() });
}

/**
 * Commit a fenced attempt and return a TRUSTWORTHY verdict, re-reading once when
 * the first answer is missing/malformed/unavailable rather than guessing.
 *
 * commit is idempotent: an attempt that already committed re-reports committed;
 * one still validly pending commits on the re-read; a lost, expired or
 * superseded attempt reports committed:false. So a single re-read collapses the
 * common ambiguity (a lost response after an actual commit, or a transient blip)
 * into a definitive verdict. Only a persistently unreachable/garbage registrar
 * stays unknown, and then this returns null so the caller fails closed without
 * destroying a claim that may have committed (Slice A/A).
 */
async function resolveCommit(env, code, args) {
  const attempt = { uid: args.uid, norm: args.norm, fence: args.fence, since: args.since };
  // A verdict must be for THIS uid and name, or it does not represent our
  // operation and cannot be trusted (Slice A/D).
  const own = (verdict) => verdict && verdict.uid === args.uid && verdict.norm === args.norm ? verdict : null;
  try { const v = own(await registrarCall(env, code, "commit", { ...attempt, now: Date.now() })); if (v) return v; }
  catch { /* unknown — a safe idempotent re-read follows */ }
  try { return own(await registrarCall(env, code, "commit", { ...attempt, now: Date.now() })); }
  catch { return null; }
}

// --- resumable teardown outbox ---------------------------------------------
//
// A removal has two sides that cannot be made atomic: the live KV record
// (membership / league) and the registrar's authority over the name. If either
// side is done and the worker dies before the other, we must be able to finish
// the rest on a retry — even after the ordinary record is already gone.
//
// So every teardown first records a durable INTENT, then removes the live
// record, then releases/purges the registrar, and only clears the intent when
// BOTH sides are complete. The live record is removed BEFORE the registrar is
// touched, so a crash in between leaves the name over-reserved (safe) rather
// than a live member with no registrar authority (a duplicate waiting to
// happen). Joins and league creation refuse anything with an outstanding
// deletion intent, preferring temporary over-reservation to a duplicate.
const kickIntentKey = (code, uid) => `intent:kick:${code}:${uid}`;
const accountIntentKey = (uid) => `intent:account:${uid}`;
const leagueIntentKey = (code) => `intent:league:${code}`;

/** A retryable refusal used when a teardown cannot yet complete. */
const teardownIncomplete = (env, what) => json(
  { error: `Could not complete ${what} — please try again.`, retryable: true }, 503, env);

const registrarUnavailable = (env) => json(
  { error: "Joining is temporarily unavailable — please try again.", retryable: true }, 503, env);

async function joinLeague(env, body) {
  const uid = String(body.uid || "").trim();
  const code = String(body.code || "").trim().toUpperCase();
  if (!uid || !code) return json({ error: "uid and code required" }, 400, env);

  // No atomic authority -> fail closed. A named join never proceeds without the
  // registrar; it changes nothing and is retryable (Slice A/A).
  if (!registrarEnabled(env)) return registrarUnavailable(env);

  // Recover an interrupted prior attempt by this uid. Its saved intent carries the
  // ORIGINAL ownership context (wasMember / existedBefore, as they were BEFORE the
  // attempt) — the source of truth, since the attempt's own provisional member
  // row and account must never be read as pre-existing state (Slice A/13). Only
  // trust an intent that belongs to this uid AND league.
  const rawPrior = await kvGet(env, abortIntentKey(code, uid));
  const priorAttempt = rawPrior && rawPrior.uid === uid && rawPrior.code === code ? rawPrior : null;
  const leagueGone = !!(await kvGet(env, leagueIntentKey(code))) || !(await kvGet(env, `league:${code}`));
  // Resume a cleanup already in progress (its abort fence would otherwise
  // deadlock this join), or, when the league is gone, finish the attempt's
  // cleanup with its OWN stored context. A prepare-phase intent on a LIVE league
  // is left for the normal retry below to re-drive and repair.
  if (priorAttempt && (priorAttempt.phase === "abort" || leagueGone)) {
    try { await runAbortCleanup(env, code, uid, priorAttempt); }
    catch { return teardownIncomplete(env, "joining"); }
  }
  if (leagueGone) return json({ error: "league not found" }, 404, env);
  const league = await kvGet(env, `league:${code}`);
  if (!league) return json({ error: "league not found" }, 404, env);

  // Every new join needs one effective non-empty display name — nick, then the
  // legacy nickname field. A genuinely nameless request is refused with no
  // mutation: no anonymous uniqueness bypass (Slice A/B).
  const offered = String(body.nick || body.nickname || "").trim();
  if (!offered) return json({ error: "A display name is required to join." }, 400, env);

  const existing = await kvGet(env, leagueMemberKey(code, uid));
  const legacyMember = (league.members || []).includes(uid);
  const offeredNorm = normaliseJoinNick(offered);

  // Was this uid an ESTABLISHED member BEFORE this attempt? A prior prepare-phase
  // attempt's stored wasMember is authoritative — a provisional first join's own
  // member row must never make it look established (Slice A/13).
  const establishedBefore = priorAttempt ? priorAttempt.wasMember : !!(existing || legacyMember);

  // /join is NOT a rename route. An ESTABLISHED member offering a DIFFERENT name
  // is delegated to the fenced rename; a provisional first join is never routed
  // through the rename flow (Slice A/B, A/13).
  if (establishedBefore) {
    const priorNorm = normaliseJoinNick(existing?.nick ?? league.names?.[uid] ?? "");
    if (priorNorm && priorNorm !== offeredNorm) {
      const renamed = await updateLeagueNick(env, { uid, code, nick: offered });
      if (renamed.status !== 200) return renamed;
      const account = await kvGet(env, `user:${uid}`);
      return json({ ok: true, code, name: league.name, recovery: account?.recovery }, 200, env);
    }
  }

  const roster = await members(env, league);

  // Phase 1 — reserve the name as a PENDING attempt, atomically. A taken name,
  // an active teardown fence, or a registrar failure/malformed answer all fail
  // closed with NOTHING written — no account, no recovery, no membership
  // (Slice A/A, A/B, A/E). The attempt's fence must be presented to commit.
  let begin;
  try { begin = await registrarCall(env, code, "begin", { uid, nick: offered, roster, now: Date.now() }); }
  catch { return registrarUnavailable(env); }
  if (begin.fenced) {
    // A teardown holds this scope: a deleted league reads as gone; a member
    // being removed is asked to retry once removal settles (Slice A/B).
    if (begin.scope === "league") return json({ error: "league not found" }, 404, env);
    return teardownIncomplete(env, "joining");
  }
  if (begin.inflight) {
    // Another attempt for this account is already in flight under a different
    // name; do not supersede it. Retryable — the in-flight one will settle
    // (Slice A/C).
    return teardownIncomplete(env, "joining");
  }
  if (begin.taken) {
    // If this uid had an interrupted attempt whose name has since been taken by
    // someone else (it expired), that attempt can never complete — clean it up
    // with its own stored context.
    if (priorAttempt) {
      try { await runAbortCleanup(env, code, uid, priorAttempt); } catch { /* expiry / next retry */ }
    }
    return json({ error: begin.error || "That name is taken in this league", taken: true,
      suggestions: begin.suggestions || [] }, 409, env);
  }
  // The grant must be for the very uid + name we asked about (Slice A/D).
  if (!begin.ok || begin.uid !== uid || begin.norm !== offeredNorm) return registrarUnavailable(env);

  // Establish THIS attempt's ownership context.
  let wasMember, existedBefore;
  if (priorAttempt && priorAttempt.fence === begin.fence) {
    // Converged on the SAME attempt (identical retry): reuse its ORIGINAL context
    // verbatim — never re-derive from the provisional artifacts it wrote, or a
    // subsequent loss would preserve them as though they predated the attempt
    // (Slice A/13).
    wasMember = priorAttempt.wasMember;
    existedBefore = priorAttempt.existedBefore;
  } else {
    // A fresh attempt (or begin superseded the prior with a new fence). Clean any
    // superseded prior with ITS stored context first, so its provisional
    // artifacts do not pollute this attempt's context, then derive from the
    // now-clean state (Slice A/13).
    if (priorAttempt) {
      try { await runAbortCleanup(env, code, uid, priorAttempt); }
      catch { return teardownIncomplete(env, "joining"); }
    }
    const memberNow = await kvGet(env, leagueMemberKey(code, uid));
    wasMember = !!(memberNow || legacyMember);
    existedBefore = !!(await kvGet(env, `user:${uid}`));
  }
  const sinceRow = await kvGet(env, leagueMemberKey(code, uid));
  const since = sinceRow?.since || league.joinedAt?.[uid] || Date.now();

  // Phase 2 — record DURABLE attempt context BEFORE any provisional KV mutation,
  // so a crash at any later point (even one where the league is then deleted out
  // from under the join) can always be recovered from this intent: the member
  // row, account link, attempt-created account and recovery removed, and any
  // fence lifted (Slice A/2). Phase 'prepare' means still-drivable — a live-league
  // retry re-drives it; only a gone league or an in-progress cleanup aborts it.
  await kvPut(env, abortIntentKey(code, uid),
    { uid, code, fence: begin.fence, wasMember, existedBefore, phase: "prepare", at: Date.now() });

  // Phase 3 — write the PROVISIONAL, transaction-owned membership while the claim
  // is still pending (the registrar reports it hidden), carrying our fence so
  // cleanup only ever removes what THIS attempt wrote; then PREPARE the
  // crash-idempotent account, recovery and league link — all still invisible.
  await kvPut(env, leagueMemberKey(code, uid), { nick: normNick(offered), since, fence: begin.fence });
  const user = await ensureUser(env, uid, body.nickname);
  user.leagues = [...new Set([...(user.leagues || []), code])];
  await kvPut(env, `user:${uid}`, user);

  // Phase 4 — the ONE final activation, and the LAST authoritative mutation.
  //   committed:true  -> success; clear the attempt intent (both sides done).
  //   committed:false -> a teardown won or the name was taken: run the attempt-
  //     owned abort, which removes only this attempt's state and clears the intent.
  //   unknown (null)  -> leave the intent + provisional writes so an identical
  //     retry converges; refuse retryably.
  const activation = await resolveCommit(env, code, { uid, norm: begin.norm, fence: begin.fence, since });
  if (!activation) return registrarUnavailable(env);
  if (!activation.committed) {
    try { await runAbortCleanup(env, code, uid, { wasMember, existedBefore, fence: begin.fence }); }
    catch { return teardownIncomplete(env, "joining"); }
    if (activation.taken) {
      return json({ error: "That name is taken in this league", taken: true,
        suggestions: activation.suggestions || [] }, 409, env);
    }
    if (activation.fenced) return teardownIncomplete(env, "joining");
    return registrarUnavailable(env);
  }
  await env.KV.delete(abortIntentKey(code, uid)); // activated — nothing left to recover
  // Activated — no membership, account or link write happens beyond this point.
  return json({ ok: true, code, name: league.name, recovery: user.recovery }, 200, env);
}

/**
 * Undo a join whose FINAL activation was definitively refused (a teardown won,
 * or the name was taken). Removes only state this attempt owns: its provisional
 * membership row (matched by fence, so a later valid write is never touched), the
 * league link it added, and — only if this attempt also created the account —
 * the account and its recovery credential, so a refused join strands no recovery.
 * An existing account, and any account with other memberships, is left intact.
 */
const abortIntentKey = (code, uid) => `intent:abort:${code}:${uid}`;

/** Drop this attempt's league link, and — only if the attempt created the
 *  account and it is now league-less — the account and its recovery. Never
 *  touches an account with other memberships or a pre-existing account. */
async function dropJoinAccountLink(env, code, uid, ctx) {
  const user = await kvGet(env, `user:${uid}`);
  if (!user) return;
  const had = user.leagues?.includes(code);
  if (had) user.leagues = user.leagues.filter((entry) => entry !== code);
  if (!ctx.existedBefore && (user.leagues || []).length === 0) {
    await env.KV.delete(`user:${uid}`);
    if (user.recovery) await env.KV.delete(`recovery:${user.recovery}`);
  } else if (had) {
    await kvPut(env, `user:${uid}`, user);
  }
}

async function runAbortCleanup(env, code, uid, ctx) {
  const fence = ctx.fence;
  // Mark the intent as a cleanup-in-progress, so if we crash after raising the
  // abort fence a later /join knows to RESUME the abort (which lifts the fence)
  // rather than treat it as a still-drivable attempt (Slice A/2).
  await kvPut(env, abortIntentKey(code, uid),
    { uid, code, fence, wasMember: ctx.wasMember, existedBefore: ctx.existedBefore, phase: "abort", at: Date.now() });
  const ab = await registrarCall(env, code, "abort", { uid, fence, now: Date.now() });
  if (ab.uid !== uid || ab.fence !== fence) throw new Error("abort identity mismatch");
  if (ab.state === "committed") {
    // A winner owns the membership, account link and recovery — touch NOTHING.
    await env.KV.delete(abortIntentKey(code, uid));
    return;
  }
  // No winner (our pending, deferred to a foreign teardown, or already released):
  // remove ONLY this attempt's own KV state. This never touches a fence, so it is
  // safe whether we own a soft abort fence or are deferring to a dominant
  // kick/account/league teardown — and it guarantees no orphaned member row,
  // account link or recovery survives a concurrent league deletion (Slice A/2).
  if (!ctx.wasMember) {
    const row = await kvGet(env, leagueMemberKey(code, uid));
    if (row && row.fence === fence) await env.KV.delete(leagueMemberKey(code, uid));
  }
  await dropJoinAccountLink(env, code, uid, ctx);
  // If we own a soft abort fence, lift it (finishAbort tombstones our pending
  // claim when no foreign teardown has since taken the scope; if one has, it lifts
  // only our own fence and leaves the claim for that dominant teardown). When we
  // deferred, no abort fence was raised, so there is nothing of ours to finish.
  if (ab.authorised) {
    const fin = await registrarCall(env, code, "finishAbort", { uid, fence, now: Date.now() });
    if (fin.uid !== uid || fin.fence !== fence) throw new Error("finishAbort identity mismatch");
  }
  await env.KV.delete(abortIntentKey(code, uid));
}

async function deleteLeague(env, body) {
  const uid = String(body.uid || "").trim();
  const code = String(body.code || "").trim().toUpperCase();
  if (!uid || !code) return json({ error: "uid and code required" }, 400, env);
  const league = await kvGet(env, `league:${code}`);
  const intentKey = leagueIntentKey(code);
  const intent = await kvGet(env, intentKey);
  if (!league && !intent) return json({ error: "league not found" }, 404, env);
  // Owner authority comes from the league while it exists, else from the intent
  // recorded when the (now-removed) league was still readable.
  const owner = league ? league.owner : intent?.owner;
  if (uid !== owner) return json({ error: "only the league owner can delete it" }, 403, env);
  // Without atomic authority we cannot purge, so we must not erase the league and
  // silently skip cleanup — fail closed (Slice A/C).
  if (!registrarEnabled(env)) return teardownIncomplete(env, "deletion");

  // 1 · Raise the DO league fence BEFORE any live teardown — the atomic barrier
  // that makes every concurrent begin (any join) refuse immediately, independent
  // of KV visibility (Slice A/B) — and take its AUTHORITATIVE committed uid set in
  // the same step. Fail closed if it cannot; the league record is still intact,
  // so a retry re-raises it.
  let fenced;
  try { fenced = await registrarFenceLeague(env, code); }
  catch { return teardownIncomplete(env, "deletion"); }

  // 2 · The deletion set is the UNION of the authoritative registrar uids (all
  // known claims — committed, pending AND released, reconciled with the raw
  // roster inside fenceLeague — so a member activated just before the fence and a
  // prepared pending join are both included), the raw KV rows, and any prior
  // intent. Persist it so a retry recovers exactly the same set.
  const memberUids = [...new Set([
    ...(fenced.uids || []),
    ...(await allMemberUids(env, code)),
    ...(intent?.members || []),
  ])];
  await kvPut(env, intentKey, { op: "league", code, owner, members: memberUids, at: Date.now() });

  // 3 · Make the league INACCESSIBLE — strip it from members, drop the member
  // rows and slates, and delete the league record. A crash here leaves the
  // registrar holding stale (orphaned) claims rather than a live league that
  // could repopulate a purged registrar; the intent lets a retry finish the
  // purge. A PENDING (never-committed) join whose ONLY league was this one is a
  // provisional-only account created mid-join — its account and recovery are
  // removed too, so a league deletion winning against an in-flight join leaves no
  // orphan (Slice A/2). A committed member, or one with other leagues, keeps its
  // account.
  const committedSet = new Set((fenced.committed || []).map((m) => m.uid));
  await Promise.all(memberUids.map(async (memberUid) => {
    const user = await kvGet(env, `user:${memberUid}`);
    if (!user) return;
    const had = user.leagues?.includes(code);
    if (had) user.leagues = user.leagues.filter((entry) => entry !== code);
    if (!committedSet.has(memberUid) && (user.leagues || []).length === 0) {
      await env.KV.delete(`user:${memberUid}`);
      if (user.recovery) await env.KV.delete(`recovery:${user.recovery}`);
    } else if (had) {
      await kvPut(env, `user:${memberUid}`, user);
    }
  }));
  await Promise.all(memberUids.map((memberUid) => env.KV.delete(leagueMemberKey(code, memberUid))));
  // Terminally reconcile any in-flight join-abort intents for this league: once
  // the league record is gone /join can no longer resume them, so clear them
  // here (their provisional rows are being dropped in this same teardown).
  await Promise.all(memberUids.map((memberUid) => env.KV.delete(abortIntentKey(code, memberUid))));
  if (env.KV.list) {
    const slateKeys = await listAllKeys(env, `custom_slate:${code}:`);
    // Every fixture this league published stops being this league's business.
    const published = new Set();
    for (const key of slateKeys) {
      const slate = await kvGet(env, key);
      for (const id of slate?.fixtureIds || []) published.add(String(id));
    }
    await Promise.all([
      ...slateKeys.map((key) => env.KV.delete(key)),
      ...[...published].map((id) => env.KV.delete(slateFixtureKey(id, code))),
    ]);
  }
  await updateCustomMixIndex(env, code, false);
  await env.KV.delete(`league:${code}`);

  // 4 · Purge the registrar — drops every claim AND the league fence. Idempotent,
  // so a retry converges; if it cannot complete, the intent remains and the call
  // is retryable.
  try { await registrarCall(env, code, "purge"); }
  catch { return teardownIncomplete(env, "deletion"); }

  // 5 · Both sides done — clear the intent.
  await env.KV.delete(intentKey);
  return json({ ok: true, code }, 200, env);
}

async function kickMember(env, body) {
  const uid = String(body.uid || "").trim();
  const code = String(body.code || "").trim().toUpperCase();
  const memberUid = String(body.memberUid || "").trim();
  if (!uid || !code || !memberUid) return json({ error: "uid, code and memberUid required" }, 400, env);
  const league = await kvGet(env, `league:${code}`);
  if (!league) return json({ error: "league not found" }, 404, env);
  // v1.10: the owner of record, not a KV copy that may predate a succession.
  let owner;
  try { ({ owner } = await ownerOfRecord(env, code, league)); } catch { return teardownIncomplete(env, "removal"); }
  if (uid !== owner) return json({ error: "only the league owner can remove members" }, 403, env);
  if (memberUid === owner) return json({ error: "the owner cannot be removed" }, 400, env);
  return removeMember(env, { ...league, owner }, memberUid, "kick");
}

/**
 * The one membership teardown, for a kick and for a member leaving. Fenced in
 * the registrar, idempotent, resumable from its intent.
 */
async function removeMember(env, league, memberUid, op) {
  const code = league.code;
  // Without atomic authority we cannot free the name, so we must not tear the
  // membership down and silently skip cleanup — fail closed (Slice A/C).
  if (!registrarEnabled(env)) return teardownIncomplete(env, "removal");

  const intentKey = kickIntentKey(code, memberUid);
  const priorIntent = await kvGet(env, intentKey);
  const existing = await kvGet(env, leagueMemberKey(code, memberUid));
  const legacyMember = (league.members || []).includes(memberUid);
  if (!existing && !legacyMember && !priorIntent) return json({ error: "member not found" }, 404, env);

  // 1 · Record the authorised removal intent (the durable retry context), with a
  // stable operation token so this kick owns its own teardown fence — reused
  // verbatim on every retry so it neither abandons nor duplicates its fence.
  const token = priorIntent?.token || crypto.randomUUID();
  await kvPut(env, intentKey, { op: priorIntent?.op || op, code, uid: memberUid, token, at: Date.now() });

  // 2 · Raise this kick's own DO teardown fence BEFORE any live teardown — the
  // atomic barrier that makes a concurrent /join or rename by this uid refuse
  // immediately (Slice A/B), owned by (kick, token) so no other operation can
  // lift it. Fail closed if it cannot be raised; the intent lets a retry re-raise.
  try { await registrarFenceMember(env, code, memberUid, priorIntent?.op || op, token); }
  catch { return teardownIncomplete(env, "removal"); }

  // 3 · Remove the LIVE membership. A crash here leaves the name still reserved
  // and the fence still up (over-reservation, safe) rather than a live member
  // with no registrar authority; the intent lets a retry finish.
  league.members = (league.members || []).filter((entry) => entry !== memberUid);
  if (league.names) delete league.names[memberUid];
  if (league.joinedAt) delete league.joinedAt[memberUid];
  const user = await kvGet(env, `user:${memberUid}`);
  if (user?.leagues?.includes(code)) {
    user.leagues = user.leagues.filter((entry) => entry !== code);
  }
  await Promise.all([
    kvPut(env, `league:${code}`, league),
    env.KV.delete(leagueMemberKey(code, memberUid)),
    user ? kvPut(env, `user:${memberUid}`, user) : Promise.resolve(),
  ]);

  // 4 · Release the name AND lift THIS kick's own fence, atomically. Idempotent,
  // so a retry after the membership is already gone still converges; if it cannot
  // complete, the intent and fence remain and the call is retryable.
  try { await registrarRelease(env, code, memberUid, priorIntent?.op || op, token); }
  catch { return teardownIncomplete(env, "removal"); }

  // 5 · Both sides done — clear the intent.
  await env.KV.delete(intentKey);
  return json({ ok: true, code, removed: memberUid }, 200, env);
}

/**
 * POST /league/leave { uid, code } — v1.10. ONE serialized league operation in
 * the registrar (departBegin … departEnd): only one departure per league at a
 * time, and the owner of record is decided there, atomically, never read back
 * from KV. An admin leaving hands the league to the LONGEST-STANDING staying
 * member — earliest join time, then nickname, then uid; a member already on
 * the way out is never chosen. The departing member's own fence is raised in
 * the same step, so a concurrent departure of the chosen heir waits (409,
 * retryable) and then runs against the new owner of record. An interrupted
 * leave resumes from its intent with the same token and the same decision.
 * The succession alert goes only after the removal completes, once, and only
 * if the heir is still the owner and still a member.
 */
async function leaveLeague(env, body) {
  const uid = String(body.uid || "").trim();
  const code = String(body.code || "").trim().toUpperCase();
  if (!uid || !code) return json({ error: "uid and code required" }, 400, env);
  const league = await kvGet(env, `league:${code}`);
  if (!league) return json({ error: "league not found" }, 404, env);
  if (!registrarEnabled(env)) return teardownIncomplete(env, "leave");
  const intentKey = kickIntentKey(code, uid);
  const intent = await kvGet(env, intentKey);
  if (intent && intent.op !== "leave") return json({ error: "this member is already being removed", retryable: true }, 409, env);
  if (!intent && !(await members(env, league)).some((member) => member.uid === uid)) {
    return json({ error: "member not found" }, 404, env);
  }
  const token = intent?.token || crypto.randomUUID();
  if (!intent) await kvPut(env, intentKey, { op: "leave", code, uid, token, at: Date.now() });
  const abandon = async () => { if (!intent) await env.KV.delete(intentKey); };
  let begun;
  try {
    begun = await registrarCall(env, code, "departBegin",
      { uid, token, kind: "leave", kvOwner: league.owner, roster: await allMemberRows(env, code), now: Date.now() });
  } catch { return teardownIncomplete(env, "leave"); }
  if (begun.busy) {
    await abandon();
    return json({ error: "someone else is leaving this league right now — try again in a moment", retryable: true }, 409, env);
  }
  if (begun.deferred) { await abandon(); return json({ error: "this league is being deleted" }, 409, env); }
  if (begun.sole) { await abandon(); return json({ error: "you're the only member — delete the league instead" }, 409, env); }
  // Mirror the decision before anything else, so KV readers converge on it.
  league.owner = begun.owner;
  await kvPut(env, `league:${code}`, league);
  const removed = await removeMember(env, league, uid, "leave");
  if (removed.status !== 200) return removed;          // lease kept: a retry resumes it
  try { await registrarCall(env, code, "departEnd", { token }); } catch { /* the lease expires */ }
  if (begun.heir) await announceSuccession(env, league, begun.heir, token);
  return json({
    ok: true, code, left: uid, owner: begun.owner,
    ...(begun.heir ? { succession: { owner: begun.heir, rule: "longest-standing member" } } : {}),
  }, 200, env);
}

/** The owner of record: the registrar's word, else the KV mirror. */
async function ownerOfRecord(env, code, league) {
  if (!registrarEnabled(env)) return { owner: league?.owner || "", departing: [] };
  return registrarCall(env, code, "owner", { kvOwner: league?.owner || "" });
}

/** Tell a new admin, once per departure — and never if it is no longer true. */
async function announceSuccession(env, league, heir, token) {
  const key = `notified:succession:${league.code}:${token}`;
  if (await env.KV.get(key)) return false;
  const record = await ownerOfRecord(env, league.code, league);
  if (record.owner !== heir || record.departing.includes(heir)) return false;
  if (!(await members(env, league)).some((member) => member.uid === heir)) return false;
  await env.KV.put(key, "1", { expirationTtl: SLATE_NOTICE_TTL_S });
  // A leave is a v1.10 trigger, so its alert is a new alert: 1.10 devices
  // only. A 1.9 heir is not pushed (the app shows them the admin controls).
  await pushToUids(env, [heir], SUCCESSION_MESSAGE, successionRoute(league.code), null, (record) => isV110Client(record));
  return true;
}

/**
 * POST /admin/round-slots — behind the migration secret.
 *   { action: "report", cutoff?, days? }  validate a cutoff (default: the
 *        configured one) and list the slots it produces over the next `days`
 *   { action: "name", slot, name }       set (or with "" / null, clear) a
 *        slot's display name — "Boxing Day round"
 */
async function roundSlotsAdmin(env, body) {
  if (!env.MIGRATION_SECRET || body.secret !== env.MIGRATION_SECRET) return json({ error: "forbidden" }, 403, env);
  const registry = normaliseRegistry(await kvGet(env, REGISTRY_KEY));
  if (body.action === "name") {
    const slot = String(body.slot || "");
    if (!isSlotKey(slot)) return json({ error: "slot must be a round slot id, e.g. r2026-12-25-we" }, 400, env);
    const name = body.name == null ? "" : String(body.name).trim();
    if (name.length > SLOT_NAME_MAX) return json({ error: `name must be ${SLOT_NAME_MAX} characters or fewer` }, 400, env);
    if (name) registry.names[slot] = name; else delete registry.names[slot];
    await kvPut(env, REGISTRY_KEY, registry);
    roundNames = registry.names;
    clearFixtureCache();
    return json({ ok: true, slot, name: name || null }, 200, env);
  }
  if (body.action === "report") {
    const now = Date.now();
    const all = await allFixtures(env, true);
    const cutoff = body.cutoff ? Date.parse(String(body.cutoff)) : cutoffFromEnv(env);
    if (!Number.isFinite(cutoff)) return json({ error: "no cutoff: pass one, or set ROUND_SLOTS_FROM" }, 400, env);
    const verdict = validateCutoff(all, cutoff);
    const { annotations } = assignSlots(all, registry, { cutoffMs: cutoff, nowMs: now });
    const days = Math.min(Math.max(Number(body.days) || 60, 1), 400);
    const slots = summariseSlots(all, annotations, registry.names)
      .filter((row) => row.first && Date.parse(row.first) <= now + days * 86400000);
    return json({
      ok: true, cutoff: new Date(cutoff).toISOString(), valid: verdict.ok,
      splitRounds: verdict.splitRounds, splitWindows: verdict.splitWindows,
      active: slotsCutoff(env, registry) === cutoff, slots,
      // The cutoff's standing as the worker last judged it, and why if off.
      status: registry.cutoff ? {
        ok: registry.cutoff.ok, locked: !!registry.cutoff.locked, judgedAt: new Date(registry.cutoff.at).toISOString(),
        reason: registry.cutoff.reason || null, splitRounds: registry.cutoff.splitRounds, splitWindows: registry.cutoff.splitWindows,
      } : null,
      // Every slot-era fixture that has no playable slot right now.
      unplayable: unplayableFixtures(all, annotations),
    }, 200, env);
  }
  return json({ error: "action must be report or name" }, 400, env);
}

// --- Admin: recovery-code reset -------------------------------------------
//
// A member who has lost BOTH their device and their recovery code is otherwise
// locked out for good — the code is the account's only credential and nothing
// stores a readable copy of it. This lets a maintainer mint them a fresh one.
// It is a RESET, never a disclosure of the old code: the old mapping is torn
// down in the same operation.
//
// Gated by its own secret (RECOVERY_ADMIN_SECRET) presented as a Bearer token,
// and idempotent on requestId so a lost response or a crash mid-way is safe to
// retry. The new code is DERIVED deterministically from (requestId, target
// uid), so a retry re-derives the same code and a second credential is
// impossible. Nothing but the recovery credential and one audit record is
// touched — picks, points, membership, nickname and history are left exactly
// as they were.
//
// KNOWN LIMITATION, inherent to the app today: this invalidates the recovery
// credential but does NOT revoke a device already signed in on the lost
// handset — device requests identify themselves by uid, with no server session
// to revoke. Resetting the code blocks new logins with the old code; it does
// not sign out a phone that is already in.

const RECOVERY_RESET_DOMAIN = "prem-oracle/recovery-reset/v1";
// 1.12.2: codes come from the 2,048-word list. A reset claimed from now on
// derives its code under v2 (a new domain, 11 bits a word); a claim started or
// completed before the change keeps v1 (the 49-word list), so a crashed reset
// resumed across the deploy writes the SAME code it would have before it and
// never leaves a second, orphan mapping. The version is never stored: it is
// recognised from the claim's own resume tag (whose domain is versioned too)
// or, for a completed replay, from which derivation the account's code is.
const RECOVERY_RESET_DOMAIN_V2 = "prem-oracle/recovery-reset/v2";
const RECOVERY_AUDIT_PREFIX = "recovery-reset:";
// A caller-generated UUID with valid version (1–5) and variant (8–b) nibbles,
// not merely 8-4-4-4-12 hex; and a league code in the app's own alphabet
// (makeCode: no I/O/0/1). exactNick is bounded to normNick()'s own 24, so an
// over-long value is refused rather than silently truncated into an "exact"
// match. The two free-text identifiers are length-bounded before use as keys.
const REQUEST_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LEAGUE_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
const MEMBER_UID_MAX = 128;
const EXACT_NICK_MAX = 24;
const EXACT_NICK_RAW_MAX = 256;
const RESUME_TAG_DOMAIN = "prem-oracle/recovery-reset-resume/v1";
const RESUME_TAG_DOMAIN_V2 = "prem-oracle/recovery-reset-resume/v2";
/**
 * The reset derivations. v2 for every new claim. Because a v2 claim's resume
 * tag is under the v2 resume domain, a build that predates it (a rollback to
 * 51e294aa) recomputes a v1 tag, finds a mismatch and refuses to resume (zero
 * mutation) instead of finishing the reset with a different (v1) code.
 */
const RESET_DERIVATIONS = {
  v1: { domain: RECOVERY_RESET_DOMAIN, resume: RESUME_TAG_DOMAIN, make: (bytes) => makeLegacyRecovery(bytes) },
  v2: { domain: RECOVERY_RESET_DOMAIN_V2, resume: RESUME_TAG_DOMAIN_V2, make: (bytes) => makeRecovery(bytes) },
};
const CURRENT_RESET_DERIVATION = "v2";

async function hmacSha256(secret, text) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(String(secret ?? "")),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
}

/** Length-aware constant-time compare, so a wrong secret leaks no timing. */
function safeEqual(a, b) {
  const enc = new TextEncoder();
  const ab = enc.encode(String(a ?? ""));
  const bb = enc.encode(String(b ?? ""));
  let diff = ab.length ^ bb.length;
  const len = Math.max(ab.length, bb.length);
  for (let i = 0; i < len; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

/**
 * The fresh code for a reset: three client-compatible words derived, not
 * randomised, from (requestId, target uid) — and KEYED BY THE ADMIN SECRET.
 *
 * HMAC-SHA-256 under RECOVERY_ADMIN_SECRET, not a plain hash, is the point: the
 * audit stores requestId and targetUid, so a plain hash of them would let
 * anyone who can read the audit recompute the live credential. Keying it by the
 * secret means the audit fields alone cannot reproduce the code. The output is
 * deterministic for a given (secret, requestId, uid), which is what makes a
 * retry idempotent and a second credential impossible while the secret holds.
 */
async function deriveRecoveryCandidate(secret, requestId, uid, version = CURRENT_RESET_DERIVATION) {
  const d = RESET_DERIVATIONS[version];
  const mac = await hmacSha256(secret, `${d.domain}\n${requestId}\n${uid}`);
  return d.make((n) => mac.subarray(0, n));
}

/**
 * A transient resume tag: HMAC-SHA-256 under the admin secret over a SEPARATE
 * domain and the same (requestId, uid). It is not the recovery candidate, not a
 * hash of it, and nothing that can reconstruct it — a different domain makes the
 * two HMACs independent. Stored on the started claim only, it lets a resume
 * detect a secret rotation (the recomputed tag will not match) and refuse
 * before deriving or writing any candidate. Removed at completion.
 */
async function deriveResumeTag(secret, requestId, uid, version = CURRENT_RESET_DERIVATION) {
  const mac = await hmacSha256(secret, `${RESET_DERIVATIONS[version].resume}\n${requestId}\n${uid}`);
  return Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function recoveryReset(env, request, body) {
  const deny = (status, error) => json({ error }, status, env, { "cache-control": "no-store" });
  // Unconfigured or unauthenticated is indistinguishable from a route that is
  // not here: no hint about whether a league or member exists.
  if (!env.RECOVERY_ADMIN_SECRET) return deny(404, "not found");
  const header = request.headers.get("authorization") || "";
  const presented = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!presented || !safeEqual(presented, env.RECOVERY_ADMIN_SECRET)) return deny(404, "not found");

  // Past authentication, every unexpected failure is contained here and
  // answered generically — a KV error must not escape to the route catch,
  // which would drop the no-store header and echo internal detail.
  try {
    const requestId = String(body.requestId || "").trim();
    const leagueCode = String(body.leagueCode || "").trim().toUpperCase();
    const memberUid = String(body.memberUid || "").trim();
    const exactNickRaw = body.exactNick == null ? "" : String(body.exactNick);
    // Identifiers are validated and bounded before any of them is used as a key.
    if (!REQUEST_ID_RE.test(requestId)) return deny(400, "invalid requestId");
    if (!LEAGUE_CODE_RE.test(leagueCode)) return deny(400, "invalid leagueCode");
    if (memberUid.length > MEMBER_UID_MAX) return deny(400, "invalid memberUid");
    if (exactNickRaw.length > EXACT_NICK_RAW_MAX) return deny(400, "invalid exactNick");
    const exactNick = exactNickRaw.trim();
    // Bounded to normNick()'s own 24: an over-long nick is refused, never
    // truncated into a match it was not.
    if (exactNick.length > EXACT_NICK_MAX) return deny(400, "invalid exactNick");
    if (!memberUid && !exactNick) return deny(400, "memberUid or exactNick required");

    const league = await kvGet(env, `league:${leagueCode}`);
    if (!league) return deny(404, "target not found");

    // Resolution is bounded to THIS league's own membership enumeration,
    // through the canonical helper — no key-schema assumptions reproduced here.
    const roster = await members(env, league);
    let target = null;
    if (exactNick) {
      const want = normNick(exactNick);
      const matches = roster.filter((m) => normNick(m.nick) === want);
      if (matches.length !== 1) return deny(404, "target not found"); // unknown, or ambiguous nick
      target = matches[0];
    }
    if (memberUid) {
      const byUid = roster.find((m) => m.uid === memberUid);
      if (!byUid) return deny(404, "target not found");
      if (target && target.uid !== byUid.uid) return deny(409, "uid and nickname disagree");
      target = byUid;
    }
    const uid = target.uid;

    // The account must genuinely exist and be coherent for restore — a
    // credential is reset, never invented or reconstructed. It must carry the
    // named league, and its current code, if any, must actually be its own.
    const user = await kvGet(env, `user:${uid}`);
    if (!user || typeof user !== "object") return deny(409, "target account is not restorable");
    if (!Array.isArray(user.leagues) || !user.leagues.includes(leagueCode)) {
      return deny(409, "target account is not restorable");
    }
    const currentCode = user.recovery || null;
    if (currentCode) {
      const owner = await kvGet(env, `recovery:${currentCode}`);
      if (owner && owner !== uid) return deny(409, "target credential is inconsistent");
    }

    // Idempotency: the audit record, keyed by requestId, is also the claim. A
    // second call with the same requestId but a different target is refused.
    const auditKey = `${RECOVERY_AUDIT_PREFIX}${requestId}`;
    const prior = await kvGet(env, auditKey);
    if (prior && (prior.leagueCode !== leagueCode || prior.targetUid !== uid)) {
      return deny(409, "requestId already used for a different target");
    }
    // The started claim's timestamp is stable across every resume and the
    // completion; only the run that finishes stamps completedAt.
    const startedAt = (prior && prior.startedAt) || new Date().toISOString();

    // Which derivation this operation uses (see RESET_DERIVATIONS). New claims
    // are v2. An incomplete claim whose resume tag is a v1 tag under the
    // current secret was started before 1.12.2: it finishes on v1, the code it
    // was always going to get. A completed op replays on whichever derivation
    // produced the account's current code. Each test is one HMAC, no I/O.
    let version = CURRENT_RESET_DERIVATION;
    if (prior && prior.status !== "completed" && prior.resumeTag
      && safeEqual(await deriveResumeTag(env.RECOVERY_ADMIN_SECRET, requestId, uid, "v1"), prior.resumeTag)) {
      version = "v1";
    }
    let candidate = await deriveRecoveryCandidate(env.RECOVERY_ADMIN_SECRET, requestId, uid, version);
    if (prior && prior.status === "completed" && candidate !== currentCode) {
      const legacy = await deriveRecoveryCandidate(env.RECOVERY_ADMIN_SECRET, requestId, uid, "v1");
      if (legacy === currentCode) { version = "v1"; candidate = legacy; }
    }
    // OWNERSHIP CHECK ON EVERY ATTEMPT — initial, resume and replay. A crash
    // right after the claim could let another account come to own the candidate
    // before the retry; writing over it would be a takeover.
    const holder = await kvGet(env, `recovery:${candidate}`);
    if (holder && holder !== uid) {
      return deny(409, "candidate collides with another account; retry with a new requestId");
    }

    const identity = {
      action: "recovery-reset", route: "/admin/recovery-reset", requestId,
      leagueCode, targetUid: uid, targetNick: target.nick, actor: "recovery-admin",
    };
    const success = (replayed) => json(
      { ok: true, requestId, leagueCode, memberUid: uid, recovery: candidate, replayed },
      200, env, { "cache-control": "no-store" });

    if (prior && prior.status === "completed") {
      // A completed replay is clean ONLY if the freshly derived candidate still
      // matches the account. A rotated secret makes it not — refuse rather than
      // mint a fresh, second credential. Both timestamps are left as they were.
      if (holder === uid && candidate === currentCode) return success(true);
      return deny(409, "operation cannot be replayed after a credential change");
    }
    if (prior) {
      // An incomplete op is resumed. Recompute the resume tag under the CURRENT
      // secret and constant-time compare it to the one stored at claim time,
      // BEFORE deriving or writing any candidate. A mismatch means the secret
      // was rotated since — refuse with zero mutation, which closes the window
      // where a crash between the mapping write and completion could otherwise
      // leave a second live credential.
      const tag = await deriveResumeTag(env.RECOVERY_ADMIN_SECRET, requestId, uid, version);
      if (!prior.resumeTag || !safeEqual(tag, prior.resumeTag)) {
        return deny(409, "operation cannot be safely resumed after a credential change");
      }
    } else {
      if (candidate === currentCode) {
        return deny(409, "candidate collides with the current code; retry with a new requestId");
      }
      // The started claim — written before any credential change — carries the
      // transient resume tag, and makes a same-requestId-different-target reuse
      // fail even across a crash.
      const resumeTag = await deriveResumeTag(env.RECOVERY_ADMIN_SECRET, requestId, uid, version);
      await kvPut(env, auditKey, { ...identity, status: "started", startedAt, resumeTag });
    }

    // Idempotent, crash-safe order — every step tolerates having run before.
    // New mapping first, so the account is reachable by the fresh code before
    // the old one is removed; no ordering leaves it unreachable.
    await kvPut(env, `recovery:${candidate}`, uid);
    // Remove the old mapping only if it is real, not the candidate, and still
    // this uid's — so a resume never deletes the new code or a mapping not ours.
    if (currentCode && currentCode !== candidate) {
      const owner = await kvGet(env, `recovery:${currentCode}`);
      if (owner === uid) await env.KV.delete(`recovery:${currentCode}`);
    }
    // Only the recovery field changes; every other byte carries through.
    if (user.recovery !== candidate) {
      user.recovery = candidate;
      await kvPut(env, `user:${uid}`, user);
    }
    // Finalise: required fields only — no resumeTag, no derivation material —
    // preserving the original startedAt and stamping completion.
    await kvPut(env, auditKey, { ...identity, status: "completed", startedAt, completedAt: new Date().toISOString() });

    return success(false);
  } catch {
    return deny(500, "server error");
  }
}

/**
 * The profile display name, and the leagues it should reach.
 *
 * A league nick starts as the profile name and can then be overridden per
 * league. "Anon" is not a name anybody chose — it is what the server falls back
 * to when it was told nothing — so a later profile name is allowed to replace
 * it. Anything else was chosen deliberately and is never touched.
 */
async function setProfile(env, body) {
  const uid = String(body.uid || "").trim();
  if (!uid) return json({ error: "uid required" }, 400, env);
  if (!String(body.nickname || "").trim()) return json({ error: "nickname required" }, 400, env);
  const nickname = normNick(body.nickname);
  const user = (await kvGet(env, `user:${uid}`)) || { nickname: "", leagues: [] };
  user.nickname = nickname;
  if (!user.recovery) user.recovery = await uniqueRecovery(env);
  // Persist the user (with its selected recovery) BEFORE publishing the lookup,
  // so a crash repairs rather than mints a second code (crash-idempotent).
  await kvPut(env, `user:${uid}`, user);
  if ((await kvGet(env, `recovery:${user.recovery}`)) !== uid) {
    await kvPut(env, `recovery:${user.recovery}`, uid);
  }

  const updated = [];
  const kept = [];
  const unconfirmed = []; // propagations whose commit outcome is unknown
  for (const code of user.leagues || []) {
    const member = await kvGet(env, leagueMemberKey(code, uid));
    if (!member) continue;
    if (member.nick && member.nick !== DEFAULT_NICK) { kept.push(code); continue; }
    // The member is still Anon here — propagate the profile name, but only once
    // the registrar confirms it is free in this league. Without atomic authority
    // (broken config, or the name already taken) we leave the Anon row untouched
    // rather than mint a duplicate (Slice A/D, A/B).
    if (!registrarEnabled(env)) { kept.push(code); continue; }
    const league = await kvGet(env, `league:${code}`);
    const roster = league ? await members(env, league) : [];
    let claim;
    try { claim = await registrarCall(env, code, "begin", { uid, nick: nickname, roster, now: Date.now() }); }
    catch { unconfirmed.push(code); continue; }
    // A teardown fence, an in-flight rename, a taken name, or a grant for the
    // wrong uid/name -> leave the Anon row untouched; never propagate over a
    // removal in progress (Slice A/B, A/D).
    if (claim.fenced || claim.inflight) { kept.push(code); continue; }
    if (!claim.ok || claim.taken || claim.uid !== uid || claim.norm !== normaliseJoinNick(nickname)) { kept.push(code); continue; }
    await kvPut(env, leagueMemberKey(code, uid), { ...member, nick: nickname });
    const commit = await resolveCommit(env, code, { uid, norm: claim.norm, fence: claim.fence,
      since: member.since || member.joinedAt || 0 });
    if (!commit) {
      // UNKNOWN even after a re-read: do NOT count it as propagated, and do NOT
      // restore a possibly-committed name. Leave the reservation + write so an
      // identical retry converges, and mark the call retryable (A/A).
      unconfirmed.push(code);
      continue;
    }
    if (!commit.committed) {
      // Definitive loss — cancel the rename reservation (the member stays
      // committed as Anon) and restore the Anon row; never a duplicate (Slice A/C).
      try { await registrarCall(env, code, "cancelRename", { uid, fence: claim.fence, now: Date.now() }); }
      catch { /* the reservation expires if this fails */ }
      const current = await kvGet(env, leagueMemberKey(code, uid));
      if (current && normaliseJoinNick(current.nick) === claim.norm) {
        await kvPut(env, leagueMemberKey(code, uid), { ...member });
      }
      kept.push(code);
      continue;
    }
    updated.push(code);
  }
  // The profile name itself is saved (idempotently). If any propagation's commit
  // outcome is unknown, the call is retryable so the client finishes propagation
  // — never a 200 that implies a name landed when its commit was never confirmed
  // (Slice A/A).
  if (unconfirmed.length) {
    return json({ error: "Your name was saved, but syncing it to a league did not confirm — please try again.",
      retryable: true, uid, nickname, updated, kept, unconfirmed, recovery: user.recovery }, 503, env);
  }
  return json({ ok: true, uid, nickname, updated, kept, recovery: user.recovery }, 200, env);
}

async function updateLeagueNick(env, body) {
  const uid = String(body.uid || "").trim();
  const code = String(body.code || "").trim().toUpperCase();
  if (!uid || !code) return json({ error: "uid and code required" }, 400, env);
  if (!String(body.nick || "").trim()) return json({ error: "nick required" }, 400, env);
  const nick = normNick(body.nick);
  const league = await kvGet(env, `league:${code}`);
  if (!league) return json({ error: "league not found" }, 404, env);
  const existing = await kvGet(env, leagueMemberKey(code, uid));
  const legacyMember = (league.members || []).includes(uid);
  if (!existing && !legacyMember) return json({ error: "member not found" }, 404, env);
  const since = existing?.since || league.joinedAt?.[uid] || Date.now();

  // A rename is a uniqueness contest exactly like a join, so it takes the same
  // atomic path: fail closed without the registrar, refuse a taken name with no
  // write, and only commit once the membership row carries the new name
  // (Slice A/A, A/D). Renaming to the name you already hold is idempotent.
  if (!registrarEnabled(env)) return registrarUnavailable(env);
  const roster = await members(env, league);
  const priorNick = existing?.nick ?? league.names?.[uid] ?? null;
  let begin;
  try { begin = await registrarCall(env, code, "begin", { uid, nick, roster, now: Date.now() }); }
  catch { return registrarUnavailable(env); }
  if (begin.fenced) {
    // A teardown of this member or league is in progress — refuse the rename
    // rather than write over a member being removed (Slice A/B).
    if (begin.scope === "league") return json({ error: "league not found" }, 404, env);
    return teardownIncomplete(env, "the rename");
  }
  if (begin.inflight) {
    // Another name change for this account is already in flight — do not
    // supersede it; retryable (Slice A/C).
    return teardownIncomplete(env, "the rename");
  }
  if (begin.taken) {
    return json({ error: begin.error || "That name is taken in this league", taken: true,
      suggestions: begin.suggestions || [] }, 409, env);
  }
  // The grant must be for the very uid + name we asked about (Slice A/D).
  if (!begin.ok || begin.uid !== uid || begin.norm !== normaliseJoinNick(nick)) return registrarUnavailable(env);

  // The registrar keeps the member committed under their CURRENT name and holds
  // the new name only as a separate reservation, so members() keeps showing the
  // old name until the rename commits — this KV write is invisible until then.
  await kvPut(env, leagueMemberKey(code, uid), { nick, since });
  // A legacy names[] override would otherwise shadow the member row.
  if (league.names && Object.prototype.hasOwnProperty.call(league.names, uid)) {
    delete league.names[uid];
    await kvPut(env, `league:${code}`, league);
  }
  // Commit with our fence.
  //   committed:true  -> the new name is adopted and the old one released.
  //   committed:false -> the rename definitively lost (taken / expired): CANCEL
  //     the reservation so the new name is freed, and restore the member's KV row
  //     to their still-committed name. The old name was never given up, so no
  //     duplicate can arise (Slice A/1, A/C).
  //   unknown after a safe re-read -> leave the reservation + KV row; the member
  //     stays committed under the old name (members() shows it) and an identical
  //     retry converges (Slice A/A).
  const commit = await resolveCommit(env, code, { uid, norm: begin.norm, fence: begin.fence, since });
  if (!commit) return registrarUnavailable(env);
  if (!commit.committed) {
    try { await registrarCall(env, code, "cancelRename", { uid, fence: begin.fence, now: Date.now() }); }
    catch { /* the reservation is only a bounded hold; it expires if this fails */ }
    const current = await kvGet(env, leagueMemberKey(code, uid));
    if (current && normaliseJoinNick(current.nick) === begin.norm) {
      await kvPut(env, leagueMemberKey(code, uid), { nick: normNick(priorNick ?? DEFAULT_NICK), since });
    }
    if (commit.taken) {
      return json({ error: "That name is taken in this league", taken: true,
        suggestions: commit.suggestions || [] }, 409, env);
    }
    return registrarUnavailable(env);
  }
  return json({ ok: true, code, uid, nick }, 200, env);
}

async function restore(env, body, request) {
  // Rate limits (restore_guard.js): every attempt is reserved BEFORE the lookup;
  // a success releases it, so only failures count. Without the registrar binding
  // (never in production) the route runs as it always did.
  let reservation = null;
  if (env.LEAGUE_REGISTRAR) {
    let guard;
    try {
      guard = await restoreGuardCall(env, "guardReserve", { ipKey: await restoreIpKey(request), now: Date.now() });
    } catch {
      // Fails closed: an unguarded restore is the thing this exists to stop.
      return json({ error: "Restore is unavailable right now. Please try again in a minute." }, 503, env,
        { "cache-control": "no-store", "retry-after": "60" });
    }
    // A tripped global cap is logged and recorded once, whether this request
    // is refused (it failed recently) or allowed (a clean address).
    for (const trip of guard.trips || []) if (trip?.firstTrip) await restoreGuardTripped(env, trip);
    if (guard.blocked) {
      const error = guard.blocked === "ip"
        ? "Too many tries with recovery codes. Please try again in an hour."
        : guard.scope === "minute"
          ? "Too many restore attempts right now. Please try again in a few minutes."
          : "Too many restore attempts right now. Please try again later.";
      return json({ error }, 429, env, { "cache-control": "no-store", "retry-after": String(guard.retryAfterS) });
    }
    reservation = guard.id;
  }
  const recovery = normRecovery(body.code);
  const uid = await kvGet(env, `recovery:${recovery}`);
  if (!uid) return json({ error: "recovery code not found" }, 404, env);
  if (reservation) {
    try { await restoreGuardCall(env, "guardRelease", { id: reservation }); } catch { /* counted as a failure; harmless */ }
  }
  const user = await kvGet(env, `user:${uid}`);
  return json({ ok: true, uid, nickname: user?.nickname || "", leagues: user?.leagues || [], recovery, picks: await userPicks(env, uid, { every: isV110Version(body.appVersion) }) }, 200, env);
}

async function restoreGuardCall(env, op, args) {
  const stub = env.LEAGUE_REGISTRAR.get(env.LEAGUE_REGISTRAR.idFromName(RESTORE_GUARD_NAME));
  const response = await stub.fetch("https://league-registrar/rpc", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, ...args }),
  });
  if (!response.ok) throw new Error(`restore guard ${op} failed: ${response.status}`);
  const data = await response.json();
  if (!data || typeof data !== "object" || (op === "guardReserve" && !data.blocked && !(data.ok && data.id))) {
    throw new Error(`restore guard ${op} malformed`);
  }
  return data;
}

/** A global cap tripped (once per scope and window): an error line for the
 *  Workers logs, and the last 50 trips kept in KV at ops:restore-guard:trips. */
const RESTORE_TRIPS_KEY = "ops:restore-guard:trips";
async function restoreGuardTripped(env, guard) { // guard = one trip: { scope, count }
  const entry = { at: new Date().toISOString(), scope: guard.scope, failures: guard.count };
  console.error(`ALERT restore-guard global cap tripped ${JSON.stringify(entry)}`);
  try {
    const prior = await kvGet(env, RESTORE_TRIPS_KEY);
    await kvPut(env, RESTORE_TRIPS_KEY, [...(Array.isArray(prior) ? prior : []), entry].slice(-50));
  } catch { /* the log line already went out */ }
}

async function getMe(env, url) {
  const uid = url.searchParams.get("uid") || "";
  const user = uid ? await kvGet(env, `user:${uid}`) : null;
  return json(user ? { uid, nickname: user.nickname, leagues: user.leagues || [], recovery: user.recovery } : { uid, leagues: [] }, 200, env);
}

async function getUserPicks(env, url) {
  const uid = url.searchParams.get("uid") || "";
  if (!uid) return json({ error: "uid required" }, 400, env);
  return json({ uid, picks: await userPicks(env, uid, { every: isV110Version(url.searchParams.get("appVersion")) }) }, 200, env);
}

async function savePick(env, body) {
  const uid = String(body.uid || "").trim();
  const matchId = String(body.matchId || "").trim();
  const p1 = Number(body.p1);
  const p2 = Number(body.p2);
  if (!uid || !matchId) return json({ error: "uid and matchId required" }, 400, env);
  // The id names its competition; anything unnamespaced is not ours to store.
  if (!competitionOfFixture(matchId)) return json({ error: "match not found" }, 404, env);
  let match;
  try { ({ match } = await findFixture(env, matchId)); }
  catch { return json({ error: "cannot verify match start; pick not saved" }, 503, env); }
  if (!match) return json({ error: "match not found" }, 404, env);
  if (!match.player1 || !match.player2) return json({ error: "players not confirmed" }, 403, env);
  if (!validFootballScore(p1, p2)) return json({ error: "invalid football score" }, 400, env);
  if (matchLocked(match, Date.now()))
    return json({ error: "predictions are locked" }, 403, env);
  if (!match.startAt) {
    return json({ error: "fixture start information is unavailable; pick not saved" }, 503, env);
  }
  await ensureUser(env, uid, body.nickname);
  // v1.10: one ordered writer per fixture, so two saves at the same instant
  // can never erase each other (the 1.9 read-modify-write could). Without the
  // binding (rollback), the old KV path.
  if (env.PICK_STORE) {
    const stub = env.PICK_STORE.get(env.PICK_STORE.idFromName(matchId));
    const response = await stub.fetch("https://pick-store/rpc", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "set", fixtureId: matchId, uid, p1, p2, ts: Date.now() }),
    });
    if (!response.ok) return json({ error: "pick not saved; please try again" }, 503, env);
    return json({ ok: true, matchId, p1, p2 }, 200, env);
  }
  const picks = (await kvGet(env, `picks:${matchId}`)) || {};
  picks[uid] = { p1, p2, ts: Date.now() };
  await kvPut(env, `picks:${matchId}`, picks);
  return json({ ok: true, matchId, p1, p2 }, 200, env);
}

async function savePushToken(env, body) {
  const uid = String(body.uid || "").trim();
  const token = String(body.token || "").trim();
  if (!uid || !token) return json({ error: "uid and token required" }, 400, env);
  await ensureUser(env, uid, body.nickname);
  const platform = String(body.platform || "ios").slice(0, 20);
  // v1.10 B7: the app reports its version (a 1.9 app reports none).
  const appVersion = validAppVersion(body.appVersion) ? body.appVersion : null;
  if (env.PREFS_STORE) {
    await prefsStoreClient(env, uid).call("token", { token, platform, ...(appVersion ? { appVersion } : {}) });
    return json({ ok: true }, 200, env);
  }
  const existing = await kvGet(env, `push:${uid}`);
  const kept = preferenceFields(existing);
  const record = {
    ...(isV110Version(appVersion) && !kept.alerts ? withAlerts(kept, migrateAlerts(existing || {})) : kept),
    token,
    platform,
    updatedAt: Date.now(),
  };
  if (appVersion) record.appVersion = appVersion;
  await kvPut(env, `push:${uid}`, record);
  return json({ ok: true }, 200, env);
}

/**
 * One RPC to the uid's PrefsStore — the single, ordered writer of push:<uid>.
 * Without the binding (rollback) every caller below falls back to direct KV.
 */
export function prefsStoreClient(env, uid) {
  const stub = env.PREFS_STORE.get(env.PREFS_STORE.idFromName(uid));
  return {
    async call(op, args = {}) {
      const response = await stub.fetch("https://prefs-store/rpc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ uid, op, ...args }),
      });
      if (!response.ok) throw new Error(`prefs-store ${op} failed: ${response.status}`);
      return response.json();
    },
  };
}

/** APNs said 410 for this token: forget the token, keep every choice. */
async function dropPushToken(env, uid, token) {
  if (env.PREFS_STORE) { await prefsStoreClient(env, uid).call("dropToken", { token: token || null }); return; }
  await env.KV.delete(`push:${uid}`);
}

async function erasePushRecord(env, uid) {
  if (env.PREFS_STORE) await prefsStoreClient(env, uid).call("erase");
  await env.KV.delete(`push:${uid}`);
}

/**
 * Everything on push:<uid> that is a CHOICE rather than a device fact.
 * Re-registering a device must never silently un-mute a competition, switch an
 * alert off, or bring back an offer the player already answered.
 */
function preferenceFields(record) {
  const out = { mute: Array.isArray(record?.mute) ? record.mute : [] };
  if (record?.reveal === true) out.reveal = true;
  if (record?.results === true) out.results = true;
  const offers = {};
  if (record?.offers?.reveal === true) offers.reveal = true;
  if (record?.offers?.results === true) offers.results = true;
  if (Object.keys(offers).length) out.offers = offers;
  if (Number.isFinite(record?.choiceAt)) out.choiceAt = record.choiceAt;
  if (record?.alerts && typeof record.alerts === "object") out.alerts = { ...record.alerts };
  // (appVersion is a DEVICE fact, not a choice: each registration states it,
  // and a registration that states none is a 1.9 app.)
  return out;
}

/** The prefs answer, GET and POST alike. Absent means off. */
function prefsBody(env, uid, record, v110 = false) {
  // v1.10 B7: a 1.10 client is answered with the per-type map (as stored, or
  // as it will be materialised: every type ON for a new player). A 1.9 client
  // gets exactly the v1.9 answer — default off, and no new field.
  const alerts = v110 ? (record?.alerts ? normaliseAlerts(record.alerts) : migrateAlerts(record || {})) : null;
  return {
    uid,
    registered: !!record?.token,
    mute: Array.isArray(record?.mute) ? record.mute : [],
    ...(alerts ? { alerts } : {}),
    reveal: alerts ? alerts.reveal : record?.reveal === true,
    results: alerts ? alerts.results : record?.results === true,
    offers: { reveal: record?.offers?.reveal === true, results: record?.offers?.results === true },
    // When the reveal/results choice was last made (client clock, clamped).
    // A client never lets an answer older than its own latest choice untick a box.
    updatedAt: Number.isFinite(record?.choiceAt) ? record.choiceAt : 0,
    competitions: COMPETITION_CODES
      .filter((code) => competitionConfigured(env, code))
      .map((code) => ({ code, name: COMPETITIONS[code].name })),
  };
}

// Per-competition notification preferences. Midweek Champions League nights and
// Saturday Championship cards must never erode the Premier League core, so a
// member can mute a whole competition without losing the others.
//
// v1.9: two independent, default-off alerts ride the same record — `reveal`
// (mates' picks revealed) and `results` (matchday results) — plus the one-time
// in-context offers, stored here so an answer survives a reinstall or restore.
// Reminder consent is never read or written by either.
async function setNotificationPrefs(env, body) {
  const uid = String(body.uid || "").trim();
  if (!uid) return json({ error: "uid required" }, 400, env);
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;
  if (!["mute", "reveal", "results", "offers", "alerts"].some(has)) {
    return json({ error: "nothing to change: send mute, reveal, results, alerts or offers" }, 400, env);
  }
  if (has("alerts")) {
    const read = readAlertsBody(body.alerts);
    if (read.error) return json({ error: read.error }, 400, env);
  }
  if (has("mute")) {
    if (!Array.isArray(body.mute)) return json({ error: "mute must be an array of competition codes" }, 400, env);
    const unknown = body.mute.filter((code) => !isCompetition(code));
    if (unknown.length) return json({ error: `unknown competition: ${unknown[0]}` }, 400, env);
  }
  for (const key of ["reveal", "results"]) {
    if (has(key) && typeof body[key] !== "boolean") return json({ error: `${key} must be true or false` }, 400, env);
  }
  if (has("appVersion") && !validAppVersion(body.appVersion)) return json({ error: "appVersion must look like 1.10.0" }, 400, env);
  const v110 = isV110Version(body.appVersion) || has("alerts");
  if (has("updatedAt") && (typeof body.updatedAt !== "number" || !Number.isFinite(body.updatedAt))) {
    return json({ error: "updatedAt must be a number (ms)" }, 400, env);
  }
  if (has("offers")) {
    const offers = body.offers;
    if (!offers || typeof offers !== "object" || Array.isArray(offers)
      || Object.entries(offers).some(([k, v]) => !["reveal", "results"].includes(k) || typeof v !== "boolean")
      || !Object.values(offers).some((v) => v === true) && !has("reveal") && !has("results") && !has("mute") && !has("alerts")) {
      return json({ error: "offers may only mark reveal or results as answered (true)" }, 400, env);
    }
  }
  // A record without a token is created on purpose: a choice made before APNs
  // registration (or on the web) must still be there when the token arrives.
  const change = {};
  for (const key of ["mute", "reveal", "results", "offers", "alerts", "updatedAt", "appVersion"]) if (has(key)) change[key] = body[key];
  if (env.PREFS_STORE) {
    const { record, stale, previous } = await prefsStoreClient(env, uid).call("prefs", { body: change });
    await countSwitchEvents(env, previous, record);
    return json({ ok: true, stale: !!stale, ...prefsBody(env, uid, record, v110) }, 200, env);
  }
  // Rollback path only (no PREFS_STORE binding): best-effort read-modify-write.
  const existing = (await kvGet(env, `push:${uid}`)) || {};
  const { record: next, stale } = applyPrefs({ ...existing, ...preferenceFields(existing) }, change);
  await kvPut(env, `push:${uid}`, next);
  await countSwitchEvents(env, existing, next);
  return json({ ok: true, stale, ...prefsBody(env, uid, next, v110) }, 200, env);
}

/**
 * v1.10 opt-out tracking: anonymous, APPROXIMATE switch-event counts — one per
 * type turned off (or on) per write, per UTC day. Not unique players. The key
 * carries the type and the day and nothing else — no uid, no league — and a
 * failure here never fails the player's change. KV read-modify-write: two
 * switches in the same instant can count once.
 */
async function countSwitchEvents(env, before, after) {
  try {
    const { off, on } = alertTransitions(before || {}, after || {});
    const day = utcDay(Date.now());
    for (const [keyOf, types] of [[switchOffEventKey, off], [switchOnEventKey, on]]) {
      for (const type of types) {
        const key = keyOf(type, day);
        const n = Number(await env.KV.get(key)) || 0;
        await env.KV.put(key, String(n + 1));
      }
    }
  } catch { /* counting is best-effort */ }
}

/**
 * POST /admin/alert-switch-events — behind the migration secret. The anonymous
 * switch-event counts (approximate; not unique players), by type and UTC day.
 */
async function alertSwitchEventsAdmin(env, body) {
  if (!env.MIGRATION_SECRET || body.secret !== env.MIGRATION_SECRET) return json({ error: "forbidden" }, 403, env);
  const events = {};
  for (const [prefix, side] of [["alertswitch:off:", "switchedOff"], ["alertswitch:on:", "switchedOn"]]) {
    for (const key of await listAllKeys(env, prefix)) {
      const [type, day] = key.slice(prefix.length).split(":");
      events[type] ??= { switchedOff: {}, switchedOn: {} };
      events[type][side][day] = Number(await env.KV.get(key)) || 0;
    }
  }
  return json({ ok: true, measure: "switch events (approximate)", note: SWITCH_EVENTS_NOTE, types: ALERT_TYPES, events }, 200, env);
}

/**
 * POST /admin/alerts — behind the migration secret.
 *   { action: "migrate", cursor? }   the v1.10 preference backfill over every
 *                                    push:<uid> with a token (resumable)
 */
async function alertsAdmin(env, body) {
  if (!env.MIGRATION_SECRET || body.secret !== env.MIGRATION_SECRET) return json({ error: "forbidden" }, 403, env);
  if (body.action === "migrate") {
    const page = await env.KV.list({ prefix: "push:", cursor: body.cursor || undefined, limit: 200 });
    let migrated = 0;
    for (const key of page.keys) {
      const uid = key.name.slice("push:".length);
      if (env.PREFS_STORE) {
        const out = await prefsStoreClient(env, uid).call("migrateAlerts");
        if (out.migrated) migrated++;
        continue;
      }
      const record = await kvGet(env, key.name);
      if (!record?.token || record.alerts || !isV110Client(record)) continue;
      await kvPut(env, key.name, withAlerts(record, migrateAlerts(record)));
      migrated++;
    }
    return json({ ok: true, migrated, cursor: page.list_complete ? null : page.cursor }, 200, env);
  }
  return json({ error: "action must be migrate (switch-event counts: /admin/alert-switch-events)" }, 400, env);
}

async function getNotificationPrefs(env, url) {
  const uid = url.searchParams.get("uid") || "";
  if (!uid) return json({ error: "uid required" }, 400, env);
  const record = env.PREFS_STORE
    ? (await prefsStoreClient(env, uid).call("get")).record
    : await kvGet(env, `push:${uid}`);
  return json(prefsBody(env, uid, record, isV110Version(url.searchParams.get("appVersion"))), 200, env,
    { "cache-control": "private, no-store" });
}

// Migration control surface. Secret-gated, and deliberately not wired to any
// automatic trigger: a stage only ever runs because somebody asked for it.
/**
 * The slate-index backfill, behind the migration secret.
 *
 * Deliberately manual and deliberately NOT called from the cron. Every slate
 * published before the index existed has no key, so the index has to be
 * reconciled once and PROVED before the notification bindings are enabled —
 * an unverified index means some leagues silently get no reminders at all.
 *
 *   { action: "verify" }   read-only; the ship gate
 *   { action: "repair" }   writes missing keys, removes stale ones, re-verifies
 *
 * Both are resumable via `cursor` and safe to run again.
 */
async function slateIndexAdmin(env, body) {
  if (!env.MIGRATION_SECRET || body.secret !== env.MIGRATION_SECRET) {
    return json({ error: "forbidden" }, 403, env);
  }
  // A continuation is NOT merely a cursor: each direction carries a cursor, the
  // key it stopped on and how far into that slate's fixture list it got, PLUS
  // whether it has finished. Dropping the done flags is how a completed
  // direction silently restarts on the next operator request, so the whole
  // `resume` object is passed straight back in.
  //
  // `limit` and `maxOps` are clamped to server constants: a request body may
  // ask for less work, never for more.
  if (body.action === "verify") {
    // Verification is a CHAIN. It continues unless the caller explicitly
    // restarts it, and only a chain that ran from the start of both prefixes
    // can report ready.
    return json({ ok: true, ...(await verifySlateIndex(env, {
      restart: body.restart === true, at: Date.now(),
      limit: body.limit, maxOps: body.maxOps,
    })) }, 200, env);
  }
  if (body.action === "repair") {
    // Repair does NOT verify afterwards — a fresh full verification is
    // unbounded. It invalidates the chain, and the operator runs verify with
    // restart:true when the repair reports done.
    const resume = body.resume || {};
    return json({ ok: true, ...(await repairSlateIndex(env, {
      forward: resume.forward ?? null,
      reverse: resume.reverse ?? null,
      forwardDone: resume.forwardDone === true,
      reverseDone: resume.reverseDone === true,
      limit: body.limit,
      maxOps: body.maxOps,
    })) }, 200, env);
  }
  if (body.action === "cleanup-orphans") {
    // Its own action, so neither verify nor repair can reach it. What it may
    // delete is fixed in AUTHORISED_CLEANUPS at deploy time: the request names
    // an id and repeats the list, and both have to match the code before any
    // KV is touched. Nothing here can widen that — no table override is passed,
    // and there is no request field that could supply one. A refusal of the
    // whole request is a 400 and writes nothing.
    try {
      return json({ ok: true, ...(await cleanupOrphanSlates(env, {
        id: body.id,
        allow: body.allow,
        maxOps: body.maxOps,
      })) }, 200, env);
    } catch (error) {
      if (error instanceof CleanupRefused) return json({ error: String(error.message) }, 400, env);
      throw error;
    }
  }
  return json({ error: "action must be verify, repair or cleanup-orphans" }, 400, env);
}

async function migrationAdmin(env, body) {
  if (!env.MIGRATION_SECRET || body.secret !== env.MIGRATION_SECRET) {
    return json({ error: "forbidden" }, 403, env);
  }
  if (body.action === "status") return json({ ok: true, ...(await readMigration(env)) }, 200, env);
  if (body.action === "rollback") return json({ ok: true, ...(await rollback(env)) }, 200, env);
  if (body.action !== "run") return json({ error: "action must be status, run or rollback" }, 400, env);
  try {
    const result = await runStage(env, String(body.stage || ""), { commit: body.commit === true });
    clearFixtureCache();
    return json({ ok: true, ...result }, 200, env);
  } catch (error) {
    return json({ error: String(error?.message || error) }, 400, env);
  }
}

// A draft is the host's private working copy: it is reported so their own
// picker can reopen on it, but it is never presented as this week's slate.
const publicSlate = (slate, period, pool = null) => {
  if (!slate || !isPublishedSlate(slate)) return null;
  const lockAt = slateLockAt(slate, pool);
  const chain = slateVersions(slate);
  return {
    period,
    matchweek: Number(period) || null,
    status: slateStatus(slate),
    mode: slate.mode,
    fixtureIds: slate.fixtureIds,
    count: slate.fixtureIds.length,
    ruleSource: slate.ruleSource || null,
    setBy: slate.setBy || null,
    lockedAt: slate.lockedAt || null,
    publishedAt: slate.publishedAt || null,
    amendedAt: slate.amendedAt || null,
    snapshot: slate.snapshot || null,
    autoPicked: slate.autoPicked === true,
    // The version chain, so the app can offer "Edit line-up" and say when the
    // line-up stops being editable.
    version: slateVersion(slate),
    versionCount: chain.length,
    changed: chain[chain.length - 1]?.changed || null,
    lockAt: lockAt == null ? null : new Date(lockAt).toISOString(),
    locked: lockAt != null && Date.now() >= lockAt,
  };
};

const publicDraft = (slate, period) => (isDraftSlate(slate) ? {
  period,
  status: "draft",
  mode: slate.mode,
  fixtureIds: slate.fixtureIds,
  count: slate.fixtureIds.length,
  savedAt: slate.savedAt || null,
} : null);

/**
 * What the picker opens on for a period.
 *
 * Two different kinds of carry-over, and they are not the same thing:
 *
 * - Within the period, the host's own DRAFT carries actual fixtures. Those are
 *   re-validated against the pool as it stands now, because a fixture can be
 *   postponed — or, in a mixed league, rescheduled clean out of the window —
 *   between saving a draft and coming back to it. Anything that has gone is
 *   returned as explicitly `unavailable` with a reason rather than silently
 *   dropped from the selection.
 * - Across periods, last week's SETTINGS carry: the count the host actually
 *   played, not its fixtures, which by definition belong to a week that is over.
 */
async function pickerPreload(env, league, period, pool, stored) {
  const bounds = effectiveFixtureCount(league, pool.length);
  const base = { min: bounds.min, max: bounds.max, poolSize: pool.length };
  const withCount = (count) => Math.max(bounds.min, Math.min(count, bounds.max));
  if (isPublishedSlate(stored)) {
    return { ...base, count: withCount(stored.fixtureIds.length), source: "published", fixtureIds: stored.fixtureIds, unavailable: [] };
  }
  if (isDraftSlate(stored)) {
    const carried = preloadSelection(stored.fixtureIds, pool);
    return { ...base, count: bounds.default, source: "draft", ...carried };
  }
  const empty = { ...base, count: bounds.default, source: "none", fixtureIds: [], unavailable: [] };
  if (!slateAware(league)) return empty;
  const slates = await readSlates(env, league.code);
  const earlier = Object.keys(slates)
    .filter((key) => comparePeriods(key, period) < 0)
    .sort(comparePeriods)
    .pop();
  if (!earlier) return empty;
  return {
    ...base,
    count: withCount(slates[earlier].fixtureIds.length),
    source: "lastWeek",
    from: earlier,
    fixtureIds: [],
    unavailable: [],
  };
}

// --- v1.9 build 38: the settled-week cache ------------------------------------
//
// One KV record per league+week, written only once the week is complete. It
// holds the computed week WITH the reveal, so it is server-side data only: the
// member check runs on every request and the reveal is sent to members alone,
// `private, no-store`. Never the Cache API — that keys on the URL, uid and all.

const ROUND_CACHE_VERSION = 1;
const ROUND_CACHE_TTL_S = 7 * 24 * 60 * 60;
const roundCacheKey = (code, period) => `roundcache:${code}:${period}`;

/** Everything a settled week's answer is computed from, apart from picks (locked). */
export function roundFingerprint(period, roundFixtures, slate, memberList) {
  return JSON.stringify([
    String(period),
    (roundFixtures || []).map((match) => [String(match.id), normaliseResult(match) || null, !!isVoided(match),
      String(match.status || ""), match.lockAt || match.startAt || null]),
    slate ? [slate.status || null, slate.version ?? null, (slate.fixtureIds || []).map(String)] : null,
    (memberList || []).map((member) => [member.uid, member.since || 0]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
  ]);
}

/** Every { uid, nick } in a week's answer gets the member's CURRENT name. */
export function relabelNicks(value, nicks) {
  if (Array.isArray(value)) return value.map((entry) => relabelNicks(entry, nicks));
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, entry] of Object.entries(value)) out[key] = relabelNicks(entry, nicks);
  if (typeof out.uid === "string" && "nick" in out && nicks.has(out.uid)) out.nick = nicks.get(out.uid);
  return out;
}

function slotLabelsFor(league, byPeriod) {
  if (!isMixedLeague(league)) return {};
  const labels = {};
  for (const [period, list] of byPeriod) if (isSlotKey(period)) labels[period] = periodTitleFor(league, period, null, list);
  return Object.keys(labels).length ? { periodLabels: labels } : {};
}

async function openSlotsFor(env, league, byPeriod, currentPeriod, currentStored, nowMs) {
  if (!isMixedLeague(league)) return [];
  const out = [];
  for (const [period, list] of byPeriod) {
    if (!isSlotKey(period)) continue;
    const pool = selectablePool(period, list);
    if (!pool.length) continue;
    const kicks = pool.map(kickoffMs).filter(Number.isFinite);
    const first = Math.min(...kicks);
    const last = Math.max(...kicks);
    if (first > nowMs + ADMIN_HORIZON_MS) continue;
    if (first <= nowMs && roundComplete(list)) continue;
    if (last < nowMs - PODIUM_LOOKBACK_MS) continue;
    const stored = String(period) === String(currentPeriod) ? currentStored : await kvGet(env, slateKey(league.code, period));
    const published = isPublishedSlate(stored) ? stored : null;
    out.push({
      period,
      label: periodTitleFor(league, period, null, pool),
      competitions: [...new Set(pool.map((match) => competitionOfFixture(match.id)))].sort(),
      firstKickoff: new Date(first).toISOString(),
      lastKickoff: new Date(last).toISOString(),
      autoPickAt: new Date(first - AUTO_PICK_LEAD_MS).toISOString(),
      poolSize: pool.length,
      autoPickCount: autoPickCount(league, period, pool),
      fixtureIds: pool.map((match) => String(match.id)),
      published: !!published,
      autoPicked: published?.autoPicked === true,
      count: published ? published.fixtureIds.length : null,
      locked: first <= nowMs,
    });
  }
  return out.sort((a, b) => comparePeriods(a.period, b.period));
}

async function state(env, url) {
  // ONE timestamp for the whole response. Gating fixture A at 14:59:59 and
  // fixture B at 15:00:00 inside the same answer would make the reveal depend
  // on how far down the list a fixture happened to sit.
  const serverNow = Date.now();
  const code = String(url.searchParams.get("code") || "").toUpperCase();
  const viewer = String(url.searchParams.get("uid") || "");
  const league = await kvGet(env, `league:${code}`);
  if (!league) return json({ error: "league not found" }, 404, env);
  const competitions = leagueCompetitions(league);
  const mixed = isMixedLeague(league);
  const plan = leagueFixturePlan(league);
  const keyOf = leaguePeriodOf(league);
  const periodParam = url.searchParams.get("period") ?? url.searchParams.get("md");
  const roundOnly = periodParam != null && String(periodParam).trim() !== "";
  // v1.10 Option B: a request with no appVersion is a 1.9 app. In a mixed
  // league whose rounds are on slots it is shown Tuesday–Monday weeks made of
  // those slots (display only), and never a field only 1.10 can read.
  const legacyClient = !isV110Version(url.searchParams.get("appVersion"));
  const roundPeriod = roundOnly ? String(periodParam).trim() : null;
  // Each competition's fixtures already carry their own results, so the union
  // below is a union of results:PL and results:ELC by construction.
  // v1.9 build 38: the independent reads go out together rather than one after
  // another — and a round request also fetches its cached settled week.
  const [matchList, memberList, roundStored, roundCached] = await Promise.all([
    leagueFixtures(env, league),
    members(env, league),
    roundOnly && slateAware(league) ? kvGet(env, slateKey(code, roundPeriod)) : null,
    roundOnly ? kvGet(env, roundCacheKey(code, roundPeriod)) : null,
  ]);
  const byPeriod = poolByPeriod(matchList, league);

  const asCompleted = (list) => list
    .map((match) => ({
      id: match.id,
      startMs: Date.parse(match.lockAt || match.startAt) || 0,
      result: normaliseResult(match),
      voided: isVoided(match),
      matchday: match.matchday,
      period: keyOf(match),
    }))
    .filter((match) => match.result || match.voided);

  // A request for one week reads one week. It used to read a pick record for
  // every fixture in the season — 932 on a mixed league — to answer a question
  // about six of them, which is most of a 1,000-subrequest budget spent on
  // rows that get thrown away.
  const roundSlate = isPublishedSlate(roundStored) ? roundStored : null;
  const roundPool = roundOnly ? (byPeriod.get(roundPeriod) || []) : [];
  const roundFixtures = roundOnly ? slateFixtures(roundSlate, roundPool) : [];

  const completed = asCompleted(roundOnly ? roundPool : matchList);

  const rule = leagueWeeklyRule(league);
  const identity = {
    competitions,
    competitionNames: competitions.map((entry) => COMPETITIONS[entry].name),
    mixed,
    weeklyRule: { method: rule.method, competitionScope: rule.competitionScope, count: rule.count },
    weeklyRuleSource: rule.source,
    setAndForget: isSetAndForget(rule),
    fixtureMode: plan.mode,
    fixtureLimit: plan.limit,
    // Retained for clients that predate the competitions array.
    competition: competitions[0],
    competitionName: COMPETITIONS[competitions[0]].name,
    customMix: plan.mode === "limited",
  };

  if (roundOnly && legacyClient && mixed && isWindowKey(roundPeriod)) {
    const periods = compatPeriodsOf(byPeriod.keys(), roundPeriod);
    if (periods) {
      return compatWeekRound(env, { code, league, week: roundPeriod, periods, byPeriod, memberList, viewer, serverNow, asCompleted, mixed });
    }
  }

  if (roundOnly) {
    const period = roundPeriod;
    const stored = roundStored;
    const slate = roundSlate;
    const pool = roundPool;
    /**
     * Mates' Picks is ADDITIVE and nothing more.
     *
     * Released 1.6.4 clients call this endpoint without a uid at all, so an
     * unsigned or unrecognised request is a normal request — it gets the whole
     * round response it has always got, minus a field it has never seen. The
     * membership rule guards the new field; it is not a new door on the old one,
     * and it never turns a legacy call into a 403.
     */
    const viewerIsMember = !!viewer && memberList.some((member) => member.uid === viewer);
    // A settled week is served from its cached record when nothing it was
    // computed from has changed since. The fingerprint is recomputed from this
    // request's own reads, so a corrected result, an amended slate, or anyone
    // joining, leaving or being removed recomputes the week. Names are never
    // taken from the record: serveRound puts the live ones back.
    const fingerprint = roundFingerprint(period, roundFixtures, slate, memberList);
    const serveRound = (computed) => {
      // A 1.9 app is answered without the fields only 1.10 reads (Option B).
      const body = legacyClient ? forLegacyClient(computed) : computed;
      const nicks = new Map(memberList.map((member) => [member.uid, member.nick]));
      const { reveal, ...open } = relabelNicks(body, nicks);
      const live = { ...open, code, name: league.name, owner: league.owner, ...identity };
      return viewerIsMember
        ? json({ ...live, ...(reveal ? { reveal } : {}) }, 200, env, { "cache-control": "private, no-store" })
        : json(live, 200, env);
    };
    if (roundCached?.v === ROUND_CACHE_VERSION && roundCached.fp === fingerprint && roundCached.body) {
      return serveRound(roundCached.body);
    }
    const picks = withoutStalePicks(
      await allPicks(env, [...new Set([...roundFixtures, ...pool].map((match) => match.id))]), pool);
    const scoped = applySlates(completed.filter((match) => match.period === period),
      slate ? { [period]: slate } : {});
    // Ordered by the full tie-break, ranked on points alone — see withSharedRank.
    const table = withSharedRank(computeTable(memberList, scoped, picks));
    const body = {
      code,
      name: league.name,
      owner: league.owner,
      ...identity,
      period,
      matchday: Number(period) || null,
      windowLabel: mixed ? windowLabel(period) : null,
      // v1.10: a round slot's name ("Weekend round · 26–27 Dec").
      slotLabel: isSlotKey(period) ? periodTitleFor(league, period, null, pool) : null,
      poolSize: selectablePool(period, pool).length,
      slate: publicSlate(slate, period, pool),
      draft: publicDraft(stored, period),
      preload: await pickerPreload(env, league, period, selectablePool(period, pool), stored),
      table,
      status: roundStatus(roundFixtures),
      complete: roundComplete(roundFixtures),
      winners: roundWinners(memberList, roundFixtures, picks),
      podium: computePodium(memberList, roundFixtures, picks),
      // Mates' Picks rides on the picks this branch has already read to score
      // the table, so the whole feature costs no additional KV read. The viewer
      // is checked against the CURRENT membership list: someone who was removed
      // is no longer in it, and never was is the same answer. Anyone else is
      // simply not sent the field — `includePicks` below is the second lock on
      // the same door, so a mistake here still cannot serialize a prediction.
      // Built for every request now (it is only ever SENT to a member — see
      // serveRound), so the cached week can answer members and non-members.
      ...({
        reveal: buildRoundReveal({
          fixtures: roundFixtures,
          picksByMatch: picks,
          members: memberList,
          serverNow,
          includePicks: true,
        }),
      }),
      // Only the answer that actually carries other people's predictions is
      // withheld from shared caches. A response without the field is the same
      // public round data it has always been, with the headers it always had.
    };
    if (body.complete === true) {
      // Settled: immutable until something in the fingerprint changes.
      try {
        await env.KV.put(roundCacheKey(code, period),
          JSON.stringify({ v: ROUND_CACHE_VERSION, fp: fingerprint, body }),
          { expirationTtl: ROUND_CACHE_TTL_S });
      } catch { /* the next request simply computes it again */ }
    }
    return serveRound(body);
  }

  const slates = slateAware(league) ? await readSlates(env, code) : {};
  const scopedFixtures = applySlates(matchList.map((match) => ({ ...match, period: keyOf(match) })), slates);
  const scopedCompleted = applySlates(completed, slates);
  // "Current" is the earliest period still to be played. Window keys sort
  // chronologically as strings; matchweek numbers need numeric comparison —
  // comparePeriods is the shared ordering the period abstraction exposes.
  const currentPeriod = earliestUnplayedPeriod(scopedFixtures, comparePeriods);
  const currentFixtures = currentPeriod == null ? [] : scopedFixtures.filter((match) => match.period === currentPeriod);
  const currentPool = currentPeriod == null ? [] : (byPeriod.get(currentPeriod) || []);
  const currentStored = currentPeriod != null && slateAware(league)
    ? await kvGet(env, slateKey(code, currentPeriod))
    : null;
  // The CURRENT period's slate is read directly rather than taken from the
  // listing above. KV.list is eventually consistent — it can lag a write by up
  // to a minute — and a host who has just published must not be told their
  // league is still waiting on them, nor be offered the picker again. The
  // listing is still right for every settled week, which is all the scoring
  // paths below use it for.
  const currentPublished = isPublishedSlate(currentStored)
    ? currentStored
    : (currentPeriod == null ? null : slates[currentPeriod] || null);

  // What this league is currently asking its members to predict, and what it
  // has ever stopped asking. My Predictions needs both: a pick is hidden only
  // when an amendment dropped its fixture AND no league still lists it, and
  // neither half is derivable from a slate's latest state alone — "dropped"
  // only exists in the version deltas.
  const allPublished = { ...slates };
  if (currentPeriod != null && isPublishedSlate(currentStored)) allPublished[currentPeriod] = currentStored;
  const lineupFixtureIds = [];
  const droppedFixtureIds = new Set();
  for (const slate of Object.values(allPublished)) {
    for (const id of slate.fixtureIds || []) lineupFixtureIds.push(String(id));
    for (const entry of slateVersions(slate)) {
      for (const id of entry.changed?.removed || []) droppedFixtureIds.add(String(id));
    }
  }
  const lineup = [...new Set(lineupFixtureIds)];
  // A fixture dropped and later re-added is not dropped: the league is asking
  // for it again, and the member's original pick stands.
  const dropped = [...droppedFixtureIds].filter((id) => !lineup.includes(id));
  // The picks the season answer reads — kicked-off fixtures and the line-up —
  // from the competition's snapshot where it is still true, live where it is
  // not (season_snapshot.js). Read after the line-up is known; nothing above
  // this line reads picks.
  const picks = withoutStalePicks(await seasonPicksFor(env, league, matchList, lineup, serverNow), matchList);
  // ONE aggregation pass. `wins` has always been the gold count, so it is
  // derived from these totals rather than walked for a second time — running
  // both was the same season twice for the same answer.
  const medals = computePodiumTotals(memberList, matchList, picks, slates, keyOf);
  const body = {
    code,
    name: league.name,
    owner: league.owner,
    ...identity,
    currentPeriod,
    currentMatchday: currentPeriod == null ? null : (Number(currentPeriod) || null),
    currentWindowLabel: mixed && currentPeriod ? windowLabel(currentPeriod) : null,
    currentSlotLabel: isSlotKey(currentPeriod) ? periodTitleFor(league, currentPeriod, null, currentPool) : null,
    // v1.10 C5: the server's name for every round slot this league has — the
    // app never derives one from a weekday. Absent with slots off.
    ...slotLabelsFor(league, byPeriod),
    // v1.10: every round slot still to start inside the admin horizon (or under
    // way and unsettled), so an admin can set several in one visit and members
    // can see more than one open round at once.
    openSlots: await openSlotsFor(env, league, byPeriod, currentPeriod, currentStored, serverNow),
    currentPoolSize: currentPool.length,
    currentFixtureCount: effectiveFixtureCount(league, currentPool.length),
    currentMatchdayStatus: currentPeriod == null ? "complete" : roundStatus(currentFixtures),
    currentMatchdayHasResults: currentFixtures.some((match) => !!normaliseResult(match)),
    currentSlate: currentPeriod == null ? null : publicSlate(currentPublished, currentPeriod, currentPool),
    currentDraft: currentPeriod == null ? null : publicDraft(currentStored, currentPeriod),
    // The launch decision tree turns on exactly this: is there a published
    // slate for the current period, or is the league still waiting on one?
    awaitingPublish: currentPeriod != null && !currentPublished,
    lineupFixtureIds: lineup,
    droppedFixtureIds: dropped,
    table: computeTableWithMovement(memberList, scopedCompleted, picks, { shareTies: !legacyClient }).map((row) => ({
      ...row,
      wins: medals[row.uid]?.gold || 0,
      podiums: medals[row.uid] || { gold: 0, silver: 0, bronze: 0 },
    })),
    reveals: buildReveals(memberList, scopedFixtures, picks, Date.now()).slice(0, 20),
    cabinet: viewer ? computeCabinet(viewer, memberList, matchList, picks, slates, keyOf) : null,
  };
  if (!legacyClient) {
    // v1.10 Slice D (1.10 only): the Trophy cabinet table, who has picked each
    // open fixture (never what), and each round slot's official rounds.
    const cabinetBoard = cabinetTable(memberList, matchList, picks, slates, keyOf);
    body.cabinetTable = cabinetBoard.rows;
    body.cabinetSettledPeriod = cabinetBoard.settledPeriod;
    body.pickedBy = pickedByFor(lineup, matchList, picks, memberList);
    body.memberCount = memberList.length;
    // v1.10 P1: what the fallback would deal for the current period (see autoPickCount).
    body.autoPickCount = currentPeriod == null ? null : autoPickCount(league, currentPeriod, selectablePool(currentPeriod, currentPool));
    if (isMixedLeague(league)) body.slotRounds = slotRoundsFor(byPeriod, isSlotKey);
    return json(body, 200, env);
  }
  // A 1.9 app: in the slot era its current period is the Tuesday–Monday week
  // holding the earliest open slot, and that week's line-up is the union of
  // the slots inside it. Tables, medals, the cabinet and every other season
  // figure are the per-slot ones above, untouched.
  const week = isSlotKey(currentPeriod) ? weekOfSlot(currentPeriod) : (isWindowKey(currentPeriod) ? currentPeriod : null);
  const periods = mixed && week ? compatPeriodsOf(byPeriod.keys(), week) : null;
  if (periods) Object.assign(body, await compatWeekCurrent(env, { code, league, week, periods, byPeriod, known: { [currentPeriod]: currentStored } }));
  return json(forLegacyClient(body), 200, env);
}

/** A response as a 1.9 app reads it: no field that only 1.10 knows. */
function forLegacyClient(body) {
  const out = { ...body };
  for (const key of ["openSlots", "currentSlotLabel", "periodLabels", "slotLabel"]) delete out[key];
  for (const key of ["currentSlate", "slate"]) {
    if (out[key] && typeof out[key] === "object" && "autoPicked" in out[key]) {
      const { autoPicked: _gone, ...rest } = out[key];
      out[key] = rest;
    }
  }
  return out;
}

const LEGACY_SLOT_WRITE_REFUSAL = "Update Prem Oracle to set this league's rounds — this version can't show them. We'll pick at random if they're not set.";

/**
 * One 1.9 week, assembled from the round slots inside it: their pools, their
 * PUBLISHED line-ups (each slot's own; a slot not yet published contributes
 * its whole pool, exactly as it does for its own per-slot view), and a
 * combined slate whose ids are the union, ordered by kickoff, locking at the
 * earliest of them. Nothing is written; nothing is scored differently.
 */
async function compatWeek(env, { code, league, week, periods, byPeriod, known = {} }) {
  const stored = {};
  for (const period of periods) {
    stored[period] = period in known ? known[period] : (slateAware(league) ? await kvGet(env, slateKey(code, period)) : null);
  }
  const pool = [];
  const roundFixtures = [];
  const seen = new Set();
  for (const period of periods) {
    const list = byPeriod.get(period) || [];
    const published = isPublishedSlate(stored[period]) ? stored[period] : null;
    for (const match of list) pool.push(match);
    for (const match of slateFixtures(published, list)) {
      if (seen.has(String(match.id))) continue;          // never twice, whatever the stores say
      seen.add(String(match.id));
      roundFixtures.push(match);
    }
  }
  const publishedSlates = periods.map((period) => stored[period]).filter(isPublishedSlate);
  let slate = null;
  if (publishedSlates.length) {
    const ids = [...new Set(publishedSlates.flatMap((entry) => (entry.fixtureIds || []).map(String)))];
    const byId = new Map(pool.map((match) => [String(match.id), match]));
    ids.sort((a, b) => (kickoffMs(byId.get(a) || {}) - kickoffMs(byId.get(b) || {})) || a.localeCompare(b));
    const first = publishedSlates[0];
    slate = {
      status: "published", version: 1, mode: "custom", fixtureIds: ids, periodKey: String(week),
      ruleSource: first.ruleSource || null, setBy: first.setBy || null,
      lockedAt: publishedSlates.map((entry) => entry.lockedAt).filter(Boolean).sort()[0] || null,
      publishedAt: publishedSlates.map((entry) => entry.publishedAt).filter(Boolean).sort()[0] || null,
      snapshot: buildSlateSnapshot(ids, pool, week, first.ruleSource || null),
    };
  }
  return { pool, selectable: pool.filter((match) => !isVoided(match)), roundFixtures, slate };
}

async function compatWeekCurrent(env, args) {
  const { week, league } = args;
  const view = await compatWeek(env, args);
  const live = view.roundFixtures;
  return {
    currentPeriod: week,
    currentMatchday: null,
    currentWindowLabel: windowLabel(week),
    currentPoolSize: view.pool.length,
    currentFixtureCount: effectiveFixtureCount(league, view.pool.length),
    currentMatchdayStatus: roundStatus(live),
    currentMatchdayHasResults: live.some((match) => !!normaliseResult(match)),
    currentSlate: publicSlate(view.slate, week, view.pool),
    // Rounds are set per slot, by a 1.10 admin (or the auto-pick).
    currentDraft: null,
    awaitingPublish: !view.slate,
  };
}

async function compatWeekRound(env, { code, league, week, periods, byPeriod, memberList, viewer, serverNow, asCompleted, mixed }) {
  const view = await compatWeek(env, { code, league, week, periods, byPeriod });
  const roundFixtures = view.roundFixtures;
  const picks = withoutStalePicks(await allPicks(env, [...new Set(view.pool.map((match) => String(match.id)))]), view.pool);
  const table = withSharedRank(computeTable(memberList, asCompleted(roundFixtures), picks));
  const rule = leagueWeeklyRule(league);
  const plan = leagueFixturePlan(league);
  const competitions = leagueCompetitions(league);
  const body = {
    code, name: league.name, owner: league.owner,
    competitions, competitionNames: competitions.map((entry) => COMPETITIONS[entry].name), mixed,
    weeklyRule: { method: rule.method, competitionScope: rule.competitionScope, count: rule.count },
    weeklyRuleSource: rule.source, setAndForget: isSetAndForget(rule), fixtureMode: plan.mode, fixtureLimit: plan.limit,
    competition: competitions[0], competitionName: COMPETITIONS[competitions[0]].name, customMix: plan.mode === "limited",
    period: week,
    matchday: null,
    windowLabel: windowLabel(week),
    poolSize: view.pool.length,
    slate: publicSlate(view.slate, week, view.pool),
    draft: null,
    preload: null,
    table,
    status: roundStatus(roundFixtures),
    complete: roundComplete(roundFixtures),
    winners: roundWinners(memberList, roundFixtures, picks),
    podium: computePodium(memberList, roundFixtures, picks),
    reveal: buildRoundReveal({ fixtures: roundFixtures, picksByMatch: picks, members: memberList, serverNow, includePicks: true }),
  };
  const viewerIsMember = !!viewer && memberList.some((member) => member.uid === viewer);
  const { reveal, ...open } = body;
  return viewerIsMember
    ? json({ ...open, reveal }, 200, env, { "cache-control": "private, no-store" })
    : json(open, 200, env);
}

async function settle(env, body) {
  if (!env.SETTLE_SECRET || body.secret !== env.SETTLE_SECRET) return json({ error: "forbidden" }, 403, env);
  if (!body.results || typeof body.results !== "object") return json({ error: "results object required" }, 400, env);
  // Settlement is competition-aware: each fixture id names the competition its
  // result belongs to, and a batch is written to those keys and no others.
  const matchList = await allFixtures(env, true);
  const validIds = new Set(matchList.map((match) => match.id));
  const touched = new Set();
  for (const matchId of Object.keys(body.results)) {
    const competition = competitionOfFixture(matchId);
    if (!competition) return json({ error: `fixture id is not namespaced: ${matchId}` }, 400, env);
    if (!validIds.has(matchId)) return json({ error: `unknown fixture: ${matchId}` }, 400, env);
    touched.add(competition);
  }
  const stores = Object.fromEntries(await Promise.all([...touched].map(async (competition) =>
    [competition, { ...(await currentResults(env, competition)) }])));
  for (const [matchId, overlay] of Object.entries(body.results)) {
    const next = stores[competitionOfFixture(matchId)];
    if (overlay === null) {
      delete next[matchId];
      continue;
    }
    const normalised = normaliseResult(overlay);
    const status = String(overlay?.status || (normalised ? "complete" : "")).toLowerCase();
    if (!normalised && !["postponed", "cancelled", "abandoned"].includes(status)) {
      return json({ error: `invalid result for fixture: ${matchId}` }, 400, env);
    }
    next[matchId] = {
      status,
      result: normalised ? [normalised.p1, normalised.p2] : null,
      lockAt: overlay.lockAt || new Date().toISOString(),
    };
  }
  const written = {};
  for (const [competition, next] of Object.entries(stores)) {
    // resultsWriteKey throws if anything ever resolves to the legacy key.
    await kvPut(env, resultsWriteKey(competition), next);
    clearFixtureCache(competition);
    written[resultsKey(competition)] = Object.keys(next).length;
  }
  // The season snapshot after a correction (picks only — results are never in
  // it, so this is upkeep, not a fix). Nothing it does changes this answer.
  await refreshPicksSnapshots(env, Date.now(), [...touched]);
  return json({
    ok: true,
    competitions: [...touched],
    written,
    matches: Object.values(stores).reduce((total, store) => total + Object.keys(store).length, 0),
    settlement: "manual",
  }, 200, env);
}

async function listAllKeys(env, prefix) {
  const names = [];
  let cursor;
  for (;;) {
    const page = await env.KV.list({ prefix, cursor });
    names.push(...page.keys.map((key) => key.name));
    if (page.list_complete) break;
    cursor = page.cursor;
  }
  return names;
}

async function stats(env, url) {
  if (!env.STATS_SECRET || url.searchParams.get("secret") !== env.STATS_SECRET) return json({ error: "forbidden" }, 403, env);
  const [userKeys, leagueKeys, pickKeys] = await Promise.all([
    listAllKeys(env, "user:"),
    listAllKeys(env, "league:"),
    listAllKeys(env, "picks:"),
  ]);
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const pickMaps = await Promise.all(pickKeys.map((key) => kvGet(env, key)));
  let picksSaved = 0;
  const activeUsers = new Set();
  for (const map of pickMaps) {
    if (!map || typeof map !== "object") continue;
    for (const [uid, pick] of Object.entries(map)) {
      picksSaved++;
      if (pick && Number(pick.ts) >= weekAgo) activeUsers.add(uid);
    }
  }
  return json({
    ok: true,
    users: userKeys.length,
    leagues: leagueKeys.length,
    picks: picksSaved,
    activeUsers: activeUsers.size,
  }, 200, env);
}

const NOTIFIED_TTL_S = 2 * 24 * 60 * 60;

const kickoffTime = (startAt) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })
    .format(new Date(startAt));

/** A member can mute a whole competition: push:<uid>.mute = ["ELC", ...]. */
const mutes = (record, competition) =>
  Array.isArray(record?.mute) && record.mute.includes(competition);

async function notifyKickoffs(env) {
  if (!apnsConfigured(env)) return;
  const now = Date.now();
  const matchList = await allFixtures(env);
  const notified = await env.KV.list({ prefix: "notified:" });
  const notifiedIds = new Set(notified.keys.map((key) => key.name.slice("notified:".length)));
  const pending = fixturesNeedingNotification(matchList, notifiedIds, now);
  if (!pending.length) return;

  const pushKeys = await env.KV.list({ prefix: "push:" });
  const tokens = (await Promise.all(pushKeys.keys.map(async (key) => {
    const record = await kvGet(env, key.name);
    return record?.token ? { uid: key.name.slice("push:".length), token: record.token, record } : null;
  }))).filter(Boolean);

  for (const match of pending) {
    const competition = competitionOfFixture(match.id) || DEFAULT_COMPETITION;
    const body = `⚽ ${match.player1} v ${match.player2} kicks off at ${kickoffTime(match.startAt)} — lock in your prediction!`;
    const payload = { aps: { alert: body, sound: "default" } };
    const audience = tokens.filter(({ record }) => !mutes(record, competition)
      && !(revealEnabled(env) && isV110Client(record)));
    await Promise.all(audience.map(async ({ uid, token }) => {
      try {
        const response = await sendPush(token, payload, env);
        if (response.status === 410) await dropPushToken(env, uid, token);
      } catch { /* transient APNs failure; retried next cron tick */ }
    }));
    await env.KV.put(`notified:${match.id}`, "1", { expirationTtl: NOTIFIED_TTL_S });
  }
}

/**
 * Slice 1, D2 — the planner, and the switch that decides whether it runs.
 *
 * The new path needs a queue and a Durable Object namespace. Neither exists
 * until the configuration step, which is gated on Adam's approval and a
 * read-only billing check. So the switch is the BINDINGS: with them the D2 path
 * runs, without them the worker keeps doing exactly what it does today. That is
 * X1's "degrades to current behaviour", and it means this code can land, be
 * reviewed and be tested long before any infrastructure is enabled.
 */
const notifyEnabled = (env) => !!(env.NOTIFY_QUEUE && env.NOTIFY_LEDGER);

/**
 * One RPC per call to the single global ledger object. The object is a
 * singleton by name: delivery state has to be strongly consistent across every
 * consumer, which is the whole reason it is not in KV.
 */
export function ledgerClient(env, name = "notify-ledger") {
  const stub = env.NOTIFY_LEDGER.get(env.NOTIFY_LEDGER.idFromName(name));
  // The counter is on the CLIENT, so what it reports is the number of round
  // trips that actually happened rather than the number the caller believes it
  // made. A hand-incremented tally is exactly the evidence a call-count claim
  // must not rest on.
  const calls = [];
  return {
    calls,
    count: () => calls.length,
    async call(op, args = {}) {
      calls.push(op);
      const response = await stub.fetch("https://notify-ledger/rpc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op, ...args }),
      });
      if (!response.ok) throw new Error(`ledger ${op} failed: ${response.status}`);
      return response.json();
    },
  };
}

/** Everything the planner and consumer need from KV, in one place. */
function notifyDeps(env, nowMs) {
  return {
    now: () => nowMs ?? Date.now(),
    ledger: () => ledgerClient(env),
    // Injected rather than imported, so a test can drive delivery outcomes
    // without reaching for module mocking.
    sendPush,
    leaguesForFixture: (fixtureId) => leaguesForFixture(env, fixtureId),
    readPicks: async (fixtureId) => (await kvGet(env, `picks:${fixtureId}`)) || {},
    readDartsPicks: async (ev, year, matchId) => (await kvGet(env, dpicksKey(ev, year, matchId))) || {},
    readSlate: (code, period) => kvGet(env, slateKey(code, period)),
    readPush: (uid) => kvGet(env, `push:${uid}`),
    dropPushToken: (uid, token) => dropPushToken(env, uid, token),
    revealSlot: (name) => revealClient(env, name),
    // v1.10 B7: a 1.10 device gets the 1-hour lock alert instead of the
    // per-fixture kick-off reminder — wherever the lock alert can run.
    supersededByLock: (push) => revealEnabled(env) && isV110Client(push),
    isMember: async (code, uid) => !!(await kvGet(env, leagueMemberKey(code, uid))),
    /**
     * The whole membership graph, in bounded pages, ONCE per planning window.
     *
     * Listing per league is one request per league, which at a thousand
     * one-person leagues is a thousand requests to learn a thousand facts. One
     * scan of the `member:` prefix costs pages proportional to total
     * memberships instead — independent of how those memberships are
     * distributed, which is the only shape that holds however the product is
     * actually used. Key names only; no value read anywhere in it.
     */
    membershipGraph: async () => {
      const graph = new Map();
      let cursor;
      let pages = 0;
      for (;;) {
        const page = await env.KV.list({ prefix: "member:", cursor });
        pages++;
        for (const key of page.keys) {
          const rest = key.name.slice("member:".length);
          const split = rest.indexOf(":");
          if (split < 0) continue;
          const code = rest.slice(0, split);
          if (!graph.has(code)) graph.set(code, []);
          graph.get(code).push(rest.slice(split + 1));
        }
        if (page.list_complete) break;
        cursor = page.cursor;
      }
      return { graph, pages };
    },
  };
}

/**
 * The D2 planning pass. Plans, enqueues, and sends nothing itself.
 *
 * Everything that decides WHO is notified is settled here from bounded reads;
 * everything that decides whether they still SHOULD be is re-read by the
 * consumer immediately before APNs, because that is the only moment at which
 * the answer is not already stale.
 */
async function planKickoffReminders(env, nowMs = Date.now()) {
  if (!notifyEnabled(env) || !apnsConfigured(env)) return { planned: 0, jobs: 0 };
  const day = utcDay(nowMs);
  const ledger = ledgerClient(env);
  const deps = notifyDeps(env, nowMs);
  const due = dueFixtures(await allFixtures(env), nowMs);
  const result = await planWindow({
    matches: due,
    competitionOf: (match) => competitionOfFixture(match.id) || DEFAULT_COMPETITION,
    ledger, deps, now: nowMs,
  });
  for (const job of result.jobs) await env.NOTIFY_QUEUE.send(job);
  await ledger.call("sweep", { day, now: nowMs });
  return { planned: result.triples, jobs: result.jobs.length, refused: result.refused };
}

// A host who never answers must not ambush their league with a full card two
// hours before kick-off, so the fallback runs a clear day out: once the next
// matchweek is inside 24 hours and still has no slate, the whole card unlocks
// and every member is told.
const FALLBACK_LEAD_MS = 24 * 60 * 60 * 1000;
const SLATE_NOTICE_TTL_S = 60 * 24 * 60 * 60;
const PODIUM_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

const kickoffMs = (match) => Date.parse(match.startAt || match.lockAt) || Infinity;
const byKickoff = (a, b) => kickoffMs(a) - kickoffMs(b) || String(a.id).localeCompare(String(b.id));
const fixtureLabel = (match) => (match ? `${match.player1} v ${match.player2}` : "a fixture");

// The next matchweek to kick off. Schedule-driven rather than results-driven so
// a lingering postponement in an earlier week can't stall the host reminder.
// `open` is the next matchweek to kick off — reminder and fallback territory.
// `live` is anything already under way but not yet settled, where a fixture can
// still be postponed out of a slate members are actively picking.
function relevantPeriods(byPeriod, nowMs) {
  let open = null;
  const live = [];
  // v1.10: every period still to start inside the admin horizon. A league on
  // round slots runs each of these on its own; several can be open at once.
  const upcoming = [];
  // The league's own week ordering, so a push can say "Week 11" rather than
  // reciting the dates.
  const ordered = orderedPeriods(byPeriod);
  for (const [period, list] of byPeriod) {
    // A slot's first kickoff is its first REAL one: a game voided out of it
    // keeps its old time on the feed and must not drag the lock forward.
    const playing = isSlotKey(period) ? list.filter((match) => !isVoided(match)) : list;
    const first = Math.min(...(playing.length ? playing : list).map(kickoffMs));
    if (!Number.isFinite(first)) continue;
    const entry = { period, matchweek: Number(period) || null, firstKickoff: first, fixtures: list };
    if (first > nowMs) {
      if (!open || first < open.firstKickoff) open = entry;
      if (first <= nowMs + ADMIN_HORIZON_MS) upcoming.push(entry);
      continue;
    }
    if (roundComplete(list)) continue;
    // A week nobody has played for a fortnight is done with, whatever a stray
    // unsettled fixture says — don't re-read its slate on every tick forever.
    if (Math.max(...list.map(kickoffMs)) < nowMs - PODIUM_LOOKBACK_MS) continue;
    live.push(entry);
  }
  upcoming.sort((a, b) => a.firstKickoff - b.firstKickoff || comparePeriods(a.period, b.period));
  return { open, live, ordered, upcoming };
}

/** What a slot can deal from: never a game voided out of it. */
const selectablePool = (period, list) => (isSlotKey(period) ? (list || []).filter((match) => !isVoided(match)) : (list || []));

/**
 * One push per league, per period, per kind. Every weekly-loop notification
 * goes through here, so "we already told them" is one rule rather than one per
 * call site — which is what makes a cron tick that runs twice harmless.
 */
async function pushOnce(env, pushType, leagueId, periodKey, uids, body, route = null, type = null) {
  const key = `notified:${pushType}:${leagueId}:${periodKey}`;
  if (await env.KV.get(key)) return false;
  await env.KV.put(key, "1", { expirationTtl: SLATE_NOTICE_TTL_S });
  await pushToUids(env, uids, body, route, type);
  return true;
}

/**
 * The host nudge when a period's pool opens.
 *
 * The copy splits on what the league actually runs on. A single-competition
 * league has a real matchweek number and is told it; a mixed league runs on a
 * window and has no number to give, so naming one would be a lie.
 */
async function remindHost(env, league, period, weekNo = null) {
  // v1.9: the lock screen says "your league", never the name (the §E rule).
  const body = isMixedLeague(league)
    ? "Set this week's fixtures for your league"
    : `Matchweek ${period} is open — set your fixtures`;
  void weekNo;   // the mixed copy deliberately says "this week", not a number
  await pushOnce(env, "slate-open", league.code, period, [league.owner], body, leagueRoute(league.code), "adminReminder");
}

/**
 * Resolves what a league publishes for one period without its host.
 *
 * Since v1.5j every league created in the app is `manual`: the host picks and
 * publishes each week, and if they don't, this deals them a random N from the
 * competitions they chose — competition-balanced in a mixed league, exactly as
 * the picker's dice does. N is the league's own weekly count, so a league that
 * plays six gets six, and a count at or above the pool takes the whole card.
 *
 * The other methods are no longer offered at creation but remain valid in the
 * data model, so leagues that already carry one keep behaving as they did.
 */
function resolveRuleSelection(rule, league, period, pool) {
  const scope = new Set(scopeCompetitions(rule, league));
  const scoped = pool.filter((match) => scope.has(competitionOfFixture(match.id)));
  const ordered = [...scoped].sort(byKickoff).map((match) => String(match.id));
  if (!ordered.length) return null;
  if (rule.method === "allEligible" || rule.method === "allCompetition") {
    return { fixtureIds: ordered, mode: "full", ruleSource: rule.method };
  }
  // Both `random` and the manual fallback deal the same way. Seeded on league
  // and period, so a job that runs twice deals the identical week.
  return {
    fixtureIds: randomSelection(scoped, rule.count, `${league.code}:${period}`),
    mode: "custom",
    ruleSource: rule.method === "random" ? "random" : "fallback-random",
  };
}

/**
 * v1.10 P1 · how many games the fallback would deal for this period if nobody
 * picks: the SAME resolveRuleSelection the fallback runs (the league's count,
 * from its scoped competitions, never more than the pool). The admin's card
 * shows this one number, so the card and the dice can't disagree.
 */
export function autoPickCount(league, period, pool) {
  const selection = resolveRuleSelection(leagueWeeklyRule(league), league, period, pool || []);
  return selection ? selection.fixtureIds.length : 0;
}

/** A set-and-forget league publishes itself the moment its pool opens. */
async function autoPublish(env, league, period, pool, weekNo = null) {
  const rule = leagueWeeklyRule(league);
  const selection = resolveRuleSelection(rule, league, period, pool);
  if (!selection?.fixtureIds.length) return null;
  const result = await publishSlate(env, league, period, {
    fixtureIds: selection.fixtureIds,
    mode: selection.mode,
    ruleSource: selection.ruleSource,
    setBy: null,
    pool,
    weekNo,
    announce: false,
  });
  if (!result.published) return result;
  await pushOnce(env, "slate-published", league.code, period, (await members(env, league)).map((member) => member.uid),
    weekSetMessage(periodTitleFor(league, period, weekNo, pool), selection.fixtureIds.length), leagueRoute(league.code), "gamesIn");
  return result;
}

/**
 * The safety net, a clear day before the first ELIGIBLE kickoff of the period.
 *
 * Order of precedence, and it matters:
 *   1. Already published — do nothing at all.
 *   2. A valid, non-empty draft the host saved — publish exactly that. A draft
 *      is never discarded in favour of a rule.
 *   3. Anything else (no draft, or an empty/invalid one) — a random N from the
 *      league's own competitions, N being its weekly count. An empty draft is
 *      NEVER what gets published.
 */
async function applyFallback(env, league, period, roundFixtures, weekNo = null) {
  const stored = await kvGet(env, slateKey(league.code, period));
  if (isPublishedSlate(stored)) return { published: false, reason: "alreadyPublished" };

  let selection = null;
  if (isDraftSlate(stored)) {
    const bounds = effectiveFixtureCount(league, roundFixtures.length);
    const validated = validateSlate(stored.mode === "full" ? "full" : "custom", stored.fixtureIds, roundFixtures, bounds);
    if (!validated.error && validated.fixtureIds.length) {
      selection = { fixtureIds: validated.fixtureIds, mode: stored.mode, ruleSource: "fallback-draft" };
    }
  }
  if (!selection) {
    selection = resolveRuleSelection(leagueWeeklyRule(league), league, period, roundFixtures);
  }
  if (!selection?.fixtureIds.length) return { published: false, reason: "emptyPool" };

  const result = await publishSlate(env, league, period, {
    fixtureIds: selection.fixtureIds,
    mode: selection.mode,
    // Provenance: a member looking at this week can always tell nobody chose it.
    ruleSource: `auto-published:${selection.ruleSource}`,
    setBy: null,
    pool: roundFixtures,
    weekNo,
    announce: false,
    // A host's saved draft is the host's choice; anything else is the dice.
    autoPicked: selection.ruleSource !== "fallback-draft",
  });
  if (!result.published) return result;
  const memberList = await members(env, league);
  await pushOnce(env, "auto-published", league.code, period, memberList.map((member) => member.uid),
    weekSetMessage(periodTitleFor(league, period, weekNo, roundFixtures), selection.fixtureIds.length), leagueRoute(league.code), "gamesIn");
  return result;
}

/**
 * Folds a reschedule into a PUBLISHED slate. Metadata and display only: kickoff
 * times move, a fixture that has gone is marked unavailable and stops scoring,
 * and nothing is ever swapped in behind the members.
 */
async function reconcilePostponements(env, league, slate, period, roundFixtures, nowMs, weekNo = null) {
  if (!isPublishedSlate(slate)) return;
  const change = reconcileSlate(slate, roundFixtures, nowMs);
  const snapshot = refreshSnapshot(slate.snapshot, roundFixtures);
  if (!change && !snapshot) return;
  await kvPut(env, slateKey(league.code, period), {
    ...slate,
    ...(change ? { fixtureIds: change.fixtureIds } : {}),
    ...(snapshot ? { snapshot } : {}),
    revisedAt: new Date().toISOString(),
  });
  if (change) {
    await syncSlateFixtureIndex(env, league.code, { removed: change.dropped, period });
  }
  if (!change) return;  // A time change alone is display; it is not news.
  const byId = new Map(roundFixtures.map((match) => [String(match.id), match]));
  const gone = change.dropped.map((id) => fixtureLabel(byId.get(id))).join(", ");
  const memberList = await members(env, league);
  await pushToUids(env, memberList.map((member) => member.uid),
    postponedMessage(gone, periodTitleFor(league, period, weekNo, roundFixtures), change.fixtureIds.length), leagueRoute(league.code));
}

/**
 * v1.9: a postponement, as the lock screen says it — "Your league", never the
 * league's own name (the §E rule); the code rides privately in `po.l`.
 */
export function postponedMessage(gone, periodTitle, count) {
  return {
    title: "Your league",
    body: `${gone} was postponed and no longer counts. ${periodTitle} now scores ${count} ${count === 1 ? "fixture" : "fixtures"}.`,
  };
}

/**
 * The weekly loop, once per cron tick.
 *
 * For every league: nudge a manual host when the pool opens, auto-publish a
 * set-and-forget league, run the fallback a day before the first eligible
 * kickoff, and keep already-published weeks honest through reschedules. Every
 * step is idempotent — publishing refuses to overwrite a published slate and
 * every push is deduped on leagueId + periodKey + pushType — because a cron
 * tick may be delivered more than once.
 */
export async function weeklyLoop(env, nowMs = Date.now()) {
  if (!env.KV.list) return;
  // The clock is a parameter so the weekly beat can be tested against a fixed
  // point. Every boundary here — pool-open, the fallback horizon — is a
  // weekday question, and a suite that asks it of "today" answers differently
  // on a Sunday than on a Wednesday.
  const now = nowMs;
  // v1.10: freeze round slots coming inside the horizon and record status
  // removals before anything reads a pool. A failure here leaves slots as they
  // were last frozen; it never stops the loop.
  try { await syncRoundRegistry(env, now); } catch { /* next tick */ }
  const codes = (await listAllKeys(env, "league:")).map((key) => key.slice("league:".length));
  if (!codes.length) return;
  // Keyed by the league's competition set, so leagues sharing a set share work.
  const periodsBySet = new Map();
  // Admin -> every round they still have to set, across all their leagues.
  const adminDue = new Map();
  for (const code of codes) {
    const league = await kvGet(env, `league:${code}`);
    if (!league?.owner || !league.code) continue;
    const setKey = leagueCompetitions(league).join("+") + (isMixedLeague(league) ? ":w" : ":m");
    if (!periodsBySet.has(setKey)) {
      const list = await leagueFixtures(env, league);
      periodsBySet.set(setKey, relevantPeriods(poolByPeriod(list, league), now));
    }
    const { open, live, ordered, upcoming } = periodsBySet.get(setKey);
    for (const week of live) {
      const slate = await readPublishedSlate(env, code, week.period);
      if (slate) {
        await reconcilePostponements(env, league, slate, week.period, week.fixtures, now,
          weekNumberOf(week.period, ordered));
      }
    }
    // A legacy period (matchweek or window) is the one `open` period, exactly
    // as before. Round slots are every slot in the horizon, each on its own.
    if (open && !isSlotKey(open.period)) await openPeriodTick(env, league, open, ordered, now, adminDue);
    for (const week of upcoming) {
      if (isSlotKey(week.period)) await slotTick(env, league, week, now, adminDue);
    }
  }
  await sendAdminReminders(env, adminDue, now);
}

function noteAdminDue(adminDue, league, period, autoPickAt) {
  if (!adminDue.has(league.owner)) adminDue.set(league.owner, []);
  adminDue.get(league.owner).push({ code: league.code, period: String(period), autoPickAt });
}

/** The pre-v1.10 weekly beat for one league's next period. Unchanged. */
async function openPeriodTick(env, league, open, ordered, now, adminDue) {
  const code = league.code;
  const openWeekNo = weekNumberOf(open.period, ordered);
  const slate = await readPublishedSlate(env, code, open.period);
  if (slate) {
    await reconcilePostponements(env, league, slate, open.period, open.fixtures, now, openWeekNo);
    return;
  }
  const rule = leagueWeeklyRule(league);
  // The fallback deadline is a clear day before the first ELIGIBLE kickoff of
  // this league's period — the pool it can actually draw on, not the calendar.
  if (now >= open.firstKickoff - FALLBACK_LEAD_MS) {
    await applyFallback(env, league, open.period, open.fixtures, openWeekNo);
    return;
  }
  if (isSetAndForget(rule)) {
    // Rule leagues publish as soon as the pool is open, with no admin step.
    if (periodIsOpen(open.period, now, open.firstKickoff)) {
      await autoPublish(env, league, open.period, open.fixtures, openWeekNo);
    }
    return;
  }
  // v1.10 B8: a legacy period (a single-competition matchweek, or a mixed
  // league's pre-cutoff calendar week) keeps its existing "open" nudge — and
  // ONLY that: it is never also counted into the new last-chance reminder, so
  // its admin gets one reminder per deadline, not two.
  if (periodIsOpen(open.period, now, open.firstKickoff)) await remindHost(env, league, open.period, openWeekNo);
}

/**
 * One round slot of one league. Each slot has its own selection, auto-pick and
 * alerts, and each is idempotent: publishing refuses to overwrite, and every
 * push is deduped per league + slot + kind. There is no pool-open nudge per
 * slot any more — the admin gets ONE last-chance reminder (sendAdminReminders).
 */
async function slotTick(env, league, week, now, adminDue) {
  const slate = await readPublishedSlate(env, league.code, week.period);
  if (slate) {
    await reconcilePostponements(env, league, slate, week.period, week.fixtures, now, null);
    return;
  }
  const pool = selectablePool(week.period, week.fixtures);
  if (!pool.length) return;
  const autoPickAt = week.firstKickoff - AUTO_PICK_LEAD_MS;
  if (now >= autoPickAt) {
    // Random N, balanced across competitions, a day before the first kickoff.
    await applyFallback(env, league, week.period, pool, null);
    return;
  }
  if (isSetAndForget(leagueWeeklyRule(league))) {
    if (now >= (slotOpensAt(week.period) ?? 0)) await autoPublish(env, league, week.period, pool, null);
    return;
  }
  // v1.10 B7: a 1.10 admin gets the ONE last-chance reminder; a 1.9 admin gets
  // what a mixed league's admin has always got — the "set this week's
  // fixtures" nudge, once per slot, when it opens.
  if (isV110Client(await kvGet(env, `push:${league.owner}`))) {
    noteAdminDue(adminDue, league, week.period, autoPickAt);
  } else if (now >= (slotOpensAt(week.period) ?? 0)) {
    await remindHost(env, league, week.period, null);
  }
}

/**
 * ONE last-chance push per admin — not per league, not per slot — a day before
 * the earliest auto-pick, and only while some round is still unset. Deduped on
 * admin + that deadline, so a tick that runs twice sends once.
 */
async function sendAdminReminders(env, adminDue, now) {
  for (const [uid, entries] of [...adminDue].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!entries.length) continue;
    const deadline = Math.min(...entries.map((entry) => entry.autoPickAt));
    if (now < deadline - ADMIN_REMINDER_LEAD_MS || now >= deadline) continue;
    const key = `notified:admin-reminder:${uid}:${deadline}`;
    if (await env.KV.get(key)) continue;
    await env.KV.put(key, "1", { expirationTtl: SLATE_NOTICE_TTL_S });
    const push = await kvGet(env, `push:${uid}`);
    if (!isV110Client(push)) continue;                     // only ever noted for 1.10 admins
    const first = entries.filter((entry) => entry.autoPickAt === deadline)
      .sort((a, b) => a.code.localeCompare(b.code))[0];
    const dueNow = entries.filter((entry) => entry.autoPickAt === deadline).length;
    await pushToUids(env, [uid], adminReminderMessage({ count: dueNow, deadlineMs: deadline, later: entries.length - dueNow }),
      { v: 1, l: first.code, r: "picker", p: first.period }, "adminReminder");
  }
}

/**
 * Has this period's pool opened?
 *
 * A window says so itself: it opens on its own Tuesday morning. A matchweek
 * carries no calendar of its own, so it takes the opening of the week its first
 * fixture falls in — which is the same Tuesday boundary, reached a different
 * way. Without that a matchweek counts as open the moment it becomes the next
 * round to kick off, which in pre-season is weeks early: hosts were nudged and
 * set-and-forget leagues published in the middle of August for a round that
 * starts at the end of it.
 */
function periodIsOpen(period, nowMs, firstKickoffMs) {
  const opens = periodOpensAt(period)
    ?? (Number.isFinite(firstKickoffMs) ? periodOpensAt(windowKeyFor(new Date(firstKickoffMs))) : null);
  return opens == null || nowMs >= opens;
}

/**
 * v1.9: the podium on the lock screen names nobody — not the league ("Your
 * league") and not the mates on it, nor their points. Who made it is in the
 * app, one tap away.
 */
export const podiumMessage = (matchweek) => ({
  title: "Your league",
  body: `Matchweek ${matchweek} is settled. See who made the podium.`,
});

// One podium announcement per league per matchweek, on the existing APNs path.
// The whole sweep is skipped unless the settled-fixture count has moved since
// last time, so idle ticks cost a single KV read rather than a pick scan.
async function podiumAnnouncements(env) {
  if (!env.KV.list) return;
  const now = Date.now();
  const everything = await allFixtures(env);
  const settled = everything.filter((match) => normaliseResult(match) || isVoided(match)).length;
  if ((await kvGet(env, "sweep:settled")) === settled) return;
  const leagueKeys = await listAllKeys(env, "league:");
  if (leagueKeys.length) {
    const picks = await allPicks(env, everything.map((match) => match.id));
    const roundsByCompetition = new Map();
    for (const key of leagueKeys) {
      const league = await kvGet(env, key);
      if (!league?.code) continue;
      const competition = leagueCompetition(league);
      if (!roundsByCompetition.has(competition)) {
        const list = await fixtures(env, competition);
        roundsByCompetition.set(competition, [...fixturesByMatchweek(list).entries()].sort((a, b) => b[0] - a[0]));
      }
      const byMatchweek = roundsByCompetition.get(competition);
      const slates = slateAware(league) ? await readSlates(env, league.code) : {};
      let target = null;
      for (const [matchweek, all] of byMatchweek) {
        const roundFixtures = slateFixtures(slates[matchweek] || null, all);
        if (!roundComplete(roundFixtures)) continue;
        // Only ever announce a week that has just wrapped, so switching this on
        // mid-season can never replay the whole back catalogue.
        if (Math.max(...roundFixtures.map(kickoffMs)) < now - PODIUM_LOOKBACK_MS) break;
        target = { matchweek, roundFixtures };
        break;
      }
      if (!target) continue;
      // v1.10: a slot-era round is announced to 1.10 devices by Round complete;
      // 1.9 devices keep this podium alert.
      const roundCompleteCovers = revealEnabled(env) && target.roundFixtures.some((match) => match.slotEra);
      const noticeKey = `notified:podium:${league.code}:${target.matchweek}`;
      if (await env.KV.get(noticeKey)) continue;
      const memberList = await members(env, league);
      const podium = computePodium(memberList, target.roundFixtures, picks);
      await env.KV.put(noticeKey, "1", { expirationTtl: SLATE_NOTICE_TTL_S });
      if (!podium.length) continue;
      await pushToUids(env, memberList.map((member) => member.uid), podiumMessage(target.matchweek), leagueRoute(league.code),
        null, roundCompleteCovers ? (record) => !isV110Client(record) : null);
    }
  }
  await kvPut(env, "sweep:settled", settled);
}

// Auto-settlement runs once per competition, entirely independently: each pass
// reads only its own competition's fixtures and results, resolves club names
// against only that competition's map, and writes only results:<competition>.
// A foreign id in the output is treated as a bug and aborts that competition's
// write rather than being filtered — silently dropping it would hide the fault.
//
// Each competition is isolated, so a Championship feed outage cannot stop the
// Premier League settling. A competition with no configured feed (the Champions
// League, until its draw) is skipped by autoSettleResults itself.
async function autoSettle(env) {
  if (!env.FOOTBALL_DATA_TOKEN) return;
  const outcomes = [];
  for (const competition of COMPETITION_CODES) {
    if (!competitionConfigured(env, competition)) continue;
    if (!feedForCompetition(competition)) continue;
    try {
      const matchList = await fixtures(env, competition, true);
      if (!matchList.length) continue;
      const current = await currentResults(env, competition);
      const settled = await autoSettleResults(env, matchList, current, Date.now(), competition);
      // Recorded whether or not anything was written: the catch-up's page,
      // what it looked at and why it settled nothing are the diagnostics an
      // operator needs when a league is still sitting on an old week.
      if (settled.diagnostics) outcomes.push({ competition, ...settled.diagnostics });
      if (!settled.checked || settled.settled === 0) continue;
      const foreign = Object.keys(settled.results).filter((id) => competitionOfFixture(id) !== competition);
      if (foreign.length) {
        throw new Error(`auto-settlement produced foreign fixture ids: ${foreign.slice(0, 3).join(", ")}`);
      }
      await kvPut(env, resultsWriteKey(competition), settled.results);
      clearFixtureCache(competition);
      outcomes.push({ competition, settled: settled.settled });
    } catch (error) {
      // Isolated on purpose: one competition's feed failing must not stop the
      // others. The next cron tick retries.
      outcomes.push({ competition, error: String(error?.message || error) });
    }
  }
  return outcomes;
}

// ---------------------------------------------------------------------------
// v1.9 Slice 2 — "Matchday comes alive": reveal alerts, the reveal endpoint and
// the matchday-results alert. Everything here is OFF unless the REVEAL_SLOT
// Durable Object binding exists (and the queue it shares with reminders), so
// this code can land and be reviewed before anything is enabled.
// ---------------------------------------------------------------------------

const revealEnabled = (env) => !!(env.REVEAL_SLOT && env.NOTIFY_QUEUE);

const isPostponed = (match) => String(match?.status || "").toLowerCase() === "postponed";

/** One RPC to one RevealSlot instance, named by slot or by UK day. */
export function revealClient(env, name) {
  const stub = env.REVEAL_SLOT.get(env.REVEAL_SLOT.idFromName(name));
  return {
    async call(op, args = {}) {
      const response = await stub.fetch("https://reveal-slot/rpc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op, ...args }),
      });
      if (!response.ok) throw new Error(`reveal-slot ${op} failed: ${response.status}`);
      return response.json();
    },
  };
}

/**
 * The planner, in the existing cron. Arms one alarm per kick-off slot whose
 * lock is inside the next 30 minutes and that some published slate lists.
 * Reads: the cached fixture feed and one slatefx list per due fixture.
 */
export async function planRevealSlots(env, nowMs = Date.now()) {
  if (!revealEnabled(env)) return { slots: 0 };
  const due = new Map();
  for (const match of await allFixtures(env)) {
    const lockMs = fixtureLockMs(match);
    if (lockMs == null || lockMs <= nowMs || lockMs > nowMs + PLAN_AHEAD_MS) continue;
    if (isVoided(match) || isPostponed(match)) continue;
    if (!(await leaguesForFixture(env, match.id)).length) continue;
    if (!due.has(lockMs)) due.set(lockMs, []);
    due.get(lockMs).push(String(match.id));
  }
  for (const [slotMs, fixtureIds] of due) {
    await revealClient(env, slotName(slotMs)).call("arm", { slotMs, fixtureIds });
  }
  return { slots: due.size };
}

/**
 * CONFIRM — the only definition of "the server confirmed the lock". Every
 * check must pass for a fixture × league pair to be sealed; a read that fails
 * throws, and the alarm turns that into silence forever.
 *   (a) the server clock is at or past the slot (checked by the alarm too)
 *   (b) the fixture's CURRENT lock still equals the slot — a moved kick-off is
 *       dropped here and re-planned under its new time
 *   (c) matchLocked(): no further pick can be accepted
 *   (d) not postponed, not void
 *   (e) the slate is still published and still lists it
 */
async function confirmRevealSlot(env, slot, now) {
  const reasons = [];
  if (now < slot.slotMs) return { pairs: [], reason: "before-lock" };
  // The live feed, not the isolate's cached copy: a kick-off moved in the last
  // minute must be seen.
  const byId = new Map((await allFixtures(env, true)).map((m) => [String(m.id), m]));
  const slates = new Map();
  const pairs = [];
  for (const id of slot.fixtures) {
    const match = byId.get(String(id));
    if (!match) { reasons.push(`${id}:missing`); continue; }
    if (fixtureLockMs(match) !== slot.slotMs) { reasons.push(`${id}:moved`); continue; }
    if (!matchLocked(match, now)) { reasons.push(`${id}:not-locked`); continue; }
    if (isVoided(match) || isPostponed(match)) { reasons.push(`${id}:void-or-postponed`); continue; }
    for (const { code, period } of await leaguesForFixture(env, id)) {
      const key = `${code}|${period}`;
      if (!slates.has(key)) slates.set(key, await kvGet(env, slateKey(code, period)));
      const slate = slates.get(key);
      if (!isPublishedSlate(slate)) { reasons.push(`${id}:${code}:unpublished`); continue; }
      if (!(slate.fixtureIds || []).map(String).includes(String(id))) { reasons.push(`${id}:${code}:amended-out`); continue; }
      pairs.push({ code, period: String(period), fixtureId: String(id) });
    }
  }
  return { pairs, reason: pairs.length ? null : (reasons.join(",") || "nothing-listed").slice(0, 200) };
}

/**
 * FAN OUT — one job entry per opted-in player per slot, however many leagues
 * and fixtures they have in it. Reads: one league record and one member list
 * per sealed league, one member row per member, one push:<uid> per distinct
 * member. No KV writes: claims live in the slot's own SQLite.
 */
async function fanOutReveal(env, seal) {
  if (!apnsConfigured(env)) return { recipients: 0 };
  const byCode = new Map();
  for (const pair of seal.pairs) {
    if (!byCode.has(pair.code)) byCode.set(pair.code, new Set());
    byCode.get(pair.code).add(pair.fixtureId);
  }
  const byUid = new Map();
  for (const [code, fixtureIds] of byCode) {
    const league = await kvGet(env, `league:${code}`);
    if (!league) continue;
    for (const member of await members(env, league)) {
      if (member.since && member.since > seal.slotMs) continue;   // joined after lock
      if (!byUid.has(member.uid)) byUid.set(member.uid, { fixtures: new Set(), codes: new Set() });
      const entry = byUid.get(member.uid);
      for (const id of fixtureIds) entry.fixtures.add(id);
      entry.codes.add(code);
    }
  }
  const recipients = [];
  for (const [uid, entry] of [...byUid].sort((a, b) => a[0].localeCompare(b[0]))) {
    const push = await kvGet(env, `push:${uid}`);
    if (!push?.token || !alertOn(push, "reveal")) continue;       // v1.10: default on (migrated records keep an OFF)
    recipients.push({ uid, fixtures: entry.fixtures.size, codes: [...entry.codes].sort() });
  }
  const client = revealClient(env, slotName(seal.slotMs));
  const pending = new Set(await client.call("pending", { keys: recipients.map((r) => revealKey(r.uid, seal.slotMs)) }));
  const owed = recipients.filter((r) => pending.has(revealKey(r.uid, seal.slotMs)));
  const jobs = packAlertJobs({ v: 2, kind: "reveal", t: seal.slotMs, sealedAt: seal.sealedAt }, owed);
  for (const job of jobs) await env.NOTIFY_QUEUE.send(job);
  return { recipients: owed.length, jobs: jobs.length };
}

RevealSlot.handlers = {
  confirm: (env, slot, now) => confirmRevealSlot(env, slot, now),
  fanOut: (env, seal) => fanOutReveal(env, seal),
};

/**
 * Deliver one reveal or results job. Same shape as the reminder consumer:
 * claim first (one DO call), re-check everything per recipient on fresh reads,
 * send, record (one DO call). A key already sent is never granted again, so a
 * redelivered or retried message cannot send twice; the collapse id covers
 * the one window where APNs accepted and the record did not land.
 */
export async function deliverAlertJob(job, env, deps) {
  const now = deps.now();
  const kind = job.kind;
  const recipients = job.recipients || [];
  const stats = { sent: 0, dropped: 0, failed: 0, held: 0 };
  if (!recipients.length || !ALERT_KINDS[kind]) return { ack: true, stats };
  const spec = ALERT_KINDS[kind];
  // 1.12.2: a kind behind a flag (darts) is acked and dropped, unsent, once the
  // flag is off — switching DARTS_PUSH off also stops jobs already queued.
  if (spec.enabled && !spec.enabled(env)) {
    stats.dropped = recipients.length;
    return { ack: true, stats };
  }
  const expiresAt = spec.expiresAt(job);
  if (!Number.isFinite(expiresAt) || now >= expiresAt) {
    stats.dropped = recipients.length;
    return { ack: true, stats };                     // stale: drop, never send
  }
  const client = deps.revealSlot(spec.instance(job));
  const { granted, held } = await client.call("claim", { keys: recipients.map((r) => spec.key(job, r)), now });
  stats.held = held.length;
  let ack = held.length === 0;
  const gens = new Map(granted.map((g) => [g.key, g.gen]));
  const outcomes = [];
  for (const r of recipients) {
    const key = spec.key(job, r);
    if (!gens.has(key)) continue;
    const gen = gens.get(key);
    const drop = (reason) => { outcomes.push({ key, gen, result: "dropped", reason }); stats.dropped++; };
    const push = await deps.readPush(r.uid);
    if (!push?.token) { drop("no-token"); continue; }
    if (spec.v110Only && !isV110Client(push)) { drop("pre-1.10-client"); continue; }
    if (spec.minVersion && !atLeastAppVersion(push.appVersion, spec.minVersion)) { drop("old-client"); continue; }
    if (!alertOn(push, spec.pref)) { drop("off"); continue; }
    let member = false;
    for (const code of r.codes || []) {
      if (await deps.isMember(code, r.uid)) { member = true; break; }
    }
    if (!member) { drop("not-member"); continue; }
    const payload = await spec.payload(job, r, deps, push);
    if (!payload) { drop(spec.emptyReason || "nothing-to-say"); continue; }
    const expiration = spec.expiration(job, now, expiresAt);
    try {
      const response = await deps.sendPush(push.token, payload, env, {
        collapseId: spec.collapseId(job),
        expiration: Math.floor(expiration / 1000),
      });
      if (response.status === 410) { await deps.dropPushToken(r.uid, push.token); drop("unregistered"); continue; }
      if (response.ok) { outcomes.push({ key, gen, result: "sent" }); stats.sent++; continue; }
    } catch { /* transient; retried */ }
    outcomes.push({ key, gen, result: "failed" });
    stats.failed++;
    ack = false;
  }
  if (outcomes.length) await client.call("record", { outcomes, now });
  return { ack, stats };
}

/**
 * Every queued alert kind: where its exactly-once claims live, which
 * preference gates it, when it goes stale, and what it finally says. The lock
 * alert re-reads picks here, immediately before APNs.
 */
const ALERT_KINDS = {
  reveal: {
    pref: "reveal",
    instance: (job) => slotName(job.t),
    key: (job, r) => revealKey(r.uid, job.t),
    expiresAt: (job) => Number(job.sealedAt) + REVEAL_EXPIRY_MS,
    expiration: (job, now, expiresAt) => expiresAt,
    collapseId: (job) => revealCollapseId(job.t),
    payload: (job, r) => revealPayload({ slotMs: job.t, fixtures: r.fixtures }),
  },
  results: {
    pref: "results",
    instance: (job) => dayName(job.d),
    key: (job, r) => resultsAlertKey(r.uid, job.d),
    expiresAt: (job) => Number(job.deadline),
    expiration: (job, now, expiresAt) => Math.min(expiresAt, now + RESULTS_EXPIRY_MS),
    collapseId: (job) => resultsCollapseId(job.d),
    // 1.9 devices keep the "— and Week N is complete" variant; 1.10 drops it
    // (Round complete says so).
    payload: (job, r, deps, push) => resultsPayload({ date: job.d, pts: r.pts, matches: r.matches,
      weekLabel: isV110Client(push) ? null : (r.weekLabel || null) }),
  },
  lock: {
    pref: "lock",
    v110Only: true,
    instance: (job) => lockInstance(job.t),
    key: (job, r) => lockKey(r.uid, job.t),
    // Worthless once the games have kicked off.
    expiresAt: (job) => Number(job.t),
    expiration: (job, now, expiresAt) => expiresAt,
    collapseId: (job) => lockCollapseId(job.t),
    emptyReason: "picked",
    async payload(job, r, deps) {
      const still = [];
      for (const fixture of r.fixtures || []) {
        const picks = await deps.readPicks(fixture.id);
        if (!hasLivePick(picks?.[r.uid], Number(job.t), fixture.after ?? null)) still.push(fixture);
      }
      return lockAlertPayload({ kickoffMs: job.t, fixtures: still, leagueCode: chooseLeagueCodeOf(r.codes) });
    },
  },
  round: {
    pref: "roundComplete",
    v110Only: true,
    instance: (job) => roundInstance(job.s),
    key: (job, r) => roundKey(r.uid, job.s),
    expiresAt: (job) => Number(job.deadline),
    expiration: (job, now, expiresAt) => expiresAt,
    collapseId: (job) => roundCollapseId(job.s),
    payload: (job, r) => roundCompletePayload({ slotId: job.s, label: r.label, finishes: r.finishes }),
  },
  // 1.12.2 darts: "Day N is open" and "Picks lock in 1 hour" (darts/push.js), behind DARTS_PUSH.
  ...dartsAlertKinds({ lowestCode: (codes) => chooseLeagueCodeOf(codes) }),
};

/** A device whose push record states at least `min` (an unstated version is older). */
const atLeastAppVersion = (version, min) => validAppVersion(version) && compareVersions(version, min) >= 0;

/**
 * 1.12.2 — the darts push planner's tick (DARTS_PUSH on): every 10 minutes of
 * the 2-minute darts cron, only with the alert infrastructure bound (the
 * RevealSlot claims, the queue) and APNs configured. Never throws.
 */
export async function dartsPushTick(env, nowMs, { force = false } = {}) {
  if (!dartsPushOn(env) || !revealEnabled(env) || !apnsConfigured(env)) return null;
  if (!force && !dartsPushTickDue(nowMs)) return null;
  try {
    return await planDartsPushes(env, nowMs, {
      members: (e, league) => members(e, league),
      slot: (name) => revealClient(env, name),
      send: (job) => env.NOTIFY_QUEUE.send(job),
      alertOn, atLeast: atLeastAppVersion, pack: packAlertJobs,
    });
  } catch (error) {
    console.error(`darts.push.error ${String(error?.message || error).slice(0, 200)}`);
    return null;
  }
}

/** The lowest code, as reminders have always chosen: stable, no extra read. */
const chooseLeagueCodeOf = (codes) => [...new Set((codes || []).map(String))].sort()[0] || null;

/**
 * v1.10 — THE 1-HOUR LOCK ALERT. Replaces the kick-off reminder to everyone.
 *
 * Per PLAYER, not per league: for each kickoff time, the games a player has
 * not picked across every league and open slot they play, de-duplicated by
 * match, in ONE push an hour before. Different kickoff times are different
 * pushes; nothing unpicked is no push. Exactly-once is the RevealSlot claim
 * machinery, on an instance per kickoff time (`lock:<ms>`, key lk:<uid>:<ms>):
 * the cron fires four times inside the hour and a redelivered job cannot send
 * twice. The consumer re-reads picks immediately before APNs, so a game
 * picked after planning is dropped from the copy, and an all-picked player
 * gets nothing.
 */
export async function planLockAlerts(env, nowMs = Date.now()) {
  if (!revealEnabled(env) || !apnsConfigured(env)) return { kickoffs: 0, recipients: 0 };
  const due = new Map();
  for (const match of await allFixtures(env)) {
    const lockMs = fixtureLockMs(match);
    if (lockMs == null || lockMs <= nowMs || lockMs > nowMs + LOCK_ALERT_LEAD_MS) continue;
    if (!match.player1 || !match.player2) continue;
    if (isVoided(match) || isPostponed(match) || isRemovedStatus(match)) continue;
    if (!due.has(lockMs)) due.set(lockMs, []);
    due.get(lockMs).push(match);
  }
  const outcome = { kickoffs: 0, recipients: 0 };
  for (const [kickoffMs, matches] of [...due].sort((a, b) => a[0] - b[0])) {
    const recipients = await lockRecipients(env, kickoffMs, matches, nowMs);
    if (!recipients.length) continue;
    const client = revealClient(env, lockInstance(kickoffMs));
    const pending = new Set(await client.call("pending", { keys: recipients.map((r) => lockKey(r.uid, kickoffMs)) }));
    const owed = recipients.filter((r) => pending.has(lockKey(r.uid, kickoffMs)));
    const jobs = packAlertJobs({ v: 2, kind: "lock", t: kickoffMs }, owed);
    for (const job of jobs) await env.NOTIFY_QUEUE.send(job);
    outcome.kickoffs++;
    outcome.recipients += owed.length;
  }
  return outcome;
}

/** Who still owes a pick for this kickoff, with the games they owe. */
async function lockRecipients(env, kickoffMs, matches, nowMs) {
  const byId = new Map(matches.map((m) => [String(m.id), m]));
  const leagueCache = new Map();
  const slateCache = new Map();
  const byUid = new Map();
  for (const match of matches) {
    const id = String(match.id);
    for (const { code, period } of await leaguesForFixture(env, id)) {
      const slateId = `${code}|${period}`;
      if (!slateCache.has(slateId)) slateCache.set(slateId, await kvGet(env, slateKey(code, period)));
      const slate = slateCache.get(slateId);
      // The index is a hint; the slate is the authority.
      if (!isPublishedSlate(slate) || !(slate.fixtureIds || []).map(String).includes(id)) continue;
      if (!leagueCache.has(code)) {
        const league = await kvGet(env, `league:${code}`);
        leagueCache.set(code, league ? { league, members: await members(env, league) } : null);
      }
      const entry = leagueCache.get(code);
      if (!entry) continue;
      const mixed = isMixedLeague(entry.league);
      for (const member of entry.members) {
        if (member.since && member.since > nowMs) continue;
        if (!byUid.has(member.uid)) byUid.set(member.uid, { fixtures: new Map(), codes: new Set() });
        const mine = byUid.get(member.uid);
        // A fresh pick is required in a slot league for a rescheduled game.
        const freshAfter = mixed && Number.isFinite(match.slotPickAfter) ? match.slotPickAfter : null;
        const prior = mine.fixtures.get(id);
        mine.fixtures.set(id, prior == null ? freshAfter : Math.max(prior ?? -Infinity, freshAfter ?? -Infinity));
        mine.codes.add(code);
      }
    }
  }
  const picks = new Map();
  const recipients = [];
  for (const [uid, mine] of [...byUid].sort((a, b) => a[0].localeCompare(b[0]))) {
    const owed = [];
    for (const [id, freshAfter] of mine.fixtures) {
      if (!picks.has(id)) picks.set(id, (await kvGet(env, `picks:${id}`)) || {});
      if (hasLivePick(picks.get(id)[uid], kickoffMs, freshAfter)) continue;
      owed.push(id);
    }
    if (!owed.length) continue;
    const push = await kvGet(env, `push:${uid}`);
    if (!push?.token || !isV110Client(push) || !alertOn(push, "lock")) continue;
    const muted = Array.isArray(push.mute) ? push.mute : [];
    const games = owed.filter((id) => !muted.includes(competitionOfFixture(id))).sort();
    if (!games.length) continue;
    recipients.push({
      uid,
      codes: [...mine.codes].sort(),
      fixtures: games.map((id) => {
        const match = byId.get(id);
        const freshAfter = mine.fixtures.get(id);
        return {
          id, homeCode: teamCode(match.player1), awayCode: teamCode(match.player2),
          ...(Number.isFinite(freshAfter) ? { after: freshAfter } : {}),
        };
      }),
    });
  }
  return recipients;
}

/** A pick that will count: made before the lock, and after any void. */
function hasLivePick(raw, lockMs, freshAfter = null) {
  if (!raw) return false;
  if (Number.isFinite(freshAfter) && !(Number(raw.ts) > freshAfter)) return false;
  return Number.isFinite(Number(raw.ts)) ? Number(raw.ts) < lockMs : true;
}

/**
 * MATCHDAY RESULTS — after settlement, once per UK day per player.
 *
 * Confirmed by SETTLEMENT, never by the clock: a player is owed the alert only
 * when every one of their fixtures that day (across all their leagues,
 * postponed and void excluded) has a result. The day instance remembers the
 * settled count it last saw, so a tick on which nothing new settled costs one
 * DO call and no member reads.
 */
export async function planMatchdayResults(env, nowMs = Date.now()) {
  if (!revealEnabled(env) || !apnsConfigured(env)) return { days: 0 };
  const today = ukDate(nowMs);
  const dates = [today, previousUkDate(today)].filter((d) => nowMs <= resultsDeadlineMs(d));
  const all = await allFixtures(env);
  const outcome = { days: 0, recipients: 0 };
  for (const d of dates) {
    const dayFixtures = all.filter((m) => {
      const lockMs = fixtureLockMs(m);
      return lockMs != null && ukDate(lockMs) === d && !isVoided(m) && !isPostponed(m);
    });
    const settled = dayFixtures.filter((m) => normaliseResult(m)).length;
    if (!settled) continue;
    const client = revealClient(env, dayName(d));
    const { changed } = await client.call("dayCheck", { settled });
    if (!changed) continue;
    outcome.days++;
    outcome.recipients += await sendDayResults(env, d, dayFixtures, nowMs, client);
    await client.call("daySeen", { settled });
  }
  return outcome;
}

async function sendDayResults(env, d, dayFixtures, nowMs, client) {
  const fixtureById = new Map(dayFixtures.map((m) => [String(m.id), m]));
  const byCode = new Map();
  for (const match of dayFixtures) {
    for (const { code, period } of await leaguesForFixture(env, match.id)) {
      if (!byCode.has(code)) byCode.set(code, []);
      byCode.get(code).push({ id: String(match.id), period: String(period) });
    }
  }
  const leagues = new Map();
  const byUid = new Map();
  for (const [code, entries] of [...byCode].sort((a, b) => a[0].localeCompare(b[0]))) {
    const league = await kvGet(env, `league:${code}`);
    if (!league) continue;
    const listed = [];
    const slates = new Map();
    for (const entry of entries) {
      if (!slates.has(entry.period)) slates.set(entry.period, await readPublishedSlate(env, code, entry.period));
      const slate = slates.get(entry.period);
      // The index is a hint; the slate is the authority.
      if (slate && (slate.fixtureIds || []).map(String).includes(entry.id)) listed.push(entry);
    }
    if (!listed.length) continue;
    leagues.set(code, { league, slates, listed });
    for (const member of await members(env, league)) {
      for (const entry of listed) {
        const lockMs = fixtureLockMs(fixtureById.get(entry.id));
        if (member.since && member.since > lockMs) continue;
        if (!byUid.has(member.uid)) byUid.set(member.uid, { fixtures: new Set(), codes: new Map() });
        const mine = byUid.get(member.uid);
        mine.fixtures.add(entry.id);
        mine.codes.set(code, entry.period);
      }
    }
  }
  // Settled across EVERY league: one unsettled fixture anywhere holds the alert.
  const complete = [...byUid].filter(([, mine]) =>
    [...mine.fixtures].every((id) => normaliseResult(fixtureById.get(id))));
  if (!complete.length) return 0;
  const pending = new Set(await client.call("pending", { keys: complete.map(([uid]) => resultsAlertKey(uid, d)) }));
  const picks = new Map();
  // The v1.9 week-complete label, still computed for 1.9 devices (the consumer
  // drops it for 1.10 ones): every league of theirs that played today has its
  // whole week settled. Labelled by the lowest code, as reminders are.
  const weekDone = new Map();
  const weekLabelOf = async (code, period) => {
    const key = `${code}|${period}`;
    if (!weekDone.has(key)) {
      const { league, slates } = leagues.get(code);
      const byPeriod = poolByPeriod(await leagueFixtures(env, league), league);
      const round = slateFixtures(slates.get(period), byPeriod.get(period) || []);
      weekDone.set(key, roundComplete(round)
        ? periodTitleFor(league, period, weekNumberOf(period, orderedPeriods(byPeriod)), byPeriod.get(period))
        : null);
    }
    return weekDone.get(key);
  };
  // v1.10: a rescheduled slot game only counts a pick made after it was voided
  // — for a player who plays it in a round-slot (mixed) league.
  const mixedCodes = new Set([...leagues].filter(([, entry]) => isMixedLeague(entry.league)).map(([code]) => code));
  const recipients = [];
  for (const [uid, mine] of complete) {
    if (!pending.has(resultsAlertKey(uid, d))) continue;
    const push = await kvGet(env, `push:${uid}`);
    if (!push?.token || !alertOn(push, "results")) continue;      // v1.10: default on (migrated records keep an OFF)
    let pts = 0;
    const codes = [...mine.codes.keys()].sort();
    const freshOnly = codes.some((code) => mixedCodes.has(code));
    for (const id of mine.fixtures) {
      if (!picks.has(id)) picks.set(id, (await kvGet(env, `picks:${id}`)) || {});
      const match = fixtureById.get(id);
      let raw = picks.get(id)[uid];
      if (raw && freshOnly && Number.isFinite(match?.slotPickAfter) && !(Number(raw.ts) > match.slotPickAfter)) raw = null;
      const pick = pickValid(raw, fixtureLockMs(match)) ? raw : null;
      pts += scorePick(pick, normaliseResult(match)).pts;
    }
    const labels = [];
    for (const code of codes) labels.push(await weekLabelOf(code, mine.codes.get(code)));
    const weekLabel = !isV110Client(push) && labels.every(Boolean) ? labels[0] : null;
    recipients.push({ uid, pts, matches: mine.fixtures.size, codes, ...(weekLabel ? { weekLabel } : {}) });
  }
  const jobs = packAlertJobs({ v: 2, kind: "results", d, deadline: resultsDeadlineMs(d) }, recipients);
  for (const job of jobs) await env.NOTIFY_QUEUE.send(job);
  return recipients.length;
}

/**
 * v1.10 — ROUND COMPLETE. Upgrades the podium alert: ONE push per player per
 * round slot, combining every league they played it in, once the slot's last
 * result is final. Queued with a delay so it lands after that tick's results
 * alert. A single-competition league takes part through its official
 * matchweek (whose whole round sits in this slot); if only postponed games
 * hold its matchweek open, it is left out rather than holding the alert.
 */
export async function planRoundComplete(env, nowMs = Date.now()) {
  if (!revealEnabled(env) || !apnsConfigured(env)) return { slots: 0, recipients: 0 };
  const bySlot = new Map();
  for (const match of await allFixtures(env)) {
    if (!match.slotEra || !match.slot) continue;
    if (!bySlot.has(match.slot)) bySlot.set(match.slot, []);
    bySlot.get(match.slot).push(match);
  }
  const outcome = { slots: 0, recipients: 0 };
  for (const [slotId, list] of [...bySlot].sort((a, b) => comparePeriods(a[0], b[0]))) {
    const playing = list.filter((match) => !match.slotVoid && !isVoided(match));
    if (!playing.length) continue;
    const last = Math.max(...playing.map(kickoffMs));
    if (!Number.isFinite(last) || last > nowMs || last < nowMs - PODIUM_LOOKBACK_MS) continue;
    if (!playing.some((match) => normaliseResult(match))) continue;
    // The checkpoint is the slot's whole terminal composition, not a count of
    // results: a final game voided with no new result still moves it, so the
    // alert is never stranded. Claims keep the send itself exactly-once.
    const fingerprint = completionFingerprint(list, normaliseResult,
      (match) => match.slotVoid || isVoided(match) || isRemovedStatus(match));
    const client = revealClient(env, roundInstance(slotId));
    const { changed } = await client.call("dayCheck", { settled: fingerprint });
    if (!changed) continue;
    outcome.slots++;
    outcome.recipients += await sendRoundComplete(env, slotId, list, nowMs, client);
    await client.call("daySeen", { settled: fingerprint });
  }
  return outcome;
}

const completedRow = (match) => ({
  id: match.id,
  startMs: Date.parse(match.lockAt || match.startAt) || 0,
  result: normaliseResult(match),
  voided: isVoided(match),
  matchday: match.matchday,
});

async function sendRoundComplete(env, slotId, slotFixtures, nowMs, client) {
  const periods = new Map();
  for (const match of slotFixtures) {
    for (const { code, period } of await leaguesForFixture(env, match.id)) {
      if (!periods.has(code)) periods.set(code, new Set());
      periods.get(code).add(String(period));
    }
  }
  const byUid = new Map();
  for (const [code, set] of [...periods].sort((a, b) => a[0].localeCompare(b[0]))) {
    const league = await kvGet(env, `league:${code}`);
    if (!league) continue;
    const mixed = isMixedLeague(league);
    const byPeriod = poolByPeriod(await leagueFixtures(env, league), league);
    for (const period of set) {
      if (mixed && period !== slotId) continue;
      const slate = await readPublishedSlate(env, code, period);
      const round = slateFixtures(slate, byPeriod.get(period) || []);
      if (!round.length) continue;
      const complete = roundComplete(round);
      // A single-competition matchweek held open only by games that are not
      // being played in this slot (postponed, or rescheduled elsewhere) is left
      // out rather than holding everyone's alert.
      const playingHere = round.filter((match) => !normaliseResult(match) && !isVoided(match)
        && !isPostponed(match) && match.slot === slotId);
      const status = complete ? "done" : (!mixed && !playingHere.length ? "skip" : "wait");
      const memberList = await members(env, league);
      let rows = new Map();
      if (complete) {
        const picks = withoutStalePicks(await allPicks(env, round.map((match) => match.id)), round);
        rows = new Map(withSharedRank(computeTable(memberList, round.map(completedRow), picks)).map((row) => [row.uid, row]));
      }
      for (const member of memberList) {
        if (!byUid.has(member.uid)) byUid.set(member.uid, []);
        const row = rows.get(member.uid);
        byUid.get(member.uid).push({
          code, mixed, period, status,
          finish: row ? { code, place: row.rank, of: memberList.length, pts: row.pts } : null,
        });
      }
    }
  }
  const playingKicks = slotFixtures.filter((match) => !match.slotVoid).map(kickoffMs);
  const ready = [];
  for (const [uid, entries] of [...byUid].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (entries.some((entry) => entry.status === "wait")) continue;   // another league still playing
    const done = entries.filter((entry) => entry.status === "done" && entry.finish);
    if (!done.length) continue;
    const official = done.every((entry) => !entry.mixed) && new Set(done.map((entry) => entry.period)).size === 1;
    const label = official ? `Matchweek ${done[0].period}` : slotLabel(slotId, playingKicks, roundNames);
    ready.push({ uid, codes: done.map((entry) => entry.code).sort(), label, finishes: done.map((entry) => entry.finish) });
  }
  if (!ready.length) return 0;
  const pending = new Set(await client.call("pending", { keys: ready.map((r) => roundKey(r.uid, slotId)) }));
  const recipients = [];
  for (const r of ready) {
    if (!pending.has(roundKey(r.uid, slotId))) continue;
    const push = await kvGet(env, `push:${r.uid}`);
    if (!push?.token || !isV110Client(push) || !alertOn(push, "roundComplete")) continue;
    recipients.push(r);
  }
  const jobs = packAlertJobs({ v: 2, kind: "round", s: slotId, deadline: nowMs + ROUND_COMPLETE_EXPIRY_MS }, recipients);
  for (const job of jobs) await env.NOTIFY_QUEUE.send(job, { delaySeconds: ROUND_COMPLETE_DELAY_S });
  return recipients.length;
}

/**
 * GET /reveal-slot?uid=&t=<slotMs> — the reveal hub and cards.
 *
 * Refuses before the seal AND before the lock, so it never depends on the push
 * having been sent; membership is re-read on every call; nothing is cached.
 */
async function revealSlot(env, url) {
  const viewer = String(url.searchParams.get("uid") || "").trim();
  const t = Number(url.searchParams.get("t"));
  if (!viewer || !Number.isSafeInteger(t) || t <= 0) return json({ error: "uid and t required" }, 400, env);
  const noStore = { "cache-control": "private, no-store" };
  const locked = () => json({ locked: false }, 409, env, noStore);
  if (!env.REVEAL_SLOT) return locked();
  const serverNow = Date.now();
  const seal = await revealClient(env, slotName(t)).call("seal");
  if (!seal?.sealed || serverNow < seal.slotMs) return locked();
  const lockMs = seal.slotMs;
  const byCode = new Map();
  for (const pair of seal.pairs || []) {
    if (!byCode.has(pair.code)) byCode.set(pair.code, []);
    byCode.get(pair.code).push(pair);
  }
  const picks = new Map();
  const leagues = [];
  for (const code of [...byCode.keys()].sort()) {
    const league = await kvGet(env, `league:${code}`);
    if (!league) continue;
    const memberList = await members(env, league);
    if (!memberList.some((m) => m.uid === viewer)) continue;       // current members only
    const eligible = memberList.filter((m) => !m.since || lockMs >= m.since);
    const pairs = byCode.get(code);
    const period = pairs[0].period;
    const matchList = await leagueFixtures(env, league);
    const byPeriod = poolByPeriod(matchList, league);
    const weekNo = weekNumberOf(period, orderedPeriods(byPeriod));
    const fixtureRows = [];
    for (const pair of pairs) {
      const match = matchList.find((m) => String(m.id) === pair.fixtureId);
      if (!match) continue;
      if (!picks.has(pair.fixtureId)) picks.set(pair.fixtureId, (await kvGet(env, `picks:${pair.fixtureId}`)) || {});
      const stored = picks.get(pair.fixtureId);
      const rows = eligible.map((member) => {
        let raw = stored[member.uid];
        // v1.10: a rescheduled slot game never shows a pick made before its void.
        if (raw && Number.isFinite(match.pickAfter) && !(Number(raw.ts) > match.pickAfter)) raw = null;
        const pick = pickValid(raw, lockMs) ? raw : null;
        return {
          uid: member.uid, nick: member.nick, you: member.uid === viewer,
          p1: pick ? pick.p1 : null, p2: pick ? pick.p2 : null, noPick: !pick,
        };
      }).sort((a, b) => (b.you - a.you) || a.nick.localeCompare(b.nick));
      fixtureRows.push({
        id: pair.fixtureId, player1: match.player1, player2: match.player2, startAt: match.startAt,
        // Every member's row. (Until the held batch: 8 rows and `more`. `more` stays,
        // always 0: 1.12.1–1.12.3 apps read it — 0 means "nothing missing", so none
        // draws a "+N" line or re-reads the round for names it already has.)
        total: rows.length, more: 0, rows,
      });
    }
    if (!fixtureRows.length) continue;
    leagues.push({
      code, name: league.name, mixed: isMixedLeague(league), period,
      weekLabel: periodTitleFor(league, period, weekNo, byPeriod.get(period)), fixtures: fixtureRows,
    });
  }
  return json({
    t: lockMs,
    lockAt: new Date(lockMs).toISOString(),
    sealedAt: new Date(seal.sealedAt).toISOString(),
    leagues,
  }, 200, env, noStore);
}

/**
 * v1.9 §B: the once-a-day WeatherKit pass, on the 06:00 UK tick only. Every
 * other tick returns before reading anything; with the secrets absent, so does
 * this one. Failures are swallowed — a missed forecast is no pill, and the
 * next chance is the next pass, never a retry.
 */
export async function dailyWeather(env, nowMs, options = {}) {
  if (!weatherConfigured(env) || !isDailyPassTick(nowMs)) return null;
  try {
    const lists = {};
    for (const code of COMPETITION_CODES) {
      if (competitionConfigured(env, code)) lists[code] = await fixtures(env, code);
    }
    const stats = await weatherPass(env, lists, nowMs, options);
    for (const code of stats.changed) clearFixtureCache(code);
    return stats;
  } catch {
    return null;
  }
}

export default {
  async scheduled(event, env, ctx) {
    // Cron events carry the moment they were meant to fire. Using it rather than
    // the wall clock keeps a delayed sweep judging the week it was scheduled for.
    const nowMs = event?.scheduledTime ?? Date.now();
    // v1.12 tennis rides its own 5-minute cron and does nothing else; with the
    // flag off that tick is a no-op. Every other cron runs exactly as before.
    // v1.12 darts rides its own 2-minute cron; with the flag off that tick is a no-op.
    if (event?.cron === DARTS_CRON) {
      if (dartsEnabled(env)) {
        const tick = dartsTick(env, nowMs, { stats: (e) => dartsStatsTick(env, e, nowMs), leagues: (ev, year) => dartsLeaguesTick(env, ev, year, nowMs, tennisDeps()) });
        // 1.12.2: darts pushes ride the same tick, after its leagues pass (so a
        // day's selection is as fresh as it gets). DARTS_PUSH off: exactly as before.
        ctx.waitUntil(dartsPushOn(env) ? tick.then(() => dartsPushTick(env, nowMs)) : tick);
      }
      return;
    }
    if (event?.cron === TENNIS_CRON) {
      if (tennisEnabled(env)) ctx.waitUntil(tennisTick(env, nowMs, { leagues: (slam, year) => leaguesTick(env, slam, year, nowMs, tennisDeps()) }));
      return;
    }
    // One or the other, never both: the D2 planner replaces the broadcast the
    // moment its infrastructure exists, and nothing changes until it does.
    // v1.10: the per-player 1-hour lock alert replaces the kick-off reminder
    // wherever its infrastructure (the RevealSlot claims + queue) exists.
    // 1.9 devices keep the kick-off reminder; 1.10 devices get the lock alert
    // instead (each path skips the other's devices). One or the other per
    // device, never both.
    ctx.waitUntil(notifyEnabled(env) ? planKickoffReminders(env, nowMs) : notifyKickoffs(env));
    ctx.waitUntil(planLockAlerts(env, nowMs));
    // The results alert is confirmed by settlement, so it runs after it; the
    // round-complete alert runs after that, and is queued with a delay.
    ctx.waitUntil(autoSettle(env)
      .then(() => planMatchdayResults(env, nowMs))
      .then(() => planRoundComplete(env, nowMs)));
    ctx.waitUntil(planRevealSlots(env, nowMs));
    ctx.waitUntil(weeklyLoop(env, nowMs));
    ctx.waitUntil(podiumAnnouncements(env));
    ctx.waitUntil(dailyWeather(env, nowMs));
    // The season read's picks snapshot: fixtures that locked ≥10 minutes ago
    // join it each run, so each full time is in it by the next sweep.
    ctx.waitUntil(refreshPicksSnapshots(env, nowMs));
  },
  async fetch(request, env) {
    if (request.method === "OPTIONS") return applyCors(new Response(null, { headers: cors(env) }), env, request);
    return applyCors(await route(request, env), env, request);
  },
  /**
   * The queue consumer. max_batch_size is 1, so one batch is one job and a
   * consumer batch can never exceed 45 APNs requests.
   *
   * A message is acked when nothing is still owed, and retried when something
   * is — a transient APNs failure, or a triple another consumer's live lease
   * still holds. Acking there would silently lose the reminder.
   */
  async queue(batch, env) {
    const deps = notifyDeps(env);
    for (const message of batch.messages) {
      try {
        // Cloudflare's own delivery counter: attempt 1 is a first delivery,
        // anything higher is a retry and draws from the retry read pool.
        // v1.9: reveal and results jobs carry a kind; reminder jobs do not.
        const { ack } = message.body?.kind
          ? await deliverAlertJob(message.body, env, deps)
          : await deliverJob(message.body, env, deps, { attempt: message.attempts ?? 1 });
        if (ack) message.ack();
        else message.retry({ delaySeconds: NOTIFY_RETRY_DELAY_S });
      } catch {
        // Fail closed: no ack, so the queue redelivers rather than losing it.
        message.retry({ delaySeconds: NOTIFY_RETRY_DELAY_S });
      }
    }
  },
};

export { NotifyLedger };
export { LeagueRegistrar };
export { RevealSlot };
export { PrefsStore };
export { PickStore };

/** What the tennis league routes borrow from football: the same flows, on the tennis key space. */
function tennisDeps() {
  return {
    json, ensureUser, members, registrarCall, registrarEnabled, makeCode, randomBytes,
    leagueIntentKey, leagueMemberKey, joinLeague, leaveLeague, updateLeagueNick, kickMember,
    deleteLeague, deleteAccount,
  };
}

/**
 * POST /account/delete. With tennis on, the account's tennis side goes first
 * (football's own teardown on the tennis view, then the tennis data); the
 * football deletion then runs exactly as before and erases the account. A
 * player with no tennis gets football's answer byte for byte; one with tennis
 * gets it with a `tennis: { closed, succession }` field added.
 */
async function deleteAccountRoute(env, body) {
  if (!tennisEnabled(env) && !dartsEnabled(env)) return deleteAccount(env, body);
  const extra = {};
  if (tennisEnabled(env)) {
    const t = await tennisAccountDelete(env, body, tennisDeps());
    if (t.response) return t.response;
    if (t.tennis) extra.tennis = t.tennis;
  }
  if (dartsEnabled(env)) {
    const d = await dartsAccountDelete(env, body, tennisDeps());
    if (d.response) return d.response;
    if (d.darts) extra.darts = d.darts;
  }
  const res = await deleteAccount(env, body);
  if (!Object.keys(extra).length || res.status !== 200) return res;
  return json({ ...(await res.json()), ...extra }, 200, env);
}

/** /admin/recovery-reset: located through a tennis league (tennis on), it runs on the tennis view — the same account and recovery code. */
async function recoveryResetEnv(env, body) {
  if (!tennisEnabled(env) && !dartsEnabled(env)) return env;
  const code = String(body?.leagueCode || "").trim().toUpperCase();
  if (!code) return env;
  if (tennisEnabled(env) && (await env.KV.get(tleagueKey(code)))) return tennisEnv(env, "reset");
  if (dartsEnabled(env) && (await env.KV.get(dleagueKey(code)))) return sportEnv(env, SPORT_VIEWS.darts, "reset");
  return env;
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  try {
    if (request.method === "GET") {
      if (path === "/.well-known/apple-app-site-association" || path === "/apple-app-site-association") return appleAppSiteAssociation();
      if (path === "/" || path === "/health") return json({ ok: true, service: "prem-oracle-window" }, 200, env);
      if (path === "/me") return await getMe(env, url);
      if (path === "/fixtures") return await getFixtures(env, request);
      if (path === "/picks") return await getUserPicks(env, url);
      if (path === "/notification-prefs") return await getNotificationPrefs(env, url);
      if (path === "/reveal-slot") return await revealSlot(env, url);
      if (path === "/state") return await state(env, url);
      if (path === "/stats") return await stats(env, url);
      if (path.startsWith("/ics/")) return await fixtureIcs(env, url, path);
      // v1.10 F: the invite link preview (Open Graph). Not yet the shared link.
      if (path.startsWith("/join/")) return await invitePreview(env, path, (code) => kvGet(env, `league:${code}`));
      // v1.12 tennis reads. Flag off: falls through to the ordinary 404 below.
      // v1.12: the Home tab's sports, darts reads and the darts operator page. Flags off: the ordinary 404.
      if (path === "/sports" && (dartsEnabled(env) || tennisEnabled(env) || tennisHomeOn(env))) return json(sportsList(env, Date.now(), { darts: dartsEnabled(env), tennis: tennisEnabled(env) }), 200, env);
      if (path.startsWith("/darts/") && dartsEnabled(env)) {
        const darts = await dartsRoute(env, "GET", path, url, null, tennisDeps());
        if (darts) return darts;
      }
      if (path.startsWith("/admin/darts") && dartsEnabled(env)) {
        const admin = await dartsAdminRoute(env, request, path, url, null, json);
        if (admin) return admin;
      }
      if (path.startsWith("/tennis/") && tennisEnabled(env)) {
        const league = await tennisLeagueRoute(env, "GET", path, url, null, tennisDeps());
        if (league) return league;
        const r = await tennisRead(env, path);
        return json(r.body, r.status, env);
      }
    }
    if (request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      if (path === "/league") return await createLeague(env, body);
      if (path === "/join") return await joinLeague(env, body);
      if (path === "/league/delete") return await deleteLeague(env, body);
      if (path === "/league/kick") return await kickMember(env, body);
      if (path === "/profile") return await setProfile(env, body);
      if (path === "/league/nick") return await updateLeagueNick(env, body);
      if (path === "/league/slate") return await setSlate(env, body);
      if (path === "/league/weekly-rule") return await setWeeklyRule(env, body);
      if (path === "/league/custom-mix") return await setCustomMix(env, body);
      if (path === "/account/delete") return await deleteAccountRoute(env, body);
      if (path === "/restore") return await restore(env, body, request);
      if (path === "/pick") return await savePick(env, body);
      if (path === "/push-token") return await savePushToken(env, body);
      if (path === "/notification-prefs") return await setNotificationPrefs(env, body);
      if (path === "/admin/migration") return await migrationAdmin(env, body);
      if (path === "/admin/slate-index") return await slateIndexAdmin(env, body);
      if (path === "/admin/alerts") return await alertsAdmin(env, body);
      if (path === "/admin/alert-switch-events") return await alertSwitchEventsAdmin(env, body);
      if (path === "/admin/round-slots") return await roundSlotsAdmin(env, body);
      if (path === "/league/leave") return await leaveLeague(env, body);
      if (path === "/settle") return await settle(env, body);
      if (path === "/admin/recovery-reset") return await recoveryReset(await recoveryResetEnv(env, body), request, body);
      // v1.12 tennis writes. Flag off: falls through to the ordinary 404 below.
      if (path.startsWith("/tennis/") && tennisEnabled(env)) {
        const tennis = await tennisLeagueRoute(env, "POST", path, url, body, tennisDeps());
        if (tennis) return tennis;
      }
      if (path.startsWith("/darts/") && dartsEnabled(env)) {
        const darts = await dartsRoute(env, "POST", path, url, body, tennisDeps());
        if (darts) return darts;
      }
      if (path.startsWith("/admin/darts") && dartsEnabled(env)) {
        const admin = await dartsAdminRoute(env, request, path, url, body, json);
        if (admin) return admin;
      }
    }
    return json({ error: "not found" }, 404, env);
  } catch (error) {
    // A read that could not verify membership visibility fails closed, retryably,
    // rather than risk serving a provisional or released row (Slice A/B).
    if (error instanceof RegistrarUnavailableError) {
      return json({ error: "temporarily unavailable — please try again.", retryable: true }, 503, env);
    }
    return json({ error: "server error", detail: String(error?.message || error) }, 500, env);
  }
}
