// Shared radar engine (D68): types for the TypeScript sites. Do not edit a copy in a site's repo.
/**
 * Board Tech Radar (D50): the pipeline. One small run every 30 minutes (Cron), sized for the Workers Free plan
 * (10 ms CPU, 50 outside calls per run, 10,000 neurons a day). Each run does, in order, what is due:
 *
 *   1. Edition (weekly)  strategist drafts the edition from the kept signals; the reviewer checks it; the strategist
 *                         revises until it passes or the loop limit is reached. Then it waits for approval in /admin.
 *   2. Collect           reads the sources that are due; dedupes by address and by title; drops obvious noise by pattern.
 *   3. Scout             one batch of new items: noise or not, relevance, durability, novelty; the best are shortlisted.
 *   4. Analyse           for a couple of shortlisted items: the analyst makes the case, the challenger tries to kill it,
 *                         and the quotes are checked against the article text in code. Survivors become kept signals.
 *
 * Item statuses: new, dup, noise, low, shortlisted, kept, dropped, expired, error.
 * Edition statuses: drafting, reviewing, revising, ready (waiting for approval), published, discarded, failed.
 */
import type { DB, Row } from './radar-types.js';
import { type AiBinding } from './radar-ai.js';
import { type PromptSet } from './radar-db.js';
import { type LiveTrend } from './radar-momentum.js';
export interface RadarEnv {
    DB?: DB;
    AI?: AiBinding;
}
declare const WHY: string;
/** Titles that are almost always news-cycle noise for this site's readers (SITE.noise): dropped before any model sees them. */
export declare const NOISE: RegExp;
/** Feed errors after which a source is read as a web page, when the site's profile exports readSourcePage(env, source). */
export declare const pageFallback: (e: unknown) => boolean;
type Ctx = {
    db: DB;
    ai?: AiBinding;
    s: Record<string, string>;
    p: PromptSet;
    runId: number;
    did: string[];
    errors: string[];
    budget: number;
    reserve?: number;
    fixes?: Record<string, string>;
};
/** A new title and weekly view only, for "Rewrite the weekly view" (D67). */
export declare const VIEW_SCHEMA: any;
export declare const STRATEGIST_SCHEMA: any;
/** The run that holds the lock when one is refused (null: the lock is held but no run is open). */
export interface BusyRun {
    id: number;
    trigger: string;
    stage: string;
    startedAt: string;
}
export interface RunResult {
    runId: number;
    did: string[];
    errors: string[];
    neurons: number;
    skipped?: string;
    busy?: BusyRun | null;
    lockUntil?: string | null;
}
/** Why the lock is taken: the open run, if any (15 minutes at most, like /admin/radar/progress), and when the lock frees. */
export declare function lockHolder(db: DB): Promise<{
    busy: BusyRun | null;
    lockUntil: string | null;
}>;
/**
 * POST /admin/radar/stop: closes every open run ("Stopped by hand") and frees the lock. A run still working notices
 * before its next step and ends there (stepStopped); a run Cloudflare already ended is simply closed. Returns the runs closed.
 */
export declare function stopRuns(db: DB): Promise<number[]>;
/**
 * One run. `only` limits it to one step (the admin's buttons); `forceEdition` drafts this week's edition now;
 * `baseline` (only while the radar has no live trend) drafts the first edition from whatever signals are kept, to seed the radar.
 * Never throws: errors are kept on the run row.
 */
export declare function runRadar(env: RadarEnv, trigger: string, o?: {
    only?: 'collect' | 'scout' | 'analyse' | 'edition' | 'sources' | 'monthly';
    forceEdition?: boolean;
    baseline?: boolean;
}): Promise<RunResult>;
/** Quotes the analyst says come from the source, checked in code: a quote not found in the text does not count. */
export declare function checkQuotes(evidence: Row[], source: string): {
    ok: Row[];
    failed: string[];
};
export declare function analyseItem(c: Ctx, item: Row, o?: {
    test?: boolean;
    /** 'analyst': stop after the analyst (the prompt test), no challenger call. */
    only?: 'analyst';
}): Promise<{
    verdict: "kept" | "dropped";
    reason: string;
    analysis: {
        confidence: import("./confidence.ts").Level;
        confidence_why: string;
        evidence: Row[];
        quotes_failed: string[];
        source_note: string;
        our_angle: any;
    };
    challenge: Row | null;
    excerpt: string;
    models: string[];
}>;
/**
 * On the edition day, until this week's edition exists, the scout, analyst and challenger leave the last
 * `edition_reserve` neurons of the day to the strategist and reviewer (D64).
 */
export declare function editionReserve(db: DB, s: Record<string, string>, now?: Date): Promise<number>;
export declare function editionDue(s: Record<string, string>, now?: Date): boolean;
/**
 * The first edition of an empty radar (D54). This week's signals are too few to build a radar from, so the strategist
 * seeds it from the long-term record, and the code keeps its rings (see guardTrends). Later editions follow the usual rules.
 */
export declare const BASELINE_ASK: string;
/** Keeps a draft within the rules whatever the model wrote: known signal ids only, valid rings and groups, unique slugs. */
export declare function sanitiseDraft(d: Row, signalIds: Set<number>, live: Set<string> | Map<string, LiveTrend>, packSlugs?: Set<string>): {
    title: string;
    view: string;
    patterns: {
        pattern: string;
        implication: string;
        signal_ids: number[];
    }[];
    trends: {
        [WHY]: string;
        action: any;
        slug: string;
        name: string;
        ring: any;
        group: any;
        horizon: string;
        movement: any;
        shift: string;
        consensus: string;
        our_view: string;
        questions: string[];
        signposts: string[];
        signal_ids: number[];
        challenge_ids: number[];
        packs: string[];
        rationale: string;
    }[];
};
/** Applies a ready edition: trends created, updated, moved or retired; evidence linked; signals marked as used. */
export declare function publishEdition(db: DB, id: number): Promise<boolean>;
/**
 * Withdraws the latest published edition (D61): the trends go back to how they were before it (exactly when it was
 * published with an undo record; otherwise its new trends are removed and the ones it retired come back), its evidence
 * and weekly weights are removed, its signals are free again, and the edition goes back to waiting for approval
 * ('ready'), or to 'discarded'. An older edition cannot be withdrawn while a newer one is published: later editions built on it.
 */
export declare function withdrawEdition(db: DB, id: number, to?: 'ready' | 'discarded'): Promise<string | null>;
export declare function styleCheck(draft: Row): Row[];
export {};
/** One item as the scout sees it. */
export declare const scoutLine: (r: Record<string, unknown>) => { id: unknown; source: string; kind: string; date: string; title: string; snippet: string };
/** The scout's score from its verdict and the source's weight. */
export declare function scoutScore(x: Record<string, unknown>, weight: unknown): number;
/** One scout call on a batch of items. */
export declare function scoutCall(c: any, list: unknown[], o?: { test?: boolean }): Promise<any>;
/** The challenger alone on an item the analyst kept. */
export declare function challengeItem(c: any, item: any, analysis: any, o?: { test?: boolean }): Promise<any>;
