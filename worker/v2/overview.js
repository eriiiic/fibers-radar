// Trends, first tab (/trends in the new front end): the radar and the trends by ring, then where the evidence is
// building. Also the shared bits of the new pages: unit tags, alert rows, number words and the peers of the latest quarter.
import { UNITS } from '../radar/packs.js';
import { esc, fmtDay, groupOrder, numbered, radarSvg, ringLabel, trendUrl, weightBars, momentumTag } from '../admin-kit/radar-public.js';
import { inUnit } from './data.js';
import { KINDS } from './alerts.js';
import { UNIT_CODE, UNIT_NAME, v2Href } from './shell.js';
import { SITE } from '../radar/defaults.js';

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
export const word = (n, cap = true) => { const w = WORDS[n] ?? String(n); return cap ? w : w.toLowerCase(); };
const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);
const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');

/** Unit tags (MOB, LS, HYG) for a list of unit slugs. */
export const unitTags = (units) => UNITS.filter((u) => (units ?? []).includes(u.slug)).map((u) => `<span class="v2-tag v2-tag--${u.slug}" title="${esc(u.title)}">${UNIT_CODE[u.slug]}</span>`).join('');

/** The radar chart with each area's name curved along the outer rim, inside a tight frame. Top names read clockwise;
 * bottom ones run the other way so every name stays upright. */
export function rimLabels(svg, labels) {
  const C = Number(/data-c="([\d.]+)"/.exec(svg)?.[1] ?? 320), R = Number(/data-r="([\d.]+)"/.exec(svg)?.[1] ?? 300);
  const span = (2 * Math.PI) / groupOrder.length;
  const pt = (a, r) => `${(C + r * Math.cos(a)).toFixed(1)} ${(C + r * Math.sin(a)).toFixed(1)}`;
  const half = span / 2 - 0.06;
  const defs = [], texts = [];
  groupOrder.forEach((g, i) => {
    const mid = -Math.PI / 2 + (i + 0.5) * span;
    const bottom = Math.sin(mid) > 0.05;
    const r = bottom ? R + 17 : R + 6;
    const d = bottom ? `M ${pt(mid + half, r)} A ${r} ${r} 0 0 0 ${pt(mid - half, r)}` : `M ${pt(mid - half, r)} A ${r} ${r} 0 0 1 ${pt(mid + half, r)}`;
    defs.push(`<path id="rim-${esc(g)}" d="${d}" fill="none"/>`);
    texts.push(`<text class="v2-rim" data-g="${esc(g)}"><textPath href="#rim-${esc(g)}" startOffset="50%" text-anchor="middle">${esc(labels[g] ?? g)}</textPath></text>`);
  });
  return svg.replace(/<text[^>]*class="rd-group-label"[^>]*>[^<]*<\/text>/g, '')
    .replace(/viewBox="[^"]*"/, `viewBox="${C - R - 22} ${C - R - 22} ${2 * R + 44} ${2 * R + 44}"`)
    .replace(/(<svg[^>]*>)/, `$1<defs>${defs.join('')}</defs>${texts.join('')}`);
}

/** One alert as a list row. */
export function alertRow(a, { compact = false } = {}) {
  return `<li class="v2-al v2-al--${a.kind}"><span class="v2-lv v2-lv--${a.kind}">${esc(KINDS[a.kind])}</span><div class="v2-al__b"><a href="${esc(a.href)}"><b>${esc(a.company?.name ?? a.trend?.name ?? '')}</b></a><p class="v2-al__t">${esc(a.title)}</p>${!compact && a.text ? `<p class="v2-al__x">${esc(a.text)}</p>` : ''}<p class="v2-al__m">${unitTags(a.units)}<span>${esc(a.why)}${a.date ? `, ${esc(day(a.date))}` : ''}</span>${a.level === 'high' && compact ? '<span class="v2-hi">Decide now</span>' : ''}</p>${a.also?.length ? `<p class="v2-al__also">Also: ${a.also.map((x) => esc(x.title)).join('; ')}</p>` : ''}</div></li>`;
}

/** The latest quarter's peers: competitors with a margin step, most relevant first. */
export function peerRows(ws, bu) {
  const peers = ws.companies.filter((c) => c.role !== 'customer' && inUnit(c.units, bu) && c.step && c.latest?.period);
  const counts = new Map();
  for (const c of peers) counts.set(c.latest.period, (counts.get(c.latest.period) ?? 0) + 1);
  const period = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const rows = peers.filter((c) => c.latest.period === period).sort((a, b) => Number(b.p?.relevance ?? 0) - Number(a.p?.relevance ?? 0) || a.step.chg - b.step.chg);
  return { period, rows, fell: rows.filter((c) => c.step.chg < 0).length };
}

/** The radar panel: the chart and the trends by ring, with its action title and source line. */
export function radarPanel(ws, bu = '') {
  const trends = ws.trends.filter((t) => inUnit(t.units, bu));
  const n = numbered(trends);
  const ed = ws.latest;
  // The trends by urgency: one block per ring, each trend with its area and units, so the chart and the list read together.
  const AREA = SITE.public?.svg?.labels ?? {};
  const ringBoard = `<div class="v2-rb">${['act', 'prepare', 'watch'].map((r) => {
    const l = n.sorted.filter((t) => t.ring === r);
    if (!l.length) return '';
    return `<section class="v2-rg v2-rg--${r}" aria-label="${esc(ringLabel(r))}"><h3 class="v2-rg__h">${esc(ringLabel(r))} <span>${l.length}</span></h3><ol>${l.map((t) => `<li data-trend="${esc(trendUrl(t.slug))}"><span class="v2-rg__n">${n.numbers.get(String(t.slug))}</span><a href="${trendUrl(esc(t.slug))}">${esc(t.name)}</a><span class="v2-rg__a">${esc(AREA[t.grp] ?? '')}</span><span class="v2-rl__u">${unitTags(t.units)}</span></li>`).join('')}</ol></section>`;
  }).join('')}</div>`;
  // The kit draws the area names outside the circle, with wide margins for them. Here they run along the rim instead,
  // so the circle fills the card.
  const chart = rimLabels(radarSvg(n.sorted, n.numbers), AREA);
  return `<section class="v2-p v2-ov__main" aria-labelledby="ed-k ed-h"><header class="v2-ph"><div><p class="v2-kick" id="ed-k">Industry strategic radar${bu ? `, ${UNIT_NAME[bu]}` : ''}: the signals and trends reshaping polyester fibres</p><h2 class="v2-at" id="ed-h">${esc(ed?.title ?? 'The first edition is being written')}</h2><p class="v2-sub">${trends.length} ${plural(trends.length, 'trend')} on the radar${bu ? ` for ${UNIT_NAME[bu]}` : ''}${ed ? `, edition of ${esc(fmtDay(ed.published_at))}` : ''}. Closer to the centre: decide sooner; larger dot: more evidence.</p></div></header>
<div class="v2-radar">${trends.length ? `<div class="v2-radar__fig">${chart}</div>${ringBoard}` : '<p class="v2-faint">No trend is tagged for this unit yet.</p>'}</div>
<p class="v2-src">Source: Fibers Radar${ed ? ` edition ${esc(ed.week)}, published ${esc(fmtDay(ed.published_at))}` : ''}. Rings: ${['act', 'prepare', 'watch'].map((r) => esc(ringLabel(r))).join(', ')}.${ed ? ` <a href="${esc(v2Href('edition'))}">Read this month's edition</a>` : ''}</p></section>`;
}

/** Trends, first tab: the radar, then where the evidence is building. */
export function trendsBody(ws, bu = '') {
  const trends = ws.trends.filter((t) => inUnit(t.units, bu));
  const n = numbered(trends);
  const strongest = [...trends].sort((a, b) => Number(b.weight?.strength ?? 0) - Number(a.weight?.strength ?? 0))[0];
  const rising = trends.filter((t) => t.weight?.momentum === 'rising').length;
  const wTitle = strongest ? `${strongest.name} carries the most evidence${rising ? `; ${word(rising, false)} ${plural(rising, 'trend is', 'trends are')} rising` : ''}` : 'No evidence weighed yet';
  const weight = `<section class="v2-p" aria-labelledby="wt-h"><h2 class="v2-at" id="wt-h">${esc(wTitle)}</h2><p class="v2-sub">Evidence behind each trend over recent weeks, strongest first, and which way it is heading.</p>${weightBars(trends, n.numbers)}</section>`;
  return `<h1 class="sr">Trends: the radar</h1><div class="v2-ov v2-trends">${radarPanel(ws, bu)}${weight}</div>`;
}
export { momentumTag };
