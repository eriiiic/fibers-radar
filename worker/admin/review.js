// /admin/review: the one place a person starts the regular work. Everything waiting for approval across the site (the
// radar's edition and deep dives, key moves, analysis proposals), what comes next in the cycle, and the routine of
// each week, month and quarter with a link to where each step is done.
import { card, esc, needsYou } from '../admin-kit/index.js';
import { nextEditionAt, radarSettings } from '../admin-kit/radar-db.js';
import { radarStatusNeeds } from '../admin-kit/radar-admin.js';
import { agentsData } from '../admin-kit/radar-agents.js';
import { nextRefresh, refreshSettings } from '../companies/refresh.js';
import { page } from './ui.js';

const one = async (db, sql) => Number((await db.prepare(sql).first().catch(() => null))?.c ?? 0);
const fmtDay = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const daysTo = (iso) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(new Date().toISOString().slice(0, 10))) / 864e5);

/** The routine, as data: the How it works page shows the same steps. */
export const ROUTINE = [
  { when: 'Each week', sub: '10 minutes, optional', steps: [
    ['Glance at the signals the agents kept', '/admin/radar/signals', 'Reject one that is noise, or add an article they missed.'],
    ['Check the radar overview', '/admin/radar', 'AI allowance, failed runs, sources that stopped loading.'],
  ] },
  { when: 'Each month', sub: 'around the edition, about an hour', steps: [
    ['Read and publish the edition', '/admin/radar/editions', 'The agents draft it on the edition day; nothing is public until you publish.'],
    ['Publish or drop the deep dives', '/admin/radar/editions', 'The 3 to 5 topics that moved most, with the case against.'],
    ['Approve the key moves', '/admin/companies/strategy#waiting', 'Moves of customers and competitors found in the month\'s news.'],
    ['Review the analysis proposals', '/admin/companies/analysis', 'Profile, SWOT and insight changes; each can be undone.'],
  ] },
  { when: 'Each quarter', sub: 'after the reporting season', steps: [
    ['Upload our own numbers', '/admin/own', 'The business units\' key figures workbook, once the quarter closes.'],
    ['Check the quarterly results', '/admin/companies/results-agent', 'Which companies are complete, which are late or figures only.'],
    ['Read the quarter bulletin', '/quarter', 'One read-through per unit and for all Fibers.'],
  ] },
];

export async function reviewPage(env, url, v, badges) {
  const db = env.DB;
  const radarNeeds = await radarStatusNeeds(env).catch(() => []);
  const moves = await one(db, `SELECT COUNT(*) AS c FROM co_moves WHERE status = 'proposed'`);
  const proposals = await one(db, `SELECT COUNT(*) AS c FROM co_proposals WHERE status = 'proposed'`);
  const needs = needsYou([
    ...radarNeeds,
    { count: moves, text: 'Key moves of customers and competitors wait for your approval', href: '/admin/companies/strategy#waiting', action: 'Review' },
    { count: proposals, text: 'Analysis proposals (profiles, SWOT, insights) wait for your approval', href: '/admin/companies/analysis', action: 'Review' },
  ]);

  // What comes next: dated steps of the cycle, then the steady ones.
  const s = await radarSettings(db);
  const taken = new Set((await db.prepare(`SELECT week FROM radar_editions`).all().catch(() => ({ results: [] }))).results.map((r) => String(r.week)));
  const ed = s.enabled === 'off' ? null : nextEditionAt(s, new Date(), taken);
  const rs = await refreshSettings(db).catch(() => null);
  const nr = rs ? nextRefresh(rs) : null;
  // Due this month and not run yet: it runs at the next Cron tick, so today.
  const ref = nr && /^\d{4}-/.test(nr) ? nr : nr ? new Date().toISOString().slice(0, 10) : null;
  const d = await agentsData(env).catch(() => null);
  const whenOf = (id) => d?.agents.find((a) => a.id === id);
  const dated = [
    ed && { date: ed.toISOString().slice(0, 10), what: 'The agents write the next edition', then: 'It waits for you in Editions.', href: '/admin/radar/editions', you: true },
    ref && { date: ref, what: 'Monthly refresh: key moves from the month\'s signals', then: rs?.co_refresh_auto === 'off' ? 'They wait for your approval.' : 'Shown at once; you can edit or delete them.', href: '/admin/companies/strategy', you: rs?.co_refresh_auto === 'off' },
  ].filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  const steady = [
    whenOf('scout') && ['Scouting', whenOf('scout').when, whenOf('scout').off],
    whenOf('co-results') && ['Quarterly results agent', whenOf('co-results').when, whenOf('co-results').off],
    whenOf('librarian') && ['Source check-up', whenOf('librarian').when, whenOf('librarian').off],
    ['Market data', 'Each series fetched once a day; once a month their moves become one radar item', false],
  ].filter(Boolean);
  const comingRows = dated.map((x) => `<li class="rv-date${x.you ? ' is-you' : ''}"><time datetime="${x.date}"><b>${esc(fmtDay(x.date))}</b><span>${daysTo(x.date) <= 0 ? 'today' : daysTo(x.date) === 1 ? 'tomorrow' : `in ${daysTo(x.date)} days`}</span></time><div><a href="${x.href}">${esc(x.what)}</a><span>${esc(x.then)}</span></div></li>`).join('');
  const steadyRows = steady.map(([l, w, off]) => `<li><b>${esc(l)}</b><span>${off ? 'Switched off' : esc(w)}</span></li>`).join('');
  const coming = card('Coming up', `<ol class="rv-dates">${comingRows || '<li class="muted">No dated step: the schedule is switched off in Radar settings.</li>'}</ol><ul class="rv-steady">${steadyRows}</ul>`, { sub: 'Dates in UTC. Steps marked in amber end with you.' });

  const routine = `<div class="rv-routine">${ROUTINE.map((g) => `<section><h3>${esc(g.when)}</h3><p class="muted">${esc(g.sub)}</p><ol>${g.steps.map(([t, h, w]) => `<li><a href="${esc(h)}">${esc(t)}</a><span>${esc(w)}</span></li>`).join('')}</ol></section>`).join('')}</div>`;

  const head = `<style>
.rv-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:16px;align-items:start}
.rv-dates{list-style:none;margin:0 0 12px;padding:0;display:grid;gap:8px}
.rv-date{display:grid;grid-template-columns:96px 1fr;gap:12px;align-items:start;padding:10px 12px;border-radius:8px;background:var(--sunk)}
.rv-date.is-you{background:color-mix(in srgb,var(--amber-50) 80%,var(--card));box-shadow:0 0 0 1px color-mix(in srgb,var(--amber) 35%,transparent)}
.rv-date time,.rv-date div{display:flex;flex-direction:column;gap:2px}
.rv-date time span,.rv-date div span,.rv-steady span{font-size:12.5px;color:var(--muted)}
.rv-date a{font-weight:600}
.rv-steady{list-style:none;margin:0;padding:0;display:grid;gap:6px;font-size:13.5px}
.rv-steady li{display:flex;flex-direction:column}
.rv-routine{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.rv-routine h3{margin:0;font-size:15px}
.rv-routine p{margin:2px 0 10px;font-size:12.5px}
.rv-routine ol{margin:0;padding:0 0 0 18px;display:grid;gap:8px}
.rv-routine li a{font-weight:600}
.rv-routine li span{display:block;font-size:12.5px;color:var(--muted)}
@media (max-width:1000px){.rv-grid,.rv-routine{grid-template-columns:1fr}}
</style>`;
  const body = `${needs}<div class="rv-grid">${coming}${card('Your routine', routine, { sub: 'The recurring work, in order. Setup and tuning are not part of it: see <a href="/admin/guide">How it works</a>.' })}</div>`;
  return page(v, { title: 'To review', sub: 'What waits for you across the radar, the companies and the figures, and what comes next.', body, head, badges, periodic: false });
}
