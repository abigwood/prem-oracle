// v1.12 darts: the Worlds from Wikipedia (MediaWiki API) — polled on the darts
// cron, behind DARTS_ENABLED.
//
// Each due poll asks for the page's revision id first and re-parses only when
// it changed (two requests at most, a second apart). A parse that fails its
// count checks is never used: the last good one is kept, darts.parse.bad is
// logged, and nothing settles. A result SETTLES only when it is a legal final
// for that match's round and the Schedule and the Draw agree on it: it counts
// PROVISIONALLY at once (points and tables as it stands, `provisional: true`) and
// is final once unchanged for 5 minutes. With the Draw lagging, a legal Schedule
// result is provisional at once and final after 15 minutes (schedule_only). A
// provisional result that changes or vanishes is revised (darts.settle.revised)
// and the day re-settles. Once final a result
// stays settled (a later edit is flagged as disputed for the operator); an
// operator override (/admin/darts) always wins.
//
// KV, per event-year (e.g. worlds:2027):
//   dsnap:<ev>:<year>      { event, year, revid, updatedAt, matches }   the engine reads this
//   dlocks:<ev>:<year>     { days: { <session>: { lockUtc, setAt } } }  one-way session locks
//   dparse:<ev>:<year>     { revid, parsedAt, schedule, draw }          the last GOOD parse
//   dpoll:<ev>:<year>      { revid, lastPollAt, obs, bad, logged, stuck } poll + hold state (stuck: ops_alert.js)
//   dovr:<ev>:<year>       { <no>: override }                           operator overrides
//   dhu:<ev>:<year>        { revid, parsedAt, rows }                    the last GOOD backup parse (hu.js)
//   dadmin:<ev>:<year>:<iso>                                            the override log
import { parseSchedule, parseDraw, parseCountries, nameKey, looseKey, drawLabelMismatches } from "./parse.js";
import { stuckStep, afterAlert, pushOperator } from "./ops_alert.js";
import { HU_WIKI_API, parseHuSchedule, validateHu, backupNames } from "./hu.js";
import { advanceLocks } from "../tennis/logic.js";
import { sessionLock } from "./logic.js";
import {
  NEED_SETS, ROUND_LABELS, ROUND_FROM_LABEL, ROUND_COUNTS, WIKI_API, USER_AGENT, HOLD_MS, SCHEDULE_ONLY_MS,
  SESSION_POLL_MS, IDLE_POLL_MS, SESSION_BEFORE_MS, SESSION_AFTER_MS, eventYears, inWindow, ukToUtc, dayNumber,
} from "./config.js";

/** The darts poll's own cron (every 2 minutes). */
export const DARTS_CRON = "*/2 * * * *";

/** Default OFF: only "on", "true" or "1" turns it on. */
export function dartsEnabled(env) {
  return ["on", "true", "1"].includes(String(env?.DARTS_ENABLED ?? "").trim().toLowerCase());
}

export const dsnapKey = (ev, year) => `dsnap:${ev}:${year}`;
export const dlocksKey = (ev, year) => `dlocks:${ev}:${year}`;
export const dparseKey = (ev, year) => `dparse:${ev}:${year}`;
export const dpollKey = (ev, year) => `dpoll:${ev}:${year}`;
export const dovrKey = (ev, year) => `dovr:${ev}:${year}`;
export const dhuKey = (ev, year) => `dhu:${ev}:${year}`;
export const dadminPrefix = (ev, year) => `dadmin:${ev}:${year}:`;

const getJ = (env, key) => env.KV.get(key, "json");
const putJ = (env, key, value, options) => env.KV.put(key, JSON.stringify(value), options);
const pad3 = (n) => String(n).padStart(3, "0");
const defaultLog = (e) => (e.level === "error" ? console.error : console.log)(JSON.stringify(e));

// ── fetch ────────────────────────────────────────────────────────────────

async function wiki(params, api = WIKI_API) {
  const url = `${api}?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`;
  const res = await fetch(url, { headers: { "user-agent": USER_AGENT, "api-user-agent": USER_AGENT, accept: "application/json" } });
  if (!res.ok) throw new Error(`wikipedia ${res.status}`);
  return res.json();
}
async function latestRevision(title, api) {
  const d = await wiki({ action: "query", prop: "revisions", rvprop: "ids", titles: title }, api);
  return d?.query?.pages?.[0]?.revisions?.[0]?.revid ?? null;
}
async function pageWikitext(title, api) {
  const d = await wiki({ action: "parse", prop: "wikitext|revid", page: title }, api);
  return { revid: d?.parse?.revid ?? null, wikitext: d?.parse?.wikitext ?? "" };
}

// ── validation ───────────────────────────────────────────────────────────

/** Count checks on every parse. Returns the problems (none = good). */
export function validateParse(parsed, e) {
  const problems = [];
  const { schedule, draw } = parsed;
  if (schedule.length !== e.matches) problems.push(`schedule has ${schedule.length} matches, expected ${e.matches}`);
  const nos = schedule.map((r) => r.no).sort((a, b) => a - b);
  if (nos.some((n, i) => n !== i + 1)) problems.push("match numbers are not 1..N");
  const per = {};
  for (const r of schedule) per[ROUND_FROM_LABEL[r.round] ?? "?"] = (per[ROUND_FROM_LABEL[r.round] ?? "?"] || 0) + 1;
  for (const [round, n] of Object.entries(ROUND_COUNTS)) if ((per[round] || 0) !== n) problems.push(`round ${ROUND_LABELS[round]} has ${per[round] || 0} matches, expected ${n}`);
  if (per["?"]) problems.push(`${per["?"]} matches with no round`);
  if (schedule.some((r) => !r.date || !r.session || !r.start)) problems.push("a match has no date, session or start time");
  const r1 = schedule.filter((r) => r.round === "1" && r.p1 && r.p2);
  if (r1.length) {
    const drawR1 = draw.filter((m) => m.round === 1 && m.p1 && m.p2);
    if (drawR1.length !== ROUND_COUNTS[1]) problems.push(`draw round 1 has ${drawR1.length} matches, expected ${ROUND_COUNTS[1]}`);
    const keys = new Set(drawR1.map((m) => [nameKey(m.p1), nameKey(m.p2)].sort().join("|")));
    const agree = r1.filter((r) => keys.has([nameKey(r.p1.name), nameKey(r.p2.name)].sort().join("|"))).length;
    if (agree < r1.length - 4) problems.push(`round 1: only ${agree} of ${r1.length} schedule pairs are in the draw`);
    const players = r1.flatMap((r) => [nameKey(r.p1.name), nameKey(r.p2.name)]);
    if (new Set(players).size !== players.length) problems.push("a player appears twice in round 1");
  }
  return problems;
}

export function parsePage(wikitext, e) {
  return { schedule: parseSchedule(wikitext, e.first), draw: parseDraw(wikitext), countries: parseCountries(wikitext) };
}

// ── normalisation and the hold ───────────────────────────────────────────

const legal = (s1, s2, need) => Number.isInteger(s1) && Number.isInteger(s2) && Math.max(s1, s2) === need && Math.min(s1, s2) >= 0 && Math.min(s1, s2) < need;
const pairKey = (round, a, b) => `${round}|${[nameKey(a), nameKey(b)].sort().join("|")}`;

/**
 * Normalised matches from the last good parse, the hold state and the
 * overrides, at `nowMs`. Returns { matches, obs, logs } (obs is the next hold state).
 */
export function normalise(parsed, e, prevObs = {}, overrides = {}, nowMs = Date.now()) {
  const { schedule, draw } = parsed;
  const countries = parsed.countries || {};
  const drawBy = new Map();
  const seeds = new Map();
  for (const m of draw) {
    if (m.p1 && m.p2) drawBy.set(pairKey(m.round, m.p1, m.p2), m);
    if (m.round === 1) for (const [p, s] of [[m.p1, m.seed1], [m.p2, m.seed2]]) if (p) seeds.set(nameKey(p), s);
  }
  // A Schedule row that names one player only: that player's own Draw pair (same
  // round, exactly one pair holding them) names the opponent. Never by position —
  // Schedule match numbers do not follow the bracket's order — so a row with no
  // name at all stays blank until the Schedule (or an admin fixture) names it.
  const pairsOf = new Map();
  for (const m of draw) {
    for (const [me, other] of [[m.p1, m.p2], [m.p2, m.p1]]) {
      if (!me) continue;
      const k = `${m.round}|${nameKey(me)}`;
      if (!pairsOf.has(k)) pairsOf.set(k, []);
      pairsOf.get(k).push(other || null);
    }
  }
  const opponentFromDraw = (round, name) => {
    const found = name ? pairsOf.get(`${round}|${nameKey(name)}`) : null;
    return found && found.length === 1 ? found[0] : null;
  };
  // The backup (Hungarian Schedule): names only, only for rows English leaves blank (hu.js).
  const backup = backupNames(parsed.hu, schedule, draw, overrides);
  const obs = {};
  const logs = [];
  const bySession = new Map();
  const matches = schedule.map((r) => {
    const ov = overrides[r.no] || {};
    const fx = ov.fixture || {};
    const round = ROUND_FROM_LABEL[r.round];
    const need = NEED_SETS[round];
    const date = fx.date || r.date;
    const sessionName = fx.session || r.session;
    const start = fx.start || r.start;
    const startUtc = new Date(ukToUtc(date, start)).toISOString();
    const session = `${date}-${sessionName[0]}`;
    const player = (p, name) => {
      const n = name ?? p?.name;
      if (!n) return null;
      const seed = seeds.get(nameKey(n));
      // 1.12.2 · A2: the country code the page lists for the player (additive; absent when unknown).
      const country = countries[looseKey(n)];
      return { name: n, key: p?.target && !name ? `w:${p.target}` : `n:${nameKey(n)}`, seed: seed && /^\d+$/.test(seed) ? Number(seed) : null, qualifier: seed === "Q", ...(country ? { country } : {}) };
    };
    let p1 = player(r.p1, fx.p1), p2 = player(r.p2, fx.p2);
    // Schedule (and an admin fixture) win; the Draw only fills the blank side of a half-named row.
    if (p1 && !p2) { const o = opponentFromDraw(round, p1.name); if (o) p2 = player(null, o); }
    else if (p2 && !p1) { const o = opponentFromDraw(round, p2.name); if (o) p1 = player(null, o); }
    const bk = !p1 && !p2 ? backup.fill.get(r.no) : null;
    if (bk) { p1 = player(null, bk[0]); p2 = player(null, bk[1]); }
    // The candidate result: the Schedule's, confirmed by the Draw.
    const dm = p1 && p2 ? drawBy.get(pairKey(round, p1.name, p2.name)) : null;
    const flip = dm && nameKey(dm.p1) !== nameKey(p1.name);
    const [d1, d2] = dm ? (flip ? [dm.s2, dm.s1] : [dm.s1, dm.s2]) : [null, null];
    let cand = null;
    if (r.walkover && dm?.walkover) cand = { kind: "walkover", winner: r.winner };
    else if (legal(r.s1, r.s2, need) && dm && d1 === r.s1 && d2 === r.s2) cand = { kind: "final", s1: r.s1, s2: r.s2 };
    const sig = cand ? JSON.stringify(cand) : null;
    // The Schedule's own result, and whether the Draw simply hasn't caught up
    // (no result on it yet) — as opposed to showing a different one.
    const sCand = r.walkover && r.winner ? { kind: "walkover", winner: r.winner } : legal(r.s1, r.s2, need) ? { kind: "final", s1: r.s1, s2: r.s2 } : null;
    const drawLagging = !dm || (d1 == null && d2 == null && !dm.walkover);
    const ssig = sCand ? JSON.stringify(sCand) : null;
    const was = prevObs[r.no] || {};
    const o = {
      sig, since: sig === was.sig ? was.since : nowMs, ssig, ssince: ssig === was.ssig ? was.ssince : nowMs,
      ...(was.settled ? { settled: was.settled, settledAt: was.settledAt, ...(was.scheduleOnly ? { scheduleOnly: true } : {}) } : {}),
      ...(was.loggedIllegal ? { loggedIllegal: was.loggedIllegal } : {}), ...(was.loggedChanged ? { loggedChanged: was.loggedChanged } : {}),
      ...(was.loggedBackup ? { loggedBackup: was.loggedBackup } : {}),
    };
    // One log line per change in what the backup did for this row.
    const bskip = backup.skipped.find((x) => x.no === r.no);
    const bsig = bk ? `filled:${bk.join(" v ")}` : bskip ? `skipped:${bskip.reason}` : null;
    if (bsig && o.loggedBackup !== bsig) { logs.push({ event: bk ? "darts.backup.filled" : "darts.backup.skipped", no: r.no, ...(bk ? { p1: bk[0], p2: bk[1] } : { reason: bskip.reason }) }); o.loggedBackup = bsig; }
    else if (!bsig) delete o.loggedBackup;
    let shown = null;   // the provisional result on show after this pass (its JSON), if any
    const illegal = r.s1 != null && r.s2 != null && !legal(r.s1, r.s2, need) && Math.max(r.s1, r.s2) >= need;
    if (illegal && o.loggedIllegal !== `${r.s1}-${r.s2}`) { logs.push({ event: "darts.result.illegal", no: r.no, score: `${r.s1}-${r.s2}`, need }); o.loggedIllegal = `${r.s1}-${r.s2}`; }
    let status = "scheduled", result = null, extra = {};
    if (ov.result) {
      result = ov.result.walkover ? { kind: "walkover", winner: ov.result.walkover } : { kind: "final", s1: ov.result.s1, s2: ov.result.s2 };
      extra.overridden = true;
    } else if (o.settled) {
      result = o.settled;
      if (sig !== JSON.stringify(o.settled) && (sig || r.s1 != null)) {
        extra.disputed = true;
        const now = sig || `${r.s1}-${r.s2}`;
        if (o.loggedChanged !== now) { logs.push({ event: "darts.result.changed", no: r.no, settled: o.settled, now }); o.loggedChanged = now; }
      }
    } else if (ov.confirm && (cand || legal(r.s1, r.s2, need) || r.walkover)) {
      result = cand || (r.walkover ? { kind: "walkover", winner: r.winner } : { kind: "final", s1: r.s1, s2: r.s2 });
      o.settled = result; o.settledAt = nowMs; extra.confirmed = true;
    } else if (cand && nowMs - o.since >= HOLD_MS) {
      result = cand; o.settled = cand; o.settledAt = nowMs;
    } else if (cand) {
      // Schedule and Draw agree: it counts now, provisionally, until it has stood 5 minutes.
      result = cand; shown = sig;
      extra = { ...extra, provisional: true, finalAt: new Date(o.since + HOLD_MS).toISOString() };
    } else if (!cand && sCand && drawLagging && nowMs - o.ssince >= SCHEDULE_ONLY_MS) {
      // The Draw hasn't caught up: a legal Schedule result that has stood 15 minutes is final on its own.
      result = sCand; o.settled = sCand; o.settledAt = nowMs; o.scheduleOnly = true;
      logs.push({ event: "darts.settle.schedule_only", no: r.no, result: sCand });
    } else if (!cand && sCand && drawLagging) {
      result = sCand; shown = ssig; o.scheduleOnly = true;
      extra = { ...extra, provisional: true, finalAt: new Date(o.ssince + SCHEDULE_ONLY_MS).toISOString() };
    }
    if (!o.settled && !shown) delete o.scheduleOnly;
    // A provisional result that changed or vanished: the day re-settles from the snapshot.
    if (was.shown && was.shown !== shown && !(o.settled && JSON.stringify(o.settled) === was.shown) && !ov.result) {
      logs.push({ event: "darts.settle.revised", no: r.no, from: JSON.parse(was.shown), to: shown ? JSON.parse(shown) : (o.settled || null) });
    }
    if (shown) o.shown = shown;
    if (o.scheduleOnly && result && !ov.result) extra.scheduleOnly = true;
    if (result) {
      status = result.kind === "walkover" ? "walkover" : "final";
    } else if (cand || r.s1 != null || r.sets.length || r.walkover) {
      status = "live";
      if (cand) extra = { ...extra, held: true, holdUntil: new Date(o.since + HOLD_MS).toISOString() };
      else if (illegal) extra = { ...extra, held: true, heldReason: "illegal score" };
      else if (sCand && drawLagging) extra = { ...extra, held: true, heldReason: "waiting for the draw", holdUntil: new Date(o.ssince + SCHEDULE_ONLY_MS).toISOString() };
      else if (r.walkover || legal(r.s1, r.s2, need)) extra = { ...extra, held: true, heldReason: "schedule and draw disagree" };
    }
    obs[r.no] = o;
    const s1 = result?.kind === "final" ? result.s1 : (result ? null : r.s1);
    const s2 = result?.kind === "final" ? result.s2 : (result ? null : r.s2);
    const winner = result?.kind === "walkover" ? result.winner : result ? (result.s1 > result.s2 ? 1 : 2) : null;
    const m = {
      id: `${e.key}-${e.year}-${pad3(r.no)}`, no: r.no, event: e.key, year: e.year,
      round, roundLabel: ROUND_LABELS[round], needSets: need, bestOf: 2 * need - 1,
      tournamentDay: date, day: dayNumber(e.first, date), session, sessionName, sessionStart: start, startUtc,
      p1, p2, status, s1: s1 ?? null, s2: s2 ?? null, sets: result?.kind === "walkover" ? [] : r.sets, winner, ...extra,
    };
    if (!bySession.has(session)) bySession.set(session, []);
    bySession.get(session).push(m);
    return m;
  });
  for (const ms of bySession.values()) ms.sort((a, b) => a.no - b.no).forEach((m, i) => { m.order = i + 1; });
  return { matches, obs, logs };
}

// ── polling ──────────────────────────────────────────────────────────────

/** Is a session on (30 minutes before a session's start to 6 hours after it)? */
function inSession(parsed, nowMs) {
  for (const r of parsed?.schedule || []) {
    if (!r.date || !r.start) continue;
    const t = ukToUtc(r.date, r.start);
    if (nowMs >= t - SESSION_BEFORE_MS && nowMs <= t + SESSION_AFTER_MS) return true;
  }
  return false;
}

async function hashOf(value) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Rebuild the snapshot and the session locks from the last good parse, the hold state and the overrides. */
export async function rebuild(env, e, nowMs, { log = defaultLog } = {}) {
  const [parsed, poll, overrides, snap, locks, hu] = await Promise.all([
    getJ(env, dparseKey(e.key, e.year)), getJ(env, dpollKey(e.key, e.year)), getJ(env, dovrKey(e.key, e.year)),
    getJ(env, dsnapKey(e.key, e.year)), getJ(env, dlocksKey(e.key, e.year)), e.huTitle ? getJ(env, dhuKey(e.key, e.year)) : null,
  ]);
  if (!parsed) return { status: "no-parse" };
  const state = poll || {};
  const { matches, obs, logs } = normalise(hu?.rows ? { ...parsed, hu: hu.rows } : parsed, e, state.obs || {}, overrides || {}, nowMs);
  for (const l of logs) log({ ...l, event_key: e.key, year: e.year });
  const hash = await hashOf(matches);
  const out = { status: "unchanged", matches: matches.length };
  if (snap?.hash !== hash) {
    await putJ(env, dsnapKey(e.key, e.year), { event: e.key, year: e.year, revid: parsed.revid, hash, updatedAt: new Date(nowMs).toISOString(), matches });
    out.status = "written";
  }
  const next = advanceLocks(locks?.days, matches, nowMs, { groupOf: (m) => m.session, lockOf: sessionLock, log: (l) => log({ ...l, event: l.event.replace("tennis.", "darts."), event_key: e.key, year: e.year }) });
  if (next.changed) await putJ(env, dlocksKey(e.key, e.year), { event: e.key, year: e.year, days: next.locks });
  await putJ(env, dpollKey(e.key, e.year), { ...state, obs });
  return out;
}

/** The backup is read at most this often, and only while it could help. */
export const BACKUP_POLL_MS = 10 * 60_000;
/** It could help when English leaves a row with no name that starts within this long. */
export const BACKUP_AHEAD_MS = 3 * 86_400_000;

/** English rows with no name, starting within BACKUP_AHEAD_MS (and not yet started). */
export function backupWanted(parsed, nowMs) {
  return (parsed?.schedule || []).some((r) => !r.p1 && !r.p2 && r.date && r.start && r.round !== "1"
    && ukToUtc(r.date, r.start) > nowMs && ukToUtc(r.date, r.start) - nowMs <= BACKUP_AHEAD_MS);
}

/**
 * The backup's poll (hu.js): its own revision check, a re-parse only when it
 * changed, the checks in validateHu, and a good parse kept in dhu. A failure here
 * is logged and never touches English's poll. Returns the poll state's backup part.
 */
async function pollBackup(env, e, parsed, state, nowMs, { log, sleep }) {
  const b = state.backup || {};
  if (!e.huTitle || !parsed || !backupWanted(parsed, nowMs)) return b;
  if (b.at && nowMs - b.at < BACKUP_POLL_MS - 30_000) return b;
  try {
    const revid = await latestRevision(e.huTitle, HU_WIKI_API);
    if (!revid || revid === b.revid) return { ...b, at: nowMs };
    await sleep(1100);
    const page = await pageWikitext(e.huTitle, HU_WIKI_API);
    const rows = parseHuSchedule(page.wikitext);
    const problems = validateHu(rows, parsed.schedule, e);
    if (problems.length) {
      log({ event: "darts.backup.bad", event_key: e.key, year: e.year, revid: page.revid ?? revid, problems });
      return { ...b, at: nowMs, revid: page.revid ?? revid, bad: problems };
    }
    await putJ(env, dhuKey(e.key, e.year), { revid: page.revid ?? revid, parsedAt: new Date(nowMs).toISOString(), rows });
    return { at: nowMs, revid: page.revid ?? revid, bad: null };
  } catch (error) {
    log({ event: "darts.backup.error", event_key: e.key, year: e.year, error: String(error?.message || error) });
    return { ...b, at: nowMs };
  }
}

/**
 * One poll of one event-year, if due: 2 minutes in a session, 30 otherwise.
 * Returns { status: "not-due" | "unchanged" | "written" | "bad" | "error", … }.
 */
export async function pollEvent(env, e, nowMs, { log = defaultLog, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), force = false, pushOps = pushOperator } = {}) {
  const pk = dpollKey(e.key, e.year);
  const poll = (await getJ(env, pk)) || {};
  const parsed0 = await getJ(env, dparseKey(e.key, e.year));
  const session = inSession(parsed0, nowMs);
  const interval = session ? SESSION_POLL_MS : IDLE_POLL_MS;
  const stuckNext = (failure) => stuckAlert(env, e, poll.stuck, failure, { nowMs, session, log, pushOps });
  if (!force && poll.lastPollAt && nowMs - poll.lastPollAt < interval - 30_000) return { status: "not-due" };
  try {
    const revid = await latestRevision(e.wikiTitle);
    let bad = null;
    // 1.12.2 · A2: a good parse saved by an older build has no `countries`; read
    // the page once more (same revision) so flags don't wait for the next edit.
    const stale = !!parsed0 && !parsed0.countries && !poll.bad;
    if (revid && (revid !== poll.revid || stale)) {
      await sleep(1100); // at most one request a second
      const page = await pageWikitext(e.wikiTitle);
      const parsed = parsePage(page.wikitext, e);
      const problems = validateParse(parsed, e);
      if (problems.length) {
        bad = problems;
        log({ event: "darts.parse.bad", event_key: e.key, year: e.year, revid: page.revid ?? revid, problems });
      } else {
        await putJ(env, dparseKey(e.key, e.year), { revid: page.revid ?? revid, parsedAt: new Date(nowMs).toISOString(), ...parsed });
        // Rounds come from the bracket's position; a label naming another round is only reported.
        const mismatches = drawLabelMismatches(page.wikitext);
        if (mismatches.length) log({ event: "darts.parse.label_mismatch", event_key: e.key, year: e.year, revid: page.revid ?? revid, mismatches: mismatches.slice(0, 8) });
      }
    }
    // A bad page: keep the last good snapshot, settle nothing, try again next poll.
    const state = { ...poll, revid: bad ? poll.revid : (revid ?? poll.revid), lastPollAt: nowMs, ...(bad ? { bad: { at: nowMs, revid, problems: bad } } : { bad: null }) };
    if (e.huTitle && !bad) state.backup = await pollBackup(env, e, await getJ(env, dparseKey(e.key, e.year)), state, nowMs, { log, sleep });
    const stillBad = bad || (poll.bad && revid === poll.bad?.revid ? poll.bad.problems : null);
    state.stuck = await stuckNext(stillBad ? { revid, problems: stillBad } : null);
    await putJ(env, pk, state);
    if (stillBad) return { status: "bad", problems: stillBad };
    const r = await rebuild(env, e, nowMs, { log });
    return { ...r, revid };
  } catch (error) {
    log({ event: "darts.poll.error", event_key: e.key, year: e.year, error: String(error?.message || error) });
    let stuck = poll.stuck ?? null;
    try { stuck = await stuckNext({ error: String(error?.message || error) }); } catch { /* the alert never stops the poll */ }
    await putJ(env, pk, { ...poll, lastPollAt: nowMs, stuck });
    return { status: "error" };
  }
}

/**
 * The poll's stuck spell after this poll (ops_alert.js): logs darts.parse.stuck /
 * darts.parse.recovered as errors and pushes the operator when one is due. A push
 * that throws or is refused is tried again later; it never fails the poll.
 */
async function stuckAlert(env, e, prev, failure, { nowMs, session, log, pushOps }) {
  const { stuck, alert } = stuckStep(prev, failure, { nowMs, session });
  if (!alert) return stuck;
  let sent = false;
  try { sent = await pushOps(env, alert); } catch { sent = false; }
  const base = { event_key: e.key, year: e.year, pushed: sent };
  if (alert.kind === "recovered") {
    log({ event: "darts.parse.recovered", level: "error", ...base, stuckMinutes: Math.round((nowMs - prev.since) / 60_000) });
    return null;
  }
  log({ event: "darts.parse.stuck", level: "error", ...base, kind: alert.kind, since: new Date(stuck.since).toISOString(), stuckMinutes: Math.round((nowMs - stuck.since) / 60_000), revid: stuck.revid, problems: stuck.problems, error: stuck.error });
  return afterAlert(stuck, sent, nowMs);
}

/** The darts cron tick: every event-year in its window — poll if due, then the leagues pass. */
export async function dartsTick(env, nowMs, options = {}) {
  const out = [];
  for (const e of eventYears()) {
    if (!inWindow(e, nowMs)) continue;
    const row = { event: e.key, year: e.year, ...(await pollEvent(env, e, nowMs, options)) };
    if (options.stats) {
      try { row.stats = await options.stats(e); } catch (error) { (options.log || defaultLog)({ event: "darts.stats.error", error: String(error?.message || error) }); }
    }
    if (options.leagues) {
      try { row.leagues = await options.leagues(e.key, e.year); } catch (error) { (options.log || defaultLog)({ event: "darts.leagues.error", error: String(error?.message || error) }); }
    }
    out.push(row);
  }
  return out;
}

/** The event-year record for a key and year (or null). */
export const eventYear = (key, year) => eventYears().find((e) => e.key === key && e.year === Number(year)) || null;
