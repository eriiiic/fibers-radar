// Shared radar engine (D68): types for the TypeScript sites. Do not edit a copy in a site's repo.
/**
 * Board Tech Radar (D51): the weight of each trend, so the radar evolves rather than lurches.
 *
 * Each published edition records, for every live trend, the evidence it got that week (signals that support it, minus
 * signals that challenge it, each weighted by the scout's score) in radar_trend_weeks. From that series:
 *   - strength: evidence with a slow decay (a trend with nothing new fades by about a sixth a week);
 *   - momentum: the last 4 weeks against the 8 before (rising, steady, fading), or "new" for its first weeks;
 *   - quiet weeks: weeks since the last supporting signal.
 * The strategist sees all of it, and the code rules in guardDraft keep its proposals in proportion.
 */
import type { DB, Row } from './radar-types.js';
export declare const DECAY = 0.85;
export type Momentum = 'new' | 'rising' | 'steady' | 'fading';
export interface TrendWeight {
    strength: number;
    momentum: Momentum;
    quiet: number;
    weeks: number;
    series: number[];
    strengths: number[];
    weekLabels: string[];
    last: number;
    prev: number;
}
/** Weight of one signal: the scout's score around 7, between 0.5 and 1.5. */
export declare const signalWeight: (score: unknown) => number;
/** Strength, momentum and quiet weeks from a series of weekly net evidence, oldest first. */
export declare function weigh(series: number[], supports?: number[]): Omit<TrendWeight, 'weekLabels'>;
/**
 * Records this edition's week for every live trend (and the ones it retired), from radar_trend_items. Called inside
 * publishEdition after its batch, so the links and rings are final.
 */
export declare function recordWeek(db: DB, editionId: number, week: string): Promise<void>;
type WeekRow = {
    week: string;
    net: number;
    support: number;
    challenge: number;
    strength: number;
    ring: string;
    momentum: string;
    signals: number;
};
/** The recorded weeks of these trends, oldest first (at most the last 26). */
export declare function history(db: DB, ids: number[]): Promise<Map<number, WeekRow[]>>;
/** Weight of each trend by id, from its recorded weeks (a trend not yet recorded is "new" with no strength). */
export declare function weights(db: DB, ids: number[]): Promise<Map<number, TrendWeight & {
    history: WeekRow[];
}>>;
export declare const RING_ORDER: string[];
export declare const BASELINE_MAX = 12;
export interface LiveTrend {
    ring: string;
    strength: number;
    momentum: Momentum;
    quiet: number;
    weeks: number;
}
/**
 * Stability rules, in code: whatever the strategist proposes, the radar changes in proportion to the evidence.
 *  - At most 3 new trends; a new trend starts at Watch, or Prepare with at least 3 supporting signals; never at once in the inner ring.
 *  - A ring moves one step at a time. Inwards needs 2 supporting signals this week (or 1 and rising momentum);
 *    outwards needs a challenging signal, fading momentum or 4 quiet weeks.
 *  - A trend is retired only when weak (strength under 1), quiet for 8 weeks, or challenged by 2 signals this week.
 * Each change blocked or softened carries a `guard` note the editor sees in /admin, and can override there.
 */
export declare function guardTrends<T extends Row>(trends: T[], live: Map<string, LiveTrend>): T[];
/** Live trends with their weight, for the strategist and for guardTrends. */
export declare function liveTrends(db: DB): Promise<Row[]>;
export declare const thisWeek: () => string;
export {};
