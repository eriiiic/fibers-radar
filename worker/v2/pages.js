// The new front end's own pages besides the overview: alerts (/alerts), the results calendar (/results), and the full
// lists behind the overview's key figures: moves (/moves) and peer margins (/margins).
import { esc } from '../admin-kit/radar-public.js';
import { inUnit } from './data.js';
import { decisions, LEVELS } from './alerts.js';
import { calendar } from './calendar.js';
import { alertRow, peerRows, unitTags, word } from './overview.js';
import { MOVE_KINDS } from '../companies/strategy.js';
import { sparkSvg } from '../companies/results.js';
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
  const kind = ['threat', 'opportunity', 'radar'].includes(url.searchParams.get('kind')) ? url.searchParams.get('kind') : '';
  const all = decisions(ws, { bu, now });
  const list = all.filter((a) => !kind || a.kind === kind);
  const n = (k) => all.filter((a) => a.kind === k).length;
  const hi = all.filter((a) => a.level === 'high').length, mid = all.filter((a) => a.level === 'medium').length;
  const late = calendar(ws, bu, now).late.length;
  const groups = Object.keys(LEVELS).map((lv) => [lv, list.filter((a) => a.level === lv)]).filter(([, l]) => l.length);
  const rules = `<details class="v2-rules"><summary>How alerts are raised</summary><ul>
<li><b>Key moves.</b> A customer's or competitor's move marked as a threat or an opportunity for us in the last four months. Severity 3 means decide now.</li>
<li><b>Margins.</b> A competitor's own margin fell two points or more on the previous period in its latest results.</li>
<li><b>What it means for us.</b> Latest results read as negative or positive for us on the company page.</li>
<li><b>Radar.</b> A trend that moved into Act now, or entered the radar there, in the latest edition.</li></ul><p>One line per company: when a company is flagged twice, its other reasons show under it. Late results are on the results calendar. Alerts are worked out from the facts on this site each time the page opens; nothing is scored by hand.</p></details>`;
  const title = hi ? `${word(hi)} ${hi === 1 ? 'decision' : 'decisions'} to make${bu ? ` in ${UNIT_NAME[bu]}` : ''}, ${word(mid, false)} to follow` : `Nothing to decide now${bu ? ` in ${UNIT_NAME[bu]}` : ''}; ${word(mid, false)} to follow`;
  return `${head(title, `Threats, opportunities and radar moves, most pressing first, one line per company.${late ? ` ${word(late)} ${late === 1 ? 'company is' : 'companies are'} late to report: <a href="/results${bu ? `?bu=${bu}` : ''}">results calendar</a>.` : ''}`)}
<div class="v2-tools">${seg(url, 'kind', { '': `All (${all.length})`, threat: `Threats (${n('threat')})`, opportunity: `Opportunities (${n('opportunity')})`, radar: `Radar (${n('radar')})` }, kind, 'Kind of alert')}</div>
<div class="v2-cols">${groups.length ? groups.map(([lv, l]) => `<section class="v2-p${lv === 'high' ? ' v2-p--decide' : ''}" aria-labelledby="lv-${lv}"><h2 class="v2-at" id="lv-${lv}">${esc(LEVELS[lv])} <span class="v2-faint">${l.length}</span></h2><ul class="v2-als">${l.map((a) => alertRow(a)).join('')}</ul></section>`).join('') : '<section class="v2-p"><p>No alert for this choice. Pick another unit or kind above.</p></section>'}</div>${rules}`;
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

const IMPACTS = { threat: 'Threat', opportunity: 'Opportunity', watch: 'Watch' };
const ROLES = { customer: 'Customers', competitor: 'Competitors' };
const roleOk = (r, role) => !role || (role === 'customer' ? r === 'customer' || r === 'both' : r !== 'customer');

/** Every live customer and competitor move, filtered by impact for us, kind and role: the list behind the key figures. */
export function movesBody(ws, url, bu) {
  const g = (k, ok) => (ok[url.searchParams.get(k)] ? url.searchParams.get(k) : '');
  const impact = g('impact', IMPACTS), kind = g('kind', MOVE_KINDS), role = g('role', ROLES);
  const scoped = ws.moves.filter((m) => inUnit(m.units, bu));
  const list = scoped.filter((m) => (!impact || m.impact === impact) && (!kind || m.kind === kind) && roleOk(m.role, role));
  const title = `${list.length} ${list.length === 1 ? 'move' : 'moves'}${impact === 'threat' ? ': threats' : impact === 'opportunity' ? ': opportunities' : impact === 'watch' ? ' to watch' : ''}${kind ? `: ${MOVE_KINDS[kind].toLowerCase()}` : ''}${role ? `, by ${ROLES[role].toLowerCase()}` : ''}${bu ? ` in ${UNIT_NAME[bu]}` : ''}`;
  const count = (f) => scoped.filter(f).length;
  const kinds = Object.keys(MOVE_KINDS).filter((k) => scoped.some((m) => m.kind === k));
  const companies = new Set(list.map((m) => m.company_slug)).size;
  const rows = list.map((m) => `<tr><td class="v2-mvt__d">${esc(m.date ? day(m.date) : m.period ?? '')}</td><td><a href="/companies/${esc(m.company_slug)}">${esc(m.company)}</a><br><span class="v2-faint">${m.role === 'customer' ? 'Customer' : m.role === 'both' ? 'Customer and competitor' : 'Competitor'}</span></td><td><b class="v2-mvt__t">${esc(m.title)}</b>${m.means ? `<span class="v2-mvt__m">${esc(m.means)}</span>` : ''}</td><td><span class="v2-faint">${esc(MOVE_KINDS[m.kind] ?? m.kind ?? '')}</span></td><td>${IMPACTS[m.impact] ? `<span class="v2-lv v2-lv--${esc(m.impact)}">${esc(IMPACTS[m.impact])}</span>` : ''}${m.severity === 3 ? ' <span class="v2-hi">Decide now</span>' : ''}</td><td><span class="v2-rl__u">${unitTags(m.units)}</span></td><td>${m.url ? `<a href="${esc(m.url)}" rel="noopener" target="_blank">Source</a>` : ''}</td></tr>`).join('');
  return `${head(title, `${companies} ${companies === 1 ? 'company' : 'companies'}. Each row is one move (a plant, a deal, a price step), so a company can appear more than once. Newest first.`)}
<div class="v2-tools">${seg(url, 'impact', { '': `All (${scoped.length})`, threat: `Threats (${count((m) => m.impact === 'threat')})`, opportunity: `Opportunities (${count((m) => m.impact === 'opportunity')})`, watch: `To watch (${count((m) => m.impact === 'watch')})` }, impact, 'Impact for us')}
${seg(url, 'role', { '': 'Everyone', competitor: 'Competitors', customer: 'Customers' }, role, 'Customers or competitors')}
${seg(url, 'kind', Object.fromEntries([['', 'Every kind'], ...kinds.map((k) => [k, MOVE_KINDS[k]])]), kind, 'Kind of move')}</div>
<section class="v2-p">${list.length ? `<div class="v2-scroll"><table class="v2-t v2-mvt"><thead><tr><th scope="col">Date</th><th scope="col">Company</th><th scope="col">Move and what it means for us</th><th scope="col">Kind</th><th scope="col">For us</th><th scope="col">Units</th><th scope="col"><span class="sr">Source</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p>No move for this choice. Clear a filter above.</p>'}</section>
<p class="v2-src">Source: moves read from company releases and the press, on the company pages.<a href="/companies?tab=moves${bu ? `&bu=${bu}` : ''}">Moves on the timeline</a></p>`;
}

const pct1 = (v) => `${(Math.round(v * 10) / 10).toFixed(1)}%`;
const pts1 = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 10) / 10).toFixed(1)}`;

/** Every competitor's own margin in the latest quarter against the period before: the full list behind the overview panel. */
export function marginsBody(ws, url, bu) {
  const { period, rows, fell } = peerRows(ws, bu);
  const dir = ['fell', 'rose'].includes(url.searchParams.get('dir')) ? url.searchParams.get('dir') : '';
  const sorted = [...rows].sort((a, b) => a.step.chg - b.step.chg).filter((c) => !dir || (dir === 'fell' ? c.step.chg < 0 : c.step.chg > 0));
  const rose = rows.filter((c) => c.step.chg > 0).length;
  const other = ws.companies.filter((c) => c.role !== 'customer' && inUnit(c.units, bu) && c.step && c.latest?.period && c.latest.period !== period).sort((a, b) => a.name.localeCompare(b.name));
  const row = (c) => `<tr><td><a href="/companies/${esc(c.slug)}">${esc(c.name)}</a></td><td><span class="v2-faint">${esc(c.g.mg.name)}</span></td><td><span class="v2-rl__u">${unitTags(c.units)}</span></td><td class="n">${esc(c.latest.period)}</td><td class="n">${pct1(c.step.from)}</td><td class="n"><b>${pct1(c.step.to)}</b></td><td class="n ${c.step.chg < 0 ? 'v2-dn' : c.step.chg > 0 ? 'v2-up' : ''}">${pts1(c.step.chg)}</td><td>${sparkSvg(c.g.mg.spark, 'line')}</td></tr>`;
  const table = (list) => `<div class="v2-scroll"><table class="v2-t"><thead><tr><th scope="col">Peer</th><th scope="col">Margin read</th><th scope="col">Units</th><th scope="col" class="n">Period</th><th scope="col" class="n">Before</th><th scope="col" class="n">Latest</th><th scope="col" class="n">Change, pts</th><th scope="col"><span class="sr">Trend</span></th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>`;
  return `${head(period ? `${word(fell)} of ${rows.length} peers lost margin in ${period}${bu ? ` in ${UNIT_NAME[bu]}` : ''}` : 'No peer margins to compare yet', "Each competitor's own margin (the one it reports: gross, EBITDA or operating), latest period against the one before. Margins differ by definition, so compare the change, not the level. Biggest falls first.")}
${period ? `<div class="v2-tools">${seg(url, 'dir', { '': `All (${rows.length})`, fell: `Fell (${fell})`, rose: `Rose (${rose})` }, dir, 'Direction')}</div>
<section class="v2-p" aria-labelledby="mg-h"><h2 class="v2-at" id="mg-h">${esc(period)}</h2>${sorted.length ? table(sorted) : '<p>None for this choice.</p>'}</section>` : ''}
${other.length ? `<section class="v2-p" aria-labelledby="mg-o"><h2 class="v2-at" id="mg-o">Latest results from another period <span class="v2-faint">${other.length}</span></h2><p class="v2-sub">Half-year or annual reporters, or not yet out for ${esc(period ?? 'the quarter')}. Not counted above.</p>${table(other)}</section>` : ''}
<p class="v2-src">Source: company releases as read on the company pages. <a href="/companies?tab=quarter${bu ? `&bu=${bu}` : ''}">Quarter read-through</a></p>`;
}
