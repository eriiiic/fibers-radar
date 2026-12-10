/**
 * Radar settings page (/admin/radar/settings), built for people who are not technical: a five-week calendar of what
 * the radar will do, a spending meter, then the settings in plain words, grouped by the question they answer
 * (when it works, what it may spend, what makes the cut, publishing, sources), with the technical ones folded away.
 * Every change redraws the calendar and the meter before saving. The form posts the same fields as before, so
 * radarSettingsSave is unchanged. A setting a site adds that is not listed here appears under "Technical settings".
 */
import { esc } from './ui.js';

const FREE = 10000;
const DAY3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Weekday options in calendar order (Monday first), as the forms store them. */
const WEEK = [['1', 'Mon'], ['2', 'Tue'], ['3', 'Wed'], ['4', 'Thu'], ['5', 'Fri'], ['6', 'Sat'], ['0', 'Sun']];
const OFFSET = 7; // Bangkok, as the rest of the radar admin
const hourWord = (utc) => `${(Number(utc) + OFFSET) % 24}:00 in Bangkok (${String(utc).padStart(2, '0')}:00 UTC)`;
const EVERY = [['1', 'Every hour (24 times a day)'], ['2', 'Every 2 hours (12 times a day)'], ['3', 'Every 3 hours (8 times a day)'], ['4', 'Every 4 hours (6 times a day)'], ['6', 'Every 6 hours (4 times a day)'], ['8', 'Every 8 hours (3 times a day)'], ['12', 'Twice a day'], ['24', 'Once a day']];

/**
 * Plain words and the control for each setting the engine knows. `opts` turns a switch or a list into labelled
 * choices; `unit` follows a number; `range` draws the pass mark as a slider.
 */
export const WORDS = {
    enabled: { label: 'The radar is', hint: 'Paused: nothing runs on its own. You can still start a step by hand on the radar overview.', opts: [['on', 'Running'], ['off', 'Paused']] },
    edition_cadence: { label: 'A new edition comes out', opts: [['monthly', 'Once a month'], ['weekly', 'Every week']] },
    edition_week: { label: 'In which week of the month', opts: [['1', 'First'], ['2', 'Second'], ['3', 'Third'], ['4', 'Fourth'], ['last', 'Last']], only: 'monthly' },
    edition_day: { label: 'On which day', opts: WEEK },
    edition_hour: { label: 'From what time', hint: 'The editors start writing at this time; the draft is ready within the hour.', hours: true },
    work_days: { label: 'Days it reads the news', hint: 'It never reads on the edition day, so the whole allowance goes to writing.', days: true },
    work_every_hours: { label: 'How often on those days', hint: 'Collecting headlines is free and goes on every 30 minutes. This is how often the AI reads them.', every: true },
    daily_neurons: { label: 'Daily AI allowance', unit: 'neurons a day', hint: 'AI use is counted in neurons. The account gets 10,000 a day free, shared by every radar on it. Nothing runs past this figure; 0 means no limit.', step: 100 },
    edition_reserve: { label: 'Kept back for the edition', unit: 'neurons', hint: 'On edition day, reading stops this far below the allowance, so the editors always have room to write.', step: 100 },
    scout_calls_per_run: { label: 'News batches checked each time', unit: 'batches', hint: 'Each batch is one set of new headlines, about 170 neurons.' },
    analyse_per_run: { label: 'Articles studied in depth each time', unit: 'articles', hint: 'Each one is read in full, analysed and then challenged, about 80 neurons.' },
    scout_threshold: { label: 'How picky the first read is', hint: 'Every headline gets a mark out of 10 for relevance, staying power and novelty. Below this mark it is dropped.', range: [0, 10, 'Lets more through', 'Only the strongest'] },
    min_signals: { label: 'Signals needed before an edition', unit: 'signals', hint: 'With fewer, the editors wait for more news rather than write a thin edition.' },
    max_live_trends: { label: 'Most trends on the radar at once', unit: 'trends', hint: 'Past this, the editors merge or retire trends.' },
    max_age_days: { label: 'Ignore news older than', unit: 'days' },
    fetch_articles: { label: 'What the analyst reads', hint: 'The full article only where the site allows it. Nothing is republished.', opts: [['on', 'The full article'], ['off', 'Headline and summary only']] },
    auto_publish: { label: 'When an edition is ready', hint: 'Automatically: an edition that passes the reviewer goes out at once. Otherwise it waits in the review queue.', opts: [['off', 'Wait for my approval'], ['on', 'Publish automatically']] },
    public: { label: 'Who sees the radar pages', opts: [['on', 'Everyone who can open the site'], ['off', 'Admins only']] },
    deep_dive: { label: 'Big story of the edition', hint: 'When one story is covered far more widely than usual, the editors add a deeper analysis of it.', opts: [['on', 'Look for one'], ['off', 'Skip it']] },
    story_min_sources: { label: 'Sources that must cover a big story', unit: 'sources', off: ['deep_dive', 'off'] },
    sources_refresh: { label: 'Monthly source check-up', hint: 'Once a month the librarian drops dead or idle sources and suggests new ones that fill gaps. About two AI calls a month.', opts: [['on', 'On'], ['off', 'Off']] },
    sources_refresh_week: { label: 'In which week of the month', opts: [['1', 'First'], ['2', 'Second'], ['3', 'Third'], ['4', 'Fourth'], ['last', 'Last']], off: ['sources_refresh', 'off'] },
    sources_refresh_day: { label: 'On which day', opts: WEEK, off: ['sources_refresh', 'off'] },
    sources_auto_add: { label: 'New sources it finds', hint: 'Sources started straight away are read at a lower weight until they prove useful.', opts: [['off', 'Wait for my approval'], ['on', 'Start reading them']], off: ['sources_refresh', 'off'] },
    sources_drop_weeks: { label: 'Drop a source that cannot be reached for', unit: 'weeks', hint: 'It is paused with a note, never deleted; you can resume it on the sources page.', off: ['sources_refresh', 'off'] },
    sources_idle_months: { label: 'Drop a source with nothing useful for', unit: 'months', hint: '0 keeps idle sources.', off: ['sources_refresh', 'off'] },
    sources_idle_max: { label: 'Most idle sources dropped a month', unit: 'sources', off: ['sources_refresh', 'off'] },
    sources_add_max: { label: 'Most new sources added a month', unit: 'sources', off: ['sources_refresh', 'off'] },
    scout_batch: { label: 'Headlines in one batch', unit: 'headlines', hint: 'More per batch costs less but the reader pays less attention to each.' },
    sources_per_run: { label: 'Feeds collected every half hour', unit: 'feeds', hint: 'The hosting plan allows about 50 outside calls in one go.' },
    max_revisions: { label: 'Rewrite rounds allowed', unit: 'rounds', hint: 'How many times the editors may redo a draft the reviewer turns down.' },
};

/** The page's sections, in reading order. Keys not listed in any section go to "technical". */
export const SECTIONS = [
    { id: 'when', title: 'When the radar works', sub: 'The edition date, and the days and times it reads the news.', keys: ['enabled', 'edition_cadence', 'edition_week', 'edition_day', 'edition_hour', 'work_days', 'work_every_hours'] },
    { id: 'spend', title: 'What it may spend', sub: 'A daily ceiling on AI use, and how much reading each run does.', keys: ['daily_neurons', 'edition_reserve', 'scout_calls_per_run', 'analyse_per_run'], meter: true },
    { id: 'cut', title: 'What makes the cut', sub: 'How strict the radar is about what reaches an edition.', keys: ['scout_threshold', 'min_signals', 'max_live_trends', 'max_age_days', 'fetch_articles'] },
    { id: 'publish', title: 'Publishing', sub: 'Who approves an edition and who can read it.', keys: ['auto_publish', 'public', 'deep_dive', 'story_min_sources'] },
    { id: 'sources', title: 'Keeping sources fresh', sub: 'The monthly check-up of the news sources the radar reads.', keys: ['sources_refresh', 'sources_refresh_week', 'sources_refresh_day', 'sources_auto_add', 'sources_drop_weeks', 'sources_idle_months', 'sources_idle_max', 'sources_add_max'] },
    { id: 'technical', title: 'Technical settings', sub: 'Rarely changed. The defaults suit most cases.', keys: ['scout_batch', 'sources_per_run', 'max_revisions'], folded: true },
];

/**
 * What the radar will do on each of the next five weeks' days, and an estimate of a day's AI use. Self-contained
 * (no imports) because the page script runs the same function in the browser on every change.
 */
export function settingsPlan(s, nowMs, taken) {
    const n = (k, d) => { const x = Number(s[k]); return Number.isFinite(x) ? x : d; };
    const iso = (d) => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const w = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - w); const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y) / 864e5 + 1) / 7)).padStart(2, '0')}`; };
    const nth = (d, week) => { const date = d.getUTCDate(); if (String(week) === 'last') return date + 7 > new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); return Math.ceil(date / 7) === Number(week); };
    const editionDay = (d) => d.getUTCDay() === n('edition_day', 1) && (s.edition_cadence === 'weekly' || nth(d, s.edition_week ?? '1'));
    const refreshDay = (d) => s.sources_refresh === 'on' && d.getUTCDay() === n('sources_refresh_day', 3) && nth(d, s.sources_refresh_week ?? '2');
    const work = String(s.work_days ?? '').split(',').filter((x) => x !== '');
    const every = Math.max(0.5, n('work_every_hours', 6));
    const runs = Math.max(1, Math.floor(24 / every));
    const running = s.enabled !== 'off';
    const now = new Date(nowMs);
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const start = today - ((now.getUTCDay() + 6) % 7) * 864e5;
    const days = [];
    let next = null;
    for (let i = 0; i < 35; i++) {
        const d = new Date(start + i * 864e5);
        const ed = editionDay(d) && !taken.includes(iso(d));
        const kind = !running ? 'rest' : ed ? 'edition' : editionDay(d) ? 'done' : work.includes(String(d.getUTCDay())) ? 'read' : 'rest';
        const ms = d.getTime();
        if (ed && running && !next && ms + n('edition_hour', 1) * 36e5 >= nowMs) next = ms;
        days.push({ ms, day: d.getUTCDate(), month: d.getUTCMonth(), kind, refresh: running && refreshDay(d), past: ms < today, today: ms === today });
    }
    if (!next && running)
        for (let i = 35; i < 400 && !next; i++) { const d = new Date(start + i * 864e5); if (editionDay(d) && !taken.includes(iso(d))) next = d.getTime(); }
    const perRun = Math.max(1, n('scout_calls_per_run', 2)) * 170 + Math.max(1, n('analyse_per_run', 2)) * 80;
    return { days, next, runs, every, readDays: work.length, perDay: running && work.length ? runs * perRun : 0, cap: n('daily_neurons', 1000), reserve: n('edition_reserve', 600), running, hour: n('edition_hour', 1) };
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const fmt = (x) => Math.round(x).toLocaleString('en-US');

/** The calendar, the three facts beside it and the meter, from a plan. Also self-contained: the page script redraws them. */
export function settingsGlance(p, used) {
    const KIND = { edition: 'Edition', read: 'Reads', rest: 'Rest', done: 'Edition out' };
    const cells = p.days.map((d) => {
        const tag = d.past ? '' : d.kind === 'edition' ? `<b>Edition</b><i>${(p.hour + 7) % 24}:00</i>` : d.kind === 'read' ? `<i>${p.runs}&times;</i>` : d.kind === 'done' ? '<i>Already out</i>' : '';
        const label = d.past ? `${d.day} ${MON[d.month]}: past` : `${d.day} ${MON[d.month]}: ${KIND[d.kind]}${d.kind === 'read' ? `, ${p.runs} times` : ''}${d.refresh ? ', source check-up' : ''}`;
        return `<li class="rs-d ${d.past ? 'past' : `k-${d.kind}`}${d.today ? ' today' : ''}" aria-label="${label}"><span class="n">${d.day === 1 || d === p.days[0] ? `${d.day} ${MON[d.month]}` : d.day}</span>${tag}${d.refresh && !d.past ? '<s title="Source check-up">Sources</s>' : ''}</li>`;
    }).join('');
    const nx = p.next ? new Date(p.next) : null;
    const nextTxt = !p.running ? 'Paused' : nx ? `${WD[nx.getUTCDay()].slice(0, 3)} ${nx.getUTCDate()} ${MON[nx.getUTCMonth()]}` : 'Not scheduled';
    const readTxt = !p.running ? 'Not while paused' : p.readDays ? `${p.readDays === 7 ? 'Every day' : `${p.readDays} day${p.readDays === 1 ? '' : 's'} a week`}, ${p.runs === 1 ? 'once' : `${p.runs} times`} a day` : 'No day ticked';
    const usedPct = Math.min(100, (used / FREE) * 100);
    const capPct = p.cap > 0 ? Math.min(100, (p.cap / FREE) * 100) : 100;
    const estPct = Math.min(100, (p.perDay / FREE) * 100);
    const over = p.cap > 0 && p.perDay > p.cap;
    const meter = `<div class="rs-meter" role="img" aria-label="${fmt(used)} neurons used today; allowance ${p.cap > 0 ? fmt(p.cap) : 'no limit'}; a busy reading day needs about ${fmt(p.perDay)}; the free account limit is 10,000.">
<div class="bar"><span class="cap" style="width:${capPct}%"></span><span class="used" style="width:${usedPct}%"></span><span class="est" style="left:${estPct}%"></span></div>
<div class="scale"><span>0</span><span>${p.cap > 0 ? `Allowance ${fmt(p.cap)}` : 'No allowance set'}</span><span>10,000 free a day</span></div>
<ul class="key"><li><i class="used"></i>Used today: ${fmt(used)}</li><li><i class="cap"></i>This radar's allowance</li><li><i class="est"></i>A busy reading day: about ${fmt(p.perDay)}</li></ul>
${over ? `<p class="warn">A full reading day needs more than the allowance, so the last runs of the day will be skipped. Raise the allowance or read less often.</p>` : ''}</div>`;
    return {
        cal: `<ol class="rs-cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => `<li class="h" aria-hidden="true">${w}</li>`).join('')}${cells}</ol>`,
        facts: `<div class="rs-fact"><span>Next edition</span><b>${nextTxt}</b><em>${p.running && nx ? `${(p.hour + 7) % 24}:00 in Bangkok` : '&nbsp;'}</em></div>
<div class="rs-fact"><span>Reads the news</span><b>${readTxt}</b><em>${p.running ? `About ${fmt(p.perDay)} neurons a reading day` : '&nbsp;'}</em></div>
<div class="rs-fact"><span>AI used today</span><b>${fmt(used)} <small>of ${p.cap > 0 ? fmt(p.cap) : 'no limit'}</small></b><em>The account's free limit is 10,000</em></div>`,
        meter,
    };
}

// The controls ---------------------------------------------------------------------------------------------------

function control(d, val) {
    const w = WORDS[d.key] ?? {};
    const k = esc(d.key);
    const radios = (opts) => `<div class="rs-seg" role="radiogroup" aria-label="${esc(w.label ?? d.label)}">${opts.map(([o, l]) => `<label><input type="radio" name="${k}" value="${esc(o)}"${String(val) === o ? ' checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
    if (w.opts)
        return radios(w.opts);
    if (w.days)
        return `<input type="hidden" name="${k}" value=""><div class="rs-days">${WEEK.map(([o, l]) => `<label><input type="checkbox" name="${k}" value="${o}"${String(val).split(',').includes(o) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
    if (w.hours || w.every) {
        const list = w.hours ? Array.from({ length: 24 }, (_, h) => [String(h), hourWord(h)]) : EVERY;
        const has = list.some(([o]) => o === String(val));
        return `<select name="${k}">${has ? '' : `<option value="${esc(val)}" selected>${esc(val)}</option>`}${list.map(([o, l]) => `<option value="${o}"${o === String(val) ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    }
    if (w.range) {
        const [lo, hi, a, b] = w.range;
        return `<div class="rs-range"><input type="range" name="${k}" min="${lo}" max="${hi}" step="1" value="${esc(val)}" aria-describedby="h-${k}"><output>${esc(val)}</output><span>${a}</span><span>${b}</span></div>`;
    }
    if (d.kind === 'switch')
        return radios([['on', 'On'], ['off', 'Off']]);
    if (d.kind === 'select')
        return d.options.length <= 7 ? radios(d.options) : `<select name="${k}">${d.options.map(([o, l]) => `<option value="${esc(o)}"${o === String(val) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    if (d.kind === 'days')
        return `<input type="hidden" name="${k}" value=""><div class="rs-days">${d.options.map(([o, l]) => `<label><input type="checkbox" name="${k}" value="${esc(o)}"${String(val).split(',').includes(o) ? ' checked' : ''}><span>${esc(l.slice(0, 3))}</span></label>`).join('')}</div>`;
    const step = w.step ?? 1;
    return `<div class="rs-num"><button type="button" data-step="-${step}" aria-label="Less">&minus;</button><input type="number" name="${k}" min="0" step="any" inputmode="decimal" value="${esc(val)}"><button type="button" data-step="${step}" aria-label="More">+</button>${w.unit ? `<span class="u">${esc(w.unit)}</span>` : ''}</div>`;
}

function row(d, s) {
    const w = WORDS[d.key] ?? {};
    const val = s[d.key] ?? d.def;
    const hint = w.hint ?? (WORDS[d.key] ? '' : d.hint);
    const dep = w.only ? ` data-only="edition_cadence:${w.only}"` : w.off ? ` data-off="${esc(w.off.join(':'))}"` : '';
    const isDefault = String(val) === String(d.def);
    return `<div class="rs-row"${dep}><div class="rs-l"><span class="t" id="l-${esc(d.key)}">${esc(w.label ?? d.label)}</span>${hint ? `<span class="hint" id="h-${esc(d.key)}">${esc(hint)}</span>` : ''}${isDefault ? '' : `<span class="rs-def">Default: ${esc(defaultWord(d))}</span>`}</div><div class="rs-c">${control(d, val)}</div></div>`;
}

function defaultWord(d) {
    const w = WORDS[d.key] ?? {};
    if (w.opts)
        return w.opts.find(([o]) => o === String(d.def))?.[1] ?? d.def;
    if (w.hours)
        return hourWord(d.def);
    if (w.every)
        return EVERY.find(([o]) => o === String(d.def))?.[1] ?? `every ${d.def} hours`;
    if (w.days || d.kind === 'days') {
        const on = String(d.def).split(',');
        return on.length === 7 ? 'every day' : WEEK.filter(([o]) => on.includes(o)).map(([, l]) => l).join(', ');
    }
    if (d.kind === 'switch')
        return d.def === 'on' ? 'On' : 'Off';
    if (d.kind === 'select')
        return d.options.find(([o]) => o === String(d.def))?.[1] ?? d.def;
    return `${Number(d.def).toLocaleString('en-US')}${w.unit ? ` ${w.unit}` : ''}`;
}

/** The whole page body. `all` is every setting definition (schedule first), `s` the values in force. */
export function settingsBody({ all, s, taken, used, now = Date.now(), notice = '', sentence = '' }) {
    const byKey = new Map(all.map((d) => [d.key, d]));
    const listed = new Set(SECTIONS.flatMap((x) => x.keys));
    const extra = all.filter((d) => !listed.has(d.key));
    const plan = settingsPlan(s, now, taken);
    const g = settingsGlance(plan, used);
    const nav = SECTIONS.map((x) => `<a href="#rs-${x.id}">${esc(x.title)}</a>`).join('');
    const sections = SECTIONS.map((x) => {
        const defs = [...x.keys.map((k) => byKey.get(k)).filter(Boolean), ...(x.id === 'technical' ? extra : [])];
        if (!defs.length)
            return '';
        const rows = defs.map((d) => row(d, s)).join('');
        const head = `<div class="rs-sh"><h2>${esc(x.title)}</h2><p>${esc(x.sub)}</p></div>`;
        if (x.folded)
            return `<details class="rs-sec" id="rs-${x.id}"><summary>${head}<span class="rs-more">Show</span></summary>${rows}</details>`;
        return `<section class="rs-sec" id="rs-${x.id}">${head}${x.meter ? `<div class="rs-meterbox" data-meter>${g.meter}</div>` : ''}${rows}</section>`;
    }).join('');
    const data = JSON.stringify({ taken: [...taken], used, now }).replace(/</g, '\\u003c');
    return `${RS_STYLE}${notice}
<section class="rs-glance" aria-labelledby="rs-g">
<div class="rs-gh"><h2 id="rs-g">The next five weeks</h2><ul class="rs-legend"><li><i class="k-edition"></i>Edition day</li><li><i class="k-read"></i>Reads the news</li><li><i class="k-rest"></i>Rest</li><li><i class="k-src"></i>Source check-up</li></ul></div>
<div class="rs-gb"><div data-cal>${g.cal}</div><div class="rs-facts" data-facts>${g.facts}</div></div>
${sentence ? `<p class="rs-words">${esc(sentence)}</p>` : ''}
</section>
<div class="rs-wrap"><nav class="rs-nav" aria-label="Settings sections">${nav}</nav>
<form method="post" action="/admin/radar/settings/save" class="rs-form" id="rs-form">${sections}
<div class="rs-save"><span data-dirty>Changes apply from the next half-hourly check.</span><button type="reset" class="sm">Undo changes</button><button type="submit" class="primary">Save changes</button></div>
</form></div>
<script type="application/json" id="rs-data">${data}</script>
<script>${RS_SCRIPT}</script>`;
}

// Look and behaviour -------------------------------------------------------------------------------------------------

const RS_STYLE = `<style>
.rs-glance{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px 22px 18px;margin-bottom:22px}
.rs-gh{display:flex;flex-wrap:wrap;gap:8px 24px;align-items:baseline;justify-content:space-between;margin-bottom:14px}
.rs-gh h2,.rs-sh h2{font:500 21px/1.2 var(--serif);margin:0;color:var(--ink)}
.rs-legend{display:flex;flex-wrap:wrap;gap:6px 16px;list-style:none;margin:0;padding:0;font-size:12.5px;color:var(--ink-2)}
.rs-legend li{display:inline-flex;gap:6px;align-items:center}.rs-legend i{width:12px;height:12px;border-radius:3px;display:inline-block}
.rs-legend .k-edition{background:var(--blue)}.rs-legend .k-read{background:var(--card);box-shadow:inset 0 0 0 1px var(--line-2),inset 0 -3px 0 var(--green)}.rs-legend .k-rest{background:var(--sunk);box-shadow:inset 0 0 0 1px var(--line)}.rs-legend .k-src{background:none;box-shadow:inset 0 0 0 2px var(--amber)}
.rs-gb{display:grid;grid-template-columns:minmax(0,1fr) 250px;gap:22px;align-items:start}
.rs-cal{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
.rs-cal .h{font-size:11.5px;color:var(--muted);font-weight:600;padding:0 6px 2px}
.rs-d{position:relative;min-height:54px;border-radius:7px;padding:6px 7px;display:flex;flex-direction:column;gap:2px;background:var(--sunk);box-shadow:inset 0 0 0 1px var(--line);font-size:12px;color:var(--muted)}
.rs-d .n{font:500 15px/1 var(--serif);color:var(--ink-2);font-variant-numeric:tabular-nums}
.rs-d i{font-style:normal}.rs-d b{font-weight:600}
.rs-d.k-read{background:var(--card);box-shadow:inset 0 0 0 1px var(--line-2);color:var(--green)}.rs-d.k-read::after{content:'';position:absolute;left:7px;right:7px;bottom:6px;height:3px;border-radius:2px;background:var(--green);opacity:.55}
.rs-d.k-read i{margin-top:auto;margin-bottom:5px;font-weight:600;font-size:12px}
.rs-d.k-edition{background:var(--blue);box-shadow:none;color:var(--on-blue)}.rs-d.k-edition .n{color:var(--on-blue)}.rs-d.k-edition b{margin-top:auto;font-size:12.5px}.rs-d.k-edition i{opacity:.85;font-size:11.5px}
.rs-d.k-done{color:var(--muted)}.rs-d.k-done i{margin-top:auto;font-size:11px}
.rs-d s{text-decoration:none;position:absolute;top:5px;right:5px;font-size:10.5px;font-weight:600;color:var(--amber);border:1.5px solid var(--amber);border-radius:5px;padding:0 4px;background:var(--card)}
.rs-d.past{opacity:.45;box-shadow:none}.rs-d.today{outline:2px solid var(--ink);outline-offset:1px}
.rs-facts{display:flex;flex-direction:column;gap:0;border-left:1px solid var(--line);padding-left:20px}
.rs-fact{padding:9px 0;border-bottom:1px solid var(--line)}.rs-fact:last-child{border-bottom:0}
.rs-fact span{display:block;font-size:12.5px;color:var(--muted)}.rs-fact b{display:block;font:500 21px/1.25 var(--serif);color:var(--ink);margin:2px 0}.rs-fact b small{font:400 14px var(--sans);color:var(--muted)}.rs-fact em{font-style:normal;font-size:12.5px;color:var(--ink-2)}
.rs-words{margin:14px 0 0;font-size:13px;color:var(--muted);max-width:110ch}
.rs-wrap{display:grid;grid-template-columns:200px minmax(0,1fr);gap:26px;align-items:start}
.rs-nav{position:sticky;top:100px;display:flex;flex-direction:column;gap:2px;font-size:13.5px}
.rs-nav a{color:var(--ink-2);text-decoration:none;padding:7px 10px;border-radius:7px;border-left:2px solid transparent}.rs-nav a:hover{background:var(--hover);color:var(--ink)}.rs-nav a.on{color:var(--ink);font-weight:600;background:var(--hover)}
.rs-form{min-width:0}
.rs-sec{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:4px 22px 6px;margin-bottom:16px;scroll-margin-top:100px}
.rs-sh{padding:16px 0 12px}.rs-sh p{margin:4px 0 0;color:var(--muted);font-size:13.5px}
details.rs-sec summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:12px}details.rs-sec summary::-webkit-details-marker{display:none}
.rs-more{font-size:13px;font-weight:600;color:var(--blue)}details[open] .rs-more{font-size:0}details[open] .rs-more::after{content:'Hide';font-size:13px}
.rs-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:8px 28px;padding:15px 0;border-top:1px solid var(--line);align-items:center}
.rs-row[hidden]{display:none}.rs-row.dim{opacity:.45}
.rs-l .t{display:block;font-weight:600;font-size:14px;color:var(--ink)}.rs-l .hint{display:block;margin-top:3px;font-size:12.5px;line-height:1.45;max-width:60ch}
.rs-def{display:inline-block;margin-top:6px;font-size:11.5px;color:var(--ink-2);background:var(--chip);border-radius:5px;padding:1px 6px}
.rs-seg{display:inline-flex;flex-wrap:wrap;gap:4px;background:var(--chip);border-radius:9px;padding:3px}
.rs-seg label{position:relative;font-weight:500}.rs-seg input{position:absolute;opacity:0;pointer-events:none}
.rs-seg span{display:block;padding:7px 13px;border-radius:7px;font-size:13px;color:var(--ink-2);cursor:pointer;white-space:nowrap}
.rs-seg span:hover{color:var(--ink)}.rs-seg input:checked+span{background:var(--card);color:var(--ink);font-weight:600;box-shadow:0 0 0 1px var(--line-2)}
.rs-seg input:focus-visible+span,.rs-days input:focus-visible+span{outline:2px solid var(--blue);outline-offset:1px}
.rs-days{display:flex;flex-wrap:wrap;gap:6px}.rs-days label{position:relative}.rs-days input{position:absolute;opacity:0;pointer-events:none}
.rs-days span{display:block;min-width:46px;text-align:center;padding:8px 0;border-radius:8px;font-size:13px;font-weight:600;border:1px solid var(--line-2);color:var(--muted);cursor:pointer}
.rs-days input:checked+span{background:var(--green-50);border-color:var(--green-b);color:var(--green)}
.rs-num{display:inline-flex;align-items:center;gap:0}.rs-num input{width:92px;text-align:center;border-radius:0;font-variant-numeric:tabular-nums;-moz-appearance:textfield}.rs-num input::-webkit-inner-spin-button{-webkit-appearance:none}
.rs-num button{display:inline-flex;align-items:center;justify-content:center;width:38px;min-width:38px;height:38px;min-height:38px;padding:0;font-size:17px;line-height:1;background:var(--chip);border:1px solid var(--line-2);color:var(--ink)}.rs-num button:first-child{border-radius:8px 0 0 8px;border-right:0}.rs-num button:nth-of-type(2){border-radius:0 8px 8px 0;border-left:0}
.rs-num input{height:38px;margin:0;border:1px solid var(--line-2)}.rs-num .u{margin-left:10px;font-size:13px;color:var(--muted)}
.rs-c select{max-width:100%}
.rs-range{display:grid;grid-template-columns:1fr auto;gap:2px 14px;align-items:center;max-width:420px}.rs-range input{width:100%;accent-color:var(--blue)}.rs-range output{font:500 22px var(--serif);color:var(--ink);min-width:2ch;text-align:right;font-variant-numeric:tabular-nums}
.rs-range span{font-size:12px;color:var(--muted);grid-row:2}.rs-range span:last-child{text-align:right;grid-column:1}
.rs-range span:nth-of-type(1){grid-column:1;justify-self:start}.rs-range span:nth-of-type(2){grid-column:1;justify-self:end;margin-top:-17px}
.rs-meterbox{padding:4px 0 16px}
.rs-meter .bar{position:relative;height:14px;border-radius:7px;background:var(--sunk);box-shadow:inset 0 0 0 1px var(--line);overflow:visible}
.rs-meter .cap{position:absolute;left:0;top:0;bottom:0;border-radius:7px;background:var(--blue-50);box-shadow:inset 0 0 0 1px var(--blue-100)}
.rs-meter .used{position:absolute;left:0;top:3px;bottom:3px;border-radius:5px;background:var(--blue);margin-left:3px;max-width:calc(100% - 6px)}
.rs-meter .est{position:absolute;top:-5px;bottom:-5px;width:2px;background:var(--ink);transform:translateX(-1px)}
.rs-meter .scale{display:flex;justify-content:space-between;font-size:11.5px;color:var(--muted);margin-top:5px}
.rs-meter .key{display:flex;flex-wrap:wrap;gap:4px 18px;list-style:none;margin:8px 0 0;padding:0;font-size:12.5px;color:var(--ink-2)}.rs-meter .key li{display:inline-flex;gap:6px;align-items:center}
.rs-meter .key i{display:inline-block;width:12px;height:12px;border-radius:3px}.rs-meter .key .used{background:var(--blue)}.rs-meter .key .cap{background:var(--blue-50);box-shadow:inset 0 0 0 1px var(--blue-100)}.rs-meter .key .est{width:2px;height:14px;background:var(--ink);border-radius:0}
.rs-meter .warn{margin:10px 0 0;font-size:13px;color:var(--amber);background:var(--amber-50);border-radius:8px;padding:8px 12px}
.rs-save{position:sticky;bottom:0;z-index:5;display:flex;gap:10px;align-items:center;justify-content:flex-end;padding:12px 16px;margin:0 0 8px;background:var(--card);border:1px solid var(--line-2);border-radius:12px}
.rs-save [data-dirty]{margin-right:auto;font-size:13px;color:var(--muted)}.rs-save.dirty [data-dirty]{color:var(--amber);font-weight:600}
@media (max-width:1000px){.rs-gb{grid-template-columns:1fr}.rs-facts{border-left:0;padding-left:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.rs-fact{border-bottom:0;padding:0}.rs-wrap{grid-template-columns:1fr}.rs-nav{position:static;flex-direction:row;overflow-x:auto;scrollbar-width:none}.rs-nav a{white-space:nowrap}}
@media (max-width:640px){.rs-glance,.rs-sec{padding-left:14px;padding-right:14px}.rs-facts{grid-template-columns:1fr}.rs-d{min-height:48px;padding:4px}.rs-d .n{font-size:13px}.rs-d i,.rs-d b{font-size:10px!important}.rs-d s{font-size:0;width:8px;height:8px;padding:0;border-radius:50%;background:var(--amber)}.rs-row{grid-template-columns:1fr}.rs-seg span{padding:8px 11px}.rs-save{flex-wrap:wrap}.rs-save [data-dirty]{flex-basis:100%}}
@media (prefers-reduced-motion:no-preference){.rs-d,.rs-meter .cap,.rs-meter .est{transition:background-color .2s,width .25s,left .25s}}
</style>`;

const RS_SCRIPT = `(()=>{const plan=${settingsPlan.toString()};const glance=${settingsGlance.toString()};const MON=${JSON.stringify(MON)},WD=${JSON.stringify(WD)},FREE=${FREE},fmt=${fmt.toString()};
const f=document.getElementById('rs-form');if(!f)return;const data=JSON.parse(document.getElementById('rs-data').textContent);const save=f.querySelector('.rs-save');
const vals=()=>{const o={};const fd=new FormData(f);for(const k of new Set(fd.keys())){const all=fd.getAll(k).map(String);o[k]=f.querySelector('input[type=checkbox][name="'+k+'"]')?all.filter(Boolean).join(','):all[all.length-1]}return o};
const first=JSON.stringify(vals());
const draw=()=>{const s=vals();const p=plan(s,data.now,data.taken);const g=glance(p,data.used);document.querySelector('[data-cal]').innerHTML=g.cal;document.querySelector('[data-facts]').innerHTML=g.facts;const m=document.querySelector('[data-meter]');if(m)m.innerHTML=g.meter;
f.querySelectorAll('[data-only]').forEach(r=>{const[k,v]=r.dataset.only.split(':');const hide=s[k]!==v;r.hidden=hide;r.querySelectorAll('input,select').forEach(i=>i.disabled=hide)});
f.querySelectorAll('[data-off]').forEach(r=>{const[k,v]=r.dataset.off.split(':');r.classList.toggle('dim',s[k]===v)});
f.querySelectorAll('.rs-range').forEach(r=>{r.querySelector('output').textContent=r.querySelector('input').value});
const dirty=JSON.stringify(s)!==first;save.classList.toggle('dirty',dirty);save.querySelector('[data-dirty]').textContent=dirty?'You have unsaved changes.':'Changes apply from the next half-hourly check.'};
f.addEventListener('input',draw);f.addEventListener('change',draw);f.addEventListener('reset',()=>setTimeout(draw));
f.addEventListener('click',e=>{const b=e.target.closest('[data-step]');if(!b)return;const i=b.parentNode.querySelector('input');const st=Number(b.dataset.step);i.value=String(Math.max(0,Math.round(((Number(i.value)||0)+st)/Math.abs(st))*Math.abs(st)));draw()});
addEventListener('beforeunload',e=>{if(save.classList.contains('dirty')&&!f.dataset.sending){e.preventDefault();e.returnValue=''}});f.addEventListener('submit',()=>{f.dataset.sending='1'});
const links=[...document.querySelectorAll('.rs-nav a')];if('IntersectionObserver'in window){const io=new IntersectionObserver(es=>{es.forEach(en=>{if(en.isIntersecting)links.forEach(a=>a.classList.toggle('on',a.getAttribute('href')==='#'+en.target.id))})},{rootMargin:'-20% 0px -70% 0px'});document.querySelectorAll('.rs-sec').forEach(s=>io.observe(s))}
document.querySelectorAll('.rs-nav a[href="#rs-technical"]').forEach(a=>a.addEventListener('click',()=>{const d=document.getElementById('rs-technical');if(d)d.open=true}));
draw()})();`;
