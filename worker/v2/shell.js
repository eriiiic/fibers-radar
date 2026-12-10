// The new workspace frame: a menu column on the left, a top bar (page name, unit switch, search, alerts, theme) and the
// page. Pages written for it (overview, alerts, results) go through v2Page(); the pages shared with the classic front
// end (trends, editions, the /companies panes, company pages, compare) are rendered as before and put in the frame by
// reframe(), which swaps the classic header, bar and scripts for these. Styles: public/radar.css, then public/v2.css.
import { UNITS } from '../radar/packs.js';
import { VIEWS, viewHref, whereAmI } from '../nav.js';
import { esc } from '../admin-kit/radar-public.js';

export const UNIT_CODE = { automotive: 'MOB', lifestyle: 'LS', nonwovens: 'HYG' };
export const UNIT_NAME = { automotive: 'Mobility', lifestyle: 'Lifestyle', nonwovens: 'Hygiene' };
const UNIT_IDS = UNITS.map((u) => u.slug);

/** 24-unit icons drawn with currentColor strokes. */
const ICONS = {
  overview: '<rect x="3.5" y="3.5" width="7" height="9" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.5"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.5"/><rect x="3.5" y="15.5" width="7" height="5" rx="1.5"/>',
  quarter: '<path d="M4 20V10M10 20V5M16 20v-7M21 20H3"/>',
  position: '<path d="M4 20h16M4 20V4"/><circle cx="9" cy="14" r="2"/><circle cx="15" cy="9" r="3"/>',
  moves: '<path d="M4 12h13M12 6l6 6-6 6"/>',
  companies: '<path d="M4 20V8l5-3v15M9 20V5l7 3v12M16 20V11l4 2v7M2.5 20h19"/>',
  readings: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  numbers: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  results: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  edition: '<path d="M6 3.5h9l3.5 3.5v13.5H6Z"/><path d="M14.5 3.5V7.5h4M9 11.5h6M9 15h6M9 18h3.5"/>',
  markets: '<path d="M3.5 19.5h17"/><path d="M5 15.5l4-5 3.5 3 6.5-8"/><path d="M15 5.5h4v4"/>',
  alerts: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  how: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/>',
};
const icon = (k, size = 20) => `<svg class="v2-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;
const MARK = '<svg class="v2-mark" width="30" height="30" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="14" cy="14" r="12"/><circle cx="14" cy="14" r="6.5"/><path d="M14 14 22 6"/><circle cx="20" cy="9" r="2.2" fill="currentColor" stroke="none"/></svg>';

/** The views of the menu column, in groups: the work views, then results and alerts, then our own figures. */
const GROUPS = [
  ['overview', 'edition', ...VIEWS.filter((v) => v.id !== 'numbers' && v.id !== 'overview').map((v) => v.id)],
  ['markets', 'results', 'alerts'],
  ['numbers'],
];
const EXTRA = { markets: { label: 'Markets', what: 'Oil, gas, chemical chain prices, demand, currencies and the macro backdrop' }, edition: { label: 'Monthly radar', what: 'The monthly strategic radar: the latest edition, its patterns, what moved and the deep dives' }, results: { label: 'Results', what: 'Who reports next, who is late' }, alerts: { label: 'Alerts', what: 'What needs a decision' }, how: { label: 'How it works', what: 'How the radar is made: the engine in numbers, its loops and its checks' } };
const label = (id) => EXTRA[id]?.label ?? VIEWS.find((v) => v.id === id)?.label ?? id;
const what = (id) => EXTRA[id]?.what ?? VIEWS.find((v) => v.id === id)?.what ?? '';

/** The address of a view for a unit, in the new front end. */
export function v2Href(view, bu = '') {
  if (view === 'edition') return '/radar/edition/latest';
  if (view === 'how') return '/how-it-works';
  if (view === 'results' || view === 'alerts' || view === 'markets') return `/${view}${bu ? `?bu=${bu}` : ''}`;
  return viewHref(view, bu);
}
/** Where a request stands: its view and unit. */
export function v2Where(url) {
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const bu = UNIT_IDS.includes(url.searchParams.get('bu')) ? url.searchParams.get('bu') : '';
  if (p === '/results' || p === '/alerts' || p === '/markets') return { view: p.slice(1), bu, page: true };
  if (p.startsWith('/radar/edition/')) return { view: 'edition', bu, page: true };
  if (p === '/how-it-works') return { view: 'how', bu, page: true };
  // The full lists behind the overview's key figures sit under the views they belong to.
  if (p === '/moves') return { view: 'moves', bu, page: true };
  if (p === '/margins') return { view: 'quarter', bu, page: true };
  return whereAmI(url);
}

/** The menu column. */
function side({ view, bu, page }) {
  const li = (id) => `<li><a href="${esc(v2Href(id, bu))}" title="${esc(what(id))}"${id === view ? ` class="on"${page ? ' aria-current="page"' : ''}` : ''}>${icon(id)}<span>${esc(label(id))}</span></a></li>`;
  const links = GROUPS.map((g) => g.map(li).join('')).join('<li class="v2-side__sep" role="separator"></li>');
  // How it works sits apart at the foot of the column: it explains the site rather than being a view of the data.
  return `<nav class="v2-side" id="v2-side" aria-label="Views"><a class="v2-brand" href="/radar" title="Fibers Radar">${MARK}<span class="sr">Fibers Radar</span></a><ul>${links}</ul><ul class="v2-side__end">${li('how')}</ul></nav>`;
}

/** The unit switch: keeps the view, changes the unit. */
function units(where, url) {
  const p = url.pathname;
  const href = (slug) => {
    // A company or trend page has no unit of its own: the switch goes to its view for that unit.
    if (!where.page && !/^\/(results|alerts|markets)$/.test(p)) return v2Href(where.view, slug);
    // An edition covers every unit: the switch goes to the unit's overview.
    if (where.view === 'edition') return v2Href('overview', slug);
    const q = new URLSearchParams(url.search);
    q.delete('ui');
    if (slug) q.set('bu', slug); else q.delete('bu');
    const s = q.toString();
    return `${p}${s ? `?${s}` : ''}`;
  };
  const all = [{ slug: '', code: 'All', name: 'units' }, ...UNITS.map((u) => ({ slug: u.slug, code: UNIT_CODE[u.slug], name: UNIT_NAME[u.slug] }))];
  return `<nav class="v2-units" aria-label="Business unit">${all.map((u) => `<a href="${esc(href(u.slug))}"${u.slug === where.bu ? ' aria-current="true"' : ''}${u.slug ? ` title="${esc(UNITS.find((x) => x.slug === u.slug).title)}"` : ''}><b>${u.code}</b><span class="v2-lng">${esc(u.name)}</span></a>`).join('')}</nav>`;
}

/** The top bar. `alerts` = how many high alerts to show on the bell. */
function bar(where, url, alerts) {
  const title = where.page ? label(where.view) : where.view === 'overview' ? 'Radar' : 'Companies';
  const bell = `<a class="v2-ib v2-bell" href="${esc(v2Href('alerts', where.bu))}" title="Alerts" aria-label="${alerts ? `${alerts} alerts need a decision` : 'Alerts'}">${icon('alerts', 18)}${alerts ? `<b>${alerts > 99 ? '99+' : alerts}</b>` : ''}</a>`;
  return `<header class="v2-bar"><button type="button" class="v2-ib v2-menubtn" id="v2-menu" aria-controls="v2-side" aria-expanded="false" aria-label="Open the menu"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
<p class="v2-bar__title"><span>Fibers Radar</span>${esc(title)}</p>${units(where, url)}
<form class="v2-find" action="/companies" role="search"><label class="sr" for="v2-find">Find a company, trend or move</label><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg><input id="v2-find" name="q" type="search" placeholder="Find a company, trend or move" autocomplete="off" spellcheck="false" aria-controls="v2-find-list" aria-expanded="false"><kbd aria-hidden="true">/</kbd><ul class="v2-find__list" id="v2-find-list" role="listbox" aria-label="Matches" hidden></ul></form>
<div class="v2-bar__tools">${bell}<button type="button" class="v2-ib v2-theme" id="v2-theme" aria-label="Switch to dark theme" title="Switch theme"><svg class="v2-moon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/></svg><svg class="v2-sun" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg></button></div></header>`;
}

/** Light by default; dark only when chosen (kept in localStorage "theme", as the classic pages do). */
export const THEME_BOOT = '<script>try{if(localStorage.getItem("theme")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}</script>';
export const FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Libre+Franklin:wght@400;500;600;700&display=swap" rel="stylesheet">';
const FOOT = '<footer class="site-foot v2-foot"><p>Fibers Radar is an internal working tool, built from public sources only. It is not an official Indorama Ventures publication, not legal advice and not investment advice. Please do not forward it outside the company.</p></footer>';

/** The frame around a page body. */
export function frame(inner, url, { alerts = 0, foot = true } = {}) {
  const where = v2Where(url);
  return `<a class="skip" href="#main">Skip to the content</a>${side(where)}<div class="v2-app">${bar(where, url, alerts)}<main id="main" class="v2-main">${inner}</main>${foot ? FOOT : ''}</div><div class="v2-scrim" id="v2-scrim" hidden></div>`;
}

/** A whole page of the new front end. */
export function v2Page({ title, desc = '', body, url, alerts = 0, scripts = [], status = 200, bodyClass = '' }) {
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow, noarchive">${THEME_BOOT}<link rel="icon" href="/favicon.svg" type="image/svg+xml">${FONTS}<link rel="stylesheet" href="/radar.css"><link rel="stylesheet" href="/v2.css"><title>${esc(title)} | Fibers Radar</title>${desc ? `<meta name="description" content="${esc(desc)}">` : ''}</head><body class="v2${bodyClass ? ` ${bodyClass}` : ''}">${frame(body, url, { alerts })}<script src="/v2.js" defer></script>${scripts.map((s) => `<script src="${esc(s)}" defer></script>`).join('')}</body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, max-age=60' } });
}

/**
 * Puts a page rendered for the classic shell into the new frame: the head keeps its title, description and links but
 * gets the new font, stylesheet and theme start; the classic header, unit and view bar, footer and theme script go; the
 * title band becomes a plain title row (public/v2.css).
 */
export function reframe(html, url, { alerts = 0 } = {}) {
  let h = String(html);
  h = h.replace(/<script>try\{var t=localStorage[\s\S]*?<\/script>/, THEME_BOOT)
    .replace(/<link href="https:\/\/fonts\.googleapis\.com\/css2\?family=Noto\+Sans[^>]*>/, FONTS.replace(/<link rel="preconnect"[^>]*>/g, ''))
    .replace('<link rel="stylesheet" href="/radar.css">', '<link rel="stylesheet" href="/radar.css"><link rel="stylesheet" href="/v2.css">');
  const start = h.indexOf('<main id="main">'), end = h.lastIndexOf('</main>');
  if (start < 0 || end < 0) return h;
  const inner = h.slice(start + '<main id="main">'.length, end).replace(/<svg class="rd-hero__mark"[\s\S]*?<\/svg>/, '');
  const head = h.slice(0, h.indexOf('<body'));
  return `${head}<body class="v2 v2-classic">${frame(inner, url, { alerts })}<script src="/v2.js" defer></script></body></html>`;
}
