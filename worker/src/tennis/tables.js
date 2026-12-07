// v1.12 tennis: tables, pure. Ties share a place (standard competition
// ranking: 1, =2, =2, 4) and a shared place is shown with "=".

/** Rows sorted by `key` (desc), each given { place, placeLabel, tied }. Ties order by nick, then uid. */
export function placeRows(rows, key) {
  const sorted = [...rows].sort((a, b) => (b[key] - a[key]) || String(a.nick).localeCompare(String(b.nick)) || String(a.uid).localeCompare(String(b.uid)));
  const counts = new Map();
  for (const r of sorted) counts.set(r[key], (counts.get(r[key]) || 0) + 1);
  return sorted.map((r) => {
    const place = 1 + sorted.filter((x) => x[key] > r[key]).length;
    const tied = counts.get(r[key]) > 1;
    return { ...r, place, tied, placeLabel: `${tied ? "=" : ""}${place}` };
  });
}

/** The Today table from a settled (or live) day's points: { uid: points }. */
export function todayTable(roster, points = {}, exact = {}) {
  return placeRows(roster.map((m) => ({ uid: m.uid, nick: m.nick, points: points[m.uid] ?? 0, exact: exact[m.uid] ?? 0 })), "points");
}

/**
 * The Tournament table after `throughDay`: running totals over the settled
 * days up to it, with movement against the table after the previous settled
 * day ("up" / "down" / "same", by places; "new" when there was no table yet).
 * `days` is [{ day, points: { uid: n } }] for SETTLED days.
 */
export function tournamentTable(roster, days, throughDay) {
  const upto = (d) => days.filter((x) => x.day <= d);
  const total = (list) => {
    const t = Object.fromEntries(roster.map((m) => [m.uid, 0]));
    for (const d of list) for (const [uid, p] of Object.entries(d.points || {})) if (uid in t) t[uid] += p;
    return t;
  };
  const now = upto(throughDay);
  const settled = now.map((d) => d.day).sort((x, y) => x - y);
  const prevDay = settled.length >= 2 ? settled[settled.length - 2] : null;
  const current = placeRows(roster.map((m) => ({ uid: m.uid, nick: m.nick, total: total(now)[m.uid] })), "total");
  if (prevDay == null) return { throughDay, previousDay: null, rows: current.map((r) => ({ ...r, move: "new", moveBy: 0 })) };
  const before = new Map(placeRows(roster.map((m) => ({ uid: m.uid, nick: m.nick, total: total(upto(prevDay))[m.uid] })), "total").map((r) => [r.uid, r.place]));
  return {
    throughDay, previousDay: prevDay,
    rows: current.map((r) => {
      const was = before.get(r.uid);
      const moveBy = was - r.place;
      return { ...r, move: moveBy > 0 ? "up" : moveBy < 0 ? "down" : "same", moveBy };
    }),
  };
}

/** The daily podium: everyone placed 1st–3rd on the day (ties share, so it can hold more than three). */
export function podium(todayRows) {
  return todayRows.filter((r) => r.place <= 3).map(({ uid, nick, points, place, placeLabel }) => ({ uid, nick, points, place, placeLabel }));
}

/** The champion(s): first place in the final Tournament table (ties share the title). */
export function champions(tournamentRows) {
  return tournamentRows.filter((r) => r.place === 1).map(({ uid, nick, total, placeLabel }) => ({ uid, nick, total, placeLabel }));
}
