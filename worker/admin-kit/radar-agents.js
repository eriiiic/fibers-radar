// Shared radar admin: the site's AI agents page (/admin/radar/agents) and its JSON for the dashboard. Source:
// eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
//
//   GET  /admin/radar/agents          every AI agent of the site: the workflow drawing, the week, each agent's model
//                                     (picked from a list: free Workers AI, Claude plan, paid API shown but disabled),
//                                     its prompt and its last 7 days, the scheduled jobs and the model catalogue
//   POST /admin/radar/agents/models   saves one agent's models (role, m1, m2, m3), same setting as the prompts page
//   GET  /admin/radar/agents.json     the same facts for the dashboard's /agents page (AGENTS_FORMAT in agents.js)
//
// The site adds its own agents and jobs through useRadarAdmin({ agents: { runner, runnerText, cron, work, extra } }):
//   runner      'workers-ai' (the Worker calls Workers AI) or 'claude-code' (a GitHub Action runs the agents on the
//               owner's Claude plan); it decides which models can be picked
//   cron        the Worker's Cron expression, shown in the jobs
//   work        { days, when } when the scout and analyst do not follow the radar's own work days (the Claude Code action)
//   extra(env, { s, calls })  async: { agents, jobs, lanes, week } added to the radar's own. An agent with
//               promptRoles (ids given to registerPrompts in radar-prompts.js) gets the same agent page as the radar's:
//               versions, Compare, drafts, test on a sample, change log
import { AGENTS_FORMAT, AGENTS_HEAD, DAYS, MODEL_CATALOG, readAgents, TIERS, agentKey, agentMap, agentsLede, catalogueTable, costText, jobsTable, modelPicker, neuronUsdOf, selectable, tierOf, tierTag, weekGrid } from './agents.js';
import { MODELS, ROLE_INFO, ROLES, SITE } from '../radar/profile.js';
import { ensureRadar, neuronsToday, nextEditionAt, num, on, prompts, radarSettings, setRadarSetting } from './radar-db.js';
import { card, esc, kpi, n, notice, pill, redirect } from './ui.js';
import { sparkline } from './charts.js';
import { agentUsage30, checkOf, draftCounts, extPrompt, isRole, lineDiff, promptChanges, promptVersions, recentCalls as lastCalls, sampleInput, TEST_COST, TEST_SIZE, TESTED, versionStats } from './radar-prompts.js';
import { FEEDBACK_ROLES } from './radar-editorial.js';

let cfg = { runner: 'workers-ai', runnerText: '', cron: '*/30 * * * *', work: null, extra: null };
let page = () => { throw new Error('useRadarAdmin({ page }) was not called'); };
/** Called by useRadarAdmin: the page shell and the site's own agents. */
export function configureAgents(o) {
  if (o.page) page = o.page;
  if (o.agents) cfg = { ...cfg, ...o.agents };
}

const ORD = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', last: 'last' };
const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const daysOf = (v) => String(v ?? '').split(/[\s,]+/).filter((x) => x !== '').map(Number).filter((d) => d >= 0 && d <= 6);
const dayList = (ds) => (ds.length === 7 ? 'every day' : ds.length ? [...ds].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAYS[d]).join(', ') : 'no day');
const hh = (h) => `${String(h).padStart(2, '0')}:00 UTC`;
const fmt = (x) => Math.round(n(x)).toLocaleString('en-GB');
const clip = (s, max) => { const t = String(s ?? ''); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

const SCOUTING = ['scout', 'analyst', 'challenger'];
const EDITION = ['desk', 'deepdive', 'strategist', 'reviewer'];
const MONTHLY = ['editor', 'monthly', 'critic'];

/** When the radar's agents work, from the settings: words, weekdays (UTC) and what each grid cell says. */
function radarWhen(s) {
  const workDays = cfg.work?.days ?? daysOf(s.work_days ?? '1,2,3,4,5,6,0');
  const every = Math.max(0.5, num(s, 'work_every_hours'));
  const editionDay = num(s, 'edition_day');
  const weekly = s.edition_cadence === 'weekly';
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const edWhen = weekly ? `Every ${LONG[editionDay]}, ${hh(num(s, 'edition_hour'))}` : `${cap(ORD[String(s.edition_week ?? '1')] ?? 'first')} ${LONG[editionDay]} of the month, ${hh(num(s, 'edition_hour'))}`;
  const refreshOn = on(s, 'sources_refresh');
  const refreshDay = Number(s.sources_refresh_day ?? 1);
  const libWhen = refreshOn ? `${cap(ORD[String(s.sources_refresh_week ?? '1')] ?? 'first')} ${LONG[refreshDay]} of the month` : 'Switched off';
  const scheduled = on(s, 'enabled');
  return {
    scheduled, workDays, editionDay, refreshOn, refreshDay, weekly,
    work: cfg.work?.when ?? `${dayList(workDays.filter((d) => !weekly || d !== editionDay))}, every ${every} h${!weekly && workDays.includes(editionDay) ? ', not on the edition day' : ''}`,
    workCell: cfg.work?.cell ?? `${Math.max(1, Math.floor(24 / every))}×`,
    edition: edWhen,
    editionCell: weekly ? 'Edition' : `${(String(s.edition_week ?? '1') === 'last' ? 'Last' : `${s.edition_week ?? '1'}${['', 'st', 'nd', 'rd'][Number(s.edition_week ?? 1)] ?? 'th'}`)}`,
    librarian: libWhen,
    monthly: on(s, 'monthly') ? 'After each published edition' : 'Switched off',
  };
}

/** Calls in the last 7 days by role: { n, ok, neurons, last }. */
async function recentCalls(db) {
  const rows = (await db.prepare(`SELECT role, COUNT(*) AS n, SUM(ok) AS ok, SUM(neurons) AS neurons, MAX(at) AS last FROM radar_calls WHERE at > datetime('now', '-7 days') GROUP BY role`).all().catch(() => ({ results: [] }))).results;
  return Object.fromEntries(rows.map((r) => [String(r.role), { n: n(r.n), ok: n(r.ok), neurons: Math.round(n(r.neurons)), last: r.last ? String(r.last) : null }]));
}

/** Everything the page and the JSON show. full = whole prompt texts (the page); the JSON carries a short preview. */
export async function agentsData(env, o = {}) {
  const db = env.DB;
  await ensureRadar(db);
  const s = await radarSettings(db);
  const p = await prompts(db, s);
  const calls = await recentCalls(db);
  const [d30, drafts] = await Promise.all([agentUsage30(db).catch(() => ({})), draftCounts(db).catch(() => ({}))]);
  const w = radarWhen(s);
  const runner = cfg.runner;
  const has = (r) => ROLES.includes(r);
  const whenOf = (r) => (SCOUTING.includes(r) ? w.work : EDITION.includes(r) ? w.edition : r === 'librarian' ? w.librarian : MONTHLY.includes(r) ? w.monthly : '');
  const offOf = (r) => !w.scheduled || (r === 'librarian' && !w.refreshOn) || (MONTHLY.includes(r) && !on(s, 'monthly'));
  const radarAgents = ROLES.map((r) => {
    const models = p.models[r] ?? [];
    return {
      id: r, label: ROLE_INFO[r]?.label ?? r, job: ROLE_INFO[r]?.job ?? '', group: SITE.admin?.name ?? 'Radar', models, defaults: MODELS[r] ?? [], tier: tierOf(models, runner),
      when: whenOf(r), off: offOf(r), editable: true, checks: { challenger: 'analyst', reviewer: 'strategist', critic: 'monthly' }[r] ?? null,
      prompt: { href: `/admin/radar/agents?agent=${r}`, version: n(p.version[r]), custom: !!s[`prompt:${r}`], drafts: drafts[r] ?? 0, text: o.full ? String(p.text[r] ?? '') : clip(p.text[r], 600) },
      calls: { ...(calls[r] ?? { n: 0, ok: 0, neurons: 0, last: null }), d30: d30[r] ?? null },
    };
  });
  const lanes = [
    { title: 'Collect and sort', sub: 'Every new headline is read, most are thrown out, the rest analysed and challenged.', steps: [
      { label: 'Feeds collected', what: 'every 30 minutes, no AI', href: '/admin/radar/sources' }, { agent: 'scout' }, { pair: ['analyst', 'challenger'] }, { label: 'Kept signals', what: 'wait for the next edition', href: '/admin/radar/signals' }] },
    { title: 'Write the edition', sub: 'The strategist drafts, the reviewer checks against the evidence until it passes.', steps: [
      { label: 'Kept signals', what: 'since the last edition', href: '/admin/radar/signals' }, { pair: ['strategist', 'reviewer'] }, { label: 'You publish', what: on(s, 'auto_publish') ? 'or it goes out once the reviewer passes it' : 'one button, after reading it', kind: 'you', href: '/admin/radar/editions' }, { label: 'Edition online', what: on(s, 'public') ? 'public radar page' : 'admin only for now', kind: 'out' }] },
    has('desk') && { title: 'The big story', sub: 'Once an edition: is one story wide enough to deserve a deep analysis?', steps: [
      { label: 'Widest stories', what: 'by number of sources, in code' }, { agent: 'desk' }, { agent: 'deepdive' }, { label: 'Added to the edition', kind: 'out' }] },
    has('editor') && { title: 'Deep dives', sub: 'After an edition is published: the month\'s topics, a deep dive each, and the case against.', steps: [
      { label: 'Published edition', kind: 'none' }, { agent: 'editor' }, { pair: ['monthly', 'critic'] }, { label: on(s, 'auto_publish') ? 'Shown on the edition' : 'You publish', kind: on(s, 'auto_publish') ? 'out' : 'you', href: '/admin/radar/monthly' }] },
    has('librarian') && { title: 'Keep the sources fresh', sub: 'Once a month: fill gaps in the list and judge the feeds. Dead feeds are removed in code.', steps: [
      { label: 'Source list', what: 'weights, health', href: '/admin/radar/sources' }, { agent: 'librarian' }, { label: 'Sources updated', kind: 'out', href: '/admin/radar/sources' }] },
  ].filter(Boolean);
  const cells = (days, word) => DAYS.map((_, d) => (days.includes(d) ? word : ''));
  const week = [
    { label: 'Collect feeds', tier: 'none', cells: cells([0, 1, 2, 3, 4, 5, 6], '48×'), off: !w.scheduled },
    { label: 'Scout, analyst, challenger', tier: tierOf(p.models.scout, runner), cells: cells(w.workDays, w.workCell), off: !w.scheduled },
    { label: 'Edition team', tier: tierOf(p.models.strategist, runner), cells: cells([w.editionDay], w.editionCell), off: !w.scheduled },
    has('librarian') && { label: 'Librarian', tier: tierOf(p.models.librarian, runner), cells: cells(w.refreshOn ? [w.refreshDay] : [], 'Month'), off: !w.scheduled || !w.refreshOn },
  ].filter(Boolean);
  const next = nextEditionAt(s, new Date(), new Set((await db.prepare(`SELECT week FROM radar_editions`).all().catch(() => ({ results: [] }))).results.map((r) => String(r.week))));
  const jobs = [
    { id: 'cron', label: 'Radar Cron', what: cfg.runner === 'claude-code' ? 'Collects feeds only; the agents run in the GitHub Action' : 'Collects feeds; does the AI work when it is due', runner: 'cloudflare-cron', cron: cfg.cron, when: 'Every 30 minutes', ai: cfg.runner === 'claude-code' ? 'none' : tierOf(p.models.scout, runner), off: !w.scheduled },
    { id: 'edition', label: 'Next edition', what: 'desk, deep analyst, strategist and reviewer', runner: cfg.runner === 'claude-code' ? 'github-actions' : 'cloudflare-cron', when: next ? `${next.toISOString().slice(0, 10)} (${w.edition})` : w.edition, ai: tierOf(p.models.strategist, runner), off: !w.scheduled },
  ];
  const extra = cfg.extra ? await cfg.extra(env, { s, calls, runner }) : {};
  const today = await neuronsToday(db).catch(() => 0);
  const weekNeurons = Object.values(calls).reduce((a, c) => a + c.neurons, 0);
  return {
    v: AGENTS_FORMAT, site: SITE.host ?? '', name: SITE.admin?.name ?? 'Radar', runner, runnerText: cfg.runnerText,
    budget: { cap: num(s, 'daily_neurons'), today: Math.round(today), week: weekNeurons },
    agents: [...radarAgents, ...(extra.agents ?? [])], jobs: [...jobs, ...(extra.jobs ?? [])], lanes: [...lanes, ...(extra.lanes ?? [])], week: [...week, ...(extra.week ?? [])],
  };
}

/**
 * The growth task (dashboard growth engine, Phase 4) for a site whose repo has the growth-task workflow: one agent, one
 * lane and one job. Claude Code in a GitHub Action on the owner's Claude plan; the dashboard dispatches approved tasks weekly.
 */
export function growthAgents() {
  return {
    agents: [{ id: 'growth-task', label: 'Growth task writer', group: 'Growth', job: 'Makes one approved SEO or AI-search change in the site\'s repo (titles, descriptions, page text), runs the repo\'s checks and opens a pull request. It never merges.',
      models: [], modelLabel: 'Claude Code, default model', tier: 'plan', when: 'Weekly, Sunday 19:00 UTC, approved tasks only', editable: false,
      prompt: { href: '/admin/radar/agents#agent-growth-task', version: 0, custom: false, text: 'The growth-task skill (.claude/skills/growth-task/SKILL.md, copied from the shared admin kit): read .growth/brief.json, change only the paths the repo allows (.github/growth-task.json), never pricing, legal, checkout or admin, then stop. At most 25 turns; tools: read, edit, write, search, npm run, npm test, node, git diff and git status.' } }],
    lanes: [{ title: 'Growth tasks', sub: 'Search and AI-search fixes, chosen by rules on the dashboard and approved by you.', steps: [
      { label: 'Weekly recommendations', what: 'dashboard, plain code' }, { label: 'You approve', kind: 'you', what: 'on the dashboard\'s Growth tasks' }, { agent: 'growth-task' }, { label: 'Pull request', what: 'checks run; you merge', kind: 'you' }, { label: 'Live check', what: 'dashboard follows it up', kind: 'out' }] }],
    jobs: [{ id: 'growth-task', label: 'Growth task', what: 'Claude Code opens a PR for each approved task (GitHub Actions minutes: 2,000 free a month)', runner: 'github-actions', when: 'Dispatched weekly by the dashboard, Sunday 19:00 UTC', ai: 'plan' }],
  };
}

/** GET /admin/radar/agents.json, read by the dashboard. */
export async function agentsJson(env) {
  return new Response(JSON.stringify(await agentsData(env)), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

const AGENT_HEAD = `<style>
.ag-list{display:grid}
.ag-agent{display:grid;grid-template-columns:minmax(220px,1fr) minmax(0,2.2fr);gap:10px 28px;padding:18px 20px;border-top:1px solid var(--line);scroll-margin-top:90px}
.ag-agent:first-child{border-top:0}
.ag-agent:target{background:var(--blue-50)}
.ag-agent h3{margin:0;font:500 17px/1.25 var(--serif);color:var(--ink)}
.ag-agent .job{font-size:12.5px;color:var(--muted);margin:4px 0 8px}
.ag-facts{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--ink-2)}
.ag-facts span{white-space:nowrap}
.ag-cost{font-size:12px;color:var(--muted);margin:6px 0 0}
.ag-month{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:12.5px;color:var(--muted)} .ag-spark{display:inline-block;width:110px;line-height:0} .ag-spark svg{width:110px;height:26px}
.ag-sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:0 0 18px}
@media (max-width:900px){.ag-agent{grid-template-columns:1fr}}
</style>`;

/** One agent: what it does, its model choice and cost, its prompt, its last 7 days. */
function agentBlock(a, runner, msg) {
  const c = a.calls ?? { n: 0, ok: 0, neurons: 0 };
  const changed = a.defaults.length && a.models.join(',') !== a.defaults.join(',');
  const alt = a.tier === 'free' ? MODEL_CATALOG.find((m) => m.id === `api:claude-opus-5-5`) : null;
  const cost = `${a.models[0] ? `One call: ${esc(costText(a.models[0], a.id, runner))}.` : ''}${alt ? ` On the paid API it would be ${esc(costText(alt.id, a.id, runner))}.` : ''}`;
  const dr = n(a.prompt?.drafts);
  const prompt = a.prompt ? `<details class="ag-prompt"><summary>Prompt v${n(a.prompt.version)}${a.prompt.custom ? ' (yours)' : ' (built-in)'}${dr ? ` · ${dr} draft${dr === 1 ? '' : 's'} waiting` : ''}</summary><pre>${esc(a.prompt.text)}</pre><p class="muted" style="margin:8px 0 0"><a href="${esc(a.prompt.href)}">Versions, drafts and the performance test</a></p></details>` : '';
  const m = c.d30;
  const month = m && m.calls ? `<div class="ag-month"><span class="ag-spark" title="Neurons a day, last 30 days">${sparkline(m.series)}</span><span>30 days: ${fmt(m.calls)} call${m.calls === 1 ? '' : 's'}, ${fmt(m.neurons)} neurons${m.failed ? `, ${fmt(m.failed)} failed` : ''}${m.ms ? `, ${(m.ms / 1000).toFixed(1)} s a call` : ''}</span></div>` : '';
  const pick = a.editable ? modelPicker(a, runner, '/admin/radar/agents/models') : `<p class="muted" style="margin:0">${a.modelLabel ? esc(a.modelLabel) : a.models.length ? esc(a.models.map((m) => MODEL_CATALOG.find((x) => x.id === m)?.name ?? m).join(', ')) : 'No model'}${a.href ? ` · <a href="${esc(a.href)}">Settings</a>` : ''}</p>`;
  return `<article class="ag-agent" id="agent-${esc(a.id)}"><div><h3>${esc(a.label)}</h3><p class="job">${esc(a.job)}</p>
<div class="ag-facts">${tierTag(a.tier)}${a.off ? pill('Off', 'mid') : ''}${changed ? pill('Your choice', 'info') : ''}<span>${esc(a.when || 'On demand')}</span></div>
<div class="ag-facts" style="margin-top:6px"><span>7 days: ${fmt(c.n)} call${c.n === 1 ? '' : 's'}${c.n ? `, ${Math.round((c.ok / c.n) * 100)}% ok` : ''}</span>${c.neurons ? `<span>${fmt(c.neurons)} neurons</span>` : ''}${dr ? `<a href="${esc(a.prompt.href)}">${pill(`${dr} prompt draft${dr === 1 ? '' : 's'}`, 'info')}</a>` : ''}</div>${month}</div>
<div>${msg === a.id ? notice('Saved. The next call uses it.') : ''}${pick}<p class="ag-cost">${cost}</p>${prompt}</div></article>`;
}

/** GET /admin/radar/agents: the overview, or one agent (?agent=role). */
export async function agentsPage(env, url, v, badges) {
  const one = url.searchParams.get('agent');
  if (one) return agentDetailPage(env, url, v, badges, one);
  const db = env.DB;
  const d = readAgents(await agentsData(env, { full: false }));
  const [u30, drafts, runs, runCalls] = await Promise.all([
    agentUsage30(db).catch(() => ({})), draftCounts(db).catch(() => ({})),
    db.prepare(`SELECT r.id, r.started_at, r.trigger, r.did, r.errors, (SELECT COUNT(*) FROM radar_calls c WHERE c.run_id = r.id) AS calls,
      (SELECT COALESCE(SUM(neurons), 0) FROM radar_calls c WHERE c.run_id = r.id) AS neurons, (SELECT SUM(1 - ok) FROM radar_calls c WHERE c.run_id = r.id) AS failed,
      (SELECT GROUP_CONCAT(DISTINCT role) FROM radar_calls c WHERE c.run_id = r.id) AS who FROM radar_runs r ORDER BY r.id DESC LIMIT 60`).all().then((x) => x.results).catch(() => []),
    db.prepare(`SELECT COALESCE(CAST(run_id AS TEXT), substr(at, 1, 13)) AS k, MIN(at) AS at, role, MIN(ok) AS ok FROM radar_calls WHERE at > datetime('now', '-7 days') AND role NOT LIKE 'test:%' GROUP BY 1, role`).all().then((x) => x.results).catch(() => []),
  ]);
  const ai = d.agents.filter((a) => a.tier !== 'none');
  const tot = Object.values(u30).reduce((t, u) => ({ n: t.n + u.neurons, calls: t.calls + u.calls, failed: t.failed + u.failed }), { n: 0, calls: 0, failed: 0 });
  const waiting = Object.values(drafts).reduce((a, b) => a + b, 0);
  const edited = d.agents.filter((a) => (ROLES.includes(a.id) || a.promptRoles) && a.prompt?.custom).length;
  const band = `<div class="ff-kpis">${kpi('Agents', ai.length, `${edited} with an edited prompt`)}${kpi('Neurons today', fmt(d.budget.today), d.budget.cap ? `of ${fmt(d.budget.cap)} cap` : 'no cap set', d.budget.cap && d.budget.today >= d.budget.cap ? 'warn' : '')}${kpi('Neurons, 30 days', fmt(tot.n), `≈$${neuronUsdOf(tot.n).toFixed(2)} at the paid rate`)}${kpi('Calls, 30 days', fmt(tot.calls), tot.failed ? `<span style="color:var(--red)">${fmt(tot.failed)} failed</span>` : 'none failed')}${kpi('Drafts waiting', waiting, waiting ? 'test, then put in use' : 'nothing pending', waiting ? 'warn' : '')}</div>`;
  const byId = new Map(d.agents.map((a) => [a.id, a]));
  const draftsOf = (a) => (a.promptRoles ?? [a.id]).reduce((t, r) => t + (drafts[r] ?? 0), 0);
  const versioned = (a) => ROLES.includes(a.id) || (a.promptRoles ?? []).some((r) => extPrompt(r));
  const chip = (id) => {
    const a = byId.get(id);
    if (!a) return `<span class="ff-chip t-code">${esc(id)}</span>`;
    const dr = draftsOf(a);
    const ver = versioned(a) && a.prompt ? (a.prompt.version ? `v${n(a.prompt.version)}` : 'built-in') : '';
    return `<a class="ff-chip ${dr ? 't-warn' : a.off ? 't-off' : 't-ai'}" href="/admin/radar/agents?agent=${encodeURIComponent(id)}">${BOT}${esc(a.label)}${ver ? `<small>${ver}</small>` : ''}</a>`;
  };
  const step = (x) => (x.agent ? chip(x.agent) : x.pair ? `<span class="ff-pair">${x.pair.map(chip).join('<i>⇄</i>')}</span>`
    : `<${x.href ? `a href="${esc(x.href)}"` : 'span'} class="ff-chip ${x.kind === 'you' ? 't-you' : x.kind === 'out' ? 't-out' : 't-code'}" title="${esc(x.what ?? '')}">${esc(x.label)}</${x.href ? 'a' : 'span'}>`);
  const now = Date.now();
  const strip = (roles) => {
    const ks = new Map();
    for (const c of runCalls) {
      if (!roles.includes(String(c.role))) continue;
      const cur = ks.get(c.k);
      if (!cur) ks.set(c.k, { at: String(c.at), ok: Number(c.ok) === 1 });
      else if (Number(c.ok) !== 1) cur.ok = false;
    }
    const ticks = [...ks.values()].map((r) => {
      const x = 1 - (now - Date.parse(`${r.at.replace(' ', 'T')}Z`)) / (7 * 86_400_000);
      return x < 0 || x > 1 ? '' : `<i class="${r.ok ? 'ok' : 'bad'}" style="left:calc(${(x * 100).toFixed(2)}% - 1.5px)" title="${esc(r.at)} UTC"></i>`;
    }).join('');
    return `<div class="ff-strip" role="img" aria-label="${ks.size} runs in the last 7 days">${[1, 2, 3, 4, 5, 6].map((i) => `<b style="left:${((i / 7) * 100).toFixed(2)}%"></b>`).join('')}${ticks}<span class="l">7 d ago</span><span class="r">now</span></div>`;
  };
  const laneRoles = (l) => l.steps.flatMap((x) => (x.agent ? [x.agent] : x.pair ?? []));
  const lanes = d.lanes.map((l) => {
    const roles = laneRoles(l);
    const first = byId.get(roles[0]);
    const neur = roles.reduce((t, r) => t + (u30[r]?.neurons ?? 0), 0);
    return `<div class="ff-lane"><div><p class="t">${esc(l.title)}</p><p class="c">${esc(first?.when || l.sub || '')}</p>${neur ? `<p class="m">${fmt(neur)} neurons in 30 d</p>` : ''}</div>
<ol>${l.steps.map((x, i) => `${i ? '<li aria-hidden="true" class="arr">›</li>' : ''}<li>${step(x)}</li>`).join('')}</ol><div>${roles.length ? strip(roles) : '<p class="c">Runs when you use it</p>'}</div></div>`;
  }).join('');
  const legend = `<div class="ff-legend"><span class="t-ai"><i></i>AI agent</span><span class="t-code"><i></i>Code</span><span class="t-you"><i></i>You</span><span class="t-warn"><i></i>Draft waiting</span></div>`;
  // Agent cards, grouped like the lanes: the radar's own agents (and the charter), then the site's.
  const groups = new Map();
  for (const a of d.agents) { const g = a.group || 'Agents'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(a); }
  const cardOf = (a) => {
    const u = u30[a.id];
    const dr = draftsOf(a);
    const isRadar = ROLES.includes(a.id);
    const hasVer = versioned(a) && a.prompt;
    const fail = u && u.calls ? Math.round((u.failed / u.calls) * 100) : 0;
    const model = a.models?.[0] ? MODEL_CATALOG.find((m) => m.id === a.models[0])?.name ?? a.models[0].split('/').pop() : a.modelLabel ?? '';
    return `<a class="ff-card" href="/admin/radar/agents?agent=${encodeURIComponent(a.id)}"><div class="h"><div><p class="t">${esc(a.label)}</p><p class="j">${esc(a.job)}</p></div>${isRadar ? checkBadge(a.id) : ''}</div>
<div class="b">${hasVer ? `<span class="pill ${a.prompt?.version ? 'info' : ''}">${a.prompt?.version ? `prompt v${n(a.prompt.version)}` : 'built-in prompt'}</span>` : ''}${dr ? `<span class="pill warn">${dr} draft${dr === 1 ? '' : 's'}</span>` : ''}${a.off ? '<span class="pill">Off</span>' : ''}${model ? `<span class="mdl">${esc(model)}</span>` : ''}</div>
<span class="sp">${sparkline(u?.series ?? new Array(30).fill(0)) || '<svg class="spark" viewBox="0 0 120 26"><line x1="0" x2="120" y1="25" y2="25" stroke="var(--line)"/></svg>'}</span>
<dl><div><dt>30 d</dt><dd>${fmt(u?.neurons ?? 0)} n</dd></div><div><dt>Calls</dt><dd>${fmt(u?.calls ?? 0)}${fail ? ` <em>${fail}% fail</em>` : ''}</dd></div><div><dt>Last</dt><dd>${ago(u?.last)}</dd></div></dl></a>`;
  };
  const charterCard = `<a class="ff-card" href="/admin/radar/agents?agent=charter"><div class="h"><div><p class="t">Editorial charter</p><p class="j">Placed before every agent's own prompt: readers, what counts as signal and noise, how we think, style.</p></div>${checkBadge('charter')}</div>
<div class="b"><span class="pill ${num(await radarSettings(db), 'prompt_v:charter') ? 'info' : ''}">shared block</span>${drafts.charter ? `<span class="pill warn">${drafts.charter} draft${drafts.charter === 1 ? '' : 's'}</span>` : ''}</div><p class="j" style="margin:6px 0 0">Its usage is that of every agent.</p></a>`;
  const cards = [...groups.entries()].map(([g, list], i) => `<p class="ff-grp">${esc(g)}</p><div class="ff-cards">${i === 0 ? charterCard : ''}${list.map(cardOf).join('')}</div>`).join('');
  // Consumption: neurons a day by agent (the 7 biggest, then the rest), and the latest runs.
  const ranked = Object.entries(u30).sort((a, b) => b[1].neurons - a[1].neurons);
  const top = ranked.filter(([, u]) => u.neurons > 0).slice(0, 7);
  const restS = new Array(30).fill(0);
  for (const [, u] of ranked.slice(top.length)) u.series.forEach((x, i) => { restS[i] += x; });
  const series = [...top.map(([id, u], i) => ({ label: byId.get(id)?.label ?? id, data: u.series, color: SERIES[i % SERIES.length], total: u.neurons })), ...(restS.some(Boolean) ? [{ label: 'Other', data: restS, color: 'var(--line-2)', total: restS.reduce((a, b) => a + b, 0) }] : [])];
  const chart = series.length ? stackedBars(series) : '<p class="muted" style="margin:0">No AI calls in 30 days. The chart fills in as agents run.</p>';
  const runRows = runs.filter((r) => n(r.calls) > 0).slice(0, 12).map((r) => `<tr><td><b>${esc(r.trigger === 'cron' ? 'Scheduled run' : r.trigger === 'manual' ? 'Run from the admin' : String(r.trigger ?? 'Run'))}</b> <span class="muted">#${n(r.id)}</span><div class="muted" style="font-size:12px">${esc(clip(r.did, 110))}</div></td><td class="muted" style="font-size:12px">${esc(String(r.who ?? '').split(',').filter(Boolean).map((x) => byId.get(x)?.label ?? x).join(', '))}</td><td class="num">${fmt(r.calls)}${n(r.failed) ? ` <span style="color:var(--red)">(${fmt(r.failed)} failed)</span>` : ''}</td><td class="num">${fmt(r.neurons)}</td><td class="num muted">$${neuronUsdOf(n(r.neurons)).toFixed(3)}</td><td class="num muted nowrap">${ago(r.started_at)}</td></tr>`).join('');
  const runsTbl = `<div class="scroll"><table class="tbl"><thead><tr><th>Run</th><th>Agents</th><th class="num">Calls</th><th class="num">Neurons</th><th class="num">If paid</th><th class="num">When</th></tr></thead><tbody>${runRows || '<tr><td colspan="6" class="empty">No runs yet.</td></tr>'}</tbody></table></div>`;
  const runnerNote = d.runner === 'claude-code'
    ? `The agents run in a GitHub Action with Claude Code, signed in with your Claude plan: no per-call cost. ${esc(d.runnerText)}`
    : `The agents run inside the Worker on Workers AI, inside the free daily allowance shared across the Cloudflare account. ${esc(d.runnerText)}`;
  const body = `${notice(url.searchParams.get('msg'))}${band}
${card('Loops', `${legend}<div class="ff-lanes">${lanes}</div>`, { sub: `What runs when. Each lane is a loop; green steps are AI agents (open one to see and edit its prompt), grey steps are code. The strip on the right is the last 7 days of runs. ${runnerNote}` })}
${card('Agents', cards, { sub: 'Model, prompt version and spend per agent over 30 days. Open an agent to edit its prompt, compare versions, test and put a version in use.' })}
${card('Consumption', `${chart}`, { sub: 'Neurons a day by agent over 30 days, then the latest runs with what each cost.' })}
${card('Latest runs', runsTbl, { flush: true })}
${card('The week', weekGrid(d.week), { sub: 'Who uses the day\'s AI, by weekday (UTC). Monthly work shows on its weekday; on the edition day itself the scout and analyst pause.' })}
${card('Scheduled jobs', jobsTable(d.jobs), { flush: true, sub: 'Everything that runs on its own, where it runs and whether it uses AI.' })}
${card('Models you can pick', catalogueTable(d.runner), { flush: true, sub: `${TIERS.free.note} ${TIERS.plan.note} ${TIERS.paid.note}` })}`;
  return page(v, { title: 'AI agents', sub: 'Who does what, on which model, at what cost and when', body, badges, periodic: false, head: AGENTS_HEAD + AGENT_HEAD + FF_HEAD });
}

const BOT = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="5" width="10" height="8" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 2.5V5M6 9h.01M10 9h.01" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const SERIES = ['#2F6496', '#3E7D6A', '#A2653A', '#7A5BA6', '#B4495A', '#4C8CB0', '#8A8F3C'];
const ago = (t) => {
  if (!t) return '–';
  const ms = Date.now() - Date.parse(`${String(t).replace(' ', 'T').replace(/Z?$/, 'Z')}`);
  if (!Number.isFinite(ms)) return '–';
  const m = Math.round(ms / 60000);
  return m < 60 ? `${Math.max(1, m)} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const checkBadge = (role) => (checkOf(role) === 'golden'
  ? '<span class="pill ok" title="A prompt change is tested on past articles before it can be used.">Tested on past articles</span>'
  : '<span class="pill" title="No stored inputs: a change is tried on a sample and needs a written reason.">Test run</span>');

/** Stacked daily bars, 30 days, one colour per agent. */
function stackedBars(series) {
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 86_400_000));
  const totals = days.map((_, i) => series.reduce((t, s) => t + (s.data[i] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const W = 900, H = 190, slot = W / 30, bw = Math.min(22, slot - 6);
  const bars = days.map((dt, i) => {
    let y = H;
    const parts = series.map((s) => {
      const h = ((s.data[i] ?? 0) / max) * (H - 10);
      if (h <= 0) return '';
      y -= h;
      return `<rect x="${(i * slot + (slot - bw) / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${s.color}"><title>${esc(s.label)}: ${fmt(s.data[i])} neurons, ${dt.toISOString().slice(5, 10)}</title></rect>`;
    }).join('');
    return parts;
  }).join('');
  const ticks = [0.5, 1].map((f) => `<line x1="0" x2="${W}" y1="${(H - f * (H - 10)).toFixed(1)}" y2="${(H - f * (H - 10)).toFixed(1)}" stroke="var(--grid)"/><text x="0" y="${(H - f * (H - 10) - 4).toFixed(1)}" font-size="11" fill="var(--muted)">${fmt(max * f)}</text>`).join('');
  const labels = days.map((dt, i) => (i % 5 === 0 || i === 29 ? `<text x="${(i * slot + slot / 2).toFixed(1)}" y="${H + 16}" font-size="11" fill="var(--muted)" text-anchor="middle">${dt.toISOString().slice(5, 10)}</text>` : '')).join('');
  return `<svg viewBox="0 0 ${W} ${H + 22}" width="100%" role="img" aria-label="Neurons a day by agent, last 30 days">${ticks}<line x1="0" x2="${W}" y1="${H}" y2="${H}" stroke="var(--line-2)"/>${bars}${labels}</svg>
<ul class="ff-keys">${series.map((s) => `<li><i style="background:${s.color}"></i>${esc(s.label)} <span class="muted">${fmt(s.total)}</span></li>`).join('')}</ul>`;
}

/** Measures of the performance test, and how to read them. */
const READS_AS = {
  'Usable answers': 'A prompt that breaks the answer format shows here first.',
  'Articles passed to the analyst': 'Share of articles the scout sends on; the rest cost nothing more.',
  'Signals kept': 'Share the analyst keeps as signals.',
  'Signals let through': 'Share the challenger lets through to the radar.',
  'Same decision as recorded': 'Low means the prompt changes what the agent concludes.',
  'Same verdict as recorded': 'Low means the prompt changes what the agent concludes.',
  'Average score change': 'On the 0 to 10 scale; the pass mark is in Settings.',
  'Kept signals with a quote found in the article': 'Quotes are checked in code; a kept signal with none is dropped on a full article.',
  'Average confidence (1 low, 3 high)': '',
  'Issues raised per article': '',
  'Agrees with your corrections': 'Your Right / Wrong verdicts on these articles: a draft that flips a call you marked wrong agrees.',
  Neurons: 'What the test cost; a run costs about the same per article.',
};
const VSTATUS = { active: ['in use', 'info'], draft: ['draft', 'warn'], checked: ['tested', 'ok'], retired: ['earlier', ''], discarded: ['discarded', ''] };
const vpill = (st) => `<span class="pill ${VSTATUS[st]?.[1] ?? ''}">${VSTATUS[st]?.[0] ?? esc(st)}</span>`;
const vname = (x) => (x === 0 ? 'built-in' : `v${n(x)}`);
const LOCKED = {
  charter: ['Each agent\'s own prompt, after this text', 'Your recent corrections for that agent', 'The answer format (JSON schema), sent with the call'],
  default: ['The editorial charter, before this text', 'Your recent corrections (scout, analyst, strategist), after it', 'The answer format (JSON schema) and "Reply with one JSON object", after it'],
};

/** GET /admin/radar/agents?agent=role (also /admin/radar/prompts?role=): one agent's prompt, versions, checks and figures. */
export async function agentDetailPage(env, url, v, badges, id) {
  const db = env.DB;
  await ensureRadar(db);
  const d = readAgents(await agentsData(env, { full: true }));
  const a = d.agents.find((x) => x.id === id);
  const back = '<p style="margin:0 0 10px"><a href="/admin/radar/agents" class="muted">← All agents</a></p>';
  // A site's own agent with versioned prompts: the page of one of them (?p=, the first by default).
  const own = id !== 'charter' && !ROLES.includes(id);
  const roles = own ? (a?.promptRoles ?? []).filter((r) => isRole(r)) : [id];
  const role = roles.find((r) => r === url.searchParams.get('p')) ?? roles[0];
  const ext = own ? extPrompt(role) : null;
  if (own && !ext) {
    if (!a) return page(v, { title: 'AI agents', body: `${back}${notice('Unknown agent.', 'bad')}`, badges, periodic: false });
    const u = (await agentUsage30(db).catch(() => ({})))[id];
    return page(v, { title: a.label, sub: a.job, body: `${back}${card('Model and prompt', `<div class="ag-list">${agentBlock(a, d.runner, url.searchParams.get('saved'))}</div>`, { flush: true })}${card('Last 30 days', u ? `<span class="ag-spark">${sparkline(u.series)}</span><p class="muted">${fmt(u.calls)} calls, ${fmt(u.neurons)} neurons${u.failed ? `, ${fmt(u.failed)} failed` : ''}.</p>` : '<p class="muted" style="margin:0">No call in 30 days.</p>')}`, badges, periodic: false, head: AGENTS_HEAD + AGENT_HEAD + FF_HEAD });
  }
  const s = await radarSettings(db);
  const { active, versions } = await promptVersions(db, role, s);
  const all = versions.filter((x) => x.status !== 'discarded');
  const want = url.searchParams.get('v');
  const cur = all.find((x) => String(x.version) === want) ?? all.find((x) => x.version === active);
  const cmpQ = url.searchParams.get('cmp');
  const cmp = cmpQ === 'none' ? null : all.find((x) => String(x.version) === (cmpQ ?? String(cur.version === active ? '' : active))) ?? null;
  const mode = url.searchParams.get('mode') === 'diff' ? 'diff' : 'edit';
  const label = own ? a.label : id === 'charter' ? 'Editorial charter' : ROLE_INFO[id]?.label ?? id;
  const job = own ? a.job : id === 'charter' ? 'Placed before every agent\'s own prompt: readers, what counts as signal and noise, how we think, style.' : ROLE_INFO[id]?.job ?? '';
  const self = `/admin/radar/agents?agent=${encodeURIComponent(id)}${roles.length > 1 ? `&p=${encodeURIComponent(role)}` : ''}`;
  const hid = (o) => Object.entries(o).map(([k, x]) => `<input type="hidden" name="${k}" value="${esc(String(x))}">`).join('');
  const base = { role, back: self };
  const promptName = ext ? ext.label : label;
  const model = a?.models?.[0] ? MODEL_CATALOG.find((m) => m.id === a.models[0])?.name ?? a.models[0] : '';
  const head = `${back}<div class="ff-head"><div><h2>${esc(label)}</h2><p>${esc(job)}</p></div><div class="b">${checkBadge(role)}${model ? `<span class="pill">${esc(model)}</span>` : ''}${a?.off ? '<span class="pill">Off</span>' : ''}</div></div>`;
  const switcher = roles.length > 1 ? `<div class="ff-seg" role="tablist" aria-label="Prompts of this agent" style="margin:0 0 12px">${roles.map((r) => `<a role="tab" aria-selected="${r === role}" href="/admin/radar/agents?agent=${encodeURIComponent(id)}&p=${encodeURIComponent(r)}">${esc(extPrompt(r)?.label ?? r)}</a>`).join('')}</div>` : '';
  const timeline = `<nav class="ff-vers" aria-label="Prompt versions"><p class="k">Versions</p><ol>${all.map((x) => `<li class="${x.version === active ? 'act' : x.status}"><a href="${self}&v=${x.version}"${x.version === cur.version ? ' aria-current="true"' : ''}><span><b>${x.version === 0 ? 'Built-in' : `v${n(x.version)}`}</b>${vpill(x.status)}</span><small>${x.builtIn ? 'Shipped with the site' : `${esc(clip(x.note, 40) || 'No note')} · ${ago(x.createdAt)}`}</small></a></li>`).join('')}</ol></nav>`;
  const parts = cmp ? lineDiff(cmp.text, cur.text) : [];
  const adds = parts.filter((x) => x.op === '+').length, dels = parts.filter((x) => x.op === '-').length;
  const diff = cmp ? `<div class="ff-diff"><div class="dh"><span>${vname(cmp.version)} → ${vname(cur.version)}</span><span><span style="color:var(--green)">+${adds}</span> <span style="color:var(--red)">−${dels}</span></span></div><pre>${parts.map((x) => `<div class="${x.op === '+' ? 'add' : x.op === '-' ? 'del' : ''}"><span>${x.op === '+' ? '+' : x.op === '-' ? '−' : ' '}</span>${esc(x.text) || ' '}</div>`).join('')}</pre></div>` : '<p class="muted">Pick a version to see what changed, line by line.</p>';
  const tabs = `<div class="ff-seg" role="tablist"><button type="button" role="tab" data-pane="edit" aria-selected="${mode === 'edit'}">Edit</button><button type="button" role="tab" data-pane="diff" aria-selected="${mode === 'diff'}">Compare</button></div>`;
  const editPane = `<div class="ff-pane" data-pane="edit"${mode === 'edit' ? '' : ' hidden'}><form method="post" action="/admin/radar/prompts/save">${hid({ ...base, do: 'draft', based_on: cur.version })}
<textarea name="text" class="ff-ta" spellcheck="false" aria-label="${esc(promptName)} prompt">${esc(cur.text)}</textarea>
<div class="ff-lock"><p>🔒 Added by code around this text, not editable</p><ul>${(ext?.locked ?? LOCKED[id] ?? LOCKED.default).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
<div class="ff-row"><input type="text" name="note" maxlength="200" placeholder="What changed and why (saved with the version)" style="max-width:380px;flex:1"><button type="submit" class="sm primary">Save as draft</button><button type="reset" class="sm">Undo edits</button></div></form></div>`;
  const diffPane = `<div class="ff-pane" data-pane="diff"${mode === 'diff' ? '' : ' hidden'}><form method="get" action="/admin/radar/agents" class="ff-row">${hid({ agent: id, ...(roles.length > 1 ? { p: role } : {}), v: cur.version, mode: 'diff' })}<span class="muted">Compare</span><b>${vname(cur.version)}</b><span class="muted">with</span><select name="cmp" onchange="this.form.submit()"><option value="none">choose a version</option>${all.filter((x) => x.version !== cur.version).map((x) => `<option value="${x.version}"${cmp?.version === x.version ? ' selected' : ''}>${vname(x.version)} · ${VSTATUS[x.status]?.[0] ?? x.status}</option>`).join('')}</select><noscript><button class="sm">Show</button></noscript></form>${diff}</div>`;
  // Actions on this version.
  const tested = checkOf(role) === 'golden';
  const pending = cur.status === 'draft' || cur.status === 'checked';
  const needsCheck = tested && cur.status === 'draft';
  const unchecked = !tested && pending;
  const isActive = cur.version === active;
  const noteBox = pending ? `<div class="note ${needsCheck ? 'warn' : cur.status === 'checked' ? 'ok' : ''}">${needsCheck ? `This draft must be tested before it can be used: it runs on up to ${TEST_SIZE[role]} past articles ${esc(TESTED[role])} already read, with today's model, and is compared with what was recorded with ${vname(active)}. ${esc(TEST_COST[role])}.` : cur.status === 'checked' ? 'Tested. Compare the figures below, then use it. The previous version stays one click away.' : `${ext && !ext.system ? 'This prompt cannot be tried from here' : 'This agent cannot be tested on past articles. Test it on a sample'}, then write why you are changing it: the change is logged as untested.`}</div>` : '';
  const canUse = !isActive && (cur.status === 'checked' || unchecked || cur.status === 'retired' || cur.version === 0);
  const blocked = cur.check && cur.check.usable === false && pending;
  const acts = `<div class="ff-row">
${needsCheck || (tested && cur.status === 'checked') ? `<form method="post" action="/admin/radar/prompts/save">${hid({ ...base, do: 'test', v: cur.version })}<button type="submit" class="sm${needsCheck ? ' primary' : ''}" data-busy="Testing… (up to two minutes)">${needsCheck ? 'Check on past articles' : 'Check again'}</button></form>` : ''}
${ext && !ext.system ? '' : '<a href="#sample" class="btn sm" data-open="sample">Test on a sample</a>'}
${canUse ? `<form method="post" action="/admin/radar/prompts/save" class="ff-row" style="margin:0">${hid({ ...base, do: 'use', v: cur.version })}${unchecked || cur.status === 'retired' || cur.version === 0 ? `<input type="text" name="reason" maxlength="300" placeholder="${unchecked ? 'Why (at least 15 characters)' : 'Why (optional)'}"${unchecked ? ' required minlength="15"' : ''} style="max-width:260px">` : ''}<button type="submit" class="sm primary"${blocked ? ' disabled' : ''} data-confirm="${cur.status === 'retired' || cur.version === 0 ? `Restore ${vname(cur.version)}?` : `Use ${vname(cur.version)}?`} The next call uses it.">${cur.status === 'retired' || cur.version === 0 ? 'Restore this version' : 'Use this version'}</button></form>` : ''}
${pending ? `<form method="post" action="/admin/radar/prompts/save">${hid({ ...base, do: 'discard', v: cur.version })}<button type="submit" class="sm ghost" data-confirm="Discard draft ${vname(cur.version)}?">Discard draft</button></form>` : ''}
${isActive ? `<span style="color:var(--green);font-size:13.5px">In use now${cur.version === 0 ? ' (built-in)' : ''}.</span>` : ''}</div>`;
  const ck = cur.check;
  const checkTbl = ck ? `<div class="ff-check"><p class="k">Check on past articles, ${esc(ck.at ?? '')} UTC: ${ck.cases} article${ck.cases === 1 ? '' : 's'} ${ck.usable ? '<span class="pill ok">usable</span>' : '<span class="pill bad">not usable</span>'}</p>
<div class="scroll"><table class="tbl"><thead><tr><th>Check</th><th>${vname(ck.against)} (in use, as recorded)</th><th>${vname(ck.version)} (this draft)</th><th class="hide-s">Reads as</th></tr></thead><tbody>${ck.metrics.map((m) => `<tr><td>${esc(m.label)}</td><td class="num muted">${esc(m.before) || '–'}</td><td class="num"><b>${esc(m.after)}</b></td><td class="hide-s muted" style="font-size:12px">${esc(READS_AS[m.label] ?? '')}</td></tr>`).join('')}</tbody></table></div>
<details><summary>Article by article (${n(ck.lines?.length)})</summary><div class="scroll"><table class="tbl"><thead><tr><th>Article</th><th>${vname(ck.against)}</th><th>${vname(ck.version)}</th><th>Your correction</th></tr></thead><tbody>${(ck.lines ?? []).map((l) => `<tr${l.same === false ? ' class="chg"' : ''}><td><a href="/admin/radar/item?id=${n(l.id)}">${esc(clip(l.title, 90))}</a>${l.signal ? `<div class="muted" style="font-size:12px">${esc(l.signal)}</div>` : ''}</td><td class="nowrap">${esc(l.before)}</td><td>${l.same === false ? `<b>${esc(l.after)}</b>` : esc(l.after)}</td><td>${l.feedback ? `${l.feedback.verdict === 'good' ? pill('Right', 'ok') : pill('Wrong', 'warn')} ${esc(clip(l.feedback.note, 80))}` : '<span class="muted">–</span>'}</td></tr>`).join('')}</tbody></table></div></details></div>` : '';
  // Test on a sample: the version in use and this version, side by side.
  const sIds = [url.searchParams.get('sa'), url.searchParams.get('sb')].filter(Boolean).map(Number);
  const sCalls = sIds.length ? (await db.prepare(`SELECT id, output, model, neurons, ms, ok, error, prompt_version, tokens_in, tokens_out FROM radar_calls WHERE id IN (${sIds.map(() => '?').join(',')})`).bind(...sIds).all()).results : [];
  const pretty = (o) => { try { return JSON.stringify(JSON.parse(String(o ?? '')), null, 2); } catch { return String(o ?? ''); } };
  // Lines found in only one of the two answers are marked, so differences stand out side by side.
  const marked = (c, other) => {
    const mine = pretty(c.output).split('\n');
    if (!other) return mine.map(esc).join('\n');
    const theirs = new Set(pretty(other.output).split('\n').map((x) => x.trim()));
    return mine.map((x) => (theirs.has(x.trim()) ? esc(x) : `<mark>${esc(x)}</mark>`)).join('\n');
  };
  const sideHtml = (c, title, other) => (c ? `<div class="ff-side"><p class="k">${title} <span class="muted">${esc(String(c.model ?? '').split('/').pop())} · ${((n(c.ms)) / 1000).toFixed(1)} s · ${fmt(c.neurons)} neurons · ${fmt(c.tokens_in)} in / ${fmt(c.tokens_out)} out</span>${n(c.ok) ? '' : ' <span class="pill bad">failed</span>'}</p>${c.error ? `<p class="muted" style="color:var(--red)">${esc(c.error)}</p>` : ''}<pre>${marked(c, other)}</pre></div>` : '');
  const byIdCall = new Map(sCalls.map((c) => [Number(c.id), c]));
  const sa = byIdCall.get(sIds[0]), sb = byIdCall.get(sIds[1]);
  const sampleRes = sa || sb ? `<div class="ff-sides${sa && sb ? '' : ' one'}">${sideHtml(sa, sb ? `${vname(n(url.searchParams.get('va') ?? active))} (in use)` : vname(n(url.searchParams.get('va') ?? cur.version)), sb)}${sideHtml(sb, `${vname(n(url.searchParams.get('vb') ?? cur.version))} (this version)`, sa)}${sa && sb ? '<p class="muted" style="grid-column:1/-1;margin:0;font-size:12px">Highlighted lines differ between the two answers.</p>' : ''}</div>` : '';
  let sample = String(s[`sample_input:${role}`] ?? '');
  if (!sample) sample = String((await Promise.resolve(ext ? ext.sample?.(db) : sampleInput(db, id)).catch(() => '')) ?? '');
  const dry = { strategist: 'Dry run the strategist on the signals waiting for the next edition', desk: 'Dry run the desk editor and the deep analyst on this week\'s widest stories', deepdive: 'Dry run the desk editor and the deep analyst on this week\'s widest stories' }[id];
  const samplePanel = ext && !ext.system ? `<div class="note" style="margin-top:10px">${esc(ext.noSample ?? 'This prompt cannot be tried from here.')}</div>` : `<details class="ff-sample" id="sample"${sampleRes || url.searchParams.get('call') ? ' open' : ''}><summary>Test on a sample</summary>
<p class="muted">Runs ${isActive ? `${vname(cur.version)}` : `${vname(active)} (in use) and ${vname(cur.version)} side by side`} once on this input, with ${esc(model || 'the agent\'s model')}. ${sample ? esc(ext?.sampleNote ?? 'The input is built from the latest stored article, as a run builds it; change it as you like.') : 'Paste what this agent receives in a run.'} About 100 to 1,500 neurons a side; logged as test calls, not as calls of the agent.</p>
<form method="post" action="/admin/radar/prompts/save">${hid({ ...base, do: 'sample', v: cur.version })}<textarea name="input" class="ff-ta sm" spellcheck="false" placeholder="The input this agent receives">${esc(sample)}</textarea><div class="ff-row"><button type="submit" class="sm" data-busy="Running… (up to two minutes)">Run${isActive ? '' : ' both'}</button></div></form>
${dry ? `<form method="post" action="/admin/radar/prompts/test" style="margin-top:8px">${hid({ role: id, v: cur.version })}<button type="submit" class="sm ghost" data-busy="Thinking… (up to two minutes)">${esc(dry)} with ${vname(cur.version)}</button></form>` : ''}
${sampleRes}${await dryResult(db, url)}</details>`;
  const editor = `<div class="ff-ed"><div class="ff-bar"><div><b>${cur.version === 0 ? 'Built-in' : `Version ${n(cur.version)}`}</b> ${vpill(cur.version === active ? 'active' : cur.status)}${cur.note && !cur.builtIn ? ` <span class="muted">“${esc(clip(cur.note, 80))}”</span>` : ''}</div>${tabs}</div>${editPane}${diffPane}${noteBox}${acts}${checkTbl}${samplePanel}</div>`;
  const pick = a && a.editable ? card('Model', `${url.searchParams.get('saved') === id ? notice('Saved. The next call uses it.') : ''}${modelPicker(a, d.runner, '/admin/radar/agents/models')}<p class="ag-cost">${a.models?.[0] ? `One call: ${esc(costText(a.models[0], a.id, d.runner))}.` : ''}</p>`) : '';
  const stats = await versionStats(db, role);
  const recent = id === 'charter' ? [] : await lastCalls(db, role);
  const usage = id === 'charter' ? '' : card('Consumption by version', `${stats.length ? `<div class="ff-rows">${stats.map((x) => `<div class="ff-r"><div><b>${vname(x.version)}</b><small>${esc(String(x.first ?? '').slice(0, 10))} → ${ago(x.last)}</small></div><div class="num"><span><b>${fmt(x.calls)}</b> calls</span><span><b>${fmt(x.total)}</b> neurons ($${neuronUsdOf(x.total).toFixed(3)})</span><span class="muted">${fmt(x.neurons)} a call · ${fmt(x.tokensOut)} tokens out · ${(x.ms / 1000).toFixed(1)} s</span>${x.okShare != null && x.okShare < 100 ? `<span style="color:var(--red)">${100 - x.okShare}% failed</span>` : ''}${x.feedback.good + x.feedback.wrong ? `<span>${x.feedback.good} right, ${x.feedback.wrong} wrong (your corrections)</span>` : ''}</div></div>`).join('')}</div>` : '<p class="muted" style="margin:0">No calls yet.</p>'}
${recent.length ? `<details style="margin-top:10px"><summary>Last ${recent.length} calls</summary><div class="scroll"><table class="tbl"><thead><tr><th>When</th><th>Run</th><th>Version</th><th class="num">Tokens</th><th class="num">Neurons</th><th class="num">Time</th></tr></thead><tbody>${recent.map((r) => `<tr${n(r.ok) ? '' : ' style="color:var(--red)"'}><td class="nowrap">${ago(r.at)}</td><td><a href="/admin/radar/call?id=${n(r.id)}">${r.run_id ? `#${n(r.run_id)}` : 'call'}</a>${r.error ? ` · ${esc(clip(r.error, 60))}` : ''}</td><td>${vname(n(r.prompt_version))}</td><td class="num">${fmt(r.tokens_in)} / ${fmt(r.tokens_out)}</td><td class="num">${fmt(r.neurons)}</td><td class="num">${(n(r.ms) / 1000).toFixed(1)} s</td></tr>`).join('')}</tbody></table></div></details>` : ''}`, { sub: 'Real runs only (tests and dry runs are left out). Built-in is version 0.' });
  const fbRows = id in FEEDBACK_ROLES ? (await db.prepare(`SELECT * FROM radar_feedback WHERE role = ? ORDER BY id DESC LIMIT 30`).bind(id).all()).results : [];
  const fb = id in FEEDBACK_ROLES ? card(`Your corrections (${fbRows.length})`, `${fbRows.length ? `<div class="scroll"><table class="tbl"><tbody>${fbRows.map((x) => `<tr${x.active ? '' : ' class="muted"'}><td>${x.verdict === 'good' ? pill('Right', 'ok') : pill('Wrong', 'warn')}</td><td>${esc(x.note ?? '')}${x.about ? `<div class="muted" style="font-size:12px">${esc(x.about)}</div>` : ''}</td><td class="nowrap">${ago(x.at)}</td><td><form method="post" action="/admin/radar/feedback" class="inline">${hid({ off: x.id, back: self })}<button type="submit" class="sm">${x.active ? 'Stop using' : 'Use again'}</button></form></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0">None yet. Give them on a signal\'s page or an edition\'s page.</p>'}`, { flush: !!fbRows.length, sub: 'Added after the prompt in every call (the last 8 still in use, from 90 days); the check compares drafts with them.' }) : '';
  const changes = await promptChanges(db, role);
  const KIND = { test: ['tested', 'ok'], tested: ['put in use', 'info'], unchecked: ['put in use, untested', 'warn'], restore: ['restored', 'info'] };
  const log = changes.length ? card('Change log', `<div class="ff-rows">${changes.map((c) => `<div class="ff-r"><div><b class="num">${vname(n(c.from_v))} → ${vname(n(c.to_v))}</b><small>${esc(String(c.at))} UTC</small></div><div><span class="pill ${KIND[c.kind]?.[1] ?? ''}">${KIND[c.kind]?.[0] ?? esc(c.kind)}</span> <span>${esc(c.note ?? '')}</span></div></div>`).join('')}</div>`, { sub: 'Every check and every switch of version.' }) : '';
  const body = `${notice(url.searchParams.get('msg'))}${head}${switcher}<div class="ff-grid">${timeline}${editor}</div>${pick}${usage}${fb}${log}${FF_SCRIPT}`;
  return page(v, { title: label, sub: 'Prompt, versions, checks and figures', body, badges, periodic: false, head: AGENTS_HEAD + AGENT_HEAD + FF_HEAD });
}

/** The result of a dry run (strategist, desk, deep analyst), when the page was opened with ?call=. */
async function dryResult(db, url) {
  const id = Number(url.searchParams.get('call'));
  if (!id) return '';
  const r = await db.prepare(`SELECT output, role, model, neurons, prompt_version FROM radar_calls WHERE id = ?`).bind(id).first();
  if (!r) return '';
  let out = String(r.output ?? '');
  try { out = JSON.stringify(JSON.parse(out), null, 2); } catch { /* raw */ }
  return `<div class="ff-sides one"><div class="ff-side"><p class="k">Dry run: ${esc(String(r.role).replace('test:', ''))} ${vname(n(r.prompt_version))} <span class="muted">${esc(String(r.model).split('/').pop())} · ${fmt(r.neurons)} neurons</span></p><pre>${esc(out)}</pre></div></div>`;
}

const FF_SCRIPT = `<script>(()=>{const seg=document.querySelectorAll('.ff-seg [data-pane]');seg.forEach(b=>b.addEventListener('click',()=>{seg.forEach(x=>x.setAttribute('aria-selected',x===b));document.querySelectorAll('.ff-pane').forEach(p=>p.hidden=p.dataset.pane!==b.dataset.pane);const u=new URL(location.href);u.searchParams.set('mode',b.dataset.pane);history.replaceState(null,'',u)}));document.querySelectorAll('[data-open]').forEach(a=>a.addEventListener('click',()=>{const d=document.getElementById(a.dataset.open);if(d)d.open=true}));})();</script>`;
const FF_HEAD = `<style>
.ff-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin:0 0 18px}
.ff-legend{display:flex;flex-wrap:wrap;gap:14px;font-size:12px;color:var(--muted);margin:0 0 10px}.ff-legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px;background:var(--tone)}
.t-ai{--tone:var(--green);--tbg:var(--green-50)}.t-code{--tone:var(--line-2);--tbg:var(--sunk)}.t-warn{--tone:var(--amber);--tbg:var(--amber-50)}.t-you{--tone:var(--blue);--tbg:var(--blue-50)}.t-out{--tone:var(--line-2);--tbg:var(--card)}.t-off{--tone:var(--line-2);--tbg:var(--sunk)}
.ff-lanes{border:1px solid var(--line);border-radius:10px;overflow:hidden}
.ff-lane{display:grid;grid-template-columns:200px minmax(0,1fr) 170px;gap:10px 22px;align-items:center;padding:14px 16px;border-top:1px solid var(--line)}.ff-lane:first-child{border-top:0}
.ff-lane .t{margin:0;font-weight:600;font-size:13.5px;color:var(--ink)}.ff-lane .c{margin:2px 0 0;font-size:12px;color:var(--muted);line-height:1.4}.ff-lane .m{margin:3px 0 0;font-size:12px;color:var(--ink-2)}
.ff-lane ol{display:flex;flex-wrap:wrap;align-items:center;gap:6px 2px;margin:0;padding:0;list-style:none}.ff-lane .arr{color:var(--line-2);padding:0 3px}
.ff-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;color:var(--ink);background:var(--tbg);border:1px solid color-mix(in srgb,var(--tone) 45%,transparent);text-decoration:none;white-space:nowrap}
a.ff-chip:hover{border-color:var(--tone)}.ff-chip svg{width:13px;height:13px;color:var(--tone)}.ff-chip small{font-size:11px;color:var(--muted)}.ff-chip.t-code,.ff-chip.t-out{color:var(--ink-2)}
.ff-pair{display:inline-flex;align-items:center;gap:4px}.ff-pair i{font-style:normal;color:var(--muted);font-size:12px}
.ff-strip{position:relative;height:26px;border-radius:6px;background:var(--sunk);margin-bottom:14px}.ff-strip b{position:absolute;top:4px;bottom:4px;width:1px;background:var(--line)}
.ff-strip i{position:absolute;top:5px;height:16px;width:3px;border-radius:2px;background:var(--green)}.ff-strip i.bad{background:var(--red)}
.ff-strip span{position:absolute;bottom:-15px;font-size:10px;color:var(--muted)}.ff-strip .l{left:0}.ff-strip .r{right:0}
.ff-grp{margin:16px 0 8px;font-size:12px;font-weight:600;color:var(--muted)}.ff-grp:first-child{margin-top:0}
.ff-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:10px}
.ff-card{display:flex;flex-direction:column;gap:8px;padding:14px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:inherit;text-decoration:none;min-width:0}.ff-card:hover{border-color:var(--blue)}.ff-card:hover .t{color:var(--blue)}
.ff-card .h{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}.ff-card .t{margin:0;font-weight:600;font-size:14px;color:var(--ink)}
.ff-card .j{margin:3px 0 0;font-size:12px;color:var(--muted);line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ff-card .b{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12px}.ff-card .mdl{color:var(--ink-2)}.ff-card .h .pill{white-space:nowrap;font-size:11px}
.ff-card .sp{line-height:0}.ff-card .sp svg{width:100%;height:28px}
.ff-card dl{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:0;font-size:12px}.ff-card dt{color:var(--muted)}.ff-card dd{margin:0;font-weight:600;color:var(--ink);font-variant-numeric:tabular-nums}.ff-card em{font-style:normal;font-weight:400;color:var(--red)}
.ff-keys{display:flex;flex-wrap:wrap;gap:4px 16px;margin:10px 0 0;padding:0;list-style:none;font-size:12px;color:var(--ink-2)}.ff-keys i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}
.ff-head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;margin:0 0 18px}.ff-head h2{margin:0;font:500 22px/1.2 var(--serif);color:var(--ink)}.ff-head p{margin:4px 0 0;max-width:72ch;font-size:13.5px;color:var(--muted)}.ff-head .b{display:flex;flex-wrap:wrap;gap:6px;align-items:flex-start}
.ff-grid{display:grid;grid-template-columns:230px minmax(0,1fr);gap:22px;align-items:start;margin-bottom:18px}
.ff-vers .k,.ff-check .k,.ff-side .k{margin:0 0 8px;font-size:12px;font-weight:600;color:var(--muted)}
.ff-vers ol{list-style:none;margin:0;padding:0 0 0 12px;border-left:1px solid var(--line)}.ff-vers li{position:relative;margin:0 0 3px}
.ff-vers li::before{content:'';position:absolute;left:-17px;top:13px;width:9px;height:9px;border-radius:50%;background:var(--line-2);box-shadow:0 0 0 3px var(--bg)}.ff-vers li.act::before{background:var(--blue)}.ff-vers li.draft::before{background:var(--amber)}.ff-vers li.checked::before{background:var(--green)}
.ff-vers a{display:block;padding:7px 10px;border-radius:8px;color:inherit;text-decoration:none}.ff-vers a:hover{background:var(--hover)}.ff-vers a[aria-current]{background:var(--blue-50)}
.ff-vers a>span{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:13px;color:var(--ink)}.ff-vers small{display:block;margin-top:2px;font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ff-ed{min-width:0;display:grid;gap:14px}.ff-bar{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;font-size:14px}
.ff-seg{display:inline-flex;gap:2px;padding:2px;border-radius:8px;background:var(--sunk)}.ff-seg button,.ff-seg a{border:0;background:none;padding:5px 12px;border-radius:6px;font:500 12.5px var(--sans);color:var(--muted);cursor:pointer;text-decoration:none}.ff-seg button[aria-selected=true],.ff-seg a[aria-selected=true]{background:var(--card);color:var(--ink);box-shadow:0 0 0 1px var(--line)}
.ff-ta{display:block;width:100%;min-height:380px;resize:vertical;padding:12px 14px;border:1px solid var(--line-2);border-radius:10px;background:var(--field,var(--card));font:12.5px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ink)}.ff-ta.sm{min-height:150px;font-size:12px}
.ff-lock{margin:10px 0;padding:9px 13px;border:1px dashed var(--line-2);border-radius:10px;background:var(--sunk)}.ff-lock p{margin:0;font-size:12px;font-weight:600;color:var(--muted)}.ff-lock ul{margin:4px 0 0;padding-left:18px;font-size:12px;color:var(--ink-2)}
.ff-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.ff-row form{margin:0}
.ff-diff{border:1px solid var(--line);border-radius:10px;overflow:hidden;margin-top:10px}.ff-diff .dh{display:flex;justify-content:space-between;padding:8px 13px;border-bottom:1px solid var(--line);font-size:12px;color:var(--muted)}
.ff-diff pre{margin:0;max-height:480px;overflow:auto;padding:4px 0;font:12px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace}.ff-diff pre div{white-space:pre-wrap;word-break:break-word;padding:0 13px}.ff-diff pre span{display:inline-block;width:14px;color:var(--muted);user-select:none}
.ff-diff .add{background:var(--green-50)}.ff-diff .add span{color:var(--green)}.ff-diff .del{background:var(--red-50);color:var(--ink-2);text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--red) 45%,transparent)}.ff-diff .del span{color:var(--red)}
.ff-check{border:1px solid var(--line);border-radius:10px;padding:12px 14px}.ff-check details{margin-top:8px}.ff-check tr.chg td{background:var(--amber-50)}
.ff-sample{border:1px solid var(--line);border-radius:10px;padding:12px 14px}.ff-sample>summary{cursor:pointer;font-weight:600;font-size:13.5px}.ff-sample p{font-size:12.5px}
.ff-sides{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}.ff-sides.one{grid-template-columns:1fr}.ff-side{min-width:0}.ff-side pre{margin:0;max-height:460px;overflow:auto;padding:10px 12px;border-radius:8px;background:var(--sunk);font:11.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-word}
.ff-side mark{background:var(--amber-50);color:var(--ink);box-shadow:-3px 0 0 var(--amber)}
.ff-rows{display:grid}.ff-r{display:grid;grid-template-columns:180px minmax(0,1fr);gap:12px;padding:9px 0;border-top:1px solid var(--line);font-size:13px}.ff-r:first-child{border-top:0}.ff-r small{display:block;font-size:11.5px;color:var(--muted)}.ff-r .num{display:flex;flex-wrap:wrap;gap:4px 16px}
@media (max-width:1000px){.ff-lane{grid-template-columns:1fr}.ff-grid{grid-template-columns:1fr}.ff-sides{grid-template-columns:1fr}.hide-s{display:none}}
</style>`;

/** POST /admin/radar/agents/models: one agent's models, picked from the catalogue for this site's runner. */
export async function agentsModelsSave(req, env) {
  const db = env.DB;
  await ensureRadar(db);
  const fd = (await req.formData().catch(() => null)) ?? new FormData();
  const role = String(fd.get('role') ?? '');
  const back = (m, ok = false) => redirect(`/admin/radar/agents?agent=${encodeURIComponent(role)}&${ok ? `saved=${encodeURIComponent(role)}` : `msg=${encodeURIComponent(m)}`}`);
  const extra = cfg.extra ? await cfg.extra(env, { s: await radarSettings(db), calls: {}, runner: cfg.runner }) : {};
  const ex = (extra.agents ?? []).find((a) => a.id === role && a.editable && a.key);
  if (!ROLES.includes(role) && !ex) return back('Unknown agent.');
  const picked = ['m1', 'm2', 'm3'].map((k) => String(fd.get(k) ?? '').trim()).filter(Boolean);
  const list = [...new Set(picked)];
  if (!list.length) return back('Pick a first choice.');
  const bad = list.find((id) => { const m = MODEL_CATALOG.find((x) => x.id === id); return !m || !selectable(m, cfg.runner); });
  if (bad) return back(`${bad} cannot be used here: ${bad.startsWith('api:') ? 'paid API models are not enabled' : 'it does not run on this site'}.`);
  const key = ex ? ex.key : `models:${role}`;
  const defaults = ex ? ex.defaults ?? [] : MODELS[role] ?? [];
  await setRadarSetting(db, key, list.join(',') === defaults.join(',') ? null : list.join(','));
  return back('', true);
}
