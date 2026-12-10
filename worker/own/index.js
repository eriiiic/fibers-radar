// Our own key data across the site. withOwn() takes a finished page and, when a unit's figures are loaded, puts the
// right panel in it: the full view on Our numbers, our quarter against peers on Quarter and on the margins list, our
// estimate behind the Outlook, a band on the overview, the monthly edition and Markets, our own alerts, a block on each
// company page and rows in the side-by-side comparison. ownBrief() gives the same figures to the AI agents as text.
// With nothing loaded, every page is exactly as before. The figures are internal: they are loaded and shown only when
// the site sits behind its password (worker/access.js).
import { UNITS } from '../radar/packs.js';
import { outlooks } from '../companies/db.js';
import { wanted } from '../companies/compare.js';
import { workspace } from '../v2/data.js';
import { peerRows } from '../v2/overview.js';
import { accessOn } from '../access.js';
import { OWN_UNITS, ownSets } from './db.js';
import { brief, viewOf } from './model.js';
import { alertsPanel, band, companyBlock, compareRows, fullPanel, outlookPanel, quarterPanel, unitsTable } from './view.js';

/** The loaded units as views, with what the rest of the site knows about each (peers' margins, the outlook). Null when nothing is loaded. */
export async function ownContext(db) {
  const sets = await ownSets(db).catch(() => ({}));
  const units = OWN_UNITS.filter((u) => sets[u]);
  if (!units.length) return null;
  const ws = await workspace(db);
  const look = await outlooks(db).catch(() => ({}));
  const views = units.map((u) => viewOf(sets[u]));
  // The whole business ('fibers') is read against every peer; it has no outlook of its own.
  const ctx = Object.fromEntries(units.map((u) => [u, { peers: peerRows(ws, u === 'fibers' ? '' : u), outlook: look[u] ?? '' }]));
  const total = views.find((v) => v.total) ?? null, byUnit = views.filter((v) => !v.total);
  // A unit's pages show that unit; the all-units pages show the Fibers total when it is loaded, else each unit.
  const pick = (bu) => (bu ? byUnit.filter((v) => v.unit === bu) : total ? [total] : byUnit);
  return { ws, views, total, byUnit, ctxOf: (u) => ctx[u] ?? {}, pick };
}

/** Our figures and their reading as text for a prompt ('' when nothing is loaded for the unit). */
export async function ownBrief(db, bu = '') {
  const own = await ownContext(db).catch(() => null);
  if (!own) return '';
  if (bu) return own.pick(bu).map((v) => brief(v, own.ctxOf(v.unit))).join('\n\n');
  // Every unit: the whole business in full when loaded, then each unit in short.
  return [...(own.total ? [brief(own.total, own.ctxOf('fibers'))] : []), ...own.byUnit.map((v) => brief(v, own.ctxOf(v.unit), { short: Boolean(own.total) || own.byUnit.length > 1 }))].join('\n\n');
}

const after = (html, re, add) => { const m = re.exec(html); return m ? `${html.slice(0, m.index + m[0].length)}${add}${html.slice(m.index + m[0].length)}` : html; };
const before = (html, needle, add) => { const i = html.indexOf(needle); return i < 0 ? html : `${html.slice(0, i)}${add}${html.slice(i)}`; };
/** After the page's own title block inside the new frame's main area. */
const afterHead = (html, add) => { const i = html.indexOf('class="v2-main"'); const j = i < 0 ? -1 : html.indexOf('</header>', i); return j < 0 ? html : `${html.slice(0, j + 9)}${add}${html.slice(j + 9)}`; };

/** Puts our own panels in a page. */
export async function withOwn(res, request, env, url) {
  if (request.method !== 'GET' || res.status !== 200 || !(res.headers.get('content-type') ?? '').includes('text/html') || !env.DB) return res;
  // Internal figures show only behind the site's password.
  if (!accessOn(env)) return res;
  const p = url.pathname.replace(/\/+$/, '') || '/';
  if (p.startsWith('/admin') || !/^\/(radar|companies|margins|markets|alerts)(\/|$)/.test(p)) return res;
  const own = await ownContext(env.DB).catch((e) => { console.error(JSON.stringify({ msg: 'own figures failed', error: String(e) })); return null; });
  if (!own) return res;
  const bu = UNITS.some((u) => u.slug === url.searchParams.get('bu')) ? url.searchParams.get('bu') : '';
  const views = own.pick(bu);
  let html = await res.text();
  const all = (fn) => views.map(fn).join('');
  if (p === '/companies') {
    html = after(html, /<section class="ws-pane[^"]*" id="pane-numbers"[^>]*>/, `${all((v) => fullPanel(v, own.ctxOf(v.unit)))}${bu ? '' : unitsTable([...own.byUnit, ...(own.total ? [own.total] : [])])}`);
    html = after(html, /<section class="ws-pane[^"]*" id="pane-quarter"[^>]*>/, all((v) => quarterPanel(v, own.ctxOf(v.unit))));
    // Each unit's estimate is set against that unit's outlook, so the all-units view shows every unit's.
    html = after(html, /<section class="ws-pane[^"]*" id="pane-readings"[^>]*>/, (bu ? views : own.byUnit.length ? own.byUnit : views).map((v) => outlookPanel(v, own.ctxOf(v.unit))).join(''));
  } else if (p === '/radar') {
    html = before(html, '<div class="v2-ov__top">', all((v) => band(v)));
  } else if (p.startsWith('/radar/edition/')) {
    html = before(html, '<div class="rd-two">', all((v) => band(v, { lead: 'Where we stand as this edition lands' })));
  } else if (p === '/margins') {
    html = afterHead(html, all((v) => quarterPanel(v, own.ctxOf(v.unit), { max: 0 })));
  } else if (p === '/markets') {
    html = afterHead(html, all((v) => band(v, { lead: 'Our own price and raw material' })));
  } else if (p === '/alerts') {
    html = afterHead(html, alertsPanel(bu ? views : own.views, own.ctxOf));
  } else if (p === '/companies/compare') {
    const cos = wanted(url).map((s) => own.ws.bySlug.get(s)).filter(Boolean);
    const m = /<tr class="cmp-sec"><th scope="rowgroup" colspan="(\d+)">Competitive position/.exec(html);
    // The whole business first, then the units the compared companies are in; with one unit chosen, that unit only.
    const vs = bu ? own.byUnit.filter((v) => v.unit === bu) : [...(own.total ? [own.total] : []), ...own.byUnit.filter((v) => cos.some((c) => c.units.includes(v.unit)))];
    if (m && cos.length + 2 === Number(m[1])) html = `${html.slice(0, m.index)}${compareRows(vs, cos, m[1])}${html.slice(m.index)}`;
  } else if (p.startsWith('/companies/')) {
    const c = own.ws.bySlug.get(p.slice('/companies/'.length));
    const v = c ? own.byUnit.find((x) => c.units.includes(x.unit)) : null;
    if (v) html = before(html, '<div class="rd-two">', companyBlock(v, c));
  }
  return new Response(html, { status: 200, headers: res.headers });
}
