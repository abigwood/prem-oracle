// Executes real functions out of app.js.
//
// app.js is a browser script, not a module: it cannot be imported, and the
// python suite can only assert that its source says the right words. For the
// v1.6.6 arithmetic — points, result states, movement, folding — "the source
// says so" is not evidence. This lifts the named functions out and runs them,
// which is what makes W/F/R claims assertable rather than eyeballed.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const APP = readFileSync(join(ROOT, "app.js"), "utf8");
const APP_DEFAULT = APP;

/** One top-level function's source, sliced the way the python suite slices. */
export function sourceOf(name) { return sourceIn(APP_DEFAULT, name); }

/** sourceOf over another build's app.js text. */
export function sourceIn(APP, name) {
  const head = `function ${name}(`;
  const at = APP.indexOf(head);
  if (at < 0) throw new Error(`app.js has no function ${name}`);
  const end = APP.indexOf("\n}", at);
  if (end < 0) throw new Error(`unterminated function ${name}`);
  // `async` is part of the declaration, not decoration in front of it: lifting
  // an async function without it is a syntax error the moment the body awaits.
  const from = APP.startsWith("async ", at - "async ".length) ? at - "async ".length : at;
  return APP.slice(from, end + 2);
}

/** One top-level `const NAME = ...;` declaration, single line or arrow body. */
export function constOf(name) { return constIn(APP_DEFAULT, name); }

/** constOf over another build's app.js text. */
export function constIn(APP, name) {
  const head = `const ${name} =`;
  const at = APP.indexOf(head);
  if (at < 0) throw new Error(`app.js has no const ${name}`);
  // A declaration ends at the first ";" that is not inside a bracket, a string
  // or a template. Guessing at "the first line ending in ;" breaks on every
  // multi-line arrow body, which is most of the interesting ones.
  let depth = 0, quote = null, i = at;
  for (; i < APP.length; i++) {
    const c = APP[i];
    if (quote) {
      if (c === "\\") { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === ";" && depth === 0) return APP.slice(at, i + 1);
  }
  throw new Error(`unterminated const ${name}`);
}

/**
 * A sandbox with `names` lifted from app.js, over whatever stubs you pass.
 * Everything the app reaches for that a test does not care about — the DOM,
 * localStorage, team badges — is stubbed, so a test failure is about the logic
 * under test and not about the browser it usually runs in.
 */
const ALWAYS = ["PICK_SKELETON_ROWS", "pickRowSkeleton", "pickSummarySkeleton", "picksLoadFailedCard", "scorePickLocal",
  // v1.10 round slots: period naming and grouping reach these for any slot key.
  "isSlotKey", "mixedPeriodOf", "slotLabelFor",
  // v1.10 B7: what the app reports to the worker on registration and prefs.
  "APP_VERSION",
  // Build 49: THE place formatter — "=" wherever a place is shared.
  "placeText", "pointsPlaces", "placeIn", "weekPlaceOf", "seasonPlaceOf",
  // v1.10 Slice D: My Picks as the prototype draws it — the card, the lock bar,
  // the round switcher. Pure renderers over the same rows the suites seed.
  "flash", "picksSliceD", "picksRounds", "roundSwitcherD", "pickCardD", "pickCardLabel",
  // build 41 · H1: the card's score group and footer, and its "Pick saved".
  "pkScoreD", "pkFootD", "PICK_SAVED_CARD_MS",
  // …and what a card opens: the pick screen (· 3) and PICKS AND POINTS (· 2).
  "pickDetailD", "WEATHER_LEGAL_URL", "picksAndPointsD", "picksAndPointsModel",
  "scoredPickRows", "pickPointsSummary",
  "lockBarD", "nextLockOf", "isVoidLike", "lockClockText", "ensureLockTicker", "dayTime", "ukPart", "crestD",
  "memberCountOf", "pickedUids", "lineupIdsFor", "roundNameParts", "roundNameD", "roundAutoPicked",
  // …and the League tab's.
  "leagueSliceD", "leagueStatusBarD", "footballStatusModel", "leagueRoundPeriod", "roundStarted", "weekTableD", "tableRowD", "seasonTableD", "firstRoundEnds",
  "cabinetD", "seasonPlaceD", "nextRoundLine", "movementD", "dayDate", "adminRoundControls", "missingCta",
  // v1.10 Slice E: the points badge every result wears, and the empty week table.
  "pointsBadge", "pointsSpoken", "weekTablePending",
  // v1.10 Slice F: the admin's round, a league of one, and the alert map.
  "adminRoundCta", "adminPickModel", "adminPoolFor", "adminLiveView", "cabinetEmptyD",
  // build 41 · H2: the player's "6 of 6 picked ✓", a new league, Results' header pill.
  "playerRoundCta", "leagueIsNew", "opensLineShort", "resultsHeaderPill", "resultsStanding", "podiumShortName",
  "PLAYER_ALERT_TYPES", "alertIsOn", "alertMap"];

/** As load(), over another build's app.js (a differential against a release). */
export function loadFrom(text, names, stubs = {}) { return load(names, stubs, text); }

export function load(names, stubs = {}, TEXT = APP) {
  const sandbox = {
    picks: {},
    fixtures: [],
    extraFixtures: {},
    leagueState: null,
    leagueStates: {},
    adminLiveOpen: null,
    leagueCodes: [],
    matesState: null,
    escapeHTML: (value) => String(value ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    countPhrase: (count, word) => `<span class="nowrap">${count} ${word}</span>`,
    teamBadge: () => "<i class=badge></i>",
    // v1.8.1: the share-after-save prompt has its own suite; elsewhere it is
    // absent, which is also what it is on any screen no save has completed.
    sharePromptHtml: () => "",
    fixtureRevealSection: () => "",
    // build 41: no save in flight unless a test says so; no calendar, no league
    // state and no revealed round unless a test lifts or seeds them.
    busyMatch: "",
    calendarLink: () => ({}),
    calendarAdded: () => false,
    leagueStateFor: () => null,
    currentRoundReveal: () => null,
    forecastD: () => `<div class="pd-card pd-forecast"></div>`,
    formDotsD: () => "",
    pickRevealSection: () => "",
    // v1.9: the first load has resolved and a finished row carries no pick
    // line, unless a test lifts the real ones (week_load_and_outcome.test.mjs).
    fixturesStatus: "ready",
    picksLoadPhase: () => "ready",
    pickRowOutcome: () => "",
    weekShapeFor: () => null,
    rememberWeekShape: () => {},
    // v1.9 Slice 2: no matchday screen open, no results mode, no slim link and
    // no scorecard links, unless a test lifts the real ones (matchday.test.mjs).
    matchdayScreen: null,
    resultsModeFor: () => null,
    resultsSlimLink: () => "",
    scorecardLinks: () => "",
    isLeagueHost: () => false,
    slateForPeriod: () => null,
    currentPeriodKey: () => null,
    fixtureById: (id) => sandbox.fixtures.find((f) => String(f.id) === String(id)) || null,
    uid: () => "u1",
    // v1.10 Slice D: what the new My Picks reaches for, absent unless lifted.
    flashMessage: "",
    flashTone: "success",
    openPeriodsFor: () => [],
    weatherIntel: () => null,
    TEAM_MARKERS: {},
    teamCode: (name) => String(name || "").slice(0, 3).toUpperCase(),
    installNotice: () => "",
    periodLabel: (period) => `Matchweek ${period}`,
    lockTicker: null,
    calendarAdded: () => false,
    picksRoundSel: {},
    leagueRoundSel: {},
    leagueBoard: "week",
    whosIn: null,
    resultsSheetId: null,
    roundCompleteOpen: null,
    weekCompleteByTap: false,
    weekBarD: () => "",
    resultsPeriodFor: () => null,
    weekStatusPill: () => null,
    settlementWindows: () => [],
    windowPointsByUid: () => new Map(),
    slateIdsOf: () => null,
    matesPicksButtonD: () => "",
    scheduleSecondReminderAsk: () => {},
    resultsRoundDone: new Set(),
    offline: false,
    cachedRoundState: () => null,
    requestResultsRound: () => {},
    unpickedFor: () => [],
    previousPeriod: () => null,
    roundSettled: () => false,
    roundIds: () => [],
    pulsingStatus: (text) => `<p class="pulsing">${text}</p>`,
    ordinal: (n) => `${n}${["th", "st", "nd", "rd"][(n % 100 >> 3) ^ 1 && n % 10] || "th"}`,
    periodLabelLong: (period) => `Matchweek ${period}`,
    hostSlateControl: () => "",
    sharedRankByUid: (rows) => new Map((rows || []).map((r, i) => [r.uid, i + 1])),
    console,
    Date,
    ...stubs,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const name of names) {
    const src = TEXT.includes(`function ${name}(`) ? sourceIn(TEXT, name) : constIn(TEXT, name);
    // A `const` at the top of a vm context is a lexical binding, not a property
    // of the context object, so it resolves by name inside but is invisible to
    // the test outside. Publishing it makes both work.
    vm.runInContext(`${src}\nglobalThis[${JSON.stringify(name)}] = ${name};`,
      sandbox, { filename: `app.js:${name}` });
  }
  // Pure helpers every My Picks paint can reach since v1.9 — the skeleton and
  // failure pieces, and the scoring port a finished row's spoken name uses —
  // lifted for real unless the test lifted or stubbed them itself.
  for (const name of ALWAYS) {
    if (names.includes(name) || name in stubs) continue;
    if (!TEXT.includes(`function ${name}(`) && !TEXT.includes(`const ${name} =`)) continue;   // an older build
    const src = TEXT.includes(`function ${name}(`) ? sourceIn(TEXT, name) : constIn(TEXT, name);
    vm.runInContext(`${src}\nglobalThis[${JSON.stringify(name)}] = ${name};`, sandbox, { filename: `app.js:${name}` });
  }
  sandbox.evalIn = (expression) => vm.runInContext(expression, sandbox);
  return sandbox;
}
