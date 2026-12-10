// Market data (worker/markets): the parsers of each source, the figures, the admin, the Markets page, the monthly
// radar item and the brief the agents get. Plus the Quarter bulletins (Fibers-wide, then one per unit). No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import site from '../worker/index.js';
import { applySeed, forgetSeed } from '../worker/seed.js';
import { parseFredCsv, parseFredJson, parseEurostat, parseEcbCsv } from '../worker/markets/fetch.js';
import { stats, marketBrief, monthlyItem, bigMoves } from '../worker/markets/brief.js';
import { CATALOG } from '../worker/markets/catalog.js';
import { forgetFrontend } from '../worker/v2/mode.js';

function d1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return {
    raw: db, prepare: (sql) => stmt(sql),
    batch: async (list) => {
      db.exec('BEGIN');
      try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
const B = 'https://fibers-radar.example.workers.dev';
const file = (p) => readFileSync(new URL(`../public${p}`, import.meta.url), 'utf8');
const assets = { fetch: async (req) => {
  const p = new URL(req.url).pathname;
  if (p === '/radar-shell/') return new Response(file('/radar-shell/index.html'), { headers: { 'content-type': 'text/html' } });
  if (p === '/404') return new Response(file('/404.html'), { headers: { 'content-type': 'text/html' } });
  return new Response('Not found', { status: 404 });
} };
const ctx = { waitUntil: () => {} };
// The site sits behind its password (worker/access.js): the tests sign in on every call.
const call = (env, path, init = {}) => site.fetch(new Request(B + path, { ...init, headers: { authorization: `Basic ${btoa('admin:pw')}`, ...(init.headers ?? {}) } }), env, ctx);
const text = async (env, path, init) => (await call(env, path, init)).text();

let shared;
async function seeded() {
  if (shared) return shared;
  forgetSeed(); forgetFrontend();
  const env = { ASSETS: assets, DB: d1(), ADMIN_PASSWORD: 'pw' };
  for (let i = 0; i < 60; i++) await applySeed(env.DB);
  shared = env;
  return env;
}

test('markets: each source is read, missing values skipped', () => {
  assert.deepEqual(parseFredCsv('observation_date,DCOILBRENTEU\n2026-11-03,64.1\n2026-11-04,.\n2026-11-05,63.5'), [{ date: '2026-11-03', value: 64.1 }, { date: '2026-11-05', value: 63.5 }]);
  assert.deepEqual(parseFredCsv('DATE,X\n2026-10-01,1'), [{ date: '2026-10-01', value: 1 }]);
  assert.deepEqual(parseFredCsv('<html>blocked</html>'), []);
  assert.deepEqual(parseFredJson({ observations: [{ date: '2026-10-01', value: '4.33' }, { date: '2026-11-01', value: '.' }] }), [{ date: '2026-10-01', value: 4.33 }]);
  const es = { id: ['freq', 'nace_r2', 'time'], size: [1, 1, 3], dimension: { time: { category: { index: { '2026-07': 0, '2026-08': 1, '2026-09': 2 } } } }, value: { 0: 98.1, 2: 97.4 } };
  assert.deepEqual(parseEurostat(es), [{ date: '2026-07-01', value: 98.1 }, { date: '2026-09-01', value: 97.4 }]);
  assert.deepEqual(parseEcbCsv('KEY,FREQ,TIME_PERIOD,OBS_VALUE\nX,M,2026-09,2.1\nX,M,2026-10,2.0'), [{ date: '2026-09-01', value: 2.1 }, { date: '2026-10-01', value: 2.0 }]);
  for (const s of CATALOG) { assert.ok(['fred', 'eurostat', 'ecb'].includes(s.source), s.id); assert.ok(s.label && s.group, s.id); assert.doesNotMatch(s.label, /Automotive/); }
  assert.equal(new Set(CATALOG.map((s) => s.id)).size, CATALOG.length, 'ids are unique');
});

test('markets: changes on 3 months and a year, in % or points', () => {
  const pts = [{ date: '2025-11-28', value: 80 }, { date: '2026-08-28', value: 70 }, { date: '2026-11-28', value: 63 }];
  const s = stats({ id: 'brent', read: 'pct', grp: 'energy' }, pts);
  assert.equal(s.chg3, -10);
  assert.equal(s.chg12, -21.3);
  const r = stats({ id: 'dfr', read: 'pts', grp: 'macro' }, [{ date: '2025-11-01', value: 3 }, { date: '2026-08-01', value: 2.25 }, { date: '2026-11-01', value: 2 }]);
  assert.equal(r.chg3, -0.25);
  assert.equal(r.chg12, -1);
  assert.deepEqual(bigMoves([s, r]).map((x) => x.id), ['brent', 'dfr']);
});

test('markets: admin, page, the brief for the agents and the monthly radar item', async () => {
  const env = await seeded();
  const auth = { authorization: `Basic ${btoa('admin:pw')}`, origin: B, 'content-type': 'application/x-www-form-urlencoded' };
  const page = await call(env, '/admin/markets');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Brent crude oil/);
  assert.match(await text(env, '/markets'), /Market data is on its way/);
  // A typed series and its values.
  assert.equal((await call(env, '/admin/markets/save', { method: 'POST', headers: auth, body: 'action=add&source=typed&label=Test+PX+Asia&unit=USD+a+tonne&grp=chain&note=Company+release' })).status, 303);
  assert.equal((await call(env, '/admin/markets/save', { method: 'POST', headers: auth, body: `action=values&id=x_test_px_asia&values=${encodeURIComponent('2026-08-31,1000\n2026-11-30,900')}` })).status, 303);
  // Brent, as if fetched.
  const ins = env.DB.raw.prepare(`INSERT INTO mk_obs (series_id, date, value) VALUES (?, ?, ?)`);
  for (const [d, v] of [['2025-11-28', 80], ['2026-08-28', 70], ['2026-11-28', 63]]) ins.run('brent', d, v);
  const html = await text(env, '/markets');
  assert.match(html, /class="v2-mk"/);
  assert.match(html, /Brent crude oil/);
  assert.match(html, /Test PX Asia/);
  assert.match(html, /−10\.0%/);
  assert.match(html, /<span>Markets<\/span>/, 'in the menu');
  assert.doesNotMatch(html, /\bAutomotive\b(?! Interiors)/);
  const mob = await text(env, '/markets?bu=automotive');
  assert.doesNotMatch(mob, /Cotton \(Cotlook/, 'a Lifestyle-only series is not in Mobility');
  const brief = await marketBrief(env.DB);
  assert.match(brief, /Brent crude oil: 63\.00 USD a barrel \(28 Nov 2026\), −10\.0% over 3 months/);
  // Too few series: no radar item yet. With five, one a month.
  env.DB.raw.prepare(`CREATE TABLE IF NOT EXISTS radar_items (id INTEGER PRIMARY KEY AUTOINCREMENT, source_id INTEGER, url TEXT NOT NULL, url_key TEXT NOT NULL UNIQUE, title TEXT NOT NULL, title_key TEXT, snippet TEXT, published_at TEXT, collected_at TEXT, status TEXT, reason TEXT, manual INTEGER, attempts INTEGER DEFAULT 0)`).run();
  for (const id of ['wti', 'gas_eu', 'cotton']) for (const [d, v] of [['2026-08-28', 10], ['2026-11-28', 12]]) ins.run(id, d, v);
  const RealDate = Date;
  globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : ['2026-12-09T03:00:00Z'])); } static now() { return new RealDate('2026-12-09T03:00:00Z').getTime(); } };
  try {
    const one = await monthlyItem(env);
    assert.equal(one.added, true);
    assert.match(one.title, /^Market data, December 2026: /);
    assert.equal((await monthlyItem(env)).added, false, 'once a month');
  } finally { globalThis.Date = RealDate; }
  const item = env.DB.raw.prepare(`SELECT status, snippet FROM radar_items WHERE url_key = 'markets:2026-12'`).get();
  assert.equal(item.status, 'shortlisted');
  assert.match(item.snippet, /Brent crude oil/);
});

test('quarter: one bulletin for all Fibers, each unit its own when picked', async () => {
  const env = await seeded();
  const all = await text(env, '/companies?tab=quarter');
  assert.match(all, /All Fibers, Q3 2026/);
  assert.match(all, /rewarded integration, mix and cost discipline/);
  assert.match(all, /class="qt-units"/);
  assert.doesNotMatch(all, /Tyre makers: Q3 2026 scorecard/, 'the unit pages are one click away, not stacked');
  const mob = await text(env, '/companies?bu=automotive&tab=quarter');
  assert.match(mob, /Tyre makers: Q3 2026 scorecard/);
  assert.doesNotMatch(mob, /All Fibers, Q3 2026/);
  assert.doesNotMatch(all, /IVL Mobility|core 1\.1%|core 0\.6%/);
});
