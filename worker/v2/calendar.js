// The results calendar: for each listed company whose results we read, the next period it should report and when.
// Expected = the date the same period was published a year before, plus a year; without that, the latest release date
// plus the usual gap (about 13 weeks, 16 before a fourth quarter, when annual accounts come out). A company is late two
// weeks after its expected date. Dates are estimates until the release is in; the page says so.
import { order } from '../companies/results.js';
import { inUnit } from './data.js';

const DAY = 864e5;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
/** The period after a period: Q3 2026 -> Q4 2026, Q4 2026 -> Q1 2027, H1 2026 -> H2 2026. */
export function nextPeriod(p) {
  const q = /^Q([1-4]) (\d{4})$/.exec(p ?? '');
  if (q) return Number(q[1]) === 4 ? `Q1 ${Number(q[2]) + 1}` : `Q${Number(q[1]) + 1} ${q[2]}`;
  const h = /^H([12]) (\d{4})$/.exec(p ?? '');
  if (h) return h[1] === '1' ? `H2 ${h[2]}` : `H1 ${Number(h[2]) + 1}`;
  return null;
}
const yearBefore = (p) => p.replace(/(\d{4})$/, (y) => String(Number(y) - 1));

/** One company's next release: { period, expected, basis, late, days } or null. */
export function nextRelease(c, now = Date.now()) {
  const last = c.latest;
  if (!last?.published) return null;
  const period = nextPeriod(last.period);
  if (!period) return null;
  const before = c.results.find((r) => r.period === yearBefore(period) && r.published);
  let t, basis;
  if (before) { t = Date.parse(`${before.published}T00:00:00Z`) + 365 * DAY; basis = 'last year'; }
  else {
    const gap = /^Q1 /.test(period) ? 112 : /^H/.test(period) ? 182 : 91;
    t = Date.parse(`${last.published}T00:00:00Z`) + gap * DAY;
    basis = 'usual gap';
  }
  const days = Math.round((t - now) / DAY);
  return { period, expected: iso(t), basis, days, late: days < -14 };
}

/** Every listed company's next release in a unit, soonest first, late ones flagged. */
export function calendar(ws, bu = '', now = Date.now()) {
  const rows = [];
  for (const c of ws.companies) {
    if (!c.listed || !inUnit(c.units, bu)) continue;
    const n = nextRelease(c, now);
    if (n) rows.push({ c, ...n });
  }
  rows.sort((a, b) => a.expected.localeCompare(b.expected) || a.c.name.localeCompare(b.c.name));
  // Recently reported: latest blocks published in the last 30 days.
  const recent = ws.companies.filter((c) => inUnit(c.units, bu) && c.latest?.published && now - Date.parse(`${c.latest.published}T00:00:00Z`) < 30 * DAY)
    .sort((a, b) => String(b.latest.published).localeCompare(String(a.latest.published)));
  const noResults = ws.companies.filter((c) => c.listed && inUnit(c.units, bu) && !c.latest).length;
  return { late: rows.filter((r) => r.late), due: rows.filter((r) => !r.late && r.days < 0), upcoming: rows.filter((r) => r.days >= 0), recent, noResults };
}
export { order };
