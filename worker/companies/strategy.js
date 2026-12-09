// The strategic layer over the customers and competitors list: what the dashboard at the top of /companies draws.
//
//   co_profiles   one row per company: size, growth, margin (each with the measure it is), posture, relevance to us,
//                 the signal (threat, opportunity, watch), a one-line headline, scores 1-5 and a SWOT
//   co_moves      the key moves: plant openings and closures, market exits, pivots, deals, pricing, cost squeezes
//   co_insights   short insights, across the business or for one business unit
//   co_strategy   single values, such as our own profile ("own")
//
// The first version was written by Claude from the reports already read (strategy.json) and is loaded once, under
// its own key, after the companies themselves. After that everything is edited in /admin/companies.
import strategy from './strategy.json' with { type: 'json' };
import why1 from './why-1.json' with { type: 'json' };
import landscape3 from './landscape-3.json' with { type: 'json' };
import customerFigures from './customer-figures.json' with { type: 'json' };
import intel from './competitor-intel.json' with { type: 'json' };
import { UNIT_SLUGS, ensureCompanies, parse, slugify } from './db.js';

const KEY = 'co_seed_2';
let ready = new WeakSet(); // per database (one in production; one per test)

export const POSTURES = { grow: 'Growing', defend: 'Defending', retrench: 'Retrenching', pivot: 'Pivoting', outsource: 'Outsourcing' };
export const SIGNALS = { threat: 'Threat', opportunity: 'Opportunity', watch: 'Watch' };
export const MOVE_KINDS = { capacity: 'Capacity added', closure: 'Plant closure', exit: 'Market exit', pivot: 'Pivot', deal: 'Deal', pricing: 'Pricing', cost: 'Cost squeeze', relocation: 'Moving production', demand: 'Demand shift' };
export const AXES = strategy.axes; // [key, label, what it means]
export const RATES = strategy.rates;
const AXIS_KEYS = AXES.map((a) => a[0]);

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v, lo, hi) => { if (v === '' || v == null) return null; const n = Number(String(v).replace(/[^0-9.+-]/g, '')); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * 100) / 100)) : null; };
const list = (v, n = 4) => (Array.isArray(v) ? v : String(v ?? '').split(/\r?\n/)).map((x) => clip(x, 300)).filter(Boolean).slice(0, n);

const DDL = [
  `CREATE TABLE IF NOT EXISTS co_profiles (company_id INTEGER PRIMARY KEY, data TEXT NOT NULL DEFAULT '{}', updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS co_moves (id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, date TEXT, period TEXT, kind TEXT NOT NULL DEFAULT 'capacity', unit TEXT,
     impact TEXT NOT NULL DEFAULT 'watch', severity INTEGER NOT NULL DEFAULT 2, title TEXT NOT NULL, means TEXT, url TEXT, added_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS co_insights (id INTEGER PRIMARY KEY AUTOINCREMENT, unit TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, text TEXT, companies TEXT NOT NULL DEFAULT '[]', sort INTEGER NOT NULL DEFAULT 0, updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS co_strategy (key TEXT PRIMARY KEY, data TEXT, updated_at TEXT)`,
];

/** A profile as saved (from the seed or the admin form). Growth and margin are percentages; usd is USD bn. */
export function cleanProfile(p = {}) {
  const scores = {};
  for (const k of AXIS_KEYS) { const s = num(p.scores?.[k] ?? p[`score_${k}`], 1, 5); if (s != null) scores[k] = Math.round(s); }
  // One short reason per score, from the reports read: shown beside the number.
  const why = {};
  for (const k of AXIS_KEYS) { const w = clip(p.why?.[k] ?? p[`why_${k}`], 200); if (w && scores[k] != null) why[k] = w; }
  return {
    usd: num(p.usd, 0, 1000), usd_label: clip(p.usd_label, 160) || null,
    growth: num(p.growth, -100, 500), growth_label: clip(p.growth_label, 160) || null,
    margin: num(p.margin, -100, 100), margin_label: clip(p.margin_label, 160) || null,
    posture: POSTURES[p.posture] ? p.posture : null, relevance: num(p.relevance, 1, 5) == null ? null : Math.round(num(p.relevance, 1, 5)),
    signal: SIGNALS[p.signal] ? p.signal : null, headline: clip(p.headline, 240) || null,
    scores: Object.keys(scores).length ? scores : null, why: Object.keys(why).length ? why : null,
    strengths: list(p.strengths), weaknesses: list(p.weaknesses), opportunities: list(p.opportunities), threats: list(p.threats),
  };
}
export function cleanMove(m = {}) {
  return {
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(m.date ?? '')) ? m.date : null, period: clip(m.period, 30) || null,
    kind: MOVE_KINDS[m.kind] ? m.kind : 'capacity', unit: UNIT_SLUGS.includes(m.unit) ? m.unit : null,
    impact: SIGNALS[m.impact] ? m.impact : 'watch', severity: [1, 2, 3].includes(Number(m.severity)) ? Number(m.severity) : 2,
    title: clip(m.title, 200), means: clip(m.means, 400) || null, url: /^https?:\/\//.test(String(m.url ?? '')) ? clip(m.url, 600) : null,
    trends: JSON.stringify([...new Set((Array.isArray(m.trends) ? m.trends : []).map(slugify).filter(Boolean))].slice(0, 6)),
    status: m.status === 'proposed' ? 'proposed' : 'live', item_id: Number(m.item_id) || null,
  };
}
export function cleanInsight(i = {}) {
  const cos = (Array.isArray(i.cos) ? i.cos : String(i.cos ?? i.companies ?? '').split(/[\s,]+/)).map(slugify).filter(Boolean).slice(0, 12);
  return { unit: UNIT_SLUGS.includes(i.unit) ? i.unit : '', title: clip(i.title, 160), text: clip(i.text, 900) || null, companies: JSON.stringify(cos), sort: Number(i.sort) || 0 };
}

const MCOLS = ['date', 'period', 'kind', 'unit', 'impact', 'severity', 'title', 'means', 'url', 'trends', 'status', 'item_id'];
export const insertMove = (db, slug, m, by) => db.prepare(`INSERT INTO co_moves (company_id, ${MCOLS.join(', ')}, added_by) SELECT id, ${MCOLS.map(() => '?').join(', ')}, ? FROM co_companies WHERE slug = ?`).bind(...MCOLS.map((k) => m[k]), by, slug);
export const updateMove = (db, id, m) => db.prepare(`UPDATE co_moves SET ${MCOLS.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...MCOLS.map((k) => m[k]), id);
export const saveProfile = (db, companyId, p) => db.prepare(`INSERT INTO co_profiles (company_id, data, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(company_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`).bind(companyId, JSON.stringify(p));
const profileBySlug = (db, slug, p) => db.prepare(`INSERT INTO co_profiles (company_id, data, updated_at) SELECT id, ?, datetime('now') FROM co_companies WHERE slug = ? ON CONFLICT(company_id) DO NOTHING`).bind(JSON.stringify(p), slug);
export const saveOwn = (db, own) => db.prepare(`INSERT INTO co_strategy (key, data, updated_at) VALUES ('own', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`).bind(JSON.stringify(own));

/** Our own profile, as saved: the profile fields plus a name, a note per business unit and a source address. */
export function cleanOwn(o = {}) {
  const p = cleanProfile(o);
  const units = {};
  for (const u of UNIT_SLUGS) { const t = clip(o.units?.[u] ?? o[`unit_${u}`], 300); if (t) units[u] = t; }
  // Our figures per business unit, for the matrix when a unit is selected: same fields as a company's profile.
  const bu = {};
  for (const u of UNIT_SLUGS) {
    const src = o.bu?.[u] ?? { usd: o[`bu_${u}_usd`], usd_label: o[`bu_${u}_usd_label`], growth: o[`bu_${u}_growth`], growth_label: o[`bu_${u}_growth_label`], margin: o[`bu_${u}_margin`], margin_label: o[`bu_${u}_margin_label`] };
    const c = cleanProfile(src);
    if (c.usd != null || c.growth != null || c.margin != null) bu[u] = { usd: c.usd, usd_label: c.usd_label, growth: c.growth, growth_label: c.growth_label, margin: c.margin, margin_label: c.margin_label };
  }
  return { ...p, name: clip(o.name, 80) || 'IVL Fibers (us)', units, bu, source: /^https:\/\//.test(String(o.source ?? '')) ? clip(o.source, 600) : null };
}

/** Creates the tables and, once, loads Claude's first version. Safe to call on every request. */
export async function ensureStrategy(db) {
  if (!db || ready.has(db)) return;
  await ensureCompanies(db);
  await db.batch(DDL.map((s) => db.prepare(s)));
  // Columns added after the first version: a move can come from a radar signal, wait for approval, and name trends.
  const cols = new Set((await db.prepare(`SELECT name FROM pragma_table_info('co_moves')`).all()).results.map((r) => r.name));
  for (const [c, def] of [['item_id', 'INTEGER'], ['status', `TEXT NOT NULL DEFAULT 'live'`], ['trends', `TEXT NOT NULL DEFAULT '[]'`]]) if (!cols.has(c)) await db.prepare(`ALTER TABLE co_moves ADD COLUMN ${c} ${def}`).run();
  const done = await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(KEY).first().catch(() => null);
  if (!done) {
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now'))`).bind(KEY), saveOwn(db, cleanOwn(strategy.own))];
    for (const p of strategy.profiles) st.push(profileBySlug(db, p.slug, cleanProfile(p)));
    for (const m of strategy.moves) { const x = cleanMove(m); if (x.title) st.push(insertMove(db, m.co, x, 'claude')); }
    strategy.insights.forEach((i, n) => { const x = cleanInsight({ ...i, sort: n }); st.push(db.prepare(`INSERT INTO co_insights (unit, title, text, companies, sort, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))`).bind(x.unit, x.title, x.text, x.companies, x.sort)); });
    for (let i = 0; i < st.length; i += 60) await db.batch(st.slice(i, i + 60));
  }
  // The reasons behind each score came later: added once, only where a profile has the score and no reason yet.
  const W = 'co_why_1';
  if (!(await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(W).first().catch(() => null))) {
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(W)];
    for (const [slug, why] of Object.entries(why1)) {
      if (slug === 'us') st.push(db.prepare(`UPDATE co_strategy SET data = json_set(data, '$.why', json(?)) WHERE key = 'own' AND json_extract(data, '$.why') IS NULL`).bind(JSON.stringify(why)));
      else st.push(db.prepare(`UPDATE co_profiles SET data = json_set(data, '$.why', json(?)) WHERE company_id = (SELECT id FROM co_companies WHERE slug = ?) AND json_extract(data, '$.why') IS NULL`).bind(JSON.stringify(why), slug));
    }
    await db.batch(st);
  }
  // Score changes and better reasons from the November 2026 score check: added once. A null score keeps the score.
  const S = 'co_scores_2';
  if (!(await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(S).first().catch(() => null))) {
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(S)];
    for (const x of landscape3.scores ?? []) {
      if (!AXIS_KEYS.includes(x.axis)) continue;
      const score = x.score == null ? null : Math.max(1, Math.min(5, Math.round(Number(x.score))));
      const why = String(x.why ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
      const expr = `json_set(json_set(data, '$.why', json(COALESCE(json_extract(data, '$.why'), '{}'))), '$.why.${x.axis}', ?${score == null ? '' : `, '$.scores.${x.axis}', ?`})`;
      const args = score == null ? [why] : [why, score];
      if (x.slug === 'us') st.push(db.prepare(`UPDATE co_strategy SET data = ${expr} WHERE key = 'own'`).bind(...args));
      else st.push(db.prepare(`UPDATE co_profiles SET data = ${expr} WHERE company_id = (SELECT id FROM co_companies WHERE slug = ?)`).bind(...args, x.slug));
    }
    await db.batch(st);
  }
  // Published revenue, growth and margin for listed customers, so they show on the matrix: added once, never over
  // a profile that already exists.
  const F = 'co_profiles_3';
  if (!(await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(F).first().catch(() => null))) {
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(F)];
    for (const p of customerFigures.profiles ?? []) st.push(profileBySlug(db, p.slug, cleanProfile(p)));
    for (let i = 0; i < st.length; i += 60) await db.batch(st.slice(i, i + 60));
  }
  // The competitor review of November 2026: new profiles (never over an existing one), missing margins filled, and
  // dated moves not already listed. Added once.
  const I = 'co_intel_1';
  if (!(await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(I).first().catch(() => null))) {
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(I)];
    for (const p of intel.profiles ?? []) {
      const c = cleanProfile(p);
      st.push(profileBySlug(db, p.slug, c));
      // A company that already had a profile with figures only (a customer that also competes) gets the reading.
      const words = Object.fromEntries(['posture', 'headline', 'strengths', 'weaknesses', 'opportunities', 'threats'].filter((k) => c[k] != null && !(Array.isArray(c[k]) && !c[k].length)).map((k) => [k, c[k]]));
      if (words.headline) st.push(db.prepare(`UPDATE co_profiles SET data = json_patch(data, ?) WHERE company_id = (SELECT id FROM co_companies WHERE slug = ?) AND json_extract(data, '$.headline') IS NULL`).bind(JSON.stringify(words), p.slug));
    }
    for (const f of intel.fills ?? []) {
      const c = cleanProfile(f);
      if (c.margin != null) st.push(db.prepare(`UPDATE co_profiles SET data = json_set(data, '$.margin', ?, '$.margin_label', ?), updated_at = datetime('now') WHERE company_id = (SELECT id FROM co_companies WHERE slug = ?) AND json_extract(data, '$.margin') IS NULL`).bind(c.margin, c.margin_label, f.slug));
    }
    for (const m of intel.moves ?? []) {
      const x = cleanMove(m);
      if (!x.title || !x.url) continue;
      st.push(db.prepare(`INSERT INTO co_moves (company_id, ${MCOLS.join(', ')}, added_by) SELECT id, ${MCOLS.map(() => '?').join(', ')}, 'claude' FROM co_companies WHERE slug = ? AND NOT EXISTS (SELECT 1 FROM co_moves WHERE url = ?)`).bind(...MCOLS.map((k) => x[k]), m.co, x.url));
    }
    for (let i = 0; i < st.length; i += 60) await db.batch(st.slice(i, i + 60));
  }
  // Our per-unit figures came after the first version: added once to our saved profile if it has none.
  const own = await getOwn(db);
  if (own && !own.bu && strategy.own.bu) await saveOwn(db, cleanOwn({ ...own, bu: strategy.own.bu })).run();
  // The monthly refresh only reads radar signals newer than this mark: what the radar held when the dashboard was
  // first written is already in it.
  await db.prepare(`INSERT INTO radar_settings (key, value, updated_at) SELECT 'co_refresh_since', CAST(COALESCE(MAX(id), 0) AS TEXT), datetime('now') FROM radar_items WHERE true ON CONFLICT(key) DO NOTHING`).run();
  ready.add(db);
}
/** Tests only. */
export const forgetStrategy = () => { ready = new WeakSet(); };

export async function getProfile(db, companyId) {
  const r = await db.prepare(`SELECT data FROM co_profiles WHERE company_id = ?`).bind(companyId).first();
  return r ? parse(r.data, {}) : null;
}
export async function getOwn(db) {
  const r = await db.prepare(`SELECT data FROM co_strategy WHERE key = 'own'`).first();
  return r ? parse(r.data, null) : null;
}
const moveRow = (m) => m;
export async function movesFor(db, companyId) {
  return (await db.prepare(`SELECT * FROM co_moves WHERE company_id = ? AND status != 'dismissed' ORDER BY COALESCE(date, '') DESC, id DESC`).bind(companyId).all()).results.map(moveRow);
}
export async function allMoves(db) {
  return (await db.prepare(`SELECT m.*, c.name AS company, c.slug AS company_slug, c.role, c.units AS company_units FROM co_moves m JOIN co_companies c ON c.id = m.company_id WHERE c.active = 1 AND m.status = 'live' ORDER BY COALESCE(m.date, '') DESC, m.id DESC`).all()).results;
}
export async function insights(db) {
  return (await db.prepare(`SELECT * FROM co_insights ORDER BY sort, id`).all()).results.map((i) => ({ ...i, companies: parse(i.companies, []) }));
}

/**
 * Which radar trends each move bears on. Three ways, joined when the page is read so nothing has to be kept in step:
 * the trends picked by hand on the move, the trends the radar tied to the same article (same address, or the signal
 * the move was made from), and the trends of the company report the move was read in.
 */
export async function trendLinks(db) {
  const live = (await db.prepare(`SELECT slug, name, ring FROM radar_trends WHERE status = 'live'`).all().catch(() => ({ results: [] }))).results;
  const names = new Map(live.map((t) => [t.slug, t]));
  const byUrl = new Map(), byItem = new Map();
  const add = (map, k, slug) => { if (k == null || !names.has(slug)) return; if (!map.has(k)) map.set(k, new Set()); map.get(k).add(slug); };
  const ti = (await db.prepare(`SELECT i.id, i.url, t.slug FROM radar_trend_items ti JOIN radar_items i ON i.id = ti.item_id JOIN radar_trends t ON t.id = ti.trend_id WHERE t.status = 'live'`).all().catch(() => ({ results: [] }))).results;
  for (const r of ti) { add(byUrl, r.url, r.slug); add(byItem, r.id, r.slug); }
  for (const r of (await db.prepare(`SELECT url, trends FROM co_reports WHERE url IS NOT NULL AND trends != '[]'`).all()).results) for (const t of parse(r.trends, [])) add(byUrl, r.url, t.slug);
  const of = (m) => [...new Set([...parse(m.trends, []), ...(byUrl.get(m.url) ?? []), ...(byItem.get(m.item_id) ?? [])])].filter((x) => names.has(x));
  return { names, of };
}
/** Live moves that bear on one radar trend, newest first: shown on the trend's page. */
export async function movesForTrend(db, slug) {
  const { of } = await trendLinks(db);
  return (await allMoves(db)).filter((m) => of(m).includes(slug)).slice(0, 10);
}
/** Radar items already made from a move's source, by address: so the admin can say "on the radar". */
export async function radarItemsByUrl(db) {
  return new Map((await db.prepare(`SELECT id, url, status FROM radar_items`).all().catch(() => ({ results: [] }))).results.map((r) => [r.url, r]));
}

/** Everything the dashboard draws, for one business unit or all (''). Plain data, sent to the page as JSON. */
export async function dashboardData(db, companies, bu) {
  const profiles = new Map((await db.prepare(`SELECT company_id, data FROM co_profiles`).all()).results.map((r) => [r.company_id, parse(r.data, {})]));
  const inScope = (units) => !bu || units.includes(bu);
  const cos = companies.filter((c) => inScope(c.units)).map((c) => ({ slug: c.slug, name: c.name, role: c.role, units: c.units, country: c.country, p: profiles.get(c.id) ?? null }));
  const links = await trendLinks(db);
  const moves = (await allMoves(db)).filter((m) => (bu ? m.unit === bu || (!m.unit && parse(m.company_units, []).includes(bu)) : true))
    .map((m) => ({ id: m.id, co: m.company_slug, company: m.company, role: m.role, date: m.date, period: m.period, kind: m.kind, unit: m.unit, impact: m.impact, severity: m.severity, title: m.title, means: m.means, url: m.url, trends: links.of(m), auto: m.added_by === 'refresh' }));
  const used = new Set(moves.flatMap((m) => m.trends));
  const ins = (await insights(db)).filter((i) => (bu ? i.unit === bu || i.unit === '' : true)).sort((a, b) => (bu ? (a.unit === bu ? 0 : 1) - (b.unit === bu ? 0 : 1) : 0) || a.sort - b.sort)
    .map((i) => ({ unit: i.unit, title: i.title, text: i.text, cos: i.companies.filter((s) => companies.some((c) => c.slug === s)) }));
  const st = Object.fromEntries((await db.prepare(`SELECT key, value FROM radar_settings WHERE key IN ('co_refresh_last', 'co_refresh')`).all()).results.map((r) => [r.key, r.value]));
  const latest = (await db.prepare(`SELECT MAX(date) AS d FROM co_moves WHERE status = 'live'`).first())?.d ?? null;
  return { bu, own: await getOwn(db), companies: cos, names: Object.fromEntries(companies.map((c) => [c.slug, c.name])), moves, insights: ins, axes: AXES, rates: RATES,
    trends: Object.fromEntries([...links.names].filter(([k]) => used.has(k)).map(([k, t]) => [k, { name: t.name, ring: t.ring }])),
    asOf: { refreshed: parse(st.co_refresh_last, null)?.at ?? null, latest, monthly: st.co_refresh !== 'off' } };
}
