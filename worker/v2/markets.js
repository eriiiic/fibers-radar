// /markets: the market and macro series the site follows, by group, for all units or one. Each card: latest value,
// change on three months and a year, two years of monthly points. Group titles say what moved.
import { esc } from '../admin-kit/radar-public.js';
import { GROUPS, SOURCE_NAME, sourceUrl } from '../markets/catalog.js';
import { bigMoves, fmt, fmtChg, marketData } from '../markets/brief.js';
import { unitTags } from './overview.js';
import { UNIT_NAME } from './shell.js';

const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
// Colour by sign: a rise is green, a fall red, a small change grey. It shows the direction of the series, not whether
// that direction helps us.
const tone = (s, v) => (v == null || Math.abs(v) < (s.read === 'pts' ? 0.05 : 0.5) ? 'flat' : v > 0 ? 'pos' : 'neg');
const mon = (d) => new Date(`${String(d).slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
/** Two years of monthly points as a line with a light area under it, coloured by the year's direction, the latest point
 * marked, and the first and last months and the low and high written under it. */
function line(points, dir) {
  const v = points.map((p) => p.value);
  if (v.length < 2) return '';
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1, n = v.length;
  const x = (i) => (i * 100) / (n - 1), y = (val) => 44 - ((val - lo) / span) * 38;
  const d = v.map((val, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)} ${y(val).toFixed(2)}`).join('');
  const lastY = (y(v[n - 1]) / 48) * 100;
  return `<div class="v2-mk__ch v2-mk__ch--${dir}"><svg viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="v2-mk__area" d="${d}L100 48L0 48Z"/><line x1="0" x2="100" y1="${y(v[0]).toFixed(2)}" y2="${y(v[0]).toFixed(2)}" class="v2-mk__base" vector-effect="non-scaling-stroke"/><path d="${d}" class="v2-mk__ln" vector-effect="non-scaling-stroke"/></svg><i class="v2-mk__dot" style="top:${lastY.toFixed(1)}%"></i></div>
<p class="v2-mk__ax"><span>${esc(mon(points[0].date))}</span><span>Low ${esc(fmt(lo))}, high ${esc(fmt(hi))}</span><span>${esc(mon(points[n - 1].date))}</span></p>`;
}
const arrow = (v) => (v > 0 ? '↑' : v < 0 ? '↓' : '→');

function card(s) {
  if (!s.last) return `<li class="v2-mk is-empty"><p class="v2-mk__l">${esc(s.label)}</p><p class="v2-faint">${s.status === 'error' ? 'Not available from the source at the last try.' : 'Arrives with the next refresh.'}</p></li>`;
  const ch = (v, w) => (v == null ? '' : `<span class="v2-mk__c v2-mk__c--${tone(s, v)}"><span aria-hidden="true">${arrow(v)}</span> ${esc(fmtChg(s, v))} <span class="v2-faint">${w}</span></span>`);
  return `<li class="v2-mk"><p class="v2-mk__l">${esc(s.label)}</p>
<p class="v2-mk__v"><b>${esc(fmt(s.last.value))}</b> <span>${esc(s.unit)}</span></p>
<p class="v2-mk__chg">${ch(s.chg3, '3 months')}${ch(s.chg12, '1 year')}</p>
<div class="v2-mk__sp">${line(s.spark, tone(s, s.chg12 ?? s.chg3))}</div>
<p class="v2-mk__f">${unitTags(s.units)}<span>${esc(day(s.last.date))}</span> ${sourceUrl(s) ? `<a href="${esc(sourceUrl(s))}" rel="noopener noreferrer" target="_blank" title="Open at the source">${esc(SOURCE_NAME[s.source] ?? s.source)}</a>` : `<span>${esc(s.note || SOURCE_NAME[s.source] || s.source)}</span>`}</p></li>`;
}

/** A group's action title: its largest three-month moves, or a plain statement. */
function groupTitle(g, rows) {
  const big = bigMoves(rows).slice(0, 2);
  if (big.length) return big.map((s) => `${s.label.replace(/ \(.*\)$/, '')} ${fmtChg(s, s.chg3)}`).join('; ') + ' over three months';
  const any = rows.filter((s) => s.chg3 != null);
  return any.length ? 'No large move over three months' : 'No figures yet';
}

export async function marketsBody(db, bu = '') {
  const rows = await marketData(db, bu);
  const withData = rows.filter((s) => s.last);
  const big = bigMoves(withData);
  const title = big.length ? `${big.slice(0, 2).map((s) => `${s.label.replace(/ \(.*\)$/, '')} ${fmtChg(s, s.chg3)}`).join(', ')} in three months` : withData.length ? 'Markets were calm over the last three months' : 'Market data is on its way';
  const head = `<header class="v2-head"><p class="v2-kick">Market and macro data${bu ? `, ${esc(UNIT_NAME[bu])}` : ''}</p><h1>${esc(title)}</h1><p class="v2-sub">${withData.length} official public series: energy and feedstock, the chemical chain, competing fibres, what our customers make, currencies and the macro backdrop. The radar's agents and the quarter analysis read the same figures.</p></header>`;
  if (!withData.length) return `${head}<section class="v2-p"><p>The series are fetched from FRED, Eurostat and the ECB a few at a time, every half hour, so the page fills within a few hours of the first run. The list and its sources are in the admin under Market data.</p></section>`;
  const groups = Object.keys(GROUPS).map((g) => [g, rows.filter((s) => s.grp === g)]).filter(([, l]) => l.length).map(([g, l]) => `<section class="v2-p v2-mkg" aria-labelledby="mk-${g}"><p class="v2-kick">${esc(GROUPS[g].label)}</p><h2 class="v2-at" id="mk-${g}">${esc(groupTitle(g, l))}</h2><p class="v2-sub">${esc(GROUPS[g].what)}</p><ul class="v2-mks">${l.map(card).join('')}</ul></section>`).join('');
  const note = `<p class="v2-src">Sources: FRED (Federal Reserve Bank of St. Louis, which republishes IMF commodity prices and US statistics), Eurostat and the ECB Data Portal. Changes on three months and a year: green for a rise, red for a fall, grey when nearly flat; the colour shows direction, not whether it helps us. Each chart covers up to two years of monthly points, coloured by the change over the year; the dashed line marks where it started. Dates are each series' latest. Paid price assessments (ICIS, Platts, CCF, Argus) for PX, PTA, MEG or fibre are not shown: their licences do not allow it here.</p>`;
  return `${head}<div class="v2-mkwrap">${groups}</div>${note}`;
}
