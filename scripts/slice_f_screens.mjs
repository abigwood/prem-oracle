// v1.10 Slice F — screenshots of the real app, in real headless Chrome, 390×844 @2x.
//
//   node scripts/slice_f_screens.mjs [outDir]          (SHOTS=a,b to pick some)
//
// Serves this checkout's index.html/app.js/styles.css and, under /api/f, the
// REAL worker in-process over one local world (worker/test/slots_harness:
// shimmed KV, Durable Objects on SQLite, a fixture feed relative to now):
// Matchweek 22 settled, Matchweek 23 open (first kick-off ~40 hours out), and
// leagues set up for the admin flow, a brand-new league, the admin-left
// handover and the invite preview. Nothing is deployed; nothing leaves the machine.
import http from "node:http";
import { readFileSync, mkdirSync, existsSync, mkdtempSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { join, extname } from "node:path";
import { tmpdir } from "node:os";
import worker from "../worker/src/worker.js";
import { world, fx } from "../worker/test/slots_harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const OUT = process.argv[2] || join(ROOT, "docs", "v1.10-sliceF");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
mkdirSync(OUT, { recursive: true });
const PROFILE = mkdtempSync(join(tmpdir(), "po-shots-f-"));

const HOUR = 3600e3;
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const done = (f, result) => ({ ...f, status: "complete", result });
const RESULTS = [[2, 1], [1, 1], [0, 2], [3, 1]];

const SMP = ["Kav", "Duey", "Eddie McKie", "Hoops", "Sully", "Rich", "Benaud", "Big Jim", "Mo", "Gaz", "Spence", "Deano", "Wardy", "Biggers"];
// [code, name, members (first owns unless `owner`), slate for 23: null | { n, auto }]
const LEAGUES = [
  ["SPORTS", "Sports Media Prem", ["Taff", ...SMP], null],                       // admin, Week 23 not picked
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

const SCENARIOS = {
  "01-admin-tab": { storage: device("SPORTS"), steps: [tab("league")] },
  "02-admin-switcher": { storage: device("SPORTS"), steps: [tab("league"), click("[data-open-leagues]")] },
  "03-player-league-no-admin": { storage: device("OFFICE"), steps: [tab("league")] },
  "04-picker": { storage: device("SPORTS"), steps: [tab("league"), click(".admin-pick-d")] },
  "05-picker-surprise": { storage: device("SPORTS"), steps: [tab("league"), click(".admin-pick-d"), click("[data-picker-surprise]")] },
  "06-picker-publish-confirm": { storage: device("SPORTS"), steps: [tab("league"), click(".admin-pick-d"), click("[data-picker-surprise]"), click("[data-picker-set]")] },
  "07-league-week-live-cta": { storage: device("LIVEWK"), steps: [tab("league")] },
  "08-week-live": { storage: device("LIVEWK"), steps: [tab("league"), click("[data-admin-live]")] },
  "09-week-live-auto-picked": { storage: device("AUTOPK"), steps: [tab("league"), click("[data-admin-live]")] },
  "10-week-live-whos-in": { storage: device("LIVEWK"), steps: [tab("league"), click("[data-admin-live]"), click(".admin-live-d2 [data-whos-in]")] },
  "11-brand-new-league": { storage: device("NEWONE"), steps: [tab("league")] },
  "12-create-step-1": { storage: device("OFFICE"), steps: [tab("league"), click("[data-create-own]"), click("[data-wizard-open]"), set("[data-wizard-name]", "Sunday Six")] },
  "13-create-step-2": { storage: device("OFFICE"), steps: [tab("league"), click("[data-create-own]"), click("[data-wizard-open]"), set("[data-wizard-name]", "Sunday Six"), click("[data-wizard-next]")] },
  "14-recovery-popup-create": { storage: device("OFFICE"), steps: [tab("league"), click("[data-create-own]"), click("[data-wizard-open]"), set("[data-wizard-name]", "Sunday Six"), click("[data-wizard-next]"), click("[data-wizard-next]")] },
  "15-profile-code-hidden": { storage: device("SPORTS"), permission: "granted", steps: [click("#profileButton"), "document.querySelector('#profileRecovery')?.scrollIntoView()"] },
  "16-handover-before": { storage: device("HANDBF"), steps: [tab("league")] },
  "17-handover-after": { storage: device("HANDAF", [...CODES, "HANDAF"]), steps: [tab("league")] },
  "18-alerts-on": { storage: device("SPORTS"), permission: "granted", steps: [click("#profileButton"), "document.querySelector('#matchdayAlerts')?.scrollIntoView()"] },
  "19-alerts-one-off": { storage: device("SPORTS"), permission: "granted", steps: [click("#profileButton"), "document.querySelector('#matchdayAlerts')?.scrollIntoView()",
    `(() => { const b = document.querySelector("[data-alert-pref='lock']"); b.checked = false; b.dispatchEvent(new Event("change", { bubbles: true })); })();`] },
  "20-alerts-notifications-off": { storage: device("SPORTS"), permission: "denied", steps: [click("#profileButton"), "document.querySelector('#matchdayAlerts')?.scrollIntoView()"] },
  "21-alerts-examples": { storage: device("SPORTS"), permission: "granted", steps: [click("#profileButton"), click("[data-alert-examples]")] },
  "22-permission-launch-no-ask": { storage: { prem_oracle_uid: "newbie", prem_oracle_leagues: "[]" }, permission: "prompt", query: "?league=LIVEWK", steps: [] },
  "23-permission-quick-pick-no-ask": { storage: { prem_oracle_uid: "newbie2", prem_oracle_leagues: "[]" }, permission: "prompt", query: "?league=LIVEWK",
    steps: [set("#joinDisplayName", "Newbie"), click("#joinSubmit"), "", ...qp, "", ""] },
  "24-permission-recovery-first": { storage: { prem_oracle_uid: "newbie3", prem_oracle_leagues: "[]" }, permission: "prompt", query: "?league=AUTOPK",
    steps: [set("#joinDisplayName", "Newbie"), click("#joinSubmit"), "", ...qp, ...qp, ...qp, ...qp, ...qp, ...qp, "", ""] },
  // The "You're in" ask itself (after Continue) is captured natively: docs/v1.10-sliceF/simulator/.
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
  // The invite preview, as a chat app draws one, for both links: the one shared
  // today (GitHub Pages: this checkout's index.html tags, the same for every
  // league) and the worker's /join/<CODE> page (names the league; not shared yet).
  if (url.pathname === "/preview") {
    const s = WORLDS.f;
    const code = url.searchParams.get("code") || "INVITE";
    const page = await s.call(async () => (await worker.fetch(new Request(`https://api.test/join/${code}`), s.env)).text());
    const pages = readFileSync(join(ROOT, "index.html"), "utf8");
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><style>
      body{margin:0;width:390px;min-height:844px;background:#ECE5DD;font-family:-apple-system,system-ui,sans-serif}
      .top{background:#075E54;color:#fff;padding:52px 16px 12px;font-weight:700;font-size:17px}
      .chat{padding:10px 10px 0;display:flex;flex-direction:column;gap:6px}
      .k{align-self:center;background:#E1F3FB;color:#333;border-radius:8px;padding:4px 10px;font-size:11.5px;font-weight:600;text-align:center}
      .bubble{align-self:flex-end;max-width:300px;background:#DCF8C6;border-radius:10px;padding:4px;box-shadow:0 1px 1px rgba(0,0,0,.15)}
      .card{background:#F0F0F0;border-radius:8px;overflow:hidden}.card img{display:block;width:100%}
      .t{font-weight:700;font-size:14px;padding:6px 8px 0;color:#111}.d{font-size:12.5px;color:#555;padding:2px 8px 0}.u{font-size:11.5px;color:#888;padding:2px 8px 7px}
      .msg{font-size:14px;padding:5px 6px 2px;color:#111;word-break:break-all}.time{text-align:right;font-size:10.5px;color:#777;padding:0 6px 3px}
      .tags{margin:8px 10px;padding:8px;border-radius:10px;background:#fff;font:10px/1.4 ui-monospace,Menlo,monospace;color:#222;white-space:pre-wrap;word-break:break-all}
      .note{margin:0 10px 10px;font-size:10.5px;color:#555}
    </style></head><body><div class="top">Group chat · test preview</div><div class="chat">
      <div class="k">Today's invite link (GitHub Pages, unchanged)</div>
      <div class="bubble"><div class="card"><img src="/og/invite.png"><div class="t" id="t1"></div><div class="d" id="d1"></div><div class="u">abigwood.github.io</div></div>
      <div class="msg">https://abigwood.github.io/prem-oracle/?league=${code}</div><div class="time">18:46 ✓✓</div></div>
      <div class="k">The worker's /join/${code} page (built, not shared yet)</div>
      <div class="bubble"><div class="card"><img src="/og/invite.png"><div class="t" id="t2"></div><div class="d" id="d2"></div><div class="u">prem-oracle-window.abigwood.workers.dev</div></div>
      <div class="msg">…workers.dev/join/${code}</div><div class="time">18:47 ✓✓</div></div></div>
      <div class="tags" id="tags"></div>
      <p class="note">Both cards are drawn from the real tags (index.html, and the worker's answer to GET /join/${code} locally). The league is named <b>Barasti Prem &amp; "Pals" &lt;b&gt;FC&lt;/b&gt;</b> on purpose: it shows as text, never markup. Banner served locally; live it is og/invite.png on GitHub Pages once deployed.</p>
      <script>
        const read = (html) => { const doc = new DOMParser().parseFromString(html, "text/html"); return { doc, m: (k) => doc.querySelector('meta[property="' + k + '"]')?.getAttribute("content") || "" }; };
        const a = read(${JSON.stringify(pages).replace(/</g, "\\u003c")}), b = read(${JSON.stringify(page).replace(/</g, "\\u003c")});
        document.getElementById("t1").textContent = a.m("og:title"); document.getElementById("d1").textContent = a.m("og:description");
        document.getElementById("t2").textContent = b.m("og:title"); document.getElementById("d2").textContent = b.m("og:description");
        document.getElementById("tags").textContent = "GET /join/${code} →\\n" + [...b.doc.querySelectorAll('meta[property="og:title"], meta[property="og:description"], meta[property="og:url"], meta[property="og:image"]')].map((e) => e.outerHTML).join("\\n");
      </script></body></html>`);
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
if (!ONLY || ONLY.some((p) => "26-invite-preview".startsWith(p))) {
  const file = join(OUT, "26-invite-preview.png");
  await new Promise((resolve, reject) => execFile(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${PROFILE}`,
    "--window-size=390,844", "--force-device-scale-factor=2", "--virtual-time-budget=3000", `--screenshot=${file}`, `http://127.0.0.1:${port}/preview?code=INVITE`],
    { timeout: 60000 }, (e) => (e ? reject(e) : resolve())));
  console.log("26-invite-preview.png");
  // The raw tags, as WhatsApp's crawler receives them.
  const s = WORLDS.f;
  const page = await s.call(async () => (await worker.fetch(new Request("https://api.test/join/INVITE"), s.env)).text());
  const { writeFileSync } = await import("node:fs");
  writeFileSync(join(OUT, "26-invite-preview-tags.html"), page);
  console.log("26-invite-preview-tags.html");
}
server.close();
process.exit(0);
