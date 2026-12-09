// Shared radar engine: types for the TypeScript sites. Do not edit a copy in a site's repo.
/**
 * Prompt versions and the performance test. radar_prompt_history holds every version with its status (draft,
 * checked, active, retired, discarded); radar_prompt_changes logs every test and every switch.
 */
import type { DB } from './radar-types.js';
export type PromptStatus = 'draft' | 'checked' | 'active' | 'retired' | 'discarded';
export interface PromptVersion { version: number; text: string; note: string; status: PromptStatus; basedOn: number | null; check: TestResult | null; checkedAt: string | null; activatedAt: string | null; createdAt: string | null; builtIn?: boolean }
export interface TestLine { id: number; title: string; before: string; after: string; same: boolean | null; feedback?: { verdict: string; note: string | null }; signal?: string }
export interface TestResult { cases: number; answered: number; failed: number; neurons: number; metrics: { label: string; before: string; after: string }[]; lines: TestLine[]; against: number; version: number; at: string; usable: boolean }
export declare const TESTED: Record<string, string>;
export declare const STATUS_LABEL: Record<PromptStatus, string>;
export declare const TEST_SIZE: Record<string, number>;
export declare const TEST_COST: Record<string, string>;
export declare function checkOf(role: string): 'golden' | 'try';
export declare function isRole(role: string): boolean;
/** A site's own versioned prompt (see registerPrompts in radar-prompts.js). */
export interface ExtPrompt {
  label: string; builtIn: string; key: string; vkey: string; callRole: string;
  system?: (text: string, db: DB) => Promise<string> | string; noSample?: string;
  models?: (db: DB) => Promise<string[]> | string[]; budget?: (db: DB) => Promise<number> | number;
  sample?: (db: DB) => Promise<string> | string; sampleNote?: string;
  maxTokens?: number; schema?: unknown; locked?: string[]; after?: (db: DB) => Promise<unknown> | unknown;
}
export declare function registerPrompts(map: Record<string, ExtPrompt>): void;
export declare function extPrompt(role: string): ExtPrompt | null;
export declare function callRoleOf(role: string): string;
export declare function promptVersions(db: DB, role: string, s?: Record<string, string>): Promise<{ active: number; versions: PromptVersion[]; latest: number }>;
export declare function saveDraft(db: DB, role: string, text: string, note?: string, basedOn?: unknown): Promise<{ version?: number; error?: string }>;
export declare function activateVersion(db: DB, role: string, v: number, reason?: string): Promise<{ ok?: true; from?: number; to?: number; kind?: string; error?: string }>;
export declare function discardVersion(db: DB, role: string, v: number): Promise<{ ok?: true; error?: string }>;
export declare function testVersion(env: { DB: DB; AI: unknown }, db: DB, role: string, v: number): Promise<TestResult & { error?: string }>;
export declare function promptChanges(db: DB, role: string, limit?: number): Promise<Record<string, unknown>[]>;
export declare function versionStats(db: DB, role: string): Promise<{ version: number; calls: number; okShare: number | null; neurons: number; total: number; ms: number; tokensOut: number; first: string; last: string; feedback: { good: number; wrong: number } }[]>;
export declare function agentUsage30(db: DB): Promise<Record<string, { calls: number; failed: number; neurons: number; ms: number | null; series: number[] }>>;
export declare function draftCounts(db: DB): Promise<Record<string, number>>;
export declare function lineDiff(a: string, b: string): { op: '=' | '+' | '-'; text: string }[];
