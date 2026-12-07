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

export const SLAMS = {
  ao: {
    key: "ao", name: "Australian Open", espnId: 154, timeZone: "Australia/Melbourne",
    showCourts: ["Rod Laver Arena", "Margaret Court Arena", "John Cain Arena"],
    mainDraw: {
      2026: { start: "2026-01-18", end: "2026-02-01", confirmed: true },
      2027: { start: "2027-01-17", end: "2027-01-31", confirmed: true },
    },
  },
  rg: {
    key: "rg", name: "Roland Garros", espnId: 172, timeZone: "Europe/Paris",
    showCourts: ["Court Philippe-Chatrier", "Court Suzanne-Lenglen", "Court Simonne-Mathieu"],
    mainDraw: {
      2026: { start: "2026-05-24", end: "2026-06-07", confirmed: true },
      2027: { start: "2027-05-23", end: "2027-06-06", confirmed: false },
    },
  },
  wimbledon: {
    key: "wimbledon", name: "Wimbledon", espnId: 188, timeZone: "Europe/London",
    showCourts: ["Centre Court", "No. 1 Court", "No. 2 Court"],
    mainDraw: {
      2026: { start: "2026-06-29", end: "2026-07-12", confirmed: true },
      2027: { start: "2027-06-28", end: "2027-07-11", confirmed: false },
    },
  },
  uso: {
    key: "uso", name: "US Open", espnId: 189, timeZone: "America/New_York",
    showCourts: ["Arthur Ashe Stadium", "Louis Armstrong Stadium", "Grandstand"],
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
