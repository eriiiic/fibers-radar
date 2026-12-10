// One navigation for the whole site (Eric's choice, 1 Dec 2026): the business unit first, then one row of views.
// The radar and the landscape were two sections with their own menus; they are now views of one site:
//
//   All units | Mobility | Lifestyle | Hygiene
//   Overview · Quarter · Position · Moves · Companies · Outlook · Our numbers  |  How it works
//
// How it works (/how-it-works) closes the row, set apart: it explains the site rather than being a view of the data.
// Overview is /radar (the radar, the edition and the trends by ring); the other views are the panes of /companies.
// A unit link keeps the view, a view link keeps the unit. The bar replaces the shell's "Radar | Landscape" menu.
import { UNITS } from './radar/packs.js';
import { esc } from './admin-kit/radar-public.js';

export const VIEWS = [
  { id: 'overview', label: 'Overview', what: 'The radar, the latest edition and the trends by ring' },
  { id: 'quarter', label: 'Quarter', what: 'What customers\' and competitors\' latest results add up to' },
  { id: 'position', label: 'Position', what: 'Competitive position, matrix and SWOT' },
  { id: 'moves', label: 'Moves', what: 'Capacity, closures, deals and pricing moves' },
  { id: 'companies', label: 'Companies', what: 'Every customer and competitor tracked' },
  { id: 'readings', label: 'Outlook', what: 'The 18-month outlook and our reading of the reports' },
  { id: 'numbers', label: 'Our numbers', what: 'Our own published figures, for scale' },
];
const UNIT_IDS = UNITS.map((u) => u.slug);

/** The address of a view for a unit ('' = all units). */
export function viewHref(view, bu = '') {
  const q = new URLSearchParams();
  if (view !== 'overview' && view !== 'position') q.set('tab', view);
  if (bu) q.set('bu', bu);
  const s = q.toString();
  return `${view === 'overview' ? '/radar' : '/companies'}${s ? `?${s}` : ''}`;
}

/** Where a request stands: its view and unit (a trend or company page sits under Overview or Companies). */
export function whereAmI(url) {
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const bu = UNIT_IDS.includes(url.searchParams.get('bu')) ? url.searchParams.get('bu') : '';
  if (p === '/companies') {
    const tab = url.searchParams.get('tab') ?? '';
    return { view: VIEWS.some((v) => v.id === tab && tab !== 'overview') ? tab : 'position', bu, page: true };
  }
  if (p.startsWith('/companies/')) return { view: 'companies', bu, page: false };
  if (p === '/how-it-works') return { view: 'how', bu, page: true };
  return { view: 'overview', bu, page: p === '/radar' };
}

/** The bar: units as a segmented control, then the views as tabs. `page` = the view itself, not a page under it. */
export function siteBar({ view, bu, page }) {
  const units = [{ slug: '', short: 'All units', title: 'All business units' }, ...UNITS];
  const unitLinks = units.map((u) => `<a href="${esc(viewHref(view, u.slug))}" data-bu="${u.slug}"${u.slug === bu ? ' class="on" aria-current="true"' : ''} title="${esc(u.title)}">${esc(u.short)}</a>`).join('');
  const viewLinks = VIEWS.map((v) => `<a href="${esc(viewHref(v.id, bu))}" data-view="${v.id}" title="${esc(v.what)}"${v.id === view ? ` class="on"${page ? ' aria-current="page"' : ''}` : ''}>${esc(v.label)}</a>`).join('');
  const how = `<a class="sb-how${view === 'how' ? ' on' : ''}" href="/how-it-works" data-view="how" title="How the radar is made: the engine in numbers, its loops and its checks"${view === 'how' ? ' aria-current="page"' : ''}>How it works</a>`;
  return `<div class="sb" id="sb"><div class="wrap sb__in"><nav class="sb-units" aria-label="Business unit">${unitLinks}</nav><nav class="sb-views" aria-label="Views">${viewLinks}${how}</nav></div></div>`;
}

/** Puts the bar under the header and takes out the shell's old two-link menu. */
export const withSiteBar = (html, url) => html
  .replace(/<nav aria-label="Main">[\s\S]*?<\/nav>/, '')
  .replace('</header>', () => `</header>${siteBar(whereAmI(url))}`);
