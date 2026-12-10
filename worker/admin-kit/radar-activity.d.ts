// Types for radar-activity.js (shared admin kit). Do not edit a copy in a site's repo.
type Env = { DB: any; AI?: any; [k: string]: any };
export type ActivityStatus = 'ok' | 'partial' | 'error' | 'skipped' | 'busy';
export interface ActivityResult { status: ActivityStatus; summary: string }
export interface ActivityJob { id: string; group: string; label: string; what: string; ai: boolean; inAll?: boolean; confirm?: string; radar?: string[]; run: (env: any) => Promise<ActivityResult> }
export interface ActivityConfig {
  jobs?: ActivityJob[];
  schedule?: ((env: any) => Promise<Record<string, string>>) | null;
  running?: ((env: any) => Promise<Record<string, string>>) | null;
}
export declare const ACTIVITY_PATH: string;
export declare const RADAR_JOBS: ActivityJob[];
export declare function configureActivity(o: { page?: (v: any, p: any) => Response | Promise<Response>; activity?: ActivityConfig }): void;
export declare function ensureActivity(db: any): Promise<void>;
export declare function radarSummary(r: any): ActivityResult;
export declare function activityJobs(): ActivityJob[];
export declare function track(db: any, job: string, trigger: string, fn: () => Promise<ActivityResult>): Promise<ActivityResult>;
export declare function recordTick(db: any, done: [string, string, string][]): Promise<void>;
export declare function activityFailed(db: any): Promise<number>;
export declare function activityRun(req: Request, env: Env): Promise<Response>;
export declare function activityPage(env: Env, url: URL, v: any, badges: any): Promise<Response>;
