// Our own key data, one set per business unit (table own_sets). A set is what the sheet held: its periods and metrics
// (worker/own/parse.js). An upload replaces the unit's set. Nothing is seeded: the figures come only from the admin's
// upload (/admin/own) and are never written in the code, the tests or the logs.
import { UNITS } from '../radar/packs.js';

// The three units, and 'fibers' for the whole business (the workbook's consolidated sheet).
export const OWN_UNITS = [...UNITS.map((u) => u.slug), 'fibers'];
const SLUGS = OWN_UNITS;
let ready = new WeakSet();
export async function ensureOwn(db) {
  if (ready.has(db)) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS own_sets (unit TEXT PRIMARY KEY, data TEXT NOT NULL, source TEXT, uploaded_at TEXT)`).run();
  ready.add(db);
}

let cache = new WeakMap();
/** Tests and saves: forget what was read. */
export const forgetOwn = () => { cache = new WeakMap(); ready = new WeakSet(); };

/** Every unit's set, by unit slug; read at most once a minute per isolate. */
export async function ownSets(db) {
  const hit = cache.get(db);
  if (hit && Date.now() - hit.at < 60_000) return hit.sets;
  await ensureOwn(db);
  const sets = {};
  for (const r of (await db.prepare(`SELECT unit, data, source, uploaded_at FROM own_sets`).all()).results) {
    if (!SLUGS.includes(r.unit)) continue;
    try { const d = JSON.parse(r.data); if (d?.periods?.length && d?.metrics?.length) sets[r.unit] = { ...d, unit: r.unit, source: r.source ?? '', uploaded_at: r.uploaded_at ?? '' }; } catch { /* a broken row is skipped */ }
  }
  cache.set(db, { at: Date.now(), sets });
  return sets;
}

export async function saveSet(db, unit, table, source = '') {
  if (!SLUGS.includes(unit)) throw new Error('unknown unit');
  await ensureOwn(db);
  const data = JSON.stringify({ title: String(table.title ?? '').slice(0, 140), periods: table.periods.slice(0, 60), metrics: table.metrics.slice(0, 80) });
  await db.prepare(`INSERT INTO own_sets (unit, data, source, uploaded_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT(unit) DO UPDATE SET data = excluded.data, source = excluded.source, uploaded_at = excluded.uploaded_at`).bind(unit, data, String(source).slice(0, 140)).run();
  forgetOwn();
}

export async function deleteSet(db, unit) {
  await ensureOwn(db);
  await db.prepare(`DELETE FROM own_sets WHERE unit = ?`).bind(unit).run();
  forgetOwn();
}
