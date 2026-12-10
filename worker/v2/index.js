// The new front end's routes (see worker/v2/mode.js for how a request gets one front end or the other):
//
//   GET  /radar            the one-screen overview (new front end only; the classic one keeps its radar home)
//   GET  /alerts           alerts, most pressing first
//   GET  /results          the results calendar
//   GET  /moves            every move, by impact, kind and role (the list behind the overview's key figures)
//   GET  /margins          every peer's margin change in the latest quarter
//   GET  /how-it-works     how the radar works: live totals, the system map, the loops and the checks
//   GET  /api/search.json  what the top bar search offers
//   POST /api/ask          Ask the radar
//
// v2Wrap() puts the pages shared with the classic front end (trends, editions, /companies, company pages) in the frame.
import { UNITS } from '../radar/packs.js';
import { esc, weekUrl } from '../admin-kit/radar-public.js';
import { POSTURES, SIGNALS } from '../companies/strategy.js';
import { ROLES } from '../companies/db.js';
import { workspace } from './data.js';
import { highCount } from './alerts.js';
import { nextRelease } from './calendar.js';
import { trendsBody, unitTags } from './overview.js';
import { briefBody } from './brief.js';
import { alertsBody, marginsBody, movesBody, resultsBody, searchIndex } from './pages.js';
import { askApi } from './ask.js';
import { marketsBody } from './markets.js';
import { reframe, tabLabel, v2Page, v2Where } from './shell.js';
import { howBody } from './how.js';

const longDay = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const unitOf = (url) => (UNITS.some((u) => u.slug === url.searchParams.get('bu')) ? url.searchParams.get('bu') : '');

/** The new front end's own pages, or null. */
export async function v2Route(request, env, url, ui) {
  const p = url.pathname.replace(/\/+$/, '') || '/';
  if (p === '/api/ask') {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { allow: 'POST' } });
    return askApi(request, env);
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  if (p === '/api/search.json') {
    const ws = await workspace(env.DB);
    return new Response(JSON.stringify(searchIndex(ws)), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, max-age=300' } });
  }
  // The menu's "Monthly radar": the latest published edition, wherever it lives.
  if (p === '/radar/edition/latest') {
    const ws = await workspace(env.DB);
    const to = ws.latest?.week ? weekUrl(ws.latest.week) : '/radar';
    return new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store' } });
  }
  const bu = unitOf(url);
  if (p === '/markets') {
    const ws = await workspace(env.DB);
    return v2Page({ title: 'Markets', desc: 'Oil, gas, chemical chain prices, demand, currencies and the macro backdrop, from official public series.', body: await marketsBody(env.DB, bu), url, alerts: highCount(ws) });
  }
  // How it works: the engine in numbers and in drawings, for readers (the editor's version is in the admin).
  if (p === '/how-it-works') {
    const ws = await workspace(env.DB);
    return v2Page({ title: 'How it works', desc: 'How Fibers Radar turns the news, company results and market statistics into the radar: the engine in numbers, its loops and its checks.', body: await howBody(env), url, alerts: highCount(ws) });
  }
  if (p === '/moves' || p === '/margins') {
    const ws = await workspace(env.DB);
    return v2Page({ title: p === '/moves' ? 'Moves' : 'Peer margins', body: p === '/moves' ? movesBody(ws, url, bu) : marginsBody(ws, url, bu), url, alerts: highCount(ws) });
  }
  if (p === '/alerts' || p === '/results') {
    const ws = await workspace(env.DB);
    const body = p === '/alerts' ? alertsBody(ws, url, bu) : resultsBody(ws, url, bu);
    return v2Page({ title: p === '/alerts' ? 'Alerts' : 'Results calendar', body, url, alerts: highCount(ws) });
  }
  // The Brief replaces the classic radar home in the new front end. A preview of an edition (?preview) stays classic.
  if (p === '/radar' && ui === 'new' && !url.searchParams.has('preview')) {
    const ws = await workspace(env.DB);
    return v2Page({ title: 'Brief', desc: 'This month for the Fibers business on one page: what it means for us, what needs a decision, each unit and what is coming.', body: await briefBody(env.DB, ws, bu), url, alerts: highCount(ws), bodyClass: 'v2-home', scripts: ['/v2-ask.js'] });
  }
  // Trends, first tab: the radar (the classic front end keeps it on /radar).
  if (p === '/trends') {
    if (ui !== 'new') return new Response(null, { status: 302, headers: { location: `/radar${bu ? `?bu=${bu}` : ''}` } });
    const ws = await workspace(env.DB);
    return v2Page({ title: 'Trends', desc: 'The lasting shifts in polyester fibres on one radar, by ring and area.', body: trendsBody(ws, bu), url, alerts: highCount(ws), scripts: ['/v2-ask.js'] });
  }
  return null;
}

/** A company page starts with the verdict: role, stance, units, relevance, next results and the three ways on. */
function verdict(c) {
  const sig = c.p?.signal, post = c.p?.posture;
  const release = c.latest?.sources?.find((s) => !/stockanalysis\.com/i.test(s.url))?.url ?? c.latest?.sources?.[0]?.url;
  const n = c.listed ? nextRelease(c) : null;
  const unit = c.units[0] ?? '';
  return `<section class="v2-verdict"><p class="v2-crumb"><a href="/companies?tab=companies">Companies</a> / ${esc(ROLES[c.role] ?? c.role)}${c.country ? ` / ${esc(c.country)}` : ''}</p>
<div class="v2-verdict__row"><div><h1>${esc(c.name)}</h1><p class="v2-status">${sig ? `<span class="v2-lv v2-lv--${sig === 'opportunity' ? 'opportunity' : sig === 'threat' ? 'threat' : 'watch'}">${esc(SIGNALS[sig])}</span>` : ''}${post ? `<span>${esc(POSTURES[post])}</span>` : ''}${unitTags(c.units)}${c.p?.relevance ? `<span class="v2-faint">Relevance ${c.p.relevance} of 5</span>` : ''}${n ? `<span class="v2-faint">${n.late ? `${esc(n.period)} results late, expected about ${esc(longDay(n.expected))}` : `Next results ${esc(n.period)}, about ${esc(longDay(n.expected))}`}</span>` : ''}</p>${c.p?.headline ? `<p class="v2-verdict__lead">${esc(c.p.headline)}</p>` : ''}</div>
<div class="v2-verdict__act"><a class="v2-btn" href="/companies/compare?c=${esc(c.slug)}">Compare with peers</a><a class="v2-btn" href="/companies${unit ? `?bu=${esc(unit)}&` : '?'}co=${esc(c.slug)}">Show on Position</a>${release ? `<a class="v2-btn v2-btn--pr" href="${esc(release)}" rel="noopener noreferrer" target="_blank">Open the latest release</a>` : ''}</div></div></section>`;
}

/** Puts a classic page in the new frame; a company page gets its verdict in place of the title band. */
export async function v2Wrap(res, request, env, url) {
  if (!res || res.status !== 200 || !(res.headers.get('content-type') ?? '').includes('text/html')) return res;
  const ws = await workspace(env.DB);
  let html = reframe(await res.text(), url, { alerts: highCount(ws) });
  const slug = /^\/companies\/([a-z0-9-]{1,60})\/?$/.exec(url.pathname)?.[1];
  const c = slug && slug !== 'compare' ? ws.bySlug.get(slug) : null;
  if (c) html = html.replace(/<section class="rd-hero[^"]*">[\s\S]*?<\/section>/, verdict(c));
  // The /companies panes are tabs of Trends and Peers now: the title band says which, not "Customers and competitors".
  if (url.pathname.replace(/\/+$/, '') === '/companies') {
    const w = v2Where(url);
    const name = tabLabel(w.view, w.tab);
    const unit = UNITS.find((u) => u.slug === w.bu);
    if (name) html = html.replace(/(<section class="rd-hero[^"]*">[\s\S]*?)<p class="rd-eyebrow">[\s\S]*?<\/p><h1>Customers and competitors<\/h1>/, `$1<h1>${esc(name)}${unit ? `: ${esc(unit.title)}` : ''}</h1>`)
      .replace(/<title>Customers and competitors/, `<title>${esc(name)}`);
    html = html.replace('<div class="ws"', `<div class="ws" data-v2-tab="${esc(w.tab)}"`);
  }
  // The edition's "See the whole radar" goes to the radar, now under Trends.
  if (url.pathname.startsWith('/radar/')) html = html.replace('<a href="/radar">See the whole radar</a>', '<a href="/trends">See the whole radar</a>');
  const headers = new Headers(res.headers);
  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
}
