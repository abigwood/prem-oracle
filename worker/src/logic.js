import { RECOVERY_WORDS } from "./recovery_words.js";

export const windowState = (startMs, nowMs) =>
  Number.isFinite(startMs) && nowMs < startMs ? "open" : "shut";

export function matchLocked(match, nowMs) {
  const status = String(match?.status || "").toLowerCase();
  if (normaliseResult(match) || isVoided(match)) return true;
  if (["live", "in progress", "completed", "complete", "finished"].includes(status)) return true;
  const lockMs = Date.parse(match?.lockAt || match?.startAt);
  return Number.isFinite(lockMs) && nowMs >= lockMs;
}

export function validFootballScore(p1, p2) {
  return [p1, p2].every(Number.isInteger) && p1 >= 0 && p1 <= 9 && p2 >= 0 && p2 <= 9;
}

export function scorePick(pick, actual, voided = false) {
  if (voided || !actual || actual.p1 == null || actual.p2 == null)
    return { pts: 0, exact: false, hit: false, settled: false };
  if (!pick || pick.p1 == null || pick.p2 == null)
    return { pts: 0, exact: false, hit: false, settled: true };
  if (pick.p1 === actual.p1 && pick.p2 === actual.p2)
    return { pts: 5, exact: true, hit: true, settled: true };
  const sign = (a, b) => (a > b ? 1 : a < b ? -1 : 0);
  const predictedOutcome = sign(pick.p1, pick.p2);
  const actualOutcome = sign(actual.p1, actual.p2);
  if (predictedOutcome === 0 && actualOutcome === 0)
    return { pts: 2, exact: false, hit: true, settled: true };
  if (predictedOutcome === actualOutcome && pick.p1 - pick.p2 === actual.p1 - actual.p2)
    return { pts: 2, exact: false, hit: true, settled: true };
  if (predictedOutcome === actualOutcome)
    return { pts: 1, exact: false, hit: true, settled: true };
  return { pts: 0, exact: false, hit: false, settled: true };
}

export function pickValid(pick, startMs) {
  return !!pick && Number.isFinite(startMs) && Number.isFinite(pick.ts) && pick.ts < startMs;
}

export function computeTable(members, completed, picksByMatch) {
  const rows = members.map((member) => {
    let pts = 0;
    let exact = 0;
    let correct = 0;
    for (const match of completed) {
      if (member.since && match.startMs < member.since) continue;
      const raw = (picksByMatch[match.id] || {})[member.uid];
      const pick = pickValid(raw, match.startMs) ? raw : null;
      const result = scorePick(pick, match.result, match.voided);
      pts += result.pts;
      if (result.exact) exact++;
      if (result.hit) correct++;
    }
    return { uid: member.uid, nick: member.nick, pts, exact, correct };
  });
  rows.sort((a, b) =>
    b.pts - a.pts || b.exact - a.exact || b.correct - a.correct || a.nick.localeCompare(b.nick)
  );
  return rows;
}

/**
 * Season ranks, 1.10: points, then exact scores, then correct results decide a
 * place; a player level on all three with the row above shares its rank
 * (1, =2, =2, 4). The name only orders rows within a tie — it never decides the
 * number printed beside them. 1.9 keeps its row numbers (index + 1).
 */
export function seasonRanks(table, { shareTies = false } = {}) {
  const level = (a, b) => a.pts === b.pts && a.exact === b.exact && a.correct === b.correct;
  const ranks = [];
  table.forEach((row, index) => {
    ranks.push(shareTies && index > 0 && level(row, table[index - 1]) ? ranks[index - 1] : index + 1);
  });
  return ranks;
}

export function computeTableWithMovement(members, completed, picksByMatch, { shareTies = false } = {}) {
  const table = computeTable(members, completed, picksByMatch);
  const ranks = seasonRanks(table, { shareTies });
  const orderedCompleted = [...completed].sort((a, b) =>
    (a.startMs || 0) - (b.startMs || 0) || String(a.id).localeCompare(String(b.id))
  );
  if (orderedCompleted.length < 2) {
    return table.map((row, index) => ({ ...row, rank: ranks[index], previousRank: null, movement: 0 }));
  }
  const previousCompleted = orderedCompleted.slice(0, -1);
  const previousTable = computeTable(members, previousCompleted, picksByMatch);
  const previous = seasonRanks(previousTable, { shareTies });
  const previousRanks = new Map(previousTable.map((row, index) => [row.uid, previous[index]]));
  return table.map((row, index) => {
    const rank = ranks[index];
    const previousRank = previousRanks.get(row.uid) || null;
    return { ...row, rank, previousRank, movement: previousRank ? previousRank - rank : 0 };
  });
}

function matchToCompleted(match) {
  return {
    id: match.id,
    startMs: Date.parse(match.lockAt || match.startAt) || 0,
    result: normaliseResult(match),
    voided: isVoided(match),
    matchday: match.matchday,
  };
}

// One matchday's standings. Same scoring/sort as the season table, restricted to
// fixtures of `matchday`. `completed` is the season-shaped array (each carrying a
// `matchday`), so callers reuse the mapping they already built.
export function computeRoundTable(members, completed, picksByMatch, matchday) {
  return computeTable(members, completed.filter((match) => match.matchday === matchday), picksByMatch);
}

/**
 * The earliest period still holding a fixture that is neither settled nor void.
 *
 * This is what "current" means to a league, and it is why one unresolved
 * fixture pins a league to an old week however many later weeks the host has
 * published: the period does not advance until nothing is left unplayed in it.
 * Extracted so that behaviour is under test rather than inline in the state
 * handler — it is the rule at the centre of the settlement defect.
 */
export function earliestUnplayedPeriod(fixtures, compare) {
  const unplayed = (fixtures || []).filter((match) =>
    match?.period != null && !normaliseResult(match) && !isVoided(match));
  if (!unplayed.length) return null;
  return [...new Set(unplayed.map((match) => match.period))].sort(compare)[0];
}

// A round is complete once every non-void fixture has a result. Cancelled/abandoned
// fixtures (isVoided) are exempt; a postponed fixture is non-void without a result,
// so it keeps the round open until it is replayed.
export function roundComplete(roundFixtures) {
  return roundFixtures.length > 0 && roundFixtures.every((match) => normaliseResult(match) || isVoided(match));
}

// Human-facing completion label for one round's fixtures.
export function roundStatus(roundFixtures) {
  if (!roundFixtures.length) return "no fixtures";
  const pending = roundFixtures.filter((match) => !normaliseResult(match) && !isVoided(match));
  if (!pending.length) return "complete";
  const postponed = pending.filter((match) => String(match.status || "").toLowerCase() === "postponed");
  if (postponed.length === pending.length) {
    return `${postponed.length} ${postponed.length === 1 ? "fixture" : "fixtures"} pending`;
  }
  return "in progress";
}

// Winners of a completed round: every member sharing the top score (shared wins
// allowed). No winner while the round is incomplete or nobody has scored.
export function roundWinners(members, roundFixtures, picksByMatch) {
  if (!roundComplete(roundFixtures)) return [];
  const table = computeTable(members, roundFixtures.map(matchToCompleted), picksByMatch);
  const top = table.length ? table[0].pts : 0;
  if (top <= 0) return [];
  return table.filter((row) => row.pts === top).map((row) => row.uid);
}

export const PODIUM_PLACES = ["gold", "silver", "bronze"];

/**
 * Competition ranking on POINTS ONLY, shared by ties.
 *
 * The weekly table's DISPLAYED rank and its movement arrows have to agree, and
 * they can only agree if they are the same definition. Ordering may still break
 * ties on exact, then correct, then name — that is presentation, and it decides
 * which row sits above which. It must not decide the NUMBER printed beside them,
 * or two players level on points show different ranks and one of them appears to
 * have moved when nothing changed.
 */
export const withSharedRank = (rows) => (rows || []).map((row) => ({
  ...row,
  rank: (rows || []).filter((other) => Number(other.pts || 0) > Number(row.pts || 0)).length + 1,
}));

// Competition ranking on POINTS ONLY. The season table's exact/correct
// tie-breakers order rows for display but must never split a podium place:
// 9-9-7 is gold, gold, bronze; 9-7-7 is gold, silver, silver and no bronze;
// 9-9-9 is three golds. A zero score is never a podium finish, so a week where
// nobody scored awards nothing at all (matching roundWinners' suppression).
export function podiumFromTable(table, memberCount) {
  const rows = table || [];
  if (!rows.length || rows[0].pts <= 0) return [];
  // Explicit guard: a two-player league has a gold and a silver and no third
  // place — never assume a third player exists to fill the bronze slot.
  const places = Math.min(PODIUM_PLACES.length, memberCount);
  const podium = [];
  for (const row of rows) {
    if (row.pts <= 0) continue;
    const rank = rows.filter((other) => other.pts > row.pts).length + 1;
    if (rank > places) continue;
    podium.push({ uid: row.uid, nick: row.nick, pts: row.pts, rank, place: PODIUM_PLACES[rank - 1] });
  }
  return podium;
}

// The podium for one completed round, over whatever slate the round was played
// on (full card or a Custom Mix selection — the caller filters the fixtures).
export function computePodium(members, roundFixtures, picksByMatch) {
  if (!roundComplete(roundFixtures)) return [];
  return podiumFromTable(
    computeTable(members, roundFixtures.map(matchToCompleted), picksByMatch),
    members.length
  );
}

// ---------------------------------------------------------------------------
// Custom Mix slates
//
// A slate is one league's answer to "which fixtures does Matchweek N score?".
// The record is `{ mode, fixtureIds, lockedAt, setBy }` under
// custom_slate:<code>:<matchweek>, and intent is always stored, never inferred
// from the absence of a key: "custom" is a host selection, "full" is a host who
// deliberately chose the whole card, "fallback" is a host who never answered and
// had the full card unlocked for them. No record at all means a league that
// isn't running Custom Mix, which keeps every existing league untouched.
// ---------------------------------------------------------------------------

// v1.5 §9: one validation path for the weekly count — floor 1, ceiling 20,
// default 6. The 6–10 band this replaces is gone; no other floor exists.
export const SLATE_MIN = 1;
export const SLATE_MAX = 20;
export const SLATE_MODES = ["custom", "full", "fallback"];

/**
 * Slates key on a period, not a matchweek number. For a single-competition
 * league the period IS the matchweek number, so every slate written before
 * windows existed keeps exactly the key it already has.
 */
export const slateKey = (code, period) => `custom_slate:${code}:${period}`;

// ---------------------------------------------------------------------------
// The draft → published lifecycle
//
// One way, once per period: draft → published → locked → settled. Nothing ever
// travels back up. A draft is the host's working copy and may be rewritten as
// often as they like; publishing freezes it, tells the league, and any later
// write to that period is a 409.
//
// A slate written before v1.5 has no `status` field at all. It reads as
// PUBLISHED — those weeks were played, members hold picks against them, and an
// existing league must never wake up with its history editable. The record on
// disk is not rewritten to say so; this is a read-boundary reading, like every
// other legacy normalisation in the codebase.
// ---------------------------------------------------------------------------

export const SLATE_STATUSES = ["draft", "published", "locked", "settled"];
const STATUS_RANK = Object.fromEntries(SLATE_STATUSES.map((status, index) => [status, index]));

/** The lifecycle status of a stored slate. Absent means published. */
export const slateStatus = (slate) => {
  if (!slate) return null;
  const stored = String(slate.status || "");
  return SLATE_STATUSES.includes(stored) ? stored : "published";
};

export const isPublishedSlate = (slate) => {
  const status = slateStatus(slate);
  return status != null && status !== "draft";
};

export const isDraftSlate = (slate) => slateStatus(slate) === "draft";

/** Reads a stored slate with its lifecycle status resolved, never rewriting it. */
export const normaliseSlate = (slate) => (slate ? { ...slate, status: slateStatus(slate) } : null);

/** True when `next` is a forward move. Publishing a published slate is not. */
export const canAdvanceSlate = (slate, next) => {
  if (!SLATE_STATUSES.includes(next)) return false;
  if (!slate) return next === "draft" || next === "published";
  return STATUS_RANK[next] > STATUS_RANK[slateStatus(slate)];
};

// ---------------------------------------------------------------------------
// Versions
//
// Publishing is append-only. The first publish is version 1; every amendment
// before lock appends a new immutable version carrying its own snapshot and a
// record of what changed against the one before. No earlier version is ever
// mutated or removed — the chain is the league's history of what it was asked
// to predict, and members' picks were made against specific versions of it.
//
// The top-level `fixtureIds` / `mode` / `snapshot` always mirror the LATEST
// version, so every reader that already asks a slate what it contains — scoring,
// the cabinet, settlement — resolves to the latest without knowing versions
// exist. A slate written before versioning has no chain at all and reads as
// version 1, built from the fields it already carries.
// ---------------------------------------------------------------------------

/** The version number a slate is currently at. A legacy slate is version 1. */
export const slateVersion = (slate) => {
  const stored = Number(slate?.version);
  return Number.isInteger(stored) && stored >= 1 ? stored : 1;
};

/** The full chain, oldest first. Synthesised for a slate written before versions. */
export function slateVersions(slate) {
  if (!slate) return [];
  if (Array.isArray(slate.versions) && slate.versions.length) return slate.versions;
  return [{
    version: 1,
    fixtureIds: slate.fixtureIds || [],
    mode: slate.mode,
    ruleSource: slate.ruleSource || null,
    snapshot: slate.snapshot || null,
    publishedAt: slate.publishedAt || slate.lockedAt || null,
    setBy: slate.setBy || null,
    changed: null,
  }];
}

/** What an amendment did to the line-up, against the version before it. */
export function slateDelta(previousIds, nextIds) {
  const before = new Set((previousIds || []).map(String));
  const after = new Set((nextIds || []).map(String));
  return {
    added: [...after].filter((id) => !before.has(id)),
    removed: [...before].filter((id) => !after.has(id)),
    retained: [...after].filter((id) => before.has(id)),
  };
}

/** True when an amendment would change nothing. */
export const isEmptyDelta = (delta) => !delta.added.length && !delta.removed.length;

/**
 * Appends a version. Returns a NEW slate object; the versions already in the
 * chain are carried across by reference and never touched.
 */
export function appendSlateVersion(slate, { fixtureIds, mode, ruleSource, snapshot, setBy }) {
  const chain = slateVersions(slate);
  const previous = chain[chain.length - 1];
  const version = previous.version + 1;
  const entry = {
    version,
    fixtureIds,
    mode,
    ruleSource,
    snapshot,
    publishedAt: new Date().toISOString(),
    setBy: setBy || null,
    changed: slateDelta(previous.fixtureIds, fixtureIds),
  };
  return {
    ...slate,
    status: "published",
    version,
    // The latest version's values are mirrored up, so every existing reader
    // resolves to it without knowing the chain is there.
    fixtureIds,
    mode,
    ruleSource,
    snapshot,
    amendedAt: entry.publishedAt,
    setBy: setBy || slate.setBy || null,
    versions: [...chain, entry],
  };
}

/**
 * When the latest published version locks: the earliest kickoff among ITS
 * fixtures. Live pool times win over the snapshot, because a reschedule moves
 * the real lock; the snapshot is the fallback when the pool is not to hand.
 *
 * Ashton's rule, verbatim: amendment is refused once now >= this moment. There
 * is no grace window and no override — the first kickoff freezes the latest
 * version permanently.
 */
export function slateLockAt(slate, pool = null) {
  const ids = new Set((slate?.fixtureIds || []).map(String));
  if (!ids.size) return null;
  const times = [];
  for (const match of pool || []) {
    if (!ids.has(String(match.id))) continue;
    const at = Date.parse(match.startAt || match.lockAt);
    if (Number.isFinite(at)) times.push(at);
  }
  if (!times.length) {
    for (const entry of slate?.snapshot?.fixtures || []) {
      if (!ids.has(String(entry.id))) continue;
      const at = Date.parse(entry.kickoffAt);
      if (Number.isFinite(at)) times.push(at);
    }
  }
  return times.length ? Math.min(...times) : null;
}

/** Has the latest published version locked? Unknown kickoffs never lock it. */
export function slateIsLocked(slate, nowMs, pool = null) {
  const at = slateLockAt(slate, pool);
  return at != null && nowMs >= at;
}

/**
 * What publishing freezes: the fixture ids, which competition each came from,
 * the kickoff times as they stood, the period key, and where the selection came
 * from. A later reschedule updates the times held here for display, but the id
 * list is the league's contract and is never quietly swapped.
 */
export function buildSlateSnapshot(fixtureIds, pool, periodKey, ruleSource) {
  const byId = new Map((pool || []).map((match) => [String(match.id), match]));
  return {
    periodKey: String(periodKey),
    ruleSource,
    takenAt: new Date().toISOString(),
    fixtures: (fixtureIds || []).map((id) => {
      const match = byId.get(String(id));
      return {
        id: String(id),
        competition: competitionOfSnapshotId(String(id)),
        kickoffAt: match?.startAt || match?.lockAt || null,
        label: match ? `${match.player1} v ${match.player2}` : null,
      };
    }),
  };
}

// Deliberately local rather than an import from competitions.js: logic.js is the
// pure-scoring module and has no competition registry dependency. Only the two
// namespaces that can appear in a slate need naming.
const competitionOfSnapshotId = (id) =>
  (id.startsWith("elc-") ? "ELC" : id.startsWith("cl-") ? "CL" : id.startsWith("pl-") ? "PL" : null);

/**
 * Folds a reschedule into a published snapshot. Kickoff times and labels are
 * refreshed and fixtures that have gone are marked unavailable, but the id list
 * itself is returned untouched — post-publish the league plays what it was
 * shown. Returns null when nothing moved.
 */
export function refreshSnapshot(snapshot, roundFixtures) {
  if (!snapshot?.fixtures?.length) return null;
  const byId = new Map((roundFixtures || []).map((match) => [String(match.id), match]));
  let changed = false;
  const fixtures = snapshot.fixtures.map((entry) => {
    const match = byId.get(String(entry.id));
    const kickoffAt = match?.startAt || match?.lockAt || entry.kickoffAt || null;
    const unavailable = !match || isVoided(match) || String(match.status || "").toLowerCase() === "postponed";
    const next = {
      ...entry,
      kickoffAt,
      label: match ? `${match.player1} v ${match.player2}` : entry.label,
      ...(unavailable ? { unavailable: true } : {}),
    };
    if (next.kickoffAt !== entry.kickoffAt || !!next.unavailable !== !!entry.unavailable) changed = true;
    return next;
  });
  return changed ? { ...snapshot, fixtures, revisedAt: new Date().toISOString() } : null;
}

/**
 * Validates last week's settings against this period's pool.
 *
 * The picker pre-loads what the host chose last time. A fixture that has been
 * promoted out, postponed, or simply isn't on this week is reported as
 * explicitly unavailable rather than quietly dropped — the host is told what
 * moved, not handed a shorter list and left to notice.
 */
export function preloadSelection(previousIds, pool) {
  const available = new Map((pool || []).map((match) => [String(match.id), match]));
  const carried = [];
  const unavailable = [];
  for (const raw of previousIds || []) {
    const id = String(raw);
    const match = available.get(id);
    if (!match) {
      unavailable.push({ id, reason: "notInPool" });
      continue;
    }
    if (isVoided(match)) {
      unavailable.push({ id, reason: "voided", label: `${match.player1} v ${match.player2}` });
      continue;
    }
    if (String(match.status || "").toLowerCase() === "postponed") {
      unavailable.push({ id, reason: "postponed", label: `${match.player1} v ${match.player2}` });
      continue;
    }
    carried.push(id);
  }
  return { fixtureIds: carried, unavailable };
}

// Slate types the member-facing UI distinguishes: an unanswered fallback reads
// as a full card, because that is exactly what the league played.
export const slateType = (slate) => (slate?.mode === "custom" ? "custom" : "full");

export const byKickoffOrder = (a, b) =>
  (Date.parse(a.startAt || a.lockAt) || 0) - (Date.parse(b.startAt || b.lockAt) || 0) ||
  String(a.id).localeCompare(String(b.id));

/**
 * Validates a host submission against the pool actually available this period.
 *
 * `bounds` is `{ min, max }` for the week. The league's configured count is a
 * default the picker opens on, not a limit the host is held to, so the only
 * hard constraints are the floor (one fixture) and the size of the pool itself.
 * This is the single validation path: there is no separate rule for a random
 * week, a full week, or a short one.
 */
export function validateSlate(mode, fixtureIds, pool, bounds = null) {
  if (!pool.length) return { error: "no fixtures available this week" };
  const ordered = [...pool].sort(byKickoffOrder);
  if (mode === "full") return { fixtureIds: ordered.map((match) => String(match.id)) };
  if (mode !== "custom") return { error: "mode must be custom or full" };
  if (!Array.isArray(fixtureIds)) return { error: "fixtureIds must be an array" };
  const requested = fixtureIds.map((id) => String(id ?? "").trim()).filter(Boolean);
  if (new Set(requested).size !== requested.length) return { error: "fixtureIds must be unique" };
  const available = new Map(ordered.map((match) => [String(match.id), match]));
  const unknown = requested.find((id) => !available.has(id));
  if (unknown) return { error: `fixture not available this week: ${unknown}` };

  const limits = bounds || { min: SLATE_MIN, max: SLATE_MAX };
  const max = Math.min(limits.max ?? SLATE_MAX, pool.length);
  const min = Math.min(limits.min ?? SLATE_MIN, max);
  if (requested.length < min || requested.length > max) {
    return { error: `select between ${min} and ${max} fixtures` };
  }
  const chosen = new Set(requested);
  return { fixtureIds: ordered.filter((match) => chosen.has(String(match.id))).map((match) => String(match.id)) };
}

/**
 * The fixtures a `random` weekly rule deals for one period.
 *
 * Seeded on the league code and the period key, so a background job that runs
 * twice produces byte-identical output rather than two different weeks. In a
 * mixed pool it guarantees one fixture from each competition that actually has
 * something on, then fills the rest, which is what stops a random Championship
 * week from quietly excluding the Premier League.
 */
export function randomSelection(pool, count, seed) {
  const ordered = [...pool].sort(byKickoffOrder);
  const target = Math.max(1, Math.min(Number(count) || 1, ordered.length));
  if (!ordered.length) return [];
  // FNV-1a over the seed, then a xorshift walk. Deliberately not the runtime
  // RNG: the same league and period must always deal the same slate.
  let state = 0x811c9dc5;
  for (const char of String(seed)) {
    state ^= char.charCodeAt(0);
    state = Math.imul(state, 0x01000193) >>> 0;
  }
  const next = () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state / 0x100000000;
  };
  const shuffle = (list) => {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  const byCompetition = new Map();
  for (const match of ordered) {
    const code = competitionOfSnapshotId(String(match.id)) || "PL";
    byCompetition.set(code, [...(byCompetition.get(code) || []), match]);
  }
  const taken = new Set();
  for (const [, group] of [...byCompetition.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (taken.size >= target) break;
    taken.add(String(shuffle(group)[0].id));
  }
  for (const match of shuffle(ordered)) {
    if (taken.size >= target) break;
    taken.add(String(match.id));
  }
  return ordered.filter((match) => taken.has(String(match.id))).map((match) => String(match.id));
}

// The fixtures a league actually scores for one matchweek. A league with no
// slate for that week keeps today's behaviour: the whole card.
export function slateFixtures(slate, roundFixtures) {
  if (!slate?.fixtureIds?.length) return roundFixtures;
  const allow = new Set(slate.fixtureIds.map(String));
  return roundFixtures.filter((match) => allow.has(String(match.id)));
}

// The period a scoring row belongs to. A mixed league stamps `period` on each
// row (a window key); everything else falls back to the matchweek number, so a
// single-competition league behaves exactly as it always has.
export const periodOf = (match) =>
  (match?.period != null ? String(match.period) : match?.matchday == null ? null : String(match.matchday));

// Season-wide version: every fixture whose own period slate includes it.
// Periods without a slate contribute their full pool, so a season total
// accumulates across whatever each period's slate happened to be.
export function applySlates(matches, slatesByPeriod) {
  const periods = Object.keys(slatesByPeriod || {});
  if (!periods.length) return matches;
  const allowByPeriod = new Map(periods
    .filter((period) => slatesByPeriod[period]?.fixtureIds?.length)
    .map((period) => [String(period), new Set(slatesByPeriod[period].fixtureIds.map(String))]));
  if (!allowByPeriod.size) return matches;
  return matches.filter((match) => {
    const allow = allowByPeriod.get(periodOf(match));
    return !allow || allow.has(String(match.id));
  });
}

/** Groups fixtures by period. Defaults to matchweek, which is the single-
 *  competition case; a mixed league passes a window-key function instead. */
export function groupByPeriod(fixtures, keyOf = periodOf) {
  const grouped = new Map();
  for (const match of fixtures) {
    const key = keyOf(match);
    if (key == null) continue;
    const list = grouped.get(key) || [];
    list.push(match);
    grouped.set(key, list);
  }
  return grouped;
}

export function fixturesByMatchweek(fixtures) {
  const byMatchweek = new Map();
  for (const match of fixtures) {
    if (match?.matchday == null) continue;
    const list = byMatchweek.get(match.matchday) || [];
    list.push(match);
    byMatchweek.set(match.matchday, list);
  }
  return byMatchweek;
}

// One member's Trophy Cabinet: the summary shelf plus a week-by-week history of
// played matchweeks. Derived entirely from picks, results and the slate records
// that already exist — deliberately no new stored state.
export function computeCabinet(uid, members, fixtures, picksByMatch, slatesByPeriod = {}, keyOf = periodOf) {
  const member = members.find((row) => row.uid === uid);
  if (!member) return null;
  const totals = { gold: 0, silver: 0, bronze: 0 };
  const weeks = [];
  // Most recent first. Window keys sort correctly as strings; matchweek numbers
  // are compared numerically so 10 still comes after 9.
  const ordered = [...groupByPeriod(fixtures, keyOf).entries()].sort((a, b) => {
    const [x, y] = [a[0], b[0]];
    const numeric = Number(x) - Number(y);
    return Number.isNaN(numeric) ? String(y).localeCompare(String(x)) : -numeric;
  });
  for (const [period, all] of ordered) {
    const slate = slatesByPeriod[period] || null;
    const roundFixtures = slateFixtures(slate, all);
    if (!roundComplete(roundFixtures)) continue;
    const completed = roundFixtures.map(matchToCompleted);
    // A member who joined mid-season has no claim on weeks that had already
    // kicked off — computeTable scores those as zero, which is not a played week.
    if (member.since && !completed.some((match) => match.startMs >= member.since)) continue;
    const table = computeTable(members, completed, picksByMatch);
    const row = table.find((entry) => entry.uid === uid);
    if (!row) continue;
    const award = podiumFromTable(table, members.length).find((entry) => entry.uid === uid) || null;
    if (award) totals[award.place] += 1;
    weeks.push({
      period,
      matchweek: Number.isNaN(Number(period)) ? null : Number(period),
      place: award?.place || null,
      rank: table.filter((other) => other.pts > row.pts).length + 1,
      pts: row.pts,
      slateType: slateType(slate),
      fixtures: roundFixtures.length,
    });
  }
  return {
    uid,
    nick: member.nick,
    ...totals,
    podiums: totals.gold + totals.silver + totals.bronze,
    weeks,
  };
}

// Per-uid tally of matchday wins across every complete round.
/**
 * Every member's gold, silver and bronze across the season, in ONE pass over the
 * completed rounds — the same pass shape as computeRoundWins, so a medal tally
 * costs a league-level walk rather than a read per member.
 *
 * The rules are the existing ones and are not restated here: computePodium
 * decides places, which means shared places, the two-player guard (a league of
 * two has a gold and a silver and no bronze), dead weeks awarding nothing, and
 * a mid-season joiner having no claim on weeks that kicked off before they
 * arrived all hold exactly as they do everywhere else.
 */
export function computePodiumTotals(members, fixtures, picksByMatch, slatesByPeriod = {}, keyOf = periodOf) {
  const totals = Object.fromEntries(members.map((member) => [member.uid, { gold: 0, silver: 0, bronze: 0 }]));
  for (const [period, all] of groupByPeriod(fixtures, keyOf)) {
    const roundFixtures = slateFixtures(slatesByPeriod[period] || null, all);
    for (const entry of computePodium(members, roundFixtures, picksByMatch)) {
      const row = totals[entry.uid];
      if (row && entry.place in row) row[entry.place] += 1;
    }
  }
  return totals;
}

export function computeRoundWins(members, fixtures, picksByMatch, slatesByPeriod = {}, keyOf = periodOf) {
  const wins = Object.fromEntries(members.map((member) => [member.uid, 0]));
  for (const [period, all] of groupByPeriod(fixtures, keyOf)) {
    const roundFixtures = slateFixtures(slatesByPeriod[period] || null, all);
    for (const uid of roundWinners(members, roundFixtures, picksByMatch)) {
      if (uid in wins) wins[uid] += 1;
    }
  }
  return wins;
}

// Keeps a published slate honest when one of its fixtures is postponed.
//
// v1.5 §9: a published slate is a contract. Its fixture list is snapshotted at
// publish and is NEVER silently swapped afterwards — a fixture that goes is
// dropped and the league is told, but nothing the members never saw is dealt in
// behind them, whether or not anything has locked yet. (Before v1.5 a
// replacement was substituted while the slate was still fully unlocked; that is
// the behaviour this removes.)
/**
 * The ONE lock the Mates' Picks gate is allowed to read: a fixture's own
 * scheduled kick-off, as a number.
 *
 * Deliberately not `matchLocked()`. That answers a different question — "may a
 * pick still be edited?" — and answers yes to a postponement, an abandonment
 * and anything a stale feed has marked live. A reveal must not move because a
 * feed twitched, so this reads the clock and nothing else. A fixture with no
 * parseable kick-off has no lock, and a fixture with no lock never reveals.
 */
export function fixtureLockMs(match) {
  const parsed = Date.parse(match?.lockAt || match?.startAt);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Every fixture in a round, gated for one viewer against ONE server timestamp.
 *
 * The filtering happens here, before serialization — a pick for a fixture that
 * has not kicked off is not in the returned object at all, rather than present
 * and marked hidden. Hidden has to mean undelivered: anything that reaches the
 * client can be read off the wire no matter what the client then does with it.
 *
 * Eligibility is a member's own join time against that fixture's lock: someone
 * who joined after a fixture locked never had the chance to predict it, so they
 * are omitted from it entirely. "No pick" is kept for members who were there
 * and did not use it.
 */
export function buildRoundReveal({ fixtures, picksByMatch, members, serverNow, includePicks }) {
  return (fixtures || []).map((match) => {
    const lockMs = fixtureLockMs(match);
    const eligible = lockMs == null
      ? []
      : (members || []).filter((member) => !member.since || lockMs >= member.since);
    const stored = (picksByMatch || {})[match.id] || {};
    const entry = {
      id: match.id,
      lockAt: lockMs == null ? null : new Date(lockMs).toISOString(),
      revealed: lockMs != null && serverNow >= lockMs,
      eligible: eligible.length,
      lockedIn: eligible.filter((member) => pickValid(stored[member.uid], lockMs)).length,
    };
    // The gate. Below this line predictions exist; above it they do not.
    if (!entry.revealed || !includePicks) return entry;
    const result = normaliseResult(match);
    const voided = isVoided(match);
    // Void is its own outcome, not a settled one: nothing scored, so nothing to
    // show points for, and no final score either — an abandoned game's score at
    // the moment it died is not a result anybody was predicting. The picks
    // themselves stay out, because the gate they passed was the clock's and a
    // status can neither open it nor close it again.
    entry.settled = !!result && !voided;
    entry.voided = voided;
    entry.result = result && !voided ? { p1: result.p1, p2: result.p2 } : null;
    entry.picks = eligible.map((member) => {
      const raw = stored[member.uid];
      const pick = pickValid(raw, lockMs) ? raw : null;
      const scored = scorePick(pick, result, voided);
      return {
        uid: member.uid,
        nick: member.nick,
        none: !pick,
        p1: pick?.p1 ?? null,
        p2: pick?.p2 ?? null,
        pts: scored.settled ? scored.pts : null,
        exact: scored.exact,
        settled: scored.settled,
      };
    });
    return entry;
  });
}

export function reconcileSlate(slate, roundFixtures, nowMs) {
  if (!isPublishedSlate(slate) || slate?.mode !== "custom" || !slate.fixtureIds?.length) return null;
  const byId = new Map(roundFixtures.map((match) => [String(match.id), match]));
  const current = slate.fixtureIds.map(String);
  const dropped = current.filter((id) => {
    const match = byId.get(id);
    return !match || isVoided(match) || String(match.status || "").toLowerCase() === "postponed";
  });
  if (!dropped.length) return null;
  const kept = current.filter((id) => !dropped.includes(id));
  const anyLocked = current.some((id) => {
    const match = byId.get(id);
    return match && matchLocked(match, nowMs);
  });
  return { fixtureIds: kept, dropped, added: [], reason: anyLocked ? "locked" : "dropped" };
}

export function buildReveals(members, matches, picksByMatch, nowMs) {
  return matches
    .filter((match) => matchLocked(match, nowMs))
    .map((match) => {
      const parsedLock = Date.parse(match.lockAt || match.startAt);
      const startMs = Number.isFinite(parsedLock) ? parsedLock : Number.MAX_SAFE_INTEGER;
      const eligible = members.filter((member) => !member.since || startMs >= member.since);
      const stored = picksByMatch[match.id] || {};
      if (!eligible.some((member) => stored[member.uid])) return null;
      const result = normaliseResult(match);
      const voided = isVoided(match);
      return {
        matchId: match.id,
        match: `${match.player1} v ${match.player2}`,
        player1: match.player1,
        player2: match.player2,
        startAt: match.lockAt || match.startAt,
        settled: !!result && !voided,
        voided,
        result,
        picks: eligible.map((member) => {
          const raw = stored[member.uid];
          const pick = pickValid(raw, startMs) ? raw : null;
          const scored = scorePick(pick, result, voided);
          return {
            uid: member.uid,
            nick: member.nick,
            asleep: !pick,
            p1: pick?.p1 ?? null,
            p2: pick?.p2 ?? null,
            ...scored,
          };
        }),
      };
    })
    .filter(Boolean)
    .sort((a, b) => (Date.parse(b.startAt) || 0) - (Date.parse(a.startAt) || 0));
}

export function normaliseResult(match) {
  const value = match?.result;
  let result = null;
  if (Array.isArray(value) && value.length === 2) result = { p1: Number(value[0]), p2: Number(value[1]) };
  if (value && value.p1 != null && value.p2 != null) result = { p1: Number(value.p1), p2: Number(value.p2) };
  if (!result) return null;
  if (!Number.isInteger(result.p1) || !Number.isInteger(result.p2)) return null;
  if (!validFootballScore(result.p1, result.p2)) return null;
  return result;
}

export const isVoided = (match) =>
  match?.void === true || ["walkover", "retired", "cancelled", "abandoned"].includes(String(match?.status || "").toLowerCase());

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function makeCode(bytes) {
  return Array.from(bytes(6), (b) => ALPHABET[b % ALPHABET.length]).join("");
}

// Recovery codes, 1.12.2: three words from the 2,048-word list
// (./recovery_words.js; notices in scripts/wordlist/NOTICE.md). 2,048 is 2^11,
// so each word takes exactly 11 bits of the source — no modulo, no bias. Five
// bytes give 40 bits; the first 33 are used, most significant first.
export const RECOVERY_WORD_BITS = 11;
export function makeRecovery(bytes) {
  const b = bytes(5);
  let n = 0n;
  for (let i = 0; i < 5; i++) n = (n << 8n) | BigInt(b[i] & 0xff);
  n >>= 7n; // 40 - 33 bits
  const out = [];
  for (let i = 2; i >= 0; i--) out.push(RECOVERY_WORDS[Number((n >> BigInt(i * RECOVERY_WORD_BITS)) & 0x7ffn)]);
  return out.join("-");
}

// The 1.0–1.12.1 list: 3 of these 49 words, picked with byte % 49 (117,649
// codes). Codes issued from it stay valid forever — /restore looks up whatever
// it is given — and nothing mints from it any more EXCEPT the v1 derivation of
// /admin/recovery-reset, kept so a reset claimed before 1.12.2 resumes or
// replays to the same code (see deriveRecoveryCandidate in worker.js).
export const LEGACY_RECOVERY_WORDS = Object.freeze("ace amber apple arena away badge ball basil berry bloom brave cedar chant clover comet crowd derby eagle final flint grass green hazel honey ivy league lemon lilac lime match mint noble olive oracle pace pearl pitch plum press rally robin score spark stand swift table topaz tulip winner".split(" "));
export function makeLegacyRecovery(bytes) {
  return Array.from(bytes(3), (b) => LEGACY_RECOVERY_WORDS[b % LEGACY_RECOVERY_WORDS.length]).join("-");
}

export const normRecovery = (value) =>
  String(value || "").toLowerCase().trim().replace(/[^a-z]+/g, "-").replace(/^-+|-+$/g, "");

// Not a name anybody chose: what the server falls back to when it was told
// nothing. A later profile name may replace it; a chosen one never is.
export const DEFAULT_NICK = "Anon";

export const normNick = (value) => String(value || "").trim().slice(0, 24) || DEFAULT_NICK;

// The league-level uniqueness key for a display name: the trimmed, length-capped
// display value, case-folded, with inner whitespace collapsed. "Bob", " bob ",
// "BOB" and "Bob  Smith"/"Bob Smith" all fold together. Distinct from normNick,
// which produces the DISPLAYED name (case and single spaces preserved); this is
// only ever a comparison key and is never stored as a member's name.
export const normaliseJoinNick = (value) =>
  String(value || "").trim().slice(0, 24).toLowerCase().replace(/\s+/g, " ").trim();

const icsStamp = (date) => date.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";

const icsEscape = (value) =>
  String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");

// Single-event VCALENDAR for one fixture. Served as text/calendar so iOS can
// hand it straight to its own "Add to Calendar" sheet — the native app has no
// way to trigger a browser-style .ics download. `pick` is the viewer's own
// prediction, kept so the native event body matches the web one.
export function buildFixtureIcs(match, pick = null) {
  if (!match) return null;
  const start = new Date(match.startAt);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + 115 * 60000);
  const description = [
    match.round || (match.matchday ? `Matchweek ${match.matchday}` : ""),
    match.venue,
    match.broadcaster ? `UK TV: ${match.broadcaster}` : "",
    pick && validFootballScore(pick.p1, pick.p2)
      ? `Your prediction: ${match.player1} ${pick.p1}-${pick.p2} ${match.player2}`
      : "",
    "Prem Oracle fixture",
  ].filter(Boolean).join(" · ");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PremOracle//PremierLeague202627//EN",
    "BEGIN:VEVENT",
    `UID:${icsEscape(match.id)}@premoracle`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${icsEscape(`⚽ ${match.player1} v ${match.player2}`)}`,
    `DESCRIPTION:${icsEscape(description)}`,
    `LOCATION:${icsEscape(match.venue || "")}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

// "2-1" -> { p1: 2, p2: 1 }; anything else -> null.
export function parsePickParam(value) {
  const match = /^(\d)-(\d)$/.exec(String(value || ""));
  if (!match) return null;
  const pick = { p1: Number(match[1]), p2: Number(match[2]) };
  return validFootballScore(pick.p1, pick.p2) ? pick : null;
}

// Selects fixtures kicking off within the next `windowMs` (default 60 minutes)
// whose id is not already present in `notifiedIds`. Fixtures that have already
// started, lack a parseable start time, or have unconfirmed players are skipped.
export function fixturesNeedingNotification(matches, notifiedIds, nowMs, windowMs = 60 * 60 * 1000) {
  return (matches || []).filter((match) => {
    if (!match?.player1 || !match?.player2) return false;
    const startMs = Date.parse(match.startAt);
    if (!Number.isFinite(startMs)) return false;
    if (startMs < nowMs || startMs > nowMs + windowMs) return false;
    return !notifiedIds.has(String(match.id));
  });
}
