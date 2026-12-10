// /admin/markets: the market series, where they come from, when they were last fetched, and the switches.
// Series can be paused, tested, added from FRED, Eurostat or the ECB, or typed by hand from a public source.
import { card, esc, notice, redirect } from '../admin-kit/index.js';
import { page } from '../admin/ui.js';
import { setRadarSetting } from '../admin-kit/radar-db.js';
import { UNITS } from '../radar/packs.js';
import { GROUPS, SOURCE_NAME, sourceUrl } from './catalog.js';
import { ensureMarkets, getSeries, listSeries, saveObs } from './db.js';
import { marketsTick, refreshOne } from './fetch.js';
import { marketData, fmt, fmtChg } from './brief.js';

const CODE = { automotive: 'MOB', lifestyle: 'LS', nonwovens: 'HYG' };
const setting = async (db, k, d) => (await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(k).first().catch(() => null))?.value ?? d;

export async function marketsAdminPage(env, url, v, badges) {
  const db = env.DB;
  await ensureMarkets(db);
  const on = await setting(db, 'mk_enabled', 'on');
  const all = await listSeries(db, { all: true });
  const figs = new Map((await marketData(db)).map((s) => [s.id, s]));
  const ok = all.filter((s) => s.status === 'ok').length, bad = all.filter((s) => s.status === 'error');
  const msg = url.searchParams.get('msg');
  const status = card('Status', `<p style="margin:0 0 10px">${all.filter((s) => s.enabled).length} series followed, ${ok} fetched, ${bad.length} failing. Fetching is <b>${on === 'on' ? 'on' : 'paused'}</b>: a few series every half hour, each once a day. ${env.FRED_API_KEY ? 'FRED uses the API key (secret FRED_API_KEY).' : 'FRED is read from its public download; a free API key, saved as the Worker secret FRED_API_KEY, makes it sturdier.'}</p>
<p style="margin:0 0 10px">Once a month, from the 6th, the month's market moves go to the radar as one source item ("Market data, month"); the analyst reads it like any article and ties it to trends. The companies analysis, the results agent and Ask the radar get the latest figures with each call.</p>
<form method="post" action="/admin/markets/save" style="display:inline"><input type="hidden" name="action" value="fetch"><button type="submit" class="sm primary">Fetch 10 now</button></form>
<form method="post" action="/admin/markets/save" style="display:inline"><input type="hidden" name="action" value="toggle"><button type="submit" class="sm">${on === 'on' ? 'Pause fetching' : 'Resume fetching'}</button></form>`);
  const rows = all.map((s) => {
    const f = figs.get(s.id);
    const last = f?.last ? `${esc(fmt(f.last.value))} <span class="muted">${esc(s.unit ?? '')}, ${esc(f.last.date)}</span>${f.chg3 != null ? `<br><span class="muted">${esc(fmtChg(s, f.chg3))} 3m, ${esc(fmtChg(s, f.chg12))} 1y</span>` : ''}` : '<span class="muted">No data</span>';
    const st = s.status === 'error' ? `<span style="color:var(--bad, #b42318)">${esc(s.error ?? 'error')}</span>` : s.status === 'ok' ? `<span class="muted">Fetched ${esc(s.fetched_at ?? '')}</span>` : '<span class="muted">Not fetched yet</span>';
    const src = s.source === 'typed' ? `Typed${s.note ? `: ${esc(s.note)}` : ''}` : `<a href="${esc(sourceUrl(s))}" target="_blank" rel="noopener">${esc(SOURCE_NAME[s.source])}</a> <code style="font-size:11px">${esc(s.code)}</code>`;
    const act = (a, label) => `<form method="post" action="/admin/markets/save" style="display:inline"><input type="hidden" name="action" value="${a}"><input type="hidden" name="id" value="${esc(s.id)}"><button type="submit" class="sm">${label}</button></form>`;
    return `<tr${s.enabled ? '' : ' style="opacity:.55"'}><td><b>${esc(s.label)}</b><br><span class="muted">${esc(GROUPS[s.grp]?.label ?? s.grp)}${s.units.length ? `, ${s.units.map((u) => CODE[u] ?? u).join(' ')}` : ', all units'}</span></td><td>${src}</td><td>${last}</td><td style="max-width:260px">${st}</td><td style="white-space:nowrap">${s.source !== 'typed' ? act('test', 'Fetch') : ''} ${act('enable', s.enabled ? 'Pause' : 'Follow')} ${s.added_by !== 'catalogue' ? act('delete', 'Delete') : ''}</td></tr>`;
  }).join('');
  const table = card('Series', `<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Series</th><th>Source</th><th>Latest</th><th>Last fetch</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`, { sub: 'Paused series stay in the list and keep their data, but leave the pages and the agents.' });
  const unitBoxes = UNITS.map((u) => `<label style="margin-right:10px"><input type="checkbox" name="units" value="${u.slug}"> ${esc(u.title)}</label>`).join('');
  const add = card('Add a series', `<form method="post" action="/admin/markets/save"><input type="hidden" name="action" value="add">
<p><label>Source <select name="source"><option value="fred">FRED</option><option value="eurostat">Eurostat</option><option value="ecb">ECB</option><option value="typed">Typed by hand</option></select></label>
<label>Code <input name="code" placeholder="DCOILBRENTEU, or sts_inpr_m?geo=EU27_2020&amp;nace_r2=C13&amp;unit=I21&amp;s_adj=SCA, or FM/D.U2.EUR.4F.KR.DFR.LEV" style="width:520px"></label></p>
<p><label>Name <input name="label" required style="width:340px"></label> <label>Unit <input name="unit" placeholder="USD a tonne" style="width:160px"></label>
<label>Group <select name="grp">${Object.entries(GROUPS).map(([k, g]) => `<option value="${k}">${esc(g.label)}</option>`).join('')}</select></label>
<label>Change read as <select name="read"><option value="pct">percent</option><option value="pts">points (for rates in %)</option></select></label></p>
<p>Units: ${unitBoxes} <span class="muted">(none ticked: all units)</span></p>
<p><label>Where it comes from (typed series) <input name="note" placeholder="Public source and link, such as a company release or a government statistic" style="width:520px"></label></p>
<button type="submit" class="sm primary">Add the series</button></form>`, { sub: 'Only free public sources. Paid price assessments (ICIS, Platts, CCF, Argus) cannot go on this site: it has no password.' });
  const typed = all.filter((s) => s.source === 'typed');
  const values = typed.length ? card('Values of typed series', `<form method="post" action="/admin/markets/save"><input type="hidden" name="action" value="values"><p><label>Series <select name="id">${typed.map((s) => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('')}</select></label></p><p><textarea name="values" rows="6" style="width:100%;font-family:monospace" placeholder="2026-10-31,1065&#10;2026-11-30,1010"></textarea></p><button type="submit" class="sm primary">Save the values</button></form>`, { sub: 'One line per date: YYYY-MM-DD,value. A date already there is replaced.' }) : '';
  const body = `${notice(msg ? decodeURIComponent(msg) : '')}${status}${table}${add}${values}`;
  return page(v, { title: 'Market data', body, badges, periodic: false });
}

const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
const back = (m) => redirect(`/admin/markets?msg=${encodeURIComponent(m)}`);

export async function marketsAdminSave(request, env) {
  const db = env.DB;
  await ensureMarkets(db);
  const fd = await request.formData();
  const a = String(fd.get('action') ?? '');
  const id = String(fd.get('id') ?? '');
  if (a === 'toggle') { const on = await setting(db, 'mk_enabled', 'on'); await setRadarSetting(db, 'mk_enabled', on === 'on' ? 'off' : 'on'); return back(on === 'on' ? 'Fetching paused.' : 'Fetching resumed.'); }
  if (a === 'fetch') { const r = await marketsTick(env, { max: 10, force: true }); return back(`Fetched ${r.ok} of ${r.ran}.${r.errors?.length ? ` Failed: ${r.errors.join('; ')}` : ''}`); }
  const s = id ? await getSeries(db, id) : null;
  if (a === 'test' && s) { const r = await refreshOne(db, env, s); return back(r.ok ? `${s.label}: ${r.n} points, latest ${r.last.value} on ${r.last.date}.` : `${s.label}: ${r.error}`); }
  if (a === 'enable' && s) { await db.prepare(`UPDATE mk_series SET enabled = ? WHERE id = ?`).bind(s.enabled ? 0 : 1, id).run(); return back(`${s.label}: ${s.enabled ? 'paused' : 'followed'}.`); }
  if (a === 'delete' && s && s.added_by !== 'catalogue') { await db.batch([db.prepare(`DELETE FROM mk_obs WHERE series_id = ?`).bind(id), db.prepare(`DELETE FROM mk_series WHERE id = ?`).bind(id)]); return back(`${s.label}: deleted with its data.`); }
  if (a === 'add') {
    const source = ['fred', 'eurostat', 'ecb', 'typed'].includes(String(fd.get('source'))) ? String(fd.get('source')) : '';
    const label = String(fd.get('label') ?? '').trim().slice(0, 140);
    const code = String(fd.get('code') ?? '').trim().slice(0, 300);
    if (!source || !label || (source !== 'typed' && !code)) return back('Give a source, a name and, except for typed series, a code.');
    const grp = GROUPS[String(fd.get('grp'))] ? String(fd.get('grp')) : 'macro';
    const units = fd.getAll('units').map(String).filter((u) => UNITS.some((x) => x.slug === u));
    const nid = `x_${slugify(label)}`;
    await db.prepare(`INSERT INTO mk_series (id, source, code, label, unit, grp, units, read, note, added_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin') ON CONFLICT(id) DO UPDATE SET source = excluded.source, code = excluded.code, label = excluded.label, unit = excluded.unit, grp = excluded.grp, units = excluded.units, read = excluded.read, note = excluded.note`)
      .bind(nid, source, code || 'typed', label, String(fd.get('unit') ?? '').slice(0, 60), grp, JSON.stringify(units), fd.get('read') === 'pts' ? 'pts' : 'pct', String(fd.get('note') ?? '').slice(0, 300)).run();
    if (source === 'typed') return back(`${label} added. Type its values below.`);
    const r = await refreshOne(db, env, await getSeries(db, nid));
    return back(r.ok ? `${label} added: ${r.n} points, latest ${r.last.value} on ${r.last.date}.` : `${label} added, but the first fetch failed: ${r.error}`);
  }
  if (a === 'values' && s?.source === 'typed') {
    const obs = String(fd.get('values') ?? '').split(/\r?\n/).map((l) => l.split(/[,;\t]/).map((x) => x.trim())).filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Number(v)) && v !== '').map(([d, v]) => ({ date: d, value: Number(v) }));
    if (!obs.length) return back('No line read: use YYYY-MM-DD,value.');
    await saveObs(db, s.id, obs);
    await db.prepare(`UPDATE mk_series SET fetched_at = datetime('now'), status = 'ok', error = NULL WHERE id = ?`).bind(s.id).run();
    return back(`${s.label}: ${obs.length} values saved.`);
  }
  return back('Nothing to do.');
}
