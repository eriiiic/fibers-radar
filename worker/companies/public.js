// /companies and /companies/<slug>: the economic reading of the Fibers business's customers and competitors, per
// business unit, from the annual and quarterly reports read. Rendered into the same shell as the radar's pages.
import seed from './seed.json' with { type: 'json' };
import { VIEWS, withSiteBar } from '../nav.js';
import { KINDS, ROLES, ensureCompanies, getCompany, listCompanies, outlooks, readings } from './db.js';
import { dashboardData, ensureStrategy, getProfile } from './strategy.js';
import { comparePage } from './compare.js';
import { ensureResults, glance, resultsBlock, resultsFor, resultsStatus } from './results.js';
import { ensureQuarter, latestQuarters, quarterBlock } from './quarter.js';
import { glanceStrip, isKey, postureTag, relDots, signalTag, trendCell } from './glance.js';
import { UNITS } from '../radar/packs.js';
import { SITE } from '../radar/defaults.js';
import { esc, fill, fmtDay, notFound, paras, trendUrl } from '../admin-kit/radar-public.js';

const NAME = SITE.public.name;
const UNIT_CODE = { automotive: 'MOB', lifestyle: 'LS', nonwovens: 'HYG' };
const unitTitle = (s) => UNITS.find((u) => u.slug === s)?.title ?? s;
const href = (bu) => (bu ? `/companies?bu=${bu}` : '/companies');
const ext = (url, label) => `<a href="${esc(url)}" rel="nofollow noopener noreferrer" target="_blank">${label}</a>`;
const figure = (r) => (r?.figures?.[0] ? `${esc(r.figures[0].what)} ${esc(r.figures[0].value)}` : '');

/** The Fibers business's own published numbers (from the IVL annual report and fact sheet), as context. */
function ownBlock(bu) {
  const o = seed.own;
  if (!o?.rows?.length) return '';
  const key = { automotive: 'Mobility', lifestyle: 'Lifestyle', nonwovens: 'Hygiene' }[bu];
  const rows = o.rows.filter((r) => !key || r.name === key || r.name === 'Fibers');
  return `<section class="co-own" aria-labelledby="own-h"><h2 id="own-h">Our own numbers, for scale</h2><div class="co-scroll"><table class="co-table"><thead><tr><th>${esc(o.period)}</th>${o.cols.map((c) => `<th class="num">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr><th>${esc(r.name)}</th>${r.values.map((v) => `<td class="num">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<p class="rd-faint">${esc(o.note)} ${o.url ? ext(o.url, 'Source') : ''}</p></section>`;
}

const TABS = [['position', 'Position'], ['quarter', 'Quarter read-through'], ['moves', 'Moves'], ['companies', 'Companies'], ['readings', 'Readings'], ['numbers', 'Our numbers']];
const ROLE_NAME = { customer: 'Customer', competitor: 'Competitor', both: 'Both' };

/** Every company in view as one compact, sortable table (the dashboard script adds sorting and the search filter). */
const resultsCell = (r) => (r ? `<span class="co-res co-res--${r.complete ? 'full' : 'part'}" title="${r.complete ? 'Figures, the company\'s own commentary and outlook' : 'Figures only so far, from stockanalysis.com'}">${r.complete ? 'Complete' : 'Figures only'}</span> <span class="rd-faint">${esc(r.period)}</span>` : '<span class="rd-faint">None yet</span>');

const SIG_ORDER = { threat: 3, opportunity: 2, watch: 1 };
function allTable(list, res = new Map(), profs = new Map()) {
  const rel = (c) => Number(profs.get(c.id)?.relevance) || 0;
  const rows = list.slice().sort((a, b) => (isKey(profs.get(b.id)) - isKey(profs.get(a.id))) || (rel(b) - rel(a)) || (b.reports - a.reports) || a.name.localeCompare(b.name));
  const nFull = list.filter((c) => res.get(c.id)?.complete).length, nPart = list.filter((c) => res.has(c.id) && !res.get(c.id).complete).length;
  const nKey = list.filter((c) => isKey(profs.get(c.id))).length;
  const unitNames = (c) => c.units.map((u) => UNITS.find((x) => x.slug === u)?.short ?? u).join(', ');
  const COLS = [['Company'], ['Role'], ['Units and country'], ['For us', 1], ['Revenue trend', 1], ['Quarterly results'], ['Latest report'], ['Reports', 1]];
  const row = (c) => {
    const p = profs.get(c.id), r = res.get(c.id), g = r?.g, key = isKey(p);
    const forUs = p && (p.signal || p.posture) ? `<span class="fu">${signalTag(p.signal)}${relDots(p.relevance)}${postureTag(p.posture)}</span>` : '';
    return `<tr data-name="${esc(c.name.toLowerCase())}" data-reports="${c.reports + (r ? 1 : 0)}"${key ? ' data-key="1" class="is-key"' : ''}><th scope="row"><a href="/companies/${esc(c.slug)}" data-slug="${esc(c.slug)}">${esc(c.name)}</a>${key ? ' <span class="ky" title="Relevance 4 or 5 of 5">Key</span>' : ''}${p?.headline && key ? `<span class="ws-hl">${esc(p.headline)}</span>` : ''}</th><td>${esc(ROLE_NAME[c.role] ?? c.role)}</td><td>${esc(unitNames(c))}${c.country ? `<span class="ws-sub">${esc(c.country)}</span>` : ''}</td>
<td data-v="${(SIG_ORDER[p?.signal] ?? 0) * 10 + rel(c)}">${forUs}</td><td data-v="${g?.rev?.chg ?? -9999}">${trendCell(g)}</td><td>${resultsCell(r)}</td><td>${c.latest ? `${esc(c.latest.period)}${figure(c.latest) ? `: ${figure(c.latest)}` : ''}` : `<span class="rd-faint">${esc(c.size ?? (c.listed ? 'No report read yet' : 'Not listed'))}</span>`}</td><td class="num">${c.reports}</td></tr>`;
  };
  return `<section class="ws-all" aria-labelledby="all-h"><div class="ws-all__head"><h2 id="all-h">All companies tracked <span class="rd-faint">${list.length}</span></h2>
<p class="ws-all__key"><span class="ky">Key</span> ${nKey} most relevant to us, listed first <span class="co-res co-res--full">Complete</span> ${nFull} with full quarterly results <span class="co-res co-res--part">Figures only</span> ${nPart} with figures only</p>
<span class="ws-checks"><label class="ws-check"><input type="checkbox" id="ws-keyonly"> Key companies only</label><label class="ws-check"><input type="checkbox" id="ws-read" checked> With a report or results</label></span></div>
<div class="co-scroll" tabindex="0" role="region" aria-label="All companies tracked"><table class="co-table ws-table" id="ws-all"><thead><tr>${COLS.map(([t, n], i) => `<th scope="col"${i === 7 ? ' class="num"' : ''}><button type="button" class="dash-sort" data-col="${i}"${n ? ' data-num="1"' : ''}>${t}</button></th>`).join('')}</tr></thead><tbody>
${rows.map(row).join('\n')}
</tbody></table></div><p class="rd-faint ws-empty" hidden>No company matches.</p><p class="rd-faint ws-legend">Revenue trend: the last quarters of revenue in the company's own currency, and the change on the same quarter a year before. For us: the signal, the company's posture and its relevance to us, Claude's reading of its reports.</p></section>`;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** When a watch item falls, from its lead ("Q2 2027", "19 May 2027", "Late 2027", "Monthly"), as month numbers (year * 12 + month). */
export function watchWhen(lead) {
  const s = String(lead ?? '').toLowerCase();
  const y = (v) => Number(v) * 12;
  let m;
  if (/^(monthly|weekly|quarterly|ongoing|every )/.test(s)) return { ongoing: true };
  if ((m = new RegExp(`(\\d{1,2}) (${MONTHS.join('|')}) (\\d{4})`).exec(s))) { const v = y(m[3]) + MONTHS.indexOf(m[2]); return { a: v, b: v, day: Number(m[1]) }; }
  if ((m = /q([1-4]) to q([1-4]) (\d{4})/.exec(s))) return { a: y(m[3]) + (m[1] - 1) * 3, b: y(m[3]) + m[2] * 3 - 1 };
  if ((m = /q([1-4]) (\d{4})/.exec(s))) return { a: y(m[2]) + (m[1] - 1) * 3, b: y(m[2]) + m[1] * 3 - 1 };
  if ((m = /h([12]) (\d{4})/.exec(s))) return { a: y(m[2]) + (m[1] - 1) * 6, b: y(m[2]) + m[1] * 6 - 1 };
  if ((m = /early[- ](\d{4})/.exec(s))) return { a: y(m[1]), b: y(m[1]) + 2 };
  if ((m = /mid[- ](\d{4})/.exec(s))) return { a: y(m[1]) + 5, b: y(m[1]) + 6 };
  if ((m = /late[- ](\d{4})/.exec(s))) return { a: y(m[1]) + 9, b: y(m[1]) + 11 };
  if ((m = new RegExp(`(${MONTHS.join('|')}) (\\d{4})`).exec(s))) { const v = y(m[2]) + MONTHS.indexOf(m[1]); return { a: v, b: v }; }
  if ((m = /\b(20\d\d)\b/.exec(s))) return { a: y(m[1]), b: y(m[1]) + 11 };
  return null;
}

// What a move in each driver means for a fibre maker: more demand or higher prices help, more capacity hurts.
const SIGN = { demand: 1, supply: -1, 'prices and margins': 1, prices: 1, margins: 1 };
const DIR = { up: 1, flat: 0, down: -1, mixed: 0 };
const ARROW = {
  up: '<path d="M6 18 18 6M9 6h9v9"/>',
  down: '<path d="M6 6l12 12M18 9v9H9"/>',
  flat: '<path d="M4 12h15M14 7l5 5-5 5"/>',
  mixed: '<path d="M8 20V5M4 9l4-4 4 4M16 4v15M12 15l4 4 4-4"/>',
};
const DIR_WORD = { up: 'Rising', flat: 'Flat', down: 'Falling', mixed: 'Mixed' };

/** A reading's paragraphs with their lead in bold, so the eye finds "Customers", "Competitors", "For 2027" at once. */
export const leadBold = (html) => String(html).replace(/<p>(?!<strong>)((?:[A-Z][A-Za-z' ]{2,28}:)|(?:Customers|Competitors|Suppliers|For 20\d\d|In [A-Z][a-z]+)(?=[ ,]))/g, '<p><strong>$1</strong>');

/** The 18-month timeline of dated watch items, from now. */
function watchTimeline(items, now = new Date()) {
  const start = now.getUTCFullYear() * 12 + now.getUTCMonth(), N = 18, end = start + N - 1;
  const pct = (v) => `${(Math.max(0, Math.min(N, v)) / N * 100).toFixed(2)}%`;
  const dated = [], other = [];
  for (const it of items) {
    const w = it.when;
    if (w?.ongoing) dated.push({ ...it, ongoing: true, a: start });
    else if (w && w.b >= start && w.a <= end) dated.push({ ...it, a: Math.max(w.a, start), b: Math.min(w.b, end), day: w.day });
    else other.push(it);
  }
  dated.sort((x, y) => (x.ongoing ? -1 : 0) - (y.ongoing ? -1 : 0) || x.a - y.a);
  const years = [], ticks = [];
  for (let v = start; v <= end; v++) {
    const mo = ((v % 12) + 12) % 12;
    if (v === start) { if (mo === 0 || 12 - mo > 2) ticks.push(`<span class="co-tl__lab is-first" style="left:0" title="${MON[mo]} ${Math.floor(v / 12)}">${mo === 0 ? Math.floor(v / 12) : 'Now'}</span>`); }
    else if (mo === 0) { years.push(v); ticks.push(`<span class="co-tl__lab is-yr" style="left:${pct(v - start)}">${Math.floor(v / 12)}</span>`); }
    else if (mo % 3 === 0 && v - start > 1) ticks.push(`<span class="co-tl__lab" style="left:${pct(v - start)}">Q${mo / 3 + 1}</span>`);
  }
  const grid = years.map((v) => `<i class="co-tl__yr" style="left:${pct(v - start)}"></i>`).join('');
  const mark = (d) => d.ongoing
    ? `<span class="co-tl__bar is-ongoing" style="left:0;width:100%"></span>`
    : d.day && d.a === d.b
      ? `<span class="co-tl__pt" style="left:${pct(d.a - start + (d.day - 0.5) / 31)}"></span>`
      : `<span class="co-tl__bar" style="left:${pct(d.a - start)};width:${pct(d.b - d.a + 1)}"></span>`;
  const row = (d) => `<li><p class="co-tl__t">${d.lead ? `<b>${esc(d.lead)}</b> ` : ''}${esc(d.text)}</p><div class="co-tl__track" aria-hidden="true">${grid}${mark(d)}</div></li>`;
  return `<figure class="co-tl"><figcaption class="co-outlook__wh">Dates and signs to watch</figcaption>${dated.length ? `<div class="co-tl__axis" aria-hidden="true">${ticks.join('')}</div><ol class="co-tl__rows">${dated.map(row).join('')}</ol>` : ''}${other.length ? `<p class="co-tl__any">At any time</p><ul class="co-tl__list">${other.map((d) => `<li>${d.lead ? `<b>${esc(d.lead)}</b> ` : ''}${esc(d.text)}</li>`).join('')}</ul>` : ''}</figure>`;
}

/**
 * The 18-month outlook for one unit, drawn from its plain-text form (see outlooks in db.js): the call, one tile per driver
 * ("Demand [flat: short reading]: evidence") with its direction and what it means for us, the evidence on demand, and
 * the watch items ("- Q2 2027: ...") on an 18-month timeline.
 */
function outlookBlock(u, text, now) {
  if (!text) return '';
  const lines = String(text).split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const DRIVER = /^([A-Z][A-Za-z ,]{2,30})(?: \[(up|flat|down|mixed)(?::\s*([^\]]{1,120}))?\])?: (.*)$/;
  const call = lines.find((l) => !/^- /.test(l) && !DRIVER.test(l)) ?? '';
  const drivers = lines.filter((l) => l !== call && !/^- /.test(l)).map((l) => { const m = DRIVER.exec(l); return m ? { key: m[1], dir: m[2], short: m[3], text: m[4] } : { key: '', text: l }; });
  const tile = (d) => {
    const sign = (SIGN[d.key.toLowerCase()] ?? 0) * (DIR[d.dir] ?? 0);
    const tone = !d.dir ? '' : sign > 0 ? 'tail' : sign < 0 ? 'head' : 'even';
    const word = { tail: 'Tailwind for us', head: 'Headwind for us', even: 'Neutral for us' }[tone];
    return `<li class="co-ol__d${tone ? ` is-${tone}` : ''}">${d.dir ? `<svg class="co-ol__arrow" viewBox="0 0 24 24" role="img" aria-label="${DIR_WORD[d.dir]}">${ARROW[d.dir]}</svg>` : ''}<div><p class="co-ol__k">${esc(d.key)}${word ? ` <span class="co-ol__tag">${word}</span>` : ''}</p>${d.short ? `<p class="co-ol__v">${esc(d.short)}</p>` : ''}</div></li>`;
  };
  const tiles = drivers.filter((d) => d.key);
  const evidence = drivers.map((d) => d.key ? `<dt>${esc(d.key)}</dt><dd>${esc(d.text)}</dd>` : `<dd>${esc(d.text)}</dd>`).join('');
  const watch = lines.filter((l) => /^- /.test(l)).map((l) => { const t = l.slice(2); const m = /^([^:]{2,40}): (.+)$/.exec(t); const when = m ? watchWhen(m[1]) : null; return when ? { lead: m[1], text: m[2], when } : { lead: '', text: t, when: null }; });
  return `<div class="co-outlook"><p class="co-unit co-unit--${esc(u)}"><b>${esc(UNIT_CODE[u] ?? '')}</b>${esc(unitTitle(u))}</p><h3 class="co-reading__h">Market trend and outlook, next 18 months</h3>${call ? `<p class="co-outlook__call">${esc(call)}</p>` : ''}${tiles.length ? `<ul class="co-ol__drivers">${tiles.map(tile).join('')}</ul>` : ''}${evidence ? `<details class="co-ol__more"><summary>The evidence behind each driver</summary><dl class="co-outlook__dl">${evidence}</dl></details>` : ''}${watch.length ? watchTimeline(watch, now) : ''}<p class="rd-faint co-outlook__src">Claude's judgement from the radar's trends and signals and the companies' reports. Not a forecast of our results.</p></div>`;
}

async function homePage(db, bu) {
  const all = await listCompanies(db);
  const read = await readings(db);
  const look = await outlooks(db);
  const list = bu ? all.filter((c) => c.units.includes(bu)) : all;
  const nReports = all.reduce((n, c) => n + c.reports, 0);
  const latest = all.map((c) => c.latest?.published).filter(Boolean).sort().pop();
  const roles = `<div class="ws-seg ws-role" role="group" aria-label="Show" id="ws-role">${[['', 'All'], ['customer', 'Customers'], ['competitor', 'Competitors']].map(([r, t]) => `<button type="button" data-role="${r}" aria-pressed="${r ? 'false' : 'true'}">${t}</button>`).join('')}</div>`;
  const find = `<div class="ws-find"><label for="ws-find" class="sr">Find a company</label><input id="ws-find" type="search" list="ws-names" placeholder="Find a company" autocomplete="off" spellcheck="false"><kbd aria-hidden="true">/</kbd><datalist id="ws-names">${all.map((c) => `<option value="${esc(c.name)}" data-slug="${esc(c.slug)}"></option>`).join('')}</datalist></div>`;
  const bar = `<div class="ws-bar" id="ws-bar"><div class="ws-bar__row">${roles}${find}<a class="ws-reset" href="${href(bu)}">Reset filters</a></div></div>`;
  const reading = (bu ? [bu] : UNITS.map((u) => u.slug)).filter((u) => read[u] || look[u]).map((u) => `<section class="rd-view co-reading" aria-label="${esc(unitTitle(u))}">${outlookBlock(u, look[u])}${read[u] ? `<h3 class="co-reading__h">${esc(unitTitle(u))}: what the reports say</h3><div class="rd-prose">${leadBold(paras(read[u]))}</div>` : ''}${bu ? '' : `<p class="rd-more"><a href="${href(u)}">Open the ${esc(unitTitle(u))} view</a></p>`}</section>`).join('');
  // All units: the Fibers-wide bulletin, then one line per unit that opens its own. A unit: that unit's bulletin.
  const qUnits = bu ? [bu] : ['fibers', ...UNITS.map((u) => u.slug)];
  const qs = await latestQuarters(db, qUnits).catch(() => ({}));
  const qTitle = (u) => (u === 'fibers' ? 'All Fibers' : unitTitle(u));
  const unitLinks = bu ? '' : UNITS.filter((u) => qs[u.slug]).map((u) => `<li><a href="/companies?bu=${esc(u.slug)}&amp;tab=quarter"><span class="qt-units__u">${esc(u.title)}, ${esc(qs[u.slug].period)}</span><span class="qt-units__h">${esc(qs[u.slug].headline || qs[u.slug].title)}</span></a></li>`).join('');
  const quarter = bu ? [quarterBlock(qs[bu], qTitle)].filter(Boolean)
    : qs.fibers ? [quarterBlock(qs.fibers, qTitle), unitLinks ? `<section class="qt-units" aria-labelledby="qt-units-h"><h3 id="qt-units-h" class="qt-h">Each unit's bulletin</h3><ul>${unitLinks}</ul></section>` : '']
      : UNITS.map((u) => quarterBlock(qs[u.slug], qTitle)).filter(Boolean);
  const qIntro = `<p class="qt-intro">What customers' and competitors' latest quarterly results add up to: peers' margins on their own metric, stock, capacity, pricing and what it means for us. ${bu ? '' : 'This is the bulletin for the whole Fibers business; pick a unit at the top for its own. '}Each company's own block, with the same reading, is on its page.</p>`;
  const status = await resultsStatus(db);
  const profs = new Map((await db.prepare(`SELECT company_id, data FROM co_profiles`).all().catch(() => ({ results: [] }))).results.map((r) => { try { return [r.company_id, JSON.parse(r.data)]; } catch { return [r.company_id, {}]; } }));
  const dd = await dashboardData(db, all, bu);
  const idOf = new Map(all.map((c) => [c.slug, c.id]));
  // The latest quarter of each company, for the list's trend column: only numbers from its results block.
  for (const c of dd.companies) { const g = status.get(idOf.get(c.slug))?.g; if (g) c.q = { rev: g.rev ? { chg: g.rev.chg, vs: g.rev.vs, p: g.rev.p, spark: g.rev.spark } : null, tone: g.tone?.t ?? null }; }
  const data = JSON.stringify(dd).replace(/</g, '\\u003c');
  const pane = (id, inner) => `<section class="ws-pane${id === 'position' ? ' is-on' : ''}" id="pane-${id}" aria-label="${esc(VIEWS.find((v) => v.id === id)?.label ?? id)}" tabindex="-1">${inner}</section>`;
  const how = `<section class="rd-how" aria-labelledby="cm-h"><h2 id="cm-h">How to read this page</h2><p>Each company is read through its latest annual report and its latest quarterly results: sales, volumes, margins, capacity, plant openings and closures, and what it says about the coming year. Scores, postures and readings are Claude's judgement from those reports, editable in the admin. Nothing here is investment advice, and nothing is said about share prices. Public sources only.</p></section>`;
  const body = all.length ? `<div class="ws" id="ws">${bar}
${pane('position', `<div class="dash" id="co-dash"><noscript><p>The dashboard needs JavaScript. The full list is under Companies below.</p></noscript></div>`)}
${pane('quarter', quarter.length ? `${qIntro}${quarter.join('')}` : '<p class="rd-faint">No quarter read-through yet for this view.</p>')}
${pane('moves', '<div class="ws-slot" id="slot-moves"></div>')}
${pane('companies', `<div class="ws-slot" id="slot-companies"></div>${allTable(list, status, profs)}`)}
${pane('readings', `<div class="co-readings${bu ? '' : ' co-readings--all'}">${reading || '<p class="rd-faint">No reading written yet for this view.</p>'}</div>`)}
${pane('numbers', `${ownBlock(bu)}${how}`)}
</div><script type="application/json" id="co-dash-data">${data}</script><script src="/companies-dash.js" defer></script>` : '<p>The list is being researched. It appears here once the first companies are added.</p>';
  return {
    title: bu ? `Customers and competitors: ${unitTitle(bu)}` : 'Customers and competitors',
    description: 'What the customers and competitors of the Fibers business reported, by business unit.',
    head: `<p class="rd-eyebrow"><a href="/radar">${NAME}</a> <span aria-hidden="true">/</span> Customers and competitors${bu ? ` <span aria-hidden="true">/</span> ${esc(unitTitle(bu))}` : ''}</p><h1>Customers and competitors</h1><p class="rd-stamp">${all.length} companies, ${nReports} reports read${latest ? `, latest published ${esc(latest)}` : ''}.</p>`,
    body, canonical: href(bu), compact: true,
  };
}

async function companyPage(db, c) {
  const names = new Map((await db.prepare(`SELECT slug, name FROM radar_trends WHERE status = 'live'`).all().catch(() => ({ results: [] }))).results.map((t) => [t.slug, t.name]));
  const report = (r) => {
    const tr = r.trends.filter((t) => names.has(t.slug));
    return `<article class="co-report"><p class="rd-kicker">${esc(KINDS[r.kind] ?? r.kind)}, ${esc(r.period)}${r.published ? ` <span class="rd-faint">published ${esc(fmtDay(r.published))}</span>` : ''}</p>
${r.title ? `<h3>${r.url ? ext(r.url, esc(r.title)) : esc(r.title)}</h3>` : ''}
${r.figures.length ? `<dl class="co-figs">${r.figures.map((g) => `<div><dt>${esc(g.what)}</dt><dd>${esc(g.value)}${g.note ? `<span class="rd-faint"> ${esc(g.note)}</span>` : ''}</dd></div>`).join('')}</dl>` : ''}
${r.takeaways.length ? `<h4>What it means for us</h4><ul>${r.takeaways.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
${r.outlook ? `<p><strong>Outlook.</strong> ${esc(r.outlook)}</p>` : ''}
${r.quote ? `<blockquote class="co-quote">“${esc(r.quote)}”</blockquote>` : ''}
${tr.length ? `<p class="co-trends">On the radar: ${tr.map((t) => `<a class="rd-chip" href="${trendUrl(esc(t.slug))}">${esc(names.get(t.slug))}${t.stance === 'challenges' ? ' (cuts against)' : ''}</a>`).join(' ')}</p>` : ''}
${r.confidence && r.confidence !== 'high' ? `<p class="rd-faint">Confidence: ${esc(r.confidence)}.${r.note ? ` ${esc(r.note)}` : ''}</p>` : ''}</article>`;
  };
  const fact = (dt, dd) => (dd ? `<div><dt>${dt}</dt><dd>${dd}</dd></div>` : '');
  const facts = `<dl class="rd-facts">${fact('Role', esc(ROLES[c.role] ?? c.role))}${fact('Link to us', c.tier === 'indirect' ? 'Indirect: buys from our customers' : 'Direct')}${fact('Country', esc(c.country ?? ''))}${fact('Listed', c.listed ? esc(c.ticker ?? 'Yes') : 'No')}
${c.size ? `<div style="grid-column:1/-1"><dt>Size</dt><dd>${esc(c.size)}</dd></div>` : ''}<div style="grid-column:1/-1"><dt>Business units</dt><dd style="display:block">${c.units.map((u) => `<a class="rd-chip" href="${href(u)}">${esc(unitTitle(u))}</a>`).join(' ')}</dd></div>
${c.ir_url ? `<div style="grid-column:1/-1"><dt>Reports</dt><dd style="display:block;font-weight:400">${ext(c.ir_url, 'Investor and reports page')}</dd></div>` : ''}</dl>`;
  const res = await resultsFor(db, c.id).catch(() => []);
  const prof = await getProfile(db, c.id).catch(() => null);
  const strip = glanceStrip(res[0] ? glance(res[0]) : null, prof);
  const results = res.length ? resultsBlock(res, names, fmtDay, strip) : strip ? `<section class="rs" aria-label="At a glance">${strip}</section>` : '';
  const body = `${results}<div class="rd-two"><div class="rd-main"><div class="rd-prose"><p>${esc(c.what ?? '')}</p></div>
<section aria-labelledby="rep-h"><h2 id="rep-h">Reports read</h2>${c.reports.length ? c.reports.map(report).join('') : `<p>No report has been read for this company yet${c.listed ? '' : '; it is not listed and publishes little'}.</p>`}</section></div>
<aside class="rd-aside">${facts}${c.note ? `<p class="rd-faint" style="margin-top:1rem">${esc(c.note)}</p>` : ''}<p class="rd-more"><a href="/companies">All customers and competitors</a></p></aside></div>`;
  return {
    title: `${c.name}: ${ROLES[c.role] ?? ''}`, description: String(c.what ?? c.name).slice(0, 280),
    head: `<p class="rd-eyebrow"><a href="/radar">${NAME}</a> <span aria-hidden="true">/</span> <a href="/companies">Customers and competitors</a></p><h1>${esc(c.name)}</h1><p class="rd-stamp">${esc(ROLES[c.role] ?? '')}${c.country ? `, ${esc(c.country)}` : ''}</p>`,
    body, canonical: `/companies/${c.slug}`,
  };
}

/** Handles /companies and /companies/<slug>. */
export async function companiesRoute(req, env, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const db = env.DB;
  if (!db) return notFound(env, url);
  await ensureStrategy(db);
  await ensureResults(db);
  await ensureQuarter(db).catch((e) => console.log('quarter seed', e?.message));
  const p = url.pathname.replace(/\/+$/, '');
  let page = null;
  if (p === '/companies') {
    const bu = url.searchParams.get('bu') ?? '';
    page = await homePage(db, UNITS.some((u) => u.slug === bu) ? bu : '');
  } else if (p === '/companies/compare') {
    page = await comparePage(db, url);
  } else {
    const slug = p.slice('/companies/'.length);
    const c = /^[a-z0-9-]{1,60}$/.test(slug) ? await getCompany(db, 'slug', slug) : null;
    if (c && c.active) page = await companyPage(db, c);
  }
  if (!page) return notFound(env, url);
  const shell = await env.ASSETS.fetch(new Request(`${url.origin}${SITE.public.shellPath}`));
  if (!shell.ok) return new Response('The page is not built yet.', { status: 503, headers: { 'cache-control': 'no-store' } });
  page.noindex = true;
  let html = fill(await shell.text(), page);
  // The workspace pages use a slim title row, not the hero with its radar drawing.
  if (page.compact) html = html.replace('<section class="rd-hero">', '<section class="rd-hero rd-hero--compact">').replace(/<svg class="rd-hero__mark"[\s\S]*?<\/svg>/, '');
  html = withSiteBar(html, url);
  return new Response(req.method === 'HEAD' ? null : html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, max-age=120' } });
}

/** The block on a trend page: what customers and competitors reported that bears on it. */
export function trendReports(rows) {
  if (!rows.length) return '';
  return `<section aria-labelledby="co-h"><h2 id="co-h">What customers and competitors reported</h2><ul class="rd-evidence">${rows.map((r) => `<li${r.stance === 'challenges' ? ' class="rd-evidence--against"' : ''}><p class="rd-faint">${esc(ROLES[r.role] ?? '')}, ${esc(r.kind === 'results' ? 'Quarterly results' : KINDS[r.kind] ?? r.kind)} ${esc(r.period)}${r.stance === 'challenges' ? ', cuts against the trend' : ''}</p><p><a href="/companies/${esc(r.company_slug)}">${esc(r.company)}</a>${figure(r) ? `: ${figure(r)}` : ''}</p>${r.takeaways[0] ? `<p class="rd-evidence__what">${esc(r.takeaways[0])}</p>` : ''}</li>`).join('')}</ul></section>`;
}

const IMPACT = { threat: 'Threat', opportunity: 'Opportunity', watch: 'To watch' };
/** The block on a trend page: the key moves of customers and competitors that bear on it. */
export function trendMoves(rows) {
  if (!rows.length) return '';
  return `<section aria-labelledby="mv-h"><h2 id="mv-h">Customer and competitor moves on this trend</h2><ul class="rd-evidence">${rows.map((m) => `<li><p class="rd-faint">${esc(IMPACT[m.impact] ?? '')} for us${m.date ? `, ${esc(fmtDay(m.date))}` : m.period ? `, ${esc(m.period)}` : ''}</p><p><a href="/companies/${esc(m.company_slug)}">${esc(m.company)}</a>: ${esc(m.title)}${m.url ? ` ${ext(m.url, 'Source')}` : ''}</p>${m.means ? `<p class="rd-evidence__what">${esc(m.means)}</p>` : ''}</li>`).join('')}</ul><p class="rd-more"><a href="/companies">All moves on the strategic dashboard</a></p></section>`;
}
