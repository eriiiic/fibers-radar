// The monthly refresh of the companies dashboard, and its two links with the radar.
//
//   Radar -> dashboard   Once a month (a day set in the admin), the signals the radar kept since the last refresh are
//                        searched for the companies on the list. Each match becomes a key move on the dashboard:
//                        one Workers AI call (inside the radar's own daily budget) words them and rates the impact
//                        for us; when no AI can be used, plain rules do it and the move is marked "to watch".
//                        Moves appear at once or wait for approval, as set in the admin.
//   Dashboard -> radar   A move's source can be sent to the radar's reading queue (by hand, or automatically for
//                        high-impact moves): the radar's analyst reads the article like any other and, if it holds,
//                        keeps it as a signal on a trend. The dashboard never writes a signal itself.
//
// Settings live in radar_settings under co_refresh*. Nothing here throws on the Cron path: the outcome is kept in
// co_refresh_last and shown in /admin/companies/strategy.
import { BudgetError, callModel } from '../admin-kit/radar-ai.js';
import { parse, setRadarSetting, titleKey, urlKey } from '../admin-kit/radar-db.js';
import { REPLY_ROOM, modelSetup, openRun } from './analysis.js';
import { listCompanies } from './db.js';
import { cleanMove, ensureStrategy, insertMove } from './strategy.js';

export const REFRESH_DEFAULTS = { co_refresh: 'on', co_refresh_day: '3', co_refresh_auto: 'on', co_refresh_feed: 'on' };
const MAX_ITEMS = 12;
const LOOKBACK_DAYS = 45;
const monthOf = (d) => d.toISOString().slice(0, 7);

export async function refreshSettings(db) {
  const rows = (await db.prepare(`SELECT key, value FROM radar_settings WHERE key LIKE 'co_refresh%'`).all()).results;
  const s = { ...REFRESH_DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
  return { ...s, day: Math.min(28, Math.max(1, Number(s.co_refresh_day) || 3)), last: parse(s.co_refresh_last, null) };
}
/** Due when switched on, the day of the month is reached, and this month has not been done. */
export function refreshDue(s, now = new Date()) {
  return s.co_refresh !== 'off' && now.getUTCDate() >= s.day && s.co_refresh_month !== monthOf(now);
}
export function nextRefresh(s, now = new Date()) {
  if (s.co_refresh === 'off') return null;
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), s.day));
  if (s.co_refresh_month === monthOf(now) || now.getUTCDate() < s.day) { if (s.co_refresh_month === monthOf(now)) d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); }
  return 'at the next run (within 30 minutes)';
}

// Matching a signal to a company: the company's name as a whole word. Short names (SRF, Kao, Lear) must match case.
const SUFFIX = /\s+(group|international|industries|industrial|holding|holdings|corporation|company|and co|& co|ab|plc|inc|ltd|limited|tire and technology)\.?$/i;
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function matcher(name) {
  let n = String(name).trim();
  for (let i = 0; i < 2; i++) n = n.replace(SUFFIX, '');
  n = n.replace(/\s*\(.*\)$/, '').trim();
  if (n.length < 3) return null;
  return new RegExp(`(^|[^A-Za-z0-9])${esc(n).replace(/\\ /g, '\\s+').replace(/ /g, '\\s+')}([^A-Za-z0-9]|$)`, n.length < 6 ? '' : 'i');
}
export function matchCompany(text, companies) {
  let best = null;
  for (const c of companies) { const re = c.re ?? (c.re = matcher(c.name)); if (re && re.test(text) && (!best || c.name.length > best.name.length)) best = c; }
  return best;
}

const RULES = [['closure', /\b(clos|shut|cease|cessation|discontinu|wind down)/i], ['deal', /\b(acqui|buys?\b|merger|sells?\b|sale of|divest|takeover|joint venture)/i], ['exit', /\b(exit|withdraw|leav(e|es|ing) )/i],
  ['capacity', /\b(new plant|new line|capacity|expan|builds?\b|invest|start(s|ed)? up|commission)/i], ['pricing', /\b(price|surcharge)/i], ['cost', /\b(restructur|cost cut|savings|layoff|job cuts|impairment|covenant)/i],
  ['relocation', /\b(relocat|moves? production|shift(s|ing)? production)/i], ['pivot', /\b(pivot|turns? to|diversif|recycl)/i]];
/** The move a signal becomes when no model is asked: kind from plain rules, impact "watch". */
export function ruleMove(item) {
  const a = parse(item.analysis_json, {});
  const text = `${item.title} ${item.signal ?? ''}`;
  const kind = RULES.find(([, re]) => re.test(text))?.[0] ?? 'demand';
  return { kind, impact: 'watch', severity: 2, title: item.signal || item.title, means: a.board_implication || a.implication || a.our_angle || null };
}

/** One signal as the key moves writer reads it. */
export const moveLine = ({ it, co }) => { const a = parse(it.analysis_json, {}); return `id ${it.id} | ${co.name} (${co.role}; units: ${co.units.join(', ') || 'n/a'})\nSignal: ${it.signal || it.title}\nWhat changed: ${a.what_changed ?? ''}\nImplication noted: ${a.board_implication ?? a.implication ?? ''}`; };
/** A sample input for the key moves writer: the latest kept signals that name a listed company, taken or not. */
export async function movesSample(db) {
  const companies = (await listCompanies(db)).map((c) => ({ id: c.id, slug: c.slug, name: c.name, role: c.role, units: c.units }));
  const items = (await db.prepare(`SELECT id, url, title, signal, analysis_json FROM radar_items WHERE status = 'kept' ORDER BY collected_at DESC LIMIT 200`).all()).results;
  const picked = [];
  for (const it of items) {
    const co = matchCompany(`${it.title} ${it.signal ?? ''}`, companies);
    if (co) picked.push({ it, co });
    if (picked.length >= 3) break;
  }
  return picked.map(moveLine).join('\n\n');
}

/**
 * One refresh. `force` runs it now whatever the calendar says (the admin's button). Returns what happened; never throws.
 */
export async function refreshCompanies(env, o = {}) {
  const db = env.DB;
  const now = o.now ?? new Date();
  const out = { at: now.toISOString(), ran: false, found: 0, added: 0, ai: false, queued: 0, note: '' };
  try {
    await ensureStrategy(db);
    const s = await refreshSettings(db);
    if (!o.force && !refreshDue(s, now)) return out;
    out.ran = true;
    const companies = (await listCompanies(db)).map((c) => ({ id: c.id, slug: c.slug, name: c.name, role: c.role, units: c.units }));
    const since = new Date(now.getTime() - LOOKBACK_DAYS * 864e5).toISOString().slice(0, 19).replace('T', ' ');
    const taken = new Set((await db.prepare(`SELECT item_id FROM co_moves WHERE item_id IS NOT NULL`).all()).results.map((r) => r.item_id));
    const urls = new Set((await db.prepare(`SELECT url FROM co_moves WHERE url IS NOT NULL`).all()).results.map((r) => r.url));
    const items = (await db.prepare(`SELECT id, url, title, signal, snippet, analysis_json, published_at, collected_at FROM radar_items WHERE status = 'kept' AND collected_at >= ? AND id > ? ORDER BY collected_at DESC LIMIT 300`).bind(since, Number(s.co_refresh_since) || 0).all()).results;
    const picked = [];
    for (const it of items) {
      if (taken.has(it.id) || urls.has(it.url)) continue;
      const co = matchCompany(`${it.title} ${it.signal ?? ''}`, companies);
      if (co) picked.push({ it, co });
      if (picked.length >= MAX_ITEMS) break;
    }
    out.found = picked.length;
    const worded = new Map();
    if (picked.length && env.AI && !o.noAi) {
      try {
        const m = await modelSetup(db, 'moves');
        const user = picked.map(moveLine).join('\n\n');
        const ids = new Set(picked.map((x) => x.it.id));
        const r = await callModel(env.AI, db, { role: 'companies', ...m, user, maxTokens: REPLY_ROOM.moves,
          validate: (d) => (Array.isArray(d?.moves) && d.moves.some((m) => ids.has(m.id)) ? null : 'no move for any of the given ids') });
        for (const m of r.data.moves) if (ids.has(m.id)) worded.set(m.id, m);
        out.ai = true;
      } catch (e) {
        out.note = e instanceof BudgetError ? `AI budget: ${e.message}. Plain rules were used.` : `The model could not be used (${String(e?.message ?? e).slice(0, 140)}). Plain rules were used.`;
      }
    }
    const st = [];
    for (const { it, co } of picked) {
      const w = worded.get(it.id) ?? ruleMove(it);
      const m = cleanMove({ ...w, unit: w.unit || (co.units.length === 1 ? co.units[0] : ''), date: String(it.published_at || it.collected_at || '').slice(0, 10), url: it.url, item_id: it.id, status: s.co_refresh_auto === 'off' ? 'proposed' : 'live' });
      if (m.title) st.push(insertMove(db, co.slug, m, 'refresh'));
    }
    out.added = st.length;
    if (!o.force) st.push(db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES ('co_refresh_month', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(monthOf(now)));
    if (st.length) await db.batch(st);
    if (s.co_refresh_feed !== 'off') out.queued = await feedRadar(db);
  } catch (e) {
    out.note = `Refresh failed: ${String(e?.message ?? e).slice(0, 200)}`;
  }
  if (out.ran) {
    // The refresh opens the month's analysis run: profiles gone stale are queued for the next Cron ticks.
    const run = await openRun(db, { moves: out.added, insights: o.insights, now }).catch(() => null);
    out.queued_profiles = run?.total ?? 0;
    await setRadarSetting(db, 'co_refresh_last', JSON.stringify(out)).catch(() => {});
  }
  return out;
}

/** Puts one address in the radar's reading queue, as the admin's "Add an article" does. False if it is already there. */
export async function sendToRadar(db, url, title, note) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  const r = await db.prepare(`INSERT INTO radar_items (url, url_key, title, title_key, snippet, status, manual, reason) VALUES (?, ?, ?, ?, ?, 'shortlisted', 1, 'Sent from the companies dashboard') ON CONFLICT(url_key) DO NOTHING`)
    .bind(u.href, urlKey(u.href), String(title).slice(0, 300), titleKey(String(title)), note ? `Editor's note: ${String(note).slice(0, 300)}` : null).run();
  return Boolean(r.meta?.changes);
}
/** High-impact live moves whose source the radar has not read yet go to its queue, a few at a time. */
export async function feedRadar(db, max = 5) {
  const rows = (await db.prepare(`SELECT m.title, m.means, m.url FROM co_moves m WHERE m.status = 'live' AND m.severity = 3 AND m.url IS NOT NULL AND m.item_id IS NULL ORDER BY COALESCE(m.date, '') DESC LIMIT 40`).all()).results;
  let n = 0;
  for (const m of rows) { if (n >= max) break; if (await sendToRadar(db, m.url, m.title, m.means)) n++; }
  return n;
}
