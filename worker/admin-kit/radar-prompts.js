// Shared radar engine: prompt versions and the performance test. Source: eriiiic/dashboard admin-kit/. Do not edit a
// copy in a site's repo.
//
// Every agent's prompt (and the charter placed before all of them) is versioned in radar_prompt_history:
//   draft     saved from the Prompts page; agents do not use it yet
//   checked   a performance test ran on it (scout, analyst, challenger and charter: frozen past articles)
//   active    the version agents use now (radar_settings prompt:<role> holds its text, prompt_v:<role> its number)
//   retired   was in use before; can be restored in one click
//   discarded a draft thrown away
// Version 0 is the built-in text in the site's profile.js and is never stored. A draft of an agent that has frozen
// inputs must pass the performance test before it can be used; any other agent's draft needs a written reason and is
// logged as unchecked. Every test and every switch goes to radar_prompt_changes.
import { CHARTER, PROMPTS, ROLES } from '../radar/profile.js';
import { num, parse, prompts, radarSettings, setRadarSetting } from './radar-db.js';
import { analyseItem, challengeItem, sampleInput, scoutCall, scoutLine, scoutScore } from './radar-pipeline.js';
import { callModel } from './radar-ai.js';
export { sampleInput };

/** Agents whose prompt can be tested on stored past articles. The charter is tested through the analyst. */
export const TESTED = { scout: 'the scout', analyst: 'the analyst', challenger: 'the challenger', charter: 'the analyst (the charter is read by every agent)' };
export const checkOf = (role) => (role in TESTED ? 'golden' : 'try');
export const STATUS_LABEL = { active: 'In use', draft: 'Draft', checked: 'Tested', retired: 'Used before', discarded: 'Discarded' };
/** How many past articles a test runs on: small, because every one costs neurons from the daily budget. */
export const TEST_SIZE = { scout: 12, analyst: 4, challenger: 4, charter: 4 };
export const TEST_COST = { scout: 'about 150 to 400 neurons (one call)', analyst: 'about 300 to 600 neurons (4 calls)', challenger: 'about 200 to 500 neurons (4 calls)', charter: 'about 300 to 600 neurons (4 analyst calls)' };

/**
 * Prompts of a site's own agents (outside the radar), versioned the same way. The site registers them once with
 * registerPrompts({ id: spec }); id is the role kept in radar_prompt_history (such as 'co:profile'). spec:
 *   label, builtIn   name and the built-in text (version 0)
 *   key, vkey        the radar_settings keys of the text in use (null = built-in) and of its version number
 *   callRole         the role its calls are logged under in radar_calls
 *   system(text, db) async: the whole system text sent with that prompt text; leave out when the prompt cannot be
 *                    tried from the admin (noSample says why)
 *   models(db)       async: the models to try it on; budget(db) async: the daily neuron cap (default the radar's)
 *   sample(db)       async: an input built from stored data, as a run builds it; sampleNote says what it is
 *   maxTokens, schema, locked (what code adds around the text), after(db) (called once a version is put in use)
 */
const EXT = new Map();
export function registerPrompts(map) { for (const [id, spec] of Object.entries(map ?? {})) EXT.set(id, spec); }
export const extPrompt = (role) => EXT.get(role) ?? null;
const textKey = (role) => EXT.get(role)?.key ?? `prompt:${role}`;
const verKey = (role) => EXT.get(role)?.vkey ?? `prompt_v:${role}`;
/** The radar_calls role of an agent's real calls. */
export const callRoleOf = (role) => (role === 'charter' ? 'analyst' : EXT.get(role)?.callRole ?? role);
const defaultText = (role) => (role === 'charter' ? CHARTER : EXT.has(role) ? EXT.get(role).builtIn : PROMPTS[role]);
const clean = (t) => String(t ?? '').replace(/\r\n/g, '\n').trim();
export const isRole = (role) => role === 'charter' || ROLES.includes(role) || EXT.has(role);

/** Every version of one agent's prompt, newest first, with the built-in text as version 0, and the one in use. */
export async function promptVersions(db, role, s) {
  s ??= await radarSettings(db);
  const active = Number(s[verKey(role)] || 0);
  const rows = (await db.prepare(`SELECT id, version, text, note, status, based_on, check_json, checked_at, activated_at, created_at FROM radar_prompt_history WHERE role = ? ORDER BY version DESC, id DESC`).bind(role).all()).results;
  const seen = new Set();
  const list = [];
  for (const r of rows) {
    const v = Number(r.version);
    if (seen.has(v)) continue; // an old reset could log one number twice: the latest row wins
    seen.add(v);
    // Rows saved before versions had a status: the one in use is active, the others were in use before.
    const status = v === active ? 'active' : r.status && r.status !== 'active' ? String(r.status) : 'retired';
    list.push({ version: v, text: String(r.text ?? ''), note: r.note ?? '', status, basedOn: r.based_on == null ? null : Number(r.based_on), check: parse(r.check_json, null), checkedAt: r.checked_at ?? null, activatedAt: r.activated_at ?? null, createdAt: r.created_at ?? null });
  }
  list.push({ version: 0, text: defaultText(role), note: 'Built-in text', status: active === 0 ? 'active' : 'retired', basedOn: null, check: null, checkedAt: null, activatedAt: null, createdAt: null, builtIn: true });
  return { active, versions: list, latest: Math.max(active, ...list.map((x) => x.version)) };
}

/** Saves a text as a new draft. Agents keep using the version in use until the draft is put in use. */
export async function saveDraft(db, role, text, note, basedOn) {
  if (!isRole(role)) return { error: 'Unknown agent.' };
  const t = clean(text);
  if (t.length < 40) return { error: 'The prompt is too short.' };
  const { active, versions, latest } = await promptVersions(db, role);
  const inUse = versions.find((x) => x.version === active);
  if (inUse && clean(inUse.text) === t) return { error: 'This is the text already in use: nothing to save.' };
  const same = versions.find((x) => (x.status === 'draft' || x.status === 'checked') && clean(x.text) === t);
  if (same) return { error: `Draft v${same.version} already has this text.`, version: same.version };
  const v = latest + 1;
  await db.prepare(`INSERT INTO radar_prompt_history (role, version, text, note, status, based_on) VALUES (?, ?, ?, ?, 'draft', ?)`)
    .bind(role, v, t, clip(note, 200) || null, Number.isFinite(Number(basedOn)) ? Number(basedOn) : active).run();
  return { version: v };
}

/**
 * Puts a version in use. v = 0 is the built-in text. A version used before can always come back (the roll-back). A
 * draft of a tested agent must have passed its performance test; any other draft needs a reason of 15 characters.
 */
export async function activateVersion(db, role, v, reason = '') {
  if (!isRole(role)) return { error: 'Unknown agent.' };
  const { active, versions } = await promptVersions(db, role);
  if (v === active) return { error: 'This version is already in use.' };
  const row = versions.find((x) => x.version === v);
  if (!row || row.status === 'discarded') return { error: 'Version not found.' };
  const why = clean(reason);
  const wasUsed = v === 0 || row.status === 'retired';
  const tested = checkOf(role) === 'golden';
  if (!wasUsed && tested && row.status !== 'checked') return { error: `Run the performance test on v${v} first: it shows how the draft does on past articles before agents use it.` };
  if (!wasUsed && row.check?.usable === false) return { error: `v${v} gave a usable answer on fewer than half of the test articles. Fix it and test it again.` };
  const unchecked = !wasUsed && !tested;
  if (unchecked && why.length < 15) return { error: 'Write a short reason (15 characters or more): this agent cannot be tested on past articles, so the change is logged with your reason.' };
  const text = clean(row.text);
  const stored = v === 0 || text === clean(defaultText(role)) ? null : text;
  const kind = wasUsed ? 'restore' : unchecked ? 'unchecked' : 'tested';
  const note = wasUsed ? `Restored ${v === 0 ? 'the built-in text' : `v${v}`}${why ? `: ${why}` : ''}` : unchecked ? `Put in use without a test: ${why}` : `Put in use after its test${why ? `: ${why}` : ''}`;
  await db.batch([
    db.prepare(`UPDATE radar_prompt_history SET status = 'retired' WHERE role = ? AND (status = 'active' OR status IS NULL)`).bind(role),
    ...(v ? [db.prepare(`UPDATE radar_prompt_history SET status = 'active', activated_at = datetime('now') WHERE role = ? AND version = ?`).bind(role, v)] : []),
    db.prepare(`INSERT INTO radar_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(verKey(role), String(v)),
    db.prepare(`INSERT INTO radar_prompt_changes (role, from_v, to_v, kind, note, metrics_json) VALUES (?, ?, ?, ?, ?, ?)`).bind(role, active, v, kind, note, row.check ? JSON.stringify(row.check.metrics ?? null) : null),
  ]);
  await setRadarSetting(db, textKey(role), stored);
  try { await EXT.get(role)?.after?.(db); } catch { /* the version is in use either way */ }
  return { ok: true, from: active, to: v, kind };
}

export async function discardVersion(db, role, v) {
  const r = await db.prepare(`UPDATE radar_prompt_history SET status = 'discarded' WHERE role = ? AND version = ? AND status IN ('draft', 'checked')`).bind(role, v).run();
  return r.meta.changes ? { ok: true } : { error: 'Only a draft can be discarded.' };
}

/** The last real calls of one agent (test calls left out). */
export async function recentCalls(db, role, limit = 20) {
  return (await db.prepare(`SELECT id, at, model, prompt_version, tokens_in, tokens_out, neurons, ms, ok, error, run_id FROM radar_calls WHERE role = ? ORDER BY id DESC LIMIT ?`).bind(callRoleOf(role), limit).all()).results;
}
export async function promptChanges(db, role, limit = 20) {
  return (await db.prepare(`SELECT * FROM radar_prompt_changes WHERE role = ? ORDER BY id DESC LIMIT ?`).bind(role, limit).all()).results;
}

// The performance test ------------------------------------------------------------------------------------------
const share = (a, b) => (b ? Math.round((a / b) * 100) : null);
const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** Items the editor commented on come first: they are the ones with a known right answer. */
const fbFirst = (role) => `(SELECT COUNT(*) FROM radar_feedback f WHERE f.item_id = i.id AND f.role = '${role}') DESC, i.id DESC`;
const fbOf = async (db, role, ids) => {
  if (!ids.length) return new Map();
  const rows = (await db.prepare(`SELECT item_id, verdict, note FROM radar_feedback WHERE role = ? AND item_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).bind(role, ...ids).all()).results;
  return new Map(rows.map((r) => [Number(r.item_id), { verdict: r.verdict, note: r.note }]));
};

/**
 * Runs a draft on stored past articles and compares it with what the agents recorded at the time. Nothing on the
 * radar changes; the calls are logged as test calls (role test:<agent>) with the draft's version number.
 */
export async function testVersion(env, db, role, v) {
  if (checkOf(role) !== 'golden') return { error: 'This agent has no stored inputs to test on: use Try it instead.' };
  const { active, versions } = await promptVersions(db, role);
  const row = versions.find((x) => x.version === v);
  if (!row || !['draft', 'checked'].includes(row.status)) return { error: 'Only a draft can be tested.' };
  const s = await radarSettings(db);
  const p = await prompts(db, s);
  const q = { ...p, text: { ...p.text }, version: { ...p.version } };
  if (role === 'charter') q.charter = row.text;
  else { q.text[role] = row.text; q.version[role] = v; }
  const c = { db, ai: env.AI, s, p: q, runId: 0, did: [], errors: [], budget: num(s, 'daily_neurons') };
  let res;
  try {
    res = role === 'scout' ? await testScout(c) : role === 'challenger' ? await testChallenger(c) : await testAnalyst(c);
  } catch (e) {
    return { error: `The test stopped: ${clip(String(e?.message ?? e), 300)}` };
  }
  if (res.error) return res;
  const result = { ...res, against: active, version: v, at: new Date().toISOString().slice(0, 19).replace('T', ' '), usable: res.answered > 0 && res.answered >= res.failed };
  await db.batch([
    db.prepare(`UPDATE radar_prompt_history SET status = 'checked', check_json = ?, checked_at = datetime('now') WHERE role = ? AND version = ? AND status IN ('draft', 'checked')`).bind(JSON.stringify(result), role, v),
    db.prepare(`INSERT INTO radar_prompt_changes (role, from_v, to_v, kind, note, metrics_json) VALUES (?, ?, ?, 'test', ?, ?)`)
      .bind(role, active, v, `Performance test of v${v} on ${res.cases} past article${res.cases === 1 ? '' : 's'}: ${res.answered} answered, ${res.failed} failed, ${Math.round(res.neurons)} neurons.`, JSON.stringify(res.metrics)),
  ]);
  return result;
}

async function testScout(c) {
  const { db, s } = c;
  const pick = (where) => db.prepare(`SELECT i.id, i.title, i.snippet, i.published_at, i.status, i.score, s.name AS source, s.kind, s.weight FROM radar_items i
    LEFT JOIN radar_sources s ON s.id = i.source_id WHERE i.scout_json IS NOT NULL AND ${where} ORDER BY ${fbFirst('scout')} LIMIT ?`).bind(TEST_SIZE.scout / 2).all();
  const rows = [...(await pick(`i.status NOT IN ('low', 'noise', 'new', 'error')`)).results, ...(await pick(`i.status IN ('low', 'noise')`)).results];
  if (!rows.length) return { error: 'No scouted article yet to test on.' };
  const fb = await fbOf(db, 'scout', rows.map((r) => Number(r.id)));
  const threshold = num(s, 'scout_threshold');
  let out;
  try {
    out = await scoutCall(c, rows.map(scoutLine), { test: true });
  } catch (e) {
    return { error: `The scout gave no usable answer: ${clip(String(e?.message ?? e), 200)}` };
  }
  const byId = new Map((out.data.items ?? []).map((x) => [Number(x.id), x]));
  const lines = [];
  let answered = 0, failed = 0, same = 0, fbRight = 0, fbN = 0;
  const shifts = [], passBefore = [], passAfter = [];
  for (const r of rows) {
    const before = !['low', 'noise'].includes(String(r.status));
    passBefore.push(before ? 1 : 0);
    const x = byId.get(Number(r.id));
    const f = fb.get(Number(r.id));
    if (!x) { failed++; lines.push({ id: r.id, title: r.title, before: before ? `Passed (${n1(r.score)})` : `Left out (${n1(r.score)})`, after: 'No answer', same: null, feedback: f }); continue; }
    answered++;
    const score = scoutScore(x, r.weight);
    const after = !x.noise && score >= threshold;
    passAfter.push(after ? 1 : 0);
    if (after === before) same++;
    if (r.score != null) shifts.push(Math.abs(score - Number(r.score)));
    // The editor said the scout was right or wrong about this item: a draft that flips a wrong call fixes it.
    if (f) { fbN++; if ((f.verdict === 'good') === (after === before)) fbRight++; }
    lines.push({ id: r.id, title: r.title, before: before ? `Passed (${n1(r.score)})` : `Left out (${n1(r.score)})`, after: `${after ? 'Passes' : x.noise ? 'Noise' : 'Left out'} (${n1(score)})`, same: after === before, feedback: f });
  }
  const metrics = [
    { label: 'Usable answers', before: `${rows.length} of ${rows.length}`, after: `${answered} of ${rows.length}` },
    { label: 'Articles passed to the analyst', before: pctTxt(share(sum(passBefore), passBefore.length)), after: pctTxt(share(sum(passAfter), passAfter.length)) },
    { label: 'Same decision as recorded', before: '', after: pctTxt(share(same, answered)) },
    { label: 'Average score change', before: '', after: shifts.length ? `${avg(shifts)} points` : '–' },
    ...(fbN ? [{ label: 'Agrees with your corrections', before: '', after: `${fbRight} of ${fbN}` }] : []),
    { label: 'Neurons', before: '', after: String(Math.round(out.neurons ?? 0)) },
  ];
  return { cases: rows.length, answered, failed, neurons: Number(out.neurons ?? 0), metrics, lines };
}

async function testAnalyst(c) {
  const { db } = c;
  const pick = (keep) => db.prepare(`SELECT i.*, s.name AS source, s.kind FROM radar_items i LEFT JOIN radar_sources s ON s.id = i.source_id
    WHERE i.analysis_json IS NOT NULL AND json_extract(i.analysis_json, '$.keep') = ? ORDER BY ${fbFirst('analyst')} LIMIT ?`).bind(keep, TEST_SIZE.analyst / 2).all();
  const rows = [...(await pick(1)).results, ...(await pick(0)).results];
  if (!rows.length) return { error: 'No analysed article yet to test on.' };
  const fb = await fbOf(db, 'analyst', rows.map((r) => Number(r.id)));
  const lines = [];
  let answered = 0, failed = 0, same = 0, neurons = 0, fbRight = 0, fbN = 0;
  const conf = [], keptBefore = [], keptAfter = [], quoted = [];
  for (const r of rows) {
    const before = parse(r.analysis_json, {});
    const b = before.keep === true;
    keptBefore.push(b ? 1 : 0);
    const f = fb.get(Number(r.id));
    let out = null;
    try { out = await analyseItem(c, r, { test: true, only: 'analyst' }); } catch { out = null; }
    if (!out) { failed++; lines.push({ id: r.id, title: r.title, before: b ? 'Kept' : 'Dropped', after: 'No answer', same: null, feedback: f }); continue; }
    answered++;
    neurons += Number(out.neurons ?? 0);
    const a = out.analysis.keep === true;
    keptAfter.push(a ? 1 : 0);
    if (a === b) same++;
    if (a) quoted.push((out.analysis.evidence ?? []).length ? 1 : 0);
    const cf = { low: 1, medium: 2, high: 3 }[String(out.analysis.confidence ?? '').toLowerCase()];
    if (cf) conf.push(cf);
    if (f) { fbN++; if ((f.verdict === 'good') === (a === b)) fbRight++; }
    lines.push({ id: r.id, title: r.title, before: b ? 'Kept' : 'Dropped', after: `${a ? 'Kept' : 'Dropped'}${a ? `, ${(out.analysis.evidence ?? []).length} quote${(out.analysis.evidence ?? []).length === 1 ? '' : 's'} found` : ''}`, same: a === b, feedback: f, signal: clip(out.analysis.signal, 160) });
  }
  const metrics = [
    { label: 'Usable answers', before: `${rows.length} of ${rows.length}`, after: `${answered} of ${rows.length}` },
    { label: 'Signals kept', before: pctTxt(share(sum(keptBefore), keptBefore.length)), after: pctTxt(share(sum(keptAfter), keptAfter.length)) },
    { label: 'Same decision as recorded', before: '', after: pctTxt(share(same, answered)) },
    { label: 'Kept signals with a quote found in the article', before: '', after: quoted.length ? pctTxt(share(sum(quoted), quoted.length)) : '–' },
    ...(conf.length ? [{ label: 'Average confidence (1 low, 3 high)', before: '', after: String(avg(conf)) }] : []),
    ...(fbN ? [{ label: 'Agrees with your corrections', before: '', after: `${fbRight} of ${fbN}` }] : []),
    { label: 'Neurons', before: '', after: String(Math.round(neurons)) },
  ];
  return { cases: rows.length, answered, failed, neurons, metrics, lines };
}

async function testChallenger(c) {
  const { db } = c;
  const rows = (await db.prepare(`SELECT i.*, s.name AS source, s.kind FROM radar_items i LEFT JOIN radar_sources s ON s.id = i.source_id
    WHERE i.challenge_json IS NOT NULL AND i.analysis_json IS NOT NULL ORDER BY ${fbFirst('analyst')} LIMIT ?`).bind(TEST_SIZE.challenger).all()).results;
  if (!rows.length) return { error: 'No article the challenger has read yet to test on.' };
  const fb = await fbOf(db, 'analyst', rows.map((r) => Number(r.id)));
  const lines = [];
  let answered = 0, failed = 0, same = 0, neurons = 0;
  const keptBefore = [], keptAfter = [], issues = [];
  for (const r of rows) {
    const b = parse(r.challenge_json, {}).verdict === 'keep';
    keptBefore.push(b ? 1 : 0);
    let out = null;
    try { out = await challengeItem(c, r, parse(r.analysis_json, {}), { test: true }); } catch { out = null; }
    if (!out) { failed++; lines.push({ id: r.id, title: r.title, before: b ? 'Keep' : 'Drop', after: 'No answer', same: null, feedback: fb.get(Number(r.id)) }); continue; }
    answered++;
    neurons += Number(out.neurons ?? 0);
    const a = out.data.verdict === 'keep';
    keptAfter.push(a ? 1 : 0);
    if (a === b) same++;
    issues.push(Array.isArray(out.data.issues) ? out.data.issues.length : 0);
    lines.push({ id: r.id, title: r.title, before: b ? 'Keep' : 'Drop', after: `${a ? 'Keep' : 'Drop'}: ${clip(out.data.reason, 140)}`, same: a === b, feedback: fb.get(Number(r.id)) });
  }
  const metrics = [
    { label: 'Usable answers', before: `${rows.length} of ${rows.length}`, after: `${answered} of ${rows.length}` },
    { label: 'Signals let through', before: pctTxt(share(sum(keptBefore), keptBefore.length)), after: pctTxt(share(sum(keptAfter), keptAfter.length)) },
    { label: 'Same verdict as recorded', before: '', after: pctTxt(share(same, answered)) },
    { label: 'Issues raised per article', before: '', after: issues.length ? String(avg(issues)) : '–' },
    { label: 'Neurons', before: '', after: String(Math.round(neurons)) },
  ];
  return { cases: rows.length, answered, failed, neurons, metrics, lines };
}
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const n1 = (x) => (x == null ? '–' : String(Math.round(Number(x) * 10) / 10));
const pctTxt = (x) => (x == null ? '–' : `${x}%`);

// Test on a sample: the version in use and the chosen version on one input, side by side ----------------------
/**
 * Runs the version in use and version v of one agent on the same input, one call each (one only when v is in use).
 * Logged as test calls. Returns the two call ids (radar_calls) in the order [in use, chosen], 0 for a call that failed
 * before reaching a model, with its error.
 */
export async function runSample(env, db, role, v, input) {
  if (!isRole(role)) return { error: 'Unknown agent.' };
  const text = clean(input);
  if (text.length < 20) return { error: 'Paste an input first (what this agent receives in a run).' };
  const s = await radarSettings(db);
  const p = await prompts(db, s);
  const { active, versions } = await promptVersions(db, role, s);
  const row = versions.find((x) => x.version === v);
  if (!row) return { error: 'Version not found.' };
  const ext = EXT.get(role);
  if (ext && !ext.system) return { error: ext.noSample || 'This prompt cannot be tried from here.' };
  const runAs = callRoleOf(role);
  const sides = v === active ? [row] : [versions.find((x) => x.version === active), row];
  const out = [];
  for (const side of sides) {
    const charter = role === 'charter' ? side.text : p.charter;
    const own = role === 'charter' ? p.text.analyst : side.text;
    const t0 = Date.now();
    try {
      const r = await callModel(env.AI, db, ext ? {
        role: runAs, models: await ext.models(db), test: true, promptVersion: side.version, budget: ext.budget ? await ext.budget(db) : num(s, 'daily_neurons'), maxTokens: ext.maxTokens ?? 2000,
        ...(ext.schema ? { schema: ext.schema } : {}), system: await ext.system(side.text, db), user: text.slice(0, 24000),
      } : {
        role: runAs, models: p.models[runAs] ?? [], test: true, promptVersion: role === 'charter' ? p.version.analyst : side.version, budget: num(s, 'daily_neurons'), maxTokens: 3000,
        system: `${charter}\n\n${own}\n\nReply with one JSON object. No prose outside it.`, user: text.slice(0, 24000),
      });
      const last = await db.prepare(`SELECT id FROM radar_calls WHERE role = ? ORDER BY id DESC LIMIT 1`).bind(`test:${runAs}`).first();
      out.push({ version: side.version, call: Number(last?.id ?? 0), ms: r.ms ?? Date.now() - t0, neurons: r.neurons, model: r.model });
    } catch (e) {
      const last = await db.prepare(`SELECT id FROM radar_calls WHERE role = ? AND at >= datetime('now', '-2 minutes') ORDER BY id DESC LIMIT 1`).bind(`test:${runAs}`).first();
      out.push({ version: side.version, call: Number(last?.id ?? 0), error: clip(String(e?.message ?? e), 240) });
    }
  }
  return { sides: out };
}

// Figures from real use ------------------------------------------------------------------------------------------
/**
 * How each version did in real runs (test calls left out): calls, share that gave a usable answer, neurons and time
 * per call, and the editor's corrections on its work (right or wrong), matched to the call that produced the item.
 */
export async function versionStats(db, role) {
  if (role === 'charter') return [];
  const rows = (await db.prepare(`SELECT COALESCE(prompt_version, 0) AS v, COUNT(*) AS calls, SUM(ok) AS ok, AVG(neurons) AS neurons, SUM(neurons) AS total,
    AVG(ms) AS ms, AVG(tokens_out) AS tout, MIN(at) AS first, MAX(at) AS last FROM radar_calls WHERE role = ? GROUP BY 1 ORDER BY 1 DESC`).bind(callRoleOf(role)).all()).results;
  const fb = role in { scout: 1, analyst: 1, strategist: 1 } ? (await db.prepare(`SELECT f.verdict, (SELECT COALESCE(c.prompt_version, 0) FROM radar_calls c WHERE c.role = f.role AND c.ok = 1
    AND ((f.item_id IS NOT NULL AND c.item_id = f.item_id) OR (f.edition_id IS NOT NULL AND c.edition_id = f.edition_id)) AND c.at <= f.at ORDER BY c.id DESC LIMIT 1) AS v
    FROM radar_feedback f WHERE f.role = ?`).bind(role).all()).results : [];
  const by = new Map();
  for (const f of fb) {
    if (f.v == null) continue;
    const x = by.get(Number(f.v)) ?? { good: 0, wrong: 0 };
    if (f.verdict === 'good') x.good++; else x.wrong++;
    by.set(Number(f.v), x);
  }
  return rows.map((r) => ({ version: Number(r.v), calls: Number(r.calls), okShare: share(Number(r.ok), Number(r.calls)), neurons: Math.round(Number(r.neurons ?? 0)), total: Math.round(Number(r.total ?? 0)),
    ms: Math.round(Number(r.ms ?? 0)), tokensOut: Math.round(Number(r.tout ?? 0)), first: r.first, last: r.last, feedback: by.get(Number(r.v)) ?? { good: 0, wrong: 0 } }));
}

/** Calls, failures and neurons per agent per day over the last 30 days (test calls left out), for the Agents page. */
export async function agentUsage30(db) {
  const rows = (await db.prepare(`SELECT role, date(at) AS d, COUNT(*) AS calls, SUM(1 - ok) AS failed, SUM(neurons) AS neurons, AVG(ms) AS ms, MAX(at) AS last FROM radar_calls
    WHERE at >= date('now', '-29 days') AND role NOT LIKE 'test:%' GROUP BY 1, 2`).all()).results;
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10));
  const out = {};
  for (const r of rows) {
    const u = (out[r.role] ??= { calls: 0, failed: 0, neurons: 0, ms: [], last: null, series: new Array(30).fill(0) });
    if (!u.last || String(r.last) > u.last) u.last = String(r.last);
    u.calls += Number(r.calls);
    u.failed += Number(r.failed ?? 0);
    u.neurons += Number(r.neurons ?? 0);
    if (r.ms != null) u.ms.push(Number(r.ms));
    const i = days.indexOf(String(r.d));
    if (i >= 0) u.series[i] += Number(r.neurons ?? 0);
  }
  for (const u of Object.values(out)) { u.neurons = Math.round(u.neurons); u.ms = u.ms.length ? Math.round(avg(u.ms)) : null; u.series = u.series.map((x) => Math.round(x)); }
  return out;
}

/** Drafts waiting (draft or tested) per agent, for badges. */
export async function draftCounts(db) {
  const rows = (await db.prepare(`SELECT role, COUNT(*) AS n FROM radar_prompt_history WHERE status IN ('draft', 'checked') GROUP BY role`).all()).results;
  return Object.fromEntries(rows.map((r) => [r.role, Number(r.n)]));
}

/** A line diff of two prompt texts (prompts are a few dozen lines): [{ op: '=' | '+' | '-', text }]. */
export function lineDiff(a, b) {
  const x = String(a ?? '').split('\n');
  const y = String(b ?? '').split('\n');
  if (x.length * y.length > 400_000) return [...x.map((t) => ({ op: '-', text: t })), ...y.map((t) => ({ op: '+', text: t }))];
  const L = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { out.push({ op: '=', text: y[j] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: '-', text: x[i++] });
    else out.push({ op: '+', text: y[j++] });
  }
  while (i < x.length) out.push({ op: '-', text: x[i++] });
  while (j < y.length) out.push({ op: '+', text: y[j++] });
  return out;
}
