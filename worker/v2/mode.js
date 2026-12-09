// Which front end a request gets. Two front ends share the same data and pages:
//
//   new      the workspace: a menu column, a top bar (unit switch, search, alerts, theme), the one-screen overview,
//            alerts, the results calendar and Ask the radar (worker/v2/)
//   classic  the earlier look: header, unit and view bar, navy title band (worker/nav.js, public/radar-shell/)
//
// The admin chooses at /admin/site (radar_settings `site_frontend`, default `new`). Anyone can preview the other one
// with ?ui=classic or ?ui=new, which a cookie keeps for the visit; ?ui=default goes back to the admin's choice.
export const FRONTENDS = { new: 'New workspace', classic: 'Classic' };
export const SETTING = 'site_frontend';
const COOKIE = 'fr_ui';

let cache = new WeakMap(); // per database: one in production, one per test
/** The admin's choice, read at most once a minute per isolate. */
export async function siteFrontend(db) {
  const hit = db && cache.get(db);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const row = await db?.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(SETTING).first().catch(() => null);
  const value = FRONTENDS[row?.value] ? row.value : 'new';
  if (db) cache.set(db, { at: Date.now(), value });
  return value;
}
/** Tests and the admin save: forget the cached choice. */
export const forgetFrontend = () => { cache = new WeakMap(); };

/** The front end for this request: ?ui=, then the visit's cookie, then the admin's choice. */
export async function frontendOf(request, env, url) {
  const q = url.searchParams.get('ui');
  if (FRONTENDS[q]) return q;
  if (q !== 'default') {
    const c = /(?:^|;\s*)fr_ui=(new|classic)\b/.exec(request.headers.get('cookie') ?? '')?.[1];
    if (c) return c;
  }
  return siteFrontend(env.DB);
}
/** A Set-Cookie header when ?ui= asks to keep (or forget) a preview, else null. */
export function uiCookie(url) {
  const q = url.searchParams.get('ui');
  if (FRONTENDS[q]) return `${COOKIE}=${q}; Path=/; Max-Age=86400; SameSite=Lax; Secure; HttpOnly`;
  if (q === 'default') return `${COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; Secure; HttpOnly`;
  return null;
}
