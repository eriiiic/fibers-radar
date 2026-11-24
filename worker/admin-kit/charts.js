// Shared admin kit: charts drawn as inline SVG on the server, and the interactive trend chart drawn in the browser.
// Do not edit a copy of this file in a site's repo: change it in eriiiic/dashboard admin-kit/ and sync it.

import { card, empty, esc, kpi, tbl } from './ui.js';

/** Daily bar chart (inline SVG). Series are stacked in order. */
/** @typedef {{ label: string, color: string, values: Map<string, number> }} Series */
export function barChart(dates, series, aria) {
  const totals = dates.map((d) => series.reduce((s, x) => s + (x.values.get(d) ?? 0), 0));
  const max = Math.max(1, ...totals);
  const W = 900, H = 150, slot = W / Math.max(1, dates.length), bw = Math.max(1.5, slot * 0.66);
  const grid = (max < 2 ? [1] : [0.5, 1]).map((f) => `<line x1="0" x2="${W}" y1="${H - f * H}" y2="${H - f * H}" stroke="var(--grid)"/><text x="0" y="${H - f * H - 4}" font-size="11" fill="var(--muted)">${Math.round(max * f)}</text>`).join('');
  const bars = dates.map((d, i) => {
    let y = H;
    const x = i * slot + (slot - bw) / 2;
    const parts = series.map((s) => {
      const val = s.values.get(d) ?? 0;
      if (!val) return '';
      const h = (val / max) * H;
      y -= h;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" style="fill:${s.color}" rx="1"/>`;
    }).join('');
    return `<g><title>${d}: ${series.map((s) => `${s.values.get(d) ?? 0} ${s.label.toLowerCase()}`).join(', ')}</title><rect x="${(i * slot).toFixed(1)}" y="0" width="${slot.toFixed(1)}" height="${H}" fill="transparent"/>${parts}</g>`;
  }).join('');
  const step = Math.ceil(dates.length / 8);
  const labels = dates.map((d, i) => (i % step === 0 || i === dates.length - 1 ? `<text x="${(i * slot + slot / 2).toFixed(1)}" y="${H + 16}" font-size="11" fill="var(--muted)" text-anchor="middle">${d.slice(5)}</text>` : '')).join('');
  const legend = `<p class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('')}</p>`;
  return `${legend}<div class="chart-wrap"><svg viewBox="0 -16 ${W} ${H + 38}" width="100%" role="img" aria-label="${esc(aria)}" class="chart"><line x1="0" x2="${W}" y1="${H}" y2="${H}" stroke="var(--line-2)"/>${grid}${bars}${labels}</svg></div>`;
}

/** A small trend line under a KPI: the period's daily values (oldest first). */
export function sparkline(values, color = 'var(--blue)') {
  const v = values.map((x) => Number(x) || 0);
  if (v.length < 2 || !v.some(Boolean)) return '';
  const max = Math.max(...v), W = 120, H = 26;
  const pts = v.map((x, i) => [(i / (v.length - 1)) * W, H - 2 - (x / max) * (H - 4)]);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,${H} ${line} ${W},${H}" fill="${color}" opacity=".1"/><polyline points="${line}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}

/**
 * The interactive trend chart: one metric at a time (tabs), stacked per site, the previous period as a dashed line,
 * a hover/keyboard read-out per day, and a legend that hides or shows a site. Drawn in the browser from `spec`:
 * { dates, prevDates, currency, metrics: [{ key, label, money }], series: [{ name, color, data: { key: [..] } }],
 *   prev: { key: [..] | null }, metric }.
 */
export function trendChart(id, spec) {
  const json = JSON.stringify(spec).replace(/</g, '\\u003c');
  return `<div class="trend" id="${id}" data-trend>
<div class="trend-h"><div class="trend-sum" aria-live="polite"></div><div class="seg trend-tabs" role="tablist" aria-label="Metric">${spec.metrics.map((m) => `<button type="button" role="tab" data-metric="${m.key}" aria-selected="${m.key === spec.metric}">${esc(m.label)}</button>`).join('')}</div></div>
<div class="trend-plot" tabindex="0" role="img" aria-label="Daily trend. Use the arrow keys to read each day."></div>
<div class="trend-legend"></div>
<script type="application/json">${json}</script></div>`;
}

/** Ring of each part's share of the whole, with a legend. parts: [{ label, color, value, text }]. */
export function donut(parts, centre = '', sub = '') {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  if (!total) return '<p class="muted">Nothing in the period.</p>';
  const R = 52, C = 2 * Math.PI * R;
  let off = 0;
  const arcs = parts.filter((p) => p.value > 0).map((p) => {
    const len = (p.value / total) * C;
    const a = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${p.color}" stroke-width="18" stroke-dasharray="${Math.max(0, len - 1.5).toFixed(2)} ${(C - Math.max(0, len - 1.5)).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"><title>${esc(p.label)}: ${esc(p.text)}</title></circle>`;
    off += len;
    return a;
  }).join('');
  const legend = parts.map((p) => `<li><i style="background:${p.color}"></i><span>${esc(p.label)}</span><b>${total ? Math.round((p.value / total) * 100) : 0}%</b><span class="muted">${esc(p.text)}</span></li>`).join('');
  return `<div class="donut"><svg viewBox="0 0 140 140" width="140" height="140" role="img" aria-label="Share by site"><g transform="rotate(-90 70 70)">${arcs}</g><text x="70" y="68" text-anchor="middle" class="d-c">${esc(centre)}</text><text x="70" y="86" text-anchor="middle" class="d-s">${esc(sub)}</text></svg><ul>${legend}</ul></div>`;
}

/**
 * A site overview's trend chart, built from daily rows: rows = [{ d: 'YYYY-MM-DD', k: metric key, n }] covering the
 * last 2 × days (the older half is drawn as the previous period). metrics = [{ key, label, money? }]; a metric with
 * nothing in either period is left out. Money rows are in cents. Days are UTC dates; up to 90 are drawn.
 */
export function siteTrend(id, { days, metrics, rows, currency = 'USD', name = 'All', color = 'var(--blue)', metric }) {
  const span = Math.max(1, Math.min(90, Number(days) || 30));
  const day = (i) => new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
  const dates = Array.from({ length: span }, (_, i) => day(span - 1 - i));
  const prevDates = Array.from({ length: span }, (_, i) => day(2 * span - 1 - i));
  const at = new Map();
  for (const r of rows) at.set(`${r.k}|${String(r.d).slice(0, 10)}`, (at.get(`${r.k}|${String(r.d).slice(0, 10)}`) ?? 0) + (Number(r.n) || 0));
  const along = (k, ds, f = 1) => ds.map((d) => (at.get(`${k}|${d}`) ?? 0) / f);
  const data = {}, prev = {};
  const shown = metrics.filter((m) => {
    data[m.key] = along(m.key, dates, m.money ? 100 : 1);
    prev[m.key] = along(m.key, prevDates, m.money ? 100 : 1);
    return data[m.key].some(Boolean) || prev[m.key].some(Boolean);
  });
  const list = shown.length ? shown : metrics.slice(0, 1);
  return trendChart(id, {
    dates, prevDates, currency, prev, metrics: list,
    metric: list.some((m) => m.key === metric) ? metric : list[0]?.key,
    series: [{ name, color, data }],
  });
}

/**
 * Weekday × hour heatmap. rows = [{ dow: 0-6 (Sunday = 0, as SQLite's %w), hour: 0-23, n }]. Darker = more.
 * Monday first; hours as stored (UTC on every site).
 */
export function heatmap(rows, what = 'events') {
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of rows) {
    const d = Number(r.dow), h = Number(r.hour);
    if (d >= 0 && d < 7 && h >= 0 && h < 24) grid[d][h] += Number(r.n) || 0;
  }
  const max = Math.max(0, ...grid.flat());
  if (!max) return '<p class="muted">Nothing in the period.</p>';
  const days = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
  const cell = (v, d, h) => `<i title="${d} ${String(h).padStart(2, '0')}:00: ${v} ${esc(what)}" style="background:${v ? `color-mix(in srgb,var(--blue) ${Math.round(15 + (v / max) * 85)}%,var(--grid))` : 'var(--grid)'}"></i>`;
  const head = `<span></span>${Array.from({ length: 24 }, (_, h) => `<span class="hh">${h % 3 === 0 ? h : ''}</span>`).join('')}`;
  const body = days.map(([d, l]) => `<span>${l}</span>${grid[d].map((v, h) => cell(v, l, h)).join('')}`).join('');
  const best = days.map(([d, l]) => ({ l, t: grid[d].reduce((a, b) => a + b, 0) })).sort((a, b) => b.t - a.t)[0];
  const bh = grid.reduce((acc, row) => row.map((v, h) => v + (acc[h] ?? 0)), []).reduce((b, v, h, a) => (v > a[b] ? h : b), 0);
  return `<div class="heat" role="img" aria-label="${esc(what)} by weekday and hour">${head}${body}</div><p class="muted small" style="margin:10px 0 0">Busiest day: <b>${best.l}</b>. Busiest hour: <b>${String(bh).padStart(2, '0')}:00</b> UTC.</p>`;
}

/** A share as a small meter plus the percentage, for rate columns. */
export const rate = (part, whole, color = 'var(--blue)') => {
  const p = whole ? part / whole : 0;
  return `<span class="bar-cell"><span class="meter hide-m"><i style="width:${Math.round(p * 100)}%;background:${color}"></i></span>${whole ? `${(p * 100).toFixed(p < 0.01 && p > 0 ? 1 : 0)}%` : '–'}</span>`;
};

/**
 * The Insights page body, the same on every site. d = {
 *   days,                                         the period, in days
 *   conv: { label, rows: [{ source, people, bought, avgDays, d7 }] },  free step (download, report…) to purchase
 *   cohorts: [{ week: 'YYYY-MM-DD', n, buyers }],  new contacts by first-seen week, and how many have bought
 *   refunds: [{ product, sold, refunded }],
 *   heat: [{ title, what, rows }],                 heatmap() inputs
 *   email: [{ week, sent, delivered, bounced, complained }] | null,   null when the site keeps no delivery events
 *   gaps: [string]                                 insights the site cannot show yet, and why
 * }
 */
export function insightsBody(d) {
  const sum = (a, k) => a.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  const pc = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
  const people = sum(d.conv.rows, 'people'), bought = sum(d.conv.rows, 'bought');
  const d7 = sum(d.conv.rows, 'd7');
  const waits = d.conv.rows.filter((r) => r.bought && r.avgDays != null);
  const avg = waits.length ? waits.reduce((s, r) => s + Number(r.avgDays) * r.bought, 0) / sum(waits, 'bought') : null;
  const sold = sum(d.refunds, 'sold'), refunded = sum(d.refunds, 'refunded');
  const bounced = d.email ? sum(d.email, 'bounced') + sum(d.email, 'complained') : 0;
  const mailed = d.email ? d.email.reduce((s, r) => s + (Number(r.sent) || Number(r.delivered) + Number(r.bounced) + Number(r.complained) || 0), 0) : 0;
  const band = `<div class="grid">${[
    kpi(`${esc(d.conv.label)} to purchase`, pc(bought, people), `${bought} of ${people} people`),
    kpi('Bought within 7 days', pc(d7, bought), bought ? `${d7} of ${bought} buyers` : 'No buyers yet'),
    kpi('Days to buy', avg == null ? '–' : avg.toFixed(avg < 10 ? 1 : 0), 'Average, for buyers'),
    kpi('Refund rate', pc(refunded, sold), `${refunded} of ${sold} orders`, refunded ? 'bad' : ''),
    d.email ? kpi('Bounced or complained', pc(bounced, mailed), `${bounced} of ${mailed} emails`, bounced ? 'bad' : '') : '',
  ].join('')}</div>`;

  const conv = tbl('<th>Where they came in</th><th class="num">People</th><th class="num">Bought</th><th class="num">Rate</th><th class="num">Within 7 days</th><th class="num">Days to buy</th>',
    d.conv.rows.length ? d.conv.rows.map((r) => `<tr><td>${esc(r.source)}</td><td class="num">${r.people}</td><td class="num">${r.bought}</td><td class="num">${rate(r.bought, r.people, 'var(--green)')}</td><td class="num">${r.d7}</td><td class="num">${r.bought && r.avgDays != null ? Number(r.avgDays).toFixed(1) : '–'}</td></tr>`).join('') : empty(6, `No ${esc(d.conv.label.toLowerCase())}s in the period.`));

  const coh = tbl('<th>First seen, week of</th><th class="num">New contacts</th><th class="num">Bought since</th><th class="num">Rate</th>',
    d.cohorts.length ? d.cohorts.map((r) => `<tr><td>${esc(r.week)}</td><td>${r.n}</td><td>${r.buyers}</td><td class="num">${rate(r.buyers, r.n, 'var(--green)')}</td></tr>`).join('') : empty(4, 'No new contacts in the last 12 weeks.'), 'coh');

  const ref = tbl('<th>Product</th><th class="num">Paid orders</th><th class="num">Refunded</th><th class="num">Rate</th>',
    d.refunds.length ? d.refunds.map((r) => `<tr><td>${esc(r.product)}</td><td class="num">${r.sold}</td><td class="num">${r.refunded}</td><td class="num">${rate(r.refunded, r.sold, 'var(--red)')}</td></tr>`).join('') : empty(4, 'No paid orders in the period.'));

  const heat = d.heat.map((h) => card(esc(h.title), heatmap(h.rows, h.what), { sub: 'Hours in UTC' })).join('');

  const mail = d.email ? card('Email health', tbl('<th>Week of</th><th class="num">Sent</th><th class="num">Delivered</th><th class="num">Bounced</th><th class="num">Complaints</th><th>Bounce rate</th>',
    d.email.length ? d.email.map((r) => `<tr><td>${esc(r.week)}</td><td class="num">${r.sent}</td><td class="num">${r.delivered}</td><td class="num">${r.bounced}</td><td class="num">${r.complained}</td><td class="num">${rate(r.bounced + r.complained, r.sent || r.delivered + r.bounced + r.complained, 'var(--red)')}</td></tr>`).join('') : empty(6, 'No email sent in the period.')), { flush: true, sub: 'From the email provider’s delivery events' }) : '';

  const gaps = d.gaps?.length ? card('Not shown yet', `<ul class="gaps">${d.gaps.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>`) : '';

  return `${band}
  ${card(`${esc(d.conv.label)} to purchase`, conv, { flush: true, sub: 'People whose first free step was in the period, and whether they paid after it' })}
  <div class="cols">${card('New contacts by week', coh, { flush: true, sub: 'Last 12 weeks, by first time seen' })}${card('Refunds by product', ref, { flush: true })}</div>
  <div class="cols">${heat}</div>
  ${mail}${gaps}`;
}
