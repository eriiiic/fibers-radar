// The site's sign-in (Eric's choice, 10 Dec 2026): one password for the whole site, admin included, kept in the Worker
// secret ADMIN_PASSWORD. A visitor types it once on /sign-in and a signed cookie keeps them in for 30 days on that
// browser. Changing the secret signs everyone out. Until the secret is set the site stays open as before, and our own
// key data (worker/own/) cannot be loaded or shown.
//
// Let through without the password: robots.txt and the favicon, and the dashboard opening the admin with
// ADMIN_PROXY_SECRET (worker/admin-kit/auth.js). The Cron trigger does not come through here.
import { fromDashboard, safeEqual } from './admin-kit/auth.js';

const COOKIE = 'fr_access';
const DAYS = 30;
const MAX_FAILS = 10; // wrong passwords an hour, for everyone together, before sign-in pauses
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sign(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
const password = (env) => String(env?.ADMIN_PASSWORD ?? '').trim();
/** True when the site has its password set. */
export const accessOn = (env) => password(env).length > 0;

/** The cookie value that keeps a browser signed in until `exp` (ms). */
export async function accessToken(env, exp = Date.now() + DAYS * 864e5) {
  return `${exp}.${await sign(password(env), `access:${exp}`)}`;
}
async function signedIn(request, env) {
  const pw = password(env);
  const c = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d{13})\\.([0-9a-f]{64})\\b`).exec(request.headers.get('cookie') ?? '');
  if (c && Number(c[1]) > Date.now() && await safeEqual(c[2], await sign(pw, `access:${c[1]}`))) return true;
  // Scripts and tools: HTTP Basic with any user name and the password.
  const h = request.headers.get('authorization') ?? '';
  if (h.startsWith('Basic ')) {
    try { const raw = atob(h.slice(6).trim()); const i = raw.indexOf(':'); if (i >= 0 && await safeEqual(raw.slice(i + 1), pw)) return true; } catch { /* not a sign-in */ }
  }
  return false;
}

const local = (next) => (typeof next === 'string' && /^\/(?!\/)[^\\\s]*$/.test(next) && !next.startsWith('/sign-') ? next : '/radar');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function signInPage(next, { status = 401, error = '' } = {}) {
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow, noarchive"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><title>Sign in | Fibers Radar</title>
<style>:root{color-scheme:light dark;--paper:#fff;--canvas:#f3f5f8;--ink:#0e1e36;--ink2:#46546a;--rule:#c7cfda;--brand:#12325f;--on:#fff;--bad:#a8322b}
@media (prefers-color-scheme:dark){:root{--paper:#13202f;--canvas:#0c1621;--ink:#e7ecf2;--ink2:#a9b4c2;--rule:#34465b;--brand:#9db8dd;--on:#0c1621;--bad:#f08a80}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--canvas);color:var(--ink);font:400 15px/1.5 "Libre Franklin",system-ui,-apple-system,"Segoe UI",sans-serif;padding:20px}
main{width:100%;max-width:380px;background:var(--paper);border:1px solid var(--rule);border-radius:10px;padding:28px}
svg{color:var(--brand)}h1{font-size:20px;font-weight:600;margin:14px 0 4px}p{margin:0 0 18px;color:var(--ink2)}
label{display:block;font-size:13px;font-weight:500;margin:0 0 6px}
input{width:100%;font:inherit;color:inherit;background:var(--paper);border:1px solid var(--rule);border-radius:8px;padding:10px 12px}
input:focus-visible,button:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
button{margin-top:14px;width:100%;font:inherit;font-weight:600;color:var(--on);background:var(--brand);border:0;border-radius:8px;padding:10px 12px;cursor:pointer}
.err{color:var(--bad);font-size:13.5px;margin:10px 0 0}.foot{font-size:12.5px;margin:18px 0 0}</style></head>
<body><main><svg width="34" height="34" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="14" cy="14" r="12"/><circle cx="14" cy="14" r="6.5"/><path d="M14 14 22 6"/><circle cx="20" cy="9" r="2.2" fill="currentColor" stroke="none"/></svg>
<h1>Fibers Radar</h1><p>An internal working tool. Enter the password to open it.</p>
<form method="post" action="/sign-in"><input type="hidden" name="next" value="${esc(next)}"><label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus${error ? ' aria-describedby="err"' : ''}>${error ? `<p class="err" id="err" role="alert">${esc(error)}</p>` : ''}<button type="submit">Open the radar</button></form>
<p class="foot">You stay signed in on this browser for ${DAYS} days. Please do not forward the password outside the company.</p></main></body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

const hourKey = () => `access_fail_${new Date().toISOString().slice(0, 13)}`;
async function fails(db) { return Number((await db?.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(hourKey()).first().catch(() => null))?.value ?? 0); }
async function failed(db) {
  const key = hourKey();
  await db?.prepare(`DELETE FROM radar_settings WHERE key LIKE 'access_fail_%' AND key != ?`).bind(key).run().catch(() => null);
  await db?.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, '1', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1, updated_at = datetime('now')`).bind(key).run().catch(() => null);
}

/** The gate in front of every request: a Response to send (the sign-in page, a redirect), or null to let it through. */
export async function accessGate(request, env, url) {
  if (!accessOn(env)) return null;
  const p = url.pathname;
  if (p === '/robots.txt' || p === '/favicon.svg') return null;
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  if (p === '/sign-out') return new Response(null, { status: 302, headers: { location: '/sign-in', 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`, 'cache-control': 'no-store' } });
  if (p === '/sign-in' && request.method === 'POST') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return new Response('Forbidden', { status: 403 });
    const fd = await request.formData().catch(() => new FormData());
    const next = local(String(fd.get('next') ?? ''));
    if (await fails(env.DB) >= MAX_FAILS) return signInPage(next, { status: 429, error: 'Too many wrong passwords in the last hour. Try again later.' });
    if (!(await safeEqual(String(fd.get('password') ?? '').trim(), password(env)))) { await failed(env.DB); return signInPage(next, { error: 'That is not the password.' }); }
    return new Response(null, { status: 303, headers: { location: next, 'set-cookie': `${COOKIE}=${await accessToken(env)}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; SameSite=Lax${secure}`, 'cache-control': 'no-store' } });
  }
  if (await signedIn(request, env)) return p === '/sign-in' ? new Response(null, { status: 302, headers: { location: local(url.searchParams.get('next') ?? '') } }) : null;
  if ((p === '/admin' || p.startsWith('/admin/')) && await fromDashboard(request, env)) return null;
  if (p === '/sign-in') return signInPage(local(url.searchParams.get('next') ?? ''), { status: 200 });
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(JSON.stringify({ error: 'Sign in again: your session has ended.' }), { status: 401, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  // A page: the sign-in form in its place, and back to it afterwards. Anything else (a script, a stylesheet): refused.
  if ((request.headers.get('accept') ?? '').includes('text/html') || !/\.[a-z0-9]{2,5}$/i.test(p)) return signInPage(local(`${p}${url.search}`));
  return new Response('Sign in required', { status: 401, headers: { 'cache-control': 'no-store' } });
}
