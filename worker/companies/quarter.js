// The quarter read-through: after each reporting season, one page per business unit saying what customers and
// competitors' results add up to (peer margins on each company's own metric, inventory days, capacity, pricing,
// customer demand, what it means for us). Stored in co_quarter, one row per unit and period; shown in the "Quarter"
// tab of /companies. The first one (Q3 2026) comes from the strategy team's review; later ones come from the Claude
// task as proposals of kind 'quarter'.
//
// review-q3-2026.json also carries what that review changed elsewhere: results blocks it adds, the "what it means
// for us" reading it merges into existing results, capacity moves and profile updates (as proposals the Cron applies).
import review from './review-q3-2026.json' with { type: 'json' };
import fibersReview from './review-q3-2026-fibers.json' with { type: 'json' };
import { cleanResult, ensureResults, saveResult } from './results.js';
import { ensureAnalysis } from './analysis.js';
import { UNITS } from '../radar/packs.js';
import { esc } from '../admin-kit/radar-public.js';

const DDL = `CREATE TABLE IF NOT EXISTS co_quarter (unit TEXT NOT NULL, period TEXT NOT NULL, published TEXT, data TEXT NOT NULL, added_by TEXT,
  updated_at TEXT, PRIMARY KEY (unit, period))`;
const SEED = 'co_review_1';
// The three units, and 'fibers': the bulletin for the whole Fibers business, shown when no unit is picked.
const UNIT_SLUGS = [...UNITS.map((u) => u.slug), 'fibers'];
const SEED_FIBERS = 'co_review_fibers_1';
let ready = new WeakSet();

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const list = (a, n) => (Array.isArray(a) ? a.slice(0, n) : []);
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const items = (a, n = 8) => list(a, n).map((x) => ({ lead: clip(x?.lead, 120), text: clip(x?.text, 500) })).filter((x) => x.lead || x.text);
const table = (t, rows = 12) => (t && Array.isArray(t.rows) && t.rows.length
  ? { title: clip(t.title, 120), cols: list(t.cols, 6).map((c) => clip(c, 60)), rows: list(t.rows, rows).map((r) => list(r, 6).map((c) => clip(c, 240))), note: clip(t.note, 700) || undefined }
  : null);

/** A read-through as it may be saved: known fields only, clipped. Null when unusable. */
export function cleanQuarter(q = {}) {
  const unit = UNIT_SLUGS.includes(q.unit) ? q.unit : null;
  const period = clip(q.period, 20);
  if (!unit || !/^Q[1-4] \d{4}$/.test(period)) return null;
  return {
    unit, period, published: /^\d{4}-\d{2}-\d{2}$/.test(String(q.published ?? '')) ? q.published : null,
    title: clip(q.title, 140), headline: clip(q.headline, 400),
    fit: list(q.fit, 3).map((f) => ({ label: clip(f?.label, 40), peers: clip(f?.peers, 300), fit: clip(f?.fit, 80), threat: clip(f?.threat, 300), opportunity: clip(f?.opportunity, 300), takeaway: clip(f?.takeaway, 300) })).filter((f) => f.label),
    signals: items(q.signals, 6), peers: table(q.peers),
    sections: list(q.sections, 6).map((s) => ({ title: clip(s?.title, 120), items: list(s?.items, 8).map((x) => clip(x, 500)).filter(Boolean) })).filter((s) => s.title && s.items.length),
    forUs: items(q.forUs, 6), actions: items(q.actions, 6), customers: table(q.customers), tables: list(q.tables, 4).map((t) => table(t)).filter(Boolean),
    basis: clip(q.basis, 400) || undefined,
  };
}

export const saveQuarter = (db, q, by) => db.prepare(`INSERT INTO co_quarter (unit, period, published, data, added_by, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))
  ON CONFLICT(unit, period) DO UPDATE SET published = excluded.published, data = excluded.data, added_by = excluded.added_by, updated_at = excluded.updated_at`).bind(q.unit, q.period, q.published, JSON.stringify(q), by);

/** Creates the table and loads the strategy team's Q3 2026 review once. */
export async function ensureQuarter(db) {
  if (!db || ready.has(db)) return;
  await ensureResults(db);
  await ensureAnalysis(db);
  await db.prepare(DDL).run();
  if (!(await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(SEED).first())) {
    const by = 'strategy team';
    const st = [db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(SEED)];
    for (const q of review.quarter ?? []) { const x = cleanQuarter(q); if (x) st.push(saveQuarter(db, x, by)); }
    // New results blocks: added, never over a block already there.
    for (const r of review.results ?? []) {
      const x = cleanResult(r);
      if (x) st.push(db.prepare(`INSERT INTO co_results (company_id, period, published, data, added_by, updated_at) SELECT id, ?, ?, ?, ?, datetime('now') FROM co_companies WHERE slug = ? ON CONFLICT(company_id, period) DO NOTHING`).bind(x.period, x.published, JSON.stringify(x), by, r.slug));
    }
    // Moves and profiles go through the proposals the Cron applies (and that can be undone).
    for (const m of review.moves ?? []) st.push(db.prepare(`INSERT INTO co_proposals (kind, company, data, why, added_by) VALUES ('move', ?, ?, ?, 'claude')`).bind(m.company, JSON.stringify(m), 'Strategy team Q3 2026 peer and customer review, 30 Nov 2026'));
    for (const p of review.profiles ?? []) st.push(db.prepare(`INSERT INTO co_proposals (kind, company, data, why, added_by) VALUES ('profile', ?, ?, ?, 'claude')`).bind(p.company, JSON.stringify(p), clip(p.why, 300)));
    for (let i = 0; i < st.length; i += 60) await db.batch(st.slice(i, i + 60));
    // The reading for us, merged into results already there (charts appended), keeping everything else.
    for (const m of review.merge ?? []) {
      const row = await db.prepare(`SELECT r.data FROM co_results r JOIN co_companies c ON c.id = r.company_id WHERE c.slug = ? AND r.period = ?`).bind(m.slug, m.period).first();
      const cur = row ? parse(row.data) : null;
      if (!cur) continue;
      const next = cleanResult({ ...cur, readacross: m.readacross ?? cur.readacross, charts: [...(cur.charts ?? []), ...(m.appendCharts ?? [])] });
      if (next) await saveResult(db, m.slug, next, 'strategy team').run();
    }
  }
  // The Fibers-wide bulletin for Q3 2026, written by Claude from the three unit read-throughs. Once.
  if (!(await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(SEED_FIBERS).first())) {
    const x = cleanQuarter(fibersReview);
    await db.batch([saveQuarter(db, x, 'claude'), db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(SEED_FIBERS)]);
  }
  ready.add(db);
}
/** The table alone, for the proposals path (which may run before any page has loaded the seed). */
export const ensureQuarterTable = (db) => db.prepare(DDL).run();
/** Tests only. */
export const forgetQuarter = () => { ready = new WeakSet(); };

/** The latest read-through of each unit, by unit slug (only the units asked for). */
export async function latestQuarters(db, units = UNIT_SLUGS) {
  const rows = (await db.prepare(`SELECT unit, period, data FROM co_quarter`).all().catch(() => ({ results: [] }))).results;
  const key = (p) => { const m = /^Q([1-4]) (\d{4})$/.exec(p); return m ? Number(m[2]) * 4 + Number(m[1]) : 0; };
  const out = {};
  for (const r of rows) if (units.includes(r.unit) && (!out[r.unit] || key(r.period) > key(out[r.unit].period))) out[r.unit] = parse(r.data);
  return out;
}
export const getQuarter = async (db, unit, period) => parse((await db.prepare(`SELECT data FROM co_quarter WHERE unit = ? AND period = ?`).bind(unit, period).first())?.data);

const TONE = { positive: 'pos', neutral: 'neu', negative: 'neg', 'slightly negative': 'neg', 'price positive': 'pos', relocates: 'neu' };
const cell = (c) => { const t = TONE[String(c).toLowerCase()]; return t ? `<span class="qt-tag qt-tag--${t}">${esc(c)}</span>` : esc(c); };
function htmlTable(t, cls = '') {
  if (!t) return '';
  return `<figure class="qt-fig"><figcaption class="qt-cap">${esc(t.title)}</figcaption><div class="co-scroll" tabindex="0" role="region" aria-label="${esc(t.title)}"><table class="co-table qt-table${cls}"><thead><tr>${t.cols.map((c, i) => `<th scope="col"${i ? ' class="num"' : ''}>${esc(c)}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td class="num">${cell(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>${t.note ? `<p class="rd-faint qt-note">${esc(t.note)}</p>` : ''}</figure>`;
}
const pairs = (a) => `<ul class="qt-list">${a.map((x) => `<li>${x.lead ? `<b>${esc(x.lead)}.</b> ` : ''}${esc(x.text)}</li>`).join('')}</ul>`;

/** One unit's read-through, as a board-pack page: headline, four signals, peer table, themes, what it means, actions. */
export function quarterBlock(q, unitTitle = (u) => u) {
  if (!q) return '';
  const fit = q.fit.length ? `<div class="qt-fit">${q.fit.map((f) => `<div class="qt-fit__c"><p class="qt-k">${esc(String(f.label ?? '').replace(/^Non-?wovens?$/i, 'Hygiene'))}: do peers' moves validate our strategy?</p><p class="qt-fit__v">${esc(f.fit)}</p><dl class="qt-dl"><dt>What peers are doing</dt><dd>${esc(f.peers)}</dd><dt>Key threat</dt><dd>${esc(f.threat)}</dd><dt>Opportunity</dt><dd>${esc(f.opportunity)}</dd></dl><p class="qt-take">${esc(f.takeaway)}</p></div>`).join('')}</div>` : '';
  const signals = q.signals.length ? `<ul class="qt-sig">${q.signals.map((s) => `<li><p class="qt-k">${esc(s.lead)}</p><p>${esc(s.text)}</p></li>`).join('')}</ul>` : '';
  const sections = q.sections.length ? `<div class="qt-themes">${q.sections.map((s) => `<section><h4>${esc(s.title)}</h4><ul class="qt-list">${s.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>`).join('')}</div>` : '';
  const means = q.forUs.length || q.actions.length ? `<div class="qt-two">${q.forUs.length ? `<section class="qt-box"><h4>What this means for us</h4>${pairs(q.forUs)}</section>` : ''}${q.actions.length ? `<section class="qt-box qt-box--act"><h4>Suggested management actions</h4>${pairs(q.actions)}</section>` : ''}</div>` : '';
  return `<article class="qt" aria-label="${esc(unitTitle(q.unit))}, ${esc(q.period)}"><p class="rd-kicker">${esc(unitTitle(q.unit))}, ${esc(q.period)}${q.published ? ` <span class="rd-faint">reviewed ${esc(q.published)}</span>` : ''}</p>
<h3 class="qt-h">${esc(q.headline || q.title)}</h3>${signals}${fit}${htmlTable(q.peers)}${sections}${means}${htmlTable(q.customers, ' qt-table--cust')}${q.tables.map((t) => htmlTable(t)).join('')}${q.basis ? `<p class="rs-basis">${esc(q.basis)}</p>` : ''}</article>`;
}
