// Shared admin kit: types for the TypeScript sites (CIO Helm, Board Tech Questions). See README.md.
// Do not edit a copy of this file in a site's repo: change it in eriiiic/dashboard admin-kit/ and sync it.

export type View = { days: number; all: boolean; path: string; params: URLSearchParams };
export type Badge = { count?: number; tone?: 'warn' | 'info'; title?: string };
export type NavItem = { path: string; label: string; icon?: string; dot?: string; badge?: Badge | null; exact?: boolean };
export type NavGroup = { title?: string; items: NavItem[] };
export type Series = { label: string; color: string; values: Map<string, number> };

export interface PageOpts {
  title: string;
  sub?: string;
  body: string;
  crumbs?: [string, string][];
  periodic?: boolean;
  envToggle?: boolean;
  status?: number;
  head?: string;
  [key: string]: unknown;
}

export interface SiteShell {
  brand: string;
  tag?: string;
  title?: string;
  root?: string;
  menu: (v: View, o: PageOpts) => NavGroup[];
  favicon?: string;
  footer?: string;
  envToggle?: boolean;
  refresh?: number;
}

export const esc: (s: unknown) => string;
export const pct: (a: number, b: number) => string;
export const n: (v: unknown) => number;
export const day: (s: unknown) => string;
export const when: (s: unknown) => string;
export const money: (cents: unknown, currency?: unknown, locale?: string) => string;
export const PERIODS: [number, string][];
export function viewOf(url: URL, o?: { presetsOnly?: boolean; env?: boolean }): View;
export function href(v: View, path: string, p?: Record<string, unknown>): string;
export const contactLink: (v: View, email: unknown, label?: unknown, path?: string) => string;
export const kpi: (label: string, value: unknown, sub?: string, tone?: string, spark?: string) => string;
export const delta: (now: number, before: number) => string;
export const pill: (text: string, tone?: string) => string;
export const hbar: (v: number, top: number, w?: number) => string;
export const card: (title: string, body: string, o?: { id?: string; sub?: string; actions?: string; flush?: boolean }) => string;
export const empty: (cols: number, text: string) => string;
export const tbl: (head: string, rows: string, cls?: string) => string;
export const notice: (msg: string | null | undefined, tone?: string, html?: boolean) => string;
export const ICONS: Record<string, string>;
export const icon: (name: string) => string;
export const badge: (b: Badge | null | undefined) => string;
export function navHtml(v: View, groups: NavGroup[], root: string): string;
export function controls(v: View, periodic: boolean, envToggle?: boolean): string;
export const HEADERS: Record<string, string>;
export function createAdmin(site: SiteShell): { page: (v: View, o: PageOpts) => Response };
export function pager(v: View, path: string, keep: Record<string, unknown>, pageNo: number, total: number, size: number): string;
export const lastDays: (count: number) => string[];
export const sameOrigin: (request: Request, url: URL) => boolean;
export const redirect: (location: string) => Response;
export const csvCell: (val: unknown) => string;
export const csv: (filename: string, cols: string[], rows: Record<string, unknown>[]) => Response;

export function barChart(dates: string[], series: Series[], aria: string): string;
export function sparkline(values: number[], color?: string): string;
export function trendChart(id: string, spec: Record<string, unknown> & { metrics: { key: string; label: string; money?: boolean }[]; metric: string }): string;
export function donut(parts: { label: string; color: string; value: number; text: string }[], centre?: string, sub?: string): string;

export function safeEqual(a: unknown, b: unknown): Promise<boolean>;
export function isAdmin(request: Request, password: unknown, user?: string): Promise<boolean>;
export const plainPage: (status: number, title: string, text: string, extra?: Record<string, string>) => Response;
export const DASHBOARD_HEADER: string;
export function fromDashboard(request: Request, env: { ADMIN_PROXY_SECRET?: string } | undefined): Promise<boolean>;
export function adminGate(request: Request, env: { ADMIN_PASSWORD?: string; ADMIN_PROXY_SECRET?: string; DB?: unknown }, o?: { realm?: string; needsDb?: boolean }): Promise<Response | null>;

export const CSS: string;
export const SCRIPT: string;
export const TREND_SCRIPT: string;
export const FONTS: string;
export const THEME_SCRIPT: string;
export type NeedItem = { count: number; text: string; href?: string; action?: string; tone?: 'bad' };
export type HealthCheck = [tone: string, title: string, text?: string] | { tone: string; title: string; text?: string };
/** One setup checklist line (inside <ul class="checks">): the how-to text folds away unless tone is 'bad'. */
export function checkRow(tone: '' | 'on' | 'bad' | 'preview' | string, title: string, msg?: string, help?: string): string;
export function checkNeeds(checks: HealthCheck[] | null | undefined, href?: string, action?: string): NeedItem | null;
export function needsYou(items: (NeedItem | null | undefined)[], o?: { checks?: HealthCheck[]; checksHref?: string; checksAction?: string }): string;
export function siteTrend(id: string, o: { days: number; metrics: { key: string; label: string; money?: boolean }[]; rows: { d: string; k: string; n: number }[]; currency?: string; name?: string; color?: string; metric?: string }): string;
export function heatmap(rows: { dow: number | string; hour: number | string; n: number }[], what?: string): string;
export const rate: (part: number, whole: number, color?: string) => string;
export interface Insights {
  days: number;
  conv: { label: string; rows: { source: string; people: number; bought: number; avgDays: number | null; d7: number }[] };
  cohorts: { week: string; n: number; buyers: number }[];
  refunds: { product: string; sold: number; refunded: number }[];
  heat: { title: string; what: string; rows: { dow: number | string; hour: number | string; n: number }[] }[];
  email: { week: string; sent: number; delivered: number; bounced: number; complained: number }[] | null;
  gaps?: string[];
}
export function insightsBody(d: Insights): string;
export interface CfEnv { CF_API_TOKEN?: string; CF_ACCOUNT_ID?: string; CF_WEB_ANALYTICS_SITE_TAG?: string; CF_ZONE_ID?: string; CF_FETCH?: typeof fetch }
export class CfError extends Error {}
export function cfConfigured(env: CfEnv): { token: boolean; rum: boolean; zone: boolean };
export function idProblems(env: CfEnv): { account?: string; zone?: string; site?: string };
export function verifyToken(env: CfEnv): Promise<{ ok: boolean; status?: string; message?: string }>;
export function windows(start: number, end: number, maxMs: number): [number, number][];
type Ranked = { key: string; views: number; visits: number };
export function webAnalytics(env: CfEnv, days: number, now?: number, hosts?: string[]): Promise<{
  since: string; until: string; clamped: boolean; site: boolean; totals: { views: number; visits: number };
  previous: { views: number; visits: number; partial: boolean } | null; daily: Map<string, { views: number; visits: number }>;
  paths: Ranked[]; referrers: Ranked[]; countries: Ranked[]; devices: Ranked[]; browsers: Ranked[]; os: Ranked[]; hosts: Ranked[];
}>;
export function zoneTraffic(env: CfEnv, days: number, now?: number): Promise<any>;
export interface TrafficSite { domain: string; worker: string; beacon?: string; redeploy?: boolean }
export function trafficSetup(env: CfEnv, site: TrafficSite, st?: object): string;
export function trafficBody(env: CfEnv, url: URL, v: View, site: TrafficSite): Promise<{ title: string; sub: string; body: string }>;

export interface RadarRef { key: string; label: string }
export interface RadarTrend { slug: string; name: string; ring: string; segment: string; strength: number; momentum: 'new' | 'rising' | 'steady' | 'fading'; weeks: number; series: number[]; href: string }
export interface RadarData {
  v: 1; site: string; name: string; href: string; publicUrl: string | null;
  on: { scheduled: boolean; public: boolean; autoPublish: boolean; ai: boolean };
  rings: RadarRef[]; segments: RadarRef[];
  ai: { today: number; cap: number; week: number; calls: number; failed: number };
  sources: { total: number; active: number; failing: number };
  funnel: Record<string, number>; waiting: number;
  lastRun: { at: string; trigger: string; did: string; errors: string } | null;
  running: { id?: number; trigger: string; stage: string; startedAt: string } | null;
  latest: { id?: number; week: string; title: string; view: string; publishedAt?: string; href: string } | null;
  focus: { title: string; week: string } | null;
  editions: { id?: number; week: string; title: string; status: string; at: string; href: string }[];
  trends: RadarTrend[];
  needs: { count: number; tone: string; text: string; href: string; action: string }[];
}
export const RADAR_FORMAT: Record<string, unknown>;
export const FREE_NEURONS: number;
export const neuronUsd: (neurons: number) => number;
export const radarResponse: (body: Record<string, unknown>) => Response;
export function readRadar(json: unknown): RadarData;
export const momentumPill: (m: string) => string;
export const RING_COLORS: string[];
export const ringColor: (i: number) => string;
export function radarChart(trends: Partial<RadarTrend>[], o?: { rings?: RadarRef[]; segments?: RadarRef[]; link?: (t: any) => string; label?: string }): string;
export const ringKey: (rings: RadarRef[]) => string;
export const editionPill: (status: string) => string;
export function trendRows(d: RadarData, o?: { link?: (path: string) => string; site?: string }): string;
export const TREND_HEAD: string;
export function radarSummary(d: RadarData, o?: { link?: (path: string) => string; needs?: boolean; run?: boolean }): string;
export function radarMenuItem(badge?: Badge | null): NavItem;
export function radarRunState(d: RadarData): string;
export const radarProgress: (url?: string) => string;
export const RADAR_PROGRESS_HEAD: string;

// Growth engine (growth.js)
export type EditLevel = 'never' | 'title' | 'meta' | 'content';
export interface GrowthType { type: string; match: string; edit: EditLevel; label?: string }
export interface GrowthAuthor { name: string; url?: string; jobTitle?: string; sameAs?: string[] }
export interface GrowthProfile { site: string; author?: GrowthAuthor; indexNowKey?: string; money?: string[]; types: GrowthType[] }
export const EDIT_LEVELS: EditLevel[];
export const NEVER_EDIT: string[];
export const AUTHOR: GrowthAuthor;
export function growthProfile(p?: Partial<GrowthProfile>): Required<GrowthProfile>;
export function pageType(profile: Required<GrowthProfile>, path: string): { type: string; edit: EditLevel; money: boolean };
export const growthResponse: (profile: Partial<GrowthProfile>) => Response;
export function readGrowth(json: unknown): Required<GrowthProfile>;
export function indexNowKey(url: string | URL, profile: Partial<GrowthProfile>): Response | null;
export function personLd(author?: GrowthAuthor): Record<string, unknown>;

// AI agents (agents.js): the model catalogue and the drawings of the agents view
export type Tier = 'free' | 'plan' | 'paid' | 'none';
export type Runner = 'workers-ai' | 'claude-code';
export interface CatalogModel { id: string; name: string; maker: string; tier: Tier; price?: [number, number]; good: string; avoid?: boolean }
export interface AgentInfo { id: string; label: string; job: string; group: string; models: string[]; defaults: string[]; tier: string; when: string; days?: number[] | null;
  prompt?: { href: string; version: number; custom: boolean; text: string } | null; calls?: { n: number; ok: number; neurons: number; last: string | null } | null;
  checks?: string | null; editable?: boolean; href?: string | null; off?: boolean; key?: string; modelLabel?: string | null; promptRoles?: string[] | null }
export interface AgentJob { id: string; label: string; what?: string; runner: string; cron?: string; when: string; ai: string; off?: boolean }
export interface AgentStep { agent?: string; pair?: [string, string]; label?: string; what?: string; kind?: 'none' | 'you' | 'out'; href?: string }
export interface AgentLane { title: string; sub?: string; steps: AgentStep[] }
export interface WeekRow { label: string; tier: string; cells: string[]; off?: boolean }
export interface AgentsData { v: number; site: string; name: string; runner: Runner; runnerText: string; budget: { cap: number; today: number; week: number };
  agents: AgentInfo[]; jobs: AgentJob[]; lanes: AgentLane[]; week: WeekRow[] }
export const AGENTS_FORMAT: number;
export const FREE_DAY: number;
export const DAYS: string[];
export const TIERS: Record<Tier, { label: string; short: string; note: string }>;
export const MODEL_CATALOG: CatalogModel[];
export const CALL_SIZE: Record<string, [number, number]>;
export const AGENTS_HEAD: string;
export function modelInfo(id: string, runner?: string): CatalogModel;
export function tierOf(models: string[] | undefined, runner?: string): Tier;
export function selectable(m: CatalogModel, runner: string): boolean;
export function neuronsPerCall(modelId: string, role: string): number | null;
export function usdPerCall(modelId: string, role: string): number | null;
export function neuronUsdOf(neurons: number): number;
export function costText(modelId: string, role: string, runner: string): string;
export function readAgents(d: unknown): AgentsData;
export function tierTag(t: string): string;
export function agentKey(): string;
export function agentMap(d: AgentsData, agentHref?: (a: AgentInfo) => string): string;
export function weekGrid(rows: WeekRow[], o?: { now?: Date; foot?: [string, string[], boolean[]?] }): string;
export function modelPicker(a: AgentInfo, runner: string, action: string): string;
export function catalogueTable(runner: string): string;
export function jobsTable(jobs: AgentJob[]): string;
export function agentsLede(list: AgentInfo[]): string;
