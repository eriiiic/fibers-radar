// The Activity page (/admin/radar/activity) is in the shared admin kit (admin-kit/radar-activity.js), with the radar's
// own jobs. This file adds the site's jobs: the key moves refresh, the profiles and insights, the quarterly results
// agent and the market data, with their schedule and what is running, in the kit's format.
import { nextRefresh, refreshCompanies, refreshSettings } from '../companies/refresh.js';
import { analysisSettings, analysisTick, ensureAnalysis, openRun } from '../companies/analysis.js';
import { agentQueue, agentSettings, runOne } from '../companies/results-agent.js';
import { marketsTick } from '../markets/fetch.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The site's jobs. run(env) does one run and returns { status, summary }; inAll puts it in "Run all". */
export const SITE_JOBS = [
  { id: 'refresh', group: 'Companies and news', label: 'Key moves refresh', what: 'Turns kept signals that name a listed customer or competitor into key moves.', ai: true, inAll: true,
    run: async (env) => { const r = await refreshCompanies(env, { force: true }); return { status: r.note && !r.added && !r.found ? 'skipped' : 'ok', summary: r.note && !r.added ? r.note : `${r.found} signals about listed companies, ${r.added} moves added` }; } },
  { id: 'analysis', group: 'Companies and news', label: 'Profiles and insights', what: 'Rewrites company profiles that are out of date, then the insights. A run goes on by itself at each Cron tick.', ai: true, inAll: true,
    run: async (env) => {
      await ensureAnalysis(env.DB);
      const s = await analysisSettings(env.DB);
      if (s.co_engine === 'claude') return { status: 'skipped', summary: 'Profiles are written by the scheduled Claude task, which is off: switch "Who writes" to the site model in Analysis proposals' };
      if (!s.run) await openRun(env.DB, { insights: true });
      const t = await analysisTick(env, { batch: 1 });
      return { status: t.note && !t.calls ? 'skipped' : 'ok', summary: t.note || `${t.calls} AI calls, ${t.proposed} proposals, ${t.applied} published; the run goes on by itself` };
    } },
  { id: 'results', group: 'Figures', label: 'Quarterly results', what: 'Brings the next due company\'s results block up to date from its figures page and its results release.', ai: true, inAll: true,
    run: async (env) => {
      const q = (await agentQueue(env.DB, await agentSettings(env.DB))).find((x) => x.due);
      if (!q) return { status: 'skipped', summary: 'No company is due' };
      const r = await runOne(env, q.slug);
      const words = { written: 'written and published', figures: 'written from the figures only', nothing: 'no newer quarter on its figures page', source: 'the figures page could not be read', error: 'not written' };
      return { status: r.outcome === 'error' || r.outcome === 'source' ? 'error' : 'ok', summary: `${q.slug}: ${words[r.outcome] ?? r.outcome}${r.note ? ` (${r.note})` : ''}` };
    } },
  { id: 'markets', group: 'Figures', label: 'Market data', what: 'Fetches the price and volume series (FRED, Eurostat, ECB). No AI. Once a month their moves also become one radar item.', ai: false, inAll: true,
    run: async (env) => { const r = await marketsTick(env, { force: true, max: 8 }); const errs = r.errors ?? []; const tried = Number(r.ran ?? 0); const ok = Math.max(0, tried - errs.length); return { status: errs.length ? (ok ? 'partial' : 'error') : tried ? 'ok' : 'skipped', summary: `${ok} of ${tried} series fetched${errs.length ? `; failed: ${errs.slice(0, 2).join('; ')}` : ''}${r.note ? ` (${r.note})` : ''}` }; } },
];

/** When each site job runs, in words, from the settings. */
export async function siteSchedule(env) {
  const db = env.DB;
  const [rs, as, ag] = await Promise.all([refreshSettings(db).catch(() => null), analysisSettings(db).catch(() => null), agentSettings(db).catch(() => null)]);
  const nr = rs ? nextRefresh(rs) : null;
  return {
    refresh: nr ? (/^\d{4}-/.test(nr) ? `Next ${nr}` : 'Due now') : 'Switched off',
    analysis: as?.co_engine === 'claude' ? 'Claude task (off)' : 'With the monthly refresh; goes on each tick while a run is open',
    results: ag?.on ? `${ag.days.map((x) => DAYS[x]).join(', ')}, ${ag.perDay} a day` : 'Switched off',
    markets: 'Each series once a day',
  };
}

/** What is running now among the site's jobs. */
export async function siteRunning(env) {
  const as = await analysisSettings(env.DB).catch(() => null);
  return as?.run ? { analysis: `A run is open: ${as.run.queue?.length ?? 0} of ${as.run.total ?? 0} profiles left` } : {};
}
