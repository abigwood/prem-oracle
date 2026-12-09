// v1.12 Phase 1: proof that the worker with TENNIS_ENABLED off is byte-identical
// to release/1.11 for 1.9, 1.10 and 1.11 apps. Runs BOTH workers in-process
// over the same seeded demo world (fake names, no production data) at a frozen
// clock, sends the same requests in the same order — the 6 Dec deploy's
// /picks + season /state + round /state per league, plus the other GET routes,
// some writes and a cron sweep — and compares status, headers and body bytes,
// then every KV key, queued job and APNs send.
//
//   git archive release/1.11 worker | tar -x -C <dir>
//   node scripts/tennis_flag_parity.mjs <dir>/worker [TENNIS_ENABLED value | darts-only | darts-tennis-home]| darts-only]
import { createHash } from "node:crypto";
import { world, fx, HOUR } from "../worker/test/slots_harness.mjs";
import * as current from "../worker/src/worker.js";
import { RevealSlot as CurRS } from "../worker/src/reveal.js";
import { NotifyLedger as CurNL } from "../worker/src/notify/ledger.js";
import { _resetTokenCache as curReset } from "../worker/src/apns.js";

const [oldDir, flag] = process.argv.slice(2);
if (!oldDir) throw new Error("usage: node scripts/tennis_flag_parity.mjs <release-1.11 worker dir> [flag]");
const old = await import(`${oldDir}/src/worker.js`);
const OLD = {
  worker: old.default, weeklyLoop: old.weeklyLoop,
  RevealSlot: (await import(`${oldDir}/src/reveal.js`)).RevealSlot,
  NotifyLedger: (await import(`${oldDir}/src/notify/ledger.js`)).NotifyLedger,
  resetTokens: (await import(`${oldDir}/src/apns.js`))._resetTokenCache,
};
const NEW = { worker: current.default, weeklyLoop: current.weeklyLoop, RevealSlot: CurRS, NotifyLedger: CurNL, resetTokens: curReset };

// A frozen clock: Mon 7 Dec 2026 12:00 UTC (both runs see the same instant).
const NOW = Date.parse("2026-12-07T12:00:00Z");
const realNow = Date.now;
const iso = (ms) => new Date(ms).toISOString();
const tue = Date.parse("2026-12-08T00:00:00Z") - 7 * 24 * HOUR; // this UK week's Tuesday
const at = (base, d, h, m = 0) => base + d * 24 * HOUR + (h * 60 + m) * 60e3;
const done = (f, result) => ({ ...f, status: "complete", result });
const mk = (comp, md, n, ms, result) => (result ? done(fx(comp, md, n, iso(ms)), result) : fx(comp, md, n, iso(ms)));
const last = [mk("PL", 14, 1, at(tue - 7 * 24 * HOUR, 4, 12, 30), [2, 1]), mk("PL", 14, 2, at(tue - 7 * 24 * HOUR, 4, 15), [1, 1]), mk("ELC", 20, 1, at(tue - 7 * 24 * HOUR, 5, 14), [0, 2])];
const thisWeek = [mk("PL", 15, 1, at(tue, 4, 15), [1, 0]), mk("ELC", 21, 1, at(tue, 5, 14), [2, 2]), mk("PL", 15, 2, at(tue, 6, 20), null)];
const next = [mk("PL", 16, 1, at(tue + 7 * 24 * HOUR, 0, 19, 45), null), mk("ELC", 22, 1, at(tue + 7 * 24 * HOUR, 4, 15), null), mk("PL", 16, 2, at(tue + 7 * 24 * HOUR, 5, 14), null)];
const members = ["Ash", "Birch", "Cedar", "Damson"].map((nick, i) => ({ uid: `m${i + 1}`, nick, since: i + 1 }));
const ME = "u-parity";

async function build(modules) {
  Date.now = () => NOW;
  const s = world({
    fixtures: [...last, ...thisWeek, ...next], cutoff: null, client: "1.10", modules,
    leagues: ["AAAAAA", "BBBBBB", "CCCCCC"].map((code) => ({ code, competitions: ["PL", "ELC"], members, rule: { method: "manual", competitionScope: "mixed", count: 6 } })),
  });
  if (flag === "darts-only") s.env.DARTS_ENABLED = "on"; // the 7 Dec deploy: darts on, tennis off
  else if (flag === "darts-tennis-home") { s.env.DARTS_ENABLED = "on"; s.env.TENNIS_HOME = "soon"; } // 8 Dec: + the Tennis card on Home
  else if (flag !== undefined) { s.env.TENNIS_ENABLED = flag; s.env.DARTS_ENABLED = flag; }
  await s.refresh();
  s.kv.store.set(`user:${ME}`, JSON.stringify({ uid: ME, nickname: "Tester", leagues: ["AAAAAA", "BBBBBB", "CCCCCC"], recovery: "test-test-test" }));
  for (const code of ["AAAAAA", "BBBBBB", "CCCCCC"]) s.kv.store.set(`member:${code}:${ME}`, JSON.stringify({ nick: "Tester", since: 0 }));
  const period = `w${iso(tue).slice(0, 10)}`;
  s.kv.store.set(`custom_slate:AAAAAA:${period}`, JSON.stringify({ status: "published", version: 1, mode: "custom", periodKey: period,
    fixtureIds: thisWeek.map((f) => f.id), setBy: "m1", lockedAt: iso(NOW), versions: [{ version: 1, fixtureIds: thisWeek.map((f) => f.id), mode: "custom" }] }));
  for (const f of thisWeek) await s.kv.put(`slatefx:${f.id}:AAAAAA`, JSON.stringify({ period }), { metadata: { period } });
  [...last, ...thisWeek].forEach((f, k) => s.kv.store.set(`picks:${f.id}`, JSON.stringify(Object.fromEntries(
    [...members.map((m) => m.uid), ME].map((uid, i) => [uid, { p1: (i + k) % 3, p2: (i * 2 + k) % 3, ts: Date.parse(f.startAt) - 2 * HOUR }])))));
  await s.loop(NOW);
  return s;
}

const VERSIONS = { "1.9": null, "1.10": "1.10.0", "1.11": "1.11.0" };
const q = (path, v) => (v ? `${path}${path.includes("?") ? "&" : "?"}appVersion=${v}` : path);
async function raw(s, modules, method, path, body) {
  return s.call(async () => {
    const r = await modules.worker.fetch(new Request(`https://w.test${path}`, method === "GET" ? { headers: { origin: "https://abigwood.github.io" } }
      : { method, headers: { "content-type": "application/json", origin: "https://abigwood.github.io" }, body: JSON.stringify(body) }), s.env);
    return { status: r.status, headers: [...r.headers.entries()].sort(), body: await r.text() };
  });
}

async function run(modules) {
  const s = await build(modules);
  const out = [];
  const me = JSON.parse((await raw(s, modules, "GET", q(`/me?uid=${ME}`, "1.10.0"))).body);
  const leagues = [];
  for (const code of me.leagues) leagues.push({ code, period: JSON.parse((await raw(s, modules, "GET", `/state?code=${code}&uid=${ME}&appVersion=1.10.0`)).body).currentPeriod });
  const gets = [];
  for (const [ver, v] of Object.entries(VERSIONS)) {
    gets.push([`${ver} /picks`, q(`/picks?uid=${ME}`, v)]);
    for (const l of leagues) {
      gets.push([`${ver} season /state ${l.code}`, q(`/state?code=${l.code}&uid=${ME}`, v)]);
      gets.push([`${ver} round /state ${l.code}`, q(`/state?code=${l.code}&uid=${ME}&period=${encodeURIComponent(l.period)}`, v)]);
    }
    for (const p of ["/", "/health", `/me?uid=${ME}`, "/fixtures?competition=PL", "/fixtures?competition=ELC", `/notification-prefs?uid=${ME}`,
      `/stats?code=AAAAAA&uid=${ME}`, `/reveal-slot?uid=${ME}`, `/ics/${thisWeek[2].id}.ics`, "/join/AAAAAA", "/apple-app-site-association",
      "/no-such-path", "/tennis/ao/2026/days", "/tennis/ao/2027/day/1", "/tennis/slams",
      // Phase 2a tennis league reads.
      `/tennis/me?uid=${ME}`, `/tennis/league/AAAAAA?uid=${ME}`, `/tennis/league/AAAAAA/table?uid=${ME}`,
      `/tennis/league/AAAAAA/day/1?uid=${ME}`, `/tennis/league/AAAAAA/day/1/options?uid=${ME}`, `/tennis/league/AAAAAA/events?uid=${ME}`,
      // v1.12 darts and the Home tab.
      "/sports", "/darts/event", `/darts/me?uid=${ME}`, `/darts/league/AAAAAA?uid=${ME}`, `/darts/league/AAAAAA/table?uid=${ME}`,
      `/darts/league/AAAAAA/day/1?uid=${ME}`, `/darts/league/AAAAAA/day/1/options?uid=${ME}`, "/admin/darts", "/admin/darts/api/matches",
    ]) gets.push([`${ver} ${p.split("?")[0]}`, q(p, v)]);
  }
  for (const [name, path] of gets) out.push([`GET ${name}`, await raw(s, modules, "GET", path)]);
  const posts = [
    ["/pick", { uid: ME, matchId: next[0].id, p1: 2, p2: 1, appVersion: "1.11.0" }],
    ["/pick", { uid: ME, matchId: next[1].id, p1: 0, p2: 0 }],
    ["/pick", { uid: ME, matchId: thisWeek[0].id, p1: 1, p2: 1, appVersion: "1.10.0" }],
    ["/profile", { uid: ME, nickname: "Tester2", appVersion: "1.10.0" }],
    ["/league/nick", { uid: ME, code: "BBBBBB", nick: "T2" }],
    ["/tennis/ao/2026/days", {}],
    // Phase 2a tennis league writes.
    ["/tennis/league", { uid: ME, nickname: "Tester", name: "T" }],
    ["/tennis/league/link", { uid: "m1", code: "AAAAAA" }],
    ["/tennis/join", { uid: ME, code: "AAAAAA", nick: "Tester" }],
    ["/tennis/league/leave", { uid: ME, code: "AAAAAA" }],
    ["/tennis/league/nick", { uid: ME, code: "AAAAAA", nick: "T3" }],
    ["/tennis/league/kick", { uid: "m1", code: "AAAAAA", memberUid: ME }],
    ["/tennis/league/publish", { uid: "m1", code: "AAAAAA", day: 1, matchIds: [] }],
    ["/tennis/pick", { uid: ME, code: "AAAAAA", matchId: "1", a: 3, b: 0 }],
    // Phase 2a fixes: tennis league delete, and the football routes they extend.
    ["/tennis/league/delete", { uid: "m1", code: "AAAAAA" }],
    ["/darts/league", { uid: ME, nickname: "Tester", perDay: 6 }],
    ["/darts/league/link", { uid: "m1", code: "AAAAAA" }],
    ["/darts/join", { uid: ME, code: "AAAAAA", nick: "Tester" }],
    ["/darts/league/settings", { uid: "m1", code: "AAAAAA", perDay: 4 }],
    ["/darts/league/publish", { uid: "m1", code: "AAAAAA", day: 1, matchIds: [] }],
    ["/darts/pick", { uid: ME, code: "AAAAAA", matchId: "worlds-2027-001", a: 3, b: 0 }],
    ["/darts/league/delete", { uid: "m1", code: "AAAAAA" }],
    ["/admin/darts/api/override", { no: 1, action: "confirm" }],
    ["/admin/recovery-reset", { requestId: "0f8fad5b-d9cb-469f-a165-70867728950e", leagueCode: "AAAAAA", memberUid: "m2" }],
    ["/account/delete", { uid: "m4" }],
  ];
  for (const [p, b] of posts) out.push([`POST ${p}`, await raw(s, modules, "POST", p, b)]);
  out.push(["GET after writes /picks", await raw(s, modules, "GET", q(`/picks?uid=${ME}`, "1.11.0"))]);
  await s.cron(NOW + 15 * 60e3);
  await s.deliver();
  const kv = [...s.kv.store.entries()].sort(([a], [b]) => a.localeCompare(b));
  Date.now = realNow;
  return { out, kv, queued: s.queued.length, apns: s.sent(), counts: s.kv.counts };
}

const a = await run(OLD);
const b = await run(NEW);
const h = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 12);
let same = 0, diff = 0;
for (let i = 0; i < a.out.length; i++) {
  const [name, ra] = a.out[i];
  const [, rb] = b.out[i];
  const eq = JSON.stringify(ra) === JSON.stringify(rb);
  eq ? same++ : diff++;
  console.log(`${eq ? "same" : "DIFF"}  ${String(ra.status).padEnd(3)} ${String(ra.body.length).padStart(6)}B ${h(ra)}  ${name}`);
}
const kvSame = JSON.stringify(a.kv) === JSON.stringify(b.kv);
if (process.env.PARITY_DETAIL) {
  for (let i = 0; i < a.out.length; i++) {
    const [name, ra] = a.out[i]; const [, rb] = b.out[i];
    if (JSON.stringify(ra) !== JSON.stringify(rb)) console.log(`  ${name}\n    old ${ra.status} ${ra.body}\n    new ${rb.status} ${rb.body}`);
  }
  const ka = new Map(a.kv), kb = new Map(b.kv);
  for (const k of new Set([...ka.keys(), ...kb.keys()])) {
    const va = JSON.stringify(ka.get(k)), vb = JSON.stringify(kb.get(k));
    if (va !== vb) console.log(`  KV ${!ka.has(k) ? "added  " : !kb.has(k) ? "removed" : "changed"} ${k}${ka.has(k) && kb.has(k) ? `\n    old ${va.slice(0, 300)}\n    new ${vb.slice(0, 300)}` : ""}`);
  }
}
console.log(`\nresponses: ${same} identical, ${diff} different (of ${a.out.length})`);
console.log(`KV after writes + cron: ${a.kv.length} keys, ${kvSame ? "identical" : "DIFFERENT"} (${h(a.kv)} vs ${h(b.kv)})`);
console.log(`KV ops: old ${JSON.stringify(a.counts)} new ${JSON.stringify(b.counts)}`);
console.log(`queued jobs / APNs sends: old ${a.queued}/${a.apns.length}, new ${b.queued}/${b.apns.length}; APNs ${JSON.stringify(a.apns) === JSON.stringify(b.apns) ? "identical" : "DIFFERENT"}`);
console.log(`flag TENNIS_ENABLED=${flag === undefined ? "(unset)" : JSON.stringify(flag)}`);
process.exitCode = diff || !kvSame || JSON.stringify(a.counts) !== JSON.stringify(b.counts) ? 1 : 0;
