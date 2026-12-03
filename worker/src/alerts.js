// v1.10 Slice B — alert preferences and copy. Pure: no reads, no writes.
//
// Lock-screen rule (D2, unchanged): never a league name, never a mate's name,
// never a pick. Club names and the player's OWN places/points are fine.

export const ALERT_PAYLOAD_VERSION = 2;

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

/**
 * Every per-type preference. All default ON.
 *   gamesIn        a round's games are set ("Week 13 is set — 6 fixtures…")
 *   lock           1-hour lock alert (replaces the kick-off reminder)
 *   reveal         picks revealed, one per kickoff time
 *   results        results, one per UK day
 *   roundComplete  one per round slot, across all leagues
 *   adminReminder  admin's last-chance reminder (admins only)
 */
export const ALERT_TYPES = ["gamesIn", "lock", "reveal", "results", "roundComplete", "adminReminder"];
/** The types v1.10 introduces. `reveal` and `results` existed (default off). */
export const NEW_ALERT_TYPES = ["gamesIn", "lock", "roundComplete", "adminReminder"];
export const ALL_ON = Object.freeze(Object.fromEntries(ALERT_TYPES.map((type) => [type, true])));

/** A record nobody has ever written a choice or a device to. */
export const isBlankRecord = (record) => !record || Object.keys(record)
  .filter((key) => !(key === "mute" && Array.isArray(record.mute) && !record.mute.length))
  .filter((key) => key !== "updatedAt").length === 0;

/**
 * The migration. A legacy record (written before v1.10, no `alerts`) keeps
 * every preference it already had OFF — `reveal`/`results` stay exactly as
 * they were — and gains the new types ON. A blank record is a new player:
 * everything ON.
 */
export function migrateAlerts(record) {
  if (record?.alerts && typeof record.alerts === "object") return normaliseAlerts(record.alerts);
  if (isBlankRecord(record)) return { ...ALL_ON };
  return {
    ...Object.fromEntries(NEW_ALERT_TYPES.map((type) => [type, true])),
    reveal: record.reveal === true,
    results: record.results === true,
  };
}

/** A stored alerts object, completed: any type it does not mention is ON. */
export function normaliseAlerts(stored) {
  return Object.fromEntries(ALERT_TYPES.map((type) => [type, stored?.[type] !== false]));
}

// ---------------------------------------------------------------------------
// Client versions (v1.10 B7)
//
// The worker is shared with live 1.9 apps. A 1.9 app reports no version, so a
// device counts as 1.10+ ONLY when its push record says so (`appVersion`,
// written by the app at registration). Everything new — the 1-hour lock alert,
// Round complete, the admin last-chance reminder, the per-type preference map
// and every new payload field — is gated on it; a 1.9 device gets exactly what
// it got before.
// ---------------------------------------------------------------------------

export const V110 = "1.10.0";
const VERSION_RE = /^\d{1,3}\.\d{1,3}(?:\.\d{1,3})?$/;
export const validAppVersion = (value) => typeof value === "string" && VERSION_RE.test(value);
export function compareVersions(a, b) {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
export const isV110Version = (value) => validAppVersion(value) && compareVersions(value, V110) >= 0;
export const isV110Client = (record) => isV110Version(record?.appVersion);

/**
 * What a sender should act on. A materialised map (a 1.10 device's) is the
 * answer. Without one the record is read exactly as v1.9 read it: reveal and
 * results only when explicitly true; the types v1.9 never had are unaffected
 * (1.9 devices are never sent them, and a 1.9 device's existing alerts carry
 * no new switch).
 */
export function effectiveAlerts(record) {
  if (record?.alerts && typeof record.alerts === "object") return normaliseAlerts(record.alerts);
  return {
    ...Object.fromEntries(NEW_ALERT_TYPES.map((type) => [type, true])),
    reveal: record?.reveal === true,
    results: record?.results === true,
  };
}
export const alertOn = (record, type) => effectiveAlerts(record)[type] === true;

/** A validated, partial `alerts` body, or { error }. */
export function readAlertsBody(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "alerts must be an object" };
  const out = {};
  for (const [key, on] of Object.entries(value)) {
    if (!ALERT_TYPES.includes(key)) return { error: `unknown alert type: ${key}` };
    if (typeof on !== "boolean") return { error: `alerts.${key} must be true or false` };
    out[key] = on;
  }
  if (!Object.keys(out).length) return { error: "alerts must name at least one type" };
  return { alerts: out };
}

/** Types switched OFF (or ON) between two records — for the anonymous counts. */
export function alertTransitions(before, after) {
  const a = effectiveAlerts(before);
  const b = effectiveAlerts(after);
  return {
    off: ALERT_TYPES.filter((type) => a[type] && !b[type]),
    on: ALERT_TYPES.filter((type) => !a[type] && b[type]),
  };
}

/**
 * Anonymous SWITCH-EVENT counters: one increment each time any player turns a
 * type off (or on), per UTC day. These are approximate event counts, NOT
 * unique players — a player who toggles twice counts twice, and two writes in
 * the same instant can count once. The key holds the type and the day only:
 * never a uid, never a league.
 */
export const switchOffEventKey = (type, day) => `alertswitch:off:${type}:${day}`;
export const switchOnEventKey = (type, day) => `alertswitch:on:${type}:${day}`;
export const SWITCH_EVENTS_NOTE = "Approximate counts of switch EVENTS per alert type per UTC day — not unique players: "
  + "a player who switches a type off and on again counts once each way, and near-simultaneous switches may count once. "
  + "No player or league identifier is stored.";

// ---------------------------------------------------------------------------
// Copy helpers
// ---------------------------------------------------------------------------

export function ordinal(n) {
  const v = Math.abs(Number(n)) % 100;
  const suffix = v >= 11 && v <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[v % 10] || "th");
  return `${n}${suffix}`;
}

const clockTime = (ms) => new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/London",
}).format(new Date(ms));

/** "Thu 24 Dec at 15:00" — the same shape as the app's lock line. */
export function deadlineLabel(ms) {
  const part = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    hourCycle: "h23", timeZone: "Europe/London",
  }).formatToParts(new Date(ms)).map(({ type, value }) => [type, value]));
  return `${part.weekday} ${part.day} ${part.month} at ${part.hour}:${part.minute}`;
}

// ---------------------------------------------------------------------------
// 1-hour lock alert
// ---------------------------------------------------------------------------

/**
 * One push per player per kickoff time: their UNPICKED games across every
 * league and open slot, de-duplicated by match. `fixtures` are
 * { id, home, away, homeCode, awayCode }; `leagueCode` is the planner's
 * deterministic routing choice (the lowest code), private.
 */
export function lockAlertPayload({ kickoffMs, fixtures, leagueCode = null }) {
  const games = [...new Map((fixtures || []).map((f) => [String(f.id), f])).values()]
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  if (!games.length) return null;
  const time = clockTime(kickoffMs);
  const one = games.length === 1;
  const title = one ? "Locks in 1 hour" : `${games.length} games lock in 1 hour`;
  const body = one
    ? `Kicks off at ${time} and you haven't picked it yet.`
    : `${games.length === 2 ? "Both" : "They"} kick off at ${time} and you haven't picked them yet.`;
  return {
    aps: { alert: { title, body }, sound: "default" },
    po: {
      v: ALERT_PAYLOAD_VERSION,
      k: "lock",
      t: Number(kickoffMs),
      // One game opens its match card; two or more open My Picks.
      ...(one ? { r: "match", f: String(games[0].id) } : { r: "mypicks" }),
      ...(leagueCode ? { l: String(leagueCode) } : {}),
      m: games.map((g) => ({ f: String(g.id), h: g.homeCode, a: g.awayCode })),
    },
  };
}

export const lockKey = (uid, kickoffMs) => `lk:${uid}:${Number(kickoffMs)}`;
export const lockInstance = (kickoffMs) => `lock:${Number(kickoffMs)}`;
export const lockCollapseId = (kickoffMs) => `po-lk-${Number(kickoffMs)}`;
/** The lock alert goes out on the first cron tick inside this window. */
export const LOCK_ALERT_LEAD_MS = 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Round complete
// ---------------------------------------------------------------------------

/**
 * `finishes`: one per league the player played the round in —
 * { code, place, of, pts }. A WIN is first place with points (a zero week
 * awards nothing, exactly as the podium rule says); a podium is 2nd/3rd with
 * points. Copy is computed from the counts — never a hard-coded "other two".
 */
export function roundCompleteCopy(label, finishes) {
  const list = (finishes || []).map((f) => ({ ...f, won: f.place === 1 && f.pts > 0 }));
  const n = list.length;
  const wins = list.filter((f) => f.won).length;
  const title = `${label} is complete${wins ? " 🏆" : ""}`;
  if (n === 1) {
    const f = list[0];
    return { title, body: `You finished ${ordinal(f.place)} of ${f.of} with ${f.pts} ${f.pts === 1 ? "pt" : "pts"}. See the podium.` };
  }
  const rest = list.filter((f) => !f.won).map((f) => f.place).sort((a, b) => a - b);
  let line;
  if (wins === n) {
    line = n === 2 ? "You won both of your leagues!" : `You won all ${n} of your leagues!`;
  } else if (wins > 0) {
    const won = wins === 1 ? "You won a league" : `You won ${wins} leagues`;
    if (rest.length === 1) line = `${won} and finished ${ordinal(rest[0])} in your other one.`;
    else if (rest.length === 2) line = `${won} and finished ${ordinal(rest[0])} and ${ordinal(rest[1])} in your other two.`;
    else line = `${won}. Best of the rest: ${ordinal(rest[0])}.`;
  } else {
    const best = list.reduce((a, b) => (b.place < a.place || (b.place === a.place && b.pts > a.pts) ? b : a));
    const medal = best.pts > 0 ? ({ 2: "🥈 ", 3: "🥉 " }[best.place] || "") : "";
    line = `Your best finish was ${medal}${ordinal(best.place)}.`;
  }
  return { title, body: `${line} See the podiums.` };
}

export function roundCompletePayload({ slotId, label, finishes }) {
  const { title, body } = roundCompleteCopy(label, finishes);
  return {
    aps: { alert: { title, body }, sound: "default" },
    po: {
      v: ALERT_PAYLOAD_VERSION,
      k: "round",
      r: "round-complete",
      s: String(slotId),
      // The player's own places, one per league (for slice G). Codes are the
      // private routing identifiers the payload already carries; never names.
      places: (finishes || []).map((f) => ({ l: String(f.code), place: f.place, of: f.of, pts: f.pts }))
        .sort((a, b) => a.l.localeCompare(b.l)),
    },
  };
}

export const roundKey = (uid, slotId) => `rc:${uid}:${slotId}`;
export const roundInstance = (slotId) => `round:${slotId}`;
export const roundCollapseId = (slotId) => `po-rc-${slotId}`;
/** Sent after the results alert the same tick enqueued. */
export const ROUND_COMPLETE_DELAY_S = 120;
export const ROUND_COMPLETE_EXPIRY_MS = 3 * 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Admin last-chance reminder
// ---------------------------------------------------------------------------

/**
 * `count` is ONLY the rounds due at `deadlineMs` (the earliest auto-pick);
 * `later` is every other unset round, whose deadlines are later. The copy never
 * implies those share the first deadline.
 */
export function adminReminderMessage({ count, deadlineMs, later = 0 }) {
  const rounds = (n) => `${n} ${n === 1 ? "round" : "rounds"}`;
  const tail = later > 0 ? ` ${later} more ${later === 1 ? "round needs" : "rounds need"} setting after that.` : "";
  return {
    title: "Your league",
    body: `Your mates are waiting. Set ${rounds(count)} by ${deadlineLabel(deadlineMs)}, or we'll pick at random.${tail}`,
  };
}
