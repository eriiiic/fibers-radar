// Shared radar engine (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// Each site provides ../radar/profile.js: its roles, prompts, groups, rings, settings, packs, sources and site profile.
/**
 * The radar (D50, Board Tech Radar first): calls to Workers AI. Structured JSON output (response_format json_schema), a fallback list of
 * models per role (models get withdrawn: several were on 20 Nov 2026), the daily neuron budget, and one row in
 * radar_calls per call, which is the audit trail shown in /admin/radar/runs.
 */
import { neuronsToday, setRadarSetting } from './radar-db.js';
/** USD per million tokens [in, out], from the Workers AI catalogue (checked 10 Dec 2026): used only when a reply has no neuron count. */
const PRICES = {
    '@cf/deepseek-ai/deepseek-v4.1-flash-1017': [0.3, 1.2],
    '@cf/thinkingmachines/inkling-2-small': [0.3, 1.0],
    '@cf/qwen/qwen3.8-27b': [0.45, 3.2],
    '@cf/zai-org/glm-5.3': [1.4, 4.4],
    '@cf/openai/gpt-oss-120b': [0.35, 0.75],
    '@cf/openai/gpt-oss-20b': [0.2, 0.3],
    '@cf/mistralai/mistral-small-3.1-24b-instruct': [0.351, 0.555],
    '@cf/meta/llama-4-scout-17b-16e-instruct': [0.27, 0.85],
    '@cf/meta/llama-3.3-70b-instruct-fp8-fast': [0.293, 2.253],
    '@cf/google/gemma-4-26b-a4b-it': [0.1, 0.3],
    '@cf/zai-org/glm-4.7-flash': [0.0605, 0.4],
};
/**
 * Extra request options by model (10 Dec 2026). Thinking models spend their max_tokens on reasoning first, so a long JSON
 * reply gets cut off and every token of thinking is paid for: the radar's roles ask for structured JSON, not reasoning,
 * so thinking is turned off where the model allows it (gpt-oss always thinks: it is left as it is).
 */
export const MODEL_OPTS = {
    '@cf/google/gemma-4-26b-a4b-it': { chat_template_kwargs: { enable_thinking: false } },
    '@cf/zai-org/glm-4.7-flash': { chat_template_kwargs: { enable_thinking: false } },
    '@cf/qwen/qwen3.8-27b': { chat_template_kwargs: { enable_thinking: false } },
    '@cf/deepseek-ai/deepseek-v4.1-flash-1017': { reasoning_effort: 'none' },
    '@cf/thinkingmachines/inkling-2-small': { reasoning_effort: 'low' },
};
/** 1,000 neurons cost $0.011. */
export const neuronsFor = (model, tin, tout) => {
    const [a, b] = PRICES[model] ?? [0.35, 1];
    return ((tin * a + tout * b) / 1e6 / 0.011) * 1000;
};
export const usd = (neurons) => (neurons / 1000) * 0.011;
export class BudgetError extends Error {
}
/**
 * What a call will cost at most, roughly, before it is made (D64): the prompt (about 3.5 characters a token) plus half
 * the reply allowance, priced for the first model in the list. Used to refuse a call that would pass the daily cap.
 */
export const estimateCall = (model, system, user, maxTokens = 2500) => neuronsFor(model, Math.ceil((system.length + user.length) / 3.5), Math.round(maxTokens / 2));
/**
 * Cloudflare refuses every call once the account's daily allowance is spent (4006, or 3036 "account limited"): that is a
 * budget stop for the whole account, not a failing model (D62). Before D62 it was retried on the next model, counted as a
 * failed attempt on every item (219 items lost on 20-21 Nov), and retried every 30 minutes all night.
 */
export const allowanceSpent = (e) => /\b(4006|3036)\b|daily free allocation/i.test(String(e));
/**
 * After a refusal, no call is made until `ai_blocked_until` (radar_settings). If this site spent neurons today, the block
 * lasts until the 00:00 UTC reset; if it spent none (the block outlasted the reset, as on 21 Nov), one call is tried an hour later.
 */
export async function blockAi(db, now = new Date()) {
    const spent = await neuronsToday(db).catch(() => 0);
    const until = spent > 0 ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)) : new Date(now.getTime() + 3600000);
    const v = until.toISOString().slice(0, 19).replace('T', ' ');
    await setRadarSetting(db, 'ai_blocked_until', v).catch(() => { });
    return v;
}
/** The time (UTC, "YYYY-MM-DD HH:MM:SS") until which Cloudflare refuses AI calls for this account, or null. */
export async function aiBlockedUntil(db) {
    const r = await db.prepare(`SELECT value FROM radar_settings WHERE key = 'ai_blocked_until' AND value > datetime('now')`).first().catch(() => null);
    return r?.value ? String(r.value) : null;
}
/** Pulls the JSON object out of a model's reply (some wrap it in prose or code fences). */
export function extractJson(text) {
    if (text && typeof text === 'object')
        return text;
    const s = String(text ?? '').trim();
    try {
        return JSON.parse(s);
    }
    catch { /* look for the object below */ }
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) {
        try {
            return JSON.parse(fence[1]);
        }
        catch { /* keep looking */ }
    }
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a)
        return JSON.parse(s.slice(a, b + 1));
    throw new Error('No JSON in the reply');
}
/** The text and usage of a Workers AI reply, whichever shape the model uses. */
function readReply(r) {
    const choice = r?.choices?.[0];
    const content = choice?.message?.content ?? r?.response ?? r?.output_text ?? r?.result?.response ?? '';
    const u = r?.usage ?? {};
    return { content, tin: Number(u.prompt_tokens ?? 0), tout: Number(u.completion_tokens ?? 0), neurons: typeof u.neurons === 'number' ? u.neurons : null, finish: choice?.finish_reason };
}
/** Errors that mean "this model cannot be used here": try the next one in the list. */
const unusable = (e) => /deprecated|not available|no such model|not found|5007|5018|410|unknown model|invalid model/i.test(String(e));
export async function callModel(ai, db, o) {
    if (!ai)
        throw new Error('Workers AI is not bound (binding AI in wrangler.jsonc)');
    const blocked = await aiBlockedUntil(db);
    if (blocked)
        throw new BudgetError(`The account's daily AI allowance is spent: no AI calls until ${blocked} UTC`);
    if (o.budget) {
        const spent = await neuronsToday(db);
        const limit = o.budget - (o.reserve ?? 0);
        if (spent >= o.budget)
            throw new BudgetError(`Daily AI budget of ${o.budget} neurons reached`);
        if (spent >= limit)
            throw new BudgetError(`Today's last ${o.reserve} neurons are kept for the edition`);
        const est = estimateCall(o.models[0] ?? '', o.system, o.user, o.maxTokens ?? 2500);
        if (spent + est > limit)
            throw new BudgetError(`This ${o.role} call would cost about ${Math.round(est)} neurons, more than the ${Math.round(limit - spent)} left today${o.reserve ? ' outside the edition reserve' : ''}`);
    }
    let last = null;
    for (const model of o.models) {
        const t = Date.now();
        try {
            const r = await ai.run(model, {
                messages: [{ role: 'system', content: o.system }, { role: 'user', content: o.user }],
                ...(o.schema ? { response_format: { type: 'json_schema', json_schema: o.schema } } : {}),
                max_tokens: o.maxTokens ?? 2500,
                temperature: 0.3,
                ...(MODEL_OPTS[model] ?? {}),
            });
            const rep = readReply(r);
            const ms = Date.now() - t;
            const neurons = rep.neurons ?? neuronsFor(model, rep.tin, rep.tout);
            const raw = typeof rep.content === 'string' ? rep.content : JSON.stringify(rep.content);
            let data;
            try {
                data = extractJson(rep.content);
            }
            catch (e) {
                const cut = rep.finish === 'length';
                await log(db, o, model, rep.tin, rep.tout, neurons, ms, false, `${cut ? 'Reply cut off at max_tokens' : 'Reply was not JSON'}: ${String(e).slice(0, 120)}`, raw);
                // A reply cut off at the length limit would be cut off on the next model too, and each try is paid for (D62):
                // stop here and let the caller ask for less.
                if (cut)
                    throw new Error(`${model}: reply cut off at ${o.maxTokens ?? 2500} tokens`);
                last = new Error(`${model}: reply was not valid JSON`);
                continue;
            }
            const bad = o.validate?.(data) ?? null;
            if (bad) {
                await log(db, o, model, rep.tin, rep.tout, neurons, ms, false, `Unusable reply: ${bad}`, raw);
                last = new Error(`${model}: ${bad}`);
                continue;
            }
            await log(db, o, model, rep.tin, rep.tout, neurons, ms, true, null, raw);
            return { data, model, neurons, ms, raw };
        }
        catch (e) {
            if (e instanceof Error && /reply cut off at/.test(e.message))
                throw e;
            await log(db, o, model, 0, 0, 0, Date.now() - t, false, String(e).slice(0, 300), null);
            if (allowanceSpent(e)) {
                const until = await blockAi(db);
                throw new BudgetError(`Cloudflare refused the call: the account's daily AI allowance is spent. No AI calls until ${until} UTC`);
            }
            last = e;
            if (!unusable(e))
                break;
        }
    }
    throw last instanceof Error ? last : new Error(String(last ?? 'No model'));
}
async function log(db, o, model, tin, tout, neurons, ms, ok, error, output) {
    await db.prepare(`INSERT INTO radar_calls (run_id, role, model, prompt_version, item_id, edition_id, tokens_in, tokens_out, neurons, ms, ok, error, output)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(o.runId ?? null, o.test ? `test:${o.role}` : o.role, model, o.promptVersion ?? 0, o.itemId ?? null, o.editionId ?? null, tin, tout, Math.round(neurons * 100) / 100, ms, ok ? 1 : 0, error, output ? output.slice(0, 20000) : null)
        .run().catch(() => { });
}
