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
//   tstate:<CODE>                     cron bookkeeping { revealed: [days], settled: [days], champion }
//   tev:<CODE>:<iso>:<type>:<day>     one notification EVENT (Phase 3 sends them)
//   tpicks:<slam>:<year>:<matchId>    { uid: { a, b, ts } } — mirrored by the PickStore
//                                     DO instance `tennis:<slam>:<year>:<matchId>`
import { SLAMS, currentOrNextSlam } from "./slams.js";
import { dayLock, picksForDay, autoPick, cutOff, applyWalkovers, validatePick, score } from "./logic.js";
import { snapshotKey, locksKey } from "./ingest.js";
import { tennisEnv } from "./kvview.js";
import { todayTable, tournamentTable, podium, champions } from "./tables.js";

export const tleagueKey = (code) => `tleague:${code}`;
export const tlinkKey = (football, slam, year) => `tlink:${football}:${slam}:${year}`;
export const tselKey = (code, day) => `tsel:${code}:${day}`;
export const tdayKey = (code, day) => `tday:${code}:${day}`;
export const tstateKey = (code) => `tstate:${code}`;
export const teventPrefix = (code) => `tev:${code}:`;
export const tpicksKey = (slam, year, matchId) => `tpicks:${slam}:${year}:${matchId}`;

const getJ = (env, key) => env.KV.get(key, "json");
const putJ = (env, key, value) => env.KV.put(key, JSON.stringify(value));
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
  await putJ(env, tleagueKey(code), league);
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
  await putJ(env, tleagueKey(code), league);
  for (const m of mates) {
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
  return deps.joinLeague(tennisEnv(env), body);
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
  const sel = await getJ(env, tselKey(league.code, day));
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
  const sel = await getJ(env, tselKey(league.code, match.day));
  if (!sel?.matchIds?.includes(matchId)) return deps.json({ error: "that match isn't in this league's games for the day" }, 409, env);
  const lockUtc = lockOf(data, match.day);
  if (!lockUtc || nowMs >= Date.parse(lockUtc)) return deps.json({ error: "picks are locked for this day" }, 403, env);
  const pick = { a: body.a, b: body.b };
  if (!validatePick(pick, match.bestOf)) {
    return deps.json({ error: match.bestOf === 5 ? "pick 3-0, 3-1 or 3-2 either way" : "pick 2-0 or 2-1 either way" }, 400, env);
  }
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
  const sel = await getJ(env, tselKey(league.code, day));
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

// ── the cron pass (inside the tennis tick, after the poll) ────────────────

const ACTIVE_BEFORE_LOCK_MS = 48 * 3_600_000;

/**
 * For every tennis league of this slam-year, for each day near its lock:
 *   admin days  — at the cut-off, an unpublished day gets autoPick (source "oracle");
 *   all days    — published as soon as every match is known (source "auto"), kept whole until the lock;
 *   before lock — the walkover rule (replace, tell the admin);
 *   at the lock — reveal; walkovers after it are void;
 *   settled     — day points stored; podium; the champion after the final day.
 * Notification EVENTS only (Phase 3 sends them).
 */
export async function leaguesTick(env, slam, year, nowMs, deps) {
  const data = await slamData(env, slam, year);
  if (!data.snap) return { leagues: 0 };
  const codes = [];
  let cursor;
  do {
    const page = await env.KV.list({ prefix: "tleague:", cursor });
    codes.push(...page.keys.map((k) => k.name.slice(8)));
    cursor = page.cursor;
    if (page.list_complete || !cursor) break;
  } while (cursor);
  const showCourts = SLAMS[slam].showCourts;
  let touched = 0;
  for (const code of codes) {
    const league = await getJ(env, tleagueKey(code));
    if (!league || league.slam !== slam || league.year !== year) continue;
    touched += 1;
    const state = (await getJ(env, tstateKey(code))) || { revealed: [], settled: [], champion: null };
    let dirty = false;
    for (const day of data.days) {
      if (state.settled.includes(day)) continue;
      const ms = data.byDay.get(day);
      const lockUtc = lockOf(data, day);
      if (!lockUtc) continue;
      const lockMs = Date.parse(lockUtc);
      if (nowMs < lockMs - ACTIVE_BEFORE_LOCK_MS) continue;
      const rule = picksForDay(ms);
      let sel = await getJ(env, tselKey(code, day));
      if (nowMs < lockMs) {
        if (rule.mode === "all") {
          const want = ms.filter((m) => m.status !== "walkover").map((m) => m.id);
          const same = sel && sel.matchIds.length === want.length && want.every((id) => sel.matchIds.includes(id));
          if (allKnown(ms) && !same) {
            const removed = sel ? sel.matchIds.filter((id) => !want.includes(id)) : [];
            const walkovers = removed.filter((id) => ms.find((m) => m.id === id)?.status === "walkover");
            const first = !sel;
            sel = await writeSelection(env, league, day, want, "auto", null, nowMs, sel,
              { replaced: walkovers.map((id) => ({ out: id, in: null, at: new Date(nowMs).toISOString() })) });
            if (removed.length) await dropPicks(env, league, day, removed, deps);
            await recordEvent(env, code, first ? "day_auto_published" : "day_auto_updated", day, { matchIds: want, notify: ["members"] }, nowMs);
            // An "all" day has no spare candidate: a walkover before the lock just leaves the day.
            if (walkovers.length) await recordEvent(env, code, "walkover_replaced", day, { replaced: walkovers.map((id) => ({ out: id, in: null })), notify: ["admin"] }, nowMs);
          }
        } else if (!sel) {
          const co = cutOff(ms, { lockUtc, log: () => {} });
          if (nowMs >= Date.parse(co.cutOffUtc)) {
            const ids = autoPick(ms, { showCourts }).map((m) => m.id);
            sel = await writeSelection(env, league, day, ids, "oracle", null, nowMs, null);
            await recordEvent(env, code, "day_oracle_published", day, { matchIds: ids, cutOffUtc: co.cutOffUtc, notify: ["admin", "members"] }, nowMs);
          }
        }
        if (sel && rule.mode === "admin") {
          const wo = applyWalkovers(sel.matchIds, ms, nowMs, { showCourts, lockUtc });
          if (wo.replaced.length) {
            const prevIds = sel.matchIds;
            sel = await writeSelection(env, league, day, wo.selected, sel.source, null, nowMs, sel, { replaced: wo.replaced.map((r) => ({ ...r, at: new Date(nowMs).toISOString() })) });
            await dropPicks(env, league, day, prevIds.filter((id) => !wo.selected.includes(id)), deps);
            await recordEvent(env, code, "walkover_replaced", day, { replaced: wo.replaced, notify: ["admin"] }, nowMs);
          }
        }
        continue;
      }
      // At or after the lock.
      if (!sel) {
        // Nothing was published in time (a missed tick): the Oracle's choice
        // stands so the day still counts; nobody could pick, so it scores 0.
        const ids = rule.mode === "admin" ? autoPick(ms, { showCourts }).map((m) => m.id) : ms.filter((m) => m.status !== "walkover").map((m) => m.id);
        sel = await writeSelection(env, league, day, ids, rule.mode === "admin" ? "oracle" : "auto", null, nowMs, null);
        await recordEvent(env, code, "day_published_late", day, { matchIds: ids, notify: ["admin"] }, nowMs);
      }
      if (!state.revealed.includes(day)) {
        state.revealed.push(day);
        dirty = true;
        await recordEvent(env, code, "day_revealed", day, { lockUtc, notify: ["members"] }, nowMs);
      }
      const voidNow = sel.matchIds.filter((id) => ms.find((m) => m.id === id)?.status === "walkover" && !(sel.voided || []).includes(id));
      if (voidNow.length) {
        sel = { ...sel, voided: [...(sel.voided || []), ...voidNow] };
        await putJ(env, tselKey(code, day), sel);
        await recordEvent(env, code, "walkover_void", day, { matchIds: voidNow, notify: ["members"] }, nowMs);
      }
      const chosen = sel.matchIds.map((id) => ms.find((m) => m.id === id)).filter(Boolean);
      if (chosen.length && chosen.every((m) => m.status === "final" || m.status === "retired" || m.status === "walkover")) {
        const people = await roster(env, league, deps);
        const picks = await readPicks(env, slam, year, chosen.map((m) => m.id));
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
        await putJ(env, tdayKey(code, day), { code, day, points, exact, nicks, voided, matchIds: chosen.map((m) => m.id), settledAt: new Date(nowMs).toISOString() });
        state.settled.push(day);
        dirty = true;
        const top = podium(todayTable(people, points, exact));
        await recordEvent(env, code, "day_settled", day, { podium: top, notify: ["members"] }, nowMs);
        if (day === data.finalDay) {
          const all = await settledDays(env, code, data.days);
          const champs = champions(tournamentTable(people, all, day).rows);
          state.champion = { day, uids: champs.map((c) => c.uid) };
          await recordEvent(env, code, "champion", day, { champions: champs, notify: ["members"] }, nowMs);
        }
      }
    }
    if (dirty) await putJ(env, tstateKey(code), state);
  }
  return { leagues: touched };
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
    if (path === "/tennis/league/leave") {
      const league = await loadLeague(env, upper(body.code));
      if (!league) return deps.json({ error: "league not found" }, 404, env);
      const res = await deps.leaveLeague(tennisEnv(env), body);
      if (res.status === 200) await recordEvent(env, league.code, "member_left", null, { uid: String(body.uid || ""), notify: ["admin"] }, nowMs);
      return res;
    }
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
