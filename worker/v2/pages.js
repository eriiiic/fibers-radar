// The new front end's own pages besides the overview: alerts (/alerts) and the results calendar (/results).
import { esc } from '../admin-kit/radar-public.js';
import { inUnit } from './data.js';
import { alertsOf, KINDS, LEVELS } from './alerts.js';
import { calendar } from './calendar.js';
import { alertRow, unitTags, word } from './overview.js';
import { UNIT_NAME } from './shell.js';

const day = (d, o = { day: 'numeric', month: 'short', year: 'numeric' }) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' }) : '');
const head = (title, sub) => `<header class="v2-head"><h1>${esc(title)}</h1>${sub ? `<p class="v2-sub">${sub}</p>` : ''}</header>`;

/** Filter links that keep the unit and the other filters. */
function seg(url, key, options, current, label) {
  return `<nav class="v2-seg" aria-label="${esc(label)}">${Object.entries(options).map(([v, l]) => {
    const q = new URLSearchParams(url.search); q.delete('ui');
    if (v) q.set(key, v); else q.delete(key);
    const s = q.toString();
    return `<a href="${url.pathname}${s ? `?${s}` : ''}"${v === current ? ' aria-current="true"' : ''}>${esc(l)}</a>`;
  }).join('')}</nav>`;
}

export function alertsBody(ws, url, bu, now = Date.now()) {
  const kind = KINDS[url.searchParams.get('kind')] ? url.searchParams.get('kind') : '';
  const all = alertsOf(ws, { bu, now });
  const list = all.filter((a) => !kind || a.kind === kind);
  const n = (k) => all.filter((a) => a.kind === k).length;
  const groups = Object.keys(LEVELS).map((lv) => [lv, list.filter((a) => a.level === lv)]).filter(([, l]) => l.length);
  const rules = `<details class="v2-rules"><summary>How alerts are raised</summary><ul>
<li><b>Key moves.</b> A customer's or competitor's move marked as a threat or an opportunity for us in the last four months. Severity 3 is high.</li>
<li><b>Margins.</b> A competitor's own margin fell two points or more on the previous period in its latest results.</li>
<li><b>What it means for us.</b> Latest results read as negative or positive for us on the company page.</li>
<li><b>Late results.</b> Results more than two weeks past the expected date on the results calendar.</li>
<li><b>Radar.</b> A trend that moved into Act now, or entered the radar there, in the latest edition.</li></ul><p>Alerts are worked out from the facts on this site each time the page opens; nothing is scored by hand.</p></details>`;
  return `${head(`${word(all.filter((a) => a.level === 'high').length)} high ${all.filter((a) => a.level === 'high').length === 1 ? 'alert' : 'alerts'}${bu ? ` in ${UNIT_NAME[bu]}` : ''}, ${all.length} in all`, 'Threats, opportunities, late results and radar moves, most pressing first.')}
<div class="v2-tools">${seg(url, 'kind', { '': `All (${all.length})`, threat: `Threats (${n('threat')})`, opportunity: `Opportunities (${n('opportunity')})`, radar: `Radar (${n('radar')})`, late: `Late results (${n('late')})` }, kind, 'Kind of alert')}</div>
<div class="v2-cols">${groups.length ? groups.map(([lv, l]) => `<section class="v2-p" aria-labelledby="lv-${lv}"><h2 class="v2-at" id="lv-${lv}">${esc(LEVELS[lv])} <span class="v2-faint">${l.length}</span></h2><ul class="v2-als">${l.map((a) => alertRow(a)).join('')}</ul></section>`).join('') : '<section class="v2-p"><p>No alert for this choice. Pick another unit or kind above.</p></section>'}</div>${rules}`;
}

export function resultsBody(ws, url, bu, now = Date.now()) {
  const cal = calendar(ws, bu, now);
  const role = ['customer', 'competitor'].includes(url.searchParams.get('role')) ? url.searchParams.get('role') : '';
  const keep = (r) => !role || r.c.role === role || r.c.role === 'both';
  const up = cal.upcoming.filter(keep), due = cal.due.filter(keep), late = cal.late.filter(keep), recent = cal.recent.filter((c) => !role || c.role === role || c.role === 'both');
  // Upcoming, by month.
  const months = new Map();
  for (const r of up) { const k = r.expected.slice(0, 7); if (!months.has(k)) months.set(k, []); months.get(k).push(r); }
  const row = (r) => `<li><span class="v2-next__d">${esc(day(r.expected, { day: 'numeric', month: 'short' }))}</span><a href="/companies/${esc(r.c.slug)}">${esc(r.c.name)}</a><span class="v2-next__p">${esc(r.period)}</span><span class="v2-rl__u">${unitTags(r.c.units)}</span></li>`;
  const monthCols = [...months].slice(0, 6).map(([m, l]) => `<section class="v2-p" aria-labelledby="m-${m}"><h2 class="v2-at" id="m-${m}">${esc(day(`${m}-01`, { month: 'long', year: 'numeric' }))} <span class="v2-faint">${l.length}</span></h2><ul class="v2-next">${l.map(row).join('')}</ul></section>`).join('');
  const soon = up.filter((r) => r.days <= 21).length;
  return `${head(soon ? `${word(soon)} ${soon === 1 ? 'company' : 'companies'} should report in the next three weeks` : up.length ? `Next results expected ${day(up[0].expected, { day: 'numeric', month: 'long' })}` : 'No results expected yet', `${up.length + due.length + late.length} listed customers and competitors${bu ? ` in ${UNIT_NAME[bu]}` : ''} on the calendar: ${due.length} due now, ${late.length} late. Dates are estimates until the release is in.`)}
<div class="v2-tools">${seg(url, 'role', { '': 'All', customer: 'Customers', competitor: 'Competitors' }, role, 'Customers or competitors')}</div>
<div class="v2-cols v2-cols--3">${late.length ? `<section class="v2-p v2-p--threat" aria-labelledby="late-h"><h2 class="v2-at" id="late-h">Late <span class="v2-faint">${late.length}</span></h2><p class="v2-sub">Two weeks or more past the expected date. The results agent looks for these first.</p><ul class="v2-next">${late.map(row).join('')}</ul></section>` : ''}
${due.length ? `<section class="v2-p" aria-labelledby="due-h"><h2 class="v2-at" id="due-h">Due now <span class="v2-faint">${due.length}</span></h2><p class="v2-sub">Past the expected date by less than two weeks.</p><ul class="v2-next">${due.map(row).join('')}</ul></section>` : ''}
${monthCols}
<section class="v2-p" aria-labelledby="rec-h"><h2 class="v2-at" id="rec-h">Reported in the last 30 days <span class="v2-faint">${recent.length}</span></h2><ul class="v2-next">${recent.map((c) => `<li><span class="v2-next__d">${esc(day(c.latest.published, { day: 'numeric', month: 'short' }))}</span><a href="/companies/${esc(c.slug)}">${esc(c.name)}</a><span class="v2-next__p">${esc(c.latest.period)}</span><span class="v2-rl__u">${unitTags(c.units)}</span></li>`).join('') || '<li class="v2-faint">None in the last 30 days.</li>'}</ul></section></div>
<p class="v2-src">How dates are set: the date the same period came out a year before, plus a year; without it, the last release plus about 13 weeks (16 before a first quarter, when annual accounts come out). ${cal.noResults ? `${cal.noResults} listed ${cal.noResults === 1 ? 'company has' : 'companies have'} no results read yet and ${cal.noResults === 1 ? 'is' : 'are'} not on the calendar.` : ''}</p>`;
}

/** What the top bar search offers: companies, trends and moves, compact. */
export function searchIndex(ws) {
  const ROLE = { customer: 'Customer', competitor: 'Competitor', both: 'Customer and competitor' };
  return [
    ...ws.companies.map((c) => ['c', c.name, `/companies/${c.slug}`, [ROLE[c.role], c.country].filter(Boolean).join(', ')]),
    ...ws.trends.map((t) => ['t', t.name, `/radar/${t.slug}`, 'Trend']),
    ...ws.moves.slice(0, 200).map((m) => ['m', m.title, `/companies/${m.company_slug}`, `${m.company}${m.date ? `, ${m.date.slice(0, 7)}` : ''}`]),
  ];
}
export { inUnit };
