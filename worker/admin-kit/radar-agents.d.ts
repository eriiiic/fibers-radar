// Types for radar-agents.js (shared admin kit). Do not edit a copy in a site's repo.
import type { AgentInfo, AgentJob, AgentLane, AgentsData, Runner, WeekRow } from './index.js';
type Env = { DB: any; AI?: any; [k: string]: any };
type View = any;
type Badges = any;
export interface AgentsExtra { agents?: AgentInfo[]; jobs?: AgentJob[]; lanes?: AgentLane[]; week?: WeekRow[] }
export interface AgentsConfig {
  runner?: Runner;
  runnerText?: string;
  cron?: string;
  work?: { days: number[]; when: string; cell?: string } | null;
  extra?: ((env: any, ctx: { s: Record<string, string>; calls: Record<string, { n: number; ok: number; neurons: number; last: string | null }>; runner: Runner }) => Promise<AgentsExtra>) | null;
}
export declare function configureAgents(o: { page?: (v: View, p: any) => Response | Promise<Response>; agents?: AgentsConfig }): void;
export declare function agentsData(env: Env, o?: { full?: boolean }): Promise<AgentsData>;
export declare function agentsJson(env: Env): Promise<Response>;
export declare function agentsPage(env: Env, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function agentsModelsSave(req: Request, env: Env): Promise<Response>;
export declare function growthAgents(): AgentsExtra;
