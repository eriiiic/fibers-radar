// Shared radar public pages (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// What every site's /radar shares: the data, the charts, the shell filling, the routes (pages, RSS, sitemap) and when a
// page may be shown. What each site writes itself (its page texts and layout) it passes to createRadarRoute; its
// addresses, names and chart settings come from SITE.public in ../radar/profile.js.
import { GROUPS, RINGS, SITE } from '../radar/profile.js';
import { ensureRadar, on, parse, radarSettings } from './radar-db.js';
import { weights } from './radar-momentum.js';
import { publishedFocus } from './radar-story.js';
import { editionDives } from './radar-monthly.js';
import { trendConfidences } from './radar-confidence.js';
import { RADAR_ANIM_JS, RADAR_ANIM_VERSION } from './radar-anim.js';

const P = () => SITE.public;

// Text --------------------------------------------------------------------------------------------------------------

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const xmlEsc = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
export const fmtDay = (s) => {
  const d = new Date(String(s ?? '').replace(' ', 'T') + (String(s).includes('Z') ? '' : 'Z'));
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};
export const isoDay = (s) => String(s ?? '').slice(0, 10);
export const weekSlug = (w) => String(w ?? '').toLowerCase();
/** Plain text with blank-line paragraphs; **bold** kept. */
export const paras = (t) =>
  String(t ?? '').trim().split(/\n\s*\n/).filter((p) => p.trim()).map((p) => `<p>${esc(p.trim()).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, ' ')}</p>`).join('');
export const firstSentence = (s) => {
  const t = String(s ?? '').trim();
  const m = t.match(/^.{40,240}?[.!?](\s|$)/);
  return m ? m[0].trim() : t.slice(0, 240);
};
/** A list field that may be stored as an array or as JSON text. */
export const arr = (x) => (Array.isArray(x) ? x : parse(x, []));
export const list = (items) => {
  const a = arr(items);
  return a.length ? `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
};
const MOVES = { new: 'New', in: 'Moved in', out: 'Moved out', steady: '' };
export const move = (m) => (MOVES[String(m)] ? `<span class="rd-move rd-move--${esc(m)}">${MOVES[String(m)]}</span>` : '');
export const ringOrder = ['act', 'prepare', 'watch'];
export const groupOrder = Object.keys(GROUPS);
export const ringLabel = (r) => RINGS[String(r)]?.label ?? String(r ?? '');

// Addresses ---------------------------------------------------------------------------------------------------------

const slash = () => (P().slash ? '/' : '');
/** The radar's home, a trend and an edition, as this site writes them (FactoryHelm ends them with a slash). */
export const homeUrl = () => `/radar${slash()}`;
export const trendUrl = (slug) => `/radar/${slug}${slash()}`;
/** An edition's page (D71: monthly editions live at /radar/edition/<week>; the old /radar/weekly/<week> redirects here). */
export const weekUrl = (w) => `/radar/edition/${weekSlug(w)}${slash()}`;
/** An absolute address on the site (CIO Helm: the __ORIGIN__ token, replaced by the serving domain). */
export const abs = (path) => `${P().origin}${path}`;
export const publisher = () => ({ '@type': 'Organization', name: P().publisher, url: P().origin });

// The shell ---------------------------------------------------------------------------------------------------------

/** Fills the site's shell page (its header, footer, fonts and styles) with a radar page. */
export function fill(shell, p) {
  const o = P();
  const jsonEsc = (s) => JSON.stringify(s).slice(1, -1).replace(/</g, '\\u003c');
  let html = shell.replace(/(<script type="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/g, (_m, a, body, b) =>
    a + body.replaceAll('__RADAR_TITLE__', () => jsonEsc(p.title)).replaceAll('__RADAR_DESC__', () => jsonEsc(p.description)) + b);
  // Function replacers: a "$" in the text (prices, "$<1") must not be read as a replacement pattern.
  if (o.titleSuffix) html = html.replaceAll(`__RADAR_TITLE__${o.titleSuffix}`, () => esc(p.title.includes(o.publisher) ? p.title : `${p.title}${o.titleSuffix}`));
  html = html
    .replaceAll('__RADAR_TITLE__', () => esc(p.title))
    .replaceAll('__RADAR_DESC__', () => esc(p.description))
    .replaceAll(`${o.origin}${o.shellPath}`, () => p.canonical)
    .replace('__RADAR_HEAD__', () => p.head)
    .replace('__RADAR_BODY__', () => p.body + animTag(p.body));
  const ld = (p.ld ?? []).map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`).join('');
  if (!p.noindex) html = html.replace(/<meta name="robots" content="noindex[^"]*"\s*\/?>/, () => `${o.indexMeta ?? ''}<link rel="canonical" href="${esc(p.canonical)}">${ld}`);
  return html;
}

/** The motion script (radar-anim.js), only on pages with a chart it animates. */
const animTag = (body) => (/class="rd-(svg|bars|wc|areas)/.test(body) ? `<script type="module" src="/radar/anim.js?v=${RADAR_ANIM_VERSION}"></script>` : '');

export async function notFound(env, url) {
  const r = await env.ASSETS.fetch(new Request(`${url.origin}/404`)).catch(() => null);
  return new Response(r && r.ok ? r.body : 'Not found', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

// Data --------------------------------------------------------------------------------------------------------------

/** The latest published edition and the live trends, each with its weight (strength, momentum) and confidence. */
export async function radarData(db) {
  const latest = await db.prepare(`SELECT * FROM radar_editions WHERE status = 'published' ORDER BY published_at DESC, id DESC LIMIT 1`).first();
  const trends = (await db.prepare(`SELECT * FROM radar_trends WHERE status = 'live'`).all()).results;
  const w = await weights(db, trends.map((t) => Number(t.id))).catch(() => new Map());
  const conf = await trendConfidences(db, trends.map((t) => Number(t.id))).catch(() => new Map());
  for (const t of trends) {
    t.weight = w.get(Number(t.id)) ?? null;
    t.confidence = conf.get(Number(t.id)) ?? null;
  }
  return { latest, trends };
}

/** Trends in radar order (ring, then strength, then name) and their numbers on the diagram. */
export function numbered(trends) {
  const sorted = [...trends].sort((a, b) => ringOrder.indexOf(a.ring) - ringOrder.indexOf(b.ring) || strengthOf(b) - strengthOf(a) || String(a.name).localeCompare(String(b.name)));
  return { sorted, numbers: new Map(sorted.map((t, i) => [String(t.slug), i + 1])) };
}

// Charts (inline SVG, no script) ------------------------------------------------------------------------------------

const MOMENTUM = {
  rising: { label: 'Rising', arrow: '↑' }, steady: { label: 'Steady', arrow: '→' }, fading: { label: 'Fading', arrow: '↓' }, new: { label: 'New', arrow: '•' },
};
export const mom = (t) => MOMENTUM[String(t.weight?.momentum ?? 'new')] ?? MOMENTUM.new;
/** "Rising" with its arrow; screen readers hear the word only. */
export const momentumTag = (t) => `<span class="rd-mom rd-mom--${esc(t.weight?.momentum ?? 'new')}"><span aria-hidden="true">${mom(t).arrow}</span> ${mom(t).label}</span>`;
export const strengthOf = (t) => Number(t.weight?.strength ?? 0);

/** A trend's strength over its recorded weeks, as a small line. */
export function sparkline(values, w = 84, h = 22) {
  const v = values.slice(-12);
  if (v.length < 2) return '';
  const max = Math.max(...v, 1);
  const pts = v.map((x, i) => `${Math.round((i / (v.length - 1)) * (w - 4) + 2)},${Math.round(h - 3 - (x / max) * (h - 6))}`).join(' ');
  const last = pts.split(' ').pop().split(',');
  return `<svg class="rd-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}"/><circle cx="${last[0]}" cy="${last[1]}" r="2.2"/></svg>`;
}

/** Horizontal bars: where the weight of evidence sits, strongest first, coloured by ring. */
export function weightBars(trends, numbers) {
  const top = [...trends].sort((a, b) => strengthOf(b) - strengthOf(a)).slice(0, 10);
  const max = Math.max(...top.map(strengthOf), 1);
  if (!top.some((t) => strengthOf(t) > 0)) return '';
  return `<ol class="rd-bars">${top.map((t) => `<li><a href="${trendUrl(esc(t.slug))}"><span class="rd-bars__name"><span class="rd-bars__n">${numbers.get(String(t.slug)) ?? ''}</span>${esc(t.name)}</span><span class="rd-bars__track"><span class="rd-bars__fill rd-bars__fill--${esc(t.ring)}" style="width:${Math.max(4, Math.round((strengthOf(t) / max) * 100))}%"></span></span>${momentumTag(t)}</a></li>`).join('')}</ol>`;
}

/** A trend's record: net evidence each week (above the line: support; below: challenge) and its strength as a line. */
export function weightChart(history) {
  const h = history.slice(-16);
  if (h.length < 2) return '';
  const W = 560, H = 190, padL = 8, padR = 8, top = 16, base = 120, below = 40;
  const maxUp = Math.max(1, ...h.map((r) => Number(r.support)));
  const maxDown = Math.max(1, ...h.map((r) => Number(r.challenge)));
  const maxS = Math.max(1, ...h.map((r) => Number(r.strength)));
  const step = (W - padL - padR) / h.length;
  const bw = Math.max(6, Math.min(26, step * 0.55));
  const x = (i) => padL + step * i + step / 2;
  const bars = h.map((r, i) => {
    const up = (Number(r.support) / maxUp) * (base - top - 6), down = (Number(r.challenge) / maxDown) * (below - 8);
    return `${up > 0 ? `<rect class="rd-wc__up" x="${(x(i) - bw / 2).toFixed(1)}" y="${(base - up).toFixed(1)}" width="${bw.toFixed(1)}" height="${up.toFixed(1)}"/>` : ''}${down > 0 ? `<rect class="rd-wc__down" x="${(x(i) - bw / 2).toFixed(1)}" y="${base}" width="${bw.toFixed(1)}" height="${down.toFixed(1)}"/>` : ''}`;
  }).join('');
  const line = h.map((r, i) => `${x(i).toFixed(1)},${(base - (Number(r.strength) / maxS) * (base - top - 6)).toFixed(1)}`).join(' ');
  const labels = h.map((r, i) => (i === 0 || i === h.length - 1 || i % 4 === 0 ? `<text x="${x(i).toFixed(1)}" y="${H - 4}" text-anchor="middle">${esc(String(r.week).replace(/^\d{4}-W/, 'W'))}</text>` : '')).join('');
  const rings = h.map((r, i) => (i > 0 && r.ring !== h[i - 1].ring ? `<text class="rd-wc__ring" x="${x(i).toFixed(1)}" y="${top - 4}" text-anchor="middle">${esc(ringLabel(r.ring))}</text><line class="rd-wc__mark" x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${top}" y2="${base + below - 8}"/>` : '')).join('');
  return `<figure class="rd-wc"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Evidence each week and the trend's strength over ${h.length} weeks">${rings}<line class="rd-wc__base" x1="0" x2="${W}" y1="${base}" y2="${base}"/>${bars}<polyline class="rd-wc__line" points="${line}"/>${labels}</svg>
<figcaption><span class="rd-wc__k rd-wc__k--up"></span>Supporting evidence <span class="rd-wc__k rd-wc__k--down"></span>Challenging evidence <span class="rd-wc__k rd-wc__k--line"></span>Strength</figcaption></figure>`;
}

/** The day under each bar; with SITE.public.compactDays the month only on the first bar and when it changes. */
const dayLabel = (k, prev) => {
  const showMonth = !P().compactDays || !prev || prev.slice(0, 7) !== k.slice(0, 7);
  return new Date(k + 'T00:00:00Z').toLocaleDateString('en-GB', showMonth ? { day: 'numeric', month: 'short', timeZone: 'UTC' } : { day: 'numeric', timeZone: 'UTC' });
};

/** Coverage of the big story: how many sources carried it, day by day. */
export function coverageChart(days, sources) {
  const keys = Object.keys(days).sort().slice(-10);
  if (!keys.length) return '';
  const max = Math.max(...keys.map((k) => days[k]), 1);
  const W = 300, H = 120, base = 92, bw = Math.min(26, (W - 20) / keys.length - 6);
  const bars = keys.map((k, i) => {
    const x = 10 + i * ((W - 20) / keys.length) + 3, hh = (days[k] / max) * (base - 12);
    return `<rect x="${x.toFixed(1)}" y="${(base - hh).toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}"/><text x="${(x + bw / 2).toFixed(1)}" y="${H - 12}" text-anchor="middle">${dayLabel(k, keys[i - 1])}</text><text class="rd-cov__n" x="${(x + bw / 2).toFixed(1)}" y="${(base - hh - 4).toFixed(1)}" text-anchor="middle">${days[k]}</text>`;
  }).join('');
  return `<figure class="rd-cov"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Articles on this story per day, from ${sources} sources"><line x1="4" x2="${W - 4}" y1="${base}" y2="${base}"/>${bars}</svg><figcaption>Articles per day across ${sources} of our sources</figcaption></figure>`;
}

/** Signals behind an edition by group. */
export function areaBars(counts) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (!total) return '';
  return `<div class="rd-areas">${groupOrder.map((g) => `<div class="rd-areas__row"><span>${esc(GROUPS[g])}</span><span class="rd-areas__track"><span style="width:${Math.round(((counts[g] ?? 0) / total) * 100)}%"></span></span><span class="rd-areas__n">${counts[g] ?? 0}</span></div>`).join('')}</div>`;
}

/** The ring key under a diagram, from RINGS. */
export const legend = (cls) => `<p class="${cls}">${ringOrder.map((k) => `<span class="rd-key rd-key--${k}"${P().keyHidden ? ' aria-hidden="true"' : ''}></span>${esc(ringLabel(k))}`).join(' ')}</p>`;

/**
 * The radar diagram: one sector per group and three rings, one numbered dot per trend, sized by strength.
 * SITE.public.svg: viewBox, dot [smallest, extra for the strongest], labelR (group labels beyond the rim), drop
 * [share of the radius below the centre from which a label moves down, by how much], labels (short group names),
 * ringCase ('upper'), aria (the diagram's description, given the number of trends).
 */
export function radarSvg(trends, numbers) {
  const o = P().svg;
  const R = 300, C = 320;
  const ringR = [R / 3, (2 * R) / 3, R];
  const span = (2 * Math.PI) / groupOrder.length;
  const maxS = Math.max(1, ...trends.map(strengthOf));
  const pt = (angle, r) => [C + r * Math.cos(angle), C + r * Math.sin(angle)].map((v) => Math.round(v * 10) / 10);
  let dots = '';
  groupOrder.forEach((g, gi) => {
    const a0 = -Math.PI / 2 + gi * span;
    ringOrder.forEach((ring, ri) => {
      const cell = trends.filter((t) => (GROUPS[t.grp] ? t.grp : groupOrder[0]) === g && t.ring === ring);
      cell.forEach((t, k) => {
        // Spread dots across the cell: angle by position, radius alternating within the ring.
        const ang = a0 + ((k + 1) / (cell.length + 1)) * span;
        const inner = ri === 0 ? 30 : ringR[ri - 1];
        const r = inner + (ringR[ri] - inner) * (cell.length > 3 ? (k % 2 ? 0.68 : 0.36) : 0.52);
        const [x, y] = pt(ang, r);
        const n = numbers.get(String(t.slug)) ?? 0;
        const size = o.dot[0] + Math.round((strengthOf(t) / maxS) * o.dot[1]);
        const deg = Math.round((ang * 180) / Math.PI);
        dots += `<a href="${trendUrl(esc(t.slug))}" class="rd-dot rd-dot--${esc(ring)}" data-g="${esc(g)}" data-ring="${ri}" data-a="${deg}"><title>${esc(t.name)} (${mom(t).label.toLowerCase()})</title><circle cx="${x}" cy="${y}" r="${size}"/><text x="${x}" y="${y}" dy="0.35em">${n}</text></a>`;
      });
    });
  });
  const rings = ringR.map((r, i) => `<circle cx="${C}" cy="${C}" r="${r}" class="rd-ring rd-ring--${i}"/>`).join('');
  const spokes = groupOrder.map((_, i) => {
    const [x, y] = pt(-Math.PI / 2 + i * span, R);
    return `<line x1="${C}" y1="${C}" x2="${x}" y2="${y}" class="rd-spoke"/>`;
  }).join('');
  const ringText = (k) => (o.ringCase === 'upper' ? ringLabel(k).toUpperCase() : ringLabel(k));
  const ringLabels = ringOrder.map((k, i) => `<text x="${C + 6}" y="${C - (i === 0 ? 14 : ringR[i - 1] + 16)}" class="rd-ring-label">${esc(ringText(k))}</text>`).join('');
  const groupLabels = groupOrder.map((g, i) => {
    const [x, y] = pt(-Math.PI / 2 + (i + 0.5) * span, R + o.labelR);
    const anchor = x > C + 5 ? 'start' : x < C - 5 ? 'end' : 'middle';
    return `<text x="${x}" y="${y + (y > C + R * o.drop[0] ? o.drop[1] : 0)}" class="rd-group-label" data-g="${esc(g)}" text-anchor="${anchor}">${esc(o.labels?.[g] ?? GROUPS[g])}</text>`;
  }).join('');
  return `<svg class="rd-svg" viewBox="${o.viewBox}" data-c="${C}" data-r="${R}" data-groups="${groupOrder.length}" role="img" aria-label="${esc(o.aria(trends.length))}">${rings}${spokes}${ringLabels}${groupLabels}${dots}</svg>`;
}

/** One trend in the ring lists beside the diagram. */
export function trendCard(t, n) {
  const series = (t.weight?.history ?? []).map((r) => Number(r.strength));
  return `<li class="rd-card" data-g="${esc(GROUPS[t.grp] ? t.grp : groupOrder[0])}"><div class="rd-card__top"><span class="rd-num">${n ?? ''}</span><a class="rd-trend__name" href="${trendUrl(esc(t.slug))}">${esc(t.name)}</a>${move(t.movement)}</div>
<p class="rd-card__shift">${esc(firstSentence(t.shift))}</p>
<div class="rd-card__foot"><span>${esc(GROUPS[t.grp] ?? '')}</span>${momentumTag(t)}${sparkline(series)}</div></li>`;
}

/** The trends of each ring, with the ring's text: the lists beside the diagram. */
export const ringLists = (sorted, numbers) => ringOrder.map((ring) => {
  const items = sorted.filter((t) => t.ring === ring);
  if (!items.length) return '';
  return `<section class="rd-ringlist" aria-labelledby="ring-${ring}"><h3 id="ring-${ring}"><span class="rd-key rd-key--${ring}"></span>${esc(ringLabel(ring))} <span class="rd-ringlist__count">${items.length}</span></h3><p class="rd-ringlist__text">${esc(RINGS[ring]?.text ?? '')}</p>
<ol class="rd-cards">${items.map((t) => trendCard(t, numbers.get(String(t.slug)))).join('')}</ol></section>`;
}).join('');

export function bigStoryCard(week, f) {
  return `<section class="rd-story-card" aria-labelledby="story-h"><p class="rd-kicker">The big story this month</p><h2 id="story-h"><a href="${weekUrl(esc(week))}#story">${esc(f.title)}</a></h2><p>${esc(f.dek)}</p><p class="rd-more"><a href="${weekUrl(esc(week))}#story">Read the analysis</a></p></section>`;
}

/** The rising and fading trends, for the sentence under "The radar". */
export const momentumNote = (trends) => {
  const rising = trends.filter((t) => t.weight?.momentum === 'rising').length, fading = trends.filter((t) => t.weight?.momentum === 'fading').length;
  return rising || fading ? ` This month ${rising} ${rising === 1 ? 'trend is' : 'trends are'} rising and ${fading} fading.` : '';
};

// Routes ------------------------------------------------------------------------------------------------------------

/**
 * The /radar routes, with the site's own pages: home(latest, trends, past, big), trend(db, t), edition(e, trends by slug,
 * big, areas, deep dives HTML) and, where the site has the edition's deep dives (D72), deepDives(db, row). Each returns
 * { title, description, head, body, canonical, ld?, noindex? }. Only shown while the "Public Radar page" switch is on
 * and an edition is published; otherwise 404. The admin can always look (?preview, signed in).
 */
export function createRadarRoute(pages) {
  return async function radarRoute(req, env, url, isAdmin) {
    const o = P();
    const p = url.pathname.replace(/\/+$/, '') || '/';
    if (p === '/radar-shell' || p === '/radar-shell.html') return notFound(env, url);
    if (p !== '/radar' && !p.startsWith('/radar/')) return null;
    // The pages' motion script (D73): the same for everyone, cached for a year under its version.
    if (p === '/radar/anim.js') {
      return new Response(req.method === 'HEAD' ? null : RADAR_ANIM_JS, { headers: { 'content-type': 'text/javascript; charset=utf-8',
        'cache-control': url.searchParams.get('v') === RADAR_ANIM_VERSION ? 'public, max-age=31536000, immutable' : 'public, max-age=300' } });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const db = env.DB;
    if (!db) return notFound(env, url);
    await ensureRadar(db);
    const s = await radarSettings(db);
    const preview = isAdmin && url.searchParams.has('preview');
    if (!preview && !on(s, 'public')) return notFound(env, url);
    const { latest, trends } = await radarData(db);
    // Public but before the first edition: the radar's home says so (not indexed); every other radar page is 404 until then.
    if (!preview && !latest && p !== '/radar') return notFound(env, url);
    const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': preview ? 'no-store' : 'public, max-age=300' };

    if (p === '/radar/feed.xml') {
      const eds = (await db.prepare(`SELECT * FROM radar_editions WHERE status = 'published' ORDER BY published_at DESC LIMIT 20`).all()).results;
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${o.name}</title><link>${abs(homeUrl())}</link>` +
        `<atom:link href="${abs('/radar/feed.xml')}" rel="self" type="application/rss+xml"/><description>${o.feedDescription}</description><language>en-gb</language>` +
        eds.map((e) => `<item><title>${xmlEsc(e.title)}</title><link>${abs(weekUrl(e.week))}</link><guid>${abs(weekUrl(e.week))}</guid><pubDate>${new Date(String(e.published_at).replace(' ', 'T') + 'Z').toUTCString()}</pubDate><description>${xmlEsc(String(e.view ?? '').replace(/\*\*/g, ''))}</description></item>`).join('') +
        `</channel></rss>`;
      return new Response(xml, { headers: { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=900' } });
    }
    if (p === '/radar/sitemap.xml') {
      const eds = (await db.prepare(`SELECT week, published_at FROM radar_editions WHERE status = 'published'`).all()).results;
      const urls = [[abs(homeUrl()), latest?.published_at], ...trends.map((t) => [abs(trendUrl(t.slug)), t.updated_at || t.created_at]), ...eds.map((e) => [abs(weekUrl(e.week)), e.published_at])];
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(([u, d]) => `<url><loc>${xmlEsc(u)}</loc>${d ? `<lastmod>${isoDay(d)}</lastmod>` : ''}</url>`).join('')}</urlset>`;
      return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
    }

    let page = null;
    if (p === '/radar') {
      const past = (await db.prepare(`SELECT week, title, published_at FROM radar_editions WHERE status = 'published' AND id != ? ORDER BY published_at DESC LIMIT 12`).bind(latest?.id ?? 0).all()).results;
      page = pages.home(latest, trends, past, latest ? await publishedFocus(db, Number(latest.id)) : null);
    } else if (p.startsWith('/radar/weekly/')) {
      // Links from the weekly days (D71): a permanent redirect to the edition's address.
      const w = p.slice('/radar/weekly/'.length).toLowerCase();
      if (/^\d{4}-w\d{2}$/.test(w)) return new Response(null, { status: 301, headers: { location: `${weekUrl(w)}${url.search}`, 'cache-control': 'public, max-age=86400' } });
    } else if (p.startsWith('/radar/edition/')) {
      const e = await db.prepare(`SELECT * FROM radar_editions WHERE status = 'published' AND lower(week) = ?`).bind(p.slice('/radar/edition/'.length).toLowerCase()).first();
      if (e) {
        const ids = parse(e.signal_ids, []);
        const areas = {};
        if (ids.length) for (const r of (await db.prepare(`SELECT grp, COUNT(*) AS n FROM radar_items WHERE id IN (${ids.map(() => '?').join(',')}) GROUP BY grp`).bind(...ids).all()).results) areas[String(r.grp)] = Number(r.n);
        // The edition's deep dives (D72), where the site has them and once they are published.
        const dives = pages.deepDives ? await editionDives(db, Number(e.id)) : null;
        page = pages.edition(e, new Map(trends.map((t) => [String(t.slug), t])), await publishedFocus(db, Number(e.id)), areas, dives ? await pages.deepDives(db, dives) : '');
      }
    } else if (p.startsWith('/radar/monthly/')) {
      // The old monthly bulletin address (D66): the deep dives are now part of their edition's page (D72).
      const m = p.slice('/radar/monthly/'.length);
      const e = /^\d{4}-\d{2}$/.test(m) ? await db.prepare(`SELECT e.week FROM radar_monthly b JOIN radar_editions e ON e.id = b.edition_id WHERE b.month = ? AND b.state = 'published' AND e.status = 'published'`).bind(m).first().catch(() => null) : null;
      if (e) return new Response(null, { status: 301, headers: { location: `${weekUrl(String(e.week))}#deep-dives`, 'cache-control': 'public, max-age=86400' } });
    } else {
      const slug = p.slice('/radar/'.length);
      const t = /^[a-z0-9-]{1,80}$/.test(slug) ? await db.prepare(`SELECT * FROM radar_trends WHERE slug = ? AND status IN ('live', 'retired')`).bind(slug).first() : null;
      if (t) page = await pages.trend(db, t);
    }
    if (!page) return notFound(env, url);
    const shell = await env.ASSETS.fetch(new Request(`${url.origin}${o.shellPath}`));
    if (!shell.ok) return new Response('The radar page is not built yet.', { status: 503, headers: { 'cache-control': 'no-store' } });
    if (preview || !on(s, 'public') || !latest) page.noindex = true;
    return new Response(req.method === 'HEAD' ? null : fill(await shell.text(), page), { headers });
  };
}

/** A trend's evidence (newest first, at most 12), its weight and its confidence, for the trend page. */
export async function trendDetail(db, t) {
  const ev = (await db.prepare(`SELECT i.url, i.title, i.signal, i.published_at, i.collected_at, i.analysis_json, s.name AS source, ti.stance FROM radar_trend_items ti
      JOIN radar_items i ON i.id = ti.item_id LEFT JOIN radar_sources s ON s.id = i.source_id WHERE ti.trend_id = ? ORDER BY COALESCE(i.published_at, i.collected_at) DESC LIMIT 12`).bind(t.id).all()).results;
  const w = (await weights(db, [Number(t.id)]).catch(() => new Map())).get(Number(t.id));
  t.weight = w ?? null;
  const conf = (await trendConfidences(db, [Number(t.id)]).catch(() => new Map())).get(Number(t.id));
  return { ev, w, conf };
}

/** The data for the home page band: null until the radar is public with a published edition and live trends. */
export async function bandData(db) {
  await ensureRadar(db);
  const s = await radarSettings(db);
  if (!on(s, 'public')) return null;
  const { latest, trends } = await radarData(db);
  if (!latest || !trends.length) return null;
  const big = await publishedFocus(db, Number(latest.id)).catch(() => null);
  // What moved: rising and new first, then fading, then the strongest; at most four.
  const rank = (t) => ({ rising: 0, new: 1, fading: 2, steady: 3 })[String(t.weight?.momentum ?? 'new')] ?? 3;
  const moving = [...trends].sort((a, b) => rank(a) - rank(b) || strengthOf(b) - strengthOf(a)).slice(0, 4);
  return { latest, trends, big, moving, ...numbered(trends) };
}

// The Radar link in the menu ----------------------------------------------------------------------------------------

let navCache = null;
/** True while the "Public Radar page" switch is on: a menu shows the Radar link only then (read at most once a minute). */
export async function radarIsPublic(db) {
  if (!db) return false;
  if (navCache && Date.now() - navCache.at < 60_000) return navCache.on;
  let isOn = false;
  try {
    await ensureRadar(db);
    isOn = on(await radarSettings(db), 'public');
  } catch { /* no radar tables yet: off */ }
  navCache = { at: Date.now(), on: isOn };
  return isOn;
}
/** Tests and the settings toggle: forget the cached switch. */
export const forgetRadarNav = () => { navCache = null; };
