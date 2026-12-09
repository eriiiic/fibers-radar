// What the new front end's own pages read: companies with their profiles, live moves, every results block, the live
// trends with their weights and the latest edition. Read once and kept for two minutes per isolate, so the overview,
// the alerts, the bell and Ask share one set of queries. Nothing here writes.
import { ensureCompanies, parse } from '../companies/db.js';
import { ensureStrategy, allMoves } from '../companies/strategy.js';
import { ensureResults, glance, order } from '../companies/results.js';
import { radarData } from '../admin-kit/radar-public.js';

const TTL = 120_000;
let cache = new WeakMap();
/** Tests only. */
export const forgetWorkspace = () => { cache = new WeakMap(); };

/** The margin change on the previous period in the chart (QoQ for quarterly reporters), from a glance. */
export function marginStep(g) {
  const s = (g?.mg?.spark ?? []).filter((v) => v !== null && v !== undefined);
  if (s.length < 2) return null;
  return { from: s[s.length - 2], to: s[s.length - 1], chg: Math.round((s[s.length - 1] - s[s.length - 2]) * 10) / 10 };
}

export async function workspace(db) {
  const hit = cache.get(db);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  await ensureCompanies(db);
  await ensureStrategy(db);
  await ensureResults(db);
  const profiles = new Map((await db.prepare(`SELECT company_id, data FROM co_profiles`).all()).results.map((r) => [r.company_id, parse(r.data, {})]));
  const companies = (await db.prepare(`SELECT id, slug, name, role, tier, units, country, listed, what FROM co_companies WHERE active = 1 ORDER BY name COLLATE NOCASE`).all()).results
    .map((c) => ({ ...c, units: parse(c.units, []), p: profiles.get(c.id) ?? {} }));
  const byId = new Map(companies.map((c) => [c.id, c]));
  const results = new Map();
  for (const r of (await db.prepare(`SELECT company_id, period, published, data FROM co_results`).all()).results) {
    if (!byId.has(r.company_id)) continue;
    const d = parse(r.data, null);
    if (!d?.period) continue;
    if (!results.has(r.company_id)) results.set(r.company_id, []);
    results.get(r.company_id).push({ ...d, published: d.published ?? r.published ?? null });
  }
  for (const list of results.values()) list.sort((a, b) => order(b.period) - order(a.period) || String(b.published ?? '').localeCompare(String(a.published ?? '')));
  for (const c of companies) {
    c.results = results.get(c.id) ?? [];
    c.latest = c.results[0] ?? null;
    c.g = c.latest ? glance(c.latest) : null;
    c.step = marginStep(c.g);
  }
  const moves = (await allMoves(db)).map((m) => ({ ...m, units: m.unit ? [m.unit] : parse(m.company_units, []) }));
  const { latest, trends } = await radarData(db).catch(() => ({ latest: null, trends: [] }));
  for (const t of trends) t.units = parse(t.packs, []);
  // Each trend's ring a week before its latest, to tell which ones moved into Act now.
  const weeks = (await db.prepare(`SELECT trend_id, week, ring FROM radar_trend_weeks ORDER BY week`).all().catch(() => ({ results: [] }))).results;
  const hist = new Map();
  for (const w of weeks) { if (!hist.has(w.trend_id)) hist.set(w.trend_id, []); hist.get(w.trend_id).push(w); }
  for (const t of trends) { const h = hist.get(Number(t.id)) ?? []; t.prevRing = h.length > 1 ? h[h.length - 2].ring : null; t.weeks = h.length; }
  const data = { companies, bySlug: new Map(companies.map((c) => [c.slug, c])), byId, moves, trends, latest, at: Date.now() };
  cache.set(db, { at: Date.now(), data });
  return data;
}

/** True when a row (company, move, trend) belongs to the unit ('' = every unit). */
export const inUnit = (units, bu) => !bu || (units ?? []).includes(bu);
