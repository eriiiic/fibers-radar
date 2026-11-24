// Shared admin kit: the Traffic page (Cloudflare Web Analytics and edge traffic), the same on every site.
// Do not edit a copy of this file in a site's repo: change it in eriiiic/dashboard admin-kit/ and sync it.
//
// Figures come from the Cloudflare GraphQL Analytics API.
//
// Two sources, both optional:
//  - Web Analytics (visitors' browsers, cookieless beacon): visits, page views, pages, referrers, countries, devices.
//    Needs CF_API_TOKEN (Account Analytics: Read) + CF_ACCOUNT_ID. Always narrowed to the site: by CF_WEB_ANALYTICS_SITE_TAG
//    when set, otherwise by the site's hostnames, so other sites of the account never show.
//  - Zone HTTP traffic (Cloudflare edge, every request incl. bots and files): needs CF_ZONE_ID and Zone Analytics: Read.
//
// Cloudflare limits how far back and how wide one query may go (dataset "settings"), so long periods are split
// into windows that are queried in parallel and merged. Answers are cached for a few minutes.


import { barChart } from './charts.js';
import { card, delta, empty, esc, hbar, kpi, n, notice, tbl } from './ui.js';

const API = 'https://api.cloudflare.com/client/v4/graphql';
const DAY = 86_400_000;
const CACHE_SECONDS = 300;

export class CfError extends Error {}

export const cfConfigured = (env) => ({
  token: !!env.CF_API_TOKEN,
  rum: !!(env.CF_API_TOKEN && env.CF_ACCOUNT_ID),
  zone: !!(env.CF_API_TOKEN && env.CF_ZONE_ID),
});

const tag = (s) => String(s ?? '').trim().replace(/[^a-zA-Z0-9]/g, '');
const str = (s) => JSON.stringify(String(s));

async function sha(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Runs one GraphQL query; errors become CfError with Cloudflare's message. Cached for CACHE_SECONDS. */
async function gql(env, query, ttl = CACHE_SECONDS) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = cache ? new Request(`https://cf-analytics.cache/${await sha(env.CF_API_TOKEN + query)}`) : null;
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return hit.json();
  }
  let res;
  try {
    res = await (env.CF_FETCH ?? fetch)(API, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.CF_API_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query }),
    });
  } catch (e) {
    throw new CfError(`Cloudflare API not reachable: ${e.message}`);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new CfError(`Cloudflare API answered HTTP ${res.status}${res.status === 401 || res.status === 403 ? ' (check the API token)' : ''}.`);
  if (body.errors?.length) throw new CfError(body.errors.map((e) => e.message).join(' · '));
  if (cache) await cache.put(key, new Response(JSON.stringify(body.data), { headers: { 'cache-control': `max-age=${ttl}` } })).catch(() => {});
  return body.data;
}

/** Splits [start, end) into windows of at most maxMs, oldest first. */
export function windows(start, end, maxMs) {
  const out = [];
  for (let s = start; s < end; s += maxMs) out.push([s, Math.min(end, s + maxMs)]);
  return out;
}

/** Adds rows {key, count, visits} into a Map. */
function addTo(map, rows, dim) {
  for (const r of rows ?? []) {
    const k = r.dimensions?.[dim] ?? '';
    const cur = map.get(k) ?? { key: k, views: 0, visits: 0 };
    cur.views += r.count ?? 0;
    cur.visits += r.sum?.visits ?? 0;
    map.set(k, cur);
  }
}
const top = (map, size, by = 'views') => [...map.values()].sort((a, b) => b[by] - a[by] || a.key.localeCompare(b.key)).slice(0, size);

const BREAKDOWNS = { paths: 'requestPath', referrers: 'refererHost', countries: 'countryName', devices: 'deviceType', browsers: 'userAgentBrowser', os: 'userAgentOS', hosts: 'requestHost' };

/**
 * Web Analytics for the last `days` days (clamped to what Cloudflare keeps), with totals of the period before.
 * Returns { since, until, clamped, totals, previous, daily: Map(date -> {views, visits}), paths, referrers, ... }.
 */
export async function webAnalytics(env, days, now = Date.now(), hosts = []) {
  const account = tag(env.CF_ACCOUNT_ID);
  const site = tag(env.CF_WEB_ANALYTICS_SITE_TAG);
  const set = await gql(env, `{viewer{accounts(filter:{accountTag:${str(account)}}){settings{rumPageloadEventsAdaptiveGroups{maxDuration notOlderThan}}}}}`, 86_400)
    .then((d) => d?.viewer?.accounts?.[0]?.settings?.rumPageloadEventsAdaptiveGroups)
    .catch((e) => { if (/token|auth|permission|HTTP 40/i.test(e.message)) throw e; return null; });
  const maxMs = Math.max(DAY, (set?.maxDuration || 7 * 86_400) * 1000);
  const oldest = now - (set?.notOlderThan || 182 * 86_400) * 1000 + 60_000;
  const end = now;
  const want = end - days * DAY;
  const start = Math.max(want, oldest);
  const prevStart = Math.max(want - days * DAY, oldest);

  const filter = (a, b) => `{AND:[{datetime_geq:${str(new Date(a).toISOString())}},{datetime_lt:${str(new Date(b).toISOString())}}${site ? `,{siteTag:${str(site)}}` : hosts.length ? `,{requestHost_in:[${hosts.map(str).join(',')}]}` : ''}]}`;
  const acct = (inner) => `{viewer{accounts(filter:{accountTag:${str(account)}}){${inner}}}}`;
  const G = 'rumPageloadEventsAdaptiveGroups';

  const chunk = ([a, b]) => {
    const f = filter(a, b);
    const parts = [`total:${G}(limit:1,filter:${f}){count sum{visits}}`,
      `days:${G}(limit:400,filter:${f},orderBy:[date_ASC]){count sum{visits} dimensions{date}}`,
      ...Object.entries(BREAKDOWNS).map(([alias, dim]) => `${alias}:${G}(limit:${alias === 'paths' ? 100 : 50},filter:${f},orderBy:[count_DESC]){count sum{visits} dimensions{${dim}}}`)];
    return gql(env, acct(parts.join(' '))).then((d) => d?.viewer?.accounts?.[0] ?? {});
  };
  const prevWins = prevStart < start ? windows(prevStart, start, maxMs) : [];
  const prevQuery = prevWins.length
    ? gql(env, acct(prevWins.map((w, i) => `p${i}:${G}(limit:1,filter:${filter(w[0], w[1])}){count sum{visits}}`).join(' '))).then((d) => d?.viewer?.accounts?.[0] ?? {})
    : Promise.resolve(null);
  const [chunks, prev] = await Promise.all([Promise.all(windows(start, end, maxMs).map(chunk)), prevQuery]);

  const totals = { views: 0, visits: 0 };
  const daily = new Map();
  const maps = Object.fromEntries(Object.keys(BREAKDOWNS).map((k) => [k, new Map()]));
  for (const c of chunks) {
    for (const t of c.total ?? []) { totals.views += t.count ?? 0; totals.visits += t.sum?.visits ?? 0; }
    for (const r of c.days ?? []) {
      const d = r.dimensions?.date;
      const cur = daily.get(d) ?? { views: 0, visits: 0 };
      cur.views += r.count ?? 0;
      cur.visits += r.sum?.visits ?? 0;
      daily.set(d, cur);
    }
    for (const [alias, dim] of Object.entries(BREAKDOWNS)) addTo(maps[alias], c[alias], dim);
  }
  let previous = null;
  if (prev) {
    previous = { views: 0, visits: 0, partial: prevStart > want - days * DAY };
    for (const rows of Object.values(prev)) for (const t of rows ?? []) { previous.views += t.count ?? 0; previous.visits += t.sum?.visits ?? 0; }
  }
  return {
    since: new Date(start).toISOString(), until: new Date(end).toISOString(), clamped: start > want, site: !!site,
    totals, previous, daily,
    ...Object.fromEntries(Object.keys(BREAKDOWNS).map((k) => [k, top(maps[k], k === 'paths' ? 25 : 12)])),
  };
}

/**
 * Edge traffic of the zone (all requests, from httpRequests1dGroups) for the last `days` days and the period before.
 * Returns { since, clamped, totals, previous, daily: Map(date -> {requests, pageViews, uniques}), countries }.
 */
export async function zoneTraffic(env, days, now = Date.now()) {
  const zone = tag(env.CF_ZONE_ID);
  const zq = (inner) => `{viewer{zones(filter:{zoneTag:${str(zone)}}){${inner}}}}`;
  const set = await gql(env, zq('settings{httpRequests1dGroups{maxDuration notOlderThan}}'), 86_400)
    .then((d) => d?.viewer?.zones?.[0]?.settings?.httpRequests1dGroups)
    .catch((e) => { if (/token|auth|permission|HTTP 40/i.test(e.message)) throw e; return null; });
  const dateOf = (ms) => new Date(ms).toISOString().slice(0, 10);
  const maxDays = Math.max(1, Math.floor((set?.maxDuration || 31 * 86_400) / 86_400));
  const oldestDay = Math.floor((now - (set?.notOlderThan || 365 * 86_400) * 1000) / DAY) + 1;
  const today = Math.floor(now / DAY);
  const first = Math.max(today - days + 1, oldestDay);
  const prevFirst = Math.max(today - 2 * days + 1, oldestDay);
  const wins = [];
  for (let d = prevFirst; d <= today; d += maxDays) wins.push([d, Math.min(today, d + maxDays - 1)]);
  const q = wins.map(([a, b], i) => `w${i}:httpRequests1dGroups(limit:${maxDays + 1},filter:{date_geq:${str(dateOf(a * DAY))},date_leq:${str(dateOf(b * DAY))}},orderBy:[date_ASC]){dimensions{date} sum{requests pageViews bytes cachedRequests threats countryMap{clientCountryName requests}} uniq{uniques}}`).join(' ');
  const data = await gql(env, zq(q));
  const zoneData = data?.viewer?.zones?.[0] ?? {};
  const totals = { requests: 0, pageViews: 0, bytes: 0, cached: 0, threats: 0, uniques: 0 };
  const previous = { requests: 0, pageViews: 0, uniques: 0, partial: prevFirst > today - 2 * days + 1 };
  const daily = new Map();
  const countries = new Map();
  const firstDate = dateOf(first * DAY);
  let firstData = null;
  for (const rows of Object.values(zoneData)) for (const r of rows ?? []) {
    const d = r.dimensions?.date, s = r.sum ?? {}, u = r.uniq?.uniques ?? 0;
    if (!d) continue;
    if (d < firstDate) { previous.requests += s.requests ?? 0; previous.pageViews += s.pageViews ?? 0; previous.uniques += u; continue; }
    totals.requests += s.requests ?? 0; totals.pageViews += s.pageViews ?? 0; totals.bytes += s.bytes ?? 0;
    totals.cached += s.cachedRequests ?? 0; totals.threats += s.threats ?? 0; totals.uniques += u;
    daily.set(d, { requests: s.requests ?? 0, pageViews: s.pageViews ?? 0, uniques: u });
    if ((s.requests ?? 0) > 0 && (!firstData || d < firstData)) firstData = d;
    for (const c of s.countryMap ?? []) countries.set(c.clientCountryName, (countries.get(c.clientCountryName) ?? 0) + (c.requests ?? 0));
  }
  return {
    since: firstDate, firstData, clamped: first > today - days + 1, totals, previous: prevFirst < first ? previous : null, daily,
    countries: [...countries.entries()].map(([key, requests]) => ({ key, requests })).sort((a, b) => b.requests - a.requests).slice(0, 12),
  };
}

/**
 * Checks the API token itself (valid, active), independent of its permissions.
 * Works for user tokens and account-owned tokens. Returns { ok, status, message }.
 */
export async function verifyToken(env) {
  const f = env.CF_FETCH ?? fetch;
  const urls = ['https://api.cloudflare.com/client/v4/user/tokens/verify'];
  if (/^[a-f0-9]{32}$/i.test(String(env.CF_ACCOUNT_ID ?? '').trim())) urls.push(`https://api.cloudflare.com/client/v4/accounts/${String(env.CF_ACCOUNT_ID).trim()}/tokens/verify`);
  let last = 'Cloudflare did not recognise the token.';
  for (const u of urls) {
    try {
      const r = await f(u, { headers: { authorization: `Bearer ${env.CF_API_TOKEN}` } });
      const b = await r.json().catch(() => null);
      if (r.ok && b?.success && b.result?.status === 'active') return { ok: true, status: 'active' };
      if (b?.result?.status) return { ok: false, status: b.result.status, message: `The token is ${b.result.status}.` };
      if (b?.errors?.length) last = b.errors.map((e) => e.message).join(' · ');
    } catch (e) {
      last = `Cloudflare API not reachable: ${e.message}`;
    }
  }
  return { ok: false, message: last };
}

/** Problems with the IDs that can be spotted without calling Cloudflare. */
export function idProblems(env) {
  const hex = (s) => /^[a-f0-9]{32}$/i.test(String(s ?? '').trim());
  const out = {};
  if (env.CF_ACCOUNT_ID && !hex(env.CF_ACCOUNT_ID)) out.account = 'This is not an account ID: it should be 32 letters and digits (0-9, a-f), with no spaces or URL.';
  if (env.CF_ZONE_ID && !hex(env.CF_ZONE_ID)) out.zone = 'This is not a zone ID: it should be 32 letters and digits (0-9, a-f).';
  if (env.CF_ACCOUNT_ID && env.CF_ZONE_ID && String(env.CF_ACCOUNT_ID).trim() === String(env.CF_ZONE_ID).trim()) out.account = 'CF_ACCOUNT_ID holds the same value as CF_ZONE_ID. The account ID is different: Account home → ⋯ next to the account name → Copy account ID.';
  if (env.CF_WEB_ANALYTICS_SITE_TAG && !hex(env.CF_WEB_ANALYTICS_SITE_TAG)) out.site = 'This does not look like a site tag (32 letters and digits). Copy only the value after siteTag~in= in the address bar.';
  if (env.CF_WEB_ANALYTICS_SITE_TAG && [env.CF_ACCOUNT_ID, env.CF_ZONE_ID].map((x) => String(x ?? '').trim()).includes(String(env.CF_WEB_ANALYTICS_SITE_TAG).trim())) out.site = 'The site tag holds the same value as another ID. Copy the value after siteTag~in= when you open the site in Web Analytics.';
  return out;
}

// ---------------------------------------------------------------------------------------------
// The page

const fmt = (v) => new Intl.NumberFormat('en-GB').format(Math.round(n(v)));
const bytes = (b) => {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, x = n(b);
  while (x >= 1000 && i < u.length - 1) { x /= 1000; i++; }
  return `${x.toFixed(x < 10 && i ? 1 : 0)} ${u[i]}`;
};
let regionNames = null;
const country = (code) => {
  if (!code) return 'Unknown';
  if (code === 'XX' || code === 'T1') return code === 'T1' ? 'Tor' : 'Unknown';
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' });
    return regionNames.of(code.toUpperCase()) || code;
  } catch {
    return code;
  }
};
const dayRange = (sinceIso, untilMs = Date.now()) => {
  const out = [];
  for (let t = Date.parse(sinceIso.slice(0, 10)); t <= untilMs; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
const share = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const vs = (now, before) => (before ? `${delta(now, before)} vs previous` : 'no earlier data');

/** A ranked table: label, page views, visits, bar. */
function ranked(rows, label, o = {}) {
  const max = Math.max(0, ...rows.map((r) => r.views));
  const total = o.total ?? rows.reduce((s, r) => s + r.views, 0);
  return tbl(`<th>${label}</th><th class="num">Views</th><th class="num">Visits</th><th></th>`,
    rows.map((r) => `<tr><td>${o.cell ? o.cell(r.key) : esc(r.key || '–')}</td><td class="num nowrap">${fmt(r.views)} <span class="muted">${share(r.views, total)}</span></td><td class="num">${fmt(r.visits)}</td><td>${hbar(r.views, max, 80)}</td></tr>`).join('') || empty(4, 'Nothing in the period.'));
}

const pathCell = (p) => (p && p.startsWith('/') ? `<a href="${esc(p)}" target="_blank" rel="noopener">${esc(p)}</a>` : esc(p || '–'));
const refCell = (h) => (h ? `<a href="https://${esc(h)}" target="_blank" rel="noopener noreferrer">${esc(h)}</a>` : '<span class="muted">Direct, bookmarks or apps</span>');
const deviceLabel = (d) => esc(({ desktop: 'Desktop', mobile: 'Mobile', tablet: 'Tablet' })[String(d).toLowerCase()] ?? (d || 'Unknown'));

/** Plain-language reading of a Cloudflare error, with what to change. */
function explain(e, source, site) {
  const m = e instanceof CfError ? e.message : 'Unexpected error.';
  if (/not authorized|authentication|permission|forbidden|HTTP 40[13]/i.test(m)) {
    return source === 'zone'
      ? `The token cannot read this zone's analytics. Edit the token (My Profile → API Tokens → ⋯ → Edit): add the permission <i>Zone · Analytics · Read</i>, and under Zone Resources choose <i>Include · Specific zone · ${esc(site.domain)}</i>. Also check that <code>CF_ZONE_ID</code> is the Zone ID from the domain's Overview page.`
      : 'The token cannot read this account\'s analytics. Edit the token (My Profile → API Tokens → ⋯ → Edit): it needs the permission <i>Account · Account Analytics · Read</i> (an <b>Account</b> permission, not a Zone one), and under Account Resources <i>Include · your account</i>. Also check that <code>CF_ACCOUNT_ID</code> is the account ID, not the zone ID.';
  }
  return esc(m);
}

/** Setup checklist. `st` holds what this page load actually found: token check, query results, ID format problems. */
export function trafficSetup(env, site, st = {}) {
  const ids = st.ids ?? {};
  const state = (set, err, ok, optional = false) => (!set ? (optional ? ['', 'Not set.'] : ['bad', 'Not set.']) : err ? ['bad', err] : ok ? ['on', ''] : ['preview', 'Set, not tested yet (needs the other settings).']);
  const row = ([tone, msg], title, text) => `<li><span class="dot ${tone}"></span><div><b>${title}</b>${msg ? `<span class="${tone === 'bad' ? '' : 'muted'}" style="display:block${tone === 'bad' ? ';color:var(--red)' : ''}">${msg}</span>` : ''}<span class="muted">${text}</span></div></li>`;
  const tokenErr = st.token && !st.token.ok ? `Cloudflare rejected the token: ${esc(st.token.message || 'invalid')}. Create it again and paste the full value.` : '';
  const rumErr = st.rum && st.rum !== 'ok' ? explain(st.rum, 'rum', site) : '';
  const zoneErr = st.zone && st.zone !== 'ok' ? explain(st.zone, 'zone', site) : '';
  return `<ul class="checks">
${row(state(!!env.CF_API_TOKEN, tokenErr, st.token?.ok && (st.rum === 'ok' || st.zone === 'ok') ? true : st.token?.ok ? null : false),
    'API token: secret <code>CF_API_TOKEN</code>', `Cloudflare → My Profile → API Tokens → Create Token → Custom token. Permissions: <i>Account · Account Analytics · Read</i> and, for the edge traffic section, <i>Zone · Analytics · Read</i>. Account resources: <i>Include · your account</i>. Zone resources: <i>Include · Specific zone · ${esc(site.domain)}</i>. Read-only: it cannot change anything.`)}
${row(state(!!env.CF_ACCOUNT_ID, ids.account || (!tokenErr && rumErr) || '', st.rum === 'ok'),
    'Account ID: variable <code>CF_ACCOUNT_ID</code> (Web Analytics)', 'Cloudflare dashboard → Account home → the ⋯ menu next to your account name → Copy account ID (also shown on the domain\'s Overview page, right column, under API → Account ID).')}
${row(state(!!env.CF_WEB_ANALYTICS_SITE_TAG, ids.site || '', st.rum === 'ok', true),
    'Web Analytics site: variable <code>CF_WEB_ANALYTICS_SITE_TAG</code> (recommended)', `Analytics &amp; Logs → Web Analytics → the ${esc(site.domain)} site. The site tag is the value after <code>siteTag~in=</code> in the address bar (not the <code>token</code> from the JS snippet). Without it, figures are narrowed to ${esc(site.domain)} by hostname.`)}
${row(state(!!env.CF_ZONE_ID, ids.zone || (!tokenErr && zoneErr) || '', st.zone === 'ok', true),
    'Zone ID: variable <code>CF_ZONE_ID</code> (optional)', `${esc(site.domain)} → Overview → API → Zone ID. Adds requests, bandwidth, cache and blocked threats for every request to the domain (bots included).`)}
</ul>
<p class="muted" style="margin:12px 0 0;font-size:12.5px">Green means this page just read data from Cloudflare with that setting. Add or change them in Workers &amp; Pages → ${esc(site.worker)} → Settings → Variables and secrets (the token as a <b>Secret</b>); ${site.redeploy ? 'they take effect on the next deployment' : 'they take effect without a redeploy'}. The visitor counts also need the Web Analytics beacon on the pages: if ${site.domain} is proxied by Cloudflare, choose <i>Enable automatic setup</i> for the site; otherwise ${site.beacon || 'add the Web Analytics JS snippet to the pages'}.</p>`;
}

/**
 * The Traffic page, the same on every site: returns { title, sub, body } for the site's page().
 * site = { domain: 'example.com', worker: 'Workers & Pages project name', beacon?: 'how to add the beacon when the domain is not
 * proxied', redeploy?: true when variables need a new deployment (Pages projects) }.
 */
export async function trafficBody(env, url, v, site) {
  const c = cfConfigured(env);
  const days = v.days;
  const parts = [];
  const sub = 'Visitors, pages, referrers and countries from Cloudflare';

  if (!c.rum && !c.zone) {
    const body = `<div class="note info">Connect Cloudflare to see traffic here. Four settings, about five minutes, then reload this page.</div>${card('Connect Cloudflare analytics', trafficSetup(env, site), { id: 'setup' })}`;
    return { title: 'Traffic', sub, body };
  }

  const ids = idProblems(env);
  const hosts = [site.domain, `www.${site.domain}`];
  const [rum, zone, token] = await Promise.all([
    c.rum && !ids.account ? webAnalytics(env, days, Date.now(), hosts).catch((e) => ({ error: e })) : null,
    c.zone && !ids.zone ? zoneTraffic(env, days).catch((e) => ({ error: e })) : null,
    c.token ? verifyToken(env) : null,
  ]);
  const status = { ids, token, rum: rum ? ('error' in rum ? rum.error : 'ok') : null, zone: zone ? ('error' in zone ? zone.error : 'ok') : null };
  const errorNote = (src, e, kind) => `<div class="note bad"><b>${src}: could not load.</b> ${explain(e, kind, site)} <span class="muted">Cloudflare said: ${esc(e instanceof CfError ? e.message : 'unexpected error')}.</span></div>`;
  if (ids.account) parts.push(`<div class="note bad"><b>Web Analytics: check <code>CF_ACCOUNT_ID</code>.</b> ${esc(ids.account)}</div>`);
  if (ids.zone) parts.push(`<div class="note bad"><b>Edge traffic: check <code>CF_ZONE_ID</code>.</b> ${esc(ids.zone)}</div>`);

  if (rum && 'error' in rum) parts.push(errorNote('Web Analytics', rum.error, 'rum'));
  else if (rum) {
    const t = rum.totals, p = rum.previous;
    const dates = dayRange(rum.since);
    const chart = barChart(dates, [
      { label: 'Visits', color: 'var(--blue)', values: new Map(dates.map((d) => [d, rum.daily.get(d)?.visits ?? 0])) },
      { label: 'Other page views', color: 'color-mix(in srgb,var(--blue) 35%,var(--card))', values: new Map(dates.map((d) => [d, Math.max(0, (rum.daily.get(d)?.views ?? 0) - (rum.daily.get(d)?.visits ?? 0))])) },
    ], 'Visits and page views per day');
    const topCountry = rum.countries[0];
    const mobile = rum.devices.filter((d) => /mobile|tablet/i.test(d.key)).reduce((s, d) => s + d.views, 0);
    const clampNote = rum.clamped ? `<div class="note info">Cloudflare Web Analytics keeps about six months of data: figures start on ${esc(rum.since.slice(0, 10))}.</div>` : '';
    const noData = !t.views ? `<div class="note warn">No page views recorded in the period. If the site was just added in Web Analytics, data appears within minutes of the first visits. If it stays empty, check that the beacon is on the pages (see <a href="#setup">Setup</a>).</div>` : '';
    parts.push(`${clampNote}${noData}
<div class="grid" style="margin-bottom:18px">
${kpi(`Visits, ${days} days`, fmt(t.visits), vs(t.visits, p?.visits), 'hl')}
${kpi(`Page views, ${days} days`, fmt(t.views), vs(t.views, p?.views), 'hl')}
${kpi('Pages per visit', t.visits ? (t.views / t.visits).toFixed(1) : '–', 'page views ÷ visits')}
${kpi('Top country', topCountry ? esc(country(topCountry.key)) : '–', topCountry ? `${share(topCountry.views, t.views)} of page views` : '')}
${kpi('Mobile and tablet', share(mobile, t.views), 'of page views')}
</div>
${card('Visits and page views per day', chart, { sub: `Since ${esc(rum.since.slice(0, 10))} · bar height = page views, dark part = visits (sessions that came from another site or typed the address) · source: Cloudflare Web Analytics${rum.site ? '' : `, ${esc(site.domain)} only (by hostname)`}` })}
<div class="cols">
${card('Top pages', ranked(rum.paths, 'Page', { cell: pathCell, total: t.views }), { flush: true, sub: `Last ${days} days` })}
${card('Referrers', ranked(rum.referrers.filter((r) => !isOwnHost(r.key, url, site)), 'Came from', { cell: refCell, total: t.views }), { flush: true, sub: 'Sites that sent visitors (own pages excluded)' })}
</div>
<div class="cols">
${card('Countries', ranked(rum.countries, 'Country', { cell: (k) => esc(country(k)), total: t.views }), { flush: true })}
${card('Devices', ranked(rum.devices, 'Device', { cell: deviceLabel, total: t.views }), { flush: true })}
</div>
<div class="cols">
${card('Browsers', ranked(rum.browsers, 'Browser', { total: t.views }), { flush: true })}
${card('Operating systems', ranked(rum.os, 'System', { total: t.views }), { flush: true })}
</div>
${rum.hosts.length > 1 ? card('Hostnames', ranked(rum.hosts, 'Host', { total: t.views }), { flush: true, sub: rum.site ? 'Preview and workers.dev addresses show here separately from the main domain' : `${esc(site.domain)} and www only` }) : ''}`);
  } else if (!ids.account) {
    parts.push(`<div class="note info">Visitor figures (visits, pages, referrers, devices) need Cloudflare Web Analytics: add the variable <code>CF_ACCOUNT_ID</code>. See <a href="#setup">Setup</a>.</div>`);
  }

  if (zone && 'error' in zone) parts.push(errorNote('Edge traffic', zone.error, 'zone'));
  else if (zone) {
    const t = zone.totals, p = zone.previous;
    const late = zone.firstData && zone.firstData > zone.since;
    const dates = dayRange(late ? zone.firstData : zone.since);
    const label = late ? `since ${zone.firstData.slice(5)}` : `${days} days`;
    const cmax = Math.max(0, ...zone.countries.map((r) => r.requests));
    parts.push(`<h3>All requests at the Cloudflare edge</h3>
<p class="muted" style="margin:-6px 0 12px">Every request to ${site.domain}, including bots, crawlers, images and downloads, so it is always higher than the visitor figures. Same source as Cloudflare → ${site.domain} → Analytics &amp; Logs → HTTP Traffic, counted in whole UTC days (today is a partial day). Requests to the workers.dev address are not part of the zone and are not counted.</p>
${late ? `<div class="note info">Cloudflare has edge data for this zone only since <b>${esc(zone.firstData)}</b> (when the domain started going through Cloudflare), so there is nothing earlier to show or compare.</div>` : ''}
${!zone.firstData ? '<div class="note warn">No requests recorded for this zone in the period.</div>' : ''}
<div class="grid" style="margin-bottom:18px">
${kpi(`Requests, ${label}`, fmt(t.requests), p && !late ? vs(t.requests, p.requests) : 'no earlier data')}
${kpi('Unique visitors', fmt(t.uniques), dates.length > 1 ? 'daily unique IPs, added up' : 'unique IPs')}
${kpi(`HTML page views, ${label}`, fmt(t.pageViews), p && !late ? vs(t.pageViews, p.pageViews) : 'no earlier data')}
${kpi('Served from cache', share(t.cached, t.requests), `${bytes(t.bytes)} transferred`)}
${kpi('Threats blocked', fmt(t.threats), 'by Cloudflare security')}
</div>
${card('Requests per day', barChart(dates, [
    { label: 'HTML page views', color: 'var(--green)', values: new Map(dates.map((d) => [d, zone.daily.get(d)?.pageViews ?? 0])) },
    { label: 'Other requests', color: 'color-mix(in srgb,var(--green) 35%,var(--card))', values: new Map(dates.map((d) => [d, Math.max(0, (zone.daily.get(d)?.requests ?? 0) - (zone.daily.get(d)?.pageViews ?? 0))])) },
  ], 'Requests per day'), { sub: `Since ${esc(dates[0])}${zone.clamped && !late ? ' (oldest data Cloudflare keeps for this plan)' : ''} · UTC days · source: zone HTTP analytics` })}
${card('Requests by country', tbl('<th>Country</th><th class="num">Requests</th><th></th>', zone.countries.map((r) => `<tr><td>${esc(country(r.key))}</td><td class="num nowrap">${fmt(r.requests)} <span class="muted">${share(r.requests, t.requests)}</span></td><td>${hbar(r.requests, cmax, 80)}</td></tr>`).join('') || empty(3, 'Nothing in the period.')), { flush: true })}`);
  }

  parts.push(card('Setup', trafficSetup(env, site, status), { id: 'setup', sub: 'Checked live against Cloudflare on every page load' }));
  return { title: 'Traffic', sub, body: `${notice(url.searchParams.get('msg'))}${parts.join('\n')}` };
}

function isOwnHost(host, url, site) {
  if (!host) return false;
  const own = new Set([url.host, site.domain, `www.${site.domain}`]);
  return own.has(host) || host.endsWith('.workers.dev');
}
