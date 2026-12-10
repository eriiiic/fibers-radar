// The new front end (worker/v2): the admin switch, the cookie preview, the overview, alerts, results calendar,
// search, Ask the radar and the company verdict. The classic front end keeps its own tests in site.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import site from '../worker/index.js';
import { applySeed, forgetSeed } from '../worker/seed.js';
import { nextRelease, nextPeriod } from '../worker/v2/calendar.js';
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
// Words that must never show on the site: the old unit name, and our own internal unit figures.
const BANNED = /\bAutomotive\b(?! Interiors)|IVL Mobility|core 1\.1%|core 0\.6%/;

test('v2: the new front end is the default; every page is in the workspace frame', async () => {
  const env = await seeded();
  for (const p of ['/radar', '/radar?bu=automotive', '/alerts', '/results', '/results?bu=nonwovens', '/alerts?kind=threat', '/moves', '/moves?impact=threat&bu=lifestyle', '/moves?kind=capacity&role=competitor', '/margins', '/margins?dir=fell&bu=automotive', '/companies', '/companies?tab=moves', '/companies/kordsa']) {
    const r = await call(env, p);
    assert.equal(r.status, 200, p);
    const html = await r.text();
    assert.match(html, /<body class="v2/, `frame on ${p}`);
    assert.match(html, /class="v2-side"/, `menu on ${p}`);
    assert.match(html, /<button type="button" class="v2-askbar" id="v2-askbar"[\s\S]*?<script src="\/v2-ask\.js" defer><\/script>/, `Ask in the top bar on ${p}`);
    assert.match(html, /<nav class="v2-units" aria-label="Business unit">/, `unit switch on ${p}`);
    assert.doesNotMatch(html, /class="sb" id="sb"/, `no classic bar on ${p}`);
    assert.doesNotMatch(html, BANNED, `banned words on ${p}`);
    assert.match(html, /noindex/, `noindex on ${p}`);
  }
});

test('v2: five views in the menu; the Brief is the home page and opens on the conclusion', async () => {
  const env = await seeded();
  const html = await text(env, '/radar');
  const menu = /<nav class="v2-side"[\s\S]*?<\/nav>/.exec(html)[0];
  assert.deepEqual([...menu.matchAll(/<span>([^<]+)<\/span><\/a>/g)].map((m) => m[1]), ['Brief', 'Trends', 'Peers', 'Companies', 'Markets', 'How it works']);
  assert.match(html, /class="v2-br"/);
  assert.match(html, /<h1 class="v2-br__h">[^<]+<\/h1>/, 'the edition title is the action title');
  assert.equal((html.match(/<ul class="v2-br__so">[\s\S]*?<\/ul>/)?.[0].match(/<li>/g) ?? []).length, 3, 'three points');
  const dec = /<ul class="v2-dn">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? '';
  assert.ok((dec.match(/<li>/g) ?? []).length <= 3, 'three decisions at most');
  assert.equal((html.match(/class="v2-p v2-br__u"/g) ?? []).length, 3, 'one card per unit');
  assert.doesNotMatch(html, /class="v2-kpis"/, 'no counting tiles');
  assert.match(html, /\/v2-ask\.js/);
  const mob = await text(env, '/radar?bu=automotive');
  assert.match(mob, /href="\/radar\?bu=automotive" aria-current="true"/);
  assert.equal((mob.match(/class="v2-p v2-br__u"/g) ?? []).length, 1, 'a unit shows its own card');
  // Trends: the radar, the edition and the outlook as tabs.
  const tr = await text(env, '/trends');
  assert.match(tr, /<svg class="rd-svg"/);
  assert.match(tr, /<nav class="v2-tabs" aria-label="Trends"><span class="v2-tabs__in" aria-hidden="true">Trends<\/span><a href="\/trends" aria-current="page">Radar<\/a>/);
  const latest = await call(env, '/radar/edition/latest', { redirect: 'manual' });
  assert.equal(latest.status, 302);
  const to = latest.headers.get('location');
  assert.match(to, /^\/radar\/edition\/\d{4}-w\d{2}$/);
  const ed = await text(env, to);
  assert.match(ed, /<a href="\/radar\/edition\/latest" aria-current="page">This month(&#39;|')s edition<\/a>/);
  assert.match(ed, /class="on" aria-current="page"><svg[^>]*>[\s\S]*?<\/svg><span>Trends<\/span>/, 'the edition sits under Trends');
  // Every older address lands on its view and tab.
  for (const [p, view, tab] of [['/companies?tab=quarter', 'Peers', 'Quarter read-through'], ['/companies', 'Peers', 'Peer map'], ['/companies?tab=moves', 'Peers', 'SWOT'], ['/margins', 'Peers', 'Margins'], ['/companies?tab=numbers', 'Peers', 'Our numbers'], ['/companies?tab=readings', 'Trends', '18-month outlook'], ['/companies?tab=companies', 'Companies', 'All companies'], ['/moves', 'Companies', 'Moves'], ['/results', 'Companies', 'Results calendar']]) {
    const h = await text(env, p);
    assert.match(h, new RegExp(`<span>${view}</span></a>`), p);
    assert.match(h, new RegExp(`aria-current="page">${tab}</a>`), `${p}: tab ${tab}`);
  }
  assert.match(await text(env, '/companies?tab=quarter&bu=lifestyle'), /<h1>Quarter read-through: Lifestyle<\/h1>/, 'the pane title says what it is');
  // The edition preview the admin uses is still the classic page.
  assert.doesNotMatch(await text(env, '/radar?preview=1'), /class="v2-br"/);
});

test('v2: alerts and the results calendar', async () => {
  const env = await seeded();
  const a = await text(env, '/alerts');
  assert.match(a, /<h1[^>]*>[^<]*(decision|decide)/);
  const r = await text(env, '/results');
  assert.match(r, /Reported in the last 30 days|Due now|Late/);
  assert.equal(nextPeriod('Q4 2025'), 'Q1 2026');
  assert.equal(nextPeriod('H1 2026'), 'H2 2026');
  const results = [{ period: 'Q3 2026', published: '2026-11-05' }, { period: 'Q4 2025', published: '2026-02-10' }];
  const c = { results, latest: results[0] };
  const n = nextRelease(c, new Date('2026-12-09T00:00:00Z'));
  assert.equal(n.period, 'Q4 2026');
  assert.equal(n.expected, '2027-02-10', 'the same period last year, a year on');
  assert.equal(n.late, false);
});

test('v2: alerts are decisions, one line per company; late results stay on the calendar', async () => {
  const env = await seeded();
  const html = await text(env, '/alerts');
  assert.match(html, /<h1>\w+ (decisions? to make|Nothing to decide now)/);
  assert.doesNotMatch(html, /v2-lv--late/, 'no late results among the alerts');
  const names = [...html.matchAll(/<div class="v2-al__b"><a href="(\/companies\/[^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(names).size, names.length, 'one line per company');
  assert.doesNotMatch(html, />High</);
  const bell = Number(/class="v2-ib v2-bell"[^>]*>[\s\S]*?<b>(\d+)<\/b>/.exec(html)?.[1] ?? 0);
  assert.match(html, new RegExp(`id="lv-high">Decide now <span class="v2-faint">${bell}</span>`), 'the bell counts the decisions');
});

test('v2: search lists companies, trends and moves', async () => {
  const env = await seeded();
  const r = await call(env, '/api/search.json');
  assert.equal(r.status, 200);
  const rows = await r.json();
  assert.ok(rows.length > 100);
  const kinds = new Set(rows.map((x) => x[0]));
  for (const k of ['c', 't']) assert.ok(kinds.has(k), k);
  assert.ok(rows.some((x) => x[1] === 'Kordsa' && x[2] === '/companies/kordsa'));
});

test('v2: Ask the radar answers from the facts, stays on this site and keeps a daily cap', async () => {
  const env = await seeded();
  const ask = (body, headers = {}) => call(env, '/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', origin: B, ...headers }, body: JSON.stringify(body) });
  assert.equal((await ask({ q: 'How is Kordsa doing?' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await ask({ q: 'x' })).status, 400);
  const none = await (await ask({ q: 'How is Kordsa doing?' })).json();
  assert.equal(none.fallback, true, 'no AI binding: the facts only');
  assert.ok(none.sources.some((s) => /kordsa/.test(s.href ?? s[1] ?? JSON.stringify(s))));
  let calls = 0;
  const ai = { run: async () => { calls++; return { response: 'Kordsa is a Automotive supplier; its cord sales fell.' }; } };
  const envAi = { ...env, AI: ai };
  const r = await (await call(envAi, '/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ q: 'How is Kordsa doing?' }) })).json();
  assert.equal(calls, 1);
  assert.doesNotMatch(r.answer, /Automotive/);
  assert.match(r.answer, /Mobility/);
  // The model comes from the admin setting; chat-completions answers are read too, without inline thinking or bold.
  let usedModel = '';
  const aiC = { run: async (m) => { calls++; usedModel = m; return { choices: [{ message: { content: '<think>scratch</think>**Kordsa** grew sales.' } }] }; } };
  const c1 = await (await call({ ...env, AI: aiC }, '/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ q: 'How is Kordsa doing?' }) })).json();
  assert.equal(c1.answer, '**Kordsa** grew sales.', 'thinking stripped, formatting kept for the page to draw');
  assert.equal(usedModel, '@cf/deepseek-ai/deepseek-v4.1-flash-1017', 'the default model');
  env.DB.raw.prepare(`INSERT INTO radar_settings (key, value) VALUES ('ask_model', '@cf/zai-org/glm-5.3') ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run();
  await call({ ...env, AI: aiC }, '/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ q: 'How is Kordsa doing?' }) });
  assert.equal(usedModel, '@cf/zai-org/glm-5.3', 'the model picked in the admin');
  env.DB.raw.prepare(`DELETE FROM radar_settings WHERE key = 'ask_model'`).run();
  // A follow-up goes with the earlier turns, and the facts still cover the company named before.
  let seen = null;
  const aiT = { run: async (_m, o) => { calls++; seen = o.messages; return { response: 'Its margin fell on cost.' }; } };
  const f = await (await call({ ...env, AI: aiT }, '/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ q: 'Why did that happen?', history: [{ q: 'How is Kordsa doing?', a: 'Kordsa sales fell.' }] }) })).json();
  assert.equal(f.answer, 'Its margin fell on cost.');
  assert.deepEqual(seen.slice(1, 3).map((m) => m.role), ['user', 'assistant'], 'earlier turn sent');
  assert.match(seen.at(-1).content, /Follow-up: Why did that happen\?/);
  assert.match(seen.at(-1).content, /Kordsa/, 'facts still about the company named earlier');
  assert.ok(f.sources.some((s) => /kordsa/.test(s.href)));
  env.DB.raw.prepare(`INSERT INTO radar_settings (key, value) VALUES ('ask_daily', '0') ON CONFLICT(key) DO UPDATE SET value = '0'`).run();
  const capped = await (await call(envAi, '/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ q: 'How is Kordsa doing?' }) })).json();
  assert.equal(capped.fallback, true);
  assert.equal(calls, 4, 'over the cap: no model call');
  env.DB.raw.prepare(`DELETE FROM radar_settings WHERE key = 'ask_daily'`).run();
});

test('v2: a company page opens on the verdict', async () => {
  const env = await seeded();
  const html = await text(env, '/companies/kordsa');
  assert.match(html, /class="v2-verdict"/);
  assert.match(html, /href="\/companies\/compare\?c=kordsa"/);
  assert.doesNotMatch(html, /<section class="rd-hero/);
});

test('v2: ?ui= previews the other front end for the visit; the admin switch changes the default', async () => {
  const env = await seeded();
  const r = await call(env, '/radar?ui=classic');
  assert.match(r.headers.get('set-cookie') ?? '', /fr_ui=classic/);
  assert.match(await r.text(), /class="sb" id="sb"/);
  assert.match(await text(env, '/radar', { headers: { cookie: 'fr_ui=classic' } }), /class="sb" id="sb"/);
  const back = await call(env, '/radar?ui=default', { headers: { cookie: 'fr_ui=classic' } });
  assert.match(back.headers.get('set-cookie') ?? '', /fr_ui=; .*Max-Age=0/);
  assert.match(await back.text(), /class="v2-br"/);
  // The admin: the page, then the switch.
  const auth = { authorization: `Basic ${btoa('admin:pw')}`, origin: B };
  const page = await call(env, '/admin/site', { headers: auth });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /name="frontend" value="classic"/);
  const save = (v) => call(env, '/admin/site/save', { method: 'POST', headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' }, body: `frontend=${v}` });
  assert.equal((await save('classic')).status, 303);
  const classic = await text(env, '/radar');
  assert.match(classic, /class="sb" id="sb"/);
  assert.doesNotMatch(classic, /<body class="v2/);
  assert.match(await text(env, '/radar?ui=new'), /class="v2-br"/, 'the preview still works');
  assert.equal((await save('new')).status, 303);
  assert.match(await text(env, '/radar'), /class="v2-br"/);
});

test('how it works: a public page with live totals and the loops, no admin links, set apart in both menus', async () => {
  const env = await seeded();
  const res = await call(env, '/how-it-works');
  assert.equal(res.status, 200);
  const h = await res.text();
  const main = h.slice(h.indexOf('<main'), h.indexOf('</main>'));
  assert.doesNotMatch(main, /href="\/admin/);
  assert.match(main, /class="hp-tiles"/);
  assert.match(main, /companies tracked/);
  assert.match(main, /sources on file/);
  assert.match(main, /From news to radar, \w+ \d{4}/);
  assert.match(main, /(Last month's numbers|This month so far)\. Each step/);
  assert.equal((main.match(/<svg class="hw-ring"/g) ?? []).length, 2);
  // A checked step is two boxes: the doer and its checker.
  assert.match(main, /class="hw-pairbox"[\s\S]*?>Analyst<[\s\S]*?>Challenger</);
  assert.match(main, /class="hw-pairbox"[\s\S]*?>Results agent<[\s\S]*?>Number check</);
  assert.doesNotMatch(main, /Analyst \+ challenger|Strategist \+ reviewer/);
  for (const gone of ['The week', 'Where to find it in this admin', 'Your routine', 'You publish']) assert.ok(!main.includes(gone), gone);
  assert.match(h, /<ul class="v2-side__end"><li><a href="\/how-it-works"[^>]*class="on"/);
  const classic = await text(env, '/radar?ui=classic');
  assert.match(classic, /class="sb-how" href="\/how-it-works"/);
});
