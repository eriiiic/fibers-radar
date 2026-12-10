// The How it works page (/admin/radar/guide) is in the shared admin kit (admin-kit/radar-guide.js), with the radar's
// own row, loop, checks and agents. This file adds what is this site's own: the other four streams of work (companies
// and news, results, market data, our own numbers), the steps they add to the monthly loop, the quarterly loop, the
// results agent's number check, the routine and the menu map.
import { whereMap } from '../admin-kit/radar-guide.js';
import { refreshSettings } from '../companies/refresh.js';
import { agentSettings } from '../companies/results-agent.js';
import { ROUTINE } from './routine.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ord = (d) => `${d}${['th', 'st', 'nd', 'rd'][d % 10 > 3 || [11, 12, 13].includes(d % 100) ? 0 : d % 10]}`;

/** The site's facts the drawings need, from the settings. */
async function facts(env) {
  const db = env.DB;
  const rs = await refreshSettings(db).catch(() => ({ day: 3 }));
  const ag = await agentSettings(db).catch(() => ({ on: false, days: [] }));
  const askCap = (await db.prepare(`SELECT value FROM radar_settings WHERE key = 'ask_daily'`).first().catch(() => null))?.value ?? '15';
  return {
    askCap,
    refreshDay: ord(Number(rs.day ?? 3)),
    movesYou: rs.co_refresh_auto === 'off',
    resultsDays: ag.on ? `${ag.days.length === 7 ? 'every day' : ag.days.map((d) => DAYS[d]).join(' ')}, ${ag.perDay} a day` : 'switched off',
  };
}

/** What useRadarAdmin({ guide }) takes. menuGroups is passed in so that this file and the menu do not import each other. */
export const siteGuide = (menuGroups) => ({
  rowName: 'Radar',
  lede: 'Fibers Radar reads the news, company results and market statistics every day, and turns them into a monthly radar of what is changing for the Fibers business, a page per customer and competitor, and quarterly figures next to ours. <b>AI agents do the reading and the first draft; a second model checks each draft; you approve what is published.</b> Every agent runs on Cloudflare\'s free AI allowance: nothing is paid per use.',
  rows: async (env) => {
    const f = await facts(env);
    return [
      { name: 'Companies and news', sub: 'customers and competitors', cells: [
        { kind: 'code', title: 'Kept signals and reports', what: 'news that names a listed company', href: '/admin/companies' },
        { kind: 'ai', title: 'Key moves, profiles, insights', what: `monthly refresh, the ${f.refreshDay} of the month`, href: '/admin/radar/agents' },
        { kind: 'you', title: f.movesYou ? 'You approve moves and changes' : 'You check, undo if needed', what: 'Moves and insights, Analysis proposals', href: '/admin/companies/analysis' },
        { kind: 'out', title: 'Company pages, Moves', what: 'SWOT, matrix, heatmap, timeline' },
      ] },
      { name: 'Results', sub: 'quarterly figures', cells: [
        { kind: 'code', title: 'Figures page and release', what: 'income statement read as a table, no AI' },
        { kind: 'ai', title: 'Results agent', what: `${f.resultsDays}; numbers not in the sources are dropped`, href: '/admin/companies/results-agent' },
        { kind: 'you', title: 'You check what is late', what: 'Quarterly results page', href: '/admin/companies/results-agent' },
        { kind: 'out', title: 'Results, Quarter, Margins', what: 'per company and per unit' },
      ] },
      { name: 'Market data', sub: 'prices and volumes', cells: [
        { kind: 'code', title: 'FRED, Eurostat, ECB', what: 'each series fetched once a day', href: '/admin/markets' },
        { kind: 'ai', title: 'Read by the agents', what: 'one radar item a month; context for analysis and Ask' },
        { kind: 'none', title: 'No approval needed', what: 'official statistics' },
        { kind: 'out', title: 'Markets, Outlook', what: 'charts with the month\'s moves' },
      ] },
      { name: 'Our own numbers', sub: 'the units\' key figures', cells: [
        { kind: 'you', title: 'You upload the workbook', what: 'once a quarter, after the close', href: '/admin/own' },
        { kind: 'none', title: 'No AI', what: 'read and checked in code' },
        { kind: 'none', title: 'Seen behind the password only', what: 'never sent to an AI model' },
        { kind: 'out', title: 'Our numbers, Compare', what: 'us next to peers, by unit' },
      ] },
    ];
  },
  mapNote: async (env) => `<b>Ask the radar</b> reads all five rows to answer a question in plain words, with its sources. It is on the public pages, capped at ${Number((await facts(env)).askCap)} questions a day.`,
  loopNodes: async (env) => {
    const f = await facts(env);
    return [
      { t: 'Key moves', s: `monthly refresh, ${f.refreshDay}`, kind: 'ai' },
      { t: 'Profiles + insights', s: f.movesYou ? 'you approve the changes' : 'published, can be undone', kind: f.movesYou ? 'you' : 'ai' },
    ];
  },
  loops: async (env) => {
    const f = await facts(env);
    return [{ id: 'lq', title: 'The quarterly loop', center: ['Every quarter', 'after the reporting season'], nodes: [
      { t: 'Companies report', s: 'results releases', kind: 'code' },
      { t: 'Figures read', s: 'income statement, no AI', kind: 'code' },
      { t: 'Results agent', s: f.resultsDays, kind: 'ai', check: { t: 'Number check', s: 'unsourced figures dropped', kind: 'code' } },
      { t: 'You upload ours', s: 'our own numbers workbook', kind: 'you' },
      { t: 'Compare + Outlook', s: 'us next to peers', kind: 'out' },
    ] }];
  },
  checks: [{ a: 'Results agent', b: 'Number check', what: 'in code, no AI', code: true, result: 'Any sentence with a number that is not in the figures or the release is dropped before it is saved.' }],
  routine: ROUTINE,
  // The results agent sits with the company agents in the data; here it gets its own heading like in the menu.
  group: (a) => (a.id === 'co-results' ? 'Results' : a.group === 'Fibers Radar' ? 'Radar' : a.group),
  where: (v) => whereMap(menuGroups(v, {}).map((g) => ({ ...g, title: g.title ?? 'Start here' }))),
});
