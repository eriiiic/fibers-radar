import { test } from 'node:test';
import assert from 'node:assert/strict';
import { excerpt, fromInvestorPage, NOT_RESULTS } from '../worker/companies/results-agent.js';
import { htmlText, looksEmpty, periodWords, readPage, releaseLinks } from '../worker/companies/page-reader.js';

const RESULT_WORDS = /\b(results?|quarter|quarterly|Q[1-4]|nine[- ]month|half[- ]year|interim|earnings|profit|net sales|revenue)\b/i;

test('htmlText drops scripts and keeps links', () => {
  const { text, links } = htmlText('<html><script>var x=1</script><p>Hello &amp; welcome</p><a href="/r.pdf">Q3 results</a></html>');
  assert.match(text, /Hello & welcome/);
  assert.doesNotMatch(text, /var x/);
  assert.deepEqual(links, [{ href: '/r.pdf', text: 'Q3 results' }]);
});

test('looksEmpty spots walls and shells', () => {
  assert.equal(looksEmpty('Just a moment...', 200), true);
  assert.equal(looksEmpty('x'.repeat(5000), 403), true);
  assert.equal(looksEmpty('short', 200), true);
  assert.equal(looksEmpty('word '.repeat(300), 200), false);
});

test('periodWords names Q3 and nine months', () => {
  const p = periodWords('2026-09-30');
  assert.equal(p.year, 2026);
  for (const s of ['Q3 2026', 'third quarter', '3Q 2026', 'nine months', 'September 30, 2026', '9M']) assert.match(s, p.period, s);
  assert.doesNotMatch('Q2 2026', p.period);
});

test('releaseLinks picks the release, not the call invitation or an old period', () => {
  const links = [
    { href: 'https://cdn.continental.com/x/20261104-pr-continental-q3-2026-en.pdf', text: 'Press release - pdf (172KB)' },
    { href: 'https://www.webcast-eqs.com/continental-2026-q3', text: 'Webcast of the analyst and investor conference call' },
    { href: 'https://x.com/a/2026-third-quarter-and-9-month-sales-conference-call-invitation.pdf', text: '2026 Third Quarter and 9 month Revenue results – Conference call invitation' },
    { href: 'https://x.com/a/ad-hoc-releases-financial-information-at-september-30-2026.pdf', text: 'AD HOC Releases - Financial information at September 30, 2026' },
    { href: 'https://x.com/a/financial-information-at-june-30-2026.pdf', text: 'Financial information at June 30, 2026' },
    { href: 'https://www.thracegroup.com/uploads_file/2026/11/26/p1k8.pdf', text: 'Financial Results of the nine-month period ended Sept 30, 2026' },
  ];
  const got = releaseLinks(links, '2026-09-30', RESULT_WORDS, NOT_RESULTS).map((l) => l.href);
  assert.ok(got.includes('https://cdn.continental.com/x/20261104-pr-continental-q3-2026-en.pdf'));
  assert.ok(got.some((h) => h.includes('nine') || h.includes('p1k8')));
  assert.ok(!got.some((h) => /invitation|webcast|june/.test(h)));
});

test('excerpt starts near the period', () => {
  const t = `${'menu '.repeat(400)}Financial information for the nine months ended September 30, 2026. Revenue grew.`;
  assert.match(excerpt(t, '2026-09-30').slice(0, 700), /nine months/);
});

function fakeDb(rows = {}) {
  return {
    rows,
    prepare(sql) {
      const self = this;
      let args = [];
      return {
        bind(...a) { args = a; return this; },
        async first() { return sql.includes('radar_robots') ? { rules: '[]' } : null; },
        async all() { return { results: Object.entries(self.rows).map(([key, value]) => ({ key, value })) }; },
        async run() { if (sql.includes('co_browser_used')) self.rows.co_browser_used = args[0]; return {}; },
      };
    },
  };
}

test('readPage falls back to the browser only when the plain fetch is refused, inside the allowance', async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = async () => new Response('blocked', { status: 403, headers: { 'content-type': 'text/html' } });
  try {
    const db = fakeDb({ co_browser_secs: '0' });
    const r = await readPage({ DB: db, BROWSER: {} }, 'https://example.com/ir');
    assert.equal(r.via, 'fetch');
    assert.match(r.error, /allowance/);
    const r2 = await readPage({ DB: fakeDb() }, 'https://example.com/ir');
    assert.equal(r2.via, 'fetch');
    assert.equal(r2.status, 403);
  } finally { globalThis.fetch = orig; }
});

test('fromInvestorPage reads the release link (a PDF through toMarkdown)', async () => {
  const orig = globalThis.fetch;
  const ir = `<html><body><h1>Results</h1>${'<p>Investor relations news and reports for shareholders.</p>'.repeat(20)}<a href="/q3-2026-press-release.pdf">Q3 2026 results press release</a></body></html>`;
  globalThis.fetch = async (u) => String(u).endsWith('.pdf')
    ? new Response(new Uint8Array([37, 80, 68, 70]), { status: 200, headers: { 'content-type': 'application/pdf' } })
    : new Response(ir, { status: 200, headers: { 'content-type': 'text/html' } });
  try {
    const env = { DB: fakeDb(), AI: { toMarkdown: async () => [{ format: 'markdown', data: `Third quarter 2026: revenue rose 4%. ${'Detail. '.repeat(100)}` }] } };
    const { release } = await fromInvestorPage(env, { name: 'Acme', ir_url: 'https://acme.example/ir/' }, '2026-09-30');
    assert.equal(release.url, 'https://acme.example/q3-2026-press-release.pdf');
    assert.equal(release.from, 'company');
    assert.match(release.text, /revenue rose 4%/);
  } finally { globalThis.fetch = orig; }
});
