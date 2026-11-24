// /companies and /companies/<slug>: the economic reading of the Fibers business's customers and competitors, per
// business unit, from the annual and quarterly reports read. Rendered into the same shell as the radar's pages.
import seed from './seed.json' with { type: 'json' };
import { KINDS, ROLES, ensureCompanies, getCompany, listCompanies, readings } from './db.js';
import { dashboardData, ensureStrategy } from './strategy.js';
import { UNITS } from '../radar/packs.js';
import { SITE } from '../radar/defaults.js';
import { esc, fill, fmtDay, notFound, paras, trendUrl } from '../admin-kit/radar-public.js';

const NAME = SITE.public.name;
const unitTitle = (s) => UNITS.find((u) => u.slug === s)?.title ?? s;
const href = (bu) => (bu ? `/companies?bu=${bu}` : '/companies');
const ext = (url, label) => `<a href="${esc(url)}" rel="nofollow noopener noreferrer" target="_blank">${label}</a>`;
const figure = (r) => (r?.figures?.[0] ? `${esc(r.figures[0].what)} ${esc(r.figures[0].value)}` : '');

function companyCard(c) {
  const r = c.latest;
  return `<li class="rd-card co-card"><div class="rd-card__top"><a class="co-name" href="/companies/${esc(c.slug)}">${esc(c.name)}</a><span class="rd-faint">${esc([c.country, c.tier === 'indirect' ? 'indirect' : ''].filter(Boolean).join(', '))}</span></div>
<p class="rd-card__shift">${esc(c.what ?? '')}</p>
<div class="rd-card__foot"><span>${r ? `${esc(r.period)}: ${figure(r)}` : esc(c.size ?? (c.listed ? 'No report read yet' : 'Not listed'))}</span>${c.reports ? `<span>${c.reports} ${c.reports === 1 ? 'report' : 'reports'}</span>` : ''}</div></li>`;
}

/** The Fibers business's own published numbers (from the IVL annual report and fact sheet), as context. */
function ownBlock(bu) {
  const o = seed.own;
  if (!o?.rows?.length) return '';
  const key = { automotive: 'Mobility', lifestyle: 'Lifestyle', nonwovens: 'Hygiene' }[bu];
  const rows = o.rows.filter((r) => !key || r.name === key || r.name === 'Fibers');
  return `<section class="co-own" aria-labelledby="own-h"><h2 id="own-h">Our own numbers, for scale</h2><div class="co-scroll"><table class="co-table"><thead><tr><th>${esc(o.period)}</th>${o.cols.map((c) => `<th class="num">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr><th>${esc(r.name)}</th>${r.values.map((v) => `<td class="num">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<p class="rd-faint">${esc(o.note)} ${o.url ? ext(o.url, 'Source') : ''}</p></section>`;
}

async function homePage(db, bu) {
  const all = await listCompanies(db);
  const read = await readings(db);
  const list = bu ? all.filter((c) => c.units.includes(bu)) : all;
  const side = (role) => list.filter((c) => c.role === role || c.role === 'both').sort((a, b) => (b.reports - a.reports) || (a.tier === b.tier ? 0 : a.tier === 'direct' ? -1 : 1) || a.name.localeCompare(b.name));
  const chips = `<nav class="rd-bu" aria-label="Business unit">${[{ slug: '', short: 'All' }, ...UNITS].map((u) => `<a href="${href(u.slug)}"${u.slug === bu ? ' class="on" aria-current="true"' : ''}>${esc(u.short)} <span>${u.slug ? all.filter((c) => c.units.includes(u.slug)).length : all.length}</span></a>`).join('')}</nav>`;
  const reading = (bu ? [bu] : UNITS.map((u) => u.slug)).filter((u) => read[u]).map((u) => `<section class="rd-view co-reading" aria-label="${esc(unitTitle(u))}"><p class="rd-kicker">${esc(unitTitle(u))}: what the reports say</p><div class="rd-prose">${paras(read[u])}</div>${bu ? '' : `<p class="rd-more"><a href="${href(u)}">Customers and competitors in ${esc(unitTitle(u))}</a></p>`}</section>`).join('');
  const col = (id, title, intro, items) => `<section aria-labelledby="${id}"><h2 id="${id}">${title} <span class="rd-faint">${items.length}</span></h2><p class="rd-faint">${intro}</p>${items.length ? `<ul class="rd-cards co-cards">${items.map(companyCard).join('')}</ul>` : '<p>None listed yet.</p>'}</section>`;
  const data = JSON.stringify(await dashboardData(db, all, bu)).replace(/</g, '\\u003c');
  const dash = `<section class="dash" id="co-dash" aria-labelledby="dash-h"><h2 id="dash-h">Strategic dashboard</h2><noscript><p>The dashboard needs JavaScript. The companies and their reports are listed below.</p></noscript></section><script type="application/json" id="co-dash-data">${data}</script><script src="/companies-dash.js" defer></script>`;
  const body = `${chips}${all.length ? '' : '<p>The list is being researched. It appears here once the first companies are added.</p>'}${all.length ? dash : ''}
<h2 class="co-sec">Readings and the full list</h2>
${bu ? `<div class="co-top"><div class="co-readings">${reading}</div>${ownBlock(bu)}</div>` : `<div class="co-readings co-readings--all">${reading}</div>${ownBlock(bu)}`}
<div class="co-cols">${col('cust-h', 'Customers', 'Who buys the fibres, yarns and fabrics, and the brands behind them. Companies with reports read come first.', side('customer'))}${col('comp-h', 'Competitors', 'Who sells the same products.', side('competitor'))}</div>
<section class="rd-how" aria-labelledby="cm-h"><h2 id="cm-h">How to read this page</h2><p>Each company is read through its latest annual report and its latest quarterly results: sales, volumes, margins, capacity, plant openings and closures, and what it says about the coming year. Nothing here is investment advice, and nothing is said about share prices. Public sources only. The list is kept in the admin, where companies and reports can be added or corrected.</p></section>`;
  return {
    title: bu ? `Customers and competitors: ${unitTitle(bu)}` : 'Customers and competitors',
    description: 'What the customers and competitors of the Fibers business reported, by business unit.',
    head: `<p class="rd-eyebrow"><a href="/radar">${NAME}</a> <span aria-hidden="true">/</span> Economic analysis</p><h1>Customers and competitors</h1><p class="rd-lead">What the companies that buy from the Fibers business, and those that compete with it, said in their latest annual and quarterly reports, and what it means for demand, pricing and capacity.</p><p class="rd-stamp">${all.length} companies, ${all.reduce((n, c) => n + c.reports, 0)} reports read.</p>`,
    body, canonical: href(bu),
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
  } else {
    const slug = p.slice('/companies/'.length);
    const c = /^[a-z0-9-]{1,60}$/.test(slug) ? await getCompany(db, 'slug', slug) : null;
    if (c && c.active) page = await companyPage(db, c);
  }
  if (!page) return notFound(env, url);
  const shell = await env.ASSETS.fetch(new Request(`${url.origin}${SITE.public.shellPath}`));
  if (!shell.ok) return new Response('The page is not built yet.', { status: 503, headers: { 'cache-control': 'no-store' } });
  page.noindex = true;
  return new Response(req.method === 'HEAD' ? null : fill(await shell.text(), page), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, max-age=120' } });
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
