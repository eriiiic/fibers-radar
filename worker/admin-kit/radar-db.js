// Shared radar engine (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// Each site provides ../radar/profile.js: its roles, prompts, groups, rings, settings, packs, sources and site profile.
/**
 * The radar (D50, Board Tech Radar first): D1 tables, settings and prompts. Tables are created on first use, like the rest of the site.
 *
 *   radar_sources    feeds the radar reads (seeded from sources.json; the admin adds, edits, pauses)
 *   radar_items      every item collected, with each agent's JSON output: the audit trail
 *   radar_trends     the radar itself (live trends are public once an edition is published)
 *   radar_monthly    the edition's deep dives (D66, folded into the edition by D72), one row per month, tied to its edition
 *   radar_trend_items  which signals are evidence for which trend, per edition
 *   radar_editions   the edition (monthly or weekly, filed under the ISO week it was drafted in): the view, the proposed trend changes, the review, the approval
 *   radar_calls      every model call: role, model, prompt version, tokens, neurons, time, outcome
 *   radar_runs       every run (Cron or by hand): what it did, how long, errors
 *   radar_settings   settings, prompts (prompt:<role>), models (models:<role>), lock, budget counters
 *   radar_prompt_history  every saved prompt version: draft, checked, in use (active), retired or discarded (radar-prompts.js)
 *   radar_prompt_changes  every check and every switch of version, with its figures and reason
 *   radar_robots     robots.txt per host, kept a week
 *   radar_trend_weeks  each trend's evidence, strength, momentum and ring per published week (D51)
 *   radar_focus      the big story of the week for an edition: detection, the desk's pick, the deep analysis (D51)
 *   radar_edition_versions, radar_feedback  every draft of an edition, and the editor's corrections to the agents (D67)
 */
import { CHARTER, MODELS, PROMPTS, ROLES, SETTING_DEFAULTS, SITE, SOURCES as seed } from '../radar/profile.js';
export const RADAR_SCHEMA = [
    `CREATE TABLE IF NOT EXISTS radar_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, feed_url TEXT NOT NULL UNIQUE, site_url TEXT, kind TEXT, region TEXT,
    weight INTEGER NOT NULL DEFAULT 3, lens TEXT, active INTEGER NOT NULL DEFAULT 1, every_hours INTEGER NOT NULL DEFAULT 12,
    added_by TEXT NOT NULL DEFAULT 'seed', last_fetched_at TEXT, last_status TEXT, last_error TEXT, fails INTEGER NOT NULL DEFAULT 0,
    items_total INTEGER NOT NULL DEFAULT 0, items_kept INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
    `CREATE TABLE IF NOT EXISTS radar_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, source_id INTEGER, url TEXT NOT NULL, url_key TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
    title_key TEXT, snippet TEXT, published_at TEXT, collected_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT NOT NULL DEFAULT 'new', reason TEXT, score REAL, grp TEXT, theme TEXT, scout_json TEXT, analysis_json TEXT,
    challenge_json TEXT, excerpt TEXT, signal TEXT, trend_hint TEXT, attempts INTEGER NOT NULL DEFAULT 0, manual INTEGER NOT NULL DEFAULT 0,
    edition_id INTEGER, updated_at TEXT)`,
    `CREATE INDEX IF NOT EXISTS radar_items_status ON radar_items(status, collected_at)`,
    `CREATE INDEX IF NOT EXISTS radar_items_title ON radar_items(title_key)`,
    `CREATE TABLE IF NOT EXISTS radar_trends (
    id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, ring TEXT NOT NULL, grp TEXT NOT NULL,
    horizon TEXT, shift TEXT, ${SITE.fields.why.keep} TEXT, consensus TEXT, our_view TEXT, questions TEXT, signposts TEXT, movement TEXT,
    status TEXT NOT NULL DEFAULT 'live', first_edition INTEGER, last_edition INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS radar_trend_items (trend_id INTEGER NOT NULL, item_id INTEGER NOT NULL, edition_id INTEGER, stance TEXT,
    PRIMARY KEY (trend_id, item_id))`,
    `CREATE TABLE IF NOT EXISTS radar_editions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, week TEXT NOT NULL UNIQUE, title TEXT, view TEXT, changes_json TEXT, signal_ids TEXT,
    review_json TEXT, revisions INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'drafting', error TEXT, note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT, published_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS radar_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')), run_id INTEGER, role TEXT, model TEXT,
    prompt_version INTEGER, item_id INTEGER, edition_id INTEGER, tokens_in INTEGER, tokens_out INTEGER, neurons REAL, ms INTEGER,
    ok INTEGER NOT NULL DEFAULT 1, error TEXT, output TEXT)`,
    `CREATE INDEX IF NOT EXISTS radar_calls_at ON radar_calls(at)`,
    `CREATE TABLE IF NOT EXISTS radar_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT, trigger TEXT,
    did TEXT, neurons REAL NOT NULL DEFAULT 0, errors TEXT)`,
    `CREATE TABLE IF NOT EXISTS radar_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS radar_prompt_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, version INTEGER NOT NULL, text TEXT NOT NULL, note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
    `CREATE TABLE IF NOT EXISTS radar_prompt_changes (id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, from_v INTEGER, to_v INTEGER, kind TEXT NOT NULL,
    note TEXT, metrics_json TEXT, at TEXT NOT NULL DEFAULT (datetime('now')))`,
    `CREATE TABLE IF NOT EXISTS radar_robots (host TEXT PRIMARY KEY, rules TEXT, fetched_at TEXT NOT NULL DEFAULT (datetime('now')))`,
    `CREATE TABLE IF NOT EXISTS radar_trend_weeks (trend_id INTEGER NOT NULL, edition_id INTEGER, week TEXT NOT NULL, support REAL NOT NULL DEFAULT 0,
    challenge REAL NOT NULL DEFAULT 0, net REAL NOT NULL DEFAULT 0, signals INTEGER NOT NULL DEFAULT 0, strength REAL NOT NULL DEFAULT 0, momentum TEXT, ring TEXT,
    PRIMARY KEY (trend_id, week))`,
    `CREATE TABLE IF NOT EXISTS radar_monthly (
    id INTEGER PRIMARY KEY AUTOINCREMENT, month TEXT NOT NULL UNIQUE, state TEXT NOT NULL DEFAULT 'rank', candidates_json TEXT, topics_json TEXT, dives_json TEXT,
    summary_json TEXT, review_json TEXT, revisions INTEGER NOT NULL DEFAULT 0, redo_summary INTEGER NOT NULL DEFAULT 0, fails INTEGER NOT NULL DEFAULT 0, error TEXT,
    wait_until TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT, published_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS radar_focus (
    edition_id INTEGER PRIMARY KEY, state TEXT NOT NULL DEFAULT 'detect', candidates_json TEXT, keys_json TEXT, pick_json TEXT, reading_json TEXT,
    focus_json TEXT, review_json TEXT, revisions INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, error TEXT, fails INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS radar_edition_versions (edition_id INTEGER NOT NULL, n INTEGER NOT NULL, source TEXT NOT NULL, label TEXT, title TEXT, view TEXT,
    changes_json TEXT, review_json TEXT, at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (edition_id, n))`,
    `CREATE TABLE IF NOT EXISTS radar_feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, verdict TEXT NOT NULL, note TEXT, item_id INTEGER,
    edition_id INTEGER, about TEXT, active INTEGER NOT NULL DEFAULT 1, at TEXT NOT NULL DEFAULT (datetime('now')))`,
];
/** Columns added after the first release: ALTER TABLE fails when the column exists, which is fine. */
const RADAR_COLUMNS = [`ALTER TABLE radar_trends ADD COLUMN packs TEXT`, `ALTER TABLE radar_runs ADD COLUMN stage TEXT`, `ALTER TABLE radar_runs ADD COLUMN plan TEXT`,
    `ALTER TABLE radar_sources ADD COLUMN failing_since TEXT`, `ALTER TABLE radar_sources ADD COLUMN removed_at TEXT`,
    `ALTER TABLE radar_editions ADD COLUMN undo_json TEXT`, `ALTER TABLE radar_sources ADD COLUMN rediscovered_at TEXT`,
    `ALTER TABLE radar_monthly ADD COLUMN edition_id INTEGER`,
    // Prompt versions (radar-prompts.js): a saved text is a draft until it is checked and put in use.
    `ALTER TABLE radar_prompt_history ADD COLUMN status TEXT`, `ALTER TABLE radar_prompt_history ADD COLUMN based_on INTEGER`,
    `ALTER TABLE radar_prompt_history ADD COLUMN check_json TEXT`, `ALTER TABLE radar_prompt_history ADD COLUMN checked_at TEXT`,
    `ALTER TABLE radar_prompt_history ADD COLUMN activated_at TEXT`];
const ready = new WeakSet();
/** Creates the radar tables and seeds the sources, once per Worker instance (only "done" is remembered, see db.ts). */
export async function ensureRadar(db) {
    if (ready.has(db))
        return;
    await db.batch(RADAR_SCHEMA.map((s) => db.prepare(s)));
    for (const sql of RADAR_COLUMNS)
        await db.prepare(sql).run().catch(() => { });
    const seeded = await db.prepare(`SELECT value FROM radar_settings WHERE key = 'seeded'`).first();
    if (!seeded) {
        await db.batch([
            ...seed.map((s) => db.prepare(`INSERT INTO radar_sources (name, feed_url, site_url, kind, region, weight, lens, added_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'seed')
          ON CONFLICT(feed_url) DO NOTHING`).bind(s.name, s.feed_url, s.site_url ?? null, s.kind ?? null, s.region ?? null, Number(s.weight) || 3, s.lens ?? null)),
            db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES ('seeded', '1', datetime('now')) ON CONFLICT(key) DO NOTHING`),
        ]);
    }
    ready.add(db);
}
/** All settings, with the defaults for any not saved. */
/**
 * The schedule (D70): the same on every site, so it lives in the kit. Editions monthly (or weekly) on a chosen day;
 * the scout and the analyst work only every few hours on the chosen days, never on the edition day. Collecting is free
 * (no AI) and keeps running at every Cron tick, so no item is missed.
 */
const WEEKDAY_OPTIONS = [['1', 'Monday'], ['2', 'Tuesday'], ['3', 'Wednesday'], ['4', 'Thursday'], ['5', 'Friday'], ['6', 'Saturday'], ['0', 'Sunday']];
export const SCHEDULE_SETTINGS = [
    { key: 'edition_cadence', def: 'monthly', label: 'Edition', hint: 'Monthly: one edition a month, on the week and day below. Weekly: every week on the edition day.', kind: 'select', options: [['monthly', 'Monthly'], ['weekly', 'Weekly']] },
    { key: 'edition_week', def: '1', label: 'Week of the month', hint: 'Monthly editions: with the edition day, for example the first Monday of the month.', kind: 'select', options: [['1', 'First'], ['2', 'Second'], ['3', 'Third'], ['4', 'Fourth'], ['last', 'Last']] },
    { key: 'work_days', def: '1,2,3,4,5,6,0', label: 'Scouting days', hint: 'Days the scout and the analyst work. Never on the edition day, whatever is ticked.', kind: 'days', options: WEEKDAY_OPTIONS },
    { key: 'work_every_hours', def: '6', label: 'Scout and analyse every (hours)', hint: 'On a scouting day, one work run every this many hours (6 = four a day). Collecting feeds costs no AI and goes on every 30 minutes.', kind: 'number' },
    { key: 'scout_calls_per_run', def: '2', label: 'Scout calls per work run', hint: 'Each call triages one batch of new items (about 170 neurons).', kind: 'number' },
];
export const SCHEDULE_DEFAULTS = Object.fromEntries(SCHEDULE_SETTINGS.map((d) => [d.key, d.def]));
const DEFAULTS = { ...SCHEDULE_DEFAULTS, ...SETTING_DEFAULTS };
/** The Nth (or last) given weekday of the month. */
export function nthWeekday(now, week) {
    const date = now.getUTCDate();
    if (String(week) === 'last')
        return date + 7 > new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
    return Math.ceil(date / 7) === Number(week);
}
/** The edition is drafted today (UTC): the edition weekday, and for a monthly edition the chosen week of the month. */
export function isEditionDay(s, now = new Date()) {
    if (now.getUTCDay() !== num(s, 'edition_day'))
        return false;
    return s.edition_cadence === 'weekly' || nthWeekday(now, s.edition_week ?? '1');
}
/** The scout and the analyst may work today: a ticked day that is not the edition day. */
export function isWorkDay(s, now = new Date()) {
    return String(s.work_days ?? '').split(',').includes(String(now.getUTCDay())) && !isEditionDay(s, now);
}
/** A work run is due: a work day, and `work_every_hours` since the last one. */
export function workDue(s, now = new Date()) {
    if (!isWorkDay(s, now))
        return false;
    const last = Date.parse(String(s.last_work_at ?? ''));
    // Five minutes' slack, so a run every 6 hours stays on the half-hour Cron grid.
    return !Number.isFinite(last) || now.getTime() - last >= Math.max(0.5, num(s, 'work_every_hours')) * 3600000 - 300000;
}
/** When the next edition will be drafted (its day at the edition hour), from `from` on; a week that already has an edition is skipped. */
export function nextEditionAt(s, from = new Date(), taken = new Set()) {
    const hour = num(s, 'edition_hour');
    for (let i = 0; i < 70; i++) {
        const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + i, hour));
        if (isEditionDay(s, d) && !taken.has(isoWeek(d)))
            return d;
    }
    return null;
}
/** "month" or "week": the period one edition covers. */
export const periodWord = (s) => (s.edition_cadence === 'weekly' ? 'week' : 'month');
export async function radarSettings(db) {
    const rows = (await db.prepare(`SELECT key, value FROM radar_settings`).all()).results;
    const out = { ...DEFAULTS };
    for (const r of rows)
        if (r.value != null)
            out[String(r.key)] = String(r.value);
    return out;
}
export const num = (s, key) => {
    const v = Number(s[key]);
    return Number.isFinite(v) ? v : Number(DEFAULTS[key] ?? 0);
};
export const on = (s, key) => s[key] === 'on';
export async function setRadarSetting(db, key, value) {
    if (value == null)
        await db.prepare(`DELETE FROM radar_settings WHERE key = ?`).bind(key).run();
    else
        await db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(key, value).run();
}
/** The prompts in force (saved or default) and their version numbers (0 = the built-in default). */
export async function prompts(db, s) {
    s ??= await radarSettings(db);
    const text = {};
    const models = {};
    const version = {};
    for (const r of ROLES) {
        text[r] = s[`prompt:${r}`] || PROMPTS[r];
        version[r] = Number(s[`prompt_v:${r}`] || 0);
        const m = (s[`models:${r}`] || '').split(/[\s,]+/).filter((x) => x.startsWith('@cf/') || x.startsWith('@hf/') || x.startsWith('claude-'));
        models[r] = m.length ? m : MODELS[r];
    }
    version.charter = Number(s['prompt_v:charter'] || 0);
    return { charter: s['prompt:charter'] || CHARTER, text, version, models };
}
/** Saves a prompt (role or "charter") as a new version in use at once, and keeps the history. Empty text resets to the default. The admin saves drafts instead (radar-prompts.js). */
export async function savePrompt(db, role, text, note) {
    const s = await radarSettings(db);
    const top = await db.prepare(`SELECT MAX(version) AS v FROM radar_prompt_history WHERE role = ?`).bind(role).first().catch(() => null);
    const v = Math.max(Number(s[`prompt_v:${role}`] || 0), Number(top?.v ?? 0)) + 1;
    const def = role === 'charter' ? CHARTER : PROMPTS[role];
    const value = text.trim() && text.trim() !== def.trim() ? text.replace(/\r\n/g, '\n').trim() : null;
    await db.batch([
        db.prepare(`UPDATE radar_prompt_history SET status = 'retired' WHERE role = ? AND (status = 'active' OR status IS NULL)`).bind(role),
        db.prepare(`INSERT INTO radar_prompt_history (role, version, text, note, status, activated_at) VALUES (?, ?, ?, ?, 'active', datetime('now'))`).bind(role, v, value ?? def, value ? note || null : 'Reset to the default'),
        db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(`prompt_v:${role}`, String(v)),
    ]);
    await setRadarSetting(db, `prompt:${role}`, value);
    return v;
}
/** Neurons used today (UTC), from the call log. */
export async function neuronsToday(db) {
    const r = await db.prepare(`SELECT COALESCE(SUM(neurons), 0) AS n FROM radar_calls WHERE at >= date('now')`).first();
    return Number(r?.n ?? 0);
}
/** A run lock, so a Cron run and a run started by hand never overlap. Expires by itself after `seconds`. */
export async function takeLock(db, seconds = 600) {
    const r = await db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES ('lock', datetime('now', ?), datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at WHERE radar_settings.value IS NULL OR radar_settings.value < datetime('now')`)
        .bind(`+${seconds} seconds`).run();
    return r.meta.changes > 0;
}
export const releaseLock = (db) => db.prepare(`UPDATE radar_settings SET value = NULL WHERE key = 'lock'`).run();
/** Lower case, letters and digits only: the same story told by two feeds dedupes on this. */
export const titleKey = (t) => t.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(the|a|an|and|of|to|in|on|for|is|are)\b/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
/** A URL without tracking parameters, fragment, trailing slash or "www.", for dedupe. */
export function urlKey(u) {
    try {
        const x = new URL(u);
        x.hash = '';
        for (const k of [...x.searchParams.keys()])
            if (/^(utm_|ref$|ref_|source$|mc_|fbclid|gclid|cmpid|ito|smid)/i.test(k))
                x.searchParams.delete(k);
        return (x.host.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '') + (x.search || '')).toLowerCase().slice(0, 500);
    }
    catch {
        return u.toLowerCase().slice(0, 500);
    }
}
export const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'trend';
/** ISO week, e.g. "2026-W47". */
export function isoWeek(d = new Date()) {
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y = t.getUTCFullYear();
    const w = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
    return `${y}-W${String(w).padStart(2, '0')}`;
}
export const parse = (s, fallback) => {
    if (typeof s !== 'string' || !s)
        return fallback;
    try {
        return JSON.parse(s);
    }
    catch {
        return fallback;
    }
};
