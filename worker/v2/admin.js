// /admin/site: which front end the site shows (worker/v2/mode.js), and the daily cap on Ask the radar.
import { card, esc, notice, redirect } from '../admin-kit/index.js';
import { page } from '../admin/ui.js';
import { setRadarSetting } from '../admin-kit/radar-db.js';
import { FRONTENDS, SETTING, forgetFrontend, siteFrontend } from './mode.js';
import { ASK_DAILY, ASK_MODELS, askModel } from './ask.js';

const WHAT = {
  new: 'Menu column on the left; top bar with the unit switch, search, alerts bell and theme; five views (Brief, Trends, Peers, Companies, Markets) with tabs; a one-page monthly Brief; alerts as decisions behind the bell, Ask the radar, and company pages that open with the verdict.',
  classic: 'The earlier look: header, the unit and view bar, the navy title band on every page, and the radar home with the board of trends. Alerts, the results calendar and Ask stay reachable by their addresses.',
};

export async function sitePage(env, url, v, badges) {
  forgetFrontend();
  const cur = await siteFrontend(env.DB);
  const cap = (await env.DB.prepare(`SELECT value FROM radar_settings WHERE key = 'ask_daily'`).first().catch(() => null))?.value ?? String(ASK_DAILY);
  const used = (await env.DB.prepare(`SELECT value FROM radar_settings WHERE key = ?`).bind(`ask_count_${new Date().toISOString().slice(0, 10)}`).first().catch(() => null))?.value ?? '0';
  const model = await askModel(env.DB);
  const models = Object.entries(ASK_MODELS).map(([k, m]) => `<label style="display:flex;gap:10px;align-items:flex-start;padding:8px 12px;border-radius:8px;background:var(--sunk);margin:0 0 6px;cursor:pointer"><input type="radio" name="ask_model" value="${esc(k)}"${k === model ? ' checked' : ''} style="margin-top:4px"><span><b>${esc(m.label)}</b>${k === model ? ' <span class="muted">(in use)</span>' : ''}<br><span class="muted" style="font-size:13px">${esc(m.what)}</span></span></label>`).join('');
  const opts = Object.entries(FRONTENDS).map(([k, label]) => `<label style="display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:8px;background:var(--sunk);margin:0 0 8px;cursor:pointer"><input type="radio" name="frontend" value="${k}"${k === cur ? ' checked' : ''} style="margin-top:4px"><span><b>${esc(label)}</b>${k === cur ? ' <span class="muted">(in use)</span>' : ''}<br><span class="muted" style="font-size:13px">${esc(WHAT[k])}</span><br><a href="/radar?ui=${k}" target="_blank" rel="noopener" style="font-size:13px">Preview ${esc(label.toLowerCase())}</a></span></label>`).join('');
  const body = `${notice(url.searchParams.get('saved') ? 'Saved. Pages show the change within a minute.' : '')}
${card('Front end', `<form method="post" action="/admin/site/save">${opts}<button type="submit" class="sm primary">Use this front end</button></form>`, { sub: 'Both front ends read the same data. A preview link keeps that front end for you for a day; add ?ui=default to an address to go back to the one in use.' })}
${card('Ask the radar', `<form method="post" action="/admin/site/save"><input type="hidden" name="frontend" value="${cur}"><p class="muted" style="margin:0 0 8px">Each question is one call to the model below on Workers AI, from the same free daily allowance as the radar's agents. ${esc(used)} asked today.</p>${models}<label>Questions a day <input type="number" name="ask_daily" min="0" max="500" value="${esc(cap)}" style="width:90px"></label> <button type="submit" class="sm">Save</button></form>`, { sub: 'At 0, Ask answers with the facts it found, without the model. The whole Cloudflare account shares 10,000 free neurons a day with the radars, which use 5,000 to 8,500 on most days: keep this low.' })}`;
  return page(v, { title: 'Site look', body, badges, periodic: false });
}

export async function siteSave(request, env) {
  const fd = await request.formData();
  const f = String(fd.get('frontend') ?? '');
  if (FRONTENDS[f]) await setRadarSetting(env.DB, SETTING, f);
  const cap = fd.get('ask_daily');
  if (cap !== null && cap !== '' && Number.isFinite(Number(cap))) await setRadarSetting(env.DB, 'ask_daily', String(Math.max(0, Math.min(500, Math.round(Number(cap))))));
  const am = String(fd.get('ask_model') ?? '');
  if (ASK_MODELS[am]) await setRadarSetting(env.DB, 'ask_model', am);
  forgetFrontend();
  return redirect('/admin/site?saved=1');
}
