// Fibers Radar: the profile the shared engine reads, the pages, the admin gate, the noindex rule and the one-time seed.
// No test reaches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index.js';
import * as P from '../worker/radar/profile.js';
import { applySeed, forgetSeed } from '../worker/seed.js';
import { NOISE, styleCheck } from '../worker/admin-kit/radar-pipeline.js';
import seed from '../worker/seed/edition-1.json' with { type: 'json' };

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
  if (p === '/robots.txt') return new Response(file('/robots.txt'));
  return new Response('Not found', { status: 404 });
} };
const mkEnv = (extra = {}) => ({ ASSETS: assets, DB: d1(), ADMIN_PASSWORD: 'pw', ...extra });
const auth = { authorization: `Basic ${btoa('admin:pw')}`, origin: B };
const ctx = { waitUntil: () => {} };
const call = (env, path, init = {}) => worker.fetch(new Request(B + path, init), env, ctx);

test('profile: everything the engine reads is there and consistent', () => {
  for (const k of ['ROLES', 'ROLE_INFO', 'GROUPS', 'RINGS', 'CHARTER', 'PROMPTS', 'MODELS', 'SETTINGS', 'SETTING_DEFAULTS', 'USER_AGENT', 'RADAR_PACKS', 'PACK_SLUGS', 'packTitle', 'packHref', 'SOURCES', 'SITE']) assert.ok(P[k] !== undefined, k);
  assert.deepEqual(Object.keys(P.GROUPS), ['feedstock', 'markets', 'competition', 'rules', 'circular']);
  assert.deepEqual(Object.keys(P.RINGS), ['act', 'prepare', 'watch']);
  for (const r of P.ROLES) { assert.ok(P.PROMPTS[r]?.length > 200, `prompt ${r}`); assert.ok(P.MODELS[r]?.length, `models ${r}`); assert.ok(P.ROLE_INFO[r], `info ${r}`); }
  assert.ok(P.GROUPS[P.SITE.defaultGroup]);
  assert.deepEqual(P.RADAR_PACKS.map((p) => p.slug), ['automotive', 'lifestyle', 'nonwovens'], 'the three business units, not products');
  assert.equal(P.packHref('automotive'), '/radar?bu=automotive');
  assert.match(P.SITE.public.indexMeta, /noindex/);
  for (const g of Object.keys(P.GROUPS)) { assert.ok(P.PROMPTS.scout.includes(g)); assert.ok(P.PROMPTS.strategist.includes(g)); assert.ok(P.SITE.public.svg.labels[g]); }
});

test('profile: the seed sources are well formed and unique', () => {
  const KINDS = ['research', 'regulator', 'institution', 'journal', 'news', 'blog', 'community', 'security'];
  const seen = new Set();
  for (const s of P.SOURCES) {
    assert.ok(s.name && /^https:\/\//.test(s.feed_url), `feed of ${s.name}`);
    assert.ok(KINDS.includes(s.kind), `kind of ${s.name}`);
    assert.ok(s.weight >= 1 && s.weight <= 5 && s.lens, `weight and lens of ${s.name}`);
    assert.ok(!seen.has(s.feed_url), `duplicate ${s.feed_url}`);
    seen.add(s.feed_url);
  }
});

test('noise: market-size reports and share news never reach a model; real industry news does', () => {
  for (const t of ['Polyester Staple Fiber Market Size to Reach USD 45 Billion by 2032', 'Nonwoven fabrics market report 2026: 6.1% CAGR', 'Visit us at booth B12 at INDEX', 'Toray shares jump on buyback', 'Recycled PET market outlook 2026-2034, $12.5 billion by 2034'])
    assert.ok(NOISE.test(t), t);
  for (const t of ['EU imposes anti-dumping duties on polyester staple fibre from China', 'Reliance to close polyester plant', 'PTA margins fall as new Chinese lines start', 'Kimberly-Clark to split off its tissue business'])
    assert.ok(!NOISE.test(t), t);
});

test('style check: banned words and competitor alignment are caught', () => {
  const bad = styleCheck({ title: 'A view', view: 'The landscape is shifting. The business should align with competitors on prices.', patterns: [], trends: [] });
  assert.ok(bad.some((i) => /landscape/i.test(JSON.stringify(i))));
  assert.ok(bad.some((i) => /competitor|investment/i.test(JSON.stringify(i))));
});

test('pages: an empty radar says so, is never indexed, and / leads to it', async () => {
  const env = mkEnv();
  const home = await call(env, '/');
  assert.equal(home.status, 302);
  assert.equal(home.headers.get('location'), '/radar');
  const r = await call(env, '/radar');
  if (!seed.length) {
    assert.equal(r.status, 200);
    assert.match(await r.text(), /first edition is being written/);
  }
  assert.match(r.headers.get('x-robots-tag'), /noindex/);
  assert.doesNotMatch(r.headers.get('cache-control') ?? '', /public/);
  const robots = await call(env, '/robots.txt');
  assert.match(await robots.text(), /Disallow: \//);
  assert.match(robots.headers.get('x-robots-tag'), /noindex/);
  assert.equal((await call(env, '/radar/no-such-trend')).status, 404);
  assert.equal((await call(env, '/radar-shell/')).status, 404);
});

test('admin: closed without the password, open with it, radar pages and JSON answer', async () => {
  const env = mkEnv();
  assert.equal((await call(env, '/admin/radar')).status, 401);
  assert.equal((await call(mkEnv({ ADMIN_PASSWORD: '' }), '/admin/radar')).status, 503);
  assert.equal((await call(env, '/admin', { headers: auth })).headers.get('location'), '/admin/radar');
  for (const p of ['/admin/radar', '/admin/radar/editions', '/admin/radar/trends', '/admin/radar/signals', '/admin/radar/sources', '/admin/radar/prompts', '/admin/radar/settings', '/admin/radar/runs']) {
    const r = await call(env, p, { headers: auth });
    assert.equal(r.status, 200, p);
    assert.match(await r.text(), /Fibers Radar/);
  }
  const j = await (await call(env, '/admin/radar.json', { headers: auth })).json();
  assert.equal(j.site, 'Fibers Radar');
  const s = await (await call(env, '/admin/status.json', { headers: auth })).json();
  assert.ok(Array.isArray(s.needs));
  assert.equal((await call(env, '/admin/radar/run', { method: 'POST', headers: { authorization: auth.authorization, origin: 'https://evil.example' } })).status, 403);
});

test('seed: the second edition follows the first and starts the trend lines', async () => {
  forgetSeed();
  const env = mkEnv();
  assert.equal(await applySeed(env.DB), true);
  const one = (sql) => env.DB.raw.prepare(sql).get();
  assert.equal(one(`SELECT COUNT(*) AS c FROM radar_editions WHERE status = 'published'`).c, 2);
  assert.equal(one(`SELECT value FROM radar_settings WHERE key = 'claude_seed_2'`).value, 'done');
  assert.equal(one(`SELECT COUNT(*) AS c FROM radar_trends WHERE status = 'live'`).c, 15);
  assert.equal(one(`SELECT COUNT(*) AS c FROM radar_trend_weeks WHERE week = '2026-W49'`).c, 15);
  assert.equal(one(`SELECT COUNT(*) AS c FROM radar_trend_weeks w JOIN radar_trends t ON t.id = w.trend_id WHERE w.week = '2026-W49'`).c, 15, 'every week row belongs to a trend');
  assert.equal(one(`SELECT COUNT(*) AS c FROM radar_trend_items ti LEFT JOIN radar_items i ON i.id = ti.item_id WHERE i.id IS NULL`).c, 0, 'every link has its article');
  assert.equal(one(`SELECT ring FROM radar_trends WHERE slug = 'recycled-pet-loses-its-premium'`).ring, 'act');
  assert.equal((await call(env, '/radar/chinese-overcapacity-moves-downstream')).status, 200);
  assert.equal((await call(env, '/radar/edition/2026-w49')).status, 200);
  forgetSeed();
  assert.equal(await applySeed(env.DB), false, 'second time: nothing');
  forgetSeed();
});

test('seed: applied once, in one transaction, and the pages then show the edition', async () => {
  forgetSeed();
  const env = mkEnv();
  const list = seed.length ? seed : [
    { sql: `INSERT INTO radar_trends (id, slug, name, ring, grp, status, shift, movement) VALUES (1, 'test-trend', 'Test trend', 'prepare', 'feedstock', 'live', 'Something is changing in the test chain for good.', 'new')`, params: [] },
    { sql: `INSERT INTO radar_editions (id, week, status, title, view, changes_json, signal_ids, published_at) VALUES (1, '2026-W48', 'published', 'Opening edition', 'A first view.', '{"patterns":[],"trends":[]}', '[]', datetime('now'))`, params: [] },
  ];
  assert.equal(await applySeed(env.DB, list), true);
  forgetSeed();
  assert.equal(await applySeed(env.DB, list), false, 'second time: nothing');
  const n = env.DB.raw.prepare(`SELECT COUNT(*) AS c FROM radar_editions WHERE status = 'published'`).get().c;
  assert.equal(n, 1);
  const r = await call(env, '/radar');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /<svg class="rd-svg"/);
  for (const u of ['automotive', 'lifestyle', 'nonwovens']) assert.match(html, new RegExp(`class="rd-buview" data-bu="${u}" hidden`), `view for ${u}`);
  assert.match(html, /<nav class="rd-bu"/);
  assert.match(html, /noindex/);
  assert.doesNotMatch(html, /__RADAR_/);
  const t = env.DB.raw.prepare(`SELECT slug FROM radar_trends WHERE status = 'live' LIMIT 1`).get();
  const tp = await call(env, `/radar/${t.slug}`);
  assert.equal(tp.status, 200);
  assert.match(await tp.text(), /What is changing/);
  const e = env.DB.raw.prepare(`SELECT week FROM radar_editions WHERE status = 'published' LIMIT 1`).get();
  assert.equal((await call(env, `/radar/edition/${e.week.toLowerCase()}`)).status, 200);
  forgetSeed();
  // A failing statement rolls everything back, marker included.
  const env2 = mkEnv();
  await assert.rejects(applySeed(env2.DB, [{ sql: 'INSERT INTO no_such_table VALUES (1)', params: [] }]));
  assert.equal(env2.DB.raw.prepare(`SELECT COUNT(*) AS c FROM radar_settings WHERE key = 'claude_seed_1'`).get().c, 0);
  forgetSeed();
});
