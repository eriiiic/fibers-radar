// Shared admin kit: HTML helpers and the page shell (side menu, top bar) of every admin. See README.md.
// Do not edit a copy of this file in a site's repo: change it in eriiiic/dashboard admin-kit/ and sync it.
// Plain server-rendered HTML. Each site passes its own brand and menu to createAdmin(); everything else is shared.

import { CSS, FONTS, SCRIPT, THEME_SCRIPT, TREND_SCRIPT } from './styles.js';

/**
 * @typedef {{ days: number, all: boolean, path: string, params: URLSearchParams }} View
 * @typedef {{ count?: number, tone?: 'warn' | 'info', title?: string }} Badge
 * @typedef {{ path: string, label: string, icon?: string, dot?: string, badge?: Badge | null, exact?: boolean }} NavItem
 * @typedef {{ title?: string, items: NavItem[] }} NavGroup
 */

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
export const n = (v) => Number(v ?? 0) || 0;
export const day = (s) => (s ? esc(String(s).slice(0, 10)) : '–');
export const when = (s) => (s ? esc(String(s).slice(0, 16).replace('T', ' ')) : '–');

/** Amount in minor units (cents) -> "$249.00". Mixed currencies are shown per currency by the caller. */
export const money = (cents, currency = 'USD', locale = 'en-US') => {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: String(currency || 'USD').toUpperCase() }).format(n(cents) / 100);
  } catch {
    return `${(n(cents) / 100).toFixed(2)} ${esc(currency)}`;
  }
};

export const PERIODS = [[7, '7D'], [30, '30D'], [90, '90D'], [365, '12M']];

/**
 * The admin's view settings, kept in the query string of every admin link.
 * o.presetsOnly: only the 7/30/90/365-day periods. o.env false: no production/test switch (always production).
 * @returns {View}
 */
export function viewOf(url, o = {}) {
  const asked = Number(url.searchParams.get('days'));
  const days = o.presetsOnly ? (PERIODS.some(([d]) => d === asked) ? asked : 30) : Math.max(1, Math.min(365, asked || 30));
  return { days, all: o.env !== false && url.searchParams.get('env') === 'all', path: url.pathname.replace(/\/+$/, '') || '/', params: url.searchParams };
}

/** Link within the admin that keeps the period and environment settings. */
export function href(v, path, p = {}) {
  const q = new URLSearchParams();
  if (v.days !== 30) q.set('days', String(v.days));
  if (v.all) q.set('env', 'all');
  for (const [k, val] of Object.entries(p)) {
    if (val === undefined || val === null || val === '') q.delete(k);
    else q.set(k, String(val));
  }
  const s = q.toString();
  return `${path}${s ? `?${s}` : ''}`;
}

export const contactLink = (v, email, label, path = '/admin/contacts/view') =>
  `<a href="${esc(href(v, path, { email: String(email ?? '').toLowerCase() }))}">${esc(label ?? email)}</a>`;

/** A KPI tile. `spark` is an optional sparkline() under the value. */
export const kpi = (label, value, sub = '', tone = '', spark = '') =>
  `<div class="kpi${tone ? ` ${tone}` : ''}"><span class="kpi-l">${label}</span><b>${value}</b>${sub ? `<span class="kpi-s">${sub}</span>` : ''}${spark}</div>`;

export const delta = (now, before) => {
  if (!before) return now ? `<span class="up">new</span>` : '';
  const d = Math.round(((now - before) / before) * 100);
  return `<span class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}%</span>`;
};

export const pill = (text, tone = '') => `<span class="pill${tone ? ` ${tone}` : ''}">${text}</span>`;
export const hbar = (v, top, w = 140) => `<span class="hbar" style="width:${top ? Math.max(2, Math.round((v / top) * w)) : 0}px"></span>`;

export const card = (title, body, o = {}) =>
  `<section class="card"${o.id ? ` id="${o.id}"` : ''}><div class="card-h"><div><h2>${title}</h2>${o.sub ? `<p class="muted">${o.sub}</p>` : ''}</div>${o.actions ? `<div class="actions">${o.actions}</div>` : ''}</div><div class="card-b${o.flush ? ' flush' : ''}">${body}</div></section>`;

export const empty = (cols, text) => `<tr><td colspan="${cols}" class="empty">${text}</td></tr>`;
export const tbl = (head, rows, cls = '') => `<div class="scroll"><table class="tbl${cls ? ` ${cls}` : ''}"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;

/** A message box. Text is escaped unless `html` is true (only for markup written in the code, never for query values). */
export const notice = (msg, tone = 'ok', html = false) => (msg ? `<div class="note ${tone}">${html ? msg : esc(msg)}</div>` : '');

/** Menu icons. One name per meaning, so the same icon never stands for two pages. */
export const ICONS = {
  overview: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  traffic: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 6-6"/>',
  downloads: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  orders: '<path d="M4 2v20l3-2 3 2 2-2 2 2 3-2 3 2V2l-3 2-3-2-2 2-2-2-3 2z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  contacts: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  leads: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  email: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  campaign: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  products: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
  promo: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  payments: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  assessment: '<path d="M9 11V6a3 3 0 0 1 6 0v5"/><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M12 15v2"/>',
  ai: '<path d="M12 2a4 4 0 0 0-4 4v1a4 4 0 0 0-3 6 4 4 0 0 0 3 7h1a3 3 0 0 0 3-3V2zM12 2a4 4 0 0 1 4 4v1a4 4 0 0 1 3 6 4 4 0 0 1-3 7h-1a3 3 0 0 1-3-3"/>',
  digital: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  funnel: '<path d="M3 4h18l-7 8v6l-4 2v-8z"/>',
  radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12 18.4 5.6"/><circle cx="15.5" cy="15" r="1.3" fill="currentColor" stroke="none"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  refund: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
};
// Names used by the site admins before the kit, so their menus keep working while they move over.
ICONS.store = ICONS.products;
ICONS.tag = ICONS.promo;
ICONS.percent = ICONS.promo;

export const icon = (name) =>
  `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;

/** A menu badge, e.g. { count: 2, tone: 'warn', title: 'Refunds or disputes in the last 30 days' }. Nothing when the count is 0. */
export const badge = (b) => (b && b.count ? `<span class="badge ${b.tone === 'warn' ? 'warn' : 'info'}"${b.title ? ` title="${esc(b.title)}"` : ''}>${b.count}</span>` : '');

/** The side menu. The root item (the overview) is active only on its own path; the others also on their sub-pages. */
export function navHtml(v, groups, root) {
  const active = (i) => (i.exact || i.path === root ? v.path === i.path : v.path === i.path || v.path.startsWith(i.path + '/'));
  return groups.map((g) => `<div class="nav-g">${g.title ? `<div class="nav-t">${esc(g.title)}</div>` : ''}${g.items.map((i) => {
    const ic = i.dot ? `<span class="sdot" style="background:${esc(i.dot)}"></span>` : icon(i.icon ?? '');
    return `<a href="${esc(href(v, i.path))}"${active(i) ? ' class="on" aria-current="page"' : ''}>${ic}<span>${esc(i.label)}</span>${badge(i.badge)}</a>`;
  }).join('')}</div>`).join('');
}

/** The period and environment switch in the top bar. `periodic` false hides the period (pages with all-time figures). */
export function controls(v, periodic, envToggle = true) {
  const keep = Object.fromEntries([...v.params].filter(([k]) => !['days', 'env', 'page', 'msg'].includes(k)));
  const link = (days, all) => esc(href({ ...v, days, all }, v.path, keep));
  return `<div class="ctrl">${periodic ? `<div class="seg" role="group" aria-label="Period">${PERIODS.map(([d, l]) => `<a href="${link(d, v.all)}"${v.days === d ? ' class="on"' : ''}>${l}</a>`).join('')}</div>` : ''}
${envToggle ? `<a class="toggle${v.all ? ' on' : ''}" href="${link(v.days, !v.all)}" title="Include preview and test data">${v.all ? 'Including test data' : 'Production only'}</a>` : ''}</div>`;
}

export const HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY' };

/**
 * The shell of one site's admin. Settings:
 *   brand        name shown top left, e.g. 'Board Tech Questions'
 *   tag          small label next to it (default 'Admin')
 *   root         path of the overview (default '/admin')
 *   menu(v, o)   the menu groups for a page (o = the page's options, e.g. its badges)
 *   favicon      icon URL (default '/favicon.svg')
 *   footer       HTML at the bottom of the menu (default: a "View the site" link)
 *   envToggle    show the production/test switch (default true)
 *   refresh      seconds between auto-refreshes of periodic pages, with an "Updated" time (default off)
 * Returns page(v, o): o = { title, sub?, body, crumbs?, periodic?, envToggle?, status?, head?, ...anything menu() reads }.
 */
export function createAdmin(site) {
  const s = { tag: 'Admin', root: '/admin', favicon: '/favicon.svg', envToggle: true, refresh: 0, ...site };
  const footer = s.footer ?? `<a href="/" target="_blank" rel="noopener">${icon('external')}<span>View the site</span></a>`;
  function page(v, o) {
    const periodic = o.periodic !== false;
    const ctrl = controls(v, periodic, o.envToggle ?? s.envToggle);
    const upd = s.refresh && periodic ? `<span class="upd" data-refresh="${Number(s.refresh)}" title="Refreshes while this tab is open">Updated <time>${new Date().toISOString().slice(11, 16)}</time> UTC</span>` : '';
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>${esc(o.title)} | ${esc(s.title ?? `${s.brand} ${s.tag.toLowerCase()}`)}</title><link rel="icon" href="${esc(s.favicon)}"><script>${THEME_SCRIPT}</script>${FONTS}<style>${CSS}</style>${o.head ?? ''}</head><body>
<div class="app">
<aside class="side" id="side"><div class="brand"><a href="${esc(href(v, s.root))}"><span class="logo">${esc(s.brand)}</span><span class="tag">${esc(s.tag)}</span></a></div>
<nav class="nav" aria-label="${esc(s.tag)}">${navHtml(v, s.menu(v, o), s.root)}</nav>
<div class="side-f">${footer}</div></aside>
<div class="shell">
<header class="bar"><button class="menu" type="button" aria-label="Menu" aria-controls="side" onclick="document.body.classList.toggle('nav-open')"><span></span><span></span><span></span></button>
<div class="ttl">${o.crumbs?.length ? `<div class="crumbs">${o.crumbs.map(([l, h]) => `<a href="${esc(h)}">${esc(l)}</a>`).join(' / ')}</div>` : ''}<h1>${esc(o.title)}</h1>${o.sub ? `<p class="muted">${o.sub}</p>` : ''}</div>
${upd ? `<div class="ctrl-w">${ctrl}${upd}</div>` : ctrl}${THEME_BTN}</header>
<main class="content">${o.body}</main></div></div>
<div class="scrim" onclick="document.body.classList.remove('nav-open')"></div>
<script>${SCRIPT}${o.body.includes('data-trend') ? TREND_SCRIPT : ''}</script></body></html>`;
    return new Response(html, { status: o.status ?? 200, headers: HEADERS });
  }
  return { page };
}

const THEME_BTN = '<button class="theme" type="button" data-theme-toggle aria-pressed="false" aria-label="Dark mode" title="Light or dark"><svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/></svg></button>';

/**
 * The red health checks as one "Needs you" item, or null when every check is fine. checks = [[tone, title, text]] or
 * [{ tone, title }] (the shapes of a site's Health card and of /admin/status.json); tone 'bad' is red.
 */
/**
 * One line of a setup checklist: a dot, a title, what is true now, and how to set it up. The how-to text is folded
 * behind "How to set it up" unless the line is red, where it is the next thing to read. Goes in a <ul class="checks">.
 */
export function checkRow(tone, title, msg, help) {
  const now = msg ? `<span class="ck-now"${tone === 'bad' ? ' style="color:var(--red)"' : ''}>${msg}</span>` : '';
  if (!help || tone === 'bad') return `<li><span class="dot ${esc(tone)}"></span><div><b>${title}</b>${now ? `<span style="display:block">${now}</span>` : ''}${help ? `<span class="muted">${help}</span>` : ''}</div></li>`;
  // The toggle sits on the status line; opened, the how-to takes the full width below it.
  const how = `<details class="how"><summary>How to set it up</summary><span class="muted">${help}</span></details>`;
  return `<li><span class="dot ${esc(tone)}"></span><div>${now ? `<b>${title}</b><span class="ck-line">${now}${how}</span>` : `<span class="ck-line"><b>${title}</b>${how}</span>`}</div></li>`;
}

export function checkNeeds(checks, href, action = 'Fix') {
  const red = (checks ?? []).map((c) => (Array.isArray(c) ? { tone: c[0], title: c[1] } : c)).filter((c) => c?.tone === 'bad');
  if (!red.length) return null;
  const names = red.map((c) => `<b>${esc(String(c.title ?? '').replace(/<[^>]*>/g, ''))}</b>`);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  return { count: red.length, tone: 'bad', text: `${list} ${red.length === 1 ? 'is' : 'are'} not working`, href, action };
}

/**
 * "Needs you": the open items at the top of an overview. items = [{ count, text, href, action, tone? ('bad') }];
 * items with a zero count are left out, and an empty list says nothing is waiting. o.checks: the page's health checks,
 * so a red check is never hidden behind "Nothing is waiting" (o.checksHref: where to fix them).
 */
export function needsYou(items, o = {}) {
  const fromChecks = o.checks ? checkNeeds(o.checks, o.checksHref, o.checksAction) : null;
  const open = [...(fromChecks ? [fromChecks] : []), ...items].filter((i) => i && Number(i.count) > 0);
  if (!open.length) return `<section class="needs clear"><h2>Needs you</h2><p>Nothing is waiting for you.${o.checks ? ' Every health check is green.' : ''}</p></section>`;
  const total = open.reduce((t, i) => t + Number(i.count), 0);
  return `<section class="needs"><h2>Needs you<small>${total} open ${total === 1 ? 'item' : 'items'}</small></h2><ul>${open.map((i) =>
    `<li${i.tone === 'bad' ? ' class="bad"' : ''}><b>${Number(i.count)}</b><span>${i.text}</span>${i.href ? `<a href="${esc(i.href)}">${esc(i.action ?? 'Open')}</a>` : '<span></span>'}</li>`).join('')}</ul></section>`;
}

/** Pager for long tables. */
export function pager(v, path, keep, pageNo, total, size) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return '';
  const l = (p, label, on = true) => (on ? `<a class="btn sm" href="${esc(href(v, path, { ...keep, page: p > 1 ? p : undefined }))}">${label}</a>` : `<span class="btn sm" aria-disabled="true">${label}</span>`);
  return `<div class="pager">${l(pageNo - 1, '← Previous', pageNo > 1)}<span class="muted">Page ${pageNo} of ${pages} · ${total} rows</span>${l(pageNo + 1, 'Next →', pageNo < pages)}</div>`;
}

export const lastDays = (count) => {
  const out = [];
  for (let i = count - 1; i >= 0; i--) out.push(new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10));
  return out;
};

/** Requests to admin actions must come from the admin pages (basic CSRF protection on top of the sign-in). */
export const sameOrigin = (request, url) => {
  const o = request.headers.get('origin') || request.headers.get('referer') || '';
  try {
    return new URL(o).host === url.host;
  } catch {
    return false;
  }
};

export const redirect = (location) => new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store' } });

/** CSV cell, with spreadsheet formula injection neutralised. */
export const csvCell = (val) => {
  let s = val == null ? '' : String(val).replace(/\r\n?/g, '\n');
  if (/^\s*[=+\-@]/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csv = (filename, cols, rows) =>
  new Response([cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n'), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${filename}"`, 'cache-control': 'no-store' },
  });
