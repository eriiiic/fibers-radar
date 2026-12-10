// Shared admin kit: /admin/radar/guide ("How it works"). The radar's workflow, loops and agents in drawings, for
// anyone who joins the work and is not technical. Do not edit a copy in a site's repo.
//
// The drawings read the live settings (scouting days, edition day, which agents are on), so the page stays true when
// the schedule changes. Colours say who does a step: grey code, violet an AI agent, amber you, green where it shows.
//
// A site adds its own streams of work with useRadarAdmin({ guide: { ... } }), every key optional:
//   lede      HTML of the opening paragraph
//   rowName   the radar's own row in the system map (default: the radar's name)
//   rows      async (env, x) => [{ name, sub, cells: [4 x { kind, title, what, href? }] }]   more rows of the system map
//   mapNote   async (env, x) => HTML under the system map
//   loopNodes async (env, x) => [{ t, s, kind }]      steps added at the end of the edition loop
//   loops     async (env, x) => [{ id, title, center: [big, small], nodes }]   more loops
//   checks    [{ a, b, what, result, code? }]         more "who checks whom" pairs (code: the checker is a rule in code)
//   routine   [{ when, sub, steps: [[text, href, why]] }]   replaces the radar's own routine
//   group     (agent) => the heading its card goes under
//   where     (v) => HTML of "Where to find it in this admin" (default: the radar's tabs)
// x = { sources, scoutDays, edition, weekly, budget } in words, from the settings.
import { card, esc } from './ui.js';
import { AGENTS_HEAD, DAYS, weekGrid } from './agents.js';
import { agentsData } from './radar-agents.js';
import { ROLES, SITE } from '../radar/profile.js';

export const GUIDE_PATH = '/admin/radar/guide';

let cfg = {};
let page = () => { throw new Error('useRadarAdmin({ page }) was not called'); };
let tabs = null;
/** Called by useRadarAdmin: the page shell, the site's own parts, and the radar's tabs when the site shows them. */
export function configureGuide(o) {
  if (o.page) page = o.page;
  if (o.guide) cfg = { ...cfg, ...o.guide };
  if (o.tabs) tabs = o.tabs;
}

const NAME = SITE.admin?.name ?? 'Radar';
const has = (r) => ROLES.includes(r);
const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const daysOf = (row) => (row ? row.cells.map((c, i) => (c ? i : -1)).filter((i) => i >= 0) : []);
/** Weekdays in a few letters each, for a drawing. */
export const shortDays = (ds) => (ds.length === 7 ? 'every day' : ds.length ? ds.map((d) => DAYS[d]).join(' ') : 'switched off');

/** The radar's own routine: what the cycle asks of a person. */
export const RADAR_ROUTINE = (weekly) => [
  { when: 'Each week', sub: '10 minutes, optional', steps: [
    ['Glance at the signals the agents kept', '/admin/radar/signals', 'Reject one that is noise, or add an article they missed.'],
    ['Check the radar overview', '/admin/radar', 'AI allowance, failed runs, sources that stopped loading.'],
    ...(weekly ? [['Read and publish the edition', '/admin/radar/editions', 'The agents draft it on the edition day; nothing is public until you publish.']] : []),
  ] },
  { when: 'Each month', sub: weekly ? 'a few minutes' : 'around the edition, about an hour', steps: [
    ...(weekly ? [] : [['Read and publish the edition', '/admin/radar/editions', 'The agents draft it on the edition day; nothing is public until you publish.']]),
    ...(has('editor') ? [['Publish or drop the deep dives', '/admin/radar/editions', 'The 3 to 5 topics that moved most, with the case against.']] : []),
    ['Look at the sources that fail', '/admin/radar/sources', 'The monthly check-up removes dead feeds; fix or replace the ones you care about.'],
  ] },
  { when: 'Now and then', sub: 'only to fix or improve the output', steps: [
    ['Tune a prompt', '/admin/radar/agents', 'As a draft, tested on stored articles before it is put in use.'],
    ['Change the schedule or the allowance', '/admin/radar/settings', 'Scouting days, edition day, daily AI cap.'],
  ] },
];

// The system in one picture: one row per stream of work; four columns.
const cell = (c) => `<${c.href ? `a href="${esc(c.href)}"` : 'div'} class="hw-c k-${c.kind}"><b>${esc(c.title)}</b>${c.what ? `<span>${esc(c.what)}</span>` : ''}</${c.href ? 'a' : 'div'}>`;
function systemMap(rows, note, links = true) {
  const head = ['Where it comes from', 'What the AI agents do', 'Who checks', 'Where it shows'];
  return `<div class="hw-map" role="table" aria-label="The system in one picture">
<div class="hw-r hw-h" role="row"><div role="columnheader"></div>${head.map((h) => `<div role="columnheader">${h}</div>`).join('')}</div>
${rows.map((r) => `<div class="hw-r" role="row"><div class="hw-n" role="rowheader"><b>${esc(r.name)}</b><span>${esc(r.sub ?? '')}</span></div>${r.cells.map((c) => `<div role="cell" class="hw-cc">${cell(links ? c : { ...c, href: '' })}</div>`).join('')}</div>`).join('')}
</div>${note ? `<div class="hw-ask">${note}</div>` : ''}`;
}

/**
 * A loop drawn as a ring: nodes around an ellipse, an arrowhead between each pair, the cadence in the middle.
 * A step that is checked carries `check: { t, s, kind }`: the doer and the checker are drawn as two boxes side by side,
 * with an arrow across (hands over) and a dashed arrow back (sends back to revise). The drawing widens to make room.
 */
export function ring(id, title, center, nodes) {
  const pw = 156, gap = 26, half = pw + gap / 2;
  // A pair is twice as wide: the ellipse widens so that a pair on the side stays clear of the cadence in the middle.
  const pairs = nodes.some((n) => n.check), R = 205, RX = R * (pairs ? 1.5 : 1.15);
  const W = pairs ? Math.ceil(2 * (RX + half) + 12) : 660, H = 560, cx = W / 2, cy = H / 2, bw = 160, bh = 58;
  const at = (a) => [cx + RX * Math.cos(a), cy + R * Math.sin(a)];
  const pts = nodes.map((_, i) => at(-Math.PI / 2 + (i * 2 * Math.PI) / nodes.length));
  const track = `<ellipse cx="${cx}" cy="${cy}" rx="${RX.toFixed(1)}" ry="${R}" class="hw-arc"/>`;
  const arcs = track + nodes.map((_, i) => {
    const m = -Math.PI / 2 + ((i + 0.5) * 2 * Math.PI) / nodes.length;
    const [x0, y0] = at(m - 0.03), [x1, y1] = at(m + 0.03);
    return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)} L${x1.toFixed(1)} ${y1.toFixed(1)}" class="hw-arc" marker-end="url(#${id}-arr)"/>`;
  }).join('');
  const f = (v) => v.toFixed(1);
  const one = (n, x, y, w = bw) => `<g class="hw-node k-${n.kind}"><rect x="${f(x - w / 2)}" y="${f(y - bh / 2)}" width="${w}" height="${bh}" rx="9"/><text x="${f(x)}" y="${f(y - 5)}" class="t">${esc(n.t)}</text><text x="${f(x)}" y="${f(y + 14)}" class="s">${esc(String(n.s ?? '').slice(0, 28))}</text></g>`;
  const box = (n, [x, y], i) => {
    if (!n.check) return one(n, x, y);
    // The pair reads in the direction of travel: left to right on the upper half, right to left on the lower half.
    const dir = Math.sin(-Math.PI / 2 + (i * 2 * Math.PI) / nodes.length) > 0.05 ? -1 : 1;
    const d = (dir * (pw + gap)) / 2, g = (dir * gap) / 2;
    const link = `<path d="M${f(x - g + dir)} ${f(y - 7)}H${f(x + g - 3 * dir)}" class="hw-arc" marker-end="url(#${id}-chk)"/><path d="M${f(x + g - dir)} ${f(y + 7)}H${f(x - g + 3 * dir)}" class="hw-arc dash" marker-end="url(#${id}-chk)"/>`;
    // The ring's track runs behind the pair: a plain card-coloured block hides it in the gap between the two boxes.
    const mask = `<rect x="${f(x - half)}" y="${f(y - bh / 2)}" width="${f(2 * half)}" height="${bh}" class="hw-mask"/>`;
    return `<g class="hw-pairbox">${mask}${one(n, x - d, y, pw)}${link}${one({ kind: 'ai', ...n.check }, x + d, y, pw)}</g>`;
  };
  const label = (n) => `${esc(n.t)} (${esc(n.s)})${n.check ? `, checked by ${esc(n.check.t)} (${esc(n.check.s)})` : ''}`;
  const svg = `<svg class="hw-ring" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-t"><title id="${id}-t">${esc(title)}: ${nodes.map(label).join(', then ')}</title>
<defs><marker id="${id}-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path d="M0 0 10 5 0 10z" class="hw-head"/></marker><marker id="${id}-chk" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 10 5 0 10z" class="hw-head"/></marker></defs>
${arcs}<text x="${cx}" y="${cy - 6}" class="hw-c1">${esc(center[0])}</text><text x="${cx}" y="${cy + 16}" class="hw-c2">${esc(center[1])}</text>${nodes.map((n, i) => box(n, pts[i], i)).join('')}</svg>`;
  // On a phone the ring would be too small to read: the same steps as a list, the checker under its doer.
  const item = (n) => `<li class="k-${n.kind}"><b>${esc(n.t)}</b><span>${esc(n.s)}</span>${n.check ? `<div class="hw-chk k-${n.check.kind ?? 'ai'}"><b>${esc(n.check.t)}</b><span>${esc(n.check.s)}</span></div>` : ''}</li>`;
  const list = `<ol class="hw-steps">${nodes.map(item).join('')}</ol>`;
  return `<figure class="hw-loop"><figcaption><b>${esc(title)}</b></figcaption>${svg}${list}</figure>`;
}

// Who checks whom: one model writes, another tries to fault it.
function checks(pairs) {
  const one = (p) => `<li class="hw-pair"><div class="hw-c k-ai"><b>${esc(p.a)}</b><span>writes</span></div><div class="hw-pa" aria-hidden="true"><svg viewBox="0 0 60 40">${p.code ? '<path d="M4 20h48" class="hw-arc" marker-end="url(#pk)"/>' : '<path d="M4 14h48" class="hw-arc" marker-end="url(#pk)"/><path d="M56 28H8" class="hw-arc dash" marker-end="url(#pk)"/>'}</svg></div><div class="hw-c k-${p.code ? 'code' : 'ai'}"><b>${esc(p.b)}</b><span>${esc(p.what)}</span></div><p>${esc(p.result)}</p></li>`;
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><marker id="pk" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 10 5 0 10z" class="hw-head"/></marker></defs></svg><ul class="hw-pairs">${pairs.map(one).join('')}</ul>`;
}

// The agents, grouped, from the live list.
function agentCards(d, links = true) {
  const groups = new Map();
  for (const a of d.agents) { const g = cfg.group ? cfg.group(a) : a.group; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(a); }
  const tag = links ? 'a' : 'div';
  const cardOf = (a) => `<${tag} class="hw-ag${a.off ? ' is-off' : ''}"${links ? ` href="${esc(a.prompt?.href ?? '/admin/radar/agents')}"` : ''}><span class="hw-ag-h"><b>${esc(a.label)}</b>${a.off ? '<span class="pill mid">Off</span>' : ''}</span><span class="hw-ag-j">${esc(a.job)}</span><span class="hw-ag-w">${esc(a.when || '')}</span></${tag}>`;
  return [...groups].filter(([, l]) => l.length).map(([g, list]) => `<section class="hw-ags">${groups.size > 1 ? `<h3>${esc(g)}</h3>` : ''}<div class="hw-ag-grid">${list.map(cardOf).join('')}</div></section>`).join('');
}

/** "Where to find it": two halves, the regular work and the setup. groups: [{ title?, setup?, items: [{ path, label, what }] }]. */
export function whereMap(groups) {
  const block = (g) => `<section>${g.title ? `<h4>${esc(g.title)}</h4>` : ''}<ul>${g.items.map((i) => `<li><a href="${esc(i.path)}">${esc(i.label)}</a><span>${esc(i.what ?? '')}</span></li>`).join('')}</ul></section>`;
  return `<div class="hw-where"><div class="hw-half is-work"><h3>Regular work</h3><p class="muted">Review, correct, approve. What the weekly and monthly cycle asks of you.</p>${groups.filter((g) => !g.setup).map(block).join('')}</div>
<div class="hw-half is-setup"><h3>Setup and tuning</h3><p class="muted">How the engine is configured. Change it rarely, and only to fix or improve the output.</p>${groups.filter((g) => g.setup).map(block).join('')}</div></div>`;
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
.hw-c.k-none{box-shadow:0 0 0 1px var(--line) inset;background:transparent}
.hw-c.k-none b{color:var(--muted);font-weight:500}
a.hw-c:hover{box-shadow:0 0 0 1px var(--ink-2);text-decoration:none}
.hw-c b{font-size:13px}.hw-c span{font-size:12px;color:var(--muted)}
.hw-ask{margin:12px 0 0;padding:10px 12px;border-radius:8px;background:var(--sunk);font-size:13px}
.hw-loops{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,720px),1fr));gap:16px}
.hw-loop .hw-ring{max-width:980px;margin:0 auto}
.hw-loops.one{grid-template-columns:minmax(0,640px)}
.hw-loop{margin:0}
.hw-loop figcaption{font-size:14px;margin:0 0 4px}
.hw-ring{width:100%;height:auto;display:block}
.hw-ring .hw-node rect{fill:var(--k-bg);stroke:var(--k-ln);stroke-width:1.2}
.hw-ring .hw-node.k-code rect{fill:var(--card);stroke:var(--line-2)}
.hw-ring .hw-mask{fill:var(--card);stroke:none}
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
.hw-chk{display:flex;flex-direction:column;margin:6px 0 0;padding:6px 9px;border-radius:7px;background:var(--k-bg);box-shadow:0 0 0 1px var(--k-ln)}
.hw-chk.k-code{background:var(--card);box-shadow:0 0 0 1px var(--line-2)}
.hw-chk b::before{content:'Checked by ';font-weight:400;color:var(--muted)}
.hw-pairs{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.hw-pair{display:grid;grid-template-columns:1fr 60px 1fr;align-items:center;gap:0;padding:12px;border-radius:10px;background:var(--sunk)}
.hw-pair p{grid-column:1/-1;margin:8px 0 0;font-size:12.5px;color:var(--ink-2)}
.hw-pa svg{width:60px;height:40px;display:block}
.hw-ags{margin:0 0 14px}.hw-ags h3{font-size:14px;margin:0 0 8px}
.hw-ag-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
.hw-ag{display:flex;flex-direction:column;gap:4px;padding:11px 13px;border-radius:9px;background:var(--card);box-shadow:0 0 0 1px var(--line);color:var(--ink);text-decoration:none}
.hw-ag:hover{box-shadow:0 0 0 1px var(--ink-2);text-decoration:none}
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
@media (max-width:760px){.hw-h{display:none}.hw-r{grid-template-columns:1fr;gap:6px;padding:10px;border-radius:10px;background:var(--sunk)}.hw-cc{padding:0}.hw-cc::after{display:none}
  .hw-ring{display:none}.hw-steps{display:block}.hw-half li{grid-template-columns:1fr;gap:0}}
</style>`;

const TAB_WHAT = {
  '/admin/radar': 'Today\'s AI use, the last runs and the latest edition.',
  '/admin/radar/editions': 'Read, correct and publish each edition.',
  '/admin/radar/trends': 'The trends on the radar, their ring and segment; edit the wording.',
  '/admin/radar/signals': 'What the agents kept or dropped this cycle; add or reject one.',
  '/admin/radar/activity': 'Every job: its state, last and next run, Run now.',
  '/admin/radar/sources': 'The feeds the radar reads, their weight and health.',
  '/admin/radar/agents': 'Every AI agent: its model, its prompt and its versions.',
  '/admin/radar/settings': 'Schedule, AI allowance, what makes the cut, publishing.',
  '/admin/radar/guide': 'This page.',
};

/**
 * The page's parts as HTML, for the admin page and for a site's own public version of it.
 * links: false drops every link into the admin; words maps each label (a public page says who, not "you").
 */
export async function guideParts(env, { links = true, words = (t) => t, v = null } = {}) {
  const w = (t) => (t === undefined || t === null ? t : words(String(t)));
  const db = env.DB;
  const d = await agentsData(env);
  const row = (label) => d.week.find((r) => r.label === label);
  const sources = Number((await db.prepare(`SELECT COUNT(*) AS c FROM radar_sources WHERE active = 1`).first().catch(() => null))?.c ?? 0);
  const edRow = row('Edition team');
  const edDay = daysOf(edRow)[0];
  const edCell = edRow?.cells[edDay] ?? '';
  const weekly = edCell === 'Edition';
  const pub = d.lanes.find((l) => l.title === 'Write the edition')?.steps.find((s) => s.kind === 'you');
  const x = {
    sources, weekly,
    scoutDays: shortDays(daysOf(row('Scout, analyst, challenger'))),
    edition: edDay === undefined ? 'switched off' : weekly ? `every ${LONG[edDay]}` : `${edCell} ${LONG[edDay]} of the month`,
    budget: d.budget?.cap ? `${Number(d.budget.cap).toLocaleString('en-GB')} neurons a day` : 'a daily cap',
  };
  const rows = [
    { name: cfg.rowName ?? NAME, sub: 'trends and signals', cells: [
      { kind: 'code', title: 'News feeds', what: `${sources} sources, read every 30 minutes`, href: '/admin/radar/sources' },
      { kind: 'ai', title: 'Scout, analyst, challenger', what: `filter and keep the signals, ${x.scoutDays}`, href: '/admin/radar/agents' },
      { kind: 'you', title: 'You publish the edition', what: `strategist and reviewer draft it, ${x.edition}`, href: '/admin/radar/editions' },
      { kind: 'out', title: 'Radar and edition pages', what: `trends by ring and segment${has('editor') ? ', deep dives' : ''}` },
    ] },
    ...(cfg.rows ? await cfg.rows(env, x) : []),
  ];
  const cadence = weekly ? 'Every week' : 'Every month';
  const loopNodes = [
    { t: 'Collect the news', s: 'feeds, every 30 min', kind: 'code' },
    { t: 'Scout', s: `throws out noise, ${x.scoutDays}`, kind: 'ai' },
    { t: 'Analyst', s: 'keeps or drops each article', kind: 'ai', check: { t: 'Challenger', s: 'tries to kill the case', kind: 'ai' } },
    { t: 'Kept signals', s: 'wait for the edition', kind: 'code' },
    { t: 'Strategist', s: 'drafts the edition', kind: 'ai', check: { t: 'Reviewer', s: 'checks against the evidence', kind: 'ai' } },
    { t: 'You publish', s: pub?.what?.startsWith('or it goes') ? 'or it goes out once passed' : 'read, correct, publish', kind: 'you' },
    ...(has('editor') ? [{ t: 'Deep dives', s: 'the topics that moved most', kind: 'ai' }] : [{ t: 'Radar online', s: 'trends move ring by ring', kind: 'out' }]),
    ...(cfg.loopNodes ? await cfg.loopNodes(env, x) : []),
  ];
  // With site steps added the ring gets crowded (a checked step takes two boxes' width): the kept-signals stop gives its place.
  const said = (n) => ({ ...n, t: w(n.t), s: w(n.s), ...(n.check ? { check: { ...n.check, t: w(n.check.t), s: w(n.check.s) } } : {}) });
  const nodes = (loopNodes.length > 6 ? loopNodes.filter((n) => n.t !== 'Kept signals') : loopNodes).map(said);
  const loops = [ring('lm', weekly ? 'The weekly loop' : 'The monthly loop', [cadence, `edition: ${x.edition}`], nodes), ...(cfg.loops ? await cfg.loops(env, x) : []).map((l) => ring(l.id, l.title, l.center, l.nodes.map(said)))];
  const pairs = [
    { a: 'Analyst', b: 'Challenger', what: 'tries to kill the case', result: 'A signal is kept only if the challenger, a different model, cannot show it is noise or not in the source.' },
    { a: 'Strategist', b: 'Reviewer', what: 'checks against the evidence', result: 'The edition is revised until the reviewer passes it. Then it still waits for you.' },
    ...(has('critic') ? [{ a: 'Deep dive writer', b: 'Critic', what: 'writes the case against', result: 'Each deep dive carries the strongest argument against its own conclusion.' }] : []),
    ...(cfg.checks ?? []),
  ];
  const key = `<p class="hw-key"><span><i class="k-code"></i>Code, no AI</span><span><i class="k-ai"></i>AI agent</span><span><i class="k-you"></i>${esc(w('You decide'))}</span><span><i class="k-out"></i>Where it shows</span></p>`;
  const saidRows = rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, title: w(c.title), what: w(c.what) })) }));
  const saidPairs = pairs.map((p) => ({ ...p, a: w(p.a), b: w(p.b), what: w(p.what), result: w(p.result) }));
  const routineList = cfg.routine ?? RADAR_ROUTINE(weekly);
  const routine = `<div class="hw-routine">${routineList.map((g, i) => `<section class="${['k-code', 'k-you', 'k-out'][i % 3]}"><h3>${esc(g.when)}</h3><p>${esc(g.sub)}</p><ol>${g.steps.map(([t, h]) => `<li><a href="${esc(h)}">${esc(t)}</a></li>`).join('')}</ol></section>`).join('')}</div>`;
  const where = !links ? '' : cfg.where ? cfg.where(v) : tabs ? whereMap([{ items: tabs.work.map(([p, l]) => ({ path: p, label: l, what: TAB_WHAT[p] })) }, { setup: true, items: tabs.setup.map(([p, l]) => ({ path: p, label: l, what: TAB_WHAT[p] })) }]) : '';
  const lede = cfg.lede ?? `${esc(NAME)} reads its news sources every day and turns them into a radar of what is changing, with an edition ${weekly ? 'each week' : 'each month'}. <b>AI agents do the reading and the first draft; a second model checks each draft; you approve what is published.</b> The agents work inside ${esc(x.budget)}.`;
  const note = cfg.mapNote ? await cfg.mapNote(env, x) : '';

  return {
    name: NAME, x, weekly, lede, key, note, style: STYLE, rowCount: rows.length, loopCount: loops.length,
    map: systemMap(saidRows, note, links),
    loops: `<div class="hw-loops${loops.length === 1 ? ' one' : ''}">${loops.join('')}</div>`,
    checks: checks(saidPairs),
    routine, where,
    agents: agentCards(d, links),
    week: weekGrid(d.week),
  };
}

export async function guidePage(env, url, v, badges) {
  const g = await guideParts(env, { v });
  const { weekly, rowCount: nRows, loopCount: nLoops } = g;
  const body = `<p class="hw-lede">${g.lede}</p>
${card('The system in one picture', `${g.key}${g.map}`, { sub: `${nRows > 1 ? `${nRows} streams of work. Read each row` : 'Read the row'} from left to right. Boxes with a link open the page where that step is set or reviewed.` })}
${card(nLoops > 1 ? 'The loops' : 'The loop', `${g.key}${g.loops}`, { sub: `${nLoops > 1 ? 'The cycles run side by side. ' : ''}The ${weekly ? 'weekly' : 'monthly'} loop ends with an edition you publish. Where a step is checked, the checker sits beside it. Days are UTC and come from the current settings.` })}
${card('Who checks whom', g.checks, { sub: 'No AI draft goes straight to the page. A different model, or a rule in code, tries to fault it first.' })}
${card('Your routine', g.routine, { sub: 'What the cycle asks of a person.' })}
${card('The agents', g.agents, { sub: 'Each card opens the agent\'s page: its model, its prompt and the versions of that prompt.' })}
${card('The week', g.week, { sub: 'Who uses the day\'s AI allowance, by weekday (UTC).' })}
${g.where ? card('Where to find it in this admin', g.where, { sub: 'Two halves. The regular work is what you do each week and month; setup and tuning change how the agents work.' }) : ''}`;
  return page(v, { title: 'How it works', sub: `The workflow, the loops and the agents behind ${esc(NAME)}, in pictures.`, body, head: AGENTS_HEAD + g.style, badges, periodic: false });
}
