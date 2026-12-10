// /admin/activity: every job the site runs by itself, its state, its last and next run, and a Run now button for
// each one, or for all of them in turn. Runs are recorded in activity_runs (job, trigger, start, end, status, summary):
// by hand always, by the Cron only when the job did something or failed, so the table stays small. The radar's own runs
// are also in radar_runs (the audit trail at /admin/radar/runs); this page reads both.
//
// "Run all" runs the jobs one after another from the browser, one request each, so that no single request carries the
// whole cycle (Workers limits). Writing an edition out of turn is never part of "Run all".
import { card, esc, kpi, needsYou, notice, pill, redirect } from '../admin-kit/index.js';
import { lockHolder, runRadar } from '../admin-kit/radar-pipeline.js';
import { neuronsToday, num, radarSettings } from '../admin-kit/radar-db.js';
import { agentsData } from '../admin-kit/radar-agents.js';
import { nextRefresh, refreshCompanies, refreshSettings } from '../companies/refresh.js';
import { analysisSettings, analysisTick, ensureAnalysis, openRun } from '../companies/analysis.js';
import { agentQueue, agentSettings, runOne } from '../companies/results-agent.js';
import { marketsTick } from '../markets/fetch.js';
import { page } from './ui.js';

const DDL = `CREATE TABLE IF NOT EXISTS activity_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL, trigger TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT, status TEXT NOT NULL DEFAULT 'running', summary TEXT)`;
const ready = new WeakSet();
async function ensureActivity(db) {
  if (ready.has(db)) return;
  await db.prepare(DDL).run();
  await db.prepare(`CREATE INDEX IF NOT EXISTS activity_runs_job ON activity_runs (job, started_at)`).run();
  ready.add(db);
}

const radarSummary = (r) => (r.skipped ? { status: r.skipped === 'another run is in progress' ? 'busy' : 'skipped', summary: `Not run: ${r.skipped}` }
  : { status: r.errors.length ? (r.did.length ? 'partial' : 'error') : 'ok', summary: `${r.did.join('. ') || 'Nothing was due'}${r.errors.length ? `. Problems: ${r.errors.slice(0, 3).join('; ')}` : ''}${r.neurons ? ` (${Math.round(r.neurons)} neurons)` : ''}` });

/**
 * Every job, in the order of the menu. run(env) does one run and returns { status, summary }; inAll puts it in "Run all".
 * Statuses: ok, partial, error, skipped (nothing to do), busy (another run holds the lock).
 */
export const JOBS = [
  { id: 'radar', group: 'Radar', label: 'Radar run', what: 'Reads the feeds, then the scout, analyst and challenger work through what is new. Drafts the edition, its deep dives or the source check-up when one is due.', ai: true, inAll: true, radar: ['scout', 'analyse'],
    run: async (env) => radarSummary(await runRadar(env, 'admin')) },
  { id: 'collect', group: 'Radar', label: 'Collect the news', what: 'Reads every feed and stores the new headlines. No AI.', ai: false, radar: ['collect'],
    run: async (env) => radarSummary(await runRadar(env, 'admin', { only: 'collect' })) },
  { id: 'edition', group: 'Radar', label: 'Write the edition now', what: 'The strategist and reviewer draft this month\'s edition from the kept signals, out of turn. It waits for you in Editions.', ai: true, radar: ['edition'],
    confirm: 'Write the edition now, before its scheduled day? It uses a large part of today\'s AI allowance and then waits for your approval.',
    run: async (env) => radarSummary(await runRadar(env, 'admin', { only: 'edition', forceEdition: true })) },
  { id: 'monthly', group: 'Radar', label: 'Deep dives', what: 'After a published edition: picks the topics that moved most and writes a deep dive on each, with the case against.', ai: true, radar: ['monthly'],
    run: async (env) => radarSummary(await runRadar(env, 'admin', { only: 'monthly' })) },
  { id: 'sources', group: 'Radar', label: 'Source check-up', what: 'The librarian proposes sources that fill gaps and judges the ones whose feeds work. Dead feeds are removed in code.', ai: true, radar: ['sources'],
    run: async (env) => radarSummary(await runRadar(env, 'admin', { only: 'sources' })) },
  { id: 'refresh', group: 'Companies and news', label: 'Key moves refresh', what: 'Turns kept signals that name a listed customer or competitor into key moves.', ai: true, inAll: true,
    run: async (env) => { const r = await refreshCompanies(env, { force: true }); return { status: r.note && !r.added && !r.found ? 'skipped' : 'ok', summary: r.note && !r.added ? r.note : `${r.found} signals about listed companies, ${r.added} moves added` }; } },
  { id: 'analysis', group: 'Companies and news', label: 'Profiles and insights', what: 'Rewrites company profiles that are out of date, then the insights. A run goes on by itself at each Cron tick.', ai: true, inAll: true,
    run: async (env) => {
      await ensureAnalysis(env.DB);
      const s = await analysisSettings(env.DB);
      if (s.co_engine === 'claude') return { status: 'skipped', summary: 'Profiles are written by the scheduled Claude task, which is off: switch "Who writes" to the site model in Analysis proposals' };
      if (!s.run) await openRun(env.DB, { insights: true });
      const t = await analysisTick(env, { batch: 1 });
      return { status: t.note && !t.calls ? 'skipped' : 'ok', summary: t.note || `${t.calls} AI calls, ${t.proposed} proposals, ${t.applied} published; the run goes on by itself` };
    } },
  { id: 'results', group: 'Figures', label: 'Quarterly results', what: 'Brings the next due company\'s results block up to date from its figures page and its results release.', ai: true, inAll: true,
    run: async (env) => {
      const q = (await agentQueue(env.DB, await agentSettings(env.DB))).find((x) => x.due);
      if (!q) return { status: 'skipped', summary: 'No company is due' };
      const r = await runOne(env, q.slug);
      const words = { written: 'written and published', figures: 'written from the figures only', nothing: 'no newer quarter on its figures page', source: 'the figures page could not be read', error: 'not written' };
      return { status: r.outcome === 'error' || r.outcome === 'source' ? 'error' : 'ok', summary: `${q.slug}: ${words[r.outcome] ?? r.outcome}${r.note ? ` (${r.note})` : ''}` };
    } },
  { id: 'markets', group: 'Figures', label: 'Market data', what: 'Fetches the price and volume series (FRED, Eurostat, ECB). No AI. Once a month their moves also become one radar item.', ai: false, inAll: true,
    run: async (env) => { const r = await marketsTick(env, { force: true, max: 8 }); const errs = r.errors ?? []; const tried = Number(r.ran ?? 0); const ok = Math.max(0, tried - errs.length); return { status: errs.length ? (ok ? 'partial' : 'error') : tried ? 'ok' : 'skipped', summary: `${ok} of ${tried} series fetched${errs.length ? `; failed: ${errs.slice(0, 2).join('; ')}` : ''}${r.note ? ` (${r.note})` : ''}` }; } },
];
const BY_ID = Object.fromEntries(JOBS.map((j) => [j.id, j]));

/** Records a run of a job: a row at the start, its status and summary at the end. Never throws. */
export async function track(db, job, trigger, fn) {
  await ensureActivity(db);
  const row = await db.prepare(`INSERT INTO activity_runs (job, trigger) VALUES (?, ?) RETURNING id`).bind(job, trigger).first().catch(() => null);
  let out;
  try { out = await fn(); } catch (e) { out = { status: 'error', summary: String(e?.message ?? e) }; }
  if (row?.id) await db.prepare(`UPDATE activity_runs SET finished_at = datetime('now'), status = ?, summary = ? WHERE id = ?`).bind(out.status, String(out.summary ?? '').slice(0, 1500), row.id).run().catch(() => {});
  return out;
}

/** What the Cron did on one tick, as runs: only the jobs that did something or failed are recorded. */
export async function recordTick(db, done) {
  await ensureActivity(db).catch(() => {});
  for (const [job, status, summary] of done) {
    await db.prepare(`INSERT INTO activity_runs (job, trigger, finished_at, status, summary) VALUES (?, 'cron', datetime('now'), ?, ?)`).bind(job, status, String(summary).slice(0, 1500)).run().catch(() => {});
  }
  // Keep 60 days.
  await db.prepare(`DELETE FROM activity_runs WHERE started_at < datetime('now', '-60 days')`).run().catch(() => {});
}

/** POST /admin/activity/run: job=<id> or job=all (all runs the first; the page's script calls the rest one by one). */
export async function activityRun(req, env) {
  const fd = await req.formData().catch(() => new FormData());
  const id = String(fd.get('job') ?? '');
  const wantsJson = (req.headers.get('accept') ?? '').includes('application/json');
  const job = BY_ID[id];
  if (!job) return wantsJson ? Response.json({ ok: false, summary: 'Unknown job' }, { status: 400 }) : redirect('/admin/activity?msg=Unknown%20job&tone=warn');
  const out = await track(env.DB, job.id, 'admin', () => job.run(env));
  if (wantsJson) return Response.json({ ok: !['error', 'busy'].includes(out.status), job: job.id, ...out }, { headers: { 'cache-control': 'no-store' } });
  return redirect(`/admin/activity?msg=${encodeURIComponent(`${job.label}: ${out.summary}`.slice(0, 1200))}${['error', 'busy', 'partial'].includes(out.status) ? '&tone=warn' : ''}#job-${job.id}`);
}

const STATUS = { ok: ['Done', 'ok'], partial: ['Partly done', 'warn'], error: ['Failed', 'bad'], skipped: ['Nothing to do', ''], busy: ['Not run: busy', 'warn'], running: ['Running', 'info'], stalled: ['Did not finish', 'bad'] };
const statusPill = (s) => pill(...(STATUS[s] ?? [esc(s), '']));
const utc = (s) => (s ? `${esc(String(s).slice(0, 16).replace('T', ' '))} UTC` : '–');
const ago = (s) => {
  if (!s) return '';
  const m = Math.round((Date.now() - Date.parse(`${String(s).replace(' ', 'T').replace(/Z?$/, 'Z')}`)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const radarStatus = (r) => (!r.finished_at ? (Date.now() - Date.parse(`${String(r.started_at).replace(' ', 'T')}Z`) > 15 * 60e3 ? 'stalled' : 'running') : r.errors ? (r.did && r.did !== 'Nothing done' ? 'partial' : 'error') : 'ok');

export async function activityPage(env, url, v, badges) {
  const db = env.DB;
  await ensureActivity(db);
  const s = await radarSettings(db);
  const [acts, radarRuns, holder, today, d, rs, as, ag] = await Promise.all([
    db.prepare(`SELECT id, job, trigger, started_at, finished_at, status, summary FROM activity_runs WHERE started_at > datetime('now', '-30 days') ORDER BY id DESC LIMIT 300`).all().then((r) => r.results).catch(() => []),
    db.prepare(`SELECT id, trigger, started_at, finished_at, did, errors, neurons, plan FROM radar_runs WHERE started_at > datetime('now', '-30 days') ORDER BY id DESC LIMIT 400`).all().then((r) => r.results).catch(() => []),
    lockHolder(db).catch(() => ({ busy: null })),
    neuronsToday(db).catch(() => 0),
    agentsData(env).catch(() => null),
    refreshSettings(db).catch(() => null),
    analysisSettings(db).catch(() => null),
    agentSettings(db).catch(() => null),
  ]);
  const when = (id) => d?.agents.find((a) => a.id === id);
  const edJob = d?.jobs.find((j) => j.id === 'edition');
  const nr = rs ? nextRefresh(rs) : null;
  const scheduleOf = {
    radar: when('scout') ? (when('scout').off ? 'Switched off' : `Scouting ${when('scout').when}`) : '',
    collect: s.enabled === 'off' ? 'Switched off' : 'Every 30 minutes',
    edition: edJob?.when ?? '',
    monthly: when('editor')?.when ?? 'After each published edition',
    sources: when('librarian')?.when ?? '',
    refresh: nr ? (/^\d{4}-/.test(nr) ? `Next ${nr}` : 'Due now') : 'Switched off',
    analysis: as?.co_engine === 'claude' ? 'Claude task (off)' : 'With the monthly refresh; goes on each tick while a run is open',
    results: ag?.on ? `${ag.days.map((x) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x]).join(', ')}, ${ag.perDay} a day` : 'Switched off',
    markets: 'Each series once a day',
  };

  // The last run of each job: its own record, or for radar jobs a radar run whose plan held the step.
  const radarRows = radarRuns.map((r) => ({ job: null, plan: String(r.plan ?? ''), trigger: r.trigger === 'cron' ? 'cron' : 'admin', started_at: r.started_at, finished_at: r.finished_at, status: radarStatus(r), summary: `${r.did ?? ''}${r.errors ? `. Problems: ${String(r.errors).slice(0, 200)}` : ''}`, neurons: Number(r.neurons ?? 0), radarId: r.id }));
  const lastOf = (j) => {
    const own = acts.find((a) => a.job === j.id);
    const rr = j.radar ? radarRows.find((r) => j.radar.some((st) => r.plan.split(',').includes(st)) && (j.id !== 'radar' || r.neurons > 0 || r.status !== 'ok')) : null;
    const pick = [own, rr].filter(Boolean).sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)))[0];
    return pick ?? null;
  };
  const runningOf = (j) => (j.radar && holder.busy ? `Radar run #${holder.busy.id} is ${holder.busy.stage ? `at ${esc(holder.busy.stage)}` : 'going'}` : j.id === 'analysis' && as?.run ? `A run is open: ${as.run.queue?.length ?? 0} of ${as.run.total ?? 0} profiles left` : acts.find((a) => a.job === j.id && a.status === 'running' && Date.now() - Date.parse(`${String(a.started_at).replace(' ', 'T')}Z`) < 15 * 60e3) ? 'Running' : '');

  const groups = [...new Set(JOBS.map((j) => j.group))];
  const row = (j) => {
    const last = lastOf(j);
    const run = runningOf(j);
    return `<li class="ac-job" id="job-${j.id}" data-job="${j.id}">
<div class="ac-what"><b>${esc(j.label)}</b>${j.ai ? ' <span class="ac-ai" title="Uses the free AI allowance">AI</span>' : ''}<span>${esc(j.what)}</span></div>
<div class="ac-when"><span class="ac-k">Schedule</span>${esc(scheduleOf[j.id] || '–')}</div>
<div class="ac-last"><span class="ac-k">Last run</span>${run ? `${pill('Running', 'info')} <span>${run}</span>` : last ? `${statusPill(last.status)} <span title="${esc(utc(last.started_at))}">${esc(ago(last.started_at))}${last.trigger === 'admin' ? ', by hand' : ''}</span><span class="ac-sum">${esc(String(last.summary ?? '').slice(0, 220))}</span>` : '<span class="muted">No run recorded yet</span>'}<span class="ac-out" aria-live="polite"></span></div>
<form method="post" action="/admin/activity/run" class="ac-go"><input type="hidden" name="job" value="${j.id}"><button type="submit" class="sm${j.inAll ? '' : ''}"${j.confirm ? ` data-confirm="${esc(j.confirm)}"` : ''}${run && j.radar ? ' disabled title="Wait for the radar run to end"' : ''}>Run now</button></form>
</li>`;
  };
  const list = groups.map((g) => `<section class="ac-g"><h3>${esc(g)}</h3><ul class="ac-jobs">${JOBS.filter((j) => j.group === g).map(row).join('')}</ul></section>`).join('');
  const inAll = JOBS.filter((j) => j.inAll);
  const allBtn = `<form method="post" action="/admin/activity/run" class="inline" id="ac-all"><input type="hidden" name="job" value="${inAll[0].id}"><button type="submit" class="sm primary" data-confirm="Run ${inAll.map((j) => j.label.toLowerCase()).join(', ')} now, one after another? It takes a few minutes and uses part of today's AI allowance.">Run all</button></form>`;

  // Recent runs: this page's records and the radar runs that did AI work or failed.
  const recent = [...acts.map((a) => ({ ...a, label: BY_ID[a.job]?.label ?? a.job })), ...radarRows.filter((r) => r.neurons > 0 || ['error', 'partial', 'stalled', 'running'].includes(r.status)).map((r) => ({ ...r, label: `Radar run #${r.radarId}`, href: `/admin/radar/runs` }))]
    .sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)));
  // A run by hand of a radar job is in both tables: keep the activity row.
  const seen = new Set();
  const dedup = recent.filter((r) => { const k = `${String(r.started_at).slice(0, 16)}|${r.trigger}`; if (r.radarId && seen.has(k)) return false; seen.add(k); return true; }).slice(0, 40);
  const filter = url.searchParams.get('f') === 'failed' ? 'failed' : 'all';
  const shown = filter === 'failed' ? dedup.filter((r) => ['error', 'partial', 'stalled', 'busy'].includes(r.status)) : dedup;
  const recentRows = shown.map((r) => `<tr><td class="nowrap">${esc(utc(r.started_at))}<div class="muted">${r.trigger === 'cron' ? 'on schedule' : 'by hand'}</div></td><td><b>${esc(r.label)}</b></td><td>${statusPill(r.status)}</td><td class="ac-sum2">${esc(String(r.summary ?? '').slice(0, 300))}</td></tr>`).join('');
  const tabs = `<div class="seg" role="group" aria-label="Filter"><a href="/admin/activity"${filter === 'all' ? ' class="on"' : ''}>All</a><a href="/admin/activity?f=failed"${filter === 'failed' ? ' class="on"' : ''}>Problems</a></div>`;
  const recentCard = card('Recent runs', `<div class="scroll"><table class="tbl"><thead><tr><th>When</th><th>Job</th><th>Result</th><th>What happened</th></tr></thead><tbody>${recentRows || `<tr><td colspan="4" class="empty">${filter === 'failed' ? 'No problem in the last 30 days.' : 'No run recorded yet.'}</td></tr>`}</tbody></table></div>`, { flush: true, actions: tabs, sub: 'Runs by hand, and scheduled runs that did something or failed, last 30 days. Every model call is in <a href="/admin/radar/runs">Radar runs</a>.' });

  const day = Date.now() - 864e5;
  const failed24 = dedup.filter((r) => ['error', 'stalled'].includes(r.status) && Date.parse(`${String(r.started_at).replace(' ', 'T')}Z`) > day);
  const running = JOBS.filter((j) => runningOf(j)).length;
  const cap = num(s, 'daily_neurons');
  const nextEd = edJob?.when?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  const kpis = `<div class="ac-kpis">${kpi('Running now', running ? String(running) : '0', running ? 'see below' : 'nothing running')}${kpi('Failed, last 24 hours', String(failed24.length), failed24.length ? [...new Set(failed24.map((r) => r.label))].slice(0, 2).join(', ') : 'no failures', failed24.length ? 'warn' : '')}${kpi('AI used today', `${Math.round(today).toLocaleString('en-GB')}`, `of ${Number(cap).toLocaleString('en-GB')} neurons`)}${kpi('Next edition', nextEd ?? '–', nextEd ? 'drafted by the agents, then you publish' : 'schedule off')}</div>`;

  const head = `<style>
.ac-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0 0 16px}
.ac-g{margin:0 0 14px}.ac-g h3{margin:0 0 6px;font-size:13px;color:var(--muted)}
.ac-jobs{list-style:none;margin:0;padding:0;border-radius:10px;box-shadow:0 0 0 1px var(--line);overflow:hidden}
.ac-job{display:grid;grid-template-columns:minmax(0,2.2fr) minmax(0,1.2fr) minmax(0,2.2fr) auto;gap:16px;align-items:start;padding:12px 16px;background:var(--card)}
.ac-job+.ac-job{border-top:1px solid var(--line)}
.ac-job.is-on{background:color-mix(in srgb,var(--blue-50) 70%,var(--card))}
.ac-what b{font-size:13.5px}.ac-what>span:last-child{display:block;font-size:12.5px;color:var(--muted);margin-top:2px}
.ac-ai{display:inline-block;font-size:10.5px;font-weight:700;padding:0 5px;border-radius:4px;background:color-mix(in srgb,var(--violet-50) 80%,var(--card));color:var(--violet);box-shadow:0 0 0 1px color-mix(in srgb,var(--violet) 30%,transparent);vertical-align:1px}
.ac-k{display:block;font-size:11.5px;color:var(--muted);font-weight:600}
.ac-when{font-size:13px}.ac-last{font-size:13px}
.ac-sum{display:block;font-size:12px;color:var(--muted);margin-top:2px;overflow-wrap:anywhere}
.ac-out{display:block;font-size:12.5px;margin-top:4px}
.ac-out:empty{display:none}
.ac-go{margin:0;align-self:center}
.ac-sum2{font-size:12.5px;color:var(--ink-2);overflow-wrap:anywhere;max-width:520px}
.ac-spin{display:inline-block;width:12px;height:12px;border:2px solid var(--line-2);border-top-color:var(--blue);border-radius:50%;animation:ac-sp .8s linear infinite;vertical-align:-2px;margin-right:6px}
@keyframes ac-sp{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.ac-spin{animation:none}}
@media (max-width:1000px){.ac-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.ac-job{grid-template-columns:1fr;gap:8px}.ac-go{align-self:start}}
</style>`;
  // Run now and Run all without leaving the page: one request per job, the result written on the job's row.
  const script = `<script>(function(){
var ALL=${JSON.stringify(inAll.map((j) => j.id))};
function out(id){return document.querySelector('#job-'+id+' .ac-out')}
function go(id){var li=document.getElementById('job-'+id),o=out(id),b=li&&li.querySelector('button');if(!li)return Promise.resolve();li.classList.add('is-on');if(b)b.disabled=true;o.innerHTML='<span class="ac-spin" aria-hidden="true"></span>Running…';
var fd=new FormData();fd.append('job',id);
return fetch('/admin/activity/run',{method:'POST',body:fd,credentials:'same-origin',headers:{accept:'application/json'}}).then(function(r){return r.json()}).then(function(d){li.classList.remove('is-on');if(b)b.disabled=false;o.textContent=(d.ok?'✓ ':'⚠ ')+(d.summary||'');o.style.color=d.ok?'var(--green)':'var(--amber)'}).catch(function(e){li.classList.remove('is-on');if(b)b.disabled=false;o.textContent='⚠ '+e;o.style.color='var(--red)'});}
document.addEventListener('submit',function(e){var f=e.target;if(f.id==='ac-all'){e.preventDefault();var b=f.querySelector('button');if(b.dataset.confirm&&!confirm(b.dataset.confirm))return;b.disabled=true;var i=0;(function next(){if(i>=ALL.length){b.disabled=false;b.textContent='Run all again';return}b.textContent='Running '+(i+1)+' of '+ALL.length+'…';go(ALL[i++]).then(next)})();return}
if(f.classList.contains('ac-go')){e.preventDefault();var bt=f.querySelector('button');if(bt.dataset.confirm&&!confirm(bt.dataset.confirm))return;go(f.querySelector('[name=job]').value)}});
})();</script>`;
  const needs = needsYou([{ count: failed24.length, tone: 'bad', text: `${failed24.length === 1 ? 'Run' : 'Runs'} failed in the last 24 hours`, href: '/admin/activity?f=failed', action: 'See' }]);
  const body = `${notice(url.searchParams.get('msg'), url.searchParams.get('tone') === 'warn' ? 'warn' : 'ok')}${kpis}${failed24.length ? needs : ''}${card('Jobs', list, { actions: allBtn, sub: `What the site runs by itself and when. Run now starts one at once; Run all runs ${inAll.map((j) => j.label.toLowerCase()).join(', ')} in turn. AI jobs stay inside today's allowance.` })}${recentCard}${script}`;
  return page(v, { title: 'Activity', sub: 'Every job and agent the site runs, its state, its last run, and Run now.', body, head, badges, periodic: false });
}
