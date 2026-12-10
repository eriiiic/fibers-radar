// /admin/guide: how Fibers Radar works, in drawings, for anyone who joins the work. Written for readers who are not
// technical. The drawings read the live settings (scouting days, edition day, refresh day, which agents are on), so the
// page stays true when the schedule changes. Colours say who does a step: grey code, violet an AI agent, amber you,
// green where it shows. No step is paid: every agent runs on Cloudflare's free daily AI allowance.
import { card, esc } from '../admin-kit/index.js';
import { AGENTS_HEAD, DAYS, weekGrid } from '../admin-kit/agents.js';
import { agentsData } from '../admin-kit/radar-agents.js';
import { refreshSettings } from '../companies/refresh.js';
import { agentSettings } from '../companies/results-agent.js';
import { ROUTINE } from './review.js';
import { menuGroups, page } from './ui.js';

const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ord = (d) => `${d}${['th', 'st', 'nd', 'rd'][d % 10 > 3 || [11, 12, 13].includes(d % 100) ? 0 : d % 10]}`;
const daysOf = (row) => (row ? row.cells.map((c, i) => (c ? i : -1)).filter((i) => i >= 0) : []);
const shortDays = (ds) => (ds.length === 7 ? 'every day' : ds.length ? ds.map((d) => DAYS[d]).join(' ') : 'switched off');

// The system in one picture ---------------------------------------------------------------------------------------------
// One row per stream of work; four columns: where it comes from, what the agents do, who checks, where it shows.
function systemMap(x) {
  const cell = (kind, title, what, href) => `<${href ? `a href="${esc(href)}"` : 'div'} class="hw-c k-${kind}"><b>${esc(title)}</b>${what ? `<span>${esc(what)}</span>` : ''}</${href ? 'a' : 'div'}>`;
  const rows = [
    { name: 'Radar', sub: 'trends and signals', cells: [
      cell('code', 'News feeds', `${x.sources} sources, read every 30 minutes`, '/admin/radar/sources'),
      cell('ai', 'Scout, analyst, challenger', `filter and keep the signals, ${x.scoutDays}`, '/admin/radar/agents'),
      cell('you', 'You publish the edition', `strategist and reviewer draft it, ${x.edition}`, '/admin/radar/editions'),
      cell('out', 'Radar, edition, alerts', 'trends by ring and segment, deep dives', null),
    ] },
    { name: 'Companies and news', sub: 'customers and competitors', cells: [
      cell('code', 'Kept signals and reports', 'news that names a listed company', '/admin/companies'),
      cell('ai', 'Key moves, profiles, insights', `monthly refresh, the ${x.refreshDay} of the month`, '/admin/radar/agents'),
      cell('you', x.movesYou ? 'You approve moves and changes' : 'You check, undo if needed', 'Key moves and Analysis proposals', '/admin/companies/analysis'),
      cell('out', 'Company pages, Moves', 'SWOT, matrix, heatmap, timeline', null),
    ] },
    { name: 'Results', sub: 'quarterly figures', cells: [
      cell('code', 'Figures page and release', 'income statement read as a table, no AI', null),
      cell('ai', 'Results agent', `${x.resultsDays}; numbers not in the sources are dropped`, '/admin/companies/results-agent'),
      cell('you', 'You check what is late', 'Quarterly results page', '/admin/companies/results-agent'),
      cell('out', 'Results, Quarter, Margins', 'per company and per unit', null),
    ] },
    { name: 'Market data', sub: 'prices and volumes', cells: [
      cell('code', 'FRED, Eurostat, ECB', 'each series fetched once a day', '/admin/markets'),
      cell('ai', 'Read by the agents', 'one radar item a month; context for analysis and Ask', null),
      cell('none', 'No approval needed', 'official statistics', null),
      cell('out', 'Markets, Outlook', 'charts with the month\'s moves', null),
    ] },
    { name: 'Our own numbers', sub: 'the units\' key figures', cells: [
      cell('you', 'You upload the workbook', 'once a quarter, after the close', '/admin/own'),
      cell('none', 'No AI', 'read and checked in code', null),
      cell('none', 'Seen behind the password only', 'never sent to an AI model', null),
      cell('out', 'Our numbers, Compare', 'us next to peers, by unit', null),
    ] },
  ];
  const head = ['Where it comes from', 'What the AI agents do', 'Who checks', 'Where it shows'];
  return `<div class="hw-map" role="table" aria-label="The system in one picture">
<div class="hw-r hw-h" role="row"><div role="columnheader"></div>${head.map((h) => `<div role="columnheader">${h}</div>`).join('')}</div>
${rows.map((r) => `<div class="hw-r" role="row"><div class="hw-n" role="rowheader"><b>${esc(r.name)}</b><span>${esc(r.sub)}</span></div>${r.cells.map((c) => `<div role="cell" class="hw-cc">${c}</div>`).join('')}</div>`).join('')}
</div>
<div class="hw-ask"><b>Ask the radar</b> reads all five rows to answer a question in plain words, with its sources. It is on the public pages, capped at ${esc(x.askCap)} questions a day.</div>`;
}

// A loop drawn as a ring: nodes around a circle, arrows between them, the cadence in the middle -----------------------------
function ring(id, title, center, nodes) {
  const W = 620, H = 560, cx = W / 2, cy = H / 2, R = 205, bw = 160, bh = 58;
  const pts = nodes.map((_, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / nodes.length; return [cx + R * Math.cos(a) * 1.08, cy + R * Math.sin(a)]; });
  // A faint track around the ellipse, behind the boxes, and one arrowhead midway between each pair of steps.
  const at = (a) => [cx + R * 1.08 * Math.cos(a), cy + R * Math.sin(a)];
  const track = `<ellipse cx="${cx}" cy="${cy}" rx="${(R * 1.08).toFixed(1)}" ry="${R}" class="hw-arc"/>`;
  const arcs = track + nodes.map((_, i) => {
    const m = -Math.PI / 2 + ((i + 0.5) * 2 * Math.PI) / nodes.length;
    const [x0, y0] = at(m - 0.03), [x1, y1] = at(m + 0.03);
    return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)} L${x1.toFixed(1)} ${y1.toFixed(1)}" class="hw-arc" marker-end="url(#${id}-arr)"/>`;
  }).join('');
  const box = (n, [x, y]) => `<g class="hw-node k-${n.kind}"><rect x="${(x - bw / 2).toFixed(1)}" y="${(y - bh / 2).toFixed(1)}" width="${bw}" height="${bh}" rx="9"/><text x="${x.toFixed(1)}" y="${(y - 5).toFixed(1)}" class="t">${esc(n.t)}</text><text x="${x.toFixed(1)}" y="${(y + 14).toFixed(1)}" class="s">${esc(n.s)}</text></g>`;
  const svg = `<svg class="hw-ring" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t"><title id="${id}-t">${esc(title)}: ${nodes.map((n) => `${n.t} (${n.s})`).join(', then ')}</title>
<defs><marker id="${id}-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path d="M0 0 10 5 0 10z" class="hw-head"/></marker></defs>
${arcs}<text x="${cx}" y="${cy - 6}" class="hw-c1">${esc(center[0])}</text><text x="${cx}" y="${cy + 16}" class="hw-c2">${esc(center[1])}</text>${nodes.map((n, i) => box(n, pts[i])).join('')}</svg>`;
  // On a phone the ring would be too small to read: the same steps as a list.
  const list = `<ol class="hw-steps">${nodes.map((n) => `<li class="k-${n.kind}"><b>${esc(n.t)}</b><span>${esc(n.s)}</span></li>`).join('')}</ol>`;
  return `<figure class="hw-loop"><figcaption><b>${esc(title)}</b></figcaption>${svg}${list}</figure>`;
}

// Checks and balances: one model writes, another tries to fault it --------------------------------------------------------
function checks() {
  const pair = (a, b, what, result) => `<li class="hw-pair"><div class="hw-c k-ai"><b>${esc(a)}</b><span>writes</span></div><div class="hw-pa" aria-hidden="true"><svg viewBox="0 0 60 40"><path d="M4 14h48" class="hw-arc" marker-end="url(#pk)"/><path d="M56 28H8" class="hw-arc dash" marker-end="url(#pk)"/></svg></div><div class="hw-c k-ai"><b>${esc(b)}</b><span>${esc(what)}</span></div><p>${esc(result)}</p></li>`;
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><marker id="pk" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 10 5 0 10z" class="hw-head"/></marker></defs></svg>
<ul class="hw-pairs">
${pair('Analyst', 'Challenger', 'tries to kill the case', 'A signal is kept only if the challenger, a different model, cannot show it is noise or not in the source.')}
${pair('Strategist', 'Reviewer', 'checks against the evidence', 'The edition is revised until the reviewer passes it. Then it still waits for you.')}
${pair('Deep dive writer', 'Critic', 'writes the case against', 'Each deep dive carries the strongest argument against its own conclusion.')}
<li class="hw-pair"><div class="hw-c k-ai"><b>Results agent</b><span>writes</span></div><div class="hw-pa" aria-hidden="true"><svg viewBox="0 0 60 40"><path d="M4 20h48" class="hw-arc" marker-end="url(#pk)"/></svg></div><div class="hw-c k-code"><b>Number check</b><span>in code, no AI</span></div><p>Any sentence with a number that is not in the figures or the release is dropped before it is saved.</p></li>
</ul>`;
}

// The agents, grouped like the menu, from the live list ------------------------------------------------------------------
function agentCards(d) {
  const groups = new Map();
  for (const a of d.agents) { const g = a.group === 'Companies and news' ? a.group : a.id === 'co-results' ? 'Results' : a.group; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(a); }
  // The results agent sits with the company agents in the data; here it gets its own row like in the menu.
  for (const [g, list] of groups) { const r = list.findIndex((a) => a.id === 'co-results'); if (r >= 0 && g !== 'Results') { if (!groups.has('Results')) groups.set('Results', []); groups.get('Results').push(...list.splice(r, 1)); } }
  const cardOf = (a) => `<a class="hw-ag${a.off ? ' is-off' : ''}" href="${esc(a.prompt?.href ?? '/admin/radar/agents')}"><span class="hw-ag-h"><b>${esc(a.label)}</b>${a.off ? '<span class="pill mid">Off</span>' : ''}</span><span class="hw-ag-j">${esc(a.job)}</span><span class="hw-ag-w">${esc(a.when || '')}</span></a>`;
  return [...groups].filter(([, l]) => l.length).map(([g, list]) => `<section class="hw-ags"><h3>${esc(g === 'Fibers Radar' || g === 'Radar' ? 'Radar' : g)}</h3><div class="hw-ag-grid">${list.map(cardOf).join('')}</div></section>`).join('');
}

// Where to find it: the menu, split between the regular work and the setup ---------------------------------------------
function whereMap(v) {
  const groups = menuGroups(v, {});
  const block = (g) => `<section><h4>${esc(g.title ?? 'Start here')}</h4><ul>${g.items.map((i) => `<li><a href="${esc(i.path)}">${esc(i.label)}</a><span>${esc(i.what ?? '')}</span></li>`).join('')}</ul></section>`;
  const work = groups.filter((g) => !g.setup);
  const setup = groups.filter((g) => g.setup);
  return `<div class="hw-where"><div class="hw-half is-work"><h3>Regular work</h3><p class="muted">Review, correct, approve. What the weekly and monthly cycle asks of you.</p>${work.map(block).join('')}</div>
<div class="hw-half is-setup"><h3>Setup and tuning</h3><p class="muted">How the engine is configured. Change it rarely, and only to fix or improve the output.</p>${setup.map(block).join('')}</div></div>`;
}

const STYLE = `<style>
.hw-lede{max-width:78ch;font-size:15px;line-height:1.55;margin:0 0 18px}
.hw-key{display:flex;flex-wrap:wrap;gap:6px 18px;margin:0 0 14px;font-size:12.5px;color:var(--muted)}
.hw-key i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-2px}
.k-code{--k-bg:var(--sunk);--k-ln:var(--line-2)}
.k-none{--k-bg:transparent;--k-ln:var(--line)}
.k-ai{--k-bg:color-mix(in srgb,var(--violet-50) 80%,var(--card));--k-ln:color-mix(in srgb,var(--violet) 35%,transparent)}
.k-you{--k-bg:color-mix(in srgb,var(--amber-50) 80%,var(--card));--k-ln:color-mix(in srgb,var(--amber) 40%,transparent)}
.k-out{--k-bg:color-mix(in srgb,var(--green-50) 80%,var(--card));--k-ln:color-mix(in srgb,var(--green) 35%,transparent)}
.hw-key i.k-code,.hw-key i.k-ai,.hw-key i.k-you,.hw-key i.k-out{background:var(--k-bg);box-shadow:0 0 0 1px var(--k-ln)}
.hw-map{display:grid;gap:8px}
.hw-r{display:grid;grid-template-columns:150px repeat(4,minmax(0,1fr));gap:0;align-items:stretch}
.hw-h div{font-size:12px;font-weight:600;color:var(--muted);padding:0 0 2px 2px}
.hw-n{display:flex;flex-direction:column;justify-content:center;padding-right:10px}
.hw-n b{font-size:14px}.hw-n span{font-size:12px;color:var(--muted)}
.hw-cc{position:relative;padding-right:22px;display:flex}
.hw-cc:last-child{padding-right:0}
.hw-cc:not(:last-child)::after{content:'';position:absolute;right:6px;top:50%;width:10px;height:10px;margin-top:-5px;background:var(--muted);clip-path:polygon(0 15%,70% 50%,0 85%)}
.hw-c{flex:1;display:flex;flex-direction:column;gap:2px;padding:9px 11px;border-radius:8px;background:var(--k-bg);box-shadow:0 0 0 1px var(--k-ln);color:var(--ink);text-decoration:none;min-width:0}
.hw-c.k-none{box-shadow:0 0 0 1px var(--line) inset;border:0;background:transparent}
.hw-c.k-none b{color:var(--muted);font-weight:500}
a.hw-c:hover{box-shadow:0 0 0 1px var(--ink-2)}
.hw-c b{font-size:13px}.hw-c span{font-size:12px;color:var(--muted)}
.hw-ask{margin:12px 0 0;padding:10px 12px;border-radius:8px;background:var(--sunk);font-size:13px}
.hw-loops{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.hw-loop{margin:0}
.hw-loop figcaption{font-size:14px;margin:0 0 4px}
.hw-ring{width:100%;height:auto;display:block}
.hw-ring .hw-node rect{fill:var(--k-bg);stroke:var(--k-ln);stroke-width:1.2}
.hw-ring .hw-node.k-code rect{fill:var(--card);stroke:var(--line-2)}
.hw-ring text{text-anchor:middle;fill:var(--ink);font-family:inherit}
.hw-ring text.t{font-size:13.5px;font-weight:600}
.hw-ring text.s{font-size:11.5px;fill:var(--muted)}
.hw-ring .hw-c1{font-size:20px;font-weight:600;font-family:var(--serif,inherit)}
.hw-ring .hw-c2{font-size:12px;fill:var(--muted)}
.hw-arc{fill:none;stroke:var(--muted);stroke-width:1.6}
.hw-arc.dash{stroke-dasharray:4 3}
.hw-head{fill:var(--muted)}
.hw-steps{display:none;list-style:none;margin:0;padding:0;counter-reset:s}
.hw-steps li{counter-increment:s;display:flex;flex-direction:column;padding:8px 10px 8px 36px;margin:0 0 6px;border-radius:8px;background:var(--k-bg);box-shadow:0 0 0 1px var(--k-ln);position:relative;font-size:13px}
.hw-steps li.k-code{background:var(--card);box-shadow:0 0 0 1px var(--line-2)}
.hw-steps li::before{content:counter(s);position:absolute;left:12px;top:8px;font-weight:700;color:var(--muted)}
.hw-steps li span{font-size:12px;color:var(--muted)}
.hw-pairs{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.hw-pair{display:grid;grid-template-columns:1fr 60px 1fr;align-items:center;gap:0;padding:12px;border-radius:10px;background:var(--sunk)}
.hw-pair p{grid-column:1/-1;margin:8px 0 0;font-size:12.5px;color:var(--ink-2)}
.hw-pa svg{width:60px;height:40px;display:block}
.hw-ags{margin:0 0 14px}.hw-ags h3{font-size:14px;margin:0 0 8px}
.hw-ag-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
.hw-ag{display:flex;flex-direction:column;gap:4px;padding:11px 13px;border-radius:9px;background:var(--card);box-shadow:0 0 0 1px var(--line);color:var(--ink);text-decoration:none}
.hw-ag:hover{box-shadow:0 0 0 1px var(--ink-2)}
.hw-ag.is-off{opacity:.65}
.hw-ag-h{display:flex;justify-content:space-between;gap:8px;align-items:center}
.hw-ag-h b{font-size:13.5px}
.hw-ag-j{font-size:12.5px;color:var(--ink-2);display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.hw-ag-w{font-size:12px;color:var(--muted);margin-top:auto}
.hw-where{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:16px}
.hw-half{padding:14px 16px;border-radius:10px;background:var(--sunk)}
.hw-half h3{margin:0;font-size:15px}.hw-half>p{margin:2px 0 10px;font-size:12.5px}
.hw-half h4{margin:12px 0 4px;font-size:12px;color:var(--muted);font-weight:600}
.hw-half ul{list-style:none;margin:0;padding:0;display:grid;gap:5px}
.hw-half li{display:grid;grid-template-columns:180px 1fr;gap:10px;font-size:13px}
.hw-half li span{color:var(--muted);font-size:12.5px}
.hw-routine{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.hw-routine section{padding:12px 14px;border-radius:10px;background:var(--k-bg);box-shadow:0 0 0 1px var(--k-ln)}
.hw-routine h3{margin:0;font-size:14px}.hw-routine p{margin:2px 0 8px;font-size:12px;color:var(--muted)}
.hw-routine ol{margin:0;padding-left:18px;display:grid;gap:4px;font-size:13px}
@media (max-width:1100px){.hw-r{grid-template-columns:110px repeat(4,minmax(0,1fr))}.hw-loops,.hw-pairs,.hw-where,.hw-routine{grid-template-columns:1fr}}
@media (max-width:760px){.hw-h{display:none}.hw-r{grid-template-columns:1fr;gap:6px;padding:10px;border-radius:10px;background:var(--sunk)}.hw-cc{padding:0 0 0 0}.hw-cc::after{display:none}
  .hw-ring{display:none}.hw-steps{display:block}.hw-half li{grid-template-columns:1fr;gap:0}}
</style>`;

export async function guidePage(env, url, v, badges) {
  const db = env.DB;
  const d = await agentsData(env);
  const row = (label) => d.week.find((r) => r.label === label);
  const rs = await refreshSettings(db).catch(() => ({ day: 3 }));
  const ag = await agentSettings(db).catch(() => ({ on: false, days: [] }));
  const sources = Number((await db.prepare(`SELECT COUNT(*) AS c FROM radar_sources WHERE active = 1`).first().catch(() => null))?.c ?? 0);
  const askCap = (await db.prepare(`SELECT value FROM radar_settings WHERE key = 'ask_daily'`).first().catch(() => null))?.value ?? '15';
  const edRow = row('Edition team');
  const edDay = daysOf(edRow)[0];
  const edCell = edRow?.cells[edDay] ?? '';
  const x = {
    sources, askCap,
    scoutDays: shortDays(daysOf(row('Scout, analyst, challenger'))),
    edition: edDay === undefined ? 'switched off' : edCell === 'Edition' ? `every ${LONG[edDay]}` : `${edCell} ${LONG[edDay]} of the month`,
    refreshDay: ord(Number(rs.day ?? 3)),
    movesYou: rs.co_refresh_auto === 'off',
    resultsDays: ag.on ? `${shortDays(ag.days)}, ${ag.perDay} a day` : 'switched off',
  };
  const month = ring('lm', 'The monthly loop', ['Every month', `edition: ${x.edition}`], [
    { t: 'Collect the news', s: 'feeds, every 30 min', kind: 'code' },
    { t: 'Scout', s: `throws out noise, ${x.scoutDays}`, kind: 'ai' },
    { t: 'Analyst + challenger', s: 'keep or drop each article', kind: 'ai' },
    { t: 'Strategist + reviewer', s: 'draft the edition', kind: 'ai' },
    { t: 'You publish', s: 'read, correct, publish', kind: 'you' },
    { t: 'Deep dives', s: 'the topics that moved most', kind: 'ai' },
    { t: 'Key moves', s: `monthly refresh, ${x.refreshDay}`, kind: 'ai' },
    { t: 'Profiles + insights', s: x.movesYou ? 'you approve the changes' : 'published, can be undone', kind: x.movesYou ? 'you' : 'ai' },
  ]);
  const quarter = ring('lq', 'The quarterly loop', ['Every quarter', 'after the reporting season'], [
    { t: 'Companies report', s: 'results releases', kind: 'code' },
    { t: 'Figures read', s: 'income statement, no AI', kind: 'code' },
    { t: 'Results agent', s: x.resultsDays.slice(0, 26), kind: 'ai' },
    { t: 'Number check', s: 'unsourced figures dropped', kind: 'code' },
    { t: 'You upload ours', s: 'our own numbers workbook', kind: 'you' },
    { t: 'Compare + Outlook', s: 'us next to peers', kind: 'out' },
  ]);
  const key = '<p class="hw-key"><span><i class="k-code"></i>Code, no AI</span><span><i class="k-ai"></i>AI agent (free allowance)</span><span><i class="k-you"></i>You decide</span><span><i class="k-out"></i>Where it shows</span></p>';
  const budget = d.budget?.cap ? `${Number(d.budget.cap).toLocaleString('en-GB')} neurons a day` : 'a daily cap';
  const routine = `<div class="hw-routine">${ROUTINE.map((g, i) => `<section class="${['k-code', 'k-you', 'k-out'][i]}"><h3>${esc(g.when)}</h3><p>${esc(g.sub)}</p><ol>${g.steps.map(([t, h]) => `<li><a href="${esc(h)}">${esc(t)}</a></li>`).join('')}</ol></section>`).join('')}</div>`;

  const body = `<p class="hw-lede">Fibers Radar reads the news, company results and market statistics every day, and turns them into a monthly radar of what is changing for the Fibers business, a page per customer and competitor, and quarterly figures next to ours. <b>AI agents do the reading and the first draft; a second model checks each draft; you approve what is published.</b> Every agent runs on Cloudflare's free AI allowance, inside ${esc(budget)}: nothing is paid per use.</p>
${card('The system in one picture', `${key}${systemMap(x)}`, { sub: 'Five streams of work. Read each row from left to right. Boxes with a link open the page where that step is set or reviewed.' })}
${card('The loops', `${key}<div class="hw-loops">${month}${quarter}</div>`, { sub: 'Two cycles run side by side. The monthly loop ends with an edition you publish; the quarterly loop follows the reporting season. Days are UTC and come from the current settings.' })}
${card('Who checks whom', checks(), { sub: 'No AI draft goes straight to the page. A different model, or a rule in code, tries to fault it first.' })}
${card('Your routine', routine, { sub: 'What the cycle asks of a person. The same list, with what is waiting now, is on <a href="/admin/review">To review</a>.' })}
${card('The agents', `${agentCards(d)}`, { sub: 'Each card opens the agent\'s page: its model, its prompt and the versions of that prompt.' })}
${card('The week', `${weekGrid(d.week)}`, { sub: 'Who uses the day\'s AI allowance, by weekday (UTC). The radars share one free allowance, so the agents take turns.' })}
${card('Where to find it in this admin', whereMap(v), { sub: 'The menu has two halves. The regular work is what you do each week, month and quarter; setup and tuning change how the agents work.' })}`;
  return page(v, { title: 'How it works', sub: 'The workflow, the loops and the agents behind Fibers Radar, in pictures.', body, head: AGENTS_HEAD + STYLE, badges, periodic: false });
}
