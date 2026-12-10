// /admin: the radar's back office, behind the site's one password with the rest of the site (worker/access.js). The
// shared admin kit gives the design and every radar page. Besides the radar, the site keeps one
// list of its own: the customers and competitors of the Fibers business and their reports (worker/companies/).
import {
  activityFailed, activityPage, activityRun, agentsJson, agentsModelsSave, agentsPage, guidePage, callPage, editionPage, editionSave, editionsPage, feedbackSave, focusSave, itemPage, promptSave, promptsPage, promptTest, radarJson, radarOverview, radarRun,
  radarSettingsPage, radarSettingsSave, radarStatusNeeds, radarStop, radarToggle, runProgress, runsPage, signalAdd, signalRetry, signalStatus, signalsPage,
  sourceAdd, sourceDelete, sourceSave, sourcesPage, sourceTest, trendSave, trendsPage,
} from './radar.js';
import { isAdmin as kitIsAdmin, plainPage } from '../admin-kit/index.js';
import { companiesPage, companyDelete, companyEditPage, companySave, companyToggle, insightDelete, insightSave, moveApprove, moveDelete, moveSave, moveToRadar, refreshNow, refreshSave, ownSave, profileSave, readingSave, reportDelete, reportSave, resultsDelete, resultsSave, strategyPage } from '../companies/admin.js';
import { analysisPage, analysisProgress, analysisPromptSave, analysisRun, analysisSave, proposalDecide } from '../companies/analysis-admin.js';
import { resultsAgentPage, resultsAgentRun, resultsAgentSave } from '../companies/results-agent-admin.js';
import { setupPage } from '../companies/admin-nav.js';
import { page, sameOrigin, viewOf } from './ui.js';
import { sitePage, siteSave } from '../v2/admin.js';
import { marketsAdminPage, marketsAdminSave } from '../markets/admin.js';
import { ownAdminPage, ownAdminSave } from '../own/admin.js';
import { reviewPage } from './review.js';

/** One sign-in for the whole site, admin and public pages alike: the browser asks for the password once. */
export const REALM = 'Fibers Radar';

/** True when the request carries admin:ADMIN_PASSWORD. */
export const isAdmin = (request, env) => kitIsAdmin(request, env.ADMIN_PASSWORD);

const POSTS = {
  '/admin/radar/run': radarRun, '/admin/radar/settings/toggle': radarToggle, '/admin/radar/settings/save': radarSettingsSave,
  '/admin/radar/edition/save': editionSave, '/admin/radar/focus': focusSave, '/admin/radar/trends/save': trendSave, '/admin/radar/signals/add': signalAdd,
  '/admin/radar/signals/status': signalStatus, '/admin/radar/feedback': feedbackSave, '/admin/radar/sources/add': sourceAdd, '/admin/radar/sources/save': sourceSave,
  '/admin/radar/sources/test': sourceTest, '/admin/radar/sources/delete': sourceDelete, '/admin/radar/prompts/save': promptSave, '/admin/radar/agents/models': agentsModelsSave, '/admin/radar/prompts/test': promptTest,
  '/admin/companies/save': companySave, '/admin/companies/toggle': companyToggle, '/admin/companies/delete': companyDelete, '/admin/companies/report/save': reportSave,
  '/admin/companies/report/delete': reportDelete, '/admin/companies/results/save': resultsSave, '/admin/companies/results/delete': resultsDelete, '/admin/companies/reading': readingSave,
  '/admin/companies/profile': profileSave, '/admin/companies/move/save': moveSave, '/admin/companies/move/delete': moveDelete, '/admin/companies/insight/save': insightSave, '/admin/companies/insight/delete': insightDelete, '/admin/companies/own': ownSave, '/admin/companies/move/approve': moveApprove, '/admin/companies/move/radar': moveToRadar, '/admin/companies/refresh': refreshNow, '/admin/companies/refresh/settings': refreshSave,
  '/admin/companies/analysis/settings': analysisSave, '/admin/companies/analysis/prompt': analysisPromptSave, '/admin/companies/analysis/run': analysisRun, '/admin/companies/analysis/proposal': proposalDecide,
  '/admin/companies/results-agent/settings': resultsAgentSave, '/admin/site/save': siteSave, '/admin/markets/save': marketsAdminSave, '/admin/own/save': ownAdminSave, '/admin/companies/results-agent/run': resultsAgentRun, '/admin/radar/activity/run': activityRun,
};
const PAGES = {
  '/admin/radar': radarOverview, '/admin/radar/editions': editionsPage, '/admin/radar/edition': editionPage, '/admin/radar/trends': trendsPage,
  '/admin/radar/signals': signalsPage, '/admin/radar/item': itemPage, '/admin/radar/call': callPage, '/admin/radar/sources': sourcesPage,
  '/admin/radar/prompts': promptsPage, '/admin/radar/agents': agentsPage, '/admin/radar/settings': radarSettingsPage, '/admin/radar/runs': runsPage,
  '/admin/companies': companiesPage, '/admin/companies/edit': companyEditPage, '/admin/companies/strategy': strategyPage, '/admin/companies/analysis': analysisPage, '/admin/companies/results-agent': resultsAgentPage, '/admin/companies/setup': setupPage, '/admin/site': sitePage, '/admin/markets': marketsAdminPage, '/admin/own': ownAdminPage,
  '/admin/review': reviewPage, '/admin/radar/guide': guidePage, '/admin/radar/activity': activityPage,
};
/** What waits for a person, for the menu's badges: one query, zero when a table does not exist yet. */
async function menuBadges(db) {
  const one = async (sql) => Number((await db.prepare(sql).first().catch(() => null))?.c ?? 0);
  return {
    radar: await one(`SELECT COUNT(*) AS c FROM radar_editions WHERE status = 'ready'`),
    dives: await one(`SELECT COUNT(*) AS c FROM radar_monthly WHERE state = 'ready'`),
    moves: await one(`SELECT COUNT(*) AS c FROM co_moves WHERE status = 'proposed'`),
    proposals: await one(`SELECT COUNT(*) AS c FROM co_proposals WHERE status = 'proposed'`),
    failed: await activityFailed(db),
  };
}
const json = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

/** Handles every /admin request. */
export async function adminRoute(request, env, url) {
  // The sign-in is the site's own (worker/access.js, in front of every request); forms still have to come from this site.
  if (!env.DB) return plainPage(503, 'Database not connected', 'Bind a Cloudflare D1 database as <b>DB</b> (see wrangler.jsonc).');
  const p = url.pathname.replace(/\/+$/, '') || '/admin';
  const v = viewOf(url);

  if (request.method === 'POST') {
    if (!sameOrigin(request, url)) return new Response('Forbidden', { status: 403 });
    if (p === '/admin/radar/stop') return radarStop(env);
    if (p === '/admin/radar/signals/retry') return signalRetry(env);
    return POSTS[p] ? POSTS[p](request, env) : new Response('Not found', { status: 404 });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });

  if (p === '/admin') return new Response(null, { status: 302, headers: { location: '/admin/radar', 'cache-control': 'no-store' } });
  // The first addresses of these two pages (they moved under /admin/radar with the shared kit).
  if (p === '/admin/activity' || p === '/admin/guide') return new Response(null, { status: 302, headers: { location: `/admin/radar${p.slice(6)}${url.search}`, 'cache-control': 'no-store' } });
  if (p === '/admin/radar/progress') return runProgress(env, url);
  if (p === '/admin/radar.json') return radarJson(env);
  if (p === '/admin/radar/agents.json') return agentsJson(env);
  if (p === '/admin/companies/analysis/progress') return analysisProgress(env);
  // What the dashboard shows across sites: only the radar's open items here.
  if (p === '/admin/status.json') return json({ v: 1, site: 'Fibers Radar', checks: [], needs: await radarStatusNeeds(env) });

  const badges = await menuBadges(env.DB);
  if (PAGES[p]) return PAGES[p](env, url, v, badges);
  return page(v, { title: 'Page not found', body: '<div class="note warn">This admin page does not exist. <a href="/admin/radar">Go to the radar</a>.</div>', badges, periodic: false, status: 404 });
}
