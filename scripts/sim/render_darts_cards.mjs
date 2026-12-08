// v1.12 (24c): renders the Darts Oracle share cards from darts.js's OWN drawing
// code (with app.js's card helpers, lifted, not copied) in headless Chrome.
//
//   node scripts/sim/render_darts_cards.mjs OUT_DIR
//
// Made-up members; public player names; no network.
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { sourceOf, constOf, sourceIn, constIn } from "../../test/harness.mjs";

const OUT = resolve(process.argv[2] || "tmp/darts-cards");
mkdirSync(OUT, { recursive: true });
const DARTS = readFileSync(new URL("../../darts.js", import.meta.url), "utf8");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const fromApp = ["CARD_W", "CARD_PAD", "CARD_W_PX", "CARD_H_PX", "CARD", "cardFont", "fitText", "ellipsise", "drawFitted", "roundedRect", "cardCanvas", "BADGE_STYLE", "drawCardBadge"];
const fromDarts = ["ukDayLabel", "ROUND_NAMES", "DARTS_WEB_BASE", "dartsInviteLink", "DCARD", "DCARD_W", "dFont", "dCardDayLine", "dCardHeader", "dCardFooter", "dCardFooterSlim",
  "drawDartsTableCard", "drawDartsPodiumCard", "drawDartsMatchCard", "drawDartsMyDayCard", "drawDartsChampionCard"];
const lift = (src, n) => { try { return sourceIn(src, n); } catch { return constIn(src, n); } };
const code = [...fromApp.map((n) => { try { return sourceOf(n); } catch { return constOf(n); } }), ...fromDarts.map((n) => lift(DARTS, n))].join("\n");
const M = ["Taff", "Biggers", "Big Jim", "Kav", "Duey", "Gaz", "Hoops", "Rich", "Sully"];
const rows = (key, move) => M.map((nick, i) => ({ uid: i === 0 ? "me" : `m${i}`, nick, [key]: [24, 24, 23, 23, 21, 21, 19, 19, 12][i], placeLabel: ["=1", "=1", "=3", "=3", "=5", "=5", "=7", "=7", "9"][i],
  ...(move ? { move: ["up", "up", "down", "same", "up", "same", "down", "same", "down"][i], moveBy: [2, 1, -2, 0, 1, 0, -1, 0, -3][i] } : {}) }));
const match = { id: "worlds-2027-012", round: 1, needSets: 3, status: "final", s1: 3, s2: 1, p1: { name: "Gabriel Clemens" }, p2: { name: "Mal Cuming" } };
const picks = [{ uid: "me", nick: "Taff", a: 3, b: 1, points: 5, exact: true }, { uid: "m1", nick: "Biggers", a: 3, b: 0, points: 2 }, { uid: "m2", nick: "Big Jim", a: 1, b: 3, points: 0 },
  { uid: "m3", nick: "Kav", a: 3, b: 2, points: 2 }, { uid: "m4", nick: "Duey", a: null, b: null, points: 0 }, { uid: "m5", nick: "Gaz", a: 3, b: 1, points: 5, exact: true }];
const day = [
  { id: "a", p1: { name: "Scott Williams" }, p2: { name: "Jeffrey de Zwaan" }, status: "final", s1: 3, s2: 2 },
  { id: "b", p1: { name: "Cameron Menzies" }, p2: { name: "Jack Drayton" }, status: "final", s1: 3, s2: 0 },
  { id: "c", p1: { name: "Callan Rydz" }, p2: { name: "Kaya Baysal" }, status: "final", s1: 1, s2: 3 },
  { id: "d", p1: { name: "Wessel Nijman" }, p2: { name: "Jamai van den Herik" }, status: "final", s1: 3, s2: 1, provisional: true },
  { id: "e", p1: { name: "Gabriel Clemens" }, p2: { name: "Mal Cuming" }, status: "scheduled" },
];
const mine = { a: { a: 3, b: 2, points: 5, exact: true }, b: { a: 3, b: 1, points: 2 }, c: { a: 3, b: 0, points: 0 }, d: { a: 3, b: 1, points: 5, exact: true }, e: { a: 3, b: 0 } };
const jobs = [
  { file: "card-day-table.png", h: 1920, js: `drawDartsTableCard({ league: "Oche Club", code: "WK4EDQ", title: "Day 2 · Sat 12 Dec", rows: ${JSON.stringify(rows("points"))}, key: "points", showMove: false })` },
  { file: "card-tournament-table.png", h: 1920, js: `drawDartsTableCard({ league: "Oche Club", code: "WK4EDQ", title: "Tournament · after Day 2", rows: ${JSON.stringify(rows("total", true))}, key: "total", showMove: true })` },
  { file: "card-day-podium.png", h: 1920, js: `drawDartsPodiumCard({ league: "Oche Club", code: "WK4EDQ", title: "Day 2 · Sat 12 Dec", podium: [{ place: 1, nick: "Taff", points: 24 }, { place: 1, nick: "Biggers", points: 24 }, { place: 3, nick: "Big Jim", points: 23 }] })` },
  { file: "card-match.png", h: 1350, js: `drawDartsMatchCard({ league: "Oche Club", code: "WK4EDQ", dayLine: "Day 2 · Sat 12 Dec", match: ${JSON.stringify(match)}, rows: ${JSON.stringify(picks)} })` },
  { file: "card-my-day.png", h: 1920, js: `drawDartsMyDayCard({ league: "Oche Club", code: "WK4EDQ", dayLine: "Day 2 · Sat 12 Dec", matches: ${JSON.stringify(day)}, myPicks: ${JSON.stringify(mine)}, nick: "Taff" })` },
  { file: "card-champion.png", h: 1920, js: `drawDartsChampionCard({ league: "Oche Club", code: "WK4EDQ", champions: [{ nick: "Biggers" }], total: 212 })` },
];
for (const job of jobs) {
  const html = `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:#000}img{display:block}</style></head><body><img id="o">
<script>
const uid = () => "me";
${code}
const canvas = ${job.js};
document.getElementById("o").src = canvas.toDataURL("image/png");
</script></body></html>`;
  const page = join(OUT, `${job.file}.html`);
  writeFileSync(page, html);
  execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
    `--window-size=1080,${job.h}`, `--screenshot=${join(OUT, job.file)}`, `file://${page}`], { stdio: "ignore" });
  console.log(job.file);
}
