// /admin/own: our own key data. One sheet per business unit, loaded from the Excel file or pasted from it. Loading a
// unit again replaces its figures. The figures stay in the database: they are never part of the code.
import { card, esc, notice, redirect } from '../admin-kit/index.js';
import { page } from '../admin/ui.js';
import { UNITS } from '../radar/packs.js';
import { UNIT_NAME } from '../v2/shell.js';
import { deleteSet, ownSets, saveSet } from './db.js';
import { readPaste, readXlsx } from './parse.js';
import { fmt, headline, pName, viewOf } from './model.js';
import { accessOn } from '../access.js';

export async function ownAdminPage(env, url, v, badges) {
  const sets = await ownSets(env.DB);
  const on = accessOn(env);
  const msg = url.searchParams.get('msg');
  const loaded = UNITS.map((u) => {
    const s = sets[u.slug];
    if (!s) return `<tr><td><b>${esc(UNIT_NAME[u.slug])}</b></td><td class="muted" colspan="3">Nothing loaded yet</td><td></td></tr>`;
    const w = viewOf(s);
    return `<tr><td><b>${esc(UNIT_NAME[u.slug])}</b><br><span class="muted">${esc(s.title)}</span></td><td>${s.metrics.length} metrics, ${s.periods.length} periods<br><span class="muted">${esc(s.periods.map((p) => pName(p)).join(', '))}</span></td><td>${esc(headline(w))}${w.qA && w.val('ebitda_margin', w.qA.id) !== null ? `<br><span class="muted">EBITDA margin on sales value ${esc(fmt(w.val('ebitda_margin', w.qA.id), 'pct'))}</span>` : ''}</td><td class="muted">${esc(s.uploaded_at)}${s.source ? `<br>${esc(s.source)}` : ''}</td><td style="white-space:nowrap"><a class="btn sm" href="/companies?tab=numbers&amp;bu=${u.slug}" target="_blank" rel="noopener">View</a> <form method="post" action="/admin/own/save" style="display:inline" onsubmit="return confirm('Remove the ${esc(UNIT_NAME[u.slug])} figures from the site?')"><input type="hidden" name="action" value="delete"><input type="hidden" name="unit" value="${u.slug}"><button type="submit" class="sm">Remove</button></form></td></tr>`;
  }).join('');
  const unitSelect = `<label>Business unit <select name="unit"><option value="">Read it from the sheet's title</option>${UNITS.map((u) => `<option value="${u.slug}">${esc(UNIT_NAME[u.slug])}</option>`).join('')}</select></label>`;
  const body = `${notice(msg ? decodeURIComponent(msg) : '', url.searchParams.get('bad') ? 'bad' : 'ok')}
${card('Loaded figures', `<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Unit</th><th>Sheet</th><th>Latest</th><th>Loaded</th><th></th></tr></thead><tbody>${loaded}</tbody></table></div>`, { sub: 'Once a unit is loaded, its figures show on Our numbers, Quarter, Outlook, the overview, the monthly edition, company pages, comparisons, the margins list, Markets and Alerts, and Ask the radar and the automatic analysis read them.' })}
${card('Load a sheet', `<form method="post" action="/admin/own/save" enctype="multipart/form-data"><input type="hidden" name="action" value="load">
<p>${unitSelect}</p>
<p><label>Excel file (.xlsx) <input type="file" name="file" accept=".xlsx"></label></p>
<p><label>Or paste the table from Excel<br><textarea name="paste" rows="8" style="width:100%;font-family:monospace" placeholder="Mobility - Key Data&#10;Metric&#9;Unit&#9;2025A&#9;Q1'26A&#9;Q2'26A&#9;Q3'26A&#9;Q4'26E&#9;2026E&#10;Production&#9;kt&#9;…"></textarea></label></p>
<button type="submit" class="sm primary">Load the figures</button></form>`, { sub: 'One table: a title naming the unit, a header row with the periods (2025A, Q1\'26A, Q4\'26E, 2026E; months such as Jan\'26A also work), then one row per metric with its unit of measure. A is actual, E estimate, B budget. Variance columns are ignored: changes are worked out from the periods. Loading a unit again replaces its figures.' })}
${card('Who can see them', on ? '<p style="margin:0">Only people who have the site\'s password (the Worker secret ADMIN_PASSWORD). The site is closed to search engines. The figures are kept in the database only, never in the code, which is public on GitHub.</p>' : '<p style="margin:0"><b>The site has no password yet, so figures cannot be loaded.</b> Add the secret <b>ADMIN_PASSWORD</b> to the Worker (Cloudflare dashboard, Workers, fibers-radar, Settings, Variables and secrets), then come back to this page.</p>')}`;
  return page(v, { title: 'Our own numbers', body, badges, periodic: false });
}

const back = (m, bad = false) => redirect(`/admin/own?msg=${encodeURIComponent(m)}${bad ? '&bad=1' : ''}`);

export async function ownAdminSave(request, env) {
  const fd = await request.formData();
  const a = String(fd.get('action') ?? '');
  const unit = UNITS.some((u) => u.slug === fd.get('unit')) ? String(fd.get('unit')) : '';
  if (a === 'delete' && unit) { await deleteSet(env.DB, unit); return back(`${UNIT_NAME[unit]} figures removed.`); }
  if (a !== 'load') return back('Nothing to do.', true);
  if (!accessOn(env)) return back('Set the site password first: add the secret ADMIN_PASSWORD to the Worker. Internal figures are not loaded on an open site.', true);
  const file = fd.get('file');
  let table, source = 'Pasted';
  try {
    if (file && typeof file === 'object' && file.size > 0) {
      if (file.size > 5e6) return back('The file is larger than 5 MB. Keep only the key data sheet.', true);
      table = await readXlsx(await file.arrayBuffer());
      source = String(file.name ?? 'Excel file');
    } else if (String(fd.get('paste') ?? '').trim()) table = readPaste(String(fd.get('paste')));
    else return back('Choose an Excel file or paste the table.', true);
  } catch (e) {
    return back(`The file could not be read (${String(e?.message ?? e).slice(0, 80)}). Save it as .xlsx, or paste the table instead.`, true);
  }
  if (table.error) return back(table.error, true);
  const u = unit || table.unit;
  if (!u) return back('The sheet\'s title does not name a unit. Choose the business unit and load again.', true);
  await saveSet(env.DB, u, table, source);
  return back(`${UNIT_NAME[u]}: ${table.metrics.length} metrics over ${table.periods.length} periods loaded.`);
}
