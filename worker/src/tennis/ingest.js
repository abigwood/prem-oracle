// v1.12 tennis: the cron ingest and the read endpoint. Everything here is
// reached only when TENNIS_ENABLED is on; with it off the worker never calls in.
//
// KV (one snapshot per slam-year, plus a small per-day index; both written
// ONLY when the normalised content's hash changes), and the one-way day locks:
//   tennis:v1:<slam>:<year>        { slam, year, eventId, name, hash, updatedAt, matches }
//   tennis:v1:<slam>:<year>:days   { slam, year, hash, updatedAt, days }   (days[].lockUtc = the persisted lock)
//   tennis:v1:<slam>:<year>:locks  { slam, year, days: { [day]: { lockUtc, setAt } } }
// The locks change only when the matches do (a lock moves only on a feed
// change), so they are read and written only on a hash change too.
import { SLAMS, ESPN_SCOREBOARD, dueSlams, addDays, localDate, dayNumber, currentOrNextSlam } from "./slams.js";
import { normaliseScoreboard, dayIndex } from "./normalise.js";
import { autoPick, cutOff, advanceLocks } from "./logic.js";

/** The separate cron the tennis poll rides on (every 5 minutes). */
export const TENNIS_CRON = "*/5 * * * *";

/** Default OFF: only "on", "true" or "1" turns it on. */
export function tennisEnabled(env) {
  return ["on", "true", "1"].includes(String(env?.TENNIS_ENABLED ?? "").trim().toLowerCase());
}

export const snapshotKey = (slam, year) => `tennis:v1:${slam}:${year}`;
export const daysKey = (slam, year) => `tennis:v1:${slam}:${year}:days`;
export const locksKey = (slam, year) => `tennis:v1:${slam}:${year}:locks`;

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The `dates=` value: today (tournament-local), kept inside the event's window. */
function feedDate(slamKey, year, nowMs) {
  const slam = SLAMS[slamKey];
  const md = slam.mainDraw[year];
  let d = localDate(nowMs, slam.timeZone);
  if (d < addDays(md.start, -7)) d = addDays(md.start, -7);
  if (d > md.end) d = md.end;
  return d.replaceAll("-", "");
}

/**
 * One poll of one slam-year: fetch, normalise, and write only on change.
 * Returns { status: "written" | "unchanged" | "no-event" | "http" | "error", … }.
 */
export async function pollSlam(env, slamKey, year, nowMs, { log = (e) => console.log(JSON.stringify(e)) } = {}) {
  const url = `${ESPN_SCOREBOARD}?dates=${feedDate(slamKey, year, nowMs)}`;
  try {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (!res.ok) {
      log({ event: "tennis.poll.http", slam: slamKey, year, status: res.status });
      return { status: "http", code: res.status };
    }
    const feed = JSON.parse(await res.text());
    const norm = normaliseScoreboard(feed, slamKey, year);
    if (!norm) return { status: "no-event" };
    const hash = await sha256(JSON.stringify(norm.matches));
    const prev = await env.KV.get(daysKey(slamKey, year), "json");
    if (prev?.hash === hash) return { status: "unchanged", hash, matches: norm.matches.length };
    const updatedAt = new Date(nowMs).toISOString();
    // The day lock: follows the feed before the cut-off, only earlier from the
    // cut-off to the lock, frozen once passed (advanceLocks).
    const stored = await env.KV.get(locksKey(slamKey, year), "json");
    const { locks, changed: locksChanged } = advanceLocks(stored?.days, norm.matches, nowMs, { log: (e) => log({ ...e, slam: slamKey, year }) });
    if (locksChanged) await env.KV.put(locksKey(slamKey, year), JSON.stringify({ slam: slamKey, year, days: locks }));
    const days = dayIndex(norm.matches).map((d) => ({ ...d, lockUtc: locks[d.day]?.lockUtc ?? d.lockUtc }));
    // Matches dated outside the configured main draw (provisional dates): say so.
    const lastDay = dayNumber(slamKey, year, SLAMS[slamKey].mainDraw[year].end);
    const outside = norm.matches.filter((m) => m.day != null && (m.day < 1 || m.day > lastDay)).length;
    if (outside) log({ event: "tennis.dates.outside", slam: slamKey, year, outside, lastDay });
    await env.KV.put(snapshotKey(slamKey, year), JSON.stringify({ ...norm, hash, updatedAt }));
    await env.KV.put(daysKey(slamKey, year), JSON.stringify({ slam: slamKey, year, hash, updatedAt, days }));
    return { status: "written", hash, matches: norm.matches.length, days: days.length };
  } catch (error) {
    log({ event: "tennis.poll.error", slam: slamKey, year, error: String(error?.message || error) });
    return { status: "error" };
  }
}

/** The tennis cron tick: poll whichever slam-year is due (live 5 min, opening week hourly). */
export async function tennisTick(env, nowMs, options = {}) {
  const out = [];
  for (const { slam, year, phase } of dueSlams(nowMs)) {
    const row = { slam, year, phase, ...(await pollSlam(env, slam, year, nowMs, options)) };
    // Phase 2a: then the leagues of that slam (selection, reveal, settlement).
    if (options.leagues) {
      try { row.leagues = await options.leagues(slam, year); } catch (error) { (options.log || console.log)(JSON.stringify({ event: "tennis.leagues.error", slam, year, error: String(error?.message || error) })); }
    }
    out.push(row);
  }
  return out;
}

/**
 * GET /tennis/slams, /tennis/{slam}/{year}/days and /tennis/{slam}/{year}/day/{n}.
 * Returns { status, body } for the worker's json(). (With the flag off the
 * worker never gets here: the path falls through to its ordinary 404.)
 */
export async function tennisRead(env, path, nowMs = Date.now()) {
  // The slam calendar and skins, and which slam the Home Tennis card opens.
  if (path === "/tennis/slams") {
    const slams = Object.values(SLAMS).map((s) => ({
      slam: s.key, name: s.name, timeZone: s.timeZone, skin: { ...s.skin },
      years: Object.entries(s.mainDraw).map(([year, md]) => ({ year: Number(year), start: md.start, end: md.end, confirmed: md.confirmed })),
    }));
    const next = currentOrNextSlam(nowMs);
    // Nothing configured ahead: the Oz skin and a "dates coming soon" state.
    const current = next ? { ...next, drawAbout: addDays(next.start, -3) } : {
      slam: "ao", year: null, name: SLAMS.ao.name, eventId: null, phase: "coming_soon",
      start: null, end: null, datesConfirmed: false, timeZone: SLAMS.ao.timeZone, skin: { ...SLAMS.ao.skin }, drawAbout: null,
    };
    return { status: 200, body: { current, slams } };
  }
  const m = /^\/tennis\/([a-z]+)\/(\d{4})\/(?:(days)|day\/(\d{1,2}))$/.exec(path);
  if (!m || !SLAMS[m[1]]) return { status: 404, body: { error: "not found" } };
  const [, slamKey, yearText, isDays, dayText] = m;
  const year = Number(yearText);
  if (isDays) {
    const index = await env.KV.get(daysKey(slamKey, year), "json");
    return index ? { status: 200, body: index } : { status: 404, body: { error: "not found" } };
  }
  const snap = await env.KV.get(snapshotKey(slamKey, year), "json");
  const day = Number(dayText);
  const matches = (snap?.matches || []).filter((x) => x.day === day);
  if (!matches.length) return { status: 404, body: { error: "not found" } };
  const index = await env.KV.get(daysKey(slamKey, year), "json");
  const row = index?.days?.find((d) => d.day === day) || null;
  const showCourts = SLAMS[slamKey].showCourts;
  return {
    status: 200,
    body: {
      slam: slamKey, year, day, date: matches[0].tournamentDay, updatedAt: snap.updatedAt,
      lockUtc: row?.lockUtc ?? null, rule: row?.rule ?? null,
      cutOff: row?.lockUtc ? cutOff(matches, { lockUtc: row.lockUtc }) : null, autoPick: autoPick(matches, { showCourts }).map((x) => x.id),
      matches,
    },
  };
}
