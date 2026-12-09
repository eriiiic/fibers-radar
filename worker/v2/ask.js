// Ask the radar (POST /api/ask): a question answered only from the facts on this site, with the pages it used.
// The facts are picked by plain rules (companies, trends and units named in the question, alerts, the latest results),
// then one Workers AI call writes the answer. Free: it runs on the Workers AI allowance, capped per day
// (radar_settings `ask_daily`, default 40) so the radar's own agents keep their neurons. If the model fails or the cap
// is reached, the answer is the list of facts it would have used.
import { UNITS } from '../radar/packs.js';
import { workspace, inUnit } from './data.js';
import { alertsOf } from './alerts.js';
import { nextRelease } from './calendar.js';
import { UNIT_NAME } from './shell.js';
import { marketBrief } from '../markets/brief.js';

/** How many earlier turns of a topic go with a follow-up. */
export const MAX_TURNS = 4;
export const ASK_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const fold = (s) => ` ${String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
const first = (s) => String(s ?? '').split(/(?<=\.)\s/)[0];
const ROLE = { customer: 'customer', competitor: 'competitor', both: 'customer and competitor' };
const UNIT_WORDS = { automotive: /\b(mobility|mob|tyre|tire|airbag|automotive|cord)\b/, lifestyle: /\b(lifestyle|apparel|textile|ls|fashion)\b/, nonwovens: /\b(nonwoven|nonwovens|hygiene|nw|diaper|wipes)\b/ };
const STOP = new Set(['group', 'industries', 'industry', 'company', 'limited', 'corporation', 'international', 'holdings', 'global', 'the', 'and', 'textile', 'textiles', 'fibre', 'fibres', 'fiber', 'fibers', 'chemical', 'chemicals', 'polyester']);

/** A company in one line: role, units, latest results and what they mean for us, profile and recent moves. */
function companyLine(c, ws) {
  const parts = [`${c.name} (${ROLE[c.role] ?? c.role}; units ${c.units.map((u) => UNIT_NAME[u]).join(', ') || 'none'}${c.country ? `; ${c.country}` : ''})`];
  if (c.p?.headline) parts.push(`Profile: ${c.p.headline}`);
  if (c.latest) {
    const g = c.g;
    parts.push(`${c.latest.period} results${c.latest.published ? ` published ${c.latest.published}` : ''}: ${c.latest.headline || c.latest.title || ''}`.trim());
    if (g?.mg) parts.push(`${g.mg.name} ${g.mg.v}%${c.step ? ` (${c.step.chg > 0 ? '+' : ''}${c.step.chg} pts on the previous period)` : ''}`);
    if (g?.rev?.chg != null) parts.push(`Revenue ${g.rev.chg > 0 ? '+' : ''}${g.rev.chg}% on ${g.rev.vs}`);
    if (c.latest.readacross) parts.push(`For us (${c.latest.readacross.tone}): ${c.latest.readacross.text}`);
  }
  const n = c.listed ? nextRelease(c) : null;
  if (n) parts.push(`Next results ${n.period} expected about ${n.expected}${n.late ? ' (late)' : ''}`);
  const mv = ws.moves.filter((m) => m.company_slug === c.slug).slice(0, 3);
  if (mv.length) parts.push(`Moves: ${mv.map((m) => `${m.date ?? ''} ${m.impact} ${m.title}`.trim()).join('; ')}`);
  return parts.join('. ');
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
  for (const t of trends) lines.push(`Trend ${t.name} (${t.ring}): ${first(t.shift)} Why it matters: ${first(t.why_board)} Our view: ${first(t.our_view)}`);
  const al = alertsOf(ws, { bu: scope }).filter((a) => a.level !== 'note').slice(0, 8);
  if (al.length) lines.push(`Alerts${scope ? ` in ${UNIT_NAME[scope]}` : ''}: ${al.map((a) => `${a.kind} ${a.company?.name ?? a.trend?.name}: ${a.title}`).join('; ')}.`);
  let list = named;
  if (!list.length && /\b(competitor|customer|peer|peers|who|which)\b/.test(f)) {
    const role = /\bcustomer/.test(f) && !/\bcompetitor|\bpeer/.test(f) ? 'customer' : /\bcompetitor|\bpeer/.test(f) && !/\bcustomer/.test(f) ? 'competitor' : '';
    list = ws.companies.filter((c) => inUnit(c.units, scope) && (!role || c.role === role || c.role === 'both') && c.latest)
      .sort((a, b) => Number(b.p?.relevance ?? 0) - Number(a.p?.relevance ?? 0)).slice(0, 12);
  }
  const facts = list.map((c) => companyLine(c, ws));
  const sources = [...list.map((c) => ({ title: c.name, href: `/companies/${c.slug}` })), ...trends.map((t) => ({ title: t.name, href: `/radar/${t.slug}` }))];
  return { lines, facts, sources };
}

const SYSTEM = `You answer questions for the strategy team of a polyester fibres business (units: Mobility, Lifestyle, Nonwovens), using ONLY the facts given below. They come from this site's radar of trends, the key moves of customers and competitors, and their published results.
Rules: never invent a figure, a date or a company; if the facts do not answer, say what is missing. Do not give investment advice. Never write "Automotive" for the unit: it is "Mobility".
Write plain text, at most 140 words, short sentences; a dash list when you list companies. Name companies and trends exactly as written.`;

const today = () => new Date().toISOString().slice(0, 10);
async function underCap(db) {
  const cap = Number((await db.prepare(`SELECT value FROM radar_settings WHERE key = 'ask_daily'`).first().catch(() => null))?.value ?? 40);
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
  const facts = `${ctx.lines.join('\n')}\n${ctx.facts.length ? `Companies:\n${ctx.facts.join('\n')}` : 'No company named in the question.'}${market ? `\n${market}` : ''}`;
  const fallback = (why) => out({ q, answer: `${why} The facts it would have used:\n${[...ctx.facts.slice(0, 6), ...ctx.lines.slice(2, 4)].map((l) => `- ${l}`).join('\n')}`, sources: ctx.sources.slice(0, 12), fallback: true });
  try {
    if (!env.AI) return fallback('The assistant is not connected here.');
    if (!(await underCap(env.DB))) return fallback("Today's questions are used up, so the AI agents keep their allowance.");
    const turns = history.flatMap((t) => [{ role: 'user', content: t.q }, { role: 'assistant', content: t.a }]);
    const ask = history.length ? `Facts:\n${facts}\n\nThis follows the conversation above; answer the follow-up from these facts.\nFollow-up: ${q}` : `Facts:\n${facts}\n\nQuestion: ${q}`;
    const r = await env.AI.run(ASK_MODEL, { messages: [{ role: 'system', content: SYSTEM }, ...turns, { role: 'user', content: ask }], max_tokens: 450, temperature: 0.2 });
    const answer = String(r?.response ?? '').trim().replace(/\bAutomotive\b/g, 'Mobility');
    if (!answer) throw new Error('empty answer');
    return out({ q, answer, sources: ctx.sources.slice(0, 12) });
  } catch (e) {
    console.error(JSON.stringify({ msg: 'ask failed', error: String(e) }));
    return fallback('The assistant is not available right now.');
  }
}
