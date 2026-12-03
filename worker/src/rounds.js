// v1.10 Slice B — round slots for mixed (multi-competition) leagues.
//
// The Tuesday-to-Monday window grouped fixtures by the calendar. A slot groups
// them by OFFICIAL ROUND instead: every fixture carries a round reference
// (competition:season:matchday), and each whole round is placed in one slot —
// a weekend (Fri–Mon) or a midweek (Tue–Thu) — by where most of its fixtures
// fall. A round is never split and no fixture is ever in two slots.
//
// Everything in this file is pure. worker.js owns the reads and writes; this
// owns the rules, so every rule is testable against a fixed clock and a
// literal fixture list.
//
// THE RULES
//
//   Round reference  `PL:2026-27:13`. Fixture ids are untouched.
//   Slot id          `r<anchor>-we` (anchor = the Friday) or `r<anchor>-mw`
//                    (anchor = the Tuesday), London dates. Derived from the
//                    calendar, so it is permanent: the same weekend is the same
//                    slot id for every league and every competition, for ever.
//   Assignment       The slot holding most of the round's fixtures. A tie goes
//                    to the slot holding the round's MEDIAN kickoff (the mean of
//                    the middle two for an even count); if that instant lies in
//                    none of the tied slots, the earliest tied slot.
//   Freezing         A round's slot is computed live until the round comes
//                    within ADMIN_HORIZON_MS (14 days) of its first kickoff — the
//                    moment admins can see and set it. It is then written to the
//                    registry and never recomputed: a TV move, even across the
//                    midweek/weekend line, changes the kickoff and nothing else.
//   Status changes   Only POSTPONED / CANCELLED / ABANDONED take a fixture out
//                    of its slot. It is listed there as void (scores nothing,
//                    holds nothing open) until it is rescheduled; it then lives
//                    in the slot its new kickoff falls in — never the one it
//                    left, never one already under way — keeps its round
//                    reference (its original matchweek badge), and only counts a
//                    pick made after it was voided. If no such slot exists it is
//                    unplayable for slot leagues.
//   Migration        Slots begin at a configured cutoff (ROUND_SLOTS_FROM). A
//                    round whose first kickoff is before it keeps its legacy
//                    window key, so every wYYYY-MM-DD period — picks, scores,
//                    podiums — is untouched. A cutoff that would split a round
//                    or a legacy window is refused, and slots stay off.
import { competitionOfFixture, windowKeyFor } from "./competitions.js";

export const REGISTRY_KEY = "rounds:registry";
export const REGISTRY_VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Admins see, and can set, every slot whose first kickoff is this close. */
export const ADMIN_HORIZON_MS = 14 * DAY_MS;
/** Auto-pick runs this long before a slot's first kickoff. */
export const AUTO_PICK_LEAD_MS = DAY_MS;
/** The admin's last-chance reminder runs this long before the earliest auto-pick. */
export const ADMIN_REMINDER_LEAD_MS = DAY_MS;
/** A set-and-forget league publishes a slot this many days before its anchor date. */
export const SLOT_OPEN_LEAD_DAYS = 4;

export const SLOT_KEY_RE = /^r(\d{4}-\d{2}-\d{2})-(we|mw)$/;
export const isSlotKey = (key) => SLOT_KEY_RE.test(String(key || ""));
export const slotKind = (key) => {
  const match = SLOT_KEY_RE.exec(String(key || ""));
  return match ? (match[2] === "we" ? "weekend" : "midweek") : null;
};
export const slotAnchor = (key) => SLOT_KEY_RE.exec(String(key || ""))?.[1] || null;

const REMOVED_STATUSES = new Set(["postponed", "cancelled", "canceled", "abandoned"]);
/** The ONLY statuses that take a fixture out of its slot. A new kickoff never does. */
export const isRemovedStatus = (match) => REMOVED_STATUSES.has(String(match?.status || "").toLowerCase());

export const kickoffOf = (match) => {
  const ms = Date.parse(match?.startAt || match?.lockAt);
  return Number.isFinite(ms) ? ms : null;
};

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

const LONDON = "Europe/London";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function londonDay(ms) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: LONDON, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short",
  }).formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: parts.weekday };
}

const shiftDate = (date, days) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

// Days back to the slot's anchor. Fri–Mon is a weekend anchored on its Friday;
// Tue–Thu is a midweek anchored on its Tuesday.
const WEEKEND_OFFSET = { Fri: 0, Sat: 1, Sun: 2, Mon: 3 };
const MIDWEEK_OFFSET = { Tue: 0, Wed: 1, Thu: 2 };

/** The slot a single kickoff falls in, e.g. "r2026-12-25-we". */
export function slotIdForKickoff(ms) {
  if (!Number.isFinite(ms)) return null;
  const { date, weekday } = londonDay(ms);
  if (weekday in WEEKEND_OFFSET) return `r${shiftDate(date, -WEEKEND_OFFSET[weekday])}-we`;
  if (weekday in MIDWEEK_OFFSET) return `r${shiftDate(date, -MIDWEEK_OFFSET[weekday])}-mw`;
  return null;
}

/** Chronological order for slot ids and legacy window keys alike. */
export function compareSlotKeys(a, b) {
  const da = /^[rw](\d{4}-\d{2}-\d{2})/.exec(String(a))?.[1];
  const db = /^[rw](\d{4}-\d{2}-\d{2})/.exec(String(b))?.[1];
  if (da && db && da !== db) return da < db ? -1 : 1;
  return String(a).localeCompare(String(b));
}

// ---------------------------------------------------------------------------
// Round references
// ---------------------------------------------------------------------------

/** "PL:2026-27:13" — competition, season, official matchday. Null if unknowable. */
export function roundRefOf(fixture) {
  const competition = competitionOfFixture(fixture?.id);
  if (!competition || fixture?.matchday == null) return null;
  const fromId = /^[a-z]+-(\d{4}-\d{2})-/.exec(String(fixture.id))?.[1];
  const fromSeason = /^(\d{4})\/(\d{2})$/.exec(String(fixture.season || ""));
  const season = fromId || (fromSeason ? `${fromSeason[1]}-${fromSeason[2]}` : null);
  if (!season) return null;
  return `${competition}:${season}:${Number(fixture.matchday)}`;
}

/**
 * The slot a whole round belongs to: most fixtures wins; a tie goes to the
 * median kickoff's slot; failing that, the earliest tied slot.
 */
export function slotForRound(fixtures) {
  const kicks = (fixtures || []).map(kickoffOf).filter(Number.isFinite).sort((a, b) => a - b);
  if (!kicks.length) return null;
  const counts = new Map();
  for (const ms of kicks) {
    const slot = slotIdForKickoff(ms);
    counts.set(slot, (counts.get(slot) || 0) + 1);
  }
  const top = Math.max(...counts.values());
  const tied = [...counts].filter(([, n]) => n === top).map(([slot]) => slot).sort(compareSlotKeys);
  if (tied.length === 1) return tied[0];
  const mid = kicks.length / 2;
  const median = kicks.length % 2 ? kicks[Math.floor(mid)] : (kicks[mid - 1] + kicks[mid]) / 2;
  const medianSlot = slotIdForKickoff(median);
  return tied.includes(medianSlot) ? medianSlot : tied[0];
}

// ---------------------------------------------------------------------------
// The registry and assignment
// ---------------------------------------------------------------------------

export const emptyRegistry = () => ({ v: REGISTRY_VERSION, rounds: {}, moved: {}, names: {} });

export function normaliseRegistry(stored) {
  const base = emptyRegistry();
  if (!stored || typeof stored !== "object") return base;
  return {
    v: REGISTRY_VERSION,
    rounds: { ...(stored.rounds || {}) },
    moved: Object.fromEntries(Object.entries(stored.moved || {}).map(([id, m]) => [id, { ...m, from: [...(m.from || [])] }])),
    names: { ...(stored.names || {}) },
    ...(stored.cutoff ? { cutoff: { ...stored.cutoff } } : {}),
  };
}

/**
 * Places every fixture. Pure: returns annotations and the registry as it
 * should now be stored, plus whether anything changed. The caller decides
 * whether to persist it (the cron does; a per-competition feed read does not).
 *
 * annotation = { roundRef, slotEra, slot, slotVoid?, slotPickAfter?, rescheduledFrom? }
 */
export function assignSlots(fixtures, registry, { cutoffMs = null, nowMs = Date.now(), horizonMs = ADMIN_HORIZON_MS } = {}) {
  const next = normaliseRegistry(registry);
  let changed = false;
  const annotations = new Map();
  const byRound = new Map();
  for (const fixture of fixtures || []) {
    const ref = roundRefOf(fixture);
    if (!ref) continue;
    if (!byRound.has(ref)) byRound.set(ref, []);
    byRound.get(ref).push(fixture);
  }

  // Pass 1 — each round's slot, and which rounds are in the slot era at all.
  const roundSlot = new Map();
  for (const [ref, list] of byRound) {
    const frozen = next.rounds[ref];
    const live = list.filter((f) => !isRemovedStatus(f) && !next.moved[String(f.id)]);
    const voters = live.length ? live : list;
    const kicks = voters.map(kickoffOf).filter(Number.isFinite);
    const first = kicks.length ? Math.min(...kicks) : null;
    const era = !!frozen || (cutoffMs != null && first != null && first >= cutoffMs);
    if (!era) { roundSlot.set(ref, null); continue; }
    const slot = frozen || slotForRound(voters);
    roundSlot.set(ref, slot);
    if (!frozen && slot && first != null && first <= nowMs + horizonMs) {
      next.rounds[ref] = slot;
      changed = true;
    }
  }

  // When each slot's composition froze: its first kickoff among fixtures that
  // are really playing in it. Used to refuse a rescheduled game entry into a
  // slot already under way.
  const slotStart = new Map();
  for (const [ref, list] of byRound) {
    const slot = roundSlot.get(ref);
    if (!slot) continue;
    for (const f of list) {
      if (isRemovedStatus(f) || next.moved[String(f.id)]) continue;
      const ms = kickoffOf(f);
      if (ms != null && ms < (slotStart.get(slot) ?? Infinity)) slotStart.set(slot, ms);
    }
  }

  // Pass 2 — every fixture.
  for (const [ref, list] of byRound) {
    const slot = roundSlot.get(ref);
    for (const f of list) {
      const id = String(f.id);
      if (!slot) { annotations.set(id, { roundRef: ref, slotEra: false, slot: null }); continue; }
      const moved = next.moved[id];
      if (isRemovedStatus(f)) {
        const status = String(f.status).toLowerCase();
        if (!moved) {
          next.moved[id] = { from: [slot], at: nowMs, status };
          changed = true;
        } else if (typeof moved.to === "string" && !moved.from.includes(moved.to)) {
          // Rescheduled once, now gone again from its new slot.
          next.moved[id] = { from: [...moved.from, moved.to], at: nowMs, status };
          changed = true;
        }
        const home = next.moved[id].from[next.moved[id].from.length - 1];
        annotations.set(id, { roundRef: ref, slotEra: true, slot: home, slotVoid: true });
        continue;
      }
      if (moved) {
        let to = moved.to;
        const ms = kickoffOf(f);
        // Evaluate on first sight back, and RE-evaluate while it has no slot
        // whenever the provider's kickoff changes (the observed schedule
        // revision). Once placed it is frozen there: a later time change is a
        // TV move, not a new placement.
        if (to === undefined || (to === null && ms !== (moved.seen ?? null))) {
          const placed = placeRescheduled(ms, moved.from, slotStart, nowMs);
          to = placed.slot;
          next.moved[id] = { ...moved, to, toAt: nowMs, seen: ms, ...(placed.reason ? { reason: placed.reason } : { reason: undefined }) };
          if (!placed.reason) delete next.moved[id].reason;
          changed = true;
        }
        annotations.set(id, {
          roundRef: ref, slotEra: true, slot: to, slotPickAfter: moved.at,
          rescheduledFrom: moved.from[moved.from.length - 1],
          ...(to ? {} : { unplayable: next.moved[id].reason || "no-slot" }),
        });
        continue;
      }
      annotations.set(id, { roundRef: ref, slotEra: true, slot });
    }
  }
  return { annotations, registry: next, changed };
}

/**
 * Where a rescheduled game may go: the slot its new kickoff falls in — never
 * the slot(s) it was voided out of, never one already under way (its line-up
 * froze at its first kickoff), never a kickoff already past. Otherwise no slot,
 * with the reason.
 */
function placeRescheduled(ms, from, slotStart, nowMs) {
  if (ms == null) return { slot: null, reason: "no-kickoff" };
  if (ms <= nowMs) return { slot: null, reason: "kickoff-passed" };
  const candidate = slotIdForKickoff(ms);
  if (!candidate) return { slot: null, reason: "no-slot" };
  if ((from || []).includes(candidate)) return { slot: null, reason: "original-slot" };
  if ((slotStart.get(candidate) ?? Infinity) <= nowMs) return { slot: null, reason: "slot-under-way" };
  return { slot: candidate, reason: null };
}

/**
 * Every slot-era fixture with no playable slot, for the operator: still
 * removed (postponed/cancelled/abandoned, awaiting a date), or rescheduled
 * somewhere it may not go. With the teams, the reason and the kickoff seen.
 */
export function unplayableFixtures(fixtures, annotations) {
  const out = [];
  for (const f of fixtures || []) {
    const a = annotations.get(String(f.id));
    if (!a?.slotEra) continue;
    const reason = a.slotVoid ? `${String(f.status).toLowerCase()}-awaiting-reschedule` : (!a.slot ? a.unplayable || "no-slot" : null);
    if (!reason) continue;
    const ms = kickoffOf(f);
    out.push({
      fixtureId: String(f.id), roundRef: a.roundRef, home: f.player1 || null, away: f.player2 || null,
      reason, voidedOutOf: a.rescheduledFrom || a.slot || null,
      observedKickoff: ms == null ? null : new Date(ms).toISOString(),
    });
  }
  return out.sort((x, y) => x.fixtureId.localeCompare(y.fixtureId));
}

/** Stamps the annotations onto fixture objects (new objects; inputs untouched). */
export function annotateFixtures(fixtures, annotations, names = {}) {
  return (fixtures || []).map((f) => {
    const a = annotations.get(String(f.id));
    if (!a) return f;
    const out = { ...f, roundRef: a.roundRef };
    if (a.slotEra) {
      out.slotEra = true;
      out.slot = a.slot;
      if (a.slotVoid) out.slotVoid = true;
      if (a.slotPickAfter != null) out.slotPickAfter = a.slotPickAfter;
      if (a.rescheduledFrom) out.rescheduledFrom = a.rescheduledFrom;
      // An operator's display name rides on the fixture, so the app names the
      // slot the same way the alerts do.
      if (a.slot && names?.[a.slot]) out.slotName = names[a.slot];
    }
    return out;
  });
}

/**
 * How a slot league sees a fixture: a slot's void is void for scoring and
 * completion. Only ever applied to mixed leagues — a single-competition league
 * keeps its official matchweek and its own postponement rules.
 */
export function slotLeagueView(fixture) {
  if (!fixture?.slotEra) return fixture;
  if (fixture.slotVoid) return { ...fixture, void: true };
  if (fixture.slotPickAfter != null) return { ...fixture, pickAfter: fixture.slotPickAfter };
  return fixture;
}

/**
 * Drops any pick made before a fixture was voided out of its old slot. A locked
 * pick is never transferred or reused: a rescheduled game needs a fresh one.
 */
export function withoutStalePicks(picksByMatch, fixtures) {
  const after = new Map((fixtures || [])
    .filter((f) => Number.isFinite(f?.pickAfter))
    .map((f) => [String(f.id), f.pickAfter]));
  if (!after.size) return picksByMatch;
  const out = { ...picksByMatch };
  for (const [id, cutoff] of after) {
    const stored = out[id];
    if (!stored) continue;
    out[id] = Object.fromEntries(Object.entries(stored).filter(([, pick]) => Number(pick?.ts) > cutoff));
  }
  return out;
}

// ---------------------------------------------------------------------------
// The cutoff
// ---------------------------------------------------------------------------

/** ROUND_SLOTS_FROM, parsed. Unset or unparseable means slots are off. */
export function cutoffFromEnv(env) {
  const raw = env?.ROUND_SLOTS_FROM;
  if (!raw) return null;
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : null;
}

/**
 * A cutoff must fall between rounds and between legacy windows. Rounds are
 * judged on fixtures still in their original slot (not postponed etc.); a
 * window on both sides would leave a legacy period half-played.
 */
export function validateCutoff(fixtures, cutoffMs) {
  if (!Number.isFinite(cutoffMs)) return { ok: false, reason: "no cutoff", splitRounds: [], splitWindows: [] };
  const sides = (key, ms, map) => {
    if (!map.has(key)) map.set(key, { before: 0, after: 0 });
    map.get(key)[ms < cutoffMs ? "before" : "after"]++;
  };
  const rounds = new Map();
  const windows = new Map();
  for (const f of fixtures || []) {
    const ms = kickoffOf(f);
    if (ms == null || isRemovedStatus(f)) continue;
    const ref = roundRefOf(f);
    if (ref) sides(ref, ms, rounds);
    const w = windowKeyFor(ms);
    if (w) sides(w, ms, windows);
  }
  const split = (map) => [...map].filter(([, s]) => s.before && s.after).map(([key]) => key).sort();
  const splitRounds = split(rounds);
  const splitWindows = split(windows);
  return { ok: !splitRounds.length && !splitWindows.length, splitRounds, splitWindows };
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

const dayMonth = (date) => {
  const [, m, d] = date.split("-").map(Number);
  return { d, m: MONTHS[m - 1] };
};

/** "Weekend round · 26–27 Dec", "Midweek round · 29 Dec", "Weekend round · 31 Dec – 2 Jan". */
export function slotDefaultLabel(slotId, kickoffs = []) {
  const kind = slotKind(slotId);
  if (!kind) return "";
  const anchor = slotAnchor(slotId);
  const dates = [...new Set((kickoffs || []).filter(Number.isFinite).map((ms) => londonDay(ms).date))].sort();
  const first = dates[0] || anchor;
  const last = dates[dates.length - 1] || shiftDate(anchor, kind === "weekend" ? 3 : 2);
  const a = dayMonth(first);
  const b = dayMonth(last);
  const span = first === last ? `${a.d} ${a.m}`
    : a.m === b.m ? `${a.d}–${b.d} ${b.m}` : `${a.d} ${a.m} – ${b.d} ${b.m}`;
  return `${kind === "weekend" ? "Weekend" : "Midweek"} round · ${span}`;
}

export const SLOT_NAME_MAX = 40;

/** An admin-set display name wins; otherwise the default. */
export function slotLabel(slotId, kickoffs = [], names = {}) {
  const custom = String(names?.[slotId] || "").trim();
  return custom || slotDefaultLabel(slotId, kickoffs);
}

/** When a set-and-forget league publishes a slot: N days before its anchor, 00:00 UTC. */
export function slotOpensAt(slotId) {
  const anchor = slotAnchor(slotId);
  return anchor ? Date.parse(`${shiftDate(anchor, -SLOT_OPEN_LEAD_DAYS)}T00:00:00Z`) : null;
}

/**
 * One row per slot, for the operator report and the release evidence:
 * id, label, which official rounds it holds, how many fixtures, its span.
 */
export function summariseSlots(fixtures, annotations, names = {}) {
  const bySlot = new Map();
  for (const f of fixtures || []) {
    const a = annotations.get(String(f.id));
    if (!a?.slotEra || !a.slot) continue;
    if (!bySlot.has(a.slot)) bySlot.set(a.slot, { rounds: new Set(), kicks: [], fixtures: 0, voided: 0, competitions: new Set() });
    const entry = bySlot.get(a.slot);
    entry.rounds.add(a.roundRef);
    entry.competitions.add(a.roundRef.split(":")[0]);
    if (a.slotVoid) { entry.voided++; continue; }
    entry.fixtures++;
    const ms = kickoffOf(f);
    if (ms != null) entry.kicks.push(ms);
  }
  return [...bySlot].sort((a, b) => compareSlotKeys(a[0], b[0])).map(([slot, entry]) => ({
    slot,
    kind: slotKind(slot),
    label: slotLabel(slot, entry.kicks, names),
    rounds: [...entry.rounds].sort(),
    competitions: [...entry.competitions].sort(),
    fixtures: entry.fixtures,
    voided: entry.voided,
    first: entry.kicks.length ? new Date(Math.min(...entry.kicks)).toISOString() : null,
    last: entry.kicks.length ? new Date(Math.max(...entry.kicks)).toISOString() : null,
  }));
}

/**
 * Who takes over a league its admin leaves: the LONGEST-STANDING remaining
 * member — the earliest join time (`since`; a legacy member with no recorded
 * time counts as earliest, having predated the record) — ties broken by
 * nickname, then uid, so the answer never depends on read order.
 */
export function chooseHeir(members, departingUid) {
  return [...(members || [])]
    .filter((member) => member && member.uid !== departingUid)
    .sort((a, b) => (Number(a.since) || 0) - (Number(b.since) || 0)
      || String(a.nick || "").localeCompare(String(b.nick || ""))
      || String(a.uid).localeCompare(String(b.uid)))[0] || null;
}

/**
 * The completion fingerprint of a slot: every fixture ever placed in it, each
 * with its terminal state — a result, void (postponed/cancelled/abandoned, or
 * voided out of the slot), or still open. It moves whenever ANY of those
 * changes, including the last open game being voided with no new result,
 * which a settled-result count cannot see. An unsigned 32-bit FNV-1a, so it
 * fits the RevealSlot checkpoint column.
 */
export function completionFingerprint(fixtures, isSettled, isVoid) {
  const parts = [...(fixtures || [])]
    .map((f) => {
      const settled = isSettled(f);
      const state = settled ? `r${settled.p1}-${settled.p2}` : isVoid(f) ? "v" : "o";
      return `${f.id}:${state}`;
    })
    .sort();
  let hash = 0x811c9dc5;
  for (const ch of parts.join("|")) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** A hash of the schedule only — ids, kickoffs, statuses, matchdays — so a
 *  result or a forecast does not count as a schedule change. */
export function scheduleRevision(fixtures) {
  const parts = [...(fixtures || [])]
    .map((f) => `${f.id}|${f.startAt || ""}|${String(f.status || "").toLowerCase()}|${f.matchday ?? ""}`)
    .sort();
  let hash = 0x811c9dc5;
  for (const ch of parts.join("\n")) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `s${(hash >>> 0).toString(36)}:${parts.length}`;
}

/**
 * The cutoff's standing, re-judged against the whole schedule. Until it LOCKS
 * it is revalidated whenever the schedule revision changes (and on every cron
 * run, which is how it locks): a correction that would split an official round
 * or a legacy calendar week disables slots, with the reason, and a correction
 * back re-enables them. It locks once its instant has passed while valid —
 * from then on rounds on both sides have started under it and it is never
 * re-judged, whatever the feed later does.
 */
export function evaluateCutoff(previous, cutoffMs, fixtures, nowMs) {
  if (!Number.isFinite(cutoffMs)) return null;
  if (previous?.locked) {
    return previous.ms === cutoffMs ? previous
      : { ...previous, ignored: new Date(cutoffMs).toISOString(),
        reason: `locked at ${new Date(previous.ms).toISOString()}; a different ROUND_SLOTS_FROM is ignored` };
  }
  const revision = scheduleRevision(fixtures);
  const lockDue = nowMs >= cutoffMs;
  if (previous && previous.ms === cutoffMs && previous.revision === revision && !(lockDue && previous.ok)) return previous;
  const verdict = validateCutoff(fixtures, cutoffMs);
  const record = {
    ms: cutoffMs, ok: verdict.ok, at: nowMs, revision,
    splitRounds: verdict.splitRounds.slice(0, 20), splitWindows: verdict.splitWindows.slice(0, 20),
    locked: verdict.ok && lockDue,
    ...(verdict.ok && lockDue ? { lockedAt: nowMs } : {}),
    reason: verdict.ok ? null : describeSplit(verdict),
  };
  if (!verdict.ok && previous?.ok) record.disabledAt = nowMs;
  return record;
}

function describeSplit({ splitRounds, splitWindows }) {
  const parts = [];
  if (splitRounds.length) parts.push(`official round${splitRounds.length === 1 ? "" : "s"} ${splitRounds.join(", ")} would have fixtures on both sides of it`);
  if (splitWindows.length) parts.push(`legacy calendar week${splitWindows.length === 1 ? "" : "s"} ${splitWindows.join(", ")} would be split`);
  return `Round slots are disabled: the cutoff no longer falls between rounds — ${parts.join("; and ")}. `
    + "They switch on again by themselves if the schedule moves back, or once ROUND_SLOTS_FROM is set to a safe boundary.";
}

// ---------------------------------------------------------------------------
// The 1.9 compatibility view (v1.10 Option B)
//
// A 1.9 app groups a mixed league into Tuesday–Monday weeks on the device and
// cannot read a round-slot id. Every slot sits wholly inside one such week (a
// weekend Fri–Mon, a midweek Tue–Thu), so a week is exactly the slots inside
// it — at most two — plus any legacy fixtures still keyed by that week. The
// view is display-only: everything stored and scored stays per slot.
// ---------------------------------------------------------------------------

/** The Tuesday–Monday week ("w2026-12-29") a round slot falls in. */
export function weekOfSlot(slot) {
  const anchor = slotAnchor(slot);
  if (!anchor) return null;
  return `w${shiftDate(anchor, slotKind(slot) === "weekend" ? -3 : 0)}`;
}

/**
 * The periods a 1.9 week covers in a league's pool: the slots inside it (and
 * the week's own legacy period, if it has one), in order — or null when the
 * week holds no round slot, i.e. it is an ordinary legacy week.
 */
export function compatPeriodsOf(periods, week) {
  const keys = [...periods];
  const slots = keys.filter((key) => isSlotKey(key) && weekOfSlot(key) === String(week)).sort(compareSlotKeys);
  if (!slots.length) return null;
  return keys.includes(String(week)) ? [String(week), ...slots] : slots;
}

/** Fields only a 1.10 app reads; a 1.9 app is answered without them. */
export const SLOT_FIXTURE_FIELDS = ["roundRef", "slotEra", "slot", "slotVoid", "slotPickAfter", "rescheduledFrom", "slotName"];
export function withoutSlotFields(fixture) {
  if (!fixture || !SLOT_FIXTURE_FIELDS.some((key) => key in fixture)) return fixture;
  const out = { ...fixture };
  for (const key of SLOT_FIXTURE_FIELDS) delete out[key];
  return out;
}
