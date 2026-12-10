// 1.12.2 · recovery codes from the 2,048-word list: three words, 11 random
// bits each, unbiased; old 3-of-49 codes keep restoring; the collision retry
// stays. (Resets that span the change: recovery_reset.test.mjs.)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";
import { RECOVERY_WORDS } from "../src/recovery_words.js";
import { makeRecovery, makeLegacyRecovery, LEGACY_RECOVERY_WORDS, normRecovery } from "../src/logic.js";
import { kvShim } from "./notify_harness.mjs";
import { registrarNamespace } from "./registrar_harness.mjs";

const WORDS = new Set(RECOVERY_WORDS);

test("the worker's list is the approved list, word for word, and ships with its notice", () => {
  const approved = readFileSync(new URL("../../docs/recovery-wordlist-candidate.txt", import.meta.url), "utf8").split("\n").filter(Boolean);
  assert.equal(approved.length, 2048);
  assert.deepEqual([...RECOVERY_WORDS], approved);
  assert.equal(WORDS.size, 2048, "duplicates");
  const src = readFileSync(new URL("../src/recovery_words.js", import.meta.url), "utf8");
  assert.match(src, /scripts\/wordlist\/NOTICE\.md/);
  const notice = readFileSync(new URL("../../scripts/wordlist/NOTICE.md", import.meta.url), "utf8");
  assert.match(notice, /MIT/);
  assert.match(notice, /CC BY 3\.0 US/);
  // The original 49 are mostly kept; three were filtered out
  // by the list build (ball, berry, plum). Old codes that use them still restore:
  // /restore looks up what it is given and never checks a word list.
  assert.deepEqual(LEGACY_RECOVERY_WORDS.filter((w) => !WORDS.has(w)), ["ball", "berry", "plum"]);
});

test("normRecovery leaves every new word, and every code made of them, unchanged", () => {
  for (const w of RECOVERY_WORDS) {
    assert.match(w, /^[a-z]{3,7}$/);
    assert.equal(normRecovery(w), w);
    assert.equal(normRecovery(` ${w.toUpperCase()} `), w);
  }
  for (let i = 0; i < 2048; i += 3) {
    const code = [RECOVERY_WORDS[i], RECOVERY_WORDS[(i + 700) % 2048], RECOVERY_WORDS[(i + 1400) % 2048]].join("-");
    assert.equal(normRecovery(code), code);
    assert.equal(normRecovery(code.replace(/-/g, " ").toUpperCase()), code, "typed with spaces in capitals");
  }
});

test("11 bits a word, most significant first: the exact mapping, every index reachable", () => {
  const fixed = (arr) => (n) => { assert.equal(n, 5, "reads five bytes"); return Uint8Array.from(arr); };
  assert.equal(makeRecovery(fixed([0, 0, 0, 0, 0])), [0, 0, 0].map((i) => RECOVERY_WORDS[i]).join("-"));
  assert.equal(makeRecovery(fixed([255, 255, 255, 255, 255])), [2047, 2047, 2047].map((i) => RECOVERY_WORDS[i]).join("-"));
  // Word i takes bits [11i, 11i+11) of the 40; the last 7 bits are unused.
  const enc = (a, b, c) => {
    const n = (BigInt(a) << 29n) | (BigInt(b) << 18n) | (BigInt(c) << 7n) | 0x7fn; // trailing bits set: ignored
    return Uint8Array.from({ length: 5 }, (_, i) => Number((n >> BigInt(8 * (4 - i))) & 0xffn));
  };
  for (let i = 0; i < 2048; i++) {
    const j = (i * 7 + 3) % 2048, k = (i * 13 + 5) % 2048;
    assert.equal(makeRecovery(() => enc(i, j, k)), `${RECOVERY_WORDS[i]}-${RECOVERY_WORDS[j]}-${RECOVERY_WORDS[k]}`);
  }
});

test("new codes are three words, only from the new list, evenly spread (loose chi-square)", () => {
  const counts = new Map(RECOVERY_WORDS.map((w) => [w, 0]));
  const codes = 40_000;
  for (let i = 0; i < codes; i++) {
    const parts = makeRecovery((n) => crypto.getRandomValues(new Uint8Array(n))).split("-");
    assert.equal(parts.length, 3);
    for (const w of parts) {
      assert.ok(WORDS.has(w), `${w} is not on the list`);
      counts.set(w, counts.get(w) + 1);
    }
  }
  // 120,000 draws over 2,048 words: about 58.6 each. Chi-square has 2,047 degrees
  // of freedom (mean 2,047, sd ~64); 2,600 is over 8 sd out, so a fair generator
  // never fails it, and a byte%N-style bias of the old kind (or a stuck word) would.
  const expected = (codes * 3) / 2048;
  let chi = 0;
  for (const c of counts.values()) chi += (c - expected) ** 2 / expected;
  assert.ok(chi < 2600, `chi-square ${chi.toFixed(0)} is too high for a uniform draw`);
  assert.ok([...counts.values()].every((c) => c > 0), "a word was never drawn");
});

test("the legacy generator still makes the old 3-of-49 shape (used only by v1 resets)", () => {
  const code = makeLegacyRecovery(() => Uint8Array.from([0, 49, 98]));
  assert.equal(code, "ace-ace-ace");
});

// --- the routes --------------------------------------------------------------

function env() {
  return { KV: kvShim(), LEAGUE_REGISTRAR: registrarNamespace() };
}
const post = (e, path, body) => worker.fetch(new Request(`https://worker.test${path}`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
}), e);

test("an account created now gets a new-list code, and it restores", async () => {
  const e = env();
  const made = await (await post(e, "/league", { uid: "u-new", nickname: "Newbie" })).json();
  const parts = made.recovery.split("-");
  assert.equal(parts.length, 3);
  for (const w of parts) assert.ok(WORDS.has(w));
  const back = await (await post(e, "/restore", { code: made.recovery.toUpperCase().replace(/-/g, " ") })).json();
  assert.equal(back.uid, "u-new");
  assert.equal(back.recovery, made.recovery);
});

test("an old 3-of-49 code still restores its account, typed any way", async () => {
  const e = env();
  await e.KV.put("user:u-old", JSON.stringify({ nickname: "Old Timer", leagues: [], recovery: "amber-oracle-tulip" }));
  await e.KV.put("recovery:amber-oracle-tulip", JSON.stringify("u-old"));
  // A code using a word the new list dropped (berry) restores just the same.
  await e.KV.put("user:u-older", JSON.stringify({ nickname: "Older", leagues: [], recovery: "berry-ball-plum" }));
  await e.KV.put("recovery:berry-ball-plum", JSON.stringify("u-older"));
  assert.equal((await (await post(e, "/restore", { code: "Berry Ball Plum" })).json()).uid, "u-older");
  for (const typed of ["amber-oracle-tulip", "Amber Oracle Tulip", " AMBER-ORACLE-TULIP ", "amber oracle, tulip"]) {
    const res = await post(e, "/restore", { code: typed });
    assert.equal(res.status, 200, typed);
    const body = await res.json();
    assert.equal(body.uid, "u-old");
    assert.equal(body.recovery, "amber-oracle-tulip");
  }
  // Its owner using the app is never given a new code: an existing code is kept.
  await post(e, "/profile", { uid: "u-old", nickname: "Old Timer" });
  assert.equal(JSON.parse(await e.KV.get("user:u-old")).recovery, "amber-oracle-tulip");
});

test("a collision is retried (up to 10 draws) and never overwrites another account's code", async (t) => {
  const e = env();
  // Byte stream: the first two draws repeat a code already owned; the third is fresh.
  const taken = Uint8Array.from([1, 2, 3, 4, 5]);
  const fresh = Uint8Array.from([9, 8, 7, 6, 5]);
  const takenCode = makeRecovery(() => taken);
  await e.KV.put(`recovery:${takenCode}`, JSON.stringify("someone-else"));
  const queue = [taken, taken, fresh];
  const realGet = crypto.getRandomValues.bind(crypto);
  t.mock.method(crypto, "getRandomValues", (array) => {
    if (array.length === 5 && queue.length) { array.set(queue.shift()); return array; }
    return realGet(array);
  });
  const made = await (await post(e, "/league", { uid: "u-c", nickname: "Coll" })).json();
  assert.equal(made.recovery, makeRecovery(() => fresh));
  assert.equal(JSON.parse(await e.KV.get(`recovery:${takenCode}`)), "someone-else");
  assert.equal(queue.length, 0, "it did not retry");
});

test("ten collisions in a row fail closed: no account is given another's code", async (t) => {
  const e = env();
  const taken = Uint8Array.from([1, 2, 3, 4, 5]);
  const takenCode = makeRecovery(() => taken);
  await e.KV.put(`recovery:${takenCode}`, JSON.stringify("someone-else"));
  let draws = 0;
  const realGet = crypto.getRandomValues.bind(crypto);
  t.mock.method(crypto, "getRandomValues", (array) => {
    if (array.length === 5) { draws++; array.set(taken); return array; }
    return realGet(array);
  });
  const res = await post(e, "/league", { uid: "u-d", nickname: "Dup" });
  assert.notEqual(res.status, 200);
  assert.equal(draws, 10);
  assert.equal(JSON.parse(await e.KV.get(`recovery:${takenCode}`)), "someone-else");
});
