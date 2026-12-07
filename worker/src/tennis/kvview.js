// v1.12 tennis: run football's own league flows (join, leave, rename, kick) on
// a tennis league, unchanged, by handing them a KV VIEW:
//
//   league:<CODE>   ⇄ tleague:<CODE>      tennis leagues live in their own key
//                                          space, so every football sweep that
//                                          lists `league:` (weekly loop, podiums,
//                                          stats) never sees one, and a 1.11 app
//                                          that types a tennis code into football
//                                          /join simply gets "league not found".
//   user:<uid>      .leagues ⇄ .tennisLeagues
//                                          the SAME account record (one nickname,
//                                          one recovery code), but the flows only
//                                          ever see and edit the tennis list; the
//                                          football list is preserved on every
//                                          write, so /me is unchanged.
//
// Everything else — member:<CODE>:<uid>, intent:*, recovery:*, the registrar
// Durable Object — is shared as-is: invite codes are unique across both sports
// (creation checks both key spaces), so a code names one league of one sport.
// Deleting an account record or its recovery is refused while the account still
// has football leagues: a failed tennis join can never take a football account.
// Pushes are disabled in the view (Phase 3 sends tennis notifications).

const mapKey = (key) => (key.startsWith("league:") ? `tleague:${key.slice(7)}` : key);
const unmapKey = (key) => (key.startsWith("tleague:") ? `league:${key.slice(8)}` : key);
const isUser = (key) => key.startsWith("user:");

function toView(record) {
  if (!record || typeof record !== "object") return record;
  const { tennisLeagues, ...rest } = record;
  return { ...rest, leagues: tennisLeagues || [] };
}

export function tennisKv(kv) {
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
      return kv.put(mapKey(key), value, options);
    },
    async delete(key) {
      if (isUser(key)) {
        const real = await readReal(key);
        if (real?.leagues?.length) {
          // Still a football account: only its tennis list goes.
          return kv.put(key, JSON.stringify({ ...real, tennisLeagues: [] }));
        }
        return kv.delete(key);
      }
      if (key.startsWith("recovery:")) {
        const uid = await kv.get(key);
        if (uid && (await kv.get(`user:${uid}`)) != null) return undefined; // the account survives, so does its recovery
        return kv.delete(key);
      }
      return kv.delete(mapKey(key));
    },
    async list(options = {}) {
      const page = await kv.list({ ...options, prefix: mapKey(options.prefix || "") });
      return { ...page, keys: page.keys.map((k) => ({ ...k, name: unmapKey(k.name) })) };
    },
    getWithMetadata: kv.getWithMetadata ? (key, type) => kv.getWithMetadata(mapKey(key), type) : undefined,
  };
}

/** The env a football flow runs in for a tennis league: tennis KV view, no pushes. */
export function tennisEnv(env) {
  const { APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID, NOTIFY_QUEUE, ...rest } = env;
  return { ...rest, KV: tennisKv(env.KV) };
}
