// Shared radar admin pages (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// The site's words come from SITE.admin in ../radar/profile.js; the page shell from useRadarAdmin({ page }).
/**
 * /admin/radar (D50): the radar's control room (the shared admin kit, D68; the site's words come from SITE.admin).
 *
 *   /admin/radar             overview: needs you, the week's funnel, AI use and cost, runs, run buttons
 *   /admin/radar/editions    editions (monthly or weekly); /admin/radar/edition?id= to read, edit, publish, send back or discard
 *   /admin/radar/trends      the live radar: edit a trend by hand, retire it
 *   /admin/radar/signals     every collected item by status; /admin/radar/item?id= for each agent's output; add an article by hand
 *   /admin/radar/sources     the sources: add (site or feed address), test, weight, pause
 *   /admin/radar/prompts     the charter and each agent's prompt and models, versioned; a playground to test them
 *   /admin/radar/settings    switches, budget, schedule and thresholds
 *   /admin/radar/runs        every run and every model call (the audit trail)
 */
import { card, empty, esc, n, notice, pill, redirect, tbl, when } from './ui.js';
import { CHARTER, GROUPS, MODELS, PROMPTS, RINGS, ROLE_INFO, ROLES, SETTINGS, SITE } from '../radar/profile.js';
import { ensureRadar, isoWeek, neuronsToday, nextEditionAt, num, on, parse, periodWord, prompts, radarSettings, SCHEDULE_SETTINGS, setRadarSetting, slugify, urlKey, titleKey } from './radar-db.js';
import { analyseItem, lockHolder, publishEdition, withdrawEdition, runRadar, stopRuns, STRATEGIST_SCHEMA } from './radar-pipeline.js';
import { liveTrends, weights } from './radar-momentum.js';
import { lastRefresh } from './radar-librarian.js';
import { RADAR_PROGRESS_HEAD, radarProgress, radarResponse, radarRunState, radarSummary, readRadar } from './index.js';
import { PACK_SLUGS, RADAR_PACKS } from '../radar/profile.js';
import { DEEPDIVE_SCHEMA, DESK_SCHEMA_PUBLIC, FOCUS_PENDING, findStories, focusRow, itemsForTopic, publishedFocus } from './radar-story.js';
import { discoverFeed, fetchFeed, getText, mayRead, plainError, safeUrl, textOf } from './radar-feeds.js';
import { aiBlockedUntil, callModel, usd } from './radar-ai.js';
import { editionReserve } from './radar-pipeline.js';
import { LEVEL_LABEL, trendConfidences } from './radar-confidence.js';
import { MONTHLY_STATE, diveEdition, editionDives, monthKey, monthlyHtml } from './radar-monthly.js';
import { weekUrl } from './radar-public.js';
import { configureAgents } from './radar-agents.js';
import { activateVersion, checkOf, discardVersion, draftCounts, lineDiff, promptChanges, promptVersions, saveDraft, STATUS_LABEL, TEST_COST, TEST_SIZE, TESTED, testVersion, versionStats } from './radar-prompts.js';
import { MODEL_CATALOG } from './agents.js';
import { addFeedback, changesDiff, editionVersions, FEEDBACK_ROLES, feedbackList, saveVersion, VERSION_SOURCE, wordDiff } from './radar-editorial.js';
/** The site's own words and hooks (D68): SITE.admin in the profile; the page shell comes from useRadarAdmin. */
const A = SITE.admin;
const WHY = SITE.fields.why.keep, IMPL = SITE.fields.implication.keep, LENS = SITE.fields.lens.keep;
const LENS_AREAS = Object.keys(SITE.lens);
const LENS_RE = new RegExp(`^(${LENS_AREAS.join('|')})\\s*:\\s*(.+)$`, 'i');
let page = () => { throw new Error('useRadarAdmin({ page }) was not called'); };
let afterToggle = () => { };
/** The radar's own pages, shown as tabs on every radar page when the site's menu holds a single Radar entry (o.tabs). */
export const RADAR_TABS = [['/admin/radar', 'Overview'], ['/admin/radar/editions', 'Editions'], ['/admin/radar/trends', 'Trends'], ['/admin/radar/signals', 'Signals'], ['/admin/radar/sources', 'Sources'], ['/admin/radar/agents', 'Agents'], ['/admin/radar/prompts', 'Prompts'], ['/admin/radar/settings', 'Settings']];
/** The tab strip of the radar pages: the current one is the longest matching path. */
export function radarTabs(path) {
    const on = RADAR_TABS.map(([p]) => p).filter((p) => path === p || path.startsWith(`${p}/`)).sort((a, b) => b.length - a.length)[0];
    return `<nav class="seg tabs radar-tabs" aria-label="${esc(A.name)}">${RADAR_TABS.map(([p, l]) => `<a href="${p}"${p === on ? ' class="on" aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
}
/**
 * Gives the radar admin the site's page shell (createAdmin().page) and an optional hook after a switch changes.
 * tabs: true puts the radar's pages in a tab strip on top of each radar page, so the site's menu needs one entry.
 */
export function useRadarAdmin(o) {
    page = o.tabs ? (v, p) => o.page(v, String(v.path).startsWith('/admin/radar') ? { ...p, body: `${radarTabs(v.path)}${p.body ?? ''}` } : p) : o.page;
    if (o.afterToggle)
        afterToggle = o.afterToggle;
    configureAgents({ page, agents: o.agents });
}
const form = async (req) => (await req.formData().catch(() => null)) ?? new FormData();
const back = (path, m, hash = '') => redirect(`${path}${path.includes('?') ? '&' : '?'}msg=${encodeURIComponent(m)}${hash}`);
const f = (label, input, hint = '') => `<div class="field"><label>${label}${hint ? ` <span class="hint">${hint}</span>` : ''}</label>${input}</div>`;
const clip = (s, max) => { const t = String(s ?? ''); return t.length > max ? t.slice(0, max - 1) + '…' : t; };
const STATUS_TONE = { kept: 'ok', shortlisted: 'info', dropped: 'warn', error: 'bad', ready: 'ok', published: 'ok', failed: 'bad', drafting: 'info', reviewing: 'info', revising: 'info', discarded: '' };
const st = (s) => pill(esc(s), STATUS_TONE[String(s)] ?? '');
/** An edition's status in plain words (D69): the agents work on their own until it is ready to publish. */
export const EDITION_STATUS = { drafting: 'Agents writing', reviewing: 'Agents checking', revising: 'Agents fixing', ready: 'Ready to publish', publishing: 'Publishing', published: 'Published', failed: 'Stopped: needs you', discarded: 'Discarded' };
const WORKING = ['drafting', 'reviewing', 'revising'];
const edSt = (s) => pill(EDITION_STATUS[String(s)] ?? esc(s), STATUS_TONE[String(s)] ?? '');
const money = (neurons) => `$${usd(Math.max(0, neurons - 0)).toFixed(neurons > 10000 ? 2 : 3)}`;
/** The kit confirms whole forms; these pages also confirm single buttons (Publish, Discard, Retire). */
const BUTTON_CONFIRM = `<script>document.addEventListener('click', (e) => { const b = e.target.closest('button[data-confirm]'); if (b && !confirm(b.dataset.confirm)) e.preventDefault(); });</script>`;
const neur = (x) => Math.round(Number(x ?? 0)).toLocaleString('en-GB');
async function setup(env) {
    await ensureRadar(env.DB);
    return env.DB;
}
// Run progress -----------------------------------------------------------------------------------------------------
const STAGE_LABEL = { tidy: 'Tidy up', edition: 'Edition', monthly: 'Deep dives', sources: 'Source refresh', collect: 'Collect', scout: 'Scout', analyse: 'Analyse' };
/**
 * GET /admin/radar/progress?after=<run id>: the run started after that id (or the one in progress), with its steps,
 * what it has done so far and its model calls, for the progress bar on the overview. JSON, never cached.
 */
export async function runProgress(env, url) {
    const db = await setup(env);
    const after = Number(url.searchParams.get('after') ?? '');
    const last = await db.prepare(`SELECT MAX(id) AS id FROM radar_runs`).first();
    const r = Number.isFinite(after) && url.searchParams.has('after')
        ? await db.prepare(`SELECT * FROM radar_runs WHERE id > ? ORDER BY id LIMIT 1`).bind(after).first()
        : await db.prepare(`SELECT * FROM radar_runs WHERE finished_at IS NULL AND started_at > datetime('now', '-15 minutes') ORDER BY id DESC LIMIT 1`).first();
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
    // No open run: say whether the lock is held all the same (a run that stopped before it began), so the panel offers to clear it.
    if (!r)
        return new Response(JSON.stringify({ last: Number(last?.id ?? 0), run: null, lockUntil: url.searchParams.has('after') ? null : (await lockHolder(db)).lockUntil }), { headers });
    const [callRows, lock] = await Promise.all([
        db.prepare(`SELECT role, model, ok, ms, neurons, at FROM radar_calls WHERE run_id = ? ORDER BY id`).bind(r.id).all(),
        db.prepare(`SELECT value FROM radar_settings WHERE key = 'lock'`).first(),
    ]);
    const calls = callRows.results;
    const plan = String(r.plan ?? 'tidy,edition,collect,scout,analyse').split(',').filter(Boolean);
    const started = Date.parse(String(r.started_at).replace(' ', 'T') + 'Z');
    const ended = r.finished_at ? Date.parse(String(r.finished_at).replace(' ', 'T') + 'Z') : Date.now();
    // Last sign of life: the start or the last model call. A model call can take two minutes, a step a little more.
    const lastSign = Math.max(started, ...calls.map((c) => Date.parse(String(c.at).replace(' ', 'T') + 'Z') || 0));
    return new Response(JSON.stringify({
        last: Number(last?.id ?? 0),
        run: {
            id: r.id, trigger: r.trigger, startedAt: r.started_at, done: !!r.finished_at, stage: r.finished_at ? 'done' : String(r.stage ?? plan[0] ?? ''), seconds: Math.max(0, Math.round((ended - started) / 1000)),
            steps: plan.map((k) => ({ key: k, label: STAGE_LABEL[k] ?? k })), did: String(r.did ?? '').split('\n').filter(Boolean), errors: String(r.errors ?? '').split('\n').filter(Boolean),
            calls: calls.map((c) => ({ role: ROLE_INFO[c.role]?.label ?? String(c.role), model: String(c.model ?? '').split('/').pop(), ok: !!c.ok, seconds: Math.round(Number(c.ms ?? 0) / 100) / 10 })),
            neurons: Math.round(calls.reduce((a, c) => a + Number(c.neurons ?? 0), 0)),
            idle: r.finished_at ? 0 : Math.max(0, Math.round((Date.now() - lastSign) / 1000)),
            lockUntil: !r.finished_at && lock?.value ? String(lock.value) : null,
        },
    }), { headers });
}
/**
 * The progress panel (shared admin kit, radar.js): a Run form is sent in the background while the page polls
 * /admin/radar/progress once a second and shows the steps, each model call as it finishes and the time taken. A run
 * already in progress (the Cron's) is shown on arrival too. It works on the site and inside the dashboard.
 */
const RUN_PROGRESS = RADAR_PROGRESS_HEAD;
// Overview ---------------------------------------------------------------------------------------------------------
/** What each Run button usually costs: the median-ish (average) neurons of the last two weeks' runs of that kind, when they used AI. */
async function usualCosts(db) {
    const rows = (await db.prepare(`SELECT CASE WHEN plan IN ('collect', 'scout', 'analyse', 'edition', 'sources') THEN plan WHEN plan LIKE 'tidy%' THEN 'all' END AS k,
      AVG(neurons) AS n FROM radar_runs WHERE started_at > datetime('now', '-14 days') AND neurons > 0 AND plan IS NOT NULL GROUP BY k`).all().catch(() => ({ results: [] }))).results;
    return Object.fromEntries(rows.filter((x) => x.k).map((x) => [String(x.k), Math.round(Number(x.n))]));
}
/**
 * The Today strip (D64): today's spend against the cap, the edition reserve, whether AI is paused, and when the
 * allowance resets, so the admin sees at a glance whether pressing a button will work.
 */
async function todayStrip(db, s, blocked, costs) {
    const [today, reserve] = await Promise.all([
        db.prepare(`SELECT COALESCE(SUM(neurons), 0) AS n, COUNT(*) AS calls, SUM(ok = 0) AS bad FROM radar_calls WHERE at >= date('now')`).first(),
        editionReserve(db, s),
    ]);
    const spent = Math.round(Number(today?.n ?? 0)), cap = num(s, 'daily_neurons');
    const left = cap ? Math.max(0, cap - spent - reserve) : null;
    const now = new Date();
    const mins = Math.round((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 60000);
    const resetIn = `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min`;
    const pct = (x) => (cap ? Math.min(100, Math.max(0, (x / cap) * 100)) : 0);
    const state = blocked ? pill(`AI paused until ${blocked.slice(11, 16)} UTC`, 'bad')
        : cap && spent >= cap ? pill('Daily budget reached', 'bad')
            : cap && left === 0 ? pill(reserve ? 'Only the edition can use AI today' : 'Budget nearly spent', 'mid')
                : pill('AI available', 'ok');
    const bar = cap ? `<div title="${neur(spent)} of ${neur(cap)} neurons used today" style="position:relative;height:10px;border-radius:5px;background:var(--grid);overflow:hidden;margin:8px 0 6px">
<i style="position:absolute;inset:0 auto 0 0;width:${pct(spent).toFixed(1)}%;background:${spent >= cap ? 'var(--red)' : 'var(--blue)'}"></i>
${reserve ? `<i style="position:absolute;inset:0 0 0 auto;width:${pct(reserve).toFixed(1)}%;background:repeating-linear-gradient(135deg,var(--amber-b) 0 4px,transparent 4px 8px);border-left:1px solid var(--amber)"></i>` : ''}</div>` : '';
    const usual = ['all', 'collect', 'scout', 'analyse', 'edition'].filter((k) => costs[k]).map((k) => `${({ all: 'full step', collect: 'collect', scout: 'scout', analyse: 'analyse', edition: 'edition' })[k]} about ${neur(costs[k])}`).join(', ');
    return card('Today', `<div class="actions" style="justify-content:space-between"><span><b style="font:500 24px var(--serif)">${neur(spent)}</b> <span class="muted">${cap ? `of ${neur(cap)} neurons` : 'neurons (no cap)'}</span></span>${state}</div>${bar}
<p class="muted" style="margin:0">${n(today?.calls)} model call${Number(today?.calls) === 1 ? '' : 's'}${Number(today?.bad) ? `, ${n(today?.bad)} failed` : ''}${left != null ? ` · ${neur(left)} left for routine work` : ''}${reserve ? ` · ${neur(reserve)} kept for this week's edition (striped)` : ''} · the allowance resets at 00:00 UTC (7 AM Bangkok), in ${resetIn}.</p>
${usual ? `<p class="muted" style="margin:4px 0 0">Usual cost of a run, last two weeks: ${usual} neurons. The account allows 10,000 a day across all three sites.</p>` : ''}`);
}
export async function radarOverview(env, url, v, badges) {
    const db = await setup(env);
    const s = await radarSettings(db);
    const [d, runs] = await Promise.all([
        radarData(env).then((x) => readRadar({ v: 1, ...x })),
        db.prepare(`SELECT * FROM radar_runs ORDER BY id DESC LIMIT 12`).all(),
    ]);
    const blocked = await aiBlockedUntil(db);
    const costs = await usualCosts(db);
    const cost = (k) => (costs[k] ? ` (usually about ${neur(costs[k])} neurons)` : '');
    const steps = [['all', 'Run one full step', 'Edition (if due), collect, scout and analyse, as the Cron does'], ['collect', 'Collect', 'Read the sources that are due'], ['scout', 'Scout', 'Triage one batch of new items'], ['analyse', 'Analyse', 'Analyst and challenger on the best shortlisted items']];
    const buttons = steps.map(([k, l, t]) => `<form method="post" action="/admin/radar/run" class="inline"><input type="hidden" name="only" value="${k}"><button type="submit" class="sm${k === 'all' ? ' primary' : ''}" title="${esc(t + cost(k))}" data-busy="Running…">${l}</button></form>`).join(' ');
    const draftBtn = `<form method="post" action="/admin/radar/run" class="inline" data-confirm="Draft an edition now from the ${n(d.waiting)} kept signals, without waiting for the edition day? The strategist and reviewer run (a few hundred neurons)."><input type="hidden" name="only" value="edition"><input type="hidden" name="force" value="1"><button type="submit" class="sm" data-busy="Drafting… (up to a few minutes)">Draft an edition now</button></form>`;
    // While the radar is empty, one click seeds it (D54): a first edition of 8 to 12 trends, reviewed, then approved by you.
    const baselineBtn = d.trends.length ? '' : `<form method="post" action="/admin/radar/run" class="inline" data-confirm="Draft a baseline edition now? The strategist proposes 8 to 12 lasting trends from the ${n(d.waiting)} kept signals and the long-term record; the reviewer checks it and you approve it before anything is public (about 1,000 to 2,000 neurons). Keep this page open until it finishes."><input type="hidden" name="only" value="edition"><input type="hidden" name="baseline" value="1"><button type="submit" class="sm primary" data-busy="Drafting the baseline… (a few minutes)">Draft a baseline edition</button></form>`;
    const sw = (key, label) => `<form method="post" action="/admin/radar/settings/toggle" class="inline"><input type="hidden" name="key" value="${key}"><button type="submit" class="sm">${on(s, key) ? 'Turn off' : 'Turn on'}</button></form> ${label}: ${on(s, key) ? pill('On', 'ok') : pill('Off')}`;
    const runRows = runs.results.map((r) => `<tr><td class="nowrap">${when(r.started_at)}</td><td>${esc(r.trigger)}</td><td>${esc(r.did ?? 'running').replace(/\n/g, '<br>')}${r.errors ? `<div class="muted" style="color:var(--bad)">${esc(r.errors).replace(/\n/g, '<br>')}</div>` : ''}</td><td class="num">${neur(r.neurons)}</td></tr>`).join('') || empty(4, 'No run yet. The first Cron run starts within 30 minutes of the deploy, or press Run one full step.');
    // The same overview as the dashboard's Radar page (admin-kit radarSummary, D55), without its link back to this page.
    const summary = radarSummary(d, { run: false }).replace(/<a class="btn sm" href="\/admin\/radar">Open the radar admin<\/a>\s*/, '');
    const run = card('Run', `${radarRunState(d)}<p class="muted" style="margin:8px 0 0">${esc(scheduleText(s, new Date(), await takenWeeks(db)))} <a href="/admin/radar/settings">Change the schedule</a>.</p><p class="muted" style="margin:8px 0 0">The buttons below run a step now, whatever the schedule (each uses AI allowance). A step can take a minute or two.</p><div class="actions">${buttons}</div><div class="actions" style="margin-top:10px">${baselineBtn} ${draftBtn}</div>${baselineBtn ? '<p class="muted" style="margin:8px 0 0">The radar is empty. A baseline edition seeds it once with 8 to 12 trends; after that, each edition moves it by degrees.</p>' : ''}${radarProgress()}
<p style="margin:14px 0 0">${sw('enabled', 'Scheduled runs')}</p><p style="margin:8px 0 0">${sw('public', 'Public Radar page')} ${on(s, 'public') ? '<a href="/radar">Open /radar</a>' : '<a href="/radar?preview">Preview /radar</a>'}</p>`);
    const body = `${await runNotice(db, url)}
${blocked ? `<div class="note warn">AI paused: Cloudflare refused a call because the account's daily AI allowance is spent. No AI calls until ${esc(blocked.slice(11, 16))} UTC${blocked.slice(0, 10) !== new Date().toISOString().slice(0, 10) ? ` on ${esc(blocked.slice(0, 10))}` : ''}; sources are still collected, and no item is marked as failed meanwhile.</div>` : ''}
${await todayStrip(db, s, blocked, costs)}
${summary}
<div class="cols">
${run}
${card('Recent runs', tbl('<th>Started</th><th>By</th><th>What it did</th><th class="num">Neurons</th>', runRows), { flush: true, actions: '<a class="btn sm" href="/admin/radar/runs">All runs and model calls</a>' })}
</div>`;
    return page(v, { title: A.name, sub: `Collected daily, filtered by agents, published ${periodWord(s) === 'month' ? 'monthly' : 'weekly'} after your approval`, body, badges, periodic: false, head: RUN_PROGRESS });
}
const utc = (t) => String(t ?? '').slice(11, 19);
const ago = (t) => {
    const s = Math.max(0, Math.round((Date.now() - Date.parse(String(t).replace(' ', 'T') + 'Z')) / 1000));
    return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
};
/** "a scheduled run (#51), on Collect, started at 02:00:40 UTC (5 s ago)" */
export const busyText = (b) => `${b.trigger === 'cron' ? 'a scheduled run' : 'a run started from the admin'} (#${b.id}), on ${STAGE_LABEL[b.stage] ?? 'its first step'}, started at ${utc(b.startedAt)} UTC (${ago(b.startedAt)} ago)`;
export async function radarRun(req, env) {
    const fd = await form(req);
    const only = String(fd.get('only') || 'all');
    const r = await runRadar(env, 'admin', { only: only === 'all' ? undefined : only, forceEdition: fd.get('force') === '1', baseline: fd.get('baseline') === '1' });
    // An edition page's Continue now comes back to that page (D69).
    const ask = String(fd.get('back') ?? '');
    const back = /^\/admin\/radar\/edition\?id=\d+$/.test(ask) ? ask : `/admin/radar${only === 'sources' ? '/sources' : ''}`;
    // Refused: say exactly what holds the lock (D60). The overview rewrites this once that run has ended (?busy=<id>).
    if (r.skipped === 'another run is in progress') {
        const m = r.busy
            ? `Not run: ${busyText(r.busy)} is still going. Its progress is in the Run card; press again when it ends, or the panel queues your run if you press while it shows.`
            : `Not run: the run lock is held until ${utc(r.lockUntil)} UTC, but no run is going (one stopped before it began). Use "Clear the lock" in the Run card, or wait.`;
        return redirect(`${back}${back.includes('?') ? '&' : '?'}msg=${encodeURIComponent(m)}&tone=warn&busy=${r.busy?.id ?? 0}`);
    }
    const m = r.skipped ? `Not run: ${r.skipped}.` : `${r.did.join('. ') || 'Nothing was due'}.${r.errors.length ? ` Problems: ${r.errors.join('; ')}` : ''} (${neur(r.neurons)} neurons)`;
    return redirect(`${back}${back.includes('?') ? '&' : '?'}msg=${encodeURIComponent(m.slice(0, 1500))}${r.errors.length ? '&tone=warn' : ''}`);
}
/** POST /admin/radar/stop: stop the open run (it ends after its current step) or clear a stuck lock (D60). */
export async function radarStop(env) {
    const ids = await stopRuns(await setup(env));
    return redirect(`/admin/radar?msg=${encodeURIComponent(ids.length
        ? `Stopped run ${ids.map((i) => `#${i}`).join(', ')} and freed the run lock. A run still working ends after the step it is on. You can start a new run now.`
        : 'Freed the run lock (no run was open). You can start a new run now.')}`);
}
/** The notice on the overview: a refusal (?busy=<run id>) is rewritten once the run that caused it has ended. */
async function runNotice(db, url) {
    const msg = url.searchParams.get('msg');
    const busy = Number(url.searchParams.get('busy') ?? '');
    if (url.searchParams.has('busy')) {
        const r = busy ? await db.prepare(`SELECT id, trigger, started_at, finished_at FROM radar_runs WHERE id = ?`).bind(busy).first() : null;
        const { lockUntil } = await lockHolder(db);
        if (r?.finished_at) {
            const secs = Math.max(0, Math.round((Date.parse(String(r.finished_at).replace(' ', 'T') + 'Z') - Date.parse(String(r.started_at).replace(' ', 'T') + 'Z')) / 1000));
            return notice(`Your run did not start because ${r.trigger === 'cron' ? 'a scheduled run' : 'another run'} (#${r.id}) was going. That run has since ended (at ${utc(r.finished_at)} UTC, after ${secs >= 60 ? `${Math.floor(secs / 60)} min ${secs % 60} s` : `${secs} s`})${lockUntil ? '.' : ': you can run now.'}`, lockUntil ? 'warn' : 'ok');
        }
        if (!busy && !lockUntil)
            return notice('Your run did not start because the run lock was held. It has been freed since: you can run now.', 'ok');
    }
    return notice(msg, url.searchParams.get('tone') === 'warn' ? 'warn' : 'ok');
}
export async function radarToggle(req, env) {
    const db = await setup(env);
    const key = String((await form(req)).get('key') || '');
    if (!['enabled', 'public', 'auto_publish', 'fetch_articles', 'monthly'].includes(key))
        return back('/admin/radar', 'Unknown switch.');
    const s = await radarSettings(db);
    await setRadarSetting(db, key, on(s, key) ? 'off' : 'on');
    afterToggle(key, on(s, key) ? 'off' : 'on');
    const label = SETTINGS.find((x) => x.key === key)?.label ?? key;
    return back('/admin/radar', `${label}: ${on(s, key) ? 'off' : 'on'}.`);
}
// Editions ---------------------------------------------------------------------------------------------------------
export async function editionsPage(env, url, v, badges) {
    const db = await setup(env);
    const rows = (await db.prepare(`SELECT id, week, title, status, revisions, review_json, created_at, published_at FROM radar_editions ORDER BY id DESC LIMIT 60`).all()).results;
    const next = (r) => r.status === 'ready' ? `<a class="btn sm primary" href="/admin/radar/edition?id=${r.id}">Open and publish</a>`
        : r.status === 'failed' ? `<a class="btn sm" href="/admin/radar/edition?id=${r.id}">Open</a>`
            : WORKING.includes(String(r.status)) ? '<span class="muted">Nothing: the agents finish it</span>' : '';
    const body = `${notice(url.searchParams.get('msg'))}${card('Editions', tbl('<th>Week</th><th>Title</th><th>Status</th><th>What to do</th><th>Drafted</th><th>Published</th>', rows.map((r) => `<tr><td class="nowrap"><a href="/admin/radar/edition?id=${r.id}">${esc(r.week)}</a></td><td>${esc(r.title ?? '…')}</td><td>${edSt(r.status)}</td><td class="nowrap">${next(r)}</td><td class="nowrap">${when(r.created_at)}</td><td class="nowrap">${r.published_at ? when(r.published_at) : ''}</td></tr>`).join('') || empty(6, 'No edition yet. The strategist drafts one on the edition day once enough signals are kept.')), { flush: true })}`;
    return page(v, { title: 'Editions', sub: 'The agents write, check and fix each edition on their own. You only publish it, or ask for a change. Nothing is public until you publish.', body, badges, periodic: false });
}
export async function editionPage(env, url, v, badges) {
    const db = await setup(env);
    const id = Number(url.searchParams.get('id'));
    const ed = await db.prepare(`SELECT * FROM radar_editions WHERE id = ?`).bind(id).first();
    if (!ed)
        return page(v, { title: 'Edition not found', body: '<div class="note warn">No such edition. <a href="/admin/radar/editions">All editions</a></div>', badges, periodic: false, status: 404 });
    const d = parse(ed.changes_json, { patterns: [], trends: [] });
    const rv = parse(ed.review_json, null);
    const ids = parse(ed.signal_ids, []);
    const signals = ids.length ? (await db.prepare(`SELECT i.id, i.url, i.title, i.signal, i.trend_hint, s.name AS source FROM radar_items i LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results : [];
    const sigName = new Map(signals.map((x) => [Number(x.id), x]));
    const liveW = new Map((await liveTrends(db)).map((t) => [String(t.slug), { strength: Number(t.weight.strength), momentum: String(t.weight.momentum), ring: String(t.ring) }]));
    const focus = await focusCard(db, ed);
    const latestPub = ed.status === 'published' ? await db.prepare(`SELECT id, week FROM radar_editions WHERE status = 'published' ORDER BY published_at DESC, id DESC LIMIT 1`).first() : null;
    const note = parse(ed.note, {});
    const told = String(note.instructions ?? '');
    const versions = await editionVersions(db, id);
    const fbs = await feedbackList(db, { editionId: id, limit: 10 });
    const cmp = versions.find((x) => Number(x.n) === Number(url.searchParams.get('v')));
    // Text is edited once the agents have finished (D69); while they work, an edit would be written over by their next step.
    const working = WORKING.includes(String(ed.status));
    const editable = ed.status === 'ready' || ed.status === 'failed';
    const s = await radarSettings(db);
    const maxRev = num(s, 'max_revisions');
    const ro = editable ? '' : ' disabled';
    const ringSel = (name, val) => `<select name="${name}"${ro}>${Object.entries(RINGS).map(([k, r]) => `<option value="${k}"${k === val ? ' selected' : ''}>${r.label}</option>`).join('')}</select>`;
    const grpSel = (name, val) => `<select name="${name}"${ro}>${Object.entries(GROUPS).map(([k, g]) => `<option value="${k}"${k === val ? ' selected' : ''}>${g}</option>`).join('')}</select>`;
    const ACT = { create: 'New trend', update: 'Update', move: 'Move ring', retire: 'Retire', keep: 'No change' };
    const changes = (d.trends ?? []).map((t, i) => {
        const ev = (t.signal_ids ?? []).map((sid) => sigName.get(sid)).filter(Boolean).map((x) => `<li><a href="/admin/radar/item?id=${x.id}">${esc(clip(x.signal || x.title, 90))}</a> <span class="muted">${esc(x.source ?? '')}</span></li>`).join('');
        if (t.action === 'keep' && !t.guard)
            return `<input type="hidden" name="t${i}_keep" value="1">`;
        const wt = liveW.get(String(t.slug));
        const against = (t.challenge_ids ?? []).map((sid) => sigName.get(sid)).filter(Boolean).map((x) => `<li><a href="/admin/radar/item?id=${x.id}">${esc(clip(x.signal || x.title, 90))}</a> <span class="muted">${esc(x.source ?? '')}</span></li>`).join('');
        const packSel = `<select name="t${i}_packs" multiple size="4" style="width:100%"${ro}>${RADAR_PACKS.map((p) => `<option value="${p.slug}"${(t.packs ?? []).includes(p.slug) ? ' selected' : ''}>${esc(p.title)}</option>`).join('')}</select>`;
        return `<section class="card"><div class="card-h"><div><h2>${pill(ACT[t.action] ?? t.action, t.action === 'create' ? 'ok' : t.action === 'retire' ? 'warn' : 'info')} ${esc(t.name)}</h2><p class="muted">${esc(t.rationale ?? '')}${wt ? ` Weight now ${wt.strength.toFixed(1)}, ${esc(wt.momentum)}, in "${esc(RINGS[wt.ring]?.label ?? wt.ring)}".` : ''}</p>${t.guard ? `<div class="note warn" style="margin:6px 0 0">Stability rule: ${esc(t.guard)}</div>` : ''}</div>
<div class="actions"><label style="font-weight:400"><input type="checkbox" name="t${i}_skip" value="1"${t.skip ? ' checked' : ''}${ro}> Leave this change out</label></div></div><div class="card-b">
${t.action === 'retire' ? '' : `<div class="form2">${f('Name', `<input type="text" name="t${i}_name" value="${esc(t.name)}" maxlength="80"${ro}>`)}${f('Ring', ringSel(`t${i}_ring`, t.ring))}${f('Group', grpSel(`t${i}_group`, t.group))}${f('Horizon', `<input type="text" name="t${i}_horizon" value="${esc(t.horizon ?? '')}" maxlength="20"${ro}>`)}</div>
${f('What is changing', `<textarea class="ta-s" name="t${i}_shift" rows="3"${ro}>${esc(t.shift ?? '')}</textarea>`)}
${f(A.why, `<textarea class="ta-s" name="t${i}_${WHY}" rows="3"${ro}>${esc(t[WHY] ?? '')}</textarea>`)}
<div class="cols">${f('The common view', `<textarea class="ta-s" name="t${i}_consensus" rows="3"${ro}>${esc(t.consensus ?? '')}</textarea>`)}${f('Our view', `<textarea class="ta-s" name="t${i}_our_view" rows="3"${ro}>${esc(t.our_view ?? '')}</textarea>`)}</div>
<div class="cols">${f(A.questions, `<textarea class="ta-s" name="t${i}_questions" rows="3"${ro}>${esc((t.questions ?? []).join('\n'))}</textarea>`, 'one per line')}${f('Signposts to watch', `<textarea class="ta-s" name="t${i}_signposts" rows="3"${ro}>${esc((t.signposts ?? []).join('\n'))}</textarea>`, 'one per line')}</div>`}
${t.action === 'retire' || t.action === 'keep' ? '' : f(A.packs, packSel, A.packsHint)}
${ev ? `<p class="muted" style="margin:0">Supporting evidence</p><ul style="margin:4px 0 0">${ev}</ul>` : '<p class="muted" style="margin:0">No supporting evidence cited.</p>'}
${against ? `<p class="muted" style="margin:8px 0 0">Challenging evidence</p><ul style="margin:4px 0 0">${against}</ul>` : ''}
</div></section>`;
    }).join('');
    const issues = rv?.issues?.length ? `<ul style="margin:0;padding-left:18px">${rv.issues.map((x) => `<li><b>${esc(x.where)}</b>: ${esc(x.problem)} <span class="muted">Fix: ${esc(x.fix)}</span></li>`).join('')}</ul>` : '<p style="margin:0">No issues.</p>';
    const words = String(ed.view ?? '').split(/\s+/).filter(Boolean).length;
    const patterns = (d.patterns ?? []).map((p) => `<li><b>${esc(p.pattern)}</b><br>${esc(p.implication)} <span class="muted">(${(p.signal_ids ?? []).length} signals)</span></li>`).join('');
    const publishBtn = (label = 'Publish') => `<button type="submit" name="do" value="publish" class="primary" data-confirm="Publish this edition, with any edits you made on this page? The radar and the weekly view change on the site${on(s, 'public') ? '' : ' (once the Public Radar page is on)'}.">${label}</button>`;
    const actions = editable ? `<div class="actions"><button type="submit" name="do" value="save" class="sm">Save my edits</button><span class="muted">Publish keeps your edits too.</span></div>` : '';
    const settled = editable;
    // One line on top that says where the edition is and the one thing to do (D69).
    const left = (rv?.issues ?? []).length;
    const continueBtn = `<form method="post" action="/admin/radar/run" class="inline"><input type="hidden" name="only" value="edition"><input type="hidden" name="back" value="/admin/radar/edition?id=${ed.id}"><button type="submit" class="sm${on(s, 'enabled') ? '' : ' primary'}" data-busy="The agents are working… (a minute or two)">Continue now</button></form>`;
    const step = ed.status === 'drafting' ? 'writing the draft'
        : ed.status === 'reviewing' ? `checking the draft${Number(ed.revisions) ? ` (after ${n(ed.revisions)} round${Number(ed.revisions) === 1 ? '' : 's'} of fixes)` : ''}`
            : note.view_only ? 'rewriting the view' : `fixing what the check found (round ${n(Number(ed.revisions) + 1)} of at most ${n(Math.max(maxRev, Number(ed.revisions) + 1))})`;
    const banner = working
        ? `<div class="note" style="display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span><b>${edSt(ed.status)} The agents are ${step}.</b> They write, check and fix the edition on their own, then it comes back here with a Publish button. Nothing to do now. ${on(s, 'enabled') ? 'Scheduled runs finish it within about an hour; Continue now does the next steps at once.' : 'Scheduled runs are off: press Continue now (each press does up to three steps).'}</span>${continueBtn}</div>`
        : ed.status === 'ready'
            ? `<section class="card" style="border-color:var(--green)"><div class="card-b" style="display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap"><div><h2 style="margin:0 0 4px">Ready to publish</h2><p class="muted" style="margin:0">Written by the strategist and checked by the reviewer${Number(ed.revisions) ? `, with ${n(ed.revisions)} round${Number(ed.revisions) === 1 ? '' : 's'} of fixes` : ''}. ${!rv || rv.pass ? 'The last check passed.' : `${n(left)} point${left === 1 ? '' : 's'} the agents could not settle ${left === 1 ? 'is' : 'are'} listed under Points to look at. ${left === 1 ? 'It does' : 'They do'} not stop you publishing.`} You can edit any text below first, or <a href="#change">ask for a change</a>.</p></div>${publishBtn('Publish this edition')}</div></section>`
            : ed.status === 'failed'
                ? `<div class="note warn"><b>The agents stopped on this edition.</b> ${ed.changes_json ? 'You can publish the last draft as it stands, or' : 'You can'} <a href="#change">start it over</a>. ${ed.error ? `<span class="muted">(${esc(clip(String(ed.error), 200))})</span>` : ''}${ed.changes_json ? ` ${publishBtn('Publish the last draft')}` : ''}</div>`
                : ed.status === 'published' ? `<div class="note"><b>Published</b> ${when(ed.published_at)}. <a href="${esc(weekUrl(ed.week))}">See it on the site</a>. To change it, use Change this published edition on the right.</div>` : '';
    const diffHtml = cmp ? (() => {
        const parts = wordDiff(String(cmp.view ?? ''), String(ed.view ?? ''));
        const changed = parts.some((x) => x.op !== '=');
        const view = parts.map((x) => x.op === '=' ? esc(x.text) : x.op === '+' ? `<ins>${esc(x.text)}</ins>` : `<del>${esc(x.text)}</del>`).join('').replace(/\n/g, '<br>');
        const trendLines = changesDiff(parse(cmp.changes_json, null), d);
        return card(`Version ${n(cmp.n)} compared with the draft now`, `<p class="muted" style="margin-top:0">${esc(VERSION_SOURCE[String(cmp.source)] ?? cmp.source)}, ${when(cmp.at)}. <del>Struck</del> words are only in version ${n(cmp.n)}; <ins>underlined</ins> words are only in the draft now. <a href="/admin/radar/edition?id=${id}">Close</a></p>
${String(cmp.title ?? '') !== String(ed.title ?? '') ? `<p><b>Title</b>: <del>${esc(cmp.title)}</del> <ins>${esc(ed.title)}</ins></p>` : ''}
<div class="vdiff">${changed ? view : '<p class="muted">The view is the same.</p>'}</div>
<p style="margin:12px 0 4px"><b>Changes to the radar</b></p>${trendLines.length ? `<ul style="margin:0;padding-left:18px">${trendLines.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="muted" style="margin:0">The same.</p>'}
${editable && settled ? `<div class="actions"><button type="submit" name="do" value="restore:${cmp.n}" class="sm" data-confirm="Put version ${cmp.n} back as the draft? The draft now is kept as a version, so you can come back to it.">Restore version ${n(cmp.n)}</button></div>` : ''}`);
    })() : '';
    const versionsCard = versions.length ? card(`Versions (${versions.length})`, tbl('<th>#</th><th>What, when</th><th>Reviewer</th><th></th>', versions.map((x, i) => {
        const r = parse(x.review_json, null);
        return `<tr><td>${n(x.n)}</td><td>${esc(VERSION_SOURCE[String(x.source)] ?? x.source)}<div class="muted" style="font-size:12px;white-space:normal">${when(x.at)}${x.label ? ` · ${esc(clip(x.label, 120))}` : ''}</div></td><td>${r ? (r.pass ? pill('Passed', 'ok') : pill(`${(r.issues ?? []).length} issues`, 'warn')) : ''}</td><td class="nowrap">${i === 0 ? '<span class="muted">now</span>' : `<a href="/admin/radar/edition?id=${id}&v=${x.n}#compare">Compare</a>`}</td></tr>`;
    }).join('')), { flush: true }) : '';
    const fbCard = card('Tell the strategist', `<p class="muted" style="margin-top:0">Your verdict on this edition is kept and given to the strategist in its next drafts as one of "the editor's recent corrections" (the last 8 notes, 90 days).</p>
${f('What was right or wrong', '<textarea class="ta-s" name="fb_note" rows="2" placeholder="For example: too many new trends for one week; good use of the regulator signals"></textarea>')}
<div class="actions"><button type="submit" name="do" value="fb_good" class="sm">Right: keep doing this</button><button type="submit" name="do" value="fb_wrong" class="sm">Wrong: do it differently</button></div>
${fbs.length ? `<ul style="margin:10px 0 0;padding-left:18px">${fbs.map((x) => `<li>${x.verdict === 'good' ? pill('Right', 'ok') : pill('Wrong', 'warn')} ${esc(x.note ?? '')} <span class="muted">${when(x.at)}</span></li>`).join('')}</ul>` : ''}`);
    // The edition's deep dives (D72): written by the agents after it is published, then added to its page.
    const dv = ed.status === 'published' ? await editionDives(db, id, true) : null;
    const divesDue = !dv && ed.status === 'published' && on(s, 'monthly') && Number((await diveEdition(db).catch(() => null))?.id) === id;
    const dives = dv ? card('Deep dives', `<p style="margin-top:0">${pill(MONTHLY_STATE[String(dv.state)] ?? String(dv.state), dv.state === 'published' ? 'ok' : dv.state === 'ready' ? 'info' : dv.state === 'failed' ? 'bad' : 'mid')} ${dv.state === 'published' ? 'On this edition’s page.' : dv.state === 'ready' ? 'Read them, then publish them onto this edition’s page.' : dv.state === 'discarded' ? '' : 'The agents write one part per run; they join this edition’s page when done.'}</p>
<p style="margin:0"><a class="btn sm${dv.state === 'ready' ? ' primary' : ''}" href="/admin/radar/monthly?id=${dv.id}">${dv.state === 'ready' ? 'Review and publish the deep dives' : 'Open the deep dives'}</a></p>`)
        : divesDue ? card('Deep dives', '<p style="margin:0" class="muted">The agents start the deep dives on the topics that moved most at the next runs: about 12 calls over two or three days, then they join this edition’s page.</p>') : '';
    const body = `${notice(url.searchParams.get('msg'))}
${ed.error && ed.status !== 'failed' ? `<div class="note warn">Last error (the agents try again at the next run): ${esc(ed.error)}</div>` : ''}
<style>.vdiff{line-height:1.6;font-size:14px}.vdiff ins,.card ins{background:var(--green-50);color:var(--ink);text-decoration:underline;text-decoration-color:var(--green)}.vdiff del,.card del{background:var(--red-50);color:var(--muted)}</style>
${working ? banner : ''}
<form method="post" action="/admin/radar/edition/save"><input type="hidden" name="id" value="${ed.id}">
${working ? '' : banner}
${diffHtml ? `<div id="compare">${diffHtml}</div>` : ''}
<div class="split"><div>
${card('The view', `${f('Title', `<input type="text" name="title" value="${esc(ed.title ?? '')}" maxlength="140" style="width:100%"${ro}>`)}${f('View', `<textarea name="view" rows="16" style="font-family:inherit;font-size:14px"${ro}>${esc(ed.view ?? '')}</textarea>`, `${words} words; blank line between paragraphs; **bold** allowed`)}${actions}`)}
${patterns ? card('Patterns the strategist found', `<ol style="margin:0;padding-left:18px">${patterns}</ol>`) : ''}
</div><div>
${dives}
${card('Status', `<p style="margin:0">${edSt(ed.status)} · week ${esc(ed.week)} · ${n(ed.revisions)} round${Number(ed.revisions) === 1 ? '' : 's'} of fixes</p>${ed.published_at ? `<p class="muted">Published ${when(ed.published_at)}</p>` : ''}`)}
${card(rv ? (rv.pass ? 'Check: passed' : working ? 'Check: being fixed' : 'Points to look at') : 'Check', rv ? `${rv.summary ? `<p style="margin-top:0">${esc(rv.summary)}</p>` : ''}${!rv.pass && !working && left ? `<p class="muted" style="margin-top:0">The agents fixed what they could in ${n(ed.revisions)} round${Number(ed.revisions) === 1 ? '' : 's'}. These remain; read them, edit the text if you agree, and publish.</p>` : ''}${issues}` : '<p class="muted" style="margin:0">Not checked yet.</p>')}
${editable ? `<div id="change">${card('Ask for a change', `${told ? `<p class="muted" style="margin-top:0">Drafted with your instructions: ${esc(told)}</p>` : ''}<p class="muted" style="margin-top:0">Small fixes: edit the text on this page and publish. Anything bigger: say it here, and the agents make the change, check it again and bring it back ready to publish.</p>${f('What should change', `<textarea class="ta-s" name="notes" rows="3" placeholder="For example: add a trend on …; merge two trends into one; lead with another story; a shorter weekly view"></textarea>`, 'To change the big story of the week, use the Big story card below.')}<div class="actions">${ed.changes_json ? `<button type="submit" name="do" value="revise" class="sm primary" data-confirm="Ask the agents for this change? They revise the edition, check it again and bring it back here ready to publish.">Ask for this change</button><button type="submit" name="do" value="rewrite_view" class="sm" data-confirm="Have the strategist write a new title and weekly view, following your words, and keep the trend changes as they are?">Rewrite the weekly view only</button>` : ''}<button type="submit" name="do" value="redraft" class="sm" data-confirm="Throw this draft away and have the strategist write a new one from the same signals, following your words?">Start over</button><button type="submit" name="do" value="discard" class="sm danger" data-confirm="Discard this edition? Its signals go to next week's edition.">Discard</button></div>`)}</div>` : working ? card('Stop or start over', `<p class="muted" style="margin-top:0">The agents are on it. You can still start over with instructions, or discard it.</p>${f('Instructions for a new draft', '<textarea class="ta-s" name="notes" rows="2"></textarea>')}<div class="actions"><button type="submit" name="do" value="redraft" class="sm" data-confirm="Throw this draft away and have the strategist write a new one from the same signals?">Start over</button><button type="submit" name="do" value="discard" class="sm danger" data-confirm="Discard this edition? Its signals go to next week's edition.">Discard</button></div>`) : ''}
${ed.status === 'published' ? card('Change this published edition', Number(latestPub?.id) === Number(ed.id)
        ? `<p style="margin-top:0">Withdrawing takes it off the site and puts the radar back as it was before ${esc(ed.week)}: trends it added are removed, trends it changed or retired are restored, its signals are free again.</p>${f('Instructions for a new draft', '<textarea class="ta-s" name="notes" rows="3" placeholder="For example: lead with the insurance story, merge the two governance trends, shorter weekly view"></textarea>', 'Used by Redraft. The strategist writes a new edition from the same signals, the reviewer checks it, and it waits for your approval.')}<div class="actions"><button type="submit" name="do" value="withdraw" class="sm" data-confirm="Withdraw this edition? It leaves the site, the radar goes back to how it was before it, and it waits for your approval again.">Withdraw: back to waiting for approval</button><button type="submit" name="do" value="redraft" class="sm primary" data-confirm="Withdraw this edition and have the strategist write a new one with your instructions? It goes back to the site only when you publish it.">Withdraw and redraft</button><button type="submit" name="do" value="withdraw_discard" class="sm danger" data-confirm="Withdraw and discard this edition? The radar goes back to how it was before it, and its signals go to the next edition.">Withdraw and discard</button></div>`
        : `<p style="margin:0">A newer edition is published (<a href="/admin/radar/edition?id=${latestPub?.id}">${esc(latestPub?.week)}</a>) and builds on this one. Withdraw that one first to change this one.</p>`) : ''}
${versionsCard}
${fbCard}
${card(`Signals used (${signals.length})`, `<ul style="margin:0;padding-left:18px">${signals.map((x) => `<li><a href="/admin/radar/item?id=${x.id}">${esc(clip(x.signal || x.title, 100))}</a> <span class="muted">${esc(x.source ?? '')}</span></li>`).join('')}</ul>`)}
</div></div>
${focus}
<h2 style="margin:24px 0 12px;font-size:16px">Changes to the radar</h2>
${changes || '<p class="muted">No trend changes.</p>'}
${editable && changes ? `<div class="actions"><button type="submit" name="do" value="save" class="sm">Save my edits</button></div>` : ''}
</form>`;
    return page(v, { title: `Edition ${ed.week}`, sub: esc(ed.title ?? ''), crumbs: [['Editions', '/admin/radar/editions']], body, badges, periodic: false, head: BUTTON_CONFIRM });
}
export async function editionSave(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    const id = Number(fd.get('id'));
    const doIt = String(fd.get('do') || 'save');
    const ed = await db.prepare(`SELECT * FROM radar_editions WHERE id = ?`).bind(id).first();
    if (!ed)
        return back('/admin/radar/editions', 'No such edition.');
    const path = `/admin/radar/edition?id=${id}`;
    const told = String(fd.get('notes') ?? '').trim().slice(0, 2000);
    // The editor's verdict for the strategist (D67), on any edition.
    if (doIt === 'fb_good' || doIt === 'fb_wrong') {
        const fbNote = String(fd.get('fb_note') ?? '').trim();
        if (!fbNote)
            return back(path, 'Write a few words on what was right or wrong: the strategist learns from the words, not the button.');
        await addFeedback(db, { role: 'strategist', verdict: doIt === 'fb_good' ? 'good' : 'wrong', note: fbNote, editionId: id, about: `edition ${ed.week}` });
        return back(path, 'Thank you. The strategist gets this note with its next drafts.');
    }
    // Versions (D67): the draft as it stood before the editor's first change is kept, so it can always be restored.
    const keepFirst = async () => { if (ed.changes_json && !(await editionVersions(db, id)).length)
        await saveVersion(db, id, 'strategist', ed, 'Kept before your first change'); };
    if (doIt.startsWith('restore:')) {
        if (ed.status !== 'ready' && ed.status !== 'failed')
            return back(path, 'Restore a version once the agents have finished with this edition (ready or failed).');
        const nv = Number(doIt.slice(8));
        const ver = (await editionVersions(db, id)).find((x) => Number(x.n) === nv);
        if (!ver)
            return back(path, 'No such version.');
        await keepFirst();
        await saveVersion(db, id, 'editor', ed);
        await db.prepare(`UPDATE radar_editions SET title = ?, view = ?, changes_json = ?, review_json = ?, updated_at = datetime('now') WHERE id = ?`).bind(ver.title, ver.view, ver.changes_json, ver.review_json, id).run();
        await saveVersion(db, id, 'restore', ver, `From version ${nv}`);
        return back(path, `Version ${nv} restored. The draft before it is kept in the versions list.`);
    }
    if (doIt === 'rewrite_view') {
        if (ed.status !== 'ready' && ed.status !== 'failed')
            return back(path, `This edition is ${ed.status}; wait until the agents have finished.`);
        if (!ed.changes_json)
            return back(path, 'There is no draft yet.');
        await keepFirst();
        const note = parse(ed.note, {});
        await db.prepare(`UPDATE radar_editions SET status = 'revising', error = NULL, note = ?, updated_at = datetime('now') WHERE id = ?`)
            .bind(JSON.stringify({ ...(note.instructions ? { instructions: note.instructions } : {}), view_only: told || true }), id).run();
        return back(path, `Asked for a new view${told ? ' with your notes' : ''}; the trend changes stay as they are. The agents make it, check it again and bring it back here ready to publish: within about an hour, or press Continue now on this page.`);
    }
    // A published edition (D61): withdraw it (back to waiting for approval, or discarded), or redraft it with instructions.
    if (ed.status === 'published') {
        if (!['withdraw', 'withdraw_discard', 'redraft'].includes(doIt))
            return back(path, 'This edition is published. Withdraw it first to change it.');
        const err = await withdrawEdition(db, id, doIt === 'withdraw_discard' ? 'discarded' : 'ready');
        if (err)
            return back(path, err);
        if (doIt === 'withdraw')
            return back(path, `Withdrawn. The radar is back to how it was before ${ed.week}; the edition waits for your approval again (edit it, send it back, redraft or publish).`);
        if (doIt === 'withdraw_discard')
            return back('/admin/radar/editions', `Edition ${ed.week} withdrawn and discarded. The radar is back to how it was before it; its signals go to the next edition.`);
    }
    if (doIt === 'redraft') {
        if (!['ready', 'failed', 'published', 'reviewing', 'revising', 'drafting'].includes(String(ed.status)))
            return back(path, `This edition is ${ed.status}.`);
        await db.prepare(`UPDATE radar_editions SET status = 'drafting', changes_json = NULL, review_json = NULL, revisions = 0, error = NULL, note = ?, updated_at = datetime('now') WHERE id = ?`)
            .bind(told ? JSON.stringify({ instructions: told }) : null, id).run();
        return back(path, `${ed.status === 'published' ? 'Withdrawn, and s' : 'S'}tarted over${told ? ' with your instructions' : ''}. The agents make it, check it again and bring it back here ready to publish: within about an hour, or press Continue now on this page.`);
    }
    if (ed.status === 'published' || ed.status === 'discarded')
        return back(path, `This edition is ${ed.status}.`);
    if (WORKING.includes(String(ed.status))) {
        if (doIt !== 'discard')
            return back(path, 'The agents are still working on it; edit it once it is ready to publish.');
        await db.prepare(`UPDATE radar_editions SET status = 'discarded', updated_at = datetime('now') WHERE id = ?`).bind(id).run();
        return back('/admin/radar/editions', `Edition ${ed.week} discarded. Its signals stay available for the next one.`);
    }
    const d = parse(ed.changes_json, { patterns: [], trends: [] });
    const g = (k) => (fd.has(k) ? String(fd.get(k) ?? '').trim() : null);
    const lines = (k) => (g(k) ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 5);
    (d.trends ?? []).forEach((t, i) => {
        if (t.action === 'keep')
            return;
        t.skip = fd.get(`t${i}_skip`) === '1';
        if (t.action === 'retire')
            return;
        for (const k of ['name', 'horizon', 'shift', WHY, 'consensus', 'our_view']) {
            const val = g(`t${i}_${k}`);
            if (val != null)
                t[k] = val;
        }
        const ring = g(`t${i}_ring`);
        if (ring && RINGS[ring])
            t.ring = ring;
        const grp = g(`t${i}_group`);
        if (grp && GROUPS[grp])
            t.group = grp;
        if (fd.has(`t${i}_questions`))
            t.questions = lines(`t${i}_questions`);
        if (fd.has(`t${i}_signposts`))
            t.signposts = lines(`t${i}_signposts`);
        if (t.action !== 'keep')
            t.packs = fd.getAll(`t${i}_packs`).map(String).filter((x) => PACK_SLUGS.has(x)).slice(0, 3);
        if (t.action === 'create')
            t.slug = slugify(String(t.name));
    });
    const title = g('title') ?? ed.title;
    const view = (g('view') ?? ed.view ?? '').replace(/\r\n/g, '\n');
    d.title = title;
    d.view = view;
    await keepFirst();
    await db.prepare(`UPDATE radar_editions SET title = ?, view = ?, changes_json = ?, updated_at = datetime('now') WHERE id = ?`).bind(title, view, JSON.stringify(d), id).run();
    await saveVersion(db, id, 'editor', { title, view, changes_json: JSON.stringify(d) });
    if (doIt === 'publish') {
        if (ed.status !== 'ready' && ed.status !== 'failed')
            return back(path, 'The agents are still working on it; it gets a Publish button when they finish.');
        if (!(await publishEdition(db, id)))
            return back(path, 'Not published: the edition has no draft yet, or it is already being published.');
        const s = await radarSettings(db);
        return back(path, on(s, 'public') ? 'Published. The radar is updated on the site.' : 'Published. Turn on the Public Radar page (Radar overview) to show it on the site; until then /radar?preview shows it to you.');
    }
    if (doIt === 'revise') {
        const notes = String(fd.get('notes') ?? '').trim().slice(0, 2000);
        if (!notes)
            return back(path, 'Write what should change first.');
        if (ed.status !== 'ready' && ed.status !== 'failed')
            return back(path, 'The agents are still working on it; ask for a change once it is ready to publish.');
        const review = parse(ed.review_json, { issues: [] });
        review.issues = [...(notes ? [{ where: 'whole edition', problem: 'Notes from the editor (a human): follow them first.', fix: notes }] : []), ...(review.issues ?? [])];
        // Instructions given for a redraft stay with the edition; the failure count starts again.
        const kept = String(parse(ed.note, {}).instructions ?? '');
        await db.prepare(`UPDATE radar_editions SET status = 'revising', review_json = ?, error = NULL, note = ?, updated_at = datetime('now') WHERE id = ?`).bind(JSON.stringify(review), kept ? JSON.stringify({ instructions: kept }) : null, id).run();
        return back(path, 'Change requested. The agents make it, check it again and bring it back here ready to publish: within about an hour, or press Continue now on this page.');
    }
    if (doIt === 'discard') {
        await db.prepare(`UPDATE radar_editions SET status = 'discarded', updated_at = datetime('now') WHERE id = ?`).bind(id).run();
        return back('/admin/radar/editions', `Edition ${ed.week} discarded. Its signals stay available for the next one.`);
    }
    return back(path, 'Saved.');
}
// Trends -----------------------------------------------------------------------------------------------------------
export async function trendsPage(env, url, v, badges) {
    const db = await setup(env);
    const edit = url.searchParams.get('slug');
    const rows = (await db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM radar_trend_items x WHERE x.trend_id = t.id) AS ev FROM radar_trends t ORDER BY t.status, CASE t.ring WHEN 'act' THEN 0 WHEN 'prepare' THEN 1 ELSE 2 END, t.name`).all()).results;
    const t = edit ? rows.find((r) => r.slug === edit) : null;
    const conf = await trendConfidences(db, rows.map((r) => Number(r.id))).catch(() => new Map());
    const confPill = (id) => {
        const c = conf.get(Number(id));
        return c ? `<span title="${esc(c.why)}">${pill(LEVEL_LABEL[c.level], c.level === 'high' ? 'ok' : c.level === 'moderate' ? 'mid' : 'bad')}</span>` : '';
    };
    const ta = (k, label, val) => f(label, `<textarea class="ta-s" name="${k}" rows="3">${esc(val ?? '')}</textarea>`);
    const editor = t ? card(`Edit: ${esc(t.name)}`, `<form method="post" action="/admin/radar/trends/save"><input type="hidden" name="slug" value="${esc(t.slug)}">
<div class="form2">${f('Name', `<input type="text" name="name" value="${esc(t.name)}" maxlength="80">`)}${f('Ring', `<select name="ring">${Object.entries(RINGS).map(([k, r]) => `<option value="${k}"${k === t.ring ? ' selected' : ''}>${r.label}</option>`).join('')}</select>`)}${f('Group', `<select name="grp">${Object.entries(GROUPS).map(([k, g]) => `<option value="${k}"${k === t.grp ? ' selected' : ''}>${g}</option>`).join('')}</select>`)}${f('Horizon', `<input type="text" name="horizon" value="${esc(t.horizon ?? '')}">`)}</div>
${ta('shift', 'What is changing', t.shift)}${ta(WHY, A.why, t[WHY])}<div class="cols">${ta('consensus', 'The common view', t.consensus)}${ta('our_view', 'Our view', t.our_view)}</div>
<div class="cols">${f(A.questions, `<textarea class="ta-s" name="questions" rows="3">${esc(parse(t.questions, []).join('\n'))}</textarea>`, 'one per line')}${f('Signposts', `<textarea class="ta-s" name="signposts" rows="3">${esc(parse(t.signposts, []).join('\n'))}</textarea>`, 'one per line')}</div>
<div class="actions"><button type="submit" class="sm primary">Save</button><button type="submit" name="status" value="${t.status === 'live' ? 'retired' : 'live'}" class="sm${t.status === 'live' ? ' danger' : ''}" data-confirm="${t.status === 'live' ? 'Take this trend off the radar?' : 'Put this trend back on the radar?'}">${t.status === 'live' ? 'Retire' : 'Put back'}</button><a class="btn sm" href="/radar/${esc(t.slug)}?preview">View on the site</a></div></form>`) : '';
    const body = `${notice(url.searchParams.get('msg'))}${editor}${card('The radar', tbl('<th>Trend</th><th>Ring</th><th>Group</th><th>Status</th><th>Confidence</th><th class="num">Evidence</th><th>Updated</th>', rows.map((r) => `<tr><td><a href="/admin/radar/trends?slug=${esc(r.slug)}">${esc(r.name)}</a></td><td>${esc(RINGS[r.ring]?.label ?? r.ring)}</td><td>${esc(GROUPS[r.grp] ?? r.grp)}</td><td>${r.status === 'live' ? pill('Live', 'ok') : pill('Retired')}</td><td>${r.status === 'live' ? confPill(r.id) : ''}</td><td class="num">${n(r.ev)}</td><td class="nowrap">${when(r.updated_at || r.created_at)}</td></tr>`).join('') || empty(7, 'The radar is empty until the first edition is published.')), { flush: true, actions: '<a class="btn sm" href="/radar?preview">Preview /radar</a>' })}`;
    return page(v, { head: BUTTON_CONFIRM, title: 'Radar trends', sub: 'The live radar. Editions change it each week; you can also edit a trend here at any time.', body, badges, periodic: false });
}
export async function trendSave(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    const slug = String(fd.get('slug') || '');
    const g = (k) => String(fd.get(k) ?? '').trim();
    const lines = (k) => JSON.stringify(g(k).split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 5));
    const status = String(fd.get('status') || '');
    if (status === 'retired' || status === 'live') {
        await db.prepare(`UPDATE radar_trends SET status = ?, movement = ?, updated_at = datetime('now') WHERE slug = ?`).bind(status, status === 'retired' ? 'out' : 'steady', slug).run();
        return back(`/admin/radar/trends?slug=${encodeURIComponent(slug)}`, status === 'retired' ? 'Retired.' : 'Back on the radar.');
    }
    await db.prepare(`UPDATE radar_trends SET name = ?, ring = ?, grp = ?, horizon = ?, shift = ?, ${WHY} = ?, consensus = ?, our_view = ?, questions = ?, signposts = ?, updated_at = datetime('now') WHERE slug = ?`)
        .bind(g('name').slice(0, 80), RINGS[g('ring')] ? g('ring') : 'watch', GROUPS[g('grp')] ? g('grp') : SITE.defaultGroup, g('horizon').slice(0, 20), g('shift'), g(WHY), g('consensus'), g('our_view'), lines('questions'), lines('signposts'), slug).run();
    return back(`/admin/radar/trends?slug=${encodeURIComponent(slug)}`, 'Saved.');
}
// Signals ----------------------------------------------------------------------------------------------------------
const STATUSES = [['kept', 'Kept'], ['shortlisted', 'Shortlisted'], ['dropped', 'Dropped'], ['new', 'Waiting for the scout'], ['low', 'Below the pass mark'], ['noise', 'Noise'], ['dup', 'Duplicates'], ['expired', 'Expired'], ['error', 'Errors'], ['all', 'All']];
export async function signalsPage(env, url, v, badges) {
    const db = await setup(env);
    const status = url.searchParams.get('status') || 'kept';
    const q = (url.searchParams.get('q') || '').trim();
    const where = [status === 'all' ? '1 = 1' : 'i.status = ?', q ? '(i.title LIKE ? OR i.signal LIKE ?)' : '1 = 1'].join(' AND ');
    const args = [...(status === 'all' ? [] : [status]), ...(q ? [`%${q}%`, `%${q}%`] : [])];
    const [rows, counts] = await Promise.all([
        db.prepare(`SELECT i.id, i.url, i.title, i.signal, i.status, i.score, i.reason, i.theme, i.grp, i.collected_at, i.manual, i.edition_id, s.name AS source FROM radar_items i
      LEFT JOIN radar_sources s ON s.id = i.source_id WHERE ${where} ORDER BY i.collected_at DESC, i.id DESC LIMIT 150`).bind(...args).all(),
        db.prepare(`SELECT status, COUNT(*) AS c FROM radar_items GROUP BY status`).all(),
    ]);
    const cnt = Object.fromEntries(counts.results.map((r) => [String(r.status), Number(r.c)]));
    const tabs = STATUSES.map(([k, l]) => `<a class="btn sm${k === status ? ' primary' : ''}" href="/admin/radar/signals?status=${k}">${l}${k !== 'all' ? ` <small>${n(cnt[k])}</small>` : ''}</a>`).join(' ');
    const add = card('Add an article by hand', `<form method="post" action="/admin/radar/signals/add"><div class="form2">${f('Article address', '<input type="url" name="url" required placeholder="https://…" style="width:100%">')}${f('Why it caught your eye', '<input type="text" name="note" maxlength="300" placeholder="Optional: passed to the analyst" style="width:100%">')}</div>
<p class="muted" style="margin-top:0">It skips the scout and goes straight to the analyst and the challenger at the next run (or press Analyse now on the overview).</p><button type="submit" class="sm primary">Add</button></form>`);
    const retry = status === 'error' && cnt.error ? `<div class="note">${n(cnt.error)} item${cnt.error === 1 ? '' : 's'} failed three times (often a day without AI allowance). <form method="post" action="/admin/radar/signals/retry" class="inline"><button type="submit" class="sm primary" data-confirm="Put every item in error back in the queue? Each is scored or analysed again, which uses AI allowance.">Retry them all</button></form></div>` : '';
    const body = `${notice(url.searchParams.get('msg'))}${add}
<div class="actions" style="margin:0 0 12px">${tabs}</div>${retry}
<form class="filters" method="get" style="border:0;padding:0 0 12px"><input type="hidden" name="status" value="${esc(status)}"><input type="search" name="q" value="${esc(q)}" placeholder="Search titles"><button class="sm" type="submit">Search</button></form>
${card(`${esc(STATUSES.find((x) => x[0] === status)?.[1] ?? status)} (${rows.results.length}${rows.results.length === 150 ? '+' : ''})`, tbl('<th>Item</th><th>Source</th><th>Status</th><th class="num">Score</th><th>Why</th><th>Collected</th>', rows.results.map((r) => `<tr><td><a href="/admin/radar/item?id=${r.id}">${esc(clip(r.signal || r.title, 110))}</a>${r.manual ? ' ' + pill('by hand', 'info') : ''}${r.edition_id ? ' ' + pill('in an edition') : ''}</td><td>${esc(r.source ?? '')}</td><td>${st(r.status)}</td><td class="num">${r.score != null ? Number(r.score).toFixed(1) : ''}</td><td class="muted">${esc(clip(r.reason, 140))}</td><td class="nowrap">${when(r.collected_at)}</td></tr>`).join('') || empty(6, 'Nothing here.')), { flush: true })}`;
    return page(v, { title: 'Radar signals', sub: 'Everything collected, and what each agent decided', body, badges, periodic: false, head: BUTTON_CONFIRM });
}
export async function itemPage(env, url, v, badges) {
    const db = await setup(env);
    const id = Number(url.searchParams.get('id'));
    const r = await db.prepare(`SELECT i.*, s.name AS source, s.weight FROM radar_items i LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.id = ?`).bind(id).first();
    if (!r)
        return page(v, { title: 'Item not found', body: '<div class="note warn">No such item.</div>', badges, periodic: false, status: 404 });
    const calls = (await db.prepare(`SELECT id, at, role, model, neurons, ms, ok, error FROM radar_calls WHERE item_id = ? ORDER BY id`).bind(id).all()).results;
    const a = parse(r.analysis_json, {});
    const fbs = await feedbackList(db, { itemId: id, limit: 10 });
    const fbRole = a.signal ? 'analyst' : 'scout';
    const fbCard = card('Tell the agents', `<form method="post" action="/admin/radar/feedback"><input type="hidden" name="item" value="${id}">
${f('About', `<select name="role">${Object.entries(FEEDBACK_ROLES).filter(([k]) => k !== 'strategist').map(([k, l]) => `<option value="${k}"${k === fbRole ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`)}
${f('What was right or wrong', '<textarea class="ta-s" name="note" rows="2" required placeholder="${esc(A.feedbackExample)}"></textarea>', 'Given to that agent in its next calls, with the last 8 notes of the last 90 days')}
<div class="actions"><button type="submit" name="verdict" value="good" class="sm">Right</button><button type="submit" name="verdict" value="wrong" class="sm">Wrong</button></div></form>
${fbs.length ? `<ul style="margin:10px 0 0;padding-left:18px">${fbs.map((x) => `<li>${x.verdict === 'good' ? pill('Right', 'ok') : pill('Wrong', 'warn')} <b>${esc(x.role)}</b>: ${esc(x.note ?? '')} <span class="muted">${when(x.at)}</span></li>`).join('')}</ul>` : ''}`);
    const pre = (o) => `<pre style="white-space:pre-wrap;font-size:12.5px;margin:0">${esc(JSON.stringify(o, null, 2))}</pre>`;
    const act = (to, label, cls = '') => `<form method="post" action="/admin/radar/signals/status" class="inline"><input type="hidden" name="id" value="${id}"><input type="hidden" name="to" value="${to}"><button type="submit" class="sm${cls}">${label}</button></form>`;
    const body = `${notice(url.searchParams.get('msg'))}
<div class="split"><div>
${card('Item', `<p style="margin-top:0"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a></p><p class="muted">${esc(r.source ?? 'Added by hand')} · ${esc(String(r.published_at ?? '').slice(0, 10))} · ${st(r.status)} ${r.score != null ? `· score ${Number(r.score).toFixed(1)}` : ''}</p><p>${esc(r.snippet ?? '')}</p><p class="muted">${esc(r.reason ?? '')}</p>
<div class="actions">${r.status !== 'kept' ? act('kept', 'Keep as a signal', ' primary') : ''}${r.status !== 'dropped' ? act('dropped', 'Drop') : ''}${act('shortlisted', 'Analyse again')}</div>`)}
${a.signal ? card('Analyst', `<p style="margin-top:0"><b>${esc(a.signal)}</b></p><p>${esc(a.what_changed)}</p><p><b>Common view:</b> ${esc(a.consensus)}</p><p><b>Our angle:</b> ${esc(a.our_angle)}</p><p><b>${esc(A.implication)}:</b> ${esc(a[IMPL])}</p><p><b>Question:</b> ${esc(a.question)}</p><p class="muted">${a.confidence ? `Confidence ${esc(LEVEL_LABEL[a.confidence] ?? a.confidence)}${a.confidence_why ? `: ${esc(a.confidence_why)}` : ''} · ` : ''}Durability ${esc(a.durability)}: ${esc(a.durability_why)} · Trend: ${esc(r.trend_hint)} (${esc(a.stance)}) · Source read: ${esc(a.source_note)}</p>
${(a.evidence ?? []).length ? `<ul>${a.evidence.map((e) => `<li>${esc(e.claim)}<br><span class="muted">“${esc(e.quote)}”</span></li>`).join('')}</ul>` : ''}${(a.quotes_failed ?? []).length ? `<div class="note warn">Quotes not found in the source: ${a.quotes_failed.map(esc).join(' · ')}</div>` : ''}`) : ''}
${r.challenge_json ? card('Challenger', pre(parse(r.challenge_json, {}))) : ''}
${fbCard}
</div><div>
${r.scout_json ? card('Scout', pre(parse(r.scout_json, {}))) : ''}
${card('Model calls', tbl('<th>When</th><th>Role</th><th>Model</th><th class="num">Neurons</th><th>OK</th>', calls.map((c) => `<tr><td class="nowrap"><a href="/admin/radar/call?id=${c.id}">${when(c.at)}</a></td><td>${esc(c.role)}</td><td>${esc(String(c.model).split('/').pop())}</td><td class="num">${neur(c.neurons)}</td><td>${c.ok ? '✓' : `<span title="${esc(c.error)}">✗</span>`}</td></tr>`).join('') || empty(5, 'None')), { flush: true })}
${r.excerpt ? card('Article text the analyst read', `<div style="max-height:360px;overflow:auto;font-size:13px;white-space:pre-wrap">${esc(r.excerpt)}</div>`) : ''}
</div></div>`;
    return page(v, { title: 'Radar item', sub: esc(clip(r.title, 90)), crumbs: [['Signals', '/admin/radar/signals']], body, badges, periodic: false });
}
export async function callPage(env, url, v, badges) {
    const db = await setup(env);
    const c = await db.prepare(`SELECT * FROM radar_calls WHERE id = ?`).bind(Number(url.searchParams.get('id'))).first();
    if (!c)
        return page(v, { title: 'Call not found', body: '', badges, periodic: false, status: 404 });
    let out = String(c.output ?? '');
    try {
        out = JSON.stringify(JSON.parse(out), null, 2);
    }
    catch { /* keep the raw text */ }
    const body = card(`${esc(c.role)} · ${esc(c.model)}`, `<p class="muted" style="margin-top:0">${when(c.at)} · prompt version ${n(c.prompt_version)} · ${n(c.tokens_in)} tokens in, ${n(c.tokens_out)} out · ${neur(c.neurons)} neurons · ${(Number(c.ms) / 1000).toFixed(1)} s${c.error ? ` · <b>${esc(c.error)}</b>` : ''}</p><pre style="white-space:pre-wrap;font-size:12.5px">${esc(out)}</pre>`);
    return page(v, { title: 'Model call', body, badges, periodic: false, crumbs: [['Runs', '/admin/radar/runs']] });
}
export async function signalStatus(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    const id = Number(fd.get('id'));
    const to = String(fd.get('to'));
    if (!['kept', 'dropped', 'shortlisted'].includes(to))
        return back(`/admin/radar/item?id=${id}`, 'Unknown action.');
    await db.prepare(`UPDATE radar_items SET status = ?, reason = ?, attempts = 0, updated_at = datetime('now') WHERE id = ?`)
        .bind(to, to === 'kept' ? 'Kept by hand' : to === 'dropped' ? 'Dropped by hand' : 'Sent back for analysis by hand', id).run();
    return back(`/admin/radar/item?id=${id}`, to === 'kept' ? 'Kept: it goes into the next edition.' : to === 'dropped' ? 'Dropped.' : 'It will be analysed again at the next run.');
}
/** Items in error go back in the queue (D67): to the scout if it never scored them, to the analyst otherwise. */
export async function signalRetry(env) {
    const db = await setup(env);
    const counts = await db.prepare(`SELECT SUM(scout_json IS NULL) AS scout, SUM(scout_json IS NOT NULL) AS analyst FROM radar_items WHERE status = 'error'`).first();
    await db.batch([
        db.prepare(`UPDATE radar_items SET status = 'new', attempts = 0, reason = 'Retried by hand', updated_at = datetime('now') WHERE status = 'error' AND scout_json IS NULL`),
        db.prepare(`UPDATE radar_items SET status = 'shortlisted', attempts = 0, reason = 'Retried by hand', updated_at = datetime('now') WHERE status = 'error' AND scout_json IS NOT NULL`),
    ]);
    const scout = Number(counts?.scout ?? 0);
    const analyst = Number(counts?.analyst ?? 0);
    return back('/admin/radar/signals?status=error', scout + analyst ? `Back in the queue: ${scout} for the scout, ${analyst} for the analyst. They are picked up at the next runs.` : 'Nothing in error.');
}
/** The editor's verdict on one item, for the scout or the analyst (D67); or a note switched off. */
export async function feedbackSave(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    const off = Number(fd.get('off'));
    if (off) {
        await db.prepare(`UPDATE radar_feedback SET active = 1 - active WHERE id = ?`).bind(off).run();
        const to = String(fd.get('back') || '');
        return back(to.startsWith('/admin/radar/') ? to : '/admin/radar/prompts', 'Updated.');
    }
    const id = Number(fd.get('item'));
    const path = `/admin/radar/item?id=${id}`;
    const note = String(fd.get('note') ?? '').trim();
    const role = String(fd.get('role'));
    if (!note)
        return back(path, 'Write a few words: the agent learns from the words, not the button.');
    if (role !== 'scout' && role !== 'analyst')
        return back(path, 'Unknown agent.');
    const item = await db.prepare(`SELECT title, signal FROM radar_items WHERE id = ?`).bind(id).first();
    if (!item)
        return back('/admin/radar/signals', 'No such item.');
    await addFeedback(db, { role, verdict: fd.get('verdict') === 'good' ? 'good' : 'wrong', note, itemId: id, about: clip(item.signal || item.title, 120) });
    return back(path, `Thank you. The ${role} gets this note with its next calls.`);
}
export async function signalAdd(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    let u;
    try {
        const ok = safeUrl(String(fd.get('url') || '').trim());
        if (!ok)
            throw new Error();
        u = ok;
    }
    catch {
        return back('/admin/radar/signals', 'Enter a full public web address (https://…).');
    }
    const note = String(fd.get('note') || '').trim().slice(0, 300);
    let title = u.hostname + u.pathname;
    try {
        if (!(await mayRead(db, u.href)))
            throw new Error('robots');
        const r = await getText(u.href, 'text/html', 300_000, 8000, (next) => mayRead(db, next.href));
        const t = textOf(r.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
        if (t)
            title = t.slice(0, 300);
    }
    catch { /* keep the address as the title */ }
    const res = await db.prepare(`INSERT INTO radar_items (url, url_key, title, title_key, snippet, status, manual, reason) VALUES (?, ?, ?, ?, ?, 'shortlisted', 1, 'Added by hand')
      ON CONFLICT(url_key) DO UPDATE SET status = 'shortlisted', manual = 1, reason = 'Added by hand', attempts = 0, snippet = COALESCE(excluded.snippet, snippet) RETURNING id`)
        .bind(u.href, urlKey(u.href), title, titleKey(title), note ? `Editor's note: ${note}` : null).first();
    return back(`/admin/radar/item?id=${res?.id}`, 'Added. It is analysed at the next run, or press Analyse again for the order of the queue.');
}
// Sources ----------------------------------------------------------------------------------------------------------
export async function sourcesPage(env, url, v, badges) {
    const db = await setup(env);
    const filter = url.searchParams.get('f');
    const rows = (await db.prepare(`SELECT * FROM radar_sources ${filter === 'failing' ? "WHERE last_status = 'error'" : ''} ORDER BY active DESC, weight DESC, name`).all()).results;
    const kinds = ['news', 'journal', 'research', 'blog', 'community', 'institution', 'regulator', 'security'];
    const add = card('Add a source', `<form method="post" action="/admin/radar/sources/add"><div class="form2">
${f('Site or feed address', '<input type="url" name="url" required placeholder="https://… (a page or its RSS feed)" style="width:100%">', 'we find the feed')}
${f('Name', '<input type="text" name="name" maxlength="80" placeholder="Optional" style="width:100%">')}
${f('Kind', `<select name="kind">${kinds.map((k) => `<option>${k}</option>`).join('')}</select>`)}
${f('Weight', `<select name="weight">${[5, 4, 3, 2, 1].map((w) => `<option value="${w}"${w === 3 ? ' selected' : ''}>${w}${w === 5 ? ' (must read)' : w === 1 ? ' (weak)' : ''}</option>`).join('')}</select>`)}
${f(A.sourceLens, `<input type="text" name="lens" maxlength="160" placeholder="${esc(A.sourceLensExample)}" style="width:100%">`)}
</div><button type="submit" class="sm primary" data-busy="Checking…">Add and check</button></form>`);
    const origin = (r) => (r.removed_at ? ` ${pill(`removed ${String(r.removed_at).slice(0, 10)}`, 'bad')}` : r.added_by === 'refresh' ? ` ${pill(r.active ? 'added by the refresh' : 'proposed', r.active ? 'ok' : 'mid')}` : '');
    const rowsHtml = rows.map((r) => `<tr${r.active ? '' : ' class="muted"'}><td><a href="${esc(r.site_url || r.feed_url)}" target="_blank" rel="noopener">${esc(r.name)}</a>${origin(r)}<div class="muted" style="font-size:12px">${esc(r.removed_at ? r.last_error ?? '' : r.lens ?? '')}</div></td><td>${esc(r.kind ?? '')}</td>
<td><form method="post" action="/admin/radar/sources/save" class="inline"><input type="hidden" name="id" value="${r.id}"><select name="weight" data-autosubmit>${[5, 4, 3, 2, 1].map((w) => `<option${w === Number(r.weight) ? ' selected' : ''}>${w}</option>`).join('')}</select></form></td>
<td class="num">${n(r.items_kept)} / ${n(r.items_total)}</td><td class="nowrap">${r.last_fetched_at ? when(r.last_fetched_at) : 'never'} ${r.last_status === 'error' ? `${pill('error', 'bad')}<div class="muted" style="font-size:12px;white-space:normal;max-width:280px" title="${esc(r.last_error)}">${esc(plainError(String(r.last_error ?? '')))}</div>` : ''}</td>
<td class="nowrap"><form method="post" action="/admin/radar/sources/test" class="inline"><input type="hidden" name="id" value="${r.id}"><button class="sm" type="submit" data-busy="…">Test</button></form>
<form method="post" action="/admin/radar/sources/save" class="inline"><input type="hidden" name="id" value="${r.id}"><input type="hidden" name="active" value="${r.active ? 0 : 1}"><button class="sm" type="submit">${r.active ? 'Pause' : 'Resume'}</button></form>
<form method="post" action="/admin/radar/sources/delete" class="inline" data-confirm="${esc(`Delete ${r.name}? The radar stops reading it and the monthly refresh will not propose it again. Articles already collected from it stay.`)}"><input type="hidden" name="id" value="${r.id}"><button class="sm danger" type="submit">Delete</button></form></td></tr>`).join('');
    const msg = url.searchParams.get('msg');
    const refresh = await refreshCard(db);
    const body = `${msg ? `<div class="note ok" style="white-space:pre-wrap">${esc(msg)}</div>` : ''}${refresh}${add}${card(`Sources (${rows.length})`, tbl('<th>Source</th><th>Kind</th><th>Weight</th><th class="num">Kept / read</th><th>Last read</th><th></th>', rowsHtml || empty(6, 'No source.')), { flush: true, sub: 'Weight 5 = must read; it nudges the scout\'s score. A source unreachable for several weeks in a row is removed at the monthly refresh (see Radar settings).', actions: filter ? '<a class="btn sm" href="/admin/radar/sources">All sources</a>' : '' })}`;
    return page(v, { title: 'Radar sources', sub: 'Where the radar reads. Diversity matters more than volume.', body, badges, periodic: false });
}
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ORDINAL = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', last: 'last' };
/** The monthly source refresh (D58): when it runs, what the last one did, and a button to run it now. */
async function refreshCard(db) {
    const s = await radarSettings(db);
    const { current, last } = await lastRefresh(db);
    const due = on(s, 'sources_refresh') ? `Runs on the ${ORDINAL[String(s.sources_refresh_week ?? '1')] ?? 'first'} ${WEEKDAYS[Number(s.sources_refresh_day ?? 1)] ?? 'Monday'} of each month (UTC).` : 'The monthly refresh is off (Radar settings).';
    const list = (title, items, fmt) => (items?.length ? `<p style="margin:8px 0 2px"><strong>${esc(title)}</strong></p><ul style="margin:0;padding-left:18px">${items.map((x) => `<li>${fmt(x)}</li>`).join('')}</ul>` : '');
    const report = last ? `<p class="muted">Last refresh finished ${esc(String(last.finished_at ?? '').slice(0, 10))}: ${last.added?.length ?? 0} added, ${(last.removed?.length ?? 0) + (last.idle?.length ?? 0)} removed, ${last.reinstated?.length ?? 0} back, ${last.rejected?.length ?? 0} candidates turned down.</p>
${list('Added', last.added, (x) => `${esc(x.name)} <span class="muted">(${x.active ? 'reading' : 'paused, resume it below to read it'}; weight ${x.weight}; relevance ${x.relevance}/10) ${esc(x.why ?? '')}</span>`)}
${list('Removed as unreachable', last.removed, (x) => `${esc(x.name)} <span class="muted">since ${esc(x.since)}: ${esc(x.error ?? '')}</span>`)}
${list('Back after a removal', last.reinstated, (x) => esc(x.name))}
${list('Removed as idle (nothing kept for the radar)', last.idle, (x) => `${esc(x.name)} <span class="muted">(${x.read} items read)</span>`)}
${list('Candidates turned down', last.rejected, (x) => `${esc(x.name)} <span class="muted">${esc(x.why ?? '')}</span>`)}` : '<p class="muted">No refresh has run yet.</p>';
    const progress = current ? `<div class="note">A refresh is under way (${esc(current.stage)}): it continues over the next runs.</div>` : '';
    const btn = `<form method="post" action="/admin/radar/run" class="inline" data-confirm="${current ? 'Run the next stage of the refresh now?' : 'Start a source refresh now? It removes sources unreachable for several weeks, then looks for new sources over the next few runs (about two model calls).'}"><input type="hidden" name="only" value="sources"><button type="submit" class="sm" data-busy="Running…">${current ? 'Run the next stage now' : 'Refresh sources now'}</button></form>`;
    return card('Monthly source refresh', `<p class="muted" style="margin-top:0">${esc(due)} The librarian removes sources unreachable for ${esc(String(s.sources_drop_weeks ?? 3))} weeks in a row and up to ${esc(String(s.sources_idle_max ?? 3))} that had nothing kept for ${esc(String(s.sources_idle_months ?? 3))} months, re-checks removed ones, and adds up to ${esc(String(s.sources_add_max ?? 5))} new sources whose feeds work and whose recent headlines fit the radar.</p>${progress}${report}`, { actions: btn });
}
export async function sourceAdd(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    const raw = String(fd.get('url') || '').trim();
    if (!/^https?:\/\//i.test(raw))
        return back('/admin/radar/sources', 'Enter a full web address (https://…).');
    const d = await discoverFeed(raw);
    if (!d.feed)
        return back('/admin/radar/sources', `No feed found at ${raw}: ${d.error ?? 'unknown error'}. Paste the RSS or Atom address if the site has one.`);
    const test = await fetchFeed(d.feed);
    if (!test.ok)
        return back('/admin/radar/sources', `Found ${d.feed} but could not read it: ${test.error}.`);
    const name = String(fd.get('name') || '').trim() || d.title || new URL(raw).hostname;
    const weight = Math.min(5, Math.max(1, Number(fd.get('weight')) || 3));
    await db.prepare(`INSERT INTO radar_sources (name, feed_url, site_url, kind, weight, lens, added_by) VALUES (?, ?, ?, ?, ?, ?, 'admin')
      ON CONFLICT(feed_url) DO UPDATE SET active = 1, name = excluded.name, weight = excluded.weight, lens = COALESCE(excluded.lens, lens)`)
        .bind(name.slice(0, 80), d.feed, raw, String(fd.get('kind') || 'blog'), weight, String(fd.get('lens') || '').trim().slice(0, 160) || null).run();
    return back('/admin/radar/sources', `Added ${name}: ${test.items.length} items in its feed. It is read at the next run.\n${test.items.slice(0, 3).map((i) => `· ${i.title}`).join('\n')}`);
}
export async function sourceSave(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    const id = Number(fd.get('id'));
    if (fd.has('weight'))
        await db.prepare(`UPDATE radar_sources SET weight = ? WHERE id = ?`).bind(Math.min(5, Math.max(1, Number(fd.get('weight')) || 3)), id).run();
    if (fd.has('active'))
        await db.prepare(`UPDATE radar_sources SET active = ?, fails = 0, failing_since = NULL, removed_at = NULL WHERE id = ?`).bind(fd.get('active') === '1' ? 1 : 0, id).run();
    return back('/admin/radar/sources', 'Saved.');
}
/** POST /admin/radar/sources/delete: the source is gone for good (its collected articles stay); the refresh never proposes its site again. */
export async function sourceDelete(req, env) {
    const db = await setup(env);
    const id = Number((await form(req)).get('id'));
    const src = await db.prepare(`SELECT id, name, feed_url, site_url FROM radar_sources WHERE id = ?`).bind(id).first();
    if (!src)
        return back('/admin/radar/sources', 'No such source.');
    const s = await radarSettings(db);
    const hosts = [src.site_url, src.feed_url].map((u) => { try { return new URL(String(u)).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } }).filter(Boolean);
    const gone = [...new Set([...hosts, ...parse(s.sources_deleted, [])])].slice(0, 300);
    await setRadarSetting(db, 'sources_deleted', JSON.stringify(gone));
    await db.prepare(`DELETE FROM radar_sources WHERE id = ?`).bind(id).run();
    return back('/admin/radar/sources', `${src.name} deleted. Articles already collected from it stay; the monthly refresh will not propose it again.`);
}
export async function sourceTest(req, env) {
    const db = await setup(env);
    const id = Number((await form(req)).get('id'));
    const src = await db.prepare(`SELECT * FROM radar_sources WHERE id = ?`).bind(id).first();
    if (!src)
        return back('/admin/radar/sources', 'No such source.');
    const r = await fetchFeed(String(src.feed_url));
    await db.prepare(`UPDATE radar_sources SET last_status = ?, last_error = ? WHERE id = ?`).bind(r.ok ? 'ok' : 'error', r.ok ? null : r.error ?? 'error', id).run();
    return back('/admin/radar/sources', r.ok ? `${src.name}: ${r.items.length} items.\n${r.items.slice(0, 5).map((i) => `· ${i.published ? i.published.slice(0, 10) + ' ' : ''}${i.title}`).join('\n')}` : `${src.name}: ${r.error}`);
}
// Prompts and models -----------------------------------------------------------------------------------------------
// Versions, drafts, the performance test and the change log live in radar-prompts.js. Every form posts to
// /admin/radar/prompts/save with do = draft | use | discard | test, so the sites' routes stay the same.
const VSTATUS_TONE = { active: 'ok', draft: 'info', checked: 'info', retired: '', discarded: 'muted' };
const vPill = (st) => pill(esc(STATUS_LABEL[st] ?? st), VSTATUS_TONE[st] ?? '');
/** Changed lines with one line around them; long unchanged stretches fold into a count. */
function diffLines(parts) {
    const near = parts.map((x, i) => x.op !== '=' || parts[i - 1]?.op !== undefined && parts[i - 1].op !== '=' || parts[i + 1] !== undefined && parts[i + 1].op !== '=');
    const out = [];
    let skip = 0;
    parts.forEach((x, i) => {
        if (!near[i]) { skip++; return; }
        if (skip) { out.push(`<div class="pskip">${skip} unchanged line${skip === 1 ? '' : 's'}</div>`); skip = 0; }
        out.push(x.op === '=' ? `<div>${esc(x.text) || '&nbsp;'}</div>` : x.op === '+' ? `<div><ins>${esc(x.text) || '&nbsp;'}</ins></div>` : `<div><del>${esc(x.text) || '&nbsp;'}</del></div>`);
    });
    if (skip) out.push(`<div class="pskip">${skip} unchanged line${skip === 1 ? '' : 's'}</div>`);
    return out.join('');
}
const CHANGE_KIND = { test: 'Performance test', tested: 'Put in use (tested)', unchecked: 'Put in use (no test)', restore: 'Restored' };
export async function promptsPage(env, url, v, badges) {
    const db = await setup(env);
    const s = await radarSettings(db);
    const p = await prompts(db, s);
    const asked = url.searchParams.get('role') || 'charter';
    const role = (asked in ROLE_INFO ? asked : 'charter');
    const label = (r) => (r === 'charter' ? 'Charter (all agents)' : ROLE_INFO[r].label);
    const drafts = await draftCounts(db);
    const tabs = ['charter', ...ROLES].map((r) => `<a class="btn sm${r === role ? ' primary' : ''}" href="/admin/radar/prompts?role=${r}">${label(r)}${drafts[r] ? ` <span class="badge info" title="Drafts waiting">${drafts[r]}</span>` : ''}</a>`).join(' ');
    const { active, versions } = await promptVersions(db, role, s);
    const open = versions.filter((x) => x.status === 'draft' || x.status === 'checked');
    const want = url.searchParams.get('v');
    const sel = versions.find((x) => String(x.version) === want && x.status !== 'discarded') ?? open[0] ?? versions.find((x) => x.version === active);
    const inUse = versions.find((x) => x.version === active);
    const isOpen = sel.status === 'draft' || sel.status === 'checked';
    const tested = checkOf(role) === 'golden';
    const vHref = (x) => `/admin/radar/prompts?role=${role}&v=${x}`;
    const models = role === 'charter' ? '' : `<p class="muted" style="margin:10px 0">Models, first choice first: <b>${esc(p.models[role].map((m) => MODEL_CATALOG.find((x) => x.id === m)?.name ?? m).join(', '))}</b>. <a href="/admin/radar/agents#agent-${role}">Change on the Agents page</a>, picked from the list with each model's cost.</p>`;
    // The editor: always starts from the version on screen and saves a new draft. Agents keep the version in use.
    const editor = card(`${role === 'charter' ? 'The editorial charter' : `${ROLE_INFO[role].label}: prompt`}, v${n(sel.version)} ${vPill(sel.status)}`, `<p class="muted" style="margin-top:0">${role === 'charter' ? 'Placed before every agent\'s own prompt: readers, what counts as signal and noise, how we think, style.' : esc(ROLE_INFO[role].job)}${sel.version === active ? '' : ` Agents use v${n(active)} until you put another version in use.`}</p>
<form method="post" action="/admin/radar/prompts/save"><input type="hidden" name="role" value="${role}"><input type="hidden" name="do" value="draft"><input type="hidden" name="based_on" value="${sel.version}">
<textarea name="text" rows="22">${esc(sel.text)}</textarea>
${models}
${f('What you changed and why', '<input type="text" name="note" maxlength="200" placeholder="Kept with the version" style="width:100%">')}
<div class="actions"><button type="submit" class="sm primary">Save as draft</button><span class="muted" style="font-size:12.5px">Saving does not change what the agents use: test the draft, then put it in use.</span></div></form>`);
    // What changed against the version in use.
    let diffHtml = '';
    if (sel.version !== active && inUse) {
        const parts = lineDiff(inUse.text, sel.text);
        const changed = parts.filter((x) => x.op !== '=').length;
        diffHtml = card(`Changes from v${n(active)} (in use)`, changed ? `<p class="muted" style="margin-top:0"><del>Struck</del> lines are only in v${n(active)}; <ins>underlined</ins> lines are only in v${n(sel.version)}. ${changed} line${changed === 1 ? '' : 's'} differ.</p><div class="vdiff pdiff">${diffLines(parts)}</div>` : '<p class="muted" style="margin:0">Same text as the version in use.</p>');
    }
    // The performance test, or the dry runs for agents with no stored inputs.
    const ck = sel.check;
    const testCard = tested ? card('Performance test', `<p class="muted" style="margin-top:0">Runs ${isOpen ? `v${n(sel.version)}` : 'a draft'} on up to ${TEST_SIZE[role]} past articles ${esc(TESTED[role])} already read, with the same model, and compares its answers with what was recorded at the time and with your corrections. Nothing on the radar changes. Costs ${TEST_COST[role]} from today's budget.</p>
${isOpen ? `<form method="post" action="/admin/radar/prompts/save"><input type="hidden" name="role" value="${role}"><input type="hidden" name="do" value="test"><input type="hidden" name="v" value="${sel.version}"><button type="submit" class="sm${ck ? '' : ' primary'}" data-busy="Testing… (up to two minutes)">${ck ? 'Test again' : `Run the test on v${n(sel.version)}`}</button></form>` : '<p class="muted" style="margin:0">Pick a draft in Versions, or save one, to test it.</p>'}
${ck ? `<h3 style="margin:16px 0 6px;font-size:14px">v${n(sel.version)}, tested ${when(sel.checkedAt)} against v${n(ck.against)} ${ck.usable ? pill('Usable', 'ok') : pill('Not usable', 'warn')}</h3>
${tbl('<th>Measure</th><th>Recorded</th><th>v' + n(sel.version) + '</th>', ck.metrics.map((m) => `<tr><td>${esc(m.label)}</td><td>${esc(m.before) || '<span class="muted">–</span>'}</td><td><b>${esc(m.after)}</b></td></tr>`).join(''))}
<details style="margin-top:10px"><summary>Article by article (${n(ck.lines?.length)})</summary>${tbl('<th>Article</th><th>Recorded</th><th>v' + n(sel.version) + '</th><th>Your correction</th>', (ck.lines ?? []).map((l) => `<tr><td><a href="/admin/radar/item?id=${n(l.id)}">${esc(clip(l.title, 90))}</a>${l.signal ? `<div class="muted" style="font-size:12px">${esc(l.signal)}</div>` : ''}</td><td class="nowrap">${esc(l.before)}</td><td>${l.same === false ? `<b>${esc(l.after)}</b>` : esc(l.after)}</td><td>${l.feedback ? `${l.feedback.verdict === 'good' ? pill('Right', 'ok') : pill('Wrong', 'warn')} ${esc(clip(l.feedback.note, 80))}` : '<span class="muted">–</span>'}</td></tr>`).join(''))}</details>` : ''}`) : '';
    const items = role === 'analyst' || role === 'challenger' ? (await db.prepare(`SELECT id, title, status FROM radar_items WHERE status IN ('kept', 'dropped', 'shortlisted') ORDER BY collected_at DESC LIMIT 30`).all()).results : [];
    const vIn = `<input type="hidden" name="v" value="${sel.version}">`;
    const which = sel.version === active ? 'the prompt in use' : `v${n(sel.version)} (agents still use v${n(active)})`;
    const play = role === 'charter' || role === 'scout' || role === 'reviewer' || role === 'librarian' || role === 'editor' || role === 'monthly' || role === 'critic' ? '' : card('Try it', role === 'desk' || role === 'deepdive'
        ? `<form method="post" action="/admin/radar/prompts/test"><input type="hidden" name="role" value="${role}">${vIn}<p class="muted" style="margin-top:0">Looks for this week's stories with the widest coverage (last 7 days, every source), asks the desk editor to pick one, then runs the deep analyst on it, or on the widest story if the desk editor picks none. The ${role === 'desk' ? 'desk editor' : 'deep analyst'} uses ${which}. Nothing is saved. About 300 to 1,500 neurons.</p><button class="sm" type="submit" data-busy="Thinking… (up to two minutes)">Dry run on this week's headlines</button></form>`
        : role === 'strategist'
            ? `<form method="post" action="/admin/radar/prompts/test"><input type="hidden" name="role" value="strategist">${vIn}<p class="muted" style="margin-top:0">Runs the strategist with ${which} on the signals waiting for the next edition and shows what it would write. Nothing is saved. About 500 to 1,500 neurons.</p><button class="sm" type="submit" data-busy="Thinking… (up to two minutes)">Dry run the strategist</button></form>`
            : `<form method="post" action="/admin/radar/prompts/test"><input type="hidden" name="role" value="${role}">${vIn}${f('Article', `<select name="item" style="width:100%">${items.map((i) => `<option value="${i.id}">[${esc(i.status)}] ${esc(clip(i.title, 90))}</option>`).join('')}</select>`)}<p class="muted" style="margin-top:0">Runs the analyst and the challenger on this one article and shows the result; the ${role} uses ${which}. The item is not changed. About 100 to 300 neurons.</p><button class="sm" type="submit" data-busy="Thinking…"${items.length ? '' : ' disabled'}>Try on this article</button></form>`);
    // This version: put it in use, restore it or throw it away.
    const reasonNeeded = !tested && isOpen;
    const useLabel = sel.status === 'retired' ? (sel.version === 0 ? 'Restore the built-in text' : `Restore v${n(sel.version)}`) : `Put v${n(sel.version)} in use`;
    const blocked = isOpen && tested && sel.status !== 'checked' ? `Run the performance test first.` : isOpen && ck && ck.usable === false ? 'The test found it not usable.' : '';
    const actions = sel.version === active ? `<p style="margin:0">${vPill('active')} Agents use this version${inUse?.activatedAt ? ` since ${when(inUse.activatedAt)}` : ''}.</p>`
        : `<form method="post" action="/admin/radar/prompts/save"><input type="hidden" name="role" value="${role}"><input type="hidden" name="do" value="use"><input type="hidden" name="v" value="${sel.version}">
${f(reasonNeeded ? 'Why (required)' : 'Why (optional)', `<input type="text" name="reason" maxlength="300" style="width:100%"${reasonNeeded ? ' required minlength="15" placeholder="This agent cannot be tested on past articles: say why"' : ''}>`)}
<div class="actions"><button type="submit" class="sm primary"${blocked ? ' disabled' : ''} data-confirm="${esc(`${useLabel}? The next agent call uses it.`)}">${useLabel}</button>${blocked ? `<span class="muted" style="font-size:12.5px">${blocked}</span>` : ''}</div></form>
${isOpen ? `<form method="post" action="/admin/radar/prompts/save" style="margin-top:8px"><input type="hidden" name="role" value="${role}"><input type="hidden" name="do" value="discard"><input type="hidden" name="v" value="${sel.version}"><button type="submit" class="sm" data-confirm="Discard draft v${n(sel.version)}?">Discard this draft</button></form>` : ''}`;
    const thisCard = card(`v${n(sel.version)} ${vPill(sel.status)}`, `${sel.note ? `<p style="margin-top:0">${esc(sel.note)}</p>` : ''}<p class="muted" style="margin-top:0;font-size:12.5px">${sel.builtIn ? 'The text that ships with the site.' : `Saved ${when(sel.createdAt)}${sel.basedOn != null ? `, from v${n(sel.basedOn)}` : ''}.`}</p>${actions}`);
    const versionsCard = card('Versions', tbl('<th>Version</th><th>State</th><th>Note</th><th>Saved</th>', versions.filter((x) => x.status !== 'discarded' || x.version === sel.version).map((x) => `<tr${x.version === sel.version ? ' class="sel"' : ''}><td><a href="${vHref(x.version)}"><b>v${n(x.version)}</b></a></td><td>${vPill(x.status)}</td><td>${esc(clip(x.note, 80))}</td><td class="nowrap">${x.builtIn ? '<span class="muted">built in</span>' : when(x.createdAt)}</td></tr>`).join('')), { flush: true });
    const stats = await versionStats(db, role);
    const statsCard = role === 'charter' ? '' : card('Performance by version', stats.length ? `${tbl('<th>Version</th><th>Calls</th><th>Usable</th><th>Neurons a call</th><th>Time</th><th>Corrections</th>', stats.map((x) => `<tr${x.version === active ? ' class="sel"' : ''}><td><a href="${vHref(x.version)}">v${n(x.version)}</a></td><td>${neur(x.calls)}</td><td>${x.okShare == null ? '–' : `${x.okShare}%`}</td><td>${neur(x.neurons)}</td><td class="nowrap">${x.ms ? `${(x.ms / 1000).toFixed(1)} s` : '–'}</td><td>${x.feedback.good + x.feedback.wrong ? `${x.feedback.good} right, ${x.feedback.wrong} wrong` : '<span class="muted">–</span>'}</td></tr>`).join(''))}<p class="muted" style="margin:10px 16px 12px;font-size:12.5px">Real runs only; tests and dry runs are left out. Usable: the model returned an answer the agent could use.</p>` : '<p class="muted" style="margin:0">No call yet.</p>', { flush: !!stats.length });
    const fbRows = role in FEEDBACK_ROLES ? (await db.prepare(`SELECT * FROM radar_feedback WHERE role = ? ORDER BY id DESC LIMIT 30`).bind(role).all()).results : [];
    const fbCard = role in FEEDBACK_ROLES ? card(`Your corrections (${fbRows.length})`, `<p class="muted" style="margin-top:0">Added after the prompt in every call: the last 8 notes still in use, from the last 90 days. Give them on a signal's page or an edition's page. The performance test checks drafts against them.</p>${fbRows.length ? tbl('<th>Verdict</th><th>Note</th><th>When</th><th></th>', fbRows.map((x) => `<tr${x.active ? '' : ' class="muted"'}><td>${x.verdict === 'good' ? pill('Right', 'ok') : pill('Wrong', 'warn')}</td><td>${esc(x.note ?? '')}${x.about ? `<div class="muted" style="font-size:12px">${x.item_id ? `<a href="/admin/radar/item?id=${x.item_id}">` : x.edition_id ? `<a href="/admin/radar/edition?id=${x.edition_id}">` : '<a>'}${esc(x.about)}</a></div>` : ''}</td><td class="nowrap">${when(x.at)}</td><td><form method="post" action="/admin/radar/feedback" class="inline"><input type="hidden" name="off" value="${x.id}"><input type="hidden" name="back" value="/admin/radar/prompts?role=${role}"><button type="submit" class="sm">${x.active ? 'Stop using' : 'Use again'}</button></form></td></tr>`).join('')) : '<p class="muted" style="margin:0">None yet.</p>'}`, { flush: !!fbRows.length }) : '';
    const changes = await promptChanges(db, role);
    const logCard = card('Change log', tbl('<th>When</th><th>What</th><th>Versions</th>', changes.map((x) => `<tr><td class="nowrap">${when(x.at)}</td><td><b>${esc(CHANGE_KIND[x.kind] ?? x.kind)}</b><div class="muted" style="font-size:12px">${esc(clip(x.note, 220))}</div></td><td class="nowrap">v${n(x.from_v)} → v${n(x.to_v)}</td></tr>`).join('') || empty(3, 'No test or switch yet.')), { flush: true });
    const result = url.searchParams.get('call') ? await db.prepare(`SELECT output, role, model, neurons, prompt_version FROM radar_calls WHERE id = ?`).bind(Number(url.searchParams.get('call'))).first() : null;
    let resultHtml = '';
    if (result) {
        let out = String(result.output ?? '');
        try {
            out = JSON.stringify(JSON.parse(out), null, 2);
        }
        catch { /* raw */ }
        resultHtml = card(`Result: ${esc(result.role)} v${n(result.prompt_version)} (${esc(String(result.model).split('/').pop())}, ${neur(result.neurons)} neurons)`, `<pre style="white-space:pre-wrap;font-size:12.5px;max-height:600px;overflow:auto">${esc(out)}</pre>`);
    }
    const lead = `<p class="muted" style="margin:0 0 12px">${tested ? 'Save a change as a draft, run the performance test on past articles, then put it in use. Any version used before can be restored.' : 'Save a change as a draft, try it, then put it in use with a reason (this agent cannot be tested on past articles). Any version used before can be restored.'}</p>`;
    const body = `${notice(url.searchParams.get('msg'))}<div class="actions" style="margin:0 0 14px">${tabs}</div>${lead}
<div class="split"><div>
${editor}${testCard}${diffHtml}${play}${resultHtml}
</div><div>
${thisCard}${versionsCard}${statsCard}${fbCard}${logCard}
</div></div>
<style>.pdiff{font-size:13px;line-height:1.55;max-height:520px;overflow:auto;white-space:pre-wrap}.pdiff ins,.pdiff del{display:block}.pskip{color:var(--muted);font-size:12px;padding:4px 0;border-top:1px dashed var(--line-2);border-bottom:1px dashed var(--line-2);margin:4px 0}.tbl tr.sel td{background:var(--blue-50,rgba(47,100,150,.07))}</style>`;
    return page(v, { title: 'Prompts', sub: 'The charter shared by all agents and each agent\'s prompt, with every version, its test and its figures. Every call records the version it used.', body, badges, periodic: false });
}
export async function promptSave(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    const role = String(fd.get('role'));
    if (role !== 'charter' && !ROLES.includes(role))
        return back('/admin/radar/prompts', 'Unknown agent.');
    const path = `/admin/radar/prompts?role=${role}`;
    const act = String(fd.get('do') || (fd.get('reset') === '1' ? 'reset' : 'draft'));
    const ver = Number(fd.get('v'));
    if (act === 'use') {
        const r = await activateVersion(db, role, ver, String(fd.get('reason') || ''));
        return back(`${path}&v=${ver}`, r.error ?? `v${r.to} is in use now (was v${r.from}). The next call uses it.`);
    }
    if (act === 'discard') {
        const r = await discardVersion(db, role, ver);
        return back(path, r.error ?? `Draft v${ver} discarded.`);
    }
    if (act === 'test') {
        const r = await testVersion(env, db, role, ver);
        return back(`${path}&v=${ver}`, r.error ?? `Tested v${ver} on ${r.cases} past article${r.cases === 1 ? '' : 's'}: ${r.answered} answered${r.failed ? `, ${r.failed} failed` : ''}, ${neur(r.neurons)} neurons.${r.usable ? '' : ' Not usable: fewer than half gave an answer.'}`);
    }
    if (act === 'reset')
        return back(`${path}&v=0`, 'To go back to the built-in text, pick v0 in Versions and restore it.');
    const r = await saveDraft(db, role, String(fd.get('text') || ''), String(fd.get('note') || ''), fd.get('based_on'));
    if (role !== 'charter' && fd.has('models')) {
        const m = String(fd.get('models')).split(/[\s,]+/).filter((x) => /^@(cf|hf)\/[\w.\-/]+$/.test(x));
        await setRadarSetting(db, `models:${role}`, m.length && m.join(',') !== MODELS[role].join(',') ? m.join(',') : null);
    }
    if (r.error)
        return back(r.version ? `${path}&v=${r.version}` : path, r.error);
    return back(`${path}&v=${r.version}`, `Saved as draft v${r.version}. Agents still use the version in use.${checkOf(role) === 'golden' ? ' Run the performance test next.' : ''}`);
}
export async function promptTest(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    const role = String(fd.get('role'));
    const s = await radarSettings(db);
    const p = await prompts(db, s);
    // Try a draft or an older version: the selected text replaces the one in use for this run only.
    const tv = Number(fd.get('v'));
    if (Number.isFinite(tv) && fd.has('v') && ROLES.includes(role)) {
        const row = (await promptVersions(db, role, s)).versions.find((x) => x.version === tv);
        if (row) { p.text = { ...p.text, [role]: row.text }; p.version = { ...p.version, [role]: tv }; }
    }
    const ctx = { db, ai: env.AI, s, p, runId: 0, did: [], errors: [], budget: num(s, 'daily_neurons') };
    const keepV = Number.isFinite(tv) && fd.has('v') ? `&v=${tv}` : '';
    try {
        if (role === 'strategist') {
            const sig = (await db.prepare(`SELECT i.id, i.signal, i.title, i.grp, i.trend_hint, i.analysis_json, s.name AS source FROM radar_items i LEFT JOIN radar_sources s ON s.id = i.source_id
          WHERE i.status = 'kept' AND i.edition_id IS NULL ORDER BY i.score DESC LIMIT 40`).all()).results;
            if (!sig.length)
                return back('/admin/radar/prompts?role=strategist', 'No kept signal to work on yet.');
            const briefs = sig.map((r) => { const a = parse(r.analysis_json, {}); return { id: r.id, source: r.source, signal: r.signal || r.title, what_changed: a.what_changed, our_angle: a.our_angle, [IMPL]: a[IMPL], group: r.grp, trend: r.trend_hint }; });
            const trends = (await liveTrends(db)).map(({ id: _id, ...t }) => t);
            const r = await callModel(env.AI, db, {
                role: 'strategist', models: p.models.strategist, test: true, promptVersion: p.version.strategist, budget: num(s, 'daily_neurons'), maxTokens: 9000, schema: STRATEGIST_SCHEMA,
                system: `${p.charter}\n\n${p.text.strategist}\n\nReply with one JSON object that follows the schema. No prose outside it.`,
                user: `TRENDS ON THE RADAR NOW:\n${JSON.stringify(trends)}\n\nTHIS WEEK'S SIGNALS (${briefs.length}):\n${JSON.stringify(briefs)}\n\nWrite this week's edition.`,
            });
            const last = await db.prepare(`SELECT id FROM radar_calls WHERE role = 'test:strategist' ORDER BY id DESC LIMIT 1`).first();
            return redirect(`/admin/radar/prompts?role=strategist${keepV}&call=${last?.id}&msg=${encodeURIComponent(`Dry run done (${neur(r.neurons)} neurons).`)}`);
        }
        if (role === 'desk' || role === 'deepdive') {
            const items = (await db.prepare(`SELECT i.id, i.title, i.url, i.snippet, i.published_at, i.collected_at, i.source_id, s.name AS source, s.weight FROM radar_items i
          LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.collected_at > datetime('now', '-7 days') ORDER BY i.id DESC LIMIT 4000`).all()).results;
            const { candidates } = findStories(items, {}, num(s, 'story_min_sources'));
            if (!candidates.length)
                return back(`/admin/radar/prompts?role=${role}`, `No story reached ${num(s, 'story_min_sources')} sources in the last 7 days. Lower "Sources needed for a big story" in Settings to test.`);
            const sysOf = (r) => `${p.charter}\n\n${p.text[r]}\n\nReply with one JSON object that follows the schema. No prose outside it.`;
            const d = await callModel(env.AI, db, {
                role: 'desk', models: p.models.desk, test: true, promptVersion: p.version.desk, budget: num(s, 'daily_neurons'), maxTokens: 600, schema: DESK_SCHEMA_PUBLIC, system: sysOf('desk'),
                user: `STORIES WITH THE WIDEST COVERAGE THIS WEEK (${candidates.length}):\n${JSON.stringify(candidates.map((x, i) => ({ index: i, sources_this_week: x.sources, headlines: x.items.map((it) => `${it.title} (${it.source})`) })))}`,
            });
            const i = Number(d.data.pick) >= 0 && candidates[Number(d.data.pick)] ? Number(d.data.pick) : 0;
            const cand = candidates[i];
            const trends = (await liveTrends(db)).map((t) => ({ slug: t.slug, name: t.name, ring: t.ring }));
            const r = await callModel(env.AI, db, {
                role: 'deepdive', models: p.models.deepdive, test: true, promptVersion: p.version.deepdive, budget: num(s, 'daily_neurons'), maxTokens: 6000, schema: DEEPDIVE_SCHEMA, system: sysOf('deepdive'),
                user: `THE STORY: ${d.data.story || cand.label}\nWHY IT MATTERS (desk editor): ${d.data.why ?? ''}\nTHE QUESTION TO ANSWER: ${d.data.angle ?? ''}\n\nHEADLINES AND SNIPPETS (${cand.items.length} sources):\n${JSON.stringify(cand.items.map((m) => ({ source: m.source, date: m.date, title: m.title, snippet: m.snippet })))}\n\nARTICLE TEXT:\n[]\n\nTRENDS ON THE RADAR:\n${JSON.stringify(trends)}\n\nOUR PREMIUM BRIEFING PACKS:\n${JSON.stringify(RADAR_PACKS)}\n\nWrite the big story of the week.`,
            });
            const last = await db.prepare(`SELECT id FROM radar_calls WHERE role = 'test:deepdive' ORDER BY id DESC LIMIT 1`).first();
            return redirect(`/admin/radar/prompts?role=${role}${keepV}&call=${last?.id}&msg=${encodeURIComponent(`Desk editor: ${Number(d.data.pick) >= 0 ? `picked "${clip(d.data.story, 80)}"` : `no story worth it (${clip(d.data.why, 120)}); the deep analyst ran on the widest one`}. ${candidates.length} candidates: ${candidates.map((x) => `${x.label} (${x.sources} sources)`).join('; ')}. Deep analysis: ${neur(r.neurons)} neurons.`)}`);
        }
        const item = await db.prepare(`SELECT i.*, s.name AS source, s.kind FROM radar_items i LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.id = ?`).bind(Number(fd.get('item'))).first();
        if (!item)
            return back('/admin/radar/prompts?role=analyst', 'Choose an article.');
        const out = await analyseItem(ctx, item, { test: true });
        const last = await db.prepare(`SELECT id FROM radar_calls WHERE role IN ('test:analyst', 'test:challenger') ORDER BY id DESC LIMIT 1`).first();
        return redirect(`/admin/radar/prompts?role=${role === 'challenger' ? 'challenger' : 'analyst'}${keepV}&call=${last?.id}&msg=${encodeURIComponent(`Verdict: ${out.verdict}. ${out.reason}`)}`);
    }
    catch (e) {
        return back(`/admin/radar/prompts?role=${role}`, `The test failed: ${String(e).slice(0, 300)}`);
    }
}
// Settings ---------------------------------------------------------------------------------------------------------
const DAY_SHORT = { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 0: 'Sun' };
const ORD_WORD = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', last: 'last' };
const DAY_LONG = { 1: 'Monday', 2: 'Tuesday', 3: 'Wednesday', 4: 'Thursday', 5: 'Friday', 6: 'Saturday', 0: 'Sunday' };
/** The schedule in one or two sentences (D70): on the overview and the settings page. */
export function scheduleText(s, now = new Date(), taken = new Set()) {
    const day = DAY_LONG[num(s, 'edition_day')] ?? 'Sunday';
    const hour = num(s, 'edition_hour');
    const bkk = (hour + 7) % 24;
    const when = periodWord(s) === 'month' ? `on the ${ORD_WORD[String(s.edition_week ?? '1')] ?? 'first'} ${day} of each month` : `every ${day}`;
    const next = nextEditionAt(s, now, taken);
    const nextTxt = next ? `${next.toISOString().slice(0, 10)} ${String(hour).padStart(2, '0')}:00 UTC (${bkk}:00 in Bangkok)` : '';
    const days = String(s.work_days ?? '').split(',').filter((x) => x in DAY_SHORT);
    const every = Math.max(0.5, num(s, 'work_every_hours'));
    const runs = Math.max(1, Math.floor(24 / every));
    const est = runs * (Math.max(1, num(s, 'scout_calls_per_run')) * 170 + Math.max(1, num(s, 'analyse_per_run')) * 80);
    return `${on(s, 'enabled') ? '' : 'Scheduled runs are off. '}The edition is drafted ${when}, from ${String(hour).padStart(2, '0')}:00 UTC${nextTxt ? `; the next one on ${nextTxt}` : ''}. The scout and the analyst work every ${every} hour${every === 1 ? '' : 's'} on ${days.length === 7 ? 'every day' : days.length ? days.map((x) => DAY_SHORT[x]).join(', ') : 'no day'}, never on the edition day: at most ${runs} work run${runs === 1 ? '' : 's'} a day, about ${neur(est)} neurons at most. Feeds are collected every 30 minutes, at no AI cost.`;
}
/** Weeks that already have an edition: the edition step skips them, so the next date does too. */
const takenWeeks = async (db) => new Set((await db.prepare(`SELECT week FROM radar_editions`).all()).results.map((r) => String(r.week)));
const SCHEDULE_KEYS = ['enabled', 'edition_cadence', 'edition_week', 'edition_day', 'edition_hour', 'work_days', 'work_every_hours', 'scout_calls_per_run', 'analyse_per_run'];
/** Words for site settings shown in the schedule card, now that the schedule is not every 30 minutes (D70). */
const SCHEDULE_WORDS = {
    enabled: { hint: 'On: the Cron trigger checks every 30 minutes and does what is due (see the schedule below).' },
    edition_day: { label: 'Edition day', hint: 'The weekday of the edition (UTC).' },
    edition_hour: { label: 'Edition hour (UTC)', hint: 'From this hour on the edition day. 2 = 9 AM Bangkok.' },
    analyse_per_run: { label: 'Articles analysed per work run', hint: 'Each article: its page, the analyst and the challenger (about 80 neurons).' },
};
export async function radarSettingsPage(env, url, v, badges) {
    const db = await setup(env);
    const s = await radarSettings(db);
    const all = [...SCHEDULE_SETTINGS, ...SETTINGS];
    const field = (d) => {
        const val = s[d.key] ?? d.def;
        const w = SCHEDULE_WORDS[d.key] ?? {};
        const input = d.kind === 'switch' ? `<select name="${d.key}"><option value="on"${val === 'on' ? ' selected' : ''}>On</option><option value="off"${val !== 'on' ? ' selected' : ''}>Off</option></select>`
            : d.kind === 'select' ? `<select name="${d.key}">${d.options.map(([k, l]) => `<option value="${k}"${k === val ? ' selected' : ''}>${l}</option>`).join('')}</select>`
                : d.kind === 'days' ? `<input type="hidden" name="${d.key}" value=""><div class="actions" style="gap:10px">${d.options.map(([k, l]) => `<label style="font-weight:400;display:inline-flex;gap:4px;align-items:center"><input type="checkbox" name="${d.key}" value="${k}"${String(val).split(',').includes(k) ? ' checked' : ''}> ${l.slice(0, 3)}</label>`).join('')}</div>`
                    : `<input type="text" inputmode="decimal" name="${d.key}" value="${esc(val)}">`;
        return f(w.label ?? d.label, input, esc(w.hint ?? d.hint));
    };
    const sched = SCHEDULE_KEYS.map((k) => all.find((d) => d.key === k)).filter(Boolean).map(field).join('');
    const rest = SETTINGS.filter((d) => !SCHEDULE_KEYS.includes(d.key)).map(field).join('');
    const grid = (x) => `<div class="form2" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">${x}</div>`;
    const body = `${notice(url.searchParams.get('msg'))}<form method="post" action="/admin/radar/settings/save">
${card('Schedule', `<p style="margin-top:0">${esc(scheduleText(s, new Date(), await takenWeeks(db)))}</p>${grid(sched)}<button type="submit" class="sm primary">Save</button>`)}
${card('Budget, thresholds and the rest', `${grid(rest)}<button type="submit" class="sm primary">Save</button>`)}
</form>
${card('What it costs', `<p style="margin-top:0">Workers AI is billed in neurons. The Workers Free plan includes 10,000 neurons a day and stops there; on Workers Paid the first 10,000 a day are free and the rest cost $0.011 per 1,000. A typical day here (about 300 items read, 15 articles analysed) uses 3,000 to 8,000 neurons; the weekly edition about 1,000 to 3,000. The daily budget above stops runs before it is spent.</p>`)}`;
    return page(v, { title: 'Radar settings', sub: 'Schedule, budget and thresholds', body, badges, periodic: false });
}
export async function radarSettingsSave(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    for (const d of [...SCHEDULE_SETTINGS, ...SETTINGS]) {
        if (!fd.has(d.key))
            continue;
        let val = String(fd.get(d.key)).trim();
        // Ticked days (D70): the hidden empty field keeps "no day ticked" from being read as "not on the form".
        if (d.kind === 'days')
            val = fd.getAll(d.key).map(String).filter((k) => d.options.some(([o]) => o === k)).join(',');
        if (d.kind === 'number') {
            const x = Number(val);
            if (!Number.isFinite(x) || x < 0)
                continue;
            val = String(x);
        }
        if (d.kind === 'switch')
            val = val === 'on' ? 'on' : 'off';
        if (d.kind === 'select' && !d.options.some(([k]) => k === val))
            continue;
        await setRadarSetting(db, d.key, val === d.def ? null : val);
    }
    return back('/admin/radar/settings', `Saved. ${scheduleText(await radarSettings(db), new Date(), await takenWeeks(db))}`);
}
// Runs -------------------------------------------------------------------------------------------------------------
export async function runsPage(env, url, v, badges) {
    const db = await setup(env);
    const [runs, calls, byRole] = await Promise.all([
        db.prepare(`SELECT * FROM radar_runs ORDER BY id DESC LIMIT 60`).all(),
        db.prepare(`SELECT id, at, role, model, prompt_version, tokens_in, tokens_out, neurons, ms, ok, error, item_id, edition_id FROM radar_calls ORDER BY id DESC LIMIT 80`).all(),
        db.prepare(`SELECT role, model, COUNT(*) AS c, SUM(neurons) AS n, SUM(ok = 0) AS bad, AVG(ms) AS ms FROM radar_calls WHERE at > datetime('now', '-7 days') GROUP BY role, model ORDER BY n DESC`).all(),
    ]);
    const body = `${card('AI use by agent, last 7 days', tbl('<th>Agent</th><th>Model</th><th class="num">Calls</th><th class="num">Failed</th><th class="num">Avg time</th><th class="num">Neurons</th><th class="num">At list price</th>', byRole.results.map((r) => `<tr><td>${esc(r.role)}</td><td>${esc(String(r.model).split('/').pop())}</td><td class="num">${n(r.c)}</td><td class="num">${n(r.bad)}</td><td class="num">${(Number(r.ms) / 1000).toFixed(1)} s</td><td class="num">${neur(r.n)}</td><td class="num">${money(Number(r.n))}</td></tr>`).join('') || empty(7, 'No call yet.')), { flush: true })}
${card('Model calls', tbl('<th>When</th><th>Agent</th><th>Model</th><th class="num">Prompt</th><th class="num">Tokens</th><th class="num">Neurons</th><th class="num">Time</th><th>About</th><th>OK</th>', calls.results.map((c) => `<tr><td class="nowrap"><a href="/admin/radar/call?id=${c.id}">${when(c.at)}</a></td><td>${esc(c.role)}</td><td>${esc(String(c.model).split('/').pop())}</td><td class="num">v${n(c.prompt_version)}</td><td class="num">${n(c.tokens_in)} / ${n(c.tokens_out)}</td><td class="num">${neur(c.neurons)}</td><td class="num">${(Number(c.ms) / 1000).toFixed(1)} s</td><td>${c.item_id ? `<a href="/admin/radar/item?id=${c.item_id}">item</a>` : c.edition_id ? `<a href="/admin/radar/edition?id=${c.edition_id}">edition</a>` : ''}</td><td>${c.ok ? '✓' : `<span title="${esc(c.error)}">✗ ${esc(clip(c.error, 60))}</span>`}</td></tr>`).join('') || empty(9, 'No call yet.')), { flush: true })}
${card('Runs', tbl('<th>Started</th><th>Finished</th><th>By</th><th>What it did</th><th class="num">Neurons</th>', runs.results.map((r) => `<tr><td class="nowrap">${when(r.started_at)}</td><td class="nowrap">${r.finished_at ? when(r.finished_at) : 'running'}</td><td>${esc(r.trigger)}</td><td>${esc(r.did ?? '').replace(/\n/g, '<br>')}${r.errors ? `<div style="color:var(--bad)">${esc(r.errors).replace(/\n/g, '<br>')}</div>` : ''}</td><td class="num">${neur(r.neurons)}</td></tr>`).join('') || empty(5, 'No run yet.')), { flush: true })}`;
    return page(v, { title: 'Radar runs', sub: 'Every run and every model call: the audit trail', body, badges, periodic: false, crumbs: [['Radar', '/admin/radar']] });
}
export const RADAR_DEFAULTS_FOR_TESTS = { CHARTER, PROMPTS, isoWeek };
// Big story of the week (D51) -------------------------------------------------------------------------------------
const FOCUS_STATE = {
    detect: 'Looking for a story at the next run', desk: 'The desk editor decides at the next run', read: 'Reading the articles', write: 'Being written',
    review: 'Being reviewed', revise: 'Being revised', done: 'Written', none: 'No big story this week', failed: 'Failed',
};
/** The big-story card on the edition page: its own form (POST /admin/radar/focus), so it never mixes with the edition's edits. */
async function focusCard(db, ed) {
    const fr = await focusRow(db, Number(ed.id)).catch(() => null);
    const open = !['published', 'discarded'].includes(String(ed.status));
    const cands = parse(fr?.candidates_json, []);
    const pick = parse(fr?.pick_json, {});
    const fo = parse(fr?.focus_json, null);
    const rv = parse(fr?.review_json, null);
    const state = String(fr?.state ?? 'none');
    const hidden = Number(fr?.hidden ?? 0) === 1;
    const ro = open ? '' : ' disabled';
    const head = `<p style="margin-top:0">${pill(FOCUS_STATE[state] ?? state, state === 'done' ? (hidden ? 'warn' : 'ok') : state === 'failed' ? 'bad' : 'info')}${hidden ? ' ' + pill('Hidden from the site', 'warn') : ''} ${pick.story ? `Story: <b>${esc(pick.story)}</b>${pick.by === 'editor' ? ' (your pick)' : ''}` : pick.none ? `<span class="muted">Desk editor: ${esc(pick.why ?? 'nothing worth a deep analysis')}</span>` : ''}</p>${fr?.error ? `<div class="note warn">Last error: ${esc(fr.error)}</div>` : ''}`;
    const candList = cands.length ? `<p class="muted" style="margin:8px 0 4px">Stories with the widest coverage this week</p><ul style="margin:0;padding-left:18px">${cands.map((c, i) => `<li><b>${esc(c.label)}</b> <span class="muted">${n(c.sources)} sources${c.spike > 1 ? `, ${c.spike}x the usual level` : ''}</span>${open ? ` <button type="submit" name="do" value="pick:${i}" class="sm" data-confirm="Write the big story on this one? It takes a few runs (about 1,000 to 2,000 neurons).">Write on this story</button>` : ''}<br><span class="muted" style="font-size:12px">${c.items.slice(0, 3).map((x) => esc(clip(x.title, 80))).join(' / ')}</span></li>`).join('')}</ul>` : '<p class="muted" style="margin:8px 0 0">No story reached the coverage threshold this week.</p>';
    const topic = open ? `${f('Or name a story yourself', `<input type="text" name="topic" placeholder="${esc(A.storyExample)}" style="width:100%" maxlength="120">`, "We find this week's headlines with these words and write on them.")}<div class="actions"><button type="submit" name="do" value="topic" class="sm" data-confirm="Write the big story on this topic?">Write on this topic</button></div>` : '';
    const lines = (a) => esc((a ?? []).join('\n'));
    const editor = fo ? `${f('Title', `<input type="text" name="title" value="${esc(fo.title)}" maxlength="120" style="width:100%"${ro}>`)}${f('One-line summary', `<input type="text" name="dek" value="${esc(fo.dek)}" maxlength="300" style="width:100%"${ro}>`)}
${f('What happened', `<textarea class="ta-s" name="what_happened" rows="3"${ro}>${esc(fo.what_happened)}</textarea>`)}
${f('Beyond the headlines', `<textarea name="beyond_headlines" rows="8" style="font-family:inherit;font-size:14px"${ro}>${esc(fo.beyond_headlines)}</textarea>`, 'blank line between paragraphs')}
<div class="cols">${f('What follows', `<textarea class="ta-s" name="second_order" rows="4"${ro}>${lines(fo.second_order)}</textarea>`, 'one per line')}${f(A.lens, `<textarea class="ta-s" name="${LENS}" rows="4"${ro}>${esc((fo[LENS] ?? []).map((b) => `${b.area}: ${b.insight}`).join('\n'))}</textarea>`, `one per line: ${LENS_AREAS.join(', ')}, then a colon`)}</div>
<div class="cols">${f('Questions to ask', `<textarea class="ta-s" name="questions" rows="4"${ro}>${lines(fo.questions)}</textarea>`, 'one per line')}${f('Signposts', `<textarea class="ta-s" name="signposts" rows="4"${ro}>${lines(fo.signposts)}</textarea>`, 'one per line')}</div>
${f('Our view', `<textarea class="ta-s" name="our_view" rows="3"${ro}>${esc(fo.our_view)}</textarea>`)}
${f(A.packs, `<select name="packs" multiple size="4" style="width:100%"${ro}>${RADAR_PACKS.map((p) => `<option value="${p.slug}"${(fo.packs ?? []).includes(p.slug) ? ' selected' : ''}>${esc(p.title)}</option>`).join('')}</select>`)}
${rv ? `<p class="muted" style="margin:8px 0 4px">Reviewer: ${rv.pass ? 'passed' : 'issues'}${rv.words ? `, ${n(rv.words)} words` : ''}</p>${rv.issues?.length ? `<ul style="margin:0;padding-left:18px">${rv.issues.map((x) => `<li><b>${esc(x.where)}</b>: ${esc(x.problem)} <span class="muted">Fix: ${esc(x.fix)}</span></li>`).join('')}</ul>` : ''}` : ''}
${open ? `<div class="actions"><button type="submit" name="do" value="save" class="sm">Save the big story</button><button type="submit" name="do" value="${hidden ? 'show' : 'hide'}" class="sm">${hidden ? 'Show it with the edition' : 'Leave it out of the edition'}</button></div>` : ''}` : '';
    return card('The big story of the week', `<form method="post" action="/admin/radar/focus"><input type="hidden" name="id" value="${ed.id}">${head}${editor}${candList}${topic}</form>`);
}
export async function focusSave(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    const id = Number(fd.get('id'));
    const path = `/admin/radar/edition?id=${id}`;
    const ed = await db.prepare(`SELECT id, status FROM radar_editions WHERE id = ?`).bind(id).first();
    if (!ed)
        return back('/admin/radar/editions', 'No such edition.');
    if (ed.status === 'published' || ed.status === 'discarded')
        return back(path, `This edition is ${ed.status}.`);
    await db.prepare(`INSERT INTO radar_focus (edition_id, state, updated_at) VALUES (?, 'none', datetime('now')) ON CONFLICT(edition_id) DO NOTHING`).bind(id).run();
    const fr = (await focusRow(db, id));
    const doIt = String(fd.get('do') || 'save');
    const restart = (pick) => db.prepare(`UPDATE radar_focus SET pick_json = ?, state = 'read', reading_json = NULL, focus_json = NULL, review_json = NULL, revisions = 0, hidden = 0, error = NULL, fails = 0, updated_at = datetime('now') WHERE edition_id = ?`)
        .bind(JSON.stringify(pick), id).run();
    if (doIt.startsWith('pick:')) {
        const c = parse(fr.candidates_json, [])[Number(doIt.slice(5))];
        if (!c)
            return back(path, 'That story is no longer in the list.');
        await restart({ story: c.label, why: 'Chosen by the editor.', angle: A.deskAngle, items: c.items, days: c.days, sources: c.sources, by: 'editor' });
        return back(path, 'The big story will be written over the next runs (or press Run one full step on the Radar overview).');
    }
    if (doIt === 'topic') {
        const topic = String(fd.get('topic') ?? '').trim().slice(0, 120);
        const items = await itemsForTopic(db, topic);
        if (items.length < 2)
            return back(path, `Only ${items.length} headline${items.length === 1 ? '' : 's'} this week match "${topic}". Try fewer or other words.`);
        const days = {};
        for (const it of items)
            if (it.date)
                days[String(it.date)] = (days[String(it.date)] ?? 0) + 1;
        await restart({ story: topic, why: 'Chosen by the editor.', angle: A.deskAngle, items, days, sources: new Set(items.map((x) => x.source)).size, by: 'editor' });
        return back(path, `Found ${items.length} headlines. The big story will be written over the next runs.`);
    }
    if (doIt === 'hide' || doIt === 'show') {
        await db.prepare(`UPDATE radar_focus SET hidden = ?, updated_at = datetime('now') WHERE edition_id = ?`).bind(doIt === 'hide' ? 1 : 0, id).run();
        return back(path, doIt === 'hide' ? 'The big story is left out of this edition.' : 'The big story will be published with this edition.');
    }
    if (FOCUS_PENDING.includes(String(fr.state)))
        return back(path, 'The big story is still being written; edit it once it is done.');
    const fo = parse(fr.focus_json, null);
    if (!fo)
        return back(path, 'Nothing to save yet.');
    const g = (k) => String(fd.get(k) ?? '').trim();
    const ls = (k) => g(k).split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
    const next = { ...fo, title: g('title') || fo.title, dek: g('dek'), what_happened: g('what_happened').replace(/\r\n/g, '\n'), beyond_headlines: g('beyond_headlines').replace(/\r\n/g, '\n'),
        second_order: ls('second_order'), questions: ls('questions'), signposts: ls('signposts'), our_view: g('our_view').replace(/\r\n/g, '\n'),
        [LENS]: ls(LENS).map((l) => { const m = l.match(LENS_RE); return m ? { area: m[1].toLowerCase(), insight: m[2] } : { area: A.lensFallback ?? LENS_AREAS[0], insight: l }; }),
        packs: fd.getAll('packs').map(String).filter((x) => PACK_SLUGS.has(x)).slice(0, 3) };
    await db.prepare(`UPDATE radar_focus SET focus_json = ?, state = 'done', updated_at = datetime('now') WHERE edition_id = ?`).bind(JSON.stringify(next), id).run();
    return back(path, 'Big story saved.');
}
// The dashboard (dashboard.delattre.me) ---------------------------------------------------------------------------
/**
 * GET /admin/radar.json: this radar in the shared format (admin-kit/radar.js RADAR_FORMAT), read by the dashboard's
 * Radar page. Paths are this admin's own; the dashboard points them into its hosted copy.
 */
export async function radarJson(env) {
    return radarResponse(await radarData(env));
}
/** The radar in the shared format's fields (without the version): for radar.json and this admin's own overview. */
async function radarData(env) {
    const db = await setup(env);
    const s = await radarSettings(db);
    const [funnel, today, week, run, sources, waiting, eds, trendRows] = await Promise.all([
        db.prepare(`SELECT status, COUNT(*) AS c FROM radar_items WHERE collected_at > datetime('now', '-7 days') GROUP BY status`).all(),
        neuronsToday(db),
        db.prepare(`SELECT COALESCE(SUM(neurons), 0) AS n, COUNT(*) AS calls, SUM(ok = 0) AS bad FROM radar_calls WHERE at > datetime('now', '-7 days')`).first(),
        db.prepare(`SELECT id, started_at, finished_at, trigger, did, errors, stage, plan FROM radar_runs ORDER BY id DESC LIMIT 1`).first(),
        db.prepare(`SELECT COUNT(*) AS total, SUM(active) AS active, SUM(active = 1 AND last_status = 'error') AS failing FROM radar_sources`).first(),
        db.prepare(`SELECT COUNT(*) AS c FROM radar_items WHERE status = 'kept' AND edition_id IS NULL`).first(),
        db.prepare(`SELECT id, week, title, view, status, created_at, published_at FROM radar_editions ORDER BY id DESC LIMIT 8`).all(),
        db.prepare(`SELECT id, slug, name, ring, grp FROM radar_trends WHERE status = 'live'`).all(),
    ]);
    const fc = Object.fromEntries(funnel.results.map((r) => [String(r.status), Number(r.c)]));
    const w = await weights(db, trendRows.results.map((t) => Number(t.id))).catch(() => new Map());
    const ringIx = (r) => Math.max(0, Object.keys(RINGS).indexOf(String(r)));
    const trends = trendRows.results.map((t) => {
        const x = w.get(Number(t.id));
        return { slug: t.slug, name: t.name, ring: t.ring, segment: t.grp, strength: Math.round(Number(x?.strength ?? 0) * 100) / 100, momentum: x?.momentum ?? 'new', weeks: x?.weeks ?? 0,
            series: (x?.history ?? []).map((h) => Number(h.strength)).slice(-12), href: `/admin/radar/trends?slug=${encodeURIComponent(String(t.slug))}` };
    }).sort((a, b) => ringIx(a.ring) - ringIx(b.ring) || b.strength - a.strength);
    const editions = eds.results;
    const pub = editions.find((e) => e.status === 'published');
    const focus = pub ? await publishedFocus(db, Number(pub.id)).catch(() => null) : null;
    const ready = editions.filter((e) => e.status === 'ready'), failed = editions.filter((e) => e.status === 'failed');
    const firstPara = (t) => String(t ?? '').split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim().slice(0, 600);
    return {
        site: A.site, name: A.name, href: '/admin/radar',
        publicUrl: on(s, 'public') ? A.publicUrl : null,
        on: { scheduled: on(s, 'enabled'), public: on(s, 'public'), autoPublish: on(s, 'auto_publish'), ai: !!env.AI },
        segments: Object.entries(GROUPS).map(([key, label]) => ({ key, label })),
        rings: Object.entries(RINGS).map(([key, r]) => ({ key, label: r.label })),
        ai: { today: Math.round(today), cap: num(s, 'daily_neurons'), week: Math.round(Number(week?.n ?? 0)), calls: Number(week?.calls ?? 0), failed: Number(week?.bad ?? 0) },
        sources: { total: Number(sources?.total ?? 0), active: Number(sources?.active ?? 0), failing: Number(sources?.failing ?? 0) },
        funnel: { collected: Object.values(fc).reduce((a, b) => a + b, 0), noise: fc.noise ?? 0, dup: fc.dup ?? 0, low: fc.low ?? 0, new: fc.new ?? 0, shortlisted: fc.shortlisted ?? 0, dropped: fc.dropped ?? 0, kept: fc.kept ?? 0 },
        waiting: Number(waiting?.c ?? 0),
        lastRun: run ? { at: run.started_at, trigger: run.trigger, did: run.did ?? 'running', errors: run.errors ?? '' } : null,
        // A run counts as going for 15 minutes at most, like /admin/radar/progress (the platform can stop a run without closing it).
        running: run && !run.finished_at && Date.parse(String(run.started_at).replace(' ', 'T') + 'Z') > Date.now() - 15 * 60_000
            ? { id: run.id, trigger: run.trigger, stage: STAGE_LABEL[String(run.stage ?? '')] ?? 'Starting', startedAt: run.started_at } : null,
        latest: pub ? { id: pub.id, week: pub.week, title: pub.title ?? '', view: firstPara(pub.view), publishedAt: pub.published_at, href: `/admin/radar/edition?id=${pub.id}` } : null,
        focus: focus ? { title: String(focus.focus.title), week: pub.week } : null,
        editions: editions.map((e) => ({ id: e.id, week: e.week, title: e.title ?? '', status: e.status, at: e.published_at || e.created_at, href: `/admin/radar/edition?id=${e.id}` })),
        trends,
        needs: radarNeedItems(ready, failed, Number(sources?.failing ?? 0), !!env.AI, await readyDives(db)),
    };
}
/** The radar's open items: on the radar overview, in /admin/radar.json and in /admin/status.json (the dashboard's Needs you). */
export function radarNeedItems(ready, failed, failing, ai, dives = null) {
    return [
        { count: dives ? 1 : 0, tone: '', text: `Deep dives ready to add to the edition${dives?.week ? ` ${dives.week}` : ''}`, href: dives ? `/admin/radar/monthly?id=${dives.id}` : '/admin/radar/monthly', action: 'Publish' },
        { count: ready.length, tone: '', text: `Radar edition ready to publish${ready[0] ? `: ${ready[0].week}` : ''}`, href: ready[0] ? `/admin/radar/edition?id=${ready[0].id}` : '/admin/radar/editions', action: 'Publish' },
        { count: failed.length, tone: 'bad', text: 'Radar edition the agents could not finish', href: failed[0] ? `/admin/radar/edition?id=${failed[0].id}` : '/admin/radar/editions', action: 'Open' },
        { count: failing, tone: '', text: 'Radar sources failing to load', href: '/admin/radar/sources?f=failing', action: 'Check' },
        { count: ai ? 0 : 1, tone: 'bad', text: 'Workers AI is not bound: deploy with the "ai" binding in wrangler.jsonc', href: '/admin/radar', action: 'Open' },
    ].filter((i) => i.count > 0);
}
/** The radar's open items for /admin/status.json. Nothing (and no error) before the radar tables exist. */
export async function radarStatusNeeds(env) {
    const db = env.DB;
    const r = await db.prepare(`SELECT (SELECT COUNT(*) FROM radar_editions WHERE status = 'ready') AS ready, (SELECT COUNT(*) FROM radar_editions WHERE status = 'failed') AS failed,
      (SELECT COUNT(*) FROM radar_sources WHERE active = 1 AND last_status = 'error') AS failing, (SELECT id FROM radar_editions WHERE status = 'ready' ORDER BY id DESC LIMIT 1) AS rid,
      (SELECT week FROM radar_editions WHERE status = 'ready' ORDER BY id DESC LIMIT 1) AS rweek, (SELECT id FROM radar_editions WHERE status = 'failed' ORDER BY id DESC LIMIT 1) AS fid`).first().catch(() => null);
    if (!r)
        return [];
    const list = (count, id, week) => Array.from({ length: Number(count ?? 0) }, (_, i) => (i === 0 ? { id, week } : {}));
    return radarNeedItems(list(r.ready, r.rid, r.rweek), list(r.failed, r.fid), Number(r.failing ?? 0), !!env.AI, await readyDives(db));
}
/** Deep dives waiting for approval (D72), with their edition's week, or null. */
async function readyDives(db) {
    return db.prepare(`SELECT b.id, e.week FROM radar_monthly b LEFT JOIN radar_editions e ON e.id = b.edition_id WHERE b.state = 'ready' ORDER BY b.id DESC LIMIT 1`).first().catch(() => null);
}
// The edition's deep dives (D66, folded into the edition by D72) ----------------------------------------------------------
const MB_STYLE = `<style>.mb h2{font:500 22px var(--serif);margin:22px 0 8px}.mb h3{font-size:14px;margin:16px 0 6px}.mb p{max-width:72ch}.mb .meta-faint,.mb .rd-kicker{color:var(--muted);font-size:13px}
.mb-topic{border-top:1px solid var(--line);margin-top:22px;padding-top:6px}.mb-judge{background:var(--sunk);border-radius:8px;padding:8px 12px}.mb-against{border-left:3px solid var(--amber);padding-left:12px}
.mb-scen div{margin:0 0 8px}.mb-scen dt{font-weight:600}.mb-scen dd{margin:0}.mb-moves{border-collapse:collapse;width:100%;font-size:13.5px}.mb-moves th,.mb-moves td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}</style>`;
export async function monthlyPage(env, url, v, badges) {
    const db = await setup(env);
    const s = await radarSettings(db);
    const rows = (await db.prepare(`SELECT id, month, state, summary_json, review_json, error, created_at, published_at, edition_id FROM radar_monthly ORDER BY month DESC LIMIT 24`).all()).results;
    const id = Number(url.searchParams.get('id')) || Number(rows[0]?.id ?? 0);
    const b = id ? await db.prepare(`SELECT * FROM radar_monthly WHERE id = ?`).bind(id).first() : null;
    const thisMonth = monthKey();
    const st = (x) => pill(MONTHLY_STATE[String(x)] ?? String(x), x === 'published' ? 'ok' : x === 'ready' ? 'info' : x === 'failed' ? 'bad' : x === 'discarded' ? '' : 'mid');
    const latest = await diveEdition(db, true).catch(() => null);
    const latestMonth = latest ? monthKey(new Date(String(latest.published_at).replace(' ', 'T') + 'Z')) : thisMonth;
    const startBtn = !latest || rows.some((r) => r.month === latestMonth && r.state !== 'discarded') ? '' : `<form method="post" action="/admin/radar/monthly/save" class="inline"><input type="hidden" name="do" value="start"><button class="sm primary" type="submit" data-busy="Ranking…">Start the deep dives for ${esc(latest.week)} now</button></form>`;
    const edWeek = new Map((await db.prepare(`SELECT id, week FROM radar_editions`).all()).results.map((e) => [Number(e.id), String(e.week)]));
    const list = card('Deep dives by edition', tbl('<th>Edition</th><th>Title</th><th>State</th><th>Review</th><th>Published</th>', rows.map((r) => {
        const rv = parse(r.review_json, null);
        return `<tr><td class="nowrap"><a href="/admin/radar/monthly?id=${r.id}">${esc(edWeek.get(Number(r.edition_id)) ?? r.month)}</a></td><td>${esc(parse(r.summary_json, {}).title ?? '…')}</td><td>${st(r.state)}</td><td>${rv ? (rv.pass ? pill('Passed', 'ok') : pill(`${(rv.issues ?? []).length} issues`, 'warn')) : ''}</td><td class="nowrap">${r.published_at ? when(r.published_at) : ''}</td></tr>`;
    }).join('') || empty(5, `No deep dives yet. The agents write them after the next edition is published${on(s, 'monthly') ? '' : ', once "Deep dives in the edition" is switched on in Radar settings'}.`)), { flush: true, actions: startBtn });
    if (!b)
        return page(v, { title: 'Deep dives', sub: 'Part of the monthly edition: the 3 to 5 topics that moved most, in depth, added to the edition’s page.', body: `${notice(url.searchParams.get('msg'))}${list}`, badges, periodic: false });
    const topics = parse(b.topics_json, []);
    const cands = parse(b.candidates_json, []);
    const dives = parse(b.dives_json, {});
    const rv = parse(b.review_json, null);
    const edOf = b.edition_id ? await db.prepare(`SELECT id, week, status FROM radar_editions WHERE id = ?`).bind(Number(b.edition_id)).first() : null;
    const edPublished = edOf?.status === 'published';
    const btn = (doIt, label, o = {}) => `<button class="sm${o.primary ? ' primary' : ''}" type="submit" name="do" value="${esc(doIt)}"${o.confirm ? ` data-confirm="${esc(o.confirm)}"` : ''}${o.busy ? ` data-busy="${esc(o.busy)}"` : ''}>${label}</button>`;
    const state = String(b.state);
    const pending = ['rank', 'topics', 'waiting', 'write', 'summary', 'review'].includes(state);
    const done = topics.filter((t) => dives[t.slug]?.dive && dives[t.slug]?.critic).length;
    const progress = `<p style="margin-top:0">${st(state)} ${state === 'waiting' ? `until ${esc(String(b.wait_until ?? '').slice(0, 16))} UTC.` : ''} ${topics.length ? `${n(done)} of ${n(topics.length)} topics written.` : ''} ${b.error ? `<span style="color:var(--bad)">Last error: ${esc(clip(b.error, 200))}</span>` : ''}</p>
<p class="muted">One part is written per scheduled run, within the daily AI budget; the whole set takes about 12 calls.</p>`;
    const canSwap = ['topics', 'waiting'].includes(state);
    const topicForm = cands.length ? `<p style="margin:12px 0 6px"><b>Topics</b> ${canSwap ? '<span class="muted">(tick 3 to 5)</span>' : ''}</p><div style="display:grid;gap:6px">${cands.map((x) => {
        const picked = topics.find((t) => t.slug === x.slug);
        return `<label style="font-weight:400"><input type="checkbox" name="topic" value="${esc(x.slug)}"${picked ? ' checked' : ''}${canSwap ? '' : ' disabled'}> <b>${esc(x.name)}</b> <span class="muted">change ${esc(x.change)}, ${n(x.sources)} sources, ${n(x.against)} against, ${n(x.ring_moves)} ring move${x.ring_moves === 1 ? '' : 's'}, ${esc(LEVEL_LABEL[x.confidence] ?? x.confidence)} confidence${x.pinned ? ', pinned' : ''}</span>${picked?.why ? `<br><span class="muted" style="font-size:12px">${esc(picked.why)}</span>` : ''}</label>`;
    }).join('')}</div>` : '';
    const actions = [
        canSwap ? btn('topics', 'Save topics') : '',
        state === 'waiting' ? btn('go', 'Go ahead now', { primary: true }) : '',
        pending && state !== 'waiting' ? btn('step', 'Write the next part now', { busy: 'Writing… (up to two minutes)' }) : '',
        state === 'ready' ? btn('publish', 'Publish onto the edition', { primary: true, confirm: edPublished ? 'Add these deep dives to the edition’s page on the site?' : 'Publish these deep dives? They appear once their edition is published.' }) : '',
        state === 'published' ? btn('withdraw', 'Take off the edition', { confirm: 'Take these deep dives off the edition’s page, back to waiting for approval?' }) : '',
        state === 'failed' ? btn('retry', 'Try again', { primary: true }) : '',
        !['published', 'discarded'].includes(state) ? btn('discard', 'Discard', { confirm: 'Discard these deep dives? New ones can be started for the edition.' }) : '',
    ].filter(Boolean).join(' ');
    const rewrite = ['ready', 'review', 'summary'].includes(state) && topics.length ? `<p class="muted" style="margin:12px 0 6px">Rewrite one topic (its deep dive and case against are written again, then the summary and the review):</p><div class="actions">${topics.map((t) => btn(`rewrite:${t.slug}`, `Rewrite ${esc(dives[t.slug]?.dive?.title ?? t.slug)}`, { confirm: 'Write this topic again? About 900 neurons.' })).join(' ')}</div>` : '';
    const control = card(`Deep dives${edOf ? ` for ${esc(edOf.week)}` : ''}`, `${progress}<form method="post" action="/admin/radar/monthly/save"><input type="hidden" name="id" value="${b.id}">${topicForm}<div class="actions" style="margin-top:12px">${actions}</div>${rewrite}</form>`);
    const review = rv ? card('Review', rv.pass ? '<p style="margin:0">The reviewer found nothing material to fix.</p>' : `<ol style="margin:0;padding-left:18px">${(rv.issues ?? []).map((x) => `<li><b>${esc(x.section)}</b>: ${esc(x.problem)}${x.fix ? ` <span class="muted">Fix: ${esc(x.fix)}</span>` : ''}</li>`).join('')}</ol>`) : '';
    const critics = topics.filter((t) => dives[t.slug]?.critic?.unsupported?.length).map((t) => `<li><b>${esc(t.slug)}</b> (${esc(dives[t.slug].critic.verdict)}): ${(dives[t.slug].critic.unsupported ?? []).map((u) => `${esc(u.claim)} <span class="muted">${esc(u.why)}</span>`).join('; ')}</li>`).join('');
    const claims = critics ? card('Claims the critic could not find in the evidence', `<ul style="margin:0;padding-left:18px">${critics}</ul>`) : '';
    const body = Object.keys(dives).length || b.summary_json ? card(esc(parse(b.summary_json, {}).title ?? 'Draft'), `<div class="mb">${await monthlyHtml(db, b, (slug) => `/admin/radar/trends?slug=${encodeURIComponent(slug)}`, { folded: true })}</div>`) : '';
    return page(v, { title: `Deep dives${edOf ? `, edition ${esc(edOf.week)}` : ` ${esc(b.month)}`}`, sub: `Part of the monthly edition: the 3 to 5 topics that moved most, in depth. Nothing is public until you publish them${edOf ? `; then they appear on <a href="${esc(weekUrl(edOf.week))}">the edition’s page</a>` : ''}.`, crumbs: edOf ? [['Editions', '/admin/radar/editions'], [esc(edOf.week), `/admin/radar/edition?id=${edOf.id}`]] : [['Deep dives', '/admin/radar/monthly']],
        body: `${notice(url.searchParams.get('msg'))}<div class="cols">${control}${review || claims ? `<div>${review}${claims}</div>` : list}</div>${body}${review || claims ? list : ''}`, badges, periodic: false, head: BUTTON_CONFIRM + MB_STYLE });
}
export async function monthlySave(req, env) {
    const db = await setup(env);
    const fd = await form(req);
    const doIt = String(fd.get('do') || '');
    if (doIt === 'start') {
        const latest = await diveEdition(db, true);
        const key = latest ? monthKey(new Date(String(latest.published_at).replace(' ', 'T') + 'Z')) : monthKey();
        await db.prepare(`DELETE FROM radar_monthly WHERE month = ? AND state = 'discarded'`).bind(key).run();
        const r = await runRadar(env, 'admin', { only: 'monthly' });
        const row = await db.prepare(`SELECT id FROM radar_monthly WHERE month = ?`).bind(key).first();
        return back(`/admin/radar/monthly${row ? `?id=${row.id}` : ''}`, r.skipped ? `Not started: ${r.skipped}.` : `${r.did.join('. ') || 'Started'}.${r.errors.length ? ` Problems: ${r.errors.join('; ')}` : ''}`);
    }
    const id = Number(fd.get('id'));
    const b = await db.prepare(`SELECT * FROM radar_monthly WHERE id = ?`).bind(id).first();
    const here = `/admin/radar/monthly?id=${id}`;
    if (!b)
        return back('/admin/radar/monthly', 'No such bulletin.');
    const set = (f) => db.prepare(`UPDATE radar_monthly SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...Object.values(f), id).run();
    const state = String(b.state);
    if (doIt === 'topics' || doIt === 'go') {
        if (!['topics', 'waiting'].includes(state))
            return back(here, 'The topics can no longer be changed: the deep dives are under way.');
        const picked = fd.getAll('topic').map(String);
        if (doIt === 'topics' || picked.length) {
            if (picked.length < 1 || picked.length > 5)
                return back(here, 'Tick between one and five topics (three to five is best).');
            const old = parse(b.topics_json, []);
            await set({ topics_json: JSON.stringify(picked.map((slug) => old.find((t) => t.slug === slug) ?? { slug, why: 'Picked by you' })), state: 'waiting' });
        }
        if (doIt === 'topics')
            return back(here, 'Topics saved. The bulletin goes ahead when the waiting time ends, or press Go ahead now.');
        await set({ state: 'write', wait_until: null });
        const r = await runRadar(env, 'admin', { only: 'monthly' });
        return back(here, r.skipped ? `Going ahead at the next run (${r.skipped}).` : `Going ahead. ${r.did.join('. ')}${r.errors.length ? ` Problems: ${r.errors.join('; ')}` : ''}`);
    }
    if (doIt === 'step') {
        const r = await runRadar(env, 'admin', { only: 'monthly' });
        return back(here, r.skipped ? `Not run: ${r.skipped}.` : `${r.did.join('. ') || 'Nothing was due'}.${r.errors.length ? ` Problems: ${r.errors.join('; ')}` : ''}`);
    }
    if (doIt.startsWith('rewrite:')) {
        const slug = doIt.slice(8);
        const dives = parse(b.dives_json, {});
        delete dives[slug];
        await set({ dives_json: JSON.stringify(dives), state: 'write', revisions: 0, redo_summary: 0, fails: 0, error: null });
        return back(here, 'This topic will be written again over the next runs, then the summary and the review. Press Write the next part now to start at once.');
    }
    if (doIt === 'publish' && state === 'ready') {
        await set({ state: 'published', published_at: new Date().toISOString().slice(0, 19).replace('T', ' ') });
        return back(here, 'Published.');
    }
    if (doIt === 'withdraw' && state === 'published') {
        await set({ state: 'ready', published_at: null });
        return back(here, 'Withdrawn: back to waiting for your approval.');
    }
    if (doIt === 'retry' && state === 'failed') {
        await set({ state: parse(b.topics_json, []).length ? 'write' : 'rank', fails: 0, error: null });
        return back(here, 'It will try again at the next run.');
    }
    if (doIt === 'discard' && state !== 'published') {
        await set({ state: 'discarded' });
        return back('/admin/radar/monthly', 'Deep dives discarded.');
    }
    return back(here, 'Nothing to do.');
}
