// /admin/companies/analysis: the automatic analysis of customers and competitors. Who writes it, when, with which
// prompts (edited on each agent's page, /admin/radar/agents?agent=...), and what it proposed.
import { card, empty, esc, notice, pill, redirect, tbl } from '../admin-kit/index.js';
import { setRadarSetting } from '../admin-kit/radar-db.js';
import { draftCounts, saveDraft } from '../admin-kit/radar-prompts.js';
import { coPage, sectionCounts } from './admin-nav.js';
import { ANALYSIS_PROMPTS, ANALYSIS_ROLES, analysisSettings, analysisTick, applyProposal, dismissProposal, ensureAnalysis, listProposals, nextTaskStart, openRun, promptFor, runProgress, staleProfiles, taskDue, undoProposal } from './analysis.js';
import { nextRefresh, refreshCompanies, refreshSettings } from './refresh.js';
import { POSTURES, SIGNALS } from './strategy.js';

const HERE = '/admin/companies/analysis';
const form = async (req) => (await req.formData().catch(() => null)) ?? new FormData();
const back = (m, hash = '') => redirect(`${HERE}?msg=${encodeURIComponent(m)}${hash}`);
const f = (label, input, hint = '') => `<div class="field"><label>${label}${hint ? ` <span class="hint">${hint}</span>` : ''}</label>${input}</div>`;
const opts = (map, cur) => Object.entries(map).map(([k, l]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
const when = (t) => (t ? `${esc(String(t).slice(0, 16).replace('T', ' '))} UTC` : '');
/** The agent page that holds one Economic analysis prompt (the Claude task holds two: ?p= picks one). */
export const agentHref = (role, agent) => `/admin/radar/agents?agent=${agent}${agent === 'claude-task' ? `&p=co:${role}` : ''}`;
const KIND = { profile: 'Profile and SWOT', insights: 'What it adds up to', report: 'New report', move: 'Key move', results: 'Quarterly results' };
const BY = { claude: 'Claude task', analysis: 'Site model', agent: 'Results agent' };

function show(p) {
  const d = p.data ?? {};
  const li = (a) => (Array.isArray(a) && a.length ? `<ul style="margin:.2rem 0 .4rem 1.1rem;padding:0">${a.map((x) => `<li>${esc(typeof x === 'string' ? x : `${x.what}: ${x.value}`)}</li>`).join('')}</ul>` : '');
  if (p.kind === 'profile') return `<div><strong>${esc(d.headline ?? '')}</strong></div><div class="muted" style="font-size:12px">${esc(POSTURES[d.posture] ?? '')}${d.signal ? `, ${esc(SIGNALS[d.signal])} for us` : ''}${p.before?.headline && p.before.headline !== d.headline ? `. Was: ${esc(p.before.headline)}` : ''}</div>
<details style="font-size:12.5px"><summary>SWOT</summary>${['strengths', 'weaknesses', 'opportunities', 'threats'].map((k) => `<div><em>${k[0].toUpperCase()}${k.slice(1)}</em>${li(d[k]) || ' –'}</div>`).join('')}</details>`;
  if (p.kind === 'insights') return `<details style="font-size:12.5px"><summary>${(d.insights ?? []).length} insights</summary>${(d.insights ?? []).map((i) => `<p style="margin:.3rem 0"><strong>${esc(i.title)}</strong>${i.unit ? ` (${esc(i.unit)})` : ''}<br>${esc(i.text)}</p>`).join('')}</details>`;
  if (p.kind === 'results') return `<div><strong>${esc(d.period ?? '')}</strong>: ${esc(d.headline ?? '')}</div><div class="muted" style="font-size:12px">${(d.recap ?? []).length} recap points, ${(d.outlook ?? []).length} outlook points${d.published ? `, released ${esc(d.published)}` : ''}</div>`;
  if (p.kind === 'report') return `<div><strong>${esc(d.kind === 'annual' ? 'Annual report' : 'Quarterly results')}, ${esc(d.period ?? '')}</strong>${d.url ? ` <a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">source</a>` : ''}</div><details style="font-size:12.5px"><summary>Figures and reading</summary>${li(d.figures)}${li(d.takeaways)}${d.outlook ? `<p>${esc(d.outlook)}</p>` : ''}</details>`;
  return `<div><strong>${esc(d.title ?? '')}</strong></div><div class="muted" style="font-size:12px">${esc(d.means ?? '')}${d.url ? ` <a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">source</a>` : ''}</div>`;
}
const act = (id, what, label, cls = '') => `<form method="post" action="${HERE}/proposal" class="inline"><input type="hidden" name="id" value="${id}"><input type="hidden" name="do" value="${what}"><button class="sm ${cls}" type="submit">${label}</button></form> `;
const row = (p, buttons) => `<tr><td class="nowrap">${pill(esc(KIND[p.kind] ?? p.kind), 'info')}<div class="muted" style="font-size:12px">${esc(BY[p.added_by] ?? p.added_by ?? '')}<br>${when(p.created_at)}</div></td>
<td>${p.company ? `<div><a href="/companies/${esc(p.company)}" target="_blank" rel="noopener">${esc(p.company)}</a></div>` : ''}${show(p)}${p.why ? `<div class="muted" style="font-size:12px;max-width:560px">Why: ${esc(p.why)}</div>` : ''}${p.note ? `<div class="muted" style="font-size:12px">${esc(p.note)}</div>` : ''}</td><td class="nowrap">${buttons}</td></tr>`;

const MARK = { done: '✓', now: '●', todo: '○' };
function progressInner(p) {
  if (!p.active) return '';
  return `<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px"><strong>Run in progress</strong><progress max="100" value="${p.pct}" style="flex:1;height:10px;accent-color:var(--blue,#1f4fd8)"></progress><span class="muted">${p.pct}%</span></div>
<ol style="list-style:none;margin:0;padding:0;display:grid;gap:3px;font-size:13px">${p.steps.map((x) => `<li${x.state === 'todo' ? ' class="muted"' : ''}><span role="img" aria-label="${x.state === 'done' ? 'Done' : x.state === 'now' ? 'In progress' : 'Not started'}" style="display:inline-block;width:1.3em${x.state === 'now' ? ';color:var(--blue,#1f4fd8)' : ''}">${MARK[x.state]}</span>${x.state === 'now' ? `<strong>${esc(x.label)}</strong>` : esc(x.label)}${x.note ? ` <span class="muted">${esc(x.note)}</span>` : ''}</li>`).join('')}</ol>`;
}
// The address is in an href so that the dashboard, when it shows this admin, points it at itself like any other link.
const progressBox = (p) => `<div id="co-progress" class="note" aria-live="polite" style="margin-bottom:12px${p.active ? '' : ';display:none'}">${progressInner(p)}</div><a id="co-progress-src" href="${HERE}/progress" hidden></a>
<script>(function(){var box=document.getElementById('co-progress'),src=document.getElementById('co-progress-src');if(!box||!src)return;var was=${p.active ? 'true' : 'false'};
function tick(){fetch(src.getAttribute('href'),{credentials:'same-origin',headers:{accept:'application/json'}}).then(function(r){return r.json()}).then(function(d){if(d.active){box.style.display='';box.innerHTML=d.html;was=true}else if(was){location.reload();return}setTimeout(tick,was?5000:30000)}).catch(function(){setTimeout(tick,30000)})}
setTimeout(tick,was?5000:30000)})();</script>`;

export async function analysisPage(env, url, v, badges) {
  const db = env.DB;
  await ensureAnalysis(db);
  const s = await analysisSettings(db);
  const rs = await refreshSettings(db);
  const claude = s.co_engine === 'claude';
  const sw = (name, label, hint) => f(label, `<select name="${name}">${opts({ on: 'On', off: 'Off' }, s[name] === 'off' ? 'off' : 'on')}</select>`, hint);
  const due = taskDue(s, rs.day);
  const tl = s.taskLast;
  const state = claude
    ? `${s.co_ai_task === 'off' ? 'The Claude task is switched off.' : due ? `The Claude task has work waiting${s.co_ai_request === 'on' ? ' (asked for by hand)' : ''}: it does it at its next daily start, ${when(nextTaskStart().toISOString())}.` : `The Claude task has done ${esc(s.co_ai_month ?? 'no month yet')}. It starts once a day, and works once a month (from day ${rs.day}) or when you ask for a run.`}${tl ? ` Last run ${when(tl.at)}: ${esc(String(tl.summary ?? '').slice(0, 300))}` : ''}`
    : s.run ? `A run is open since ${when(s.run.at)}: ${s.run.queue.length} of ${s.run.total} profiles left${s.run.insights ? ', then the insights' : ''}. It goes on at every Cron tick.${(s.run.notes ?? []).length ? ` ${esc(s.run.notes.at(-1))}` : ''}`
      : s.last ? `Last run ended ${when(s.last.ended)}: ${s.last.done} profiles read, ${s.last.proposed} proposals, ${s.last.applied} applied.${(s.last.notes ?? []).length ? ` ${esc(s.last.notes.at(-1))}` : ''}` : 'No run yet.';
  const stale = claude ? [] : await staleProfiles(db);
  const next = nextRefresh(rs);
  const prog = await runProgress(db);
  const settings = card('How it runs', `<p style="margin-top:0">${state}</p><p class="muted">Key moves come from the radar's kept signals at the monthly refresh (${next ? `next: ${esc(next)}` : 'switched off'}; day and switches on <a href="/admin/companies/strategy">the dashboard page</a>).${stale.length ? ` Profiles older than their newest report or move: ${stale.map((c) => esc(c.name)).join(', ')}.` : ''}</p>
<form method="post" action="${HERE}/settings"><div class="form2">
${f('Who writes profiles, insights and reports', `<select name="co_engine">${opts({ claude: 'Claude task (on the Claude plan, reads the web)', site: 'The site\'s own free model on Workers AI (no web, no new reports)' }, s.co_engine)}</select>`, 'the key moves are always worded by the site')}
${sw('co_ai_task', 'Claude task', 'Off: the task starts, sees this and stops')}
${sw('co_ai_reports', 'Find and read new reports', 'Claude task only')}
${sw('co_ai_profiles', 'Update company profiles and SWOT')}
${sw('co_ai_insights', 'Rewrite "What it adds up to"')}
${f('Publish', `<select name="co_ai_auto">${opts({ on: 'At once (each change can be undone below)', off: 'After my approval' }, s.co_ai_auto === 'on' ? 'on' : 'off')}</select>`)}
${f('Site models', `<input type="text" name="co_models" value="${esc(s.co_models ?? '')}" maxlength="300" placeholder="the radar analyst's models" style="width:100%">`, 'Key moves and results agent. Workers AI names, separated by commas; empty uses the radar\'s. The profile and insights writers have their own, on <a href="/admin/radar/agents?agent=co-profile">their agent pages</a>')}
</div><button type="submit" class="sm primary">Save</button></form>`, { sub: 'No paid service: the Claude task runs on the Claude plan, the site model on Cloudflare\'s free allowance.',
    actions: `<form method="post" action="${HERE}/run" class="inline"><button class="sm" type="submit">${claude ? 'Ask for a run' : 'Run now'}</button></form> <a class="btn sm" href="/admin/radar/runs">Model calls</a>` });

  const drafts = await draftCounts(db).catch(() => ({}));
  const waiting = await listProposals(db, 'proposed');
  const waitCard = waiting.length ? card(`Waiting for approval (${waiting.length})`, tbl('<th>What</th><th>Proposal</th><th></th>', waiting.map((p) => row(p, act(p.id, 'apply', 'Publish', 'primary') + act(p.id, 'dismiss', 'Dismiss', 'danger'))).join('')), { flush: true }) : '';
  const done = [...await listProposals(db, 'applied', 15), ...await listProposals(db, 'dismissed', 6), ...await listProposals(db, 'undone', 4)].sort((a, b) => b.id - a.id);
  const doneCard = card('What it wrote', tbl('<th>What</th><th>Proposal</th><th></th>', done.map((p) => row(p, p.status === 'applied' ? `${pill('Published', 'ok')} ${p.before ? act(p.id, 'undo', 'Undo') : ''}` : pill(p.status === 'undone' ? 'Undone' : 'Dismissed', 'mid'))).join('') || empty(3, 'Nothing written yet.')), { flush: true, sub: 'Newest first. Undo puts back what a profile or the insights said before.' });

  // The prompts are versioned on each agent's page (drafts, Compare, test on a sample, change log).
  const AGENT_OF = { moves: 'companies', profile: 'co-profile', insights: 'co-insights', reports: 'claude-task', quarter: 'claude-task' };
  const roles = Object.keys(ANALYSIS_ROLES).filter((r) => r in ANALYSIS_PROMPTS);
  const promptRow = (role) => { const p = promptFor(s, role); return `<tr><td><a href="${agentHref(role, AGENT_OF[role])}"><strong>${esc(ANALYSIS_ROLES[role].label)}</strong></a><div class="muted" style="font-size:12px">${esc(ANALYSIS_ROLES[role].what)}</div></td><td class="nowrap">${p.custom ? pill(`v${p.version}`, 'info') : pill('built-in', 'mid')}${drafts[`co:${role}`] ? ` ${pill(`${drafts[`co:${role}`]} draft${drafts[`co:${role}`] === 1 ? '' : 's'}`, 'warn')}` : ''}</td></tr>`; };
  const prompts = card('Prompts', tbl('<th>Prompt</th><th>Version in use</th>', roles.map(promptRow).join('')), { id: 'prompts', flush: true, sub: 'Open a prompt to edit it as a draft, compare versions, test it on a sample and put a version in use. The radar\'s <a href="/admin/radar/agents?agent=charter">editorial charter</a> is sent before each.' });
  const flowStep = (t, w, cls = '') => `<li class="co-step${cls ? ` ${cls}` : ''}"><b>${t}</b><span>${w}</span></li>`;
  const flow = `<ol class="co-steps" style="margin-bottom:14px">${claude ? flowStep('Daily start', `the Claude task checks for work at ${esc(nextTaskStart().toISOString().slice(11, 16))} UTC`, `is-ai${s.co_ai_task === 'off' ? ' is-off' : ''}`) + flowStep('New reports', s.co_ai_reports === 'off' ? 'off' : 'reads reports on the web', `is-ai${s.co_ai_reports === 'off' ? ' is-off' : ''}`) : flowStep('Site model', 'Workers AI, a few profiles per Cron tick', 'is-ai')}${flowStep('Profiles and SWOT', s.co_ai_profiles === 'off' ? 'off' : 'rewrites what changed', `is-ai${s.co_ai_profiles === 'off' ? ' is-off' : ''}`)}${flowStep('Insights', s.co_ai_insights === 'off' ? 'off' : 'What it adds up to', `is-ai${s.co_ai_insights === 'off' ? ' is-off' : ''}`)}${flowStep('Proposals', s.co_ai_auto === 'on' ? 'published at once, undo below' : `${waiting.length} waiting for you`, s.co_ai_auto === 'on' ? '' : 'is-you')}${flowStep('Dashboard', 'public page', 'is-out')}</ol>`;
  const none = waiting.length ? '' : '<div class="note" style="margin-bottom:16px">Nothing waits for your approval. Changes the agents published are listed below; each can be undone.</div>';
  const setupFold = `<details class="co-fold" id="setup"${url.searchParams.get('msg') ? ' open' : ''}><summary>How it runs and its prompts <span>setup and tuning, not needed for the monthly review</span></summary>${flow}${settings}${prompts}</details>`;
  const body = `${notice(url.searchParams.get('msg'))}${progressBox(prog)}${none}${waitCard}${doneCard}${setupFold}`;
  return coPage(v, 'analysis', await sectionCounts(db), { title: 'Analysis proposals', sub: 'Profile, SWOT and insight changes the agents propose: publish, dismiss or undo them. How it runs and its prompts are folded at the end.', body, badges, periodic: false });
}

/** GET /admin/companies/analysis/progress: the progress bar's markup, for the page to refresh it. JSON, never cached. */
export async function analysisProgress(env) {
  const p = await runProgress(env.DB);
  return new Response(JSON.stringify({ active: p.active, html: progressInner(p) }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}

export async function analysisSave(req, env) {
  await ensureAnalysis(env.DB);
  const fd = await form(req);
  await setRadarSetting(env.DB, 'co_engine', fd.get('co_engine') === 'site' ? 'site' : 'claude');
  for (const k of ['co_ai_task', 'co_ai_reports', 'co_ai_profiles', 'co_ai_insights', 'co_ai_auto']) await setRadarSetting(env.DB, k, fd.get(k) === 'off' ? 'off' : 'on');
  const models = String(fd.get('co_models') ?? '').split(/[\s,]+/).filter((x) => x.startsWith('@cf/') || x.startsWith('@hf/')).slice(0, 4).join(', ');
  await setRadarSetting(env.DB, 'co_models', models || null);
  return back('Settings saved.');
}
/** The old prompt form: the text becomes a draft on the agent's page, as the agent page's own form does. */
export async function analysisPromptSave(req, env) {
  await ensureAnalysis(env.DB);
  const fd = await form(req);
  const role = String(fd.get('role'));
  if (!(role in ANALYSIS_PROMPTS)) return back('Unknown prompt.');
  const agent = { moves: 'companies', profile: 'co-profile', insights: 'co-insights' }[role] ?? 'claude-task';
  const r = await saveDraft(env.DB, `co:${role}`, String(fd.get('text') ?? ''), String(fd.get('note') ?? ''));
  return redirect(`${agentHref(role, agent)}${r.version ? `&v=${r.version}` : ''}&msg=${encodeURIComponent(r.error ?? `Saved as draft v${r.version}. Test it on a sample, then put it in use.`)}`);
}
/** "Run now": the monthly refresh at once; then the site's own run starts, or the Claude task is asked for one. */
export async function analysisRun(req, env) {
  await ensureAnalysis(env.DB);
  const s = await analysisSettings(env.DB);
  const r = await refreshCompanies(env, { force: true, insights: true });
  if (s.co_engine === 'claude') {
    await setRadarSetting(env.DB, 'co_ai_request', 'on');
    await setRadarSetting(env.DB, 'co_ai_request_at', new Date().toISOString());
    await setRadarSetting(env.DB, 'co_ai_progress', null);
    return back(`Key moves refreshed (${r.added} added). The Claude task is asked for a run: it does it at its next daily start. The bar below follows it.`);
  }
  await openRun(env.DB, { insights: true });
  const t = await analysisTick(env, { batch: 1 });
  return back(`Key moves refreshed (${r.added} added). Run opened${t.note ? `: ${t.note}` : `, ${t.proposed} written so far; it goes on by itself.`}`);
}
export async function proposalDecide(req, env) {
  const fd = await form(req);
  const id = Number(fd.get('id'));
  const what = String(fd.get('do'));
  if (what === 'apply') { const why = await applyProposal(env.DB, id); return back(why || 'Published.'); }
  if (what === 'undo') { const why = await undoProposal(env.DB, id); return back(why || 'Put back as it was.'); }
  await dismissProposal(env.DB, id);
  return back('Dismissed.');
}
