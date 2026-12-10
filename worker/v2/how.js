// The public "How it works" page (/how-it-works): the same drawings as the admin's How it works page (kit
// radar-guide.js, guideParts), for readers rather than the editor. No link goes into the admin, labels say who does a
// step ("the editor") instead of "you", the routine, the week and the admin map are left out, and a section of live
// totals opens the page. Every total is counted from the database on each visit: no figure is written in this file.
import { esc } from '../admin-kit/radar-public.js';
import { guideParts } from '../admin-kit/radar-guide.js';
import { UNITS } from '../radar/packs.js';
import { UNIT_CODE, UNIT_NAME } from './shell.js';
import '../admin/radar.js'; // registers the site's own rows and loops with the kit (useRadarAdmin)

const SAY = {
  'You decide': 'The editor decides',
  'You publish': 'Editor publishes',
  'You publish the edition': 'Editor publishes the edition',
  'You upload ours': 'Our figures added',
  'You upload the workbook': 'Workbook uploaded',
  'You approve moves and changes': 'Editor approves changes',
  'You check, undo if needed': 'Editor checks, can undo',
  'You check what is late': 'Editor checks what is late',
  'you approve the changes': 'the editor approves',
};
/** Says who does a step, for a reader who is not the editor. */
export const publicWords = (t) => SAY[t] ?? t.replace(/\bwaits for you\b/g, 'waits for the editor').replace(/\bYou\b/g, 'The editor').replace(/\byou\b/g, 'the editor');

const n0 = async (db, sql) => Number((await db.prepare(sql).first().catch(() => null))?.n ?? 0);
const fmt = (n) => Number(n).toLocaleString('en-GB');
const pct = (a, b) => (b > 0 ? Math.round((100 * a) / b) : 0);
const parse = (s) => { try { const v = JSON.parse(s ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

/** The live totals. */
export async function totals(db) {
  const [sources, sourcesAll, feedItems, stored, shortlisted, kept, trends, editions, companies, reports, quarters, moves, series, points, insights] = await Promise.all([
    n0(db, `SELECT COUNT(*) AS n FROM radar_sources WHERE active = 1`),
    n0(db, `SELECT COUNT(*) AS n FROM radar_sources`),
    n0(db, `SELECT COALESCE(SUM(items_total), 0) AS n FROM radar_sources`),
    n0(db, `SELECT COUNT(*) AS n FROM radar_items`),
    n0(db, `SELECT COUNT(*) AS n FROM radar_items WHERE status IN ('shortlisted', 'kept', 'dropped')`),
    n0(db, `SELECT COUNT(*) AS n FROM radar_items WHERE status = 'kept'`),
    n0(db, `SELECT COUNT(*) AS n FROM radar_trends WHERE status = 'live'`),
    n0(db, `SELECT COUNT(*) AS n FROM radar_editions WHERE status = 'published'`),
    n0(db, `SELECT COUNT(*) AS n FROM co_companies WHERE active = 1`),
    n0(db, `SELECT COUNT(*) AS n FROM co_reports`),
    n0(db, `SELECT COUNT(*) AS n FROM co_results`),
    n0(db, `SELECT COUNT(*) AS n FROM co_moves`),
    n0(db, `SELECT COUNT(*) AS n FROM mk_series WHERE enabled = 1`),
    n0(db, `SELECT COUNT(*) AS n FROM mk_obs`),
    n0(db, `SELECT COUNT(*) AS n FROM co_insights`),
  ]);
  const rows = (await db.prepare(`SELECT role, units FROM co_companies WHERE active = 1`).all().catch(() => ({ results: [] }))).results ?? [];
  const roles = { customer: 0, competitor: 0, both: 0 };
  const units = Object.fromEntries(UNITS.map((u) => [u.slug, 0]));
  for (const r of rows) {
    if (r.role in roles) roles[r.role]++;
    for (const u of parse(r.units)) if (u in units) units[u]++;
  }
  // The funnel covers last calendar month (this month until a month has passed since the first article).
  const now = new Date();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  let month = prev.toISOString().slice(0, 7);
  const first = (await db.prepare(`SELECT MIN(collected_at) AS d FROM radar_items`).first().catch(() => null))?.d;
  if (!first || String(first).slice(0, 7) > month) month = now.toISOString().slice(0, 7);
  const m = (await db.prepare(`SELECT COUNT(*) AS n, SUM(status IN ('shortlisted', 'kept', 'dropped')) AS sh, SUM(status = 'kept') AS k,
    (SELECT COUNT(DISTINCT ti.trend_id) FROM radar_trend_items ti JOIN radar_items j ON j.id = ti.item_id WHERE substr(j.collected_at, 1, 7) = ?1) AS t
    FROM radar_items WHERE substr(collected_at, 1, 7) = ?1`).bind(month).first().catch(() => null)) ?? {};
  const funnelMonth = { month, read: Number(m.n ?? 0), shortlisted: Number(m.sh ?? 0), kept: Number(m.k ?? 0), trends: Number(m.t ?? 0) };
  // Noise is cleared after 90 days, so the feeds' own counters are the better total of what was read.
  return { funnel: funnelMonth, sources, sourcesAll, read: Math.max(feedItems, stored), shortlisted, kept, trends, editions, companies, reports, quarters, moves, series, points, insights, roles, units };
}

// The engine in numbers: six headline figures, then two drawings (the funnel from news to radar, the companies).
function numbers(t, agents) {
  const tiles = [
    // Every source on file, as the admin lists them; only the active ones have a feed the scout reads.
    [fmt(t.sourcesAll), 'sources on file', t.sourcesAll > t.sources ? `${fmt(t.sources)} read automatically every 30 minutes; the other ${fmt(t.sourcesAll - t.sources)} are on file without a live feed` : 'trade press, company and industry feeds, read every 30 minutes'],
    [fmt(t.read), 'articles read', 'by the scout since the radar started'],
    [fmt(t.companies), 'companies tracked', 'customers and competitors, with a page each'],
    [fmt(t.reports + t.quarters), 'reports analysed', `${fmt(t.reports)} results reports and ${fmt(t.quarters)} quarters of figures`],
    [fmt(t.editions), t.editions === 1 ? 'edition published' : 'editions published', `${fmt(t.trends)} trends on the radar today`],
    [fmt(t.series), 'market series', `${fmt(t.points)} data points from FRED, Eurostat and the ECB`],
  ];
  const tile = ([v, k, w]) => `<div class="hp-t"><p class="hp-t__v">${v}</p><h3>${esc(k)}</h3><p class="hp-t__w">${esc(w)}</p></div>`;
  const fm = t.funnel;
  const monthName = new Date(`${fm.month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const steps = [
    ['Articles read', fm.read, 'every item the feeds brought in'],
    ['Shortlisted by the scout', fm.shortlisted, 'noise and repeats thrown out'],
    ['Kept as signals', fm.kept, 'the analyst kept it and the challenger could not fault it'],
    ['Trends fed', fm.trends, 'trends on the radar these signals support'],
  ];
  // A funnel: each band's width is its share of what was read (square root, with a floor so the last bands show).
  const top = Math.max(1, fm.read), FW = 300, BH = 62, GAP = 4;
  const wOf = (v) => FW * Math.max(0.2, Math.min(1, Math.sqrt(v / top)));
  const widths = [...steps.map(([, v]) => wOf(v)), wOf(fm.trends) * 0.8];
  const f1 = (x) => x.toFixed(1);
  const bands = steps.map(([k, v, w], i) => {
    const y = i * (BH + GAP), a = widths[i] / 2, b = widths[i + 1] / 2, cx = FW / 2;
    const conv = i ? `${pct(v, steps[i - 1][1])}% of the step before` : '';
    return `<g class="hp-fb b${i}"><path d="M${f1(cx - a)} ${y}H${f1(cx + a)}L${f1(cx + b)} ${y + BH}H${f1(cx - b)}Z"/><text x="${cx}" y="${y + BH / 2 + 7}" class="hp-fn">${fmt(v)}</text>
<text x="${FW + 28}" y="${y + 22}" class="hp-fk">${esc(k)}</text><text x="${FW + 28}" y="${y + 40}" class="hp-fw">${esc(w)}</text>${conv ? `<text x="${FW + 28}" y="${y + 57}" class="hp-fc">${esc(conv)}</text>` : ''}
<path d="M${f1(cx + a + 6)} ${y + BH / 2}H${FW + 20}" class="hp-fl"/></g>`;
  }).join('');
  const H = steps.length * (BH + GAP) - GAP;
  const svg = `<svg class="hp-funnel" viewBox="0 0 680 ${H}" role="img" aria-label="${esc(`${monthName}: ${steps.map(([k, v]) => `${k} ${v}`).join(', ')}`)}">${bands}</svg>`;
  const funnel = `<section class="v2-p hp-p"><h2 class="hp-h">From news to radar, ${esc(monthName)}</h2><p class="hp-sub">${fm.month === new Date().toISOString().slice(0, 7) ? 'This month so far' : 'Last month\'s numbers'}. Each step keeps only what the one before could not rule out; widths on a square-root scale so the narrow end stays readable.</p>${svg}</section>`;
  const roleRows = [['Customers', t.roles.customer], ['Competitors', t.roles.competitor], ['Both', t.roles.both]].filter(([, v]) => v);
  const maxU = Math.max(1, ...Object.values(t.units));
  const unitRows = UNITS.map((u) => `<li><span class="hp-u__k"><b>${esc(UNIT_CODE[u.slug])}</b>${esc(UNIT_NAME[u.slug])}</span><span class="hp-u__bar"><i class="u-${esc(u.slug)}" style="width:${((100 * t.units[u.slug]) / maxU).toFixed(1)}%"></i></span><b class="hp-u__v">${fmt(t.units[u.slug])}</b></li>`).join('');
  const sumR = Math.max(1, roleRows.reduce((a, [, v]) => a + v, 0));
  const split = `<div class="hp-split" role="img" aria-label="${roleRows.map(([k, v]) => `${k}: ${v}`).join(', ')}">${roleRows.map(([k, v], i) => `<span class="r${i}" style="flex:${v}"><b>${fmt(v)}</b> ${esc(k.toLowerCase())}</span>`).join('')}</div>`;
  const cos = `<section class="v2-p hp-p"><h2 class="hp-h">Who is tracked</h2><p class="hp-sub">${fmt(t.companies)} companies by role, then by business unit (a company can serve more than one).</p>${sumR > 0 ? split : ''}<ul class="hp-u">${unitRows}</ul>
<p class="hp-foot"><b>${fmt(t.moves)}</b> key moves logged · <b>${fmt(t.insights)}</b> insights written · <b>${fmt(agents)}</b> AI agents at work</p></section>`;
  return `<section class="hp-tiles" aria-label="The engine in numbers">${tiles.map(tile).join('')}</section><div class="hp-two">${funnel}${cos}</div>`;
}

const STYLE = `<style>
.hp{display:grid;gap:18px;max-width:1280px}
.hp{--sunk:var(--canvas);--line:var(--rule);--line-2:var(--rule-2);--card:var(--paper);--muted:var(--ink-3);
  --violet:#5b55a6;--violet-50:#efeef8;--amber:#a2753a;--amber-50:#f8f1e4;--green:#3e7d6a;--green-50:#e8f2ee}
[data-theme=dark] .hp{--violet:#a7a2e6;--violet-50:#24243d;--amber:#e0b277;--amber-50:#33291b;--green:#7fc2ac;--green-50:#16302a}
.hp-kick{margin:0 0 4px;font:600 13px/1.3 var(--f);color:var(--brand)}
[data-theme=dark] .hp-kick{color:var(--ink)}
.hp-title{margin:0 0 6px;font-size:24px;font-weight:700;letter-spacing:-.01em;line-height:1.25;max-width:58ch;text-wrap:balance}
.hp .hw-lede{max-width:82ch;font-size:15px;line-height:1.55;margin:0;color:var(--ink-2)}
.hp .hw-lede b{color:var(--ink)}
.hp-tiles{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));background:var(--paper);border:1px solid var(--rule);border-radius:10px;overflow:hidden}
.hp-t{padding:16px 16px 14px;border-left:1px solid var(--rule);min-width:0}
.hp-t:first-child{border-left:0}
.hp-t__v{margin:0;font-size:34px;font-weight:700;line-height:1.05;letter-spacing:-.02em;color:var(--brand)}
[data-theme=dark] .hp-t__v{color:var(--ink)}
.hp-t h3{margin:4px 0 0;font-size:13px;font-weight:600}
.hp-t__w{margin:3px 0 0;font-size:12px;line-height:1.4;color:var(--ink-3)}
.hp-two{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:18px}
.hp-p{padding:18px 20px}
.hp-h{margin:0 0 2px;font-size:17px;font-weight:700}
.hp-sub{margin:0 0 14px;font-size:12.5px;color:var(--ink-3)}
.hp-funnel{width:100%;height:auto;display:block;max-width:720px}
.hp-fb path:first-child{fill:var(--brand)}
.hp-fb.b1 path:first-child{fill:color-mix(in srgb,var(--brand) 80%,var(--paper))}
.hp-fb.b2 path:first-child{fill:color-mix(in srgb,var(--brand) 62%,var(--paper))}
.hp-fb.b3 path:first-child{fill:color-mix(in srgb,var(--brand) 46%,var(--paper))}
.hp-fn{text-anchor:middle;font:700 20px var(--f);fill:#fff}
[data-theme=dark] .hp-fn{fill:var(--canvas)}
.hp-fk{font:600 14px var(--f);fill:var(--ink)}
.hp-fw{font:12px var(--f);fill:var(--ink-3)}
.hp-fc{font:600 12px var(--f);fill:var(--ink-2)}
.hp-fl{stroke:var(--rule-2);stroke-width:1;stroke-dasharray:2 3}
.hp-split{display:flex;gap:3px;margin:0 0 16px;border-radius:6px;overflow:hidden}
.hp-split span{min-width:max-content;padding:9px 10px;font-size:12.5px;color:#fff;background:var(--brand)}
.hp-split span.r1{background:color-mix(in srgb,var(--brand) 62%,var(--paper));color:var(--ink)}
.hp-split span.r2{background:var(--canvas);color:var(--ink)}
.hp-split b{font-size:14px}
[data-theme=dark] .hp-split span{color:var(--canvas)}[data-theme=dark] .hp-split span.r1,[data-theme=dark] .hp-split span.r2{color:var(--ink)}
.hp-u{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.hp-u li{display:grid;grid-template-columns:120px minmax(0,1fr) 44px;gap:10px;align-items:center;font-size:13px}
.hp-u__k b{font-size:11px;letter-spacing:.02em;margin-right:6px;color:var(--ink-3)}
.hp-u__bar{height:14px;background:var(--canvas);border-radius:3px;overflow:hidden}
.hp-u__bar i{display:block;height:100%}
.hp-u__bar .u-automotive{background:var(--mob)}.hp-u__bar .u-lifestyle{background:var(--ls)}.hp-u__bar .u-nonwovens{background:var(--nw)}
.hp-u__v{text-align:right;font-size:14px}
.hp-foot{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--rule);font-size:12.5px;color:var(--ink-2)}
.hp-sec .hp-h{margin-bottom:2px}
.hp .hw-ag .pill{font-size:11px;padding:1px 7px;border-radius:99px;background:var(--canvas);color:var(--ink-3)}
.hp .hw-ring .hw-c1{font-family:var(--f)}
@media (max-width:1200px){.hp-tiles{grid-template-columns:repeat(3,minmax(0,1fr))}.hp-t:nth-child(4){border-left:0}.hp-t:nth-child(n+4){border-top:1px solid var(--rule)}.hp-two{grid-template-columns:1fr}}
@media (max-width:640px){.hp-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.hp-t{border-left:0;border-top:1px solid var(--rule)}.hp-t:nth-child(-n+2){border-top:0}.hp-t:nth-child(even){border-left:1px solid var(--rule)}
  .hp-title{font-size:20px}}
</style>`;

const section = (title, sub, inner) => `<section class="v2-p hp-p hp-sec"><h2 class="hp-h">${esc(title)}</h2><p class="hp-sub">${esc(sub)}</p>${inner}</section>`;

/** The page body. */
export async function howBody(env) {
  const [g, t] = await Promise.all([guideParts(env, { links: false, words: publicWords }), totals(env.DB)]);
  const agents = (g.agents.match(/class="hw-ag[ "]/g) ?? []).length;
  const lede = `Fibers Radar reads the news, company results and market statistics every day, and turns them into a monthly radar of what is changing for the Fibers business, a page per customer and competitor, and quarterly figures next to ours. <b>AI agents do the reading and the first draft; a second model, or a rule in code, checks each draft; the editor approves what is published.</b> Every agent runs on a free AI allowance: nothing is paid per use.`;
  return `${g.style}${STYLE}<h1 class="sr">How it works</h1><div class="hp">
<header><p class="hp-kick">How it works</p><p class="hp-title">AI agents read the market every day; a second check and the editor stand between every draft and this site</p><p class="hw-lede">${lede}</p></header>
${numbers(t, agents)}
${section('The system in one picture', `${g.rowCount} streams of work. Read each row from left to right.`, `${g.key}${g.map}`)}
${section(g.loopCount > 1 ? 'The loops' : 'The loop', `The cycles run side by side. Where a step is checked, the checker sits beside it: the arrow across hands the draft over, the dashed arrow back sends it to be revised.`, `${g.key}${g.loops}`)}
${section('Who checks whom', 'No AI draft goes straight to the page. A different model, or a rule in code, tries to fault it first.', g.checks)}
${section('The agents', 'Each agent has one job, its own prompt and a schedule.', g.agents)}
</div>`;
}

