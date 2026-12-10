// The recurring work a person does, by cadence: shown on To review and on How it works.
export const ROUTINE = [
  { when: 'Each week', sub: '10 minutes, optional', steps: [
    ['Glance at the signals the agents kept', '/admin/radar/signals', 'Reject one that is noise, or add an article they missed.'],
    ['Check the radar overview', '/admin/radar', 'AI allowance, failed runs, sources that stopped loading.'],
  ] },
  { when: 'Each month', sub: 'around the edition, about an hour', steps: [
    ['Read and publish the edition', '/admin/radar/editions', 'The agents draft it on the edition day; nothing is public until you publish.'],
    ['Approve the key moves', '/admin/companies/strategy#waiting', 'Moves of customers and competitors found in the month\'s news.'],
    ['Review the analysis proposals', '/admin/companies/analysis', 'Profile, SWOT and insight changes; each can be undone.'],
  ] },
  { when: 'Each quarter', sub: 'after the reporting season', steps: [
    ['Upload our own numbers', '/admin/own', 'The business units\' key figures workbook, once the quarter closes.'],
    ['Check the quarterly results', '/admin/companies/results-agent', 'Which companies are complete, which are late or figures only.'],
    ['Read the quarter bulletin', '/quarter', 'One read-through per unit and for all Fibers.'],
  ] },
];

