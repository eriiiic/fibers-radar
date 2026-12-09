// Ask the radar: a side column on the overview. Questions go to POST /api/ask, which answers only from this site's
// facts and lists the pages it used. Plain text in, plain text out.
(function () {
  var bu = new URLSearchParams(location.search).get('bu') || '';
  var btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'v2-askbtn is-hello'; btn.setAttribute('aria-controls', 'v2-ask');
  btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4Z"/></svg>Ask the radar';
  var box = document.createElement('aside');
  box.className = 'v2-ask'; box.id = 'v2-ask'; box.hidden = true; box.setAttribute('aria-labelledby', 'v2-ask-h');
  box.innerHTML = '<header><h2 id="v2-ask-h">Ask the radar</h2><button type="button" class="v2-ib" data-close aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>'
    + '<div class="v2-ask__out" id="v2-ask-out" aria-live="polite"><p>Answers come only from this site: the trends on the radar, the key moves of customers and competitors, and their published results. Each answer lists the pages it used.</p>'
    + '<ul class="v2-ask__try"><li><button type="button">Which competitors lost margin in the last quarter, and why?</button></li><li><button type="button">What should Mobility watch in tyre cord over the next six months?</button></li><li><button type="button">Which customers read as negative for us in their latest results?</button></li></ul></div>'
    + '<form id="v2-ask-form"><label class="sr" for="v2-ask-q">Your question</label><textarea id="v2-ask-q" rows="2" maxlength="400" placeholder="Ask about a company, a trend or a unit"></textarea><button type="submit" class="v2-btn v2-btn--pr">Ask</button></form>';
  document.body.appendChild(btn); document.body.appendChild(box);
  var out = box.querySelector('#v2-ask-out'), q = box.querySelector('#v2-ask-q'), form = box.querySelector('form');
  function open(o) { box.hidden = !o; btn.hidden = o; if (o) q.focus(); else btn.focus(); }
  setTimeout(function () { btn.classList.remove('is-hello'); }, 4500);
  btn.addEventListener('click', function () { open(true); });
  box.querySelector('[data-close]').addEventListener('click', function () { open(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !box.hidden) open(false); });
  function el(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; }
  function ask(text) {
    out.innerHTML = '';
    out.appendChild(el('p', 'v2-ask__q', text));
    var a = el('p', 'v2-ask__a', 'Reading the facts…'); out.appendChild(a);
    fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q: text, bu: bu }) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        a.textContent = d.error || d.answer || 'No answer.';
        if (d.sources && d.sources.length) {
          var s = el('p', 'v2-ask__src', 'Used: ');
          d.sources.forEach(function (x, i) { var l = el('a', '', x.title); l.href = x.href; s.appendChild(l); if (i < d.sources.length - 1) s.appendChild(document.createTextNode(', ')); });
          out.appendChild(s);
        }
      })
      .catch(function () { a.textContent = 'The question could not be sent. Check the connection and try again.'; });
  }
  form.addEventListener('submit', function (e) { e.preventDefault(); var t = q.value.trim(); if (t.length < 3) return; ask(t); });
  q.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  out.addEventListener('click', function (e) { var b = e.target.closest('.v2-ask__try button'); if (b) { q.value = b.textContent; ask(b.textContent); } });
})();
