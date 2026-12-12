// 1.12.2 · Slice B (app): B1 Home on launch and after 10 minutes away, the Home
// cards' next action; B2 the 320pt League scrolls as one page; B4 the auto-pick line in Rules.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./harness.mjs";

const CSS = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

test("B1 · a fresh launch opens on Home; a URL view, a darts link and a football invite keep their own screen", () => {
  const { freshLaunchView: f } = load(["freshLaunchView"]);
  assert.equal(f({ sport: "football", sports: true }), "home", "a football player");
  assert.equal(f({ sport: "darts", sports: true }), "home", "a darts player");
  assert.equal(f({ sport: "", sports: true }), "home", "a new install");
  assert.equal(f({ asked: "league", sport: "football", sports: true }), "league");
  assert.equal(f({ dartsInvite: "ABCDEF", sport: "darts", sports: true }), null, "a darts link routes itself");
  assert.equal(f({ inviteCode: "AAAAAA", sport: "football", sports: true }), undefined, "a football invite: the football launch branch");
  assert.equal(f({ sport: "football", sports: false }), undefined, "no sports layer: as before");
});

function away({ external = 0, dialog = false, view = "picks" } = {}) {
  const timers = [];
  const navs = [];
  const box = load(["homeAfterAway", "HOME_AFTER_MS"], {
    externalRouteAt: external, currentView: view, normaliseView: (v) => v, dartsOwns: () => true,
    navigateToView: (v) => navs.push(v), setTimeout: (fn, ms) => timers.push([fn, ms]),
    document: { querySelector: (sel) => (sel === "dialog[open]" && dialog ? {} : null) },
    Date: { now: () => 1_000_000_000 },
  });
  return { box, timers, navs, flush: () => { for (const [fn] of timers.splice(0)) fn(); } };
}

test("B1 · back within 10 minutes keeps the screen; 10 minutes or more away returns to Home", () => {
  let a = away();
  assert.equal(a.box.homeAfterAway(9 * 60_000), false);
  a.flush();
  assert.deepEqual(a.navs, []);
  a = away();
  assert.equal(a.box.homeAfterAway(10 * 60_000), true);
  a.flush();
  assert.deepEqual(a.navs, ["home"]);
  assert.ok(a.timers.length === 0);
});

test("B1 · a notification or link that brought the app back wins; an open sheet stays; already on Home does nothing", () => {
  let a = away({ external: 1_000_000_000 - 1000 });   // routed a second ago
  a.box.homeAfterAway(60 * 60_000); a.flush();
  assert.deepEqual(a.navs, []);
  a = away({ dialog: true });
  a.box.homeAfterAway(60 * 60_000); a.flush();
  assert.deepEqual(a.navs, []);
  a = away({ view: "home" });
  a.box.homeAfterAway(60 * 60_000); a.flush();
  assert.deepEqual(a.navs, []);
});

test("B1 · the Football card's next action is the League status bar's own words", () => {
  const box = load(["footballHomeAction"], {
    activeLeague: "AAAAAA", leagueState: { code: "AAAAAA", currentPeriod: 15, owner: "o1" }, picks: { f1: { home: 1, away: 0 } },
    lineupIdsFor: () => ["f1", "f2"], uid: () => "me",
    footballStatusModel: (state, { ids, made, isAdmin }) => ({ main: "Make your picks ›", sub: `${made} of ${ids.length}`, isAdmin }),
  });
  assert.equal(box.footballHomeAction().main, "Make your picks ›");
  assert.equal(box.footballHomeAction().sub, "1 of 2");
  const none = load(["footballHomeAction"], { activeLeague: "AAAAAA", leagueState: null, leagueStates: {}, picks: {} });
  assert.equal(none.footballHomeAction(), null);
});

test("B2 · at 320pt the League page scrolls as one, football and darts; 393pt keeps its pinned footer", () => {
  const block = CSS.slice(CSS.indexOf("/* B2: at 320pt"));
  const media = block.slice(block.indexOf("@media (max-width: 340px)"), block.indexOf("}\n}") + 3);
  assert.match(media, /main:has\(\.league-d\), main:has\(\.dk-league\) \{ display: block; \}/);
  assert.match(media, /\.board-body, \.dk-league \.dk-tbody \{ flex: none; min-height: 0; overflow: visible; \}/);
  // Outside the media query the build 69 layout is untouched.
  assert.match(CSS, /\.dk-league \.dk-tbody \{ flex: 1 1 auto; min-height: 0; overflow-y: auto;/);
});

test("B4 · Rules: 'Not picked by <admin>? Prem Oracle picks the games…' — the admin's nick, 'you' for the admin, else 'your admin'", () => {
  const line = (leagueState) => load(["rulesAutoPickLine"], { uid: () => "me", leagueState }).rulesAutoPickLine();
  assert.equal(line({ owner: "o1", table: [{ uid: "o1", nick: "Biggers" }] }), "Not picked by Biggers? Prem Oracle picks the games a day before the first kick-off, so the week always has its games.");
  assert.match(line({ owner: "me", table: [] }), /^Not picked by you\?/);
  assert.match(line(null), /^Not picked by your admin\?/);
  assert.match(line({ owner: "o1", table: [{ uid: "o1", nick: "<b>x" }] }), /Not picked by &lt;b&gt;x\?/);
});

test("B3 · every member gets '👥 Who's in · every game ›' under the bar (its own class, never the admin's Edit)", () => {
  const { leagueStatusBarD } = load(["leagueStatusBarD"]);
  const html = leagueStatusBarD({ sport: "football", kind: "done", main: "Week 15 is live ✓", attrs: 'data-pick-more="w"', whos: { attrs: 'data-admin-live="w2026-12-08"' } });
  assert.match(html, /<div class="lsb-links"><button type="button" class="lsb-whos is-football" data-admin-live="w2026-12-08" aria-label="Who&#39;s in, every game"><span aria-hidden="true">👥 Who&#39;s in · every game ›<\/span><\/button><\/div>/);
  assert.doesNotMatch(html, /lsb-edit/);
  const src = load(["leagueSliceD"]).leagueSliceD.toString();
  assert.match(src, /if \(adminLiveOpen && adminLiveOpen\.code === code\) return adminLiveView\(state\);/, "the games list is for every member");
  assert.match(src, /statusModel\.whos = \{ attrs: `data-admin-live=/);
  assert.match(src, /statusModel\.kind !== "wait" && statusModel\.kind !== "set"/, "not before the round has its games");
});

test("B3 · the round's games list: each game's 'N/M in ›' opens its Who's in; Edit line-up stays the admin's", () => {
  const src = load(["adminLiveView"]).adminLiveView.toString();
  assert.match(src, /class="live-in" data-whos-in="\$\{escapeHTML\(String\(f\.id\)\)\}" data-whos-from="round"/);
  assert.match(src, /\$\{n\}\/\$\{total\} in ›/);
  assert.match(src, /const canEdit = state\.owner === uid\(\) &&/);
  assert.match(src, /THIS \$\{unit\.toUpperCase\(\)\}'S GAMES · WHO'S IN/);
});

function weeksBox({ open, current = "w2026-12-08", complete = {} } = {}) {
  const all = ["w2026-11-17", "w2026-11-24", "w2026-12-01", "w2026-12-08", "w2026-12-15", "w2026-12-22"];
  return load(["footballWeeksRow"], {
    uid: () => "me", picks: { f1: {}, f2: {} },
    isWindowKey: (k) => /^w\d{4}-\d{2}-\d{2}$/.test(String(k || "")),
    periodsInOrder: () => all,
    roundNameD: (state, p) => `Week ${all.indexOf(String(p)) + 11} · x`,
    roundNameParts: () => ["", ""],
    weekDateRange: (p) => `${p.slice(-2)} Dec`,
    lineupIdsFor: (state, p) => (p === current ? ["f1", "f2", "f3"] : ["f9"]),
    cachedRoundState: (code, p) => (complete[p] ? { complete: true, table: [{ uid: "me", pts: complete[p] }] } : null),
  }).footballWeeksRow({ code: "AAAAAA", currentPeriod: current }, open || [{ period: current, fixtures: [] }], (open || [{ period: current }])[0]);
}

test("B5 · football's weeks row: weeks gone with your points, the open week selected with its count, next week 'Not set yet'", () => {
  const html = weeksBox({ complete: { "w2026-12-01": 9, "w2026-11-24": 14 } });
  const cards = [...html.matchAll(/class="dk-dcard fb-wcard is-(\w+)( is-on)?"[^>]*aria-label="([^"]*)"/g)].map((m) => [m[1], !!m[2], m[3]]);
  assert.deepEqual(cards, [
    ["settled", false, "Week 11, 17 Dec, Played"],
    ["settled", false, "Week 12, 24 Dec, Settled · 14 pts"],
    ["settled", false, "Week 13, 01 Dec, Settled · 9 pts"],
    ["open", true, "Week 14, 08 Dec, 2 of 3 picked"],
    ["nodraw", false, "Week 15, 15 Dec, Not set yet"],
  ]);
  assert.match(html, /data-weeks-past="w2026-12-01"/);
  assert.match(html, /data-picks-round="w2026-12-08" data-dstrip-anchor/);
  assert.match(html, /is-nodraw"[^>]*disabled>/);
  assert.equal((html.match(/dk-dotp/g) || []).length, 5);
});

test("B5 · two open weeks are both cards; a matchweek or weekend/midweek league keeps the round switcher", () => {
  const two = weeksBox({ open: [{ period: "w2026-12-08", fixtures: [] }, { period: "w2026-12-15", fixtures: [] }] });
  assert.match(two, /data-picks-round="w2026-12-08"/);
  assert.match(two, /data-picks-round="w2026-12-15"/);
  assert.match(two, /WEEK 16<\/span>[^]*Not set yet/);
  assert.equal(weeksBox({ current: "23", open: [{ period: "23", fixtures: [] }] }), "");
  assert.equal(weeksBox({ open: [{ period: "s2026-12-12", fixtures: [] }] }), "");
});

test("build 72 · the opening tab is decided before the first paint: Home from what the phone knows (URL, storage) — no blank My Picks", () => {
  const box = (over) => load(["earlyLaunchView", "freshLaunchView"], { dartsOwns: () => true, isNativeApp: () => false, dartsLinkFromUrl: () => "",
    requestedView: () => null, inviteCode: "", currentSport: () => "", leagueCodes: [], location: { href: "https://x/" }, ...over }).earlyLaunchView();
  assert.equal(box({}), "home", "a new install");
  assert.equal(box({ currentSport: () => "darts" }), "home");
  assert.equal(box({ leagueCodes: ["AAAAAA"] }), "home", "a football player");
  assert.equal(box({ requestedView: () => "league" }), "league");
  assert.equal(box({ inviteCode: "AAAAAA", leagueCodes: ["AAAAAA"] }), undefined, "an invite: the full launch decides");
  assert.equal(box({ dartsLinkFromUrl: () => "ABCDEF" }), null, "a darts link routes itself");
  const src = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  const at = src.indexOf("const earlyOpening = earlyLaunchView();");
  assert.ok(at > 0 && at < src.indexOf("render();", at) && src.indexOf("render();", at) < src.indexOf("Promise.all([loadFixtures(), hydrateIdentity()])"), "decided before the first paint, before the network");
});

test("build 73 · football links row: the admin '✎ Edit games · until …' | '👥 Who's in ›' on one row, a thin divider; members '👥 Who's in · every game ›' centred; '· until' can drop at 320pt", () => {
  const { leagueStatusBarD } = load(["leagueStatusBarD"]);
  const both = leagueStatusBarD({ sport: "football", kind: "done", main: "Week 15 is live ✓", attrs: 'data-pick-more="w"',
    edit: { label: "Edit games", until: "until Sat 12:30", attrs: 'data-open-picker="w" data-amend="1"' }, whos: { attrs: 'data-admin-live="w"' } });
  assert.match(both, /<div class="lsb-links is-two"><button type="button" class="lsb-edit is-football" data-open-picker="w" data-amend="1" aria-label="Edit games until Sat 12:30"><span aria-hidden="true">✎ Edit games<span class="lsb-until"> · until Sat 12:30<\/span><\/span><\/button><span class="lsb-div" aria-hidden="true"><\/span><button type="button" class="lsb-whos is-football" data-admin-live="w"[^>]*><span aria-hidden="true">👥 Who&#39;s in ›<\/span><\/button><\/div>/);
  const edit = leagueStatusBarD({ sport: "football", kind: "picks", main: "Make your picks ›", attrs: "", edit: { label: "Edit games", until: "until Sat 12:30", attrs: "" } });
  assert.match(edit, /<div class="lsb-links">.*✎ Edit games/);
  assert.doesNotMatch(edit, /lsb-div|lsb-whos/);
  assert.match(CSS, /\.lsb-links \{ display: flex; align-items: center; justify-content: center;/);
  assert.match(CSS, /\.lsb-links\.is-tight \.lsb-until \{ display: none; \}/);
  const src = load(["fitLeagueLinks"]).fitLeagueLinks.toString();
  assert.match(src, /if \(over\(row\) \|\| \[\.\.\.row\.children\]\.some\(over\)\) row\.classList\.add\("is-tight"\)/);
  assert.match(load(["footballStatusModel"]).footballStatusModel.toString(), /label: "Edit games", until: `until \$\{dayTime\(firstKick\)\}`/);
});

test("build 73 · darts League table rows (Day, Tournament, Podiums) take football's row: 30pt, 13px bold — the last word in the stylesheet", () => {
  const last = (re) => { let m, out = null; const g = new RegExp(re.source, "g"); while ((m = g.exec(CSS))) out = m; return out; };
  assert.match(CSS, /\.tr-d \{ border-top: 1px solid #EEF0F3; font-size: \.8125rem; font-weight: 700; \}/, "football: 13px bold");
  assert.match(last(/\.tr-d \{ padding-top: (\d+)px; padding-bottom: \d+px; \}/)[0], /padding-top: 6px; padding-bottom: 6px/, "football: 6 + 17 + 6 + 1 = 30pt");
  const dk = last(/\.dk-trow \{[^}]*\}/)[0];
  assert.match(dk, /height: 30px; min-height: 30px;/);
  assert.match(dk, /font-size: \.8125rem; font-weight: 700;/);
  assert.match(last(/\.dk-podrow \{[^}]*\}/)[0], /min-height: 30px; font-size: \.8125rem;/);
});
