// The build 41–44 Simulator / measurement scenario: the REAL worker, in-process.
// Used by the HTTP server (scripts/sim/build41_h2_server.mjs) and by the screen
// timing script (scripts/perf/measure_screens.mjs). Never production.
//
// STAGE moves the Matchweek 14 weekend through time (kick-offs relative to now):
//   pre   nothing kicked off; Taff has picked all six
//   s3    windows 1–2 settled (3 games); the 17:30-style game is next
//   s3r   as s3, with that game kicked off 2 minutes ago (its picks revealed)
//   s5    windows 1–4 settled (5 games); the last game is next
//   done  all six settled: the week is complete
//   mid   build 42: a midweek of four, nothing kicked off (cards stop growing at ~100px)
//   ten   build 44: a round of ten, nothing kicked off (the list scrolls)
//   whos  build 45: the first game locks in ~1h 38m; Sports Media Prem has 21 players
//         (8 picked it), Five-a-side Lads has 7 (2 picked it) — Who's in
//   res45 build 45: as s3, with Five-a-side Lads at 7 players — the Results sheet's Share
//   adam46 build 46, Adam's cases: league EEEEEE "Massive Prem" (11 players); LEE 3-0 COV
//         settled; CHE v LIV locks Sat 12:30 (the coming Saturday, UK) with 6 still to pick
// Every Matchweek 14 game carries full data (venue, 9° rain, 36/26/38, form).
// Matchweek 13 is settled a week earlier (season, cabinet); Matchweek 15 is on
// the calendar so the season goes on. Leagues (any uid enrolled becomes "Taff"):
//   AAAAAA Sports Media Prem   15 players, Biggers runs it      → "6 of 6 picked ✓"
//   BBBBBB Family Cup          Taff runs it, 14 not yet set      → "Set matches for Matchweek 14"
//   CCCCCC Five-a-side Lads    Taff runs it, 14 published        → "Matchweek 14 is live ›"
//   DDDDDD Taff's Lot          Taff runs it, never published     → "Set your first matches"
import { planRevealSlots } from "../../worker/src/worker.js";
import { slotName } from "../../worker/src/reveal.js";
import { world, fx } from "../../worker/test/slots_harness.mjs";

export async function buildScenario(STAGE = "pre", { log = console.log } = {}) {
  const HOUR = 3600e3;
  const now = Date.now();
  const iso = (h) => new Date(now + h * HOUR).toISOString();
  const done = (f, result) => ({ ...f, status: "complete", result });
  // Hours from now to the coming Saturday 12:30, UK time (GMT in December).
  const satHours = (t) => {
    const d = new Date(t);
    const sat = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + ((6 - d.getUTCDay() + 7) % 7 || 7), 12, 30));
    return (sat - t) / HOUR;
  };

  // Matchweek 14: 12:30 · 15:00 (two) · 17:30 · Sun 14:00 · Sun 16:30, shifted per stage.
  const KICKS = {
    pre: [30, 32.5, 32.5, 35, 53.5, 56],
    s3: [-7, -4.5, -4.5, 0.5, 19.5, 22],
    s3r: [-7, -4.5, -4.5, -0.04, 19.5, 22],     // as s3, the 17:30-style game kicked off 2 minutes ago (picks revealed)
    s5: [-31, -28.5, -28.5, -26, -2.5, 0.5],
    done: [-33, -30.5, -30.5, -28, -4.5, -2.2],
    mid: [30, 30, 32.5, 32.5],
    ten: [30, 32.5, 32.5, 35, 53.5, 56, 57, 58, 59, 60],
    whos: [1.64, 30, 32.5, 32.5, 35, 53.5],
    res45: [-7, -4.5, -4.5, 0.5, 19.5, 22],
    adam46: [-7, satHours(now), satHours(now) + 2.5, satHours(now) + 5, satHours(now) + 25.5, satHours(now) + 28],
  }[STAGE];
  if (!KICKS) throw new Error(`unknown stage ${STAGE}`);
  const SETTLED = { pre: 0, s3: 3, s3r: 3, s5: 5, done: 6, mid: 0, ten: 0, whos: 0, res45: 3, adam46: 1 }[STAGE];
  const TEAMS = STAGE === "adam46" ? [["Leeds United", "Coventry City"], ["Chelsea", "Liverpool"], ["Arsenal", "Everton"],
    ["Newcastle United", "Aston Villa"], ["Manchester United", "AFC Bournemouth"], ["Tottenham Hotspur", "Brighton & Hove Albion"]] : [["Manchester United", "Brentford"], ["Newcastle United", "Fulham"], ["Arsenal", "Everton"],
    ["Liverpool", "Aston Villa"], ["Chelsea", "AFC Bournemouth"], ["Tottenham Hotspur", "Brighton & Hove Albion"],
    ["Manchester City", "Crystal Palace"], ["Leeds United", "Burnley"], ["Sunderland", "West Ham United"], ["Nottingham Forest", "Wolverhampton Wanderers"]];
  const RESULTS = STAGE === "adam46" ? [[3, 0], [1, 1], [2, 0], [3, 1], [0, 2], [1, 2]] : [[2, 1], [1, 1], [2, 0], [3, 1], [0, 2], [1, 2], [1, 0], [2, 2], [0, 1], [1, 1]];
  const VENUES = ["Old Trafford", "St James' Park", "Emirates Stadium", "Anfield", "Stamford Bridge", "Tottenham Hotspur Stadium", "Etihad Stadium", "Elland Road", "Stadium of Light", "City Ground"];
  const md14 = TEAMS.slice(0, KICKS.length).map(([p1, p2], i) => {
    // Build 44: full data, as on Adam's iPhone (MUN v COV): venue, a WeatherKit
    // forecast (9° rain), and the Oracle forecast (36/26/38). Form rides on the feed.
    const f = fx("PL", 14, i + 1, iso(KICKS[i]), { player1: p1, player2: p2, venue: VENUES[i],
      weather: { icon: "🌧", temp: 9, desc: "Rain", at: new Date(now).toISOString() }, probabilities: [36, 26, 38] });
    return i < SETTLED ? done(f, RESULTS[i]) : f;
  });
  const md13 = [["West Ham United", "Wolverhampton Wanderers"], ["Crystal Palace", "Leeds United"], ["Everton", "Burnley"],
    ["Brighton & Hove Albion", "Sunderland"], ["Aston Villa", "Nottingham Forest"], ["Fulham", "Manchester City"]]
    .map(([p1, p2], i) => done(fx("PL", 13, i + 1, iso(-170 + i * 2), { player1: p1, player2: p2 }), [[1, 0], [2, 2], [0, 1], [3, 0], [1, 1], [0, 2]][i]));
  const md15 = [fx("PL", 15, 1, iso(160), { player1: "Leeds United", player2: "Burnley" })];

  const MATES = ["Biggers", "Kav", "Duey", "Eddie McKie", "Hoops", "Sully", "Rich", "Benaud", "Big Jim", "Mo", "Gaz", "Spence", "Deano", "Wardy",
    ...(STAGE === "whos" ? ["Lloydy", "Bryn", "Gethin", "Rhodri", "Tommo", "Jacko"] : [])];
  const smp = MATES.map((nick, i) => ({ uid: `m${i + 1}`, nick, since: i + 1 }));
  const family = ["Dad", "Sis", "Mum", "Gran", "Uncle Pete"].map((nick, i) => ({ uid: `f${i + 1}`, nick, since: i + 1 }));
  const lads = ["Robbo", "Kieran", "Gav", "Dobbo", "Smudge", "Macca", "Jonno"].slice(0, ["whos", "res45"].includes(STAGE) ? 6 : 7).map((nick, i) => ({ uid: `l${i + 1}`, nick, since: i + 1 }));
  const massive = ["Gaz", "Deano", "Lloydy", "Bryn", "Eddie", "Tommo", "Rhodri", "Jacko", "Spence", "Wardy"].map((nick, i) => ({ uid: `x${i + 2}`, nick, since: i + 1 }));
  const s = world({
    fixtures: [...md13, ...md14, ...md15], cutoff: null, client: "1.10",
    leagues: [
      { code: "AAAAAA", competitions: ["PL"], members: smp, rule: { method: "manual", competitionScope: "PL", count: 6 } },
      { code: "BBBBBB", competitions: ["PL"], members: family, rule: { method: "manual", competitionScope: "PL", count: 6 } },
      { code: "CCCCCC", competitions: ["PL"], members: lads, rule: { method: "manual", competitionScope: "PL", count: 6 } },
      { code: "DDDDDD", competitions: ["PL"], members: [{ uid: "x1", nick: "placeholder", since: 1 }], rule: { method: "manual", competitionScope: "PL", count: 6 } },
      ...(STAGE === "adam46" ? [{ code: "EEEEEE", competitions: ["PL"], members: massive, rule: { method: "manual", competitionScope: "PL", count: 6 } }] : []),
    ],
  });
  // Team form (W/D/L, oldest first) rides on the competition feed as "teams", as in production.
  const FORM = ["WWDLWD", "LDWWDL", "WLWDWW", "DDLWLW", "WWWDLD", "LWDLWW"];
  const teams = Object.fromEntries([...TEAMS.flat(), "West Ham United", "Wolverhampton Wanderers", "Crystal Palace", "Leeds United", "Burnley", "Sunderland", "Nottingham Forest", "Manchester City"]
    .map((team, i) => [team, { form: FORM[i % FORM.length] }]));
  s.call = async (fn) => {
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const response = await s.fetcher(url, init);
      if (!String(url).startsWith("https://feed.test/")) return response;
      return new Response(JSON.stringify({ ...(await response.json()), teams }), { status: response.status });
    };
    try { return await fn(); } finally { globalThis.fetch = original; }
  };
  await s.refresh();
  const NAMES = { AAAAAA: "Sports Media Prem", BBBBBB: "Family Cup", CCCCCC: "Five-a-side Lads", DDDDDD: "Taff's Lot" };
  if (STAGE === "adam46") NAMES.EEEEEE = "Massive Prem";
  const setLeague = (code, change) => s.kv.store.set(`league:${code}`, JSON.stringify({ ...JSON.parse(s.kv.store.get(`league:${code}`)), ...change }));
  for (const [code, name] of Object.entries(NAMES)) setLeague(code, { name });
  s.kv.store.delete("member:DDDDDD:x1");
  const publish = async (code, period, list, setBy) => {
    s.kv.store.set(`custom_slate:${code}:${period}`, JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: period,
      fixtureIds: list.map((f) => f.id), setBy, lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: list.map((f) => f.id), mode: "custom" }] }));
    for (const f of list) await s.kv.put(`slatefx:${f.id}:${code}`, JSON.stringify({ period }), { metadata: { period } });
  };
  await publish("AAAAAA", "13", md13, "m1");
  await publish("AAAAAA", "14", md14, "m1");
  await publish("BBBBBB", "13", md13, "f1");
  await publish("CCCCCC", "13", md13, "l1");
  await publish("CCCCCC", "14", md14, "l1");
  if (STAGE === "adam46") await publish("EEEEEE", "14", md14, "x2");

  // Everyone's picks, deterministic and varied; two mates miss a game now and then.
  const picks = new Map();
  const put = (f, uid, p) => { const all = picks.get(f.id) || {}; all[uid] = { p1: p[0], p2: p[1], ts: Math.min(now, Date.parse(f.startAt)) - 2 * HOUR }; picks.set(f.id, all); };
  for (const [list, results] of [[md13, md13.map((f) => f.result)], [md14, RESULTS]]) {
    list.forEach((f, k) => {
      [...smp, ...family, ...lads, ...(STAGE === "adam46" ? massive : [])].forEach((m, i) => {
        if ((i + k) % 9 === 4) return;
        const [a, b] = results[k];
        const v = (i * 7 + k * 3) % 6;
        put(f, m.uid, v === 0 ? [a, b] : v === 1 ? [a + 1, b + 1] : v === 2 ? [b, a] : v === 3 ? [a, b + 1] : v === 4 ? [1, 1] : [a + 1, b]);
      });
    });
  }
  // Build 45 · whos: the first game is still to lock — only some have picked it.
  // Build 46 · adam46: CHE v LIV — 4 of Massive Prem's 10 have picked (Taff makes 5 of 11).
  if (STAGE === "adam46") {
    const che = md14[1];
    picks.set(che.id, {});
    for (const m of massive.slice(6)) put(che, m.uid, [2, 1]);
  }
  if (STAGE === "whos") {
    const first = md14[0];
    picks.set(first.id, {});
    for (const m of [...smp.slice(0, 7), lads[0]]) put(first, m.uid, [1, 0]);
  }
  const flush = () => { for (const [id, all] of picks) s.kv.store.set(`picks:${id}`, JSON.stringify(all)); };
  flush();
  await s.loop(now);

  async function enrol(uid) {
    if (!uid || s.kv.store.has(`user:${uid}`)) return;
    s.kv.store.set(`user:${uid}`, JSON.stringify({ uid, nickname: "Taff", leagues: Object.keys(NAMES), recovery: "sim-sim-sim" }));
    for (const code of Object.keys(NAMES)) s.kv.store.set(`member:${code}:${uid}`, JSON.stringify({ nick: "Taff", since: 0 }));
    for (const code of ["BBBBBB", "CCCCCC", "DDDDDD"]) setLeague(code, { owner: uid });
    // Taff's own: all six of Matchweek 14 (2 exact, 2 right result…), and Matchweek 13.
    [[2, 1], [2, 1], [1, 0], [3, 1], [1, 2], [1, 1]].forEach((p, k) => md14[k] && put(md14[k], uid, p));
    [[1, 0], [1, 1], [0, 2], [2, 0], [1, 1], [1, 3]].forEach((p, k) => put(md13[k], uid, p));
    flush();
    await s.loop(Date.now());
    // Seal the reveal for every kick-off already past (picks shown only after lock).
    for (const kick of [...new Set(md14.map((f) => Date.parse(f.startAt)))].filter((t) => t <= Date.now())) {
      await s.call(() => planRevealSlots(s.env, kick - 20 * 60e3));
      await s.call(() => s.ns.instance(slotName(kick)).alarm());
    }
    log(`enrolled ${uid}`);
  }
  return { s, enrol, NAMES, md13, md14 };
}
