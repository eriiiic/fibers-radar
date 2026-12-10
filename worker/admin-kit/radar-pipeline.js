// Shared radar engine (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// Each site provides ../radar/profile.js: its roles, prompts, groups, rings, settings, packs, sources and site profile.
/**
 * The radar (D50, Board Tech Radar first): the pipeline. One small run every 30 minutes (Cron), sized for the Workers Free plan
 * (10 ms CPU, 50 outside calls per run, 10,000 neurons a day). Each run does, in order, what is due:
 *
 *   1. Edition (weekly)  strategist drafts the edition from the kept signals; the reviewer checks it; the strategist
 *                         revises until it passes or the loop limit is reached. Then it waits for approval in /admin.
 *   2. Collect           reads the sources that are due; dedupes by address and by title; drops obvious noise by pattern.
 *   3. Scout             one batch of new items: noise or not, relevance, durability, novelty; the best are shortlisted.
 *   4. Analyse           for a couple of shortlisted items: the analyst makes the case, the challenger tries to kill it,
 *                         and the quotes are checked against the article text in code. Survivors become kept signals.
 *
 * Item statuses: new, dup, noise, low, shortlisted, kept, dropped, expired, error.
 * Edition statuses: drafting, reviewing, revising, ready (waiting for approval), published, discarded, failed.
 */
import { aiBlockedUntil, BudgetError, callModel } from './radar-ai.js';
import { GROUPS, RINGS, SITE, PACK_SLUGS, RADAR_PACKS } from '../radar/profile.js';
import * as PROFILE from '../radar/profile.js';
import { ensureRadar, isEditionDay, isoWeek, num, on, parse, periodWord, prompts, radarSettings, releaseLock, setRadarSetting, slugify, takeLock, titleKey, urlKey, workDue } from './radar-db.js';
import { discoverFeed, fetchFeed, mayHaveMoved, readArticle } from './radar-feeds.js';
import { guardTrends, liveTrends, recordWeek } from './radar-momentum.js';
import { signalConfidence } from './radar-confidence.js';
import { monthlyPending, monthlyStep } from './radar-monthly.js';
import { refreshPending, refreshStep } from './radar-librarian.js';
import { corrections, reviewVersion, saveVersion } from './radar-editorial.js';
import { FOCUS_PENDING, focusStep, publishedFocus } from './radar-story.js';
const WHY = SITE.fields.why.keep;
const IMP = SITE.fields.implication.keep;
/** Titles that are almost always news-cycle noise for this site's readers (SITE.noise): dropped before any model sees them. */
export const NOISE = SITE.noise;
const SCOUT_SCHEMA = {
    type: 'object',
    properties: {
        items: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    id: { type: 'integer' }, noise: { type: 'boolean' }, relevance: { type: 'number' }, durability: { type: 'number' }, novelty: { type: 'number' },
                    group: { type: 'string', enum: Object.keys(GROUPS) }, theme: { type: 'string' }, why: { type: 'string' },
                },
                required: ['id', 'noise', 'relevance', 'durability', 'novelty', 'group', 'theme', 'why'],
            },
        },
    },
    required: ['items'],
};
const ANALYST_SCHEMA = {
    type: 'object',
    properties: {
        keep: { type: 'boolean' }, signal: { type: 'string' }, what_changed: { type: 'string' },
        evidence: { type: 'array', items: { type: 'object', properties: { claim: { type: 'string' }, quote: { type: 'string' } }, required: ['claim', 'quote'] } },
        durability: { type: 'number' }, durability_why: { type: 'string' }, consensus: { type: 'string' }, our_angle: { type: 'string' },
        [SITE.fields.implication.ask]: { type: 'string' }, question: { type: 'string' }, group: { type: 'string', enum: Object.keys(GROUPS) },
        trend: { type: 'string' }, new_trend_name: { type: 'string' }, stance: { type: 'string', enum: ['supports', 'challenges'] },
        ...(SITE.technologyTest ? { technology: { type: 'string' } } : {}), confidence: { type: 'string', enum: ['low', 'moderate', 'high'] }, confidence_why: { type: 'string' },
    },
    required: ['keep', 'signal', 'what_changed', 'evidence', 'durability', 'consensus', 'our_angle', SITE.fields.implication.ask, 'question', 'group', 'trend', 'stance', ...(SITE.technologyTest ? ['technology'] : [])],
};
const CHALLENGER_SCHEMA = {
    type: 'object',
    properties: {
        verdict: { type: 'string', enum: ['keep', 'drop'] }, confidence: { type: 'number' },
        issues: { type: 'array', items: { type: 'string' } }, failed_quotes: { type: 'array', items: { type: 'string' } },
        sharper_angle: { type: 'string' }, reason: { type: 'string' },
    },
    required: ['verdict', 'confidence', 'issues', 'reason'],
};
const TREND_CHANGE = {
    type: 'object',
    properties: {
        action: { type: 'string', enum: ['create', 'update', 'move', 'retire', 'keep'] }, slug: { type: 'string' }, name: { type: 'string' },
        ring: { type: 'string', enum: Object.keys(RINGS) }, group: { type: 'string', enum: Object.keys(GROUPS) }, horizon: { type: 'string' },
        movement: { type: 'string', enum: ['new', 'in', 'out', 'steady'] }, shift: { type: 'string' }, [SITE.fields.why.ask]: { type: 'string' },
        consensus: { type: 'string' }, our_view: { type: 'string' }, questions: { type: 'array', items: { type: 'string' } },
        signposts: { type: 'array', items: { type: 'string' } }, signal_ids: { type: 'array', items: { type: 'integer' } },
        challenge_ids: { type: 'array', items: { type: 'integer' } }, packs: { type: 'array', items: { type: 'string' } }, rationale: { type: 'string' },
    },
    required: ['action', 'slug', 'name', 'ring', 'group', 'rationale'],
};
/** A new title and weekly view only, for "Rewrite the weekly view" (D67). */
export const VIEW_SCHEMA = { type: 'object', properties: { title: { type: 'string' }, view: { type: 'string' } }, required: ['title', 'view'] };
export const STRATEGIST_SCHEMA = {
    type: 'object',
    properties: {
        title: { type: 'string' }, view: { type: 'string' },
        patterns: { type: 'array', items: { type: 'object', properties: { pattern: { type: 'string' }, signal_ids: { type: 'array', items: { type: 'integer' } }, implication: { type: 'string' } }, required: ['pattern', 'signal_ids', 'implication'] } },
        trends: { type: 'array', items: TREND_CHANGE },
    },
    required: ['title', 'view', 'patterns', 'trends'],
};
const REVIEWER_SCHEMA = {
    type: 'object',
    properties: {
        pass: { type: 'boolean' }, score: { type: 'number' },
        issues: { type: 'array', items: { type: 'object', properties: { where: { type: 'string' }, problem: { type: 'string' }, fix: { type: 'string' } }, required: ['where', 'problem', 'fix'] } },
        summary: { type: 'string' },
    },
    required: ['pass', 'score', 'issues', 'summary'],
};
const sys = (c, role) => `${c.p.charter}\n\n${c.p.text[role]}${c.fixes?.[role] ? `\n\n${c.fixes[role]}` : ''}\n\nReply with one JSON object that follows the schema. No prose outside it.`;
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const norm = (s) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^a-z0-9'" ]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Why the lock is taken: the open run, if any (15 minutes at most, like /admin/radar/progress), and when the lock frees. */
export async function lockHolder(db) {
    const [r, lock] = await Promise.all([
        db.prepare(`SELECT id, trigger, stage, started_at FROM radar_runs WHERE finished_at IS NULL AND started_at > datetime('now', '-15 minutes') ORDER BY id DESC LIMIT 1`).first(),
        db.prepare(`SELECT value FROM radar_settings WHERE key = 'lock' AND value > datetime('now')`).first(),
    ]);
    return { busy: r ? { id: Number(r.id), trigger: String(r.trigger), stage: String(r.stage ?? ''), startedAt: String(r.started_at) } : null, lockUntil: lock?.value ? String(lock.value) : null };
}
/**
 * POST /admin/radar/stop: closes every open run ("Stopped by hand") and frees the lock. A run still working notices
 * before its next step and ends there (stepStopped); a run Cloudflare already ended is simply closed. Returns the runs closed.
 */
export async function stopRuns(db) {
    const open = await db.prepare(`SELECT id FROM radar_runs WHERE finished_at IS NULL`).all();
    await db.batch([
        db.prepare(`UPDATE radar_runs SET finished_at = datetime('now'), stage = 'done', did = COALESCE(did, 'Nothing done'), errors = COALESCE(errors || char(10), '') || 'Stopped by hand' WHERE finished_at IS NULL`),
        db.prepare(`UPDATE radar_settings SET value = NULL WHERE key = 'lock'`),
    ]);
    return open.results.map((r) => Number(r.id));
}
/**
 * One run. `only` limits it to one step (the admin's buttons); `forceEdition` drafts this week's edition now;
 * `baseline` (only while the radar has no live trend) drafts the first edition from whatever signals are kept, to seed the radar.
 * Never throws: errors are kept on the run row.
 */
export async function runRadar(env, trigger, o = {}) {
    const db = env.DB;
    if (!db)
        return { runId: 0, did: [], errors: ['No D1 database'], neurons: 0, skipped: 'no database' };
    await ensureRadar(db);
    const s = await radarSettings(db);
    if (trigger === 'cron' && !on(s, 'enabled'))
        return { runId: 0, did: [], errors: [], neurons: 0, skipped: 'scheduled runs are off' };
    if (!(await takeLock(db)))
        return { runId: 0, did: [], errors: [], neurons: 0, skipped: 'another run is in progress', ...(await lockHolder(db).catch(() => ({ busy: null, lockUntil: null }))) };
    // The steps this run will take, in order, so the admin can show its progress while it runs.
    // The monthly source refresh (D58) joins the plan only on its day (or while one is under way, or when forced from /admin).
    const refresh = (!o.only || o.only === 'sources') && (await refreshPending(db, s, o.only === 'sources').catch(() => false));
    // While Cloudflare refuses AI calls for the account (D62), only the steps without a model run: tidy and collect.
    const blocked = await aiBlockedUntil(db);
    const ai = (step) => !blocked || step === 'collect' || step === 'tidy';
    // The edition's deep dives (D66, D72) join the plan after an edition is published, until they are written; never while an edition waits for its reserve.
    const reserve = await editionReserve(db, s);
    const monthly = (o.only === 'monthly' || (!o.only && !reserve)) && (await monthlyPending(db, s, o.only === 'monthly').catch(() => false));
    // The schedule (D70): a scheduled run scouts and analyses only when a work run is due (every few hours on a scouting
    // day, never on the edition day); otherwise it only collects, which costs no AI. A run started by hand always works.
    const work = trigger !== 'cron' || workDue(s);
    const plan = (o.only ? [o.only] : ['tidy', 'edition', ...(monthly ? ['monthly'] : []), ...(refresh ? ['sources'] : []), 'collect', ...(work ? ['scout', 'analyse'] : [])]).filter(ai);
    const run = await db.prepare(`INSERT INTO radar_runs (trigger, plan) VALUES (?, ?) RETURNING id`).bind(trigger, plan.join(',')).first();
    const c = { db, env, ai: env.AI, s, p: await prompts(db, s), runId: Number(run?.id), did: [], errors: [], budget: num(s, 'daily_neurons'), reserve, fixes: await corrections(db) };
    let stopped = false;
    const step = async (name, fn) => {
        // Stopped by hand (POST /admin/radar/stop) while the previous step ran: end here, and leave the lock alone (it was freed).
        if (stopped || (await db.prepare(`SELECT finished_at FROM radar_runs WHERE id = ?`).bind(c.runId).first().catch(() => null))?.finished_at) {
            stopped = true;
            return;
        }
        await db.prepare(`UPDATE radar_runs SET stage = ?, did = ? WHERE id = ?`).bind(name, c.did.join('\n') || null, c.runId).run().catch(() => { });
        try {
            await fn();
        }
        catch (e) {
            c.errors.push(`${name}: ${e instanceof BudgetError ? e.message : String(e).slice(0, 300)}`);
        }
    };
    let n = 0;
    if (blocked)
        c.errors.push(`AI paused: the account's daily AI allowance is spent, no AI calls until ${blocked} UTC`);
    try {
        if (!o.only)
            await step('tidy', () => tidy(c));
        const before = c.did.length;
        if (ai('edition') && (!o.only || o.only === 'edition'))
            await step('edition', () => editionStep(c, !!o.forceEdition || !!o.baseline, !!o.baseline));
        // An edition step is heavy (long model calls): it gets the run to itself.
        let editionWorked = c.did.length > before && !o.only;
        // A monthly bulletin step is a long model call too: it gets the run to itself.
        if (monthly && !editionWorked && ai('monthly')) {
            const b = c.did.length;
            await step('monthly', async () => { await monthlyStep({ ...c, sys: (role) => sys(c, role) }, { force: o.only === 'monthly' }); });
            if (c.did.length > b && !o.only)
                editionWorked = true;
        }
        // A refresh stage fetches several sites: it too gets the run to itself.
        if (refresh && !editionWorked && ai('sources')) {
            const b = c.did.length;
            await step('sources', () => refreshStep(c, o.only === 'sources'));
            if (c.did.length > b && !o.only)
                editionWorked = true;
        }
        if (!editionWorked && (!o.only || o.only === 'collect'))
            await step('collect', () => collect(c));
        const working = work && !editionWorked && (ai('scout') || ai('analyse')) && (!o.only || o.only === 'scout' || o.only === 'analyse');
        if (working && trigger === 'cron')
            await setRadarSetting(db, 'last_work_at', new Date().toISOString()).catch(() => { });
        // A work run triages up to `scout_calls_per_run` batches (the admin's Scout button: one).
        if (working && ai('scout') && (!o.only || o.only === 'scout'))
            await step('scout', async () => {
                for (let i = 0, max = o.only ? 1 : Math.max(1, num(s, 'scout_calls_per_run')); i < max; i++)
                    if (!(await scout(c)))
                        break;
            });
        if (working && ai('analyse') && (!o.only || o.only === 'analyse'))
            await step('analyse', () => analyse(c));
    }
    finally {
        // Each statement on its own, so the lock is released whatever fails.
        try {
            const used = await db.prepare(`SELECT COALESCE(SUM(neurons), 0) AS n FROM radar_calls WHERE run_id = ?`).bind(c.runId).first();
            n = Number(used?.n ?? 0);
        }
        catch { /* keep 0 */ }
        if (stopped)
            c.errors.push('Stopped by hand');
        try {
            await db.prepare(`UPDATE radar_runs SET finished_at = COALESCE(finished_at, datetime('now')), stage = 'done', did = ?, errors = ?, neurons = ? WHERE id = ?`)
                .bind(c.did.join('\n') || 'Nothing due', c.errors.join('\n') || null, n, c.runId).run();
        }
        catch { /* the lock matters more */ }
        // A stopped run's lock was freed by hand and may already belong to the next run.
        if (!stopped)
            await releaseLock(db).catch(() => { });
    }
    return { runId: c.runId, did: c.did, errors: c.errors, neurons: n };
}
// 2. Collect ------------------------------------------------------------------------------------------------------
/** Feed errors after which the source is read as a page instead: a web page where a feed was expected, a refusal, a server error. */
export const pageFallback = (e) => /Not an RSS|HTTP (401|403|429|5\d\d)|Too many redirects|timed? ?out|abort/i.test(String(e ?? ''));
async function collect(c) {
    const { db } = c;
    const due = (await db.prepare(`SELECT * FROM radar_sources WHERE active = 1
      AND (last_fetched_at IS NULL OR last_fetched_at < datetime('now', '-' || every_hours || ' hours'))
      ORDER BY last_fetched_at IS NOT NULL, last_fetched_at, weight DESC LIMIT ?`).bind(Math.max(1, num(c.s, 'sources_per_run'))).all()).results;
    if (!due.length)
        return;
    const maxAge = Date.now() - num(c.s, 'max_age_days') * 86400000;
    let added = 0, noise = 0, dups = 0;
    for (const src of due) {
        let r = await fetchFeed(String(src.feed_url));
        // A feed that moved is found again on its site, at most once a day per source (D63).
        if (!r.ok && mayHaveMoved(r.error) && src.site_url && (!src.rediscovered_at || Date.parse(String(src.rediscovered_at) + 'Z') < Date.now() - 86400000)) {
            await db.prepare(`UPDATE radar_sources SET rediscovered_at = datetime('now') WHERE id = ?`).bind(src.id).run();
            const d = await discoverFeed(String(src.site_url));
            if (d.feed && d.feed !== src.feed_url) {
                const again = await fetchFeed(d.feed);
                const taken = again.ok && (await db.prepare(`SELECT 1 FROM radar_sources WHERE feed_url = ? AND id != ?`).bind(d.feed, src.id).first());
                if (again.ok && !taken) {
                    await db.prepare(`UPDATE radar_sources SET feed_url = ? WHERE id = ?`).bind(d.feed, src.id).run();
                    c.did.push(`Feed moved: ${src.name} now read from ${d.feed} (was ${src.feed_url})`);
                    r = again;
                }
            }
        }
        // A site with no feed, or one that refuses automated feed readers, is read as a web page when the site's profile
        // brings a page reader (readSourcePage: the links of its news listing become items). Not for a feed that is gone.
        if (!r.ok && typeof PROFILE.readSourcePage === 'function' && pageFallback(r.error)) {
            const p = await PROFILE.readSourcePage(c.env, src).catch((e) => ({ ok: false, items: [], error: String(e).slice(0, 160) }));
            r = p.ok ? p : { ...r, error: `${r.error}; read as a page: ${p.error || 'nothing found'}` };
        }
        if (!r.ok) {
            await db.prepare(`UPDATE radar_sources SET last_fetched_at = datetime('now'), last_status = 'error', last_error = ?, fails = fails + 1,
          failing_since = COALESCE(failing_since, datetime('now')) WHERE id = ?`).bind(r.error ?? 'error', src.id).run();
            c.errors.push(`collect: ${src.name}: ${r.error}`);
            continue;
        }
        const fresh = r.items.filter((i) => !i.published || Date.parse(i.published + 'Z') >= maxAge);
        const stmts = [];
        for (const it of fresh) {
            const tk = titleKey(it.title);
            const isNoise = NOISE.test(it.title);
            stmts.push(db.prepare(`INSERT INTO radar_items (source_id, url, url_key, title, title_key, snippet, published_at, status, reason)
          SELECT ?, ?, ?, ?, ?, ?, ?,
            CASE WHEN ? THEN 'noise' WHEN EXISTS (SELECT 1 FROM radar_items WHERE title_key = ? AND collected_at > datetime('now', '-21 days')) THEN 'dup' ELSE 'new' END,
            CASE WHEN ? THEN 'Title matches a noise pattern' WHEN EXISTS (SELECT 1 FROM radar_items WHERE title_key = ? AND collected_at > datetime('now', '-21 days')) THEN 'Same story already collected' ELSE NULL END
          WHERE NOT EXISTS (SELECT 1 FROM radar_items WHERE url_key = ?)`)
                .bind(src.id, it.url, urlKey(it.url), it.title, tk, it.snippet, it.published, isNoise ? 1 : 0, tk, isNoise ? 1 : 0, tk, urlKey(it.url)));
        }
        const res = (stmts.length ? await db.batch(stmts) : []);
        const n = Array.isArray(res) ? res.reduce((a, x) => a + Number(x?.meta?.changes ?? 0), 0) : 0;
        added += n;
        await db.prepare(`UPDATE radar_sources SET last_fetched_at = datetime('now'), last_status = 'ok', last_error = NULL, fails = 0, failing_since = NULL, items_total = items_total + ? WHERE id = ?`).bind(n, src.id).run();
    }
    const counts = await db.prepare(`SELECT SUM(status = 'noise') AS noise, SUM(status = 'dup') AS dups FROM radar_items WHERE collected_at > datetime('now', '-2 minutes')`).first();
    noise = Number(counts?.noise ?? 0);
    dups = Number(counts?.dups ?? 0);
    c.did.push(`Collected ${due.length} source${due.length === 1 ? '' : 's'}: ${added} new item${added === 1 ? '' : 's'} (${noise} noise by pattern, ${dups} duplicates)`);
}
// 3. Scout --------------------------------------------------------------------------------------------------------
/** One item as the scout sees it. */
export const scoutLine = (r) => ({ id: r.id, source: r.source ?? 'Added by hand', kind: r.kind ?? '', date: String(r.published_at ?? '').slice(0, 10), title: clip(r.title, 200), snippet: clip(r.snippet, 320) });
/** The scout's score: durability counts most (the radar is about long-term shifts); a strong source adds a little, a weak one takes a little. */
export function scoutScore(x, weight) {
    const v = (k) => Math.max(0, Math.min(10, Number(x[k]) || 0));
    return Math.round((0.3 * v('relevance') + 0.45 * v('durability') + 0.25 * v('novelty') + (Number(weight ?? 3) - 3) * 0.3) * 10) / 10;
}
/** One scout call on a batch of items (scoutLine), with the prompts in c.p. o.test logs it as a test call. */
export function scoutCall(c, list, o = {}) {
    return callModel(c.ai, c.db, {
        role: 'scout', models: c.p.models.scout, system: sys(c, 'scout'), promptVersion: c.p.version.scout, runId: c.runId, budget: c.budget, reserve: c.reserve, test: o.test,
        user: `ITEMS (${list.length}):\n${JSON.stringify(list)}\n\nReturn one entry per item, with the same id.`, schema: SCOUT_SCHEMA, maxTokens: 6000,
        validate: (d) => (Array.isArray(d?.items) && d.items.length >= Math.ceil(list.length / 2) ? null : `verdicts for ${Array.isArray(d?.items) ? d.items.length : 0} of ${list.length} items`),
    });
}
async function scout(c) {
    const { db } = c;
    const rows = (await db.prepare(`SELECT i.id, i.title, i.snippet, i.published_at, s.name AS source, s.kind, s.weight, s.lens FROM radar_items i
      LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.status = 'new' ORDER BY i.manual DESC, s.weight DESC, i.collected_at LIMIT ?`)
        .bind(Math.min(40, Math.max(1, num(c.s, 'scout_batch')))).all()).results;
    if (!rows.length)
        return 0;
    const list = rows.map(scoutLine);
    let out;
    try {
        out = await scoutCall(c, list);
    }
    catch (e) {
        // A batch no model can score must not be retried for ever: count the attempt on each item.
        if (!(e instanceof BudgetError))
            await db.batch(rows.map((r) => db.prepare(`UPDATE radar_items SET attempts = attempts + 1,
        status = CASE WHEN attempts + 1 >= 3 THEN 'error' ELSE status END, reason = CASE WHEN attempts + 1 >= 3 THEN 'The scout could not score it' ELSE reason END WHERE id = ?`).bind(r.id)));
        throw e;
    }
    const byId = new Map((out.data.items ?? []).map((x) => [Number(x.id), x]));
    const threshold = num(c.s, 'scout_threshold');
    let short = 0, noise = 0, low = 0;
    const stmts = [];
    for (const r of rows) {
        const x = byId.get(Number(r.id));
        if (!x) {
            stmts.push(db.prepare(`UPDATE radar_items SET attempts = attempts + 1, status = CASE WHEN attempts + 1 >= 3 THEN 'error' ELSE status END,
          reason = 'Scout gave no verdict', updated_at = datetime('now') WHERE id = ?`).bind(r.id));
            continue;
        }
        const score = scoutScore(x, r.weight);
        const status = x.noise ? 'noise' : score >= threshold ? 'shortlisted' : 'low';
        if (status === 'shortlisted')
            short++;
        else if (status === 'noise')
            noise++;
        else
            low++;
        stmts.push(db.prepare(`UPDATE radar_items SET status = ?, score = ?, grp = ?, theme = ?, reason = ?, scout_json = ?, updated_at = datetime('now') WHERE id = ?`)
            .bind(status, score, GROUPS[x.group] ? x.group : null, clip(x.theme, 80), clip(x.why, 200), JSON.stringify(x).slice(0, 2000), r.id));
    }
    await db.batch(stmts);
    c.did.push(`Scouted ${rows.length} items: ${short} shortlisted, ${noise} noise, ${low} below the pass mark (${out.model.split('/').pop()})`);
    return rows.length;
}
// 4. Analyse ------------------------------------------------------------------------------------------------------
/** Quotes the analyst says come from the source, checked in code: a quote not found in the text does not count. */
export function checkQuotes(evidence, source) {
    const hay = norm(source);
    const ok = [], failed = [];
    for (const e of evidence ?? []) {
        const q = norm(String(e?.quote ?? ''));
        if (q.length >= 12 && hay.includes(q))
            ok.push(e);
        else if (q)
            failed.push(String(e.quote).slice(0, 200));
    }
    return { ok, failed };
}
async function trendNames(db) {
    return (await db.prepare(`SELECT slug, name, ring, grp, shift FROM radar_trends WHERE status = 'live' ORDER BY ring, name`).all()).results;
}
const itemHead = (item) => `SOURCE: ${item.source ?? 'Added by hand'} (${item.kind ?? 'unknown kind'})\nDATE: ${String(item.published_at ?? '').slice(0, 10) || 'unknown'}\nTITLE: ${item.title}\nURL: ${item.url}\nSCOUT THEME: ${item.theme ?? ''}`;
function challengeCall(c, item, head, analystCase, quotesFailed, note, source, o = {}) {
    return callModel(c.ai, c.db, {
        role: 'challenger', models: c.p.models.challenger, system: sys(c, 'challenger'), promptVersion: c.p.version.challenger, runId: c.runId, itemId: Number(item.id), budget: c.budget, reserve: c.reserve, test: o.test,
        user: challengerUser(head, analystCase, quotesFailed, note, source),
        schema: CHALLENGER_SCHEMA, maxTokens: 2500,
        validate: (d) => (d?.verdict === 'keep' || d?.verdict === 'drop' ? null : 'no verdict'),
    });
}
const trendLines = (trends) => (trends.length ? trends.map((t) => `- ${t.slug}: ${t.name} (${t.ring}) ${clip(t.shift, 140)}`).join('\n') : '(The radar has no trends yet: use "new".)');
const analystUser = (head, trendList, note, source) => `${head}\n\nTRENDS ON THE RADAR:\n${trendList}\n\nSOURCE TEXT (${note}):\n${source}`;
const challengerUser = (head, analystCase, quotesFailed, note, source) => `${head}\n\nANALYST'S CASE:\n${JSON.stringify(analystCase)}\n\nQUOTES THAT WERE NOT FOUND IN THE SOURCE: ${JSON.stringify(quotesFailed)}\n\nSOURCE TEXT (${note}):\n${source}`;
/**
 * A real input for one agent, built from the latest stored items the way a run builds it, for "Test on a sample" in
 * the admin. Empty when this agent's input cannot be rebuilt from stored data (the admin then asks for one).
 */
export async function sampleInput(db, role) {
    const stored = (item) => { const text = String(item.excerpt ?? ''); return { note: text ? 'stored article text' : 'feed snippet only', source: text.length >= 400 ? text : `${item.title}. ${item.snippet ?? ''}` }; };
    if (role === 'scout') {
        const rows = (await db.prepare(`SELECT i.id, i.title, i.snippet, i.published_at, s.name AS source, s.kind FROM radar_items i LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.scout_json IS NOT NULL ORDER BY i.id DESC LIMIT 6`).all()).results;
        return rows.length ? `ITEMS (${rows.length}):\n${JSON.stringify(rows.map(scoutLine))}\n\nReturn one entry per item, with the same id.` : '';
    }
    if (role === 'analyst' || role === 'charter') {
        const item = await db.prepare(`SELECT i.*, s.name AS source, s.kind FROM radar_items i LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.analysis_json IS NOT NULL ORDER BY i.id DESC LIMIT 1`).first();
        if (!item) return '';
        const { note, source } = stored(item);
        return analystUser(itemHead(item), trendLines(await trendNames(db)), note, source);
    }
    if (role === 'challenger') {
        const item = await db.prepare(`SELECT i.*, s.name AS source, s.kind FROM radar_items i LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.challenge_json IS NOT NULL AND i.analysis_json IS NOT NULL ORDER BY i.id DESC LIMIT 1`).first();
        if (!item) return '';
        const { note, source } = stored(item);
        let a = {};
        try { a = JSON.parse(String(item.analysis_json)); } catch { /* none */ }
        const { quotes_failed: failed, confidence_why: _w, source_note: _n, ...kase } = a;
        return challengerUser(itemHead(item), kase, failed ?? [], note, source);
    }
    return '';
}
/** The challenger alone on an item the analyst already kept (its stored analysis), with the prompts in c.p. Used by the prompt check. */
export function challengeItem(c, item, analysis, o = {}) {
    const text = String(item.excerpt ?? '');
    const note = text ? 'stored article text' : 'feed snippet only';
    const source = text.length >= 400 ? text : `${item.title}. ${item.snippet ?? ''}`;
    const { quotes_failed: failed, confidence_why: _w, source_note: _n, ...kase } = analysis ?? {};
    return challengeCall(c, item, itemHead(item), kase, failed ?? [], note, source, o);
}
export async function analyseItem(c, item, o = {}) {
    const { db } = c;
    let text = String(item.excerpt ?? '');
    let note = 'feed snippet only';
    if (!text && on(c.s, 'fetch_articles')) {
        const a = await readArticle(db, String(item.url));
        text = a.text;
        note = a.note;
    }
    const source = text.length >= 400 ? text : `${item.title}. ${item.snippet ?? ''}`;
    const trends = await trendNames(db);
    const head = itemHead(item);
    const trendList = trendLines(trends);
    const a = await callModel(c.ai, db, {
        role: 'analyst', models: c.p.models.analyst, system: sys(c, 'analyst'), promptVersion: c.p.version.analyst, runId: c.runId, itemId: Number(item.id), budget: c.budget, reserve: c.reserve, test: o.test,
        user: analystUser(head, trendList, note, source), schema: ANALYST_SCHEMA, maxTokens: 4000,
        validate: (d) => (typeof d?.keep === 'boolean' && d.signal ? null : 'no verdict or signal'),
    });
    // The model's name for the implication is stored under the site's own name (FactoryHelm asks for "implication").
    if (a.data[IMP] == null && a.data[SITE.fields.implication.ask] != null)
        a.data[IMP] = a.data[SITE.fields.implication.ask];
    // A technology radar (D62): a signal the analyst says no technology drives is dropped whatever its verdict.
    if (SITE.technologyTest && a.data.keep && typeof a.data.technology === 'string' && /^\s*(none|n\/a|no technology)?\s*\.?\s*$/i.test(a.data.technology)) {
        a.data.keep = false;
        a.data.durability_why = 'No technology drives this shift';
    }
    const quotes = checkQuotes(a.data.evidence, source);
    let challenge = null;
    let verdict = a.data.keep ? 'kept' : 'dropped';
    let reason = a.data.keep ? '' : `Analyst: ${clip(a.data.durability_why || 'not a durable signal', 200)}`;
    if (a.data.keep && !quotes.ok.length && text.length >= 400) {
        verdict = 'dropped';
        reason = 'None of the analyst\'s quotes is in the article text';
    }
    if (o.only === 'analyst')
        return { verdict, reason, analysis: { ...a.data, evidence: quotes.ok, quotes_failed: quotes.failed }, challenge: null, excerpt: text.slice(0, 6000), models: [a.model], neurons: a.neurons };
    if (verdict === 'kept') {
        const ch = await challengeCall(c, item, head, { ...a.data, evidence: quotes.ok }, quotes.failed, note, source, o);
        challenge = ch.data;
        if (ch.data.verdict === 'drop') {
            verdict = 'dropped';
            reason = `Challenger: ${clip(ch.data.reason, 200)}`;
        }
        else
            reason = `Kept: ${clip(ch.data.reason, 200)}`;
    }
    // Confidence (D65): the analyst's level, capped by what one article can show.
    const conf = signalConfidence({ said: a.data.confidence, saidWhy: a.data.confidence_why, kind: item.kind, quotes: quotes.ok.length, issues: Array.isArray(challenge?.issues) ? challenge.issues.length : 0 });
    const analysis = { ...a.data, confidence: conf.level, confidence_why: conf.why, evidence: quotes.ok, quotes_failed: quotes.failed, source_note: note, our_angle: challenge?.sharper_angle ? challenge.sharper_angle : a.data.our_angle };
    return { verdict, reason, analysis, challenge, excerpt: text.slice(0, 6000), models: [a.model, challenge ? 'challenger' : ''] };
}
async function analyse(c) {
    const { db } = c;
    const rows = (await db.prepare(`SELECT i.*, s.name AS source, s.kind FROM radar_items i LEFT JOIN radar_sources s ON s.id = i.source_id
      WHERE i.status = 'shortlisted' AND i.attempts < 3 ORDER BY i.manual DESC, i.score DESC, i.collected_at LIMIT ?`).bind(Math.max(1, num(c.s, 'analyse_per_run'))).all()).results;
    for (const item of rows) {
        // Count the attempt before the work: a run cut short (CPU or time limit) must not retry the same item for ever.
        await db.prepare(`UPDATE radar_items SET attempts = attempts + 1, status = CASE WHEN attempts + 1 >= 3 THEN 'error' ELSE status END,
        reason = CASE WHEN attempts + 1 >= 3 THEN 'Analysis failed three times' ELSE reason END, updated_at = datetime('now') WHERE id = ?`).bind(item.id).run();
        try {
            const r = await analyseItem(c, item);
            const a = r.analysis;
            const hint = a.trend && a.trend !== 'new' ? String(a.trend) : `new: ${clip(a.new_trend_name || a.signal, 60)}`;
            await db.prepare(`UPDATE radar_items SET status = ?, reason = ?, analysis_json = ?, challenge_json = ?, excerpt = ?, signal = ?, trend_hint = ?,
          grp = COALESCE(?, grp), updated_at = datetime('now') WHERE id = ?`)
                .bind(r.verdict, r.reason, JSON.stringify(a).slice(0, 12000), r.challenge ? JSON.stringify(r.challenge).slice(0, 6000) : null, r.excerpt || null, clip(a.signal, 160), hint, GROUPS[a.group] ? a.group : null, item.id).run();
            if (r.verdict === 'kept')
                await db.prepare(`UPDATE radar_sources SET items_kept = items_kept + 1 WHERE id = ?`).bind(item.source_id).run();
            c.did.push(`Analysed "${clip(item.title, 80)}": ${r.verdict}`);
        }
        catch (e) {
            if (e instanceof BudgetError) {
                // A budget stop is not the item's fault (D62): give the attempt back.
                await db.prepare(`UPDATE radar_items SET attempts = MAX(0, attempts - 1), status = 'shortlisted', reason = NULL WHERE id = ?`).bind(item.id).run();
                throw e;
            }
            await db.prepare(`UPDATE radar_items SET reason = ?, updated_at = datetime('now') WHERE id = ?`).bind(clip(String(e), 200), item.id).run();
            c.errors.push(`analyse ${item.id}: ${String(e).slice(0, 200)}`);
        }
    }
}
// 1. Edition ------------------------------------------------------------------------------------------------------
/** Signals the next edition will use: kept, not yet in an edition, from the last 6 weeks. */
async function freshSignals(db) {
    return (await db.prepare(`SELECT i.id, i.url, i.title, i.signal, i.grp, i.trend_hint, i.analysis_json, i.published_at, s.name AS source FROM radar_items i
      LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.status = 'kept' AND i.edition_id IS NULL AND i.collected_at > datetime('now', '-42 days')
      ORDER BY i.score DESC LIMIT 40`).all()).results;
}
const signalBrief = (r) => {
    const a = parse(r.analysis_json, {});
    return {
        id: r.id, source: r.source ?? 'Added by hand', date: String(r.published_at ?? '').slice(0, 10), signal: r.signal || r.title, what_changed: a.what_changed,
        evidence: (a.evidence ?? []).map((e) => e.claim), consensus: a.consensus, our_angle: a.our_angle, [IMP]: a[IMP],
        durability: a.durability, group: r.grp, trend: r.trend_hint, stance: a.stance, technology: a.technology, confidence: a.confidence,
    };
};
/**
 * On the edition day, until this week's edition exists, the scout, analyst and challenger leave the last
 * `edition_reserve` neurons of the day to the strategist and reviewer (D64).
 */
export async function editionReserve(db, s, now = new Date()) {
    if (!isEditionDay(s, now))
        return 0;
    const done = await db.prepare(`SELECT 1 FROM radar_editions WHERE week = ?`).bind(isoWeek(now)).first().catch(() => null);
    return done ? 0 : Math.max(0, num(s, 'edition_reserve'));
}
export function editionDue(s, now = new Date()) {
    return isEditionDay(s, now) && now.getUTCHours() >= num(s, 'edition_hour');
}
async function editionStep(c, force, baseline = false) {
    const { db } = c;
    let ed = await db.prepare(`SELECT * FROM radar_editions WHERE status IN ('drafting', 'reviewing', 'revising') ORDER BY id DESC LIMIT 1`).first();
    if (!ed && !force) {
        const before = c.did.length;
        await focusForReady(c);
        if (c.did.length > before)
            return;
    }
    if (!ed) {
        const week = isoWeek();
        const exists = await db.prepare(`SELECT id, status FROM radar_editions WHERE week = ?`).bind(week).first();
        if (exists && !(force && exists.status === 'discarded')) {
            if (force)
                throw new Error(`This week (${week}) already has an edition (${exists.status}). Discard it first to draft again.`);
            return;
        }
        if (!force && !editionDue(c.s))
            return;
        const signals = await freshSignals(db);
        if (baseline) {
            // A baseline seeds an empty radar once: it needs at least one kept signal, not the weekly minimum.
            const live = await db.prepare(`SELECT COUNT(*) AS c FROM radar_trends WHERE status = 'live'`).first();
            if (Number(live?.c) > 0)
                throw new Error('The radar already has trends; a baseline edition is only for an empty radar. Use Draft an edition now.');
            if (!signals.length)
                throw new Error('No kept signal yet. Run Analyse first.');
        }
        else if (signals.length < num(c.s, 'min_signals')) {
            if (force)
                throw new Error(`Only ${signals.length} kept signal${signals.length === 1 ? '' : 's'}; the edition needs ${num(c.s, 'min_signals')} (Settings)`);
            return;
        }
        if (exists)
            await db.prepare(`DELETE FROM radar_editions WHERE id = ?`).bind(exists.id).run();
        ed = await db.prepare(`INSERT INTO radar_editions (week, signal_ids, status) VALUES (?, ?, 'drafting') RETURNING *`).bind(week, JSON.stringify(signals.map((x) => x.id))).first();
        // The big story is looked for first, so the strategist knows about it.
        await db.prepare(`INSERT INTO radar_focus (edition_id, state, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(edition_id) DO UPDATE SET state = excluded.state,
        candidates_json = NULL, pick_json = NULL, reading_json = NULL, focus_json = NULL, review_json = NULL, revisions = 0, hidden = 0, error = NULL, fails = 0`)
            .bind(ed.id, on(c.s, 'deep_dive') ? 'detect' : 'none').run();
        c.did.push(`Edition ${week}: ${baseline ? 'baseline ' : ''}started with ${signals.length} signals`);
    }
    // At most three steps per run (a big-story step, a draft, a review...), so a run stays short.
    // Steps done in code alone (finding stories, text already read) do not count.
    // A big story that fails never blocks the edition: it is skipped for this run, and retried (or dropped) later.
    let storyOk = true;
    for (let calls = 0, i = 0; calls < 3 && ed && i < 8; i++) {
        let f = false;
        if (storyOk) {
            try {
                f = await focusStep(focusCtx(c), ed, await liveTrends(db), RADAR_PACKS);
            }
            catch (e) {
                if (e instanceof BudgetError)
                    throw e;
                storyOk = false;
                calls++;
                c.errors.push(`big story: ${String(e).slice(0, 300)}`);
                continue;
            }
        }
        if (f) {
            if (f === 'call')
                calls++;
            continue;
        }
        if (!['drafting', 'reviewing', 'revising'].includes(String(ed.status)))
            break;
        const next = await editionCall(c, ed);
        calls++;
        if (!next)
            break;
        ed = next;
    }
}
const focusCtx = (c) => ({ ...c, sys: (role) => sys(c, role) });
/** An edition waiting for approval whose big story the editor asked for (or re-picked): one step per run. */
async function focusForReady(c) {
    const ed = await c.db.prepare(`SELECT e.* FROM radar_editions e JOIN radar_focus f ON f.edition_id = e.id WHERE e.status IN ('ready', 'failed') AND f.state IN (${FOCUS_PENDING.map(() => '?').join(',')}) ORDER BY e.id DESC LIMIT 1`)
        .bind(...FOCUS_PENDING).first();
    if (!ed)
        return;
    for (let calls = 0, i = 0; calls < 2 && i < 6; i++) {
        const f = await focusStep(focusCtx(c), ed, await liveTrends(c.db), RADAR_PACKS);
        if (!f)
            break;
        if (f === 'call')
            calls++;
    }
}
async function editionCall(c, ed) {
    const { db } = c;
    const ids = parse(ed.signal_ids, []);
    const signals = ids.length ? (await db.prepare(`SELECT i.id, i.url, i.title, i.signal, i.grp, i.trend_hint, i.analysis_json, i.published_at, s.name AS source FROM radar_items i
      LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results : [];
    const briefs = signals.map(signalBrief);
    const trends = (await liveTrends(db)).map(({ id: _id, ...t }) => t);
    const big = await publishedFocusDraft(db, Number(ed.id));
    const ctx = `TRENDS ON THE RADAR NOW, WITH THEIR WEIGHT (${trends.length}; at most ${num(c.s, 'max_live_trends')}):\n${JSON.stringify(trends)}\n\n${periodWord(c.s) === 'month' ? 'THE SIGNALS SINCE THE LAST EDITION' : "THIS WEEK'S SIGNALS"} (${briefs.length}):\n${JSON.stringify(briefs)}\n\n${SITE.packsIntro}:\n${JSON.stringify(RADAR_PACKS)}${big ? `\n\nTHE BIG STORY OF THE WEEK (written separately):\n${JSON.stringify({ title: big.title, dek: big.dek, our_view: big.our_view })}` : ''}`;
    const set = (fields) => {
        const keys = Object.keys(fields);
        // Only if the edition is still where this call found it: the editor may have discarded or sent it back meanwhile.
        return db.prepare(`UPDATE radar_editions SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ? AND status = ? RETURNING *`).bind(...keys.map((k) => fields[k]), ed.id, ed.status).first();
    };
    try {
        const note = parse(ed.note, {});
        const prev = parse(ed.changes_json, null);
        // The editor asked for a new weekly view only (D67): the trend changes stay as they are.
        if (ed.status === 'revising' && note.view_only && prev) {
            const ask = typeof note.view_only === 'string' ? note.view_only.trim() : '';
            const r = await callModel(c.ai, db, {
                role: 'strategist', models: c.p.models.strategist, system: sys(c, 'strategist'), promptVersion: c.p.version.strategist, runId: c.runId, editionId: Number(ed.id), budget: c.budget,
                user: `${ctx}\n\nTHE EDITION AS IT STANDS (its trend changes are settled):\n${JSON.stringify({ title: prev.title, view: prev.view, patterns: prev.patterns, trends: (prev.trends ?? []).filter((t) => t.action !== 'keep' && !t.skip) })}\n\nRewrite only the title and the weekly view (250 to 400 words), consistent with these trend changes.${ask ? `\n\nINSTRUCTIONS FROM THE EDITOR (a human; they come first):\n${ask}` : ''}`,
                schema: VIEW_SCHEMA, maxTokens: 3000,
                validate: (d) => (typeof d?.view === 'string' && d.view.length > 400 ? null : 'no weekly view'),
            });
            const draft = { ...prev, title: clip(r.data.title || prev.title, 140), view: String(r.data.view).trim().slice(0, 6000) };
            const { view_only: _v, fails: _f, ...rest } = note;
            c.did.push(`Edition ${ed.week}: weekly view rewritten`);
            const done = await set({ changes_json: JSON.stringify(draft), title: draft.title, view: draft.view, status: 'reviewing', note: Object.keys(rest).length ? JSON.stringify(rest) : null, revisions: Number(ed.revisions) + 1 });
            if (done)
                await saveVersion(db, Number(ed.id), 'view', { title: draft.title, view: draft.view, changes_json: done.changes_json }, ask);
            return done;
        }
        if (ed.status === 'drafting' || ed.status === 'revising') {
            const review = parse(ed.review_json, null);
            const told = String(note.instructions ?? '').trim();
            const editor = told ? `\n\nINSTRUCTIONS FROM THE EDITOR (a human; they come first):\n${told}` : '';
            const user = ed.status === 'revising' && prev && review
                ? `${ctx}${editor}\n\nYOUR DRAFT:\n${JSON.stringify(prev)}\n\nTHE REVIEWER'S ISSUES:\n${JSON.stringify((review.issues ?? []).slice(0, 12))}\n\nRevise the draft to fix every issue. Change nothing else. Return the whole edition.`
                : `${ctx}${editor}\n\n${trends.length ? `Write this ${periodWord(c.s)}'s edition: the patterns, the trend changes (include "keep" for live trends you leave unchanged) and the view.` : BASELINE_ASK}`;
            const r = await callModel(c.ai, db, {
                role: 'strategist', models: c.p.models.strategist, system: sys(c, 'strategist'), promptVersion: c.p.version.strategist, runId: c.runId, editionId: Number(ed.id), budget: c.budget,
                user, schema: STRATEGIST_SCHEMA, maxTokens: trends.length ? 9000 : 14000,
                validate: (d) => (typeof d?.view === 'string' && d.view.length > 400 && Array.isArray(d.trends) ? null : 'no weekly view or no trends'),
            });
            const live = new Map(trends.map((t) => [String(t.slug), { ring: String(t.ring), strength: Number(t.weight.strength), momentum: t.weight.momentum, quiet: Number(t.weight.quiet_weeks), weeks: Number(t.weight.weeks_on_radar) }]));
            const draft = sanitiseDraft(r.data, new Set(ids), live, PACK_SLUGS);
            c.did.push(`Edition ${ed.week}: ${ed.status === 'revising' ? 'revised' : 'drafted'} (${draft.trends.length} trend changes)`);
            const done = await set({ changes_json: JSON.stringify(draft), title: clip(draft.title, 140), view: draft.view, status: 'reviewing', revisions: Number(ed.revisions) + (ed.status === 'revising' ? 1 : 0) });
            if (done)
                await saveVersion(db, Number(ed.id), ed.status === 'revising' ? 'revision' : 'strategist', done, ed.status === 'drafting' ? told : '');
            return done;
        }
        if (ed.status === 'reviewing') {
            const draft = parse(ed.changes_json, {});
            const r = await callModel(c.ai, db, {
                role: 'reviewer', models: c.p.models.reviewer, system: sys(c, 'reviewer'), promptVersion: c.p.version.reviewer, runId: c.runId, editionId: Number(ed.id), budget: c.budget,
                user: `${trends.length ? '' : `${BASELINE_REVIEW}\n\n`}SIGNALS (THE EVIDENCE):\n${JSON.stringify(briefs)}\n\nTRENDS ON THE RADAR BEFORE THIS EDITION:\n${JSON.stringify(trends)}\n\nDRAFT EDITION:\n${JSON.stringify(draft)}\n\nList at most 8 issues, the most important first.`,
                // A long draft (a baseline has 12 trends) drew lists of 30 issues that ran past the reply limit: at most 12, the gravest first.
                schema: REVIEWER_SCHEMA, maxTokens: 5000,
                validate: (d) => (typeof d?.pass === 'boolean' ? null : 'no pass or fail'),
            });
            const words = String(draft.view ?? '').split(/\s+/).filter(Boolean).length;
            const issues = [...(r.data.issues ?? [])];
            const lengthOff = words < 200 || words > 480;
            if (lengthOff)
                issues.push({ where: 'weekly view', problem: `${words} words`, fix: 'Write 250 to 400 words.' });
            const styleIssues = styleCheck(draft);
            issues.push(...styleIssues);
            const pass = !!r.data.pass && !lengthOff && !styleIssues.length;
            const review = { ...r.data, pass, issues, words };
            await reviewVersion(db, Number(ed.id), JSON.stringify(review));
            if (pass) {
                c.did.push(`Edition ${ed.week}: the reviewer passed it`);
                const done = await set({ review_json: JSON.stringify(review), status: 'ready' });
                if (done && on(c.s, 'auto_publish') && (await publishEdition(db, Number(ed.id))))
                    c.did.push(`Edition ${ed.week}: published automatically (auto-publish is on)`);
                return done;
            }
            if (Number(ed.revisions) < num(c.s, 'max_revisions')) {
                c.did.push(`Edition ${ed.week}: the reviewer asked for ${issues.length} fixes`);
                return set({ review_json: JSON.stringify(review), status: 'revising' });
            }
            c.did.push(`Edition ${ed.week}: still ${issues.length} issues after ${ed.revisions} revisions; waiting for you`);
            return set({ review_json: JSON.stringify(review), status: 'ready' });
        }
    }
    catch (e) {
        if (e instanceof BudgetError)
            throw e;
        const note = parse(ed.note, {});
        const fails = Number(note.fails ?? 0) + 1;
        await set(fails >= 3 ? { status: 'failed', error: String(e).slice(0, 400), note: JSON.stringify({ ...note, fails }) } : { error: String(e).slice(0, 400), note: JSON.stringify({ ...note, fails }) });
        throw e;
    }
    return null;
}
/**
 * The first edition of an empty radar (D54). This week's signals are too few to build a radar from, so the strategist
 * seeds it from the long-term record, and the code keeps its rings (see guardTrends). Later editions follow the usual rules.
 */
export const BASELINE_ASK = SITE.baselineAsk;
const BASELINE_REVIEW = SITE.baselineReview;
/** A site may add packs of its own to a trend's (SITE.trendPacks: FactoryHelm adds the segment's programme kit). */
const sitePacks = (packs, group, packSlugs) => (typeof SITE.trendPacks === 'function' ? SITE.trendPacks(packs, group, packSlugs) : packs);
/** Keeps a draft within the rules whatever the model wrote: known signal ids only, valid rings and groups, unique slugs. */
export function sanitiseDraft(d, signalIds, live, packSlugs = new Set()) {
    const liveSlugs = new Set(live.keys());
    const seen = new Set();
    const trends = (d.trends ?? []).flatMap((t) => {
        let slug = slugify(String(t.slug || t.name || ''));
        const action = ['create', 'update', 'move', 'retire', 'keep'].includes(t.action) ? t.action : 'keep';
        if (action !== 'create' && !liveSlugs.has(slug)) {
            if (action === 'keep' || action === 'retire')
                return [];
        }
        if (seen.has(slug))
            return [];
        seen.add(slug);
        return [{
                action: action === 'create' || liveSlugs.has(slug) ? action : 'create', slug, name: clip(t.name, 80), ring: RINGS[t.ring] ? t.ring : 'watch', group: GROUPS[t.group] ? t.group : SITE.defaultGroup,
                horizon: clip(t.horizon, 20), movement: ['new', 'in', 'out', 'steady'].includes(t.movement) ? t.movement : action === 'create' ? 'new' : 'steady',
                shift: clip(t.shift, 900), [WHY]: clip(t[SITE.fields.why.ask] ?? t[WHY], 700), consensus: clip(t.consensus, 500), our_view: clip(t.our_view, 800),
                questions: (t.questions ?? []).map((q) => clip(q, 240)).filter(Boolean).slice(0, 4), signposts: (t.signposts ?? []).map((q) => clip(q, 240)).filter(Boolean).slice(0, 4),
                signal_ids: (t.signal_ids ?? []).map(Number).filter((x) => signalIds.has(x)),
                challenge_ids: (t.challenge_ids ?? []).map(Number).filter((x) => signalIds.has(x) && !(t.signal_ids ?? []).map(Number).includes(x)),
                packs: sitePacks((t.packs ?? []).map(String).filter((x) => packSlugs.has(x)).slice(0, 2), GROUPS[t.group] ? t.group : SITE.defaultGroup, packSlugs), rationale: clip(t.rationale, 400),
            }];
    });
    // Stability rules (D51): only with the live trends' weights; a plain set of slugs (tests, old callers) skips them.
    const guarded = live instanceof Map ? guardTrends(trends, live) : trends;
    const patterns = (d.patterns ?? []).map((p) => ({ pattern: clip(p.pattern, 400), implication: clip(p.implication, 500), signal_ids: (p.signal_ids ?? []).map(Number).filter((x) => signalIds.has(x)) })).filter((p) => p.pattern && p.signal_ids.length >= 2);
    return { title: clip(d.title, 140), view: String(d.view ?? '').trim().slice(0, 6000), patterns, trends: guarded };
}
/** Applies a ready edition: trends created, updated, moved or retired; evidence linked; signals marked as used. */
export async function publishEdition(db, id) {
    // Claim the edition first, so a double click or a run at the same moment cannot publish it twice.
    const ed = await db.prepare(`UPDATE radar_editions SET status = 'publishing', updated_at = datetime('now')
      WHERE id = ? AND status IN ('ready', 'failed') AND changes_json IS NOT NULL AND COALESCE(view, '') != '' RETURNING *`).bind(id).first();
    if (!ed)
        return false;
    const draft = parse(ed.changes_json, { trends: [] });
    const stmts = [];
    // What the trends looked like before, so the edition can be withdrawn later (withdrawEdition, D61).
    const slugs = [...new Set((draft.trends ?? []).filter((t) => !t.skip).map((t) => String(t.slug)))];
    const before = slugs.length ? (await db.prepare(`SELECT * FROM radar_trends WHERE slug IN (${slugs.map(() => '?').join(',')})`).bind(...slugs).all()).results : [];
    const undo = Object.fromEntries(slugs.map((s) => [s, before.find((r) => r.slug === s) ?? null]));
    for (const t of draft.trends ?? []) {
        if (t.skip)
            continue;
        if (t.action === 'retire') {
            stmts.push(db.prepare(`UPDATE radar_trends SET status = 'retired', movement = 'out', last_edition = ?, updated_at = datetime('now') WHERE slug = ?`).bind(id, t.slug));
            continue;
        }
        if (t.action === 'keep') {
            stmts.push(db.prepare(`UPDATE radar_trends SET movement = 'steady' WHERE slug = ? AND status = 'live'`).bind(t.slug));
        }
        else {
            stmts.push(db.prepare(`INSERT INTO radar_trends (slug, name, ring, grp, horizon, shift, ${SITE.fields.why.keep}, consensus, our_view, questions, signposts, packs, movement, status, first_edition, last_edition, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live', ?, ?, datetime('now'))
          ON CONFLICT(slug) DO UPDATE SET name = excluded.name, movement = CASE WHEN radar_trends.ring != excluded.ring THEN excluded.movement ELSE 'steady' END,
            ring = excluded.ring, grp = excluded.grp, horizon = COALESCE(NULLIF(excluded.horizon, ''), radar_trends.horizon),
            shift = COALESCE(NULLIF(excluded.shift, ''), radar_trends.shift), ${SITE.fields.why.keep} = COALESCE(NULLIF(excluded.${SITE.fields.why.keep}, ''), radar_trends.${SITE.fields.why.keep}),
            consensus = COALESCE(NULLIF(excluded.consensus, ''), radar_trends.consensus), our_view = COALESCE(NULLIF(excluded.our_view, ''), radar_trends.our_view),
            questions = CASE WHEN excluded.questions = '[]' THEN radar_trends.questions ELSE excluded.questions END,
            signposts = CASE WHEN excluded.signposts = '[]' THEN radar_trends.signposts ELSE excluded.signposts END,
            packs = CASE WHEN excluded.packs = '[]' THEN radar_trends.packs ELSE excluded.packs END,
            status = 'live', last_edition = excluded.last_edition, updated_at = datetime('now')`)
                .bind(t.slug, t.name, t.ring, t.group, t.horizon || null, t.shift || null, t[WHY] || null, t.consensus || null, t.our_view || null, JSON.stringify(t.questions ?? []), JSON.stringify(t.signposts ?? []), JSON.stringify(t.packs ?? []), t.action === 'create' ? 'new' : t.movement || 'steady', id, id));
        }
        // Evidence for the trend's weight: supporting and challenging signals (D51). A "keep" counts too.
        for (const [list, stance] of [[t.signal_ids ?? [], 'supports'], [t.challenge_ids ?? [], 'challenges']]) {
            for (const sid of list) {
                stmts.push(db.prepare(`INSERT INTO radar_trend_items (trend_id, item_id, edition_id, stance) SELECT id, ?, ?, ? FROM radar_trends WHERE slug = ? ON CONFLICT DO NOTHING`)
                    .bind(sid, id, stance, t.slug));
            }
        }
    }
    const ids = parse(ed.signal_ids, []);
    if (ids.length)
        stmts.push(db.prepare(`UPDATE radar_items SET edition_id = ? WHERE id IN (${ids.map(() => '?').join(',')})`).bind(id, ...ids));
    stmts.push(db.prepare(`UPDATE radar_editions SET status = 'published', published_at = datetime('now'), undo_json = ?, updated_at = datetime('now') WHERE id = ?`).bind(JSON.stringify(undo), id));
    try {
        await db.batch(stmts);
    }
    catch (e) {
        await db.prepare(`UPDATE radar_editions SET status = 'ready' WHERE id = ? AND status = 'publishing'`).bind(id).run();
        throw e;
    }
    // The week's weight for every trend; a failure here never undoes the publication (the next edition records again).
    await recordWeek(db, id, String(ed.week)).catch(() => { });
    return true;
}
/**
 * Withdraws the latest published edition (D61): the trends go back to how they were before it (exactly when it was
 * published with an undo record; otherwise its new trends are removed and the ones it retired come back), its evidence
 * and weekly weights are removed, its signals are free again, and the edition goes back to waiting for approval
 * ('ready'), or to 'discarded'. An older edition cannot be withdrawn while a newer one is published: later editions built on it.
 */
export async function withdrawEdition(db, id, to = 'ready') {
    const ed = await db.prepare(`SELECT * FROM radar_editions WHERE id = ?`).bind(id).first();
    if (!ed || ed.status !== 'published')
        return 'This edition is not published.';
    const latest = await db.prepare(`SELECT id, week FROM radar_editions WHERE status = 'published' ORDER BY published_at DESC, id DESC LIMIT 1`).first();
    if (Number(latest?.id) !== id)
        return `Withdraw the newer edition first (${latest?.week}): it builds on this one.`;
    const undo = parse(ed.undo_json, null);
    const stmts = [
        db.prepare(`DELETE FROM radar_trend_items WHERE edition_id = ?`).bind(id),
        db.prepare(`DELETE FROM radar_trend_weeks WHERE edition_id = ?`).bind(id),
        db.prepare(`UPDATE radar_items SET edition_id = NULL WHERE edition_id = ?`).bind(id),
    ];
    const COLS = ['name', 'ring', 'grp', 'horizon', 'shift', WHY, 'consensus', 'our_view', 'questions', 'signposts', 'packs', 'movement', 'status', 'first_edition', 'last_edition', 'updated_at'];
    if (undo) {
        for (const [slug, row] of Object.entries(undo)) {
            if (!row) {
                stmts.push(db.prepare(`DELETE FROM radar_trend_items WHERE trend_id IN (SELECT id FROM radar_trends WHERE slug = ?)`).bind(slug));
                stmts.push(db.prepare(`DELETE FROM radar_trend_weeks WHERE trend_id IN (SELECT id FROM radar_trends WHERE slug = ?)`).bind(slug));
                stmts.push(db.prepare(`DELETE FROM radar_trends WHERE slug = ?`).bind(slug));
            }
            else {
                stmts.push(db.prepare(`UPDATE radar_trends SET ${COLS.map((c) => `${c} = ?`).join(', ')} WHERE slug = ?`).bind(...COLS.map((c) => (row[c] ?? null)), slug));
            }
        }
    }
    else {
        // Published before undo records: remove what it created, bring back what it retired; text edits stay.
        stmts.push(db.prepare(`DELETE FROM radar_trend_items WHERE trend_id IN (SELECT id FROM radar_trends WHERE first_edition = ?)`).bind(id));
        stmts.push(db.prepare(`DELETE FROM radar_trend_weeks WHERE trend_id IN (SELECT id FROM radar_trends WHERE first_edition = ?)`).bind(id));
        stmts.push(db.prepare(`DELETE FROM radar_trends WHERE first_edition = ?`).bind(id));
        stmts.push(db.prepare(`UPDATE radar_trends SET status = 'live', movement = 'steady' WHERE status = 'retired' AND last_edition = ?`).bind(id));
    }
    stmts.push(db.prepare(`UPDATE radar_editions SET status = ?, published_at = NULL, undo_json = NULL, updated_at = datetime('now') WHERE id = ? AND status = 'published'`).bind(to, id));
    await db.batch(stmts);
    return null;
}
// Housekeeping ----------------------------------------------------------------------------------------------------
async function tidy(c) {
    const { db } = c;
    // Once (D62): items marked as errors because Cloudflare refused calls for budget (4006) go back in the queue.
    if (!c.s.requeue_d62) {
        await db.batch([
            db.prepare(`UPDATE radar_items SET status = 'new', attempts = 0, reason = NULL, updated_at = datetime('now')
          WHERE status = 'error' AND scout_json IS NULL AND (reason LIKE '%4006%' OR reason LIKE '%daily free allocation%' OR reason = 'The scout could not score it')`),
            db.prepare(`UPDATE radar_items SET status = 'shortlisted', attempts = 0, reason = NULL, updated_at = datetime('now')
          WHERE status = 'error' AND scout_json IS NOT NULL AND (reason LIKE '%4006%' OR reason LIKE '%daily free allocation%' OR reason = 'Analysis failed three times')`),
            db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES ('requeue_d62', datetime('now'), datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value`),
        ]);
    }
    // Shortlisted items not analysed within a week (budget) expire; old article text and noise go after 60 days; logs after 180.
    await db.batch([
        db.prepare(`UPDATE radar_items SET status = 'expired', reason = 'Not analysed within 7 days' WHERE status IN ('shortlisted', 'new') AND COALESCE(updated_at, collected_at) < datetime('now', '-7 days')`),
        db.prepare(`UPDATE radar_items SET excerpt = NULL WHERE excerpt IS NOT NULL AND collected_at < datetime('now', '-60 days') AND status != 'kept'`),
        db.prepare(`DELETE FROM radar_items WHERE status IN ('noise', 'dup', 'low', 'expired', 'error') AND collected_at < datetime('now', '-90 days')`),
        db.prepare(`DELETE FROM radar_calls WHERE at < datetime('now', '-180 days')`),
        db.prepare(`DELETE FROM radar_runs WHERE started_at < datetime('now', '-60 days')`),
        // A run the platform stopped (time or CPU limit) never reaches its finally: close it so it does not show as running.
        db.prepare(`UPDATE radar_runs SET finished_at = started_at, stage = 'done', errors = COALESCE(errors, 'Stopped before it finished (the Worker hit a time or CPU limit)') WHERE finished_at IS NULL AND started_at < datetime('now', '-15 minutes')`),
    ]);
}
/** Checks made in code, not left to the reviewer model: banned words, exclamation marks and questions in the view, advice to boards. */
const BANNED = SITE.banned;
export function styleCheck(draft) {
    const out = [];
    const texts = [['weekly view', String(draft.view ?? '')], ['title', String(draft.title ?? '')]];
    for (const t of draft.trends ?? [])
        for (const k of ['shift', WHY, 'our_view'])
            if (t[k])
                texts.push([`trend ${t.name ?? t.slug}: ${k}`, String(t[k])]);
    for (const [where, text] of texts) {
        const words = [...new Set((text.match(BANNED) ?? []).map((w) => w.toLowerCase()))];
        if (words.length)
            out.push({ where, problem: `Banned words: ${words.join(', ')}`, fix: 'Say it in plain words.' });
        if (/!/.test(text))
            out.push({ where, problem: 'Exclamation mark', fix: 'Remove it.' });
        if (SITE.advice.re.test(text))
            out.push({ where, problem: SITE.advice.problem, fix: SITE.advice.fix });
    }
    if (/\?/.test(String(draft.view ?? '')))
        out.push({ where: 'weekly view', problem: 'Rhetorical question', fix: 'Make it a statement.' });
    return out;
}
/** The big story drafted for this edition (finished, not hidden), for the strategist's context. */
async function publishedFocusDraft(db, editionId) {
    return (await publishedFocus(db, editionId))?.focus ?? null;
}
