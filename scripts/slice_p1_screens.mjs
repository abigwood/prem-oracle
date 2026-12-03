// v1.10 Slice P1 — screenshots of the real app, in real headless Chrome, 390×844 @2x.
//
//   node scripts/slice_p1_screens.mjs [outDir]          (SHOTS=a,b to pick some)
//
// The Slice F world (scripts/slice_f_screens.mjs), served by the REAL worker
// in-process: Sports Media Prem played 4 games in Matchweek 22 and plays 6 a
// week, the exact case where the admin card used to say "usually pick 4" next
// to "a random 6". The podium cards come from scripts/slice_e_screens.mjs.
//
// Nothing is deployed and nothing leaves the machine.
import http from "node:http";
import { readFileSync, mkdirSync, existsSync, mkdtempSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { join, extname } from "node:path";
import { tmpdir } from "node:os";
import worker from "../worker/src/worker.js";
import { world, fx } from "../worker/test/slots_harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = process.argv[2] || join(ROOT, "docs", "v1.10-sliceP1");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
mkdirSync(OUT, { recursive: true });
const PROFILE = mkdtempSync(join(tmpdir(), "po-shots-p1-"));

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });
const RESULTS = [[2, 1], [1, 1], [0, 2], [3, 1]];

const SMP = ["Kav", "Duey", "Eddie McKie", "Hoops", "Sully", "Rich", "Benaud", "Big Jim", "Mo", "Gaz", "Spence", "Deano", "Wardy", "Biggers"];
// [code, name, members (first owns unless `owner`), slate for 23: null | { n, auto }]
const LEAGUES = [
  ["SPORTS", "Sports Media Prem", ["Taff", ...SMP], null],                       // admin, Week 23 not picked
  ["DRAFTX", "Barasti Prem", ["Taff", "Pete", "Jim", "Lofty", "Spud", "Ollie"], null],   // admin, a draft saved (v1.10 final)
  ["LIVEWK", "Barasti Prem", ["Taff", "Pete", "Jim", "Lofty", "Spud", "Ollie"], { n: 6 }],   // admin, published
  ["AUTOPK", "Thursday Five", ["Taff", "Ash", "Bev", "Cal", "Dot"], { n: 6, auto: true }],    // admin, Prem Oracle picked
  ["OFFICE", "Office Predictor", ["Kav", "Lou", "Taff", "Priya", "Matt"], { n: 6 }],          // a player only
  ["NEWONE", "Five-a-side Lads", ["Taff"], null],                                 // brand new
  ["HANDBF", "Family Cup", ["Dad", "Taff", "Sis", "Mum"], null],                  // before the admin leaves
  ["HANDAF", "Family Cup", ["Dad", "Taff", "Sis", "Mum"], null],                  // after Dad left
  ["INVITE", "Barasti Prem & \"Pals\" <b>FC</b>", ["Kav", "Lou"], { n: 6 }],     // a hostile-looking name, for the preview
];

async function sliceFWorld() {
  const md22 = [1, 2, 3, 4].map((n) => done(fx("PL", 22, n, at(-50 + n * 2)), RESULTS[n - 1]));
  const md23 = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => fx("PL", 23, n, at(40 + n * 2)));
  const uidOf = (code, nick, i) => (nick === "Taff" ? "me" : `${code}-${i}`);
  const leagues = LEAGUES.map(([code, , members]) => ({ code, competitions: ["PL"],
    members: members.map((nick, i) => ({ uid: uidOf(code, nick, i), nick, since: i + 1 })) }));
  const s = world({ fixtures: [...md22, ...md23], cutoff: null, leagues });
  await s.refresh();
  const users = {};
  for (const [code, name, members, slate] of LEAGUES) {
    const league = JSON.parse(s.kv.store.get(`league:${code}`));
    s.kv.store.set(`league:${code}`, JSON.stringify({ ...league, name, weeklyRule: { method: "manual", competitionScope: "PL", count: 6 } }));
    members.forEach((nick, i) => { const u = uidOf(code, nick, i); (users[u] ||= { uid: u, nickname: nick, leagues: [], recovery: `rec-${u}` }).leagues.push(code); });
    const mk = (period, fixtureIds, extra = {}) => ({ status: "published", version: 1, mode: "custom", periodKey: period, fixtureIds, setBy: extra.autoPicked ? null : uidOf(code, members[0], 0),
      lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds, mode: "custom" }], ...extra });
    s.kv.store.set(`custom_slate:${code}:22`, JSON.stringify(mk("22", md22.map((f) => f.id))));
    if (slate) s.kv.store.set(`custom_slate:${code}:23`, JSON.stringify(mk("23", md23.slice(0, slate.n).map((f) => f.id), slate.auto ? { autoPicked: true, ruleSource: "auto-published:fallback-random" } : {})));
  }
  users.me.recovery = "amber-score-oracle";
  // v1.10 final: Barasti Prem's admin has saved (not published) a draft of four.
  const drafted = await s.post("/league/slate", { uid: "me", code: "DRAFTX", period: "23", action: "draft", mode: "custom", fixtureIds: md23.slice(0, 4).map((f) => f.id) });
  if (drafted.status !== 200) throw new Error(`draft: ${JSON.stringify(drafted.body)}`);
  for (const [uid, user] of Object.entries(users)) s.kv.store.set(`user:${uid}`, JSON.stringify(user));
  // Matchweek 22 picks, so tables and seasons have numbers.
  const PICK = [{ 5: [2, 1], 2: [3, 2], 1: [3, 0], 0: [0, 1] }, { 5: [1, 1], 2: [0, 0], 1: [2, 0], 0: [2, 0] }, { 5: [0, 2], 2: [1, 3], 1: [0, 1], 0: [2, 0] }, { 5: [3, 1], 2: [2, 0], 1: [1, 0], 0: [0, 0] }];
  md22.forEach((f, g) => {
    const picks = {};
    for (const uid of Object.keys(users)) { const pts = [5, 2, 1, 0][(uid.length + g) % 4]; picks[uid] = { p1: PICK[g][pts][0], p2: PICK[g][pts][1], ts: Date.parse(f.startAt) - HOUR }; }
    s.kv.store.set(`picks:${f.id}`, JSON.stringify(picks));
  });
  // A couple of Week 23 picks in the live leagues, so "N of M picked" is real.
  const first = md23[0].id;
  s.kv.store.set(`picks:${first}`, JSON.stringify({ "LIVEWK-1": { p1: 1, p2: 0, ts: Date.now() }, "LIVEWK-2": { p1: 2, p2: 2, ts: Date.now() }, "AUTOPK-1": { p1: 0, p2: 1, ts: Date.now() } }));
  // The handover, done by the worker: Dad (the admin) leaves Family Cup (HANDAF).
  const left = await s.post("/league/leave", { uid: "HANDAF-0", code: "HANDAF" });
  if (left.status !== 200) throw new Error(`leave failed: ${JSON.stringify(left.body)}`);
  return s;
}

const WORLDS = { f: await sliceFWorld() };
let primed = null;
async function prime(scene) {
  if (primed === scene) return;
  await WORLDS[scene].refresh();
  primed = scene;
}

const CODES = LEAGUES.map((l) => l[0]).filter((c) => c !== "HANDAF" && c !== "INVITE");
const device = (active, codes = CODES) => ({
  prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(codes),
  prem_oracle_active_league: active, prem_oracle_recovery: "amber-score-oracle", "prem_oracle_recovery_ack:me": "1",
});
const click = (sel) => `document.querySelector(${JSON.stringify(sel)})?.click();`;
const tab = (view) => click(`.bottom-nav [data-view="${view}"]`);
const set = (sel, value) => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el) el.value = ${JSON.stringify(value)}; })();`;
const qp = [click('[data-qp-step="0"][data-qp-delta="1"]'), click('[data-qp-step="1"][data-qp-delta="1"]'), click("[data-qp-save]"), ""];

const ASKED = { "prem_oracle_notify_ask:me": "shown", "prem_oracle_notify_ask:declined:me": "1" };
const SCENARIOS = {
  "01-admin-tab": { storage: device("SPORTS"), steps: [tab("league")] },
  "12-admin-tab-saved-draft": { storage: device("DRAFTX"), steps: [tab("league")] },
  "02-admin-picker": { storage: device("SPORTS"), steps: [tab("league"), click(".admin-pick-d")] },
  "03-profile-alerts": { storage: device("SPORTS"), permission: "granted", steps: [click("#profileButton"), "document.querySelector('#matchdayAlerts')?.scrollIntoView()"] },
  "04-profile-alerts-championship-off": { storage: { ...device("SPORTS"), prem_oracle_muted_competitions: JSON.stringify(["ELC"]) }, permission: "granted",
    steps: [click("#profileButton"), "document.querySelector('#matchdayAlerts')?.scrollIntoView()"] },
  "05-profile-alerts-notifications-off": { storage: device("SPORTS"), permission: "denied", steps: [click("#profileButton"), "document.querySelector('#matchdayAlerts')?.scrollIntoView()"] },
  "06-second-ask": { storage: { ...device("SPORTS"), ...ASKED }, permission: "prompt", steps: [tab("results"), click("[data-round-complete]"), "", ""] },
  "07-second-ask-after-not-now": { storage: { ...device("SPORTS"), ...ASKED }, permission: "prompt",
    steps: [tab("results"), click("[data-round-complete]"), "", "", click("[data-notify-later]"), click("[data-round-complete-close]"), click("[data-round-complete]"), "", ""] },
};

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const api = url.pathname.match(/^\/api\/(f)(\/.*)$/);
  if (api) {
    const s = WORLDS[api[1]];
    await prime(api[1]);
    const body = await new Promise((r) => { let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => r(b)); });
    const response = await s.call(() => worker.fetch(new Request(`https://api.test${api[2]}${url.search}`,
      { method: req.method, headers: { "content-type": "application/json" }, body: req.method === "POST" ? body : undefined }), s.env));
    res.writeHead(response.status, { "content-type": response.headers.get("content-type") || "application/json", "access-control-allow-origin": "*" });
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
    const scenario = SCENARIOS[url.searchParams.get("shot")] || { storage: {}, steps: [] };
    const steps = scenario.steps.map((step, i) => `setTimeout(() => { ${step} }, ${2500 + i * 700});`).join("\n");
    const perm = scenario.permission ? `
      const __perm = { v: ${JSON.stringify(scenario.permission)} };
      window.Capacitor.Plugins.PushNotifications = {
        addListener: async () => ({ remove() {} }), checkPermissions: async () => ({ receive: __perm.v }),
        requestPermissions: async () => { __perm.v = "granted"; return { receive: "granted" }; }, register: async () => {} };` : "";
    const seed = `<script>localStorage.clear();${Object.entries(scenario.storage).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("")}
      window.PREM_API = location.origin + "/api/f";
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: {} };${perm}
      window.__errors = [];
      window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
      window.addEventListener("error", (e) => { window.__errors.push(e.message); document.title = "ERR " + window.__errors.join(" | "); });</script>`;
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

const shoot = (target, file, wait) => new Promise((resolve, reject) => execFile(CHROME, [
  "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
  `--user-data-dir=${PROFILE}`, "--window-size=600,900", "--force-device-scale-factor=2",
  `--virtual-time-budget=${wait}`, `--screenshot=${file}`, target,
], { timeout: 90000 }, (error) => (error ? reject(error) : resolve())));

if (process.env.SHOT_DIRECT) {
  const name = process.env.SHOT_DIRECT;
  const sc = SCENARIOS[name];
  const target = `http://127.0.0.1:${port}/?shot=${name}${sc.query ? `&${sc.query.slice(1)}` : ""}`;
  await new Promise((resolve) => execFile(CHROME, ["--headless=new", "--disable-gpu", `--user-data-dir=${PROFILE}`, "--window-size=500,900",
    `--virtual-time-budget=${2500 + sc.steps.length * 700 + 2500}`, "--dump-dom", target], { timeout: 90000, maxBuffer: 1 << 24 },
    (e, out) => { console.log((/<title>([^<]*)<\/title>/.exec(out) || [])[1]); resolve(); }));
  server.close();
  process.exit(0);
}
const ONLY = process.env.SHOTS ? process.env.SHOTS.split(",") : null;
for (const [name, scenario] of Object.entries(SCENARIOS)) {
  if (ONLY && !ONLY.some((p) => name.startsWith(p))) continue;
  const wait = 2500 + scenario.steps.length * 700 + 2500;
  const file = join(OUT, `${name}.png`);
  const target = `http://127.0.0.1:${port}/frame?shot=${name}${scenario.query ? `&q=${encodeURIComponent(scenario.query.slice(1))}` : ""}`;
  await shoot(target, file, wait);
  execFileSync("sips", ["--cropToHeightWidth", "1688", "780", file], { stdio: "ignore" });
  console.log(`${name}.png`);
}
server.close();
process.exit(0);
