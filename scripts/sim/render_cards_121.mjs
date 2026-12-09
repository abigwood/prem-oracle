// v1.12.1 · 6 + 7: renders the table share cards (football and darts) from the apps'
// OWN drawing code in headless Chrome, at the canvas's real size (a short table
// makes a shorter card), for leagues of 3, 6 and 12 — made-up names, no network.
//
//   node scripts/sim/render_cards_121.mjs OUT_DIR
import { writeFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { sourceOf, constOf, sourceIn, constIn } from "../../test/harness.mjs";

const OUT = resolve(process.argv[2] || "tmp/cards-121");
mkdirSync(OUT, { recursive: true });
const DARTS = readFileSync(new URL("../../darts.js", import.meta.url), "utf8");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const fromApp = ["CARD_W", "CARD_PAD", "CARD_W_PX", "CARD_H_PX", "CARD_H_45", "CARD_H_SQUARE", "CARD", "CARD_TYPE_FLOOR", "CARD_GAP", "TEAM_MARKERS", "TEAM_CODES",
  "cardFont", "fitText", "ellipsise", "drawFitted", "roundedRect", "cardCanvas", "teamInitials", "teamCode", "drawCardCrest", "roundTag",
  "RESULT_CARD", "RESULT_45", "BADGE_STYLE", "drawCardBadge", "drawSlimFooter", "drawCardSlimHead", "resultCardLayout", "shortCardHeight", "finalScore",
  "drawResultCard", "CARD_PICKS_WASH", "drawRevealCard", "BOARD_GOLD", "drawBoardCard"];
const fromDarts = ["ukDayLabel", "ROUND_NAMES", "DARTS_WEB_BASE", "dartsInviteLink", "DCARD", "DCARD_W", "dFont", "dCardDayLine", "dCardHeader", "dCardFooter", "dCardFooterSlim",
  "drawDartsTableCard", "drawDartsMatchCard"];
const lift = (src, n) => { try { return sourceIn(src, n); } catch { return constIn(src, n); } };
const code = [...fromApp.map((n) => { try { return sourceOf(n); } catch { return constOf(n); } }), ...fromDarts.map((n) => lift(DARTS, n))].join("\n");
const MATES = ["Taff", "Biggers", "Big Jim", "Kav", "Duey", "Gaz", "Hoops", "Rich", "Sully", "Deano", "Bryn", "Mo"];
const jobs = [];
for (const n of [3, 6, 12]) {
  const m = MATES.slice(0, n);
  const board = m.map((nick, i) => ({ pos: String(i + 1), nick, you: i === 1, leader: i === 0, mv: [1, -1, 0, 2, null, -2][i % 6], pts: 120 - i * 7 }));
  jobs.push({ file: `football-season-${n}.png`, js: `drawBoardCard({ league: { name: "Massive Prem", code: "MASSIV" }, kind: "season", tag: "SEASON", sub: "SEASON · AS IT STANDS", rows: ${JSON.stringify(board)} })` });
  const res = m.map((nick, i) => ({ nick, you: i === 1, p1: i % 3, p2: 1, pts: [5, 2, 0][i % 3], exact: i % 3 === 0 }));
  jobs.push({ file: `football-result-${n}.png`, js: `drawResultCard({ league: { name: "Massive Prem", code: "MASSIV" }, fixture: { player1: "Leeds United", player2: "Coventry City", matchday: 14, result: [0, 1] }, model: { rows: ${JSON.stringify(res)}, summary: "🎯 1 exact · 2 of ${n} got the result" } })` });
  const rev = m.map((nick, i) => ({ nick, you: i === 1, p1: i % 3, p2: 1, noPick: i === n - 1 }));
  jobs.push({ file: `football-picks-${n}.png`, js: `drawRevealCard({ league: { name: "Massive Prem", code: "MASSIV", weekLabel: "Matchweek 15" }, fixture: { id: "f", player1: "Arsenal", player2: "Chelsea", total: ${n}, rows: ${JSON.stringify(rev)} } }, ${JSON.stringify(rev)})` });
  const dt = m.map((nick, i) => ({ uid: i === 1 ? "me" : `m${i}`, nick, total: 40 - i * 3, placeLabel: String(i + 1), move: ["up", "down", "same"][i % 3], moveBy: [1, -1, 0][i % 3] }));
  jobs.push({ file: `darts-tournament-${n}.png`, js: `drawDartsTableCard({ league: "Oche Club", code: "WK4EDQ", title: "Tournament · after Day 2", rows: ${JSON.stringify(dt)}, key: "total", showMove: true })` });
  const dp = m.map((nick, i) => ({ uid: i === 1 ? "me" : `m${i}`, nick, a: i === n - 1 ? null : 3, b: i % 3, points: [5, 2, 0][i % 3], exact: i % 3 === 0 }));
  jobs.push({ file: `darts-match-${n}.png`, js: `drawDartsMatchCard({ league: "Oche Club", code: "WK4EDQ", dayLine: "Day 2 · Sat 12 Dec", match: { id: "x", round: 1, needSets: 3, status: "final", s1: 3, s2: 1, p1: { name: "Gabriel Clemens" }, p2: { name: "Mal Cuming" } }, rows: ${JSON.stringify(dp)} })` });
}
for (const job of jobs) {
  const html = `<!doctype html><html><body><script>
const uid = () => "me";
const inviteLinkFor = (c) => "https://abigwood.github.io/prem-oracle/?league=" + c;
${code}
const canvas = ${job.js};
document.body.innerHTML = '<pre id="d">' + canvas.toDataURL("image/png") + '</pre>';
</script></body></html>`;
  const page = join(OUT, `${job.file}.html`);
  writeFileSync(page, html);
  const dom = execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--dump-dom", `file://${page}`], { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] });
  rmSync(page);
  const b64 = /data:image\/png;base64,([A-Za-z0-9+/=]+)/.exec(dom)?.[1];
  if (!b64) { console.log("FAILED", job.file); continue; }
  writeFileSync(join(OUT, job.file), Buffer.from(b64, "base64"));
  console.log(job.file);
}
