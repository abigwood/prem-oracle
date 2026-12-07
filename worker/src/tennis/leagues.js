// v1.12 tennis, Phase 2a: leagues, the admin's day selection, picks, scoring
// and tables — server only, every route behind TENNIS_ENABLED (the worker only
// calls in with the flag on).
//
// KV (all new key spaces; no football record is rewritten):
//   tleague:<CODE>                    { code, name, owner, sport: "tennis", slam, year, createdAt, linkedFrom? }
//   member:<CODE>:<uid>               shared with football (codes are unique across sports)
//   user:<uid>.tennisLeagues          the tennis list on the SAME account (football `leagues` untouched)
//   tlink:<FOOTBALL>:<slam>:<year>    → tennis code ("Add tennis" to a football league)
//   tsel:<CODE>:<day>                 the published selection for a tournament day
//   tday:<CODE>:<day>                 a settled day's points { uid: n }
//   tcron:<slam>:<year>               the cron's batch state for a slam-year: a round-robin
//                                     cursor and, per league, what it has done (one key, not
//                                     one per league, so a tick reads one record for all)
//   ttrace:<uid>                      every tennis league and pick a player ever had — what
//                                     an account deletion must scrub
//   tev:<CODE>:<iso>:<type>:<day>     one notification EVENT (Phase 3 sends them)
//   tpicks:<slam>:<year>:<matchId>    { uid: { a, b, ts } } — mirrored by the PickStore
//                                     DO instance `tennis:<slam>:<year>:<matchId>`
import { SLAMS, currentOrNextSlam } from "./slams.js";
import { dayLock, picksForDay, autoPick, cutOff, applyWalkovers, validatePick, score } from "./logic.js";
import { snapshotKey, locksKey } from "./ingest.js";
import { tennisEnv, leagueMetadata } from "./kvview.js";
import { todayTable, tournamentTable, podium, champions } from "./tables.js";

export const tleagueKey = (code) => `tleague:${code}`;
export const tlinkKey = (football, slam, year) => `tlink:${football}:${slam}:${year}`;
export const tselKey = (code, day) => `tsel:${code}:${day}`;
export const tdayKey = (code, day) => `tday:${code}:${day}`;
export const tstateKey = (code) => `tstate:${code}`; // Phase 2a's per-league cron state (cleaned on delete if present)
export const tcronKey = (slam, year) => `tcron:${slam}:${year}`;
export const ttraceKey = (uid) => `ttrace:${uid}`;
export const teventPrefix = (code) => `tev:${code}:`;
export const tpicksKey = (slam, year, matchId) => `tpicks:${slam}:${year}:${matchId}`;

const getJ = (env, key) => env.KV.get(key, "json");
const putJ = (env, key, value) => env.KV.put(key, JSON.stringify(value));
/** A tennis league record, with { slam, year } as KV metadata (the cron lists by it). */
const putLeague = (env, league) => env.KV.put(tleagueKey(league.code), JSON.stringify(league), { metadata: leagueMetadata(league) });
const upper = (v) => String(v || "").trim().toUpperCase();
const NOT_FOUND = { error: "not found" };
const EVENT_TTL_S = 120 * 24 * 3600;

// ── snapshot helpers ─────────────────────────────────────────────────────

async function slamData(env, slam, year) {
  const [snap, locks] = await Promise.all([getJ(env, snapshotKey(slam, year)), getJ(env, locksKey(slam, year))]);
  const byDay = new Map();
  for (const m of snap?.matches || []) {
    if (m.day == null) continue;
    if (!byDay.has(m.day)) byDay.set(m.day, []);
    byDay.get(m.day).push(m);
  }
  const days = [...byDay.keys()].sort((a, b) => a - b);
  return { snap, locks: locks?.days || {}, byDay, days, finalDay: days.length ? days[days.length - 1] : null };
}
const lockOf = (data, day) => data.locks[day]?.lockUtc ?? dayLock(data.byDay.get(day) || []);

/** Every player of every match known: an "all" day can be published. */
const allKnown = (ms) => ms.length > 0 && ms.every((m) => m.status === "walkover" || (m.p1?.name && m.p2?.name));

async function recordEvent(env, code, type, day, data = {}, nowMs = Date.now()) {
  const at = new Date(nowMs).toISOString();
  // Kept 120 days: long enough for Phase 3 to send them and a slam to finish.
  await env.KV.put(`${teventPrefix(code)}${at}:${type}:${day ?? "-"}`, JSON.stringify({ code, type, day: day ?? null, at, ...data }), { expirationTtl: EVENT_TTL_S });
}

export async function listEvents(env, code) {
  const out = [];
  let cursor;
  do {
    const page = await env.KV.list({ prefix: teventPrefix(code), cursor });
    for (const k of page.keys) out.push(await getJ(env, k.name));
    cursor = page.cursor;
    if (page.list_complete || !cursor) break;
  } while (cursor);
  return out.filter(Boolean).sort((a, b) => a.at.localeCompare(b.at));
}

async function roster(env, league, deps) {
  return (await deps.members(tennisEnv(env), league)).map((m) => ({ uid: m.uid, nick: m.nick, since: m.since }));
}

// ── picks storage (the football pattern: one ordered DO per match, KV mirror) ──

async function writePick(env, slam, year, matchId, uid, pick) {
  const kvKey = tpicksKey(slam, year, matchId);
  if (env.PICK_STORE) {
    const stub = env.PICK_STORE.get(env.PICK_STORE.idFromName(`tennis:${slam}:${year}:${matchId}`));
    const res = await stub.fetch("https://pick-store/rpc", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "tennisSet", kvKey, uid, pick }),
    });
    if (!res.ok) throw new Error(`pick store ${res.status}`);
    return (await res.json()).pick;
  }
  // No binding (rollback): the KV read-modify-write, as football's 1.9 path.
  const map = (await getJ(env, kvKey)) || {};
  if (pick) map[uid] = pick; else delete map[uid];
  await putJ(env, kvKey, map);
  return map[uid] ?? null;
}

const readPicks = async (env, slam, year, ids) =>
  Object.fromEntries(await Promise.all(ids.map(async (id) => [id, (await getJ(env, tpicksKey(slam, year, id))) || {}])));

/**
 * A pick on a match swapped out of a league's day is dropped — unless the same
 * player still has that match in another of their tennis leagues that day.
 */
async function dropPicks(env, league, day, removedIds, deps) {
  if (!removedIds.length) return 0;
  const people = await roster(env, league, deps);
  const picks = await readPicks(env, league.slam, league.year, removedIds);
  let dropped = 0;
  for (const m of people) {
    const held = removedIds.filter((id) => picks[id][m.uid]);
    if (!held.length) continue;
    const user = await getJ(env, `user:${m.uid}`);
    const elsewhere = new Set();
    for (const other of (user?.tennisLeagues || []).filter((c) => c !== league.code)) {
      const sel = await getJ(env, tselKey(other, day));
      for (const id of sel?.matchIds || []) elsewhere.add(id);
    }
    for (const id of held) {
      if (elsewhere.has(id)) continue;
      await writePick(env, league.slam, league.year, id, m.uid, null);
      dropped += 1;
    }
  }
  return dropped;
}

// ── selections ───────────────────────────────────────────────────────────

async function writeSelection(env, league, day, matchIds, source, by, nowMs, prev, extra = {}) {
  const at = new Date(nowMs).toISOString();
  const version = (prev?.version || 0) + 1;
  const sel = {
    code: league.code, slam: league.slam, year: league.year, day, matchIds: [...matchIds], source,
    version, publishedAt: prev?.publishedAt || at, publishedBy: prev?.publishedBy ?? by, updatedAt: at,
    history: [...(prev?.history || []), { version, matchIds: [...matchIds], source, by, at }],
    replaced: [...(prev?.replaced || []), ...(extra.replaced || [])],
    voided: prev?.voided || [],
  };
  await putJ(env, tselKey(league.code, day), sel);
  return sel;
}

/**
 * The day's selection, made on READ if the cron has not got to this league yet:
 * an admin day past its cut-off gets the Oracle's choice, an R16+ day whose
 * players are known gets every match. So a batched cron can lag a few ticks
 * behind a cut-off without anyone ever finding no games to pick.
 */
async function ensureSelection(env, league, day, data, nowMs) {
  const sel = await getJ(env, tselKey(league.code, day));
  if (sel) return sel;
  const ms = data.byDay.get(day);
  const lockUtc = ms && lockOf(data, day);
  if (!lockUtc) return null;
  const rule = picksForDay(ms);
  const showCourts = SLAMS[league.slam].showCourts;
  if (rule.mode === "admin") {
    const co = cutOff(ms, { lockUtc });
    if (nowMs < Date.parse(co.cutOffUtc)) return null;
    const ids = autoPick(ms, { showCourts }).map((m) => m.id);
    const made = await writeSelection(env, league, day, ids, "oracle", null, nowMs, null);
    await recordEvent(env, league.code, "day_oracle_published", day, { matchIds: ids, cutOffUtc: co.cutOffUtc, onRead: true, notify: ["admin", "members"] }, nowMs);
    return made;
  }
  if (!allKnown(ms)) return null;
  const ids = ms.filter((m) => m.status !== "walkover").map((m) => m.id);
  const made = await writeSelection(env, league, day, ids, "auto", null, nowMs, null);
  await recordEvent(env, league.code, "day_auto_published", day, { matchIds: ids, onRead: true, notify: ["members"] }, nowMs);
  return made;
}

/** Remember a tennis league or pick against the player, for account deletion. */
async function addTrace(env, uid, { league, slam, year, matchId } = {}) {
  const trace = (await getJ(env, ttraceKey(uid))) || { leagues: [], picks: {} };
  let dirty = false;
  if (league && !trace.leagues.includes(league)) { trace.leagues.push(league); dirty = true; }
  if (matchId) {
    const k = `${slam}:${year}`;
    trace.picks[k] = trace.picks[k] || [];
    if (!trace.picks[k].includes(matchId)) { trace.picks[k].push(matchId); dirty = true; }
  }
  if (dirty) await putJ(env, ttraceKey(uid), trace);
}

// ── handlers ─────────────────────────────────────────────────────────────

/** A new invite code, unique across BOTH sports and never one being torn down. */
async function newCode(env, deps) {
  for (let i = 0; i < 50; i++) {
    const code = deps.makeCode(deps.randomBytes);
    if (!(await env.KV.get(`league:${code}`)) && !(await env.KV.get(tleagueKey(code))) && !(await env.KV.get(deps.leagueIntentKey(code)))) return code;
  }
  throw new Error("could not allocate a league code");
}

function targetSlam(body, nowMs) {
  if (body.slam != null || body.year != null) {
    const slam = String(body.slam || "");
    const year = Number(body.year);
    return SLAMS[slam]?.mainDraw?.[year] ? { slam, year } : null;
  }
  const c = currentOrNextSlam(nowMs);
  return c ? { slam: c.slam, year: c.year } : null;
}

async function seedClaim(env, deps, code, uid, nick, since) {
  if (!deps.registrarEnabled(env)) return;
  try {
    const seed = await deps.registrarCall(env, code, "begin", { uid, nick, roster: [], now: since });
    if (seed.ok && !seed.committed) await deps.registrarCall(env, code, "commit", { uid, norm: seed.norm, fence: seed.fence, since, now: since });
  } catch { /* reconciled from the roster on the first join, as football's host seed */ }
}

async function addToAccount(env, uid, code) {
  const user = (await getJ(env, `user:${uid}`)) || null;
  if (!user) return;
  user.tennisLeagues = [...new Set([...(user.tennisLeagues || []), code])];
  await putJ(env, `user:${uid}`, user);
}

/** POST /tennis/league { uid, nickname?, name?, slam?, year? } — default: the current or next slam. */
async function createTennisLeague(env, body, deps, nowMs) {
  const uid = String(body.uid || "").trim();
  if (!uid) return deps.json({ error: "uid required" }, 400, env);
  const target = targetSlam(body, nowMs);
  if (!target) return deps.json({ error: "no slam is scheduled" }, 409, env);
  const tenv = tennisEnv(env);
  const user = await deps.ensureUser(tenv, uid, body.nickname);
  const code = await newCode(env, deps);
  const name = String(body.name || `${SLAMS[target.slam].name} Oracle`).trim().slice(0, 40);
  const league = { code, name, owner: uid, sport: "tennis", slam: target.slam, year: target.year, createdAt: nowMs };
  await putLeague(env, league);
  await addTrace(env, uid, { league: code });
  const nick = user.nickname || "Anon";
  await putJ(env, deps.leagueMemberKey(code, uid), { nick, since: nowMs });
  await addToAccount(env, uid, code);
  await seedClaim(env, deps, code, uid, nick, nowMs);
  await recordEvent(env, code, "league_created", null, { by: uid, slam: target.slam, year: target.year }, nowMs);
  return deps.json({ ok: true, code, name, sport: "tennis", slam: target.slam, year: target.year, recovery: user.recovery }, 200, env);
}

/**
 * POST /tennis/league/link { uid, code } — "Add tennis" to a football league:
 * its admin creates a tennis league for the current/next slam, pre-filled with
 * the same members under the same nicknames. Idempotent per football league
 * and slam-year. Members can leave it like any league.
 */
async function linkTennisLeague(env, body, deps, nowMs) {
  const uid = String(body.uid || "").trim();
  const football = upper(body.code);
  if (!uid || !football) return deps.json({ error: "uid and code required" }, 400, env);
  const source = await getJ(env, `league:${football}`);
  if (!source) return deps.json({ error: "league not found" }, 404, env);
  if (source.owner !== uid) return deps.json({ error: "only the league's admin can add tennis" }, 403, env);
  const target = targetSlam(body, nowMs);
  if (!target) return deps.json({ error: "no slam is scheduled" }, 409, env);
  const existing = await env.KV.get(tlinkKey(football, target.slam, target.year));
  if (existing && (await getJ(env, tleagueKey(existing)))) {
    const league = await getJ(env, tleagueKey(existing));
    return deps.json({ ok: true, existing: true, code: existing, name: league.name, sport: "tennis", slam: league.slam, year: league.year, linkedFrom: football }, 200, env);
  }
  const mates = await deps.members(env, source);
  const code = await newCode(env, deps);
  const league = { code, name: source.name, owner: uid, sport: "tennis", slam: target.slam, year: target.year, createdAt: nowMs, linkedFrom: football };
  await putLeague(env, league);
  for (const m of mates) {
    await addTrace(env, m.uid, { league: code });
    await putJ(env, deps.leagueMemberKey(code, m.uid), { nick: m.nick, since: nowMs });
    await addToAccount(env, m.uid, code);
    await seedClaim(env, deps, code, m.uid, m.nick, nowMs);
  }
  await env.KV.put(tlinkKey(football, target.slam, target.year), code);
  await recordEvent(env, code, "league_linked", null, { by: uid, from: football, members: mates.length, notify: ["members"] }, nowMs);
  return deps.json({ ok: true, code, name: league.name, sport: "tennis", slam: target.slam, year: target.year, linkedFrom: football, members: mates.length }, 200, env);
}

/** POST /tennis/join { uid, code, nick } — football's own join, on the tennis key space. */
async function joinTennisLeague(env, body, deps) {
  const code = upper(body.code);
  if (code && !(await env.KV.get(tleagueKey(code))) && (await env.KV.get(`league:${code}`))) {
    return deps.json({ error: "That's a football league code.", sport: "football" }, 409, env);
  }
  const res = await deps.joinLeague(tennisEnv(env), body);
  if (res.status === 200) await addTrace(env, String(body.uid || "").trim(), { league: code });
  return res;
}

/** GET /tennis/me?uid= — the player's tennis leagues, the slam, and football leagues they could add tennis to. */
async function tennisMe(env, url, deps, nowMs) {
  const uid = url.searchParams.get("uid") || "";
  const user = uid ? await getJ(env, `user:${uid}`) : null;
  const current = currentOrNextSlam(nowMs);
  const leagues = [];
  for (const code of user?.tennisLeagues || []) {
    const l = await getJ(env, tleagueKey(code));
    if (l) leagues.push({ code, name: l.name, slam: l.slam, year: l.year, owner: l.owner, isAdmin: l.owner === uid, linkedFrom: l.linkedFrom || null });
  }
  const canAddTennis = [];
  if (current) {
    for (const code of user?.leagues || []) {
      const l = await getJ(env, `league:${code}`);
      if (!l || l.owner !== uid) continue;
      if (await env.KV.get(tlinkKey(code, current.slam, current.year))) continue;
      canAddTennis.push({ code, name: l.name, members: (await deps.members(env, l)).length });
    }
  }
  return deps.json({ uid, nickname: user?.nickname || null, recovery: user?.recovery || null, slam: current, leagues, canAddTennis }, 200, env);
}

async function loadLeague(env, code) {
  return code ? getJ(env, tleagueKey(code)) : null;
}
const isMember = async (env, deps, code, uid) => !!uid && !!(await env.KV.get(deps.leagueMemberKey(code, uid)));

/** GET /tennis/league/{code}?uid= */
async function leagueSummary(env, league, uid, deps, nowMs) {
  const data = await slamData(env, league.slam, league.year);
  const people = await roster(env, league, deps);
  const days = [];
  for (const day of data.days) {
    const ms = data.byDay.get(day);
    const lockUtc = lockOf(data, day);
    const sel = await getJ(env, tselKey(league.code, day));
    days.push({ day, date: ms[0].tournamentDay, rule: picksForDay(ms), lockUtc, locked: lockUtc ? nowMs >= Date.parse(lockUtc) : false,
      published: !!sel, source: sel?.source || null, settled: !!(await env.KV.get(tdayKey(league.code, day))) });
  }
  return { code: league.code, name: league.name, sport: "tennis", slam: league.slam, year: league.year, owner: league.owner,
    isAdmin: league.owner === uid, linkedFrom: league.linkedFrom || null, skin: SLAMS[league.slam].skin,
    members: people.map(({ uid: u, nick }) => ({ uid: u, nick })), days };
}

/** GET /tennis/league/{code}/day/{n}/options?uid= — the admin's choice: every match, autoPick pre-ticked. */
async function dayOptions(env, league, day, uid, nowMs) {
  if (league.owner !== uid) return { status: 403, body: { error: "only the league's admin can choose the games" } };
  const data = await slamData(env, league.slam, league.year);
  const ms = data.byDay.get(day);
  if (!ms) return { status: 404, body: NOT_FOUND };
  const lockUtc = lockOf(data, day);
  const rule = picksForDay(ms);
  const co = lockUtc ? cutOff(ms, { lockUtc }) : null;
  const sel = await ensureSelection(env, league, day, data, nowMs);
  const locked = lockUtc ? nowMs >= Date.parse(lockUtc) : false;
  const preTicked = rule.mode === "admin" ? autoPick(ms, { showCourts: SLAMS[league.slam].showCourts }).map((m) => m.id) : ms.filter((m) => m.status !== "walkover").map((m) => m.id);
  return { status: 200, body: {
    code: league.code, day, date: ms[0].tournamentDay, rule, lockUtc, cutOffUtc: co?.cutOffUtc ?? null, locked,
    canPublish: rule.mode === "admin" && !sel && !!co && nowMs < Date.parse(co.cutOffUtc),
    canSwap: rule.mode === "admin" && !!sel && !locked,
    preTicked, selection: sel ? { matchIds: sel.matchIds, source: sel.source, version: sel.version } : null, matches: ms,
  } };
}

/**
 * POST /tennis/league/publish { uid, code, day, matchIds } — admin days only:
 * exactly the rule's count (6), all on that day, none started; a first publish
 * before the cut-off; a swap (changing a published set, the Oracle's included)
 * until the day lock.
 */
async function publishDay(env, body, deps, nowMs) {
  const uid = String(body.uid || "").trim();
  const league = await loadLeague(env, upper(body.code));
  const day = Number(body.day);
  if (!league) return deps.json({ error: "league not found" }, 404, env);
  if (league.owner !== uid) return deps.json({ error: "only the league's admin can choose the games" }, 403, env);
  const data = await slamData(env, league.slam, league.year);
  const ms = data.byDay.get(day);
  if (!ms) return deps.json({ error: "no matches that day" }, 404, env);
  const lockUtc = lockOf(data, day);
  if (!lockUtc || nowMs >= Date.parse(lockUtc)) return deps.json({ error: "this day has locked" }, 409, env);
  const rule = picksForDay(ms);
  if (rule.mode !== "admin") return deps.json({ error: "every match counts this day; there is nothing to choose" }, 409, env);
  const ids = [...new Set((Array.isArray(body.matchIds) ? body.matchIds : []).map(String))];
  if (ids.length !== rule.count) return deps.json({ error: `choose exactly ${rule.count} matches` }, 400, env);
  const byId = new Map(ms.map((m) => [m.id, m]));
  for (const id of ids) {
    const m = byId.get(id);
    if (!m) return deps.json({ error: "every match must be on that day", matchId: id }, 400, env);
    if (m.status === "walkover") return deps.json({ error: "that match is a walkover", matchId: id }, 409, env);
    if (m.status !== "scheduled" || (m.startUtc && nowMs >= Date.parse(m.startUtc))) return deps.json({ error: "that match has started", matchId: id }, 409, env);
  }
  const prev = await getJ(env, tselKey(league.code, day));
  if (!prev) {
    const co = cutOff(ms, { lockUtc });
    if (nowMs >= Date.parse(co.cutOffUtc)) return deps.json({ error: "the cut-off has passed; the Oracle chooses", cutOffUtc: co.cutOffUtc }, 409, env);
    const sel = await writeSelection(env, league, day, ids, "admin", uid, nowMs, null);
    await recordEvent(env, league.code, "day_published", day, { by: uid, matchIds: ids, notify: ["members"] }, nowMs);
    return deps.json({ ok: true, day, matchIds: sel.matchIds, source: sel.source, version: sel.version }, 200, env);
  }
  const removed = prev.matchIds.filter((id) => !ids.includes(id));
  const added = ids.filter((id) => !prev.matchIds.includes(id));
  if (!removed.length && !added.length) return deps.json({ ok: true, unchanged: true, day, matchIds: prev.matchIds, source: prev.source, version: prev.version }, 200, env);
  const sel = await writeSelection(env, league, day, ids, "admin", uid, nowMs, prev);
  const dropped = await dropPicks(env, league, day, removed, deps);
  await recordEvent(env, league.code, "day_swapped", day, { by: uid, out: removed, in: added, droppedPicks: dropped, notify: ["members"] }, nowMs);
  return deps.json({ ok: true, swapped: true, day, matchIds: sel.matchIds, source: sel.source, version: sel.version, out: removed, in: added }, 200, env);
}

/** POST /tennis/pick { uid, code, matchId, a, b } — sets won by p1 (a) and p2 (b). */
async function savePick(env, body, deps, nowMs) {
  const uid = String(body.uid || "").trim();
  const league = await loadLeague(env, upper(body.code));
  const matchId = String(body.matchId || "");
  if (!uid || !league || !matchId) return deps.json({ error: "uid, code and matchId required" }, 400, env);
  if (!(await isMember(env, deps, league.code, uid))) return deps.json({ error: "not a member of this league" }, 403, env);
  const data = await slamData(env, league.slam, league.year);
  const match = data.snap?.matches?.find((m) => m.id === matchId);
  if (!match) return deps.json({ error: "match not found" }, 404, env);
  const sel = await ensureSelection(env, league, match.day, data, nowMs);
  if (!sel?.matchIds?.includes(matchId)) return deps.json({ error: "that match isn't in this league's games for the day" }, 409, env);
  const lockUtc = lockOf(data, match.day);
  if (!lockUtc || nowMs >= Date.parse(lockUtc)) return deps.json({ error: "picks are locked for this day" }, 403, env);
  const pick = { a: body.a, b: body.b };
  if (!validatePick(pick, match.bestOf)) {
    return deps.json({ error: match.bestOf === 5 ? "pick 3-0, 3-1 or 3-2 either way" : "pick 2-0 or 2-1 either way" }, 400, env);
  }
  await addTrace(env, uid, { slam: league.slam, year: league.year, matchId });
  const stored = await writePick(env, league.slam, league.year, matchId, uid, { ...pick, ts: nowMs });
  return deps.json({ ok: true, matchId, pick: { a: stored.a, b: stored.b } }, 200, env);
}

/**
 * GET /tennis/league/{code}/day/{n}?uid= — the day as a member sees it. Before
 * the lock, mates' picks are hidden (a count per match only); from the lock,
 * everyone's picks, and their points once results are in.
 */
async function dayView(env, league, day, uid, deps, nowMs) {
  const data = await slamData(env, league.slam, league.year);
  const ms = data.byDay.get(day);
  if (!ms) return { status: 404, body: NOT_FOUND };
  const lockUtc = lockOf(data, day);
  const locked = lockUtc ? nowMs >= Date.parse(lockUtc) : false;
  const sel = await ensureSelection(env, league, day, data, nowMs);
  const byId = new Map(ms.map((m) => [m.id, m]));
  const matches = (sel?.matchIds || []).map((id) => byId.get(id)).filter(Boolean);
  const picks = await readPicks(env, league.slam, league.year, matches.map((m) => m.id));
  const people = await roster(env, league, deps);
  const my = {};
  const mates = {};
  for (const m of matches) {
    const p = picks[m.id];
    if (p[uid]) my[m.id] = { a: p[uid].a, b: p[uid].b, ...(locked ? score(p[uid], m) : {}) };
    if (!locked) {
      mates[m.id] = { count: people.filter((x) => p[x.uid]).length };
    } else {
      mates[m.id] = people.filter((x) => x.uid !== uid).map((x) => (p[x.uid]
        ? { uid: x.uid, nick: x.nick, a: p[x.uid].a, b: p[x.uid].b, ...score(p[x.uid], m) }
        : { uid: x.uid, nick: x.nick, a: null, b: null, points: m.status === "walkover" || m.status === "retired" ? 0 : null, missed: true }));
    }
  }
  const co = lockUtc ? cutOff(ms, { lockUtc }) : null;
  return { status: 200, body: {
    code: league.code, slam: league.slam, year: league.year, day, date: ms[0].tournamentDay, rule: picksForDay(ms),
    lockUtc, cutOffUtc: co?.cutOffUtc ?? null, locked, revealed: locked,
    selection: sel ? { matchIds: sel.matchIds, source: sel.source, version: sel.version, voided: sel.voided || [], replaced: sel.replaced || [] } : null,
    matches: matches.map((m) => ({ ...m, void: m.status === "walkover" || m.status === "retired" })),
    myPicks: my, mates,
  } };
}

async function settledDays(env, code, days) {
  const out = [];
  for (const day of days) {
    const d = await getJ(env, tdayKey(code, day));
    if (d) out.push(d);
  }
  return out;
}

/** GET /tennis/league/{code}/table?uid=&day=n — Today, Tournament (with movement), the day's podium, the champion. */
async function tables(env, league, dayParam, deps) {
  const data = await slamData(env, league.slam, league.year);
  const people = await roster(env, league, deps);
  const settled = await settledDays(env, league.code, data.days);
  const day = dayParam != null ? Number(dayParam) : (settled.length ? settled[settled.length - 1].day : null);
  if (day == null) return { status: 200, body: { code: league.code, day: null, today: null, tournament: null, podium: null, champion: null } };
  const today = settled.find((d) => d.day === day) || null;
  // A settled day's table is the members of that day (a later joiner is not on
  // it; someone who has since left still is), under their current nickname.
  const nickNow = new Map(people.map((p) => [p.uid, p.nick]));
  const dayPeople = today ? Object.keys(today.points).map((u) => ({ uid: u, nick: nickNow.get(u) ?? today.nicks?.[u] ?? "Anon" })) : people;
  const todayRows = todayTable(dayPeople, today?.points || {}, today?.exact || {});
  const tour = tournamentTable(people, settled, day);
  const finalDone = data.finalDay != null && settled.some((d) => d.day === data.finalDay) && day >= data.finalDay;
  return { status: 200, body: {
    code: league.code, day, settled: !!today,
    today: { day, settled: !!today, voided: today?.voided || [], rows: todayRows },
    tournament: tour,
    podium: today ? podium(todayRows) : null,
    champion: finalDone ? champions(tour.rows) : null,
  } };
}

// ── deletion ─────────────────────────────────────────────────────────────

async function listKeys(env, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await env.KV.list({ prefix, cursor });
    out.push(...page.keys.map((k) => k.name));
    cursor = page.cursor;
    if (page.list_complete || !cursor) break;
  } while (cursor);
  return out;
}

/**
 * Everything a deleted tennis league leaves besides what football's delete
 * flow removes (record, member rows, account links, registrar): its
 * selections, settled days, cron state, events and the "Add tennis" link.
 * Picks stay (they are per match and shared); nothing shows them for a league
 * that no longer exists.
 */
async function purgeLeagueData(env, code, league) {
  const keys = [
    ...(await listKeys(env, `tsel:${code}:`)), ...(await listKeys(env, `tday:${code}:`)), ...(await listKeys(env, teventPrefix(code))),
    tstateKey(code),
  ];
  await Promise.all(keys.map((k) => env.KV.delete(k)));
  if (league?.linkedFrom) {
    const link = tlinkKey(league.linkedFrom, league.slam, league.year);
    if ((await env.KV.get(link)) === code) await env.KV.delete(link);
  }
}

/** POST /tennis/league/delete { uid, code } — football's own delete (same rules, same answer), then the tennis data. */
async function deleteTennisLeague(env, body, deps) {
  const code = upper(body.code);
  const league = await loadLeague(env, code);
  const res = await deps.deleteLeague(tennisEnv(env), body);
  if (res.status === 200) await purgeLeagueData(env, code, league);
  return res;
}

/** POST /tennis/league/leave — football's leave; the sole last member's leave deletes the league. */
async function leaveTennisLeague(env, body, deps, nowMs) {
  const league = await loadLeague(env, upper(body.code));
  if (!league) return deps.json({ error: "league not found" }, 404, env);
  const uid = String(body.uid || "").trim();
  const res = await deps.leaveLeague(tennisEnv(env), body);
  if (res.status === 200) {
    await recordEvent(env, league.code, "member_left", null, { uid, notify: ["admin"] }, nowMs);
    const out = await res.clone().json();
    if (out.succession) await recordEvent(env, league.code, "admin_succession", null, { owner: out.succession.owner, notify: ["admin"] }, nowMs);
    return res;
  }
  if (res.status === 409 && league.owner === uid && /only member/.test((await res.clone().json()).error || "")) {
    return deleteTennisLeague(env, { uid, code: league.code }, deps);
  }
  return res;
}

/** Remove every trace of `uid` from a JSON value: its keys, strings equal to it, and array rows carrying it. */
export function scrubUid(value, uid) {
  if (value === uid) return null;
  if (Array.isArray(value)) return value.filter((v) => !(v && typeof v === "object" && v.uid === uid)).map((v) => scrubUid(v, uid));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) if (k !== uid) out[k] = scrubUid(v, uid);
    return out;
  }
  return value;
}

async function scrubKey(env, key, uid, options) {
  const raw = await env.KV.get(key);
  if (raw == null || !raw.includes(uid)) return false;
  await env.KV.put(key, JSON.stringify(scrubUid(JSON.parse(raw), uid)), options);
  return true;
}

/**
 * The tennis pass of POST /account/delete. Football's own account teardown runs
 * on the tennis view (each tennis league: the departure lease, admin succession
 * or close, the member row, the registrar's name released), then the tennis
 * data is cleaned: closed leagues purged, the player's picks removed from every
 * match, and their uid scrubbed from every league's history. The football pass
 * runs after this one and erases the account, recovery and push record.
 * Returns { response } on a failure (retryable), else { tennis } (null when the
 * player had no tennis at all).
 */
export async function tennisAccountDelete(env, body, deps, nowMs = Date.now()) {
  const uid = String(body.uid || "").trim();
  if (!uid) return { tennis: null };
  const [user, intent, trace] = await Promise.all([getJ(env, `user:${uid}`), getJ(env, `tintent:account:${uid}`), getJ(env, ttraceKey(uid))]);
  const codes = [...new Set([...(intent?.codes || []), ...(user?.tennisLeagues || [])])];
  if (!codes.length && !intent && !trace) return { tennis: null };
  const before = Object.fromEntries(await Promise.all(codes.map(async (c) => [c, await loadLeague(env, c)])));
  const res = await deps.deleteAccount(tennisEnv(env, "account"), body);
  if (res.status !== 200) return { response: res };
  const done = await res.json();
  for (const code of done.closed || []) await purgeLeagueData(env, code, before[code]);
  for (const s of done.succession || []) await recordEvent(env, s.code, "admin_succession", null, { owner: s.owner, notify: ["admin"] }, nowMs);
  // Picks: every match the player ever picked, and a sweep of their slam-years.
  const slamYears = new Set(Object.keys(trace?.picks || {}));
  for (const l of Object.values(before)) if (l) slamYears.add(`${l.slam}:${l.year}`);
  for (const sy of slamYears) {
    const [slam, year] = sy.split(":");
    for (const key of await listKeys(env, `tpicks:${slam}:${year}:`)) {
      const map = await getJ(env, key);
      if (map && uid in map) await writePick(env, slam, Number(year), key.split(":").slice(3).join(":"), uid, null);
    }
    await scrubKey(env, tcronKey(slam, year), uid);
  }
  // History: every league they were ever in.
  for (const code of new Set([...(trace?.leagues || []), ...codes])) {
    for (const key of [...(await listKeys(env, `tsel:${code}:`)), ...(await listKeys(env, `tday:${code}:`)), tstateKey(code)]) await scrubKey(env, key, uid);
    for (const key of await listKeys(env, teventPrefix(code))) await scrubKey(env, key, uid, { expirationTtl: EVENT_TTL_S });
  }
  await env.KV.delete(ttraceKey(uid));
  return { tennis: { closed: done.closed || [], succession: done.succession || [] } };
}

// ── the cron pass (inside the tennis tick, after the poll), in batches ─────

/** KV operations one tick may spend on leagues (Cloudflare's cap is 1,000 per invocation). */
export const TICK_KV_BUDGET = 450;
/** Headroom kept for the largest single action (a settlement or the champion). */
const ACTION_RESERVE = 60;
/** A day whose cut-off or lock is this close (or past and not yet handled) goes first. */
const URGENT_MS = 15 * 60_000;
const ACTIVE_BEFORE_LOCK_MS = 48 * 3_600_000;

/** env with its KV operations counted. */
function counted(env) {
  const kv = env.KV;
  const c = { ops: 0 };
  const tally = (fn) => (...args) => { c.ops += 1; return fn(...args); };
  const KV = { get: tally(kv.get.bind(kv)), put: tally(kv.put.bind(kv)), delete: tally(kv.delete.bind(kv)), list: tally(kv.list.bind(kv)) };
  if (kv.getWithMetadata) KV.getWithMetadata = tally(kv.getWithMetadata.bind(kv));
  return { env: { ...env, KV }, c };
}

/** The slam-year's leagues, from the list's metadata (no reads), sorted by code. */
async function slamLeagues(env, slam, year) {
  const codes = [];
  let cursor;
  do {
    const page = await env.KV.list({ prefix: "tleague:", cursor });
    for (const k of page.keys) if (k.metadata?.slam === slam && Number(k.metadata?.year) === year) codes.push(k.name.slice(8));
    cursor = page.cursor;
    if (page.list_complete || !cursor) break;
  } while (cursor);
  return codes.sort();
}

const DONE = new Set(["final", "retired", "walkover"]);
const idsKey = (ids) => [...ids].sort().join(",");

/**
 * The cron pass for one slam-year, in batches. One record, tcron:<slam>:<year>,
 * holds a round-robin cursor and, per league, what has been done (published day
 * seen, auto set applied, walkovers handled, revealed, voids, settled, champion),
 * so a tick costs one read for all leagues and touches a league only when it
 * has something to do. Work is ordered:
 *   0  cut-off publishes and lock reveals that are due, and anything on a day
 *      whose cut-off or lock is within the next 15 minutes
 *   1  R16+ auto sets, walkover replacements, after-lock voids
 *   2  settlements (then the champion)
 * league by league from the cursor, until the tick's KV budget is spent; the
 * rest carries to the next tick. Reads make any missing selection on demand
 * (ensureSelection), so a lagging batch never leaves a league without games.
 * Notification EVENTS only (Phase 3 sends them).
 */
export async function leaguesTick(rawEnv, slam, year, nowMs, deps, { budget = TICK_KV_BUDGET } = {}) {
  const { env, c } = counted(rawEnv);
  const data = await slamData(env, slam, year);
  if (!data.snap) return { leagues: 0, actions: 0, ops: c.ops, pending: 0 };
  const codes = await slamLeagues(env, slam, year);
  const cron = (await getJ(env, tcronKey(slam, year))) || { cursor: null, leagues: {} };
  const showCourts = SLAMS[slam].showCourts;

  // Day facts, once per tick.
  const days = [];
  for (const day of data.days) {
    const ms = data.byDay.get(day);
    const lockUtc = lockOf(data, day);
    if (!lockUtc) continue;
    const lockMs = Date.parse(lockUtc);
    if (nowMs < lockMs - ACTIVE_BEFORE_LOCK_MS) continue;
    const rule = picksForDay(ms);
    const cutMs = rule.mode === "admin" ? Date.parse(cutOff(ms, { lockUtc }).cutOffUtc) : null;
    const wos = ms.filter((m) => m.status === "walkover").map((m) => m.id);
    days.push({
      day, ms, rule, lockUtc, lockMs, cutMs, wos, woKey: idsKey(wos),
      known: allKnown(ms), autoIds: ms.filter((m) => m.status !== "walkover").map((m) => m.id),
      urgent: [cutMs, lockMs].some((t) => t != null && t <= nowMs + URGENT_MS && t > nowMs - URGENT_MS),
    });
  }

  // The work list.
  const start = cron.cursor ? codes.findIndex((x) => x > cron.cursor) : 0;
  const order = start > 0 ? [...codes.slice(start), ...codes.slice(0, start)] : codes;
  const items = [];
  for (const [rank, code] of order.entries()) {
    const st = cron.leagues[code] ||= { pub: {}, auto: {}, wo: {}, rev: [], void: {}, set: [], champ: false };
    for (const d of days) {
      const k = String(d.day);
      if (st.set.includes(d.day)) continue;
      const add = (kind, prio) => items.push({ code, rank, d, kind, prio: d.urgent ? 0 : prio });
      if (nowMs < d.lockMs) {
        if (d.rule.mode === "admin" && nowMs >= d.cutMs && !st.pub[k]) add("oracle", 0);
        if (d.rule.mode === "all" && d.known && st.auto[k] !== idsKey(d.autoIds)) add("auto", 1);
        if (d.rule.mode === "admin" && st.pub[k] && d.wos.some((id) => st.pub[k].includes(id)) && st.wo[k] !== d.woKey) add("walkover", 1);
      } else if (!st.rev.includes(d.day)) {
        add("reveal", 0);
      } else {
        const chosen = st.pub[k] || [];
        const newVoids = d.wos.filter((id) => chosen.includes(id) && !(st.void[k] || []).includes(id));
        if (newVoids.length) add("void", 1);
        const byId = new Map(d.ms.map((m) => [m.id, m]));
        if (chosen.length && chosen.every((id) => DONE.has(byId.get(id)?.status))) add("settle", 2);
      }
    }
  }
  items.sort((a, b) => a.prio - b.prio || a.rank - b.rank || a.d.day - b.d.day);

  let actions = 0;
  let last = null;
  let pending = 0;
  // Picks are per match and shared by every league: read each match once a tick.
  const pickCache = new Map();
  const picksFor = async (ids) => {
    const missing = ids.filter((id) => !pickCache.has(id));
    if (missing.length) for (const [id, map] of Object.entries(await readPicks(env, slam, year, missing))) pickCache.set(id, map);
    return Object.fromEntries(ids.map((id) => [id, pickCache.get(id)]));
  };
  for (const it of items) {
    if (c.ops + ACTION_RESERVE > budget) { pending += 1; continue; }
    // Everything an action needs of the league is in its code and the slam-year
    // (the listing came from its metadata), so the record itself is never read.
    const league = { code: it.code, slam, year };
    const st = cron.leagues[it.code];
    const { d } = it;
    const k = String(d.day);
    let sel = await getJ(env, tselKey(it.code, d.day));
    if (it.kind === "oracle") {
      if (!sel) {
        const ids = autoPick(d.ms, { showCourts }).map((m) => m.id);
        sel = await writeSelection(env, league, d.day, ids, "oracle", null, nowMs, null);
        await recordEvent(env, it.code, "day_oracle_published", d.day, { matchIds: ids, cutOffUtc: new Date(d.cutMs).toISOString(), notify: ["admin", "members"] }, nowMs);
      }
      st.pub[k] = sel.matchIds;
    } else if (it.kind === "auto") {
      const want = d.autoIds;
      if (!sel || idsKey(sel.matchIds) !== idsKey(want)) {
        const removed = sel ? sel.matchIds.filter((id) => !want.includes(id)) : [];
        const walkovers = removed.filter((id) => d.wos.includes(id));
        const first = !sel;
        sel = await writeSelection(env, league, d.day, want, "auto", null, nowMs, sel,
          { replaced: walkovers.map((id) => ({ out: id, in: null, at: new Date(nowMs).toISOString() })) });
        if (removed.length) await dropPicks(env, league, d.day, removed, deps);
        await recordEvent(env, it.code, first ? "day_auto_published" : "day_auto_updated", d.day, { matchIds: want, notify: ["members"] }, nowMs);
        // An R16+ day has no spare candidate: a walkover before the lock just leaves the day.
        if (walkovers.length) await recordEvent(env, it.code, "walkover_replaced", d.day, { replaced: walkovers.map((id) => ({ out: id, in: null })), notify: ["admin"] }, nowMs);
      }
      st.auto[k] = idsKey(want);
      st.pub[k] = want;
    } else if (it.kind === "walkover") {
      if (sel) {
        const wo = applyWalkovers(sel.matchIds, d.ms, nowMs, { showCourts, lockUtc: d.lockUtc });
        if (wo.replaced.length) {
          const prevIds = sel.matchIds;
          sel = await writeSelection(env, league, d.day, wo.selected, sel.source, null, nowMs, sel, { replaced: wo.replaced.map((r) => ({ ...r, at: new Date(nowMs).toISOString() })) });
          await dropPicks(env, league, d.day, prevIds.filter((id) => !wo.selected.includes(id)), deps);
          await recordEvent(env, it.code, "walkover_replaced", d.day, { replaced: wo.replaced, notify: ["admin"] }, nowMs);
        }
        st.pub[k] = sel.matchIds;
      }
      st.wo[k] = d.woKey;
    } else if (it.kind === "reveal") {
      if (!sel) {
        // Nothing published by the lock (no read made it either): the Oracle's
        // choice stands so the day still counts; nobody could pick, so it scores 0.
        const ids = d.rule.mode === "admin" ? autoPick(d.ms, { showCourts }).map((m) => m.id) : d.autoIds;
        sel = await writeSelection(env, league, d.day, ids, d.rule.mode === "admin" ? "oracle" : "auto", null, nowMs, null);
        await recordEvent(env, it.code, "day_published_late", d.day, { matchIds: ids, notify: ["admin"] }, nowMs);
      }
      st.pub[k] = sel.matchIds;
      st.rev.push(d.day);
      await recordEvent(env, it.code, "day_revealed", d.day, { lockUtc: d.lockUtc, notify: ["members"] }, nowMs);
    } else if (it.kind === "void") {
      const voidNow = sel.matchIds.filter((id) => d.wos.includes(id) && !(sel.voided || []).includes(id));
      if (voidNow.length) {
        sel = { ...sel, voided: [...(sel.voided || []), ...voidNow] };
        await putJ(env, tselKey(it.code, d.day), sel);
        await recordEvent(env, it.code, "walkover_void", d.day, { matchIds: voidNow, notify: ["members"] }, nowMs);
      }
      st.void[k] = sel.voided || [];
    } else if (it.kind === "settle") {
      st.pub[k] = sel.matchIds;
      const chosen = sel.matchIds.map((id) => d.ms.find((m) => m.id === id)).filter(Boolean);
      if (chosen.length && chosen.every((m) => DONE.has(m.status))) {
        const people = await roster(env, league, deps);
        const picks = await picksFor(chosen.map((m) => m.id));
        const points = {};
        const exact = {};
        for (const p of people) { points[p.uid] = 0; exact[p.uid] = 0; }
        for (const m of chosen) {
          for (const p of people) {
            const pk = picks[m.id][p.uid];
            if (!pk) continue;
            const s = score(pk, m);
            points[p.uid] += s.points || 0;
            if (s.exact) exact[p.uid] += 1;
          }
        }
        const voided = chosen.filter((m) => m.status === "walkover" || m.status === "retired").map((m) => m.id);
        const nicks = Object.fromEntries(people.map((p) => [p.uid, p.nick]));
        await putJ(env, tdayKey(it.code, d.day), { code: it.code, day: d.day, points, exact, nicks, voided, matchIds: chosen.map((m) => m.id), settledAt: new Date(nowMs).toISOString() });
        st.set.push(d.day);
        await recordEvent(env, it.code, "day_settled", d.day, { podium: podium(todayTable(people, points, exact)), notify: ["members"] }, nowMs);
        if (d.day === data.finalDay && !st.champ) {
          const all = await settledDays(env, it.code, data.days);
          const champs = champions(tournamentTable(people, all, d.day).rows);
          st.champ = true;
          await recordEvent(env, it.code, "champion", d.day, { champions: champs, notify: ["members"] }, nowMs);
        }
      }
    }
    actions += 1;
    last = it.code;
  }
  // Forget leagues that no longer exist; move the cursor past the last league served.
  for (const code of Object.keys(cron.leagues)) if (!codes.includes(code)) delete cron.leagues[code];
  if (last) cron.cursor = last;
  await putJ(env, tcronKey(slam, year), cron);
  return { leagues: codes.length, actions, ops: c.ops, pending };
}

// ── routing ──────────────────────────────────────────────────────────────

const out = (deps, env, r) => deps.json(r.body, r.status, env);

/**
 * The tennis league routes. Returns a Response, or null when the path is not
 * one of these (the worker then tries the slam reads, then its ordinary 404).
 */
export async function tennisLeagueRoute(env, method, path, url, body, deps, nowMs = Date.now()) {
  if (method === "POST") {
    if (path === "/tennis/league") return createTennisLeague(env, body, deps, nowMs);
    if (path === "/tennis/league/link") return linkTennisLeague(env, body, deps, nowMs);
    if (path === "/tennis/join") return joinTennisLeague(env, body, deps);
    if (path === "/tennis/league/leave") return leaveTennisLeague(env, body, deps, nowMs);
    if (path === "/tennis/league/delete") return deleteTennisLeague(env, body, deps);
    if (path === "/tennis/league/nick") return deps.updateLeagueNick(tennisEnv(env), body);
    if (path === "/tennis/league/kick") return deps.kickMember(tennisEnv(env), body);
    if (path === "/tennis/league/publish") return publishDay(env, body, deps, nowMs);
    if (path === "/tennis/pick") return savePick(env, body, deps, nowMs);
    return null;
  }
  if (path === "/tennis/me") return tennisMe(env, url, deps, nowMs);
  const m = /^\/tennis\/league\/([A-Za-z0-9]+)(?:\/(table|events)|\/day\/(\d{1,2})(\/options)?)?$/.exec(path);
  if (!m) return null;
  const league = await loadLeague(env, upper(m[1]));
  if (!league) return deps.json(NOT_FOUND, 404, env);
  const uid = url.searchParams.get("uid") || "";
  if (!(await isMember(env, deps, league.code, uid))) return deps.json({ error: "not a member of this league" }, 403, env);
  if (m[2] === "table") return out(deps, env, await tables(env, league, url.searchParams.get("day"), deps));
  if (m[2] === "events") return deps.json({ code: league.code, events: await listEvents(env, league.code) }, 200, env);
  if (m[3] && m[4]) return out(deps, env, await dayOptions(env, league, Number(m[3]), uid, nowMs));
  if (m[3]) return out(deps, env, await dayView(env, league, Number(m[3]), uid, deps, nowMs));
  return deps.json(await leagueSummary(env, league, uid, deps, nowMs), 200, env);
}
