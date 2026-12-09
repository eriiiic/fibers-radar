// Fetching market series from free public sources. FRED: the public CSV download (no key), or the API when the Worker
// has a FRED_API_KEY secret (free from fredaccount.stlouisfed.org). Eurostat: the dissemination API (JSON-stat, no
// key). ECB: the data portal (CSV, no key). Each call fetches one series; a Cron tick fetches a few.
import { ensureMarkets, lastDate, listSeries, saveObs } from './db.js';

const UA = { 'user-agent': 'FibersRadar/1.0 (internal market dashboard)' };
const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const monthStart = (p) => (/^\d{4}-\d{2}$/.test(p) ? `${p}-01` : /^\d{4}-Q([1-4])$/.test(p) ? `${p.slice(0, 4)}-${String((Number(p.slice(-1)) - 1) * 3 + 1).padStart(2, '0')}-01` : /^\d{4}M\d{2}$/.test(p) ? `${p.slice(0, 4)}-${p.slice(5)}-01` : p);

/** FRED CSV: a header line (observation_date or DATE, then the series), "." for a missing value. */
export function parseFredCsv(csv) {
  const lines = String(csv).trim().split(/\r?\n/);
  if (lines.length < 2 || !/date/i.test(lines[0])) return [];
  return lines.slice(1).flatMap((l) => { const [d, v] = l.split(','); const n = Number(v); return okDate(d) && v !== '.' && v !== '' && Number.isFinite(n) ? [{ date: d, value: n }] : []; });
}
export function parseFredJson(j) {
  return (j?.observations ?? []).flatMap((o) => { const n = Number(o.value); return okDate(o.date) && o.value !== '.' && Number.isFinite(n) ? [{ date: o.date, value: n }] : []; });
}
/** Eurostat JSON-stat 2.0: values are keyed by their position in the row-major grid of dimensions (id, size). Every
 *  dimension but time is pinned by the query; if one still has several categories, its first one is read. */
export function parseEurostat(j) {
  const ids = j?.id, size = j?.size, idx = j?.dimension?.time?.category?.index;
  if (!Array.isArray(ids) || !Array.isArray(size) || !idx || !j.value) return [];
  const t = ids.indexOf('time');
  if (t < 0) return [];
  let stride = 1;
  for (let k = ids.length - 1; k > t; k--) stride *= size[k];
  return Object.entries(idx).flatMap(([p, i]) => {
    const v = j.value[i * stride];
    const n = Number(v); const d = monthStart(p);
    return okDate(d) && v != null && Number.isFinite(n) ? [{ date: d, value: n }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
}
/** ECB csvdata: TIME_PERIOD and OBS_VALUE columns. */
export function parseEcbCsv(csv) {
  const lines = String(csv).trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const head = lines[0].split(',');
  const ti = head.indexOf('TIME_PERIOD'), vi = head.indexOf('OBS_VALUE');
  if (ti < 0 || vi < 0) return [];
  return lines.slice(1).flatMap((l) => { const c = l.split(','); const d = monthStart(c[ti]); const n = Number(c[vi]); return okDate(d) && c[vi] !== '' && Number.isFinite(n) ? [{ date: d, value: n }] : []; });
}

async function get(url, accept) {
  const res = await fetch(url, { headers: { ...UA, accept }, cf: { cacheTtl: 3600 } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

/** One series from its source, since a date. Throws with a short reason. */
export async function fetchSeries(s, since, env = {}) {
  if (s.source === 'fred') {
    if (env.FRED_API_KEY) {
      const u = new URL('https://api.stlouisfed.org/fred/series/observations');
      u.searchParams.set('series_id', s.code); u.searchParams.set('api_key', env.FRED_API_KEY); u.searchParams.set('file_type', 'json'); u.searchParams.set('observation_start', since);
      try { return parseFredJson(await (await get(u, 'application/json')).json()); } catch (e) { throw new Error(`FRED ${s.code}: ${String(e.message).split(env.FRED_API_KEY).join('***')}`); }
    }
    const csv = await (await get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(s.code)}&cosd=${since}`, 'text/csv')).text();
    if (/<html/i.test(csv.slice(0, 200))) throw new Error(`FRED ${s.code}: the download page answered instead of data`);
    return parseFredCsv(csv);
  }
  if (s.source === 'eurostat') {
    const [ds, q = ''] = String(s.code).split('?');
    const u = `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/${encodeURIComponent(ds)}?${q}&format=JSON&lang=EN&sinceTimePeriod=${since.slice(0, 7)}`;
    return parseEurostat(await (await get(u, 'application/json')).json());
  }
  if (s.source === 'ecb') {
    const [flow, key] = String(s.code).split('/');
    const u = `https://data-api.ecb.europa.eu/service/data/${encodeURIComponent(flow)}/${key}?format=csvdata&startPeriod=${since}`;
    return parseEcbCsv(await (await get(u, 'text/csv')).text());
  }
  return []; // typed series are entered in the admin
}

const DAY = 864e5;
/** Fetch one series and store it; records the outcome on the series. */
export async function refreshOne(db, env, s) {
  const last = await lastDate(db, s.id);
  // First time: five years. Then from four months before the last point, so revisions come in.
  const since = new Date((last ? Date.parse(`${last}T00:00:00Z`) - 120 * DAY : Date.now() - 5 * 366 * DAY)).toISOString().slice(0, 10);
  try {
    const obs = await fetchSeries(s, since, env);
    if (!obs.length) throw new Error('no data in the answer');
    const n = await saveObs(db, s.id, obs);
    await db.prepare(`UPDATE mk_series SET fetched_at = datetime('now'), status = 'ok', error = NULL WHERE id = ?`).bind(s.id).run();
    return { id: s.id, ok: true, n, last: obs.at(-1) };
  } catch (e) {
    const error = String(e?.message ?? e).slice(0, 300);
    await db.prepare(`UPDATE mk_series SET fetched_at = datetime('now'), status = 'error', error = ? WHERE id = ?`).bind(error, s.id).run();
    return { id: s.id, ok: false, error };
  }
}

/** A Cron tick: the few enabled series not fetched for 20 hours (errors retried after 6), oldest first. */
export async function marketsTick(env, { max = 6, force = false } = {}) {
  const db = env.DB;
  await ensureMarkets(db);
  const on = (await db.prepare(`SELECT value FROM radar_settings WHERE key = 'mk_enabled'`).first().catch(() => null))?.value ?? 'on';
  if (on !== 'on' && !force) return { ran: 0, note: 'market data paused' };
  const due = (await listSeries(db)).filter((s) => s.source !== 'typed' && (force || !s.fetched_at || Date.now() - Date.parse(`${s.fetched_at.replace(' ', 'T')}Z`) > (s.status === 'error' ? 6 : 20) * 3600e3))
    .sort((a, b) => String(a.fetched_at ?? '').localeCompare(String(b.fetched_at ?? ''))).slice(0, max);
  const out = [];
  for (const s of due) out.push(await refreshOne(db, env, s));
  return { ran: out.length, ok: out.filter((r) => r.ok).length, errors: out.filter((r) => !r.ok).map((r) => `${r.id}: ${r.error}`) };
}
