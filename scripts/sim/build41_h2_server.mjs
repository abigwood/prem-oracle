// Build 41 · H2 Simulator scenario: the REAL worker, in-process, over HTTP on
// 127.0.0.1 — never production.
//
//   node scripts/sim/build41_h2_server.mjs STAGE [port]      (port 8787)
//
// STAGE moves the Matchweek 14 weekend through time (kick-offs relative to now):
//   pre   nothing kicked off; Taff has picked all six
//   s3    windows 1–2 settled (3 games); the 17:30-style game is next
//   s3r   as s3, with that game kicked off 2 minutes ago (its picks revealed)
//   s5    windows 1–4 settled (5 games); the last game is next
//   done  all six settled: the week is complete
//   mid   build 42: a midweek of four, nothing kicked off (cards stop growing at ~100px)
// Matchweek 13 is settled a week earlier (season, cabinet); Matchweek 15 is on
// the calendar so the season goes on. Leagues (any uid the app first asks /me
// about becomes "Taff" in all four):
//   AAAAAA Sports Media Prem   15 players, Biggers runs it      → "6 of 6 picked ✓"
//   BBBBBB Family Cup          Taff runs it, 14 not yet set      → "Set matches for Matchweek 14"
//   CCCCCC Five-a-side Lads    Taff runs it, 14 published        → "Matchweek 14 is live ›"
//   DDDDDD Taff's Lot          Taff runs it, never published     → "Set your first matches"
import http from "node:http";
import worker, { planRevealSlots } from "../../worker/src/worker.js";
import { slotName } from "../../worker/src/reveal.js";
import { world, fx } from "../../worker/test/slots_harness.mjs";

const STAGE = process.argv[2] || "pre";
const PORT = Number(process.argv[3] || 8787);
const HOUR = 3600e3;
const now = Date.now();
const iso = (h) => new Date(now + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });

// Matchweek 14: 12:30 · 15:00 (two) · 17:30 · Sun 14:00 · Sun 16:30, shifted per stage.
const KICKS = {
  pre: [30, 32.5, 32.5, 35, 53.5, 56],
  s3: [-7, -4.5, -4.5, 0.5, 19.5, 22],
  s3r: [-7, -4.5, -4.5, -0.04, 19.5, 22],     // as s3, the 17:30-style game kicked off 2 minutes ago (picks revealed)
  s5: [-31, -28.5, -28.5, -26, -2.5, 0.5],
  done: [-33, -30.5, -30.5, -28, -4.5, -2.2],
  mid: [30, 30, 32.5, 32.5],
}[STAGE];
if (!KICKS) throw new Error(`unknown stage ${STAGE}`);
const SETTLED = { pre: 0, s3: 3, s3r: 3, s5: 5, done: 6, mid: 0 }[STAGE];
const TEAMS = [["Manchester United", "Brentford"], ["Newcastle United", "Fulham"], ["Arsenal", "Everton"],
  ["Liverpool", "Aston Villa"], ["Chelsea", "AFC Bournemouth"], ["Tottenham Hotspur", "Brighton & Hove Albion"]];
const RESULTS = [[2, 1], [1, 1], [2, 0], [3, 1], [0, 2], [1, 2]];
const md14 = TEAMS.slice(0, KICKS.length).map(([p1, p2], i) => {
  const f = fx("PL", 14, i + 1, iso(KICKS[i]), { player1: p1, player2: p2 });
  return i < SETTLED ? done(f, RESULTS[i]) : f;
});
const md13 = [["West Ham United", "Wolverhampton Wanderers"], ["Crystal Palace", "Leeds United"], ["Everton", "Burnley"],
  ["Brighton & Hove Albion", "Sunderland"], ["Aston Villa", "Nottingham Forest"], ["Fulham", "Manchester City"]]
  .map(([p1, p2], i) => done(fx("PL", 13, i + 1, iso(-170 + i * 2), { player1: p1, player2: p2 }), [[1, 0], [2, 2], [0, 1], [3, 0], [1, 1], [0, 2]][i]));
const md15 = [fx("PL", 15, 1, iso(160), { player1: "Leeds United", player2: "Burnley" })];

const MATES = ["Biggers", "Kav", "Duey", "Eddie McKie", "Hoops", "Sully", "Rich", "Benaud", "Big Jim", "Mo", "Gaz", "Spence", "Deano", "Wardy"];
const smp = MATES.map((nick, i) => ({ uid: `m${i + 1}`, nick, since: i + 1 }));
const family = ["Dad", "Sis", "Mum", "Gran", "Uncle Pete"].map((nick, i) => ({ uid: `f${i + 1}`, nick, since: i + 1 }));
const lads = ["Robbo", "Kieran", "Gav", "Dobbo", "Smudge", "Macca", "Jonno"].map((nick, i) => ({ uid: `l${i + 1}`, nick, since: i + 1 }));
const s = world({
  fixtures: [...md13, ...md14, ...md15], cutoff: null, client: "1.10",
  leagues: [
    { code: "AAAAAA", competitions: ["PL"], members: smp, rule: { method: "manual", competitionScope: "PL", count: 6 } },
    { code: "BBBBBB", competitions: ["PL"], members: family, rule: { method: "manual", competitionScope: "PL", count: 6 } },
    { code: "CCCCCC", competitions: ["PL"], members: lads, rule: { method: "manual", competitionScope: "PL", count: 6 } },
    { code: "DDDDDD", competitions: ["PL"], members: [{ uid: "x1", nick: "placeholder", since: 1 }], rule: { method: "manual", competitionScope: "PL", count: 6 } },
  ],
});
await s.refresh();
const NAMES = { AAAAAA: "Sports Media Prem", BBBBBB: "Family Cup", CCCCCC: "Five-a-side Lads", DDDDDD: "Taff's Lot" };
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

// Everyone's picks, deterministic and varied; two mates miss a game now and then.
const picks = new Map();
const put = (f, uid, p) => { const all = picks.get(f.id) || {}; all[uid] = { p1: p[0], p2: p[1], ts: Math.min(now, Date.parse(f.startAt)) - 2 * HOUR }; picks.set(f.id, all); };
for (const [list, results] of [[md13, md13.map((f) => f.result)], [md14, RESULTS]]) {
  list.forEach((f, k) => {
    [...smp, ...family, ...lads].forEach((m, i) => {
      if ((i + k) % 9 === 4) return;
      const [a, b] = results[k];
      const v = (i * 7 + k * 3) % 6;
      put(f, m.uid, v === 0 ? [a, b] : v === 1 ? [a + 1, b + 1] : v === 2 ? [b, a] : v === 3 ? [a, b + 1] : v === 4 ? [1, 1] : [a + 1, b]);
    });
  });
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
  console.log(`enrolled ${uid}`);
}

const log = [];
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === "/__log") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(log)); return; }
  const body = await new Promise((r) => { let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => r(b)); });
  log.push({ at: Date.now(), method: req.method, path: url.pathname + url.search });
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
server.listen(PORT, "127.0.0.1", () => console.log(`build 41 H2 sim API (${STAGE}) on http://127.0.0.1:${PORT}`));
