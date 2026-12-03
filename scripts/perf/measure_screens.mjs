// Build 44 · 26: tap-to-content timings for every screen, against the REAL
// worker (in-process) with a modelled phone network. Never production.
//
//   node scripts/perf/measure_screens.mjs [rttMs=170] [stage=s3r] [revealExtraMs=0]
//
// revealExtraMs adds server time to /reveal-slot only, to model a slow answer
// on a real phone (a Durable Object waking up, production KV reads).
//
// Each request waits one round trip (rttMs, 4G-like) on top of the worker's own
// in-process time. Each screen is timed from the tap until its content (not a
// skeleton) is in the DOM, and the requests the app made meanwhile are listed
// with their start offset, so a waterfall (one after another) is visible.
import { buildScenario } from "../sim/scenario.mjs";
import { bootDevice } from "../../test/boot_harness.mjs";

const RTT = Number(process.argv[2] || 170);
const STAGE = process.argv[3] || "s3r";
const REVEAL_EXTRA = Number(process.argv[4] || 0);
const UID = "perfTaff";
const { s, enrol } = await buildScenario(STAGE, { log: () => {} });
await enrol(UID);

const STORAGE = { prem_oracle_uid: UID, prem_oracle_name: "Taff", prem_oracle_leagues: JSON.stringify(["AAAAAA", "BBBBBB", "CCCCCC", "DDDDDD"]),
  prem_oracle_active_league: "AAAAAA", [`prem_oracle_recovery_ack:${UID}`]: "1" };
const net = { delayMs: (href) => RTT + (String(href).includes("/reveal-slot") ? REVEAL_EXTRA : 0), log: [] };
const rows = [];

async function until(d, test, limit = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < limit) {
    if (test()) return Date.now() - t0;
    await new Promise((r) => setTimeout(r, 2));
  }
  return null;
}

/** Taps (or runs `act`), then waits for `ready`; logs requests made meanwhile. */
async function measure(d, name, act, ready) {
  const from = net.log.length;
  const started = Date.now();
  await act();
  const ms = await until(d, ready);
  await d.settle(10);
  const reqs = net.log.slice(from).filter((r) => r.start >= started - 1)
    .map((r) => `${r.path.split("?")[0]} +${r.start - started}→${r.end - started}ms (worker ${r.workerMs}ms)`);
  rows.push({ name, ms, reqs });
}
const click = (d, sel) => () => {
  const el = d.doc.querySelector(sel);
  if (!el) throw new Error(`nothing to tap: ${sel}`);
  el.dispatchEvent(new d.win.MouseEvent("click", { bubbles: true, cancelable: true }));
};
const has = (d, sel) => () => !!d.doc.querySelector(sel);

// 1 · First-ever open (nothing cached on the phone).
let started = Date.now();
const cold = await bootDevice(s, { storage: STORAGE, net });
rows.push({ name: "App open, first ever (to settled)", ms: Date.now() - started, reqs: net.log.map((r) => `${r.path.split("?")[0]} +${r.start - started}→${r.end - started}ms (worker ${r.workerMs}ms)`) });
const saved = cold.storage();
cold.close();

// 2 · Re-open with this phone's copy (warm).
net.log.length = 0;
started = Date.now();
const d = await bootDevice(s, { storage: saved, net });
rows.push({ name: "App open, again (to settled)", ms: Date.now() - started, reqs: net.log.map((r) => `${r.path.split("?")[0]} +${r.start - started}→${r.end - started}ms (worker ${r.workerMs}ms)`) });

await measure(d, "League tab", click(d, '.bottom-nav [data-view="league"]'), has(d, ".tr-list .tr-d, .board-d .tr-d"));
await measure(d, "Mates' picks (first visit)", click(d, "[data-see-mates]"), has(d, ".md-rows li, .md-hub-row"));
await measure(d, "Mates' picks → back", click(d, "[data-md-close]"), has(d, ".bottom-nav"));
await measure(d, "League tab (again)", click(d, '.bottom-nav [data-view="league"]'), has(d, ".tr-list .tr-d, .board-d .tr-d"));
await measure(d, "Mates' picks (second visit)", click(d, "[data-see-mates]"), has(d, ".md-rows li, .md-hub-row"));
await measure(d, "My Picks tab", click(d, '.bottom-nav [data-view="picks"]'), has(d, ".pk-card[data-pick-row]"));
const played = d.doc.querySelector('.pk-card.is-finished [data-expand-pick]');
if (played) await measure(d, "Opened played match (picks and points)", click(d, '.pk-card.is-finished [data-expand-pick]'), has(d, ".pp-row"));
await measure(d, "My Picks tab (back to list)", click(d, "[data-pk-back]"), has(d, ".pk-card[data-pick-row]"));
const open = d.doc.querySelector('.pk-card[data-row-state="open"] [data-expand-pick]');
if (open) {
  await measure(d, "Opened unplayed match (pick screen)", click(d, '.pk-card[data-row-state="open"] [data-expand-pick]'), has(d, ".pk-detail .pd-save"));
  if (d.doc.querySelector(".pk-detail [data-whos-in]")) await measure(d, "Who's in", click(d, ".pk-detail [data-whos-in]"), has(d, ".whos-row, .whos-names"));
}
await measure(d, "Results tab", click(d, '.bottom-nav [data-view="results"]'), has(d, "[data-results-game]"));
if (d.doc.querySelector("[data-results-game]")) await measure(d, "Results → mates' sheet", click(d, "[data-results-game]"), has(d, ".sheet-d-row"));
d.close();

console.log(`\nScreens, ${STAGE}, network round trip ${RTT}ms per request (worker in-process)${REVEAL_EXTRA ? `, /reveal-slot +${REVEAL_EXTRA}ms` : ""}\n`);
for (const r of rows) {
  console.log(`${String(r.ms ?? "NEVER").padStart(6)} ms  ${r.name}`);
  for (const q of r.reqs) console.log(`            ${q}`);
}
process.exit(0);
