// v1.12 tennis: the four Grand Slams as ESPN carries them.
//
// Event ids were read from the ESPN scoreboard feed itself (7 Dec 2026): each
// slam has one id per year, `<espnId>-<year>`, and the 2027 events already
// exist (empty) in the feed. Main-draw dates are tournament-local calendar
// dates. 2026 dates are confirmed from the feed's own match times; 2027 AO is
// Adam's spec (17–31 Jan); the other 2027 dates are PROVISIONAL (the usual
// pattern, set against the feed's 2027 event windows) and must be confirmed.
//
// `showCourts` orders unseeded matches in autoPick (first listed = first).
// `skin` is the slam's colours (header, accent for buttons and the Home card,
// underline for the header rule; RG adds a deeper clay; Oz's underline is its
// lighter blue #5BC2E7, its accent #0092D3), as in
// the 1.12 prototype (TOz*, TRg*, T* = SW19, TUs*). The app reads them from
// here, never hard-coded: the Home Tennis card wears the current/next slam's.
// `dayRolloverHour` (optional, default DEFAULT_DAY_ROLLOVER_HOUR): a match whose
// slam-local start is before this hour belongs to the PREVIOUS tournament day —
// a night session running past midnight (US Open 2026: an R1 match began at
// 00:10 New York time) stays on the day whose order of play it was part of.

export const DEFAULT_DAY_ROLLOVER_HOUR = 5;

export const SLAMS = {
  ao: {
    key: "ao", name: "Australian Open", espnId: 154, timeZone: "Australia/Melbourne",
    showCourts: ["Rod Laver Arena", "Margaret Court Arena", "John Cain Arena"],
    skin: { header: "#0B2A4A", accent: "#0092D3", underline: "#5BC2E7" },
    mainDraw: {
      2026: { start: "2026-01-18", end: "2026-02-01", confirmed: true },
      2027: { start: "2027-01-17", end: "2027-01-31", confirmed: true },
    },
  },
  rg: {
    key: "rg", name: "Roland Garros", espnId: 172, timeZone: "Europe/Paris",
    showCourts: ["Court Philippe-Chatrier", "Court Suzanne-Lenglen", "Court Simonne-Mathieu"],
    skin: { header: "#00503C", accent: "#F4A574", accentDeep: "#C1502E", underline: "#F4A574" },
    mainDraw: {
      2026: { start: "2026-05-24", end: "2026-06-07", confirmed: true },
      2027: { start: "2027-05-23", end: "2027-06-06", confirmed: false },
    },
  },
  wimbledon: {
    key: "wimbledon", name: "Wimbledon", espnId: 188, timeZone: "Europe/London",
    showCourts: ["Centre Court", "No. 1 Court", "No. 2 Court"],
    skin: { header: "#143D2B", accent: "#C6DF5C", underline: "#C6DF5C" },
    mainDraw: {
      2026: { start: "2026-06-29", end: "2026-07-12", confirmed: true },
      2027: { start: "2027-06-28", end: "2027-07-11", confirmed: false },
    },
  },
  uso: {
    key: "uso", name: "US Open", espnId: 189, timeZone: "America/New_York",
    showCourts: ["Arthur Ashe Stadium", "Louis Armstrong Stadium", "Grandstand"],
    skin: { header: "#001D67", accent: "#FFD400", underline: "#FFD400" },
    mainDraw: {
      2026: { start: "2026-08-30", end: "2026-09-13", confirmed: true },
      2027: { start: "2027-08-29", end: "2027-09-12", confirmed: false },
    },
  },
};

export const ESPN_SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard";

/** ESPN's event id for a slam-year, e.g. ("ao", 2027) → "154-2027". */
export function espnEventId(slamKey, year) {
  const slam = SLAMS[slamKey];
  return slam ? `${slam.espnId}-${year}` : null;
}

const DAY_MS = 86_400_000;
/** "YYYY-MM-DD" → UTC midnight ms (a calendar date, not an instant). */
export const dateMs = (date) => Date.parse(`${date}T00:00:00Z`);
export const addDays = (date, n) => new Date(dateMs(date) + n * DAY_MS).toISOString().slice(0, 10);

/** The tournament-local calendar date of an instant. */
export function localDate(ms, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The slam-local date and hour of an instant. */
function localParts(ms, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const get = (t) => parts.find((p) => p.type === t).value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

/**
 * The tournament day (a slam-local date) a match starting at `ms` belongs to:
 * its local date, or the day before when it starts before the rollover hour.
 */
export function tournamentDate(ms, slamKey) {
  const slam = SLAMS[slamKey];
  const rollover = slam?.dayRolloverHour ?? DEFAULT_DAY_ROLLOVER_HOUR;
  const { date, hour } = localParts(ms, slam.timeZone);
  return hour < rollover ? addDays(date, -1) : date;
}

/** Day number within the main draw (day 1 = first main-draw date). */
export function dayNumber(slamKey, year, date) {
  const md = SLAMS[slamKey]?.mainDraw?.[year];
  return md ? Math.round((dateMs(date) - dateMs(md.start)) / DAY_MS) + 1 : null;
}

/**
 * How often to poll a slam-year at `nowMs`, by its tournament-local date:
 *   "live"    main draw start … end + 1 day        → every 5 minutes
 *   "opening" the 7 days before the main draw      → hourly (qualifying week:
 *             the draw and the first order of play appear here)
 *   null      otherwise                            → not at all
 */
export function pollPhase(slamKey, year, nowMs) {
  const slam = SLAMS[slamKey];
  const md = slam?.mainDraw?.[year];
  if (!md) return null;
  const today = localDate(nowMs, slam.timeZone);
  if (today >= md.start && today <= addDays(md.end, 1)) return "live";
  if (today >= addDays(md.start, -7) && today < md.start) return "opening";
  return null;
}

/** Every slam-year that should be polled at this tick (normally zero or one). */
export function dueSlams(nowMs) {
  const due = [];
  const minute = new Date(nowMs).getUTCMinutes();
  for (const slam of Object.values(SLAMS)) {
    for (const year of Object.keys(slam.mainDraw).map(Number)) {
      const phase = pollPhase(slam.key, year, nowMs);
      if (phase === "live" || (phase === "opening" && minute < 5)) due.push({ slam: slam.key, year, phase });
    }
  }
  return due;
}

/**
 * The slam the Home "Tennis" card opens: the one being played now, or else the
 * next in calendar order (AO Jan → RG late May → SW19 late Jun → US late Aug →
 * next year's AO). Only one is ever live. "live" runs from main-draw day 1 to
 * the final, by slam-local date; before that (qualifying week included) it is
 * "upcoming" — the pre-tournament screen. Null when nothing further is
 * configured.
 */
export function currentOrNextSlam(nowMs) {
  const rows = [];
  for (const slam of Object.values(SLAMS)) {
    for (const [year, md] of Object.entries(slam.mainDraw)) rows.push({ slam, year: Number(year), md });
  }
  rows.sort((a, b) => a.md.start.localeCompare(b.md.start));
  for (const { slam, year, md } of rows) {
    const today = localDate(nowMs, slam.timeZone);
    if (today > md.end) continue;
    return {
      slam: slam.key, year, name: slam.name, eventId: espnEventId(slam.key, year),
      phase: today >= md.start ? "live" : "upcoming",
      start: md.start, end: md.end, datesConfirmed: md.confirmed, timeZone: slam.timeZone, skin: { ...slam.skin },
    };
  }
  return null;
}
