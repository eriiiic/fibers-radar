// Sources with no feed (or a feed that refuses automated readers) read as web pages, at no cost (Eric, 2026-12-10:
// "if no RSS, use the Cloudflare browser, and remove a source only if that does not work either").
//
// The shared engine (admin-kit/radar-pipeline.js, collect) calls readSourcePage(env, source) when a source's feed fails
// with "not a feed", a refusal (401, 403, 429) or a server error. The source's address is then read as its news
// listing page with the free page reader of the companies module (plain fetch first, Cloudflare Browser Run when the
// plain fetch is refused, inside the daily browser allowance co_browser_secs). The links of that page that look like
// articles become items, in the same shape as feed items; the engine dedupes them by address as for any feed.
// robots.txt is honoured for the listing page.
import { mayRead } from '../admin-kit/radar-feeds.js';
import { readPage } from '../companies/page-reader.js';

/** Link texts that are navigation, not articles. */
const NAV = /^(home|about|contact|login|log in|sign in|sign up|subscribe|register|privacy|cookies?|terms|careers|jobs|search|menu|more|next|previous|read more|learn more|see all|view all|all news|newsletter|events?|advertise|podcasts?|videos?|webinars?|magazine|archive|rss|sitemap|share|print|english|deutsch|français)\b/i;
/** Addresses that are lists, tags, authors or files, not one article. */
const NOT_ARTICLE = /\/(tag|tags|category|categories|author|authors|topic|topics|page|search|login|account|subscribe|newsletter|events?|about|contact|privacy|terms|cookie|careers|jobs|feed|rss)(\/|$)|[?&](page|s|q)=|\.(jpg|png|gif|svg|css|js|zip)$/i;

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
/** The last two labels of a host (three for a country domain such as co.uk), to accept a news. or www. sibling. */
const siteOf = (h) => { const p = h.split('.'); return p.slice(/^(co|com|org|gov|ac|net)$/.test(p[p.length - 2] ?? '') ? -3 : -2).join('.'); };

/**
 * The article links of a listing page, in page order, at most `max`. Rules, no AI: same site, an address whose last part
 * is a slug of three words or more (or holds a number), a link text of a headline's length (four words or more), no
 * navigation words.
 */
export function articleLinks(links, base, max = 25) {
  const site = siteOf(hostOf(base));
  const basePath = (() => { try { return new URL(base).pathname.replace(/\/$/, ''); } catch { return ''; } })();
  const out = [];
  const seen = new Set();
  for (const l of links ?? []) {
    const text = String(l.text ?? '').replace(/\s+/g, ' ').trim();
    if (text.length < 25 || text.length > 220 || NAV.test(text)) continue;
    let u;
    try { u = new URL(l.href); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || siteOf(hostOf(u.href)) !== site) continue;
    u.hash = '';
    const path = u.pathname.replace(/\/$/, '');
    if (!path || path === basePath || NOT_ARTICLE.test(u.pathname + u.search)) continue;
    // An article's address names it: a slug of three words or more, or a number (menus point to /sectors/plastics).
    const last = path.split('/').filter(Boolean).pop() ?? '';
    if (!/\w[-_]\w+[-_]\w/.test(last) && !/\d{4,}/.test(path)) continue;
    if (text.split(' ').length < 4) continue;
    const key = u.href.replace(/\/$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: text.slice(0, 300), url: u.href, snippet: '', published: dateIn(`${u.pathname} ${text}`) });
    if (out.length >= max) break;
  }
  return out;
}

/** A date written in an article address or headline (2026/12/10, 2026-12-10, 20261210), else null. */
function dateIn(s) {
  const m = s.match(/(20\d\d)[/-](0[1-9]|1[0-2])[/-](0[1-9]|[12]\d|3[01])/) || s.match(/\b(20\d\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\b/);
  return m ? `${m[1]}-${m[2]}-${m[3]} 00:00:00` : null;
}

/** The engine's hook: { ok, items, error, via }. */
export async function readSourcePage(env, src) {
  const url = String(src.feed_url ?? '');
  if (!env?.DB || !url) return { ok: false, items: [], error: 'no page to read' };
  if (!(await mayRead(env.DB, url).catch(() => false))) return { ok: false, items: [], error: 'robots.txt does not allow reading this page' };
  const r = await readPage(env, url);
  if (r.error && !r.links?.length) return { ok: false, items: [], error: r.error, via: r.via };
  const items = articleLinks(r.links, r.url || url);
  if (!items.length) return { ok: false, items: [], error: `no article links found on the page (${r.via}, HTTP ${r.status || '?'})`, via: r.via };
  return { ok: true, items, via: r.via };
}
