// The API the iOS Simulator app talks to during the native deep-link matrix:
// the REAL worker, in-process, over HTTP on 127.0.0.1 — never production.
//
//   node scripts/sim/server.mjs [port]      (default 8787)
//
// Scenario (fixtures relative to now):
//   AAAAAA "Sunday Six"       — the device is a member; its first league
//   BBBBBB "Burtons Premier"  — the device is a member AND the admin
//   CCCCCC "Barasti Prem"     — the device is not a member (invite target)
// Matchweek 22 was played two days ago (results in, both leagues published it);
// matchweek 23 kicks off in 20 h (published in both); matchweek 24 next week
// (unset in BBBBBB, so the admin reminder has a round to open).
//
// Any uid the app first asks /me about is enrolled into AAAAAA and BBBBBB (and
// made BBBBBB's admin): a fresh Simulator install picks its own random uid.
// GET /__log returns every request seen, so a run can say what the app asked.
import http from "node:http";
import worker from "../../worker/src/worker.js";
import { world, fx } from "../../worker/test/slots_harness.mjs";
import { slotName } from "../../worker/src/reveal.js";

const PORT = Number(process.argv[2] || 8787);
const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const md22 = [fx("PL", 22, 1, at(-50)), fx("PL", 22, 2, at(-48))].map((f, i) => ({ ...f, status: "complete", result: [[2, 1], [0, 0]][i] }));
const md23 = [fx("PL", 23, 1, at(20)), fx("PL", 23, 2, at(20)), fx("PL", 23, 3, at(26))];
const md24 = [fx("PL", 24, 1, at(170)), fx("PL", 24, 2, at(172))];
const s = world({
  fixtures: [...md22, ...md23, ...md24], cutoff: null, client: "1.10",
  leagues: [
    { code: "AAAAAA", competitions: ["PL"], members: [{ uid: "hostA", nick: "Gav", since: 1 }] },
    { code: "BBBBBB", competitions: ["PL"], members: [{ uid: "mateB", nick: "Biggers", since: 1 }, { uid: "mateK", nick: "Kav", since: 3 }, { uid: "mateD", nick: "Duey", since: 4 }] },
    { code: "CCCCCC", competitions: ["PL"], members: [{ uid: "hostC", nick: "Pete", since: 1 }] },
  ],
});
await s.refresh();
const NAMES = { AAAAAA: "Sunday Six", BBBBBB: "Burtons Premier", CCCCCC: "Barasti Prem" };
for (const [code, name] of Object.entries(NAMES)) {
  const league = JSON.parse(s.kv.store.get(`league:${code}`));
  s.kv.store.set(`league:${code}`, JSON.stringify({ ...league, name }));
}
// v1.10 F: Barasti Prem (the invite target) has Matchweek 23 published too, so
// joining it goes through Quick pick to "You're in" (the permission ask).
await s.post("/league/slate", { uid: "hostC", code: "CCCCCC", period: "23", mode: "custom", fixtureIds: md23.slice(0, 2).map((f) => f.id) });
for (const [owner, code] of [["hostA", "AAAAAA"], ["mateB", "BBBBBB"]]) {
  await s.post("/league/slate", { uid: owner, code, period: "23", mode: "custom", fixtureIds: md23.map((f) => f.id) });
  const slate = JSON.parse(s.kv.store.get(`custom_slate:${code}:23`));
  s.kv.store.set(`custom_slate:${code}:22`, JSON.stringify({ ...slate, periodKey: "22", fixtureIds: md22.map((f) => f.id),
    versions: [{ version: 1, fixtureIds: md22.map((f) => f.id), mode: "custom" }] }));
  for (const f of md22) s.kv.store.set(`slatefx:${f.id}:${code}`, JSON.stringify({ period: "22" }));
}
// v1.10 E: Matchweek 22 in Burtons Premier ends Sim 7 (🎯 2-1, then 1-1 on 0-0),
// Kav 6, and Biggers and Duey level on 2 — a podium with a shared 3rd.
const MD22_PICKS = [
  { hostA: [2, 1], mateB: [1, 0], mateK: [3, 1], mateD: [0, 1] },
  { hostA: [2, 1], mateB: [1, 0], mateK: [0, 0], mateD: [2, 2] },
];
for (const [i, f] of md22.entries()) {
  s.kv.store.set(`picks:${f.id}`, JSON.stringify(Object.fromEntries(Object.entries(MD22_PICKS[i])
    .map(([uid, [p1, p2]]) => [uid, { p1, p2, ts: Date.parse(f.startAt) - HOUR }]))));
}
const SIM_MD22 = [[2, 1], [1, 1]];

// Matchweek 22's first kickoff, sealed as the worker's own reveal would have
// sealed it (both leagues listed both games), so "Picks revealed" has a real
// reveal to open. Written straight into that slot's RevealSlot store: the
// alarm that normally seals it ran two days ago, before this server existed.
const revealMs = Date.parse(md22[0].startAt);
const pairs = ["AAAAAA", "BBBBBB"].flatMap((code) => md22.map((f) => ({ code, period: "22", fixtureId: f.id })));
s.ns.instance(slotName(revealMs)).sql.exec(
  "INSERT INTO slot (id, slot_ms, state, fixtures, pairs, sealed_at) VALUES (1, ?1, 'sealed', ?2, ?3, ?4)",
  revealMs, JSON.stringify(md22.map((f) => f.id)), JSON.stringify(pairs), revealMs + 75000);

function enrol(uid) {
  if (!uid || s.kv.store.has(`user:${uid}`)) return;
  s.kv.store.set(`user:${uid}`, JSON.stringify({ uid, nickname: "Sim", leagues: ["AAAAAA", "BBBBBB"] }));
  for (const [code, since] of [["AAAAAA", 2], ["BBBBBB", 0]]) s.kv.store.set(`member:${code}:${uid}`, JSON.stringify({ nick: "Sim", since }));
  const league = JSON.parse(s.kv.store.get("league:BBBBBB"));
  s.kv.store.set("league:BBBBBB", JSON.stringify({ ...league, owner: uid }));
  // The device's own Matchweek 22 picks (made before kick-off).
  md22.forEach((f, i) => {
    const all = JSON.parse(s.kv.store.get(`picks:${f.id}`) || "{}");
    all[uid] = { p1: SIM_MD22[i][0], p2: SIM_MD22[i][1], ts: Date.parse(f.startAt) - HOUR };
    s.kv.store.set(`picks:${f.id}`, JSON.stringify(all));
  });
  console.log(`enrolled ${uid}`);
}

const log = [];
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === "/__log") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(log)); return; }
  if (url.pathname === "/__scenario") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ md22: md22.map((f) => [f.id, f.startAt]), md23: md23.map((f) => [f.id, f.startAt]), md24: md24.map((f) => f.id) }));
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
server.listen(PORT, "127.0.0.1", () => console.log(`sim API on http://127.0.0.1:${PORT}`));
