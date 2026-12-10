// Shared radar engine (D68): types for the TypeScript sites. Do not edit a copy in a site's repo.
/**
 * Board Tech Radar (D50): calls to Workers AI. Structured JSON output (response_format json_schema), a fallback list of
 * models per role (models get withdrawn: several were on 20 Nov 2026), the daily neuron budget, and one row in
 * radar_calls per call, which is the audit trail shown in /admin/radar/runs.
 */
import type { DB } from './radar-types.js';
import type { Role } from './radar-types.js';
export interface AiBinding {
    run(model: string, input: Record<string, unknown>): Promise<unknown>;
}
/** 1,000 neurons cost $0.011. */
/** Extra request options by model: thinking off for the models that allow it. */
export declare const MODEL_OPTS: Record<string, Record<string, unknown>>;
export declare const neuronsFor: (model: string, tin: number, tout: number) => number;
export declare const usd: (neurons: number) => number;
export declare class BudgetError extends Error {
}
/**
 * What a call will cost at most, roughly, before it is made (D64): the prompt (about 3.5 characters a token) plus half
 * the reply allowance, priced for the first model in the list. Used to refuse a call that would pass the daily cap.
 */
export declare const estimateCall: (model: string, system: string, user: string, maxTokens?: number) => number;
/**
 * Cloudflare refuses every call once the account's daily allowance is spent (4006, or 3036 "account limited"): that is a
 * budget stop for the whole account, not a failing model (D62). Before D62 it was retried on the next model, counted as a
 * failed attempt on every item (219 items lost on 20-21 Nov), and retried every 30 minutes all night.
 */
export declare const allowanceSpent: (e: unknown) => boolean;
/**
 * After a refusal, no call is made until `ai_blocked_until` (radar_settings). If this site spent neurons today, the block
 * lasts until the 00:00 UTC reset; if it spent none (the block outlasted the reset, as on 21 Nov), one call is tried an hour later.
 */
export declare function blockAi(db: DB, now?: Date): Promise<string>;
/** The time (UTC, "YYYY-MM-DD HH:MM:SS") until which Cloudflare refuses AI calls for this account, or null. */
export declare function aiBlockedUntil(db: DB): Promise<string | null>;
export interface CallOpts {
    role: Role;
    models: string[];
    system: string;
    user: string;
    schema: Record<string, unknown>;
    maxTokens?: number;
    promptVersion?: number;
    runId?: number | null;
    itemId?: number | null;
    editionId?: number | null;
    /** Daily cap in neurons; 0 = no cap. */
    budget?: number;
    /** Neurons kept back for the weekly edition (D64): this call stops that far below the cap. */
    reserve?: number;
    /** Dry runs (the prompt playground) are logged with role "test:<role>". */
    test?: boolean;
    /** Checks the reply makes sense (e.g. one verdict per item); a message means "try the next model". */
    validate?: (data: any) => string | null;
}
export interface CallResult<T> {
    data: T;
    model: string;
    neurons: number;
    ms: number;
    raw: string;
}
/** Pulls the JSON object out of a model's reply (some wrap it in prose or code fences). */
export declare function extractJson(text: unknown): unknown;
export declare function callModel<T = any>(ai: AiBinding | undefined, db: DB, o: CallOpts): Promise<CallResult<T>>;
