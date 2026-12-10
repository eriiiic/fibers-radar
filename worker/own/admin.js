// /admin/own: our own key data. One sheet per business unit, loaded from the Excel file or pasted from it. Loading a
// unit again replaces its figures. The figures stay in the database: they are never part of the code.
import { card, esc, notice, redirect } from '../admin-kit/index.js';
import { page } from '../admin/ui.js';
import { OWN_UNITS, deleteSet, ownSets, saveSet } from './db.js';
import { combine, readPaste, readWorkbook } from './parse.js';
import { OWN_NAME as UNIT_NAME, fmt, headline, pName, viewOf } from './model.js';

const LIST = OWN_UNITS.map((slug) => ({ slug }));
import { accessOn } from '../access.js';

export async function ownAdminPage(env, url, v, badges) {
  const sets = await ownSets(env.DB);
  const on = accessOn(env);
  const msg = url.searchParams.get('msg');
  const loaded = LIST.map((u) => {
    const s = sets[u.slug];
    if (!s) return `<tr><td><b>${esc(UNIT_NAME[u.slug])}</b></td><td class="muted" colspan="3">Nothing loaded yet</td><td></td></tr>`;
    const w = viewOf(s);
    return `<tr><td><b>${esc(UNIT_NAME[u.slug])}</b><br><span class="muted">${esc(s.title)}</span></td><td>${s.metrics.length} metrics, ${s.periods.length} periods<br><span class="muted">${esc(s.periods.map((p) => pName(p)).join(', '))}</span></td><td>${esc(headline(w))}${w.qA && w.val('ebitda_margin', w.qA.id) !== null ? `<br><span class="muted">EBITDA margin on sales value ${esc(fmt(w.val('ebitda_margin', w.qA.id), 'pct'))}</span>` : ''}</td><td class="muted">${esc(s.uploaded_at)}${s.source ? `<br>${esc(s.source)}` : ''}</td><td style="white-space:nowrap"><a class="btn sm" href="/companies?tab=numbers${u.slug === 'fibers' ? '' : `&amp;bu=${u.slug}`}" target="_blank" rel="noopener">View</a> <form method="post" action="/admin/own/save" style="display:inline" onsubmit="return confirm('Remove the ${esc(UNIT_NAME[u.slug])} figures from the site?')"><input type="hidden" name="action" value="delete"><input type="hidden" name="unit" value="${u.slug}"><button type="submit" class="sm">Remove</button></form></td></tr>`;
  }).join('');
  const unitSelect = `<label>Business unit <select name="unit"><option value="">Read it from the sheet (title or sheet name)</option>${LIST.map((u) => `<option value="${u.slug}">${esc(UNIT_NAME[u.slug])}</option>`).join('')}</select></label>`;
  const body = `${notice(msg ? decodeURIComponent(msg) : '', url.searchParams.get('bad') ? 'bad' : 'ok')}
${card('Loaded figures', `<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Unit</th><th>Sheet</th><th>Latest</th><th>Loaded</th><th></th></tr></thead><tbody>${loaded}</tbody></table></div>`, { sub: 'Once a unit is loaded, its figures show on Our numbers, Quarter, Outlook, the overview, the monthly edition, company pages, comparisons, the margins list, Markets and Alerts, and Ask the radar and the automatic analysis read them.' })}
${card('Load a sheet', `<form method="post" action="/admin/own/save" enctype="multipart/form-data"><input type="hidden" name="action" value="load">
<p>${unitSelect}</p>
<p><label>Excel file (.xlsx) <input type="file" name="file" accept=".xlsx"></label></p>
<p><label>Or paste the table from Excel<br><textarea name="paste" rows="8" style="width:100%;font-family:monospace" placeholder="Mobility - Key Data&#10;Metric&#9;Unit&#9;2025A&#9;Q1'26A&#9;Q2'26A&#9;Q3'26A&#9;Q4'26E&#9;2026E&#10;Production&#9;kt&#9;…"></textarea></label></p>
<button type="submit" class="sm primary">Load the figures</button></form>`, { sub: 'A whole workbook loads in one go: one sheet per unit, named MO (Mobility), LS (Lifestyle), NWF and NW (combined as Hygiene) and Conso (the Fibers total), or with a title naming the unit. Each sheet is one table: a header row with the periods (2025A, Q1\'26A, Q4\'26E, 2026E; months such as Jan\'26A also work), then one row per metric with its unit of measure. A is actual, E estimate, B budget. Variance columns are ignored: changes are worked out from the periods. Loading a unit again replaces its figures.' })}
${card('Who can see them', on ? '<p style="margin:0">Only people who have the site\'s password (the Worker secret ADMIN_PASSWORD). The site is closed to search engines. The figures are kept in the database only, never in the code, which is public on GitHub.</p>' : '<p style="margin:0"><b>The site has no password yet, so figures cannot be loaded.</b> Add the secret <b>ADMIN_PASSWORD</b> to the Worker (Cloudflare dashboard, Workers, fibers-radar, Settings, Variables and secrets), then come back to this page.</p>')}`;
  return page(v, { title: 'Our own numbers', body, badges, periodic: false });
}

const back = (m, bad = false) => redirect(`/admin/own?msg=${encodeURIComponent(m)}${bad ? '&bad=1' : ''}`);

export async function ownAdminSave(request, env) {
  const fd = await request.formData();
  const a = String(fd.get('action') ?? '');
  const unit = OWN_UNITS.includes(String(fd.get('unit'))) ? String(fd.get('unit')) : '';
  if (a === 'delete' && unit) { await deleteSet(env.DB, unit); return back(`${UNIT_NAME[unit]} figures removed.`); }
  if (a !== 'load') return back('Nothing to do.', true);
  if (!accessOn(env)) return back('Set the site password first: add the secret ADMIN_PASSWORD to the Worker. Internal figures are not loaded on an open site.', true);
  const file = fd.get('file');
  let tables, skipped = [], source = 'Pasted';
  try {
    if (file && typeof file === 'object' && file.size > 0) {
      if (file.size > 5e6) return back('The file is larger than 5 MB. Keep only the key data sheets.', true);
      ({ tables, skipped } = await readWorkbook(await file.arrayBuffer()));
      source = String(file.name ?? 'Excel file');
      if (!tables.length) return back('No sheet of the file holds a key-data table: each needs a header row with periods such as 2025A, Q1\'26A, 2026E.', true);
    } else if (String(fd.get('paste') ?? '').trim()) {
      const t = readPaste(String(fd.get('paste')));
      if (t.error) return back(t.error, true);
      tables = [t];
    } else return back('Choose an Excel file or paste the table.', true);
  } catch (e) {
    return back(`The file could not be read (${String(e?.message ?? e).slice(0, 80)}). Save it as .xlsx, or paste the table instead.`, true);
  }
  // One table: the chosen unit wins. A workbook: each sheet goes to its own unit; two sheets of one unit are combined.
  if (tables.length === 1 && unit) tables[0].unit = unit;
  const unknown = tables.filter((t) => !t.unit).map((t) => t.sheet ?? 'the table');
  const done = [];
  for (const u of OWN_UNITS) {
    const mine = tables.filter((t) => t.unit === u);
    if (!mine.length) continue;
    const t = combine(mine, u === 'nonwovens' && mine.length > 1 ? `Hygiene (${mine.map((x) => x.sheet).join(' + ')} combined)` : '');
    await saveSet(env.DB, u, t, mine.length > 1 || mine[0].sheet ? `${source}, ${mine.length > 1 ? 'sheets' : 'sheet'} ${mine.map((x) => x.sheet).join(' + ')}` : source);
    done.push(`${UNIT_NAME[u]}${mine.length > 1 ? ` (${mine.map((x) => x.sheet).join(' + ')} combined)` : ''}: ${t.metrics.length} metrics over ${t.periods.length} periods`);
  }
  if (!done.length) return back(tables.length === 1 ? 'The sheet does not name a unit. Choose the business unit and load again.' : `No sheet names a unit (${unknown.join(', ')}). Name the sheets MO, LS, NWF, NW and Conso.`, true);
  const left = [...unknown, ...skipped];
  return back(`${done.join('. ')} loaded.${left.length ? ` Not loaded: ${left.join(', ')} (no unit named, or no table).` : ''}`);
}
