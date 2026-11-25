// Shared admin kit: the radar (a strategic radar, monthly or weekly, built by Workers AI agents, first built on Board Tech Questions).
// Do not edit a copy of this file in a site's repo: change it in eriiiic/dashboard admin-kit/ and sync it.
//
// What is shared here:
//   - the format of GET /admin/radar.json, which every site with a radar answers and the dashboard reads (RADAR_FORMAT)
//   - radarResponse(body): that answer, with the right headers
//   - readRadar(json): checks and tidies an answer (the dashboard uses it; a site can use it in its tests)
//   - radarChart(trends, o): the radar diagram (rings by segments), drawn with the kit's colour tokens
//   - radarSummary(data, o): the radar's overview (KPIs, diagram, latest edition, trends, editions), for the dashboard
//     and for any site's own /admin/radar
//
// The engine (sources, agents, prompts, editions) stays in each site for now: see README.md, "Radar".

import { card, empty, esc, kpi, n, needsYou, pill, tbl, when } from './ui.js';

/**
 * GET /admin/radar.json, version 1. Paths (href) are the site's own admin paths (/admin/radar/...): the dashboard
 * points them into its hosted copy of the admin. Times are UTC, as SQLite writes them or ISO.
 */
export const RADAR_FORMAT = {
  v: 1,
  site: 'Board Tech Questions',
  name: 'Board Tech Radar',
  href: '/admin/radar',
  publicUrl: 'https://boardtechquestions.com/radar (null while the public page is off)',
  on: { scheduled: true, public: false, autoPublish: false, ai: true },
  segments: [{ key: 'strategy-investment', label: 'Strategy and investment' }],
  rings: [{ key: 'act', label: 'On the agenda' }, { key: 'prepare', label: 'Prepare' }, { key: 'watch', label: 'Watch' }],
  ai: { today: 1200, cap: 9000, week: 5400, calls: 310, failed: 2 },
  sources: { total: 68, active: 66, failing: 1 },
  funnel: { collected: 900, noise: 500, dup: 80, low: 200, new: 20, shortlisted: 10, dropped: 60, kept: 30 },
  waiting: 30,
  lastRun: { at: '2026-11-20 09:30:00', trigger: 'cron', did: 'Collect: 40 new items', errors: '' },
  running: { id: 41, trigger: 'cron', stage: 'Scout', startedAt: '2026-11-20 10:00:02' },
  latest: { id: 3, week: '2026-W47', title: '...', view: 'First paragraph of the weekly view', publishedAt: '2026-11-20 08:00:00', href: '/admin/radar/edition?id=3' },
  focus: { title: 'The big story of the week', week: '2026-W47' },
  editions: [{ id: 3, week: '2026-W47', title: '...', status: 'published', at: '2026-11-20 08:00:00', href: '/admin/radar/edition?id=3' }],
  trends: [{ slug: 'agentic-procurement', name: '...', ring: 'prepare', segment: 'strategy-investment', strength: 3.2, momentum: 'rising', weeks: 4, series: [0, 1, 2.5, 3.2], href: '/admin/radar/trends#agentic-procurement' }],
  needs: [{ count: 1, tone: '', text: 'Weekly radar edition ready to publish', href: '/admin/radar/edition?id=4', action: 'Publish' }],
};

/** Workers AI: the first 10,000 neurons a day are free, for the whole Cloudflare account (all sites together). */
export const FREE_NEURONS = 10000;
/** 1,000 neurons cost $0.011 beyond the free allowance. */
export const neuronUsd = (neurons) => (n(neurons) / 1000) * 0.011;

/** The JSON answer of /admin/radar.json. */
export const radarResponse = (body) => new Response(JSON.stringify({ v: 1, ...body }), {
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
});

const MOMENTUM = { rising: ['Rising', '↑', 'ok'], steady: ['Steady', '→', ''], fading: ['Fading', '↓', 'mid'], new: ['New', '•', 'info'] };
const arr = (x) => (Array.isArray(x) ? x : []);
const str = (x) => (x == null ? '' : String(x));

/** Checks an answer of /admin/radar.json and fills in what is missing. Throws on anything that is not version 1. */
export function readRadar(json) {
  if (!json || typeof json !== 'object' || json.v !== 1) throw new Error('Unexpected radar format');
  const rings = arr(json.rings).map((r) => ({ key: str(r.key), label: str(r.label || r.key) })).filter((r) => r.key);
  const segments = arr(json.segments).map((s) => ({ key: str(s.key), label: str(s.label || s.key) })).filter((s) => s.key);
  return {
    v: 1,
    site: str(json.site),
    name: str(json.name) || 'Radar',
    href: str(json.href) || '/admin/radar',
    publicUrl: json.publicUrl ? str(json.publicUrl) : null,
    on: { scheduled: !!json.on?.scheduled, public: !!json.on?.public, autoPublish: !!json.on?.autoPublish, ai: json.on?.ai !== false },
    rings: rings.length ? rings : [{ key: 'act', label: 'Act' }, { key: 'prepare', label: 'Prepare' }, { key: 'watch', label: 'Watch' }],
    segments,
    ai: { today: n(json.ai?.today), cap: n(json.ai?.cap), week: n(json.ai?.week), calls: n(json.ai?.calls), failed: n(json.ai?.failed) },
    sources: { total: n(json.sources?.total), active: n(json.sources?.active), failing: n(json.sources?.failing) },
    funnel: Object.fromEntries(Object.entries(json.funnel ?? {}).map(([k, v]) => [k, n(v)])),
    waiting: n(json.waiting),
    running: json.running ? { id: json.running.id, trigger: str(json.running.trigger), stage: str(json.running.stage), startedAt: str(json.running.startedAt) } : null,
    lastRun: json.lastRun ? { at: str(json.lastRun.at), trigger: str(json.lastRun.trigger), did: str(json.lastRun.did), errors: str(json.lastRun.errors) } : null,
    latest: json.latest ? { ...json.latest, week: str(json.latest.week), title: str(json.latest.title), view: str(json.latest.view), href: str(json.latest.href) } : null,
    focus: json.focus?.title ? { title: str(json.focus.title), week: str(json.focus.week) } : null,
    editions: arr(json.editions).map((e) => ({ id: e.id, week: str(e.week), title: str(e.title), status: str(e.status), at: str(e.at), href: str(e.href) })),
    trends: arr(json.trends).map((t) => ({
      slug: str(t.slug), name: str(t.name), ring: str(t.ring), segment: str(t.segment), strength: n(t.strength),
      momentum: MOMENTUM[t.momentum] ? t.momentum : 'new', weeks: n(t.weeks), series: arr(t.series).map(n), href: str(t.href),
    })).filter((t) => t.name),
    needs: arr(json.needs).filter((i) => n(i.count) > 0).map((i) => ({ count: n(i.count), tone: i.tone === 'bad' ? 'bad' : '', text: str(i.text), href: str(i.href), action: str(i.action) || 'Open' })),
  };
}

/** "↑ Rising" as a pill; screen readers hear the word only. */
export const momentumPill = (m) => {
  const [label, arrow, tone] = MOMENTUM[m] ?? MOMENTUM.new;
  return pill(`<span aria-hidden="true">${arrow}</span> ${label}`, tone);
};

/** Colour of each ring, inner (most pressing) first: the kit's tokens, so dark mode works. */
export const RING_COLORS = ['var(--amber)', 'var(--blue)', 'var(--muted)'];
export const ringColor = (i) => RING_COLORS[Math.min(Math.max(i, 0), RING_COLORS.length - 1)];

/**
 * The radar diagram: rings (inner first) by segments, one numbered dot per trend, sized by strength.
 * o = { rings: [{key,label}], segments: [{key,label}], link?(trend) -> href, label?: string }. Trends are numbered in
 * the order given; trends whose segment is unknown go in the first segment.
 */
export function radarChart(trends, o = {}) {
  const rings = o.rings?.length ? o.rings : [{ key: 'act', label: 'Act' }, { key: 'prepare', label: 'Prepare' }, { key: 'watch', label: 'Watch' }];
  const segs = o.segments?.length ? o.segments : [{ key: '', label: '' }];
  const known = new Set(segs.map((s) => s.key));
  const R = 270, C = 300, step = R / rings.length;
  const maxS = Math.max(1, ...trends.map((t) => n(t.strength)));
  const pt = (a, r) => [C + r * Math.cos(a), C + r * Math.sin(a)].map((x) => Math.round(x * 10) / 10);
  const span = (2 * Math.PI) / segs.length;
  const a0 = (i) => -Math.PI / 2 + i * span;
  const num = new Map(trends.map((t, i) => [t, i + 1]));
  let dots = '';
  segs.forEach((g, gi) => {
    rings.forEach((ring, ri) => {
      const list = trends.filter((t) => (known.has(t.segment) ? t.segment : segs[0].key) === g.key && t.ring === ring.key);
      list.forEach((t, k) => {
        const ang = a0(gi) + ((k + 1) / (list.length + 1)) * span;
        const inner = ri === 0 ? 24 : step * ri;
        const r = inner + (step * (ri + 1) - inner) * (list.length > 3 ? (k % 2 ? 0.7 : 0.34) : 0.52);
        const [x, y] = pt(ang, r);
        const size = 15 + Math.round((n(t.strength) / maxS) * 7);
        const link = o.link?.(t);
        const dot = `<circle cx="${x}" cy="${y}" r="${size}" style="fill:${ringColor(ri)}"/><text x="${x}" y="${y}" dy="0.35em">${num.get(t)}</text>`;
        const tip = `<title>${esc(t.name)} (${esc(MOMENTUM[t.momentum]?.[0] ?? 'New').toLowerCase()})</title>`;
        dots += link ? `<a href="${esc(link)}" class="rk-dot">${tip}${dot}</a>` : `<g class="rk-dot">${tip}${dot}</g>`;
      });
    });
  });
  const circles = rings.map((_, i) => `<circle cx="${C}" cy="${C}" r="${step * (i + 1)}" class="rk-ring" style="fill:${i < 2 ? `color-mix(in srgb, ${ringColor(0)} ${i ? 5 : 10}%, transparent)` : 'none'}"/>`).reverse().join('');
  const spokes = segs.length > 1 ? segs.map((_, i) => { const [x, y] = pt(a0(i), R); return `<line x1="${C}" y1="${C}" x2="${x}" y2="${y}" class="rk-spoke"/>`; }).join('') : '';
  const ringLabels = rings.map((r, i) => `<text x="${C}" y="${C - step * (i + 1) + 17}" class="rk-rl" text-anchor="middle">${esc(r.label)}</text>`).join('');
  const segLabels = segs.length > 1 ? segs.map((g, i) => {
    const [x, y] = pt(a0(i) + span / 2, R + 16);
    const anchor = x > C + 5 ? 'start' : x < C - 5 ? 'end' : 'middle';
    return `<text x="${x}" y="${y + (y > C ? 12 : 0)}" class="rk-sl" text-anchor="${anchor}">${esc(g.label)}</text>`;
  }).join('') : '';
  const aria = o.label ?? `Radar: ${trends.length} trends in ${rings.length} rings (${rings.map((r) => r.label).join(', ')})${segs.length > 1 ? ` and ${segs.length} segments` : ''}. Larger dots carry more evidence.`;
  return `<svg class="rk-svg" viewBox="-190 -6 980 616" role="img" aria-label="${esc(aria)}">${circles}${spokes}${ringLabels}${segLabels}${dots}</svg>`;
}

/** The ring key under a diagram. */
export const ringKey = (rings) => `<div class="rk-key">${rings.map((r, i) => `<span><i style="background:${ringColor(i)}"></i>${esc(r.label)}</span>`).join('')}</div>`;

/** A trend's strength over the weeks, as a small line. */
const spark = (values) => {
  const v = values.slice(-12);
  if (v.length < 2) return '';
  const w = 72, h = 20, max = Math.max(...v, 1);
  const pts = v.map((x, i) => `${Math.round((i / (v.length - 1)) * (w - 4) + 2)},${Math.round(h - 3 - (x / max) * (h - 6))}`).join(' ');
  return `<svg class="rk-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}"/></svg>`;
};

const EDITION_TONE = { published: 'ok', ready: 'mid', failed: 'bad', drafting: 'info', reviewing: 'info', revising: 'info' };
const EDITION_LABEL = { drafting: 'Agents writing', reviewing: 'Agents checking', revising: 'Agents fixing', ready: 'Ready to publish', failed: 'Stopped: needs you' };
export const editionPill = (s) => pill(esc(EDITION_LABEL[s] ?? s), EDITION_TONE[s] ?? '');
/** '2026-11-20 10:00:00' -> '20 Nov, 10:00' (UTC). */
const shortTime = (at) => {
  const d = new Date(`${String(at).slice(0, 19).replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? when(at) : `${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })}, ${d.toISOString().slice(11, 16)}`;
};
const neur = (x) => Math.round(n(x)).toLocaleString('en-GB');
const clip = (s, max) => (s.length > max ? `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : s);

/**
 * The trends of one radar as a table: number (as on the diagram), name, ring, segment, momentum, strength.
 * o = { link?(path) -> href, site?: html shown in a first column }.
 */
export function trendRows(d, o = {}) {
  const link = o.link ?? ((p) => p);
  const ringIx = new Map(d.rings.map((r, i) => [r.key, i]));
  const seg = new Map(d.segments.map((s) => [s.key, s.label]));
  const top = Math.max(1, ...d.trends.map((t) => t.strength));
  return d.trends.map((t, i) => {
    const ri = ringIx.get(t.ring) ?? d.rings.length - 1;
    const name = t.href ? `<a href="${esc(link(t.href))}">${esc(t.name)}</a>` : esc(t.name);
    return `<tr>${o.site ? `<td>${o.site}</td>` : `<td class="num muted">${i + 1}</td>`}<td>${name}</td><td class="nowrap"><span class="rk-k" style="background:${ringColor(ri)}"></span>${esc(d.rings[ri]?.label ?? t.ring)}</td>
<td class="muted hide-m">${esc(seg.get(t.segment) ?? t.segment)}</td><td>${momentumPill(t.momentum)}</td><td class="num"><span class="bar-cell">${spark(t.series)}<span class="meter"><i style="width:${Math.round((t.strength / top) * 100)}%;background:${ringColor(ri)}"></i></span>${t.strength.toFixed(1)}</span></td></tr>`;
  }).join('');
}

export const TREND_HEAD = '<th class="num">#</th><th>Trend</th><th>Ring</th><th class="hide-m">Segment</th><th>Momentum</th><th class="num">Strength</th>';

/** "Running now: Scout, started 20 Nov, 10:00 UTC" or "Not running. Last run ...", from radar.json's running and lastRun. */
export function radarRunState(d) {
  return d.running
    ? `<p class="rk-run on"><b>Running now</b> ${esc(d.running.stage || 'starting')}${d.running.startedAt ? `, started ${shortTime(d.running.startedAt)} UTC` : ''}${d.running.trigger === 'cron' ? ' (scheduled run)' : ''}</p>`
    : `<p class="rk-run"><b>Not running</b> ${d.lastRun ? `Last run ${shortTime(d.lastRun.at)} UTC (${esc(d.lastRun.trigger)})${d.lastRun.errors ? ', <span class="rk-bad">with errors</span>' : ''}. ` : ''}${d.on.scheduled ? 'Scheduled runs are on.' : 'Scheduled runs are off.'}</p>`;
}

/**
 * A radar's overview: Needs you, KPIs, the diagram beside the latest edition, the trends and the editions.
 * d = readRadar(...). o = { link?(path) -> href (e.g. into the dashboard's hosted admin), needs?: false to leave out Needs you }.
 * The Run card says whether a run is going and follows it live (radarProgress) through link('/admin/radar/progress');
 * o.run = false leaves it out (a site's own radar page that has its own Run card with radarRunState and radarProgress).
 */
export function radarSummary(d, o = {}) {
  const link = o.link ?? ((p) => p);
  const cap = d.ai.cap;
  const k = `<div class="grid k4">
${kpi('Trends on the radar', n(d.trends.length), d.trends.filter((t) => t.momentum === 'rising').length ? `${d.trends.filter((t) => t.momentum === 'rising').length} rising` : '')}
${kpi('Signals for the next edition', n(d.waiting), `${neur(d.funnel.collected)} items read in 7 days`)}
${kpi('AI used today', `${neur(d.ai.today)}<small class="rk-of"> / ${neur(cap)}</small>`, `neurons · ${neur(d.ai.week)} in 7 days${d.ai.failed ? `, ${n(d.ai.failed)} failed calls` : ''}`, cap && d.ai.today >= cap ? 'warn' : '')}
${kpi('Last run', d.lastRun ? shortTime(d.lastRun.at) : '–', d.lastRun ? `${esc(d.lastRun.trigger)}${d.lastRun.errors ? ' · <span class="rk-bad">with errors</span>' : ''}` : 'No run yet')}
</div>`;
  const switches = `<p class="rk-sw">${d.on.scheduled ? pill('Scheduled runs on', 'ok') : pill('Scheduled runs off', 'mid')} ${d.on.public ? pill('Public page on', 'ok') : pill('Public page off')} ${d.on.autoPublish ? pill('Publishes by itself', 'mid') : pill('You approve each edition', 'info')}${d.on.ai ? '' : ` ${pill('Workers AI not bound', 'bad')}`}</p>`;
  const latest = d.latest
    ? `<p class="muted rk-wk">${esc(d.latest.week)}${d.latest.publishedAt ? ` · published ${when(d.latest.publishedAt)}` : ''}</p><h3 class="rk-t">${d.latest.href ? `<a href="${esc(link(d.latest.href))}">${esc(d.latest.title || 'Untitled edition')}</a>` : esc(d.latest.title)}</h3><p>${esc(clip(d.latest.view, 420))}</p>${d.focus ? `<p class="rk-focus"><b>Big story of the week</b> ${esc(d.focus.title)}</p>` : ''}`
    : '<p class="muted">No edition published yet. The agents collect and filter every day; the first edition waits for your approval.</p>';
  const chart = d.trends.length
    ? `${radarChart(d.trends, { rings: d.rings, segments: d.segments, link: (t) => (t.href ? link(t.href) : '') })}${ringKey(d.rings)}`
    : '<p class="muted">No trend on the radar yet: trends appear when the first edition is published.</p>';
  const open = `<a class="btn sm" href="${esc(link(d.href))}">Open the radar admin</a>${d.publicUrl ? ` <a class="btn sm" href="${esc(d.publicUrl)}" target="_blank" rel="noopener">Public page ↗</a>` : ''}`;
  const ed = d.editions.map((e) => `<tr><td class="nowrap">${e.href ? `<a href="${esc(link(e.href))}">${esc(e.week)}</a>` : esc(e.week)}</td><td>${esc(e.title || '…')}</td><td>${editionPill(e.status)}</td><td class="nowrap">${when(e.at)}</td></tr>`).join('') || empty(4, 'No edition yet.');
  const state = radarRunState(d);
  const runCard = o.run === false ? '' : card('Run', `${state}${radarProgress(link('/admin/radar/progress'))}${RADAR_PROGRESS_HEAD}`, { id: 'run', actions: `<a class="btn sm" href="${esc(link(d.href))}">Run a step</a>` });
  const f = d.funnel;
  const funnel = [['Read', f.collected], ['Noise or duplicates', n(f.noise) + n(f.dup)], ['Below the pass mark', f.low], ['Dropped by analyst or challenger', f.dropped], ['Kept as signals', f.kept]]
    .map(([l, c]) => `<tr><td>${l}</td><td class="num">${neur(c)}</td></tr>`).join('');
  return `${o.needs === false ? '' : needsYou(d.needs.map((i) => ({ ...i, text: esc(i.text), href: i.href ? link(i.href) : undefined })))}
${k}
${runCard}
<div class="split">
${card(esc(d.name), chart, { sub: switches, actions: open })}
<div>${card('Latest edition', latest)}${card('The last 7 days', tbl('<th>Step</th><th class="num">Items</th>', funnel, 'mid'), { flush: true, sub: `${n(d.sources.active)} of ${n(d.sources.total)} sources active${d.sources.failing ? ` · <span class="rk-bad">${n(d.sources.failing)} failing</span>` : ''}` })}</div>
</div>
${card('Trends', tbl(TREND_HEAD, trendRows(d, { link }) || empty(6, 'No trend yet.')), { flush: true })}
${card('Weekly editions', tbl('<th>Week</th><th>Title</th><th>Status</th><th>Date</th>', ed), { flush: true })}`;
}

// Run progress ------------------------------------------------------------------------------------------------------
//
// GET /admin/radar/progress?after=<run id> (JSON, never cached): the run started after that id, or without `after` the
// run in progress, as { last: <newest run id>, run: null | { id, trigger, done, stage, seconds, steps: [{ key, label }],
// did: [text], errors: [text], calls: [{ role, model, ok, seconds }], neurons, idle?: seconds since its last sign of life,
// lockUntil?: when the run lock frees by itself (UTC) }, lockUntil?: with run null, a lock held while no run is open }.
// POST /admin/radar/stop stops the open run (it ends after the step it is on; a run Cloudflare already stopped is closed
// at once) and frees the run lock.
//
// radarProgress(url) is the panel that shows it: hidden while nothing runs; when a run is going (the Cron's, or one
// started elsewhere) it shows "Running: <step>", a bar with one segment per step, each model call as it finishes and
// the time taken, polling once a second, and reloads the page when the run ends, with a Stop button (Clear stuck run
// once it shows no sign of life for 5 minutes). A form posting to .../admin/radar/run on the same page is sent in the
// background and followed the same way; while another run is going it is not sent but queued: it starts by itself as
// soon as that run ends (or can be cancelled). A lock held with no open run shows with a button to clear it. RADAR_PROGRESS_HEAD holds its style and
// script; put it once in the page. The progress address works on the site (/admin/radar/progress) and inside the
// dashboard (/sites/<id>/admin/radar/progress), from the page's own address unless `url` is given.

/** The progress panel. `url`: the progress address when the page is not under .../admin/radar (e.g. the dashboard's Radar tab). */
export const radarProgress = (url = '') => `<div id="run-progress" class="rp" hidden${url ? ` data-progress="${esc(url)}"` : ''}></div>`;

export const RADAR_PROGRESS_HEAD = `<style>
.rp{border:1px solid var(--line);border-radius:var(--r);background:var(--card);padding:14px 16px;margin:14px 0 0}
.rp[hidden]{display:none}
.rp__head{display:flex;justify-content:space-between;gap:12px;align-items:baseline;font-weight:600;flex-wrap:wrap}
.rp__live{display:inline-flex;align-items:center;gap:8px}.rp__live::before{content:"";width:9px;height:9px;border-radius:50%;background:var(--blue);animation:rp-pulse 1.2s ease-in-out infinite}.rp--done .rp__live::before{background:var(--green);animation:none}
@keyframes rp-pulse{50%{opacity:.25}}
.rp__time{font-variant-numeric:tabular-nums;color:var(--muted);font-weight:500;font-size:13px}
.rp__bar{display:flex;gap:4px;margin:10px 0 6px}
.rp__seg{flex:1;height:8px;border-radius:4px;background:var(--sunk);position:relative;overflow:hidden}
.rp__seg--done{background:var(--green)}
.rp__seg--now{background:var(--blue-100)}
.rp__seg--now::after{content:"";position:absolute;inset:0;width:40%;background:var(--blue);border-radius:4px;animation:rp-run 1.4s ease-in-out infinite}
@keyframes rp-run{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}
@media (prefers-reduced-motion:reduce){.rp__seg--now::after,.rp__live::before{animation:none}.rp__seg--now::after{width:100%;opacity:.6}}
.rp__labels{display:flex;gap:4px;font-size:12px;color:var(--muted)}
.rp__labels span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rp__labels .now{color:var(--ink);font-weight:600}
.rp__log{list-style:none;margin:10px 0 0;padding:0;font-size:13px;max-height:220px;overflow:auto}
.rp__log li{padding:3px 0;border-top:1px solid var(--line)}
.rp__log .bad{color:var(--red)}
.rp__log .muted{color:var(--muted)}
.rp__q{margin:10px 0 0;padding:8px 10px;border-radius:6px;background:var(--blue-50,var(--sunk));font-size:13px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.rp__acts{display:flex;gap:8px;margin:10px 0 0;flex-wrap:wrap}.rp__acts form{margin:0}
.rp__warn{margin:10px 0 0;padding:8px 10px;border-radius:6px;background:var(--amber-50);color:var(--amber);font-size:13px}
</style>
<script>
(() => {
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const time = (s) => s >= 60 ? Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s' : s + ' s';
  // "" on the site, "/sites/<id>" inside the dashboard: every address below starts from it.
  const base = location.pathname.replace(/\\/admin(\\/.*)?$/, '');
  const isRun = (f) => f instanceof HTMLFormElement && /\\/admin\\/radar\\/run$/.test(new URL(f.action, location.href).pathname);
  let panel, timer, local = 0, t0 = 0, queued = null;
  const box = () => panel || (panel = document.getElementById('run-progress'));
  const url = () => (box() && box().dataset.progress) || base + '/admin/radar/progress';
  const root = () => url().replace(/\\/admin\\/radar\\/progress$/, '');
  const hm = (t) => esc(String(t || '').slice(11, 16));
  const label = (f) => { const b = f.querySelector('button'); return b ? b.textContent.trim() : 'Your run'; };
  const stopForm = (text, cls) => '<form method="post" action="' + esc(root() + '/admin/radar/stop') + '" class="rp__stop"><button type="submit" class="sm' + (cls ? ' ' + cls : '') + '">' + esc(text) + '</button></form>';
  function orphan(until) {
    const p = box(); if (!p) return;
    p.hidden = false;
    put(p, '<div class="rp__head"><span>Run lock held, but no run is going</span></div><p class="rp__warn">A run took the lock and stopped before it could start (Cloudflare can end a request early). New runs are refused until ' + hm(until) + ' UTC, when the lock frees by itself, or until you clear it.</p>', '<div class="rp__acts">' + stopForm('Clear the lock', 'primary') + '</div>');
  }
  // The panel is redrawn every second; its buttons only when they change, so a click is never lost to a redraw.
  function put(p, body, foot) {
    if (!p.querySelector(':scope > .rp__body')) p.innerHTML = '<div class="rp__body"></div><div class="rp__foot"></div>';
    p.querySelector(':scope > .rp__body').innerHTML = body;
    const f = p.querySelector(':scope > .rp__foot');
    if (f.dataset.h !== (foot || '')) { f.innerHTML = foot || ''; f.dataset.h = foot || ''; }
  }
  function draw(run, sending) {
    const p = box(); if (!p) return;
    p.hidden = false;
    document.querySelectorAll('.rk-run').forEach((x) => { x.hidden = true; });
    p.classList.toggle('rp--done', !!(run && run.done));
    if (!run) { put(p, '<div class="rp__head"><span class="rp__live">' + esc(sending || 'Starting…') + '</span><span class="rp__time">' + time(local) + '</span></div><div class="rp__bar"><div class="rp__seg rp__seg--now"></div></div>'); return; }
    const i = run.steps.findIndex((s) => s.key === run.stage);
    const segs = run.steps.map((s, k) => '<div class="rp__seg ' + (run.done || k < i ? 'rp__seg--done' : k === i ? 'rp__seg--now' : '') + '" title="' + esc(s.label) + '"></div>').join('');
    const labels = run.steps.map((s, k) => '<span class="' + (k === i && !run.done ? 'now' : '') + '">' + esc(s.label) + '</span>').join('');
    const log = [...run.did.map((d) => '<li>' + esc(d) + '</li>'),
      ...run.calls.map((c) => '<li class="' + (c.ok ? 'muted' : 'bad') + '">' + esc(c.role) + ' (' + esc(c.model) + '): ' + (c.ok ? 'answered' : 'failed') + ' in ' + c.seconds + ' s</li>'),
      ...run.errors.map((e) => '<li class="bad">' + esc(e) + '</li>')].join('');
    const done = run.steps.length ? (run.done ? run.steps.length : Math.max(0, i)) : 0;
    const now = run.done ? 'Finished' : 'Running now: ' + (run.steps[i] ? run.steps[i].label : 'starting') + ' (step ' + (Math.max(0, i) + 1) + ' of ' + run.steps.length + ')';
    const stuck = !run.done && run.idle > 300;
    const who = (run.trigger === 'cron' ? 'Scheduled run' : 'Run started from the admin') + ' #' + esc(run.id) + (run.startedAt ? ', started ' + hm(run.startedAt) + ' UTC' : '');
    const q = queued && !run.done ? '<div class="rp__q"><span><b>' + esc(label(queued)) + '</b> is queued: it starts by itself as soon as this run ends. Keep this page open.</span><button type="button" class="sm" data-rp-cancel>Cancel</button></div>' : '';
    const acts = run.done ? '' : '<div class="rp__acts">' + (stuck ? stopForm('Clear stuck run', 'primary') : stopForm('Stop this run')) + '</div>';
    put(p, '<div class="rp__head"><span class="rp__live">' + esc(now) + '</span><span class="rp__time">' + time(Math.max(run.seconds, local)) + (run.neurons ? ', ' + run.neurons.toLocaleString('en-GB') + ' neurons' : '') + '</span></div>'
      + '<p class="muted" style="margin:4px 0 0;font-size:13px">' + who + '</p>'
      + '<div class="rp__bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + run.steps.length + '" aria-valuenow="' + done + '" aria-label="Run progress">' + segs + '</div><div class="rp__labels">' + labels + '</div>'
      + (stuck ? '<p class="rp__warn">No sign of activity for ' + time(run.idle) + ': Cloudflare has probably stopped this run (for example when the page that started it was closed). New runs can start ' + (run.lockUntil ? 'after ' + hm(run.lockUntil) + ' UTC, when the lock frees by itself, or now if you clear it' : 'when the lock frees by itself, or now if you clear it') + '.</p>' : '')
      + (log ? '<ul class="rp__log" aria-live="polite">' + log + '</ul>' : '<p class="muted" style="margin:10px 0 0;font-size:13px">Waiting for the first result…</p>'), q + acts);
  }
  async function poll(after, sending) {
    try {
      const r = await fetch(url() + (after != null ? '?after=' + after : ''), { cache: 'no-store', credentials: 'same-origin' });
      if (!r.ok) return null;
      const j = await r.json();
      if (j.run || after != null) draw(j.run, sending);
      return j;
    } catch { return null; }
  }
  let gen = 0;
  function tick(after, sending) {
    clearInterval(timer);
    t0 = Date.now(); local = 0;
    const g = ++gen;
    let inFlight = false;
    timer = setInterval(async () => {
      local = Math.round((Date.now() - t0) / 1000);
      if (inFlight) return;
      inFlight = true;
      const j = await poll(after, sending);
      inFlight = false;
      if (g !== gen) return;
      if (after == null && j && (!j.run || j.run.done)) {
        clearInterval(timer); gen++;
        // The run that was going has ended: send the queued one, or reload to show the result.
        if (queued) { const f = queued; queued = null; send(f, j.last); } else setTimeout(() => location.reload(), 1500);
      }
    }, 1000);
  }
  const lockRuns = (on) => document.querySelectorAll('form').forEach((x) => { if (isRun(x)) x.querySelectorAll('button').forEach((b) => { b.disabled = on; }); });
  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('[data-rp-cancel]')) return;
    queued = null; lockRuns(false); poll(null, '');
  });
  window.addEventListener('submit', async (e) => {
    const f = e.target;
    if (f instanceof HTMLFormElement && f.classList.contains('rp__stop')) {
      if (!confirm('Stop this run? It ends after the step it is on (a run that shows no sign of life is closed at once), and the run lock is freed so a new run can start.')) e.preventDefault();
      return;
    }
    if (e.defaultPrevented || !isRun(f) || !box()) return;
    e.preventDefault();
    lockRuns(true);
    const start = await poll(null, 'Starting…');
    // Another run is going (the Cron's, or one started elsewhere): queue this one behind it instead of being refused.
    if (start && start.run && !start.run.done) { queued = f; draw(start.run, ''); tick(null, ''); box().scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    if (start && !start.run && start.lockUntil) { lockRuns(false); orphan(start.lockUntil); return; }
    send(f, start ? start.last : 0);
  });
  async function send(f, after) {
    lockRuns(true);
    const sending = (f.querySelector('button') && f.querySelector('button').dataset.busy) || 'Running…';
    draw(null, sending);
    tick(after, sending);
    box().scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    try {
      const r = await fetch(f.action, { method: 'POST', body: new FormData(f), credentials: 'same-origin' });
      clearInterval(timer);
      await poll(after, sending);
      location.href = r.url || root() + '/admin/radar';
    } catch {
      clearInterval(timer);
      location.href = root() + '/admin/radar?msg=' + encodeURIComponent('The run is taking longer than the page can wait. It goes on in the background; see Recent runs.') + '&tone=warn';
    }
  }
  // A run already going (the Cron's, or one started in another tab or from the dashboard): show it and follow it.
  const follow = async () => { if (!box()) return; const j = await poll(null, ''); if (j && j.run && !j.run.done) tick(null, ''); else if (j && !j.run && j.lockUntil) orphan(j.lockUntil); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', follow); else follow();
})();
</script>`;

/** One menu entry for the whole radar admin (with useRadarAdmin({ tabs: true }), radar-admin.js): active on every radar page. */
export const radarMenuItem = (badge) => ({ path: '/admin/radar', label: 'Radar', icon: 'radar', badge });
