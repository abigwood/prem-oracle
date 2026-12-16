// v1.12 Simulator API for Darts Oracle: the REAL worker, in-process, over HTTP on
// 127.0.0.1 — never production. Last year's Worlds (2025/26) replayed from the
// trial's page, its clock then frozen at STAGE:
//   admin   Sat 20 Dec 2025 09:30 UK — nights 11–19 settled, round 2 tonight,
//           the admin (the app's player, "Taff") has not set it (cut-off 10:30)
//   set     the same morning, tonight set by Taff
//   live    Sat 20 Dec 2025 19:20 UK — the afternoon settled, the evening in play
//   prov    the evening's first result 2 minutes in (provisional, not yet final)
//   asc     Sat 20 Dec 2025 10:40 UK — after the cut-off, before the 12:30 lock (App Store shots)
//   day1    Day 1, an hour before its first session: no result yet (build 70)
//   aft     Sat 20 Dec 2025 17:30 UK — the afternoon played, the evening still to lock (1.12.3 Mates' picks)
//
//   node scripts/sim/darts_server.mjs [admin|set|live|prov] [port] [stats] [tennis] [flags]
//   DARTS_MOCK="no:round:need,…" (build 77): restyle a match's round and format in day views, for the stepper shots.
//   flags: 1.12.2 · A2 — last year's trimmed page has no participants list, so the
//   sim adds each player's country from last year's live page (and this year's), demo screens only.
// Demo data only: player names are last year's public results; the league and its
// members (Biggers, Kav, Duey …) are made up.
import http from "node:http";
import worker from "../../worker/src/worker.js";
import { readFileSync } from "node:fs";
import { parseCountries, looseKey } from "../../worker/src/darts/parse.js";
import { makeWorld, DAYS, byNo, SEEDS, MIN, HOUR, DRAW_LAG_MS } from "../../worker/test/darts_harness.mjs";
import { nameKey } from "../../worker/src/darts/parse.js";
import { forecast } from "../../worker/src/darts/forecast.js";

const STAGE = process.argv[2] || "admin";
const PORT = Number(process.argv[3] || 8787);
// "stats": add MADE-UP head to head and our forecast (on invented averages) to day views, to see the panels.
const STATS = process.argv.includes("stats");
const FLAGS = process.argv.includes("flags");
const COUNTRIES = FLAGS ? { ...parseCountries(readFileSync(new URL("../../worker/test/fixtures/darts/worlds2027_2026-12-10_rev1390609022.wikitext", import.meta.url), "utf8")), ...parseCountries(readFileSync(new URL("../../worker/test/fixtures/darts/worlds2026_live_rev1390551896.wikitext", import.meta.url), "utf8")) } : {};
const withFlag = (p) => (p?.name && !p.country && COUNTRIES[looseKey(p.name)] ? { ...p, country: COUNTRIES[looseKey(p.name)] } : p);
// DARTS_MATES=n (build 69): n members besides Taff (default 8, up to 19) — the footer test.
const MATES = ["Biggers", "Kav", "Duey", "Hoops", "Sully", "Rich", "Big Jim", "Gaz", "Deano", "Bryn", "Mo", "Gethin", "Spence", "Wardy", "Tommo", "Jacko", "Eddie", "Rhodri", "Lloydy"]
  .slice(0, Math.max(1, Math.min(19, Number(process.env.DARTS_MATES || 8))));
const D20 = DAYS.find((x) => x.date === "2025-12-20");
const PROV_AT = (() => { const eve = Math.max(...D20.sessions); const ev = D20.matches.filter((m) => m.sessionStart === eve).sort((a, b) => a.end - b.end)[0]; return new Date(ev.end + DRAW_LAG_MS + 2 * MIN).toISOString(); })();
const FROZEN = { admin: "2025-12-20T09:30:00Z", set: "2025-12-20T09:40:00Z", live: "2025-12-20T19:20:00Z", prov: PROV_AT, asc: "2025-12-20T10:40:00Z",
  // aft (1.12.3): Sat 20 Dec 2025 17:30 UK — the afternoon locked and played, the evening still to lock at 19:00 (Mates' picks before the lock).
  aft: "2025-12-20T17:30:00Z",
  // day1 (build 70): Day 1, an hour before its first session — no result anywhere yet.
  day1: new Date(DAYS[0].first - HOUR).toISOString() }[STAGE];

const w = makeWorld();
w.env.FIXTURES_URL = undefined;
if (process.argv.includes("tennis")) w.env.TENNIS_HOME = "soon";   // the Home Tennis placeholder card
let code = null;
let ready = null;
let pubCode = null;

const pickFor = (i, m) => {
  const f = byNo.get(m.no);
  const need = m.needSets;
  const s1 = SEEDS.get(nameKey(m.p1?.name)) ?? 999, s2 = SEEDS.get(nameKey(m.p2?.name)) ?? 999;
  const fav1 = s1 <= s2;
  const v = (i * 7 + m.no) % 5;
  if (v === 0 && !f.walkover) return { a: f.s1, b: f.s2 };                      // spot on
  if (v === 1) return fav1 ? { a: need, b: 0 } : { a: 0, b: need };
  if (v === 2) return fav1 ? { a: need, b: need - 1 } : { a: need - 1, b: need };
  if (v === 3) return fav1 ? { a: need - 1, b: need } : { a: need, b: need - 1 };
  return fav1 ? { a: need, b: 1 } : { a: 1, b: need };
};

async function enrol(uid) {
  w.clock = Date.parse("2025-12-09T12:00:00Z");
  const c = await w.post("/darts/league", { uid, nickname: "Taff", name: "Oche Club", event: "worlds", year: 2026 });
  code = c.body.code;
  const members = [[uid, "Taff"], ...MATES.map((n, i) => [`m${i}`, n])];
  for (const [mid, nick] of members.slice(1)) await w.post("/darts/join", { uid: mid, code, nick, nickname: nick });
  const until = Date.parse(FROZEN);
  for (const d of DAYS) {
    if (d.first - 2 * HOUR > until) break;
    await w.tick(d.first - 3 * HOUR);
    const pickAt = d.first - 90 * MIN;
    if (pickAt > until) break;
    await w.tick(d.first - 2 * HOUR + MIN);
    w.clock = pickAt;
    const view = await w.get(`/darts/league/${code}/day/${d.day}?uid=${uid}`);
    for (const [i, [mid]] of members.entries()) {
      if (mid === uid && d.date === "2025-12-20" && !process.env.TAFF_PICKS) continue; // tonight: Taff still to pick (TAFF_PICKS=1: picked, for the 1.12.2 result shots)
      for (const m of view.body.matches || []) {
        if (i === 3 && d.day % 3 === 0) continue;
        if (mid === uid && process.env.TAFF_HALF && m.order > 2) continue;   // TAFF_HALF=1: Taff picks 2 of each day's 4 (the 1.12.2 fit check)
        await w.post("/darts/pick", { uid: mid, code, matchId: m.id, ...pickFor(i, m) });
      }
    }
    for (const s of d.sessions) if (s + MIN <= until) await w.tick(s + MIN);
    for (const m of d.matches) {
      for (const t of [m.end + DRAW_LAG_MS + MIN, m.end + DRAW_LAG_MS + 12 * MIN]) if (t <= until) await w.tick(t);
    }
    const end = Math.max(...d.matches.map((m) => m.end)) + 30 * MIN;
    if (end <= until) await w.tick(end);
  }
  w.clock = until;
  await w.tick(until);
  // For the sheet tests: a football league Taff runs (so "Add darts" offers it)
  // and a darts league a mate runs (a code to join). Made-up names.
  await w.post("/league", { uid, nickname: "Taff", name: "Sunday Five" });
  const pub = await w.post("/darts/league", { uid: "m0", nickname: MATES[0], name: "Pub League", event: "worlds", year: 2026 });
  pubCode = pub.body.code;
  if (STAGE === "set") {
    // Taff unticks two of the day's eight.
    const o = await w.get(`/darts/league/${code}/day/${D20.day}/options?uid=${uid}`);
    await w.post("/darts/league/publish", { uid, code, day: D20.day, matchIds: o.body.preTicked.slice(0, 6) });
  }
  console.log(`enrolled ${uid} as Taff in ${code}, clock ${new Date(w.clock).toISOString()}`);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const body = await new Promise((r) => { let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => r(b)); });
  const uid = url.searchParams.get("uid") || (() => { try { return JSON.parse(body || "{}").uid; } catch { return null; } })();
  if (uid === "simtaff" && !code) { ready ||= enrol(uid); }
  if (ready) await ready;
  if (url.pathname === "/sim/info") {
    if (!ready) ready = enrol("simtaff");
    await ready;
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(JSON.stringify({ code, pubCode }));
    return;
  }
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers[k] = v;
  const response = await w.run(() => worker.fetch(new Request(`https://api.local${url.pathname}${url.search}`, {
    method: req.method, headers, body: ["POST", "PUT"].includes(req.method) ? body : undefined,
  }), w.env));
  const out = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" };
  response.headers.forEach((v, k) => { out[k] = v; });
  let buf = Buffer.from(await response.arrayBuffer());
  if (FLAGS && /^\/darts\/league\/[^/]+\/day\/\d+(\/options)?$/.test(url.pathname) && response.status === 200) {
    const view = JSON.parse(buf.toString());
    for (const m of view.matches || []) { m.p1 = withFlag(m.p1); m.p2 = withFlag(m.p2); }
    buf = Buffer.from(JSON.stringify(view));
    delete out["content-length"];
  }
  // DARTS_MOCK="66:3:4,67:7:7" (build 77): show match no 66 as Round 3, first to 4, and 67 as the Final, first to 7 —
  // the day view only (the screen's steppers), never a save: the engine still holds the real format.
  if (process.env.DARTS_MOCK && /^\/darts\/league\/[^/]+\/day\/\d+$/.test(url.pathname) && response.status === 200) {
    const mock = Object.fromEntries(process.env.DARTS_MOCK.split(",").map((x) => { const [no, round, need] = x.split(":").map(Number); return [no, { round, needSets: need, bestOf: 2 * need - 1 }]; }));
    const view = JSON.parse(buf.toString());
    for (const m of view.matches || []) if (mock[m.no]) Object.assign(m, mock[m.no]);
    buf = Buffer.from(JSON.stringify(view));
    delete out["content-length"];
  }
  if (STATS && /^\/darts\/league\/[^/]+\/day\/\d+$/.test(url.pathname) && response.status === 200) {
    const view = JSON.parse(buf.toString());
    for (const m of view.matches || []) {
      if (!m.p1?.name || !m.p2?.name) continue;
      // The longest names, to check the match screen still fits (public player names).
      if (m.session === (view.matches[0] || {}).session && m.order === (view.matches[0] || {}).order) { m.p1 = { ...m.p1, name: "Jeffrey de Graaf", seed: null }; m.p2 = { ...m.p2, name: "Krzysztof Ratajski", seed: 25 }; }
      const s1 = SEEDS.get(nameKey(m.p1.name)) ?? 40, s2 = SEEDS.get(nameKey(m.p2.name)) ?? 40;
      const h = (m.no * 7) % 9;   // invented records; 0 = first meeting
      m.h2h = h === 0 ? { meetings: 0 } : { meetings: h, p1Wins: s1 <= s2 ? Math.ceil(h * 0.7) : Math.floor(h * 0.3), p2Wins: 0 };
      if (m.h2h.meetings) m.h2h.p2Wins = h - m.h2h.p1Wins;
      m.forecast = { ...forecast({ avg1: 100 - s1 * 0.15, avg2: 100 - s2 * 0.15, h2h: m.h2h, needSets: m.needSets }), basis: "Based on averages this week" };
    }
    buf = Buffer.from(JSON.stringify(view));
    delete out["content-length"];
  }
  res.writeHead(response.status, out);
  res.end(buf);
});
server.listen(PORT, "127.0.0.1", () => console.log(`darts sim API (${STAGE}) on http://127.0.0.1:${PORT}`));
