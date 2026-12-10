// The overview of the new front end (/radar): one screen built like a strategy slide. Every panel has an action title
// (its conclusion as a sentence), the evidence below it and a source line. Figures are split by business unit.
import { UNITS } from '../radar/packs.js';
import { esc, fmtDay, groupOrder, numbered, radarSvg, ringLabel, trendUrl, weekUrl, weightBars, momentumTag } from '../admin-kit/radar-public.js';
import { sparkSvg } from '../companies/results.js';
import { inUnit } from './data.js';
import { alertsOf, KINDS } from './alerts.js';
import { calendar } from './calendar.js';
import { UNIT_CODE, UNIT_NAME, v2Href } from './shell.js';
import { SITE } from '../radar/defaults.js';

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
export const word = (n, cap = true) => { const w = WORDS[n] ?? String(n); return cap ? w : w.toLowerCase(); };
const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);
const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
const pct = (v) => `${(Math.round(v * 10) / 10).toFixed(1)}%`;
const pts = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 10) / 10).toFixed(1)}`;

/** Unit tags (MOB, LS, HYG) for a list of unit slugs. */
export const unitTags = (units) => UNITS.filter((u) => (units ?? []).includes(u.slug)).map((u) => `<span class="v2-tag v2-tag--${u.slug}" title="${esc(u.title)}">${UNIT_CODE[u.slug]}</span>`).join('');

/** A key figure with its split by unit: the big number is the chosen unit's (or all), the bars compare the three. */
function tile(labelText, per, { tone = '', fmt = (v) => String(v), of = null, bu = '', what = '', href = '' } = {}) {
  const big = per[bu || 'all'];
  const max = Math.max(1, ...UNITS.map((u) => (of ? 1 : per[u.slug] ?? 0)));
  const rows = UNITS.map((u) => {
    const v = per[u.slug] ?? 0, w = of ? (of[u.slug] ? v / of[u.slug] : 0) : v / max;
    return `<span class="v2-cmp__k${u.slug === bu ? ' is-on' : ''}">${UNIT_CODE[u.slug]}</span><i class="v2-cmp__bar v2-cmp__bar--${u.slug}" style="width:${Math.round(Math.max(0.02, w) * 100)}%"></i><span class="v2-cmp__v">${of ? `${v}/${of[u.slug] ?? 0}` : v}</span>`;
  }).join('');
  const tag = href ? 'a' : 'div';
  return `<${tag} class="v2-kpi${tone ? ` v2-kpi--${tone}` : ''}"${href ? ` href="${esc(href)}"` : ''}><h3>${esc(labelText)}</h3>${what ? `<p class="v2-kpi__what">${esc(what)}</p>` : ''}<p class="v2-kpi__v">${fmt(big)}${of ? `<small> of ${of[bu || 'all']}</small>` : ''}</p><div class="v2-cmp">${rows}</div>${href ? '<span class="v2-kpi__go">See the list</span>' : ''}</${tag}>`;
}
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

/** The full lists behind the key figures. */
export function movesHref({ bu = '', impact = '', kind = '', role = '' } = {}) {
  const q = new URLSearchParams(Object.entries({ bu, impact, kind, role }).filter(([, v]) => v));
  const s = q.toString();
  return `/moves${s ? `?${s}` : ''}`;
}
export const marginsHref = (bu = '') => `/margins${bu ? `?bu=${bu}` : ''}`;
const per = (fn) => Object.fromEntries([['all', fn('')], ...UNITS.map((u) => [u.slug, fn(u.slug)])]);

/** One alert as a list row. */
export function alertRow(a, { compact = false } = {}) {
  return `<li class="v2-al v2-al--${a.kind}"><span class="v2-lv v2-lv--${a.kind}">${esc(KINDS[a.kind])}</span><div class="v2-al__b"><a href="${esc(a.href)}"><b>${esc(a.company?.name ?? a.trend?.name ?? '')}</b></a><p class="v2-al__t">${esc(a.title)}</p>${!compact && a.text ? `<p class="v2-al__x">${esc(a.text)}</p>` : ''}<p class="v2-al__m">${unitTags(a.units)}<span>${esc(a.why)}${a.date ? `, ${esc(day(a.date))}` : ''}</span>${a.level === 'high' ? '<span class="v2-hi">High</span>' : ''}</p></div></li>`;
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

export function overviewBody(ws, bu = '', now = Date.now()) {
  const trends = ws.trends.filter((t) => inUnit(t.units, bu));
  const moves = (u) => ws.moves.filter((m) => inUnit(m.units, u));
  const peersBy = per((u) => peerRows(ws, u));
  const kpis = [
    tile('Moves tracked', per((u) => moves(u).length), { bu, what: 'Customer and competitor moves on file', href: movesHref({ bu }) }),
    tile('Moves that threaten us', per((u) => moves(u).filter((m) => m.impact === 'threat').length), { tone: 'threat', bu, what: 'Moves marked a threat for us', href: movesHref({ bu, impact: 'threat' }) }),
    tile('Moves that open a door', per((u) => moves(u).filter((m) => m.impact === 'opportunity').length), { tone: 'opp', bu, what: 'Moves marked an opportunity for us', href: movesHref({ bu, impact: 'opportunity' }) }),
    tile('Capacity moves by competitors', per((u) => moves(u).filter((m) => m.kind === 'capacity' && m.role !== 'customer').length), { bu, what: 'Each new line or plant counts once', href: movesHref({ bu, kind: 'capacity', role: 'competitor' }) }),
    tile(`Peers whose margin fell${peersBy.all.period ? ` in ${peersBy.all.period}` : ''}`, Object.fromEntries(Object.entries(peersBy).map(([k, v]) => [k, v.fell])), { of: Object.fromEntries(Object.entries(peersBy).map(([k, v]) => [k, v.rows.length])), bu, what: 'Competitors with results for the quarter', href: marginsHref(bu) }),
  ].join('');

  // The radar and its trends in ring order.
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
  const main = `<section class="v2-p v2-ov__main" aria-labelledby="ed-k ed-h"><header class="v2-ph"><div><p class="v2-kick" id="ed-k">Industry strategic radar${bu ? `, ${UNIT_NAME[bu]}` : ''}: the signals and trends reshaping polyester fibres</p><h2 class="v2-at" id="ed-h">${esc(ed?.title ?? 'The first edition is being written')}</h2><p class="v2-sub">${trends.length} ${plural(trends.length, 'trend')} on the radar${bu ? ` for ${UNIT_NAME[bu]}` : ''}${ed ? `, edition of ${esc(fmtDay(ed.published_at))}` : ''}. Closer to the centre: decide sooner; larger dot: more evidence.</p></div>
<nav class="v2-seg" aria-label="Views of the radar"><a aria-current="true" href="${esc(v2Href('overview', bu))}">Radar</a><a href="${esc(v2Href('position', bu))}">Position</a>${ed ? `<a href="${weekUrl(esc(ed.week))}">Full edition</a>` : ''}</nav></header>
<div class="v2-radar">${trends.length ? `<div class="v2-radar__fig">${chart}</div>${ringBoard}` : '<p class="v2-faint">No trend is tagged for this unit yet.</p>'}</div>
<p class="v2-src">Source: Fibers Radar${ed ? ` edition ${esc(ed.week)}, published ${esc(fmtDay(ed.published_at))}` : ''}. Rings: ${['act', 'prepare', 'watch'].map((r) => esc(ringLabel(r))).join(', ')}.${ed ? ` <a href="${weekUrl(esc(ed.week))}">Read the edition</a>` : ''}</p></section>`;

  // What needs a decision.
  const all = alertsOf(ws, { bu, now });
  const top = all.filter((a) => a.level !== 'note').slice(0, 5);
  const th = all.filter((a) => a.kind === 'threat' && a.level !== 'note').length, op = all.filter((a) => a.kind === 'opportunity' && a.level !== 'note').length;
  const big = th > 9 || op > 9;
  const alTitle = th || op ? `${big ? th : word(th)} ${plural(th, 'threat')} and ${big ? op : word(op, false)} ${plural(op, 'opportunity', 'opportunities')} need a decision` : 'Nothing needs a decision right now';
  const alerts = `<section class="v2-p v2-ov__alerts" aria-labelledby="al-h"><header class="v2-ph"><div><h2 class="v2-at" id="al-h">${esc(alTitle)}</h2><p class="v2-sub">From key moves, results and the radar in the last four months, most pressing first.</p></div><a class="v2-btn" href="${esc(v2Href('alerts', bu))}">All alerts</a></header>
${top.length ? `<ul class="v2-als">${top.map((a) => alertRow(a, { compact: true })).join('')}</ul>` : '<p class="v2-faint">No alert in this unit.</p>'}</section>`;

  // Results due.
  const cal = calendar(ws, bu, now);
  const soon = cal.upcoming.filter((r) => r.days <= 21);
  const next = [...cal.due, ...cal.upcoming].slice(0, 6);
  const resTitle = cal.due.length && !soon.length ? `${word(cal.due.length)} ${plural(cal.due.length, 'company is', 'companies are')} due to report now` : soon.length ? `${word(soon.length)} ${plural(soon.length, 'company', 'companies')} should report in the next three weeks` : next.length ? `No results due before ${day(next[0].expected)}${cal.late.length ? `; ${word(cal.late.length, false)} ${plural(cal.late.length, 'company is', 'companies are')} late` : ''}` : 'No results expected yet';
  const results = `<section class="v2-p" aria-labelledby="rs-h"><h2 class="v2-at" id="rs-h">${esc(resTitle)}</h2><p class="v2-sub">Expected from last year's date, or the usual gap after the last release, until the company confirms.</p>
${next.length ? `<ul class="v2-next">${next.map((r) => `<li><span class="v2-next__d">${esc(day(r.expected))}</span><a href="/companies/${esc(r.c.slug)}">${esc(r.c.name)}</a><span class="v2-next__p">${esc(r.period)}</span><span class="v2-rl__u">${unitTags(r.c.units)}</span></li>`).join('')}</ul>` : ''}
${cal.late.length ? `<p class="v2-late"><b>Late:</b> ${cal.late.slice(0, 6).map((r) => `<a href="/companies/${esc(r.c.slug)}">${esc(r.c.name)}</a>`).join(', ')}${cal.late.length > 6 ? ` and ${cal.late.length - 6} more` : ''}</p>` : ''}
<p class="v2-src"><a href="${esc(v2Href('results', bu))}">Open the results calendar</a></p></section>`;

  // Peers' margins.
  const pr = peersBy[bu || 'all'];
  const prTitle = !pr.rows.length ? 'No peer margins to compare yet' : pr.fell === pr.rows.length ? `Every tracked peer lost margin in ${pr.period}` : `${word(pr.fell)} of ${pr.rows.length} peers lost margin in ${pr.period}`;
  const peers = `<section class="v2-p" aria-labelledby="pm-h"><header class="v2-ph"><div><h2 class="v2-at" id="pm-h">${esc(prTitle)}</h2><p class="v2-sub">Each competitor's own margin, latest period against the one before${pr.rows.length > 6 ? `; the six most relevant shown` : ''}.</p></div>${pr.rows.length ? `<a class="v2-btn" href="${esc(marginsHref(bu))}">All ${pr.rows.length} peers</a>` : ''}</header>
${pr.rows.length ? `<table class="v2-t"><thead><tr><th scope="col">Peer</th><th scope="col" class="n">${esc(pr.period)}</th><th scope="col" class="n">Change, pts</th><th scope="col"><span class="sr">Trend</span></th></tr></thead><tbody>${pr.rows.slice(0, 6).map((c) => `<tr><td><a href="/companies/${esc(c.slug)}">${esc(c.name)}</a> <span class="v2-faint">${esc(c.g.mg.name.replace(/ margin$/i, ''))}</span></td><td class="n">${pct(c.step.to)}</td><td class="n ${c.step.chg < 0 ? 'v2-dn' : c.step.chg > 0 ? 'v2-up' : ''}">${pts(c.step.chg)}</td><td>${sparkSvg(c.g.mg.spark, 'line')}</td></tr>`).join('')}</tbody></table>` : ''}
<p class="v2-src">Source: company releases as read on the company pages. <a href="${esc(v2Href('quarter', bu))}">Quarter read-through</a></p></section>`;

  // Where the weight is.
  const strongest = [...trends].sort((a, b) => Number(b.weight?.strength ?? 0) - Number(a.weight?.strength ?? 0))[0];
  const rising = trends.filter((t) => t.weight?.momentum === 'rising').length;
  const wTitle = strongest ? `${strongest.name} carries the most evidence${rising ? `; ${word(rising, false)} ${plural(rising, 'trend is', 'trends are')} rising` : ''}` : 'No evidence weighed yet';
  const weight = `<section class="v2-p" aria-labelledby="wt-h"><h2 class="v2-at" id="wt-h">${esc(wTitle)}</h2><p class="v2-sub">Evidence behind each trend over recent weeks, strongest first, and which way it is heading.</p>${weightBars(trends, n.numbers)}</section>`;

  return `<h1 class="sr">Overview</h1><div class="v2-ov"><section class="v2-kpis" aria-label="Key figures">${kpis}</section><div class="v2-ov__top">${main}${alerts}</div><div class="v2-ov__row">${results}${peers}${weight}</div></div>`;
}
export { momentumTag };
