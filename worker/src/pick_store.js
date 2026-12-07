/**
 * v1.10 — PickStore: the strongly consistent home of picks:<fixtureId>.
 *
 * The bug it fixes (pre-existing in 1.9): /pick did a read-modify-write of the
 * KV map picks:<fixtureId>. Two saves to the same fixture at the same instant —
 * two players, or one player's double tap — each read the map before the
 * other wrote it, and the second write erased the first pick.
 *
 * One Durable Object per fixture (idFromName(fixtureId)) now holds the map in
 * SQLite, applies every write strictly in arrival order (an explicit queue: a
 * DO may interleave requests across awaits), and mirrors the WHOLE map to KV
 * picks:<fixtureId> after each write. Every reader keeps reading KV, unchanged.
 * For one player the last write to arrive wins; nobody else's pick is touched.
 * Without the binding (rollback) the worker falls back to the old KV path.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS picks (
  id     INTEGER PRIMARY KEY CHECK (id = 1),
  map    TEXT NOT NULL,
  seq    INTEGER NOT NULL DEFAULT 0
);
`;

export class PickStore {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(SCHEMA);
    this.chain = Promise.resolve();
  }

  #read() {
    const row = this.sql.exec("SELECT map, seq FROM picks WHERE id = 1").toArray()[0];
    return row ? { map: JSON.parse(row.map), seq: Number(row.seq) } : null;
  }

  #write(map, seq) {
    this.sql.exec("INSERT INTO picks (id, map, seq) VALUES (1, ?1, ?2) ON CONFLICT(id) DO UPDATE SET map = excluded.map, seq = excluded.seq",
      JSON.stringify(map), seq);
  }

  /** First touch only: adopt whatever KV holds (picks saved before this store). */
  async #current(fixtureId, kvKey = `picks:${fixtureId}`) {
    const stored = this.#read();
    if (stored) return stored;
    let seed = {};
    try { seed = JSON.parse((await this.env.KV.get(kvKey)) || "{}") || {}; } catch { seed = {}; }
    this.#write(seed, 0);
    return { map: seed, seq: 0 };
  }

  #serial(fn) {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run;
  }

  /** Set one player's pick. Returns the stored pick and this write's sequence number. */
  set({ fixtureId, uid, p1, p2, ts }) {
    return this.#serial(async () => {
      const { map, seq } = await this.#current(fixtureId);
      const next = { ...map, [uid]: { p1, p2, ts } };
      const at = seq + 1;
      this.#write(next, at);
      await this.env.KV.put(`picks:${fixtureId}`, JSON.stringify(next));
      return { pick: next[uid], seq: at };
    });
  }

  /**
   * v1.12 tennis: one player's pick on one tennis match, in the same ordered
   * store, mirrored whole to KV `tpicks:<slam>:<year>:<matchId>` (instance name
   * `tennis:<slam>:<year>:<matchId>`, so never a football fixture's store).
   * `pick` null removes it (a pick on a swapped-out match is dropped).
   */
  tennisSet({ kvKey, uid, pick }) {
    return this.#serial(async () => {
      const { map, seq } = await this.#current(null, kvKey);
      const next = { ...map };
      if (pick) next[uid] = pick; else delete next[uid];
      const at = seq + 1;
      this.#write(next, at);
      await this.env.KV.put(kvKey, JSON.stringify(next));
      return { pick: next[uid] ?? null, seq: at };
    });
  }

  async fetch(request) {
    try {
      const { op, ...args } = await request.json();
      if (op === "tennisSet") {
        // Tennis (tpicks:) and, from 1.12, darts (dpicks:) — never a football picks: key.
        if (!/^[td]picks:/.test(String(args.kvKey || "")) || !args.uid) return new Response(JSON.stringify({ error: "bad request" }), { status: 400 });
        return new Response(JSON.stringify(await this.tennisSet(args)), { headers: { "content-type": "application/json" } });
      }
      if (op !== "set" || !args.fixtureId || !args.uid) return new Response(JSON.stringify({ error: "bad request" }), { status: 400 });
      return new Response(JSON.stringify(await this.set(args)), { headers: { "content-type": "application/json" } });
    } catch (error) {
      return new Response(JSON.stringify({ error: String(error?.message || error) }), { status: 500 });
    }
  }
}
