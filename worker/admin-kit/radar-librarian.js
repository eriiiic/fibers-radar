// Shared radar engine (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// Each site provides ../radar/profile.js: its roles, prompts, groups, rings, settings, packs, sources and site profile.
/**
 * Board Tech Radar (D58): the monthly source refresh (the librarian). By default on the first Monday of each month
 * (radar settings), the Cron runs it one small stage per run, like the rest of the pipeline:
 *
 * 1. health   sources unreachable for N weeks in a row are removed (paused with a note; nothing is deleted).
 *             Sources with nothing kept for the radar in N months are removed too, a few a month at most.
 * 2. propose  the librarian model suggests sites that fill the list's gaps (areas, kinds, regions), and sites
 *             you added articles from by hand become candidates too. Removed sources are re-checked.
 * 3. verify   a few candidates per run: robots.txt, feed discovery, the feed must parse, have items and be recent.
 * 4. judge    the librarian rates the verified feeds on their recent headlines; the best are added (or proposed
 *             paused, if automatic adding is off). Then a report is kept for the sources page.
 *
 * State lives in radar_settings ('refresh_state', 'refresh_last'), so a refresh survives across runs.
 * Ported from the FactoryHelm Radar (eriiiic/AI_MFG PR #43), which was itself ported from this radar.
 */
import { callModel } from './radar-ai.js';
import { GROUPS } from '../radar/profile.js';
import { num, on, parse } from './radar-db.js';
import { discoverFeed, fetchFeed, mayRead, safeUrl } from './radar-feeds.js';
const KINDS = ['news', 'journal', 'research', 'blog', 'community', 'institution', 'regulator', 'security'];
const VERIFY_PER_RUN = 4;
const MAX_CANDIDATES = 16;
const RECENT_DAYS = 60;
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const hostOf = (u) => {
    try {
        return new URL(String(u)).hostname.replace(/^www\./, '').toLowerCase();
    }
    catch {
        return '';
    }
};
/** True on the configured weekday of the configured week of the month (UTC): by default the first Monday. */
export function refreshDue(s, now = new Date()) {
    if (!on(s, 'sources_refresh'))
        return false;
    const day = Number(s.sources_refresh_day ?? 1);
    if (now.getUTCDay() !== day)
        return false;
    const date = now.getUTCDate();
    const week = String(s.sources_refresh_week ?? '1');
    if (week === 'last') {
        const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
        return date + 7 > daysInMonth;
    }
    return Math.ceil(date / 7) === Number(week);
}
const monthOf = (now = new Date()) => now.toISOString().slice(0, 7);
async function getState(db) {
    const r = await db.prepare(`SELECT value FROM radar_settings WHERE key = 'refresh_state'`).first();
    return parse(r?.value, null);
}
async function putState(db, st) {
    await db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES ('refresh_state', ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(JSON.stringify(st)).run();
}
/** The last finished refresh, for the admin. */
export async function lastRefresh(db) {
    const [cur, last] = await Promise.all([getState(db), db.prepare(`SELECT value FROM radar_settings WHERE key = 'refresh_last'`).first()]);
    return { current: cur && cur.stage !== 'done' ? cur : null, last: parse(last?.value, null) };
}
/** Whether this run should do a refresh stage: one is under way, or one is due today and not yet done this month. */
export async function refreshPending(db, s, force = false) {
    const st = await getState(db);
    if (st && st.stage !== 'done')
        return true;
    if (force)
        return true;
    return refreshDue(s) && (!st || st.month !== monthOf());
}
export const LIBRARIAN_PROPOSE_SCHEMA = {
    type: 'object',
    properties: {
        candidates: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    name: { type: 'string' }, site_url: { type: 'string' }, feed_url: { type: 'string' },
                    kind: { type: 'string', enum: KINDS }, region: { type: 'string' }, area: { type: 'string', enum: Object.keys(GROUPS) },
                    lens: { type: 'string' }, why: { type: 'string' },
                },
                required: ['name', 'site_url', 'kind', 'area', 'lens', 'why'],
            },
        },
    },
    required: ['candidates'],
};
export const LIBRARIAN_JUDGE_SCHEMA = {
    type: 'object',
    properties: {
        verdicts: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    id: { type: 'integer' }, keep: { type: 'boolean' }, relevance: { type: 'integer' }, weight: { type: 'integer' },
                    kind: { type: 'string', enum: KINDS }, lens: { type: 'string' }, why: { type: 'string' },
                },
                required: ['id', 'keep', 'relevance', 'weight', 'why'],
            },
        },
    },
    required: ['verdicts'],
};
/** One stage of the refresh. `c` is the pipeline context (db, ai, s, p, runId, did, errors, budget). */
export async function refreshStep(c, force = false) {
    const { db, s } = c;
    let st = await getState(db);
    if (!st || st.stage === 'done') {
        if (!force && !(refreshDue(s) && (!st || st.month !== monthOf())))
            return;
        st = { month: monthOf(), stage: 'health', started_at: new Date().toISOString(), removed: [], idle: [], candidates: [], verified: [], rejected: [], added: [], reinstated: [] };
    }
    if (st.stage === 'health')
        await health(c, st);
    else if (st.stage === 'propose')
        await propose(c, st);
    else if (st.stage === 'verify')
        await verify(c, st);
    else if (st.stage === 'judge')
        await judge(c, st);
    await putState(db, st);
    if (st.stage === 'done') {
        await db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES ('refresh_last', ?, datetime('now'))
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(JSON.stringify(st)).run();
    }
}
async function health(c, st) {
    const { db, s } = c;
    const weeks = Math.max(1, num(s, 'sources_drop_weeks'));
    const dead = (await db.prepare(`SELECT id, name, failing_since, last_error FROM radar_sources WHERE active = 1 AND last_status = 'error'
      AND failing_since IS NOT NULL AND failing_since < datetime('now', ?)`).bind(`-${weeks * 7} days`).all()).results;
    for (const d of dead) {
        await db.prepare(`UPDATE radar_sources SET active = 0, removed_at = datetime('now'), last_error = ? WHERE id = ?`)
            .bind(clip(`Removed by the monthly refresh: unreachable since ${String(d.failing_since).slice(0, 10)} (${d.last_error ?? 'error'})`, 300), d.id).run();
        st.removed.push({ name: d.name, since: String(d.failing_since).slice(0, 10), error: clip(d.last_error, 120) });
    }
    // Idle: read for months, nothing ever kept (every item filtered out). New sources get the same grace period, and
    // only a few go each month so the list stays steady.
    const months = Math.max(0, num(s, 'sources_idle_months'));
    const idle = months ? (await db.prepare(`SELECT s.id, s.name, s.items_total FROM radar_sources s WHERE s.active = 1 AND s.last_status = 'ok'
      AND s.created_at < datetime('now', ?) AND s.items_total > 0
      AND NOT EXISTS (SELECT 1 FROM radar_items i WHERE i.source_id = s.id AND i.status = 'kept' AND i.collected_at > datetime('now', ?))
      AND NOT EXISTS (SELECT 1 FROM radar_items i JOIN radar_trend_items ti ON ti.item_id = i.id WHERE i.source_id = s.id AND i.collected_at > datetime('now', ?))
      ORDER BY s.items_total DESC LIMIT ?`).bind(`-${months} months`, `-${months} months`, `-${months} months`, Math.max(0, num(s, 'sources_idle_max'))).all()).results : [];
    for (const d of idle) {
        await db.prepare(`UPDATE radar_sources SET active = 0, removed_at = datetime('now'), last_error = ? WHERE id = ?`)
            .bind(`Removed by the monthly refresh: nothing kept for the radar in ${months} months (${d.items_total} items read)`, d.id).run();
        st.idle.push({ name: d.name, read: Number(d.items_total) });
    }
    st.stage = 'propose';
    c.did.push(`Source refresh: health check, ${dead.length} removed as unreachable (${weeks}+ weeks), ${idle.length} removed as idle (nothing kept in ${months} months)`);
}
async function propose(c, st) {
    const { db } = c;
    const all = (await db.prepare(`SELECT id, name, feed_url, site_url, kind, region, active, removed_at, last_error, items_kept, items_total FROM radar_sources`).all()).results;
    // Sites the editor deleted are never proposed again.
    const deleted = await db.prepare(`SELECT value FROM radar_settings WHERE key = 'sources_deleted'`).first();
    const known = new Set([...all.flatMap((r) => [hostOf(r.feed_url), hostOf(r.site_url)]), ...parse(deleted?.value, [])].filter(Boolean));
    const active = all.filter((r) => Number(r.active));
    const count = (key) => active.reduce((m, r) => ((m[String(r[key] ?? '?')] = (m[String(r[key] ?? '?')] ?? 0) + 1), m), {});
    const areas = (await db.prepare(`SELECT grp, COUNT(*) AS n FROM radar_items WHERE status = 'kept' AND collected_at > datetime('now', '-60 days') GROUP BY grp`).all()).results;
    const hand = (await db.prepare(`SELECT url FROM radar_items WHERE (manual = 1 OR source_id IS NULL) AND collected_at > datetime('now', '-120 days') LIMIT 60`).all()).results
        .map((r) => hostOf(r.url)).filter((h) => h && !known.has(h));
    const cands = [];
    for (const h of [...new Set(hand)].slice(0, 5))
        cands.push({ name: h, site_url: `https://${h}/`, kind: 'news', area: '', lens: '', why: 'You added an article from this site by hand' });
    // Sources removed in an earlier month get one more look: some come back.
    for (const r of all.filter((x) => !Number(x.active) && x.removed_at && String(x.last_error ?? '').includes('unreachable')).slice(0, 3))
        cands.push({ recheck: Number(r.id), name: r.name, feed_url: r.feed_url, site_url: r.site_url ?? r.feed_url, why: 'Removed earlier as unreachable: checked again' });
    try {
        const list = active.map((r) => `${r.name} (${hostOf(r.site_url || r.feed_url)}; ${r.kind ?? '?'}; ${r.region ?? '?'}; kept ${r.items_kept}/${r.items_total})`).join('\n');
        const out = await callModel(c.ai, db, {
            role: 'librarian', models: c.p.models.librarian, promptVersion: c.p.version.librarian, runId: c.runId, budget: c.budget,
            system: `${c.p.charter}\n\n${c.p.text.librarian}\n\nReply with one JSON object that follows the schema. No prose outside it.`,
            user: `TASK: PROPOSE up to 12 new sources.\n\nCURRENT SOURCES (${active.length}):\n${list}\n\nBY KIND: ${JSON.stringify(count('kind'))}\nBY REGION: ${JSON.stringify(count('region'))}\nKEPT SIGNALS BY AREA, LAST 60 DAYS: ${JSON.stringify(Object.fromEntries(areas.map((a) => [GROUPS[String(a.grp)] ?? a.grp, Number(a.n)])))}\nAREAS: ${JSON.stringify(GROUPS)}\n\nDo not propose any site already listed. Favour the gaps: thin areas, missing kinds, missing regions.`,
            schema: LIBRARIAN_PROPOSE_SCHEMA, maxTokens: 3500,
            validate: (d) => (Array.isArray(d?.candidates) ? null : 'no candidates list'),
        });
        for (const x of out.data.candidates ?? []) {
            const site = safeUrl(x.site_url) ? String(x.site_url) : null;
            const feed = x.feed_url && safeUrl(x.feed_url) ? String(x.feed_url) : null;
            const h = hostOf(site || feed);
            if (!h || known.has(h) || cands.some((y) => hostOf(y.site_url || y.feed_url) === h))
                continue;
            cands.push({ name: clip(x.name, 80), site_url: site || feed, feed_url: feed, kind: KINDS.includes(x.kind) ? x.kind : 'news', region: clip(x.region, 20) || null, area: x.area, lens: clip(x.lens, 160), why: clip(x.why, 200) });
        }
    }
    catch (e) {
        c.errors.push(`refresh propose: ${String(e).slice(0, 200)}`);
    }
    st.candidates = cands.slice(0, MAX_CANDIDATES).map((x, i) => ({ ...x, id: i + 1, checked: false }));
    st.stage = st.candidates.length ? 'verify' : 'done';
    if (st.stage === 'done')
        st.finished_at = new Date().toISOString();
    c.did.push(`Source refresh: ${st.candidates.length} candidate sources to check`);
}
async function verify(c, st) {
    const { db } = c;
    const todo = st.candidates.filter((x) => !x.checked).slice(0, VERIFY_PER_RUN);
    for (const x of todo) {
        x.checked = true;
        const res = await check(db, x);
        if (!res.ok) {
            st.rejected.push({ name: x.name, why: res.why });
            continue;
        }
        if (x.recheck) {
            await db.prepare(`UPDATE radar_sources SET active = 1, removed_at = NULL, fails = 0, failing_since = NULL, last_status = 'ok', last_error = NULL WHERE id = ?`).bind(x.recheck).run();
            st.reinstated.push({ name: x.name });
            continue;
        }
        st.verified.push({ id: x.id, name: x.name, site_url: x.site_url, feed: res.feed, kind: x.kind, region: x.region, area: x.area, lens: x.lens, why: x.why, titles: res.titles, newest: res.newest });
    }
    const left = st.candidates.filter((x) => !x.checked).length;
    if (!left)
        st.stage = st.verified.length ? 'judge' : 'done';
    if (st.stage === 'done')
        st.finished_at = new Date().toISOString();
    c.did.push(`Source refresh: checked ${todo.length} candidates (${left} left)`);
}
/** A candidate passes when robots.txt lets us read its feed and the feed parses, has items and is recent. */
export async function check(db, x) {
    let feed = x.feed_url ? String(x.feed_url) : null;
    let r = feed ? await fetchFeed(feed) : { ok: false, items: [] };
    if (!r.ok) {
        const d = await discoverFeed(String(x.site_url || x.feed_url));
        if (!d.feed)
            return { ok: false, why: d.error ?? 'no feed found' };
        feed = d.feed;
        r = await fetchFeed(feed);
    }
    if (!r.ok)
        return { ok: false, why: r.error ?? 'feed unreadable' };
    if (!feed || !(await mayRead(db, feed).catch(() => false)))
        return { ok: false, why: 'robots.txt does not allow reading the feed' };
    if (r.items.length < 3)
        return { ok: false, why: `only ${r.items.length} items in the feed` };
    const dates = r.items.map((i) => Date.parse(String(i.published ?? '') + 'Z')).filter(Number.isFinite);
    const newest = dates.length ? Math.max(...dates) : null;
    if (newest && newest < Date.now() - RECENT_DAYS * 86400000)
        return { ok: false, why: `nothing new since ${new Date(newest).toISOString().slice(0, 10)}` };
    return { ok: true, feed, titles: r.items.slice(0, 8).map((i) => clip(i.title, 140)), newest: newest ? new Date(newest).toISOString().slice(0, 10) : null };
}
async function judge(c, st) {
    const { db, s } = c;
    const max = Math.max(0, num(s, 'sources_add_max'));
    let verdicts = [];
    try {
        const out = await callModel(c.ai, db, {
            role: 'librarian', models: c.p.models.librarian, promptVersion: c.p.version.librarian, runId: c.runId, budget: c.budget,
            system: `${c.p.charter}\n\n${c.p.text.librarian}\n\nReply with one JSON object that follows the schema. No prose outside it.`,
            user: `TASK: JUDGE these verified feeds on their recent headlines. One verdict per id.\n\n${JSON.stringify(st.verified.map((v) => ({ id: v.id, name: v.name, site: hostOf(v.site_url || v.feed), kind: v.kind, why_proposed: v.why, recent_headlines: v.titles })))}`,
            schema: LIBRARIAN_JUDGE_SCHEMA, maxTokens: 2500,
            validate: (d) => (Array.isArray(d?.verdicts) ? null : 'no verdicts'),
        });
        verdicts = out.data.verdicts ?? [];
    }
    catch (e) {
        c.errors.push(`refresh judge: ${String(e).slice(0, 200)}`);
    }
    const byId = new Map(verdicts.map((v) => [Number(v.id), v]));
    const ranked = st.verified
        .map((v) => ({ v, j: byId.get(Number(v.id)) }))
        .filter(({ v, j }) => {
        const ok = !!j && !!j.keep && Number(j.relevance) >= 7;
        if (!ok)
            st.rejected.push({ name: v.name, why: j ? clip(j.why, 200) || `relevance ${j.relevance}/10` : 'not judged' });
        return ok;
    })
        .sort((a, b) => Number(b.j.relevance) - Number(a.j.relevance));
    const auto = on(s, 'sources_auto_add');
    for (const [i, { v, j: jj }] of ranked.entries()) {
        const j = jj;
        if (i >= max) {
            st.rejected.push({ name: v.name, why: `relevant (${j.relevance}/10) but over this month's limit of ${max}` });
            continue;
        }
        const weight = Math.min(4, Math.max(1, Number(j.weight) || 2));
        await db.prepare(`INSERT INTO radar_sources (name, feed_url, site_url, kind, region, weight, lens, added_by, active) VALUES (?, ?, ?, ?, ?, ?, ?, 'refresh', ?)
        ON CONFLICT(feed_url) DO NOTHING`)
            .bind(clip(v.name, 80), v.feed, v.site_url ?? null, KINDS.includes(j.kind) ? j.kind : v.kind ?? 'news', v.region ?? null, weight, clip(j.lens || v.lens, 160) || null, auto ? 1 : 0).run();
        st.added.push({ name: v.name, weight, relevance: Number(j.relevance), why: clip(j.why, 200), active: auto });
    }
    st.stage = 'done';
    st.finished_at = new Date().toISOString();
    c.did.push(`Source refresh done: ${st.added.length} ${auto ? 'added' : 'proposed'}, ${st.removed.length + st.idle.length} removed, ${st.reinstated.length} reinstated`);
}
