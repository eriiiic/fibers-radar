// Shared radar engine (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// Each site provides ../radar/profile.js: its roles, prompts, groups, rings, settings, packs, sources and site profile.
/**
 * The editor's tools (D67): every draft of an edition is kept as a version that can be compared and restored, and the
 * editor's verdicts on the agents' work are stored and given back to those agents as their recent corrections.
 *
 *   radar_edition_versions  one row per draft: the strategist's, a revision, a view rewrite, the editor's own edits, a restore
 *   radar_feedback          the editor's verdict on one piece of work (a signal's scoring or analysis, an edition's view)
 *
 * The corrections reach the prompts through sys() in pipeline.ts: the last few notes for that agent, newest first.
 */
import { SITE } from '../radar/profile.js';
export const VERSION_SOURCE = {
    strategist: 'Strategist draft', revision: 'Revised after review', view: 'View rewritten', editor: 'Your edits', restore: 'Restored',
};
/** The agents the editor can correct, and what a correction is about. */
export const FEEDBACK_ROLES = {
    scout: 'The scout (which articles pass)', analyst: 'The analyst (what a signal says)', strategist: 'The strategist (the edition)',
};
const KEEP_VERSIONS = 25;
const CORRECTIONS = 8;
/** Keeps a copy of the edition as it now stands, unless it is the same as the latest copy. Returns the version number. */
export async function saveVersion(db, editionId, source, v, label = '') {
    const last = await db.prepare(`SELECT n, title, view, changes_json FROM radar_edition_versions WHERE edition_id = ? ORDER BY n DESC LIMIT 1`).bind(editionId).first();
    const title = String(v.title ?? '');
    const view = String(v.view ?? '');
    const changes = v.changes_json == null ? null : String(v.changes_json);
    if (last && String(last.title ?? '') === title && String(last.view ?? '') === view && (last.changes_json ?? null) === changes)
        return Number(last.n);
    const n = Number(last?.n ?? 0) + 1;
    await db.batch([
        db.prepare(`INSERT INTO radar_edition_versions (edition_id, n, source, label, title, view, changes_json, review_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
            .bind(editionId, n, source, label.slice(0, 200) || null, title, view, changes, v.review_json == null ? null : String(v.review_json)),
        db.prepare(`DELETE FROM radar_edition_versions WHERE edition_id = ? AND n <= ?`).bind(editionId, n - KEEP_VERSIONS),
    ]);
    return n;
}
/** The reviewer's verdict belongs to the draft it read: the latest version. */
export async function reviewVersion(db, editionId, reviewJson) {
    await db.prepare(`UPDATE radar_edition_versions SET review_json = ? WHERE edition_id = ? AND n = (SELECT MAX(n) FROM radar_edition_versions WHERE edition_id = ?)`)
        .bind(reviewJson, editionId, editionId).run();
}
export async function editionVersions(db, editionId) {
    return (await db.prepare(`SELECT * FROM radar_edition_versions WHERE edition_id = ? ORDER BY n DESC`).bind(editionId).all()).results;
}
/** A word-level diff (longest common subsequence). Whitespace stays with the word before it, so paragraphs survive. */
export function wordDiff(a, b) {
    const tok = (s) => s.match(/\S+\s*|\s+/g) ?? [];
    const x = tok(a);
    const y = tok(b);
    const key = (t) => t.trim();
    // A weekly view is about 400 words: the full table is at most a few hundred thousand cells.
    if (x.length * y.length > 2_000_000)
        return [{ op: '-', text: a }, { op: '+', text: b }];
    const m = x.length;
    const n = y.length;
    const L = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--)
        for (let j = n - 1; j >= 0; j--)
            L[i][j] = key(x[i]) === key(y[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = [];
    const push = (op, text) => {
        const last = out[out.length - 1];
        if (last && last.op === op)
            last.text += text;
        else
            out.push({ op, text });
    };
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
        if (key(x[i]) === key(y[j])) {
            push('=', y[j]);
            i++;
            j++;
        }
        else if (L[i + 1][j] >= L[i][j + 1])
            push('-', x[i++]);
        else
            push('+', y[j++]);
    }
    while (i < m)
        push('-', x[i++]);
    while (j < n)
        push('+', y[j++]);
    return out;
}
/** What changed between two drafts' trend changes, in plain words (added, left out, ring moves, rewritten text). */
export function changesDiff(a, b) {
    const ta = new Map((a?.trends ?? []).filter((t) => t.action !== 'keep').map((t) => [String(t.slug), t]));
    const tb = new Map((b?.trends ?? []).filter((t) => t.action !== 'keep').map((t) => [String(t.slug), t]));
    const out = [];
    for (const [slug, t] of tb) {
        const o = ta.get(slug);
        if (!o) {
            out.push(`Added: ${t.action} "${t.name}"`);
            continue;
        }
        if (o.action !== t.action)
            out.push(`"${t.name}": ${o.action} became ${t.action}`);
        if (o.ring !== t.ring)
            out.push(`"${t.name}": ring ${o.ring} became ${t.ring}`);
        if (!!o.skip !== !!t.skip)
            out.push(`"${t.name}": ${t.skip ? 'left out' : 'put back in'}`);
        const fields = ['name', 'shift', SITE.fields.why.keep, 'consensus', 'our_view'].filter((k) => String(o[k] ?? '') !== String(t[k] ?? ''));
        if (fields.length)
            out.push(`"${t.name}": rewritten (${fields.join(', ').replace(/_/g, ' ')})`);
    }
    for (const [slug, o] of ta)
        if (!tb.has(slug))
            out.push(`Removed: ${o.action} "${o.name}"`);
    return out;
}
// Feedback ---------------------------------------------------------------------------------------------------------
export async function addFeedback(db, f) {
    if (!(f.role in FEEDBACK_ROLES))
        throw new Error('Unknown agent');
    await db.prepare(`INSERT INTO radar_feedback (role, verdict, note, item_id, edition_id, about) VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(f.role, f.verdict, f.note.slice(0, 600), f.itemId ?? null, f.editionId ?? null, String(f.about ?? '').slice(0, 200) || null).run();
}
export async function feedbackList(db, where = {}) {
    const cond = where.itemId ? 'WHERE item_id = ?' : where.editionId ? 'WHERE edition_id = ?' : '';
    const args = where.itemId ? [where.itemId] : where.editionId ? [where.editionId] : [];
    return (await db.prepare(`SELECT * FROM radar_feedback ${cond} ORDER BY id DESC LIMIT ?`).bind(...args, where.limit ?? 50).all()).results;
}
/**
 * The editor's recent corrections for each agent, ready to add to its prompt. Only notes with words in them count, from the
 * last 90 days, the newest first. A "good" verdict is given too: it says what to keep doing.
 */
export async function corrections(db) {
    const rows = (await db.prepare(`SELECT role, verdict, note, about FROM radar_feedback WHERE active = 1 AND TRIM(COALESCE(note, '')) != '' AND at > datetime('now', '-90 days') ORDER BY id DESC LIMIT 200`)
        .all().catch(() => ({ results: [] }))).results;
    const by = {};
    for (const r of rows) {
        const list = (by[String(r.role)] ??= []);
        if (list.length < CORRECTIONS)
            list.push(`- ${r.verdict === 'good' ? 'Right' : 'Wrong'}${r.about ? ` (${String(r.about).replace(/\s+/g, ' ')})` : ''}: ${String(r.note).replace(/\s+/g, ' ').trim()}`);
    }
    return Object.fromEntries(Object.entries(by).map(([role, list]) => [role,
        `THE EDITOR'S RECENT CORRECTIONS (a human read your earlier work; apply the lessons, do not mention them):\n${list.join('\n')}`]));
}
