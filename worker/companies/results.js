// Quarterly results on a company page, in the layout of the Indorama Ventures analyst team's decks: a one-line
// headline, the quarter's charts (seven quarters of revenue, margins, inventory), the recap, the outlook, the evidence
// (the filings and the stockanalysis.com pages the figures come from) and the radar trends the quarter bears on.
//
//   co_results   one row per company and period: the whole block as JSON (format in cleanResult below and in
//                README.md). Loaded once from results-*.json, then editable in /admin/companies/edit.
//
// The charts are drawn here as inline SVG, so the page needs no script and prints as it shows.
import results1 from './results-1.json' with { type: 'json' };
import results2 from './results-2.json' with { type: 'json' };
import results3 from './results-3.json' with { type: 'json' };
import results4 from './results-4.json' with { type: 'json' };
import results5 from './results-5.json' with { type: 'json' };
import results6 from './results-6.json' with { type: 'json' };
import results7 from './results-7.json' with { type: 'json' };
import { cleanProfile, ensureStrategy } from './strategy.js';
import { esc, trendUrl } from '../admin-kit/radar-public.js';

const SEEDS = [['co_results_1', results1], ['co_results_2', results2], ['co_results_3', results3], ['co_results_4', results4], ['co_results_5', results5], ['co_results_6', results6], ['co_results_7', results7, true]];
let ready = new WeakSet(); // the databases already set up (one in production; one per test)

const DDL = `CREATE TABLE IF NOT EXISTS co_results (company_id INTEGER NOT NULL, period TEXT NOT NULL, published TEXT, data TEXT NOT NULL, added_by TEXT,
  updated_at TEXT, PRIMARY KEY (company_id, period))`;

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const list = (a, n) => (Array.isArray(a) ? a.slice(0, n) : []);
const PERIOD = /^Q[1-4] \d{4}$/;

/** A results block as it may be saved: known fields only, clipped, numbers or null. Null when unusable. */
export function cleanResult(r = {}) {
  const period = clip(r.period, 30);
  if (!period) return null;
  const periods = (a) => list(a, 12).map((p) => clip(p, 12));
  const series = (s, n) => ({ name: clip(s?.name, 60), values: list(s?.values, n).map(num) });
  const chart = (c) => {
    const base = { type: c?.type, title: clip(c?.title, 90), note: clip(c?.note, 300) || undefined };
    if (c?.type === 'table') return { ...base, cols: list(c.cols, 6).map((x) => clip(x, 40)), rows: list(c.rows, 12).map((row) => list(row, 6).map((x) => clip(x, 220))) };
    const ps = periods(c?.periods);
    if (!ps.length) return null;
    if (c.type === 'bars') return { ...base, unit: clip(c.unit, 20), periods: ps, series: list(c.series, 6).map((s) => series(s, ps.length)), totals: Array.isArray(c.totals) ? c.totals.slice(0, ps.length).map(num) : undefined,
      change: c.change ? { from: clip(c.change.from, 12), to: clip(c.change.to, 12), label: clip(c.change.label, 16), local: clip(c.change.local, 30) || undefined } : undefined };
    if (c.type === 'lines') return { ...base, unit: clip(c.unit, 20) || '%', periods: ps, series: list(c.series, 4).map((s) => series(s, ps.length)) };
    if (c.type === 'combo') return { ...base, periods: ps, bars: series(c.bars, ps.length), lines: list(c.lines, 2).map((s) => series(s, ps.length)) };
    return null;
  };
  const items = (a) => list(a, 8).map((x) => ({ lead: clip(x?.lead, 140), text: clip(x?.text, 600) })).filter((x) => x.lead || x.text);
  return {
    period, published: /^\d{4}-\d{2}-\d{2}$/.test(String(r.published ?? '')) ? r.published : null,
    title: clip(r.title, 120), headline: clip(r.headline, 300), note: clip(r.note, 500) || undefined,
    charts: list(r.charts, 6).map(chart).filter(Boolean),
    recap: items(r.recap), outlook: items(r.outlook),
    guidance: r.guidance?.rows ? { title: clip(r.guidance.title, 90), cols: list(r.guidance.cols, 5).map((x) => clip(x, 40)), rows: list(r.guidance.rows, 8).map((row) => list(row, 5).map((x) => clip(x, 120))) } : undefined,
    sources: list(r.sources, 8).filter((s) => /^https:\/\//.test(String(s?.url ?? ''))).map((s) => ({ title: clip(s.title, 160) || clip(s.url, 160), url: clip(s.url, 600) })),
    trends: list(r.trends, 4).map((t) => ({ slug: clip(t?.slug, 60), stance: t?.stance === 'challenges' ? 'challenges' : 'supports', why: clip(t?.why, 300) })).filter((t) => t.slug),
    basis: clip(r.basis, 300) || undefined,
  };
}

const upsert = (db, slug, r, by, replace) => db.prepare(`INSERT INTO co_results (company_id, period, published, data, added_by, updated_at) SELECT id, ?, ?, ?, ?, datetime('now') FROM co_companies WHERE slug = ?
  ON CONFLICT(company_id, period) DO ${replace ? `UPDATE SET published = excluded.published, data = excluded.data, added_by = excluded.added_by, updated_at = excluded.updated_at` : 'NOTHING'}`).bind(r.period, r.published, JSON.stringify(r), by, slug);
export const saveResult = (db, slug, r, by = 'admin') => upsert(db, slug, r, by, true);

/** Creates the table and loads each results file once, with the company facts and profiles it completes. */
export async function ensureResults(db) {
  if (!db || ready.has(db)) return;
  await ensureStrategy(db);
  await db.prepare(DDL).run();
  for (const [key, file, replace = false] of SEEDS) {
    if (await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(key).first()) continue;
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(key)];
    for (const r of file.results ?? []) { const x = cleanResult(r); if (x) st.push(upsert(db, r.slug, x, 'claude', replace)); }
    for (const c of file.companies ?? []) {
      const sets = [], args = [];
      if (c.listed !== undefined) { sets.push('listed = ?'); args.push(c.listed ? 1 : 0); }
      if (c.ticker) { sets.push('ticker = ?'); args.push(clip(c.ticker, 40)); }
      if (c.size) { sets.push('size = ?'); args.push(clip(c.size, 200)); }
      if (sets.length) st.push(db.prepare(`UPDATE co_companies SET ${sets.join(', ')}, updated_at = datetime('now') WHERE slug = ?`).bind(...args, c.slug));
    }
    for (const [slug, p] of Object.entries(file.profiles ?? {})) st.push(db.prepare(`INSERT INTO co_profiles (company_id, data, updated_at) SELECT id, ?, datetime('now') FROM co_companies WHERE slug = ? ON CONFLICT(company_id) DO NOTHING`).bind(JSON.stringify(cleanProfile(p)), slug));
    for (let i = 0; i < st.length; i += 60) await db.batch(st.slice(i, i + 60));
  }
  ready.add(db);
}
/** Tests only. */
export const forgetResults = () => { ready = new WeakSet(); };

const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
export const order = (p) => { const m = /^Q([1-4]) (\d{4})$/.exec(p ?? ''); if (m) return Number(m[2]) * 4 + Number(m[1]); const h = /^H([12]) (\d{4})$/.exec(p ?? ''); return h ? Number(h[2]) * 4 + Number(h[1]) * 2 : 0; };

/** Every results block of one company, newest first. */
export async function resultsFor(db, companyId) {
  const rows = (await db.prepare(`SELECT period, published, data, added_by FROM co_results WHERE company_id = ?`).bind(companyId).all()).results;
  return rows.map((r) => ({ ...parse(r.data), added_by: r.added_by })).filter((r) => r.period).sort((a, b) => order(b.period) - order(a.period) || String(b.published ?? '').localeCompare(String(a.published ?? '')));
}

/** A company's latest results count as complete when its own release (or a press report of it, or the analyst team's deck) was read and dated, not only the stockanalysis.com figures. */
export const isComplete = (r) => Boolean(r?.published) && ((r.sources ?? []).some((x) => !/stockanalysis\.com/i.test(x.url ?? '')) || /analyst team/i.test(r.basis ?? '')) && (r.outlook ?? []).length > 0;

/** The latest results period of each company, by company id, with whether it is complete. */
export async function resultsStatus(db) {
  const rows = (await db.prepare(`SELECT company_id, period, data FROM co_results`).all().catch(() => ({ results: [] }))).results;
  const out = new Map();
  for (const r of rows) {
    const d = parse(r.data) ?? {}, cur = out.get(r.company_id);
    if (!cur || order(r.period) > order(cur.period)) out.set(r.company_id, { period: r.period, complete: isComplete(d) });
  }
  return out;
}

/** The latest results that name a radar trend, in the shape of a report row (for the trend pages). */
export async function resultsForTrend(db, slug) {
  const rows = (await db.prepare(`SELECT r.period, r.data, c.name AS company, c.slug AS company_slug, c.role FROM co_results r JOIN co_companies c ON c.id = r.company_id WHERE c.active = 1 AND r.data LIKE ? ORDER BY COALESCE(r.published, '') DESC LIMIT 12`).bind(`%"slug":"${slug}"%`).all()).results;
  return rows.map((r) => { const d = parse(r.data) ?? {}; const t = (d.trends ?? []).find((x) => x.slug === slug); return t ? { kind: 'results', period: r.period, company: r.company, company_slug: r.company_slug, role: r.role, stance: t.stance, figures: [], takeaways: [t.why || d.headline].filter(Boolean) } : null; }).filter(Boolean);
}

// ---- Charts: inline SVG, colours from the stylesheet (--rs-1 ... --rs-5). ----
const W = 360, H = 200, PAD = { l: 8, r: 8, t: 30, b: 22 };
const fmt = (v) => (v === null ? '' : Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-US') : String(Math.round(v * 10) / 10));
const short = (p) => { const m = /^Q([1-4]) (\d{4})$/.exec(p); return m ? `${m[1]}Q${m[2].slice(2)}` : p; };
const xs = (n) => { const w = (W - PAD.l - PAD.r) / n; return { w, x: (i) => PAD.l + w * i + w / 2 }; };
const axis = (ps) => { const { x } = xs(ps.length); return ps.map((p, i) => `<text x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="rs-ax">${esc(short(p))}</text>`).join(''); };

function barsSvg(c) {
  const n = c.periods.length, { w, x } = xs(n), bw = Math.min(34, w * 0.62);
  const tot = c.periods.map((_, i) => c.totals?.[i] ?? (c.series.some((s) => s.values[i] !== null) ? c.series.reduce((a, s) => a + (s.values[i] ?? 0), 0) : null));
  const max = Math.max(...tot.map((v) => v ?? 0), 1), min = Math.min(0, ...c.series.flatMap((s) => s.values.map((v) => v ?? 0)));
  const top = PAD.t + 16, base = H - PAD.b;
  const y = (v) => base - ((v - min) / (max - min)) * (base - top);
  let out = '';
  c.periods.forEach((_, i) => {
    let acc = 0;
    const parts = c.series.map((s) => s.values[i]);
    if (parts.every((v) => v === null) && tot[i] !== null) {
      out += `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${y(tot[i]).toFixed(1)}" width="${bw.toFixed(1)}" height="${(y(min) - y(tot[i])).toFixed(1)}" class="rs-s1"/>`;
    } else parts.forEach((v, k) => {
      if (v === null) return;
      const y0 = y(acc + Math.max(v, 0)), y1 = y(acc + Math.min(v, 0));
      out += `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, y1 - y0).toFixed(1)}" class="rs-s${k + 1}"/>`;
      if (c.series.length > 1 && y1 - y0 > 13) out += `<text x="${x(i).toFixed(1)}" y="${((y0 + y1) / 2 + 3.5).toFixed(1)}" text-anchor="middle" class="rs-in${k === 0 ? '' : ` rs-in${k + 1}`}">${fmt(v)}</text>`;
      acc += v;
    });
    if (tot[i] !== null) out += `<text x="${x(i).toFixed(1)}" y="${(y(Math.max(tot[i], 0)) - 4).toFixed(1)}" text-anchor="middle" class="rs-v">${fmt(tot[i])}</text>`;
  });
  const ch = c.change, a = ch ? c.periods.indexOf(ch.from) : -1, b = ch ? c.periods.indexOf(ch.to) : -1;
  if (ch?.label && a >= 0 && b > a) {
    const yy = 13, xa = x(a), xb = x(b), mid = (xa + xb) / 2, tone = /^-|^−/.test(ch.label) ? 'dn' : 'up';
    out += `<path d="M${xa.toFixed(1)} ${yy + 12}V${yy}H${xb.toFixed(1)}V${yy + 12}" class="rs-br"/><rect x="${(mid - 24).toFixed(1)}" y="${yy - 8}" width="48" height="16" rx="8" class="rs-pill rs-pill--${tone}"/><text x="${mid.toFixed(1)}" y="${yy + 4}" text-anchor="middle" class="rs-pt rs-pt--${tone}">${esc(ch.label)}</text>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" class="rs-svg" role="img" aria-label="${esc(c.title)}">${out}<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="rs-base"/>${axis(c.periods)}</svg>`;
}

function lineLayer(series, ps, top, bottom, opts = {}) {
  const vals = series.flatMap((s) => s.values).filter((v) => v !== null);
  if (!vals.length) return { svg: '', y: () => 0 };
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi === lo) { hi += 1; lo -= 1; }
  const span = hi - lo, { x } = xs(ps.length);
  const y = (v) => bottom - ((v - lo) / span) * (bottom - top);
  let svg = '';
  if (opts.zero && lo < 0 && hi > 0) svg += `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="rs-zero"/>`;
  series.forEach((s, k) => {
    const dec = s.values.some((v) => v !== null && Math.abs(v) < 100 && !Number.isInteger(v));
    const pts = s.values.map((v, i) => (v === null ? null : [x(i), y(v)]));
    const d = pts.reduce((acc, p, i) => (p ? `${acc}${acc && pts[i - 1] ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}` : acc), '');
    svg += `<path d="${d}" class="rs-ln rs-ln${k + 1}${opts.dotted ? ' rs-ln--dot' : ''}"/>`;
    pts.forEach((p, i) => {
      if (!p) return;
      const above = k === 0 ? (series[1] ? (series[1].values[i] ?? -Infinity) <= s.values[i] : true) : (series[0].values[i] ?? Infinity) < s.values[i];
      svg += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.6" class="rs-dot rs-dot${k + 1}${opts.dotted ? ` rs-dd${k + 1}` : ''}"/><text x="${p[0].toFixed(1)}" y="${(above ? p[1] - 6 : p[1] + 13).toFixed(1)}" text-anchor="middle" class="rs-v rs-v${k + 1}${opts.dotted ? ` rs-dv${k + 1}` : ''}">${dec ? s.values[i].toFixed(1) : fmt(s.values[i])}${opts.unit === '%' ? '%' : ''}</text>`;
    });
  });
  return { svg, y };
}

function linesSvg(c) {
  const { svg } = lineLayer(c.series, c.periods, PAD.t, H - PAD.b - 14, { zero: true, unit: c.unit });
  return `<svg viewBox="0 0 ${W} ${H}" class="rs-svg" role="img" aria-label="${esc(c.title)}">${svg}${axis(c.periods)}</svg>`;
}

function comboSvg(c) {
  const n = c.periods.length, { w, x } = xs(n), bw = Math.min(30, w * 0.55);
  const vals = c.bars.values.filter((v) => v !== null);
  const max = Math.max(...vals, 0), min = Math.min(...vals, 0), top = 96, base = H - PAD.b - (min < 0 ? 12 : 0);
  const y = (v) => base - ((v - min) / ((max - min) || 1)) * (base - top);
  let out = '';
  c.bars.values.forEach((v, i) => {
    if (v === null) return;
    const y0 = y(Math.max(v, 0)), y1 = y(Math.min(v, 0));
    out += `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, y1 - y0).toFixed(1)}" class="rs-s1${v < 0 ? ' rs-neg' : ''}"/><text x="${x(i).toFixed(1)}" y="${(v < 0 ? y1 + 11 : y0 - 4).toFixed(1)}" text-anchor="middle" class="rs-v">${fmt(v)}</text>`;
  });
  const pct = c.lines.some((s) => /%/.test(s.name));
  const { svg } = lineLayer(c.lines, c.periods, 20, 70, { dotted: true, unit: pct ? '%' : '' });
  return `<svg viewBox="0 0 ${W} ${H}" class="rs-svg" role="img" aria-label="${esc(c.title)}">${svg}${out}<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="rs-base"/>${axis(c.periods)}</svg>`;
}

const legend = (items) => (items.length > 1 || items[0]?.line ? `<ul class="rs-key">${items.map((s, k) => `<li><i class="${s.line ? `rs-k-ln rs-k-ln${s.k ?? k + 1}` : `rs-k rs-s${k + 1}`}"></i>${esc(s.name)}</li>`).join('')}</ul>` : '');
const table = (t) => `<div class="co-scroll"><table class="rs-table"><thead><tr>${t.cols.map((h, i) => `<th${i ? ' scope="col"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((v, i) => (i ? `<td${/^[+-−]?\d/.test(v) ? ' class="num"' : ''}>${esc(v)}</td>` : `<th scope="row">${esc(v)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;

function chartFigure(c) {
  let body = '', key = '';
  const unit = c.unit && c.type !== 'lines' ? ` <span class="rd-faint">(${esc(c.unit)})</span>` : c.type === 'lines' && c.unit ? ` <span class="rd-faint">(${esc(c.unit)})</span>` : '';
  if (c.type === 'bars') { body = barsSvg(c); key = legend(c.series); }
  else if (c.type === 'lines') { body = linesSvg(c); key = legend(c.series.map((s, k) => ({ ...s, line: true, k: k + 1 }))); }
  else if (c.type === 'combo') { body = comboSvg(c); key = legend([{ name: c.bars.name }, ...c.lines.map((s, k) => ({ ...s, line: true, k: `d${k + 1}` }))]); }
  else if (c.type === 'table') body = table(c);
  const local = c.change?.local ? ` <span class="rs-local">(${esc(c.change.local)})</span>` : '';
  return `<figure class="rs-fig${c.type === 'table' ? ' rs-fig--wide' : ''}"><figcaption>${esc(c.title)}${unit}${local}</figcaption>${body}${key}${c.note ? `<p class="rs-note">${esc(c.note)}</p>` : ''}</figure>`;
}

const bullets = (items) => `<ul class="rs-list">${items.map((x) => `<li>${x.lead ? `<strong>${esc(x.lead)}${x.text ? '.' : ''}</strong> ` : ''}${esc(x.text)}</li>`).join('')}</ul>`;
const ext = (url, label) => `<a href="${esc(url)}" rel="nofollow noopener noreferrer" target="_blank">${label}</a>`;

/** The results block on a company page; `names` maps live trend slugs to names. Older periods fold away. */
export function resultsBlock(all, names, fmtDay = (d) => d) {
  if (!all?.length) return '';
  const one = (r, open) => {
    const tr = (r.trends ?? []).filter((t) => names.has(t.slug));
    const inner = `<p class="rs-head">${esc(r.headline)}</p>${r.note ? `<p class="rs-fnote">${esc(r.note)}</p>` : ''}
<div class="rs-grid"><div class="rs-charts">${r.charts.map(chartFigure).join('')}</div>
<div class="rs-side">${r.recap.length ? `<section class="rs-box"><h3 class="rs-tab">Results, ${esc(r.period)}</h3>${bullets(r.recap)}</section>` : ''}
${r.outlook.length || r.guidance ? `<section class="rs-box"><h3 class="rs-tab">Outlook</h3>${r.outlook.length ? bullets(r.outlook) : ''}${r.guidance ? `<p class="rs-gt">${esc(r.guidance.title)}</p>${table(r.guidance)}` : ''}</section>` : ''}
${tr.length ? `<section class="rs-box rs-radar"><h3 class="rs-tab">On the radar</h3><ul class="rs-list">${tr.map((t) => `<li><a href="${trendUrl(esc(t.slug))}">${esc(names.get(t.slug))}</a>${t.stance === 'challenges' ? ' <span class="rd-faint">(cuts against)</span>' : ''}${t.why ? `: ${esc(t.why)}` : ''}</li>`).join('')}</ul></section>` : ''}
${r.sources.length ? `<section class="rs-box rs-ev"><h3 class="rs-tab">Evidence</h3><ul class="rs-list">${r.sources.map((s) => `<li>${ext(s.url, esc(s.title))}</li>`).join('')}</ul></section>` : ''}
</div></div>${r.basis ? `<p class="rs-basis">${esc(r.basis)}</p>` : ''}`;
    const when = r.published ? `<span class="rd-faint"> published ${esc(fmtDay(r.published))}</span>` : '';
    return open
      ? `<section class="rs" aria-labelledby="rs-h"><h2 id="rs-h">${esc(r.title || `Results, ${r.period}`)}${when}</h2>${inner}</section>`
      : `<details class="rs rs--past"><summary>${esc(r.title || r.period)}${when}</summary>${inner}</details>`;
  };
  return all.map((r, i) => one(r, i === 0)).join('');
}
