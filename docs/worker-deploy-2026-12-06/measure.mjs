// Production read check (GET only). Usage: node measure.mjs <outDir> <runs>
// Saves every response body as a 1.9 app (no appVersion) and a 1.10 app, then
// times season and round /state per league, one at a time and all six at once.
import { mkdirSync, writeFileSync } from "node:fs";
const [out, runsArg] = process.argv.slice(2);
const RUNS = Number(runsArg || 10);
const B = "https://prem-oracle-window.abigwood.workers.dev";
const U = process.env.PREM_UID; // the player to read as (not committed)
const VERSIONS = { "v1.9": "", "v1.10": "&appVersion=1.10.0" };
mkdirSync(out, { recursive: true });

async function get(path) {
  const t0 = performance.now();
  const r = await fetch(B + path, { headers: { "cache-control": "no-cache" } });
  const text = await r.text();
  return { ms: performance.now() - t0, status: r.status, text };
}
const me = JSON.parse((await get(`/me?uid=${U}`)).text);
const leagues = [];
for (const code of me.leagues) {
  const s = JSON.parse((await get(`/state?code=${code}&uid=${U}&appVersion=1.10.0`)).text);
  leagues.push({ code, name: s.name, period: s.currentPeriod });
}

// 1. Bodies, both app versions.
const paths = {};
for (const [ver, q] of Object.entries(VERSIONS)) {
  paths[`${ver}-picks`] = `/picks?uid=${U}${q}`;
  for (const l of leagues) {
    paths[`${ver}-season-${l.code}`] = `/state?code=${l.code}&uid=${U}${q}`;
    paths[`${ver}-round-${l.code}`] = `/state?code=${l.code}&uid=${U}&period=${encodeURIComponent(l.period)}${q}`;
  }
}
for (const [name, path] of Object.entries(paths)) {
  const r = await get(path);
  writeFileSync(`${out}/${name}.json`, JSON.stringify({ path, status: r.status, body: JSON.parse(r.text) }, null, 1));
}

// 2. Timings (1.10 app).
const stats = (xs) => { const s = xs.slice().sort((a, b) => a - b); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return { min: s[0], median: q(0.5), p90: q(0.9), max: s.at(-1) }; };
const row = (label, xs, extra = "") => { const s = stats(xs); return `${[s.min, s.median, s.p90, s.max].map((v) => String(Math.round(v)).padStart(6)).join("")}  ${label}${extra}`; };
const lines = [`Production reads, ${RUNS} runs each, ${new Date().toISOString()} (ms)`, "", "   min median   p90   max  read"];
for (const l of leagues) {
  for (const [kind, path] of [["season", `/state?code=${l.code}&uid=${U}&appVersion=1.10.0`], ["round " + l.period, `/state?code=${l.code}&uid=${U}&period=${encodeURIComponent(l.period)}&appVersion=1.10.0`]]) {
    const xs = [];
    for (let i = 0; i < RUNS; i++) xs.push((await get(path)).ms);
    lines.push(row(`/state ${kind} · ${l.name}`, xs));
  }
}
const par = [];
for (let i = 0; i < RUNS; i++) {
  const rs = await Promise.all(leagues.map((l) => get(`/state?code=${l.code}&uid=${U}&appVersion=1.10.0`)));
  par.push(...rs.map((r) => r.ms));
}
lines.push(row("/state season · all six leagues at once", par, `  (${par.length} reads, ${par.filter((v) => v > 4000).length} over 4s)`));
writeFileSync(`${out}/timings.txt`, lines.join("\n") + "\n");
console.log(lines.join("\n"));
