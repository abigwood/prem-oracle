// v1.10 Slice P2 — screenshots of the real app, in real headless Chrome, 390×844 @2x.
//
//   node scripts/slice_p2_screens.mjs [outDir]          (SHOTS=a,b to pick some)
//
// The Slice D worlds (scripts/slice_d_screens.mjs), served by the REAL worker
// in-process, plus one more: Matchweek 23 under way with every game picked
// (the prototype's "League tab, Sat 17:05"). Nothing is deployed and nothing
// leaves the machine.
import http from "node:http";
import { readFileSync, mkdirSync, existsSync, mkdtempSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { join, extname } from "node:path";
import { tmpdir } from "node:os";
import worker, { planRevealSlots } from "../worker/src/worker.js";
import { world, fx } from "../worker/test/slots_harness.mjs";
import { slotIdForKickoff } from "../worker/src/rounds.js";
import { slotName } from "../worker/src/reveal.js";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = process.argv[2] || join(ROOT, "docs", "v1.10-sliceP2");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
mkdirSync(OUT, { recursive: true });
const PROFILE = mkdtempSync(join(tmpdir(), "po-shots-p2-"));

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });
const NAMES = ["Taff", "Biggers", "Kav", "Duey", "Eddie McKie", "Hoops", "Sully", "Rich", "Benaud", "Big Jim", "Mo", "Gaz", "Spence", "Deano", "Wardy"];
const LONG_NICK = "Taff the Unbelievably Long-Named Striker";

/** Settled rounds 20–22, this round 23: nine games, #7 postponed. */
function legacyFixtures(underway) {
  const settled = [20, 21, 22].flatMap((md, r) => [1, 2, 3, 4].map((n) =>
    done(fx("PL", md, n, at(-(3 - r) * 168 - 50 + n * 2)), [[2, 1], [1, 1], [0, 2], [3, 1]][(n + r) % 4])));
  const md23 = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => fx("PL", 23, n, at(20 + n * 2)));
  md23[6] = { ...md23[6], status: "postponed" };
  if (underway) {
    md23[0] = done({ ...md23[0], startAt: at(-6) }, [2, 1]);
    md23[1] = done({ ...md23[1], startAt: at(-4) }, [0, 0]);
    // Kicked off three minutes ago, on the minute: inside the worker's 10-minute reveal window.
    md23[2] = { ...md23[2], startAt: new Date(Math.floor((Date.now() - 3 * 60e3) / 60e3) * 60e3).toISOString(), status: "in_play" };
  }
  return { settled, md23 };
}

async function legacyWorld(underway, allPicked = false) {
  const { settled, md23 } = legacyFixtures(underway);
  const big = Array.from({ length: 32 }, (_, i) => ({ uid: i === 0 ? "me" : `g${i}`, nick: i === 0 ? LONG_NICK : `${NAMES[i % NAMES.length]} ${Math.floor(i / NAMES.length) + 1}`, since: i + 1 }));
  const s = world({
    fixtures: [...settled, ...md23], cutoff: null,
    leagues: [
      { code: "SPORTS", competitions: ["PL"], members: NAMES.map((n, i) => ({ uid: i === 0 ? "me" : `m${i}`, nick: n, since: i + 1 })).sort((a, b) => (a.uid === "m1" ? -1 : b.uid === "m1" ? 1 : 0)) },
      { code: "FIVEAS", competitions: ["PL"], members: [{ uid: "host5", nick: "Gav", since: 1 }, ...NAMES.slice(0, 8).map((n, i) => ({ uid: i === 0 ? "me" : `f${i}`, nick: i === 0 ? LONG_NICK : n, since: i + 2 }))] },
      { code: "BARAST", competitions: ["PL"], members: [{ uid: "hostb", nick: "Pete", since: 1 }, { uid: "me", nick: "Taff", since: 2 }, { uid: "b2", nick: "Jim", since: 3 }] },
      { code: "SOLOXX", competitions: ["PL"], members: [{ uid: "me", nick: "Taff", since: Date.now() - HOUR }] },
      { code: "BIGTHR", competitions: ["PL"], members: big },
    ],
  });
  await s.refresh();
  const names = { SPORTS: "Sports Media Prem", FIVEAS: "Five-a-side Lads of the Rose & Crown Sunday League", BARAST: "Barasti Prem", SOLOXX: "Just Me FC", BIGTHR: "The Thirty-Two Club" };
  for (const [code, name] of Object.entries(names)) {
    const league = JSON.parse(s.kv.store.get(`league:${code}`));
    s.kv.store.set(`league:${code}`, JSON.stringify({ ...league, name, owner: { SPORTS: "m1", FIVEAS: "host5", BARAST: "hostb", SOLOXX: "me", BIGTHR: "g1" }[code] }));
  }
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: Object.keys(names), recovery: "amber-score-oracle" }));
  // This round's line-ups. Published straight into KV (a postponed game can't
  // be chosen through /league/slate, but one that was chosen and then
  // postponed is exactly what a league lives with).
  const ids = (list) => list.map((n) => md23[n - 1].id);
  const lineups = { SPORTS: [1, 2, 3, 4, 5, 6], FIVEAS: [1, 2, 3, 4, 5, 6, 7, 8, 9], BARAST: [1, 2, 3, 4, 5, 7], SOLOXX: [1, 2, 3, 4], BIGTHR: [1, 2, 3, 4, 5, 6] };
  for (const [code, list] of Object.entries(lineups)) {
    const slate = { status: "published", version: 1, mode: "custom", periodKey: "23", fixtureIds: ids(list), setBy: "x",
      lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds: ids(list), mode: "custom" }],
      ...(code === "BARAST" ? { autoPicked: true } : {}) };
    s.kv.store.set(`custom_slate:${code}:23`, JSON.stringify(slate));
    // The reverse index a publish through /league/slate writes (the reveal planner reads it).
    for (const id of ids(list)) await s.kv.put(`slatefx:${id}:${code}`, JSON.stringify({ period: "23" }), { metadata: { period: "23" } });
    for (const md of [20, 21, 22]) {
      const past = settled.filter((f) => f.matchday === md).map((f) => f.id);
      s.kv.store.set(`custom_slate:${code}:${md}`, JSON.stringify({ ...slate, autoPicked: undefined, periodKey: String(md), fixtureIds: past, versions: [{ version: 1, fixtureIds: past, mode: "custom" }] }));
    }
  }
  // Everyone's picks in the settled rounds (me: no pick on one game in 22).
  const everyone = ["me", ...NAMES.map((_, k) => `m${k}`), ...NAMES.map((_, k) => `f${k}`), "host5", "hostb", "b2", ...big.map((m) => m.uid)];
  for (const [i, f] of settled.entries()) {
    const picks = Object.fromEntries(everyone.map((uid, k) => [uid, { p1: (k + i) % 4, p2: (k * 2 + i) % 3, ts: Date.parse(f.startAt) - HOUR }]));
    if (f.id.includes("-2203-")) delete picks.me;
    s.kv.store.set(`picks:${f.id}`, JSON.stringify(picks));
  }
  // This round: I've picked two; mates have picked some.
  for (const [n, f] of md23.entries()) {
    const picks = {};
    // Saved before each game's kick-off, as every counted pick is.
    const ts = Math.min(Date.now(), Date.parse(f.startAt)) - 2 * HOUR;
    if (n < 2 || (allPicked && n < 6)) picks.me = { p1: [2, 1, 1, 0, 2, 3][n], p2: [1, 1, 0, 0, 2, 1][n], ts };
    everyone.forEach((uid, k) => { if (uid !== "me" && (k * 7 + n * 3) % 5 < 3) picks[uid] = { p1: (k + n) % 3, p2: k % 2, ts }; });
    s.kv.store.set(`picks:${f.id}`, JSON.stringify(picks));
  }
  // The worker's own kick-off job: it reveals the picks for each game that has
  // started, as it does live (what "See mates' picks ›" opens).
  if (underway) {
    for (const f of md23.slice(2, 3)) {
      const kick = Date.parse(f.startAt);
      await s.call(() => planRevealSlots(s.env, kick - 20 * 60e3));   // arms the slot, as the cron does 20 min ahead
      await s.call(() => s.ns.instance(slotName(kick)).alarm());   // seals it at the lock
    }
  }
  return s;
}

async function mixedWorld() {
  const day = 86400e3;
  let t = Date.now() + day;
  while (new Date(t).getUTCDay() !== 2) t += day;                      // the next Tuesday
  const tuesday = new Date(t).toISOString().slice(0, 10);
  const sat = new Date(Date.parse(`${tuesday}T12:00:00Z`) + 4 * day).toISOString().slice(0, 10);
  const sun = new Date(Date.parse(`${tuesday}T12:00:00Z`) + 5 * day).toISOString().slice(0, 10);
  const nextTue = new Date(Date.parse(`${tuesday}T12:00:00Z`) + 7 * day).toISOString().slice(0, 10);
  const weekend = [fx("PL", 14, 1, `${sat}T12:30:00Z`), fx("PL", 14, 2, `${sat}T15:00:00Z`), fx("ELC", 19, 1, `${sat}T15:00:00Z`),
    fx("PL", 14, 3, `${sat}T17:30:00Z`), fx("ELC", 19, 2, `${sun}T14:00:00Z`), fx("PL", 14, 4, `${sun}T16:30:00Z`)];
  const midweek = [fx("PL", 15, 1, `${nextTue}T19:30:00Z`), fx("PL", 15, 2, `${nextTue}T19:45:00Z`), fx("PL", 15, 3, `${nextTue}T20:00:00Z`), fx("PL", 15, 4, `${nextTue}T20:00:00Z`)];
  const members = NAMES.map((n, i) => ({ uid: i === 0 ? "me" : `m${i}`, nick: n, since: i + 1 }));
  const s = world({ fixtures: [...weekend, ...midweek], cutoff: `${tuesday}T00:00:00Z`, leagues: [{ code: "MIXEDX", competitions: ["PL", "ELC"], members }] });
  await s.refresh();
  await s.loop(Date.now());
  const league = JSON.parse(s.kv.store.get("league:MIXEDX"));
  s.kv.store.set("league:MIXEDX", JSON.stringify({ ...league, name: "Sports Media Prem" }));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["MIXEDX"], recovery: "amber-score-oracle" }));
  for (const list of [weekend, midweek]) {
    const r = await s.post("/league/slate", { uid: "me", code: "MIXEDX", period: slotIdForKickoff(Date.parse(list[0].startAt)), mode: "custom", fixtureIds: list.map((f) => f.id) });
    if (r.status !== 200) throw new Error(`mixed slate: ${JSON.stringify(r.body)}`);
  }
  for (const [n, f] of [...weekend, ...midweek].entries()) {
    const picks = {};
    if (n < weekend.length) picks.me = { p1: n % 3, p2: (n + 1) % 2, ts: Date.now() - HOUR };
    members.forEach((m, k) => { if (m.uid !== "me" && (k * 5 + n) % 4 < 2) picks[m.uid] = { p1: 1, p2: 0, ts: Date.now() - HOUR }; });
    s.kv.store.set(`picks:${f.id}`, JSON.stringify(picks));
  }
  return s;
}

const WORLDS = { a: await legacyWorld(false), b: await legacyWorld(true), p: await legacyWorld(true, true), c: await mixedWorld() };
// The worker keeps fixtures in memory for the isolate, so three worlds in one
// process share that cache: whichever world is answering re-primes it first.
let primed = null;
async function prime(scene) {
  if (primed === scene) return;
  await WORLDS[scene].refresh();
  primed = scene;
}
if (process.env.SHOT_PROBE) {
  // Diagnostic: one API answer from one world, printed.
  const [scene, path] = process.env.SHOT_PROBE.split(":");
  const s = WORLDS[scene];
  await prime(scene);
  const r = await s.call(() => worker.fetch(new Request(`https://api.test${path}`), s.env));
  console.log(r.status, await r.text());
  process.exit(0);
}

const device = (active, leagues = ["SPORTS", "FIVEAS", "BARAST", "SOLOXX", "BIGTHR"]) => ({
  prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(leagues),
  prem_oracle_active_league: active, prem_oracle_recovery: "amber-score-oracle", "prem_oracle_recovery_ack:me": "1",
});
const MIX = device("MIXEDX", ["MIXEDX"]);
const FRESH = { prem_oracle_uid: "newbie", prem_oracle_leagues: "[]", "prem_oracle_recovery_ack:newbie": "1" };
const click = (sel) => `document.querySelector(${JSON.stringify(sel)})?.click();`;
const tab = (view) => click(`.bottom-nav [data-view="${view}"]`);
const scrollList = (px) => `document.querySelector(".pk-list")?.scrollTo(0, ${px});`;
const SCENARIOS = {
  "01-league-as-it-stands": { scene: "p", storage: device("SPORTS"), steps: [tab("league")] },
  "02-league-as-it-stands-picks-owed": { scene: "b", storage: device("SPORTS"), steps: [tab("league")] },
  "03-league-settled": { scene: "a", storage: device("SPORTS"), steps: [tab("league")] },
  "04-league-season": { scene: "p", storage: device("SPORTS"), steps: [tab("league"), click('[data-board="season"]')] },
  "05-mypicks-weekend": { scene: "c", storage: MIX, steps: [] },
  "06-mypicks-midweek": { scene: "c", storage: MIX, steps: [click(".round-switch-tab:not(.is-on)")] },
  "07-league-larger-text": { scene: "p", storage: device("SPORTS"), larger: true, steps: [tab("league")] },
  "08-league-settled-larger-text": { scene: "a", storage: device("SPORTS"), larger: true, steps: [tab("league")] },
  "09-league-mates-picks": { scene: "p", storage: device("SPORTS"), steps: [tab("league"), click("[data-see-mates]")] },
};


const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const api = url.pathname.match(/^\/api\/([abcp])(\/.*)$/);
  if (api) {
    const s = WORLDS[api[1]];
    await prime(api[1]);
    const body = await new Promise((r) => { let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => r(b)); });
    const response = await s.call(() => worker.fetch(new Request(`https://api.test${api[2]}${url.search}`,
      { method: req.method, headers: { "content-type": "application/json" }, body: req.method === "POST" ? body : undefined }), s.env));
    res.writeHead(response.status, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(await response.text());
    return;
  }
  if (url.pathname === "/sw.js") { res.writeHead(404); res.end(); return; }
  if (url.pathname.startsWith("/vendor/capacitor/")) { res.writeHead(200, { "content-type": "text/javascript" }); res.end(""); return; }
  if (url.pathname === "/frame") {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#000"><iframe src="/?shot=${encodeURIComponent(url.searchParams.get("shot"))}${url.searchParams.get("q") ? `&${url.searchParams.get("q")}` : ""}" width="390" height="844" style="border:0;display:block"></iframe></body>`);
    return;
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const scenario = SCENARIOS[url.searchParams.get("shot")] || { scene: "a", storage: {}, steps: [] };
    const steps = scenario.steps.map((step, i) => `setTimeout(() => { ${step} }, ${2500 + i * 700});`).join("\n");
    const seed = `<script>localStorage.clear();${Object.entries(scenario.storage).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("")}
      window.PREM_API = location.origin + "/api/${scenario.scene}";
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: {} };
      window.__errors = [];
      window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
      window.addEventListener("error", (e) => { window.__errors.push(e.message); document.title = "ERR " + window.__errors.join(" | "); });
      window.addEventListener("unhandledrejection", (e) => { window.__errors.push("rej " + (e.reason && (e.reason.stack || e.reason.message) || e.reason)); document.title = "ERR " + window.__errors.join(" | "); });</script>${scenario.larger ? "<style>html { font-size: 112%; }</style>" : ""}`;
    const html = readFileSync(join(ROOT, "index.html"), "utf8")
      .replace(/<script>window\.PREM_API[^<]*<\/script>/, "")
      .replace("</head>", `${seed}</head>`)
      .replace("</body>", `<script>window.addEventListener("load", () => { ${steps} });</script></body>`);
    res.writeHead(200, { "content-type": "text/html" });
    res.end(html);
    return;
  }
  const file = join(ROOT, decodeURIComponent(url.pathname));
  if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

if (process.env.SHOT_DIRECT) {
  const target = `http://127.0.0.1:${port}/?shot=${process.env.SHOT_DIRECT}`;
  await new Promise((resolve) => execFile(CHROME, ["--headless=new", "--disable-gpu", `--user-data-dir=${PROFILE}`,
    "--window-size=500,900", `--virtual-time-budget=${Number(process.env.SHOT_BUDGET || 9000)}`, "--dump-dom", target],
    { timeout: 60000, maxBuffer: 1 << 24 }, (error, stdout) => { console.log(stdout.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 3000)); resolve(); }));
  server.close();
  process.exit(0);
}
const ONLY = process.env.SHOTS ? process.env.SHOTS.split(",") : null;
for (const [name, scenario] of Object.entries(SCENARIOS)) {
  if (ONLY && !ONLY.some((p) => name.startsWith(p))) continue;
  const wait = 2500 + scenario.steps.length * 700 + 2500;
  const target = `http://127.0.0.1:${port}/frame?shot=${name}${scenario.query ? `&q=${encodeURIComponent(scenario.query.slice(1))}` : ""}`;
  const file = join(OUT, `${name}.png`);
  await new Promise((resolve, reject) => execFile(CHROME, [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
    `--user-data-dir=${PROFILE}`, "--window-size=600,900", "--force-device-scale-factor=2",
    `--virtual-time-budget=${wait}`, `--screenshot=${file}`, target,
  ], { timeout: 60000 }, (error) => (error ? reject(error) : resolve())));
  execFileSync("sips", ["--cropToHeightWidth", "1688", "780", file], { stdio: "ignore" });
  console.log(`${name}.png`);
}
server.close();
process.exit(0);
