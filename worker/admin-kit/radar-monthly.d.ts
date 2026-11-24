// Shared radar engine (D68): types for the TypeScript sites. Do not edit a copy in a site's repo.
/**
 * Board Tech Radar (D66, folded into the edition by D72): the edition's deep dives. It goes deep on the three to five topics that moved most in
 * the month, built from the radar's checked signals and history. One step per scheduled run, so the cost (about 12
 * calls, 5,000 to 6,000 neurons) spreads over two or three days and never crowds out the weekly edition.
 *
 *   rank     code: live trends ranked by change in weight over the month, independent sources, ring moves, evidence
 *            against; pinned topics first (no model call)
 *   topics   model (monthly editor): picks 3 to 5 topics; falls back to the code's ranking if the call fails
 *   write    per topic: a dossier built in code, the deep dive (monthly analyst), then the case against (critic)
 *   summary  model (monthly editor): bottom line, what changed since last month, weak signals
 *   review   model (reviewer): checks the whole bulletin; one rewrite of the topics it names, at most
 *   ready    waits for approval; published | discarded
 * Movements, the calls ledger and the method are drawn in code. Everything lives in radar_monthly, one row per month.
 */
import type { DB, Row } from './radar-types.js';
import { type AiBinding } from './radar-ai.js';
import { type PromptSet } from './radar-db.js';
export type MCtx = {
    db: DB;
    ai?: AiBinding;
    s: Record<string, string>;
    p: PromptSet;
    runId: number;
    did: string[];
    budget: number;
    reserve?: number;
    sys: (role: 'editor' | 'monthly' | 'critic' | 'reviewer') => string;
};
export declare const MONTHLY_PENDING: string[];
export declare const MONTHLY_STATE: Record<string, string>;
export declare const LIKELIHOOD: string[];
export declare const monthKey: (d?: Date) => string;
/** The edition the next deep dives belong to (D72): the latest published edition, published in the last 10 days (any age when forced). */
export declare function diveEdition(db: DB, force?: boolean): Promise<Row | null>;
/** The deep dives' row for the latest edition, created when due (switched on, or forced from /admin). */
export declare function monthlyRow(db: DB, s: Record<string, string>, force?: boolean): Promise<Row | null>;
/** Deep dives are under way, or due to start, for the latest edition. No row is created. */
export declare function monthlyPending(db: DB, s: Record<string, string>, force?: boolean): Promise<boolean>;
/** The published deep dives of an edition (any state with `any`), or null. */
export declare function editionDives(db: DB, editionId: number, any?: boolean): Promise<Row | null>;
/** Live trends ranked by how much they moved in the last 35 days. */
export declare function rankTopics(db: DB, pinned: string[]): Promise<Row[]>;
/** Everything the monthly analyst may use about one trend: its text, weight, confidence and signals with checked quotes. */
export declare function dossier(db: DB, slug: string): Promise<Row | null>;
export declare const DIVE_SCHEMA: any;
/** Keeps a deep dive within its rules whatever the model wrote. */
export declare function sanitiseDive(d: Row, signalIds: Set<number>): Row;
/** Radar movements in the 35 days before the bulletin, from the published editions (no model). */
export declare function movements(db: DB, before?: string): Promise<Row[]>;
/**
 * One step of this month's bulletin. Returns what it did ('code' for a step without a model, 'call' for a model call),
 * or false when nothing was due. A budget stop leaves the state as it was: the next run tries again.
 */
export declare function monthlyStep(c: MCtx, o?: {
    force?: boolean;
}): Promise<false | 'code' | 'call'>;
/** Every dated call made in published bulletins before this one, with its date: the calls ledger. */
export declare function callsLedger(db: DB, beforeMonth: string): Promise<Row[]>;
/** The bulletin as HTML: the same body in the admin and on the site. `trendHref` links a topic to its trend page. */
export declare function monthlyHtml(db: DB, b: Row, trendHref: (slug: string) => string, o?: { folded?: boolean }): Promise<string>;
