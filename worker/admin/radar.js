// The radar admin pages live in the shared admin kit (admin-kit/radar-admin.js), with this site's words in SITE.admin
// (radar/defaults.js). This file gives them the site's page shell, and tells the AI agents page (/admin/radar/agents)
// about the agents of the Economic analysis section (worker/companies/), whose prompts are versioned like the radar's
// (drafts, Compare, test on a sample, change log) on the same agent pages.
import { menuGroups, page } from './ui.js';
import { SITE_JOBS, siteRunning, siteSchedule } from './activity.js';
import { siteGuide } from './guide.js';
import { useRadarAdmin } from '../admin-kit/radar-admin.js';
import { DAYS } from '../admin-kit/agents.js';
import { num, prompts, radarSettings } from '../admin-kit/radar-db.js';
import { registerPrompts } from '../admin-kit/radar-prompts.js';
import { ANALYSIS_PROMPTS, ANALYSIS_ROLES, ANALYSIS_SCHEMAS, REPLY_ROOM, analysisSettings, ensureAnalysis, insightsSample, modelSetup, modelsFor, profileSample, promptFor, systemFor, writeBrief, WRITER_MODELS } from '../companies/analysis.js';
import { movesSample, refreshSettings } from '../companies/refresh.js';
import { AGENT_PROMPT, SCHEMA as RESULTS_SCHEMA, agentSettings, resultsSample } from '../companies/results-agent.js';

// The Economic analysis prompts, kept as co_prompt:<role> / co_prompt_v:<role>, history role co:<role>.
const charterOf = async (db) => (await prompts(db, await radarSettings(db))).charter;
const LOCKED = ['The radar\'s editorial charter, before this text', 'The list of fields and "Reply with JSON only", after it', 'The answer format (JSON schema), sent with the call'];
const site = (role, callRole, o) => ({
  label: ANALYSIS_ROLES[role].label, builtIn: ANALYSIS_PROMPTS[role], key: `co_prompt:${role}`, vkey: `co_prompt_v:${role}`, callRole, locked: LOCKED,
  system: async (text, db) => systemFor(role, text, await charterOf(db)), models: async (db) => (await modelSetup(db, role)).models, budget: async (db) => (await modelSetup(db, role)).budget,
  schema: ANALYSIS_SCHEMAS[role], after: (db) => writeBrief(db), ...o,
});
const NO_SAMPLE = 'This prompt is run by the Claude analysis task, which reads reports on the web, so it cannot be tried from here. A version put in use reaches the task\'s brief at once.';
const claudeTask = (role) => ({ label: ANALYSIS_ROLES[role].label, builtIn: ANALYSIS_PROMPTS[role], key: `co_prompt:${role}`, vkey: `co_prompt_v:${role}`, callRole: 'claude-task', noSample: NO_SAMPLE, after: (db) => writeBrief(db), locked: ['The radar\'s editorial charter, before this text', 'The list of fields, after it'] });
registerPrompts({
  'co:moves': site('moves', 'companies', { maxTokens: REPLY_ROOM.moves, sample: movesSample, sampleNote: 'The input is built from the latest kept signals that name a listed company, as the monthly refresh builds it; change it as you like.' }),
  'co:profile': site('profile', 'co-profile', { maxTokens: REPLY_ROOM.profile, sample: profileSample, sampleNote: 'The input is the latest profile with its reports and moves, as a run builds it; change it as you like.' }),
  'co:insights': site('insights', 'co-insights', { maxTokens: REPLY_ROOM.insights, sample: insightsSample, sampleNote: 'The input is today\'s profiles, key moves and market figures, as a run builds it; change it as you like.' }),
  'co:results': { label: 'Results agent', builtIn: AGENT_PROMPT, key: 'co_prompt:results', vkey: 'co_prompt_v:results', callRole: 'co-results', schema: RESULTS_SCHEMA, maxTokens: 1700,
    system: (text) => text, models: async (db) => (await modelSetup(db, 'moves')).models, budget: async (db) => num(await radarSettings(db), 'daily_neurons'),
    sample: resultsSample, sampleNote: 'The input is the latest stored results block (figures and the outlook said before), without a release: paste one to try that part.',
    locked: ['The figures, the earlier outlook and the release found, as the input', 'The answer format (JSON schema), sent with the call', 'After the call, code drops sentences whose numbers are not in the sources'] },
  'co:reports': claudeTask('reports'),
  'co:quarter': claudeTask('quarter'),
});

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
  const pr = (role, agent) => { const x = promptFor(as, role); return { href: `/admin/radar/agents?agent=${agent}`, version: x.version, custom: x.custom, text: x.text }; };
  const resV = Number(as['co_prompt_v:results'] ?? 0);
  const c = (role) => calls[role] ?? { n: 0, ok: 0, neurons: 0, last: null };
  const group = 'Companies and news';
  const shared = { group, models, defaults: p.models.analyst, key: 'co_models', editable: true, tier: 'free' };
  // The profile and insights writers have their own models (picked by a test on live inputs), set on their own pages.
  const writer = (role) => ({ models: modelsFor(as, role, p.models.analyst), defaults: WRITER_MODELS[role], key: `co_models:${role}` });
  const agents = [
    { ...shared, id: 'companies', label: 'Key moves writer', job: 'Turns kept radar signals that name a listed customer or competitor into key moves for the dashboard.', when: refreshOn ? `Monthly refresh, day ${ord(Number(rs.day))}` : 'Switched off', off: !refreshOn, prompt: pr('moves', 'companies'), promptRoles: ['co:moves'], calls: c('companies'), href: `${CO}/strategy#refresh` },
    { ...shared, id: 'co-results', label: 'Results agent', job: 'Writes the quarterly results block of a listed company from its figures page and its results release, with what the quarter means for us. Sentences with numbers not in the sources are dropped.', when: ag.on ? `${dayList(ag.days)}, ${ag.perDay} companies a day` : 'Switched off', off: !ag.on,
      prompt: { href: '/admin/radar/agents?agent=co-results', version: resV, custom: Boolean(as['co_prompt:results']), text: as['co_prompt:results'] || AGENT_PROMPT }, promptRoles: ['co:results'], calls: c('co-results'), href: `${CO}/results-agent` },
    { ...shared, ...writer('profile'), id: 'co-profile', label: 'Profile writer (site model)', job: 'Rewrites a company\'s posture, signal, headline and SWOT from the reports and moves already here. Figures and scores are never touched.', when: claude ? 'Off: the Claude task writes profiles' : `Monthly refresh, a few profiles per run`, off: claude, prompt: pr('profile', 'co-profile'), promptRoles: ['co:profile'], calls: c('co-profile') },
    { ...shared, ...writer('insights'), id: 'co-insights', label: 'Insights writer (site model)', job: 'Writes the 6 to 8 insights across moves and profiles shown on the dashboard.', when: claude ? 'Off: the Claude task writes insights' : 'Monthly refresh', off: claude, prompt: pr('insights', 'co-insights'), promptRoles: ['co:insights'], calls: c('co-insights') },
    { id: 'claude-task', label: 'Claude analysis task', group, job: 'Reads new annual and quarterly reports on the web, then proposes updated profiles, SWOT and insights, and after each reporting season one quarter read-through per business unit. Its proposals are checked and applied by the site, and can be undone.', models: [], modelLabel: 'Claude, on your plan', tier: 'plan', editable: false,
      when: taskOn ? `Checks daily 06:37 UTC; works from day ${ord(Number(rs.day))} or when asked` : 'Switched off', off: !taskOn, prompt: pr('reports', 'claude-task'), promptRoles: ['co:reports', 'co:quarter'], calls: null, href: `${CO}/analysis` },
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

useRadarAdmin({
  page, agents: { runner: 'workers-ai', cron: '8,38 * * * *', extra: companyAgents },
  activity: { jobs: SITE_JOBS, schedule: siteSchedule, running: siteRunning }, guide: siteGuide(menuGroups),
});

export * from '../admin-kit/radar-admin.js';
export { agentsJson, agentsModelsSave, agentsPage } from '../admin-kit/radar-agents.js';
