const SEASON_START = new Date("2026-08-21T20:00:00+01:00");
const SEASON_START_DATE = "2026-08-21";
const APP_BUILD = "20261215c";
// v1.10: the marketing version this build reports to the worker. The worker is
// shared with 1.9 apps, which report none; every v1.10 alert (the 1-hour lock,
// Round complete, the admin reminder) and the per-type alert preferences go
// only to a device that reports 1.10 or later.
const APP_VERSION = "1.12.3";
// v1.12: darts.js (loaded first) owns Home and the darts tabs. Every hook into it
// checks `typeof dartsOwns === "function"` inline, so app.js still runs on its
// own (its tests lift functions out of it one at a time).
const API = window.PREM_API || null;
// Canonical public home of the web app. Inside the Capacitor shell the page is
// served from premoracle://localhost, so location.origin can never be used to
// build a link we hand to somebody else — it isn't reachable off-device, and
// WebKit's Web Share API rejects non-http(s) URLs outright.
const WEB_BASE = "https://abigwood.github.io/prem-oracle/";
const STORAGE = {
  uid: "prem_oracle_uid",
  name: "prem_oracle_name",
  picks: "prem_oracle_picks",
  leagues: "prem_oracle_leagues",
  leagueNames: "prem_oracle_league_names",
  activeLeague: "prem_oracle_active_league",
  recovery: "prem_oracle_recovery",
  pushToken: "prem_oracle_push_token",
  competition: "prem_oracle_competition",
  mutedCompetitions: "prem_oracle_muted_competitions",
  leagueStates: "prem_oracle_league_states",
  pickSections: "prem_oracle_pick_sections",
  syncedName: "prem_oracle_synced_name",
  fixtureRevisions: "prem_oracle_fixture_revisions",
  roundStates: "prem_oracle_round_states",
  leagueSettings: "prem_oracle_league_settings",
  pickWeeks: "prem_oracle_pick_weeks",
  notifyAsk: "prem_oracle_notify_ask", // v1.8 §4: the contextual ask, shown at most once
  ratingAsked: "prem_oracle_rating_asked", // v1.8 §6: the review request, attempted at most once per identity+version
  weekShape: "prem_oracle_week_shape", // v1.9 §2: the last My Picks drawn — finished rows and header lines — so a skeleton is its size
  alertPrefs: "prem_oracle_alert_prefs", // v1.9 Slice 2: the two matchday switches and their one-time offers, as the server last said
};

function isNativeApp() {
  return Boolean(window.Capacitor?.isNativePlatform?.());
}

// Native (Capacitor) builds get an `is-native` hook for shell-only styling —
// e.g. a tighter bottom-nav safe-area inset. The web build (window.Capacitor
// exists there too) never gets this class because isNativePlatform() is false.
if (isNativeApp()) {
  document.documentElement.classList.add("is-native");
}
// --- Competitions -----------------------------------------------------------
// Mirrors worker/src/competitions.js. A league is created for one competition
// and stays there, so the app only ever holds one competition's fixtures at a
// time — chosen by whichever league is active.
const COMPETITIONS = {
  PL: { code: "PL", name: "Premier League", short: "Premier League", chip: "EPL", rounds: 38, data: "data/fixtures.json" },
  ELC: { code: "ELC", name: "EFL Championship", short: "Championship", chip: "EFLC", rounds: 46, data: "data/fixtures-elc.json" },
};
const DEFAULT_COMPETITION = "PL";
// v1.5 §9: ONE validation path for the weekly count — 1 to 20, default 6,
// floor 1. Mirrors worker/src/competitions.js; nothing re-imposes another band.
const MIN_FIXTURE_COUNT = 1;
const MAX_FIXTURE_COUNT = 20;
const DEFAULT_FIXTURE_COUNT = 6;

// Single flag gating Championship visibility. Flipped on once the v1.3 parity
// gates pass; until then the Championship is invisible to members even though
// the data and the worker are ready for it.
const FEATURES = { elc: true };

const competitionEnabled = (code) => code === DEFAULT_COMPETITION || (code === "ELC" && FEATURES.elc);
const availableCompetitions = () => Object.keys(COMPETITIONS).filter(competitionEnabled);
const competitionMeta = (code) => COMPETITIONS[code] || COMPETITIONS[DEFAULT_COMPETITION];

const TEAM_MARKERS = {
  "AFC Bournemouth": { bg: "#DA291C", fg: "#FFFFFF", border: "#C8A657" },
  "Arsenal": { bg: "#E20613", fg: "#FFFFFF", border: "#9C824A" },
  "Aston Villa": { bg: "#670E36", fg: "#FFFFFF", border: "#95BFE5" },
  "Brentford": { bg: "#E30613", fg: "#FFFFFF", border: "#111111" },
  "Brighton & Hove Albion": { bg: "#0057B8", fg: "#FFFFFF", border: "#FFCD00" },
  "Chelsea": { bg: "#034694", fg: "#FFFFFF", border: "#DBA111" },
  "Coventry City": { bg: "#77BBE8", fg: "#102033", border: "#0B6FB3" },
  "Crystal Palace": { bg: "#1B458F", fg: "#FFFFFF", border: "#C4122E" },
  "Everton": { bg: "#003399", fg: "#FFFFFF", border: "#D1D5DB" },
  "Fulham": { bg: "#FFFFFF", fg: "#111111", border: "#CC0000" },
  "Hull City": { bg: "#F5A400", fg: "#111111", border: "#111111" },
  "Ipswich Town": { bg: "#0033A0", fg: "#FFFFFF", border: "#DE2C2F" },
  "Leeds United": { bg: "#FFFFFF", fg: "#1D428A", border: "#FFCD00" },
  "Liverpool": { bg: "#C8102E", fg: "#FFFFFF", border: "#00B2A9" },
  "Manchester City": { bg: "#6CABDD", fg: "#101820", border: "#1C2C5B" },
  "Manchester United": { bg: "#DA291C", fg: "#FFFFFF", border: "#FBE122" },
  "Newcastle United": { bg: "#241F20", fg: "#FFFFFF", border: "#D1D5DB" },
  "Nottingham Forest": { bg: "#DD0000", fg: "#FFFFFF", border: "#D1D5DB" },
  "Sunderland": { bg: "#E30613", fg: "#FFFFFF", border: "#111111" },
  "Tottenham Hotspur": { bg: "#FFFFFF", fg: "#132257", border: "#132257" },
  // EFL Championship 2026/27. Same shape as above: primary kit colour, a
  // readable foreground, and a secondary accent used for the badge outline —
  // which is what keeps the white and pale kits visible on a white card.
  "Birmingham City": { bg: "#0000A6", fg: "#FFFFFF", border: "#D1D5DB" },
  "Blackburn Rovers": { bg: "#0B4EA2", fg: "#FFFFFF", border: "#8FD3F4" },
  "Bolton Wanderers": { bg: "#FFFFFF", fg: "#20397C", border: "#20397C" },
  "Bristol City": { bg: "#E21C38", fg: "#FFFFFF", border: "#1C1C1C" },
  "Burnley": { bg: "#6C1D45", fg: "#FFFFFF", border: "#99D6EA" },
  "Cardiff City": { bg: "#0070B5", fg: "#FFFFFF", border: "#D11524" },
  "Charlton Athletic": { bg: "#D6161E", fg: "#FFFFFF", border: "#1C1C1C" },
  "Derby County": { bg: "#FFFFFF", fg: "#000000", border: "#000000" },
  "Lincoln City": { bg: "#D0161C", fg: "#FFFFFF", border: "#111111" },
  "Middlesbrough": { bg: "#E21C38", fg: "#FFFFFF", border: "#000000" },
  "Millwall": { bg: "#001D5B", fg: "#FFFFFF", border: "#D1D5DB" },
  "Norwich City": { bg: "#FFF200", fg: "#00543C", border: "#00A650" },
  "Portsmouth": { bg: "#001489", fg: "#FFFFFF", border: "#F2A900" },
  "Preston North End": { bg: "#FFFFFF", fg: "#1B1F62", border: "#1B1F62" },
  "Queens Park Rangers": { bg: "#1D5BA4", fg: "#FFFFFF", border: "#D1D5DB" },
  "Sheffield United": { bg: "#CE1B22", fg: "#FFFFFF", border: "#000000" },
  "Southampton": { bg: "#D71920", fg: "#FFFFFF", border: "#130C0E" },
  "Stoke City": { bg: "#CE1F24", fg: "#FFFFFF", border: "#1B1B1B" },
  "Swansea City": { bg: "#FFFFFF", fg: "#121212", border: "#121212" },
  "Watford": { bg: "#FBEE23", fg: "#11210F", border: "#ED2127" },
  "West Bromwich Albion": { bg: "#122F67", fg: "#FFFFFF", border: "#D1D5DB" },
  "West Ham United": { bg: "#7A263A", fg: "#FFFFFF", border: "#1BB1E7" },
  "Wolverhampton Wanderers": { bg: "#FDB913", fg: "#231F20", border: "#231F20" },
  "Wrexham": { bg: "#C8001A", fg: "#FFFFFF", border: "#D1D5DB" },
};
// Official Premier League 3-letter club codes for all 2026/27 sides (incl. the
// promoted trio: Coventry COV, Hull HUL, Ipswich IPS). Used everywhere a team
// is abbreviated — badges, forecast strip labels, form guide.
const TEAM_CODES = {
  "Arsenal": "ARS",
  "Aston Villa": "AVL",
  "AFC Bournemouth": "BOU",
  "Brentford": "BRE",
  "Brighton & Hove Albion": "BHA",
  "Chelsea": "CHE",
  "Coventry City": "COV",
  "Crystal Palace": "CRY",
  "Everton": "EVE",
  "Fulham": "FUL",
  "Hull City": "HUL",
  "Ipswich Town": "IPS",
  "Leeds United": "LEE",
  "Liverpool": "LIV",
  "Manchester City": "MCI",
  "Manchester United": "MUN",
  "Newcastle United": "NEW",
  "Nottingham Forest": "NFO",
  "Sunderland": "SUN",
  "Tottenham Hotspur": "TOT",
  // EFL Championship 2026/27.
  "Birmingham City": "BIR",
  "Blackburn Rovers": "BLB",
  "Bolton Wanderers": "BOL",
  "Bristol City": "BRC",
  "Burnley": "BUR",
  "Cardiff City": "CAR",
  "Charlton Athletic": "CHA",
  "Derby County": "DER",
  "Lincoln City": "LIN",
  "Middlesbrough": "MID",
  "Millwall": "MIL",
  "Norwich City": "NOR",
  "Portsmouth": "POR",
  "Preston North End": "PNE",
  "Queens Park Rangers": "QPR",
  "Sheffield United": "SHU",
  "Southampton": "SOU",
  "Stoke City": "STK",
  "Swansea City": "SWA",
  "Watford": "WAT",
  "West Bromwich Albion": "WBA",
  "West Ham United": "WHU",
  "Wolverhampton Wanderers": "WOL",
  "Wrexham": "WRE",
};
// Real per-team forecast intel (rating + last-6 form) is loaded at runtime from
// the fixtures feed's `teams` block — see loadFixtures(). It is intentionally
// NOT hardcoded: when it is empty (or a team is missing) the UI shows neutral
// states rather than inventing numbers.
let teamIntel = {};

let fixtures = [];
let currentView = "picks";
// D1: the Schedule opens on what the viewer's leagues actually asked for.
let picks = readJSON(STORAGE.picks, {});
let playerName = localStorage.getItem(STORAGE.name) || "";
let leagueCodes = readJSON(STORAGE.leagues, []);
let leagueNames = readJSON(STORAGE.leagueNames, {});
let activeLeague = localStorage.getItem(STORAGE.activeLeague) || leagueCodes[0] || "";
let leagueState = null;
// Last known /state for every league this device plays, so switching leagues
// paints from memory instead of waiting on the network. Seeded from
// localStorage at boot, which is what makes the FIRST switch of a session fast
// too. Never a source of truth: every read is followed by a background refresh.
let leagueStates = readJSON(STORAGE.leagueStates, {});
// Round tables, keyed league:period, on the same pattern as the season states
// above: paint what we last saw the instant the week is opened, then let the
// refresh land underneath. A round read is the second of the two calls a
// League open makes, and the one that used to leave "Loading Matchweek" up.
let roundStates = readJSON(STORAGE.roundStates, {});
// Weekly | Season. "mates" was a third segment until v1.7.1; anything still
// asking for it — an old link, a restored session, a stale retained node — is
// answered with Weekly rather than with a segment that no longer exists.
//
// The tab has never been persisted, so there is no stored value to migrate;
// this is the door every assignment goes through instead, which is what
// actually protects the running app.
const LEGACY_LEAGUE_TABS = { mates: "matchday" };
const normaliseLeagueTab = (tab) =>
  LEGACY_LEAGUE_TABS[tab] || (tab === "season" ? "season" : "matchday");
let leagueTab = "matchday";
// The period the round view is showing. A matchweek number for a single-
// competition league, a window key for a mixed one — the same period abstraction
// the picker, the nudges and the Schedule tab all inherit from.
let selectedPeriod = null;
// The numeric matchweek, where the league actually has one. Null for a mixed
// league, which runs on windows and has no matchweek numbering to report.
const selectedMatchday = () => (Number(selectedPeriod) || null);
let roundState = null;
/**
 * The round payload a fixture card's mates reveal is drawn from, held APART
 * from roundState.
 *
 * The two answer different questions: roundState is the week the viewer chose
 * to browse on League, the reveal is always the league's current active round.
 * Sharing one slot would mean opening a card on My Picks silently moved the
 * Weekly tab off the week the viewer had browsed to.
 */
let revealState = null;
// The next kick-off this view is waiting on. A foreground return that crosses
// it is the one moment the data can have gone stale without anything asking.
let revealLockHorizon = Infinity;
let matchdayPickerOpen = false;
let busyMatch = "";
let flashMessage = "";
let flashTone = "success";

// Schedule is reference-first: it opens on the current week and the two after
// it, with rows rather than prediction cards, and mounts exactly one rich card
// at a time. Building 900 cards during navigation is what blocked WKWebView for
// 2263ms on Adam's phone and left later taps queued behind it.
const SCHEDULE_WEEKS_SHOWN = 3;
// One settled My Picks card's mates may be open at a time, keyed league:week:fixture.
let expandedPickReveal = null;
// Which My Predictions sections the viewer has collapsed. Sections default to
// open, so only the closed ones are worth remembering — and remembering them
// means a long list stays the shape they left it in.
let collapsedPickSections = new Set(readJSON(STORAGE.pickSections, []));
let leagueSettingsOpen = readJSON(STORAGE.leagueSettings, false) === true;
// v1.8 §1: create/join/restore/admin live behind a "Manage leagues" entry, so
// opening League shows the table first. This toggles that management surface.
let leagueManageOpen = false;
// D8: which PAST weeks the viewer has opened, keyed "CODE:period". Past weeks
// default closed, so this set only ever holds deliberate openings.
let openPickWeeks = new Set(readJSON(STORAGE.pickWeeks, []));
let updateReloading = false;
let pendingUpdateReload = false;
// Custom Mix host Fixture Picker. Held outside the view functions because the
// picker is a full-screen layer over whichever tab the host opened it from.
let pickerOpen = false;
let pickerPeriod = null;
let pickerSelection = new Set();
let pickerMode = "custom";
let pickerConfirmOpen = false;
let pickerBusy = false;
// Invite code from the launch URL (web query string). Mutable because native
// universal links deliver it later via the Capacitor appUrlOpen event.
let inviteCode = new URLSearchParams(location.search).get("league")?.toUpperCase() || "";
/**
 * A view named by the link, if it names one this build still has.
 *
 * `?view=mates` and `?view=today` are the routes v1.7.1 removed; both come
 * back as "picks". The league context is the `?league=` above, so an old
 * Mates' Picks link opens My Picks for the league it named.
 */
const requestedView = (search = location.search) => {
  const asked = new URLSearchParams(search).get("view");
  if (!asked) return null;
  const view = normaliseView(asked.toLowerCase());
  return ["picks", "league", "rules"].includes(view) ? view : null;
};

function readJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function uid() {
  let value = localStorage.getItem(STORAGE.uid);
  if (!value) {
    value = `prem_${crypto.randomUUID?.() || `${Math.random().toString(36).slice(2)}_${Date.now()}`}`;
    localStorage.setItem(STORAGE.uid, value);
  }
  return value;
}

/**
 * True when a request failed because the network did, not because the server
 * said no: fetch rejects with a TypeError (or, offline, the browser says so).
 */
function isNetworkError(error) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return error?.name === "TypeError" || /failed to fetch|network|load failed|internet connection/i.test(String(error?.message || ""));
}

/**
 * v1.10 Option B: every request names this app's version — a read in the
 * query, a write in the body — so the worker can tell a 1.10 app (round
 * slots) from a 1.9 one (Tuesday–Monday weeks). A 1.9 app names none.
 */
function withAppVersion(path) {
  return /[?&]appVersion=/.test(path) ? path : `${path}${path.includes("?") ? "&" : "?"}appVersion=${APP_VERSION}`;
}
const bodyWithAppVersion = (body) => (body && typeof body === "object" && !Array.isArray(body) && !("appVersion" in body)
  ? { ...body, appVersion: APP_VERSION } : body);

/**
 * Build 44 · 26: no request may hang a screen. A read times out and, if it
 * times out or the connection drops, gets ONE retry; a write gets a longer
 * timeout and no retry (joining or creating a league must not happen twice).
 * A timeout is "couldn't refresh", never "you're offline".
 *
 * Build 46 · 32: 4s was too short for a FIRST load — production reads take
 * longer than that on a phone network — and a League tab with nothing saved
 * was replaced by "Couldn't refresh.". So: 4s (API_TIMEOUT_MS) only for a
 * BACKGROUND refresh, when the phone's saved copy is already on screen; up to
 * 15s (API_FIRST_LOAD_MS), then one more try, when nothing is on screen yet.
 * A read is a first load unless its caller says otherwise.
 *
 * Build 52: 4s was too short for a background refresh too. Measured against
 * production on 4 Dec, the season /state takes a median 3.2–3.8s alone and
 * 4.4s when the League tab refreshes every league at once (60% over 4s, the
 * slowest 7.9s), so both 4s tries often timed out and "Couldn't refresh ·
 * Retry" showed on good Wi-Fi. A background refresh holds nothing up — the
 * saved copy is on screen — so it now waits 12s (then one more try).
 */
const API_TIMEOUT_MS = 12000;
const API_FIRST_LOAD_MS = 15000;

const API_WRITE_TIMEOUT_MS = 10000;
async function fetchWithTimeout(url, options, ms) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), ms) : null;
  try {
    return await fetch(url, controller ? { ...options, signal: controller.signal } : options);
  } catch (error) {
    if (controller?.signal.aborted) {
      const timeout = new Error("Couldn't refresh.");
      timeout.timeout = true;
      throw timeout;
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function api(path, body, { timeoutMs = null, background = false } = {}) {
  if (!API) throw new Error("The shared league service is not connected yet.");
  // Build 46 · 32: a read is a first load (15s) unless it is a background refresh (4s).
  if (timeoutMs == null) timeoutMs = background || backgroundReads.has(path) ? API_TIMEOUT_MS : API_FIRST_LOAD_MS;
  const options = body
    ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(bodyWithAppVersion(body)) }
    : {};
  const url = `${API}${body ? path : withAppVersion(path)}`;
  let response;
  try {
    try {
      response = await fetchWithTimeout(url, options, body ? API_WRITE_TIMEOUT_MS : timeoutMs);
    } catch (first) {
      // One retry, reads only: a timeout, or a dropped connection while online.
      const retry = !body && (first?.timeout || ((isNetworkError(first) || first?.name === "TypeError") && navigator.onLine !== false));
      if (!retry) throw first;
      response = await fetchWithTimeout(url, options, timeoutMs);
    }
  } catch (error) {
    if (error?.timeout) throw error;
    // v1.10 C10: the network, not the server. Said ONCE, by the offline bar;
    // the caller keeps whatever this phone last saw on screen.
    if (isNetworkError(error) || error?.name === "TypeError") {
      setOffline(true);
      const offline = new Error("You're offline.");
      offline.offline = true;
      offline.name = "TypeError";
      throw offline;
    }
    throw error;
  }
  setOffline(false);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const failure = new Error(data.error || `Request failed (${response.status})`);
    failure.status = response.status;         // v1.10 D: an answer, not a lost connection
    throw failure;
  }
  return data;
}

async function registerPushToken(token) {
  if (!token?.value) return;
  localStorage.setItem(STORAGE.pushToken, token.value);
  if (!API) return;
  try {
    await api("/push-token", {
      uid: uid(),
      nickname: playerName,
      token: token.value,
      platform: window.Capacitor?.getPlatform?.() || "ios",
      appVersion: APP_VERSION,
    });
  } catch {
    // Token registration is retried on the next native launch.
  }
}

/**
 * The last revision each competition's feed was seen at. Putting it in the URL
 * is what lets the browser, the service worker and WKWebView all cache the
 * response: the address only changes when the fixtures actually do. The old
 * `t=${Date.now()}` changed on every call, so 467KB was re-downloaded at every
 * launch and every three-minute tick, on every platform.
 */
let fixtureRevisions = readJSON(STORAGE.fixtureRevisions, {});

// How long a loaded fixture list is treated as fresh, matching the max-age the
// worker sends. Declared here because loadFixtures() stamps it during startup,
// long before the background loop that reads it is installed.
const FIXTURES_FRESH_MS = 300000;
let fixturesLoadedAt = 0;

/*
 * v1.9 §2: where the first load stands, so a cold launch never mistakes "not
 * here yet" for "gone".
 *
 * fixturesStatus  "loading" until the fixture list first answers, and again
 *                 while a different set of competitions is fetched; "failed"
 *                 only when neither the feed nor the bundled copy could be read.
 * confirmedLeagues  the leagues whose state the server has answered for in
 *                 this session. A cached state can paint rows, but only a
 *                 confirmed one may say the host hasn't published.
 * leagueLoadFailed  leagues whose read genuinely failed (offline, server
 *                 error) and has not since succeeded.
 * picksLoadTimedOut  the first load has taken longer than anybody waits.
 */
let fixturesStatus = "loading";
const confirmedLeagues = new Set();
const leagueLoadFailed = new Set();
/**
 * Build 46 · 32: reads that failed, by what they were for.
 *   leagueRefreshFailed  league codes whose refresh failed with a saved copy on screen
 *   roundLoadFailed      "code:period" weeks that failed with NOTHING saved (Retry state)
 *   roundRefreshFailed   "code:period" weeks whose refresh failed over a saved copy
 * Cleared by the next answer, by Retry, and by the automatic retry when the app
 * comes back to the foreground or the network returns.
 */
const leagueRefreshFailed = new Set();
const roundLoadFailed = new Set();
const roundRefreshFailed = new Set();
let picksLoadTimedOut = false;
// Build 46 · 32: a first load may take 15s and one more try; the backstop
// waits for both before it calls the load failed.
const PICKS_LOAD_TIMEOUT_MS = 32000;

function rememberRevision(code, revision) {
  if (!revision || fixtureRevisions[code] === revision) return;
  fixtureRevisions = { ...fixtureRevisions, [code]: revision };
  try {
    localStorage.setItem(STORAGE.fixtureRevisions, JSON.stringify(fixtureRevisions));
  } catch {
    // A full quota costs a cache hit, not correctness.
  }
}

function fixturesUrl(code, refresh) {
  const revision = fixtureRevisions[code];
  // wx=1: this build shows Apple's Weather mark, so the worker may send forecasts.
  const query = [`competition=${code}`, "wx=1", `appVersion=${APP_VERSION}`];
  if (refresh) query.push("refresh=1");
  else if (revision) query.push(`rev=${encodeURIComponent(revision)}`);
  return `${API}/fixtures?${query.join("&")}`;
}

async function loadOneCompetition(code, refresh) {
  let response = null;
  if (API) {
    // No cache-buster and no `no-store`: the response says how long it may be
    // reused, and the revision in the URL supersedes it the moment it changes.
    // Offline, the bundled copy below stands in — and the bar says so.
    response = await fetch(fixturesUrl(code, refresh), refresh ? { cache: "reload" } : {})
      .catch(() => { setOffline(true); return null; });
    if (response?.ok) setOffline(false);
  }
  if (!response?.ok) response = await fetch(competitionMeta(code).data);
  if (!response.ok) throw new Error(`fixtures ${code}`);
  const data = await response.json();
  rememberRevision(code, data.revision);
  return data;
}

async function loadFixtures(refresh = false) {
  const competitions = activeCompetitions();
  // A background refresh of the list already held keeps it on screen; only a
  // different set of competitions is genuinely not here yet.
  if (competitions.join("+") !== loadedCompetition) fixturesStatus = "loading";
  try {
    const payloads = await Promise.all(competitions.map((code) => loadOneCompetition(code, refresh)));
    fixtures = payloads.flatMap((data) => data.fixtures || []).sort((a, b) =>
      (Date.parse(a.startAt || "") || 0) - (Date.parse(b.startAt || "") || 0) ||
      String(a.id).localeCompare(String(b.id))
    );
    // Team intel merges across competitions; club names never collide.
    teamIntel = Object.assign({}, ...payloads.map((data) =>
      (data.teams && typeof data.teams === "object") ? data.teams : {}));
    loadedCompetition = competitions.join("+");
    fixturesLoadedAt = Date.now();
    fixturesStatus = "ready";
  } catch {
    fixtures = [];
    teamIntel = {};
    loadedCompetition = null;
    fixturesStatus = "failed";
  }
}

async function hydrateIdentity() {
  if (!API) return;
  try {
    const asked = uid();
    const me = await api(`/me?uid=${encodeURIComponent(asked)}`);
    // A restore can complete while this is in flight (the first paint does not
    // wait for it). The answer then describes an identity this device has left:
    // writing it would put the old account's recovery code — and its leagues —
    // under the new one. Discard it; the restore has already set both.
    if (uid() !== asked) return;
    if (me.nickname && !playerName) {
      playerName = me.nickname;
      localStorage.setItem(STORAGE.name, playerName);
    }
    if (me.recovery && me.recovery !== localStorage.getItem(STORAGE.recovery)) {
      localStorage.setItem(STORAGE.recovery, me.recovery);
      resetProfileRecovery();
    }
    if (Array.isArray(me.leagues)) {
      leagueCodes = [...new Set(me.leagues.filter(Boolean))];
      localStorage.setItem(STORAGE.leagues, JSON.stringify(leagueCodes));
      pruneStoredLeagueNames();
      if (!leagueCodes.includes(activeLeague)) setActiveLeague(leagueCodes[0] || "", false);
    }
    // Startup's ONE refresh owner. /me has just told us which league is
    // actually active, so this is the first moment the right question can be
    // asked — and asking it here means the tail does not ask it again. The two
    // were sequential, so coalescing could not merge them: a launch made two
    // season and two round requests.
    // Build 44 · 26: this phone's own picks need only the uid, so they are
    // asked for alongside the league, not one round trip after it.
    const picksSync = syncUserPicks();
    picksSync.catch(() => { /* awaited below; its failure is handled there */ });
    if (activeLeague) await refreshLeague();
    // Now that the league and its period are known, the launch tree can answer
    // properly — a cold install had nothing to go on the first time round.
    applyLaunchBranch();
    await Promise.all([loadKnownLeagueNames(), picksSync]);
  } catch {
    // The PWA remains usable for cached fixtures and local picks while offline.
    // If that left the active league unasked, its read has failed too: My Picks
    // must not wait on an answer nobody is fetching.
    if (activeLeague && !confirmedLeagues.has(activeLeague)) leagueLoadFailed.add(activeLeague);
  }
}

async function syncUserPicks(replace = false) {
  if (!API) return;
  // Saved picks on this phone make it a background refresh (build 46 · 32).
  const response = await api(`/picks?uid=${encodeURIComponent(uid())}`, undefined,
    { timeoutMs: Object.keys(picks).length ? API_TIMEOUT_MS : API_FIRST_LOAD_MS });
  const serverPicks = response.picks || {};
  picks = replace ? serverPicks : { ...picks, ...serverPicks };
  localStorage.setItem(STORAGE.picks, JSON.stringify(picks));
}

function leagueSupportsRounds(state) {
  return !!state && !state.error && "currentMatchday" in state;
}

// The competitions the app is currently showing: whichever set the active
// league plays, remembered across launches so the first paint is never wrong.
function activeCompetitions() {
  const stored = readJSON(STORAGE.competition, null);
  const codes = Array.isArray(leagueState?.competitions) ? leagueState.competitions
    : Array.isArray(stored) ? stored
    : [String(stored || DEFAULT_COMPETITION)];
  const usable = codes.filter(competitionEnabled);
  return usable.length ? usable : [DEFAULT_COMPETITION];
}

const activeCompetition = () => activeCompetitions()[0];
const isMixedActive = () => activeCompetitions().length > 1;

// A mixed league has no single season length — it runs on calendar weeks.
const seasonRounds = () => (isMixedActive() ? null : competitionMeta(activeCompetition()).rounds);
const competitionName = () => activeCompetitions().map((code) => competitionMeta(code).name).join(" + ");
const competitionOfFixture = (id) =>
  String(id || "").startsWith("elc-") ? "ELC" : String(id || "").startsWith("pl-") ? "PL" : null;

// --- Your Week --------------------------------------------------------------
// Premier League matchweeks and Championship rounds never align, so a league
// drawing on both runs on its own calendar window instead.
//
// The window is TUESDAY to MONDAY (v1.5 §9), mirroring worker/src/competitions.js.
// It opens on Tuesday morning once Monday night football has settled the round
// before it, and closes at Monday midnight — which keeps a whole round on one
// side of the boundary, and keeps a Champions League Tuesday and Wednesday in
// ONE window rather than two.

function windowKeyFor(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short",
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  // Offsets back to the window's opening Tuesday; Monday is six days in.
  const offset = { Tue: 0, Wed: 1, Thu: 2, Fri: 3, Sat: 4, Sun: 5, Mon: 6 }[byType.weekday];
  if (offset == null) return null;
  const tuesday = new Date(Date.UTC(Number(byType.year), Number(byType.month) - 1, Number(byType.day) - offset));
  return `w${tuesday.toISOString().slice(0, 10)}`;
}

const isWindowKey = (key) => /^w\d{4}-\d{2}-\d{2}$/.test(String(key || ""));

function windowLabel(key) {
  if (!isWindowKey(key)) return "";
  const start = new Date(`${String(key).slice(1)}T12:00:00Z`);
  const end = new Date(start.getTime() + 6 * 86400000);
  const fmt = (date, withMonth) => new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC", weekday: "short", day: "numeric", ...(withMonth ? { month: "short" } : {}),
  }).format(date);
  return `${fmt(start, start.getUTCMonth() !== end.getUTCMonth())} – ${fmt(end, true)}`;
}

/**
 * THE period key, app-side. Everything with a weekly beat reads it from here —
 * the Next tab, the Schedule tab's grouping and the host picker all inherit one
 * definition rather than each deciding what a week is.
 */
const periodOfFixture = (fixture) =>
  (isMixedActive() ? mixedPeriodOf(fixture) : fixture?.matchday == null ? null : String(fixture.matchday));

// --- Round slots (v1.10) ------------------------------------------------------
// From the release cutoff, a mixed league plays official ROUNDS grouped into
// weekend and midweek slots. The WORKER decides which slot a round is in (and
// freezes it), stamps it on every fixture — `slotEra` says the fixture's round
// is on slots, `slot` names it ("r2026-12-25-we"), or is null for a rescheduled
// game with no slot left to play in — and NAMES every slot (/state's
// periodLabels, or the operator's name on the fixture). The device never
// derives a slot, or a slot's dates, from a weekday. Anything before the cutoff
// carries no slotEra and keeps its Tuesday–Monday window; a single-competition
// league keeps official matchweeks.
const isSlotKey = (key) => /^r\d{4}-\d{2}-\d{2}-(we|mw)$/.test(String(key || ""));
const mixedPeriodOf = (fixture) => (fixture?.slotEra ? (fixture.slot || null) : windowKeyFor(fixture?.startAt));

/**
 * A slot's name, as the server gave it: the active league's periodLabels, any
 * other league's (the same slot is named the same everywhere), an operator's
 * name riding on a fixture — and only before any of those has arrived, the
 * kind the slot id itself states ("Weekend round"), never a computed date.
 */
function slotLabelFor(period) {
  const key = String(period);
  const fromState = (state) => state && !state.error && state.periodLabels?.[key];
  const named = fromState(leagueState)
    || Object.values(leagueStates || {}).map(fromState).find(Boolean)
    || (fixtures || []).find((fixture) => fixture?.slot === key && fixture.slotName)?.slotName;
  if (named) return named;
  return key.endsWith("-we") ? "Weekend round" : "Midweek round";
}

/**
 * The fixtures a league is asking this player to pick right now, across EVERY
 * open period it has — several round slots can be open at once, a legacy
 * league has one. Drawn from the league's published line-ups (lineupFixtureIds
 * covers every period), kept to games that have not kicked off and are still
 * being played. A game this device cannot place yet (its competition's list is
 * still loading) is left out rather than guessed at.
 */
function openLineupFixtures(code) {
  const state = leagueStateFor(code);
  if (!state) return [];
  const out = [];
  for (const id of state.lineupFixtureIds || []) {
    const fixture = fixtureById(id);
    if (!fixture || !matchOpen(fixture) || isVoidFixture(fixture) || isPostponed(fixture)) continue;
    if (fixture.slotEra && !fixture.slot) continue;          // rescheduled with no slot to play in
    out.push(fixture);
  }
  return out;
}

/**
 * Has this player a pick that will count for this fixture in this league? A
 * rescheduled round-slot game only counts a pick made after it was voided
 * (slotPickAfter) — in a league that plays it as a slot game.
 */
function hasCountingPick(fixture, state) {
  const pick = picks[String(fixture.id)];
  if (!pick || pick.p1 == null || pick.p2 == null) return false;
  if (state?.mixed && Number.isFinite(fixture.slotPickAfter)) {
    const made = Number(pick.ts ?? pick.savedAt);
    return Number.isFinite(made) && made > fixture.slotPickAfter;
  }
  return true;
}

/** The open games this player still owes a pick on, in one league. */
function unpickedFor(code) {
  const state = leagueStateFor(code);
  return openLineupFixtures(code).filter((fixture) => !hasCountingPick(fixture, state));
}

/**
 * One league's open periods, each with what it is still owed. A legacy league
 * has at most one; a round-slot league can have several at once. Labels are
 * the server's (periodLabel → slotLabelFor for a slot).
 */
function openPeriodsFor(code) {
  const state = leagueStateFor(code);
  if (!state) return [];
  const keyOf = (fixture) => (state.mixed ? mixedPeriodOf(fixture)
    : fixture.matchday == null ? null : String(fixture.matchday));
  const byPeriod = new Map();
  for (const fixture of openLineupFixtures(code)) {
    const period = keyOf(fixture);
    if (period == null) continue;
    if (!byPeriod.has(period)) byPeriod.set(period, { period, fixtures: [], unpicked: 0 });
    const entry = byPeriod.get(period);
    entry.fixtures.push(fixture);
    if (!hasCountingPick(fixture, state)) entry.unpicked++;
  }
  return [...byPeriod.values()]
    .sort((a, b) => comparePeriods(a.period, b.period))
    .map((entry) => ({ ...entry, label: isSlotKey(entry.period) ? slotLabelFor(entry.period) : periodLabel(entry.period) }));
}

/** How many OTHER leagues still have unpicked games in any open period (the header badge). */
function otherLeaguesNeedingPicks(active = activeLeague) {
  return leagueCodes.filter((code) => code !== active && unpickedFor(code).length > 0).length;
}

// --- Week naming ------------------------------------------------------------
// A window league counts its own weeks: Week 1 is the league's opening window,
// and every week after it is the next number. Deliberately NOT "Round" — that
// word belongs to official competition rounds and would be a lie here.
//
// The Tuesday-to-Monday convention is stated ONCE, above the strip, instead of
// being repeated as a "Tue …– Mon …" prefix on all forty-odd chips.

/** Sequential week number for a window period, or null if it isn't one. */
function weekNumberFor(period) {
  if (!isWindowKey(period)) return null;
  // A map lookup against the prepared index, not a rescan of every fixture.
  const at = periodIndex().index.get(String(period));
  return at === undefined ? null : at + 1;
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

/** The Tuesday a window opens and the Monday it closes, as UTC dates. */
function weekBounds(period) {
  if (!isWindowKey(period)) return null;
  const start = new Date(`${String(period).slice(1)}T12:00:00Z`);
  return { start, end: new Date(start.getTime() + 6 * 86400000) };
}

/** "18–24 Aug", or "27 Aug – 2 Sep" when the week straddles a month. */
function weekDateRange(period) {
  const bounds = weekBounds(period);
  if (!bounds) return "";
  const { start, end } = bounds;
  const sameMonth = start.getUTCMonth() === end.getUTCMonth();
  return sameMonth
    ? `${start.getUTCDate()}–${end.getUTCDate()} ${MONTHS_SHORT[start.getUTCMonth()]}`
    : `${start.getUTCDate()} ${MONTHS_SHORT[start.getUTCMonth()]} – ${end.getUTCDate()} ${MONTHS_SHORT[end.getUTCMonth()]}`;
}

/**
 * "11–17" for the season view, where the month is the section label. A week
 * that straddles into the next month names it — "27–2 Nov" — because the
 * section header above says October and the 2nd is not October's.
 */
function weekDayRange(period) {
  const bounds = weekBounds(period);
  if (!bounds) return "";
  const { start, end } = bounds;
  const range = `${start.getUTCDate()}–${end.getUTCDate()}`;
  return start.getUTCMonth() === end.getUTCMonth()
    ? range
    : `${range} ${MONTHS_SHORT[end.getUTCMonth()]}`;
}

/** The month a week is filed under: the one it opens in. */
function weekMonthKey(period) {
  const bounds = weekBounds(period);
  return bounds ? `${bounds.start.getUTCFullYear()}-${bounds.start.getUTCMonth()}` : "";
}

function weekMonthLabel(period) {
  const bounds = weekBounds(period);
  return bounds ? `${MONTHS_LONG[bounds.start.getUTCMonth()]} ${bounds.start.getUTCFullYear()}` : "";
}

const WEEK_CONVENTION = `<p class="week-convention">Weeks run Tuesday to Monday.</p>`;

/**
 * The everyday control: one horizontal strip, centred on the week in play.
 * Weeks already gone are faded and sit to the left; the rest are a swipe right.
 */
/**
 * Which chip a strip should open on.
 *
 * The week in play, unless the viewer deliberately chose another one this
 * session and that week is still on the strip. A selection that has gone stale
 * — a week trimmed from the board, a league that has moved on, a value from
 * another league entirely — is not a choice any more, so the strip returns to
 * now rather than opening on a week that is no longer there.
 */
function weekAnchorPeriod(periods, selected, current) {
  const known = new Set(periods.map(String));
  if (selected != null && known.has(String(selected))) return String(selected);
  if (current != null && known.has(String(current))) return String(current);
  return String(periods[0]);
}

function weekStrip(selected, attribute, only = null) {
  // `only` trims the chips to the weeks actually on the board, so the selector
  // never offers more than the view is showing.
  const periods = only && only.length ? only : periodsInOrder();
  if (!periods.length) return "";
  const current = leagueState?.currentPeriod ?? currentPeriodKey();
  // A window league counts weeks and states the Tuesday convention once; a
  // matchweek league has an official number that needs no explaining and no
  // date beneath it.
  const windows = isWindowKey(periods[0]);
  // The chip the strip scrolls to when it opens. Anchoring the CURRENT week
  // regardless meant a deliberately chosen historic week was marked selected
  // and then scrolled away from.
  const anchored = weekAnchorPeriod(periods, selected, current);
  return `${windows ? WEEK_CONVENTION : ""}
    <div class="week-strip${windows ? "" : " week-strip-plain"}" role="group" aria-label="${windows ? "Choose a week" : "Choose a matchweek"}">
      ${periods.map((period) => {
        const isSelected = String(period) === String(selected);
        const isCurrent = String(period) === String(current);
        const past = comparePeriods(period, current) < 0;
        return `<button type="button"
          class="week-chip${isCurrent ? " is-current" : ""}${isSelected ? " is-selected" : ""}${past ? " is-past" : ""}"
          ${attribute}="${escapeHTML(period)}"
          ${String(period) === anchored ? 'data-week-anchor="1"' : ""}
          aria-current="${isCurrent ? "date" : "false"}">
          <b>${escapeHTML(periodLabel(period))}</b>
          ${windows ? `<em>${escapeHTML(weekDateRange(period))}</em>` : ""}
        </button>`;
      }).join("")}
    </div>`;
}


/**
 * How a period is named everywhere in the app.
 *
 * A window league counts its own weeks — "Week 11" — and states the
 * Tuesday-to-Monday convention once per screen instead of prefixing every
 * mention with it. A single-competition league keeps its official matchweek.
 *
 * `periodLabelLong` adds the date range for the places where knowing *which*
 * dates genuinely helps: the picker, and the button that opens it.
 */
const periodLabel = (period) => {
  if (isSlotKey(period)) return slotLabelFor(period);
  if (!isWindowKey(period)) return `Matchweek ${period}`;
  const week = weekNumberFor(period);
  // Before fixtures load there is no week ordering to count against; the date
  // range is still true, so fall back to it rather than to "Week null".
  return week == null ? windowLabel(period) : `Week ${week}`;
};

const periodLabelLong = (period) => {
  if (!isWindowKey(period)) return periodLabel(period);
  const week = weekNumberFor(period);
  return week == null ? windowLabel(period) : `Week ${week} · ${weekDateRange(period)}`;
};

/** Chronological order for periods: window keys as strings, matchweeks as numbers. */
const comparePeriods = (a, b) => {
  const numeric = Number(a) - Number(b);
  if (!Number.isNaN(numeric)) return numeric;
  // Window keys and round slots both lead with their date, so the two
  // interleave chronologically across the v1.10 cutoff.
  const da = /^[rw](\d{4}-\d{2}-\d{2})/.exec(String(a))?.[1];
  const db = /^[rw](\d{4}-\d{2}-\d{2})/.exec(String(b))?.[1];
  if (da && db && da !== db) return da < db ? -1 : 1;
  return String(a).localeCompare(String(b));
};

/** Every period in the loaded fixture list, in order. */
/**
 * The ordered period list and a period-to-index map, prepared once per fixture
 * list.
 *
 * This used to map, de-duplicate and sort the whole fixture list on EVERY call,
 * and weekNumberFor() called it per chip — so drawing a 38-week strip rescanned
 * nine hundred fixtures thirty-eight times and sorted thirty-eight times. That
 * is where the calendar's 3.6 seconds came from. Keyed on the fixtures array
 * itself, which is replaced wholesale whenever the feed loads, so a changed
 * revision invalidates this for free.
 */
let periodIndexCache = { source: null, list: [], index: new Map() };

function periodIndex() {
  if (periodIndexCache.source === fixtures) return periodIndexCache;
  const list = [...new Set(fixtures.map(periodOfFixture).filter((key) => key != null))].sort(comparePeriods);
  periodIndexCache = {
    source: fixtures,
    list,
    index: new Map(list.map((period, at) => [String(period), at])),
  };
  return periodIndexCache;
}

function periodsInOrder() {
  return periodIndex().list;
}

/** The earliest period that has not finished kicking off. */
function currentPeriodKey() {
  const now = Date.now();
  const upcoming = fixtures.find((fixture) => Date.parse(fixture.startAt || "") > now);
  return periodOfFixture(upcoming || fixtures[fixtures.length - 1]) ?? periodsInOrder()[0] ?? null;
}

// Which competition the fixtures currently in memory belong to. Compared
// against the active league rather than against the last remembered value,
// because on a first run there is nothing remembered and the fixtures loaded
// before the league state arrived — that mismatch is exactly the case that
// would otherwise render a Championship league against Premier League cards.
let loadedCompetition = null;
// Fixtures for competitions the ACTIVE league does not play, fetched only for
// My Predictions so a second league on another competition can still render its
// section. Deliberately separate from `fixtures`, which stays exactly the
// active league's world so Next and Schedule are unaffected.
let extraFixtures = {};

/**
 * Loads any competition a league needs that the active one does not, into the
 * side map. One request per missing competition, once.
 */
async function loadFixturesForLeagues() {
  const wanted = new Set();
  for (const code of leagueCodes) {
    const state = leagueState?.code === code ? leagueState : leagueStates[code];
    for (const competition of state?.competitions || []) {
      if (competitionEnabled(competition)) wanted.add(competition);
    }
  }
  const have = new Set(activeCompetitions());
  const missing = [...wanted].filter((code) => !have.has(code) && !extraFixtures[`__loaded_${code}`]);
  if (!missing.length) return;
  // One flight per competition: the tab and a scorecard asking together share it.
  const flights = missing.map((code) => {
    if (!fixtureListFlights.has(code)) {
      fixtureListFlights.set(code, loadOneFixtureList(code).finally(() => fixtureListFlights.delete(code)));
    }
    return fixtureListFlights.get(code);
  });
  await Promise.allSettled(flights);
}

const fixtureListFlights = new Map();

async function loadOneFixtureList(code) {
  const data = await loadOneCompetition(code, false);
  const next = { ...extraFixtures, [`__loaded_${code}`]: true };
  for (const fixture of data.fixtures || []) next[String(fixture.id)] = fixture;
  extraFixtures = next;
}

function rememberCompetition(codes) {
  const list = (Array.isArray(codes) ? codes : [codes]).filter(competitionEnabled);
  if (!list.length) return false;
  localStorage.setItem(STORAGE.competition, JSON.stringify(list));
  return list.join("+") !== loadedCompetition;
}

// Every league-state fetch takes a ticket. Only the newest may write to
// `leagueState` — two taps in a row race, and on a phone the FIRST response can
// land last, which is how the card ended up showing one league while the pill
// said another (and, with it, one league's nickname under another's name).
/**
 * Requests for the same thing share one flight.
 *
 * Opening the League screen used to fire the season read three or four times —
 * the launch path, the tab navigation and the league switch each asked
 * independently, and every one of them paid the full server assembly. Repeats
 * now join the promise already running. Keyed by the exact request, so a
 * different league or a different week is a different flight.
 */
const stateFlights = new Map();
/** Build 46 · 32: /state paths being read as a background refresh (a saved copy on screen). */
const backgroundReads = new Set();

function fetchState(path) {
  // Build 46 · 32: fetchState(path, { background: true }) when the phone's saved
  // copy is already on screen; the read then gets 4s, not 15s. It is marked
  // by path so the request below stays one plain call.
  const background = !!(arguments.length > 1 && arguments[1]?.background);
  const running = stateFlights.get(path);
  if (running) return running;
  if (background && typeof backgroundReads !== "undefined") backgroundReads.add(path);
  const flight = api(path).finally(() => {
    if (typeof backgroundReads !== "undefined") backgroundReads.delete(path);
    // Cleared on settle, not on success: a failed read must be retryable.
    if (stateFlights.get(path) === flight) stateFlights.delete(path);
  });
  stateFlights.set(path, flight);
  return flight;
}

const seasonStatePath = (code) => `/state?code=${encodeURIComponent(code)}&uid=${encodeURIComponent(uid())}`;
// The round read now names its viewer. The worker checks that name against the
// league's current membership before it will serialize anybody's predictions,
// so an unsigned round request gets the table and no picks.
const roundStatePath = (code, period) => `/state?code=${encodeURIComponent(code)}&period=${encodeURIComponent(period)}&uid=${encodeURIComponent(uid())}`;

let leagueStateRequest = 0;

/**
 * @param roundStarted  The caller has ALREADY started the round request for
 *   this week, so this must not start a second one. Only refreshLeague() ever
 *   says so, and only when it genuinely did.
 *
 *   Inferring it from `selectedPeriod != null` was wrong: a known week does not
 *   mean anybody asked about it. Every standalone caller — publishing, an
 *   amendment, closing the picker, joining, renaming, a kick, startup — has a
 *   known week and none of them start a round read, so the inference silently
 *   stopped the visible Matchweek refreshing after the very actions that
 *   change it.
 */
async function loadLeagueState(generation = navGeneration, { roundStarted = false } = {}) {
  if (!activeLeague || !API) { leagueState = null; roundState = null; return; }
  const ticket = ++leagueStateRequest;
  const requested = activeLeague;
  const view = currentView;
  // True when a later switch or a later navigation has overtaken this request.
  // Its answer is about a league — or a screen — the viewer has already left,
  // so it may be cached but must not be painted.
  const superseded = () =>
    ticket !== leagueStateRequest || requested !== activeLeague || generation !== navGeneration || view !== currentView;
  // Build 46 · 32: what this phone last saw of the league. When it is there, it
  // is (or is about to be) on screen, so this read is a background refresh.
  const savedState = leagueStates[requested] && !leagueStates[requested].error ? leagueStates[requested] : null;
  try {
    // `uid` asks the worker for this viewer's own Trophy Cabinet alongside the
    // table; older workers simply ignore it.
    const state = await fetchState(seasonStatePath(requested), savedState ? { background: true } : undefined);
    // Cache it either way — the answer is true about the league it names, even
    // if the viewer has moved on. Only the paint is abandoned.
    saveLeagueName(state.code, state.name);
    // v1.9 §2: the server has answered for this league, whoever asked.
    confirmedLeagues.add(requested);
    leagueLoadFailed.delete(requested);
    // (typeof: the worker's tests lift this loader without the build 46 sets.)
    if (typeof leagueRefreshFailed !== "undefined") leagueRefreshFailed.delete(requested);
    cacheLeagueState(state);
    if (superseded()) return;
    leagueState = state;
    // Fresh truth for this league: its retained panels describe the old truth.
    bumpStamp(requested);
    dropRetainedPanels(requested);
    if (rememberCompetition(leagueState.competitions || leagueState.competition)) await loadFixtures();
  } catch (error) {
    // Recorded even when superseded: the read failed whoever asked for it.
    if (!/league not found/i.test(error.message)) leagueLoadFailed.add(requested);
    if (superseded()) return;
    // v1.10 C10 / build 46 · 32: offline OR a failed refresh, what this phone
    // last saw of the league stays up — never replaced by the error. A failed
    // refresh says so in one small line ("Couldn't refresh · Retry"); offline,
    // the offline bar says it.
    if (savedState && !/league not found/i.test(error.message)) {
      leagueState = savedState;
      if (!error?.offline && typeof leagueRefreshFailed !== "undefined") leagueRefreshFailed.add(requested);
      return;
    }
    // A failed SEASON read must not throw away a valid cached week. The round
    // table has its own cache and its own request; blanking it here replaced
    // content the viewer could still use with "Loading matchweek…".
    if (!cachedRoundState(requested, selectedPeriod)) roundState = null;
    if (/league not found/i.test(error.message)) {
      forgetLeagueState(requested);
      removeStoredLeague(requested);
      if (activeLeague) return loadLeagueState();
      leagueState = null;
      return;
    }
    // Nothing saved for this league: the Retry state (never a dead end).
    leagueState = { error: error.message, code: requested, loadFailed: true };
    return;
  }
  if (superseded()) return;
  if (leagueSupportsRounds(leagueState)) {
    if (selectedPeriod == null) selectedPeriod = leagueState.currentPeriod ?? currentPeriodKey();
    if (leagueTab === "matchday" && !roundStarted) {
      // Nobody else has asked about this week, so this call owns it.
      render();
      await loadRoundState(generation);
    }
  } else {
    leagueTab = "season"; // Old worker cache: fall back to the season-only UI.
  }
}

/**
 * Revalidate a league, in one request per question.
 *
 * Known week: the season and round reads start together, because they do not
 * depend on each other. Unknown week: the season read discovers it and then
 * loadLeagueState starts exactly one round read. Either way the cached content
 * already on screen stays there until real answers replace it.
 */
async function refreshLeague(generation = navGeneration) {
  const knownPeriod = selectedPeriod != null && leagueTab === "matchday";
  await Promise.all([
    // Told explicitly, because this is the only place that knows.
    loadLeagueState(generation, { roundStarted: knownPeriod }),
    knownPeriod ? loadRoundState(generation) : Promise.resolve(),
  ]);
}

// The round table races the same way, and additionally races the period picker.
let roundStateRequest = 0;

async function loadRoundState(generation = navGeneration) {
  if (!activeLeague || !API || selectedPeriod == null) { roundState = null; return; }
  const ticket = ++roundStateRequest;
  const requested = activeLeague;
  const period = selectedPeriod;
  const view = currentView;
  const superseded = () =>
    ticket !== roundStateRequest || requested !== activeLeague || String(period) !== String(selectedPeriod)
    || generation !== navGeneration || view !== currentView;

  // Show last week's answer for this week immediately; the request below
  // replaces it when it lands. Without this the screen sits on "Loading
  // Matchweek" for the whole round read.
  // Anything on screen for a different week is not this week's answer.
  const showingAnotherWeek = roundState && String(roundState.period) !== String(period);
  const cached = cachedRoundState(requested, period);
  if (cached && (!roundState || showingAnotherWeek)) {
    roundState = cached;
    if (!superseded()) render();
  } else if (showingAnotherWeek && !cached) {
    // Only blanked when there is nothing cached to show instead. A valid
    // cached week is never replaced by "Loading matchweek…".
    roundState = null;
  }

  try {
    const state = await fetchState(roundStatePath(requested, period), cached ? { background: true } : undefined);
    cacheRoundState(requested, period, state);
    if (typeof roundLoadFailed !== "undefined") {
      roundLoadFailed.delete(`${requested}:${period}`);
      roundRefreshFailed.delete(`${requested}:${period}`);
    }
    if (superseded()) return;
    roundState = state;
    bumpStamp(requested);
    dropRetainedPanels(requested);
  } catch (error) {
    if (!error?.offline && typeof roundLoadFailed !== "undefined") (cached ? roundRefreshFailed : roundLoadFailed).add(`${requested}:${period}`);
    if (superseded()) return;
    // A cached week already on screen is better than an error over the top.
    if (!cached) roundState = { error: error.message };
  }
}

// --- My Picks' own weekly table --------------------------------------------
//
// The share control needs the week's standings. NOTHING else on My Picks does,
// so the screen never waits for them: the fixture list paints, the control
// paints beside it saying it is not ready, and the table arrives when it
// arrives. One read per entry at most, and none at all when this device
// already holds the week.

/** The table My Picks holds, for its own week — never another league's. */
let picksRound = null;
/** key -> promise, so a re-entry joins the read already running. */
const picksRoundFlights = new Map();

const picksRoundKey = (code, period) => `${code}:${period}`;

/** The week My Picks is showing: the selected league's own current period. */
const picksPeriod = () => matchweekLeagueState()?.currentPeriod ?? null;

/**
 * Whether a payload may be My Picks' table.
 *
 * The same rule the reveal applies, for the same reason: two leagues can
 * contain the very same fixture, so a payload has to name THIS league and THIS
 * week before anything is drawn from it.
 */
function picksRoundUsable(state, code = activeLeague, period = picksPeriod()) {
  if (!state || state.error || !code || period == null) return null;
  if (String(state.code ?? code) !== String(code)) return null;
  if (String(state.period ?? state.matchday) !== String(period)) return null;
  return state.table?.length ? state : null;
}

/**
 * The one revalidation an entry to My Picks is allowed.
 *
 * The flight map alone was not enough. It is cleared the moment a read
 * SETTLES, so a fast first answer landing before the awaited prefetch work
 * finished left the second ensure point with nothing to join — and it started
 * a second request for the same week. fetchState could not help either: it
 * folds requests that are in the air together, not one that has already
 * landed. So the claim is recorded against the navigation generation and the
 * context, and it outlives the flight.
 *
 * A generation is one entry. A different league or week inside the same entry
 * is a different context and gets its own claim, which is what lets a league
 * switch revalidate. An attempt made before the period is known claims
 * nothing, so the later attempt still gets its chance.
 */
let picksRoundClaim = { generation: -1, key: "" };

function claimPicksRound(code, period) {
  const key = picksRoundKey(code, period);
  if (picksRoundClaim.generation === navGeneration && picksRoundClaim.key === key) return false;
  picksRoundClaim = { generation: navGeneration, key };
  return true;
}

/** A new reason to ask, inside the same entry: a crossed kick-off. */
const releasePicksRound = () => { picksRoundClaim = { generation: -1, key: "" }; };

/** A league or period change makes anything held foreign. It goes at once. */
function forgetPicksRound() {
  picksRound = null;
  picksRoundFlights.clear();
  releasePicksRound();
}

/**
 * The one round read My Picks is allowed, and only when it needs it.
 *
 * Returns the in-flight promise when there is one so a second entry joins it
 * rather than asking again, and null when nothing was asked at all. Never
 * awaited by the paint.
 */
function ensurePicksRound() {
  const code = activeLeague;
  const period = picksPeriod();
  if (!code || period == null) return null;
  // Anything this device already holds for this league and this week goes up
  // NOW, so the screen is never blank while the read below runs.
  const held = picksRoundUsable(picksRound, code, period)
    || picksRoundUsable(cachedRoundState(code, period), code, period)
    || picksRoundUsable(currentRoundReveal(), code, period);
  if (held) picksRound = held;
  // The reveal takes the cache directly too. picksRoundUsable insists on a
  // table, which the share control needs and a reveal does not.
  const cachedRound = cachedRoundState(code, period);
  if (!revealUsable(revealState) && revealUsable(cachedRound)) {
    revealState = cachedRound;
    revealLockHorizon = lockHorizonOf(cachedRound);
  }
  // ...and it is painted, not trusted. A cache captured BEFORE kick-off is a
  // complete, in-context, perfectly valid round that contains no mates'
  // predictions at all, because there were none to send. Returning early on
  // it was the bug: after kick-off the horizon is Infinity — there is no
  // future boundary left — so the foreground check never fired either, and
  // the reveal a viewer came back for would never arrive. Entry revalidates
  // once, every time, whatever is in hand.
  const key = picksRoundKey(code, period);
  // One read between them. A second entry joins the flight already running
  // rather than starting another, which is what keeps "never two round reads"
  // true now that entry always asks.
  const flying = picksRoundFlights.get(key);
  if (flying) return flying;
  // Nothing in the air — but this entry may already have had its answer.
  if (!claimPicksRound(code, period)) return null;
  if (!API) return null;
  const generation = navGeneration;
  const flight = fetchState(roundStatePath(code, period))
    .then((state) => {
      cacheRoundState(code, period, state);
      // A response for a league, a week or a screen we have since left is
      // worth caching and nothing else: it may not enable the control, draw a
      // card, or repaint anything at all.
      if (code !== activeLeague || String(period) !== String(picksPeriod())) return;
      if (generation !== navGeneration) return;
      picksRound = picksRoundUsable(state, code, period);
      // The same response the reveal needs. Adopting it here is what keeps
      // "one coalesced read" true while My Picks owns the comparison: the
      // share control and the fixture cards are served by one request.
      if (revealUsable(state)) {
        revealState = state;
        revealLockHorizon = lockHorizonOf(state);
        // The picks the viewer came back for may have arrived in this answer.
        render();
      }
      syncShareLabel();
    })
    .catch(() => {
      if (code !== activeLeague || String(period) !== String(picksPeriod())) return;
      if (generation !== navGeneration) return;
      // A cached round already on screen beats an error drawn over the top of
      // it: the revalidation failing is not a reason to lose what we had.
      if (!picksRound) syncShareLabel();
    })
    .finally(() => {
      if (picksRoundFlights.get(key) === flight) picksRoundFlights.delete(key);
    });
  picksRoundFlights.set(key, flight);
  return flight;
}

/** The round a reveal shows: always the league's current active one. */
const revealPeriod = () => leagueState?.currentPeriod ?? null;

/**
 * The ONE rule that decides whether a round payload may be drawn as this
 * league's mates reveal. Every path that could put a name or a prediction on
 * screen asks this and nothing else.
 *
 * A global holding one league's picks while the pill has already moved to
 * another is not a stale-data problem, it is a privacy one: two leagues can
 * contain the very same fixture, so "does this payload have an entry for this
 * fixture?" is not a safe question. Only "is this payload THIS league's CURRENT
 * round?" is, and it has to be asked at the moment of drawing rather than
 * trusted from whenever the payload was fetched.
 */
function revealUsable(state) {
  const period = revealPeriod();
  return !!state && !state.error && period != null
    && state.code === activeLeague
    && String(state.period) === String(period);
}

/**
 * A current-round payload for the league on screen, from wherever one is
 * already in hand — the reveal slot, My Picks' own read, the Weekly tab when
 * it happens to be showing the current round, or that round's cache.
 *
 * This is what lets an expanded fixture card reveal without the viewer ever
 * opening League at all: the round response My Picks already loaded carries
 * the field. Every candidate goes through the same context rule,
 * so a historic week or another league's round is never one of them.
 */
function currentRoundReveal() {
  const cached = activeLeague && revealPeriod() != null
    ? cachedRoundState(activeLeague, revealPeriod())
    : null;
  // picksRound is My Picks' own read. Including it is what lets a fresh
  // launch reveal a kicked-off fixture without the viewer ever opening
  // League — and it costs no extra request, because that read has happened
  // anyway for the share control.
  return [revealState, picksRound, roundState, cached].find(revealUsable) || null;
}

/**
 * Everything the reveal is holding, dropped. Called the instant the active
 * league changes, before anything can be painted under the new name.
 */
function forgetRevealState() {
  revealState = null;
  // Any in-flight read for the old league is voided by forgetPicksRound()
  // below: it clears the flight map and releases the entry's claim, and the
  // read's own league, period and generation guards refuse it on arrival.
  revealLockHorizon = Infinity;
  // My Picks' own table is this league's and this week's, so it goes too.
  forgetPicksRound();
  // The fold choice is per league and per session, and it is keyed by league,
  // so nothing needs clearing here — but the open row does, because a fixture
  // id can be shared by two leagues.
  expandedPickId = null;
}

/**
 * The new league's reveal from cache, adopted BEFORE any network wait.
 *
 * `hydrateCachedLeague()` has already restored that league's season state, so
 * its current round is known without asking anybody — which means a league this
 * device has seen before can reveal on the same tick as the pill.
 * Waiting for the season refresh to confirm a period we already had cached put
 * a loading shell in front of data that was sitting in storage the whole time.
 *
 * Nothing valid in cache simply leaves the slot empty, and the panel shows the
 * acknowledged shell instead of somebody else's league.
 */
function hydrateRevealState() {
  revealState = currentRoundReveal();
  revealLockHorizon = revealState ? lockHorizonOf(revealState) : Infinity;
}

/**
 * The single round read a league change owes the fixture-card reveal, once the
 * refreshed season state has confirmed which round is current.
 *
 * Switching league on My Picks is an entry into the new league's week, and
 * gets exactly one revalidation — after the season answer, because until then
 * the current period is only a cached guess.
 */
async function revalidateRevealAfterSwitch(code) {
  if (normaliseView(currentView) !== "picks" || code !== activeLeague) return;
  // Through the coordinator, not around it. On a linked-league startup the
  // boot path has already reached the same context; whichever arrives second
  // finds the claim taken and does nothing.
  await ensurePicksRound();
  if (normaliseView(currentView) !== "picks" || code !== activeLeague) return;
  render();
}

/**
 * The next kick-off still ahead of us, so a foreground return knows whether it
 * missed anything. Infinity means every fixture in the round has kicked off and
 * there is no boundary left to cross.
 */
function lockHorizonOf(state) {
  const upcoming = (state?.reveal || [])
    .map((entry) => Date.parse(entry.lockAt))
    .filter((ms) => Number.isFinite(ms) && ms > Date.now());
  return upcoming.length ? Math.min(...upcoming) : Infinity;
}


/**
 * A return to the app that crossed a kick-off, and nothing else.
 *
 * Coming back to a screen whose next fixture is still an hour away asks for
 * nothing — the picks it is showing cannot have changed. Crossing the horizon
 * is the single case where they can.
 */
async function refreshRevealOnForeground() {
  if (document.hidden || normaliseView(currentView) !== "picks") return;
  // A horizon belongs to the context that set it. After a league switch there
  // is nothing to have crossed until the new league's round has been read.
  if (!revealUsable(revealState)) return;
  if (Date.now() < revealLockHorizon) return;
  revealLockHorizon = Infinity;         // one crossing, one revalidation
  // A crossing is a new reason to ask, even inside the entry that already
  // asked — so the claim is released, and then taken exactly once.
  releasePicksRound();
  await ensurePicksRound();
  render();
}

async function loadKnownLeagueNames() {
  if (!API || !leagueCodes.length) return;
  const missingCodes = leagueCodes.filter((code) => !leagueNames[code] && code !== leagueState?.code);
  if (!missingCodes.length) return;
  const states = await Promise.allSettled(missingCodes.map((code) => api(`/state?code=${encodeURIComponent(code)}&uid=${encodeURIComponent(uid())}`)));
  states.forEach((result) => {
    if (result.status !== "fulfilled") return;
    saveLeagueName(result.value.code, result.value.name);
    // These responses are full season states — cache them rather than throw
    // away everything but the name.
    cacheLeagueState(result.value);
    if (result.value?.code) confirmedLeagues.add(result.value.code);
  });
}

/**
 * Caches one league's season state. Trimmed to the leagues this device is
 * actually in, so a left or deleted league cannot linger in storage.
 */
const roundCacheKey = (code, period) => `${code}:${period}`;

function cacheRoundState(code, period, state) {
  if (!code || period == null || !state || state.error) return;
  // Build 41 · 16: when this phone read it — Results' "AS IT STANDS · SAT 17:05".
  // Not enumerable, so it is never stored or compared: a round restored from
  // this phone's copy has no time until it is read again.
  try { Object.defineProperty(state, "readAt", { value: Date.now(), configurable: true }); } catch { /* frozen: no time */ }
  const next = { ...roundStates, [roundCacheKey(code, period)]: state };
  // Only weeks of leagues this device still belongs to are worth keeping.
  const kept = Object.fromEntries(
    Object.entries(next).filter(([key]) => leagueCodes.includes(key.split(":")[0])),
  );
  roundStates = kept;
  try {
    localStorage.setItem(STORAGE.roundStates, JSON.stringify(kept));
  } catch {
    // A full quota costs the instant paint, not correctness.
  }
}

function cachedRoundState(code, period) {
  return roundStates[roundCacheKey(code, period)] || null;
}

function cacheLeagueState(state) {
  if (!state?.code || state.error) return;
  leagueStates = { ...leagueStates, [state.code]: state };
  const kept = Object.fromEntries(Object.entries(leagueStates).filter(([code]) => leagueCodes.includes(code)));
  leagueStates = kept;
  try {
    localStorage.setItem(STORAGE.leagueStates, JSON.stringify(kept));
  } catch {
    // A full quota must never break switching; the in-memory cache still works.
  }
}

function forgetLeagueState(code) {
  if (!code || !(code in leagueStates)) return;
  const { [code]: _gone, ...rest } = leagueStates;
  leagueStates = rest;
  try { localStorage.setItem(STORAGE.leagueStates, JSON.stringify(rest)); } catch { /* see above */ }
}

/**
 * Renames one member everywhere this device already holds them: the live state,
 * the cached copy, and the round table if one is loaded. The server is the
 * source of truth, but it reads members through an eventually-consistent list,
 * so waiting for it is what produced a stale name on screen.
 */
function applyNickLocally(code, memberUid, nick) {
  const rename = (rows) => (rows || []).map((row) => (row.uid === memberUid ? { ...row, nick } : row));
  if (leagueState && !leagueState.error && leagueState.code === code) {
    leagueState = {
      ...leagueState,
      table: rename(leagueState.table),
      reveals: (leagueState.reveals || []).map((reveal) => ({ ...reveal, picks: rename(reveal.picks) })),
      cabinet: leagueState.cabinet && leagueState.cabinet.uid === memberUid
        ? { ...leagueState.cabinet, nick }
        : leagueState.cabinet,
    };
    cacheLeagueState(leagueState);
  }
  // Only if that round table is this league's. It usually is, but "usually" is
  // how one league's nickname ends up printed under another's.
  if (roundState && !roundState.error && roundState.code === code) {
    roundState = { ...roundState, table: rename(roundState.table), podium: rename(roundState.podium) };
  }
  const cached = leagueStates[code];
  if (cached && cached !== leagueState) {
    leagueStates = { ...leagueStates, [code]: { ...cached, table: rename(cached.table) } };
  }
}

/**
 * Warms the cache for every league the viewer is NOT currently looking at, so
 * the first tap on another pill is already a cache hit. Fire-and-forget: it
 * renders nothing and its failures are silent.
 */
async function prefetchLeagueStates() {
  if (!API) return;
  const others = leagueCodes.filter((code) => code !== activeLeague);
  if (!others.length) return;
  await Promise.allSettled(others.map(async (code) => {
    const state = await api(`/state?code=${encodeURIComponent(code)}&uid=${encodeURIComponent(uid())}`);
    cacheLeagueState(state);
    saveLeagueName(state.code, state.name);
    if (state?.code) confirmedLeagues.add(state.code);
  }));
}

function saveLeagueName(code, name) {
  if (!code || !name) return;
  leagueNames = { ...leagueNames, [code]: name };
  localStorage.setItem(STORAGE.leagueNames, JSON.stringify(leagueNames));
}

function pruneStoredLeagueNames() {
  const nextNames = Object.fromEntries(Object.entries(leagueNames).filter(([code]) => leagueCodes.includes(code)));
  if (Object.keys(nextNames).length !== Object.keys(leagueNames).length) {
    leagueNames = nextNames;
    localStorage.setItem(STORAGE.leagueNames, JSON.stringify(leagueNames));
  }
}

function removeStoredLeague(code) {
  if (!code) return;
  leagueCodes = leagueCodes.filter((leagueCode) => leagueCode !== code);
  localStorage.setItem(STORAGE.leagues, JSON.stringify(leagueCodes));
  const { [code]: _removed, ...remainingNames } = leagueNames;
  leagueNames = remainingNames;
  localStorage.setItem(STORAGE.leagueNames, JSON.stringify(leagueNames));
  if (activeLeague === code) setActiveLeague(leagueCodes[0] || "", false);
}

/**
 * Switches league. The pill activates and the table paints on the same tick as
 * the tap: the cached season state is good enough to look at, and the network
 * refresh happens behind it. Only a league we have never seen shows a loading
 * state, and only for as long as its first /state takes.
 */
function setActiveLeague(code, refresh = true) {
  const next = code || "";
  // A confirmation about the league you just left — "Now showing as Biggers in
  // this league" — must not follow you onto the next one, where it reads as
  // that league's name. Only on a real switch, so a flash set for the league
  // you are already on survives.
  if (next !== activeLeague) {
    clearFlash();
    // Matchweek and My Picks each expand one card at a time. Two leagues can
    // publish the very same fixture, so an id left open under the old league
    // would silently reopen under the new one's name.
    expandedPickId = null;
  }
  activeLeague = next;
  selectedPeriod = null;
  roundState = null;
  forgetRevealState();
  if (activeLeague) localStorage.setItem(STORAGE.activeLeague, activeLeague);
  else localStorage.removeItem(STORAGE.activeLeague);
  // Season, week and that week's table restored together, BEFORE the paint.
  // Restoring the season alone left selectedPeriod null and the round table
  // with no key to look itself up by, so a switch to a league this device knows
  // perfectly well still showed "Loading matchweek…".
  hydrateCachedLeague();
  // The same two steps as the pill route, in the same order: the cached round
  // is adopted before the paint, and the one revalidation it owes the reveal
  // waits for the season answer that confirms the current round.
  hydrateRevealState();
  render();
  if (refresh) {
    refreshLeague().then(async () => {
      render();
      await revalidateRevealAfterSwitch(next);
    });
  }
}

function saveLeague(code) {
  leagueCodes = [...new Set([...leagueCodes, code])];
  localStorage.setItem(STORAGE.leagues, JSON.stringify(leagueCodes));
  setActiveLeague(code, false);
}

function londonDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function dateLabel(value, long = false) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: long ? "long" : "short",
    day: "numeric",
    month: long ? "long" : "short",
    year: long ? "numeric" : undefined,
  }).format(new Date(`${value}T12:00:00+01:00`));
}

function matchTime(match) {
  if (match.startAt) {
    return new Intl.DateTimeFormat("en-GB", {
      weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
      timeZone: "Europe/London",
    }).format(new Date(match.startAt));
  }
  return match.time || "Time TBC";
}

function icsDate(date) {
  return date.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
}

function icsLine(value) {
  return String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function calendarHref(match) {
  if (!match.startAt) return "";
  const start = new Date(match.startAt);
  if (Number.isNaN(start.getTime())) return "";
  const end = new Date(start.getTime() + 115 * 60000);
  const title = `${match.player1} v ${match.player2}`;
  const pick = picks[match.id];
  const description = [
    match.round || `Matchweek ${match.matchday}`,
    match.venue,
    match.broadcaster ? `UK TV: ${match.broadcaster}` : "",
    pick && validScore(pick.p1) && validScore(pick.p2)
      ? `Your prediction: ${match.player1} ${pick.p1}-${pick.p2} ${match.player2}`
      : "",
    "Prem Oracle fixture",
  ].filter(Boolean).join(" · ");
  const content = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PremOracle//PremierLeague202627//EN",
    "BEGIN:VEVENT",
    `UID:${icsLine(match.id)}@premoracle`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsLine(`⚽ ${title}`)}`,
    `DESCRIPTION:${icsLine(description)}`,
    `LOCATION:${icsLine(match.venue || "")}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(content)}`;
}

// WKWebView silently drops `<a download>` on a data: URL — the click dispatches,
// nothing navigates, nothing errors. Natively we point the link at the Worker's
// text/calendar endpoint instead: Capacitor hands off-origin top-level
// navigations to the system, and iOS answers a text/calendar response with its
// own "Add to Calendar" sheet. The web build keeps the data: URL download.
/** v1.10 D: ✓ once this phone has opened the Add Event sheet for a match. */
const CALENDAR_ADDED = "prem_oracle_calendar_added";
function calendarAdded(id) {
  try { return (JSON.parse(localStorage.getItem(CALENDAR_ADDED) || "[]") || []).includes(String(id)); } catch { return false; }
}
function markCalendarAdded(id) {
  try {
    const list = (JSON.parse(localStorage.getItem(CALENDAR_ADDED) || "[]") || []).filter((x) => x !== String(id)).slice(-199);
    localStorage.setItem(CALENDAR_ADDED, JSON.stringify([...list, String(id)]));
  } catch { /* the mark is a nicety */ }
}

function calendarLink(match) {
  const pick = picks[match.id];
  if (isNativeApp() && API && match.id && match.startAt) {
    const query = pick && validScore(pick.p1) && validScore(pick.p2) ? `?pick=${pick.p1}-${pick.p2}` : "";
    return { href: `${API}/ics/${encodeURIComponent(match.id)}${query}`, download: "" };
  }
  const href = calendarHref(match);
  return href ? { href, download: calendarFileName(match) } : { href: "", download: "" };
}

function calendarFileName(match) {
  return `${match.player1}-v-${match.player2}.ics`
    .replace(/&/g, "and")
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function calendarDayDiff(fromKey, toKey) {
  const utcMidday = (key) => {
    const [year, month, day] = key.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.max(0, Math.round((utcMidday(toKey) - utcMidday(fromKey)) / 86400000));
}

function fixtureDayDiff(match, now = new Date()) {
  const start = match?.date || londonDateKey(new Date(match?.startAt || Date.now()));
  return calendarDayDiff(londonDateKey(now), start);
}

function daysToStart(now = new Date()) {
  if (now >= SEASON_START) return "The Premier League season is under way";
  const today = londonDateKey(now);
  if (today >= SEASON_START_DATE) return "Premier League starts today";
  const days = calendarDayDiff(today, SEASON_START_DATE);
  return `${countPhrase(days, days === 1 ? "day" : "days")} until Arsenal v Coventry`;
}

function playerInitial() {
  return (playerName.trim()[0] || "?").toUpperCase();
}

// A number and the word it counts must break as one unit — "38" stranded at the
// end of a line above "Matchweeks" reads as a different number entirely.
function countPhrase(count, word) {
  return `<span class="nowrap">${count} ${escapeHTML(word)}</span>`;
}

function hero() {
  // A mixed league has no season length and no single fixture total — it runs on
  // calendar windows — so it is described by its competitions rather than given
  // a count that would have to be invented.
  const rounds = seasonRounds();
  const eyebrow = rounds == null
    ? `${escapeHTML(competitionName())} 2026/27`
    : `${escapeHTML(competitionName())} 2026/27 · ${countPhrase(rounds, "Matchweeks")}`;
  const scope = rounds == null
    ? "Every fixture across your competitions."
    : `All ${countPhrase(rounds * (activeCompetition() === "ELC" ? 12 : 10), "fixtures")}.`;
  return `<section class="hero">
    <span class="eyebrow">${eyebrow}</span>
    <h1>Predict the scores.</h1>
    <p>${scope} Private leagues. Picks lock at kick-off.</p>
    <div class="countdown">⚽ <span>${daysToStart()}</span></div>
  </section>`;
}

function installNotice() {
  // Inside the Capacitor native shell there is nothing to "add to home screen".
  // (The web build also exposes window.Capacitor, so gate on isNativePlatform.)
  if (window.Capacitor?.isNativePlatform?.()) return "";
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (standalone) return "";
  return `<div class="notice install-notice"><span class="notice-icon">📱</span><div><strong>Home Screen app</strong><p>On iPhone: Safari, Share, Add to Home Screen.</p></div></div>`;
}

function fixtureNotice() {
  return `<div class="notice">
    <span class="notice-icon">ℹ️</span>
    <div><strong>Fixtures loaded</strong><p>Dates and TV slots can move.</p></div>
  </div>`;
}

function validScore(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 9;
}

function closedStatus(match) {
  return ["postponed", "abandoned", "cancelled", "live", "in progress", "completed", "complete", "finished"].includes(String(match.status).toLowerCase());
}

function matchOpen(match) {
  if (!match.player1 || !match.player2 || match.result || closedStatus(match)) return false;
  if (match.startAt) return Date.now() < Date.parse(match.startAt);
  return false;
}

function resultText(match) {
  const result = Array.isArray(match.result) ? match.result : match.result && [match.result.p1, match.result.p2];
  if (result?.length === 2) return `Final: ${result[0]}-${result[1]}`;
  if (["postponed", "cancelled", "abandoned"].includes(String(match.status).toLowerCase())) return "Void";
  if (match.status === "live") return "Result pending";
  if (match.startAt && Date.now() >= Date.parse(match.startAt)) return "Picks locked";
  return "Predictions open";
}

// --- D3: result-first settled cards -----------------------------------------
// After full time a card's job changes completely. Before kick-off it is a
// control for making a prediction; afterwards it is a record of what happened,
// and the forecast, form and venue that helped somebody decide are noise. The
// five states below are the whole vocabulary — anything not settled, not
// started and not void is still a pre-match card and keeps its controls.

// The scoring authority's list, not a second opinion: worker/src/logic.js
// isVoided(). Postponed is deliberately NOT here — the worker calls it non-void
// without a result, and D7 needs the distinction: a void fixture is TERMINAL for
// its settlement window, a postponed one LEAVES the window entirely.
const VOID_STATUSES = ["walkover", "retired", "cancelled", "abandoned"];

const isVoidFixture = (match) =>
  match?.void === true || VOID_STATUSES.includes(String(match?.status || "").toLowerCase());

const isPostponed = (match) => String(match?.status || "").toLowerCase() === "postponed";

/** The final score as [p1, p2], or null when the fixture has not settled. */
function finalScore(match) {
  const result = Array.isArray(match?.result)
    ? match.result
    : match?.result && [match.result.p1, match.result.p2];
  if (!result || result.length !== 2) return null;
  if (result[0] == null || result[1] == null) return null;
  return [Number(result[0]), Number(result[1])];
}

/**
 * The client's copy of the league scoring function.
 *
 * A port, not a reinvention: worker/src/logic.js scorePick() is the authority
 * that settles the table, and a card that disagreed with it by even a point
 * would be worse than a card showing nothing. The test suite scores every
 * pick/result pair in a 0-4 goal matrix through both and asserts they agree.
 */
function scorePickLocal(pick, actual, voided = false) {
  if (voided || !actual || actual.p1 == null || actual.p2 == null)
    return { pts: 0, exact: false, hit: false, settled: false };
  if (!pick || pick.p1 == null || pick.p2 == null)
    return { pts: 0, exact: false, hit: false, settled: true };
  if (pick.p1 === actual.p1 && pick.p2 === actual.p2)
    return { pts: 5, exact: true, hit: true, settled: true };
  const sign = (a, b) => (a > b ? 1 : a < b ? -1 : 0);
  const predictedOutcome = sign(pick.p1, pick.p2);
  const actualOutcome = sign(actual.p1, actual.p2);
  if (predictedOutcome === 0 && actualOutcome === 0)
    return { pts: 2, exact: false, hit: true, settled: true };
  if (predictedOutcome === actualOutcome && pick.p1 - pick.p2 === actual.p1 - actual.p2)
    return { pts: 2, exact: false, hit: true, settled: true };
  if (predictedOutcome === actualOutcome)
    return { pts: 1, exact: false, hit: true, settled: true };
  return { pts: 0, exact: false, hit: false, settled: true };
}

/**
 * Which of D3's five states this fixture is in for this viewer.
 *
 * Order matters: void beats a score, because an abandoned match can carry a
 * partial one and it must never be presented as a result. "Started" is read
 * from the clock rather than a status field, so a feed that goes quiet mid-match
 * says "awaiting final score" instead of inventing one.
 */
function resultState(match, pick = picks[match?.id]) {
  if (!match) return "pre-match";
  if (isVoidFixture(match) || isPostponed(match)) return "void";
  if (finalScore(match)) return pick ? "completed" : "completed-no-pick";
  if (match.startAt && Date.now() >= Date.parse(match.startAt)) return "started-unsettled";
  return "pre-match";
}

const RESULT_FIRST_STATES = ["completed", "completed-no-pick", "started-unsettled", "void"];

/** Does this fixture get the result-first treatment on a result-first surface? */
const isSettledCard = (match, pick = picks[match?.id]) =>
  RESULT_FIRST_STATES.includes(resultState(match, pick));

/**
 * The status badge: the one piece of chrome that survives full time.
 *
 * `match` is optional and used only to tell a POSTPONED fixture from a voided
 * one. They share a result state — neither scores — but they are not the same
 * news, and the Matchweek row already says which is which.
 */
function resultBadge(state, match = null) {
  if (state === "completed" || state === "completed-no-pick")
    return `<span class="result-badge" role="status">FINAL</span>`;
  if (state === "void")
    return `<span class="result-badge result-badge-void" role="status">${
      isPostponed(match) ? "POSTPONED" : "VOID"}</span>`;
  return `<span class="result-badge result-badge-pending" role="status">IN PLAY</span>`;
}

/**
 * The line under the score. Every state says what it knows and nothing more —
 * "Awaiting final score" is an honest answer and a fabricated scoreline is not.
 */
function resultPickLine(match, state, pick) {
  if (state === "completed-no-pick")
    return `<p class="result-pick result-pick-empty">No pick made · 0 points</p>`;
  if (state === "void") {
    const word = isPostponed(match) ? "Postponed" : "Void";
    return `<p class="result-pick">${pick
      ? `Your pick ${pick.p1}-${pick.p2} · ${word} — no points`
      : `${word} — no points`}</p>`;
  }
  if (state === "started-unsettled")
    return `<p class="result-pick">${pick
      ? `Your pick ${pick.p1}-${pick.p2} · Awaiting final score`
      : "No pick made · Awaiting final score"}</p>`;
  const actual = finalScore(match);
  const { pts, exact } = scorePickLocal(pick, { p1: actual[0], p2: actual[1] });
  return `<p class="result-pick">Your pick ${pick.p1}-${pick.p2} · <b>${countPhrase(pts, pts === 1 ? "point" : "points")}</b>${exact ? " · exact" : ""}</p>`;
}

/**
 * The settled card. Teams, a large final score, the pick and the points — and
 * deliberately none of the pre-match apparatus: no form, no forecast, no venue,
 * no score picker. The reveal section stays, because seeing what everybody else
 * said is the reason to open a settled card at all (D3, R3).
 */
/**
 * `social: false` suppresses the mates section entirely. My Picks is the
 * personal surface (B10): it answers "what did I predict and what did it
 * score", and the comparison belongs on Matchweek.
 */
function resultCard(match, reveal = null, { social = true } = {}) {
  const pick = picks[match.id];
  const state = resultState(match, pick);
  const actual = finalScore(match);
  const score = actual ? `${actual[0]}<span class="result-sep">–</span>${actual[1]}` : `<span class="result-sep">–</span>`;
  const label = actual
    ? `${match.player1} ${actual[0]}, ${match.player2} ${actual[1]}${state === "void" ? ", void" : ", final score"}`
    : state === "void"
      ? `${match.player1} against ${match.player2}, void, no points`
      : `${match.player1} against ${match.player2}, awaiting final score`;
  return `<article class="match-card result-card" data-match-card="${match.id}" data-result-state="${state}">
    <div class="result-head">
      <span class="tour-badge">Matchweek ${match.matchday}</span>
      ${resultBadge(state, match)}
    </div>
    <div class="result-score" role="group" aria-label="${escapeHTML(label)}">
      <div class="result-team">${teamBadge(match.player1)}<span class="player-name">${escapeHTML(match.player1)}</span></div>
      <div class="result-figure" aria-hidden="true">${score}</div>
      <div class="result-team">${teamBadge(match.player2)}<span class="player-name">${escapeHTML(match.player2)}</span></div>
    </div>
    ${resultPickLine(match, state, pick)}
    ${!social ? "" : reveal ? pickRevealSection(match, reveal) : fixtureRevealSection(match)}
  </article>`;
}

function pickStatus(match, pick, open) {
  if (!pick) return "";
  const status = open
    ? "Change it anytime before kick-off. Hidden from your league until the match starts."
    : "Locked at kick-off. Your league sees picks only after the reveal window opens.";
  return `<div class="pick-lock-card">
    <div class="pick-lock-icon" aria-hidden="true">🔒</div>
    <div class="pick-lock-main">
      <span class="pick-lock-label">Your pick is locked in</span>
      <strong>${escapeHTML(match.player1)} <b>${pick.p1}-${pick.p2}</b> ${escapeHTML(match.player2)}</strong>
      <p>${status}</p>
    </div>
  </div>`;
}

function teamInitials(name) {
  const words = String(name || "?").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.map((word) => word[0]).join("").slice(0, 3).toUpperCase();
}

// Official PL 3-letter code, falling back to derived initials for any team not
// in the map (e.g. a future opponent), so a code is always shown.
function teamCode(name) {
  return TEAM_CODES[name] || teamInitials(name);
}

function teamBadge(name) {
  const marker = TEAM_MARKERS[name] || { bg: "#ECFFF5", fg: "#38003C", border: "#B9F8D8" };
  const style = `--team-bg:${marker.bg};--team-fg:${marker.fg};--team-border:${marker.border};`;
  return `<span class="team-crest" style="${style}" aria-hidden="true">${escapeHTML(teamCode(name))}</span>`;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// Background of the .oracle-prob card; contrast is measured against this so the
// bars and percentage numbers stay readable where they actually sit.
const PROB_CARD_BG = "#fbfcfe";

function hexToRgb(hex) {
  const clean = String(hex).replace("#", "");
  const full = clean.length === 3 ? clean.replace(/./g, (ch) => ch + ch) : clean;
  const num = parseInt(full, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgbToHex({ r, g, b }) {
  return "#" + [r, g, b].map((value) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0")).join("");
}

function channelLuminance(value) {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function darken(hex, factor) {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHex({ r: r * (1 - factor), g: g * (1 - factor), b: b * (1 - factor) });
}

// Darkens a colour just enough to clear the target contrast against the card,
// so a team's own colour can be reused for text/outlines without washing out.
function readableColour(hex, minRatio, background = PROB_CARD_BG) {
  let out = hex;
  for (let i = 0; i < 12 && contrastRatio(out, background) < minRatio; i++) out = darken(out, 0.12);
  return out;
}

// Resolves how one team's likelihood segment should be painted. White/very light
// kits (Fulham, Leeds, Spurs) fall back to their border/accent colour, or keep
// the light fill with a 1px inset outline so the segment never disappears.
function teamSegmentColours(marker) {
  const bgTooLight = contrastRatio(marker.bg, PROB_CARD_BG) < 1.6;
  let fill = marker.bg;
  let accent = marker.bg;
  if (bgTooLight) {
    accent = marker.border;
    if (contrastRatio(marker.border, PROB_CARD_BG) >= 2) fill = marker.border;
  }
  const needsOutline = contrastRatio(fill, PROB_CARD_BG) < 1.6;
  const outline = readableColour(accent, 3);
  const text = readableColour(needsOutline ? outline : fill, 4.5);
  return { fill, needsOutline, outline, text };
}

// The forecast is real-data-only. There is deliberately no client-side
// probability fallback: a fixture without probabilities renders as unavailable.
function hasProbabilities(match) {
  return Array.isArray(match.probabilities) &&
    match.probabilities.length === 3 &&
    match.probabilities.every((value) => Number.isFinite(value));
}

const PROB_FALLBACK_MARKER = { bg: "#ECFFF5", fg: "#38003C", border: "#B9F8D8" };

function segmentFillStyle(segment) {
  return `background:${segment.fill}${segment.needsOutline ? `;box-shadow:inset 0 0 0 1px ${segment.outline}` : ""}`;
}

function probabilityStrip(match) {
  if (!hasProbabilities(match)) {
    return `<div class="oracle-prob oracle-prob-empty" aria-label="Oracle forecast unavailable">
      <div class="prob-title"><span>Oracle forecast</span></div>
      <div class="prob-unavailable">Forecast unavailable</div>
    </div>`;
  }
  const [home, draw, away] = match.probabilities;
  const columns = `${home}fr ${draw}fr ${away}fr`;
  const homeSeg = teamSegmentColours(TEAM_MARKERS[match.player1] || PROB_FALLBACK_MARKER);
  const awaySeg = teamSegmentColours(TEAM_MARKERS[match.player2] || PROB_FALLBACK_MARKER);
  return `<div class="oracle-prob" aria-label="Oracle forecast: ${escapeHTML(match.player1)} ${home}%, draw ${draw}%, ${escapeHTML(match.player2)} ${away}%">
    <div class="prob-title"><span>Oracle forecast</span></div>
    <div class="prob-values" style="grid-template-columns:${columns}">
      <span class="home" style="color:${homeSeg.text}">${home}%</span>
      <span class="draw">${draw}%</span>
      <span class="away" style="color:${awaySeg.text}">${away}%</span>
    </div>
    <div class="prob-rail" style="grid-template-columns:${columns}">
      <i class="home" style="${segmentFillStyle(homeSeg)}"></i>
      <i class="draw"></i>
      <i class="away" style="${segmentFillStyle(awaySeg)}"></i>
    </div>
    <div class="prob-labels"><span>${escapeHTML(teamCode(match.player1))}</span><span>Draw</span><span>${escapeHTML(teamCode(match.player2))}</span></div>
  </div>`;
}

/**
 * v1.9 §B: a forecast is shown only when the worker has a real one — Apple
 * WeatherKit, fetched a week out and on the morning of the match, delivered on
 * the fixture itself. Nothing is ever invented: no forecast, no pill.
 */
function weatherIntel(match) {
  const weather = match?.weather;
  if (!weather || !Number.isFinite(Number(weather.temp))) return null;
  if (fixtureDayDiff(match) > 7) return null;
  return { icon: weather.icon || "", temp: Math.round(Number(weather.temp)), desc: weather.desc || "Forecast" };
}

function matchIntelStrip(match) {
  const weather = weatherIntel(match);
  return `<div class="match-intel-strip">
    ${weather ? `<span class="intel-pill weather-pill" title="${escapeHTML(weather.desc)}">${escapeHTML(weather.icon)} ${weather.temp}°C <em>Forecast</em></span>` : ""}
    ${match.venue ? `<span class="intel-pill venue-pill">📍 ${escapeHTML(match.venue)}</span>` : ""}
    ${weather ? `<a class="weather-attribution" href="https://weatherkit.apple.com/legal-attribution.html" target="_blank" rel="noopener"><img src="icons/weather/Apple_Weather_blk_en_1X_090122.png" srcset="icons/weather/Apple_Weather_blk_en_2X_090122.png 2x, icons/weather/Apple_Weather_blk_en_3X_090122.png 3x" width="77" height="14" alt="Apple Weather"></a>` : ""}
  </div>`;
}

function formGuide(match) {
  return `<div class="form-guide" aria-label="Recent form guide">
    ${teamFormRow(match.player1)}
    ${teamFormRow(match.player2)}
  </div>`;
}

// A valid form string is exactly six W/D/L results (most recent last). Anything
// else is treated as missing so we show a neutral em-dash, never a placeholder.
function validForm(form) {
  return typeof form === "string" && /^[WDL]{6}$/.test(form) ? form : "";
}

function teamFormRow(team) {
  const form = validForm(teamIntel[team]?.form);
  const dots = form
    ? [...form].map((result) => `<span class="form-dot ${formClass(result)}">${escapeHTML(result)}</span>`).join("")
    : `<span class="form-dot unknown form-dot-empty" aria-label="Form unavailable">—</span>`;
  return `<div class="form-row">
    <div class="form-team"><strong>${escapeHTML(teamCode(team))}</strong></div>
    <div class="form-dots">${dots}</div>
  </div>`;
}

function formClass(result) {
  return result === "W" ? "win" : result === "D" ? "draw" : result === "L" ? "loss" : "unknown";
}

function scorePicker(match, open) {
  if (!open) return "";
  const pick = picks[match.id];
  const p1 = pick?.p1 ?? 0;
  const p2 = pick?.p2 ?? 0;
  const saving = busyMatch === match.id;
  return `<div class="score-window" data-score-window="${match.id}">
    <div class="score-picker" aria-label="Choose score for ${escapeHTML(match.player1)} against ${escapeHTML(match.player2)}">
      <div class="score-step">
        <button type="button" data-score-step="p1,-1" aria-label="Decrease ${escapeHTML(match.player1)} score" ${saving ? "disabled" : ""}>−</button>
        <span class="score-value" data-score-value="p1">${p1}</span>
        <button type="button" data-score-step="p1,1" aria-label="Increase ${escapeHTML(match.player1)} score" ${saving ? "disabled" : ""}>＋</button>
      </div>
      <span class="score-dash">–</span>
      <div class="score-step">
        <button type="button" data-score-step="p2,-1" aria-label="Decrease ${escapeHTML(match.player2)} score" ${saving ? "disabled" : ""}>−</button>
        <span class="score-value" data-score-value="p2">${p2}</span>
        <button type="button" data-score-step="p2,1" aria-label="Increase ${escapeHTML(match.player2)} score" ${saving ? "disabled" : ""}>＋</button>
      </div>
    </div>
    <button class="lock-pick-button" type="button" data-lock-score ${saving ? "disabled" : ""}>${saving ? "Saving..." : pick ? "Update pick" : "Lock it in"}</button>
    ${pick ? "" : `<div class="pick-edit-hint">Hidden from your mates until kick-off, then everyone reveals at once.</div>`}
  </div>`;
}

function matchCard(match, { resultFirst = false, reveal = null, social = true } = {}) {
  if (resultFirst && isSettledCard(match)) return resultCard(match, reveal, { social });
  const pick = picks[match.id];
  const open = matchOpen(match);
  const calendar = calendarLink(match);
  return `<article class="match-card" data-match-card="${match.id}">
    ${calendar.href ? `<a class="fixture-calendar${calendarAdded(match.id) ? " is-added" : ""}" href="${calendar.href}"${calendar.download ? ` download="${calendar.download}"` : ""} data-calendar-add="${escapeHTML(String(match.id))}" aria-label="${calendarAdded(match.id) ? "Added to your calendar. Add again" : `Add ${escapeHTML(match.player1)} v ${escapeHTML(match.player2)} to calendar`}">${calendarAdded(match.id) ? "✓" : "＋"}</a>` : ""}
    <div class="match-meta">
      <span class="tour-badge">Matchweek ${match.matchday}</span>
      <span>${matchTime(match)}${match.broadcaster ? ` · ${escapeHTML(match.broadcaster)}` : ""}</span>
    </div>
    ${matchIntelStrip(match)}
    <div class="players football-teams">
      <div class="player-row">${teamBadge(match.player1)}<span class="player-name">${escapeHTML(match.player1)}</span><em>Home</em></div>
      <div class="versus">VS</div>
      <div class="player-row">${teamBadge(match.player2)}<span class="player-name">${escapeHTML(match.player2)}</span><em>Away</em></div>
    </div>
    ${formGuide(match)}
    <div class="pick-zone">
      <div class="pick-label">${resultText(match)}</div>
      ${pick ? pickStatus(match, pick, open) : ""}
      ${scorePicker(match, open)}
    </div>
    ${probabilityStrip(match)}
    ${!social ? "" : reveal ? pickRevealSection(match, reveal) : fixtureRevealSection(match)}
  </article>`;
}

/**
 * The card's own reveal — surface two of Phase 1.
 *
 * Drawn from the matrix already in memory, so expanding a card costs nothing:
 * no request, per-fixture or otherwise. A fixture outside the league's current
 * round has no entry and gets no section at all, rather than an empty one.
 */
function fixtureRevealSection(match) {
  const state = currentRoundReveal();
  if (!state) return "";
  const entry = (state.reveal || []).find((row) => String(row.id) === String(match.id));
  const inRound = entry || (state.table && (slateForPeriod(state.period)?.fixtureIds || [])
    .some((id) => String(id) === String(match.id)));
  if (!inRound) return "";
  const card = { id: String(match.id), ...matesFixtureView(match, entry, state.table, uid()) };
  if (card.state === "locked") {
    return `<section class="fixture-reveal">
      <p class="mates-state">Mates' picks reveal at kick-off · ${card.lockedIn} of ${card.eligible} locked in</p>
    </section>`;
  }
  return `<section class="fixture-reveal">
    <p class="mates-state">${MATES_STATE_LINE[card.state]}</p>
    ${matesCardBody(card, !!picks[match.id])}
  </section>`;
}

/* --- My Picks: mates on a SETTLED card, in its own league and week ---------
 *
 * The card on My Picks used to borrow fixtureRevealSection(), which answers one
 * question only: "what is the ACTIVE league showing for its CURRENT round?"
 * That is right for the Schedule, where there is one league on screen and one
 * week in view. On My Picks it is wrong twice over.
 *
 * A settled card from a finished week is not the current round, so the lookup
 * returned nothing and the section rendered as the empty string — no row, no
 * chevron, nothing in the document to tap. The card was not refusing; there was
 * never a control there. That is the Arsenal v Coventry report exactly, and
 * why Hull v Manchester United worked: it was the current week.
 *
 * And a card drawn under "Bury Legends" while the pill sits on another league
 * would have shown the OTHER league's members, because the active league — not
 * the section the card is in — decided the answer. One pick genuinely counts in
 * two leagues; whose mates it shows must come from the section, never from a
 * global.
 *
 * So the card carries its own context, and everything below is keyed on the
 * pair (league code, period) the section was drawn for.
 */

/**
 * The identity of one disclosure: this league, this week, this fixture.
 *
 * Every part is percent-encoded and joined with a separator the encoding itself
 * escapes, so the mapping is injective — two different triples cannot produce
 * the same key, whatever a fixture id happens to contain. The alphabet that
 * comes out is A-Z a-z 0-9 - _ . % | and nothing else: no whitespace, no
 * quotes, no ampersands, no control characters. That matters because the key
 * is written into an HTML attribute and read back through `dataset`, and it has
 * to survive that round trip byte for byte.
 *
 * encodeURIComponent leaves !'()*~ alone; ' would become an entity on the way
 * out and a character again on the way back, which round-trips but obscures the
 * guarantee, so they are escaped here too.
 */
const PICK_REVEAL_UNESCAPED = /[!()*~\x27]/g;      // \x27 is the apostrophe
const pickRevealPart = (value) => encodeURIComponent(String(value))
  .replace(PICK_REVEAL_UNESCAPED, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const pickRevealKey = (code, period, fixtureId) =>
  [code, period, fixtureId].map(pickRevealPart).join("|");
/**
 * The body's id. HTML5 allows any character but whitespace in an id, and the
 * key has none — so this is the key with a prefix, not a mangling of it. A
 * mangling would collapse distinct keys onto one id and cross two cards'
 * aria-controls. Looked up with getElementById, never a CSS selector, so the
 * characters that would need selector escaping never reach one.
 */
const pickRevealDomId = (key) => `pr-${key}`;

/**
 * A payload that genuinely belongs to THIS league and THIS week.
 *
 * The same context rule revealUsable() applies, but bound to the card's own pair
 * instead of the active league's current round — and `activeLeague` is
 * deliberately not consulted, because two leagues can contain the very same
 * fixture and "does this payload have an entry for this fixture?" is not a safe
 * question to ask of the wrong league's payload.
 */
function revealStateFor(code, period) {
  if (!code || period == null) return null;
  const usable = (state) => !!state && !state.error
    && state.code === code && String(state.period) === String(period);
  return [revealState, roundState, cachedRoundState(code, period)].find(usable) || null;
}

/**
 * The view-model for one settled card's disclosure, or null when this device
 * holds nothing authoritative for that league and week yet.
 *
 * A fixture the league did not publish that week has no entry, and
 * matesFixtureView turns that into "unavailable" rather than into another
 * league's rows.
 */
function pickRevealCard(match, code, period) {
  const state = revealStateFor(code, period);
  if (!state) return null;
  const entry = (state.reveal || []).find((row) => String(row.id) === String(match.id));
  return { id: String(match.id), ...matesFixtureView(match, entry, state.table, uid()) };
}

/** How many MATES the row can promise — the viewer is not one of their own. */
const pickRevealCount = (card) =>
  (card && card.state !== "locked" && card.state !== "unavailable" ? card.others || 0 : null);

/**
 * The disclosure row. Always rendered for a card inside a league section, even
 * when this device holds no data for that week — the control is how the viewer
 * asks for it, and hiding it is how the tap became silent in the first place.
 */
function pickRevealSection(match, reveal) {
  const code = reveal?.code || null;
  const period = reveal?.period;
  // "Your other predictions" is not a league. There are no mates to disclose,
  // and offering a control that could only ever say so would be noise.
  if (!code || period == null) return "";
  const key = pickRevealKey(code, period, match.id);
  const open = expandedPickReveal === key;
  const card = pickRevealCard(match, code, period);
  const count = pickRevealCount(card);
  const domId = pickRevealDomId(key);
  return `<section class="fixture-reveal pick-reveal">
    <button type="button" class="pick-reveal-toggle" data-pick-reveal="${escapeHTML(key)}"
      data-reveal-code="${escapeHTML(code)}" data-reveal-period="${escapeHTML(String(period))}"
      data-reveal-fixture="${escapeHTML(String(match.id))}"
      aria-expanded="${open ? "true" : "false"}" aria-controls="${domId}">
      <span class="pick-reveal-label">Mates' picks<span data-pick-reveal-count>${
        count == null ? "" : ` · ${count}`}</span></span>
      <span class="pick-reveal-chevron" aria-hidden="true">⌄</span>
    </button>
    <div class="pick-reveal-body" id="${domId}"${open ? ` data-built="1"` : " hidden"}>${
      open ? pickRevealBody(match, card) : ""}</div>
  </section>`;
}

/**
 * What is under the row. A card this device cannot speak for says so in words;
 * it never shows nothing, and it never shows somebody else's week.
 */
function pickRevealBody(match, card) {
  if (!card) return `<p class="mates-empty">${MATES_UNAVAILABLE}</p>`;
  return `<p class="mates-state">${MATES_STATE_LINE[card.state]}</p>
    ${matesCardBody(card, !!picks[match.id])}`;
}

/**
 * One league-week's round, from cache or from the server, without disturbing
 * whatever the Weekly tab is currently showing.
 *
 * loadRoundState() is the wrong tool here: it writes the module-level
 * roundState and re-renders, which would move the screen under a viewer who
 * only tapped a card. This reads, caches and returns.
 */
async function ensureRoundState(code, period) {
  if (!code || period == null) return null;
  const cached = cachedRoundState(code, period);
  if (cached) return cached;
  if (!API) return null;
  try {
    const state = await fetchState(roundStatePath(code, period));
    cacheRoundState(code, period, state);
    return state?.error ? null : state;
  } catch {
    // The caller shows the honest unavailable line rather than an error over
    // the card, and the row stays tappable so a retry costs one tap.
    return null;
  }
}

/**
 * Open or close one disclosure, against the live DOM.
 *
 * A re-render would rebuild My Picks and lose the viewer's place on a screen
 * that is mostly scrolling, so this edits the two elements it owns and nothing
 * else. Bodies are built once and kept: closing hides, it does not discard.
 */
async function togglePickReveal(button) {
  const key = button.dataset.pickReveal;
  const wanted = expandedPickReveal === key ? null : key;

  // One at a time: everything else closes, including a card in another section.
  for (const other of document.querySelectorAll("[data-pick-reveal]")) {
    if (other === button) continue;
    other.setAttribute("aria-expanded", "false");
    const body = document.getElementById(other.getAttribute("aria-controls"));
    if (body) body.hidden = true;
  }

  expandedPickReveal = wanted;
  button.setAttribute("aria-expanded", wanted ? "true" : "false");
  const body = document.getElementById(button.getAttribute("aria-controls"));
  if (!body) return;
  if (!wanted) { body.hidden = true; return; }
  body.hidden = false;
  if (body.dataset.built === "1") return;

  const code = button.dataset.revealCode;
  const period = button.dataset.revealPeriod;
  const match = fixtureById(button.dataset.revealFixture);
  if (!match) {
    body.innerHTML = `<p class="mates-empty">${MATES_UNAVAILABLE}</p>`;
    return;
  }
  let card = pickRevealCard(match, code, period);
  if (!card) {
    body.innerHTML = `<p class="mates-empty">Loading mates' picks…</p>`;
    await ensureRoundState(code, period);
    // The viewer may have closed or moved on while that was in flight.
    if (expandedPickReveal !== key) return;
    card = pickRevealCard(match, code, period);
  }
  body.innerHTML = pickRevealBody(match, card);
  // Only a card we actually have is "built". An unavailable one stays
  // unbuilt so the next tap tries again instead of caching a dead end.
  if (card) body.dataset.built = "1";
  const count = pickRevealCount(card);
  const slot = button.querySelector("[data-pick-reveal-count]");
  if (slot) slot.textContent = count == null ? "" : ` · ${count}`;
}

/**
 * The Schedule's grouping — keyed on the SAME period abstraction as everything
 * else, so a mixed league sees its own Tuesday-to-Monday windows rather than a
 * matchweek number that means nothing to it.
 *
 * The current period opens; every future period is collapsed but expandable.
 * None of them is hidden.
 */
/** One pass over the list, rather than a scan per period. */
function byPeriod(list) {
  const groups = new Map();
  for (const fixture of list) {
    const period = periodOfFixture(fixture);
    if (period == null) continue;
    const key = String(period);
    if (!groups.has(key)) groups.set(key, { period, matches: [] });
    groups.get(key).matches.push(fixture);
  }
  return [...groups.values()].sort((a, b) => comparePeriods(a.period, b.period));
}





/**
 * One fixture, as little as will do: when it kicks off and who is playing.
 *
 * The prediction card underneath is real work — a forecast bar, form guides,
 * score steppers — and building it for every fixture on the board is what made
 * the tab unusable. It is built when somebody asks for that fixture, and only
 * for that fixture.
 */
/**
 * The five states a Matchweek row can be in, and the ONE line each of them is
 * allowed to say. They come from the fixture and the server's own result — the
 * client never decides that something has finished, and never scores a game
 * that has not settled (B6, B9).
 */
function matchweekRowState(fixture) {
  if (isPostponed(fixture)) return "postponed";
  if (isVoidFixture(fixture)) return "void";
  if (finalScore(fixture)) return "settled";
  const kickoff = Date.parse(fixture?.startAt || "");
  if (Number.isFinite(kickoff) && Date.now() >= kickoff) return "in-progress";
  // LOCKED is the window between the lock boundary and kick-off. It uses the
  // same boundary the reveal gate uses (lockAt, falling back to kick-off), so
  // a row cannot call itself open while mates are already being revealed.
  const lock = clientLockMs(fixture);
  if (Number.isFinite(lock) && Date.now() >= lock) return "locked";
  return matchOpen(fixture) ? "open" : "locked";
}

const MATCHWEEK_ROW_LINE = {
  open: "Open · edit until kick-off",
  locked: "Locked · mates revealed at kick-off",
  // Never a provisional score of our own: the round is running, and only the
  // server may award points, once it settles.
  "in-progress": "In progress · points pending settlement",
  settled: "Final",
  void: "Void — no points",
  postponed: "Postponed — no points",
};



/** "Sat 21 Aug, 15:00" — enough to place a fixture, nothing more. */
function shortKickoff(startAt) {
  const date = new Date(startAt);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-GB", {
    weekday: "short", day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit", timeZone: "Europe/London",
  }).replace(",", "");
}




function nextMatchday() {
  const now = Date.now();
  const upcoming = fixtures.find((fixture) => Date.parse(fixture.startAt || "") > now);
  return upcoming?.matchday || fixtures[0]?.matchday || 1;
}

// --- Custom Mix ------------------------------------------------------------
// From the member's side Custom Mix is meant to be invisible: the Next tab
// simply shows fewer cards. Everything here is a read of the league state the
// app already holds, so a league that isn't running Custom Mix is untouched.

function isLeagueHost() {
  return !!leagueState && !leagueState.error && leagueState.owner === uid();
}

function customMixActive() {
  return !!leagueState && !leagueState.error && leagueState.customMix === true;
}

/** True when the league publishes itself and needs no host step at all. */
function setAndForgetActive() {
  return !!leagueState && !leagueState.error &&
    (leagueState.setAndForget === true || (leagueState.weeklyRule && leagueState.weeklyRule.method !== "manual"));
}

// The PUBLISHED slate governing a period, or null while the league is still
// waiting on one. The worker never reports a draft here.
function slateForPeriod(period) {
  const slate = leagueState?.currentSlate;
  return slate && String(slate.period ?? slate.matchweek) === String(period) ? slate : null;
}

function hostNickname() {
  return (leagueState?.table || []).find((row) => row.uid === leagueState?.owner)?.nick || "your host";
}

// True while a league is waiting on a published slate for this period. Under
// v1.5 that is every league, not just the ones running Custom Mix.
function awaitingSlate(period) {
  if (!leagueState || leagueState.error) return false;
  return String(leagueState.currentPeriod) === String(period) && !slateForPeriod(period);
}

/**
 * "Sat 16 Aug at 12:30" — the concrete moment a line-up stops being editable.
 *
 * Assembled from the formatter's parts, never from its joined string: the
 * en-GB joiner between date and time differs by engine (", " in Node's ICU,
 * " at " in WebKit's), and splicing our own joiner into WebKit's printed
 * "Sat 28 Nov at at 15:00" on the League card.
 */
function lockTimeLabel(slate) {
  const at = slate?.lockAt ? Date.parse(slate.lockAt) : NaN;
  if (!Number.isFinite(at)) return "";
  const part = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    weekday: "short", day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/London",
  }).formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
  return `${part.weekday} ${part.day} ${part.month} at ${part.hour}:${part.minute}`;
}

/**
 * What the league is told about the deadline. Before the first kickoff the
 * line-up can still be amended, so both host and members see when that stops.
 */
/**
 * Whether a published slate is locked, in effect: the server's flag, or a lock
 * moment that has already passed — a slate fetched before its lock time keeps
 * `locked: false` until it is refetched, and must not keep offering edits.
 * The one answer for the lock copy and both Edit line-up controls.
 */
function slateLocked(slate) {
  if (!slate) return false;
  if (slate.locked) return true;
  const at = slate.lockAt ? Date.parse(slate.lockAt) : NaN;
  return Number.isFinite(at) && at <= Date.now();
}

function lockLine(slate, { period = null, status = null } = {}) {
  if (!slate) return "";
  // v1.8.1: the League card passes its period, and the line then carries the
  // week it is about ("Week 13 · locks Sat 28 Nov at 15:00") — the number the
  // retired "Season 2026/27 · next up" card used to hold. Other callers are
  // unchanged.
  if (period != null) return cardLockLine(slate, period, status);
  if (slateLocked(slate)) return `<p class="lock-line is-locked">Line-up locked — the first fixture has kicked off.</p>`;
  const when = lockTimeLabel(slate);
  return when ? `<p class="lock-line">Locks ${escapeHTML(when)}</p>` : "";
}

/**
 * The week a League-card lock line is about, or "" when it cannot be named
 * honestly: no number yet for a windowed week, or a slate that belongs to a
 * different period from the league's current one. Never a guess.
 */
function lockWeekPrefix(slate, period) {
  const own = slate?.period ?? slate?.matchweek;
  if (own != null && String(own) !== String(period)) return "";
  // The one week-naming path, minus its date-range fallback: a window with no
  // week number yet is not a week this line can name.
  if (isWindowKey(period) && weekNumberFor(period) == null) return "";
  return periodLabel(period);
}

/**
 * v1.8.1 (35): the one word a week's status adds, now that the week status
 * card is gone — "final" once every fixture is settled or void, or the
 * worker's own "N fixtures pending" while postponements alone hold it open.
 * Anything else (in progress, not started, no fixtures) adds nothing.
 */
function weekStatusWord({ complete = false, status = null } = {}) {
  if (complete || status === "complete") return "final";
  return /^\d+ fixtures? pending$/.test(String(status || "")) ? String(status) : "";
}

function cardLockLine(slate, period, status = null) {
  const week = lockWeekPrefix(slate, period);
  // A lock moment already behind us is not an upcoming lock, whatever the
  // flag on a slate fetched before it passed says.
  if (slateLocked(slate)) {
    // The status the retired week card carried, folded into this line.
    const word = weekStatusWord({ status });
    if (word === "final") return `<p class="lock-line is-locked">${week ? `${escapeHTML(week)} · final` : "Final"}</p>`;
    if (word) return `<p class="lock-line is-locked">${week ? `${escapeHTML(week)} · line-up locked` : "Line-up locked"} · <span class="nowrap">${escapeHTML(word)}</span></p>`;
    return `<p class="lock-line is-locked">${week ? `${escapeHTML(week)} · line-up locked` : "Line-up locked"} — the first fixture has kicked off.</p>`;
  }
  const when = lockTimeLabel(slate);
  if (!when) return "";
  return `<p class="lock-line">${week ? `${escapeHTML(week)} · locks` : "Locks"} ${escapeHTML(when)}</p>`;
}

function slateNotice(period) {
  const published = slateForPeriod(period);
  // Published and still amendable: the host can change the line-up, and both
  // sides are told when that stops.
  if (published) {
    const canEdit = isLeagueHost() && !slateLocked(published);
    return `<div class="slate-notice slate-notice-published">
      ${lockLine(published)}
      ${canEdit ? `<button class="secondary wide" type="button" data-open-picker="${escapeHTML(period)}" data-amend="1">Edit line-up</button>` : ""}
    </div>`;
  }
  if (!awaitingSlate(period)) return "";
  if (isLeagueHost() && !setAndForgetActive()) {
    // The copy splits on what the league runs on: a single-competition league
    // has a real matchweek number to name, a windowed one does not.
    const headline = isWindowKey(period)
      ? `Set this week's fixtures for ${escapeHTML(leagueState.name)}`
      : `Matchweek ${escapeHTML(period)} is open — set your fixtures`;
    const draft = leagueState?.currentDraft;
    return `<div class="slate-notice slate-notice-host">
      <p>${headline}</p>
      ${draft ? `<p class="slate-draft-note">You have a draft of ${countPhrase(draft.count, draft.count === 1 ? "fixture" : "fixtures")} saved.</p>` : ""}
      ${adminPickButtonD(leagueState, period)}
    </div>`;
  }
  if (setAndForgetActive()) {
    return `<div class="slate-notice"><p>This week's fixtures publish automatically — nothing for anyone to do.</p></div>`;
  }
  return `<div class="slate-notice"><p>Waiting for ${escapeHTML(hostNickname())} to set this week's fixtures</p></div>`;
}

function slateSummary(slate) {
  if (!slate || slate.mode !== "custom") return "";
  return `<p class="slate-summary">${escapeHTML(competitionName())} · ${countPhrase(slate.count, slate.count === 1 ? "fixture" : "fixtures")} this week</p>`;
}

// --- The launch decision tree ----------------------------------------------
// v1.5 §9(7). A blank Next tab is a design gap, not a state, so on every launch
// the app asks four questions in order and always lands somewhere with content.

/** The fixtures this viewer owes a pick on, in the active league's current period. */
function picksDue() {
  const period = leagueState?.currentPeriod ?? currentPeriodKey();
  const slate = slateForPeriod(period);
  if (!slate) return [];
  const chosen = new Set(slate.fixtureIds.map(String));
  return fixtures.filter((fixture) => chosen.has(String(fixture.id)) && matchOpen(fixture));
}

/**
 * Which branch the launch lands on:
 *   picks      (a) something to pick right now  -> Next
 *   awaiting   (b) a league, but no published slate yet -> Schedule
 *   onboarding (c) no league at all -> Next, with the two CTAs
 *   preseason  (d) nothing is pickable yet -> Next, with proof of life
 */
function launchBranch() {
  if (!leagueCodes.length) return "onboarding";
  if (picksDue().length) return "picks";
  const period = leagueState?.currentPeriod ?? currentPeriodKey();
  if (slateForPeriod(period)) return "picks";           // published, all picked already
  // Pre-season is "nothing is pickable yet", which is a question about the
  // fixture pool rather than about the calendar: a league whose current period
  // has no fixtures at all has nothing to await, only fixtures to show.
  const poolThisPeriod = period == null
    ? []
    : fixtures.filter((fixture) => periodOfFixture(fixture) === String(period));
  if (!fixtures.length || !poolThisPeriod.length) return "preseason";
  return "awaiting";
}

// True once the viewer has chosen a tab themselves. The launch tree is only
// ever allowed to move them before that.
let launchRouted = false;
// True once an alert or a link has chosen the screen. The recovery moment is
// never put over a screen somebody was sent to; it waits for the next stop.
let externallyRouted = false;
// 1.12.2 · B1: when a notification or link last routed the app (a resume never overrides it).
let externalRouteAt = 0;

/**
 * Sets the opening tab from the branch.
 *
 * Called again as league state and fixtures arrive, because on a cold install
 * the first evaluation has neither and can only answer "preseason". Re-running
 * it is what stops a first run landing somewhere the second run wouldn't — and
 * it stops the moment the viewer taps a tab of their own.
 */
function applyLaunchBranch() {
  if (launchRouted) return;
  currentView = openingView();
}

/**
 * v1.10 C6 — the opening screen on a cold launch: My Picks if ANY open period
 * in ANY league has games this player has not picked; otherwise League. A
 * push tap or a link always goes to its own screen instead (they set
 * launchRouted, and nothing here moves a viewer who has already moved).
 */
function openingView() {
  if (!leagueCodes.length) return "league";
  return leagueCodes.some((code) => unpickedFor(code).length > 0) ? "picks" : "league";
}

/**
 * The first answer is made from what this phone remembers. Once every league's
 * state and every competition's fixtures have arrived the question is asked
 * again — still only if nobody (viewer, alert or link) has chosen a screen.
 */
async function settleOpeningView() {
  if (launchRouted) return;
  await Promise.allSettled([prefetchLeagueStates()]);
  await Promise.allSettled([loadFixturesForLeagues()]);
  if (launchRouted) return;
  const view = openingView();
  if (view !== normaliseView(currentView)) await navigateToView(view);
  else render();
}

function onboardingState() {
  return `<div class="section-head"><div><span class="eyebrow">Welcome to Prem Oracle</span><h2>Predict the week with your mates</h2></div></div>
    <div class="launch-card">
      <p>A private weekly score-prediction game you play with mates. Join by invite or start a league — each week the host picks the fixtures, your predictions lock at kick-off, and the league table settles once the results are in.</p>
      <button class="primary wide" type="button" data-view="league" data-launch-create>Create a league</button>
      <button class="secondary wide" type="button" data-view="league">Join a league</button>
    </div>`;
}

/**
 * Nothing is pickable yet — said in the league's own terms, with no fixtures.
 *
 * This used to be "proof of life": up to eight real fixtures pulled from the
 * competition calendar, with badges and kick-off times. That is the exact
 * substitution the Matchweek work removed everywhere else — My Picks shows
 * the selected league's published slate or it shows nothing, and a screen
 * offering eight games nobody has been asked to predict reads as a week that
 * is already under way. It is one card and zero fixture rows.
 */
function preseasonState(state = matchweekLeagueState()) {
  const league = matchweekLeagueName(state);
  return `<div class="section-head">
      <div><span class="eyebrow">${escapeHTML(league)}</span><h2>My Picks</h2>
      <p class="pick-summary" data-pick-summary>Nothing to predict yet</p></div>
    </div>
    <div class="launch-card"><strong>The season hasn’t started for this league.</strong>
      <p>Picks open when your league’s weekly slate is published.</p></div>`;
}

/**
 * Next: purely "your picks due this week". Not today's card, not the whole
 * matchweek — the fixtures this viewer's league published and this viewer still
 * owes a scoreline on.
 */

/**
 * D1 — every fixture the viewer's leagues have actually asked for.
 *
 * The union of every league's published line-up, deduplicated: a fixture two
 * leagues both picked is one fixture here, not two. lineupFixtureIds is already
 * the union of that league's published slates, so this costs no request and no
 * read — it is a Set built over state the app is holding anyway.
 */
function leagueSlateFixtureIds(contexts = leaguePickContexts()) {
  const ids = new Set();
  for (const league of contexts) for (const id of league.lineup) ids.add(String(id));
  return ids;
}



// --- Matchweek (v1.7 Slice A · M1, M2, M4, M8) -----------------------------
//
// Schedule was a season browser that could be scoped to your leagues. Matchweek
// is the opposite: the selected league's CURRENT published slate, and nothing
// else. There is no widening control and no fallback, because the fallback was
// the defect — twenty-two competition fixtures standing in for the six a host
// actually chose, which is what made the screen feel like a calendar instead of
// this week's game.
//
// The route id, the storage keys and the deep links stay `schedule`. A rename
// the user can see is not a reason to invalidate an installed client's state.

/**
 * The state for the league the pill is on — and only that league.
 *
 * `leagueState` is a global that a slower request can still be holding for a
 * league the viewer has already left, so it is never trusted on its own: the
 * code has to match the selection before anything drawn from it reaches the
 * screen. hydrateCachedLeague() already nulls it on a switch; this is the
 * second, independent check, because "the wrong league's fixtures" is the one
 * failure this screen must not have.
 */
function matchweekLeagueState() {
  if (!activeLeague) return null;
  const live = leagueState && !leagueState.error && leagueState.code === activeLeague
    ? leagueState : null;
  const cached = leagueStates[activeLeague];
  const state = live || (cached && !cached.error ? cached : null);
  return state && state.code === activeLeague ? state : null;
}

/** The name to show while a league is still loading, from what we already hold. */
const matchweekLeagueName = (state = null) =>
  state?.name || leagueNames[activeLeague] || "";

/**
 * The published slate as ORDERED SLOTS — one per unique id, in host order.
 *
 * Every published id gets a slot whether or not this device can resolve the
 * fixture behind it. Skipping the unresolvable ones was wrong: it made the
 * screen show five rows under a heading that said six, and the viewer has no
 * way to tell a fixture that was never selected from one that failed to load.
 * A slot that cannot resolve says so, in the position the host put it.
 *
 * Nothing is ever substituted from the competition calendar — the slot is the
 * host's id or it is an admission.
 */
function matchweekSlots(plan) {
  if (!plan) return [];
  return plan.ids.map((id) => ({ id, fixture: fixtureById(id) }));
}

/**
 * A published fixture this device cannot resolve, in the position the host gave
 * it. Deliberately inert: no expander, no score controls, nothing that could
 * take a prediction for a fixture we cannot even name. It is text, so a screen
 * reader reads it as text rather than announcing an empty control.
 *
 * When the fixture data arrives the next paint puts the real row in this exact
 * slot — the order comes from the slate, so nothing around it moves.
 */
const matchweekUnavailable = (id) =>
  `<div class="fixture-row fixture-row-unavailable" data-matchweek-unavailable="${escapeHTML(String(id))}">
      <strong>Fixture temporarily unavailable.</strong>
      <span>Pull to refresh.</span>
    </div>`;

/**
 * The selected league's current published slate, keyed by league AND period.
 *
 * A slate for a different period is a different question, so it is refused
 * rather than shown under this week's heading — the worker only reports a
 * published slate here, never a draft.
 */
function matchweekSlate(state = matchweekLeagueState()) {
  if (!state) return null;
  const period = state.currentPeriod;
  const slate = state.currentSlate;
  if (period == null || !slate) return null;
  if (String(slate.period ?? slate.matchweek) !== String(period)) return null;

  // NORMALISED: unique ids, in the order the host published them. This list is
  // the published selection for every purpose on this screen — what is drawn,
  // and what is counted. A duplicate is a slate defect, not a seventh game, so
  // it collapses here rather than inflating the number on the header.
  const ids = [];
  const seen = new Set();
  for (const raw of slate.fixtureIds || []) {
    const id = String(raw);
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  if (!ids.length) return null;

  // The ids ARE the selection. `count` is the worker's own tally of the same
  // list, so a disagreement means one of them is wrong — and the ids are the
  // thing we can actually draw, so they win. Advertising the other number
  // would put a count on screen that no arrangement of rows could satisfy.
  const declared = Number(slate.count);
  const mismatch = Number.isFinite(declared) && declared !== ids.length
    ? { code: state.code, period: String(period), declared, normalised: ids.length }
    : null;
  if (mismatch) noteMatchweekCountMismatch(mismatch);
  return { code: state.code, period, slate, ids, count: ids.length, declared, mismatch };
}

/**
 * A slate whose declared count disagrees with the ids it carries is a data
 * fault worth seeing, but not worth interrupting anybody over: the screen stays
 * truthful either way. Recorded once per league and week, and carried out in
 * the diagnostics the profile dialog already copies.
 */
let matchweekCountMismatches = new Map();
function noteMatchweekCountMismatch(mismatch) {
  const key = `${mismatch.code}|${mismatch.period}`;
  if (matchweekCountMismatches.has(key)) return;
  matchweekCountMismatches.set(key, mismatch);
  // Bounded: this is a diagnostic, not a log.
  if (matchweekCountMismatches.size > 20) {
    matchweekCountMismatches.delete(matchweekCountMismatches.keys().next().value);
  }
}

const matchweekMismatchLines = () => [...matchweekCountMismatches.values()].map((m) =>
  `slate count mismatch ${m.code} period ${m.period}: declared ${m.declared}, published ${m.normalised}`);


/**
 * The selected-league context, kept in view while the list scrolls under it.
 *
 * The switcher is the context when there is more than one league. With a single
 * league there are no pills to offer, so the name itself is the context — the
 * screen must never be ambiguous about whose week it is showing.
 */
/**
 * v1.10: the league My Picks is showing is named in the tab header (and
 * switched from its My Leagues sheet), so the pill row that used to sit here
 * is gone. The anchor stays, empty, for anything that measures the layout.
 */
function matchweekContext(state) {
  void state;
  return `<div class="matchweek-context" data-matchweek-context></div>`;
}

/**
 * The non-negotiable empty state. Exactly these two lines, and ZERO fixture
 * cards: the whole point is that an unpublished slate does not become a
 * competition calendar.
 */
const matchweekEmpty = () =>
  `<div class="launch-card"><strong>No league fixtures selected yet.</strong>
      <p>Your league fixtures will appear here when this week's line-up is published.</p></div>`;


// --- My Predictions ---------------------------------------------------------
// One section per league, then everything else. A pick is only ever HIDDEN, and
// only in one case: a line-up amendment dropped its fixture and no league the
// viewer plays still lists it. The stored pick is untouched, so if a later
// amendment puts the fixture back the prediction reappears already made.

/** The leagues this device knows about, with what each is asking for. */
function leaguePickContexts() {
  return leagueCodes
    .map((code) => (leagueState?.code === code && !leagueState.error ? leagueState : leagueStates[code]))
    .filter((state) => state && !state.error && state.code)
    .map((state) => ({
      code: state.code,
      name: state.name || leagueNames[state.code] || state.code,
      lineup: new Set((state.lineupFixtureIds || []).map(String)),
      dropped: new Set((state.droppedFixtureIds || []).map(String)),
    }));
}

/**
 * Picks the viewer should not be shown: dropped by an amendment somewhere, and
 * not asked for by any of their leagues now. A viewer with no leagues hides
 * nothing, and a pick on a fixture that was never in anybody's line-up is never
 * hidden — it simply was not dropped.
 */
function hiddenPickIds(contexts = leaguePickContexts()) {
  const hidden = new Set();
  if (!contexts.length) return hidden;
  const stillAsked = new Set();
  for (const league of contexts) for (const id of league.lineup) stillAsked.add(id);
  for (const league of contexts) {
    for (const id of league.dropped) if (!stillAsked.has(id)) hidden.add(id);
  }
  return hidden;
}

/** A fixture by id, from whatever the app currently holds. */
// An index, rebuilt when the list is replaced (it always is, wholesale) or
// changes length: the tab header asks this for every league's line-up on
// every paint, and a linear scan of nine hundred fixtures each time adds up.
// Held on the function itself, so lifting the one declaration lifts it all.
const fixtureById = (id) => {
  let index = fixtureById.index;
  if (!index || index.source !== fixtures || index.size !== (fixtures || []).length) {
    index = fixtureById.index = {
      source: fixtures,
      size: (fixtures || []).length,
      map: new Map((fixtures || []).map((fixture) => [String(fixture.id), fixture])),
    };
  }
  return index.map.get(String(id)) || extraFixtures[String(id)] || null;
};

/** Every fixture the viewer has predicted and is allowed to see. */
function visiblePickedFixtures(hidden = hiddenPickIds()) {
  return Object.keys(picks)
    .filter((id) => !hidden.has(String(id)))
    .map(fixtureById)
    .filter(Boolean)
    .sort(byKickoffAsc);
}

const byKickoffAsc = (a, b) =>
  (Date.parse(a.startAt || "") || 0) - (Date.parse(b.startAt || "") || 0) || String(a.id).localeCompare(String(b.id));

/** "also in Sunday Six" — so a pick shared across leagues syncing is no surprise. */
function sharedLeagueNote(fixtureId, contexts, thisCode) {
  const others = contexts
    .filter((league) => league.code !== thisCode && league.lineup.has(String(fixtureId)))
    .map((league) => league.name);
  if (!others.length) return "";
  return `<p class="pick-shared">Also in ${escapeHTML(others.join(", "))} — one pick counts in both.</p>`;
}

/**
 * Groups a section's fixtures into the weeks that league runs on. Labelled by
 * date range rather than week number: the number comes from the ACTIVE league's
 * ordering, which is not this league's when the two play different competitions.
 */
/**
 * The week a league is currently playing. Per league, not per app: two leagues
 * on different competitions are on different weeks, and My Picks shows each of
 * them their own (F2).
 */
function currentPickPeriod(code) {
  const state = leagueState?.code === code ? leagueState : leagueStates[code];
  return state?.currentPeriod ?? (code ? null : leagueState?.currentPeriod ?? currentPeriodKey());
}

const isCurrentPickWeek = (code, period) => {
  const current = currentPickPeriod(code);
  return current != null && String(current) === String(period);
};

function pickWeekGroups(list, mixed) {
  const keyOf = (fixture) => (mixed
    ? mixedPeriodOf(fixture)
    : fixture.matchday == null ? null : String(fixture.matchday));
  const groups = new Map();
  for (const fixture of list) {
    const period = keyOf(fixture);
    if (period == null) continue;
    if (!groups.has(period)) groups.set(period, []);
    groups.get(period).push(fixture);
  }
  return [...groups.entries()]
    .sort((a, b) => comparePeriods(a[0], b[0]))
    .map(([period, matches]) => ({
      period,
      label: isSlotKey(period) ? slotLabelFor(period) : isWindowKey(period) ? weekDateRange(period) : `Matchweek ${period}`,
      matches,
    }));
}

function pickEntry(fixture, note, reveal = null) {
  return `<div class="pick-entry">${matchCard(fixture, { resultFirst: true, reveal })}${note}</div>`;
}

/**
 * One collapsible section. The count rides in the header so a collapsed league
 * still says how much is inside it, and the open/closed state is remembered —
 * a viewer in five leagues should not have to re-close four of them every time.
 */
const pickWeekKey = (code, period) => `${code || "__other"}:${period}`;

/**
 * Persist which past weeks are open, dropping any key for a league this device
 * no longer plays.
 *
 * Rollover needs no migration step: the week that has just finished simply
 * stops being the current one and folds as a unit, and it has no entry here
 * because past weeks default closed. A key left over from a week that has since
 * become current is ignored on render for the same reason — the current week is
 * never drawn as a folded row (F5).
 */
function persistPickWeeks() {
  const live = new Set([...leagueCodes, "__other"]);
  for (const key of [...openPickWeeks]) {
    if (!live.has(key.slice(0, key.lastIndexOf(":")))) openPickWeeks.delete(key);
  }
  try {
    localStorage.setItem(STORAGE.pickWeeks, JSON.stringify([...openPickWeeks]));
  } catch {
    // Same rule as the other collapses: a full quota costs persistence only.
  }
}

/**
 * What a folded week says about itself: the week, what the viewer scored in it,
 * and the medal the league actually recorded — omitted when there was none,
 * rather than shown as an empty slot.
 *
 * Both numbers come from the league state already in memory (cabinet.weeks is
 * built server-side for the trophy cabinet), so folding and unfolding a season
 * of weeks costs no request at all (F7).
 */
function pickWeekSummary(code, period) {
  const state = leagueState?.code === code ? leagueState : leagueStates[code];
  const week = (state?.cabinet?.weeks || [])
    .find((entry) => String(entry.period) === String(period));
  if (!week) return { pts: null, place: null };
  return { pts: Number(week.pts || 0), place: week.place || null };
}

/**
 * A folded week: a summary row, and NOTHING ELSE until somebody opens it.
 *
 * A full season is 38 of these per league. Building their cards up front — even
 * into a closed <details> — is the same work as never having folded them, which
 * is the whole point of folding. So a closed week emits an empty placeholder and
 * the cards are built on first expansion, from data already in memory.
 *
 * Once built, the body stays built: re-collapsing hides it, it does not discard
 * it, so opening a week twice costs the work once.
 */
function pickWeekRow(group, code, buildBody) {
  const key = pickWeekKey(code, group.period);
  const open = openPickWeeks.has(key);
  const { pts, place } = pickWeekSummary(code, group.period);
  const medal = place
    ? ` <span class="crown" aria-label="${escapeHTML(place)} place">${PLACE_EMOJI[place]}</span>`
    : "";
  const points = pts == null ? "" : `${pts} ${pts === 1 ? "point" : "points"}`;
  const count = group.matches.length;
  return `<details class="pick-week pick-week-folded" data-pick-week="${escapeHTML(key)}"
    data-week-code="${escapeHTML(code || "")}" data-week-period="${escapeHTML(String(group.period))}"${open ? " open" : ""}>
    <summary class="pick-week-summary">
      <span class="pick-week-label">${escapeHTML(group.label)}</span>
      <span class="pick-week-score">${escapeHTML(points)}${medal}</span>
    </summary>
    ${open
      ? `<div class="pick-week-body">${buildBody()}</div>`
      : `<div class="pick-week-body" data-lazy-week="${escapeHTML(String(count))}"></div>`}
  </details>`;
}

/**
 * The fixtures of one folded week, rebuilt on demand from what the app holds.
 *
 * No request, and no second grouping rule: it runs the same pickWeekGroups the
 * section was drawn with, so an expanded week cannot disagree with its own
 * summary row.
 */
function pickWeekMatches(code, period, contexts = leaguePickContexts()) {
  const visible = visiblePickedFixtures(hiddenPickIds(contexts));
  const league = contexts.find((entry) => entry.code === code);
  const mine = code
    ? visible.filter((fixture) => league?.lineup.has(String(fixture.id)))
    : visible.filter((fixture) => !contexts.some((entry) => entry.lineup.has(String(fixture.id))));
  const state = leagueState?.code === code ? leagueState : leagueStates[code];
  const mixed = code ? (state?.competitions || []).length > 1 : isMixedActive();
  return pickWeekGroups(mine, mixed)
    .find((group) => String(group.period) === String(period))?.matches || [];
}

/** First expansion of a folded week: build its cards, then leave them built. */
function fillPickWeek(details) {
  const body = details.querySelector("[data-lazy-week]");
  if (!body) return;
  body.removeAttribute("data-lazy-week");
  const code = details.dataset.weekCode || null;
  const period = details.dataset.weekPeriod;
  const contexts = leaguePickContexts();
  body.innerHTML = pickWeekMatches(code, period, contexts)
    .map((fixture) => pickEntry(fixture,
      code ? sharedLeagueNote(fixture.id, contexts, code) : "",
      code ? { code, period } : null))
    .join("");
}

function pickSection(title, subtitle, groups, contexts, code) {
  if (!groups.length) return "";
  const key = code || "__other";
  const count = groups.reduce((total, group) => total + group.matches.length, 0);
  const open = !collapsedPickSections.has(key);
  return `<details class="pick-section" data-pick-section="${escapeHTML(key)}"${open ? " open" : ""}>
    <summary class="pick-section-head">
      <div class="pick-section-title">
        <h3>${escapeHTML(title)}</h3>
        ${subtitle ? `<span>${escapeHTML(subtitle)}</span>` : ""}
      </div>
      <span class="pick-section-count">${countPhrase(count, count === 1 ? "pick" : "picks")}</span>
    </summary>
    <div class="pick-section-body">
      ${groups.map((group) => {
        // Deliberately a thunk: a folded week must not pay to build cards that
        // nobody has asked to see. The current week is the only one built up
        // front, because it is the one being played.
        const body = () => group.matches
          .map((fixture) => pickEntry(fixture,
            code ? sharedLeagueNote(fixture.id, contexts, code) : "",
            code ? { code, period: group.period } : null))
          .join("");
        return isCurrentPickWeek(code, group.period)
          ? `<div class="pick-week">
        <span class="pick-week-label">${escapeHTML(group.label)}</span>
        ${body()}
      </div>`
          : pickWeekRow(group, code, body);
      }).join("")}
    </div>
  </details>`;
}

// --- v1.7 Slice B: My Picks, stripped to one personal job -------------------
//
// My Picks used to be a second fixture browser: every league the viewer plays,
// grouped into foldable weeks, over the union of their line-ups. It answered
// "what have I ever predicted?" when the only question it is for is "have I
// predicted this week's games yet?".
//
// So it shows the selected league's current published slate and nothing else,
// in the host's order, one editable row at a time. It shares Matchweek's slate
// resolution exactly — the same functions, not a second copy — because two
// screens disagreeing about which fixtures this week contains would be worse
// than either being wrong on its own.

/** Which fixture My Picks has open for editing. One at a time (B5). */
let expandedPickId = null;

/** N of M complete, where M is the published slot count and N has a score. */

/**
 * The lock deadline for the slate, from the fixtures themselves: the earliest
 * kick-off still ahead. Named honestly — a week whose first game has started is
 * not "locking soon", it is part-locked.
 */
function pickDeadlineLine(slots) {
  const now = Date.now();
  const upcoming = slots
    .map((slot) => slot.fixture)
    .filter((fixture) => fixture && Date.parse(fixture.startAt || "") > now)
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))[0];
  if (!upcoming) return "";
  return `Locks ${shortKickoff(upcoming.startAt)}`;
}

/**
 * One compact row. Closed it is a line; open it is the same line with the score
 * controls under it — and only while the fixture is still open. After lock the
 * controls are gone entirely rather than disabled, because a disabled stepper
 * still reads as something you might be able to press.
 */
/**
 * Editable means the SAME thing on both surfaces: the row Matchweek calls open.
 * Deciding it separately here let a fixture past its lock boundary still offer
 * score controls on My Picks while Matchweek already called it locked — two
 * screens disagreeing about whether you may still change your mind.
 */
const pickEditable = (match) => matchweekRowState(match) === "open";

/**
 * One fixture, one row, one disclosure — in whatever state the fixture is in.
 *
 * Matchweek and My Picks used to be two screens over the same slate: one to
 * predict on and one to compare on. That is one screen, so this is one row.
 * What changes with the clock is what the disclosure holds:
 *
 *   open      the score controls, and nothing about anybody else
 *   locked    the mates section, which enforces its own reveal clock
 *   settled   the same mates section, under a result-first summary
 *
 * The privacy boundary is not this function's to decide and it does not try:
 * `fixtureRevealSection` answers what may be shown, exactly as it did on
 * Matchweek.
 */
function pickRow(slot, { expanded, sheet = false }) {
  if (!slot.fixture) return fixturesStatus === "loading" ? pickRowSkeleton() : matchweekUnavailable(slot.id);
  const match = slot.fixture;
  const id = String(match.id);
  const pick = picks[id];
  const state = matchweekRowState(match);
  const editable = pickEditable(match);
  const body = expanded ? pickRowBody(match, editable) : "";
  const bodyId = `pk-${escapeHTML(id)}`;
  const when = pickRowKickoff(match.startAt);
  // Settled, void and in-progress rows keep the result-first class: their
  // disclosure opens the result card (score, prediction, points) above the
  // mates, where the old layout drew that card permanently.
  const result = isSettledCard(match, pick);
  // v1.9 F5: a finished row (FT with a final score) sits a step darker than the
  // page; open, locked and in-play rows stay white.
  const classes = ["pick-row", result ? "pick-row-result" : "", state === "settled" ? "is-finished" : "",
    expanded ? "is-open" : "", !result && !pick ? "is-needed" : ""].filter(Boolean).join(" ");

  // The badges are the live ones, unmodified: teamBadge() reads TEAM_MARKERS
  // and TEAM_CODES and nothing else, and the row only sizes them down. The
  // row's spoken name carries the full team names the codes stand for.
  // 1.11 (build 47): where My Picks draws a settled week's rows (results mode),
  // a played row opens the mates' sheet, as the cards do.
  const door = sheet && state === "settled";
  return `<div class="${classes}" data-pick-row="${escapeHTML(id)}" data-row-state="${state}">
    <button type="button" class="pick-row-head" ${door ? `data-results-game="${escapeHTML(id)}" aria-haspopup="dialog"` : `data-expand-pick="${escapeHTML(id)}"
      aria-expanded="${expanded ? "true" : "false"}" aria-controls="${bodyId}"`}
      aria-label="${escapeHTML(`${pickRowLabel(match, pick, editable)}${door ? ". See your mates' picks" : ""}`)}">
      <span class="pick-row-when" aria-hidden="true"><span class="pick-row-date">${escapeHTML(when.date)}</span><span class="pick-row-time">${escapeHTML(when.time)}</span></span>
      <span class="pick-row-match" aria-hidden="true">${teamBadge(match.player1)}<span class="pick-row-v">v</span>${teamBadge(match.player2)}</span>
      ${pickRowMark(match, pick, state)}
      ${pickRowOutcome(match, pick, state)}
      ${pickJustSaved(pick) ? `<span class="pick-row-saved" data-pick-saved aria-hidden="true">Saved</span>` : ""}
    </button>
    <div class="pick-row-body" id="${bodyId}">${body}</div>
  </div>`;
}

/** "Sat 28 Nov" over "15:00", in the league's own clock. */
function pickRowKickoff(startAt) {
  const date = new Date(startAt || "");
  if (Number.isNaN(date.getTime())) return { date: "", time: "" };
  const part = (options) => date.toLocaleString("en-GB", { ...options, timeZone: "Europe/London" });
  return {
    date: part({ weekday: "short", day: "numeric", month: "short" }).replace(",", ""),
    time: part({ hour: "2-digit", minute: "2-digit" }),
  };
}

/**
 * The right-hand column: one fixed-width cell whose meaning depends on state,
 * and which never lets a prediction pass for a result.
 *
 *   open / locked   the viewer's own prediction, or a muted dash
 *   in-progress     "Pending" — never the prediction, never a provisional score
 *   settled         the final score, captioned FT
 *   void            "Void" (or "Postponed", which is what the rest of the app
 *                   calls a postponed fixture)
 *
 * `data-row-mark` names which of those it is, so the distinction is a fact of
 * the markup and not only of styling.
 */
function pickRowMark(match, pick, state) {
  const cell = (kind, inner) => `<span class="pick-row-mark" data-row-mark="${kind}" aria-hidden="true">${inner}</span>`;
  if (state === "settled") {
    const actual = finalScore(match);
    return cell("result", `<span class="pick-row-score pick-row-final">${actual[0]}-${actual[1]}</span><span class="pick-row-caption">FT</span>`);
  }
  if (state === "void") return cell("void", `<span class="pick-row-word">Void</span>`);
  if (state === "postponed") return cell("void", `<span class="pick-row-word">Postponed</span>`);
  if (state === "in-progress") return cell("pending", `<span class="pick-row-word">Pending</span>`);
  return pick
    ? cell("prediction", `<span class="pick-row-score">${pick.p1}-${pick.p2}</span>`)
    : cell("none", `<span class="pick-row-score pick-row-needed">\u2014</span>`);
}

/**
 * v1.9 §3: under a finished row's score, the viewer's own pick and what it
 * earned — "You 2-2" and a pill — so a settled week reads at a glance.
 *
 * Display only. The points are scorePickLocal's, the port the suite holds to
 * the worker's scorePick, so the pill can never disagree with the table.
 * Only a row with a final score gets one: open, locked, in-play (kicked off,
 * or full time with no result yet), void and postponed rows are unchanged.
 */
function pickRowOutcome(match, pick, state) {
  if (state !== "settled") return "";
  const actual = finalScore(match);
  if (!pick) {
    return `<span class="pick-row-outcome" data-pick-outcome="none" aria-hidden="true"><span class="pick-pill pick-pill-none">No pick</span></span>`;
  }
  const { pts, exact, hit } = scorePickLocal(pick, { p1: actual[0], p2: actual[1] });
  const kind = exact ? "exact" : hit ? "result" : "miss";
  return `<span class="pick-row-outcome" data-pick-outcome="${kind}" aria-hidden="true"><span class="pick-row-you">You ${pick.p1}-${pick.p2}</span>${pointsBadge(pts, { exact })}</span>`;
}

/**
 * What the disclosure holds.
 *
 * An editable fixture has not locked, so nothing on it may show anybody
 * else's prediction: it gets the pick screen (pickDetailD), which shows only
 * WHO has picked. Past the lock the row shows the mates section, which
 * applies the reveal clock itself.
 */
function pickRowBody(match, editable) {
  // Build 41 · 3: an open game opens the pick screen (one screen, top to bottom).
  if (editable) return pickDetailD(match);
  // Build 41 · 2: a played game opens PICKS AND POINTS under the same compact card.
  if (matchweekRowState(match) === "settled") return picksAndPointsD(match);
  if (isSettledCard(match)) return `${resultCard(match, null, { social: false })}${fixtureRevealSection(match)}`;
  return fixtureRevealSection(match);
}

/** Six W/D/L dots, most recent last, or one neutral dash when the form is unknown. */
function formDotsD(team) {
  const form = validForm(teamIntel[team]?.form);
  if (!form) return `<span class="form-dot unknown form-dot-empty" aria-label="Form unavailable">—</span>`;
  return `<span class="pd-dots" role="img" aria-label="${escapeHTML(`Form, oldest first: ${[...form].map((r) => ({ W: "won", D: "drew", L: "lost" })[r]).join(", ")}`)}">${
    [...form].map((r) => `<span class="form-dot ${formClass(r)}" aria-hidden="true">${r}</span>`).join("")}</span>`;
}

/** The Oracle forecast: a three-part bar and the three percentages. Never a scoreline. */
function forecastD(match) {
  if (!hasProbabilities(match)) {
    return `<div class="pd-card pd-forecast" aria-label="Oracle forecast unavailable"><p class="pd-eyebrow">ORACLE FORECAST</p><p class="pd-muted">Forecast unavailable</p></div>`;
  }
  const [home, draw, away] = match.probabilities;
  const homeSeg = teamSegmentColours(TEAM_MARKERS[match.player1] || PROB_FALLBACK_MARKER);
  const awaySeg = teamSegmentColours(TEAM_MARKERS[match.player2] || PROB_FALLBACK_MARKER);
  return `<div class="pd-card pd-forecast" role="group" aria-label="${escapeHTML(`Oracle forecast: ${match.player1} ${home}%, draw ${draw}%, ${match.player2} ${away}%`)}">
    <p class="pd-eyebrow" aria-hidden="true">ORACLE FORECAST</p>
    <div class="pd-rail" style="grid-template-columns:${home}fr ${draw}fr ${away}fr" aria-hidden="true"><i style="${segmentFillStyle(homeSeg)}"></i><i class="is-draw"></i><i style="${segmentFillStyle(awaySeg)}"></i></div>
    <p class="pd-probs" aria-hidden="true"><span>${escapeHTML(teamCode(match.player1))} ${home}%</span><span class="pd-muted">Draw ${draw}%</span><span>${escapeHTML(teamCode(match.player2))} ${away}%</span></p>
  </div>`;
}

/**
 * Build 41 · 3: the opened, unplayed match, as one screen. The card above it is
 * the list card, enlarged (CSS). Then: one info line (matchweek, venue, weather
 * and the calendar button), teams and form, the forecast, the pick state with
 * Who's in, the steppers and the save. Weather — always free — appears here and
 * only here, with Apple's own mark and the legal link, as WeatherKit requires.
 * Nothing on this screen shows anybody else's pick.
 */
function pickDetailD(match) {
  const id = String(match.id);
  const pick = picks[id];
  const p1 = pick?.p1 ?? 0;
  const p2 = pick?.p2 ?? 0;
  const saving = busyMatch === match.id;
  const weather = weatherIntel(match);
  const calendar = calendarLink(match);
  const added = calendarAdded(match.id);
  const state = leagueStateFor(activeLeague);
  const total = memberCountOf(state);
  const picked = state ? new Set([...pickedUids(state, id), ...(pick ? [uid()] : [])]).size : 0;
  const info = [
    match.matchday != null ? `<span>Matchweek ${escapeHTML(String(match.matchday))}</span>` : "",
    match.venue ? `<span class="pd-venue">📍 ${escapeHTML(match.venue)}</span>` : "",
    weather ? `<span class="pd-wx" aria-label="${escapeHTML(`Forecast ${weather.temp} degrees, ${weather.desc}`)}"><span aria-hidden="true">${escapeHTML(weather.icon)} ${weather.temp}°</span></span>` : "",
  ].filter(Boolean).join(`<span aria-hidden="true">·</span>`);
  const step = (side, delta, team) => `<button type="button" class="pd-step" data-score-step="${side},${delta}" aria-label="${delta < 0 ? "Decrease" : "Increase"} ${escapeHTML(team)} score" ${saving ? "disabled" : ""}>${delta < 0 ? "−" : "+"}</button>`;
  const teamRow = (team) => `<div class="pd-team">${crestD(team, 32)}<span class="pd-team-name">${escapeHTML(team)}</span>${formDotsD(team)}</div>`;
  // Build 44 · 18: ONE full-height column whose own children are every piece of
  // the screen (info, teams, forecast, lock row, steppers, the bottom group), so
  // spare height is shared out by this element alone — no display: contents
  // wrappers. It is also the score window the steppers and save read from.
  return `<div class="pk-detail" data-pick-detail="${escapeHTML(id)}" data-score-window="${escapeHTML(id)}">
    <div class="pd-info">
      <span class="pd-info-line">${info}</span>
      ${calendar.href ? `<a class="pd-cal fixture-calendar${added ? " is-added" : ""}" href="${calendar.href}"${calendar.download ? ` download="${calendar.download}"` : ""} data-calendar-add="${escapeHTML(id)}" aria-label="${added ? "Added to your calendar. Add again" : `Add ${escapeHTML(match.player1)} v ${escapeHTML(match.player2)} to your calendar`}">${added ? "✓" : "＋"}</a>` : ""}
    </div>
    <div class="pd-card pd-teams">${teamRow(match.player1)}<span class="pd-vs" aria-hidden="true">vs</span>${teamRow(match.player2)}</div>
    ${forecastD(match)}
    <div class="pd-state">
      <span class="pd-lock">${pick ? `<span class="pd-lock-icon" aria-hidden="true">🔒</span>Your pick is locked in` : `<span class="pd-muted">Tap + or − to set each score</span>`}</span>
      ${total ? `<button type="button" class="pk-mates pd-mates" data-whos-in="${escapeHTML(id)}" data-whos-from="picks" aria-label="${escapeHTML(`${picked} of ${total} ${total === 1 ? "mate" : "mates"} picked. See who's in`)}"><span aria-hidden="true">${picked} of ${total} ${total === 1 ? "mate" : "mates"} picked ›</span></button>` : ""}
    </div>
    <div class="pd-steppers" role="group" aria-label="Choose score for ${escapeHTML(match.player1)} against ${escapeHTML(match.player2)}">
        ${step("p1", -1, match.player1)}<span class="pd-value score-value" data-score-value="p1">${p1}</span>${step("p1", 1, match.player1)}
        <span class="pd-dash" aria-hidden="true">–</span>
        ${step("p2", -1, match.player2)}<span class="pd-value score-value" data-score-value="p2">${p2}</span>${step("p2", 1, match.player2)}
      </div>
    <div class="pd-bottom">
      <button class="lock-pick-button pd-save" type="button" data-lock-score ${saving ? "disabled" : ""}>${saving ? "Saving..." : pick ? "Update pick" : "Lock it in"}</button>
      ${weather ? `<p class="pd-attribution"><a class="weather-attribution" href="${WEATHER_LEGAL_URL}" target="_blank" rel="noopener"><img src="icons/weather/Apple_Weather_blk_en_1X_090122.png" srcset="icons/weather/Apple_Weather_blk_en_2X_090122.png 2x, icons/weather/Apple_Weather_blk_en_3X_090122.png 3x" width="77" height="14" alt="Apple Weather"></a> <a class="pd-legal" href="${WEATHER_LEGAL_URL}" target="_blank" rel="noopener">Data sources</a></p>` : ""}
    </div>
  </div>`;
}

const WEATHER_LEGAL_URL = "https://weatherkit.apple.com/legal-attribution.html";

/**
 * Build 41 · 2: who picked what on a PLAYED game, and what it scored. Drawn from
 * the reveal the round already holds (the server's gate: nothing here can show
 * a pick before its kick-off). Null when this device holds nothing for it.
 */
function picksAndPointsModel(match) {
  const state = currentRoundReveal();
  if (!state) return null;
  const entry = (state.reveal || []).find((row) => String(row.id) === String(match.id));
  // Only what the server has already revealed, and only once there is a result.
  if (!entry?.revealed || matchweekRowState(match) !== "settled") return null;
  return picksAndPointsFrom(state, match, state.code || activeLeague);
}

/**
 * Build 45 · 28: the same model from a given round (the Results sheet's, which
 * may be a past or as-it-stands week). Settled, revealed games only — the
 * server's own revealed picks, so nothing can be shared before kick-off.
 */
function picksAndPointsFrom(round, match, code) {
  const entry = (round?.reveal || []).find((row) => String(row.id) === String(match.id));
  if (!entry?.revealed || matchweekRowState(match) !== "settled") return null;
  const rows = scoredPickRows(entry, match).map((row) => ({ ...row, pts: row.none ? 0 : Number(row.pts) || 0 }));
  return { code, period: round?.period, rows, summary: pickPointsSummary(rows) };
}

function picksAndPointsD(match) {
  const model = picksAndPointsModel(match);
  if (!model) return fixtureRevealSection(match);
  const row = (r) => {
    const spoken = `${r.you ? "You" : r.nick}, ${r.none ? "no pick, 0 points" : `picked ${r.p1}-${r.p2}, ${pointsSpoken(r.pts, r.exact)}`}`;
    return `<li class="pp-row${r.you ? " is-you" : ""}${r.none ? " is-none" : ""}" aria-label="${escapeHTML(spoken)}">
      <span class="pp-name" aria-hidden="true">${escapeHTML(r.nick)}${r.you ? `<em>YOU</em>` : ""}</span>
      <span class="pp-right" aria-hidden="true"><span class="pp-pick">${r.none ? "No pick" : `${r.p1}-${r.p2}`}</span>${pointsBadge(r.pts, { exact: r.exact, short: true, extra: " pp-badge" })}</span>
    </li>`;
  };
  return `<section class="pp-d" aria-label="Picks and points">
    <p class="pp-head">PICKS AND POINTS · ${escapeHTML(model.summary)}</p>
    <ul class="pp-rows">${model.rows.map(row).join("")}</ul>
    <button type="button" class="pp-share" data-share-result="${escapeHTML(String(match.id))}">Share this result</button>
  </section>`;
}

/**
 * The row's spoken name. The visible row is codes and a number; this is the
 * whole of it in words — both full team names, the kick-off, and which kind of
 * number that is, so a prediction is never announced as a result.
 */
function pickRowLabel(match, pick, editable) {
  const teams = `${match.player1} against ${match.player2}`;
  const mine = pick ? `your prediction ${pick.p1}-${pick.p2}` : "no prediction yet";
  const kickoff = match.startAt ? shortKickoff(match.startAt) : "";
  const state = matchweekRowState(match);
  let tail;
  if (state === "settled") {
    // v1.9 §3: what the pill shows, in words — "your pick 2-2, 1 point".
    const actual = finalScore(match);
    const { pts, exact } = scorePickLocal(pick, { p1: actual[0], p2: actual[1] });
    const earned = pick ? `your pick ${pick.p1}-${pick.p2}, ${pts} point${pts === 1 ? "" : "s"}${exact ? ", exact score" : ""}` : "no pick";
    tail = `final score ${actual[0]}-${actual[1]}, ${earned}`;
  } else if (state === "void") tail = `void, no points, ${mine}`;
  else if (state === "postponed") tail = `postponed, no points, ${mine}`;
  else if (state === "in-progress") tail = `${mine}, result pending`;
  else tail = `${mine}, ${editable ? "editable until kick-off" : "locked"}`;
  return [teams, kickoff, tail].filter(Boolean).join(", ");
}

// A confirmation is worth showing for a moment after an edit and not a second
// longer: a "Prediction saved" line that never leaves is not confirmation, it
// is furniture on every row.
const PICK_SAVED_MS = 4000;
// Build 41 · 5: the card's "Pick saved" fades after about two seconds.
const PICK_SAVED_CARD_MS = 2400;
const pickJustSaved = (pick) => !!pick?.savedAt && Date.now() - pick.savedAt < PICK_SAVED_MS;

/**
 * The list's state, said once.
 *
 * Every card used to carry "Open \u00b7 edit until kick-off", which on a
 * six-fixture week is the same sentence six times. The week has one state; the
 * rows carry only what differs about them.
 */
function pickListState(slots) {
  const played = slots.map((slot) => slot.fixture).filter(Boolean);
  if (!played.length) return "";
  const states = played.map(matchweekRowState);
  const open = states.filter((state) => state === "open").length;
  const live = states.filter((state) => state === "in-progress").length;
  if (open === states.length) return MATCHWEEK_ROW_LINE.open;
  if (open) return `${open} of ${states.length} still open \u00b7 edit until kick-off`;
  if (live) return MATCHWEEK_ROW_LINE["in-progress"];
  if (states.every((state) => state === "settled" || state === "void" || state === "postponed")) {
    return "Final \u00b7 every fixture settled";
  }
  return MATCHWEEK_ROW_LINE.locked;
}

/**
 * Mounts one row's score controls and unmounts whichever was open, against the
 * live DOM. A re-render would rebuild the list and lose the viewer's place on a
 * screen that exists to be worked down.
 */
function expandPick(id) {
  const wanted = expandedPickId === String(id) ? null : String(id);
  for (const row of document.querySelectorAll("[data-pick-row]")) {
    const rowId = row.dataset.pickRow;
    const head = row.querySelector("[data-expand-pick]");
    const body = row.querySelector(".pick-row-body");
    if (!head || !body) continue;
    if (rowId === wanted) {
      const fixture = fixtureById(rowId);
      // The same body the row would have rendered — one implementation, so an
      // expansion can never show something the first paint would not have.
      body.innerHTML = fixture ? pickRowBody(fixture, pickEditable(fixture)) : "";
      row.classList.add("is-open");
      head.setAttribute("aria-expanded", "true");
    } else if (body.innerHTML) {
      body.innerHTML = "";
      row.classList.remove("is-open");
      head.setAttribute("aria-expanded", "false");
    }
  }
  expandedPickId = wanted;
  // v1.10 D: an open card is the match card's own screen ("‹ All picks").
  const list = document.querySelector("[data-pick-list].pk-list");
  list?.classList.toggle("has-detail", !!wanted);
  // Build 44 · 18: the opened screen starts at its top, whatever the list's or
  // the page's scroll was when the card was tapped.
  if (wanted) { if (list) list.scrollTop = 0; if (typeof appScroller === "function") appScroller()?.scrollTo({ top: 0 }); }
}

/**
 * What still needs doing this week, counted once per FIXTURE.
 *
 * A prediction belongs to a fixture, not to a league: two leagues that both
 * picked the same game are asking for one prediction between them, and making
 * it satisfies both. Counting slots rather than fixtures would tell somebody
 * with overlapping leagues that they owe more predictions than they do.
 */
function pickCounts(slots) {
  const required = new Set();
  const made = new Set();
  const outstanding = new Set();
  for (const slot of slots || []) {
    const fixture = slot.fixture;
    if (!fixture) continue;
    const id = String(fixture.id);
    required.add(id);
    if (picks[id]) made.add(id);
    else if (matchOpen(fixture)) outstanding.add(id);
  }
  return { required: required.size, made: made.size, outstanding: outstanding.size };
}

/**
 * The one line at the top of My Picks that says what to do next.
 *
 * Next used to be a whole tab answering this. It is a sentence, derived from
 * the fixtures already on the screen below it — not a second list, and not a
 * second request.
 */
function pickActionSummary(slots, { published = true } = {}) {
  if (!published) return "Waiting on your host to publish this week\u2019s fixtures";
  const { required, made, outstanding } = pickCounts(slots);
  // A published week whose fixtures this device cannot name HAS been published:
  // its rows say what is wrong, and the host is not the one to wait on.
  if (!required) return slots?.length ? "" : "Waiting on your host to publish this week\u2019s fixtures";
  if (outstanding) {
    return `${outstanding} prediction${outstanding === 1 ? "" : "s"} still needed`;
  }
  if (made === required) {
    return `All ${required} prediction${required === 1 ? "" : "s"} are in \u2713`;
  }
  // Nothing left to do, but not everything got done: the rest locked first,
  // and saying "all in" would be a claim about picks that were never made.
  return `${made} of ${required} predictions made \u00b7 the rest have locked`;
}

/* --- v1.9 §2: a calm cold launch ------------------------------------------
 *
 * Opening from closed used to paint "Fixture temporarily unavailable" on every
 * row and "Waiting on your host to publish" above them for the second or two
 * before the fixture list arrived: true of nothing, said six times. Until the
 * first load resolves the screen is the SHAPE of the week, in the real row's
 * own grid, so the rows that replace it land exactly where it stood.
 */

// Three rows when the week's size is not yet known: a typical slate's top half.
const PICK_SKELETON_ROWS = 3;

/**
 * One row's shape: date block, two grey circles, score block — no words. A row
 * that was finished last time also has its pick line's shape, because a
 * finished row is a line taller and the skeleton must be the row it becomes.
 */
const pickRowSkeleton = (finished = false) =>
  `<div class="pick-row pick-row-skeleton" data-pick-skeleton aria-hidden="true"><div class="pick-row-head">
      <span class="pick-row-when"><span class="skeleton-bar skeleton-date"></span><span class="skeleton-bar skeleton-time"></span></span>
      <span class="pick-row-match"><span class="skeleton-circle"></span><span class="pick-row-v">v</span><span class="skeleton-circle"></span></span>
      <span class="pick-row-mark"><span class="skeleton-bar skeleton-score"></span></span>${
      finished ? `<span class="pick-row-outcome"><span class="skeleton-bar skeleton-outcome"></span></span>` : ""}
    </div></div>`;

/**
 * The shape of the My Picks last drawn: its league and week, which rows were
 * finished, and the header's two lines. A cold launch reopens on exactly this
 * screen, so the skeleton is drawn to it — finished rows a line taller, the
 * header lines as grey bars that wrap where the words did — and nothing moves
 * when the real thing arrives. One entry, written only when it changes: a
 * paint is not a storage write. Sizes only; nothing here is ever shown as text.
 */
let weekShape = readJSON(STORAGE.weekShape, null);
function rememberWeekShape(code, period, slots, summary, detail) {
  if (!code || period == null) return;
  // One flag per row, in slate order: was it finished (and so a line taller)?
  const rows = slots.map((slot) => !!slot.fixture && matchweekRowState(slot.fixture) === "settled");
  const next = { code, period: String(period), rows, summary: summary || "", detail: detail || "" };
  if (JSON.stringify(weekShape) === JSON.stringify(next)) return;
  weekShape = next;
  try { localStorage.setItem(STORAGE.weekShape, JSON.stringify(next)); } catch { /* a skeleton's size, not data */ }
}
/** The remembered shape, if it is this league's. */
const weekShapeFor = (code) => (weekShape && weekShape.code === code ? weekShape : null);

/**
 * The subtitle, grey. Drawn from the lines last shown when there are some — in
 * the real paragraphs, as transparent text on grey, so the bars wrap exactly
 * where the words will — and as two plain bars when there are none. A screen
 * reader is told only that the week is loading.
 */
const pickSummarySkeleton = (shape = null) => {
  const loading = `<span class="sr-only">Loading this week\u2026</span>`;
  if (!shape?.summary) {
    return `<p class="pick-summary pick-skeleton-lines" data-pick-summary>${loading}<span class="skeleton-bar skeleton-line" aria-hidden="true"></span><span class="skeleton-bar skeleton-line skeleton-line-short" aria-hidden="true"></span></p>`;
  }
  return `<p class="pick-summary" data-pick-summary>${loading}<span class="skeleton-text" aria-hidden="true">${escapeHTML(shape.summary)}</span></p>${
    shape.detail ? `<p class="pick-detail" aria-hidden="true"><span class="skeleton-text">${escapeHTML(shape.detail)}</span></p>` : ""}`;
};

/**
 * v1.10 D: the server answered, and the answer is "not yet" — the reveal is not
 * sealed (409). Nothing is wrong with the connection, so nothing says so.
 */
const REVEAL_NOT_YET = "Picks reveal at kick-off \u2014 check back in a moment.";
const revealNotYetCard = () =>
  `<div class="launch-card reveal-not-yet" role="status" data-reveal-not-yet>
      <strong>${REVEAL_NOT_YET}</strong>
      <button type="button" class="primary" data-retry-picks>Check again</button>
    </div>`;

/** v1.10 D: the server answered with an error — said as ours, never as their connection. */
const serverFailedCard = () =>
  `<div class="launch-card picks-load-failed" role="status" data-server-failed>
      <strong>Something went wrong on our side</strong>
      <p>Tap Try again in a moment. Your saved picks are safe.</p>
      <button type="button" class="primary" data-retry-picks>Try again</button>
    </div>`;

/** A genuine failure — offline, a load nobody would wait for. Said once. */
const picksLoadFailedCard = () =>
  `<div class="launch-card picks-load-failed" role="status" data-picks-load-failed>
      <strong>Couldn\u2019t load your picks</strong>
      <p>Check your connection, then tap Try again. Your saved picks are safe.</p>
      <button type="button" class="primary" data-retry-picks>Try again</button>
    </div>`;

/**
 * Has the active league's week been answered for?
 *
 *   "ready"    the server has answered for this league this session (or there
 *              is no server to ask)
 *   "failed"   its read genuinely failed, or the first load timed out
 *   "loading"  neither, yet
 */
function picksLoadPhase(state) {
  if (!API || !activeLeague) return "ready";
  if (state && confirmedLeagues.has(activeLeague)) return "ready";
  if (leagueLoadFailed.has(activeLeague) || picksLoadTimedOut) return "failed";
  return "loading";
}

/** "Try again": the failed reads, once more, behind the skeleton. */
async function retryPicksLoad() {
  leagueLoadFailed.clear();
  picksLoadTimedOut = false;
  render();
  armPicksLoadTimeout();
  await Promise.all([fixturesStatus === "ready" ? null : loadFixtures(), hydrateIdentity()]);
  render();
}

/**
 * The longest the first load is waited on before it counts as failed. A fetch
 * has no timeout of its own, and a request that hangs on a bad network would
 * otherwise leave the skeleton up for ever. Whatever arrives later still paints.
 */
let picksLoadTimer = null;
function armPicksLoadTimeout() {
  clearTimeout(picksLoadTimer);
  picksLoadTimer = setTimeout(() => {
    const state = matchweekLeagueState();
    if (fixturesStatus !== "loading" && picksLoadPhase(state) !== "loading") return;
    picksLoadTimedOut = true;
    render();
  }, PICKS_LOAD_TIMEOUT_MS);
}

/**
 * My Picks: the whole of what this app asks of you this week.
 *
 * Every launch state lands here now — no league, nothing published, nothing
 * pickable yet, everything picked, everything locked. There is no fallback to
 * the competition calendar from any of them, because that fallback was the
 * defect the Matchweek work removed and Next was the last screen still doing
 * it.
 */
function picksView() {
  // No league at all is the first question, and it is only about membership.
  if (!leagueCodes.length) return `${installNotice()}${onboardingState()}`;
  // 1.12.3 · 2: Mates' picks, standing on My Picks.
  if (typeof matesPicksOpen !== "undefined" && matesPicksOpen && leagueCodes.includes(matesPicksOpen.code)) return matesPicksView();
  // v1.9 Slice 2: a reveal, a scorecard or Your results, standing on My Picks.
  if (matchdayScreen) return matchdayScreenView();
  // Build 47: Week complete opened from My Picks' COMPLETE strip stands on My Picks.
  if (typeof podiumFrom !== "undefined" && podiumFrom === "picks" && roundCompleteOpen != null && leagueStateFor(activeLeague)) {
    return roundCompleteView(leagueStateFor(activeLeague), roundCompleteOpen);
  }

  // An invitation in hand but not yet joined: said once, at the top, on the
  // screen the viewer actually lands on.
  const invite = inviteCode && !leagueCodes.includes(inviteCode)
    ? `<button class="notice invite-notice" type="button" data-open-join="${escapeHTML(inviteCode)}"><span class="notice-icon">\ud83c\udfc6</span><div><strong>League invitation: ${
        escapeHTML(inviteCode)}</strong><p>Tap to choose your name and join.</p></div></button>`
    : "";

  // A null summary is a week still on its way (v1.9 §2): grey lines in the
  // subtitle's place, never a sentence that might not be true.
  const head = (name, summary, lines) =>
    `<div class="section-head tab-dup"><div>
      <span class="eyebrow">${escapeHTML(name || playerName || "Your predictions")}</span>
      <h2>My Picks</h2>
      ${summary == null ? pickSummarySkeleton(weekShapeFor(activeLeague))
        : summary ? `<p class="pick-summary" data-pick-summary>${escapeHTML(summary)}</p>` : ""}
      ${lines.filter(Boolean).length
        ? `<p class="pick-detail">${lines.filter(Boolean).map(escapeHTML).join(" \u00b7 ")}</p>`
        : ""}
    </div></div>`;
  // v1.9 §2: until the first load resolves, the shape of the week and no words;
  // on a genuine failure, one card for the screen rather than one per row.
  // As many rows as last time, finished ones a line taller; three when unknown.
  const waiting = (name, context) => {
    const rows = weekShapeFor(activeLeague)?.rows || Array(PICK_SKELETON_ROWS).fill(false);
    return `${installNotice()}${invite}${head(name, null, [])}${context}
      <div class="pick-list" data-pick-list aria-busy="true">${rows.map((finished) => pickRowSkeleton(finished)).join("")}</div>`;
  };
  const failed = (name, context) => `${installNotice()}${invite}${head(name, "", [])}${context}${picksLoadFailedCard()}`;

  const state = matchweekLeagueState();
  if (!state) {
    return picksLoadPhase(null) === "failed"
      ? failed(matchweekLeagueName(), matchweekContext(null))
      : waiting(matchweekLeagueName(), matchweekContext(null));
  }

  const plan = matchweekSlate(state);
  if (!plan) {
    // A cached "nothing published" may be out of date: the host can have
    // published since it was stored. Only the server's answer may say so.
    const phase = picksLoadPhase(state);
    if (phase === "loading") return waiting(state.name, matchweekContext(state));
    if (phase === "failed") return failed(state.name, matchweekContext(state));
    // Nothing published. Whether that is "the host hasn't chosen yet" or
    // "there is nothing to choose from yet" is the launch tree's question,
    // and it is only worth asking once there is no slate to show.
    if (launchBranch() === "preseason") {
      return `${installNotice()}${invite}${preseasonState(state)}${matchweekContext(state)}`;
    }
    // v1.9 Slice 2: last week has settled and this one is not open yet, so the
    // week's results are the screen — then that week's finished rows.
    const results = resultsModeFor(state);
    if (results) {
      // Every league's card, not just this one's: fetch any week not yet held.
      for (const { code, period } of resultsSnapshot().missing) requestResultsRound(code, period);
      const ids = roundIds(results.round);
      // 1.11 (build 47): the settled week's YOUR WEEK strip (Share my week's
      // door) leads, and its played rows open the mates' sheet.
      const sheetOpen = typeof resultsSheetId !== "undefined" && resultsSheetId && ids.map(String).includes(String(resultsSheetId));
      return `${installNotice()}${invite}
        ${head(state.name, state.owner === uid() ? "" : pickActionSummary([], { published: false }), [])}
        ${matchweekContext(state)}
        ${state.owner === uid() ? slateNotice(state.currentPeriod ?? currentPeriodKey()) : ""}
        ${typeof yourWeekStripD === "function" ? yourWeekStripD(state, results.period, ids) : ""}
        <div data-results-mode="${escapeHTML(String(results.period))}">${yourResultsBlock(resultsSnapshot().cards)}</div>
        <h3 class="md-subhead">${escapeHTML(weekWording(results.period))} · your picks</h3>
        <div class="pick-list" data-pick-list>${
          ids.map((id) => pickRow({ id, fixture: fixtureById(id) }, { expanded: expandedPickId === id, sheet: true })).join("")
        }</div>
        ${sheetOpen ? picksSheetD(state, results.period, resultsSheetId) : ""}`;

    }
    return `${installNotice()}${invite}
      ${head(state.name, state.owner === uid() ? "" : pickActionSummary([], { published: false }), [])}
      ${matchweekContext(state)}
      ${slateNotice(state.currentPeriod ?? currentPeriodKey())}
      ${matchweekEmpty()}`;
  }

  const slots = matchweekSlots(plan);
  // The fixture list is what turns ids into rows. Still on its way, the rows it
  // owes are skeletons and the count above them is unknown, not zero; never
  // arriving, the screen says so once.
  const unresolved = slots.some((slot) => !slot.fixture);
  if (unresolved && slots.every((slot) => !slot.fixture) && (fixturesStatus === "failed"
    || (fixturesStatus === "loading" && picksLoadTimedOut))) {
    return failed(state.name, matchweekContext(state));
  }
  if (unresolved && fixturesStatus === "loading") {
    const shape = weekShapeFor(activeLeague);
    const finished = shape && shape.period === String(state.currentPeriod) ? shape.rows : [];
    return `${installNotice()}${invite}
    ${head(state.name, null, [])}
    ${matchweekContext(state)}
    <div class="pick-list" data-pick-list aria-busy="true">${
      slots.map((slot, i) => (slot.fixture
        ? pickRow(slot, { expanded: expandedPickId === String(slot.id) })
        : pickRowSkeleton(!!finished[i]))).join("")
    }</div>`;
  }
  const summary = pickActionSummary(slots);
  const lines = [pickListState(slots), pickDeadlineLine(slots)];
  if (!unresolved) rememberWeekShape(activeLeague, state.currentPeriod, slots, summary, lines.filter(Boolean).join(" \u00b7 "));
  // v1.10 D: My Picks as the prototype draws it. The heading and the week's
  // summary stay in the page for VoiceOver; the header carries them visually.
  if (!unresolved) {
    return `${invite}<div class="section-head tab-dup tab-dup-all"><div><span class="eyebrow">${escapeHTML(state.name || playerName || "Your predictions")}</span><h2>My Picks</h2>
      ${summary ? `<p class="pick-summary sr-only" data-pick-summary>${escapeHTML(summary)}</p>` : ""}
      ${lines.filter(Boolean).length ? `<p class="pick-detail sr-only">${lines.filter(Boolean).map(escapeHTML).join(" \u00b7 ")}</p>` : ""}</div></div>${matchweekContext(state)}${flash()}${picksSliceD(state)}${sharePromptHtml(state, slots)}`;
  }
  return `${installNotice()}${invite}
    ${head(state.name, summary, lines)}
    ${matchweekContext(state)}
    ${resultsSlimLink(state)}
    <div class="pick-list" data-pick-list>${
      slots.map((slot) => pickRow(slot, { expanded: expandedPickId === String(slot.id) })).join("")
    }</div>
    ${sharePromptHtml(state, slots)}
    ${pickShareRow(state)}`;
}

/* --- v1.8.1: share after the week's last prediction ------------------------
 *
 * One moment, and only one: the successful save that takes the ACTIVE league
 * from "something still to predict" to "every required prediction saved". A
 * screen that is merely already complete never raises it; nor does an edit to
 * a week that was already complete. It is raised in memory by that save, so a
 * relaunch onto a finished week does not bring it back either.
 *
 * Once the player shares (the sheet reports completion) or dismisses it, it is
 * done for that uid + league, on this device. A cancelled sheet or a fallback
 * hand-off is not a share and changes nothing. No counters, no analytics, no
 * worker write: the share itself is the existing league invite.
 */
const SHARE_PROMPT_DONE = "prem_oracle_share_prompt_done";
let sharePrompt = null;   // { uid, code, announce } — set only by a completing save

const sharePromptKey = (who, code) => `${SHARE_PROMPT_DONE}:${who}:${code}`;

function sharePromptDone(who, code) {
  try { return localStorage.getItem(sharePromptKey(who, code)) === "1"; } catch { return false; }
}

function markSharePromptDone(who, code) {
  try { localStorage.setItem(sharePromptKey(who, code), "1"); } catch { /* storage refused: forgets on relaunch */ }
  if (sharePrompt?.uid === who && sharePrompt.code === code) sharePrompt = null;
}

/**
 * Whether these slots are ALL predicted. An unresolvable slot is an unknown,
 * not a pass: "every prediction saved" is a claim the screen has to be able to
 * stand behind.
 */
function slotsComplete(slots) {
  const { required, made } = pickCounts(slots);
  return required > 0 && made === required && slots.every((slot) => slot.fixture);
}

/** The active league's completion right now, or null when it has no slate. */
function activeLeagueCompletion() {
  const state = matchweekLeagueState();
  const plan = state && matchweekSlate(state);
  if (!plan) return null;
  return { code: state.code, complete: slotsComplete(matchweekSlots(plan)) };
}

/** Called by a save that has SUCCEEDED, with the completion from before it. */
function noteSaveCompletion(before, who) {
  if (!before || before.complete) return;
  const after = activeLeagueCompletion();
  // The same league, the same player, and only on the transition.
  if (!after || after.code !== before.code || !after.complete || uid() !== who) return;
  if (sharePromptDone(who, after.code)) return;
  sharePrompt = { uid: who, code: after.code, announce: true };
}

function sharePromptHtml(state, slots) {
  const who = uid();
  if (!sharePrompt || sharePrompt.uid !== who || sharePrompt.code !== state.code) return "";
  if (sharePromptDone(who, state.code) || !slotsComplete(slots)) return "";
  // Announced on the paint that first shows it, not on every repaint after.
  const announce = sharePrompt.announce ? ' role="status"' : "";
  sharePrompt.announce = false;
  const count = pickCounts(slots).required;
  return `<section class="share-prompt" data-share-prompt="${escapeHTML(state.code)}" aria-labelledby="share-prompt-title">
    <div class="share-prompt-text"${announce}>
      <p class="share-prompt-title" id="share-prompt-title">All ${count} prediction${count === 1 ? "" : "s"} saved <span aria-hidden="true">\u2713</span></p>
      <p class="share-prompt-sub">Share ${escapeHTML(state.name || state.code)} with mates</p>
    </div>
    <button class="share-prompt-go" type="button" data-share-prompt-share="${escapeHTML(state.code)}">Share</button>
    <button class="share-prompt-dismiss" type="button" data-share-prompt-dismiss="${escapeHTML(state.code)}" aria-label="Dismiss">\u00d7</button>
  </section>`;
}

/**
 * Inside the tap: shareNow is reached with nothing awaited, exactly as Invite
 * mates does, and only a completed sheet retires the prompt.
 */
function shareFromPrompt(code) {
  const who = uid();
  return shareNow(leagueInvite(code)).then((outcome) => {
    if (outcome !== "shared") return outcome;
    markSharePromptDone(who, code);
    // The Share button had focus; hand it on exactly as dismissal does.
    removeSharePrompt(code, { refocus: true });
    return outcome;
  });
}

function dismissSharePrompt(code) {
  markSharePromptDone(uid(), code);
  removeSharePrompt(code, { refocus: true });
}

/** Out of the DOM in place: a repaint would lose the player's scroll position. */
function removeSharePrompt(code, { refocus = false } = {}) {
  const node = document.querySelector(`[data-share-prompt="${cssEscape(code)}"]`);
  if (!node) return;
  const hadFocus = node.contains(document.activeElement);
  node.remove();
  if (refocus && hadFocus) document.querySelector(".pick-share button, [data-pick-list] [data-expand-pick]")?.focus();
}

/** The week's own share control, on the screen the week now lives on. */
function pickShareRow(state) {
  const control = shareIconButton(state, "weekly");
  return control ? `<div class="pick-share">${control}</div>` : "";
}

function leagueSwitcher() {
  if (!leagueCodes.length) return "";
  const namedLeagueCodes = leagueCodes.filter((code) => (leagueState?.code === code ? leagueState.name : leagueNames[code]));
  if (!namedLeagueCodes.length) return "";
  return `<div class="filters league-switcher">${namedLeagueCodes.map((code) => {
    const name = leagueState?.code === code ? leagueState.name : leagueNames[code];
    return `<button class="filter league-filter${activeLeague === code ? " active" : ""}" data-league="${code}"><span class="league-filter-name">${escapeHTML(name)}</span></button>`;
  }).join("")}</div>`;
}

function revealCard(reveal) {
  const result = reveal.voided ? "Void" : reveal.settled ? `${reveal.result.p1}-${reveal.result.p2}` : "In play / awaiting result";
  return `<div class="reveal-card">
    <div class="reveal-head"><strong>${escapeHTML(reveal.player1)} v ${escapeHTML(reveal.player2)}</strong><span>${result}</span></div>
    <div class="reveal-picks">${reveal.picks.map((pick) =>
      `<div><span>${escapeHTML(pick.nick)}</span><b>${pick.asleep ? "-" : `${pick.p1}-${pick.p2}`}</b><em>${reveal.voided || !pick.settled ? "" : `+${pick.pts}`}</em></div>`
    ).join("")}</div>
  </div>`;
}

/**
 * What a movement value MEANS: direction, magnitude, glyph and words.
 *
 * The screen and the export both ask this; neither works it out for itself.
 * The glyph carries the direction on its own, so the answer survives
 * greyscale, a colour-blind reader and a screenshot of a screenshot — colour
 * is confirmation here, never the message (A1).
 */
function movementMark(value) {
  const move = Number(value || 0);
  if (move > 0) return { dir: "up", magnitude: move, glyph: "\u25B2",
    label: `Up ${move} place${move === 1 ? "" : "s"}` };
  if (move < 0) return { dir: "down", magnitude: Math.abs(move), glyph: "\u25BC",
    label: `Down ${Math.abs(move)} place${Math.abs(move) === 1 ? "" : "s"}` };
  return { dir: "flat", magnitude: 0, glyph: "\u2013", label: "No change" };
}

/**
 * The movement a season row has to show, or null when it has none.
 *
 * `previousRank` is the worker's own record of whether a comparison exists at
 * all: it is null until a second window has completed, and null for a member
 * who was not in the previous table. That is the difference the screen and the
 * card both need. A zero WITH a previous rank is a real result — the player
 * held position — and reads as a dash. A zero WITHOUT one is not a result, and
 * reads as nothing at all: an empty cell says "no comparison yet", where a
 * dash would claim a player had held a position nobody has measured.
 *
 * Read, never derived. Both renderers ask this and neither works it out.
 */
const seasonMovement = (row) => (row?.previousRank == null ? null : Number(row.movement || 0));

function movementBadge(row) {
  const value = seasonMovement(row);
  // Nothing to compare against yet: no marker, and no badge holding its place.
  if (value == null) return "";
  const mark = movementMark(value);
  return `<span class="movement movement-${mark.dir}" role="img" aria-label="${mark.label}">${mark.glyph}</span>`;
}

/** Every competition a league plays, named. A mixed league is both, not the first. */
function leagueCompetitionNames(state) {
  const codes = Array.isArray(state?.competitions) && state.competitions.length
    ? state.competitions
    : [state?.competition || DEFAULT_COMPETITION];
  return codes.map((code) => competitionMeta(code).name).join(" + ");
}

/**
 * Who leads a week still in progress: everyone level on the top score, joined
 * as the winners are ("A & B"), so a tie is never broken by alphabet.
 */
function weekLeaders(round) {
  const table = round?.table || [];
  const pts = table[0]?.pts ?? 0;
  const names = table.filter((row) => (row.pts ?? 0) === pts).map((row) => row.nick).filter(Boolean).join(" & ");
  return { names, pts };
}

function winnerNames(round) {
  return (round?.winners || [])
    .map((winnerUid) => (round.table || []).find((row) => row.uid === winnerUid)?.nick)
    .filter(Boolean)
    .join(" & ");
}

const weekLabelFor = (period) => {
  const week = weekNumberFor(period);
  return week == null ? periodLabel(period) : `Week ${week}`;
};

/**
 * Panels already built, as DETACHED DOM NODES rather than HTML.
 *
 * A string cache still paid to reparse and re-lay-out the whole Season panel on
 * every "retained hit" — which is most of what made it expensive in the first
 * place. These are real elements: a hit moves the same node back into the
 * island, so the browser keeps the layout it already computed. Controls keep
 * working because every handler in this app is delegated from `document`.
 */
const RETAINED_PANEL_LIMIT = 8;
let retainedPanels = new Map();
let panelGeneration = 0;
let mountedKey = null;
/**
 * What the mounted panel is ABOUT — league, tab, week — held apart from the
 * truth stamp in its key. Newer truth for the same context is a refresh and the
 * panel stays up; a different tab or week is a different question, and the old
 * answer must not sit under the new one.
 */
let mountedContext = null;
const sameContext = (code, tab, period) =>
  mountedContext
  && mountedContext.code === code
  && mountedContext.tab === tab
  && String(mountedContext.period) === String(period);

/**
 * Per-league truth stamps. A single global stamp meant refreshing AAA changed
 * the key BBB's panel was filed under, so BBB's panel became unreachable — the
 * cache "survived" in the sense that nothing could ever find it again.
 */
let leagueStamps = new Map();
const stampFor = (code) => leagueStamps.get(code) ?? 0;
const bumpStamp = (code) => leagueStamps.set(code, stampFor(code) + 1);

function panelKey(tab, code = activeLeague, period = selectedPeriod) {
  const scope = tab === "matchday" ? period : "-";
  return `${code}|${stampFor(code)}|${tab}|${scope}`;
}

function retainPanel(key, node) {
  retainedPanels.set(key, node);
  // Bounded: the oldest goes when the map outgrows its limit.
  while (retainedPanels.size > RETAINED_PANEL_LIMIT) {
    retainedPanels.delete(retainedPanels.keys().next().value);
  }
}

function dropRetainedPanels(code = null) {
  if (!code) { retainedPanels = new Map(); mountedKey = null; return; }
  for (const key of [...retainedPanels.keys()]) {
    if (key.startsWith(`${code}|`)) retainedPanels.delete(key);
  }
  if (mountedKey?.startsWith(`${code}|`)) mountedKey = null;
}

/**
 * A retained Season panel is the same DOM node it was when it left — including
 * an opened cabinet. The cabinet is collapsed on every visit, so close it on
 * the way back in.
 */
function collapseCabinets(root) {
  for (const fold of root?.querySelectorAll?.("details[data-cabinet-fold][open]") || []) fold.open = false;
}

function resultsNode() {
  return document.querySelector("[data-league-results]");
}

/** The Season panel, in bounded stages. Each is small enough to paint between. */
function seasonStages(state, isOwner) {
  return [
    ["cabinet", () => trophyCabinet(state)],
    ["standings", () => seasonTableHtml(state, isOwner)],
    // Immediately under the table it exports, and above the mates' sections —
    // a share control at the bottom of a long page is a control nobody finds.
    ["share", () => `<div class="season-share">${shareIconButton(state, "season")}</div>`],
    // No month calendar. It cost 8,185 characters and 3.5 seconds of
    // synchronous build to duplicate navigation the Weekly League dropdown
    // already owns. No data is lost — every week is still reachable there.
    ["reveals", () => leagueRevealsHtml(state)],
  ];
}

/**
 * Builds a panel into `panel`, one bounded stage at a time, yielding through a
 * real paint between each so no single chunk owns the main thread. The capture
 * is re-checked before building, before inserting and before caching every
 * stage — a pill switch part way through must abandon, not finish into the
 * wrong league's node or file itself under the wrong key.
 */
async function fillPanelProgressively(panel, capture) {
  const { state, isOwner, tab, stale } = capture;
  if (tab === "matchday") {
    // Small by construction: at most a status line and a rostrum, then one table.
    const html = !roundState
      ? pulsingStatus(`Loading ${escapeHTML(weekLabelFor(capture.period))}…`)
      : roundState.error
        ? `<div class="empty"><strong>${escapeHTML(roundState.error)}</strong></div>`
        : `${weekStatusLine(roundState, state)}${weekPodium(roundState)}${roundTableHtml(roundState)}<div class="season-share">${shareIconButton(state, "weekly")}</div>`;
    traceTap("chunk", { stage: "week", chars: html.length });
    panel.insertAdjacentHTML("beforeend", html);
    // v1.8 §6: the completed-week result has now rendered. If it is a fully
    // settled week the player took part in, this is the only place the rating
    // request becomes eligible (after a stability delay, at most once).
    if (roundState && roundState.complete) scheduleRoundReview(roundState);
    return true;
  }
  if (!leagueSupportsRounds(state)) {
    panel.insertAdjacentHTML("beforeend", state && !state.error
      ? `${seasonTableHtml(state, isOwner)}${leagueRevealsHtml(state)}`
      : "");
    return true;
  }
  for (const [name, build] of seasonStages(state, isOwner)) {
    if (stale()) { traceTap("panel-discarded", { tab, reason: `before-${name}` }); return false; }
    const t0 = performance.now();
    const html = build();
    const built = performance.now() - t0;
    if (stale()) { traceTap("panel-discarded", { tab, reason: `after-build-${name}` }); return false; }
    const t1 = performance.now();
    if (html) panel.insertAdjacentHTML("beforeend", html);
    traceTap("chunk", { stage: name, chars: html.length, build: +built.toFixed(1), insert: +(performance.now() - t1).toFixed(1) });
    await nextPaint();
  }
  return !stale();
}

/**
 * Puts the right panel in the island: the retained node if there is one, or a
 * new one built progressively behind a pulsing acknowledgement.
 */
async function showResultsPanel({ status } = {}) {
  const generation = ++panelGeneration;
  // Everything this job is about, captured now. Without it a pill switch part
  // way through could write AAA's panel into BBB's node, or file it under
  // BBB's key — one league's table under another's name, from its own cache.
  const code = activeLeague;
  const tab = leagueTab;
  const period = selectedPeriod;
  // The truth this job is building FROM. A refresh bumps the league's stamp, so
  // comparing it means an in-flight job building the old truth abandons itself
  // rather than finishing and re-entering the cache under a key nobody wants.
  const stamp = stampFor(code);
  const stale = () =>
    generation !== panelGeneration
    || code !== activeLeague
    || tab !== leagueTab
    || String(period) !== String(selectedPeriod)
    || stamp !== stampFor(code);

  const node = resultsNode();
  if (!node) return;
  const key = panelKey(tab, code, period);

  const retained = retainedPanels.get(key);
  if (retained) {
    // The SAME element goes back in. No parsing, no relayout of content the
    // browser has already measured.
    collapseCabinets(retained);
    node.replaceChildren(retained);
    mountedKey = key;
    mountedContext = { code, tab, period };
    syncShareLabel();
    traceTap("panel-retained-hit", { tab });
    return;
  }
  traceTap("panel-retained-miss", { tab });

  const showing = node.firstElementChild;
  // Valid ONLY if it answers the same question. A panel for another week is
  // not stale content to hold on to; it is the wrong table.
  const valid = showing
    && !showing.classList?.contains("view-loading")
    && sameContext(code, tab, period);
  if (!valid) {
    node.replaceChildren(pulsingNode(status ?? (tab === "season" ? "Loading season…"
      : `Loading ${weekLabelFor(period)}…`)));
    traceTap("results-shell-inserted", { tab });
  } else {
    traceTap("results-kept-visible", { tab });
  }
  await nextPaint();
  traceTap("results-shell-painted", { tab });
  if (stale()) { traceTap("panel-discarded", { tab, reason: "after-shell" }); return; }

  const state = leagueState;
  const panel = document.createElement("div");
  panel.className = "results-panel";
  // If something valid is already on screen it STAYS there while the
  // replacement is built offscreen — a refresh must never blank a table the
  // viewer is reading, and rebuilding in place makes the content height bounce.
  const holding = valid;
  if (!holding) node.replaceChildren(panel);
  traceTap("panel-build-start", { tab, holding: !!holding });
  const complete = await fillPanelProgressively(panel, {
    state, isOwner: state && !state.error && state.owner === uid(), tab, period, stale,
  });
  traceTap("panel-build-end", { tab, complete });
  if (!complete || stale()) return;

  retainPanel(key, panel);
  // One atomic swap when the whole panel is ready, so nothing disappears and
  // reappears in between.
  if (holding) {
    node.replaceChildren(panel);
    traceTap("panel-swapped", { tab });
  }
  mountedKey = key;
  mountedContext = { code, tab, period };
  syncShareLabel();
  traceTap("panel-painted", { tab });
}

const pulsingNode = (message) => {
  const el = document.createElement("p");
  el.className = "view-loading is-pulsing";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.textContent = message;
  return el;
};

/**
 * Called after every global render of the League view. Reattaching a retained
 * node is cheap and synchronous; anything else is built progressively, so a
 * global render never carries the cost of a Season panel.
 */
function mountResults() {
  if (currentView !== "league") return;
  const node = resultsNode();
  if (!node) return;
  const key = panelKey(leagueTab);
  if (mountedKey === key && node.firstElementChild) return;   // already right
  const retained = retainedPanels.get(key);
  if (retained) {
    collapseCabinets(retained);
    node.replaceChildren(retained);
    mountedKey = key;
    syncShareLabel();
    traceTap("panel-retained-hit", { tab: leagueTab, via: "render" });
    return;
  }
  showResultsPanel();
}

/**
 * The share button sits outside the island, so it has to be told. Left alone it
 * kept offering "Share Week 1 results" while Season was on screen — and now it
 * would also offer a result for a week that has not finished being played.
 */
function syncShareLabel() {
  for (const button of document.querySelectorAll("[data-export-league-table]")) {
    const { ready, loading, label, hidden } = shareCardState(button.dataset.shareSurface || undefined);
    button.hidden = !!hidden || (!ready && !loading);
    if (button.hidden) continue;
    // The control is an icon; the words are its accessible name, so they are
    // corrected here and never written into the button as text. The name and
    // the ability to act change together — a control that says it is ready
    // before it can act is worse than one that is honestly still loading.
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
    button.disabled = !ready;
    if (ready) {
      button.removeAttribute("aria-disabled");
      button.removeAttribute("aria-busy");
    } else {
      button.setAttribute("aria-disabled", "true");
      button.setAttribute("aria-busy", "true");
    }
  }
}

/** Marks the chosen segment in the same task as the tap. */
function markSegment(tab) {
  for (const seg of document.querySelectorAll("[data-round-tab]")) {
    const chosen = seg.dataset.roundTab === tab;
    seg.classList.toggle("active", chosen);
    seg.setAttribute("aria-selected", chosen ? "true" : "false");
  }
}

/**
 * A league-pill tap, acknowledged before anything heavy.
 *
 * It used to mark the pill and then call setActiveLeague() in the same task,
 * which calls the full global render() — so the browser could not show the
 * marked pill until a 3.9-second synchronous rebuild had finished. The mark and
 * the league's own results go up first, a real paint happens, and only then is
 * the rest of the switch allowed to run.
 */
async function switchLeaguePill(code) {
  if (!code || code === activeLeague) return;
  markLeaguePill(code);
  traceTap("pill-acknowledged", { code });

  // Identity moves with the pill, so nothing can paint one league's data under
  // another's name — including the panel job started below.
  closeWeeklyPicker();
  activeLeague = code;
  selectedPeriod = null;
  roundState = null;
  // The reveal holds other people's predictions, so it goes in the same
  // breath as the identity change rather than being left to be noticed later.
  forgetRevealState();
  if (activeLeague) localStorage.setItem(STORAGE.activeLeague, activeLeague);
  hydrateCachedLeague();
  // Straight after the season cache, so the reveal is in hand before the first
  // paint rather than behind the refresh below.
  hydrateRevealState();
  panelGeneration++;   // any in-flight panel job for the old league is void

  // The WHOLE league-specific card goes, not just the results. Swapping only
  // the island left BBB's pill active above AAA's name, code and host controls
  // — a worse lie than a slow screen, because it looks authoritative.
  const card = document.querySelector(".league-card");
  if (card) {
    const name = leagueNames[code] || leagueStates[code]?.name || code;
    card.replaceChildren(leagueCardShell(name, code));
    mountedKey = null;
    traceTap("pill-card-replaced", { code });
  }
  await nextPaint();
  traceTap("pill-acknowledged-painted", { code });

  // Now the rest: the full paint that carries this league's chrome, then its
  // single background refresh.
  if (code !== activeLeague) return;
  render();
  syncShareLabel();
  refreshLeague().then(async () => {
    if (code !== activeLeague) return;
    render();
    syncShareLabel();
    await revalidateRevealAfterSwitch(code);
  });
}

/**
 * The lightweight stand-in for a league card, shown between the pill tap and
 * the real chrome. It carries the new league's own name and code, so nothing on
 * screen ever belongs to the league just left.
 */
function leagueCardShell(name, code) {
  const wrap = document.createElement("div");
  const heading = document.createElement("h2");
  heading.textContent = name;
  const codeLine = document.createElement("div");
  codeLine.className = "league-code";
  codeLine.innerHTML = `<span>League code</span><strong>${escapeHTML(code)}</strong>`;
  wrap.append(heading, codeLine, pulsingNode("Loading league…"));
  return wrap;
}

/** Marks the chosen league pill in the same task as the tap. */
function markLeaguePill(code) {
  for (const pill of document.querySelectorAll("[data-league]")) {
    const chosen = pill.dataset.league === code;
    pill.classList.toggle("active", chosen);
    pill.setAttribute("aria-selected", chosen ? "true" : "false");
  }
}

function roundToggle() {
  const period = selectedPeriod ?? leagueState?.currentPeriod ?? currentPeriodKey();
  // The segment that opens the picker names the week the same way the picker
  // does — "Week 11", not "Tue 3 – Mon 9 Nov". Anything else reads as two
  // different controls.
  const week = weekNumberFor(period);
  const label = week == null ? periodLabel(period) : `Week ${week}`;
  // Two segments: Weekly ▾ · Season. Mates' Picks was the third until v1.7.1
  // moved the comparison onto the fixture card that raises the question.
  return `<div class="round-toggle" role="tablist">
    <button type="button" role="tab" class="round-seg${leagueTab === "matchday" ? " active" : ""}"
      aria-selected="${leagueTab === "matchday"}" aria-expanded="${matchdayPickerOpen}"
      data-round-tab="matchday" title="${escapeHTML(label)}">Weekly ▾</button>
    <button type="button" role="tab" class="round-seg${leagueTab === "season" ? " active" : ""}" aria-selected="${leagueTab === "season"}" data-round-tab="season">Season</button>
  </div>`;
}

/**
 * The Weekly League dropdown, opened and closed against its own container.
 *
 * It used to live in the rendered string, so opening it meant a global render —
 * the whole League screen rebuilt to reveal a list of weeks. The container is
 * always in the DOM and always stable; only its contents move.
 *
 * The built picker is retained as a real node keyed by league and fixture
 * revision, so reopening reattaches the same element rather than rebuilding it.
 */
let retainedPickers = new Map();
let pickerGeneration = 0;

// The current week is highlighted inside the picker, so it belongs in the key —
// otherwise the highlight goes stale as the week rolls over while the fixture
// revision stays the same.
const pickerKey = () =>
  [
    activeLeague,
    Object.values(fixtureRevisions).join(","),
    selectedPeriod ?? currentPeriodKey(),
    // The CURRENT week is highlighted separately from the SELECTED one, so a
    // rollover must invalidate the picker even when the selection has not moved.
    leagueState?.currentPeriod ?? "",
  ].join("|");

function pickerIsland() {
  return document.querySelector("[data-picker-island]");
}

function markPickerExpanded(open) {
  const seg = document.querySelector('[data-round-tab="matchday"]');
  if (seg) seg.setAttribute("aria-expanded", open ? "true" : "false");
}

/**
 * Opens or closes the dropdown in the tap's own task. No global render, no
 * request, and the scroller is not touched.
 */
async function toggleWeeklyPicker() {
  const generation = ++pickerGeneration;
  matchdayPickerOpen = !matchdayPickerOpen;
  markPickerExpanded(matchdayPickerOpen);
  traceTap("picker-toggled", { open: matchdayPickerOpen });

  const island = pickerIsland();
  if (!island) return;
  if (!matchdayPickerOpen) {
    island.replaceChildren();
    return;
  }

  const key = pickerKey();
  const retained = retainedPickers.get(key);
  if (retained) {
    island.replaceChildren(retained);
    // A detached node comes back with its scroller at zero, so a retained
    // picker needs anchoring exactly as much as a freshly built one.
    centreWeekStrip();
    traceTap("picker-retained-hit", {});
    return;
  }

  // Nothing to reveal yet: acknowledge, paint, then build.
  island.replaceChildren(pulsingNode("Loading weeks…"));
  traceTap("picker-shell-inserted", {});
  await nextPaint();
  // A close, a reopen, a league switch or a new week all void this job.
  if (generation !== pickerGeneration || !matchdayPickerOpen || key !== pickerKey()) {
    traceTap("picker-discarded", {});
    return;
  }

  const built = document.createElement("div");
  built.className = "picker-weeks";
  built.innerHTML = weekStrip(selectedPeriod ?? currentPeriodKey(), "data-round-md");
  retainedPickers.set(key, built);
  if (retainedPickers.size > 4) retainedPickers.delete(retainedPickers.keys().next().value);
  const target = pickerIsland();
  if (!target || !matchdayPickerOpen || generation !== pickerGeneration) {
    traceTap("picker-discarded", {});
    return;
  }
  target.replaceChildren(built);
  // The dropdown has never done this, which is why it opened on Week 1 in
  // March. It is the strip's own scrollLeft, so the page does not move.
  centreWeekStrip();
  traceTap("picker-built", { chars: built.innerHTML.length });
}

let weekSelectionGeneration = 0;

/**
 * Choosing a week from the Weekly League dropdown.
 *
 * The chip is marked and the picker shut in the caller's own task; the table
 * comes from that week's cache if there is one and from a pulsing
 * acknowledgement if there is not. Either way exactly one refresh runs — a
 * cache hit still revalidates, because the whole point of showing cached data
 * instantly is that something checks it afterwards.
 */
async function selectWeeklyPeriod(week) {
  const generation = ++weekSelectionGeneration;
  const code = activeLeague;
  selectedPeriod = week;
  leagueTab = "matchday";

  for (const chip of document.querySelectorAll("[data-round-md]")) {
    const chosen = chip.dataset.roundMd === week;
    chip.classList.toggle("is-selected", chosen);
    chip.setAttribute("aria-current", chosen ? "date" : "false");
  }
  closeWeeklyPicker();
  markSegment("matchday");

  // That week's own cached table, or nothing at all. Leaving the previous
  // week's roundState would paint last week's table under this week's heading.
  const cached = cachedRoundState(code, week);
  roundState = cached && !cached.error ? cached : null;
  traceTap("week-selected", { week, cached: !!cached });
  await showResultsPanel();

  await loadRoundState();
  // Only the week still selected, in the league still active, on the tab still
  // showing, from the newest selection, may touch the screen.
  if (generation !== weekSelectionGeneration
    || code !== activeLeague
    || leagueTab !== "matchday"
    || String(week) !== String(selectedPeriod)) {
    traceTap("week-selection-discarded", { week });
    return;
  }
  await showResultsPanel();
  syncShareLabel();
}

function closeWeeklyPicker() {
  if (!matchdayPickerOpen) return;
  pickerGeneration++;
  matchdayPickerOpen = false;
  markPickerExpanded(false);
  pickerIsland()?.replaceChildren();
}

function fixtureHasResult(match) {
  const result = match?.result;
  if (Array.isArray(result)) return result.length === 2 && result.every((value) => value != null);
  return result?.p1 != null && result?.p2 != null;
}

const PLACE_NUMBER = { gold: "1", silver: "2", bronze: "3" };

// One rostrum step. A shared place puts every name on the same widened step —
// there is no second step to demote anyone to, because the podium rules never
// award the place below a tie.
function podiumStep(place, entries) {
  return `<div class="podium-step podium-step-${place}${entries.length > 1 ? " podium-step-shared" : ""}">
    <div class="podium-label">
      <span class="podium-medal" aria-hidden="true">${PLACE_EMOJI[place]}</span>
      ${entries.map((entry) => `<span class="podium-name">${escapeHTML(entry.nick)}</span>`).join("")}
      <span class="podium-points">${countPhrase(entries[0].pts, "pts")}</span>
    </div>
    <div class="podium-block"><span>${PLACE_NUMBER[place]}</span></div>
  </div>`;
}

// The weekly podium as a three-step rostrum: winner on the tallest middle step,
// second to its left, third to its right. Steps are emitted gold-first so the
// reading order matches the result, and ordered visually in CSS. A place nobody
// reached simply has no step, so a two-player league renders two.
function podiumSteps(round) {
  const podium = round?.podium || [];
  if (!podium.length) return "";
  const steps = ["gold", "silver", "bronze"]
    .map((place) => [place, podium.filter((entry) => entry.place === place)])
    .filter(([, entries]) => entries.length)
    .map(([place, entries]) => podiumStep(place, entries))
    .join("");
  return `<div class="podium-steps" role="group" aria-label="Matchweek podium">${steps}</div>`;
}

/**
 * v1.8.1 (35): the week status card is gone. The league's current week is
 * described by the lock line above the panel (which now also says "final" or
 * "N fixtures pending"), so this repeats nothing for it. Any other week picked
 * from the dropdown has no lock line, so it gets one short line of its own —
 * "Week 12 · final" — or none when there is nothing settled to say.
 */
function weekStatusLine(round, state) {
  if (!round || round.period == null) return "";
  if (state?.currentPeriod != null && String(round.period) === String(state.currentPeriod)) return "";
  const word = weekStatusWord(round);
  return word ? `<p class="week-status">${escapeHTML(periodLabel(round.period))} · <span class="nowrap">${escapeHTML(word)}</span></p>` : "";
}

/** The rostrum, for a settled week only — all that survives of the card. */
function weekPodium(round) {
  return round?.complete ? podiumSteps(round) : "";
}

// --- D7: weekly movement arrows ---------------------------------------------
// The season table has always carried arrows; the weekly one did not, and a
// week is where the movement is actually felt. Everything below is DERIVED from
// data the panel already holds — the round table and its reveal — so it costs
// no request, stores no movement state, and two devices looking at the same
// week necessarily agree because they are computing the same thing.

/**
 * A settlement window: the slate fixtures sharing one scheduled kick-off.
 *
 * A window COMPLETES only when every fixture still in it is terminal — settled
 * or void. A POSTPONED fixture is not terminal and cannot block: it leaves its
 * original window outright, and when it is rescheduled its new kick-off puts it
 * in that window instead, with no special case needed here.
 */
function settlementWindows(reveal, slateIds = null, lookup = fixtureById) {
  const groups = new Map();
  for (const entry of reveal || []) {
    const id = String(entry?.id ?? "");
    if (!id) continue;
    if (slateIds && !slateIds.has(id)) continue;          // W8: slate-scoped
    const fixture = lookup(id);
    if (isPostponed(fixture)) continue;                   // W9: leaves the window
    const kickoff = entry.lockAt || fixture?.startAt || null;
    if (!kickoff) continue;
    const key = String(kickoff);
    if (!groups.has(key)) groups.set(key, { kickoff: key, entries: [] });
    groups.get(key).entries.push(entry);
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      complete: group.entries.length > 0
        && group.entries.every((entry) => entry.settled === true || entry.voided === true),
    }))
    .sort((a, b) => (Date.parse(a.kickoff) || 0) - (Date.parse(b.kickoff) || 0)
      || a.kickoff.localeCompare(b.kickoff));
}

/** What each player scored inside one window. A void fixture pays nobody. */
function windowPointsByUid(window) {
  const points = new Map();
  for (const entry of window?.entries || []) {
    if (entry.voided) continue;
    for (const pick of entry.picks || []) {
      points.set(pick.uid, (points.get(pick.uid) || 0) + Number(pick.pts || 0));
    }
  }
  return points;
}

/**
 * Movement per player for the weekly table: position now, against position
 * before the most recently COMPLETED window settled.
 *
 * One atomic update per window falls out of the definition rather than needing
 * to be arranged: fixtures in the same window settling minutes apart do not
 * change the answer until the LAST of them lands and the window completes (W2).
 * Before the first completed window there is no previous position to compare
 * with, so there are no arrows at all rather than a column of dashes (W5).
 */
function weeklyMovement(table, reveal, slateIds = null, lookup = fixtureById) {
  const rows = table || [];
  if (!rows.length) return new Map();
  const completed = settlementWindows(reveal, slateIds, lookup).filter((w) => w.complete);
  if (!completed.length) return new Map();                // W5
  const latest = completed[completed.length - 1];
  const scored = windowPointsByUid(latest);
  const current = sharedRankByUid(rows);
  // The same table minus the latest window — the position each player held the
  // moment before it completed. W6 needs nothing extra: when the final window is
  // the latest completed one, this keeps answering for the rest of the week.
  const previous = sharedRankByUid(rows.map((row) => ({
    uid: row.uid,
    pts: Number(row.pts || 0) - (scored.get(row.uid) || 0),
  })));
  const movement = new Map();
  for (const row of rows) {
    const before = previous.get(row.uid);
    const now = current.get(row.uid);
    movement.set(row.uid, before == null || now == null ? 0 : before - now);
  }
  return movement;
}

/**
 * A1 — shape plus words, never colour alone. The glyph differs per direction so
 * the arrow survives greyscale and colour blindness, and the label is a
 * sentence a screen reader can read out.
 */
function weeklyMovementBadge(value) {
  const move = Number(value || 0);
  if (move > 0) return `<span class="movement movement-up" role="img" aria-label="Up ${move} place${move === 1 ? "" : "s"}">▲</span>`;
  if (move < 0) return `<span class="movement movement-down" role="img" aria-label="Down ${Math.abs(move)} place${Math.abs(move) === 1 ? "" : "s"}">▼</span>`;
  return `<span class="movement movement-flat" role="img" aria-label="No change">–</span>`;
}

/**
 * The weekly rank a row is DRAWN with — points only, shared by ties, and the
 * same map weeklyMovement() ranks against.
 *
 * A worker that still sends index-based ranks is corrected here rather than
 * rendered against arrows computed a different way: a row must never move
 * position while showing a dash, or hold position while showing an arrow.
 */
const weeklyRanks = (table) => sharedRankByUid(table || []);

/**
 * The fixtures a round's movement is scoped to, or null for the whole reveal.
 *
 * Extracted because the export asks the same question. Two copies of this
 * would be two answers the moment a slate changed shape.
 */
const slateIdsOf = (round) => (round?.slate?.fixtureIds
  ? new Set(round.slate.fixtureIds.map(String))
  : null);

function roundTableHtml(round) {
  const awards = new Map((round.complete ? round.podium || [] : []).map((entry) => [entry.uid, entry.place]));
  const slateIds = slateIdsOf(round);
  const ranks = weeklyRanks(round.table);
  const movement = weeklyMovement(round.table, round.reveal, slateIds);
  return `<table class="table round-standings"><thead><tr><th>Player</th><th>Pts</th><th class="col-exact">Exact</th></tr></thead>
    <tbody>${(round.table || []).map((row, index) => {
      const place = awards.get(row.uid);
      const medal = place ? ` <span class="crown" aria-label="Matchweek ${place}">${PLACE_EMOJI[place]}</span>` : "";
      const move = movement.has(row.uid) ? weeklyMovementBadge(movement.get(row.uid)) : "";
      // The Season table's shape: the arrow FOLLOWS the name, in the slot at
      // the end of the player cell. Leading it made a left gutter that pushed
      // every name out of line and read as the row's most important fact.
      // v1.9: the viewer's own row is marked, so a results card that opens
      // this week's table lands with them findable at a glance.
      return `<tr${row.uid === uid() ? ' class="is-you"' : ""}><td class="player-cell"><span class="player-name">${ranks.get(row.uid) ?? index + 1}. ${escapeHTML(row.nick)}${medal}</span>${move}</td><td>${row.pts}</td><td class="col-exact">${row.exact}</td></tr>`;
    }).join("")}</tbody></table>`;
}

/**
 * A member's medals, from the worker when it sends them and from `wins` when it
 * does not — an older worker only ever knew about gold, so its `wins` IS the
 * gold count and the other two are honestly zero rather than absent.
 */
function podiumCounts(row) {
  const podiums = row?.podiums;
  if (podiums && typeof podiums === "object") {
    return { gold: podiums.gold || 0, silver: podiums.silver || 0, bronze: podiums.bronze || 0 };
  }
  return { gold: row?.wins || 0, silver: 0, bronze: 0 };
}

function seasonTableHtml(state, isOwner) {
  // v1.8.1: one line per member. The medal tally that sat under each name now
  // lives once, for the whole league, in the trophy cabinet above the table.
  return `<table class="table league-table"><thead><tr><th>Player</th><th></th><th>Pts</th><th class="col-exact">Exact</th>${isOwner ? "<th></th>" : ""}</tr></thead>
    <tbody>${(state.table || []).map((row, index) =>
      `<tr><td class="player-cell"><span class="player-name">${typeof pointsPlaces === "function" ? placeText(pointsPlaces(state.table).get(row.uid)?.rank || index + 1, !!pointsPlaces(state.table).get(row.uid)?.tied, { short: true }) : row.rank || index + 1}. ${escapeHTML(row.nick)}</span></td><td>${movementBadge(row)}</td><td>${row.pts}</td><td class="col-exact">${row.exact}</td>${isOwner ? `<td class="kick-cell">${row.uid && row.uid !== state.owner ? `<button class="kick-btn" type="button" data-kick-league="${state.code}" data-kick-uid="${escapeHTML(row.uid)}" aria-label="Remove ${escapeHTML(row.nick)}">×</button>` : ""}</td>` : ""}</tr>`
    ).join("")}</tbody></table>`;
}

// --- Mates' picks, on the fixture card that raises the question -----------


/**
 * The client's own read of a fixture's lock, in the SAME precedence the server
 * uses: an explicit lockAt first, its scheduled kick-off second, nothing if
 * neither parses.
 *
 * This clock has exactly one job — telling "not yet" apart from "we cannot say"
 * when an older worker sends no reveal field. It can never authorise showing a
 * prediction: the only thing that puts a pick on screen is the server having
 * sent it, and the server only sends it after its own gate has opened. A device
 * with a wrong clock sees the wrong caption, never somebody else's pick.
 */
function clientLockMs(fixture) {
  const parsed = Date.parse(fixture?.lockAt || fixture?.startAt || "");
  return Number.isFinite(parsed) ? parsed : NaN;
}

/**
 * The week's rank, with ties SHARING a place.
 *
 * The round table ranks positionally — two players on 23 points are 1 and 2 —
 * which is the right answer for a league table and the wrong one here, where
 * the same score has to read as the same standing.
 */
function sharedRankByUid(table) {
  const rows = table || [];
  return new Map(rows.map((row) => [
    row.uid,
    rows.filter((other) => Number(other.pts || 0) > Number(row.pts || 0)).length + 1,
  ]));
}

/**
 * Reveal order, per spec §6 and §9: you first and highlighted, then the week's
 * rank order with ties broken alphabetically, and anybody who never picked at
 * the bottom — present, honest, quietly brutal.
 */
function revealRows(entry, table, viewerUid) {
  const ranks = sharedRankByUid(table);
  return (entry?.picks || [])
    .map((pick) => ({
      ...pick,
      you: pick.uid === viewerUid,
      rank: ranks.get(pick.uid) ?? Number.MAX_SAFE_INTEGER,
    }))
    .sort((a, b) =>
      (a.you === b.you ? 0 : a.you ? -1 : 1)
      || (a.none === b.none ? 0 : a.none ? 1 : -1)
      || (a.rank - b.rank)
      || String(a.nick || "").localeCompare(String(b.nick || "")));
}

/**
 * What ONE fixture is showing, decided here rather than in the markup.
 *
 * `revealed` is the server's answer and the only one that can put predictions
 * on screen. The client's own clock picks the treatment — and, when a worker
 * too old to send a reveal field answers, tells the difference between "not yet"
 * and "we cannot say", which are very different things to show a viewer.
 */
function matesFixtureView(fixture, entry, table, viewerUid) {
  const lockMs = clientLockMs(fixture);
  const passed = Number.isFinite(lockMs) && Date.now() >= lockMs;
  if (!entry) {
    // Pre-kick-off this is simply a fixture we have nothing to say about yet.
    // After kick-off it means the answer did not carry picks at all.
    return { state: passed ? "unavailable" : "locked", rows: [], lockedIn: 0, eligible: 0 };
  }
  if (!entry.revealed) {
    return { state: "locked", rows: [], lockedIn: entry.lockedIn || 0, eligible: entry.eligible || 0 };
  }
  const rows = revealRows(entry, table, viewerUid);
  return {
    state: entry.settled ? "settled" : entry.voided ? "voided" : "revealed",
    rows,
    lockedIn: entry.lockedIn || 0,
    eligible: entry.eligible || 0,
    result: entry.result || null,
    others: rows.filter((row) => !row.you).length,
  };
}

const MATES_STATE_LINE = {
  locked: "Mates' picks reveal at kick-off",
  revealed: "Kicked off · Picks revealed",
  settled: "Picks & points",
  voided: "Void — no points",
  // A worker too old to send the reveal field. The state line stays factual —
  // the fixture HAS kicked off — and the sentence explaining why there is
  // nothing under it belongs in the body, not shouted in small caps.
  unavailable: "Kicked off",
};
// Spec §10: never an error, never a stale or invented pick — just an honest
// "we cannot say right now".
const MATES_UNAVAILABLE = "Picks unavailable — refresh or update the app.";

function matesPickCell(row) {
  if (row.none) return `<span class="mates-pick is-none">No pick</span>`;
  return `<span class="mates-pick">${row.p1}-${row.p2}</span>`;
}

function matesPointsCell(row, card) {
  if (card.state !== "settled" || row.pts == null) return "";
  return `<span class="mates-pts${row.exact ? " is-exact" : ""}">+${row.pts}</span>`;
}

function matesRow(row, card) {
  return `<li class="mates-row${row.you ? " is-you" : ""}${row.none ? " is-none" : ""}">
    <span class="mates-nick">${escapeHTML(row.nick)}${row.you ? ` <em>you</em>` : ""}</span>
    ${matesPickCell(row)}${matesPointsCell(row, card)}
  </li>`;
}

/**
 * Every league member, always (build 54, Adam 5 Dec: "Show all N" is gone).
 *
 * The server sends every eligible member once the gate has opened, and
 * revealRows orders them: you first, then everyone with a pick, then the
 * "No pick" players (greyed) at the bottom. The list is part of the page, so the
 * whole screen scrolls; there is no inner scroll box and nothing held back.
 */
function matesRowList(card) {
  return `<ul class="mates-rows" data-mates-rows>${card.rows.map((row) => matesRow(row, card)).join("")}</ul>`;
}

function matesCardBody(card, viewerPicked) {
  if (card.state === "unavailable") {
    return `<p class="mates-empty">${MATES_UNAVAILABLE}</p>`;
  }
  if (card.state === "locked") {
    // Spec §6: the pre-kick-off empty state reassures rather than looking broken.
    const line = viewerPicked
      ? "Your pick is locked. Mates' picks reveal at kick-off."
      : "Mates' picks reveal at kick-off.";
    return `<p class="mates-empty">${line}</p>
      <p class="mates-count">${card.lockedIn} of ${card.eligible} locked in</p>`;
  }
  if (!card.rows.length || !card.others) {
    return `${card.rows.length ? matesRowList(card) : ""}<p class="mates-empty">No mate picks for this fixture.</p>`;
  }
  return matesRowList(card);
}


/**
 * D6 — the pre-publication empty state. The member is told what is happening;
 * the host is told the same thing and handed the control that ends it, because
 * they are the only person who can.
 */

/**
 * A section the viewer opens when they want it.
 *
 * Both of the Season page's long lists arrive collapsed. Expansion is a DOM
 * edit against the section already on screen — no render, no rebuild of the
 * page around it — so the scroll position is exactly where the finger left it,
 * and the expensive markup is not built until somebody asks for it.
 */
const seasonOpenSections = new Set();

const seasonSectionKey = (name) => `${activeLeague || ""}:${name}`;

const seasonSectionOpen = (name) => seasonOpenSections.has(seasonSectionKey(name));

function seasonSection(name, title, build) {
  const open = seasonSectionOpen(name);
  const id = `season-${name}`;
  return `<section class="season-fold${open ? " is-open" : ""}" data-season-fold="${escapeHTML(name)}">
    <button type="button" class="season-fold-head" data-season-toggle="${escapeHTML(name)}"
      aria-expanded="${open ? "true" : "false"}" aria-controls="${id}">
      <span>${escapeHTML(title)}</span>
      <span class="season-fold-chev" aria-hidden="true">${open ? "\u25b4" : "\u25be"}</span>
    </button>
    <div class="season-fold-body" id="${id}" data-season-fold-body="${escapeHTML(name)}">${
      open ? build() : ""}</div>
  </section>`;
}

/** Mounts or unmounts one section against the live DOM. */
function toggleSeasonSection(name) {
  const section = document.querySelector(`[data-season-fold="${CSS.escape(name)}"]`);
  const head = section?.querySelector("[data-season-toggle]");
  const body = section?.querySelector("[data-season-fold-body]");
  if (!section || !head || !body) return;
  const key = seasonSectionKey(name);
  const opening = !seasonOpenSections.has(key);
  if (opening) seasonOpenSections.add(key);
  else seasonOpenSections.delete(key);
  // Built on first expansion, not on every paint of the page behind it.
  body.innerHTML = opening ? (SEASON_SECTIONS[name]?.(leagueState) ?? "") : "";
  section.classList.toggle("is-open", opening);
  head.setAttribute("aria-expanded", opening ? "true" : "false");
  const chev = head.querySelector(".season-fold-chev");
  if (chev) chev.textContent = opening ? "\u25b4" : "\u25be";
}

function leagueRevealsHtml(state) {
  return seasonSection("reveals", "Mates' results and scoring", () => revealsListHtml(state));
}

/** The reveal cards themselves, built only when the section is opened. */
function revealsListHtml(state) {
  return (state?.reveals || []).length
    ? state.reveals.slice(0, 8).map(revealCard).join("")
    : `<p class="muted">Picks reveal here after kick-off.</p>`;
}

// One place that knows how to build each foldable section, so an expansion
// against the live DOM produces exactly what a first paint would have.
const SEASON_SECTIONS = {
  reveals: (state) => revealsListHtml(state),
  weeks: (state) => cabinetWeeksHtml(state),
};

function whatsappUrlFor(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// A link a mate can actually open. On the web that is wherever this copy of the
// app is hosted; in the native shell it has to be the public site, which also
// universal-links straight back into the app.
function inviteLinkFor(code) {
  const base = isNativeApp() ? WEB_BASE : `${location.origin}${location.pathname}`;
  return `${base}?league=${code}`;
}

// Native shells go through @capacitor/share (a real UIActivityViewController).
// navigator.share exists inside WKWebView but rejects with a bare TypeError for
// anything it dislikes — notably our premoracle:// URLs — and that rejection is
// invisible to the user. The web build keeps using navigator.share unchanged.
async function openShareSheet({ title, text, url }) {
  if (isNativeApp()) {
    const share = window.Capacitor?.Plugins?.Share;
    if (share) {
      await share.share({ title, text, url, dialogTitle: title });
      return true;
    }
  }
  if (navigator.share) {
    await navigator.share(url ? { title, text, url } : { title, text });
    return true;
  }
  return false;
}

// Share, and fall back to the WhatsApp web hand-off if the sheet is unavailable
// or fails. A user dismissing the sheet is not a failure — it must not then
// bounce them into WhatsApp.
async function shareOrWhatsApp({ title, text, url }) {
  try {
    if (await openShareSheet({ title, text, url })) return;
  } catch (error) {
    if (error?.name === "AbortError" || /cancel/i.test(error?.message || "")) return;
  }
  location.href = whatsappUrlFor(text);
}

/**
 * The same thing, but with NOTHING awaited before the share call.
 *
 * iOS only lets a web page raise the share sheet from inside the tap that asked
 * for it. An `await` — even on an already-resolved promise — ends that tap as
 * far as WKWebView is concerned, and the sheet is silently refused. So this
 * takes its arguments ready-made, reaches the plugin synchronously, and does all
 * of its waiting afterwards, on the promise the tap already started.
 */
function shareNow({ title, text, url }) {
  const plugin = isNativeApp() ? window.Capacitor?.Plugins?.Share : null;
  let opening = null;
  if (plugin) opening = plugin.share({ title, text, url, dialogTitle: title });
  else if (navigator.share) opening = navigator.share(url ? { title, text, url } : { title, text });
  // The outcome, for a caller that needs to know (the share-after-save prompt):
  // "shared" only when the sheet itself says it completed. A hand-off to the
  // WhatsApp page is not known to have shared anything, so it is not "shared".
  if (!opening) { location.href = whatsappUrlFor(text); return Promise.resolve("handed-off"); }
  return opening.then(() => "shared", (error) => {
    // Dismissing the sheet is an answer, not a failure.
    if (error?.name === "AbortError" || /cancel/i.test(error?.message || "")) return "cancelled";
    location.href = whatsappUrlFor(text);
    return "handed-off";
  });
}

/** The invite text for a league. Pure, so it can be built inside the tap. */
function leagueInvite(code) {
  const url = inviteLinkFor(code);
  return { title: "Prem Oracle", url, text: `Join my Prem Oracle league ${code} on the web or in the app: ${url}` };
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function fitText(ctx, text, maxWidth, fontFactory, maxSize, minSize) {
  let size = maxSize;
  do {
    ctx.font = fontFactory(size);
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 2;
  } while (size >= minSize);
  ctx.font = fontFactory(minSize);
  return minSize;
}

/**
 * --- Share cards ---------------------------------------------------------
 *
 * Two PNGs, drawn on a canvas from the panels already on screen: the settled
 * matchweek result, and the season table. Nothing here fetches. Every number,
 * name and medal comes from `leagueState` / `roundState` — the same objects the
 * retained panels were built from — because a share that cost a KV read would
 * put the price of showing off on every league in the app.
 */
const CARD_W = 1080;
const CARD_PAD = 64;
const CARD = {
  bg: "#180020",
  brand: "#38003C",
  green: "#00FF87",
  ink: "#FFFFFF",
  muted: "#B79FC0",
  faint: "rgba(255, 255, 255, .30)",
  row: "#26002E",
  rowAlt: "#2E0038",
  line: "rgba(255, 255, 255, .10)",
  rise: "#00FF87",
  fall: "#FF6B7A",
  gold: "#FFC94A",
  goldWash: "rgba(255, 201, 74, .13)",
  goldEdge: "rgba(255, 201, 74, .45)",
  silver: "#D8DCE6",
  bronze: "#D79A66",
};
const CARD_HEAD_H = 190;
const CARD_HERO_H = 220;
// The hero compacts when the table needs the room, and no further: below this
// the eyebrow, the champion and the state line stop being a hero and become a
// caption. It is a floor on a calculation, not a cutoff at a member count.
const CARD_HERO_MIN = 150;
// One straight line under a row, the full width of the table.
const CARD_RULE_H = 2;
// The most air a page will put between its headings and its first row.
const CARD_TABLE_LEAD = 40;
// The air between a name and the movement marker that follows it.
const CARD_MOVE_GAP = 10;
const CARD_TABLE_HEAD_H = 56;
const CARD_ROW_H = 74;
// The floors Sol set for an exported table, in post-transform pixels: names,
// ranks and points at 18, the secondary figures and honours at 15. They are
// floors, not suggestions — nothing below this is legible in the preview a
// group chat renders, which is where these cards are actually read.
const CARD_TYPE_FLOOR = 18;
const CARD_SECOND_FLOOR = 15;
// The shortest row that can hold an 18px line with air above and below it.
const CARD_MIN_ROW = 32;
// A name column narrower than this is not a name, it is an initial.
const CARD_MIN_NAME = 104;
// The season table's own limit, independent of what the frame could fit. Twenty
// rows is a page somebody reads; the geometry alone would allow forty-four.
const CARD_SEASON_MAX_ROWS = 20;
// The row height a two-line Player cell needs. The cap above keeps every
// season row above it; the tests hold that true.
const CARD_ROW_TWO_LINE = 62;
// The season row carries an honours line under the name, so it is taller.
const CARD_SEASON_ROW_H = 92;
const CARD_FOOT_H = 200;
const CARD_GAP = 28;

const cardFont = (weight, size) => `${weight} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

const cardDate = () =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" })
    .format(new Date());

const sentenceCase = (value) => `${String(value).charAt(0).toUpperCase()}${String(value).slice(1)}`;

/** A name too long for its column is cut, not spilled over the points. */
function ellipsise(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = String(text);
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
}

function drawFitted(ctx, text, x, y, maxWidth, { weight = 900, max = 48, min = 28, colour = CARD.ink, align = "left", keep = "" } = {}) {
  ctx.textAlign = align;
  ctx.fillStyle = colour;
  fitText(ctx, `${text}${keep}`, maxWidth, (size) => cardFont(weight, size), max, min);
  // `keep` (E2: a podium's " +3") is never cut: only the text before it is.
  const shown = keep ? `${ellipsise(ctx, text, maxWidth - ctx.measureText(keep).width)}${keep}` : ellipsise(ctx, text, maxWidth);
  ctx.fillText(shown, x, y);
  // What was actually drawn, so a marker can sit beside the name rather than
  // beside where a full-length name would have ended.
  const drawn = ctx.measureText(shown).width;
  ctx.textAlign = "left";
  return drawn;
}

/**
 * Both exports are 1080x1920 PORTRAIT, 9:16, every time.
 *
 * A square cropped cleanly in a group chat, but it bought that at the cost of
 * the thing being shared: a league table is a tall list, and squeezing one into
 * a square meant shorter rows, smaller type and — past twenty-odd members —
 * splitting a single table across several pictures. Portrait is the shape the
 * content already is, and it is the shape a phone screen already is.
 *
 * Fixed, not derived from the device: everyone who receives the picture gets
 * the same picture. The design is still drawn in 1080-wide units; the extra
 * height is spent on breathing room and on not paginating.
 */
const CARD_W_PX = 1080;
const CARD_H_PX = 1920;
// Build 46 · 29/30: the nudge and result cards are 4:5, which WhatsApp and
// iMessage show whole (9:16 was cropped, cutting the header and the footer).
const CARD_H_45 = 1350;

/**
 * The row height and type sizes a table of `rows` can have inside the square.
 *
 * The complete table always fits: rows shrink, then type shrinks with them, and
 * the honours sub-line drops out when a row is too short to carry it. Nothing
 * is ever dropped from the table itself — a truncated league table is not a
 * smaller version of the card, it is a different and dishonest one.
 */
/**
 * How a table fits inside the square: how many PAGES it needs, how tall its
 * rows are, and how big its type is.
 *
 * One linear vertical list, always. Side-by-side columns fitted more members
 * into a square, but a league table read down two columns is not a league
 * table — it is two, and the reader has to work out that the right-hand list
 * continues the left. So when the members will not fit one readable square,
 * the export becomes several squares, in rank order, each a complete page of
 * one list. Nothing is truncated and nothing is shrunk below the floors.
 */
function cardRowMetrics(rows, { chrome, base, min = CARD_MIN_ROW, maxPerPage = Infinity }) {
  const available = Math.max(0, CARD_H_PX - chrome);
  // What the frame can hold, and what the CARD is willing to hold. The season
  // table caps itself at twenty a page: the geometry would take forty-four, but
  // forty-four rows of a season table is a spreadsheet, not something anyone
  // reads on a phone.
  const perPage = Math.max(1, Math.min(maxPerPage, Math.floor(available / min)));
  const pages = rows > 0 ? Math.ceil(rows / perPage) : 1;
  // Evened out, so a two-page export is not seventeen rows and one — and then
  // held to the cap, because balancing must never push a page over it.
  const rowsPerPage = rows > 0 ? Math.min(perPage, Math.ceil(rows / pages)) : 0;
  const fitted = rowsPerPage > 0 ? available / rowsPerPage : base;
  const rowH = Math.max(min, Math.min(base, fitted));
  const scale = Math.min(1, rowH / base);
  // A roomy row still carries honours on their own baseline; a compressed one
  // carries a compact tally beside a narrowed name. Neither ever drops them.
  // A season row is a two-line Player cell: name, then tally. The twenty-row
  // cap is what makes that unconditional — this is the height it needs, kept
  // as a check rather than as a branch nothing takes.
  const twoLine = rowH >= CARD_ROW_TWO_LINE;
  return {
    pages,
    rowsPerPage,
    rowH,
    // A page always fills the portrait frame. The header sits flush at the
    // top and the footer flush at the bottom; the slack is breathing room
    // around the table, not a dark band above the brand.
    contentHeight: CARD_H_PX,
    tableHeight: CARD_TABLE_HEAD_H + rowsPerPage * rowH,
    name: Math.max(CARD_TYPE_FLOOR, Math.round(34 * scale)),
    number: Math.max(CARD_TYPE_FLOOR, Math.round(30 * scale)),
    points: Math.max(CARD_TYPE_FLOOR, Math.round(34 * scale)),
    second: Math.max(CARD_SECOND_FLOOR, Math.round(30 * scale)),
    twoLine,
    honoursSize: twoLine
      ? Math.max(CARD_SECOND_FLOOR, Math.min(24, Math.round(rowH * 0.333)))
      : Math.max(CARD_SECOND_FLOOR, Math.round(rowH * 0.42)),
    // Where the two baselines sit inside a row that carries both.
    nameDy: -Math.round(rowH * 0.055),
    honoursDy: Math.round(rowH * 0.42),
  };
}

/**
 * The weekly card's hero height and its table's shape, solved together.
 *
 * A weekly card carries a hero the season card does not, and that hero was a
 * fixed 220px — which is why eleven members split into two attachments while
 * the same eleven fitted one season square. The hero is generous when the
 * table leaves room for it and compact when the table needs the room, down to
 * a floor where it still reads.
 *
 * Nothing here is a member count. The hero is whatever is left after a table
 * drawn at the row floor, bounded; the table is then measured against it; and
 * a card that ends up paged re-sizes its hero for the rows ONE page actually
 * carries rather than for the whole membership.
 */
function weeklyCardGeometry(rows) {
  const fixed = CARD_HEAD_H + CARD_GAP + CARD_GAP + CARD_TABLE_HEAD_H + CARD_GAP + CARD_FOOT_H;
  const heroFor = (count) => Math.max(CARD_HERO_MIN,
    Math.min(CARD_HERO_H, CARD_H_PX - fixed - count * CARD_MIN_ROW));
  let hero = heroFor(rows);
  let m = cardRowMetrics(rows, { chrome: fixed + hero, base: CARD_ROW_H });
  if (m.pages > 1) {
    hero = heroFor(m.rowsPerPage);
    m = cardRowMetrics(rows, { chrome: fixed + hero, base: CARD_ROW_H });
  }
  return { hero, chrome: fixed + hero, m };
}

/**
 * Where the table starts on a portrait page.
 *
 * The header is flush to the top and the footer flush to the bottom; whatever
 * height is left over is split evenly above and below the table, so a
 * six-member card is a roomy card rather than a small card in a large dark
 * frame. A full page centres on nothing, because there is nothing spare.
 */
/**
 * Where the table starts.
 *
 * Centred in the room left over, unless the caller caps the lead. The season
 * card caps it: centring put two hundred pixels of nothing between the heading
 * and the first row of a short table, which read as a gap rather than as air.
 * The weekly card does NOT cap it — its composition is accepted as it stands,
 * and its hero already spends the slack a short table would otherwise leave.
 */
function cardTableTop(after, tableHeight, lead = Infinity) {
  const room = CARD_H_PX - CARD_FOOT_H - CARD_GAP - after;
  return after + Math.min(lead, Math.max(0, (room - tableHeight) / 2));
}

/** The members on one page, in rank order, each appearing on exactly one. */
const cardPageRows = (rows, page, m) => rows.slice(page * m.rowsPerPage, (page + 1) * m.rowsPerPage);

/** "Page 2 of 3" — only when there is more than one, so a single card is silent. */
const cardPageLabel = (page, pages) => (pages > 1 ? `Page ${page + 1} of ${pages}` : "");




function cardCanvas(contentHeight, { background = CARD.bg, height = CARD_H_PX } = {}) {
  // Build 46: `height` lets the nudge and result cards be 4:5 (1080×1350); every
  // other card keeps the 1080×1920 portrait frame.
  const H = height;
  const canvas = document.createElement("canvas");
  canvas.width = CARD_W_PX;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  // v1.10 E: a [top, bottom] pair is a vertical gradient over the whole frame.
  if (Array.isArray(background) && ctx.createLinearGradient) {
    const wash = ctx.createLinearGradient(0, 0, 0, H);
    wash.addColorStop(0, background[0]);
    wash.addColorStop(1, background[1]);
    ctx.fillStyle = wash;
  } else {
    ctx.fillStyle = Array.isArray(background) ? background[0] : background;
  }
  ctx.fillRect(0, 0, CARD_W_PX, H);
  // Centre the 1080-wide design in the portrait frame. k is 1 for anything that
  // already fits — which, with 1920 to spend, is every table the geometry lets
  // onto a page — so the scale is a guard rather than the adaptation.
  const k = Math.min(1, H / Math.max(contentHeight, 1));
  if (ctx.setTransform) {
    ctx.setTransform(k, 0, 0, k, (CARD_W_PX - CARD_W * k) / 2, (H - contentHeight * k) / 2);
  }
  return { canvas, ctx, scale: k };
}

function drawCardHeader(ctx, league, line, page = "") {
  ctx.fillStyle = CARD.brand;
  ctx.fillRect(0, 0, CARD_W, CARD_HEAD_H - 8);
  ctx.fillStyle = CARD.green;
  ctx.fillRect(0, CARD_HEAD_H - 8, CARD_W, 8);
  ctx.fillStyle = CARD.green;
  ctx.font = cardFont(900, 30);
  ctx.fillText("PREM ORACLE", CARD_PAD, 62);
  drawFitted(ctx, league, CARD_PAD, 124, CARD_W - CARD_PAD * 2, { max: 60, min: 34 });
  ctx.fillStyle = CARD.muted;
  ctx.font = cardFont(800, 28);
  ctx.fillText(line, CARD_PAD, 166);
  // A page of a multi-page export says so, on the page itself — a reader who
  // is sent three squares needs to know they are three of one thing.
  if (page) {
    ctx.textAlign = "right";
    ctx.fillStyle = CARD.green;
    ctx.font = cardFont(900, 26);
    ctx.fillText(page, CARD_W - CARD_PAD, 166);
    ctx.textAlign = "left";
  }
}

// The winner, once, in gold — the one thing a mate should read from across the
// room before they read anything else.
function drawCardHero(ctx, y, model, height = CARD_HERO_H) {
  const centre = CARD_W / 2;
  const claimed = !!model.heroName;
  // Everything inside is placed as a proportion of the height it was given, so
  // a compacted hero is the same hero, smaller — not a clipped one.
  const at = (share) => y + Math.round(height * share);
  const scale = height / CARD_HERO_H;
  roundedRect(ctx, CARD_PAD, y, CARD_W - CARD_PAD * 2, height, 26);
  ctx.fillStyle = claimed ? CARD.goldWash : CARD.row;
  ctx.fill();
  ctx.strokeStyle = claimed ? CARD.goldEdge : CARD.line;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = CARD.muted;
  ctx.font = cardFont(800, Math.max(20, Math.round(26 * scale)));
  ctx.fillText(model.heroEyebrow, centre, at(0.2545));
  // A not-started week names nobody, so it draws nobody — and no trophy either.
  // A floating cup above an empty name is a winner claim made in a picture
  // instead of in words, which is the harder one to argue with.
  if (model.heroName) {
    ctx.textAlign = "left";
    drawFitted(ctx, `🏆 ${model.heroName}`, centre, at(0.609), CARD_W - CARD_PAD * 2 - 72,
      { max: Math.max(40, Math.round(72 * scale)), min: 32, colour: CARD.gold, align: "center" });
  }
  ctx.textAlign = "center";
  ctx.fillStyle = CARD.ink;
  ctx.font = cardFont(800, Math.max(22, Math.round((model.heroName ? 30 : 40) * scale)));
  // With no name the state line is the whole hero, so it sits where the name
  // would have been rather than under a gap.
  ctx.fillText(model.heroLine, centre, at(model.heroName ? 0.836 : 0.636));
  ctx.textAlign = "left";
}


// PLAYER | MOVE | EXACT | PTS.
//
// `player` is where the Player CELL ends — not where the next column starts.
// The name and the medal tally both live inside it, on one line, and `split`
// is the rule drawn at its edge so neither can read as a movement or a score.
// `move` is a CENTRE: a narrow column of markers reads as a column only if
// every marker in it shares an axis, whatever its magnitude.
const CARD_COL = { rank: 112, name: 168, player: 600, split: 620, move: 668,
  exact: 800, pts: 925, medal: 995 };

/**
 * The rule at the edge of the Player cell.
 *
 * A season row carries a medal tally beside the name. Without a boundary the
 * eye has only whitespace to tell it the tally belongs to the player rather
 * than to the column after it — and a loose bronze count reads as a number
 * that was scored rather than a medal that was won.
 */
function drawCardCellSplit(ctx, y, height) {
  ctx.fillStyle = CARD.line;
  ctx.fillRect(CARD_COL.split, y, 2, height);
}

/**
 * Whether any row moved. A MOVE heading over a column of nothing (no
 * comparison yet) or of dashes only (nobody moved) is a column with nothing
 * to say, so the card leaves it out — on every page alike.
 */
const cardHasMovement = (rows) => (rows || []).some((row) => row.movement != null && Number(row.movement) !== 0);

function drawCardTableHead(ctx, y, { move = true } = {}) {
  ctx.fillStyle = CARD.muted;
  ctx.font = cardFont(800, 22);
  ctx.fillText("PLAYER", CARD_COL.name, y + 36);
  // Centred on its own column, over the markers it names.
  ctx.textAlign = "center";
  if (move) ctx.fillText("MOVE", CARD_COL.move, y + 36);
  ctx.textAlign = "right";
  ctx.fillText("EXACT", CARD_COL.exact, y + 36);
  ctx.fillText("PTS", CARD_COL.pts, y + 36);
  ctx.textAlign = "left";
  ctx.fillStyle = CARD.line;
  ctx.fillRect(CARD_PAD, y + CARD_TABLE_HEAD_H - 10, CARD_W - CARD_PAD * 2, 2);
}

/**
 * A weekly row's background and its divider.
 *
 * The season card keeps its rounded plates. The weekly card does not: a
 * rounded plate's edge CURVES where the name column is and runs straight
 * across the points column, so the boundary between two rows reads as two
 * different lines at two different heights. This draws one flat band and one
 * straight rule, once, from the row itself — the same y, the same thickness
 * and the same colour at every x from the table's left edge to its right.
 */
function drawWeeklyRowBand(ctx, y, height, place) {
  if (!place) return;
  ctx.fillStyle = CARD.goldWash;
  ctx.fillRect(CARD_PAD, y, CARD_W - CARD_PAD * 2, height);
}

/** The divider. One rect, full table width, constant everywhere. */
function drawCardRowRule(ctx, y) {
  ctx.fillStyle = CARD.line;
  ctx.fillRect(CARD_PAD, Math.round(y), CARD_W - CARD_PAD * 2, CARD_RULE_H);
}

function drawCardRowPlate(ctx, y, height, index, place) {
  roundedRect(ctx, CARD_PAD, y, CARD_W - CARD_PAD * 2, height - 10, 16);
  ctx.fillStyle = place ? CARD.goldWash : index % 2 ? CARD.rowAlt : CARD.row;
  ctx.fill();
  if (!place) return;
  ctx.strokeStyle = CARD.goldEdge;
  ctx.lineWidth = 2;
  ctx.stroke();
}

/** The three medals under a season name, zeros softly muted rather than hidden. */
/**
 * Every member's gold, silver and bronze, always.
 *
 * They used to be dropped when a big table compressed the rows, which quietly
 * made the export of a thirty-person league a different document from the
 * export of a six-person one. M9 asks for the complete table, and honours are
 * part of the table. A short row gets a COMPACT tally on the same baseline
 * instead of a second line — smaller, never absent.
 */
/** How wide a tally will be, so it can be placed instead of hoped for. */
/**
 * The medals a player actually has, in order, as [glyph, count] pairs.
 *
 * Zeros are DROPPED rather than muted. A tally is a record of what somebody
 * won; three greyed-out noughts is a record of nothing, and it cost the same
 * width as a real one on every row that had no medals at all.
 */
const cardHonoursParts = (counts) =>
  [["\ud83c\udfc6", counts?.gold || 0], ["\ud83e\udd48", counts?.silver || 0], ["\ud83e\udd49", counts?.bronze || 0]]
    .filter(([, count]) => count > 0);

const CARD_HONOURS_SEP = " \u00b7 ";

/** How wide a tally will be, so it can be placed instead of hoped for. */
function cardHonoursWidth(ctx, counts, size) {
  const parts = cardHonoursParts(counts);
  if (!parts.length) return 0;
  const previous = ctx.font;
  ctx.font = cardFont(800, size);
  const width = parts.reduce((sum, [emoji, count]) => sum + ctx.measureText(emoji + count).width, 0)
    + ctx.measureText(CARD_HONOURS_SEP).width * (parts.length - 1);
  ctx.font = previous;
  return width;
}
function drawCardHonours(ctx, x, y, counts, { size = 24 } = {}) {
  const parts = cardHonoursParts(counts);
  if (!parts.length) return 0;
  ctx.font = cardFont(800, size);
  let cursor = x;
  parts.forEach(([emoji, count], index) => {
    const text = emoji + count;
    ctx.fillStyle = CARD.muted;
    ctx.fillText(text, cursor, y);
    cursor += ctx.measureText(text).width;
    if (index === parts.length - 1) return;
    ctx.fillStyle = CARD.faint;
    ctx.fillText(CARD_HONOURS_SEP, cursor, y);
    cursor += ctx.measureText(CARD_HONOURS_SEP).width;
  });
  return cursor - x;
}

function drawCardFooter(ctx, y, model) {
  ctx.fillStyle = CARD.line;
  ctx.fillRect(CARD_PAD, y, CARD_W - CARD_PAD * 2, 2);
  ctx.fillStyle = CARD.green;
  ctx.font = cardFont(900, 34);
  ctx.fillText("PREM ORACLE", CARD_PAD, y + 62);
  const brand = ctx.measureText("PREM ORACLE").width;
  ctx.fillStyle = CARD.muted;
  ctx.font = cardFont(800, 28);
  ctx.fillText(" · Score Predictor", CARD_PAD + brand, y + 62);
  ctx.fillStyle = CARD.ink;
  ctx.font = cardFont(900, 36);
  ctx.fillText("Think you can call it?", CARD_PAD, y + 118);
  ctx.fillStyle = CARD.muted;
  ctx.font = cardFont(800, 25);
  ctx.fillText(`Join league ${model.code} · ${model.link}`, CARD_PAD, y + 164);
}

/**
 * The settled matchweek, as the card will say it.
 *
 * Medals come from the round's own podium, never from the row order, so a tie
 * that put two players on gold and nobody on silver reads the same here as it
 * does in the banner. A worker too old to send a podium sends none, and then
 * the card shows none either — the panel behind it doesn't invent one.
 */
function weeklyCardModel(state, round) {
  const week = round.matchday != null ? `Matchweek ${round.matchday}` : periodLabel(round.period);
  const awards = new Map((round.podium || []).map((entry) => [entry.uid, entry.place]));
  const groups = ["gold", "silver", "bronze"]
    .map((place) => ({ place, entries: (round.podium || []).filter((entry) => entry.place === place) }))
    .filter((group) => group.entries.length);
  const champions = groups.find((group) => group.place === "gold")?.entries || [];
  const ranks = weeklyRanks(round.table);
  // The identical call the on-screen table makes, on the identical inputs —
  // so the picture and the panel it was shared from cannot disagree.
  const movement = weeklyMovement(round.table, round.reveal, slateIdsOf(round));
  const names = winnerNames(round) || champions.map((entry) => entry.nick).join(" & ");
  const pts = champions[0]?.pts ?? (round.table || [])[0]?.pts ?? 0;
  const status = weeklyShareStatus(round);
  const final = status.final;
  // "Started" means something has actually settled. Until then there are no
  // settled points to lead on.
  const started = status.terminal > 0;
  const leaders = started ? weekLeaders(round) : null;
  const weekCaps = /\d/.test(week) ? week.toUpperCase() : "WEEK";
  return {
    league: state.name,
    // The honest state, not a claim of finality (M9).
    headline: `${weeklyShareStatus(round).label} · ${cardDate()}`,
    // Three states, three claims. Crowning the first zero-point row "leading"
    // before a ball has settled is not a smaller lie than crowning a champion:
    // the order at 0-0-0 is alphabetical, and the card would be inventing a
    // story out of a tie-break.
    //
    // A winner is named only once the week is complete; until then the box
    // says "AS IT STANDS" and who is leading — never "winner" mid-week.
    // The week is the league's own wording (Matchweek N / Week N).
    heroEyebrow: final
      ? (champions.length > 1 ? `JOINT ${weekCaps} WINNERS` : `${weekCaps} WINNER`)
      : started ? "AS IT STANDS" : "NOT STARTED",
    heroName: final ? (names || "Nobody") : started ? (leaders.names || "Nobody") : "",
    heroLine: final
      ? `${pts} pts`
      : started
        ? `Leading ${week} · ${leaders.pts} pts`
        : status.label,
    podium: groups,
    rows: (round.table || []).map((row, index) => ({
      // The same weekly rank the table draws — a shared card that disagreed
      // with the screen it was shared from would be worse than no card.
      rank: ranks.get(row.uid) ?? index + 1,
      nick: row.nick,
      pts: row.pts,
      exact: row.exact,
      // null, not zero: before the first window completes the screen shows no
      // marker at all, and a card full of dashes would be inventing a
      // comparison that has not happened yet (W5).
      movement: movement.has(row.uid) ? Number(movement.get(row.uid) || 0) : null,
      place: awards.get(row.uid) || null,
    })),
    code: state.code,
    link: inviteLinkFor(state.code),
  };
}

/**
 * The weekly export, as a plan. The hero and the table are solved together by
 * weeklyCardGeometry, so the plan carries the hero height each page draws at.
 */
function weeklyCardPages(state, round) {
  const model = weeklyCardModel(state, round);
  // The export carries no rostrum. On a card the podium repeated the hero's
  // claim in a second, larger form and left the standings it was meant to
  // introduce at eleven pixels. The screen keeps its podium; the picture keeps
  // the table, and the medals still mark the three that matter.
  const { hero, m } = weeklyCardGeometry(model.rows.length);
  return { pages: m.pages, rows: model.rows.length, page: (page) => drawWeeklyPage(model, hero, m, page) };
}

function drawWeeklyPage(model, hero, m, page) {
    const { canvas, ctx } = cardCanvas(m.contentHeight);
    drawCardHeader(ctx, model.league, model.headline, cardPageLabel(page, m.pages));
    // The table sits directly under the highlight box. Centring it in the
    // leftover height opened a large empty band between the two on any table
    // shorter than a page; the spare room now falls below the footer instead.
    const y = cardTableTop(CARD_HEAD_H + CARD_GAP + hero + CARD_GAP, m.tableHeight, 0);
    const top = y + CARD_TABLE_HEAD_H;
    const move = cardHasMovement(model.rows);
    drawCardHero(ctx, CARD_HEAD_H + CARD_GAP, model, hero);
    drawCardTableHead(ctx, y, { move });
    const rows = cardPageRows(model.rows, page, m);
    rows.forEach((row, index) => {
      const rowTop = top + index * m.rowH;
      const baseline = rowTop + m.rowH / 2 + m.points / 3;
      drawWeeklyRowBand(ctx, rowTop, m.rowH, row.place);
      ctx.textAlign = "center";
      ctx.fillStyle = row.place ? CARD.gold : CARD.muted;
      ctx.font = cardFont(900, m.number);
      ctx.fillText(String(row.place ?? row.rank), CARD_COL.rank, baseline);
      ctx.textAlign = "left";
      // The weekly card carries no tally, so the name has the whole cell.
      drawFitted(ctx, row.nick, CARD_COL.name, baseline, CARD_COL.player - CARD_COL.name,
        { max: m.name, min: Math.min(CARD_TYPE_FLOOR, m.name) });
      // Same MOVE column as the season card, in the same place, so the two
      // exports are read the same way.
      ctx.textAlign = "center";
      if (move) drawCardMovement(ctx, CARD_COL.move, baseline, row.movement, m.second);
      ctx.textAlign = "left";
      ctx.textAlign = "right";
      ctx.fillStyle = CARD.muted;
      ctx.font = cardFont(800, m.second);
      ctx.fillText(String(row.exact), CARD_COL.exact, baseline);
      ctx.fillStyle = CARD.ink;
      ctx.font = cardFont(900, m.points);
      ctx.fillText(String(row.pts), CARD_COL.pts, baseline);
      ctx.textAlign = "center";
      // The medal sits at the right edge, so the three that matter are
      // findable down one side without reading a single name.
      if (row.place) {
        ctx.font = cardFont(900, m.second);
        ctx.fillText(PLACE_EMOJI[row.place], CARD_COL.medal, baseline);
      }
      ctx.textAlign = "left";
      // One divider per row, below its own text and above the next row's —
      // and never under the last row, where it would be a line to nowhere.
      if (index < rows.length - 1) drawCardRowRule(ctx, rowTop + m.rowH - CARD_RULE_H);
    });
    drawCardFooter(ctx, top + m.rowsPerPage * m.rowH + CARD_GAP, model);
    return canvas;
}

function drawWeeklyResultCard(state, round) {
  const plan = weeklyCardPages(state, round);
  return Array.from({ length: plan.pages }, (_, page) => plan.page(page));
}

/**
 * The season table, as the card will say it — the cumulative cabinet under
 * every name, exactly as the panel renders it, `podiumCounts` and all.
 */
function seasonCardModel(state) {
  return {
    league: state.name,
    headline: `Season table · ${seasonShareFreshness(state)}`,
    rows: (state.table || []).map((row, index) => ({
      // Build 51: the place on points only; `place` is how it's drawn ("=1"), through the one formatter.
      // (Guarded: the worker's suite lifts this function on its own.)
      rank: typeof pointsPlaces === "function" ? pointsPlaces(state.table).get(row.uid).rank : row.rank || index + 1,
      place: typeof pointsPlaces === "function" ? placeText(pointsPlaces(state.table).get(row.uid).rank, pointsPlaces(state.table).get(row.uid).tied, { short: true }) : String(row.rank || index + 1),

      nick: row.nick,
      pts: row.pts,
      exact: row.exact,
      honours: podiumCounts(row),
      // The same reader the on-screen badge uses, on the same row — including
      // its null, which is how "no comparison yet" survives into the picture.
      movement: seasonMovement(row),
    })),
    code: state.code,
    link: inviteLinkFor(state.code),
  };
}

/**
 * The tally's size, so that it fits the Player cell.
 *
 * A season's honours reach two digits, and three two-digit counts are wider
 * than three one-digit ones. Honours are never dropped and never leave the
 * cell, so the TYPE gives way — down to the readability floor, not past it.
 */
/**
 * The movement marker on a card: arrow, magnitude, colour.
 *
 * Three signals for one fact, because a shared picture has no screen reader
 * and no hover: the ARROW gives the direction, the NUMBER gives the size of
 * the move, and the colour only agrees with them. Printed in greyscale it
 * still reads. A flat marker carries no number — "no change by nought places"
 * is not a thing anyone says.
 *
 * `null` means the table has nothing to compare against yet, and nothing is
 * drawn — the same silence the screen keeps (W5).
 */
const CARD_MOVE_COLOUR = { up: "rise", down: "fall", flat: "muted" };

function cardMovementText(value) {
  if (value == null) return "";
  const mark = movementMark(value);
  return mark.magnitude ? mark.glyph + String(mark.magnitude) : mark.glyph;
}

function cardMovementWidth(ctx, value, size) {
  const text = cardMovementText(value);
  if (!text) return 0;
  const previous = ctx.font;
  ctx.font = cardFont(900, size);
  const width = ctx.measureText(text).width;
  ctx.font = previous;
  return width;
}

function drawCardMovement(ctx, x, baseline, value, size) {
  const text = cardMovementText(value);
  if (!text) return 0;
  ctx.font = cardFont(900, size);
  ctx.fillStyle = CARD[CARD_MOVE_COLOUR[movementMark(value).dir]];
  ctx.fillText(text, x, baseline);
  return ctx.measureText(text).width;
}

function cardHonoursSize(ctx, counts, size, room) {
  let fitted = size;
  while (fitted > CARD_SECOND_FLOOR && cardHonoursWidth(ctx, counts, fitted) > room) fitted -= 1;
  return fitted;
}

/**
 * The season export, as a plan: how many pages, and how to draw any one of
 * them. A caller that wants them all takes them all; a caller sharing a large
 * table takes them one at a time, so only one canvas is ever alive.
 */
function seasonCardPages(state) {
  const model = seasonCardModel(state);
  const chrome = CARD_HEAD_H + CARD_GAP + CARD_TABLE_HEAD_H + CARD_GAP + CARD_FOOT_H;
  const m = cardRowMetrics(model.rows.length,
    { chrome, base: CARD_SEASON_ROW_H, maxPerPage: CARD_SEASON_MAX_ROWS });
  return { pages: m.pages, rows: model.rows.length, page: (page) => drawSeasonPage(model, m, page) };
}

function drawSeasonPage(model, m, page) {
    const { canvas, ctx } = cardCanvas(m.contentHeight);
    drawCardHeader(ctx, model.league, model.headline, cardPageLabel(page, m.pages));
    const y = cardTableTop(CARD_HEAD_H + CARD_GAP, m.tableHeight, CARD_TABLE_LEAD);
    const top = y + CARD_TABLE_HEAD_H;
    const move = cardHasMovement(model.rows);
    // The headings are repeated on every page, so a page read on its own is
    // still a table rather than a list of numbers.
    drawCardTableHead(ctx, y, { move });
    const rows = cardPageRows(model.rows, page, m);
    rows.forEach((row, index) => {
      const rowTop = top + index * m.rowH;
      const mid = rowTop + (m.rowH - 10) / 2;
      drawCardRowPlate(ctx, rowTop, m.rowH, index, null);
      ctx.textAlign = "center";
      ctx.fillStyle = CARD.muted;
      ctx.font = cardFont(900, m.number);
      ctx.fillText(String(row.place ?? row.rank), CARD_COL.rank, mid + 4);

      ctx.textAlign = "left";
      // One line, one cell: name then tally. The TALLY is measured and its
      // room taken out of the name's before the name is fitted, so an
      // over-long name is the thing that gives way — a name can be cut and
      // still recognised, whereas a tally cut in half is a wrong number.
      const cell = CARD_COL.player - CARD_COL.name;
      // Who gives way, and in what order. The complete tally is reserved
      // first — at its floor size if that is what it takes — so the name may
      // claim everything except that. Within what is left the tally is
      // COMPRESSED to give the name its full size back, because a smaller
      // tally still says what it says and a cut name does not. Only a name
      // longer than the whole remaining cell is truncated.
      const floorTally = cardHonoursWidth(ctx, row.honours, CARD_SECOND_FLOOR);
      const nameCap = cell - (floorTally ? floorTally + CARD_MOVE_GAP : 0);
      ctx.font = cardFont(900, m.name);
      const wanted = Math.min(ctx.measureText(row.nick).width, nameCap);
      const tallySize = cardHonoursSize(ctx, row.honours, m.honoursSize,
        Math.max(0, cell - wanted - CARD_MOVE_GAP));
      const tally = cardHonoursWidth(ctx, row.honours, tallySize);
      // A player with no medals reserves nothing: the name simply has the
      // whole cell, rather than stopping short of a tally that is not there.
      const nameRoom = cell - (tally ? tally + CARD_MOVE_GAP : 0);
      // Held at the row's name size rather than allowed to shrink: the rule
      // is that an over-long name is TRUNCATED, and a name that shrank as
      // well would be smaller than the tally beside it and still cut short.
      // Every name down the column is therefore the same size.
      const drawn = drawFitted(ctx, row.nick, CARD_COL.name, mid + 4, nameRoom,
        { max: m.name, min: m.name });
      if (tally) {
        drawCardHonours(ctx, Math.min(CARD_COL.name + drawn + CARD_MOVE_GAP, CARD_COL.player - tally),
          mid + 4, row.honours, { size: tallySize });
      }
      // The marker has a column of its own now, centred on it whatever its
      // magnitude, so a page of markers reads down rather than in and out.
      ctx.textAlign = "center";
      drawCardMovement(ctx, CARD_COL.move, mid + 4, row.movement, m.second);
      ctx.textAlign = "right";
      ctx.fillStyle = CARD.muted;
      ctx.font = cardFont(800, m.second);
      ctx.fillText(String(row.exact), CARD_COL.exact, mid + 4);
      ctx.fillStyle = CARD.ink;
      ctx.font = cardFont(900, m.points);
      ctx.fillText(String(row.pts), CARD_COL.pts, mid + 5);
      ctx.textAlign = "left";
    });
    // Measured from the rows this page actually drew, not from the page
    // capacity — a last page of ten must not trail a rule under an
    // eleventh row that is not there.
    drawCardCellSplit(ctx, y + 12, CARD_TABLE_HEAD_H + rows.length * m.rowH - 12);
    // Pinned to the foot of the page, not floated under the last row. A short
    // table leaves slack; as a bottom margin it reads as margin, and as a hole
    // between the heading and the table it read as a mistake.
    drawCardFooter(ctx, CARD_H_PX - CARD_FOOT_H, model);
    return canvas;
}

function drawSeasonTableCard(state) {
  const plan = seasonCardPages(state);
  return Array.from({ length: plan.pages }, (_, page) => plan.page(page));
}

/**
 * The drawn card as a PNG, without ever awaiting.
 *
 * `toBlob` is asynchronous, and on iOS an await — even one that resolves
 * immediately — ends the tap that asked for the share, after which the sheet is
 * silently refused. `toDataURL` and `atob` are both synchronous, so the file is
 * in hand while the tap is still the tap.
 */
function cardPng(canvas, filename) {
  const dataUrl = canvas.toDataURL("image/png");
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return { base64, filename, file: new File([bytes], filename, { type: "image/png" }) };
}

function downloadCard(png) {
  const url = URL.createObjectURL(png.file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = png.filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * The native path: write the PNG into the app's cache, then hand iOS the file.
 *
 * @capacitor/share takes `files` as file:// URLs and nothing else — it has no
 * use for a Blob, a data: URL or a File — so the picture has to exist on disk
 * before the sheet can offer it. The cache directory is the right home: iOS may
 * reclaim it whenever it likes, and a shared card is finished with the moment
 * it has been sent.
 */
async function shareCardNatively(pages) {
  const plugins = window.Capacitor?.Plugins || {};
  const { Filesystem, Share } = plugins;
  if (!Filesystem || !Share) { cardShareFailed(); return; }
  try {
    const uris = [];
    for (const png of pages) {
      await Filesystem.writeFile({ path: png.filename, data: png.base64, directory: "CACHE" });
      const { uri } = await Filesystem.getUri({ path: png.filename, directory: "CACHE" });
      uris.push(uri);
    }
    // 1.12.3 (Adam): the picture ONLY — no title, text or url, so WhatsApp and
    // Messages get one image with an empty caption. The card carries the league,
    // the content and "Join league CODE · link". Every page in one sheet.
    await Share.share({ files: uris });
  } catch (error) {
    // Dismissing the sheet is an answer, not a failure.
    if (error?.name === "AbortError" || /cancel/i.test(error?.message || "")) return;
    cardShareFailed();
  }
}

/** A picture that couldn't be shared: said on screen — never swapped for typed text. */
function cardShareFailed() {
  if (typeof setFlash === "function") { setFlash("Couldn't share the picture. Try again."); render(); }
}

/**
 * Delivery, image only (1.12.3). Native goes through the file; the web asks for a
 * files-only share and falls back to putting the PNG in the viewer's downloads.
 */
function shareCardFile(pages) {
  const files = pages.map((png) => png.file);
  if (isNativeApp()) {
    shareCardNatively(pages);
    return;
  }
  // One action for all of them where the browser can take them all. Where it
  // cannot, saying so is better than sending page one and calling it the
  // table — a partial table read as a whole one is a wrong table.
  if (navigator.canShare?.({ files })) {
    navigator.share({ files }).catch((error) => {
      if (error?.name === "AbortError" || /cancel/i.test(error?.message || "")) return;
      pages.forEach(downloadCard);
    });
    return;
  }
  if (pages.length > 1 && navigator.canShare?.({ files: [files[0]] })) {
    setFlash(`This table needs ${pages.length} images and this browser shares one at a time — saving all ${pages.length} instead.`);
  }
  pages.forEach(downloadCard);
}

/**
 * A settled week, and a table to draw it from. Mid-week there is no result to
 * share — a card headed "Final result" over a half-played table would be a lie
 * that outlives the week it was made in.
 */
function weeklyCardReady() {
  return !!(roundState && !roundState.error && roundState.complete && roundState.table?.length);
}

/** What the share button says, and whether it does anything when pressed. */
// --- v1.7 Slice C: anytime table exports (M9) -------------------------------
//
// The share control used to be a wide green button that said what it would do,
// and the weekly card only existed once the week had settled. Both were wrong
// for the same reason: sharing your league is a thing you want to do WHILE the
// week is happening, and a text button the width of the screen is the loudest
// thing on it.
//
// So the control is the platform square-with-arrow, 44x44, with a precise
// accessible name; and the weekly card exists from publication onward and says
// honestly how far through the week it is.

/**
 * How far through a published week we are, counted in TERMINAL fixtures only.
 *
 * Terminal means the result will not change again: settled, or void. A void
 * advances the count and contributes no points — it is finished, it just
 * finished with nothing. An in-progress fixture is not terminal however late it
 * is, because its score is still the server's to confirm.
 */
function weeklyTerminalCount(round) {
  const ids = round?.slate?.fixtureIds?.length
    ? round.slate.fixtureIds.map(String)
    : [...new Set((round?.reveal || []).map((entry) => String(entry.id)))];
  const entries = new Map((round?.reveal || []).map((entry) => [String(entry.id), entry]));
  let terminal = 0;
  for (const id of ids) {
    const entry = entries.get(id);
    const fixture = fixtureById(id);
    // A POSTPONED fixture is not terminal. It moves to a rescheduled window and
    // will still be played, so counting it as done would let a week call itself
    // Final while a game everybody predicted is yet to kick off. It counts only
    // if the authoritative payload separately marks it void.
    const settled = entry?.settled === true || (!!fixture && !!finalScore(fixture));
    const voided = entry?.voided === true || (!!fixture && isVoidFixture(fixture));
    if (settled || voided) terminal += 1;
  }
  return { terminal, total: ids.length };
}

/**
 * The one honest line a weekly card is allowed to carry. `Final` is reserved
 * for a week where every published slot is terminal — not "the last one we
 * happened to see", and never a week still holding a fixture that could score.
 */
function weeklyShareStatus(round) {
  const week = round?.matchday != null ? `Week ${round.matchday}` : periodLabel(round?.period ?? "");
  const { terminal, total } = weeklyTerminalCount(round);
  // Final FAILS CLOSED. `complete` is the server's summary and the terminal
  // count is the evidence; when they disagree the card takes the weaker claim,
  // because labelling a week Final while a published slot could still score is
  // the one error a shared graphic cannot take back. The disagreement is
  // recorded rather than swallowed — it means one of the two is wrong.
  const claimsComplete = round?.complete === true;
  const evidenceComplete = total > 0 && terminal === total;
  if (claimsComplete !== evidenceComplete) {
    noteWeeklyFinalMismatch({
      period: String(round?.period ?? round?.matchday ?? ""),
      complete: claimsComplete, terminal, total,
    });
  }
  if (claimsComplete && evidenceComplete) {
    return { label: `${week} · Final`, terminal, total, final: true };
  }
  // No slot information at all — an older worker, or a payload without the
  // reveal array. "0 of 0 fixtures" would be a count we cannot support, so the
  // card claims neither a count nor a finish and simply names the week.
  if (!total) return { label: week, terminal, total, final: false, unknown: true };
  if (terminal === 0) return { label: `${week} · not started · 0 of ${total} fixtures`, terminal, total, final: false };
  // Every slot terminal but the server has not said so: honest progress, not
  // Final. The two agree or the card waits.
  return {
    label: `${week} · in progress · after ${terminal} of ${total}`,
    terminal, total, final: false,
  };
}

/**
 * A round whose `complete` flag and terminal count disagree. Bounded, and
 * carried out in the diagnostics the profile dialog already copies — the same
 * treatment the slate-count mismatch gets.
 */
let weeklyFinalMismatches = new Map();
function noteWeeklyFinalMismatch(mismatch) {
  const key = `${mismatch.period}|${mismatch.complete}|${mismatch.terminal}/${mismatch.total}`;
  if (weeklyFinalMismatches.has(key)) return;
  weeklyFinalMismatches.set(key, mismatch);
  if (weeklyFinalMismatches.size > 20) {
    weeklyFinalMismatches.delete(weeklyFinalMismatches.keys().next().value);
  }
}
const weeklyFinalMismatchLines = () => [...weeklyFinalMismatches.values()].map((m) =>
  `weekly Final mismatch period ${m.period}: complete=${m.complete}, terminal ${m.terminal}/${m.total}`);

/** "Updated through Matchweek N" — the freshness M9 asks a season card to carry. */
function seasonShareFreshness(state) {
  if (state?.mixed || seasonRounds() == null) {
    const period = state?.currentPeriod;
    return period == null ? "Updated through the completed season" : `Updated through ${periodLabel(period)}`;
  }
  const played = state?.currentMatchday == null
    ? seasonRounds()
    : Math.max(0, Number(state.currentMatchday) - (state.currentMatchdayHasResults ? 0 : 1));
  return played <= 0 ? "Updated before Matchweek 1" : `Updated through Matchweek ${played}`;
}

/**
 * The share control. An icon, not a sentence — and never a bare glyph: the
 * accessible name says exactly which table is about to leave the app, because
 * "Share" on a screen with two tables is not a name, it is a shrug.
 */
function shareIconButton(state, surface = shareSurface()) {
  const share = shareCardState(surface);
  if (share.hidden || (!share.ready && !share.loading)) return "";
  const busy = !share.ready;
  // Icon only. The label is the accessible name and the tooltip — never text
  // beside the glyph, which is what wrapped and collided at narrow widths and
  // large text. One component, so Weekly, Season and My Picks cannot drift.
  return `<button class="share-icon" type="button" data-export-league-table="${escapeHTML(state.code)}"
    data-share-surface="${escapeHTML(surface || "")}"${busy ? ' disabled aria-disabled="true" aria-busy="true"' : ""}
    aria-label="${escapeHTML(share.label)}" title="${escapeHTML(share.label)}">
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" width="22" height="22">
      <path d="M12 3.5 8.5 7l1.4 1.4L11 7.3V15h2V7.3l1.1 1.1L15.5 7 12 3.5Z" fill="currentColor"/>
      <path d="M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8h-2v8H7v-8H5Z" fill="currentColor"/>
    </svg>
  </button>`;
}

/**
 * The published slate a weekly export is allowed to speak for: this league's,
 * this period's, and only when the worker has actually published it.
 */
function weeklySharePublished(round, period) {
  if (!round || round.error || period == null) return null;
  if (round.code && activeLeague && round.code !== activeLeague) return null;
  // The ROUND must be the one on screen. Asking the round which period it is
  // and then checking it against itself is not a check: a late response for
  // last week answers that question just as confidently as this week's.
  const roundPeriod = round.period ?? round.matchday;
  if (roundPeriod == null || String(roundPeriod) !== String(period)) return null;
  const slate = round.slate;
  if (!slate || !slate.fixtureIds?.length) return null;
  if (String(slate.period ?? slate.matchweek) !== String(period)) return null;
  if (slate.status && slate.status !== "published") return null;
  return slate;
}

/**
 * Which card the screen the viewer is on would share, if it shared one.
 *
 * My Picks is the week, so it shares the week. The League tab shares whatever
 * its segment is showing.
 */
function shareSurface() {
  if (normaliseView(currentView) === "picks") return "weekly";
  if (leagueTab === "matchday" && leagueSupportsRounds(leagueState)) return "weekly";
  return "season";
}

/**
 * The round a weekly card would be drawn from.
 *
 * On the League tab that is the round the segment loaded. On My Picks nothing
 * is loaded for a table — the screen is about fixtures — so it uses the round
 * this device already holds, exactly as the mates disclosure does. No request
 * is made to put a share control on screen, and if nothing is held the control
 * does not appear rather than appearing broken.
 */
function shareRound(surface = shareSurface()) {
  if (surface !== "weekly") return null;
  if (normaliseView(currentView) !== "picks") return roundState;
  // Whatever My Picks legitimately holds for its own week, in the order it
  // becomes available: the read it made, this device's cache, the matrix.
  const period = picksPeriod();
  return picksRoundUsable(picksRound, activeLeague, period)
    || picksRoundUsable(cachedRoundState(activeLeague, period), activeLeague, period)
    || picksRoundUsable(currentRoundReveal(), activeLeague, period);
}

/** The period a weekly card must agree with: the one the screen is showing. */
function sharePeriod(surface = shareSurface()) {
  if (normaliseView(currentView) === "picks") {
    return matchweekLeagueState()?.currentPeriod ?? currentPeriodKey();
  }
  void surface;
  return selectedPeriod ?? currentPeriodKey();
}

function shareCardState(surface = shareSurface()) {
  if (!surface) return { ready: false, hidden: true, label: "" };
  if (surface === "weekly") {
    const round = shareRound(surface);
    // M9: available from publication onward — and no earlier. A table alone is
    // not publication: a league with members has a table before its host has
    // chosen a single fixture, and offering to share that would export standings
    // for a week that does not exist yet.
    //
    // The slate, the round and the pill must all name the same league and the
    // same period. Two of the three agreeing is how another league's week, or
    // last week's, reaches a graphic somebody then sends to their mates.
    // The period comes from the SCREEN, not from the response, so a round that
    // arrived for another week fails the check instead of vouching for itself.
    const period = sharePeriod(surface);
    const slate = weeklySharePublished(round, period);
    const ready = !!(slate && round && !round.error && round.table?.length);
    if (ready && round?.matchday != null) {
      return { ready: true, label: `Share Matchweek ${round.matchday} standings` };
    }
    // A mixed league has no matchweek number, so it is named in its own terms.
    const week = periodLabel(round?.period ?? period);
    if (ready) return { ready: true, label: `Share ${week} standings` };
    // On My Picks the control belongs to the published week itself, not to a
    // table we happen to hold: it appears the moment the host publishes, and
    // says honestly that it is not ready to act yet.
    if (normaliseView(currentView) === "picks" && matchweekSlate()) {
      return { ready: false, loading: true, label: `${week} standings are still loading` };
    }
    return { ready: false, label: `${week} standings are still loading` };
  }
  return {
    ready: !!leagueState?.table?.length,
    label: `Share season table, ${seasonShareFreshness(leagueState)}`,
  };
  // (the season control names its own freshness; the weekly one is named by
  // its Matchweek, and the week's honest state rides on the card itself)
}

/**
 * The share, start to finish, inside the tap that asked for it. Drawing is
 * synchronous and so is the PNG, so nothing is awaited before the sheet.
 */
/**
 * The share path, traced stage by stage.
 *
 * Every stage here is SYNCHRONOUS and on the main thread: building the model,
 * drawing the canvas, and encoding the PNG. Timing only the model — which is
 * the cheap one — measured the wrong thing; the encode of a 1080x1080 bitmap is
 * the stage that can actually be felt. These land in the same tap trace the
 * profile dialog copies, so a slow share on a real phone can be read rather
 * than guessed at.
 */
function shareCardNow(surface = shareSurface()) {
  const state = leagueState;
  if (!state || state.error || !shareCardState(surface).ready) return;
  const weekly = surface === "weekly";
  const roundState = shareRound(surface);
  const at = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const t0 = at();
  const plan = weekly ? weeklyCardPages(state, roundState) : seasonCardPages(state);
  const rows = plan.rows;
  const t1 = at();
  traceTap("share-model", { card: weekly ? "weekly" : "season", rows, pages: plan.pages, ms: Math.round(t1 - t0) });
  const stem = weekly ? "prem-oracle-matchweek" : "prem-oracle-season-table";
  const nameFor = (index) => (plan.pages > 1
    ? `${stem}-${index + 1}-of-${plan.pages}.png`
    : `${stem}.png`);
  // 1.12.3 (Adam): the picture only — no title or caption travels with it.

  // ONE page is the ordinary case now that a portrait card holds forty-odd
  // members, and it stays entirely inside the tap: the web share sheet needs
  // the gesture it was called from, and yielding would have ended it.
  if (plan.pages === 1) {
    const png = cardPng(plan.page(0), nameFor(0));
    const t2 = at();
    traceTap("share-encode", { rows, pages: 1, bytes: png.base64.length, ms: Math.round(t2 - t1) });
    traceTap("share-handoff", { rows, pages: 1, total: Math.round(at() - t0) });
    shareCardFile([png]);
    return;
  }
  sharePagesSequentially(plan, { nameFor, rows, startedAt: t0, at });
}

/**
 * A table too big for one page, drawn and encoded a page at a time.
 *
 * Sequential with a yield between pages, for two reasons: forty rows of canvas
 * work per page would hold the main thread if they all ran in one task, and
 * only one canvas needs to be alive at a time — the page just encoded is
 * released before the next is made, so a six-page export is not six full-size
 * bitmaps in memory at once.
 *
 * The share sheet is still raised once, with every page in it.
 */
async function sharePagesSequentially(plan, { nameFor, rows, startedAt, at }) {
  const pages = [];
  for (let index = 0; index < plan.pages; index += 1) {
    const canvas = plan.page(index);
    pages.push(cardPng(canvas, nameFor(index)));
    // The bitmap has been read out as a PNG; the canvas itself is now dead
    // weight, and zero-sizing it is what actually releases it.
    canvas.width = 0;
    canvas.height = 0;
    traceTap("share-page", { page: index + 1, of: plan.pages });
    if (index + 1 < plan.pages) await nextPaint();
  }
  traceTap("share-handoff", { rows, pages: pages.length, total: Math.round(at() - startedAt) });
  shareCardFile(pages);
}

// --- Host Fixture Picker ---------------------------------------------------

const SURPRISE_COUNT = DEFAULT_FIXTURE_COUNT;

/** The eligible pool: selected competitions, inside the current period. */
function pickerFixtures() {
  return fixtures
    .filter((fixture) => periodOfFixture(fixture) === String(pickerPeriod))
    .sort((a, b) => (Date.parse(a.startAt || "") || 0) - (Date.parse(b.startAt || "") || 0) ||
      String(a.id).localeCompare(String(b.id)));
}

/** The worker's pre-load for the period the picker is open on, if it has one. */
function pickerPreload() {
  const preload = leagueState?.preload || roundState?.preload;
  return preload && String(preload.period ?? pickerPeriod) === String(pickerPeriod) ? preload : null;
}

/**
 * The week's bounds. v1.5 §9: ONE validation path — the league's count is the
 * default the picker opens on, the floor is one fixture and the ceiling is the
 * pool. It is never a cap on the week the host actually publishes.
 */
function pickerBounds(poolSize) {
  const preload = pickerPreload();
  const rule = leagueState?.weeklyRule;
  // v1.10 P1: a new round opens on the count the auto-pick would deal (the
  // number the admin card shows), not last week's size. A saved draft or a
  // published line-up still opens on its own games.
  const carried = preload && (preload.source === "published" || preload.source === "draft");
  const preferred = (carried ? preload.count : null)
    ?? (leagueState && pickerPeriod != null && (leagueState.openSlots || leagueState.autoPickCount != null)
      ? adminAutoPickCount(leagueState, pickerPeriod, poolSize) : null)
    ?? preload?.count
    ?? rule?.count
    ?? leagueState?.fixtureLimit
    ?? DEFAULT_FIXTURE_COUNT;
  const min = Math.min(MIN_FIXTURE_COUNT, poolSize);
  return {
    mode: rule?.method || (leagueState?.fixtureMode === "limited" ? "manual" : "allEligible"),
    default: Math.max(min, Math.min(preferred, poolSize)),
    min,
    max: poolSize,
    // The league's own count, for "fewer than your usual N" when the pool is short.
    usual: Math.max(preferred, rule?.count ?? leagueState?.fixtureLimit ?? 0),
    capped: Math.max(preferred, rule?.count ?? leagueState?.fixtureLimit ?? 0) > poolSize,
  };
}

function pickerKickoff(match) {
  if (!match.startAt) return match.time || "Time TBC";
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London",
  }).format(new Date(match.startAt));
}

// "Surprise me" is a starting point, not a mode: it drops a random eight into
// the ordinary selection, so every fixture stays swappable and another tap
// simply re-rolls. Pure client-side randomness — nothing is stored, and members
// never learn a slate was dealt rather than chosen.
const shuffled = (list) => {
  const pool = [...list];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
};

/**
 * "Surprise me" deals a random slate of the right size. In a mixed league it
 * guarantees at least one fixture from each selected competition that actually
 * has fixtures this week, then fills the rest at random from the combined pool.
 * A competition with nothing on is simply absent — never an error, never a
 * blocked dice.
 */
function surpriseSelection(list, wanted) {
  const target = Math.max(1, Math.min(wanted || SURPRISE_COUNT, list.length));
  const byCompetition = new Map();
  for (const fixture of list) {
    const code = competitionOfFixture(fixture.id) || DEFAULT_COMPETITION;
    byCompetition.set(code, [...(byCompetition.get(code) || []), fixture]);
  }
  const chosen = [];
  // One from each represented competition first, while there is room.
  for (const [, group] of byCompetition) {
    if (chosen.length >= target) break;
    chosen.push(shuffled(group)[0]);
  }
  const taken = new Set(chosen.map((fixture) => String(fixture.id)));
  for (const fixture of shuffled(list)) {
    if (chosen.length >= target) break;
    if (taken.has(String(fixture.id))) continue;
    chosen.push(fixture);
    taken.add(String(fixture.id));
  }
  return new Set(chosen.slice(0, target).map((fixture) => String(fixture.id)));
}

// What the picker carried over, and what it could not: a fixture the host had
// drafted that has since been postponed or rescheduled out of the week is named
// rather than silently missing.
let pickerUnavailable = [];
// True when the picker was opened on an already-published line-up.
let pickerAmending = false;
// True while the host's weekly count is being saved, so the stepper cannot be
// double-tapped into a race.
let countBusy = false;

function openFixturePicker(period, amending = false) {
  pickerOpen = true;
  pickerAmending = amending;
  pickerPeriod = String(period);
  pickerMode = "custom";
  pickerConfirmOpen = false;
  pickerBusy = false;
  // The picker opens on the host's own draft where they have one, and on last
  // week's settings where they don't.
  const preload = pickerPreload();
  const available = new Set(pickerFixtures().map((fixture) => String(fixture.id)));
  pickerSelection = new Set((preload?.fixtureIds || []).map(String).filter((id) => available.has(id)));
  pickerUnavailable = preload?.unavailable || [];
}

function closeFixturePicker() {
  pickerOpen = false;
  pickerAmending = false;
  pickerConfirmOpen = false;
  pickerSelection = new Set();
  pickerUnavailable = [];
  pickerPeriod = null;
  pickerBusy = false;
}

function competitionChip(match) {
  if (!isMixedActive()) return "";
  const code = competitionOfFixture(match.id);
  if (!code) return "";
  return `<span class="comp-chip comp-chip-${code.toLowerCase()}">${escapeHTML(competitionMeta(code).chip)}</span>`;
}

function pickerRow(match) {
  const selected = pickerSelection.has(String(match.id));
  return `<button type="button" class="picker-row${selected ? " is-selected" : ""}" data-picker-fixture="${escapeHTML(match.id)}" aria-pressed="${selected}">
    <span class="picker-teams">${teamBadge(match.player1)}<em>v</em>${teamBadge(match.player2)}</span>
    ${competitionChip(match)}
    <span class="picker-kickoff">${escapeHTML(pickerKickoff(match))}</span>
    <span class="picker-tick" aria-hidden="true"></span>
    <span class="sr-only">${escapeHTML(`${match.player1} v ${match.player2}`)}</span>
  </button>`;
}

function pickerConfirm(total) {
  if (!pickerConfirmOpen) return "";
  const count = pickerSelection.size;
  return `<div class="picker-confirm-scrim">
    <div class="picker-confirm" role="dialog" aria-modal="true" aria-label="Confirm fixtures">
      <strong>${pickerAmending
        ? `Update the line-up to ${count} ${count === 1 ? "fixture" : "fixtures"}?`
        : pickerMode === "full" ? `Publish all ${total} fixtures?` : `Publish these ${count} fixtures?`}</strong>
      <p>You can change the games until the first kick-off.</p>
      <div class="picker-confirm-actions">
        <button class="secondary" type="button" data-picker-cancel ${pickerBusy ? "disabled" : ""}>Back</button>
        <button class="primary" type="button" data-picker-commit ${pickerBusy ? "disabled" : ""}>${pickerBusy ? "Publishing…" : pickerAmending ? "Update" : "Publish"}</button>
      </div>
    </div>
  </div>`;
}

const UNAVAILABLE_REASON = {
  postponed: "postponed",
  voided: "called off",
  notInPool: "no longer in this week",
};

/** Names every fixture that could not carry over, and why. Never a silent loss. */
function pickerUnavailableNote() {
  if (!pickerUnavailable.length) return "";
  const listed = pickerUnavailable
    .map((entry) => `${escapeHTML(entry.label || entry.id)} (${UNAVAILABLE_REASON[entry.reason] || "unavailable"})`)
    .join(", ");
  return `<p class="picker-note picker-note-warn">Dropped from your last selection: ${listed}. Pick a replacement if you want one.</p>`;
}

// The picker is mounted on <body>, not inside #app. A position:fixed element
// nested in `main` is clipped to that scroller by WKWebView (main carries
// -webkit-overflow-scrolling: touch), which left the overlay tucked under the
// header and above the tab bar in the native shell.
function renderPickerLayer() {
  let layer = document.getElementById("pickerLayer");
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "pickerLayer";
    document.body.append(layer);
  }
  layer.innerHTML = fixturePickerView();
  document.body.classList.toggle("picker-open", pickerOpen);
}

/**
 * The counter and the publish gate, in one place each.
 *
 * A tap now updates these in the DOM instead of rebuilding the overlay, and two
 * copies of the same arithmetic is how the printed count and the live one drift
 * apart. The gate is the maximum-selection validation: over or under, the
 * publish button is not available.
 */
const pickerCounterLabel = (bounds, count) => (bounds.min === bounds.max
  ? `Select ${bounds.max} · ${count} selected`
  : `Select ${bounds.min}–${bounds.max} · ${count} selected`);

const pickerReady = (bounds, count) => count >= bounds.min && count <= bounds.max;

/**
 * One fixture in or out, against the DOM that is already on screen.
 *
 * The tap used to call render(), which rebuilds #pickerLayer from scratch —
 * a new .picker-list, a new scroller, and the host thrown back to the top of
 * the week after every single tap. Picking six fixtures meant six trips back
 * down the list.
 *
 * So nothing is rebuilt and nothing is reordered: the row that was tapped
 * changes state, and the counter and the publish gate are brought up to date.
 * The scroller is never touched, so it stays exactly where the finger left it.
 */
function togglePickerFixture(id) {
  const key = String(id);
  if (pickerSelection.has(key)) pickerSelection.delete(key);
  else pickerSelection.add(key);
  pickerMode = "custom";
  markPickerRow(key);
  syncPickerCounter();
}

/** The tapped row's own selected state — the green circle and its label. */
function markPickerRow(id) {
  const row = document.querySelector(`[data-picker-fixture="${CSS.escape(String(id))}"]`);
  if (!row) return;
  const selected = pickerSelection.has(String(id));
  row.classList.toggle("is-selected", selected);
  row.setAttribute("aria-pressed", selected ? "true" : "false");
}

/** The count, and whether the league can be published with it. */
function syncPickerCounter() {
  const bounds = pickerBounds(pickerFixtures().length);
  const count = pickerSelection.size;
  const counter = document.querySelector(".picker-counter strong");
  if (counter) counter.textContent = pickerCounterLabel(bounds, count);
  const publish = document.querySelector("[data-picker-set]");
  if (publish) publish.disabled = !pickerReady(bounds, count);
}

function fixturePickerView() {
  if (!pickerOpen) return "";
  const list = pickerFixtures();
  const bounds = pickerBounds(list.length);
  const count = pickerSelection.size;
  const leagueName = leagueState?.name || "your league";
  const mixed = isMixedActive();
  // The default is a suggestion for this week, not a requirement.
  const counter = pickerCounterLabel(bounds, count);
  const ready = pickerReady(bounds, count);

  // Grouped under competition headers when the pool spans more than one.
  const present = [...new Set(list.map((fixture) => competitionOfFixture(fixture.id) || DEFAULT_COMPETITION))];
  const body = mixed && present.length > 1
    ? present.map((code) => `<h3 class="picker-group">${escapeHTML(competitionMeta(code).name)}</h3>${
        list.filter((fixture) => (competitionOfFixture(fixture.id) || DEFAULT_COMPETITION) === code).map(pickerRow).join("")
      }`).join("")
    : list.map(pickerRow).join("");

  const notes = [];
  if (bounds.capped) {
    notes.push(`Only ${countPhrase(list.length, list.length === 1 ? "fixture" : "fixtures")} on this week — fewer than your usual ${bounds.usual}.`);
  }
  if (!bounds.capped && bounds.max > bounds.min) {
    notes.push(`Your league usually plays ${countPhrase(bounds.default, "fixtures")} — take more or fewer this week if you like.`);
  }
  if (mixed && present.length === 1) {
    const missing = activeCompetitions().find((code) => !present.includes(code));
    if (missing) notes.push(`No ${escapeHTML(competitionMeta(missing).short)} fixtures this week — filling from ${escapeHTML(competitionMeta(present[0]).short)}.`);
  }

  return `<div class="picker-overlay" role="dialog" aria-modal="true" aria-label="Pick your fixtures">
    <header class="picker-head">
      <div><h2>${pickerAmending ? "Edit line-up" : "Pick your fixtures"}</h2><p>${escapeHTML(periodLabelLong(pickerPeriod))} · ${escapeHTML(leagueName)}</p></div>
      <button class="picker-close" type="button" data-picker-close aria-label="Close fixture picker">×</button>
    </header>
    <div class="picker-counter">
      <strong>${counter}</strong>
      <button class="picker-dice" type="button" data-picker-surprise>🎲 <span>Surprise me</span></button>
    </div>
    ${pickerUnavailableNote()}
    ${notes.map((note) => `<p class="picker-note">${note}</p>`).join("")}
    <div class="picker-list">${body}</div>
    <div class="picker-actions">
      <button class="picker-secondary" type="button" data-picker-all>Use all ${list.length} this week</button>
      <button class="primary wide" type="button" data-picker-set ${ready ? "" : "disabled"}>${pickerAmending ? "Update line-up" : "Publish to league"}</button>
    </div>
    ${pickerConfirm(list.length)}
  </div>`;
}

// --- Trophy Cabinet --------------------------------------------------------

const PLACE_EMOJI = { gold: "🏆", silver: "🥈", bronze: "🥉" };
const ORDINALS = ["", "1st", "2nd", "3rd"];

function ordinal(rank) {
  if (ORDINALS[rank]) return ORDINALS[rank];
  const remainder = rank % 100;
  if (remainder >= 11 && remainder <= 13) return `${rank}th`;
  return `${rank}${({ 1: "st", 2: "nd", 3: "rd" })[rank % 10] || "th"}`;
}

/**
 * Build 49 · THE place formatter. A shared place carries "=" wherever a place
 * is shown — the strip, Week complete, League, the share cards: "=2nd", or
 * "=2" in a table's position column (`short`). No place is "–".
 */
function placeText(rank, tied = false, { short = false } = {}) {
  if (!rank) return "–";
  return `${tied ? "=" : ""}${short ? rank : ordinal(rank)}`;
}

/**
 * Build 51 (Adam, 4 Dec) · THE tie rule, everywhere a place is shown: ties are
 * by POINTS ONLY. Equal points, equal place; the next place skips — 48, 48, 15
 * is =1, =1, 3. The server's season rank (1.10: points, then exact scores,
 * then correct results) still orders the rows; it no longer decides the number.
 * uid → { rank, tied }.
 */
function pointsPlaces(table) {
  const rows = table || [];
  const pts = (r) => Number(r.pts) || 0;
  return new Map(rows.map((r) => [r.uid, {
    rank: rows.filter((o) => pts(o) > pts(r)).length + 1,
    tied: rows.filter((o) => pts(o) === pts(r)).length > 1,
  }]));
}

/** One player's place in a table, on points. { rank, tied, text } */
function placeIn(table, who) {
  const place = pointsPlaces(table).get(who);
  return place ? { ...place, text: placeText(place.rank, place.tied) } : { rank: null, tied: false, text: "–" };
}
/** A round's place. */
const weekPlaceOf = (table, who) => placeIn(table, who);
/** The season's place — the same rule (build 51). */
const seasonPlaceOf = (table, who) => placeIn(table, who);



function cabinetWeek(week) {
  const award = week.place
    ? `<span class="cab-award" aria-label="${week.place}">${PLACE_EMOJI[week.place]}</span>`
    : `<span class="cab-award cab-award-none" aria-label="No podium"></span>`;
  const slate = week.slateType === "custom" ? "Custom Mix" : "Full card";
  // A window league has no matchweek number — it counts its own weeks. Naming
  // it "Matchweek null" is what this said before the cabinet moved up the
  // Season tab and the fault became the first thing you read.
  const weekNumber = weekNumberFor(week.period);
  const title = week.matchweek != null
    ? `Matchweek ${week.matchweek}`
    : weekNumber != null ? `Week ${weekNumber}` : periodLabel(week.period);
  return `<li class="cabinet-week">
    ${award}
    <div class="cabinet-week-main">
      <strong>${escapeHTML(title)}</strong>
      <span>${slate} · ${countPhrase(week.fixtures, week.fixtures === 1 ? "fixture" : "fixtures")}</span>
    </div>
    <b>${countPhrase(week.pts, "pts")}${week.place ? "" : ` · ${ordinal(week.rank)}`}</b>
  </li>`;
}

/** The cabinet's week-by-week list, built only when it is asked for. */
function cabinetWeeksHtml(state) {
  const weeks = state?.cabinet?.weeks;
  return weeks?.length
    ? `<ul class="cabinet-weeks">${weeks.map(cabinetWeek).join("")}</ul>`
    : `<p class="muted">Your first matchweek award lands here once a round is settled.</p>`;
}

/**
 * v1.8.1: the trophy cabinet is the LEAGUE's honours board, collapsed into one
 * row: "🏆 Trophy cabinet" and the league's combined, zero-suppressed tally —
 * the share cards' own formatter (cardHonoursParts joined by CARD_HONOURS_SEP),
 * fed by podiumCounts, the same per-member data the Season rows used to show.
 * Nothing is calculated that was not already rendered; it is only gathered.
 *
 * Expanded: every member's gold/silver/bronze/podiums, the viewer pinned first
 * and everyone else by podiums. A native <details>, closed on every visit and
 * never persisted; the row is a 44px target; VoiceOver hears the tally in words
 * and the closed body is the browser's to hide.
 */
const HONOUR_PLACES = ["gold", "silver", "bronze"];

/** Every member's medals, with the viewer first and the rest by podiums. */
function honoursBoardRows(state) {
  const me = uid();
  const rows = (state?.table || []).map((row, order) => {
    const counts = podiumCounts(row);
    return { uid: row.uid, nick: row.nick, ...counts, podiums: counts.gold + counts.silver + counts.bronze, order };
  });
  const rank = (a, b) => b.podiums - a.podiums || b.gold - a.gold || b.silver - a.silver
    || b.bronze - a.bronze || a.order - b.order;
  return [...rows.filter((row) => row.uid === me), ...rows.filter((row) => row.uid !== me).sort(rank)];
}

function trophyCabinet(state) {
  const rows = honoursBoardRows(state);
  if (!rows.length) return "";
  const league = HONOUR_PLACES.reduce((sum, place) =>
    ({ ...sum, [place]: rows.reduce((total, row) => total + row[place], 0) }), {});
  const parts = cardHonoursParts(league);
  if (!parts.length) {
    // The whole league has none: a plain line, never an empty board behind a chevron.
    return `<p class="cabinet-fold cabinet-none" data-cabinet-fold><span class="sr-only">Trophy cabinet: no podiums yet</span><span aria-hidden="true">🏆 Trophy cabinet · No podiums yet</span></p>`;
  }
  const podiums = league.gold + league.silver + league.bronze;
  const word = (n) => `${n} podium${n === 1 ? "" : "s"}`;
  const tally = parts.map(([emoji, count]) => `${emoji}${count}`).join(CARD_HONOURS_SEP);
  const name = { [PLACE_EMOJI.gold]: "gold", [PLACE_EMOJI.silver]: "silver", [PLACE_EMOJI.bronze]: "bronze" };
  const spoken = `Trophy cabinet: ${[...parts.map(([emoji, count]) => `${count} ${name[emoji]}`), word(podiums)].join(", ")}`;
  return `<details class="cabinet-fold" data-cabinet-fold>
    <summary class="cabinet-fold-head">
      <span class="sr-only">${escapeHTML(spoken)}</span>
      <span class="cabinet-fold-label" aria-hidden="true">🏆 Trophy cabinet</span>
      <span class="cabinet-fold-tally" aria-hidden="true">${escapeHTML(tally)}</span>
    </summary>
    <div class="cabinet-board">
      ${honoursBoardHtml(rows)}
      ${state.cabinet?.weeks?.length ? seasonSection("weeks", "Week by week", () => cabinetWeeksHtml(state)) : ""}
    </div>
  </details>`;
}

/** The compact board. A zero reads as a dash on screen and as "0" aloud. */
function honoursBoardHtml(rows) {
  const me = uid();
  const cell = (count) => (count
    ? `<td>${count}</td>`
    : `<td class="is-zero"><span aria-hidden="true">\u2013</span><span class="sr-only">0</span></td>`);
  const head = (place, label) => `<th scope="col"><span aria-hidden="true">${PLACE_EMOJI[place]}</span><span class="sr-only">${label}</span></th>`;
  return `<table class="table honours-board">
    <thead><tr><th scope="col">Player</th>${head("gold", "Gold")}${head("silver", "Silver")}${head("bronze", "Bronze")}<th scope="col">Podiums</th></tr></thead>
    <tbody>${rows.map((row) => `<tr${row.uid === me ? ' class="is-you"' : ""}><th scope="row">${escapeHTML(row.nick)}${
      row.uid === me ? '<span class="sr-only"> (you)</span>' : ""}</th>${cell(row.gold)}${cell(row.silver)}${cell(row.bronze)}${cell(row.podiums)}</tr>`).join("")}</tbody>
  </table>`;
}

// --- Create a league wizard -------------------------------------------------
// One card, one button. The League screen offers exactly one way in — "Get
// started" — and the questions arrive one at a time instead of as a form the
// host has to decode. The old two-form "start a competition" framing is retired.

// v1.8 §2 two-step creation: the input is two steps — details (name +
// competition) then confirm (standard format, unusual options under Advanced).
// "share" is the outcome presented after creation, not a third input step.
const WIZARD_STEPS = ["details", "confirm", "share"];
const WIZARD_INPUT_STEPS = ["details", "confirm"];

let wizard = null;

function openWizard() {
  wizard = {
    step: "details",
    name: "",
    competitions: [availableCompetitions()[0]],
    count: DEFAULT_FIXTURE_COUNT,   // §2 default: six fixtures
    confirmSingle: false, // the soft confirm a one-fixture week asks for
    advancedOpen: false,  // Advanced settings disclosure state
    busy: false,
    code: "",
    error: "",
  };
}

const closeWizard = () => { wizard = null; };

/**
 * The rule the wizard writes. v1.5j: there is no rule CHOICE in the product —
 * every league is manual-first, the host picks and publishes each week, and a
 * week they miss is dealt for them. The scope is still explicit rather than
 * inferred, and the other methods remain valid in the data model for leagues
 * that already carry one.
 */
function wizardRule() {
  const scope = wizard.competitions.length > 1 ? "mixed" : wizard.competitions[0];
  return { method: "manual", competitionScope: scope, count: wizard.count };
}

function wizardProgress() {
  const index = WIZARD_INPUT_STEPS.indexOf(wizard.step);
  return `<div class="wizard-progress" role="presentation">${WIZARD_INPUT_STEPS.map((step, position) =>
    `<span class="wizard-dot${position <= index ? " is-done" : ""}${position === index ? " is-current" : ""}"></span>`
  ).join("")}</div>`;
}

// Step 1 — league name and competition(s).
function wizardStepDetails() {
  const codes = availableCompetitions();
  return `<span class="eyebrow">Step 1 of 2</span>
    <h3>Name your league</h3>
    <p class="wizard-hint">Your mates will see this at the top of the table.</p>
    <input name="leagueName" maxlength="40" placeholder="Saturday Super 6" value="${escapeHTML(wizard.name)}" data-wizard-name autofocus>
    <label class="field-label" for="wizardCompetitions">Competition</label>
    <p class="wizard-hint">Which competition your league draws fixtures from.</p>
    <div id="wizardCompetitions" class="competition-choice" role="group" aria-label="Competitions">
      ${codes.map((code) => `<label class="competition-option${wizard.competitions.includes(code) ? " is-selected" : ""}">
        <input type="checkbox" name="competitions" value="${code}" data-wizard-competition="${code}"${wizard.competitions.includes(code) ? " checked" : ""}>
        <span>${escapeHTML(competitionMeta(code).short)}</span>
      </label>`).join("")}
    </div>
    <div class="wizard-actions">
      <button class="primary wide" type="button" data-wizard-next>Next</button>
    </div>`;
}

// Step 2 — confirm the standard format; unusual options live under Advanced.
function wizardStepConfirm() {
  const single = wizard.count === 1;
  const scope = wizard.competitions.length > 1
    ? "your selected competitions"
    : escapeHTML(competitionMeta(wizard.competitions[0]).short);
  return `<span class="eyebrow">Step 2 of 2</span>
    <h3>Confirm your league</h3>
    <p class="wizard-hint">Your league will run on the standard weekly format:</p>
    <ul class="format-summary">
      <li><b data-format-count>${wizard.count}</b> fixtures each week</li>
      <li>You pick the fixtures yourself, every week</li>
      <li>Drawn from ${scope}</li>
    </ul>
    <details class="wizard-advanced" data-wizard-advanced${wizard.advancedOpen ? " open" : ""}>
      <summary>Advanced settings</summary>
      <div class="wizard-advanced-body">
        <div class="fixture-count" data-fixture-count>
          <span>Fixtures each week</span>
          <div class="count-stepper">
            <button type="button" data-count-step="-1" aria-label="Fewer fixtures">−</button>
            <b data-count-value>${wizard.count}</b>
            <button type="button" data-count-step="1" aria-label="More fixtures">＋</button>
          </div>
          <input type="hidden" name="fixtureLimit" value="${wizard.count}">
        </div>
        ${single ? `<label class="wizard-confirm">
          <input type="checkbox" data-wizard-confirm-single${wizard.confirmSingle ? " checked" : ""}>
          <span>Short week — just one fixture to call!</span>
        </label>` : ""}
      </div>
    </details>
    <div class="wizard-actions">
      <button class="secondary" type="button" data-wizard-back>Back</button>
      <button class="primary" type="button" data-wizard-next ${wizard.busy ? "disabled" : ""}>${wizard.busy ? "Creating…" : "Create league"}</button>
    </div>`;
}

// The outcome, presented after creation (and after the recovery moment).
function wizardStepShare() {
  return `<span class="eyebrow">League created</span>
    <h3>Share your code</h3>
    <p class="wizard-hint">Anyone with this code can join ${escapeHTML(wizard.name || "your league")}.</p>
    <div class="league-code wizard-code"><span>League code</span><strong>${escapeHTML(wizard.code)}</strong></div>
    <div class="wizard-actions">
      <button class="primary wide" type="button" data-share-league="${escapeHTML(wizard.code)}">Invite mates</button>
    </div>
    <button class="secondary wide" type="button" data-wizard-done>Done</button>`;
}

const WIZARD_VIEWS = {
  details: wizardStepDetails,
  confirm: wizardStepConfirm,
  share: wizardStepShare,
};

function createLeagueCard() {
  if (!wizard) {
    return `<section class="league-form create-card">
      <h3>Create a league</h3>
      <p class="create-hint">Name it, choose your competitions, set how the week works — then share the code.</p>
      <button class="primary wide" type="button" data-wizard-open>Get started</button>
    </section>`;
  }
  return `<section class="league-form wizard" aria-label="Create a league">
    ${wizardProgress()}
    ${wizard.error ? `<p class="wizard-error">${escapeHTML(wizard.error)}</p>` : ""}
    ${WIZARD_VIEWS[wizard.step]()}
    ${wizard.step === "share" ? "" : `<button class="wizard-cancel" type="button" data-wizard-cancel>Cancel</button>`}
  </section>`;
}

/** Validates the step the host is on. Returns an error string, or "". */
function wizardStepError() {
  if (wizard.step === "details") {
    if (!wizard.name.trim()) return "Give your league a name";
    if (!wizard.competitions.length) return "Choose at least one competition";
  }
  // A one-fixture week is legal, but it is unusual enough to be worth a nod.
  if (wizard.step === "confirm" && wizard.count === 1 && !wizard.confirmSingle) {
    return "Short week — just one fixture to call! Tick to confirm.";
  }
  return "";
}

async function advanceWizard() {
  const error = wizardStepError();
  if (error) { wizard.error = error; render(); return; }
  wizard.error = "";
  const index = WIZARD_STEPS.indexOf(wizard.step);
  // Only the final input step ("confirm") creates; earlier steps just advance.
  if (wizard.step !== "confirm") {
    wizard.step = WIZARD_STEPS[index + 1];
    render();
    return;
  }
  wizard.busy = true;
  render();
  try {
    const response = await api("/league", {
      uid: uid(), nickname: playerName,
      name: wizard.name.trim(),
      competitions: wizard.competitions,
      weeklyRule: wizardRule(),
      // Kept in step for a worker that predates the rule.
      // Kept in step for a worker that predates the rule; every wizard league
      // is manual, so this is always the limited shape.
      fixtureMode: "limited",
      fixtureLimit: wizard.count,
    });
    saveLeague(response.code);
    saveLeagueName(response.code, response.name);
    if (response.recovery) localStorage.setItem(STORAGE.recovery, response.recovery);
    if (rememberCompetition(response.competitions || response.competition)) await loadFixtures();
    wizard.code = response.code;
    wizard.step = "share";
    wizard.busy = false;
    await loadLeagueState();
    // Same one-time recovery moment as joining. It overlays the share step; the
    // Continue button simply reveals the invite underneath.
    if (response.recovery) openRecoveryOnboarding(response.recovery, null, "create");
  } catch (error) {
    wizard.busy = false;
    wizard.error = error.message;
  }
  render();
}

/**
 * "Premier League · 6 fixtures/week" — what this league actually includes.
 *
 * v1.8.1: said once, quietly, under the selected league's settings heading in
 * Manage leagues. It used to be the uppercase eyebrow over the name on every
 * League card, which is set-up detail read weekly by nobody.
 */
function leagueSummaryLine(state) {
  const names = (state?.competitions || [state?.competition || DEFAULT_COMPETITION])
    .map((code) => competitionMeta(code).name).join(" + ");
  const rule = state?.weeklyRule;
  // "1 fixture/week", "6 fixtures/week": the count and its noun agree.
  const noun = (count) => (Number(count) === 1 ? "fixture" : "fixtures");
  const perWeek = (count) => `${count} ${noun(count)}/week`;
  if (rule?.method === "allEligible") return `${names} · every fixture`;
  if (rule?.method === "allCompetition") return `${names} · every ${competitionMeta(rule.competitionScope).short} fixture`;
  // "~" because the count is a rule of thumb: individual weeks can differ.
  if (rule?.method === "random") return `${names} · ~${rule.count} random ${noun(rule.count)}/week`;
  // Plain text: the caller escapes this line, so markup here would show as tags.
  if (rule?.method === "manual") return `${names} · ${perWeek(rule.count)}`;
  // A worker that predates the rule still answers with the old fields.
  if (state?.fixtureMode !== "limited") return `${names} · every fixture`;
  const limit = state?.fixtureLimit;
  return limit == null ? `${names} · host picks each week` : `${names} · ~${perWeek(limit)}`;
}

/**
 * The host's one standing setting: how many fixtures a week this league plays.
 *
 * v1.5j removed the rule choice from creation, so this is all that is left to
 * edit — and it is worth editing, because a host who opened on six may want
 * eight by October. It is the default the picker opens on and the number the
 * fallback deals; the week actually published is still whatever the host takes
 * in the picker.
 */
function weeklyCountControl(state) {
  if (!state || state.error || state.owner !== uid()) return "";
  // A league still carrying one of the retired every-fixture methods plays its
  // whole card regardless of the count, so offering a stepper would be a lie.
  const method = state.weeklyRule?.method || "manual";
  if (method === "allEligible" || method === "allCompetition") return "";
  const count = state.weeklyRule?.count ?? state.fixtureLimit ?? DEFAULT_FIXTURE_COUNT;
  return `<div class="fixture-count league-count" data-league-count="${escapeHTML(state.code)}">
    <span>Fixtures each week</span>
    <div class="count-stepper">
      <button type="button" data-league-count-step="-1" aria-label="Fewer fixtures each week"${countBusy ? " disabled" : ""}>−</button>
      <b data-count-value>${count}</b>
      <button type="button" data-league-count-step="1" aria-label="More fixtures each week"${countBusy ? " disabled" : ""}>＋</button>
    </div>
  </div>`;
}

/**
 * The host's control for the current period on the League card: publish it if
 * it has not gone out, edit it if it has and is still amendable, and either way
 * say when it locks. The Next tab shows the same states through slateNotice —
 * both read the one published slate, so they cannot disagree.
 */
function hostSlateControl(state) {
  if (!state || state.error || state.currentPeriod == null) return "";
  const isOwner = state.owner === uid();
  const slate = state.currentSlate;
  if (!slate) {
    return isOwner
      ? `<button class="primary wide host-slate-banner" type="button" data-open-picker="${escapeHTML(state.currentPeriod)}">Pick fixtures for ${escapeHTML(periodLabelLong(state.currentPeriod))}</button>`
      : "";
  }
  return `<div class="slate-notice slate-notice-published">
    ${lockLine(slate, { period: state.currentPeriod, status: state.currentMatchdayStatus })}
    ${isOwner && !slateLocked(slate)
      ? `<button class="secondary wide" type="button" data-open-picker="${escapeHTML(state.currentPeriod)}" data-amend="1">Edit line-up</button>`
      : ""}
  </div>`;
}

/**
 * D4 — the administrative half of the League screen, collapsed.
 *
 * Code, invite, rename, weekly fixture count and delete are all things somebody
 * does once and then never again, and they were sitting above the table that is
 * read every week. A <details> gives the open/closed state to assistive tech for
 * free (A2); the state persists so a host who works with it open is not made to
 * re-open it every visit.
 */
function leagueSettings(state, isOwner) {
  if (!state || state.error) return "";
  const open = leagueSettingsOpen;
  return `<details class="league-settings" data-league-settings${open ? " open" : ""}>
    <summary class="league-settings-head">
      <span class="league-settings-title"><span>League settings</span><span class="league-settings-config">${escapeHTML(leagueSummaryLine(state))}</span></span>
    </summary>
    <div class="league-settings-body">
      <div class="league-code"><span>League code</span><strong>${state.code}</strong></div>
      <button class="secondary wide" type="button" data-share-league="${state.code}">Invite mates</button>
      <button class="secondary wide" type="button" data-league-nick="${state.code}">Change my name in this league</button>
      ${weeklyCountControl(state)}
      ${isOwner ? `<button class="link-danger" type="button" data-delete-league="${state.code}">Delete league</button>` : ""}
    </div>
  </details>`;
}

function leagueView() {
  const joinDefault = inviteCode && !leagueCodes.includes(inviteCode) ? inviteCode : "";
  const state = leagueState;
  const isOwner = state && !state.error && state.owner === uid();

  // v1.8 §1: the management surface — create, manual join, restore, and (for
  // the active league) administration — lives behind the "Manage leagues"
  // entry so the table leads. The one-step invite join sheet is a separate,
  // unchanged route and never comes through here.
  const managePanel = () => `<div class="manage-panel" data-manage-panel>
    ${createLeagueCard()}
    <form class="league-form" data-join-league>
      <span class="eyebrow">Got a code?</span><h3>Join a league</h3>
      <input name="leagueCode" maxlength="6" value="${joinDefault}" placeholder="ABC234" required>
      <label class="field-label" for="joinNick">Your name in this league</label>
      <input id="joinNick" name="joinNick" maxlength="24" value="${escapeHTML(playerName)}" placeholder="Your name" required>
      <p class="field-hint">This is what your mates will see on the table.</p>
      <button class="primary wide" type="submit">Join league</button>
    </form>
    <form class="restore-card" data-restore>
      <div><strong>Returning on another device?</strong><p>Enter your three-word recovery code to restore your identity, leagues and standings.</p></div>
      <input name="recovery" placeholder="amber-score-oracle">
      <button class="secondary" type="submit">Restore</button>
    </form>
    ${leagueCodes.length && state && !state.error ? leagueSettings(state, isOwner) : ""}
  </div>`;

  // No leagues yet: management IS the screen — there is no table to lead with.
  if (!leagueCodes.length) {
    return `<div class="section-head"><div><span class="eyebrow">Private predictor leagues</span><h2>Manage leagues</h2></div></div>${flash()}${managePanel()}`;
  }

  // Manage view: the standings switcher stays; the panel replaces the table.
  if (leagueManageOpen) {
    // v1.10: the league being administered is the header's — switched from the
    // My Leagues sheet like everywhere else, so no second switcher here.
    return `<div class="section-head"><div><span class="eyebrow">Private predictor leagues</span><h2>Manage leagues</h2></div><button class="secondary" type="button" data-manage-close>Back to table</button></div>${flash()}${managePanel()}`;
  }

  // v1.10 D: the League tab as the prototype draws it.
  if (state && !state.error) {
    // Build 46 · 32: a saved copy whose refresh failed stays, with one small line.
    return `<div class="section-head tab-dup tab-dup-all"><div><span class="eyebrow">${escapeHTML(state.name)}</span><h2>League table</h2></div></div>${flash()}${typeof savedRefreshLineD === "function" ? savedRefreshLineD(state.code, leagueRoundPeriod(state)) : ""}${leagueSliceD(state)}`;
  }
  // Default: the current table is the first substantial object.
  const supportsRounds = leagueSupportsRounds(state);
  // A PLACEHOLDER, never a built panel. Mounted after this shell paints.
  const inner = `<div class="league-results" data-league-results></div>`;
  const content = !state
    ? `<div class="empty"><strong>Loading league...</strong></div>`
    : state.error
      ? (state.loadFailed
        ? loadFailedD(`Couldn't load ${leagueDisplayName(state.code)}`)
        : `<div class="empty"><strong>${escapeHTML(state.error)}</strong></div>`)
      : `<section class="league-card">
          <h2>${escapeHTML(state.name)}</h2>
          ${supportsRounds ? `${roundToggle()}<div class="picker-island" data-picker-island></div>` : ""}
          <div class="slate-slot">${hostSlateControl(state)}</div>
          ${inner}
        </section>`;
  return `<div class="section-head tab-dup"><div><span class="eyebrow">Private predictor leagues</span><h2>League table</h2></div></div>${flash()}${content}<div class="league-actions-foot"><button class="secondary wide" type="button" data-manage-open>Manage leagues</button></div>`;
}

/** 1.12.2 · B4: the auto-pick rule build 69 took off League, back in Rules (the admin's nick when known). */
function rulesAutoPickLine() {
  const state = typeof leagueState !== "undefined" && leagueState && !leagueState.error ? leagueState : null;
  const nick = state?.owner && state.owner !== uid() ? (state.table || []).find((r) => r.uid === state.owner)?.nick : null;
  const who = state?.owner === uid() ? "you" : nick ? escapeHTML(nick) : "your admin";
  return `Not picked by ${who}? Prem Oracle picks the games a day before the first kick-off, so the week always has its games.`;
}

function rulesView() {
  // v1.10 E: the scoring table wears the same badges as every result.
  const rule = (pts, exact, text, pick, ends) => `<li class="score-row">${pointsBadge(pts, { exact, short: true, extra: " score-badge" })}<span class="score-text">${text}</span><span class="score-eg" aria-label="${escapeHTML(`For example, pick ${pick}, ends ${ends}`)}"><span aria-hidden="true">pick ${pick}<br>ends ${ends}</span></span></li>`;
  return `<div class="rules-card">
    <span class="eyebrow">Scoring</span>
    <h2>How Prem Oracle works</h2>
    <p class="rules-lead">Predict the <strong>final scoreline</strong> for each fixture selected for your league.</p>
    <ul class="score-table" aria-label="Scoring">
      ${rule(5, true, "Exact score", "2-1", "2-1")}
      ${rule(2, false, "Correct draw, wrong score", "1-1", "2-2")}
      ${rule(2, false, "Correct winner and goal difference", "2-0", "3-1")}
      ${rule(1, false, "Correct winner only", "1-0", "3-1")}
      ${rule(0, false, "Wrong result or no pick", "2-1", "0-1")}
    </ul>
    <ul class="rules-list">
      <li>Picks lock at scheduled kick-off and then reveal to the league: tap a played game on My Picks to see everyone's pick.</li>
      <li>Postponed or abandoned matches are void until they are rescheduled.</li>
      <li>${rulesAutoPickLine()}</li>
    </ul>
    <p class="rules-attribution">Match data: <a href="https://www.football-data.org/" target="_blank" rel="noopener">football-data.org</a>. Football data provided by the Football-Data.org API.</p>
  </div>`;
}

function flash() {
  return flashMessage ? `<div class="flash flash-${flashTone}">${escapeHTML(flashMessage)}</div>` : "";
}

function setFlash(message, tone = "success") {
  // v1.10 C10: a failure that is only "no connection" is the offline bar's to
  // say, once — never a pop-up per request.
  if (tone === "error" && (offline || /^You're offline\.$|failed to fetch|load failed|network connection/i.test(String(message)))) {
    setOffline(true);
    return;
  }
  flashMessage = message;
  flashTone = tone;
}

// --- v1.10 Slice C · 10 — offline ------------------------------------------------
//
// When the network drops, everything this phone last saw stays on screen and
// one small bar says so: "Offline · showing what this phone last saw" with a
// Retry. Never a blank screen, never an error per request. The bar goes the
// moment any request gets through, or the platform says the connection is back.
let offline = false;
function setOffline(value) {
  const next = !!value;
  const bar = typeof document !== "undefined" ? document.getElementById("offlineBar") : null;
  if (bar) bar.hidden = !next;
  if (next === offline) return;
  offline = next;
  if (!next && typeof clearFlash === "function" && flashTone === "error") clearFlash();
}

async function retryOnline() {
  const bar = document.getElementById("offlineBar");
  const button = bar?.querySelector("[data-offline-retry]");
  if (button) { button.disabled = true; button.textContent = "Retrying…"; }
  try {
    await loadFixtures(true);
    // (Not a startup refresh: the viewer asked, or the connection came back.)
    await Promise.all([activeLeague ? refreshLeague() : null, prefetchLeagueStates()]);
    if (normaliseView(currentView) === "picks") ensurePicksRound();
  } catch { /* still offline: the bar stays */ }
  if (button) { button.disabled = false; button.textContent = "Retry"; }
  render();
}

function clearFlash() {
  flashMessage = "";
  flashTone = "success";
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;",
  }[char]));
}

function appScroller() {
  return document.querySelector("main");
}

function scrollAppToTop() {
  appScroller()?.scrollTo({ top: 0, behavior: "smooth" });
}

// --- D2 · opening the fixture a reminder was about -------------------------
//
// The payload carries a private routing block: { v, f, l }. Everything about
// reading it is defensive, because the alternative to "fall back safely" is
// opening the wrong league — which is worse than opening nothing.

const NOTIFY_PAYLOAD_VERSION = 1;
// v1.9 Slice 2: {v:2,k:"reveal",t} and {v:2,k:"results",d}. A build that predates
// it sees an unknown version and opens My Picks, which is the agreed fallback.
const NOTIFY_MATCHDAY_VERSION = 2;

/**
 * The routing block, or null.
 *
 * Rejects anything it does not recognise rather than guessing: a version it was
 * not written for, a missing fixture, a league this device does not play. A tap
 * that fails these checks still opens the app; it just opens it normally.
 */
function readNotificationRoute(data) {
  const route = data?.po ?? data?.notification?.data?.po ?? null;
  const block = typeof route === "string" ? safeParseJSON(route) : route;
  if (!block) return null;
  // v1.12.1: a darts alert (Darts Oracle's day open / picks lock) is darts' to route.
  if (block.s === "darts" && typeof dartsNotificationRoute === "function") return dartsNotificationRoute(block);
  // v1.9 Slice 2: a reveal or a day's results. The same route a link carries,
  // so a tap and a shared link land on the same screen by the same path.
  if (Number(block.v) === NOTIFY_MATCHDAY_VERSION) {
    // v1.10: the 1-hour lock alert and Round complete ride v2 as well.
    if (block.k === "lock") return lockRouteFromBlock(block);
    if (block.k === "round") return roundRouteFromBlock(block);
    return matchdayRouteFromBlock(block);
  }
  if (Number(block.v) !== NOTIFY_PAYLOAD_VERSION) return null;
  const fixtureId = block.f == null ? "" : String(block.f);
  const league = block.l == null ? "" : String(block.l).toUpperCase();
  if (!league) return null;
  // v1.10: the admin's last-chance reminder opens the fixture picker on the
  // round it names; the succession alert opens that league's League tab.
  if (block.r === "picker") return { fixtureId: "", league, screen: "picker", period: block.p == null ? null : String(block.p) };
  if (block.r === "league") return { fixtureId: "", league, screen: "league" };
  // A league with no fixture is a week-level notice ("Matchweek 13 is set"):
  // that league's My Picks, with no card to open.
  return { fixtureId, league };
}

async function clearOverlaysForRoute(route) {
  closeLeaguesSheet();
  for (const id of ["profileDialog", "notifyDialog", "nickDialog"]) {
    const dialog = document.getElementById(id);
    if (dialog?.open) dialog.close();
  }
  if (quickPick) { quickPick = null; renderQuickPick(); }
  // The recovery moment steps aside unacknowledged — and its continuation
  // (where Quick pick was going) is dropped: the alert decides the screen now.
  const recovery = document.getElementById("recoveryDialog");
  if (recovery?.open) { recoveryContinue = null; recovery.close(); }
  const toPicker = route?.screen === "picker";
  if (pickerOpen && !toPicker) {
    // The picker's own close path: the selection is saved as a draft first.
    const pending = saveSlateDraft();
    closeFixturePicker();
    try { await pending; } catch { /* the draft is best-effort, as on ×  */ }
  }
}

/** v1.10 lock alert: one game → its card in My Picks; several → My Picks. */
function lockRouteFromBlock(block) {
  const league = block.l == null ? "" : String(block.l).toUpperCase();
  const fixtureId = block.r === "match" && block.f != null ? String(block.f) : "";
  return league ? { fixtureId, league } : null;
}

/** v1.10 Round complete: Week complete (the podium), in one of the leagues it names. 1.11: on League. */
function roundRouteFromBlock(block) {
  const leagues = (Array.isArray(block.places) ? block.places : [])
    .map((place) => String(place?.l || "").toUpperCase()).filter(Boolean);
  return leagues.length ? { tab: "podium", leagues, slot: block.s == null ? null : String(block.s) } : null;
}

function safeParseJSON(value) {
  try { return JSON.parse(value); } catch { return null; }
}

/**
 * Follow a tap to the exact fixture card.
 *
 * Activates the league the worker chose — the device cannot be told which
 * league it had selected, so the payload's is the only one either side agrees
 * on — then opens the Schedule on that fixture's week and expands its card.
 *
 * Every failure is a fallback, never an error: a league that was left, a
 * fixture amended out, a payload from a version this build predates. In each
 * case the app opens where it always opened.
 */
async function openNotificationTarget(route) {
  externallyRouted = true;
  externalRouteAt = Date.now();
  // v1.10: an alert's screen is never left under something else — the My
  // Leagues sheet, Profile, Quick pick (its membership and saved picks are
  // already kept) or a fixture picker (its selection kept as a draft).
  await clearOverlaysForRoute(route);
  if (!route) { currentView = "picks"; render({ scrollTop: true }); return "fallback:no-route"; }
  if (route.sport === "darts" && typeof openDartsNotification === "function") return openDartsNotification(route);
  if (MATCHDAY_VIEWS.includes(route.view)) return `matchday:${await followLinkRoute(route)}`;
  // v1.10 Round complete: the selected league if it is one of them, else the
  // first this device plays. 1.11 (build 47): Results is gone, so Week complete
  // stands on the League tab, with "‹ League" to step back to the table.
  if (route.tab === "podium") {
    const played = route.leagues.filter((code) => leagueCodes.includes(code));
    const target = played.includes(activeLeague) ? activeLeague : played.sort()[0];
    if (target && activeLeague !== target) setActiveLeague(target, false);
    matchdayScreen = null;
    resultsSheetId = null;
    podiumListOpen = null;
    leagueManageOpen = false;
    adminLiveOpen = null;
    // v1.10 E: the alert's screen is Week complete — the podium of the round it
    // names when this league played that round, else the latest settled one.
    roundCompleteOpen = null;
    podiumFrom = "league";
    weekCompleteByTap = false;   // P1: an alert's (or launch's) Week complete never asks
    await navigateToView("league");

    const state = target ? leagueStateFor(target) : null;
    if (state) {
      const named = route.slot != null && isSlotKey(route.slot) && isSlotKey(state.currentPeriod) ? route.slot : null;
      roundCompleteOpen = named ?? latestCompletePeriod(state);
      if (roundCompleteOpen != null) {
        // "‹ League" steps back to that week's own table (and its podium link).
        leagueBoard = "week";
        leagueRoundSel = { ...leagueRoundSel, [target]: String(roundCompleteOpen) === String(state.currentPeriod) ? null : roundCompleteOpen };
        render({ scrollTop: true });
        return "opened:week-complete";
      }
    }
    return target ? "opened:league" : "fallback:unknown-league";

  }
  const { fixtureId, league } = route;
  // v1.10: the admin reminder (→ the fixture picker) and succession (→ League).
  if (route.screen === "league" || route.screen === "picker") {
    if (!leagueCodes.includes(league)) { await navigateToView("league"); return "fallback:unknown-league"; }
    if (activeLeague !== league) setActiveLeague(league, false);
    matchdayScreen = null;
    leagueManageOpen = false;
    await navigateToView("league");
    // Still the admin, and the round still to set: open the picker on it.
    if (route.screen === "picker" && route.period && leagueState?.code === league && leagueState.owner === uid()) {
      openFixturePicker(route.period);
      render();
      return "opened:picker";
    }
    return "opened:league";
  }
  if (leagueCodes.includes(league) && activeLeague !== league) {
    setActiveLeague(league, false);
  }
  matchdayScreen = null;   // a reveal or scorecard left open is not this alert's screen
  await navigateToView("picks");
  if (!fixtureId) return leagueCodes.includes(league) ? "opened:league" : "fallback:unknown-league";
  const match = fixtureById(fixtureId);
  if (!match) return "fallback:unknown-fixture";
  render();
  await nextPaint();
  // My Picks shows the host's published slate, so a fixture outside it is
  // genuinely not on this screen — a fallback, exactly as an unknown one is.
  const row = document.querySelector(`[data-pick-row="${cssEscape(fixtureId)}"]`);
  if (!row) return "fallback:not-on-screen";
  // Build 54: the opened match is its own screen and starts at its top, "‹ All
  // picks" included, as a tap opens it. (Centring the card here scrolled a long
  // reveal list so far that the back link sat half under the header.)
  expandPick(fixtureId);
  return "opened";
}

/**
 * Attribute selectors need escaping; fixture ids are feed-supplied.
 *
 * The fallback class is written with escape sequences rather than a literal
 * quote so the pattern stays readable next to the selector it protects.
 */
const cssEscape = (value) => (window.CSS?.escape
  ? window.CSS.escape(String(value))
  : String(value).replace(/[\u0022\u005C]/g, "\\$&"));

// --- v1.9 Slice 2 · Matchday comes alive ----------------------------------------
//
// Three screens that sit ON My Picks — the tab bar stays where it is — and are
// reached three ways that all end in followLinkRoute: an alert tap, a link, and
// a button inside the app (so a web player, who gets no alerts, still has them).
//
//   reveal     /reveal-slot's answer for one kick-off slot. Nothing is drawn
//              from any cache: the server refuses (409) before the slot is
//              sealed and locked, and a refusal or a failure is the failure
//              card, never somebody's pick from memory.
//   scorecard  one UK day: that day's table, then every match and every pick.
//              Drawn from the round reads the League tab already makes — the
//              same server gate, the same points.
//   results    "Your results": each league's latest settled week, from the same
//              round reads plus the season table this device already holds.

const MATCHDAY_VIEWS = ["reveal", "scorecard", "results"];
const UK_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Rows a list shows before "+ N more" — the reveal's server cap, and the scorecard's. */
const MATCHDAY_ROWS_SHOWN = 8;
/** How long "Week 13 results ›" stays on My Picks once the next week is open. */
const RESULTS_LINK_MS = 24 * 60 * 60 * 1000;
const RESULTS_LINK_SEEN = "prem_oracle_results_link_seen";

function matchdayRouteFromBlock(block) {
  if (block?.k === "reveal") {
    const t = Number(block.t);
    return Number.isSafeInteger(t) && t > 0 ? { view: "reveal", t } : null;
  }
  if (block?.k === "results") {
    const d = String(block.d ?? "");
    return UK_DATE_RE.test(d) ? { view: "scorecard", d } : null;
  }
  return null;
}

/** `?view=reveal&t=…`, `?view=scorecard&d=…` or `?view=results`, or null. */
function matchdayRouteFromSearch(search) {
  let params;
  try { params = new URLSearchParams(search || ""); } catch { return null; }
  const view = String(params.get("view") || "").toLowerCase();
  if (view === "reveal") return matchdayRouteFromBlock({ k: "reveal", t: params.get("t") });
  if (view === "scorecard") return matchdayRouteFromBlock({ k: "results", d: params.get("d") });
  if (view === "results") return { view: "results" };
  return null;
}

// --- dates, in the league's own clock -----------------------------------------

/** "2026-11-28" for an instant, on the UK calendar. */
function ukDateOf(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const ukNoon = (day) => new Date(`${day}T12:00:00Z`);
/** "Saturday" */
const ukWeekday = (day) => new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(ukNoon(day));
/** "Sat 28 Nov" */
const ukShortDate = (day) => new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "numeric", month: "short", timeZone: "UTC",
}).format(ukNoon(day)).replace(",", "");
/** "15:00" */
const ukClock = (ms) => new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit", minute: "2-digit", timeZone: "Europe/London",
}).format(new Date(ms));

/** The week before this one: a matchweek number, or the previous Tuesday's window. */
function previousPeriod(period, state = null) {
  if (period == null) return null;
  // v1.10: a round slot's predecessor is the slot before it in the league's
  // own list, as the server named them; before the league's first slot it is
  // the last calendar week (Tuesday–Monday) that ends before the slot begins.
  if (isSlotKey(period)) {
    const earlier = Object.keys(state?.periodLabels || {})
      .filter((key) => isSlotKey(key) && comparePeriods(key, period) < 0).sort(comparePeriods);
    if (earlier.length) return earlier[earlier.length - 1];
    const anchor = Date.parse(`${String(period).slice(1, 11)}T12:00:00Z`);
    return windowKeyFor(anchor - (String(period).endsWith("-we") ? 4 : 1) * 86400000);
  }
  if (isWindowKey(period)) {
    const tuesday = new Date(`${String(period).slice(1)}T12:00:00Z`);
    return `w${new Date(tuesday.getTime() - 7 * 86400000).toISOString().slice(0, 10)}`;
  }
  const n = Number(period);
  return Number.isInteger(n) && n > 1 ? String(n - 1) : null;
}

/** "Matchweek 13" in a Premier League league, "Week 13" in a mixed one — the existing rule. */
const weekWording = (period) => periodLabel(period);

const leagueStateFor = (code) =>
  (leagueState?.code === code && !leagueState.error ? leagueState : null)
  || (leagueStates[code] && !leagueStates[code].error ? leagueStates[code] : null);

// --- rounds -------------------------------------------------------------------

/** One league's week, fresh where possible and this device's copy where not. */
async function loadMatchdayRound(code, period) {
  const key = `${code}:${period}`;
  const cached = cachedRoundState(code, period);
  try {
    // Build 46 · 32: a saved week on screen makes this a background refresh.
    const round = await fetchState(roundStatePath(code, period), cached ? { background: true } : undefined);
    cacheRoundState(code, period, round);
    roundLoadFailed.delete(key);
    roundRefreshFailed.delete(key);
    return round;
  } catch (error) {
    // The saved week stays; the screen says the refresh failed (offline, the
    // offline bar says it). With nothing saved, the screen offers Retry.
    if (!error?.offline) (cached ? roundRefreshFailed : roundLoadFailed).add(key);
    return cached;
  }
}

/** A week that has been published and has finished — the only kind with results. */
/** The published week's fixture ids, in the host's order. */
const roundIds = (round) => [...(slateIdsOf(round) || [])];

const roundSettled = (round) => !!(round && !round.error && round.complete && roundIds(round).length);

// --- the one place a pick becomes a pill --------------------------------------

/**
 * v1.10 E · THE points badge. Colours rise with the points — grey 0, pale
 * green 1, green 2, gold 🎯 5 — and 🎯 marks an exact score and nothing else.
 * `short` is the mates' sheet's and the Rules table's "🎯 +5"; the long form,
 * "🎯 +5 exact", is a game card's. 0 is "0", never "+0". Each badge says
 * itself in words to VoiceOver.
 */
function pointsSpoken(pts, exact = false) {
  if (exact) return `Exact score, ${pts} points`;
  if (!pts) return "No points";
  return `${pts} point${pts === 1 ? "" : "s"}`;
}
function pointsBadge(pts, { exact = pts === 5, short = false, extra = "" } = {}) {
  const n = Number(pts) || 0;
  const tier = exact ? 5 : n >= 2 ? 2 : n === 1 ? 1 : 0;
  const kind = exact ? "exact" : n > 0 ? "result" : "miss";
  const text = exact ? `🎯 +${n}${short ? "" : " exact"}` : n > 0 ? `+${n}` : "0";
  return `<span class="pick-pill pick-pill-${kind} pts-badge pts-${tier}${extra}" role="img" aria-label="${escapeHTML(pointsSpoken(n, exact))}">${text}</span>`;
}

/**
 * The Slice 1 pill, for anybody's pick. Points are the server's where it sent
 * them (every scorecard row) and scorePickLocal's for the viewer's own rows.
 */
function pointsPill({ none, pts, exact }) {
  if (none) return `<span class="pick-pill pick-pill-none">No pick</span>`;
  if (pts == null) return "";
  return pointsBadge(pts, { exact: !!exact });
}

const pointsWords = (pts) => `${pts} point${pts === 1 ? "" : "s"}`;

/** One person's line: name (YOU), their pick or "No pick", and the pill. */
function matchdayRow(row, { extra = false, pill = true } = {}) {
  const pick = row.none ? "No pick" : `${row.p1}-${row.p2}`;
  const spoken = `${row.you ? "You" : row.nick}, ${row.none ? "no pick" : `picked ${pick}`}${
    pill && row.none ? ", 0 points" : pill && row.pts != null ? `, ${pointsWords(row.pts)}${row.exact ? ", exact score" : ""}` : ""}`;
  return `<li class="md-row${row.you ? " is-you" : ""}${row.none ? " is-none" : ""}${extra ? " is-extra" : ""}" aria-label="${escapeHTML(spoken)}">
    <span class="md-nick" aria-hidden="true">${escapeHTML(row.nick)}${row.you ? ` <em class="md-you">YOU</em>` : ""}</span>
    <span class="md-pick${row.none ? " is-none" : ""}" aria-hidden="true">${row.none ? "No pick" : escapeHTML(pick)}</span>
    ${pill ? `<span class="md-pill" aria-hidden="true">${row.none
    // "No pick" is already said in the pick column; on a finished match it scored an honest 0.
    ? `<span class="pick-pill pick-pill-none">0</span>` : pointsPill(row)}</span>` : ""}
  </li>`;
}

/** The viewer first, then every mate (1.12.3 · 3: all of them, no "+ N more"; the list scrolls in its card). */
function matchdayRowList(rows, key, { pill = true } = {}) {
  const you = rows.filter((row) => row.you);
  const mates = rows.filter((row) => !row.you);
  return `<ul class="md-rows is-all md-scroll" data-md-rows="${escapeHTML(key)}">${
    [...you.map((row) => matchdayRow(row, { pill })),
      ...mates.map((row) => matchdayRow(row, { pill }))].join("")
  }</ul>`;
}

// --- the screen ---------------------------------------------------------------

let matchdayScreen = null;
let matchdayGeneration = 0;

/**
 * 1.11 (build 47): Results is folded into My Picks. A day's results (the
 * Matchday results alert, `?view=scorecard&d=…`) and every old Results door
 * (`?view=results`, "Week 13 results ›") land on My Picks, on the round that
 * day's games belong to when this league still shows it, else on the round My
 * Picks opens on anyway. Never a blank or a screen that no longer exists.
 */
async function openPicksForResults(route = {}) {
  matchdayScreen = null;
  resultsSheetId = null;
  whosIn = null;
  const code = activeLeague;
  await navigateToView("picks");
  if (code && code === activeLeague && route.d && UK_DATE_RE.test(String(route.d))) {
    const hit = picksRounds(code).open.find((entry) => entry.fixtures.some((f) => ukDateOf(f.startAt) === route.d));
    if (hit) { picksRoundSel = { ...picksRoundSel, [code]: hit.period }; expandedPickId = null; render({ scrollTop: true }); return "picks:round"; }
  }
  return "picks";
}

async function openMatchdayScreen(route) {
  // 1.11: "Your results" went with the Results tab. (A day's scorecard stays,
  // from My Picks' own "Tuesday's scorecard ›"; alerts and links skip it — see
  // followLinkRoute.)
  if (route?.view === "results") return openPicksForResults(route);
  const screen = { ...route, status: "loading", id: ++matchdayGeneration, openedAt: clockMs() };
  // Build 44 · 26: Mates' picks seen before opens on that answer at once.
  const kept = route.view === "reveal" ? revealCached(route.t) : null;
  if (kept) { applyReveal(screen, kept.data); screen.from = "cache"; }
  matchdayScreen = screen;
  // v1.9 build 39: the tab change is STARTED, not awaited first. Its tail warms
  // every other league's /state and fetches missing fixture lists (Championship
  // included) — seconds on a phone — and a scorecard drawn from the device copy
  // must never wait for any of it. currentView is set synchronously inside, so
  // the screen below renders on My Picks as before.
  const navigated = navigateToView("picks");
  appScroller()?.scrollTo({ top: 0 });
  const fromKept = screen.status === "ready";
  await loadMatchdayScreen(screen);
  if (screen.view === "reveal") noteMatesOpen(screen, fromKept);
  await navigated;
}

function closeMatchdayScreen() {
  matchdayScreen = null;
  render({ scrollTop: true });
}

async function loadMatchdayScreen(screen) {
  try {
    if (screen.view === "reveal") await loadRevealScreen(screen);
    else if (screen.view === "scorecard") await loadScorecardScreen(screen);
    else await loadResultsScreen(screen);
  } catch (error) {
    // Build 44 · 26: a refresh that fails over a view already on screen keeps
    // that view and says so in one line ("Couldn't refresh · Retry").
    if (screen.status === "ready" && screen.data) {
      screen.refreshFailed = true;
    } else {
      // v1.10 D: a reveal the server refused because it is not sealed yet is
      // "check back", never "check your connection".
      // Any other ANSWER from the server is our failure, not their connection.
      screen.status = screen.view === "reveal" && error?.status === 409 ? "notYet"
        : Number.isInteger(error?.status) ? "serverFailed" : "failed";
    }
  }
  if (screen === matchdayScreen) {
    render();
    if (screen.view === "scorecard") {
      screen.paintedView = matchdayScreenView();
      noteScorecardOpen(screen);
      // The final paint: whatever settles afterwards (a quiet refresh, other
      // leagues, the banner) — the same screen, or a repaint if it changed.
      screen.settling?.then((repainted) => noteScorecardFinal(screen, repainted));
    }
  }
}

// --- v1.9 build 38: how long a scorecard takes to show -------------------------
//
// Tap to first content, the last ten opens, kept in memory only and shown in
// the diagnostics the viewer copies from Profile. No uid, no league, no date.
const clockMs = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
const scorecardOpens = [];

function noteScorecardOpen(screen) {
  if (screen.status !== "ready" || !Number.isFinite(screen.openedAt)) return;
  const entry = { ms: Math.max(0, Math.round(clockMs() - screen.openedAt)), from: screen.from || "network", final: null };
  screen.openEntry = entry;
  scorecardOpens.push(entry);
  if (scorecardOpens.length > 10) scorecardOpens.shift();
}

/** When everything behind the first paint has landed: repainted, or not. */
function noteScorecardFinal(screen, repainted) {
  const entry = screen.openEntry;
  if (!entry || !Number.isFinite(screen.openedAt)) return;
  entry.final = { ms: Math.max(0, Math.round(clockMs() - screen.openedAt)), from: repainted ? "network" : "unchanged" };
}

// Build 44 · 26: Mates' picks opens, the last ten, for the diagnostics Adam can
// copy from Profile — first paint (kept copy or network) and the refresh behind
// it. No uid, league or pick: just milliseconds.
const matesOpens = [];
function noteMatesOpen(screen, kept) {
  if (!Number.isFinite(screen.openedAt)) return;
  const now = Math.max(0, Math.round(clockMs() - screen.openedAt));
  matesOpens.push({ first: kept ? 0 : now, from: kept ? "kept" : "network", refresh: kept ? now : null, failed: !!screen.refreshFailed || screen.status !== "ready" });
  if (matesOpens.length > 10) matesOpens.shift();
}
function matesOpenLines() {
  if (!matesOpens.length) return [];
  return ["", "mates' picks opens — first paint / refresh behind it, ms from tap (newest last):",
    ...matesOpens.map((e) => `  first ${e.first} ms ${e.from}${e.refresh == null ? "" : `  ·  refresh ${e.refresh} ms`}${e.failed ? "  ·  refresh failed" : ""}`)];
}

function scorecardOpenLines() {
  if (!scorecardOpens.length) return [];
  return ["", "scorecard opens — first paint / final paint, ms from tap (newest last):",
    ...scorecardOpens.map((entry) => `  first ${entry.ms} ms ${entry.from}` +
      (entry.final ? `  ·  final ${entry.final.ms} ms ${entry.final.from}` : "  ·  final pending"))];
}

function matchdayScreenView() {
  const screen = matchdayScreen;
  const back = (label = "My Picks", attr = "data-md-close") =>
    `<button type="button" class="md-back" ${attr}>‹ ${escapeHTML(label)}</button>`;
  if (screen.status === "loading") {
    return `${back()}<div class="section-head"><div><span class="eyebrow">${escapeHTML(matchweekLeagueName())}</span>
      <h2>${screen.view === "results" ? "Your results" : screen.view === "scorecard" ? "Scorecard" : "Mates' picks"}</h2>
      ${pickSummarySkeleton(null)}</div></div>
      <div class="pick-list" aria-busy="true">${Array(PICK_SKELETON_ROWS).fill(0).map(() => pickRowSkeleton()).join("")}</div>`;
  }
  if (screen.status === "notYet") return `${back()}${revealNotYetCard()}`;
  if (screen.status === "serverFailed") return `${back()}${serverFailedCard()}`;
  if (screen.status === "failed") return `${back()}${picksLoadFailedCard()}`;
  if (screen.view === "reveal") return revealScreenView(screen, back);
  if (screen.view === "scorecard") return scorecardScreenView(screen, back);
  return `${back()}${yourResultsBlock(resultsSnapshot().cards, { heading: true })}`;
}

// --- P2 / P3 · the reveal -----------------------------------------------------

/**
 * Build 44 · 26: Mates' picks opens on the last answer this phone was given for
 * this kick-off, then refreshes it in place. Only the SERVER's answer is ever
 * kept — it exists only once the reveal is sealed after kick-off — and nothing
 * is kept or shown for a kick-off still to come, so no pick can show early.
 */
const REVEAL_CACHE_KEY = "prem_oracle_reveal_cache";
const REVEAL_CACHE_MAX = 6;
const REVEAL_FRESH_MS = 60 * 1000;
const revealInflight = new Map();

function revealCacheRead() {
  try { return JSON.parse(localStorage.getItem(REVEAL_CACHE_KEY) || "{}") || {}; } catch { return {}; }
}

/** The kept answer for kick-off `t`, for this player only, and only after kick-off. */
function revealCached(t) {
  if (!(Number(t) <= Date.now())) return null;
  const entry = revealCacheRead()[`${uid()}|${Number(t)}`];
  return entry?.data ? entry : null;
}

function revealCacheWrite(t, data) {
  if (!(Number(t) <= Date.now())) return;
  const all = revealCacheRead();
  all[`${uid()}|${Number(t)}`] = { data, at: Date.now() };
  const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, REVEAL_CACHE_MAX);
  try { localStorage.setItem(REVEAL_CACHE_KEY, JSON.stringify(Object.fromEntries(keep))); } catch { /* a speed-up, not data */ }
}

/** One /reveal-slot read per kick-off at a time; the answer is kept. */
function fetchReveal(t) {
  const key = `${uid()}|${Number(t)}`;
  if (revealInflight.has(key)) return revealInflight.get(key);
  // Build 46 · 32: the kept answer on screen makes this a background refresh.
  const request = api(`/reveal-slot?uid=${encodeURIComponent(uid())}&t=${encodeURIComponent(t)}`, undefined,
    { timeoutMs: typeof revealCached === "function" && revealCached(t) ? API_TIMEOUT_MS : API_FIRST_LOAD_MS })
    .then((data) => { revealCacheWrite(t, data); return data; })
    .finally(() => revealInflight.delete(key));
  revealInflight.set(key, request);
  return request;
}

/** Warms Mates' picks for a kick-off already played, so the tap finds it here. */
function prefetchReveal(t) {
  if (!API || !(Number(t) <= Date.now())) return;
  const cached = revealCached(t);
  if (cached && Date.now() - cached.at < REVEAL_FRESH_MS) return;
  fetchReveal(t).catch(() => { /* the screen fetches again when opened */ });
}

function applyReveal(screen, data) {
  screen.data = data;
  screen.status = "ready";
  // The share is drawn from the server's answer and nothing else: that answer
  // only exists because the server's lock check passed.
  screen.shareable = true;
  const pairs = revealPairs(data);
  if (pairs.length === 1 && !screen.pair) screen.pair = pairs[0].key;
}

async function loadRevealScreen(screen) {
  const data = await fetchReveal(screen.t);
  if (screen !== matchdayScreen) return;
  applyReveal(screen, data);
  screen.from = screen.from === "cache" ? "cache" : "network";
  screen.refreshFailed = false;
  // Build 41 · 8: the round's own reveal (every eligible pick, after lock) so
  // the share card can carry every mate, not the slot's first eight.
  for (const league of data?.leagues || []) if (league.period != null) requestResultsRound(league.code, league.period);
}

function revealPairs(data) {
  const pairs = [];
  for (const league of data?.leagues || []) {
    for (const fixture of league.fixtures || []) {
      pairs.push({ key: `${league.code}|${fixture.id}`, league, fixture });
    }
  }
  return pairs;
}

/** Build 44 · 26: the one line a failed refresh leaves over a kept view. */
function refreshFailedLineD(attr) {
  return `<p class="refresh-failed-d" role="status">Couldn't refresh · <button type="button" class="link-d" ${attr}>Retry</button></p>`;
}

/**
 * Build 46 · 32: nothing saved and the read failed — a friendly state with a
 * real Retry, never a dead end. It also retries by itself when the app comes
 * back to the foreground or the network returns.
 */
function loadFailedD(what) {
  return `<div class="load-failed-d" role="status"><strong>${escapeHTML(what)}</strong>
    <p>We'll try again when you come back to the app or your connection returns.</p>
    <button type="button" class="cta-d load-failed-retry" data-load-retry>Retry</button></div>`;
}

/** The small line over a saved copy whose refresh failed — offline, the offline bar says it instead. */
function savedRefreshLineD(code, period) {
  if (offline) return "";
  const failed = leagueRefreshFailed.has(code) || (period != null && roundRefreshFailed.has(`${code}:${period}`));
  return failed ? refreshFailedLineD("data-load-retry") : "";
}

const anyLoadFailed = () => !!(leagueLoadFailed.size || leagueRefreshFailed.size || roundLoadFailed.size || roundRefreshFailed.size
  || picksLoadTimedOut || leagueState?.loadFailed);

let retryingLoads = null;
let retryQueued = false;
/**
 * Every failed read, once more: from Retry, a return to the foreground, or the
 * network coming back. One at a time — the foreground and "online" often fire
 * together. A Retry asked for while one is running is not dropped: it runs
 * once that one ends, if anything is still failed (the running one may have
 * set off before the network came back).
 */
function retryFailedLoads() {
  if (!API) return retryingLoads;
  if (retryingLoads) { retryQueued = true; return retryingLoads; }
  const weeks = [...new Set([...roundLoadFailed, ...roundRefreshFailed])];
  for (const key of weeks) { resultsRoundFlights.delete(key); resultsRoundDone.delete(key); }
  roundLoadFailed.clear();
  roundRefreshFailed.clear();
  leagueRefreshFailed.clear();
  // Back to the loading state while it asks — not the error.
  if (leagueState?.loadFailed) leagueState = null;
  const firstLoad = activeLeague && leagueLoadFailed.has(activeLeague) && !confirmedLeagues.has(activeLeague);
  render();
  const league = firstLoad ? retryPicksLoad() : activeLeague ? refreshLeague() : Promise.resolve();
  for (const key of weeks) {
    const at = key.indexOf(":");
    requestResultsRound(key.slice(0, at), key.slice(at + 1));
  }
  retryingLoads = Promise.resolve(league).catch(() => {}).finally(() => {
    retryingLoads = null;
    render();
    if (retryQueued) { retryQueued = false; if (anyLoadFailed()) retryFailedLoads(); }
  });
  return retryingLoads;
}

function revealScreenView(screen, back) {
  // Offline, the offline bar already says so (with its own Retry): one message, not two.
  const failedLine = screen.refreshFailed && !offline ? refreshFailedLineD("data-reveal-retry") : "";
  return revealScreenBody(screen, back).replace(/(<\/div><\/div>)/, `$1${failedLine}`);
}

function revealScreenBody(screen, back) {
  const pairs = revealPairs(screen.data);
  const locked = screen.data?.lockAt ? `Picks locked at ${ukClock(Date.parse(screen.data.lockAt))}` : "Picks locked";
  if (!pairs.length) {
    return `${back()}<div class="section-head"><div><span class="eyebrow">Just kicked off</span><h2>Mates' picks</h2>
      <p class="pick-summary">${escapeHTML(locked)}</p></div></div>
      <div class="launch-card"><strong>Nothing to reveal in your leagues.</strong></div>`;
  }
  const open = screen.pair && pairs.find((pair) => pair.key === screen.pair);
  if (open) {
    return `${pairs.length > 1 ? back("All kick-offs", "data-reveal-hub") : back()}${revealCardView(open, locked, screen)}`;
  }
  // F3: grouped by LEAGUE, so one fixture in two leagues is plainly two cards.
  const groups = (screen.data.leagues || []).filter((league) => league.fixtures?.length).map((league) =>
    `<section class="md-league" data-reveal-league="${escapeHTML(league.code)}">
      <h3 class="md-league-head">${escapeHTML(league.name || league.code)}<span> · ${escapeHTML(league.weekLabel || "")}</span></h3>
      ${league.fixtures.map((fixture) => `<button type="button" class="md-hub-row" data-reveal-pair="${escapeHTML(`${league.code}|${fixture.id}`)}"
        aria-label="${escapeHTML(`${fixture.player1} against ${fixture.player2}, see picks`)}">
        <span class="pick-row-match" aria-hidden="true">${teamBadge(fixture.player1)}<span class="pick-row-v">v</span>${teamBadge(fixture.player2)}</span>
        <span class="md-see" aria-hidden="true">See ›</span>
      </button>`).join("")}
    </section>`).join("");
  return `${back()}<div class="section-head"><div><span class="eyebrow">Just kicked off</span><h2>Mates' picks</h2>
    <p class="pick-summary">${escapeHTML(locked)}</p></div></div>${groups}`;
}

/**
 * 1.12.3 · 3: everyone in the league. /reveal-slot sends 8 rows (and "more");
 * the round's own reveal (/round, members only, filled once the game locks) has
 * them all — used whenever it holds this game, read again when it doesn't yet.
 */
function revealAllRows(league, fixture) {
  if (league?.period == null || typeof cachedRoundState !== "function") return null;
  const round = cachedRoundState(league.code, league.period);
  const entry = (round?.reveal || []).find((e) => String(e.id) === String(fixture.id));
  if (!entry?.revealed || !Array.isArray(entry.picks)) {
    const key = `${league.code}:${league.period}`;
    if ((Number(fixture.more) || 0) > 0 && typeof refreshMatesRound === "function" && Date.now() - (matesPicksReread.get(key) || 0) > 20e3) {
      matesPicksReread.set(key, Date.now());
      refreshMatesRound(league.code, league.period);
    }
    return null;
  }
  const me = uid();
  return entry.picks.map((p) => ({ uid: p.uid, nick: p.nick, you: p.uid === me, p1: p.p1, p2: p.p2, none: p.p1 == null || p.p2 == null }))
    .sort((a, b) => (b.you - a.you) || String(a.nick).localeCompare(String(b.nick)));
}

function revealCardView({ league, fixture }, locked, screen) {
  const rows = revealAllRows(league, fixture) || (fixture.rows || []).map((row) => ({ ...row, none: !!row.noPick }));
  return `<div class="section-head"><div>
      <span class="eyebrow">${escapeHTML(league.name || league.code)} · ${escapeHTML(league.weekLabel || "")}</span>
      <h2 class="md-fixture-title"><span class="pick-row-match" aria-hidden="true">${teamBadge(fixture.player1)}<span class="pick-row-v">v</span>${teamBadge(fixture.player2)}</span>
        <span class="sr-only">${escapeHTML(`${fixture.player1} against ${fixture.player2}`)}</span></h2>
      <p class="pick-summary">${escapeHTML(locked)}</p></div></div>
    <ul class="md-rows is-all md-scroll" data-reveal-rows>${rows.map((row) => matchdayRow(row, { pill: false })).join("")}</ul>
    <button type="button" class="secondary wide md-share" data-reveal-share="${escapeHTML(`${league.code}|${fixture.id}`)}"${
      screen.shareable ? "" : " disabled"}>Share picks</button>
    ${alertOffer("reveal")}`;
}

// --- D · the day's scorecard ----------------------------------------------------

/**
 * The leagues with games on this UK day, from what each league has published —
 * never the competition calendar. One period per league: a day sits in one week.
 */
function scorecardLeagues(day) {
  const out = [];
  for (const code of [...leagueCodes].sort()) {
    const state = leagueStateFor(code);
    if (!state) continue;
    const ids = (state.lineupFixtureIds || []).map(String).filter((id) => {
      const match = fixtureById(id);
      return match && ukDateOf(match.startAt) === day && !isVoidFixture(match) && !isPostponed(match);
    });
    if (!ids.length) continue;
    const first = fixtureById(ids[0]);
    const period = state.mixed ? mixedPeriodOf(first) : (first.matchday == null ? null : String(first.matchday));
    if (period == null) continue;
    out.push({ code, name: state.name || leagueNames[code] || code, period, ids });
  }
  return out;
}

/**
 * v1.9 build 38: a settled day is immutable, so the device's own copy of the
 * week is enough to draw it. A day counts as fully settled in that copy when
 * every one of the league's fixtures that day is marked settled or void there.
 */
function dayFullySettled(round, league) {
  if (!round || round.error || !Array.isArray(round.reveal)) return false;
  const entries = new Map(round.reveal.map((entry) => [String(entry.id), entry]));
  return (league?.ids || []).length > 0 && league.ids.every((id) => {
    const entry = entries.get(String(id));
    return !!entry && (entry.settled === true || entry.voided === true) && Array.isArray(entry.picks);
  });
}

const usableRound = (round) => !!(round && !round.error && round.reveal);

/**
 * Draws from the device copy at once when it has the chosen league's week,
 * and waits only for that one league otherwise. Everything else — other
 * leagues' chips, the week-complete banner, a quiet refresh of a day that was
 * not fully settled when saved — lands afterwards and repaints only if the
 * screen actually changed.
 */
async function loadScorecardScreen(screen) {
  // Missing fixture lists (a second competition, the Championship) are STARTED
  // here and awaited only when no league can be placed on this day without
  // them — a cold install. A day the device already knows draws now.
  const fixturesLanded = Promise.resolve().then(() => loadFixturesForLeagues()).catch(() => {});
  let leagues = scorecardLeagues(screen.d);
  if (!leagues.length) {
    await fixturesLanded;
    leagues = scorecardLeagues(screen.d);
  }
  screen.leagues = leagues;
  if (!leagues.length) { screen.status = "empty"; return; }
  if (!leagues.some((league) => league.code === screen.league)) {
    // The league on screen if it played that day; otherwise the reminders'
    // own rule, the lowest code.
    screen.league = (leagues.find((league) => league.code === activeLeague) || leagues[0]).code;
  }
  screen.rounds = {};
  const stale = [];
  for (const league of leagues) {
    const copy = cachedRoundState(league.code, league.period);
    if (usableRound(copy)) screen.rounds[league.code] = copy;
    if (!dayFullySettled(copy, league)) stale.push(league);
  }
  const fetches = new Map(stale.map((league) => [league.code, loadMatchdayRound(league.code, league.period).then((round) => {
    if (usableRound(round)) screen.rounds[league.code] = round;
  }).catch(() => {})]));
  // Where the first paint came from, for the diagnostics timer.
  if (!usableRound(screen.rounds[screen.league])) {
    screen.from = "network";
    await fetches.get(screen.league);
  } else {
    screen.from = fetches.has(screen.league) ? "device+refresh" : "device";
  }
  screen.status = usableRound(screen.rounds[screen.league]) ? "ready" : "failed";
  // The rest never holds the screen up. A fixture list that lands late may
  // place another league on this day: its chip and week join the screen.
  const lateLeagues = fixturesLanded.then(async () => {
    const more = scorecardLeagues(screen.d).filter((league) => !screen.leagues.some((known) => known.code === league.code));
    if (!more.length) return;
    screen.leagues = [...screen.leagues, ...more].sort((a, b) => (a.code < b.code ? -1 : 1));
    await Promise.all(more.map(async (league) => {
      const copy = cachedRoundState(league.code, league.period);
      const round = dayFullySettled(copy, league) ? copy : await loadMatchdayRound(league.code, league.period).catch(() => null);
      if (usableRound(round)) screen.rounds[league.code] = round;
    }));
  });
  screen.settling = Promise.all([...fetches.values(), ensureResultsRounds().catch(() => 0), lateLeagues]).then(() => {
    if (screen !== matchdayScreen || screen.status !== "ready") return false;
    const view = matchdayScreenView();
    if (view === screen.paintedView) return false;
    render();
    screen.paintedView = view;
    return true;
  });
}

/** The day, worked out from one league's round: who scored what, match by match. */
function scorecardModel(screen) {
  const league = (screen.leagues || []).find((entry) => entry.code === screen.league);
  const round = screen.rounds?.[screen.league];
  if (!league || !round) return null;
  const me = uid();
  const entries = new Map((round.reveal || []).map((entry) => [String(entry.id), entry]));
  const ids = [...league.ids].sort((a, b) => byKickoffAsc(fixtureById(a), fixtureById(b)));
  const totals = new Map();
  const matches = ids.map((id) => {
    const entry = entries.get(id);
    const fixture = fixtureById(id);
    const rows = (entry?.revealed ? entry.picks || [] : []).map((pick) => ({ ...pick, you: pick.uid === me }));
    for (const row of rows) {
      const total = totals.get(row.uid) || { uid: row.uid, nick: row.nick, you: row.you, pts: 0, exact: 0 };
      total.pts += entry.settled ? Number(row.pts || 0) : 0;
      total.exact += entry.settled && row.exact ? 1 : 0;
      totals.set(row.uid, total);
    }
    // F1: the viewer first, then the mates by what that match earned them.
    rows.sort((a, b) => (a.you === b.you ? 0 : a.you ? -1 : 1)
      || (Number(b.pts ?? -1) - Number(a.pts ?? -1))
      || String(a.nick || "").localeCompare(String(b.nick || "")));
    return { id, fixture, entry, settled: !!entry?.settled, rows };
  });
  const table = [...totals.values()].sort((a, b) => b.pts - a.pts || String(a.nick).localeCompare(String(b.nick)));
  // Build 51: the day's places on points, "=" where shared (the one formatter).
  const places = pointsPlaces(table);
  table.forEach((row) => { row.rank = places.get(row.uid).rank; row.place = placeText(row.rank, places.get(row.uid).tied, { short: true }); });
  const lastDay = roundIds(round).map((id) => ukDateOf(fixtureById(id)?.startAt)).filter(Boolean).sort().pop();
  return { league, round, matches, table, weekComplete: roundSettled(round) && lastDay === screen.d };
}

function scorecardScreenView(screen, back) {
  const title = `${ukWeekday(screen.d)}'s scorecard`;
  if (screen.status === "empty") {
    return `${back()}<div class="section-head"><div><span class="eyebrow">${escapeHTML(ukShortDate(screen.d))}</span><h2>${escapeHTML(title)}</h2></div></div>
      <div class="launch-card"><strong>No games in your leagues that day.</strong></div>`;
  }
  const model = scorecardModel(screen);
  if (!model) return `${back()}${picksLoadFailedCard()}`;
  const week = weekWording(model.league.period);
  const chips = screen.leagues.length > 1
    ? `<div class="md-chips" role="group" aria-label="League">${screen.leagues.map((league) =>
      `<button type="button" class="md-chip${league.code === screen.league ? " is-on" : ""}" data-scorecard-league="${escapeHTML(league.code)}"
        aria-pressed="${league.code === screen.league ? "true" : "false"}">${escapeHTML(league.name)}</button>`).join("")}</div>`
    : "";
  const tableRows = model.table.map((row) => ({ ...row, none: false, p1: null, p2: null }));
  const dayTable = `<section class="md-section"><h3 class="md-subhead">Today's table</h3>
    <ol class="md-rows md-table" data-md-rows="table">${
      [...tableRows.filter((row) => row.you), ...tableRows.filter((row) => !row.you)]
        .map((row, i) => ({ row, extra: !row.you && i > MATCHDAY_ROWS_SHOWN - (tableRows.some((r) => r.you) ? 0 : 1) }))
        .sort((a, b) => a.row.rank - b.row.rank || (a.row.you ? -1 : b.row.you ? 1 : 0) || String(a.row.nick).localeCompare(String(b.row.nick)))
        .map(({ row }, i) => dayTableRow(row, i >= MATCHDAY_ROWS_SHOWN && !row.you)).join("")
    }</ol>${dayTableMore(tableRows)}</section>`;
  const matches = model.matches.map((match) => scorecardMatch(match)).join("");
  return `${back()}
    ${model.weekComplete ? weekCompleteBanner(model) : ""}
    <div class="section-head"><div><span class="eyebrow">${escapeHTML(`${ukShortDate(screen.d)} · ${week}`)}</span>
      <h2>${escapeHTML(title)}</h2></div></div>
    ${chips}${dayTable}${matches}
    <button type="button" class="secondary wide md-share" data-scorecard-share>Share scorecard</button>
    ${alertOffer("results")}`;
}

function dayTableRow(row, extra) {
  const spoken = `${ordinal(row.rank)}, ${row.you ? "you" : row.nick}, ${pointsWords(row.pts)}`;
  return `<li class="md-row${row.you ? " is-you" : ""}${extra ? " is-extra" : ""}" aria-label="${escapeHTML(spoken)}">
    <span class="md-rank" aria-hidden="true">${escapeHTML(row.place || String(row.rank))}</span>

    <span class="md-nick" aria-hidden="true">${escapeHTML(row.nick)}${row.you ? ` <em class="md-you">YOU</em>` : ""}</span>
    <span class="md-pill" aria-hidden="true"><span class="pick-pill ${row.pts > 0 ? "pick-pill-result" : "pick-pill-miss"}">${row.pts > 0 ? `+${row.pts}` : "0"}</span></span>
  </li>`;
}

function dayTableMore(rows) {
  const hidden = rows.filter((row, i) => !row.you && i >= MATCHDAY_ROWS_SHOWN).length;
  return hidden ? `<button type="button" class="md-more" data-md-more="table">+ ${hidden} more mate${hidden === 1 ? "" : "s"}</button>` : "";
}

function scorecardMatch(match) {
  const { fixture, entry } = match;
  if (!fixture) return "";
  const score = entry?.settled && entry.result
    ? `<span class="md-score">${entry.result.p1}-${entry.result.p2}</span><span class="pick-row-caption">FT</span>`
    : `<span class="pick-row-word">${entry?.voided ? "Void" : "Pending"}</span>`;
  const spoken = `${fixture.player1} ${entry?.result ? `${entry.result.p1}, ${fixture.player2} ${entry.result.p2}, full time` : `against ${fixture.player2}`}`;
  return `<section class="md-section md-match" data-scorecard-match="${escapeHTML(match.id)}">
    <h3 class="md-match-head" aria-label="${escapeHTML(spoken)}"><span aria-hidden="true">${teamBadge(fixture.player1)}</span>
      <span class="md-match-score" aria-hidden="true">${score}</span><span aria-hidden="true">${teamBadge(fixture.player2)}</span></h3>
    ${matchdayRowList(match.rows, match.id, { pill: match.settled })}
  </section>`;
}

function weekCompleteBanner(model) {
  const { cards } = resultsSnapshot();
  const summary = resultsSummary(cards);
  const pts = summary.leagues ? summary.pts : Number((model.round.table || []).find((row) => row.uid === uid())?.pts || 0);
  const won = summary.leagues ? summary.won : ((model.round.winners || []).includes(uid()) ? 1 : 0);
  const label = `${weekWording(model.league.period)} complete`.toUpperCase();
  return `<button type="button" class="md-banner" data-open-results>
    <span class="md-banner-title">${escapeHTML(label)}</span>
    <span>${escapeHTML(`+${pts} pts · ${won} week${won === 1 ? "" : "s"} won`)}</span>
    <span>Your weekly and season places · See ›</span>
  </button>`;
}

// --- D · Your results ---------------------------------------------------------

/** Each league's latest settled week, from rounds this device already holds. */
function resultsSnapshot() {
  const me = uid();
  const cards = [];
  const missing = [];
  for (const code of leagueCodes) {
    const state = leagueStateFor(code);
    const period = previousPeriod(state?.currentPeriod, state);
    if (!state || period == null) continue;
    const round = cachedRoundState(code, period);
    if (!round) { missing.push({ code, period }); continue; }
    if (!roundSettled(round)) continue;
    const card = resultsCard(state, round, period, me);
    if (card) cards.push(card);
  }
  return { cards, missing };
}

/** Fetches whatever resultsSnapshot could not answer from this device. */
async function ensureResultsRounds() {
  const { missing } = resultsSnapshot();
  await Promise.all(missing.map(({ code, period }) => loadMatchdayRound(code, period)));
  return missing.length;
}

async function loadResultsScreen(screen) {
  await ensureResultsRounds();
  screen.status = resultsSnapshot().cards.length ? "ready" : "failed";
}

/**
 * One league's card. Points and places are the server's tables; the season
 * movement is P4's rule — the season rank now against the rank on season
 * points less this week's, both by shared rank.
 */
function resultsCard(state, round, period, me) {
  const weekRow = (round.table || []).find((row) => row.uid === me);
  if (!weekRow) return null;
  const weekPts = new Map((round.table || []).map((row) => [row.uid, Number(row.pts || 0)]));
  const season = state.table || [];
  const seasonRank = sharedRankByUid(season).get(me) ?? null;
  const before = sharedRankByUid(season.map((row) => ({ uid: row.uid, pts: Number(row.pts || 0) - (weekPts.get(row.uid) || 0) })));
  const previous = before.get(me);
  const exactIds = new Set();
  for (const entry of round.reveal || []) {
    if (entry.settled && (entry.picks || []).some((pick) => pick.uid === me && pick.exact)) exactIds.add(String(entry.id));
  }
  return {
    code: state.code,
    name: state.name || leagueNames[state.code] || state.code,
    period,
    label: weekWording(period),
    weekPts: Number(weekRow.pts || 0),
    weekRank: sharedRankByUid(round.table).get(me),
    // Build 49: the places as shown, "=" where shared (the season's is the table's own rank).
    weekPlace: weekPlaceOf(round.table, me).text,
    // Build 56: the week-finish emoji (the Cabinet's set) from the same place.
    weekMedal: resultsMedal(weekPlaceOf(round.table, me).rank),
    seasonPlace: seasonPlaceOf(season, me).text,
    winner: (round.winners || []).includes(me),
    seasonRank,
    seasonMove: seasonRank != null && previous != null ? previous - seasonRank : null,
    exactIds,
  };
}

function resultsSummary(cards) {
  const exact = new Set();
  for (const card of cards) for (const id of card.exactIds) exact.add(id);
  return {
    leagues: cards.length,
    pts: cards.reduce((sum, card) => sum + card.weekPts, 0),
    exact: exact.size,
    won: cards.filter((card) => card.winner).length,
  };
}

/** The season ▲/▼/– the League tab draws, through the same movementMark. */
function resultsMoveBadge(move) {
  const mark = movementMark(move);
  return `<span class="movement movement-${mark.dir}">${mark.glyph}${mark.magnitude ? mark.magnitude : ""}</span>`;
}

/** Build 56: 1st/=1st 🏆, 2nd/=2nd 🥈, 3rd/=3rd 🥉, else none — the Cabinet's emoji. */
function resultsMedal(rank) {
  return ({ 1: PLACE_EMOJI.gold, 2: PLACE_EMOJI.silver, 3: PLACE_EMOJI.bronze })[rank] || "";
}

function yourResultsBlock(cards, { heading = false } = {}) {
  if (!cards.length) return "";
  const s = resultsSummary(cards);
  const label = cards.find((card) => card.code === activeLeague)?.label || cards[0].label;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  // Build 45 · 28: "🎯 N exact" only when N > 0, everywhere — never "🎯 0 exact scores".
  const line = `+${s.pts} pts across ${plural(s.leagues, "league")}${s.exact ? ` · 🎯 ${plural(s.exact, "exact score")}` : ""} · ${plural(s.won, "week")} won`;
  return `<section class="results-block" data-your-results aria-label="Your results">
    <div class="results-summary">
      <span class="eyebrow">${escapeHTML(label)} · settled</span>
      ${heading ? "<h2>Your results</h2>" : "<h3>Your results</h3>"}
      <p>${escapeHTML(line)}</p>
    </div>
    ${cards.map((card) => `<button type="button" class="results-league" data-results-league="${escapeHTML(card.code)}" data-results-period="${escapeHTML(card.period)}"
      aria-label="${escapeHTML(`${card.name}: this week ${ordinal(card.weekRank)} with ${pointsWords(card.weekPts)}${card.winner ? ", week winner" : ""}; season ${card.seasonRank == null ? "unranked" : ordinal(card.seasonRank)}, ${movementMark(card.seasonMove || 0).label.toLowerCase()}. Open this week's table`)}">
      <span class="results-league-name" aria-hidden="true">${escapeHTML(card.name)}${card.winner ? ` <span class="results-winner">WEEK WINNER</span>` : ""}</span>
      <span class="results-league-line" aria-hidden="true">This week ${escapeHTML(card.weekPlace)} · +${card.weekPts}</span>
      <span class="results-league-line" aria-hidden="true">Season ${escapeHTML(card.seasonPlace)} ${resultsMoveBadge(card.seasonMove || 0)}</span>

      <span class="results-medal" aria-hidden="true">${card.weekMedal || ""}</span>
      <span class="results-go" aria-hidden="true">›</span>
    </button>`).join("")}
  </section>`;
}

/**
 * Build 55 (Adam, 7 Dec): a "Your results" row opens League for THAT league, on
 * "This week", stepped back to the week the row speaks for (the settled one, even
 * once the next is published) — its table, "🏆 Week N podium ›" and "Week N
 * games ›" below. Build 56: no back button — the My Picks tab is the way back.
 */

function openResultsLeague(code, period) {
  matchdayScreen = null;
  if (leagueCodes.includes(code) && activeLeague !== code) setActiveLeague(code, false);
  leagueBoard = "week";
  // Pinned to the row's week, never "the current one": the next week can be
  // published between this paint and the League tab's own refresh.
  leagueRoundSel = { ...leagueRoundSel, [code]: String(period) };
  if (!cachedRoundState(code, period)) requestResultsRound(code, period);
  roundCompleteOpen = null;
  weekGamesOpen = null;
  resultsSheetId = null;
  podiumListOpen = null;
  navigateToView("league");
}

// --- My Picks: results mode, and the slim link ------------------------------

/**
 * Results mode: the league's latest week has settled and the next is not yet
 * open. Everyone gets it, alert on or off, web or iOS. The moment the next week
 * opens, picks win.
 */
function resultsModeFor(state) {
  if (!state || matchweekSlate(state) || !state.awaitingPublish) return null;
  const period = previousPeriod(state.currentPeriod, state);
  if (period == null) return null;
  const round = cachedRoundState(state.code, period);
  if (!round) { requestResultsRound(state.code, period); return null; }
  return roundSettled(round) ? { period, round } : null;
}

const resultsRoundFlights = new Set();
/** v1.10 D: round reads that have finished, answered or not. */
const resultsRoundDone = new Set();
function requestResultsRound(code, period) {
  const key = `${code}:${period}`;
  if (!API || resultsRoundFlights.has(key)) return;
  resultsRoundFlights.add(key);
  // v1.10 D: a flight that ends (answered or not) is no longer "loading".
  loadMatchdayRound(code, period).then(() => { resultsRoundDone.add(key); render(); }).catch(() => { resultsRoundDone.add(key); render(); });
}

function resultsLinkSeenAt(code, period) {
  const key = `${RESULTS_LINK_SEEN}:${code}:${period}`;
  try {
    const seen = Number(localStorage.getItem(key));
    if (Number.isFinite(seen) && seen > 0) return seen;
    const now = Date.now();
    localStorage.setItem(key, String(now));
    return now;
  } catch {
    return Date.now();
  }
}

/**
 * "Week 13 results ›" for a day after the next week opens, then gone. Timed
 * from the moment this device first showed it, so a week published days before
 * the last one settled still gets its day.
 */
function resultsSlimLink(state) {
  const period = previousPeriod(state?.currentPeriod, state);
  if (period == null) return "";
  const round = cachedRoundState(state.code, period);
  if (!roundSettled(round)) { if (!round) requestResultsRound(state.code, period); return ""; }
  if (Date.now() - resultsLinkSeenAt(state.code, period) > RESULTS_LINK_MS) return "";
  return `<button type="button" class="results-link" data-open-results>${escapeHTML(weekWording(period))} results ›</button>`;
}

// --- shares, drawn only from what the screen holds ---------------------------

function shareScorecardNow() {
  const screen = matchdayScreen;
  const model = screen?.view === "scorecard" && screen.status === "ready" ? scorecardModel(screen) : null;
  if (!model) return;
  const top = model.table.filter((row) => row.pts > 0 && row.pts === model.table[0]?.pts);
  const day = ukWeekday(screen.d).toUpperCase();
  const card = {
    league: model.league.name,
    headline: `${ukWeekday(screen.d)}'s scorecard · ${ukShortDate(screen.d)}`,
    // The day's own honour: "TUESDAY'S TOP SCORER" / "2 pts". No week label —
    // the headline already names the day and date.
    heroEyebrow: top.length > 1 ? `${day}'S JOINT TOP SCORERS` : `${day}'S TOP SCORER`,
    heroName: top.map((row) => row.nick).join(" & ") || "Nobody",
    heroLine: `${top[0]?.pts ?? 0} pts`,
    podium: [],
    rows: model.table.map((row) => ({ rank: row.rank, nick: row.nick, pts: row.pts, exact: row.exact, movement: null, place: null })),
    code: model.league.code,
    link: inviteLinkFor(model.league.code),
  };
  const { hero, m } = weeklyCardGeometry(card.rows.length);
  const plan = { pages: m.pages, rows: card.rows.length, page: (page) => drawWeeklyPage(card, hero, m, page) };
  const stem = `prem-oracle-scorecard-${screen.d}`;
  const nameFor = (index) => (plan.pages > 1 ? `${stem}-${index + 1}-of-${plan.pages}.png` : `${stem}.png`);
  if (plan.pages === 1) { shareCardFile([cardPng(plan.page(0), nameFor(0))]); return; }
  const at = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  sharePagesSequentially(plan, { nameFor, rows: plan.rows, startedAt: at(), at });
}

function shareRevealNow(key) {
  const screen = matchdayScreen;
  // Only an answer this session's /reveal-slot gave, for a pair it named.
  if (screen?.view !== "reveal" || !screen.shareable) return;
  const pair = revealPairs(screen.data).find((entry) => entry.key === key);
  if (!pair) return;
  // Build 41 · 8: every mate on the one image, when this phone holds the round.
  const canvas = drawRevealCard(pair, revealCardRows(pair.league, pair.fixture));
  shareCardFile([cardPng(canvas, `prem-oracle-picks-${pair.fixture.id}.png`)]);
}

/* --- Build 41 · 15: "Share this result" ------------------------------------------
 * One purple 1080×1920 card for ONE played fixture: a slim two-line header
 * ("League · MW13 · FT", then (HOME) 2 – 0 (AWAY) and the exact/result line),
 * every player's name, pick and fixed-width points badge ("you" in green), and
 * the one-line footer. Played games only — the share is built from the same
 * revealed, settled rows PICKS AND POINTS shows, so it can never carry a pick
 * before its kick-off. Two columns past 22 players, so it is always one image. */
// Build 41 · H3 tidy: rows grow to fill the card (14 players no longer leave a
// band under the list), capped at 112 so a small league isn't cartoonish.
const RESULT_CARD = { body: "#420A42", headH: 230, footH: 150, single: 22, maxRow: 112, gap: 6 };
const BADGE_STYLE = {
  5: { bg: ["#FFE07A", "#F2C14E"], ink: "#3D2A00" },
  2: { bg: "#14E77C", ink: "#0B3D22" },
  1: { bg: "#DDF7E9", ink: "#0B6B3A" },
  0: { bg: "#ECEFF4", ink: "#3A4152" },
};

/** A team circle on the card: the live badge's colours and three-letter code. */
function drawCardCrest(ctx, cx, cy, r, team, { code = Math.round(r * 0.62) } = {}) {
  const marker = TEAM_MARKERS[team] || { bg: "#ECFFF5", fg: "#38003C", border: "#B9F8D8" };
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = marker.bg;
  ctx.fill();
  ctx.lineWidth = Math.max(3, r * 0.12);
  ctx.strokeStyle = marker.border;
  ctx.stroke();
  ctx.fillStyle = marker.fg;
  ctx.font = cardFont(900, code);
  ctx.textAlign = "center";
  ctx.fillText(teamCode(team), cx, cy + code * 0.355);
  ctx.textAlign = "left";
}

/** One fixed-size points badge, centred text, in the pointsBadge colours. */
function drawCardBadge(ctx, x, y, w, h, pts, exact) {
  const tier = exact ? 5 : pts >= 2 ? 2 : pts === 1 ? 1 : 0;
  const style = BADGE_STYLE[tier];
  if (Array.isArray(style.bg) && ctx.createLinearGradient) {
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, style.bg[0]);
    g.addColorStop(1, style.bg[1]);
    ctx.fillStyle = g;
  } else ctx.fillStyle = Array.isArray(style.bg) ? style.bg[1] : style.bg;
  roundedRect(ctx, x, y, w, h, h * 0.25);
  ctx.fill();
  ctx.fillStyle = style.ink;
  ctx.font = cardFont(900, Math.round(h * 0.5));
  ctx.textAlign = "center";
  ctx.fillText(exact ? `🎯 +${pts}` : pts > 0 ? `+${pts}` : "0", x + w / 2, y + h * 0.68);
  ctx.textAlign = "left";
}

/** The one-line footer: "PREM ORACLE · <tagline>", then "Join league CODE · link". */
function drawSlimFooter(ctx, y, { code, link }, tagline) {
  ctx.fillStyle = CARD.line;
  ctx.fillRect(CARD_PAD, y, CARD_W - CARD_PAD * 2, 2);
  ctx.fillStyle = CARD.green;
  ctx.font = cardFont(900, 36);
  ctx.fillText("PREM ORACLE", CARD_PAD, y + 62);
  const brand = ctx.measureText("PREM ORACLE").width;
  ctx.fillStyle = CARD.ink;
  ctx.fillText(` · ${tagline}`, CARD_PAD + brand, y + 62);
  // Fitted to the card's margins: a long link shrinks, it never runs off the edge.
  drawFitted(ctx, `Join league ${code} · ${link}`, CARD_PAD, y + 110, CARD_W - CARD_PAD * 2,
    { weight: 800, max: 26, min: CARD_TYPE_FLOOR, colour: CARD.muted });
}

/** Rows into one or two columns: one up to 22 players, then two, always one card. */
/**
 * v1.12.1 · 7: a share card with a short table leaves no big empty band. The rows
 * grow to their cap first; when even capped rows can't fill the frame, the card
 * gets shorter — never below `min` (square) — and whatever is left is split above and below the rows. A table
 * that fills the frame is drawn exactly as before.
 */
function shortCardHeight(n, rowH, cap, { top, below, full, min }) {
  if (rowH < cap) return full;            // the rows already fill the frame: as before
  return Math.max(min, Math.min(full, Math.ceil(top + n * rowH + below)));
}
const CARD_H_SQUARE = 1080;

function resultCardLayout(count, top, bottom, { maxRow = RESULT_CARD.maxRow, single = RESULT_CARD.single } = {}) {
  const columns = count > single ? 2 : 1;
  const perColumn = Math.max(1, Math.ceil(count / columns));
  const rowH = Math.min(maxRow, Math.floor((bottom - top) / perColumn));
  const colGap = 24;
  const colW = (CARD_W - CARD_PAD * 2 - colGap * (columns - 1)) / columns;
  return { columns, perColumn, rowH, colW, colGap };
}

/**
 * Build 46 · 30: the result card is 4:5 (1080×1350), like the nudge card, so a
 * chat shows it whole. A taller header: league name and "MWN · FT", then the
 * two team circles (120px, the live badge) either side of the score, centred,
 * and the summary under them. Rows grow to fill the rest (7 players fill it);
 * a big league's rows shrink, in two columns past 16.
 */
const RESULT_45 = { h: CARD_H_45, headH: 340, footH: 150, maxRow: 180, single: 16, r: 60 };
function drawResultCard({ league, fixture, model }) {
  const R = RESULT_45;
  // v1.12.1 · 7: a short table makes a shorter card (down to square), never an empty band.
  const fit = resultCardLayout(model.rows.length, R.headH + CARD_GAP, R.h - R.footH - CARD_GAP, { maxRow: R.maxRow, single: R.single });
  const H = fit.columns === 1 ? shortCardHeight(fit.perColumn, fit.rowH, R.maxRow, { top: R.headH + CARD_GAP, below: CARD_GAP + R.footH, full: R.h, min: CARD_H_SQUARE }) : R.h;
  const { canvas, ctx } = cardCanvas(H, { background: RESULT_CARD.body, height: H });
  const actual = finalScore(fixture);
  ctx.fillStyle = CARD.brand;
  ctx.fillRect(0, 0, CARD_W, R.headH - 8);
  ctx.fillStyle = CARD.green;
  ctx.fillRect(0, R.headH - 8, CARD_W, 8);
  const tag = `MW${fixture.matchday ?? ""} · FT`;
  ctx.font = cardFont(900, 32);
  const tagW = ctx.measureText(tag).width;
  drawFitted(ctx, league.name || league.code, CARD_PAD, 88, CARD_W - CARD_PAD * 2 - tagW - 24, { max: 52, min: 30 });
  ctx.textAlign = "right";
  ctx.fillStyle = CARD.green;
  ctx.font = cardFont(900, 32);
  ctx.fillText(tag, CARD_W - CARD_PAD, 88);
  // (HOME) 2 – 1 (AWAY), centred.
  const cx = CARD_W / 2;
  const cy = 196;
  ctx.font = cardFont(900, 84);
  const score = `${actual[0]} – ${actual[1]}`;
  const scoreW = ctx.measureText(score).width;
  const apart = scoreW / 2 + 40 + R.r;
  drawCardCrest(ctx, cx - apart, cy, R.r, fixture.player1);
  drawCardCrest(ctx, cx + apart, cy, R.r, fixture.player2);
  ctx.textAlign = "center";
  ctx.fillStyle = CARD.ink;
  ctx.font = cardFont(900, 84);
  ctx.fillText(score, cx, cy + 30);
  drawFitted(ctx, model.summary, cx, 304, CARD_W - CARD_PAD * 2, { weight: 800, max: 32, min: CARD_TYPE_FLOOR, colour: CARD.muted, align: "center" });
  ctx.textAlign = "left";
  // Rows, grown to fill the space between header and footer.
  let top = R.headH + CARD_GAP;
  const footY = H - R.footH;
  const rows = model.rows;
  const lay = resultCardLayout(rows.length, top, footY - CARD_GAP, { maxRow: R.maxRow, single: R.single });
  top += Math.max(0, Math.floor((footY - CARD_GAP - top - lay.perColumn * lay.rowH) / 2));
  const badgeW = lay.columns === 1 ? 140 : 112;
  const badgeH = Math.round(Math.min(60, lay.rowH * 0.58));
  rows.forEach((row, index) => {
    const col = Math.floor(index / lay.perColumn);
    const x = CARD_PAD + col * (lay.colW + lay.colGap);
    const y = top + (index % lay.perColumn) * lay.rowH;
    ctx.fillStyle = index % 2 ? CARD.rowAlt : CARD.row;
    ctx.fillRect(x, y, lay.colW, lay.rowH - 4);
    const base = y + (lay.rowH - 4) / 2;
    const type = Math.round(Math.min(44, lay.rowH * 0.44));
    const pickW = lay.columns === 1 ? 120 : 96;
    // v1.12.1 · 6: every name the same on a shared card — no own tag, no own-name colour.
    drawFitted(ctx, row.nick, x + 20, base + type * 0.36, lay.colW - badgeW - pickW - 56,
      { max: type, min: CARD_TYPE_FLOOR, colour: CARD.ink });
    ctx.textAlign = "center";
    ctx.fillStyle = row.none ? CARD.muted : CARD.ink;
    ctx.font = cardFont(900, row.none ? Math.round(type * 0.7) : type);
    ctx.fillText(row.none ? "No pick" : `${row.p1}-${row.p2}`, x + lay.colW - badgeW - 20 - pickW / 2, base + type * 0.36);
    ctx.textAlign = "left";
    drawCardBadge(ctx, x + lay.colW - badgeW - 16, base - badgeH / 2, badgeW, badgeH, row.pts, row.exact);
  });
  drawSlimFooter(ctx, footY, { code: league.code, link: inviteLinkFor(league.code) }, "Think you can call it?");
  return canvas;
}

/** The tap: the played fixture's card, through the share sheet. */
function shareResultNow(id) {
  const fixture = fixtureById(id);
  if (!fixture || matchweekRowState(fixture) !== "settled") return;
  const model = picksAndPointsModel(fixture);
  if (!model) return;
  const league = { code: model.code, name: leagueDisplayName(model.code) };
  const canvas = drawResultCard({ league, fixture, model });
  shareCardFile([cardPng(canvas, `prem-oracle-result-${fixture.id}.png`)]);
}


/**
 * Build 45 · 28: the words sent with the result card from the Results sheet.
 * "BRE 1-1 ARS · 0 of 7 got it. Next one's TOT v FUL at 20:00 👀 {link}" —
 * the "Next one's…" part only when this league has a game still to kick off.
 */

/** The Results sheet's "⇧ Share this result": item 15's card, through the share sheet. */
function shareSheetResult(code, period, id) {
  const match = fixtureById(id);
  const model = match ? picksAndPointsFrom(cachedRoundState(code, period), match, code) : null;
  if (!model) return;
  const league = { code, name: leagueDisplayName(code) };
  let png = null;
  try {
    png = cardPng(drawResultCard({ league, fixture: match, model }), `prem-oracle-result-${match.id}.png`);
  } catch {
    png = null;
  }
  traceTap("sheet-result-share", { card: !!png, rows: model.rows.length });
  if (png) shareCardFile([png]);
  else cardShareFailed();   // 1.12.3: never typed text in the picture's place
}

/* --- Build 41 · H3: the share images (items 8, 14 and 17) --------------------------
 * Every card is ONE purple 1080×1920 image through the same canvas pipeline as
 * drawRevealCard (cardCanvas → cardPng → shareCardFile): the slim two-line
 * header (#38003C, the #00FF87 bar), rows that fill the frame, and the one-line
 * "PREM ORACLE · …" footer with the join code and link. */

/** "Matchweek 13" → "MW13", "Week 13" → "WK13"; a round slot keeps its name. */
const roundTag = (label) => String(label || "").split(" · ")[0]
  .replace(/^Matchweek (\d+)$/, "MW$1").replace(/^Week (\d+)$/, "WK$1").toUpperCase();

/** The slim header: league name (cut with …) with a green tag on the right, then `sub(y)`. */
function drawCardSlimHead(ctx, title, tag, sub) {
  const H = RESULT_CARD.headH;
  ctx.fillStyle = CARD.brand;
  ctx.fillRect(0, 0, CARD_W, H - 8);
  ctx.fillStyle = CARD.green;
  ctx.fillRect(0, H - 8, CARD_W, 8);
  ctx.font = cardFont(900, 32);
  const tagW = tag ? ctx.measureText(tag).width + 24 : 0;
  drawFitted(ctx, title, CARD_PAD, 92, CARD_W - CARD_PAD * 2 - tagW, { max: 52, min: 30 });
  if (tag) {
    ctx.textAlign = "right";
    ctx.fillStyle = CARD.green;
    ctx.font = cardFont(900, 32);
    ctx.fillText(tag, CARD_W - CARD_PAD, 92);
    ctx.textAlign = "left";
  }
  sub(168);
}

/* --- 8 · the picks card: every mate on one image ---------------------------------- */

/**
 * The rows the picks card shows. The reveal slot sends the first eight and a
 * count; the round this phone already reads (the same /state the Results sheet
 * uses) carries every eligible member's pick once the game has locked — so
 * when it holds this fixture, revealed, with every row, the card has them all.
 * Nothing here can show a pick early: both sources are the server's, after lock.
 */
function revealCardRows(league, fixture) {
  const round = league?.period == null ? null : cachedRoundState(league.code, league.period);
  const entry = (round?.reveal || []).find((e) => String(e.id) === String(fixture.id));
  const total = Number(fixture.total) || (fixture.rows || []).length;
  if (entry?.revealed && Array.isArray(entry.picks) && entry.picks.length >= total) {
    const me = uid();
    return entry.picks.map((p) => ({ nick: p.nick, you: p.uid === me, p1: p.p1, p2: p.p2, noPick: p.p1 == null || p.p2 == null }))
      .sort((a, b) => a.nick.localeCompare(b.nick));   // v1.12.1 · 6: nobody first
  }
  return fixture.rows || [];
}

function drawRevealCard({ league, fixture }, rows = fixture.rows || []) {
  // v1.10 E: the picks card's body runs #180020 → #420A42; build 41 · 8: one image for everyone.
  const more = Math.max(0, (Number(fixture.total) || 0) - rows.length);
  // v1.12.1 · 7: roomier rows (to 140), and a short list makes a shorter card (down to square).
  const REVEAL_ROW = 140;
  const fit = resultCardLayout(rows.length + (more ? 1 : 0), RESULT_CARD.headH + CARD_GAP, CARD_H_PX - RESULT_CARD.footH - CARD_GAP, { maxRow: REVEAL_ROW });
  const H = fit.columns === 1 ? shortCardHeight(fit.perColumn, fit.rowH, REVEAL_ROW, { top: RESULT_CARD.headH + CARD_GAP, below: CARD_GAP + RESULT_CARD.footH, full: CARD_H_PX, min: CARD_H_SQUARE }) : CARD_H_PX;
  const { canvas, ctx } = cardCanvas(H, { background: CARD_PICKS_WASH, height: H });
  const players = rows.length + more;
  drawCardSlimHead(ctx, league.name || league.code, roundTag(league.weekLabel), (y) => {
    drawCardCrest(ctx, CARD_PAD + 28, y - 2, 28, fixture.player1);
    ctx.fillStyle = CARD.muted;
    ctx.font = cardFont(900, 30);
    ctx.textAlign = "center";
    ctx.fillText("v", CARD_PAD + 84, y + 9);
    ctx.textAlign = "left";
    drawCardCrest(ctx, CARD_PAD + 140, y - 2, 28, fixture.player2);
    drawFitted(ctx, `picks locked · ${players} ${players === 1 ? "player" : "players"}`, CARD_PAD + 190, y + 10, CARD_W - CARD_PAD * 2 - 190,
      { weight: 800, max: 30, min: CARD_TYPE_FLOOR, colour: CARD.muted });
  });
  let top = RESULT_CARD.headH + CARD_GAP;
  const footY = H - RESULT_CARD.footH;
  const lay = resultCardLayout(rows.length + (more ? 1 : 0), top, footY - CARD_GAP, { maxRow: REVEAL_ROW });
  top += Math.max(0, Math.floor((footY - CARD_GAP - top - lay.perColumn * lay.rowH) / 2));
  rows.forEach((row, index) => {
    const col = Math.floor(index / lay.perColumn);
    const x = CARD_PAD + col * (lay.colW + lay.colGap);
    const y = top + (index % lay.perColumn) * lay.rowH;
    ctx.fillStyle = index % 2 ? CARD.rowAlt : CARD.row;
    ctx.fillRect(x, y, lay.colW, lay.rowH - 4);
    const type = Math.round(Math.min(44, lay.rowH * 0.46));
    const base = y + (lay.rowH - 4) / 2 + type * 0.36;
    const pickW = lay.columns === 1 ? 170 : 130;
    drawFitted(ctx, row.nick, x + 20, base, lay.colW - pickW - 40,
      { max: type, min: CARD_TYPE_FLOOR, colour: CARD.ink });
    ctx.textAlign = "right";
    ctx.fillStyle = row.noPick ? CARD.muted : CARD.ink;
    ctx.font = cardFont(row.noPick ? 700 : 900, row.noPick ? Math.round(type * 0.8) : type);
    ctx.fillText(row.noPick ? "No pick" : `${row.p1}-${row.p2}`, x + lay.colW - 20, base);
    ctx.textAlign = "left";
  });
  if (more) {
    // Only when this phone holds just the reveal slot's eight.
    const index = rows.length;
    const x = CARD_PAD + Math.floor(index / lay.perColumn) * (lay.colW + lay.colGap);
    const y = top + (index % lay.perColumn) * lay.rowH;
    drawFitted(ctx, `+ ${more} more mate${more === 1 ? "" : "s"}`, x + 20, y + lay.rowH / 2 + 10, lay.colW - 40,
      { weight: 800, max: 28, min: CARD_TYPE_FLOOR, colour: CARD.muted });
  }
  drawSlimFooter(ctx, footY, { code: league.code, link: inviteLinkFor(league.code) }, "Think you can call it?");
  return canvas;
}

/* --- 14 · "Share my week" ------------------------------------------------------------ */

/**
 * The round's card: points, this week's place (shared ranks, "=2nd"), the
 * season place, and every game with its final score, your pick and its points.
 * Build 48: also AS IT STANDS, once a game in the round has finished (the
 * strip's "YOUR WEEK +N pts"). Then a game not yet at full time is "v" with
 * "to play" or "in play" — never your pick (a pick is never shown before its
 * kick-off, and the card goes anywhere) and never a badge.
 */
function weekCardModel(state, period, me = uid()) {
  const round = state ? cachedRoundState(state.code, period) : null;
  if (!state || !round || round.error) return null;
  const settled = roundSettled(round);
  const finishedOne = roundIds(round).some((id) => { const f = fixtureById(id); return f && matchweekRowState(f) === "settled"; });
  if (!settled && !finishedOne) return null;
  const table = round.table || [];
  const mine = table.find((r) => r.uid === me);
  // Build 49: the one place formatter ("=" where shared).
  const weekPlace = weekPlaceOf(table, me);
  const label = roundNameD(state, period).split(" · ")[0];
  const games = roundIds(round).map((id) => fixtureById(id)).filter(Boolean).map((match) => {
    const rowState = matchweekRowState(match);
    const voided = ["postponed", "void"].includes(rowState);
    // Build 48: as it stands, a game not yet at full time carries no pick and no points.
    if (!settled && !voided && rowState !== "settled") {
      return { home: match.player1, away: match.player2, score: null, voided: false, pending: rowState === "in-progress" || rowState === "locked" ? "in play" : "to play", you: null, pts: 0, exact: false };
    }
    const actual = voided ? null : finalScore(match);
    const pick = picks[String(match.id)];
    const none = !pick || pick.p1 == null || pick.p2 == null;
    const scored = !none && actual ? scorePickLocal(pick, { p1: actual[0], p2: actual[1] }) : { pts: 0, exact: false };
    return { home: match.player1, away: match.player2, score: actual, voided, you: none ? null : `${pick.p1}-${pick.p2}`, pts: scored.pts, exact: scored.exact };
  });
  // The name this league knows you by (the card is about this league's week).
  const name = mine?.nick || playerName || "My";
  return {
    league: { name: state.name || leagueDisplayName(state.code), code: state.code },
    tag: roundTag(label), who: name, label, live: !settled,
    pts: mine ? Number(mine.pts) || 0 : 0,
    week: weekPlace.text,
    season: seasonPlaceD(state).place,
    games,
  };
}

function drawWeekCard(model) {
  const { canvas, ctx } = cardCanvas(CARD_H_PX, { background: RESULT_CARD.body });
  const n = model.games.length;
  drawCardSlimHead(ctx, model.league.name, model.tag, (y) => {
    drawFitted(ctx, `${model.who}'s week · ${n} ${n === 1 ? "game" : "games"} · ${model.live ? "as it stands" : "full time"}`, CARD_PAD, y + 10, CARD_W - CARD_PAD * 2,
      { weight: 800, max: 32, min: CARD_TYPE_FLOOR, colour: CARD.muted });
  });
  // MY WEEK +N pts, this week's and the season's place.
  const heroY = RESULT_CARD.headH + CARD_GAP;
  const heroH = 210;
  ctx.fillStyle = CARD.row;
  roundedRect(ctx, CARD_PAD, heroY, CARD_W - CARD_PAD * 2, heroH, 28);
  ctx.fill();
  ctx.fillStyle = CARD.muted;
  ctx.font = cardFont(900, 30);
  ctx.fillText(model.live ? "MY WEEK SO FAR" : "MY WEEK", CARD_PAD + 40, heroY + 66);
  ctx.fillStyle = CARD.ink;
  ctx.font = cardFont(900, 96);
  ctx.fillText(`+${model.pts} pts`, CARD_PAD + 40, heroY + 168);
  const place = (cx, big, cap, colour) => {
    ctx.textAlign = "center";
    ctx.fillStyle = colour;
    ctx.font = cardFont(900, 64);
    ctx.fillText(big, cx, heroY + 112);
    ctx.fillStyle = CARD.muted;
    ctx.font = cardFont(800, 28);
    ctx.fillText(cap, cx, heroY + 156);
    ctx.textAlign = "left";
  };
  place(CARD_W - CARD_PAD - 330, model.week, model.live ? "as it stands" : "this week", CARD.gold);
  place(CARD_W - CARD_PAD - 110, model.season, "season", CARD.ink);
  // Every game: (HOME) score (AWAY) · you 2-1 · fixed-width badge.
  const top = heroY + heroH + CARD_GAP;
  const footY = CARD_H_PX - RESULT_CARD.footH;
  const rowH = Math.min(220, Math.floor((footY - CARD_GAP - top) / Math.max(1, n)));
  const r = Math.round(Math.min(46, rowH * 0.3));
  const badgeW = 170;
  const badgeH = Math.round(Math.min(64, rowH * 0.42));
  model.games.forEach((g, i) => {
    const y = top + i * rowH;
    ctx.fillStyle = i % 2 ? CARD.rowAlt : CARD.row;
    roundedRect(ctx, CARD_PAD, y, CARD_W - CARD_PAD * 2, rowH - 12, 22);
    ctx.fill();
    const mid = y + (rowH - 12) / 2;
    drawCardCrest(ctx, CARD_PAD + 32 + r, mid, r, g.home);
    ctx.textAlign = "center";
    ctx.fillStyle = g.voided || g.pending ? CARD.muted : CARD.ink;
    ctx.font = cardFont(900, Math.round(r * 1.25));
    ctx.fillText(g.voided ? "P" : g.pending ? "v" : `${g.score[0]}-${g.score[1]}`, CARD_PAD + 32 + r * 2 + 80, mid + r * 0.44);
    ctx.textAlign = "left";
    drawCardCrest(ctx, CARD_PAD + 32 + r * 3 + 160, mid, r, g.away);
    const youX = CARD_PAD + 32 + r * 4 + 196;
    drawFitted(ctx, g.voided ? "postponed" : g.pending ? g.pending : g.you ? `you ${g.you}` : "no pick", youX, mid + 12, CARD_W - CARD_PAD - badgeW - 32 - youX,
      { weight: 800, max: 36, min: CARD_TYPE_FLOOR, colour: CARD.muted });
    if (!g.voided && !g.pending) drawCardBadge(ctx, CARD_W - CARD_PAD - badgeW - 24, mid - badgeH / 2, badgeW, badgeH, g.pts, g.exact);
  });
  drawSlimFooter(ctx, footY, { code: model.league.code, link: inviteLinkFor(model.league.code) }, "Think you can beat that next week?");
  return canvas;
}

/* --- 17 · the League tab's "⇧ Share": whichever view is highlighted ------------------ */

/**
 * The week table, the season table or the Trophy cabinet as one card's rows.
 * Week medals use the podium's own rule (podiumStepsD / round.podium, slice E):
 * by finishing position, ties share, a skipped position gets none — and only
 * once the week is complete. The season card has no medals (it isn't finished)
 * and a movement column instead. Leaders: every row on the top score / rank 1.
 */
function boardCardModel(state, board, me = uid()) {
  const league = { name: state.name || leagueDisplayName(state.code), code: state.code };
  if (board === "season") {
    const table = state.table || [];
    const top = Math.max(0, ...table.map((r) => Number(r.pts) || 0));
    return {
      league, kind: "season", tag: "SEASON", sub: "SEASON · AS IT STANDS",
      rows: table.map((row, index) => {
        // Build 51: places on points only ("=1, =1, 3").
        const place = pointsPlaces(table).get(row.uid);
        // Build 49: while a round is open, the arrows are against its start (the screen's own).
        const standing = typeof seasonStanding === "function" ? seasonStanding(state) : null;
        return { pos: placeText(place.rank, place.tied, { short: true }), nick: row.nick, you: row.uid === me,
          leader: top > 0 && (Number(row.pts) || 0) === top, mv: standing ? seasonMovementOf(row, standing) : (row.previousRank == null && row.movement === 0 ? 0 : row.movement), pts: Number(row.pts) || 0 };
      }),
    };
  }
  if (board === "cabinet") {
    const rows = state.cabinetTable || [];
    const key = (r) => `${r.gold}/${r.silver}/${r.bronze}`;
    const top = rows[0] ? key(rows[0]) : null;
    return {
      league, kind: "cabinet", tag: "TROPHY CABINET", sub: `TROPHY CABINET · ${rows.length} ${rows.length === 1 ? "PLAYER" : "PLAYERS"}`,
      rows: rows.map((r) => ({ pos: placeText(r.rank, r.tied, { short: true }), nick: r.nick, you: r.uid === me, leader: !!r.podiums && key(r) === top,
        mv: r.movement, gold: r.gold, silver: r.silver, bronze: r.bronze, podiums: r.podiums })),
    };
  }
  const period = leagueRoundPeriod(state);
  const round = period == null ? null : cachedRoundState(state.code, period);
  const label = period == null ? "This week" : roundNameD(state, period).split(" · ")[0];
  const complete = roundSettled(round);
  const pending = !round || round.error || weekTablePending(round, state, period);
  const table = pending ? [...(state.table || [])].sort((a, b) => a.nick.localeCompare(b.nick)).map((r) => ({ ...r, pts: null })) : round.table || [];
  const ranks = weeklyRanks(table);
  const memberCount = memberCountOf(state) || table.length;
  const medals = new Map();
  if (complete) {
    for (const step of podiumStepsD(table, round.podium, memberCount, me)) for (const p of step.people) medals.set(p.uid, step.medal);
  }
  const top = Math.max(0, ...table.map((r) => Number(r.pts) || 0));
  return {
    league, kind: "week", tag: roundTag(label), sub: `${label.toUpperCase()} · ${complete ? "FINAL" : "AS IT STANDS"}`,
    rows: table.map((row) => {
      const pts = row.pts == null ? null : Number(row.pts) || 0;
      const rank = ranks.get(row.uid);
      const tied = pts != null && table.filter((o) => Number(o.pts) === pts).length > 1;
      return { pos: pts == null ? "–" : placeText(rank, tied, { short: true }), nick: row.nick, you: row.uid === me,

        leader: pts != null && top > 0 && pts === top, medal: medals.get(row.uid) || "", pts: pts == null ? "–" : pts };
    }),
  };
}

const BOARD_GOLD = ["#FFE07A", "#F2C14E"];

function drawBoardCard(model) {
  // v1.12.1 · 7: roomier rows (to 140), and a short table makes a shorter card (down to square).
  const BOARD_ROW = 140;
  const boardTop = RESULT_CARD.headH + CARD_GAP + 52;
  const n0 = Math.max(1, model.rows.length);
  const H = shortCardHeight(n0, Math.min(BOARD_ROW, Math.floor((CARD_H_PX - RESULT_CARD.footH - CARD_GAP - boardTop) / n0)), BOARD_ROW,
    { top: boardTop, below: CARD_GAP + RESULT_CARD.footH, full: CARD_H_PX, min: CARD_H_SQUARE });
  const boardRowH = Math.min(BOARD_ROW, Math.floor((H - RESULT_CARD.footH - CARD_GAP - boardTop) / n0));
  // What a short table leaves is split above and below it (column heads and rows together).
  const boardShift = Math.max(0, Math.floor((H - RESULT_CARD.footH - CARD_GAP - boardTop - boardRowH * n0) / 2));
  const { canvas, ctx } = cardCanvas(H, { background: RESULT_CARD.body, height: H });
  drawCardSlimHead(ctx, model.league.name, model.tag, (y) => {
    drawFitted(ctx, model.sub, CARD_PAD, y + 10, CARD_W - CARD_PAD * 2, { weight: 900, max: 32, min: CARD_TYPE_FLOOR, colour: CARD.muted });
  });
  const R = CARD_W - CARD_PAD - 24;                 // the right edge of the figures
  const cols = model.kind === "cabinet"
    ? { mv: R - 470, gold: R - 370, silver: R - 285, bronze: R - 200, last: R }
    : { mv: R - 200, medal: R - 200, last: R };
  const nameEnd = (model.kind === "cabinet" ? cols.mv : cols.mv) - 50;
  // Column heads.
  const headY = RESULT_CARD.headH + CARD_GAP + boardShift;
  ctx.fillStyle = CARD.muted;
  ctx.font = cardFont(900, 24);
  ctx.fillText("PLAYER", CARD_PAD + 110, headY + 30);
  ctx.textAlign = "center";
  if (model.kind === "cabinet") {
    ctx.font = cardFont(900, 30);
    ctx.fillText("🏆", cols.gold, headY + 32);
    ctx.fillText("🥈", cols.silver, headY + 32);
    ctx.fillText("🥉", cols.bronze, headY + 32);
  }
  ctx.font = cardFont(900, 24);
  ctx.textAlign = "right";
  ctx.fillText(model.kind === "cabinet" ? "PODIUMS" : "PTS", cols.last, headY + 30);
  ctx.textAlign = "left";
  // Rows: one column, every player, filling the card (capped for small leagues).
  const footY = H - RESULT_CARD.footH;
  const n = model.rows.length;
  const rowH = boardRowH;
  const top = headY + 52;
  const type = Math.round(Math.min(44, Math.max(CARD_TYPE_FLOOR, rowH * 0.46)));
  const dash = (v) => (v ? String(v) : "–");
  model.rows.forEach((row, i) => {
    const y = top + i * rowH;
    if (row.leader && ctx.createLinearGradient) {
      const g = ctx.createLinearGradient(CARD_PAD, 0, CARD_W - CARD_PAD, 0);
      g.addColorStop(0, BOARD_GOLD[0]);
      g.addColorStop(1, BOARD_GOLD[1]);
      ctx.fillStyle = g;
    } else ctx.fillStyle = row.leader ? BOARD_GOLD[1] : i % 2 ? CARD.rowAlt : CARD.row;
    ctx.fillRect(CARD_PAD, y, CARD_W - CARD_PAD * 2, rowH - 4);
    const base = y + (rowH - 4) / 2 + type * 0.36;
    const ink = row.leader ? "#3D2A00" : CARD.ink;
    ctx.fillStyle = row.leader ? ink : CARD.muted;
    ctx.font = cardFont(800, Math.round(type * 0.85));
    ctx.fillText(row.pos, CARD_PAD + 20, base);
    drawFitted(ctx, row.nick, CARD_PAD + 110, base, nameEnd - CARD_PAD - 110,
      { weight: row.leader ? 900 : 800, max: type, min: CARD_TYPE_FLOOR, colour: ink });
    ctx.textAlign = "center";
    if (model.kind === "week") {
      if (row.medal) { ctx.font = cardFont(900, type); ctx.fillStyle = ink; ctx.fillText(row.medal, cols.medal, base); }
    } else {
      // Movement, frosted like the League tab's (opacity .55): ▲N green, ▼N red, – grey, NEW green.
      const mv = row.mv;
      const [text, colour] = mv == null ? ["NEW", CARD.rise] : mv > 0 ? [`▲${mv}`, CARD.rise] : mv < 0 ? [`▼${-mv}`, CARD.fall] : ["–", CARD.muted];
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = row.leader ? (mv < 0 ? "#8A1020" : mv > 0 || mv == null ? "#0B6B3A" : "#5A3D00") : colour;
      ctx.font = cardFont(900, Math.round(type * (mv == null ? 0.6 : 0.75)));
      ctx.fillText(text, cols.mv, base);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = ink;
    ctx.font = cardFont(900, type);
    if (model.kind === "cabinet") {
      ctx.fillText(dash(row.gold), cols.gold, base);
      ctx.fillText(dash(row.silver), cols.silver, base);
      ctx.fillText(dash(row.bronze), cols.bronze, base);
    }
    ctx.textAlign = "right";
    ctx.fillText(model.kind === "cabinet" ? dash(row.podiums) : String(row.pts), cols.last, base);
    ctx.textAlign = "left";
  });
  drawSlimFooter(ctx, footY, { code: model.league.code, link: inviteLinkFor(model.league.code) }, "Think you can call it?");
  return canvas;
}

/** The pill's tap: the highlighted view, one image, inside the tap. */
function shareBoardNow(code, board) {
  const state = leagueStateFor(code);
  if (!state) return false;
  const model = boardCardModel(state, board);
  if (!model.rows.length) return false;
  const canvas = drawBoardCard(model);
  shareCardFile([cardPng(canvas, `prem-oracle-${board}-${code}.png`)]);
  return true;
}

const CARD_PICKS_WASH = ["#180020", "#420A42"];
const PODIUM_CARD_STYLE = {
  body: "#420A42",
  step: { gold: "#F2C14E", silver: "#C9CED6", bronze: "#D9945A", plain: "#6E4A72" },
  label: "#2A1A2C",
  you: "#14E77C",
};

/**
 * v1.10 E · the podium card. #420A42 body, the brand header with its green
 * bar, "<ROUND> PODIUM", the steps drawn exactly as Week complete draws them
 * (same tie rule, from podiumStepsD: medal places only), and the usual invite footer.
 */
function drawPodiumCard({ league, label, steps }) {
  // The card fills the portrait frame: header at the top, footer at the bottom.
  const stepsH = CARD_H_PX - CARD_HEAD_H - CARD_GAP * 2 - CARD_FOOT_H;
  const contentHeight = CARD_HEAD_H + CARD_GAP + stepsH + CARD_GAP + CARD_FOOT_H;
  const { canvas, ctx } = cardCanvas(contentHeight, { background: PODIUM_CARD_STYLE.body });
  drawCardHeader(ctx, league.name || league.code, `${String(label).toUpperCase()} PODIUM`);
  const top = CARD_HEAD_H + CARD_GAP;
  const floor = top + stepsH;
  const order = podiumOrderD(steps);
  const layout = podiumCardLayout(order, stepsH);
  const { colW, gap, type } = layout;
  // Two steps sit centred, one sits in the middle: no empty plinths.
  const offset = (CARD_W - CARD_PAD * 2 - (order.length * colW + (order.length - 1) * gap)) / 2;
  order.forEach((step, i) => {
    const x = CARD_PAD + offset + i * (colW + gap);
    const centre = x + colW / 2;
    const h = layout.blockH[step.index];
    const blockTop = floor - h;
    roundedRect(ctx, x, blockTop, colW, h + 20, 22);
    ctx.fillStyle = PODIUM_CARD_STYLE.step[step.place || "plain"];
    ctx.fill();
    // The block repaints a 20px skirt so the rounded bottom never shows.
    ctx.fillRect(x, floor - 4, colW, 4);
    drawFitted(ctx, step.label, centre, blockTop + type.label + 16, colW - 24, { max: type.label, min: 40, colour: step.place ? PODIUM_CARD_STYLE.label : CARD.ink, align: "center" });
    const fitted = podiumNamesD(step);
    // "Benaud +3": the name is cut with … if it must be, the +3 never is.
    const names = fitted.more ? [{ text: step.people[0].nick, keep: ` +${fitted.more}` }] : fitted.lines.map((text) => ({ text, keep: "" }));
    let y = blockTop - 30;
    ctx.textAlign = "center";
    ctx.fillStyle = CARD.muted;
    ctx.font = cardFont(800, type.pts);
    ctx.fillText(`${step.pts} pts`, centre, y);
    y -= type.line;
    [...names].reverse().forEach((name) => {
      drawFitted(ctx, name.text, centre, y, colW - 8, { max: type.name, min: 30, colour: CARD.ink, align: "center", keep: name.keep });
      y -= type.line;
    });
    if (step.medal) {
      ctx.textAlign = "center";
      ctx.font = cardFont(400, type.medal);
      ctx.fillText(step.medal, centre, y - 10);
    }
    ctx.textAlign = "left";
  });
  drawCardFooter(ctx, floor + CARD_GAP, { code: league.code, link: inviteLinkFor(league.code) });
  return canvas;
}

/**
 * v1.10 P1 · the podium card's steps fill the space between header and footer
 * whatever their number. The tallest step's medal sits a fixed margin under the
 * header; the other steps keep their 1st : 2nd : 3rd proportions; with fewer
 * steps the columns are wider and the medal, names and points larger. Pure
 * (numbers only), so a test can check 1, 2 and 3 steps fill the frame.
 */
const PODIUM_STEP_RATIO = [1, 0.74, 0.54];
function podiumCardLayout(order, stepsH) {
  const n = Math.max(1, Math.min(3, order.length));
  const gap = 28;
  const third = (CARD_W - CARD_PAD * 2 - gap * 2) / 3;
  // One step stands centred and wider; two share more of the width than three.
  const colW = n === 1 ? third * 1.6 : n === 2 ? third * 1.25 : third;
  const k = n === 1 ? 1.4 : n === 2 ? 1.2 : 1;
  const type = { medal: Math.round(96 * k), name: Math.round(48 * k), pts: Math.round(38 * k), line: Math.round(58 * k), label: Math.round(76 * k) };
  // What stands above a block: points, the name lines, the medal.
  const above = (step) => {
    const fitted = podiumNamesD(step);
    const lines = fitted.more ? 1 : Math.max(1, fitted.lines.length);
    return 30 + type.line * (lines + 1) + (step.medal ? type.medal : 0) + 10;
  };
  const margin = 56;
  const tallestIndex = Math.min(...order.map((step) => step.index));
  // Each step's height relative to the tallest one standing; the step whose
  // column (block + what stands on it) would reach highest sets the scale.
  const rel = (step) => PODIUM_STEP_RATIO[step.index] / PODIUM_STEP_RATIO[tallestIndex];
  const unit = Math.min(...order.map((step) => (stepsH - margin - above(step)) / rel(step)));
  const blockH = {};
  for (const step of order) blockH[step.index] = Math.max(160, Math.round(unit * rel(step)));
  return { n, gap, colW, type, blockH, margin, above: Object.fromEntries(order.map((step) => [step.index, above(step)])) };
}

/** Share the podium (v1.10 E): the card above, through the iOS share sheet. */
/**
 * Build 41 · 14 · Results' "Share my week": one purple card for this league's
 * settled round — MY WEEK +N pts with this week's and the season's places,
 * every game with its score, your pick and its badge. Offered only once the
 * round is settled (the button is only drawn then); drawn inside the tap.
 */
function shareMyWeekNow(code, period) {
  const model = weekCardModel(leagueStateFor(code), period);
  if (!model) return false;
  const canvas = drawWeekCard(model);

  shareCardFile([cardPng(canvas, `prem-oracle-week-${code}-${String(period).replace(/[^\w-]/g, "")}.png`)]);
  return true;
}

function sharePodiumNow(code, period) {
  const state = leagueStateFor(code);
  const round = state ? cachedRoundState(code, period) : null;
  if (!state || !roundSettled(round)) return false;
  const steps = podiumStepsD(round.table, round.podium, memberCountOf(state) || (round.table || []).length);
  if (!steps.length) return false;
  const label = roundNameD(state, period);
  const league = { name: state.name || leagueDisplayName(code), code };
  const canvas = drawPodiumCard({ league, label, steps });
  shareCardFile([cardPng(canvas, `prem-oracle-podium-${code}-${String(period).replace(/[^\w-]/g, "")}.png`)]);
  return true;
}

// --- Matchday alerts: the two switches and the one-time offers ---------------
//
// Both default OFF and live with the notification prefs on the server, offers
// included, so a reinstall or a restore keeps them. Reminder consent is never
// read here: turning one of these on asks iOS on that tap if it has never been
// asked, and does nothing else to the reminders.

// v1.9 build 37: what THIS DEVICE chose is what the boxes show. `updatedAt`
// is when it last chose (its own clock); `dirty` means the server has not yet
// acknowledged that choice. Every save sends the whole state, one at a time
// (latest wins), and no answer or GET older than the device's own choice can
// untick a box. Offers only ever go false -> true.
const ALERT_PREFS_BLANK = { reveal: false, results: false, alerts: null, offers: { reveal: false, results: false }, loaded: false, updatedAt: 0, dirty: false };

// v1.10 F · the five player alerts, one switch each (worker alerts.js
// ALERT_TYPES; the admin's own reminder is not a player switch). The server
// answers a 1.10 app with the whole map — all ON for a new player, and a 1.9
// player's own reveal/results choice kept (the Slice B rule) — and the legacy
// reveal/results booleans mirror it.
const PLAYER_ALERT_TYPES = ["gamesIn", "lock", "reveal", "results", "roundComplete"];

/** Is this alert on, as this device knows it? Unknown new types are ON (Slice B). */
function alertIsOn(type, prefs = alertPrefs) {
  if (prefs.alerts && typeof prefs.alerts[type] === "boolean") return prefs.alerts[type];
  if (type === "reveal" || type === "results") return prefs[type] === true;
  return true;
}

/** The whole map as this device knows it. */
const alertMap = (prefs = alertPrefs) => Object.fromEntries(PLAYER_ALERT_TYPES.map((type) => [type, alertIsOn(type, prefs)]));
let alertPrefs = { ...ALERT_PREFS_BLANK, ...(readJSON(STORAGE.alertPrefs, null) || {}) };
let alertPrefsRev = 0;          // bumped on every local change
let alertPrefsSync = null;      // the one save in flight, if any
let alertPrefsAgain = false;    // a change arrived while it was in flight

function storeAlertPrefs() {
  try { localStorage.setItem(STORAGE.alertPrefs, JSON.stringify(alertPrefs)); } catch { /* memory still holds it */ }
}

const mergedOffers = (mine, theirs) => ({
  reveal: mine?.reveal === true || theirs?.reveal === true,
  results: mine?.results === true || theirs?.results === true,
});

/** Adopt the server's choice (it is at least as new as ours). */
function applyAlertPrefs(answer) {
  const alerts = answer?.alerts && typeof answer.alerts === "object"
    ? Object.fromEntries(PLAYER_ALERT_TYPES.map((type) => [type, answer.alerts[type] !== false])) : null;
  alertPrefs = {
    reveal: alerts ? alerts.reveal : answer?.reveal === true,
    results: alerts ? alerts.results : answer?.results === true,
    alerts,
    offers: mergedOffers(alertPrefs.offers, answer?.offers),
    loaded: true,
    updatedAt: Number(answer?.updatedAt) || 0,
    dirty: false,
  };
  storeAlertPrefs();
}

/** A local change: shown at once, saved in order. */
function changeAlertPrefs(change) {
  alertPrefs = { ...alertPrefs, ...change, dirty: true };
  alertPrefsRev += 1;
  storeAlertPrefs();
  syncAlertCheckboxes();
  return syncAlertPrefs();
}

/** Send the whole state; one request in flight; repeat while newer changes wait. */
function syncAlertPrefs() {
  if (!API) return Promise.resolve();
  if (alertPrefsSync) { alertPrefsAgain = true; return alertPrefsSync; }
  alertPrefsSync = (async () => {
    try {
      do {
        alertPrefsAgain = false;
        const rev = alertPrefsRev;
        // Never chosen on this device: send only the offers, so a dismissal
        // cannot switch off an alert another device turned on.
        const body = { uid: uid(), appVersion: APP_VERSION, offers: { ...alertPrefs.offers } };
        if (alertPrefs.updatedAt > 0) {
          Object.assign(body, { reveal: alertPrefs.reveal, results: alertPrefs.results, updatedAt: alertPrefs.updatedAt });
          // v1.10 F: the whole per-type map, as chosen on this device.
          if (alertPrefs.alerts) body.alerts = { ...alertPrefs.alerts };
        }
        let answer;
        try { answer = await api("/notification-prefs", body); } catch { return; } // stays dirty; retried on next open or reconnect
        if (rev !== alertPrefsRev) continue;           // a newer local choice is queued: it wins
        if (answer?.stale || !(alertPrefs.updatedAt > 0)) applyAlertPrefs(answer); // another device chose later
        else alertPrefs = { ...alertPrefs, offers: mergedOffers(alertPrefs.offers, answer?.offers), loaded: true, dirty: false };
        storeAlertPrefs();
        syncAlertCheckboxes();
      } while (alertPrefsAgain);
    } finally {
      alertPrefsSync = null;
    }
  })();
  return alertPrefsSync;
}

// Ticked offline: saved the moment the connection is back.
if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("online", () => { if (alertPrefs.dirty) syncAlertPrefs(); });
}

async function loadAlertPrefs() {
  if (!API || !isNativeApp()) return;
  if (alertPrefs.dirty) { await syncAlertPrefs(); return; } // an unsaved choice is sent, not overwritten
  const rev = alertPrefsRev;
  try {
    const answer = await api(`/notification-prefs?uid=${encodeURIComponent(uid())}&appVersion=${APP_VERSION}`);
    if (rev !== alertPrefsRev || alertPrefs.dirty || alertPrefsSync) return; // chosen meanwhile: ours wins
    if ((Number(answer?.updatedAt) || 0) >= (alertPrefs.updatedAt || 0)) applyAlertPrefs(answer);
    else { alertPrefs = { ...alertPrefs, offers: mergedOffers(alertPrefs.offers, answer?.offers), loaded: true }; storeAlertPrefs(); }
    syncAlertCheckboxes();
  } catch {
    // Unknown is shown as what this device last knew; offers stay hidden until known.
  }
}

const pushPlugin = () => window.capacitorPushNotifications?.PushNotifications || window.Capacitor?.Plugins?.PushNotifications || null;

async function pushPermission() {
  const push = pushPlugin();
  if (!isNativeApp() || !push) return null;
  try { return (await push.checkPermissions()).receive || null; } catch { return null; }
}

/** Granted, asking iOS first if it has never been asked. Never asks twice. */
async function ensurePushPermission() {
  const push = pushPlugin();
  if (!push) return false;
  try {
    let permission = (await push.checkPermissions()).receive;
    if (permission === "prompt" || permission === "prompt-with-rationale") {
      permission = (await push.requestPermissions()).receive;
    }
    if (permission !== "granted") return false;
    await push.register();
    return true;
  } catch {
    return false;
  }
}

async function setAlertPref(kind, on) {
  if (!PLAYER_ALERT_TYPES.includes(kind)) return false;
  if (on && !(await ensurePushPermission())) {
    syncAlertCheckboxes();
    renderNotificationsDenied(await pushPermission());
    return false;
  }
  // Strictly later than any choice this device already knows of. The map is
  // written whole; reveal and results mirror it.
  const alerts = { ...alertMap(), [kind]: !!on };
  changeAlertPrefs({ alerts, reveal: alerts.reveal, results: alerts.results, updatedAt: Math.max(Date.now(), (alertPrefs.updatedAt || 0) + 1) });
  return true;
}

/** Turn on OR ×: either way the offer is done, everywhere this account signs in. */
async function retireAlertOffer(kind) {
  document.querySelectorAll(`[data-alert-offer="${kind}"]`).forEach((node) => node.remove());
  await changeAlertPrefs({ offers: { ...alertPrefs.offers, [kind]: true } });
}

const ALERT_OFFER_COPY = {
  reveal: "Get this the moment picks lock?",
  results: "Get the scorecard after every matchday?",
};

/** Native only, once the server has said what is set, and never when already on. */
function alertOffer(kind) {
  if (!isNativeApp() || !alertPrefs.loaded || alertIsOn(kind) || alertPrefs.offers?.[kind]) return "";
  return `<div class="alert-offer" data-alert-offer="${kind}" role="group" aria-label="Matchday alert">
    <p>${escapeHTML(ALERT_OFFER_COPY[kind])}</p>
    <button type="button" class="primary" data-alert-offer-on="${kind}">Turn on</button>
    <button type="button" class="alert-offer-dismiss" data-alert-offer-dismiss="${kind}" aria-label="Dismiss">×</button>
  </div>`;
}

// v1.10 F · Profile → Alerts: one switch per player alert, in the order a week runs.
const ALERT_SWITCHES = [
  { kind: "gamesIn", label: "Games are in", sub: "When your admin publishes the week" },
  { kind: "lock", label: "1 hour before a lock", sub: "Only if you still have picks to make" },
  { kind: "reveal", label: "Picks revealed", sub: "At kick-off: see your mates' picks" },
  { kind: "results", label: "Results", sub: "After each day of games, with your points" },
  { kind: "roundComplete", label: "Week complete", sub: "Where you finished, and the podium" },
];

async function renderMatchdayAlerts() {
  const wrap = document.getElementById("matchdayAlerts");
  const list = document.getElementById("matchdayAlertsList");
  if (!wrap || !list) return;
  if (!isNativeApp()) { wrap.hidden = true; return; }
  wrap.hidden = false;
  list.innerHTML = ALERT_SWITCHES.map((entry) => `<label class="notif-row notif-row-sub alert-switch">
    <span><span class="notif-label">${escapeHTML(entry.label)}</span><small>${escapeHTML(entry.sub)}</small></span>
    <input type="checkbox" role="switch" data-alert-pref="${entry.kind}"${alertIsOn(entry.kind) ? " checked" : ""}>
  </label>`).join("");
  renderNotificationsDenied(await pushPermission());
  loadAlertPrefs();
}

function syncAlertCheckboxes() {
  document.querySelectorAll("[data-alert-pref]").forEach((box) => { box.checked = alertIsOn(box.dataset.alertPref); });
}

/**
 * Off in iOS Settings: the switches would be a lie, so they are replaced by
 * one line that goes to Settings; the reminder boxes are disabled too.
 */
function renderNotificationsDenied(permission) {
  const denied = permission === "denied";
  const note = document.getElementById("notificationsDenied");
  if (note) note.hidden = !denied;
  const list = document.getElementById("matchdayAlertsList");
  if (list) list.hidden = denied;
  const competitions = document.getElementById("alertCompetitions");
  if (competitions && competitions.innerHTML) competitions.hidden = denied;
  document.querySelectorAll("[data-alert-pref], [data-notif-competition]").forEach((box) => { box.disabled = denied; });
}

function openIosSettings() {
  // UIApplication.openSettingsURLString — the app's own page in Settings.
  try { window.location.href = "app-settings:"; } catch { /* nothing else to offer */ }
}


/**
 * Anchors every week strip on the current week — weeks gone to the left, weeks
 * to come a swipe right. Runs on every paint, and a paint rebuilds the strip,
 * so opening or expanding the picker always lands on the green chip whatever
 * the strip was showing before.
 *
 * Measured from bounding rects, not offsetLeft. `.week-strip` is not a
 * positioning context, so offsetLeft was being measured against the page and
 * put the strip at an arbitrary mid-list position. Rects are relative to the
 * viewport, so the delta is correct wherever the strip is scrolled — which is
 * also what makes re-anchoring after the user has scrolled elsewhere exact
 * rather than approximate.
 *
 * Done on the strip's own scrollLeft rather than with scrollIntoView, which
 * would drag the page as well as the strip.
 */
// A handful of frames is enough for a strip that is going to be laid out at
// all; beyond that it is hidden or detached, and retrying forever would be a
// loop nobody stops.
const CENTRE_ATTEMPTS = 5;

function centreWeekStrip(attempts = CENTRE_ATTEMPTS) {
  requestAnimationFrame(() => {
    let unlaid = false;
    document.querySelectorAll(".week-strip").forEach((strip) => {
      const anchor = strip.querySelector("[data-week-anchor]");
      if (!anchor) return;
      // No width yet means the strip has not been laid out. Writing an offset
      // against a zero width is a nonsense number, and the old code answered
      // that by giving up — which is exactly the case a dropdown opening for
      // the first time is in. So wait for the paint that gives it a width.
      if (!strip.clientWidth) { unlaid = true; return; }
      const stripBox = strip.getBoundingClientRect();
      const chipBox = anchor.getBoundingClientRect();
      strip.scrollLeft += (chipBox.left - stripBox.left) - (strip.clientWidth - chipBox.width) / 2;
    });
    if (unlaid && attempts > 1) centreWeekStrip(attempts - 1);
  });
}

// The last HTML written to #app. Replacing the view wholesale destroys whatever
// element a finger is currently down on, and a tap whose target disappears
// produces no click at all — which is why Invite mates needed several goes: the
// league view repaints three or four times in the seconds after it opens, as the
// cached paint, the season state and the round table each land. Most of those
// repaints change nothing, so the cheapest correct answer is not to make them.
let renderedHTML = null;

// The repaints that DO change something are still dangerous mid-tap, so a render
// asked for while a finger is down is held until the tap has been delivered.
// Several independent paths flush it, because a held render that never lands
// would leave the screen stale — a worse fault than the one being fixed.
let tapInProgress = false;
let heldRender = null;

/**
 * What actually happened between a finger touching the glass and the screen
 * changing.
 *
 * Written because the obvious explanations for a slow tap keep being wrong:
 * the event sequence, the mechanism that releases the hold, and where the
 * milliseconds go are all things to record rather than assume. Timing starts at
 * the PHYSICAL pointerdown, not when a handler eventually receives it — the gap
 * between those two is itself one of the things being measured.
 *
 * Local only. It goes nowhere unless the viewer copies it and sends it.
 */
const TAP_TRACE_LIMIT = 60;
const TAP_HISTORY = 3;
// A nav tap is the one being investigated. Opening the profile and tapping
// Copy diagnostics are two more taps, and with a plain ring of three they would
// push the interesting one out before it could be read. Named nav taps are kept
// separately and are never evicted by the taps used to report them.
const NAV_TRACE_HISTORY = 6;
let navTaps = [];
let tapTrace = [];
let tapStartedAt = 0;
// Finished taps, newest last. The whole point is that somebody hits a slow tap
// and THEN goes to copy the diagnostics — if starting a new tap wiped the
// record, the only trace ever reported would be of opening the dialog.
let recentTaps = [];

/**
 * When the browser says the physical event happened, on performance.now()'s
 * clock.
 *
 * Modern engines give event.timeStamp relative to the time origin, which is
 * directly comparable; older ones gave epoch milliseconds. Anything that comes
 * out in the future, or implausibly far in the past, is not usable — the caller
 * falls back to receipt time and the trace says which baseline it used.
 */
function eventTime(event) {
  const raw = typeof event?.timeStamp === "number" ? event.timeStamp : NaN;
  if (!Number.isFinite(raw) || raw <= 0) return null;
  const candidate = raw > 1e12 ? raw - performance.timeOrigin : raw;
  const now = performance.now();
  if (candidate > now + 1 || candidate < now - 60000) return null;
  return candidate;
}

function traceTap(event, detail) {
  const now = performance.now();
  if (!tapStartedAt) return;
  tapTrace.push({ at: +(now - tapStartedAt).toFixed(1), event, ...detail });
  if (tapTrace.length > TAP_TRACE_LIMIT) tapTrace.shift();
}

/**
 * An input event, timed from when it PHYSICALLY happened rather than from when
 * JavaScript got round to it. The gap between the two is main-thread queueing,
 * and it is invisible to every other measurement here — a listener that starts
 * late has no way of knowing it was late.
 */
function traceInput(name, event, detail = {}) {
  const received = performance.now();
  const stamped = eventTime(event);
  if (name === "pointerdown") {
    if (tapTrace.length > 1) {
      const navView = tapTrace.find((step) => step.view)?.view;
      if (navView) {
        navTaps.push({ view: navView, steps: tapTrace });
        if (navTaps.length > NAV_TRACE_HISTORY) navTaps.shift();
      }
      recentTaps.push(tapTrace);
      if (recentTaps.length > TAP_HISTORY) recentTaps.shift();
    }
    tapTrace = [];
    // The physical moment is the baseline whenever the engine gives us one.
    tapStartedAt = stamped ?? received;
  }
  if (!tapStartedAt) return;
  const entry = {
    at: +((stamped ?? received) - tapStartedAt).toFixed(1),
    event: name,
    recv: +(received - tapStartedAt).toFixed(1),
    ...detail,
  };
  if (stamped !== null) entry.queue = +(received - stamped).toFixed(1);
  else entry.baseline = "receipt";   // no usable event timestamp on this engine
  tapTrace.push(entry);
  if (tapTrace.length > TAP_TRACE_LIMIT) tapTrace.shift();
}

// Main-thread stalls during a tap are invisible to every other measurement
// here: nothing else can run to observe them, including this file's timers.
if (typeof PerformanceObserver === "function") {
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration >= 50) traceTap("longtask", { ms: Math.round(entry.duration) });
      }
    }).observe({ entryTypes: ["longtask"] });
  } catch {
    // Not every engine reports long tasks; the rest of the trace still stands.
  }
}

function flushHeldRender(releasedBy) {
  if (!tapInProgress) return;
  traceTap("hold-released", { by: releasedBy });
  tapInProgress = false;
  const held = heldRender;
  heldRender = null;
  if (held) render(held);
}

document.addEventListener("pointerdown", (event) => {
  tapInProgress = true;
  traceInput("pointerdown", event, {
    pointerType: event.pointerType,
    x: Math.round(event.clientX),
    y: Math.round(event.clientY),
    target: describeTarget(event.target),
    scale: window.visualViewport ? +window.visualViewport.scale.toFixed(3) : null,
    offsetTop: window.visualViewport ? Math.round(window.visualViewport.offsetTop) : null,
  });
  setTimeout(() => flushHeldRender("watchdog-500ms"), 500);
}, true);

document.addEventListener("pointerup", (event) => {
  traceInput("pointerup", event, { pointerType: event.pointerType });
  setTimeout(() => flushHeldRender("pointerup"), 0);
}, true);

document.addEventListener("pointercancel", (event) => {
  traceInput("pointercancel", event, { pointerType: event.pointerType });
  flushHeldRender("pointercancel");
}, true);

// Recorded, not handled: if iOS ever sends these without pointer events, the
// trace says so instead of us guessing.
for (const name of ["touchstart", "touchend", "touchcancel"]) {
  document.addEventListener(name, (event) => traceInput(name, event), true);
}

document.addEventListener("click", (event) => {
  traceInput("click", event, {
    target: describeTarget(event.target),
    view: event.target.closest?.("[data-view]")?.dataset.view ?? null,
  });
}, true);

/** Enough to identify what was hit, without carrying anything personal. */
function describeTarget(node) {
  const el = node?.closest?.("[data-view], button, a, summary, input") || node;
  if (!el || !el.tagName) return "?";
  const view = el.dataset?.view ? `[data-view=${el.dataset.view}]` : "";
  const cls = typeof el.className === "string" && el.className ? "." + el.className.split(" ")[0] : "";
  return `${el.tagName}${view}${cls}`;
}

// --- v1.10 Slice C: tab headers, the shared league, the My Leagues sheet ------
//
// Every tab has one header: the PO mark, the tab's title with its status pill,
// the selected league's name (green, ⌄) that opens My Leagues, an orange
// number for the OTHER leagues still owed picks, and the profile circle. The
// selected league is ONE value (activeLeague, persisted) shared by League, My
// Picks and Results; the sheet, Profile and a deep link all set it the same way.

/**
 * The one status pill. One size and one style everywhere; the tone says what it
 * means — done (green), act (orange), live (amber, in progress) — and so does
 * the spoken label, never colour alone.
 */
const PILL_TONES = { done: "is-done", act: "is-act", live: "is-live", standing: "is-standing", neutral: "is-neutral" };
function statusPill(text, tone, spoken = text) {
  return `<span class="status-pill ${PILL_TONES[tone] || PILL_TONES.neutral}"><span aria-hidden="true">${escapeHTML(text)}</span><span class="sr-only">${escapeHTML(spoken)}</span></span>`;
}

const leagueDisplayName = (code) => leagueStateFor(code)?.name || leagueNames[code] || code || "";

/** My Picks: picked of open games in the league's nearest open period. */
function picksPill(code = activeLeague) {
  const { selected: open } = picksRounds(code);
  if (!open) return null;
  // v1.10 D: the selected round's whole line-up, kicked-off games included.
  const state = leagueStateFor(code);
  const ids = state ? lineupIdsFor(state, open.period) : [];
  const total = ids.length || open.fixtures.length;
  const saved = ids.length ? ids.filter((id) => picks[id]).length : total - open.unpicked;
  return saved === total
    ? { text: `${saved} OF ${total}`, tone: "done", spoken: `All ${total} picked` }
    : { text: `${saved} OF ${total}`, tone: "act", spoken: `${saved} of ${total} picked, ${total - saved} still to pick` };
}

/** League and Results: the round in play (amber), else the last one settled (green). */
function weekStatusPill(code = activeLeague) {
  const state = leagueStateFor(code);
  if (!state) return null;
  const period = state.currentPeriod;
  // In progress means the round has STARTED: a result is in, or its line-up has
  // locked (its first game kicked off). A round still to start is not live.
  const started = state.currentMatchdayHasResults === true
    || (state.currentSlate && (state.currentSlate.locked === true
      || (state.currentSlate.lockAt && Date.parse(state.currentSlate.lockAt) <= Date.now())));
  if (period != null && started && state.currentMatchdayStatus !== "complete") {
    return { text: "AS IT STANDS", tone: "live", spoken: `${roundNameD(state, period)} in progress, as it stands` };
  }
  const previous = previousPeriod(period, state);
  const settled = previous == null ? null : cachedRoundState(code, previous);
  if (roundSettled(settled)) {
    // v1.10 D: the short form in the header; the full label is the body's.
    const label = roundNameD(state, previous);
    return { text: "SETTLED", tone: "done", spoken: `${label} settled` };
  }
  if (period == null && state.currentMatchdayStatus === "complete") return { text: "COMPLETE", tone: "done", spoken: "Season complete" };
  return null;
}

const TAB_TITLES = { league: "My League", picks: "My Picks", rules: "Rules" };

/** What the header says for the current tab. Pure: everything it needs is passed or held. */
function tabHeaderModel(view = normaliseView(currentView)) {
  // v1.10 D: Who's in has its own header — the way back, named by where it came from.
  if (whosIn) {
    return { title: "Who's in", pill: null, league: leagueDisplayName(whosIn.code), others: 0, back: whosInBackLabel() };
  }
  const tab = TAB_TITLES[view] ? view : "picks";
  // 1.12.3 · 2: Mates' picks stands on My Picks — its title, and the way back.
  if (tab === "picks" && typeof matesPicksOpen !== "undefined" && matesPicksOpen && leagueCodes.length) {
    return { title: "Mates' picks", pill: null, league: leagueDisplayName(matesPicksOpen.code), others: 0, back: "My Picks", backAttr: "data-mates-picks-close" };
  }
  const pill = !leagueCodes.length ? null
    : tab === "picks" ? (matchdayScreen ? null : picksPill())
      : tab === "league" ? weekStatusPill() : null;
  // v1.10 D: under the league name on My Picks, when nobody set this round.
  let auto = "";
  if (tab === "picks" && !matchdayScreen && leagueCodes.length && activeLeague) {
    const state = leagueStateFor(activeLeague);
    const { selected } = picksRounds(activeLeague);
    const period = selected ? selected.period : state?.currentPeriod;
    if (state && period != null && roundAutoPicked(state, period)) auto = `\ud83c\udfb2 Picked by Prem Oracle this ${isSlotKey(period) ? "round" : "week"}`;
  }
  // v1.10 E: Week complete is titled by its round, with a green COMPLETE pill
  // (1.11: on the League tab, where the podium now stands).
  // Build 49: League's "Week N games ›" is titled by its week.
  if (tab === "league" && typeof weekGamesOpen !== "undefined" && weekGamesOpen && leagueCodes.length) {
    const st = leagueStateFor(activeLeague);
    if (st) {
      return { title: `${podiumShortName(weekGamesOpen.period, roundNameD(st, weekGamesOpen.period))} games`, pill: null,
        league: leagueDisplayName(activeLeague), others: leagueCodes.length > 1 ? otherLeaguesNeedingPicks() : 0, auto: "" };
    }
  }
  const podiumTab = typeof podiumFrom !== "undefined" && podiumFrom === "picks" ? "picks" : "league";

  const completeState = tab === podiumTab && roundCompleteOpen != null && leagueCodes.length ? leagueStateFor(activeLeague) : null;
  if (completeState) {
    const name = roundNameD(completeState, roundCompleteOpen);
    return {
      title: name, pill: { text: "COMPLETE", tone: "done", spoken: `${name} complete` },
      league: leagueDisplayName(activeLeague), others: leagueCodes.length > 1 ? otherLeaguesNeedingPicks() : 0, auto: "",
    };
  }
  return {
    title: TAB_TITLES[tab],
    pill,
    league: leagueCodes.length && activeLeague ? leagueDisplayName(activeLeague) : "",
    others: leagueCodes.length > 1 ? otherLeaguesNeedingPicks() : 0,
    auto,
  };
}

function tabHeaderHtml(model) {
  // v1.12: Home's greeting, and the darts header.
  if ((typeof dartsOwns === "function") && dartsOwns(normaliseView(currentView))) return dartsTabHeaderHtml(normaliseView(currentView));
  model = model || tabHeaderModel();
  if (model.back) {
    return `<div class="tab-title-row is-back"><button type="button" class="tab-back" ${model.backAttr || "data-whos-back"} aria-label="${escapeHTML(`Back to ${model.back}`)}"><span aria-hidden="true">‹ ${escapeHTML(model.back)}</span></button>
      <span class="tab-title">${escapeHTML(model.title)}</span></div><span class="tab-league-static">${escapeHTML(String(model.league).toUpperCase())}</span>`;
  }
  const badge = model.others > 0
    ? `<span class="other-badge" aria-hidden="true">${model.others}</span>` : "";
  const spoken = `${model.league}. Switch league${model.others > 0
    ? `. ${model.others} other ${model.others === 1 ? "league needs" : "leagues need"} picks` : ""}`;
  const league = model.league
    ? `<button type="button" class="tab-league" data-open-leagues aria-haspopup="dialog" aria-label="${escapeHTML(spoken)}">
        <span class="tab-league-name">${escapeHTML(model.league)}</span>
        <svg class="tab-league-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>${badge}
      </button>`
    : "";
  return `<div class="tab-title-row"><span class="tab-title">${escapeHTML(model.title)}</span>${
    model.pill ? statusPill(model.pill.text, model.pill.tone, model.pill.spoken) : ""}</div>${league}${
    model.auto ? `<p class="tab-auto">${escapeHTML(model.auto)}</p>` : ""}`;
}

let renderedTabHead = null;
function renderTabHeader() {
  const head = document.getElementById("tabHead");
  if (!head) return;
  // v1.10 D: Who's in's header is the way back and the title, nothing else.
  document.body?.classList?.toggle("is-whos-in", !!whosIn);
  const html = tabHeaderHtml();
  if (html !== renderedTabHead) { head.innerHTML = html; renderedTabHead = html; }
  const initial = document.getElementById("profileInitial");
  if (initial) initial.textContent = playerInitial();
  document.getElementById("profileButton")?.setAttribute("aria-label", `Profile${playerName ? `, ${playerName}` : ""}`);
}

// --- My Leagues -----------------------------------------------------------------

/** A league's badge colour: stable for its code, from a set that carries white text. */
const LEAGUE_BADGE_COLOURS = ["#420A42", "#0B8A4B", "#1F5FAD", "#9A3412", "#6D28D9", "#0F766E", "#B42318", "#3F4A5A"];
function leagueBadgeColour(code) {
  let hash = 0;
  for (const ch of String(code)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return LEAGUE_BADGE_COLOURS[hash % LEAGUE_BADGE_COLOURS.length];
}

/** One sheet row's facts: name, season rank, players, what is still owed. */
function leagueSheetRow(code) {
  const state = leagueStateFor(code);
  const name = leagueDisplayName(code);
  const table = state?.table || [];
  // Build 49: the season table's own place, "=" where shared.
  const place = state ? seasonPlaceOf(table, uid()) : null;
  const rank = place?.rank ?? null;
  const need = unpickedFor(code).length;
  return {
    code, name, initial: (String(name).trim()[0] || "?").toUpperCase(),
    line: state ? `Season rank: ${place.text} · ${table.length} ${table.length === 1 ? "player" : "players"}` : "Loading…",
    rankWords: state ? `season rank ${rank == null ? "not yet ranked" : `${place.tied ? "joint " : ""}${ordinal(rank)}`} of ${table.length} ${table.length === 1 ? "player" : "players"}` : "loading",
    need,
    selected: code === activeLeague,
  };
}

function leaguesSheetRowsHtml() {
  return leagueCodes.map(leagueSheetRow).map((row) => {
    const pill = row.need
      ? statusPill(`${row.need} to pick`, "act", `${row.need} ${row.need === 1 ? "game" : "games"} to pick`)
      : statusPill("\u2713 All picked", "done", "all picked");
    return `<button type="button" class="sheet-row${row.selected ? " is-selected" : ""}" data-choose-league="${escapeHTML(row.code)}"
        aria-pressed="${row.selected ? "true" : "false"}">
      <span class="league-badge" style="background:${leagueBadgeColour(row.code)}" aria-hidden="true">${escapeHTML(row.initial)}</span>
      <span class="sheet-row-text"><span class="sheet-row-name">${escapeHTML(row.name)}</span><span class="sheet-row-line" aria-hidden="true">${escapeHTML(row.line)}</span><span class="sr-only">, ${escapeHTML(row.rankWords)}${row.selected ? ", selected" : ""}</span></span>
      ${pill}
    </button>`;
  }).join("");
}

function openLeaguesSheet() {
  const sheet = document.getElementById("leaguesSheet");
  if (!sheet) return;
  document.getElementById("leaguesSheetRows").innerHTML = leaguesSheetRowsHtml();
  if (!sheet.open) sheet.showModal();
  // Build 41 · 4: nothing inside is focused on open — iOS drew its keyboard
  // ring round "Done", over the first league. The sheet itself takes focus
  // (VoiceOver starts at its title); a ring shows only for keyboard or Switch
  // Control (:focus-visible), never on a touch.
  if (sheet.contains(document.activeElement) && document.activeElement !== sheet) {
    document.activeElement.blur?.();
    sheet.focus?.({ preventScroll: true });
  }
  // Ranks and counts for leagues this device has not read yet arrive behind it.
  prefetchLeagueStates().then(() => {
    if (sheet.open) document.getElementById("leaguesSheetRows").innerHTML = leaguesSheetRowsHtml();
    render();
  }).catch(() => {});
}

function closeLeaguesSheet() {
  const sheet = document.getElementById("leaguesSheet");
  if (sheet?.open) sheet.close();
}

/**
 * THE way a league is chosen — the sheet, Profile and a deep link all come
 * here. One value, persisted by setActiveLeague, so League, My Picks and
 * Results show the same league and a relaunch opens on it.
 */
async function chooseLeague(code) {
  closeLeaguesSheet();
  if (!code || !leagueCodes.includes(code)) return false;
  // v1.10 D: a league switch redoes the whole screen — no sheet or podium carried over.
  resultsSheetId = null;
  weekGamesOpen = null;
  matesPicksOpen = null;   // 1.12.3 · 2
  // …except Week complete, which follows the switch to that league's podium.
  const onComplete = roundCompleteOpen != null && normaliseView(currentView) === "league";
  roundCompleteOpen = null;
  podiumListOpen = null;
  expandedPickId = null;
  if (code === activeLeague) { if (onComplete) roundCompleteOpen = latestCompletePeriod(leagueStateFor(code)); render(); return true; }
  if (normaliseView(currentView) === "league" && !leagueManageOpen) {
    await switchLeaguePill(code);
    if (onComplete && activeLeague === code) {
      roundCompleteOpen = latestCompletePeriod(leagueStateFor(code));
      if (roundCompleteOpen != null) render({ scrollTop: true });
    }
    return true;
  }
  setActiveLeague(code);
  if (normaliseView(currentView) === "picks") ensurePicksRound();
  return true;
}

function renderProfileLeagues() {
  const box = document.getElementById("profileLeagues");
  const list = document.getElementById("profileLeaguesList");
  if (!box || !list) return;
  box.hidden = !leagueCodes.length;
  list.innerHTML = leagueCodes.map((code) => {
    const on = code === activeLeague;
    return `<button type="button" class="profile-league${on ? " is-selected" : ""}" data-profile-league="${escapeHTML(code)}" aria-pressed="${on ? "true" : "false"}">
      <span class="league-badge" style="background:${leagueBadgeColour(code)}" aria-hidden="true">${escapeHTML((leagueDisplayName(code).trim()[0] || "?").toUpperCase())}</span>
      <span class="profile-league-name">${escapeHTML(leagueDisplayName(code))}</span>${on ? `<span class="profile-league-on">Selected</span>` : ""}
    </button>`;
  }).join("");
}

// --- v1.10 Slice D · the visual layer -------------------------------------------
//
// League, My Picks, Who's in and Results as the 1.10 prototype draws them. Every
// fact comes from what the app already holds (league states, round states,
// picks, fixtures) plus the 1.10-only /state fields: cabinetTable, pickedBy,
// memberCount, slotRounds. Nothing here writes; every action goes through the
// existing handlers (savePick, shareNow, the picker, Manage leagues).

/** League tab board: "week" | "season" | "cabinet". */
let leagueBoard = "season";   // 1.12.3 · 1: League opens on Season; a tap on This week is kept for the session (in memory only)
/** League tab: the round being browsed, per league (null = the current one). */
let leagueRoundSel = {};
/** My Picks: the open round selected, per league (null = the one locking soonest). */
let picksRoundSel = {};
/** Who's in: { code, id, from: "league" | "picks" | "round" } or null. */
let whosIn = null;
/** Results: the fixture whose mates' sheet is open, or null. */
let resultsSheetId = null;

/** A team circle: the club's colours and code, spoken as its full name. */
function crestD(name, size = 46) {
  // The live badge (one source of team colours and codes), sized by the wrapper.
  return `<span class="crest-d" role="img" aria-label="${escapeHTML(name)}" style="--crest:${size}px">${teamBadge(name)}</span>`;
}

/** ▲2 / ▼1 / – / NEW, coloured, and said in words. */
function movementD(mv, { size = "" } = {}) {
  if (mv == null) return `<span class="mv-d mv-new${size}" aria-label="new">NEW</span>`;
  if (mv > 0) return `<span class="mv-d mv-up${size}" aria-label="up ${mv} ${mv === 1 ? "place" : "places"}">▲${mv}</span>`;
  if (mv < 0) return `<span class="mv-d mv-down${size}" aria-label="down ${-mv} ${mv === -1 ? "place" : "places"}">▼${-mv}</span>`;
  return `<span class="mv-d mv-same${size}" aria-label="no change">–</span>`;
}

const ukPart = (ms, options) => new Date(ms).toLocaleString("en-GB", { ...options, timeZone: "Europe/London" });
/** "Sat 12:30" */
const dayTime = (ms) => `${ukPart(ms, { weekday: "short" })} ${ukPart(ms, { hour: "2-digit", minute: "2-digit" })}`;
/** "Sat 6 Dec" */
const dayDate = (ms) => ukPart(ms, { weekday: "short", day: "numeric", month: "short" }).replace(",", "");

/** "N days to go" over a day, else hh:mm:ss. */
function lockClockText(msLeft) {
  const left = Math.max(0, Math.floor(msLeft / 1000));
  if (left >= 86400) {
    const days = Math.floor(left / 86400);
    return `${days} ${days === 1 ? "day" : "days"} to go`;
  }
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(Math.floor(left / 3600))}:${pad(Math.floor((left % 3600) / 60))}:${pad(left % 60)}`;
}

/**
 * Build 45 · 27: Who's in's countdown, in words. Under a day: "in 1h 37m"
 * (minutes rounded down, "in 1m" in the last minute); a day or more away: the
 * kick-off itself, "Sat 12:30". Past kick-off: "now".
 */
function lockInText(at, now = Date.now()) {
  const left = at - now;
  if (left <= 0) return "now";
  if (left >= 86400000) return dayTime(at);
  const minutes = Math.max(1, Math.floor(left / 60000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `in ${h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`}`;
}
/** "🔒 Locks in 1h 37m", "🔒 Locks Sat 12:30", or "🔒 Locked". */
const lockPillText = (at, now = Date.now()) => (at <= now ? "🔒 Locked" : `🔒 Locks ${lockInText(at, now)}`);
/** Build 51: Who's in's pill on two lines — "🔒 Locks" over "Sun 14:00" or "18h 36m"; locked, "🔒 Locked" alone. */
const lockPillLines = (at, now = Date.now()) => (at <= now ? ["🔒 Locked", ""] : ["🔒 Locks", lockInText(at, now).replace(/^in /, "")]);
function lockPillStackD(at) {
  const [k, v] = lockPillLines(at);
  return `<span class="whos-lock is-stacked" data-lock-pill-lines="${at}" role="timer" aria-label="${escapeHTML(lockPillText(at))}"><span class="whos-lock-k" aria-hidden="true">${escapeHTML(k)}</span><span class="whos-lock-v" aria-hidden="true">${escapeHTML(v)}</span></span>`;
}

let lockTicker = null;
/** One ticker for every countdown on screen; it edits only the clock text. */
function ensureLockTicker() {
  const every = typeof window === "undefined" ? null : window.setInterval;
  if (lockTicker || typeof every !== "function") return;
  lockTicker = every.call(window, () => {
    const clocks = document.querySelectorAll("[data-lock-clock]");
    const pills = document.querySelectorAll("[data-lock-pill]");
    const words = document.querySelectorAll("[data-lock-in]");
    const stacks = document.querySelectorAll("[data-lock-pill-lines]");
    if (!clocks.length && !pills.length && !words.length && !stacks.length) { window.clearInterval(lockTicker); lockTicker = null; return; }
    const now = Date.now();
    for (const clock of clocks) clock.textContent = lockClockText(Number(clock.dataset.lockClock) - now);
    for (const pill of pills) pill.textContent = lockPillText(Number(pill.dataset.lockPill), now);
    for (const word of words) word.textContent = lockInText(Number(word.dataset.lockIn), now);
    for (const stack of stacks) {
      const at = Number(stack.dataset.lockPillLines);
      const [k, v] = lockPillLines(at, now);
      stack.querySelector(".whos-lock-k").textContent = k;
      stack.querySelector(".whos-lock-v").textContent = v;
      stack.setAttribute("aria-label", lockPillText(at, now));
    }

  }, 1000);
}

/** The next game to lock among these fixtures, or null. */
function nextLockOf(list) {
  const now = Date.now();
  return (list || []).filter((f) => f && Date.parse(f.startAt) > now && !isVoidLike(f))
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))[0] || null;
}

const isVoidLike = (fixture) => ["postponed", "void"].includes(matchweekRowState(fixture));

/** "Next lock Sat 12:30 · (MUN) v (BRE)   2 days to go" */
function lockBarD(next, { whosFrom = null, code = null } = {}) {
  if (!next) return "";
  const at = Date.parse(next.startAt);
  ensureLockTicker();
  const spoken = `Next lock ${dayTime(at)}, ${next.player1} v ${next.player2}`;
  // On the League tab the bar is a door: Who's in for the next game to lock.
  const door = whosFrom ? ` data-whos-in="${escapeHTML(String(next.id))}" data-whos-from="${whosFrom}"${code ? ` data-whos-in-league="${escapeHTML(code)}"` : ""}` : "";
  return `<${whosFrom ? "button type=\"button\"" : "div"} class="lock-bar-d${whosFrom ? " is-door" : ""}"${door} ${whosFrom ? "" : 'role="timer" '}aria-label="${escapeHTML(whosFrom ? `${spoken}. See who's in` : spoken)}">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>
    <span class="lock-bar-what" aria-hidden="true">Next lock ${escapeHTML(dayTime(at))} · ${crestD(next.player1, 24)}<span class="lock-bar-v">v</span>${crestD(next.player2, 24)}</span>
    <span class="lock-bar-clock" data-lock-clock="${at}" aria-hidden="true">${escapeHTML(lockClockText(at - Date.now()))}</span>
  </${whosFrom ? "button" : "div"}>`;
}

/** This league's members, for the "N of M mates" counts. */
const memberCountOf = (state) => state?.memberCount || state?.table?.length || 0;

/** Who has picked a fixture, from the server (never what they picked). */
function pickedUids(state, id) {
  const list = state?.pickedBy?.[String(id)];
  if (Array.isArray(list)) return list;
  return picks[String(id)] ? [uid()] : [];
}

/** The fixtures of one period of this league's line-up, in kick-off order. */
function lineupIdsFor(state, period) {
  const keyOf = (fixture) => (state.mixed ? mixedPeriodOf(fixture) : fixture.matchday == null ? null : String(fixture.matchday));
  // In the host's order (the line-up as published), never re-sorted here.
  return [...new Set((state.lineupFixtureIds || []).map(String))].map((id) => fixtureById(id))
    .filter((f) => f && String(keyOf(f)) === String(period)).map((f) => String(f.id));
}

/** "Weekend round · PL MW14 · ELC MW19" pieces for a period: [label, official rounds]. */
function roundNameParts(state, period) {
  const label = isSlotKey(period) ? slotLabelFor(period) : periodLabel(period);
  const rounds = state?.slotRounds?.[String(period)] || "";
  return [label, rounds];
}
const roundNameD = (state, period) => roundNameParts(state, period)[0];

// --- My Picks ----------------------------------------------------------------

/** The open rounds this league offers, and which is selected (default: soonest lock). */
function picksRounds(code = activeLeague) {
  const open = openPeriodsFor(code);
  if (!open.length) return { open, selected: null };
  const soonest = [...open].sort((a, b) => Math.min(...a.fixtures.map((f) => Date.parse(f.startAt)))
    - Math.min(...b.fixtures.map((f) => Date.parse(f.startAt))))[0];
  const wanted = picksRoundSel[code];
  const selected = open.find((entry) => entry.period === wanted) || soonest;
  return { open, selected };
}

/*
 * 1.12.2 · B5 (approved): football's weeks row — darts' swipe-the-days row with
 * weeks. Up to three weeks gone (Settled · N pts, from that week's table when
 * this phone has it), every open week ("N of M picked", the selected one dark),
 * and the next week while it isn't set ("Not set yet", faded). A tap on an open
 * week selects it; on a week gone, opens its played cards on League.
 */
function footballWeeksRow(state, open, selected) {
  const code = state.code;
  const current = state.currentPeriod;
  // Weeks only: a matchweek league or a weekend / midweek league keeps its round switcher.
  if (!isWindowKey(current) || open.some((e) => !isWindowKey(e.period))) return "";
  const all = typeof periodsInOrder === "function" ? periodsInOrder().map(String) : [];
  const openKeys = open.map((e) => String(e.period));
  const firstOpen = openKeys.map((k) => all.indexOf(k)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
  const at = Number.isInteger(firstOpen) ? firstOpen : all.indexOf(String(current));
  const name = (p) => roundNameD(state, p).split(" · ")[0];
  const dates = (p) => (isWindowKey(p) ? weekDateRange(p) : (roundNameParts(state, p)[1] || ""));
  const card = ({ p, kind, text, on = false, attrs = "" }) =>
    `<button type="button" role="tab" aria-selected="${on}" class="dk-dcard fb-wcard is-${kind}${on ? " is-on" : ""}" ${attrs}${on ? " data-dstrip-anchor" : ""} aria-label="${escapeHTML(`${name(p)}, ${dates(p)}, ${text}`)}"${kind === "nodraw" ? " disabled" : ""}><span class="dk-dno">${escapeHTML(name(p).toUpperCase())}</span><b>${escapeHTML(dates(p))}</b><span class="dk-dstate">${escapeHTML(text)}</span></button>`;
  const cards = [];
  if (at > 0) for (const p of all.slice(Math.max(0, at - 3), at)) {
    if (openKeys.includes(p)) continue;
    const round = cachedRoundState(code, p);
    const mine = round && !round.error ? (round.table || []).find((r) => r.uid === uid()) : null;
    cards.push(card({ p, kind: "settled", text: mine && round.complete ? `Settled · ${mine.pts} pts` : round?.complete ? "Settled" : "Played", attrs: `data-weeks-past="${escapeHTML(p)}"` }));
  }
  for (const entry of open) {
    const ids = lineupIdsFor(state, entry.period);
    const total = ids.length || entry.fixtures.length;
    const made = ids.filter((id) => picks[id]).length;
    cards.push(card({ p: String(entry.period), kind: "open", text: `${made} of ${total} picked`, on: entry.period === selected.period, attrs: `data-picks-round="${escapeHTML(entry.period)}"` }));
  }
  const last = Math.max(at, ...openKeys.map((k) => all.indexOf(k)));
  const next = last >= 0 ? all[last + 1] : null;
  if (next && !openKeys.includes(next)) cards.push(card({ p: next, kind: "nodraw", text: "Not set yet" }));
  if (cards.length < 2) return "";
  const on = Math.max(0, cards.findIndex((c) => c.includes("data-dstrip-anchor")));
  return `<div class="dk-dstrip-wrap fb-weeks"><div class="dk-dstrip" role="tablist" aria-label="Weeks" data-dstrip="${escapeHTML(code)}:fw">${cards.join("")}</div><div class="dk-dots" aria-hidden="true">${cards.map((_, i) => `<span class="dk-dotp${i === on ? " is-on" : ""}"></span>`).join("")}</div></div>`;
}

/** The round switcher, when a league has two open rounds. */
function roundSwitcherD(state, open, selected) {
  if (open.length < 2) return "";
  return `<div class="round-switch-d" role="tablist" aria-label="Open rounds">${open.map((entry) => {
    const [label, rounds] = roundNameParts(state, entry.period);
    const ids = lineupIdsFor(state, entry.period);
    const total = ids.length || entry.fixtures.length;
    const made = ids.filter((id) => picks[id]).length;
    const on = entry.period === selected.period;
    return `<button type="button" role="tab" class="round-switch-tab${on ? " is-on" : ""}" aria-selected="${on}" data-picks-round="${escapeHTML(entry.period)}"
        aria-label="${escapeHTML(`${label}${rounds ? `, ${rounds}` : ""}, ${made} of ${total} picked`)}">
      <span class="round-switch-name" aria-hidden="true">${escapeHTML(label.split(" · ")[0])}</span>
      <span class="round-switch-line" aria-hidden="true">${escapeHTML([rounds, `${made} of ${total}`].filter(Boolean).join(" · "))}</span>
    </button>`;
  }).join("")}</div>`;
}

/** The orange label over a card: the round's first lock. */
function pickCardLabel(match, first) {
  return first && String(first.id) === String(match.id) && Date.parse(match.startAt) > Date.now() ? "Locks next" : "";
}

/**
 * Build 41 · 1: the score group, one fixed width in every state, so the circles
 * and boxes line up down the list. A played game shows the FINAL score in white
 * boxes (build 42 · 21: no "FT" pill; the footer says "Full-time"). A pick is
 * never drawn where the result goes.
 */
function pkScoreD(match, pick, rowState) {
  const box = (value, extra = "") => `<span class="pk-box${value == null ? " is-empty" : ""}${extra}">${value == null ? "–" : value}</span>`;
  if (rowState === "settled") {
    const actual = finalScore(match);
    return `<span class="pick-row-mark pk-score is-final" data-row-mark="result" aria-hidden="true">${box(actual[0], " is-final")}<span class="pk-dash">–</span>${box(actual[1], " is-final")}</span>`;
  }
  if (rowState === "open" || rowState === "locked") {
    return `<span class="pick-row-mark pk-score pk-boxes" data-row-mark="${pick ? "prediction" : "none"}" aria-hidden="true">${box(pick?.p1)}<span class="pk-dash">–</span>${box(pick?.p2)}</span>`;
  }
  const [kind, word] = rowState === "in-progress" ? ["pending", "Pending"] : ["void", rowState === "postponed" ? "Postponed" : "Void"];
  return `<span class="pick-row-mark pk-score is-word" data-row-mark="${kind}" aria-hidden="true"><span class="pick-row-word">${word}</span></span>`;
}

/**
 * A played card's slim footer: "Full-time" on the left (build 42 · 21, in place
 * of the FT pill), "You 2-1 [+1]" on the right. The list card and the compact
 * card at the top of the opened played match are the same renderer.
 */
function pkFootD(match, pick) {
  const fullTime = `<span class="pk-fulltime">Full-time</span>`;
  // 1.11 (build 47): the only change to a played card — a small › after the
  // points badge: the card opens everyone's picks and points.
  const chev = `<span class="pk-chev" aria-hidden="true">›</span>`;
  if (!pick) {
    return `<span class="pk-foot pick-row-outcome" data-pick-outcome="none" aria-hidden="true">${fullTime}<span class="pk-foot-you"><span class="pk-you pick-row-you">No pick</span>${pointsBadge(0, { exact: false, extra: " is-inline" })}${chev}</span></span>`;
  }
  const actual = finalScore(match);
  const { pts, exact, hit } = scorePickLocal(pick, { p1: actual[0], p2: actual[1] });
  const kind = exact ? "exact" : hit ? "result" : "miss";
  return `<span class="pk-foot pick-row-outcome" data-pick-outcome="${kind}" aria-hidden="true">${fullTime}<span class="pk-foot-you"><span class="pk-you pick-row-you">You ${pick.p1}-${pick.p2}</span>${pointsBadge(pts, { exact, short: true, extra: " is-inline" })}${chev}</span></span>`;
}

/**
 * One My Picks card (build 41 · 1; build 42 · 20). Every card in the round is
 * one shared height that grows to fill the list (64–100px), played or not; the
 * circles and score boxes sit in the same place on each. No weather and no mates pill on the list. The face is
 * also the top of the opened view (· 2, · 3), so it is one renderer.
 */
function pickCardD(slot, { state, first, code }) {
  if (!slot.fixture) return pickRow(slot, { expanded: false });
  const match = slot.fixture;
  const id = String(match.id);
  const pick = picks[id];
  const rowState = matchweekRowState(match);
  const editable = pickEditable(match);
  const expanded = expandedPickId === id;
  const voidLike = rowState === "postponed" || rowState === "void";
  const played = rowState === "settled";
  const when = pickRowKickoff(match.startAt);
  const label = voidLike ? "Doesn’t count" : pickCardLabel(match, first);
  const result = isSettledCard(match, pick);
  const classes = ["pick-row", result ? "pick-row-result" : "", "pk-card", played ? "is-finished" : "", voidLike ? "is-void" : "",
    expanded ? "is-open" : "", !result && !pick && !voidLike ? "is-needed" : ""].filter(Boolean).join(" ");
  const bodyId = `pk-${escapeHTML(id)}`;
  // Build 41 · 5: the confirmation is the card's own, top right, for ~2 seconds.
  // A re-render part-way through carries on the same fade (a negative delay), so
  // the words never blink back to full strength; nothing shows while saving.
  const savedAgo = pick?.savedAt ? Date.now() - pick.savedAt : Infinity;
  const saved = savedAgo < PICK_SAVED_CARD_MS && !played && String(busyMatch) !== id
    ? `<span class="pk-saved" role="status" data-pick-saved style="animation-delay:-${Math.max(0, Math.round(savedAgo))}ms">Pick saved</span>` : "";
  // 1.11 (build 47): a played card opens the mates' picks sheet (Results' own,
  // builds 45/46); an unplayed one still opens its match card.
  const opener = played
    ? `data-results-game="${escapeHTML(id)}" aria-haspopup="dialog"`
    : `data-expand-pick="${escapeHTML(id)}" ${voidLike ? "disabled" : ""}
      aria-expanded="${expanded ? "true" : "false"}" aria-controls="${bodyId}"`;
  return `<div class="${classes}" data-pick-row="${escapeHTML(id)}" data-row-state="${rowState}">
    <div class="pk-face">${saved}
    <button type="button" class="pick-row-head pk-head" ${opener}
      aria-label="${escapeHTML(voidLike ? [`${match.player1} against ${match.player2}`, match.startAt ? shortKickoff(match.startAt) : "", `${rowState === "void" ? "abandoned" : "postponed"}, doesn't count, no pick needed`].filter(Boolean).join(", ") : `${pickRowLabel(match, pick, editable)}${played ? ". See your mates' picks" : ""}`)}">
      <span class="pk-row" aria-hidden="true">
        <span class="pick-row-when pk-when"><span class="pk-label${voidLike ? " pk-void-note" : ""}">${escapeHTML(label)}</span><span class="pick-row-date">${escapeHTML(when.date)}</span><span class="pick-row-time">${escapeHTML(when.time)}</span></span>
        <span class="pick-row-match pk-teams">${crestD(match.player1, 44)}<span class="pick-row-v pk-v">v</span>${crestD(match.player2, 44)}</span>
        ${pkScoreD(match, pick, rowState)}
      </span>
      ${played ? pkFootD(match, pick) : ""}
    </button>
    </div>
    <div class="pick-row-body" id="${bodyId}">${expanded ? pickRowBody(match, editable) : ""}</div>
  </div>`;
}

/** Was this round's line-up chosen by Prem Oracle (nobody set it)? */
function roundAutoPicked(state, period) {
  if (String(state?.currentPeriod) === String(period) && state?.currentSlate?.autoPicked === true) return true;
  return !!(state?.openSlots || []).find((slot) => String(slot.period) === String(period))?.autoPicked;
}

/** My Picks, the published round(s): lock bar, switcher, cards, credit. */
function picksSliceD(state) {
  const { open, selected } = picksRounds(activeLeague);
  const period = selected ? selected.period : state.currentPeriod;
  const ids = period == null ? [] : lineupIdsFor(state, period);
  const slots = (ids.length ? ids : matchweekSlots(matchweekSlate(state)).map((slot) => String(slot.id)))
    .map((id) => ({ id, fixture: fixtureById(id) }));
  const fixturesHere = slots.map((slot) => slot.fixture).filter(Boolean);
  const first = nextLockOf(fixturesHere);
  const many = slots.length > 6;
  const detailOpen = !!(expandedPickId && slots.some((slot) => slot.fixture && String(slot.id) === expandedPickId));
  // 1.12.3 · build 76 (Adam): darts' bottom button, in football green — once a game in the
  // week shown has locked (kicked off), "See mates' picks ›" opens that week's Mates' picks.
  const now = Date.now();
  const anyLocked = period != null && fixturesHere.some((f) => Date.parse(f.startAt) <= now);
  const matesCta = anyLocked && !detailOpen
    ? `<button type="button" class="cta-d pk-mates-cta" data-mates-picks="${escapeHTML(String(period))}"><span class="cta-d-main">See mates' picks ›</span></button>` : "";
  return `${installNotice()}
    ${lockBarD(first)}
    ${period == null || typeof yourWeekStripD !== "function" ? "" : yourWeekStripD(state, period, slots.map((slot) => String(slot.id)))}
    ${selected ? (footballWeeksRow(state, open, selected) || roundSwitcherD(state, open, selected)) : ""}
    <div class="pk-detail-back"><button type="button" class="link-d" data-pk-back>‹ All picks</button></div>
    <div class="pick-list pk-list${many ? " is-scrolling" : ""}${detailOpen ? " has-detail" : ""}" data-pick-list style="--pk-rows:${Math.min(6, Math.max(1, slots.length))};--pk-n:${Math.max(1, slots.length)}">${
      slots.map((slot) => pickCardD(slot, { state, first, code: activeLeague })).join("")
    }</div>
    ${matesCta}
    ${typeof resultsSheetId !== "undefined" && resultsSheetId && period != null && slots.some((slot) => String(slot.id) === String(resultsSheetId)) ? picksSheetD(state, period, resultsSheetId) : ""}`;

}

/**
 * 1.11 (build 47) · the YOUR WEEK strip, under the lock bar, the lock bar's
 * height: "YOUR WEEK +N pts ···· [=2nd] as it stands › | [5th] season ›".
 * Only once a game in the round in view has gone full time. The week's points
 * and place are the League tab's own (the round's server table, ties shared,
 * "="); the season place is the League season table's (the server's rank).
 * Picks are never on it.
 */
function yourWeekModel(state, period, ids, me = uid()) {
  if (!state || period == null) return null;
  const played = (ids || []).some((id) => { const f = fixtureById(id); return f && matchweekRowState(f) === "settled"; });
  if (!played) return null;
  const round = cachedRoundState(state.code, period);
  if (!round) { requestResultsRound(state.code, period); return null; }
  if (round.error) return null;
  const table = round.table || [];
  const mine = table.find((r) => r.uid === me);
  const pts = mine ? Number(mine.pts) || 0 : 0;
  const weekPlace = weekPlaceOf(table, me);
  const settled = roundSettled(round);
  // Build 47 (Adam, 4 Dec): a settled round's medal — the server's own award,
  // the one the podium and the Trophy cabinet show — and its short name.
  const award = settled ? (round.podium || []).find((entry) => entry.uid === me)?.place : null;
  const name = roundNameD(state, period).split(" · ")[0];
  return {
    period, pts, settled, unit: isSlotKey(period) ? "round" : "week",
    // Build 49: the one place formatter — League's week and season tables' places.
    place: weekPlace.text,
    season: seasonPlaceOf(state.table, me).text,
    medal: award ? PLACE_EMOJI[award] || "" : "",
    label: isSlotKey(period) ? name : name.replace(/^Matchweek /, "Week "),
  };
}

function yourWeekStripD(state, period, ids) {
  const m = yourWeekModel(state, period, ids);
  if (!m) return "";
  // Build 55: the settled round's "WEEK N COMPLETE · place · Podium ›" strip is
  // gone; "Your results" (each league row opens its podium) says it.
  if (m.settled) return "";
  const me = `<span class="yw-k" aria-hidden="true">YOUR ${m.unit.toUpperCase()}</span><span class="yw-pts" aria-hidden="true">+${m.pts} pts</span>`;
  const said = `Your ${m.unit}, plus ${m.pts} ${m.pts === 1 ? "point" : "points"}`;
  const cap = "as it stands";
  // Build 48: "YOUR WEEK +N pts" is Share my week's door — the week as it stands.
  return `<div class="yw-strip" role="group" aria-label="${escapeHTML(`Your ${m.unit}`)}">
    <button type="button" class="yw-me" data-share-my-week="${escapeHTML(String(m.period))}" aria-label="${escapeHTML(`${said} so far. Share my ${m.unit}`)}">${me}</button>
    <span class="yw-fill" aria-hidden="true"></span>

    <button type="button" class="yw-place" data-open-table="week" data-open-table-period="${escapeHTML(String(m.period))}" aria-label="${escapeHTML(`${m.place === "–" ? "Not placed yet" : m.place} ${cap}. Open this ${m.unit}'s table`)}"><b class="yw-gold" aria-hidden="true">${escapeHTML(m.place)}</b><span class="yw-cap" aria-hidden="true">${escapeHTML(cap)} ›</span></button>
    <span class="yw-bar" aria-hidden="true"></span>
    <button type="button" class="yw-place is-season" data-open-table="season" aria-label="${escapeHTML(`${m.season === "–" ? "Not placed yet" : m.season} in the season. Open the season table`)}"><b class="yw-white" aria-hidden="true">${escapeHTML(m.season)}</b><span class="yw-cap" aria-hidden="true">season ›</span></button>
  </div>`;
}

/**
 * Build 49 · "Week N games ›" from League: a settled week's cards, read-only —
 * My Picks' own played cards (pickCardD), in the round's order; a tap opens
 * the mates' sheet with ⇧ Share. "‹ League" goes back to that week's table.
 * My Picks itself stays on the current round.
 */
function weekGamesView(state, period) {
  const round = cachedRoundState(state.code, period);
  const label = roundNameD(state, period);
  const back = `<button type="button" class="whos-back is-light" data-week-games-close aria-label="Back to League"><span aria-hidden="true">‹ League</span></button>`;
  if (!round || round.error) {
    if (!round) requestResultsRound(state.code, period);
    return `${back}${!round && API && !offline && !resultsRoundDone.has(`${state.code}:${period}`) ? pulsingStatus("Loading…") : loadFailedD(`Couldn't load the ${label} games`)}`;
  }
  const ids = roundIds(round).map(String);
  const slots = ids.map((id) => ({ id, fixture: fixtureById(id) })).filter((slot) => slot.fixture);
  const sheetOpen = typeof resultsSheetId !== "undefined" && resultsSheetId && ids.includes(String(resultsSheetId));
  return `${back}
    <section class="week-games-d" aria-label="${escapeHTML(`${label} games`)}">
      <p class="games-head-d">${escapeHTML(`${podiumShortName(period, label).toUpperCase()} · ${slots.length} ${slots.length === 1 ? "GAME" : "GAMES"} · TAP ONE FOR EVERYONE'S PICKS`)}</p>
      <div class="pick-list pk-list week-games-list" style="--pk-rows:${Math.min(6, Math.max(1, slots.length))};--pk-n:${Math.max(1, slots.length)}">${
        slots.map((slot) => pickCardD(slot, { state, first: null, code: state.code })).join("")
      }</div>
    </section>
    ${sheetOpen ? picksSheetD(state, period, resultsSheetId) : ""}`;
}

/** 1.11: the mates' sheet over My Picks — resultsSheetD, fed the round in view. */
function picksSheetD(state, period, id) {
  const round = cachedRoundState(state.code, period);
  if (round && !round.error) return resultsSheetD(id, round, { code: state.code, period });
  if (!round) requestResultsRound(state.code, period);
  const match = fixtureById(id);
  const waiting = !round && API && !offline && !resultsRoundDone.has(`${state.code}:${period}`);
  const body = waiting ? pulsingStatus("Loading picks…")
    : `<p class="empty-d" role="status">Couldn't load your mates' picks · <button type="button" class="link-d" data-load-retry>Retry</button></p>`;
  return `<div class="sheet-d" role="dialog" aria-modal="true" aria-label="${escapeHTML(match ? `${match.player1} v ${match.player2}: picks and points` : "Picks and points")}">
    <div class="sheet-d-scrim" data-results-sheet-close></div>
    <div class="sheet-d-panel">
      <div class="sheet-d-top"><span></span><button type="button" class="sheet-grip" data-results-sheet-close aria-label="Collapse"><span></span></button><button type="button" class="sheet-done sheet-d-done" data-results-sheet-close>Done</button></div>
      <div class="sheet-d-list">${body}</div>
    </div>
  </div>`;
}

// --- Who's in ------------------------------------------------------------------

const NUMBER_WORDS = ["Nobody", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
  "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen", "Twenty"];
const numberWord = (n) => NUMBER_WORDS[n] || String(n);

/** Who's in for one match in one league: names, counts and the nudge text. */
function whosInModel(code, id, now = Date.now()) {
  const state = leagueStateFor(code);
  const match = fixtureById(id);
  if (!state || !match) return null;
  // Build 41 · 12: ONE count for the headline and the nudge. The viewer's own
  // pick counts the moment it is saved, before the server's list catches up.
  const pickedSet = new Set([...pickedUids(state, id), ...(picks[String(id)] ? [uid()] : [])]);
  const rows = (state.table || []).map((row) => ({ uid: row.uid, nick: row.uid === uid() ? `${row.nick} (you)` : row.nick, name: row.nick, picked: pickedSet.has(row.uid) }));
  const inn = rows.filter((r) => r.picked);
  const out = rows.filter((r) => !r.picked);
  const total = Math.max(rows.length, memberCountOf(state));
  const lockAt = Date.parse(match.startAt);
  const lock = lockInText(lockAt, now);
  // The nudge names the mates still to pick — never the person sending it —
  // by their names exactly as set in the league.
  const others = out.filter((r) => r.uid !== uid());
  const names = others.map((r) => r.name).join(", ");
  const tail = `and you're not in. ${inn.length} of ${total} picked so far 👀`;
  // Build 45 · 27: team CODES in the text (a chat app can't show circles).
  const message = others.length ? `${names}: ${teamCode(match.player1)} v ${teamCode(match.player2)} locks ${lock} ${tail}` : "";
  return { state, match, inn, out, others, total, lockAt, lock, names, tail, message, link: inviteLinkFor(code) };
}

const WHOS_IN_BACK = { league: "League", picks: "Picks", round: null };

/** "League", "Picks", or the round it was opened from ("Week 14"). */
function whosInBackLabel() {
  if (!whosIn) return "Back";
  if (WHOS_IN_BACK[whosIn.from]) return WHOS_IN_BACK[whosIn.from];
  const state = leagueStateFor(whosIn.code);
  return (state && roundNameD(state, whosIn.period || state.currentPeriod).split(" · ")[0]) || "Back";
}

/** A link as it reads in the preview: no scheme. */
const bareLink = (link) => String(link).replace(/^https?:\/\//, "");

/**
 * Build 45 · 27: Who's in, enhanced. The team circles with the gold countdown
 * pill; "N of M picked" over the bar; ONE white card of name chips (PICKED · N,
 * then NOT YET · N); the nudge preview with small team circles; Share and the
 * footnote just above the tab bar. Who has picked, never what.
 */
function whosInView() {
  const model = whosInModel(whosIn.code, whosIn.id);
  if (!model) return `<section class="whos-in-d"><p class="empty-d">This match isn't in this league any more.</p></section>`;
  const { match, inn, out, total, lockAt } = model;
  ensureLockTicker();
  const pct = total ? Math.round((inn.length / total) * 100) : 0;
  const chips = (list, tick) => list.map((r) => `<span class="whos-chip${tick ? " is-in" : " is-out"}${r.uid === uid() ? " is-you" : ""}">${tick ? '<span aria-hidden="true">✓&nbsp;</span>' : ""}${escapeHTML(r.nick)}</span>`).join("");
  return `<section class="whos-in-d" aria-labelledby="whosInTitle">
    <h2 id="whosInTitle" class="sr-only">Who's in, ${escapeHTML(leagueDisplayName(whosIn.code))}</h2>
    <div class="whos-match"><span class="whos-teams">${crestD(match.player1, 80)}<span class="pk-v">v</span>${crestD(match.player2, 80)}</span>${lockPillStackD(lockAt)}</div>

    <div class="whos-count">
      <p class="whos-headline">${inn.length} of ${total} picked</p>
      <div class="whos-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${inn.length}" aria-label="${escapeHTML(`${inn.length} of ${total} picked`)}"><span style="width:${pct}%"></span></div>
    </div>
    <div class="whos-lists">
      <p class="whos-tag is-in">PICKED · ${inn.length}</p>
      <div class="whos-chips">${inn.length ? chips(inn, true) : '<span class="whos-none">Nobody yet</span>'}</div>
      ${out.length ? `<hr class="whos-divider">
      <p class="whos-tag is-out">NOT YET · ${out.length}</p>
      <div class="whos-chips">${chips(out, false)}</div>` : ""}
    </div>
    ${model.others.length ? `<div class="whos-nudge">
      <p class="whos-nudge-head">NUDGE WHO'S STILL TO PICK</p>
      <div class="whos-bubble"><p class="whos-msg">${escapeHTML(model.names)}: <span class="whos-fixture">${crestD(match.player1, 22)} v ${crestD(match.player2, 22)}</span> locks <span data-lock-in="${lockAt}">${escapeHTML(model.lock)}</span> ${escapeHTML(model.tail)}</p><span class="whos-link">${escapeHTML(bareLink(model.link))}</span></div>
    </div>
    <div class="whos-bottom">
      <button type="button" class="cta-d whos-share" data-nudge-share aria-label="Share, opens your share sheet">Share</button>
      <p class="whos-foot">Prem Oracle never messages your mates itself.</p>
    </div>` : ""}
  </section>`;
}

/**
 * Build 45 · 27: the shared nudge card. 1080×1920, the share cards' purple
 * (#420A42, the #14E77C bar along the top), drawn at 3× the phone's sizes:
 * league name + WHO'S IN; the real team circles; the countdown pill; "N of M
 * picked" and the bar; NOT YET · N chips on a white card; the footer. It
 * carries WHO has and hasn't picked, never a pick.
 */
const WHOS_CARD = {
  body: "#420A42", bar: "#14E77C", ink: "#FFFFFF", muted: "#D9C8E0", rule: "rgba(255, 255, 255, .16)",
  pill: { fill: "#FFF4D6", edge: "#F2C14E", ink: "#5A3D00" },
  chip: { fill: "#EDEFF3", edge: "#DDE1E8", ink: "#3A4152" },
  notYet: "#8A3D00", track: "rgba(255, 255, 255, .18)",
  // Build 46 · 29: 4:5, so WhatsApp and iMessage show it whole; circles ~180px.
  h: CARD_H_45, top: 150, footH: 120, r: 90, code: 46,
};

/** Chips laid out in wrapped, CENTRED rows; `k` scales them. Pure, so a test can read it. */
function whosCardChips(ctx, names, width, k) {
  const h = Math.round(78 * k);
  const pad = Math.round(27 * k);
  const gap = Math.round(16 * k);
  const font = cardFont(800, Math.round(36 * k));
  ctx.font = font;
  const placed = [];
  const rowW = [];
  let x = 0;
  let row = 0;
  for (const name of names) {
    const text = ellipsise(ctx, name, width - pad * 2);
    const w = Math.min(width, ctx.measureText(text).width + pad * 2);
    if (x && x + w > width) { rowW[row] = x - gap; row += 1; x = 0; }
    placed.push({ text, x, row, w });
    x += w + gap;
  }
  if (names.length) rowW[row] = x - gap;
  // Each row centred in the box.
  for (const chip of placed) chip.x += (width - rowW[chip.row]) / 2;
  const rows = names.length ? row + 1 : 0;
  return { placed, h, pad, gap, font, height: rows ? rows * h + (rows - 1) * gap : 0 };
}

function drawWhosInCard({ league, home, away, lockAt, picked, total, notYet, code = null, now = Date.now() }) {
  const C = WHOS_CARD;
  const { canvas, ctx } = cardCanvas(C.h, { background: C.body, height: C.h });
  if (!ctx) throw new Error("no canvas");
  const inner = CARD_W - CARD_PAD * 2;
  const cx = CARD_W / 2;
  // The bar along the top, then league name (left) and WHO'S IN (right).
  ctx.fillStyle = C.bar;
  ctx.fillRect(0, 0, CARD_W, 14);
  ctx.font = cardFont(900, 40);
  const tag = "WHO'S IN";
  const tagW = ctx.measureText(tag).width;
  drawFitted(ctx, league, CARD_PAD, 100, inner - tagW - 40, { max: 54, min: 34, colour: C.ink });
  ctx.textAlign = "right";
  ctx.fillStyle = C.bar;
  ctx.font = cardFont(900, 40);
  ctx.fillText(tag, CARD_W - CARD_PAD, 100);
  ctx.textAlign = "left";
  ctx.fillStyle = C.rule;
  ctx.fillRect(CARD_PAD, C.top - 2, inner, 2);
  const footTop = C.h - C.footH;

  // NOT YET chips sit in a white box; they shrink before they ever spill.
  const panelPad = 36;
  const labelH = 36;
  const crestsH = C.r * 2;
  const pillH = 92;
  const countH = 68 + 26 + 28;
  const room = footTop - C.top;
  const fixed = crestsH + pillH + countH;
  const minGap = 28;
  const chipW = inner - panelPad * 2;
  let k = 1;
  let chips = whosCardChips(ctx, notYet, chipW, k);
  const panelOf = (c) => panelPad * 2 + labelH + 20 + c.height;
  while (k > 0.6 && fixed + panelOf(chips) + 5 * minGap > room) { k -= 0.1; chips = whosCardChips(ctx, notYet, chipW, k); }
  // Past that, the last chip says how many more rather than running off the card.
  let shown = notYet.slice();
  while (shown.length > 1 && fixed + panelOf(chips) + 5 * minGap > room) {
    shown = shown.slice(0, -1);
    chips = whosCardChips(ctx, [...shown, `+${notYet.length - shown.length} more`], chipW, k);
  }
  const panelH = panelOf(chips);
  // Spare height becomes five even gaps: above, between the four parts, below.
  const gap = Math.max(minGap, (room - fixed - panelH) / 5);
  let y = C.top + gap;

  // The team circles, centred on their own row: the live badge's colours, ring and code.
  const apart = C.r + 70;
  drawCardCrest(ctx, cx - apart, y + C.r, C.r, home, { code: C.code });
  drawCardCrest(ctx, cx + apart, y + C.r, C.r, away, { code: C.code });
  ctx.textAlign = "center";
  ctx.fillStyle = C.muted;
  ctx.font = cardFont(800, 46);
  ctx.fillText("v", cx, y + C.r + 16);
  ctx.textAlign = "left";
  y += crestsH + gap;

  // The countdown pill, centred.
  const pillText = lockPillText(lockAt, now);
  ctx.font = cardFont(900, 40);
  const pillW = ctx.measureText(pillText).width + 72;
  roundedRect(ctx, cx - pillW / 2, y, pillW, pillH, pillH / 2);
  ctx.fillStyle = C.pill.fill;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = C.pill.edge;
  ctx.stroke();
  ctx.fillStyle = C.pill.ink;
  ctx.textAlign = "center";
  ctx.fillText(pillText, cx, y + pillH / 2 + 14);
  ctx.textAlign = "left";
  y += pillH + gap;

  // "N of M picked", centred, and the bar.
  ctx.textAlign = "center";
  ctx.fillStyle = C.ink;
  ctx.font = cardFont(900, 68);
  ctx.fillText(`${picked} of ${total} picked`, cx, y + 56);
  ctx.textAlign = "left";
  const barY = y + 68 + 26;
  roundedRect(ctx, CARD_PAD, barY, inner, 28, 14);
  ctx.fillStyle = C.track;
  ctx.fill();
  if (total && picked) {
    roundedRect(ctx, CARD_PAD, barY, Math.max(28, inner * Math.min(1, picked / total)), 28, 14);
    ctx.fillStyle = C.bar;
    ctx.fill();
  }
  y += countH + gap;

  // NOT YET · N, centred, in the white box.
  roundedRect(ctx, CARD_PAD, y, inner, panelH, 36);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.fillStyle = C.notYet;
  ctx.font = cardFont(900, 34);
  ctx.textAlign = "center";
  ctx.fillText(`NOT YET · ${notYet.length}`, cx, y + panelPad + 30);
  ctx.textAlign = "left";
  const chipsTop = y + panelPad + labelH + 20;
  for (const chip of chips.placed) {
    const x = CARD_PAD + panelPad + chip.x;
    const top = chipsTop + chip.row * (chips.h + chips.gap);
    roundedRect(ctx, x, top, chip.w, chips.h, chips.h / 2);
    ctx.fillStyle = C.chip.fill;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = C.chip.edge;
    ctx.stroke();
    ctx.fillStyle = C.chip.ink;
    ctx.font = chips.font;
    ctx.fillText(chip.text, x + chips.pad, top + chips.h / 2 + Math.round(chips.h * 0.16));
  }

  // The footer, centred.
  ctx.fillStyle = C.rule;
  ctx.fillRect(CARD_PAD, footTop, inner, 2);
  ctx.font = cardFont(900, 40);
  const brandW = ctx.measureText("PREM ORACLE").width;
  ctx.font = cardFont(800, 36);
  const tailW = ctx.measureText(" · Get your pick in").width;
  const footX = cx - (brandW + tailW) / 2;
  const brandY = code ? footTop + 62 : footTop + 76;
  ctx.fillStyle = C.bar;
  ctx.font = cardFont(900, 40);
  ctx.fillText("PREM ORACLE", footX, brandY);
  ctx.fillStyle = C.ink;
  ctx.font = cardFont(800, 36);
  ctx.fillText(" · Get your pick in", footX + brandW, brandY);
  // 1.12.3: the join code and link on the card, as every other card has them.
  if (code) {
    drawFitted(ctx, `Join league ${code} · ${inviteLinkFor(code)}`, cx, footTop + 106, inner, { weight: 800, max: 26, min: CARD_TYPE_FLOOR, colour: C.muted, align: "center" });
  }
  return canvas;
}

/** What the card is drawn from: counts and names only, never a pick. */
function whosInCardModel(model, leagueName) {
  return {
    league: leagueName, home: model.match.player1, away: model.match.player2, lockAt: model.lockAt,
    picked: model.inn.length, total: model.total, notYet: model.out.map((r) => r.name), code: model.state?.code ?? null,
  };
}

/**
 * The nudge, on the tap: the share sheet with the PICTURE CARD only (1.12.3).
 * Never sent by Prem Oracle. Drawn and encoded synchronously inside the tap;
 * where there is no picture to be had, the text goes alone and still works.
 */
function shareNudge() {
  const model = whosIn && whosInModel(whosIn.code, whosIn.id);
  if (!model || !model.others.length) return;
  const title = "Prem Oracle";
  const text = `${model.message} ${model.link}`;
  let png = null;
  try {
    const canvas = drawWhosInCard(whosInCardModel(model, leagueDisplayName(whosIn.code)));
    png = cardPng(canvas, `prem-oracle-whos-in-${whosIn.code}.png`);
  } catch {
    png = null;
  }
  traceTap("nudge-share", { card: !!png, names: model.others.length });
  // 1.12.3 (Adam): with a picture, the picture ONLY (it carries "Join league CODE · link").
  if (png && (isNativeApp() || navigator.canShare?.({ files: [png.file] }))) { shareCardFile([png]); return; }
  // No picture to be had (no canvas): the nudge's words and link go alone — there is no image to carry them.
  shareNow({ title, text, url: model.link });
}

function openWhosIn(code, id, from, period = null) {
  whosIn = { code, id: String(id), from, period, view: normaliseView(currentView) };
  render({ scrollTop: true });
}

function closeWhosIn() {
  whosIn = null;
  render({ scrollTop: true });
}

// --- League --------------------------------------------------------------------

/** The rounds the League tab can show for this league: the current one, back. */
function leagueRoundPeriod(state) {
  const chosen = leagueRoundSel[state.code];
  return chosen != null ? chosen : state.currentPeriod;
}

/** Has this round started (a result, or its first game kicked off)? */
function roundStarted(state, period, round) {
  if (round && (round.table || []).some((r) => r.pts > 0)) return true;
  const ids = round ? roundIds(round) : lineupIdsFor(state, period);
  return ids.some((id) => { const f = fixtureById(id); return f && Date.parse(f.startAt) <= Date.now(); });
}

/**
 * Build 49 (Adam, 4 Dec) · the Season table AS IT STANDS. The server's season
 * table already counts every game at full time, this round's included, so its
 * points and places are the answer as they are. While the current round is
 * open (started, not settled) the movement arrows compare against the START of
 * the round: the season less this round, ranked by the server's own 1.10 rule
 * (points, then exact scores, then correct results; level on all three shares
 * a place). Null when no round is open — then the server's own movement stands.
 * App-side only: a 1.9 app and the worker are untouched.
 */
function seasonStanding(state) {
  const period = state?.currentPeriod;
  if (period == null) return null;
  const round = cachedRoundState(state.code, period);
  if (!round || round.error || roundSettled(round) || !roundStarted(state, period, round)) return null;
  const inRound = new Map((round.table || []).map((r) => [r.uid, r]));
  const num = (v) => Number(v) || 0;
  const before = (state.table || []).map((r) => {
    const x = inRound.get(r.uid) || {};
    return { uid: r.uid, pts: num(r.pts) - num(x.pts) };
  });
  // Build 51: both ends on points only — the places the table shows.
  const start = pointsPlaces(before);
  const now = pointsPlaces(state.table);
  const movement = new Map((state.table || []).map((r) => [r.uid, (start.get(r.uid)?.rank || 0) - (now.get(r.uid)?.rank || 0)]));
  return { period, movement };
}

/** A season row's arrow: against the round's start while it is open, else the server's. */
function seasonMovementOf(row, standing) {
  if (standing) return standing.movement.get(row.uid) ?? 0;
  return row.previousRank == null && row.movement === 0 ? 0 : row.movement;
}

/** The week table rows (PTS + movement against the previous settled kick-off window). */
/**
 * v1.10 E: a week no game of which has reached full time has no table yet —
 * nobody is "=1 on 0". True before the round starts, and while its first games
 * are still being played.
 */
function weekTablePending(round, state, period) {
  if (!state) return false;
  if (!round) return !roundStarted(state, period, null);
  if (period == null) return false;
  if (round.error) return false;
  const ids = roundIds(round);
  return !ids.some((id) => { const f = fixtureById(id); return f && matchweekRowState(f) === "settled"; })
    && !(round.table || []).some((r) => Number(r.pts) > 0);
}

function weekTableD(round, code, period, state = null) {
  // Nothing at full time yet: the members, alphabetically, with no place or points.
  if (weekTablePending(round, state, period)) {
    return [...(state.table || [])].sort((a, b) => a.nick.localeCompare(b.nick))
      .map((row) => tableRowD({ pos: "–", nick: row.nick, uid: row.uid, mv: "", pts: "–", leader: false })).join("");
  }
  if (!round || round.error) {
    const waiting = !round && API && !offline && !resultsRoundDone.has(`${code}:${period}`);
    if (waiting) return pulsingStatus("Loading…");
    // Build 46 · 32: online and the read failed — say so, with Retry.
    if (!offline && roundLoadFailed.has(`${code}:${period}`)) {
      return `<p class="empty-d" role="status">Couldn't load this table · <button type="button" class="link-d" data-load-retry>Retry</button></p>`;
    }
    return `<p class="empty-d">This table isn't on this phone yet. It updates when you're back online.</p>`;
  }
  const table = round.table || [];
  const ranks = weeklyRanks(table);
  const movement = weeklyMovement(table, round.reveal, slateIdsOf(round));
  const awards = new Map((round.complete ? round.podium || [] : []).map((entry) => [entry.uid, entry.place]));
  const top = Math.max(0, ...table.map((r) => r.pts));
  return table.map((row, index) => {
    const rank = ranks.get(row.uid) ?? index + 1;
    const tied = table.filter((o) => o.pts === row.pts).length > 1;
    const medal = awards.has(row.uid) ? ` ${PLACE_EMOJI[awards.get(row.uid)]}` : "";
    const mv = movement.has(row.uid) ? movement.get(row.uid) : 0;
    return tableRowD({ pos: placeText(rank, tied, { short: true }), nick: `${row.nick}${medal}`, uid: row.uid, mv: movementD(typeof mv === "number" ? mv : 0), pts: row.pts, leader: top > 0 && row.pts === top });
  }).join("");
}

function tableRowD({ pos, nick, uid: rowUid, mv, pts, leader }) {
  const you = rowUid === uid();
  return `<div class="tr-d${you ? " is-you" : ""}${leader ? " is-leader" : ""}" role="row">
    <span class="tr-pos" role="cell">${escapeHTML(pos)}</span><span class="tr-name" role="cell">${escapeHTML(nick)}${you ? `<span class="sr-only"> (you)</span>` : ""}</span>
    <span class="tr-mv" role="cell">${mv}</span><span class="tr-pts" role="cell">${pts}</span>
  </div>`;
}

function seasonTableD(state) {
  const table = state.table || [];
  const top = Math.max(0, ...table.map((r) => r.pts));
  // Build 49: while a round is open, the arrows are against its start.
  const standing = typeof seasonStanding === "function" ? seasonStanding(state) : null;
  // Build 51: rows in the server's order; places on points only — 48, 48, 15 is =1, =1, 3.
  const places = pointsPlaces(table);
  return table.map((row) => tableRowD({
    pos: placeText(places.get(row.uid).rank, places.get(row.uid).tied, { short: true }),
    nick: row.nick, uid: row.uid, mv: movementD(standing ? seasonMovementOf(row, standing) : (row.previousRank == null && row.movement === 0 ? 0 : row.movement)), pts: row.pts,
    leader: top > 0 && (Number(row.pts) || 0) === top,
  })).join("");
}

/** The first round this league will settle: "Sat 6 Dec". */
function firstRoundEnds(state) {
  const ids = (state.lineupFixtureIds || []).length ? lineupIdsFor(state, state.currentPeriod) : [];
  const last = ids.map((id) => Date.parse(fixtureById(id)?.startAt)).filter(Number.isFinite).sort((a, b) => b - a)[0];
  return last ? dayDate(last) : null;
}

/** "🏆 No trophies yet …": the empty cabinet, also under a brand-new league's table. */
function cabinetEmptyD(state) {
  const slots = isSlotKey(state.currentPeriod);
  const ends = firstRoundEnds(state);
  return `<div class="cabinet-empty-d" role="status">🏆 <b>No trophies yet.</b> Win a ${slots ? "round" : "weekly"} podium to earn one.${ends ? ` Your first ${slots ? "round" : "week"} ends ${escapeHTML(ends)}.` : ""}</div>`;
}

function cabinetD(state) {
  const rows = state.cabinetTable || [];
  const slots = isSlotKey(state.currentPeriod);
  if (!rows.some((r) => r.podiums > 0)) return cabinetEmptyD(state);
  const dash = (n) => (n ? n : "–");
  const leaderKey = (r) => `${r.gold}/${r.silver}/${r.bronze}`;
  const top = leaderKey(rows[0]);
  return `<div class="cab-d" role="table" aria-label="Trophy cabinet">
    <div class="cab-head" role="row"><span class="tr-pos"></span><span class="tr-name" role="columnheader">PLAYER</span><span class="tr-mv"><span class="sr-only">Movement</span></span>
      <span class="cab-n" role="columnheader" aria-label="Golds">🏆</span><span class="cab-n" role="columnheader" aria-label="Silvers">🥈</span><span class="cab-n" role="columnheader" aria-label="Bronzes">🥉</span><span class="cab-p" role="columnheader">PODIUMS</span></div>
    ${rows.map((r) => `<div class="tr-d${r.uid === uid() ? " is-you" : ""}${leaderKey(r) === top && r.podiums ? " is-leader" : ""}" role="row">
      <span class="tr-pos" role="cell">${placeText(r.rank, r.tied, { short: true })}</span><span class="tr-name" role="cell">${escapeHTML(r.nick)}${r.uid === uid() ? `<span class="sr-only"> (you)</span>` : ""}</span>
      <span class="tr-mv" role="cell">${movementD(r.movement)}</span>
      <span class="cab-n" role="cell" aria-label="${r.gold} gold">${dash(r.gold)}</span><span class="cab-n" role="cell" aria-label="${r.silver} silver">${dash(r.silver)}</span><span class="cab-n" role="cell" aria-label="${r.bronze} bronze">${dash(r.bronze)}</span>
      <span class="cab-p" role="cell">${dash(r.podiums)}</span></div>`).join("")}
  </div>`;
}

/** Season place, its arrow underneath. */
function seasonPlaceD(state) {
  const row = (state.table || []).find((r) => r.uid === uid());
  if (!row) return { place: "–", mv: "" };
  // Build 49: the season table's own place (the server's rank), "=" where shared.
  return { place: seasonPlaceOf(state.table, uid()).text, mv: movementD(row.previousRank == null && row.movement === 0 ? null : row.movement, { size: " is-small" }) };
}

function leagueSliceD(state) {
  const code = state.code;
  // 1.12.2 · B3: the round's games and who's in, for every member (its "Edit line-up" stays the admin's).
  if (adminLiveOpen && adminLiveOpen.code === code) return adminLiveView(state);
  // 1.11 (build 47): Week complete — the podium — stands on League now.
  if (roundCompleteOpen != null && (typeof podiumFrom === "undefined" || podiumFrom !== "picks")) return roundCompleteView(state, roundCompleteOpen);
  // Build 49: a settled week's played cards, read-only, from "Week N games ›".
  if (typeof weekGamesOpen !== "undefined" && weekGamesOpen && weekGamesOpen.code === code) return weekGamesView(state, weekGamesOpen.period);
  const isAdmin = state.owner === uid();
  const current = state.currentPeriod;
  const period = leagueRoundPeriod(state);
  const isCurrent = String(period) === String(current);
  const round = period == null ? null : cachedRoundState(code, period);
  if (period != null && !round) requestResultsRound(code, period);
  const started = period != null && roundStarted(state, period, round);
  const ids = current == null ? [] : lineupIdsFor(state, current);
  const made = ids.filter((id) => picks[id]).length;
  const next = nextLockOf(ids.map((id) => fixtureById(id)));
  const unit = isSlotKey(current) ? "ROUND" : "WEEK";
  const prev = previousPeriod(current, state);
  const prevRound = prev == null ? null : cachedRoundState(code, prev);
  // v1.10 P2: the your-week bar reports the last settled round until the next kicks off.
  if (prev != null && !prevRound) requestResultsRound(code, prev);
  const curRound = current == null ? null : cachedRoundState(code, current);
  const live = current != null && roundStarted(state, current, curRound) && !roundSettled(curRound);
  // Build 55: no your-week bar on League in any state — your place is your
  // highlighted row in the table. (My Picks' YOUR WEEK strip is separate.)
  // v1.10 P2: once the round has kicked off, mates' picks are a tap away.
  const pill = (key, text) => `<button type="button" class="board-pill${leagueBoard === key ? " is-on" : ""}" data-board="${key}" aria-pressed="${leagueBoard === key}">${text}</button>`;
  const roundLabel = period == null ? "" : `${roundNameD(state, period)} · ${isCurrent ? (started ? (roundSettled(round) ? "settled" : "as it stands") : `this ${unit.toLowerCase()}`) : "settled"}`;
  const canPrev = period != null && previousPeriod(period, state) != null;
  const nav = leagueBoard === "week" && period != null
    ? `<div class="round-nav-d"><button type="button" class="round-nav-btn" data-league-round="prev" ${canPrev ? "" : "disabled"} aria-label="Previous ${unit.toLowerCase()}">‹</button>
        <span class="round-nav-label">${escapeHTML(roundLabel)}</span>
        <button type="button" class="round-nav-btn" data-league-round="next" ${isCurrent ? "disabled" : ""} aria-label="Next ${unit.toLowerCase()}">›</button></div>` : "";
  // Build 51: the Season view while a round is open says so in the table's name (the
  // header's gold AS IT STANDS badge is the visible one; the in-table chip is gone).
  const seasonOpen = leagueBoard === "season" && typeof seasonStanding === "function" ? seasonStanding(state) : null;
  const body = leagueBoard === "cabinet" ? cabinetD(state)
    : `<div class="tr-headings" aria-hidden="true"><span class="tr-head-label">${leagueBoard === "season" || !weekTablePending(round, state, period) ? `<span class="tr-updated">Updated at full time</span>` : ""}</span><span class="tr-mv"></span><span class="tr-pts">PTS</span></div>

       <div class="tr-list" role="table" aria-label="${leagueBoard === "season" ? (seasonOpen ? "Season table, as it stands. Arrows since the round began" : "Season table") : escapeHTML(`${roundLabel} table`)}">${leagueBoard === "season" ? seasonTableD(state) : weekTableD(round, code, period, state)}</div>`;
  // 1.12.1 b70: a week with no full time yet shows its members with '–' and no note.
  // 1.11 (build 47): the podium's door, under the week's table once that week has
  // settled. Build 49: beside it, "Week N games ›" — that week's played cards.
  const shortName = period == null ? "" : podiumShortName(period, roundNameD(state, period));
  const podiumLink = leagueBoard === "week" && period != null && roundSettled(round)
    ? `<div class="past-week-links"><button type="button" class="podium-link-d is-board" data-round-complete="${escapeHTML(String(period))}" aria-label="${escapeHTML(`${roundNameD(state, period).split(" · ")[0]} podium`)}"><span aria-hidden="true">🏆 ${escapeHTML(shortName)} podium ›</span></button><button type="button" class="week-games-link" data-week-games="${escapeHTML(String(period))}" aria-label="${escapeHTML(`${roundNameD(state, period).split(" · ")[0]} games: everyone's picks and points`)}"><span aria-hidden="true">${escapeHTML(shortName)} games ›</span></button></div>` : "";
  // v1.10 F: the admin's round, as one big door — "Pick games for Week 14"
  // (with when Prem Oracle picks instead), or "Week 14 is live ›".
  // v1.12.1 build 69 · B: one status bar (it replaces "Set the games", "Week N is live ›",
  // "N of N picked ✓", "Pick N more games" and "See mates' picks ›" here).
  // 1.12.2 · B3 (approved): "👥 Who's in · every game ›" under the bar, for every member, once the round has its games.
  const statusModel = footballStatusModel(state, { ids, made, isAdmin });
  if (statusModel && ids.length && state.currentSlate && statusModel.kind !== "wait" && statusModel.kind !== "set") {
    statusModel.whos = { attrs: `data-admin-live="${escapeHTML(String(state.currentPeriod))}"` };
  }
  const statusBar = leagueStatusBarD(statusModel);
  // v1.10 F: a league of one — say so, and offer the invite.
  const lonely = memberCountOf(state) <= 1 && leagueBoard !== "cabinet"
    ? `<button type="button" class="lonely-d" data-share-league="${escapeHTML(code)}">Just you so far · invite mates ›</button>${cabinetEmptyD(state)}` : "";
  return `${lockBarD(next, { whosFrom: "league", code })}
    <div class="league-d">
      ${statusBar}
      ${isAdmin ? adminRoundControls(state) : ""}
      <div class="board-d">
        <div class="board-pills">${pill("week", isSlotKey(current) ? "This round" : "This week")}${pill("season", "Season")}${pill("cabinet", '<span class="pill-cup">🏆</span> Cabinet')}
<button type="button" class="board-share" data-share-board="${leagueBoard}" aria-label="Share this table"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v7h14v-7"/></svg><span class="board-share-word">Share</span></button></div>
        ${nav}
        <div class="board-body">${body}
        ${lonely}
        ${podiumLink}</div>
        <div class="invite-row-d"><button type="button" class="invite-pill-d" data-share-league="${escapeHTML(code)}" data-invite-copy="${escapeHTML(code)}" aria-label="${escapeHTML(`Invite mates to ${state.name || "this league"}. Code ${String(code ?? "").split("").join(" ")}. Touch and hold to copy the code`)}"><span class="invite-pill-icon" aria-hidden="true">⇧</span><span aria-hidden="true"><span class="invite-word">Invite · </span><b>${escapeHTML(code)}</b></span></button><button type="button" class="ghost-pill foot-pill" data-manage-settings aria-label="Manage leagues">⚙ Manage</button><button type="button" class="ghost-pill foot-pill" data-create-own aria-label="New league">＋ New</button></div>
      </div>
    </div>`;
}

/**
 * Build 55 · League's invite row (leagueSliceD): ONE green pill, "⇧ Invite ·
 * CODE" — tap: the share sheet with the invite link and code, as "Share link"
 * did; touch and hold: copies the code — then "＋ New league" at the far right.
 */

/** Hold this long on the invite pill to copy its code instead of sharing. */
const INVITE_HOLD_MS = 500;
let invitePress = null;          // { code, at, x, y }
let inviteCopiedAt = 0;          // the click that follows a copy is swallowed

function inviteCopy(code) {
  const done = () => { setFlash(`Invite code ${code} copied`); render(); };
  try {
    const p = navigator.clipboard?.writeText(code);
    if (p && p.then) p.then(done, () => { setFlash(`Invite code: ${code}`); render(); });
    else { setFlash(`Invite code: ${code}`); render(); }
  } catch { setFlash(`Invite code: ${code}`); render(); }
}

document.addEventListener("pointerdown", (event) => {
  const pill = event.target.closest?.("[data-invite-copy]");
  invitePress = pill ? { code: pill.dataset.inviteCopy, at: Date.now(), x: event.clientX, y: event.clientY } : null;
}, true);
document.addEventListener("pointercancel", () => { invitePress = null; }, true);
document.addEventListener("pointerup", (event) => {
  const press = invitePress;
  invitePress = null;
  if (!press || !event.target.closest?.("[data-invite-copy]")) return;
  if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) return;   // a scroll, not a hold
  if (Date.now() - press.at < INVITE_HOLD_MS) return;                                // a tap: share
  inviteCopiedAt = Date.now();
  inviteCopy(press.code);                                                            // inside the gesture
}, true);
// Capture phase: the click a hold ends in copies, it does not also share.
document.addEventListener("click", (event) => {
  if (inviteCopiedAt && Date.now() - inviteCopiedAt < 800 && event.target.closest?.("[data-invite-copy]")) {
    inviteCopiedAt = 0;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}, true);
document.addEventListener("contextmenu", (event) => { if (event.target.closest?.("[data-invite-copy]")) event.preventDefault(); }, true);


/**
 * The admin's controls, unchanged in what they do: the current round's
 * (pick, or edit until the first kick-off) and, in a round-slot league, a way
 * into every other open round still waiting for its games.
 */
function adminRoundControls(state) {
  const others = (state.openSlots || []).filter((slot) => String(slot.period) !== String(state.currentPeriod) && !slot.published && !slot.locked);
  return `${others.map((slot) =>
    `<button class="secondary wide host-slate-banner" type="button" data-open-picker="${escapeHTML(slot.period)}">Set the games for ${escapeHTML(slot.label || roundNameD(state, slot.period))}</button>`).join("")}`;
}

// --- v1.10 F · the admin's round ---------------------------------------------

/** Which admin round screen is open: { code, period } or null ("Week 14 is live"). */
let adminLiveOpen = null;

/** The games this round can be picked from: not started, not called off. */
function adminPoolFor(state, period) {
  const slot = (state.openSlots || []).find((x) => String(x.period) === String(period));
  if (slot?.fixtureIds?.length) return slot.fixtureIds.map((id) => fixtureById(id)).filter(Boolean);
  return fixtures.filter((f) => periodOfFixture(f) === String(period) && !["postponed", "cancelled", "abandoned"].includes(String(f.status || "").toLowerCase()));
}

/**
 * What the admin is told about a round still waiting for its games: its name,
 * its days, the usual count, and when Prem Oracle deals a random N instead
 * (the worker's fallback: a day before the round's first kick-off).
 */
function adminPickModel(state, period) {
  const pool = adminPoolFor(state, period);
  const kicks = pool.map((f) => Date.parse(f.startAt)).filter(Number.isFinite).sort((a, b) => a - b);
  if (!kicks.length) return null;
  const slot = (state.openSlots || []).find((x) => String(x.period) === String(period));
  const deadline = Date.parse(slot?.autoPickAt) || kicks[0] - 24 * 3600e3;
  // v1.10 P1: ONE number for "you usually pick" and "a random N": what the
  // worker's fallback would actually deal (the league's count, capped by the
  // games available), as the worker reports it.
  const count = adminAutoPickCount(state, period, pool.length);
  const first = dayDate(kicks[0]);
  const last = dayDate(kicks[kicks.length - 1]);
  const [d1, m1] = [first.split(" ").slice(0, 2).join(" "), first.split(" ")[2]];
  const days = first === last ? first : m1 === last.split(" ")[2] ? `${d1} – ${last}` : `${first} – ${last}`;
  return { name: roundNameD(state, period).split(" · ")[0], days, usual: count, count, deadline, poolSize: pool.length, draft: adminSavedDraft(state, period, pool), firstKick: kicks[0], lastKick: kicks[kicks.length - 1] };
}

/**
 * How many games Prem Oracle deals if the admin doesn't pick: the worker's own
 * figure for this period (slot or current period). An older worker without it
 * gets the same rule worked out here: the league's count, capped by the pool.
 */
function adminAutoPickCount(state, period, poolSize) {
  const slot = (state?.openSlots || []).find((x) => String(x.period) === String(period));
  if (Number.isFinite(slot?.autoPickCount) && slot.autoPickCount > 0) return slot.autoPickCount;
  if (String(state?.currentPeriod) === String(period) && Number.isFinite(state?.autoPickCount) && state.autoPickCount > 0) return state.autoPickCount;
  const setCount = state?.weeklyRule?.count ?? state?.fixtureLimit ?? DEFAULT_FIXTURE_COUNT;
  return Math.max(1, Math.min(setCount, slot?.poolSize || poolSize || setCount));
}

/**
 * v1.10 final · the admin's saved, unpublished draft for this round, when the
 * worker's fallback would publish it: non-empty, and with at least one of its
 * games still in the pool (the fallback re-validates; an empty or dead draft
 * is never published — the dice deal instead). Else null.
 */
function adminSavedDraft(state, period, pool) {
  const round = cachedRoundState(state.code, period);
  const draft = (String(state.currentPeriod) === String(period) ? state.currentDraft : null)
    || (round && !round.error ? round.draft : null);
  if (!draft || draft.status !== "draft" || String(draft.period ?? period) !== String(period)) return null;
  const live = new Set((pool || []).map((f) => String(f.id)));
  const ids = (draft.fixtureIds || []).map(String).filter((id) => live.has(id));
  return ids.length ? { ...draft, liveCount: ids.length } : null;
}

/** The admin's door on the League tab: pick the games, or the round is live. */
/**
 * v1.12.1 build 69 · B: ONE League status bar, football and darts — the same
 * component and the same states; only the colours and the nouns differ
 * (football "Week N's games", darts "Day N's matches"). By priority:
 *   set    not set yet (football only): the admin's solid "Set Week N's games ›"
 *   wait   …for a member: grey "Waiting for <admin> to set Week N" (not a button)
 *   picks  open, your picks missing: solid "Make your picks ›" → My Picks
 *   done   open, all picked: OUTLINED "Week N is live ✓" → My Picks
 *   mates  under way (locked / in play), nothing owed: solid "See mates' picks ›"
 * and, for the admin in picks / done until the cut-off, a small "Edit … · until"
 * link under the bar to the picker. `m` = { sport, kind, main, sub, attrs, aria, edit }.
 */
function leagueStatusBarD(m) {
  if (!m) return "";
  const cls = `lsb is-${m.sport} lsb-${m.kind}`;
  const inner = `<span class="lsb-main">${escapeHTML(m.main)}</span>${m.sub ? `<span class="lsb-sub">${escapeHTML(m.sub)}</span>` : ""}`;
  const bar = m.kind === "wait"
    ? `<div class="${cls}" role="status">${inner}</div>`
    : `<button type="button" class="${cls}" ${m.attrs}${m.aria ? ` aria-label="${escapeHTML(m.aria)}"` : ""}>${inner}</button>`;
  // 1.12.2 build 73 (Adam): ONE links row under the bar, football and darts. The admin:
  // "✎ Edit games · until Sat 12:30" | "👥 Who's in ›", a thin divider between; a
  // member: "👥 Who's in · every game ›" (darts: "every match"), centred. Where the
  // row doesn't fit (320pt), "· until …" goes (fitLeagueLinks).
  const e = m.edit;
  const edit = e ? `<button type="button" class="lsb-edit is-${m.sport}" ${e.attrs} aria-label="${escapeHTML(`${e.label}${e.until ? ` ${e.until}` : ""}`)}"><span aria-hidden="true">✎ ${escapeHTML(e.label)}${e.until ? `<span class="lsb-until"> · ${escapeHTML(e.until)}</span>` : ""}</span></button>` : "";
  // 1.12.2 · B3: every member's way to Who's in for any game of the round.
  const noun = m.sport === "darts" ? "every match" : "every game";
  const whos = m.whos ? `<button type="button" class="lsb-whos is-${m.sport}" ${m.whos.attrs} aria-label="${escapeHTML(`Who's in, ${noun}`)}"><span aria-hidden="true">${escapeHTML(e ? "👥 Who's in ›" : `👥 Who's in · ${noun} ›`)}</span></button>` : "";
  const links = e || m.whos ? `<div class="lsb-links${e && m.whos ? " is-two" : ""}">${edit}${e && m.whos ? `<span class="lsb-div" aria-hidden="true"></span>` : ""}${whos}</div>` : "";
  return `<div class="lsb-wrap">${bar}${links}</div>`;
}

/** Build 73: a links row too wide for the phone (320pt) drops its "· until …". */
let leagueLinksFontHook = false;
function fitLeagueLinks() {
  if (typeof document === "undefined") return;
  if (!leagueLinksFontHook && document.fonts?.ready) { leagueLinksFontHook = true; document.fonts.ready.then(() => fitLeagueLinks(), () => {}); }
  document.querySelectorAll(".lsb-links").forEach((row) => {
    row.classList.remove("is-tight");
    // A link cut short (its "…") or the row itself overflowing: drop "· until …".
    const over = (el) => el.scrollWidth > el.clientWidth + 1;
    if (over(row) || [...row.children].some(over)) row.classList.add("is-tight");
  });
}

/** Football's model for the League status bar (leagueStatusBarD). */
/** 1.12.2 · B1: the Football card's next action on Home — the League status bar's own words. */
function footballHomeAction() {
  const state = leagueState?.code === activeLeague ? leagueState : leagueStates?.[activeLeague];
  if (!state || state.error || state.currentPeriod == null) return null;
  const ids = lineupIdsFor(state, state.currentPeriod);
  try { return footballStatusModel(state, { ids, made: ids.filter((id) => picks[id]).length, isAdmin: state.owner === uid() }); } catch { return null; }
}

function footballStatusModel(state, { ids, made, isAdmin }) {
  const period = state.currentPeriod;
  if (period == null) return null;
  const name = roundNameD(state, period).split(" · ")[0];
  const p = escapeHTML(String(period));
  const slate = state.currentSlate;
  if (!slate) {
    if (isAdmin) {
      const m = adminPickModel(state, period);
      if (!m) return null;
      // "before" the real deadline: when Prem Oracle sets them instead (a day before the first kick-off).
      return { sport: "football", kind: "set", main: `Set ${name}'s games ›`, sub: `Admin · before ${dayTime(m.deadline)}`, attrs: `data-open-picker="${p}"` };
    }
    const admin = (state.table || []).find((r) => r.uid === state.owner)?.nick || "your admin";
    return { sport: "football", kind: "wait", main: `Waiting for ${admin} to set ${name}` };
  }
  if (!ids.length) return null;
  const now = Date.now();
  const games = ids.map((id) => fixtureById(id)).filter(Boolean);
  const starts = games.map((f) => Date.parse(f.startAt)).filter(Number.isFinite);
  const missing = games.filter((f) => !picks[f.id] && !(Date.parse(f.startAt) <= now));
  const kicked = starts.filter((t) => t <= now);
  const firstKick = starts.length ? Math.min(...starts) : null;
  // The admin may change the games until the first kick-off (the live view's rule).
  const edit = isAdmin && !slateLocked(slate) && firstKick != null && firstKick > now
    ? { label: "Edit games", until: `until ${dayTime(firstKick)}`, attrs: `data-open-picker="${p}" data-amend="1"` } : null;
  if (missing.length) {
    return { sport: "football", kind: "picks", main: "Make your picks ›", sub: `${name} · ${made} of ${ids.length} picked`, attrs: `data-pick-more="${p}"`, edit };
  }
  // This week's done, but another open round (a midweek one) still owes picks: that round.
  const owed = typeof unpickedFor === "function" ? unpickedFor(state.code) : [];
  if (owed.length) {
    const first = nextLockOf(owed) || owed[0];
    const other = state.mixed ? mixedPeriodOf(first) : first?.matchday == null ? null : String(first.matchday);
    if (other != null && String(other) !== String(period)) {
      const oIds = lineupIdsFor(state, other);
      const oName = roundNameD(state, other).split(" · ")[0];
      return { sport: "football", kind: "picks", main: "Make your picks ›", sub: `${oName} · ${oIds.filter((id) => picks[id]).length} of ${oIds.length || owed.length} picked`,
        attrs: `data-pick-more="${escapeHTML(String(other))}"`, edit };
    }
  }
  if (kicked.length) {
    // 1.12.3 · 2: the week's Mates' picks screen (every locked game, everyone's pick), not one kick-off's reveal.
    if (!cachedRoundState(state.code, period)) requestResultsRound(state.code, period);   // the tap finds it here
    return { sport: "football", kind: "mates", main: "See mates' picks ›", sub: `${name} · as it stands`, attrs: `data-mates-picks="${p}"` };
  }
  const next = games.map((f) => Date.parse(f.startAt)).filter((t) => t > now).sort((a, b) => a - b)[0];
  return { sport: "football", kind: "done", main: `${name} is live ✓`, sub: `All ${ids.length} picked${next ? ` · change until ${dayTime(next)}` : ""}`,
    attrs: `data-pick-more="${p}"`, aria: `${name} is live. All ${ids.length} picked. Open My Picks`, edit };
}

// --- 1.12.3 · 2: Mates' picks ---------------------------------------------------
//
// "See mates' picks ›" opens the week's games on one screen, standing on My Picks
// ("‹ My Picks"): every game that has locked, stacked, with everyone's pick (the
// mates' sheet's rows: you highlighted), the result and points once settled; a
// game still to lock says "Picks hidden until <time>" and shows nothing. Fed by
// the round's own reveal (/round), which the server fills per game only once that
// game has locked, so nothing can show early. All members, never "+N more".

/** { code, period } while Mates' picks is open, else null. */
let matesPicksOpen = null;
/** When each round was last re-read for a lock that has passed (bounded re-reads). */
const matesPicksReread = new Map();

/** Reads the round again now (requestResultsRound reads each round once a session). */
const matesPicksFlights = new Set();
function refreshMatesRound(code, period) {
  const key = `${code}:${period}`;
  if (!API || matesPicksFlights.has(key)) return;
  matesPicksFlights.add(key);
  loadMatchdayRound(code, period).catch(() => null).finally(() => { matesPicksFlights.delete(key); resultsRoundDone.add(key); render(); });
}

function openMatesPicks(code, period) {
  matchdayScreen = null;
  whosIn = null;
  resultsSheetId = null;
  weekGamesOpen = null;
  roundCompleteOpen = null;
  adminLiveOpen = null;
  matesPicksOpen = { code, period: String(period) };
  matesPicksReread.set(`${code}:${period}`, Date.now());
  refreshMatesRound(code, period);   // fresh: a lock since the last read reveals more
  if (normaliseView(currentView) !== "picks") navigateToView("picks");
  else render({ scrollTop: true });
}

function closeMatesPicks() {
  matesPicksOpen = null;
  render({ scrollTop: true });
}

/** One game's card: its picks once locked, else when they show. */
function matesPicksGameD(fixture, entry, now) {
  const lockMs = Date.parse(entry?.lockAt || fixture.startAt);
  const revealed = !!entry?.revealed && Array.isArray(entry.picks);
  const settled = matchweekRowState(fixture) === "settled";
  const actual = settled ? finalScore(fixture) : null;
  const voidLike = !!entry?.voided || /^(postponed|cancelled|void)/i.test(String(fixture.status || ""));
  const vs = `${fixture.player1} v ${fixture.player2}`;
  const head = `<div class="mp-head">${crestD(fixture.player1, 34)}<b class="mp-score">${actual ? `${actual[0]}-${actual[1]}` : "v"}</b>${crestD(fixture.player2, 34)}<span class="mp-when">${
    escapeHTML(actual ? "FT" : voidLike ? "Void" : revealed ? (Number.isFinite(lockMs) ? `Locked ${dayTime(lockMs)}` : "Locked") : Number.isFinite(lockMs) ? dayTime(lockMs) : "")}</span></div>`;
  if (!revealed) {
    const passed = Number.isFinite(lockMs) && lockMs <= now;
    const line = voidLike ? "Doesn't count · no picks shown"
      : passed ? "Picks revealing…" : `Picks hidden until ${Number.isFinite(lockMs) ? dayTime(lockMs) : "kick-off"}`;
    return `<section class="mp-game is-hidden" aria-label="${escapeHTML(`${vs}. ${line}`)}">${head}<p class="mp-hidden">🔒 ${escapeHTML(line)}</p></section>`;
  }
  const rows = scoredPickRows(entry, fixture);
  // Until there's a result (no points to rank by), your row leads, then by name.
  if (!actual) rows.sort((a, b) => (b.you - a.you) || String(a.nick).localeCompare(String(b.nick)));
  const sum = actual ? pickPointsSummary(rows) : `${rows.filter((r) => !r.none).length} of ${rows.length} picked`;
  return `<section class="mp-game" aria-label="${escapeHTML(`${vs}: everyone's picks`)}">${head}
    <div class="sheet-d-sumrow mp-sumrow"><p class="sheet-d-sum">${escapeHTML(sum)}</p><span class="sheet-d-tag">${actual ? "PICKS &amp; POINTS" : "EVERYONE'S PICKS"}</span></div>
    <div class="sheet-d-list mp-list">${rows.length ? rows.map((r) => `<div class="sheet-d-row${r.you ? " is-you" : ""}"><span class="sheet-d-name">${escapeHTML(r.you ? `${r.nick} (you)` : r.nick)}</span><span class="sheet-d-pick">${escapeHTML(r.pick)}</span><span class="sheet-d-pts">${r.pts == null ? "" : r.none && actual ? `<span class="pick-pill pick-pill-none">0</span>` : r.none ? "" : pointsBadge(r.pts, { exact: !!r.exact, short: true })}</span></div>`).join("")
      : `<p class="empty-d">Just you in this league.</p>`}</div>
  </section>`;
}

function matesPicksView() {
  const { code, period } = matesPicksOpen;
  const state = leagueStateFor(code);
  if (!state) return pulsingStatus("Loading…");
  const label = roundNameD(state, period).split(" · ")[0];
  const round = cachedRoundState(code, period);
  const key = `${code}:${period}`;
  if (!round || round.error) {
    if (!round && !resultsRoundDone.has(key)) refreshMatesRound(code, period);
    return !round && API && !offline && (matesPicksFlights.has(key) || !resultsRoundDone.has(key)) ? pulsingStatus("Loading picks…") : loadFailedD(`Couldn't load ${label}'s picks`);
  }
  const now = Date.now();
  const fromRound = roundIds(round).map(String);
  const ids = fromRound.length ? fromRound : lineupIdsFor(state, period).map(String);
  const games = ids.map((id) => ({ fixture: fixtureById(id), entry: (round.reveal || []).find((e) => String(e.id) === id) }))
    .filter((g) => g.fixture)
    .sort((a, b) => (Date.parse(a.fixture.startAt) || 0) - (Date.parse(b.fixture.startAt) || 0));
  // A lock that has passed since this copy was read: read the round again (at most every 20 s).
  const stale = games.some((g) => !g.entry?.revealed && Date.parse(g.entry?.lockAt || g.fixture.startAt) <= now);
  if (stale && now - (matesPicksReread.get(key) || 0) > 20e3) { matesPicksReread.set(key, now); refreshMatesRound(code, period); }
  const locked = games.filter((g) => g.entry?.revealed).length;
  const settled = roundSettled(round);
  return `<section class="mates-picks-d" aria-label="${escapeHTML(`${label}: mates' picks`)}">
    <p class="mp-top">${escapeHTML(`${label} · ${settled ? "settled" : "as it stands"} · ${locked} of ${games.length} ${games.length === 1 ? "game" : "games"} locked`)}</p>
    ${games.map((g) => matesPicksGameD(g.fixture, g.entry, now)).join("")}
  </section>`;
}

function adminRoundCta(state, live) {
  const period = state.currentPeriod;
  if (period == null || live) return "";
  const slate = state.currentSlate;
  if (!slate) {
    const m = adminPickModel(state, period);
    if (!m) return "";
    // Build 55/58: "Set the games for Week 15 · 8–14 Dec" (one centred line; see
    // adminPickButtonD). A league that has never published a round keeps
    // "Set your first matches".
    return `${leagueIsNew(state) ? adminFirstPickButtonD(period, m) : adminPickButtonD(state, period, m)}
      <p class="admin-deadline-d">${m.draft
        ? `Not published by <b>${escapeHTML(dayTime(m.deadline))}</b>? We'll publish your saved draft.`
        : `Not picked by <b>${escapeHTML(dayTime(m.deadline))}</b>? We'll pick a random ${m.count} for you.`}</p>`;
  }
  const name = roundNameD(state, period).split(" · ")[0];
  return `<button type="button" class="cta-d cta-one admin-live-cta" data-admin-live="${escapeHTML(String(period))}"><span class="cta-d-main">${escapeHTML(name)} is live ›</span></button>`;
}

/**
 * Build 55 · the admin's "Set the games" button (build 58 wording), the same on League and My
 * Picks: "Set the games for Week 15 · 8–14 Dec", always ONE centred line.
 * 16pt by default; fitPickGamesButtons() shrinks it to fit (13pt at least) and,
 * when even 13pt is too wide, swaps in the short label "Set Week 15 games ·
 * 8–14 Dec" (data-short).
 */
function pickGamesLabels(state, period, m = adminPickModel(state, period)) {
  const name = roundNameD(state, period).split(" · ")[0];
  const range = isWindowKey(period) ? weekDateRange(period) : m ? compactDayRange(m.firstKick, m.lastKick) : "";
  const tail = range ? ` · ${range}` : "";
  // Build 58: "Set the games for Week 15 · 8–14 Dec" / "Set Week 15 games · 8–14 Dec".
  return { full: `Set the games for ${name}${tail}`, short: `Set ${name} games${tail}` };
}

/** "8–14 Dec" / "29 Nov – 5 Dec" / "13 Dec", from two kick-offs (UK dates). */
function compactDayRange(a, b) {
  if (!Number.isFinite(a)) return "";
  const dm = (ms) => dayDate(ms).split(" ").slice(1);       // ["8", "Dec"]
  const [d1, m1] = dm(a);
  const [d2, m2] = Number.isFinite(b) ? dm(b) : [d1, m1];
  if (d1 === d2 && m1 === m2) return `${d1} ${m1}`;
  return m1 === m2 ? `${d1}–${d2} ${m1}` : `${d1} ${m1} – ${d2} ${m2}`;
}

function adminPickButtonD(state, period, m = adminPickModel(state, period)) {
  const { full, short } = pickGamesLabels(state, period, m);
  return `<button type="button" class="cta-d cta-one admin-pick-d pick-games-d" data-open-picker="${escapeHTML(String(period))}" aria-label="${escapeHTML(full)}"><span class="cta-d-main" aria-hidden="true" data-full="${escapeHTML(full)}" data-short="${escapeHTML(short)}">${escapeHTML(full)}</span></button>`;
}

function adminFirstPickButtonD(period, m) {
  const words = "Set your first matches";
  return `<button type="button" class="cta-d cta-one admin-pick-d" data-open-picker="${escapeHTML(String(period))}" aria-label="${escapeHTML(`${words}, ${m.days}`)}"><span class="cta-d-main" aria-hidden="true">${escapeHTML(words)}</span></button>`;
}

const PICK_GAMES_MAX_PX = 16;
const PICK_GAMES_MIN_PX = 13;

/**
 * One line, centred, never "…": 16pt down to 13pt, then the short label.
 * Build 59: ONE decision for League and My Picks. My Picks' button sits in the
 * host card, --pick-games-card-inset (its padding + border) narrower on each
 * side than League's, which spans the same column. So every button is fitted to
 * the card's room: League's subtracts the inset first. Same viewport, same room
 * → the same label and the same size on both tabs.
 */
function pickGamesCardInset() {
  try {
    const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--pick-games-card-inset"));
    return Number.isFinite(v) ? v : 16;
  } catch { return 16; }
}

function fitPickGamesButtons(root = document) {
  const inset = pickGamesCardInset();
  for (const label of root.querySelectorAll(".pick-games-d .cta-d-main[data-full]")) {
    const button = label.closest(".pick-games-d");
    if (!button || !button.clientWidth) continue;
    const cs = getComputedStyle(button);
    const own = button.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const room = own - (button.closest(".slate-notice-host") ? 0 : 2 * inset);
    const fits = () => label.scrollWidth <= room + 0.5;
    const tryText = (text) => {
      if (label.textContent !== text) label.textContent = text;
      for (let px = PICK_GAMES_MAX_PX; px >= PICK_GAMES_MIN_PX; px -= 0.5) {
        label.style.fontSize = `${px}px`;
        if (fits()) return true;
      }
      return false;
    };
    if (!tryText(label.dataset.full)) tryText(label.dataset.short);
  }
}

/** A league that has never published a round (the worker lists every published line-up). */
const leagueIsNew = (state) => !(state?.lineupFixtureIds || []).length;

/**
 * Build 41 · 10 · a player in someone else's league, every game of the round
 * picked: "6 of 6 picked ✓" (one line, 44px), a door to My Picks. Owed picks
 * keep "Pick N more games"; once the round is under way the mates' button
 * takes its place.
 */
function playerRoundCta(state, { ids, made, live }) {
  if (live || !ids.length || made < ids.length) return "";
  return `<button type="button" class="cta-d cta-one player-done-d" data-pick-more="${escapeHTML(String(state.currentPeriod ?? ""))}" aria-label="${escapeHTML(`${made} of ${ids.length} picked. Open My Picks`)}"><span class="cta-d-main" aria-hidden="true">${made} of ${ids.length} picked ✓</span></button>`;
}

/** "Week 14 is live": the published games, Edit line-up, and who's in so far. */
function adminLiveView(state) {
  const period = adminLiveOpen.period;
  const name = roundNameD(state, period).split(" · ")[0];
  const unit = isSlotKey(period) ? "round" : "week";
  const ids = lineupIdsFor(state, period);
  const games = ids.map((id) => fixtureById(id)).filter(Boolean).sort((a, b) => (Date.parse(a.startAt) || 0) - (Date.parse(b.startAt) || 0));
  const total = memberCountOf(state) || (state.table || []).length;
  const next = nextLockOf(games);
  const inn = next ? pickedUids(state, next.id).length : 0;
  const slate = String(period) === String(state.currentPeriod) ? state.currentSlate : null;
  const canEdit = state.owner === uid() && slate && !slateLocked(slate) && !(games[0] && Date.parse(games[0].startAt) <= Date.now());
  const auto = roundAutoPicked(state, period);
  const back = `<button type="button" class="whos-back" data-admin-live-close aria-label="Back to League"><span aria-hidden="true">‹ League</span></button>`;
  // 1.12.2 · B3: each game's "N/M in ›" opens its Who's in — any game, not just the next lock.
  const row = (f) => {
    const n = pickedUids(state, f.id).length;
    return `<li class="live-game"><span class="live-time">${escapeHTML(pickerKickoff(f))}</span><span class="live-teams">${crestD(f.player1, 34)}<em>v</em>${crestD(f.player2, 34)}</span>${competitionChip(f)}<span class="sr-only">${escapeHTML(`${f.player1} v ${f.player2}`)}</span>${total ? `<button type="button" class="live-in" data-whos-in="${escapeHTML(String(f.id))}" data-whos-from="round" data-whos-period="${escapeHTML(String(period))}" data-whos-in-league="${escapeHTML(state.code)}" aria-label="${escapeHTML(`${n} of ${total} in for ${f.player1} v ${f.player2}. See who's in`)}"><span aria-hidden="true">${n}/${total} in ›</span></button>` : ""}</li>`;
  };
  return `${lockBarD(next, { whosFrom: "round", code: state.code })}
    <section class="admin-live-d2" aria-label="${escapeHTML(`${name} is live`)}">
      ${back}
      <div class="live-hero"><span class="live-tick" aria-hidden="true">✓</span><div><div class="live-big">${escapeHTML(name)} is live</div><div class="live-sub">${games.length} ${games.length === 1 ? "game" : "games"} · ${total} ${total === 1 ? "player" : "players"}</div></div></div>
      ${auto ? `<p class="live-auto">🎲 Picked by Prem Oracle this ${unit}</p>` : ""}
      <div class="live-card">
        <div class="live-card-head"><span>THIS ${unit.toUpperCase()}'S GAMES · WHO'S IN</span>${canEdit ? `<button type="button" class="link-d" data-open-picker="${escapeHTML(String(period))}" data-amend="1">Edit line-up ›</button>` : ""}</div>
        <ul class="live-games">${games.map(row).join("")}</ul>
        ${canEdit ? `<p class="live-note">You can change these until the first kick-off</p>` : ""}
      </div>
      ${next ? `<div class="admin-live-d"><div class="admin-live-text"><div class="admin-live-big">${inn} of ${total} picked</div><div class="admin-live-sub">Hidden until each kick\u2011off</div></div>
        <button type="button" class="cta-d is-small" data-whos-in="${escapeHTML(String(next.id))}" data-whos-from="round" data-whos-period="${escapeHTML(String(period))}" data-whos-in-league="${escapeHTML(state.code)}" aria-label="${escapeHTML(`Who's in for ${next.player1} v ${next.player2}, ${name}`)}"><span class="cta-d-main" aria-hidden="true">Who's in ›</span></button></div>` : ""}
    </section>`;
}

/**
 * "Pick N more games": only while picks are missing, in any open round. It
 * names the round when that is not this one, gives the next of THOSE games'
 * locks, and opens My Picks on that round.
 */
function missingCta(state) {
  const missing = unpickedFor(state.code);
  if (!missing.length) return "";
  const first = nextLockOf(missing) || missing[0];
  const keyOf = (fixture) => (state.mixed ? mixedPeriodOf(fixture) : fixture.matchday == null ? null : String(fixture.matchday));
  const period = first ? keyOf(first) : null;
  const other = period != null && String(period) !== String(state.currentPeriod);
  const sub = [other ? roundNameD(state, period).split(" · ")[0] : "", first?.startAt ? `Next lock ${dayTime(Date.parse(first.startAt))}` : ""].filter(Boolean).join(" · ");
  // Build 41 · 9: kept compact — one line, 44px.
  return `<button type="button" class="cta-d cta-one is-owed" data-pick-more="${escapeHTML(period ?? "")}"><span class="cta-d-main">Pick ${missing.length} more ${missing.length === 1 ? "game" : "games"}</span>${
    sub ? `<span class="cta-d-sub">${escapeHTML(sub)}</span>` : ""}</button>`;
}

/** "Week 15 opens when Biggers picks the games · we'll ping you" */
function nextRoundLine(state) {
  const admin = (state.table || []).find((r) => r.uid === state.owner);
  const who = admin ? (admin.uid === uid() ? "you pick" : `${admin.nick} picks`) : "your admin picks";
  const nextPeriod = state.currentPeriod;
  const name = nextPeriod == null ? `The next ${isSlotKey(state.currentPeriod) ? "round" : "week"}` : roundNameD(state, nextPeriod);
  return `${name} opens when ${who} the games · we'll ping you`;
}

// --- Results -------------------------------------------------------------------

/** League (1.11; Results in 1.10): the round whose podium (Week complete) is open, or null. */
let roundCompleteOpen = null;
/** Build 47: where Week complete was opened — "league" (its link, an alert) or "picks" (the COMPLETE strip). */
let podiumFrom = "league";
/** Build 49: League's "Week N games ›" — { code, period } of the past week whose played cards are open, or null. */
let weekGamesOpen = null;
/** v1.10 P1: Week complete was opened by the player's own tap (the second ask's only door). */
let weekCompleteByTap = false;
let secondAskScheduled = false;

/**
 * v1.10 E · the podium's steps, from the round's table.
 *
 * THE TIE RULE (E2, option A): only medal places stand on the podium. A step
 * exists only for a medal the server actually awards (round.podium, the same
 * awards the Trophy cabinet counts), so a 4th, 5th or 6th never stands on one.
 * Competition ranking on points: 9-9-9-9 is one gold step for four; 9-9-7 is a
 * gold step for two and a bronze step, no silver; 9-7-7-6 is gold, a shared
 * silver and no bronze. Nobody on 0 is ever awarded, so nobody scored means no
 * steps. A league of two has at most gold and silver. Names on a shared step
 * keep the server's table order. Without an award list (an older cache) the
 * server's own rule is applied here, so the answer is the same.
 */
function podiumStepsD(table, podium, memberCount = (table || []).length, me = uid()) {
  const rows = [...(table || [])];
  if (!rows.length || Math.max(...rows.map((r) => Number(r.pts) || 0)) <= 0) return [];
  const awards = Array.isArray(podium) ? podium : podiumAwardsD(rows, memberCount);
  const order = new Map(rows.map((r, i) => [r.uid, i]));
  return ["gold", "silver", "bronze"].map((place, index) => {
    const won = awards.filter((p) => p.place === place)
      .sort((a, b) => (order.get(a.uid) ?? 1e9) - (order.get(b.uid) ?? 1e9));
    if (!won.length) return null;
    const people = won.map((p) => rows.find((r) => r.uid === p.uid) || p);
    const pts = Number(people[0].pts ?? won[0].pts) || 0;
    return {
      index, rank: index + 1, pts, place,
      medal: PLACE_EMOJI[place],
      shared: people.length > 1,
      label: String(index + 1),
      people: people.map((r) => ({ uid: r.uid, nick: r.nick, you: r.uid === me })),
      you: people.some((r) => r.uid === me),
    };
  }).filter(Boolean);
}

/** The server's podium rule (worker logic.js podiumFromTable), for a cache without one. */
function podiumAwardsD(rows, memberCount) {
  const places = Math.min(3, Math.max(1, memberCount || rows.length));
  return rows.flatMap((row) => {
    const pts = Number(row.pts) || 0;
    if (pts <= 0) return [];
    const rank = rows.filter((other) => (Number(other.pts) || 0) > pts).length + 1;
    return rank > places ? [] : [{ uid: row.uid, nick: row.nick, pts, place: ["gold", "silver", "bronze"][rank - 1] }];
  });
}

/** The steps left to right as a podium stands: 2nd · 1st · 3rd, missing ones skipped. */
function podiumOrderD(steps) {
  return [1, 0, 2].map((i) => steps.find((s) => s.index === i)).filter(Boolean);
}

/** What a step's name line says: up to three names one per line, or "Benaud +3". */
function podiumNamesD(step) {
  const names = step.people.map((p) => p.nick);
  if (names.length <= 3) return { lines: names, more: 0 };
  return { lines: [`${names[0]} +${names.length - 1}`], more: names.length - 1 };
}

/** The podium's spoken summary of one step. */
function podiumStepSpoken(step) {
  const who = step.people.map((p) => (p.you ? `${p.nick} (you)` : p.nick));
  const list = who.length <= 1 ? who.join("") : `${who.slice(0, -1).join(", ")} and ${who[who.length - 1]}`;
  const medal = step.place ? `, ${step.place} medal` : "";
  return `${step.shared ? "Joint " : ""}${ordinal(step.rank)}${medal}: ${list}, ${step.pts} points`;
}

/** v1.10 E: the round Week complete shows by default — the latest one settled. */
function latestCompletePeriod(state) {
  const current = state?.currentPeriod;
  if (current == null) return null;
  if (roundSettled(cachedRoundState(state.code, current))) return current;
  return previousPeriod(current, state) ?? current;
}

/** v1.10 E: which tied step's full list is open on Week complete, or null. */
let podiumListOpen = null;

/** "YOU FINISHED": where you came, your points, and the gap or the medal. */
function youFinishedModel(round, me = uid()) {
  const table = round?.table || [];
  const mine = table.find((r) => r.uid === me);
  if (!mine) return null;
  const rank = weeklyRanks(table).get(me);
  // Build 49: "You finished =4th" when the place is shared.
  const placeShown = weekPlaceOf(table, me).text;
  const podium = round.podium || [];
  const place = podium.find((p) => p.uid === me)?.place || null;
  const unit = round.unit || "week";
  const lowest = podium.length ? Math.min(...podium.map((p) => Number(p.pts) || 0)) : null;
  let line;
  if (place === "gold") line = `You won the ${unit} with ${mine.pts} pts. 🏆 added to your cabinet.`;
  else if (place) line = `${mine.pts} pts · ${PLACE_EMOJI[place]} added to your cabinet`;
  else line = `${mine.pts} pts${lowest != null ? ` · ${Math.max(0, lowest - mine.pts)} off the podium` : ""}`;
  const exact = Number(mine.exact) || 0;
  if (exact > 0) line += ` · 🎯 ${exact} exact`;
  return { rank, placeShown, of: table.length, pts: mine.pts, line, won: place === "gold", exact, place };
}

/** Week complete (v1.10 E): the podium, your place, share and the full table. */
function roundCompleteView(state, period) {
  const round = cachedRoundState(state.code, period);
  const label = roundNameD(state, period);
  const unit = isSlotKey(period) ? "round" : "week";
  // Build 47: back to the tab it was opened from — "‹ My Picks" from the COMPLETE strip.
  const from = typeof podiumFrom !== "undefined" && podiumFrom === "picks" ? "My Picks" : "League";
  const back = `<button type="button" class="whos-back is-light" data-round-complete-close aria-label="Back to ${from}"><span aria-hidden="true">‹ ${from}</span></button>`;
  if (!round) requestResultsRound(state.code, period);
  if (!roundSettled(round)) {
    const waiting = !round && API && !offline && !resultsRoundDone.has(`${state.code}:${period}`);
    if (!round && !waiting && !offline && roundLoadFailed.has(`${state.code}:${period}`)) return `${back}${loadFailedD(`Couldn't load the ${label} podium`)}`;
    return `${back}${waiting ? pulsingStatus("Loading…")
      : `<div class="empty-d" role="status"><strong>${escapeHTML(label)} isn't complete yet.</strong><p>The podium appears at the last full time.</p></div>`}`;
  }
  const memberCount = memberCountOf(state) || (round.table || []).length;
  const steps = podiumStepsD(round.table, round.podium, memberCount);
  const order = podiumOrderD(steps);
  // v1.10 P1: the one gentle second ask — a settled podium the player opened themselves.
  if (weekCompleteByTap && (round.table || []).some((r) => r.uid === uid())) scheduleSecondReminderAsk();
  const stepHtml = (step) => {
    const names = podiumNamesD(step);
    const cls = step.place ? ` is-${step.place}` : " is-plain";
    const first = step.people[0];
    const initial = (String(first.nick || "?").trim()[0] || "?").toUpperCase();
    const second = step.people[1] ? (String(step.people[1].nick || "?").trim()[0] || "?").toUpperCase() : "";
    // "Benaud +3": the name is cut with … if it must be, the +3 never is.
    const nameLines = names.more
      ? `<span class="pod-name-line is-more"><span class="pod-name-cut">${escapeHTML(first.nick)}</span><span class="pod-name-keep"> +${names.more}</span></span>`
      : names.lines.map((line) => `<span class="pod-name-line">${escapeHTML(line)}</span>`).join("");
    const nameEl = names.more
      ? `<button type="button" class="pod-name pod-name-more" data-podium-all="${step.index}" aria-expanded="${podiumListOpen === step.index}" aria-label="${escapeHTML(`${podiumStepSpoken(step)}. Show all ${step.people.length}`)}"><span aria-hidden="true">${nameLines}</span></button>`
      : `<span class="pod-name" aria-hidden="true">${nameLines}</span>`;
    return `<div class="pod-col pod-step-${step.index + 1}${step.you ? " has-you" : ""}" role="listitem" aria-label="${escapeHTML(podiumStepSpoken(step))}">
      <span class="pod-medal" aria-hidden="true">${step.medal || " "}</span>
      <span class="pod-avatars" aria-hidden="true"><span class="pod-avatar${cls}${first.you ? " is-you" : ""}">${escapeHTML(initial)}</span>${second
        ? `<span class="pod-avatar pod-avatar-2${cls}${step.people[1].you ? " is-you" : ""}">${escapeHTML(step.people.length > 2 ? `+${step.people.length - 1}` : second)}</span>` : ""}</span>
      ${nameEl}<span class="pod-pts" aria-hidden="true">${step.pts} pts</span>
      <div class="pod-block${cls}" aria-hidden="true">${escapeHTML(step.label)}</div></div>`;
  };
  const openStep = steps.find((s) => s.index === podiumListOpen && s.people.length > 2);
  const list = openStep
    ? `<div class="pod-all" role="region" aria-label="${escapeHTML(`Joint ${ordinal(openStep.rank)}, ${openStep.people.length} players`)}">
        <div class="pod-all-head"><b>Joint ${ordinal(openStep.rank)} · ${openStep.pts} pts</b><button type="button" class="pod-all-close" data-podium-all="${openStep.index}" aria-label="Close the list">Close</button></div>
        <ul>${openStep.people.map((p) => `<li${p.you ? ' class="is-you"' : ""}>${escapeHTML(p.nick)}${p.you ? `<span class="sr-only"> (you)</span>` : ""}</li>`).join("")}</ul></div>` : "";
  const podium = steps.length
    ? `<div class="podium-steps is-${steps.length}" role="list">${order.map(stepHtml).join("")}</div>`
    : `<p class="podium-none">Nobody scored this ${unit}, so there's no podium.</p>`;
  const you = youFinishedModel({ ...round, unit });
  const season = seasonPlaceD(state);
  const shareable = steps.length > 0;
  return `${back}
    <section class="podium-d" aria-label="${escapeHTML(`The ${label} podium`)}">
      <p class="podium-k">THE ${escapeHTML(label.toUpperCase())} PODIUM</p>
      ${podium}
    </section>
    ${list}
    ${you ? `<div class="you-finished${you.won ? " is-won" : ""}"><div class="yf-main"><div class="hero-k2">YOU FINISHED</div><div class="yf-place">${escapeHTML(you.placeShown)} <span>of ${you.of}</span></div><div class="yf-line">${escapeHTML(you.line)}</div></div>
      <div class="yf-season"><div class="hero-k2">Season</div><div class="yf-season-place">${escapeHTML(season.place)}</div>${season.mv}</div></div>
    <button type="button" class="link-d podium-myweek" data-share-my-week="${escapeHTML(String(period))}">Share my ${unit} ›</button>` : ""}

    <div class="podium-actions">${shareable
      ? `<button type="button" class="cta-d podium-share-d" data-share-podium="${escapeHTML(state.code)}" data-share-podium-period="${escapeHTML(period)}"><span class="cta-d-main">Share the podium</span></button>` : ""}<button type="button" class="ghost-cta" data-open-table="week" data-open-table-period="${escapeHTML(period)}">Full table ›</button></div>`;
}

/** Every Slice D tap. True when it was one. Synchronous: nothing here awaits. */
function handleSliceDClick(event) {
  const t = event.target;
  const cal = t.closest("[data-calendar-add]");
  if (cal) {
    // The link itself opens iOS's Add Event sheet; this only remembers the tap.
    markCalendarAdded(cal.dataset.calendarAdd);
    cal.textContent = "✓";
    cal.classList.add("is-added");
    cal.setAttribute("aria-label", "Added to your calendar. Add again");
    return false;
  }
  const who = t.closest("[data-whos-in]");
  if (who) { openWhosIn(who.dataset.whosInLeague || activeLeague, who.dataset.whosIn, who.dataset.whosFrom || "picks", who.dataset.whosPeriod || null); return true; }
  if (t.closest("[data-whos-back]")) { closeWhosIn(); return true; }
  const adminLive = t.closest("[data-admin-live]");
  if (adminLive) { adminLiveOpen = { code: activeLeague, period: adminLive.dataset.adminLive }; render({ scrollTop: true }); return true; }
  if (t.closest("[data-admin-live-close]")) { adminLiveOpen = null; render({ scrollTop: true }); return true; }
  if (t.closest("[data-pk-back]")) { if (expandedPickId) expandPick(expandedPickId); return true; }
  const roundTab = t.closest("[data-picks-round]");
  if (roundTab) { picksRoundSel = { ...picksRoundSel, [activeLeague]: roundTab.dataset.picksRound }; expandedPickId = null; resultsSheetId = null; render(); return true; }

  const board = t.closest("[data-board]");
  if (board) { leagueBoard = board.dataset.board; render(); return true; }
  const nav = t.closest("[data-league-round]");
  if (nav && !nav.disabled) {
    const state = leagueStateFor(activeLeague);
    if (!state) return true;
    const now = leagueRoundPeriod(state);
    let next;
    if (nav.dataset.leagueRound === "prev") next = previousPeriod(now, state);
    else {
      // Forward one, never past the current round.
      next = null;
      let p = state.currentPeriod;
      while (p != null) { const before = previousPeriod(p, state); if (String(before) === String(now)) { next = p; break; } p = before; if (p != null && comparePeriods(p, now) < 0) break; }
      if (next == null) next = state.currentPeriod;
    }
    leagueRoundSel = { ...leagueRoundSel, [activeLeague]: String(next) === String(state.currentPeriod) ? null : next };
    render();
    return true;
  }
  const game = t.closest("[data-results-game]");
  if (game) { resultsSheetId = game.dataset.resultsGame; render(); return true; }
  if (t.closest("[data-results-sheet-close]")) { resultsSheetId = null; render(); return true; }
  const table = t.closest("[data-open-table]");
  if (table) {
    leagueBoard = table.dataset.openTable === "season" ? "season" : "week";
    const state = leagueStateFor(activeLeague);
    const period = table.dataset.openTablePeriod;
    if (state && period) leagueRoundSel = { ...leagueRoundSel, [activeLeague]: String(period) === String(state.currentPeriod) ? null : period };
    roundCompleteOpen = null;
    resultsSheetId = null;
    weekGamesOpen = null;
    navigateToView("league");
    return true;
  }
  const matesPicks = t.closest("[data-mates-picks]");
  if (matesPicks) { openMatesPicks(activeLeague, matesPicks.dataset.matesPicks); return true; }
  if (t.closest("[data-mates-picks-close]")) { closeMatesPicks(); return true; }
  const seeMates = t.closest("[data-see-mates]");
  if (seeMates) { openMatchdayScreen({ view: "reveal", t: Number(seeMates.dataset.seeMates) }); return true; }
  if (t.closest("[data-reveal-retry]") && matchdayScreen?.view === "reveal") {
    const screen = matchdayScreen;
    screen.refreshFailed = false;
    render();
    loadMatchdayScreen(screen);
    return true;
  }
  // 1.12.2 · B5: a week gone, from My Picks' weeks row — its played cards, on League.
  const pastWeek = t.closest("[data-weeks-past]");
  if (pastWeek) { weekGamesOpen = { code: activeLeague, period: pastWeek.dataset.weeksPast }; resultsSheetId = null; navigateToView("league"); render({ scrollTop: true }); return true; }
  const weekGames = t.closest("[data-week-games]");
  if (weekGames) { weekGamesOpen = { code: activeLeague, period: weekGames.dataset.weekGames }; resultsSheetId = null; render({ scrollTop: true }); return true; }
  if (t.closest("[data-week-games-close]")) { weekGamesOpen = null; resultsSheetId = null; render({ scrollTop: true }); return true; }
  const complete = t.closest("[data-round-complete]");
  if (complete) { roundCompleteOpen = complete.dataset.roundComplete; podiumFrom = complete.dataset.podiumFrom === "picks" ? "picks" : "league"; weekCompleteByTap = true; resultsSheetId = null; podiumListOpen = null; render({ scrollTop: true }); return true; }
  if (t.closest("[data-round-complete-close]")) { roundCompleteOpen = null; podiumListOpen = null; render({ scrollTop: true }); return true; }
  const all = t.closest("[data-podium-all]");
  if (all) { const i = Number(all.dataset.podiumAll); podiumListOpen = podiumListOpen === i ? null : i; render(); return true; }
  const boardShare = t.closest("[data-share-board]");
  if (boardShare) { shareBoardNow(activeLeague, boardShare.dataset.shareBoard); return true; }
  const myWeek = t.closest("[data-share-my-week]");
  if (myWeek) { shareMyWeekNow(activeLeague, myWeek.dataset.shareMyWeek); return true; }
  const podiumShare = t.closest("[data-share-podium]");
  if (podiumShare) { sharePodiumNow(podiumShare.dataset.sharePodium, podiumShare.dataset.sharePodiumPeriod); return true; }
  if (t.closest("[data-create-own]")) { leagueManageOpen = true; render({ scrollTop: true }); return true; }
  const more = t.closest("[data-pick-more]");
  if (more) {
    if (more.dataset.pickMore) picksRoundSel = { ...picksRoundSel, [activeLeague]: more.dataset.pickMore };
    expandedPickId = null;
    navigateToView("picks");
    return true;
  }
  return false;
}

/** "Week 14 opens when Biggers picks the games" — build 41 · 7: one line, no "we'll ping you". */
const opensLineShort = (state) => nextRoundLine(state).replace(" · we'll ping you", "");

/** "Week 14" (the spec's "🏆 Week 13 podium ›"), short enough for half a row; a round slot is "Round". */
const podiumShortName = (period, label) => (isSlotKey(period) ? "Round" : String(label.split(" · ")[0]).replace(/^Matchweek /, "Week "));

/**
 * Every pick on one game with its points, highest first (then by name) — the
 * one ordering and scoring for the Results sheet and My Picks' PICKS AND
 * POINTS. Points are the server's where it sent them, else scorePickLocal's
 * against the final score; before a result there are none.
 */
function scoredPickRows(entry, match) {
  const actual = matchweekRowState(match) === "settled" ? finalScore(match) : null;
  return (entry?.picks || entry?.rows || []).map((p) => {
    const none = p.p1 == null || p.p2 == null;
    const scored = !none && actual ? scorePickLocal({ p1: p.p1, p2: p.p2 }, { p1: actual[0], p2: actual[1] }) : { pts: 0, exact: false };
    const pts = p.pts != null ? p.pts : actual ? scored.pts : null;
    return { nick: p.nick, uid: p.uid, you: p.uid === uid(), none, p1: p.p1, p2: p.p2, pick: none ? "No pick" : `${p.p1}-${p.p2}`, pts, exact: !none && !!(p.exact ?? scored.exact) };
  }).sort((a, b) => (b.pts ?? -1) - (a.pts ?? -1) || a.nick.localeCompare(b.nick));
}

/** "🎯 1 exact · 4 of 5 got the result" — E2: never "0 exact". */
function pickPointsSummary(rows) {
  const exactN = rows.filter((r) => r.exact).length;
  const got = `${rows.filter((r) => r.pts > 0).length} of ${rows.length} got the result`;
  return exactN ? `🎯 ${exactN} exact · ${got}` : got;
}

/**
 * Every mate's pick and points for one game, highest first, you highlighted.
 * Build 41 · 6: "Done" top right on the grip's row (no Close button at the
 * bottom), an FT tag after the second circle, and the sheet ends above the tab
 * bar — only the picks list scrolls.
 */
function resultsSheetD(id, round, { code = activeLeague, period = round?.period } = {}) {
  const match = fixtureById(id);
  const entry = (round.reveal || []).find((row) => String(row.id) === String(id));
  if (!match) return "";
  const actual = matchweekRowState(match) === "settled" ? finalScore(match) : null;
  const rows = scoredPickRows(entry, match);
  const summary = actual ? pickPointsSummary(rows) : "Picks reveal at kick-off";
  // Build 46 · 31: the share is a pill on the score row — settled, revealed games only.
  const shareable = !!(actual && entry?.revealed && rows.length);
  return `<div class="sheet-d" role="dialog" aria-modal="true" aria-label="${escapeHTML(`${match.player1} v ${match.player2}: picks and points`)}">
    <div class="sheet-d-scrim" data-results-sheet-close></div>
    <div class="sheet-d-panel">
      <div class="sheet-d-top"><span></span><button type="button" class="sheet-grip" data-results-sheet-close aria-label="Collapse"><span></span></button><button type="button" class="sheet-done sheet-d-done" data-results-sheet-close>Done</button></div>
      <div class="sheet-d-head">${crestD(match.player1)}<b class="sheet-d-score">${actual ? `${actual[0]}-${actual[1]}` : "v"}</b>${crestD(match.player2)}${actual ? `<span class="sheet-d-ft">FT</span>` : ""}${shareable ? `<button type="button" class="sheet-d-sharepill" data-sheet-share="${escapeHTML(String(id))}" data-sheet-league="${escapeHTML(code)}" data-sheet-period="${escapeHTML(String(period))}" aria-label="Share this result"><span aria-hidden="true">⇧ Share</span></button>` : ""}</div>
      <div class="sheet-d-sumrow"><p class="sheet-d-sum">${escapeHTML(summary)}</p><span class="sheet-d-tag">PICKS &amp; POINTS</span></div>
      <div class="sheet-d-list">${rows.length ? rows.map((r) => `<div class="sheet-d-row${r.you ? " is-you" : ""}"><span class="sheet-d-name">${escapeHTML(r.you ? `${r.nick} (you)` : r.nick)}</span><span class="sheet-d-pick">${escapeHTML(r.pick)}</span><span class="sheet-d-pts">${r.pts == null ? "" : pointsBadge(r.pts, { exact: !!r.exact, short: true })}</span></div>`).join("")
        : `<p class="empty-d">Picks reveal at kick-off.</p>`}</div>
    </div>
  </div>`;
}

function render(options = {}) {
  // Held, not dropped: the newest request wins and lands when the tap is done.
  if (tapInProgress) { heldRender = options; traceTap("render-held", {}); return; }
  const app = document.getElementById("app");
  const views = { picks: picksView, league: leagueView, rules: rulesView };
  // v1.12: Home, and League / My Picks / Rules while the sport is darts (darts.js).
  const sportOwned = (typeof dartsOwns === "function") && dartsOwns(normaliseView(currentView));
  if (sportOwned) whosIn = null;
  // My Picks is the fallback as well as the default: an unknown route lands
  // somewhere real rather than on a blank screen.
  // v1.10 D: Who's in stands on the tab it was opened from.
  if (whosIn && whosIn.view !== normaliseView(currentView)) whosIn = null;
  const html = sportOwned ? dartsView(normaliseView(currentView)) : whosIn ? whosInView() : (views[normaliseView(currentView)] || picksView)();
  const changed = html !== renderedHTML;
  if (changed) {
    app.innerHTML = html;
    renderedHTML = html;
    // The island's contents are not part of the rendered string, so a rebuilt
    // shell has an empty placeholder and the mounted panel must be put back.
    mountedKey = null;
    mountedContext = null;
    traceTap("render", { view: currentView, chars: html.length });
  }
  // Cheap when a retained node exists; progressive when it does not. Either
  // way the global render itself never builds a Season panel.
  if (currentView === "league" && !sportOwned) mountResults();
  if ((typeof dartsOwns === "function")) sportChrome();
  renderPickerLayer();
  renderTabHeader();
  document.querySelectorAll(".bottom-nav button").forEach((button) => {
    const on = button.dataset.view === currentView;
    button.classList.toggle("active", on);
    button.setAttribute("aria-current", on ? "page" : "false"); // non-colour active cue
  });
  // Re-centring a strip nobody rebuilt would only fight a viewer who has
  // scrolled it themselves.
  if (changed) centreWeekStrip();
  // 1.12.2 · A1: darts' swipe-the-days row opens centred on the selected day (or where it was swiped).
  if (changed && typeof dartsPlaceStrips === "function") dartsPlaceStrips();
  if (typeof fitLeagueLinks === "function") fitLeagueLinks();   // build 73: every paint (a web font arriving can change the fit)
  fitPickGamesButtons(app);
  if (options.anchorMatchId) {
    requestAnimationFrame(() => document.querySelector(`[data-match-card="${CSS.escape(options.anchorMatchId)}"]`)?.scrollIntoView({ block: "center" }));
  } else if (options.scrollTop) {
    requestAnimationFrame(scrollAppToTop);
  }
}

function showUpdatePrompt(registration) {
  if (!registration?.waiting || document.querySelector(".app-update-prompt")) return;
  const appliedKey = "prem_oracle_applied_build";
  if (sessionStorage.getItem(appliedKey) === APP_BUILD) return;
  const prompt = document.createElement("button");
  prompt.className = "app-update-prompt";
  prompt.type = "button";
  prompt.textContent = "Tap to update";
  prompt.addEventListener("click", () => {
    pendingUpdateReload = true;
    sessionStorage.setItem(appliedKey, APP_BUILD);
    registration.waiting.postMessage({ type: "SKIP_WAITING" });
  });
  document.body.append(prompt);
}

/**
 * What a view can show before it has done any work. A tab tap must be answered
 * on the tap: the highlight moves and the shell appears, then the real view
 * replaces it. Schedule earns this the hard way — a mixed league's full board
 * is nine hundred cards — but every tab goes through the same door, so no tab
 * can quietly become the slow one later.
 */
/**
 * Where a view id actually goes.
 *
 * Matchweek has folded into My Picks, but `schedule` is still on installed
 * devices: in saved navigation state, in a notification route, in a deep link
 * somebody sent before the update. None of those may land on a view that no
 * longer exists, so the id is translated at every door rather than trusted.
 */
// Routes that no longer have a tab of their own. `schedule` was renamed to
// `picks` in v1.7; `today` was Next, whose whole job moved into My Picks in
// v1.7.1; `mates` was the League segment whose comparison moved onto the
// fixture card. All three still arrive from stored state, old deep links and
// notifications, and all three resolve to the screen that now owns the
// answer — never to a blank or unreachable route.
const LEGACY_VIEWS = { schedule: "picks", today: "picks", mates: "picks" };
// 1.11 (build 47): `results` — the Results tab, folded into My Picks — goes
// there too: a stored view, `?view=results` or an old shell's button.
const normaliseView = (view) => LEGACY_VIEWS[view] || (view === "results" ? "picks" : view);


const VIEW_SHELLS = {
  // LITERAL markup only. The old Schedule shell called scheduleFilters(), which
  // calls weekStrip(), which calls periodsInOrder() — so "the cheap thing we
  // paint first" was walking the whole fixture list. On Adam's phone the shell
  // itself did not reach the DOM until 2908ms. A shell that has to compute
  // anything is not a shell.
  picks: () => `<div class="section-head tab-dup"><div><span class="eyebrow">Your league</span><h2>My Picks</h2></div></div>${pulsingStatus("Loading this week…")}`,
  league: () => `<div class="section-head tab-dup"><div><span class="eyebrow">Private predictor leagues</span><h2>League table</h2></div></div>${pulsingStatus("Loading your leagues…")}`,
  today: () => pulsingStatus("Loading fixtures…"),
  // Static and cheap, but it goes through the same door so the rule has no
  // exceptions to drift out of.
  rules: () => `<div class="rules-card"><span class="eyebrow">Scoring</span><h2>How Prem Oracle works</h2>${loadingLine("Loading…")}</div>`,
};

const loadingLine = (message) => `<p class="view-loading" role="status">${escapeHTML(message)}</p>`;

/**
 * An acknowledgement with a pulse on it, so a tap plainly registered even
 * before there is anything to show. Announced politely to assistive tech, and
 * the pulse stops for anyone who has asked for reduced motion.
 */
const pulsingStatus = (message) =>
  `<p class="view-loading is-pulsing" role="status" aria-live="polite">${escapeHTML(message)}</p>`;

/** Paints a view's shell immediately, bypassing the tap hold. */
function paintShell(view) {
  const shell = VIEW_SHELLS[view];
  if (!shell) return false;
  const app = document.getElementById("app");
  if (!app) return false;
  traceTap("shell-build-start", { view });
  const html = shell();
  traceTap("shell-build-end", { view, chars: html.length });
  app.innerHTML = html;
  traceTap("shell-inserted", { view });
  // The shell is not the view, so the next render must not be deduped away.
  renderedHTML = null;
  markActiveTab();
  return true;
}

/** The nav highlight, so the tap is acknowledged even before the shell. */
function markActiveTab() {
  const active = normaliseView(currentView);
  renderTabHeader();
  document.querySelectorAll(".bottom-nav button")
    .forEach((button) => {
      const on = button.dataset.view === active;
      button.classList.toggle("active", on);
      button.setAttribute("aria-current", on ? "page" : "false"); // non-colour active cue
    });
}

/** Lets the browser paint what has just been written before more work starts. */
const nextPaint = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(() => {
  traceTap("shell-painted", {});
  resolve();
}, 0)));

/**
 * Which navigation is current.
 *
 * Every async continuation captures the generation it started under and checks
 * it before touching the screen. A League response that arrives after the
 * viewer has moved to Schedule may still be CACHED — it is true about the
 * league it names — but it must not repaint, or it rebuilds a screen nobody is
 * looking at while the one they are looking at is trying to paint.
 */
let navGeneration = 0;
const navCurrent = (generation, view) => generation === navGeneration && view === currentView;

async function navigateToView(requested) {
  if (!requested) return;
  const view = normaliseView(requested);
  launchRouted = true;   // the viewer is driving now
  const generation = ++navGeneration;
  // v1.12: Home, and every darts tab, belong to darts.js — none of football's loading.
  if ((typeof dartsOwns === "function") && dartsOwns(view)) {
    if (currentView === "league") closeWeeklyPicker();
    currentView = view;
    clearFlash();
    render({ scrollTop: true, sportOwned: true });
    dartsOnNavigate(view);
    return;
  }
  if (view === "picks" && currentView !== "picks") {
    // Arriving fresh: no heavy card mounted, and the scroller put back to the
    // top BEFORE any content is added — otherwise the new list is laid out
    // against a scroll offset from the previous screen.
    expandedPickId = null;
    appScroller()?.scrollTo({ top: 0 });
  }
  if (currentView === "league" && view !== "league") closeWeeklyPicker();
  currentView = view;
  clearFlash();
  traceTap("nav-enter", { view });

  // The acknowledgement, and nothing else, in this task.
  if (paintShell(view)) await nextPaint();
  if (!navCurrent(generation, view)) return;

  // The board is built in a later task, so the shell has genuinely reached the
  // glass before any of the work that used to bury it.
  traceTap("board-build-start", { view });
  render({ scrollTop: true });
  traceTap("board-build-end", { view });

  if (currentView === "league") {
    // Whatever this device already knows goes up before a request is made.
    hydrateCachedLeague();
    if (leagueState) { render(); traceTap("cached-league-painted", {}); }
    await refreshLeague(generation);
    if (!navCurrent(generation, view)) return;
    render();
    // Warm every other league now, so the first pill tap is a cache hit.
    prefetchLeagueStates();
  }
  if (currentView === "picks") {
    // Started, not awaited: the fixture list is what this screen is for, and
    // it does not wait on a table only the share control needs.
    ensurePicksRound();
    // My Picks needs the selected league's line-up — and the fixtures behind
    // any competition the active league does not itself play.
    await prefetchLeagueStates();
    await loadFixturesForLeagues();
    if (!navCurrent(generation, view)) return;
    render();
    // The league's own state may only now have named the current period, so
    // the read gets its one chance with the week it was waiting for. Already
    // holding it, or already asking, both answer here without a second read.
    ensurePicksRound();
  }
}

// Publishes the slate. One way server-side, so this runs once and then the
// picker closes for good — every later period gets its own picker.
async function commitSlate() {
  const period = pickerPeriod;
  const mode = pickerMode;
  const fixtureIds = [...pickerSelection];
  pickerBusy = true;
  render();
  try {
    const result = await api("/league/slate", { uid: uid(), code: activeLeague, period, mode, fixtureIds, action: "publish" });
    const amended = result?.amended === true;
    closeFixturePicker();
    setFlash(amended
      ? `${periodLabel(period)} line-up updated — ${fixtureIds.length} fixtures.`
      : `${periodLabel(period)} is published — ${fixtureIds.length} fixtures.`);
    await loadLeagueState();
    // v1.10 F: published (or amended) — land on "Week 14 is live".
    if (String(period) === String(leagueState?.currentPeriod)) adminLiveOpen = { code: activeLeague, period: String(period) };
  } catch (error) {
    pickerBusy = false;
    pickerConfirmOpen = false;
    setFlash(error.message, "error");
  }
  render();
}

// Closing the picker without publishing keeps the work: the selection is saved
// as a draft, which the host can come back to and which the fallback will
// publish as-is rather than discard if they never do.
async function saveSlateDraft() {
  const period = pickerPeriod;
  const fixtureIds = [...pickerSelection];
  // A published week has no draft slot — closing an amendment simply abandons
  // it, leaving the line-up members already hold picks against untouched.
  if (pickerAmending) return;
  if (!period || !fixtureIds.length || !API) return;
  try {
    await api("/league/slate", { uid: uid(), code: activeLeague, period, mode: "custom", fixtureIds, action: "draft" });
  } catch {
    // A draft is a convenience; failing to save one must never block closing.
  }
}

/**
 * Saves a new weekly count for this league. The stored method and scope ride
 * along untouched — this control edits the count and nothing else, so a league
 * that already carries one of the older methods keeps it.
 */
async function changeWeeklyCount(delta) {
  const state = leagueState;
  if (!state || state.error || state.owner !== uid()) return;
  const current = state.weeklyRule?.count ?? state.fixtureLimit ?? DEFAULT_FIXTURE_COUNT;
  const next = Math.max(MIN_FIXTURE_COUNT, Math.min(MAX_FIXTURE_COUNT, current + delta));
  if (next === current) return;
  const rule = {
    method: state.weeklyRule?.method || "manual",
    competitionScope: state.weeklyRule?.competitionScope
      || ((state.competitions || []).length > 1 ? "mixed" : (state.competitions || [DEFAULT_COMPETITION])[0]),
    count: next,
  };
  countBusy = true;
  // Optimistic: the stepper answers on the tap, the save happens behind it.
  leagueState = { ...state, weeklyRule: rule, fixtureLimit: next };
  render();
  try {
    await api("/league/weekly-rule", { uid: uid(), code: state.code, weeklyRule: rule });
    cacheLeagueState(leagueState);
  } catch (error) {
    leagueState = state;   // put it back; nothing was saved
    setFlash(error.message, "error");
  } finally {
    countBusy = false;
    render();
  }
}

// Wizard input is read on the way OUT of a step rather than on every keystroke,
// so typing a league name never triggers a re-render mid-word.
function readWizardInputs() {
  const nameField = document.querySelector("[data-wizard-name]");
  if (nameField) wizard.name = nameField.value;
}

/**
 * Dismisses the software keyboard before a re-render.
 *
 * WKWebView keeps the keyboard up when the focused field is replaced, and the
 * viewport it leaves behind is the one that used to strand the bottom nav
 * mid-screen. Blurring on the way out of a step — and on every form submit —
 * hands the space back before the new screen paints.
 */
function dismissKeyboard() {
  const active = document.activeElement;
  if (active && typeof active.blur === "function" && active !== document.body) active.blur();
  restoreViewport();
}

/**
 * Puts the page back where it belongs after the software keyboard has been.
 *
 * WKWebView scrolls the document to reveal a focused field, and `overflow:
 * hidden` on the body does not stop it — the scroll happens on the web view's
 * own scroll view, which surfaces here as a non-zero scrollTop and a displaced
 * visualViewport. Measured on an iPhone 17 simulator: focusing the profile
 * field scrolled the document 63px, taking the header up under the status bar.
 *
 * WebKit usually puts it back, but not always, and when it doesn't the app is
 * left with everything painted 63px out — which is why buttons stopped
 * answering: the fixed bottom nav is positioned against the layout viewport
 * while the viewer is looking at the displaced visual one, so its hit area is
 * no longer where it appears.
 */
/**
 * What the visual viewport is doing, for the record.
 *
 * A displaced viewport and a SCALED one look similar in a screenshot but have
 * nothing in common underneath: scrolling can be corrected, zoom cannot. Tom's
 * 1.6.2 screenshots show roughly 1.5-2x text with three of five nav tabs
 * visible, which is the signature of scale, not offset — so the numbers behind
 * it are recorded here rather than inferred from the picture.
 */
function viewportReport() {
  const vv = window.visualViewport;
  return {
    scale: vv ? +vv.scale.toFixed(3) : null,
    vvWidth: vv ? Math.round(vv.width) : null,
    offsetTop: vv ? Math.round(vv.offsetTop) : null,
    innerWidth: window.innerWidth,
    screenWidth: window.screen?.width ?? null,
    dpr: window.devicePixelRatio,
    rootFontPx: parseFloat(getComputedStyle(document.documentElement).fontSize),
    native: isNativeApp(),
  };
}

// Kept on the object so a support session can read it without a debugger.
window.premOracleViewport = viewportReport;

/**
 * Diagnostics the viewer copies and sends themselves, if they want to.
 *
 * Nothing here leaves the device on its own, and nothing in it identifies
 * anybody: no uid, no device id, no league codes, no names. Our App Privacy
 * label declares no diagnostic collection, and this keeps that true — remote
 * telemetry would be a separate feature with its own disclosure.
 */
function diagnosticsText() {
  const report = viewportReport();
  const lines = [
    `Prem Oracle ${APP_BUILD}`,
    `scale ${report.scale}  viewport ${report.vvWidth}  offsetTop ${report.offsetTop}`,
    `innerWidth ${report.innerWidth}  screenWidth ${report.screenWidth}  dpr ${report.dpr}`,
    `rootFont ${report.rootFontPx}px  native ${report.native}`,
    ...matchweekMismatchLines(),
    ...weeklyFinalMismatchLines(),
    ...scorecardOpenLines(),
    ...matesOpenLines(),
  ];
  // Times are milliseconds from the physical pointerdown, which is where a slow
  // tap actually begins — not where a handler eventually hears about it.
  // Nav taps first and by name: those are the ones under investigation, and
  // they survive however many taps it takes to open this dialog and copy it.
  const seen = new Set();
  const named = [];
  for (const entry of navTaps) {
    named.push({ label: `nav → ${entry.view}`, steps: entry.steps });
    seen.add(entry.steps);
  }
  const traces = [...recentTaps, tapTrace].filter((trace) => trace.length > 1 && !seen.has(trace));
  const all = [
    ...named,
    ...traces.map((trace, index) => ({
      label: index === traces.length - 1 ? "tap (current)" : `tap (-${traces.length - index - 1})`,
      steps: trace,
    })),
  ];
  all.forEach(({ label, steps }) => {
    lines.push("", `${label} — ms from pointerdown:`);
    for (const step of steps) {
      const extra = Object.entries(step)
        .filter(([key]) => key !== "at" && key !== "event")
        .map(([key, value]) => `${key}=${value}`)
        .join(" ");
      lines.push(`  ${String(step.at).padStart(7)}  ${step.event}${extra ? "  " + extra : ""}`);
    }
  });
  return lines.join("\n");
}

// Readable from a support session without a debugger attached.
window.premOracleTapTrace = () => [...recentTaps, tapTrace].filter((t) => t.length > 1);

function restoreViewport() {
  const report = viewportReport();
  // Scale is not something restoreViewport can put back — page zoom survives
  // any scroll correction — so it is surfaced rather than silently absorbed.
  if (report.scale !== null && Math.abs(report.scale - 1) > 0.01) {
    console.warn("Prem Oracle: viewport is scaled", report);
  }
  const settle = () => {
    if (window.scrollY || document.scrollingElement?.scrollTop || document.body.scrollTop) {
      window.scrollTo(0, 0);
      if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  };
  settle();
  // The keyboard animates out over a few frames, and WebKit can scroll again
  // part-way through, so one correction at the start is not enough.
  requestAnimationFrame(settle);
  setTimeout(settle, 60);
  setTimeout(settle, 250);
  setTimeout(settle, 600);
}

// The app is exactly one viewport tall and never scrolls the document itself,
// so any document scroll at all is the keyboard's doing and must be undone.
window.addEventListener("scroll", () => {
  if (window.scrollY || document.scrollingElement?.scrollTop) restoreViewport();
}, { passive: true });

/**
 * The only clock the reveal keeps.
 *
 * A phone in a pocket through a 15:00 kick-off comes back to a screen that
 * genuinely is out of date, and nothing else would ever tell it. This is not
 * polling: it fires on a return to the foreground, and only when that return
 * crossed a kick-off the view was waiting on.
 */
/**
 * 1.12.2 · B1: where a fresh launch opens. A view the URL asked for; a darts
 * link routes itself (null); otherwise Home — unless this is an invite to a
 * football league, which keeps the football launch branch (undefined), or a
 * build without the sports layer. A notification routes after this, on top.
 */
/** build 72: freshLaunchView from what this phone knows synchronously (the URL, localStorage). */
function earlyLaunchView() {
  if (!(typeof dartsOwns === "function")) return undefined;
  const asked = requestedView();
  const dartsInvite = isNativeApp() ? "" : dartsLinkFromUrl(location.href);
  const sport = inviteCode || asked ? "football" : (currentSport() || (leagueCodes.length ? "football" : ""));
  return freshLaunchView({ asked, dartsInvite, sport, inviteCode, sports: true });
}

function freshLaunchView({ asked, dartsInvite, sport, inviteCode, sports }) {
  if (asked) return asked;
  if (dartsInvite) return null;
  if (!sport || (sports && !inviteCode)) return "home";
  if (sport === "darts") return "picks";
  return undefined;
}

/*
 * 1.12.2 · B1: back from the background within HOME_AFTER_MS keeps the screen;
 * longer away, the app returns to Home — unless a notification or a link is what
 * brought it back (it routes itself, a moment after the foreground event).
 */
const HOME_AFTER_MS = 10 * 60_000;
let hiddenAt = null;
function homeAfterAway(away) {
  if (!(away >= HOME_AFTER_MS) || !(typeof dartsOwns === "function")) return false;
  setTimeout(() => {
    if (Date.now() - externalRouteAt < 5000) return;
    if (document.querySelector("dialog[open]")) return;   // a sheet mid-use stays
    if (normaliseView(currentView) !== "home") navigateToView("home");
  }, 700);
  return true;
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { hiddenAt = Date.now(); }
  else { const away = hiddenAt == null ? 0 : Date.now() - hiddenAt; hiddenAt = null; homeAfterAway(away); }
  if (!document.hidden) refreshRevealOnForeground();
  // Build 46 · 32: back in the foreground with a failed read — ask again.
  if (!document.hidden && anyLoadFailed()) retryFailedLoads();
});
// …and when the network returns.
window.addEventListener("online", () => { if (anyLoadFailed()) retryFailedLoads(); });

// Build 55: a rotation or a new width refits the "Set the games" button.
window.addEventListener("resize", () => fitPickGamesButtons());

// The keyboard closing shows up here as the visual viewport returning to full
// height; that is the moment to put the page back.
if (window.visualViewport) {
  let tallest = window.visualViewport.height;
  window.visualViewport.addEventListener("resize", () => {
    const vv = window.visualViewport;
    tallest = Math.max(tallest, vv.height);
    if (vv.height >= tallest - 1) restoreViewport();   // keyboard gone
  });
}

async function handleWizardClick(event) {
  if (event.target.closest("[data-wizard-open]")) {
    openWizard();
    render();
    return true;
  }
  if (!wizard) return false;
  if (event.target.closest("[data-wizard-cancel]")) {
    dismissKeyboard();
    closeWizard();
    render();
    return true;
  }
  if (event.target.closest("[data-wizard-done]")) {
    closeWizard();
    leagueManageOpen = false; // land on the freshly-created league's table
    render();
    return true;
  }
  if (event.target.closest("[data-wizard-back]")) {
    readWizardInputs();
    dismissKeyboard();
    wizard.error = "";
    wizard.step = WIZARD_STEPS[Math.max(0, WIZARD_STEPS.indexOf(wizard.step) - 1)];
    render();
    return true;
  }
  if (event.target.closest("[data-wizard-next]")) {
    readWizardInputs();
    dismissKeyboard();
    if (!wizard.busy) await advanceWizard();
    return true;
  }
  return !!event.target.closest(".wizard");
}

async function handlePickerClick(event) {
  const open = event.target.closest("[data-open-picker]");
  if (open) {
    openFixturePicker(open.dataset.openPicker, open.hasAttribute("data-amend"));
    render();
    return true;
  }
  if (!pickerOpen) return false;
  if (event.target.closest("[data-picker-commit]")) {
    if (!pickerBusy) await commitSlate();
    return true;
  }
  // Dismiss on the Back button, or on a direct hit outside the half-modal —
  // never on a click that merely bubbled up through the dialog itself.
  if (event.target.closest("[data-picker-cancel]") || event.target.classList?.contains("picker-confirm-scrim")) {
    if (!pickerBusy) { pickerConfirmOpen = false; render(); }
    return true;
  }
  if (pickerConfirmOpen) return true;
  if (event.target.closest("[data-picker-close]")) {
    const pending = saveSlateDraft();
    closeFixturePicker();
    render();
    await pending;
    await loadLeagueState();
    render();
    return true;
  }
  if (event.target.closest("[data-picker-surprise]")) {
    const pool = pickerFixtures();
    const bounds = pickerBounds(pool.length);
    // Whatever the host has dialled for this week wins; the league default only
    // applies before they have picked anything.
    const dialled = pickerSelection.size || bounds.default;
    pickerSelection = surpriseSelection(pool, Math.max(bounds.min, Math.min(dialled, bounds.max)));
    pickerMode = "custom";
    render();
    return true;
  }
  if (event.target.closest("[data-picker-all]")) {
    pickerSelection = new Set(pickerFixtures().map((fixture) => String(fixture.id)));
    pickerMode = "full";
    pickerConfirmOpen = true;
    render();
    return true;
  }
  if (event.target.closest("[data-picker-set]")) {
    const bounds = pickerBounds(pickerFixtures().length);
    const ready = pickerSelection.size >= bounds.min && pickerSelection.size <= bounds.max;
    if (ready) {
      pickerMode = "custom";
      pickerConfirmOpen = true;
      render();
    }
    return true;
  }
  const row = event.target.closest("[data-picker-fixture]");
  if (row) {
    togglePickerFixture(row.dataset.pickerFixture);
    return true;
  }
  return !!event.target.closest(".picker-overlay");
}

document.addEventListener("click", async (event) => {
  // Invite mates comes FIRST, before this handler awaits anything. The branches
  // below it await async handlers, and anything after the first `await` has left
  // the tap behind — which is why the sheet used to need several goes.
  const share = event.target.closest("[data-share-league]");
  if (share) {
    shareNow(leagueInvite(share.dataset.shareLeague));
    return;
  }
  // v1.10 D — synchronous to the tap, like every share.
  if (event.target.closest("[data-nudge-share]")) { shareNudge(); return; }
  // Build 45 · 28 — the Results sheet's share, synchronous to the tap.
  const sheetShare = event.target.closest("[data-sheet-share]");
  if (sheetShare) { shareSheetResult(sheetShare.dataset.sheetLeague, sheetShare.dataset.sheetPeriod, sheetShare.dataset.sheetShare); return; }
  const shareResult = event.target.closest("[data-share-result]");
  if (shareResult) { shareResultNow(shareResult.dataset.shareResult); return; }
  if (handleSliceDClick(event)) return;
  const promptShare = event.target.closest("[data-share-prompt-share]");
  if (promptShare) {
    shareFromPrompt(promptShare.dataset.sharePromptShare);
    return;
  }
  const promptDismiss = event.target.closest("[data-share-prompt-dismiss]");
  if (promptDismiss) {
    dismissSharePrompt(promptDismiss.dataset.sharePromptDismiss);
    return;
  }  // v1.10: the header's league name, the My Leagues sheet. Synchronous until
  // the choice is made, so the sheet opens on the tap.
  if (event.target.closest("[data-open-leagues]")) { openLeaguesSheet(); return; }
  const chosen = event.target.closest("[data-choose-league]");
  if (chosen) { chooseLeague(chosen.dataset.chooseLeague); return; }
  if (event.target.closest("[data-leagues-close]")) { closeLeaguesSheet(); return; }
  if (event.target.closest("[data-offline-retry]")) { retryOnline(); return; }
  if (event.target.closest("[data-leagues-manage]")) {
    closeLeaguesSheet();
    leagueManageOpen = true;
    navigateToView("league");
    return;
  }

  // My Picks opens one editable row at a time, as a DOM edit rather than a
  // re-render, so working down the list never loses your place.
  const pickRowHead = event.target.closest("[data-expand-pick]");
  if (pickRowHead) {
    expandPick(pickRowHead.dataset.expandPick);
    return;
  }
  // A settled My Picks card's mates. NOT awaited: everything the viewer sees
  // happens before this function's first await, and an await here would sit
  // above the share branches and end the tap that has to raise the sheet.
  const pickReveal = event.target.closest("[data-pick-reveal]");
  if (pickReveal) {
    togglePickReveal(pickReveal);
    return;
  }
  // Navigation answers on the tap. It used to sit behind two awaited handlers,
  // and an await is only free when the main thread is idle — which, on the tap
  // that opens the heaviest screen in the app, is exactly when it is not.
  const joinNotice = event.target.closest("[data-open-join]");
  if (joinNotice) { openJoinSheet(joinNotice.dataset.openJoin); return; }
  // Build 46 · 32: every Retry for a failed read, League and Results alike.
  if (event.target.closest("[data-load-retry]")) { retryFailedLoads(); return; }
  if (event.target.closest("[data-retry-picks]")) {
    if (matchdayScreen) { matchdayScreen.status = "loading"; render(); loadMatchdayScreen(matchdayScreen); return; }
    retryPicksLoad();
    return;
  }
  // v1.9 Slice 2 — the matchday screens. The shares stay synchronous to the
  // tap, like every other share in the app.
  if (event.target.closest("[data-md-close]")) { closeMatchdayScreen(); return; }
  if (event.target.closest("[data-reveal-hub]") && matchdayScreen) { matchdayScreen.pair = null; render({ scrollTop: true }); return; }
  const revealPair = event.target.closest("[data-reveal-pair]");
  if (revealPair && matchdayScreen) { matchdayScreen.pair = revealPair.dataset.revealPair; render({ scrollTop: true }); return; }
  const revealShare = event.target.closest("[data-reveal-share]");
  if (revealShare) { shareRevealNow(revealShare.dataset.revealShare); return; }
  if (event.target.closest("[data-scorecard-share]")) { shareScorecardNow(); return; }
  const scorecardLeague = event.target.closest("[data-scorecard-league]");
  if (scorecardLeague && matchdayScreen) { matchdayScreen.league = scorecardLeague.dataset.scorecardLeague; render(); return; }
  const mdMore = event.target.closest("[data-md-more]");
  if (mdMore) {
    const list = mdMore.parentElement?.querySelector(`[data-md-rows="${cssEscape(mdMore.dataset.mdMore)}"]`);
    if (list) { list.classList.add("is-all"); mdMore.remove(); }
    return;
  }
  if (event.target.closest("[data-open-results]")) { openMatchdayScreen({ view: "results" }); return; }
  const openScorecard = event.target.closest("[data-open-scorecard]");
  if (openScorecard) { openMatchdayScreen({ view: "scorecard", d: openScorecard.dataset.openScorecard }); return; }
  const resultsLeague = event.target.closest("[data-results-league]");
  if (resultsLeague) { openResultsLeague(resultsLeague.dataset.resultsLeague, resultsLeague.dataset.resultsPeriod); return; }
  const offerOn = event.target.closest("[data-alert-offer-on]");
  if (offerOn) {
    const kind = offerOn.dataset.alertOfferOn;
    setAlertPref(kind, true).finally(() => retireAlertOffer(kind));
    return;
  }
  const offerOff = event.target.closest("[data-alert-offer-dismiss]");
  if (offerOff) { retireAlertOffer(offerOff.dataset.alertOfferDismiss); return; }
  if (event.target.closest("[data-open-ios-settings]")) { openIosSettings(); return; }
  // v1.10 F: Profile → Alerts → See examples ›, over Profile; Done or the scrim closes it.
  if (event.target.closest("[data-alert-examples]")) { const d = document.getElementById("alertExamples"); if (d && !d.open) d.showModal(); return; }
  if (event.target.closest("[data-alert-examples-close]") || event.target.id === "alertExamples") { document.getElementById("alertExamples")?.close(); return; }
  const nav = event.target.closest("[data-view]");
  if (nav) {
    // A tab tap always lands on that tab itself, never on a matchday screen
    // (1.11: nor under a mates' sheet or the podium).
    matchdayScreen = null;
    adminLiveOpen = null;
    resultsSheetId = null;
    roundCompleteOpen = null;
    podiumListOpen = null;
    weekGamesOpen = null;
    matesPicksOpen = null;   // 1.12.3 · 2

    // The onboarding CTA lands on the League tab with the wizard already open.
    if (nav.hasAttribute("data-launch-create")) openWizard();
    navigateToView(nav.dataset.view);
    return;
  }
  // The share card is drawn, turned into a PNG and handed to the sheet without
  // awaiting anything, so it belongs up here with the other gestures rather
  // than below an await that would have ended the tap.
  const exportBtn = event.target.closest("[data-export-league-table]");
  if (exportBtn) {
    shareCardNow(exportBtn.dataset.shareSurface || undefined);
    return;
  }
  // "Show all" is a class on rows already in the document — no rebuild, no
  // render, and above all no request. Everything it uncovers is data the
  // server had already released.
  // A section fold is a DOM edit on the page already on screen: no render, no
  // request, and the scroller is not touched.
  const fold = event.target.closest("[data-season-toggle]");
  if (fold) {
    toggleSeasonSection(fold.dataset.seasonToggle);
    return;
  }
  const leagueCountStep = event.target.closest("[data-league-count-step]");
  if (leagueCountStep) {
    if (!countBusy) await changeWeeklyCount(Number(leagueCountStep.dataset.leagueCountStep));
    return;
  }
  const countStep = event.target.closest("[data-count-step]");
  if (countStep) {
    // v1.5 §9: one validation path — 1 to 20, default 6, floor 1. The worker
    // caps again per week against the pool actually available.
    const delta = Number(countStep.dataset.countStep);
    if (wizard) {
      wizard.count = Math.max(MIN_FIXTURE_COUNT, Math.min(MAX_FIXTURE_COUNT, wizard.count + delta));
      if (wizard.count !== 1) wizard.confirmSingle = false;
      wizard.advancedOpen = true; // the stepper lives under Advanced; keep it open
      wizard.error = "";
      render();
      return;
    }
    const panel = countStep.closest("[data-fixture-count]");
    const value = panel.querySelector("[data-count-value]");
    const hidden = panel.querySelector('input[name="fixtureLimit"]');
    const next = Math.max(MIN_FIXTURE_COUNT, Math.min(MAX_FIXTURE_COUNT, Number(value.textContent) + delta));
    value.textContent = next;
    hidden.value = next;
    return;
  }
  if (event.target.closest("[data-manage-open]")) { leagueManageOpen = true; render(); return; }
  // v1.12.1 · 4: the League card's ⚙ Manage — Manage leagues, League settings expanded.
  if (event.target.closest("[data-manage-settings]")) {
    leagueManageOpen = true;
    leagueSettingsOpen = true;
    try { localStorage.setItem(STORAGE.leagueSettings, JSON.stringify(true)); } catch { /* none */ }
    render({ scrollTop: true });
    requestAnimationFrame(() => document.querySelector("[data-league-settings]")?.scrollIntoView?.({ block: "start" }));
    return;
  }
  if (event.target.closest("[data-manage-close]")) {
    leagueManageOpen = false;
    if (wizard) closeWizard();
    render();
    return;
  }
  if (await handleWizardClick(event)) return;
  if (await handlePickerClick(event)) return;
  const league = event.target.closest("[data-league]");
  if (league) {
    switchLeaguePill(league.dataset.league);
    return;
  }
  const roundTab = event.target.closest("[data-round-tab]");
  if (roundTab) {
    // Normalised the moment it is read, and nothing below ever sees the raw
    // value. A retained node still carrying the removed segment must behave
    // exactly as Weekly — same active marker, same status, same request —
    // rather than as Weekly with a mates-shaped decision path behind it.
    const wanted = normaliseLeagueTab(roundTab.dataset.roundTab);
    // Reopening the week that is already showing is the picker, not a swap.
    if (wanted === "matchday" && leagueTab === "matchday") {
      // Opening the dropdown is not a screen change. No global render, no
      // request, no scroll reset — just its own container.
      toggleWeeklyPicker();
      return;
    }
    // The segment moves in the SAME task as the tap. Everything after this is
    // allowed to take its time; this is not.
    leagueTab = wanted;
    // The real close path, not just a flag: it voids any pending picker build,
    // clears the island and corrects aria-expanded.
    closeWeeklyPicker();
    markSegment(wanted);
    traceTap("segment-acknowledged", { tab: wanted });
    const needsRound = wanted === "matchday"
      && (!roundState || roundState.error || String(roundState.period) !== String(selectedPeriod));
    showResultsPanel({
      status: wanted === "season" ? "Loading season…"
        : `Loading ${weekLabelFor(selectedPeriod)}…`,
    }).then(async () => {
      if (!needsRound) return;
      await loadRoundState();
      dropRetainedPanels(activeLeague);
      await showResultsPanel({ status: `Loading ${weekLabelFor(selectedPeriod)}…` });
    });
    return;
  }
  const roundMd = event.target.closest("[data-round-md]");
  if (roundMd) {
    selectWeeklyPeriod(roundMd.dataset.roundMd);
    return;
  }
  const del = event.target.closest("[data-delete-league]");
  if (del) {
    const code = del.dataset.deleteLeague;
    const name = (leagueState?.code === code ? leagueState.name : leagueNames[code]) || code;
    if (!confirm(`Delete ${name}? This removes the league and its table for all members — picks aren't affected.`)) return;
    try {
      await api("/league/delete", { uid: uid(), code });
      forgetLeagueState(code);
      removeStoredLeague(code);
      pruneStoredLeagueNames();
      setFlash(`Deleted ${name}`);
      await loadLeagueState();
    } catch (error) {
      setFlash(error.message, "error");
    }
    render();
    return;
  }
  const nick = event.target.closest("[data-league-nick]");
  if (nick) {
    // Was prompt(), which WKWebView can decline to show — it then returns null,
    // indistinguishable from the viewer cancelling, so a rename could fail
    // without ever telling anybody or reaching the server.
    openNickDialog(nick.dataset.leagueNick);
    return;
  }

  const kick = event.target.closest("[data-kick-league]");
  if (kick) {
    const code = kick.dataset.kickLeague;
    const memberUid = kick.dataset.kickUid;
    const name = (leagueState?.code === code ? leagueState.name : leagueNames[code]) || code;
    const nick = leagueState?.table?.find((row) => row.uid === memberUid)?.nick || "this member";
    if (!confirm(`Remove ${nick} from ${name}? Their picks aren't affected and they can rejoin with the code.`)) return;
    try {
      await api("/league/kick", { uid: uid(), code, memberUid });
      setFlash(`Removed ${nick}`);
      await loadLeagueState();
    } catch (error) {
      setFlash(error.message, "error");
    }
    render();
    return;
  }
  const scoreWindow = event.target.closest("[data-score-window]");
  if (scoreWindow) {
    const matchId = scoreWindow.dataset.scoreWindow;
    const step = event.target.closest("[data-score-step]");
    if (step) {
      const [key, delta] = step.dataset.scoreStep.split(",");
      const value = scoreWindow.querySelector(`[data-score-value="${key}"]`);
      value.textContent = Math.max(0, Math.min(9, Number(value.textContent) + Number(delta)));
      return;
    }
    if (event.target.closest("[data-lock-score]")) {
      const p1 = Number(scoreWindow.querySelector('[data-score-value="p1"]').textContent);
      const p2 = Number(scoreWindow.querySelector('[data-score-value="p2"]').textContent);
      await savePick(matchId, p1, p2);
    }
  }
});

// Native shell: swipe left/right to move between the bottom-nav tabs. iOS
// reviewers expect paged content to respond to horizontal swipes, so we wire
// this up only inside the Capacitor shell (is-native). The web build is left
// exactly as-is. We never preventDefault, so vertical scrolling, momentum and
// horizontal scrollers keep their native behaviour — a gesture only switches
// tabs when it is clearly horizontal and starts on inert (non-interactive,
// non-scrolling) content such as the +/− steppers or the filter chips.
function stepView(direction) {
  const order = Array.from(document.querySelectorAll(".bottom-nav button[data-view]"))
    .map((button) => button.dataset.view);
  const index = order.indexOf(currentView);
  if (index === -1) return;
  const next = order[index + direction];
  if (next) navigateToView(next);
}

if (document.documentElement.classList.contains("is-native")) {
  const SWIPE_MIN_X = 60;          // horizontal travel required (px)
  const SWIPE_MAX_DURATION = 600;  // a flick, not a slow drag (ms)
  let swipe = null;

  const swipeBlockedBy = (target) => {
    if (!target?.closest) return true;
    // Interactive controls own their own touches (steppers, buttons, links,
    // form fields, open dialogs, and the whole score window).
    if (target.closest("button, a, input, select, textarea, dialog[open], [data-score-window]")) return true;
    // Let anything inside a horizontal scroller (e.g. the filter chips) scroll.
    for (let el = target; el && el !== document.body; el = el.parentElement) {
      const overflowX = window.getComputedStyle(el).overflowX;
      if ((overflowX === "auto" || overflowX === "scroll") && el.scrollWidth > el.clientWidth) return true;
    }
    return false;
  };

  document.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1 || swipeBlockedBy(event.target)) { swipe = null; return; }
    const touch = event.touches[0];
    swipe = { x: touch.clientX, y: touch.clientY, t: Date.now() };
  }, { passive: true });

  document.addEventListener("touchend", (event) => {
    const start = swipe;
    swipe = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    if (Date.now() - start.t > SWIPE_MAX_DURATION) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    // Require a clearly horizontal flick so we never fight vertical scrolling.
    if (Math.abs(dx) < SWIPE_MIN_X || Math.abs(dx) < Math.abs(dy) * 2) return;
    stepView(dx < 0 ? 1 : -1);  // swipe left → next tab, swipe right → previous
  }, { passive: true });
}

async function savePick(matchId, p1, p2) {
  if (!validScore(p1) || !validScore(p2)) return;
  // Measured before the optimistic write, so the prompt can tell a completing
  // save from an edit to a week that was already complete.
  const before = activeLeagueCompletion();
  const who = uid();
  picks[matchId] = { p1, p2, savedAt: Date.now() };
  busyMatch = matchId;
  render({ anchorMatchId: matchId });
  try {
    if (API) await api("/pick", { uid: uid(), nickname: playerName, matchId, p1, p2 });
    localStorage.setItem(STORAGE.picks, JSON.stringify(picks));
    // Build 41 · 5: no banner. Back to the list, where the game's own card says
    // "Pick saved" in its top-right corner for ~2 seconds (role="status").
    picks[matchId] = { ...picks[matchId], savedAt: Date.now() };
    if (expandedPickId === String(matchId)) expandedPickId = null;
    noteSaveCompletion(before, who);
    // v1.8 §4: a saved prediction is demonstrated intent — offer reminders once,
    // after the save settles. No-op on web / when already shown / non-prompt.
    scheduleReminderOffer();
  } catch (error) {
    setFlash(error.message, "error");
    delete picks[matchId];
  } finally {
    busyMatch = "";
    render({ anchorMatchId: matchId });
  }
}

// Registered after the click handler above, so a tap is always acted on before
// any repaint it triggered is allowed to replace the button it landed on.
document.addEventListener("click", flushHeldRender);

// v1.10 C10: the platform's word on the connection. Back online, the screen
// refreshes once and the bar goes; gone, the bar shows before any request fails.
if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("offline", () => setOffline(true));
  window.addEventListener("online", () => { if (offline) retryOnline(); });
}

// The sheet is a modal dialog: a tap on its backdrop (the dialog element
// itself, not a row inside it) closes it, as does Escape.
document.getElementById("leaguesSheet")?.addEventListener("click", (event) => {
  if (event.target === event.currentTarget) closeLeaguesSheet();
});

document.addEventListener("submit", async (event) => {
  // Every submit path dismisses the keyboard first; see dismissKeyboard().
  if (event.target.matches("[data-join-league], [data-restore]")) dismissKeyboard();
  if (event.target.matches("[data-join-league]")) {
    event.preventDefault();
    const data = new FormData(event.target);
    const code = String(data.get("leagueCode") || "").toUpperCase();
    // Required by the form, so this is only ever empty if the markup changed.
    const nick = String(data.get("joinNick") || "").trim().slice(0, 24);
    if (!nick) { setFlash("Add the name your mates will see", "error"); render(); return; }
    // A joiner with no profile name yet gets one, so the next league they join
    // is prefilled and nothing has to be typed twice.
    if (!playerName) {
      playerName = nick;
      localStorage.setItem(STORAGE.name, playerName);
    }
    try {
      const response = await api("/join", { uid: uid(), nickname: playerName || nick, nick, code });
      saveLeague(response.code);
      saveLeagueName(response.code, response.name);
      if (response.recovery) localStorage.setItem(STORAGE.recovery, response.recovery);
      setFlash(`Joined ${response.name}`);
      // v1.10 C7: the same path as an invite — in first, then Quick pick.
      leagueManageOpen = false;
      launchRouted = true;
      await startQuickPick(response.code, response.name, null);
      return;
    } catch (error) {
      setFlash(error.message, "error");
    }
    render();
    return;
  }
  if (event.target.matches("[data-restore]")) {
    event.preventDefault();
    try {
      const response = await api("/restore", { code: new FormData(event.target).get("recovery") });
      localStorage.setItem(STORAGE.uid, response.uid);
      localStorage.setItem(STORAGE.recovery, response.recovery);
      // They have just typed it in: the recovery moment is not owed.
      acknowledgeRecovery();
      // A new identity: nothing of the old one's credential may stay rendered.
      resetProfileRecovery();
      playerName = response.nickname || playerName;
      if (playerName) localStorage.setItem(STORAGE.name, playerName);
      leagueCodes = response.leagues || [];
      localStorage.setItem(STORAGE.leagues, JSON.stringify(leagueCodes));
      setActiveLeague(leagueCodes[0] || "", false);
      picks = response.picks || {};
      localStorage.setItem(STORAGE.picks, JSON.stringify(picks));
      await syncUserPicks(true);
      await loadLeagueState();
      setFlash("Identity and leagues restored.");
    } catch (error) {
      setFlash(error.message, "error");
    }
    render();
  }
});

document.addEventListener("toggle", (event) => {
  const week = event.target.closest?.("[data-pick-week]");
  if (week) {
    const key = week.dataset.pickWeek;
    if (week.open) {
      fillPickWeek(week);
      openPickWeeks.add(key);
    } else {
      // Collapsing hides the cards; it does not throw them away.
      openPickWeeks.delete(key);
    }
    persistPickWeeks();
    return;
  }
  const settings = event.target.closest?.("[data-league-settings]");
  if (settings) {
    leagueSettingsOpen = settings.open;
    try {
      localStorage.setItem(STORAGE.leagueSettings, JSON.stringify(leagueSettingsOpen));
    } catch {
      // As with pick sections: a full quota costs persistence, not the control.
    }
    return;
  }
  const section = event.target.closest?.("[data-pick-section]");
  if (section) {
    const key = section.dataset.pickSection;
    if (section.open) collapsedPickSections.delete(key);
    else collapsedPickSections.add(key);
    try {
      localStorage.setItem(STORAGE.pickSections, JSON.stringify([...collapsedPickSections]));
    } catch {
      // A full quota must not break collapsing; it just will not persist.
    }
    return;
  }
}, true);

// --- Per-competition notification preferences -------------------------------
// Midweek Champions League nights and Saturday Championship cards must never
// erode the Premier League core, so a member can mute a whole competition
// without losing the others. Only shown once more than one exists.

let mutedCompetitions = readJSON(STORAGE.mutedCompetitions, []);

/**
 * v1.10 P1 · the same per-competition mute, as one compact row under the Alerts
 * switches: "Competitions: Premier League ✓ · Championship ✓". Same storage,
 * same /notification-prefs call, same server filter (the 1-hour lock alert and
 * a 1.9 device's kick-off reminder), so nobody's delivery changes. Only shown
 * once more than one competition exists, and not while iOS has notifications off.
 */
function renderNotificationPrefs() {
  const row = document.getElementById("alertCompetitions");
  if (!row) return;
  const codes = availableCompetitions();
  if (codes.length < 2) { row.hidden = true; row.innerHTML = ""; return; }
  row.hidden = document.getElementById("matchdayAlertsList")?.hidden === true;
  row.innerHTML = `<span class="notif-label alert-competitions-label">Competitions:</span> <span class="alert-comp-list">${codes.map((code) => {
    const on = !mutedCompetitions.includes(code);
    const name = competitionMeta(code).short;
    return `<button type="button" class="alert-comp${on ? " is-on" : ""}" data-notif-competition="${code}" aria-pressed="${on}" aria-label="${escapeHTML(`Alerts for ${competitionMeta(code).name}`)}">${escapeHTML(name)} ${on ? "✓" : "✕"}</button>`;
  }).join('<span class="alert-comp-sep" aria-hidden="true"> · </span>')}</span>`;
}

async function saveNotificationPrefs() {
  localStorage.setItem(STORAGE.mutedCompetitions, JSON.stringify(mutedCompetitions));
  if (!API) return;
  try {
    await api("/notification-prefs", { uid: uid(), mute: mutedCompetitions });
  } catch {
    // Preferences are stored locally either way; the next launch retries.
  }
}

// Advanced settings is a native <details>; sync its open state so a re-render
// (e.g. a fixture-count step) keeps it as the host left it. `toggle` does not
// bubble, hence capture.
document.addEventListener("toggle", (event) => {
  if (wizard && event.target.matches?.("[data-wizard-advanced]")) wizard.advancedOpen = event.target.open;
}, true);

document.addEventListener("change", (event) => {
  const competition = event.target.closest("[data-wizard-competition]");
  if (competition && wizard) {
    readWizardInputs(); // name now shares this step — preserve it across the re-render
    const code = competition.dataset.wizardCompetition;
    wizard.competitions = competition.checked
      ? availableCompetitions().filter((entry) => entry === code || wizard.competitions.includes(entry))
      : wizard.competitions.filter((entry) => entry !== code);
    wizard.error = "";
    render();
    return;
  }
  const confirmSingle = event.target.closest("[data-wizard-confirm-single]");
  if (confirmSingle && wizard) {
    wizard.confirmSingle = confirmSingle.checked;
    if (confirmSingle.checked) wizard.error = "";
    return;
  }
  const alertBox = event.target.closest("[data-alert-pref]");
  if (alertBox) { setAlertPref(alertBox.dataset.alertPref, alertBox.checked); return; }
});

// v1.10 P1 · a competition in the Alerts row is a toggle button, not a box.
document.addEventListener("click", (event) => {
  const toggle = event.target.closest?.("button[data-notif-competition]");
  if (!toggle || toggle.disabled) return;
  const code = toggle.dataset.notifCompetition;
  const on = mutedCompetitions.includes(code);
  mutedCompetitions = on
    ? mutedCompetitions.filter((entry) => entry !== code)
    : [...new Set([...mutedCompetitions, code])];
  renderNotificationPrefs();
  saveNotificationPrefs();
});

/**
 * The one-step invitation join sheet (v1.8 Slice A).
 *
 * An invite that names a league the viewer is not yet in opens this sheet with
 * the league already identified, so the only thing asked is one display name.
 * It extends the existing ?league= route and the /join endpoint — no parallel
 * joining mechanism — and on success safe-switches to the joined league and
 * lands on My Picks. A taken name is reported inline, with the worker's
 * suggestions, and produces no membership.
 */
let joinSheetCode = "";
// Every opening of the sheet is a new "generation". An identification or a
// submission binds to the generation (and code) that was live when it started;
// when a later opening, or a close, supersedes it, its async answer applies
// NOTHING — it never renames the current sheet, shows another league's error,
// saves the wrong league, or navigates. Closing the sheet supersedes too.
let joinSheetGeneration = 0;
let joinSubmitInFlight = false;

function openJoinSheet(code) {
  const generation = ++joinSheetGeneration; // supersede any in-flight identify/submit
  joinSheetCode = String(code || "").toUpperCase();
  joinSubmitInFlight = false;
  const code0 = joinSheetCode;
  const dialog = document.getElementById("joinDialog");
  const nameEl = document.getElementById("joinLeagueName");
  const introEl = document.getElementById("joinIntro");
  const input = document.getElementById("joinDisplayName");
  const submit = document.getElementById("joinSubmit");
  clearJoinFeedback();
  nameEl.textContent = "Joining league…";
  introEl.textContent = "Pick the name your mates will see, then you're in.";
  input.value = playerName || "";
  submit.disabled = false;
  if (!dialog.open) dialog.showModal();
  // True once this sheet has been closed or replaced by a newer opening: a late
  // answer to it must touch nothing.
  const superseded = () => generation !== joinSheetGeneration || joinSheetCode !== code0 || !dialog.open;
  // Identify the league by name through the existing read path. Unknown or
  // deleted leagues fail honestly, in the sheet, without a membership attempt.
  api(`/state?code=${encodeURIComponent(code0)}`)
    .then((state) => {
      if (superseded()) return;
      // A /state answer that names a DIFFERENT league is never adopted — even
      // when it carries a name. We only trust an answer for the code we asked
      // about (Slice A/E).
      const returned = String(state.code || "").toUpperCase();
      if (returned && returned !== code0) return;
      nameEl.textContent = `Join ${state.name || code0}`;
    })
    .catch(() => {
      if (superseded()) return;
      nameEl.textContent = "League not found";
      introEl.textContent = "This invitation link is unknown or has expired. Check the code with whoever invited you.";
      input.disabled = true;
      submit.disabled = true;
    });
}

function clearJoinFeedback() {
  const taken = document.getElementById("joinTaken");
  const suggestions = document.getElementById("joinSuggestions");
  taken.hidden = true; taken.textContent = "";
  suggestions.hidden = true; suggestions.replaceChildren();
  document.getElementById("joinDisplayName").disabled = false;
}

function showJoinSuggestions(message, suggestions) {
  const taken = document.getElementById("joinTaken");
  const box = document.getElementById("joinSuggestions");
  taken.textContent = message || "That name is taken in this league.";
  taken.hidden = false;
  box.replaceChildren();
  for (const name of suggestions || []) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "join-suggestion";
    chip.dataset.joinSuggestion = name;
    chip.textContent = name;
    box.appendChild(chip);
  }
  box.hidden = !(suggestions && suggestions.length);
}

async function submitJoinSheet() {
  const dialog = document.getElementById("joinDialog");
  const input = document.getElementById("joinDisplayName");
  const submit = document.getElementById("joinSubmit");
  const nick = String(input.value || "").trim().slice(0, 24);
  if (!nick) { showJoinSuggestions("Add the name your mates will see.", []); return; }
  if (joinSubmitInFlight) return; // one request per sheet — a double-submit is ignored
  // Bind this submission to the sheet open right now, and send THAT code — never
  // the mutable current one — so a sheet that changes mid-flight cannot make us
  // save or join the wrong league.
  const generation = joinSheetGeneration;
  const code0 = joinSheetCode;
  const superseded = () => generation !== joinSheetGeneration || joinSheetCode !== code0;
  joinSubmitInFlight = true;
  clearJoinFeedback();
  submit.disabled = true;
  // A brand-new joiner adopts this as their profile name too, so a later league
  // is prefilled — mirrors the existing manual join.
  const profileName = playerName || nick;
  try {
    const response = await fetch(`${API}/join`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ uid: uid(), nickname: profileName, nick, code: code0, appVersion: APP_VERSION }),
    });
    const data = await response.json().catch(() => ({}));
    // A late answer to a sheet the viewer has moved on from (or closed) applies
    // nothing: no suggestions in another league's sheet, no save, no navigation.
    if (superseded()) return;
    if (response.status === 409 && data.taken) {
      joinSubmitInFlight = false;
      submit.disabled = false;
      showJoinSuggestions(data.error, data.suggestions);
      return;
    }
    if (response.status === 503) {
      // No atomic authority right now — retryable, and nothing was written.
      joinSubmitInFlight = false;
      submit.disabled = false;
      showJoinSuggestions(data.error || "Joining is busy right now — please try again in a moment.", []);
      return;
    }
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    if (!playerName) { playerName = nick; localStorage.setItem(STORAGE.name, playerName); }
    if (data.recovery) localStorage.setItem(STORAGE.recovery, data.recovery);
    // v1.10 C7: THIS is the membership — made on the server by /join and
    // stored on the phone here, before Quick pick opens. Quitting Quick pick,
    // or the app being killed in the middle of it, cannot undo it.
    saveLeague(data.code);
    saveLeagueName(data.code, data.name);
    dialog.close();
    setFlash(`Joined ${data.name}`);
    launchRouted = true;
    // Quick pick, then the v1.8 recovery moment (the code is already in
    // storage and in Profile), then the screen Quick pick was left for.
    await startQuickPick(data.code, data.name, data.recovery || null);
  } catch (error) {
    if (superseded()) return;
    joinSubmitInFlight = false;
    submit.disabled = false;
    showJoinSuggestions(error.message, []);
  }
}

document.getElementById("joinForm").addEventListener("submit", (event) => {
  event.preventDefault();
  submitJoinSheet();
});
document.getElementById("joinDialog").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-join-suggestion]");
  if (chip) {
    document.getElementById("joinDisplayName").value = chip.dataset.joinSuggestion;
    clearJoinFeedback();
    return;
  }
  if (event.target.closest("[data-join-cancel]")) {
    document.getElementById("joinDialog").close();
    return;
  }
  if (event.target.closest("[data-join-recover]")) {
    // Returning players go to the existing restore surface, not a new route.
    document.getElementById("joinDialog").close();
    navigateToView("league");
  }
});
document.getElementById("joinDialog").addEventListener("close", () => {
  // Closing supersedes any identification or submission still in flight, so a
  // late answer to a dismissed sheet never reopens, renames or navigates.
  joinSheetGeneration++;
  joinSubmitInFlight = false;
  restoreViewport();
});

// --- v1.10 Slice C · 7 — Quick pick --------------------------------------------
//
// Straight after joining: the new league's open games one at a time, with big
// + and − buttons. The membership already exists (made by the nickname tap), so
// nothing here can lose it. Two ways out at any moment: "Finish later" (to
// League; every saved pick is kept) and "Skip this match for now" (that game
// only). A full-screen layer over the tabs, like the fixture picker.
let quickPick = null;

async function startQuickPick(code, name, recovery = null) {
  quickPick = { code, name: name || leagueNames[code] || code, ids: null, i: 0, scores: {}, saved: {},
    error: "", saving: false, recovery };
  const mine = quickPick;
  renderQuickPick();
  // The league's line-up and its fixtures — the joined league is already the
  // selected one (saveLeague).
  try { await loadLeagueState(); } catch { /* answered from cache, or the list stays empty */ }
  await Promise.allSettled([loadFixturesForLeagues()]);
  if (quickPick !== mine) return;
  const ids = unpickedFor(code).sort(byKickoffAsc).map((fixture) => String(fixture.id));
  if (!ids.length) { finishQuickPick("league"); return; }
  mine.ids = ids;
  renderQuickPick();
}

function finishQuickPick(destination) {
  if (!quickPick) return;
  const savedAny = Object.values(quickPick.saved || {}).some(Boolean);
  quickPick = null;
  renderQuickPick();
  // The first natural stop after joining. A code issued by this join is
  // already stored (the join saved it); one owed from before is offered too.
  // v1.10 F: then, if this Quick pick saved any picks — "You're in" — the
  // one-time alerts ask (it never covers the recovery code: it follows it).
  offerRecovery(() => {
    navigateToView(destination);
    if (savedAny) scheduleReminderOffer("youre-in");
  });
}

function quickPickAdvance() {
  const qp = quickPick;
  if (!qp?.ids) return;
  qp.error = "";
  if (qp.i >= qp.ids.length - 1) {
    const all = qp.ids.every((id) => qp.saved[id]);
    if (all) setFlash(`All ${qp.ids.length} ${qp.ids.length === 1 ? "pick" : "picks"} saved.`);
    finishQuickPick("picks");
    return;
  }
  qp.i += 1;
  renderQuickPick();
}

function quickPickStep(side, delta) {
  const qp = quickPick;
  if (!qp?.ids || qp.saving) return;
  const id = qp.ids[qp.i];
  const score = [...(qp.scores[id] || [null, null])];
  const current = score[side];
  score[side] = current == null ? (delta > 0 ? 1 : 0) : clamp(current + delta, 0, 9);
  qp.scores[id] = score;
  qp.error = "";
  renderQuickPick();
}

async function saveQuickPick() {
  const qp = quickPick;
  if (!qp?.ids || qp.saving) return;
  const id = qp.ids[qp.i];
  const [p1, p2] = qp.scores[id] || [];
  if (p1 == null || p2 == null) return;
  qp.saving = true;
  renderQuickPick();
  try {
    if (API) await api("/pick", { uid: uid(), nickname: playerName, matchId: id, p1, p2 });
    picks[id] = { p1, p2, savedAt: Date.now() };
    localStorage.setItem(STORAGE.picks, JSON.stringify(picks));
    if (quickPick !== qp) return;
    qp.saved[id] = true;
    qp.saving = false;
    quickPickAdvance();
  } catch (error) {
    if (quickPick !== qp) return;
    qp.saving = false;
    qp.error = isNetworkError(error)
      ? "No connection — this pick isn't saved yet. Try again, or skip it for now."
      : error.message;
    renderQuickPick();
  }
}

function quickPickHtml(qp = quickPick) {
  const top = (count) => `<div class="qp-top">
      <button type="button" class="qp-link" data-qp-back ${!qp.ids || qp.i === 0 ? "disabled" : ""} aria-label="Previous match">‹ Back</button>
      <span class="qp-count" id="qpTitle">${escapeHTML(count)}</span>
      <button type="button" class="qp-link" data-qp-later>Finish later</button>
    </div>
    <p class="qp-in">\u2713 You're in ${escapeHTML(qp.name)}</p>`;
  if (!qp.ids) {
    return `${top("QUICK PICK")}<p class="qp-loading" role="status">Getting this week's games…</p>`;
  }
  const id = qp.ids[qp.i];
  const fixture = fixtureById(id) || { player1: "Home", player2: "Away" };
  const [home, away] = qp.scores[id] || [null, null];
  const ready = home != null && away != null;
  const last = qp.i >= qp.ids.length - 1;
  const comp = competitionOfFixture(id);
  const when = fixture.startAt ? shortKickoff(fixture.startAt) : "";
  const side = (name, score, index) => `<div class="qp-side">
      ${teamBadge(name)}
      <span class="qp-team">${escapeHTML(name)}</span>
      <button type="button" class="qp-step qp-up" data-qp-step="${index}" data-qp-delta="1" aria-label="${escapeHTML(`${name}: one more goal`)}">+</button>
      <span class="qp-score${score == null ? " is-empty" : ""}" aria-label="${escapeHTML(`${name} ${score == null ? "no score yet" : `${score} ${score === 1 ? "goal" : "goals"}`}`)}">${score == null ? "\u2013" : score}</span>
      <button type="button" class="qp-step qp-down" data-qp-step="${index}" data-qp-delta="-1" aria-label="${escapeHTML(`${name}: one goal fewer`)}">\u2212</button>
    </div>`;
  const dots = qp.ids.map((dotId, k) => `<span class="qp-dot${k === qp.i ? " is-on" : qp.saved[dotId] ? " is-saved" : ""}"></span>`).join("");
  const label = !ready ? "Set both scores to save"
    : `Save ${home}-${away} \u00b7 ${last ? "finish" : "next match \u203a"}`;
  return `${top(`QUICK PICK \u00b7 ${qp.i + 1} OF ${qp.ids.length}`)}
    <p class="qp-hint">Tap <b>+</b> and <b>\u2212</b> \u00b7 🎯 exact score = 5 points</p>
    <div class="qp-dots" aria-hidden="true">${dots}</div>
    <div class="qp-match">
      <p class="qp-when">${escapeHTML([when, comp ? competitionMeta(comp).name : ""].filter(Boolean).join(" \u00b7 "))}</p>
      ${fixture.id ? matchIntelStrip(fixture) : ""}
      <div class="qp-sides" role="group" aria-label="${escapeHTML(`${fixture.player1} v ${fixture.player2}`)}">
        ${side(fixture.player1, home, 0)}<span class="qp-dash" aria-hidden="true">\u2013</span>${side(fixture.player2, away, 1)}
      </div>
      ${fixture.id ? formGuide(fixture) : ""}
      ${fixture.id ? `<div class="qp-forecast">${probabilityStrip(fixture)}</div>` : ""}
    </div>
    ${qp.error ? `<p class="qp-error" role="alert">${escapeHTML(qp.error)}</p>` : ""}
    <button type="button" class="qp-save" data-qp-save ${ready && !qp.saving ? "" : "disabled"}>${escapeHTML(qp.saving ? "Saving\u2026" : label)}</button>
    <button type="button" class="qp-skip" data-qp-skip>Skip this match for now</button>`;
}

function renderQuickPick() {
  let layer = document.getElementById("quickPickLayer");
  if (!quickPick) { if (layer) { layer.hidden = true; layer.innerHTML = ""; } return; }
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "quickPickLayer";
    layer.className = "quick-pick";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.setAttribute("aria-labelledby", "qpTitle");
    document.body.append(layer);
  }
  layer.hidden = false;
  layer.innerHTML = quickPickHtml();
}

document.addEventListener("click", (event) => {
  if (!quickPick) return;
  const step = event.target.closest("[data-qp-step]");
  if (step) { quickPickStep(Number(step.dataset.qpStep), Number(step.dataset.qpDelta)); return; }
  if (event.target.closest("[data-qp-save]")) { saveQuickPick(); return; }
  if (event.target.closest("[data-qp-skip]")) { quickPickAdvance(); return; }
  if (event.target.closest("[data-qp-back]") && quickPick.ids && quickPick.i > 0) { quickPick.i -= 1; quickPick.error = ""; renderQuickPick(); return; }
  if (event.target.closest("[data-qp-later]")) finishQuickPick("league");
});

/**
 * v1.8 recovery onboarding — the one-time moment shown right after a join or a
 * create, before the player continues. It ONLY displays the code. It never
 * touches the clipboard on its own: copying happens solely on the explicit
 * "Copy code" tap, and the clipboard is never cleared. The credential is
 * display-only here (textContent, never innerHTML, never logged) and its later
 * home is behind the Profile avatar, never a league screen, share card or
 * diagnostics blob.
 */
let recoveryContinue = null;

// --- v1.10 · the recovery moment is shown until it is ACKNOWLEDGED ------------
//
// Once per player, and not skippable for good by any route: it is owed while
// this device holds a recovery code and the player has not tapped Continue on
// it. The flag is written ONLY by that tap (not by Escape, not by an alert
// that closes it, not by a kill). Until then it is offered at the next natural
// stop: leaving Quick pick, or once the opening screen settles on a launch
// that no alert or link directed. Profile keeps the code either way.
const recoveryAckKey = () => `prem_oracle_recovery_ack:${uid()}`;
const recoveryAcknowledged = () => localStorage.getItem(recoveryAckKey()) === "1";
function acknowledgeRecovery() { try { localStorage.setItem(recoveryAckKey(), "1"); } catch { /* quota: asked again next time */ } }
const recoveryOwed = () => !!localStorage.getItem(STORAGE.recovery) && !recoveryAcknowledged();

/** Something the player is in the middle of, which the moment must not cover. */
function screenIsBusy() {
  if (quickPick) return true;
  return ["joinDialog", "profileDialog", "leaguesSheet", "notifyDialog", "nickDialog", "recoveryDialog", "alertExamples"]
    .some((id) => document.getElementById(id)?.open);
}

/**
 * Offer the moment if it is owed and nothing is in the way; then (or
 * straight away, if not shown) carry on to `then`.
 */
function offerRecovery(then = null) {
  const go = typeof then === "function" ? then : () => {};
  if (!recoveryOwed() || screenIsBusy()) { go(); return false; }
  openRecoveryOnboarding(localStorage.getItem(STORAGE.recovery), go);
  return true;
}

function openRecoveryOnboarding(code, onContinue, moment = "join") {
  recoveryContinue = typeof onContinue === "function" ? onContinue : null;
  // v1.10 F: the same words after a create as after a join; only the eyebrow says which.
  const eyebrow = document.getElementById("recoveryEyebrow");
  if (eyebrow) eyebrow.textContent = moment === "create" ? "League created" : "You're in";
  const dialog = document.getElementById("recoveryDialog");
  const codeEl = document.getElementById("recoveryCode");
  const copied = document.getElementById("recoveryCopied");
  const copyBtn = document.getElementById("recoveryCopy");
  codeEl.textContent = code || "";
  copied.hidden = true;
  copied.textContent = "";
  copyBtn.disabled = false;
  if (!dialog.open) dialog.showModal();
}

// Only ever from the explicit Copy tap. Confirms on success; on failure it says
// so honestly and leaves the code on screen to copy by hand.
// Profile's recovery view reuses it verbatim, pointed at its own two elements.
async function copyRecovery(codeId = "recoveryCode", copiedId = "recoveryCopied") {
  const code = document.getElementById(codeId).textContent;
  const copied = document.getElementById(copiedId);
  if (!code) return;
  try {
    if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("clipboard unavailable");
    await navigator.clipboard.writeText(code);
    copied.textContent = "Copied.";
  } catch {
    copied.textContent = "Couldn't copy automatically — select the code above and save it by hand.";
  }
  // Closed (or hidden) while the clipboard was answering: the code has been
  // cleared, and a confirmation must not be written back into the empty view.
  if (document.getElementById(codeId).textContent !== code) { copied.textContent = ""; return; }
  copied.hidden = false;
}

// Runs the stored continuation exactly once. A second close (or an Escape after
// Continue) does nothing.
function continueRecovery() {
  const go = recoveryContinue;
  recoveryContinue = null;
  if (go) go();
}

document.getElementById("recoveryDialog").addEventListener("click", (event) => {
  if (event.target.closest("[data-recovery-copy]")) copyRecovery();
  // THE acknowledgement — the only write of the flag. Then the dialog closes
  // as its form would (the close event runs the continuation).
  if (event.target.closest("[data-recovery-continue]")) {
    event.preventDefault();
    acknowledgeRecovery();
    document.getElementById("recoveryDialog").close();
  }
});
/**
 * Takes the dialog's copy of the code back out of the DOM once it has closed.
 * Every route — Continue, Escape, a programmatic close() — ends in the one
 * "close" event, so this runs for all of them. Only the rendered copy goes:
 * the stored credential Profile reveals is untouched.
 */
function clearRecoveryOnboarding() {
  document.getElementById("recoveryCode").textContent = "";
  const copied = document.getElementById("recoveryCopied");
  copied.textContent = "";
  copied.hidden = true;
}

document.getElementById("recoveryDialog").addEventListener("close", () => {
  clearRecoveryOnboarding();
  continueRecovery();
  restoreViewport();
});

// v1.8 §4: "Remind me" is the only path to the native permission dialog. "Not
// now", the × and any dismissal (Escape, backdrop) all close without asking —
// the shown flag was already set, so nothing re-pressures the player.
document.getElementById("notifyDialog").addEventListener("click", (event) => {
  if (event.target.closest("[data-notify-allow]")) { requestReminders(); return; }
  if (event.target.closest("[data-notify-later], [data-notify-dismiss]")) {
    const dialog = document.getElementById("notifyDialog");
    // v1.10 P1: a "Not now" (or ×) on the FIRST ask earns the one second ask.
    if (dialog.dataset.ask !== "second") { try { localStorage.setItem(notifyDeclinedKey(), "1"); } catch { /* quota: no second ask */ } }
    dialog.close();
  }
});

/**
 * v1.10 E · Profile's season stats: "🎯 N exact score(s) this season". Counted
 * from this player's own picks against final scores — a fixture two leagues
 * share is one exact score, not two. Nothing at all before the first one.
 */
function seasonExactCount() {
  let n = 0;
  for (const [id, pick] of Object.entries(picks || {})) {
    const match = fixtureById(id);
    if (!match || !pick || matchweekRowState(match) !== "settled") continue;
    const actual = finalScore(match);
    if (actual && scorePickLocal(pick, { p1: actual[0], p2: actual[1] }).exact) n += 1;
  }
  return n;
}
function renderProfileStats() {
  const el = document.getElementById("profileStats");
  if (!el) return;
  const n = seasonExactCount();
  el.hidden = n === 0;
  el.textContent = n ? `🎯 ${n} exact score${n === 1 ? "" : "s"} this season` : "";
}

document.getElementById("profileButton").addEventListener("click", () => {
  document.getElementById("playerName").value = playerName;
  renderProfileStats();
  renderProfileLeagues();
  renderNotificationPrefs();
  renderMatchdayAlerts();
  // Later recovery access lives here, behind the avatar — and it opens with
  // the code NOT on screen. It is shown only on an explicit tap.
  resetProfileRecovery();
  document.getElementById("profileDialog").showModal();
});

/**
 * v1.8.1 Profile recovery view.
 *
 * Profile used to print the credential the moment it opened, so anybody who
 * glanced at an open Profile — or a screen share — saw it. Now the panel holds
 * a "View recovery code" button and nothing else. The code goes into the DOM
 * only on that tap, as text, read from storage at that moment so it is the
 * CURRENT identity's; it is copied only on an explicit "Copy code"; and it is
 * taken out of the DOM again on "Hide code", whenever Profile closes, and
 * whenever the identity changes or a restore completes. Once a player has
 * deliberately revealed it, what they do with their own screen is theirs —
 * this hides it from the next glance, not from a screenshot.
 */
function resetProfileRecovery() {
  document.getElementById("profileRecoveryCode").textContent = "";
  document.getElementById("profileRecoveryRevealed").hidden = true;
  const copied = document.getElementById("profileRecoveryCopied");
  copied.textContent = "";
  copied.hidden = true;
  document.getElementById("profileRecoveryMissing").hidden = true;
  document.getElementById("profileRecoveryView").hidden = false;
}

function revealProfileRecovery() {
  const rec = localStorage.getItem(STORAGE.recovery);
  const codeEl = document.getElementById("profileRecoveryCode");
  resetProfileRecovery();
  if (!rec) {
    // Honest, and nothing secret in it.
    document.getElementById("profileRecoveryMissing").hidden = false;
    return;
  }
  codeEl.textContent = rec;
  document.getElementById("profileRecoveryRevealed").hidden = false;
  document.getElementById("profileRecoveryView").hidden = true;
  document.getElementById("profileRecoveryHide").focus?.();
}

function hideProfileRecovery() {
  resetProfileRecovery();
  document.getElementById("profileRecoveryView").focus?.();
}

document.getElementById("profileDialog").addEventListener("click", (event) => {
  // v1.10: choosing a league in Profile sets the one shared league.
  const pickLeague = event.target.closest("[data-profile-league]");
  if (pickLeague) {
    document.getElementById("profileDialog").close();
    chooseLeague(pickLeague.dataset.profileLeague);
    return;
  }
  if (event.target.closest("[data-profile-recovery-view]")) revealProfileRecovery();
  else if (event.target.closest("[data-profile-recovery-copy]")) copyRecovery("profileRecoveryCode", "profileRecoveryCopied");
  else if (event.target.closest("[data-profile-recovery-hide]")) hideProfileRecovery();
});
document.getElementById("profileDialog").addEventListener("close", resetProfileRecovery);
// Another tab restoring a different identity changes it under this one.
window.addEventListener("storage", (event) => {
  // key is null when another tab cleared storage outright.
  if (event.key === null || event.key === STORAGE.uid || event.key === STORAGE.recovery) resetProfileRecovery();
});

document.getElementById("profileForm").addEventListener("submit", (event) => {
  event.preventDefault();
  playerName = document.getElementById("playerName").value.trim().slice(0, 24);
  localStorage.setItem(STORAGE.name, playerName);
  document.getElementById("profileDialog").close();
  restoreViewport();
  render();
  // The name is the viewer's identity in every league that has not been given
  // one of its own, so it has to reach the server as well as this device.
  syncProfileName();
});

/**
 * Pushes the profile name to the server, which seeds it into any league where
 * the viewer is still the default "Anon". Leagues with a chosen name are left
 * alone. Best-effort: the local name is already saved, and the next save or
 * league rename will carry it if this one cannot.
 */
async function syncProfileName() {
  if (!API || !playerName) return;
  try {
    const result = await api("/profile", { uid: uid(), nickname: playerName });
    try { localStorage.setItem(STORAGE.syncedName, playerName); } catch { /* quota */ }
    for (const code of result.updated || []) applyNickLocally(code, uid(), result.nickname);
    if (result.updated?.length) {
      setFlash(`Now showing as ${result.nickname} in ${countPhrase(result.updated.length, "league")}`);
      render();
    }
  } catch {
    // Nothing to tell the viewer: their name is saved, and it will propagate on
    // the next attempt rather than being lost.
  }
}

// Cancel, Escape and the close button never reach the submit handler, but they
// dismiss the keyboard just the same, so the viewport has to be put back for
// all of them.
// --- Renaming yourself in one league ----------------------------------------
// A real field rather than prompt(): WKWebView may decline to present a
// prompt, and it returns null when it does — the same value as "cancelled" —
// so the rename vanished with no error, no feedback and nothing sent.

let nickDialogCode = "";

function openNickDialog(code) {
  nickDialogCode = code;
  const dialog = document.getElementById("nickDialog");
  const input = document.getElementById("leagueNick");
  const name = (leagueState?.code === code ? leagueState.name : leagueNames[code]) || code;
  input.value = leagueState?.table?.find((row) => row.uid === uid())?.nick || playerName || "";
  document.getElementById("nickHint").textContent = `Only your mates in ${name} see it.`;
  dialog.showModal();
  // Selecting rather than just focusing means typing replaces the old name,
  // which is what renaming usually means.
  input.select?.();
}

document.getElementById("nickForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const code = nickDialogCode;
  const trimmed = document.getElementById("leagueNick").value.trim().slice(0, 24);
  document.getElementById("nickDialog").close();
  restoreViewport();
  if (!code) return;
  if (!trimmed) { setFlash("Name can't be empty", "error"); render(); return; }
  try {
    const result = await api("/league/nick", { uid: uid(), code, nick: trimmed });
    // Write through the cached state and repaint on the spot. The server read
    // that follows goes via a KV list, which can lag its own write by up to a
    // minute — long enough for the banner to say the new name while the table
    // underneath still said "Anon".
    applyNickLocally(code, uid(), result.nick);
    setFlash(`Now showing as ${result.nick} in this league`);
    render();
    await loadLeagueState();
  } catch (error) {
    // Whatever went wrong, the viewer hears about it — the old silence is the
    // bug being fixed here.
    setFlash(error.message, "error");
  }
  render();
});

document.getElementById("nickDialog").addEventListener("close", restoreViewport);

document.addEventListener("click", (event) => {
  if (!event.target.closest("[data-copy-diagnostics]")) return;
  const text = diagnosticsText();
  navigator.clipboard?.writeText(text)
    .then(() => setFlash("Diagnostics copied — paste them to Adam"))
    .catch(() => setFlash(text, "error"))
    .finally(render);
});
document.getElementById("profileDialog").addEventListener("close", restoreViewport);

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((registration) => {
    showUpdatePrompt(registration);
    registration.update().catch(() => {});
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) showUpdatePrompt(registration);
      });
    });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (updateReloading) return;
    updateReloading = true;
    if (pendingUpdateReload) location.reload();
  });
}

async function setupNativePushNotifications() {
  const cap = window.Capacitor;
  const push = window.capacitorPushNotifications?.PushNotifications || cap?.Plugins?.PushNotifications;
  if (!cap?.isNativePlatform?.() || !push) return;
  try {
    await push.addListener("registration", registerPushToken);
    await push.addListener("registrationError", () => {});
    await push.addListener("pushNotificationActionPerformed", async (event) => {
      // Foreground, background and closed all arrive here; the payload is the
      // same in each case, so there is one path rather than three.
      const data = event?.notification?.data ?? event?.data ?? null;
      try {
        await openNotificationTarget(readNotificationRoute(data));
      } catch {
        currentView = "picks";
        render({ scrollTop: true });
      }
    });
    // v1.8 §4: launch never asks. If permission is ALREADY granted we register
    // straight away (no explanation); "prompt" is deferred to the contextual
    // ask after the first saved prediction; "denied" is left alone.
    const permission = await push.checkPermissions();
    if (permission.receive === "granted") await push.register();
  } catch {
    // Native notification permission is optional; the app remains fully usable.
  }
}

// v1.8 §4 contextual notification ask.
//
// Shown at most once, only after a prediction has been saved, only on native,
// and only when permission is still "prompt": granted registers at launch with
// no explanation, and denied is never pressured again. The native iOS dialog is
// reachable ONLY from the explicit "Remind me" action (requestReminders).
let reminderOfferScheduled = false;

// Scoped to the current identity: a device shared or restored to a different
// account gets its own one-time ask, and the "shown" state never leaks between
// player identities.
const notifyAskKey = () => `${STORAGE.notifyAsk}:${uid()}`;

// v1.10 F: the ask comes after the FIRST PICKS are saved — at the end of Quick
// pick ("You're in"), or on the first save in My Picks for a player who never
// went through Quick pick (a league's creator). Never at launch, never on the
// join itself, never over Quick pick or another sheet. `moment` only words it.
let reminderOfferMoment = "save";

function scheduleReminderOffer(moment = "save") {
  if (reminderOfferScheduled) return;
  if (localStorage.getItem(notifyAskKey()) === "shown") return;
  reminderOfferScheduled = true;
  reminderOfferMoment = moment;
  // Let the save visibly settle (the "Saved" chip and flash) before we ask.
  setTimeout(() => { reminderOfferScheduled = false; maybeOfferReminders(); }, 900);
}

async function maybeOfferReminders() {
  if (localStorage.getItem(notifyAskKey()) === "shown") return;   // at most once, per identity
  const cap = window.Capacitor;
  const push = window.capacitorPushNotifications?.PushNotifications || cap?.Plugins?.PushNotifications;
  if (!cap?.isNativePlatform?.() || !push) return;                   // web / no plugin → quiet
  let permission;
  try { permission = await push.checkPermissions(); } catch { return; }
  if (permission.receive !== "prompt") return;                      // granted or denied → don't ask
  // v1.10 F: never over Quick pick or another sheet (the recovery code above
  // all). Not marked shown, so the end of Quick pick or the next save asks.
  if (screenIsBusy()) return;
  // Marked shown the moment it appears, so a dismissal is never re-pressured.
  localStorage.setItem(notifyAskKey(), "shown");
  const dialog = document.getElementById("notifyDialog");
  if (dialog) dialog.dataset.ask = "first";
  setNotifyCopy("first", reminderOfferMoment);
  if (dialog && !dialog.open) dialog.showModal();
}

/**
 * v1.10 P1 · ONE gentle second ask. A player who said "Not now" (or ×) to the
 * soft prompt, with iOS itself never asked, is asked once more the first time
 * they open Week complete on a settled round from Results: "Want a ping when
 * the podium's in?". Never if iOS has answered, never over another sheet,
 * never at launch or from an alert (only the player's own tap opens it), and
 * after this one, never again — Profile → Alerts still works.
 */
const notifyDeclinedKey = () => `${STORAGE.notifyAsk}:declined:${uid()}`;
const notifySecondKey = () => `${STORAGE.notifyAsk}:second:${uid()}`;

function secondAskOwed() {
  return localStorage.getItem(notifyAskKey()) === "shown"
    && localStorage.getItem(notifyDeclinedKey()) === "1"
    && localStorage.getItem(notifySecondKey()) !== "shown";
}

function scheduleSecondReminderAsk() {
  if (secondAskScheduled || !secondAskOwed()) return;
  secondAskScheduled = true;
  // After the podium has drawn, as the first ask waits for a save to settle.
  setTimeout(() => { secondAskScheduled = false; maybeSecondReminderAsk(); }, 900);
}

async function maybeSecondReminderAsk() {
  if (!secondAskOwed() || !weekCompleteByTap || roundCompleteOpen == null) return;
  const cap = window.Capacitor;
  const push = window.capacitorPushNotifications?.PushNotifications || cap?.Plugins?.PushNotifications;
  if (!cap?.isNativePlatform?.() || !push) return;
  let permission;
  try { permission = await push.checkPermissions(); } catch { return; }
  if (permission.receive !== "prompt") return;                      // iOS has answered: never
  if (screenIsBusy()) return;                                       // not over a sheet; next visit may
  localStorage.setItem(notifySecondKey(), "shown");                 // shown once, whatever is tapped
  const dialog = document.getElementById("notifyDialog");
  if (!dialog || dialog.open) return;
  dialog.dataset.ask = "second";
  setNotifyCopy("second");
  dialog.showModal();
}

/** The soft prompt's words: the first ask, or the podium's second ask. */
function setNotifyCopy(ask, moment = "save") {
  const eyebrow = document.getElementById("notifyEyebrow");
  const title = document.getElementById("notifyTitle");
  const hint = document.getElementById("notifyHint");
  const second = ask === "second";
  if (eyebrow) { eyebrow.hidden = second; eyebrow.textContent = moment === "youre-in" ? "You're in" : "Nice pick"; }
  if (title) title.textContent = second ? "Want a ping when the podium's in?" : "Want a nudge before kick-off?";
  if (hint) hint.hidden = second;
}

// The ONLY path that may trigger the native iOS permission dialog.
async function requestReminders() {
  const dialog = document.getElementById("notifyDialog");
  if (dialog) dialog.close();
  const push = window.capacitorPushNotifications?.PushNotifications || window.Capacitor?.Plugins?.PushNotifications;
  if (!push) return;
  try {
    const permission = await push.requestPermissions();
    if (permission.receive === "granted") await push.register();
  } catch {
    // Denied or unavailable — prediction entry is unaffected.
  }
}

// v1.8 §6 restrained rating request.
//
// Uses Apple's native review mechanism through a feature-detected Capacitor
// bridge (the community in-app-review plugin's shape). The SYSTEM decides
// whether the prompt actually appears; we never gate by sentiment, never ask for
// a positive rating, and never assume it was shown. Attempted at most once per
// player identity AND app version, and only after a fully settled week the
// player took part in has rendered and the interface has stabilised. Never on
// launch, onboarding, joining, creating or while predicting. Quiet on web /
// when the bridge is absent or fails.
let reviewScheduled = false;

// Scoped to identity + version so one account (or an older build) never
// suppresses another's single eligible ask.
const ratingAskedKey = () => `${STORAGE.ratingAsked}:${uid()}:${APP_BUILD}`;

function participatedInRound(round) {
  for (const id of slateIdsOf(round) || []) if (picks[id]) return true;
  return false;
}

function scheduleRoundReview(round) {
  if (reviewScheduled) return;
  if (!round || !round.complete) return;                          // fully settled week only
  if (localStorage.getItem(ratingAskedKey()) === "asked") return; // at most once per identity+version
  if (!participatedInRound(round)) return;                        // must have taken part
  reviewScheduled = true;
  // Only after the completed result has rendered and the interface is stable.
  setTimeout(() => { reviewScheduled = false; maybeRequestReview(); }, 1200);
}

async function maybeRequestReview() {
  if (localStorage.getItem(ratingAskedKey()) === "asked") return;
  const cap = window.Capacitor;
  const review = window.capacitorInAppReview?.InAppReview || cap?.Plugins?.InAppReview;
  // Web, no native bridge, or a bridge without the method → stay quiet.
  if (!cap?.isNativePlatform?.() || !review || typeof review.requestReview !== "function") return;
  // Marked on attempt: iOS controls whether the prompt shows, so we can neither
  // know nor claim it appeared — we simply never attempt again for this identity
  // and version.
  localStorage.setItem(ratingAskedKey(), "asked");
  try { await review.requestReview(); } catch { /* system-controlled; continue quietly */ }
}

// Pull a ?league=CODE invite out of an incoming URL (universal link or web).
function leagueCodeFromUrl(url) {
  try {
    return new URL(url, location.href).searchParams.get("league")?.toUpperCase() || "";
  } catch {
    return "";
  }
}

/* --- v1.9 §1: one router from a link to a screen ---------------------------
 *
 * Every link the app is handed — an invite on a cold or warm launch, and from
 * the reveal alerts a notification tap — is decided here, once. It only ever
 * READS a link: identity, recovery and picks are never written from one, and a
 * league is never joined without the viewer's own tap on the join sheet.
 */

/** What a link asks for — a league and the screen to open it on — or null. */
function linkRoute(url) {
  let search = "";
  try { search = new URL(url, location.href).search; } catch { return null; }
  // v1.9 Slice 2: a matchday screen names no league — the screen itself works
  // out which of the viewer's leagues it covers, from the server's answer.
  const matchday = matchdayRouteFromSearch(search);
  if (matchday) return matchday;
  // v1.12: a darts invite (?darts=CODE).
  const dartsCodeInLink = (typeof dartsOwns === "function") ? dartsLinkFromUrl(url) : "";
  if (dartsCodeInLink) return { darts: dartsCodeInLink };
  const league = leagueCodeFromUrl(url);
  if (!league) return null;
  return { league, view: requestedView(search) || "picks" };
}

/**
 * Take the viewer where a route points, and say which way it went.
 *
 *   "member"  a league they play: switched to, on its My Picks (or the view
 *             the link named) — the same safe path a league pill takes
 *   "invite"  a league they don't: the one-step join sheet, over whatever is
 *             on screen. An unknown or deleted code is the sheet's to explain
 *             ("League not found"), exactly as it is on the web.
 */
async function followLinkRoute(route) {
  if (!route) return "none";
  externallyRouted = true;
  externalRouteAt = Date.now();
  if (route.darts) { await followDartsLink(route.darts); return "darts"; }
  // A football link means football.
  if ((typeof dartsOwns === "function") && isDartsMode()) setSport("football");
  // 1.11 (build 47): the Matchday results alert and every old Results link
  // (`?view=results`, `?view=scorecard&d=…`) open My Picks on that day's round.
  if (route.view === "results" || route.view === "scorecard") return openPicksForResults(route);
  if (MATCHDAY_VIEWS.includes(route.view)) {
    await openMatchdayScreen(route);
    return "matchday";
  }

  const { league, view } = route;
  if (leagueCodes.includes(league)) {
    if (activeLeague !== league) setActiveLeague(league);
    await navigateToView(view);
    return "member";
  }
  inviteCode = league;
  // An invite is a screen of its own: the opening-screen rule must not move
  // anything underneath the join sheet.
  launchRouted = true;
  const dialog = document.getElementById("joinDialog");
  if (API && !(dialog?.open && joinSheetCode === league)) openJoinSheet(league);
  render();
  return "invite";
}

// The link this page last followed. A cold launch can hand the same link over
// twice — as the launch URL and as a retained appUrlOpen — and a webview reload
// asks for the launch URL again; neither may route twice.
const LAST_LINK_KEY = "prem_oracle_last_link";
const LINK_REPEAT_MS = 3000;
let lastLink = { url: "", at: 0 };

function followIncomingLink(url, { launch = false } = {}) {
  const route = linkRoute(url);
  if (!route) return Promise.resolve("none");
  let followed = "";
  try { followed = sessionStorage.getItem(LAST_LINK_KEY) || ""; } catch { /* private mode */ }
  if (launch && followed === url) return Promise.resolve("repeat");
  if (url === lastLink.url && Date.now() - lastLink.at < LINK_REPEAT_MS) return Promise.resolve("repeat");
  lastLink = { url, at: Date.now() };
  try { sessionStorage.setItem(LAST_LINK_KEY, url); } catch { /* private mode */ }
  return followLinkRoute(route);
}

// Native universal links (applinks:abigwood.github.io) arrive through the
// Capacitor App plugin rather than location.search, because the webview runs at
// capacitor://localhost. SceneDelegate hands both paths to Capacitor's proxy: a
// warm link arrives as appUrlOpen, and a cold launch — whose link reached the
// scene before this page existed — is read back with getLaunchUrl. The web build
// reads its own location.search at launch and does not come through here.
async function setupNativeUniversalLinks() {
  const cap = window.Capacitor;
  const app = window.capacitorApp?.App || cap?.Plugins?.App;
  if (!cap?.isNativePlatform?.() || !app) return;
  try {
    await app.addListener("appUrlOpen", (data) => followIncomingLink(data?.url || ""));
    const launch = await app.getLaunchUrl?.();
    if (launch?.url) await followIncomingLink(launch.url, { launch: true });
  } catch {
    // Deep-link routing is best-effort; the code can still be typed manually.
  }
}

// The last league this device looked at — season, week and that week's table —
// restored BEFORE the first paint. Hydrating after it meant the very first
// League render had no selectedPeriod and so drew "Loading matchweek…" over a
// perfectly good cached table.
hydrateCachedLeague();

// Then paint, before any network work. Identity and league state take a few
// seconds to settle — longer for a Championship league, whose fixture list is
// half again as large — and until this call existed the app showed an empty
// content area for the whole of it.
// 1.12.2 (build 72): the opening tab is decided HERE, before the first paint and
// before any network — Home (from the sport cards cached on this phone) rather
// than a blank My Picks for the seconds identity and fixtures take. The full
// decision below repeats it with the same answer; a link or notification still
// routes on top.
const earlyOpening = earlyLaunchView();
if (earlyOpening === "home") { currentView = "home"; launchRouted = true; }
render();

// v1.9 §2: the first load gets a deadline, so a hung request ends in an honest
// message rather than a skeleton that never resolves.
armPicksLoadTimeout();

// v1.9 §1: a link that launched the app is followed now, not after identity
// settles — otherwise a cold launch from an invite stands on the last league
// for the whole of /me. Its first await yields, so the script below has run
// before any of it acts; the stored league list is what membership is read from.
setupNativeUniversalLinks();

/**
 * Restores the league, the week it was on, and that week's table TOGETHER.
 *
 * Restoring the league alone left selectedPeriod null, so the round table had
 * nothing to look itself up by and the screen fell back to "Loading
 * matchweek…" while a six-second request ran — with a perfectly good cached
 * table sitting in storage the whole time.
 */
function hydrateCachedLeague() {
  if (!activeLeague) { leagueState = null; roundState = null; return; }
  const cached = leagueStates[activeLeague];
  if (!cached || cached.error) {
    // Nothing known about this one: show it as loading rather than leaving the
    // league we just came from on screen under its name.
    leagueState = null;
    roundState = null;
    return;
  }
  leagueState = cached;
  if (selectedPeriod == null) selectedPeriod = cached.currentPeriod ?? currentPeriodKey();
  const round = cachedRoundState(activeLeague, selectedPeriod);
  if (round) roundState = round;
}

Promise.all([loadFixtures(), hydrateIdentity()]).then(() => {
  // The launch decision tree (§9.7). An invite in the URL always wins — the
  // viewer arrived to join something. Then a view the link named, including
  // the ones this build no longer has a tab for. Otherwise the branch decides.
  const asked = requestedView();
  // A link naming a league the viewer ALREADY plays is not an invitation: it
  // is a link to that league. It has to select it, or the link opens somebody
  // else's week under the previously stored league's name — the two leagues
  // sharing a fixture id is exactly the case where that is not merely untidy.
  // Through setActiveLeague, so it takes the same safe path as a pill: the
  // held round dropped, the choice persisted, the cache hydrated, and one
  // revalidation owed — never a join flow.
  const linked = inviteCode && leagueCodes.includes(inviteCode) && inviteCode !== activeLeague
    ? inviteCode
    : null;
  // An invite to a league the viewer is not in opens the one-step join sheet
  // over their normal landing screen, rather than dropping them on the League
  // tab to hunt for a form. The launch branch still decides that landing.
  const joinInvite = inviteCode && !leagueCodes.includes(inviteCode) ? inviteCode : null;
  // v1.12: the sport. A football invite or link means football; a darts link
  // (?darts=CODE) means darts; a remembered sport stands; an existing player
  // updating to 1.12 is a football player; a new install opens on Home.
  const dartsInvite = isNativeApp() || !(typeof dartsOwns === "function") ? "" : dartsLinkFromUrl(location.href);
  const sport = !(typeof dartsOwns === "function") ? "football" : inviteCode || asked ? (setSport("football"), "football") : sportOnLaunch();
  const opening = freshLaunchView({ asked, dartsInvite, sport, inviteCode, sports: typeof dartsOwns === "function" });
  if (opening === undefined) applyLaunchBranch();
  else { launchRouted = true; if (opening) currentView = opening; }
  if (dartsInvite) followDartsLink(dartsInvite);
  else if (sport === "darts" || currentView === "home") dartsOnNavigate(normaliseView(currentView));
  // The switch renders; without one, the ordinary first paint does.
  if (linked) setActiveLeague(linked);
  else render();
  // v1.9 §1: a native link can have opened this sheet already, before identity
  // settled; opening it again would clear a name the viewer is typing.
  const sheetOpen = document.getElementById("joinDialog")?.open && joinSheetCode === joinInvite;
  if (joinInvite && API && !sheetOpen) openJoinSheet(joinInvite);
  // A cold launch onto My Picks owes the same one revalidation an entry does.
  // Without this the screen could stand on a cache captured before kick-off
  // and never ask for the picks that have since been revealed.
  if (normaliseView(currentView) === "picks") ensurePicksRound();
  // v1.10 C6: confirm the opening screen once every league has answered.
  settleOpeningView().then(() => {
    // v1.10: the recovery moment, if still owed, once the opening screen has
    // settled — on a launch no alert or link sent somewhere.
    if (!externallyRouted) offerRecovery();
  }).catch(() => {});
  registerServiceWorker();
  // A name this device has held since before the server could store one still
  // needs to get there — otherwise everyone already carrying a display name
  // stays "Anon" in their leagues until they happen to open the profile and
  // save it again. Sent once per name, not on every launch.
  if (playerName && localStorage.getItem(STORAGE.syncedName) !== playerName) syncProfileName();
  setupNativePushNotifications();
  // v1.9 Slice 2: what the two matchday switches are set to, for the offers.
  loadAlertPrefs();
  // The web reads a matchday link off its own URL; native links arrive through
  // setupNativeUniversalLinks above.
  const matchdayLink = isNativeApp() ? null : matchdayRouteFromSearch(location.search);
  if (matchdayLink) openMatchdayScreen(matchdayLink);
  // No league refresh here: hydrateIdentity() owns startup's single refresh and
  // has already run by this point. A second one would be a duplicate, not a
  // safety net.
});

/**
 * The background refresh, and what it deliberately does NOT do.
 *
 * It used to re-download every fixture in both competitions AND re-run the
 * whole season assembly every three minutes, whether or not anything had
 * changed. The feed is now left alone while what we hold is still inside its
 * freshness window.
 *
 * The season state is no longer polled at all. One /state call is a ~940-read
 * assembly costing 2.5-3.4s of worker time on a mixed league, and paying that
 * every three minutes for every open app — to refresh a table the viewer may
 * not even be looking at — is a cost with no matching benefit. Opening the
 * League screen still refreshes it, which is when it is actually read.
 *
 * When the snapshot layer lands, a league refresh becomes a single cheap read
 * and polling can come back. It has not landed, so this does not pretend it
 * has.
 */
setInterval(async () => {
  if (Date.now() - fixturesLoadedAt >= FIXTURES_FRESH_MS) {
    await loadFixtures();
    fixturesLoadedAt = Date.now();
    render();
  }
}, 180000);
