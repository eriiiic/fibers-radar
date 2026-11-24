// Shared radar engine (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// Each site provides ../radar/profile.js: its roles, prompts, groups, rings, settings, packs, sources and site profile.
/**
 * Confidence (D65): how sure we are, in three words a director reads the same way every week. Set by a rule in code
 * from the evidence, never by a model's number. The wording follows the intelligence-assessment practice (US ICD 203,
 * UK PHIA): the level says how good the evidence is, and the text must use matching words.
 *
 * Signal (one article): the analyst proposes a level; the code caps it by what one article can show.
 *   high      a primary source (research, regulator, institution, journal), two or more quotes found in its text, and at
 *             most one issue raised by the challenger
 *   moderate  at least one quote found in the text, or a primary source
 *   low       anything else
 *
 * Trend (its evidence over the last 12 weeks):
 *   high      three or more independent sources, of two or more kinds, one of them primary, and nothing against it
 *   moderate  two or more independent sources, or one primary source, and the evidence does not cut both ways
 *   low       one secondary source, or strong evidence both ways (two or more challenging signals, at least half as many as supporting ones)
 */
export const LEVELS = ['low', 'moderate', 'high'];
export const LEVEL_LABEL = { low: 'Low', moderate: 'Moderate', high: 'High' };
/** The words the text must use at each level (given to the strategist and checked by the reviewer). */
export const LEVEL_WORDS = {
    high: 'state it plainly ("is", "has")',
    moderate: 'hedge once ("likely", "appears to")',
    low: 'present it as an early sign ("may", "an early sign that"), never as settled',
};
export const PRIMARY_KINDS = new Set(['research', 'regulator', 'institution', 'journal']);
const asLevel = (x) => {
    const s = String(x ?? '').trim().toLowerCase();
    return s === 'high' || s === 'moderate' || s === 'low' ? s : s === 'medium' ? 'moderate' : null;
};
const min = (a, b) => (LEVELS.indexOf(a) <= LEVELS.indexOf(b) ? a : b);
export function signalConfidence(o) {
    const primary = PRIMARY_KINDS.has(String(o.kind ?? ''));
    const cap = primary && o.quotes >= 2 && (o.issues ?? 0) <= 1 ? 'high' : o.quotes >= 1 || primary ? 'moderate' : 'low';
    const said = asLevel(o.said);
    const level = said ? min(said, cap) : cap;
    const basis = `one ${o.kind ? String(o.kind) : 'unknown'} source, ${o.quotes} quote${o.quotes === 1 ? '' : 's'} found in its text${o.issues ? `, ${o.issues} issue${o.issues === 1 ? '' : 's'} raised by the challenger` : ''}`;
    const why = String(o.saidWhy ?? '').trim().slice(0, 240);
    return { level, why: said && level !== said ? `${why ? `${why} ` : ''}(capped at ${LEVEL_LABEL[level].toLowerCase()}: ${basis})` : why || basis };
}
export function trendConfidence(ev) {
    const sup = ev.filter((e) => e.stance !== 'challenges');
    const against = ev.length - sup.length;
    const sources = new Set(sup.map((e) => String(e.source ?? '')).filter(Boolean)).size;
    const kinds = [...new Set(sup.map((e) => String(e.kind ?? '')).filter(Boolean))];
    const primary = kinds.filter((k) => PRIMARY_KINDS.has(k));
    const split = against >= 2 && against * 2 >= sup.length;
    const level = split ? 'low'
        : sources >= 3 && kinds.length >= 2 && primary.length && !against ? 'high'
            : sources >= 2 || primary.length ? 'moderate' : 'low';
    const why = !ev.length ? 'No evidence linked in the last 12 weeks'
        : `${sources} independent source${sources === 1 ? '' : 's'}${kinds.length ? ` (${kinds.join(', ')})` : ''}${primary.length ? '' : ', none primary'}${against ? `; ${against} signal${against === 1 ? '' : 's'} against it` : '; nothing against it'}${split ? ': the evidence cuts both ways' : ''}`;
    return { level, why, sources };
}
/** Trend confidence for several trends at once, from their evidence of the last 12 weeks. */
export async function trendConfidences(db, ids) {
    const out = new Map();
    if (!ids.length)
        return out;
    const rows = (await db.prepare(`SELECT ti.trend_id, ti.stance, i.source_id AS source, s.kind FROM radar_trend_items ti JOIN radar_items i ON i.id = ti.item_id
      LEFT JOIN radar_sources s ON s.id = i.source_id WHERE ti.trend_id IN (${ids.map(() => '?').join(',')}) AND COALESCE(i.published_at, i.collected_at) > datetime('now', '-84 days')`)
        .bind(...ids).all()).results;
    for (const id of ids)
        out.set(id, trendConfidence(rows.filter((r) => Number(r.trend_id) === id)));
    return out;
}
/** A small label for admin and public pages. */
export const confidenceTag = (c) => (c ? `${LEVEL_LABEL[c.level]} confidence` : '');
