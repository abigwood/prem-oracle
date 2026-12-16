// A backup source for names only: the Hungarian Wikipedia page's Schedule
// ("Menetrend"). It never carries results into the app and never overrides
// English: a backup row is used only for a match English leaves with NO name,
// and only when the pair it names is a known pair in the English Draw for that
// round (see backupNames in ingest.js). Everything else stays as English has it.
//
// The page numbers its matches as English does (01.–127.); validateHu checks
// that on every parse by comparing Round 1 pairs number by number, and a page
// that fails is never used.
import { stripComments, playerOf, looseKey } from "./parse.js";
import { ROUND_FROM_LABEL } from "./config.js";

export const HU_WIKI_API = "https://hu.wikipedia.org/w/api.php";

/** Hungarian round labels → the English Schedule's labels. */
const HU_ROUND = { Negyeddöntő: "QF", "Elődöntő": "SF", "Döntő": "F" };

/**
 * A name key that also meets a name written surname-first (Hungarian order):
 * its loose-folded words, sorted.
 */
export const wordsKey = (name) => String(name || "").replace(/&nbsp;/g, " ").replace(/\s*\([^)]*\)\s*$/, "")
  .split(/\s+/).map((w) => looseKey(w)).filter(Boolean).sort().join(" ");

/** Does a backup name and an English name mean the same player? */
export const sameName = (a, b) => !!a && !!b && (looseKey(a) === looseKey(b) || wordsKey(a) === wordsKey(b));

function huPlayer(cell) {
  // Flags ({{zászlóikon|ENG}}) and averages ({{Darts átlag|96,96}}) go first.
  const c = String(cell || "").replace(/\{\{[^{}]*\}\}/g, "").trim();
  if (!c) return null;
  const p = playerOf(c);
  return p?.name ? { name: p.name.replace(/'{2,}/g, "").trim() } : null;
}

/** Every Hungarian Schedule row: { no, round (English label), p1: { name } | null, p2 }. */
export function parseHuSchedule(raw) {
  const w = stripComments(raw);
  const a = w.indexOf("==Menetrend==");
  if (a < 0) return [];
  const rest = w.slice(a + 1);
  const b = rest.search(/\n==[^=]/);
  const s = b >= 0 ? rest.slice(0, b) : rest;
  const rows = [];
  for (const [, table] of s.matchAll(/\{\|([\s\S]*?)\n\|\}/g)) {
    let round = null;
    for (const line of table.split("\n")) {
      const m = /^\|\s*(\d+)\.\s*\|\|(.*)$/.exec(line);
      if (!m) continue;
      let cells = m[2].split("||").map((c) => c.trim());
      // The round cell: "rowspan=4| 2", "rowspan=\"4\" | 1", "Döntő" — then it is not a player.
      const rc = cells[0].replace(/^rowspan="?\d+"?\s*\|\s*/, "").trim();
      const label = /^\d$/.test(rc) ? rc : HU_ROUND[rc] || null;
      if (label && !rc.includes("[[") && !rc.includes("{{")) { round = label; cells = cells.slice(1); }
      rows.push({ no: Number(m[1]), round, p1: huPlayer(cells[0]), p2: huPlayer(cells[2]) });
    }
  }
  return rows;
}

/**
 * Checks before a backup parse is used. `schedule` is English's (the last good
 * parse). Returns the problems (none = good).
 */
export function validateHu(rows, schedule, e) {
  const problems = [];
  if (rows.length !== e.matches) problems.push(`backup schedule has ${rows.length} matches, expected ${e.matches}`);
  const nos = rows.map((r) => r.no).sort((x, y) => x - y);
  if (nos.some((n, i) => n !== i + 1)) problems.push("backup match numbers are not 1..N");
  const en = new Map(schedule.map((r) => [r.no, r]));
  let rounds = 0, r1 = 0, agree = 0;
  for (const h of rows) {
    const r = en.get(h.no);
    if (!r || ROUND_FROM_LABEL[h.round] !== ROUND_FROM_LABEL[r.round]) continue;
    rounds++;
    if (r.round === "1" && r.p1 && r.p2 && h.p1 && h.p2) {
      r1++;
      const same = (sameName(h.p1.name, r.p1.name) && sameName(h.p2.name, r.p2.name)) || (sameName(h.p1.name, r.p2.name) && sameName(h.p2.name, r.p1.name));
      if (same) agree++;
    }
  }
  if (rounds !== schedule.length) problems.push(`backup rounds agree on ${rounds} of ${schedule.length} match numbers`);
  // The numbering check: Round 1 is complete on both pages, number by number
  // (two may differ by spelling alone: Hungarian writes "Szakai Motomu" for Motomu Sakai).
  if (r1 < 60 || agree < r1 - 2) problems.push(`backup round 1: ${agree} of ${r1} pairs agree by match number`);
  return problems;
}

/**
 * The backup's names for rows English leaves blank. Rules (all must hold):
 *  - English's row has no name on either side, and no admin fixture names it;
 *  - the backup row has the same number and round;
 *  - the backup names resolve to English Draw players of that round (one each);
 *  - both named → they are one known Draw pair; one named → that player's one
 *    Draw pair names the opponent (as cb00207 does for English); none → nothing;
 *  - no player is already on another row of that round, and no pair lands on
 *    two numbers (either way: neither is used).
 * Names and their order come from the English Draw, never the backup's.
 * Returns { fill: Map(no → [p1, p2]), skipped: [{ no, reason }] }.
 */
export function backupNames(hu, schedule, draw, overrides = {}) {
  const fill = new Map(), skipped = [];
  if (!hu?.length) return { fill, skipped };
  const huBy = new Map(hu.map((h) => [h.no, h]));
  const drawRound = (round) => draw.filter((m) => m.round === round);
  const resolve = (round, name) => {
    if (!name) return null;
    const hits = new Map();
    for (const m of drawRound(round)) for (const p of [m.p1, m.p2]) if (p && sameName(p, name)) hits.set(looseKey(p), p);
    return hits.size === 1 ? [...hits.values()][0] : null;
  };
  const opponent = (round, name) => {
    const ms = drawRound(round).filter((m) => [m.p1, m.p2].some((p) => p && looseKey(p) === looseKey(name)));
    if (ms.length !== 1) return null;
    const m = ms[0];
    return looseKey(m.p1 || "") === looseKey(name) ? m.p2 || null : m.p1 || null;
  };
  const named = new Map(); // round → loose keys English (or an admin fixture) already places
  for (const r of schedule) {
    const fx = overrides[r.no]?.fixture || {};
    const round = ROUND_FROM_LABEL[r.round];
    if (!named.has(round)) named.set(round, new Set());
    for (const n of [fx.p1 ?? r.p1?.name, fx.p2 ?? r.p2?.name]) if (n) named.get(round).add(looseKey(n));
  }
  for (const r of schedule) {
    const fx = overrides[r.no]?.fixture || {};
    if (r.p1 || r.p2 || fx.p1 || fx.p2) continue;
    const h = huBy.get(r.no);
    if (!h || (!h.p1 && !h.p2)) continue;
    const round = ROUND_FROM_LABEL[r.round];
    if (ROUND_FROM_LABEL[h.round] !== round) { skipped.push({ no: r.no, reason: "round differs" }); continue; }
    const a = resolve(round, h.p1?.name), b = resolve(round, h.p2?.name);
    let pair = null;
    if (a && b) {
      if (opponent(round, a) && looseKey(opponent(round, a)) === looseKey(b)) pair = [a, b];
      else { skipped.push({ no: r.no, reason: "not a draw pair" }); continue; }
    } else if (a || b) {
      const x = a || b, o = opponent(round, x);
      if (o) pair = a ? [x, o] : [o, x];
    }
    if (!pair) continue;
    // The Draw's order: English's Schedule lists every pair as the Draw does
    // (126 of 126 last year), so a pick's sides stay put when English catches up.
    const dm = drawRound(round).find((m) => m.p1 && m.p2 && pair.every((p) => [m.p1, m.p2].some((q) => looseKey(q) === looseKey(p))));
    if (dm) pair = [dm.p1, dm.p2];
    if (pair.some((p) => named.get(round)?.has(looseKey(p)))) { skipped.push({ no: r.no, reason: "already on another row" }); continue; }
    fill.set(r.no, pair);
  }
  // A pair on two numbers: neither.
  const keyOf = (pair) => pair.map(looseKey).sort().join("|");
  const count = new Map();
  for (const pair of fill.values()) count.set(keyOf(pair), (count.get(keyOf(pair)) || 0) + 1);
  for (const [no, pair] of [...fill]) if (count.get(keyOf(pair)) > 1) { fill.delete(no); skipped.push({ no, reason: "pair on two rows" }); }
  return { fill, skipped };
}
