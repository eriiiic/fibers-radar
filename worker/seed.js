// The first edition was researched and written by Claude in a project thread (scout, analyst, challenger, strategist
// and reviewer work done by hand, checked with the engine's own code), not by the Workers AI agents. Its database
// statements travel with the code (seed/edition-1.json) and are applied once, in one transaction, the first time the
// Worker sees an empty radar. After that this file does nothing.
import { ensureRadar } from './admin-kit/radar-db.js';
import statements from './seed/edition-1.json' with { type: 'json' };
import { SOURCES } from './radar/profile.js';

const KEY = 'claude_seed_1';
let done = false; // only "done" is remembered across requests, never a promise

export async function applySeed(db, list = statements) {
  if (done || !db) return false;
  await ensureRadar(db);
  if (!list.length) return false; // nothing to apply yet: look again after the next deploy
  const had = await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(KEY).first();
  if (had) { done = true; return false; }
  try {
    // The marker goes first with a plain INSERT: a second run at the same moment fails on it and changes nothing.
    await db.batch([
      db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))`).bind(KEY, String(list.length)),
      // The reading list as it stood when the edition was written (the engine's own seeding may have run on a shorter one).
      ...SOURCES.map((s) => db.prepare(`INSERT INTO radar_sources (name, feed_url, site_url, kind, region, weight, lens, added_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'seed') ON CONFLICT(feed_url) DO NOTHING`)
        .bind(s.name, s.feed_url, s.site_url ?? null, s.kind ?? null, s.region ?? null, Number(s.weight) || 3, s.lens ?? null)),
      ...list.map((s) => db.prepare(s.sql).bind(...(s.params ?? []))),
    ]);
  } catch (e) {
    const again = await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(KEY).first().catch(() => null);
    if (again) { done = true; return false; }
    throw e;
  }
  done = true;
  return true;
}
/** Tests only. */
export const forgetSeed = () => { done = false; };
