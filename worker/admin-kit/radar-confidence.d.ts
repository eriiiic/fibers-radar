// Shared radar engine (D68): types for the TypeScript sites. Do not edit a copy in a site's repo.
/**
 * Confidence (D65): how sure we are, in three words a director reads the same way every week. Set by a rule in code
 * from the evidence, never by a model's number. The wording follows the intelligence-assessment practice (US ICD 203,
 * UK PHIA): the level says how good the evidence is, and the text must use matching words.
 *
 * Signal (one article): the analyst proposes a level; the code caps it by what one article can show.
 *   high      a primary source (research, regulator, institution, journal), two or more quotes found in its text, and at
 *             most one issue raised by the challenger
 *   moderate  at least one quote found in the text, or a primary source
 *   low       anything else
 *
 * Trend (its evidence over the last 12 weeks):
 *   high      three or more independent sources, of two or more kinds, one of them primary, and nothing against it
 *   moderate  two or more independent sources, or one primary source, and the evidence does not cut both ways
 *   low       one secondary source, or strong evidence both ways (two or more challenging signals, at least half as many as supporting ones)
 */
import type { DB } from './radar-types.js';
export type Level = 'low' | 'moderate' | 'high';
export declare const LEVELS: Level[];
export declare const LEVEL_LABEL: Record<Level, string>;
/** The words the text must use at each level (given to the strategist and checked by the reviewer). */
export declare const LEVEL_WORDS: Record<Level, string>;
export declare const PRIMARY_KINDS: Set<string>;
export declare function signalConfidence(o: {
    said?: unknown;
    saidWhy?: unknown;
    kind?: unknown;
    quotes: number;
    issues?: number;
}): {
    level: Level;
    why: string;
};
export declare function trendConfidence(ev: {
    source: unknown;
    kind: unknown;
    stance: unknown;
}[]): {
    level: Level;
    why: string;
    sources: number;
};
/** Trend confidence for several trends at once, from their evidence of the last 12 weeks. */
export declare function trendConfidences(db: DB, ids: number[]): Promise<Map<number, {
    level: Level;
    why: string;
    sources: number;
}>>;
/** A small label for admin and public pages. */
export declare const confidenceTag: (c: {
    level: Level;
} | null | undefined) => string;
