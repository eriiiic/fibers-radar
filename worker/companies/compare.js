// /companies/compare?c=<slug>,<slug>: Indorama Ventures Fibers side by side with up to four companies. One column per
// company, one row per question: who they are, the numbers, the six scores behind the Competitive position table,
// footprint, the SWOT, the latest moves and reports, and the radar trends their moves bear on. `bu=<unit>` narrows our
// own column to one business unit (chosen in the column's head), so a competitor of one unit is read like for like.
import { ROLES, getCompany, listCompanies } from './db.js';
import { AXES, MOVE_KINDS, POSTURES, RATES, SIGNALS, getOwn, getProfile, movesFor, trendLinks } from './strategy.js';
import { UNITS } from '../radar/packs.js';
import { esc, fmtDay, trendUrl } from '../admin-kit/radar-public.js';

export const MAX_COMPARE = 4;
const UNIT_CODE = { automotive: 'MOB', lifestyle: 'LS', nonwovens: 'HYG' };
const FOOTPRINT = new Set(['capacity', 'closure', 'relocation', 'exit']);
const KIND_NAMES = { annual: 'Annual report', quarterly: 'Quarterly results' };
const ext = (url, label) => `<a href="${esc(url)}" rel="nofollow noopener noreferrer" target="_blank">${label}</a>`;
const pct = (v) => (v == null || v === '' ? '' : `${v > 0 ? '+' : ''}${Number(v).toFixed(1).replace(/\.0$/, '')}%`);
const usd = (v) => (v == null || v === '' ? '' : `USD ${v >= 10 ? Math.round(v) : Number(v).toFixed(v < 1 ? 2 : 1)}bn`);
const tags = (units) => units.map((u) => `<span class="rx-unit" title="${esc(UNITS.find((x) => x.slug === u)?.title ?? u)}">${UNIT_CODE[u] ?? esc(u)}</span>`).join('');
const list = (a) => (a?.length ? `<ul class="cmp-list">${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<span class="rd-faint">None recorded</span>');

/** The slugs asked for, in order, without repeats; `c` may be repeated or comma separated. */
export function wanted(url) {
  const out = [];
  for (const v of url.searchParams.getAll('c')) for (const s of v.split(',')) { const x = s.trim().toLowerCase(); if (/^[a-z0-9-]{1,60}$/.test(x) && !out.includes(x)) out.push(x); }
  return out.slice(0, MAX_COMPARE);
}

export async function comparePage(db, url) {
  const slugs = wanted(url);
  const bu = UNITS.some((u) => u.slug === url.searchParams.get('bu')) ? url.searchParams.get('bu') : '';
  const unit = UNITS.find((u) => u.slug === bu) ?? null;
  const own = (await getOwn(db)) ?? {};
  const { names: trendNames, of } = await trendLinks(db);
  const cos = [];
  for (const s of slugs) {
    const c = await getCompany(db, 'slug', s);
    if (!c || !c.active) continue;
    cos.push({ ...c, p: (await getProfile(db, c.id)) ?? {}, moves: (await movesFor(db, c.id)).filter((m) => m.status === 'live') });
  }
  // One unit chosen: our numbers are that unit's, as published; the scores and the SWOT stay those of the whole business.
  const ub = unit ? own.bu?.[bu] ?? {} : null;
  const us = { us: true, slug: 'us', name: unit ? `Indorama Ventures ${unit.title}` : 'Indorama Ventures Fibers', role: 'us', country: 'Thailand (group head office)', units: unit ? [bu] : UNITS.map((u) => u.slug), p: unit ? { ...own, usd: ub.usd, usd_label: ub.usd_label, growth: ub.growth, growth_label: ub.growth_label, margin: ub.margin, margin_label: ub.margin_label } : own, moves: [], reports: [], what: unit ? unit.about : 'Fibers segment of Indorama Ventures: Mobility, Lifestyle and Hygiene.' };
  const cols = [us, ...cos];
  const ref = own.scores ?? {};
  // With a unit chosen, the list offers that unit's competitors.
  const all = (await listCompanies(db)).filter((c) => c.role !== 'customer' && !slugs.includes(c.slug) && (!bu || (c.units ?? []).includes(bu)));
  const keep = (drop) => cos.filter((c) => c.slug !== drop).map((c) => c.slug).join(',');
  const href = (c, b) => { const q = [c ? `c=${esc(c)}` : '', b ? `bu=${b}` : ''].filter(Boolean).join('&amp;'); return `/companies/compare${q ? `?${q}` : ''}`; };
  const here = cos.map((c) => c.slug).join(',');
  const pickUnit = `<span class="cmp-pick" role="group" aria-label="Show Indorama Ventures as">${[{ slug: '', title: 'All Fibers' }, ...UNITS].map((u) => `<a href="${href(here, u.slug)}"${u.slug === bu ? ' class="on" aria-current="true"' : ''}>${esc(u.title)}</a>`).join('')}</span>`;
  const addForm = cos.length < MAX_COMPARE ? `<form class="cmp-add" method="get" action="/companies/compare">${cos.length ? `<input type="hidden" name="c" value="${esc(here)}">` : ''}${bu ? `<input type="hidden" name="bu" value="${bu}">` : ''}<label for="cmp-add">Add a company</label><select id="cmp-add" name="c" required><option value="">Choose a ${unit ? `${esc(unit.title)} ` : ''}competitor</option>${all.map((c) => `<option value="${esc(c.slug)}">${esc(c.name)}</option>`).join('')}</select><button type="submit">Add</button></form>` : `<p class="rd-faint">Up to ${MAX_COMPARE} companies side by side.</p>`;

  const head = (c) => `<th scope="col" class="cmp-col${c.us ? ' cmp-col--us' : ''}"><span class="cmp-name">${c.us ? esc(c.name) : `<a href="/companies/${esc(c.slug)}">${esc(c.name)}</a>`}</span><span class="cmp-role">${c.us ? 'Us' : esc(ROLES[c.role] ?? c.role)}</span>${c.us ? pickUnit : `<a class="cmp-x" href="${href(keep(c.slug), bu)}" aria-label="Remove ${esc(c.name)}">Remove</a>`}</th>`;
  const section = (title) => `<tr class="cmp-sec"><th scope="rowgroup" colspan="${cols.length + 1}">${esc(title)}</th></tr>`;
  const row = (label, cell, note) => `<tr><th scope="row">${esc(label)}${note ? `<span class="cmp-note">${esc(note)}</span>` : ''}</th>${cols.map((c) => `<td${c.us ? ' class="cmp-us"' : ''}>${cell(c) || (c.us ? '' : '<span class="rd-faint">n/a</span>')}</td>`).join('')}</tr>`;
  const fig = (v, label) => (v === '' ? '' : `<strong class="cmp-fig">${v}</strong>${label ? `<span class="cmp-sub">${esc(label)}</span>` : ''}`);
  const score = (c, k) => {
    const v = c.p.scores?.[k];
    if (!v) return '';
    const r = ref[k], d = c.us || r == null ? '' : v > r ? `<span class="cmp-d cmp-d--up">Stronger than us (${r})</span>` : v < r ? `<span class="cmp-d cmp-d--down">Weaker than us (${r})</span>` : `<span class="cmp-d">Level with us</span>`;
    const why = c.p.why?.[k];
    return `<span class="cmp-score"><span class="cmp-meter"><span class="dash-q${v}" style="width:${v * 20}%"></span></span><strong>${v}</strong>/5</span>${d}${why ? `<span class="cmp-why">${esc(why)}</span>` : ''}`;
  };
  const avg = (c) => { const v = AXES.map((a) => c.p.scores?.[a[0]]).filter(Boolean); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : ''; };
  const moveLine = (m) => `<li><span class="cmp-sub">${esc(m.date ? fmtDay(m.date) : m.period ?? '')}${m.kind ? `, ${esc(MOVE_KINDS[m.kind] ?? m.kind)}` : ''}${m.impact ? `, <span class="cmp-imp cmp-imp--${esc(m.impact)}">${esc(SIGNALS[m.impact] ?? m.impact)}</span>` : ''}</span>${m.url ? ext(m.url, esc(m.title)) : esc(m.title)}</li>`;
  const moves = (c, filter, n) => { const l = c.moves.filter(filter).slice(0, n); return l.length ? `<ul class="cmp-list cmp-moves">${l.map(moveLine).join('')}</ul>` : ''; };
  const reports = (c) => (c.reports?.length ? `<ul class="cmp-list cmp-moves">${c.reports.slice(0, 2).map((r) => `<li><span class="cmp-sub">${esc(KIND_NAMES[r.kind] ?? r.kind)}, ${esc(r.period)}${r.published ? `, published ${esc(fmtDay(r.published))}` : ''}</span>${r.url ? ext(r.url, esc(r.title || 'Report')) : esc(r.title || '')}${r.figures?.length ? `<dl class="cmp-figs">${r.figures.slice(0, 4).map((g) => `<div><dt>${esc(g.what)}</dt><dd>${esc(g.value)}</dd></div>`).join('')}</dl>` : ''}${r.outlook ? `<p class="cmp-sub">Outlook: ${esc(r.outlook)}</p>` : ''}</li>`).join('')}</ul>` : '');
  const trends = (c) => { const s = [...new Set(c.moves.flatMap((m) => of(m)))]; return s.length ? s.map((t) => `<a class="rd-chip" href="${trendUrl(esc(t))}">${esc(trendNames.get(t)?.name ?? t)}</a>`).join(' ') : ''; };
  const ownUnits = (c) => (c.us && own.bu && !unit ? `<dl class="cmp-figs">${UNITS.map((u) => { const b = own.bu[u.slug]; return b ? `<div><dt>${esc(u.title)}</dt><dd>${usd(b.usd)}, ${pct(b.growth)} revenue, ${pct(b.margin).replace('+', '')} margin</dd></div>` : ''; }).join('')}</dl>` : '');

  const table = `<div class="cmp-scroll" tabindex="0" role="region" aria-label="Side-by-side comparison"><table class="cmp">
<thead><tr><th scope="col" class="cmp-corner">Compared on</th>${cols.map(head).join('')}</tr></thead><tbody>
${section('Who they are')}
${row('What they do', (c) => esc(c.what ?? ''))}
${row('Business units', (c) => tags(c.units))}
${row('Home country', (c) => esc(c.country ?? ''))}
${row('Listed', (c) => (c.us ? 'Yes, as part of Indorama Ventures' : c.listed ? esc(c.ticker ?? 'Yes') : 'No'))}
${row('Our reading', (c) => (c.us ? '' : esc(c.p.headline ?? '')))}
${row('Posture', (c) => esc(POSTURES[c.p.posture] ?? ''))}
${row('Signal for us', (c) => (c.p.signal ? `<span class="cmp-imp cmp-imp--${esc(c.p.signal)}">${esc(SIGNALS[c.p.signal])}</span>` : ''))}
${section('Numbers')}
${row('Revenue', (c) => fig(usd(c.p.usd), c.p.usd_label), 'In USD, latest year or annualised')}
${row('Growth', (c) => fig(pct(c.p.growth), c.p.growth_label))}
${row('Margin', (c) => fig(c.p.margin == null ? '' : pct(c.p.margin).replace('+', ''), c.p.margin_label), 'Operating, EBIT or EBITDA as reported')}
${unit ? '' : row('By unit', ownUnits)}
${section(`Competitive position, 1 (weak) to 5 (strong)${unit ? '; our scores are for the whole Fibers business' : ''}`)}
${AXES.map((a) => row(a[1], (c) => score(c, a[0]), a[2])).join('\n')}
${row('Average', (c) => (avg(c) ? `<strong class="cmp-fig">${avg(c)}</strong>` : ''))}
${section('Footprint and geography')}
${row('Asia footprint', (c) => score(c, 'asia'), 'Plants and sales in China, India and South-East Asia')}
${row('Plants and capacity', (c) => moves(c, (m) => FOOTPRINT.has(m.kind), 4), 'Capacity added, closures, relocations and exits we tracked')}
${section('SWOT')}
${row('Strengths', (c) => list(c.p.strengths))}
${row('Weaknesses', (c) => list(c.p.weaknesses))}
${row('Opportunities for us', (c) => (c.us ? '' : list(c.p.opportunities)))}
${row('Threats to us', (c) => (c.us ? '' : list(c.p.threats)))}
${section('Latest signals')}
${row('Latest moves', (c) => moves(c, () => true, 5))}
${row('Latest reports read', reports)}
${row('Radar trends their moves bear on', trends)}
${row('Sources', (c) => (c.us ? (own.source ? ext(own.source, 'Indorama Ventures annual report') : '') : c.ir_url ? ext(c.ir_url, 'Investor and reports page') : ''))}
</tbody></table></div>`;

  const body = `<div class="cmp-wrap"><div class="cmp-bar"><p class="cmp-lead">${cos.length ? `${esc(us.name)} against ${cos.length} ${cos.length === 1 ? 'company' : 'companies'}. Scores are the radar's reading of each company's latest reports; figures come from the reports named under each number.` : `Choose up to four competitors to set beside ${esc(us.name)}.`}</p>${addForm}<a class="cmp-back" href="/companies">Back to the landscape</a></div>
${table}
<p class="rd-faint cmp-foot">Public sources only. Not investment advice, and nothing here is said about share prices. ${esc(RATES ?? '')}</p></div>`;
  return {
    title: cos.length ? `Indorama Ventures against ${cos.map((c) => c.name).join(', ')}` : 'Compare with Indorama Ventures',
    description: 'Indorama Ventures Fibers side by side with selected competitors: numbers, scores, footprint, SWOT and latest signals.',
    head: `<p class="rd-eyebrow"><a href="/companies">Landscape</a> <span aria-hidden="true">/</span> Compare</p><h1>Side by side</h1><p class="rd-stamp">${cos.length ? esc(cos.map((c) => c.name).join(', ')) : 'No company chosen yet'}</p>`,
    body, canonical: '/companies/compare', compact: true,
  };
}
