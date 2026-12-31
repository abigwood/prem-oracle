// Darts must never freeze silently (21 Dec 2026: every new Wikipedia revision
// failed its checks from 10:12 and nobody knew until users said so).
//
// The poll records a STUCK spell: from the first poll that fails (a revision
// that fails its checks, or a poll that errors) until the next good one. When a
// spell has lasted STUCK_MS and a session is on, the operator gets a push (to
// the uid in the OPS_ALERT_UID secret, on its existing push:<uid> token), with
// the failing check; then one reminder every REMIND_MS while it lasts, and one
// "updating again" push when it ends. Every alert is also logged as an error
// (darts.parse.stuck). A push that does not go is tried again RETRY_MS later,
// and never stops the poll.
import { sendPush, apnsConfigured } from "../apns.js";

export const STUCK_MS = 30 * 60_000;
export const REMIND_MS = 2 * 3_600_000;
/** A push that did not go (no token, Apple refused, no secret) is tried again this much later. */
export const RETRY_MS = 10 * 60_000;

const minutes = (ms) => Math.round(ms / 60_000);
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * The next stuck state and what to send, from the previous state and this poll.
 * `failure` is null on a good poll, else { revid, problems: [..] } (a rejected
 * revision) or { error } (the poll itself failed).
 * Returns { stuck, alert: null | { kind: "stuck" | "remind" | "recovered", title, body } }.
 */
export function stuckStep(prev, failure, { nowMs, session }) {
  if (!failure) {
    if (prev?.notified) {
      const body = `Darts is updating again after ${minutes(nowMs - prev.since)} min.`;
      return { stuck: null, alert: { kind: "recovered", title: "Darts updating again", body } };
    }
    return { stuck: null, alert: null };
  }
  const since = prev?.since ?? nowMs;
  const why = failure.problems?.length ? failure.problems.join("; ") : "";
  const stuck = {
    since,
    revid: failure.revid ?? prev?.revid ?? null,
    problems: failure.problems?.length ? failure.problems : null,
    error: failure.problems?.length ? null : String(failure.error || "unknown"),
    alertedAt: prev?.alertedAt ?? null,
    notified: !!prev?.notified,
  };
  const due = session && nowMs - since >= STUCK_MS && (!stuck.alertedAt || nowMs - stuck.alertedAt >= REMIND_MS);
  if (!due) return { stuck, alert: null };
  const what = stuck.problems ? `Wikipedia revision ${stuck.revid ?? "?"} rejected: ${why}` : `the Wikipedia poll is failing (${stuck.error})`;
  const body = clip(`Darts has not updated for ${minutes(nowMs - since)} min. ${what}`, 230);
  return { stuck, alert: { kind: stuck.notified ? "remind" : "stuck", title: "Darts not updating", body } };
}

/** The stuck state after an alert was due: the next one is a reminder, or a retry when the push did not go. */
export const afterAlert = (stuck, sent, nowMs) => ({
  ...stuck,
  alertedAt: sent ? nowMs : nowMs - REMIND_MS + RETRY_MS,
  notified: stuck.notified || sent,
});

/** Sends one alert to the operator's device. Resolves true when Apple accepted it. */
export async function pushOperator(env, { title, body }) {
  const uid = String(env?.OPS_ALERT_UID || "").trim();
  if (!uid || !apnsConfigured(env)) return false;
  const record = await env.KV.get(`push:${uid}`, "json");
  if (!record?.token) return false;
  const response = await sendPush(record.token, { aps: { alert: { title, body }, sound: "default" } }, env, { collapseId: "darts-ops" });
  return response.status >= 200 && response.status < 300;
}
