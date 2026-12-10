// The visual cues shared by the companies list and a company page: arrows for a direction, the signal and posture
// tags, relevance dots, the trend cell of the list and the "at a glance" strip above a company's latest results.
// Every arrow travels with a word or a number, so colour is never the only cue.
import { money, sparkSvg } from './results.js';
import { POSTURES, SIGNALS } from './strategy.js';
import { esc } from '../admin-kit/radar-public.js';

const PATH = {
  up: 'M5 15 15 5M8 5h7v7', down: 'M5 5l10 10M15 8v7H8', flat: 'M3 10h13M12 6l4 4-4 4',
  turn: 'M15 7a6 6 0 1 0 1 5M15 3v4h-4', out: 'M8 4H4v12h12v-4M11 3h6v6M17 3l-8 8',
};
/** A direction arrow (up, down, flat, turn, out), drawn in the current colour. */
export const arrow = (d, label = '') => `<svg class="ar ar--${d}" viewBox="0 0 20 20" width="14" height="14"${label ? ` role="img" aria-label="${esc(label)}"` : ' aria-hidden="true"'}><path d="${PATH[d] ?? PATH.flat}"/></svg>`;

const SIG_ICON = {
  threat: '<path d="M7 1.2 13 12.4H1Z" class="ic-f"/><path d="M7 5v3.6M7 10.2v.2" class="ic-m"/>',
  opportunity: '<circle cx="7" cy="7" r="6" class="ic-f"/><path d="M7 4v6M4 7h6" class="ic-m"/>',
  watch: '<circle cx="7" cy="7" r="6" class="ic-f"/><circle cx="7" cy="7" r="2" class="ic-d"/>',
};
/** The signal for us (threat, opportunity, watch): icon and word. */
export const signalTag = (s) => (SIGNALS[s] ? `<span class="sg sg--${s}"><svg viewBox="0 0 14 14" width="13" height="13" aria-hidden="true">${SIG_ICON[s]}</svg>${SIGNALS[s]}</span>` : '');

const POSTURE_DIR = { grow: 'up', defend: 'flat', retrench: 'down', pivot: 'turn', outsource: 'out' };
/** The company's posture (growing, defending...), with its arrow. */
export const postureTag = (p) => (POSTURES[p] ? `<span class="pz pz--${p}">${arrow(POSTURE_DIR[p])}${POSTURES[p]}</span>` : '');

/** Relevance to us, 1 to 5, as dots with the number for screen readers. */
export const relDots = (n) => (n ? `<span class="rl" title="Relevance to us: ${n} of 5"><span class="sr">Relevance ${n} of 5</span>${[1, 2, 3, 4, 5].map((i) => `<i${i <= n ? ' class="on"' : ''}></i>`).join('')}</span>` : '');

/** Important for us: relevance 4 or 5. */
export const isKey = (p) => Number(p?.relevance) >= 4;

const pct = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d).replace(/\.0$/, '')}`;
const dirOf = (v, flat) => (v > flat ? 'up' : v < -flat ? 'down' : 'flat');

/** The change cell: arrow, signed value and what it compares with. */
function change(v, unit, vs, flat) {
  if (v === undefined || v === null) return '';
  const d = dirOf(v, flat);
  return `<span class="ch ch--${d}">${arrow(d)}${pct(v)}${unit}</span>${vs ? `<span class="ch__vs"> on ${esc(vs)}</span>` : ''}`;
}

/** The list's trend cell: revenue bars for the last quarters and the change on a year before. */
export function trendCell(g) {
  if (!g?.rev) return '';
  const d = g.rev.chg === undefined ? '' : dirOf(g.rev.chg, 1);
  return `<span class="tc${d ? ` tc--${d}` : ''}" title="Revenue, last ${g.rev.spark.length} periods to ${esc(g.rev.p)}${g.rev.vs ? `, change on ${esc(g.rev.vs)}` : ''}">${sparkSvg(g.rev.spark, 'bars')}${g.rev.chg === undefined ? '' : `<span class="ch ch--${d}">${arrow(d)}${pct(g.rev.chg)}%</span>`}</span>`;
}

const TONE = {
  up: ['Positive', 'up', 'up'], down: ['Negative', 'down', 'down'], flat: ['Steady', 'flat', 'even'],
  mixed: ['Mixed', 'turn', 'turn'], none: ['No guidance given', 'flat', 'even'],
};

/** The strip above the latest results: revenue, margin, the outlook's tone and our reading, one tinted tile each. */
export function glanceStrip(g, prof) {
  const tiles = [];
  if (g?.rev) {
    const d = g.rev.chg === undefined ? 'even' : { up: 'up', down: 'down', flat: 'even' }[dirOf(g.rev.chg, 1)];
    tiles.push(`<div class="gl__t gl--${d}"><p class="gl__k">Revenue, ${esc(g.rev.p)}</p><p class="gl__v">${esc(money(g.rev.v, g.rev.unit))}</p><p class="gl__c">${change(g.rev.chg, '%', g.rev.vs, 1) || '<span class="ch__vs">No earlier quarter to compare</span>'}</p>${sparkSvg(g.rev.spark, 'bars', 'gl__sp')}</div>`);
  }
  if (g?.mg) {
    const d = g.mg.chg === undefined ? 'even' : { up: 'up', down: 'down', flat: 'even' }[dirOf(g.mg.chg, 0.3)];
    tiles.push(`<div class="gl__t gl--${d}"><p class="gl__k">${esc(g.mg.name)}</p><p class="gl__v">${esc(String(g.mg.v))}%</p><p class="gl__c">${change(g.mg.chg, ' pts', g.mg.vs, 0.3)}</p>${sparkSvg(g.mg.spark, 'line', 'gl__sp')}</div>`);
  }
  if (g?.tone) {
    const [word, ar, tint] = TONE[g.tone.t];
    const n = [g.tone.up && `${g.tone.up} positive`, g.tone.dn && `${g.tone.dn} negative`].filter(Boolean).join(', ');
    tiles.push(`<div class="gl__t gl--${tint}"><p class="gl__k">Outlook</p><p class="gl__v">${arrow(ar)}${word}</p><p class="gl__c">${g.tone.why ? esc(g.tone.why) : ''}${n ? `<span class="ch__vs">${g.tone.why ? '. ' : ''}${n} in the outlook</span>` : ''}</p></div>`);
  }
  if (prof && (prof.signal || prof.posture)) {
    const tint = { threat: 'down', opportunity: 'up', watch: 'turn' }[prof.signal] ?? 'even';
    tiles.push(`<div class="gl__t gl--${tint}"><p class="gl__k">For us</p><p class="gl__v gl__v--tags">${signalTag(prof.signal)}${postureTag(prof.posture)}</p><p class="gl__c">${prof.relevance ? `${relDots(prof.relevance)} <span class="ch__vs">relevance ${prof.relevance} of 5</span>` : ''}</p>${prof.headline ? `<p class="gl__h">${esc(prof.headline)}</p>` : ''}</div>`);
  }
  if (!tiles.length) return '';
  return `<div class="gl" aria-label="At a glance">${tiles.join('')}</div><p class="gl__note">Changes worked out from the figures below. The outlook tone is the radar's reading of the company's own words.</p>`;
}
