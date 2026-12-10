// Ask the radar (POST /api/ask): a question answered only from the facts on this site, with the pages it used.
// The facts are picked by plain rules (companies, trends and units named in the question, alerts, the latest results),
// then one Workers AI call writes the answer (model picked in /admin/site, see ASK_MODELS). Free: it runs on the Workers AI allowance, capped per day
// (radar_settings `ask_daily`, default 15) so the radars keep their neurons: the whole Cloudflare account shares 10,000 free neurons a day, and the radars already use 5,000 to 8,500 of them on most days. If the model fails or the cap
// is reached, the answer is the list of facts it would have used.
import { UNITS } from '../radar/packs.js';
import { workspace, inUnit } from './data.js';
import { alertsOf } from './alerts.js';
import { nextRelease } from './calendar.js';
import { UNIT_NAME } from './shell.js';
import { marketBrief } from '../markets/brief.js';
import { ownBrief } from '../own/index.js';
import { accessOn } from '../access.js';

/** How many earlier turns of a topic go with a follow-up. */
export const MAX_TURNS = 4;
/** The models Ask can use, all on Workers AI (the free daily neuron allowance). Picked in /admin/site, setting `ask_model`.
 * Neurons are a rough figure per answer, measured on a typical question with its facts. */
export const ASK_MODELS = {
  // Thinking off: tried on real questions, it answered with more figures and peer comparisons, in 6 s instead of 15,
  // for about 115 neurons instead of 265 (thinking on can also spend the whole token budget and return nothing).
  '@cf/deepseek-ai/deepseek-v4.1-flash-1017': { label: 'DeepSeek V4.1 Flash', what: 'Detailed answers with figures and peer comparisons, in about 6 seconds. About 120 neurons an answer.', opts: { max_tokens: 1500, chat_template_kwargs: { thinking: false } } },
  '@cf/zai-org/glm-5.3': { label: 'GLM 5.3', what: 'Reasons before it answers: the deepest reading, slower (15 seconds or more). About 4 to 6 times the neurons of DeepSeek: lower the daily cap if you choose it.', opts: { max_tokens: 4000 } },
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast': { label: 'Llama 3.3 70B', what: 'The first model: quick, shorter and more general answers.', opts: { max_tokens: 900 } },
};
/** Questions a day when the admin has set none: at about 120 neurons each, at most about 1,800 neurons. */
export const ASK_DAILY = 15;
export const ASK_MODEL = '@cf/deepseek-ai/deepseek-v4.1-flash-1017';
export async function askModel(db) {
  const v = (await db.prepare(`SELECT value FROM radar_settings WHERE key = 'ask_model'`).first().catch(() => null))?.value;
  return ASK_MODELS[v] ? v : ASK_MODEL;
}
/** The answer text, whichever shape the model returns (Workers AI's own, or the chat-completions one), without any
 * thinking the model wrote inline. */
export const answerText = (r) => String(r?.response ?? r?.choices?.[0]?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
const fold = (s) => ` ${String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
const ROLE = { customer: 'customer', competitor: 'competitor', both: 'customer and competitor' };
const UNIT_WORDS = { automotive: /\b(mobility|mob|tyre|tire|airbag|automotive|cord)\b/, lifestyle: /\b(lifestyle|apparel|textile|ls|fashion)\b/, nonwovens: /\b(nonwoven|nonwovens|hygiene|hyg|nw|diaper|wipes)\b/ };
const STOP = new Set(['group', 'industries', 'industry', 'company', 'limited', 'corporation', 'international', 'holdings', 'global', 'the', 'and', 'textile', 'textiles', 'fibre', 'fibres', 'fiber', 'fibers', 'chemical', 'chemicals', 'polyester']);

const clipT = (t, n) => { const x = String(t ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };
const leads = (l, n = 4) => (Array.isArray(l) ? l : l ? [{ text: l }] : []).slice(0, n).map((x) => (typeof x === 'string' ? x : `${x.lead ? `${x.lead}: ` : ''}${x.text ?? ''}`)).join(' ');
/** A results block's charts as plain figures: the last four periods of each series, and the stated change. */
function chartFigures(r) {
  return (r.charts ?? []).slice(0, 5).map((c) => {
    if (c.type === 'table') return c.rows?.length ? `${c.title}: ${c.rows.slice(0, 6).map((row) => `${row[0]} ${row.slice(1).join(' / ')}`).join('; ')} (${(c.cols ?? []).slice(1).join(' / ')})` : '';
    const per = (c.periods ?? []).slice(-4);
    const series = (c.series ?? []).filter((x) => x.values?.some((v) => v != null)).slice(0, 3).map((x) => `${x.name} ${per.map((p, i) => `${p} ${x.values.slice(-4)[i] ?? '-'}`).join(', ')}`).join('; ');
    if (!series) return '';
    return `${c.title}${c.unit ? ` (${c.unit})` : ''}: ${series}${c.change?.label ? `; change for the whole chart ${c.change.from} to ${c.change.to} ${c.change.label}${c.change.local ? ` (${c.change.local})` : ''}` : ''}`;
  }).filter(Boolean).join('. ');
}
/** A company as a block of facts: role, profile and SWOT, the latest results with their figures, recap and outlook, the
 * results before, what they mean for us, next results and recent moves. `deep` = named in the question: everything. */
function companyLine(c, ws, deep = true) {
  const p = c.p ?? {};
  const parts = [`${c.name} (${ROLE[c.role] ?? c.role}; units ${c.units.map((u) => UNIT_NAME[u]).join(', ') || 'none'}${c.country ? `; ${c.country}` : ''})`];
  if (p.headline) parts.push(`Profile: ${p.headline}`);
  const size = [p.usd != null ? `sales USD ${p.usd}bn${p.usd_label ? ` (${p.usd_label})` : ''}` : '', p.growth != null ? `growth ${p.growth}%${p.growth_label ? ` (${p.growth_label})` : ''}` : '', p.margin != null ? `margin ${p.margin}%${p.margin_label ? ` (${p.margin_label})` : ''}` : ''].filter(Boolean);
  if (size.length) parts.push(`Size: ${size.join('; ')}`);
  if (deep) for (const k of ['strengths', 'weaknesses', 'opportunities', 'threats']) if (p[k]?.length) parts.push(`${k[0].toUpperCase()}${k.slice(1)}: ${p[k].slice(0, 3).join('; ')}`);
  if (c.latest) {
    const r = c.latest, g = c.g;
    parts.push(`${r.period} results${r.published ? ` published ${r.published}` : ''}: ${r.headline || r.title || ''}`.trim());
    if (g?.mg) parts.push(`${g.mg.name} ${g.mg.v}%${c.step ? ` (${c.step.chg > 0 ? '+' : ''}${c.step.chg} pts on the previous period)` : ''}`);
    if (g?.rev?.chg != null) parts.push(`Revenue ${g.rev.chg > 0 ? '+' : ''}${g.rev.chg}% on ${g.rev.vs}`);
    if (deep) {
      const fig = chartFigures(r); if (fig) parts.push(`Figures: ${clipT(fig, 900)}`);
      const rec = leads(r.recap); if (rec) parts.push(`Recap: ${clipT(rec, 700)}`);
      const out = leads(r.outlook); if (out) parts.push(`Outlook: ${clipT(out, 500)}`);
      const prev = c.results[1]; if (prev) parts.push(`Before that, ${prev.period}: ${clipT(prev.headline || prev.title, 220)}`);
    }
    if (r.readacross) parts.push(`For us (${r.readacross.tone}): ${r.readacross.text}`);
  }
  const n = c.listed ? nextRelease(c) : null;
  if (n) parts.push(`Next results ${n.period} expected about ${n.expected}${n.late ? ' (late)' : ''}`);
  const mv = ws.moves.filter((m) => m.company_slug === c.slug).slice(0, deep ? 6 : 3);
  if (mv.length) parts.push(`Moves: ${mv.map((m) => `${m.date ?? m.period ?? ''} ${m.impact} ${m.kind}: ${m.title}${deep && m.means ? ` (for us: ${m.means})` : ''}`.trim()).join('; ')}`);
  return parts.map((x) => String(x).trim().replace(/[.;:\s]+$/, '')).filter(Boolean).join('. ') + '.';
}

/** The facts for a question, and the pages they come from. */
export function askContext(ws, q, bu = '') {
  const f = fold(q);
  const named = ws.companies.filter((c) => {
    const n = fold(c.name).trim();
    if (n.length >= 4 && f.includes(` ${n} `)) return true;
    const w = n.split(' ').find((x) => x.length >= 4 && !STOP.has(x));
    return w ? f.includes(` ${w} `) : false;
  }).slice(0, 8);
  const units = UNITS.map((u) => u.slug).filter((u) => UNIT_WORDS[u].test(f));
  const scope = units.length === 1 ? units[0] : bu;
  const trends = ws.trends.filter((t) => {
    const words = fold(t.name).trim().split(' ').filter((w) => w.length >= 5 && !STOP.has(w));
    return words.some((w) => f.includes(` ${w} `));
  }).slice(0, 5);
  const lines = [];
  lines.push(`Latest radar edition: ${ws.latest ? `${ws.latest.title} (${ws.latest.week})` : 'none yet'}.`);
  lines.push(`Trends on the radar${scope ? ` for ${UNIT_NAME[scope]}` : ''}: ${ws.trends.filter((t) => inUnit(t.units, scope)).map((t) => `${t.name} [${t.ring}, ${t.weight?.momentum ?? 'new'}]`).join('; ')}.`);
  for (const t of trends) lines.push(`Trend ${t.name} (${t.ring}, momentum ${t.weight?.momentum ?? 'new'}): ${clipT(t.shift, 600)} Why it matters: ${clipT(t.why_board, 500)} Our view: ${clipT(t.our_view, 400)}`);
  const al = alertsOf(ws, { bu: scope }).filter((a) => a.level !== 'note').slice(0, 8);
  if (al.length) lines.push(`Alerts${scope ? ` in ${UNIT_NAME[scope]}` : ''}: ${al.map((a) => `${a.kind} ${a.company?.name ?? a.trend?.name}: ${a.title}`).join('; ')}.`);
  let list = named;
  if (!list.length && /\b(competitor|customer|peer|peers|who|which)\b/.test(f)) {
    const role = /\bcustomer/.test(f) && !/\bcompetitor|\bpeer/.test(f) ? 'customer' : /\bcompetitor|\bpeer/.test(f) && !/\bcustomer/.test(f) ? 'competitor' : '';
    list = ws.companies.filter((c) => inUnit(c.units, scope) && (!role || c.role === role || c.role === 'both') && c.latest)
      .sort((a, b) => Number(b.p?.relevance ?? 0) - Number(a.p?.relevance ?? 0)).slice(0, 12);
  }
  const facts = list.map((c) => companyLine(c, ws, named.includes(c) || list.length <= 4));
  const sources = [...list.map((c) => ({ title: c.name, href: `/companies/${c.slug}` })), ...trends.map((t) => ({ title: t.name, href: `/radar/${t.slug}` }))];
  return { lines, facts, sources };
}

const SYSTEM = `You are the analyst behind the Fibers Radar. You answer questions for the strategy team of a polyester fibres business (units: Mobility, Lifestyle, Hygiene; Hygiene is the unit once called Nonwovens, so name the unit Hygiene), using ONLY the facts given below. They come from this site's radar of trends, the key moves of customers and competitors, their published results, official market series and, when given, our own unit's internal key data (write "our" for it, and set it against peers and the outlook when the question allows).
Rules: never invent a figure, a date, a cause or a company; if the facts do not answer, say plainly what is missing. Do not give investment advice. Never write "Automotive" for the unit: it is "Mobility".
Write for a busy executive who reads in 20 seconds, in exactly this shape and nothing else:
**One sentence that answers the question, with the key figure.**
KPI: label | value | change
(2 to 4 KPI lines, only figures from the facts; change as +x% or -x pts with its basis, e.g. "+12.9% y/y"; leave change empty if none)
## Why
- up to 3 bullets, each one fact with its figure or date
## For us
- up to 3 bullets: the read-across for Mobility, Lifestyle or Hygiene, only what the facts support
## Watch
- 1 or 2 bullets: what to check next, with a date if the facts give one
Each bullet at most 20 words. Keep periods exactly as written (Q3 2026, H1 FY2026): never add months to them. For year to date, add up the current year's quarters given in the figures and say you did. No other text, no preamble, no closing remark, no tables. Name companies and trends exactly as written. If the facts do not answer the question, write one sentence saying what is missing.`;

const today = () => new Date().toISOString().slice(0, 10);
async function underCap(db) {
  const cap = Number((await db.prepare(`SELECT value FROM radar_settings WHERE key = 'ask_daily'`).first().catch(() => null))?.value ?? ASK_DAILY);
  const key = `ask_count_${today()}`;
  const n = Number((await db.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(key).first().catch(() => null))?.value ?? 0);
  if (n >= cap) return false;
  if (!n) await db.prepare(`DELETE FROM radar_settings WHERE key LIKE 'ask_count_%' AND key != ?`).bind(key).run().catch(() => null);
  await db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, '1', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1, updated_at = datetime('now')`).bind(key).run();
  return true;
}


export async function askApi(request, env) {
  const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) return out({ error: 'Ask from this site.' }, 403);
  let q = '', bu = '', history = [];
  try {
    const b = await request.json();
    q = String(b.q ?? '').trim().slice(0, 400);
    bu = UNITS.some((u) => u.slug === b.bu) ? b.bu : '';
    // Earlier turns of the same topic, newest last: a follow-up ("why?", "and Kordsa?") is read with them.
    history = (Array.isArray(b.history) ? b.history : []).slice(-MAX_TURNS)
      .map((t) => ({ q: String(t?.q ?? '').trim().slice(0, 400), a: String(t?.a ?? '').trim().slice(0, 1200) })).filter((t) => t.q && t.a);
  } catch { /* empty */ }
  if (q.length < 3) return out({ error: 'Type a question of a few words.' }, 400);
  const ws = await workspace(env.DB);
  // The facts are picked from the whole topic, so companies and trends named earlier stay in view.
  const topic = [...history.map((t) => t.q), q].join(' \n ');
  const ctx = askContext(ws, topic, bu);
  const market = /\b(oil|brent|wti|gas|lng|energy|price|prices|cost|costs|feedstock|px|pta|meg|cotton|rubber|currenc|yuan|baht|rupee|dollar|euro|rate|rates|inflation|demand|production|output|macro|economy|market|markets)\b/i.test(topic) ? await marketBrief(env.DB, bu).catch(() => '') : '';
  // Our own key data (loaded in /admin/own), for the unit in question or every unit loaded.
  const units = UNITS.map((u) => u.slug).filter((u) => UNIT_WORDS[u].test(fold(topic)));
  const own = accessOn(env) ? await ownBrief(env.DB, units.length === 1 ? units[0] : bu).catch(() => '') : '';
  if (own) ctx.sources.unshift({ title: 'Our numbers', href: `/companies?tab=numbers${units.length === 1 ? `&bu=${units[0]}` : bu ? `&bu=${bu}` : ''}` });
  const facts = `${ctx.lines.join('\n')}\n${ctx.facts.length ? `Companies:\n${ctx.facts.join('\n')}` : 'No company named in the question.'}${market ? `\n${market}` : ''}${own ? `\n${own}` : ''}`;
  // Without the model, say so in one line and point to the pages that hold the facts; never dump the raw facts.
  const fallback = (why) => out({ q, answer: `${why}${ctx.sources.length ? ' The pages below hold the facts on your question.' : ''}`, sources: ctx.sources.slice(0, 12), fallback: true });
  try {
    if (!env.AI) return fallback('The assistant is not connected here.');
    if (!(await underCap(env.DB))) return fallback("Today's questions are used up (the daily limit keeps the radars inside the free AI allowance). Ask again tomorrow, or raise the limit in the admin under Site look.");
    const turns = history.flatMap((t) => [{ role: 'user', content: t.q }, { role: 'assistant', content: t.a }]);
    const ask = history.length ? `Facts:\n${facts}\n\nThis follows the conversation above; answer the follow-up from these facts.\nFollow-up: ${q}` : `Facts:\n${facts}\n\nQuestion: ${q}`;
    const model = await askModel(env.DB);
    const r = await env.AI.run(model, { messages: [{ role: 'system', content: SYSTEM }, ...turns, { role: 'user', content: ask }], temperature: 0.2, ...ASK_MODELS[model].opts });
    const answer = answerText(r).replace(/\bAutomotive\b/g, 'Mobility');
    if (!answer) throw new Error('empty answer');
    return out({ q, answer, sources: ctx.sources.slice(0, 12) });
  } catch (e) {
    console.error(JSON.stringify({ msg: 'ask failed', error: String(e) }));
    return fallback('The assistant is not available right now.');
  }
}
