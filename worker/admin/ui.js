// The Fibers Radar admin's look: the shared admin kit (worker/admin-kit/, source in eriiiic/dashboard admin-kit/) with
// this site's brand and menu. Change the shared parts there, not in the copy here.
//
// The menu is organised in two halves (Eric, 2026-12-10):
//   Regular work   what the weekly and monthly cycle asks of a person: one inbox, then one group per area
//                  (radar, companies and news, figures), each with what to read, check and publish;
//   Setup and tuning  how the engine is configured: sources, agents and prompts, schedules, budgets, the site look.
// /admin/radar/guide explains the whole system with drawings (shared kit page, this site's streams added in
// ./guide.js); /admin/review gathers everything waiting for a person; /admin/radar/activity lists every job.
import { ICONS, createAdmin } from '../admin-kit/index.js';

export { HEADERS, card, esc, href, needsYou, notice, redirect, sameOrigin, viewOf } from '../admin-kit/index.js';

// A few icons this menu needs beyond the kit's set (same 24px stroke style).
ICONS.book = '<path d="M4 19.5V5a2 2 0 0 1 2-2h13v15H6.5A2.5 2.5 0 0 0 4 20.5 2.5 2.5 0 0 0 6.5 23H19v-5"/>';
ICONS.bars = '<path d="M3 21h18"/><path d="M6 17v-5M11 17V7M16 17v-9M20 17V4"/>';
ICONS.flag = '<path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/>';
ICONS.check = '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>';
ICONS.sliders = '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>';
ICONS.factory = '<path d="M2 21V10l6 4V10l6 4V6l8 4v11z"/><path d="M6 17h2M11 17h2M16 17h2"/>';
ICONS.pulse = '<path d="M3 12h4l3-8 4 16 3-8h4"/>';
ICONS.look = '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h9"/>';

/** The menu's badges: what waits for a person in each place (set by worker/admin/index.js). */
const waiting = (count, title) => ({ count, tone: 'warn', title });

/** The menu, as data: the How it works page draws its "where to find it" map from the same list. */
export function menuGroups(v, b = {}) {
  const p = String(v?.path ?? '');
  const total = (b.radar ?? 0) + (b.dives ?? 0) + (b.moves ?? 0) + (b.proposals ?? 0);
  return [
    { items: [
      { path: '/admin/review', label: 'To review', icon: 'inbox', badge: waiting(total, 'Waiting for you across the site'), what: 'Everything waiting for you, and the dates of this cycle.' },
      { path: '/admin/radar/activity', label: 'Activity', icon: 'pulse', badge: waiting(b.failed ?? 0, 'Runs that failed in the last 24 hours'), what: 'Every job and agent: its state, last and next run, Run now or Run all.' },
      { path: '/admin/radar', label: 'Radar overview', icon: 'overview', exact: true, what: 'Today\'s AI use, the last runs and the latest edition.' },
      { path: '/admin/radar/guide', label: 'How it works', icon: 'book', what: 'The whole system in drawings: loops, agents, who checks whom.' },
    ] },
    { title: 'Radar · monthly edition', work: true, items: [
      { path: '/admin/radar/editions', label: 'Editions', icon: 'campaign', badge: { count: (b.radar ?? 0) + (b.dives ?? 0), tone: 'info', title: 'Edition waiting for your approval' }, what: 'Read, correct and publish each edition.' },
      { path: '/admin/radar/trends', label: 'Trends', icon: 'radar', what: 'The trends on the radar, their ring and segment; edit the wording.' },
      { path: '/admin/radar/signals', label: 'Signals', icon: 'funnel', what: 'What the agents kept or dropped this cycle; add or reject one.' },
    ] },
    { title: 'Companies and news · monthly', work: true, items: [
      { path: '/admin/companies', label: 'Company list', icon: 'contacts', exact: /^\/admin\/companies\/(analysis|results-agent|setup|strategy)/.test(p), what: 'The company list, each profile, reports and results.' },
      { path: '/admin/companies/strategy', label: 'Moves and insights', icon: 'flag', badge: waiting(b.moves ?? 0, 'Key moves waiting for your approval'), what: 'Key moves from the news, the insights, our own profile.' },
      { path: '/admin/companies/analysis', label: 'Analysis proposals', icon: 'check', badge: waiting(b.proposals ?? 0, 'Profile and insight changes waiting for your approval'), what: 'Profile, SWOT and insight changes the agents propose.' },
    ] },
    { title: 'Figures · quarterly and daily', work: true, items: [
      { path: '/admin/companies/results-agent', label: 'Quarterly results', icon: 'bars', what: 'Which companies have this quarter\'s results, which are late.' },
      { path: '/admin/markets', label: 'Market data', icon: 'traffic', what: 'Price and volume series fetched each day; add one.' },
      { path: '/admin/own', label: 'Our own numbers', icon: 'factory', what: 'Upload the business units\' key figures each quarter.' },
    ] },
    { title: 'Setup and tuning', setup: true, items: [
      { path: '/admin/radar/sources', label: 'News sources', icon: 'external', what: 'The feeds the radar reads, their weight and health.' },
      { path: '/admin/radar/agents', label: 'Agents and prompts', icon: 'ai', what: 'Every AI agent: its model, its prompt and its versions.' },
      { path: '/admin/radar/settings', label: 'Radar settings', icon: 'settings', what: 'Schedule, AI allowance, what makes the cut, publishing.' },
      { path: '/admin/companies/setup', label: 'Company scouting setup', icon: 'sliders', what: 'When key moves, profiles and results run, and their checks.' },
      { path: '/admin/site', label: 'Site look and Ask', icon: 'look', what: 'Front end in use and the daily cap of Ask the radar.' },
    ] },
  ];
}

// The setup group sits apart from the regular work: a rule above it and a short line saying what it is for.
const MENU_HEAD = `<style>
@media (min-width:900px){.nav .nav-g{margin-top:4px} .nav .nav-t{padding-top:8px} .nav a{padding-top:5px;padding-bottom:5px}}
.nav .nav-g:last-child{margin-top:12px;padding-top:10px;border-top:1px solid var(--line)}
.nav .nav-g:last-child .nav-t::after{content:'Not part of the monthly work';display:block;font-weight:400;font-size:11.5px;margin-top:1px}
</style>
<script>document.addEventListener('DOMContentLoaded',function(){var t=location.hash&&document.getElementById(location.hash.slice(1));for(var d=t&&t.closest('details');d;d=d.parentElement&&d.parentElement.closest('details'))d.open=true;if(t)t.scrollIntoView();});</script>`;

const admin = createAdmin({
  brand: 'Fibers Radar',
  envToggle: false,
  footer: '<a href="/radar" target="_blank" rel="noopener"><span>Open the site</span></a>',
  menu: (v, o) => menuGroups(v, o.badges ?? {}),
});

export const page = (v, o) => admin.page(v, { ...o, head: MENU_HEAD + (o.head ?? '') });
