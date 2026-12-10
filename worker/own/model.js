// What a unit's key data says: the periods to compare (latest actual quarter, the one before, the next estimate, the
// last actual year, the year estimate), figures worked out from the sheet (sales value, EBITDA margin, stock cover,
// fixed cost per tonne), the EBITDA bridge between two periods and the reading in plain sentences. Everything here is
// arithmetic on the uploaded figures and comparison with facts already on the site: no model writes it.
import { UNIT_NAME } from '../v2/shell.js';

// What we call each set of our own figures. The two former Nonwovens units (NWF and NW) are one, reported as Hygiene.
export const OWN_NAME = { automotive: 'Mobility', lifestyle: 'Lifestyle', nonwovens: 'Hygiene', fibers: 'Fibers' };
const r1 = (v) => Math.round(v * 10) / 10;
const sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '');
const int = (v) => Math.round(Math.abs(v)).toLocaleString('en-GB');

/** How a metric is written, from its unit of measure. */
export function kindOf(munit = '') {
  const s = String(munit).toLowerCase();
  if (/\/ ?t/.test(s)) return 'pt';
  if (/kt|tonnes|tons/.test(s)) return 'kt';
  if (/\$ ?m|usd ?m|m ?usd|\$m|million/.test(s)) return 'usd';
  if (/%/.test(s)) return 'pct';
  if (/day/.test(s)) return 'days';
  return 'n';
}
/** A value in words: "42.3 kt", "$5,141/t", "US$4.3m", "1.9%", "59 days". */
export function fmt(v, kind) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  const neg = v < 0 ? '−' : '';
  if (kind === 'pt') return `${neg}$${int(v)}/t`;
  if (kind === 'kt') return `${neg}${Math.abs(v).toFixed(1)} kt`;
  if (kind === 'usd') return `${neg}US$${Math.abs(v).toFixed(1)}m`;
  if (kind === 'pct') return `${neg}${Math.abs(v).toFixed(1)}%`;
  if (kind === 'days') return `${neg}${int(v)} days`;
  return `${neg}${Math.abs(v) >= 100 ? int(v) : Math.abs(v).toFixed(1)}`;
}
/** A change in words: "+$235/t", "−8.6 kt", "−US$12.7m", "−4.2 pts". */
export function fmtChg(v, kind) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  if (kind === 'pct') return `${sign(v)}${Math.abs(v).toFixed(1)} pts`;
  return `${sign(v)}${fmt(Math.abs(v), kind)}`;
}
export const pctChg = (a, b) => (a === null || b === null || !a ? null : r1((b / a - 1) * 100));
export const fmtPct = (v) => (v === null ? '' : `${sign(v)}${Math.abs(v).toFixed(1)}%`);

// The figures the analysis works out, and for every known metric whether a rise is good (1), bad (-1) or neither (0).
const DERIVED = {
  sales_value: { label: 'Sales value (volume × EXW price)', munit: 'US$M', kind: 'usd' },
  ebitda_margin: { label: 'EBITDA margin on sales value', munit: '%', kind: 'pct' },
  core_ebitda: { label: 'EBITDA before inventory gain or loss', munit: 'US$M', kind: 'usd' },
  stock_days: { label: 'Stock cover', munit: 'days of sales', kind: 'days' },
  fixed_t: { label: 'Fixed cost per tonne produced', munit: '$/t', kind: 'pt' },
};
export const GOOD = { production: 1, sales_volume: 1, price: 1, rm_cost: -1, purchase_melt: -1, delta_pl: 1, replacement_delta: 1, variable_cost: -1, coma_t: 1, coma: 1, fixed_cost: -1, fixed_t: -1, other_income: 1, ebitda: 1, ebitda_t: 1, inv_gain: 1, sales_value: 1, ebitda_margin: 1, core_ebitda: 1, stock: 0, stock_days: 0, stock_value: 0 };
const DAYS = { quarter: 91, half: 182, year: 365, month: 30 };

/** A set with its comparisons ready. */
export function viewOf(set) {
  const by = new Map(set.metrics.map((m) => [m.key, m]));
  const periods = set.periods;
  const pid = new Map(periods.map((p) => [p.id, p]));
  const raw = (k, p) => { const v = by.get(k)?.values?.[p]; return v === undefined ? null : v; };
  const val = (k, p) => {
    if (!p) return null;
    const have = raw(k, p);
    if (have !== null) return have;
    const a = (x) => raw(x, p);
    if (k === 'sales_value') return a('sales_volume') !== null && a('price') !== null ? a('sales_volume') * a('price') / 1000 : null;
    if (k === 'ebitda_margin') { const s = val('sales_value', p); return s && a('ebitda') !== null ? a('ebitda') / s * 100 : null; }
    if (k === 'core_ebitda') return a('ebitda') !== null && a('inv_gain') !== null ? a('ebitda') - a('inv_gain') : null;
    if (k === 'stock_days') return a('stock') !== null && a('sales_volume') ? a('stock') / a('sales_volume') * (DAYS[pid.get(p)?.kind] ?? 91) : null;
    if (k === 'fixed_t') return a('fixed_cost') !== null && a('production') ? a('fixed_cost') / a('production') * 1000 : null;
    if (k === 'ebitda_t') return a('ebitda') !== null && a('production') ? a('ebitda') / a('production') * 1000 : null;
    if (k === 'delta_pl') return a('price') !== null && a('rm_cost') !== null ? a('price') - a('rm_cost') : null;
    return null;
  };
  const meta = (k) => { const m = by.get(k); return m ? { key: k, label: m.label, munit: m.munit, kind: kindOf(m.munit), sub: m.sub } : DERIVED[k] ? { key: k, ...DERIVED[k] } : { key: k, label: k, munit: '', kind: k.endsWith('_t') || k === 'delta_pl' ? 'pt' : 'n' }; };
  // The steps the business is read in: quarters when the sheet has them, else halves, else months.
  const steps = ['quarter', 'half', 'month'].map((k) => periods.filter((p) => p.kind === k)).find((l) => l.length >= 2) ?? periods.filter((p) => p.kind !== 'year');
  const actual = steps.filter((p) => p.basis === 'A');
  const qA = actual.at(-1) ?? null;
  const qPrev = actual.at(-2) ?? null;
  const qNext = qA ? steps.find((p) => p.ord > qA.ord && p.basis !== 'A') ?? null : steps[0] ?? null;
  const years = periods.filter((p) => p.kind === 'year');
  const yA = years.filter((p) => p.basis === 'A').at(-1) ?? null;
  const yE = years.find((p) => p.basis !== 'A' && (!yA || p.ord > yA.ord)) ?? null;
  const chg = (k, a, b) => { const x = val(k, a?.id), y = val(k, b?.id); return x === null || y === null ? null : y - x; };
  const pct = (k, a, b) => pctChg(val(k, a?.id), val(k, b?.id));
  return { set, unit: set.unit, name: OWN_NAME[set.unit] ?? set.unit, siteName: UNIT_NAME[set.unit] ?? 'Fibers', total: set.unit === 'fibers', periods, steps, years, qA, qPrev, qNext, yA, yE, val, raw, meta, chg, pct, has: (k) => by.has(k) };
}
/** "Q3 2026", with "estimate" or "budget" when it is not an actual. */
export const pName = (p, long = false) => (p ? `${p.id}${p.basis === 'E' ? (long ? ' estimate' : 'E') : p.basis === 'B' ? (long ? ' budget' : 'B') : ''}` : '');

/**
 * Why EBITDA moved between two periods, in US$m: volume (tonnes produced at the first period's contribution per tonne),
 * price less raw material (the delta), variable cost, other items inside contribution, fixed cost and other income.
 * Null when the sheet does not hold what the bridge needs.
 */
export function bridge(v, a, b) {
  if (!a || !b) return null;
  const g = (k, p) => v.val(k, p.id);
  const need = ['ebitda', 'production', 'coma_t', 'fixed_cost'];
  if (need.some((k) => g(k, a) === null || g(k, b) === null)) return null;
  const from = g('ebitda', a), to = g('ebitda', b);
  const steps = [{ key: 'volume', label: 'Volume', v: (g('production', b) - g('production', a)) * g('coma_t', a) / 1000 }];
  const unit = (g('coma_t', b) - g('coma_t', a)) * g('production', b) / 1000;
  let split = 0;
  if (g('delta_pl', a) !== null && g('delta_pl', b) !== null) { const x = (g('delta_pl', b) - g('delta_pl', a)) * g('production', b) / 1000; steps.push({ key: 'delta', label: 'Price less raw material', v: x }); split += x; }
  if (g('variable_cost', a) !== null && g('variable_cost', b) !== null) { const x = -(g('variable_cost', b) - g('variable_cost', a)) * g('production', b) / 1000; steps.push({ key: 'vc', label: 'Variable cost', v: x }); split += x; }
  if (!split) steps.push({ key: 'margin', label: 'Contribution per tonne', v: unit });
  steps.push({ key: 'fixed', label: 'Fixed cost', v: -(g('fixed_cost', b) - g('fixed_cost', a)) });
  if (g('other_income', a) !== null && g('other_income', b) !== null) steps.push({ key: 'other', label: 'Other and trading income', v: g('other_income', b) - g('other_income', a) });
  const rest = to - from - steps.reduce((s, x) => s + x.v, 0);
  if (Math.abs(rest) >= 0.25) steps.push({ key: 'rest', label: 'Stock change and other items', v: rest });
  return { a, b, from, to, steps: steps.map((s) => ({ ...s, v: r1(s.v) })) };
}

/** Our margin step set beside the peers' (worker/v2/overview.js peerRows): the median peer change and how many fell. */
export function againstPeers(v, peers) {
  const rows = peers?.rows ?? [];
  if (!rows.length || !v.qA || !v.qPrev) return null;
  const ours = v.chg('ebitda_margin', v.qPrev, v.qA);
  if (ours === null) return null;
  const s = rows.map((c) => c.step.chg).sort((x, y) => x - y);
  const median = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return { ours: r1(ours), from: r1(v.val('ebitda_margin', v.qPrev.id)), to: r1(v.val('ebitda_margin', v.qA.id)), median: r1(median), fell: rows.filter((c) => c.step.chg < 0).length, n: rows.length, period: peers.period, same: peers.period === v.qA.id, worse: rows.filter((c) => c.step.chg < ours).length };
}

/** The direction the unit's outlook gives a driver ("Demand", "Supply", "Prices and margins"), from its text. */
export function outlookDir(text, driver) {
  const m = new RegExp(`^${driver}[^\\[\\n]{0,20}\\[(up|flat|down|mixed)(?::\\s*([^\\]]{1,120}))?\\]`, 'im').exec(String(text ?? ''));
  return m ? { dir: m[1], short: m[2] ?? '' } : null;
}

const fall = (v) => (v < 0 ? 'fell' : 'rose');

/** The bridge between two periods, step by step, with the sum each step is. For the "Why we say this" notes. */
function bridgeLines(v, a, b) {
  const br = bridge(v, a, b);
  if (!br) return [];
  const g = (k, p) => v.val(k, p.id), F = (k, p) => fmt(g(k, p), v.meta(k).kind);
  const how = {
    volume: () => `production ${fmtChg(g('production', b) - g('production', a), 'kt')} × ${F('coma_t', a)} contribution per tonne in ${a.id}`,
    delta: () => `price less raw material ${fmtChg(g('delta_pl', b) - g('delta_pl', a), 'pt')} × ${F('production', b)} produced in ${b.id}`,
    vc: () => `variable cost ${fmtChg(g('variable_cost', b) - g('variable_cost', a), 'pt')} × ${F('production', b)} produced in ${b.id}`,
    margin: () => `contribution ${fmtChg(g('coma_t', b) - g('coma_t', a), 'pt')} × ${F('production', b)} produced in ${b.id}`,
    fixed: () => `fixed cost ${F('fixed_cost', a)} to ${F('fixed_cost', b)}`,
    other: () => `other and trading income ${F('other_income', a)} to ${F('other_income', b)}`,
    rest: () => 'what the lines above do not explain: stock variation, inventory gain or loss, rounding',
  };
  return [`EBITDA ${a.id}: ${fmt(br.from, 'usd')}`, ...br.steps.map((x) => `${x.label}: ${fmtChg(x.v, 'usd')} (${how[x.key]?.() ?? ''})`), `EBITDA ${pName(b)}: ${fmt(br.to, 'usd')}`];
}
/**
 * The reading: short sentences, each with a lead, a tone (neg, pos, neu) and where it belongs (quarter, year, next,
 * check). `ctx` = { peers, outlook } from the rest of the site, both optional.
 */
export function reads(v, ctx = {}) {
  const out = [];
  const f = (k, p) => fmt(v.val(k, p?.id), v.meta(k).kind);
  const add = (where, lead, tone, text, why = null) => out.push({ where, lead, tone, text, why });
  const { qA, qPrev, qNext, yA, yE } = v;
  // The figures behind a sentence: one row per metric, the two periods and the change.
  const table = (a, b, keys) => ({ heads: [pName(a), pName(b), 'Change'], rows: keys.filter((k) => v.val(k, a.id) !== null && v.val(k, b.id) !== null).map((k) => { const m = v.meta(k), p = m.kind === 'pct' ? null : v.pct(k, a, b); return [m.label.replace(/ \(.*\)$/, ''), fmt(v.val(k, a.id), m.kind), fmt(v.val(k, b.id), m.kind), `${fmtChg(v.chg(k, a, b), m.kind)}${p === null ? '' : ` (${fmtPct(p)})`}`]; }) });
  const DRIVERS = ['sales_volume', 'production', 'price', 'rm_cost', 'delta_pl', 'variable_cost', 'coma_t', 'fixed_cost', 'other_income', 'ebitda'];
  const outlookSays = (d) => (d ? `This site's ${v.siteName} outlook reads it as "${d.dir}"${d.short ? `: ${d.short}` : ''}. The outlook is written from public sources (company results, market data), not from our figures.` : '');
  if (qA && qPrev && v.val('ebitda', qA.id) !== null && v.val('ebitda', qPrev.id) !== null) {
    const d = v.chg('ebitda', qPrev, qA);
    const b = bridge(v, qPrev, qA);
    const main = b ? [...b.steps].sort((x, y) => (d < 0 ? x.v - y.v : y.v - x.v))[0] : null;
    add('quarter', 'Earnings', d < 0 ? 'neg' : 'pos', `EBITDA ${fall(d)} to ${f('ebitda', qA)} in ${qA.id} from ${f('ebitda', qPrev)} in ${qPrev.id}${v.val('ebitda_t', qA.id) !== null ? `, or ${f('ebitda_t', qA)} of production against ${f('ebitda_t', qPrev)}` : ''}.${main && Math.sign(main.v) === Math.sign(d) ? ` The largest driver was ${main.label.toLowerCase()} (${fmtChg(main.v, 'usd')}).` : ''}`);
    const inv = v.val('inv_gain', qA.id);
    if (inv !== null && Math.abs(inv) >= 0.5) add('quarter', 'Quality of earnings', inv > 0 ? 'neu' : 'neu', `${qA.id} EBITDA includes an inventory ${inv > 0 ? 'gain' : 'loss'} of ${fmt(Math.abs(inv), 'usd')}; before it, EBITDA was ${f('core_ebitda', qA)}.`);
  }
  if (qA && qPrev && v.pct('sales_volume', qPrev, qA) !== null) {
    const sv = v.pct('sales_volume', qPrev, qA), pr = v.pct('production', qPrev, qA);
    add('quarter', 'Volume', sv < -1 ? 'neg' : sv > 1 ? 'pos' : 'neu', `Sales volume ${fall(sv)} ${Math.abs(sv).toFixed(1)}% on ${qPrev.id} to ${f('sales_volume', qA)}${pr !== null ? `; production ${fall(pr)} ${Math.abs(pr).toFixed(1)}% to ${f('production', qA)}` : ''}.`);
  }
  if (qA && qPrev && v.chg('price', qPrev, qA) !== null && v.chg('rm_cost', qPrev, qA) !== null) {
    const p = v.chg('price', qPrev, qA), r = v.chg('rm_cost', qPrev, qA), d = v.chg('delta_pl', qPrev, qA) ?? p - r;
    add('quarter', 'Price and raw material', d < -10 ? 'neg' : d > 10 ? 'pos' : 'neu', `EXW selling price moved ${fmtChg(p, 'pt')} to ${f('price', qA)} while raw material cost moved ${fmtChg(r, 'pt')}; the delta ${d < 0 ? 'narrowed' : 'widened'} by ${fmt(Math.abs(d), 'pt')} to ${f('delta_pl', qA)}.`);
  }
  if (qA && qPrev && v.chg('fixed_t', qPrev, qA) !== null) {
    const d = v.chg('fixed_t', qPrev, qA), vc = v.chg('variable_cost', qPrev, qA);
    add('quarter', 'Costs', d > 20 ? 'neg' : d < -20 ? 'pos' : 'neu', `Fixed cost was ${f('fixed_cost', qA)}, or ${f('fixed_t', qA)} produced (${fmtChg(d, 'pt')} on ${qPrev.id})${vc !== null ? `; variable cost ${f('variable_cost', qA)} (${fmtChg(vc, 'pt')})` : ''}.`);
  }
  if (qA && qPrev && v.val('stock_days', qA.id) !== null && v.val('stock_days', qPrev.id) !== null) {
    const d = v.chg('stock_days', qPrev, qA);
    add('quarter', 'Stock', 'neu', `Stock closed at ${f('stock', qA)}, about ${f('stock_days', qA)} of sales (${Math.round(d) === 0 ? 'unchanged' : `${sign(d)}${int(d)} days`} on ${qPrev.id})${v.val('stock_value', qA.id) !== null ? `, valued at ${f('stock_value', qA)}` : ''}.`);
  }
  const pe = againstPeers(v, ctx.peers);
  if (pe) add('quarter', 'Against peers', pe.ours < pe.median - 0.5 ? 'neg' : pe.ours > pe.median + 0.5 ? 'pos' : 'neu', `Our EBITDA margin on sales value moved ${fmtChg(pe.ours, 'pct')} to ${pe.to.toFixed(1)}% in ${qA.id}; the median of ${pe.n} ${v.siteName} peers moved ${fmtChg(pe.median, 'pct')}${pe.same ? '' : ` in ${pe.period}`} and ${pe.fell} of them lost margin. ${pe.ours < pe.median - 0.5 ? 'We lost more margin than the typical peer.' : pe.ours > pe.median + 0.5 ? 'We held margin better than the typical peer.' : 'We moved in line with them.'}`);
  if (qA && qNext && v.val('ebitda', qNext.id) !== null) {
    const d = v.chg('ebitda', qA, qNext), sv = v.pct('sales_volume', qA, qNext), p = v.chg('price', qA, qNext), r = v.chg('rm_cost', qA, qNext);
    add('next', 'Next quarter', d < 0 ? 'neg' : 'pos', `The ${pName(qNext, true)} has EBITDA at ${f('ebitda', qNext)} (${fmtChg(d, 'usd')} on ${qA.id})${sv !== null ? `, on sales volume ${fmtPct(sv)}` : ''}${p !== null ? `, selling price ${fmtChg(p, 'pt')}` : ''}${r !== null ? ` and raw material cost ${fmtChg(r, 'pt')}` : ''}.`,
      { note: `The ${qNext.id} figure is our own estimate, taken as it stands in the loaded sheet. The site does not forecast: it sets the estimate beside the last actual quarter (${qA.id}) and splits the difference into its drivers.`, ...table(qA, qNext, DRIVERS), calc: bridgeLines(v, qA, qNext), calcTitle: `How ${fmtChg(d, 'usd')} splits` });
    const prices = outlookDir(ctx.outlook, 'Prices'), demand = outlookDir(ctx.outlook, 'Demand');
    if (prices?.dir === 'down' && p !== null && p > 0) add('check', 'Price assumption', 'neg', `The estimate has our selling price rising ${fmt(p, 'pt')} in ${qNext.id}, while this site's outlook for ${v.siteName} reads prices and margins as falling${prices.short ? ` (${prices.short.toLowerCase()})` : ''}. The price line is the assumption to test first.`,
      { note: `Raised when the estimate has our selling price rising while the outlook reads prices and margins as falling. ${outlookSays(prices)}`, ...table(qA, qNext, ['price', 'rm_cost', 'delta_pl']), calc: v.val('sales_volume', qNext.id) !== null ? [`At stake: ${fmt(p, 'pt')} × ${f('sales_volume', qNext)} sold in ${qNext.id} = ${fmt(p * v.val('sales_volume', qNext.id) / 1000, 'usd')} of EBITDA if the price only holds at the ${qA.id} level.`] : [], calcTitle: 'What it is worth' });
    if (demand && (demand.dir === 'flat' || demand.dir === 'down') && sv !== null && sv > 3) add('check', 'Volume assumption', 'neg', `The estimate has sales volume up ${sv.toFixed(1)}% in ${qNext.id}, while the outlook reads demand as ${demand.dir === 'flat' ? 'flat' : 'falling'}${demand.short ? ` (${demand.short.toLowerCase()})` : ''}.`,
      { note: `Raised when the estimate has sales volume up more than 3% while the outlook reads demand as flat or falling. ${outlookSays(demand)}`, ...table(qA, qNext, ['sales_volume', 'production']), calc: v.val('coma_t', qNext.id) !== null ? [`At stake: ${fmtChg(v.chg('sales_volume', qA, qNext), 'kt')} × ${f('coma_t', qNext)} contribution per tonne = ${fmt(v.chg('sales_volume', qA, qNext) * v.val('coma_t', qNext.id) / 1000, 'usd')} of EBITDA if volume only holds at the ${qA.id} level.`] : [], calcTitle: 'What it is worth' });
    if (demand && demand.dir !== 'up' && sv !== null && sv < -3) add('check', 'Volume', 'neu', `The estimate already takes sales volume down ${Math.abs(sv).toFixed(1)}% in ${qNext.id}, in line with an outlook that reads demand as ${demand.dir === 'flat' ? 'flat' : demand.dir === 'down' ? 'falling' : 'mixed'}.`,
      { note: `Shown when the estimate takes sales volume down more than 3% and the outlook does not read demand as rising: the two agree. ${outlookSays(demand)}`, ...table(qA, qNext, ['sales_volume', 'production']) });
  }
  if (yA && yE && v.val('ebitda', yE.id) !== null && v.val('ebitda', yA.id) !== null) {
    const d = v.chg('ebitda', yA, yE), b = bridge(v, yA, yE);
    const main = b ? [...b.steps].sort((x, y) => (d < 0 ? x.v - y.v : y.v - x.v))[0] : null;
    add('year', 'Full year', d < 0 ? 'neg' : 'pos', `The ${pName(yE, true)} has EBITDA at ${f('ebitda', yE)} against ${f('ebitda', yA)} in ${yA.id} (${fmtPct(v.pct('ebitda', yA, yE))})${v.pct('sales_volume', yA, yE) !== null ? `, on sales volume ${fmtPct(v.pct('sales_volume', yA, yE))}` : ''}.${main && Math.sign(main.v) === Math.sign(d) ? ` The largest driver is ${main.label.toLowerCase()} (${fmtChg(main.v, 'usd')}).` : ''}`,
      { note: `The ${yE.id} figure is our own estimate, taken as it stands in the loaded sheet (actual quarters plus the estimate for the rest of the year). The site does not forecast: it sets the estimate beside ${yA.id} and splits the difference into its drivers. The largest driver is the line that moves EBITDA most in the direction of the total change.`, ...table(yA, yE, DRIVERS), calc: bridgeLines(v, yA, yE), calcTitle: `How ${fmtChg(d, 'usd')} splits` });
    const fx = v.pct('fixed_cost', yA, yE), pr = v.pct('production', yA, yE);
    if (fx !== null && pr !== null && pr < -2 && fx > pr + 1) add('check', 'Fixed cost absorption', 'neg', `Production is down ${Math.abs(pr).toFixed(1)}% in ${yE.id} while fixed cost is ${fx < 0 ? `down only ${Math.abs(fx).toFixed(1)}%` : `up ${fx.toFixed(1)}%`}: fixed cost per tonne goes from ${f('fixed_t', yA)} to ${f('fixed_t', yE)}. Loading the plants, or taking fixed cost out, is the lever.`,
      { note: 'Raised when production falls more than 2% in the year estimate and fixed cost falls at least one point less (or rises). Fixed cost per tonne is fixed cost divided by tonnes produced.', ...table(yA, yE, ['production', 'fixed_cost', 'fixed_t']), calc: [`Had fixed cost moved with production (${fmtPct(pr)}), it would be ${fmt(v.val('fixed_cost', yA.id) * (1 + pr / 100), 'usd')} in ${yE.id}, not ${f('fixed_cost', yE)}.`, `The gap is ${fmt(v.val('fixed_cost', yE.id) - v.val('fixed_cost', yA.id) * (1 + pr / 100), 'usd')} of fixed cost carried by fewer tonnes.`], calcTitle: 'What it is worth' });
    const vc = v.chg('variable_cost', yA, yE);
    if (vc !== null && vc > 0 && v.pct('variable_cost', yA, yE) >= 5) add('check', 'Variable cost', 'neg', `Variable cost per tonne is up ${fmtPct(v.pct('variable_cost', yA, yE))} in ${yE.id} (${f('variable_cost', yA)} to ${f('variable_cost', yE)}): energy, utilities and yields are worth a line-by-line look.`,
      { note: 'Raised when variable cost per tonne is 5% or more above last year in the year estimate. The sheet gives one variable cost line, so the site cannot say which item moved: that is the line-by-line look.', ...table(yA, yE, ['variable_cost', 'production']), calc: v.val('production', yE.id) !== null ? [`${fmtChg(vc, 'pt')} × ${f('production', yE)} produced in ${yE.id} = ${fmt(vc * v.val('production', yE.id) / 1000, 'usd')} of EBITDA against ${yA.id} cost per tonne.`] : [], calcTitle: 'What it is worth' });
  }
  if (pe && pe.ours < pe.median - 0.5) add('check', 'Margin gap', 'neg', `Our margin fell further than the peer median in ${qA.id} (${fmtChg(pe.ours, 'pct')} against ${fmtChg(pe.median, 'pct')}). The peers that held margin are the ones to read on the Quarter view.`,
      { note: `Raised when our margin change is more than half a point below the median change of the ${v.siteName} competitors with results for ${ctx.peers.period}. Ours is EBITDA on sales value (sales volume × EXW price); each peer's is the margin it reports (gross, EBITDA or operating), so the change is compared, not the level.`, heads: ['Margin change', ''], rows: [[`Ours, ${qPrev.id} to ${qA.id}`, `${fmtChg(pe.ours, 'pct')} (${pe.from.toFixed(1)}% to ${pe.to.toFixed(1)}%)`], [`Peer median, ${pe.n} peers`, fmtChg(pe.median, 'pct')], ['Peers that lost margin', `${pe.fell} of ${pe.n}`], ...[...ctx.peers.rows].sort((x, y) => y.step.chg - x.step.chg).slice(0, 5).map((c) => [c.name, fmtChg(r1(c.step.chg), 'pct')])], rowsNote: 'The five peers whose margin held best are listed.' });
  return out;
}

/** The sentence a panel opens with. */
export function headline(v) {
  const { qA, qPrev } = v;
  if (!qA || v.val('ebitda', qA.id) === null) return `${v.name}: our own key data`;
  const f = (k, p) => fmt(v.val(k, p.id), v.meta(k).kind);
  const d = qPrev ? v.chg('ebitda', qPrev, qA) : null;
  if (d === null) return `${v.name} EBITDA was ${f('ebitda', qA)} in ${qA.id}`;
  return `${v.name} EBITDA ${fall(d)} to ${f('ebitda', qA)} in ${qA.id}, from ${f('ebitda', qPrev)} in ${qPrev.id}`;
}

/** Things the alerts page should raise from our own figures. */
export function ownAlerts(v, ctx = {}) {
  const out = [];
  const { qA, qPrev, yA, yE } = v;
  if (qA && qPrev) {
    const p = v.pct('ebitda_t', qPrev, qA);
    if (p !== null && p <= -25) out.push({ kind: 'threat', level: p <= -50 ? 'high' : 'medium', title: `EBITDA per tonne down ${Math.abs(p).toFixed(0)}% in ${qA.id}`, text: `${fmt(v.val('ebitda_t', qPrev.id), 'pt')} in ${qPrev.id} to ${fmt(v.val('ebitda_t', qA.id), 'pt')}.` });
    if (p !== null && p >= 25) out.push({ kind: 'opportunity', level: 'medium', title: `EBITDA per tonne up ${p.toFixed(0)}% in ${qA.id}`, text: `${fmt(v.val('ebitda_t', qPrev.id), 'pt')} in ${qPrev.id} to ${fmt(v.val('ebitda_t', qA.id), 'pt')}.` });
    const sv = v.pct('sales_volume', qPrev, qA);
    if (sv !== null && sv <= -5) out.push({ kind: 'threat', level: 'medium', title: `Sales volume down ${Math.abs(sv).toFixed(1)}% in ${qA.id}`, text: `${fmt(v.val('sales_volume', qPrev.id), 'kt')} to ${fmt(v.val('sales_volume', qA.id), 'kt')}.` });
    const sd = v.chg('stock_days', qPrev, qA);
    if (sd !== null && sd >= 7) out.push({ kind: 'watch', level: 'medium', title: `Stock cover up ${Math.round(sd)} days in ${qA.id}`, text: `About ${fmt(v.val('stock_days', qA.id), 'days')} of sales.` });
  }
  const pe = againstPeers(v, ctx.peers);
  if (pe && pe.ours < pe.median - 1) out.push({ kind: 'threat', level: 'medium', title: `Margin fell more than peers in ${qA.id}`, text: `Ours ${fmtChg(pe.ours, 'pct')}, peer median ${fmtChg(pe.median, 'pct')}.` });
  if (yA && yE) { const p = v.pct('ebitda', yA, yE); if (p !== null && p <= -20) out.push({ kind: 'threat', level: 'medium', title: `${yE.id} EBITDA estimate ${Math.abs(p).toFixed(0)}% below ${yA.id}`, text: `${fmt(v.val('ebitda', yA.id), 'usd')} to ${fmt(v.val('ebitda', yE.id), 'usd')}.` }); }
  return out.map((a) => ({ ...a, unit: v.unit }));
}

/** Our figures as plain lines for the AI agents (Ask, the companies analysis, the results agent). */
export function brief(v, ctx = {}, { short = false } = {}) {
  const keys = ['production', 'sales_volume', 'price', 'rm_cost', 'delta_pl', 'variable_cost', 'coma_t', 'coma', 'fixed_cost', 'ebitda', 'ebitda_t', 'ebitda_margin', 'inv_gain', 'stock', 'stock_days'];
  const line = (p) => `${pName(p, true)}: ${keys.map((k) => (v.val(k, p.id) === null ? '' : `${v.meta(k).label.replace(/ \(.*\)$/, '').toLowerCase()} ${fmt(v.val(k, p.id), v.meta(k).kind)}`)).filter(Boolean).join(', ')}`;
  const ps = (short ? [v.qPrev, v.qA, v.qNext, v.yA, v.yE].filter(Boolean) : [...v.years, ...v.steps.slice(-6)]).sort((a, b) => a.ord - b.ord);
  const rd = reads(v, ctx).filter((r) => !short || ['Earnings', 'Against peers', 'Full year'].includes(r.lead)).map((r) => `${r.lead}: ${r.text}`);
  return `Our own ${v.total ? 'Fibers business as a whole (all units)' : `${v.name} unit`}, internal key data (EXW basis; EBITDA margin is worked out on sales volume × EXW price; estimates are our own forecast):\n${ps.map(line).join('\n')}${rd.length ? `\nReading of our figures:\n${rd.join('\n')}` : ''}`;
}
