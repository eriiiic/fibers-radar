// The Brief (/radar in the new front end): this month on one page, for a CEO or CSO. It opens on the conclusion and
// carries no figure the other views do not explain:
//
//   1. the edition's title as the action title, and three "what it means for us" points from its patterns;
//   2. Decide now: at most three decisions, one per company or trend (worker/v2/alerts.js decisions());
//   3. one card per business unit: the 18-month call (Trends · Outlook), the verdict against peers (Peers · Quarter),
//      and the first date to watch;
//   4. the trends in Act now, and the results coming up.
//
// Everything is read from what the site already holds; nothing here calls a model.
import { UNITS } from '../radar/packs.js';
import { esc, fmtDay, numbered, trendUrl } from '../admin-kit/radar-public.js';
import { parse } from '../companies/db.js';
import { latestQuarters } from '../companies/quarter.js';
import { inUnit } from './data.js';
import { decisions, KINDS } from './alerts.js';
import { calendar } from './calendar.js';
import { unitTags, word } from './overview.js';
import { UNIT_CODE, UNIT_NAME, v2Href } from './shell.js';

const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
const month = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
/** The first sentence, cut at about `max` characters on a word. */
export function firstSentence(text, max = 170) {
  const t = String(text ?? '').trim();
  const one = /^(.+?[.!?])(\s|$)/.exec(t)?.[1] ?? t;
  if (one.length <= max) return one;
  const cut = one.slice(0, max).replace(/[\s,;:]+\S*$/, '');
  return `${cut}…`;
}

/** The unit is Mobility on this site, whatever the edition's prose calls it. */
const mobility = (t) => String(t).replace(/\b([Ff])or automotive\b/g, '$1or Mobility').replace(/\b([Ff])or lifestyle\b/g, '$1or Lifestyle').replace(/\bthe automotive unit\b/g, 'Mobility');

/** The edition's patterns as points: the lead of the pattern (up to its colon) in bold, then what it means for us. */
export function points(edition, n = 3) {
  const ch = parse(edition?.changes_json, {});
  return (ch.patterns ?? []).filter((p) => p?.pattern).slice(0, n).map((p) => {
    const m = /^(.{12,140}?):\s+(.*)$/.exec(String(p.pattern));
    const lead = (m ? m[1] : firstSentence(p.pattern, 140)).replace(/[.]$/, '');
    return { lead: mobility(lead), text: mobility(firstSentence(p.implication || (m ? m[2] : ''), 220)) };
  });
}

/** One unit's 18-month outlook, from its plain-text form: the call (first plain line) and the first dated watch item. */
export function outlookOf(text) {
  const lines = String(text ?? '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const call = lines.find((l) => !/^- /.test(l) && !/^[A-Z][A-Za-z ,]{2,30}(?: \[[^\]]*\])?: /.test(l)) ?? '';
  const w = lines.find((l) => /^- /.test(l));
  const m = w ? /^- ([^:]{2,40}): (.+)$/.exec(w) : null;
  return { call, watch: m ? { when: m[1], what: m[2] } : w ? { when: '', what: w.slice(2) } : null };
}

/** The Brief's body. */
export async function briefBody(db, ws, bu = '', now = Date.now()) {
  const ed = ws.latest;
  const pts = points(ed);
  const head = `<header class="v2-br__head"><p class="v2-kick">${ed ? `${esc(month(ed.published_at))} brief` : 'Brief'} · ${bu ? esc(UNIT_NAME[bu]) : 'All business units'}${ed ? ` · edition of ${esc(fmtDay(ed.published_at))}` : ''}</p>
<h1 class="v2-br__h">${esc(ed?.title ?? 'The first edition is being written')}</h1>
${pts.length ? `<ul class="v2-br__so">${pts.map((p) => `<li><b>${esc(p.lead)}.</b> ${esc(p.text)}</li>`).join('')}</ul>` : ''}
<p class="v2-src">From this month's radar edition, the companies' latest results and their moves.${ed ? ` <a href="${esc(v2Href('edition'))}">Read the full edition</a>` : ''}</p></header>`;

  // Decide now: high only, one per company or trend, three at most.
  const all = decisions(ws, { bu, now });
  const high = all.filter((a) => a.level === 'high');
  const follow = all.length - high.length;
  const dec = `<section class="v2-p v2-br__dec" aria-labelledby="dn-h"><h2 class="v2-at" id="dn-h">Decide now <span class="v2-faint">${high.length}</span></h2>
<p class="v2-sub">${high.length ? 'Threats and openings rated high, one line per company.' : 'Nothing is rated high this month.'}</p>
${high.length ? `<ul class="v2-dn">${high.slice(0, 3).map((a) => `<li><span class="v2-lv v2-lv--${a.kind}">${esc(KINDS[a.kind])}</span><div><a href="${esc(a.href)}"><b>${esc(a.company?.name ?? a.trend?.name ?? '')}</b></a> <span class="v2-dn__t">${esc(a.title)}</span>${a.text ? `<p class="v2-dn__x">${esc(firstSentence(a.text, 160))}</p>` : ''}</div><span class="v2-rl__u">${unitTags(a.units)}</span></li>`).join('')}</ul>` : ''}
<p class="v2-src"><a href="${esc(v2Href('alerts', bu))}">${high.length > 3 ? `${word(high.length - 3)} more to decide, ` : ''}${word(follow)} to follow</a></p></section>`;

  // One card per unit (or the chosen one).
  const readings = new Map((await db.prepare(`SELECT unit, outlook FROM co_readings`).all().catch(() => ({ results: [] }))).results.map((r) => [r.unit, r.outlook]));
  const qs = await latestQuarters(db, ['fibers', ...UNITS.map((u) => u.slug)]).catch(() => ({}));
  const units = UNITS.filter((u) => !bu || u.slug === bu);
  const card = (u) => {
    const o = outlookOf(readings.get(u.slug));
    const q = qs[u.slug];
    const fit = q?.fit?.[0];
    const peers = fit ? `<b>${esc(fit.fit)}.</b> ${esc(firstSentence(fit.threat, 120))}` : q?.headline ? esc(firstSentence(q.headline, 160)) : '';
    const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
    return `<section class="v2-p v2-br__u" aria-labelledby="u-${u.slug}"><h2 class="v2-br__uh" id="u-${u.slug}"><span class="v2-tag v2-tag--${u.slug}">${UNIT_CODE[u.slug]}</span>${esc(UNIT_NAME[u.slug])}</h2>
<dl>${row('Next 18 months', o.call ? esc(firstSentence(o.call, 200)) : '')}${row(`Against peers${q?.period ? `, ${esc(q.period)}` : ''}`, peers)}${row('Watch', o.watch ? `${o.watch.when ? `<b>${esc(o.watch.when)}</b> ` : ''}${esc(firstSentence(o.watch.what, 120))}` : '')}</dl>
<p class="v2-src"><a href="${esc(v2Href('readings', u.slug))}">Outlook</a> · <a href="${esc(v2Href('quarter', u.slug))}">Quarter read-through</a></p></section>`;
  };
  const unitRow = `<div class="v2-br__units${units.length === 1 ? ' is-one' : ''}">${units.map(card).join('')}</div>`;

  // Trends in Act now, and what is coming up.
  const act = numbered(ws.trends.filter((t) => inUnit(t.units, bu))).sorted.filter((t) => t.ring === 'act');
  const trends = `<section class="v2-p" aria-labelledby="ta-h"><h2 class="v2-at" id="ta-h">${act.length ? `${word(act.length)} ${act.length === 1 ? 'trend asks' : 'trends ask'} for action now` : 'No trend asks for action now'}</h2><p class="v2-sub">The inner ring of the radar, most evidence first.</p>
${act.length ? `<ul class="v2-br__l">${act.slice(0, 6).map((t) => `<li><a href="${trendUrl(esc(t.slug))}">${esc(t.name)}</a><span class="v2-rl__u">${unitTags(t.units)}</span></li>`).join('')}</ul>` : ''}
<p class="v2-src"><a href="${esc(v2Href('trends', bu))}">See the radar</a></p></section>`;
  const cal = calendar(ws, bu, now);
  const next = [...cal.due.map((r) => ({ ...r, due: true })), ...cal.upcoming].slice(0, 5);
  const coming = `<section class="v2-p" aria-labelledby="cu-h"><h2 class="v2-at" id="cu-h">Coming up</h2><p class="v2-sub">Results that can change the picture, by expected date.</p>
${next.length ? `<ul class="v2-br__l">${next.map((r) => `<li><span class="v2-next__d">${esc(day(r.expected))}</span><a href="/companies/${esc(r.c.slug)}">${esc(r.c.name)}</a> <span class="v2-faint">${esc(r.period)}</span>${r.due ? ' <span class="v2-due">due</span>' : ''}<span class="v2-rl__u">${unitTags(r.c.units)}</span></li>`).join('')}</ul>` : '<p class="v2-faint">No results expected yet.</p>'}
<p class="v2-src"><a href="${esc(v2Href('results', bu))}">Results calendar</a>${cal.late.length ? ` · ${word(cal.late.length)} ${cal.late.length === 1 ? 'company is' : 'companies are'} late` : ''}</p></section>`;

  return `<div class="v2-br"><div class="v2-br__top">${head}${dec}</div>${unitRow}<div class="v2-br__row">${trends}${coming}</div></div>`;
}
