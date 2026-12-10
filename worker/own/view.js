// Our own key data on the pages: the full panel (Our numbers), the band (overview, monthly edition, markets), the
// quarter panel against peers, the estimate behind the outlook, the block on a company page, the rows of the
// side-by-side comparison and our own alerts. Each panel is built like a strategy slide: a title that states the
// conclusion, the evidence, a source line. Styles: the "own-" rules at the end of public/radar.css.
import { esc } from '../admin-kit/radar-public.js';
import { sparkSvg } from '../companies/results.js';
import { UNIT_CODE } from '../v2/shell.js';
import { GOOD, againstPeers, bridge, fmt, fmtChg, fmtPct, headline, ownAlerts, pName, reads } from './model.js';

const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const tag = (v) => `<span class="own-tag own-tag--${esc(v.unit)}">${UNIT_CODE[v.unit] ?? 'ALL'}</span>`;
const tone = (k, d) => { const g = (GOOD[k] ?? 0) * Math.sign(d ?? 0); return g > 0 ? ' own-up' : g < 0 ? ' own-dn' : ''; };
export const numbersHref = (unit) => `/companies?tab=numbers${unit && unit !== 'fibers' ? `&bu=${unit}` : ''}`;
const src = (v, extra = '') => `<p class="own-src">Source: ${esc(v.name)} internal key data${v.set.uploaded_at ? `, loaded ${esc(day(v.set.uploaded_at))}` : ''}. EXW basis; E marks our own estimate. Internal: please do not forward outside the company.${extra}</p>`;
/** The rationale behind a sentence, closed until asked for: the rule, the figures it rests on and the sum. */
function whyBlock(w) {
  if (!w) return '';
  const t = w.rows?.length ? `<table class="own-why__t"><thead><tr><th scope="col"></th>${w.heads.map((h) => `<th scope="col" class="n">${esc(h)}</th>`).join('')}</tr></thead><tbody>${w.rows.map((r) => `<tr><th scope="row">${esc(r[0])}</th>${r.slice(1).map((c) => `<td class="n">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '';
  const c = w.calc?.length ? `<p class="own-why__h">${esc(w.calcTitle ?? 'The sum')}</p><ul class="own-why__c">${w.calc.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  return `<details class="own-why"><summary>Why we say this</summary><div class="own-why__b"><p>${esc(w.note)}</p>${t}${w.rowsNote ? `<p class="own-faint">${esc(w.rowsNote)}</p>` : ''}${c}</div></details>`;
}
const readList = (list) => (list.length ? `<ul class="own-reads">${list.map((r) => `<li class="own-read own-read--${r.tone}"><b>${esc(r.lead)}.</b> ${esc(r.text)}${whyBlock(r.why)}</li>`).join('')}</ul>` : '');

/** One key figure: the latest actual, its change on the step before, and the steps as small bars. */
function tile(v, k) {
  const { qA, qPrev } = v, m = v.meta(k);
  const now = v.val(k, qA?.id);
  if (now === null) return '';
  const d = qPrev ? v.chg(k, qPrev, qA) : null;
  const p = qPrev && m.kind !== 'pct' ? v.pct(k, qPrev, qA) : null;
  const chg = d === null ? '' : `<span class="own-tile__c${tone(k, d)}">${esc(m.kind === 'pct' || p === null ? fmtChg(d, m.kind) : fmtPct(p))} <small>on ${esc(qPrev.id)}</small></span>`;
  return `<div class="own-tile"><h3>${esc(m.label.replace(/ \(.*\)$/, ''))}</h3><p class="own-tile__v">${esc(fmt(now, m.kind))}</p>${chg}${sparkSvg(v.steps.map((s) => v.val(k, s.id)), 'bars', 'own-sp')}</div>`;
}

/** The EBITDA bridge between two periods as bars: green adds, red takes away. */
function bridgeBlock(v, a, b, title) {
  const br = bridge(v, a, b);
  if (!br) return '';
  const max = Math.max(...br.steps.map((s) => Math.abs(s.v)), 0.1);
  const row = (s) => `<tr><th scope="row">${esc(s.label)}</th><td class="own-br__bar"><i class="${s.v < 0 ? 'neg' : 'pos'}" style="width:${Math.max(2, Math.round(Math.abs(s.v) / max * 100))}%"></i></td><td class="n${s.v < 0 ? ' own-dn' : s.v > 0 ? ' own-up' : ''}">${esc(fmtChg(s.v, 'usd'))}</td></tr>`;
  const end = (p, val) => `<tr class="own-br__end"><th scope="row">EBITDA, ${esc(pName(p))}</th><td></td><td class="n">${esc(fmt(val, 'usd'))}</td></tr>`;
  return `<figure class="own-br"><figcaption>${esc(title)}</figcaption><table>${end(a, br.from)}${br.steps.map(row).join('')}${end(b, br.to)}</table></figure>`;
}

/** Every metric of the sheet by period, with what the analysis works out, and the change of the year estimate. */
function fullTable(v) {
  const ps = v.periods, { yA, yE } = v;
  const derived = ['sales_value', 'ebitda_margin', 'core_ebitda', 'stock_days', 'fixed_t'].filter((k) => !v.has(k) && ps.some((p) => v.val(k, p.id) !== null));
  const row = (k, worked) => {
    const m = v.meta(k);
    const d = yA && yE ? v.chg(k, yA, yE) : null;
    return `<tr${m.sub ? ' class="own-sub"' : ''}><th scope="row">${esc(m.label)}${worked ? ' <span class="own-faint">worked out</span>' : ''}</th><td class="own-faint">${esc(m.munit)}</td>${ps.map((p) => `<td class="n${p.basis !== 'A' ? ' own-est' : ''}">${esc(fmt(v.val(k, p.id), m.kind).replace(/^US\$|m$|\/t$| kt$|^\$| days$/g, '').replace(/^−\$|^−US\$/, '−'))}</td>`).join('')}${yA && yE ? `<td class="n${tone(k, d)}">${esc(d === null ? '' : fmtChg(d, m.kind).replace(/US\$|m$|\/t$| kt$|\$| days$/g, ''))}</td>` : ''}</tr>`;
  };
  return `<div class="own-scroll" tabindex="0" role="region" aria-label="${esc(v.name)} key data by period"><table class="own-t"><thead><tr><th scope="col">Metric</th><th scope="col">Unit</th>${ps.map((p) => `<th scope="col" class="n${p.basis !== 'A' ? ' own-est' : ''}">${esc(pName(p))}</th>`).join('')}${yA && yE ? `<th scope="col" class="n">${esc(pName(yE))} vs ${esc(yA.id)}</th>` : ''}</tr></thead><tbody>${v.set.metrics.map((m) => row(m.key, false)).join('')}${derived.map((k) => row(k, true)).join('')}</tbody></table></div>`;
}

/** The whole view of one unit, for Our numbers. */
export function fullPanel(v, ctx = {}) {
  const rd = reads(v, ctx);
  const tiles = ['sales_volume', 'price', 'delta_pl', 'coma_t', 'ebitda', 'ebitda_t'].map((k) => tile(v, k)).join('');
  const by = (w) => rd.filter((r) => r.where === w);
  const bridges = `${bridgeBlock(v, v.qPrev, v.qA, `Why EBITDA moved, ${v.qPrev?.id ?? ''} to ${v.qA?.id ?? ''}, US$m`)}${bridgeBlock(v, v.yA, v.yE, `Why the ${pName(v.yE, true)} differs from ${v.yA?.id ?? ''}, US$m`)}`;
  const group = (title, list) => (list.length ? `<section class="own-g"><h3>${esc(title)}</h3>${readList(list)}</section>` : '');
  return `<section class="own own-full" aria-labelledby="own-${v.unit}-h"><p class="own-kick">${tag(v)}Our own key data, ${esc(v.total ? 'Fibers, all units' : v.name)}</p><h2 class="own-at" id="own-${v.unit}-h">${esc(headline(v))}</h2>
${tiles ? `<div class="own-tiles">${tiles}</div>` : ''}
${bridges ? `<div class="own-two">${bridges}</div>` : ''}
<div class="own-cols">${group(`The quarter, ${v.qA?.id ?? ''}`, by('quarter'))}${group('The estimate', [...by('next'), ...by('year')])}${group('What to test', by('check'))}</div>
<details class="own-all" open><summary>All figures by period</summary>${fullTable(v)}</details>
${src(v, ' Sales value, EBITDA margin, stock cover and fixed cost per tonne are worked out from the sheet.')}</section>`;
}

/** The units side by side for the latest quarter: one column per unit, the change on the quarter before under each figure. */
export function unitsTable(views) {
  const units = views.filter((v) => v.qA);
  if (units.length < 2) return '';
  const q = units[0].qA, prev = units[0].qPrev;
  const keys = ['sales_volume', 'price', 'delta_pl', 'coma_t', 'fixed_cost', 'ebitda', 'ebitda_t', 'ebitda_margin'].filter((k) => units.some((v) => v.val(k, v.qA.id) !== null));
  const cell = (v, k) => { const m = v.meta(k), now = v.val(k, v.qA.id); if (now === null) return '<td class="n"></td>'; const d = v.qPrev ? v.chg(k, v.qPrev, v.qA) : null; return `<td class="n${v.total ? ' own-tot' : ''}"><b>${esc(fmt(now, m.kind))}</b>${d === null ? '' : `<span class="own-d${tone(k, d)}">${esc(fmtChg(d, m.kind))}</span>`}</td>`; };
  const best = [...units].filter((v) => !v.total && v.val('ebitda_t', v.qA.id) !== null).sort((a, b) => b.val('ebitda_t', b.qA.id) - a.val('ebitda_t', a.qA.id));
  const title = best.length > 1 ? `${best[0].name} earned the most per tonne in ${q.id}, ${best.at(-1).name} the least` : `The units side by side, ${q.id}`;
  return `<section class="own own-units" aria-labelledby="own-units-h"><p class="own-kick">Our own key data, unit by unit</p><h2 class="own-at" id="own-units-h">${esc(title)}</h2>
<div class="own-scroll"><table class="own-t"><thead><tr><th scope="col">${esc(q.id)}${prev ? `, change on ${esc(prev.id)}` : ''}</th>${units.map((v) => `<th scope="col" class="n">${v.total ? 'Fibers total' : `<a href="${numbersHref(v.unit)}">${esc(v.name)}</a>`}</th>`).join('')}</tr></thead><tbody>${keys.map((k) => `<tr><th scope="row">${esc(units[0].meta(k).label.replace(/ \(.*\)$/, '').replace(/^Reported /, ''))}</th>${units.map((v) => cell(v, k)).join('')}</tr>`).join('')}</tbody></table></div>
${src(units[0]).replace(/Source: \w+ internal key data/, 'Source: internal key data by unit')}</section>`;
}

/** A slim band for pages about something else: the headline, four figures and the way to the full view. */
export function band(v, { lead = 'Our numbers' } = {}) {
  const { qA, qPrev } = v;
  if (!qA) return '';
  const fig = (k) => { const m = v.meta(k), now = v.val(k, qA.id); if (now === null) return ''; const d = qPrev ? v.chg(k, qPrev, qA) : null; return `<div><dt>${esc(m.label.replace(/ \(.*\)$/, '').replace(/^Reported /, ''))}</dt><dd>${esc(fmt(now, m.kind))}${d === null ? '' : ` <span class="${tone(k, d).trim()}">${esc(fmtChg(d, m.kind))}</span>`}</dd></div>`; };
  return `<section class="own own-band" aria-label="${esc(lead)}, ${esc(v.name)}"><div class="own-band__t"><p class="own-kick">${tag(v)}${esc(lead)}, ${esc(v.name)}, ${esc(qA.id)}${qPrev ? ` against ${esc(qPrev.id)}` : ''}</p><p class="own-band__h">${esc(headline(v))}</p></div><dl class="own-band__f">${['sales_volume', 'price', 'delta_pl', 'ebitda_t'].map(fig).join('')}</dl><a class="own-go" href="${numbersHref(v.unit)}">Open our numbers</a></section>`;
}

/** The quarter view: our margin step beside the peers', then the reading of our quarter. */
export function quarterPanel(v, ctx = {}, { max = 6 } = {}) {
  const pe = againstPeers(v, ctx.peers);
  const rd = reads(v, ctx).filter((r) => r.where === 'quarter');
  if (!pe && !rd.length) return '';
  const pts = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}`;
  const who = v.total ? 'We' : v.name;
  const title = pe ? (pe.ours < pe.median - 0.5 ? `${who} lost more margin than the typical ${v.siteName} peer in ${v.qA.id}` : pe.ours > pe.median + 0.5 ? `${who} held margin better than the typical ${v.siteName} peer in ${v.qA.id}` : `${who === 'We' ? 'Our' : `${who}'s`} margin moved in line with ${v.siteName} peers in ${v.qA.id}`) : headline(v);
  const rows = pe ? `<div class="own-scroll"><table class="own-t own-t--peers"><thead><tr><th scope="col">Company</th><th scope="col">Margin read</th><th scope="col" class="n">Before</th><th scope="col" class="n">Latest</th><th scope="col" class="n">Change, pts</th></tr></thead><tbody>
<tr class="own-us"><th scope="row">Us, ${esc(v.name)}</th><td class="own-faint">EBITDA on sales value, ${esc(v.qA.id)}</td><td class="n">${pe.from.toFixed(1)}%</td><td class="n"><b>${pe.to.toFixed(1)}%</b></td><td class="n${pe.ours < 0 ? ' own-dn' : pe.ours > 0 ? ' own-up' : ''}">${pts(pe.ours)}</td></tr>
<tr class="own-med"><th scope="row">Median of ${pe.n} peers</th><td class="own-faint">Each peer's own margin, ${esc(pe.period)}</td><td></td><td></td><td class="n${pe.median < 0 ? ' own-dn' : pe.median > 0 ? ' own-up' : ''}">${pts(pe.median)}</td></tr>
${ctx.peers.rows.slice(0, max).map((c) => `<tr><th scope="row"><a href="/companies/${esc(c.slug)}">${esc(c.name)}</a></th><td class="own-faint">${esc(c.g.mg.name)}</td><td class="n">${c.step.from.toFixed(1)}%</td><td class="n">${c.step.to.toFixed(1)}%</td><td class="n${c.step.chg < 0 ? ' own-dn' : c.step.chg > 0 ? ' own-up' : ''}">${pts(c.step.chg)}</td></tr>`).join('')}</tbody></table></div>` : '';
  return `<section class="own own-q" aria-labelledby="own-q-${v.unit}"><p class="own-kick">${tag(v)}Our quarter against peers, ${esc(v.name)}</p><h2 class="own-at" id="own-q-${v.unit}">${esc(title)}</h2>
<div class="own-two own-two--wide">${rows}<div>${readList(rd)}</div></div>
${src(v, ` Margins differ by definition, so compare the change, not the level. <a href="${numbersHref(v.unit)}">Open our numbers</a>`)}</section>`;
}

/** The outlook view: what our own estimate assumes, next to the outlook it sits in. */
export function outlookPanel(v, ctx = {}) {
  const { qA, qNext, yA, yE } = v;
  if (!qNext && !yE) return '';
  const rd = reads(v, ctx).filter((r) => r.where !== 'quarter');
  const keys = ['sales_volume', 'price', 'rm_cost', 'delta_pl', 'variable_cost', 'fixed_cost', 'ebitda', 'ebitda_t'].filter((k) => v.val(k, (qNext ?? yE).id) !== null);
  const cell = (k, a, b) => { const m = v.meta(k), d = a && b ? v.chg(k, a, b) : null; return a && b ? `<td class="n">${esc(fmt(v.val(k, a.id), m.kind))}</td><td class="n own-est">${esc(fmt(v.val(k, b.id), m.kind))}</td><td class="n${tone(k, d)}">${esc(d === null ? '' : fmtChg(d, m.kind))}</td>` : ''; };
  const check = rd.find((r) => r.where === 'check');
  const title = check ? { 'Price assumption': `Our ${qNext?.id ?? ''} estimate counts on a higher selling price while the outlook reads prices as falling`, 'Volume assumption': `Our ${qNext?.id ?? ''} estimate counts on more volume than the outlook supports` }[check.lead] ?? (rd.find((r) => r.where === 'year') ?? rd[0])?.text.split('. ')[0] : (rd.find((r) => r.where === 'year') ?? rd[0])?.text.split('. ')[0];
  return `<section class="own own-o" aria-labelledby="own-o-${v.unit}"><p class="own-kick">${tag(v)}Our own estimate behind this outlook, ${esc(v.name)}</p><h2 class="own-at" id="own-o-${v.unit}">${esc(String(title ?? `${v.name}: our estimate`).replace(/\.$/, ''))}</h2>
<div class="own-two own-two--wide"><div class="own-scroll"><table class="own-t"><thead><tr><th scope="col">Metric</th>${qA && qNext ? `<th scope="col" class="n">${esc(qA.id)}</th><th scope="col" class="n own-est">${esc(pName(qNext))}</th><th scope="col" class="n">Change</th>` : ''}${yA && yE ? `<th scope="col" class="n">${esc(yA.id)}</th><th scope="col" class="n own-est">${esc(pName(yE))}</th><th scope="col" class="n">Change</th>` : ''}</tr></thead><tbody>${keys.map((k) => `<tr><th scope="row">${esc(v.meta(k).label.replace(/ \(.*\)$/, ''))}</th>${cell(k, qA && qNext ? qA : null, qNext)}${cell(k, yA && yE ? yA : null, yE)}</tr>`).join('')}</tbody></table></div>
<div>${readList(rd)}</div></div>${src(v, ` <a href="${numbersHref(v.unit)}">Open our numbers</a>`)}</section>`;
}

/** On a company page: the company's latest quarter beside ours, for the unit it shares with us. */
export function companyBlock(v, c) {
  const { qA, qPrev } = v;
  if (!qA || !c?.latest) return '';
  const rows = [];
  const ourM = v.val('ebitda_margin', qA.id), ourD = qPrev ? v.chg('ebitda_margin', qPrev, qA) : null;
  const pts = (x) => (x === null || x === undefined ? '' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)} pts`);
  if (c.g?.mg && ourM !== null) rows.push(['Margin, latest period', `${Number(c.g.mg.v).toFixed(1)}% <span class="own-faint">${esc(c.g.mg.name)}, ${esc(c.latest.period)}</span>`, `${ourM.toFixed(1)}% <span class="own-faint">EBITDA on sales value, ${esc(qA.id)}</span>`]);
  if (c.step && ourD !== null) rows.push(['Margin change on the period before', `<span class="${c.step.chg < 0 ? 'own-dn' : 'own-up'}">${pts(c.step.chg)}</span>`, `<span class="${ourD < 0 ? 'own-dn' : 'own-up'}">${pts(Math.round(ourD * 10) / 10)}</span>`]);
  const sv = qPrev ? v.pct('sales_value', qPrev, qA) : null, vol = qPrev ? v.pct('sales_volume', qPrev, qA) : null;
  if (c.g?.rev?.chg !== undefined && c.g?.rev?.chg !== null && sv !== null) rows.push(['Sales', `${fmtPct(c.g.rev.chg)} <span class="own-faint">revenue on ${esc(c.g.rev.vs ?? 'the year before')}</span>`, `${fmtPct(sv)} <span class="own-faint">sales value on ${esc(qPrev.id)}${vol !== null ? `, volume ${fmtPct(vol)}` : ''}</span>`]);
  if (!rows.length) return '';
  const customer = c.role === 'customer';
  let lead;
  if (!customer && c.step && ourD !== null) lead = ourD < c.step.chg - 0.5 ? `We lost more margin than ${c.name} in the latest quarter` : ourD > c.step.chg + 0.5 ? `We held margin better than ${c.name} in the latest quarter` : `Our margin moved in line with ${c.name}'s in the latest quarter`;
  else if (customer && c.g?.rev?.chg != null && vol !== null) lead = Math.sign(c.g.rev.chg) === Math.sign(vol) || Math.abs(vol) < 1 ? `${c.name}'s sales and our ${v.name} volumes moved the same way` : c.g.rev.chg > 0 ? `${c.name} grew while our ${v.name} volumes fell` : `${c.name} shrank while our ${v.name} volumes grew`;
  else lead = `${c.name} beside our ${v.name} numbers`;
  return `<section class="own own-co" aria-labelledby="own-co-h"><p class="own-kick">${tag(v)}Against our own numbers, ${esc(v.name)}</p><h2 class="own-at" id="own-co-h">${esc(lead)}</h2>
<div class="own-scroll"><table class="own-t"><thead><tr><th scope="col"></th><th scope="col">${esc(c.name)}</th><th scope="col">Us, ${esc(v.name)}</th></tr></thead><tbody>${rows.map((r) => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table></div>
${src(v, ` Their figures cover the whole company, ours one unit: read the direction, not the level. <a href="${numbersHref(v.unit)}">Open our numbers</a>`)}</section>`;
}

/** Rows for the side-by-side comparison: our internal figures in our column, each company's nearest figure in theirs. */
export function compareRows(views, cos, colspan) {
  const pts = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)} pts`;
  const row = (label, note, us, them) => `<tr><th scope="row">${esc(label)}${note ? `<span class="cmp-note">${esc(note)}</span>` : ''}</th><td class="cmp-us">${us}</td>${cos.map((c) => `<td>${them(c) || '<span class="rd-faint">n/a</span>'}</td>`).join('')}</tr>`;
  const fig = (val, sub) => `<strong class="cmp-fig">${esc(val)}</strong>${sub ? `<span class="cmp-sub">${esc(sub)}</span>` : ''}`;
  return views.filter((v) => v.qA).map((v) => {
    const { qA, qPrev } = v, f = (k) => fmt(v.val(k, qA.id), v.meta(k).kind);
    const d = qPrev ? v.chg('ebitda_margin', qPrev, qA) : null, sv = qPrev ? v.pct('sales_value', qPrev, qA) : null;
    const rows = [
      v.val('ebitda_margin', qA.id) !== null ? row('Margin, latest period', 'Ours: EBITDA on sales value. Theirs: the margin they report', fig(f('ebitda_margin'), qA.id), (c) => (c.g?.mg ? fig(`${Number(c.g.mg.v).toFixed(1)}%`, `${c.g.mg.name}, ${c.latest.period}`) : '')) : '',
      d !== null ? row('Margin change on the period before', '', `<span class="cmp-d cmp-d--${d < 0 ? 'up' : 'down'}">${pts(d)}</span>`, (c) => (c.step ? `<span class="cmp-d cmp-d--${c.step.chg < 0 ? 'down' : 'up'}">${pts(c.step.chg)}</span>` : '')) : '',
      sv !== null ? row('Sales change', 'Ours on the quarter before; theirs as reported', fig(fmtPct(sv), `sales value on ${qPrev.id}`), (c) => (c.g?.rev?.chg != null ? fig(fmtPct(c.g.rev.chg), `revenue on ${c.g.rev.vs ?? 'the year before'}`) : '')) : '',
      v.val('sales_volume', qA.id) !== null ? row('Volume and price', 'Internal', fig(f('sales_volume'), `sold in ${qA.id} at ${f('price')} EXW`), () => '<span class="rd-faint">Not published</span>') : '',
      v.val('ebitda', qA.id) !== null ? row('EBITDA', 'Internal', fig(f('ebitda'), `${qA.id}${v.val('ebitda_t', qA.id) !== null ? `, ${f('ebitda_t')} produced` : ''}`), () => '<span class="rd-faint">See their page</span>') : '',
    ].join('');
    return rows ? `<tr class="cmp-sec own-cmp"><th scope="rowgroup" colspan="${colspan}">Our own numbers, ${esc(v.name)} (internal key data, ${esc(qA.id)})</th></tr>${rows}` : '';
  }).join('');
}

const LV = { threat: 'Threat', opportunity: 'Opportunity', watch: 'Watch' };
/** Our own alerts, as a panel for the alerts page. */
export function alertsPanel(views, ctxOf) {
  const list = views.flatMap((v) => ownAlerts(v, ctxOf(v.unit)).map((a) => ({ ...a, v })));
  if (!list.length) return '';
  return `<section class="own own-al" aria-labelledby="own-al-h"><p class="own-kick">From our own numbers</p><h2 class="own-at" id="own-al-h">${list.length === 1 ? 'One signal' : `${list.length} signals`} in our own figures</h2><ul class="own-als">${list.map((a) => `<li><span class="own-lv own-lv--${a.kind}">${LV[a.kind]}</span><div><a href="${numbersHref(a.unit)}"><b>${esc(a.title)}</b></a><p>${tag(a.v)}${esc(a.text)}</p></div></li>`).join('')}</ul><p class="own-src">Raised by fixed rules: EBITDA per tonne moving 25% or more on the quarter before, sales volume down 5% or more, stock cover up a week or more, margin falling at least a point more than the peer median, a year estimate 20% or more below last year.</p></section>`;
}
