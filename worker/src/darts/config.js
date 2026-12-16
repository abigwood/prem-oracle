// v1.12 darts: "the Worlds" as the server knows it. The app and the App Store
// say only "Darts Oracle" and "the Worlds"; the Wikipedia page title (the data
// source) lives here, server-side, and nowhere else.

export const DARTS_EVENTS = {
  worlds: {
    key: "worlds", name: "the Worlds", app: "Darts Oracle",
    timeZone: "Europe/London",
    years: {
      // Last year's event: never polled (its window is past); the 1.12 replay tests run on it.
      2026: {
        first: "2025-12-11", last: "2026-01-03",
        wikiTitle: "2026 PDC World Darts Championship",
        matches: 127,
      },
      2027: {
        first: "2026-12-11", last: "2027-01-03",
        wikiTitle: "2027 PDC World Darts Championship",
        // The names-only backup (hu.js), for rows English leaves blank.
        huTitle: "2027-es PDC-dartsvilágbajnokság",
        matches: 127,
      },
    },
  },
};

/** The darts skin (header black, red buttons with a darker underline, green, a warm background). */
export const DARTS_SKIN = { header: "#16181D", accent: "#E2231A", accentDeep: "#A3140F", underline: "#A3140F", green: "#1A8F4A", background: "#F5F3EE" };

/** Sets to win, by round (1–4, QF=5, SF=6, F=7). */
export const NEED_SETS = { 1: 3, 2: 3, 3: 4, 4: 4, 5: 5, 6: 6, 7: 7 };
export const ROUND_LABELS = { 1: "R1", 2: "R2", 3: "R3", 4: "R4", 5: "QF", 6: "SF", 7: "F" };
export const ROUND_FROM_LABEL = { 1: 1, 2: 2, 3: 3, 4: 4, QF: 5, SF: 6, F: 7 };
/** Matches per round in a 128-player draw. */
export const ROUND_COUNTS = { 1: 64, 2: 32, 3: 16, 4: 8, 5: 4, 6: 2, 7: 1 };

export const WIKI_API = "https://en.wikipedia.org/w/api.php";
export const USER_AGENT = "PremOracle/1.12 (https://abigwood.github.io/prem-oracle/support.html)";

/** A result counts PROVISIONALLY at once (Schedule and Draw agree) and is final after standing unchanged this long. */
export const HOLD_MS = 5 * 60_000;
/** When the Draw has not caught up, a legal Schedule final counts provisionally at once and is final after this long (flagged). */
export const SCHEDULE_ONLY_MS = 15 * 60_000;
/** Poll every 2 minutes during a session (from 30 minutes before it to 6 hours after its start), 30 minutes otherwise. */
export const SESSION_POLL_MS = 2 * 60_000;
export const IDLE_POLL_MS = 30 * 60_000;
export const SESSION_BEFORE_MS = 30 * 60_000;
export const SESSION_AFTER_MS = 6 * 3_600_000;
/** The event window: a week before the first session (the draw and the first picks) to two days after the final. */
export const WINDOW_BEFORE_DAYS = 7;
export const WINDOW_AFTER_DAYS = 2;

const DAY_MS = 86_400_000;
const dateMs = (d) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d, n) => new Date(dateMs(d) + n * DAY_MS).toISOString().slice(0, 10);

/** Every configured event-year, oldest first. */
export function eventYears() {
  const out = [];
  for (const ev of Object.values(DARTS_EVENTS)) for (const [y, c] of Object.entries(ev.years)) out.push({ key: ev.key, year: Number(y), ...c, ev });
  return out.sort((a, b) => a.first.localeCompare(b.first));
}

/** UK calendar date of an instant. */
export function ukDate(ms) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The UTC instant of a UK wall-clock time on a date (GMT in winter, BST in summer). */
export function ukToUtc(date, hhmm) {
  const guess = Date.parse(`${date}T${hhmm}:00Z`);
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const [h, m] = f.format(new Date(guess)).split(":").map(Number);
  const [wh, wm] = hhmm.split(":").map(Number);
  return guess - ((h * 60 + m) - (wh * 60 + wm)) * 60_000;
}

/** Tournament day number (day 1 = the first session's date). */
export const dayNumber = (first, date) => Math.round((dateMs(date) - dateMs(first)) / DAY_MS) + 1;

/** The event the Home card and league creation use: the one being played, else the next. */
export function currentOrNextEvent(nowMs) {
  const today = ukDate(nowMs);
  for (const e of eventYears()) {
    if (today > e.last) continue;
    return { key: e.key, year: e.year, name: e.ev.name, app: e.ev.app, first: e.first, last: e.last, phase: today >= e.first ? "live" : "upcoming" };
  }
  return null;
}

/** Is this instant inside an event-year's polling window? */
export function inWindow(e, nowMs) {
  const today = ukDate(nowMs);
  return today >= addDays(e.first, -WINDOW_BEFORE_DAYS) && today <= addDays(e.last, WINDOW_AFTER_DAYS);
}
