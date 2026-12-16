/* v1.12 — Home ("Choose your sport") and Darts Oracle for the Worlds.
 *
 * Loaded BEFORE app.js as a classic script: everything here is a declaration,
 * and it only reaches app.js's globals (api, uid, playerName, render,
 * navigateToView, shareNow, setFlash, escapeHTML, STORAGE …) when its functions
 * run. app.js calls in at five places: render() (dartsOwns / dartsView /
 * sportHomeView), navigateToView() (dartsOnNavigate), the tab header
 * (dartsTabHeaderHtml), the launch (sportOnLaunch) and links (?darts=CODE).
 *
 * IP: the app says only "Darts Oracle" and "the Worlds". Every name here comes
 * from the server, which never sends the organiser, sponsor or venue.
 */

const SPORT_KEY = "prem_oracle_sport";
const SPORTS_CACHE_KEY = "prem_oracle_sports";
const DARTS_LEAGUE_KEY = "prem_oracle_darts_league";
const DARTS_DEFAULT_SKIN = { header: "#16181D", accent: "#E2231A", accentDeep: "#A3140F", green: "#1A8F4A", background: "#F5F3EE" };
const FOOTBALL_CARD = { id: "football", name: "Football", emoji: "⚽", skin: { header: "#420A42", underline: "#14E77C" } };

// Read when this script loads — BEFORE app.js runs, which writes the player id
// on its first line of work. Any football data here means an existing player.
const DARTS_HAD_DATA_AT_LOAD = (() => {
  try { return ["prem_oracle_uid", "prem_oracle_picks", "prem_oracle_leagues", "prem_oracle_name"].some((k) => localStorage.getItem(k) != null); } catch { return false; }
})();

const darts = {
  sports: dartsReadJSON(SPORTS_CACHE_KEY, null),
  event: null,
  me: null,
  summary: {},        // code → league summary (days)
  day: {},            // `${code}:${day}` → day view
  table: {},          // `${code}:${day}` → table
  selDay: null,
  leagueDay: null,
  pending: {},        // `${code}:${matchId}` → { a, b, at }: picks this phone saved, until the server's copy shows them    // the day League's Day table shows (football's ‹ Week N ›); null = the current day
  tableTab: "tournament",   // 1.12.3 · 1: League opens on Tournament; the last tab tapped is kept for the session (in memory only)
  matchOpen: null,    // match id
  whosIn: null,       // match id: football's Who's in for it (25)
  whosList: null,     // build 73: League's "Who's in · every match" — the day it lists
  matesDay: null,     // 1.12.3 · 2: "Mates' picks" (on My Picks) — the day it shows
  tennisOpen: false,  // Home shows the tennis "soon" screen (1.12: no tennis gameplay)
  picker: null,       // { day, options, matches, selection: Set, busy, error, preTicked, confirm }
  sheet: null,        // "leagues" | "create" | "join" | "add"
  sheetError: "",
  joinCode: "",
  busy: false,
  draft: null,
  listScroll: 0,     // My Picks list scroll, kept across re-renders       // the chip selected on the open match, not yet saved
  busyMatch: "",     // the match whose pick is saving
  loading: false,
  loadedAt: 0,
  error: "",
};

function dartsReadJSON(key, fallback) {
  try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}

/*
 * 1.12.1 (build 68): the last darts views this phone saw, kept per account, so a
 * return (from WhatsApp, a relaunch) paints at once — football's cached last view,
 * for darts — and the server's copy updates it in place moments later. Never a
 * pick shown early: these are the server's own answers, as last read.
 */
const DARTS_CACHE_PREFIX = "prem_oracle_darts_cache:";
const DARTS_CACHE_DAYS = 8;          // day views kept (most recently read first)
let dartsHydrated = false;
let dartsDayOrder = [];              // `${code}:${day}`, most recent first
function dartsCacheKey() { try { return `${DARTS_CACHE_PREFIX}${uid()}`; } catch { return ""; } }

/** Fill darts from this phone's last copy, once, when nothing has loaded yet. */
function dartsHydrate() {
  if (dartsHydrated) return;
  dartsHydrated = true;
  if (darts.me) return;
  const key = dartsCacheKey();
  const c = key ? dartsReadJSON(key, null) : null;
  if (!c?.me) return;
  darts.me = c.me;
  darts.event = c.event || null;
  darts.summary = c.summary || {};
  darts.day = c.day || {};
  darts.table = c.table || {};
  dartsDayOrder = Array.isArray(c.order) ? c.order : Object.keys(darts.day);
  // A lock that has passed since: locked now, whatever the copy said (no pick can be made on it).
  const now = Date.now();
  for (const v of Object.values(darts.day)) for (const m of v?.matches || []) if (m.lockUtc && now >= Date.parse(m.lockUtc)) m.locked = true;
  const code = dartsCode();
  if (code && darts.summary[code]?.days?.length) darts.selDay = pickTonight(darts.summary[code].days);
  darts.loadedAt = 0;   // a copy: refresh at once
  darts.fromCache = true;
}

let dartsSaveTimer = null;
/** Save the darts views (soon, once): the summaries, the last few days and their tables. */
function dartsSaveCache() {
  if (dartsSaveTimer) return;
  dartsSaveTimer = setTimeout(() => {
    dartsSaveTimer = null;
    const key = dartsCacheKey();
    if (!key || !darts.me) return;
    const keep = dartsDayOrder.filter((k) => darts.day[k]).slice(0, DARTS_CACHE_DAYS);
    const day = Object.fromEntries(keep.map((k) => [k, darts.day[k]]));
    const codes = new Set((darts.me.leagues || []).map((l) => l.code));
    const table = Object.fromEntries(Object.entries(darts.table).filter(([k]) => codes.has(k.split(":")[0]) && (k.endsWith(":latest") || keep.includes(k))));
    const summary = Object.fromEntries(Object.entries(darts.summary).filter(([c]) => codes.has(c)));
    try { localStorage.setItem(key, JSON.stringify({ v: 1, at: Date.now(), me: darts.me, event: darts.event, summary, day, table, order: keep })); } catch { /* full or off: the network still works */ }
  }, 250);
}
function dartsRememberDay(code, day) {
  const k = `${code}:${day}`;
  dartsDayOrder = [k, ...dartsDayOrder.filter((x) => x !== k)].slice(0, DARTS_CACHE_DAYS * 2);
}

// --- the sport --------------------------------------------------------------

function currentSport() {
  try { return localStorage.getItem(SPORT_KEY) || ""; } catch { return ""; }
}
function setSport(sport) {
  try { localStorage.setItem(SPORT_KEY, sport); } catch { /* private mode: this launch only */ }
  sportChrome();
}
const isDartsMode = () => currentSport() === "darts";
/** Home is always ours; League, My Picks and Rules are ours in darts. */
const dartsOwns = (view) => view === "home" || (isDartsMode() && (view === "picks" || view === "league" || view === "rules"));

/**
 * The launch: a remembered sport stands. With none, an existing player (any
 * football state on this device) is a football player updating to 1.12 — they
 * open as before, on Football; a new install opens on Home.
 */
function sportOnLaunch() {
  const known = currentSport();
  if (known) return known;
  const existing = DARTS_HAD_DATA_AT_LOAD || (typeof leagueCodes !== "undefined" && leagueCodes.length > 0);
  if (existing) { setSport("football"); return "football"; }
  return "";
}

/** Body classes that recolour the shared header and nav for Home and darts. */
function sportChrome() {
  const body = document.body;
  if (!body) return;
  const view = typeof currentView !== "undefined" ? normaliseView(currentView) : "";
  body.classList.toggle("view-home", view === "home");
  // The tennis "soon" screen wears its slam's colours, from the server's card.
  const oz = view === "home" && darts.tennisOpen ? tennisSoonCard() : null;
  body.classList.toggle("tennis-soon", !!oz);
  for (const [k, v] of [["--t-header", oz?.skin?.header], ["--t-accent", oz?.skin?.accent], ["--t-line", oz?.skin?.underline]]) {
    if (v) body.style.setProperty(k, v); else body.style.removeProperty(k);
  }
  body.classList.toggle("sport-darts", view !== "home" && isDartsMode());
  dartsLayer(dartsOwns(view) && view !== "home");
  // My Picks scrolls inside its own list (football's pattern), which a re-render
  // rebuilds: put it back where the viewer left it.
  const list = document.querySelector(".dk-picks");
  if (list && darts.listScroll && Math.abs(list.scrollTop - darts.listScroll) > 1) list.scrollTop = darts.listScroll;
}
if (typeof document !== "undefined" && document.addEventListener) {
  document.addEventListener("scroll", (event) => {
    if (event.target?.classList?.contains("dk-picks")) darts.listScroll = event.target.scrollTop;
  }, { capture: true, passive: true });
}

/**
 * The picker and the sheets sit in their own layer on <body>, over the header
 * and the tab bar (inside <main> they would be clipped beneath both).
 */
let dartsLayerHtml = null;
function dartsLayer(active) {
  let layer = document.getElementById("dartsLayer");
  dartsSyncDialog(active);
  const html = active && darts.picker ? dartsPickerView() : "";
  if (!layer) {
    if (!html) return;
    layer = document.createElement("div");
    layer.id = "dartsLayer";
    document.body.append(layer);
  }
  if (html === dartsLayerHtml) return;
  layer.innerHTML = html;
  dartsLayerHtml = html;
  document.body.classList.toggle("dk-layered", !!html);
}

// --- data -------------------------------------------------------------------

const dartsCode = () => {
  const codes = (darts.me?.leagues || []).map((l) => l.code);
  let code = "";
  try { code = localStorage.getItem(DARTS_LEAGUE_KEY) || ""; } catch { /* none */ }
  return codes.includes(code) ? code : codes[0] || "";
};
const dartsLeague = () => (darts.me?.leagues || []).find((l) => l.code === dartsCode()) || null;
function setDartsLeague(code) {
  try { localStorage.setItem(DARTS_LEAGUE_KEY, code); } catch { /* none */ }
  darts.selDay = null;
  darts.leagueDay = null;
  darts.matchOpen = null;
}

async function loadSports() {
  try {
    const data = await api("/sports", null, { background: true });
    if (Array.isArray(data?.sports)) {
      darts.sports = data.sports;
      try { localStorage.setItem(SPORTS_CACHE_KEY, JSON.stringify(data.sports)); } catch { /* none */ }
    }
  } catch (error) {
    // 404: no other sport is switched on yet — Home shows Football alone.
    if (error?.status === 404) { darts.sports = [FOOTBALL_CARD]; try { localStorage.removeItem(SPORTS_CACHE_KEY); } catch { /* none */ } }
  }
  if (typeof render === "function" && normaliseView(currentView) === "home") render();
}

/** UK calendar date now. */
function ukToday(ms = Date.now()) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g("year")}-${g("month")}-${g("day")}`;
}

/** "YYYY-MM-DD" one day after a UK date. */
/** "today's" / "tomorrow's" for a date, else null (the dated form is worded by the caller). */
function dayPossessive(date) {
  const w = dayWord(date);
  return w === "Today" ? "today's" : w === "Tomorrow" ? "tomorrow's" : null;
}
const nextDate = (date) => new Date(Date.parse(`${date}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
/** The day's name, as Adam's rule has it: "Today" only on the day (afternoon sessions too), "Tomorrow" the day before, else "Fri 11 Dec". */
function dayWord(date) {
  if (!date) return "";
  const today = ukToday();
  if (date === today) return "Today";
  if (date === nextDate(today)) return "Tomorrow";
  return ukDayLabel(date);
}
/** "Fri" — the weekday alone. */
const dWeekday = (date) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" }).format(new Date(`${date}T12:00:00Z`));

/** Today: today's play if any is still to settle, else the next day with play, else the last day. */
function pickTonight(days) {
  if (!days?.length) return null;
  const today = ukToday();
  return (days.find((d) => d.date >= today && !d.settled) || days.find((d) => !d.settled) || days[days.length - 1]).day;
}

let dartsRefreshing = null;
async function dartsRefresh({ quiet = false } = {}) {
  if (!API) return;
  dartsHydrate();
  // One refresh at a time: a second ask while one runs waits for it.
  if (dartsRefreshing) return dartsRefreshing;
  dartsRefreshing = dartsRefreshNow({ quiet: quiet || !!darts.me }).finally(() => { dartsRefreshing = null; });
  return dartsRefreshing;
}
async function dartsRefreshNow({ quiet }) {
  darts.loading = !quiet;
  darts.error = "";
  try {
    // 1.12.1 (build 68): everything at once. The league and day this phone knows
    // (its copy, or the last visit) are asked for alongside /me, not after it.
    const u = encodeURIComponent(uid());
    const guess = dartsCode();
    const guessDay = darts.selDay;
    const early = guess ? {
      code: guess,
      summary: api(`/darts/league/${guess}?uid=${u}`).catch(() => null),
      day: guessDay != null ? dartsLoadDay(guess, guessDay).catch(() => null) : null,
      tables: dartsLoadTables(guess).catch(() => null),
      hadSummary: !!darts.summary[guess],
    } : null;
    const [me, event] = await Promise.all([api(`/darts/me?uid=${u}`), darts.event ? Promise.resolve(darts.event) : api("/darts/event")]);
    darts.me = me;
    darts.event = event;
    const code = dartsCode();
    if (code) {
      const summary = (early?.code === code && await early.summary) || await api(`/darts/league/${code}?uid=${u}`);
      darts.summary[code] = summary;
      if (darts.selDay == null || !summary.days.some((d) => d.day === darts.selDay)) darts.selDay = pickTonight(summary.days);
      const sameDay = early?.code === code && guessDay === darts.selDay && early.day;
      await Promise.all([sameDay ? early.day.then((v) => v || dartsLoadDay(code, darts.selDay)) : dartsLoadDay(code, darts.selDay),
        early?.code === code && early.hadSummary ? early.tables.then(() => dartsLoadTables(code, { only: darts.selDay })) : dartsLoadTables(code)]);
    }
    darts.loadedAt = Date.now();
    darts.fromCache = false;
    dartsSaveCache();
  } catch (error) {
    darts.error = error?.status === 404 ? "Darts Oracle isn't open yet. It opens for the Worlds." : (error?.message || "Couldn't load darts.");
  } finally {
    darts.loading = false;
  }
  if (dartsOwns(normaliseView(currentView))) render();
}

/** How long a pick this phone saved outranks a day read that doesn't show it yet (KV can lag a write by ~60s). */
const PENDING_PICK_MS = 3 * 60_000;

/**
 * Put back any pick this phone has just saved that the server's copy doesn't show
 * yet. Reads come from Cloudflare KV, which can lag a fresh write; without this a
 * saved pick vanished from the screen (build 65, "Darts Test", 8 Dec 15:26).
 */
function mergePendingPicks(code, view) {
  if (!view?.matches) return view;
  const now = Date.now();
  for (const m of view.matches) {
    const k = `${code}:${m.id}`;
    const p = darts.pending[k];
    if (!p) continue;
    const server = view.myPicks?.[m.id];
    if (server && server.a === p.a && server.b === p.b) { delete darts.pending[k]; continue; }
    if (now - p.at > PENDING_PICK_MS || m.locked) { delete darts.pending[k]; continue; }
    view.myPicks = { ...(view.myPicks || {}), [m.id]: { ...(server || {}), a: p.a, b: p.b, ...(p.savedAt ? { savedAt: p.savedAt } : {}) } };
  }
  return view;
}

async function dartsLoadDay(code, day) {
  if (!code || day == null) return null;
  const view = mergePendingPicks(code, await api(`/darts/league/${code}/day/${day}?uid=${encodeURIComponent(uid())}`));
  darts.day[`${code}:${day}`] = view;
  dartsRememberDay(code, day);
  dartsSaveCache();
  return view;
}

async function dartsLoadTables(code, { only = null } = {}) {
  const summary = darts.summary[code];
  if (!summary) return;
  const settled = summary.days.filter((d) => d.settled).map((d) => d.day);
  // `only`: a top-up for one day the first pass didn't have (the day turned out different).
  const want = only != null ? (darts.table[`${code}:${only}`] ? [] : [only])
    : [...new Set([darts.selDay, settled.at(-1)].filter((d) => d != null))];
  const u = encodeURIComponent(uid());
  // 1.12.1 (build 68): the day tables and the latest at once.
  await Promise.all([
    ...want.map(async (d) => { try { darts.table[`${code}:${d}`] = await api(`/darts/league/${code}/table?uid=${u}&day=${d}`); } catch { /* the table can wait */ } }),
    only != null ? null : (async () => { try { darts.table[`${code}:latest`] = await api(`/darts/league/${code}/table?uid=${u}`); } catch { /* none yet */ } })(),
  ]);
  dartsSaveCache();
}

/**
 * 1.12.1 (build 68): warm a league's current day before it's opened — from Home's
 * Darts card and the league switcher. Quiet; at most once a minute per league.
 */
const dartsPrefetched = {};
async function dartsPrefetch(code) {
  if (!code || !API) return;
  if (Date.now() - (dartsPrefetched[code] || 0) < 60_000) return;
  dartsPrefetched[code] = Date.now();
  try {
    const u = encodeURIComponent(uid());
    const summary = await api(`/darts/league/${code}?uid=${u}`);
    darts.summary[code] = summary;
    const day = pickTonight(summary.days || []);
    if (day != null) await Promise.all([dartsLoadDay(code, day), dartsLoadTables(code, { only: day })]);
    dartsSaveCache();
  } catch { /* a warm-up only */ }
}
function dartsPrefetchAll() {
  dartsHydrate();
  const codes = (darts.me?.leagues || []).map((l) => l.code);
  if (!darts.me) {
    if (Date.now() - (dartsPrefetched[""] || 0) >= 60_000) { dartsPrefetched[""] = Date.now(); dartsRefresh({ quiet: true }); }
    return;
  }
  // The league darts opens on first, then the others (up to four).
  for (const c of [dartsCode(), ...codes.filter((x) => x !== dartsCode())].slice(0, 4)) dartsPrefetch(c);
}

/** Called by app.js whenever darts owns the view the viewer navigated to. */
function dartsOnNavigate(view) {
  dartsHydrate();
  sportChrome();
  if (view === "home") { loadSports(); return; }
  darts.tennisOpen = false;
  darts.matchOpen = null;
  darts.whosIn = null;
  darts.whosList = null;
  darts.matesDay = null;
  // Each visit to a darts tab starts on the current day (the first day with play
  // still to settle) — a day browsed earlier on My Picks never carries over.
  const code = dartsCode();
  const summary = code ? darts.summary[code] : null;
  darts.leagueDay = null;
  if (summary?.days?.length) {
    const cur = pickTonight(summary.days);
    if (cur !== darts.selDay) {
      darts.selDay = cur;
      if (!darts.day[`${code}:${cur}`]) Promise.all([dartsLoadDay(code, cur), dartsLoadTables(code)]).then(() => render(), () => render());
    }
  }
  if (!darts.me || Date.now() - darts.loadedAt > 30_000) dartsRefresh({ quiet: !!darts.me });
}

/** The current day of play for a league: the first with play still to settle (pickTonight). */
const currentDayOf = (code = dartsCode()) => { const s = darts.summary[code]; return s?.days?.length ? pickTonight(s.days) : null; };

/** Step League's Day table to the previous / next day of play (never past the current day). */
function dartsLeagueStep(dir) {
  const code = dartsCode();
  const days = (darts.summary[code]?.days || []).map((d) => d.day);
  const cur = currentDayOf(code);
  const at = days.indexOf(darts.leagueDay ?? cur);
  const to = days[at + dir];
  if (to == null || (dir > 0 && days.indexOf(to) > days.indexOf(cur))) return;
  darts.leagueDay = to === cur ? null : to;
  render();
  const need = [];
  if (!darts.table[`${code}:${to}`]) need.push(api(`/darts/league/${code}/table?uid=${encodeURIComponent(uid())}&day=${to}`).then((t) => { darts.table[`${code}:${to}`] = t; }));
  if (!darts.day[`${code}:${to}`]) need.push(dartsLoadDay(code, to));
  if (need.length) Promise.all(need).then(() => render(), () => render());
}

/** v1.12.1 · 1: places as the server gives them — points down, then nick, then uid; ties share ("=2"). */
function placeRowsD(rows, key) {
  const sorted = [...rows].sort((a, b) => (b[key] - a[key]) || String(a.nick).localeCompare(String(b.nick)) || String(a.uid).localeCompare(String(b.uid)));
  const counts = new Map();
  for (const r of sorted) counts.set(r[key], (counts.get(r[key]) || 0) + 1);
  return sorted.map((r) => {
    const place = 1 + sorted.filter((x) => x[key] > r[key]).length;
    const tied = counts.get(r[key]) > 1;
    return { ...r, place, tied, placeLabel: `${tied ? "=" : ""}${place}` };
  });
}

/**
 * v1.12.1 · 1: the Day and Tournament tables as they stand after every settled
 * match of `view`'s day (a provisional result counts), each row's ▲ / ▼ against
 * the standings before the last match that scored. From the day view's points,
 * so no server change: { day, tour (null when the day is behind the latest
 * table), moved, provisional } — or null before the day's first result.
 */
function dartsLiveTables(code, view) {
  const members = darts.summary[code]?.members || [];
  if (!view?.matches?.length || !members.length) return null;
  const me = uid();
  const sessions = (view.sessions || []).map((s) => s.session);
  const order = (m) => [sessions.indexOf(m.session), Number(m.order) || 0];
  const done = view.matches.filter((m) => !m.void && (m.status === "final" || m.status === "walkover"))
    .sort((a, b) => { const [s1, o1] = order(a); const [s2, o2] = order(b); return (s1 - s2) || (o1 - o2); })
    .map((m) => {
      const pts = new Map();
      for (const r of Array.isArray(view.mates?.[m.id]) ? view.mates[m.id] : []) pts.set(r.uid, r.points || 0);
      pts.set(me, view.myPicks?.[m.id]?.points || 0);
      return { m, pts, scored: m.status === "final" };
    });
  if (!done.length) return null;
  const sum = (list, start) => {
    const t = new Map(members.map((x) => [x.uid, start?.get(x.uid) || 0]));
    for (const d of list) for (const [u, p] of d.pts) if (t.has(u)) t.set(u, t.get(u) + p);
    return t;
  };
  const last = done.map((d) => d.scored).lastIndexOf(true);
  const without = last >= 0 ? done.filter((_, i) => i !== last) : done;
  const rows = (now, before, key) => {
    const was = new Map(placeRowsD(members.map((x) => ({ uid: x.uid, nick: x.nick || "", [key]: before.get(x.uid) })), key).map((r) => [r.uid, r.place]));
    return placeRowsD(members.map((x) => ({ uid: x.uid, nick: x.nick || "", [key]: now.get(x.uid) })), key).map((r) => {
      const moveBy = last >= 0 ? was.get(r.uid) - r.place : 0;
      return { ...r, move: last < 0 ? null : moveBy > 0 ? "up" : moveBy < 0 ? "down" : "same", moveBy };
    });
  };
  // The Tournament: the settled days before this one, plus this day as it stands.
  const latest = darts.table[`${code}:latest`];
  const through = latest?.tournament?.throughDay;
  let tour = null;
  if (through == null || through <= view.day) {
    const base = new Map();
    for (const r of latest?.tournament?.rows || []) base.set(r.uid, r.total || 0);
    if (through === view.day) for (const r of latest?.today?.rows || []) base.set(r.uid, (base.get(r.uid) || 0) - (r.points || 0));
    tour = rows(sum(done, base), sum(without, base), "total");
  }
  return { day: rows(sum(done), sum(without), "points"), tour, moved: last >= 0, provisional: done.some((d) => d.m.provisional) };
}

// --- shared bits ------------------------------------------------------------

const dEsc = (v) => escapeHTML(String(v ?? ""));
const ukTime = (iso) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
/** "Fri 19" — the day chips' short form. */
const ukDayShort = (date) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric" }).format(new Date(`${date}T12:00:00Z`));
const ukDayLabel = (date) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${date}T12:00:00Z`));
const ROUND_NAMES = { 1: "Round 1", 2: "Round 2", 3: "Round 3", 4: "Round 4", 5: "Quarter-finals", 6: "Semi-finals", 7: "Final" };
function dayRounds(matches) {
  const rounds = [...new Set((matches || []).map((m) => m.round))].sort((a, b) => a - b);
  return rounds.map((r) => ROUND_NAMES[r] || `Round ${r}`).join(" & ");
}
function countdown(iso) {
  const ms = Date.parse(iso) - Date.now();
  if (!(ms > 0)) return "";
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : h ? `${h}h ${m}m` : `${m}m`;
}
const seedTag = (p) => (p?.seed ? ` <span class="dk-seed">[${p.seed}]</span>` : "");

/*
 * 1.12.2 · A2: a nationality flag before a darts player's name, from the server's
 * additive `country` (the code the Worlds page lists: ENG, NED, NIR…). England,
 * Scotland and Wales get their own flags; Northern Ireland (NIR on the page) has
 * no flag of its own in emoji, so 🇬🇧. An unknown code shows nothing, and no gap.
 */
const DARTS_ISO2 = {
  IRL: "IE", NED: "NL", GER: "DE", BEL: "BE", AUT: "AT", SWE: "SE", AUS: "AU", JPN: "JP", CZE: "CZ", POL: "PL",
  USA: "US", CAN: "CA", HKG: "HK", CHN: "CN", IND: "IN", PHL: "PH", PHI: "PH", MAC: "MO", POR: "PT", TUR: "TR",
  HUN: "HU", ARG: "AR", NOR: "NO", NZL: "NZ", KEN: "KE", RSA: "ZA", ESP: "ES", LVA: "LV", LAT: "LV", LTU: "LT", LIT: "LT",
  FIN: "FI", DEN: "DK", SUI: "CH", FRA: "FR", ITA: "IT", CRO: "HR", SRB: "RS", SVK: "SK", SLO: "SI", EST: "EE",
  BRA: "BR", MEX: "MX", SIN: "SG", SGP: "SG", MAS: "MY", THA: "TH", KOR: "KR", TPE: "TW", BAH: "BS", GIB: "GI",
  ISR: "IL", UKR: "UA", ROU: "RO", BUL: "BG", GRE: "GR", ISL: "IS", LUX: "LU", CYP: "CY", MLT: "MT", RUS: null,
  NIR: "GB", GBR: "GB",
};
const DARTS_SUBDIVISION = { ENG: "gbeng", SCO: "gbsct", WAL: "gbwls" };
function dartsFlag(code) {
  const c = String(code || "").toUpperCase();
  if (DARTS_SUBDIVISION[c]) return String.fromCodePoint(0x1F3F4, ...[...DARTS_SUBDIVISION[c]].map((ch) => 0xE0000 + ch.charCodeAt(0)), 0xE007F);
  const iso = DARTS_ISO2[c];
  return iso ? String.fromCodePoint(...[...iso].map((ch) => 0x1F1E6 + ch.charCodeAt(0) - 65)) : "";
}
/** A player's name for the screen: flag (when known), name, seed. */
const playerD = (p) => { const f = p?.name ? dartsFlag(p.country) : ""; return `${f ? `<span class="dk-flag" aria-hidden="true">${f}</span>` : ""}${dEsc(p?.name || "To be decided")}${seedTag(p)}`; };
/** The same for a share card's canvas: "🏴 Luke Littler". */
const playerTextD = (p) => { const f = p?.name ? dartsFlag(p.country) : ""; return `${f ? `${f} ` : ""}${p?.name || ""}`; };
const lockIcon = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;

/** A darts day's number among the days of play ("Day 1" = the first day), from the server; else counted here. */
function dayNo(day, code = dartsCode()) {
  const days = darts.summary?.[code]?.days || [];
  const d = days.find((x) => x.day === day);
  if (Number.isInteger(d?.dayNumber)) return d.dayNumber;
  const i = days.findIndex((x) => x.day === day);
  return i >= 0 ? i + 1 : day;
}
const dayName = (view) => `Day ${Number.isInteger(view?.dayNumber) ? view.dayNumber : dayNo(view?.day)}`;

function currentDayView() {
  const code = dartsCode();
  return code && darts.selDay != null ? darts.day[`${code}:${darts.selDay}`] || null : null;
}

/** The next lock still ahead on the day, or null. */
function nextLock(view) {
  const s = (view?.sessions || []).find((x) => !x.locked);
  return s || null;
}

function dartsLockStrip(view) {
  if (!view) return "";
  const s = nextLock(view);
  if (!s) {
    const done = view.matches?.length && view.matches.every((m) => m.status === "final" || m.status === "walkover");
    // 1.12.2 · A3: "Picks locked · Day N under way" and how many have been played.
    const ms = (view.matches || []).filter((m) => !m.void);
    const played = ms.filter((m) => m.status === "final" || m.status === "walkover").length;
    return `<div class="dk-strip">${lockIcon}<span class="dk-strip-main">${done ? "All results in" : `Picks locked · ${dEsc(dayName(view))} under way`}</span>${done ? "" : `<span>${played} of ${ms.length} played</span>`}</div>`;
  }
  const n = (view.matches || []).filter((m) => m.session === s.session).length;
  const many = (view.sessions || []).filter((x) => !x.locked).length > 1;
  return `<div class="dk-strip">${lockIcon}<span class="dk-strip-main">Picks lock ${view.date && view.date !== ukToday() ? `${dEsc(dWeekday(view.date))} ` : ""}${dEsc(s.start)}<span class="dk-strip-extra">${many ? ` · ${dEsc(s.name).toLowerCase()} session` : n ? ` · all ${n} at once` : ""}</span></span><span>${dEsc(countdown(s.lockUtc))}</span></div>`;
}

function picksMade(view) {
  return (view?.matches || []).filter((m) => view.myPicks?.[m.id]).length;
}

// v1.12.1 build 69 · B: the admin's "Set Day N's matches" and "Day N is live ›" are the
// shared League status bar now (dartsStatusModel / leagueStatusBarD).


// --- Home -------------------------------------------------------------------

/** The next action for a sport's Home card, from that sport's League status bar; null when there is none to say. */
function sportNextAction(id) {
  try {
    if (id === "football") return typeof footballHomeAction === "function" ? footballHomeAction()?.main || null : null;
    if (id === "darts") {
      const code = darts.me?.leagues?.length ? dartsCode() : null;
      if (!code) return null;
      const day = currentDayOf(code);
      const view = day == null ? null : darts.day[`${code}:${day}`];
      return dartsStatusModel(code, view, dartsLeague())?.main || null;
    }
  } catch { /* a half-loaded state: just the name */ }
  return null;
}

function sportHomeView() {
  if (darts.tennisOpen && tennisSoonCard()) return tennisSoonView();
  const list = (darts.sports?.length ? darts.sports : [FOOTBALL_CARD]).filter((s) => s.id === "football" || s.id === "darts" || s.id === "tennis");
  const cards = list.map((s) => {
    const skin = s.skin || {};
    const bg = skin.header || "#141A26";
    const line = s.id === "football" ? "#14E77C" : (skin.accent || skin.underline || "#fff");
    // 1.12.2 · B1: the card says what's next there ("Make your picks ›", "Day N is live ✓").
    const next = sportNextAction(s.id);
    return `<button type="button" class="sport-card" data-sport="${dEsc(s.id)}" style="--card-bg:${dEsc(bg)};--card-line:${dEsc(line)}" aria-label="${dEsc(next ? `${s.name}. ${next.replace(/ ›$/, "")}` : s.name)}"><span class="sport-emoji" aria-hidden="true">${dEsc(s.emoji || "")}</span><span class="sport-name">${dEsc(s.name)}</span>${next ? `<span class="sport-next" aria-hidden="true">${dEsc(next)}</span>` : ""}</button>`;
  }).join("");
  // 1.12.1 (build 68): the Darts card is on screen — warm the darts day (after this paint).
  if (list.some((x) => x.id === "darts") && typeof setTimeout === "function") setTimeout(dartsPrefetchAll, 0);
  return `<div class="home-d"><h2 class="sr-only">Choose your sport</h2><div class="sport-cards">${cards}</div></div>`;
}

// --- Tennis: one "soon" screen (1.12 has no tennis gameplay) ---------------

/** The server's Tennis card while it is a placeholder ("soon"), else null (an older server lists none). */
function tennisSoonCard() {
  const c = (darts.sports || []).find((s) => s.id === "tennis");
  return c && c.event?.phase === "soon" && /^\d{4}-\d{2}-\d{2}$/.test(c.event.first || "") ? c : null;
}

/** "Starts in 40 days" / "Starts tomorrow" / "Starts today" (UK date), "Under way" once begun. */
function tennisStartsText(first, today = ukToday()) {
  const days = Math.round((Date.parse(`${first}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5);
  if (days > 1) return `Starts in ${days} days`;
  if (days === 1) return "Starts tomorrow";
  if (days === 0) return "Starts today";
  return "Under way";
}

/** "17 – 31 Jan" (or "28 Dec – 3 Jan"). */
function tennisDates(first, last) {
  const f = (d, month) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", ...(month ? { month: "short" } : {}) }).format(new Date(`${d}T12:00:00Z`));
  if (!last) return f(first, true);
  return first.slice(0, 7) === last.slice(0, 7) ? `${f(first)} – ${f(last, true)}` : `${f(first, true)} – ${f(last, true)}`;
}

function tennisSoonView() {
  const c = tennisSoonCard();
  const e = c.event;
  return `<div class="home-d t-soon"><div class="t-soon-card">
    <p class="t-soon-when">${dEsc(tennisStartsText(e.first))}</p>
    <p class="t-soon-dates">${dEsc(tennisDates(e.first, e.last))}</p>
    <ul class="t-soon-how">
      <li>🎾 Pick the score in sets for 6 matches a day.</li>
      <li>⭐ 5 for the exact score, 2 for the winner.</li>
      <li>👥 Play with your football mates.</li>
    </ul>
  </div>
  <button type="button" class="t-soon-back" data-tennis-back>Back to Home</button></div>`;
}

function homeHeaderHtml() {
  const t = darts.tennisOpen ? tennisSoonCard() : null;
  if (t) return `<div class="home-head"><span class="home-hi">${dEsc(t.emoji || "🎾")} ${dEsc(t.name || "Tennis")}</span><span class="home-title">${dEsc(`${t.title || "Tennis Oracle"} · ${t.event.name || "Oz"}`)}</span></div>`;
  const name = (typeof playerName !== "undefined" && playerName) ? playerName : "";
  return `<div class="home-head"><span class="home-hi">Hi${name ? ` ${dEsc(name)}` : ""} 👋</span><span class="home-title">Choose your sport</span></div>`;
}

// --- the darts header -------------------------------------------------------

function dartsTabHeaderHtml(view) {
  if (view === "home") return homeHeaderHtml();
  if ((view === "picks" || (view === "league" && darts.whosList != null)) && darts.whosIn) {
    const fromList = view === "league";
    return `<div class="tab-title-row is-back"><button type="button" class="tab-back" data-darts-whos-back aria-label="${fromList ? "Back to every match" : "Back to the match"}"><span aria-hidden="true">${fromList ? "‹ Matches" : "‹ Match"}</span></button>
      <span class="tab-title">Who's in</span></div><span class="tab-league-static">${dEsc(String(dartsLeague()?.name || "").toUpperCase())}</span>`;
  }
  if (view === "picks" && darts.matesDay != null) {
    return `<div class="tab-title-row is-back"><button type="button" class="tab-back" data-darts-mates-close aria-label="Back to My Picks"><span aria-hidden="true">‹ My Picks</span></button>
      <span class="tab-title">Mates' picks</span></div><span class="tab-league-static">${dEsc(String(dartsLeague()?.name || "").toUpperCase())}</span>`;
  }
  const league = dartsLeague();
  const titles = { picks: "My Picks", league: "My League", rules: "Rules" };
  let pill = "";
  const dv = currentDayView();
  if (view === "picks" && dv?.matches?.length) {
    // 1.12.2 · A3: "N PTS" once the day has a result.
    const done = dv.matches.filter((m) => !m.void && (m.status === "final" || m.status === "walkover"));
    pill = done.length ? `${done.reduce((n, m) => n + (dv.myPicks?.[m.id]?.points || 0), 0)} PTS` : `${picksMade(dv)} OF ${dv.matches.length}`;
  }
  if (view === "league") pill = "AS IT STANDS";
  if (view === "rules") pill = "HOW IT WORKS";
  const others = (darts.me?.leagues || []).length;
  const name = league ? league.name : (view === "rules" ? "Darts Oracle" : "Darts Oracle · the Worlds");
  return `<div class="tab-title-row"><span class="tab-title">${dEsc(titles[view] || "Darts")}</span>${pill ? `<span class="dk-pill">${dEsc(pill)}</span>` : ""}</div>
    <button type="button" class="tab-league" data-darts-sheet="leagues" aria-haspopup="dialog" aria-label="${dEsc(`${name}. ${others > 1 ? "Switch darts league" : "Darts leagues"}`)}"><span class="tab-league-name">${dEsc(name)}</span><svg class="tab-league-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`;
}

// --- darts views ------------------------------------------------------------

function dartsView(view) {
  dartsHydrate();
  if (view === "home") return sportHomeView();
  if (view === "rules") return dartsRulesView();
  if (!darts.me) return `${dartsFlash()}<p class="view-loading is-pulsing" role="status">${dEsc(darts.error || "Loading darts…")}</p>${darts.error ? `<button type="button" class="dk-cta" data-darts-retry>Try again</button>` : ""}`;
  if (!darts.me.leagues.length) return dartsWelcome();
  if (view === "picks" && darts.whosIn) return dartsWhosInView();
  if (view === "league" && darts.whosList != null) return darts.whosIn ? dartsWhosInView() : dartsWhosListView();
  if (view === "picks" && darts.matesDay != null) return dartsMatesPicksView();
  if (view === "picks" && darts.matchOpen) return dartsMatchView();
  return view === "league" ? dartsLeagueView() : dartsPicksView();
}

/**
 * A success flash shown once: on the screen the action lands on, then gone after
 * a few seconds (and on the next tab change, as football's flash goes).
 */
const DARTS_FLASH_MS = 3500;
function dartsFlashOnce(message) {
  setFlash(message);
  setTimeout(() => {
    if (typeof flashMessage !== "undefined" && flashMessage === message && typeof clearFlash === "function") { clearFlash(); render(); }
  }, DARTS_FLASH_MS);
}

function dartsFlash() {
  return typeof flash === "function" ? flash() : "";
}

function dartsWelcome() {
  const ev = darts.event?.event || darts.me?.event;
  const dates = ev?.first ? `${ukDayLabel(ev.first)} – ${ukDayLabel(ev.last)}` : "";
  const add = darts.me?.canAddDarts || [];
  return `${dartsFlash()}<div class="dk-page">
    <div class="dk-hero"><span class="dk-hero-badge" aria-hidden="true">🎯</span><div><b>Darts Oracle</b><span>the Worlds${dates ? ` · ${dEsc(dates)}` : ""}</span></div></div>
    <p class="dk-lede">Pick the score in sets for each day's featured matches. Exact score 5, right winner 2.</p>
    <button type="button" class="dk-cta" data-darts-sheet="create">Start a darts league</button>
    <button type="button" class="dk-cta is-secondary" data-darts-sheet="join">Join with a code</button>
    ${add.length ? `<div class="dk-card dk-add"><span class="dk-lb">BRING YOUR FOOTBALL MATES</span><p>Same mates, same nicknames, a new darts table.</p>${add.map((l) => `<button type="button" class="dk-add-row" data-darts-add="${dEsc(l.code)}"><span class="dk-add-name">${dEsc(l.name)}</span><span class="dk-add-n">${l.members} ${l.members === 1 ? "mate" : "mates"}</span><span class="dk-add-go">Add darts ›</span></button>`).join("")}</div>` : ""}
  </div>`;
}

/*
 * 1.12.2 · A1: swipe the days. Every day of play as a ~112pt card in one snapping
 * row, dots underneath; it opens centred on the selected day. Tapping a card
 * selects it; swiping alone never does. States: settled (green "Settled · N pts"),
 * live (red dot, "Live · X of N" / "Live · N pts"), open ("All N matches" / "Not
 * set yet"), no draw yet (faded, "Draw not out"). The selected card is the dark one.
 */
function dayCardState(d, code) {
  const cur = currentDayOf(code);
  const pts = Number.isFinite(d.myPoints) ? d.myPoints : null;
  if (d.settled) return { kind: "settled", text: `${d.provisional ? "Provisional" : "Settled"}${pts != null ? ` · ${pts} pts` : ""}` };
  const view = darts.day[`${code}:${d.day}`];
  if (d.day === cur && d.locked) {
    const ms = (view?.matches || []).filter((m) => !m.void);
    const done = ms.filter((m) => m.status === "final" || m.status === "walkover");
    const mine = done.reduce((n, m) => n + (view?.myPicks?.[m.id]?.points || 0), 0);
    return { kind: "live", text: mine > 0 ? `Live · ${mine} pts` : ms.length ? `Live · ${done.length} of ${ms.length}` : "Live" };
  }
  if (d.locked) return { kind: "open", text: "In play" };
  if (d.published) {
    const n = Number.isInteger(d.count) ? d.count : d.rule?.count;
    const all = !d.rule?.count || n >= d.rule.count;
    return { kind: "open", text: n ? (all ? `All ${n} ${n === 1 ? "match" : "matches"}` : `${n} ${n === 1 ? "match" : "matches"}`) : "All matches" };
  }
  if (d.drawn === 0) return { kind: "nodraw", text: "Draw not out" };
  return { kind: "open", text: "Not set yet" };
}

function dayStrip(summary, code = dartsCode(), { compact = false, selected = darts.selDay, attr = "data-darts-day" } = {}) {
  const days = summary?.days || [];
  if (!days.length) return "";
  const at = Math.max(0, days.findIndex((d) => d.day === selected));
  const cards = days.map((d) => {
    const on = d.day === selected;
    const st = dayCardState(d, code);
    const no = Number.isInteger(d.dayNumber) ? d.dayNumber : dayNo(d.day, code);
    const cls = `dk-dcard is-${st.kind}${on ? " is-on" : ""}`;
    return `<button type="button" role="tab" aria-selected="${on}" class="${cls}" ${attr}="${d.day}"${on ? " data-dstrip-anchor" : ""} aria-label="${dEsc(`Day ${no}, ${ukDayLabel(d.date)}, ${st.text}`)}">${compact
      // build 72 (Adam): the League's row is "Day N" alone, one line, as tall as the Day / Tournament / Podiums pills.
      ? `<span class="dk-dno">${st.kind === "live" ? `<i class="dk-ddot" aria-hidden="true"></i>` : ""}Day ${no}</span>`
      : `<span class="dk-dno">${st.kind === "live" ? `<i class="dk-ddot" aria-hidden="true"></i>` : ""}DAY ${no}</span><b>${dEsc(ukDayLabel(d.date))}</b><span class="dk-dstate">${dEsc(st.text)}</span>`}</button>`;
  }).join("");
  // build 73: one day alone has no dots.
  const dots = days.length > 1 ? `<div class="dk-dots" aria-hidden="true">${days.map((d, i) => `<span class="dk-dotp${i === at ? " is-on" : ""}"></span>`).join("")}</div>` : "";
  return `<div class="dk-dstrip-wrap${compact ? " is-compact" : ""}${days.length > 1 ? "" : " is-single"}"><div class="dk-dstrip" role="tablist" aria-label="Days" data-dstrip="${dEsc(code)}:${compact ? "c" : "p"}">${cards}</div>${dots}</div>`;
}

/*
 * The row keeps where the viewer swiped it across the repaints a refresh brings
 * (the cached paint, then the server's); a fresh row, a new league or a new
 * selection opens centred on the selected day.
 */
const DSTRIP_KEEP_MS = 60_000;
function dartsPlaceStrips(attempts = 4) {
  requestAnimationFrame(() => {
    let unlaid = false;
    document.querySelectorAll("[data-dstrip]").forEach((strip) => {
      if (strip.dataset.placed) return;
      if (!strip.clientWidth) { unlaid = true; return; }
      strip.dataset.placed = "1";
      const kept = darts.stripScroll?.[strip.dataset.dstrip];
      if (kept && kept.sel === darts.selDay && Date.now() - kept.at < DSTRIP_KEEP_MS) strip.scrollLeft = kept.left;
      else {
        const anchor = strip.querySelector("[data-dstrip-anchor]");
        if (anchor) strip.scrollLeft += (anchor.getBoundingClientRect().left - strip.getBoundingClientRect().left) - (strip.clientWidth - anchor.offsetWidth) / 2;
      }
      dartsStripDots(strip);
    });
    if (unlaid && attempts > 1) dartsPlaceStrips(attempts - 1);
  });
}
/** The wide dot follows the card nearest the middle of the row. */
function dartsStripDots(strip) {
  const cards = [...strip.children];
  if (!cards.length) return;
  const mid = strip.getBoundingClientRect().left + strip.clientWidth / 2;
  let best = 0, gap = Infinity;
  cards.forEach((c, i) => { const r = c.getBoundingClientRect(); const g = Math.abs(r.left + r.width / 2 - mid); if (g < gap) { gap = g; best = i; } });
  strip.parentElement?.querySelectorAll(".dk-dotp").forEach((d, i) => d.classList.toggle("is-on", i === best));
}
if (typeof document !== "undefined") {
  document.addEventListener("scroll", (event) => {
    const strip = event.target;
    if (!strip?.matches?.("[data-dstrip]") || !strip.dataset.placed) return;
    (darts.stripScroll ||= {})[strip.dataset.dstrip] = { left: strip.scrollLeft, at: Date.now(), sel: darts.selDay };
    dartsStripDots(strip);
  }, { capture: true, passive: true });
}

function setBox(n, cls = "dk-bx") {
  return n == null ? `<span class="dk-be" aria-hidden="true"></span>` : `<span class="${cls}">${n}</span>`;
}

/**
 * Football's own points badge (app.js pointsBadge: the gold 🎯 +5, the bright
 * green +2, the grey 0), so a darts point looks exactly like a football one.
 * Void is football's grey 0 badge, worded "Void".
 */
function dartsBadge(points, { exact = false, extra = "" } = {}) {
  if (typeof pointsBadge === "function") return pointsBadge(points, { exact, short: true, extra });
  const n = Number(points) || 0; // only when app.js is absent (unit tests)
  const tier = exact ? 5 : n >= 2 ? 2 : n === 1 ? 1 : 0;
  return `<span class="pick-pill pick-pill-${exact ? "exact" : n > 0 ? "result" : "miss"} pts-badge pts-${tier}${extra}" role="img" aria-label="${n} point${n === 1 ? "" : "s"}">${exact ? `🎯 +${n}` : n > 0 ? `+${n}` : "0"}</span>`;
}
const voidBadge = (extra = "") => `<span class="pick-pill pick-pill-miss pts-badge pts-0${extra}" role="img" aria-label="Void, 0 points">Void</span>`;

function pointsBadgeD(s) {
  if (!s) return "";
  if (s.void) return voidBadge(" dk-badge");
  if (s.points == null) return "";
  return dartsBadge(s.points, { exact: !!s.exact, extra: " dk-badge" });
}

/** 1.12.2 · A3: the match on now — a live one, else the first unfinished match of a locked session. */
function onNowId(view) {
  const ms = (view?.matches || []).filter((m) => !m.void);
  const live = ms.find((m) => m.status === "live");
  if (live) return live.id;
  const sessions = (view?.sessions || []).map((x) => x.session);
  const next = ms.filter((m) => m.locked && m.status !== "final" && m.status !== "walkover")
    .sort((a, b) => (sessions.indexOf(a.session) - sessions.indexOf(b.session)) || (a.order - b.order))[0];
  return next?.id || null;
}

function pickVerdict(mine, m) {
  if (m.status === "walkover" || m.void) return "Void · 0 for everyone";
  if (!mine) return "No pick";
  const right = Math.sign(mine.a - mine.b) === Math.sign(m.s1 - m.s2);
  return `You ${mine.a}–${mine.b} · ${mine.a === m.s1 && mine.b === m.s2 ? "exact score" : right ? "right winner" : "wrong winner"}`;
}

function dartsMatchCard(m, view, index, nowId = null) {
  const mine = view.myPicks?.[m.id];
  const done = m.status === "final" || m.status === "walkover";
  const when = index === 0 ? dEsc(m.sessionStart) : dEsc(ordinalD(m.order));
  if (done) {
    // 1.12.2 · A3 (prototype Darts 01b): RESULT, the real score in the boxes, the loser greyed, your verdict and points.
    const final = m.status === "final";
    const lose1 = final && m.s1 < m.s2, lose2 = final && m.s2 < m.s1;
    const badge = m.status === "walkover" || m.void ? voidBadge(" dk-badge") : dartsBadge(mine?.points || 0, { exact: !!mine?.exact, extra: " dk-badge" });
    return `<button type="button" class="dk-match is-result" data-darts-match="${dEsc(m.id)}">
    <span class="dk-mtop"><span class="dk-when"><span class="dk-rtag">RESULT</span><span class="dk-time">${when}</span><span class="dk-bo">Best of ${m.bestOf}</span></span>
    <span class="dk-players">
      <span class="dk-prow"><span class="dk-pname${lose1 ? " is-lost" : ""}">${playerD(m.p1)}</span>${final ? setBox(m.s1) : setBox(null)}</span>
      <span class="dk-v" aria-hidden="true">v</span>
      <span class="dk-prow"><span class="dk-pname${lose2 ? " is-lost" : ""}">${playerD(m.p2)}</span>${final ? setBox(m.s2) : setBox(null)}</span>
    </span></span>
    <span class="dk-mfoot"><span class="dk-verdict">${dEsc(pickVerdict(mine, m))}${final && m.provisional ? ` <span class="dk-prov">provisional</span>` : ""}</span>${badge}</span>
  </button>`;
  }
  const now = nowId === m.id;
  // Football's confirmation (build 41 · 5): the card's own "Pick saved", top
  // right, fading over PICK_SAVED_CARD_MS; a re-render carries on the same fade.
  const side = m.void ? voidBadge(" dk-badge") : "";
  const savedMs = typeof PICK_SAVED_CARD_MS === "number" ? PICK_SAVED_CARD_MS : 2400;
  const savedAgo = mine?.savedAt ? Date.now() - mine.savedAt : Infinity;
  const saved = savedAgo < savedMs && !m.locked && darts.busyMatch !== m.id
    ? `<span class="pk-saved" role="status" data-pick-saved style="animation-delay:-${Math.max(0, Math.round(savedAgo))}ms">Pick saved</span>` : "";
  return `<button type="button" class="dk-match${now ? " is-now" : ""}" data-darts-match="${dEsc(m.id)}">${saved}
    <span class="dk-when">${now ? `<span class="dk-first is-now"><i aria-hidden="true"></i>On now</span>` : `<span class="dk-first">${index === 0 ? "First on" : "Then"}</span>`}<span class="dk-time">${index === 0 ? dEsc(m.sessionStart) : dEsc(ordinalD(m.order))}</span><span class="dk-bo">Best of ${m.bestOf}</span></span>
    <span class="dk-players">
      <span class="dk-prow"><span class="dk-pname">${playerD(m.p1)}</span>${setBox(mine ? mine.a : null)}</span>
      <span class="dk-v" aria-hidden="true">v</span>
      <span class="dk-prow"><span class="dk-pname">${playerD(m.p2)}</span>${setBox(mine ? mine.b : null)}</span>
    </span>
    ${side ? `<span class="dk-side">${side}</span>` : ""}
  </button>`;
}

function dartsSessions(view) {
  const out = [];
  const nowId = onNowId(view);
  for (const s of view.sessions || []) {
    const ms = (view.matches || []).filter((m) => m.session === s.session).sort((a, b) => a.order - b.order);
    if (!ms.length) continue;
    // 1.12.2 · A1: the round moves into the section label ("ROUND 1 · EVENING · 19:00").
    const round = dayRounds(ms).toUpperCase();
    out.push(`<div class="dk-sess"><span class="dk-lb">${dEsc(round ? `${round} · ${s.label}` : s.label)}${s.locked ? " · LOCKED" : ""}</span><span class="dk-lb dk-sets">SETS</span></div>${ms.map((m, i) => dartsMatchCard(m, view, i, nowId)).join("")}`);
  }
  return out.join("");
}

function yourNightBar(code) {
  const t = darts.table[`${code}:${darts.selDay}`];
  const latest = darts.table[`${code}:latest`];
  const me = uid();
  const live = dartsLiveTables(code, darts.day[`${code}:${darts.selDay}`]);
  const night = (live?.day || t?.today?.rows)?.find((r) => r.uid === me);
  const tour = (live?.tour || latest?.tournament?.rows)?.find((r) => r.uid === me);
  const date = (darts.summary[code]?.days || []).find((d) => d.day === darts.selDay)?.date;
  const ahead = date && date > ukToday();
  const settled = !!t?.settled && !live;
  // 1.12.2 · A3: once the day has a result, "N pts so far" and your place on the day, ▲ / ▼ since the last result.
  if (night && (live || t?.settled)) {
    const arrow = night.move === "up" ? " ▲" : night.move === "down" ? " ▼" : "";
    const cls = night.move === "up" ? " is-up" : night.move === "down" ? " is-down" : "";
    const sofar = settled || (t?.settled && !t?.today?.provisional) ? `${night.points} pts` : `${night.points} pts so far`;
    return `<button type="button" class="dk-night" data-view="league"><span class="dk-night-lb">${dEsc(`YOUR DAY ${dayNo(darts.selDay, code)}`)}</span><span>${dEsc(sofar)}</span><span class="dk-grow"></span><span class="dk-night-day${cls}">${dEsc(`${ordinalD(night.place, night.tied)}${arrow}`)}</span><span class="dk-night-lb">›</span></button>`;
  }
  const nightText = ahead ? `starts ${date === nextDate(ukToday()) ? "tomorrow" : dWeekday(date)}`
    : (currentDayView()?.sessions || []).some((x) => x.locked) ? "in play" : "not started";
  return `<button type="button" class="dk-night" data-view="league"><span class="dk-night-lb">${dEsc(`YOUR DAY ${dayNo(darts.selDay, code)}`)}</span><span>${dEsc(nightText)}</span><span class="dk-grow"></span>${tour ? `<span class="dk-night-place">${dEsc(ordinalD(tour.place, tour.tied))}</span><span class="dk-night-lb dk-night-tour">tournament</span><span class="dk-night-lb">›</span>` : ""}</button>`;
}
const ordinalD = (n, tied) => `${tied ? "=" : ""}${n}${["th", "st", "nd", "rd"][(n % 100 >= 11 && n % 100 <= 13) ? 0 : Math.min(n % 10, 4) % 4] || "th"}`;

function dartsPicksView() {
  const code = dartsCode();
  const summary = darts.summary[code];
  const view = currentDayView();
  const league = dartsLeague();
  if (!summary || !view) return `${dartsFlash()}<p class="view-loading is-pulsing" role="status">${dEsc(darts.error || "Loading the day…")}</p>`;
  const left = (view.matches || []).filter((m) => !view.myPicks?.[m.id] && !m.locked && !m.void).length;
  const locked = (view.matches || []).some((m) => m.locked);
  // 1.12.3 · 2: after the lock, the button opens Mates' picks for the day (it opened League's table).
  return `${dartsLockStrip(view)}${yourNightBar(code)}${dartsFlash()}<div class="dk-page dk-picks">
    ${dayStrip(summary, code)}
    ${dartsSessions(view)}
    ${left ? `<button type="button" class="dk-cta" data-darts-match="${dEsc((view.matches || []).find((m) => !view.myPicks?.[m.id] && !m.locked && !m.void).id)}">Pick ${left} more</button>`
      : locked ? `<button type="button" class="dk-cta" data-darts-mates="${dEsc(view.day)}">See mates' picks ›</button>` : ""}
    ${locked ? `<button type="button" class="dk-share-link" data-darts-share-day>⇧ Share my day</button>` : ""}
  </div>`;
}

/** The set chips for a match, generated from its round's sets to win. */
function setChips(m) {
  const n = m.needSets;
  const chips = [];
  for (let l = 0; l < n; l++) chips.push({ a: n, b: l, label: `${lastName(m.p1?.name)} ${n}–${l}` });
  for (let l = 0; l < n; l++) chips.push({ a: l, b: n, label: `${lastName(m.p2?.name)} ${n}–${l}` });
  return chips;
}
/**
 * 1.12.3 build 77 (Adam, 15 Dec): Round 1 keeps the six-chip grid; every later
 * round picks with football's − / + steppers, one per player, 0 to the target.
 * The target is the match's own "first to N sets" (needSets, sent with every
 * match); without one, the round's: R1–R2 3, R3–R4 4, QF 5, SF 6, Final 7.
 */
const DARTS_TARGET_BY_ROUND = { 1: 3, 2: 3, 3: 4, 4: 4, 5: 5, 6: 6, 7: 7 };
function dartsTarget(m) {
  const n = Number(m?.needSets);
  return Number.isInteger(n) && n > 0 ? n : DARTS_TARGET_BY_ROUND[Number(m?.round)] ?? 3;
}
const dartsUsesSteppers = (m) => Number.isInteger(Number(m?.round)) && Number(m.round) > 1;
/** Each player's ceiling: the target, or one short of it while the other player is on it. */
function stepCaps(a, b, n) {
  return { a: b === n ? n - 1 : n, b: a === n ? n - 1 : n };
}
/** Exactly one player on the target, the other below it: the only scores the server takes. */
function stepValid(a, b, n) {
  const ok = (x) => Number.isInteger(x) && x >= 0;
  return ok(a) && ok(b) && ((a === n && b < n) || (b === n && a < n));
}
/** One tap on a stepper: the score after it, held inside 0 and that player's cap. */
function stepApply(sel, side, delta, n) {
  const a = sel?.a ?? 0, b = sel?.b ?? 0;
  const caps = stepCaps(a, b, n);
  const next = { a, b };
  next[side] = Math.max(0, Math.min(caps[side], next[side] + delta));
  return next;
}
/** The line under the card: what's missing, or the pick in words. */
function stepHelp(m, a, b, n) {
  if (!stepValid(a, b, n)) return `One player needs ${n} sets to win`;
  const winner = a === n ? m.p1?.name : m.p2?.name;
  return `Your pick: ${winner || "Winner"} ${Math.max(a, b)}–${Math.min(a, b)}`;
}

/** A chip's name: everything after the first name ("Gian van Veen" → "van Veen"). */
const lastName = (name) => { const parts = String(name || "").trim().split(/\s+/); return parts.length > 1 ? parts.slice(1).join(" ") : parts[0] || ""; };

/**
 * Head to head and the Oracle forecast (item 8), from optional fields the server
 * may add to a match: h2h { meetings, p1Wins, p2Wins } and forecast { p1Pct,
 * p2Pct, likely: { a, b } }. Each panel hides itself unless its data is whole, so
 * the server can switch them on later with no app update.
 */
const isCount = (n) => Number.isInteger(n) && n >= 0;
function h2hPanel(m) {
  const h = m.h2h;
  if (!h || !isCount(h.meetings) || !m.p1?.name || !m.p2?.name) return "";
  const n1 = lastName(m.p1.name), n2 = lastName(m.p2.name);
  if (h.meetings === 0) return `<div class="dk-card dk-h2h is-first"><div class="dk-panel-head"><span class="dk-lb">HEAD TO HEAD</span><span class="dk-h2h-line">First meeting</span></div></div>`;
  if (!isCount(h.p1Wins) || !isCount(h.p2Wins) || h.p1Wins + h.p2Wins === 0) return "";
  const level = h.p1Wins === h.p2Wins;
  const lead = level ? `Level ${h.p1Wins}–${h.p2Wins}`
    : h.p1Wins > h.p2Wins ? `${n1} leads ${h.p1Wins}–${h.p2Wins}` : `${n2} leads ${h.p2Wins}–${h.p1Wins}`;
  const top1 = !level && h.p1Wins > h.p2Wins, top2 = !level && h.p2Wins > h.p1Wins;
  return `<div class="dk-card dk-h2h" aria-label="${dEsc(`Head to head: ${lead}`)}"><div class="dk-panel-head"><span class="dk-lb">HEAD TO HEAD</span><span class="dk-h2h-line">${dEsc(lead)}</span></div>
    <div class="dk-h2h-row" aria-hidden="true"><span class="dk-h2h-side"><span class="dk-h2h-name">${dEsc(m.p1.name)}</span><span class="dk-h2h-n${top1 ? " is-top" : ""}">${h.p1Wins}</span></span><span class="dk-h2h-side is-r"><span class="dk-h2h-n${top2 ? " is-top" : ""}">${h.p2Wins}</span><span class="dk-h2h-name">${dEsc(m.p2.name)}</span></span></div>
    <div class="dk-bar" aria-hidden="true"><span${top1 ? ` class="is-a"` : ""} style="flex:${h.p1Wins || 0.0001}"></span><span${top2 ? ` class="is-a"` : ""} style="flex:${h.p2Wins || 0.0001}"></span></div></div>`;
}
function forecastPanel(m) {
  const f = m.forecast;
  const pct = (x) => Number.isFinite(x) && x >= 0 && x <= 100;
  if (!f || !pct(f.p1Pct) || !pct(f.p2Pct) || !m.p1?.name || !m.p2?.name) return "";
  const a = Math.round(f.p1Pct), b = Math.round(f.p2Pct);
  const n1 = lastName(m.p1.name), n2 = lastName(m.p2.name);
  const L = f.likely;
  const likely = L && isCount(L.a) && isCount(L.b) && Math.max(L.a, L.b) === m.needSets && L.a !== L.b
    ? `Most likely: ${L.a > L.b ? n1 : n2} ${Math.max(L.a, L.b)}–${Math.min(L.a, L.b)}` : "";
  return `<div class="dk-card dk-fc" aria-label="${dEsc(`Oracle forecast: ${n1} ${a} percent, ${n2} ${b} percent. ${likely}`)}"><span class="dk-lb">ORACLE FORECAST</span>
    <div class="dk-fc-row" aria-hidden="true"><span${a >= b ? ` class="is-top"` : ""}>${dEsc(n1)} ${a}%</span><span class="dk-fc-likely">${dEsc(likely)}</span><span${b > a ? ` class="is-top"` : ""}>${dEsc(n2)} ${b}%</span></div>
    <div class="dk-bar" aria-hidden="true"><span${a >= b ? ` class="is-a"` : ""} style="flex:${a}"></span><span${b > a ? ` class="is-a"` : ""} style="flex:${b}"></span></div>
    ${(typeof f.basis === "string" && f.basis) || likely ? `<p class="dk-fc-basis">${likely ? `<span class="dk-narrow">${dEsc(likely)}${f.basis ? " · " : ""}</span>` : ""}${typeof f.basis === "string" ? dEsc(f.basis.slice(0, 60)) : ""}</p>` : ""}</div>`;
}


/** A match's place within its own session (0 = first on), as the My Picks list counts it. */
function sessionIndex(view, m) {
  return (view?.matches || []).filter((x) => x.session === m.session).sort((a, b) => a.order - b.order).findIndex((x) => x.id === m.id);
}

/**
 * 25 · Who's in for a darts match — football's model: who has picked (names
 * only, never a pick before the lock), who hasn't, the day overall, the lock.
 */
/** Who has picked a match on a day view (names only): the server's mates, and this phone's own pick. */
function dartsPickedBy(view, id, me = uid()) {
  const mm = view?.mates?.[id];
  const list = Array.isArray(mm) ? mm.filter((r) => r.a != null).map((r) => r.uid) : Array.isArray(mm?.picked) ? mm.picked : [];
  return new Set([...list, ...(view?.myPicks?.[id] ? [me] : [])]);
}

/** The day Who's in reads: League's listed day (build 73), else My Picks' day. */
function whosDayView() {
  const code = dartsCode();
  return (darts.whosList != null && darts.day[`${code}:${darts.whosList}`]) || currentDayView();
}

function dartsWhosInModel(matchId) {
  const code = dartsCode();
  const view = whosDayView();
  const m = (view?.matches || []).find((x) => x.id === matchId);
  if (!m) return null;
  const me = uid();
  const members = darts.summary[code]?.members || [];
  const pickedBy = (id) => dartsPickedBy(view, id, me);
  const set = pickedBy(m.id);
  const rows = members.map((x) => ({ uid: x.uid, name: x.nick || "", nick: x.uid === me ? `${x.nick || "You"} (you)` : x.nick || "", picked: set.has(x.uid) }));
  const inn = rows.filter((r) => r.picked), out = rows.filter((r) => !r.picked);
  const playable = (view.matches || []).filter((x) => !x.void && x.status !== "walkover");
  const sets = playable.map((x) => pickedBy(x.id));
  const allDone = members.filter((x) => sets.every((st) => st.has(x.uid))).length;
  const sess = (view.sessions || []).find((x) => x.session === m.session);
  const lockAt = Date.parse(m.lockUtc || sess?.lockUtc || "");
  const others = out.filter((r) => r.uid !== me);
  const link = dartsInviteLink(code);
  const names = others.map((r) => r.name).join(", ");
  const lockWord = Number.isFinite(lockAt) && typeof lockInText === "function" ? lockInText(lockAt, Date.now()) : `at ${sess?.start || m.sessionStart}`;
  const message = others.length ? `${names}: ${lastName(m.p1?.name)} v ${lastName(m.p2?.name)} locks ${lockWord} and you're not in. ${inn.length} of ${rows.length} picked so far 🎯` : "";
  return { view, match: m, inn, out, others, total: rows.length, allDone, dayName: dayName(view), lockAt, message, link, locked: !!m.locked };
}

/*
 * build 73 (Adam): League's "👥 Who's in · every match ›" — football's per-game list
 * (adminLiveView's card), for the day's matches: each "N/M in ›" opens that match's
 * Who's in (dartsWhosInView), whose back comes here.
 */
function dartsWhosListView() {
  const code = dartsCode();
  const view = darts.day[`${code}:${darts.whosList}`];
  const back = `<button type="button" class="whos-back" data-darts-whos-list-close aria-label="Back to League"><span aria-hidden="true">‹ League</span></button>`;
  if (!view?.matches?.length) return `<section class="admin-live-d2 dk-whos-list">${back}<p class="view-loading is-pulsing" role="status">Loading the matches…</p></section>`;
  const total = (darts.summary[code]?.members || []).length;
  const name = dayName(view);
  const ms = view.matches.filter((m) => !m.void).slice().sort((a, b) => (a.sessionStart || "").localeCompare(b.sessionStart || "") || a.order - b.order);
  const countOf = (m) => {
    const mm = view.mates?.[m.id];
    return !Array.isArray(mm) && !Array.isArray(mm?.picked) && Number.isInteger(mm?.count) ? mm.count : dartsPickedBy(view, m.id).size;
  };
  // build 74 (Adam): football's "Week N is live" screen, darts' colours — the hero,
  // the list (with the admin's "Edit line-up ›" before the cut-off) and the footer card.
  const started = (view.sessions || []).some((x) => x.locked) || !!view.locked;
  const canEdit = !!dartsLeague()?.isAdmin && !!(view.canSwap || view.canPublish) && !!view.cutOffUtc;
  const next = ms.filter((m) => !m.locked && m.status !== "walkover").sort((a, b) => Date.parse(a.lockUtc || "") - Date.parse(b.lockUtc || ""))[0] || null;
  const nextSess = next ? (view.sessions || []).find((x) => x.session === next.session) : null;
  const nextLock = next ? (next.lockUtc || nextSess?.lockUtc) : null;
  const row = (m) => {
    const n = countOf(m);
    const vs = `${m.p1?.name || "TBC"} v ${m.p2?.name || "TBC"}`;
    return `<li class="live-game dk-live-game"><span class="live-time">${dEsc(m.sessionStart || "")}</span><span class="live-teams dk-live-players"><span class="dk-lp">${playerD({ ...m.p1, seed: null })}</span><em>v</em><span class="dk-lp">${playerD({ ...m.p2, seed: null })}</span></span>${total ? `<button type="button" class="live-in is-darts" data-darts-whos="${dEsc(m.id)}" aria-label="${dEsc(`${n} of ${total} in for ${vs}. See who's in`)}"><span aria-hidden="true">${n}/${total} in ›</span></button>` : ""}</li>`;
  };
  const hero = `<div class="live-hero dk-live-hero${started ? " is-locked" : ""}">${started ? "" : `<span class="live-tick" aria-hidden="true">✓</span>`}<div><div class="live-big">${dEsc(started ? `${name} · as it stands` : `${name} is live`)}</div><div class="live-sub">${ms.length} ${ms.length === 1 ? "match" : "matches"} · ${total} ${total === 1 ? "player" : "players"}</div></div></div>`;
  const foot = next
    ? `<div class="admin-live-d dk-live-foot"><div class="admin-live-text"><div class="admin-live-big">${countOf(next)} of ${total} picked</div><div class="admin-live-sub">${dEsc(`Hidden until ${nextLock ? dDayTime(nextLock) : next.sessionStart || "the lock"}`)}</div></div>
        <button type="button" class="cta-d is-small dk-cta-small" data-darts-whos="${dEsc(next.id)}" aria-label="${dEsc(`Who's in for ${next.p1?.name || "TBC"} v ${next.p2?.name || "TBC"}, ${name}`)}"><span class="cta-d-main" aria-hidden="true">Who's in ›</span></button></div>`
    : `<div class="admin-live-d dk-live-foot"><div class="admin-live-text"><div class="admin-live-big">All picks revealed</div><div class="admin-live-sub">Every match locked</div></div>
        <button type="button" class="cta-d is-small dk-cta-small" data-darts-mates="${dEsc(view.day)}"><span class="cta-d-main">See picks ›</span></button></div>`;
  return `<section class="admin-live-d2 dk-whos-list" aria-label="${dEsc(`${name}: who's in`)}">
      ${back}
      ${hero}
      <div class="live-card">
        <div class="live-card-head"><span>${dEsc(`${name}'s matches · who's in`.toUpperCase())}</span>${canEdit ? `<button type="button" class="link-d" data-darts-picker="${dEsc(view.day)}">Edit line-up ›</button>` : ""}</div>
        <ul class="live-games">${ms.map(row).join("")}</ul>
      </div>
      ${foot}
    </section>`;
}

/**
 * 1.12.3 · 2: "Mates' picks" for a day, standing on My Picks ("‹ My Picks").
 * Every match that has locked, stacked, with everyone's pick (the match screen's
 * EVERYONE'S PICKS rows, you highlighted), the result and points once settled;
 * a match still to lock says "Picks hidden until <time>" and shows nothing. The
 * server sends a match's picks only once it has locked (an array of rows), so
 * nothing can show early.
 */
function openDartsMatesPicks(day) {
  const code = dartsCode();
  if (!code || !Number.isFinite(day)) return;
  navigateToView("picks");          // a darts tab: clears the match, Who's in and any old Mates' picks
  darts.selDay = day;
  darts.matesDay = day;
  darts.matesReadAt = Date.now();
  render({ scrollTop: true });
  dartsLoadDay(code, day).then(() => render(), () => render());   // fresh: a lock since the last read reveals more
}

function dartsMatesPicksView() {
  const code = dartsCode();
  const day = darts.matesDay;
  const view = darts.day[`${code}:${day}`];
  if (!view?.matches?.length) return `<p class="view-loading is-pulsing" role="status">${dEsc(darts.error || "Loading picks…")}</p>`;
  const now = Date.now();
  const name = dayName(view);
  const me = uid();
  const members = darts.summary[code]?.members || [];
  const myNick = members.find((x) => x.uid === me)?.nick || "You";
  const ms = view.matches.slice().sort((a, b) => (a.sessionStart || "").localeCompare(b.sessionStart || "") || a.order - b.order);
  const lockOf = (m) => m.lockUtc || (view.sessions || []).find((x) => x.session === m.session)?.lockUtc || null;
  // A lock passed since this copy was read: read the day again (at most every 20 s).
  const stale = ms.some((m) => !m.void && !Array.isArray(view.mates?.[m.id]) && (m.locked || (lockOf(m) && Date.parse(lockOf(m)) <= now)));
  if (stale && now - (darts.matesReadAt || 0) > 20e3) { darts.matesReadAt = now; dartsLoadDay(code, day).then(() => render(), () => render()); }
  const final = (m) => m.status === "final";
  const card = (m) => {
    const vs = `${m.p1?.name || "TBC"} v ${m.p2?.name || "TBC"}`;
    const score = final(m) ? `${m.s1}–${m.s2}` : "v";
    const when = m.void || m.status === "walkover" ? "Void" : final(m) ? (m.provisional ? "Result · provisional" : "Final") : m.sessionStart || "";
    const head = `<div class="dk-mp-head"><span class="dk-mp-when">${dEsc(when)}</span><div class="dk-mp-players"><span class="dk-mp-p">${playerD({ ...m.p1, seed: null })}</span><b class="dk-mp-score">${dEsc(score)}</b><span class="dk-mp-p is-2">${playerD({ ...m.p2, seed: null })}</span></div></div>`;
    const mates = view.mates?.[m.id];
    if (!Array.isArray(mates)) {
      const lock = lockOf(m);
      const passed = !!m.locked;   // the server's word; a lock passed on this phone's clock only re-reads (above)
      const line = m.void ? "Doesn't count · no picks shown" : passed ? "Picks revealing…" : `Picks hidden until ${lock ? dDayTime(lock) : m.sessionStart || "the lock"}`;
      return `<section class="dk-card dk-mp is-hidden" aria-label="${dEsc(`${vs}. ${line}`)}">${head}<p class="dk-mp-hidden">🔒 ${dEsc(line)}</p></section>`;
    }
    const mine = view.myPicks?.[m.id];
    const rows = [{ uid: me, nick: myNick, you: true, ...(mine || { a: null, b: null, missed: true, points: m.void ? 0 : final(m) ? 0 : null }) }, ...mates];
    const settledRows = rows.some((r) => r.points != null);
    rows.sort((a, b) => (settledRows ? (b.points ?? -1) - (a.points ?? -1) : 0) || (a.you ? -1 : b.you ? 1 : 0) || String(a.nick).localeCompare(String(b.nick)));
    const row = (r) => `<div class="dk-rrow${r.you ? " is-you" : ""}"><span>${dEsc(r.you ? `${r.nick} (you)` : r.nick)}</span><span>${r.a == null ? "No pick" : `${r.a}–${r.b}`}</span>${r.a != null ? pointsBadgeD(r) : m.void || m.status === "walkover" ? voidBadge(" dk-badge") : final(m) ? dartsBadge(0, { extra: " dk-badge" }) : ""}</div>`;
    const picked = rows.filter((r) => r.a != null).length;
    return `<section class="dk-card dk-reveal dk-mp" aria-label="${dEsc(`${vs}: everyone's picks`)}">${head}<span class="dk-lb">EVERYONE'S PICKS · ${picked} OF ${rows.length}</span><div class="dk-mp-list">${rows.map(row).join("")}</div></section>`;
  };
  const locked = ms.filter((m) => Array.isArray(view.mates?.[m.id])).length;
  return `<div class="dk-page dk-mates-picks" aria-label="${dEsc(`${name}: mates' picks`)}">
    <p class="dk-mp-top">${dEsc(`${name} · ${locked} of ${ms.length} ${ms.length === 1 ? "match" : "matches"} locked`)}</p>
    ${ms.map(card).join("")}
  </div>`;
}

function dartsWhosInView() {
  const model = dartsWhosInModel(darts.whosIn);
  if (!model) { darts.whosIn = null; return darts.whosList != null ? dartsWhosListView() : dartsMatchView(); }
  const { match: m, inn, out, total, lockAt } = model;
  if (typeof ensureLockTicker === "function") ensureLockTicker();
  const pct = total ? Math.round((inn.length / total) * 100) : 0;
  const chips = (list, tick) => list.map((r) => `<span class="whos-chip${tick ? " is-in" : " is-out"}${r.uid === uid() ? " is-you" : ""}">${tick ? '<span aria-hidden="true">✓&nbsp;</span>' : ""}${dEsc(r.nick)}</span>`).join("");
  const pill = Number.isFinite(lockAt) && typeof lockPillStackD === "function" ? lockPillStackD(lockAt) : "";
  return `<section class="whos-in-d dk-whos" aria-labelledby="dkWhosTitle">
    <h2 id="dkWhosTitle" class="sr-only">Who's in, ${dEsc(dartsLeague()?.name || "")}</h2>
    <div class="whos-match"><span class="dk-whos-players"><b>${playerD({ ...m.p1, seed: null })}</b><span class="pk-v">v</span><b>${playerD({ ...m.p2, seed: null })}</b></span>${pill}</div>
    <div class="whos-count">
      <p class="whos-headline">${inn.length} of ${total} picked</p>
      <div class="whos-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${inn.length}" aria-label="${dEsc(`${inn.length} of ${total} picked`)}"><span style="width:${pct}%"></span></div>
      <p class="dk-whos-day">${dEsc(`${model.dayName}: ${model.allDone} of ${total} ${total === 1 ? "mate has" : "mates have"} picked everything`)}</p>
    </div>
    <div class="whos-lists">
      <p class="whos-tag is-in">PICKED · ${inn.length}</p>
      <div class="whos-chips">${inn.length ? chips(inn, true) : '<span class="whos-none">Nobody yet</span>'}</div>
      ${out.length ? `<hr class="whos-divider">
      <p class="whos-tag is-out">STILL TO PICK · ${out.length}</p>
      <div class="whos-chips">${chips(out, false)}</div>` : ""}
    </div>
    ${model.others.length ? `<div class="whos-nudge">
      <p class="whos-nudge-head">NUDGE THE REST</p>
      <div class="whos-bubble"><p class="whos-msg">${dEsc(model.message)}</p><span class="whos-link">${dEsc(model.link.replace(/^https?:\/\//, ""))}</span></div>
    </div>
    <div class="whos-bottom">
      <button type="button" class="cta-d whos-share dk-whos-share" data-darts-nudge aria-label="Nudge the rest, opens your share sheet">Nudge the rest</button>
      <p class="whos-foot">Darts Oracle never messages your mates itself.</p>
    </div>` : ""}
  </section>`;
}

function dartsMatchView() {
  const view = currentDayView();
  const m = (view?.matches || []).find((x) => x.id === darts.matchOpen);
  if (!m) { darts.matchOpen = null; return dartsPicksView(); }
  const mine = view.myPicks?.[m.id];
  const sess = (view.sessions || []).find((s) => s.session === m.session);
  const mates = view.mates?.[m.id];
  const people = (darts.summary[dartsCode()]?.members || []).length;
  // Football's flow: a chip only selects; "Lock it in" saves.
  const draft = darts.draft?.matchId === m.id ? darts.draft : null;
  const shown = draft || mine;
  const saving = darts.busyMatch === m.id;
  // build 77: Round 2 onwards picks with steppers (0–0 until a tap or a saved pick).
  const steppers = dartsUsesSteppers(m);
  const target = dartsTarget(m);
  const stepOn = steppers && !m.locked && !m.void;
  const sa = shown?.a ?? 0, sb = shown?.b ?? 0;
  const valid = !steppers || (shown && stepValid(shown.a, shown.b, target));
  const caps = stepCaps(sa, sb, target);
  const stepBtn = (side, delta, name) => {
    const off = saving || (delta < 0 ? (side === "a" ? sa : sb) <= 0 : (side === "a" ? sa : sb) >= caps[side]);
    return `<button type="button" class="pd-step dk-step" data-dk-step="${dEsc(m.id)},${side},${delta}" aria-label="${delta < 0 ? "Decrease" : "Increase"} ${dEsc(name || "")} sets"${off ? " disabled" : ""}>${delta < 0 ? "−" : "+"}</button>`;
  };
  const scoreBox = (side, name) => stepOn
    ? `<span class="dk-steps" role="group" aria-label="${dEsc(`${name || ""} sets`)}">${stepBtn(side, -1, name)}<span class="dk-bx is-big" data-dk-value="${side}">${side === "a" ? sa : sb}</span>${stepBtn(side, 1, name)}</span>`
    : setBox(shown ? shown[side] : null, "dk-bx is-big");
  const chips = steppers ? "" : setChips(m).map((c) => {
    const on = !!shown && shown.a === c.a && shown.b === c.b;
    return `<button type="button" class="dk-chip${on ? " is-on" : ""}" data-darts-select="${dEsc(m.id)}" data-a="${c.a}" data-b="${c.b}"${m.locked || m.void || saving ? " disabled" : ""} aria-pressed="${on}">${dEsc(c.label)}</button>`;
  }).join("");
  // 25: the count opens Who's in (football's); after the lock it shows everyone's picks.
  const matesHtml = !m.locked
    ? `<button type="button" class="dk-mates" data-darts-whos="${dEsc(m.id)}" aria-label="${dEsc(`${mates?.count ?? 0} of ${people} ${people === 1 ? "mate" : "mates"} picked. See who's in`)}">${mates?.count ?? 0} of ${people} <span class="dk-wide">${people === 1 ? "mate" : "mates"} </span>picked ›</button>`
    : Array.isArray(mates) ? `<button type="button" class="dk-mates" data-darts-reveal aria-label="See everyone's picks">See everyone's picks ›</button>` : "";
  const reveal = m.locked && Array.isArray(mates)
    ? `<div class="dk-card dk-reveal"><span class="dk-lb">EVERYONE'S PICKS</span>${mates.map((r) => `<div class="dk-rrow"><span>${dEsc(r.nick)}</span><span>${r.a == null ? "—" : `${r.a}–${r.b}`}</span>${pointsBadgeD(r)}</div>`).join("") || "<p>Just you in this league.</p>"}</div>` : "";
  const resultLine = m.status === "final" ? `<div class="dk-final">${m.provisional ? "Result" : "Final"}: ${dEsc(m.p1?.name)} ${m.s1}–${m.s2} ${dEsc(m.p2?.name)}${m.provisional ? ` <span class="dk-prov">provisional</span>` : ""}</div>`
    : m.status === "walkover" ? `<div class="dk-final">Walkover · void, 0 for everyone</div>`
    : m.held ? `<div class="dk-final is-held">Result in · confirming</div>` : "";
  return `${dartsLockStrip(view)}${dartsFlash()}<div class="dk-page dk-matchpage">
    <button type="button" class="dk-back" data-darts-back>‹ All picks</button>
    <div class="dk-card dk-mhead">
      <span class="dk-mwhen">${sessionIndex(view, m) === 0 ? "First on" : `${ordinalD(sessionIndex(view, m) + 1)} match`} · ${dEsc(`${dayName(view)} · ${ukDayLabel(m.tournamentDay)}`)} · ${dEsc(sess?.start || m.sessionStart)}</span>
      <div class="dk-mrow"><span class="dk-pname">${playerD(m.p1)}</span>${scoreBox("a", m.p1?.name)}</div>
      <span class="dk-v" aria-hidden="true">v</span>
      <div class="dk-mrow"><span class="dk-pname">${playerD(m.p2)}</span>${scoreBox("b", m.p2?.name)}</div>
      <span class="dk-mrule">${dEsc(ROUND_NAMES[m.round] || "")} · First to ${target} sets<span class="dk-wide"> · Each set first to 3 legs</span></span>
      ${resultLine}
    </div>
    ${stepOn ? `<p class="dk-step-help${valid ? " is-valid" : ""}" role="status">${dEsc(stepHelp(m, sa, sb, target))}</p>` : ""}
    ${m.locked ? "" : h2hPanel(m) + forecastPanel(m)}
    <div class="dk-tapline"><span class="pd-lock">${m.locked ? "Picks are locked" : mine ? `<span class="pd-lock-icon" aria-hidden="true">🔒</span>Your pick is locked in` : `<span class="pd-muted">${steppers ? `Tap + or −<span class="dk-wide"> to set each score</span><span class="dk-narrow"> to pick</span>` : "Tap a score to pick it"}</span>`}</span>${matesHtml}</div>
    ${steppers ? "" : `<span class="dk-lb dk-wide-block">PICK THE SCORE IN SETS</span>
    <div class="dk-chips">${chips}</div>`}
    ${mine && m.locked ? `<p class="dk-yours">Your pick ${mine.a}–${mine.b} ${pointsBadgeD(mine)}${m.status === "final" && m.provisional && mine.points != null ? ` <span class="dk-prov">provisional</span>` : ""}</p>` : ""}
    ${reveal}
    ${m.locked && Array.isArray(mates) ? `<button type="button" class="dk-share-link" data-darts-share-match="${dEsc(m.id)}">⇧ Share this match</button>` : ""}
    ${m.locked || m.void
      ? `<button type="button" class="dk-cta" data-darts-back>Back to my picks</button>`
      : `<button type="button" class="dk-cta lock-pick-button" data-darts-lock="${dEsc(m.id)}"${saving || !shown || !valid ? " disabled" : ""}>${saving ? "Saving..." : mine ? "Update pick" : "Lock it in"}</button>`}
  </div>`;
}

/** Before any result: every member on 0, all equal (football's table before a week). */
function zeroRows(code, key) {
  const members = darts.summary[code]?.members || [];
  const label = members.length > 1 ? "=1" : "1";
  return members.map((m) => ({ uid: m.uid, nick: m.nick || "", placeLabel: label, [key]: 0, move: null }))
    .sort((a, b) => (a.uid === uid() ? -1 : b.uid === uid() ? 1 : a.nick.localeCompare(b.nick)));
}

function tableRows(rows, key, showMove) {
  const me = uid();
  return rows.map((r, i) => {
    // Football's ▲N / ▼N / – (movementD), against the standings before the last settled match.
    const move = !showMove ? "" : movementD(r.move === "up" || r.move === "down" ? r.moveBy : 0);
    const cls = r.uid === me ? " is-you" : i === 0 && r[key] > 0 ? " is-top" : "";
    return `<div class="dk-trow${cls}"><span class="dk-tpos">${dEsc(r.placeLabel)}</span><span class="dk-tname">${dEsc(r.nick)}${r.uid === me ? " (you)" : ""}</span><span class="dk-tmove">${move}</span><span class="dk-tpts">${r[key]}</span></div>`;
  }).join("");
}

function podiumsHtml(code) {
  const summary = darts.summary[code];
  const rows = [];
  for (const d of (summary?.days || []).filter((x) => x.settled && !x.provisional).reverse()) {
    const t = darts.table[`${code}:${d.day}`];
    const no = Number.isInteger(d.dayNumber) ? d.dayNumber : dayNo(d.day, code);
    if (!t?.podium) { rows.push(`<button type="button" class="dk-prow-day" data-darts-podium="${d.day}">${dEsc(`Day ${no} podium`)} · show ›</button>`); continue; }
    const medal = (p) => (p === 1 ? "🥇" : p === 2 ? "🥈" : "🥉");
    rows.push(`<div class="dk-podday"><span class="dk-lb">${dEsc(`DAY ${no} PODIUM · ${ukDayLabel(d.date)}`.toUpperCase())}</span>${t.podium.map((r) => `<div class="dk-podrow"><span>${medal(r.place)}</span><span class="dk-tname">${dEsc(r.nick)}</span><span class="dk-tpts">${r.points}</span></div>`).join("")}</div>`);
  }
  return rows.length ? rows.join("") : `<p class="dk-empty">The first podium appears when the first day settles.</p>`;
}

const DARTS_LEAGUE_STRIP = true;
function dartsLeagueView() {
  const code = dartsCode();
  const league = dartsLeague();
  const cur = currentDayOf(code) ?? darts.selDay;
  // The current day's own view — never a day browsed on My Picks (that showed Day 2 for Day 1).
  const view = darts.day[`${code}:${cur}`] || null;
  if (!view && cur != null && code) dartsLoadDay(code, cur).then(() => render(), () => {});
  const shown = darts.leagueDay ?? cur;
  const shownView = darts.day[`${code}:${shown}`] || null;
  const shownDay = (darts.summary[code]?.days || []).find((d) => d.day === shown) || null;
  const t = darts.table[`${code}:${shown}`];
  const latest = darts.table[`${code}:latest`];
  const tab = darts.tableTab;
  const curDay = (darts.summary[code]?.days || []).find((d) => d.day === cur);
  // build 73 (Adam): the pill is "Day" — the row under it names the day.
  const pills = [["tonight", "Day"], ["tournament", "Tournament"], ["podiums", "Podiums"]].map(([k, label]) =>
    `<button type="button" class="dk-tab${tab === k ? " is-on" : ""}" data-darts-tab="${k}" aria-pressed="${tab === k}">${label}</button>`).join("");
  let body = "";
  if (tab === "podiums") body = podiumsHtml(code);
  else if (tab === "tournament") {
    const rows = dartsLiveTables(code, view)?.tour || latest?.tournament?.rows || [];
    const head = `<div class="dk-thead"><span class="dk-tpos">#</span><span class="dk-tname">PLAYER</span><span class="dk-tmove"></span><span class="dk-tpts">PTS</span></div>`;   // 1.12.1: no MOVE heading, as football
    body = rows.length ? `${head}${tableRows(rows, "total", true)}`
      : `${head}${tableRows(zeroRows(code, "total"), "total", false)}`;   // 1.12.1 b70: the 0 rows say it; no note
    if (latest?.champion?.length) body = `<div class="dk-champ">🏆 Champion: ${latest.champion.map((c) => dEsc(c.nick)).join(" & ")}</div>${body}`;
  } else {
    const rows = t?.today?.rows || [];
    // Football's ‹ Week N › row: back through the days of play, forward to the current day.
    const days = (darts.summary[code]?.days || []).map((d) => d.day);
    const at = days.indexOf(shown);
    const no = Number.isInteger(shownDay?.dayNumber) ? shownDay.dayNumber : dayNo(shown, code);
    const isCur = shown === cur;
    const date = shownDay?.date || shownView?.date;
    const final = !!shownDay?.settled && !shownDay?.provisional && !!t?.settled && !t?.today?.provisional;
    // v1.12.1 · 1: the table as it stands after every settled match, ▲ / ▼ against before the last one.
    const live = dartsLiveTables(code, shownView);
    const label = `Day ${no} · ${isCur ? (date === ukToday() ? "today" : (date ? ukDayLabel(date) : "")) : (date ? ukDayLabel(date) : "")}${!isCur && final ? " · settled" : ""}`;
    // 1.12.2 · A1: the same swipe row, compact, in place of ‹ Day N › (approved by Adam, 11 Dec).
    const stripOn = DARTS_LEAGUE_STRIP;
    const pastDays = { days: (darts.summary[code]?.days || []).filter((d) => days.indexOf(d.day) <= days.indexOf(cur)) };
    const nav = stripOn ? `${dayStrip(pastDays, code, { compact: true, selected: shown, attr: "data-darts-lday" })}${(live ? live.provisional : t?.today?.provisional) ? `<span class="dk-prov dk-strip-prov">provisional</span>` : ""}` : `<div class="round-nav-d dk-round-nav"><button type="button" class="round-nav-btn" data-darts-step="-1"${at > 0 ? "" : " disabled"} aria-label="Previous day">‹</button>
        <span class="round-nav-label">${dEsc(label)}${(live ? live.provisional : t?.today?.provisional) ? ` <span class="dk-prov">provisional</span>` : ""}</span>
        <button type="button" class="round-nav-btn" data-darts-step="1"${isCur || at < 0 ? " disabled" : ""} aria-label="Next day">›</button></div>`;
    const head = `<div class="dk-thead"><span class="dk-tpos">#</span><span class="dk-tname">PLAYER</span><span class="dk-tmove"></span><span class="dk-tpts">PTS</span></div>`;
    const podium = final ? `<div class="past-week-links"><button type="button" class="podium-link-d is-board" data-darts-tab="podiums" aria-label="${dEsc(`Day ${no} podium`)}"><span aria-hidden="true">🏆 Day ${no} podium ›</span></button></div>` : "";
    body = live
      ? `${nav}${head}${tableRows(live.day, "points", live.moved)}${podium}`
      : rows.length && t?.settled
      ? `${nav}${head}${tableRows(rows, "points", false)}${podium}`
      : `${nav}${head}${tableRows(zeroRows(code, "points"), "points", false)}`;   // 1.12.1 b70: the 0 rows say it; no note
  }
  // v1.12.1 build 69 · B: football's League status bar, darts' colours and nouns (it
  // replaces "Day N is live ›", "Pick N more" and the admin's "Set Day N's matches").
  const cta = typeof leagueStatusBarD === "function" ? leagueStatusBarD(dartsStatusModel(code, view, league)) : "";
  return `${dartsLockStrip(view)}${dartsFlash()}<div class="dk-page dk-league">
    ${cta}
    <div class="dk-card dk-board"><div class="dk-tabs">${pills}<button type="button" class="dk-tab is-share" data-darts-share-table aria-label="Share this table">⇧<span class="dk-share-word"> Share</span></button></div>
      <div class="dk-tbody">${body}</div>
      <div class="invite-row-d"><button type="button" class="invite-pill-d" data-darts-invite="${dEsc(code)}" data-invite-copy="${dEsc(code)}" aria-label="${dEsc(`Invite mates to ${league?.name || "this league"}. Code ${code.split("").join(" ")}. Touch and hold to copy the code`)}"><span class="invite-pill-icon" aria-hidden="true">⇧</span><span aria-hidden="true"><span class="invite-word">Invite · </span><b>${dEsc(code)}</b></span></button><button type="button" class="ghost-pill foot-pill dk-ghost" data-darts-sheet="manage" aria-label="Manage leagues">⚙ Manage</button><button type="button" class="ghost-pill foot-pill dk-ghost" data-darts-sheet="create" aria-label="New league">＋ New</button></div>
    </div>
  </div>`;
}

/** "Sat 12:30" (UK) — football's dayTime, for an ISO time. */
const dDayTime = (iso) => `${new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short" }).format(new Date(iso))} ${ukTime(iso)}`;

/**
 * v1.12.1 build 69 · B: darts' model for the shared League status bar. No "not set"
 * state (Option A: every day opens with all its matches). Every tap opens My Picks
 * on the day; the admin's "Edit Day N's matches" link lasts while the server says
 * the day can still change (its cut-off).
 */
function dartsStatusModel(code, view, league) {
  if (!view?.matches?.length) return null;
  const no = Number.isInteger(view.dayNumber) ? view.dayNumber : dayNo(view.day, code);
  const name = `Day ${no}`;
  const attrs = `data-darts-live="${dEsc(view.day)}"`;
  const playable = view.matches.filter((m) => !m.void && m.status !== "walkover");
  const made = playable.filter((m) => view.myPicks?.[m.id]).length;
  const missing = playable.filter((m) => !view.myPicks?.[m.id] && !m.locked);
  const started = (view.sessions || []).some((x) => x.locked) || !!view.locked;
  const edit = league?.isAdmin && (view.canSwap || view.canPublish) && view.cutOffUtc
    ? { label: `Edit ${name}'s matches`, until: `until ${dDayTime(view.cutOffUtc)}`, attrs: `data-darts-picker="${dEsc(view.day)}"` } : null;
  // build 73: "👥 Who's in · every match ›" — the day's matches, each "N/M in ›" (dartsWhosListView).
  const whos = { attrs: `data-darts-whos-all="${dEsc(view.day)}"` };
  if (missing.length) return { sport: "darts", kind: "picks", main: "Make your picks ›", sub: `${name} · ${made} of ${playable.length} picked`, attrs, edit, whos };
  if (started) return { sport: "darts", kind: "mates", main: "See mates' picks ›", sub: `${name} · as it stands`, attrs: `data-darts-mates="${dEsc(view.day)}"`, whos };
  const next = (view.sessions || []).filter((x) => !x.locked && x.lockUtc).map((x) => x.lockUtc).sort()[0];
  return { sport: "darts", kind: "done", main: `${name} is live ✓`, sub: `All ${playable.length} picked${next ? ` · change until ${dDayTime(next)}` : ""}`,
    attrs, aria: `${name} is live. All ${playable.length} picked. Open My Picks`, edit, whos };
}

function dartsRulesView() {
  return `<div class="dk-page dk-rules">
    <div class="dk-card"><span class="dk-lb">HOW DARTS ORACLE WORKS</span><p class="dk-big">Predict the <b>score in sets</b> of each featured match. Early rounds are first to 3 sets; the matches get longer each round, up to first to 7 in the final.</p></div>
    <div class="dk-card"><span class="dk-lb">SCORING</span>
      <div class="dk-rule">${dartsBadge(5, { exact: true, extra: " score-badge" })}<span>Exact set score</span><small>pick 3–1 · ends 3–1</small></div>
      <div class="dk-rule">${dartsBadge(2, { extra: " score-badge" })}<span>Right winner, wrong sets</span><small>pick 3–0 · ends 3–2</small></div>
      <div class="dk-rule">${dartsBadge(0, { extra: " score-badge" })}<span>Wrong winner or no pick</span><small>pick 3–1 · ends 1–3</small></div>
      <div class="dk-rule">${voidBadge(" score-badge")}<span>Walkover or withdrawal</span><small>0 for everyone</small></div>
    </div>
    <div class="dk-card"><span class="dk-lb">HOW THE LEAGUE WORKS</span>
      <p>🎯 <b>Every match counts.</b> All of the day's matches, unless your admin unticks some before the cut-off, 2 hours before the first session. Not set by then? Every match counts.</p>
      <p>🔒 <b>Picks lock when each session starts.</b> Afternoon at 12:30, evening at 19:00 (UK). Everyone's picks for that session are revealed then.</p>
      <p>📊 <b>Tables update as each match ends.</b> A result counts at once as <i>provisional</i> and is final a few minutes later. Never mid-match.</p>
      <p>🗓️ <b>Day table:</b> everyone starts on 0. <b>Tournament table:</b> all your days added up.</p>
      <p>🏆 <b>Daily podium and champion.</b> The top 3 each day win 🥇 🥈 🥉 once all its results are final. Top of the table after the final is champion.</p>
      <p>🎄 <b>Christmas break.</b> No play on 24, 25, 26 and 31 December; the table carries over.</p>
    </div>
    <div class="dk-card"><span class="dk-lb">SETS TO WIN</span><p>Rounds 1–2: 3 · Rounds 3–4: 4 · Quarter-finals: 5 · Semi-finals: 6 · Final: 7</p></div>
    <p class="rules-attribution dk-credit">Draw &amp; results: <a href="https://www.wikipedia.org" target="_blank" rel="noopener">Wikipedia (CC BY-SA)</a></p>
  </div>`;
}

// --- the admin picker (re-skinned from the Oz picker) -------------------------

async function openDartsPicker(day) {
  const code = dartsCode();
  darts.picker = { day, loading: true, selection: new Set(), matches: [], error: "", confirm: false };
  render();
  await loadPickerOptions();
}

async function loadPickerOptions() {
  const code = dartsCode();
  const p = darts.picker;
  if (!p) return;
  try {
    const o = await api(`/darts/league/${code}/day/${p.day}/options?uid=${encodeURIComponent(uid())}`);
    Object.assign(p, { loading: false, options: o, matches: o.matches, rule: o.rule, preTicked: o.preTicked, selection: new Set(o.selection?.matchIds || o.preTicked) });
  } catch (error) {
    p.loading = false;
    p.error = error?.message || "Couldn't load the matches.";
  }
  render();
}

/**
 * The admin picker — football's "Set the games": every match pre-ticked, untick
 * any; at least 1, at most every match; Publish asks first ("Publish all 8
 * matches?" / "Publish these 5 matches?"), and an amend says "Update".
 */
function dartsPickerView() {
  const p = darts.picker;
  const o = p.options;
  const max = o?.rule?.max ?? (o?.matches || []).filter((m) => m.status !== "walkover").length;
  const min = o?.rule?.min ?? 1;
  const count = p.selection.size;
  const amending = !!o?.selection;
  const sessions = [];
  if (o) {
    const by = new Map();
    for (const m of o.matches) {
      if (!by.has(m.session)) by.set(m.session, []);
      by.get(m.session).push(m);
    }
    for (const [, ms] of [...by.entries()].sort((a, b) => String(a[1][0].startUtc || a[0]).localeCompare(String(b[1][0].startUtc || b[0])))) {
      sessions.push(`<div class="dk-sess"><span class="dk-lb">${dEsc(`${ms[0].sessionName} · ${ms[0].sessionStart}`).toUpperCase()}</span></div>${ms.sort((a, b) => a.order - b.order).map((m) => {
        const on = p.selection.has(m.id);
        const off = m.status === "walkover" || (m.status !== "scheduled" && !on);
        return `<button type="button" class="dk-pick-row${on ? " is-on" : ""}" data-darts-tick="${dEsc(m.id)}"${off ? " disabled" : ""} aria-pressed="${on}"><span class="dk-tick" aria-hidden="true">${on ? "✓" : ""}</span><span class="dk-players"><span class="dk-pname">${playerD(m.p1)}</span><span class="dk-pname">${playerD(m.p2)}</span></span><span class="dk-bo">${ROUND_NAMES[m.round]?.replace("Round ", "R") || ""}</span></button>`;
      }).join("")}`);
    }
  }
  const ready = count >= min && count <= max;
  const label = `Day ${o?.dayNumber ?? dayNo(p.day)}`;
  const counter = min === max ? `Select ${max} · ${count} selected` : `Select ${min}–${max} · ${count} selected`;
  const confirm = p.confirm ? `<div class="picker-confirm-scrim"><div class="picker-confirm" role="dialog" aria-modal="true" aria-label="Confirm matches">
      <strong>${dEsc(amending ? `Update ${label} to ${count} ${count === 1 ? "match" : "matches"}?` : count === max ? `Publish all ${max} ${max === 1 ? "match" : "matches"}?` : `Publish these ${count} ${count === 1 ? "match" : "matches"}?`)}</strong>
      <p>You can change the matches until the first session.</p>
      <div class="picker-confirm-actions"><button class="secondary" type="button" data-darts-confirm-back${p.busy ? " disabled" : ""}>Back</button><button class="primary" type="button" data-darts-publish${p.busy ? " disabled" : ""}>${p.busy ? "Publishing…" : amending ? "Update" : "Publish"}</button></div>
    </div></div>` : "";
  return `<div class="dk-picker">
    <div class="dk-phead"><button type="button" class="dk-pback" data-darts-picker-close>‹ League</button><div class="dk-ptitle"><b>${dEsc(`Set ${label}'s matches`)}</b><span>${o ? dEsc(`${label} · ${ukDayLabel(o.date)} · ${dayRounds(o.matches)}`.toUpperCase()) : ""}</span></div></div>
    ${o ? `<div class="dk-pinfo">Every match counts unless you untick it. Publish by <b>${dEsc(ukTime(o.cutOffUtc))}</b>; picks lock at <b>${dEsc(ukTime(o.lockUtc))}</b>, the first session. Not set by then? Every match counts.</div>` : ""}
    <div class="dk-plist">${p.loading ? `<p class="view-loading is-pulsing">Loading the matches…</p>` : p.error ? `<p class="dk-error">${dEsc(p.error)}</p>` : sessions.join("")}</div>
    <div class="dk-pbar"><div class="dk-pcount"><strong>${dEsc(counter)}</strong><button type="button" class="dk-reset" data-darts-picker-reset>Tick all</button></div>
      <button type="button" class="dk-cta" data-darts-set${ready && !p.busy ? "" : " disabled"}>${amending ? "Update line-up" : "Publish to league"}</button></div>
    ${confirm}
  </div>`;
}

// --- sheets: leagues, create, join, add ----------------------------------------

/*
 * The darts sheets are football's own sheet component: a native <dialog> opened
 * with showModal() — create / join / add are the centred dialog of #joinDialog
 * (form method="dialog", .dialog-head, a label and input, .primary.wide), the
 * leagues list is the bottom dialog.sheet of #leaguesSheet. A modal dialog sits
 * in the top layer, so WebKit keeps the focused field above the keyboard; a
 * position:fixed bottom panel stays behind it, because the app undoes every
 * document scroll (restoreViewport) that would otherwise have revealed it.
 *
 * The body is written once per sheet. Busy and an error patch it in place, so the
 * focused input — and what was typed — is never replaced.
 */
function dartsSheetBody(kind) {
  const nameField = `<label for="dartsNick">Your name</label><input id="dartsNick" name="dartsNick" maxlength="24" autocomplete="nickname" value="${dEsc(typeof playerName !== "undefined" ? playerName : "")}" placeholder="Your name">`;
  const head = (title, eyebrow = "Darts Oracle") => `<div class="dialog-head"><div><span class="eyebrow">${dEsc(eyebrow)}</span><h2>${dEsc(title)}</h2></div><button class="icon-button" type="button" aria-label="Close" data-darts-sheet-close>×</button></div>`;
  const tail = (label) => `<p class="dk-error" role="alert" data-darts-sheet-error hidden></p><button class="primary wide" type="submit" data-darts-submit data-label="${dEsc(label)}">${dEsc(label)}</button>`;
  if (kind === "leagues") {
    // 1.12.1 (build 68): the switcher is open — warm each league's current day.
    if (typeof setTimeout === "function") setTimeout(dartsPrefetchAll, 0);
    const rows = (darts.me?.leagues || []).map((l) => `<button type="button" class="dk-lrow${l.code === dartsCode() ? " is-on" : ""}" data-darts-choose="${dEsc(l.code)}"><b>${dEsc(l.name)}</b>${l.isAdmin ? `<span>You're admin</span>` : ""}</button>`).join("");
    const add = (darts.me?.canAddDarts || []).map((l) => `<button type="button" class="dk-add-row" data-darts-add="${dEsc(l.code)}"><span class="dk-add-name">${dEsc(l.name)}</span><span class="dk-add-n">${l.members} ${l.members === 1 ? "mate" : "mates"}</span><span class="dk-add-go">Add darts ›</span></button>`).join("");
    return `<div class="sheet-grip" aria-hidden="true"></div><div class="sheet-head"><h2>Darts leagues</h2><button type="button" class="sheet-done" data-darts-sheet-close>Done</button></div>
      <div class="dk-sheet-list">${rows || "<p class=\"field-hint\">You're not in a darts league yet.</p>"}
      <button type="button" class="dk-cta" data-darts-sheet="create">Start a darts league</button>
      <button type="button" class="dk-cta is-secondary" data-darts-sheet="join">Join with a code</button>
      ${add ? `<span class="dk-lb">ADD DARTS TO A FOOTBALL LEAGUE</span>${add}` : ""}</div>`;
  }
  if (kind === "create") {
    return `<form method="dialog" data-darts-form="create">${head("Start a darts league")}
      <label for="dartsLeagueName">League name</label><input id="dartsLeagueName" name="dartsLeagueName" maxlength="40" autocomplete="off" placeholder="Darts Oracle" enterkeyhint="next">
      ${nameField}${tail("Create league")}</form>`;
  }
  if (kind === "join") {
    return `<form method="dialog" data-darts-form="join">${head("Join a darts league", "You're invited")}
      <label for="dartsJoinCode">League code</label><input id="dartsJoinCode" name="dartsJoinCode" maxlength="6" autocomplete="off" autocapitalize="characters" value="${dEsc(darts.joinCode)}" placeholder="ABC123" enterkeyhint="next">
      ${nameField}${tail("Join")}</form>`;
  }
  // v1.12.1 · 3/4: Manage leagues, League settings expanded — football's, for darts.
  if (kind === "manage") {
    const l = dartsLeague();
    const code = dartsCode();
    const n = darts.summary[code]?.members?.length || 0;
    const settings = l ? `<details class="league-settings dk-settings" open>
        <summary class="league-settings-head"><span class="league-settings-title"><span>League settings</span><span class="league-settings-config">${dEsc(`${l.name} · ${n} ${n === 1 ? "member" : "members"}`)}</span></span></summary>
        <div class="league-settings-body">
          <div class="league-code"><span>League code</span><strong>${dEsc(code)}</strong></div>
          <button class="secondary wide" type="button" data-darts-invite="${dEsc(code)}">Invite mates</button>
          <button class="secondary wide" type="button" data-darts-sheet="nick">Change my name in this league</button>
          ${l.isAdmin ? `<button class="link-danger" type="button" data-darts-sheet="delete">Delete league</button>` : ""}
        </div>
      </details>` : "";
    return `<div class="sheet-grip" aria-hidden="true"></div><div class="sheet-head"><h2>Manage leagues</h2><button type="button" class="sheet-done" data-darts-sheet-close>Done</button></div>
      <div class="dk-sheet-list">${settings}
      <button type="button" class="dk-cta" data-darts-sheet="create">Start a darts league</button>
      <button type="button" class="dk-cta is-secondary" data-darts-sheet="join">Join with a code</button></div>`;
  }
  if (kind === "nick") {
    const l = dartsLeague();
    const mine = (darts.summary[dartsCode()]?.members || []).find((m) => m.uid === uid())?.nick || (typeof playerName !== "undefined" ? playerName : "");
    return `<form method="dialog" data-darts-form="nick">${head("Change my name", l?.name || "Darts Oracle")}
      <label for="dartsNick">Your name in this league</label><input id="dartsNick" name="dartsNick" maxlength="24" autocomplete="nickname" value="${dEsc(mine)}" placeholder="Your name">
      <p class="field-hint">${dEsc(`Only your mates in ${l?.name || "this league"} see it.`)}</p>${tail("Save")}</form>`;
  }
  // v1.12.1 · 3: the admin's Delete league, confirmed.
  if (kind === "delete") {
    const l = dartsLeague();
    const n = darts.summary[dartsCode()]?.members?.length || 0;
    return `<form method="dialog" data-darts-form="delete" class="dk-delete">${head(`Delete ${l?.name || "this league"}?`)}
      <p class="dk-delete-text">${dEsc(`Removes the league and its tables for all ${n} ${n === 1 ? "member" : "members"}. Can't be undone.`)}</p>
      <p class="dk-error" role="alert" data-darts-sheet-error hidden></p>
      <button class="primary wide dk-danger" type="submit" data-darts-submit data-label="Delete league">Delete league</button>
      <button class="secondary wide" type="button" data-darts-sheet="manage">Cancel</button></form>`;
  }
  if (kind === "add") {
    const l = (darts.me?.canAddDarts || []).find((x) => x.code === darts.addCode);
    return `<form method="dialog" data-darts-form="add">${head(`Add darts to ${l?.name || "your league"}`)}
      <p class="field-hint">Your ${l?.members ?? ""} mates join with the same nicknames. Anyone can leave it.</p>
      ${tail("Add darts")}</form>`;
  }
  return "";
}

let dartsDialogKey = "";
function dartsDialogEl() {
  let dialog = document.getElementById("dartsDialog");
  if (dialog) return dialog;
  dialog = document.createElement("dialog");
  dialog.id = "dartsDialog";
  dialog.setAttribute("tabindex", "-1");
  dialog.setAttribute("aria-label", "Darts leagues");
  // Escape, or the system closing it: the sheet is gone.
  dialog.addEventListener("close", () => {
    dartsDialogKey = "";
    if (darts.sheet) { darts.sheet = null; darts.sheetError = ""; render(); }
  });
  // A tap on the backdrop (the dialog element itself) closes it, as football's do.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) { darts.sheet = null; render(); }
  });
  // The keyboard's Go and the submit button: football's path — dismiss the
  // keyboard first, then submit.
  dialog.addEventListener("submit", (event) => {
    event.preventDefault();
    const kind = event.target?.dataset?.dartsForm;
    if (typeof dismissKeyboard === "function") dismissKeyboard();
    if (kind) dartsSubmit(kind);
  });
  document.body.append(dialog);
  return dialog;
}

/** Opens, switches, patches or closes the darts dialog to match darts.sheet. */
function dartsSyncDialog(active) {
  const kind = active ? darts.sheet : null;
  const existing = document.getElementById("dartsDialog");
  if (!kind) {
    dartsDialogKey = "";
    if (existing?.open) existing.close();
    return;
  }
  const dialog = dartsDialogEl();
  const key = `${kind}|${kind === "add" ? darts.addCode : ""}|${kind === "leagues" ? JSON.stringify([darts.me?.leagues, darts.me?.canAddDarts, dartsCode()]) : ""}|${kind === "manage" || kind === "delete" ? JSON.stringify([dartsLeague(), darts.summary[dartsCode()]?.members?.length]) : ""}`;
  if (key !== dartsDialogKey) {
    dialog.className = kind === "leagues" || kind === "manage" ? "sheet dk-dialog" : "dk-dialog";
    dialog.innerHTML = dartsSheetBody(kind);
    dartsDialogKey = key;
  }
  // Patch, never rewrite: busy, the error.
  const submit = dialog.querySelector("[data-darts-submit]");
  if (submit) {
    submit.disabled = !!darts.busy;
    submit.textContent = darts.busy ? "One moment…" : submit.dataset.label;
  }
  const err = dialog.querySelector("[data-darts-sheet-error]");
  if (err) { err.textContent = darts.sheetError || ""; err.hidden = !darts.sheetError; }
  if (!dialog.open) dialog.showModal();
}

const sheetValue = (id) => document.getElementById(id)?.value?.trim() || "";

function rememberAccount(data) {
  try { if (data?.recovery && !localStorage.getItem(STORAGE.recovery)) localStorage.setItem(STORAGE.recovery, data.recovery); } catch { /* none */ }
}

async function dartsSubmit(kind) {
  if (darts.busy) return;
  if (kind === "delete") return dartsDeleteLeague();
  if (kind === "nick") return dartsRename();
  const nick = sheetValue("dartsNick") || (typeof playerName !== "undefined" ? playerName : "");
  if ((kind === "create" || kind === "join") && !nick) { darts.sheetError = "Add your name first."; render(); return; }
  darts.busy = true;
  darts.sheetError = "";
  render();
  try {
    let data;
    if (kind === "create") data = await api("/darts/league", { uid: uid(), nickname: nick, name: sheetValue("dartsLeagueName") || undefined });
    if (kind === "join") data = await api("/darts/join", { uid: uid(), code: (sheetValue("dartsJoinCode") || darts.joinCode).toUpperCase(), nick, nickname: nick });
    if (kind === "add") data = await api("/darts/league/link", { uid: uid(), code: darts.addCode });
    rememberAccount(data);
    if (nick && typeof playerName !== "undefined" && !playerName && typeof STORAGE !== "undefined") {
      try { localStorage.setItem(STORAGE.name, nick); playerName = nick; } catch { /* none */ }
    }
    if (data?.code) setDartsLeague(data.code);
    darts.sheet = null;
    darts.joinCode = "";
    dartsFlashOnce(kind === "join" ? "You're in" : kind === "add" ? "Darts added · your mates are in" : "League ready · invite your mates");
    await dartsRefresh({ quiet: true });
  } catch (error) {
    darts.sheetError = error?.message || "That didn't work. Try again.";
  } finally {
    darts.busy = false;
    render();
  }
}

/** v1.12.1 · 3: the admin deletes the darts league (the engine's delete: tables, days, picks' league data). */
async function dartsDeleteLeague() {
  const code = dartsCode();
  const name = dartsLeague()?.name || code;
  if (!code || !dartsLeague()?.isAdmin) return;
  darts.busy = true;
  darts.sheetError = "";
  render();
  try {
    await api("/darts/league/delete", { uid: uid(), code });
    if (darts.me?.leagues) darts.me.leagues = darts.me.leagues.filter((l) => l.code !== code);
    delete darts.summary[code];
    for (const k of Object.keys(darts.day)) if (k.startsWith(`${code}:`)) delete darts.day[k];
    for (const k of Object.keys(darts.table)) if (k.startsWith(`${code}:`)) delete darts.table[k];
    setDartsLeague(dartsCode());
    darts.sheet = null;
    dartsFlashOnce(`Deleted ${name}`);
    await dartsRefresh({ quiet: true });
  } catch (error) {
    darts.sheetError = error?.message || "Couldn't delete the league. Try again.";
  } finally {
    darts.busy = false;
    render();
  }
}

/** v1.12.1 · 4: Change my name in this league (the engine's /league/nick). */
async function dartsRename() {
  const code = dartsCode();
  const nick = sheetValue("dartsNick").slice(0, 24);
  if (!nick) { darts.sheetError = "Name can't be empty"; render(); return; }
  darts.busy = true;
  darts.sheetError = "";
  render();
  try {
    const res = await api("/darts/league/nick", { uid: uid(), code, nick });
    const now = res?.nick || nick;
    // Write through at once: the summary's read can lag the write (KV).
    for (const m of darts.summary[code]?.members || []) if (m.uid === uid()) m.nick = now;
    darts.sheet = null;
    dartsFlashOnce(`Now showing as ${now} in this league`);
    render();
    await dartsRefresh({ quiet: true });
    for (const m of darts.summary[code]?.members || []) if (m.uid === uid()) m.nick = now;
  } catch (error) {
    darts.sheetError = error?.message || "Couldn't change your name. Try again.";
  } finally {
    darts.busy = false;
    render();
  }
}

/**
 * v1.12.1: a darts alert's tap — { s: "darts", v: 1, k: "open" | "lock", c: CODE, d: day }.
 * The server can start sending them without another build: the tap opens that
 * league's My Picks on that day (or darts My Picks, if this phone isn't in it).
 */
function dartsNotificationRoute(block) {
  if (Number(block?.v) !== 1) return null;
  const code = String(block.c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  const day = Number(block.d);
  return { sport: "darts", code, day: Number.isInteger(day) ? day : null, kind: block.k === "lock" ? "lock" : "open" };
}

async function openDartsNotification(route) {
  setSport("darts");
  if (!darts.me) { try { await dartsRefresh({ quiet: true }); } catch { /* shown as darts' own error */ } }
  const mine = (darts.me?.leagues || []).some((l) => l.code === route.code);
  if (mine && route.code !== dartsCode()) setDartsLeague(route.code);
  if (mine && route.day != null) darts.selDay = route.day;
  darts.matchOpen = null;
  darts.whosIn = null;
  navigateToView("picks");
  dartsRefresh({ quiet: true });
  return `darts:${mine ? route.code : "picks"}:${route.day ?? "-"}`;
}

// --- actions ----------------------------------------------------------------

/**
 * Football's savePick, for darts: optimistic, then back to My Picks where the
 * card says "Pick saved"; a failure is football's flash, the pick put back and
 * the match left open with the selection.
 */
async function dartsLockIn(matchId) {
  const code = dartsCode();
  const view = currentDayView();
  const sel = darts.draft?.matchId === matchId ? darts.draft : view?.myPicks?.[matchId];
  if (!view || !sel || darts.busyMatch) return;
  const { a, b } = sel;
  // build 77: a stepper score is saved only once exactly one player is on the target.
  const match = (view.matches || []).find((x) => x.id === matchId);
  if (match && dartsUsesSteppers(match) && !stepValid(a, b, dartsTarget(match))) return;
  const prev = view.myPicks?.[matchId];
  // Nothing looks saved until the server says so: the draft shows while saving.
  darts.draft = { matchId, a, b };
  darts.busyMatch = matchId;
  render();
  try {
    const res = await api("/darts/pick", { uid: uid(), code, matchId, a, b });
    if (!res || res.ok !== true) throw new Error("not saved");
    const savedAt = Date.now();
    view.myPicks = { ...(view.myPicks || {}), [matchId]: { a, b, savedAt } };
    dartsSaveCache();
    darts.pending[`${code}:${matchId}`] = { a, b, at: savedAt, savedAt };
    darts.draft = null;
    darts.matchOpen = null;
    darts.busyMatch = "";
    darts.listScroll = 0;
    render({ scrollTop: true });
    // The mates' count includes this pick now: take the day as the server has
    // it, keeping this phone's savedAt so the confirmation runs its course.
    const keep = view.myPicks[matchId];
    dartsLoadDay(code, darts.selDay).then(() => {
      const fresh = currentDayView();
      if (fresh?.myPicks?.[matchId] && keep) fresh.myPicks[matchId] = { ...fresh.myPicks[matchId], savedAt: keep.savedAt };
      render();
    }, () => {});
    const savedMs = typeof PICK_SAVED_CARD_MS === "number" ? PICK_SAVED_CARD_MS : 2400;
    setTimeout(() => render(), savedMs + 50);
    return;
  } catch (error) {
    // Never look saved: the last saved pick (if any) stands, the new choice stays as a draft to retry.
    view.myPicks = { ...(view.myPicks || {}) };
    if (prev) view.myPicks[matchId] = prev; else delete view.myPicks[matchId];
    darts.draft = { matchId, a, b };
    // A lock or a removed match is a reason worth giving; anything else is just "try again".
    const why = (error?.status === 403 || error?.status === 409) && error?.message ? ` — ${error.message}` : "";
    setFlash(`Couldn't save your pick, try again${why}`, "error");
  }
  darts.busyMatch = "";
  render();
}

async function dartsPublish() {
  const p = darts.picker;
  if (!p || p.busy) return;
  p.busy = true;
  render();
  try {
    await api("/darts/league/publish", { uid: uid(), code: dartsCode(), day: p.day, matchIds: [...p.selection] });
    const label = `Day ${p.options?.dayNumber ?? dayNo(p.day)}`;
    darts.picker = null;
    dartsFlashOnce(`${label} is live · your mates can pick`);
    await dartsRefresh({ quiet: true });
  } catch (error) {
    p.busy = false;
    p.confirm = false;
    p.error = "";
    setFlash(error?.message || "Couldn't publish", "error");
  }
  render();
}


/** The darts invite link: its own page (darts preview), e.g. https://abigwood.github.io/prem-oracle/darts/?join=CODE. */
const DARTS_WEB_BASE = "https://abigwood.github.io/prem-oracle/darts/";
function dartsInviteLink(code) {
  return `${DARTS_WEB_BASE}?join=${encodeURIComponent(code)}`;
}

/** The day League's Day table shows (its stepper), and its "Day N · Sat 12 Dec" line. */
function dartsShownDay(code = dartsCode()) {
  const shown = darts.leagueDay ?? currentDayOf(code) ?? darts.selDay;
  const d = (darts.summary[code]?.days || []).find((x) => x.day === shown);
  const no = Number.isInteger(d?.dayNumber) ? d.dayNumber : dayNo(shown, code);
  return { day: shown, no, date: d?.date || null, line: dCardDayLine(no, d?.date) };
}


/** League's ⇧ Share: the Day table, the Tournament table (or the champion), or the latest podium — as a picture. */
function dartsShareTable() {
  const code = dartsCode();
  const name = dartsLeague()?.name || code;
  const latest = darts.table[`${code}:latest`];
  if (darts.tableTab === "tournament") {
    const liveTour = dartsLiveTables(code, currentDayView())?.tour;
    const rows = liveTour || (latest?.tournament?.rows?.length ? latest.tournament.rows : zeroRows(code, "total"));
    if (latest?.champion?.length) {
      const top = rows[0]?.total;
      dartsShareCard(drawDartsChampionCard({ league: name, code, champions: latest.champion, total: top }), `darts-oracle-champion-${code}.png`);
      return;
    }
    dartsShareCard(drawDartsTableCard({ league: name, code, title: `Tournament · after ${dartsShownDay(code).line.split(" · ")[0]}`, rows, key: "total", showMove: true }), `darts-oracle-tournament-${code}.png`);
    return;
  }
  if (darts.tableTab === "podiums") {
    const d = [...(darts.summary[code]?.days || [])].reverse().find((x) => x.settled && !x.provisional && darts.table[`${code}:${x.day}`]?.podium);
    if (d) {
      const no = Number.isInteger(d.dayNumber) ? d.dayNumber : dayNo(d.day, code);
      const t = darts.table[`${code}:${d.day}`];
      dartsShareCard(drawDartsPodiumCard({ league: name, code, title: dCardDayLine(no, d.date), podium: t.podium }), `darts-oracle-day-${no}-podium-${code}.png`);
      return;
    }
  }
  const shown = dartsShownDay(code);
  const t = darts.table[`${code}:${shown.day}`];
  const live = dartsLiveTables(code, darts.day[`${code}:${shown.day}`]);
  const rows = live?.day || (t?.settled && t?.today?.rows?.length ? t.today.rows : zeroRows(code, "points"));
  const asItStands = live ? live.provisional || !(t?.settled && !t?.today?.provisional) : t?.today?.provisional;
  dartsShareCard(drawDartsTableCard({ league: name, code, title: `${shown.line}${asItStands ? " · as it stands" : ""}`, rows, key: "points", showMove: false }),
    `darts-oracle-day-${shown.no}-${code}.png`);
}

/** The opened match's ⇧ Share (after its lock): the result in sets with everyone's picks. */
function dartsShareMatch(matchId) {
  const code = dartsCode();
  const view = currentDayView();
  const m = (view?.matches || []).find((x) => x.id === matchId);
  if (!m) return;
  const mine = view.myPicks?.[m.id];
  const nick = (darts.summary[code]?.members || []).find((x) => x.uid === uid())?.nick || (typeof playerName !== "undefined" && playerName) || "You";
  const me = { uid: uid(), nick, a: mine?.a ?? null, b: mine?.b ?? null, points: mine?.points ?? null, exact: !!mine?.exact };
  // v1.12.1 · 6: everyone alike — by name, nobody first.
  const rows = [me, ...(Array.isArray(view.mates?.[m.id]) ? view.mates[m.id] : [])].sort((a, b) => String(a.nick).localeCompare(String(b.nick)));
  const line = dCardDayLine(dayNo(view.day, code), view.date);
  dartsShareCard(drawDartsMatchCard({ league: dartsLeague()?.name || code, code, dayLine: line, match: m, rows }), `darts-oracle-${m.id}.png`);
}

/** My Picks' ⇧ Share my day: each match, my pick, the result and my points. */
function dartsShareMyDay() {
  const code = dartsCode();
  const view = currentDayView();
  if (!view?.matches?.length) return;
  const line = dCardDayLine(dayNo(view.day, code), view.date);
  dartsShareCard(drawDartsMyDayCard({ league: dartsLeague()?.name || code, code, dayLine: line, matches: view.matches, myPicks: view.myPicks || {}, nick: (typeof playerName !== "undefined" && playerName) || "" }),
    `darts-oracle-my-day-${view.day}-${code}.png`);
}

// Every darts tap. Registered before app.js's handler (this file loads first),
// and stops the event when it handles it.
document.addEventListener("click", (event) => {
  const t = event.target;
  const sport = t.closest?.("[data-sport]");
  if (sport) {
    const id = sport.dataset.sport;
    event.stopImmediatePropagation();
    if (id === "tennis") {
      // 1.12: tennis is a placeholder. Its screen lives on Home; the remembered sport is untouched.
      if (tennisSoonCard()) { darts.tennisOpen = true; render(); window.scrollTo?.(0, 0); }
      return;
    }
    setSport(id);
    darts.matchOpen = null;
    navigateToView("picks");
    return;
  }
  // The Home tab (or any way back to Home) leaves the tennis screen for the cards.
  if (darts.tennisOpen && t.closest?.('[data-view="home"]')) darts.tennisOpen = false;
  if (t.closest?.("[data-tennis-back]")) { event.stopImmediatePropagation(); darts.tennisOpen = false; render(); return; }
  if (!dartsOwns(normaliseView(currentView))) return;
  const on = (sel) => t.closest?.(sel);
  const stop = () => event.stopImmediatePropagation();
  let el;
  // Synchronous to the tap: shares first (iOS refuses a share after an await).
  if ((el = on("[data-darts-invite]"))) {
    stop();
    if (inviteCopiedAt && Date.now() - inviteCopiedAt < 800) return;
    const code = el.dataset.dartsInvite;
    shareNow({ title: "Darts Oracle", text: `Join my Darts Oracle league for the Worlds. Code ${code}`, url: dartsInviteLink(code) });
    return;
  }
  if (on("[data-darts-share-table]")) { stop(); dartsShareTable(); return; }
  if ((el = on("[data-darts-whos]"))) { stop(); darts.whosIn = el.dataset.dartsWhos; render({ scrollTop: true }); return; }
  if (on("[data-darts-whos-back]")) { stop(); darts.whosIn = null; render({ scrollTop: true }); return; }
  if ((el = on("[data-darts-whos-all]"))) {
    stop();
    const code = dartsCode(), day = Number(el.dataset.dartsWhosAll);
    darts.whosList = day; darts.whosIn = null;
    render({ scrollTop: true });
    dartsLoadDay(code, day).then(() => render(), () => {});
    return;
  }
  if (on("[data-darts-whos-list-close]")) { stop(); darts.whosList = null; darts.whosIn = null; render({ scrollTop: true }); return; }
  if (on("[data-darts-reveal]")) { stop(); document.querySelector(".dk-reveal")?.scrollIntoView?.({ behavior: "smooth", block: "start" }); return; }
  if (on("[data-darts-nudge]")) {
    stop();
    const model = darts.whosIn && dartsWhosInModel(darts.whosIn);
    if (model) shareNow({ title: "Darts Oracle", text: model.message, url: model.link });
    return;
  }
  if ((el = on("[data-darts-share-match]"))) { stop(); dartsShareMatch(el.dataset.dartsShareMatch); return; }
  if (on("[data-darts-share-day]")) { stop(); dartsShareMyDay(); return; }
  if ((el = on("[data-darts-match]"))) { stop(); darts.matchOpen = el.dataset.dartsMatch; if (normaliseView(currentView) !== "picks") { navigateToView("picks"); darts.matchOpen = el.dataset.dartsMatch; } render({ scrollTop: true }); return; }
  if (on("[data-darts-back]")) { stop(); darts.matchOpen = null; darts.draft = null; darts.listScroll = 0; render({ scrollTop: true }); return; }
  if ((el = on("[data-darts-select]"))) { stop(); darts.draft = { matchId: el.dataset.dartsSelect, a: Number(el.dataset.a), b: Number(el.dataset.b) }; render(); return; }
  if ((el = on("[data-dk-step]"))) {
    stop();
    const [matchId, side, delta] = el.dataset.dkStep.split(",");
    const m = (currentDayView()?.matches || []).find((x) => x.id === matchId);
    if (!m || m.locked || m.void || darts.busyMatch) return;
    const from = darts.draft?.matchId === matchId ? darts.draft : currentDayView()?.myPicks?.[matchId];
    darts.draft = { matchId, ...stepApply(from, side, Number(delta), dartsTarget(m)) };
    render();
    return;
  }
  if ((el = on("[data-darts-lock]"))) { stop(); dartsLockIn(el.dataset.dartsLock); return; }
  if ((el = on("[data-darts-day]"))) {
    stop();
    darts.selDay = Number(el.dataset.dartsDay);
    darts.matchOpen = null;
    render();
    Promise.all([dartsLoadDay(dartsCode(), darts.selDay), dartsLoadTables(dartsCode())]).then(() => render(), () => render());
    return;
  }
  if ((el = on("[data-darts-lday]"))) {
    stop();
    const code = dartsCode(), to = Number(el.dataset.dartsLday), cur = currentDayOf(code);
    darts.leagueDay = to === cur ? null : to;
    render();
    const need = [];
    if (!darts.table[`${code}:${to}`]) need.push(api(`/darts/league/${code}/table?uid=${encodeURIComponent(uid())}&day=${to}`).then((t) => { darts.table[`${code}:${to}`] = t; }));
    if (!darts.day[`${code}:${to}`]) need.push(dartsLoadDay(code, to));
    if (need.length) Promise.all(need).then(() => render(), () => render());
    return;
  }
  if ((el = on("[data-darts-step]"))) { stop(); dartsLeagueStep(Number(el.dataset.dartsStep)); return; }
  if ((el = on("[data-darts-tab]"))) { stop(); darts.tableTab = el.dataset.dartsTab; render(); if (darts.tableTab === "podiums") loadPodiums(); return; }
  if ((el = on("[data-darts-podium]"))) { stop(); loadPodiums(); return; }
  if ((el = on("[data-darts-picker]"))) { stop(); openDartsPicker(Number(el.dataset.dartsPicker)); return; }
  if (on("[data-darts-picker-close]")) { stop(); darts.picker = null; render(); return; }
  if ((el = on("[data-darts-tick]"))) {
    stop();
    const s = darts.picker.selection;
    const id = el.dataset.dartsTick;
    if (s.has(id)) s.delete(id); else s.add(id);
    render();
    return;
  }
  if (on("[data-darts-picker-reset]")) { stop(); darts.picker.selection = new Set(darts.picker.preTicked || []); render(); return; }
  if (on("[data-darts-set]")) { stop(); darts.picker.confirm = true; render(); return; }
  if (on("[data-darts-confirm-back]")) { stop(); darts.picker.confirm = false; render(); return; }
  if (on("[data-darts-publish]")) { stop(); dartsPublish(); return; }
  if ((el = on("[data-darts-mates]"))) { stop(); openDartsMatesPicks(Number(el.dataset.dartsMates)); return; }
  if (on("[data-darts-mates-close]")) { stop(); darts.matesDay = null; render({ scrollTop: true }); return; }
  if ((el = on("[data-darts-live]"))) { stop(); darts.selDay = Number(el.dataset.dartsLive); darts.matchOpen = null; navigateToView("picks"); return; }
  if ((el = on("[data-darts-sheet]"))) { stop(); darts.sheet = el.dataset.dartsSheet; darts.sheetError = ""; render(); return; }
  if (on("[data-darts-sheet-close]")) { stop(); darts.sheet = null; render(); return; }
  if ((el = on("[data-darts-choose]"))) { stop(); setDartsLeague(el.dataset.dartsChoose); darts.sheet = null; render(); dartsRefresh({ quiet: true }); return; }
  if ((el = on("[data-darts-add]"))) { stop(); darts.addCode = el.dataset.dartsAdd; darts.sheet = "add"; darts.sheetError = ""; render(); return; }
  if (on("[data-darts-retry]")) { stop(); dartsRefresh(); return; }
});

async function loadPodiums() {
  const code = dartsCode();
  const summary = darts.summary[code];
  const want = (summary?.days || []).filter((d) => d.settled && !darts.table[`${code}:${d.day}`]).map((d) => d.day).slice(-6);
  await Promise.all(want.map(async (d) => { try { darts.table[`${code}:${d}`] = await api(`/darts/league/${code}/table?uid=${encodeURIComponent(uid())}&day=${d}`); } catch { /* later */ } }));
  render();
}

/** A ?darts=CODE link: darts, and the join sheet for that code (unless already in it). */
function dartsLinkFromUrl(url) {
  // ?darts=CODE anywhere (the alias), or ?join=CODE on the darts page (/darts/) — a
  // football ?join= stays football's.
  try {
    const u = new URL(url, location.href);
    const darts = u.searchParams.get("darts");
    if (darts) return darts.toUpperCase();
    return /\/darts\/?$/.test(u.pathname) ? (u.searchParams.get("join") || "").toUpperCase() : "";
  } catch { return ""; }
}
async function followDartsLink(code) {
  if (!code) return false;
  setSport("darts");
  launchRouted = true;
  currentView = "picks";
  await dartsRefresh({ quiet: true });
  if ((darts.me?.leagues || []).some((l) => l.code === code)) setDartsLeague(code);
  else { darts.joinCode = code; darts.sheet = "join"; }
  render();
  return true;
}

/**
 * A session is on: the day's first lock has passed and not every one of its
 * results is final yet (live, provisional or still to play).
 */
function dartsSessionLive(view = currentDayView()) {
  if (!view?.matches?.length) return false;
  if (!(view.sessions || []).some((s) => s.locked)) return false;
  return view.matches.some((m) => m.status === "live" || m.provisional || (m.status === "scheduled" && m.locked));
}

// Countdowns and lock states move with the clock: re-render a darts screen every
// minute; refetch every minute while a session is live (results settle fast), else
// every two.
setInterval(() => {
  if (!dartsOwns(normaliseView(typeof currentView !== "undefined" ? currentView : ""))) return;
  if (normaliseView(currentView) === "home") return;
  if (typeof document !== "undefined" && document.hidden) return;
  const every = dartsSessionLive() ? 55_000 : 120_000;
  if (Date.now() - darts.loadedAt > every) dartsRefresh({ quiet: true });
  else render();
}, 60_000);

// Back in the foreground (or the app resumed): fetch the darts day again at once.
if (typeof document !== "undefined" && document.addEventListener) {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (!dartsOwns(normaliseView(typeof currentView !== "undefined" ? currentView : "")) || normaliseView(currentView) === "home") return;
    dartsRefresh({ quiet: true });
  });
}

// --- v1.12 (24c): Darts Oracle picture cards -------------------------------
//
// Football's card frame (1080×1920 portrait; the 4:5 result card for a match),
// football's helpers (cardCanvas, drawFitted, drawCardBadge, cardPng,
// shareCardFile) and football's layouts — in the darts skin: black and red,
// "DARTS ORACLE", "Day N · Sat 12 Dec", scores in sets, +5 / +2 / 0. Football's
// own cards and their palette are never touched.

const DCARD = {
  bg: "#0E0F12", brand: "#16181D", red: "#E2231A", redDeep: "#A3140F", ink: "#FFFFFF", muted: "#B9B3A8",
  row: "#191B20", rowAlt: "#1F2228", line: "rgba(255, 255, 255, .10)", rise: "#14E77C", fall: "#FF6B6B",
  gold: "#FFC94A", goldWash: "rgba(255, 201, 74, .13)", you: "#FF8A84",
};
const DCARD_W = 1080, DCARD_PAD = 64, DCARD_HEAD_H = 200, DCARD_FOOT_H = 200, DCARD_H = 1920, DCARD_H_45 = 1350;
const dFont = (w, s) => `${w} ${s}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

/** "Day 3 · Sat 12 Dec". */
function dCardDayLine(dayNumber, date) {
  return `Day ${dayNumber}${date ? ` · ${ukDayLabel(date)}` : ""}`;
}

function dCardHeader(ctx, league, line) {
  ctx.fillStyle = DCARD.brand;
  ctx.fillRect(0, 0, DCARD_W, DCARD_HEAD_H - 8);
  ctx.fillStyle = DCARD.red;
  ctx.fillRect(0, DCARD_HEAD_H - 8, DCARD_W, 8);
  ctx.fillStyle = DCARD.red;
  ctx.font = dFont(900, 30);
  ctx.fillText("🎯 DARTS ORACLE", DCARD_PAD, 62);
  drawFitted(ctx, league, DCARD_PAD, 128, DCARD_W - DCARD_PAD * 2, { max: 60, min: 34, colour: DCARD.ink });
  ctx.fillStyle = DCARD.muted;
  ctx.font = dFont(800, 28);
  ctx.fillText(String(line).toUpperCase(), DCARD_PAD, 172);
}

/** "DARTS ORACLE · Think you can call it?", then "Join league CODE · darts link". */
function dCardFooter(ctx, y, code) {
  ctx.fillStyle = DCARD.line;
  ctx.fillRect(DCARD_PAD, y, DCARD_W - DCARD_PAD * 2, 2);
  ctx.fillStyle = DCARD.red;
  ctx.font = dFont(900, 36);
  ctx.fillText("DARTS ORACLE", DCARD_PAD, y + 62);
  const brand = ctx.measureText("DARTS ORACLE").width;
  ctx.fillStyle = DCARD.ink;
  ctx.fillText(" · Think you can call it?", DCARD_PAD + brand, y + 62);
  drawFitted(ctx, `Join league ${code} · ${dartsInviteLink(code)}`, DCARD_PAD, y + 112, DCARD_W - DCARD_PAD * 2,
    { weight: 800, max: 26, min: 18, colour: DCARD.muted });
}

/** A table card: the Day table or the Tournament table, every member, rank order. */
function drawDartsTableCard({ league, code, title, rows, key, showMove }) {
  // Football's table: rows fill the room (up to a roomy 140px), the table centred in what's left.
  // v1.12.1 · 7: a short table makes a shorter card (down to square) rather than an empty band.
  const headH = 56;
  const ROW = 140;
  const n = Math.max(1, rows.length);
  const fullRow = Math.max(32, Math.min(ROW, Math.floor((DCARD_H - DCARD_FOOT_H - 28 - (DCARD_HEAD_H + 40) - headH) / n)));
  const H = fullRow < ROW ? DCARD_H : Math.max(1080, Math.min(DCARD_H, DCARD_HEAD_H + 40 + headH + n * ROW + 28 + DCARD_FOOT_H));
  const { canvas, ctx } = cardCanvas(H, { background: DCARD.bg, height: H });
  dCardHeader(ctx, league, title);
  const room = H - DCARD_FOOT_H - 28 - (DCARD_HEAD_H + 40);
  const rowH = Math.max(32, Math.min(ROW, Math.floor((room - headH) / n)));
  const top = DCARD_HEAD_H + 40 + Math.max(0, Math.round((room - headH - rowH * rows.length) / 2));
  const type = Math.min(48, Math.max(18, Math.round(rowH * 0.42)));
  ctx.fillStyle = DCARD.muted;
  ctx.font = dFont(900, 24);
  ctx.fillText("#", DCARD_PAD + 8, top + 36);
  ctx.fillText("PLAYER", DCARD_PAD + 110, top + 36);
  // 1.12.1: football's columns — no MOVE heading; ▲▼ centred 200px left of the points' right edge.
  const R = DCARD_W - DCARD_PAD - 24;
  ctx.textAlign = "right";
  ctx.fillText("PTS", R, top + 36);
  ctx.textAlign = "left";
  rows.forEach((r, i) => {
    const y = top + headH + i * rowH;
    const leader = i === 0 && r[key] > 0;
    // v1.12.1 · 6: every name the same on a shared card; the leader keeps the gold row.
    ctx.fillStyle = leader ? DCARD.goldWash : i % 2 ? DCARD.rowAlt : DCARD.row;
    ctx.fillRect(DCARD_PAD, y, DCARD_W - DCARD_PAD * 2, rowH - 4);
    const base = y + rowH / 2 + type * 0.35;
    ctx.fillStyle = leader ? DCARD.gold : DCARD.ink;
    ctx.font = dFont(900, type);
    ctx.fillText(String(r.placeLabel ?? i + 1), DCARD_PAD + 8, base);
    drawFitted(ctx, r.nick, DCARD_PAD + 110, base, R - 200 - 50 - DCARD_PAD - 110,
      { max: type, min: 18, colour: DCARD.ink });
    ctx.textAlign = "right";
    if (showMove) {
      const mv = r.move === "up" ? [`▲${r.moveBy}`, DCARD.rise] : r.move === "down" ? [`▼${-r.moveBy}`, DCARD.fall] : ["–", DCARD.muted];
      ctx.fillStyle = mv[1];
      ctx.font = dFont(900, Math.round(type * 0.85));
      ctx.textAlign = "center";
      ctx.fillText(mv[0], R - 200, base);
      ctx.textAlign = "right";
    }
    ctx.fillStyle = leader ? DCARD.gold : DCARD.ink;
    ctx.font = dFont(900, type);
    ctx.fillText(String(r[key]), R, base);
    ctx.textAlign = "left";
  });
  dCardFooter(ctx, H - DCARD_FOOT_H, code);
  return canvas;
}

/** A day's podium: 🥇 🥈 🥉 on three steps (2nd · 1st · 3rd), as football's. */
function drawDartsPodiumCard({ league, code, title, podium }) {
  const { canvas, ctx } = cardCanvas(DCARD_H, { background: DCARD.bg });
  const [dayPart, ...rest] = String(title).split(" · ");
  dCardHeader(ctx, league, `${dayPart} podium${rest.length ? ` · ${rest.join(" · ")}` : ""}`);
  const floor = DCARD_H - DCARD_FOOT_H - 60;
  const places = [2, 1, 3];
  const colW = (DCARD_W - DCARD_PAD * 2 - 56) / 3;
  const heights = { 1: 700, 2: 520, 3: 380 };
  const medal = { 1: "🥇", 2: "🥈", 3: "🥉" };
  const step = { 1: "#E2231A", 2: "#3A3D45", 3: "#2C2F36" };
  places.forEach((place, i) => {
    const people = (podium || []).filter((r) => r.place === place);
    const x = DCARD_PAD + i * (colW + 28);
    const centre = x + colW / 2;
    const h = heights[place];
    roundedRect(ctx, x, floor - h, colW, h, 22);
    ctx.fillStyle = step[place];
    ctx.fill();
    ctx.textAlign = "center";
    ctx.fillStyle = DCARD.ink;
    ctx.font = dFont(900, 76);
    ctx.fillText(["", "1st", "2nd", "3rd"][place], centre, floor - h + 96);
    if (!people.length) { ctx.textAlign = "left"; return; }
    let y = floor - h - 30;
    ctx.fillStyle = DCARD.muted;
    ctx.font = dFont(800, 38);
    ctx.fillText(`${people[0].points} pts`, centre, y);
    y -= 58;
    const names = people.length > 2 ? [`${people[0].nick} +${people.length - 1}`] : people.map((p) => p.nick);
    for (const n of [...names].reverse()) { drawFitted(ctx, n, centre, y, colW - 8, { max: 48, min: 28, colour: DCARD.ink, align: "center" }); y -= 58; }
    ctx.textAlign = "center";
    ctx.font = dFont(400, 96);
    ctx.fillText(medal[place], centre, y - 10);
    ctx.textAlign = "left";
  });
  dCardFooter(ctx, DCARD_H - DCARD_FOOT_H, code);
  return canvas;
}

/** A match: the players and the result in sets, then everyone's pick and points (4:5, as football's result card). */
function drawDartsMatchCard({ league, code, dayLine, match, rows }) {
  // v1.12.1 · 7: rows to 130px; a short list makes a shorter card (down to square), never an empty band.
  const ROW = 130;
  const n = Math.max(1, rows.length);
  const listTop = DCARD_HEAD_H + 90 + 110;
  const fullRow = Math.max(40, Math.min(ROW, Math.floor((DCARD_H_45 - 150 - 20 - listTop) / n)));
  const H = fullRow < ROW ? DCARD_H_45 : Math.max(1080, Math.min(DCARD_H_45, listTop + n * ROW + 20 + 150));
  const { canvas, ctx } = cardCanvas(H, { background: DCARD.bg, height: H });
  dCardHeader(ctx, league, `${dayLine} · ${ROUND_NAMES[match.round] || ""}`);
  const done = match.status === "final";
  const midY = DCARD_HEAD_H + 90;
  ctx.textAlign = "center";
  drawFitted(ctx, playerTextD(match.p1), DCARD_W * 0.27, midY, 380, { max: 40, min: 24, colour: DCARD.ink, align: "center" });
  drawFitted(ctx, playerTextD(match.p2), DCARD_W * 0.73, midY, 380, { max: 40, min: 24, colour: DCARD.ink, align: "center" });
  ctx.fillStyle = DCARD.red;
  ctx.font = dFont(900, 72);
  ctx.textAlign = "center";
  ctx.fillText(done ? `${match.s1}–${match.s2}` : "v", DCARD_W / 2, midY + 10);
  ctx.fillStyle = DCARD.muted;
  ctx.font = dFont(800, 26);
  ctx.fillText(done ? `${match.provisional ? "Result (provisional)" : "Final"} · in sets` : `First to ${match.needSets} sets`, DCARD_W / 2, midY + 60);
  ctx.textAlign = "left";
  const bottom = H - 150 - 20;
  const rowH = Math.max(40, Math.min(ROW, Math.floor((bottom - (midY + 110)) / n)));
  // Whatever a short list leaves is split above and below it.
  const top = midY + 110 + Math.max(0, Math.floor((bottom - (midY + 110) - rowH * n) / 2));
  const type = Math.min(44, Math.max(20, Math.round(rowH * 0.36)));
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    ctx.fillStyle = i % 2 ? DCARD.rowAlt : DCARD.row;
    ctx.fillRect(DCARD_PAD, y, DCARD_W - DCARD_PAD * 2, rowH - 6);
    const base = y + rowH / 2 + type * 0.35;
    drawFitted(ctx, r.nick, DCARD_PAD + 24, base, 420, { max: type, min: 18, colour: DCARD.ink });
    ctx.fillStyle = DCARD.ink;
    ctx.font = dFont(900, type);
    ctx.fillText(r.a == null ? "No pick" : `${r.a}–${r.b}`, DCARD_PAD + 520, base);
    if (r.points != null && done) drawCardBadge(ctx, DCARD_W - DCARD_PAD - 190, y + (rowH - 6) / 2 - Math.round(type * 0.8), 170, Math.round(type * 1.6), r.points, !!r.exact);
  });
  dCardFooterSlim(ctx, H - 150, code);
  return canvas;
}
function dCardFooterSlim(ctx, y, code) {
  ctx.fillStyle = DCARD.line;
  ctx.fillRect(DCARD_PAD, y, DCARD_W - DCARD_PAD * 2, 2);
  ctx.fillStyle = DCARD.red;
  ctx.font = dFont(900, 34);
  ctx.fillText("DARTS ORACLE", DCARD_PAD, y + 60);
  const w = ctx.measureText("DARTS ORACLE").width;
  ctx.fillStyle = DCARD.ink;
  ctx.fillText(" · Think you can call it?", DCARD_PAD + w, y + 60);
  drawFitted(ctx, `Join league ${code} · ${dartsInviteLink(code)}`, DCARD_PAD, y + 106, DCARD_W - DCARD_PAD * 2, { weight: 800, max: 26, min: 18, colour: DCARD.muted });
}

/** My day: each match, the result in sets, my pick and my points; the day's total. */
function drawDartsMyDayCard({ league, code, dayLine, matches, myPicks, nick }) {
  const { canvas, ctx } = cardCanvas(DCARD_H, { background: DCARD.bg });
  dCardHeader(ctx, league, `${dayLine} · ${nick ? `${nick}'s` : "My"} picks`);
  const room = DCARD_H - DCARD_FOOT_H - 120 - (DCARD_HEAD_H + 60);
  const rowH = Math.max(80, Math.min(200, Math.floor(room / Math.max(1, matches.length))));
  const top = DCARD_HEAD_H + 60 + Math.max(0, Math.round((room - rowH * matches.length) / 2));
  let total = 0;
  matches.forEach((m, i) => {
    const y = top + i * rowH;
    const mine = myPicks[m.id];
    ctx.fillStyle = i % 2 ? DCARD.rowAlt : DCARD.row;
    ctx.fillRect(DCARD_PAD, y, DCARD_W - DCARD_PAD * 2, rowH - 10);
    const t = Math.max(22, Math.round(rowH * 0.24));
    drawFitted(ctx, `${m.p1?.name ? playerTextD(m.p1) : "TBC"} v ${m.p2?.name ? playerTextD(m.p2) : "TBC"}`, DCARD_PAD + 24, y + rowH * 0.38, 640, { max: t, min: 18, colour: DCARD.ink });
    const res = m.status === "final" ? `Result ${m.s1}–${m.s2}${m.provisional ? " (provisional)" : ""}` : m.status === "walkover" ? "Walkover · void" : "To play";
    drawFitted(ctx, `${mine ? `Your pick ${mine.a}–${mine.b}` : "No pick"} · ${res}`, DCARD_PAD + 24, y + rowH * 0.72, 640, { weight: 800, max: Math.round(t * 0.85), min: 16, colour: DCARD.muted });
    if (mine && mine.points != null && m.status !== "scheduled") {
      total += mine.points || 0;
      const bh = Math.round(t * 1.6);
      drawCardBadge(ctx, DCARD_W - DCARD_PAD - 190, y + (rowH - 10) / 2 - bh / 2, 166, bh, mine.points, !!mine.exact);
    }
  });
  ctx.fillStyle = DCARD.ink;
  ctx.font = dFont(900, 56);
  ctx.fillText(`${total} pts`, DCARD_PAD, DCARD_H - DCARD_FOOT_H - 40);
  dCardFooter(ctx, DCARD_H - DCARD_FOOT_H, code);
  return canvas;
}

/** The champion: 🏆 and the name(s), with the tournament total. */
function drawDartsChampionCard({ league, code, champions, total }) {
  const { canvas, ctx } = cardCanvas(DCARD_H, { background: [DCARD.brand, "#2A0A08"] });
  dCardHeader(ctx, league, "Champion · the Worlds");
  ctx.textAlign = "center";
  ctx.font = dFont(400, 260);
  ctx.fillText("🏆", DCARD_W / 2, 760);
  let y = 960;
  for (const c of champions) { drawFitted(ctx, c.nick, DCARD_W / 2, y, DCARD_W - DCARD_PAD * 2, { max: 110, min: 48, colour: DCARD.gold, align: "center" }); y += 130; }
  ctx.textAlign = "center";
  ctx.fillStyle = DCARD.ink;
  ctx.font = dFont(900, 56);
  if (total != null) ctx.fillText(`${total} pts`, DCARD_W / 2, y + 20);
  ctx.fillStyle = DCARD.muted;
  ctx.font = dFont(800, 34);
  ctx.fillText("Darts Oracle champion", DCARD_W / 2, y + 90);
  ctx.textAlign = "left";
  dCardFooter(ctx, DCARD_H - DCARD_FOOT_H, code);
  return canvas;
}

/** Share a darts card (and its text), the football way. */
/**
 * 1.12.3 (Adam): every darts card goes as the picture ONLY — no title, text or
 * link beside it (each card carries "Join league CODE · link"). A picture that
 * can't be made is said on screen, never swapped for typed text.
 */
function dartsShareCard(canvas, filename) {
  try {
    if (typeof cardPng === "function" && typeof shareCardFile === "function") { shareCardFile([cardPng(canvas, filename)]); return; }
  } catch { /* said below */ }
  if (typeof cardShareFailed === "function") cardShareFailed();
}
