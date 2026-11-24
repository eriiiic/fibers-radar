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
  var UNIT = { automotive: 'Automotive', lifestyle: 'Lifestyle', nonwovens: 'Nonwovens and hygiene' };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var SVGNS = 'http://www.w3.org/2000/svg';

  var state = { role: '', impact: '', trend: '', showAll: false, sel: 'us', sort: 'avg', tsort: 'usd', tdir: -1 };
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
  function own() { return D.own ? { slug: 'us', name: D.own.name || 'IVL Fibers (us)', role: 'us', units: [], p: D.own } : null; }
  function pick(slug) { return slug === 'us' ? own() : bySlug[slug]; }

  // --- Layout --------------------------------------------------------------------------------------------------------
  var scopeName = D.bu ? UNIT[D.bu] : 'all three business units';
  root.textContent = '';
  var head = h('div', { class: 'dash-head' }, [
    h('div', null, [h('h2', { id: 'dash-h', text: 'Strategic dashboard' }), h('p', { class: 'rd-faint', text: 'How customers and competitors in ' + scopeName + ' are moving, and where the Fibers business stands against them. Built from the reports read; scores and readings are Claude\'s, editable in the admin.' })]),
  ]);
  var roleBar = h('div', { class: 'dash-seg', role: 'group', 'aria-label': 'Show' });
  [['', 'Customers and competitors'], ['customer', 'Customers'], ['competitor', 'Competitors']].forEach(function (r) {
    roleBar.appendChild(h('button', { type: 'button', 'data-role': r[0], 'aria-pressed': String(state.role === r[0]), text: r[1], onclick: function () { state.role = r[0]; draw(); } }));
  });
  var filters = h('div', { class: 'dash-filters' }, [h('span', { class: 'dash-filters__label', text: 'Show' }), roleBar]);
  var kpis = h('div', { class: 'dash-kpis' });
  var trCard = h('section', { class: 'dash-card dash-tr', 'aria-labelledby': 'tr-h' });
  var tlCard = h('section', { class: 'dash-card dash-tl', 'aria-labelledby': 'tl-h' });
  var foot = h('p', { class: 'dash-foot rd-faint' });
  var swotCard = h('section', { class: 'dash-card dash-swotc', 'aria-labelledby': 'swot-h' });
  var drillCard = h('section', { class: 'dash-card dash-drill', 'aria-labelledby': 'drill-h', 'aria-live': 'polite' });
  var mxCard = h('section', { class: 'dash-card dash-mx', 'aria-labelledby': 'mx-h' });
  var panel = h('aside', { class: 'dash-card dash-panel', 'aria-live': 'polite', 'aria-label': 'Company profile' });
  var hmCard = h('section', { class: 'dash-card dash-hm', 'aria-labelledby': 'hm-h' });
  var tblCard = h('details', { class: 'dash-card dash-tbl' });
  root.appendChild(head);
  root.appendChild(filters);
  root.appendChild(kpis);
  root.appendChild(h('div', { class: 'dash-row dash-row--feed' }, [swotCard, drillCard]));
  root.appendChild(h('div', { class: 'dash-row dash-row--radar' }, [trCard, tlCard]));
  root.appendChild(h('div', { class: 'dash-row dash-row--mx' }, [mxCard, panel]));
  root.appendChild(hmCard);
  root.appendChild(tblCard);
  root.appendChild(foot);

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
    if (D.own && D.own.margin != null && m != null) kpis.appendChild(tile(pctPlain(D.own.margin), 'Our margin', 'Competitor median ' + pctPlain(Math.round(m * 10) / 10) + ' (' + comps.length + ' with a comparable margin)', D.own.margin < m ? 'threat' : 'opportunity'));
    if (cust.length) kpis.appendChild(tile(grow + ' / ' + shrink, 'Customers growing / retrenching', 'Of ' + cust.length + ' customers profiled'));
  }

  // --- SWOT board: our position in four boxes, each a count, a small chart by kind and the top items ------------------
  // Strengths and weaknesses are ours (our profile and our scores); opportunities and threats are the moves of
  // customers and competitors, rated for us. Everything is a button: a click fills the drill-down beside the board.
  function movesOf(impact) {
    return scoped().filter(function (m) { return m.impact === impact && (!state.trend || (m.trends || []).indexOf(state.trend) >= 0); })
      .sort(function (a, b) { return b.severity - a.severity || String(b.date || '').localeCompare(String(a.date || '')); });
  }
  function drill(d, scroll) { state.drill = d; drawSwot(); drawDrill(); if (scroll && root.clientWidth < 1000) drillCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  function isOn(d) { var c = state.drill || {}; return c.type === d.type && c.impact === d.impact && c.kind === d.kind && c.id === d.id && c.own === d.own; }
  function moveBox(impact, title, sub) {
    var mv = movesOf(impact), box = h('section', { class: 'dash-sw4 dash-sw4--' + impact });
    box.appendChild(h('button', { type: 'button', class: 'dash-sw4__h', 'aria-pressed': String(isOn({ type: 'moves', impact: impact })), onclick: function () { drill({ type: 'moves', impact: impact }, true); } }, [icon(impact), h('span', { class: 'dash-sw4__t', text: title }), h('span', { class: 'dash-sw4__n', text: String(mv.length) })]));
    box.appendChild(h('p', { class: 'dash-sw4__sub', text: sub }));
    if (!mv.length) { box.appendChild(h('p', { class: 'rd-faint', text: 'None in this view.' })); return box; }
    var by = {}; mv.forEach(function (m) { by[m.kind] = (by[m.kind] || 0) + 1; });
    var kinds = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }), max = by[kinds[0]];
    var bars = h('ul', { class: 'dash-kbars' });
    kinds.slice(0, 5).forEach(function (k) {
      bars.appendChild(h('li', null, [h('button', { type: 'button', class: 'dash-kbar', 'aria-pressed': String(isOn({ type: 'moves', impact: impact, kind: k })), 'aria-label': KIND[k] + ': ' + by[k] + '. Show them.', onclick: function () { drill({ type: 'moves', impact: impact, kind: k }, true); } },
        [h('span', { class: 'dash-kbar__l', text: KIND[k] }), h('span', { class: 'dash-kbar__track' }, [h('span', { class: 'dash-kbar__fill', style: 'width:' + Math.round(by[k] / max * 100) + '%' })]), h('span', { class: 'dash-kbar__n', text: String(by[k]) })])]));
    });
    box.appendChild(bars);
    var top = h('ul', { class: 'dash-sw4__top' });
    mv.slice(0, 3).forEach(function (m) {
      top.appendChild(h('li', null, [h('button', { type: 'button', class: 'dash-sw4__item', 'aria-pressed': String(isOn({ type: 'moves', impact: impact, id: m.id })), title: m.title, onclick: function () { drill({ type: 'moves', impact: impact, id: m.id }, true); } }, [h('strong', { text: m.company }), h('span', { text: ' ' + m.title.replace(new RegExp('^' + m.company.split(' ')[0] + '\\S*\\s+', 'i'), '') })])]));
    });
    box.appendChild(top);
    return box;
  }
  function ownBox(key, title, sub) {
    var o = D.own || {}, items = o[key] || [], sc = o.scores || {}, strong = key === 'strengths';
    var box = h('section', { class: 'dash-sw4 dash-sw4--' + key });
    box.appendChild(h('button', { type: 'button', class: 'dash-sw4__h', 'aria-pressed': String(isOn({ type: 'own', own: key })), onclick: function () { drill({ type: 'own', own: key }, true); } }, [h('span', { class: 'dash-sw4__t', text: title }), h('span', { class: 'dash-sw4__n', text: String(items.length) })]));
    box.appendChild(h('p', { class: 'dash-sw4__sub', text: sub }));
    var chips = h('p', { class: 'dash-scores' });
    D.axes.forEach(function (a) { var v = sc[a[0]]; if (v == null || (strong ? v < 4 : v > 2)) return; chips.appendChild(h('span', { class: 'dash-score dash-q' + v, title: a[2], text: a[1] + ' ' + v + '/5' })); });
    if (chips.childNodes.length) box.appendChild(chips);
    var top = h('ul', { class: 'dash-sw4__top' });
    items.slice(0, 3).forEach(function (t) { top.appendChild(h('li', null, [h('button', { type: 'button', class: 'dash-sw4__item', title: t, text: t, onclick: function () { drill({ type: 'own', own: key }, true); } })])); });
    box.appendChild(top);
    return box;
  }
  function drawSwot() {
    swotCard.textContent = '';
    swotCard.appendChild(h('div', { class: 'dash-card__head' }, [h('h3', { id: 'swot-h', text: 'Our position at a glance' }), h('span', { class: 'rd-faint dash-hint', text: 'Click any box, bar or line for the detail' })]));
    if (state.trend && TR[state.trend]) swotCard.appendChild(h('p', { class: 'dash-filterline' }, ['Only moves on the radar trend “' + TR[state.trend].name + '”. ', h('button', { type: 'button', class: 'dash-link', text: 'Show all', onclick: function () { state.trend = ''; drawTrends(); drawSwot(); drawDrill(); } })]));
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
  var GX = [-15, 35];
  function drawMatrix() {
    mxCard.textContent = '';
    mxCard.appendChild(h('div', { class: 'dash-card__head' }, [h('h3', { id: 'mx-h', text: 'Positioning: growth against margin' })]));
    mxCard.appendChild(h('p', { class: 'dash-note', text: 'Each bubble is a company: across, its latest reported growth; up, its latest operating, EBIT or EBITDA margin; size, revenue in USD. Click a bubble for its profile.' }));
    var pts = profiled().filter(function (c) { return c.p.growth != null && c.p.margin != null; });
    var us = own();
    if (us && us.p.growth != null && us.p.margin != null) pts.push(us);
    var off = profiled().filter(function (c) { return c.p.growth == null || c.p.margin == null; });
    var legend = h('ul', { class: 'dash-legend', 'aria-label': 'Legend' });
    [['customer', 'Customer'], ['competitor', 'Competitor'], ['both', 'Customer and competitor']].forEach(function (r) {
      if (pts.some(function (p) { return p.role === r[0]; })) legend.appendChild(h('li', null, [h('span', { class: 'dash-sw dash-sw--' + r[0], 'aria-hidden': 'true' }), r[1]]));
    });
    if (us) legend.appendChild(h('li', null, [h('span', { class: 'dash-sw dash-sw--us', 'aria-hidden': 'true' }), 'Us (Fibers segment)']));
    legend.appendChild(h('li', { class: 'rd-faint', text: 'Bubble size: revenue' }));
    mxCard.appendChild(legend);
    var wrap = h('div', { class: 'dash-plot' });
    mxCard.appendChild(wrap);
    var W = Math.max(280, wrap.clientWidth || mxCard.clientWidth - 32), H = W < 520 ? 320 : 420;
    var M = { l: 44, r: 14, t: 14, b: 40 };
    var xs = pts.map(function (p) { return p.p.growth; }), ys = pts.map(function (p) { return p.p.margin; });
    var x0 = Math.max(GX[0], Math.min(-10, Math.floor(Math.min.apply(null, xs.concat([0])) / 5) * 5)), x1 = Math.min(GX[1], Math.max(10, Math.ceil(Math.max.apply(null, xs.concat([0])) / 5) * 5));
    var y0 = Math.min(0, Math.floor(Math.min.apply(null, ys.concat([0])) / 5) * 5), y1 = Math.max(20, Math.ceil(Math.max.apply(null, ys.concat([0])) / 5) * 5);
    var X = function (v) { return M.l + (Math.max(x0, Math.min(x1, v)) - x0) / (x1 - x0) * (W - M.l - M.r); };
    var Y = function (v) { return H - M.b - (Math.max(y0, Math.min(y1, v)) - y0) / (y1 - y0) * (H - M.t - M.b); };
    var maxUsd = Math.max.apply(null, pts.map(function (p) { return p.p.usd || 0; }).concat([1]));
    var R = function (p) { return Math.max(5, Math.sqrt((p.p.usd || 0) / maxUsd) * (W < 520 ? 20 : 28)); };
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'dash-svg', role: 'img', 'aria-label': 'Scatter of ' + pts.length + ' companies by growth and margin. The table view below lists the same values.' });
    var stepX = (x1 - x0) > 30 ? 10 : 5;
    for (var gx = Math.ceil(x0 / stepX) * stepX; gx <= x1; gx += stepX) {
      svg.appendChild(s('line', { x1: X(gx), x2: X(gx), y1: M.t, y2: H - M.b, class: gx === 0 ? 'dash-axis0' : 'dash-grid' }));
      var tx = s('text', { x: X(gx), y: H - M.b + 16, class: 'dash-tick', 'text-anchor': 'middle' }); tx.textContent = pct(gx); svg.appendChild(tx);
    }
    for (var gy = y0; gy <= y1; gy += 5) {
      svg.appendChild(s('line', { x1: M.l, x2: W - M.r, y1: Y(gy), y2: Y(gy), class: gy === 0 ? 'dash-axis0' : gy === 10 ? 'dash-ref' : 'dash-grid' }));
      var ty = s('text', { x: M.l - 6, y: Y(gy) + 4, class: 'dash-tick', 'text-anchor': 'end' }); ty.textContent = gy + '%'; svg.appendChild(ty);
    }
    var at = s('text', { x: W - M.r, y: H - 6, class: 'dash-axt', 'text-anchor': 'end' }); at.textContent = 'Growth →'; svg.appendChild(at);
    var ay = s('text', { x: M.l - 36, y: M.t + 2, class: 'dash-axt', transform: 'rotate(-90 ' + (M.l - 36) + ' ' + (M.t + 2) + ')', 'text-anchor': 'end' }); ay.textContent = 'Margin →'; svg.appendChild(ay);
    var placed = [];
    [['Shrinking, high margin', M.l + 6, M.t + 14, 'start'], ['Growing, high margin', W - M.r - 6, M.t + 14, 'end'], ['Shrinking, thin margin', M.l + 6, H - M.b - 8, 'start'], ['Growing, thin margin', W - M.r - 6, H - M.b - 8, 'end']].forEach(function (q) {
      var t = s('text', { x: q[1], y: q[2], class: 'dash-quad', 'text-anchor': q[3] }); t.textContent = q[0]; svg.appendChild(t);
      var qw = q[0].length * 5.6; placed.push({ x: q[3] === 'end' ? q[1] - qw : q[1], y: q[2] - 11, w: qw, h: 14 });
    });
    var marks = s('g');
    svg.appendChild(marks);
    var labels = [];
    var fits = function (b) { return b.x >= M.l && b.x + b.w <= W - M.r && placed.every(function (o) { return b.x > o.x + o.w || b.x + b.w < o.x || b.y > o.y + o.h || b.y + b.h < o.y; }); };
    pts.slice().sort(function (a, b) { return (b.p.usd || 0) - (a.p.usd || 0); }).forEach(function (p) {
      var r = R(p), cx = Math.min(W - M.r - r, Math.max(M.l + r, X(p.p.growth))), cy = Math.max(M.t + r, Math.min(H - M.b - r, Y(p.p.margin))), clamped = p.p.growth > x1 || p.p.growth < x0 || p.p.margin > y1 || p.p.margin < y0;
      var g = s('g', { class: 'dash-pt' + (state.sel === p.slug ? ' is-sel' : ''), tabindex: '0', role: 'button', 'aria-label': p.name + ': growth ' + pct(p.p.growth) + ', margin ' + pctPlain(p.p.margin) + ', revenue ' + usd(p.p.usd), 'data-slug': p.slug });
      g.appendChild(s('circle', { cx: cx, cy: cy, r: Math.max(r, 12), class: 'dash-hit' }));
      if (p.slug === 'us') g.appendChild(s('rect', { x: cx - 8, y: cy - 8, width: 16, height: 16, transform: 'rotate(45 ' + cx + ' ' + cy + ')', class: 'dash-dot dash-dot--us' }));
      else g.appendChild(s('circle', { cx: cx, cy: cy, r: r, class: 'dash-dot dash-dot--' + p.role }));
      if (clamped) { var ar = s('path', { d: 'M' + (cx + Math.min(r, 6) + 3) + ' ' + (cy - 4) + 'l6 4-6 4z', class: 'dash-off' }); g.appendChild(ar); }
      tipAt(g, function () { return [p.name + (p.slug === 'us' ? '' : ' · ' + ROLE[p.role]), 'Growth ' + pct(p.p.growth) + (clamped && p.p.growth > x1 ? ' (off the scale)' : '') + ': ' + (p.p.growth_label || ''), 'Margin ' + pctPlain(p.p.margin) + ': ' + (p.p.margin_label || ''), 'Revenue ' + usd(p.p.usd) + (p.p.usd_label ? ': ' + p.p.usd_label : '')]; });
      g.addEventListener('click', function () { select(p.slug, false); });
      g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(p.slug, false); } });
      marks.appendChild(g);
      if (p.slug === 'us' || state.sel === p.slug || (p.p.relevance >= 4) || (p.p.usd || 0) > maxUsd * 0.3) labels.push({ p: p, cx: cx, cy: cy, r: p.slug === 'us' ? 10 : r });
    });
    labels.sort(function (a, b) { return (b.p.slug === 'us') - (a.p.slug === 'us') || (b.p.slug === state.sel) - (a.p.slug === state.sel); });
    labels.forEach(function (l) {
      var txt = l.p.slug === 'us' ? 'Us' : l.p.name.replace(/ (Group|International|Industries|Tire and Technology|Group AB)$/,'');
      var w = txt.length * 6.6 + 4, hgt = 14;
      var tries = [{ x: l.cx + l.r + 4, y: l.cy - 7, a: 'start' }, { x: l.cx - l.r - 4 - w, y: l.cy - 7, a: 'end' }, { x: l.cx - w / 2, y: l.cy - l.r - 16, a: 'middle' }, { x: l.cx - w / 2, y: l.cy + l.r + 2, a: 'middle' }];
      for (var i = 0; i < tries.length; i++) {
        var b = { x: tries[i].x, y: tries[i].y, w: w, h: hgt };
        if (!fits(b)) continue;
        placed.push(b);
        var tx = tries[i].a === 'start' ? b.x : tries[i].a === 'end' ? b.x + w : b.x + w / 2;
        var t = s('text', { x: tx, y: b.y + 11, class: 'dash-lbl' + (l.p.slug === 'us' ? ' dash-lbl--us' : ''), 'text-anchor': tries[i].a }); t.textContent = txt; svg.appendChild(t);
        break;
      }
    });
    wrap.appendChild(svg);
    var foot = h('p', { class: 'dash-note' }, ['Margins are as each company reports them, so EBITDA (us, Kordsa, SASA, Lenzing, Magnera, Fibertex, Reliance) sits higher than EBIT for the same business. Growth beyond ' + pct(x1) + ' is drawn at the edge with an arrow. ' + (D.rates || '')]);
    mxCard.appendChild(foot);
    if (off.length) {
      var p = h('p', { class: 'dash-note' }, ['Not plotted, no comparable margin or growth: ']);
      off.forEach(function (c, i) { p.appendChild(h('button', { type: 'button', class: 'dash-link', text: c.name, onclick: function () { select(c.slug, false); } })); if (i < off.length - 1) p.appendChild(document.createTextNode(', ')); });
      mxCard.appendChild(p);
    }
  }

  // --- Company panel -------------------------------------------------------------------------------------------------
  function drawPanel() {
    panel.textContent = '';
    var c = pick(state.sel) || own();
    if (!c || !c.p) { panel.appendChild(h('p', { class: 'rd-faint', text: 'Pick a company on the matrix, the heatmap or the feed to see its profile.' })); return; }
    var p = c.p, isUs = c.slug === 'us';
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
    panel.appendChild(h('p', { class: 'dash-panel__foot' }, [isUs ? (p.source ? h('a', { href: p.source, target: '_blank', rel: 'noopener noreferrer', text: 'IVL 2025 annual report' }) : null) : h('a', { href: '/companies/' + c.slug, text: 'Reports and figures for ' + c.name }), isUs ? null : h('button', { type: 'button', class: 'dash-link', text: 'Back to our position', onclick: function () { select('us', false); } })]));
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
    var t = h('table', { class: 'dash-heat' });
    var hr = h('tr', null, [h('th', { scope: 'col', text: 'Company' })]);
    D.axes.concat([['avg', 'Average', 'Mean of the six scores']]).forEach(function (a) {
      var b = h('button', { type: 'button', class: 'dash-sort', 'aria-pressed': String(key === a[0]), title: a[2], text: a[1], onclick: function () { state.sort = a[0]; drawHeatmap(); } });
      hr.appendChild(h('th', { scope: 'col', 'aria-sort': key === a[0] ? 'descending' : null }, [b]));
    });
    t.appendChild(h('thead', null, [hr]));
    var tb = h('tbody');
    rows.forEach(function (c) {
      var isUs = c.slug === 'us';
      var name = h('button', { type: 'button', class: 'dash-link', text: isUs ? 'Us: ' + c.name.replace(/ \(us\)$/, '') : c.name, onclick: function () { select(c.slug, false); } });
      var tr = h('tr', { class: (isUs ? 'is-us' : '') + (state.sel === c.slug ? ' is-sel' : '') }, [h('th', { scope: 'row' }, [name])]);
      D.axes.forEach(function (a) {
        var v = c.p.scores[a[0]], ref = us && us.p.scores ? us.p.scores[a[0]] : null;
        var td = h('td', { class: 'dash-cell' + (v ? ' dash-q' + v : ''), tabindex: '0', text: v ? String(v) : '–' });
        tipAt(td, function () { return [c.name + ' · ' + a[1] + ': ' + (v || 'n/a') + ' of 5', a[2], isUs || ref == null || !v ? '' : v > ref ? 'Stronger than us (' + ref + ')' : v < ref ? 'Weaker than us (' + ref + ')' : 'Level with us (' + ref + ')'].filter(Boolean); });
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

  // --- Table view ----------------------------------------------------------------------------------------------------
  var TCOLS = [['name', 'Company'], ['role', 'Role'], ['usd', 'Revenue', 1], ['growth', 'Growth', 1], ['margin', 'Margin', 1], ['posture', 'Posture'], ['signal', 'Signal'], ['relevance', 'Relevance', 1]];
  function drawTable() {
    var open = tblCard.open;
    tblCard.textContent = '';
    tblCard.appendChild(h('summary', { text: 'Table view of the profiles' }));
    var val = function (c, k) { return k === 'name' ? c.name : k === 'role' ? c.role : c.p[k]; };
    var rows = profiled().slice().sort(function (a, b) {
      var x = val(a, state.tsort), y = val(b, state.tsort);
      if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * state.tdir;
    });
    var us = own(); if (us) rows.unshift(us);
    var t = h('table', { class: 'co-table dash-table' });
    t.appendChild(h('thead', null, [h('tr', null, TCOLS.map(function (c) {
      var on = state.tsort === c[0];
      return h('th', { scope: 'col', class: c[2] && c[0] !== 'relevance' ? 'num' : null, 'aria-sort': on ? (state.tdir > 0 ? 'ascending' : 'descending') : null }, [h('button', { type: 'button', class: 'dash-sort', 'aria-pressed': String(on), text: c[1] + (on ? (state.tdir > 0 ? ' ↑' : ' ↓') : ''), onclick: function () { if (on) state.tdir = -state.tdir; else { state.tsort = c[0]; state.tdir = c[2] ? -1 : 1; } drawTable(); } })]);
    }))]));
    t.appendChild(h('tbody', null, rows.map(function (c) {
      return h('tr', null, [h('th', { scope: 'row' }, [c.slug === 'us' ? c.name : h('a', { href: '/companies/' + c.slug, text: c.name })]), h('td', { text: c.slug === 'us' ? 'Us' : ROLE[c.role] }), h('td', { class: 'num', text: usd(c.p.usd) }), h('td', { class: 'num', title: c.p.growth_label || '', text: pct(c.p.growth) }), h('td', { class: 'num', title: c.p.margin_label || '', text: pctPlain(c.p.margin) }), h('td', { text: POSTURE[c.p.posture] || '' }), h('td', { text: SIGNAL[c.p.signal] || '' }), h('td', { text: c.p.relevance ? c.p.relevance + ' of 5' : '' })]);
    })));
    tblCard.appendChild(h('div', { class: 'dash-scroll' }, [t]));
    tblCard.open = open;
  }
  function drawFoot() {
    var a = D.asOf || {};
    foot.textContent = (a.latest ? 'Latest move dated ' + day(a.latest) + '. ' : '') + (a.refreshed ? 'Last monthly refresh ' + day(String(a.refreshed).slice(0, 10)) + '. ' : '') + (a.monthly ? 'Refreshed every month from the signals the radar keeps; profiles are updated when a new report is read.' : 'The monthly refresh is switched off.');
  }

  function select(slug, scroll) {
    state.sel = slug;
    drawMatrix(); drawPanel(); drawHeatmap();
    if (scroll) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function draw() {
    roleBar.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-role') === state.role)); });
    var c = pick(state.sel);
    if (state.sel !== 'us' && (!c || !roleOk(c.role))) state.sel = 'us';
    drawKpis(); drawSwot(); drawDrill(); drawTrends(); drawTimeline(); drawMatrix(); drawPanel(); drawHeatmap(); drawTable(); drawFoot();
  }
  draw();
  var rw = 0, timer;
  window.addEventListener('resize', function () { clearTimeout(timer); timer = setTimeout(function () { if (Math.abs(root.clientWidth - rw) > 20) { rw = root.clientWidth; drawMatrix(); drawTimeline(); } }, 150); });
  rw = root.clientWidth;
})();
