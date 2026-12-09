// Ask the radar: a side column on the overview. Questions go to POST /api/ask, which answers only from this site's
// facts and lists the pages it used. Plain text in, plain text out. Questions on one topic form a thread: each
// follow-up is sent with the earlier turns, until "New topic" starts afresh. The thread lasts for the browser tab.
(function () {
  var bu = new URLSearchParams(location.search).get('bu') || '';
  var btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'v2-askbtn is-hello'; btn.setAttribute('aria-controls', 'v2-ask');
  btn.innerHTML = '<span class="v2-askbtn__i"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4Z"/><path d="M8 9.5h8M8 12.5h5" stroke-linecap="round"/></svg></span><span class="v2-askbtn__t">Ask the radar<small>Companies, trends, markets</small></span>';
  var box = document.createElement('aside');
  box.className = 'v2-ask'; box.id = 'v2-ask'; box.hidden = true; box.setAttribute('aria-labelledby', 'v2-ask-h');
  var INTRO = '<div class="v2-ask__intro"><p>Answers come only from this site: the trends on the radar, the key moves of customers and competitors, and their published results. Each answer lists the pages it used. Ask a follow-up to dig deeper; start a new topic when you change subject.</p>'
    + '<ul class="v2-ask__try"><li><button type="button">Which competitors lost margin in the last quarter, and why?</button></li><li><button type="button">What should Mobility watch in tyre cord over the next six months?</button></li><li><button type="button">Which customers read as negative for us in their latest results?</button></li></ul></div>';
  box.innerHTML = '<header><h2 id="v2-ask-h">Ask the radar</h2><button type="button" class="v2-btn v2-ask__new" data-new hidden>New topic</button><button type="button" class="v2-ib" data-close aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>'
    + '<div class="v2-ask__out" id="v2-ask-out" aria-live="polite">' + INTRO + '</div>'
    + '<form id="v2-ask-form"><label class="sr" for="v2-ask-q">Your question</label><textarea id="v2-ask-q" rows="2" maxlength="400" placeholder="Ask about a company, a trend or a unit"></textarea><button type="submit" class="v2-btn v2-btn--pr">Ask</button></form>';
  document.body.appendChild(btn); document.body.appendChild(box);
  var out = box.querySelector('#v2-ask-out'), q = box.querySelector('#v2-ask-q'), form = box.querySelector('form');
  function open(o) { box.hidden = !o; btn.hidden = o; if (o) q.focus(); else btn.focus(); }
  setTimeout(function () { btn.classList.remove('is-hello'); }, 4500);
  btn.addEventListener('click', function () { open(true); });
  box.querySelector('[data-close]').addEventListener('click', function () { open(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !box.hidden) open(false); });
  function el(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; }
  var newBtn = box.querySelector('[data-new]');
  var KEY = 'fr_ask_thread';
  var thread = [];
  try { thread = JSON.parse(sessionStorage.getItem(KEY) || '[]') || []; } catch (e) { thread = []; }
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(thread.slice(-8))); } catch (e) { /* private mode */ } }
  function sourcesOf(list) {
    var s = el('p', 'v2-ask__src', 'Used: ');
    list.forEach(function (x, i) { var l = el('a', '', x.title); l.href = x.href; s.appendChild(l); if (i < list.length - 1) s.appendChild(document.createTextNode(', ')); });
    return s;
  }
  // The answer's light formatting, drawn as elements (never as HTML): **bold**, "## " section titles, "- " bullets,
  // and "KPI: label | value | change" lines as figure tiles, with a rise in green and a fall in red.
  function inline(node, text) {
    String(text).split(/(\*\*[^*]+\*\*)/).forEach(function (part) {
      if (/^\*\*[^*]+\*\*$/.test(part)) node.appendChild(el('strong', '', part.slice(2, -2)));
      else if (part) node.appendChild(document.createTextNode(part.replace(/\*\*/g, '')));
    });
    return node;
  }
  function render(text) {
    var box = el('div', 'v2-ask__a'), list = null, kpis = null;
    String(text).split(/\n/).forEach(function (raw) {
      var line = raw.trim();
      if (!line) { list = null; return; }
      var k = /^KPI:\s*(.+)$/i.exec(line);
      if (k) {
        var f = k[1].split('|').map(function (x) { return x.trim(); });
        if (!kpis) { kpis = el('div', 'v2-ask__kpis'); box.appendChild(kpis); }
        var tile = el('div', 'v2-ask__kpi');
        tile.appendChild(el('span', 'v2-ask__kl', f[0] || ''));
        tile.appendChild(el('b', 'v2-ask__kv', f[1] || ''));
        if (f[2]) { var c = el('span', 'v2-ask__kc', f[2]); c.className += /^[+↑]/.test(f[2]) ? ' is-up' : /^[-−–↓]/.test(f[2]) ? ' is-down' : ''; tile.appendChild(c); }
        kpis.appendChild(tile); list = null; return;
      }
      kpis = null;
      var h = /^#{1,4}\s*(.+)$/.exec(line);
      if (h) { box.appendChild(el('h4', 'v2-ask__h', h[1].replace(/\*\*/g, ''))); list = null; return; }
      var b = /^[-•*]\s+(.+)$/.exec(line);
      if (b) { if (!list) { list = el('ul', 'v2-ask__ul'); box.appendChild(list); } list.appendChild(inline(el('li'), b[1])); return; }
      list = null;
      box.appendChild(inline(el('p', /^\*\*/.test(line) && box.childNodes.length === 0 ? 'v2-ask__lead' : ''), line));
    });
    return box;
  }
  function turnEl(t) {
    var w = el('div', 'v2-ask__turn');
    w.appendChild(el('p', 'v2-ask__q', t.q));
    var a = t.a && !t.fallback ? render(t.a) : el('p', 'v2-ask__a' + (t.fallback ? ' is-note' : ''), t.a || ''); w.appendChild(a);
    if (t.sources && t.sources.length) w.appendChild(sourcesOf(t.sources));
    return { w: w, a: a };
  }
  function draw() {
    out.innerHTML = '';
    if (!thread.length) { out.innerHTML = INTRO; newBtn.hidden = true; return; }
    thread.forEach(function (t) { out.appendChild(turnEl(t).w); });
    newBtn.hidden = false;
    q.placeholder = 'Ask a follow-up, or start a new topic';
    out.scrollTop = out.scrollHeight;
  }
  function ask(text) {
    if (!thread.length) out.innerHTML = '';
    var history = thread.filter(function (t) { return !t.fallback && t.a; }).slice(-4).map(function (t) { return { q: t.q, a: t.a }; });
    var turn = { q: text, a: '' };
    var v = turnEl({ q: text, a: 'Reading the facts…' });
    v.a.classList.add('is-wait');
    out.appendChild(v.w); out.scrollTop = out.scrollHeight;
    newBtn.hidden = false;
    q.value = ''; q.disabled = true;
    fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q: text, bu: bu, history: history }) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        turn.a = d.error || d.answer || 'No answer.'; turn.sources = d.sources || []; turn.fallback = !!(d.error || d.fallback);
        var drawn = turn.fallback ? el('p', 'v2-ask__a is-note', turn.a) : render(turn.a);
        v.w.replaceChild(drawn, v.a); v.a = drawn;
        if (turn.sources.length) v.w.appendChild(sourcesOf(turn.sources));
        thread.push(turn); save();
        q.placeholder = 'Ask a follow-up, or start a new topic';
      })
      .catch(function () { v.a.textContent = 'The question could not be sent. Check the connection and try again.'; v.a.classList.remove('is-wait'); q.value = text; })
      .then(function () { q.disabled = false; q.focus(); v.w.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
  }
  newBtn.addEventListener('click', function () { thread = []; save(); q.value = ''; q.placeholder = 'Ask about a company, a trend or a unit'; draw(); q.focus(); });
  form.addEventListener('submit', function (e) { e.preventDefault(); var t = q.value.trim(); if (t.length < 3 || q.disabled) return; ask(t); });
  q.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  out.addEventListener('click', function (e) { var b = e.target.closest('.v2-ask__try button'); if (b) ask(b.textContent); });
  draw();
})();
