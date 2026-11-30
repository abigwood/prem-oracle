// v1.10 Slice C — screenshots of the real app, in real headless Chrome.
//
//   node scripts/slice_c_screens.mjs [outDir]
//
// Serves this checkout's index.html/app.js/styles.css and, under /api, the
// REAL worker in-process (worker/test/slots_harness world: KV, Durable
// Objects, a fixture feed relative to now). Each scenario seeds the device's
// storage, loads the app at iPhone size and performs the taps a person would,
// then Chrome (already on this machine) writes the PNG. Nothing is deployed
// and nothing leaves the machine.
import http from "node:http";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, extname } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync } from "node:fs";
import worker from "../worker/src/worker.js";
import { world, fx } from "../worker/test/slots_harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = process.argv[2] || join(ROOT, "docs", "v1.10-sliceC");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
mkdirSync(OUT, { recursive: true });
// Chrome's throwaway profile lives outside the output folder.
const PROFILE = mkdtempSync(join(tmpdir(), "po-shots-"));

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });
const md22 = [fx("PL", 22, 1, at(-50)), fx("PL", 22, 2, at(-48)), fx("PL", 22, 3, at(-46))].map((f, i) => done(f, [[2, 1], [1, 1], [0, 2]][i]));
const md23 = [1, 2, 3, 4, 5, 6].map((n) => fx("PL", 23, n, at(20 + n * 2)));
const NAMES = ["Taff", "Biggers", "Kav", "Benaud", "Ash", "Robbo", "Mags", "Deano", "Jonno", "Stevie", "Gaz", "Tommo", "Rich", "Lee", "Si"];
const s = world({
  fixtures: [...md22, ...md23], cutoff: null,
  leagues: [
    { code: "SPORTS", competitions: ["PL"], members: NAMES.map((n, i) => ({ uid: i === 0 ? "me" : `m${i}`, nick: n, since: i + 1 })) },
    { code: "FIVEAS", competitions: ["PL"], members: [{ uid: "host5", nick: "Gav", since: 1 }, ...NAMES.slice(0, 8).map((n, i) => ({ uid: i === 0 ? "me" : `f${i}`, nick: n, since: i + 2 }))] },
    { code: "BARAST", competitions: ["PL"], members: [{ uid: "hostb", nick: "Pete", since: 1 }, { uid: "me", nick: "Taff", since: 2 }, { uid: "b2", nick: "Jim", since: 3 }] },
    { code: "INVITE", competitions: ["PL"], members: [{ uid: "hosti", nick: "Dave", since: 1 }] },
  ],
});
const LEAGUE_NAMES = { SPORTS: "Sports Media Prem", FIVEAS: "Five-a-side Lads of the Rose & Crown Sunday League", BARAST: "Barasti Prem", INVITE: "Sports Media Prem II" };
await s.refresh();
for (const [code, name] of Object.entries(LEAGUE_NAMES)) {
  const league = JSON.parse(s.kv.store.get(`league:${code}`));
  s.kv.store.set(`league:${code}`, JSON.stringify({ ...league, name }));
}
s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: ["SPORTS", "FIVEAS", "BARAST"], recovery: "amber-score-oracle" }));
const owners = { SPORTS: "me", FIVEAS: "host5", BARAST: "hostb" };
for (const [code, owner] of Object.entries(owners)) {
  await s.post("/league/slate", { uid: owner, code, period: "23", mode: "custom", fixtureIds: md23.map((f) => f.id) });
  const slate = JSON.parse(s.kv.store.get(`custom_slate:${code}:23`));
  // Last week, published and settled (picks from everyone).
  s.kv.store.set(`custom_slate:${code}:22`, JSON.stringify({ ...slate, periodKey: "22", fixtureIds: md22.map((f) => f.id),
    versions: [{ version: 1, fixtureIds: md22.map((f) => f.id), mode: "custom" }] }));
}
for (const [i, f] of md22.entries()) {
  const picks = Object.fromEntries(["me", ...NAMES.map((_, k) => `m${k}`), ...NAMES.map((_, k) => `f${k}`), "host5", "hostb", "b2"]
    .map((uid, k) => [uid, { p1: (k + i) % 3, p2: (k * 2 + i) % 3, ts: Date.parse(f.startAt) - HOUR }]));
  s.kv.store.set(`picks:${f.id}`, JSON.stringify(picks));
}
// This week: two of six picked (SPORTS and FIVEAS still owed; BARAST — four of six — too).
for (const f of md23.slice(0, 2)) s.kv.store.set(`picks:${f.id}`, JSON.stringify({ me: { p1: 2, p2: 1, ts: Date.now() - HOUR } }));

const DEVICE = { prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["SPORTS", "FIVEAS", "BARAST"]),
  prem_oracle_active_league: "SPORTS", prem_oracle_recovery: "amber-score-oracle", "prem_oracle_recovery_ack:me": "1" };
const FRESH = { prem_oracle_uid: "newbie", prem_oracle_leagues: "[]" };
const click = (sel) => `document.querySelector(${JSON.stringify(sel)})?.click();`;
const SCENARIOS = {
  "01-header-league": { storage: DEVICE, steps: [click('.bottom-nav [data-view="league"]')] },
  "02-header-mypicks": { storage: DEVICE, steps: [] },
  "03-header-results": { storage: DEVICE, steps: [click('.bottom-nav [data-view="results"]')] },
  "04-header-rules": { storage: DEVICE, steps: [click('.bottom-nav [data-view="rules"]')] },
  "05-my-leagues-sheet": { storage: DEVICE, steps: [click("[data-open-leagues]")] },
  "06-join-nickname": { storage: FRESH, query: "?league=SPORTS", steps: [] },
  "07-quick-pick": { storage: FRESH, query: "?league=SPORTS", steps: [
    `document.getElementById("joinDisplayName").value = "Newbie";`, click("#joinSubmit"), "",
    click('[data-qp-step="0"][data-qp-delta="1"]'), click('[data-qp-step="0"][data-qp-delta="1"]'), click('[data-qp-step="1"][data-qp-delta="1"]')] },
  "08-offline-bar": { storage: DEVICE, steps: [click('.bottom-nav [data-view="league"]'), `window.dispatchEvent(new Event("offline"));`] },
  "09-larger-text-mypicks": { storage: DEVICE, larger: true, steps: [] },
  "10-larger-text-sheet": { storage: DEVICE, larger: true, steps: [click("[data-open-leagues]")] },
};

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname.startsWith("/api/")) {
    const body = await new Promise((r) => { let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => r(b)); });
    const response = await s.call(() => worker.fetch(new Request(`https://api.test${url.pathname.slice(4)}${url.search}`,
      { method: req.method, headers: { "content-type": "application/json" }, body: req.method === "POST" ? body : undefined }), s.env));
    res.writeHead(response.status, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(await response.text());
    return;
  }
  // No service worker: every shot is this checkout, fresh.
  if (url.pathname === "/sw.js") { res.writeHead(404); res.end(); return; }
  // The iOS shell: native plugins absent (no prompts, no web install notice).
  if (url.pathname.startsWith("/vendor/capacitor/")) { res.writeHead(200, { "content-type": "text/javascript" }); res.end(""); return; }
  // Chrome will not make a window narrower than ~500px, so the phone is a
  // 390×844 frame inside it, and the PNG is cropped to the frame.
  if (url.pathname === "/frame") {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#000"><iframe src="/?shot=${encodeURIComponent(url.searchParams.get("shot"))}${url.searchParams.get("q") ? `&${url.searchParams.get("q")}` : ""}" width="390" height="844" style="border:0;display:block"></iframe></body>`);
    return;
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const scenario = SCENARIOS[url.searchParams.get("shot")] || { storage: {}, steps: [] };
    const steps = scenario.steps.map((step, i) => `setTimeout(() => { ${step} }, ${2500 + i * 700});`).join("\n");
    const seed = `<script>localStorage.clear();${Object.entries(scenario.storage).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("")}
      window.PREM_API = location.origin + "/api";
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: {} };
      window.__errors = [];
      // Headless Chrome under --virtual-time-budget never runs animation
      // frames (measured: a frame requested after 1 s never fired), and a tab
      // tap waits for one before it builds the screen. Frames become 16 ms
      // timers HERE ONLY; on a phone, and in the JSDOM boot tests, they are real.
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
  // Diagnostic: the scenario straight in the window, DOM dumped, no frame.
  const { execFile } = await import("node:child_process");
  const target = `http://127.0.0.1:${port}/?shot=${process.env.SHOT_DIRECT}`;
  await new Promise((resolve) => execFile(CHROME, ["--headless=new", "--disable-gpu", `--user-data-dir=${PROFILE}`,
    "--window-size=500,900", `--virtual-time-budget=${Number(process.env.SHOT_BUDGET || 9000)}`, "--dump-dom", target],
    { timeout: 60000, maxBuffer: 1 << 24 }, (error, stdout) => { console.log(stdout.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 1500)); resolve(); }));
  server.close();
  process.exit(0);
}
const ONLY = process.env.SHOTS ? process.env.SHOTS.split(",") : null;
for (const [name, scenario] of Object.entries(SCENARIOS)) {
  if (ONLY && !ONLY.includes(name)) continue;
  const wait = Number(process.env.SHOT_BUDGET || 0) || (2500 + scenario.steps.length * 700 + 2500);
  const target = `http://127.0.0.1:${port}/frame?shot=${name}${scenario.query ? `&q=${encodeURIComponent(scenario.query.slice(1))}` : ""}`;
  const file = join(OUT, `${name}.png`);
  await new Promise((resolve, reject) => {
    // execFile is synchronous; run it in a child so this server keeps answering.
    import("node:child_process").then(({ execFile }) => execFile(CHROME, [
      "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
      `--user-data-dir=${PROFILE}`, "--window-size=600,900", "--force-device-scale-factor=2",
      `--virtual-time-budget=${wait}`, `--screenshot=${file}`, target,
    ], { timeout: 60000 }, (error) => (error ? reject(error) : resolve())));
  });
  // The frame is centred in the window, and sips crops about the centre.
  execFileSync("sips", ["--cropToHeightWidth", "1688", "780", file], { stdio: "ignore" });
  console.log(`${name}.png`);
}
server.close();
process.exit(0);
