// v1.12 tennis: run football's own league flows (join, leave, rename, kick,
// league delete, account delete, recovery reset) on tennis data, unchanged, by
// handing them a KV VIEW:
//
//   league:<CODE>          ⇄ tleague:<CODE>     tennis leagues live in their own key
//                                               space, so every football sweep that
//                                               lists `league:` (weekly loop, podiums,
//                                               stats) never sees one, and a 1.11 app
//                                               that types a tennis code into football
//                                               /join simply gets "league not found".
//                                               Each tleague write carries { slam, year }
//                                               as KV metadata, so the cron can list one
//                                               slam's leagues without reading them.
//   intent:account:<uid>   ⇄ tintent:account:<uid>
//                                               an account deletion's tennis pass keeps
//                                               its own resumable intent.
//   user:<uid>             .leagues ⇄ .tennisLeagues
//                                               the SAME account record (one nickname,
//                                               one recovery code), but the flows only
//                                               ever see and edit the tennis list; the
//                                               football list is preserved on every write.
//
// Everything else — member:<CODE>:<uid>, other intents, recovery:*, the registrar
// Durable Object — is shared as-is: invite codes are unique across both sports.
// Pushes are disabled in the view (Phase 3 sends tennis notifications).
//
// Modes (what an account-level delete may do through the view):
//   "flows"   (default) deleting an account record or a recovery code is refused
//             while the account still has football leagues — a failed tennis
//             join can never take a football account.
//   "account" the tennis pass of /account/delete: the account record, its
//             recovery code and its push record are NEVER deleted here (only its
//             tennis list is emptied); the football pass that follows erases them.
//   "reset"   /admin/recovery-reset located through a tennis league: recovery
//             codes are rotated exactly as football does.

const mapKey = (key) => (key.startsWith("league:") ? `tleague:${key.slice(7)}`
  : key.startsWith("intent:account:") ? `t${key}` : key);
const unmapKey = (key) => (key.startsWith("tleague:") ? `league:${key.slice(8)}`
  : key.startsWith("tintent:account:") ? key.slice(1) : key);
const isUser = (key) => key.startsWith("user:");

function toView(record) {
  if (!record || typeof record !== "object") return record;
  const { tennisLeagues, ...rest } = record;
  return { ...rest, leagues: tennisLeagues || [] };
}

/** KV metadata for a tennis league record: lets the cron list a slam's leagues. */
export function leagueMetadata(value) {
  try {
    const v = typeof value === "string" ? JSON.parse(value) : value;
    return v && v.slam ? { slam: v.slam, year: v.year } : undefined;
  } catch { return undefined; }
}

export function tennisKv(kv, mode = "flows") {
  const readReal = async (key) => {
    const raw = await kv.get(key);
    if (raw == null) return null;
    try { return JSON.parse(raw); } catch { return null; }
  };
  return {
    async get(key, type) {
      if (isUser(key)) {
        const real = await readReal(key);
        if (real == null) return null;
        const view = toView(real);
        return type === "json" ? view : JSON.stringify(view);
      }
      return type === undefined ? kv.get(mapKey(key)) : kv.get(mapKey(key), type);
    },
    async put(key, value, options) {
      if (isUser(key)) {
        const view = typeof value === "string" ? JSON.parse(value) : value;
        const real = (await readReal(key)) || {};
        const { leagues, ...rest } = view || {};
        const next = { ...real, ...rest, leagues: real.leagues || [], tennisLeagues: leagues || [] };
        return kv.put(key, JSON.stringify(next), options);
      }
      const mapped = mapKey(key);
      if (mapped.startsWith("tleague:")) {
        const metadata = leagueMetadata(value);
        return kv.put(mapped, value, metadata ? { ...(options || {}), metadata } : options);
      }
      return kv.put(mapped, value, options);
    },
    async delete(key) {
      if (isUser(key)) {
        const real = await readReal(key);
        if (mode === "account" || real?.leagues?.length) {
          // Still an account football (or the football pass) owns: only its tennis list goes.
          return real ? kv.put(key, JSON.stringify({ ...real, tennisLeagues: [] })) : undefined;
        }
        return kv.delete(key);
      }
      if (key.startsWith("recovery:")) {
        if (mode === "account") return undefined;
        if (mode === "reset") return kv.delete(key);
        const uid = await kv.get(key);
        if (uid && (await kv.get(`user:${uid}`)) != null) return undefined; // the account survives, so does its recovery
        return kv.delete(key);
      }
      if (key.startsWith("push:") && mode === "account") return undefined;
      return kv.delete(mapKey(key));
    },
    async list(options = {}) {
      const page = await kv.list({ ...options, prefix: mapKey(options.prefix || "") });
      return { ...page, keys: page.keys.map((k) => ({ ...k, name: unmapKey(k.name) })) };
    },
    getWithMetadata: kv.getWithMetadata ? (key, type) => kv.getWithMetadata(mapKey(key), type) : undefined,
  };
}

/** The env a football flow runs in for tennis: the tennis KV view, no pushes (and, deleting an account, no prefs store). */
export function tennisEnv(env, mode = "flows") {
  const { APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID, NOTIFY_QUEUE, PREFS_STORE, ...rest } = env;
  return { ...rest, ...(mode === "account" ? {} : { PREFS_STORE }), KV: tennisKv(env.KV, mode) };
}
