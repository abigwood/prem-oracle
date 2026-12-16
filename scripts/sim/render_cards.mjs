// Build 46: renders the share cards from app.js's OWN drawing code (lifted, not
// copied) in headless Chrome, so a card for any league size can be looked at.
//
//   node scripts/sim/render_cards.mjs OUT_DIR
//
// Writes nudge cards for 1, 6 and 15 not-yet players (item 29) and result
// cards for 7 and 11 players (item 30). Fictional names; no network.
import { writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { sourceOf, constOf } from "../../test/harness.mjs";

const OUT = resolve(process.argv[2] || "tmp/cards");
mkdirSync(OUT, { recursive: true });
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const names = ["CARD_W", "CARD_PAD", "CARD_W_PX", "CARD_H_PX", "CARD_H_45", "CARD", "CARD_TYPE_FLOOR", "CARD_GAP", "TEAM_MARKERS", "TEAM_CODES",
  "cardFont", "fitText", "ellipsise", "drawFitted", "roundedRect", "cardCanvas", "teamInitials", "teamCode", "drawCardCrest",
  "ukPart", "dayTime", "lockInText", "lockPillText", "WHOS_CARD", "whosCardChips", "drawWhosInCard",
  "RESULT_CARD", "RESULT_45", "BADGE_STYLE", "drawCardBadge", "drawSlimFooter", "resultCardLayout", "shortCardHeight", "CARD_H_SQUARE", "finalScore", "drawResultCard"];
const code = names.map((n) => { try { return sourceOf(n); } catch { return constOf(n); } }).join("\n");
const MATES = ["Gaz", "Deano", "Lloydy", "Bryn", "Eddie", "Tommo", "Rhodri", "Jacko", "Spence", "Wardy", "Big Jim", "Mo", "Gethin", "Sully", "Benaud"];
const SAT = Date.parse("2026-12-05T12:30:00Z");
const jobs = [
  ...[1, 6, 15].map((n) => ({ file: `nudge-card-${n}.png`, h: 1350, js: `drawWhosInCard({ league: "Massive Prem", home: "Chelsea", away: "Liverpool", lockAt: ${SAT}, picked: ${(n > 10 ? 21 : 11) - n}, total: ${n > 10 ? 21 : 11}, notYet: ${JSON.stringify(MATES.slice(0, n))}, code: "MASSIV", now: ${SAT - 41 * 3600e3} })` })),
  ...[7, 11].map((n) => ({ file: `result-card-${n}.png`, h: 1350, js: `drawResultCard({ league: { name: "Massive Prem", code: "MASSIV" }, fixture: { player1: "Leeds United", player2: "Coventry City", matchday: 14, result: [3, 0] },
      model: { rows: ${JSON.stringify(Array.from({ length: n }, (_, i) => ({ nick: i === 4 ? "Taff" : MATES[i], you: i === 4, p1: i < 2 ? 3 : i < 5 ? 2 : 1, p2: i < 5 ? 0 : 1, pts: i < 2 ? 5 : i < 5 ? 2 : 0, exact: i < 2, none: i === n - 1 })).map((r) => (r.none ? { ...r, p1: null, p2: null, pts: 0 } : r)))},
        summary: "🎯 2 exact · 5 of ${n} got the result" } })` })),
];
for (const job of jobs) {
  const html = `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:#000}img{display:block}</style></head><body><img id="o">
<script>
const inviteLinkFor = (c) => "https://abigwood.github.io/prem-oracle/?league=" + c;
${code}
const canvas = ${job.js};
document.getElementById("o").src = canvas.toDataURL("image/png");
</script></body></html>`;
  const page = join(OUT, `${job.file}.html`);
  writeFileSync(page, html);
  execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
    `--window-size=1080,${job.h}`, `--screenshot=${join(OUT, job.file)}`, `file://${page}`], { stdio: "ignore" });
  console.log("wrote", join(OUT, job.file));
}
