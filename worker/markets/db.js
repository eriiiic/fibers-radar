// Market series and their observations. mk_series holds every series the site follows (the catalogue, loaded once,
// plus series the admin adds); mk_obs one row per series and date. Nothing here reaches the network.
import { CATALOG } from './catalog.js';

const DDL = [
  `CREATE TABLE IF NOT EXISTS mk_series (id TEXT PRIMARY KEY, source TEXT NOT NULL, code TEXT NOT NULL, label TEXT NOT NULL, unit TEXT,
    grp TEXT NOT NULL, units TEXT NOT NULL DEFAULT '[]', read TEXT NOT NULL DEFAULT 'pct', enabled INTEGER NOT NULL DEFAULT 1, note TEXT,
    fetched_at TEXT, status TEXT, error TEXT, added_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS mk_obs (series_id TEXT NOT NULL, date TEXT NOT NULL, value REAL NOT NULL, PRIMARY KEY (series_id, date))`,
];
const SEED = 'mk_catalog_1';
let ready = new WeakSet();

export async function ensureMarkets(db) {
  if (!db || ready.has(db)) return;
  await db.batch(DDL.map((s) => db.prepare(s)));
  if (!(await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(SEED).first().catch(() => null))) {
    const st = CATALOG.map((s) => db.prepare(`INSERT INTO mk_series (id, source, code, label, unit, grp, units, read, added_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'catalogue') ON CONFLICT(id) DO NOTHING`)
      .bind(s.id, s.source, s.code, s.label, s.unit ?? '', s.group, JSON.stringify(s.units ?? []), s.read ?? 'pct'));
    st.push(db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(SEED));
    await db.batch(st);
  }
  // Catalogue fixes after the first live fetch (2026-12-09): codes Eurostat publishes, applied once to the stored rows.
  if (!(await db.prepare(`SELECT value FROM radar_settings WHERE key = 'mk_catalog_2'`).first().catch(() => null))) {
    const st = CATALOG.filter((s) => ['eu_ppi_mmf', 'eu_prod_mmf', 'eu_prod_hygiene', 'ea_hicp'].includes(s.id))
      .map((s) => db.prepare(`UPDATE mk_series SET source = ?, code = ?, label = ?, status = NULL, error = NULL, fetched_at = NULL WHERE id = ? AND added_by = 'catalogue'`).bind(s.source, s.code, s.label, s.id));
    st.push(db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES ('mk_catalog_2', 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`));
    await db.batch(st);
  }
  ready.add(db);
}
/** Tests only. */
export const forgetMarkets = () => { ready = new WeakSet(); };

const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const row = (r) => ({ ...r, units: parse(r.units, []), enabled: !!r.enabled });

export async function listSeries(db, { all = false } = {}) {
  await ensureMarkets(db);
  return (await db.prepare(`SELECT * FROM mk_series ${all ? '' : 'WHERE enabled = 1'} ORDER BY CASE grp WHEN 'energy' THEN 1 WHEN 'chain' THEN 2 WHEN 'inputs' THEN 3 WHEN 'demand' THEN 4 WHEN 'fx' THEN 5 ELSE 6 END, created_at, id`).all()).results.map(row);
}
export async function getSeries(db, id) {
  await ensureMarkets(db);
  const r = await db.prepare(`SELECT * FROM mk_series WHERE id = ?`).bind(id).first();
  return r ? row(r) : null;
}
/** Observations of every enabled series since a date, by series id, oldest first. */
export async function observations(db, since) {
  await ensureMarkets(db);
  const out = new Map();
  for (const o of (await db.prepare(`SELECT o.series_id, o.date, o.value FROM mk_obs o JOIN mk_series s ON s.id = o.series_id WHERE s.enabled = 1 AND o.date >= ? ORDER BY o.date`).bind(since).all()).results) {
    if (!out.has(o.series_id)) out.set(o.series_id, []);
    out.get(o.series_id).push({ date: o.date, value: o.value });
  }
  return out;
}
/** Store observations (upsert), in batches. */
export async function saveObs(db, id, obs) {
  const st = obs.map((o) => db.prepare(`INSERT INTO mk_obs (series_id, date, value) VALUES (?, ?, ?) ON CONFLICT(series_id, date) DO UPDATE SET value = excluded.value`).bind(id, o.date, o.value));
  for (let i = 0; i < st.length; i += 80) await db.batch(st.slice(i, i + 80));
  return st.length;
}
export const lastDate = async (db, id) => (await db.prepare(`SELECT MAX(date) AS d FROM mk_obs WHERE series_id = ?`).bind(id).first())?.d ?? null;
