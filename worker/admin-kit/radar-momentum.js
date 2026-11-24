// Shared radar engine (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// Each site provides ../radar/profile.js: its roles, prompts, groups, rings, settings, packs, sources and site profile.
/**
 * Board Tech Radar (D51): the weight of each trend, so the radar evolves rather than lurches.
 *
 * Each published edition records, for every live trend, the evidence it got that week (signals that support it, minus
 * signals that challenge it, each weighted by the scout's score) in radar_trend_weeks. From that series:
 *   - strength: evidence with a slow decay (a trend with nothing new fades by about a sixth a week);
 *   - momentum: the last 4 weeks against the 8 before (rising, steady, fading), or "new" for its first weeks;
 *   - quiet weeks: weeks since the last supporting signal.
 * The strategist sees all of it, and the code rules in guardDraft keep its proposals in proportion.
 */
import { isoWeek, parse } from './radar-db.js';
import { trendConfidences } from './radar-confidence.js';
import { SITE } from '../radar/profile.js';
export const DECAY = 0.85;
/** Weight of one signal: the scout's score around 7, between 0.5 and 1.5. */
export const signalWeight = (score) => Math.max(0.5, Math.min(1.5, (Number(score) || 7) / 7));
/** Strength, momentum and quiet weeks from a series of weekly net evidence, oldest first. */
export function weigh(series, supports = series.map((x) => (x > 0 ? 1 : 0))) {
    const strengths = [];
    let s = 0;
    for (const e of series) {
        s = Math.max(0, s * DECAY + e);
        strengths.push(Math.round(s * 100) / 100);
    }
    const n = series.length;
    let quiet = 0;
    for (let i = n - 1; i >= 0 && !(supports[i] > 0); i--)
        quiet++;
    let momentum = 'steady';
    if (n < 3)
        momentum = 'new';
    else {
        const recent = series.slice(-4), before = series.slice(-12, -4);
        const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
        const d = avg(recent) - avg(before);
        // Rising: clearly more evidence lately. Fading: clearly less, or nothing new for 4 weeks while it had some before.
        if (d >= 0.5)
            momentum = 'rising';
        else if (d <= -0.5 || (quiet >= 4 && before.some((x) => x > 0)))
            momentum = 'fading';
    }
    const last = strengths[n - 1] ?? 0, prev = strengths[n - 2] ?? 0;
    return { strength: last, momentum, quiet, weeks: n, series, strengths, last, prev };
}
/**
 * Records this edition's week for every live trend (and the ones it retired), from radar_trend_items. Called inside
 * publishEdition after its batch, so the links and rings are final.
 */
export async function recordWeek(db, editionId, week) {
    const rows = (await db.prepare(`SELECT t.id, t.ring, t.status,
        COALESCE(SUM(CASE WHEN ti.stance = 'challenges' THEN 0 ELSE ti.w END), 0) AS support,
        COALESCE(SUM(CASE WHEN ti.stance = 'challenges' THEN ti.w ELSE 0 END), 0) AS challenge,
        COUNT(ti.item_id) AS signals
      FROM radar_trends t
      LEFT JOIN (SELECT x.trend_id, x.item_id, x.stance, MAX(0.5, MIN(1.5, COALESCE(i.score, 7) / 7.0)) AS w
                 FROM radar_trend_items x LEFT JOIN radar_items i ON i.id = x.item_id WHERE x.edition_id = ?) ti ON ti.trend_id = t.id
      WHERE t.status = 'live' OR t.last_edition = ?
      GROUP BY t.id`).bind(editionId, editionId).all()).results;
    if (!rows.length)
        return;
    const prev = await history(db, rows.map((r) => Number(r.id)));
    await db.batch(rows.map((r) => {
        const past = prev.get(Number(r.id)) ?? [];
        const net = Math.round((Number(r.support) - Number(r.challenge)) * 100) / 100;
        const w = weigh([...past.map((p) => p.net), net], [...past.map((p) => p.support), Number(r.support)]);
        return db.prepare(`INSERT INTO radar_trend_weeks (trend_id, edition_id, week, support, challenge, net, signals, strength, momentum, ring)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(trend_id, week) DO UPDATE SET edition_id = excluded.edition_id, support = excluded.support,
        challenge = excluded.challenge, net = excluded.net, signals = excluded.signals, strength = excluded.strength, momentum = excluded.momentum, ring = excluded.ring`)
            .bind(r.id, editionId, week, Number(r.support), Number(r.challenge), net, Number(r.signals), w.strength, w.momentum, r.ring);
    }));
}
/** The recorded weeks of these trends, oldest first (at most the last 26). */
export async function history(db, ids) {
    const out = new Map();
    if (!ids.length)
        return out;
    const rows = (await db.prepare(`SELECT trend_id, week, net, support, challenge, strength, ring, momentum, signals FROM radar_trend_weeks
      WHERE trend_id IN (${ids.map(() => '?').join(',')}) ORDER BY week`).bind(...ids).all()).results;
    for (const r of rows) {
        const k = Number(r.trend_id);
        if (!out.has(k))
            out.set(k, []);
        out.get(k).push({ week: String(r.week), net: Number(r.net), support: Number(r.support), challenge: Number(r.challenge), strength: Number(r.strength), ring: String(r.ring), momentum: String(r.momentum), signals: Number(r.signals) });
    }
    for (const [k, v] of out)
        out.set(k, v.slice(-26));
    return out;
}
/** Weight of each trend by id, from its recorded weeks (a trend not yet recorded is "new" with no strength). */
export async function weights(db, ids) {
    const h = await history(db, ids);
    const out = new Map();
    for (const id of ids) {
        const rows = h.get(id) ?? [];
        const w = weigh(rows.map((r) => r.net), rows.map((r) => r.support));
        // Use the stored strength (it is what readers saw), recomputed only when nothing is stored.
        out.set(id, { ...w, strength: rows.length ? rows[rows.length - 1].strength : 0, momentum: rows.length ? rows[rows.length - 1].momentum : 'new', weekLabels: rows.map((r) => r.week), history: rows });
    }
    return out;
}
export const RING_ORDER = ['act', 'prepare', 'watch'];
export const BASELINE_MAX = 12;
/**
 * Stability rules, in code: whatever the strategist proposes, the radar changes in proportion to the evidence.
 *  - At most 3 new trends; a new trend starts at Watch, or Prepare with at least 3 supporting signals; never at once in the inner ring.
 *  - A ring moves one step at a time. Inwards needs 2 supporting signals this week (or 1 and rising momentum);
 *    outwards needs a challenging signal, fading momentum or 4 quiet weeks.
 *  - A trend is retired only when weak (strength under 1), quiet for 8 weeks, or challenged by 2 signals this week.
 * Each change blocked or softened carries a `guard` note the editor sees in /admin, and can override there.
 */
export function guardTrends(trends, live) {
    // An empty radar gets a baseline (D54): up to 12 trends placed by judgment, since one week's signals cannot place them.
    const baseline = live.size === 0;
    let created = 0;
    const out = [];
    for (const t of trends) {
        const sup = (t.signal_ids ?? []).length, ch = (t.challenge_ids ?? []).length;
        const notes = [];
        if (t.action === 'create' && baseline) {
            if (++created > BASELINE_MAX)
                continue;
            t.guard = 'Baseline: placed by judgment on the long-term record; weekly evidence will confirm or move it.';
            out.push(t);
            continue;
        }
        if (t.action === 'create') {
            if (++created > 3)
                continue;
            const max = sup >= 3 ? 'prepare' : 'watch';
            if (RING_ORDER.indexOf(String(t.ring)) < RING_ORDER.indexOf(max)) {
                notes.push(`Proposed in "${t.ring}"; a new trend starts in "${max}" with ${sup} supporting signal${sup === 1 ? '' : 's'}.`);
                t.ring = max;
            }
        }
        const cur = live.get(String(t.slug));
        if (cur && (t.action === 'update' || t.action === 'move') && t.ring !== cur.ring) {
            const from = RING_ORDER.indexOf(cur.ring), to = RING_ORDER.indexOf(String(t.ring));
            const step = to < from ? from - 1 : from + 1;
            const inward = to < from;
            const ok = inward ? sup >= 2 || (sup >= 1 && cur.momentum === 'rising') : ch >= 1 || cur.momentum === 'fading' || cur.quiet >= 4;
            if (!ok) {
                notes.push(`Proposed move to "${t.ring}" kept in "${cur.ring}": ${inward ? 'moving in needs 2 supporting signals this week' : 'moving out needs a challenging signal, fading momentum or 4 quiet weeks'}.`);
                t.ring = cur.ring;
            }
            else if (step !== to) {
                notes.push(`Proposed jump to "${t.ring}" limited to one ring: "${RING_ORDER[step]}".`);
                t.ring = RING_ORDER[step];
            }
            t.movement = t.ring === cur.ring ? 'steady' : RING_ORDER.indexOf(String(t.ring)) < from ? 'in' : 'out';
        }
        // A young trend (under 4 weeks) is retired only when contradicted: a baseline trend starts with no recorded evidence.
        if (cur && t.action === 'retire' && !((cur.strength < 1 && cur.weeks >= 4) || cur.quiet >= 8 || ch >= 2)) {
            notes.push(`Proposed retirement kept on the radar: strength ${cur.strength.toFixed(1)}, ${cur.quiet} quiet week${cur.quiet === 1 ? '' : 's'}. Retire it yourself if you disagree.`);
            t.action = 'keep';
        }
        if (notes.length)
            t.guard = notes.join(' ');
        out.push(t);
    }
    return out;
}
/** Live trends with their weight, for the strategist and for guardTrends. */
export async function liveTrends(db) {
    const rows = (await db.prepare(`SELECT id, slug, name, ring, grp AS "group", horizon, shift, ${SITE.fields.why.keep}, consensus, our_view, questions, signposts, packs FROM radar_trends WHERE status = 'live'`).all()).results;
    const w = await weights(db, rows.map((r) => Number(r.id)));
    const conf = await trendConfidences(db, rows.map((r) => Number(r.id))).catch(() => new Map());
    return rows.map((t) => {
        const x = w.get(Number(t.id));
        const c = conf.get(Number(t.id));
        return {
            ...t, confidence: c ? { level: c.level, basis: c.why } : undefined, questions: parse(t.questions, []), signposts: parse(t.signposts, []), packs: parse(t.packs, []),
            weight: { strength: x.strength, momentum: x.momentum, quiet_weeks: x.quiet, weeks_on_radar: x.weeks, last_12_weeks_net_evidence: x.series.slice(-12) },
        };
    });
}
export const thisWeek = () => isoWeek();
