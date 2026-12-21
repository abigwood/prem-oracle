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

/** A bracket column's round from its label ("First round" … "Final"). */
/** Wikitext without citations: <ref …>…</ref> and <ref … /> (their titles are prose, not labels). */
export const stripRefs = (w) => String(w || "").replace(/<ref\b[^>]*\/>/gi, " ").replace(/<ref\b[^>]*>[\s\S]*?<\/ref\s*>/gi, " ");

function roundFromLabel(label) {
  // 21 Dec 2026: a citation in the First round's label ("Littler opens bid for third
  // consecutive …") made it Round 3 — 8 Round 1 matches moved, every parse failed its checks.
  const l = stripRefs(label).replace(BOLD, " ").replace(/<[^>]+>/g, " ");
  if (/quarter/i.test(l)) return 5;
  if (/semi/i.test(l)) return 6;
  if (/\bfinal\b/i.test(l)) return 7;
  if (/fourth/i.test(l)) return 4;
  if (/third/i.test(l)) return 3;
  if (/second/i.test(l)) return 2;
  if (/first/i.test(l)) return 1;
  return null;
}

/** Every match in the Draw's brackets: { round (1–7), p1, p2, seed1, seed2, s1, s2, walkover }. */
export function parseDraw(raw) {
  const w = stripComments(raw);
  const start = w.indexOf("==Draw==");
  if (start < 0) return [];
  let draw = w.slice(start);
  const stop = draw.search(/\n==\s*(Final statistics|Tournament statistics|Highest averages|Notes|References)\s*==/);
  if (stop > 0) draw = draw.slice(0, stop);
  const out = [];
  const seen = new Set();
  for (const [, size, body] of draw.matchAll(/\{\{(?:#invoke:bracket\|)?(\d+)TeamBracket([\s\S]*?)\n\}\}/g)) {
    const params = {};
    for (const [, k, v] of body.matchAll(/\|[ \t]*(RD\d+-(?:seed|team|score)\d+)[ \t]*=[ \t]*([^\n]*)/g)) params[k.trim()] = v.trim();
    const labels = {};
    for (const [, rd, label] of body.matchAll(/\|[ \t]*RD(\d)[ \t]*=([^\n]*)/g)) labels[rd] = roundFromLabel(label);
    const bySize = size === "16" ? { 1: 1, 2: 2, 3: 3, 4: 4 } : size === "32" ? { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 } : size === "8" ? { 1: 5, 2: 6, 3: 7 } : {};
    for (const [rd, sized] of Object.entries(bySize)) {
      const round = labels[rd] ?? sized;
      const g = (kind, i) => params[`RD${rd}-${kind}${String(i).padStart(2, "0")}`] ?? params[`RD${rd}-${kind}${i}`] ?? "";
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
  const w = stripComments(raw);
  const a = w.indexOf("==Schedule==");
  const b = w.indexOf("==Draw==");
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
        const cells = line.replace(/^\|/, "").split("||").map((c) => c.trim());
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
