// Customers and competitors of the Fibers business: the companies, what they reported, and a short economic reading
// per business unit. Site code, not part of the shared radar engine. Three small tables in the radar's database:
//
//   co_companies   one row per company: role (customer, competitor, both), business units, where to find its reports
//   co_reports     one row per annual or quarterly report read: figures, what it means for a fibre supplier, radar trends
//   co_readings    one text per business unit: what the reports say together
//
// The first list was researched by Claude from public reports (seed.json) and is loaded once into an empty table.
// After that the list is edited in /admin/companies.
import seed from './seed.json' with { type: 'json' };
import keyAccounts from './customers-2.json' with { type: 'json' };
import landscape3 from './landscape-3.json' with { type: 'json' };
import outlook1 from './outlook-1.json' with { type: 'json' };
import outlook2 from './outlook-2.json' with { type: 'json' };
import ir1 from './ir-1.json' with { type: 'json' };
import { UNITS } from '../radar/packs.js';
import { ensureRadar } from '../admin-kit/radar-db.js';

export const ROLES = { customer: 'Customer', competitor: 'Competitor', both: 'Customer and competitor' };
export const TIERS = { direct: 'Direct', indirect: 'Indirect (buys from our customers)' };
export const KINDS = { annual: 'Annual report', quarterly: 'Quarterly results' };
export const UNIT_SLUGS = UNITS.map((u) => u.slug);
export const slugify = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
export const parse = (s, d) => { try { const v = JSON.parse(s ?? ''); return v ?? d; } catch { return d; } };
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const KEY = 'co_seed_1';
let ready = new WeakSet(); // the databases already set up, per isolate (one in production; one per test)

const DDL = [
  `CREATE TABLE IF NOT EXISTS co_companies (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'competitor',
     tier TEXT NOT NULL DEFAULT 'direct', units TEXT NOT NULL DEFAULT '[]', country TEXT, listed INTEGER NOT NULL DEFAULT 0, ticker TEXT, ir_url TEXT, what TEXT, size TEXT, note TEXT,
     active INTEGER NOT NULL DEFAULT 1, added_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS co_reports (id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'quarterly', period TEXT NOT NULL, published TEXT,
     url TEXT, title TEXT, figures TEXT NOT NULL DEFAULT '[]', takeaways TEXT NOT NULL DEFAULT '[]', quote TEXT, outlook TEXT, trends TEXT NOT NULL DEFAULT '[]', confidence TEXT, note TEXT,
     added_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(company_id, kind, period))`,
  `CREATE TABLE IF NOT EXISTS co_readings (unit TEXT PRIMARY KEY, text TEXT, updated_at TEXT)`,
];

/** What a company row needs before it is saved (from the seed or from the admin form). */
export function cleanCompany(c) {
  const units = [...new Set((Array.isArray(c.units) ? c.units : [c.units]).map(String).filter((u) => UNIT_SLUGS.includes(u)))];
  const name = clip(c.name, 120);
  return { slug: slugify(c.slug || name), name, role: ROLES[c.role] ? c.role : 'competitor', tier: TIERS[c.tier] ? c.tier : 'direct', units: JSON.stringify(units), country: clip(c.country, 60) || null,
    listed: c.listed === true || c.listed === 1 || c.listed === '1' || c.listed === 'on' ? 1 : 0, ticker: clip(c.ticker, 40) || null, ir_url: /^https:\/\//.test(String(c.ir_url ?? '')) ? clip(c.ir_url, 400) : null,
    what: clip(c.what, 400) || null, size: clip(c.size, 200) || null, note: clip(c.note, 600) || null };
}
export function cleanReport(r) {
  const figures = (Array.isArray(r.figures) ? r.figures : []).map((f) => ({ what: clip(f.what, 60), value: clip(f.value, 120), note: clip(f.note, 200) || undefined })).filter((f) => f.what && f.value).slice(0, 6);
  const trends = (Array.isArray(r.trends) ? r.trends : []).map((t) => ({ slug: slugify(t.slug), stance: t.stance === 'challenges' ? 'challenges' : 'supports' })).filter((t) => t.slug).slice(0, 6);
  return { kind: KINDS[r.kind] ? r.kind : 'quarterly', period: clip(r.period, 30), published: /^\d{4}-\d{2}-\d{2}/.test(String(r.published ?? '')) ? String(r.published).slice(0, 10) : null,
    url: /^https?:\/\//.test(String(r.url ?? '')) ? clip(r.url, 600) : null, title: clip(r.title, 240) || null, figures: JSON.stringify(figures),
    takeaways: JSON.stringify((Array.isArray(r.takeaways) ? r.takeaways : []).map((t) => clip(t, 400)).filter(Boolean).slice(0, 5)), quote: clip(r.quote, 400) || null, outlook: clip(r.outlook, 500) || null,
    trends: JSON.stringify(trends), confidence: ['high', 'moderate', 'low'].includes(r.confidence) ? r.confidence : null, note: clip(r.note, 600) || null };
}

const COLS = ['slug', 'name', 'role', 'tier', 'units', 'country', 'listed', 'ticker', 'ir_url', 'what', 'size', 'note'];
const RCOLS = ['kind', 'period', 'published', 'url', 'title', 'figures', 'takeaways', 'quote', 'outlook', 'trends', 'confidence', 'note'];
export const insertCompany = (db, c, by) => db.prepare(`INSERT INTO co_companies (${COLS.join(', ')}, added_by, updated_at) VALUES (${COLS.map(() => '?').join(', ')}, ?, datetime('now')) ON CONFLICT(slug) DO NOTHING`).bind(...COLS.map((k) => c[k]), by);
export const updateCompany = (db, id, c) => db.prepare(`UPDATE co_companies SET ${COLS.filter((k) => k !== 'slug').map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...COLS.filter((k) => k !== 'slug').map((k) => c[k]), id);
export const upsertReport = (db, slug, r, by) => db.prepare(`INSERT INTO co_reports (company_id, ${RCOLS.join(', ')}, added_by) SELECT id, ${RCOLS.map(() => '?').join(', ')}, ? FROM co_companies WHERE slug = ?
  ON CONFLICT(company_id, kind, period) DO UPDATE SET ${RCOLS.filter((k) => k !== 'kind' && k !== 'period').map((k) => `${k} = excluded.${k}`).join(', ')}`).bind(...RCOLS.map((k) => r[k]), by, slug);

/** Creates the tables and, once, loads the researched list. Safe to call on every request. */
export async function ensureCompanies(db) {
  if (!db || ready.has(db)) return;
  await ensureRadar(db); // radar_settings holds the "loaded once" mark
  await db.batch(DDL.map((s) => db.prepare(s)));
  const done = await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(KEY).first().catch(() => null);
  if (!done && (seed.companies ?? []).length) {
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now'))`).bind(KEY)]; // fails if another request got here first
    for (const c of seed.companies) st.push(insertCompany(db, cleanCompany(c), 'claude'));
    for (const r of seed.reports ?? []) { const x = cleanReport(r); if (x.period) st.push(upsertReport(db, slugify(r.company), x, 'claude')); }
    for (const [unit, text] of Object.entries(seed.readings ?? {})) if (UNIT_SLUGS.includes(unit)) st.push(db.prepare(`INSERT INTO co_readings (unit, text, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(unit) DO NOTHING`).bind(unit, String(text).slice(0, 4000)));
    for (let i = 0; i < st.length; i += 60) await db.batch(i ? st.slice(i, i + 60) : st.slice(0, 60));
  }
  // Later reviews, each added once: key accounts from the November 2026 customer review (co_seed_3), then the
  // competitor and customer corrections from the business-unit reviews (co_seed_4). Updates fix older rows.
  const LIMITS = { name: 120, what: 400, size: 200, note: 600, ticker: 40, country: 80 };
  const FIELDS = { co_seed_3: ['tier', 'note', 'active'], co_seed_4: ['name', 'role', 'tier', 'listed', 'ticker', 'what', 'size', 'note', 'active', 'country'] };
  for (const [K, pack] of [['co_seed_3', keyAccounts], ['co_seed_4', landscape3]]) {
    if (await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(K).first().catch(() => null)) continue;
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(K)];
    for (const c of pack.companies ?? []) st.push(insertCompany(db, cleanCompany(c), 'claude'));
    for (const u of pack.updates ?? []) {
      const set = Object.entries(u).filter(([k]) => FIELDS[K].includes(k)).map(([k, v]) => [k, LIMITS[k] ? clip(v, LIMITS[k]) : v]);
      if (set.length) st.push(db.prepare(`UPDATE co_companies SET ${set.map(([k]) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE slug = ?`).bind(...set.map(([, v]) => v), u.slug));
    }
    for (let i = 0; i < st.length; i += 60) await db.batch(st.slice(i, i + 60));
  }
  // Investor pages for the results agent's page reader (co_ir_1, 2026-12-10): set only where none is set yet, and a
  // dead address cleared only while it is still the one on file, so an edit in the admin always wins.
  if (!(await db.prepare(`SELECT value FROM radar_settings WHERE key = 'co_ir_1'`).first().catch(() => null))) {
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES ('co_ir_1', 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`)];
    for (const [slug, url] of Object.entries(ir1.set ?? {})) st.push(db.prepare(`UPDATE co_companies SET ir_url = ?, updated_at = datetime('now') WHERE slug = ? AND (ir_url IS NULL OR ir_url = '')`).bind(url, slug));
    for (const [slug, url] of Object.entries(ir1.clear ?? {})) st.push(db.prepare(`UPDATE co_companies SET ir_url = NULL, updated_at = datetime('now') WHERE slug = ? AND ir_url = ?`).bind(slug, url));
    await db.batch(st);
  }
  // The 18-month market outlook per business unit (added 2026-11-25): its own column, written once, then edited in the admin.
  const rc = new Set((await db.prepare(`SELECT name FROM pragma_table_info('co_readings')`).all()).results.map((r) => r.name));
  if (!rc.has('outlook')) await db.prepare(`ALTER TABLE co_readings ADD COLUMN outlook TEXT`).run().catch(() => {});
  const O = 'co_outlook_1';
  if (!(await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(O).first().catch(() => null))) {
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(O)];
    for (const [unit, text] of Object.entries(outlook1.outlook ?? {})) if (UNIT_SLUGS.includes(unit)) st.push(db.prepare(`INSERT INTO co_readings (unit, text, outlook, updated_at) VALUES (?, '', ?, datetime('now')) ON CONFLICT(unit) DO UPDATE SET outlook = excluded.outlook WHERE co_readings.outlook IS NULL OR co_readings.outlook = ''`).bind(unit, String(text).slice(0, 4000)));
    await db.batch(st);
  }
  // The same outlook with a direction per driver, for the graphic view. It replaces only the first text, never an edit.
  const O2 = 'co_outlook_2';
  if (!(await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(O2).first().catch(() => null))) {
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(O2)];
    for (const [unit, text] of Object.entries(outlook2.outlook ?? {})) if (UNIT_SLUGS.includes(unit)) st.push(db.prepare(`UPDATE co_readings SET outlook = ?, updated_at = datetime('now') WHERE unit = ? AND (outlook IS NULL OR outlook = '' OR outlook = ?)`).bind(String(text).slice(0, 4000), unit, String(outlook1.outlook?.[unit] ?? '').slice(0, 4000)));
    await db.batch(st);
  }
  ready.add(db);
}
/** Tests only. */
export const forgetCompanies = () => { ready = new WeakSet(); };

const withUnits = (r) => ({ ...r, units: parse(r.units, []) });
const report = (r) => ({ ...r, figures: parse(r.figures, []), takeaways: parse(r.takeaways, []), trends: parse(r.trends, []) });

/** Every company (active only unless all), each with its newest report. */
export async function listCompanies(db, { all = false } = {}) {
  const rows = (await db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM co_reports r WHERE r.company_id = c.id) AS reports FROM co_companies c ${all ? '' : 'WHERE c.active = 1'} ORDER BY c.name COLLATE NOCASE`).all()).results.map(withUnits);
  const latest = (await db.prepare(`SELECT r.* FROM co_reports r WHERE r.id = (SELECT r2.id FROM co_reports r2 WHERE r2.company_id = r.company_id ORDER BY COALESCE(r2.published, '') DESC, r2.id DESC LIMIT 1)`).all()).results.map(report);
  const by = new Map(latest.map((r) => [r.company_id, r]));
  return rows.map((c) => ({ ...c, latest: by.get(c.id) ?? null }));
}
export async function getCompany(db, where, value) {
  const c = await db.prepare(`SELECT * FROM co_companies WHERE ${where === 'id' ? 'id' : 'slug'} = ?`).bind(value).first();
  if (!c) return null;
  const reports = (await db.prepare(`SELECT * FROM co_reports WHERE company_id = ? ORDER BY COALESCE(published, '') DESC, id DESC`).bind(c.id).all()).results.map(report);
  return { ...withUnits(c), reports };
}
export async function readings(db) {
  return Object.fromEntries((await db.prepare(`SELECT unit, text FROM co_readings`).all()).results.filter((r) => r.text).map((r) => [r.unit, r.text]));
}
/** The 18-month market outlook per business unit: first line the call, "Label: text" lines, "- " lines the dates to watch. */
export async function outlooks(db) {
  return Object.fromEntries((await db.prepare(`SELECT unit, outlook FROM co_readings`).all().catch(() => ({ results: [] }))).results.filter((r) => r.outlook).map((r) => [r.unit, r.outlook]));
}
/** Reports that bear on one radar trend, newest first. */
export async function reportsForTrend(db, slug) {
  const rows = (await db.prepare(`SELECT r.*, c.name AS company, c.slug AS company_slug, c.role FROM co_reports r JOIN co_companies c ON c.id = r.company_id WHERE c.active = 1 AND r.trends LIKE ? ORDER BY COALESCE(r.published, '') DESC LIMIT 12`).bind(`%"slug":"${slugify(slug)}"%`).all()).results.map(report);
  return rows.map((r) => ({ ...r, stance: r.trends.find((t) => t.slug === slug)?.stance ?? 'supports' }));
}
