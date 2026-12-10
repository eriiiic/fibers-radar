// /admin/companies/results-agent: the quarterly results agent. When it runs, how many a day, the month at a glance
// (radar days and results days, so the neuron spending stays spread), what is due, and what it did.
import { card, empty, esc, notice, pill, redirect, tbl } from '../admin-kit/index.js';
import { radarSettings, setRadarSetting } from '../admin-kit/radar-db.js';
import { coPage, sectionCounts } from './admin-nav.js';
import { BROWSER_SECS_DEFAULT } from './page-reader.js';
import { AGENT_PROMPT, DAY_NAMES, agentLog, agentQueue, agentSettings, expectedQuarter, monthPlan, runOne } from './results-agent.js';

const HERE = '/admin/companies/results-agent';
const back = (m) => redirect(`${HERE}?msg=${encodeURIComponent(m)}`);
const f = (label, input, hint = '') => `<div class="field"><label>${label}${hint ? ` <span class="hint">${hint}</span>` : ''}</label>${input}</div>`;
const OUT = { written: ['Written', 'ok'], figures: ['Figures only', 'mid'], nothing: ['Nothing new', 'info'], source: ['Figures page not read', 'warn'], error: ['Error', 'bad'], budget: ['No budget', 'mid'] };
const when = (t) => (t ? `${esc(String(t).slice(0, 16).replace('T', ' '))} UTC` : '');

function calendar(plan) {
  const first = plan[0].wd;
  const cell = (d) => {
    const both = d.radar && d.results;
    const bg = both ? 'background:color-mix(in srgb,#d97706 22%,transparent)' : d.results ? 'background:color-mix(in srgb,#1f7a45 18%,transparent)' : d.radar ? 'background:color-mix(in srgb,#1f4fd8 14%,transparent)' : '';
    const what = both ? 'Radar and results' : d.results ? 'Results' : d.radar ? 'Radar' : 'Quiet';
    return `<div style="border-radius:6px;padding:6px 6px 5px;min-height:44px;${bg};${d.today ? 'outline:2px solid currentColor;' : ''}font-size:12px"><strong>${d.day}</strong><div class="muted">${what}</div></div>`;
  };
  return `<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;max-width:640px">${DAY_NAMES.map((n) => `<div class="muted" style="font-size:11px;text-align:center">${n}</div>`).join('')}${'<div></div>'.repeat(first)}${plan.map(cell).join('')}</div>`;
}

export async function resultsAgentPage(env, url, v, badges) {
  const db = env.DB;
  const s = await agentSettings(db);
  const plan = monthPlan(s);
  const overlap = s.days.filter((d) => s.radarDays.includes(d));
  const queue = await agentQueue(db, s);
  const due = queue.filter((q) => q.due), noPage = queue.filter((q) => !q.url);
  const resultsDays = plan.filter((d) => d.results).length;
  const capacity = resultsDays * s.perDay;
  const behind = queue.filter((q) => q.behind && q.url).length;
  const brow = Object.fromEntries((await db.prepare(`SELECT key, value FROM radar_settings WHERE key IN ('co_browser_secs', 'co_browser_used')`).all().catch(() => ({ results: [] }))).results.map((r) => [r.key, r.value]));
  const browserMins = Math.round(Number(brow.co_browser_secs ?? BROWSER_SECS_DEFAULT) / 60);
  const [bDay, bUsed] = String(brow.co_browser_used ?? '').split(':');
  const usedMins = bDay === new Date().toISOString().slice(0, 10) ? `${Math.round((Number(bUsed) || 0) / 60)} min` : 'none';
  const checks = DAY_NAMES.map((n, i) => `<label style="display:inline-flex;gap:4px;align-items:center;width:auto;margin:0;font-weight:400"><input type="checkbox" name="day" value="${i}"${s.days.includes(i) ? ' checked' : ''}> ${n}${s.radarDays.includes(i) ? ' <span class="muted">(radar)</span>' : ''}</label>`).join('');
  const settings = card('When it runs', `<p style="margin-top:0">${s.on ? `On. It runs on ${s.days.map((d) => DAY_NAMES[d]).join(', ') || 'no day'}, at most ${s.perDay} ${s.perDay === 1 ? 'company' : 'companies'} a day, one per Cron tick, inside the radar's daily cap of ${s.budget || 'no'} neurons. This month: ${resultsDays} results days, room for about ${capacity} companies; ${behind} ${behind === 1 ? 'is' : 'are'} behind ${esc(expectedQuarter(new Date(), s.lag))}.` : 'Off.'}</p>
${overlap.length ? `<div class="note warn">${overlap.map((d) => DAY_NAMES[d]).join(', ')} ${overlap.length === 1 ? 'is' : 'are'} also a radar scouting day: the two would share that day's neurons.</div>` : ''}
${calendar(plan)}
<p class="muted" style="font-size:12px">Blue: the Fibers radar scouts. Green: the results agent runs. Amber: both on one day. The other radars on the account (BTQ, FactoryHelm, CIO Helm) keep their own weekdays and caps.</p>
<form method="post" action="${HERE}/settings"><div class="form2">
${f('Agent', `<select name="co_res_agent"><option value="on"${s.on ? ' selected' : ''}>On</option><option value="off"${s.on ? '' : ' selected'}>Off</option></select>`)}
${f('Companies a day', `<input type="number" name="co_res_per_day" min="1" max="6" value="${s.perDay}">`, 'one AI call each, about 300 to 450 neurons')}
${f('Days', `<div style="display:flex;flex-wrap:wrap;gap:6px 14px">${checks}</div>`, 'by default the days the radar does not scout')}
${f('Due after the quarter end', `<input type="number" name="co_res_lag" min="10" max="90" value="${s.lag}"> days`, 'most companies report within 30 to 45 days')}
${f('Browser time a day', `<input type="number" name="co_browser_mins" min="0" max="20" value="${browserMins}"> minutes`, `for investor pages that refuse a plain fetch; used today: ${usedMins}. Cloudflare includes 10 hours a month; 0 turns the browser off`)}
${f('Publish', `<select name="co_res_auto"><option value="on"${s.auto ? ' selected' : ''}>At once (undo on the analysis page)</option><option value="off"${s.auto ? '' : ' selected'}>After my approval (on the analysis page)</option></select>`)}
</div><button type="submit" class="sm primary">Save</button></form>`, { sub: 'Figures from stockanalysis.com; the release from the company\'s investor page (read in Cloudflare\'s browser when a plain fetch is refused), else a radar item or the news; one Workers AI call to write it. No paid service.',
    actions: `<form method="post" action="${HERE}/run" class="inline"><button class="sm" type="submit">Run the next one now</button></form> <a class="btn sm" href="/admin/companies/analysis">Proposals and undo</a>` });

  const qrow = (q) => `<tr><td><a href="/admin/companies/edit?id=${q.id}">${esc(q.name)}</a></td><td>${esc(q.latest ?? 'none')}</td><td>${q.due ? pill('Due', 'warn') : q.behind ? pill(q.url ? `Waits until ${esc(q.next?.toISOString().slice(0, 10) ?? '')}` : 'No figures page', 'mid') : pill('Up to date', 'ok')}</td><td class="muted" style="font-size:12px">${q.last ? `${esc(OUT[q.last.outcome]?.[0] ?? q.last.outcome)}, ${when(q.last.at)}` : ''}</td>
<td class="nowrap">${q.url ? `<form method="post" action="${HERE}/run" class="inline"><input type="hidden" name="slug" value="${esc(q.slug)}"><button class="sm" type="submit">Run</button></form>` : ''}</td></tr>`;
  const list = [...due, ...queue.filter((q) => !q.due && q.behind), ...queue.filter((q) => !q.behind)].slice(0, 60);
  const queueCard = card(`Companies (${due.length} due)`, tbl('<th>Company</th><th>Latest</th><th>State</th><th>Last try</th><th></th>', list.map(qrow).join('') || empty(5, 'No listed company yet.')),
    { flush: true, sub: `Most overdue first. ${noPage.length ? `${noPage.length} listed ${noPage.length === 1 ? 'company has' : 'companies have'} no stockanalysis.com page in their results sources and are skipped.` : ''}` });

  const logRows = (await agentLog(db, 30)).map((r) => `<tr><td class="nowrap">${when(r.at)}</td><td><a href="/companies/${esc(r.company ?? '')}" target="_blank" rel="noopener">${esc(r.company ?? '')}</a></td><td>${esc(r.period ?? '')}</td><td>${pill(...(OUT[r.outcome] ?? [r.outcome, 'mid']))}</td><td class="muted" style="font-size:12px;max-width:420px;overflow-wrap:anywhere">${esc(r.note ?? '')}</td></tr>`).join('');
  const logCard = card('What it did', tbl('<th>When</th><th>Company</th><th>Quarter</th><th>Outcome</th><th>Note</th>', logRows || empty(5, 'Nothing yet.')), { flush: true });
  const rs = await radarSettings(env.DB);
  const pv = Number(rs['co_prompt_v:results'] || 0);
  const promptCard = card('Its instructions', `<pre style="white-space:pre-wrap;font-size:12.5px;margin:0">${esc(rs['co_prompt:results'] || AGENT_PROMPT)}</pre>`, { sub: `${pv ? `Version ${pv}.` : 'Built-in prompt.'} Any sentence with a number that is not in the figures or the release is dropped before saving.`, actions: '<a class="btn sm" href="/admin/radar/agents?agent=co-results">Edit, compare, test</a>' });
  const body = `${notice(url.searchParams.get('msg'))}${queueCard}${logCard}<details class="co-fold" id="setup"${url.searchParams.get('msg') ? ' open' : ''}><summary>When it runs and its instructions <span>setup and tuning</span></summary>${settings}${promptCard}</details>`;
  return coPage(v, 'agent', await sectionCounts(db), { title: 'Quarterly results', sub: 'Which listed companies have this quarter\'s results, which are due, and what the results agent did. Its schedule and instructions are folded at the end.', body, badges, periodic: false });
}

export async function resultsAgentSave(req, env) {
  const fd = (await req.formData().catch(() => null)) ?? new FormData();
  await setRadarSetting(env.DB, 'co_res_agent', fd.get('co_res_agent') === 'off' ? 'off' : 'on');
  await setRadarSetting(env.DB, 'co_res_auto', fd.get('co_res_auto') === 'off' ? 'off' : 'on');
  const n = Math.min(6, Math.max(1, Number(fd.get('co_res_per_day')) || 2));
  await setRadarSetting(env.DB, 'co_res_per_day', String(n));
  const lag = Math.min(90, Math.max(10, Number(fd.get('co_res_lag')) || 35));
  await setRadarSetting(env.DB, 'co_res_lag', String(lag));
  if (fd.has('co_browser_mins')) await setRadarSetting(env.DB, 'co_browser_secs', String(Math.min(20, Math.max(0, Math.round(Number(fd.get('co_browser_mins')) || 0))) * 60));
  const d = [...new Set(fd.getAll('day').map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort().join(',');
  await setRadarSetting(env.DB, 'co_res_days', d || 'none');
  return back('Settings saved.');
}

export async function resultsAgentRun(req, env) {
  const fd = (await req.formData().catch(() => null)) ?? new FormData();
  let slug = String(fd.get('slug') ?? '');
  if (!slug) {
    const s = await agentSettings(env.DB);
    slug = (await agentQueue(env.DB, s)).find((q) => q.due)?.slug ?? '';
    if (!slug) return back('No company is due.');
  }
  const r = await runOne(env, slug, { now: env.TEST_NOW ? new Date(env.TEST_NOW) : undefined });
  const words = { written: 'written and published', figures: 'written from the figures only', nothing: 'no newer quarter on its figures page', source: 'the figures page could not be read', error: 'not written' };
  return back(`${slug}: ${words[r.outcome] ?? r.outcome}${r.note ? ` (${r.note})` : ''}.`);
}
