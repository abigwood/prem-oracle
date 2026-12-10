// 1.12.1 (build 68): how long the darts reads take on PRODUCTION, from this machine.
// Read-only GETs — the ones the app makes opening darts (me, event, league
// summary, the day, its tables) — as the account in PO_UID;
// nothing is written. The first of each is "cold", then RUNS more "warm".
//
//   PO_UID=… node scripts/perf/darts_reads.mjs [runs=5] > out.json   (league codes come out as A, B, C)
const BASE = "https://prem-oracle-window.abigwood.workers.dev";
const UID = process.env.PO_UID || "";   // the account to read as — never committed
if (!UID) throw new Error("set PO_UID to the account to read as");
const RUNS = Number(process.argv[2] || 5);
const v = "appVersion=1.12.1";
async function timed(path) {
  const t0 = performance.now();
  const r = await fetch(`${BASE}${path}${path.includes("?") ? "&" : "?"}${v}`, { headers: { "cache-control": "no-cache" } });
  const text = await r.text();
  const ms = performance.now() - t0;
  let body = null; try { body = JSON.parse(text); } catch { /* not JSON */ }
  return { ms: Math.round(ms), status: r.status, bytes: text.length, body, timing: r.headers.get("server-timing") };
}
async function series(name, path) {
  const cold = await timed(path);
  const warm = [];
  for (let i = 0; i < RUNS; i += 1) warm.push((await timed(path)).ms);
  warm.sort((a, b) => a - b);
  return { name, status: cold.status, bytes: cold.bytes, cold: cold.ms, warmMedian: warm[Math.floor(warm.length / 2)], warmMax: warm.at(-1), timing: cold.timing, body: cold.body };
}
const out = [];
const me = await series("me", `/darts/me?uid=${UID}`);
out.push(me);
out.push(await series("event", "/darts/event"));
const leagues = (me.body?.leagues || []).map((l) => l.code);
for (const code of leagues) {
  const sum = await series(`league ${code}`, `/darts/league/${code}?uid=${UID}`);
  out.push(sum);
  const days = sum.body?.days || [];
  const today = new Date().toISOString().slice(0, 10);
  const cur = (days.find((d) => d.date >= today) || days.at(-1))?.day;
  if (cur != null) {
    out.push(await series(`day ${code}:${cur}`, `/darts/league/${code}/day/${cur}?uid=${UID}`));
    out.push(await series(`table ${code}:${cur}`, `/darts/league/${code}/table?uid=${UID}&day=${cur}`));
  }
  out.push(await series(`table ${code}:latest`, `/darts/league/${code}/table?uid=${UID}`));
}
const alias = new Map(leagues.map((c, i) => [c, String.fromCharCode(65 + i)]));
for (const r of out) r.name = r.name.replace(/[A-Z0-9]{6}/, (c) => `league ${alias.get(c) || "?"}`).replace("league league", "league");
for (const r of out) console.error(`${r.name.padEnd(22)} ${r.status} cold ${String(r.cold).padStart(5)}ms  warm ${String(r.warmMedian).padStart(5)}ms (max ${r.warmMax})  ${r.bytes}B${r.timing ? "  " + r.timing : ""}`);
console.log(JSON.stringify(out.map(({ body, ...r }) => r), null, 1));
