// /admin/companies: the editable list of customers and competitors, their reports and the reading per business unit.
import { card, empty, esc, kpi, notice, pill, redirect, tbl } from '../admin-kit/index.js';
import { page } from '../admin/ui.js';
import { coPage, sectionCounts } from './admin-nav.js';
import { UNITS } from '../radar/packs.js';
import { KINDS, ROLES, TIERS, cleanCompany, cleanReport, getCompany, insertCompany, listCompanies, outlooks, readings, updateCompany, upsertReport } from './db.js';
import { AXES, MOVE_KINDS, POSTURES, SIGNALS, cleanInsight, cleanMove, cleanOwn, cleanProfile, ensureStrategy, getOwn, getProfile, insertMove, insights, movesFor, radarItemsByUrl, saveOwn, saveProfile, updateMove } from './strategy.js';
import { nextRefresh, refreshCompanies, refreshSettings, sendToRadar } from './refresh.js';
import { parse, setRadarSetting } from '../admin-kit/radar-db.js';
import { cleanResult, ensureResults, resultsFor, resultsStatus, saveResult } from './results.js';

const LIST = '/admin/companies';
const form = async (req) => (await req.formData().catch(() => null)) ?? new FormData();
const back = (path, m) => redirect(`${path}${path.includes('?') ? '&' : '?'}msg=${encodeURIComponent(m)}`);
const f = (label, input, hint = '') => `<div class="field"><label>${label}${hint ? ` <span class="hint">${hint}</span>` : ''}</label>${input}</div>`;
const opts = (map, cur) => Object.entries(map).map(([k, l]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
const unitBoxes = (cur = []) => UNITS.map((u) => `<label style="margin-right:14px;font-weight:400"><input type="checkbox" name="units" value="${u.slug}"${cur.includes(u.slug) ? ' checked' : ''}> ${esc(u.title)}</label>`).join('');
const ROLE_TONE = { customer: 'ok', competitor: 'warn', both: 'info' };
const text = (name, val, o = {}) => `<input type="${o.type ?? 'text'}" name="${name}" value="${esc(val ?? '')}" maxlength="${o.max ?? 200}"${o.required ? ' required' : ''}${o.ph ? ` placeholder="${esc(o.ph)}"` : ''} style="width:100%">`;
const area = (name, val, rows, ph = '') => `<textarea name="${name}" rows="${rows}" style="width:100%"${ph ? ` placeholder="${esc(ph)}"` : ''}>${esc(val ?? '')}</textarea>`;

function companyFields(c = {}) {
  return `<div class="form2">
${f('Name', text('name', c.name, { required: true, max: 120 }))}
${f('Role', `<select name="role">${opts(ROLES, c.role ?? 'customer')}</select>`)}
${f('Link to us', `<select name="tier">${opts(TIERS, c.tier ?? 'direct')}</select>`)}
${f('Country', text('country', c.country, { max: 60 }))}
${f('Stock ticker', text('ticker', c.ticker, { max: 40, ph: 'EPA:ML' }), 'leave empty if not listed')}
${f('Reports page', text('ir_url', c.ir_url, { type: 'url', max: 400, ph: 'https://…' }), 'investor relations or newsroom')}
${f('Size', text('size', c.size, { max: 200, ph: 'Revenue or capacity, with the year' }))}
${f('Listed company', `<label style="font-weight:400"><input type="checkbox" name="listed" value="1"${c.listed ? ' checked' : ''}> Publishes annual and quarterly reports</label>`)}
</div>
${f('Business units', `<div>${unitBoxes(c.units ?? [])}</div>`)}
${f('What they make or buy', area('what', c.what, 2), 'one sentence, plain words')}
${f('Note', area('note', c.note, 2), 'internal; shown on the company page')}`;
}

export async function companiesPage(env, url, v, badges) {
  const db = env.DB;
  await ensureStrategy(db);
  const unit = url.searchParams.get('bu') ?? '';
  const role = url.searchParams.get('role') ?? '';
  const all = await listCompanies(db, { all: true });
  const rows = all.filter((c) => (!unit || c.units.includes(unit)) && (!role || c.role === role || c.role === 'both'));
  const q = (p) => { const s = new URLSearchParams({ ...(unit && { bu: unit }), ...(role && { role }), ...p }); for (const [k, val] of [...s]) if (!val) s.delete(k); const t = s.toString(); return `${LIST}${t ? `?${t}` : ''}`; };
  const chip = (href, label, on, count) => `<a class="btn sm${on ? ' primary' : ''}" href="${href}">${esc(label)}${count == null ? '' : ` (${count})`}</a>`;
  const filters = `<p style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px">${chip(q({ bu: '' }), 'All units', !unit, all.length)}${UNITS.map((u) => chip(q({ bu: u.slug }), u.short, unit === u.slug, all.filter((c) => c.units.includes(u.slug)).length)).join('')}
<span style="width:12px"></span>${chip(q({ role: '' }), 'Customers and competitors', !role)}${chip(q({ role: 'customer' }), 'Customers', role === 'customer')}${chip(q({ role: 'competitor' }), 'Competitors', role === 'competitor')}</p>`;
  await ensureResults(db);
  const status = await resultsStatus(db);
  const profiled = new Set((await db.prepare(`SELECT company_id FROM co_profiles`).all()).results.map((r) => r.company_id));
  const resCell = (r) => (r ? `${pill(r.complete ? 'Complete' : 'Figures only', r.complete ? 'ok' : 'mid')} <span class="muted" style="font-size:12px">${esc(r.period)}</span>` : '<span class="muted">–</span>');
  const table = tbl('<th style="min-width:240px">Company</th><th>Role</th><th>Units</th><th>Country</th><th>Profile</th><th>Quarterly results</th><th>Reports</th><th></th>',
    rows.map((c) => `<tr data-q="${esc(`${c.name} ${c.country ?? ''} ${c.ticker ?? ''}`.toLowerCase())}"${c.active ? '' : ' class="muted"'}><td><a href="${LIST}/edit?id=${c.id}"><strong>${esc(c.name)}</strong></a>${c.active ? '' : ' <span class="muted" style="font-size:12px">hidden</span>'}<div class="muted co-clamp" style="font-size:12px" title="${esc(c.what ?? '')}">${esc(c.what ?? '')}</div></td>
<td>${pill(esc(ROLES[c.role] ?? c.role), ROLE_TONE[c.role] ?? '')}${c.tier === 'indirect' ? ' <span class="muted" style="font-size:12px">indirect</span>' : ''}</td>
<td>${c.units.map((u) => esc(UNITS.find((x) => x.slug === u)?.short ?? u)).join(', ') || '–'}</td><td>${esc(c.country ?? '–')}<div class="muted" style="font-size:12px">${esc(c.ticker ?? (c.listed ? 'listed' : 'not listed'))}</div></td>
<td>${profiled.has(c.id) ? pill('Yes', 'ok') : '<span class="muted">–</span>'}</td><td class="nowrap">${resCell(status.get(c.id))}</td>
<td>${c.reports ? `${c.reports}<div class="muted" style="font-size:12px">latest ${esc(c.latest?.period ?? '')}</div>` : '–'}</td>
<td class="nowrap"><a class="btn sm" href="${LIST}/edit?id=${c.id}">Edit</a>
<form method="post" action="${LIST}/toggle" class="inline"><input type="hidden" name="id" value="${c.id}"><button class="sm" type="submit">${c.active ? 'Hide' : 'Show'}</button></form></td></tr>`).join('') || empty(8, 'No company matches.'));
  const find = `<div class="co-find"><label for="co-q" class="muted" style="font-size:12.5px">Find</label><input type="search" id="co-q" placeholder="Name, country or ticker" autocomplete="off"><span class="muted" id="co-qn" style="font-size:12.5px">${rows.length} shown</span></div>
<script>(function(){var q=document.getElementById('co-q'),n=document.getElementById('co-qn');if(!q)return;q.addEventListener('input',function(){var v=q.value.trim().toLowerCase(),k=0;document.querySelectorAll('tr[data-q]').forEach(function(r){var ok=!v||r.getAttribute('data-q').indexOf(v)>=0;r.hidden=!ok;if(ok)k++});n.textContent=k+' shown'})})();</script>`;
  const add = `<details class="co-fold" id="add"><summary>Add a company <span>It appears on the public page at once; reports are added on its own page.</span></summary>${card('Add a company', `<form method="post" action="${LIST}/save">${companyFields()}<button type="submit" class="sm primary">Add the company</button></form>`)}</details>`;
  const read = await readings(db);
  const look = await outlooks(db);
  const readingCard = card('The economic reading per business unit', `<form method="post" action="${LIST}/reading">${UNITS.map((u) => f(`${u.title}: outlook, next 18 months`, area(`outlook_${u.slug}`, look[u.slug], 9), 'first line: the overall call; then lines "Demand: ...", "Supply: ...", "Prices and margins: ..."; lines starting with "- " are the dates to watch') + f(u.title, area(`reading_${u.slug}`, read[u.slug], 7), 'what the reports say together; blank lines make paragraphs')).join('')}<button type="submit" class="sm primary">Save the readings</button></form>`, { sub: 'Shown under Readings on the public page for each business unit: the outlook first, then the reading.' });
  const reading = `<details class="co-fold" id="readings"><summary>The economic reading per business unit <span>The 18-month outlook and the reading, one per unit</span></summary>${readingCard}</details>`;
  const n = await sectionCounts(db);
  const nRes = rows.filter((c) => status.has(c.id)).length, nFull = rows.filter((c) => status.get(c.id)?.complete).length;
  const sum = `<div class="co-sum">${kpi('In this view', rows.length, `${rows.filter((c) => c.listed).length} listed`)}${kpi('With a profile', rows.filter((c) => profiled.has(c.id)).length, 'on the dashboard')}${kpi('With quarterly results', nRes, `${nFull} complete`)}${kpi('Reports read', rows.reduce((t, c) => t + c.reports, 0))}</div>`;
  const body = `${notice(url.searchParams.get('msg'))}${sum}${card(`Customers and competitors (${rows.length})`, filters + find + table, { flush: false, actions: '<a class="btn sm primary" href="#add" onclick="document.getElementById(\'add\').open=true">Add a company</a>' })}${add}${reading}`;
  return coPage(v, 'list', n, { title: 'Customers and competitors', sub: 'Who buys from the Fibers business, who competes with it, and what their reports say.', body, badges, periodic: false });
}

const lines = (s) => String(s ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

export async function companyEditPage(env, url, v, badges) {
  const db = env.DB;
  await ensureStrategy(db);
  const c = await getCompany(db, 'id', Number(url.searchParams.get('id')));
  if (!c) return page(v, { title: 'Company not found', body: `<div class="note warn">This company is not in the list. <a href="${LIST}">Back to the list</a>.</div>`, badges, periodic: false, status: 404 });
  const here = `${LIST}/edit?id=${c.id}`;
  const trends = (await db.prepare(`SELECT slug, name FROM radar_trends WHERE status = 'live' ORDER BY name`).all().catch(() => ({ results: [] }))).results;
  const rid = Number(url.searchParams.get('report'));
  const r = c.reports.find((x) => x.id === rid) ?? {};
  const sel = (stance) => `<select name="${stance}" multiple size="6" style="width:100%">${trends.map((t) => `<option value="${esc(t.slug)}"${(r.trends ?? []).some((x) => x.slug === t.slug && x.stance === stance) ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`;
  const details = card(c.name, `<form method="post" action="${LIST}/save"><input type="hidden" name="id" value="${c.id}">${companyFields(c)}<button type="submit" class="sm primary">Save</button></form>`,
    { actions: `<a class="btn sm" href="/companies/${esc(c.slug)}" target="_blank" rel="noopener">Public page</a> <form method="post" action="${LIST}/delete" class="inline" data-confirm="${esc(`Delete ${c.name} and its ${c.reports.length} reports? This cannot be undone. Use Hide on the list to keep it out of the public page instead.`)}"><input type="hidden" name="id" value="${c.id}"><button class="sm danger" type="submit">Delete</button></form>` });
  const reports = card(`Reports read (${c.reports.length})`, tbl('<th>Report</th><th>Published</th><th>Figures</th><th>Radar trends</th><th></th>', c.reports.map((x) => `<tr><td><strong>${esc(KINDS[x.kind] ?? x.kind)}, ${esc(x.period)}</strong><div class="muted" style="font-size:12px;max-width:380px">${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title ?? x.url)}</a>` : esc(x.title ?? '')}</div></td>
<td class="nowrap">${esc(x.published ?? '–')}</td><td style="font-size:12px">${x.figures.map((g) => `${esc(g.what)}: ${esc(g.value)}`).join('<br>') || '–'}</td><td style="font-size:12px">${x.trends.map((t) => `${esc(t.slug)}${t.stance === 'challenges' ? ' (against)' : ''}`).join('<br>') || '–'}</td>
<td class="nowrap"><a class="btn sm" href="${here}&report=${x.id}#report">Edit</a> <form method="post" action="${LIST}/report/delete" class="inline" data-confirm="Delete this report?"><input type="hidden" name="id" value="${x.id}"><input type="hidden" name="company" value="${c.id}"><button class="sm danger" type="submit">Delete</button></form></td></tr>`).join('') || empty(5, 'No report read yet.')), { flush: true });
  const addReport = `<div id="report">${card(r.id ? `Edit ${KINDS[r.kind]}, ${r.period}` : 'Add a report', `<form method="post" action="${LIST}/report/save"><input type="hidden" name="company" value="${c.id}"><div class="form2">
${f('Kind', `<select name="kind">${opts(KINDS, r.kind ?? 'quarterly')}</select>`)}
${f('Period', text('period', r.period, { required: true, max: 30, ph: 'FY2025 or Q3 2026' }), 'saving the same kind and period replaces the report')}
${f('Published', text('published', r.published, { type: 'date', max: 10 }))}
${f('Address', text('url', r.url, { type: 'url', max: 600, ph: 'https://…' }))}
</div>
${f('Title', text('title', r.title, { max: 240 }))}
${f('Figures', area('figures', (r.figures ?? []).map((g) => `${g.what}: ${g.value}${g.note ? ` | ${g.note}` : ''}`).join('\n'), 4, 'Revenue: EUR 26.6bn, -2.1%'), 'one per line, as "What: value | note"')}
${f('What it means for a fibre supplier', area('takeaways', (r.takeaways ?? []).join('\n'), 4), 'one short sentence per line')}
${f('Quote', area('quote', r.quote, 2), 'word for word from the report')}
${f('Outlook', area('outlook', r.outlook, 2), 'what the company says about the coming year')}
<div class="form2">${f('Supports these radar trends', sel('supports'), 'Ctrl or Cmd to pick several')}${f('Cuts against these trends', sel('challenges'))}</div>
${f('Note', text('note', r.note, { max: 600 }))}
<button type="submit" class="sm primary">${r.id ? 'Save the report' : 'Add the report'}</button>${r.id ? ` <a class="btn sm" href="${here}">Cancel</a>` : ''}</form>`)}</div>`;
  const prof = card('Strategic profile', `<form method="post" action="${LIST}/profile"><input type="hidden" name="company" value="${c.id}">${profileFields((await getProfile(db, c.id)) ?? {}, c.role !== 'customer')}<button type="submit" class="sm primary">Save the profile</button></form>`, { sub: 'What the dashboard on the public page shows for this company: its bubble on the matrix, its heatmap row and its SWOT panel.' });
  const moves = await movesFor(db, c.id);
  const onRadar = await radarItemsByUrl(db);
  const mid = Number(url.searchParams.get('move'));
  const mv = moves.find((x) => x.id === mid) ?? {};
  const moveList = card(`Key moves (${moves.length})`, tbl('<th>Move</th><th>Date</th><th>Impact for us</th><th></th>', moves.map((m) => `<tr><td><strong>${esc(m.title)}</strong><div class="muted" style="font-size:12px;max-width:440px">${esc(MOVE_KINDS[m.kind] ?? m.kind)}${m.unit ? `, ${esc(UNITS.find((u) => u.slug === m.unit)?.short ?? m.unit)}` : ''}. ${esc(m.means ?? '')}</div></td><td class="nowrap">${esc(m.date ?? m.period ?? '–')}</td><td>${pill(esc(SIGNALS[m.impact] ?? m.impact), { threat: 'bad', opportunity: 'ok', watch: 'mid' }[m.impact] ?? '')}${m.severity === 3 ? ' <span class="muted" style="font-size:12px">high</span>' : ''}${m.status === 'proposed' ? ` ${pill('Waiting for approval', 'mid')}` : ''}<div class="muted" style="font-size:12px">${radarState(m, onRadar)}</div></td>
<td class="nowrap">${m.status === 'proposed' ? approveBtn(m, here) : ''}${radarBtn(m, onRadar, here)}<a class="btn sm" href="${here}&move=${m.id}#move">Edit</a> <form method="post" action="${LIST}/move/delete" class="inline" data-confirm="Delete this move?"><input type="hidden" name="id" value="${m.id}"><input type="hidden" name="company" value="${c.id}"><button class="sm danger" type="submit">Delete</button></form></td></tr>`).join('') || empty(4, 'No move recorded.')), { flush: true });
  const moveForm = `<div id="move">${card(mv.id ? 'Edit the move' : 'Add a key move', `<form method="post" action="${LIST}/move/save"><input type="hidden" name="company" value="${c.id}">${mv.id ? `<input type="hidden" name="id" value="${mv.id}">` : ''}${f('What happened', text('title', mv.title, { required: true, max: 200, ph: 'Closes its US tyre plant by 2028' }))}<div class="form2">
${f('Kind', `<select name="kind">${opts(MOVE_KINDS, mv.kind ?? 'capacity')}</select>`)}
${f('Impact for us', `<select name="impact">${opts(SIGNALS, mv.impact ?? 'watch')}</select>`)}
${f('Weight', `<select name="severity">${opts({ 3: 'High', 2: 'Medium', 1: 'Low' }, String(mv.severity ?? 2))}</select>`)}
${f('Business unit', `<select name="unit"><option value="">All</option>${UNITS.map((u) => `<option value="${u.slug}"${mv.unit === u.slug ? ' selected' : ''}>${esc(u.title)}</option>`).join('')}</select>`)}
${f('Date', text('date', mv.date, { type: 'date', max: 10 }))}
${f('Period', text('period', mv.period, { max: 30, ph: 'FY2025' }), 'when there is no exact date')}
</div>${f('What it means for us', area('means', mv.means, 2))}${f('Source', text('url', mv.url, { type: 'url', max: 600, ph: 'https://…' }))}
${f('Radar trends it bears on', `<select name="trends" multiple size="5" style="width:100%">${trends.map((t) => `<option value="${esc(t.slug)}"${parse(mv.trends, []).includes(t.slug) ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`, 'optional: trends the radar tied to the same article or report are added by themselves')}
<button type="submit" class="sm primary">${mv.id ? 'Save the move' : 'Add the move'}</button>${mv.id ? ` <a class="btn sm" href="${here}">Cancel</a>` : ''}</form>`)}</div>`;
  await ensureResults(db);
  const res = await resultsFor(db, c.id);
  const rp = url.searchParams.get('results');
  const cur = res.find((x) => x.period === rp) ?? res[0];
  const resCard = `<div id="results">${card(`Quarterly results (${res.length})`, `${res.length ? tbl('<th>Period</th><th>Headline</th><th>Charts</th><th></th>', res.map((x) => `<tr><td class="nowrap"><strong>${esc(x.period)}</strong><div class="muted" style="font-size:12px">${esc(x.added_by ?? '')}</div></td><td style="font-size:12px;max-width:460px">${esc(x.headline)}</td><td>${x.charts.length}</td><td class="nowrap"><a class="btn sm" href="${here}&results=${encodeURIComponent(x.period)}#results">Edit</a> <form method="post" action="${LIST}/results/delete" class="inline" data-confirm="Delete these results?"><input type="hidden" name="company" value="${c.id}"><input type="hidden" name="period" value="${esc(x.period)}"><button type="submit" class="sm">Delete</button></form></td></tr>`).join('')) : empty('No quarterly results yet.')}
<form method="post" action="${LIST}/results/save"><input type="hidden" name="company" value="${c.id}">${f('Results as JSON', area('json', cur ? JSON.stringify(Object.fromEntries(Object.entries(cur).filter(([k]) => k !== 'added_by')), null, 1) : '', 18, '{"period":"Q3 2026","headline":"…","charts":[…],"recap":[…],"outlook":[…],"sources":[…],"trends":[…]}'), 'the format is in README.md; saving the same period replaces it')}<button type="submit" class="sm primary">Save the results</button></form>`)}</div>`;
  const jump = `<nav class="co-jump" aria-label="On this page"><a href="#co-details">Details</a><a href="#co-profile">Strategic profile</a><a href="#results">Quarterly results (${res.length})</a><a href="#co-moves">Key moves (${moves.length})</a><a href="#co-reports">Reports read (${c.reports.length})</a><a href="/companies/${esc(c.slug)}" target="_blank" rel="noopener">Public page</a></nav>`;
  const body = `${notice(url.searchParams.get('msg'))}${jump}<div id="co-details">${details}</div><div id="co-profile">${prof}</div>${resCard}<div id="co-moves">${moveList}</div>${moveForm}<div id="co-reports">${reports}</div>${addReport}`;
  return coPage(v, 'list', await sectionCounts(db), { title: c.name, sub: `${ROLES[c.role]}${c.country ? `, ${c.country}` : ''}`, body, badges, periodic: false, crumbs: [['Customers and competitors', `${LIST}/setup`], ['Companies', LIST]] });
}

export async function companySave(req, env) {
  const db = env.DB;
  await ensureStrategy(db);
  const fd = await form(req);
  const c = cleanCompany({ ...Object.fromEntries(fd), units: fd.getAll('units') });
  if (!c.name) return back(LIST, 'Give the company a name.');
  const id = Number(fd.get('id'));
  if (id) { await updateCompany(db, id, c).run(); return back(`${LIST}/edit?id=${id}`, 'Saved.'); }
  if (!c.slug) return back(LIST, 'That name cannot be used.');
  const r = await insertCompany(db, c, 'admin').run();
  const row = await db.prepare(`SELECT id FROM co_companies WHERE slug = ?`).bind(c.slug).first();
  return back(`${LIST}/edit?id=${row.id}`, r.meta?.changes ? `${c.name} added. Add its reports below.` : `${c.name} is already in the list.`);
}
export async function companyToggle(req, env) {
  await ensureStrategy(env.DB);
  const id = Number((await form(req)).get('id'));
  await env.DB.prepare(`UPDATE co_companies SET active = 1 - active, updated_at = datetime('now') WHERE id = ?`).bind(id).run();
  return redirect(LIST);
}
export async function companyDelete(req, env) {
  await ensureStrategy(env.DB);
  const id = Number((await form(req)).get('id'));
  await env.DB.batch([env.DB.prepare(`DELETE FROM co_reports WHERE company_id = ?`).bind(id), env.DB.prepare(`DELETE FROM co_moves WHERE company_id = ?`).bind(id), env.DB.prepare(`DELETE FROM co_profiles WHERE company_id = ?`).bind(id), env.DB.prepare(`DELETE FROM co_companies WHERE id = ?`).bind(id)]);
  return back(LIST, 'Company deleted.');
}
export async function reportSave(req, env) {
  const db = env.DB;
  await ensureStrategy(db);
  const fd = await form(req);
  const c = await getCompany(db, 'id', Number(fd.get('company')));
  if (!c) return back(LIST, 'Company not found.');
  const figures = lines(fd.get('figures')).map((l) => { const [main, note] = l.split('|'); const i = main.indexOf(':'); return i < 0 ? null : { what: main.slice(0, i), value: main.slice(i + 1), note }; }).filter(Boolean);
  const trends = [...fd.getAll('supports').map((slug) => ({ slug, stance: 'supports' })), ...fd.getAll('challenges').map((slug) => ({ slug, stance: 'challenges' }))];
  const r = cleanReport({ ...Object.fromEntries(fd), figures, takeaways: lines(fd.get('takeaways')), trends, confidence: 'high' });
  if (!r.period) return back(`${LIST}/edit?id=${c.id}`, 'Give the report a period, such as FY2025 or Q3 2026.');
  await upsertReport(db, c.slug, r, 'admin').run();
  return back(`${LIST}/edit?id=${c.id}`, 'Report saved.');
}
export async function resultsSave(req, env) {
  await ensureResults(env.DB);
  const fd = await form(req);
  const c = await getCompany(env.DB, 'id', Number(fd.get('company')));
  if (!c) return back(LIST, 'Company not found.');
  let data = null;
  try { data = JSON.parse(String(fd.get('json') ?? '')); } catch { return back(`${LIST}/edit?id=${c.id}#results`, 'Not saved: the text is not valid JSON.'); }
  const r = cleanResult(data);
  if (!r) return back(`${LIST}/edit?id=${c.id}#results`, 'Not saved: a period such as "Q3 2026" is needed.');
  await saveResult(env.DB, c.slug, r, 'admin').run();
  return back(`${LIST}/edit?id=${c.id}&results=${encodeURIComponent(r.period)}#results`, `Results for ${r.period} saved.`);
}
export async function resultsDelete(req, env) {
  await ensureResults(env.DB);
  const fd = await form(req);
  await env.DB.prepare(`DELETE FROM co_results WHERE company_id = ? AND period = ?`).bind(Number(fd.get('company')), String(fd.get('period') ?? '')).run();
  return back(`${LIST}/edit?id=${Number(fd.get('company'))}#results`, 'Results deleted.');
}
export async function reportDelete(req, env) {
  await ensureStrategy(env.DB);
  const fd = await form(req);
  await env.DB.prepare(`DELETE FROM co_reports WHERE id = ?`).bind(Number(fd.get('id'))).run();
  return back(`${LIST}/edit?id=${Number(fd.get('company'))}`, 'Report deleted.');
}
export async function readingSave(req, env) {
  await ensureStrategy(env.DB);
  const fd = await form(req);
  await env.DB.batch(UNITS.map((u) => env.DB.prepare(`INSERT INTO co_readings (unit, text, outlook, updated_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT(unit) DO UPDATE SET text = excluded.text, outlook = excluded.outlook, updated_at = excluded.updated_at`).bind(u.slug, String(fd.get(`reading_${u.slug}`) ?? '').trim().slice(0, 4000), String(fd.get(`outlook_${u.slug}`) ?? '').trim().slice(0, 4000))));
  return back(LIST, 'Readings saved.');
}

const n = (v) => (v == null ? '' : String(v));
/** The profile form, shared by a company and by our own profile. */
function profileFields(p, scores = true, own = false) {
  return `<div class="form2">
${f('Revenue, USD bn', text('usd', n(p.usd), { max: 12 }), 'latest year or annualised')}${f('Which revenue', text('usd_label', p.usd_label, { max: 160, ph: 'Sales EUR 26.0bn FY2025' }))}
${f('Growth, %', text('growth', n(p.growth), { max: 12 }))}${f('Which growth', text('growth_label', p.growth_label, { max: 160, ph: 'Tyre volumes, nine months 2026' }))}
${f('Margin, %', text('margin', n(p.margin), { max: 12 }), 'operating, EBIT or EBITDA; leave empty if only a gross margin')}${f('Which margin', text('margin_label', p.margin_label, { max: 160, ph: 'Adjusted EBIT margin, Q3 2026' }))}
${own ? '' : `${f('Posture', `<select name="posture"><option value="">–</option>${opts(POSTURES, p.posture)}</select>`)}${f('Signal for us', `<select name="signal"><option value="">–</option>${opts(SIGNALS, p.signal)}</select>`)}
${f('Relevance to us', `<select name="relevance"><option value="">–</option>${opts({ 5: '5, top', 4: '4', 3: '3', 2: '2', 1: '1, low' }, n(p.relevance))}</select>`)}`}
</div>${own ? '' : f('Headline', text('headline', p.headline, { max: 240 }), 'one line: what this company is doing that matters to us')}
${scores ? `<div class="form2">${AXES.map(([k, l, d]) => f(l, `<select name="score_${k}"><option value="">–</option>${opts({ 1: '1, weak', 2: '2', 3: '3', 4: '4', 5: '5, strong' }, n(p.scores?.[k]))}</select>${text(`why_${k}`, p.why?.[k], { max: 200, ph: 'Why this score, from the reports' })}`, d)).join('')}</div>` : ''}
<div class="form2">${f(own ? 'Our strengths' : 'Their strengths', area('strengths', (p.strengths ?? []).join('\n'), 3), 'one per line')}${f(own ? 'Our weaknesses' : 'Their weaknesses', area('weaknesses', (p.weaknesses ?? []).join('\n'), 3))}
${own ? '' : `${f('Opportunities for us', area('opportunities', (p.opportunities ?? []).join('\n'), 3))}${f('Threats to us', area('threats', (p.threats ?? []).join('\n'), 3))}`}</div>`;
}

export async function profileSave(req, env) {
  await ensureStrategy(env.DB);
  const fd = await form(req);
  const id = Number(fd.get('company'));
  const c = await getCompany(env.DB, 'id', id);
  if (!c) return back(LIST, 'Company not found.');
  await saveProfile(env.DB, id, cleanProfile(Object.fromEntries(fd))).run();
  return back(`${LIST}/edit?id=${id}`, 'Profile saved.');
}
export async function moveSave(req, env) {
  await ensureStrategy(env.DB);
  const fd = await form(req);
  const c = await getCompany(env.DB, 'id', Number(fd.get('company')));
  if (!c) return back(LIST, 'Company not found.');
  const id = Number(fd.get('id'));
  const old = id ? await env.DB.prepare(`SELECT item_id FROM co_moves WHERE id = ?`).bind(id).first() : null;
  const m = cleanMove({ ...Object.fromEntries(fd), trends: fd.getAll('trends'), item_id: old?.item_id });
  if (!m.title) return back(`${LIST}/edit?id=${c.id}#move`, 'Say what happened.');
  if (id) await updateMove(env.DB, id, m).run(); else await insertMove(env.DB, c.slug, m, 'admin').run();
  return back(`${LIST}/edit?id=${c.id}`, 'Move saved.');
}
export async function moveDelete(req, env) {
  await ensureStrategy(env.DB);
  const fd = await form(req);
  // A move made from a radar signal is kept as dismissed, so the next refresh does not bring it back.
  await env.DB.batch([env.DB.prepare(`UPDATE co_moves SET status = 'dismissed' WHERE id = ? AND item_id IS NOT NULL`).bind(Number(fd.get('id'))), env.DB.prepare(`DELETE FROM co_moves WHERE id = ? AND item_id IS NULL`).bind(Number(fd.get('id')))]);
  return back(safeBack(fd.get('back'), `${LIST}/edit?id=${Number(fd.get('company'))}`), 'Move deleted.');
}

const STRAT = `${LIST}/strategy`;
const radarState = (m, onRadar) => { const it = m.item_id ? { id: m.item_id, status: 'kept' } : onRadar.get(m.url); return it ? `<a href="/admin/radar/item?id=${it.id}">On the radar (${esc(it.status)})</a>` : m.url ? 'Not on the radar' : 'No source'; };
const radarBtn = (m, onRadar, here) => (m.url && !m.item_id && !onRadar.has(m.url) ? `<form method="post" action="${LIST}/move/radar" class="inline"><input type="hidden" name="id" value="${m.id}"><input type="hidden" name="back" value="${esc(here)}"><button class="sm" type="submit" title="Adds the source to the radar's reading queue">Send to the radar</button></form> ` : '');
const approveBtn = (m, here) => `<form method="post" action="${LIST}/move/approve" class="inline"><input type="hidden" name="id" value="${m.id}"><input type="hidden" name="back" value="${esc(here)}"><button class="sm primary" type="submit">Approve</button></form> `;
const safeBack = (v, fallback) => (typeof v === 'string' && v.startsWith(LIST) ? v : fallback);
export async function moveApprove(req, env) {
  await ensureStrategy(env.DB);
  const fd = await form(req);
  await env.DB.prepare(`UPDATE co_moves SET status = 'live' WHERE id = ?`).bind(Number(fd.get('id'))).run();
  return back(safeBack(fd.get('back'), STRAT), 'Move approved: it is on the dashboard.');
}
export async function moveToRadar(req, env) {
  await ensureStrategy(env.DB);
  const fd = await form(req);
  const m = await env.DB.prepare(`SELECT title, means, url FROM co_moves WHERE id = ?`).bind(Number(fd.get('id'))).first();
  const ok = m?.url ? await sendToRadar(env.DB, m.url, m.title, m.means) : false;
  return back(safeBack(fd.get('back'), STRAT), ok ? 'Sent to the radar. Its analyst reads the article at the next run and decides whether it is a signal.' : 'The radar already has this source.');
}
export async function refreshNow(req, env) {
  const r = await refreshCompanies(env, { force: true });
  return back(STRAT, r.note && !r.added ? r.note : `Refresh done: ${r.found} radar signals about listed companies, ${r.added} moves added.`);
}
export async function refreshSave(req, env) {
  await ensureStrategy(env.DB);
  const fd = await form(req);
  for (const k of ['co_refresh', 'co_refresh_auto', 'co_refresh_feed']) await setRadarSetting(env.DB, k, fd.get(k) === 'off' ? 'off' : 'on');
  await setRadarSetting(env.DB, 'co_refresh_day', String(Math.min(28, Math.max(1, Number(fd.get('co_refresh_day')) || 3))));
  return back(STRAT, 'Refresh settings saved.');
}
export async function strategyPage(env, url, v, badges) {
  const db = env.DB;
  await ensureStrategy(db);
  const own = (await getOwn(db)) ?? {};
  const ins = await insights(db);
  const iid = Number(url.searchParams.get('insight'));
  const it = ins.find((x) => x.id === iid) ?? {};
  const unitName = (u) => (u ? UNITS.find((x) => x.slug === u)?.title ?? u : 'Across the business');
  const list = card(`Insights (${ins.length})`, tbl('<th>Insight</th><th>Scope</th><th>Order</th><th></th>', ins.map((i) => `<tr><td><strong>${esc(i.title)}</strong><div class="muted" style="font-size:12px;max-width:520px">${esc(i.text ?? '')}</div><div class="muted" style="font-size:12px">${esc(i.companies.join(', '))}</div></td><td>${esc(unitName(i.unit))}</td><td>${i.sort}</td>
<td class="nowrap"><a class="btn sm" href="${STRAT}?insight=${i.id}#insight">Edit</a> <form method="post" action="${LIST}/insight/delete" class="inline" data-confirm="Delete this insight?"><input type="hidden" name="id" value="${i.id}"><button class="sm danger" type="submit">Delete</button></form></td></tr>`).join('') || empty(4, 'No insight yet.')), { flush: true, sub: 'Shown in "What it adds up to" on the dashboard, those for the business unit first.' });
  const iform = `<div id="insight">${card(it.id ? 'Edit the insight' : 'Add an insight', `<form method="post" action="${LIST}/insight/save">${it.id ? `<input type="hidden" name="id" value="${it.id}">` : ''}${f('Title', text('title', it.title, { required: true, max: 160 }))}${f('Text', area('text', it.text, 4))}<div class="form2">
${f('Scope', `<select name="unit"><option value="">Across the business</option>${UNITS.map((u) => `<option value="${u.slug}"${it.unit === u.slug ? ' selected' : ''}>${esc(u.title)}</option>`).join('')}</select>`)}${f('Order', text('sort', n(it.sort ?? ins.length), { type: 'number', max: 4 }))}</div>
${f('Companies', text('companies', (it.companies ?? []).join(', '), { max: 600, ph: 'michelin, goodyear' }), 'their short names from the company pages, separated by commas')}
<button type="submit" class="sm primary">${it.id ? 'Save the insight' : 'Add the insight'}</button>${it.id ? ` <a class="btn sm" href="${STRAT}">Cancel</a>` : ''}</form>`)}</div>`;
  const ownCard = card('Our own profile', `<form method="post" action="${LIST}/own">${f('Name', text('name', own.name, { max: 80 }))}${profileFields(own, true, true)}
<div class="form2">${UNITS.map((u) => f(u.title, text(`unit_${u.slug}`, own.units?.[u.slug], { max: 300 }))).join('')}</div>
<h3 style="margin:14px 0 4px;font-size:14px">Our figures per business unit</h3><p class="muted" style="margin:0 0 8px">Place "Us" on the matrix when a business unit is selected. Same measures as above, from the segment table.</p>
${UNITS.map((u) => { const b = own.bu?.[u.slug] ?? {}; return `<div class="form2">${f(`${u.title}: revenue, USD bn`, text(`bu_${u.slug}_usd`, n(b.usd), { max: 12 }))}${f('Which revenue', text(`bu_${u.slug}_usd_label`, b.usd_label, { max: 160 }))}${f('Growth, %', text(`bu_${u.slug}_growth`, n(b.growth), { max: 12 }))}${f('Which growth', text(`bu_${u.slug}_growth_label`, b.growth_label, { max: 160 }))}${f('Margin, %', text(`bu_${u.slug}_margin`, n(b.margin), { max: 12 }))}${f('Which margin', text(`bu_${u.slug}_margin_label`, b.margin_label, { max: 160 }))}</div>`; }).join('')}${f('Source', text('source', own.source, { type: 'url', max: 600 }))}<button type="submit" class="sm primary">Save our profile</button></form>`, { sub: 'The "Us" diamond on the matrix, our row on the heatmap and the panel shown first. Published figures only.' });
  const rs = await refreshSettings(db);
  const sw = (name, label, hint) => f(label, `<select name="${name}">${opts({ on: 'On', off: 'Off' }, rs[name] === 'off' ? 'off' : 'on')}</select>`, hint);
  const last = rs.last;
  const lastLine = last ? `Last run ${esc(String(last.at).slice(0, 16).replace('T', ' '))} UTC: ${last.found} radar ${last.found === 1 ? 'signal' : 'signals'} about listed companies, ${last.added} ${last.added === 1 ? 'move' : 'moves'} added${last.ai ? ', worded by the model' : last.found ? ', worded by plain rules' : ''}${last.queued ? `, ${last.queued} sent to the radar's queue` : ''}.${last.note ? ` ${esc(last.note)}` : ''}` : 'Not run yet.';
  const next = nextRefresh(rs);
  const refresh = card('Monthly refresh', `<p style="margin-top:0">${lastLine} ${next ? `Next run: ${esc(next)}.` : 'The refresh is switched off.'}</p>
<form method="post" action="${LIST}/refresh/settings"><div class="form2">${sw('co_refresh', 'Refresh every month', 'reads the signals the radar kept and turns those about listed companies into key moves')}
${f('Day of the month', text('co_refresh_day', String(rs.day), { type: 'number', max: 2 }), '1 to 28, UTC')}
${sw('co_refresh_auto', 'Show new moves at once', 'Off: they wait below for your approval')}
${sw('co_refresh_feed', 'Send high-impact moves to the radar', 'their source joins the radar\'s reading queue; the analyst decides if it is a signal')}</div>
<button type="submit" class="sm primary">Save</button></form>`, { id: 'refresh', sub: 'Runs by itself with the radar\'s Cron, inside the radar\'s daily AI budget. No paid service.', actions: `<form method="post" action="${LIST}/refresh" class="inline"><button class="sm" type="submit">Refresh now</button></form>` });
  const onRadar = await radarItemsByUrl(db);
  const all = (await db.prepare(`SELECT m.*, c.name AS company, c.id AS cid FROM co_moves m JOIN co_companies c ON c.id = m.company_id WHERE m.status != 'dismissed' ORDER BY (m.status = 'proposed') DESC, COALESCE(m.date, '') DESC, m.id DESC`).all()).results;
  const waiting = all.filter((m) => m.status === 'proposed');
  const moveRow = (m) => `<tr><td><strong>${esc(m.company)}</strong>: ${esc(m.title)}<div class="muted" style="font-size:12px;max-width:520px">${esc(MOVE_KINDS[m.kind] ?? m.kind)}. ${esc(m.means ?? '')}</div></td><td class="nowrap">${esc(m.date ?? m.period ?? '–')}</td>
<td>${pill(esc(SIGNALS[m.impact] ?? m.impact), { threat: 'bad', opportunity: 'ok', watch: 'mid' }[m.impact] ?? '')}${m.severity === 3 ? ' <span class="muted" style="font-size:12px">high</span>' : ''}<div class="muted" style="font-size:12px">${m.added_by === 'refresh' ? 'monthly refresh. ' : ''}${radarState(m, onRadar)}</div></td>
<td class="nowrap">${m.status === 'proposed' ? approveBtn(m, STRAT) : ''}${radarBtn(m, onRadar, STRAT)}<a class="btn sm" href="${LIST}/edit?id=${m.cid}&move=${m.id}#move">Edit</a> <form method="post" action="${LIST}/move/delete" class="inline" data-confirm="Delete this move?"><input type="hidden" name="id" value="${m.id}"><input type="hidden" name="company" value="${m.cid}"><input type="hidden" name="back" value="${STRAT}"><button class="sm danger" type="submit">${m.status === 'proposed' ? 'Dismiss' : 'Delete'}</button></form></td></tr>`;
  const head = '<th>Move</th><th>Date</th><th>Impact for us</th><th></th>';
  const waitCard = waiting.length ? card(`Waiting for approval (${waiting.length})`, tbl(head, waiting.map(moveRow).join('')), { flush: true, sub: 'Found by the monthly refresh. Approve to show on the dashboard, or dismiss.' }) : '';
  const live = all.filter((m) => m.status !== 'proposed');
  const allCard = card(`All key moves (${live.length})`, tbl(head, live.slice(0, 25).map(moveRow).join('') || empty(4, 'No move yet.')) + (live.length > 25 ? `<details class="co-fold" style="margin:10px 12px"><summary>The ${live.length - 25} older moves</summary>${tbl(head, live.slice(25).map(moveRow).join(''))}</details>` : ''), { id: 'moves', flush: true, sub: 'Newest first. Add a move on the company\'s own page.' });
  const due = (await db.prepare(`SELECT c.id, c.name, MAX(r.published) AS latest FROM co_companies c JOIN co_profiles p ON p.company_id = c.id LEFT JOIN co_reports r ON r.company_id = c.id WHERE c.active = 1 GROUP BY c.id HAVING latest IS NULL OR latest < date('now', '-120 days') ORDER BY latest`).all()).results;
  const dueCard = due.length ? card(`Reports due (${due.length})`, `<p style="margin-top:0">These profiled companies have no report read in the last four months. The <a href="${LIST}/analysis">automatic analysis</a> looks for their new reports when the Claude task runs; you can also add one by hand on the company's page.</p><p>${due.map((d) => `<a class="btn sm" style="margin:0 6px 6px 0" href="${LIST}/edit?id=${d.id}">${esc(d.name)}${d.latest ? ` (${esc(d.latest)})` : ''}</a>`).join('')}</p>`) : '';
  const n2 = await sectionCounts(db);
  const jump = `<nav class="co-jump" aria-label="On this page">${waiting.length ? `<a href="#waiting">Waiting for approval (${waiting.length})</a>` : ''}<a href="#insights">Insights (${ins.length})</a><a href="#own">Our own profile</a><a href="#moves">Key moves (${live.length})</a><a href="#refresh-setup">Monthly refresh setup</a></nav>`;
  const fold = (id, title, hint, inner) => `<details class="co-fold" id="${id}"${url.searchParams.get(id === 'insight' ? 'insight' : '_') ? ' open' : ''}><summary>${title} <span>${hint}</span></summary>${inner}</details>`;
  const body = `${notice(url.searchParams.get('msg'))}${jump}${waitCard ? `<div id="waiting">${waitCard}</div>` : ''}${due.length ? `<details class="co-fold" id="due"><summary>Reports due (${due.length}) <span>profiled companies with no report read in the last four months</span></summary>${dueCard}</details>` : ''}<div id="insights">${list}</div>${fold('insight', it.id ? 'Edit the insight' : 'Add an insight', 'shown in "What it adds up to"', iform)}${fold('own', 'Our own profile', 'the "Us" diamond on the matrix and our row on the heatmap', ownCard)}${allCard}<details class="co-fold" id="refresh-setup"${url.searchParams.get('msg') ? ' open' : ''}><summary>Monthly refresh setup <span>when key moves are written and whether they wait for you</span></summary>${refresh}</details>`;
  return coPage(v, 'strategy', n2, { title: 'Moves and insights', sub: 'Key moves waiting for you, the insights, our own profile and every key move. Company profiles and moves are edited on each company\'s page.', body, badges, periodic: false });
}
export async function insightSave(req, env) {
  await ensureStrategy(env.DB);
  const fd = await form(req);
  const i = cleanInsight(Object.fromEntries(fd));
  if (!i.title) return back(STRAT, 'Give the insight a title.');
  const id = Number(fd.get('id'));
  if (id) await env.DB.prepare(`UPDATE co_insights SET unit = ?, title = ?, text = ?, companies = ?, sort = ?, updated_at = datetime('now') WHERE id = ?`).bind(i.unit, i.title, i.text, i.companies, i.sort, id).run();
  else await env.DB.prepare(`INSERT INTO co_insights (unit, title, text, companies, sort, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))`).bind(i.unit, i.title, i.text, i.companies, i.sort).run();
  return back(STRAT, 'Insight saved.');
}
export async function insightDelete(req, env) {
  await ensureStrategy(env.DB);
  await env.DB.prepare(`DELETE FROM co_insights WHERE id = ?`).bind(Number((await form(req)).get('id'))).run();
  return back(STRAT, 'Insight deleted.');
}
export async function ownSave(req, env) {
  await ensureStrategy(env.DB);
  await saveOwn(env.DB, cleanOwn(Object.fromEntries(await form(req)))).run();
  return back(STRAT, 'Our profile saved.');
}
