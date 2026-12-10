# Shared admin kit

One look and one set of building blocks for every admin back office: CIO Helm, FactoryHelm, Board Tech Questions,
FIRECalculator and this dashboard. The source lives here, in `eriiiic/dashboard` `admin-kit/`. Each site keeps an
exact copy in its own repo, so Cloudflare builds need nothing extra.

**Never edit a copy in a site's repo.** Change the files here, then copy them out with `sync.mjs`. Each copy has a
`kit.json` with a hash of every file, and `check.mjs` fails the site's tests when a copied file was edited by hand.

## What is in it

| File | What it holds |
| --- | --- |
| `ui.js` | HTML helpers (`esc`, `money`, `kpi`, `card`, `tbl`, `pill`, `notice`, `pager`, `csv`, ...), the menu icons, the period and production/test switch, and `createAdmin()`, the page shell |
| `charts.js` | `barChart` (daily stacked bars), `sparkline`, `donut`, `trendChart` (interactive, drawn in the browser) |
| `auth.js` | `isAdmin` / `adminGate`: HTTP Basic, user `admin`, secret `ADMIN_PASSWORD`, compared through SHA-256 digests in constant time; `fromDashboard`: the dashboard opening the admin with `ADMIN_PROXY_SECRET`; the "not set up", "sign in" and "no database" pages |
| `radar.js` | the radar: the format of `/admin/radar.json` (`RADAR_FORMAT`, `readRadar`, `radarResponse`), the radar diagram (`radarChart`) and the radar overview (`radarSummary`); see "Radar" below |
| `radar-*.js` | the radar engine (D68): tables, feeds, agents, editions, big story, monthly bulletin; each site brings its profile (see "The engine" below) |
| `growth.js` | the growth engine's side in each site: the site profile (page types, what may be edited, money pages, author), `/admin/growth.json`, the IndexNow key file and the author's JSON-LD; see "Growth" below |
| `styles.js` | the stylesheet and the page script |
| `trend-client.js` | browser code of the trend chart |
| `index.js`, `index.d.ts` | everything in one import, with types for the TypeScript sites |
| `check.mjs`, `kit.json` | the hand-edit check and the version |

## Using it in a site

```js
import { adminGate, createAdmin, viewOf, card, kpi } from '../admin-kit/index.js';

const { page } = createAdmin({
  brand: 'FactoryHelm',
  menu: (v, o) => [
    { items: [{ path: '/admin', label: 'Overview', icon: 'overview' }, { path: '/admin/traffic', label: 'Traffic', icon: 'traffic' }] },
    { title: 'Downloads and sales', items: [
      { path: '/admin/downloads', label: 'Free downloads', icon: 'downloads' },
      { path: '/admin/orders', label: 'Orders', icon: 'orders', badge: { count: o.badges?.refunds, tone: 'warn', title: 'Refunds or disputes in the last 30 days' } },
    ] },
    // ...
  ],
});

export async function adminRoute(request, env, url) {
  const stop = await adminGate(request, env, { realm: 'FactoryHelm admin' });
  if (stop) return stop;
  const v = viewOf(url);
  return page(v, { title: 'Overview', body: card('Health', '...'), badges: { refunds: 2 } });
}
```

What stays in each site: its brand, its menu, its pages and its data. What comes from the kit: everything you see
around them.

## Look

- Colours are tokens on `:root` (ink #10233A, paper #EDF1F4, brass #8A5E0F for things that need you, muted #576879 for secondary text (4.5:1 or more on every surface), sea #11695F for money in, red #B42318 for refunds and failures, blue #1F4FD8 for links and buttons). Use the tokens (`var(--amber)`), never raw colours, so dark mode works.
- Light by default. The switch in the top bar turns on dark mode for that browser (kept in `localStorage`).
- Newsreader for titles and big figures, Schibsted Grotesk for everything else. Sentence-case labels, no shadows. Everything you can tab to shows a 2px blue focus ring.
- KPIs in a `.grid` form one ruled band.
- Every site has an Insights page (`/admin/insights`): download to purchase, weekly cohorts of new contacts, refund rate by product, the weekday and hour heatmap (`heatmap()`), and email health where the site logs email events.
- Every site has a Traffic page (`/admin/traffic`) from `trafficBody(env, url, v, { domain, worker, beacon })`: Cloudflare Web Analytics (visits, pages, referrers, countries, devices) and edge traffic, with a live setup checklist. Settings: secret `CF_API_TOKEN`, variables `CF_ACCOUNT_ID`, `CF_WEB_ANALYTICS_SITE_TAG` (recommended) and `CF_ZONE_ID` (optional).
- Every overview starts with `needsYou(items)`: one row per open item with its count, a plain sentence and the action (Answer, See orders...). With nothing open it says so.
- Setup checklists use `checkRow(tone, title, now, howTo)` in a `<ul class="checks">`: the how-to text folds behind "How to set it up" unless the line is red. Say a message shared by several sites once ("All 5 sites: ...") rather than once per site.

## Growth

The dashboard's growth engine (SEO and GEO, `docs/growth-agent/` in the dashboard) reads each site's profile at
`/admin/growth.json`. A site writes its profile once:

```js
import { growthProfile, growthResponse, indexNowKey, personLd } from '../admin-kit/index.js';

export const GROWTH = growthProfile({
  site: 'CIO Helm',
  indexNowKey: 'a-long-random-key',            // public by design: IndexNow checks https://<site>/<key>.txt
  money: ['landing', 'radar', 'pack'],         // the pages that matter most (decision C2)
  types: [                                     // first match wins: put the narrow patterns first
    { type: 'admin', match: '^/admin', edit: 'never' },
    { type: 'checkout', match: '^/(checkout|buy)', edit: 'never' },
    { type: 'radar', match: '^/radar', edit: 'title' },   // radar pages: titles only (B4)
    { type: 'article', match: '^/insights/', edit: 'content' },
    { type: 'landing', match: '^/$', edit: 'meta' },
  ],
});

// In the Worker: before the admin gate for the key file, behind it for the JSON.
const key = indexNowKey(request.url, GROWTH); if (key) return key;
if (url.pathname === '/admin/growth.json') return growthResponse(GROWTH);
// In each article's JSON-LD: author: personLd(GROWTH.author)
```

Pricing, legal, checkout and admin pages are always `never`, whatever the profile says (decision B4).

## Radar

A site's strategic radar (first built on Board Tech Questions, decisions D50 to D52 there): sources read every day,
Workers AI agents that triage, analyse and challenge each item, and one weekly edition (trends in rings and segments,
a weekly view, a big story when one deserves it) that waits for the owner's approval in the site's own `/admin/radar`.

- Every site with a radar answers `GET /admin/radar.json` with `radarResponse({...})` in the format of `RADAR_FORMAT`
  (version 1): switches, rings and segments, AI use against the site's daily cap, sources, the 7-day funnel, the
  last run, the latest edition, the live trends with strength and momentum, and its open items (`needs`). Paths are
  the site's own (`/admin/radar/...`). The same open items also go into `/admin/status.json` so the dashboard
  overview lists them.
- The dashboard's Radar page (`/radar`) reads every site's answer: all sites combined (AI use against the free
  allowance of the Cloudflare account, editions waiting, one row per site, every trend across sites) and one tab
  per site (`radarSummary`). Approving, editing prompts or sources happens in the site's admin, opened inside the
  dashboard.
- Run progress: a site answers `GET /admin/radar/progress` (format in `radar.js`) and `radar.json` carries `running`
  while a run is going. `radarProgress()` with `RADAR_PROGRESS_HEAD` is the live panel (steps bar, model calls,
  time); it works on the site and inside the dashboard. `radarSummary` has a Run card with it ("Running now" or
  "Not running"); a site page with its own Run card passes `run: false` and uses `radarRunState(d)` + `radarProgress()`.
  The panel queues a Run pressed while another run is going (it starts when that one ends), and shows Stop this run /
  Clear stuck run / Clear the lock, which post to `POST /admin/radar/stop` (close the open run, free the lock). With no
  open run, the progress feed carries `lockUntil` when the lock is held anyway.
- Workers AI gives 10,000 neurons a day free per Cloudflare account, shared by every site on it (`FREE_NEURONS`):
  keep the sites' daily caps within that total. The dashboard warns when they add up to more.
- Menu: `Radar` at `/admin/radar` with the `radar` icon; Editions, Trends, Signals, Sources, Prompts and models,
  Radar settings under it.

### The engine (D68)

The radar engine lives here, one module per part, each with types for the TypeScript sites (`radar-*.d.ts`,
`radar-types.d.ts`):

| File | What it does |
| --- | --- |
| `radar-db.js` | D1 tables (created on first use), settings, prompts and their history, the run lock |
| `radar-ai.js` | Workers AI calls with a schema, model fallbacks, the daily cap and the cost check before each call |
| `radar-feeds.js` | reading feeds and articles politely (robots.txt, safe addresses), moved-feed discovery, plain error words |
| `radar-pipeline.js` | a run: tidy, the weekly edition, collect, scout, analyse; publish, withdraw, the style checks |
| `radar-story.js` | the big story of the week (detection, desk editor, deep analyst, review) |
| `radar-monthly.js` | the monthly strategic bulletin |
| `radar-momentum.js`, `radar-confidence.js` | trend strength and momentum, the stability rules; confidence by rule |
| `radar-librarian.js` | the monthly source refresh |
| `radar-editorial.js` | edition versions and diffs, the editor's corrections given back to the agents |
| `radar-prompts.js` | prompt versions (draft, tested, in use, used before), the performance test on past articles (scout, analyst, challenger, charter), figures by version, the change log; `registerPrompts` lets a site version its own agents' prompts the same way (shown on the agent's page through `promptRoles`) |
| `radar-admin.js` | the radar admin pages (`/admin/radar/...`): overview and Run card, editions, trends, signals, sources, prompts, settings, runs, big story, monthly bulletin, `radar.json` and the open items |
| `radar-public.js` | the public `/radar` pages' shared parts: routes (home, trend, weekly edition, monthly bulletin, RSS, sitemap) and when a page may be shown, the data, the charts (radar diagram, weight, coverage), filling the site's shell, the menu switch cache |

What makes a radar one site's is its **profile**: the engine imports `../radar/profile.js` (next to the kit folder:
`worker/radar/profile.js` or `src/radar/profile.js`). It exports `ROLES`, `ROLE_INFO`, `GROUPS`, `RINGS`, `CHARTER`,
`PROMPTS`, `MODELS`, `SETTINGS`, `SETTING_DEFAULTS`, `USER_AGENT`, `RADAR_PACKS`, `PACK_SLUGS`, `packTitle`,
`packHref`, `SOURCES` (the seed list) and `SITE`: the site's host and robots agent name, its field names (`fields.why`,
`fields.implication`, `fields.lens`, each `{ ask, keep }`: what the model writes and what is stored), the big story's
lens areas, the default group, the noise and banned-word patterns, the advice check, the packs wording, whether the
technology test applies, the monthly bulletin's labels and the baseline edition's instructions. Optionally it exports
`readSourcePage(env, source)` -> `{ ok, items, error }`: collect then reads a source whose feed is not a feed, refuses
us (401/403/429) or fails on the server as a web page (Fibers Radar: links of the news listing, plain fetch then
Cloudflare Browser Run). Usually it is a few re-exports, for example:

```js
export * from './defaults.ts';
export * from './packs.ts';
export { default as SOURCES } from './sources.json' with { type: 'json' };
```

The site's own `worker/radar/<part>.ts` files may stay as one-line re-exports of the kit module, so older imports keep
working.

The admin pages take their words from `SITE.admin` (`site`, `name`, `publicUrl`, the labels `why`, `implication`,
`lens`, `questions`, `packs`, `packsHint`, `sourceLens`, the examples `storyExample`, `sourceLensExample`,
`feedbackExample`, the big story's `deskAngle` and `lensFallback`) and their page shell from the site. The site's
`admin/radar.ts` is a few lines:

Schedule (D70): `radar-db.js` adds `SCHEDULE_SETTINGS` (`edition_cadence`, `edition_week`, `work_days`, `work_every_hours`, `scout_calls_per_run`) to every site's settings, and `isEditionDay`, `workDue`, `nextEditionAt`. A Cron run scouts and analyses only when `workDue`; it collects every time.

```js
import { page } from './ui.ts';
import { useRadarAdmin } from '../admin-kit/radar-admin.js';
useRadarAdmin({ page, tabs: true, afterToggle: (key) => {} }); // afterToggle: optional, after a switch changes
export * from '../admin-kit/radar-admin.js';
```

With `tabs: true` every radar page starts with a tab strip (Overview, Editions, Trends, Signals, Sources, Prompts and
models, Settings), so the site's menu holds one entry: `radarMenuItem({ count: b.radar, tone: 'info', title: '...' })`.

The site routes the paths it uses (`/admin/radar/stop`, `/admin/radar/monthly` only where the bulletin is on, ...).
The public pages: the site writes its pages in its own words and layout (`radarHome`, `trendPage`, `editionPage`,
`homeBand`, in `radar/public.ts`) with the kit's helpers, and gets its routes from
`createRadarRoute({ home, trend, edition, monthly? })`. `SITE.public` gives its addresses and the diagram: `origin`
(CIO Helm: `https://__ORIGIN__`), `shellPath`, `slash` (addresses end with a slash), `name`, `publisher`,
`feedDescription`, optional `titleSuffix`, `indexMeta`, `keyHidden`, `compactDays`, and `svg` (`viewBox`, `dot`,
`labelR`, `drop`, `labels`, `ringCase`, `aria`).

## Standard menu

Use these names and icons so the same word means the same page everywhere (a site leaves out what it does not have):

| Group | Label | Path | Icon |
| --- | --- | --- | --- |
| | Overview | `/admin` | `overview` |
| | Traffic | `/admin/traffic` | `traffic` |
| | Insights | `/admin/insights` | `funnel` |
| | Radar (sites with a radar) | `/admin/radar` | `radar` |
| Downloads and sales | Free downloads | `/admin/downloads` | `downloads` |
| Downloads and sales | Orders | `/admin/orders` | `orders` |
| Audience | Contacts | `/admin/contacts` | `contacts` |
| Audience | Leads | `/admin/leads` | `leads` |
| Audience | Enquiries | `/admin/enquiries` | `inbox` |
| Audience | Emails (delivery log) | `/admin/emails` | `email` |
| Audience | Campaigns (sending news) | `/admin/campaigns` | `campaign` |
| Store | Products | `/admin/products` | `products` |
| Store | Promo codes | `/admin/promotions` | `promo` |
| Store | Store setup | `/admin/store` | `payments` |
| Assessments | One page per assessment (CIO Helm: AI Readiness, Digital Maturity) | `/admin/<assessment>` | `ai`, `digital` or `assessment` |
| System | Settings and data | `/admin/settings` | `settings` |

## Changing the kit

1. Edit the files here and run the dashboard tests (`npm test`): they check the kit and its `kit.json`.
2. Run `node admin-kit/sync.mjs` to refresh `kit.json`, and commit.
3. Copy it into each site with `node admin-kit/sync.mjs ../AI_MFG/worker/admin-kit ../boardtechquestions/worker/admin-kit ...`
   and open one pull request per site.

## AI agents

`agents.js` (no site profile, so the dashboard uses it too) holds the model catalogue (`MODEL_CATALOG`: free Workers AI,
Claude plan through Claude Code, paid API shown with its price and never selectable), the `AGENTS_FORMAT` JSON reader and
the drawings: `agentMap` (workflow lanes, author and checker pairs, nodes tinted by tier), `weekGrid`, `modelPicker`,
`jobsTable`, `catalogueTable`.

`radar-agents.js` is the site side: `/admin/radar/agents` (page), `/admin/radar/agents.json` (read by the dashboard's
`/agents`) and `POST /admin/radar/agents/models` (saves `models:<role>`, or the `key` of a site agent). A site describes
its runner and extra agents through `useRadarAdmin({ agents: { runner, runnerText, cron, work, extra } })`;
`growthAgents()` adds the growth task for repos that have it. Route the three paths next to the other radar pages.

## Activity and How it works

Two more radar pages, routed by each site like the others and re-exported by `radar-admin.js`:

- `radar-activity.js`: `/admin/radar/activity` (`activityPage`) and `POST /admin/radar/activity/run` (`activityRun`, field
  `job`). Every job with its schedule, state and last run, Run now on each, Run all for the jobs marked `inAll`. Runs are
  kept in `activity_runs`; a site's Cron can add what it did with `recordTick(db, [[job, status, summary]])`.
  `activityFailed(db)` counts the last day's failures for a menu badge. A site adds jobs with
  `useRadarAdmin({ activity: { jobs, schedule, running } })`.
- `radar-guide.js`: `/admin/radar/guide` (`guidePage`): the system map, the edition loop drawn as a ring from the live
  schedule, who checks whom, the routine, the agents, the week, and where to find each page. A site adds its own rows,
  loop steps, loops, checks and routine with `useRadarAdmin({ guide: { ... } })` (keys at the top of the file). A step
  that is checked carries `check: { t, s, kind }` and is drawn as two boxes side by side, the doer then its checker.
  `guideParts(env, { links: false, words })` gives the same parts as HTML for a site's own public version of the page.

With `tabs: true` the radar's tab strip shows two groups: the regular work (Overview, Editions, Trends, Signals, Activity)
and "Setup and tuning" (Sources, Agents and prompts, Settings, How it works).
