// v1.12 darts: the operator's page (Adam only). GET /admin/darts serves a small
// page; its API needs `Authorization: Bearer <ADMIN_TOKEN>` (a worker secret,
// set by Adam, never committed). Without the secret every /admin/darts path is
// the ordinary 404. It lists every match with what was parsed (Schedule and
// Draw) and what is held or settled, and lets the operator confirm a parsed
// result, set or clear a result or walkover, or correct a fixture. Overrides
// always win and every one is logged (dadmin:<ev>:<year>:<iso>).
import { dsnapKey, dparseKey, dpollKey, dovrKey, dadminPrefix, rebuild, eventYear } from "./ingest.js";
import { NEED_SETS, ROUND_FROM_LABEL, eventYears } from "./config.js";
import { nameKey } from "./parse.js";

const getJ = (env, key) => env.KV.get(key, "json");
const LOG_TTL_S = 400 * 24 * 3600;

function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
const authorised = (env, request) => {
  const h = request.headers.get("authorization") || "";
  return !!env.ADMIN_TOKEN && h.startsWith("Bearer ") && safeEqual(h.slice(7), env.ADMIN_TOKEN);
};

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Darts operator</title>
<style>body{font:14px -apple-system,system-ui,sans-serif;margin:16px;background:#F5F3EE;color:#16181D}h1{font-size:18px}
table{border-collapse:collapse;width:100%;background:#fff}td,th{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}
.held{background:#FFF4D6}.final{background:#E8F5EC}.bad{color:#A3140F}button{font:inherit;margin:1px}input{font:inherit;width:3em}
#tok{width:22em}</style></head><body><h1>Darts operator</h1>
<p><input id="tok" type="password" placeholder="Admin token"> <button onclick="save()">Use token</button> <button onclick="load()">Refresh</button> <span id="st"></span></p>
<div id="out"></div>
<script>
const T=()=>sessionStorage.getItem("t")||"";function save(){sessionStorage.setItem("t",document.getElementById("tok").value);load()}
async function api(p,o={}){const r=await fetch(p,{...o,headers:{"content-type":"application/json",authorization:"Bearer "+T()}});return{s:r.status,b:await r.json().catch(()=>({}))}}
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
async function load(){const r=await api("/admin/darts/api/matches");const st=document.getElementById("st");if(r.s!==200){st.textContent="Not authorised";return}
const d=r.b;st.innerHTML="Revision "+esc(d.revid)+" · polled "+esc(d.lastPollAt)+(d.bad?' · <b class="bad">last parse bad: '+esc(d.bad.problems.join("; "))+'</b>':"")+(d.stuck?' · <b class="bad">NOT UPDATING since '+esc(new Date(d.stuck.since).toISOString())+": "+esc((d.stuck.problems||[d.stuck.error]).join("; "))+'</b>':"");
let h="<table><tr><th>#</th><th>Round</th><th>Session</th><th>Match</th><th>Parsed (schedule / draw)</th><th>Status</th><th>Override</th></tr>";
for(const m of d.matches){const cls=m.status==="final"||m.status==="walkover"?"final":m.held?"held":"";
h+='<tr class="'+cls+'"><td>'+m.no+"</td><td>"+m.roundLabel+"</td><td>"+esc(m.tournamentDay)+" "+esc(m.sessionStart)+"</td><td>"+esc(m.p1?.name||"?")+" v "+esc(m.p2?.name||"?")+
"</td><td>"+esc(m.parsed?.schedule)+" / "+esc(m.parsed?.draw)+"</td><td>"+esc(m.status)+(m.s1!=null?" "+m.s1+"-"+m.s2:"")+(m.held?" (held"+(m.heldReason?": "+esc(m.heldReason):"")+")":"")+(m.disputed?" DISPUTED":"")+(m.scheduleOnly?" SCHEDULE ONLY":"")+(m.overridden?" OVERRIDE":"")+
'</td><td><button onclick="ov('+m.no+',\\'confirm\\')">Confirm</button> <input id="a'+m.no+'"><input id="b'+m.no+'"><button onclick="ov('+m.no+',\\'result\\')">Set</button> <button onclick="ov('+m.no+',\\'walkover\\',1)">W/O p1</button><button onclick="ov('+m.no+',\\'walkover\\',2)">W/O p2</button> <button onclick="ov('+m.no+',\\'clear\\')">Clear</button></td></tr>'}
document.getElementById("out").innerHTML=h+"</table>"}
async function ov(no,action,winner){const body={no,action,winner,s1:Number(document.getElementById("a"+no)?.value),s2:Number(document.getElementById("b"+no)?.value)};
const r=await api("/admin/darts/api/override",{method:"POST",body:JSON.stringify(body)});if(r.s!==200)alert(r.b.error||r.s);load()}
document.getElementById("tok").value=T();if(T())load();
</script></body></html>`;

function defaultEvent(url, body) {
  const key = String(body?.event || url.searchParams.get("event") || "worlds");
  const year = Number(body?.year || url.searchParams.get("year") || eventYears().find((e) => e.key === key)?.year);
  return eventYear(key, year);
}

async function listMatches(env, e) {
  const [snap, parsed, poll, overrides] = await Promise.all([getJ(env, dsnapKey(e.key, e.year)), getJ(env, dparseKey(e.key, e.year)), getJ(env, dpollKey(e.key, e.year)), getJ(env, dovrKey(e.key, e.year))]);
  const sched = new Map((parsed?.schedule || []).map((r) => [r.no, r]));
  const drawBy = new Map((parsed?.draw || []).filter((m) => m.p1 && m.p2).map((m) => [`${m.round}|${[nameKey(m.p1), nameKey(m.p2)].sort().join("|")}`, m]));
  return {
    event: e.key, year: e.year, revid: snap?.revid ?? null, lastPollAt: poll?.lastPollAt ? new Date(poll.lastPollAt).toISOString() : null, bad: poll?.bad || null, stuck: poll?.stuck || null,
    matches: (snap?.matches || []).map((m) => {
      const r = sched.get(m.no);
      const dm = m.p1 && m.p2 ? drawBy.get(`${m.round}|${[nameKey(m.p1.name), nameKey(m.p2.name)].sort().join("|")}`) : null;
      return {
        ...m,
        parsed: {
          schedule: r ? (r.walkover ? "w/o" : r.s1 != null ? `${r.s1}-${r.s2}` : "—") : "missing",
          draw: dm ? (dm.walkover ? "w/o" : dm.s1 != null ? (nameKey(dm.p1) === nameKey(m.p1.name) ? `${dm.s1}-${dm.s2}` : `${dm.s2}-${dm.s1}`) : "—") : "not found",
        },
        override: overrides?.[m.no] || null,
      };
    }),
  };
}

async function override(env, e, body, nowMs) {
  const no = Number(body.no);
  const parsed = await getJ(env, dparseKey(e.key, e.year));
  const row = parsed?.schedule?.find((r) => r.no === no);
  if (!row) return { status: 404, body: { error: "no such match" } };
  const need = NEED_SETS[ROUND_FROM_LABEL[row.round]];
  const all = (await getJ(env, dovrKey(e.key, e.year))) || {};
  const before = all[no] || null;
  const next = { ...(before || {}) };
  const action = String(body.action || "");
  if (action === "confirm") { next.confirm = true; delete next.result; }
  else if (action === "result") {
    const s1 = Number(body.s1), s2 = Number(body.s2);
    if (!(Number.isInteger(s1) && Number.isInteger(s2) && Math.max(s1, s2) === need && Math.min(s1, s2) >= 0 && Math.min(s1, s2) < need)) {
      return { status: 400, body: { error: `a result must be ${need}-0 to ${need}-${need - 1} for either player` } };
    }
    next.result = { s1, s2 }; delete next.confirm;
  } else if (action === "walkover") {
    const w = Number(body.winner);
    if (w !== 1 && w !== 2) return { status: 400, body: { error: "winner must be 1 or 2" } };
    next.result = { walkover: w }; delete next.confirm;
  } else if (action === "fixture") {
    const f = body.fixture || {};
    next.fixture = Object.fromEntries(["p1", "p2", "date", "session", "start"].filter((k) => f[k]).map((k) => [k, String(f[k])]));
  } else if (action === "clear") {
    delete all[no];
  } else return { status: 400, body: { error: "action must be confirm, result, walkover, fixture or clear" } };
  const at = new Date(nowMs).toISOString();
  if (action !== "clear") all[no] = { ...next, by: "operator", at, ...(body.note ? { note: String(body.note).slice(0, 200) } : {}) };
  await env.KV.put(dovrKey(e.key, e.year), JSON.stringify(all));
  const entry = { at, action, no, before, after: all[no] || null };
  await env.KV.put(`${dadminPrefix(e.key, e.year)}${at}:${no}`, JSON.stringify(entry), { expirationTtl: LOG_TTL_S });
  console.log(JSON.stringify({ event: "darts.override", event_key: e.key, year: e.year, ...entry }));
  await rebuild(env, e, nowMs);
  const snap = await getJ(env, dsnapKey(e.key, e.year));
  return { status: 200, body: { ok: true, match: snap?.matches?.find((m) => m.no === no) || null, override: all[no] || null } };
}

/** /admin/darts routes. Null when not one of them; 404 for all of them when ADMIN_TOKEN is unset. */
export async function dartsAdminRoute(env, request, path, url, body, json, nowMs = Date.now()) {
  if (!path.startsWith("/admin/darts")) return null;
  if (!env.ADMIN_TOKEN) return json({ error: "not found" }, 404, env);
  if (request.method === "GET" && path === "/admin/darts") {
    return new Response(PAGE, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  if (!authorised(env, request)) return json({ error: "not found" }, 404, env, { "cache-control": "no-store" });
  const e = defaultEvent(url, body);
  if (!e) return json({ error: "no such event" }, 404, env);
  if (request.method === "GET" && path === "/admin/darts/api/matches") return json(await listMatches(env, e), 200, env, { "cache-control": "no-store" });
  if (request.method === "POST" && path === "/admin/darts/api/override") {
    const r = await override(env, e, body || {}, nowMs);
    return json(r.body, r.status, env, { "cache-control": "no-store" });
  }
  return json({ error: "not found" }, 404, env);
}
