// Prompt versions (kit radar-prompts.js): drafts do not change what agents use, a tested agent's draft must pass the
// performance test before it is used, any version can be restored, and every step is logged. No test reaches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import site from '../worker/index.js';
import { PROMPTS } from '../worker/radar/profile.js';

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
const auth = { authorization: `Basic ${btoa('admin:pw')}`, origin: B };
const call = (env, path, init = {}) => site.fetch(new Request(B + path, { ...init, headers: { ...auth, ...(init.headers ?? {}) } }), env, { waitUntil: () => {} });
const post = (env, path, fields) => call(env, path, { method: 'POST', body: new URLSearchParams(fields), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
const msgOf = (r) => decodeURIComponent(new URL(r.headers.get('location'), B).searchParams.get('msg') ?? '');

test('prompts: draft, test on past articles, put in use, restore; figures by version and the change log', async () => {
  let asked = '';
  const env = { DB: d1(), ADMIN_PASSWORD: 'pw', AI: { run: async (_m, o) => {
    asked = o.messages[0].content;
    return { response: JSON.stringify({ keep: true, signal: 'Tyre cord capacity moves to Asia', evidence: [{ quote: 'a new tyre cord line in Thailand next year' }], confidence: 'medium', group: 'competition', trend: 'new' }), usage: { prompt_tokens: 900, completion_tokens: 200 } };
  } } };
  // Open the admin once so the tables exist, then store two analysed articles and one correction.
  assert.equal((await call(env, '/admin/radar/prompts?role=analyst')).status, 200);
  const raw = env.DB.raw;
  raw.exec(`INSERT INTO radar_items (id, url, url_key, title, snippet, status, excerpt, analysis_json) VALUES
    (1, 'https://x.example/1', 'x1', 'Kordsa adds a tyre cord line', 'Kordsa will add a new tyre cord line in Thailand next year.', 'kept', 'Kordsa will add a new tyre cord line in Thailand next year, its chief executive said.', '{"keep":true,"signal":"old"}'),
    (2, 'https://x.example/2', 'x2', 'A trade fair opens', 'The fair opens.', 'dropped', NULL, '{"keep":false,"signal":"none"}')`);
  raw.exec(`INSERT INTO radar_feedback (role, verdict, note, item_id) VALUES ('analyst', 'wrong', 'Should have been dropped', 2)`);
  raw.exec(`INSERT INTO radar_calls (role, model, prompt_version, item_id, neurons, ms, ok) VALUES ('analyst', '@cf/x', 0, 1, 120, 2000, 1), ('analyst', '@cf/x', 0, 2, 100, 1800, 1), ('test:analyst', '@cf/x', 0, 2, 50, 100, 1)`);

  // A draft is saved but not used.
  const text = `${PROMPTS.analyst}\n\nNew rule: a trade fair is never a signal.`;
  let r = await post(env, '/admin/radar/prompts/save', { role: 'analyst', do: 'draft', text, note: 'Drop trade fairs', based_on: '0' });
  assert.match(msgOf(r), /Saved as draft v1/);
  const setting = (k) => raw.prepare(`SELECT value FROM radar_settings WHERE key = ?`).get(k)?.value ?? null;
  assert.equal(setting('prompt:analyst'), null, 'the draft is not in use');
  // Saving the same text again is refused; so is the text in use.
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'analyst', do: 'draft', text })), /Draft v1 already has this text/);
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'analyst', do: 'draft', text: PROMPTS.analyst })), /already in use/);

  // Not tested yet: cannot be put in use.
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'analyst', do: 'use', v: '1' })), /Run the performance test on v1 first/);

  // The performance test runs the draft on the stored articles and compares with what was recorded.
  r = await post(env, '/admin/radar/prompts/save', { role: 'analyst', do: 'test', v: '1' });
  assert.match(msgOf(r), /Tested v1 on 2 past articles: 2 answered/);
  assert.match(asked, /a trade fair is never a signal/, 'the draft text was sent, not the one in use');
  const row = raw.prepare(`SELECT status, check_json FROM radar_prompt_history WHERE role = 'analyst' AND version = 1`).get();
  assert.equal(row.status, 'checked');
  const ck = JSON.parse(row.check_json);
  assert.equal(ck.usable, true);
  assert.equal(ck.metrics.find((m) => m.label === 'Same decision as recorded').after, '50%');
  assert.equal(ck.metrics.find((m) => m.label === 'Agrees with your corrections').after, '1 of 1', 'flipping a call the editor marked wrong agrees with the correction');
  assert.equal(raw.prepare(`SELECT COUNT(*) AS c FROM radar_calls WHERE role = 'test:analyst' AND prompt_version = 1`).get().c, 2, 'test calls are logged under test: with the draft version');
  assert.equal(raw.prepare(`SELECT status FROM radar_items WHERE id = 2`).get().status, 'dropped', 'the test changes nothing on the radar');

  // The agent page: versions, check against the version in use, compare, figures by version (test calls left out), change log.
  const page = await (await call(env, '/admin/radar/agents?agent=analyst&v=1&mode=diff')).text();
  assert.match(page, /built-in \(in use, as recorded\)<\/th><th>v1 \(this draft\)/);
  assert.match(page, /<div class="add"><span>\+<\/span>New rule: a trade fair is never a signal\.<\/div>/);
  assert.match(page, /Consumption by version/);
  assert.match(page, /<b>2<\/b> calls<\/span><span><b>220<\/b> neurons/, 'test calls are left out of the figures');
  assert.match(page, /Use this version/);
  assert.match(page, /Change log[\s\S]*tested/);
  // The old address opens the same page.
  assert.match(await (await call(env, '/admin/radar/prompts?role=analyst&v=1')).text(), /Check on past articles|Check again/);

  // Test on a sample: the version in use and the draft on one input, side by side.
  r = await post(env, '/admin/radar/prompts/save', { role: 'analyst', do: 'sample', v: '1', input: 'SOURCE: Test (news)\nTITLE: Kordsa adds a tyre cord line in Thailand' });
  const loc = new URL(r.headers.get('location'), B);
  assert.ok(Number(loc.searchParams.get('sa')) > 0 && Number(loc.searchParams.get('sb')) > 0, loc.href);
  const sides = await (await call(env, loc.pathname + loc.search)).text();
  assert.match(sides, /class="ff-sides"/);
  assert.match(sides, /built-in \(in use\)[\s\S]*v1 \(this version\)/);
  assert.equal(raw.prepare(`SELECT value FROM radar_settings WHERE key = 'sample_input:analyst'`).get().value.slice(0, 18), 'SOURCE: Test (news');

  // Put in use: the setting holds the text, the next call records v1.
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'analyst', do: 'use', v: '1' })), /v1 is in use now \(was v0\)/);
  assert.equal(setting('prompt:analyst'), text);
  assert.equal(setting('prompt_v:analyst'), '1');

  // Restore the built-in text in one click; v1 can come back the same way.
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'analyst', do: 'use', v: '0' })), /v0 is in use now \(was v1\)/);
  assert.equal(setting('prompt:analyst'), null);
  assert.equal(raw.prepare(`SELECT status FROM radar_prompt_history WHERE role = 'analyst' AND version = 1`).get().status, 'retired');
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'analyst', do: 'use', v: '1' })), /v1 is in use now/);
  const kinds = raw.prepare(`SELECT kind FROM radar_prompt_changes WHERE role = 'analyst' ORDER BY id`).all().map((x) => x.kind);
  assert.deepEqual(kinds, ['test', 'tested', 'restore', 'restore']);
});

test('prompts: an agent with no stored inputs needs a reason; drafts can be discarded; the Agents page counts drafts', async () => {
  const env = { DB: d1(), ADMIN_PASSWORD: 'pw' };
  await call(env, '/admin/radar/prompts?role=strategist');
  const raw = env.DB.raw;
  const text = `${PROMPTS.strategist}\n\nKeep the view under 200 words.`;
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'strategist', do: 'draft', text })), /Saved as draft v1/);
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'strategist', do: 'test', v: '1' })), /no stored inputs/);
  const agents = await (await call(env, '/admin/radar/agents')).text();
  assert.match(agents, /class="ff-chip t-warn" href="\/admin\/radar\/agents\?agent=strategist"/, 'a lane shows the draft waiting');
  assert.match(agents, /Drafts waiting<\/span><b>1<\/b>/);
  assert.match(agents, /<span class="pill warn">1 draft<\/span>/);
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'strategist', do: 'use', v: '1', reason: 'short' })), /Write a short reason/);
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'strategist', do: 'use', v: '1', reason: 'Editions ran too long last month' })), /v1 is in use now/);
  assert.equal(raw.prepare(`SELECT kind FROM radar_prompt_changes WHERE role = 'strategist'`).get().kind, 'unchecked');
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'strategist', do: 'draft', text: `${text} Name one number.` })), /draft v2/);
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'strategist', do: 'discard', v: '2' })), /Draft v2 discarded/);
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'strategist', do: 'discard', v: '1' })), /Only a draft/);
});

test('prompts: the Economic analysis agents are versioned on the same agent pages; no Prompts item in the menu', async () => {
  const env = { DB: d1(), ADMIN_PASSWORD: 'pw', AI: { run: async () => ({ response: JSON.stringify({ insights: [{ title: 'Asian capacity grows', text: 'Two competitors add lines.', unit: '', companies: ['a', 'b'] }] }), usage: { prompt_tokens: 500, completion_tokens: 120 } }) } };
  let html = await (await call(env, '/admin/radar/agents')).text();
  assert.doesNotMatch(html, /href="\/admin\/radar\/prompts"/);
  assert.match(html, />Agents and prompts</);
  for (const id of ['co-profile', 'co-insights', 'co-results', 'companies', 'claude-task']) assert.match(html, new RegExp(`href="/admin/radar/agents\\?agent=${id}"`), id);
  html = await (await call(env, '/admin/radar/agents?agent=co-insights')).text();
  assert.match(html, /What it adds up to|Insights writer/);
  assert.match(html, /Save as draft/);
  assert.match(html, /Test on a sample/);
  // Draft, then the version in use and the draft side by side on one input.
  const back = '/admin/radar/agents?agent=co-insights';
  let r = await post(env, '/admin/radar/prompts/save', { role: 'co:insights', do: 'draft', text: 'Write 6 insights from the moves and profiles, each with two companies and a figure.', back });
  assert.match(new URL(r.headers.get('location'), B).pathname + new URL(r.headers.get('location'), B).search, /agent=co-insights&v=1/);
  r = await post(env, '/admin/radar/prompts/save', { role: 'co:insights', do: 'sample', v: '1', input: 'Company profiles: A grows, B retrenches. Key moves: A adds a line.', back });
  const loc = new URL(r.headers.get('location'), B);
  assert.ok(loc.searchParams.get('sa') && loc.searchParams.get('sb'), 'two sides');
  html = await (await call(env, loc.pathname + loc.search)).text();
  assert.match(html, /built-in \(in use\)/);
  assert.match(html, /v1 \(this version\)/);
  assert.equal(env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM radar_calls WHERE role = 'test:co-insights'`).get().n, 2);
  // Untested: a reason is needed, then it is the prompt in force.
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'co:insights', do: 'use', v: '1', back })), /Write a short reason/);
  assert.match(msgOf(await post(env, '/admin/radar/prompts/save', { role: 'co:insights', do: 'use', v: '1', reason: 'Insights need two companies each', back })), /v1 is in use now/);
  assert.equal(env.DB.raw.prepare(`SELECT value FROM radar_settings WHERE key = 'co_prompt_v:insights'`).get().value, '1');
  // The Claude task holds two prompts, picked with ?p=, and they cannot be tried here.
  html = await (await call(env, '/admin/radar/agents?agent=claude-task&p=co:quarter')).text();
  assert.match(html, /aria-selected="true" href="\/admin\/radar\/agents\?agent=claude-task&amp;p=co%3Aquarter"|aria-selected="true" href="\/admin\/radar\/agents\?agent=claude-task&p=co%3Aquarter"/);
  assert.match(html, /cannot be tried from here/);
  // The results agent's prompt is versioned too.
  assert.match(await (await call(env, '/admin/radar/agents?agent=co-results')).text(), /quarterly results block/);
});
