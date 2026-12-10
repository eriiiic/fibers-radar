/** Radar settings page: plain words, sections, the five-week calendar and the spending meter. */
export interface SettingDef { key: string; def: string; label: string; hint: string; kind: 'switch' | 'number' | 'select' | 'days'; options?: [string, string][] }
export interface SettingWords { label?: string; hint?: string; unit?: string; step?: number; opts?: [string, string][]; days?: boolean; hours?: boolean; every?: boolean; range?: [number, number, string, string]; only?: string; off?: [string, string] }
export declare const WORDS: Record<string, SettingWords>;
export declare const SECTIONS: { id: string; title: string; sub: string; keys: string[]; meter?: boolean; folded?: boolean }[];
export interface SettingsPlan { days: { ms: number; day: number; month: number; kind: 'edition' | 'read' | 'rest' | 'done'; refresh: boolean; past: boolean; today: boolean }[]; next: number | null; runs: number; every: number; readDays: number; perDay: number; cap: number; reserve: number; running: boolean; hour: number }
export declare function settingsPlan(s: Record<string, string>, nowMs: number, taken: string[]): SettingsPlan;
export declare function settingsGlance(p: SettingsPlan, used: number): { cal: string; facts: string; meter: string };
export declare function settingsBody(o: { all: SettingDef[]; s: Record<string, string>; taken: string[]; used: number; now?: number; notice?: string; sentence?: string }): string;
