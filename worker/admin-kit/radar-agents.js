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
//   extra(env, { s, calls })  async: { agents, jobs, lanes, week } added to the radar's own
import { AGENTS_FORMAT, AGENTS_HEAD, DAYS, MODEL_CATALOG, readAgents, TIERS, agentKey, agentMap, agentsLede, catalogueTable, costText, jobsTable, modelPicker, neuronUsdOf, selectable, tierOf, tierTag, weekGrid } from './agents.js';
import { MODELS, ROLE_INFO, ROLES, SITE } from '../radar/profile.js';
import { ensureRadar, neuronsToday, nextEditionAt, num, on, prompts, radarSettings, setRadarSetting } from './radar-db.js';
import { card, esc, kpi, n, notice, pill, redirect } from './ui.js';
import { sparkline } from './charts.js';
import { agentUsage30, draftCounts } from './radar-prompts.js';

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
      prompt: { href: `/admin/radar/prompts?role=${r}`, version: n(p.version[r]), custom: !!s[`prompt:${r}`], drafts: drafts[r] ?? 0, text: o.full ? String(p.text[r] ?? '') : clip(p.text[r], 600) },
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

/** GET /admin/radar/agents. */
export async function agentsPage(env, url, v, badges) {
  const d = readAgents(await agentsData(env, { full: true }));
  const ai = d.agents.filter((a) => a.tier !== 'none');
  const paid = ai.filter((a) => a.tier === 'paid' && !a.off).length;
  const capTxt = d.budget.cap ? `of ${fmt(d.budget.cap)} cap` : 'no cap set';
  const sum = `<div class="ag-sum">${kpi('AI agents', ai.length, `${ai.filter((a) => !a.off).length} switched on`)}${kpi('Neurons today', fmt(d.budget.today), capTxt, d.budget.cap && d.budget.today >= d.budget.cap ? 'warn' : '')}${kpi('Neurons, 7 days', fmt(d.budget.week), d.budget.week ? `≈$${neuronUsdOf(d.budget.week).toFixed(2)} if billed` : 'none spent')}${kpi('Billed per call', paid, paid ? 'check these agents' : 'nothing paid is enabled', paid ? 'warn' : '')}</div>`;
  const runnerNote = d.runner === 'claude-code'
    ? `The agents run in a GitHub Action with Claude Code, signed in with your Claude plan: no per-call cost. ${esc(d.runnerText)}`
    : `The agents run inside the Worker on Workers AI, inside the free daily allowance shared across the Cloudflare account. ${esc(d.runnerText)}`;
  const saved = url.searchParams.get('saved');
  const body = `${notice(url.searchParams.get('msg'))}<p class="ag-lede">${esc(agentsLede(d.agents))}</p>${sum}
${card('How the agents work together', `${agentMap(d)}${agentKey()}`, { sub: `${runnerNote} Each box opens the agent below.` })}
${card('The week', weekGrid(d.week), { sub: 'Who uses the day\'s AI, by weekday (UTC). Monthly work shows on its weekday; on the edition day itself the scout and analyst pause. The next dates are in the jobs below.' })}
${card('Agents, models and prompts', `<div class="ag-list">${d.agents.map((a) => agentBlock(a, d.runner, saved)).join('')}</div>`, { flush: true, sub: `Pick each agent's model from the list. ${d.runner === 'claude-code' ? 'Claude models on your plan can be picked here.' : 'Workers AI models can be picked here.'} Paid API models are listed with their cost and stay disabled.` })}
${card('Scheduled jobs', jobsTable(d.jobs), { flush: true, sub: 'Everything that runs on its own, where it runs and whether it uses AI.' })}
${card('Models you can pick', catalogueTable(d.runner), { flush: true, sub: `${TIERS.free.note} ${TIERS.plan.note} ${TIERS.paid.note}` })}`;
  return page(v, { title: 'AI agents', sub: 'Who does what, on which model, at what cost and when', body, badges, periodic: false, head: AGENTS_HEAD + AGENT_HEAD });
}

/** POST /admin/radar/agents/models: one agent's models, picked from the catalogue for this site's runner. */
export async function agentsModelsSave(req, env) {
  const db = env.DB;
  await ensureRadar(db);
  const fd = (await req.formData().catch(() => null)) ?? new FormData();
  const role = String(fd.get('role') ?? '');
  const back = (m, ok = false) => redirect(`/admin/radar/agents?${ok ? `saved=${encodeURIComponent(role)}` : `msg=${encodeURIComponent(m)}`}#agent-${encodeURIComponent(role)}`);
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
