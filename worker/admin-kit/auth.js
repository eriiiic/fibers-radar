// Shared admin kit: the admin sign-in. HTTP Basic, user name "admin", secret ADMIN_PASSWORD.
// Do not edit a copy of this file in a site's repo: change it in eriiiic/dashboard admin-kit/ and sync it.
//
// The dashboard (dashboard.delattre.me) can open a site's admin for you: it sends the header x-dashboard-auth with the
// secret ADMIN_PROXY_SECRET, set to the same value in the site and in the dashboard. Without that secret on the site,
// or with one shorter than 32 characters, the header is ignored.
//
// The user name and password are compared through their SHA-256 digests, in constant time, so neither the password
// nor its length leaks through timing. With no ADMIN_PASSWORD set, nobody gets in: there is no switch that opens the
// admin to everyone.

import { HEADERS } from './ui.js';

const enc = new TextEncoder();

/** True when a and b are equal, in time that does not depend on where they differ or on their lengths. */
export async function safeEqual(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(String(s ?? '')))));
  const u = new Uint8Array(x), w = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ w[i];
  return diff === 0;
}

/** True when the request carries admin:<password> (HTTP Basic). False whenever the password is empty. */
export async function isAdmin(request, password, user = 'admin') {
  const pass = String(password ?? '');
  if (!pass) return false;
  const h = request.headers.get('authorization') || '';
  if (!h.startsWith('Basic ')) return false;
  let raw = '';
  try {
    raw = new TextDecoder().decode(Uint8Array.from(atob(h.slice(6).trim()), (c) => c.charCodeAt(0)));
  } catch {
    return false;
  }
  const i = raw.indexOf(':');
  if (i < 0) return false;
  const [u, p] = await Promise.all([safeEqual(raw.slice(0, i), user), safeEqual(raw.slice(i + 1), pass)]);
  return u && p;
}

/** The header the dashboard sends with ADMIN_PROXY_SECRET when it opens this admin for you. */
export const DASHBOARD_HEADER = 'x-dashboard-auth';

/** True when the request comes from the dashboard: it carries ADMIN_PROXY_SECRET (32 characters or more). */
export async function fromDashboard(request, env) {
  const secret = String(env?.ADMIN_PROXY_SECRET ?? '').trim(); // a stray space or line break from pasting does not count
  const sent = (request.headers.get(DASHBOARD_HEADER) ?? '').trim();
  if (secret.length < 32 || !sent) return false;
  return safeEqual(sent, secret);
}

/** A small page for the states before the admin opens (not set up, sign in, no database). */
export const plainPage = (status, title, text, extra = {}) =>
  new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><body style="font:15px/1.6 system-ui,sans-serif;max-width:560px;margin:12vh auto;padding:0 20px;color:#0f1c2e"><h1 style="font:400 24px Georgia,serif">${title}</h1><p>${text}</p></body>`,
    { status, headers: { ...HEADERS, ...extra } });

/**
 * The gate in front of every admin request. Returns a Response to send (not set up, sign-in needed, no database),
 * or null when the request may go on. A request from the dashboard (fromDashboard) needs no password. o.realm names the admin in the browser's sign-in box; o.needsDb (default true)
 * also checks that the D1 database is bound as env.DB.
 */
export async function adminGate(request, env, o = {}) {
  const viaDashboard = await fromDashboard(request, env);
  if (!viaDashboard && !env.ADMIN_PASSWORD) return plainPage(503, 'Admin not set up', 'Add the secret <b>ADMIN_PASSWORD</b> to the Worker (Settings, Variables and secrets), then sign in with the user name <b>admin</b>.');
  if (!viaDashboard && !(await isAdmin(request, env.ADMIN_PASSWORD))) {
    return plainPage(401, 'Sign in required', 'Use the user name admin and the admin password.', { 'www-authenticate': `Basic realm="${String(o.realm ?? 'Admin').replace(/["\\]/g, '')}", charset="UTF-8"` });
  }
  if (o.needsDb !== false && !env.DB) return plainPage(503, 'Database not connected', 'Bind a Cloudflare D1 database as <b>DB</b> (see wrangler.jsonc). Workers Builds creates it on the next deploy.');
  return null;
}
