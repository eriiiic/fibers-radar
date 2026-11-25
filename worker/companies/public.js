// /companies and /companies/<slug>: the economic reading of the Fibers business's customers and competitors, per
// business unit, from the annual and quarterly reports read. Rendered into the same shell as the radar's pages.
import seed from './seed.json' with { type: 'json' };
import { KINDS, ROLES, ensureCompanies, getCompany, listCompanies, outlooks, readings } from './db.js';
import { dashboardData, ensureStrategy } from './strategy.js';
import { comparePage } from './compare.js';
import { UNITS } from '../radar/packs.js';
import { SITE } from '../radar/defaults.js';
import { esc, fill, fmtDay, notFound, paras, trendUrl } from '../admin-kit/radar-public.js';

const NAME = SITE.public.name;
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

const TABS = [['position', 'Position'], ['moves', 'Moves'], ['companies', 'Companies'], ['readings', 'Readings'], ['numbers', 'Our numbers']];
const ROLE_NAME = { customer: 'Customer', competitor: 'Competitor', both: 'Both' };

/** Every company in view as one compact, sortable table (the dashboard script adds sorting and the search filter). */
function allTable(list) {
  const rows = list.slice().sort((a, b) => (b.reports - a.reports) || a.name.localeCompare(b.name));
  const unitNames = (c) => c.units.map((u) => UNITS.find((x) => x.slug === u)?.short ?? u).join(', ');
  return `<section class="ws-all" aria-labelledby="all-h"><div class="ws-all__head"><h2 id="all-h">All companies tracked <span class="rd-faint">${list.length}</span></h2>
<label class="ws-check"><input type="checkbox" id="ws-read" checked> With a report read</label></div>
<div class="co-scroll" tabindex="0" role="region" aria-label="All companies tracked"><table class="co-table ws-table" id="ws-all"><thead><tr>${['Company', 'Role', 'Units', 'Country', 'Latest report', 'Reports'].map((t, i) => `<th scope="col"${i === 5 ? ' class="num"' : ''}><button type="button" class="dash-sort" data-col="${i}">${t}</button></th>`).join('')}</tr></thead><tbody>
${rows.map((c) => `<tr data-name="${esc(c.name.toLowerCase())}" data-reports="${c.reports}"><th scope="row"><a href="/companies/${esc(c.slug)}" data-slug="${esc(c.slug)}">${esc(c.name)}</a></th><td>${esc(ROLE_NAME[c.role] ?? c.role)}</td><td>${esc(unitNames(c))}</td><td>${esc(c.country ?? '')}</td><td>${c.latest ? `${esc(c.latest.period)}${figure(c.latest) ? `: ${figure(c.latest)}` : ''}` : `<span class="rd-faint">${esc(c.size ?? (c.listed ? 'No report read yet' : 'Not listed'))}</span>`}</td><td class="num">${c.reports}</td></tr>`).join('\n')}
</tbody></table></div><p class="rd-faint ws-empty" hidden>No company matches.</p></section>`;
}

/** The 18-month outlook for one unit, from its plain-text form (see outlooks in db.js). */
function outlookBlock(u, text) {
  if (!text) return '';
  const lines = String(text).split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const call = lines.find((l) => !/^- /.test(l) && !/^[A-Z][A-Za-z ,]{2,30}: /.test(l)) ?? '';
  const parts = lines.filter((l) => l !== call && !/^- /.test(l)).map((l) => { const m = /^([A-Z][A-Za-z ,]{2,30}): (.*)$/.exec(l); return m ? `<dt>${esc(m[1])}</dt><dd>${esc(m[2])}</dd>` : `<dd>${esc(l)}</dd>`; }).join('');
  const watch = lines.filter((l) => /^- /.test(l)).map((l) => `<li>${esc(l.slice(2))}</li>`).join('');
  return `<div class="co-outlook"><h3 class="co-reading__h">${esc(unitTitle(u))}: market trend and outlook, next 18 months</h3>${call ? `<p class="co-outlook__call">${esc(call)}</p>` : ''}${parts ? `<dl class="co-outlook__dl">${parts}</dl>` : ''}${watch ? `<p class="co-outlook__wh">Dates and signs to watch</p><ul class="co-outlook__watch">${watch}</ul>` : ''}<p class="rd-faint co-outlook__src">Claude's judgement from the radar's trends and signals and the companies' reports. Not a forecast of our results.</p></div>`;
}

async function homePage(db, bu) {
  const all = await listCompanies(db);
  const read = await readings(db);
  const look = await outlooks(db);
  const list = bu ? all.filter((c) => c.units.includes(bu)) : all;
  const nReports = all.reduce((n, c) => n + c.reports, 0);
  const latest = all.map((c) => c.latest?.published).filter(Boolean).sort().pop();
  const units = `<nav class="ws-seg ws-bu" aria-label="Business unit">${[{ slug: '', short: 'All units' }, ...UNITS].map((u) => `<a href="${href(u.slug)}"${u.slug === bu ? ' class="on" aria-current="page"' : ''}>${esc(u.short)} <span>${u.slug ? all.filter((c) => c.units.includes(u.slug)).length : all.length}</span></a>`).join('')}</nav>`;
  const roles = `<div class="ws-seg ws-role" role="group" aria-label="Show" id="ws-role">${[['', 'All'], ['customer', 'Customers'], ['competitor', 'Competitors']].map(([r, t]) => `<button type="button" data-role="${r}" aria-pressed="${r ? 'false' : 'true'}">${t}</button>`).join('')}</div>`;
  const find = `<div class="ws-find"><label for="ws-find" class="sr">Find a company</label><input id="ws-find" type="search" list="ws-names" placeholder="Find a company" autocomplete="off" spellcheck="false"><kbd aria-hidden="true">/</kbd><datalist id="ws-names">${all.map((c) => `<option value="${esc(c.name)}" data-slug="${esc(c.slug)}"></option>`).join('')}</datalist></div>`;
  const tabs = `<div class="ws-tabs" role="tablist" aria-label="Views">${TABS.map(([id, t], i) => `<button type="button" role="tab" id="tab-${id}" aria-controls="pane-${id}" aria-selected="${i ? 'false' : 'true'}"${i ? ' tabindex="-1"' : ''}>${t}</button>`).join('')}</div>`;
  const bar = `<div class="ws-bar" id="ws-bar"><div class="ws-bar__row">${units}${roles}${find}<a class="ws-reset" href="/companies">Reset</a></div>${tabs}</div>`;
  const reading = (bu ? [bu] : UNITS.map((u) => u.slug)).filter((u) => read[u] || look[u]).map((u) => `<section class="rd-view co-reading" aria-label="${esc(unitTitle(u))}">${outlookBlock(u, look[u])}${read[u] ? `<h3 class="co-reading__h">${esc(unitTitle(u))}: what the reports say</h3><div class="rd-prose">${paras(read[u])}</div>` : ''}${bu ? '' : `<p class="rd-more"><a href="${href(u)}">Open the ${esc(unitTitle(u))} view</a></p>`}</section>`).join('');
  const data = JSON.stringify(await dashboardData(db, all, bu)).replace(/</g, '\\u003c');
  const pane = (id, inner) => `<section class="ws-pane${id === 'position' ? ' is-on' : ''}" id="pane-${id}" role="tabpanel" aria-labelledby="tab-${id}" tabindex="-1">${inner}</section>`;
  const how = `<section class="rd-how" aria-labelledby="cm-h"><h2 id="cm-h">How to read this page</h2><p>Each company is read through its latest annual report and its latest quarterly results: sales, volumes, margins, capacity, plant openings and closures, and what it says about the coming year. Scores, postures and readings are Claude's judgement from those reports, editable in the admin. Nothing here is investment advice, and nothing is said about share prices. Public sources only.</p></section>`;
  const body = all.length ? `<div class="ws" id="ws">${bar}
${pane('position', `<div class="dash" id="co-dash"><noscript><p>The dashboard needs JavaScript. The full list is under Companies below.</p></noscript></div>`)}
${pane('moves', '<div class="ws-slot" id="slot-moves"></div>')}
${pane('companies', `<div class="ws-slot" id="slot-companies"></div>${allTable(list)}`)}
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
  const body = `<div class="rd-two"><div class="rd-main"><div class="rd-prose"><p>${esc(c.what ?? '')}</p></div>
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
  return new Response(req.method === 'HEAD' ? null : html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, max-age=120' } });
}

/** The block on a trend page: what customers and competitors reported that bears on it. */
export function trendReports(rows) {
  if (!rows.length) return '';
  return `<section aria-labelledby="co-h"><h2 id="co-h">What customers and competitors reported</h2><ul class="rd-evidence">${rows.map((r) => `<li${r.stance === 'challenges' ? ' class="rd-evidence--against"' : ''}><p class="rd-faint">${esc(ROLES[r.role] ?? '')}, ${esc(KINDS[r.kind] ?? r.kind)} ${esc(r.period)}${r.stance === 'challenges' ? ', cuts against the trend' : ''}</p><p><a href="/companies/${esc(r.company_slug)}">${esc(r.company)}</a>${figure(r) ? `: ${figure(r)}` : ''}</p>${r.takeaways[0] ? `<p class="rd-evidence__what">${esc(r.takeaways[0])}</p>` : ''}</li>`).join('')}</ul></section>`;
}

const IMPACT = { threat: 'Threat', opportunity: 'Opportunity', watch: 'To watch' };
/** The block on a trend page: the key moves of customers and competitors that bear on it. */
export function trendMoves(rows) {
  if (!rows.length) return '';
  return `<section aria-labelledby="mv-h"><h2 id="mv-h">Customer and competitor moves on this trend</h2><ul class="rd-evidence">${rows.map((m) => `<li><p class="rd-faint">${esc(IMPACT[m.impact] ?? '')} for us${m.date ? `, ${esc(fmtDay(m.date))}` : m.period ? `, ${esc(m.period)}` : ''}</p><p><a href="/companies/${esc(m.company_slug)}">${esc(m.company)}</a>: ${esc(m.title)}${m.url ? ` ${ext(m.url, 'Source')}` : ''}</p>${m.means ? `<p class="rd-evidence__what">${esc(m.means)}</p>` : ''}</li>`).join('')}</ul><p class="rd-more"><a href="/companies">All moves on the strategic dashboard</a></p></section>`;
}
