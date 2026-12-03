// Build 41 · H2 (and later) Simulator API: the REAL worker, in-process, over HTTP
// on 127.0.0.1 — never production. The world is scripts/sim/scenario.mjs.
//
//   node scripts/sim/build41_h2_server.mjs STAGE [port]      (port 8787)
//
// Stages and leagues: see scenario.mjs. Any uid the app first asks /me about is
// enrolled as "Taff" in all four leagues.
import http from "node:http";
import worker from "../../worker/src/worker.js";
import { buildScenario } from "./scenario.mjs";

const STAGE = process.argv[2] || "pre";
const PORT = Number(process.argv[3] || 8787);
const { s, enrol } = await buildScenario(STAGE);
const log = [];
const net = { season: "ok", ms: 0 };
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === "/__log") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(log)); return; }
  // Build 46 · 32: GET /__net?season=ok|fail|slow&ms=N — make every league's SEASON
  // read (/state without a period) fail (503) or arrive slowly, to photograph the
  // League tab on a bad network.
  if (url.pathname === "/__net") { net.season = url.searchParams.get("season") || "ok"; net.ms = Number(url.searchParams.get("ms") || 0); res.end(JSON.stringify(net)); return; }
  const isSeason = url.pathname === "/state" && !url.searchParams.has("period");
  if (isSeason && net.season === "slow") await new Promise((r) => setTimeout(r, net.ms));
  if (isSeason && net.season === "fail") { res.writeHead(503, { "content-type": "application/json", "access-control-allow-origin": "*" }); res.end(JSON.stringify({ error: "Service unavailable" })); return; }
  const body = await new Promise((r) => { let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => r(b)); });
  log.push({ at: Date.now(), method: req.method, path: url.pathname + url.search });
  if (url.pathname === "/me") await enrol(url.searchParams.get("uid"));
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers[k] = v;
  const response = await s.call(() => worker.fetch(new Request(`https://api.local${url.pathname}${url.search}`, {
    method: req.method, headers, body: ["POST", "PUT"].includes(req.method) ? body : undefined,
  }), s.env));
  const out = {};
  response.headers.forEach((v, k) => { out[k] = v; });
  res.writeHead(response.status, out);
  res.end(Buffer.from(await response.arrayBuffer()));
});
server.listen(PORT, "127.0.0.1", () => console.log(`build 41 H2 sim API (${STAGE}) on http://127.0.0.1:${PORT}`));
