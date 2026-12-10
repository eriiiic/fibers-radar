// Alerts: factual flags from what the site already holds, never an opinion of the page. Each rule says why it fired.
//
//   move       a customer's or competitor's live move marked as a threat or an opportunity for us (last 120 days);
//              severity 3 is high, 2 medium
//   margin     a peer's margin fell 2 points or more on the previous period in its latest results (last 120 days)
//   readacross the latest results read as negative or positive for us ("What it means for us")
//   late       results more than two weeks past their expected date (worker/v2/calendar.js)
//   radar      a trend that moved into Act now in the latest edition, or entered the radar there
//
// Levels, in plain words: Decide now (high), Follow (medium), For information (note). The bell counts Decide now, one
// per company. Late results are listed on the results calendar, not among the alerts (decisions()).
import { inUnit } from './data.js';
import { nextRelease } from './calendar.js';

const DAY = 864e5;
export const LEVELS = { high: 'Decide now', medium: 'Follow', note: 'For information' };
export const KINDS = { threat: 'Threat', opportunity: 'Opportunity', late: 'Late', radar: 'Radar' };
const fresh = (d, now, days = 120) => d && now - Date.parse(`${String(d).slice(0, 10)}T00:00:00Z`) < days * DAY;
const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const pts = (v) => `${v > 0 ? '+' : ''}${(Math.round(v * 10) / 10).toFixed(1)} pts`;

/** Every alert, most pressing first. `bu` narrows to a business unit. */
export function alertsOf(ws, { bu = '', now = Date.now() } = {}) {
  const out = [];
  for (const m of ws.moves) {
    if (!['threat', 'opportunity'].includes(m.impact) || !fresh(m.date, now) || !inUnit(m.units, bu)) continue;
    out.push({ rule: 'move', kind: m.impact, level: Number(m.severity) >= 3 ? 'high' : 'medium', date: m.date, units: m.units,
      company: { slug: m.company_slug, name: m.company, role: m.role }, title: m.title, text: m.means ?? '', why: 'Key move', href: `/companies/${m.company_slug}` });
  }
  for (const c of ws.companies) {
    if (!inUnit(c.units, bu) || !c.latest || !fresh(c.latest.published, now)) continue;
    const ra = c.latest.readacross;
    const drop = c.step && c.step.chg <= -2 && c.role !== 'customer' ? c.step : null;
    if (drop || ra?.tone === 'negative') {
      out.push({ rule: drop ? 'margin' : 'readacross', kind: 'threat', level: drop && ra?.tone === 'negative' ? 'high' : 'medium', date: c.latest.published, units: c.units,
        company: { slug: c.slug, name: c.name, role: c.role },
        title: drop ? `${c.g.mg.name.replace(/ margin$/i, '')} margin ${drop.from}% to ${drop.to}% (${pts(drop.chg)}) in ${c.latest.period}` : `${c.latest.period} results read as negative for us`,
        text: ra?.text ?? c.latest.headline ?? '', why: `${c.latest.period} results`, href: `/companies/${c.slug}` });
    } else if (ra?.tone === 'positive') {
      out.push({ rule: 'readacross', kind: 'opportunity', level: 'medium', date: c.latest.published, units: c.units, company: { slug: c.slug, name: c.name, role: c.role },
        title: `${c.latest.period} results read as positive for us`, text: ra.text, why: `${c.latest.period} results`, href: `/companies/${c.slug}` });
    }
    const n = c.listed ? nextRelease(c, now) : null;
    if (n?.late) {
      out.push({ rule: 'late', kind: 'late', level: Number(c.p?.relevance ?? 0) >= 4 ? 'medium' : 'note', date: n.expected, units: c.units, company: { slug: c.slug, name: c.name, role: c.role },
        title: `${n.period} results ${-n.days} days past the expected date`, text: `Expected about ${day(n.expected)}, from ${n.basis === 'last year' ? "last year's date" : 'the usual gap after its last release'}.`, why: 'Results calendar', href: `/companies/${c.slug}` });
    }
  }
  for (const t of ws.trends) {
    if (t.ring !== 'act' || !inUnit(t.units, bu)) continue;
    const moved = t.prevRing && t.prevRing !== 'act' && Number(t.last_edition) === Number(ws.latest?.id);
    const born = t.weeks <= 1 && Number(t.first_edition) === Number(ws.latest?.id);
    if (!moved && !born) continue;
    out.push({ rule: 'radar', kind: 'radar', level: 'high', date: String(ws.latest?.published_at ?? '').slice(0, 10), units: t.units, trend: { slug: t.slug, name: t.name },
      title: t.weeks > 1 ? `${t.name} moved into Act now` : `${t.name} entered the radar in Act now`, text: String(t.why_board ?? '').split(/(?<=\.)\s/)[0], why: 'Radar', href: `/radar/${t.slug}` });
  }
  const R = { high: 0, medium: 1, note: 2 }, K = { threat: 0, radar: 1, opportunity: 2, late: 3 };
  return out.sort((a, b) => R[a.level] - R[b.level] || K[a.kind] - K[b.kind] || String(b.date ?? '').localeCompare(String(a.date ?? '')));
}

/**
 * What a reader may have to act on: the alerts without late results (they belong to the results calendar), one per
 * company or trend. A company flagged twice (a move and its results, say) keeps its most pressing alert; the others ride
 * along in `also`.
 */
export function decisions(ws, opts = {}) {
  const out = [], seen = new Map();
  for (const a of alertsOf(ws, opts)) {
    if (a.kind === 'late') continue;
    const key = a.company ? `c:${a.company.slug}` : `t:${a.trend?.slug}`;
    const first = seen.get(key);
    if (first) { first.also.push(a); continue; }
    const row = { ...a, also: [] };
    seen.set(key, row);
    out.push(row);
  }
  return out;
}

/** How many decisions there are: the number on the bell. */
export const highCount = (ws, bu = '') => decisions(ws, { bu }).filter((a) => a.level === 'high').length;
