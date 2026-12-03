// Build 41 · H1 Simulator scenario: the REAL worker, in-process, over HTTP on
// 127.0.0.1 — never production.
//
//   node scripts/sim/build41_server.mjs [port]      (default 8787)
//
// One mixed league (PL + Championship), AAAAAA "Sports Media Prem", 14 players,
// with round slots ON in this local world only (ROUND_SLOTS_FROM is set here,
// for the harness; production stays unset):
//   Midweek round (this Tue–Thu): Sunderland v Coventry City kicked off 3 hours
//     ago and finished 2-0 (13 of 14 picked); three games tomorrow evening.
//   Weekend round (Sat–Sun): six games, the first with a venue and a WeatherKit
//     forecast; the device has picked two of them.
// Any uid the app first asks /me about becomes "Taff", a member of AAAAAA, with
// those picks (a reinstalled Simulator app keeps whatever uid it had).
import http from "node:http";
import worker from "../../worker/src/worker.js";
import { world, fx } from "../../worker/test/slots_harness.mjs";
import { slotIdForKickoff } from "../../worker/src/rounds.js";

const PORT = Number(process.argv[2] || 8787);
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const now = Date.now();
const ukDate = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(ms));
const ukWeekday = (ms) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short" }).format(new Date(ms));
// This week's Tuesday (the midweek slot's first day) and the coming Saturday.
let tue = now;
while (ukWeekday(tue) !== "Tue") tue -= DAY;
let sat = now;
while (ukWeekday(sat) !== "Sat") sat += DAY;
const day = (ms, hhmm) => `${ukDate(ms)}T${hhmm}:00Z`;
const thu = tue + 2 * DAY;
const sun = sat + DAY;
const game = (comp, md, n, iso, player1, player2, extra = {}) => fx(comp, md, n, iso, { player1, player2, ...extra });

const played = { ...game("PL", 13, 1, new Date(now - 3 * HOUR).toISOString(), "Sunderland", "Coventry City", { venue: "Stadium of Light" }), status: "complete", result: [2, 0] };
const midweek = [
  played,
  game("PL", 13, 2, day(thu, "19:30"), "Arsenal", "Everton", { venue: "Emirates Stadium", probabilities: [62, 22, 16] }),
  game("PL", 13, 3, day(thu, "19:45"), "Chelsea", "AFC Bournemouth", { venue: "Stamford Bridge" }),
  game("PL", 13, 4, day(thu, "20:00"), "Wolverhampton Wanderers", "Nottingham Forest", { venue: "Molineux" }),
];
const weekend = [
  game("PL", 14, 1, day(sat, "12:30"), "Manchester United", "Brentford", { venue: "Old Trafford", probabilities: [48, 26, 26], weather: { icon: "🌥", temp: 9, desc: "Cloudy" } }),
  game("PL", 14, 2, day(sat, "15:00"), "Newcastle United", "Fulham", { venue: "St James' Park" }),
  game("ELC", 19, 1, day(sat, "15:00"), "Derby County", "Watford", { venue: "Pride Park" }),
  game("PL", 14, 3, day(sat, "17:30"), "Liverpool", "Aston Villa", { venue: "Anfield" }),
  game("ELC", 19, 2, day(sun, "14:00"), "Swansea City", "Norwich City", { venue: "Swansea.com Stadium" }),
  game("PL", 14, 4, day(sun, "16:30"), "Tottenham Hotspur", "Brighton & Hove Albion", { venue: "Tottenham Hotspur Stadium" }),
];
for (const f of midweek) if (!/-mw$/.test(slotIdForKickoff(Date.parse(f.startAt)))) throw new Error(`${f.id} is not midweek`);
for (const f of weekend) if (!/-we$/.test(slotIdForKickoff(Date.parse(f.startAt)))) throw new Error(`${f.id} is not weekend`);

const NICKS = ["Biggers", "Kav", "Eddie McKie", "Big Jim", "Duey", "Hoops", "Sully", "Rich", "Benaud", "Mo", "Gaz", "Spence", "Wardy"];
const mates = NICKS.map((nick, i) => ({ uid: `m${i + 1}`, nick, since: i + 1 }));
const s = world({
  fixtures: [...midweek, ...weekend], cutoff: `${ukDate(tue)}T00:00:00Z`, client: "1.10",
  leagues: [{ code: "AAAAAA", competitions: ["PL", "ELC"], members: mates }],
});
await s.refresh();
const league = JSON.parse(s.kv.store.get("league:AAAAAA"));
s.kv.store.set("league:AAAAAA", JSON.stringify({ ...league, name: "Sports Media Prem", owner: "m1" }));
for (const list of [midweek, weekend]) {
  const period = slotIdForKickoff(Date.parse(list[1].startAt));
  const r = await s.post("/league/slate", { uid: "m1", code: "AAAAAA", period, mode: "custom", fixtureIds: list.map((f) => f.id) });
  if (r.status !== 200) throw new Error(`slate ${period}: ${JSON.stringify(r.body)}`);
}
const pick = (f, p1, p2) => ({ p1, p2, ts: Math.min(now, Date.parse(f.startAt)) - HOUR });
// The played game: every mate but Hoops picked (the device's own pick is added on enrolment).
const PLAYED = [[2, 0], [3, 1], [1, 0], [1, 1], [2, 1], null, [0, 1], [2, 0], [1, 2], [2, 2], [3, 0], [1, 0], [0, 0]];
s.kv.store.set(`picks:${played.id}`, JSON.stringify(Object.fromEntries(mates.map((m, i) => [m.uid, PLAYED[i] && pick(played, ...PLAYED[i])]).filter(([, p]) => p))));
// Upcoming games: some mates are in (who, never what — the app shows only who).
weekend.forEach((f, k) => s.kv.store.set(`picks:${f.id}`, JSON.stringify(Object.fromEntries(mates.slice(0, 9 - k).map((m) => [m.uid, pick(f, 1, 1)])))));
midweek.slice(1).forEach((f, k) => s.kv.store.set(`picks:${f.id}`, JSON.stringify(Object.fromEntries(mates.slice(0, 6 + k).map((m) => [m.uid, pick(f, 1, 0)])))));
await s.loop(now);

function enrol(uid) {
  if (!uid || s.kv.store.has(`user:${uid}`)) return;
  s.kv.store.set(`user:${uid}`, JSON.stringify({ uid, nickname: "Taff", leagues: ["AAAAAA"], recovery: "sim-sim-sim" }));
  s.kv.store.set(`member:AAAAAA:${uid}`, JSON.stringify({ nick: "Taff", since: 0 }));
  const add = (f, p) => {
    const all = JSON.parse(s.kv.store.get(`picks:${f.id}`) || "{}");
    all[uid] = pick(f, ...p);
    s.kv.store.set(`picks:${f.id}`, JSON.stringify(all));
  };
  add(played, [2, 1]);
  add(weekend[0], [2, 1]);
  add(weekend[1], [1, 1]);
  console.log(`enrolled ${uid}`);
}

const log = [];
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === "/__log") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(log)); return; }
  if (url.pathname === "/__scenario") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ played: played.id, midweek: midweek.map((f) => f.id), weekend: weekend.map((f) => f.id) }));
    return;
  }
  const body = await new Promise((r) => { let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => r(b)); });
  log.push({ at: Date.now(), method: req.method, path: url.pathname + url.search });
  if (url.pathname === "/me") enrol(url.searchParams.get("uid"));
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers[k] = v;
  const response = await s.call(() => worker.fetch(new Request(`https://api.local${url.pathname}${url.search}`, {
    method: req.method, headers, body: ["POST", "PUT"].includes(req.method) ? body : undefined,
  }), s.env));
  const out = {};
  response.headers.forEach((v, k) => { out[k] = v; });
  res.writeHead(response.status, out);
  res.end(Buffer.from(await response.arrayBuffer()));
});
server.listen(PORT, "127.0.0.1", () => console.log(`build 41 sim API on http://127.0.0.1:${PORT}`));
