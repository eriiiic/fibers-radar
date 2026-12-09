// Fibers Radar, new front end: the frame's behaviour. Theme switch (light by default, choice kept in localStorage
// "theme"), the menu on phones, and the top bar search over companies, trends and moves (/api/search.json, press "/").
(function () {
  var root = document.documentElement;
  var tb = document.getElementById('v2-theme');
  function label() { if (tb) tb.setAttribute('aria-label', root.dataset.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'); }
  label();
  if (tb) tb.addEventListener('click', function () {
    if (root.dataset.theme === 'dark') delete root.dataset.theme; else root.dataset.theme = 'dark';
    try { localStorage.setItem('theme', root.dataset.theme || 'light'); } catch (e) { /* private mode */ }
    label();
  });

  var side = document.getElementById('v2-side'), mb = document.getElementById('v2-menu'), scrim = document.getElementById('v2-scrim');
  function menu(open) { if (!side) return; side.classList.toggle('is-open', open); if (mb) mb.setAttribute('aria-expanded', String(open)); if (scrim) scrim.hidden = !open; }
  if (mb) mb.addEventListener('click', function () { menu(!side.classList.contains('is-open')); });
  if (scrim) scrim.addEventListener('click', function () { menu(false); });

  var input = document.getElementById('v2-find'), list = document.getElementById('v2-find-list');
  if (!input || !list) return;
  var index = null, loading = null, hits = [], sel = -1;
  var KIND = { c: 'Company', t: 'Trend', m: 'Move' };
  function load() {
    if (index || loading) return loading;
    loading = fetch('/api/search.json', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (d) { index = d; return d; }).catch(function () { index = []; });
    return loading;
  }
  function fold(s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, ''); }
  function esc(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function draw() {
    if (!hits.length) { list.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
    list.innerHTML = hits.map(function (h, i) { return '<li><a role="option" href="' + esc(h[2]) + '" aria-selected="' + (i === sel) + '"><i>' + KIND[h[0]] + '</i>' + esc(h[1]) + '<span>' + esc(h[3]) + '</span></a></li>'; }).join('');
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
  }
  function search() {
    var q = fold(input.value).trim();
    if (q.length < 2 || !index) { hits = []; draw(); return; }
    var words = q.split(/\s+/);
    var scored = [];
    index.forEach(function (h) {
      var name = fold(h[1]), all = name + ' ' + fold(h[3]);
      if (!words.every(function (w) { return all.indexOf(w) >= 0; })) return;
      var s = (name.indexOf(q) === 0 ? 0 : name.indexOf(q) > 0 ? 1 : 2) + (h[0] === 'c' ? 0 : h[0] === 't' ? 0.5 : 1);
      scored.push([s, h]);
    });
    scored.sort(function (a, b) { return a[0] - b[0]; });
    hits = scored.slice(0, 10).map(function (x) { return x[1]; }); sel = hits.length ? 0 : -1; draw();
  }
  input.addEventListener('focus', load);
  input.addEventListener('input', function () { (load() || Promise.resolve()).then(search); });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!hits.length) return; e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; draw(); }
    else if (e.key === 'Enter') { if (hits[sel]) { e.preventDefault(); location.href = hits[sel][2]; } }
    else if (e.key === 'Escape') { input.value = ''; hits = []; draw(); input.blur(); }
  });
  input.form.addEventListener('submit', function (e) { if (hits[0]) { e.preventDefault(); location.href = hits[0][2]; } });
  document.addEventListener('click', function (e) { if (!input.form.contains(e.target)) { hits = []; draw(); } });
  // "/" goes to this search, except on the Companies table, whose own filter box is shown there and keeps the key.
  document.addEventListener('keydown', function (e) {
    var wf = document.getElementById('ws-find');
    if (e.key !== '/' || e.metaKey || e.ctrlKey || (wf && wf.offsetParent)) return;
    var t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    e.preventDefault(); input.focus();
  });
})();

// The overview radar: pointing at a trend in the ring lists lights its dot on the chart, and the other way round.
(function () {
  var fig = document.querySelector('.v2-radar__fig');
  var board = document.querySelector('.v2-rb');
  if (!fig || !board) return;
  function hot(href, on) {
    fig.classList.toggle('has-hot', on);
    fig.querySelectorAll('.rd-dot').forEach(function (d) { d.classList.toggle('is-hot', on && d.getAttribute('href') === href); });
    board.querySelectorAll('li[data-trend]').forEach(function (li) { li.classList.toggle('is-hot', on && li.getAttribute('data-trend') === href); });
  }
  function wire(el, href) {
    el.addEventListener('mouseenter', function () { hot(href, true); });
    el.addEventListener('mouseleave', function () { hot(href, false); });
    el.addEventListener('focusin', function () { hot(href, true); });
    el.addEventListener('focusout', function () { hot(href, false); });
  }
  board.querySelectorAll('li[data-trend]').forEach(function (li) { wire(li, li.getAttribute('data-trend')); });
  fig.querySelectorAll('.rd-dot').forEach(function (d) { wire(d, d.getAttribute('href')); });
})();
