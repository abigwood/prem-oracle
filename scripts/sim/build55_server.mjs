// Build 55 Simulator API: the REAL worker, in-process, over HTTP on 127.0.0.1 —
// never production. Window-week leagues (PL + Championship, as Adam's are), so
// rounds are named "Week N · 8–14 Dec".
//
//   node scripts/sim/build55_server.mjs [set|mid|medals] [port]      (port 8787)
//   open (build 69): this week published in Sports Media Prem (Biggers) and Burtons Premier
//   (Taff runs it), every game still to come — League's status bar "Make your picks" /
//   "Week N is live ✓"; B55_MISSING=n leaves Taff's last n picks unmade (default 0).
//   B55_MATES=n (build 69): n members besides Taff (default 9; up to 20) — the footer test.
//   B55_PAST=1 (1.12.3): this week's weekend games earlier today, so they have kicked off.
//   B55_LIVE=1 (1.12.3, mid): the last game kicked off an hour ago, still in play — every game locked, the week not settled.
//   medals (build 56): as set, with this week published in four leagues where Taff
//   finishes =1st, 2nd, 3rd and 4th (Your results' emoji).
//
// Leagues (any uid the app first asks /me about is enrolled as "Taff"):
//   AAAAAA Sports Media Prem  Biggers runs it; this week published.
//                             mid: two games at full time, one still to play tonight → League mid-round
//                             set: all three played → League settled
//   BBBBBB Burtons Premier    Taff runs it; (set) next week not set → League + My Picks, admin, week not set
//   CCCCCC Barasti Prem       Kav runs it; (set) next week not set → My Picks "Waiting on your host" (a player)
// "mid" must run before Monday 20:00 UK, while tonight's game is still to play.
import http from "node:http";
import worker from "../../worker/src/worker.js";
import { world, fx } from "../../worker/test/slots_harness.mjs";

const STAGE = process.argv[2] || "set";     // set: this week all played · mid: one game still to come tonight
const PORT = Number(process.argv[3] || 8787);
const HOUR = 3600e3;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });
const MATES = ["Biggers", "Kav", "Duey", "Hoops", "Sully", "Rich", "Big Jim", "Gaz", "Deano",
  "Bryn", "Mo", "Gethin", "Spence", "Wardy", "Tommo", "Jacko", "Eddie", "Rhodri", "Lloydy", "Benaud"]
  .slice(0, Math.max(1, Math.min(20, Number(process.env.B55_MATES || 9))));
const MISSING = Number(process.env.B55_MISSING || 0);
const mates = MATES.map((nick, i) => ({ uid: `m${i + 1}`, nick, since: i + 1 }));
const ARG = process.env.B55_NOW ? Date.parse(process.env.B55_NOW) : now;

// UK week (Tue–Mon). "This week": the one holding now. Last week: settled.
// Next week: kick-offs from Tue 19:45 the following week.
const day = (d, h, m = 0) => { const t = new Date(ARG); return Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + d, h, m); };
const tue = (() => { const t = new Date(ARG); const back = (t.getUTCDay() - 2 + 7) % 7; return day(-back, 0); })();
const at = (base, dd, h, m = 0) => base + dd * 24 * HOUR + (h * 60 + m) * 60e3;
const lastTue = tue - 7 * 24 * HOUR, nextTue = tue + 7 * 24 * HOUR;
const T = [["Manchester United", "Brentford"], ["Leeds United", "Coventry City"], ["Arsenal", "Everton"], ["Liverpool", "Aston Villa"],
  ["Chelsea", "AFC Bournemouth"], ["Tottenham Hotspur", "Brighton & Hove Albion"], ["Newcastle United", "Fulham"], ["Sunderland", "West Ham United"]];
const mk = (comp, md, n, ms, [p1, p2], result) => { const f = fx(comp, md, n, iso(ms), { player1: p1, player2: p2 }); return result ? done(f, result) : f; };
// Last week: four games, all at full time.
const last = [mk("PL", 14, 1, at(lastTue, 4, 12, 30), T[0], [2, 1]), mk("PL", 14, 2, at(lastTue, 4, 15), T[2], [1, 1]),
  mk("PL", 14, 3, at(lastTue, 5, 14), T[3], [3, 1]), mk("PL", 14, 4, at(lastTue, 5, 16, 30), T[4], [0, 2])];
// This week: two played (Saturday, and 3h ago), one to come on Monday night
// (run the sim before Monday 20:00 UK so it is still to play).
const thisWeek = STAGE === "open"
  ? [mk("PL", 15, 1, now + 20 * HOUR, T[5], null), mk("PL", 15, 2, now + 22 * HOUR, T[6], null), mk("PL", 15, 3, now + 26 * HOUR, T[7], null),
    mk("ELC", 20, 1, now + 28 * HOUR, T[1], null), mk("PL", 15, 4, now + 44 * HOUR, T[2], null), mk("PL", 15, 5, now + 46 * HOUR, T[3], null)]
  : [mk("PL", 15, 1, Math.min(now - 5 * HOUR, at(tue, 4, 15)), T[5], [1, 0]), mk("PL", 15, 2, now - 3 * HOUR, T[6], [2, 2]),
  STAGE === "mid" ? mk("PL", 15, 3, process.env.B55_LIVE ? now - HOUR : at(tue, 6, 20), T[7], null) : mk("PL", 15, 3, now - 2 * HOUR, T[7], [3, 1]),
  // Three more, played at the weekend, so the settled list is long enough to scroll.
  ...(process.env.B55_PAST
    // 1.12.3 (B55_PAST=1): those three earlier today instead (run it after 10:00 UK on a Tuesday–Sunday), so every played game has really kicked off.
    ? [mk("ELC", 20, 1, now - 9 * HOUR, T[1], [0, 2]), mk("PL", 15, 4, now - 8 * HOUR, T[2], [2, 0]), mk("PL", 15, 5, now - 7 * HOUR, T[3], [1, 1])]
    : [mk("ELC", 20, 1, at(tue, 1, 19, 45), T[1], [0, 2]), mk("PL", 15, 4, at(tue, 4, 17, 30), T[2], [2, 0]), mk("PL", 15, 5, at(tue, 5, 14), T[3], [1, 1])])];
// Next week: Tue 19:45 onwards, PL and Championship.
const next = [mk("ELC", 21, 1, at(nextTue, 0, 19, 45), T[1], null), mk("PL", 16, 1, at(nextTue, 4, 12, 30), T[0], null),
  mk("PL", 16, 2, at(nextTue, 4, 15), T[2], null), mk("PL", 16, 3, at(nextTue, 4, 15), T[3], null), mk("PL", 16, 4, at(nextTue, 4, 17, 30), T[4], null),
  mk("PL", 16, 5, at(nextTue, 5, 14), T[5], null), mk("PL", 16, 6, at(nextTue, 5, 16, 30), T[6], null), mk("ELC", 21, 2, at(nextTue, 6, 20), T[7], null)];
// The season so far: one played game in each earlier week, so the weeks count
// as they do on the phone (this week is Week 14, next week Week 15).
const earlier = Array.from({ length: 12 }, (_, k) => mk("PL", 13 - k, 9, at(lastTue - (k + 1) * 7 * 24 * HOUR, 4, 15), T[k % T.length], [1, 0]));
// medals (build 56): three strong extra players, and four leagues whose members
// put Taff (14 pts this week) =1st, 2nd, 3rd and 4th.
const strong = [{ uid: "s1", nick: "Ace", since: 20 }, { uid: "s2", nick: "Pro", since: 21 }, { uid: "s3", nick: "Star", since: 22 }];
const byNick = (...n) => [...mates, ...strong].filter((m) => n.includes(m.nick));
const MEMBERS = STAGE === "medals" ? {
  AAAAAA: mates,                                            // =1st with Big Jim and Sully
  BBBBBB: byNick("Ace", "Duey", "Hoops", "Rich"),           // 2nd
  CCCCCC: byNick("Ace", "Pro", "Hoops", "Rich"),            // 3rd
  DDDDDD: byNick("Ace", "Pro", "Star", "Hoops", "Rich"),    // 4th
} : { AAAAAA: mates, BBBBBB: mates, CCCCCC: mates };
const s = world({
  fixtures: [...earlier, ...last, ...thisWeek, ...next], cutoff: null, client: "1.10",
  leagues: Object.entries(MEMBERS).map(([code, members]) => ({ code, competitions: ["PL", "ELC"], members,
    rule: { method: "manual", competitionScope: "mixed", count: 6 } })),
});
await s.refresh();
const NAMES = { AAAAAA: "Sports Media Prem", BBBBBB: "Burtons Premier", CCCCCC: "Barasti Prem", ...(STAGE === "medals" ? { DDDDDD: "Massive Prem" } : {}) };
const setLeague = (code, change) => s.kv.store.set(`league:${code}`, JSON.stringify({ ...JSON.parse(s.kv.store.get(`league:${code}`)), ...change }));
for (const [code, name] of Object.entries(NAMES)) setLeague(code, { name, owner: code === "CCCCCC" ? "m2" : "m1" });
const windowOf = (f) => { const t = Date.parse(f.startAt); return t < tue ? `w${iso(lastTue).slice(0, 10)}` : t < nextTue ? `w${iso(tue).slice(0, 10)}` : `w${iso(nextTue).slice(0, 10)}`; };
const publish = async (code, list, setBy) => {
  const period = windowOf(list[0]);
  s.kv.store.set(`custom_slate:${code}:${period}`, JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: period,
    fixtureIds: list.map((f) => f.id), setBy, lockedAt: iso(now), versions: [{ version: 1, fixtureIds: list.map((f) => f.id), mode: "custom" }] }));
  for (const f of list) await s.kv.put(`slatefx:${f.id}:${code}`, JSON.stringify({ period }), { metadata: { period } });
};
for (const code of Object.keys(NAMES)) await publish(code, last, code === "CCCCCC" ? "m2" : "m1");
await publish("AAAAAA", thisWeek, "m1");
if (STAGE === "open") await publish("BBBBBB", thisWeek, "m1");
if (STAGE === "medals") for (const code of ["BBBBBB", "CCCCCC", "DDDDDD"]) await publish(code, thisWeek, "m1");
const picks = new Map();
const put = (f, uid, p) => { const all = picks.get(f.id) || {}; all[uid] = { p1: p[0], p2: p[1], ts: Math.min(now, Date.parse(f.startAt)) - 2 * HOUR }; picks.set(f.id, all); };
for (const list of [last, thisWeek]) list.forEach((f, k) => mates.forEach((m, i) => {
  if ((i + k) % 7 === 3) return;
  const r = f.result || [1, 1];
  const v = (i * 5 + k * 3) % 5;
  put(f, m.uid, v === 0 ? r : v === 1 ? [r[0] + 1, r[1]] : v === 2 ? [r[1], r[0]] : v === 3 ? [1, 1] : [r[0], r[1] + 1]);
}));
// Ace: every score exact; Pro: all but the last; Star: all but the last two.
if (STAGE === "medals") thisWeek.forEach((f, k) => strong.forEach((m, j) => {
  const r = f.result || [1, 1];
  put(f, m.uid, k >= thisWeek.length - j ? [r[0] + 2, r[1]] : r);
}));
const flush = () => { for (const [id, all] of picks) s.kv.store.set(`picks:${id}`, JSON.stringify(all)); };
flush();
await s.loop(now);
async function enrol(uid) {
  if (!uid || s.kv.store.has(`user:${uid}`)) return;
  s.kv.store.set(`user:${uid}`, JSON.stringify({ uid, nickname: "Taff", leagues: Object.keys(NAMES), recovery: "sim-sim-sim" }));
  for (const code of Object.keys(NAMES)) s.kv.store.set(`member:${code}:${uid}`, JSON.stringify({ nick: "Taff", since: 0 }));
  setLeague("BBBBBB", { owner: uid });
  [[2, 1], [1, 1], [2, 0], [0, 1]].forEach((p, k) => put(last[k], uid, p));
  [[1, 0], [1, 2], [2, 1], [0, 2], [1, 0], [2, 2]].slice(0, 6 - (STAGE === "open" ? MISSING : 0)).forEach((p, k) => thisWeek[k] && put(thisWeek[k], uid, p));
  flush();
  await s.loop(Date.now());
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const body = await new Promise((r) => { let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => r(b)); });
  if (url.pathname === "/me") await enrol(url.searchParams.get("uid"));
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
server.listen(PORT, "127.0.0.1", () => console.log(`build 55 sim API (${STAGE}) on http://127.0.0.1:${PORT}`));
