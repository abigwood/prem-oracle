// 1.12.1 (build 68): the darts reads, byte for byte, from this checkout's worker and
// from another (e.g. the live source in a git worktree), over the same replayed
// world (last year's Worlds, made-up members) at the same frozen moments.
//   node scripts/perf/darts_engine_parity.mjs <dir-of-other-checkout>   (prints JSON hashes)
import { createHash } from "node:crypto";
const dir = process.argv[2] || new URL("../..", import.meta.url).pathname;
const H = await import(`${dir}/worker/test/darts_harness.mjs`);
const { nameKey } = await import(`${dir}/worker/src/darts/parse.js`);
const { makeWorld, DAYS, byNo, SEEDS, MIN, HOUR, DRAW_LAG_MS } = H;
const w = makeWorld();
w.env.FIXTURES_URL = undefined;
const MATES = ["Biggers", "Kav", "Duey", "Hoops", "Sully", "Rich", "Big Jim", "Gaz"];
const out = {};
let code = "";
let fbCode = "";
// The league code and recovery words are random per run: masked, everything else byte for byte.
// PARITY_STRIP=a,b,c drops those keys everywhere before hashing: proves a change is only additive fields.
const STRIP = new Set(String(process.env.PARITY_STRIP || "").split(",").filter(Boolean));
const strip = (v) => Array.isArray(v) ? v.map(strip) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => !STRIP.has(k)).map(([k, x]) => [k, strip(x)])) : v;
const sha = (b) => createHash("sha256").update(JSON.stringify(STRIP.size ? strip(b) : b).replaceAll(code, "CODE").replaceAll(fbCode || "\u0000", "FBCODE").replace(/"recovery":"[^"]*"/g, '"recovery":"R"')).digest("hex").slice(0, 16);
w.clock = Date.parse("2025-12-09T12:00:00Z");
const c = await w.post("/darts/league", { uid: "taff", nickname: "Taff", name: "Oche Club", event: "worlds", year: 2026 });
code = c.body.code;
const members = [["taff", "Taff"], ...MATES.map((n, i) => [`m${i}`, n])];
for (const [mid, nick] of members.slice(1)) await w.post("/darts/join", { uid: mid, code, nick, nickname: nick });
const fb = await w.post("/league", { uid: "taff", nickname: "Taff", name: "Sunday Five" });
fbCode = fb.body.code || fb.body.league?.code || "";
const snapAt = async (label) => {
  for (const p of [`/darts/me?uid=taff`, `/darts/league/${code}?uid=taff`, `/darts/league/${code}/table?uid=taff`, `/darts/league/ZZZZZZ?uid=taff`, `/darts/league/${code}?uid=nobody`]) {
    const r = await w.get(p); out[`${label} ${p.replace(code, "CODE")}`] = `${r.status} ${sha(r.body)}`;
  }
  for (const d of DAYS.slice(0, 12)) { const r = await w.get(`/darts/league/${code}/day/${d.day}?uid=taff`); out[`${label} day ${d.day}`] = `${r.status} ${sha(r.body)}`; const t = await w.get(`/darts/league/${code}/table?uid=taff&day=${d.day}`); out[`${label} table ${d.day}`] = `${t.status} ${sha(t.body)}`; }
};
const until = Date.parse("2025-12-20T19:20:00Z");
for (const d of DAYS) {
  if (d.first - 2 * HOUR > until) break;
  await w.tick(d.first - 3 * HOUR);
  w.clock = d.first - 90 * MIN;
  const view = await w.get(`/darts/league/${code}/day/${d.day}?uid=taff`);
  for (const [i, [mid]] of members.entries()) for (const m of view.body.matches || []) {
    const need = m.needSets, v = (i * 7 + m.no) % 3;
    await w.post("/darts/pick", { uid: mid, code, matchId: m.id, a: v ? need : need - 1, b: v === 2 ? need - 1 : v ? 0 : need });
  }
  for (const s of d.sessions) if (s + MIN <= until) await w.tick(s + MIN);
  for (const m of d.matches) for (const t of [m.end + DRAW_LAG_MS + MIN, m.end + DRAW_LAG_MS + 12 * MIN]) if (t <= until) await w.tick(t);
  if (d.day === DAYS[3].day) await snapAt("after-day4");
}
w.clock = until; await w.tick(until);
await snapAt("live");
console.log(JSON.stringify(out, null, 1));
