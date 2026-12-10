// Fibers Radar: an internal radar for a polyester fibres business. One Worker, nothing else:
//
//   GET  /                      -> /radar
//   GET  /radar, /radar/<trend>, /radar/edition/<week>, /radar/feed.xml   the radar's pages (worker/radar/public.js)
//   GET  /companies, /companies/<slug>   customers and competitors: what their reports say (worker/companies/)
//   our own key data per unit, loaded in /admin/own, shown on the pages it bears on (worker/own/)
//   *    /admin, /admin/*       the radar's back office
//   *    /sign-in, /sign-out    the site's one password (secret ADMIN_PASSWORD, worker/access.js): the whole site and its
//                               admin sit behind it once the secret is set (Eric's choice, 2026-12-10)
//   Cron every 30 minutes       one small step of the radar's pipeline (collect; scout and analyse when due; the edition),
//                               and once a month the refresh of the companies dashboard (worker/companies/refresh.js),
//                               and on its own days the quarterly results agent (worker/companies/results-agent.js)
//
// The engine is the shared radar engine (worker/admin-kit/radar-*.js, source in eriiiic/dashboard admin-kit/); what
// makes it this radar is worker/radar/ (charter, prompts, areas, sources). No store, no packs, no payments, no email.
// Never indexed: X-Robots-Tag on every answer, noindex in every page, robots.txt closed.
import { recordTick } from './admin-kit/radar-activity.js';
import { adminRoute } from './admin/index.js';
import { radarRoute } from './radar/public.js';
import { marketsTick } from './markets/fetch.js';
import { monthlyItem } from './markets/brief.js';
import { companiesRoute } from './companies/public.js';
import { runRadar } from './admin-kit/radar-pipeline.js';
import { applySeed } from './seed.js';
import { refreshCompanies } from './companies/refresh.js';
import { analysisTick } from './companies/analysis.js';
import { resultsTick } from './companies/results-agent.js';
import { frontendOf, uiCookie } from './v2/mode.js';
import { v2Route, v2Wrap } from './v2/index.js';
import { withOwn } from './own/index.js';
import { accessGate } from './access.js';

const NOINDEX = 'noindex, nofollow, noarchive';

function closed(res) {
  const out = new Response(res.body, res);
  out.headers.set('x-robots-tag', NOINDEX);
  // same-origin, not no-referrer: with no-referrer a browser sends "Origin: null" with the admin's own forms, and the
  // same-origin check then refuses every one of them.
  out.headers.set('referrer-policy', 'same-origin');
  out.headers.set('x-content-type-options', 'nosniff');
  out.headers.set('x-frame-options', 'DENY');
  // An internal tool: nothing is kept by shared caches.
  const cc = out.headers.get('cache-control') ?? '';
  if (/public/.test(cc)) out.headers.set('cache-control', cc.replace('public', 'private'));
  return out;
}

async function route(request, env, ctx) {
  const url = new URL(request.url);
  const p = url.pathname;
  if (p === '/admin' || p.startsWith('/admin/')) return adminRoute(request, env, url);
  // Pages stay out of search engines (X-Robots-Tag, robots.txt) whether or not the password is set.
  if (p === '/') return new Response(null, { status: 302, headers: { location: '/radar' } });
  // Two front ends over the same pages (worker/v2/mode.js): the admin picks one at /admin/site, ?ui= previews the other.
  const ui = await frontendOf(request, env, url);
  const own = await v2Route(request, env, url, ui);
  if (own) return own;
  if (p === '/radar' || p.startsWith('/radar/') || p.startsWith('/radar-shell')) {
    await applySeed(env.DB).catch((e) => console.error(JSON.stringify({ msg: 'seed failed', error: String(e) })));
    const r = await radarRoute(request, env, url, url.searchParams.has('preview'));
    if (r) return ui === 'new' ? v2Wrap(r, request, env, url) : r;
  }
  if (p === '/companies' || p.startsWith('/companies/')) {
    const r = await companiesRoute(request, env, url);
    return ui === 'new' ? v2Wrap(r, request, env, url) : r;
  }
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env, ctx) {
    try {
      // Our own key data, when a unit's sheet is loaded (/admin/own), joins the pages it bears on.
      const url = new URL(request.url);
      // One password for the whole site once the secret ADMIN_PASSWORD is set (worker/access.js).
      const stop = await accessGate(request, env, url);
      if (stop) return closed(stop);
      const res = closed(await withOwn(await route(request, env, ctx), request, env, url));
      const cookie = uiCookie(url);
      if (cookie) res.headers.append('set-cookie', cookie);
      return res;
    } catch (e) {
      console.error(JSON.stringify({ msg: 'request failed', path: new URL(request.url).pathname, error: String(e?.stack ?? e) }));
      return closed(new Response('Something went wrong on our side. Try again in a minute.', { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' } }));
    }
  },
  /** The Cron trigger in wrangler.jsonc runs one small pipeline step. */
  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => {
      // While the first edition is still being loaded, the agents wait: its rows carry their own ids.
      const ready = await applySeed(env.DB).then(() => true, (e) => { console.error(JSON.stringify({ msg: 'seed failed', error: String(e) })); return false; });
      if (!ready) return;
      const r = await runRadar(env, 'cron');
      if (r.errors.length) console.error(JSON.stringify({ msg: 'radar run errors', run: r.runId, errors: r.errors.slice(0, 5) }));
      // Once a month: the radar's kept signals about the listed companies become key moves on the companies dashboard.
      const c = await refreshCompanies(env);
      if (c.ran) console.log(JSON.stringify({ msg: 'companies refresh', ...c }));
      // Every tick: a little of the open analysis run (company profiles, then the insights), inside the same AI budget.
      const a = await analysisTick(env);
      if (a.calls || a.applied || a.note) console.log(JSON.stringify({ msg: 'companies analysis', ...a }));
      // On the results days: one listed company's quarterly results brought up to date (figures page, release, one AI call).
      // Market series: a few fetched each tick, each once a day; once a month their moves become one radar item.
      const mk = await marketsTick(env).catch((e) => ({ errors: [String(e)] }));
      if (mk.ran || mk.errors?.length) console.log(JSON.stringify({ msg: 'markets', ...mk }));
      const mi = await monthlyItem(env).catch((e) => ({ note: String(e) }));
      if (mi.added || mi.note) console.log(JSON.stringify({ msg: 'markets radar item', ...mi }));
      const q = await resultsTick(env);
      if (q.ran || q.note) console.log(JSON.stringify({ msg: 'results agent', ...q }));
      // What did something (or failed) on this tick, for Admin > Activity. The radar's own runs are in radar_runs.
      const done = [];
      if (c.ran) done.push(['refresh', 'ok', `${c.found} signals about listed companies, ${c.added} moves added`]);
      if (a.calls || a.applied) done.push(['analysis', 'ok', `${a.calls} AI calls, ${a.proposed} proposals, ${a.applied} published`]);
      if (q.ran) done.push(['results', /: (error|source)\b|failed/.test(String(q.note ?? '')) ? 'error' : 'ok', q.note || 'one company brought up to date']);
      if (mk.ran || mk.errors?.length) { const bad = mk.errors?.length ?? 0, ok = Math.max(0, (mk.ran ?? 0) - bad); done.push(['markets', bad ? (ok ? 'partial' : 'error') : 'ok', `${ok} of ${mk.ran ?? 0} series fetched${bad ? `; failed: ${mk.errors.slice(0, 2).join('; ')}` : ''}`]); }
      if (done.length) await recordTick(env.DB, done);
    })().catch((e) => console.error(JSON.stringify({ msg: 'radar run failed', error: String(e) }))));
  },
};
