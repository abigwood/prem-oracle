// v1.12 darts test harness: the real worker over shimmed KV, the real
// LeagueRegistrar and PickStore Durable Objects, a frozen clock, and the
// Wikipedia API answered from last year's (2025/26) page, time-sliced: a match
// not yet started is blank, one in play shows half its sets, a finished one its
// result — on the Schedule at once, on the Draw 3 minutes later. A round's
// players appear once the round before it (in the whole event) is over.
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";
import { kvShim } from "./notify_harness.mjs";
import { registrarNamespace } from "./registrar_harness.mjs";
import { pickNamespace } from "./slots_harness.mjs";
import { DARTS_CRON } from "../src/darts/ingest.js";
import { parseSchedule, parseDraw, nameKey } from "../src/darts/parse.js";
import { ukToUtc } from "../src/darts/config.js";

export const FINAL_2026 = readFileSync(new URL("./fixtures/darts/worlds2026_final.wikitext", import.meta.url), "utf8");
export const PAGE_2027 = readFileSync(new URL("./fixtures/darts/worlds2027_2026-12-07.wikitext", import.meta.url), "utf8");
export const INPROGRESS_2026 = readFileSync(new URL("./fixtures/darts/worlds2026_rev_inprogress.wikitext", import.meta.url), "utf8");
export const MIN = 60_000;
export const HOUR = 60 * MIN;
const FIRST = "2025-12-11";
const ROUND = { 1: 1, 2: 2, 3: 3, 4: 4, QF: 5, SF: 6, F: 7 };
const DUR = { 1: 70, 2: 70, 3: 85, 4: 85, 5: 110, 6: 120, 7: 160 }; // minutes a match takes, start to start
export const DRAW_LAG_MS = 3 * MIN;

/** Last year's matches with modelled times: { no, round, need, date, session, sessionStart, start, end, p1, p2, s1, s2, sets, walkover, winner }. */
export const MATCHES = (() => {
  const rows = parseSchedule(FINAL_2026, FIRST);
  const bySession = new Map();
  for (const r of rows) {
    const k = `${r.date}-${r.session}`;
    if (!bySession.has(k)) bySession.set(k, []);
    bySession.get(k).push(r);
  }
  const out = [];
  for (const list of bySession.values()) {
    list.sort((a, b) => a.no - b.no);
    list.forEach((r, i) => {
      const round = ROUND[r.round];
      const sessionStart = ukToUtc(r.date, r.start);
      const start = sessionStart + i * DUR[round] * MIN;
      out.push({ ...r, round, need: { 1: 3, 2: 3, 3: 4, 4: 4, 5: 5, 6: 6, 7: 7 }[round], sessionStart, start, end: start + (DUR[round] - 10) * MIN });
    });
  }
  return out.sort((a, b) => a.no - b.no);
})();
export const byNo = new Map(MATCHES.map((m) => [m.no, m]));
// A player is known once their own previous-round match has finished (as the draw fills in).
const FEEDS = new Map(MATCHES.map((m) => [m.no, [m.p1.name, m.p2.name].map((n) => MATCHES.find((x) => x.round === m.round - 1 && nameKey(n) && [x.p1.name, x.p2.name].some((y) => nameKey(y) === nameKey(n))))]));
const knownAt = (m, t) => m.round === 1 || FEEDS.get(m.no).every((f) => f && t >= f.end);

/** The page at time t. `vandal`: { no, from, s1, s2 } shows an illegal score on both Schedule and Draw from `from`. */
export function pageAt(t, { vandal = null } = {}) {
  const sched = new Map();
  const drawState = new Map();
  for (const m of MATCHES) {
    const known = knownAt(m, t);
    const vand = vandal && vandal.no === m.no && t >= vandal.from;
    const state = t < m.start ? "pre" : t < m.end ? "live" : "done";
    sched.set(m.no, { m, known, state, vand });
    drawState.set(`${m.round}|${[nameKey(m.p1.name), nameKey(m.p2.name)].sort().join("|")}`, { m, known, done: t >= m.end + DRAW_LAG_MS, vand });
  }
  // The Schedule: rebuild each match row.
  let w = FINAL_2026.replace(/^\|\s*(\d{1,3})\s*\|\|.*$/gm, (line, noText) => {
    const s = sched.get(Number(noText));
    if (!s) return line;
    const { m, known, state, vand } = s;
    const cells = line.replace(/^\|/, "").split("||").map((c) => c.trim());
    const head = /^(rowspan="?\d+"?\s*\|\s*)?(\d|QF|SF|F)\b/.test(cells[1]) && !cells[1].includes("[[") ? [cells[0], cells[1]] : [cells[0]];
    const name = (p, won) => (known ? (won ? `'''[[${p.name}]]'''` : `[[${p.name}]]`) : "");
    let score = "", sets = [];
    let w1 = false, w2 = false;
    if (vand) score = `{{dart score|${vandal.s1}|${vandal.s2}}}`;
    else if (state === "done") {
      if (m.walkover) { score = "[[Walkover|w/o]]"; w1 = m.winner === 1; w2 = m.winner === 2; }
      else { score = `{{dart score|${m.s1}|${m.s2}}}`; sets = m.sets; w1 = m.s1 > m.s2; w2 = m.s2 > m.s1; }
    } else if (state === "live" && !m.walkover) sets = m.sets.slice(0, Math.max(1, Math.floor(m.sets.length / 2)));
    const setCells = Array.from({ length: Math.max(m.sets.length, 5) }, (_, i) => (sets[i] ? `{{dart score|${sets[i].a}|${sets[i].b}}}` : ""));
    return `| ${[...head, name(m.p1, w1), score, name(m.p2, w2), ...setCells].join(" || ")}`;
  });
  // The Draw: blank unknown players and results not yet on it.
  w = w.replace(/\{\{#invoke:bracket\|(\d+)TeamBracket([\s\S]*?)\n\}\}/g, (block) => {
    const params = {};
    for (const [, k, , , , v] of block.matchAll(/\|[ \t]*(RD(\d+)-(team|score)(\d+))[ \t]*=[ \t]*([^\n]*)/g)) params[k] = v;
    const nameIn = (v) => (/PDCFlag\|([^|}=]+)/.exec(v) || [])[1]?.trim();
    const size = /(\d+)TeamBracket/.exec(block)[1];
    const roundOf = (rd) => (size === "8" ? { 1: 5, 2: 6, 3: 7 } : { 1: 1, 2: 2, 3: 3, 4: 4 })[rd];
    return block.replace(/^(\|[ \t]*RD(\d+)-(team|score)(\d+)[ \t]*=[ \t]*)([^\n]*)$/gm, (line, pre, rd, kind, nn) => {
      const n = Number(nn);
      const first = n % 2 === 1 ? n : n - 1;
      const pad = (i) => (nn.length === 2 ? String(i).padStart(2, "0") : String(i));
      const a = nameIn(params[`RD${rd}-team${pad(first)}`] || ""), b = nameIn(params[`RD${rd}-team${pad(first + 1)}`] || "");
      const st = a && b ? drawState.get(`${roundOf(Number(rd))}|${[nameKey(a), nameKey(b)].sort().join("|")}`) : null;
      if (!st) return line;
      if (kind === "team") return st.known ? line : `${pre}`;
      if (st.vand) return `${pre}${n === first ? vandal.s1 : vandal.s2}`;
      return st.done ? line : `${pre}`;
    });
  });
  return w;
}

export function makeWorld({ vandal = null } = {}) {
  const kv = kvShim();
  const env = { KV: kv, DARTS_ENABLED: "on", LEAGUE_REGISTRAR: registrarNamespace(), ALLOWED_ORIGIN: "https://abigwood.github.io", ADMIN_TOKEN: "test-admin-token-0123456789" };
  env.PICK_STORE = pickNamespace(env);
  const w = { env, kv, clock: Date.parse("2025-12-08T12:00:00Z"), calls: { revisions: 0, parse: 0, other: 0 }, logs: [], vandal, uaSeen: new Set() };
  const realNow = Date.now;
  const realFetch = globalThis.fetch;
  const realLog = console.log;
  const realSetTimeout = globalThis.setTimeout;
  w.run = async (fn) => {
    Date.now = () => w.clock;
    // The poll waits a second between its two Wikipedia requests; the replay's clock is frozen, so skip the wait.
    globalThis.setTimeout = (cb, ms, ...args) => realSetTimeout(cb, ms >= 1000 ? 0 : ms, ...args);
    console.log = (line) => { try { w.logs.push(JSON.parse(line)); } catch { w.logs.push(line); } };
    globalThis.fetch = async (url, init = {}) => {
      const u = new URL(String(url));
      if (u.hostname === "en.wikipedia.org") {
        w.uaSeen.add(init.headers?.["user-agent"]);
        const page = pageAt(w.clock, { vandal: w.vandal });
        const revid = [...page].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
        if (u.searchParams.get("action") === "query") { w.calls.revisions++; return Response.json({ query: { pages: [{ title: u.searchParams.get("titles"), revisions: [{ revid }] }] } }); }
        if (u.searchParams.get("action") === "parse") { w.calls.parse++; return Response.json({ parse: { title: u.searchParams.get("page"), revid, wikitext: page } }); }
      }
      w.calls.other++;
      throw new Error(`unexpected fetch ${url}`);
    };
    try { return await fn(); } finally { Date.now = realNow; globalThis.fetch = realFetch; console.log = realLog; globalThis.setTimeout = realSetTimeout; }
  };
  w.req = (method, path, body, headers = {}) => w.run(async () => {
    const r = await worker.fetch(new Request(`https://w.test${path}`, method === "GET" ? { headers } : { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }), env);
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json };
  });
  w.get = (path, headers) => w.req("GET", path, null, headers);
  w.post = (path, body, headers) => w.req("POST", path, body, headers);
  w.tick = (t) => { w.clock = t; return w.run(async () => {
    const jobs = [];
    await worker.scheduled({ cron: DARTS_CRON, scheduledTime: t }, env, { waitUntil: (p) => jobs.push(p) });
    await Promise.all(jobs);
  }); };
  w.kvJson = (key) => { const v = kv.store.get(key); return v == null ? null : JSON.parse(v); };
  w.snap = () => w.kvJson("dsnap:worlds:2026");
  w.match = (no) => w.snap()?.matches.find((m) => m.no === no);
  return w;
}

/** Days of last year's event: { date, day, first (first session start), sessions, matches }. */
export const DAYS = (() => {
  const by = new Map();
  for (const m of MATCHES) {
    if (!by.has(m.date)) by.set(m.date, []);
    by.get(m.date).push(m);
  }
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, ms]) => ({
    date, day: Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${FIRST}T00:00:00Z`)) / 86_400_000) + 1,
    first: Math.min(...ms.map((m) => m.sessionStart)), sessions: [...new Set(ms.map((m) => m.sessionStart))].sort((a, b) => a - b), matches: ms,
  }));
})();

/** The draw's seeds for last year (round 1). */
export const SEEDS = (() => {
  const s = new Map();
  for (const d of parseDraw(FINAL_2026).filter((x) => x.round === 1)) for (const [p, seed] of [[d.p1, d.seed1], [d.p2, d.seed2]]) s.set(nameKey(p), /^\d+$/.test(seed || "") ? Number(seed) : null);
  return s;
})();
