// Types for radar-admin.js (D68): the radar admin pages, shared by every site with a radar.
import type { View } from './ui.js';
type Row = Record<string, any>;
/** The Worker bindings the radar admin uses: D1 and Workers AI. */
export type RadarAdminEnv = { DB?: any; AI?: any };
type Badges = Record<string, number | undefined>;
export type RadarPageFn = (v: View, o: any) => Response | Promise<Response>;
/** Gives the radar admin the site's page shell (createAdmin().page) and an optional hook after a switch changes. */
export declare function useRadarAdmin(o: { page: RadarPageFn; afterToggle?: (key: string, value: string) => void }): void;
export declare function runProgress(env: RadarAdminEnv, url: URL): Promise<Response>;
export declare function radarOverview(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function radarRun(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function radarStop(env: RadarAdminEnv): Promise<Response>;
export declare function radarToggle(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function editionsPage(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function editionPage(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function editionSave(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function trendsPage(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function trendSave(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function signalsPage(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function itemPage(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function callPage(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function signalStatus(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function signalRetry(env: RadarAdminEnv): Promise<Response>;
export declare function feedbackSave(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function signalAdd(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function sourcesPage(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function sourceAdd(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function sourceSave(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function sourceDelete(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function sourceTest(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function promptsPage(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function promptSave(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function promptTest(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function scheduleText(s: Record<string, string>, now?: Date, taken?: Set<string>): string;
export declare function radarSettingsPage(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function radarSettingsSave(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function runsPage(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function focusSave(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function radarJson(env: RadarAdminEnv): Promise<Response>;
export declare function radarStatusNeeds(env: RadarAdminEnv): Promise<Row[]>;
export declare function monthlyPage(env: RadarAdminEnv, url: URL, v: View, badges: Badges): Promise<Response>;
export declare function monthlySave(req: Request, env: RadarAdminEnv): Promise<Response>;
export declare function radarNeedItems(ready: Row[], failed: Row[], failing: number, ai: boolean, dives?: Row | null): Row[];
export declare const busyText: (b: { id: number; trigger: string; stage: string; startedAt: string }) => string;
/** An edition's status in plain words (D69). */
export declare const EDITION_STATUS: Record<string, string>;
export declare const RADAR_DEFAULTS_FOR_TESTS: { CHARTER: string; PROMPTS: Record<string, string>; isoWeek: (d?: Date) => string };
