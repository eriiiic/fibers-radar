// Shared radar engine (D68): types for the TypeScript sites. Do not edit a copy in a site's repo.
/**
 * Board Tech Radar (D58): the monthly source refresh (the librarian). By default on the first Monday of each month
 * (radar settings), the Cron runs it one small stage per run, like the rest of the pipeline:
 *
 * 1. health   sources unreachable for N weeks in a row are removed (paused with a note; nothing is deleted).
 *             Sources with nothing kept for the radar in N months are removed too, a few a month at most.
 * 2. propose  the librarian model suggests sites that fill the list's gaps (areas, kinds, regions), and sites
 *             you added articles from by hand become candidates too. Removed sources are re-checked.
 * 3. verify   a few candidates per run: robots.txt, feed discovery, the feed must parse, have items and be recent.
 * 4. judge    the librarian rates the verified feeds on their recent headlines; the best are added (or proposed
 *             paused, if automatic adding is off). Then a report is kept for the sources page.
 *
 * State lives in radar_settings ('refresh_state', 'refresh_last'), so a refresh survives across runs.
 * Ported from the FactoryHelm Radar (eriiiic/AI_MFG PR #43), which was itself ported from this radar.
 */
import type { DB, Row } from './radar-types.js';
import { type AiBinding } from './radar-ai.js';
import { type PromptSet } from './radar-db.js';
type Ctx = {
    db: DB;
    ai?: AiBinding;
    s: Record<string, string>;
    p: PromptSet;
    runId: number;
    did: string[];
    errors: string[];
    budget: number;
};
type State = {
    month: string;
    stage: string;
    started_at: string;
    finished_at?: string;
    removed: Row[];
    idle: Row[];
    candidates: Row[];
    verified: Row[];
    rejected: Row[];
    added: Row[];
    reinstated: Row[];
};
/** True on the configured weekday of the configured week of the month (UTC): by default the first Monday. */
export declare function refreshDue(s: Record<string, string>, now?: Date): boolean;
/** The last finished refresh, for the admin. */
export declare function lastRefresh(db: DB): Promise<{
    current: State | null;
    last: State | null;
}>;
/** Whether this run should do a refresh stage: one is under way, or one is due today and not yet done this month. */
export declare function refreshPending(db: DB, s: Record<string, string>, force?: boolean): Promise<boolean>;
export declare const LIBRARIAN_PROPOSE_SCHEMA: any;
export declare const LIBRARIAN_JUDGE_SCHEMA: any;
/** One stage of the refresh. `c` is the pipeline context (db, ai, s, p, runId, did, errors, budget). */
export declare function refreshStep(c: Ctx, force?: boolean): Promise<void>;
/** A candidate passes when robots.txt lets us read its feed and the feed parses, has items and is recent. */
export declare function check(db: DB, x: Row): Promise<{
    ok: false;
    why: string;
} | {
    ok: true;
    feed: string;
    titles: string[];
    newest: string | null;
}>;
export {};
