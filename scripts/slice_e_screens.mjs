// v1.10 Slice E — screenshots of the real app, in real headless Chrome, 390×844 @2x.
//
//   node scripts/slice_e_screens.mjs [outDir]          (SHOTS=a,b to pick some)
//
// Serves this checkout's index.html/app.js/styles.css and, under /api/e, the
// REAL worker in-process over one local world (worker/test/slots_harness:
// shimmed KV, Durable Objects on SQLite, a fixture feed relative to now):
// Matchweek 22 settled over four games, Matchweek 23 open and not started, and
// seven leagues whose Matchweek 22 tables were chosen for the Slice E scenes.
//
// Nothing is deployed and nothing leaves the machine.
import http from "node:http";
import { readFileSync, mkdirSync, existsSync, mkdtempSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { join, extname } from "node:path";
import { tmpdir } from "node:os";
import worker from "../worker/src/worker.js";
import { world, fx } from "../worker/test/slots_harness.mjs";
import { slotIdForKickoff } from "../worker/src/rounds.js";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = process.argv[2] || join(ROOT, "docs", "v1.10-sliceE");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
mkdirSync(OUT, { recursive: true });
const PROFILE = mkdtempSync(join(tmpdir(), "po-shots-e-"));

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });
const NAMES = ["Taff", "Biggers", "Kav", "Duey", "Eddie McKie", "Hoops", "Sully", "Rich", "Benaud", "Big Jim", "Mo", "Gaz", "Spence", "Deano", "Wardy"];
const LONG_NICK = "Taff the Unbelievably Long-Named Striker";

// Matchweek 22's four results, and a pick for each points value on each game.
const RESULTS = [[2, 1], [1, 1], [0, 2], [3, 1]];
const PICK = [
  { 5: [2, 1], 2: [3, 2], 1: [3, 0], 0: [0, 1] },
  { 5: [1, 1], 2: [0, 0], 1: [2, 0], 0: [2, 0] },   // a draw has no 1-pointer
  { 5: [0, 2], 2: [1, 3], 1: [0, 1], 0: [2, 0] },
  { 5: [3, 1], 2: [2, 0], 1: [1, 0], 0: [0, 0] },
];
// Me, everywhere: 🎯 game 1, 2 + 2 + 1 = 10 points, 1 exact.
const ME = [5, 2, 2, 1];

/** Points on each of `games` (1-based) adding to `total`, with the fewest 5s from `exact` up. */
function vectorFor(total, exact, games) {
  const options = (g) => (g === 2 ? [0, 2, 5] : [0, 1, 2, 5]);
  const walk = (k, left, fives) => {
    if (k === games.length) return left === 0 && fives === 0 ? [] : null;
    for (const p of options(games[k])) {
      if (p > left || (p === 5 && !fives)) continue;
      const rest = walk(k + 1, left - p, fives - (p === 5 ? 1 : 0));
      if (rest) return [p, ...rest];
    }
    return null;
  };
  // At least `exact` 5s: a high total may need more.
  let v = null;
  for (let e = exact; e <= games.length && !v; e++) v = walk(0, total, e);
  if (!v) throw new Error(`can't make ${total} with ${exact} exact over ${games}`);
  const spread = [0, 0, 0, 0];
  games.forEach((g, k) => { spread[g - 1] = v[k]; });
  return spread;
}

const LONG = ["Bartholomew Fitzwilliam-Smythe", "Kieran 'The Oracle' O'Shaughnessy-Delaney", "Robbo", "Gav", "Big Steve from Accounts", "Deano", "Wardy", "Sully", "Rich", "Mo", "Gaz", "Spence", "Hoops", "Duey", "Kav", "Eddie McKie", "Benaud", "Big Jim", "Pete", "Jonno", "Macca"];
// [code, name, members as [nick, total, exacts], slate games (1-based)]
const LEAGUES = [
  ["SPORTS", "Sports Media Prem", [["Biggers", 17, 2], ["Kav", 15, 1], ["Duey", 14, 1], ["Eddie McKie", 12, 1], ["Hoops", 11, 0], ["Sully", 9, 0], ["Rich", 8, 0], ["Benaud", 8, 0], ["Big Jim", 7, 0], ["Mo", 6, 0], ["Gaz", 5, 0], ["Spence", 4, 0], ["Deano", 2, 0], ["Wardy", 0, 0]], [1, 2, 3, 4]],
  ["FAMILY", "Family Cup", [["Dad", 9, 1], ["Sis", 7, 0], ["Mum", 4, 0], ["Gran", 2, 0]], [1, 2, 3, 4]],
  ["FIVEAS", "Five-a-side Lads of the Rose & Crown Sunday League", LONG.map((n, i) => [n, [16, 14, 13, 13, 12, 11, 11, 9, 9, 8, 8, 7, 6, 6, 5, 4, 4, 3, 2, 2, 0][i], i < 3 ? 1 : 0]), [1, 2, 3, 4]],
  ["TIETWO", "Barasti Prem", [["Pete", 12, 1], ["Jim", 12, 1], ["Lofty", 8, 0], ["Spud", 6, 0]], [1, 2, 3, 4]],
  ["TIEFOR", "Office Sweepstake", [["Benaud", 12, 1], ["Sully", 12, 1], ["Rich", 12, 1], ["Mo", 12, 1], ["Gaz", 11, 1], ["Deano", 4, 0], ["Wardy", 2, 0]], [1, 2, 3, 4]],
  // E2: a tie for 2nd. Taff (10) is 4th, so the server awards no bronze.
  ["TIE2ND", "Thursday Five", [["Ash", 14, 2], ["Bev", 11, 1], ["Cal", 11, 1], ["Dot", 9, 0]], [1, 2, 3, 4]],
  ["DUOXXX", "Me & Dad", [["Dad", 6, 0]], [1, 2, 3, 4]],
  // Games 2-4 only: my exact game isn't in it, and nobody else is exact either.
  ["NOEXAC", "Sunday Six", [["Lofty", 6, 0], ["Spud", 4, 0], ["Ollie", 5, 0], ["Wes", 2, 0], ["Kenny", 0, 0]], [2, 3, 4]],
];

async function sliceEWorld() {
  const md22 = [1, 2, 3, 4].map((n) => done(fx("PL", 22, n, at(-50 + n * 2)), RESULTS[n - 1]));
  const md23 = [1, 2, 3, 4, 5, 6].map((n) => fx("PL", 23, n, at(30 + n * 2)));
  const leagues = LEAGUES.map(([code, , members]) => ({ code, competitions: ["PL"],
    members: [{ uid: "me", nick: "Taff", since: 1 }, ...members.map(([nick], i) => ({ uid: `${code}-${i}`, nick, since: i + 2 }))] }));
  const s = world({ fixtures: [...md22, ...md23], cutoff: null, leagues });
  await s.refresh();
  const picks = new Map(md22.map((f) => [f.id, {}]));
  const ts = (f) => Date.parse(f.startAt) - HOUR;
  for (const [code, name, members, games] of LEAGUES) {
    const league = JSON.parse(s.kv.store.get(`league:${code}`));
    s.kv.store.set(`league:${code}`, JSON.stringify({ ...league, name, owner: code === "DUOXXX" ? "me" : `${code}-0` }));
    const ids = (list, md) => list.map((n) => md[n - 1].id);
    const slate = (period, fixtureIds) => ({ status: "published", version: 1, mode: "custom", periodKey: period, fixtureIds, setBy: "x",
      lockedAt: new Date().toISOString(), versions: [{ version: 1, fixtureIds, mode: "custom" }] });
    s.kv.store.set(`custom_slate:${code}:22`, JSON.stringify(slate("22", ids(games, md22))));
    s.kv.store.set(`custom_slate:${code}:23`, JSON.stringify(slate("23", ids([1, 2, 3, 4, 5, 6], md23))));
    members.forEach(([nick, total, exact], i) => {
      const spread = vectorFor(total, exact, games);
      md22.forEach((f, g) => { picks.get(f.id)[`${code}-${i}`] = { p1: PICK[g][spread[g]][0], p2: PICK[g][spread[g]][1], ts: ts(f) }; });
    });
  }
  md22.forEach((f, g) => { picks.get(f.id).me = { p1: PICK[g][ME[g]][0], p2: PICK[g][ME[g]][1], ts: ts(f) }; });
  // Mates' sheet (Sports Media Prem, game 1): a 5, a 2, a 1 and a 0 side by side.
  for (const [i, pts] of [[3, 2], [4, 1], [5, 0]]) {
    const m = picks.get(md22[0].id)[`SPORTS-${i}`];
    if (m) Object.assign(m, { p1: PICK[0][pts][0], p2: PICK[0][pts][1] });
  }
  for (const [id, p] of picks) s.kv.store.set(`picks:${id}`, JSON.stringify(p));
  s.kv.store.set("user:me", JSON.stringify({ uid: "me", nickname: "Taff", leagues: LEAGUES.map((l) => l[0]), recovery: "amber-score-oracle" }));
  s.md22 = md22;
  return s;
}

const WORLDS = { e: await sliceEWorld() };
let primed = null;
async function prime(scene) {
  if (primed === scene) return;
  await WORLDS[scene].refresh();
  primed = scene;
}
if (process.env.SHOT_PROBE) {
  const [scene, path] = process.env.SHOT_PROBE.split(":");
  const s = WORLDS[scene];
  await prime(scene);
  const r = await s.call(() => worker.fetch(new Request(`https://api.test${path}`), s.env));
  console.log(r.status, await r.text());
  process.exit(0);
}

const CODES = LEAGUES.map((l) => l[0]);
const device = (active) => ({
  prem_oracle_uid: "me", prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(CODES),
  prem_oracle_active_league: active, prem_oracle_recovery: "amber-score-oracle", "prem_oracle_recovery_ack:me": "1",
});
const FRESH = { prem_oracle_uid: "newbie", prem_oracle_leagues: "[]", "prem_oracle_recovery_ack:newbie": "1" };
const click = (sel) => `document.querySelector(${JSON.stringify(sel)})?.click();`;
const tab = (view) => click(`.bottom-nav [data-view="${view}"]`);
// A shared image is shown full screen instead of going to the share sheet.
const SHOW_CARD = `window.__showCard = (b64) => { const o = document.createElement("div"); o.style.cssText = "position:fixed;inset:0;z-index:99999;background:#111;display:flex;align-items:center;justify-content:center";
  const i = new Image(); i.src = "data:image/png;base64," + b64; i.style.cssText = "max-width:100%;max-height:100%"; o.append(i); document.body.append(o); };
  window.shareCardFile = (pages) => window.__showCard(pages[0].base64);`;
// The picks card, drawn from this league's own Matchweek 22 reveal for its first game.
const PICKS_CARD = (code) => `(() => { const st = leagueStateFor("${code}"); const r = cachedRoundState("${code}", "22"); const e = r.reveal[0]; const f = fixtureById(e.id);
  const all = (e.picks || []).map((p) => ({ nick: p.nick, you: p.uid === "me", p1: p.p1, p2: p.p2, noPick: p.p1 == null }));
  all.sort((a, b) => (b.you - a.you) || a.nick.localeCompare(b.nick));
  const c = drawRevealCard({ league: { name: st.name, code: "${code}", weekLabel: "Matchweek 22" }, fixture: { id: e.id, player1: f.player1, player2: f.player2, rows: all.slice(0, 8), more: Math.max(0, all.length - 8) } });
  window.__showCard(c.toDataURL("image/png").split(",")[1]); })();`;
const complete = [tab("results"), "", "", click("[data-round-complete]")];
const SCENARIOS = {
  "01-podium-card-sports": { scene: "e", storage: device("SPORTS"), steps: [SHOW_CARD, ...complete, click("[data-share-podium]")] },
  "02-podium-card-family": { scene: "e", storage: device("FAMILY"), steps: [SHOW_CARD, ...complete, click("[data-share-podium]")] },
  "03-podium-card-long-names": { scene: "e", storage: device("FIVEAS"), steps: [SHOW_CARD, ...complete, click("[data-share-podium]")] },
  "04-picks-card-sports": { scene: "e", storage: device("SPORTS"), steps: [SHOW_CARD, tab("results"), "", "", PICKS_CARD("SPORTS")] },
  "05-picks-card-family": { scene: "e", storage: device("FAMILY"), steps: [SHOW_CARD, tab("results"), "", "", PICKS_CARD("FAMILY")] },
  "06-picks-card-long-names": { scene: "e", storage: device("FIVEAS"), steps: [SHOW_CARD, tab("results"), "", "", PICKS_CARD("FIVEAS")] },
  "07-week-complete": { scene: "e", storage: device("SPORTS"), steps: complete },
  "08-week-complete-won": { scene: "e", storage: device("FAMILY"), steps: complete },
  "09-week-complete-long-names": { scene: "e", storage: device("FIVEAS"), steps: complete },
  "10-tie-2-way": { scene: "e", storage: device("TIETWO"), steps: complete },
  "11-tie-4-way": { scene: "e", storage: device("TIEFOR"), steps: complete },
  "12-tie-4-way-list": { scene: "e", storage: device("TIEFOR"), steps: [...complete, click("[data-podium-all]")] },
  "13-tie-4-way-card": { scene: "e", storage: device("TIEFOR"), steps: [SHOW_CARD, ...complete, click("[data-share-podium]")] },
  "14-2-player-league": { scene: "e", storage: device("DUOXXX"), steps: complete },
  "15-2-player-card": { scene: "e", storage: device("DUOXXX"), steps: [SHOW_CARD, ...complete, click("[data-share-podium]")] },
  "16-mates-sheet-5-2-1-0": { scene: "e", storage: device("SPORTS"), steps: [tab("results"), "", "", click("[data-results-game]")] },
  "17-results-badges": { scene: "e", storage: device("SPORTS"), steps: [tab("results")] },
  "18-no-exact-results": { scene: "e", storage: device("NOEXAC"), steps: [tab("results")] },
  "19-no-exact-sheet": { scene: "e", storage: device("NOEXAC"), steps: [tab("results"), "", "", click("[data-results-game]")] },
  "20-no-exact-week-complete": { scene: "e", storage: device("NOEXAC"), steps: complete },
  "21-rules": { scene: "e", storage: device("SPORTS"), steps: [tab("rules")] },
  "22-empty-week-table": { scene: "e", storage: device("SPORTS"), steps: [tab("league")] },
  "23-invite-how-it-works": { scene: "e", storage: FRESH, query: "?league=SPORTS", steps: [] },
  "24-quick-pick-hint": { scene: "e", storage: FRESH, query: "?league=FAMILY", steps: [
    `document.getElementById("joinDisplayName").value = "Newbie";`, click("#joinSubmit")] },
  "25-profile-exact": { scene: "e", storage: device("SPORTS"), steps: [click("#profileButton")] },
  "26-larger-text-week-complete": { scene: "e", storage: device("TIEFOR"), larger: true, steps: complete },
  "27-larger-text-rules": { scene: "e", storage: device("SPORTS"), larger: true, steps: [tab("rules")] },
  // E2 (node scripts/slice_e_screens.mjs docs/v1.10-sliceE2 with SHOTS=e2-): medal places only.
  "e2-01-tie-4-way": { scene: "e", storage: device("TIEFOR"), steps: complete },
  "e2-02-tie-4-way-card": { scene: "e", storage: device("TIEFOR"), steps: [SHOW_CARD, ...complete, click("[data-share-podium]")] },
  "e2-03-tie-4-way-list": { scene: "e", storage: device("TIEFOR"), steps: [...complete, click("[data-podium-all]")] },
  "e2-04-tie-2-way": { scene: "e", storage: device("TIETWO"), steps: complete },
  "e2-05-tie-2-way-card": { scene: "e", storage: device("TIETWO"), steps: [SHOW_CARD, ...complete, click("[data-share-podium]")] },
  "e2-06-tie-for-2nd": { scene: "e", storage: device("TIE2ND"), steps: complete },
  "e2-07-tie-for-2nd-card": { scene: "e", storage: device("TIE2ND"), steps: [SHOW_CARD, ...complete, click("[data-share-podium]")] },
  "e2-08-no-exact-sheet": { scene: "e", storage: device("NOEXAC"), steps: [tab("results"), "", "", click("[data-results-game]")] },
  "e2-09-rules": { scene: "e", storage: device("SPORTS"), steps: [tab("rules")] },
  "e2-10-2-player-league": { scene: "e", storage: device("DUOXXX"), steps: complete },
};

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const api = url.pathname.match(/^\/api\/(e)(\/.*)$/);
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
    const scenario = SCENARIOS[url.searchParams.get("shot")] || { scene: "e", storage: {}, steps: [] };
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
