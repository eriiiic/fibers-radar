// Shared admin kit: the AI agents view (models, prompts, workflow, schedule). See README.md, "AI agents".
// Do not edit a copy of this file in a site's repo: change it in eriiiic/dashboard admin-kit/ and sync it.
//
// This file has no site profile in it, so the dashboard and every site can use it:
//   MODEL_CATALOG    every model an agent can be given, by tier: the free Workers AI allowance, the owner's Claude plan
//                    (Claude Code in a GitHub Action, no per-call cost) and the paid API (shown with its price, never enabled)
//   readAgents()     checks the GET /admin/radar/agents.json format (AGENTS_FORMAT) a site answers
//   agentMap()       the workflow drawing: lanes of steps, each agent with its model, tier and schedule
//   weekGrid()       who works on which weekday (UTC)
//   modelPicker()    the pick-from-list model choice (first choice, then fallbacks), paid options shown but disabled
//   catalogueTable() the models side by side: tier, cost a call, free calls a day
// The site side (settings, prompts, saving) is in radar-agents.js.

import { esc, n, pill, tbl } from './ui.js';

export const AGENTS_FORMAT = 1;
/** Workers AI gives each Cloudflare account this many neurons a day at no cost; above it, 1,000 neurons cost $0.011. */
export const FREE_DAY = 10000;
const NEURON_USD = 0.011 / 1000;
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The three ways a model can be paid for. */
export const TIERS = {
  free: { label: 'Free allowance', short: 'Free', note: 'Workers AI: 10,000 neurons a day for the whole Cloudflare account, no bill below that; on Workers Paid, above it 1,000 neurons cost $0.011.' },
  plan: { label: 'Claude plan', short: 'Plan', note: 'Claude Code in a GitHub Action, signed in with your Claude plan: no per-call cost, counts toward the plan\'s usage limits.' },
  paid: { label: 'Paid API', short: 'Paid', note: 'Billed per token. Shown so you can compare; not enabled anywhere.' },
  none: { label: 'No AI', short: 'Code', note: 'Plain code: no model, no cost.' },
};

/**
 * Every model an agent can use. price = USD per million tokens [in, out] (Workers AI catalogue checked 10 Dec 2026; Anthropic list
 * prices, Nov 2026). Workers AI prices are what the account pays once the free allowance is spent.
 */
export const MODEL_CATALOG = [
  { id: '@cf/google/gemma-4-26b-a4b-it', name: 'Gemma 4 26B', maker: 'Google', tier: 'free', price: [0.1, 0.3], good: 'Scout: cheapest per token, answered 4 of 4 headline batches (about 80 neurons) and ranked kept items highest (test 10 Dec 2026). Thinking off.' },
  { id: '@cf/deepseek-ai/deepseek-v4.1-flash-1017', name: 'DeepSeek V4.1 Flash', maker: 'DeepSeek', tier: 'free', price: [0.3, 1.2], good: 'Long writers (strategist, deep analysis, editor, librarian): 1M context, no thinking, never cut off; fast (5 s). Followed the analyst rules better than gpt-oss on a 2-item test. Ask the radar uses it.' },
  { id: '@cf/openai/gpt-oss-120b', name: 'gpt-oss 120B', maker: 'OpenAI', tier: 'free', price: [0.35, 0.75], good: 'Analyst: reliable (92% of calls). Its thinking counts in the reply room, so long writers get cut off (strategist 12 of 23).' },
  { id: '@cf/mistralai/mistral-small-3.1-24b-instruct', name: 'Mistral Small 3.1', maker: 'Mistral', tier: 'free', price: [0.351, 0.555], good: 'Challenger and desk: short replies work (97%). As scout it was cut off on a third of batches.' },
  { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', name: 'Llama 3.3 70B', maker: 'Meta', tier: 'free', price: [0.293, 2.253], good: 'Reviewer: a different family from the writers. Short 24k context and dear output.' },
  { id: '@cf/thinkingmachines/inkling-2-small', name: 'Inkling 2 Small', maker: 'Thinking Machines', tier: 'free', price: [0.3, 1.0], good: 'New (Dec 2026). Good concrete analyst reading on a test (about 200 neurons); cut off as scout.' },
  { id: '@cf/qwen/qwen3.8-27b', name: 'Qwen 3.8 27B', maker: 'Alibaba', tier: 'free', price: [0.45, 3.2], good: 'Dear output: a scout batch cost 670 neurons, 3.5x Mistral. Thinking off.' },
  { id: '@cf/zai-org/glm-5.3', name: 'GLM 5.3', maker: 'Z.ai', tier: 'free', price: [1.4, 4.4], good: 'Flagship reasoning model, 4-6x the neurons of DeepSeek: only for a rare hard job.' },
  { id: '@cf/zai-org/glm-4.7-flash', name: 'GLM 4.7 Flash', maker: 'Z.ai', tier: 'free', price: [0.0605, 0.4], good: 'Very cheap, but scored nearly everything high as scout (test 10 Dec 2026). Thinking off.' },
  { id: '@cf/meta/llama-4-scout-17b-16e-instruct', name: 'Llama 4 Scout', maker: 'Meta', tier: 'free', price: [0.27, 0.85], good: 'Last-resort fallback.' },
  { id: '@cf/openai/gpt-oss-20b', name: 'gpt-oss 20B', maker: 'OpenAI', tier: 'free', price: [0.2, 0.3], good: 'Avoid: returned empty lists in JSON mode (20 Nov 2026).', avoid: true },
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', maker: 'Anthropic', tier: 'plan', good: 'Volume work and checking, on your Claude plan.' },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', maker: 'Anthropic', tier: 'plan', good: 'Most capable: strategist, deep analysis, challenger.' },
  { id: 'api:claude-opus-5-5', name: 'Claude Opus 5.5 (API key)', maker: 'Anthropic', tier: 'paid', price: [4, 20], good: 'Same model billed per token through an API key.' },
  { id: 'api:claude-fable-5-2', name: 'Claude Fable 5.2 (API key)', maker: 'Anthropic', tier: 'paid', price: [8, 40], good: 'Same model billed per token through an API key.' },
];
const BY_ID = new Map(MODEL_CATALOG.map((m) => [m.id, m]));

/** The catalogue entry for a model name, or a stand-in for one the catalogue does not know. */
export function modelInfo(id, runner = 'workers-ai') {
  const m = BY_ID.get(String(id));
  if (m) return m.tier === 'plan' && runner !== 'claude-code' ? { ...m, tier: 'paid', price: BY_ID.get(`api:${m.id}`)?.price } : m;
  const s = String(id ?? '');
  return { id: s, name: s.split('/').pop() || '–', maker: '', tier: s.startsWith('@cf/') || s.startsWith('@hf/') ? 'free' : s ? 'paid' : 'none', good: 'Not in the catalogue.' };
}
/** The tier of an agent: the tier of its first-choice model. */
export const tierOf = (models, runner) => (models?.length ? modelInfo(models[0], runner).tier : 'none');

/** Models an agent on this runner may be given: Workers AI in a Worker, Claude models in the Claude Code action. Paid never. */
export const selectable = (m, runner) => !m.avoid && (runner === 'claude-code' ? m.tier === 'plan' : m.tier === 'free');

/** Rough size of one call by agent, in tokens [in, out], from the radar's own logs (Nov 2026). */
export const CALL_SIZE = {
  scout: [4000, 1200], analyst: [3500, 900], challenger: [3000, 500], desk: [2500, 300], deepdive: [8000, 3500],
  strategist: [12000, 5000], reviewer: [14000, 1500], librarian: [5000, 2500], editor: [9000, 3500], monthly: [9000, 3500], critic: [6000, 1200],
};
const sizeOf = (role) => CALL_SIZE[role] ?? [4000, 1000];
/** Neurons for one typical call of this agent on this model (Workers AI), or null. */
export function neuronsPerCall(modelId, role) {
  const m = BY_ID.get(String(modelId));
  if (!m?.price || m.tier !== 'free') return null;
  const [i, o] = sizeOf(role);
  return (i * m.price[0] + o * m.price[1]) / 1e6 / NEURON_USD;
}
/** Dollars for one typical call on the paid API (the model, or its API twin), or null. */
export function usdPerCall(modelId, role) {
  const m = BY_ID.get(String(modelId).startsWith('api:') ? String(modelId) : `api:${modelId}`) ?? BY_ID.get(String(modelId));
  if (!m?.price) return null;
  const [i, o] = sizeOf(role);
  return (i * m.price[0] + o * m.price[1]) / 1e6;
}
export const neuronUsdOf = (neurons) => n(neurons) * NEURON_USD;
const fmt = (x) => Math.round(n(x)).toLocaleString('en-GB');
const dollars = (x) => (x == null ? '–' : x < 0.01 ? `$${x.toFixed(4)}` : x < 1 ? `$${x.toFixed(3)}` : `$${x.toFixed(2)}`);

/** What one call costs, in words: neurons on the free allowance, nothing on the plan, dollars on the API. */
export function costText(modelId, role, runner) {
  const m = modelInfo(modelId, runner);
  if (m.tier === 'free') { const x = neuronsPerCall(modelId, role); return x == null ? 'neurons' : `≈${fmt(x)} neurons`; }
  if (m.tier === 'plan') return 'no per-call cost';
  if (m.tier === 'paid') return `${dollars(usdPerCall(modelId, role))} a call`;
  return 'no cost';
}

/**
 * Checks a site's agents.json and fills the gaps, so a page never breaks on an older site:
 * { v, site, name, runner, budget{cap,today,week}, agents[], jobs[], lanes[], week[] }.
 */
export function readAgents(d) {
  if (!d || typeof d !== 'object' || Number(d.v) !== AGENTS_FORMAT) throw new Error('Unknown agents format');
  const arr = (x) => (Array.isArray(x) ? x : []);
  return {
    v: AGENTS_FORMAT, site: String(d.site ?? ''), name: String(d.name ?? ''), runner: d.runner === 'claude-code' ? 'claude-code' : 'workers-ai',
    runnerText: String(d.runnerText ?? ''),
    budget: { cap: n(d.budget?.cap), today: n(d.budget?.today), week: n(d.budget?.week) },
    agents: arr(d.agents).map((a) => ({
      id: String(a.id), label: String(a.label ?? a.id), job: String(a.job ?? ''), group: String(a.group ?? 'Radar'), models: arr(a.models).map(String), defaults: arr(a.defaults).map(String),
      tier: String(a.tier ?? 'none'), when: String(a.when ?? ''), days: Array.isArray(a.days) ? a.days.map(Number) : null, prompt: a.prompt ?? null, calls: a.calls ?? null, checks: a.checks ? String(a.checks) : null,
      editable: !!a.editable, href: a.href ? String(a.href) : null, off: !!a.off, modelLabel: a.modelLabel ? String(a.modelLabel) : null,
      promptRoles: Array.isArray(a.promptRoles) ? a.promptRoles.map(String) : null,
    })),
    jobs: arr(d.jobs).map((j) => ({ id: String(j.id), label: String(j.label ?? j.id), what: String(j.what ?? ''), runner: String(j.runner ?? ''), cron: String(j.cron ?? ''), when: String(j.when ?? ''), ai: String(j.ai ?? 'none'), off: !!j.off })),
    lanes: arr(d.lanes),
    week: arr(d.week).map((r) => ({ label: String(r.label ?? ''), tier: String(r.tier ?? 'none'), cells: arr(r.cells).map((c) => (c ? String(c) : '')), off: !!r.off })),
  };
}

// Drawing --------------------------------------------------------------------------------------------------------------

/** The styles of the agents view, built on the kit's tokens: tier = whole-node tint (never a coloured top border). */
export const AGENTS_HEAD = `<style>
.ag-lede{font:400 19px/1.35 var(--serif);color:var(--ink);max-width:64ch;margin:0 0 18px}
.ag-key{display:flex;flex-wrap:wrap;gap:6px 18px;margin:12px 0 0;font-size:12.5px;color:var(--muted)}
.ag-key i{display:inline-block;width:13px;height:13px;border-radius:3px;margin-right:6px;vertical-align:-2px;background:var(--tint);box-shadow:inset 0 0 0 1px var(--tone)}
.t-free{--tint:var(--green-50);--edge:var(--green-b);--tone:var(--green)}
.t-plan{--tint:var(--violet-50);--edge:color-mix(in srgb,var(--violet) 32%,transparent);--tone:var(--violet)}
.t-paid{--tint:var(--amber-50);--edge:var(--amber-b);--tone:var(--amber)}
.t-none{--tint:var(--sunk);--edge:var(--line);--tone:var(--muted)}
.t-you{--tint:var(--blue-50);--edge:var(--blue-100);--tone:var(--blue)}
.t-out{--tint:var(--card);--edge:var(--line-2);--tone:var(--ink-2)}
.ag-lane{display:grid;grid-template-columns:180px 1fr;gap:18px;padding:16px 0;border-top:1px solid var(--line)}
.ag-lane:first-child{border-top:0;padding-top:4px}
.ag-lane h3{margin:2px 0 4px;font:500 16px/1.25 var(--serif);color:var(--ink)}
.ag-lane>div>p{margin:0;font-size:12.5px;color:var(--muted)}
.ag-flow{list-style:none;margin:0;padding:0;display:flex;align-items:stretch;gap:26px;overflow-x:auto;padding-bottom:4px}
.ag-flow>li{position:relative;flex:1 1 0;min-width:132px;display:flex;flex-direction:column;justify-content:center;gap:8px}
.ag-flow>li:not(:last-child)::after{content:'';position:absolute;top:50%;right:-21px;width:16px;height:2px;background:var(--line-2)}
.ag-flow>li:not(:last-child)::before{content:'';position:absolute;top:50%;right:-23px;margin-top:-4px;border:5px solid transparent;border-left:6px solid var(--line-2);border-right:0;transform:translateY(1px)}
.ag-node{display:flex;flex-direction:column;gap:3px;padding:10px 12px;border-radius:9px;background:var(--tint);box-shadow:inset 0 0 0 1px var(--edge);color:var(--ink);text-decoration:none;min-height:76px}
a.ag-node:hover{text-decoration:none;box-shadow:inset 0 0 0 1px var(--tone)}
a.ag-node:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.ag-node b{font-size:13.5px;font-weight:600;line-height:1.25}
.ag-node .m{font-size:12px;color:var(--tone);font-weight:600}
.ag-node .w{font-size:11.5px;color:var(--muted);line-height:1.35}
.ag-node.is-off{opacity:.55}
.ag-pair{display:flex;flex-direction:column;gap:0}
.ag-pair .ag-node+.ag-node{margin-top:18px;position:relative}
.ag-pair .ag-node+.ag-node::before{content:'checks';position:absolute;top:-16px;left:12px;font-size:10.5px;color:var(--muted);letter-spacing:.01em}
.ag-pair .ag-node+.ag-node::after{content:'';position:absolute;top:-18px;left:50%;height:18px;border-left:2px dotted var(--line-2)}
.ag-week{width:100%;border-collapse:separate;border-spacing:4px;font-size:12.5px;min-width:560px}
.ag-week th{font-weight:600;color:var(--muted);text-align:left;padding:2px 6px;white-space:nowrap}
.ag-week thead th{text-align:center;font-size:12px}
.ag-week thead th.today{color:var(--ink);text-decoration:underline;text-underline-offset:4px;text-decoration-thickness:2px}
.ag-week td{height:34px;border-radius:6px;background:var(--sunk);text-align:center;font-weight:600;font-size:11.5px;color:var(--ink-2)}
.ag-week td.on{background:var(--tint);box-shadow:inset 0 0 0 1px var(--edge);color:var(--ink)}
.ag-week td.today:not(.on){background:var(--hover)}
.ag-week tr.is-off th{opacity:.55}
.ag-week tfoot th,.ag-week tfoot td{background:none;font-weight:600;font-size:12px}
.ag-week tfoot td.over{color:var(--red)}
.ag-tier{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--tone);white-space:nowrap}
.ag-tier::before{content:'';width:9px;height:9px;border-radius:2px;background:var(--tint);box-shadow:inset 0 0 0 1px var(--tone)}
.ag-row td{vertical-align:top}
.ag-row .job{font-size:12.5px;color:var(--muted);max-width:46ch;margin-top:2px}
.ag-pick{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) auto;gap:6px;align-items:end;min-width:520px}
.ag-pick label{display:flex;flex-direction:column;gap:2px;font-size:11px;color:var(--muted);font-weight:600}
.ag-pick select{width:100%;font-size:12.5px}
.ag-prompt{margin-top:8px}
.ag-prompt summary{cursor:pointer;font-size:12.5px;color:var(--blue);font-weight:600}
.ag-prompt pre{white-space:pre-wrap;font:12px/1.5 var(--sans);color:var(--ink-2);background:var(--sunk);border-radius:8px;padding:10px 12px;max-height:320px;overflow:auto;margin:8px 0 0}
.ag-jobs td:first-child{min-width:260px}.ag-jobs td:nth-child(2){white-space:nowrap}.ag-jobs td:nth-child(3){min-width:210px}.ag-jobs td:nth-child(4){white-space:nowrap}.ag-cron code{white-space:nowrap}
.ag-cron{font-size:12px;color:var(--muted)}
.ag-cat td{vertical-align:top}
.ag-cat tr.avoid td{opacity:.6}
.ag-cat tr.is-paid td{background:color-mix(in srgb,var(--amber-50) 45%,transparent)}
@media (max-width:900px){.ag-lane{grid-template-columns:1fr;gap:10px}.ag-flow{flex-direction:column;gap:22px;overflow:visible}.ag-flow>li{min-width:0}
.ag-flow>li:not(:last-child)::after{top:auto;bottom:-16px;right:auto;left:24px;width:2px;height:12px}
.ag-flow>li:not(:last-child)::before{top:auto;bottom:-21px;right:auto;left:20px;margin:0;border:5px solid transparent;border-top:6px solid var(--line-2);border-bottom:0;transform:none}
.ag-pick{grid-template-columns:1fr;min-width:0}}
</style>`;

const tierCls = (t) => `t-${TIERS[t] ? t : 'none'}`;
export const tierTag = (t) => `<span class="ag-tier ${tierCls(t)}">${esc(TIERS[t]?.label ?? t)}</span>`;
const shortModel = (id, runner) => esc(modelInfo(id, runner).name);

/** The key under every drawing. */
export const agentKey = () => `<p class="ag-key"><span><i class="t-free"></i>Free allowance (Workers AI)</span><span><i class="t-plan"></i>Your Claude plan</span><span><i class="t-paid"></i>Paid API</span><span><i class="t-none"></i>Code, no AI</span><span><i class="t-you"></i>You decide</span></p>`;

/**
 * The workflow drawing. A lane is { title, sub, steps: [step] }; a step is { agent: id }, { pair: [author, checker] }
 * (the checker reviews the author's work) or { label, what, kind: 'data' | 'you' | 'out', href }.
 * agentHref(a) gives each agent's link (its row below on a site, the site's agents page on the dashboard).
 */
export function agentMap(d, agentHref = (a) => `#agent-${a.id}`) {
  const byId = new Map(d.agents.map((a) => [a.id, a]));
  const node = (a) => {
    if (!a) return '';
    const m = a.models[0];
    return `<a class="ag-node ${tierCls(a.tier)}${a.off ? ' is-off' : ''}" href="${esc(agentHref(a))}"><b>${esc(a.label)}</b><span class="m">${a.modelLabel ? esc(a.modelLabel) : m ? shortModel(m, d.runner) : 'No model'}</span>${a.when ? `<span class="w">${esc(a.when)}</span>` : ''}</a>`;
  };
  const plain = (s) => {
    const kind = s.kind === 'you' ? 'you' : s.kind === 'out' ? 'out' : 'none';
    const inner = `<b>${esc(s.label)}</b>${s.what ? `<span class="w">${esc(s.what)}</span>` : ''}`;
    return s.href ? `<a class="ag-node t-${kind}" href="${esc(s.href)}">${inner}</a>` : `<div class="ag-node t-${kind}">${inner}</div>`;
  };
  const step = (s) => {
    if (s.pair) return `<li><div class="ag-pair">${s.pair.map((id) => node(byId.get(id))).join('')}</div></li>`;
    if (s.agent) return byId.has(s.agent) ? `<li>${node(byId.get(s.agent))}</li>` : '';
    return `<li>${plain(s)}</li>`;
  };
  return d.lanes.map((l) => `<section class="ag-lane"><div><h3>${esc(l.title)}</h3>${l.sub ? `<p>${esc(l.sub)}</p>` : ''}</div><ol class="ag-flow">${(l.steps ?? []).map(step).join('')}</ol></section>`).join('');
}

/** Who works when, by weekday (UTC). rows: [{ label, tier, cells[7], off }]; foot: optional [label, cells[7], over[7]]. */
export function weekGrid(rows, o = {}) {
  const today = (o.now ?? new Date()).getUTCDay();
  const head = `<tr><th></th>${DAYS.map((x, i) => `<th scope="col"${i === today ? ' class="today" title="Today"' : ''}>${x}</th>`).join('')}</tr>`;
  const body = rows.map((r) => `<tr class="${tierCls(r.tier)}${r.off ? ' is-off' : ''}"><th scope="row">${r.label}</th>${r.cells.map((c, i) => `<td class="${c ? 'on' : ''}${i === today ? ' today' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('');
  const foot = o.foot ? `<tfoot><tr><th scope="row">${esc(o.foot[0])}</th>${o.foot[1].map((c, i) => `<td class="${o.foot[2]?.[i] ? 'over' : ''}">${esc(c)}</td>`).join('')}</tr></tfoot>` : '';
  return `<div class="scroll"><table class="ag-week"><thead>${head}</thead><tbody>${body}</tbody>${foot}</table></div>`;
}

/** One option list: the runner's models first, then the others shown but disabled, with the reason and the cost. */
function options(current, role, runner, allowEmpty) {
  const groups = [['free', 'Free allowance: Workers AI'], ['plan', 'Your Claude plan: Claude Code'], ['paid', 'Paid API: not enabled']];
  const known = MODEL_CATALOG.some((m) => m.id === current);
  return `${allowEmpty ? `<option value=""${current ? '' : ' selected'}>None</option>` : ''}${!known && current ? `<option value="${esc(current)}" selected>${esc(current)} (not in the list)</option>` : ''}${groups.map(([t, label]) => {
    const list = MODEL_CATALOG.filter((m) => m.tier === t);
    return `<optgroup label="${esc(label)}">${list.map((m) => {
      const ok = selectable(m, runner);
      const why = m.avoid ? 'avoid' : t === 'paid' ? costText(m.id, role, runner) : !ok ? (t === 'plan' ? 'needs the Claude Code runner' : 'not on this runner') : costText(m.id, role, runner);
      return `<option value="${esc(m.id)}"${m.id === current ? ' selected' : ''}${ok ? '' : ' disabled'}>${esc(m.name)} · ${esc(why)}</option>`;
    }).join('')}</optgroup>`;
  }).join('')}`;
}

/** The model choice of one agent: first choice and two fallbacks, from the list. Posts role, m1, m2, m3 to `action`. */
export function modelPicker(a, runner, action) {
  const [m1, m2, m3] = a.models;
  return `<form method="post" action="${esc(action)}" class="ag-pick"><input type="hidden" name="role" value="${esc(a.id)}">
<label>First choice<select name="m1">${options(m1, a.id, runner, false)}</select></label>
<label>If it fails<select name="m2">${options(m2, a.id, runner, true)}</select></label>
<label>Then<select name="m3">${options(m3, a.id, runner, true)}</select></label>
<button type="submit" class="sm">Save</button></form>`;
}

/** The catalogue: every model, its tier, what it costs for a typical analyst call and how many fit in the free day. */
export function catalogueTable(runner) {
  const rows = MODEL_CATALOG.map((m) => {
    const neu = neuronsPerCall(m.id, 'analyst');
    const cost = m.tier === 'free' ? `≈${fmt(neu)} neurons <span class="muted">(${dollars(neu * NEURON_USD)} beyond the free day)</span>` : m.tier === 'plan' ? 'None per call' : `${dollars(usdPerCall(m.id, 'analyst'))}`;
    const fits = m.tier === 'free' && neu ? fmt(FREE_DAY / neu) : m.tier === 'plan' ? 'Plan limits' : '–';
    const use = selectable(m, runner) ? pill('Can be picked', 'ok') : m.tier === 'paid' ? pill('Off: paid', 'mid') : m.avoid ? pill('Avoid', 'warn') : pill('Other runner', '');
    return `<tr class="${m.avoid ? 'avoid' : ''}${m.tier === 'paid' ? ' is-paid' : ''}"><td><b>${esc(m.name)}</b><div class="muted">${esc(m.maker)}</div></td><td>${tierTag(m.tier)}</td><td class="num">${m.price ? `$${m.price[0]} / $${m.price[1]}` : '–'}</td><td>${cost}</td><td class="num">${fits}</td><td>${esc(m.good)}</td><td>${use}</td></tr>`;
  }).join('');
  return tbl('<th>Model</th><th>Tier</th><th class="num">$ per M tokens in / out</th><th>One analyst call</th><th class="num">Calls in the free day</th><th>Good for</th><th></th>', rows, 'ag-cat');
}

/** The scheduled jobs: what runs where, how often, and whether it uses AI. */
export function jobsTable(jobs) {
  const where = { 'cloudflare-cron': 'Cloudflare Cron', 'github-actions': 'GitHub Actions', 'claude-task': 'Claude scheduled task', dashboard: 'Dashboard Cron' };
  return tbl('<th>Job</th><th>Runs on</th><th>When</th><th>AI</th>', jobs.map((j) => `<tr${j.off ? ' class="muted"' : ''}><td><b>${esc(j.label)}</b>${j.what ? `<div class="muted">${esc(j.what)}</div>` : ''}</td><td>${esc(where[j.runner] ?? j.runner)}</td><td>${esc(j.when)}${j.cron ? `<div class="ag-cron"><code>${esc(j.cron)}</code></div>` : ''}</td><td>${tierTag(j.ai)}${j.off ? ` ${pill('Off', 'mid')}` : ''}</td></tr>`).join(''), 'ag-jobs');
}

/** The headline of an agents page, written as the takeaway: how many agents, on which tier, anything paid. */
export function agentsLede(list) {
  const ai = list.filter((a) => a.tier !== 'none');
  const live = ai.filter((a) => !a.off);
  const c = (t) => live.filter((a) => a.tier === t).length;
  const parts = [c('free') && `${c('free')} on the free Workers AI allowance`, c('plan') && `${c('plan')} on your Claude plan`].filter(Boolean);
  const paid = c('paid');
  const offs = ai.length - live.length;
  return `${live.length} AI agent${live.length === 1 ? '' : 's'} at work${parts.length ? `: ${parts.join(', ')}` : ''}${offs ? `, and ${offs} switched off` : ''}. ${paid ? `${paid} would be billed per call: check ${paid === 1 ? 'it' : 'them'}.` : 'Nothing is billed per call.'}`;
}
