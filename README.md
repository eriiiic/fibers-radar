# Fibers Radar

Fibers Radar is an internal strategy tool for the Fibers business of Indorama Ventures: polyester and polyolefin
fibres, yarns and nonwovens for three business units, Mobility, Lifestyle, and Nonwovens and hygiene. It has two parts.

1. **The radar** (`/radar`). A team of AI agents reads trade press, regulators and company news every half hour. It
   throws out the noise, argues over what is left, and keeps the signals that point to lasting shifts. Once per
   edition it turns those signals into a radar of trends in three rings (Act now, Prepare, Watch) and five areas (raw
   materials, end markets, competitors, regulation and trade, sustainability and technology). A person approves
   each edition before it is published.
2. **The landscape** (`/companies`). The customers and competitors of the business, read through their annual and
   quarterly reports. It includes a positioning matrix, strategic profiles with a SWOT, key moves (capacity, closures,
   exits, deals), insights, an 18-month market outlook per business unit, and a side-by-side comparison. A monthly
   job links it to the radar.

Everything comes from public sources. There is no store, no sign-up, no payment and no email. The site is never
indexed by search engines.

This README is written for someone who wants to understand the system, reuse it for another business or industry, or
move it off Cloudflare.

---

## Contents

- [At a glance](#at-a-glance)
- [Repository layout](#repository-layout)
- [Run it locally](#run-it-locally)
- [Deploy on Cloudflare](#deploy-on-cloudflare)
- [Pages and routes](#pages-and-routes)
- [Two front ends](#two-front-ends)
- [How the radar works](#how-the-radar-works)
- [How the landscape works](#how-the-landscape-works)
- [Data model](#data-model)
- [Seeds: content shipped with the code](#seeds-content-shipped-with-the-code)
- [Settings, prompts and models](#settings-prompts-and-models)
- [Access and security](#access-and-security)
- [Reuse it for another business](#reuse-it-for-another-business)
- [Host it on another stack](#host-it-on-another-stack)
- [Tests](#tests)
- [The shared admin kit](#the-shared-admin-kit)
- [Data rules for this instance](#data-rules-for-this-instance)

---

## At a glance

| Piece | What it is | Cloudflare product | Portable equivalent |
| --- | --- | --- | --- |
| Web server | One ES-module handler: `fetch(request, env, ctx)` | Workers | Any runtime with Web `Request`/`Response` (Node 22+, Deno, Bun) |
| Scheduler | `scheduled()` runs one small pipeline step every 30 minutes | Cron Triggers (`8,38 * * * *`) | cron, systemd timer, Kubernetes CronJob, a `setInterval` |
| Database | SQLite, about 25 tables, created on first use | D1 (binding `DB`) | SQLite (`node:sqlite`, `better-sqlite3`, libSQL/Turso) |
| AI | Chat completions that return JSON against a schema | Workers AI (binding `AI`) | Any OpenAI-compatible endpoint (OpenAI, Azure, Ollama, vLLM, Groq...) |
| Static files | The page shell, stylesheet, browser script, 404 page | Workers static assets (binding `ASSETS`) | Any static file server, or read from disk |

- There is no build step and no framework. The server code is plain JavaScript (ES modules). The only browser
  script is `public/companies-dash.js`, which has no dependencies.
- The only npm dependency is `wrangler`, which is the Cloudflare CLI and is only needed for Cloudflare.
- Node 22.12 or later is needed. The code uses JSON import attributes (`import x from './a.json' with { type: 'json' }`),
  and the tests use `node:sqlite`.

---

## Repository layout

```
worker/
  index.js                 entry point: routing, security headers, the Cron handler
  seed.js                  applies the content shipped in worker/seed/ once, in small steps
  seed/                    radar editions written by Claude, stored as SQL statements (see "Seeds")
  radar/                   what makes this radar this one
    defaults.js            charter, agent prompts, areas, rings, lenses, models, settings, SITE profile
    packs.js               the three business units (the engine calls these "packs")
    sources.json           the starting reading list (RSS/Atom feeds)
    profile.js             re-exports the above for the engine
    public.js              the public radar pages, in this site's words
  companies/               the landscape (customers and competitors), site code
    db.js                  companies, reports, readings, outlooks; seeds the lists
    strategy.js            profiles, scores, SWOT, key moves, insights, own profile
    analysis.js            the AI analysis run and the proposals queue
    analysis-admin.js      its admin pages
    refresh.js             the monthly link between radar and landscape
    public.js              the /companies pages (workspace, readings, company page)
    compare.js             /companies/compare
    admin.js               /admin/companies pages and forms
    *.json                 researched content, loaded once (see "Seeds")
  v2/                      the new front end (the default; see "Two front ends")
    mode.js                which front end a request gets: admin setting, ?ui= preview, cookie
    shell.js               the frame: menu column, top bar (unit switch, search, alerts bell, theme)
    data.js                one cached read of companies, moves, results and trends for the pages below
    overview.js            the one-screen overview at /radar
    alerts.js, calendar.js the alert rules and the results calendar
    pages.js               /alerts, /results and the search index
    ask.js                 Ask the radar (Workers AI, facts only, daily cap)
    admin.js               /admin/site: the front end switch and the Ask cap
    index.js               routes, and the reframing of the classic pages
  markets/                 market and macro series (see "Market data")
    catalog.js             the default series: FRED, Eurostat, ECB (free, public, no key)
    db.js, fetch.js        tables mk_series and mk_obs; fetching (a few series per Cron tick, each once a day)
    brief.js               figures and changes; the block the agents get; the monthly radar item
    admin.js               /admin/markets
  admin/                   /admin: routing for the back office (radar pages come from the kit)
  admin-kit/               the shared admin kit and radar engine (vendored copy, do not edit here)
public/
  radar-shell/index.html   the HTML shell every public page is rendered into
  radar.css                all public styles (light and dark)
  v2.css, v2.js, v2-ask.js the new front end's styles, menu, search and theme, and the Ask panel
  companies-dash.js        the landscape's interactive charts and tables (no dependencies)
  404.html, favicon.svg, robots.txt (closed to all crawlers)
test/site.test.js          end-to-end tests on an in-memory SQLite (no network), classic front end
test/v2.test.js            the same for the new front end, the switch and Ask
wrangler.jsonc             Cloudflare configuration
```

---

## Run it locally

```
npm install
npm test        # the kit's hand-edit check, then the site's tests (no network)
npm run dev     # wrangler dev: local Worker with a local D1 and the Workers AI binding
```

`wrangler dev` runs a local SQLite as D1. The first request creates the tables and loads the seeds. Workers AI calls
from `wrangler dev` go to your Cloudflare account and count against its daily free allowance.

To try the scheduled job locally, run `npx wrangler dev --test-scheduled` and open
`http://localhost:8787/cdn-cgi/handler/scheduled?cron=8+*+*+*+*`.

---

## Deploy on Cloudflare

1. Create a D1 database (`npx wrangler d1 create fibers-radar`) and put its id in `wrangler.jsonc` under
   `d1_databases`. There are no migrations to run: each module creates its tables with `CREATE TABLE IF NOT EXISTS`
   and adds missing columns with `ALTER TABLE` on first use.
2. Check that the Worker `name` in `wrangler.jsonc` matches the Worker name in the dashboard.
3. Deploy with `npx wrangler deploy`. This instance deploys through Workers Builds on every push to `main`, with no
   build command.
4. Workers AI needs no setup beyond the `ai` binding. It is free up to 10,000 neurons a day per account. The radar
   keeps to its own daily budget, set in `/admin/radar/settings` (1,000 neurons by default).

Optional secrets and variables, read by the shared kit:

| Name | Used for |
| --- | --- |
| `ADMIN_PASSWORD` | Not used by this site any more. Since 25 Nov 2026 the site and `/admin` are open (see "Access and security"). |
| `CF_API_TOKEN`, `CF_ACCOUNT_ID`, `CF_ZONE_ID`, `CF_WEB_ANALYTICS_SITE_TAG` | The kit's traffic page. This site does not show it. |

---

## Pages and routes

Public pages are rendered on the server into `public/radar-shell/index.html`, which has placeholders for the title,
description, hero and body. Every answer carries `X-Robots-Tag: noindex, nofollow, noarchive`.

| Route | What it shows |
| --- | --- |
| `/` | Redirects to `/radar` |
| `/radar` | The latest edition's view, the radar chart (rings by areas), trend lines, past editions. `?bu=<unit>` filters by business unit. `?preview` shows the edition waiting for approval. |
| `/radar/<trend-slug>` | One trend: the shift, why it matters, the common view and ours, questions, signposts, evidence, plus the related customer and competitor reports and moves |
| `/radar/edition/<yyyy-wNN>` | One edition: the view, patterns, what moved, and the big story when there is one |
| `/radar/feed.xml` | RSS feed of the editions |
| `/companies` | The landscape workspace. Tabs: Position (matrix and scores), Moves, Companies, Readings (18-month outlook and the reading per unit), Our numbers. `?bu=<unit>` filters by unit. |
| `/companies/<slug>` | One company: profile, SWOT, scores, reports read, key moves |
| `/companies/compare` | Indorama Ventures beside chosen competitors, one column each |
| `/admin/...` | The back office (below) |

Back office (`/admin`):

| Route | What it does |
| --- | --- |
| `/admin/radar` | Overview: what needs you, run progress, the AI budget, "Run now" and "Stop" |
| `/admin/radar/editions`, `/admin/radar/edition` | Review, edit, ask for a change, publish or discard an edition |
| `/admin/radar/trends`, `/admin/radar/signals`, `/admin/radar/item` | Trends, kept signals, one item and its whole history |
| `/admin/radar/sources` | The reading list: add (feed discovery from a site address), test, weight, pause, delete |
| `/admin/radar/prompts` | Edit each agent's prompt, test it on a real item, see past versions |
| `/admin/radar/settings` | Schedule, budget, thresholds, models (see "Settings") |
| `/admin/radar/runs`, `/admin/radar/call` | Audit trail: every run and every AI call with its input, output, tokens and neurons |
| `/admin/companies`, `/admin/companies/edit` | The list of companies and their reports; the reading and outlook per unit |
| `/admin/companies/strategy` | Profiles, scores, moves, insights, our own profile, the monthly refresh |
| `/admin/companies/analysis` | The AI analysis: prompts, models, run now, proposals to approve or undo |
| `/admin/site` | Which front end the site shows (new or classic), with previews, and the Ask daily cap |
| `/admin/radar.json`, `/admin/status.json` | Machine-readable summaries read by a central dashboard |

POST routes are listed in `worker/admin/index.js` (`POSTS`). Every POST must come from the same origin.

---

## Two front ends

The site has two front ends over the same data. The admin picks one at `/admin/site` (setting `site_frontend` in
`radar_settings`, `new` by default); pages follow within a minute.

- **New workspace** (`worker/v2/`, the default). A menu column of views, a top bar with the unit switch
  (All, MOB, LS, NW), search everywhere (press `/`), an alerts bell and the theme switch. `/radar` becomes a one-screen
  overview: key figures split by unit, the radar, the alerts, the next results and peer margins. Two new pages:
  `/alerts` (threats and opportunities from moves, margin drops, late results, trends that moved into Act now; every
  rule is written on the page) and `/results` (who reports next and who is late; the expected date is the date of the
  same period a year before). Company pages open on a verdict: signal, posture, units, next results, actions.
  The other pages (Position, Moves, Companies, Outlook, trends, editions) are the classic pages in the new frame.
- **Classic** (`worker/nav.js`, `public/radar-shell/`). The earlier header, unit and view bar and title band.

Anyone can preview the other one with `?ui=classic` or `?ui=new`; a cookie (`fr_ui`) keeps it for a day, and
`?ui=default` goes back to the admin's choice. `/radar?preview` (the edition waiting for approval) stays classic.

**Ask the radar** (new front end, `POST /api/ask`). A question goes to a Workers AI model (DeepSeek V4.1 Flash by
default, thinking off; GLM 5.3 or Llama 3.3 70B can be picked at `/admin/site`, setting `ask_model`) with only the facts
the site holds on the companies, units and trends it names, and up to four earlier turns of the same topic; the answer
lists the pages it used. The whole Cloudflare account shares 10,000 free neurons a day with the radars, which use 5,000
to 8,500 on most days, so Ask has its own cap (`ask_daily`, 15 a day by default, about 120 neurons each). Over the cap,
or without the AI binding, it shows the facts it found instead.
`GET /api/search.json` feeds the search box.

### Market data

`/markets` (menu: Markets) shows about 30 official public series by group: energy and feedstock (Brent, WTI, gas in
Europe, the US and Asia), the chemical chain (EU producer prices for organic chemicals, plastics and man-made fibres,
US producer prices), competing fibres and inputs (cotton, natural rubber), demand (EU and US production in textiles,
apparel, hygiene paper goods, rubber products, vehicles), currencies and the macro backdrop. Sources: FRED (public CSV,
or its API when the Worker has a free `FRED_API_KEY` secret), Eurostat and the ECB. `/admin/markets` lists them with
their last fetch, pauses or tests one, adds one, and takes typed values for a figure quoted in public press.

Paid assessments (ICIS, Platts, CCF, Argus) for PX, PTA, MEG, MTBE or fibre prices are left out on purpose: the site has
no password, and their licences do not allow republishing.

The agents use the figures: the companies analysis (profiles and insights), the results agent and Ask the radar get
the latest values with each call, and once a month (from the 6th) the month's market moves go into the radar as one
source item that the analyst reads like any article.

---

## How the radar works

The engine lives in `worker/admin-kit/radar-*.js`. It is shared with sister sites, and each site gives it a profile
(`worker/radar/`). The engine was sized for the Cloudflare free plan: 10 ms of CPU per request, 50 outbound calls per
run and 10,000 AI neurons a day. That is why the work is cut into small steps that a cron job takes up one at a
time. A lock in `radar_settings` keeps two runs from overlapping.

Each 30-minute tick does, in order, whatever is due:

1. **Edition** (on the edition day and hour). The strategist drafts the edition from the signals kept since the last
   one. The reviewer, a different model, checks it against the evidence and the charter. The strategist revises up to
   `max_revisions` times. The edition then waits in `/admin` for approval, unless `auto_publish` is on. A desk editor
   may pick one widely covered story for a deep analysis (the "big story").
2. **Collect.** It reads the feeds that are due, without AI. It dedupes by URL and by normalised title, and drops
   obvious noise by pattern (`SITE.noise`).
3. **Scout.** One AI call per batch of new headlines scores relevance, durability and novelty. The best items are
   shortlisted.
4. **Analyse.** For a couple of shortlisted items it fetches the article (only when `robots.txt` allows), then the
   analyst makes the case and the challenger, a different model, tries to kill it. Quotes are checked against the
   article text in code. Survivors become kept signals tied to a trend.
5. **Librarian** (once a month). It removes dead or idle sources in code and proposes new ones.

Item statuses: `new`, `dup`, `noise`, `low`, `shortlisted`, `kept`, `dropped`, `expired`, `error`.
Edition statuses: `drafting`, `reviewing`, `revising`, `ready`, `published`, `discarded`, `failed`.

Every AI call is logged in `radar_calls` with its prompt version, tokens, neurons, time and raw output. Each run is
logged in `radar_runs`. When the daily budget or the account allowance is reached, AI work stops until the next
UTC day. Collecting goes on.

---

## How the landscape works

All of this is site code in `worker/companies/`.

- **Companies and reports.** Each company has a role (customer, competitor or both), business units, a tier (direct,
  or indirect when it buys from our customers), and where to find its reports. Each report read keeps a few figures,
  takeaways, a quote, the outlook, and the radar trends it supports or challenges.
- **Profiles** (`co_profiles`). These hold size, growth and margin, each with the measure it is (EBIT, EBITDA or a
  net-margin proxy), plus posture, signal (threat, opportunity or watch), a one-line headline, scores from 1 to 5 on
  six axes, and a SWOT. Figures and scores come from reports and are never changed by a model.
- **Key moves** (`co_moves`): capacity added, closures, exits, pivots, deals, pricing, relocation, demand shifts, each
  with its impact for us.
- **Insights** (`co_insights`) and a **reading plus 18-month outlook** per business unit (`co_readings`). The outlook
  is plain text with a light format the page draws as graphics:
  ```
  The call, in one or two sentences.
  Demand [flat: short reading]: the evidence...
  Supply [up: short reading]: the evidence...
  Prices and margins [down: short reading]: the evidence...
  - Q2 2027: a dated sign to watch
  - A sign with no date
  ```
  The direction is one of `up`, `flat`, `down` or `mixed`. The page works out whether each one is a tailwind or a
  headwind (more demand or higher prices help, more capacity hurts). Watch lines that start with a date (`Q2 2027`,
  `H1 2027`, `Mid-2027`, `Late 2027`, `September 2027`, `19 May 2027`, `Monthly`) go on an 18-month timeline.
- **Quarterly results** (`results.js`, table `co_results`). The company page opens with the latest quarter in the
  layout of the analyst team's decks: a one-line headline, charts of seven quarters (revenue by segment with the
  year-on-year change, margins, inventory days and turns) drawn as inline SVG, the recap, the outlook and guidance, the
  evidence (the filings and the stockanalysis.com pages the figures come from) and the radar trends the quarter bears
  on. Older quarters fold away below. The same trends list the quarter as evidence on the trend pages. Each block is
  JSON (format in `cleanResult` and in the research brief `fibers-seed/results/SCHEMA.md`): loaded from
  `results-*.json`, editable in `/admin/companies/edit`. Missing values stay empty and are never estimated.
- **Admin section** (`admin-nav.js`). The Economic analysis pages share one menu (Setup and workflows, Companies,
  Dashboard data, Automatic analysis, Results agent) with counts of what waits for approval. `/admin/companies/setup`
  draws the three pipelines (key moves, profiles and insights, quarterly results) with each step's state and a link
  to where it is set, the week's turns between the radar, the results agent and the Claude task, a setup checklist and
  where to change what. Long forms, prompts and lists fold away.
- **Analyst checks** (`results-agent.js`, from the equity research earnings workflow). The agent first checks that the page it found is the results itself: titles of call notices and previews are skipped (`NOT_RESULTS`) and the model labels the page (`source`); a page that is not the results gives nothing but its link in the log. Each block then carries "Against last period's outlook" (ahead, in line, behind what the block before said) and "To watch next period", which the next run checks against. `lint()` lists what an editor would send back (headline without a figure, a judgement word without its figure, a result without a comparison, a release without an outlook) in the run log; judgement words without a figure are dropped. No ratings, price targets or share advice.
- **Direction cues** (`glance.js`). Above the latest results, four tinted tiles: revenue and its change on the same
  quarter a year before, the margin (operating first, then EBIT, EBITDA, gross) and its change in points, the
  outlook's tone, and what the company means for us (signal, posture, relevance). Each outlook line carries an arrow
  for its tone, read from its lead by plain word rules (`toneOf`), never by a model. The changes come only from the
  numbers in the block (`glance` in `results.js`). On `/companies`, the Companies tab opens with the key companies
  (relevance 4 or 5) as cards tinted by their signal, and both tables show arrows for growth and posture, the signal
  tag, relevance dots and a small revenue trend for the last quarters; key rows are shaded and listed first.
- **Quarterly results agent** (`results-agent.js`, admin `/admin/companies/results-agent`). Keeps every listed
  company's results block current on Cloudflare alone. A company is due when its latest block is older than the last
  calendar quarter that should be reported by now (quarter end plus a lag, 35 days by default). For a due company it
  reads the quarterly income statement on stockanalysis.com (the address in its results sources) as an HTML table,
  with no AI, and maps each column to a calendar quarter by its period end. It then looks for the results release:
  first a radar item that names the company and its results, else Bing News RSS. One Workers AI call writes the
  headline, recap, outlook and radar links from the figures and the release. Any sentence with a number that is not
  in that material is dropped. Without a release or AI budget, the block is written from the figures and shows as
  "Figures only". The result is a proposal of kind `results`, published at once or after approval, and undoable.
  It runs on its own weekdays, by default the days the radar does not scout, at most a few companies a day and one
  per Cron tick, so the neuron spending is spread over the month. The admin page shows the month as a calendar.
  robots.txt is honoured for every page. Log table `co_results_log`.
- **Monthly refresh** (`refresh.js`, on a day set in the admin). Radar signals that name a listed company become key
  moves, worded by one AI call or by plain rules when no AI is available. High-impact moves can be sent back to the
  radar's reading queue, so the radar's own analyst judges them. The landscape never writes a radar signal itself.
- **Analysis run** (`analysis.js`). After a refresh, companies whose profile is older than their newest report or move
  are queued. Each cron tick rewrites a few profiles and then the insights, within the radar's AI budget.
- **Proposals** (`co_proposals`). No AI result is written straight onto the pages. Each one is a proposal row that
  keeps what it replaces. It is applied at once or waits for approval (set in the admin), and an applied one can be
  undone. Outside writers can add rows to the same table, and the site checks and applies them the same way. This
  instance uses a scheduled Claude task for that, because finding new reports needs the open web. Kinds:
  `profile`, `insights`, `report`, `move`, `results`.

---

## Data model

All tables are in one SQLite database. JSON lives in `TEXT` columns and is read with `json_extract`, `json_set` and
`json_patch`.

Radar (created by `ensureRadar` in `admin-kit/radar-db.js`):

| Table | Holds |
| --- | --- |
| `radar_sources` | Feeds: name, URL, kind, region, weight, lens, health, paused or not |
| `radar_items` | Every headline collected, its status, scores, analysis and quotes |
| `radar_trends` | Trends: area, ring, the shift, why it matters, signposts, unit tags, live or retired |
| `radar_trend_items` | Which kept signal supports or challenges which trend, in which edition |
| `radar_trend_weeks` | One point per trend per published edition, for the trend lines |
| `radar_editions`, `radar_edition_versions` | Editions and every saved version of each |
| `radar_focus` | The big story of an edition |
| `radar_monthly` | Monthly deep dives (not used on this site) |
| `radar_runs`, `radar_calls` | Audit trail of runs and AI calls |
| `radar_settings` | Every setting, the edited prompts, locks, seed progress keys, the landscape's settings |
| `radar_prompt_history` | Every saved version of every prompt |
| `radar_feedback` | Your verdicts on agents' work, fed back into later prompts |
| `radar_robots` | Cached `robots.txt` rules per host |

Landscape (created in `companies/db.js`, `strategy.js` and `analysis.js`):

| Table | Holds |
| --- | --- |
| `co_companies` | One row per company (unique `slug`) |
| `co_reports` | One row per report read (unique per company, kind and period) |
| `co_readings` | Reading and outlook text per business unit |
| `co_profiles` | Profile JSON per company |
| `co_moves` | Key moves |
| `co_insights` | Insights, across the business or per unit |
| `co_strategy` | Single values, such as our own profile (`own`) |
| `co_proposals` | Proposed changes, with status, `before` value and author |
| `co_results` | Quarterly results block per company and period (JSON) |

---

## Seeds: content shipped with the code

Researched content travels with the code and is loaded once into the database. After that, the database is the
source of truth and everything is edited in `/admin`. Each load has a progress key in `radar_settings`. It is applied
in steps of 40 to 60 statements, so it fits the per-request query limits, and is never applied twice.

| Key | File | What it loads |
| --- | --- | --- |
| `claude_seed_1` | `worker/seed/edition-1.json`, `radar/sources.json` | The first edition (statements in order) and the reading list |
| `claude_seed_2` | `worker/seed/edition-2.json` | The second edition |
| `claude_seed_3` | `worker/seed/reports-1.json` | Company reports as kept signals on trends |
| `claude_seed_4` | `worker/seed/edition-3.json` | The third edition, then published once by the engine |
| `co_seed_1` to `co_seed_4` | `companies/seed.json`, `customers-2.json`, `landscape-3.json` | Companies, reports, readings, updates |
| `co_seed_2` and the strategy keys (`co_why_1`, `co_scores_2`, `co_profiles_3`, `co_intel_1`) | `companies/strategy.json`, `why-1.json`, `customer-figures.json`, `competitor-intel.json` | Profiles, scores, moves, insights, own profile |
| `co_insights_2` | `companies/insights-2.json` | Rewritten insights, applied as an undoable proposal |
| `co_results_1` | `companies/results-1.json` | Quarterly results from the analyst deck of 26 Nov 2026, plus the company facts and profiles they complete |
| `co_results_2` | `companies/results-2.json` | Q3 2026 results for 30 more listed peers and key accounts, from company releases and stockanalysis.com quarterly statements |
| `co_results_3` | `companies/results-3.json` | Latest quarterly results for more listed customers and competitors , first batch |
| `co_results_4` | `companies/results-4.json` | The same, second batch (a seed listed with `replace` overwrites the same company and period, used to upgrade figures-only entries) |
| `co_results_5` | `companies/results-5.json` | The same, third batch |
| `co_results_6` | `companies/results-6.json` | The same, fourth batch |
| `co_results_7` | `companies/results-7.json` | Upgrades of 25 figures-only entries, loaded with `replace` |
| `co_outlook_1`, `co_outlook_2` | `companies/outlook-1.json`, `outlook-2.json` | The 18-month outlook per unit (version 2 only replaces version 1 text that was not edited) |

`worker/seed/*.json` files are arrays of `{ "sql": "...", "params": [...] }`. Rows carry their own ids so that later
statements can refer to them. To add content later, add a new file and a new key. Never edit a file that has already
been applied: the change would not reach a database that has already loaded it.

---

## Settings, prompts and models

- **Defaults** are in `worker/radar/defaults.js` (`SETTINGS`, `PROMPTS`, `MODELS`, `CHARTER`). Changes made in
  `/admin` are kept in `radar_settings`, and "Reset to default" brings the file's value back.
- **Main settings:** scheduled runs on or off, `auto_publish`, `daily_neurons` (AI budget), `edition_reserve`,
  edition day and hour (UTC), `min_signals`, `scout_threshold`, `scout_batch`, `analyse_per_run`,
  `sources_per_run`, `max_revisions`, `max_live_trends`, big story on or off, the monthly source refresh, and
  `fetch_articles`. The landscape adds `co_refresh*` and the analysis settings.
- **Prompts.** Each agent's prompt is the site's `CHARTER`, then its role prompt, then a fixed block that names the
  output fields. That way, editing a prompt in the admin cannot break the JSON the code expects. Every saved version
  is kept.
- **Models.** Each role has an ordered list of models. When a model is unavailable or returns unusable JSON, the next
  one is tried. Two agents check each other on purpose: analyst against challenger, strategist against reviewer.

---

## Access and security

- **No sign-in.** Since 25 Nov 2026 the site and `/admin` are open to anyone who has the address. This was the
  owner's choice for an internal tool on an unpublished address. To restrict access without changing code, put
  Cloudflare Access (free for small teams) or your reverse proxy's authentication in front of the site. The kit still
  has HTTP Basic auth (`admin-kit/auth.js`, `adminGate`) if you want it back in code.
- **Writes** are only accepted as same-origin POSTs (`sameOrigin` in `worker/admin/ui.js`), which blocks cross-site
  form posts.
- **Headers on every answer:** `X-Robots-Tag: noindex`, `Referrer-Policy: same-origin`,
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `private` cache control. `robots.txt` disallows
  everything.
- **Outbound fetches** go only to feeds and article pages. `robots.txt` is honoured for article pages under the
  agent name in `SITE.robotsAgent`. Article text is used for analysis and never republished.
- **Output escaping.** All HTML is built with an `esc()` helper. Model output is treated as text, never as HTML.

---

## Reuse it for another business

The engine does not depend on the subject. To point it at another industry:

1. **Profile** (`worker/radar/defaults.js`): rewrite `CHARTER` (who reads the radar, what counts as a lasting shift,
   what to ignore), the role prompts in `PROMPTS`, the areas in `GROUPS`, the rings in `RINGS`, the functions in
   `LENS`, `STOP_EXTRA`, and the `SITE` object (names, field wording, noise patterns, banned phrases, public page
   options, `robotsAgent`).
2. **Business units** (`worker/radar/packs.js`): replace `UNITS` with your own slugs, titles and descriptions. If you
   have none, leave one unit or an empty list.
3. **Reading list** (`worker/radar/sources.json`): 20 to 40 diverse feeds (trade press, regulators, industry bodies,
   company newsrooms), with a weight from 1 to 5.
4. **Seeds.** To start from an empty radar, make each `worker/seed/*.json` an empty array `[]`, and empty the
   landscape lists (`companies/seed.json` and the later files), or remove their imports and blocks. The agents
   then write the first edition themselves once enough signals are kept (`min_signals`). The `BASELINE_ASK` prompt
   handles that first edition.
5. **Wording** of the public pages: `worker/radar/public.js`, `worker/companies/public.js` and
   `public/radar-shell/index.html`. Styles are in `public/radar.css`, using CSS custom properties with a dark theme
   under `:root[data-theme="dark"]`.
6. **The landscape** is optional. To drop it, remove the `/companies` route in `worker/index.js`, the two calls in
   `scheduled()`, the companies imports in `worker/radar/public.js` and `worker/admin/index.js`, and the folder.

---

## Host it on another stack

The code only touches Cloudflare through four objects on `env` (`DB`, `AI`, `ASSETS`, and the cron handler) plus
standard Web APIs (`fetch`, `Request`, `Response`, `URL`, `crypto.subtle`, `TextEncoder`). To move it, write small
adapters that give the same shapes and keep the rest unchanged.

### 1. Server and scheduler

The default export is `{ fetch(request, env, ctx), scheduled(event, env, ctx) }`. On Node 22+, a minimal host could
look like this:

```js
// server.mjs: run with `node server.mjs`
import http from 'node:http';
import site from './worker/index.js';
import { env } from './adapters.mjs'; // DB, AI, ASSETS (below)

const ctx = { waitUntil: (p) => p.catch(console.error) };
http.createServer(async (req, res) => {
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : req;
  const r = await site.fetch(new Request(`http://${req.headers.host}${req.url}`,
    { method: req.method, headers: req.headers, body, duplex: 'half' }), env, ctx);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(process.env.PORT ?? 8787);

// Every 30 minutes, at :08 and :38 (or use system cron calling a small script).
setInterval(() => {
  const m = new Date().getUTCMinutes();
  if (m === 8 || m === 38) site.scheduled({}, env, ctx);
}, 60_000);
```

Deno (`Deno.serve`) and Bun (`Bun.serve`) take the `fetch` handler almost as is. On a host with longer CPU limits you
can raise `sources_per_run`, `analyse_per_run` and `scout_batch` in the admin, because the small steps were only
needed for the Workers free plan.

### 2. Database (`env.DB`)

The code uses a small subset of the D1 API:

```
db.prepare(sql).bind(...params).first()  -> row or null
db.prepare(sql).bind(...params).all()    -> { results: rows }
db.prepare(sql).bind(...params).run()    -> { meta: { changes } }
db.batch([statements])                   -> runs them in one transaction
```

The test file has a complete adapter over `node:sqlite` in about 15 lines (`d1()` in `test/site.test.js`). Use it with
a file path instead of `:memory:`. The same shape is easy over `better-sqlite3` or libSQL/Turso.

The SQL is SQLite: `datetime('now')`, `json_extract`, `json_set`, `json_patch`, `json_object`,
`json_group_object`, `INSERT ... ON CONFLICT ... DO UPDATE ... WHERE`, `RETURNING`, `AUTOINCREMENT`, and
`ALTER TABLE ADD COLUMN`. Any SQLite 3.38 or later works. Moving to Postgres or MySQL means translating these
functions and the upsert syntax across `admin-kit/radar-*.js` and `worker/companies/*.js`. Staying on SQLite is
much less work.

### 3. AI (`env.AI`)

The only call is in `admin-kit/radar-ai.js` (`callModel`):

```js
const r = await env.AI.run(model, {
  messages: [{ role: 'system', content }, { role: 'user', content }],
  response_format: { type: 'json_schema', json_schema: schema },
  max_tokens, temperature: 0.3,
});
// read as: r.choices[0].message.content (or r.response), r.usage.prompt_tokens / completion_tokens / neurons
```

An adapter to any OpenAI-compatible endpoint:

```js
export const AI = {
  async run(model, input) {
    const res = await fetch(`${process.env.LLM_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.LLM_API_KEY}` },
      body: JSON.stringify({ model, ...input }),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.json(); // already { choices, usage }
  },
};
```

Things to adjust when you change provider:

- **Model names.** Set them per role in `MODELS` (`worker/radar/defaults.js`) or in `/admin/radar/settings`. The
  landscape's analysis form only accepts names that start with `@cf/` or `@hf/` (`analysis-admin.js`). Loosen that
  check.
- **Structured output.** The models must accept `response_format` with a JSON schema, or at least return JSON. The
  code also finds JSON inside a code fence or loose text, and validates every reply.
- **Budget.** The daily budget is counted in Cloudflare "neurons". Without `usage.neurons`, the code estimates them
  from tokens with Cloudflare's rates (`neuronsFor`). With another provider, read the budget as a relative cap and set
  `daily_neurons` to match what you want to spend, or change `neuronsFor` to count tokens or money.
- **Errors.** Errors that mean "this model is unavailable" move on to the next model in the list (the `unusable`
  pattern). Errors that mean the allowance is spent pause AI until the next UTC day (`allowanceSpent`). Map your
  provider's messages onto these patterns.

### 4. Static files (`env.ASSETS`)

`env.ASSETS.fetch(request)` must return the file from `public/` for the request's path. The code fetches
`/radar-shell/` (expecting `public/radar-shell/index.html`) and `/404`. Any static handler that maps a path to a file
works (see `assets` in `test/site.test.js`). Let the Worker answer first, so every response gets the security
headers.

### 5. Things that do not move

`wrangler.jsonc`, Workers Builds and the kit's traffic page (Cloudflare Web Analytics) are Cloudflare-only and can be
dropped. Nothing else is tied to Cloudflare.

---

## Tests

```
npm test
```

This first runs `worker/admin-kit/check.mjs`, which fails when a vendored kit file was edited by hand. Then it runs
`test/site.test.js` on an in-memory SQLite with a fake AI and fake assets. The tests never reach the network. They
cover the seeds (applied once, in steps, with counts), the public pages, the landscape (matrix data, outlook,
compare, company pages), the admin forms and their same-origin check, the proposals queue and its undo, and the
noindex rules.

If you take the kit out of the shared setup (below), remove `node worker/admin-kit/check.mjs &&` from the `test`
script.

---

## The shared admin kit

`worker/admin-kit/` is an exact copy of `admin-kit/` from the `eriiiic/dashboard` repository. That kit is shared by
several sites: the back-office look, the HTML helpers, the charts, and the whole radar engine. **Do not edit it
here.** Change it in the dashboard repo, then copy it with
`node admin-kit/sync.mjs ../fibers-radar/worker/admin-kit`. `kit.json` holds a hash per file, and the tests fail on a
hand edit. Its own README describes the engine and the site profile in more detail.

If you reuse this project on its own, you can treat the kit as ordinary code: delete `kit.json` and `check.mjs`,
drop the check from `npm test`, and edit it freely.

---

## Data rules for this instance

These rules come from the owner and apply to anything added to this repository or its database:

- Public sources only. Nothing about Indorama Ventures' share price, and no investment or legal advice.
- The internal sales export may only be used to **list** customer names. Sales volumes, prices and margins are never
  shown or stored: not on the site, in reports or in notes. Key accounts are shown alphabetically, with no ranking.
- Never invent a figure. Every figure carries its source and the measure it is.
- Never suggest coordinating with competitors.
