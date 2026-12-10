// v1.12 — the shared league engine for tennis and darts: leagues (create, link,
// join, leave, delete), the admin's day selection, picks, locks and reveals,
// scoring, tables, podiums, the champion, account deletion and the batched
// cron. Each sport is a DESCRIPTION (`S`) of its keys, its event data and its
// rules; nothing here knows tennis from darts.
//
// Per sport `S.p` (tennis "t", darts "d") the KV keys are:
//   <p>league:<CODE>                  the league record (KV metadata: S.metadata(record))
//   <p>link:<FOOTBALL>:<event>:<year> → the linked code ("Add tennis/darts")
//   <p>sel:<CODE>:<day>               the published selection for a day
//   <p>day:<CODE>:<day>               a settled day's points
//   <p>state:<CODE>                   (tennis Phase 2a only; cleaned on delete)
//   <p>cron:<event>:<year>            the cron's batch state
//   <p>trace:<uid>                    every league and pick a player had (account deletion)
//   <p>ev:<CODE>:<iso>:<type>:<day>   one notification EVENT
//   <p>picks:<event>:<year>:<matchId> { uid: { a, b, ts } } — mirrored by the PickStore
//                                     DO instance `<sport>:<event>:<year>:<matchId>`
//   user:<uid>.<S.userField>          the sport's list on the SAME account
// Members (member:<CODE>:<uid>), intents and the registrar are football's, shared.
//
// Locks: every match belongs to a LOCK GROUP (S.groupOf: tennis = its day,
// darts = its session). A match locks when its group does; picks are revealed
// per group. A day's cut-off is S.cutOff(day's matches, its FIRST lock).
import { todayTable, tournamentTable, podium, champions } from "../tennis/tables.js";

const getJ = (env, key) => env.KV.get(key, "json");
const putJ = (env, key, value) => env.KV.put(key, JSON.stringify(value));
const upper = (v) => String(v || "").trim().toUpperCase();
const NOT_FOUND = { error: "not found" };
const EVENT_TTL_S = 120 * 24 * 3600;
const DONE = new Set(["final", "retired", "walkover"]);
/** The results a settled day was scored on: a change (a provisional score revised, or final) re-settles it. */
const resultsKey = (ms) => ms.map((m) => `${m.id}:${m.status}:${m.s1 ?? ""}-${m.s2 ?? ""}:${m.provisional ? "p" : "f"}`).join("|");
const idsKey = (ids) => [...ids].sort().join(",");

export function keysFor(S) {
  const p = S.p;
  return {
    league: (code) => `${p}league:${code}`,
    link: (football, ev, year) => `${p}link:${football}:${ev}:${year}`,
    sel: (code, day) => `${p}sel:${code}:${day}`,
    day: (code, day) => `${p}day:${code}:${day}`,
    state: (code) => `${p}state:${code}`,
    cron: (ev, year) => `${p}cron:${ev}:${year}`,
    trace: (uid) => `${p}trace:${uid}`,
    events: (code) => `${p}ev:${code}:`,
    picks: (ev, year, id) => `${p}picks:${ev}:${year}:${id}`,
    intent: (uid) => `${p}intent:account:${uid}`,
    leaguePrefix: `${p}league:`,
  };
}

// ── event data ───────────────────────────────────────────────────────────

/** The event's matches by day, its persisted locks (by lock group) and its final day. */
export async function eventData(S, env, ev, year) {
  const [snap, locks] = await Promise.all([getJ(env, S.snapshotKey(ev, year)), getJ(env, S.locksKey(ev, year))]);
  const byDay = new Map();
  for (const m of snap?.matches || []) {
    if (m.day == null) continue;
    if (!byDay.has(m.day)) byDay.set(m.day, []);
    byDay.get(m.day).push(m);
  }
  const days = [...byDay.keys()].sort((a, b) => a - b);
  return { snap, locks: locks?.days || {}, byDay, days, finalDay: days.length ? days[days.length - 1] : null };
}

/** The lock groups of a day, in lock order: [{ group, lockUtc, ms }]. */
function groupsOf(S, data, day) {
  const ms = data.byDay.get(day) || [];
  const by = new Map();
  for (const m of ms) {
    const g = S.groupOf(m);
    if (!by.has(g)) by.set(g, []);
    by.get(g).push(m);
  }
  return [...by.entries()].map(([group, gm]) => ({ group, ms: gm, lockUtc: data.locks[group]?.lockUtc ?? S.groupLock(gm) }))
    .filter((g) => g.lockUtc).sort((a, b) => a.lockUtc.localeCompare(b.lockUtc));
}
/** A day's first lock (tennis: the day lock; darts: its first session). */
const firstLock = (S, data, day) => groupsOf(S, data, day)[0]?.lockUtc ?? null;
const lastLock = (S, data, day) => groupsOf(S, data, day).at(-1)?.lockUtc ?? null;
/** 1.12.2 (darts pushes): a day's first and last lock, or null when it has none. Read-only. */
export function dayLockSpan(S, data, day) {
  const groups = groupsOf(S, data, day);
  return groups.length ? { first: groups[0].lockUtc, last: groups.at(-1).lockUtc } : null;
}
/** One match's lock: its group's. */
function matchLock(S, data, m) {
  const g = S.groupOf(m);
  return data.locks[g]?.lockUtc ?? S.groupLock((data.byDay.get(m.day) || []).filter((x) => S.groupOf(x) === g));
}

// ── events, roster, picks ────────────────────────────────────────────────

async function recordEvent(S, env, code, type, day, data = {}, nowMs = Date.now()) {
  const at = new Date(nowMs).toISOString();
  // Kept 120 days: long enough for Phase 3 to send them and an event to finish.
  await env.KV.put(`${keysFor(S).events(code)}${at}:${type}:${day ?? "-"}`, JSON.stringify({ code, type, day: day ?? null, at, ...data }), { expirationTtl: EVENT_TTL_S });
}

export async function listEvents(S, env, code) {
  const out = [];
  let cursor;
  do {
    const page = await env.KV.list({ prefix: keysFor(S).events(code), cursor });
    for (const k of page.keys) out.push(await getJ(env, k.name));
    cursor = page.cursor;
    if (page.list_complete || !cursor) break;
  } while (cursor);
  return out.filter(Boolean).sort((a, b) => a.at.localeCompare(b.at));
}

async function roster(S, env, league, deps) {
  return (await deps.members(S.view(env), league)).map((m) => ({ uid: m.uid, nick: m.nick, since: m.since }));
}

async function writePick(S, env, ev, year, matchId, uid, pick) {
  const kvKey = keysFor(S).picks(ev, year, matchId);
  if (env.PICK_STORE) {
    const stub = env.PICK_STORE.get(env.PICK_STORE.idFromName(`${S.id}:${ev}:${year}:${matchId}`));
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

const readPicks = async (S, env, ev, year, ids) =>
  Object.fromEntries(await Promise.all(ids.map(async (id) => [id, (await getJ(env, keysFor(S).picks(ev, year, id))) || {}])));

/** A pick on a match swapped out of a league's day is dropped — unless the player still has that match in another league of theirs that day. */
async function dropPicks(S, env, league, day, removedIds, deps) {
  if (!removedIds.length) return 0;
  const { key: ev, year } = S.ev(league);
  const people = await roster(S, env, league, deps);
  const picks = await readPicks(S, env, ev, year, removedIds);
  let dropped = 0;
  for (const m of people) {
    const held = removedIds.filter((id) => picks[id][m.uid]);
    if (!held.length) continue;
    const user = await getJ(env, `user:${m.uid}`);
    const elsewhere = new Set();
    for (const other of (user?.[S.userField] || []).filter((c) => c !== league.code)) {
      const sel = await getJ(env, keysFor(S).sel(other, day));
      for (const id of sel?.matchIds || []) elsewhere.add(id);
    }
    for (const id of held) {
      if (elsewhere.has(id)) continue;
      await writePick(S, env, ev, year, id, m.uid, null);
      dropped += 1;
    }
  }
  return dropped;
}

// ── selections ───────────────────────────────────────────────────────────

async function writeSelection(S, env, league, day, matchIds, source, by, nowMs, prev, extra = {}) {
  const at = new Date(nowMs).toISOString();
  const version = (prev?.version || 0) + 1;
  const sel = {
    code: league.code, ...S.evFields(S.ev(league)), day, matchIds: [...matchIds], source,
    version, publishedAt: prev?.publishedAt || at, publishedBy: prev?.publishedBy ?? by, updatedAt: at,
    history: [...(prev?.history || []), { version, matchIds: [...matchIds], source, by, at }],
    replaced: [...(prev?.replaced || []), ...(extra.replaced || [])],
    voided: prev?.voided || [],
  };
  await putJ(env, keysFor(S).sel(league.code, day), sel);
  return sel;
}

const playable = (S, ms) => ms.filter((m) => !S.isWalkover(m));
const hasPlayers = (m) => !!(m.p1?.name && m.p2?.name);
/**
 * An all-matches day's selection. Tennis waits until every player is known;
 * darts (S.autoPartial) publishes each match as soon as both its players are.
 */
const autoIdsOf = (S, ms) => (S.autoPartial ? playable(S, ms).filter(hasPlayers) : playable(S, ms)).map((m) => m.id);
const autoReady = (S, ms) => (S.autoPartial ? autoIdsOf(S, ms).length > 0 : S.known(ms));
/** An all-matches day the admin may cut down (darts): the rule says `choose`. */
const trims = (S, rule) => !!(S.adminTrim && rule?.choose);
/** The day's number among the days with play (Day 1 … Day N), for the app and the web alike. */
export const dayNumberOf = (data, day) => (data.days.indexOf(day) + 1) || null;
/** The admin may set (or change) the day: before the cut-off unpublished; until the lock once set. */
function adminCanSet(S, rule, sel, co, lockUtc, nowMs) {
  if (rule.mode === "admin") return { canPublish: !sel && !!co && nowMs < Date.parse(co.cutOffUtc), canSwap: !!sel && !!lockUtc && nowMs < Date.parse(lockUtc) };
  // Darts: set or changed only until the cut-off (then the day is fixed).
  if (trims(S, rule)) { const open = !!co && nowMs < Date.parse(co.cutOffUtc); return { canPublish: !sel && open, canSwap: !!sel && open }; }
  return { canPublish: false, canSwap: false };
}

/**
 * The day's selection, made on READ if the cron has not got to this league yet:
 * an admin day past its cut-off gets the Oracle's choice, an all-matches day
 * whose players are known gets every match.
 */
async function ensureSelection(S, env, league, day, data, nowMs) {
  const sel = await getJ(env, keysFor(S).sel(league.code, day));
  if (sel && !(S.autoPartial && sel.source === "auto")) return sel;
  const ms = data.byDay.get(day);
  if (sel) {
    // A darts all-matches day grows as players become known.
    const want = autoIdsOf(S, ms || []);
    const added = want.filter((id) => !sel.matchIds.includes(id));
    if (!added.length) return sel;
    const made = await writeSelection(S, env, league, day, [...sel.matchIds, ...added], "auto", null, nowMs, sel);
    await recordEvent(S, env, league.code, "day_auto_updated", day, { matchIds: made.matchIds, added, onRead: true, notify: ["members"] }, nowMs);
    return made;
  }
  const lockUtc = ms && firstLock(S, data, day);
  if (!lockUtc) return null;
  const rule = S.rule(ms, league);
  if (rule.mode === "admin") {
    const co = S.cutOff(ms, lockUtc);
    if (nowMs < Date.parse(co.cutOffUtc)) return null;
    const ids = S.autoPick(ms, league, rule).map((m) => m.id);
    const made = await writeSelection(S, env, league, day, ids, "oracle", null, nowMs, null);
    await recordEvent(S, env, league.code, "day_oracle_published", day, { matchIds: ids, cutOffUtc: co.cutOffUtc, onRead: true, notify: ["admin", "members"] }, nowMs);
    return made;
  }
  if (!autoReady(S, ms)) return null;
  const ids = autoIdsOf(S, ms);
  const made = await writeSelection(S, env, league, day, ids, "auto", null, nowMs, null);
  await recordEvent(S, env, league.code, "day_auto_published", day, { matchIds: ids, onRead: true, notify: ["members"] }, nowMs);
  return made;
}

async function addTrace(S, env, uid, { league, ev, year, matchId } = {}) {
  const k = keysFor(S).trace(uid);
  const trace = (await getJ(env, k)) || { leagues: [], picks: {} };
  let dirty = false;
  if (league && !trace.leagues.includes(league)) { trace.leagues.push(league); dirty = true; }
  if (matchId) {
    const t = `${ev}:${year}`;
    trace.picks[t] = trace.picks[t] || [];
    if (!trace.picks[t].includes(matchId)) { trace.picks[t].push(matchId); dirty = true; }
  }
  if (dirty) await putJ(env, k, trace);
}

// ── handlers ─────────────────────────────────────────────────────────────

/** A new invite code, unique across every sport and never one being torn down. */
async function newCode(env, deps) {
  for (let i = 0; i < 50; i++) {
    const code = deps.makeCode(deps.randomBytes);
    const taken = await Promise.all([`league:${code}`, `tleague:${code}`, `dleague:${code}`, deps.leagueIntentKey(code)].map((k) => env.KV.get(k)));
    if (taken.every((v) => v == null)) return code;
  }
  throw new Error("could not allocate a league code");
}

const putLeague = (S, env, league) => env.KV.put(keysFor(S).league(league.code), JSON.stringify(league), { metadata: S.metadata(league) });

async function seedClaim(env, deps, code, uid, nick, since) {
  if (!deps.registrarEnabled(env)) return;
  try {
    const seed = await deps.registrarCall(env, code, "begin", { uid, nick, roster: [], now: since });
    if (seed.ok && !seed.committed) await deps.registrarCall(env, code, "commit", { uid, norm: seed.norm, fence: seed.fence, since, now: since });
  } catch { /* reconciled from the roster on the first join, as football's host seed */ }
}

async function addToAccount(S, env, uid, code) {
  const user = (await getJ(env, `user:${uid}`)) || null;
  if (!user) return;
  user[S.userField] = [...new Set([...(user[S.userField] || []), code])];
  await putJ(env, `user:${uid}`, user);
}

async function createLeague(S, env, body, deps, nowMs) {
  const uid = String(body.uid || "").trim();
  if (!uid) return deps.json({ error: "uid required" }, 400, env);
  const target = S.target(body, nowMs);
  if (!target) return deps.json({ error: S.msg.noEvent }, 409, env);
  const extra = S.leagueExtras ? S.leagueExtras(body) : {};
  if (extra.error) return deps.json({ error: extra.error }, 400, env);
  const user = await deps.ensureUser(S.view(env), uid, body.nickname);
  const code = await newCode(env, deps);
  const name = String(body.name || S.defaultName(target)).trim().slice(0, 40);
  const league = { code, name, owner: uid, sport: S.id, ...S.evFields(target), ...extra, createdAt: nowMs };
  await putLeague(S, env, league);
  await addTrace(S, env, uid, { league: code });
  const nick = user.nickname || "Anon";
  await putJ(env, deps.leagueMemberKey(code, uid), { nick, since: nowMs });
  await addToAccount(S, env, uid, code);
  await seedClaim(env, deps, code, uid, nick, nowMs);
  await recordEvent(S, env, code, "league_created", null, { by: uid, ...S.evFields(target) }, nowMs);
  return deps.json({ ok: true, code, name, sport: S.id, ...S.evFields(target), ...extra, recovery: user.recovery }, 200, env);
}

/** "Add tennis/darts" to a football league: its admin, the same members under the same nicknames. Idempotent. */
async function linkLeague(S, env, body, deps, nowMs) {
  const uid = String(body.uid || "").trim();
  const football = upper(body.code);
  if (!uid || !football) return deps.json({ error: "uid and code required" }, 400, env);
  const source = await getJ(env, `league:${football}`);
  if (!source) return deps.json({ error: "league not found" }, 404, env);
  if (source.owner !== uid) return deps.json({ error: S.msg.onlyAdminAdd }, 403, env);
  const target = S.target(body, nowMs);
  if (!target) return deps.json({ error: S.msg.noEvent }, 409, env);
  const K = keysFor(S);
  const existing = await env.KV.get(K.link(football, target.key, target.year));
  if (existing && (await getJ(env, K.league(existing)))) {
    const league = await getJ(env, K.league(existing));
    return deps.json({ ok: true, existing: true, code: existing, name: league.name, sport: S.id, ...S.evFields(S.ev(league)), linkedFrom: football }, 200, env);
  }
  const extra = S.leagueExtras ? S.leagueExtras(body) : {};
  if (extra.error) return deps.json({ error: extra.error }, 400, env);
  const mates = await deps.members(env, source);
  const code = await newCode(env, deps);
  const league = { code, name: source.name, owner: uid, sport: S.id, ...S.evFields(target), ...extra, createdAt: nowMs, linkedFrom: football };
  await putLeague(S, env, league);
  for (const m of mates) {
    await addTrace(S, env, m.uid, { league: code });
    await putJ(env, deps.leagueMemberKey(code, m.uid), { nick: m.nick, since: nowMs });
    await addToAccount(S, env, m.uid, code);
    await seedClaim(env, deps, code, m.uid, m.nick, nowMs);
  }
  await env.KV.put(K.link(football, target.key, target.year), code);
  await recordEvent(S, env, code, "league_linked", null, { by: uid, from: football, members: mates.length, notify: ["members"] }, nowMs);
  return deps.json({ ok: true, code, name: league.name, sport: S.id, ...S.evFields(target), ...extra, linkedFrom: football, members: mates.length }, 200, env);
}

/** Football's own join, on the sport's key space. A code of another sport is refused. */
async function joinLeague(S, env, body, deps) {
  const code = upper(body.code);
  if (code && !(await env.KV.get(keysFor(S).league(code)))) {
    for (const [prefix, sport] of [["league:", "football"], ["tleague:", "tennis"], ["dleague:", "darts"]]) {
      if (sport !== S.id && (await env.KV.get(`${prefix}${code}`))) {
        return deps.json({ error: `That's a ${sport} league code.`, sport }, 409, env);
      }
    }
  }
  const res = await deps.joinLeague(S.view(env), body);
  if (res.status === 200) await addTrace(S, env, String(body.uid || "").trim(), { league: code });
  return res;
}

/** GET /<sport>/me?uid= — the player's leagues of this sport, the event, and football leagues they could add it to. */
async function sportMe(S, env, url, deps, nowMs) {
  const uid = url.searchParams.get("uid") || "";
  const user = uid ? await getJ(env, `user:${uid}`) : null;
  const current = S.current(nowMs);
  const K = keysFor(S);
  // 1.12.1 (build 68): every league at once, the list in the same order.
  const leagues = (await Promise.all((user?.[S.userField] || []).map(async (code) => {
    const l = await getJ(env, K.league(code));
    return l ? { code, name: l.name, ...S.evFields(S.ev(l)), ...(S.publicExtras ? S.publicExtras(l) : {}), owner: l.owner, isAdmin: l.owner === uid, linkedFrom: l.linkedFrom || null } : null;
  }))).filter(Boolean);
  const canAdd = [];
  if (current) {
    const rows = await Promise.all((user?.leagues || []).map(async (code) => {
      const l = await getJ(env, `league:${code}`);
      if (!l || l.owner !== uid) return null;
      if (await env.KV.get(K.link(code, current.key, current.year))) return null;
      return { code, name: l.name, members: (await deps.members(env, l)).length };
    }));
    for (const r of rows) if (r) canAdd.push(r);
  }
  return deps.json({ uid, nickname: user?.nickname || null, recovery: user?.recovery || null, [S.meCurrentField]: current ? S.currentPublic(current) : null, leagues, [S.meCanAddField]: canAdd }, 200, env);
}

const loadLeague = (S, env, code) => (code ? getJ(env, keysFor(S).league(code)) : null);
const isMember = async (env, deps, code, uid) => !!uid && !!(await env.KV.get(deps.leagueMemberKey(code, uid)));

/** A day's settled state for the summary: settled, and provisional while any of its results is. */
async function settledFlags(env, key, uid = null) {
  const d = await getJ(env, key);
  // 1.12.2 · A1: the asker's own points for a settled day (additive), for the day cards.
  const mine = uid && d?.points && Number.isFinite(d.points[uid]) ? { myPoints: d.points[uid] } : {};
  return { settled: !!d, ...(d?.provisional ? { provisional: true } : {}), ...mine };
}

async function leagueSummary(S, env, league, uid, deps, nowMs) {
  const { key: ev, year } = S.ev(league);
  // 1.12.1 (build 68): the reads at once, not one after another — the same answer, in the same order.
  const [data, people] = await Promise.all([eventData(S, env, ev, year), roster(S, env, league, deps)]);
  const K = keysFor(S);
  const days = await Promise.all(data.days.map(async (day) => {
    const ms = data.byDay.get(day);
    const lockUtc = firstLock(S, data, day);
    const [sel, flags] = await Promise.all([getJ(env, K.sel(league.code, day)), settledFlags(env, K.day(league.code, day), uid)]);
    return { day, dayNumber: dayNumberOf(data, day), date: ms[0].tournamentDay, rule: S.rule(ms, league), lockUtc, locked: lockUtc ? nowMs >= Date.parse(lockUtc) : false,
      published: !!sel, source: sel?.source || null, count: sel ? sel.matchIds.length : null, ...flags,
      ...(S.daySummary ? S.daySummary(groupsOf(S, data, day), nowMs) : {}) };
  }));
  return { code: league.code, name: league.name, sport: S.id, ...S.evFields(S.ev(league)), ...(S.publicExtras ? S.publicExtras(league) : {}), owner: league.owner,
    isAdmin: league.owner === uid, linkedFrom: league.linkedFrom || null, skin: S.skin(ev),
    members: people.map(({ uid: u, nick }) => ({ uid: u, nick })), days };
}

async function dayOptions(S, env, league, day, uid, nowMs) {
  if (league.owner !== uid) return { status: 403, body: { error: S.msg.onlyAdminChoose } };
  const { key: ev, year } = S.ev(league);
  const data = await eventData(S, env, ev, year);
  const ms = data.byDay.get(day);
  if (!ms) return { status: 404, body: NOT_FOUND };
  const lockUtc = firstLock(S, data, day);
  const rule = S.rule(ms, league);
  const co = lockUtc ? S.cutOff(ms, lockUtc) : null;
  const sel = await ensureSelection(S, env, league, day, data, nowMs);
  const locked = lockUtc ? nowMs >= Date.parse(lockUtc) : false;
  const preTicked = rule.mode === "admin" ? S.autoPick(ms, league, rule).map((m) => m.id) : playable(S, ms).map((m) => m.id);
  const can = adminCanSet(S, rule, sel, co, lockUtc, nowMs);
  return { status: 200, body: {
    code: league.code, day, dayNumber: dayNumberOf(data, day), date: ms[0].tournamentDay, rule, lockUtc, cutOffUtc: co?.cutOffUtc ?? null, locked,
    canPublish: can.canPublish,
    canSwap: can.canSwap,
    preTicked, selection: sel ? { matchIds: sel.matchIds, source: sel.source, version: sel.version } : null, matches: ms,
  } };
}

/**
 * POST /<sport>/league/publish { uid, code, day, matchIds } — admin days only:
 * exactly the rule's count, all on that day, none started; a first publish
 * before the cut-off; a swap until the day's first lock.
 */
/**
 * Darts (S.adminTrim): the admin sets the day's matches — at least one, at most
 * every playable match — before the cut-off, and may change them until the
 * day's first lock (football's "Set the games").
 */
async function publishTrimmed(S, env, league, day, ms, lockUtc, prev, body, uid, deps, nowMs) {
  const K = keysFor(S);
  const ids = [...new Set((Array.isArray(body.matchIds) ? body.matchIds : []).map(String))];
  const max = playable(S, ms).length;
  if (ids.length < 1 || ids.length > max) return deps.json({ error: `choose between 1 and ${max} matches` }, 400, env);
  const byId = new Map(ms.map((m) => [m.id, m]));
  for (const id of ids) {
    const m = byId.get(id);
    if (!m) return deps.json({ error: "every match must be on that day", matchId: id }, 400, env);
    if (S.isWalkover(m)) return deps.json({ error: "that match is a walkover", matchId: id }, 409, env);
    if (m.status !== "scheduled" || (m.startUtc && nowMs >= Date.parse(m.startUtc))) return deps.json({ error: "that match has started", matchId: id }, 409, env);
  }
  if (!prev) {
    const co = S.cutOff(ms, lockUtc);
    if (nowMs >= Date.parse(co.cutOffUtc)) return deps.json({ error: "the cut-off has passed; every match counts", cutOffUtc: co.cutOffUtc }, 409, env);
    const sel = await writeSelection(S, env, league, day, ids, "admin", uid, nowMs, null);
    await recordEvent(S, env, league.code, "day_published", day, { by: uid, matchIds: ids, notify: ["members"] }, nowMs);
    return deps.json({ ok: true, day, matchIds: sel.matchIds, source: sel.source, version: sel.version }, 200, env);
  }
  const co2 = S.cutOff(ms, lockUtc);
  if (nowMs >= Date.parse(co2.cutOffUtc)) return deps.json({ error: "the cut-off has passed; the day's matches are fixed", cutOffUtc: co2.cutOffUtc }, 409, env);
  const removed = prev.matchIds.filter((id) => !ids.includes(id));
  const added = ids.filter((id) => !prev.matchIds.includes(id));
  if (!removed.length && !added.length) return deps.json({ ok: true, unchanged: true, day, matchIds: prev.matchIds, source: prev.source, version: prev.version }, 200, env);
  const sel = await writeSelection(S, env, league, day, ids, "admin", uid, nowMs, prev);
  const dropped = removed.length ? await dropPicks(S, env, league, day, removed, deps) : 0;
  await recordEvent(S, env, league.code, "day_swapped", day, { by: uid, out: removed, in: added, droppedPicks: dropped, notify: ["members"] }, nowMs);
  return deps.json({ ok: true, swapped: true, day, matchIds: sel.matchIds, source: sel.source, version: sel.version, out: removed, in: added }, 200, env);
}

async function publishDay(S, env, body, deps, nowMs) {
  const uid = String(body.uid || "").trim();
  const league = await loadLeague(S, env, upper(body.code));
  const day = Number(body.day);
  if (!league) return deps.json({ error: "league not found" }, 404, env);
  if (league.owner !== uid) return deps.json({ error: S.msg.onlyAdminChoose }, 403, env);
  const { key: ev, year } = S.ev(league);
  const data = await eventData(S, env, ev, year);
  const ms = data.byDay.get(day);
  if (!ms) return deps.json({ error: "no matches that day" }, 404, env);
  const lockUtc = firstLock(S, data, day);
  if (!lockUtc || nowMs >= Date.parse(lockUtc)) return deps.json({ error: "this day has locked" }, 409, env);
  const K = keysFor(S);
  const prev = await getJ(env, K.sel(league.code, day));
  // A published day keeps its own shape: a swap changes WHICH matches, never how
  // many (a later change of a league setting applies from the next unpublished day).
  const base = S.rule(ms, league);
  if (trims(S, base)) return publishTrimmed(S, env, league, day, ms, lockUtc, prev, body, uid, deps, nowMs);
  const rule = !prev ? base
    : prev.source === "auto" ? { mode: "all", count: prev.matchIds.length }
    : { mode: "admin", count: prev.matchIds.length };
  if (rule.mode !== "admin") return deps.json({ error: "every match counts this day; there is nothing to choose" }, 409, env);
  const ids = [...new Set((Array.isArray(body.matchIds) ? body.matchIds : []).map(String))];
  if (ids.length !== rule.count) return deps.json({ error: `choose exactly ${rule.count} matches` }, 400, env);
  const byId = new Map(ms.map((m) => [m.id, m]));
  for (const id of ids) {
    const m = byId.get(id);
    if (!m) return deps.json({ error: "every match must be on that day", matchId: id }, 400, env);
    if (S.isWalkover(m)) return deps.json({ error: "that match is a walkover", matchId: id }, 409, env);
    if (m.status !== "scheduled" || (m.startUtc && nowMs >= Date.parse(m.startUtc))) return deps.json({ error: "that match has started", matchId: id }, 409, env);
  }
  if (!prev) {
    const co = S.cutOff(ms, lockUtc);
    if (nowMs >= Date.parse(co.cutOffUtc)) return deps.json({ error: "the cut-off has passed; the Oracle chooses", cutOffUtc: co.cutOffUtc }, 409, env);
    const sel = await writeSelection(S, env, league, day, ids, "admin", uid, nowMs, null);
    await recordEvent(S, env, league.code, "day_published", day, { by: uid, matchIds: ids, notify: ["members"] }, nowMs);
    return deps.json({ ok: true, day, matchIds: sel.matchIds, source: sel.source, version: sel.version }, 200, env);
  }
  const removed = prev.matchIds.filter((id) => !ids.includes(id));
  const added = ids.filter((id) => !prev.matchIds.includes(id));
  if (!removed.length && !added.length) return deps.json({ ok: true, unchanged: true, day, matchIds: prev.matchIds, source: prev.source, version: prev.version }, 200, env);
  const sel = await writeSelection(S, env, league, day, ids, "admin", uid, nowMs, prev);
  const dropped = await dropPicks(S, env, league, day, removed, deps);
  await recordEvent(S, env, league.code, "day_swapped", day, { by: uid, out: removed, in: added, droppedPicks: dropped, notify: ["members"] }, nowMs);
  return deps.json({ ok: true, swapped: true, day, matchIds: sel.matchIds, source: sel.source, version: sel.version, out: removed, in: added }, 200, env);
}

/** POST /<sport>/pick { uid, code, matchId, a, b } — sets won by p1 (a) and p2 (b), before the match's lock. */
async function savePick(S, env, body, deps, nowMs) {
  const uid = String(body.uid || "").trim();
  const league = await loadLeague(S, env, upper(body.code));
  const matchId = String(body.matchId || "");
  if (!uid || !league || !matchId) return deps.json({ error: "uid, code and matchId required" }, 400, env);
  if (!(await isMember(env, deps, league.code, uid))) return deps.json({ error: "not a member of this league" }, 403, env);
  const { key: ev, year } = S.ev(league);
  const data = await eventData(S, env, ev, year);
  const match = data.snap?.matches?.find((m) => m.id === matchId);
  if (!match) return deps.json({ error: "match not found" }, 404, env);
  const sel = await ensureSelection(S, env, league, match.day, data, nowMs);
  if (!sel?.matchIds?.includes(matchId)) return deps.json({ error: "that match isn't in this league's games for the day" }, 409, env);
  const lockUtc = matchLock(S, data, match);
  if (!lockUtc || nowMs >= Date.parse(lockUtc)) return deps.json({ error: S.msg.locked }, 403, env);
  const pick = { a: body.a, b: body.b };
  if (!S.validatePick(pick, match)) return deps.json({ error: S.pickError(match) }, 400, env);
  await addTrace(S, env, uid, { ev, year, matchId });
  const stored = await writePick(S, env, ev, year, matchId, uid, { ...pick, ts: nowMs });
  return deps.json({ ok: true, matchId, pick: { a: stored.a, b: stored.b } }, 200, env);
}

/**
 * GET /<sport>/league/{code}/day/{n}?uid= — the day as a member sees it. Each
 * match's mates' picks are hidden (a count only) until ITS lock group locks,
 * then shown with points once results are in.
 */
async function dayView(S, env, league, day, uid, deps, nowMs) {
  const { key: ev, year } = S.ev(league);
  const data = await eventData(S, env, ev, year);
  const ms = data.byDay.get(day);
  if (!ms) return { status: 404, body: NOT_FOUND };
  const lockUtc = firstLock(S, data, day);
  const locked = lockUtc ? nowMs >= Date.parse(lockUtc) : false;
  const sel = await ensureSelection(S, env, league, day, data, nowMs);
  const byId = new Map(ms.map((m) => [m.id, m]));
  const matches = (sel?.matchIds || []).map((id) => byId.get(id)).filter(Boolean);
  const [picks, people] = await Promise.all([readPicks(S, env, ev, year, matches.map((m) => m.id)), roster(S, env, league, deps)]);
  const my = {};
  const mates = {};
  const out = [];
  for (const m of matches) {
    const p = picks[m.id];
    const mLock = matchLock(S, data, m);
    const mLocked = mLock ? nowMs >= Date.parse(mLock) : false;
    if (p[uid]) my[m.id] = { a: p[uid].a, b: p[uid].b, ...(mLocked ? S.score(p[uid], m) : {}) };
    if (!mLocked) {
      // Who has picked (members' uids — never their picks) for darts' Who's in.
      mates[m.id] = { count: people.filter((x) => p[x.uid]).length, ...(S.whoPicked ? { picked: people.filter((x) => p[x.uid]).map((x) => x.uid) } : {}) };
    } else {
      mates[m.id] = people.filter((x) => x.uid !== uid).map((x) => (p[x.uid]
        ? { uid: x.uid, nick: x.nick, a: p[x.uid].a, b: p[x.uid].b, ...S.score(p[x.uid], m) }
        : { uid: x.uid, nick: x.nick, a: null, b: null, points: S.isVoid(m) ? 0 : null, missed: true }));
    }
    out.push({ ...m, void: S.isVoid(m), ...(S.perMatchLock ? { lockUtc: mLock, locked: mLocked } : {}) });
  }
  const co = lockUtc ? S.cutOff(ms, lockUtc) : null;
  return { status: 200, body: {
    code: league.code, ...S.evFields({ key: ev, year }), day, dayNumber: dayNumberOf(data, day), date: ms[0].tournamentDay, rule: S.rule(ms, league),
    lockUtc, cutOffUtc: co?.cutOffUtc ?? null, locked, revealed: locked,
    // The admin can still set this day: unpublished, before its cut-off (the server's clock).
    canPublish: league.owner === uid && adminCanSet(S, S.rule(ms, league), sel, co, lockUtc, nowMs).canPublish,
    ...(league.owner === uid && trims(S, S.rule(ms, league)) ? { canSwap: adminCanSet(S, S.rule(ms, league), sel, co, lockUtc, nowMs).canSwap } : {}),
    ...(S.daySummary ? S.daySummary(groupsOf(S, data, day), nowMs) : {}),
    selection: sel ? { matchIds: sel.matchIds, source: sel.source, version: sel.version, voided: sel.voided || [], replaced: sel.replaced || [] } : null,
    matches: out, myPicks: my, mates,
  } };
}

async function settledDays(S, env, code, days) {
  // 1.12.1 (build 68): all at once, kept in day order.
  return (await Promise.all(days.map((day) => getJ(env, keysFor(S).day(code, day))))).filter(Boolean);
}

/** Today (the day), Tournament (with movement), the day's podium, the champion. */
async function tables(S, env, league, dayParam, deps) {
  const { key: ev, year } = S.ev(league);
  const [data, people] = await Promise.all([eventData(S, env, ev, year), roster(S, env, league, deps)]);
  const settled = await settledDays(S, env, league.code, data.days);
  const day = dayParam != null ? Number(dayParam) : (settled.length ? settled[settled.length - 1].day : null);
  if (day == null) return { status: 200, body: { code: league.code, day: null, today: null, tournament: null, podium: null, champion: null } };
  const today = settled.find((d) => d.day === day) || null;
  // A settled day's table is the members of that day, under their current nickname.
  const nickNow = new Map(people.map((p) => [p.uid, p.nick]));
  const dayPeople = today ? Object.keys(today.points).map((u) => ({ uid: u, nick: nickNow.get(u) ?? today.nicks?.[u] ?? "Anon" })) : people;
  const todayRows = todayTable(dayPeople, today?.points || {}, today?.exact || {});
  const tour = tournamentTable(people, settled, day);
  const finalDone = data.finalDay != null && settled.some((d) => d.day === data.finalDay && !d.provisional) && day >= data.finalDay;
  const provisional = !!today?.provisional;
  return { status: 200, body: {
    code: league.code, day, dayNumber: dayNumberOf(data, day), settled: !!today,
    today: { day, dayNumber: dayNumberOf(data, day), settled: !!today, ...(provisional ? { provisional: true } : {}), voided: today?.voided || [], rows: todayRows },
    tournament: tour,
    podium: today && !provisional ? podium(todayRows) : null,
    champion: finalDone ? champions(tour.rows) : null,
  } };
}

/** POST /<sport>/league/settings — the sport's league settings (darts: matches a day). */
async function leagueSettings(S, env, body, deps) {
  const uid = String(body.uid || "").trim();
  const league = await loadLeague(S, env, upper(body.code));
  if (!league) return deps.json({ error: "league not found" }, 404, env);
  if (league.owner !== uid) return deps.json({ error: S.msg.onlyAdminChoose }, 403, env);
  if (!S.leagueExtras) return deps.json(NOT_FOUND, 404, env);
  const extra = S.leagueExtras(body, league);
  if (extra.error) return deps.json({ error: extra.error }, 400, env);
  const next = { ...league, ...extra };
  await putLeague(S, env, next);
  return deps.json({ ok: true, code: league.code, ...S.publicExtras(next) }, 200, env);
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

/** A deleted league's selections, settled days, state, events and link. Picks stay (per match, shared). */
async function purgeLeagueData(S, env, code, league) {
  const K = keysFor(S);
  const keys = [...(await listKeys(env, `${S.p}sel:${code}:`)), ...(await listKeys(env, `${S.p}day:${code}:`)), ...(await listKeys(env, K.events(code))), K.state(code)];
  await Promise.all(keys.map((k) => env.KV.delete(k)));
  if (league?.linkedFrom) {
    const { key: ev, year } = S.ev(league);
    const link = K.link(league.linkedFrom, ev, year);
    if ((await env.KV.get(link)) === code) await env.KV.delete(link);
  }
}

async function deleteLeague(S, env, body, deps) {
  const code = upper(body.code);
  const league = await loadLeague(S, env, code);
  const res = await deps.deleteLeague(S.view(env), body);
  if (res.status === 200) await purgeLeagueData(S, env, code, league);
  return res;
}

/** Football's leave; the sole last member's leave deletes the league. */
async function leaveLeague(S, env, body, deps, nowMs) {
  const league = await loadLeague(S, env, upper(body.code));
  if (!league) return deps.json({ error: "league not found" }, 404, env);
  const uid = String(body.uid || "").trim();
  const res = await deps.leaveLeague(S.view(env), body);
  if (res.status === 200) {
    await recordEvent(S, env, league.code, "member_left", null, { uid, notify: ["admin"] }, nowMs);
    const out = await res.clone().json();
    if (out.succession) await recordEvent(S, env, league.code, "admin_succession", null, { owner: out.succession.owner, notify: ["admin"] }, nowMs);
    return res;
  }
  if (res.status === 409 && league.owner === uid && /only member/.test((await res.clone().json()).error || "")) {
    return deleteLeague(S, env, { uid, code: league.code }, deps);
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
 * The sport's pass of POST /account/delete: football's own account teardown on
 * the sport's view (each league: succession or close, the member row, the
 * registrar's name released), then the sport's data: closed leagues purged,
 * the player's picks removed from every match, their uid scrubbed from every
 * league's history. Returns { response } on a failure (retryable), else
 * { result } (null when the player had none of this sport).
 */
export async function accountDelete(S, env, body, deps, nowMs = Date.now()) {
  const uid = String(body.uid || "").trim();
  if (!uid) return { result: null };
  const K = keysFor(S);
  const [user, intent, trace] = await Promise.all([getJ(env, `user:${uid}`), getJ(env, K.intent(uid)), getJ(env, K.trace(uid))]);
  const codes = [...new Set([...(intent?.codes || []), ...(user?.[S.userField] || [])])];
  if (!codes.length && !intent && !trace) return { result: null };
  const before = Object.fromEntries(await Promise.all(codes.map(async (c) => [c, await loadLeague(S, env, c)])));
  const res = await deps.deleteAccount(S.view(env, "account"), body);
  if (res.status !== 200) return { response: res };
  const done = await res.json();
  for (const code of done.closed || []) await purgeLeagueData(S, env, code, before[code]);
  for (const s of done.succession || []) await recordEvent(S, env, s.code, "admin_succession", null, { owner: s.owner, notify: ["admin"] }, nowMs);
  const evYears = new Set(Object.keys(trace?.picks || {}));
  for (const l of Object.values(before)) if (l) { const e = S.ev(l); evYears.add(`${e.key}:${e.year}`); }
  for (const ey of evYears) {
    const [ev, year] = ey.split(":");
    for (const key of await listKeys(env, `${S.p}picks:${ev}:${year}:`)) {
      const map = await getJ(env, key);
      if (map && uid in map) await writePick(S, env, ev, Number(year), key.split(":").slice(3).join(":"), uid, null);
    }
    await scrubKey(env, K.cron(ev, year), uid);
  }
  for (const code of new Set([...(trace?.leagues || []), ...codes])) {
    for (const key of [...(await listKeys(env, `${S.p}sel:${code}:`)), ...(await listKeys(env, `${S.p}day:${code}:`)), K.state(code)]) await scrubKey(env, key, uid);
    for (const key of await listKeys(env, K.events(code))) await scrubKey(env, key, uid, { expirationTtl: EVENT_TTL_S });
  }
  await env.KV.delete(K.trace(uid));
  return { result: { closed: done.closed || [], succession: done.succession || [] } };
}

// ── the cron pass, in batches ────────────────────────────────────────────

/** KV operations one tick may spend on leagues (Cloudflare's cap is 1,000 per invocation). */
export const TICK_KV_BUDGET = 450;
const ACTION_RESERVE = 60;
const URGENT_MS = 15 * 60_000;
const ACTIVE_BEFORE_LOCK_MS = 48 * 3_600_000;

function counted(env) {
  const kv = env.KV;
  const c = { ops: 0 };
  const tally = (fn) => (...args) => { c.ops += 1; return fn(...args); };
  const KV = { get: tally(kv.get.bind(kv)), put: tally(kv.put.bind(kv)), delete: tally(kv.delete.bind(kv)), list: tally(kv.list.bind(kv)) };
  if (kv.getWithMetadata) KV.getWithMetadata = tally(kv.getWithMetadata.bind(kv));
  return { env: { ...env, KV }, c };
}

/** The event's leagues, from the list's metadata (no reads), sorted by code: [{ code, meta }]. */
async function eventLeagues(S, env, ev, year) {
  const out = [];
  let cursor;
  const prefix = keysFor(S).leaguePrefix;
  do {
    const page = await env.KV.list({ prefix, cursor });
    for (const k of page.keys) if (S.metaMatches(k.metadata, ev, year)) out.push({ code: k.name.slice(prefix.length), meta: k.metadata || {} });
    cursor = page.cursor;
    if (page.list_complete || !cursor) break;
  } while (cursor);
  return out.sort((a, b) => a.code.localeCompare(b.code));
}

/**
 * The cron pass for one event, in batches. One record (<p>cron) holds a
 * round-robin cursor and, per league, what has been done, so a tick costs one
 * read for all leagues and touches a league only when it has work. Order:
 *   0  cut-off publishes and lock reveals due, and anything within 15 minutes of one
 *   1  auto sets, walkover replacements, voids
 *   2  settlements (then the champion)
 * until the tick's KV budget is spent; the rest carries to the next tick.
 * Notification EVENTS only.
 */
export async function leaguesTick(S, rawEnv, ev, year, nowMs, deps, { budget = TICK_KV_BUDGET } = {}) {
  const { env, c } = counted(rawEnv);
  const data = await eventData(S, env, ev, year);
  if (!data.snap) return { leagues: 0, actions: 0, ops: c.ops, pending: 0 };
  const leagues = await eventLeagues(S, env, ev, year);
  const codes = leagues.map((l) => l.code);
  const metaOf = new Map(leagues.map((l) => [l.code, l.meta]));
  const K = keysFor(S);
  const cron = (await getJ(env, K.cron(ev, year))) || { cursor: null, leagues: {} };

  // Day facts, once per tick (the rule may depend on the league: computed per league below).
  const days = [];
  for (const day of data.days) {
    const ms = data.byDay.get(day);
    const groups = groupsOf(S, data, day);
    if (!groups.length) continue;
    const lockMs = Date.parse(groups[0].lockUtc);
    const lastMs = Date.parse(groups.at(-1).lockUtc);
    if (nowMs < lockMs - ACTIVE_BEFORE_LOCK_MS) continue;
    const cutMs = Date.parse(S.cutOff(ms, groups[0].lockUtc).cutOffUtc);
    const wos = ms.filter((m) => S.isWalkover(m)).map((m) => m.id);
    days.push({
      day, ms, groups, lockUtc: groups[0].lockUtc, lockMs, lastMs, cutMs, wos, woKey: idsKey(wos),
      known: autoReady(S, ms), autoIds: autoIdsOf(S, ms), allPlayable: playable(S, ms).length,
      urgent: [cutMs, ...groups.map((g) => Date.parse(g.lockUtc))].some((t) => t <= nowMs + URGENT_MS && t > nowMs - URGENT_MS),
    });
  }

  const start = cron.cursor ? codes.findIndex((x) => x > cron.cursor) : 0;
  const order = start > 0 ? [...codes.slice(start), ...codes.slice(0, start)] : codes;
  const items = [];
  for (const [rank, code] of order.entries()) {
    const st = cron.leagues[code] ||= { pub: {}, auto: {}, wo: {}, rev: [], void: {}, set: [], champ: false };
    const leagueStub = { code, ...S.metaLeague(metaOf.get(code), ev, year) };
    for (const d of days) {
      const k = String(d.day);
      // A settled day is done with — unless (S.provisional) it was scored on provisional results.
      if (st.set.includes(d.day) && (!S.provisional || (st.fin || []).includes(d.day))) {
        continue;
      }
      if (st.set.includes(d.day)) {
        const byId = new Map(d.ms.map((m) => [m.id, m]));
        const chosen = (st.pub[String(d.day)] || []).map((id) => byId.get(id)).filter(Boolean);
        const allDone = chosen.length && chosen.every((m) => DONE.has(m.status));
        if (!allDone) items.push({ code, rank, d, rule: S.rule(d.ms, leagueStub), leagueStub, kind: "unsettle", prio: 2 });
        else if ((st.fp || {})[String(d.day)] !== resultsKey(chosen)) items.push({ code, rank, d, rule: S.rule(d.ms, leagueStub), leagueStub, kind: "settle", prio: 2 });
        continue;
      }
      const rule = S.rule(d.ms, leagueStub);
      const add = (kind, prio, extra = {}) => items.push({ code, rank, d, rule, leagueStub, kind, prio: d.urgent ? 0 : prio, ...extra });
      if (nowMs < d.lockMs) {
        if (rule.mode === "admin" && nowMs >= d.cutMs && !st.pub[k]) add("oracle", 0);
        if (rule.mode === "all" && d.known && st.auto[k] !== idsKey(d.autoIds)) add("auto", 1);
      }
      if (S.autoPartial && nowMs >= d.lockMs && nowMs < d.lastMs && rule.mode === "all" && d.known && st.auto[k] !== idsKey(d.autoIds)) add("auto", 1);
      if (nowMs < d.lockMs) {
        if (S.walkovers && rule.mode === "admin" && st.pub[k] && d.wos.some((id) => st.pub[k].includes(id)) && st.wo[k] !== d.woKey) add("walkover", 1);
      }
      if (nowMs >= d.lockMs) {
        for (const g of d.groups) {
          const gk = `${d.day}|${g.group}`;
          if (nowMs >= Date.parse(g.lockUtc) && !st.rev.includes(gk)) add("reveal", 0, { group: g });
        }
      }
      // Voids: after the lock (tennis), or any time (darts — no replacement rule).
      const chosen = st.pub[k] || [];
      if ((nowMs >= d.lockMs || !S.walkovers) && d.wos.some((id) => chosen.includes(id) && !(st.void[k] || []).includes(id))) add("void", 1);
      const allRevealed = d.groups.every((g) => st.rev.includes(`${d.day}|${g.group}`));
      const byId = new Map(d.ms.map((m) => [m.id, m]));
      // An all-matches day settles only once it holds every playable match.
      // (A day the admin cut down is complete with what they chose.)
      const complete = rule.mode !== "all" || !S.autoPartial || chosen.length >= d.allPlayable || (st.src || {})[k] === "admin";
      if (nowMs >= d.lastMs && allRevealed && complete && chosen.length && chosen.every((id) => DONE.has(byId.get(id)?.status))) add("settle", 2);
    }
  }
  items.sort((a, b) => a.prio - b.prio || a.rank - b.rank || a.d.day - b.d.day);

  let actions = 0;
  let last = null;
  let pending = 0;
  const pickCache = new Map();
  const picksFor = async (ids) => {
    const missing = ids.filter((id) => !pickCache.has(id));
    if (missing.length) for (const [id, map] of Object.entries(await readPicks(S, env, ev, year, missing))) pickCache.set(id, map);
    return Object.fromEntries(ids.map((id) => [id, pickCache.get(id)]));
  };
  for (const it of items) {
    if (c.ops + ACTION_RESERVE > budget) { pending += 1; continue; }
    const league = it.leagueStub;
    const st = cron.leagues[it.code];
    const { d, rule } = it;
    const k = String(d.day);
    let sel = await getJ(env, K.sel(it.code, d.day));
    if (it.kind === "oracle") {
      if (!sel) {
        const ids = S.autoPick(d.ms, league, rule).map((m) => m.id);
        sel = await writeSelection(S, env, league, d.day, ids, "oracle", null, nowMs, null);
        await recordEvent(S, env, it.code, "day_oracle_published", d.day, { matchIds: ids, cutOffUtc: new Date(d.cutMs).toISOString(), notify: ["admin", "members"] }, nowMs);
      }
      st.pub[k] = sel.matchIds;
    } else if (it.kind === "auto") {
      const want = d.autoIds;
      if (sel && sel.source !== "auto") {
        // The admin chose this day's matches: theirs stand, never topped up.
        (st.src ||= {})[k] = sel.source;
      } else if (!sel || idsKey(sel.matchIds) !== idsKey(want)) {
        const removed = sel ? sel.matchIds.filter((id) => !want.includes(id)) : [];
        const walkovers = removed.filter((id) => d.wos.includes(id));
        const first = !sel;
        sel = await writeSelection(S, env, league, d.day, want, "auto", null, nowMs, sel,
          { replaced: walkovers.map((id) => ({ out: id, in: null, at: new Date(nowMs).toISOString() })) });
        if (removed.length) await dropPicks(S, env, league, d.day, removed, deps);
        await recordEvent(S, env, it.code, first ? "day_auto_published" : "day_auto_updated", d.day, { matchIds: want, notify: ["members"] }, nowMs);
        if (walkovers.length) await recordEvent(S, env, it.code, "walkover_replaced", d.day, { replaced: walkovers.map((id) => ({ out: id, in: null })), notify: ["admin"] }, nowMs);
      }
      st.auto[k] = idsKey(want);
      st.pub[k] = sel ? sel.matchIds : want;
    } else if (it.kind === "walkover") {
      if (sel) {
        const wo = S.walkovers(sel.matchIds, d.ms, nowMs, { lockUtc: d.lockUtc, league });
        if (wo.replaced.length) {
          const prevIds = sel.matchIds;
          sel = await writeSelection(S, env, league, d.day, wo.selected, sel.source, null, nowMs, sel, { replaced: wo.replaced.map((r) => ({ ...r, at: new Date(nowMs).toISOString() })) });
          await dropPicks(S, env, league, d.day, prevIds.filter((id) => !wo.selected.includes(id)), deps);
          await recordEvent(S, env, it.code, "walkover_replaced", d.day, { replaced: wo.replaced, notify: ["admin"] }, nowMs);
        }
        st.pub[k] = sel.matchIds;
      }
      st.wo[k] = d.woKey;
    } else if (it.kind === "reveal") {
      if (!sel) {
        // Nothing published by the lock: the Oracle's choice stands so the day still counts.
        const ids = rule.mode === "admin" ? S.autoPick(d.ms, league, rule).map((m) => m.id) : d.autoIds;
        sel = await writeSelection(S, env, league, d.day, ids, rule.mode === "admin" ? "oracle" : "auto", null, nowMs, null);
        await recordEvent(S, env, it.code, "day_published_late", d.day, { matchIds: ids, notify: ["admin"] }, nowMs);
      }
      st.pub[k] = sel.matchIds;
      if (sel.source !== "auto") (st.src ||= {})[k] = sel.source;
      st.rev.push(`${d.day}|${it.group.group}`);
      const ev2 = S.revealEvent(d, it.group);
      await recordEvent(S, env, it.code, ev2.type, d.day, { ...ev2.data, lockUtc: it.group.lockUtc, notify: ["members"] }, nowMs);
    } else if (it.kind === "void") {
      if (sel) {
        const voidNow = sel.matchIds.filter((id) => d.wos.includes(id) && !(sel.voided || []).includes(id));
        if (voidNow.length) {
          sel = { ...sel, voided: [...(sel.voided || []), ...voidNow] };
          await putJ(env, K.sel(it.code, d.day), sel);
          await recordEvent(S, env, it.code, "walkover_void", d.day, { matchIds: voidNow, notify: ["members"] }, nowMs);
        }
        st.void[k] = sel.voided || [];
      }
    } else if (it.kind === "unsettle") {
      // A provisional result vanished (or went back to live): the day is no longer settled.
      await env.KV.delete(K.day(it.code, d.day));
      st.set = st.set.filter((x) => x !== d.day);
      if (st.fp) delete st.fp[k];
    } else if (it.kind === "settle") {
      st.pub[k] = sel.matchIds;
      const chosen = sel.matchIds.map((id) => d.ms.find((m) => m.id === id)).filter(Boolean);
      if (chosen.length && chosen.every((m) => DONE.has(m.status))) {
        const people = await roster(S, env, league, deps);
        const picks = await picksFor(chosen.map((m) => m.id));
        const points = {};
        const exact = {};
        for (const p of people) { points[p.uid] = 0; exact[p.uid] = 0; }
        for (const m of chosen) {
          for (const p of people) {
            const pk = picks[m.id][p.uid];
            if (!pk) continue;
            const s = S.score(pk, m);
            points[p.uid] += s.points || 0;
            if (s.exact) exact[p.uid] += 1;
          }
        }
        const voided = chosen.filter((m) => S.isVoid(m)).map((m) => m.id);
        const nicks = Object.fromEntries(people.map((p) => [p.uid, p.nick]));
        const provisional = !!S.provisional && chosen.some((m) => m.provisional);
        const again = st.set.includes(d.day);
        await putJ(env, K.day(it.code, d.day), { code: it.code, day: d.day, points, exact, nicks, voided, matchIds: chosen.map((m) => m.id), settledAt: new Date(nowMs).toISOString(), ...(provisional ? { provisional: true } : {}) });
        if (!again) st.set.push(d.day);
        if (S.provisional) {
          (st.fp ||= {})[k] = resultsKey(chosen);
          if (!provisional) (st.fin ||= []).push(d.day);
        }
        // The day's podium (and the champion) only once every one of its results is final.
        if (!provisional) await recordEvent(S, env, it.code, "day_settled", d.day, { podium: podium(todayTable(people, points, exact)), notify: ["members"] }, nowMs);
        if (!provisional && d.day === data.finalDay && !st.champ) {
          const all = await settledDays(S, env, it.code, data.days);
          const champs = champions(tournamentTable(people, all, d.day).rows);
          st.champ = true;
          await recordEvent(S, env, it.code, "champion", d.day, { champions: champs, notify: ["members"] }, nowMs);
        }
      }
    }
    actions += 1;
    last = it.code;
  }
  for (const code of Object.keys(cron.leagues)) if (!codes.includes(code)) delete cron.leagues[code];
  if (last) cron.cursor = last;
  await putJ(env, K.cron(ev, year), cron);
  return { leagues: codes.length, actions, ops: c.ops, pending };
}

// ── routing ──────────────────────────────────────────────────────────────

const out = (deps, env, r) => deps.json(r.body, r.status, env);

/** The sport's league routes under S.path. Returns a Response, or null when the path is not one of them. */
export async function leagueRoute(S, env, method, path, url, body, deps, nowMs = Date.now()) {
  const P = S.path;
  if (method === "POST") {
    if (path === `${P}/league`) return createLeague(S, env, body, deps, nowMs);
    if (path === `${P}/league/link`) return linkLeague(S, env, body, deps, nowMs);
    if (path === `${P}/join`) return joinLeague(S, env, body, deps);
    if (path === `${P}/league/leave`) return leaveLeague(S, env, body, deps, nowMs);
    if (path === `${P}/league/delete`) return deleteLeague(S, env, body, deps);
    if (path === `${P}/league/nick`) return deps.updateLeagueNick(S.view(env), body);
    if (path === `${P}/league/kick`) return deps.kickMember(S.view(env), body);
    if (path === `${P}/league/publish`) return publishDay(S, env, body, deps, nowMs);
    if (path === `${P}/league/settings` && S.leagueExtras) return leagueSettings(S, env, body, deps);
    if (path === `${P}/pick`) return savePick(S, env, body, deps, nowMs);
    return null;
  }
  if (path === `${P}/me`) return sportMe(S, env, url, deps, nowMs);
  const m = new RegExp(`^${P}/league/([A-Za-z0-9]+)(?:/(table|events)|/day/(\\d{1,2})(/options)?)?$`).exec(path);
  if (!m) return null;
  const uid = url.searchParams.get("uid") || "";
  // 1.12.1 (build 68): the league and the membership read together (a missing league is still a 404 first).
  const [league, member] = await Promise.all([loadLeague(S, env, upper(m[1])), isMember(env, deps, upper(m[1]), uid)]);
  if (!league) return deps.json(NOT_FOUND, 404, env);
  if (!member) return deps.json({ error: "not a member of this league" }, 403, env);
  if (m[2] === "table") return out(deps, env, await tables(S, env, league, url.searchParams.get("day"), deps));
  if (m[2] === "events") return deps.json({ code: league.code, events: await listEvents(S, env, league.code) }, 200, env);
  if (m[3] && m[4]) return out(deps, env, await dayOptions(S, env, league, Number(m[3]), uid, nowMs));
  if (m[3]) {
    const r = await dayView(S, env, league, Number(m[3]), uid, deps, nowMs);
    // A sport may add read-only extras to a day (darts: head to head, the Oracle forecast).
    if (r.status === 200 && S.enrichDay) {
      try { r.body = await S.enrichDay(env, league, r.body, nowMs); } catch (error) { console.log(JSON.stringify({ event: `${S.id}.enrich.error`, error: String(error?.message || error) })); }
    }
    return out(deps, env, r);
  }
  return deps.json(await leagueSummary(S, env, league, uid, deps, nowMs), 200, env);
}
