// Shared radar engine (D68): types for the TypeScript sites. Do not edit a copy in a site's repo.
/**
 * The editor's tools (D67): every draft of an edition is kept as a version that can be compared and restored, and the
 * editor's verdicts on the agents' work are stored and given back to those agents as their recent corrections.
 *
 *   radar_edition_versions  one row per draft: the strategist's, a revision, a view rewrite, the editor's own edits, a restore
 *   radar_feedback          the editor's verdict on one piece of work (a signal's scoring or analysis, an edition's view)
 *
 * The corrections reach the prompts through sys() in pipeline.ts: the last few notes for that agent, newest first.
 */
import type { DB, Row } from './radar-types.js';
export declare const VERSION_SOURCE: Record<string, string>;
/** The agents the editor can correct, and what a correction is about. */
export declare const FEEDBACK_ROLES: Record<string, string>;
/** Keeps a copy of the edition as it now stands, unless it is the same as the latest copy. Returns the version number. */
export declare function saveVersion(db: DB, editionId: number, source: string, v: {
    title?: unknown;
    view?: unknown;
    changes_json?: unknown;
    review_json?: unknown;
}, label?: string): Promise<number>;
/** The reviewer's verdict belongs to the draft it read: the latest version. */
export declare function reviewVersion(db: DB, editionId: number, reviewJson: string): Promise<void>;
export declare function editionVersions(db: DB, editionId: number): Promise<Row[]>;
export type DiffPart = {
    op: '=' | '+' | '-';
    text: string;
};
/** A word-level diff (longest common subsequence). Whitespace stays with the word before it, so paragraphs survive. */
export declare function wordDiff(a: string, b: string): DiffPart[];
/** What changed between two drafts' trend changes, in plain words (added, left out, ring moves, rewritten text). */
export declare function changesDiff(a: Row | null, b: Row | null): string[];
export declare function addFeedback(db: DB, f: {
    role: string;
    verdict: 'good' | 'wrong';
    note: string;
    itemId?: number | null;
    editionId?: number | null;
    about?: string;
}): Promise<void>;
export declare function feedbackList(db: DB, where?: {
    itemId?: number;
    editionId?: number;
    limit?: number;
}): Promise<Row[]>;
/**
 * The editor's recent corrections for each agent, ready to add to its prompt. Only notes with words in them count, from the
 * last 90 days, the newest first. A "good" verdict is given too: it says what to keep doing.
 */
export declare function corrections(db: DB): Promise<Record<string, string>>;
