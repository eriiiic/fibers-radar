import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleLinks } from '../worker/radar/page-source.js';
import { pageFallback } from '../worker/admin-kit/radar-pipeline.js';

test('article links of a listing page: same site, headline-length text, no navigation or tag pages', () => {
  const base = 'https://www.example-news.com/news/';
  const links = [
    { href: 'https://www.example-news.com/', text: 'Home' },
    { href: 'https://www.example-news.com/news/2026/12/10/polyester-staple-fibre-prices-rise-in-asia', text: 'Polyester staple fibre prices rise in Asia as PTA climbs' },
    { href: 'https://www.example-news.com/tag/polyester/', text: 'All the polyester stories of the week here' },
    { href: 'https://other-site.com/news/some-article-about-fibres', text: 'An article on another site about fibres' },
    { href: 'https://news.example-news.com/eu-adopts-textile-epr-rules-12345', text: 'EU adopts extended producer responsibility for textiles' },
    { href: 'https://www.example-news.com/news/2026/12/10/polyester-staple-fibre-prices-rise-in-asia#comments', text: 'Polyester staple fibre prices rise in Asia as PTA climbs' },
    { href: 'https://www.example-news.com/subscribe', text: 'Subscribe to our newsletter for daily news' },
  ];
  const out = articleLinks(links, base);
  assert.deepEqual(out.map((i) => i.url), [
    'https://www.example-news.com/news/2026/12/10/polyester-staple-fibre-prices-rise-in-asia',
    'https://news.example-news.com/eu-adopts-textile-epr-rules-12345',
  ]);
  assert.equal(out[0].published, '2026-12-10 00:00:00');
  assert.equal(out[1].published, null);
});

test('a source falls back to its page on "not a feed", refusals and server errors, not on a feed that is gone', () => {
  for (const e of ['Not an RSS or Atom feed', 'HTTP 403', 'HTTP 503', 'Error: Too many redirects']) assert.ok(pageFallback(e), e);
  for (const e of ['HTTP 404', 'HTTP 410', 'Address not allowed: x']) assert.ok(!pageFallback(e), e);
});

test('menu links to sections are not articles', () => {
  const out = articleLinks([
    { href: 'https://cms.law/en/int/expertise/funds-investment', text: 'Funds & Investment Management' },
    { href: 'https://www.argusmedia.com/en/commodities/sulphur-and-sulphuric-acid', text: 'Sulphur and sulphuric acid' },
    { href: 'https://www.chemanalyst.com/NewsAndDeals/NewsDetails/japans-bpa-import-duties-reshape-polycarbonate-feedstock-45885', text: "Japan's BPA import duties reshape polycarbonate feedstock" },
  ], 'https://www.chemanalyst.com/NewsAndDeals/NewsHome');
  assert.equal(out.length, 1);
});
