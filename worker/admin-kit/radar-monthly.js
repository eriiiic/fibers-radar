// Shared radar engine (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// Each site provides ../radar/profile.js: its roles, prompts, groups, rings, settings, packs, sources and site profile.
/**
 * Board Tech Radar (D66, folded into the edition by D72): the edition's deep dives. Once a month, after an edition is
 * published, the agents go deep on the three to five topics that moved most, from the radar's checked signals and
 * history, and the result is added to that edition's page. One step per scheduled run, so the cost (about 12 calls,
 * 5,000 to 6,000 neurons) spreads over two or three days and never crowds out the edition itself.
 *
 *   rank     code: live trends ranked by change in weight over the month, independent sources, ring moves, evidence
 *            against; pinned topics first (no model call)
 *   topics   model (monthly editor): picks 3 to 5 topics; falls back to the code's ranking if the call fails
 *   write    per topic: a dossier built in code, the deep dive (monthly analyst), then the case against (critic)
 *   summary  model (monthly editor): bottom line, what changed since last month, weak signals
 *   review   model (reviewer): checks the whole bulletin; one rewrite of the topics it names, at most
 *   ready    waits for approval (published at once when auto-publish is on, except the very first set); published | discarded
 * The calls ledger and the method are drawn in code. Everything lives in radar_monthly, one row per month, tied to its
 * edition by edition_id. (The 'waiting' state, a pause to swap topics, is gone since D72; old rows still pass through it.)
 */
import { BudgetError, callModel } from './radar-ai.js';
import { LEVEL_LABEL, trendConfidences } from './radar-confidence.js';
import { RINGS, SITE } from '../radar/profile.js';
import { on, parse } from './radar-db.js';
import { weights } from './radar-momentum.js';
export const MONTHLY_PENDING = ['rank', 'topics', 'waiting', 'write', 'summary', 'review'];
export const MONTHLY_STATE = {
    rank: 'ranking the topics', topics: 'the editor is picking the topics', waiting: 'waiting for you to confirm or swap the topics', write: 'writing the deep dives',
    summary: 'writing the summary', review: 'under review', ready: 'ready for your approval', published: 'published', discarded: 'discarded', failed: 'failed',
};
export const LIKELIHOOD = ['remote chance', 'highly unlikely', 'unlikely', 'realistic possibility', 'likely', 'highly likely', 'almost certain'];
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const strs = (x, max, n = 400) => (Array.isArray(x) ? x : []).map((q) => clip(q, n)).filter(Boolean).slice(0, max);
export const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);
const sqlDate = (d) => new Date(String(d ?? '').replace(' ', 'T') + (String(d ?? '').endsWith('Z') ? '' : 'Z'));
/**
 * The edition the next deep dives belong to (D72): the latest published edition, if it was published in the last
 * 10 days (any age when `force`, from /admin). Its month (by publication date) keys the radar_monthly row, so with
 * weekly editions only the first edition of each month gets deep dives.
 */
export async function diveEdition(db, force = false) {
    return db.prepare(`SELECT id, week, published_at FROM radar_editions WHERE status = 'published'${force ? '' : ` AND published_at > datetime('now', '-10 days')`} ORDER BY published_at DESC LIMIT 1`).first();
}
/** The deep dives' row for the latest edition, created when due (switched on, or `force` from /admin). */
export async function monthlyRow(db, s, force = false) {
    const e = await diveEdition(db, force);
    if (!e)
        return null;
    const key = monthKey(sqlDate(e.published_at));
    const row = await db.prepare(`SELECT * FROM radar_monthly WHERE month = ?`).bind(key).first();
    if (row || (!force && !on(s, 'monthly')))
        return row ?? null;
    return db.prepare(`INSERT INTO radar_monthly (month, state, edition_id) VALUES (?, 'rank', ?) ON CONFLICT(month) DO UPDATE SET month = excluded.month RETURNING *`).bind(key, Number(e.id)).first();
}
/** Deep dives are under way, or due to start, for the latest edition (or forced from /admin). No row is created. */
export async function monthlyPending(db, s, force = false) {
    const e = await diveEdition(db, force);
    if (!e)
        return false;
    const row = await db.prepare(`SELECT state FROM radar_monthly WHERE month = ?`).bind(monthKey(sqlDate(e.published_at))).first();
    if (!row)
        return force || on(s, 'monthly');
    return row.state === 'waiting' || MONTHLY_PENDING.includes(String(row.state));
}
/** The published deep dives of an edition, or null. */
export async function editionDives(db, editionId, any = false) {
    return db.prepare(`SELECT * FROM radar_monthly WHERE edition_id = ?${any ? '' : ` AND state = 'published'`} ORDER BY id DESC LIMIT 1`).bind(Number(editionId)).first().catch(() => null);
}
/** Live trends ranked by how much they moved in the last 35 days. */
export async function rankTopics(db, pinned) {
    const trends = (await db.prepare(`SELECT id, slug, name, ring, grp FROM radar_trends WHERE status = 'live'`).all()).results;
    if (!trends.length)
        return [];
    const ids = trends.map((t) => Number(t.id));
    const [w, conf, ev, eds] = await Promise.all([
        weights(db, ids).catch(() => new Map()),
        trendConfidences(db, ids).catch(() => new Map()),
        db.prepare(`SELECT ti.trend_id, ti.stance, COUNT(*) AS n, COUNT(DISTINCT i.source_id) AS src FROM radar_trend_items ti JOIN radar_items i ON i.id = ti.item_id
        JOIN radar_editions e ON e.id = ti.edition_id WHERE e.published_at > datetime('now', '-35 days') GROUP BY ti.trend_id, ti.stance`).all(),
        db.prepare(`SELECT changes_json FROM radar_editions WHERE status = 'published' AND published_at > datetime('now', '-35 days')`).all(),
    ]);
    const moves = new Map();
    for (const e of eds.results)
        for (const t of parse(e.changes_json, { trends: [] }).trends ?? [])
            if (!t.skip && (t.action === 'move' || t.action === 'create'))
                moves.set(String(t.slug), (moves.get(String(t.slug)) ?? 0) + 1);
    const out = trends.map((t) => {
        const id = Number(t.id);
        const hist = (w.get(id)?.history ?? []);
        const now = Number(hist.at(-1)?.strength ?? 0), before = Number(hist.at(-6)?.strength ?? 0);
        const sup = ev.results.find((r) => Number(r.trend_id) === id && r.stance !== 'challenges');
        const against = ev.results.find((r) => Number(r.trend_id) === id && r.stance === 'challenges');
        const c = conf.get(id);
        const x = {
            slug: String(t.slug), name: String(t.name), ring: String(t.ring), change: Math.round((now - before) * 100) / 100, signals: Number(sup?.n ?? 0), sources: Number(sup?.src ?? 0),
            against: Number(against?.n ?? 0), ring_moves: moves.get(String(t.slug)) ?? 0, confidence: c?.level ?? 'low', pinned: pinned.includes(String(t.slug)),
        };
        return { ...x, score: Math.round((Math.abs(x.change) * 2 + x.sources * 0.6 + x.against * 0.8 + x.ring_moves * 1.5 + (x.pinned ? 100 : 0)) * 10) / 10 };
    });
    return out.sort((a, b) => b.score - a.score).slice(0, Math.max(8, pinned.length));
}
/** Everything the monthly analyst may use about one trend: its text, weight, confidence and signals with checked quotes. */
export async function dossier(db, slug) {
    const t = await db.prepare(`SELECT * FROM radar_trends WHERE slug = ?`).bind(slug).first();
    if (!t)
        return null;
    const id = Number(t.id);
    const [w, conf, sig] = await Promise.all([
        weights(db, [id]).catch(() => new Map()),
        trendConfidences(db, [id]).catch(() => new Map()),
        db.prepare(`SELECT i.id, i.url, i.title, i.signal, i.published_at, i.collected_at, i.analysis_json, s.name AS source, s.kind, ti.stance FROM radar_trend_items ti
        JOIN radar_items i ON i.id = ti.item_id LEFT JOIN radar_sources s ON s.id = i.source_id WHERE ti.trend_id = ? ORDER BY COALESCE(i.published_at, i.collected_at) DESC LIMIT 16`).bind(id).all(),
    ]);
    const c = conf.get(id);
    return {
        slug, name: t.name, ring: RINGS[String(t.ring)]?.label ?? t.ring, horizon: t.horizon, shift: t.shift, [SITE.fields.why.keep]: t[SITE.fields.why.keep], consensus: t.consensus, our_view: t.our_view,
        signposts: parse(t.signposts, []), questions: parse(t.questions, []),
        confidence: c ? { level: c.level, basis: c.why } : null,
        weekly_weight: (w.get(id)?.history ?? []).slice(-12).map((h) => ({ week: h.week, strength: h.strength, ring: h.ring })),
        signals: sig.results.map((r) => {
            const a = parse(r.analysis_json, {});
            return { id: r.id, source: r.source ?? 'Added by hand', kind: r.kind, date: String(r.published_at || r.collected_at || '').slice(0, 10), stance: r.stance, signal: r.signal || r.title,
                what_changed: a.what_changed, evidence: (a.evidence ?? []).map((e) => ({ claim: e.claim, quote: e.quote })), confidence: a.confidence, url: r.url };
        }),
    };
}
const TOPICS_SCHEMA = { type: 'object', properties: { topics: { type: 'array', items: { type: 'object', properties: { slug: { type: 'string' }, why: { type: 'string' } }, required: ['slug', 'why'] } } }, required: ['topics'] };
export const DIVE_SCHEMA = {
    type: 'object',
    properties: {
        title: { type: 'string' }, what_is_changing: { type: 'string' }, so_what: { type: 'string' }, now_what: { type: 'string' },
        assumptions: { type: 'array', items: { type: 'string' } },
        scenarios: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, signposts: { type: 'array', items: { type: 'string' } } }, required: ['name', 'description'] } },
        decisions: { type: 'array', items: { type: 'string' } }, owner: { type: 'string' }, questions: { type: 'array', items: { type: 'string' } },
        likelihood: { type: 'string', enum: LIKELIHOOD }, likelihood_of: { type: 'string' },
        calls: { type: 'array', items: { type: 'object', properties: { call: { type: 'string' }, by: { type: 'string' } }, required: ['call', 'by'] } },
        signal_ids: { type: 'array', items: { type: 'number' } },
    },
    required: ['title', 'what_is_changing', 'so_what', 'now_what', 'scenarios', 'questions', 'likelihood', 'likelihood_of', 'calls'],
};
const CRITIC_SCHEMA = {
    type: 'object',
    properties: { case_against: { type: 'string' }, unsupported: { type: 'array', items: { type: 'object', properties: { claim: { type: 'string' }, why: { type: 'string' } }, required: ['claim', 'why'] } }, overreach: { type: 'boolean' }, verdict: { type: 'string', enum: ['sound', 'overstated', 'unsupported'] } },
    required: ['case_against', 'unsupported', 'verdict'],
};
const SUMMARY_SCHEMA = {
    type: 'object',
    properties: { title: { type: 'string' }, bottom_line: { type: 'string' }, since_last_month: { type: 'string' }, weak_signals: { type: 'array', items: { type: 'object', properties: { id: { type: 'number' }, why: { type: 'string' } }, required: ['id', 'why'] } } },
    required: ['title', 'bottom_line', 'since_last_month'],
};
const REVIEW_SCHEMA = {
    type: 'object',
    properties: { pass: { type: 'boolean' }, issues: { type: 'array', items: { type: 'object', properties: { section: { type: 'string' }, problem: { type: 'string' }, fix: { type: 'string' } }, required: ['section', 'problem'] } } },
    required: ['pass', 'issues'],
};
/** Keeps a deep dive within its rules whatever the model wrote. */
export function sanitiseDive(d, signalIds) {
    const calls = (Array.isArray(d.calls) ? d.calls : []).map((c) => ({ call: clip(c.call, 300), by: /^\d{4}-\d{2}$/.test(String(c.by ?? '').trim()) ? String(c.by).trim() : clip(c.by, 20) })).filter((c) => c.call).slice(0, 2);
    return {
        title: clip(d.title, 120), what_is_changing: String(d.what_is_changing ?? '').trim().slice(0, 2500), so_what: String(d.so_what ?? '').trim().slice(0, 2500), now_what: String(d.now_what ?? '').trim().slice(0, 1500),
        assumptions: strs(d.assumptions, 3), decisions: strs(d.decisions, 3), owner: clip(d.owner, 120), questions: strs(d.questions, 5, 300),
        scenarios: (Array.isArray(d.scenarios) ? d.scenarios : []).map((x) => ({ name: clip(x.name, 80), description: clip(x.description, 500), signposts: strs(x.signposts, 3, 240) })).filter((x) => x.name).slice(0, 3),
        likelihood: LIKELIHOOD.includes(String(d.likelihood)) ? String(d.likelihood) : 'realistic possibility', likelihood_of: clip(d.likelihood_of, 300), calls,
        signal_ids: (Array.isArray(d.signal_ids) ? d.signal_ids : []).map(Number).filter((x) => signalIds.has(x)),
    };
}
const save = (db, id, f) => db.prepare(`UPDATE radar_monthly SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...Object.values(f).map((v) => (v === undefined ? null : v)), id).run();
/** Radar movements in the 35 days before the bulletin, from the published editions (no model). */
export async function movements(db, before) {
    const eds = (await db.prepare(`SELECT week, changes_json FROM radar_editions WHERE status = 'published' AND published_at <= COALESCE(?, datetime('now')) AND published_at > datetime(COALESCE(?, datetime('now')), '-35 days') ORDER BY published_at`).bind(before ?? null, before ?? null).all()).results;
    const out = [];
    for (const e of eds)
        for (const t of parse(e.changes_json, { trends: [] }).trends ?? []) {
            if (t.skip || !['create', 'move', 'retire'].includes(String(t.action)))
                continue;
            out.push({ week: e.week, slug: t.slug, name: t.name, action: t.action, ring: t.ring, why: clip(t.rationale, 240) });
        }
    return out;
}
/**
 * One step of this month's bulletin. Returns what it did ('code' for a step without a model, 'call' for a model call),
 * or false when nothing was due. A budget stop leaves the state as it was: the next run tries again.
 */
export async function monthlyStep(c, o = {}) {
    const { db } = c;
    const b = await monthlyRow(db, c.s, !!o.force);
    if (!b || !MONTHLY_PENDING.includes(String(b.state)))
        return false;
    const id = Number(b.id);
    const opts = { runId: c.runId, budget: c.budget, reserve: c.reserve };
    try {
        if (b.state === 'rank') {
            const pinned = String(c.s.monthly_pin ?? '').split(/[\s,]+/).filter(Boolean);
            const cands = await rankTopics(db, pinned);
            if (cands.length < 1) {
                await save(db, id, { state: 'failed', error: 'The radar has no live trends yet: nothing to write about.' });
                c.did.push('Deep dives: no live trends, nothing to write');
                return 'code';
            }
            await save(db, id, { state: 'topics', candidates_json: JSON.stringify(cands) });
            c.did.push(`Deep dives ${b.month}: ${cands.length} candidate topics ranked`);
            return 'code';
        }
        const cands = parse(b.candidates_json, []);
        if (b.state === 'topics') {
            const slugs = new Set(cands.map((x) => String(x.slug)));
            let topics = [];
            try {
                const r = await callModel(c.ai, db, {
                    role: 'editor', models: c.p.models.editor, system: c.sys('editor'), promptVersion: c.p.version.editor, ...opts, maxTokens: 1500, schema: TOPICS_SCHEMA,
                    user: `TASK: TOPICS\n\nCANDIDATES (ranked in code; change = change in weight over about five weeks; sources = independent sources this month; against = signals against it; PINNED must be included):\n${JSON.stringify(cands)}\n\nPick three to five.`,
                    validate: (d) => (Array.isArray(d?.topics) && d.topics.filter((t) => slugs.has(String(t.slug))).length >= Math.min(3, slugs.size) ? null : 'fewer than three topics from the candidates'),
                });
                topics = r.data.topics.filter((t) => slugs.has(String(t.slug))).map((t) => ({ slug: String(t.slug), why: clip(t.why, 300) }));
            }
            catch (e) {
                if (e instanceof BudgetError)
                    throw e;
                topics = cands.slice(0, 4).map((t) => ({ slug: t.slug, why: 'Ranked in code (the editor could not be reached)' }));
            }
            for (const p of cands.filter((x) => x.pinned))
                if (!topics.some((t) => t.slug === p.slug))
                    topics.unshift({ slug: p.slug, why: 'Pinned by you' });
            topics = [...new Map(topics.map((t) => [t.slug, t])).values()].slice(0, 5);
            // No pause to swap topics since D72: the deep dives follow the edition on their own (pin topics in the settings).
            await save(db, id, { state: 'write', topics_json: JSON.stringify(topics), wait_until: null });
            c.did.push(`Deep dives ${b.month}: topics picked (${topics.map((t) => t.slug).join(', ')})`);
            return 'call';
        }
        if (b.state === 'waiting') {
            await save(db, id, { state: 'write' });
            return monthlyStep(c, o);
        }
        const topics = parse(b.topics_json, []);
        const dives = parse(b.dives_json, {});
        if (b.state === 'write') {
            const next = topics.find((t) => !dives[t.slug]?.dive || !dives[t.slug]?.critic);
            if (!next) {
                await save(db, id, { state: Number(b.revisions) > 0 && !b.redo_summary ? 'review' : 'summary' });
                return monthlyStep(c, o);
            }
            const dos = await dossier(db, String(next.slug));
            if (!dos) {
                delete dives[next.slug];
                await save(db, id, { topics_json: JSON.stringify(topics.filter((t) => t.slug !== next.slug)), dives_json: JSON.stringify(dives) });
                c.did.push(`Deep dives: topic ${next.slug} is no longer on the radar, dropped`);
                return 'code';
            }
            const slot = dives[next.slug] ?? {};
            const brief = JSON.stringify({ ...dos, signals: dos.signals.map(({ url: _u, ...s }) => s) });
            if (!slot.dive) {
                const r = await callModel(c.ai, db, {
                    role: 'monthly', models: c.p.models.monthly, system: c.sys('monthly'), promptVersion: c.p.version.monthly, ...opts, maxTokens: 7000, schema: DIVE_SCHEMA,
                    user: `DOSSIER:\n${brief}\n\nWHY THE EDITOR PICKED IT: ${next.why}${slot.fix ? `\n\nTHE REVIEWER ASKED FOR THESE FIXES TO THE LAST VERSION:\n${JSON.stringify(slot.fix)}` : ''}\n\nWrite the deep dive.`,
                    validate: (d) => (d?.what_is_changing && d?.so_what && d?.now_what ? null : 'a part is missing'),
                });
                dives[next.slug] = { ...slot, dive: sanitiseDive(r.data, new Set(dos.signals.map((x) => Number(x.id)))), model: r.model, critic: null };
                await save(db, id, { dives_json: JSON.stringify(dives) });
                c.did.push(`Deep dives: deep dive written on ${dos.name}`);
                return 'call';
            }
            const r = await callModel(c.ai, db, {
                role: 'critic', models: c.p.models.critic, system: c.sys('critic'), promptVersion: c.p.version.critic, ...opts, maxTokens: 2500, schema: CRITIC_SCHEMA,
                user: `DOSSIER:\n${brief}\n\nDEEP DIVE:\n${JSON.stringify(slot.dive)}`,
                validate: (d) => (d?.case_against ? null : 'no case against'),
            });
            dives[next.slug] = { ...slot, critic: { case_against: String(r.data.case_against ?? '').trim().slice(0, 2000), unsupported: (r.data.unsupported ?? []).slice(0, 8).map((u) => ({ claim: clip(u.claim, 240), why: clip(u.why, 240) })), overreach: !!r.data.overreach, verdict: ['sound', 'overstated', 'unsupported'].includes(String(r.data.verdict)) ? r.data.verdict : 'sound' } };
            await save(db, id, { dives_json: JSON.stringify(dives) });
            c.did.push(`Deep dives: case against written for ${dos.name}`);
            return 'call';
        }
        if (b.state === 'summary') {
            const moves = await movements(db);
            const weak = (await db.prepare(`SELECT i.id, i.signal, i.title, s.name AS source FROM radar_items i LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.status = 'kept'
          AND i.collected_at > datetime('now', '-35 days') AND NOT EXISTS (SELECT 1 FROM radar_trend_items ti WHERE ti.item_id = i.id) ORDER BY i.score DESC LIMIT 20`).all()).results;
            const r = await callModel(c.ai, db, {
                role: 'editor', models: c.p.models.editor, system: c.sys('editor'), promptVersion: c.p.version.editor, ...opts, maxTokens: 2500, schema: SUMMARY_SCHEMA,
                user: `TASK: SUMMARY\n\nDEEP DIVES:\n${JSON.stringify(topics.map((t) => ({ topic: t.slug, ...(dives[t.slug]?.dive ?? {}) })))}\n\nRADAR MOVEMENTS THIS MONTH:\n${JSON.stringify(moves)}\n\nWEAK SIGNAL CANDIDATES (kept signals not yet linked to a trend):\n${JSON.stringify(weak.map((w) => ({ id: w.id, signal: w.signal || w.title, source: w.source })))}${b.revisions && b.review_json ? `\n\nTHE REVIEWER'S ISSUES WITH THE LAST SUMMARY:\n${JSON.stringify(parse(b.review_json, {}).issues ?? [])}` : ''}`,
                validate: (d) => (d?.bottom_line ? null : 'no bottom line'),
            });
            const weakIds = new Set(weak.map((w) => Number(w.id)));
            const summary = { title: clip(r.data.title, 120), bottom_line: String(r.data.bottom_line ?? '').trim().slice(0, 1500), since_last_month: String(r.data.since_last_month ?? '').trim().slice(0, 1200),
                weak_signals: (r.data.weak_signals ?? []).filter((w) => weakIds.has(Number(w.id))).slice(0, 5).map((w) => ({ id: Number(w.id), why: clip(w.why, 240), signal: clip(weak.find((x) => Number(x.id) === Number(w.id))?.signal || weak.find((x) => Number(x.id) === Number(w.id))?.title, 160) })) };
            await save(db, id, { state: 'review', summary_json: JSON.stringify(summary), redo_summary: 0 });
            c.did.push('Deep dives: summary written');
            return 'call';
        }
        if (b.state === 'review') {
            const summary = parse(b.summary_json, {});
            const evidence = await Promise.all(topics.map(async (t) => ({ topic: t.slug, dossier: await dossier(db, String(t.slug)) })));
            const r = await callModel(c.ai, db, {
                role: 'reviewer', models: c.p.models.reviewer, system: c.sys('reviewer'), promptVersion: c.p.version.reviewer, ...opts, maxTokens: 3000, schema: REVIEW_SCHEMA,
                user: `THESE ARE THE DEEP DIVES OF THE MONTHLY EDITION, NOT ITS VIEW. Apply your checks to it, and also: each deep dive answers what is changing, so what and now what; its likelihood uses the UK yardstick's words and its wording matches the trend's CONFIDENCE; each call is dated and checkable; every fact is in the topic's dossier. In each issue, section is the topic's slug or "summary".\n\nEVIDENCE (one dossier per topic):\n${JSON.stringify(evidence)}\n\nBULLETIN:\n${JSON.stringify({ summary, topics: topics.map((t) => ({ topic: t.slug, ...(dives[t.slug]?.dive ?? {}), case_against: dives[t.slug]?.critic?.case_against })) })}\n\nList at most 8 issues, the most important first.`,
                validate: (d) => (typeof d?.pass === 'boolean' ? null : 'no verdict'),
            });
            const issues = (r.data.issues ?? []).slice(0, 8).map((x) => ({ section: clip(x.section, 80), problem: clip(x.problem, 400), fix: clip(x.fix, 400) }));
            const review = { pass: !!r.data.pass && !issues.length, issues, model: r.model };
            // One rewrite at most: the topics the reviewer names (and the summary) are written again with its issues.
            if (!review.pass && Number(b.revisions) < 1) {
                const named = topics.filter((t) => issues.some((x) => x.section === t.slug));
                for (const t of named)
                    dives[t.slug] = { fix: issues.filter((x) => x.section === t.slug) };
                const redoSummary = issues.some((x) => !topics.some((t) => t.slug === x.section)) ? 1 : 0;
                if (named.length || redoSummary) {
                    await save(db, id, { state: named.length ? 'write' : 'summary', dives_json: JSON.stringify(dives), review_json: JSON.stringify(review), revisions: 1, redo_summary: redoSummary });
                    c.did.push(`Deep dives: the reviewer found ${issues.length} issue${issues.length === 1 ? '' : 's'}; rewriting ${[...named.map((t) => t.slug), ...(redoSummary ? ['the summary'] : [])].join(', ')}`);
                    return 'call';
                }
            }
            // Auto-publish covers the deep dives too (D72), except the very first set: that one waits for you to judge it.
            const auto = on(c.s, 'auto_publish') && !!(await db.prepare(`SELECT 1 FROM radar_monthly WHERE state = 'published' LIMIT 1`).first());
            await save(db, id, auto ? { state: 'published', review_json: JSON.stringify(review), published_at: new Date().toISOString().slice(0, 19).replace('T', ' ') } : { state: 'ready', review_json: JSON.stringify(review) });
            c.did.push(`Deep dives ${b.month} ${auto ? 'published with the edition (auto-publish is on)' : 'ready for your approval'}${review.pass ? '' : ` (${issues.length} open issue${issues.length === 1 ? '' : 's'})`}`);
            return 'call';
        }
        return false;
    }
    catch (e) {
        if (e instanceof BudgetError)
            throw e;
        const fails = Number(b.fails ?? 0) + 1;
        await save(db, id, fails >= 3 ? { state: 'failed', fails, error: String(e).slice(0, 400) } : { fails, error: String(e).slice(0, 400) });
        throw e;
    }
}
// Rendering (admin and public) -------------------------------------------------------------------------------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const paras = (t) => String(t ?? '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('');
const ul = (a) => (Array.isArray(a) && a.length ? `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
const MOVE = { create: 'New', move: 'Moved', retire: 'Left' };
/** Every dated call made in published bulletins before this one, with its date: the calls ledger. */
export async function callsLedger(db, beforeMonth) {
    const rows = (await db.prepare(`SELECT month, dives_json FROM radar_monthly WHERE state = 'published' AND month < ? ORDER BY month`).bind(beforeMonth).all().catch(() => ({ results: [] }))).results;
    return rows.flatMap((r) => Object.entries(parse(r.dives_json, {})).flatMap(([slug, d]) => (d.dive?.calls ?? []).map((c) => ({ month: r.month, slug, call: c.call, by: c.by }))));
}
/**
 * The deep dives as HTML: the same body in the admin and on the edition's page. `trendHref` links a topic to its trend
 * page. `o.folded` (the edition's page, D72) leaves out the movements table: the edition already shows what moved.
 */
export async function monthlyHtml(db, b, trendHref, o = {}) {
    const topics = parse(b.topics_json, []);
    const dives = parse(b.dives_json, {});
    const summary = parse(b.summary_json, {});
    const conf = await trendConfidences(db, (await db.prepare(`SELECT id, slug FROM radar_trends WHERE slug IN (${topics.map(() => '?').join(',') || "''"})`).bind(...topics.map((t) => t.slug)).all()).results.map((r) => Number(r.id))).catch(() => new Map());
    const all = (await db.prepare(`SELECT id, slug, name FROM radar_trends`).all()).results;
    const idOf = new Map(all.map((r) => [String(r.slug), Number(r.id)]));
    const nameOf = new Map(all.map((r) => [String(r.slug), String(r.name)]));
    const moves = await movements(db, b.published_at ?? b.updated_at ?? undefined);
    const ledger = await callsLedger(db, String(b.month));
    const dive = (t) => {
        const d = dives[t.slug]?.dive;
        const cr = dives[t.slug]?.critic;
        if (!d)
            return `<section class="mb-topic"><h2>${esc(t.slug)}</h2><p class="meta-faint">Not written yet.</p></section>`;
        const c = conf.get(idOf.get(String(t.slug)) ?? -1);
        return `<section class="mb-topic" id="t-${esc(t.slug)}"><p class="rd-kicker"><a href="${esc(trendHref(String(t.slug)))}">${esc(nameOf.get(String(t.slug)) ?? String(t.slug))}</a></p><h2>${esc(d.title)}</h2>
<p class="mb-judge"><strong>${esc(String(d.likelihood).replace(/^./, (x) => x.toUpperCase()))}</strong>${d.likelihood_of ? `: ${esc(d.likelihood_of)}` : ''}${c ? ` <span class="meta-faint">· ${esc(LEVEL_LABEL[c.level])} confidence (${esc(c.why)})</span>` : ''}</p>
<h3>What is changing</h3>${paras(d.what_is_changing)}<h3>So what</h3>${paras(d.so_what)}<h3>Now what</h3>${paras(d.now_what)}
${d.scenarios?.length ? `<h3>How it could go</h3><dl class="mb-scen">${d.scenarios.map((s) => `<div><dt>${esc(s.name)}</dt><dd>${esc(s.description)}${s.signposts?.length ? `<span class="meta-faint"> Signposts: ${esc(s.signposts.join('; '))}</span>` : ''}</dd></div>`).join('')}</dl>` : ''}
${d.assumptions?.length ? `<h3>Key assumptions</h3>${ul(d.assumptions)}` : ''}
${cr?.case_against ? `<div class="mb-against"><h3>The case against</h3>${paras(cr.case_against)}</div>` : ''}
${d.decisions?.length || d.owner ? `<h3>${esc(SITE.monthly.decisions)}</h3>${ul(d.decisions)}${d.owner ? `<p><strong>${esc(SITE.monthly.owner)}:</strong> ${esc(d.owner)}</p>` : ''}` : ''}
${d.questions?.length ? `<h3>Questions for management</h3>${ul(d.questions)}` : ''}
${d.calls?.length ? `<h3>Our calls</h3><ul>${d.calls.map((x) => `<li>${esc(x.call)} <span class="meta-faint">(by ${esc(x.by)})</span></li>`).join('')}</ul>` : ''}</section>`;
    };
    const moveTable = moves.length ? `<table class="mb-moves"><thead><tr><th>Week</th><th>Trend</th><th>Change</th><th>Why</th></tr></thead><tbody>${moves.map((m) => `<tr><td>${esc(m.week)}</td><td>${esc(m.name)}</td><td>${esc(MOVE[String(m.action)] ?? m.action)}${m.action !== 'retire' ? `: ${esc(RINGS[String(m.ring)]?.label ?? m.ring)}` : ''}</td><td>${esc(m.why)}</td></tr>`).join('')}</tbody></table>` : '<p class="meta-faint">No trend entered, moved ring or left the radar this month.</p>';
    return `<section class="mb-summary"><h2>The bottom line</h2>${paras(summary.bottom_line)}${summary.since_last_month ? `<h3>Since last month</h3>${paras(summary.since_last_month)}` : ''}
<p class="meta-faint">In these deep dives: ${topics.map((t) => `<a href="#t-${esc(t.slug)}">${esc(dives[t.slug]?.dive?.title ?? t.slug)}</a>`).join(' · ')}</p></section>
${o.folded ? '' : `<section><h2>Radar movements</h2>${moveTable}</section>`}
${topics.map(dive).join('\n')}
${summary.weak_signals?.length ? `<section><h2>Weak signals to watch</h2><ul>${summary.weak_signals.map((w) => `<li><strong>${esc(w.signal)}</strong>. ${esc(w.why)}</li>`).join('')}</ul></section>` : ''}
${ledger.length ? `<section><h2>Our earlier calls</h2><table class="mb-moves"><thead><tr><th>Made</th><th>Call</th><th>By</th></tr></thead><tbody>${ledger.map((l) => `<tr><td>${esc(l.month)}</td><td>${esc(l.call)}</td><td>${esc(l.by)}</td></tr>`).join('')}</tbody></table></section>` : ''}
<section><h2>How the deep dives were made</h2><p>The radar reads a fixed list of sources every day; agents keep only evidenced, durable signals, with quotes checked in the source text. Each topic here was chosen from the trends that moved most this month and written from a dossier of its signals; a second model argued the case against, and a reviewer checked every claim against the evidence before an editor approved it.</p></section>`;
}
