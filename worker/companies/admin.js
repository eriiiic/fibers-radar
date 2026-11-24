// /admin/companies: the editable list of customers and competitors, their reports and the reading per business unit.
import { card, empty, esc, notice, pill, redirect, tbl } from '../admin-kit/index.js';
import { page } from '../admin/ui.js';
import { UNITS } from '../radar/packs.js';
import { KINDS, ROLES, TIERS, cleanCompany, cleanReport, ensureCompanies, getCompany, insertCompany, listCompanies, readings, updateCompany, upsertReport } from './db.js';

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
  await ensureCompanies(db);
  const unit = url.searchParams.get('bu') ?? '';
  const role = url.searchParams.get('role') ?? '';
  const all = await listCompanies(db, { all: true });
  const rows = all.filter((c) => (!unit || c.units.includes(unit)) && (!role || c.role === role || c.role === 'both'));
  const q = (p) => { const s = new URLSearchParams({ ...(unit && { bu: unit }), ...(role && { role }), ...p }); for (const [k, val] of [...s]) if (!val) s.delete(k); const t = s.toString(); return `${LIST}${t ? `?${t}` : ''}`; };
  const chip = (href, label, on, count) => `<a class="btn sm${on ? ' primary' : ''}" href="${href}">${esc(label)}${count == null ? '' : ` (${count})`}</a>`;
  const filters = `<p style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px">${chip(q({ bu: '' }), 'All units', !unit, all.length)}${UNITS.map((u) => chip(q({ bu: u.slug }), u.short, unit === u.slug, all.filter((c) => c.units.includes(u.slug)).length)).join('')}
<span style="width:12px"></span>${chip(q({ role: '' }), 'Customers and competitors', !role)}${chip(q({ role: 'customer' }), 'Customers', role === 'customer')}${chip(q({ role: 'competitor' }), 'Competitors', role === 'competitor')}</p>`;
  const table = tbl('<th style="min-width:260px">Company</th><th>Role</th><th>Units</th><th>Country</th><th>Ticker</th><th>Reports read</th><th></th>',
    rows.map((c) => `<tr${c.active ? '' : ' class="muted"'}><td><a href="${LIST}/edit?id=${c.id}"><strong>${esc(c.name)}</strong></a><div class="muted" style="font-size:12px;max-width:420px">${esc(c.what ?? '')}</div></td>
<td>${pill(esc(ROLES[c.role] ?? c.role), ROLE_TONE[c.role] ?? '')}${c.tier === 'indirect' ? ' <span class="muted" style="font-size:12px">indirect</span>' : ''}</td>
<td>${c.units.map((u) => esc(UNITS.find((x) => x.slug === u)?.short ?? u)).join(', ') || '–'}</td><td>${esc(c.country ?? '–')}</td><td class="nowrap">${esc(c.ticker ?? (c.listed ? 'listed' : 'not listed'))}</td>
<td>${c.reports ? `${c.reports}<div class="muted" style="font-size:12px">latest ${esc(c.latest?.period ?? '')}</div>` : '–'}</td>
<td class="nowrap"><a class="btn sm" href="${LIST}/edit?id=${c.id}">Edit</a>
<form method="post" action="${LIST}/toggle" class="inline"><input type="hidden" name="id" value="${c.id}"><button class="sm" type="submit">${c.active ? 'Hide' : 'Show'}</button></form></td></tr>`).join('') || empty(7, 'No company matches.'));
  const add = card('Add a company', `<form method="post" action="${LIST}/save">${companyFields()}<button type="submit" class="sm primary">Add the company</button></form>`, { sub: 'It appears on the public page at once. Reports are added on the company\'s own page.' });
  const read = await readings(db);
  const reading = card('The economic reading per business unit', `<form method="post" action="${LIST}/reading">${UNITS.map((u) => f(u.title, area(`reading_${u.slug}`, read[u.slug], 7), 'what the reports say together; blank lines make paragraphs')).join('')}<button type="submit" class="sm primary">Save the readings</button></form>`, { sub: 'Shown at the top of the public page for each business unit.' });
  const body = `${notice(url.searchParams.get('msg'))}${card(`Customers and competitors (${rows.length})`, filters + table, { flush: false, actions: '<a class="btn sm" href="/companies" target="_blank" rel="noopener">Open the public page</a>' })}${add}${reading}`;
  return page(v, { title: 'Customers and competitors', sub: 'Who buys from the Fibers business, who competes with it, and what their reports say.', body, badges, periodic: false });
}

const lines = (s) => String(s ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

export async function companyEditPage(env, url, v, badges) {
  const db = env.DB;
  await ensureCompanies(db);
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
  const body = `${notice(url.searchParams.get('msg'))}<p><a href="${LIST}">Back to the list</a></p>${details}${reports}${addReport}`;
  return page(v, { title: c.name, sub: `${ROLES[c.role]}${c.country ? `, ${c.country}` : ''}`, body, badges, periodic: false });
}

export async function companySave(req, env) {
  const db = env.DB;
  await ensureCompanies(db);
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
  await ensureCompanies(env.DB);
  const id = Number((await form(req)).get('id'));
  await env.DB.prepare(`UPDATE co_companies SET active = 1 - active, updated_at = datetime('now') WHERE id = ?`).bind(id).run();
  return redirect(LIST);
}
export async function companyDelete(req, env) {
  await ensureCompanies(env.DB);
  const id = Number((await form(req)).get('id'));
  await env.DB.batch([env.DB.prepare(`DELETE FROM co_reports WHERE company_id = ?`).bind(id), env.DB.prepare(`DELETE FROM co_companies WHERE id = ?`).bind(id)]);
  return back(LIST, 'Company deleted.');
}
export async function reportSave(req, env) {
  const db = env.DB;
  await ensureCompanies(db);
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
export async function reportDelete(req, env) {
  await ensureCompanies(env.DB);
  const fd = await form(req);
  await env.DB.prepare(`DELETE FROM co_reports WHERE id = ?`).bind(Number(fd.get('id'))).run();
  return back(`${LIST}/edit?id=${Number(fd.get('company'))}`, 'Report deleted.');
}
export async function readingSave(req, env) {
  await ensureCompanies(env.DB);
  const fd = await form(req);
  await env.DB.batch(UNITS.map((u) => env.DB.prepare(`INSERT INTO co_readings (unit, text, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(unit) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at`).bind(u.slug, String(fd.get(`reading_${u.slug}`) ?? '').trim().slice(0, 4000))));
  return back(LIST, 'Readings saved.');
}
