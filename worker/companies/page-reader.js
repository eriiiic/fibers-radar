// Reads a company's own page (investor relations, newsroom, a results release, a PDF) as plain text, at no cost:
//
//   1. a plain fetch from the Worker. A PDF is turned into text by Workers AI toMarkdown (free for PDFs);
//   2. when the plain fetch is refused (many investor sites block data-centre addresses) or the page is an empty
//      JavaScript shell, Cloudflare Browser Run opens it in a real browser (binding BROWSER). Workers Paid includes
//      10 browser hours a month; the reader keeps to 10 minutes a day by default (setting co_browser_secs).
//
// No paid scraping service is used (Eric, 2026-12-10: "Free reader, Treg off"). robots.txt is the caller's job
// (mayRead), as for every other page the radar reads.
import { safeUrl } from '../admin-kit/radar-feeds.js';

const UA = 'Mozilla/5.0 (compatible; FibersRadar/1.0; +https://fibers-radar.edelattre.workers.dev)';
/** Seconds of browser time a day, by default: 10 minutes, about 5 hours a month, half the Workers Paid allowance. */
export const BROWSER_SECS_DEFAULT = 600;
const MAX_PDF = 8_000_000;
const MAX_HTML = 2_000_000;

/** The visible text and links of an HTML page, without a browser (scripts, styles and tags removed). */
export function htmlText(html) {
  const s = String(html ?? '').replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const links = [];
  const re = /<a\b[^>]*?href\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(s)) && links.length < 600) links.push({ href: decode(m[1]), text: clean(m[2]) });
  const text = clean(s.replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, '\n'));
  return { text, links };
}
const decode = (t) => String(t).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const clean = (t) => decode(String(t).replace(/<[^>]+>/g, ' ')).replace(/[ \t\r\f\v]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{2,}/g, '\n').trim();

/** True when a fetched page holds too little to be the real page: a bot wall, a consent wall or a JavaScript shell. */
export function looksEmpty(text, status = 200) {
  if (status === 401 || status === 403 || status === 429 || status === 503) return true;
  const t = String(text ?? '');
  if (/just a moment|verify you are human|attention required|access denied|enable javascript|captcha/i.test(t.slice(0, 800)) && t.length < 3000) return true;
  return t.length < 600;
}

const isPdf = (type, url) => /application\/pdf/i.test(type ?? '') || /\.pdf($|\?)/i.test(url ?? '');

/** PDF bytes to text with Workers AI toMarkdown, or '' when that is not possible. */
async function pdfText(env, bytes, name) {
  if (!env.AI?.toMarkdown) return '';
  try {
    const out = await env.AI.toMarkdown([{ name: name || 'page.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }]);
    const r = Array.isArray(out) ? out[0] : out;
    return r?.format === 'error' ? '' : String(r?.data ?? '');
  } catch { return ''; }
}

async function plain(env, url) {
  const u = safeUrl(url);
  if (!u) return { status: 0, text: '', links: [], url, error: 'address not allowed' };
  try {
    const res = await fetch(u.href, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.5', 'accept-language': 'en' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    const final = res.url || u.href;
    if (!safeUrl(final)) { res.body?.cancel().catch(() => null); return { status: 0, text: '', links: [], url: final, error: 'redirected to an address not allowed' }; }
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok) { res.body?.cancel().catch(() => null); return { status: res.status, text: '', links: [], url: final }; }
    const len = Number(res.headers.get('content-length') || 0);
    if (isPdf(type, final)) {
      if (len > MAX_PDF) { res.body?.cancel().catch(() => null); return { status: res.status, text: '', links: [], url: final, error: 'PDF too large' }; }
      const buf = await res.arrayBuffer();
      if (buf.byteLength > MAX_PDF) return { status: res.status, text: '', links: [], url: final, error: 'PDF too large' };
      return { status: res.status, text: await pdfText(env, buf, final.split('/').pop()), links: [], url: final, pdf: true };
    }
    if (!/html|xml|text/i.test(type)) { res.body?.cancel().catch(() => null); return { status: res.status, text: '', links: [], url: final, error: `not a page (${type})` }; }
    const html = (await res.text()).slice(0, MAX_HTML);
    return { status: res.status, ...htmlText(html), url: final };
  } catch (e) {
    return { status: 0, text: '', links: [], url: u.href, error: String(e?.message ?? e).slice(0, 120) };
  }
}

/** Browser seconds used today and the daily allowance. */
async function browserBudget(db) {
  const day = new Date().toISOString().slice(0, 10);
  const rows = (await db.prepare(`SELECT key, value FROM radar_settings WHERE key IN ('co_browser_secs', 'co_browser_used')`).all().catch(() => ({ results: [] }))).results;
  const get = (k) => rows.find((r) => r.key === k)?.value;
  const [d, used] = String(get('co_browser_used') ?? '').split(':');
  const cap = Number(get('co_browser_secs') ?? BROWSER_SECS_DEFAULT);
  return { day, used: d === day ? Number(used) || 0 : 0, cap: Number.isFinite(cap) ? Math.max(0, cap) : BROWSER_SECS_DEFAULT };
}
async function spend(db, day, secs) {
  await db.prepare(`INSERT INTO radar_settings (key, value) VALUES ('co_browser_used', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(`${day}:${Math.round(secs)}`).run().catch(() => null);
}

async function inBrowser(env, url) {
  const { default: puppeteer } = await import('@cloudflare/puppeteer');
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setUserAgent(UA.replace('compatible; ', 'Windows NT 10.0; Win64; x64; '));
    // A PDF opened in the headless browser gives no text (it is a download, not a page). Open a page of the same
    // site instead, so that its cookies and bot checks are passed, and fetch the PDF from inside that page.
    if (isPdf('', url)) return { ...(await pdfFromPage(env, page, url)), pdf: true };
    const res = await page.goto(url, { waitUntil: 'networkidle2', timeout: 25000 });
    const final = page.url();
    const type = res?.headers()?.['content-type'] ?? '';
    if (isPdf(type, final)) return { ...(await pdfFromPage(env, page, final)), pdf: true };
    const got = await page.evaluate(() => ({
      text: document.body ? document.body.innerText : '',
      links: [...document.querySelectorAll('a[href]')].slice(0, 600).map((a) => ({ href: a.href, text: (a.innerText || a.title || '').trim() })),
    }));
    return { status: res?.status() ?? 200, text: clean(got.text), links: got.links, url: final };
  } finally {
    await browser.close().catch(() => null);
  }
}

/**
 * A PDF read through the browser: open the home page of the PDF's own site (same origin, so no CORS), then fetch the
 * PDF from inside it and hand the bytes to toMarkdown. Tested 2026-12-10 on Toray's quarterly statement PDF through
 * Browser Run (395 KB, 12,000 characters of text). A PDF on another host than any page of its site will not read here.
 */
async function pdfFromPage(env, page, url) {
  const u = new URL(url);
  await page.goto(`${u.origin}/`, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => null);
  const got = await page.evaluate(async (href, max) => {
    try {
      const r = await fetch(href, { credentials: 'include' });
      const b = new Uint8Array(await r.arrayBuffer());
      if (!r.ok || b.byteLength > max) return { status: r.status, b64: '' };
      let s = '';
      for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
      return { status: r.status, b64: btoa(s) };
    } catch (e) { return { status: 0, b64: '', error: String(e) }; }
  }, url, MAX_PDF);
  if (!got?.b64) return { status: got?.status ?? 0, text: '', links: [], url, error: got?.error || 'PDF not readable in the browser' };
  const bin = Uint8Array.from(atob(got.b64), (c) => c.charCodeAt(0));
  return { status: got.status, text: await pdfText(env, bin, u.pathname.split('/').pop()), links: [], url };
}

/**
 * Reads one page. Returns { text, links, url, via: 'fetch' | 'browser', pdf?, status, error? }. `links` hold absolute
 * addresses. With `noBrowser`, step 2 is skipped.
 */
export async function readPage(env, url, o = {}) {
  const first = await plain(env, url);
  const done = (r, via) => ({ ...r, via, links: absolute(r.links, r.url || url) });
  if (!looksEmpty(first.text, first.status) || o.noBrowser || !env.BROWSER || first.error === 'address not allowed') return done(first, 'fetch');
  const b = await browserBudget(env.DB);
  if (b.used >= b.cap) return done({ ...first, error: first.error || `plain fetch gave ${first.status || 'nothing'}; browser allowance for today used` }, 'fetch');
  const t0 = Date.now();
  try {
    const r = await inBrowser(env, first.url || url);
    return done(r, 'browser');
  } catch (e) {
    return done({ ...first, error: `browser: ${String(e?.message ?? e).slice(0, 120)}` }, 'fetch');
  } finally {
    await spend(env.DB, b.day, b.used + (Date.now() - t0) / 1000);
  }
}
function absolute(links, base) {
  const out = [];
  const seen = new Set();
  for (const l of links ?? []) {
    let href;
    try { href = new URL(l.href, base).href; } catch { continue; }
    if (!/^https?:/.test(href) || seen.has(href)) continue;
    seen.add(href);
    out.push({ href, text: l.text ?? '' });
  }
  return out;
}

// ---- Finding the results release on an investor page --------------------------------------------------------------

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** Words that name a reporting period, from its end date ("2026-09-30" is Q3, nine months, 30 September 2026). */
export function periodWords(end) {
  const d = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const q = Math.floor(d.getUTCMonth() / 3) + 1;
  const mon = MONTHS[d.getUTCMonth()];
  const nth = ['first', 'second', 'third', 'fourth'][q - 1];
  const ytd = { 1: 'three[- ]months?|3M', 2: 'six[- ]months?|first[- ]half|half[- ]year|H1|1H|6M|interim', 3: 'nine[- ]months?|9M|9 ?months?', 4: 'full[- ]year|annual|fiscal year|FY|twelve[- ]months?|12M' }[q];
  return {
    year: y,
    period: new RegExp(`\\b(Q${q}|${q}Q|${nth} quarter|${ytd}|${mon} ${d.getUTCDate()}|${d.getUTCDate()} ${mon}|${mon.slice(0, 3)}[a-z]* ${y})\\b`, 'i'),
  };
}

/**
 * The links on an investor page that may be the results release for the period ending `end`, best first.
 * Rules, no AI: results words in the link or its address, the period and year named, a release or PDF preferred;
 * call invitations, webcasts and previews left out (`notResults`).
 */
export function releaseLinks(links, end, resultWords, notResults) {
  const p = periodWords(end);
  if (!p) return [];
  const y = String(p.year), y2 = String(p.year + 1);
  const scored = [];
  for (const l of links ?? []) {
    let path = l.href.split('/').slice(3).join(' ');
    try { path = decodeURIComponent(path); } catch { /* keep it encoded */ }
    const label = `${l.text} ${path.replace(/[-_+.]/g, ' ')}`.replace(/\s+/g, ' ');
    if (!resultWords.test(label) || notResults.test(label) || /invitation|transcript|webcast|replay|calendar|dividend|agm|shareholders'? meeting/i.test(label)) continue;
    let s = 0;
    if (p.period.test(label)) s += 3;
    if (label.includes(y) || (p.period.test(label) && label.includes(y2))) s += 2; // fiscal years may be named by their end
    if (/press release|release|announce|report(s|ed)?\b|results/i.test(label)) s += 1;
    if (/\.pdf($|\?)/i.test(l.href)) s += 1;
    if (/presentation|slides|deck/i.test(label)) s -= 1;
    if (s >= 4) scored.push({ ...l, score: s });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, 3);
}
