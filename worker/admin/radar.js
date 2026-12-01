// The radar admin pages live in the shared admin kit (admin-kit/radar-admin.js), with this site's words in SITE.admin
// (radar/defaults.js). This file gives them the site's page shell, and tells the AI agents page (/admin/radar/agents)
// about the agents of the Economic analysis section (worker/companies/).
import { page } from './ui.js';
import { useRadarAdmin } from '../admin-kit/radar-admin.js';
import { DAYS } from '../admin-kit/agents.js';
import { prompts, radarSettings } from '../admin-kit/radar-db.js';
import { analysisSettings, ensureAnalysis, promptFor } from '../companies/analysis.js';
import { refreshSettings } from '../companies/refresh.js';
import { agentSettings } from '../companies/results-agent.js';

const CO = '/admin/companies';
const dayList = (ds) => (ds.length === 7 ? 'every day' : ds.length ? ds.map((d) => DAYS[d]).join(', ') : 'no day');
const ord = (d) => `${d}${['th', 'st', 'nd', 'rd'][d % 10 > 3 || [11, 12, 13].includes(d % 100) ? 0 : d % 10]}`;

/** The Economic analysis agents: the monthly refresh, the site model, the results agent and the Claude task. */
async function companyAgents(env, { calls, runner }) {
  const db = env.DB;
  await ensureAnalysis(db);
  const as = await analysisSettings(db);
  const rs = await refreshSettings(db);
  const ag = await agentSettings(db);
  const p = await prompts(db, await radarSettings(db));
  const own = String(as.co_models ?? '').split(/[\s,]+/).filter((x) => x.startsWith('@cf/'));
  const models = own.length ? own : p.models.analyst;
  const claude = as.co_engine === 'claude';
  const taskOn = claude && as.co_ai_task !== 'off';
  const refreshOn = rs.co_refresh !== 'off';
  const pr = (role) => { const x = promptFor(as, role); return { href: `${CO}/analysis#prompt-${role}`, version: x.version, custom: x.custom, text: x.text }; };
  const c = (role) => calls[role] ?? { n: 0, ok: 0, neurons: 0, last: null };
  const group = 'Economic analysis';
  const shared = { group, models, defaults: p.models.analyst, key: 'co_models', editable: true, tier: 'free' };
  const agents = [
    { ...shared, id: 'companies', label: 'Key moves writer', job: 'Turns kept radar signals that name a listed customer or competitor into key moves for the dashboard.', when: refreshOn ? `Monthly refresh, day ${ord(Number(rs.day))}` : 'Switched off', off: !refreshOn, prompt: pr('moves'), calls: c('companies'), href: `${CO}/strategy#refresh` },
    { ...shared, id: 'co-results', label: 'Results agent', job: 'Writes the quarterly results block of a listed company from its figures page and its results release, with what the quarter means for us. Sentences with numbers not in the sources are dropped.', when: ag.on ? `${dayList(ag.days)}, ${ag.perDay} companies a day` : 'Switched off', off: !ag.on,
      prompt: { href: `${CO}/results-agent`, version: 0, custom: false, text: 'Built-in prompt (worker/companies/results-agent.js): headline, recap, outlook, what it means for us and radar links from the figures and the release only, read the way the strategy team reads a quarter.' }, calls: c('co-results'), href: `${CO}/results-agent` },
    { ...shared, id: 'co-profile', label: 'Profile writer (site model)', job: 'Rewrites a company\'s posture, signal, headline and SWOT from the reports and moves already here. Figures and scores are never touched.', when: claude ? 'Off: the Claude task writes profiles' : `Monthly refresh, a few profiles per run`, off: claude, prompt: pr('profile'), calls: c('co-profile') },
    { ...shared, id: 'co-insights', label: 'Insights writer (site model)', job: 'Writes the 6 to 8 insights across moves and profiles shown on the dashboard.', when: claude ? 'Off: the Claude task writes insights' : 'Monthly refresh', off: claude, prompt: pr('insights'), calls: c('co-insights') },
    { id: 'claude-task', label: 'Claude analysis task', group, job: 'Reads new annual and quarterly reports on the web, then proposes updated profiles, SWOT and insights, and after each reporting season one quarter read-through per business unit. Its proposals are checked and applied by the site, and can be undone.', models: [], modelLabel: 'Claude, on your plan', tier: 'plan', editable: false,
      when: taskOn ? `Checks daily 06:37 UTC; works from day ${ord(Number(rs.day))} or when asked` : 'Switched off', off: !taskOn, prompt: pr('reports'), calls: null, href: `${CO}/analysis` },
  ];
  const lanes = [
    { title: 'Key moves', sub: 'Once a month, from the signals the radar already kept.', steps: [{ label: 'Kept signals', what: 'naming a listed company', href: '/admin/radar/signals' }, { agent: 'companies' }, { label: rs.co_refresh_auto === 'off' ? 'You approve' : 'Key moves', kind: rs.co_refresh_auto === 'off' ? 'you' : 'none', href: `${CO}/strategy#moves` }, { label: 'Dashboard', what: 'SWOT board, timeline', kind: 'out' }] },
    { title: 'Profiles and insights', sub: claude ? 'The Claude task reads reports on the web and proposes the changes.' : 'The site model rewrites from what is already here.', steps: [{ label: 'Reports and moves', what: 'since the last run' }, { agent: claude ? 'claude-task' : 'co-profile' }, ...(claude ? [] : [{ agent: 'co-insights' }]), { label: as.co_ai_auto === 'on' ? 'Proposals applied' : 'You approve', what: 'each can be undone', kind: as.co_ai_auto === 'on' ? 'none' : 'you', href: `${CO}/analysis` }, { label: 'Dashboard', what: 'matrix, heatmap, insights', kind: 'out' }] },
    { title: 'Quarterly results', sub: 'Spread over the month on the days the radar does not scout.', steps: [{ label: 'Figures page', what: 'read as a table, no AI' }, { agent: 'co-results' }, { label: ag.auto ? 'Results block' : 'You approve', kind: ag.auto ? 'none' : 'you', href: `${CO}/analysis` }, { label: 'Company pages', kind: 'out' }] },
  ];
  const cells = (ds, w) => DAYS.map((_, d) => (ds.includes(d) ? w : ''));
  const week = [
    { label: 'Results agent', tier: 'free', cells: cells(ag.on ? ag.days : [], `${ag.perDay} cos`), off: !ag.on },
    { label: 'Claude analysis task', tier: 'plan', cells: cells(taskOn ? [0, 1, 2, 3, 4, 5, 6] : [], 'Check'), off: !taskOn },
  ];
  const jobs = [
    { id: 'claude-task', label: 'Claude analysis task', what: 'A scheduled Claude session: checks daily, works once a month or when asked', runner: 'claude-task', when: 'Daily 06:37 UTC (13:37 Bangkok)', ai: 'plan', off: !taskOn },
    { id: 'co-refresh', label: 'Monthly refresh', what: 'Key moves from kept signals, run by the radar Cron', runner: 'cloudflare-cron', when: refreshOn ? `Day ${ord(Number(rs.day))} of each month` : 'Switched off', ai: 'free', off: !refreshOn },
    { id: 'co-results', label: 'Results agent', what: `${ag.perDay} companies a day, by the radar Cron`, runner: 'cloudflare-cron', when: dayList(ag.days), ai: 'free', off: !ag.on },
  ];
  return { agents, lanes, week, jobs, runner };
}

useRadarAdmin({ page, agents: { runner: 'workers-ai', cron: '8,38 * * * *', extra: companyAgents } });

export * from '../admin-kit/radar-admin.js';
export { agentsJson, agentsModelsSave, agentsPage } from '../admin-kit/radar-agents.js';
