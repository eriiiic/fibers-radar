// The quarterly results agent: keeps the results block of every listed company up to date, on Cloudflare only.
//
//   Figures   The company's quarterly income statement on stockanalysis.com (the address kept in its results sources),
//             read as an HTML table, no AI. Quarters are mapped to calendar quarters by their period end.
//   Release   The company's own results release or a press report of it: first the company's investor page (ir_url)
//             and the results link on it, read by page-reader.js (plain fetch, else Cloudflare's browser; a PDF
//             through Workers AI toMarkdown); else a radar item that names the company and its results; else Bing
//             News (RSS, no key). robots.txt is honoured for every page.
//   Writing   One Workers AI call turns the figures and the release into the headline, recap, outlook and radar links.
//             Any sentence with a number that is not in the figures or the release is dropped. Without budget or
//             release the block is written from the figures alone and shows as "Figures only".
//   Schedule  On the days set (by default the days the Fibers radar does not scout), a few companies a day, inside
//             the radar's daily neuron cap, so that the spending is spread over the month. A company is due when its
//             latest block is older than the last calendar quarter that should be reported by now.
//   Output    A proposal of kind "results" (co_proposals), published at once or after approval, and undoable.
import { BudgetError, callModel } from '../admin-kit/radar-ai.js';
import { num as setting, radarSettings } from '../admin-kit/radar-db.js';
import { articleText, fetchFeed, getText, mayRead, textOf } from '../admin-kit/radar-feeds.js';
import { listCompanies } from './db.js';
import { matcher } from './refresh.js';
import { cleanResult, ensureResults, order, resultsFor } from './results.js';
import { looksEmpty, periodWords, readPage, releaseLinks } from './page-reader.js';

export const AGENT_DEFAULTS = { co_res_agent: 'on', co_res_days: '0,1,3,5', co_res_per_day: '2', co_res_auto: 'on', co_res_lag: '35' };
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAY_NAMES = DAY;
const LOG = `CREATE TABLE IF NOT EXISTS co_results_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (datetime('now')), company TEXT,
  period TEXT, outcome TEXT NOT NULL, note TEXT)`;
// How long a company waits before it is tried again, by the outcome of the last try (days).
const WAIT = { written: 20, figures: 20, nothing: 10, source: 7, error: 3, budget: 0 };

let ready = new WeakSet();
async function ensure(db) {
  if (ready.has(db)) return;
  await ensureResults(db);
  await db.prepare(LOG).run();
  ready.add(db);
}
/** Tests only. */
export const forgetAgent = () => { ready = new WeakSet(); };

const days = (s) => String(s ?? '').split(/[\s,]+/).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
export async function agentSettings(db) {
  const rows = (await db.prepare(`SELECT key, value FROM radar_settings WHERE key LIKE 'co_res_%'`).all()).results;
  const s = { ...AGENT_DEFAULTS, ...Object.fromEntries(rows.filter((r) => r.value !== null && r.value !== '').map((r) => [r.key, r.value])) };
  const rs = await radarSettings(db);
  const radarDays = days(rs.work_days ?? '');
  // Not set: the days the radar does not scout, so that the two never share a day's neurons.
  const set = rows.some((r) => r.key === 'co_res_days' && r.value);
  const mine = set ? days(s.co_res_days) : radarDays.length && radarDays.length < 7 ? [0, 1, 2, 3, 4, 5, 6].filter((d) => !radarDays.includes(d)) : days(AGENT_DEFAULTS.co_res_days);
  return { ...s, on: s.co_res_agent !== 'off', auto: s.co_res_auto !== 'off', days: mine, perDay: Math.min(6, Math.max(1, Number(s.co_res_per_day) || 2)),
    lag: Math.min(90, Math.max(10, Number(s.co_res_lag) || 35)), radarDays, budget: setting(rs, 'daily_neurons') };
}

/** The last calendar quarter that companies should have reported by `now`, given a lag after the quarter end. */
export function expectedQuarter(now = new Date(), lag = 35) {
  const t = new Date(now.getTime() - lag * 864e5);
  const q = Math.floor(t.getUTCMonth() / 3); // the quarter that t is in has not ended; the one before has
  return q === 0 ? `Q4 ${t.getUTCFullYear() - 1}` : `Q${q} ${t.getUTCFullYear()}`;
}
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
/**
 * The period end date in a "Period Ending" cell, as YYYY-MM-DD, or null. stockanalysis.com puts a short and a long
 * form in one cell ("Jun '26 Jun 30, 2026"), so the long form is looked for first; the cell is never handed to
 * Date() whole, which reads such a string as a wrong year.
 */
export function endDate(cell) {
  const s = String(cell ?? '');
  let y, m, d;
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(s);
  const long = [...s.matchAll(/\b([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})\b/g)].at(-1);
  const short = /\b([A-Za-z]{3})[a-z]*\.? '(\d{2})\b/.exec(s);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])];
  else if (long && MON[long[1].toLowerCase()] !== undefined) [y, m, d] = [Number(long[3]), MON[long[1].toLowerCase()], Number(long[2])];
  else if (short && MON[short[1].toLowerCase()] !== undefined) { y = 2000 + Number(short[2]); m = MON[short[1].toLowerCase()]; d = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); }
  else return null;
  if (y < 1990 || y > 2100 || m < 0 || m > 11 || d < 1 || d > 31) return null;
  return new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
}
/** Calendar quarter (or half, with half = true) of a period end date ("2026-09-30", "Sep 30, 2026", "Sep '26"). */
export function calQuarter(end, half = false) {
  const iso = endDate(end);
  if (!iso) return null;
  const m = Number(iso.slice(5, 7)) - 1, y = iso.slice(0, 4);
  return half ? `H${m < 6 ? 1 : 2} ${y}` : `Q${Math.floor(m / 3) + 1} ${y}`;
}

// ---- Figures: stockanalysis.com ------------------------------------------------------------------------------------

const cells = (tr) => [...tr.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => textOf(m[1]).replace(/\s+/g, ' ').trim());
const value = (s) => { const t = String(s ?? '').replace(/,/g, '').replace(/^\((.*)\)$/, '-$1').trim(); return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
const ROWS = { revenue: /^(total )?revenues?$|^operating revenue$|^net sales$/i, gross: /^gross profit$/i, op: /^operating income$/i, net: /^net income$/i, ebitda: /^ebitda$/i };
/**
 * The quarterly income statement table of a stockanalysis.com page: unit, currency, and per calendar quarter
 * (oldest first) the revenue, gross profit, operating income, net income and EBITDA. Null when no table is found.
 */
export function parseStatement(html, now = Date.now()) {
  const table = [...String(html).matchAll(/<table\b[\s\S]*?<\/table>/gi)].map((m) => m[0]).find((t) => /revenue/i.test(t) && /(period ending|fiscal quarter|Q[1-4] \d{4})/i.test(t));
  if (!table) return null;
  const rows = [...table.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map((m) => cells(m[0])).filter((r) => r.length > 2);
  if (!rows.length) return null;
  const ending = rows.find((r) => /^period ending$/i.test(r[0])) ?? null;
  const head = rows[0];
  // Companies that report twice a year show H1 and H2 columns: label them as calendar halves.
  const half = head.slice(1).filter((h) => /^H[12] \d{4}$/.test(h)).length > head.slice(1).filter((h) => /^Q[1-4] \d{4}$/.test(h)).length;
  // A period that ends well after today is a misread date, never a real column.
  const latest = now + 92 * 864e5;
  const cols = [];
  for (let i = 1; i < head.length; i++) {
    const end = endDate(ending?.[i] ?? '') ?? '';
    const q = (end && calQuarter(end, half)) || (/^[QH][1-4] \d{4}$/.test(head[i]) ? head[i] : null);
    if (!q || /ttm|current/i.test(head[i])) continue;
    if (end && Date.parse(`${end}T00:00:00Z`) > latest) continue;
    if (!end && order(q) > order(calQuarter(new Date(latest).toISOString().slice(0, 10), half))) continue;
    cols.push({ i, q, end });
  }
  if (!cols.length) return null;
  const pick = (re) => rows.find((r) => re.test(r[0]));
  const series = Object.fromEntries(Object.entries(ROWS).map(([k, re]) => { const r = pick(re); return [k, cols.map((c) => (r ? value(r[c.i]) : null))]; }));
  const text = textOf(String(html).slice(0, 400000));
  const u = /(?:financials|figures) (?:are )?in (thousands|millions|billions) ([A-Z]{3})/i.exec(text);
  const scale = (u?.[1] ?? 'millions').toLowerCase();
  // Newest first on the page: keep one column per calendar quarter, oldest first.
  const seen = new Set();
  const keep = [];
  cols.forEach((c, n) => { if (!seen.has(c.q)) { seen.add(c.q); keep.push(n); } });
  keep.sort((a, b) => order(cols[a].q) - order(cols[b].q));
  return {
    currency: u?.[2]?.toUpperCase() ?? '',
    scale,
    half,
    quarters: keep.map((n) => cols[n].q),
    ends: keep.map((n) => cols[n].end),
    ...Object.fromEntries(Object.keys(ROWS).map((k) => [k, keep.map((n) => series[k][n])])),
  };
}

const r1 = (v) => (v === null ? null : Math.round(v * 10) / 10);
const pct = (a, b) => (a === null || b === null || !b ? null : r1((a / b) * 100));
/** Charts and a plain recap from parsed figures: the last 7 quarters of revenue and the margins. */
export function figuresBlock(f) {
  const n = f.quarters.length, from = Math.max(0, n - 7);
  const big = Math.max(...f.revenue.filter((v) => v !== null).map(Math.abs), 0);
  // Show large figures in billions: 12,345 millions reads better as 12.3 bn.
  const inBn = f.scale === 'millions' && big >= 10000;
  const unit = `${f.currency ? `${f.currency} ` : ''}${inBn ? 'bn' : f.scale === 'thousands' ? 'k' : f.scale === 'billions' ? 'bn' : 'm'}`;
  const sc = (v) => (v === null ? null : inBn ? r1(v / 1000) : r1(v));
  const ps = f.quarters.slice(from);
  const rev = f.revenue.slice(from).map(sc);
  const step = f.half ? 2 : 4, last = ps.length - 1, yoy = last >= step ? last - step : -1;
  const change = yoy >= 0 && rev[last] !== null && rev[yoy] ? (rev[last] / rev[yoy] - 1) * 100 : null;
  const charts = [{ type: 'bars', title: 'Revenue', unit, periods: ps, series: [{ name: 'Revenue', values: rev }],
    ...(change !== null ? { change: { from: ps[yoy], to: ps[last], label: `${change >= 0 ? '+' : ''}${r1(change)}%` } } : {}) }];
  const margins = [['Gross margin', 'gross'], ['Operating margin', 'op'], ['EBITDA margin', 'ebitda']]
    .map(([name, k]) => ({ name, values: ps.map((_, i) => pct(f[k][from + i], f.revenue[from + i])) })).filter((s) => s.values.some((v) => v !== null));
  if (margins.length) charts.push({ type: 'lines', title: margins.map((m) => m.name.replace(' margin', '').toLowerCase()).join(', ').replace(/^./, (c) => c.toUpperCase()) + ' margin', unit: '%', periods: ps, series: margins });
  const opm = margins.find((m) => m.name === 'Operating margin')?.values;
  const figs = { period: ps[last], unit, revenue: rev[last], revenueYoY: change === null ? null : r1(change), revenueYearAgo: yoy >= 0 ? rev[yoy] : null,
    operatingMargin: opm?.[last] ?? null, operatingMarginYearAgo: yoy >= 0 ? opm?.[yoy] ?? null : null, operatingMarginQuarterAgo: last >= 1 ? opm?.[last - 1] ?? null : null,
    currency: f.currency ?? '', netIncome: sc(f.net[from + last]) };
  return { charts, figs };
}

// ---- Release: the investor page, radar items, then Bing News ------------------------------------------------------------------------

const RESULT_WORDS = /\b(results?|quarter|quarterly|Q[1-4]|nine[- ]month|half[- ]year|interim|earnings|profit|net sales|revenue)\b/i;
/**
 * Titles of pages that are about results without being them: call dates, previews, analyst notes before the release.
 * An earnings note checks that its source is the release itself and dated after the period; so does the agent.
 */
export const NOT_RESULTS = /\b(conference call|webcast|to (announce|report|release|host)|will (announce|report|release|host)|(results|earnings) (date|calendar)|date (of|for) (its )?(results|earnings)|preview|ahead of|before (its |the )?(results|earnings|figures)|what to expect|expected to (report|post)|scheduled|to watch|could|may report|estimates? for)\b/i;
const unwrapBing = (u) => { try { const x = new URL(u); return x.hostname.endsWith('bing.com') && x.searchParams.get('url') ? x.searchParams.get('url') : u; } catch { return u; } };
/** Candidate pages about the company's latest results, newest first. */
export async function findRelease(db, c, since) {
  const re = matcher(c.name);
  const out = [];
  const items = (await db.prepare(`SELECT url, title, published_at FROM radar_items WHERE COALESCE(published_at, collected_at) >= ? ORDER BY COALESCE(published_at, collected_at) DESC LIMIT 400`).bind(since).all().catch(() => ({ results: [] }))).results;
  for (const it of items) if (re?.test(it.title) && RESULT_WORDS.test(it.title) && !NOT_RESULTS.test(it.title)) out.push({ url: it.url, title: it.title, from: 'radar' });
  if (out.length < 2) {
    const q = `"${c.name.replace(/\s*\(.*\)$/, '')}" results quarter`;
    const feed = await fetchFeed(`https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss`);
    for (const it of feed.items ?? []) {
      if (it.published && it.published < since) continue;
      if (re && !re.test(it.title)) continue;
      if (!RESULT_WORDS.test(it.title) || NOT_RESULTS.test(it.title)) continue;
      out.push({ url: unwrapBing(it.url), title: it.title, from: 'news' });
    }
  }
  return out.slice(0, 4);
}

/**
 * The release from the company's investor page (its ir_url): the best results link on it for the period, read as
 * text (a PDF too), else the page itself when it carries the period's results text (Michelin puts the release there).
 */
export async function fromInvestorPage(env, c, qEnd) {
  const db = env.DB;
  if (!(await mayRead(db, c.ir_url).catch(() => false))) return { release: null, note: 'investor page: robots.txt does not allow it' };
  const ir = await readPage(env, c.ir_url);
  if (looksEmpty(ir.text, ir.status)) return { release: null, note: `investor page unread (${ir.error || `HTTP ${ir.status}`})` };
  for (const l of releaseLinks(ir.links, qEnd, RESULT_WORDS, NOT_RESULTS)) {
    if (!(await mayRead(db, l.href).catch(() => false))) continue;
    const r = await readPage(env, l.href);
    if ((r.text ?? '').length >= 500) return { release: { url: r.url || l.href, title: l.text || `${c.name} results release`, from: 'company', via: r.via, text: excerpt(r.text, qEnd) }, note: '' };
  }
  const p = periodWords(qEnd);
  if (p && p.period.test(ir.text) && RESULT_WORDS.test(ir.text) && ir.text.length >= 1500) {
    return { release: { url: ir.url || c.ir_url, title: `${c.name} investor page`, from: 'company', via: ir.via, text: excerpt(ir.text, qEnd) }, note: '' };
  }
  return { release: null, note: `investor page read (${ir.via}), no release for the period on it` };
}
/** At most 8,000 characters of a page, from a little before the first mention of the period. */
export function excerpt(text, qEnd, max = 8000) {
  const t = String(text ?? '');
  const p = periodWords(qEnd);
  const at = p ? t.search(p.period) : -1;
  const from = at > 600 ? at - 600 : 0;
  return t.slice(from, from + max);
}

// ---- Writing -----------------------------------------------------------------------------------------------------

/** Currencies of countries reporting under hyperinflation accounting (IAS 29): Turkey, Argentina. */
export const HYPER = /^(TRY|ARS)$/;

export const AGENT_PROMPT = `You write the quarterly results block of one company on a dashboard about the customers and competitors of a polyester fibres business (tyre cord, airbag and seatbelt yarn; apparel and home textile fibre; hygiene nonwovens fibre). You are given the figures of its latest quarters, what the block of the period before said about the outlook and what to watch, and, when found, the text of a page that may be its results release or a press report of it.
First check the page (source):
- source: "results" only when the page reports the figures of the period given, after it ended. "preview" when it is written before the results (expectations, analysts' estimates). "announcement" when it only gives a date for the results or a call. Otherwise "other". When it is not "results", write from the figures alone: no outlook, no delivery, and nothing taken from the page.
Then write, the way an analyst writes a results note (lead with the conclusion, quantify everything, explain why):
- headline: the verdict of the quarter and its main driver, one sentence of at most 35 words, with at least one figure. Say what offset what when two things pulled in opposite directions. Never "strong", "solid" or "robust" without the figure that shows it.
- recap: 3 to 5 items, each with lead (a short phrase with the key figure) and text (one or two sentences): the figure, its comparison (a year before, the quarter before), why it moved, and whether the driver is one-off (a gain, a disposal, a restructuring charge, a stock revaluation) or lasting.
- outlook: 1 to 3 items with lead and text: what management says about the coming quarters, with guidance figures exactly as printed and whether they were raised, kept or cut. If the page gives no outlook, return an empty list.
- delivery: against what the block of the period before said about the outlook: call "ahead", "in-line" or "behind", and one sentence naming what was expected and what came. call "none" when no earlier outlook is given or the page does not settle it.
- watch: 1 to 3 items with lead and text: what to check when the next period is reported, taken from the outlook or the risks named on the page.
- published: the release date as YYYY-MM-DD if the page gives it, else "".
- trends: 1 to 3 items with slug (one of the radar trends listed), stance (supports or challenges) and why (one sentence on how this quarter bears on the trend).
- readacross: what this quarter means for the fibres business, one sentence of at most 40 words: price pressure or room to pass costs through, volume, stock that could be discounted, capacity or plants moving to another country. tone: positive, neutral or negative for us.
How analysts read a quarter (follow this):
- Lead with the segment that matters to a fibre supplier when the release gives segments (tyre cord, technical textiles, fibres and textiles, nonwovens, hygiene), not only the group.
- Compare the margin with the quarter before as well as the year before, on the company's own metric (adjusted EBITDA, segment EBIT), and name that metric. Say whether a figure is reported or adjusted.
- Separate volume from price and mix, and say when currency moves flatter or hide growth (local currency against US dollars).
- Name inventory building into a weak quarter, price increases being negotiated or lagging costs, and new capacity with its country and tonnes.
- Say whether a move is the company's own or shared by the industry when the page says so.
Plain English, full sentences, no dashes as punctuation. Use only the figures and text given; never invent or convert a figure. No advice on shares, no ratings and no price targets. Reply with JSON only.`;
const item = { type: 'object', additionalProperties: false, required: ['lead', 'text'], properties: { lead: { type: 'string' }, text: { type: 'string' } } };
export const SCHEMA = { type: 'object', additionalProperties: false, required: ['source', 'headline', 'recap', 'outlook', 'delivery', 'watch', 'published', 'trends', 'readacross'], properties: {
  source: { type: 'string', enum: ['results', 'preview', 'announcement', 'other'] },
  delivery: { type: 'object', additionalProperties: false, required: ['call', 'text'], properties: { call: { type: 'string', enum: ['ahead', 'in-line', 'behind', 'none'] }, text: { type: 'string' } } },
  watch: { type: 'array', items: item },
  headline: { type: 'string' }, readacross: { type: 'object', additionalProperties: false, required: ['tone', 'text'], properties: { tone: { type: 'string', enum: ['positive', 'neutral', 'negative'] }, text: { type: 'string' } } }, recap: { type: 'array', items: item }, outlook: { type: 'array', items: item }, published: { type: 'string' },
  trends: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['slug', 'stance', 'why'], properties: { slug: { type: 'string' }, stance: { type: 'string', enum: ['supports', 'challenges'] }, why: { type: 'string' } } } } } };

/** Numbers written in a sentence (at least two characters, commas removed). */
const numbers = (s) => [...String(s).matchAll(/\d[\d,.]*\d/g)].map((m) => m[0].replace(/,/g, '').replace(/\.0+$/, ''));
/** Keeps a sentence only when each of its numbers is found in the material given to the model. */
export const grounded = (text, corpus) => numbers(text).every((n) => corpus.includes(n) || corpus.includes(String(Number(n))) || /^20\d\d$/.test(n));
const corpusOf = (...parts) => ` ${parts.join(' ').replace(/,/g, '')} `;

const VAGUE = /\b(strong|stronger|solid|robust|healthy|significant(ly)?|challenging|resilient|weak|weaker|softer|good|decent)\b/i;
const hasFigure = (t) => /\d/.test(String(t ?? ''));
/**
 * The checks an earnings note passes before it goes out, on the parts a model wrote: the headline carries a figure,
 * no judgement word stands without the figure behind it, each result has a comparison, a release read gives an
 * outlook, and the quarter is read for us. Returns the issues found, in plain words.
 */
export function lint(b, readRelease = false) {
  const out = [];
  if (!hasFigure(b.headline)) out.push('headline without a figure');
  const vague = [b.headline, ...(b.recap ?? []).map((x) => `${x.lead} ${x.text}`)].filter((t) => VAGUE.test(t) && !hasFigure(t)).length;
  if (vague) out.push(`${vague} judgement word${vague > 1 ? 's' : ''} without a figure`);
  const flat = (b.recap ?? []).filter((x) => !/(%|\bagainst\b|\bfrom\b|\bon a year\b|\byear (before|earlier|ago)\b|\bquarter (before|earlier)\b|\bvs\b)/i.test(`${x.lead} ${x.text}`)).length;
  if (flat) out.push(`${flat} result${flat > 1 ? 's' : ''} without a comparison`);
  if (readRelease && !(b.outlook ?? []).length) out.push('release read but no outlook');
  if (readRelease && !b.readacross) out.push('no reading for us');
  return out;
}

const fmtN = (v) => (v === null || v === undefined ? '' : Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-US') : String(v));
/** The block from figures alone: used without budget, without a release, or when the model fails. */
function plainText(figs) {
  const rec = [];
  if (figs.revenue !== null) rec.push({ lead: `Revenue ${figs.unit} ${fmtN(figs.revenue)}`, text: `Revenue in ${figs.period} was ${figs.unit} ${fmtN(figs.revenue)}${figs.revenueYoY !== null ? `, ${figs.revenueYoY >= 0 ? 'up' : 'down'} ${Math.abs(figs.revenueYoY)}% on a year earlier` : ''}.` });
  if (figs.operatingMargin !== null) rec.push({ lead: `Operating margin ${figs.operatingMargin}%`, text: `The operating margin was ${figs.operatingMargin}%${figs.operatingMarginYearAgo !== null ? `, against ${figs.operatingMarginYearAgo}% a year earlier` : ''}.` });
  if (figs.netIncome !== null) rec.push({ lead: `Net income ${figs.unit} ${fmtN(figs.netIncome)}`, text: `Net income was ${figs.unit} ${fmtN(figs.netIncome)} in the quarter.` });
  const head = figs.revenue !== null ? `${figs.period} revenue ${figs.revenueYoY === null ? 'was' : figs.revenueYoY >= 0 ? `rose ${figs.revenueYoY}% to` : `fell ${Math.abs(figs.revenueYoY)}% to`} ${figs.unit} ${fmtN(figs.revenue)}${figs.operatingMargin !== null ? `, with an operating margin of ${figs.operatingMargin}%` : ''}.` : `${figs.period} figures are in; the company's commentary was not read yet.`;
  return { headline: head, recap: rec };
}

/** What the block of the period before said about the outlook and what to watch, as plain lines, or "". */
export function priorText(b) {
  if (!b) return '';
  const line = (x) => `- ${x.lead}${x.text ? `: ${x.text}` : ''}`;
  const parts = [];
  if (b.outlook?.length) parts.push(`Outlook:\n${b.outlook.map(line).join('\n')}`);
  if (b.watch?.length) parts.push(`To watch:\n${b.watch.map(line).join('\n')}`);
  return parts.join('\n');
}

async function trendsList(db) {
  return (await db.prepare(`SELECT slug, name FROM radar_trends WHERE status = 'live' ORDER BY name`).all().catch(() => ({ results: [] }))).results;
}
const log = (db, c, period, outcome, note) => db.prepare(`INSERT INTO co_results_log (company, period, outcome, note) VALUES (?, ?, ?, ?)`).bind(c, period ?? null, outcome, String(note ?? '').slice(0, 300)).run();

const saUrl = (r) => (r?.sources ?? []).map((s) => s.url).find((u) => /stockanalysis\.com\/.+income-statement/i.test(u ?? '') || /stockanalysis\.com\/stocks\/[^/]+\/financials/i.test(u ?? ''));
/** The quarterly income statement page: the overview page (/financials/) folds labels together, so go to the statement. */
export const quarterly = (u) => { const x = new URL(u); if (/\/financials\/?$/.test(x.pathname)) x.pathname = x.pathname.replace(/\/?$/, '/income-statement/'); x.searchParams.set('p', 'quarterly'); return x.href; };

/** The listed companies, their latest block, its figures page, and when each is due. Most overdue first. */
export async function agentQueue(db, s, now = new Date()) {
  await ensure(db);
  const want = order(expectedQuarter(now, s.lag));
  const tried = Object.fromEntries((await db.prepare(`SELECT company, outcome, MAX(at) AS at FROM co_results_log GROUP BY company`).all()).results.map((r) => [r.company, r]));
  const out = [];
  for (const c of await listCompanies(db)) {
    if (!c.listed) continue;
    const latest = (await resultsFor(db, c.id))[0] ?? null;
    const url = saUrl(latest);
    const behind = !latest || order(latest.period) < want;
    const t = tried[c.slug];
    const wait = t ? WAIT[t.outcome] ?? 3 : 0;
    const next = t ? new Date(Date.parse(`${t.at.replace(' ', 'T')}Z`) + wait * 864e5) : null;
    out.push({ id: c.id, slug: c.slug, name: c.name, latest: latest?.period ?? null, url, due: Boolean(url) && behind && (!next || next <= now), behind, last: t ?? null, next });
  }
  return out.sort((a, b) => Number(b.due) - Number(a.due) || order(a.latest) - order(b.latest) || a.name.localeCompare(b.name));
}

/**
 * Brings one company's results up to date. Returns { outcome, note, proposal }. Outcomes: written (figures and
 * text), figures (figures only), nothing (no newer quarter on the page), source (the figures page could not be
 * read), budget (no AI budget left and nothing else to do), error.
 */
export async function runOne(env, slug, o = {}) {
  const db = env.DB;
  await ensure(db);
  const { getCompany } = await import('./db.js');
  const c = await getCompany(db, 'slug', slug);
  if (!c) return { outcome: 'error', note: 'Unknown company.' };
  const latest = (await resultsFor(db, c.id))[0] ?? null;
  const url = saUrl(latest);
  if (!url) { await log(db, slug, null, 'source', 'No stockanalysis.com page is known for this company.'); return { outcome: 'source', note: 'No figures page known.' }; }
  let f = null, why = '';
  try {
    const u = quarterly(url);
    if (!(await mayRead(db, u))) why = 'robots.txt of stockanalysis.com does not allow this page';
    else {
      const r = await getText(u, 'text/html', 1_500_000, 15000);
      if (!r.text) why = `HTTP ${r.status}`;
      else { f = parseStatement(r.text); if (!f) why = 'no quarterly table found on the page'; }
    }
  } catch (e) { why = String(e?.message ?? e).slice(0, 160); }
  if (!f) { await log(db, slug, null, 'source', why); return { outcome: 'source', note: why }; }
  const { charts, figs } = figuresBlock(f);
  if (figs.revenue === null) { await log(db, slug, figs.period, 'source', `No revenue figure for ${figs.period} on the page.`); return { outcome: 'source', note: 'No revenue figure.' }; }
  if (!o.force && latest && order(figs.period) <= order(latest.period)) { await log(db, slug, figs.period, 'nothing', `Newest quarter on the page is ${figs.period}.`); return { outcome: 'nothing', note: `Still ${figs.period}.` }; }

  // The release: from the end of the quarter on.
  const qEnd = f.ends.at(-1) || new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
  let release = null, irNote = '';
  // First the company's own investor page (plain fetch, else Cloudflare's browser): the release itself, not a report.
  if (c.ir_url) {
    try { ({ release, note: irNote } = await fromInvestorPage(env, c, qEnd)); } catch (e) { irNote = `investor page: ${String(e?.message ?? e).slice(0, 100)}`; }
  }
  if (!release) for (const cand of await findRelease(db, c, qEnd).catch(() => [])) {
    if (!(await mayRead(db, cand.url).catch(() => false))) continue;
    const r = await getText(cand.url, 'text/html', 600_000, 12000, (next) => mayRead(db, next.href)).catch(() => null);
    const text = r?.text ? articleText(r.text, 8000) : '';
    if (text.length >= 500) { release = { ...cand, url: r.url || cand.url, text }; break; }
  }

  const trends = await trendsList(db);
  const base = plainText(figs);
  let words = { headline: base.headline, recap: base.recap, outlook: [], published: '', trends: [] }, ai = '', skipped = '';
  if (env.AI && (release || o.aiWithoutRelease)) {
    try {
      const rs = await radarSettings(db);
      const { modelSetup } = await import('./analysis.js');
      const m = await modelSetup(db, 'moves');
      const before = priorText(latest);
      const user = `Company: ${c.name} (${c.role}). Period: ${figs.period}, ended ${qEnd}. Radar trends you may link (slug: name): ${trends.map((t) => `${t.slug}: ${t.name}`).join('; ')}.\n\nFigures (${figs.unit}; margins in %):\n${JSON.stringify({ quarters: charts[0].periods, revenue: charts[0].series[0].values, margins: charts[1]?.series ?? [], latest: figs })}\n\n${before ? `The block of ${latest.period} said:\n${before}` : 'No earlier outlook is on file.'}\n\n${release ? `Page found (${release.title}, ${release.url}):\n${release.text}` : 'No release was found.'}`;
      // The latest market figures for the company's units, so the reading can set results against oil, gas and demand.
      const { marketBrief } = await import('../markets/brief.js');
      const market = await marketBrief(db, c.units?.length === 1 ? c.units[0] : '').catch(() => '');
      const r = await callModel(env.AI, db, { role: 'co-results', system: rs['co_prompt:results'] || AGENT_PROMPT, promptVersion: Number(rs['co_prompt_v:results'] || 0), models: m.models, budget: setting(rs, 'daily_neurons'), schema: SCHEMA, user: market ? `${user}\n\n${market}` : user, maxTokens: 1700,
        validate: (d) => (String(d?.headline ?? '').trim().length > 20 && Array.isArray(d?.recap) ? null : 'no headline or recap') });
      // A preview or a call announcement is not the results: nothing is taken from it.
      const real = release && r.data.source === 'results' ? release : null;
      if (release && !real) { skipped = `${release.url} (${r.data.source ?? 'not the results'})`; release = null; }
      const corpus = corpusOf(JSON.stringify(figs), JSON.stringify(charts), real?.text ?? '', before);
      const keep = (a) => (Array.isArray(a) ? a : []).filter((x) => x?.lead && x?.text && grounded(`${x.lead} ${x.text}`, corpus));
      const live = new Set(trends.map((t) => t.slug));
      // A judgement word with no figure behind it ("robust demand") is dropped, as an editor would strike it.
      const firm = (a) => keep(a).filter((x) => !(VAGUE.test(`${x.lead} ${x.text}`) && !hasFigure(`${x.lead} ${x.text}`)));
      const recap = firm(r.data.recap);
      words = {
        headline: grounded(r.data.headline, corpus) ? r.data.headline : base.headline,
        recap: recap.length >= 2 ? recap.slice(0, 6) : base.recap,
        outlook: release ? keep(r.data.outlook).slice(0, 4) : [],
        published: /^\d{4}-\d{2}-\d{2}$/.test(r.data.published ?? '') && r.data.published >= qEnd && r.data.published <= (o.now ?? new Date()).toISOString().slice(0, 10) ? r.data.published : '',
        trends: (Array.isArray(r.data.trends) ? r.data.trends : []).filter((t) => live.has(t?.slug)).slice(0, 3),
        readacross: release && r.data.readacross?.text && grounded(r.data.readacross.text, corpus) ? r.data.readacross : null,
        delivery: release && before && ['ahead', 'in-line', 'behind'].includes(r.data.delivery?.call) && grounded(r.data.delivery.text ?? '', corpus) ? r.data.delivery : null,
        watch: release ? firm(r.data.watch).slice(0, 3) : [],
      };
    } catch (e) {
      ai = e instanceof BudgetError ? `AI budget: ${e.message}` : `The model could not be used (${String(e?.message ?? e).slice(0, 120)})`;
    }
  }
  const today = (o.now ?? new Date()).toISOString().slice(0, 10);
  const entry = cleanResult({
    period: figs.period, published: words.published || null, title: `${c.name}, ${figs.period}`, headline: words.headline,
    note: `${f.half ? 'Halves are calendar halves' : 'Quarters are calendar quarters'}, matched by the period end date on stockanalysis.com.${HYPER.test(figs.currency) ? ` Figures in ${figs.currency} under hyperinflation accounting (IAS 29): growth in local currency overstates real growth and earlier quarters may be restated; compare with the company's own US dollar figures.` : ''}${release ? '' : ' No results release was read, so there is no outlook.'}`,
    charts, recap: words.recap, outlook: words.outlook, trends: words.trends, readacross: words.readacross ?? undefined, delivery: words.delivery ?? undefined, watch: words.watch ?? [],
    sources: [{ title: `${c.name} quarterly income statement`, url: quarterly(url) }, ...(release && /^https:/.test(release.url) ? [{ title: release.title, url: release.url }] : [])],
    basis: `Quarterly figures from stockanalysis.com${release ? ' and the release or report linked' : ''}, written by the site's results agent (Workers AI), ${today}.`,
  });
  if (!entry) { await log(db, slug, figs.period, 'error', 'The block could not be built.'); return { outcome: 'error', note: 'Block not built.' }; }
  const outcome = release && words.outlook.length && !ai ? 'written' : 'figures';
  const { proposeResults } = await import('./analysis.js');
  const pid = await proposeResults(db, slug, entry, `${figs.period} from stockanalysis.com${release ? ` and ${release.from === 'radar' ? 'a radar item' : release.from === 'company' ? "the company's own page" : 'the news'}` : ''}.${ai ? ` ${ai}.` : ''}`, o.auto ?? (await agentSettings(db)).auto);
  const issues = lint(entry, Boolean(release));
  await log(db, slug, figs.period, outcome, `${release ? `Release: ${release.url}${release.via ? ` (company page, ${release.via === 'browser' ? 'read in the browser' : 'plain fetch'})` : ''}` : skipped ? `Page set aside, not the results: ${skipped}` : `No release found${irNote ? ` (${irNote})` : ''}`}${ai ? `. ${ai}` : ''}${issues.length ? `. Checks: ${issues.join('; ')}` : ''}`);
  return { outcome, note: ai || (release ? release.url : 'no release found'), proposal: pid };
}

/** Today's tries: blocks written, and all attempts (a failed read costs no neurons, so up to three times as many). */
async function today(db) {
  const r = await db.prepare(`SELECT SUM(outcome IN ('written', 'figures')) AS w, COUNT(*) AS n FROM co_results_log WHERE at >= date('now')`).first();
  return { written: Number(r?.w ?? 0), tries: Number(r?.n ?? 0) };
}

/** One Cron tick: on a results day, at most one company, until the day's count is reached. */
export async function resultsTick(env, now = new Date()) {
  const db = env.DB;
  const out = { ran: false, note: '' };
  try {
    await ensure(db);
    const s = await agentSettings(db);
    if (!s.on || !s.days.includes(now.getUTCDay())) return out;
    const t = await today(db);
    if (t.written >= s.perDay || t.tries >= s.perDay * 3) return out;
    const next = (await agentQueue(db, s, now)).find((x) => x.due);
    if (!next) return out;
    out.ran = true;
    const r = await runOne(env, next.slug);
    out.note = `${next.slug}: ${r.outcome}${r.note ? ` (${r.note})` : ''}`;
  } catch (e) {
    out.note = `Results agent failed: ${String(e?.message ?? e).slice(0, 200)}`;
  }
  return out;
}

/** The days of a month and what runs on each: radar scouting, results agent, both, or neither. */
export function monthPlan(s, now = new Date()) {
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m, i + 1)), wd = d.getUTCDay();
    return { day: i + 1, wd, radar: s.radarDays.length ? s.radarDays.includes(wd) : true, results: s.on && s.days.includes(wd), today: i + 1 === now.getUTCDate() };
  });
}
export const agentLog = async (db, limit = 30) => { await ensure(db); return (await db.prepare(`SELECT * FROM co_results_log ORDER BY id DESC LIMIT ?`).bind(limit).all()).results; };

/**
 * A sample input for the results agent: the latest stored results block of a company, written as the input of a run
 * (figures from its charts, the outlook said before). No page is fetched: paste a release to try that part.
 */
export async function resultsSample(db) {
  await ensure(db);
  const row = await db.prepare(`SELECT r.company_id, r.period, r.data, c.name, c.role FROM co_results r JOIN co_companies c ON c.id = r.company_id WHERE c.active = 1 ORDER BY COALESCE(r.published, '') DESC, r.rowid DESC LIMIT 1`).first().catch(() => null);
  if (!row) return '';
  const b = cleanResult(JSON.parse(row.data || '{}')) ?? {};
  const before = (await resultsFor(db, row.company_id)).find((x) => x.period !== row.period);
  const figs = (b.charts ?? []).filter((c) => c.type !== 'table').map((c) => ({ title: c.title, unit: c.unit, periods: c.periods, series: c.series ?? [c.bars, ...(c.lines ?? [])].filter(Boolean) }));
  return `Company: ${row.name} (${row.role}). Period: ${row.period}.\n\nFigures (as stored with the block):\n${JSON.stringify(figs)}\n\n${before ? `The block of ${before.period} said:\n${priorText(before)}` : 'No earlier outlook is on file.'}\n\nNo release was found.`;
}
