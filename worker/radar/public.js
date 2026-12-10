/**
 * Fibers Radar: the pages, rendered by the Worker into the shell public/radar-shell/index.html (placeholders for the
 * title, description, hero and body). The routes, the data and the charts come from the shared admin kit
 * (admin-kit/radar-public.js); this file writes the pages in this site's words.
 *
 *   /radar                     the edition's view, the radar (rings and areas) and past editions
 *   /radar/<trend>             one trend: the shift, why it matters, the common view and ours, questions, signposts, evidence
 *   /radar/edition/<2026-w48>  one edition: the view, the patterns, what moved, and the big story when there is one
 *   /radar/feed.xml            RSS of the editions
 *
 * An internal tool: never indexed (noindex on every page, X-Robots-Tag on every answer, robots.txt closed).
 */
import { GROUPS, LENS, RINGS, SITE as PROFILE } from './defaults.js';
import { UNITS, packHref } from './packs.js';
import { withSiteBar } from '../nav.js';
import { parse } from '../admin-kit/radar-db.js';
import { reportsForTrend } from '../companies/db.js';
import { ensureResults, resultsForTrend } from '../companies/results.js';
import { trendMoves, trendReports } from '../companies/public.js';
import { ensureStrategy, movesForTrend } from '../companies/strategy.js';
import { LEVEL_LABEL } from '../admin-kit/radar-confidence.js';
import {
  areaBars, arr, bigStoryCard, coverageChart, createRadarRoute, esc, firstSentence, fmtDay, legend, list, momentumNote, momentumTag, move, numbered,
  paras, radarSvg, ringLabel, ringLists, trendDetail, trendUrl, weekUrl, weightBars, weightChart,
} from '../admin-kit/radar-public.js';

const NAME = PROFILE.public.name;
/** The business units a trend is tagged for (the engine's "packs"). */
const unitsOf = (t) => arr(t.packs).map(String);
/** Short unit codes on each trend card in the ring columns, so a reader sees at once which units a trend touches. */
const UNIT_CODE = { automotive: 'MOB', lifestyle: 'LS', nonwovens: 'HYG' };
function unitTags(html, trends) {
  const bySlug = new Map(trends.map((t) => [String(t.slug), t]));
  return html.replace(/<li class="rd-card"[\s\S]*?<\/li>/g, (li) => {
    const slug = /href="\/radar\/([^"/?#]+)/.exec(li)?.[1];
    const units = UNITS.filter((u) => unitsOf(bySlug.get(slug) ?? {}).includes(u.slug));
    if (!units.length) return li;
    const tags = `<p class="rx-units" aria-label="Business units">${units.map((u) => `<span class="rx-unit rx-unit--${u.slug}" title="${esc(u.title)}">${UNIT_CODE[u.slug] ?? esc(u.short)}</span>`).join('')}</p>`;
    return li.replace('<div class="rd-card__foot">', `${tags}<div class="rd-card__foot">`);
  });
}
const long = (s) => (String(s ?? '').length > 34 ? ' class="rd-h1--long"' : '');

function radarHome(latest, trends, past, big) {
  const { sorted, numbers } = numbered(trends);
  const view = !latest
    ? `<section class="rd-view" aria-labelledby="view-h"><p class="rd-kicker">In preparation</p><h2 id="view-h">The first edition is being written</h2><div class="rd-prose"><p>The sources are being read and the first signals weighed. The radar, its trends and the first edition appear here once it is published.</p></div></section>`
    : (() => {
      const ps = String(latest.view ?? '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
      return `<section class="rd-view rx-brief" aria-labelledby="view-h"><p class="rd-kicker">Latest edition, ${esc(fmtDay(latest.published_at))}</p><h2 id="view-h">${esc(latest.title)}</h2><div class="rd-prose">${paras(ps[0] ?? '')}</div>
${ps.length > 1 ? `<details class="rx-more"><summary>Read the rest of this month's view</summary><div class="rd-prose">${paras(ps.slice(1).join('\n\n'))}</div></details>` : ''}
<p class="rd-more"><a href="${weekUrl(esc(latest.week))}">Open the full edition: patterns and what moved</a></p></section>`;
    })();
  // The radar through each business unit: the same trends, narrowed to those tagged for it. All variants are in the
  // page; the buttons (and ?bu=automotive in the address) choose which one shows.
  const views = [{ slug: '', title: 'All business units', list: trends }, ...UNITS.map((u) => ({ slug: u.slug, title: u.title, about: u.about, list: trends.filter((t) => unitsOf(t).includes(u.slug)) }))];
  const bars = weightBars(trends, numbers);
  const side = `<aside class="rd-side">${big && latest ? bigStoryCard(latest.week, big.focus) : ''}${bars ? `<section class="rd-weight" aria-labelledby="weight-h"><h2 id="weight-h">Where the weight is</h2><p class="rd-weight__intro">Evidence behind each trend over recent weeks, strongest first, and which way it is heading.</p>${bars}</section>` : ''}</aside>`;
  const charts = views.map((v, i) => {
    const n = numbered(v.list);
    return `<div class="rd-buview" data-bu="${v.slug}"${i ? ' hidden' : ''}>${v.list.length ? `${radarSvg(n.sorted, n.numbers)}${legend('rd-legend')}` : `<p class="rd-faint">No trend is tagged for this unit yet.</p>`}</div>`;
  }).join('\n');
  const boards = views.map((v, i) => {
    const n = numbered(v.list);
    return `<div class="rd-buview" data-bu="${v.slug}"${i ? ' hidden' : ''}>${v.slug ? `<p class="rd-bu__about"><strong>${esc(v.title)}.</strong> ${esc(v.about)} ${v.list.length ? `${v.list.length} of ${trends.length} trends are tagged for it.` : 'No trend is tagged for it yet.'}</p>` : ''}${v.list.length ? `<div class="rx-rings">${unitTags(ringLists(n.sorted, n.numbers), trends)}</div>` : ''}</div>`;
  }).join('\n');
  const script = `<script>(function(){var q=new URLSearchParams(location.search).get("bu")||"";function show(b){var ok=false;document.querySelectorAll(".rd-buview").forEach(function(v){var on=v.dataset.bu===b;v.hidden=!on;ok=ok||on});if(!ok)return show("");document.querySelectorAll(".sb-units a").forEach(function(a){var on=a.dataset.bu===b;a.classList.toggle("on",on);if(on)a.setAttribute("aria-current","true");else a.removeAttribute("aria-current")});document.querySelectorAll(".sb-views a").forEach(function(a){var u=new URL(a.href,location.href);if(b)u.searchParams.set("bu",b);else u.searchParams.delete("bu");a.href=u.pathname+u.search})}document.querySelectorAll(".sb-units a").forEach(function(a){a.addEventListener("click",function(e){e.preventDefault();show(a.dataset.bu);history.replaceState(null,"",a.getAttribute("href"))})});if(q)show(q)})()</script>`;
  const archive = past.length ? `<section class="rd-archive" aria-labelledby="past-h"><h2 id="past-h">Past editions</h2><ul>${past.map((e) => `<li><a href="${weekUrl(esc(e.week))}">${esc(e.title)}</a> <span class="rd-faint">${esc(fmtDay(e.published_at))}</span></li>`).join('')}</ul></section>`
    : `<section class="rd-archive" aria-labelledby="past-h"><h2 id="past-h">Past editions</h2><p>Earlier editions are listed here once there is more than one.</p></section>`;
  const intro = `Each point is a lasting shift we track. The closer to the centre, the sooner it needs a decision; the larger the dot, the more evidence behind it.${momentumNote(trends)}`;
  const body = `${trends.length ? `<div class="rx">
<div class="rx-bar">${latest ? `<a class="rx-bar__ed" href="${weekUrl(esc(latest.week))}">Latest edition</a>` : ''}</div>
<div class="rx-top">
<section class="rx-chart" aria-labelledby="map-h"><h2 id="map-h" class="rx-h">The radar</h2><p class="rx-intro">${intro}</p>${charts}</section>
${view}
${side}
</div>
<section class="rx-board" aria-label="The trends by ring">${boards}</section>
${script}</div>
` : `<div class="rd-top">${view}${side}</div>`}<div class="rd-foot">${archive}<section class="rd-how" aria-labelledby="how-h"><h2 id="how-h">How it is built</h2><p>Every day the radar reads trade press for fibres, nonwovens, textiles, chemicals and recycling, price reporters, regulators, trade authorities, industry associations and company newsrooms. It sets aside market-size reports, product launches and single-day price moves, keeps only what points to lasting change, tests it against the common view, and updates the trends. A trend’s weight grows with evidence and fades without it, so the radar changes by degrees. Every source is linked and none is reproduced. Public sources only.</p></section>
<section aria-labelledby="read-h"><h2 id="read-h">How to read the rings</h2><p>${['act', 'prepare', 'watch'].map((k) => `<strong>${esc(ringLabel(k))}.</strong> ${esc(RINGS[k].text)}`).join(' ')}</p></section></div>`;
  return {
    title: `${NAME}: the shifts that matter to polyester fibres`,
    description: 'An internal radar of the lasting shifts in polyester fibres, nonwovens, industrial yarns and their raw materials.',
    head: `<p class="rd-eyebrow">${NAME}</p><h1>What is shifting in polyester fibres</h1><p class="rd-lead">Raw materials, end markets, competitors, trade rules and circularity, read every day and reduced to the few shifts that deserve a decision in hygiene, mobility and lifestyle fibres.</p>${latest ? `<p class="rd-stamp">Updated ${esc(fmtDay(latest.published_at))}. ${trends.length} ${trends.length === 1 ? 'trend' : 'trends'} on the radar.</p>` : ''}`,
    body,
    canonical: '/radar', compact: true,
  };
}

async function trendPage(db, t) {
  const { ev, w, conf } = await trendDetail(db, t);
  const evidence = ev.length ? `<section aria-labelledby="ev-h"><h2 id="ev-h">The evidence we weighed</h2><ul class="rd-evidence">${ev.map((e) => {
    const a = parse(e.analysis_json, {});
    return `<li${e.stance === 'challenges' ? ' class="rd-evidence--against"' : ''}><p class="rd-faint">${esc(fmtDay(e.published_at || e.collected_at))}, ${esc(e.source ?? '')}${e.stance === 'challenges' ? ', cuts against the trend' : ''}</p><p><a href="${esc(e.url)}" rel="nofollow noopener noreferrer" target="_blank">${esc(e.signal || e.title)}</a></p>${a.what_changed ? `<p class="rd-evidence__what">${esc(a.what_changed)}</p>` : ''}</li>`;
  }).join('')}</ul></section>` : '';
  const reported = (await ensureStrategy(db).then(() => movesForTrend(db, t.slug)).then(trendMoves).catch(() => '')) + (await ensureResults(db).then(async () => { const res = await resultsForTrend(db, t.slug); const seen = new Set(res.map((r) => `${r.company_slug}|${r.period}`)); const reps = (await reportsForTrend(db, t.slug)).filter((r) => !seen.has(`${r.company_slug}|${String(r.period).slice(0, 7)}`)); const lead = res.slice(0, 8); return [...lead, ...reps, ...res.slice(8)].slice(0, 14); }).then(trendReports).catch(() => ''));
  const sec = (id, h, inner) => (inner ? `<section aria-labelledby="${id}"><h2 id="${id}">${h}</h2>${inner}</section>` : '');
  const facts = `<dl class="rd-facts"><div><dt>Ring</dt><dd><span class="rd-key rd-key--${esc(t.ring)}"></span>${esc(ringLabel(t.ring))}</dd></div><div><dt>Area</dt><dd>${esc(GROUPS[t.grp] ?? '')}</dd></div>${t.horizon ? `<div><dt>Horizon</dt><dd>${esc(t.horizon)}</dd></div>` : ''}<div><dt>Momentum</dt><dd>${momentumTag(t)}</dd></div>${unitsOf(t).length ? `<div style="grid-column:1/-1"><dt>Business units</dt><dd style="display:block">${UNITS.filter((u) => unitsOf(t).includes(u.slug)).map((u) => `<a class="rd-chip" href="${packHref(u.slug)}">${esc(u.title)}</a>`).join(' ')}</dd></div>` : ''}${conf ? `<div style="grid-column:1/-1"><dt>Confidence</dt><dd style="display:block">${esc(LEVEL_LABEL[conf.level])}<span class="meta-faint" style="display:block;font-size:.85em">${esc(conf.why)}</span></dd></div>` : ''}</dl>`;
  const chart = w ? weightChart(w.history) : '';
  const body = `<div class="rd-two">
<div class="rd-main rd-prose">
${sec('shift-h', 'What is changing', paras(t.shift))}
${sec('why-h', 'Why it matters to the Fibers business', paras(t.why_board))}
${t.consensus || t.our_view ? `<div class="rd-views">${t.consensus ? `<div class="rd-views__c"><h2>The common view</h2>${paras(t.consensus)}</div>` : ''}${t.our_view ? `<div class="rd-views__o"><h2>Our view</h2>${paras(t.our_view)}</div>` : ''}</div>` : ''}
<div class="rd-ask">${sec('q-h', 'Questions for the leadership team', list(t.questions))}${sec('s-h', 'Signposts to watch', list(t.signposts))}</div>
${reported}
${evidence}
</div>
<aside class="rd-aside">${facts}${chart ? `<section aria-labelledby="wt-h"><h2 id="wt-h">Weight over time</h2>${chart}</section>` : ''}
<p class="rd-more"><a href="/radar">Back to the radar</a></p></aside>
</div>`;
  return {
    title: `${t.name}: ${ringLabel(t.ring)}`,
    description: firstSentence(t.shift).slice(0, 300),
    head: `<p class="rd-eyebrow"><a href="/radar">${NAME}</a> <span aria-hidden="true">/</span> ${esc(GROUPS[t.grp] ?? '')}</p><h1${long(t.name)}>${esc(t.name)}</h1>${move(t.movement)}<p class="rd-stamp">Updated ${esc(fmtDay(t.updated_at || t.created_at))}</p>`,
    body,
    canonical: trendUrl(t.slug),
  };
}

function bigStory(f, pick, trends) {
  const related = arr(f.related_trends).filter((s) => trends.has(s));
  return `<section id="story" class="rd-story" aria-labelledby="story-h"><p class="rd-kicker">The big story</p><h2 id="story-h">${esc(f.title)}</h2><p class="rd-story__dek">${esc(f.dek)}</p>
<div class="rd-story__grid"><div class="rd-story__main rd-prose">
<h3>What happened</h3>${paras(f.what_happened)}
<h3>Beyond the headlines</h3>${paras(f.beyond_headlines)}
${arr(f.second_order).length ? `<h3>What follows</h3>${list(f.second_order)}` : ''}
${f.our_view ? `<div class="rd-views__o rd-story__view"><h3>Our view</h3>${paras(f.our_view)}</div>` : ''}
</div><aside class="rd-story__side">
${pick?.days ? coverageChart(pick.days, Number(pick.sources ?? 0)) : ''}
${arr(f.board_lens).length ? `<h3>For the business</h3><dl class="rd-lens">${arr(f.board_lens).map((b) => `<div><dt>${esc(LENS[b.area] ?? b.area)}</dt><dd>${esc(b.insight)}</dd></div>`).join('')}</dl>` : ''}
${arr(f.questions).length ? `<h3>Questions to ask this month</h3>${list(f.questions)}` : ''}
${arr(f.signposts).length ? `<h3>Signposts</h3>${list(f.signposts)}` : ''}
${related.length ? `<h3>On the radar</h3><ul>${related.map((s) => `<li><a href="${trendUrl(esc(s))}">${esc(trends.get(s).name)}</a></li>`).join('')}</ul>` : ''}
</aside></div></section>`;
}

function editionPage(e, trends, big, areas) {
  const d = parse(e.changes_json, { patterns: [], trends: [] });
  const changes = (d.trends ?? []).filter((t) => !t.skip && t.action !== 'keep');
  // Each change as a small card: what happened (new, moved, updated, off), the ring it sits in now, its momentum and
  // how sure we are. New trends and moves into Act now carry a whole-card tint; the rest stay plain.
  const KIND = { create: ['new', 'New'], move: ['moved', 'Moved'], retire: ['retired', 'Off the radar'] };
  const CONF = { high: 3, moderate: 2, low: 1 };
  const moved = changes.length ? `<section aria-labelledby="mv-h"><h2 id="mv-h">What moved on the radar</h2><ul class="rd-moves">${changes.map((t) => {
    const live = trends.get(String(t.slug));
    const [kind, kindLabel] = KIND[t.action] ?? ['updated', 'Updated'];
    const ring = t.action === 'retire' ? '' : String(live?.ring ?? t.ring ?? '');
    const lvl = live?.confidence?.level;
    const conf = lvl && CONF[lvl] ? `<span class="rd-conf rd-conf--${esc(lvl)}" title="How sure the radar is, from the number and quality of its signals"><span class="rd-conf__bars" aria-hidden="true">${[1, 2, 3].map((i) => `<i${i <= CONF[lvl] ? ' class="on"' : ''}></i>`).join('')}</span>${esc(LEVEL_LABEL[lvl])} confidence</span>` : '';
    const tags = `<span class="rd-mv__kind">${esc(kindLabel)}</span>${ring && RINGS[ring] ? `<span class="rd-mv__ring rd-mv__ring--${esc(ring)}">${t.action === 'move' ? '<span aria-hidden="true">→ </span>' : ''}${esc(ringLabel(ring))}</span>` : ''}${live && t.action !== 'retire' ? momentumTag(live) : ''}${conf}`;
    const name = live && t.action !== 'retire' ? `<a class="rd-mv__name" href="${trendUrl(esc(t.slug))}">${esc(t.name)}</a>` : `<span class="rd-mv__name">${esc(t.name)}</span>`;
    return `<li class="rd-mv rd-mv--${kind}${ring ? ` rd-mv--in-${esc(ring)}` : ''}"><p class="rd-mv__tags">${tags}</p>${name}${t.rationale ? `<p class="rd-mv__why">${esc(t.rationale)}</p>` : ''}</li>`;
  }).join('')}</ul></section>` : '';
  const patterns = d.patterns?.length ? `<section class="rd-patterns" aria-labelledby="pat-h"><h2 id="pat-h">Patterns behind the headlines</h2><ol>${d.patterns.map((p) => `<li><p><strong>${esc(p.pattern)}</strong></p><p>${esc(p.implication)}</p></li>`).join('')}</ol></section>` : '';
  const area = areaBars(areas);
  const body = `<div class="rd-two"><div class="rd-main"><div class="rd-prose">${paras(e.view)}</div>${patterns}</div>
<aside class="rd-aside">${moved}${area ? `<section aria-labelledby="ar-h"><h2 id="ar-h">This edition’s signals by area</h2>${area}</section>` : ''}${big ? `<p class="rd-more"><a href="#story">The big story: ${esc(big.focus.title)}</a></p>` : ''}<p class="rd-more"><a href="/radar">See the whole radar</a></p></aside></div>
${big ? bigStory(big.focus, big.pick, trends) : ''}`;
  return {
    title: `${e.title} (${fmtDay(e.published_at)})`,
    description: firstSentence(String(e.view ?? '').replace(/\*\*/g, '')).slice(0, 280),
    head: `<p class="rd-eyebrow"><a href="/radar">${NAME}</a> <span aria-hidden="true">/</span> Week ${esc(String(e.week ?? '').replace(/^\d{4}-W/, ''))}</p><h1${long(e.title)}>${esc(e.title)}</h1><p class="rd-stamp">Edition of ${esc(fmtDay(e.published_at))}</p>`,
    body,
    canonical: weekUrl(e.week),
  };
}

const route = createRadarRoute({ home: radarHome, trend: trendPage, edition: editionPage });
/** Handles /radar and /radar/*. The home page gets the slim header: the radar, not the banner, comes first. */
export async function radarRoute(request, env, url, preview) {
  const r = await route(request, env, url, preview);
  if (!r || r.status !== 200 || !(r.headers.get('content-type') ?? '').includes('text/html')) return r;
  let html = withSiteBar(await r.text(), url);
  if (url.pathname === '/radar') html = html.replace('<section class="rd-hero">', '<section class="rd-hero rd-hero--compact">').replace(/<svg class="rd-hero__mark"[\s\S]*?<\/svg>/, '');
  return new Response(html, { status: r.status, headers: r.headers });
}
