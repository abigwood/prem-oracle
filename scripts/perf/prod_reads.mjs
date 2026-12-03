// Build 46 · 32: how long PRODUCTION reads really take, from this machine.
// Read-only GETs, the same ones the app makes on launch and on the League tab;
// nothing is written. Each is timed RUNS times, one after another (as the app's
// chain does), and reported as min / median / p90 / max.
//
//   node scripts/perf/prod_reads.mjs [runs=6]
//
// The uid is Adam's (as in docs/v1.10-deploy/tools/capture.mjs); his leagues
// come from /me, so every league he plays is measured, whatever its code.
const BASE = "https://prem-oracle-window.abigwood.workers.dev";
const UID = "prem_36314029-e05d-4b48-b195-c9d8a5b3775d";
const RUNS = Number(process.argv[2] || 6);
const v = "appVersion=1.10.0";

async function timed(path) {
  const t0 = performance.now();
  const r = await fetch(`${BASE}${path}${path.includes("?") ? "&" : "?"}${v}`);
  const text = await r.text();
  const ms = performance.now() - t0;
  let body = null;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  return { ms, status: r.status, bytes: text.length, body };
}
async function series(name, path) {
  const out = [];
  let last = null;
  for (let i = 0; i < RUNS; i += 1) { last = await timed(path); out.push(last.ms); }
  out.sort((a, b) => a - b);
  const q = (p) => out[Math.min(out.length - 1, Math.floor(p * out.length))];
  return { name, status: last.status, bytes: last.bytes, min: out[0], median: q(0.5), p90: q(0.9), max: out.at(-1), body: last.body };
}

const me = await timed(`/me?uid=${UID}`);
const codes = me.body?.leagues || [];
const rows = [];
rows.push(await series("/me", `/me?uid=${UID}`));
rows.push(await series("/picks", `/picks?uid=${UID}`));
let kick = null;
for (const code of codes) {
  const season = await series(`/state season ${code}`, `/state?code=${code}&uid=${UID}`);
  const name = season.body?.name || code;
  season.name = `/state season · ${name}`;
  rows.push(season);
  const period = season.body?.currentPeriod;
  if (period != null) {
    const round = await series(`/state round ${code}`, `/state?code=${code}&period=${encodeURIComponent(period)}&uid=${UID}`);
    round.name = `/state round ${period} · ${name}`;
    rows.push(round);
  }
  // The latest kick-off this league has had, for /reveal-slot.
  for (const f of season.body?.lineupFixtures || []) {
    const t = Date.parse(f.startAt);
    if (t <= Date.now() && (!kick || t > kick)) kick = t;
  }
}
if (!kick) kick = Date.parse("2026-12-01T20:00:00Z");
rows.push(await series("/reveal-slot", `/reveal-slot?uid=${UID}&t=${kick}`));

const f = (n) => String(Math.round(n)).padStart(6);
console.log(`Production reads from this machine, ${RUNS} runs each, ${new Date().toISOString()}\n`);
console.log("   min median    p90    max  status   bytes  read");
for (const r of rows) console.log(`${f(r.min)} ${f(r.median)} ${f(r.p90)} ${f(r.max)}  ${String(r.status).padStart(6)} ${String(r.bytes).padStart(7)}  ${r.name}`);
