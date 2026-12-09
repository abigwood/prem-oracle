// The public darts reads, hashed (no real player): node darts-reads.mjs <out.json>
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const B = "https://prem-oracle-window.abigwood.workers.dev";
const paths = ["/darts/event?appVersion=1.12.0", "/darts/me?uid=spot-check-nobody-0000&appVersion=1.12.0", "/darts/league/ZZZZZZ?uid=spot-check-nobody-0000", "/admin/darts", "/sports"];
const out = {};
for (const p of paths) {
  const r = await fetch(B + p, { headers: { "cache-control": "no-cache" } });
  const t = await r.text();
  out[p] = { status: r.status, len: t.length, sha: createHash("sha256").update(t).digest("hex").slice(0, 12) };
}
writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
for (const [k, r] of Object.entries(out)) console.log(`${r.status} ${String(r.len).padStart(6)}B ${r.sha}  ${k}`);
