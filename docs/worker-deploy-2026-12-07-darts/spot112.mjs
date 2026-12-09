// Live spot checks, GET only, no real player: node spot.mjs <out.json>
// Each read as a 1.9 app (no appVersion), 1.10, 1.11, 1.12 and 1.12.1. Saves status + body hash.
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const B = "https://prem-oracle-window.abigwood.workers.dev";
const NOBODY = "spot-check-nobody-0000";
const V = { "1.9": "", "1.10": "appVersion=1.10.0", "1.11": "appVersion=1.11.0", "1.12": "appVersion=1.12.0", "1.12.1": "appVersion=1.12.1" };
const paths = ["/", "/health", "/fixtures", `/me?uid=${NOBODY}`, `/picks?uid=${NOBODY}`, `/notification-prefs?uid=${NOBODY}`,
  `/state?code=ZZZZZZ&uid=${NOBODY}`, "/join/ZZZZZZ", "/apple-app-site-association", "/no-such-path", "/tennis/slams", "/stats"];
const out = {};
for (const [v, q] of Object.entries(V)) for (const p of paths) {
  const url = q ? `${p}${p.includes("?") ? "&" : "?"}${q}` : p;
  const r = await fetch(B + url, { headers: { "cache-control": "no-cache" } });
  const t = await r.text();
  out[`${v} ${p}`] = { status: r.status, len: t.length, sha: createHash("sha256").update(t).digest("hex").slice(0, 12), type: r.headers.get("content-type") };
  await new Promise((s) => setTimeout(s, 150));
}
writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
for (const [k, r] of Object.entries(out)) console.log(`${r.status} ${String(r.len).padStart(6)}B ${r.sha}  ${k}`);
