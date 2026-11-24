// The first edition was researched and written by Claude in a project thread (scout, analyst, challenger, strategist
// and reviewer work done by hand, checked with the engine's own code), not by the Workers AI agents. Its database
// statements travel with the code (seed/edition-1.json) and are applied once, in order, the first time the Worker
// sees an empty radar. They go in steps of a few dozen statements, each step one transaction, so the work fits the
// per-request query limit of any plan: a step that cannot run is simply taken up by the next request or cron tick.
// After the last step this file does nothing.
//
// The second edition (seed/edition-2.json) was written the same way from six research cycles that benchmarked the
// first one. It is applied after the first, under its own progress key, and only its statements: no reading list.
//
// Third, the annual and quarterly reports of customers and competitors (worker/companies/) were added as evidence.
//
// The third edition (seed/edition-3.json) came from a Claude cycle of three agents (deep analyst, strategist,
// reviewer). Its list adds the signals, the edition waiting for publication and the company page proposals; once the
// list is applied the edition is published by the engine itself (publishEdition), once, so the trend weights are
// recorded the normal way. The company proposals are applied by the analysis tick like any other.
import { ensureRadar } from './admin-kit/radar-db.js';
import statements from './seed/edition-1.json' with { type: 'json' };
import second from './seed/edition-2.json' with { type: 'json' };
import reports from './seed/reports-1.json' with { type: 'json' };
import third from './seed/edition-3.json' with { type: 'json' };
import { publishEdition } from './admin-kit/radar-pipeline.js';
import { SOURCES } from './radar/profile.js';

const KEY = 'claude_seed_1';
const KEY2 = 'claude_seed_2';
const KEY3 = 'claude_seed_3';
const KEY4 = 'claude_seed_4';
const THIRD = 3; // the edition id written by seed/edition-3.json
const STEP = 40;
let done = false; // only "done" is remembered across requests, never a promise

export async function applySeed(db, given, step = STEP) {
  if (done || !db) return false;
  const list = given ?? statements;
  await ensureRadar(db);
  if (!list.length) return false; // nothing to apply yet: look again after the next deploy
  // The edition first (its rows carry their own ids), then the reading list as it stood when the edition was written.
  const all = [
    ...list,
    ...SOURCES.map((s) => ({ sql: `INSERT INTO radar_sources (name, feed_url, site_url, kind, region, weight, lens, added_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'seed') ON CONFLICT(feed_url) DO NOTHING`,
      params: [s.name, s.feed_url, s.site_url ?? null, s.kind ?? null, s.region ?? null, Number(s.weight) || 3, s.lens ?? null] })),
  ];
  let changed = await run(db, KEY, all, step);
  // Later editions follow only on the Worker's own list (a list handed in, as the tests do, is applied alone).
  if (given === undefined && second.length) changed = (await run(db, KEY2, second, step)) || changed;
  // The company reports read for /companies that bear on a trend: kept signals under the second edition, and that
  // week's weights recomputed with them (seed/reports-1.json).
  if (given === undefined && reports.length) changed = (await run(db, KEY3, reports, step)) || changed;
  if (given === undefined && third.length) {
    changed = (await run(db, KEY4, third, step)) || changed;
    changed = (await publishOnce(db, `${KEY4}_published`, THIRD)) || changed;
  }
  done = true;
  return changed;
}

/** Publishes a seeded edition the first time only: once published, a later withdrawal is Eric's to keep. */
async function publishOnce(db, key, id) {
  const row = await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(key).first();
  if (row) return false;
  const ed = await db.prepare(`SELECT status FROM radar_editions WHERE id = ?`).bind(id).first();
  if (ed?.status === 'ready') await publishEdition(db, id);
  await db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(key).run();
  return true;
}

/** Applies one list under one progress key, a step at a time; true when it changed anything. */
async function run(db, key, all, step) {
  let changed = false;
  for (;;) {
    const row = await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(key).first();
    if (row && !/^\d+$/.test(String(row.value))) return changed;
    const at = row ? Number(row.value) : 0;
    const part = all.slice(at, at + step);
    const last = at + part.length >= all.length;
    await db.batch([
      // The guard is a plain INSERT: a second run on the same step at the same moment fails on it and changes nothing.
      db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, '1', datetime('now'))`).bind(`${key}:${at}`),
      db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(key, last ? 'done' : String(at + part.length)),
      ...part.map((s) => db.prepare(s.sql).bind(...(s.params ?? []))),
      ...(last ? [db.prepare(`DELETE FROM radar_settings WHERE key LIKE ?`).bind(`${key}:%`)] : []),
    ]);
    changed = true;
  }
}
/** Tests only. */
export const forgetSeed = () => { done = false; };
