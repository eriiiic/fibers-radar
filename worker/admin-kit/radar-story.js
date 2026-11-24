// Shared radar engine (D68). Source: eriiiic/dashboard admin-kit/. Do not edit a copy in a site's repo.
// Each site provides ../radar/profile.js: its roles, prompts, groups, rings, settings, packs, sources and site profile.
/**
 * Board Tech Radar (D51): the big story of the week. Not every week: only when one story draws unusually wide
 * coverage and the desk editor judges it has a lesson for boards beyond the headlines (or the editor picks one).
 *
 *   detect  code: the week's headlines from every source (noise and duplicates included: that is where big news shows),
 *           words and word pairs counted by distinct source, compared with their usual weekly level, grouped into stories
 *   desk    model (desk editor): picks one story or none
 *   read    up to two article texts (already read by the analyst, or fetched when robots.txt allows), one per run
 *   write   model (deep analyst): the analysis
 *   review  model (reviewer) and the code checks; one revision at most
 *   done | none | failed
 * Everything lives in radar_focus, one row per edition; the editor can pick another story, edit the text or hide it.
 */
import { BudgetError, callModel } from './radar-ai.js';
import { num, on, parse } from './radar-db.js';
import { readArticle } from './radar-feeds.js';
import { styleCheck } from './radar-pipeline.js';
import { SITE } from '../radar/profile.js';
/** A revision gets the reviewer's first issues only: a long list makes the open models answer with a thin draft. */
const REVISE_MAX = 10;
export const FOCUS_PENDING = ['detect', 'desk', 'read', 'write', 'review', 'revise'];
const LENS = SITE.fields.lens.keep;
const LENS_ASK = SITE.fields.lens.ask;
const STOP = new Set(('the a an and or of to in on for with by from at as is are was were be been it its this that these those how why what who when where will would can could '
    + 'new news says said after over into about more most than not no up out off just now also amid via vs week today year years day days first last next big top '
    + 'report reports update updates analysis opinion explainer live video watch read here inside behind ahead could should may might '
    + 'company companies business businesses firm firms market markets industry global world people time data tech technology digital online '
    + 'ai artificial intelligence model models generative genai chatgpt llm llms tool tools platform platforms software service services system systems '
    + 'us uk eu usa ceo cto cio cfo board boards director directors executive executives leader leaders leadership management strategy strategic '
    + 'make makes making take takes get gets use uses using way ways need needs want wants plan plans set sets help helps work works '
    + 'one two three four five ten million billion trillion percent per cent part 2024 2025 2026 2027 - ' + SITE.stopExtra).split(/\s+/).filter(Boolean));
/** Words and word pairs worth counting in a headline (lower case, no stop words). */
export function storyKeys(title) {
    const words = title.toLowerCase().replace(/[’']s\b/g, '').replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
    const keys = new Set(words.filter((w) => w.length >= 4));
    for (let i = 0; i + 1 < words.length; i++)
        keys.add(`${words[i]} ${words[i + 1]}`);
    return [...keys];
}
/**
 * Groups this week's headlines into the stories with the widest coverage. `baseline` is each key's usual number of
 * sources a week (from earlier editions); a key always in the news needs to be well above it.
 */
export function findStories(items, baseline, minSources) {
    const bySrc = new Map();
    const byItems = new Map();
    items.forEach((it, idx) => {
        for (const k of storyKeys(String(it.title ?? ''))) {
            if (!bySrc.has(k)) {
                bySrc.set(k, new Set());
                byItems.set(k, new Set());
            }
            bySrc.get(k).add(String(it.source_id ?? it.source ?? idx));
            byItems.get(k).add(idx);
        }
    });
    const keys = {};
    const scored = [];
    for (const [k, set] of bySrc) {
        const n = set.size;
        if (n >= 3)
            keys[k] = n;
        if (n < minSources)
            continue;
        const spike = n / Math.max(1, baseline[k] ?? 0);
        if (baseline[k] != null && spike < 2)
            continue;
        scored.push({ k, n, spike });
    }
    // Pairs first when as wide as their words ("jensen huang" over "huang"), then by sources and surprise.
    scored.sort((a, b) => b.n * Math.min(b.spike, 4) - a.n * Math.min(a.spike, 4) || (b.k.includes(' ') ? 1 : 0) - (a.k.includes(' ') ? 1 : 0));
    const clusters = [];
    for (const { k } of scored.slice(0, 30)) {
        const idx = byItems.get(k);
        const home = clusters.find((c) => {
            let both = 0;
            for (const i of idx)
                if (c.idx.has(i))
                    both++;
            return both >= Math.min(idx.size, c.idx.size) * 0.5;
        });
        if (home) {
            home.keys.push(k);
            for (const i of idx)
                home.idx.add(i);
        }
        else
            clusters.push({ keys: [k], idx: new Set(idx) });
    }
    const candidates = clusters.slice(0, 3).map((c) => {
        const its = [...c.idx].map((i) => items[i]);
        const days = {};
        for (const it of its) {
            const d = String(it.published_at || it.collected_at || '').slice(0, 10);
            if (d)
                days[d] = (days[d] ?? 0) + 1;
        }
        const sources = new Set(its.map((it) => String(it.source_id ?? it.source))).size;
        const top = c.keys[0];
        const seen = new Set();
        const list = its.sort((a, b) => Number(b.weight ?? 3) - Number(a.weight ?? 3)).filter((it) => {
            const s = String(it.source_id ?? it.source);
            if (seen.has(s))
                return false;
            seen.add(s);
            return true;
        }).slice(0, 15).map((it) => ({ id: it.id, title: String(it.title).slice(0, 200), source: it.source ?? '', url: it.url, date: String(it.published_at || it.collected_at || '').slice(0, 10), snippet: String(it.snippet ?? '').slice(0, 240) }));
        return { label: c.keys.slice(0, 3).join(' / '), keys: c.keys.slice(0, 8), sources, spike: Math.round((sources / Math.max(1, baseline[top] ?? 0)) * 10) / 10, items: list, days };
    });
    return { candidates, keys };
}
export const DESK_SCHEMA_PUBLIC = {
    type: 'object',
    properties: { pick: { type: 'integer' }, story: { type: 'string' }, why: { type: 'string' }, angle: { type: 'string' } },
    required: ['pick', 'story', 'why', 'angle'],
};
export const DEEPDIVE_SCHEMA = {
    type: 'object',
    properties: {
        title: { type: 'string' }, dek: { type: 'string' }, what_happened: { type: 'string' }, beyond_headlines: { type: 'string' },
        second_order: { type: 'array', items: { type: 'string' } },
        [LENS_ASK]: { type: 'array', items: { type: 'object', properties: { area: { type: 'string', enum: Object.keys(SITE.lens) }, insight: { type: 'string' } }, required: ['area', 'insight'] } },
        questions: { type: 'array', items: { type: 'string' } }, signposts: { type: 'array', items: { type: 'string' } }, our_view: { type: 'string' },
        related_trends: { type: 'array', items: { type: 'string' } }, packs: { type: 'array', items: { type: 'string' } },
    },
    required: ['title', 'dek', 'what_happened', 'beyond_headlines', 'second_order', LENS_ASK, 'questions', 'signposts', 'our_view'],
};
const REVIEW_SCHEMA = {
    type: 'object',
    properties: {
        pass: { type: 'boolean' }, score: { type: 'number' }, summary: { type: 'string' },
        issues: { type: 'array', items: { type: 'object', properties: { where: { type: 'string' }, problem: { type: 'string' }, fix: { type: 'string' } }, required: ['where', 'problem', 'fix'] } },
    },
    required: ['pass', 'score', 'issues', 'summary'],
};
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const words = (f) => [f.what_happened, f.beyond_headlines, ...(f.second_order ?? []), ...(f[LENS] ?? []).map((b) => b.insight), ...(f.questions ?? []), f.our_view]
    .join(' ').split(/\s+/).filter(Boolean).length;
/** Keeps the deep analysis within its shape whatever the model wrote; trends and packs only from the known lists. */
export function sanitiseFocus(d, trendSlugs, packSlugs) {
    const arr = (x, n, len) => (x ?? []).map((v) => clip(v, len)).filter(Boolean).slice(0, n);
    return {
        title: clip(d.title, 120), dek: clip(d.dek, 300), what_happened: String(d.what_happened ?? '').trim().slice(0, 1200),
        beyond_headlines: String(d.beyond_headlines ?? '').trim().slice(0, 3000), second_order: arr(d.second_order, 5, 400),
        [LENS]: ((d[LENS_ASK] ?? d[LENS]) ?? []).filter((b) => b && SITE.lens[b.area]).slice(0, 5).map((b) => ({ area: b.area, insight: clip(b.insight, 500) })),
        questions: arr(d.questions, 5, 240), signposts: arr(d.signposts, 4, 240), our_view: String(d.our_view ?? '').trim().slice(0, 1200),
        related_trends: (d.related_trends ?? []).map(String).filter((x) => trendSlugs.has(x)).slice(0, 4),
        packs: (d.packs ?? []).map(String).filter((x) => packSlugs.has(x)).slice(0, 3),
    };
}
export async function focusRow(db, editionId) {
    return db.prepare(`SELECT * FROM radar_focus WHERE edition_id = ?`).bind(editionId).first();
}
/** The week's items for detection: every status, last 7 days before the edition. */
async function weekItems(db) {
    return (await db.prepare(`SELECT i.id, i.title, i.url, i.snippet, i.published_at, i.collected_at, i.source_id, i.excerpt, s.name AS source, s.weight FROM radar_items i
      LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.collected_at > datetime('now', '-7 days') ORDER BY i.id DESC LIMIT 4000`).all()).results;
}
/** Usual sources a week per key: the average over the last 4 editions' detection. */
async function baseline(db, editionId) {
    const rows = (await db.prepare(`SELECT keys_json FROM radar_focus WHERE edition_id != ? AND keys_json IS NOT NULL ORDER BY edition_id DESC LIMIT 4`).bind(editionId).all()).results;
    const sum = {};
    for (const r of rows)
        for (const [k, v] of Object.entries(parse(r.keys_json, {})))
            sum[k] = (sum[k] ?? 0) + v;
    const out = {};
    if (rows.length)
        for (const [k, v] of Object.entries(sum))
            out[k] = v / rows.length;
    return out;
}
/** Items of this week whose title holds every word of a topic the editor typed. */
export async function itemsForTopic(db, topic) {
    const ws = topic.toLowerCase().split(/\s+/).filter((w) => w.length >= 3).slice(0, 4);
    if (!ws.length)
        return [];
    const rows = (await db.prepare(`SELECT i.id, i.title, i.url, i.snippet, i.published_at, i.collected_at, i.source_id, s.name AS source, s.weight FROM radar_items i
      LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.collected_at > datetime('now', '-10 days') AND ${ws.map(() => `LOWER(i.title) LIKE ?`).join(' AND ')}
      ORDER BY s.weight DESC, i.id DESC LIMIT 15`).bind(...ws.map((w) => `%${w}%`)).all()).results;
    return rows.map((it) => ({ id: it.id, title: String(it.title).slice(0, 200), source: it.source ?? '', url: it.url, date: String(it.published_at || it.collected_at || '').slice(0, 10), snippet: String(it.snippet ?? '').slice(0, 240) }));
}
/**
 * One step of the big story for this edition. Returns true when it did something (so the caller may continue), false
 * when nothing was pending. Throws on a model failure (counted in `fails`; three and the story is dropped).
 */
export async function focusStep(c, ed, trends, packs) {
    const { db } = c;
    const f = await focusRow(db, Number(ed.id));
    if (!f || !FOCUS_PENDING.includes(String(f.state)))
        return false;
    const set = async (fields) => {
        const keys = Object.keys(fields);
        await db.prepare(`UPDATE radar_focus SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE edition_id = ? AND state = ?`)
            .bind(...keys.map((k) => fields[k]), ed.id, f.state).run();
    };
    try {
        if (f.state === 'detect') {
            const items = await weekItems(db);
            const { candidates, keys } = findStories(items, await baseline(db, Number(ed.id)), num(c.s, 'story_min_sources'));
            const top = Object.fromEntries(Object.entries(keys).sort((a, b) => b[1] - a[1]).slice(0, 300));
            c.did.push(`Big story: ${candidates.length ? `${candidates.length} candidate${candidates.length === 1 ? '' : 's'} (${candidates.map((x) => `${x.label}, ${x.sources} sources`).join('; ')})` : 'no story with unusually wide coverage'}`);
            await set({ candidates_json: JSON.stringify(candidates), keys_json: JSON.stringify(top), state: candidates.length ? 'desk' : 'none' });
            return 'code';
        }
        const cands = parse(f.candidates_json, []);
        if (f.state === 'desk') {
            const list = cands.map((x, i) => ({ index: i, sources_this_week: x.sources, times_usual_level: x.spike, headlines: x.items.map((it) => `${it.title} (${it.source})`) }));
            const r = await callModel(c.ai, db, {
                role: 'desk', models: c.p.models.desk, system: c.sys('desk'), promptVersion: c.p.version.desk, runId: c.runId, editionId: Number(ed.id), budget: c.budget,
                user: `STORIES WITH THE WIDEST COVERAGE THIS WEEK (${list.length}):\n${JSON.stringify(list)}`, schema: DESK_SCHEMA_PUBLIC, maxTokens: 600,
                validate: (d) => (Number.isInteger(d?.pick) ? null : 'no pick'),
            });
            const i = Number(r.data.pick);
            if (i < 0 || !cands[i]) {
                c.did.push('Big story: the desk editor found no story worth a deep analysis this week');
                await set({ pick_json: JSON.stringify({ none: true, why: clip(r.data.why, 300) }), state: 'none' });
            }
            else {
                c.did.push(`Big story: the desk editor picked "${clip(r.data.story, 80)}"`);
                await set({ pick_json: JSON.stringify({ story: clip(r.data.story, 120), why: clip(r.data.why, 300), angle: clip(r.data.angle, 300), items: cands[i].items, days: cands[i].days, sources: cands[i].sources, by: 'desk' }), state: 'read' });
            }
            return 'call';
        }
        const pick = parse(f.pick_json, {});
        const material = pick.items ?? [];
        if (f.state === 'read') {
            const reading = parse(f.reading_json, []);
            const have = new Set(reading.map((x) => Number(x.id)));
            // Text the analyst already read costs nothing; otherwise read one page per run (robots.txt permitting).
            const withText = material.length ? (await db.prepare(`SELECT id, excerpt FROM radar_items WHERE id IN (${material.map(() => '?').join(',')}) AND excerpt IS NOT NULL`).bind(...material.map((m) => m.id)).all()).results : [];
            for (const w of withText)
                if (reading.length < 2 && !have.has(Number(w.id))) {
                    reading.push({ id: w.id, text: String(w.excerpt).slice(0, 4000) });
                    have.add(Number(w.id));
                }
            const next = reading.length < 2 && on(c.s, 'fetch_articles') ? material.find((m) => !have.has(Number(m.id)) && !(pick.tried ?? []).includes(Number(m.id))) : null;
            if (next) {
                const a = await readArticle(db, String(next.url));
                if (a.text.length >= 400)
                    reading.push({ id: next.id, text: a.text.slice(0, 4000) });
                pick.tried = [...(pick.tried ?? []), Number(next.id)];
                const more = reading.length < 2 && (pick.tried.length < 4);
                await set({ reading_json: JSON.stringify(reading), pick_json: JSON.stringify(pick), state: more ? 'read' : 'write' });
                return 'call';
            }
            await set({ reading_json: JSON.stringify(reading), state: 'write' });
            return 'code';
        }
        const reading = parse(f.reading_json, []);
        const trendList = trends.map((t) => ({ slug: t.slug, name: t.name, ring: t.ring, shift: clip(t.shift, 200) }));
        const ctx = `THE STORY: ${pick.story}\nWHY IT MATTERS (desk editor): ${pick.why}\nTHE QUESTION TO ANSWER: ${pick.angle}\n\nHEADLINES AND SNIPPETS (${material.length} sources):\n${JSON.stringify(material.map((m) => ({ source: m.source, date: m.date, title: m.title, snippet: m.snippet })))}\n\nARTICLE TEXT:\n${JSON.stringify(reading.map((r) => ({ source: material.find((m) => Number(m.id) === Number(r.id))?.source ?? '', text: r.text })))}\n\nTRENDS ON THE RADAR:\n${JSON.stringify(trendList)}\n\n${SITE.storyPacksIntro}:\n${JSON.stringify(packs)}`;
        const trendSlugs = new Set(trends.map((t) => String(t.slug))), packSlugs = new Set(packs.map((p) => p.slug));
        if (f.state === 'write' || f.state === 'revise') {
            const review = parse(f.review_json, null);
            const prev = parse(f.focus_json, null);
            const user = f.state === 'revise' && prev && review
                ? `${ctx}\n\nYOUR DRAFT:\n${JSON.stringify(prev)}\n\nTHE REVIEWER'S ISSUES (the ${Math.min(REVISE_MAX, (review.issues ?? []).length)} most important):\n${JSON.stringify((review.issues ?? []).slice(0, REVISE_MAX))}\n\nRevise the draft to fix every issue. Change nothing else. Return the whole analysis.`
                : `${ctx}\n\nWrite the big story of the week.`;
            const r = await callModel(c.ai, db, {
                role: 'deepdive', models: c.p.models.deepdive, system: c.sys('deepdive'), promptVersion: c.p.version.deepdive, runId: c.runId, editionId: Number(ed.id), budget: c.budget,
                user, schema: DEEPDIVE_SCHEMA, maxTokens: 6000,
                validate: (d) => (typeof d?.beyond_headlines === 'string' && d.beyond_headlines.length > 300 && Array.isArray(d?.[LENS_ASK]) && d[LENS_ASK].length ? null : 'too thin: no analysis beyond the headlines or no lens'),
            });
            const focus = sanitiseFocus(r.data, trendSlugs, packSlugs);
            c.did.push(`Big story: ${f.state === 'revise' ? 'revised' : 'written'} ("${focus.title}", ${words(focus)} words)`);
            await set({ focus_json: JSON.stringify(focus), state: 'review', revisions: Number(f.revisions) + (f.state === 'revise' ? 1 : 0) });
            return 'call';
        }
        if (f.state === 'review') {
            const focus = parse(f.focus_json, {});
            const r = await callModel(c.ai, db, {
                role: 'reviewer', models: c.p.models.reviewer, system: c.sys('reviewer'), promptVersion: c.p.version.reviewer, runId: c.runId, editionId: Number(ed.id), budget: c.budget,
                user: `${ctx}\n\nDRAFT: THE BIG STORY OF THE WEEK (a deep analysis, 450 to 800 words; check it like a weekly view: every fact in the material, analysis beyond the headlines, no advice, style):\n${JSON.stringify(focus)}`,
                schema: REVIEW_SCHEMA, maxTokens: 2500, validate: (d) => (typeof d?.pass === 'boolean' ? null : 'no pass or fail'),
            });
            const n = words(focus);
            const issues = [...(r.data.issues ?? [])];
            if (n < 350 || n > 950)
                issues.push({ where: 'big story', problem: `${n} words`, fix: 'Write 450 to 800 words.' });
            const style = styleCheck({ title: focus.title, view: [focus.what_happened, focus.beyond_headlines, focus.our_view].join('\n\n'), trends: [] }).map((x) => ({ ...x, where: `big story: ${x.where === 'weekly view' ? 'text' : x.where}` }));
            issues.push(...style);
            const pass = !!r.data.pass && n >= 350 && n <= 950 && !style.length;
            const review = { ...r.data, pass, issues, words: n };
            const again = !pass && Number(f.revisions) < 1;
            c.did.push(`Big story: ${pass ? 'the reviewer passed it' : again ? `the reviewer asked for ${issues.length} fixes` : `${issues.length} issues left for you`}`);
            await set({ review_json: JSON.stringify(review), state: again ? 'revise' : 'done' });
            return 'call';
        }
    }
    catch (e) {
        // A revision that fails leaves the written draft and the reviewer's issues for the editor, rather than blocking the edition.
        if (f.state === 'revise' && f.focus_json && !(e instanceof BudgetError)) {
            c.did.push('Big story: the revision failed; the draft and the reviewer\'s issues wait for you');
            await set({ state: 'done', error: String(e).slice(0, 400) });
            return 'call';
        }
        const fails = Number(f.fails ?? 0) + 1;
        await set(fails >= 3 ? { state: 'failed', error: String(e).slice(0, 400), fails } : { error: String(e).slice(0, 400), fails });
        throw e;
    }
    return false;
}
/** The published big story of an edition, or null (none, hidden or not finished). */
export async function publishedFocus(db, editionId) {
    const f = await focusRow(db, editionId).catch(() => null);
    if (!f || f.state !== 'done' || Number(f.hidden))
        return null;
    const focus = parse(f.focus_json, null);
    return focus?.title ? { focus, pick: parse(f.pick_json, {}) } : null;
}
