// v1.10 F · the invite link preview.
//
// WhatsApp, iMessage and the rest read a shared link's HTML without running
// any script, and the invite link itself lives on GitHub Pages, which is
// static: its tags can't name a league. This page can. GET /join/<CODE> answers
// with Open Graph tags ("Join <league name>", the tagline, the fixed banner)
// and sends a person straight on to the normal invite link.
//
// NOT IN USE YET: the app still shares the GitHub Pages link, so opening the
// app from an invite is untouched. Switching the shared link to this page is
// a separate decision (a redirect from another domain may not open the app).
//
// Everything a member typed (the league name) is escaped for HTML before it
// goes anywhere near the page; the code is checked against the code alphabet.

export const INVITE_WEB_BASE = "https://abigwood.github.io/prem-oracle/";
export const INVITE_IMAGE = `${INVITE_WEB_BASE}og/invite.png`;
export const INVITE_TAGLINE = "Call the score. Beat your mates.";
export const INVITE_NAME_MAX = 60;

const CODE = /^[A-Z0-9]{6}$/;

/** Escape for HTML text and quoted attributes alike (every attribute here is double-quoted). */
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

/** A league code from the path, upper-cased, or null when it isn't one. */
export function inviteCodeFrom(path) {
  const m = /^\/join\/([^/]+)$/.exec(path || "");
  const code = m ? decodeURIComponent(m[1]).trim().toUpperCase() : "";
  return CODE.test(code) ? code : null;
}

/** "Join <league name>", or the generic title when there is no name to show. */
export function inviteTitle(name) {
  const clean = String(name ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return "Join a Prem Oracle league";
  const cut = clean.length > INVITE_NAME_MAX ? `${clean.slice(0, INVITE_NAME_MAX - 1).trimEnd()}…` : clean;
  return `Join ${cut}`;
}

/** The whole page: the tags for a link preview, and a way on for a person. */
export function invitePreviewHtml({ code, name }) {
  const target = code ? `${INVITE_WEB_BASE}?league=${encodeURIComponent(code)}` : INVITE_WEB_BASE;
  const title = escapeHtml(inviteTitle(name));
  const tagline = escapeHtml(INVITE_TAGLINE);
  const url = escapeHtml(target);
  const image = escapeHtml(INVITE_IMAGE);
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Prem Oracle</title>
<meta name="description" content="${tagline}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Prem Oracle">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${tagline}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Prem Oracle: ${tagline}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${tagline}">
<meta name="twitter:image" content="${image}">
<meta name="apple-itunes-app" content="app-id=6790803359">
<meta http-equiv="refresh" content="0; url=${url}">
<link rel="canonical" href="${url}">
</head>
<body style="font-family:-apple-system,system-ui,sans-serif;background:#420A42;color:#fff;text-align:center;padding:48px 20px">
<p style="font-weight:800;font-size:20px">${title}</p>
<p>${tagline}</p>
<p><a style="color:#14E77C;font-weight:800" href="${url}">Open the invite ›</a></p>
</body>
</html>`;
}

/** GET /join/<CODE>. Unknown codes get the generic card; nothing is ever echoed raw. */
export async function invitePreview(env, path, readLeague) {
  const asked = inviteCodeFrom(path);
  let league = null;
  if (asked) {
    try { league = await readLeague(asked); } catch { league = null; }
  }
  // A code that names no league goes to the app's front door, not a dead invite.
  const code = league ? asked : null;
  return new Response(invitePreviewHtml({ code, name: league?.name || "" }), {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src https:",
      "referrer-policy": "no-referrer",
    },
  });
}
