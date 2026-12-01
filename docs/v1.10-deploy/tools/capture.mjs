// Usage: node capture.mjs <outDir> <label> [appVersion]
import { writeFileSync, mkdirSync } from "node:fs";
const [out, label, appVersion] = process.argv.slice(2);
const BASE = "https://prem-oracle-window.abigwood.workers.dev";
const ADAM = "prem_36314029-e05d-4b48-b195-c9d8a5b3775d";
const T = Date.parse("2026-12-01T20:00:00Z");
const v = appVersion ? `&appVersion=${appVersion}` : "";
const eps = {
  health: `/health`,
  "state-SWAF5M-mixed": `/state?code=SWAF5M&uid=${ADAM}${v}`,
  "state-VL4353-pl": `/state?code=VL4353&uid=${ADAM}${v}`,
  picks: `/picks?uid=${ADAM}${v}`,
  "reveal-slot": `/reveal-slot?uid=${ADAM}&t=${T}${v}`,
  "notification-prefs": `/notification-prefs?uid=${ADAM}${v}`,
  fixtures: `/fixtures?x=1${v}`,
};
export function shape(x, p = "$", acc = new Set()) {
  if (Array.isArray(x)) { acc.add(`${p}:array`); for (const e of x) shape(e, `${p}[]`, acc); }
  else if (x && typeof x === "object") { acc.add(`${p}:object`); for (const [k, val] of Object.entries(x)) shape(val, `${p}.${k}`, acc); }
  else acc.add(`${p}:${x === null ? "null" : typeof x}`);
  return acc;
}
mkdirSync(out, { recursive: true });
const summary = {};
for (const [name, path] of Object.entries(eps)) {
  const r = await fetch(BASE + path);
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  const keys = typeof body === "object" ? [...shape(body)].sort() : [];
  writeFileSync(`${out}/${label}-${name}.json`, JSON.stringify({ path, status: r.status, at: new Date().toISOString(), body, shape: keys }, null, 1));
  summary[name] = { status: r.status, bytes: text.length, topKeys: body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body).sort() : null, shapePaths: keys.length };
}
console.log(JSON.stringify(summary, null, 1));
