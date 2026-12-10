// Types for radar-guide.js (shared admin kit). Do not edit a copy in a site's repo.
type Env = { DB: any; AI?: any; [k: string]: any };
export type GuideKind = 'code' | 'ai' | 'you' | 'out' | 'none';
export interface GuideCell { kind: GuideKind; title: string; what?: string; href?: string | null }
export interface GuideRow { name: string; sub?: string; cells: GuideCell[] }
export interface GuideNode { t: string; s: string; kind: GuideKind }
export interface GuideLoop { id: string; title: string; center: [string, string]; nodes: GuideNode[] }
export interface GuideFacts { sources: number; weekly: boolean; scoutDays: string; edition: string; budget: string }
export interface GuideRoutine { when: string; sub: string; steps: [string, string, string?][] }
export interface GuideWhereGroup { title?: string; setup?: boolean; items: { path: string; label: string; what?: string }[] }
export interface GuideConfig {
  lede?: string;
  rowName?: string;
  rows?: (env: any, x: GuideFacts) => Promise<GuideRow[]>;
  mapNote?: (env: any, x: GuideFacts) => Promise<string>;
  loopNodes?: (env: any, x: GuideFacts) => Promise<GuideNode[]>;
  loops?: (env: any, x: GuideFacts) => Promise<GuideLoop[]>;
  checks?: { a: string; b: string; what: string; result: string; code?: boolean }[];
  routine?: GuideRoutine[];
  group?: (agent: any) => string;
  where?: (v: any) => string;
}
export declare const GUIDE_PATH: string;
export declare function configureGuide(o: { page?: (v: any, p: any) => Response | Promise<Response>; guide?: GuideConfig; tabs?: { work: [string, string][]; setup: [string, string][] } | null }): void;
export declare function shortDays(days: number[]): string;
export declare function RADAR_ROUTINE(weekly: boolean): GuideRoutine[];
export declare function ring(id: string, title: string, center: [string, string], nodes: GuideNode[]): string;
export declare function whereMap(groups: GuideWhereGroup[]): string;
export declare function guidePage(env: Env, url: URL, v: any, badges: any): Promise<Response>;
