// Fibers Radar: the strategic dashboard at the top of /companies. Reads the JSON the Worker embeds in the page
// (#co-dash-data) and draws, with no library: the role filter, KPI tiles, key moves feed, insights, the positioning
// matrix (growth x margin, bubble = revenue), the competitive position heatmap, the company panel and a table view.
// Colours come from CSS custom properties in radar.css, so the light and dark themes switch without a redraw.
(function () {
  var el = document.getElementById('co-dash-data');
  var root = document.getElementById('co-dash');
  if (!el || !root) return;
  var D;
  try { D = JSON.parse(el.textContent); } catch (e) { return; }

  var ROLE = { customer: 'Customer', competitor: 'Competitor', both: 'Customer and competitor' };
  var POSTURE = { grow: 'Growing', defend: 'Defending', retrench: 'Retrenching', pivot: 'Pivoting', outsource: 'Outsourcing' };
  var SIGNAL = { threat: 'Threat', opportunity: 'Opportunity', watch: 'Watch' };
  var KIND = { capacity: 'Capacity added', closure: 'Plant closure', exit: 'Market exit', pivot: 'Pivot', deal: 'Deal', pricing: 'Pricing', cost: 'Cost squeeze', relocation: 'Moving production', demand: 'Demand shift' };
  var UNIT = { automotive: 'Mobility', lifestyle: 'Lifestyle', nonwovens: 'Nonwovens and hygiene' };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var SVGNS = 'http://www.w3.org/2000/svg';

  var state = { tab: 'position', role: '', impact: '', trend: '', showAll: false, sel: 'us', sort: 'avg', tsort: 'usd', tdir: -1, mx: 'competitor', zoom: null, hide: {}, units: true };
  var BU_NAME = { automotive: 'Mobility', lifestyle: 'Lifestyle', nonwovens: 'Hygiene' };
  var TR = D.trends || {};
  var bySlug = {};
  D.companies.forEach(function (c) { bySlug[c.slug] = c; });
  var names = D.names || {};

  // Small DOM helpers: text always goes in through textContent.
  function h(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) { if (attrs[k] == null || attrs[k] === false) continue; if (k === 'text') n.textContent = attrs[k]; else if (k === 'class') n.className = attrs[k]; else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]); else n.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function s(tag, attrs) { var n = document.createElementNS(SVGNS, tag); for (var k in attrs || {}) if (attrs[k] != null) n.setAttribute(k, attrs[k]); return n; }
  function pct(v) { return v == null ? 'n/a' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('en-GB', { maximumFractionDigits: 1 }) + '%'; }
  function pctPlain(v) { return v == null ? 'n/a' : (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('en-GB', { maximumFractionDigits: 1 }) + '%'; }
  function usd(v) { return v == null ? 'n/a' : 'USD ' + (v < 1 ? v.toFixed(2) : v.toLocaleString('en-GB', { maximumFractionDigits: 1 })) + 'bn'; }
  function day(d) { if (!d) return ''; var p = d.split('-'); return +p[2] + ' ' + MONTHS[+p[1] - 1] + ' ' + p[0]; }
  function median(a) { if (!a.length) return null; a = a.slice().sort(function (x, y) { return x - y; }); var m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
  function roleOk(role) { return !state.role || role === state.role || role === 'both'; }
  function icon(kind) {
    var g = s('svg', { width: 14, height: 14, viewBox: '0 0 14 14', 'aria-hidden': 'true', class: 'dash-ico' });
    if (kind === 'threat') { g.appendChild(s('path', { d: 'M7 1.2 13 12.4H1Z', class: 'dash-ico__fill' })); g.appendChild(s('path', { d: 'M7 5v3.6M7 10.2v.2', class: 'dash-ico__mark' })); }
    else if (kind === 'opportunity') { g.appendChild(s('circle', { cx: 7, cy: 7, r: 6, class: 'dash-ico__fill' })); g.appendChild(s('path', { d: 'M7 4v6M4 7h6', class: 'dash-ico__mark' })); }
    else { g.appendChild(s('circle', { cx: 7, cy: 7, r: 6, class: 'dash-ico__fill' })); g.appendChild(s('circle', { cx: 7, cy: 7, r: 2, class: 'dash-ico__dot' })); }
    return g;
  }
  function badge(kind) { return h('span', { class: 'dash-badge dash-badge--' + kind }, [icon(kind), SIGNAL[kind] || kind]); }

  // Tooltip: one per dashboard, positioned next to the pointer or the focused mark.
  var tip = h('div', { class: 'dash-tip', role: 'tooltip', hidden: '' });
  document.body.appendChild(tip);
  function showTip(lines, x, y) {
    tip.textContent = '';
    lines.forEach(function (l, i) { tip.appendChild(h(i === 0 ? 'strong' : 'span', { text: l })); });
    tip.hidden = false;
    var w = tip.offsetWidth, ht = tip.offsetHeight, vw = document.documentElement.clientWidth;
    var left = Math.min(Math.max(8, x + 14), vw - w - 8);
    var top = y - ht - 12 < window.scrollY + 4 ? y + 18 : y - ht - 12;
    tip.style.left = left + 'px'; tip.style.top = top + 'px';
  }
  function hideTip() { tip.hidden = true; }
  function tipAt(node, lines) {
    node.addEventListener('mousemove', function (e) { showTip(lines(), e.pageX, e.pageY); });
    node.addEventListener('mouseleave', hideTip);
    node.addEventListener('focus', function () { var r = node.getBoundingClientRect(); showTip(lines(), r.left + window.scrollX + r.width / 2, r.top + window.scrollY); });
    node.addEventListener('blur', hideTip);
  }

  // The companies on the matrix and in the table: those with a profile, in scope, role filter applied. Plus us.
  function profiled() { return D.companies.filter(function (c) { return c.p && roleOk(c.role); }); }
  // Us: the whole Fibers segment, or, when the page is for one business unit, that unit's own figures.
  function merge(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) if (b[k] != null) o[k] = b[k]; return o; }
  function ownUnit(u) { var b = D.own && D.own.bu && D.own.bu[u]; return b ? { slug: 'us-' + u, name: 'Us: ' + BU_NAME[u], short: BU_NAME[u], unit: u, role: 'us', units: [u], p: merge(D.own, b) } : null; }
  function own() { if (!D.own) return null; var u = D.bu && ownUnit(D.bu); return u ? merge(u, { slug: 'us', name: 'Us: ' + BU_NAME[D.bu] }) : { slug: 'us', name: String(D.own.name || 'Us').replace(/\bIVL\b/, 'Indorama Ventures'), role: 'us', units: [], p: D.own }; }
  function pick(slug) { return slug === 'us' ? own() : /^us-/.test(slug) ? ownUnit(slug.slice(3)) : bySlug[slug]; }

  // --- Layout --------------------------------------------------------------------------------------------------------
  // The page is a workspace (worker/companies/public.js): a sticky bar with the unit, role and search controls, and
  // tabs. This script fills the Position pane (root), the Moves and Companies slots, and the company side panel.
  var ws = document.getElementById('ws');
  var slotMoves = document.getElementById('slot-moves') || root;
  var slotCos = document.getElementById('slot-companies') || root;
  root.textContent = '';
  var roleBar = document.getElementById('ws-role') || h('div', { class: 'ws-seg ws-role', role: 'group', 'aria-label': 'Show' });
  roleBar.querySelectorAll('button').forEach(function (b) { b.onclick = function () { state.role = b.getAttribute('data-role'); draw(); syncUrl(); }; });
  var kpis = h('div', { class: 'dash-kpis' });
  var actCard = h('section', { class: 'dash-card dash-act', 'aria-labelledby': 'act-h' });
  var trCard = h('section', { class: 'dash-card dash-tr', 'aria-labelledby': 'tr-h' });
  var tlCard = h('section', { class: 'dash-card dash-tl', 'aria-labelledby': 'tl-h' });
  var foot = h('p', { class: 'dash-foot rd-faint' });
  var swotCard = h('section', { class: 'dash-card dash-swotc', 'aria-labelledby': 'swot-h' });
  var drillCard = h('section', { class: 'dash-card dash-drill', 'aria-labelledby': 'drill-h', 'aria-live': 'polite' });
  var mxCard = h('section', { class: 'dash-card dash-mx', 'aria-labelledby': 'mx-h' });
  var panel = h('div', { class: 'dash-panel', 'aria-live': 'polite' });
  var hmCard = h('section', { class: 'dash-card dash-hm', 'aria-labelledby': 'hm-h' });
  var keyCard = h('section', { class: 'dash-card dash-key', 'aria-labelledby': 'key-h' });
  var tblCard = h('section', { class: 'dash-card dash-tbl', 'aria-labelledby': 'tbl-h' });
  root.appendChild(h('div', { class: 'ws-pos' }, [h('div', { class: 'ws-pos__stand' }, [h('h2', { class: 'ws-h', text: 'Where we stand' }), kpis]), mxCard, actCard]));
  root.appendChild(hmCard);
  slotMoves.appendChild(h('div', { class: 'dash-row dash-row--feed' }, [swotCard, drillCard]));
  slotMoves.appendChild(h('div', { class: 'dash-row dash-row--radar' }, [trCard, tlCard]));
  slotMoves.appendChild(foot);
  slotCos.appendChild(keyCard);
  slotCos.appendChild(tblCard);

  // The side panel: one profile panel for every company, docked right (a full-screen sheet on a phone).
  var drawer = h('aside', { class: 'ws-drawer', id: 'ws-drawer', 'aria-label': 'Company profile', hidden: '' }, [
    h('button', { type: 'button', class: 'ws-drawer__x', 'aria-label': 'Close the profile', text: '×', onclick: function () { closeDrawer(); } }), panel]);
  document.body.appendChild(drawer);
  var lastFocus = null;
  function openDrawer() { if (drawer.hidden) lastFocus = document.activeElement; drawer.hidden = false; document.documentElement.classList.add('ws-open'); drawer.querySelector('.ws-drawer__x').focus({ preventScroll: true }); }
  function closeDrawer() { if (drawer.hidden) return; drawer.hidden = true; document.documentElement.classList.remove('ws-open'); state.sel = 'us'; drawMatrix(); drawHeatmap(); syncUrl(); if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true }); }

  // Tabs, and the state that a link carries (?tab=, ?role=, ?co=); the unit is ?bu= and reloads the page.
  var TABS = ['position', 'quarter', 'moves', 'companies', 'readings', 'numbers'];
  // The views are links in the site bar at the top; on this page they switch panes without reloading.
  var tabBtns = ws ? [].slice.call(document.querySelectorAll('.sb-views a[data-view]')).filter(function (a) { return TABS.indexOf(a.dataset.view) >= 0; }) : [];
  function showTab(id) {
    if (TABS.indexOf(id) < 0) id = 'position';
    state.tab = id;
    document.documentElement.setAttribute('data-ws-tab', id);
    tabBtns.forEach(function (b) { var on = b.dataset.view === id; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    TABS.forEach(function (t) { var p = document.getElementById('pane-' + t); if (p) p.classList.toggle('is-on', t === id); });
    if (id === 'position' || id === 'moves') { drawMatrix(); drawTimeline(); }
  }
  tabBtns.forEach(function (b) {
    b.addEventListener('click', function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault(); showTab(b.dataset.view); syncUrl();
    });
  });
  function syncUrl() {
    if (!window.history || !history.replaceState) return;
    var q = new URLSearchParams(location.search);
    [['tab', state.tab === 'position' ? '' : state.tab], ['role', state.role], ['co', state.sel !== 'us' && !drawer.hidden ? state.sel : '']].forEach(function (kv) { if (kv[1]) q.set(kv[0], kv[1]); else q.delete(kv[0]); });
    var s = q.toString();
    try { history.replaceState(null, '', location.pathname + (s ? '?' + s : '')); } catch (e) { /* a page with no address (a saved copy) */ }
    document.querySelectorAll('.sb-units a').forEach(function (a) { var u = new URL(a.href, location.href); if (state.tab && state.tab !== 'position') u.searchParams.set('tab', state.tab); else u.searchParams.delete('tab'); if (state.role) u.searchParams.set('role', state.role); else u.searchParams.delete('role'); a.href = u.pathname + u.search; });
  }

  // Search: a name from the list opens its profile when it has one, else its page. "/" focuses the box.
  var find = document.getElementById('ws-find');
  var slugOfName = {};
  document.querySelectorAll('#ws-names option').forEach(function (o) { slugOfName[o.value.toLowerCase()] = o.getAttribute('data-slug'); });
  function goTo(slug) { if (bySlug[slug] && bySlug[slug].p) { if (!roleOk(bySlug[slug].role)) { state.role = ''; draw(); } select(slug, true); } else location.href = '/companies/' + slug; }
  if (find) {
    find.addEventListener('change', function () { var sl = slugOfName[find.value.trim().toLowerCase()]; if (sl) { goTo(sl); find.value = ''; filterAll(''); } });
    find.addEventListener('input', function () { filterAll(find.value); });
    find.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var v = find.value.trim().toLowerCase(), sl = slugOfName[v];
      if (!sl) { var k = Object.keys(slugOfName).filter(function (n) { return n.indexOf(v) >= 0; }); if (k.length === 1) sl = slugOfName[k[0]]; else if (k.length > 1) { showTab('companies'); syncUrl(); return; } }
      if (sl) { e.preventDefault(); goTo(sl); find.value = ''; filterAll(''); }
    });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !drawer.hidden) { closeDrawer(); return; }
    var t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    if (e.key === '/' && !typing && find && find.offsetParent) { e.preventDefault(); find.focus(); }
  });

  // The full list (server table): live filter from the search box, "with a report read", sorting by column.
  var allT = document.getElementById('ws-all'), readOnly = document.getElementById('ws-read'), keyOnly = document.getElementById('ws-keyonly'), allSort = { col: -1, dir: 1 };
  function filterAll(text) {
    if (!allT) return;
    var v = String(text || '').trim().toLowerCase(), shown = 0;
    [].forEach.call(allT.tBodies[0].rows, function (r) {
      var ok = (!v || r.getAttribute('data-name').indexOf(v) >= 0) && (v || !readOnly || !readOnly.checked || +r.getAttribute('data-reports') > 0) && (v || !keyOnly || !keyOnly.checked || r.getAttribute('data-key') === '1');
      r.hidden = !ok; if (ok) shown++;
    });
    var em = document.querySelector('.ws-empty'); if (em) em.hidden = shown > 0;
  }
  [readOnly, keyOnly].forEach(function (x) { if (x) x.addEventListener('change', function () { filterAll(find ? find.value : ''); }); });
  if (allT) {
    allT.querySelectorAll('thead .dash-sort').forEach(function (b) {
      b.addEventListener('click', function () {
        var col = +b.getAttribute('data-col'), isNum = b.hasAttribute('data-num');
        allSort.dir = allSort.col === col ? -allSort.dir : (isNum ? -1 : 1); allSort.col = col;
        var rows = [].slice.call(allT.tBodies[0].rows);
        var val = function (r) { var c = r.cells[col]; return c.hasAttribute('data-v') ? c.getAttribute('data-v') : c.textContent.trim(); };
        rows.sort(function (x, y) { var a = val(x), c = val(y); return (isNum ? (+a - +c) : a.localeCompare(c)) * allSort.dir; });
        rows.forEach(function (r) { allT.tBodies[0].appendChild(r); });
        allT.querySelectorAll('thead th').forEach(function (th, i) { if (i === col) th.setAttribute('aria-sort', allSort.dir > 0 ? 'ascending' : 'descending'); else th.removeAttribute('aria-sort'); });
      });
    });
    allT.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[data-slug]'); if (!a) return; var sl = a.getAttribute('data-slug'); if (bySlug[sl] && bySlug[sl].p && !e.metaKey && !e.ctrlKey) { e.preventDefault(); goTo(sl); } });
    filterAll('');
  }

  function scoped() { return D.moves.filter(function (m) { return roleOk(m.role); }); }
  function trendChips(m) {
    if (!m.trends || !m.trends.length) return null;
    var p = h('p', { class: 'dash-chips' }, [h('span', { class: 'rd-faint', text: 'On the radar:' })]);
    m.trends.forEach(function (t) { if (TR[t]) p.appendChild(h('a', { class: 'dash-chip dash-chip--trend', href: '/radar/' + t, text: TR[t].name })); });
    return p.childNodes.length > 1 ? p : null;
  }

  // --- Radar trends under pressure: moves per trend, stacked by impact -------------------------------------------------
  var IMPACTS = ['threat', 'opportunity', 'watch'];
  function drawTrends() {
    trCard.textContent = '';
    trCard.appendChild(h('div', { class: 'dash-card__head' }, [h('h3', { id: 'tr-h', text: 'Radar trends these moves bear on' })]));
    var by = {};
    scoped().forEach(function (m) { (m.trends || []).forEach(function (t) { if (!TR[t]) return; by[t] = by[t] || { threat: 0, opportunity: 0, watch: 0, n: 0 }; by[t][m.impact]++; by[t].n++; }); });
    var rows = Object.keys(by).sort(function (a, b) { return by[b].n - by[a].n || by[b].threat - by[a].threat; }).slice(0, 8);
    if (!rows.length) { trCard.appendChild(h('p', { class: 'rd-faint', text: 'No move in this view is tied to a radar trend yet.' })); return; }
    trCard.appendChild(h('p', { class: 'dash-note', text: 'Each bar counts the moves tied to one trend of the radar. Click a bar to narrow the board above to those moves; the name opens the trend.' }));
    var leg = h('ul', { class: 'dash-legend' });
    IMPACTS.forEach(function (k) { leg.appendChild(h('li', null, [badge(k)])); });
    trCard.appendChild(leg);
    var max = Math.max.apply(null, rows.map(function (t) { return by[t].n; }));
    var list = h('ul', { class: 'dash-bars' });
    rows.forEach(function (t) {
      var bar = h('button', { type: 'button', class: 'dash-bar' + (state.trend === t ? ' is-on' : ''), 'aria-pressed': String(state.trend === t), 'aria-label': TR[t].name + ': ' + by[t].threat + ' threats, ' + by[t].opportunity + ' opportunities, ' + by[t].watch + ' to watch. Show these moves.', onclick: function () { state.trend = state.trend === t ? '' : t; drawTrends(); drawSwot(); drawDrill(); if (state.trend) swotCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } });
      IMPACTS.forEach(function (k) { if (by[t][k]) bar.appendChild(h('span', { class: 'dash-seg-b dash-seg-b--' + k, style: 'flex:' + by[t][k], text: String(by[t][k]) })); });
      var track = h('div', { class: 'dash-bar__track' }, [h('div', { style: 'width:' + Math.round(by[t].n / max * 100) + '%' }, [bar])]);
      tipAt(bar, function () { return [TR[t].name, by[t].threat + ' threats, ' + by[t].opportunity + ' opportunities, ' + by[t].watch + ' to watch', 'Radar ring: ' + (TR[t].ring || 'n/a')]; });
      list.appendChild(h('li', null, [h('a', { class: 'dash-bar__name', href: '/radar/' + t, text: TR[t].name }), track]));
    });
    trCard.appendChild(list);
  }

  // --- Timeline: when the moves happened, one lane per impact ----------------------------------------------------------
  function drawTimeline() {
    tlCard.textContent = '';
    tlCard.appendChild(h('div', { class: 'dash-card__head' }, [h('h3', { id: 'tl-h', text: 'When it happened' })]));
    var mv = scoped().filter(function (m) { return m.date; });
    if (!mv.length) { tlCard.appendChild(h('p', { class: 'rd-faint', text: 'No dated move in this view.' })); return; }
    tlCard.appendChild(h('p', { class: 'dash-note', text: 'One mark per move, by month. Larger marks are high impact. Click a mark for the detail.' }));
    var months = [], last = mv.map(function (m) { return m.date.slice(0, 7); }).sort().pop(), y = +last.slice(0, 4), mo = +last.slice(5, 7);
    for (var i = 12; i >= 0; i--) { var d = new Date(Date.UTC(y, mo - 1 - i, 1)); months.push(d.toISOString().slice(0, 7)); }
    var wrap = h('div', { class: 'dash-plot' }); tlCard.appendChild(wrap);
    var W = Math.max(280, wrap.clientWidth || tlCard.clientWidth - 32), L = 96, laneH = 58, H = 16 + laneH * 3 + 26, cw = (W - L - 8) / months.length;
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'dash-svg', role: 'img', 'aria-label': 'Timeline of ' + mv.length + ' moves over thirteen months, in three lanes: threats, opportunities and moves to watch.' });
    months.forEach(function (m, i) {
      var x = L + i * cw;
      svg.appendChild(s('line', { x1: x, x2: x, y1: 8, y2: H - 24, class: 'dash-grid' }));
      if (W > 520 || i % 2 === 0) { var t = s('text', { x: x + cw / 2, y: H - 8, class: 'dash-tick', 'text-anchor': 'middle' }); t.textContent = MONTHS[+m.slice(5, 7) - 1] + (m.slice(5, 7) === '01' || i === 0 ? ' ' + m.slice(2, 4) : ''); svg.appendChild(t); }
    });
    IMPACTS.forEach(function (k, li) {
      var y0 = 8 + li * laneH;
      svg.appendChild(s('line', { x1: 0, x2: W, y1: y0 + laneH, y2: y0 + laneH, class: 'dash-grid' }));
      var lab = s('text', { x: 0, y: y0 + laneH / 2 + 4, class: 'dash-axt' }); lab.textContent = SIGNAL[k] + ' ' + mv.filter(function (m) { return m.impact === k; }).length; svg.appendChild(lab);
      months.forEach(function (mo2, i) {
        var cell = mv.filter(function (m) { return m.impact === k && m.date.slice(0, 7) === mo2; }).sort(function (a, b) { return b.severity - a.severity; });
        var per = Math.max(1, Math.floor((cw - 4) / 15));
        cell.forEach(function (m, j) {
          var r = m.severity === 3 ? 6.5 : m.severity === 2 ? 5 : 3.5;
          var cx = L + i * cw + 9 + (j % per) * 15, cy = y0 + 14 + Math.floor(j / per) * 15;
          var g = s('g', { class: 'dash-pt dash-tlp', tabindex: '0', role: 'button', 'aria-label': m.company + ', ' + day(m.date) + ': ' + m.title });
          g.appendChild(s('circle', { cx: cx, cy: cy, r: 12, class: 'dash-hit' }));
          if (k === 'threat') g.appendChild(s('path', { d: 'M' + cx + ' ' + (cy - r - 1) + 'L' + (cx + r + 1) + ' ' + (cy + r) + 'H' + (cx - r - 1) + 'Z', class: 'dash-mk dash-mk--threat' }));
          else if (k === 'opportunity') g.appendChild(s('circle', { cx: cx, cy: cy, r: r, class: 'dash-mk dash-mk--opportunity' }));
          else g.appendChild(s('rect', { x: cx - r + 0.5, y: cy - r + 0.5, width: 2 * r - 1, height: 2 * r - 1, rx: 1.5, class: 'dash-mk dash-mk--watch' }));
          tipAt(g, function () { return [m.company + ' · ' + day(m.date), m.title, m.means ? 'For us: ' + m.means : '']; });
          var openMove = function () { state.trend = ''; drill({ type: 'moves', impact: m.impact, id: m.id }); drawTrends(); drillCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
          g.addEventListener('click', openMove);
          g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMove(); } });
          svg.appendChild(g);
        });
      });
    });
    wrap.appendChild(svg);
  }

  // --- KPI tiles -----------------------------------------------------------------------------------------------------
  function tile(value, label, sub, tone) {
    return h('div', { class: 'dash-kpi' + (tone ? ' dash-kpi--' + tone : '') }, [h('p', { class: 'dash-kpi__v', text: value }), h('p', { class: 'dash-kpi__l', text: label }), sub ? h('p', { class: 'dash-kpi__s', text: sub }) : null]);
  }
  function drawKpis() {
    kpis.textContent = '';
    var mv = D.moves.filter(function (m) { return roleOk(m.role); });
    var count = function (k) { return mv.filter(function (m) { return m.impact === k; }).length; };
    var cap = mv.filter(function (m) { return m.kind === 'capacity' && m.role !== 'customer'; }).length;
    var comps = D.companies.filter(function (c) { return c.p && c.role !== 'customer' && c.p.margin != null; }).map(function (c) { return c.p.margin; });
    var cust = D.companies.filter(function (c) { return c.p && c.role !== 'competitor'; });
    var grow = cust.filter(function (c) { return c.p.posture === 'grow'; }).length;
    var shrink = cust.filter(function (c) { return c.p.posture === 'retrench' || c.p.posture === 'outsource'; }).length;
    var m = median(comps);
    kpis.appendChild(tile(String(mv.length), 'Key moves tracked', count('threat') + ' threats, ' + count('opportunity') + ' opportunities, ' + count('watch') + ' to watch'));
    kpis.appendChild(tile(String(count('threat')), 'Threats', mv.filter(function (x) { return x.impact === 'threat' && x.severity === 3; }).length + ' rated high', 'threat'));
    kpis.appendChild(tile(String(count('opportunity')), 'Opportunities', 'Moves that open volume or price for us', 'opportunity'));
    kpis.appendChild(tile(String(cap), 'Capacity added by competitors', 'New plants and lines announced'));
    var us0 = own(), om = us0 && us0.p ? us0.p.margin : null;
    if (om != null && m != null) kpis.appendChild(tile(pctPlain(om), D.bu ? 'Our margin, ' + BU_NAME[D.bu] : 'Our margin', 'Competitor median ' + pctPlain(Math.round(m * 10) / 10) + ' (' + comps.length + ' with a comparable margin)', om < m ? 'threat' : 'opportunity'));
    if (cust.length) kpis.appendChild(tile(grow + ' / ' + shrink, 'Customers growing / retrenching', 'Of ' + cust.length + ' customers profiled'));
  }

  // --- SWOT board: our position in four boxes, each a count, a small chart by kind and the top items ------------------
  // Strengths and weaknesses are ours (our profile and our scores); opportunities and threats are the moves of
  // customers and competitors, rated for us. Everything is a button: a click fills the drill-down beside the board.
  function movesOf(impact) {
    return scoped().filter(function (m) { return m.impact === impact && (!state.trend || (m.trends || []).indexOf(state.trend) >= 0); })
      .sort(function (a, b) { return b.severity - a.severity || String(b.date || '').localeCompare(String(a.date || '')); });
  }
  function drill(d, scroll) { state.drill = d; drawSwot(); drawDrill(); if (scroll) drillCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  function isOn(d) { var c = state.drill || {}; return c.type === d.type && c.impact === d.impact && c.kind === d.kind && c.id === d.id && c.own === d.own; }
  function moveBox(impact, title, sub) {
    var mv = movesOf(impact), box = h('section', { class: 'dash-sw4 dash-sw4--' + impact });
    box.appendChild(h('button', { type: 'button', class: 'dash-sw4__h', 'aria-pressed': String(isOn({ type: 'moves', impact: impact })), onclick: function () { drill({ type: 'moves', impact: impact }, true); } }, [icon(impact), h('span', { class: 'dash-sw4__t', text: title }), h('span', { class: 'dash-sw4__n', text: String(mv.length) })]));
    if (!mv.length) { box.appendChild(h('p', { class: 'dash-sw4__sub', text: sub })); box.appendChild(h('p', { class: 'rd-faint', text: 'None in this view.' })); return box; }
    // Who and where: from competitors or customers, high-impact count, business units.
    var fromC = mv.filter(function (m) { return m.role !== 'customer'; }).length, fromK = mv.filter(function (m) { return m.role === 'customer'; }).length, hi = mv.filter(function (m) { return m.severity === 3; }).length;
    var bu = {}; mv.forEach(function (m) { if (m.unit) bu[m.unit] = (bu[m.unit] || 0) + 1; });
    var meta = [sub + '.', hi ? hi + ' rated high.' : '', (fromC && fromK ? fromC + ' from competitors, ' + fromK + ' from customers.' : '')].filter(Boolean).join(' ');
    box.appendChild(h('p', { class: 'dash-sw4__sub', text: meta }));
    if (!D.bu && Object.keys(bu).length) box.appendChild(h('p', { class: 'dash-sw4__bu' }, Object.keys(bu).sort(function (a, b) { return bu[b] - bu[a]; }).map(function (u) { return h('a', { class: 'dash-tag', href: '?bu=' + u + '#co-dash', title: 'Open the ' + BU_NAME[u] + ' view', text: BU_NAME[u] + ' ' + bu[u] }); })));
    var by = {}; mv.forEach(function (m) { by[m.kind] = (by[m.kind] || 0) + 1; });
    var kinds = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }), max = by[kinds[0]];
    var bars = h('ul', { class: 'dash-kbars' });
    kinds.slice(0, 6).forEach(function (k) {
      bars.appendChild(h('li', null, [h('button', { type: 'button', class: 'dash-kbar', 'aria-pressed': String(isOn({ type: 'moves', impact: impact, kind: k })), 'aria-label': KIND[k] + ': ' + by[k] + '. Show them.', onclick: function () { drill({ type: 'moves', impact: impact, kind: k }, true); } },
        [h('span', { class: 'dash-kbar__l', text: KIND[k] }), h('span', { class: 'dash-kbar__track' }, [h('span', { class: 'dash-kbar__fill', style: 'width:' + Math.round(by[k] / max * 100) + '%' })]), h('span', { class: 'dash-kbar__n', text: String(by[k]) })])]));
    });
    var top = h('ul', { class: 'dash-sw4__top' });
    mv.slice(0, 4).forEach(function (m) {
      top.appendChild(h('li', null, [h('button', { type: 'button', class: 'dash-sw4__item dash-sw4__item--move', 'aria-pressed': String(isOn({ type: 'moves', impact: impact, id: m.id })), onclick: function () { drill({ type: 'moves', impact: impact, id: m.id }, true); } }, [
        h('span', { class: 'dash-sw4__line' }, [h('strong', { text: m.company }), ' ' + m.title.replace(new RegExp('^' + m.company.split(' ')[0] + '\\S*\\s+', 'i'), '')]),
        m.means ? h('span', { class: 'dash-sw4__means', text: 'For us: ' + m.means }) : null,
        h('span', { class: 'dash-sw4__meta' }, [m.date ? day(m.date) : (m.period || ''), m.severity === 3 ? h('span', { class: 'dash-tag dash-tag--key', text: 'High' }) : null]),
      ])]));
    });
    box.appendChild(h('div', { class: 'dash-sw4__body' }, [bars, top]));
    if (mv.length > 4) box.appendChild(h('button', { type: 'button', class: 'dash-link dash-sw4__all', text: 'All ' + mv.length + ' ' + title.toLowerCase(), onclick: function () { drill({ type: 'moves', impact: impact }, true); } }));
    return box;
  }
  // Rank of our score among the competitors scored (1 = strongest), for the score lines.
  function scoreRank(axis, v) {
    var peers = D.companies.filter(function (c) { return c.p && c.p.scores && c.role !== 'customer' && c.p.scores[axis] != null; });
    return { rank: peers.filter(function (c) { return c.p.scores[axis] > v; }).length + 1, of: peers.length + 1 };
  }
  function ownBox(key, title, sub) {
    var o = D.own || {}, items = o[key] || [], sc = o.scores || {}, strong = key === 'strengths';
    var box = h('section', { class: 'dash-sw4 dash-sw4--' + key });
    box.appendChild(h('button', { type: 'button', class: 'dash-sw4__h', 'aria-pressed': String(isOn({ type: 'own', own: key })), onclick: function () { drill({ type: 'own', own: key }, true); } }, [h('span', { class: 'dash-sw4__t', text: title }), h('span', { class: 'dash-sw4__n', text: String(items.length) })]));
    box.appendChild(h('p', { class: 'dash-sw4__sub', text: sub }));
    var chips = h('ul', { class: 'dash-scorel' });
    D.axes.forEach(function (a) {
      var v = sc[a[0]]; if (v == null || (strong ? v < 4 : v > 2)) return;
      var rk = scoreRank(a[0], v);
      chips.appendChild(h('li', null, [h('span', { class: 'dash-score dash-q' + v, text: v + '/5' }), h('span', null, [h('strong', { text: a[1] + '. ' }), a[2] + '. ', h('span', { class: 'rd-faint', text: 'Rank ' + rk.rank + ' of ' + rk.of + ' with the competitors scored.' })])]));
    });
    if (chips.childNodes.length) box.appendChild(chips);
    var top = h('ul', { class: 'dash-sw4__top' });
    items.forEach(function (t) { top.appendChild(h('li', null, [h('button', { type: 'button', class: 'dash-sw4__item dash-sw4__item--wrap', text: t, onclick: function () { drill({ type: 'own', own: key }, true); } })])); });
    box.appendChild(top);
    return box;
  }
  // Our numbers: the segment and each unit, against the competitor median margin. A unit opens its own view.
  function ownStrip() {
    if (!D.own) return null;
    var comps = D.companies.filter(function (c) { return c.p && c.role !== 'customer' && c.p.margin != null; }).map(function (c) { return c.p.margin; });
    var med = median(comps);
    var wrapS = h('div', { class: 'dash-ownwrap' });
    var strip = h('ul', { class: 'dash-ownstrip', 'aria-label': 'Our numbers, FY2025' });
    var cell = function (label, p, href, on) {
      var d = med == null ? null : Math.round((p.margin - med) * 10) / 10;
      return h('li', null, [h('a', { class: 'dash-ownstrip__c' + (on ? ' is-on' : ''), href: href, 'aria-current': on ? 'page' : null, title: [p.usd_label, p.growth_label, p.margin_label].filter(Boolean).join('. ') }, [
        h('span', { class: 'dash-ownstrip__l', text: label }), h('span', { class: 'dash-ownstrip__v', text: usd(p.usd) }),
        h('span', { class: 'dash-ownstrip__k' }, [h('span', { class: p.growth < 0 ? 'is-down' : 'is-up', text: (p.growth < 0 ? '▼ ' : '▲ ') + pct(p.growth) }), ' revenue']),
        h('span', { class: 'dash-ownstrip__k' }, [h('strong', { text: pctPlain(p.margin) }), ' margin', d != null ? h('span', { class: d < 0 ? 'is-down' : 'is-up', text: ', ' + (d >= 0 ? '+' : '−') + Math.abs(d) + ' pts vs median' }) : null]),
      ])]);
    };
    strip.appendChild(cell('Fibers, all units', D.own, '?#co-dash', !D.bu));
    Object.keys(BU_NAME).forEach(function (u) { var x = ownUnit(u); if (x) strip.appendChild(cell(BU_NAME[u], x.p, '?bu=' + u + '#co-dash', D.bu === u)); });
    wrapS.appendChild(strip);
    if (med != null) wrapS.appendChild(h('p', { class: 'dash-note', text: 'Our numbers, FY2025 (EBITDA margin). Median of the ' + comps.length + ' competitors with a comparable margin: ' + pctPlain(Math.round(med * 10) / 10) + '. A unit opens its own view.' }));
    return wrapS;
  }
  function drawSwot() {
    swotCard.textContent = '';
    swotCard.appendChild(h('div', { class: 'dash-card__head' }, [h('h3', { id: 'swot-h', text: 'Our position at a glance' }), h('span', { class: 'rd-faint dash-hint', text: 'Click any box, bar or line for the detail' })]));
    if (state.trend && TR[state.trend]) swotCard.appendChild(h('p', { class: 'dash-filterline' }, ['Only moves on the radar trend “' + TR[state.trend].name + '”. ', h('button', { type: 'button', class: 'dash-link', text: 'Show all', onclick: function () { state.trend = ''; drawTrends(); drawSwot(); drawDrill(); } })]));
    var strip = ownStrip(); if (strip) swotCard.appendChild(strip);
    swotCard.appendChild(h('div', { class: 'dash-swot4' }, [ownBox('strengths', 'Strengths', 'What we have, from our own numbers'), ownBox('weaknesses', 'Weaknesses', 'Where we trail competitors'), moveBox('opportunity', 'Opportunities', 'Moves that open volume, price or an account'), moveBox('threat', 'Threats', 'Moves that take volume, price or an account')]));
    var w = movesOf('watch');
    if (w.length) {
      var by = {}; w.forEach(function (m) { by[m.kind] = (by[m.kind] || 0) + 1; });
      var row = h('p', { class: 'dash-watch' }, [h('button', { type: 'button', class: 'dash-watch__h', 'aria-pressed': String(isOn({ type: 'moves', impact: 'watch' })), onclick: function () { drill({ type: 'moves', impact: 'watch' }, true); } }, [icon('watch'), 'To watch ' + w.length])]);
      Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }).forEach(function (k) { row.appendChild(h('button', { type: 'button', class: 'dash-chip', 'aria-pressed': String(isOn({ type: 'moves', impact: 'watch', kind: k })), text: KIND[k] + ' ' + by[k], onclick: function () { drill({ type: 'moves', impact: 'watch', kind: k }, true); } })); });
      swotCard.appendChild(row);
    }
  }

  // --- Drill-down: one compact list, each line opens --------------------------------------------------------------------
  function fold(summary, body, open) { var d = h('details', { class: 'dash-fold' }, [h('summary', null, summary)].concat(body)); if (open) d.open = true; return d; }
  function moveFold(m, open) {
    return fold([h('span', { class: 'dash-fold__d', text: m.date ? day(m.date).replace(/ \d{4}$/, '') : (m.period || '') }), h('strong', { text: m.company }), h('span', { class: 'dash-fold__t', text: m.title }), m.severity === 3 ? h('span', { class: 'dash-tag dash-tag--key', text: 'High' }) : null], [
      m.means ? h('p', null, [h('span', { class: 'dash-move__k', text: 'For us: ' }), m.means]) : null, trendChips(m),
      h('p', { class: 'dash-fold__f' }, [h('span', { class: 'dash-tag', text: KIND[m.kind] || m.kind }), m.unit ? h('span', { class: 'rd-faint', text: UNIT[m.unit] }) : null, m.date ? h('span', { class: 'rd-faint', text: day(m.date) }) : null, h('button', { type: 'button', class: 'dash-link', text: 'Company profile', onclick: function () { select(m.co, true); } }), m.url ? h('a', { href: m.url, target: '_blank', rel: 'nofollow noopener noreferrer', text: 'Source' }) : null, m.auto ? h('span', { class: 'rd-faint', text: 'Found by the monthly refresh' }) : null]),
    ], open);
  }
  function drawDrill() {
    drillCard.textContent = '';
    var d = state.drill || { type: 'insights' };
    var backBtn = d.type === 'insights' ? null : h('button', { type: 'button', class: 'dash-link', text: 'Back to the summary', onclick: function () { drill({ type: 'insights' }); } });
    if (d.type === 'moves') {
      var mv = movesOf(d.impact).filter(function (m) { return !d.kind || m.kind === d.kind; });
      var label = { threat: 'Threats', opportunity: 'Opportunities', watch: 'To watch' }[d.impact] + (d.kind ? ': ' + KIND[d.kind].toLowerCase() : '');
      drillCard.appendChild(h('div', { class: 'dash-card__head' }, [h('h3', { id: 'drill-h' }, [icon(d.impact), ' ' + label + ' (' + mv.length + ')']), backBtn]));
      var box = h('div', { class: 'dash-folds' });
      mv.forEach(function (m) { box.appendChild(moveFold(m, d.id === m.id || mv.length === 1)); });
      if (!mv.length) box.appendChild(h('p', { class: 'rd-faint', text: 'None in this view.' }));
      drillCard.appendChild(box);
      return;
    }
    if (d.type === 'own') {
      var o = D.own || {};
      drillCard.appendChild(h('div', { class: 'dash-card__head' }, [h('h3', { id: 'drill-h', text: d.own === 'strengths' ? 'Our strengths' : 'Our weaknesses' }), backBtn]));
      drillCard.appendChild(h('ul', { class: 'dash-plain' }, (o[d.own] || []).map(function (t) { return h('li', { text: t }); })));
      var sc = h('ul', { class: 'dash-plain' });
      D.axes.forEach(function (a) { var v = (o.scores || {})[a[0]]; if (v != null && (d.own === 'strengths' ? v >= 4 : v <= 2)) sc.appendChild(h('li', null, [h('strong', { text: a[1] + ' ' + v + ' of 5. ' }), a[2] + '.'])); });
      if (sc.childNodes.length) { drillCard.appendChild(h('p', { class: 'dash-note', text: 'From the competitive position scores (Claude\'s reading):' })); drillCard.appendChild(sc); }
      drillCard.appendChild(h('p', { class: 'dash-fold__f' }, [h('button', { type: 'button', class: 'dash-link', text: 'Our full profile', onclick: function () { select('us', true); } })]));
      return;
    }
    drillCard.appendChild(h('div', { class: 'dash-card__head' }, [h('h3', { id: 'drill-h', text: 'What it adds up to' })]));
    var list = h('div', { class: 'dash-folds' });
    D.insights.forEach(function (i, n) {
      var chips = h('p', { class: 'dash-chips' });
      i.cos.forEach(function (c) { if (names[c]) chips.appendChild(h('button', { type: 'button', class: 'dash-chip', text: names[c], onclick: function () { if (bySlug[c] && bySlug[c].p) select(c, true); else location.href = '/companies/' + c; } })); });
      list.appendChild(fold([h('span', { class: 'dash-fold__num', text: String(n + 1) }), h('span', { class: 'dash-fold__t dash-fold__t--wrap', text: i.title }), i.unit && !D.bu ? h('span', { class: 'dash-tag', text: UNIT[i.unit] }) : null], [h('p', { text: i.text || '' }), i.cos.length ? chips : null], n === 0));
    });
    if (!D.insights.length) list.appendChild(h('p', { class: 'rd-faint', text: 'No insight written yet.' }));
    drillCard.appendChild(list);
  }

  // --- Positioning matrix --------------------------------------------------------------------------------------------
  // Competitors or customers, one view at a time (a company that is both shows in each). Us only among competitors:
  // the whole segment, or the business unit the page is for; on the all-units page our three units can be shown too.
  // Zoom: drag a box over the chart (mouse or pen), double-click a spot, or use the buttons; a tap or click on a
  // bubble opens its profile beside the chart.
  var GX = [-30, 35];
  var mxBox = null; // the plot's size and scales of the last draw, for the brush
  function mxPoints() {
    var role = state.mx;
    var cos = D.companies.filter(function (c) { return c.p && (c.role === role || c.role === 'both'); });
    var pts = cos.filter(function (c) { return c.p.growth != null && c.p.margin != null && !state.hide[c.role]; });
    var off = cos.filter(function (c) { return c.p.growth == null || c.p.margin == null; });
    var us = [];
    if (role === 'competitor' && !state.hide.us) {
      var o = own();
      if (o && o.p.growth != null && o.p.margin != null) us.push(o);
      if (!D.bu && state.units) Object.keys(BU_NAME).forEach(function (u) { var x = ownUnit(u); if (x && x.p.growth != null && x.p.margin != null) us.push(x); });
    }
    return { pts: pts, us: us, off: off, all: cos };
  }
  function mxDomain(all) {
    var xs = all.map(function (p) { return p.p.growth; }), ys = all.map(function (p) { return p.p.margin; });
    var x0 = Math.max(GX[0], Math.min(-10, Math.floor(Math.min.apply(null, xs.concat([0])) / 5) * 5)), x1 = Math.min(GX[1], Math.max(10, Math.ceil(Math.max.apply(null, xs.concat([0])) / 5) * 5));
    var y0 = Math.min(0, Math.floor(Math.min.apply(null, ys.concat([0])) / 5) * 5), y1 = Math.max(20, Math.ceil(Math.max.apply(null, ys.concat([0])) / 5) * 5);
    return { x0: x0, x1: x1, y0: y0, y1: y1 };
  }
  function niceStep(span) { var raw = span / 6, p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), m = raw / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
  function zoomTo(z) {
    var d = mxBox && mxBox.base;
    if (!d || !z) { state.zoom = null; drawMatrix(); return; }
    // Never closer than 2 points of growth by 1 of margin, never wider than the full view.
    var cx = (z.x0 + z.x1) / 2, cy = (z.y0 + z.y1) / 2, w = Math.max(2, Math.min(d.x1 - d.x0, z.x1 - z.x0)), hh = Math.max(1, Math.min(d.y1 - d.y0, z.y1 - z.y0));
    var n = { x0: cx - w / 2, x1: cx + w / 2, y0: cy - hh / 2, y1: cy + hh / 2 };
    var full = w >= d.x1 - d.x0 - 1e-9 && hh >= d.y1 - d.y0 - 1e-9;
    state.zoom = full ? null : n;
    drawMatrix();
  }
  function zoomBy(f, at) {
    var z = state.zoom || (mxBox && mxBox.base);
    if (!z) return;
    var c = at || { x: (z.x0 + z.x1) / 2, y: (z.y0 + z.y1) / 2 };
    zoomTo({ x0: c.x - (z.x1 - z.x0) * f / 2, x1: c.x + (z.x1 - z.x0) * f / 2, y0: c.y - (z.y1 - z.y0) * f / 2, y1: c.y + (z.y1 - z.y0) * f / 2 });
  }
  function shortName(n) { return n.replace(/ (Group|International|Industries|Tire and Technology|Group AB|Corporation|Holdings)$/, ''); }
  function gapLine(p, ref) {
    if (!ref || p.role === 'us') return '';
    var dg = Math.round((p.p.growth - ref.p.growth) * 10) / 10, dm = Math.round((p.p.margin - ref.p.margin) * 10) / 10;
    return 'Against ' + (ref.short ? 'our ' + ref.short : 'us') + ': margin ' + (dm >= 0 ? '+' : '−') + Math.abs(dm) + ' pts, growth ' + (dg >= 0 ? '+' : '−') + Math.abs(dg) + ' pts';
  }
  function drawMatrix() {
    mxCard.textContent = '';
    var P = mxPoints(), base = mxDomain(P.pts.concat(P.us)), z = state.zoom || base, zoomed = !!state.zoom;
    var ref = P.us[0] || null;
    var headRow = h('div', { class: 'dash-card__head' }, [h('h3', { id: 'mx-h', text: 'Positioning: growth against margin' })]);
    var tog = h('div', { class: 'dash-seg dash-seg--sm', role: 'group', 'aria-label': 'Companies on the chart' });
    [['competitor', 'Competitors'], ['customer', 'Customers']].forEach(function (r) {
      tog.appendChild(h('button', { type: 'button', 'aria-pressed': String(state.mx === r[0]), text: r[1], onclick: function () { if (state.mx === r[0]) return; state.mx = r[0]; state.zoom = null; state.hide = {}; drawMatrix(); } }));
    });
    headRow.appendChild(tog);
    mxCard.appendChild(headRow);
    mxCard.appendChild(h('p', { class: 'dash-note', text: (state.mx === 'competitor'
      ? 'Competitors against us' + (D.bu ? ' (our ' + BU_NAME[D.bu] + ' unit)' : '') + ': across, latest reported growth; up, latest operating, EBIT or EBITDA margin; size, revenue in USD.'
      : 'Customers: across, latest reported growth; up, latest margin; size, revenue in USD. A growing, profitable customer can pay for quality; a squeezed one pushes on price.') + ' Drag a box or double-click to zoom; click a bubble for its profile.' }));

    // Controls: legend items switch a group on and off; zoom buttons.
    var bar = h('div', { class: 'dash-mxbar' });
    var legend = h('ul', { class: 'dash-legend', 'aria-label': 'Legend: click to show or hide' });
    var groups = state.mx === 'competitor' ? [['competitor', 'Competitor'], ['both', 'Also a customer']] : [['customer', 'Customer'], ['both', 'Also a competitor']];
    groups.forEach(function (r) {
      if (!P.all.some(function (c) { return c.role === r[0]; })) return;
      legend.appendChild(h('li', null, [h('button', { type: 'button', class: 'dash-legbtn', 'aria-pressed': String(!state.hide[r[0]]), onclick: function () { state.hide[r[0]] = !state.hide[r[0]]; drawMatrix(); } }, [h('span', { class: 'dash-sw dash-sw--' + r[0], 'aria-hidden': 'true' }), r[1]])]));
    });
    if (state.mx === 'competitor' && D.own) {
      legend.appendChild(h('li', null, [h('button', { type: 'button', class: 'dash-legbtn', 'aria-pressed': String(!state.hide.us), onclick: function () { state.hide.us = !state.hide.us; drawMatrix(); } }, [h('span', { class: 'dash-sw dash-sw--us', 'aria-hidden': 'true' }), D.bu ? 'Us: ' + BU_NAME[D.bu] : 'Us (Fibers segment)'])]));
      if (!D.bu && D.own.bu && !state.hide.us) legend.appendChild(h('li', null, [h('button', { type: 'button', class: 'dash-legbtn', 'aria-pressed': String(state.units), onclick: function () { state.units = !state.units; drawMatrix(); } }, [h('span', { class: 'dash-sw dash-sw--usu', 'aria-hidden': 'true' }), 'Our three units'])]));
    }
    legend.appendChild(h('li', null, [h('span', { class: 'dash-sw dash-sw--med', 'aria-hidden': 'true' }), 'Median of those shown']));
    bar.appendChild(legend);
    var zb = h('div', { class: 'dash-zoom', role: 'group', 'aria-label': 'Zoom' }, [
      h('button', { type: 'button', 'aria-label': 'Zoom in', title: 'Zoom in', text: '+', onclick: function () { zoomBy(0.6); } }),
      h('button', { type: 'button', 'aria-label': 'Zoom out', title: 'Zoom out', text: '−', disabled: zoomed ? null : 'disabled', onclick: function () { zoomBy(1 / 0.6); } }),
      h('button', { type: 'button', text: 'Show all', disabled: zoomed ? null : 'disabled', onclick: function () { zoomTo(null); } }),
    ]);
    bar.appendChild(zb);
    mxCard.appendChild(bar);

    var wrap = h('div', { class: 'dash-plot' });
    mxCard.appendChild(wrap);
    var W = Math.max(280, wrap.clientWidth || mxCard.clientWidth - 32), H = W < 520 ? 340 : 460;
    var M = { l: 44, r: 14, t: 14, b: 40 };
    var X = function (v) { return M.l + (v - z.x0) / (z.x1 - z.x0) * (W - M.l - M.r); };
    var Y = function (v) { return H - M.b - (v - z.y0) / (z.y1 - z.y0) * (H - M.t - M.b); };
    var inv = function (px, py) { return { x: z.x0 + (px - M.l) / (W - M.l - M.r) * (z.x1 - z.x0), y: z.y0 + (H - M.b - py) / (H - M.t - M.b) * (z.y1 - z.y0) }; };
    mxBox = { base: base, inv: inv, M: M, W: W, H: H };
    var all = P.pts.concat(P.us);
    var maxUsd = Math.max.apply(null, P.all.filter(function (c) { return c.p.usd; }).map(function (c) { return c.p.usd; }).concat(D.own && D.own.usd ? [D.own.usd] : []).concat([1]));
    var zf = Math.min(2.2, Math.sqrt((base.x1 - base.x0) / (z.x1 - z.x0))); // bubbles grow a little as you zoom in
    var R = function (p) { return Math.max(5, Math.sqrt((p.p.usd || 0) / maxUsd) * (W < 520 ? 20 : 28) * zf); };
    var inView = function (p) { return p.p.growth >= z.x0 && p.p.growth <= z.x1 && p.p.margin >= z.y0 && p.p.margin <= z.y1; };
    var shown = zoomed ? all.filter(inView) : all;
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'dash-svg dash-mxsvg', role: 'img', 'aria-label': 'Scatter of ' + shown.length + ' ' + (state.mx === 'competitor' ? 'competitors' : 'customers') + ' by growth and margin. The table view below lists the same values.' });
    var clip = s('clipPath', { id: 'mx-clip' }); clip.appendChild(s('rect', { x: M.l, y: M.t, width: W - M.l - M.r, height: H - M.t - M.b })); svg.appendChild(clip);
    var bg = s('rect', { x: M.l, y: M.t, width: W - M.l - M.r, height: H - M.t - M.b, class: 'dash-mxbg' });
    svg.appendChild(bg);
    var stepX = niceStep(z.x1 - z.x0), stepY = niceStep(z.y1 - z.y0) / (zoomed ? 1 : 1);
    var fmt = function (v, st) { return st < 1 ? v.toFixed(st < 0.5 ? 2 : 1) : String(Math.round(v)); };
    for (var gx = Math.ceil(z.x0 / stepX) * stepX; gx <= z.x1 + 1e-9; gx += stepX) {
      svg.appendChild(s('line', { x1: X(gx), x2: X(gx), y1: M.t, y2: H - M.b, class: Math.abs(gx) < 1e-9 ? 'dash-axis0' : 'dash-grid' }));
      var tx = s('text', { x: X(gx), y: H - M.b + 16, class: 'dash-tick', 'text-anchor': 'middle' }); tx.textContent = (gx > 1e-9 ? '+' : gx < -1e-9 ? '−' : '') + fmt(Math.abs(gx), stepX) + '%'; svg.appendChild(tx);
    }
    for (var gy = Math.ceil(z.y0 / stepY) * stepY; gy <= z.y1 + 1e-9; gy += stepY) {
      svg.appendChild(s('line', { x1: M.l, x2: W - M.r, y1: Y(gy), y2: Y(gy), class: Math.abs(gy) < 1e-9 ? 'dash-axis0' : 'dash-grid' }));
      var ty = s('text', { x: M.l - 6, y: Y(gy) + 4, class: 'dash-tick', 'text-anchor': 'end' }); ty.textContent = fmt(gy, stepY) + '%'; svg.appendChild(ty);
    }
    var at = s('text', { x: W - M.r, y: H - 6, class: 'dash-axt', 'text-anchor': 'end' }); at.textContent = 'Growth →'; svg.appendChild(at);
    var ay = s('text', { x: M.l - 36, y: M.t + 2, class: 'dash-axt', transform: 'rotate(-90 ' + (M.l - 36) + ' ' + (M.t + 2) + ')', 'text-anchor': 'end' }); ay.textContent = 'Margin →'; svg.appendChild(ay);
    var placed = [];
    // The medians of the companies shown (not us): where the peer group sits.
    var mg = median(P.pts.map(function (p) { return p.p.growth; })), mm = median(P.pts.map(function (p) { return p.p.margin; }));
    var plot = s('g', { 'clip-path': 'url(#mx-clip)' });
    svg.appendChild(plot);
    if (mg != null && P.pts.length > 2) {
      if (mg >= z.x0 && mg <= z.x1) plot.appendChild(s('line', { x1: X(mg), x2: X(mg), y1: M.t, y2: H - M.b, class: 'dash-med' }));
      if (mm >= z.y0 && mm <= z.y1) {
        plot.appendChild(s('line', { x1: M.l, x2: W - M.r, y1: Y(mm), y2: Y(mm), class: 'dash-med' }));
        var mt = s('text', { x: W - M.r - 4, y: Y(mm) - 4, class: 'dash-medt', 'text-anchor': 'end' }); mt.textContent = 'Median ' + pctPlain(Math.round(mm * 10) / 10) + ' margin, ' + pct(Math.round(mg * 10) / 10) + ' growth'; plot.appendChild(mt);
        placed.push({ x: W - M.r - 4 - mt.textContent.length * 5.4, y: Y(mm) - 15, w: mt.textContent.length * 5.4, h: 13 });
      }
    }
    if (!zoomed) [['Shrinking, high margin', M.l + 6, M.t + 14, 'start'], ['Growing, high margin', W - M.r - 6, M.t + 14, 'end'], ['Shrinking, thin margin', M.l + 6, H - M.b - 8, 'start'], ['Growing, thin margin', W - M.r - 6, H - M.b - 8, 'end']].forEach(function (q) {
      var t = s('text', { x: q[1], y: q[2], class: 'dash-quad', 'text-anchor': q[3] }); t.textContent = q[0]; svg.appendChild(t);
      var qw = q[0].length * 5.6; placed.push({ x: q[3] === 'end' ? q[1] - qw : q[1], y: q[2] - 11, w: qw, h: 14 });
    });
    // The gap from us to the company picked, as a dashed line.
    var selP = all.filter(function (p) { return p.slug === state.sel; })[0];
    if (ref && selP && selP !== ref && selP.role !== 'us') plot.appendChild(s('line', { x1: X(ref.p.growth), y1: Y(ref.p.margin), x2: X(selP.p.growth), y2: Y(selP.p.margin), class: 'dash-gap' }));
    var marks = s('g');
    plot.appendChild(marks);
    var labels = [];
    var fits = function (b) { return b.x >= M.l && b.x + b.w <= W - M.r && b.y >= M.t - 2 && b.y + b.h <= H - M.b + 2 && placed.every(function (o) { return b.x > o.x + o.w || b.x + b.w < o.x || b.y > o.y + o.h || b.y + b.h < o.y; }); };
    shown.slice().sort(function (a, b) { return (a.role === 'us') - (b.role === 'us') || (b.p.usd || 0) - (a.p.usd || 0); }).forEach(function (p) {
      var isUs = p.role === 'us', unitMark = isUs && p.slug !== 'us';
      var r = isUs ? (unitMark ? 7 : 9) : R(p);
      var outX = p.p.growth > z.x1 || p.p.growth < z.x0, outY = p.p.margin > z.y1 || p.p.margin < z.y0;
      var cx = Math.min(W - M.r - r, Math.max(M.l + r, X(Math.max(z.x0, Math.min(z.x1, p.p.growth))))), cy = Math.max(M.t + r, Math.min(H - M.b - r, Y(Math.max(z.y0, Math.min(z.y1, p.p.margin)))));
      var g = s('g', { class: 'dash-pt' + (state.sel === p.slug ? ' is-sel' : '') + (unitMark ? ' dash-pt--unit' : ''), tabindex: '0', role: 'button', 'aria-label': p.name + ': growth ' + pct(p.p.growth) + ', margin ' + pctPlain(p.p.margin) + ', revenue ' + usd(p.p.usd) + '. Open the profile.', 'data-slug': p.slug });
      g.appendChild(s('circle', { cx: cx, cy: cy, r: Math.max(r, 12), class: 'dash-hit' }));
      if (isUs) g.appendChild(s('rect', { x: cx - r, y: cy - r, width: 2 * r, height: 2 * r, transform: 'rotate(45 ' + cx + ' ' + cy + ')', class: 'dash-dot ' + (unitMark ? 'dash-dot--usu' : 'dash-dot--us') }));
      else g.appendChild(s('circle', { cx: cx, cy: cy, r: r, class: 'dash-dot dash-dot--' + p.role }));
      if (outX || outY) g.appendChild(s('path', { d: 'M' + (cx + Math.min(r, 6) + 3) + ' ' + (cy - 4) + 'l6 4-6 4z', class: 'dash-off' }));
      tipAt(g, function () {
        return [p.name + (isUs ? '' : ' · ' + ROLE[p.role]) + (p.p.posture && !isUs ? ' · ' + POSTURE[p.p.posture] : ''),
          'Growth ' + pct(p.p.growth) + (outX ? ' (beyond the scale)' : '') + (p.p.growth_label ? ': ' + p.p.growth_label : ''),
          'Margin ' + pctPlain(p.p.margin) + (p.p.margin_label ? ': ' + p.p.margin_label : ''),
          'Revenue ' + usd(p.p.usd) + (p.p.usd_label ? ': ' + p.p.usd_label : ''),
          state.mx === 'competitor' ? gapLine(p, ref) : '',
          !isUs && p.p.signal ? SIGNAL[p.p.signal] + ' for us' + (p.p.headline ? ': ' + p.p.headline : '') : '',
          'Click for the profile'];
      });
      g.addEventListener('click', function () { select(p.slug, root.clientWidth < 1000); });
      g.addEventListener('dblclick', function (e) { e.stopPropagation(); });
      g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(p.slug, root.clientWidth < 1000); } });
      marks.appendChild(g);
      labels.push({ p: p, cx: cx, cy: cy, r: r });
    });
    labels.sort(function (a, b) { return (b.p.slug === 'us') - (a.p.slug === 'us') || (b.p.role === 'us') - (a.p.role === 'us') || (b.p.slug === state.sel) - (a.p.slug === state.sel) || (b.p.usd || 0) - (a.p.usd || 0); });
    labels.forEach(function (l) {
      var txt = l.p.slug === 'us' ? (D.bu ? 'Us: ' + BU_NAME[D.bu] : 'Us') : l.p.role === 'us' ? 'Us: ' + l.p.short : shortName(l.p.name);
      var w = txt.length * 6.6 + 4, hgt = 14;
      var tries = [{ x: l.cx + l.r + 4, y: l.cy - 7, a: 'start' }, { x: l.cx - l.r - 4 - w, y: l.cy - 7, a: 'end' }, { x: l.cx - w / 2, y: l.cy - l.r - 16, a: 'middle' }, { x: l.cx - w / 2, y: l.cy + l.r + 2, a: 'middle' }];
      for (var i = 0; i < tries.length; i++) {
        var b = { x: tries[i].x, y: tries[i].y, w: w, h: hgt };
        if (!fits(b)) continue;
        placed.push(b);
        var tx = tries[i].a === 'start' ? b.x : tries[i].a === 'end' ? b.x + w : b.x + w / 2;
        var t = s('text', { x: tx, y: b.y + 11, class: 'dash-lbl' + (l.p.role === 'us' ? ' dash-lbl--us' : ''), 'text-anchor': tries[i].a }); t.textContent = txt; svg.appendChild(t);
        break;
      }
    });
    // Brush: drag a box on the background (mouse or pen; on a touch screen the page scrolls and the buttons zoom).
    var brush = s('rect', { class: 'dash-brush', x: 0, y: 0, width: 0, height: 0, visibility: 'hidden' });
    svg.appendChild(brush);
    var start = null;
    var local = function (e) { var r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; };
    svg.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' || e.button !== 0 || (e.target.closest && e.target.closest('.dash-pt'))) return;
      start = local(e); svg.setPointerCapture && svg.setPointerCapture(e.pointerId);
    });
    svg.addEventListener('pointermove', function (e) {
      if (!start) return;
      var q = local(e);
      brush.setAttribute('x', Math.min(start.x, q.x)); brush.setAttribute('y', Math.min(start.y, q.y)); brush.setAttribute('width', Math.abs(q.x - start.x)); brush.setAttribute('height', Math.abs(q.y - start.y)); brush.setAttribute('visibility', 'visible');
    });
    svg.addEventListener('pointerup', function (e) {
      if (!start) return;
      var q = local(e), a = start; start = null; brush.setAttribute('visibility', 'hidden');
      if (Math.abs(q.x - a.x) < 14 || Math.abs(q.y - a.y) < 14) return;
      var p1 = inv(Math.min(a.x, q.x), Math.max(a.y, q.y)), p2 = inv(Math.max(a.x, q.x), Math.min(a.y, q.y));
      zoomTo({ x0: p1.x, x1: p2.x, y0: p1.y, y1: p2.y });
    });
    svg.addEventListener('dblclick', function (e) { var q = local(e); zoomBy(0.5, inv(q.x, q.y)); });
    wrap.appendChild(svg);

    // What the chart says, in words: where we rank, and what is outside the view.
    var notes = h('div', { class: 'dash-mxnotes' });
    if (state.mx === 'competitor' && ref && P.pts.length) {
      var byM = P.pts.filter(function (p) { return p.p.margin > ref.p.margin; }).length, byG = P.pts.filter(function (p) { return p.p.growth > ref.p.growth; }).length;
      var near = P.pts.slice().sort(function (a, b) { return Math.hypot(a.p.growth - ref.p.growth, a.p.margin - ref.p.margin) - Math.hypot(b.p.growth - ref.p.growth, b.p.margin - ref.p.margin); }).slice(0, 3);
      var line = h('p', { class: 'dash-mxrank' }, [h('strong', { text: (ref.short ? 'Our ' + ref.short + ' unit' : 'We') + ' rank ' + (byM + 1) + ' of ' + (P.pts.length + 1) + ' on margin and ' + (byG + 1) + ' of ' + (P.pts.length + 1) + ' on growth. ' }), 'Closest to us: ']);
      near.forEach(function (c, i) { line.appendChild(h('button', { type: 'button', class: 'dash-link', text: shortName(c.name), onclick: function () { select(c.slug, root.clientWidth < 1000); } })); if (i < near.length - 1) line.appendChild(document.createTextNode(', ')); });
      line.appendChild(document.createTextNode('.'));
      notes.appendChild(line);
    } else if (state.mx === 'customer' && P.pts.length) {
      var q = { gh: 0, gl: 0, sh: 0, sl: 0 };
      P.pts.forEach(function (p) { q[(p.p.growth >= 0 ? 'g' : 's') + (p.p.margin >= (mm || 0) ? 'h' : 'l')]++; });
      notes.appendChild(h('p', { class: 'dash-mxrank' }, [h('strong', { text: q.gh + ' of ' + P.pts.length + ' customers grow with a margin above the median; ' + q.sl + ' shrink with a thin margin. ' }), 'Those are the accounts most likely to push on price.']));
    }
    if (zoomed && shown.length < all.length) notes.appendChild(h('p', { class: 'dash-note', text: (all.length - shown.length) + ' outside this view. ' }, null));
    mxCard.appendChild(notes);
    mxCard.appendChild(h('p', { class: 'dash-note', text: 'Margins are as each company reports them: EBITDA (us and several others) sits higher than EBIT, and some Chinese makers disclose only net profit, used as a proxy. Each bubble\u2019s label says which. ' + (zoomed ? '' : 'Growth beyond ' + pct(base.x1) + ' is drawn at the edge with an arrow. ') + (D.rates || '') }));
    var off = P.off;
    if (off.length) {
      var op = h('p', { class: 'dash-note' }, ['Not plotted, no comparable margin or growth: ']);
      off.forEach(function (c, i) { op.appendChild(h('button', { type: 'button', class: 'dash-link', text: c.name, onclick: function () { select(c.slug, false); } })); if (i < off.length - 1) op.appendChild(document.createTextNode(', ')); });
      mxCard.appendChild(op);
    }
  }

  // --- Company panel -------------------------------------------------------------------------------------------------
  function drawPanel() {
    panel.textContent = '';
    var c = pick(state.sel) || own();
    if (!c || !c.p) { panel.appendChild(h('p', { class: 'rd-faint', text: 'Pick a company on the matrix, the heatmap or the feed to see its profile.' })); return; }
    var p = c.p, isUs = c.role === 'us';
    panel.appendChild(h('p', { class: 'dash-panel__kicker', text: isUs ? 'Our position' : ROLE[c.role] + (c.country ? ', ' + c.country : '') }));
    panel.appendChild(h('h3', { text: c.name }));
    var tags = h('p', { class: 'dash-panel__tags' });
    if (p.signal) tags.appendChild(badge(p.signal));
    if (p.posture) tags.appendChild(h('span', { class: 'dash-tag dash-tag--posture', text: POSTURE[p.posture] }));
    if (p.relevance) { var rel = h('span', { class: 'dash-rel', title: 'Relevance to us: ' + p.relevance + ' of 5', 'aria-label': 'Relevance to us: ' + p.relevance + ' of 5' }); for (var i = 1; i <= 5; i++) rel.appendChild(h('i', { class: i <= p.relevance ? 'on' : '' })); tags.appendChild(h('span', { class: 'dash-tag' }, ['Relevance ', rel])); }
    if (tags.childNodes.length) panel.appendChild(tags);
    if (p.headline) panel.appendChild(h('p', { class: 'dash-panel__head', text: p.headline }));
    var dl = h('dl', { class: 'dash-facts' });
    [['Revenue', usd(p.usd), p.usd_label], ['Growth', pct(p.growth), p.growth_label], ['Margin', pctPlain(p.margin), p.margin_label]].forEach(function (f) { dl.appendChild(h('div', null, [h('dt', { text: f[0] }), h('dd', null, [f[1], f[2] ? h('span', { text: f[2] }) : null])])); });
    panel.appendChild(dl);
    if (isUs && p.units) { var u = h('ul', { class: 'dash-own' }); Object.keys(p.units).forEach(function (k) { if (!D.bu || D.bu === k) u.appendChild(h('li', { text: p.units[k] })); }); panel.appendChild(u); }
    var sw = h('div', { class: 'dash-swot' });
    [['strengths', isUs ? 'Our strengths' : 'Their strengths'], ['weaknesses', isUs ? 'Our weaknesses' : 'Their weaknesses'], ['opportunities', 'Opportunities for us'], ['threats', 'Threats to us']].forEach(function (q) {
      var items = p[q[0]] || [];
      if (!items.length) return;
      sw.appendChild(h('div', { class: 'dash-swot__q dash-swot__q--' + q[0] }, [h('p', { class: 'dash-swot__h', text: q[1] }), h('ul', null, items.map(function (t) { return h('li', { text: t }); }))]));
    });
    if (sw.childNodes.length) panel.appendChild(sw);
    var mv = D.moves.filter(function (m) { return m.co === c.slug; });
    if (mv.length) {
      panel.appendChild(h('p', { class: 'dash-swot__h', text: 'Recent moves' }));
      panel.appendChild(h('ul', { class: 'dash-pmoves' }, mv.slice(0, 4).map(function (m) { return h('li', null, [badge(m.impact), ' ', m.title, ' ', h('span', { class: 'rd-faint', text: m.date ? day(m.date) : m.period || '' }), trendChips(m)]); })));
    }
    panel.appendChild(h('p', { class: 'dash-panel__foot' }, [isUs ? (p.source ? h('a', { href: p.source, target: '_blank', rel: 'noopener noreferrer', text: 'IVL 2025 annual report' }) : null) : h('a', { href: '/companies/' + c.slug, text: 'Reports and figures for ' + c.name }), isUs ? null : h('button', { type: 'button', class: 'dash-link', text: 'Close', onclick: function () { closeDrawer(); } })]));
  }

  // --- Competitive position heatmap ----------------------------------------------------------------------------------
  function drawHeatmap() {
    hmCard.textContent = '';
    if (state.role === 'customer') { hmCard.hidden = true; return; }
    hmCard.hidden = false;
    var rows = D.companies.filter(function (c) { return c.p && c.p.scores && c.role !== 'customer'; });
    var us = own();
    var avg = function (sc) { var v = D.axes.map(function (a) { return sc[a[0]]; }).filter(function (x) { return x != null; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : 0; };
    var key = state.sort;
    rows.sort(function (a, b) { return (key === 'avg' ? avg(b.p.scores) - avg(a.p.scores) : (b.p.scores[key] || 0) - (a.p.scores[key] || 0)) || a.name.localeCompare(b.name); });
    if (us && us.p.scores) rows.unshift(us);
    hmCard.appendChild(h('div', { class: 'dash-card__head' }, [h('h3', { id: 'hm-h', text: 'Competitive position' })]));
    hmCard.appendChild(h('p', { class: 'dash-note', text: 'Claude\'s reading of each competitor\'s latest reports, 1 (weak) to 5 (strong), with our own row on top for comparison. Click a column to sort, a row for the profile.' }));
    if (rows.length < 2) { hmCard.appendChild(h('p', { class: 'rd-faint', text: 'No competitor scored in this view yet.' })); return; }
    var pick = state.pick || (state.pick = []);
    var cmpLink = h('a', { href: '/companies/compare' + (pick.length ? '?c=' + pick.join(',') : ''), class: pick.length ? '' : 'is-off', 'aria-disabled': pick.length ? null : 'true', text: pick.length ? 'Compare ' + pick.length + ' with Indorama Ventures' : 'Compare with Indorama Ventures' });
    hmCard.appendChild(h('div', { class: 'hm-compare' }, [cmpLink, h('span', { class: 'rd-faint', text: pick.length >= 4 ? 'Four is the most side by side.' : 'Tick up to four competitors, then compare them with us side by side.' })]));
    var t = h('table', { class: 'dash-heat' });
    var hr = h('tr', null, [h('th', { scope: 'col', class: 'hm-pick' }, [h('span', { class: 'sr', text: 'Pick to compare' })]), h('th', { scope: 'col', text: 'Company' })]);
    D.axes.concat([['avg', 'Average', 'Mean of the six scores']]).forEach(function (a) {
      var b = h('button', { type: 'button', class: 'dash-sort', 'aria-pressed': String(key === a[0]), title: a[2], text: a[1], onclick: function () { state.sort = a[0]; drawHeatmap(); } });
      hr.appendChild(h('th', { scope: 'col', 'aria-sort': key === a[0] ? 'descending' : null }, [b]));
    });
    t.appendChild(h('thead', null, [hr]));
    var tb = h('tbody');
    rows.forEach(function (c) {
      var isUs = c.slug === 'us';
      var name = h('button', { type: 'button', class: 'dash-link', text: isUs ? 'Us: ' + c.name.replace(/ \(us\)$/, '') : c.name, onclick: function () { select(c.slug, false); } });
      var on = pick.indexOf(c.slug) >= 0;
      var box = isUs ? null : h('input', { type: 'checkbox', 'aria-label': 'Compare ' + c.name, checked: on ? '' : null, disabled: !on && pick.length >= 4 ? '' : null, onchange: function () { var i = pick.indexOf(c.slug); if (i >= 0) pick.splice(i, 1); else if (pick.length < 4) pick.push(c.slug); drawHeatmap(); } });
      var tr = h('tr', { class: (isUs ? 'is-us' : '') + (state.sel === c.slug ? ' is-sel' : '') }, [h('td', { class: 'hm-pick' }, box ? [box] : []), h('th', { scope: 'row' }, [name])]);
      D.axes.forEach(function (a) {
        var v = c.p.scores[a[0]], ref = us && us.p.scores ? us.p.scores[a[0]] : null;
        var td = h('td', { class: 'dash-cell' + (v ? ' dash-q' + v : ''), tabindex: '0', text: v ? String(v) : '–' });
        tipAt(td, function () { return [c.name + ' · ' + a[1] + ': ' + (v || 'n/a') + ' of 5', (c.p.why && c.p.why[a[0]]) ? 'Why: ' + c.p.why[a[0]] : a[2], isUs || ref == null || !v ? '' : v > ref ? 'Stronger than us (' + ref + ')' : v < ref ? 'Weaker than us (' + ref + ')' : 'Level with us (' + ref + ')'].filter(Boolean); });
        tr.appendChild(td);
      });
      tr.appendChild(h('td', { class: 'dash-avg', text: avg(c.p.scores).toFixed(1) }));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    hmCard.appendChild(h('div', { class: 'dash-scroll' }, [t]));
    var leg = h('p', { class: 'dash-scale', 'aria-hidden': 'true' }, ['Weak ']);
    for (var i = 1; i <= 5; i++) leg.appendChild(h('span', { class: 'dash-q' + i, text: String(i) }));
    leg.appendChild(document.createTextNode(' Strong'));
    hmCard.appendChild(leg);
  }

  // --- Arrows, trend drawings and tags, the same as the server-drawn list (glance.js) --------------------------------
  var AR = { up: 'M5 15 15 5M8 5h7v7', down: 'M5 5l10 10M15 8v7H8', flat: 'M3 10h13M12 6l4 4-4 4', turn: 'M15 7a6 6 0 1 0 1 5M15 3v4h-4', out: 'M8 4H4v12h12v-4M11 3h6v6M17 3l-8 8' };
  var PDIR = { grow: 'up', defend: 'flat', retrench: 'down', pivot: 'turn', outsource: 'out' };
  function arrowEl(d) { var g = s('svg', { class: 'ar ar--' + d, viewBox: '0 0 20 20', width: 14, height: 14, 'aria-hidden': 'true' }); g.appendChild(s('path', { d: AR[d] || AR.flat })); return g; }
  function dirOf(v, flat) { return v > flat ? 'up' : v < -flat ? 'down' : 'flat'; }
  function chg(v, unit, flat) { if (v == null) return null; var d = dirOf(v, flat); return h('span', { class: 'ch ch--' + d }, [arrowEl(d), pct(v).replace('%', '') + unit]); }
  function postureTag(p) { return POSTURE[p] ? h('span', { class: 'pz pz--' + p }, [arrowEl(PDIR[p]), POSTURE[p]]) : null; }
  function sigTag(k) { return SIGNAL[k] ? h('span', { class: 'sg sg--' + k }, [icon(k), SIGNAL[k]]) : null; }
  function relDots(n) { if (!n) return null; var r = h('span', { class: 'rl', title: 'Relevance to us: ' + n + ' of 5' }, [h('span', { class: 'sr', text: 'Relevance ' + n + ' of 5' })]); for (var i = 1; i <= 5; i++) r.appendChild(h('i', { class: i <= n ? 'on' : null })); return r; }
  function spark(vals) {
    var v = (vals || []).map(function (x) { return x == null ? null : +x; }), nums = v.filter(function (x) { return x != null; });
    if (nums.length < 2) return null;
    var w = 72, H = 22, n = v.length, lo = Math.min.apply(null, [0].concat(nums)), hi = Math.max.apply(null, nums), span = hi - lo || 1, bw = w / n;
    var g = s('svg', { class: 'sp sp--bars', viewBox: '0 0 ' + w + ' ' + H, width: w, height: H, 'aria-hidden': 'true' });
    v.forEach(function (x, i) { if (x == null) return; var y0 = H - 1 - ((Math.max(x, 0) - lo) / span) * (H - 3), y1 = H - 1 - ((Math.min(x, 0) - lo) / span) * (H - 3); g.appendChild(s('rect', { x: (i * bw + bw * 0.15).toFixed(1), y: y0.toFixed(1), width: (bw * 0.7).toFixed(1), height: Math.max(1, y1 - y0).toFixed(1), class: i === n - 1 ? 'is-last' : null })); });
    return g;
  }
  function trendCell(c, withPeriod) {
    var r = c.q && c.q.rev; if (!r) return null;
    var d = r.chg == null ? '' : dirOf(r.chg, 1);
    return h('span', { class: 'tc' + (d ? ' tc--' + d : ''), title: 'Revenue to ' + r.p + (r.vs ? ', change on ' + r.vs : '') }, [spark(r.spark), r.chg == null ? null : chg(r.chg, '%', 1), withPeriod ? h('span', { class: 'ch__vs', text: r.p }) : null]);
  }
  function isKey(c) { return c.p && c.p.relevance >= 4; }
  var SIGW = { threat: 3, opportunity: 2, watch: 1 };

  // --- Key companies: the most relevant to us, as tinted cards ----------------------------------------------------------
  function drawKey() {
    keyCard.textContent = '';
    var key = profiled().filter(isKey).sort(function (a, b) { return (b.p.relevance - a.p.relevance) || ((SIGW[b.p.signal] || 0) - (SIGW[a.p.signal] || 0)) || ((b.p.usd || 0) - (a.p.usd || 0)); });
    keyCard.hidden = !key.length;
    if (!key.length) return;
    var nT = key.filter(function (c) { return c.p.signal === 'threat'; }).length, nO = key.filter(function (c) { return c.p.signal === 'opportunity'; }).length;
    keyCard.appendChild(h('div', { class: 'dash-card__head' }, [h('h2', { id: 'key-h', class: 'ws-h', text: 'Key companies for us' }), h('span', { class: 'rd-faint', text: key.length + ' rated 4 or 5 of 5 for relevance: ' + nT + ' threats, ' + nO + ' opportunities. Click a card for the profile.' })]));
    var shown = state.keyAll ? key : key.slice(0, 8);
    keyCard.appendChild(h('ul', { class: 'dash-keys' }, shown.map(function (c) {
      var g = c.p.growth;
      return h('li', { class: 'dash-keyc dash-keyc--' + (c.p.signal || 'none') }, [h('button', { type: 'button', class: 'dash-keyc__b', 'aria-label': c.name + ', open the profile', onclick: function () { select(c.slug, true); } }, [
        h('span', { class: 'dash-keyc__top' }, [h('strong', { class: 'dash-keyc__n', text: c.name }), relDots(c.p.relevance)]),
        h('span', { class: 'dash-keyc__tags' }, [sigTag(c.p.signal), postureTag(c.p.posture), h('span', { class: 'rd-faint', text: ROLE[c.role] || '' })]),
        h('span', { class: 'dash-keyc__nums' }, [g != null ? h('span', null, [chg(g, '%', 1), h('span', { class: 'ch__vs', text: ' last year' })]) : null, trendCell(c, true)]),
        c.p.headline ? h('span', { class: 'dash-keyc__h', text: c.p.headline }) : null])]);
    })));
    if (key.length > 8) keyCard.appendChild(h('p', { class: 'dash-act__more' }, [h('button', { type: 'button', class: 'dash-link', text: state.keyAll ? 'Show fewer' : 'Show all ' + key.length, onclick: function () { state.keyAll = !state.keyAll; drawKey(); } })]));
  }

  // --- Table view ----------------------------------------------------------------------------------------------------
  var TCOLS = [['name', 'Company'], ['role', 'Role'], ['usd', 'Revenue', 1], ['growth', 'Growth', 1], ['margin', 'Margin', 1], ['trend', 'Latest quarter', 1], ['posture', 'Posture'], ['signal', 'For us']];
  function drawTable() {
    tblCard.textContent = '';
    tblCard.appendChild(h('div', { class: 'dash-card__head' }, [h('h2', { id: 'tbl-h', class: 'ws-h', text: 'Profiled companies' }), h('span', { class: 'rd-faint', text: profiled().length + ' with figures and a reading. Shaded rows are the key companies. Sort by any column; a name opens the profile.' })]));
    var val = function (c, k) { return k === 'name' ? c.name : k === 'role' ? c.role : k === 'trend' ? (c.q && c.q.rev ? c.q.rev.chg : null) : k === 'signal' ? ((SIGW[c.p.signal] || 0) * 10 + (c.p.relevance || 0) || null) : c.p[k]; };
    var rows = profiled().slice().sort(function (a, b) {
      var x = val(a, state.tsort), y = val(b, state.tsort);
      if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * state.tdir;
    });
    var us = own(); if (us) rows.unshift(us);
    var t = h('table', { class: 'co-table dash-table' });
    t.appendChild(h('thead', null, [h('tr', null, TCOLS.map(function (c) {
      var on = state.tsort === c[0];
      return h('th', { scope: 'col', class: c[2] && ['relevance', 'trend'].indexOf(c[0]) < 0 ? 'num' : null, 'aria-sort': on ? (state.tdir > 0 ? 'ascending' : 'descending') : null }, [h('button', { type: 'button', class: 'dash-sort', 'aria-pressed': String(on), text: c[1] + (on ? (state.tdir > 0 ? ' ↑' : ' ↓') : ''), onclick: function () { if (on) state.tdir = -state.tdir; else { state.tsort = c[0]; state.tdir = c[2] || c[0] === 'signal' ? -1 : 1; } drawTable(); } })]);
    }))]));
    t.appendChild(h('tbody', null, rows.map(function (c) {
      var isUs = c.slug === 'us';
      return h('tr', { class: isUs ? 'is-us' : isKey(c) ? 'is-key' : null }, [h('th', { scope: 'row' }, [isUs ? c.name : h('a', { href: '/companies/' + c.slug, text: c.name }), !isUs && isKey(c) ? h('span', { class: 'ky', text: 'Key' }) : null]), h('td', { text: isUs ? 'Us' : c.role === 'both' ? 'Both' : ROLE[c.role] }), h('td', { class: 'num', text: usd(c.p.usd) }),
        h('td', { class: 'num', title: c.p.growth_label || '' }, [c.p.growth == null ? 'n/a' : chg(c.p.growth, '%', 1)]), h('td', { class: 'num', title: c.p.margin_label || '', text: pctPlain(c.p.margin) }),
        h('td', null, [trendCell(c)]), h('td', null, [postureTag(c.p.posture)]), h('td', null, [h('span', { class: 'fu' }, [sigTag(c.p.signal), relDots(c.p.relevance)])])]);
    })));
    tblCard.appendChild(h('div', { class: 'dash-scroll', tabindex: '0', role: 'region', 'aria-label': 'Profiled companies' }, [t]));
    tblCard.appendChild(h('p', { class: 'rd-faint dash-note', text: 'Growth and margin: the latest full year or the latest period reported. For us: the signal and the relevance to us, 1 to 5. Latest quarter: revenue for the last quarters in the company\'s own currency, and the change on the same quarter a year before.' }));
  }
  function drawFoot() {
    var a = D.asOf || {};
    foot.textContent = (a.latest ? 'Latest move dated ' + day(a.latest) + '. ' : '') + (a.refreshed ? 'Last monthly refresh ' + day(String(a.refreshed).slice(0, 10)) + '. ' : '') + (a.monthly ? 'Refreshed every month from the signals the radar keeps; profiles are updated when a new report is read.' : 'The monthly refresh is switched off.');
  }

  function select(slug, scroll) {
    state.sel = slug;
    drawMatrix(); drawPanel(); drawHeatmap();
    openDrawer(); syncUrl();
  }
  // --- Act on: the moves that need an answer, one line each -------------------------------------------------------------
  function drawAct() {
    actCard.textContent = '';
    actCard.appendChild(h('h2', { id: 'act-h', class: 'ws-h', text: 'Act on' }));
    var ms = scoped().slice().sort(function (a, b) { return (b.severity || 0) - (a.severity || 0) || String(b.date || '').localeCompare(String(a.date || '')); });
    [['threat', 'Threats', 5], ['opportunity', 'Opportunities', 3]].forEach(function (g) {
      var list = ms.filter(function (m) { return m.impact === g[0]; }).slice(0, g[2]);
      actCard.appendChild(h('p', { class: 'dash-act__h' }, [badge(g[0]), ' ', h('span', { class: 'rd-faint', text: list.length ? 'highest first' : 'none in this view' })]));
      if (!list.length) return;
      actCard.appendChild(h('ul', { class: 'dash-act__list' }, list.map(function (m) {
        return h('li', null, [h('button', { type: 'button', class: 'dash-act__item', onclick: function () { if (bySlug[m.co] && bySlug[m.co].p) select(m.co, true); else location.href = '/companies/' + m.co; } }, [
          h('span', { class: 'dash-act__co', text: (names[m.co] || m.co) + (m.date ? ', ' + day(m.date) : '') }), h('span', { class: 'dash-act__t', text: m.means || m.title })])]);
      })));
    });
    actCard.appendChild(h('p', { class: 'dash-act__more' }, [h('button', { type: 'button', class: 'dash-link', text: 'All moves', onclick: function () { showTab('moves'); syncUrl(); } })]));
  }
  function draw() {
    roleBar.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-role') === state.role)); });
    var c = pick(state.sel);
    if (state.role) state.mx = state.role;
    if (state.sel !== 'us' && (!c || (c.role !== 'us' && !roleOk(c.role)))) state.sel = 'us';
    drawKpis(); drawAct(); drawSwot(); drawDrill(); drawTrends(); drawTimeline(); drawMatrix(); drawPanel(); drawHeatmap(); drawKey(); drawTable(); drawFoot();
  }
  var q0 = new URLSearchParams(location.search);
  if (['customer', 'competitor'].indexOf(q0.get('role')) >= 0) state.role = q0.get('role');
  draw();
  showTab(q0.get('tab') || 'position');
  if (q0.get('co') && pick(q0.get('co'))) select(q0.get('co'), true);
  if (ws) ws.classList.add('ws-js');
  var rw = 0, timer;
  window.addEventListener('resize', function () { clearTimeout(timer); timer = setTimeout(function () { if (Math.abs(root.clientWidth - rw) > 20) { rw = root.clientWidth; drawMatrix(); drawTimeline(); } }, 150); });
  rw = root.clientWidth;
})();
