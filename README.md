# Fibers Radar

An internal radar of the lasting shifts that affect a polyester fibres business (hygiene, mobility and lifestyle
fibres, nonwovens and industrial yarns), with the wider group in view: raw materials (PX, PTA, MEG, recycled PET),
end markets and customers, competitors and capacity, regulation and trade, sustainability and technology.

Built from public sources only. No packs, no premium, no payments. Never indexed.

## How it works

One Cloudflare Worker (`fibers-radar`), one D1 database, Workers AI for the agents, a Cron trigger every 30 minutes.

- `worker/admin-kit/`: the shared admin kit and radar engine. **Do not edit here.** The source is
  `eriiiic/dashboard` `admin-kit/`; refresh the copy with `node admin-kit/sync.mjs ../fibers-radar/worker/admin-kit`
  from the dashboard repo. `npm test` fails if a copied file was changed by hand.
- `worker/radar/`: what makes the radar this one. `defaults.js` (charter, prompts, areas, rings, settings),
  `sources.json` (the first reading list), `public.js` (the pages, in this site's words), `packs.js` (empty).
- `worker/admin/`: the back office at `/admin` (the radar pages only).
- `worker/seed.js`, `worker/seed/edition-1.json`: the first edition, researched and written by Claude in a project
  thread and applied once to an empty database.
- `public/`: the page shell, the stylesheet, `robots.txt` (closed).

Day to day everything is changed in `/admin/radar`: sources, prompts, models, the schedule, the AI budget, and the
approval of each edition.

## Settings

| What | Where |
| --- | --- |
| `ADMIN_PASSWORD` (secret) | No longer used: since 2026-11-25 the site and `/admin` are open without a password. |
| D1 `fibers-radar` | Bound as `DB` in `wrangler.jsonc`. Tables are created on first use. |
| Workers AI | Bound as `AI`. The daily budget is in `/admin/radar/settings` (1,000 neurons by default). |

## Access

The pages are open to anyone who has the address (no sign-in for now, by choice) and closed to search engines. To
restrict them later, put Cloudflare Access (free) in front of the Worker; nothing in the code needs to change.

## Develop

```
npm install
npm test        # kit check and the site's tests (no network)
npm run dev     # wrangler dev
```

Deploys run on Cloudflare Workers Builds from `main` (`npx wrangler deploy`, no build command).
