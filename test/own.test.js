// Our own key data (worker/own/) and the site's password (worker/access.js). Every figure below is invented for the
// test: the real ones live only in the database, never in this repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import site from '../worker/index.js';
import { applySeed, forgetSeed } from '../worker/seed.js';
import { forgetFrontend } from '../worker/v2/mode.js';
import { forgetWorkspace } from '../worker/v2/data.js';
import { forgetOwn, saveSet } from '../worker/own/db.js';
import { number, period, readPaste, metricKey } from '../worker/own/parse.js';
import { bridge, brief, reads, viewOf } from '../worker/own/model.js';
import { leadBold } from '../worker/companies/public.js';

function d1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { raw: db, prepare: (sql) => stmt(sql), batch: async (list) => { const out = []; for (const s of list) out.push(await s.run()); return out; } };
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
const AUTH = { authorization: `Basic ${btoa('anyone:pw')}` };
const call = (env, path, init = {}) => site.fetch(new Request(B + path, { ...init, headers: { ...AUTH, ...(init.headers ?? {}) } }), env, ctx);
const anon = (env, path, init = {}) => site.fetch(new Request(B + path, init), env, ctx);

// An invented sheet in the layout of the real one.
const SHEET = [
  'Mobility - Key Data',
  ['Metric', 'Unit', '2025A', "Q1'26A", "Q2'26A", "Q3'26A", "Q4'26E", '2026E', 'Var 2025A vs 2026E'].join('\t'),
  ['Production', 'kt', '80.0', '20.0', '21.0', '18.0', '19.0', '78.0', '2.0'].join('\t'),
  ['Sales volume', 'kt', '79.0', '19.5', '20.5', '18.5', '19.5', '78.0', '1.0'].join('\t'),
  ['EXW selling price', '$/t (sales)', '2,000', '2,050', '2,100', '2,000', '2,150', '2,075', '-75'].join('\t'),
  ['RM cost (consumption melt)', '$/t', '1,000', '1,020', '1,040', '1,060', '1,050', '1,042', '-42'].join('\t'),
  ['Stock', 'kt', '10.0', '10.5', '11.0', '10.5', '10.0', '10.0', '0'].join('\t'),
  ['Delta P&L', '$/t', '1,000', '1,030', '1,060', '940', '1,100', '1,033', '-33'].join('\t'),
  ['Variable cost (VC)', '$/t', '300', '310', '300', '330', '320', '315', '-15'].join('\t'),
  ['COMA (contribution)', '$/t', '700', '720', '760', '610', '780', '718', '-18'].join('\t'),
  ['COMA (contribution)', 'US$M', '56.0', '14.4', '16.0', '11.0', '14.8', '56.2', '-0.2'].join('\t'),
  ['Fixed cost', 'US$M', '40.0', '10.0', '10.2', '10.1', '10.0', '40.3', '-0.3'].join('\t'),
  ['Other inc + trading inc', 'US$M', '1.0', '0.2', '0.2', '0.1', '0.2', '0.7', '0.3'].join('\t'),
  ['Reported EBITDA', 'US$M', '17.0', '4.6', '6.0', '(1.0)', '5.0', '14.6', '2.4'].join('\t'),
  ['Reported EBITDA per tonne', '$/t (prod.)', '213', '230', '286', '-56', '263', '187', '26'].join('\t'),
  ['Inventory gain / (loss)', 'US$M', '0.5', '0.2', '0.6', '-0.7', '0.1', '0.2', '0.3'].join('\t'),
  ['- Raw material', 'US$M', '0.3', '0.1', '0.4', '-0.5', '0.1', '0.1', '0.2'].join('\t'),
].join('\n');

test('own: periods, numbers and metric names are read from the sheet', () => {
  assert.deepEqual(period("Q3'26A"), { id: 'Q3 2026', kind: 'quarter', basis: 'A', ord: 202609 });
  assert.equal(period("Q4'26E").basis, 'E');
  assert.equal(period('2026E').kind, 'year');
  assert.equal(period('FY2025').id, '2025');
  assert.equal(period("Jan'26A").id, 'Jan 2026');
  assert.equal(period('Var 2025A vs 2026E'), null);
  assert.equal(number('(1.0)'), -1);
  assert.equal(number('2,050'), 2050);
  assert.equal(number('−3.6'), -3.6);
  assert.equal(number('-'), null);
  assert.equal(metricKey('COMA (contribution)', '$/t'), 'coma_t');
  assert.equal(metricKey('COMA (contribution)', 'US$M'), 'coma');
  assert.equal(metricKey('Reported EBITDA per tonne', '$/t (prod.)'), 'ebitda_t');
  assert.equal(metricKey('- Raw material', 'US$M'), 'inv_rm');
  const t = readPaste(SHEET);
  assert.equal(t.unit, 'automotive');
  assert.deepEqual(t.periods.map((p) => p.id), ['2025', 'Q1 2026', 'Q2 2026', 'Q3 2026', 'Q4 2026', '2026']);
  assert.equal(t.metrics.length, 15);
  assert.equal(t.metrics.find((m) => m.key === 'ebitda').values['Q3 2026'], -1);
  assert.ok(readPaste('nothing here').error);
});

test('own: the comparisons, the bridge and the reading are arithmetic on the sheet', () => {
  const v = viewOf({ ...readPaste(SHEET), unit: 'automotive' });
  assert.equal(v.qA.id, 'Q3 2026'); assert.equal(v.qPrev.id, 'Q2 2026'); assert.equal(v.qNext.id, 'Q4 2026');
  assert.equal(v.yA.id, '2025'); assert.equal(v.yE.id, '2026');
  assert.equal(Math.round(v.val('sales_value', 'Q3 2026') * 10) / 10, 37);
  assert.equal(Math.round(v.val('ebitda_margin', 'Q2 2026') * 10) / 10, 13.9);
  const b = bridge(v, v.qPrev, v.qA);
  assert.equal(b.from, 6); assert.equal(b.to, -1);
  assert.equal(Math.round(b.steps.reduce((s, x) => s + x.v, 0) * 10) / 10, -7, 'the steps add up to the change');
  assert.equal(b.steps.find((s) => s.key === 'volume').v, -2.3);
  const rd = reads(v, { outlook: 'Call.\nDemand [flat: Flat in the West]: text\nPrices and margins [down: Standard cord under pressure]: text' });
  assert.match(rd.find((r) => r.lead === 'Earnings').text, /EBITDA fell to −US\$1\.0m in Q3 2026 from US\$6\.0m in Q2 2026/);
  assert.ok(rd.find((r) => r.lead === 'Price assumption'), 'a rising price estimate is set against an outlook that reads prices as falling');
  assert.ok(rd.find((r) => r.lead === 'Volume assumption'));
  assert.match(brief(v), /Our own Mobility unit, internal key data/);
  assert.doesNotMatch(brief(v), /Automotive/);
});

let shared;
async function seeded() {
  if (shared) return shared;
  forgetSeed(); forgetFrontend(); forgetWorkspace(); forgetOwn();
  const env = { ASSETS: assets, DB: d1(), ADMIN_PASSWORD: 'pw' };
  for (let i = 0; i < 60; i++) await applySeed(env.DB);
  shared = env;
  return env;
}

test('access: with ADMIN_PASSWORD set, every page asks for it once and a cookie keeps the browser in', async () => {
  const env = await seeded();
  for (const p of ['/radar', '/companies?tab=numbers', '/admin/own', '/admin/radar', '/markets']) {
    const r = await anon(env, p, { headers: { accept: 'text/html' } });
    assert.equal(r.status, 401, p);
    const html = await r.text();
    assert.match(html, /<form method="post" action="\/sign-in">/, `${p}: the sign-in form`);
    assert.doesNotMatch(html, /v2-side|own-/, `${p}: nothing of the site`);
    assert.match(r.headers.get('x-robots-tag'), /noindex/);
  }
  assert.equal((await anon(env, '/radar.css')).status, 401);
  assert.equal((await anon(env, '/robots.txt')).status, 404, 'robots.txt passes the gate (the test assets hold none)');
  assert.equal((await anon(env, '/api/ask', { method: 'POST', body: '{}' })).status, 401);
  const form = (pw, next = '/companies?tab=numbers') => anon(env, '/sign-in', { method: 'POST', headers: { origin: B, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ password: pw, next }) });
  const bad = await form('wrong');
  assert.equal(bad.status, 401);
  assert.match(await bad.text(), /That is not the password/);
  assert.equal((await anon(env, '/sign-in', { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=pw' })).status, 403);
  const ok = await form('pw');
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), '/companies?tab=numbers');
  const cookie = ok.headers.get('set-cookie');
  assert.match(cookie, /^fr_access=\d{13}\.[0-9a-f]{64}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure$/);
  const jar = { cookie: cookie.split(';')[0] };
  assert.equal((await anon(env, '/radar', { headers: jar })).status, 200);
  assert.equal((await anon(env, '/radar', { headers: { cookie: jar.cookie.replace(/.$/, (c) => (c === '0' ? '1' : '0')) } })).status, 401, 'a forged cookie is refused');
  assert.equal((await form('pw', 'https://evil.example/')).headers.get('location'), '/radar', 'no redirect off the site');
  const out = await anon(env, '/sign-out', { headers: jar });
  assert.match(out.headers.get('set-cookie'), /fr_access=; Path=\/; Max-Age=0/);
  // The dashboard still opens the admin with its own secret, and only the admin.
  const dash = { ...env, ADMIN_PROXY_SECRET: 'x'.repeat(40) };
  assert.equal((await anon(dash, '/admin/radar', { headers: { 'x-dashboard-auth': 'x'.repeat(40) } })).status, 200);
  assert.equal((await anon(dash, '/radar', { headers: { 'x-dashboard-auth': 'x'.repeat(40), accept: 'text/html' } })).status, 401);
  // Ten wrong passwords in an hour pause the sign-in.
  for (let i = 0; i < 10; i++) await form('wrong');
  assert.equal((await form('pw')).status, 429);
  await env.DB.prepare(`DELETE FROM radar_settings WHERE key LIKE 'access_fail_%'`).run();
});

test('own: nothing loaded, nothing shown; the admin loads a sheet and every page it bears on shows it', async () => {
  const env = await seeded();
  assert.doesNotMatch(await (await call(env, '/companies?tab=numbers')).text(), /class="own /);
  const page = await (await call(env, '/admin/own')).text();
  assert.match(page, /Our own numbers/);
  assert.match(page, /Nothing loaded yet/);
  const post = (fields) => call(env, '/admin/own/save', { method: 'POST', headers: { origin: B, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) });
  let r = await post({ action: 'load', paste: 'no table' });
  assert.match(decodeURIComponent(r.headers.get('location')), /No header row/);
  r = await post({ action: 'load', paste: SHEET });
  assert.match(decodeURIComponent(r.headers.get('location')), /Mobility: 15 metrics over 6 periods loaded/);
  forgetWorkspace();
  assert.match(await (await call(env, '/admin/own')).text(), /Mobility EBITDA fell to −US\$1\.0m in Q3 2026/);

  const numbers = await (await call(env, '/companies?tab=numbers&bu=automotive')).text();
  assert.match(numbers, /id="pane-numbers"[^>]*><section class="own own-full"/, 'the full view opens Our numbers');
  // Each line of the estimate and of what to test opens on its rationale: the rule, the figures and the sum.
  assert.match(numbers, /<b>Full year\.<\/b>[^<]*<details class="own-why"><summary>Why we say this<\/summary>[\s\S]*?our own estimate, taken as it stands in the loaded sheet[\s\S]*?class="own-why__t"[\s\S]*?How [^<]* splits[\s\S]*?Volume: /);
  assert.match(numbers, /<b>Next quarter\.<\/b>[^<]*<details class="own-why">/);
  assert.doesNotMatch(numbers.match(/<details class="own-why">[\s\S]*?<\/details>/g).join(''), /undefined|NaN|null/);
  assert.match(numbers, /Why EBITDA moved, Q2 2026 to Q3 2026/);
  assert.match(numbers, /<b>Price assumption\.<\/b>/);
  assert.match(numbers, /id="pane-quarter"[^>]*><section class="own own-q"/, 'our quarter against peers opens Quarter');
  assert.match(numbers, /Us, Mobility/);
  assert.match(numbers, /id="pane-readings"[^>]*><section class="own own-o"/, 'our estimate opens Outlook');
  assert.doesNotMatch(numbers, /\bAutomotive\b(?! Interiors)/);
  const lifestyle = await (await call(env, '/companies?tab=numbers&bu=lifestyle')).text();
  assert.doesNotMatch(lifestyle, /class="own /, 'another unit shows nothing until its own sheet is loaded');
  assert.match(await (await call(env, '/companies')).text(), /class="own own-full"/, 'all units: every loaded unit');

  assert.match(await (await call(env, '/radar')).text(), /<section class="own own-band"[\s\S]*<div class="v2-ov__top">/, 'a band on the overview');
  const ed = (await call(env, '/radar/edition/latest', { redirect: 'manual' })).headers.get('location');
  assert.match(await (await call(env, ed)).text(), /Where we stand as this edition lands, Mobility/);
  assert.match(await (await call(env, '/margins?bu=automotive')).text(), /class="own own-q"/);
  assert.match(await (await call(env, '/markets')).text(), /Our own price and raw material, Mobility/);
  assert.match(await (await call(env, '/alerts')).text(), /signals? in our own figures/);
  const kordsa = await (await call(env, '/companies/kordsa')).text();
  assert.match(kordsa, /class="own own-co"[\s\S]*Against our own numbers, Mobility/);
  assert.doesNotMatch(await (await call(env, '/companies/inditex')).text(), /class="own /, 'a Lifestyle company is not set against Mobility figures');
  const cmp = await (await call(env, '/companies/compare?c=kordsa')).text();
  assert.match(cmp, /Our own numbers, Mobility \(internal key data, Q3 2026\)[\s\S]*Competitive position/);
  // One unit chosen in our column: the column, the published figures and our own rows are that unit's only.
  assert.match(cmp, /class="cmp-pick"[\s\S]*href="\/companies\/compare\?c=kordsa&amp;bu=automotive"/);
  const one = await (await call(env, '/companies/compare?c=kordsa&bu=automotive')).text();
  assert.match(one, /<span class="cmp-name">Indorama Ventures Mobility<\/span>/);
  assert.match(one, /class="on" aria-current="true">Mobility</);
  assert.match(one, /Our own numbers, Mobility \(internal key data/);
  assert.doesNotMatch(one, /Our own numbers, Fibers/);
  assert.doesNotMatch(one, />By unit</);
  assert.match(one, /name="bu" value="automotive"/, 'adding a company keeps the unit');
  assert.doesNotMatch(await (await call(env, '/companies/compare?c=kordsa&bu=lifestyle')).text(), /Our own numbers, Mobility/, 'another unit never shows Mobility figures');

  // Ask the radar gets the figures as facts.
  let seen = '';
  const ai = { ...env, AI: { run: async (_m, o) => { seen = o.messages.at(-1).content; return { response: '**Answer.**' }; } } };
  const ask = await call(ai, '/api/ask', { method: 'POST', headers: { origin: B, 'content-type': 'application/json' }, body: JSON.stringify({ q: 'How did our Mobility margin move against peers?' }) });
  assert.equal(ask.status, 200);
  assert.match(seen, /Our own Mobility unit, internal key data/);
  assert.equal((await ask.json()).sources[0].title, 'Our numbers');

  // Without the site password the figures are neither shown nor loadable.
  const open = { ...env, ADMIN_PASSWORD: '' };
  assert.doesNotMatch(await (await anon(open, '/companies?tab=numbers')).text(), /class="own /);
  const refused = await anon(open, '/admin/own/save', { method: 'POST', headers: { origin: B, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ action: 'load', paste: SHEET }) });
  assert.match(decodeURIComponent(refused.headers.get('location')), /Set the site password first/);

  r = await post({ action: 'delete', unit: 'automotive' });
  assert.match(decodeURIComponent(r.headers.get('location')), /Mobility figures removed/);
  assert.doesNotMatch(await (await call(env, '/companies?tab=numbers')).text(), /class="own /);
});

test('own: an .xlsx file is read without a library', async () => {
  const { readXlsx } = await import('../worker/own/parse.js');
  // A stored (uncompressed) zip with one worksheet and its shared strings, built here.
  const enc = new TextEncoder();
  const files = [
    ['xl/sharedStrings.xml', '<sst><si><t>Lifestyle - Key Data</t></si><si><t>Metric</t></si><si><t>Unit</t></si><si><t>2025A</t></si><si><t>2026E</t></si><si><r><t>Sales </t></r><r><t>volume</t></r></si><si><t>kt</t></si></sst>'],
    ['xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="s"><v>2</v></c><c r="C2" t="s"><v>3</v></c><c r="D2" t="s"><v>4</v></c></row><row r="3"><c r="A3" t="s"><v>5</v></c><c r="B3" t="s"><v>6</v></c><c r="C3"><v>12.5</v></c><c r="D3"><v>13</v></c></row></sheetData></worksheet>'],
  ];
  const parts = [], central = []; let off = 0;
  const le = (n, b) => { const a = new Uint8Array(b); for (let i = 0; i < b; i++) a[i] = (n >>> (8 * i)) & 255; return a; };
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text);
    const local = [le(0x04034b50, 4), le(20, 2), le(0, 2), le(0, 2), le(0, 4), le(0, 4), le(d.length, 4), le(d.length, 4), le(n.length, 2), le(0, 2), n, d];
    central.push([le(0x02014b50, 4), le(20, 2), le(20, 2), le(0, 2), le(0, 2), le(0, 4), le(0, 4), le(d.length, 4), le(d.length, 4), le(n.length, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(off, 4), n]);
    parts.push(...local); off += local.reduce((s, x) => s + x.length, 0);
  }
  const cd = central.flat(), cdLen = cd.reduce((s, x) => s + x.length, 0);
  const all = [...parts, ...cd, le(0x06054b50, 4), le(0, 2), le(0, 2), le(files.length, 2), le(files.length, 2), le(cdLen, 4), le(off, 4), le(0, 2)];
  const buf = new Uint8Array(all.reduce((s, x) => s + x.length, 0)); let o = 0; for (const x of all) { buf.set(x, o); o += x.length; }
  const t = await readXlsx(buf.buffer);
  assert.equal(t.unit, 'lifestyle');
  assert.deepEqual(t.metrics, [{ key: 'sales_volume', label: 'Sales volume', sub: false, munit: 'kt', values: { 2025: 12.5, 2026: 13 } }]);
});

test('outlook: the lead of each paragraph of a reading is bold', () => {
  assert.equal(leadBold('<p>Customers: Western tyre makers are not growing.</p><p>Competitors tell a different story.</p><p>For 2027 this points to flat volumes.</p><p>Numbers to watch: Michelin.</p><p>Nothing special here.</p>'),
    '<p><strong>Customers:</strong> Western tyre makers are not growing.</p><p><strong>Competitors</strong> tell a different story.</p><p><strong>For 2027</strong> this points to flat volumes.</p><p><strong>Numbers to watch:</strong> Michelin.</p><p>Nothing special here.</p>');
});

test('own: two sheets of one unit combine (tonnes and US$m add, per-tonne figures are weighted); sheet names give the unit', async () => {
  const { combine, unitOf } = await import('../worker/own/parse.js');
  assert.deepEqual(['MO', 'LS', 'NWF', 'NW', 'Conso', 'Notes'].map(unitOf), ['automotive', 'lifestyle', 'nonwovens', 'nonwovens', 'fibers', '']);
  const sheet = (name, prod, sold, price, cost, ebitda) => ({ ...readPaste(['Metric\tUnit\t2025A\t2026E', `Production\tkt\t${prod}\t${prod}`, `Sales volume\tkt\t${sold}\t${sold}`, `EXW selling price\t$/t\t${price}\t${price}`, `Variable cost (VC)\t$/t\t${cost}\t${cost}`, `Reported EBITDA\tUS$M\t${ebitda}\t${ebitda}`].join('\n')), sheet: name, unit: 'nonwovens' });
  const t = combine([sheet('NWF', 30, 20, 1000, 100, 5), sheet('NW', 10, 20, 2000, 300, 7)]);
  const v = (k) => t.metrics.find((m) => m.key === k).values['2025'];
  assert.equal(v('production'), 40);
  assert.equal(v('ebitda'), 12);
  assert.equal(v('price'), 1500, 'the selling price is weighted by tonnes sold');
  assert.equal(v('variable_cost'), 150, 'costs per tonne are weighted by tonnes produced');
  assert.equal(t.title, 'NWF + NW');
});

test('own: with the Fibers total loaded, the all-units pages show it and the units side by side; the third unit reads Hygiene', async () => {
  const env = await seeded();
  forgetOwn(); forgetWorkspace();
  const t = readPaste(SHEET);
  for (const u of ['automotive', 'nonwovens', 'fibers']) await saveSet(env.DB, u, t, 'test');
  const all = await (await call(env, '/companies?tab=numbers')).text();
  assert.match(all, /Our own key data, Fibers, all units/);
  assert.equal(all.match(/class="own own-full"/g).length, 1, 'one full panel: the total');
  assert.match(all, /class="own own-units"[\s\S]*Fibers total/);
  assert.match(all, /Our own estimate behind this outlook, Mobility[\s\S]*Our own estimate behind this outlook, Hygiene/);
  const nw = await (await call(env, '/companies?tab=numbers&bu=nonwovens')).text();
  assert.match(nw, /Our own key data, Hygiene/);
  assert.doesNotMatch(nw, /own-units/);
  assert.match(await (await call(env, '/radar')).text(), /Our numbers, Fibers, Q3 2026/);
  assert.match(await (await call(env, '/admin/own')).text(), /<b>Hygiene<\/b>[\s\S]*<b>Fibers<\/b>/);
  for (const u of ['automotive', 'nonwovens', 'fibers']) await (await import('../worker/own/db.js')).deleteSet(env.DB, u);
});

test('units: the third unit is called Hygiene, tag HYG, on every page; its address keeps the slug nonwovens', async () => {
  const env = await seeded();
  for (const p of ['/radar', '/radar?bu=nonwovens', '/companies?bu=nonwovens', '/markets', '/alerts']) {
    const html = await (await call(env, p)).text();
    assert.match(html, /href="[^"]*bu=nonwovens[^"]*"[^>]*><b>HYG<\/b><span class="v2-lng">Hygiene<\/span>/, `${p}: the unit switch`);
    assert.doesNotMatch(html, /<b>NW<\/b>|>Nonwovens and hygiene</, `${p}: no old unit name`);
  }
});
