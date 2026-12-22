// v1.12 darts: read the Worlds' Wikipedia page (wikitext) into its Schedule
// (date, session, start time, order of play, round, players, set score, legs
// per set) and its Draw (bracket rounds, seeds, players, set score). Ported from
// the Phase 0 trial parser and widened for every layout seen so far:
//   - the settled 2026 page and the 2027 page (different Schedule markup);
//   - the 2026 page as edited DURING the event: players as {{PDCFlag|Name|avg=}}
//     in the Schedule, {{32TeamBracket}} sections, a commented-out finals bracket.

const LINK = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/;
const BOLD = /'{3}/g;

/** Wikitext without HTML comments (an editor may comment a whole bracket out). */
export const stripComments = (w) => String(w || "").replace(/<!--[\s\S]*?-->/g, "");

function plainText(cell) {
  return String(cell || "").replace(/&nbsp;/g, " ").replace(BOLD, "").replace(/\{\{[^}]*\}\}/g, "").replace(/\d+\.\d+/g, "").trim();
}

/** A Draw team (or Schedule player) template: {{#invoke:DartsRankings|PDCFlag|Name|avg=…}}, {{PDCFlag|Name|…}} or {{PDCFlag|txt=Name|flag=…}}. */
function templateName(t) {
  const txt = /PDCFlag\|[^}]*?txt=([^|}]+)/.exec(t);
  if (txt) return txt[1].trim() || null;
  const m = /PDCFlag\|([^|}=]+)(?:[|}])/.exec(t);
  return m ? m[1].trim() || null : null;
}

/** A Schedule player cell: { name, target } — the link target when there is one. */
export function playerOf(cell) {
  const c = String(cell || "");
  const m = LINK.exec(c);
  if (m) return { name: (m[2] || m[1]).trim(), target: m[1].trim() };
  if (/PDCFlag\|/.test(c)) { const n = templateName(c); return n ? { name: n, target: null } : null; }
  const text = plainText(c);
  return text ? { name: text, target: null } : null;
}

/**
 * A player's 3-dart average in a match: the figure after the name in a Schedule
 * cell (bold link, then "101.54"), or a template's avg= ; null when there is none.
 */
export function avgOf(cell) {
  const c = String(cell || "");
  const t = /\bavg=\s*(\d{2,3}(?:\.\d{1,2})?)/.exec(c);
  const plain = c.replace(/\{\{[^}]*\}\}/g, " ").replace(/\[\[[^\]]*\]\]/g, " ");
  const m = t || /(?:^|[\s'])(\d{2,3}\.\d{1,2})(?=[\s']*$)/.exec(plain);
  const v = m ? Number(m[1]) : null;
  return v != null && v >= 40 && v <= 130 ? v : null;
}

/** A Draw team cell's display name. */
export function drawName(team) {
  const t = String(team || "");
  const n = templateName(t);
  if (n) return n;
  const link = LINK.exec(t);
  if (link) return (link[2] || link[1]).trim();
  return plainText(t) || null;
}

const TRANSLIT = [["ü", "ue"], ["ö", "oe"], ["ä", "ae"], ["ß", "ss"], ["ł", "l"], ["ø", "o"], ["đ", "d"]];
/** A matching key for a name: lower case, ü→ue (and friends), accents folded, a "(darts player)" suffix dropped. */
export function nameKey(name) {
  let s = String(name || "").replace(/&nbsp;/g, " ").toLowerCase();
  for (const [a, b] of TRANSLIT) s = s.split(a).join(b);
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\s*\([^)]*\)\s*$/, "").replace(/[^a-z0-9' -]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * 1.12.2 · A2: a looser key for matching a country to a name. Accents fold to
 * their base letter (Östlund → ostlund, where nameKey gives oestlund) and every
 * other character goes (O’Connor and O'Connor meet), so the participants list
 * and the Schedule agree however each spells a name.
 */
export function looseKey(name) {
  return String(name || "").replace(/&nbsp;/g, " ").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l").replace(/ø/g, "o").replace(/đ/g, "d").replace(/ß/g, "ss")
    .replace(/\s*\([^)]*\)\s*$/, "").replace(/[^a-z0-9]/g, "");
}

/**
 * 1.12.2 · A2: each player's country code as the page gives it — the
 * participants' {{flagathlete|[[Name]]|ENG}} and any {{PDCFlag|txt=Name|flag=ENG}}
 * — keyed by looseKey(name). A name listed with two different codes is left out
 * (no flag rather than a wrong one).
 */
export function parseCountries(raw) {
  const w = stripComments(raw);
  const seen = new Map();
  const add = (name, code) => {
    const k = looseKey(name);
    if (!k || !/^[A-Z]{3}$/.test(code)) return;
    seen.set(k, seen.has(k) && seen.get(k) !== code ? null : code);
  };
  for (const [, cell, code] of w.matchAll(/\{\{flagathlete\|([^|}]*(?:\[\[[^\]]*\]\][^|}]*)?)\|([A-Z]{3})(?:\|[^}]*)?\}\}/g)) {
    const link = LINK.exec(cell);
    add(link ? (link[2] || link[1]) : cell.replace(BOLD, ""), code);
  }
  // A name inside an interlanguage link: {{flagathlete|{{ill|Darren Beveridge|de}}|SCO}} (the 2026 page).
  for (const [, name, code] of w.matchAll(/\{\{flagathlete\|\{\{(?:ill|interlanguage link)\|([^|}]+)[^}]*\}\}\|([A-Z]{3})(?:\|[^}]*)?\}\}/gi)) add(name.trim(), code);
  for (const [, body] of w.matchAll(/\{\{PDCFlag\|([^}]*)\}\}/g)) {
    const txt = /(?:^|\|)txt=([^|]+)/.exec(body), flag = /(?:^|\|)flag=([A-Z]{3})(?:\||$)/.exec(body);
    if (txt && flag) add(txt[1].trim(), flag[1]);
  }
  return Object.fromEntries([...seen].filter(([, c]) => c));
}

const num = (s) => { const d = String(s || "").replace(/\D/g, ""); return d ? Number(d) : null; };

/** Wikitext without citations: <ref …>…</ref> and <ref … /> (their titles are prose, not labels). */
export const stripRefs = (w) => String(w || "")
  .replace(/<ref\b[^>]*\/\s*>/gi, " ")
  // A paired citation never contains another <ref (an unclosed one is left to the tag sweep below).
  .replace(/<ref\b[^>]*>(?:(?!<ref\b)[\s\S])*?<\/ref\s*>/gi, " ")
  .replace(/<\/?ref\b[^>]*>/gi, " ");

/** Where the template opening at `i` ("{{") ends (index after its "}}"), braces balanced; -1 if it never closes. */
export function templateEnd(w, i) {
  let depth = 0;
  for (let j = i; j < w.length - 1; j++) {
    if (w[j] === "{" && w[j + 1] === "{") { depth++; j++; }
    else if (w[j] === "}" && w[j + 1] === "}") { depth--; j++; if (depth === 0) return j + 1; }
  }
  return -1;
}

// Notes and maintenance tags editors drop beside a name or a label. Their text is
// never a name, a score or a round: {{efn|…}}, {{refn|…}}, {{sfn|…}}, {{#tag:ref|…}},
// {{citation needed}}, {{cn}}, {{clarify}}, {{dubious}}, {{update}}.
const NOTE_TEMPLATES = /^\{\{\s*(?:efn(?:-[a-z]+)?|refn|sfn[a-z]*|#tag:ref|citation needed|cn|clarify|dubious|update|when|by whom|which|fact)\s*(?:\||\}\})/i;

/** Wikitext without HTML comments, citations and note templates. */
export function cleanWikitext(raw) {
  const w = stripRefs(stripComments(raw));
  let out = "", i = 0;
  for (;;) {
    const k = w.indexOf("{{", i);
    if (k < 0) { out += w.slice(i); break; }
    out += w.slice(i, k);
    const end = NOTE_TEMPLATES.test(w.slice(k, k + 40)) ? templateEnd(w, k) : -1;
    if (end > 0) { i = end; continue; }
    out += "{{"; i = k + 2;
  }
  return out;
}

/** A cell's text with layout wrappers unwrapped: {{nowrap|1=X}}, {{nobr|X}}, {{small|X}} → X; {{sortname|A|B}} → A B. */
const unwrap = (c) => String(c || "")
  .replace(/\{\{\s*sortname\s*\|([^|{}]+)\|([^|{}]+)(?:\|[^{}]*)?\}\}/gi, "$1 $2")
  .replace(/\{\{\s*(?:nowrap|nobr|small)\s*\|(?:1=)?((?:[^{}]|\{\{[^{}]*\}\})*)\}\}/gi, "$1");

/** Splits a row on "||" only outside {{templates}} and [[links]]: {{PDCFlag|Name||avg=86.93}} stays one cell. */
export function splitCells(line) {
  const cells = [];
  let depthT = 0, depthL = 0, cur = "";
  for (let j = 0; j < line.length; j++) {
    const two = line.slice(j, j + 2);
    if (two === "{{") { depthT++; cur += two; j++; continue; }
    if (two === "}}" && depthT > 0) { depthT--; cur += two; j++; continue; }
    if (two === "[[") { depthL++; cur += two; j++; continue; }
    if (two === "]]" && depthL > 0) { depthL--; cur += two; j++; continue; }
    if (two === "||" && !depthT && !depthL) { cells.push(cur); cur = ""; j++; continue; }
    cur += line[j];
  }
  cells.push(cur);
  return cells;
}

/** A bracket column's round from its label ("First round" … "Final") — a cross-check only (see parseDraw). */
function roundFromLabel(label) {
  // 21 Dec 2026: a citation in the First round's label ("Littler opens bid for third
  // consecutive …") made it Round 3 — 8 Round 1 matches moved, every parse failed its checks.
  const l = unwrap(stripRefs(label)).replace(/\{\{[^{}]*\}\}/g, " ").replace(BOLD, " ").replace(/<[^>]+>/g, " ");
  if (/quarter/i.test(l)) return 5;
  if (/semi/i.test(l)) return 6;
  if (/\bfinal\b/i.test(l)) return 7;
  if (/fourth|\b4th\b|last 16|round of 16\b/i.test(l)) return 4;
  if (/third|\b3rd\b|last 32|round of 32\b/i.test(l)) return 3;
  if (/second|\b2nd\b|last 64|round of 64\b/i.test(l)) return 2;
  if (/first|\b1st\b|last 128|round of 128\b/i.test(l)) return 1;
  return null;
}

/** A template body's top-level parameters ("| key = value", split outside nested {{…}} and [[…]]). */
function templateParams(body) {
  const params = {};
  let depthT = 0, depthL = 0, cur = null;
  const flush = () => {
    if (cur == null) return;
    const eq = cur.indexOf("=");
    if (eq > 0) params[cur.slice(0, eq).trim()] = cur.slice(eq + 1).trim();
  };
  for (let j = 0; j < body.length; j++) {
    const two = body.slice(j, j + 2);
    if (two === "{{") { depthT++; if (cur != null) cur += two; j++; continue; }
    if (two === "}}" && depthT > 0) { depthT--; if (cur != null) cur += two; j++; continue; }
    if (two === "[[") { depthL++; if (cur != null) cur += two; j++; continue; }
    if (two === "]]" && depthL > 0) { depthL--; if (cur != null) cur += two; j++; continue; }
    if (body[j] === "|" && !depthT && !depthL) { flush(); cur = ""; continue; }
    if (cur != null) cur += body[j];
  }
  flush();
  return params;
}

const BRACKET = /\{\{\s*(?:#invoke:\s*bracket\s*\|\s*)?(\d+)TeamBracket(?:-[\w-]+)?\s*(?=\||\n|\}\})/gi;

/** The Draw section's brackets, in page order: { size, params, labels: { rd: round | null } }. */
function drawBrackets(raw) {
  const w = cleanWikitext(raw);
  const start = w.search(/==\s*Draw\s*==/);
  if (start < 0) return [];
  let draw = w.slice(start);
  const stop = draw.search(/\n==\s*(Final statistics|Tournament statistics|Highest averages|Notes|References)\s*==/);
  if (stop > 0) draw = draw.slice(0, stop);
  const out = [];
  for (const m of draw.matchAll(BRACKET)) {
    const end = templateEnd(draw, m.index);
    if (end < 0) continue;
    const params = templateParams(draw.slice(m.index + m[0].length, end - 2));
    const labels = {};
    for (const [k, v] of Object.entries(params)) { const rd = /^RD(\d)$/i.exec(k); if (rd) labels[rd[1]] = roundFromLabel(v); }
    out.push({ size: Number(m[1]), params, labels });
  }
  return out;
}

/**
 * Each bracket's rounds from the bracket STRUCTURE, never its label words
 * (21 Dec 2026: a citation in a label froze darts). The section brackets are
 * the repeated size that holds the whole field (8 × 16, or 4 × 32, = 128): their
 * column 1 is Round 1. A bracket on its own is the finals, ending at the Final:
 * an 8-team one is the quarter-finals on. Column rd is then (first + rd − 1).
 * Returns Map(bracket → first round), or null when the shape is not one of
 * these (labels then decide, as before).
 */
function bracketStarts(brackets) {
  const count = new Map();
  for (const b of brackets) count.set(b.size, (count.get(b.size) || 0) + 1);
  let field = 0, sectionSize = 0;
  for (const [size, c] of count) if (c >= 2 && c * size > field) { field = c * size; sectionSize = size; }
  const rounds = Math.log2(field);
  if (!field || !Number.isInteger(rounds)) return null;
  const starts = new Map();
  for (const b of brackets) {
    const cols = Math.log2(b.size);
    if (!Number.isInteger(cols)) return null;
    if (b.size === sectionSize) starts.set(b, 1);
    else if (count.get(b.size) === 1 && b.size < field) starts.set(b, rounds - cols + 1);
    else return null;
  }
  return starts;
}

const SIZED = { 16: { 1: 1, 2: 2, 3: 3, 4: 4 }, 32: { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 }, 8: { 1: 5, 2: 6, 3: 7 } };

/** Every bracket column whose label names a different round than its position: [{ bracket, rd, position, label }]. */
export function drawLabelMismatches(raw) {
  const brackets = drawBrackets(raw);
  const starts = bracketStarts(brackets);
  if (!starts) return [];
  const out = [];
  brackets.forEach((b, i) => {
    for (const [rd, label] of Object.entries(b.labels)) {
      const position = starts.get(b) + Number(rd) - 1;
      if (label != null && label !== position) out.push({ bracket: i + 1, rd: Number(rd), position, label });
    }
  });
  return out;
}

/** Every match in the Draw's brackets: { round (1–7), p1, p2, seed1, seed2, s1, s2, walkover }. */
export function parseDraw(raw) {
  const brackets = drawBrackets(raw);
  const starts = bracketStarts(brackets);
  const out = [];
  const seen = new Set();
  for (const b of brackets) {
    const { params, labels } = b;
    const cols = starts ? Object.fromEntries(Array.from({ length: Math.log2(b.size) }, (_, k) => [k + 1, starts.get(b) + k])) : SIZED[b.size] || {};
    for (const [rd, sized] of Object.entries(cols)) {
      // By position when the shape is known; a label only for a shape that is not.
      const round = starts ? sized : labels[rd] ?? sized;
      const g = (kind, i) => unwrap(params[`RD${rd}-${kind}${String(i).padStart(2, "0")}`] ?? params[`RD${rd}-${kind}${i}`] ?? "");
      for (let n = 1; `RD${rd}-team${String(n).padStart(2, "0")}` in params || `RD${rd}-team${n}` in params; n += 2) {
        const r1 = g("score", n), r2 = g("score", n + 1);
        const p1 = drawName(g("team", n)), p2 = drawName(g("team", n + 1));
        const key = p1 && p2 ? `${round}|${[nameKey(p1), nameKey(p2)].sort().join("|")}` : null;
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        out.push({
          round, p1, p2,
          seed1: g("seed", n).replace(/&nbsp;/g, "").trim() || null, seed2: g("seed", n + 1).replace(/&nbsp;/g, "").trim() || null,
          s1: num(r1), s2: num(r2), walkover: /walkover|w\/o/i.test(r1 + r2),
        });
      }
    }
  }
  return out;
}

const DAY = /title=([A-Z][a-z]+day, \d{1,2} [A-Z][a-z]+(?: \d{4})?)\}\}([\s\S]*?)\{\{hidden end\}\}/g;
const MONTHS = { January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 };

/** A schedule day title → "YYYY-MM-DD" (a title without a year takes it from the event's first date). */
export function dayDate(title, firstDate) {
  const m = /, (\d{1,2}) ([A-Z][a-z]+)(?: (\d{4}))?$/.exec(title);
  if (!m) return null;
  const month = MONTHS[m[2]];
  const firstYear = Number(firstDate.slice(0, 4));
  const firstMonth = Number(firstDate.slice(5, 7));
  const year = m[3] ? Number(m[3]) : (month < firstMonth ? firstYear + 1 : firstYear);
  return `${year}-${String(month).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`;
}

/** Every match in the Schedule: { no, round (label), date, session, start, tz, p1, p2, winner, s1, s2, sets, walkover }. */
export function parseSchedule(raw, firstDate) {
  const w = cleanWikitext(raw);
  const a = w.search(/==\s*Schedule\s*==/);
  const b = w.search(/==\s*Draw\s*==/);
  if (a < 0) return [];
  const s = w.slice(a, b > a ? b : undefined);
  const rows = [];
  for (const [, title, body] of s.matchAll(DAY)) {
    const date = dayDate(title, firstDate);
    for (const [, table] of body.matchAll(/\{\|([\s\S]*?)\n\|\}/g)) {
      // 2026: a caption (|+ '''Evening session (19:00 [[Greenwich Mean Time|GMT]])''');
      // 2027: a header row (! … | Evening session (19:00 GMT)).
      const cap = /(\w+) session \((\d{1,2}:\d{2}) (?:\[\[)?([A-Za-z ]+)/.exec(table);
      const [session, start, tz] = cap ? [cap[1], cap[2].padStart(5, "0"), cap[3].trim()] : [null, null, null];
      let round = null;
      for (const line of table.split("\n")) {
        if (!/^\|\s*(?:'{3})?\d/.test(line) || !line.includes("||")) continue;
        const cells = splitCells(line.replace(/^\|/, "")).map((c) => unwrap(c).trim());
        const no = Number(cells[0].replace(BOLD, "").trim());
        let rest = cells.slice(1);
        if (/^(rowspan="?\d+"?\s*\|\s*)?(\d|QF|SF|F|Final|Quarter|Semi)/.test(rest[0]) && !rest[0].includes("[[") && !rest[0].includes("{{")) {
          round = rest[0].replace(/rowspan="?\d+"?\s*\|\s*/, "").trim();
          rest = rest.slice(1);
        }
        // A cell may open with attributes: style="text-align:center;" | Name
        rest = rest.map((c) => c.replace(/^(?:[a-z-]+="[^"]*"\s*)+\|\s*/, ""));
        const [c1, score, c2] = rest;
        const sc = /dart score\|(\d+)\|(\d+)/.exec(score || "");
        const sets = [...rest.slice(3).join(" ").matchAll(/dart score\|(\d+)\|(\d+)/g)].map((x) => ({ a: Number(x[1]), b: Number(x[2]) }));
        rows.push({
          no, round, date, session, start, tz,
          p1: playerOf(c1), p2: playerOf(c2),
          a1: avgOf(c1), a2: avgOf(c2),   // 3-dart averages, once played
          winner: /'{3}/.test(c1 || "") ? 1 : /'{3}/.test(c2 || "") ? 2 : null,
          s1: sc ? Number(sc[1]) : null, s2: sc ? Number(sc[2]) : null, sets,
          walkover: /walkover|w\/o/i.test(score || ""),
        });
      }
    }
  }
  return rows;
}
