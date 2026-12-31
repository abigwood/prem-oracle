// 21 Dec 2026: Section 1's bracket label gained the day reports as citations —
// "<ref …>Day One: Littler opens bid for third consecutive World Championship
// crown …</ref>" — and roundFromLabel read "third": 8 Round 1 matches became
// Round 3 (R1 56, R3 24), every parse failed its checks, and darts stayed on the
// 02:44 revision. Citations are stripped before a label is read.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePage, validateParse, normalise } from "../src/darts/ingest.js";
import { parseDraw, stripRefs } from "../src/darts/parse.js";
import { eventYears } from "../src/darts/config.js";
import { FINAL_2026 } from "./darts_harness.mjs";

const E27 = eventYears().find((e) => e.year === 2027);
const E26 = eventYears().find((e) => e.year === 2026);
const LIVE = readFileSync(new URL("./fixtures/darts/worlds2027_2026-12-21_rev1392669128.wikitext", import.meta.url), "utf8");
const perRound = (draw) => draw.reduce((a, m) => ((a[m.round] = (a[m.round] || 0) + 1), a), {});

test("the live page (rev 1392669128, citations in the First round label) parses: 64 · 32 · 16 · 8 · 4 · 2 · 1, and passes its checks", () => {
  assert.match(LIVE, /opens bid for third consecutive/, "the citation that tripped it is in the fixture");
  const p = parsePage(LIVE, E27);
  assert.deepEqual(perRound(p.draw), { 1: 64, 2: 32, 3: 16, 4: 8, 5: 4, 6: 2, 7: 1 });
  assert.deepEqual(validateParse(p, E27), []);
  const out = normalise(p, E27, {}, {}, Date.parse("2026-12-21T11:00:00Z"));
  assert.equal(out.matches.length, 127);
  // Row 21 reads {{PDCFlag|Kim Huybrechts||avg=86.93}}: until 22 Dec the stray "||" split the
  // cell and English named nobody there (63 finals). Cells now split only outside templates.
  assert.equal(out.matches.filter((m) => m.round === 1 && m.status === "final").length, 64);
  assert.deepEqual([out.matches[20].p1.name, out.matches[20].p2.name], ["Kim Huybrechts", "Haruki Muramatsu"]);
});

test("stripRefs: paired and self-closing citations go, the label stays", () => {
  const label = `{{nowrap|1='''First round'''<br />''(best of 5 sets)''}}<br><ref name="Day One">{{cite web|title=Day One: Littler opens bid for third consecutive crown}}</ref><ref name="Day Two"/><REF name=x />`;
  const s = stripRefs(label);
  assert.ok(!/third|ref/i.test(s), s);
  assert.match(s, /First round/);
  // A label whose own words name its round is still read.
  const page = (rd1) => `==Draw==\n{{16TeamBracket\n| RD1=${rd1}\n| RD1-team01={{PDCFlag|A A}}\n| RD1-team02={{PDCFlag|B B}}\n}}\n`;
  assert.equal(parseDraw(page(label))[0].round, 1);
  assert.equal(parseDraw(page(`'''Third round'''<ref>First round report</ref>`))[0].round, 3);
});

test("last year's final page parses exactly as before", () => {
  const p = parsePage(FINAL_2026, E26);
  assert.deepEqual(perRound(p.draw), { 1: 64, 2: 32, 3: 16, 4: 8, 5: 4, 6: 2, 7: 1 });
  assert.deepEqual(validateParse(p, E26), []);
});
