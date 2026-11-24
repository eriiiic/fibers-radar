// Shared radar engine (D68): types for the TypeScript sites. Do not edit a copy in a site's repo.
/**
 * Board Tech Radar (D51): the big story of the week. Not every week: only when one story draws unusually wide
 * coverage and the desk editor judges it has a lesson for boards beyond the headlines (or the editor picks one).
 *
 *   detect  code: the week's headlines from every source (noise and duplicates included: that is where big news shows),
 *           words and word pairs counted by distinct source, compared with their usual weekly level, grouped into stories
 *   desk    model (desk editor): picks one story or none
 *   read    up to two article texts (already read by the analyst, or fetched when robots.txt allows), one per run
 *   write   model (deep analyst): the analysis
 *   review  model (reviewer) and the code checks; one revision at most
 *   done | none | failed
 * Everything lives in radar_focus, one row per edition; the editor can pick another story, edit the text or hide it.
 */
import type { DB, Row } from './radar-types.js';
import { type AiBinding } from './radar-ai.js';
import { type PromptSet } from './radar-db.js';
export declare const FOCUS_PENDING: string[];
type FCtx = {
    db: DB;
    ai?: AiBinding;
    s: Record<string, string>;
    p: PromptSet;
    runId: number;
    did: string[];
    budget: number;
    sys: (role: 'desk' | 'deepdive' | 'reviewer') => string;
};
declare const LENS_ASK: string;
/** Words and word pairs worth counting in a headline (lower case, no stop words). */
export declare function storyKeys(title: string): string[];
export interface Candidate {
    label: string;
    keys: string[];
    sources: number;
    spike: number;
    items: Row[];
    days: Record<string, number>;
}
/**
 * Groups this week's headlines into the stories with the widest coverage. `baseline` is each key's usual number of
 * sources a week (from earlier editions); a key always in the news needs to be well above it.
 */
export declare function findStories(items: Row[], baseline: Record<string, number>, minSources: number): {
    candidates: Candidate[];
    keys: Record<string, number>;
};
export declare const DESK_SCHEMA_PUBLIC: any;
export declare const DEEPDIVE_SCHEMA: any;
/** Keeps the deep analysis within its shape whatever the model wrote; trends and packs only from the known lists. */
export declare function sanitiseFocus(d: Row, trendSlugs: Set<string>, packSlugs: Set<string>): Row;
export declare function focusRow(db: DB, editionId: number): Promise<Row | null>;
/** Items of this week whose title holds every word of a topic the editor typed. */
export declare function itemsForTopic(db: DB, topic: string): Promise<Row[]>;
/**
 * One step of the big story for this edition. Returns true when it did something (so the caller may continue), false
 * when nothing was pending. Throws on a model failure (counted in `fails`; three and the story is dropped).
 */
export declare function focusStep(c: FCtx, ed: Row, trends: Row[], packs: {
    slug: string;
    title: string;
}[]): Promise<false | 'code' | 'call'>;
/** The published big story of an edition, or null (none, hidden or not finished). */
export declare function publishedFocus(db: DB, editionId: number): Promise<{
    focus: Row;
    pick: Row;
} | null>;
export {};
