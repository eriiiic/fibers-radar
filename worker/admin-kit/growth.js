// The growth engine's side in each site (SEO and GEO, run from the dashboard, docs/growth-agent/ there).
//
// Each site describes itself once in a profile (its own growth/profile.js) and answers GET /admin/growth.json with
// it. The dashboard reads it to know each page's type, what it may suggest changing, and the site's money pages.
//
//   growthProfile(p)          checks a profile and fills in the defaults; the never-edit types stay never-edit
//   pageType(profile, path)   the type of a page from its path: { type, edit, money }
//   growthResponse(profile)   the answer of /admin/growth.json
//   readGrowth(json)          the dashboard's reading of that answer (throws on another version)
//   indexNowKey(url, profile) the IndexNow key file (/<key>.txt), or null for any other path
//   personLd(author)          JSON-LD Person for the author (B3: Eric Delattre), to put in articles' "author"
//
// Edit levels, from least to most: never, title (title and meta description only), meta (plus headings, links and
// structured data), content (the text too). Pricing, legal, checkout and admin pages are always "never" (decision B4).

export const EDIT_LEVELS = ['never', 'title', 'meta', 'content'];
export const NEVER_EDIT = ['pricing', 'legal', 'checkout', 'admin'];
export const AUTHOR = { name: 'Eric Delattre', url: '', jobTitle: '', sameAs: [] };

const str = (x) => (x == null ? '' : String(x));

/**
 * profile = { site, author?: { name, url, jobTitle, sameAs[] }, indexNowKey?, money?: [type], types: [{ type, match, edit, label? }] }
 * `match` is a regular expression on the path (e.g. '^/radar'); the first type that matches wins, so put the narrow
 * ones first. A path no type matches is { type: 'other', edit: 'never' }.
 */
export function growthProfile(p = {}) {
  const types = (Array.isArray(p.types) ? p.types : []).map((t) => {
    const type = str(t.type).toLowerCase();
    const edit = NEVER_EDIT.includes(type) ? 'never' : EDIT_LEVELS.includes(t.edit) ? t.edit : 'never';
    new RegExp(str(t.match)); // throws on a bad pattern, so a site's tests catch it
    return { type, match: str(t.match), edit, label: str(t.label || type) };
  }).filter((t) => t.type && t.match);
  const key = str(p.indexNowKey);
  if (key && !/^[a-zA-Z0-9-]{8,128}$/.test(key)) throw new Error('indexNowKey: 8 to 128 letters, digits or dashes');
  const a = { ...AUTHOR, ...(p.author ?? {}) };
  return {
    site: str(p.site), indexNowKey: key, types,
    money: (Array.isArray(p.money) ? p.money : []).map((m) => str(m).toLowerCase()),
    author: { name: str(a.name), url: str(a.url), jobTitle: str(a.jobTitle), sameAs: (Array.isArray(a.sameAs) ? a.sameAs : []).map(str).filter(Boolean) },
  };
}

/** The type of a page from its path (or full address). */
export function pageType(profile, path) {
  let p = str(path);
  try { if (/^https?:/.test(p)) p = new URL(p).pathname; } catch { /* keep */ }
  const t = profile.types.find((x) => new RegExp(x.match).test(p));
  if (!t) return { type: 'other', edit: 'never', money: false };
  return { type: t.type, edit: t.edit, money: profile.money.includes(t.type) };
}

/** The answer of GET /admin/growth.json. */
export const growthResponse = (profile) => new Response(JSON.stringify({ v: 1, ...growthProfile(profile) }), {
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
});

/** The dashboard's reading of /admin/growth.json. Throws on anything that is not version 1. */
export function readGrowth(json) {
  if (!json || typeof json !== 'object' || json.v !== 1) throw new Error('Unexpected growth format');
  return growthProfile(json);
}

/** GET /<key>.txt answers the key (IndexNow proves the site owns the key this way); null for any other path. */
export function indexNowKey(url, profile) {
  const key = profile?.indexNowKey;
  if (!key || new URL(url).pathname !== `/${key}.txt`) return null;
  return new Response(key, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' } });
}

/** JSON-LD Person for an article's "author" (and the about page). */
export function personLd(author = AUTHOR) {
  const a = { ...AUTHOR, ...author };
  const out = { '@type': 'Person', name: a.name };
  if (a.url) out.url = a.url;
  if (a.jobTitle) out.jobTitle = a.jobTitle;
  if (a.sameAs?.length) out.sameAs = a.sameAs;
  return out;
}
