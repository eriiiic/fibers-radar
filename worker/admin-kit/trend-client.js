// Browser code of the trend chart (admin-kit/charts.js trendChart). Shipped as the source of this function, so it must
// not use anything from the module around it. It draws SVG from the JSON next to each [data-trend] block.

export function trendClient() {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (parent) parent.append(e);
    return e;
  };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  for (const box of document.querySelectorAll('[data-trend]')) {
    const spec = JSON.parse(box.querySelector('script[type="application/json"]').textContent);
    const plot = box.querySelector('.trend-plot');
    const sum = box.querySelector('.trend-sum');
    const legend = box.querySelector('.trend-legend');
    const hidden = new Set();
    let metric = spec.metric;
    let focus = -1;
    let drawn = false;

    const m = () => spec.metrics.find((x) => x.key === metric);
    const money = (v, digits = 0) => new Intl.NumberFormat([], { style: 'currency', currency: spec.currency || 'EUR', maximumFractionDigits: digits, minimumFractionDigits: digits }).format(v);
    const fmt = (v, exact) => (m().money ? money(v, exact && v < 1000 ? 2 : 0) : new Intl.NumberFormat().format(Math.round(v)));
    const short = (v) => (m().money ? new Intl.NumberFormat([], { style: 'currency', currency: spec.currency || 'EUR', notation: 'compact', maximumFractionDigits: 1 }).format(v) : new Intl.NumberFormat([], { notation: 'compact', maximumFractionDigits: 1 }).format(v));
    const day = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString([], { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const wday = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

    /** Days, or weeks when the period is long, so bars stay readable. */
    function buckets() {
      const n = spec.dates.length, size = n > 120 ? 7 : 1;
      const out = [];
      for (let end = n; end > 0; end -= size) out.unshift([Math.max(0, end - size), end]);
      return { size, list: out };
    }

    function data() {
      const { size, list } = buckets();
      const series = spec.series.filter((s) => !hidden.has(s.name) && s.data[metric]);
      const add = (arr, [a, b]) => (arr ? arr.slice(a, b).reduce((x, y) => x + (y || 0), 0) : 0);
      const cols = list.map((r) => ({
        from: spec.dates[r[0]], to: spec.dates[r[1] - 1],
        parts: series.map((s) => ({ name: s.name, color: s.color, v: add(s.data[metric], r) })),
        prev: spec.prev?.[metric] ? add(spec.prev[metric], r) : null,
      }));
      cols.forEach((c) => { c.total = c.parts.reduce((a, p) => a + p.v, 0); });
      return { size, cols, series };
    }

    function niceMax(v) {
      if (v <= 0) return 1;
      const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
      return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
    }

    function summary(cols) {
      const now = cols.reduce((a, c) => a + c.total, 0);
      const hasPrev = spec.prev?.[metric] && !hidden.size;
      const before = hasPrev ? cols.reduce((a, c) => a + (c.prev || 0), 0) : null;
      let d = '';
      if (before) {
        const p = Math.round(((now - before) / before) * 100);
        d = '<span class="' + (p >= 0 ? 'up' : 'down') + '">' + (p >= 0 ? '▲ ' : '▼ ') + Math.abs(p) + '%</span> vs the previous period';
      }
      sum.innerHTML = '<b>' + fmt(now) + '</b><span>' + m().label.toLowerCase() + (hidden.size ? ', ' + (spec.series.length - hidden.size) + ' of ' + spec.series.length + ' sites' : '') + '</span>' + (d ? '<span class="trend-d">' + d + '</span>' : '');
    }

    function draw() {
      const { size, cols } = data();
      summary(cols);
      plot.textContent = '';
      const W = Math.max(280, plot.clientWidth), H = W < 520 ? 190 : 250, L = 46, B = 24, T = 8;
      const iw = W - L - 4, ih = H - B - T;
      const max = niceMax(Math.max(4, ...cols.map((c) => Math.max(c.total, c.prev || 0))) / 4) * 4;
      const svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'trend-svg' }, plot);
      for (let i = 0; i <= 4; i++) {
        const y = T + ih - (i / 4) * ih;
        el('line', { x1: L, x2: W, y1: y, y2: y, class: i ? 'g' : 'g0' }, svg);
        const t = el('text', { x: L - 8, y: y + 4, 'text-anchor': 'end', class: 'ax' }, svg);
        t.textContent = short((max * i) / 4);
      }
      const slot = iw / cols.length, bw = Math.max(1.5, Math.min(34, slot * (cols.length > 60 ? 0.8 : 0.62)));
      const x0 = (i) => L + i * slot + (slot - bw) / 2;
      const yv = (v) => T + ih - (v / max) * ih;
      const gBars = el('g', { class: 'bars' }, svg);
      cols.forEach((c, i) => {
        let acc = 0;
        const g = el('g', { 'data-i': i }, gBars);
        c.parts.forEach((p, k) => {
          if (!p.v) return;
          const y1 = yv(acc + p.v), h = yv(acc) - y1;
          acc += p.v;
          const top = k === c.parts.length - 1 || c.parts.slice(k + 1).every((q) => !q.v);
          el('rect', { x: x0(i), y: y1, width: bw, height: Math.max(0.5, h - (top ? 0 : 0.6)), fill: p.color, rx: top ? Math.min(3, bw / 3) : 0 }, g);
        });
      });
      if (cols.some((c) => c.prev != null) && !hidden.size) {
        const pts = cols.map((c, i) => (L + i * slot + slot / 2).toFixed(1) + ',' + yv(c.prev || 0).toFixed(1)).join(' ');
        el('polyline', { points: pts, class: 'prev' }, svg);
      }
      const every = Math.max(1, Math.ceil(cols.length / (W < 520 ? 4 : 7)));
      cols.forEach((c, i) => {
        if (i % every && i !== cols.length - 1) return;
        if (i % every && i - Math.floor(i / every) * every < every * 0.7) return;
        const t = el('text', { x: L + i * slot + slot / 2, y: H - 6, 'text-anchor': 'middle', class: 'ax' }, svg);
        t.textContent = day(c.from);
      });
      const cursor = el('rect', { class: 'cur', y: T, height: ih, width: slot, x: -999 }, svg);
      if (!drawn && !reduce) gBars.style.animation = 'grow .7s cubic-bezier(.2,.7,.2,1) both';
      drawn = true;

      let tip = box.querySelector('.trend-tip');
      if (!tip) { tip = document.createElement('div'); tip.className = 'trend-tip'; plot.parentNode.insertBefore(tip, plot.nextSibling); }
      tip.hidden = true;
      const show = (i) => {
        focus = i;
        if (i < 0) { tip.hidden = true; cursor.setAttribute('x', -999); return; }
        const c = cols[i];
        cursor.setAttribute('x', L + i * slot);
        const when = size > 1 ? day(c.from) + ' – ' + day(c.to) : wday(c.from);
        const rows = c.parts.filter((p) => p.v).sort((a, b) => b.v - a.v).map((p) => '<li><i style="background:' + p.color + '"></i>' + p.name + '<b>' + fmt(p.v, true) + '</b></li>').join('');
        tip.innerHTML = '<div class="tt-h">' + when + '</div>' + (c.parts.length > 1 ? '<ul>' + rows + '</ul>' : '') + '<div class="tt-t">' + (c.parts.length > 1 ? 'Total' : m().label) + '<b>' + fmt(c.total, true) + '</b></div>' + (c.prev != null && !hidden.size ? '<div class="tt-p">Previous period<b>' + fmt(c.prev, true) + '</b></div>' : '');
        tip.hidden = false;
        const bx = plot.offsetLeft + ((L + i * slot + slot / 2) / W) * plot.clientWidth;
        const right = bx + 14 + tip.offsetWidth < box.clientWidth;
        const left = Math.max(0, right ? bx + 14 : bx - 14 - tip.offsetWidth);
        tip.style.left = left + 'px';
        tip.style.top = (plot.offsetTop + 6) + 'px';
      };
      const pick = (e) => {
        const r = svg.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * W;
        show(x < L ? -1 : Math.min(cols.length - 1, Math.max(0, Math.floor((x - L) / slot))));
      };
      svg.addEventListener('pointermove', pick);
      svg.addEventListener('pointerdown', pick);
      svg.addEventListener('pointerleave', () => show(-1));
      plot.onkeydown = (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Escape') return;
        e.preventDefault();
        if (e.key === 'Escape') return show(-1);
        show(Math.min(cols.length - 1, Math.max(0, (focus < 0 ? cols.length : focus) + (e.key === 'ArrowLeft' ? -1 : 1))));
      };
      plot.onblur = () => show(-1);
    }

    function drawLegend() {
      legend.textContent = '';
      if (spec.series.length < 2) {
        legend.innerHTML = spec.prev?.[metric] ? '<span class="lg-prev">Previous period</span>' : '';
        return;
      }
      for (const s of spec.series) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'lg';
        b.setAttribute('aria-pressed', String(!hidden.has(s.name)));
        b.title = 'Show or hide ' + s.name;
        b.innerHTML = '<i style="background:' + s.color + '"></i>' + s.name;
        b.disabled = !s.data[metric];
        b.onclick = () => {
          if (hidden.has(s.name)) hidden.delete(s.name); else if (hidden.size < spec.series.length - 1) hidden.add(s.name);
          drawLegend(); draw();
        };
        legend.append(b);
      }
      if (spec.prev?.[metric]) legend.insertAdjacentHTML('beforeend', '<span class="lg-prev">Previous period' + (hidden.size ? ' (all sites shown only)' : '') + '</span>');
    }

    box.querySelectorAll('[data-metric]').forEach((t) => t.addEventListener('click', () => {
      metric = t.dataset.metric;
      box.querySelectorAll('[data-metric]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
      drawLegend(); draw();
    }));
    drawLegend();
    draw();
    let w = plot.clientWidth;
    new ResizeObserver(() => { if (Math.abs(plot.clientWidth - w) > 4) { w = plot.clientWidth; draw(); } }).observe(plot);
  }
}
