// Restore guard: rate limits on /restore, the one route where a guessed
// recovery code takes over an account.
//
// It runs inside ONE dedicated LeagueRegistrar Durable Object instance
// (RESTORE_GUARD_NAME), not a new class: a new class needs a migration, and
// Cloudflare refuses `wrangler rollback` across a migration, which would cut off
// the rollback targets. Older code never addresses this instance; its tables
// are created on first use here and are never touched by the league ops.
//
// Every restore RESERVES an attempt before the code is looked up, so parallel
// guesses cannot all slip past the count. A successful restore releases its
// reservation (successes never count); a failed one keeps it as a failure.
//
// Limits (failures only):
//   per IP (IPv6 by /64): IP_FAIL_LIMIT per rolling hour
//   global:               GLOBAL_MINUTE_LIMIT per rolling minute,
//                         GLOBAL_HOUR_LIMIT per rolling hour
// A global block reports `firstTrip` once per scope and window, so the worker
// logs and records it once rather than on every refused request.

export const RESTORE_GUARD_NAME = "restore-guard"; // never a league code: those are 6 chars of A–Z/2–9
export const IP_FAIL_LIMIT = 10;
export const GLOBAL_MINUTE_LIMIT = 10;
export const GLOBAL_HOUR_LIMIT = 60;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS restore_attempts (
  id    TEXT PRIMARY KEY,
  ipkey TEXT NOT NULL,
  ts    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS restore_attempts_ip ON restore_attempts (ipkey, ts);
CREATE TABLE IF NOT EXISTS restore_trips (
  scope  TEXT NOT NULL,
  win    INTEGER NOT NULL,
  ts     INTEGER NOT NULL,
  PRIMARY KEY (scope, win)
);
`;

const one = (sql, query, ...binds) => sql.exec(query, ...binds).toArray()[0];

/** The guard's ops over a Durable Object SQL handle. Synchronous: no await, so
 *  each op is atomic inside the object. */
export function restoreGuardOp(sql, op, args) {
  sql.exec(SCHEMA);
  const now = Number.isFinite(args?.now) ? args.now : Date.now();
  if (op === "guardRelease") {
    if (typeof args?.id === "string" && args.id) sql.exec("DELETE FROM restore_attempts WHERE id = ?", args.id);
    return { ok: true };
  }
  if (op !== "guardReserve") return null;
  const ipKey = typeof args?.ipKey === "string" && args.ipKey ? args.ipKey.slice(0, 64) : "unknown";
  sql.exec("DELETE FROM restore_attempts WHERE ts <= ?", now - HOUR);
  sql.exec("DELETE FROM restore_trips WHERE ts <= ?", now - 24 * HOUR);

  const ip = one(sql, "SELECT COUNT(*) AS n, MIN(ts) AS oldest FROM restore_attempts WHERE ipkey = ?", ipKey);
  if (Number(ip.n) >= IP_FAIL_LIMIT) {
    return { blocked: "ip", retryAfterS: Math.max(1, Math.ceil((Number(ip.oldest) + HOUR - now) / 1000)) };
  }
  const minute = one(sql, "SELECT COUNT(*) AS n, MIN(ts) AS oldest FROM restore_attempts WHERE ts > ?", now - MINUTE);
  const hour = one(sql, "SELECT COUNT(*) AS n, MIN(ts) AS oldest FROM restore_attempts");
  let scope = null, window = 0, retryAfterS = 0, count = 0;
  if (Number(minute.n) >= GLOBAL_MINUTE_LIMIT) {
    scope = "minute"; window = Math.floor(now / MINUTE); count = Number(minute.n);
    retryAfterS = Math.ceil((Number(minute.oldest) + MINUTE - now) / 1000);
  } else if (Number(hour.n) >= GLOBAL_HOUR_LIMIT) {
    scope = "hour"; window = Math.floor(now / HOUR); count = Number(hour.n);
    retryAfterS = Math.ceil((Number(hour.oldest) + HOUR - now) / 1000);
  }
  if (scope) {
    const trip = sql.exec("INSERT OR IGNORE INTO restore_trips (scope, win, ts) VALUES (?, ?, ?)", scope, window, now);
    return { blocked: "global", scope, count, retryAfterS: Math.max(1, retryAfterS), firstTrip: Number(trip.rowsWritten) === 1 };
  }
  const id = crypto.randomUUID();
  sql.exec("INSERT INTO restore_attempts (id, ipkey, ts) VALUES (?, ?, ?)", id, ipKey, now);
  return { ok: true, id };
}

/** Expand an IPv6 address to its eight groups (null if it is not one). */
function ipv6Groups(ip) {
  if (!ip.includes(":")) return null;
  const [head, tail = null] = ip.split("::");
  const parts = (s) => (s ? s.split(":") : []);
  const h = parts(head), t = tail === null ? [] : parts(tail);
  if (tail === null && h.length !== 8) return null;
  const groups = [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
  return groups.map((g) => g.toLowerCase().replace(/^0+(?=.)/, ""));
}

/** The client a limit applies to: IPv4 as is, IPv6 by its /64 (one subscriber
 *  usually holds a whole /64). Hashed, so no raw address is stored. */
export async function restoreIpKey(request) {
  const raw = String(request?.headers?.get?.("cf-connecting-ip") || "").trim();
  const v6 = ipv6Groups(raw);
  const scope = v6 ? `${v6.slice(0, 4).join(":")}::/64` : (raw || "unknown");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`prem-oracle/restore-guard/v1\n${scope}`));
  return [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}
