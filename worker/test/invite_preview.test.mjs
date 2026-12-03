// v1.10 F · the invite link preview: GET /join/<CODE> answers with Open Graph
// tags naming the league — escaped, whatever the name is — and sends a person
// on to the normal (GitHub Pages) invite link.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import worker from "../src/worker.js";
import { world, fx } from "./slots_harness.mjs";
import { escapeHtml, inviteCodeFrom, inviteTitle, invitePreviewHtml, INVITE_TAGLINE } from "../src/invite_preview.js";

async function page(names = {}, path) {
  const leagues = Object.keys(names).map((code) => ({ code, competitions: ["PL"], members: [{ uid: `o-${code}`, nick: "Kav" }] }));
  const s = world({ fixtures: [fx("PL", 23, 1, new Date(Date.now() + 86400e3).toISOString())], cutoff: null, leagues });
  for (const [code, name] of Object.entries(names)) {
    const league = JSON.parse(s.kv.store.get(`league:${code}`));
    s.kv.store.set(`league:${code}`, JSON.stringify({ ...league, name }));
  }
  const response = await s.call(() => worker.fetch(new Request(`https://w.test${path}`), s.env));
  const html = await response.text();
  const doc = new JSDOM(html).window.document;
  const meta = (key) => doc.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute("content") ?? null;
  return { response, html, doc, meta };
}

test("F7 · /join/<CODE>: og:title 'Join <league name>', the tagline, the fixed banner, and the normal invite link", async () => {
  const { response, meta, doc } = await page({ AAAAAA: "Barasti Prem" }, "/join/AAAAAA");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/html/);
  assert.equal(meta("og:title"), "Join Barasti Prem");
  assert.equal(meta("og:description"), "Call the score. Beat your mates.");
  assert.equal(meta("og:image"), "https://abigwood.github.io/prem-oracle/og/invite.png");
  assert.equal(meta("og:image:width"), "1200");
  assert.equal(meta("og:image:height"), "630");
  assert.equal(meta("og:url"), "https://abigwood.github.io/prem-oracle/?league=AAAAAA");
  assert.equal(meta("twitter:card"), "summary_large_image");
  assert.equal(meta("twitter:title"), "Join Barasti Prem");
  // A person goes straight on to the invite link the app already handles.
  assert.equal(doc.querySelector('meta[http-equiv="refresh"]').getAttribute("content"), "0; url=https://abigwood.github.io/prem-oracle/?league=AAAAAA");
  assert.equal(doc.querySelector("a").getAttribute("href"), "https://abigwood.github.io/prem-oracle/?league=AAAAAA");
  // Lower case in the path is the same league.
  assert.equal((await page({ AAAAAA: "Barasti Prem" }, "/join/aaaaaa")).meta("og:title"), "Join Barasti Prem");
});

test("F7 · a league name can never inject HTML: every hostile name is escaped, in the tags and on the page", async () => {
  const hostile = [
    `<script>alert(1)</script>`,
    `"><img src=x onerror=alert(1)>`,
    `' onmouseover='alert(1)`,
    `Pals & "Co" <b>bold</b>`,
    "`backtick` =equals= </title><meta property=og:title content=pwned>",
  ];
  for (const name of hostile) {
    const { html, doc, meta } = await page({ BBBBBB: name }, "/join/BBBBBB");
    assert.equal(meta("og:title"), inviteTitle(name), "the name reads exactly as typed (a long one cut with …)");
    assert.ok(meta("og:title").startsWith(`Join ${name.slice(0, 40)}`));
    assert.equal(doc.title, `${inviteTitle(name)} · Prem Oracle`);
    assert.equal(doc.querySelectorAll("script, img, b, iframe").length, 0, `markup leaked: ${name}`);
    assert.equal(doc.querySelectorAll('meta[property="og:title"]').length, 1, "no second og:title smuggled in");
    for (const el of doc.querySelectorAll("*")) for (const attr of el.attributes) assert.doesNotMatch(attr.name, /^on/, `event handler attribute: ${name}`);
    assert.ok(!html.includes(name) || !/[<>"'&]/.test(name), "never echoed raw");
  }
});

test("F7 · an unknown or malformed code gets the generic card and the app's front door; the page is locked down", async () => {
  const unknown = await page({}, "/join/ZZZZZZ");
  assert.equal(unknown.meta("og:title"), "Join a Prem Oracle league");
  assert.equal(unknown.meta("og:url"), "https://abigwood.github.io/prem-oracle/");
  for (const bad of ["/join/%3Cscript%3E", "/join/ABC", "/join/ABCDEFG", "/join/AB%22CD"]) {
    const p = await page({}, bad);
    assert.equal(p.response.status, 200, bad);
    assert.equal(p.meta("og:title"), "Join a Prem Oracle league", bad);
    assert.doesNotMatch(p.html, /<script/i, bad);
  }
  const { response } = await page({ AAAAAA: "Barasti Prem" }, "/join/AAAAAA");
  assert.equal(response.headers.get("content-security-policy"), "default-src 'none'; style-src 'unsafe-inline'; img-src https:");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("F7 · the pure pieces: escaping, the code, a long name cut with …", () => {
  assert.equal(escapeHtml(`<a href="x" onclick='y'>&`), "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;");
  assert.equal(inviteCodeFrom("/join/abc234"), "ABC234");
  assert.equal(inviteCodeFrom("/join/ABC23"), null);
  assert.equal(inviteCodeFrom("/join/ABC234/x"), null);
  assert.equal(inviteTitle(""), "Join a Prem Oracle league");
  assert.equal(inviteTitle("  Five-a-side \n Lads  "), "Join Five-a-side Lads");
  const long = inviteTitle("x".repeat(200));
  assert.equal(long.length, "Join ".length + 60);
  assert.ok(long.endsWith("…"));
  assert.match(invitePreviewHtml({ code: null, name: "" }), new RegExp(INVITE_TAGLINE.replace(/\./g, "\\.")));
});

test("F7 · the preview changes nothing else: no new field on /state, and the AASA still names only GitHub Pages' paths", async () => {
  const s = world({ fixtures: [fx("PL", 23, 1, new Date(Date.now() + 86400e3).toISOString())], cutoff: null,
    leagues: [{ code: "AAAAAA", competitions: ["PL"], members: [{ uid: "me", nick: "Taff" }] }] });
  const st = await s.get("/state?code=AAAAAA&uid=me");
  assert.ok(!("invite" in st) && !("og" in st));
  const aasa = await s.call(async () => (await worker.fetch(new Request("https://w.test/.well-known/apple-app-site-association"), s.env)).text());
  assert.doesNotMatch(aasa, /\/join\//);
});
