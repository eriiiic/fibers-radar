// Shared radar engine (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// Each site provides ../radar/profile.js: its roles, prompts, groups, rings, settings, packs, sources and site profile.
/**
 * The radar (D50, Board Tech Radar first): reading sources. RSS 2.0, RSS 1.0 (RDF) and Atom, parsed without a DOM (Workers have none),
 * robots.txt honoured for article pages, and feed discovery for a site address typed in /admin.
 * We keep the title, link, date and a short snippet. Article text is read only to analyse it: a short excerpt is kept for
 * the fact check and nothing is republished.
 */
import { SITE, USER_AGENT } from '../radar/profile.js';
const MAX_FEED_BYTES = 250_000;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…' };
export const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
        const c = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(c) && c > 0 && c < 0x110000 ? String.fromCodePoint(c) : '';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
});
/** Text of HTML or XML: tags dropped, entities decoded, white space collapsed. */
export const textOf = (s) => decode(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '))
    // Feeds often carry escaped HTML (&lt;p&gt;): its tags appear only once decoded.
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (block, names) => {
    for (const n of names) {
        const m = block.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, 'i'));
        if (m)
            return m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1');
    }
    return '';
};
/** A date in any of the shapes feeds use (RFC 822, ISO, "Nov 19, 2026", "Thursday, November 19, 2026 - 17:19"). */
export function parseDate(s) {
    const t = s.trim();
    if (!t)
        return null;
    let d = new Date(t);
    if (Number.isNaN(d.getTime()))
        d = new Date(t.replace(/^[A-Za-z]+,\s*/, '').replace(/\s+-\s+/, ' '));
    if (Number.isNaN(d.getTime()))
        return null;
    return d.toISOString().slice(0, 19).replace('T', ' ');
}
/** Items of an RSS or Atom document, newest first as the feed gives them, at most `max`. */
export function parseFeed(xml, base, max = 40) {
    const out = [];
    const atom = /<feed[\s>]/i.test(xml.slice(0, 2000)) && !/<rss[\s>]/i.test(xml.slice(0, 2000));
    const re = atom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi;
    for (const m of xml.matchAll(re)) {
        if (out.length >= max)
            break;
        const b = m[0];
        const title = textOf(tag(b, ['title']));
        let url = '';
        if (atom) {
            const links = [...b.matchAll(/<link\b([^>]*)\/?>/gi)].map((l) => l[1]);
            const pick = links.find((a) => /rel=["']alternate["']/i.test(a)) ?? links.find((a) => !/rel=/i.test(a)) ?? links[0] ?? '';
            url = decode(pick.match(/href=["']([^"']+)["']/i)?.[1] ?? '');
        }
        else {
            url = textOf(tag(b, ['link'])) || decode(b.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ?? '') || textOf(tag(b, ['guid']));
        }
        try {
            url = new URL(url, base).href;
        }
        catch {
            continue;
        }
        if (!title || !/^https?:/i.test(url))
            continue;
        // Hacker News feeds (hnrss) carry only links and counts: keep the counts, drop the links.
        const snippet = textOf(tag(b, ['description', 'summary', 'content', 'content:encoded']))
            .replace(/(Article|Comments) URL: \S+/g, '').replace(/# Comments:/g, 'Comments:').replace(/\s+/g, ' ').trim().slice(0, 700);
        const published = parseDate(textOf(tag(b, ['pubDate', 'published', 'updated', 'dc:date', 'date'])));
        out.push({ title: title.slice(0, 300), url, snippet, published });
    }
    return out;
}
/**
 * A public web address we may fetch: http(s) on the default port, a host name (no IP address, no local name), not this
 * site. Feed links are written by third parties, so every address and every redirect is checked.
 */
export function safeUrl(raw) {
    let u;
    try {
        u = new URL(raw);
    }
    catch {
        return null;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:')
        return null;
    if (u.port || u.username || u.password)
        return null;
    const h = u.hostname.toLowerCase().replace(/\.$/, '');
    if (h.startsWith('[') || /^[\d.]+$/.test(h) || /^0x/i.test(h) || !h.includes('.'))
        return null;
    if (/(^|\.)(localhost|local|internal|lan|home|arpa|test|invalid)$/.test(h))
        return null;
    if (h === SITE.host || h.endsWith(`.${SITE.host}`))
        return null;
    return u;
}
/**
 * Fetches a page as text, at most `maxBytes`. Redirects are followed by hand (at most 3), each address checked with
 * safeUrl and, when given, `allowed` (robots.txt for the new host).
 */
export async function getText(url, accept, maxBytes = MAX_FEED_BYTES, timeoutMs = 12000, allowed) {
    let res = null;
    let at = url;
    for (let hop = 0; hop < 4; hop++) {
        const u = safeUrl(at);
        if (!u)
            throw new Error(`Address not allowed: ${at.slice(0, 120)}`);
        if (hop > 0 && allowed && !(await allowed(u)))
            throw new Error('robots.txt does not allow reading this page');
        res = await fetch(u.href, {
            headers: { 'user-agent': USER_AGENT, accept },
            redirect: 'manual',
            signal: AbortSignal.timeout(timeoutMs),
            cf: { cacheTtl: 900 },
        });
        const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
        if (!loc)
            break;
        res.body?.cancel().catch(() => { });
        at = new URL(loc, u).href;
        if (hop === 3)
            throw new Error('Too many redirects');
    }
    res = res;
    url = at;
    if (!res.ok || !res.body) {
        res.body?.cancel().catch(() => { });
        return { status: res.status, text: '', type: res.headers.get('content-type') ?? '', url: res.url || url };
    }
    // Read at most maxBytes: a few feeds are very large.
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    while (size < maxBytes) {
        const { done, value } = await reader.read();
        if (done)
            break;
        chunks.push(value);
        size += value.byteLength;
    }
    reader.cancel().catch(() => { });
    const buf = new Uint8Array(Math.min(size, maxBytes));
    let o = 0;
    for (const c of chunks) {
        const take = Math.min(c.byteLength, buf.byteLength - o);
        buf.set(c.subarray(0, take), o);
        o += take;
        if (o >= buf.byteLength)
            break;
    }
    return { status: res.status, text: new TextDecoder().decode(buf), type: res.headers.get('content-type') ?? '', url: res.url || url };
}
export async function fetchFeed(url) {
    try {
        const r = await getText(url, 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5');
        if (!r.text)
            return { ok: false, items: [], error: `HTTP ${r.status}` };
        if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(r.text.slice(0, 3000)))
            return { ok: false, items: [], error: 'Not an RSS or Atom feed' };
        const items = parseFeed(r.text, r.url);
        return { ok: true, items };
    }
    catch (e) {
        return { ok: false, items: [], error: String(e).slice(0, 200) };
    }
}
/** A feed error in words the admin can act on (D63). */
export function plainError(e) {
    const s = String(e ?? '');
    const code = Number(s.match(/HTTP (\d{3})/)?.[1] ?? 0);
    if (code === 525 || code === 526 || /ssl|tls|certificate|handshake/i.test(s))
        return 'The site refuses secure connections from automated readers (SSL check). Nothing to fix on our side; replace the source if it lasts.';
    if (code === 404 || code === 410)
        return 'The feed is gone from this address: it probably moved. The radar looks for the new one by itself once a day.';
    if (code === 401 || code === 403 || code === 429)
        return 'The site blocks automated readers (HTTP ' + code + ').';
    if (code >= 500)
        return 'The site is down or overloaded (HTTP ' + code + '); usually temporary.';
    if (/Not an RSS/i.test(s))
        return 'The address now returns a web page, not a feed: it probably moved. The radar looks for the new one by itself once a day.';
    if (/timed? ?out|abort/i.test(s))
        return 'The site took too long to answer; usually temporary.';
    return s || 'Unknown error';
}
/** Should a failing feed be looked for again on its site? (moved or replaced, not blocked) */
export const mayHaveMoved = (e) => /HTTP (404|410|30\d)|Not an RSS/i.test(String(e ?? ''));
/** Finds the feed of a page (its <link rel="alternate">), or returns the address itself when it is a feed. */
export async function discoverFeed(url) {
    try {
        const r = await getText(url, 'text/html, application/rss+xml, application/atom+xml, */*;q=0.5', 400_000);
        if (!r.text)
            return { feed: null, title: null, error: `HTTP ${r.status}` };
        if (/<(rss|feed|rdf:RDF)[\s>]/i.test(r.text.slice(0, 3000)))
            return { feed: r.url, title: textOf(tag(r.text, ['title'])).slice(0, 120) || null };
        const links = [...r.text.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((l) => /rel=["']?alternate/i.test(l) && /(rss|atom)\+xml/i.test(l));
        const href = links[0]?.match(/href=["']([^"']+)["']/i)?.[1];
        const title = textOf(tag(r.text, ['title'])).slice(0, 120) || null;
        if (!href)
            return { feed: null, title, error: 'No RSS or Atom feed linked from this page' };
        return { feed: new URL(decode(href), r.url).href, title };
    }
    catch (e) {
        return { feed: null, title: null, error: String(e).slice(0, 200) };
    }
}
/** Disallow rules that apply to us (our agent name or *) in a robots.txt. */
export function robotsRules(txt) {
    const groups = [];
    let cur = null;
    for (const raw of txt.split(/\r?\n/)) {
        const line = raw.replace(/#.*/, '').trim();
        const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
        if (!m)
            continue;
        const k = m[1].toLowerCase(), v = m[2].trim();
        if (k === 'user-agent') {
            if (!cur || cur.rules.length)
                groups.push((cur = { agents: [], rules: [] }));
            cur.agents.push(v.toLowerCase());
        }
        else if (cur && (k === 'disallow' || k === 'allow'))
            cur.rules.push(`${k}:${v}`);
    }
    const mine = groups.filter((g) => g.agents.some((a) => a === SITE.robotsAgent));
    const use = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
    return use.flatMap((g) => g.rules);
}
/** True when robots.txt lets us read this path (longest matching rule wins; Allow wins a tie). */
export function robotsAllow(rules, path) {
    let best = -1, allow = true;
    for (const r of rules) {
        const [k, pat] = [r.slice(0, r.indexOf(':')), r.slice(r.indexOf(':') + 1)];
        if (!pat)
            continue;
        if (globMatch(pat, path) && (pat.length > best || (pat.length === best && k === 'allow'))) {
            best = pat.length;
            allow = k === 'allow';
        }
    }
    return allow;
}
/** robots.txt path patterns: "*" is any run of characters, a final "$" anchors the end. Linear time (no regex). */
export function globMatch(pattern, path) {
    let pat = pattern.slice(0, 500).replace(/\*+/g, '*');
    const anchored = pat.endsWith('$');
    if (anchored)
        pat = pat.slice(0, -1);
    const parts = pat.split('*');
    if (!path.startsWith(parts[0]))
        return false;
    let pos = parts[0].length;
    if (parts.length === 1)
        return anchored ? path.length === pos : true;
    for (let i = 1; i < parts.length - 1; i++) {
        const at = path.indexOf(parts[i], pos);
        if (at < 0)
            return false;
        pos = at + parts[i].length;
    }
    const last = parts[parts.length - 1];
    if (!anchored)
        return path.indexOf(last, pos) >= 0;
    return path.length - last.length >= pos && path.endsWith(last);
}
export async function mayRead(db, url) {
    const u = new URL(url);
    const row = await db.prepare(`SELECT rules FROM radar_robots WHERE host = ? AND fetched_at > datetime('now', '-7 days')`).bind(u.host).first();
    let rules;
    if (row)
        rules = JSON.parse(String(row.rules || '[]'));
    else {
        let failed = false;
        try {
            const r = await getText(`${u.origin}/robots.txt`, 'text/plain', 200_000, 8000);
            // No robots.txt (404) means no rule; a server error means "do not read" for now.
            failed = r.status >= 500;
            rules = failed ? ['disallow:/'] : robotsRules(r.text);
        }
        catch {
            failed = true;
            rules = ['disallow:/'];
        }
        // A failure is kept for an hour only (stored as if fetched 7 days ago less an hour), a real answer for 7 days.
        await db.prepare(`INSERT INTO radar_robots (host, rules, fetched_at) VALUES (?, ?, datetime('now', ?)) ON CONFLICT(host) DO UPDATE SET rules = excluded.rules, fetched_at = excluded.fetched_at`)
            .bind(u.host, JSON.stringify(rules.slice(0, 200)), failed ? '-167 hours' : '+0 seconds').run();
    }
    return robotsAllow(rules, u.pathname + u.search);
}
/** The readable text of an article page: the <article> (or <main>) paragraphs, at most `max` characters. */
export function articleText(html, max = 9000) {
    const clean = html.replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)\b[\s\S]*?<\/\1>/gi, ' ');
    const scope = clean.match(/<article\b[\s\S]*<\/article>/i)?.[0] ?? clean.match(/<main\b[\s\S]*<\/main>/i)?.[0] ?? clean;
    const paras = [...scope.matchAll(/<(p|h2|h3|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => textOf(m[2])).filter((t) => t.length > 40);
    let out = '';
    for (const p of paras) {
        if (out.length + p.length > max)
            break;
        out += p + '\n';
    }
    return out.trim();
}
export async function readArticle(db, url) {
    try {
        if (!(await mayRead(db, url)))
            return { text: '', note: 'robots.txt does not allow reading this page' };
        const r = await getText(url, 'text/html', 300_000, 12000, (next) => mayRead(db, next.href));
        if (!r.text)
            return { text: '', note: `HTTP ${r.status}` };
        const text = articleText(r.text);
        return { text, note: text.length < 400 ? 'Little text on the page (paywall or script-built page)' : 'ok' };
    }
    catch (e) {
        return { text: '', note: String(e).slice(0, 160) };
    }
}
