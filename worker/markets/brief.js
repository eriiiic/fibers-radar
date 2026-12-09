// What the market series say, as figures for the pages and as short lines for the AI agents (Ask, the companies
// analysis, the results agent) and the radar (one item a month that the analyst reads like any other source).
import { GROUPS } from './catalog.js';
import { listSeries, observations } from './db.js';

const DAY = 864e5;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
/** Monthly points: the last observation of each month (daily series become monthly). */
export function monthly(points) {
  const m = new Map();
  for (const p of points) m.set(p.date.slice(0, 7), p);
  return [...m.values()];
}
/** The value at or just before a date, when one is close enough (45 days). */
function at(points, date) {
  for (let i = points.length - 1; i >= 0; i--) if (points[i].date <= date) return Date.parse(date) - Date.parse(points[i].date) <= 45 * DAY ? points[i] : null;
  return null;
}
const back = (date, months) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - months); return iso(d); };
const change = (s, a, b) => (a && b ? (s.read === 'pts' ? Math.round((a.value - b.value) * 100) / 100 : b.value ? Math.round((a.value / b.value - 1) * 1000) / 10 : null) : null);

/** One series' figures: latest, change on 1, 3 and 12 months, and monthly points for a chart. */
export function stats(s, points = []) {
  if (!points.length) return { ...s, last: null, chg1: null, chg3: null, chg12: null, spark: [] };
  const last = points.at(-1);
  return { ...s, last, chg1: change(s, last, at(points, back(last.date, 1))), chg3: change(s, last, at(points, back(last.date, 3))), chg12: change(s, last, at(points, back(last.date, 12))), spark: monthly(points).slice(-25) };
}

const inUnit = (s, bu) => !bu || !s.units.length || s.units.includes(bu);
/** Every enabled series with its figures, optionally for one unit, in catalogue group order. */
export async function marketData(db, bu = '') {
  const series = (await listSeries(db)).filter((s) => inUnit(s, bu));
  const obs = await observations(db, iso(Date.now() - 6 * 366 * DAY));
  const order = Object.keys(GROUPS);
  return series.map((s) => stats(s, obs.get(s.id) ?? [])).sort((a, b) => order.indexOf(a.grp) - order.indexOf(b.grp));
}

export const fmt = (v) => (v == null ? '' : Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-GB') : Math.abs(v) >= 100 ? v.toFixed(1) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3));
export const fmtChg = (s, v) => (v == null ? '' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(s.read === 'pts' ? 2 : 1)}${s.read === 'pts' ? ' pts' : '%'}`);
const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Lines for an AI prompt: one per series with data. */
export function briefLines(rows) {
  return rows.filter((s) => s.last).map((s) => `${s.label}: ${fmt(s.last.value)} ${s.unit} (${day(s.last.date)})${s.chg3 != null ? `, ${fmtChg(s, s.chg3)} over 3 months` : ''}${s.chg12 != null ? `, ${fmtChg(s, s.chg12)} on a year` : ''}`);
}
/** The block the agents get, or '' when there is no data yet. */
export async function marketBrief(db, bu = '') {
  const rows = await marketData(db, bu).catch(() => []);
  const lines = briefLines(rows);
  return lines.length ? `MARKET DATA (official public series, latest values; use them as context, quote them with their date, never invent others):\n${lines.map((l) => `- ${l}`).join('\n')}` : '';
}

/** The moves that matter: series whose 3-month change is large for their kind (prices 8%, volumes 4%, rates 0.25 pts). */
export function bigMoves(rows) {
  const limit = (s) => (s.read === 'pts' ? 0.25 : s.grp === 'demand' || s.grp === 'macro' ? 4 : 8);
  return rows.filter((s) => s.chg3 != null && Math.abs(s.chg3) >= limit(s)).sort((a, b) => Math.abs(b.chg3) / limit(b) - Math.abs(a.chg3) / limit(a));
}

/**
 * Once a month (from the 6th, when most monthly series are in), one radar item: the month's market moves, written
 * from the figures. The radar's analyst reads it like any source and ties it to trends (feedstock, demand, currencies).
 */
export async function monthlyItem(env, origin = 'https://fibers-radar.edelattre.workers.dev') {
  const db = env.DB;
  const now = new Date();
  if (now.getUTCDate() < 6) return { added: false };
  const month = now.toISOString().slice(0, 7);
  const key = `mk_item_${month}`;
  if (await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(key).first().catch(() => null)) return { added: false };
  const rows = await marketData(db);
  const big = bigMoves(rows);
  const all = briefLines(rows);
  if (all.length < 5) return { added: false, note: 'not enough market data yet' };
  const head = big.length ? big.slice(0, 4).map((s) => `${s.label} ${fmtChg(s, s.chg3)} over three months`).join('; ') : 'no large moves over three months';
  const title = `Market data, ${now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}: ${head}`.slice(0, 280);
  const snippet = `Official public series (FRED, Eurostat, ECB), latest values and changes.\nLarge moves: ${big.length ? briefLines(big).join('; ') : 'none'}.\nAll series:\n${all.join('\n')}`.slice(0, 6000);
  const url = `${origin}/markets?month=${month}`;
  await db.batch([
    db.prepare(`INSERT INTO radar_items (url, url_key, title, title_key, snippet, published_at, status, manual, reason) VALUES (?, ?, ?, ?, ?, ?, 'shortlisted', 1, 'Market data, monthly') ON CONFLICT(url_key) DO NOTHING`)
      .bind(url, `markets:${month}`, title, title.toLowerCase().slice(0, 120), snippet, iso(Date.now())),
    db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(key),
  ]);
  return { added: true, title };
}
