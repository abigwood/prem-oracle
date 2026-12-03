// v1.8.1 — a league name with no break opportunity stays inside its card.
//
// Forty characters is the most a league name can be (worker and form both cap
// it there). Forty with no space — "WWWW…" — had nowhere to wrap, so the
// League card's name heading pushed the whole page sideways on a phone. The
// fix lets the heading break such a word, and only such a word.
//
// The layout half is real layout: the real leagueView card, the real
// stylesheet, inside genuine 320px and 375px iframe viewports in headless
// Chrome (the same browser evidence_pixels.mjs uses). JSDOM cannot lay text
// out, so where Chrome is absent that half skips and says so; the stylesheet
// half always runs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "./harness.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CSS = readFileSync(join(ROOT, "styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const UNBROKEN = "W".repeat(40);

test("the League card's name heading may break an unbreakable word; nothing else about it changes", () => {
  assert.match(CSS, /\.league-card > h2 \{ overflow-wrap: break-word; \}/);
  // Typography and spacing exactly as they were.
  assert.match(CSS, /\.league-card h2, \.rules-card h2 \{ margin: 4px 0 8px; font-family: Georgia, serif; \}/);
  assert.match(CSS, /\.league-card > h2:first-child \{ margin-top: 0; \}/);
});

/**
 * v1.10 D: the league's name is drawn by the header (the League body is the
 * round, the table and the invite), so the real header and the real League
 * body for a league called `name`, as the app draws them.
 */
function screenHtml(name) {
  const state = { code: "AAA", name, owner: "u2", error: null, currentPeriod: "13", table: [{ uid: "u1", nick: "W".repeat(24), pts: 3 }],
    currentSlate: { period: "13", lockAt: "2027-05-22T14:00:00Z", locked: false } };
  const box = load(["leagueView", "tabHeaderHtml", "statusPill", "periodLabel", "periodLabelLong", "isWindowKey"], {
    leagueCodes: ["AAA"], leagueState: state, leagueStates: { AAA: state }, activeLeague: "AAA", leagueManageOpen: false,
    inviteCode: "", playerName: "Adam", uid: () => "u1", leagueNames: {}, weekNumberFor: () => 13,
    windowLabel: () => "", weekDateRange: () => "", leagueSwitcher: () => "", createLeagueCard: () => "",
    leagueSettings: () => "", roundToggle: () => "", leagueSupportsRounds: () => false, leagueSummaryLine: () => "",
  });
  const head = box.tabHeaderHtml({ title: "My League", pill: null, league: name, others: 3, auto: "" });
  return `<header class="app-header tab-header"><span class="brand-mark">PO</span><div class="tab-head">${head}</div><button class="profile-button">A</button></header>
    <main id="app">${box.leagueView()}</main>`;
}

test("an unbroken 40-character name stays inside the header at 320px and 375px: whole in words, cut with …", { skip: !existsSync(CHROME) && "headless Chrome not installed here" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "po-name-"));
  try {
    const page = (name, id) => {
      writeFileSync(join(dir, `${id}.html`), `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="file://${join(ROOT, "styles.css")}">
<style>html,body{height:auto!important;overflow:visible!important}</style></head>
<body>${screenHtml(name)}<script>addEventListener("load",()=>{
const n=document.querySelector(".tab-league-name"),hd=document.querySelector(".tab-header"),R=(e)=>e.getBoundingClientRect();
const nick=document.querySelector(".tr-d .tr-name");
parent.postMessage(JSON.stringify({id:${JSON.stringify(id)},w:innerWidth,text:n.textContent,
sideways:document.documentElement.scrollWidth>innerWidth,cut:getComputedStyle(n).textOverflow,
nameRight:R(n).right,headerRight:R(hd).right,wide:[...document.querySelectorAll("body *")].filter((e)=>R(e).right>innerWidth+0.5).slice(0,6).map((e)=>e.className+":"+Math.round(R(e).right)),nickRight:nick?R(nick).right:0,nickCut:nick?getComputedStyle(nick).textOverflow:""}),"*")})</script></body></html>`);
    };
    page(UNBROKEN, "unbroken");
    page("Burtons Premier", "ordinary");
    const frames = [320, 375].flatMap((w) => ["unbroken", "ordinary"].map((id) =>
      `<iframe src="file://${join(dir, `${id}.html`)}" width="${w}" height="700"></iframe>`)).join("");
    writeFileSync(join(dir, "host.html"), `<!doctype html><body>${frames}<pre id="probe"></pre><script>
const got=[];addEventListener("message",(e)=>{got.push(JSON.parse(e.data));document.getElementById("probe").textContent=JSON.stringify(got)})</script></body>`);
    const dom = execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--allow-file-access-from-files",
      "--window-size=1800,800", "--virtual-time-budget=3000", "--dump-dom", `file://${join(dir, "host.html")}`],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60000 });
    const raw = /<pre id="probe">([\s\S]*?)<\/pre>/.exec(dom)?.[1] || "[]";
    const results = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    assert.equal(results.length, 4, "not every viewport reported");
    for (const r of results) {
      assert.equal(r.sideways, false, `${r.id} @${r.w}: the page scrolls sideways ${JSON.stringify(r.wide)}`);
      assert.ok(r.nameRight <= r.headerRight + 0.5, `${r.id} @${r.w}: the name runs past the header`);
      assert.equal(r.cut, "ellipsis", `${r.id} @${r.w}: a long name is not cut with …`);
      assert.equal(r.nickCut, "ellipsis", `${r.id} @${r.w}: a long nickname is not cut with …`);
      assert.ok(r.nickRight <= r.w, `${r.id} @${r.w}: a long nickname runs off the screen`);
    }
    // The whole name is still in the page (and in the switcher's spoken name).
    for (const w of [320, 375]) assert.equal(results.find((r) => r.id === "unbroken" && r.w === w).text, UNBROKEN);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
