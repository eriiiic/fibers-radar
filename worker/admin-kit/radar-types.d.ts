// Shared radar engine (D68): the few D1 shapes it uses. A real D1Database satisfies DB; tests pass a fake one.
export type Row = Record<string, any>;
export interface Stmt {
  bind(...values: unknown[]): Stmt;
  first<T = Row>(): Promise<T | null>;
  all<T = Row>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface DB {
  prepare(sql: string): Stmt;
  batch(list: Stmt[]): Promise<unknown>;
}
/** An agent's role: the site's profile lists them (ROLES). */
export type Role = string;
