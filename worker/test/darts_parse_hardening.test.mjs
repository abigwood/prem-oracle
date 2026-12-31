// 22 Dec 2026, after the 21 Dec freeze: rounds come from the bracket's STRUCTURE
// (its position in the Draw), never its label words; citations, notes and layout
// templates are cleaned out before anything is read; Schedule cells split only
// outside templates. Every odd-but-valid edit below must parse to exactly what
// the clean page does — and pass its checks.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePage, validateParse } from "../src/darts/ingest.js";
import { parseDraw, drawLabelMismatches, splitCells, cleanWikitext } from "../src/darts/parse.js";
import { eventYears } from "../src/darts/config.js";
import { FINAL_2026, INPROGRESS_2026 } from "./darts_harness.mjs";

const E27 = eventYears().find((e) => e.year === 2027);
const E26 = eventYears().find((e) => e.year === 2026);
const fx = (f) => readFileSync(new URL(`./fixtures/darts/${f}`, import.meta.url), "utf8");
const LIVE = fx("worlds2027_2026-12-21_rev1392669128.wikitext");
const BASE = parsePage(LIVE, E27);

/** Replaces every match of `re` with `fn`, and insists it changed something. */
const edit = (text, re, fn) => {
  const out = text.replace(re, fn);
  assert.notEqual(out, text, `the edit ${re} applied`);
  return out;
};
const LABEL = /^(\| RD\d=)(.*)$/gm;              // a bracket column label line
const TEAM = /^(\| RD\d-team\d+ = )(\{\{PDCFlag\|[^}]*\}\})/gm;
const SCHED_CELL = /(\|\| )(\{\{PDCFlag\|[^}]*\}\})( \|\|)/g;

const VARIANTS = {
  "citations in every label, after every Draw team and Schedule player (some with || inside)": (w) => {
    w = edit(w, LABEL, (_, a, b) => `${a}${b}<ref name="x">{{cite web|title=Third round report: semi-final hopes || Final}}</ref>`);
    w = edit(w, TEAM, (_, a, b) => `${a}${b}<ref>Withdrew from the second round || replaced</ref>`);
    return edit(w, SCHED_CELL, (_, a, b, c) => `${a}${b}<ref name="Day One" />${c}`);
  },
  "notes and maintenance tags ({{efn}}, {{cn}}, {{#tag:ref}})": (w) => {
    w = edit(w, LABEL, (_, a, b) => `${a}${b}{{efn|The third round was moved to the semi-final day.}}`);
    w = edit(w, TEAM, (_, a, b) => `${a}${b}{{cn|date=December 2026}}`);
    return edit(w, SCHED_CELL, (_, a, b, c) => `${a}${b}{{#tag:ref|Final {{!}}{{!}} note|group=n}}${c}`);
  },
  "HTML comments inside labels and cells": (w) => {
    w = edit(w, LABEL, (_, a, b) => `${a}<!-- Fourth round -->${b}<!-- quarter -->`);
    return edit(w, SCHED_CELL, (_, a, b, c) => `${a}<!-- 3 || 0 -->${b}${c}`);
  },
  "no labels at all": (w) => edit(w, /^\| RD\d=.*\n/gm, ""),
  "labels naming the wrong round": (w) => edit(w, /First round/g, "Second round"),
  "labels in other words (Round of 128, Last 64, 3rd round)": (w) =>
    edit(edit(edit(w, /First round/g, "Round of 128"), /Second round/g, "Last 64"), /Third round/g, "3rd round"),
  "layout templates around Draw teams ({{nowrap}})": (w) => edit(w, TEAM, (_, a, b) => `${a}{{nowrap|${b}}}`),
  "two parameters on one line": (w) => edit(w, /^(\| RD1-team(\d+) = .*)\n(\| RD1-score\2\s*=.*)$/gm, "$1 $3"),
  "{{#invoke:bracket|…}} ↔ {{…TeamBracket}}, and a capital Bracket": (w) =>
    edit(edit(w, /\{\{#invoke:bracket\|16TeamBracket/g, "{{16TeamBracket"), /\{\{8TeamBracket/g, "{{#invoke:Bracket|8TeamBracket"),
  "the finals bracket moved below the sections": (w) => {
    const a = w.indexOf("{{8TeamBracket");
    const b = w.indexOf("\n}}", a) + 3;
    const finals = w.slice(a, b);
    const first = w.indexOf("{{#invoke:bracket|16TeamBracket");
    assert.ok(a > 0 && first > 0 && a < first, "the finals come first in this revision");
    const rest = w.slice(0, a) + w.slice(b);
    const last = rest.lastIndexOf("{{#invoke:bracket|16TeamBracket");
    const end = rest.indexOf("\n}}", last) + 3;
    return rest.slice(0, end) + "\n" + finals + rest.slice(end);
  },
  "a stray || inside a Schedule player template": (w) => edit(w, "{{PDCFlag|Max Hopp|avg=97.73|b=1}}", () => "{{PDCFlag|Max Hopp||avg=97.73|b=1}}"),
  "spaced section headings (== Draw ==, == Schedule ==)": (w) => edit(edit(w, "==Draw==", () => "== Draw =="), "==Schedule==", () => "== Schedule =="),
};

for (const [name, fn] of Object.entries(VARIANTS)) {
  test(`odd but valid: ${name} — parses exactly as the clean page, and passes its checks`, () => {
    const p = parsePage(fn(LIVE), E27);
    assert.deepEqual(validateParse(p, E27), []);
    // Moving a whole bracket moves its matches in the list, never their rounds or contents.
    const order = (d) => (/moved/.test(name) ? d.map((m) => JSON.stringify(m)).sort() : d);
    assert.deepEqual(order(p.draw), order(BASE.draw));
    assert.deepEqual(p.schedule, BASE.schedule);
  });
}

test("a label naming another round is reported, never obeyed", () => {
  assert.deepEqual(drawLabelMismatches(LIVE), [], "the live page's labels agree with their positions");
  const wrong = drawLabelMismatches(LIVE.replace(/First round/g, "Third round"));
  assert.equal(wrong.length, 8, "one per section");
  assert.deepEqual(wrong[0], { bracket: 2, rd: 1, position: 1, label: 3 });
});

test("every saved page parses its Draw by position exactly as it did by label", () => {
  for (const [raw, e] of [[FINAL_2026, E26], [INPROGRESS_2026, E26], [fx("worlds2026_live_rev1390551896.wikitext"), E26],
    [fx("worlds2027_2026-12-15_rev1391743315.wikitext"), E27], [fx("worlds2027_2026-12-20_rev1392581565.wikitext"), E27], [LIVE, E27]]) {
    assert.deepEqual(drawLabelMismatches(raw), []);
    assert.deepEqual(validateParse(parsePage(raw, e), e), []);
  }
});

test("a bracket whose shape is not known still takes its label (one bracket on its own)", () => {
  const page = (size, rd1) => `==Draw==\n{{${size}TeamBracket\n| RD1=${rd1}\n| RD1-team01={{PDCFlag|A A}}\n| RD1-team02={{PDCFlag|B B}}\n}}\n`;
  assert.equal(parseDraw(page(16, "'''Third round'''"))[0].round, 3);
  assert.equal(parseDraw(page(8, "Quarter-finals"))[0].round, 5);
  assert.equal(parseDraw(page(8, ""))[0].round, 5, "no label: the size's usual place");
});

test("splitCells and cleanWikitext", () => {
  assert.deepEqual(splitCells(" 21 || {{PDCFlag|Kim Huybrechts||avg=86.93}} || {{dart score|0|3}} || [[A||B]] "),
    [" 21 ", " {{PDCFlag|Kim Huybrechts||avg=86.93}} ", " {{dart score|0|3}} ", " [[A||B]] "]);
  const c = cleanWikitext(`a<!-- x -->b<ref>r {{cite|t=1}}</ref>c<ref name=y/>d{{efn|n {{x}} y}}e{{nowrap|keep}}f<ref name="open">`);
  assert.equal(c.replace(/\s+/g, ""), "abcde{{nowrap|keep}}f");
});
