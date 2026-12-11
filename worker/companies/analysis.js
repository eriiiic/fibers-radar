// The automatic analysis of customers and competitors: what the monthly refresh writes besides the key moves.
//
//   Prompts     Editable prompts (key moves, company profile and SWOT, "what it adds up to", and the Claude task's),
//               kept in radar_settings as co_prompt:<role> with every version in radar_prompt_history (role co:<role>),
//               versioned on the agent pages like the radar's (kit radar-prompts.js, registered in admin/radar.js).
//               The charter of the radar comes first, then the prompt, then a fixed block naming the fields, so
//               that editing a prompt cannot break the reply's shape.
//   Run         Each monthly refresh (or "Run now") opens a run: the companies whose profile is older than their
//               newest report or key move are queued, and the insights are marked for a rewrite. Every Cron tick
//               works off a little of the queue, inside the radar's daily AI budget, until the run is done.
//   Proposals   Nothing is written straight onto the dashboard. Each result is a row in co_proposals with what it
//               replaces. It is applied at once or waits for approval, as set in the admin, and an applied one can
//               be undone. Another writer (a scheduled Claude task, for instance) can put rows in the same table:
//               the site checks and applies them the same way. Kinds: profile, insights, report, move.
import { BudgetError, callModel, estimateCall } from '../admin-kit/radar-ai.js';
import { neuronsToday, num, parse, prompts, radarSettings, setRadarSetting } from '../admin-kit/radar-db.js';
import { UNITS } from '../radar/packs.js';
import { cleanReport, getCompany, listCompanies, upsertReport } from './db.js';
import { cleanResult, saveResult } from './results.js';
import { cleanQuarter, ensureQuarterTable, getQuarter, saveQuarter } from './quarter.js';
import insights2 from './insights-2.json' with { type: 'json' };
import { MOVE_KINDS, POSTURES, SIGNALS, allMoves, cleanInsight, cleanMove, cleanProfile, ensureStrategy, getProfile, insertMove, insights, saveProfile } from './strategy.js';

export const ANALYSIS_ROLES = {
  moves: { label: 'Key moves', what: 'Turns a radar signal about a listed company into a key move.' },
  profile: { label: 'Company profile and SWOT', what: 'Rewrites a company\'s posture, headline and SWOT when a new report or move came in. Figures and scores are never changed by the model.' },
  insights: { label: 'What it adds up to', what: 'Rewrites the insights from all the moves and profiles.' },
  reports: { label: 'New reports', what: 'Finds and reads the annual and quarterly reports published since the last one read. Needs the web, so only the Claude task does it.', claude: true },
  quarter: { label: 'Quarter read-through', what: 'After a reporting season, writes one page per business unit on what customers\' and competitors\' results add up to, as the strategy team does. Only the Claude task does it.', claude: true },
};
// The unit is called Mobility everywhere a reader sees it; "automotive" is only its slug in the data.
const UNIT_TEXT = 'Mobility (tyre cord, airbag and seatbelt yarn; slug automotive), Lifestyle (apparel and home textile fibre and yarn; slug lifestyle) and Hygiene (hygiene fibre and spunmelt nonwovens; slug nonwovens; the unit once called Nonwovens: name it Hygiene)';
export const ANALYSIS_PROMPTS = {
  moves: `You keep the "key moves" list of a dashboard about the customers and competitors of a polyester fibres business with three units: ${UNIT_TEXT}. You are given signals the radar already kept, each tied to one company and its role (customer, competitor or both). For each, write one move.
- title: what the company did, one plain sentence of at most 18 words, with the figure or place if the signal gives one. No adjectives. Never invent a figure.
- means: what it means for the fibres business, one sentence of at most 25 words. Concrete: volume, price, an account, a region.
- impact: threat (it takes volume, price or an account from us, or strengthens a competitor against us), opportunity (it opens volume, price or an account), watch (unclear yet). A customer closing a plant we could supply is a threat; a competitor closing capacity is an opportunity.
- severity: 3 only for a move that changes a top account or a competitor's capacity in a material way, 1 for minor, otherwise 2.
Use only what the signal says.`,
  profile: `You keep the strategic profile of one company on a dashboard about the customers and competitors of a polyester fibres business with three units: ${UNIT_TEXT}. You are given the profile as it stands, the company's latest reports as they were read, and its recent key moves. Rewrite the profile so that it reflects the newest report and moves. Change only what the new material changes.
- headline: where the company stands now and what it means for us, one sentence of at most 30 words.
- posture: grow, defend, retrench, pivot or outsource, from what the company is doing, not what it says.
- signal: for us as a fibre supplier: threat, opportunity or watch.
- strengths, weaknesses: of the company itself. opportunities, threats: for us, from this company. At most 4 each, one short sentence each, with the figure when the material gives one.
- why: one sentence saying what changed since the profile was written, naming the report or move.
Treat the profile as a thesis about the company that each new report can confirm or break, as an analyst tracks a thesis:
- Keep a point unless the new material contradicts it, and weigh evidence against a point as carefully as evidence for it.
- In why, name the point the new material confirms or weakens.
- Tell a one-off item (a gain, a charge, a disposal) from a lasting change before you move posture or signal.
Use only the material given. Never invent a figure.`,
  insights: `You write "What it adds up to" on a dashboard about the customers and competitors of a polyester fibres business with three units: ${UNIT_TEXT}. You are given the key moves of the last twelve months and one line per company profile. Write 6 to 8 insights: patterns that several moves or companies show together, most important first.
- title: the pattern in at most 9 words, as a plain statement.
- text: 2 or 3 sentences, at most 70 words: what is happening, with the companies and figures from the material, then what it means for the fibres business.
- unit: the business unit it bears on, or "" when it runs across the business. At least four insights run across the business.
- companies: the short names (the slug given in brackets) of the companies it rests on, at least two.
One insight says where we stand ourselves, from our own profile line. Prefer patterns that figures from at least two companies show, and say so when the evidence is thin or comes from one quarter only. Use only the material given. Never invent a figure.`,
  reports: `You read the annual and quarterly reports of the customers and competitors of a polyester fibres business with three units: ${UNIT_TEXT}. For each company given, look on its investor pages for a report published after the last one read. Read the report itself, not a news story about it.
- figures: up to 6, each as what, value and an optional note: revenue, growth, margin, volumes, capacity, capital spending, in the company's own currency and words. Only figures printed in the report.
- takeaways: up to 5 short sentences on what the report means for a fibre supplier: demand, price pressure, plant moves, sourcing.
- quote: one sentence word for word from the report, or nothing. outlook: what the company says about the coming year.
- trends: the radar trends the report supports or cuts against, by their short name.
- confidence: high when you read the report itself, moderate when you read the company's own release, low otherwise.
- Read it the way the strategy team does: lead with the segment that matters to a fibre supplier (tyre cord, technical textiles, fibres and textiles, nonwovens, hygiene); give the margin on the company's own metric against the quarter before and the year before; split volume from price and mix; give growth in local currency and in US dollars when they differ; note inventory days building into a weak quarter, price increases negotiated or lagging, and new capacity with country and tonnes.
- Check that the report is dated after the period ended and is the report itself, not a preview, a call notice or an analyst note.
- Say whether a figure is reported or adjusted, and name one-off items (gains, charges, disposals, stock revaluation) apart from the run rate.
- Compare guidance with the guidance given a period before: raised, kept or cut, and say plainly when the company gives none.
- Turkish and Argentine companies report under hyperinflation accounting: use their own US dollar figures when they publish them. When a company gives only nine-month or half-year figures, derive the quarter (nine months minus first half) and say so.
Skip a company when no newer report is out. Never invent a figure; leave a field empty instead.`,
  quarter: `You write the quarter read-through of one business unit (${UNIT_TEXT}) of a polyester fibres business, after its customers and competitors have reported a quarter, the way its strategy team writes "What peers and customers are telling us". You are given the results blocks of the quarter for the unit's companies (figures, recap, outlook, what it means for us) and its live key moves.
- headline: what the quarter adds up to for the unit, one sentence of at most 40 words.
- signals: exactly 4, each a lead of at most 6 words and one sentence with the figures: demand, costs against prices, how peers' margins moved, where growth or capacity is moving.
- peers: a table of the competitors: company, margin metric (the company's own), last quarter, this quarter, change on a year before, inventory days a year before and now. Leave a cell empty when not given. Never mix metrics in one column without naming them.
- sections: 3 or 4 themes (margins, pricing, inventory, capacity), each 2 to 5 short items with names and figures.
- customers: for the customers, a table with the read for us of each (Positive, Neutral or Negative) and why.
- forUs: 3 or 4 items, what this means for the fibres business. actions: 3 to 5 suggested management actions.
- In the signals and sections, say who is gaining and who is losing (volume, share, margin) and why, and whether a move is shared by the industry or is one company's own.
- Check each company against what it guided the period before (ahead, in line, behind) when its block says so.
Compare like with like: say when a figure is in local currency or US dollars, derived, or for a different period. Never use our own unit's internal figures. Never invent a figure.`,
};
const TAIL = {
  reports: 'Fields: kind (annual or quarterly), period (such as FY2025 or Q3 2026), published (date), url, title, figures, takeaways, quote, outlook, trends (each with slug and stance: supports or challenges), confidence.',
  moves: `Fields: id (the signal's id), kind: ${Object.entries(MOVE_KINDS).map(([k, l]) => `${k} (${l.toLowerCase()})`).join(', ')}; impact; severity; unit: ${UNITS.map((u) => u.slug).join(', ')} or "" if several; title; means.`,
  profile: 'Fields: headline, posture, signal, strengths, weaknesses, opportunities, threats, why.',
  quarter: 'Fields: unit, period (such as Q4 2026), published (date), title, headline, signals (lead, text), peers (title, cols, rows, note), sections (title, items), customers (title, cols, rows, note), forUs (lead, text), actions (lead, text), basis.',
  insights: 'Fields: insights, each with title, text, unit and companies.',
};
/**
 * Reply allowance per role, in tokens. The first-choice model (gpt-oss-120b) thinks before it answers and the thinking
 * counts in the allowance: at 1,100 and 1,800 the only profile and key-moves calls made so far were cut off mid-answer
 * (radar_calls 323 and 301). A call costs what it uses, not what it is allowed.
 */
export const REPLY_ROOM = { moves: 3500, profile: 3000, insights: 4000 };
const RULES = 'In sentences the first unit is Mobility, never Automotive. No advice on shares. Never suggest coordinating with competitors. Reply with JSON only.';
const arr = { type: 'array', items: { type: 'string' } };
export const ANALYSIS_SCHEMAS = {
  moves: { type: 'object', additionalProperties: false, required: ['moves'], properties: { moves: { type: 'array', items: { type: 'object', additionalProperties: false,
    required: ['id', 'kind', 'impact', 'severity', 'unit', 'title', 'means'], properties: { id: { type: 'integer' }, kind: { type: 'string', enum: Object.keys(MOVE_KINDS) }, impact: { type: 'string', enum: Object.keys(SIGNALS) },
      severity: { type: 'integer', enum: [1, 2, 3] }, unit: { type: 'string', enum: [...UNITS.map((u) => u.slug), ''] }, title: { type: 'string' }, means: { type: 'string' } } } } } },
  profile: { type: 'object', additionalProperties: false, required: ['headline', 'posture', 'signal', 'strengths', 'weaknesses', 'opportunities', 'threats', 'why'],
    properties: { headline: { type: 'string' }, posture: { type: 'string', enum: Object.keys(POSTURES) }, signal: { type: 'string', enum: Object.keys(SIGNALS) }, strengths: arr, weaknesses: arr, opportunities: arr, threats: arr, why: { type: 'string' } } },
  insights: { type: 'object', additionalProperties: false, required: ['insights'], properties: { insights: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['title', 'text', 'unit', 'companies'],
    properties: { title: { type: 'string' }, text: { type: 'string' }, unit: { type: 'string', enum: [...UNITS.map((u) => u.slug), ''] }, companies: arr } } } } },
};

// co_engine: who writes profiles, insights and reports. "site" (the default since 10 Dec 2026, when every agent moved
// to Workers AI): the site's own free model. "claude": a scheduled Claude task, through co_proposals (the site then only
// words the key moves and applies what the task proposes); that task is paused.
// co_ai_room: neurons of the radar's daily budget (at most 40% of it) the profile and insights writers leave for the radar's own work, so
// that a monthly run never stops the scout and the analyst; the run goes on at the next tick or day that has room.
export const ANALYSIS_DEFAULTS = { co_engine: 'site', co_ai_task: 'on', co_ai_profiles: 'on', co_ai_insights: 'on', co_ai_reports: 'on', co_ai_auto: 'on', co_ai_batch: '2', co_ai_room: '800' };
/**
 * Workers AI models of the profile and insights writers, first choice first, unless set on their agent page
 * (co_models:<role>). Picked on 11 Dec 2026 by running candidates on the same live inputs (Pirelli's profile, the
 * insights): DeepSeek V4.1 Flash kept every figure from the material, put each insight under the right unit and wrote
 * the sharpest "what it means for us", in 4 to 9 s, about 110 neurons a profile and 475 for the insights. gpt-oss 120B
 * padded each SWOT list to 4 generic points (18 s, 186 neurons); Gemma 4 (31 and 149 neurons) was thin and filed a
 * Mobility insight under Lifestyle.
 */
export const WRITER_MODELS = {
  profile: ['@cf/deepseek-ai/deepseek-v4.1-flash-1017', '@cf/openai/gpt-oss-120b', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'],
  insights: ['@cf/deepseek-ai/deepseek-v4.1-flash-1017', '@cf/openai/gpt-oss-120b', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'],
};
const PER_RUN_MAX = 12; // companies queued by one run

const DDL = `CREATE TABLE IF NOT EXISTS co_proposals (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, company TEXT, data TEXT NOT NULL, before TEXT, why TEXT,
  status TEXT NOT NULL DEFAULT 'proposed', added_by TEXT, note TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), decided_at TEXT)`;
let ready = new WeakSet(); // per database (one in production; one per test)
export async function ensureAnalysis(db) {
  if (!db || ready.has(db)) return;
  await ensureStrategy(db);
  await db.prepare(DDL).run();
  ready.add(db);
  // The insights from the competitor review of November 2026 go on the dashboard once, as an applied proposal, so
  // the admin page can put the earlier ones back.
  const K = 'co_insights_2';
  const won = await db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, 'done', datetime('now')) ON CONFLICT(key) DO NOTHING`).bind(K).run().catch(() => null);
  if (won?.meta?.changes) {
    const r = await db.prepare(`INSERT INTO co_proposals (kind, company, data, why, added_by) VALUES ('insights', NULL, ?, ?, 'claude') RETURNING id`).bind(JSON.stringify({ insights: insights2.insights }), 'Competitor intelligence review, 25 Nov 2026').first();
    if (r?.id) await applyProposal(db, r.id);
  }
  await writeBrief(db).catch(() => {});
}
/** Tests only. */
export const forgetAnalysis = () => { ready = new WeakSet(); };

export async function analysisSettings(db) {
  const rows = (await db.prepare(`SELECT key, value FROM radar_settings WHERE key LIKE 'co_ai%' OR key LIKE 'co_prompt%' OR key LIKE 'co_models%' OR key IN ('co_run', 'co_engine')`).all()).results;
  const s = { ...ANALYSIS_DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
  return { ...s, batch: Math.min(5, Math.max(1, Number(s.co_ai_batch) || 2)), run: parse(s.co_run, null), last: parse(s.co_ai_last, null), taskLast: parse(s.co_ai_task_last, null) };
}
/** The prompt in force for a role, its version (0 = the built-in one) and the whole system text sent to the model. */
export function promptFor(s, role, charter = '') {
  const text = s[`co_prompt:${role}`] || ANALYSIS_PROMPTS[role];
  return { text, version: Number(s[`co_prompt_v:${role}`] || 0), custom: Boolean(s[`co_prompt:${role}`]), system: `${charter ? `${charter}\n\n` : ''}${text}\n\n${TAIL[role]}\n${RULES}` };
}
/** The whole system text for a role with a given prompt text (the admin's "Test on a sample" sends it as a run would). */
export const systemFor = (role, text, charter = '') => `${charter ? `${charter}\n\n` : ''}${text}\n\n${TAIL[role]}\n${RULES}`;
/** A sample input for the profile writer: the first company with a profile, as a run builds it. */
export async function profileSample(db) {
  const row = await db.prepare(`SELECT c.slug FROM co_profiles p JOIN co_companies c ON c.id = p.company_id ORDER BY COALESCE(p.updated_at, '') DESC LIMIT 1`).first().catch(() => null);
  const c = row?.slug ? await getCompany(db, 'slug', row.slug) : (await listCompanies(db))[0];
  return c ? (await profileUser(db, c)).user : '';
}
export const insightsSample = (db) => insightsUser(db);
/**
 * The brief of the Claude task, kept in radar_settings as co_brief so that the task reads the prompts in force
 * (edited or built-in) from the database, where it also writes. Rewritten whenever a prompt is saved.
 */
export async function writeBrief(db) {
  const s = await analysisSettings(db);
  const charter = (await prompts(db, await radarSettings(db))).charter;
  const part = (role) => `## ${ANALYSIS_ROLES[role].label} (prompt version ${promptFor(s, role).version})\n${promptFor(s, role).text}\n${TAIL[role]}`;
  const brief = `# Charter\n${charter}\n${RULES.replace(' Reply with JSON only.', '')}\n\n${['reports', 'profile', 'insights', 'moves', 'quarter'].map(part).join('\n\n')}

# Writing
Write nothing onto the dashboard tables. Every result is one row in co_proposals: kind, company (the slug in co_companies, empty for insights), data (JSON), why (one sentence on what changed and the source), added_by 'claude'. The site checks each row and publishes it.
- kind report: data holds the report fields above.
- kind profile: data holds headline, posture (${Object.keys(POSTURES).join(', ')}), signal (${Object.keys(SIGNALS).join(', ')}), strengths, weaknesses, opportunities, threats. Figures and scores are not yours to change.
- kind insights: data holds insights, the whole new list; it replaces the list in co_insights.
- kind move: data holds date, kind (${Object.keys(MOVE_KINDS).join(', ')}), impact, severity (1 to 3), unit, title, means, url. Only for a move a report reveals that is not yet in co_moves.
- kind quarter: company empty; data holds the quarter read-through fields above for one unit. Write one per unit once most of the unit's key companies have reported the quarter (about six weeks after quarter end), and not again for a unit and period already in co_quarter. Once the three units are written for a period, write one more with unit \"fibers\": the bulletin for the whole Fibers business, drawn from the three (no peers or customers table; fit holds one entry per unit).`;
  await setRadarSetting(db, 'co_brief', brief);
  return brief;
}
/** Whether the Claude task has work this month: asked for by hand, or the day is reached and the month not done. */
export function taskDue(s, day, now = new Date()) {
  if (s.co_engine !== 'claude' || s.co_ai_task === 'off') return false;
  return s.co_ai_request === 'on' || (now.getUTCDate() >= day && s.co_ai_month !== now.toISOString().slice(0, 7));
}

const TASK_STAGES = ['reports', 'profiles', 'insights', 'done'];
/** When the Claude task next starts: every day at 13:37 in Bangkok (06:37 UTC). */
export function nextTaskStart(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 6, 37));
  if (d <= now) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}
/**
 * Where a run stands, as steps for the progress bar: each { label, state: done | now | todo, note }. With the Claude
 * task as the writer the run starts when it is asked for (or due) and ends when the site has published what the task
 * proposed; the task says where it is in co_ai_progress. With the site model, the steps are the open run's.
 */
export async function runProgress(db, o = {}) {
  await ensureAnalysis(db);
  const s = await analysisSettings(db);
  const now = o.now ?? new Date();
  const waiting = (await db.prepare(`SELECT COUNT(*) AS c FROM co_proposals WHERE status = 'proposed'`).first()).c;
  const steps = [];
  const add = (label, state, note = '') => steps.push({ label, state, note });
  let active = false;
  if (s.co_engine !== 'claude') {
    const r = s.run;
    active = Boolean(r);
    if (r) {
      add('Key moves refreshed from the radar', 'done');
      add('Company profiles and SWOT', r.queue.length ? 'now' : 'done', `${r.total - r.queue.length} of ${r.total} read`);
      add('"What it adds up to" rewritten', r.insights ? (r.queue.length ? 'todo' : 'now') : 'done');
      add(s.co_ai_auto === 'on' ? 'Published' : 'Waiting for your approval', 'todo', waiting ? `${waiting} waiting` : '');
    }
  } else {
    const asked = s.co_ai_request === 'on';
    const since = Date.parse(s.co_ai_request_at ?? '') || 0;
    const p = parse(s.co_ai_progress, null);
    const fresh = p && (Date.parse(p.at ?? '') || 0) >= since && now - (Date.parse(p.at ?? '') || 0) < 6 * 36e5;
    const at = fresh ? TASK_STAGES.indexOf(p.stage) : -1;
    const working = fresh && at >= 0 && at < 3;
    const publishing = fresh && at === 3 && waiting > 0;
    active = s.co_ai_task !== 'off' && (asked || working || publishing);
    if (active) {
      const st = (i) => (at > i ? 'done' : at === i ? 'now' : 'todo');
      add('Key moves refreshed from the radar', 'done');
      add('Claude task starts', at >= 0 ? 'done' : 'now', at >= 0 ? '' : `next start ${nextTaskStart(now).toISOString().slice(0, 16).replace('T', ' ')} UTC (it starts once a day)`);
      add('New reports found and read', s.co_ai_reports === 'off' ? 'done' : st(0), at === 0 ? String(p.note ?? '') : s.co_ai_reports === 'off' ? 'switched off' : '');
      add('Company profiles and SWOT updated', s.co_ai_profiles === 'off' ? 'done' : st(1), at === 1 ? String(p.note ?? '') : s.co_ai_profiles === 'off' ? 'switched off' : '');
      add('"What it adds up to" rewritten', s.co_ai_insights === 'off' ? 'done' : st(2), at === 2 ? String(p.note ?? '') : s.co_ai_insights === 'off' ? 'switched off' : '');
      add(s.co_ai_auto === 'on' ? 'Checked and published by the site' : 'Waiting for your approval', at === 3 ? 'now' : 'todo', at === 3 ? `${waiting} left${s.co_ai_auto === 'on' ? ', published within 30 minutes' : ''}` : '');
    }
  }
  const done = steps.filter((x) => x.state === 'done').length + (steps.some((x) => x.state === 'now') ? 0.5 : 0);
  return { active, steps, pct: steps.length ? Math.round((done / steps.length) * 100) : 0 };
}

/** What a model call needs for one role: the system text, the models and the budget. */
export async function modelSetup(db, role) {
  const rs = await radarSettings(db);
  const p = await prompts(db, rs);
  const s = await analysisSettings(db);
  const pr = promptFor(s, role, p.charter);
  return { system: pr.system, promptVersion: pr.version, models: modelsFor(s, role, p.models.analyst), budget: num(rs, 'daily_neurons'), schema: ANALYSIS_SCHEMAS[role] };
}
const cfModels = (v) => String(v ?? '').split(/[\s,]+/).filter((x) => x.startsWith('@cf/') || x.startsWith('@hf/'));
/** The models of a role: its own pick (co_models:<role>), else the writers' default, else the shared co_models, else the analyst's. */
export function modelsFor(s, role, analyst = []) {
  const mine = cfModels(s[`co_models:${role}`]);
  if (mine.length) return mine;
  if (WRITER_MODELS[role]) return WRITER_MODELS[role];
  const shared = cfModels(s.co_models);
  return shared.length ? shared : analyst;
}
/**
 * Refuses a writer's call that would eat into what is left of today's budget for the radar itself (co_ai_room).
 * Thrown as a BudgetError, so the run stays open and goes on later.
 */
async function leaveRoom(db, s, m, user, maxTokens, what) {
  if (!m.budget) return;
  // At most 40% of the budget, so that a small budget still leaves the writers something.
  const room = Math.round(Math.min(Math.max(0, Number(s.co_ai_room) || 0), m.budget * 0.4));
  const spent = await neuronsToday(db);
  const est = Math.round(estimateCall(m.models[0] ?? '', m.system, user, maxTokens));
  if (spent + est > m.budget - room) throw new BudgetError(`a call for ${what} (about ${est} neurons) would leave less than the ${room} neurons kept for the radar today (${Math.round(spent)} of ${m.budget} used)`);
}

// ---- Proposals --------------------------------------------------------------------------------------------------

const SWOT = ['strengths', 'weaknesses', 'opportunities', 'threats'];
/** The part of a profile a writer may change. Figures, labels, relevance and scores stay as they are. */
const profilePart = (p = {}) => { const c = cleanProfile(p); return { headline: c.headline, posture: c.posture, signal: c.signal, ...Object.fromEntries(SWOT.map((k) => [k, c[k]])) }; };
const insightRows = (rows) => rows.map((i) => ({ unit: i.unit, title: i.title, text: i.text, companies: Array.isArray(i.companies) ? i.companies : parse(i.companies, []), sort: i.sort }));

export async function listProposals(db, status, limit = 30) {
  return (await db.prepare(`SELECT * FROM co_proposals WHERE status = ? ORDER BY id DESC LIMIT ?`).bind(status, limit).all()).results.map((r) => ({ ...r, data: parse(r.data, {}), before: parse(r.before, null) }));
}
const decide = (db, id, status, note = null, before) => (before === undefined
  ? db.prepare(`UPDATE co_proposals SET status = ?, note = ?, decided_at = datetime('now') WHERE id = ?`).bind(status, note, id)
  : db.prepare(`UPDATE co_proposals SET status = ?, note = ?, before = ?, decided_at = datetime('now') WHERE id = ?`).bind(status, note, JSON.stringify(before), id));

async function writeInsights(db, list) {
  const rows = list.map((i, n) => cleanInsight({ ...i, cos: i.companies ?? i.cos, sort: n })).filter((i) => i.title && i.text);
  if (rows.length < 3) return 0;
  await db.batch([db.prepare(`DELETE FROM co_insights`), ...rows.map((x) => db.prepare(`INSERT INTO co_insights (unit, title, text, companies, sort, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))`).bind(x.unit, x.title, x.text, x.companies, x.sort))]);
  return rows.length;
}
/** Puts one proposal on the dashboard, keeping what it replaces. Returns '' or why it could not be applied. */
export async function applyProposal(db, id) {
  await ensureAnalysis(db);
  const r = await db.prepare(`SELECT * FROM co_proposals WHERE id = ?`).bind(id).first();
  if (!r || r.status !== 'proposed') return 'This proposal is no longer waiting.';
  const d = parse(r.data, {});
  const fail = async (why) => { await decide(db, id, 'dismissed', why).run(); return why; };
  if (r.kind === 'insights') {
    const before = insightRows(await insights(db));
    if (!(await writeInsights(db, Array.isArray(d.insights) ? d.insights : []))) return fail('Fewer than three usable insights.');
    await decide(db, id, 'applied', null, { insights: before }).run();
    return '';
  }
  if (r.kind === 'quarter') {
    await ensureQuarterTable(db);
    const q = cleanQuarter(d);
    if (!q || !q.headline) return fail('A read-through needs a unit, a period and a headline.');
    const prev = await getQuarter(db, q.unit, q.period);
    await db.batch([saveQuarter(db, q, r.added_by ?? 'claude'), decide(db, id, 'applied', null, prev ?? { none: { unit: q.unit, period: q.period } })]);
    return '';
  }
  const c = await getCompany(db, 'slug', r.company);
  if (!c) return fail('The company is not on the list.');
  if (r.kind === 'profile') {
    const cur = (await getProfile(db, c.id)) ?? {};
    const part = profilePart(d);
    if (!part.headline) return fail('No headline.');
    for (const k of ['posture', 'signal']) if (!part[k]) part[k] = cur[k] ?? null;
    for (const k of SWOT) if (!part[k]?.length && cur[k]?.length) part[k] = cur[k];
    await db.batch([saveProfile(db, c.id, cleanProfile({ ...cur, ...part })), decide(db, id, 'applied', null, profilePart(cur))]);
    return '';
  }
  if (r.kind === 'report') {
    const rep = cleanReport(d);
    if (!rep.period || !rep.url) return fail('A report needs a period and an address.');
    await db.batch([upsertReport(db, c.slug, rep, r.added_by ?? 'analysis'), decide(db, id, 'applied')]);
    return '';
  }
  if (r.kind === 'move') {
    const m = cleanMove({ ...d, status: 'live' });
    if (!m.title) return fail('No title.');
    if (m.url && (await db.prepare(`SELECT 1 FROM co_moves WHERE url = ? AND company_id = ?`).bind(m.url, c.id).first())) return fail('A move with this source is already on the list.');
    await db.batch([insertMove(db, c.slug, m, r.added_by ?? 'analysis'), decide(db, id, 'applied')]);
    return '';
  }
  if (r.kind === 'results') {
    const x = cleanResult(d);
    if (!x) return fail('No period.');
    const prev = await db.prepare(`SELECT data FROM co_results WHERE company_id = ? AND period = ?`).bind(c.id, x.period).first();
    await db.batch([saveResult(db, c.slug, x, r.added_by ?? 'agent'), decide(db, id, 'applied', null, prev ? parse(prev.data, null) : { none: x.period })]);
    return '';
  }
  return fail('Unknown kind.');
}
/** A results block written by the results agent, as a proposal; published at once when `auto`. Returns its id. */
export async function proposeResults(db, slug, entry, why, auto) {
  await ensureAnalysis(db);
  const pid = (await db.prepare(`INSERT INTO co_proposals (kind, company, data, why, added_by) VALUES ('results', ?, ?, ?, 'agent') RETURNING id`).bind(slug, JSON.stringify(entry), String(why ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || null).first())?.id;
  if (auto) await applyProposal(db, pid);
  return pid;
}
export async function dismissProposal(db, id) {
  await ensureAnalysis(db);
  const r = await db.prepare(`SELECT kind, company FROM co_proposals WHERE id = ? AND status = 'proposed'`).bind(id).first();
  if (!r) return;
  await decide(db, id, 'dismissed').run();
  // The profile was read against what is there now: it is not asked again until a new report or move comes in.
  if (r.kind === 'profile') await db.prepare(`UPDATE co_profiles SET updated_at = datetime('now') WHERE company_id = (SELECT id FROM co_companies WHERE slug = ?)`).bind(r.company).run();
}
/** Puts back what an applied profile or insights proposal replaced. */
export async function undoProposal(db, id) {
  await ensureAnalysis(db);
  const r = await db.prepare(`SELECT * FROM co_proposals WHERE id = ?`).bind(id).first();
  const before = parse(r?.before, null);
  if (!r || r.status !== 'applied' || !before) return 'Nothing to put back.';
  if (r.kind === 'insights') { if (!(await writeInsights(db, before.insights ?? []))) return 'Nothing to put back.'; }
  else if (r.kind === 'quarter') {
    if (before.none) await db.prepare(`DELETE FROM co_quarter WHERE unit = ? AND period = ?`).bind(before.none.unit, before.none.period).run();
    else { const q = cleanQuarter(before); if (q) await saveQuarter(db, q, 'restored').run(); }
  }
  else if (r.kind === 'profile') {
    const c = await getCompany(db, 'slug', r.company);
    if (!c) return 'The company is not on the list.';
    await saveProfile(db, c.id, cleanProfile({ ...((await getProfile(db, c.id)) ?? {}), ...before })).run();
  } else if (r.kind === 'results') {
    const c = await getCompany(db, 'slug', r.company);
    if (!c) return 'The company is not on the list.';
    if (before.none) await db.prepare(`DELETE FROM co_results WHERE company_id = ? AND period = ?`).bind(c.id, before.none).run();
    else await saveResult(db, c.slug, before, 'restored').run();
  } else return 'Nothing to put back.';
  await decide(db, id, 'undone').run();
  return '';
}
const propose = (db, kind, company, data, before, why, by) => db.prepare(`INSERT INTO co_proposals (kind, company, data, before, why, added_by) VALUES (?, ?, ?, ?, ?, ?)`)
  .bind(kind, company, JSON.stringify(data), before ? JSON.stringify(before) : null, String(why ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || null, by);

// ---- The run ----------------------------------------------------------------------------------------------------

/** Companies whose profile is older than their newest report or live move, and that have no proposal waiting. */
export async function staleProfiles(db, limit = PER_RUN_MAX) {
  return (await db.prepare(`SELECT c.id, c.slug, c.name FROM co_companies c JOIN co_profiles p ON p.company_id = c.id
    WHERE c.active = 1 AND NOT EXISTS (SELECT 1 FROM co_proposals x WHERE x.kind = 'profile' AND x.company = c.slug AND x.status = 'proposed')
      AND (EXISTS (SELECT 1 FROM co_reports r WHERE r.company_id = c.id AND r.created_at > COALESCE(p.updated_at, ''))
        OR EXISTS (SELECT 1 FROM co_moves m WHERE m.company_id = c.id AND m.status = 'live' AND m.created_at > COALESCE(p.updated_at, '')))
    ORDER BY p.updated_at LIMIT ?`).bind(limit).all()).results;
}
/** Opens a run: queues the stale profiles and, when something changed (or when asked), the insights. */
export async function openRun(db, o = {}) {
  await ensureAnalysis(db);
  const s = await analysisSettings(db);
  // With the Claude task as the writer, the site has nothing to write itself: it only applies what the task proposes.
  if (s.co_engine === 'claude') { await setRadarSetting(db, 'co_run', null); return { queue: [], total: 0, insights: false }; }
  const queue = s.co_ai_profiles === 'off' ? [] : (await staleProfiles(db)).map((c) => c.slug);
  const doInsights = s.co_ai_insights !== 'off' && Boolean(o.insights || queue.length || o.moves);
  const run = { at: (o.now ?? new Date()).toISOString(), queue, total: queue.length, insights: doInsights, done: 0, proposed: 0, applied: 0, notes: [] };
  if (!queue.length && !doInsights) { await setRadarSetting(db, 'co_run', null); return run; }
  await setRadarSetting(db, 'co_run', JSON.stringify(run));
  return run;
}

const fmtReport = (r) => `${r.kind === 'annual' ? 'Annual report' : 'Quarterly results'} ${r.period}${r.published ? ` (published ${r.published})` : ''}
Figures: ${r.figures.map((g) => `${g.what} ${g.value}`).join('; ') || 'none noted'}
What it means: ${r.takeaways.join(' ') || 'n/a'}${r.outlook ? `\nOutlook: ${r.outlook}` : ''}`;
async function profileUser(db, c) {
  const cur = (await getProfile(db, c.id)) ?? {};
  const moves = (await db.prepare(`SELECT date, period, kind, impact, title, means FROM co_moves WHERE company_id = ? AND status = 'live' ORDER BY COALESCE(date, '') DESC, id DESC LIMIT 6`).bind(c.id).all()).results;
  return { cur, user: `Company: ${c.name} (${c.role}; units: ${c.units.join(', ') || 'n/a'}${c.country ? `; ${c.country}` : ''})${c.what ? `\nWhat it is: ${c.what}` : ''}

Profile as it stands:
${JSON.stringify(profilePart(cur))}
Published figures (do not change): revenue ${cur.usd ?? 'n/a'} USD bn; growth ${cur.growth ?? 'n/a'}% (${cur.growth_label ?? ''}); margin ${cur.margin ?? 'n/a'}% (${cur.margin_label ?? ''})

Latest reports, newest first:
${c.reports.slice(0, 2).map(fmtReport).join('\n\n') || 'None read.'}

Recent key moves, newest first:
${moves.map((m) => `${m.date ?? m.period ?? ''} | ${MOVE_KINDS[m.kind] ?? m.kind}, ${m.impact} for us | ${m.title}${m.means ? ` | ${m.means}` : ''}`).join('\n') || 'None.'}` };
}
/** The latest market figures, as a block for a prompt ('' when there are none yet). */
async function marketPart(db, bu = '') {
  const { marketBrief } = await import('../markets/brief.js');
  const b = await marketBrief(db, bu).catch(() => '');
  // Our own key data, when loaded (/admin/own): the reading can set peers and the outlook against our own figures.
  const { ownBrief } = await import('../own/index.js');
  const o = await ownBrief(db, bu).catch(() => '');
  return `${b ? `\n\n${b}` : ''}${o ? `\n\n${o}` : ''}`;
}

async function insightsUser(db) {
  const cos = await listCompanies(db);
  const profiles = new Map((await db.prepare(`SELECT company_id, data FROM co_profiles`).all()).results.map((r) => [r.company_id, parse(r.data, {})]));
  const since = new Date(Date.now() - 366 * 864e5).toISOString().slice(0, 10);
  const moves = (await allMoves(db)).filter((m) => !m.date || m.date >= since).slice(0, 45);
  const own = parse((await db.prepare(`SELECT data FROM co_strategy WHERE key = 'own'`).first())?.data, {});
  return `Us: ${own.name ?? 'IVL Fibers'}: ${own.headline ?? ''} Weaknesses: ${(own.weaknesses ?? []).join(' ')} Strengths: ${(own.strengths ?? []).join(' ')}

Company profiles:
${cos.filter((c) => profiles.get(c.id)?.headline).map((c) => { const p = profiles.get(c.id); return `[${c.slug}] ${c.name} (${c.role}; ${c.units.join(', ')}): ${p.posture ?? ''}, ${p.signal ?? ''} for us. ${p.headline}`; }).join('\n')}

Key moves, newest first:
${moves.map((m) => `${m.date ?? m.period ?? ''} | [${m.company_slug}] ${m.company} (${m.role}) | ${MOVE_KINDS[m.kind] ?? m.kind}, ${m.impact}${m.unit ? `, ${m.unit}` : ''} | ${m.title}`).join('\n')}${await marketPart(db)}`;
}

/**
 * One Cron tick of the analysis: applies what other writers proposed (when set to apply at once), then works off a
 * little of the open run. Never throws.
 */
export async function analysisTick(env, o = {}) {
  const db = env.DB;
  const out = { calls: 0, proposed: 0, applied: 0, note: '' };
  try {
    await ensureAnalysis(db);
    let s = await analysisSettings(db);
    const auto = s.co_ai_auto === 'on';
    if (auto) for (const p of (await listProposals(db, 'proposed', 20)).reverse()) if (!(await applyProposal(db, p.id))) out.applied++;
    const run = s.run;
    if (!run || (!run.queue?.length && !run.insights)) return out;
    if (!env.AI) { run.notes = ['No model is bound to the site, so nothing was written.']; run.queue = []; run.insights = false; }
    const settle = async (pid) => { out.proposed++; run.proposed++; if (auto && !(await applyProposal(db, pid))) { out.applied++; run.applied++; } };
    let left = o.batch ?? s.batch;
    try {
      while (left > 0 && run.queue.length) {
        const slug = run.queue[0];
        const c = await getCompany(db, 'slug', slug);
        if (c) {
          const { cur, user } = await profileUser(db, c);
          const m = await modelSetup(db, 'profile');
          await leaveRoom(db, s, m, user, REPLY_ROOM.profile, `${c.name}'s profile`);
          out.calls++;
          const r = await callModel(env.AI, db, { role: 'co-profile', ...m, user, maxTokens: REPLY_ROOM.profile, validate: (d) => (String(d?.headline ?? '').trim().length > 20 ? null : 'no headline') });
          const part = profilePart(r.data);
          const before = profilePart(cur);
          if (JSON.stringify(part) !== JSON.stringify(before)) await settle((await propose(db, 'profile', c.slug, part, before, r.data.why, 'analysis').run()).meta.last_row_id);
          // Read once: the profile counts as up to date even when the model changed nothing, or it would be asked again.
          else await db.prepare(`UPDATE co_profiles SET updated_at = datetime('now') WHERE company_id = ?`).bind(c.id).run();
        }
        run.queue.shift(); run.done++; left--;
      }
      if (left > 0 && !run.queue.length && run.insights) {
        const m = await modelSetup(db, 'insights');
        const user = await insightsUser(db);
        await leaveRoom(db, s, m, user, REPLY_ROOM.insights, 'the insights');
        out.calls++;
        const r = await callModel(env.AI, db, { role: 'co-insights', ...m, user, maxTokens: REPLY_ROOM.insights, validate: (d) => (Array.isArray(d?.insights) && d.insights.filter((i) => i?.title && i?.text).length >= 3 ? null : 'fewer than three insights') });
        await settle((await propose(db, 'insights', null, { insights: r.data.insights.slice(0, 10) }, null, 'Rewritten from the moves and profiles as they stand.', 'analysis').run()).meta.last_row_id);
        run.insights = false;
      }
    } catch (e) {
      // Out of budget: the run stays open and goes on tomorrow. Anything else: that step is dropped so the run can end.
      if (e instanceof BudgetError) out.note = `AI budget: ${e.message}. The run goes on at the next tick that has budget.`;
      else { out.note = `${run.queue.length ? `Profile of ${run.queue[0]}` : 'Insights'}: the model could not be used (${String(e?.message ?? e).slice(0, 140)}).`; if (run.queue.length) { run.queue.shift(); run.done++; } else run.insights = false; }
      run.notes = [...(run.notes ?? []), out.note].slice(-4);
    }
    const over = !run.queue.length && !run.insights;
    if (over) { run.ended = new Date().toISOString(); await setRadarSetting(db, 'co_ai_last', JSON.stringify(run)); }
    await setRadarSetting(db, 'co_run', over ? null : JSON.stringify(run));
  } catch (e) {
    out.note = `Analysis failed: ${String(e?.message ?? e).slice(0, 200)}`;
  }
  return out;
}
