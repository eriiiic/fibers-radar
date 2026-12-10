// The "Economic analysis" section of the admin: one menu across its pages, its own few styles, and the Setup page
// that draws how the work flows (where the data comes from, what writes what, when) and checks that it is set up.
import { card, checkRow, esc, kpi, needsYou, pill } from '../admin-kit/index.js';
import { num as setting, radarSettings } from '../admin-kit/radar-db.js';
import { page } from '../admin/ui.js';
import { analysisSettings, ensureAnalysis, nextTaskStart, taskDue } from './analysis.js';
import { nextRefresh, refreshSettings } from './refresh.js';
import { agentQueue, agentSettings, expectedQuarter } from './results-agent.js';
import { ensureResults, resultsStatus } from './results.js';
import { ensureStrategy } from './strategy.js';

export const CO = '/admin/companies';
const TABS = [
  ['setup', `${CO}/setup`, 'Setup and workflows'],
  ['list', CO, 'Companies'],
  ['strategy', `${CO}/strategy`, 'Dashboard data'],
  ['analysis', `${CO}/analysis`, 'Automatic analysis'],
  ['agent', `${CO}/results-agent`, 'Results agent'],
];

/** Counts the section's pages show: what is tracked and what waits for a person. */
export async function sectionCounts(db) {
  const one = async (sql) => Number((await db.prepare(sql).first().catch(() => null))?.c ?? 0);
  return {
    companies: await one(`SELECT COUNT(*) AS c FROM co_companies WHERE active = 1`),
    listed: await one(`SELECT COUNT(*) AS c FROM co_companies WHERE active = 1 AND listed = 1`),
    profiles: await one(`SELECT COUNT(*) AS c FROM co_profiles`),
    results: await one(`SELECT COUNT(DISTINCT company_id) AS c FROM co_results`),
    moves: await one(`SELECT COUNT(*) AS c FROM co_moves WHERE status = 'live'`),
    movesWaiting: await one(`SELECT COUNT(*) AS c FROM co_moves WHERE status = 'proposed'`),
    proposals: await one(`SELECT COUNT(*) AS c FROM co_proposals WHERE status = 'proposed'`),
    reports: await one(`SELECT COUNT(*) AS c FROM co_reports`),
  };
}

/** The section menu, shown at the top of each of its pages; counts mark what waits for approval. */
export function coTabs(active, n = {}) {
  const dot = (k) => ({ strategy: n.movesWaiting, analysis: n.proposals }[k] ? ` <span class="co-nb" title="Waiting for your approval">${{ strategy: n.movesWaiting, analysis: n.proposals }[k]}</span>` : '');
  return `<nav class="co-tabs" aria-label="Economic analysis">${TABS.map(([k, h, l]) => `<a href="${h}"${k === active ? ' class="on" aria-current="page"' : ''}>${esc(l)}${dot(k)}</a>`).join('')}<a class="co-tabs__ext" href="/companies" target="_blank" rel="noopener">Open the public page</a></nav>`;
}

/** Styles for the section: the menu, the workflow drawing, the week and the summary strip. Tokens from the admin kit. */
export const CO_HEAD = `<style>
.co-tabs{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin:0 0 16px;padding:4px;background:var(--chip);border-radius:10px}
.co-tabs a{padding:6px 12px;border-radius:7px;color:var(--ink-2);font-size:13px;font-weight:600;text-decoration:none;white-space:nowrap}
.co-tabs a:hover{color:var(--ink);background:color-mix(in srgb,var(--card) 60%,transparent)}
.co-tabs a.on{background:var(--card);color:var(--ink);box-shadow:0 0 0 1px var(--line-2)}
.co-tabs a:focus-visible{outline:2px solid var(--blue);outline-offset:1px}
.co-tabs__ext{margin-left:auto;font-weight:500!important}
.co-nb{display:inline-block;min-width:18px;padding:0 5px;border-radius:9px;background:var(--amber);color:#fff;font-size:11px;line-height:18px;text-align:center}
.co-sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:0 0 16px}
.co-flow{display:grid;gap:14px}
.co-lane{border-radius:10px;padding:12px 14px;background:var(--sunk)}
.co-lane h3{margin:0 0 2px;font-size:14px}
.co-lane>p{margin:0 0 10px;font-size:12.5px}
.co-steps{list-style:none;margin:0;padding:0;display:flex;flex-wrap:nowrap;align-items:stretch;gap:0}
.co-step{position:relative;flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:3px;padding:10px 12px;margin:0 22px 8px 0;border-radius:8px;background:var(--card);box-shadow:0 0 0 1px var(--line)}
.co-step:last-child{margin-right:0}
.co-step:not(:last-child)::after{content:'';position:absolute;right:-17px;top:50%;width:12px;height:12px;margin-top:-6px;background:var(--muted);clip-path:polygon(0 15%,60% 50%,0 85%)}
.co-step b{font-size:13px}
.co-step span{font-size:12px;color:var(--muted)}
.co-step a{font-size:12px;margin-top:auto}
.co-step.is-off{opacity:.6}
.co-step.is-ai{background:color-mix(in srgb,var(--violet-50) 80%,var(--card));box-shadow:0 0 0 1px color-mix(in srgb,var(--violet) 30%,transparent)}
.co-step.is-out{background:color-mix(in srgb,var(--green-50) 80%,var(--card));box-shadow:0 0 0 1px color-mix(in srgb,var(--green) 30%,transparent)}
.co-step.is-you{background:color-mix(in srgb,var(--amber-50) 80%,var(--card));box-shadow:0 0 0 1px color-mix(in srgb,var(--amber) 35%,transparent)}
.co-key{display:flex;flex-wrap:wrap;gap:6px 16px;margin:10px 0 0;font-size:12px;color:var(--muted)}
.co-key i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:5px;vertical-align:-2px;box-shadow:0 0 0 1px var(--line-2)}
.co-week{width:100%;border-collapse:separate;border-spacing:3px;font-size:12.5px}
.co-week th{font-weight:600;color:var(--muted);text-align:left;padding:2px 6px}
.co-week thead th{text-align:center}
.co-week td{height:30px;border-radius:6px;background:var(--sunk);text-align:center;font-weight:600;font-size:11.5px}
.co-week td.on-radar{background:color-mix(in srgb,var(--blue) 22%,var(--card));color:var(--ink)}
.co-week td.on-res{background:color-mix(in srgb,var(--green) 24%,var(--card));color:var(--ink)}
.co-week td.on-claude{background:color-mix(in srgb,var(--violet) 22%,var(--card));color:var(--ink)}
.co-week td.is-today{box-shadow:inset 0 0 0 2px var(--ink)}
.co-where{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}
.co-where a{display:block;padding:10px 12px;border-radius:8px;background:var(--sunk);text-decoration:none;color:var(--ink)}
.co-where a:hover{box-shadow:0 0 0 1px var(--line-2)}
.co-where b{display:block;font-size:13px}
.co-where span{font-size:12px;color:var(--muted)}
.co-find{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px}
.co-find input[type=search]{flex:1 1 220px;max-width:360px}
.co-clamp{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;max-width:420px}
details.co-fold{margin:0 0 16px}
details.co-fold>summary{cursor:pointer;list-style:none;display:flex;align-items:center;gap:8px;padding:12px 16px;border-radius:10px;background:var(--card);box-shadow:0 0 0 1px var(--line);font-weight:600;font-size:14px}
details.co-fold>summary::-webkit-details-marker{display:none}
details.co-fold>summary::before{content:'';width:8px;height:8px;border-right:2px solid var(--muted);border-bottom:2px solid var(--muted);transform:rotate(-45deg);transition:transform .15s}
details.co-fold[open]>summary::before{transform:rotate(45deg)}
details.co-fold>summary span{font-weight:400;font-size:12.5px;color:var(--muted)}
details.co-fold[open]>summary{margin-bottom:10px}
.co-jump{display:flex;flex-wrap:wrap;gap:6px 14px;margin:0 0 14px;font-size:13px}
@media (max-width:900px){.co-steps{flex-direction:column}.co-step{margin-right:0;margin-bottom:22px}.co-step:last-child{margin-bottom:0}.co-step:not(:last-child)::after{right:auto;left:50%;top:auto;bottom:-18px;margin:0 0 0 -6px;transform:rotate(90deg)}}
@media (max-width:640px){.co-tabs__ext{margin-left:0}}
</style>`;

/** The section's page: its menu above the body, its styles in the head. */
// The side menu carries these pages (worker/admin/ui.js, with the counts as badges), so no second menu on top of them.
export const coPage = (v, active, n, o) => page(v, { ...o, head: CO_HEAD + (o.head ?? ''), body: o.body, crumbs: o.crumbs ?? [[active === 'setup' ? 'Setup and tuning' : 'Companies and news', active === 'setup' ? '/admin/radar/guide' : CO]] });

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const step = (title, what, o = {}) => `<li class="co-step${o.cls ? ` ${o.cls}` : ''}"><b>${title}</b><span>${what}</span>${o.state ? `<span>${o.state}</span>` : ''}${o.href ? `<a href="${o.href}">${o.link ?? 'Settings'}</a>` : ''}</li>`;
const onOff = (on) => pill(on ? 'On' : 'Off', on ? 'ok' : 'mid');

/** /admin/companies/setup: how the work flows, when it runs, and whether it is set up. */
export async function setupPage(env, url, v, badges) {
  const db = env.DB;
  await ensureStrategy(db); await ensureResults(db); await ensureAnalysis(db);
  const n = await sectionCounts(db);
  const rs = await refreshSettings(db);
  const as = await analysisSettings(db);
  const ag = await agentSettings(db);
  const radar = await radarSettings(db);
  const queue = await agentQueue(db, ag);
  const status = await resultsStatus(db);
  const complete = [...status.values()].filter((x) => x.complete).length;
  const noPage = queue.filter((q) => !q.url).length;
  const claude = as.co_engine === 'claude';
  const taskOn = claude && as.co_ai_task !== 'off';
  const refreshOn = rs.co_refresh !== 'off';
  const budget = Number(setting(radar, 'daily_neurons')) || 0;
  const nextR = nextRefresh(rs);
  const radarDays = ag.radarDays;

  const sum = `<div class="co-sum">${kpi('Companies tracked', n.companies, `${n.listed} listed`)}${kpi('Strategic profiles', n.profiles, 'matrix, heatmap, SWOT')}${kpi('Quarterly results', n.results, `${complete} complete`)}${kpi('Key moves', n.moves, n.movesWaiting ? `${n.movesWaiting} waiting` : 'none waiting')}${kpi('Proposals waiting', n.proposals, as.co_ai_auto === 'on' ? 'published at once' : 'need your approval', n.proposals ? 'warn' : '')}</div>`;

  const needs = needsYou([
    { count: n.proposals, text: 'analysis proposals wait for your approval', href: `${CO}/analysis`, action: 'Review' },
    { count: n.movesWaiting, text: 'key moves from the monthly refresh wait for your approval', href: `${CO}/strategy#moves`, action: 'Review' },
  ]);

  const flow = `<div class="co-flow">
<div class="co-lane"><h3>Key moves, every month</h3><p class="muted">What customers and competitors did, from the news the radar already kept.</p><ol class="co-steps">
${step('Radar scouts the news', `${radarDays.length ? radarDays.map((d) => DAYS[d]).join(', ') : 'every day'}, inside ${budget ? `${budget.toLocaleString('en-US')} neurons a day` : 'the daily budget'}`, { href: '/admin/radar/settings', link: 'Radar settings' })}
${step('Kept signals', 'the analyst keeps the signals that matter; some name a listed company', { href: '/admin/radar/signals', link: 'Signals' })}
${step('Monthly refresh', `${refreshOn ? `day ${rs.day} of the month, next ${esc(nextR ?? '')}` : 'switched off'}`, { cls: `is-ai${refreshOn ? '' : ' is-off'}`, state: onOff(refreshOn), href: `${CO}/strategy#refresh` })}
${step('Key moves', `${n.moves} live${rs.co_refresh_auto === 'off' ? ', new ones wait for approval' : ', shown at once'}`, { cls: rs.co_refresh_auto === 'off' ? 'is-you' : '', href: `${CO}/strategy#moves`, link: 'Moves' })}
${step('Dashboard and radar', `SWOT board, timeline; high-impact moves${rs.co_refresh_feed === 'off' ? ' stay here' : ' go to the radar queue'}`, { cls: 'is-out', href: '/companies?tab=moves', link: 'Public page' })}
</ol></div>
<div class="co-lane"><h3>Profiles, SWOT and insights</h3><p class="muted">${claude ? 'The Claude task reads new reports on the web, then rewrites what changed.' : 'The site\'s own free model rewrites profiles from the reports and moves already here.'}</p><ol class="co-steps">
${step(claude ? 'Claude task starts' : 'Site model', claude ? `once a day at ${esc(nextTaskStart().toISOString().slice(11, 16))} UTC; works from day ${rs.day} or when asked` : 'at the monthly refresh, a few profiles per Cron tick', { cls: `is-ai${claude && !taskOn ? ' is-off' : ''}`, state: claude ? onOff(taskOn) : '', href: `${CO}/analysis` })}
${claude ? step('New reports', as.co_ai_reports === 'off' ? 'switched off' : 'annual and quarterly reports since the last one read', { cls: `is-ai${as.co_ai_reports === 'off' ? ' is-off' : ''}`, href: '/admin/radar/agents?agent=claude-task&p=co:reports', link: 'Prompt' }) : ''}
${step('Profile and SWOT', as.co_ai_profiles === 'off' ? 'switched off' : 'posture, signal, headline, SWOT; figures and scores are never touched', { cls: `is-ai${as.co_ai_profiles === 'off' ? ' is-off' : ''}`, href: '/admin/radar/agents?agent=co-profile', link: 'Prompt' })}
${step('What it adds up to', as.co_ai_insights === 'off' ? 'switched off' : '6 to 8 insights across moves and profiles', { cls: `is-ai${as.co_ai_insights === 'off' ? ' is-off' : ''}`, href: '/admin/radar/agents?agent=co-insights', link: 'Prompt' })}
${step('Proposals', as.co_ai_auto === 'on' ? 'published at once, each can be undone' : 'wait for your approval', { cls: as.co_ai_auto === 'on' ? '' : 'is-you', state: n.proposals ? pill(`${n.proposals} waiting`, 'warn') : '', href: `${CO}/analysis`, link: 'Review' })}
${step('Dashboard', 'matrix, heatmap, SWOT panel, insights', { cls: 'is-out', href: '/companies', link: 'Public page' })}
</ol></div>
<div class="co-lane"><h3>Quarterly results, spread over the month</h3><p class="muted">Keeps each listed company's results block current, on Cloudflare alone.</p><ol class="co-steps">
${step('Due', `${queue.filter((q) => q.due).length} companies due for ${esc(expectedQuarter(new Date(), ag.lag))}`, { href: `${CO}/results-agent`, link: 'Queue' })}
${step('Figures', `stockanalysis.com page, no AI${noPage ? `; ${noPage} without a page are skipped` : ''}`, {})}
${step('Release', 'a radar item first, else the news', {})}
${step('Results agent writes', ag.on ? `${ag.days.map((d) => DAYS[d]).join(', ') || 'no day'}, ${ag.perDay} a day, one Workers AI call each` : 'switched off', { cls: `is-ai${ag.on ? '' : ' is-off'}`, state: onOff(ag.on), href: `${CO}/results-agent` })}
${step('Results block', ag.auto ? 'published at once, undo on the analysis page' : 'waits for your approval', { cls: ag.auto ? '' : 'is-you', href: `${CO}/analysis`, link: 'Proposals' })}
${step('Company pages', `${complete} of ${n.results} complete`, { cls: 'is-out', href: '/companies?tab=companies', link: 'Public page' })}
</ol></div>
</div><p class="co-key"><span><i style="background:var(--sunk)"></i>Data</span><span><i style="background:var(--violet-50)"></i>AI writes</span><span><i style="background:var(--amber-50)"></i>You approve</span><span><i style="background:var(--green-50)"></i>Shown on the site</span></p>`;

  const today = new Date().getUTCDay();
  const row = (label, cls, on, word) => `<tr><th scope="row">${label}</th>${DAYS.map((_, d) => `<td class="${on(d) ? cls : ''}${d === today ? ' is-today' : ''}">${on(d) ? word : ''}</td>`).join('')}</tr>`;
  const week = `<div class="scroll"><table class="co-week"><thead><tr><th></th>${DAYS.map((d, i) => `<th scope="col">${d}${i === today ? ' (today)' : ''}</th>`).join('')}</tr></thead><tbody>
${row('Radar scouting', 'on-radar', (d) => !radarDays.length || radarDays.includes(d), 'Radar')}
${row('Results agent', 'on-res', (d) => ag.on && ag.days.includes(d), `${ag.perDay} cos`)}
${row('Claude task', 'on-claude', () => taskOn, 'Checks')}
</tbody></table></div><p class="muted" style="margin:8px 0 0;font-size:12.5px">The radar and the results agent take turns, so they never share one day's ${budget ? budget.toLocaleString('en-US') : ''} neurons. The monthly refresh runs once, on day ${rs.day}${refreshOn ? '' : ' (switched off)'}. The Claude task runs on the Claude plan, not on neurons.</p>`;

  const hasAI = Boolean(env.AI);
  const overlap = ag.on && ag.days.some((d) => radarDays.includes(d));
  const lastTask = as.taskLast?.at;
  const stale = lastTask && Date.now() - Date.parse(lastTask) > 40 * 864e5;
  const checks = `<ul class="checks">
${checkRow(hasAI ? 'on' : 'bad', 'Workers AI', hasAI ? 'Connected: the refresh, the site model and the results agent can write.' : 'Not connected: nothing can be written by the site.', 'Bind Workers AI as <b>AI</b> in wrangler.jsonc and deploy.')}
${checkRow(budget ? 'on' : 'preview', 'Daily neuron budget', budget ? `${budget.toLocaleString('en-US')} neurons a day, shared with the radar (the free allowance is 10,000 across the account).` : 'No cap set.', 'Set it under <a href="/admin/radar/settings">Radar settings</a>.')}
${checkRow(overlap ? 'preview' : 'on', 'Turns with the radar', overlap ? `The results agent shares ${ag.days.filter((d) => radarDays.includes(d)).map((d) => DAYS[d]).join(', ')} with radar scouting.` : 'The results agent and the radar never run on the same day.', `Change the days on the <a href="${CO}/results-agent">results agent page</a>.`)}
${checkRow(refreshOn ? 'on' : 'preview', 'Monthly refresh', refreshOn ? `On, day ${rs.day}. ${rs.last ? `Last run ${esc(String(rs.last.at).slice(0, 10))}: ${rs.last.added} moves added.` : 'Not run yet.'}` : 'Off: no new key moves.', `Switch it on under <a href="${CO}/strategy#refresh">Dashboard data</a>.`)}
${checkRow(claude ? (taskOn ? (stale ? 'preview' : 'on') : 'preview') : 'on', 'Who writes the analysis', claude ? (taskOn ? `The Claude task${lastTask ? `, last run ${esc(String(lastTask).slice(0, 10))}` : ', not run yet'}.${taskDue(as, rs.day) ? ' Work is waiting for its next start.' : ''}` : 'The Claude task is switched off: profiles and reports are not updated.') : 'The site\'s own free model (it cannot read new reports).', `Choose on the <a href="${CO}/analysis">Automatic analysis</a> page.`)}
${checkRow(ag.on ? 'on' : 'preview', 'Results agent', ag.on ? `On: ${ag.perDay} a day on ${ag.days.map((d) => DAYS[d]).join(', ') || 'no day'}.` : 'Off: quarterly results are not kept up to date.', `Switch it on on the <a href="${CO}/results-agent">results agent page</a>.`)}
${checkRow(noPage ? 'preview' : 'on', 'Figures pages', noPage ? `${noPage} listed ${noPage === 1 ? 'company has' : 'companies have'} no stockanalysis.com address in its results sources.` : 'Every listed company has a figures page.', 'Add the address to the company\'s results sources (JSON on its edit page).')}
</ul>`;

  const where = `<div class="co-where">
<a href="${CO}"><b>Companies</b><span>Add or edit a company, its reports, results, profile and moves; the readings per unit</span></a>
<a href="${CO}/strategy"><b>Moves and insights</b><span>Key moves waiting for you, the insights, our own profile, the monthly refresh</span></a>
<a href="${CO}/analysis"><b>Analysis proposals</b><span>Profile and insight changes to publish or undo; who writes them, the prompts</span></a>
<a href="${CO}/results-agent"><b>Quarterly results</b><span>Days, companies a day, the month's calendar, its queue and log</span></a>
<a href="/admin/radar/settings"><b>Radar settings</b><span>The daily neuron budget and the radar's scouting days</span></a>
<a href="/admin/radar/runs"><b>Model calls</b><span>Every AI call, its cost in neurons and its result</span></a>
</div>`;

  const body = `${sum}${needs}${card('How the work flows', flow, { sub: 'Three pipelines feed the Customers and competitors pages. Each box links to where it is set.' })}${card('The week', week, { sub: 'Who uses the day\'s AI allowance, by weekday (UTC).' })}${card('Setup checklist', checks, { sub: 'Green is ready. Amber works but is worth a look.' })}${card('Where to change what', where)}`;
  return coPage(v, 'setup', n, { title: 'Company scouting setup', sub: 'Customers and competitors: where the data comes from, what writes it and when.', body, badges, periodic: false });
}
