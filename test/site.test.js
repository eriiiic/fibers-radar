// Fibers Radar: the profile the shared engine reads, the pages, the admin gate, the noindex rule and the one-time seed.
// No test reaches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import site from '../worker/index.js';
// The whole site needs the password: every request below signs in unless it says x-test-anon (the gate tests do).
const worker = { ...site, fetch: (req, env, ctx) => {
  if (!req.headers.has('authorization') && !req.headers.has('x-test-anon')) { const r = new Request(req); r.headers.set('authorization', `Basic ${btoa('admin:pw')}`); return site.fetch(r, env, ctx); }
  return site.fetch(req, env, ctx);
} };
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
// The classic front end, for the tests written against it (the new one is the default; see test/v2.test.js).
const CLASSIC = { cookie: 'fr_ui=classic' };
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

test('admin: behind the site password when it is set, open when it is not; radar pages and JSON answer', async () => {
  const env = mkEnv();
  assert.equal((await call(env, '/admin/radar', { headers: { 'x-test-anon': '1' } })).status, 401);
  assert.equal((await call(mkEnv({ ADMIN_PASSWORD: '' }), '/admin/radar')).status, 200);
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
  assert.equal(one(`SELECT COUNT(*) AS c FROM radar_editions WHERE status = 'published'`).c, 3);
  assert.equal(one(`SELECT value FROM radar_settings WHERE key = 'claude_seed_2'`).value, 'done');
  // The third edition (W50, three-agent cycle) is published by the engine itself, once.
  assert.equal(one(`SELECT value FROM radar_settings WHERE key = 'claude_seed_4_published'`).value, 'done');
  assert.equal(one(`SELECT COUNT(*) AS c FROM radar_trends WHERE status = 'live'`).c, 18);
  assert.equal(one(`SELECT COUNT(*) AS c FROM radar_trend_weeks WHERE week = '2026-W50'`).c, 18);
  assert.equal(one(`SELECT ring FROM radar_trends WHERE slug = 'us-apparel-sourcing-leaves-china'`).ring, 'watch');
  assert.equal(one(`SELECT ring FROM radar_trends WHERE slug = 'polyester-keeps-taking-share'`).ring, 'watch');
  assert.equal((await call(env, '/radar/edition/2026-w50')).status, 200);
  assert.equal((await call(env, '/radar/airbag-textiles-move-to-asia')).status, 200);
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
  const r = await call(env, '/radar', { headers: CLASSIC });
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /<svg class="rd-svg"/);
  for (const u of ['automotive', 'lifestyle', 'nonwovens']) assert.match(html, new RegExp(`class="rd-buview" data-bu="${u}" hidden`), `view for ${u}`);
  assert.match(html, /<nav class="sb-units" aria-label="Business unit">/);
  assert.doesNotMatch(html, /aria-label="Main"/, "the old two-link menu is gone");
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

test('companies: the list is seeded once, shown per business unit, and editable in the admin', async () => {
  const { forgetCompanies } = await import('../worker/companies/db.js');
  const co = (await import('../worker/companies/seed.json', { with: { type: 'json' } })).default;
  forgetSeed(); forgetCompanies(); (await import('../worker/companies/strategy.js')).forgetStrategy(); (await import('../worker/companies/results.js')).forgetResults();
  const env = mkEnv();
  const get = (p, h = {}) => worker.fetch(new Request(B + p, { headers: h }), env, ctx);
  const post = (p, body) => worker.fetch(new Request(B + p, { method: 'POST', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }), env, ctx);
  for (let i = 0; i < 40; i++) await applySeed(env.DB);
  let r = await get('/companies');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('x-robots-tag'), /noindex/);
  let html = await r.text();
  assert.match(html, /<h1>Peer map<\/h1>|Customers and competitors/);
  const n = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_companies`).first()).c;
  const ka = (await import('../worker/companies/customers-2.json', { with: { type: 'json' } })).default;
  const l3 = (await import('../worker/companies/landscape-3.json', { with: { type: 'json' } })).default;
  assert.equal(n, co.companies.length + ka.companies.length + l3.companies.length); // later lists never clash with the first
  assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_reports`).first()).c, co.reports.length);
  assert.equal((await env.DB.prepare(`SELECT active FROM co_companies WHERE slug = 'kordarna-plus'`).first()).active, 0);
  assert.equal((await env.DB.prepare(`SELECT tier FROM co_companies WHERE slug = 'arvind'`).first()).tier, 'indirect');
  assert.equal((await env.DB.prepare(`SELECT active FROM co_companies WHERE slug = 'jiangsu-sanfame'`).first()).active, 0);
  // The 18-month outlook per unit sits above the reading under Readings.
  const ol = await (await get('/companies?bu=lifestyle')).text();
  assert.match(ol, /co-unit--lifestyle"><b>LS<\/b>Lifestyle<\/p><h3 class="co-reading__h">Market trend and outlook, next 18 months/);
  assert.match(ol, /class="co-outlook__call"/);
  assert.match(ol, /<dt>Prices and margins<\/dt>/);
  assert.match(ol, /class="co-ol__d is-head"><svg class="co-ol__arrow" viewBox="0 0 24 24" role="img" aria-label="Rising">/, 'more capacity reads as a headwind');
  assert.match(ol, /Customers ask for lower prices in H1 2027/);
  assert.match(ol, /class="co-tl__rows"/);
  const mob = await (await get('/companies?bu=automotive')).text();
  assert.match(mob, /At any time<\/p><ul class="co-tl__list"><li>Any decision on a US safeguard/);
  assert.match(mob, /co-tl__pt|co-tl__bar" style="left:/);
  assert.doesNotMatch(ol, /\[down:/, 'the direction tags never show as text');
  assert.ok(ol.indexOf('co-outlook') < ol.indexOf('what the reports say'), 'outlook on top of the reading');
  assert.equal((await env.DB.prepare(`SELECT name FROM co_companies WHERE slug = 'radicigroup'`).first()).name, 'Raditex (formerly RadiciGroup textiles)');
  const tk = JSON.parse((await env.DB.prepare(`SELECT p.data FROM co_profiles p JOIN co_companies c ON c.id = p.company_id WHERE c.slug = 'tongkun-group'`).first()).data);
  assert.equal(tk.scores.finance, 4);
  assert.match(tk.why.scale, /14\.6 Mt/);
  const own = JSON.parse((await env.DB.prepare(`SELECT data FROM co_strategy WHERE key = 'own'`).first()).data);
  assert.ok(own.why.finance);
  const yk = JSON.parse((await env.DB.prepare(`SELECT p.data FROM co_profiles p JOIN co_companies c ON c.id = p.company_id WHERE c.slug = 'yokohama-rubber'`).first()).data);
  assert.ok(yk.growth != null && yk.margin != null); // listed customers get public figures for the matrix
  for (const u of ['automotive', 'lifestyle', 'nonwovens']) assert.equal((await get(`/companies?bu=${u}`)).status, 200);
  if (co.companies.length) {
    r = await get(`/companies/${co.companies[0].slug}`);
    assert.equal(r.status, 200);
    assert.match(await r.text(), new RegExp(co.companies[0].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&/g, '&amp;')));
  }
  assert.equal((await get('/companies/no-such-company')).status, 404);
  // Admin: open, then add, add a report tied to a trend, hide, delete.
  assert.equal((await get('/admin/companies', { 'x-test-anon': '1' })).status, 401);
  assert.equal((await get('/admin/companies', auth)).status, 200);
  r = await post('/admin/companies/save', { name: 'Test Tyres & Co', role: 'customer', tier: 'direct', units: 'automotive', country: 'Nowhere', listed: '1' });
  assert.equal(r.status, 303);
  const c = await env.DB.prepare(`SELECT * FROM co_companies WHERE slug = 'test-tyres-and-co'`).first();
  assert.equal(c.units, '["automotive"]');
  assert.equal((await get(`/admin/companies/edit?id=${c.id}`, auth)).status, 200);
  r = await post('/admin/companies/report/save', { company: String(c.id), kind: 'annual', period: 'FY2025', figures: 'Revenue: EUR 1bn, +2% | reported\nVolume: 10m tyres', takeaways: 'Volumes flat.', supports: 'airbag-textiles-move-to-asia' });
  assert.equal(r.status, 303);
  html = await (await get('/companies/test-tyres-and-co')).text();
  assert.match(html, /EUR 1bn, \+2%/);
  assert.match(html, /Volumes flat\./);
  assert.match(await (await get('/radar/airbag-textiles-move-to-asia')).text(), /Test Tyres &amp; Co/);
  await post('/admin/companies/toggle', { id: String(c.id) });
  assert.equal((await get('/companies/test-tyres-and-co')).status, 404);
  await post('/admin/companies/delete', { id: String(c.id) });
  assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_reports WHERE company_id = ?`).bind(c.id).first()).c, 0);
  // A second start does not load the list again.
  forgetCompanies(); (await import('../worker/companies/strategy.js')).forgetStrategy(); (await import('../worker/companies/results.js')).forgetResults();
  await get('/companies');
  assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_companies`).first()).c, n);
});

test('seed: company reports become evidence on the trends, with no orphan link', async () => {
  forgetSeed(); (await import('../worker/companies/db.js')).forgetCompanies(); (await import('../worker/companies/strategy.js')).forgetStrategy(); (await import('../worker/companies/results.js')).forgetResults();
  const env = mkEnv();
  for (let i = 0; i < 60; i++) await applySeed(env.DB);
  const one = (sql) => env.DB.prepare(sql).first();
  assert.equal((await one(`SELECT value FROM radar_settings WHERE key = 'claude_seed_3'`)).value, 'done');
  assert.ok((await one(`SELECT COUNT(*) AS c FROM radar_items WHERE id >= 6001 AND status = 'kept' AND edition_id = 2`)).c >= 40);
  assert.equal((await one(`SELECT COUNT(*) AS c FROM radar_trend_items x LEFT JOIN radar_items i ON i.id = x.item_id WHERE i.id IS NULL`)).c, 0);
  assert.equal((await one(`SELECT COUNT(*) AS c FROM radar_trend_weeks WHERE week = '2026-W49'`)).c, 15);
  const r = await worker.fetch(new Request(B + '/radar/tyre-demand-moves-east'), env, ctx);
  assert.match(await r.text(), /What customers and competitors reported/);
});

test('companies dashboard: profiles, moves and insights are seeded once, drawn from embedded data, and editable', async () => {
  const { forgetCompanies } = await import('../worker/companies/db.js');
  const { forgetStrategy } = await import('../worker/companies/strategy.js');
  const st = (await import('../worker/companies/strategy.json', { with: { type: 'json' } })).default;
  forgetSeed(); forgetCompanies(); forgetStrategy();
  const env = mkEnv();
  const get = (p, h = {}) => worker.fetch(new Request(B + p, { headers: h }), env, ctx);
  const post = (p, body) => worker.fetch(new Request(B + p, { method: 'POST', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }), env, ctx);
  for (let i = 0; i < 40; i++) await applySeed(env.DB);
  const html = await (await get('/companies')).text();
  const m = /<script type="application\/json" id="co-dash-data">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, 'dashboard data embedded');
  assert.match(html, /\/companies-dash\.js/);
  const d = JSON.parse(m[1]);
  const cf = (await import('../worker/companies/customer-figures.json', { with: { type: 'json' } })).default;
  const ci = (await import('../worker/companies/competitor-intel.json', { with: { type: 'json' } })).default;
  const both = ci.profiles.filter((p) => cf.profiles.some((q) => q.slug === p.slug)).length; // customers that also compete keep one profile
  const rs = (await import('../worker/companies/results-1.json', { with: { type: 'json' } })).default;
  assert.equal(d.companies.filter((c) => c.p).length, st.profiles.length + cf.profiles.length + ci.profiles.length - both + Object.keys(rs.profiles).length);
  const nb = d.companies.find((c) => c.slug === 'nbond-nonwovens');
  assert.ok(nb.p.headline && nb.p.margin != null, 'a customer that competes gets the competitor reading over its figures');
  assert.ok(d.companies.find((c) => c.slug === 'kimberly-clark').p.margin != null, 'missing margins are filled');
  assert.ok(d.moves.length > st.moves.length && d.moves.length <= st.moves.length + ci.moves.length, 'review moves added once, no repeated source');
  assert.equal(new Set(d.moves.map((x) => x.url)).size, d.moves.length);
  assert.ok(d.moves.every((x) => /^https?:/.test(x.url)), 'every move has a source');
  assert.equal(d.own.margin, 4.7);
  assert.deepEqual(['automotive', 'lifestyle', 'nonwovens'].map((u) => d.own.bu[u].margin), [5.7, 4.6, 3.1], 'our figures per business unit');
  assert.equal(d.own.bu.nonwovens.growth, 26.2);
  const auto = JSON.parse(/id="co-dash-data">([\s\S]*?)<\/script>/.exec(await (await get('/companies?bu=automotive')).text())[1]);
  assert.ok(auto.moves.length && auto.moves.every((x) => x.unit === 'automotive'));
  // Admin: profile, move, insight, own profile.
  const c = await env.DB.prepare(`SELECT id FROM co_companies WHERE slug = 'michelin'`).first();
  assert.equal((await get(`/admin/companies/edit?id=${c.id}`, auth)).status, 200);
  assert.equal((await get('/admin/companies/strategy', auth)).status, 200);
  await post('/admin/companies/profile', { company: String(c.id), usd: '30', growth: '-2', margin: '11', posture: 'retrench', signal: 'threat', relevance: '5', strengths: 'One\nTwo' });
  await post('/admin/companies/move/save', { company: String(c.id), title: 'Test move closes a plant', kind: 'closure', impact: 'threat', severity: '3', unit: 'automotive', date: '2026-11-20' });
  await post('/admin/companies/insight/save', { title: 'Test insight', text: 'Words.', unit: '', companies: 'michelin', sort: '0' });
  await post('/admin/companies/own', { name: 'IVL Fibers (us)', usd: '2.9', growth: '-11.7', margin: '5.1' });
  const d2 = JSON.parse(/id="co-dash-data">([\s\S]*?)<\/script>/.exec(await (await get('/companies')).text())[1]);
  assert.equal(d2.companies.find((x) => x.slug === 'michelin').p.usd, 30);
  assert.deepEqual(d2.companies.find((x) => x.slug === 'michelin').p.strengths, ['One', 'Two']);
  assert.ok(d2.moves.some((x) => x.title === 'Test move closes a plant'));
  assert.ok(d2.insights.some((x) => x.title === 'Test insight'));
  assert.equal(d2.own.margin, 5.1);
  // A second start does not load the seed again.
  forgetStrategy();
  await get('/companies');
  assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_moves`).first()).c, d.moves.length + 1);
  forgetCompanies(); forgetStrategy();
});

test('companies refresh: names match as whole words, plain rules word a move, and the calendar gates the run', async () => {
  const { matcher, matchCompany, ruleMove, refreshDue } = await import('../worker/companies/refresh.js');
  const cos = [{ name: 'Goodyear' }, { name: 'SRF' }, { name: 'Shenzhou International' }, { name: 'Hankook Tire and Technology' }, { name: 'Lear' }];
  assert.equal(matchCompany('Goodyear to close Danville plant', cos)?.name, 'Goodyear');
  assert.equal(matchCompany('shenzhou builds in Vietnam', cos)?.name, 'Shenzhou International');
  assert.equal(matchCompany('Hankook posts record sales', cos)?.name, 'Hankook Tire and Technology');
  assert.equal(matchCompany('Tyre makers learn from surfboards', cos), null, 'no match inside another word, short names keep their case');
  assert.equal(matchCompany('SRF expands belting fabric', cos)?.name, 'SRF');
  assert.equal(matcher('AB'), null);
  assert.equal(ruleMove({ title: 'Goodyear to close its plant', signal: null }).kind, 'closure');
  assert.equal(ruleMove({ title: 'X', signal: 'Kolon builds a new plant in Vietnam' }).kind, 'capacity');
  assert.equal(ruleMove({ title: 'Brand reports sales', analysis_json: '{"board_implication":"Less yarn."}' }).means, 'Less yarn.');
  const s = { co_refresh: 'on', day: 3, co_refresh_month: '2026-11' };
  assert.equal(refreshDue(s, new Date('2026-11-20T00:00:00Z')), false, 'done this month');
  assert.equal(refreshDue(s, new Date('2026-12-02T00:00:00Z')), false, 'before the day');
  assert.equal(refreshDue(s, new Date('2026-12-03T00:00:00Z')), true);
  assert.equal(refreshDue({ ...s, co_refresh: 'off' }, new Date('2026-12-03T00:00:00Z')), false);
});

test('companies refresh: radar signals become moves once, by the model or by rules, and moves can feed the radar', async () => {
  const { forgetCompanies } = await import('../worker/companies/db.js');
  const { forgetStrategy } = await import('../worker/companies/strategy.js');
  const { refreshCompanies } = await import('../worker/companies/refresh.js');
  forgetSeed(); forgetCompanies(); forgetStrategy();
  const env = mkEnv();
  const get = (p, h = {}) => worker.fetch(new Request(B + p, { headers: h }), env, ctx);
  const post = (p, body) => worker.fetch(new Request(B + p, { method: 'POST', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }), env, ctx);
  const data = async (p = '/companies') => JSON.parse(/id="co-dash-data">([\s\S]*?)<\/script>/.exec(await (await get(p)).text())[1]);
  for (let i = 0; i < 40; i++) await applySeed(env.DB);
  const before = (await data()).moves.length;
  const item = (id, url, title, signal) => env.DB.prepare(`INSERT INTO radar_items (id, url, url_key, title, title_key, status, signal, analysis_json, published_at, collected_at) VALUES (?, ?, ?, ?, ?, 'kept', ?, ?, '2026-11-22', datetime('now'))`).bind(id, url, url, title, title.toLowerCase(), signal, JSON.stringify({ what_changed: signal, board_implication: 'Cord volume moves.' })).run();
  await item(90001, 'https://news.example/goodyear-danville', 'Goodyear to close Danville tyre plant', 'Goodyear closes its Danville plant in 2027');
  await item(90002, 'https://news.example/nothing', 'Oil prices rise again', 'Brent up 4%');
  const trend = await env.DB.prepare(`SELECT id, slug FROM radar_trends WHERE status = 'live' LIMIT 1`).first();
  await env.DB.prepare(`INSERT INTO radar_trend_items (trend_id, item_id, stance) VALUES (?, 90001, 'supports')`).bind(trend.id).run();
  // Not due: the month is marked as done.
  await env.DB.prepare(`INSERT INTO radar_settings (key, value) VALUES ('co_refresh_month', ?)`).bind(new Date().toISOString().slice(0, 7)).run();
  assert.equal((await refreshCompanies(env)).ran, false);
  // Forced, with a model that words the move.
  let asked = '';
  env.AI = { run: async (_m, o) => { asked = o.messages[1].content; return { response: JSON.stringify({ moves: [{ id: 90001, kind: 'closure', impact: 'threat', severity: 3, unit: 'automotive', title: 'Goodyear closes its Danville tyre plant in 2027', means: 'One fewer US cord customer site.' }, { id: 5, kind: 'deal', impact: 'watch', severity: 1, unit: '', title: 'Invented', means: 'x' }] }), usage: { prompt_tokens: 100, completion_tokens: 50 } }; } };
  let r = await refreshCompanies(env, { force: true });
  assert.deepEqual([r.ran, r.found, r.added, r.ai], [true, 1, 1, true], r.note);
  assert.match(asked, /id 90001 \| Goodyear \(customer/);
  let d = await data();
  assert.equal(d.moves.length, before + 1);
  const mv = d.moves.find((m) => m.title === 'Goodyear closes its Danville tyre plant in 2027');
  assert.deepEqual([mv.impact, mv.severity, mv.unit, mv.auto, mv.date], ['threat', 3, 'automotive', true, '2026-11-22']);
  assert.ok(mv.trends.includes(trend.slug), 'the move carries the trend the radar tied to the same signal');
  assert.ok(d.trends[trend.slug].name);
  assert.match(await (await get(`/radar/${trend.slug}`)).text(), /Goodyear closes its Danville tyre plant in 2027/);
  // Again: nothing new, no duplicate.
  r = await refreshCompanies(env, { force: true });
  assert.equal(r.added, 0);
  // Dismissed in the admin: gone from the dashboard, and the next refresh does not bring it back.
  const row = await env.DB.prepare(`SELECT id, company_id FROM co_moves WHERE item_id = 90001`).first();
  await post('/admin/companies/move/delete', { id: String(row.id), company: String(row.company_id) });
  assert.equal((await data()).moves.length, before);
  assert.equal((await refreshCompanies(env, { force: true })).added, 0);
  // No model, and new moves wait for approval.
  delete env.AI;
  await post('/admin/companies/refresh/settings', { co_refresh: 'on', co_refresh_auto: 'off', co_refresh_feed: 'off', co_refresh_day: '31' });
  assert.equal((await env.DB.prepare(`SELECT value FROM radar_settings WHERE key = 'co_refresh_day'`).first()).value, '28');
  await item(90003, 'https://news.example/kordsa', 'Kordsa to build a new plant in Indonesia', null);
  r = await post('/admin/companies/refresh', {});
  assert.equal(r.status, 303);
  const p = await env.DB.prepare(`SELECT id, status, kind, impact, added_by FROM co_moves WHERE item_id = 90003`).first();
  assert.deepEqual([p.status, p.kind, p.impact, p.added_by], ['proposed', 'capacity', 'watch', 'refresh']);
  assert.equal((await data()).moves.length, before, 'a proposed move is not shown');
  assert.match(await (await get('/admin/companies/strategy', auth)).text(), /Waiting for approval \(1\)/);
  await post('/admin/companies/move/approve', { id: String(p.id) });
  assert.equal((await data()).moves.length, before + 1);
  // Dashboard to radar: a move's source joins the radar's reading queue once.
  const src = await env.DB.prepare(`SELECT m.id, m.url FROM co_moves m WHERE m.url IS NOT NULL AND m.item_id IS NULL AND NOT EXISTS (SELECT 1 FROM radar_items i WHERE i.url = m.url) LIMIT 1`).first();
  await post('/admin/companies/move/radar', { id: String(src.id) });
  const q = await env.DB.prepare(`SELECT status, manual, reason FROM radar_items WHERE url = ?`).bind(src.url).first();
  assert.deepEqual([q.status, q.manual], ['shortlisted', 1]);
  const n = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM radar_items`).first()).c;
  await post('/admin/companies/move/radar', { id: String(src.id) });
  assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM radar_items`).first()).c, n);
  forgetCompanies(); forgetStrategy();
});

test('companies dashboard script: draws every section from the embedded data without a browser', async () => {
  const { forgetCompanies } = await import('../worker/companies/db.js');
  const { forgetStrategy } = await import('../worker/companies/strategy.js');
  const { readFileSync } = await import('node:fs');
  const vm = await import('node:vm');
  forgetSeed(); forgetCompanies(); forgetStrategy();
  const env = mkEnv();
  for (let i = 0; i < 40; i++) await applySeed(env.DB);
  const src = readFileSync(new URL('../public/companies-dash.js', import.meta.url), 'utf8');
  // A DOM just large enough for the script: elements keep children, attributes, text and listeners.
  const mk = (tag) => {
    const e = { tag, children: [], attrs: {}, listeners: {}, style: {}, className: '', hidden: false, open: false, clientWidth: 900, offsetWidth: 100, offsetHeight: 40, _t: '', classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { if (on ?? !this._s.has(c)) this._s.add(c); else this._s.delete(c); }, contains(c) { return this._s.has(c); } }, focus() {}, querySelector() { return { focus() {} }; },
      appendChild(c) { this.children.push(c); return c; }, setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; },
      addEventListener(k, f) { (this.listeners[k] ??= []).push(f); }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }), scrollIntoView() {},
      querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children ?? []) { if (c.tag === sel) out.push(c); walk(c); } }; walk(this); return out; },
      get childNodes() { return this.children; }, get textContent() { return this._t + this.children.map((c) => c.textContent ?? '').join(''); }, set textContent(v) { this._t = String(v); this.children = []; } };
    return e;
  };
  for (const path of ['/companies', '/companies?bu=automotive', '/companies?bu=lifestyle', '/companies?bu=nonwovens']) {
    const html = await (await worker.fetch(new Request(B + path), env, ctx)).text();
    const json = /id="co-dash-data">([\s\S]*?)<\/script>/.exec(html)[1];
    const root = mk('section'), dataEl = mk('script'); dataEl._t = json;
    const document = { getElementById: (id) => (id === 'co-dash' ? root : id === 'co-dash-data' ? dataEl : null), createElement: mk, createElementNS: (_n, t) => mk(t), createTextNode: (t) => ({ textContent: String(t) }), body: mk('body'), documentElement: Object.assign(mk('html'), { clientWidth: 1200 }), querySelectorAll: () => [], addEventListener() {} };
    vm.runInNewContext(src, { document, window: { addEventListener() {}, scrollX: 0, scrollY: 0 }, location: { search: '', pathname: '/companies', href: 'https://x.example/companies' }, URLSearchParams, URL, setTimeout, clearTimeout, console });
    const text = root.textContent;
    for (const h of ['Where we stand', 'Our position at a glance', 'Strengths', 'Weaknesses', 'Opportunities', 'Threats', 'What it adds up to', 'Radar trends these moves bear on', 'When it happened', 'Positioning: growth against margin', 'Competitive position', 'Profiled companies']) assert.ok(text.includes(h), `${path}: ${h}`);
    assert.ok(!/undefined|NaN|\[object/.test(text), `${path}: no stray value`);
    if (path.includes('automotive')) assert.ok(text.includes('Our Mobility unit rank'), 'us placed with the unit figures');
    if (path === '/companies') assert.ok(text.includes('Our three units') && text.includes('Fibers, all units'));
    // Every control answers a click without throwing.
    const walk = (n, f) => { for (const c of n.children ?? []) { f(c); walk(c, f); } };
    const clicks = []; walk(root, (c) => { if (c.listeners?.click) clicks.push(c); });
    assert.ok(clicks.length > 30);
    for (const c of clicks.slice(0, 60)) for (const f of c.listeners.click) f({ preventDefault() {} });
    assert.ok(!/undefined|NaN/.test(root.textContent), `${path}: still clean after clicks`);
  }
  forgetCompanies(); forgetStrategy();
});

test('companies analysis: prompts are versioned, the Claude task writes proposals the site applies and can undo, and the site model is the fallback', async () => {
  const { forgetCompanies } = await import('../worker/companies/db.js');
  const { forgetStrategy } = await import('../worker/companies/strategy.js');
  const A = await import('../worker/companies/analysis.js');
  forgetSeed(); forgetCompanies(); forgetStrategy(); A.forgetAnalysis();
  const env = mkEnv();
  const get = (p, h = {}) => worker.fetch(new Request(B + p, { headers: h }), env, ctx);
  const post = (p, body) => worker.fetch(new Request(B + p, { method: 'POST', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }), env, ctx);
  for (let i = 0; i < 40; i++) await applySeed(env.DB);
  const set = async (k) => (await env.DB.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(k).first())?.value;
  // The W50 cycle's company proposals (seed/edition-3.json) all pass the site's checks and are applied by the tick.
  const cycle = async (st) => (await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_proposals WHERE added_by = 'claude-cycle' AND status = ?`).bind(st).first()).c;
  await A.ensureAnalysis(env.DB);
  const mine = await env.DB.prepare(`SELECT status, before FROM co_proposals WHERE kind = 'insights' AND added_by = 'claude'`).all();
  assert.equal(mine.results.length, 1, 'the review insights are proposed once');
  assert.equal(mine.results[0].status, 'applied');
  assert.ok(JSON.parse(mine.results[0].before).insights.length, 'the earlier insights are kept for undo');
  const waiting = await cycle('proposed');
  if (waiting) {
    for (let i = 0; i < 3; i++) await A.analysisTick(env);
    assert.equal(await cycle('proposed'), 0, 'every cycle proposal applied');
    assert.equal(await cycle('applied'), waiting);
  }

  // The page, the brief the Claude task reads, and a prompt edit that reaches the brief.
  let html = await (await get('/admin/companies/analysis', auth)).text();
  for (const h of ['How it runs', 'Key moves', 'Company profile and SWOT', 'What it adds up to', 'New reports']) assert.ok(html.includes(h), h);
  assert.match(await set('co_brief'), /added_by 'claude'[\s\S]*kind profile/);
  // A prompt edit is a draft (nothing changes yet); put in use with a reason, it reaches the brief and the model call.
  await post('/admin/companies/analysis/prompt', { role: 'profile', text: 'Write the profile in plain words, one sentence a point. MARK-7', note: 'shorter' });
  assert.equal(await set('co_prompt_v:profile'), undefined);
  assert.equal((await env.DB.prepare(`SELECT note, status FROM radar_prompt_history WHERE role = 'co:profile'`).first()).status, 'draft');
  await post('/admin/radar/prompts/save', { role: 'co:profile', do: 'use', v: '1', reason: 'Profiles read too long', back: '/admin/radar/agents?agent=co-profile' });
  assert.equal(await set('co_prompt_v:profile'), '1');
  assert.match(await set('co_brief'), /MARK-7/);
  assert.equal((await A.modelSetup(env.DB, 'profile')).system.includes('MARK-7'), true);
  assert.match(await (await get('/admin/radar/agents?agent=co-profile', auth)).text(), /Company profile and SWOT[\s\S]*MARK-7/);
  await post('/admin/radar/prompts/save', { role: 'co:profile', do: 'use', v: '0', back: '/admin/radar/agents?agent=co-profile' });
  assert.equal(await set('co_prompt:profile'), undefined);

  // The site's own model writes by default (every agent on Workers AI since 10 Dec 2026); the Claude task can still be chosen.
  assert.equal((await A.analysisSettings(env.DB)).co_engine, 'site');
  await post('/admin/companies/analysis/settings', { co_engine: 'claude', co_ai_task: 'on', co_ai_reports: 'on', co_ai_profiles: 'on', co_ai_insights: 'on', co_ai_auto: 'on' });
  // The Claude task is due on the day, once a month, or when asked for.
  const s0 = { co_engine: 'claude', co_ai_task: 'on', co_ai_month: '2026-11' };
  assert.equal(A.taskDue(s0, 3, new Date('2026-11-20T00:00:00Z')), false);
  assert.equal(A.taskDue(s0, 3, new Date('2026-12-04T00:00:00Z')), true);
  assert.equal(A.taskDue({ ...s0, co_ai_request: 'on' }, 3, new Date('2026-11-20T00:00:00Z')), true);
  assert.equal(A.taskDue({ ...s0, co_ai_task: 'off', co_ai_request: 'on' }, 3, new Date('2026-12-04T00:00:00Z')), false);
  await post('/admin/companies/analysis/run', {});
  assert.equal(await set('co_ai_request'), 'on');
  // The progress bar: waiting for the task, then following the stage the task reports, then gone once published.
  const prog = async () => (await get('/admin/companies/analysis/progress', auth)).json();
  let pg = await prog();
  assert.equal(pg.active, true);
  assert.match(pg.html, /Run in progress[\s\S]*<strong>Claude task starts<\/strong>/);
  assert.match(await (await get('/admin/companies/analysis', auth)).text(), /href="\/admin\/companies\/analysis"[\s\S]*id="co-progress"/);
  await env.DB.prepare(`INSERT INTO radar_settings (key, value) VALUES ('co_ai_progress', ?)`).bind(JSON.stringify({ at: new Date().toISOString(), stage: 'profiles', note: '3 of 7' })).run();
  pg = await prog();
  assert.match(pg.html, /<strong>Company profiles and SWOT updated<\/strong> <span class="muted">3 of 7/);
  await env.DB.prepare(`UPDATE radar_settings SET value = ? WHERE key = 'co_ai_progress'`).bind(JSON.stringify({ at: new Date().toISOString(), stage: 'done' })).run();
  await env.DB.prepare(`UPDATE radar_settings SET value = 'off' WHERE key = 'co_ai_request'`).run();
  assert.equal((await prog()).active, false, 'nothing left to publish');
  assert.equal((await get('/admin/companies/analysis', auth)).headers.get('referrer-policy'), 'same-origin', 'no-referrer would make the browser send Origin: null with the forms');

  // What the task writes: rows in co_proposals. The next tick applies them (publish at once is the default).
  const ins = (kind, company, data) => env.DB.prepare(`INSERT INTO co_proposals (kind, company, data, why, added_by) VALUES (?, ?, ?, 'Q3 report', 'claude')`).bind(kind, company, JSON.stringify(data)).run();
  const co = await env.DB.prepare(`SELECT c.id, c.slug, p.data FROM co_companies c JOIN co_profiles p ON p.company_id = c.id WHERE c.slug = 'michelin'`).first();
  const was = JSON.parse(co.data);
  await ins('report', 'michelin', { kind: 'quarterly', period: 'Q4 2031', published: '2032-02-10', url: 'https://example.com/q4', title: 'Q4', figures: [{ what: 'Revenue', value: 'EUR 6.5bn' }], takeaways: ['Volumes fall in Europe.'], confidence: 'high' });
  await ins('profile', 'michelin', { headline: 'Michelin keeps closing Western plants and buys more cord in Asia.', posture: 'retrench', signal: 'threat', strengths: ['Premium mix'], weaknesses: [], opportunities: ['Asian sourcing'], threats: ['Fewer Western sites'], usd: 999, scores: { scale: 1 } });
  await ins('profile', 'no-such-company', { headline: 'Nobody home, nothing to write about here.' });
  await ins('insights', null, { insights: [1, 2, 3, 4].map((n) => ({ title: `Pattern ${n}`, text: `Text of pattern ${n}.`, unit: '', companies: ['michelin', 'goodyear'] })) });
  await ins('move', 'michelin', { kind: 'closure', impact: 'threat', severity: 3, title: 'Michelin closes one more plant', means: 'Less cord.', url: 'https://example.com/q4', date: '2032-02-10' });
  const t = await A.analysisTick(env);
  assert.equal(t.applied, 4, t.note);
  const now = JSON.parse((await env.DB.prepare(`SELECT data FROM co_profiles WHERE company_id = ?`).bind(co.id).first()).data);
  assert.equal(now.posture, 'retrench');
  assert.deepEqual([now.usd, now.scores], [was.usd, was.scores], 'figures and scores are not the writer\'s to change');
  assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_reports WHERE period = 'Q4 2031'`).first()).c, 1);
  assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_insights`).first()).c, 4);
  assert.equal((await env.DB.prepare(`SELECT added_by FROM co_moves WHERE title = 'Michelin closes one more plant'`).first()).added_by, 'claude');
  assert.equal((await env.DB.prepare(`SELECT status FROM co_proposals WHERE company = 'no-such-company'`).first()).status, 'dismissed');
  html = await (await get('/admin/companies/analysis', auth)).text();
  assert.match(html, /Michelin keeps closing Western plants/);
  // Undo puts the old profile and the old insights back.
  for (const r of (await env.DB.prepare(`SELECT id FROM co_proposals WHERE status = 'applied' AND kind IN ('profile', 'insights')`).all()).results) await post('/admin/companies/analysis/proposal', { id: String(r.id), do: 'undo' });
  assert.equal(JSON.parse((await env.DB.prepare(`SELECT data FROM co_profiles WHERE company_id = ?`).bind(co.id).first()).data).headline, was.headline);
  assert.ok((await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_insights`).first()).c > 4);

  // The site's own model as the writer, with approval: the stale profile is read once and waits.
  await post('/admin/companies/analysis/settings', { co_engine: 'site', co_ai_task: 'on', co_ai_reports: 'on', co_ai_profiles: 'on', co_ai_insights: 'off', co_ai_auto: 'off' });
  await env.DB.prepare(`UPDATE co_profiles SET updated_at = '2020-01-01 00:00:00'`).run();
  assert.ok((await A.staleProfiles(env.DB)).some((c) => c.slug === 'michelin'));
  let asked = '';
  env.AI = { run: async (_m, o) => { asked = o.messages[1].content; return { response: JSON.stringify({ headline: 'A new headline written by the site model for this company.', posture: 'grow', signal: 'watch', strengths: ['a'], weaknesses: ['b'], opportunities: ['c'], threats: ['d'], why: 'New report.' }), usage: { prompt_tokens: 100, completion_tokens: 50 } }; } };
  const run = await A.openRun(env.DB, {});
  assert.ok(run.total >= 1);
  const t2 = await A.analysisTick(env, { batch: 1 });
  assert.deepEqual([t2.calls, t2.proposed, t2.applied], [1, 1, 0], t2.note);
  assert.match(asked, /Profile as it stands/);
  const wait = await env.DB.prepare(`SELECT id, company FROM co_proposals WHERE status = 'proposed'`).first();
  await post('/admin/companies/analysis/proposal', { id: String(wait.id), do: 'apply' });
  assert.equal(JSON.parse((await env.DB.prepare(`SELECT p.data FROM co_profiles p JOIN co_companies c ON c.id = p.company_id WHERE c.slug = ?`).bind(wait.company).first()).data).posture, 'grow');

  // The writers have their own models (the test's pick by default, a pick on their agent page wins); the key moves and the
  // results agent keep the shared list.
  let used = '';
  env.AI.run = async (m, o) => { used = m; asked = o.messages[1].content; return { response: JSON.stringify({ headline: 'Another headline written by the site model for this company.', posture: 'defend', signal: 'watch', strengths: ['a'], weaknesses: ['b'], opportunities: ['c'], threats: ['d'], why: 'New move.' }), usage: { prompt_tokens: 100, completion_tokens: 50 } }; };
  assert.deepEqual((await A.modelSetup(env.DB, 'profile')).models, A.WRITER_MODELS.profile);
  assert.deepEqual((await A.modelSetup(env.DB, 'insights')).models, A.WRITER_MODELS.insights);
  await post('/admin/radar/agents/models', { role: 'co-profile', m1: '@cf/google/gemma-4-26b-a4b-it' });
  assert.equal(await set('co_models:profile'), '@cf/google/gemma-4-26b-a4b-it');
  assert.equal((await A.modelSetup(env.DB, 'profile')).models[0], '@cf/google/gemma-4-26b-a4b-it');
  assert.deepEqual((await A.modelSetup(env.DB, 'moves')).models, (await A.modelSetup(env.DB, 'moves')).models.filter((x) => !x.includes('gemma')), 'the key moves keep the shared list');
  // The writers leave room for the radar: with today's budget nearly spent, the run waits and nothing is called.
  await env.DB.prepare(`UPDATE co_profiles SET updated_at = '2020-01-01 00:00:00'`).run();
  await env.DB.prepare(`UPDATE co_proposals SET status = 'dismissed' WHERE status = 'proposed'`).run();
  await env.DB.prepare(`INSERT INTO radar_settings (key, value) VALUES ('daily_neurons', '2000') ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run();
  await env.DB.prepare(`INSERT INTO radar_calls (role, model, neurons) VALUES ('scout', 'x', 1150)`).run();
  await A.openRun(env.DB, {});
  used = '';
  const t3 = await A.analysisTick(env, { batch: 1 });
  assert.equal(t3.calls, 0);
  assert.match(t3.note, /kept for the radar today/);
  assert.equal(used, '', 'no call made');
  assert.ok((await A.analysisSettings(env.DB)).run.queue.length, 'the run stays open');
  await env.DB.prepare(`DELETE FROM radar_calls`).run();
  const t4 = await A.analysisTick(env, { batch: 1 });
  assert.deepEqual([t4.calls, used], [1, '@cf/google/gemma-4-26b-a4b-it'], t4.note);
});

test('open while ADMIN_PASSWORD is not set: no page asks for a password, not even the admin; admin forms must still come from the site', async () => {
  forgetSeed(); (await import('../worker/companies/db.js')).forgetCompanies(); (await import('../worker/companies/strategy.js')).forgetStrategy(); (await import('../worker/companies/results.js')).forgetResults(); (await import('../worker/companies/analysis.js')).forgetAnalysis();
  const env = mkEnv({ ADMIN_PASSWORD: '' });
  const anon = (p, h = {}) => worker.fetch(new Request(B + p, { headers: { 'x-test-anon': '1', ...h } }), env, ctx);
  for (const p of ['/radar', '/companies', '/companies?bu=automotive', '/robots.txt', '/admin/radar', '/admin/companies', '/admin/status.json']) {
    const r = await anon(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers.get('www-authenticate'), null, `${p}: no sign-in box`);
    assert.match(r.headers.get('x-robots-tag') ?? '', /noindex/, `${p}: still kept out of search engines`);
  }
  assert.equal((await anon('/')).status, 302);
  const post = await worker.fetch(new Request(B + '/admin/companies/toggle', { method: 'POST', headers: { 'x-test-anon': '1', origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' }, body: 'id=1' }), env, ctx);
  assert.equal(post.status, 403, 'a form from another site is refused');
});

test('compare: Indorama Ventures beside chosen competitors, a column each, with scores, SWOT and latest signals', async () => {
  const { forgetCompanies } = await import('../worker/companies/db.js');
  const { forgetStrategy } = await import('../worker/companies/strategy.js');
  forgetSeed(); forgetCompanies(); forgetStrategy();
  const env = mkEnv();
  for (let i = 0; i < 40; i++) await applySeed(env.DB);
  const get = async (p) => (await worker.fetch(new Request(B + p, { headers: auth }), env, ctx));
  const r = await get('/companies/compare?c=hyosung-advanced-materials,kordsa&c=toray&c=nope,kordsa');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.equal((html.match(/class="cmp-col/g) ?? []).length, 4, 'us and three companies');
  for (const s of ['Indorama Ventures Fibers', 'HS Hyosung Advanced Materials', 'Kordsa', 'Competitive position', 'Strengths', 'Threats to us', 'Latest moves', 'Latest reports read', 'Plants and capacity', 'Stronger than us']) assert.ok(html.includes(s), s);
  assert.ok(!/undefined|NaN|\[object/.test(html.replace(/<script[\s\S]*?<\/script>/g, '')));
  assert.ok(!/\bIVL\b/.test(html.replace(/<script[\s\S]*?<\/script>/g, '')), 'says Indorama Ventures, not IVL');
  assert.ok(html.includes('class="cmp-why"') && html.includes('Nylon-aramid hybrid cord sold at a premium'), 'each score has its reason');
  assert.ok(html.includes('Fibers revenue fell 11.7% in 2025'), 'our own scores have reasons too');
  const empty = await (await get('/companies/compare')).text();
  assert.ok(empty.includes('Choose up to four competitors'));
  const five = await (await get('/companies/compare?c=kordsa,toray,alpek,hyosung-tnc,hyosung-advanced-materials')).text();
  assert.equal((five.match(/class="cmp-col/g) ?? []).length, 5, 'at most four beside us');
  forgetCompanies(); forgetStrategy();
});

test('results: the analyst-style quarterly block on a company page, its trends on the radar, and its editor', async () => {
  forgetSeed(); (await import('../worker/companies/db.js')).forgetCompanies(); (await import('../worker/companies/strategy.js')).forgetStrategy(); (await import('../worker/companies/results.js')).forgetResults();
  const env = mkEnv();
  for (let i = 0; i < 60; i++) await applySeed(env.DB);
  const get = (p) => worker.fetch(new Request(B + p), env, ctx);
  const rs = (await import('../worker/companies/results-1.json', { with: { type: 'json' } })).default;
  const html = await (await get('/companies/toray')).text();
  assert.match(html, /class="rs" aria-labelledby="rs-h"/);
  assert.match(html, /Q3 revenue up 12\.9% year on year in yen/);
  assert.match(html, /<svg viewBox="0 0 360 200" class="rs-svg" role="img" aria-label="Revenue by segment">/);
  assert.match(html, />\+6\.4%<\/text>/, 'the year-on-year bracket');
  assert.match(html, /\(\+12\.9% in JPY\)/);
  assert.match(html, /<h3 class="rs-tab">On the radar<\/h3>/);
  assert.match(html, /href="\/radar\/feedstock-cost-swings"/);
  assert.match(html, /<h3 class="rs-tab">Evidence<\/h3>/);
  const rs2 = (await import('../worker/companies/results-2.json', { with: { type: 'json' } })).default;
  const rs3 = (await import('../worker/companies/results-3.json', { with: { type: 'json' } })).default;
  const rs4 = (await import('../worker/companies/results-4.json', { with: { type: 'json' } })).default;
  const rs5 = (await import('../worker/companies/results-5.json', { with: { type: 'json' } })).default;
  const rs6 = (await import('../worker/companies/results-6.json', { with: { type: 'json' } })).default;
  // results-7 upgrades earlier entries: same company and period is replaced, a newer period adds a row.
  const rs7 = (await import('../worker/companies/results-7.json', { with: { type: 'json' } })).default;
  const keys = new Set([rs, rs2, rs3, rs4, rs5, rs6].flatMap((f) => f.results.map((r) => `${r.slug}|${r.period}`)));
  const added = rs7.results.filter((r) => !keys.has(`${r.slug}|${r.period}`)).length;
  // The strategy team's Q3 2026 review (review-q3-2026.json) adds blocks of its own.
  const review = (await import('../worker/companies/review-q3-2026.json', { with: { type: 'json' } })).default;
  const fromReview = review.results.filter((r) => !keys.has(`${r.slug}|${r.period}`)).length;
  assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_results`).first()).c, keys.size + added + fromReview);
  const up = rs7.results.find((r) => keys.has(`${r.slug}|${r.period}`));
  const row = await env.DB.prepare(`SELECT r.published FROM co_results r JOIN co_companies c ON c.id = r.company_id WHERE c.slug = ? AND r.period = ?`).bind(up.slug, up.period).first();
  assert.equal(row.published, up.published, 'the upgrade replaced the figures-only entry');
  for (const r of [...rs2.results, ...rs3.results, ...rs4.results, ...rs5.results, ...rs6.results]) {
    const res = await get(`/companies/${r.slug}`);
    assert.equal(res.status, 200, r.slug);
    assert.match(await res.text(), /class="rs" aria-labelledby="rs-h"/, `${r.slug} shows its results`);
  }
  // The all-companies table labels each company's results as complete or figures only.
  const home = await (await get('/companies')).text();
  assert.match(home, /<span class="co-res co-res--full"[^>]*>Complete<\/span> <span class="rd-faint">Q3 2026<\/span>/);
  assert.match(home, /co-res--part[^>]*>Figures only<\/span>/);
  assert.match(home, /With a report or results/);
  const nl = await env.DB.prepare(`SELECT listed, ticker FROM co_companies WHERE slug = 'nan-liu-enterprises'`).first();
  assert.deepEqual([nl.listed, nl.ticker], [1, 'TWSE:6504']);
  // A missing plant split stays empty: the bar is drawn from its total, never guessed.
  assert.match(await (await get('/companies/nan-liu-enterprises')).text(), /The Q3 2026 split by plant is not published yet/);
  // The trend page shows the quarter as evidence.
  const tr = await (await get('/radar/hygiene-brands-squeeze-suppliers')).text();
  assert.match(tr, /Quarterly results Q3 2026/);
  // The editor: save a new period as JSON, then delete it.
  const id = (await env.DB.prepare(`SELECT id FROM co_companies WHERE slug = 'huvis'`).first()).id;
  const post = (p, body) => worker.fetch(new Request(B + p, { method: 'POST', headers: { origin: B, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }), env, ctx);
  assert.equal((await post('/admin/companies/results/save', { company: id, json: '{not json' })).status, 303);
  await post('/admin/companies/results/save', { company: id, json: JSON.stringify({ period: 'Q4 2026', headline: 'Test quarter.', charts: [{ type: 'bars', title: 'Revenue', unit: 'USD m', periods: ['Q4 2025', 'Q4 2026'], series: [{ name: 'Revenue', values: [1, 2] }] }] }) });
  assert.match(await (await get('/companies/huvis')).text(), /Test quarter\.[\s\S]*<details class="rs rs--past">/, 'the newest period opens, older ones fold');
  await post('/admin/companies/results/delete', { company: id, period: 'Q4 2026' });
  assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_results WHERE company_id = ?`).bind(id).first()).c, 1);
});

test('results agent: reads the figures page and a release, writes one block with grounded text, and can be undone', async () => {
  forgetSeed(); (await import('../worker/companies/db.js')).forgetCompanies(); (await import('../worker/companies/strategy.js')).forgetStrategy(); (await import('../worker/companies/results.js')).forgetResults(); (await import('../worker/companies/analysis.js')).forgetAnalysis();
  const A = await import('../worker/companies/results-agent.js');
  A.forgetAgent();
  // The table as stockanalysis.com serves it: newest first, a TTM column, the period end row.
  const qs = [['Q4 2026', 'Dec 31, 2026'], ['Q3 2026', 'Sep 30, 2026'], ['Q2 2026', 'Jun 30, 2026'], ['Q1 2026', 'Mar 31, 2026'], ['Q4 2025', 'Dec 31, 2025'], ['Q3 2025', 'Sep 30, 2025']];
  const rev = [520000, 500000, 480000, 470000, 460000, 450000], op = [26000, 20000, 19000, 15000, 13800, 12000];
  const row = (name, vals) => `<tr><td>${name}</td><td>9,999</td>${vals.map((x) => `<td>${typeof x === 'number' ? x.toLocaleString('en-US') : x}</td>`).join('')}</tr>`;
  const page = `<html><body><p>Financials in millions KRW. Fiscal year is January - December.</p><table id="main-table"><thead><tr><th>Fiscal Quarter</th><th>TTM</th>${qs.map((q) => `<th>${q[0]}</th>`).join('')}</tr></thead><tbody>
<tr><td>Period Ending</td><td>Dec 31, 2026</td>${qs.map((q) => `<td>${q[1]}</td>`).join('')}</tr>${row('Revenue', rev)}${row('Gross Profit', rev.map((v) => v * 0.1))}${row('Operating Income', op)}${row('Net Income', ['-', 9000, 8000, 7000, 6000, 5000])}</tbody></table></body></html>`;
  const f = A.parseStatement(page);
  assert.deepEqual(f.quarters, ['Q3 2025', 'Q4 2025', 'Q1 2026', 'Q2 2026', 'Q3 2026', 'Q4 2026'], 'calendar quarters, oldest first, TTM left out');
  assert.equal(f.currency, 'KRW');
  assert.equal(f.net.at(-1), null, 'a dash stays empty');
  // The live page puts two date forms in one cell; read the long one, never a wrong year.
  assert.equal(A.endDate("Jun '26 Jun 30, 2026"), '2026-06-30');
  assert.equal(A.endDate("Dec '25"), '2025-12-31');
  assert.equal(A.calQuarter("Dec '25 Dec 31, 2025"), 'Q4 2025');
  const halves = `<p>Financials in millions CHF.</p><table><tr><th>Fiscal Quarter</th><th>H1 2026</th><th>H2 2025</th><th>H1 2025</th><th>H2 2024</th></tr>
<tr><td>Period Ending</td><td>Jun '26 Jun 30, 2026</td><td>Dec '25 Dec 31, 2025</td><td>Jun '25 Jun 30, 2025</td><td>Dec '24 Dec 31, 2024</td></tr>
<tr><td>Revenue</td><td>1,155</td><td>1,119</td><td>1,172</td><td>1,126</td></tr><tr><td>Operating Income</td><td>52</td><td>22</td><td>40</td><td>30</td></tr></table>`;
  const h = A.parseStatement(halves, Date.parse('2026-11-27'));
  assert.deepEqual(h.quarters, ['H2 2024', 'H1 2025', 'H2 2025', 'H1 2026'], 'half-year reporters get calendar halves');
  assert.equal(A.figuresBlock(h).charts[0].change.label, '-1.5%', 'the change is on the same half a year before');
  const future = halves.replace("Jun '26 Jun 30, 2026", 'Jun 30, 2031');
  assert.ok(!A.parseStatement(future, Date.parse('2026-11-27')).quarters.includes('H1 2031'), 'a period far in the future is dropped');
  const fb = A.figuresBlock(f);
  assert.equal(fb.charts[0].unit, 'KRW bn');
  assert.equal(fb.charts[0].series[0].values.at(-1), 520);
  assert.equal(fb.charts[0].change.label, '+13%');
  assert.equal(A.expectedQuarter(new Date('2026-11-26T00:00:00Z'), 35), 'Q3 2026');
  assert.equal(A.expectedQuarter(new Date('2027-02-10T00:00:00Z'), 35), 'Q4 2026');
  assert.ok(A.grounded('Revenue rose 13% to KRW 520bn', ' 13 520 '));
  assert.ok(A.NOT_RESULTS.test('Lululemon athletica inc. announces third quarter fiscal 2026 earnings conference call'));
  assert.ok(A.NOT_RESULTS.test('Inditex stock: JP Morgan flags margin pressure before results'));
  assert.ok(!A.NOT_RESULTS.test('Huvis Q4 2026 results: revenue rises 13%'));
  assert.deepEqual(A.lint({ headline: 'A strong quarter.', recap: [{ lead: 'Revenue KRW 520bn', text: 'Revenue was KRW 520bn.' }], outlook: [] }, true),
    ['headline without a figure', '1 judgement word without a figure', '1 result without a comparison', 'release read but no outlook', 'no reading for us']);
  assert.equal(A.quarterly('https://stockanalysis.com/stocks/lulu/financials/?p=quarterly'), 'https://stockanalysis.com/stocks/lulu/financials/income-statement/?p=quarterly');
  assert.match(A.priorText({ outlook: [{ lead: 'Sales up', text: 'About 5%.' }], watch: [] }), /Outlook:\n- Sales up: About 5%\./);
  assert.ok(!A.grounded('Sales of 777 tonnes', ' 13 520 '));

  const article = `<html><body><article><p>Huvis reported fourth quarter 2026 results on 10 February 2027. Revenue rose 13% from a year earlier to 520 billion won, helped by low-melt fibre exports to the United States and Europe.</p><p>Operating profit reached 26 billion won as polyester staple fibre spreads improved and the Chinese plant ran fuller than in the third quarter of the year.</p><p>The company expects first quarter 2027 sales of about 530 billion won and says feedstock prices remain the main risk for margins in the coming months.</p><p>Management said the new recycled fibre line in Jeonju will start in the second half of 2027 and add capacity for hygiene and automotive customers in Asia.</p></article></body></html>`;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    const s = String(u);
    if (s.endsWith('/robots.txt')) return new Response('', { status: 404 });
    if (s.includes('stockanalysis.com')) return new Response(page, { headers: { 'content-type': 'text/html' } });
    if (s.includes('bing.com/news')) return new Response(`<?xml version="1.0"?><rss><channel><item><title>Huvis Q4 2026 results: revenue rises 13%</title><link>https://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fnews.example.com%2fhuvis-q4&amp;c=1</link><pubDate>Wed, 10 Feb 2027 08:00:00 GMT</pubDate></item></channel></rss>`, { headers: { 'content-type': 'application/rss+xml' } });
    if (s.startsWith('https://news.example.com/')) return new Response(article, { headers: { 'content-type': 'text/html' } });
    return new Response('', { status: 404 });
  };
  let asked = '', preview = false;
  const env = mkEnv({ TEST_NOW: '2027-02-20T00:00:00Z', AI: { run: async (_m, o) => { asked = o.messages[1].content; return { response: JSON.stringify({
    source: preview ? 'preview' : 'results',
    delivery: { call: 'ahead', text: 'Revenue of KRW 520bn came in ahead of the outlook given a quarter earlier.' },
    watch: [{ lead: 'First quarter sales near KRW 530bn', text: 'Check whether feedstock prices hold margins.' }, { lead: 'Robust demand', text: 'Demand stays robust.' }],
    headline: 'Huvis grew revenue 13% to KRW 520bn on low-melt exports while operating profit reached KRW 26bn.',
    recap: [{ lead: 'Revenue KRW 520bn', text: 'Revenue rose 13% on a year earlier.' }, { lead: 'Operating profit KRW 26bn', text: 'Staple fibre spreads improved.' }, { lead: 'Invented 777 tonnes', text: 'Volumes reached 777 tonnes.' }],
    outlook: [{ lead: 'First quarter sales of about KRW 530bn', text: 'Feedstock prices remain the main risk.' }],
    published: '2027-02-10', trends: [{ slug: 'feedstock-cost-swings', stance: 'supports', why: 'Feedstock remains the main margin risk.' }, { slug: 'not-a-trend', stance: 'supports', why: 'x' }] }), usage: { prompt_tokens: 900, completion_tokens: 300 } }; } } });
  try {
    for (let i = 0; i < 60; i++) await applySeed(env.DB);
    await call(env, '/companies');
    const post = (p, body) => worker.fetch(new Request(B + p, { method: 'POST', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }), env, ctx);
    const r = await post('/admin/companies/results-agent/run', { slug: 'huvis' });
    assert.equal(r.status, 303);
    assert.match(decodeURIComponent(r.headers.get('location')), /huvis: written and published/);
    assert.match(asked, /low-melt fibre exports/, 'the release text reaches the model');
    const row = await env.DB.prepare(`SELECT r.data, r.published FROM co_results r JOIN co_companies c ON c.id = r.company_id WHERE c.slug = 'huvis' AND r.period = 'Q4 2026'`).first();
    const d = JSON.parse(row.data);
    assert.equal(row.published, '2027-02-10');
    assert.equal(d.recap.length, 2, 'the sentence with an invented figure is dropped');
    assert.deepEqual(d.trends.map((t) => t.slug), ['feedstock-cost-swings']);
    assert.ok(d.sources.some((s) => s.url === 'https://news.example.com/huvis-q4'), 'the release is a source, unwrapped from the news link');
    assert.ok((await import('../worker/companies/results.js')).isComplete(d));
    assert.equal(d.watch.length, 1, 'what to watch keeps grounded items with a figure only');
    assert.match(asked, /Period: Q4 2026, ended 2026-12-31/, 'the model is told which period and when it ended');
    assert.match(await (await call(env, '/companies/huvis')).text(), /To watch next period/);
    // A preview is set aside: the block is written from the figures only.
    preview = true;
    const again = await A.runOne(env, 'huvis', { force: true, auto: true, now: new Date('2027-02-20T00:00:00Z') });
    assert.equal(again.outcome, 'figures');
    const pv = JSON.parse((await env.DB.prepare(`SELECT r.data FROM co_results r JOIN co_companies c ON c.id = r.company_id WHERE c.slug = 'huvis' AND r.period = 'Q4 2026'`).first()).data);
    assert.equal(pv.outlook.length, 0, 'nothing is taken from a preview');
    assert.ok(!pv.sources.some((s) => s.url === 'https://news.example.com/huvis-q4'));
    preview = false;
    // Again: nothing newer on the page, nothing written.
    assert.match(decodeURIComponent((await post('/admin/companies/results-agent/run', { slug: 'huvis' })).headers.get('location')), /no newer quarter/);
    const html = await (await call(env, '/admin/companies/results-agent')).text();
    assert.match(html, /<h1>Quarterly results<\/h1>/);
    assert.match(html, /Written/);
    // Undo removes the new quarter.
    const pid = (await env.DB.prepare(`SELECT id FROM co_proposals WHERE kind = 'results' AND company = 'huvis'`).first()).id;
    await post('/admin/companies/analysis/proposal', { id: String(pid), do: 'undo' });
    assert.equal(await env.DB.prepare(`SELECT 1 AS x FROM co_results r JOIN co_companies c ON c.id = r.company_id WHERE c.slug = 'huvis' AND r.period = 'Q4 2026'`).first(), null);
    // The month plan keeps results days apart from radar days by default.
    await env.DB.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES ('work_days', '2,4,6', datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run();
    const s = await A.agentSettings(env.DB);
    assert.deepEqual(s.days, [0, 1, 3, 5]);
    assert.ok(A.monthPlan(s, new Date('2026-12-01T00:00:00Z')).every((x) => !(x.radar && x.results)));
  } finally { globalThis.fetch = realFetch; }
});

test('direction cues: the at-a-glance strip on a company page, tone arrows on the outlook, key companies first on the list', async () => {
  forgetSeed(); (await import('../worker/companies/db.js')).forgetCompanies(); (await import('../worker/companies/strategy.js')).forgetStrategy(); (await import('../worker/companies/results.js')).forgetResults();
  const R = await import('../worker/companies/results.js');
  // Tone from the lead of an outlook line; facts and open questions get none.
  assert.equal(R.toneOf({ lead: 'Guidance raised on 10 November' }), 'up');
  assert.equal(R.toneOf({ lead: '2026 guidance cut' }), 'down');
  assert.equal(R.toneOf({ lead: '2026 guidance confirmed' }), 'flat');
  assert.equal(R.toneOf({ lead: 'No numeric guidance' }), 'none');
  assert.equal(R.toneOf({ lead: 'Margin recovery is the question' }), '');
  assert.equal(R.toneOf({ lead: 'Capex below EUR 150m' }), '');
  // The glance only uses numbers already in the block: the change on the same quarter a year before.
  const g = R.glance(R.cleanResult({ period: 'Q3 2026', charts: [
    { type: 'bars', title: 'Revenue', unit: 'CNY m', periods: ['Q3 2025', 'Q4 2025', 'Q1 2026', 'Q2 2026', 'Q3 2026'], series: [{ name: 'Revenue', values: [10000, 11000, 9000, 9500, 12000] }] },
    { type: 'lines', title: 'Margins', unit: '%', periods: ['Q3 2025', 'Q4 2025', 'Q1 2026', 'Q2 2026', 'Q3 2026'], series: [{ name: 'Gross margin', values: [20, 21, 19, 18, 22] }, { name: 'Operating margin', values: [8, 9, 7, 6, 7.5] }] },
  ], outlook: [{ lead: 'Full-year forecast raised', text: 'x' }] }));
  assert.equal(g.rev.chg, 20); assert.equal(g.rev.vs, 'Q3 2025'); assert.equal(g.rev.v, 12000);
  assert.equal(g.mg.name, 'Operating margin'); assert.equal(g.mg.chg, -0.5);
  assert.equal(g.tone.t, 'up');
  assert.equal(R.money(12000, 'CNY m'), 'CNY 12bn'); assert.equal(R.money(72.25, 'JPY bn'), 'JPY 72.3bn');

  const env = mkEnv();
  for (let i = 0; i < 60; i++) await applySeed(env.DB);
  const get = (p) => worker.fetch(new Request(B + p), env, ctx);
  const html = await (await get('/companies/toray')).text();
  assert.match(html, /<div class="gl" aria-label="At a glance">/);
  assert.match(html, /Revenue, Q3 2026<\/p><p class="gl__v">USD 4\.6bn<\/p>/);
  assert.match(html, /\+6\.4%<\/span><span class="ch__vs"> on Q3 2025/);
  assert.match(html, /<p class="gl__k">Outlook<\/p><p class="gl__v">.*Positive/);
  assert.match(html, /class="rs-list rs-list--tone"/);
  assert.match(html, /class="rs-t rs-t--up"/);
  // The list: key companies (relevance 4 or 5) first and shaded, with the signal, posture and revenue trend.
  const list = await (await get('/companies?tab=companies')).text();
  const body = list.slice(list.indexOf('id="ws-all"'));
  const first = /<tr [^>]*>/.exec(body.slice(body.indexOf('<tbody>')))[0];
  assert.match(first, /data-key="1" class="is-key"/);
  assert.match(body, /<span class="sg sg--threat">/);
  assert.match(body, /<span class="pz pz--retrench">/);
  assert.match(body, /<span class="tc tc--(up|down|flat)"/);
  assert.match(list, /id="ws-keyonly"/);
  assert.doesNotMatch(list, /—/);
});

test('admin: one side menu splits the regular work from setup and tuning; To review and How it works pages', async () => {
  forgetSeed(); (await import('../worker/companies/db.js')).forgetCompanies(); (await import('../worker/companies/strategy.js')).forgetStrategy(); (await import('../worker/companies/results.js')).forgetResults();
  const env = mkEnv();
  for (let i = 0; i < 60; i++) await applySeed(env.DB);
  const get = async (p) => (await worker.fetch(new Request(B + p), env, ctx)).text();
  const setup = await get('/admin/companies/setup');
  assert.match(setup, /<h1>Company scouting setup<\/h1>/);
  assert.match(setup, /Key moves, every month/);
  assert.match(setup, /Quarterly results, spread over the month/);
  assert.match(setup, /class="co-week"/);
  assert.match(setup, /<ul class="checks">/);
  // The side menu carries every page, in the order of the work; no second menu of tabs on the company pages.
  const menu = (html) => [...html.matchAll(/<div class="nav-t">([^<]+)<\/div>/g)].map((m) => m[1]);
  assert.deepEqual(menu(setup), ['Radar · monthly edition', 'Companies and news · monthly', 'Figures · quarterly and daily', 'Setup and tuning']);
  for (const p of ['/admin/companies', '/admin/companies/strategy', '/admin/companies/analysis', '/admin/companies/results-agent', '/admin/companies/setup', '/admin/markets', '/admin/own', '/admin/review', '/admin/radar/guide', '/admin/radar/activity']) {
    const html = await get(p);
    assert.doesNotMatch(html, /<nav class="co-tabs"/, p);
    assert.match(html, new RegExp(`<a href="${p}" class="on" aria-current="page">`), p);
  }
  const analysis = await get('/admin/companies/analysis');
  assert.match(analysis, /<h1>Analysis proposals<\/h1>/);
  assert.match(analysis, /<details class="co-fold" id="setup">[\s\S]*id="prompts"[\s\S]*href="\/admin\/radar\/agents\?agent=co-profile"/, 'the setup is folded below the proposals');
  assert.match(await get('/admin/companies'), /id="co-q"/);
  // To review: everything waiting, across the site, with its count on the menu.
  await env.DB.prepare(`UPDATE co_moves SET status = 'proposed' WHERE id = (SELECT MIN(id) FROM co_moves)`).run();
  const review = await get('/admin/review');
  assert.match(review, /<h1>To review<\/h1>/);
  assert.match(review, /Key moves of customers and competitors wait for your approval/);
  assert.match(review, /<a href="\/admin\/review" class="on" aria-current="page">[\s\S]*?<span class="badge warn"[^>]*>1<\/span>/);
  assert.match(review, /Coming up/);
  assert.match(review, /Each quarter[\s\S]*href="\/admin\/own"/);
  // How it works: the system map, the two loops drawn from the live schedule, the agents and the menu map.
  const guide = await get('/admin/radar/guide');
  assert.match(guide, /<h1>How it works<\/h1>/);
  assert.match(guide, /class="hw-map"/);
  assert.equal((guide.match(/<svg class="hw-ring"/g) ?? []).length, 2);
  assert.match(guide, /1st Monday of the month/);
  for (const a of ['Scout', 'Challenger', 'Strategist', 'Reviewer', 'Results agent', 'Key moves writer']) assert.match(guide, new RegExp(`<b>${a}</b>`), a);
  assert.match(guide, /<h3>Setup and tuning<\/h3>[\s\S]*href="\/admin\/radar\/settings"/);
  // Activity: every job with Run now; a run by hand is recorded and shown; an unknown job is refused.
  const act = await get('/admin/radar/activity');
  assert.match(act, /<h1>Activity<\/h1>/);
  for (const j of ['radar', 'collect', 'edition', 'sources', 'refresh', 'analysis', 'results', 'markets']) assert.match(act, new RegExp(`id="job-${j}"`), j);
  assert.match(act, /data-confirm="Write the edition now/);
  const post = (job) => worker.fetch(new Request(B + '/admin/radar/activity/run', { method: 'POST', headers: { origin: B, accept: 'application/json' }, body: new URLSearchParams({ job }) }), env, ctx);
  const r = await (await post('refresh')).json();
  assert.equal(r.job, 'refresh');
  assert.ok(r.summary);
  assert.equal((await post('nope')).status, 400);
  assert.match(await get('/admin/radar/activity'), /Key moves refresh<\/b>[\s\S]*?by hand/);
});

test('quarter read-through: the strategy team review shows per unit, merges what it means for us into results, and proposes moves and profiles', async () => {
  forgetSeed(); (await import('../worker/companies/db.js')).forgetCompanies(); (await import('../worker/companies/strategy.js')).forgetStrategy(); (await import('../worker/companies/results.js')).forgetResults();
  (await import('../worker/companies/quarter.js')).forgetQuarter(); (await import('../worker/companies/analysis.js')).forgetAnalysis();
  const env = mkEnv();
  for (let i = 0; i < 60; i++) await applySeed(env.DB);
  const get = (p) => worker.fetch(new Request(B + p, { headers: CLASSIC }), env, ctx);
  const all = await (await get('/companies')).text();
  assert.match(all, /data-view="quarter"/);
  assert.match(all, /id="pane-quarter"/);
  assert.match(all, /Q3 squeezed every tyre cord peer/);
  assert.match(all, /All Fibers, Q3 2026/, 'all units: the Fibers-wide bulletin, then a link to each unit');
  assert.match(await (await get('/companies?bu=nonwovens')).text(), /Hygiene customers, Q3 2026/);
  assert.match(all, /Lifestyle: what Q3|Integrated producers gained on wider spreads/);
  assert.doesNotMatch(all, /IVL Mobility|core 1\.1%|core 0\.6%/, 'our own internal unit figures stay out');
  const mob = await (await get('/companies?bu=automotive')).text();
  assert.match(mob, /Tyre makers: Q3 2026 scorecard/);
  assert.match(mob, /qt-tag qt-tag--pos">Positive/);
  assert.doesNotMatch(mob, /Hygiene customers, Q3 2026/);
  // Read once: a second visit adds nothing.
  const n = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_quarter`).first()).c;
  assert.equal(n, 4, 'three units and the Fibers-wide bulletin');
  await get('/companies');
  assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_proposals WHERE kind IN ('move', 'profile') AND added_by = 'claude'`).first()).c, 13);
  // Merged into an existing block: Kordsa keeps its lira figures and gains its US dollar view and our reading.
  const k = await (await get('/companies/kordsa')).text();
  assert.match(k, /What it means for us/);
  assert.match(k, /rs-read--negative/);
  assert.match(k, /Revenue by business, in US dollars/);
  assert.match(k, /Gross margin/);
  // A quarter proposal applies and can be undone.
  const { applyProposal, undoProposal } = await import('../worker/companies/analysis.js');
  const q = { unit: 'lifestyle', period: 'Q4 2026', headline: 'A test read-through for the next quarter, long enough to count.', signals: [{ lead: 'Test', text: 'One signal.' }] };
  const id = (await env.DB.prepare(`INSERT INTO co_proposals (kind, company, data, why, added_by) VALUES ('quarter', NULL, ?, 'test', 'claude') RETURNING id`).bind(JSON.stringify(q)).first()).id;
  assert.equal(await applyProposal(env.DB, id), '');
  assert.match(await (await get('/companies?bu=lifestyle')).text(), /A test read-through for the next quarter/);
  assert.equal(await undoProposal(env.DB, id), '');
  assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS c FROM co_quarter WHERE period = 'Q4 2026'`).first()).c, 0);
  // A profile proposal with no SWOT keeps the SWOT already there.
  const { getProfile } = await import('../worker/companies/strategy.js');
  const mi = (await env.DB.prepare(`SELECT id FROM co_companies WHERE slug = 'michelin'`).first()).id;
  const before = await getProfile(env.DB, mi);
  const pid = (await env.DB.prepare(`SELECT id FROM co_proposals WHERE kind = 'profile' AND company = 'michelin'`).first()).id;
  assert.equal(await applyProposal(env.DB, pid), '');
  const after = await getProfile(env.DB, mi);
  assert.equal(after.signal, 'watch');
  if (before?.strengths?.length) assert.deepEqual(after.strengths, before.strengths);
});

test('navigation: one bar on every page, the business unit first, then the views; a unit keeps the view and a view keeps the unit', async () => {
  const { viewHref, whereAmI, siteBar } = await import('../worker/nav.js');
  assert.equal(viewHref('overview'), '/radar');
  assert.equal(viewHref('overview', 'nonwovens'), '/radar?bu=nonwovens');
  assert.equal(viewHref('position', 'automotive'), '/companies?bu=automotive');
  assert.equal(viewHref('quarter', 'lifestyle'), '/companies?tab=quarter&bu=lifestyle');
  assert.deepEqual(whereAmI(new URL(B + '/companies?tab=moves&bu=automotive')), { view: 'moves', bu: 'automotive', page: true });
  assert.deepEqual(whereAmI(new URL(B + '/companies?bu=bogus')), { view: 'position', bu: '', page: true });
  assert.equal(whereAmI(new URL(B + '/companies/kordsa')).view, 'companies');
  assert.equal(whereAmI(new URL(B + '/radar/trends/x')).view, 'overview');
  const bar = siteBar(whereAmI(new URL(B + '/companies?tab=quarter&bu=nonwovens')));
  assert.match(bar, /href="\/companies\?tab=quarter&amp;bu=automotive" data-bu="automotive"/, 'a unit link keeps the view');
  assert.match(bar, /href="\/radar\?bu=nonwovens" data-view="overview"/, 'a view link keeps the unit');
  assert.match(bar, /data-view="quarter"[^>]*class="on" aria-current="page"/);
  assert.match(bar, />Mobility</);
  assert.doesNotMatch(bar, /Automotive</);
  forgetSeed(); (await import('../worker/companies/db.js')).forgetCompanies(); (await import('../worker/companies/strategy.js')).forgetStrategy(); (await import('../worker/companies/results.js')).forgetResults();
  (await import('../worker/companies/quarter.js')).forgetQuarter(); (await import('../worker/companies/analysis.js')).forgetAnalysis();
  const env = mkEnv();
  for (let i = 0; i < 60; i++) await applySeed(env.DB);
  for (const p of ['/radar', '/radar?bu=automotive', '/companies', '/companies?tab=moves', '/companies/kordsa']) {
    const html = await (await worker.fetch(new Request(B + p, { headers: CLASSIC }), env, ctx)).text();
    assert.equal((html.match(/class="sb" id="sb"/g) ?? []).length, 1, `one bar on ${p}`);
    assert.doesNotMatch(html, /aria-label="Main"|ws-tabs|ws-bu/, `no second menu on ${p}`);
  }
});
