// Shared radar engine (D68): types for the TypeScript sites. Do not edit a copy in a site's repo.
/**
 * Board Tech Radar (D50): D1 tables, settings and prompts. Tables are created on first use, like the rest of the site.
 *
 *   radar_sources    feeds the radar reads (seeded from sources.json; the admin adds, edits, pauses)
 *   radar_items      every item collected, with each agent's JSON output: the audit trail
 *   radar_trends     the radar itself (live trends are public once an edition is published)
 *   radar_monthly    the monthly strategic bulletin, one row per month (D66)
 *   radar_trend_items  which signals are evidence for which trend, per edition
 *   radar_editions   the weekly edition: the view, the proposed trend changes, the review, the approval
 *   radar_calls      every model call: role, model, prompt version, tokens, neurons, time, outcome
 *   radar_runs       every run (Cron or by hand): what it did, how long, errors
 *   radar_settings   settings, prompts (prompt:<role>), models (models:<role>), lock, budget counters
 *   radar_prompt_history  every saved prompt version
 *   radar_robots     robots.txt per host, kept a week
 *   radar_trend_weeks  each trend's evidence, strength, momentum and ring per published week (D51)
 *   radar_focus      the big story of the week for an edition: detection, the desk's pick, the deep analysis (D51)
 *   radar_edition_versions, radar_feedback  every draft of an edition, and the editor's corrections to the agents (D67)
 */
import type { DB } from './radar-types.js';
import { type Role } from './radar-types.js';
export declare const RADAR_SCHEMA: string[];
/** Creates the radar tables and seeds the sources, once per Worker instance (only "done" is remembered, see db.ts). */
export declare function ensureRadar(db: DB): Promise<void>;
/** All settings, with the defaults for any not saved. */
export declare function radarSettings(db: DB): Promise<Record<string, string>>;
export declare const SCHEDULE_SETTINGS: { key: string; def: string; label: string; hint: string; kind: string; options?: [string, string][] }[];
export declare const SCHEDULE_DEFAULTS: Record<string, string>;
export declare function nthWeekday(now: Date, week: unknown): boolean;
export declare function isEditionDay(s: Record<string, string>, now?: Date): boolean;
export declare function isWorkDay(s: Record<string, string>, now?: Date): boolean;
export declare function workDue(s: Record<string, string>, now?: Date): boolean;
export declare function nextEditionAt(s: Record<string, string>, from?: Date, taken?: Set<string>): Date | null;
export declare const periodWord: (s: Record<string, string>) => 'month' | 'week';
export declare const num: (s: Record<string, string>, key: string) => number;
export declare const on: (s: Record<string, string>, key: string) => boolean;
export declare function setRadarSetting(db: DB, key: string, value: string | null): Promise<void>;
export type PromptSet = {
    charter: string;
    text: Record<Role, string>;
    version: Record<Role | 'charter', number>;
    models: Record<Role, string[]>;
};
/** The prompts in force (saved or default) and their version numbers (0 = the built-in default). */
export declare function prompts(db: DB, s?: Record<string, string>): Promise<PromptSet>;
/** Saves a prompt (role or "charter") as a new version and keeps the history. Empty text resets to the default. */
export declare function savePrompt(db: DB, role: Role | 'charter', text: string, note: string): Promise<number>;
/** Neurons used today (UTC), from the call log. */
export declare function neuronsToday(db: DB): Promise<number>;
/** A run lock, so a Cron run and a run started by hand never overlap. Expires by itself after `seconds`. */
export declare function takeLock(db: DB, seconds?: number): Promise<boolean>;
export declare const releaseLock: (db: DB) => Promise<{
    meta: {
        changes: number;
    };
}>;
/** Lower case, letters and digits only: the same story told by two feeds dedupes on this. */
export declare const titleKey: (t: string) => string;
/** A URL without tracking parameters, fragment, trailing slash or "www.", for dedupe. */
export declare function urlKey(u: string): string;
export declare const slugify: (s: string) => string;
/** ISO week, e.g. "2026-W47". */
export declare function isoWeek(d?: Date): string;
export declare const parse: <T>(s: unknown, fallback: T) => T;
