// Darts: the Hungarian Wikipedia page as a names-only backup (16 Dec 2026). On
// both live pages every Round 2 Schedule row is blank; the backup is there for
// the day Hungarian names a match before English does. Rules (hu.js):
// English names win, an admin fixture wins, a backup row is used only for a row
// English leaves with no name, only when its pair is a known Draw pair (or one
// named player's one Draw pair), and in the Draw's order. Half-known stays hidden.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePage, normalise, pollEvent, backupWanted, dhuKey, dsnapKey } from "../src/darts/ingest.js";
import { parseHuSchedule, validateHu, backupNames, sameName } from "../src/darts/hu.js";
import { eventYears } from "../src/darts/config.js";
import { kvShim } from "./notify_harness.mjs";

const E27 = eventYears().find((e) => e.year === 2027);
const E26 = eventYears().find((e) => e.year === 2026);
const EN = readFileSync(new URL("./fixtures/darts/worlds2027_2026-12-15_rev1391743315.wikitext", import.meta.url), "utf8");
const HU = readFileSync(new URL("./fixtures/darts/worlds2027_hu_2026-12-16_rev29597793.wikitext", import.meta.url), "utf8");
const NOW = Date.parse("2026-12-16T20:00:00Z");
const byNo = (out, no) => out.matches.find((m) => m.no === no);
const names = (m) => [m.p1?.name ?? null, m.p2?.name ?? null];

/** The Hungarian page with match `no`'s player cells set (null leaves a side blank). */
function huWith(page, no, p1, p2) {
  const re = new RegExp(`^\\| ${no}\\. \\|\\|(.*)$`, "m");
  const m = re.exec(page);
  assert.ok(m, `hu row ${no} found`);
  const cells = m[1].split("||");
  const at = /rowspan/.test(cells[0]) ? 1 : 0;
  const cell = (n) => (n ? ` {{zászlóikon|ENG}} [[${n}]] ` : "  ");
  cells[at] = cell(p1); cells[at + 2] = cell(p2);
  return page.replace(re, `| ${no}. ||${cells.join("||")}`);
}
/** The English page with match `no`'s Schedule cell on `side` naming `cell` (as darts_bracket_fill does). */
function enWith(page, no, side, cell) {
  const re = new RegExp(`(\\| '''${no}''' \\|\\|(?: rowspan="\\d+" \\| 2 \\|\\|)? style="text-align:center;" \\|)  \\|\\|  \\|\\| (style="text-align:center;" \\|)  \\|\\|`);
  assert.ok(re.test(page), `row ${no} found blank`);
  return page.replace(re, (_, a, b) => side === 1 ? `${a} ${cell} ||  || ${b}  ||` : `${a}  ||  || ${b} ${cell} ||`);
}
const run = (en, hu, overrides = {}, obs = {}) => normalise({ ...parsePage(en, E27), hu: parseHuSchedule(hu) }, E27, obs, overrides, NOW);

test("the live Hungarian page (rev 29597793) parses: 127 matches numbered as English, Round 1 agrees, Round 2 blank — nothing changes", () => {
  const rows = parseHuSchedule(HU);
  assert.equal(rows.length, 127);
  const per = rows.reduce((a, r) => ((a[r.round] = (a[r.round] || 0) + 1), a), {});
  assert.deepEqual(per, { 1: 64, 2: 32, 3: 16, 4: 8, QF: 4, SF: 2, F: 1 });
  assert.equal(rows.filter((r) => r.round === "1" && r.p1 && r.p2).length, 64);
  assert.equal(rows.filter((r) => r.round === "2" && (r.p1 || r.p2)).length, 0);
  assert.deepEqual(validateHu(rows, parsePage(EN, E27).schedule, E27), []);
  const without = normalise(parsePage(EN, E27), E27, {}, {}, NOW);
  const withHu = run(EN, HU);
  assert.deepEqual(withHu.matches, without.matches, "a blank backup changes nothing");
  assert.equal(withHu.logs.filter((l) => /backup/.test(l.event)).length, 0);
});

test("Hungarian spelling: surname-first and accents meet English names; 'Szakai Motomu' is the one R1 row that doesn't, and the numbering check allows it", () => {
  assert.ok(sameName("Littler Luke", "Luke Littler"));
  assert.ok(sameName("Gábriel Clemens", "Gabriel Clemens"));
  assert.ok(!sameName("Szakai Motomu", "Motomu Sakai"));
  assert.ok(!sameName("Luke Littler", "Luke Humphries"));
});

test("fill: a blank English row gets the backup's pair when it is a known Draw pair — in the Draw's order, whatever order Hungarian uses; logged once", () => {
  const hu = huWith(huWith(HU, 65, "Adam Sevada", "Luke Littler"), 66, "Cullen Joe", "Scott Williams (dartsjátékos)|Scott Williams");
  const out = run(EN, hu);
  assert.deepEqual(names(byNo(out, 65)), ["Luke Littler", "Adam Sevada"], "Draw order, not Hungarian's");
  assert.deepEqual(names(byNo(out, 66)), ["Joe Cullen", "Scott Williams"]);
  assert.equal(byNo(out, 65).p1.key, "n:luke littler");
  assert.equal(byNo(out, 67).p1, null, "rows the backup leaves blank stay blank");
  const filled = out.logs.filter((l) => l.event === "darts.backup.filled");
  assert.deepEqual(filled.map((l) => [l.no, l.p1, l.p2]), [[65, "Luke Littler", "Adam Sevada"], [66, "Joe Cullen", "Scott Williams"]]);
  const again = run(EN, hu, {}, out.obs);
  assert.equal(again.logs.filter((l) => /backup/.test(l.event)).length, 0, "no repeat log");
  assert.deepEqual(again.matches, out.matches);
});

test("one name the Draw knows is enough when its Draw pair is complete (as cb00207 does for English); the other name may be a spelling variant", () => {
  const out = run(EN, huWith(HU, 65, "Litler Lukas", "Sevada Ádám"));
  assert.deepEqual(names(byNo(out, 65)), ["Luke Littler", "Adam Sevada"]);
});

test("half-known stays hidden: a named player whose Draw opponent is unknown, or names the Draw doesn't know, fill nothing", () => {
  const out = run(EN, huWith(huWith(HU, 65, "Rob Cross", null), 66, "Nobody Known", "Someone Else"));
  assert.deepEqual(names(byNo(out, 65)), [null, null]);
  assert.deepEqual(names(byNo(out, 66)), [null, null]);
  const out2 = run(EN, huWith(HU, 67, "Rob Cross", "Daryl Gurney"));
  assert.deepEqual(names(byNo(out2, 67)), [null, null], "two players with unknown opponents are not a pair");
});

test("English wins: a row English names (even one side) ignores the backup; an admin fixture wins too", () => {
  const en = enWith(EN, 65, 1, "[[Joe Cullen]]");
  const hu = huWith(huWith(HU, 65, "Luke Littler", "Adam Sevada"), 66, "Cor Dekker", "Ian White");
  const out = run(en, hu, { 66: { fixture: { p1: "Beau Greaves", p2: "Gabriel Clemens" } } });
  assert.deepEqual(names(byNo(out, 65)), ["Joe Cullen", "Scott Williams"], "English + its Draw opponent, not the backup");
  assert.deepEqual(names(byNo(out, 66)), ["Beau Greaves", "Gabriel Clemens"], "the admin fixture");
});

test("disagreement takes neither: a pair that isn't a Draw pair, a player English already places, a pair on two rows — each logged", () => {
  const notPair = run(EN, huWith(HU, 65, "Luke Littler", "Joe Cullen"));
  assert.deepEqual(names(byNo(notPair, 65)), [null, null]);
  assert.deepEqual(notPair.logs.filter((l) => l.event === "darts.backup.skipped").map((l) => [l.no, l.reason]), [[65, "not a draw pair"]]);

  const placed = run(enWith(EN, 70, 1, "[[Luke Littler]]"), huWith(HU, 65, "Luke Littler", "Adam Sevada"));
  assert.deepEqual(names(byNo(placed, 65)), [null, null]);
  assert.deepEqual(names(byNo(placed, 70)), ["Luke Littler", "Adam Sevada"], "English's row keeps its own fill");
  assert.ok(placed.logs.some((l) => l.event === "darts.backup.skipped" && l.no === 65 && l.reason === "already on another row"));

  const twice = run(EN, huWith(huWith(HU, 65, "Luke Littler", "Adam Sevada"), 71, "Adam Sevada", "Luke Littler"));
  assert.deepEqual(names(byNo(twice, 65)), [null, null]);
  assert.deepEqual(names(byNo(twice, 71)), [null, null]);
  assert.deepEqual(twice.logs.filter((l) => l.event === "darts.backup.skipped").map((l) => l.no).sort(), [65, 71]);
});

test("a backup that doesn't number its matches as English does is never used", () => {
  const en = parsePage(EN, E27).schedule;
  assert.ok(validateHu([], en, E27).length > 0, "no Menetrend");
  // Swap three Round 1 rows' numbers (six pairs out of place).
  let shifted = HU;
  for (const [a, b] of [[1, 5], [2, 6], [3, 7]]) shifted = shifted.replace(`| 0${a}. ||`, "| XX. ||").replace(`| 0${b}. ||`, `| 0${a}. ||`).replace("| XX. ||", `| 0${b}. ||`);
  assert.match(validateHu(parseHuSchedule(shifted), en, E27).join(), /round 1: 57 of 64/, "6 swapped + the Sakai spelling");
  assert.equal(backupNames([], en, []).fill.size, 0);
});

// ── the poll ─────────────────────────────────────────────────────────────

function stubFetch({ en = EN, hu = HU, huFails = false } = {}) {
  const calls = { en: 0, hu: 0 };
  const real = globalThis.fetch;
  const rev = (s) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    const page = u.hostname === "en.wikipedia.org" ? en : u.hostname === "hu.wikipedia.org" ? hu : null;
    if (page == null) throw new Error(`unexpected fetch ${url}`);
    calls[u.hostname.slice(0, 2)]++;
    if (u.hostname === "hu.wikipedia.org" && huFails) return new Response("nope", { status: 503 });
    if (u.searchParams.get("action") === "query") return Response.json({ query: { pages: [{ revisions: [{ revid: rev(page) }] }] } });
    return Response.json({ parse: { revid: rev(page), wikitext: page } });
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
const quiet = { log: () => {}, sleep: async () => {} };

test("the poll asks the backup only when a blank English row starts within 3 days, at most every 10 minutes; a backup failure never stops English", async () => {
  const parsed = parsePage(EN, E27);
  assert.equal(backupWanted(parsed, Date.parse("2026-12-16T12:00:00Z")), false, "20 Dec is more than 3 days off");
  assert.equal(backupWanted(parsed, Date.parse("2026-12-18T12:00:00Z")), true);
  assert.equal(E26.huTitle, undefined, "last year's replay never asks the backup");

  const env = { KV: kvShim() };
  const hu = huWith(HU, 65, "Luke Littler", "Adam Sevada");
  const f = stubFetch({ hu });
  try {
    let t = Date.parse("2026-12-16T12:00:00Z");
    await pollEvent(env, E27, t, { ...quiet, force: true });
    assert.equal(f.calls.hu, 0);
    t = Date.parse("2026-12-18T12:00:00Z");
    await pollEvent(env, E27, t, { ...quiet, force: true });
    assert.equal(f.calls.hu, 2, "revision, then the page");
    assert.equal(JSON.parse(env.KV.store.get(dhuKey("worlds", 2027))).rows.length, 127);
    const snap = JSON.parse(env.KV.store.get(dsnapKey("worlds", 2027)));
    assert.deepEqual(names(snap.matches.find((m) => m.no === 65)), ["Luke Littler", "Adam Sevada"]);
    await pollEvent(env, E27, t + 5 * 60_000, { ...quiet, force: true });
    assert.equal(f.calls.hu, 2, "not again within 10 minutes");
    await pollEvent(env, E27, t + 11 * 60_000, { ...quiet, force: true });
    assert.equal(f.calls.hu, 3, "revision only: unchanged");
  } finally { f.restore(); }

  const env2 = { KV: kvShim() };
  const logs = [];
  const g = stubFetch({ huFails: true });
  try {
    const r = await pollEvent(env2, E27, Date.parse("2026-12-18T12:00:00Z"), { log: (l) => logs.push(l), sleep: async () => {}, force: true });
    assert.equal(r.status, "written", "English still written");
    assert.ok(logs.some((l) => l.event === "darts.backup.error"));
    assert.equal(env2.KV.store.get(dhuKey("worlds", 2027)), undefined);
  } finally { g.restore(); }
});

test("a backup page that fails its checks is logged and not kept", async () => {
  const env = { KV: kvShim() };
  const logs = [];
  const f = stubFetch({ hu: HU.replace("==Menetrend==", "==Program==") });
  try {
    await pollEvent(env, E27, Date.parse("2026-12-18T12:00:00Z"), { log: (l) => logs.push(l), sleep: async () => {}, force: true });
    assert.ok(logs.some((l) => l.event === "darts.backup.bad"));
    assert.equal(env.KV.store.get(dhuKey("worlds", 2027)), undefined);
  } finally { f.restore(); }
});
