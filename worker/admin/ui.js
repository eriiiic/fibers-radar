// The Fibers Radar admin's look: the shared admin kit (worker/admin-kit/, source in eriiiic/dashboard admin-kit/) with
// this site's brand and menu. Change the shared parts there, not in the copy here.
import { createAdmin } from '../admin-kit/index.js';

export { HEADERS, card, esc, href, needsYou, notice, redirect, sameOrigin, viewOf } from '../admin-kit/index.js';

export const { page } = createAdmin({
  brand: 'Fibers Radar',
  envToggle: false,
  footer: '<a href="/radar" target="_blank" rel="noopener"><span>Open the radar</span></a> <a href="/companies" target="_blank" rel="noopener"><span>Customers and competitors</span></a>',
  menu: (v, o) => {
    const b = o.badges ?? {};
    return [
      { title: 'Fibers Radar', items: [
        { path: '/admin/radar', label: 'Radar', icon: 'radar', exact: true, badge: { count: b.radar, tone: 'info', title: 'Edition waiting for your approval' } },
        { path: '/admin/radar/editions', label: 'Editions', icon: 'campaign' },
        { path: '/admin/radar/trends', label: 'Trends', icon: 'digital' },
        { path: '/admin/radar/signals', label: 'Signals', icon: 'inbox' },
        { path: '/admin/radar/sources', label: 'Sources', icon: 'external' },
        { path: '/admin/radar/agents', label: 'Agents and prompts', icon: 'ai' },
        { path: '/admin/radar/settings', label: 'Radar settings', icon: 'settings' },
      ] },
      { title: 'Economic analysis', items: [
        { path: '/admin/companies/setup', label: 'Setup and workflows', icon: 'settings' },
        { path: '/admin/companies', label: 'Customers and competitors', icon: 'contacts', exact: /^\/admin\/companies\/(analysis|results-agent|setup|strategy)/.test(String(v?.path ?? '')) },
        { path: '/admin/companies/strategy', label: 'Dashboard data', icon: 'assessment' },
        { path: '/admin/companies/analysis', label: 'Automatic analysis', icon: 'ai' },
        { path: '/admin/companies/results-agent', label: 'Results agent', icon: 'campaign' },
        { path: '/admin/markets', label: 'Market data', icon: 'external' },
        { path: '/admin/own', label: 'Our own numbers', icon: 'assessment' },
      ] },
      { title: 'Site', items: [
        { path: '/admin/site', label: 'Site look', icon: 'settings' },
      ] },
    ];
  },
});
