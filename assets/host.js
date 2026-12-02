/* Presenter side of the live session. Runs inside index.html.
   - Creates a session code + QR on the "Join" slide
   - Keeps every player forever (they only ever go "offline", never removed)
   - Drives the guess game and the live quiz, collects reactions */
(function () {
  var LL = window.LIVELIB, D = window.DECK;
  if (!LL || !D) return;
  var AV = ['🦊', '🐼', '🦄', '🐯', '🐙', '🦉', '🐧', '🦁', '🐸', '🐳', '🦋', '🐝', '🦖', '🐨', '🦜', '🐢'];
  var KEY = 'aimult.host.v2', BASEKEY = 'aimult.base';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var shuffle = function (a) { return a.map(function (x) { return [Math.random(), x]; }).sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; }); };

  var H = null;
  try { H = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  if (H && (!H.code || Date.now() - H.ts > 12 * 3600e3)) H = null;
  function save() { if (!H) return; H.ts = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(H)); } catch (e) {} }

  var net = null, status = 'connecting', base = '', hbTimer = null, started = false, probeRes = [null, null, null], lastErr = '', retryT = null;
  var BNAMES = ['HiveMQ', 'EMQX', 'Mosquitto'];
  var G = { };        // guess: votes live in H.votes
  var QS = { phase: 'idle', idx: 0, opts: [], t0: 0, dur: 20000, ans: {}, timer: null, counts: {} };

  /* ---------- helpers ---------- */
  var players = function () { return H ? H.players : {}; };
  var pids = function () { return Object.keys(players()); };
  var isOn = function (p) { return Date.now() - (p.last || 0) < 25000; };
  var onlineIds = function () { return pids().filter(function (k) { return isOn(players()[k]); }); };
  var score = function (p) { return (p.gs || 0) + (p.qs || 0); };
  function ranking() { return pids().sort(function (a, b) { return score(players()[b]) - score(players()[a]); }); }
  function baseUrl() {
    var o = ''; try { o = localStorage.getItem(BASEKEY) || ''; } catch (e) {}
    if (o) return o.replace(/[^/]*$/, '').replace(/\/?$/, '/');
    return location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
  }
  function joinUrl() {
    return baseUrl() + 'play.html?c=' + (H ? H.code : '') + (LL.forced ? '&broker=' + encodeURIComponent(LL.forced) : '');
  }
  function curId() { return D.S[D.cur()].dataset.id; }

  /* ---------- state published to phones ---------- */
  function actPayload() {
    var id = curId();
    if (id === 'guess') return { type: 'guess', names: D.NAMES, open: !H.gRev, result: H.gRev ? 'Melissa' : null, gen: H.gGen };
    if (id === 'quiz' && QS.phase !== 'idle') {
      var q = D.QZ[QS.idx] || [];
      var a = { type: 'quiz', phase: QS.phase, idx: QS.idx, total: D.QZ.length, gen: H.qGen };
      if (QS.phase === 'q' || QS.phase === 'reveal') {
        a.text = q[0];
        a.opts = QS.opts.map(function (k) { return { k: k, n: D.T[k].n }; });
        a.dur = QS.dur; a.left = Math.max(0, QS.dur - (Date.now() - QS.t0));
      }
      if (QS.phase === 'reveal') { a.correct = q[1]; a.counts = QS.counts; a.expl = q[3]; }
      return a;
    }
    return slideAct();
  }
  var FOCUS = null;
  function toolInfo(id) {
    var t = D.T[id]; return { id: id, n: t.n, s: t.s, w: t.w, k: t.k || '', g: t.g, by: t.by, sh: t.sh || '', u: t.u || '', c: t.c, l: t.l };
  }
  function slideAct() {
    var el = D.S[D.cur()];
    var q = function (x) { return el.querySelector(x); };
    var tx = function (n) { return n ? n.textContent.replace(/\s+/g, ' ').trim() : ''; };
    var a = { type: 'slide', id: el.dataset.id, color: D.chapterColor(), kick: tx(q('.kick')), title: (function () { var n = q('h1,h2,.quote'); if (!n) return ''; var c = n.cloneNode(true); [].forEach.call(c.querySelectorAll('.hint'), function (h) { h.remove(); }); [].forEach.call(c.querySelectorAll('br'), function (b) { b.replaceWith(' '); }); return tx(c); })(), lead: tx(q('.lead')), focus: FOCUS };
    a.items = [].map.call(el.querySelectorAll('.list li'), tx);
    a.cards = [].map.call(el.querySelectorAll('.card:not(.tool)'), function (c) { return { l: tx(c.querySelector('.lb')), t: tx(c.querySelector('h3')), p: tx(c.querySelector('p')) }; });
    var ids = el.dataset.id === 'explorer' ? D.ALL : [].map.call(el.querySelectorAll('.tool'), function (t) { return t.dataset.t; });
    a.tools = ids.map(toolInfo);
    var im = q('.shot img'); if (im) { a.shot = im.getAttribute('src'); a.shotUrl = im.closest('a').href; }
    return a;
  }
  function publishState() {
    if (!net || !H) return;
    var el = D.S[D.cur()], h = el.querySelector('h1,h2');
    net.pub(base + '/state', {
      v: 1, ts: Date.now(), chapter: D.chapterName(), label: h ? h.textContent.replace(/\s+/g, ' ').trim() : '',
      act: actPayload(), n: pids().length
    }, true);
  }
  function pubMe(pid) {
    var p = players()[pid]; if (!net || !p) return;
    net.pub(base + '/down/' + pid, { n: p.n, av: p.av, score: score(p), rank: ranking().indexOf(pid) + 1, total: pids().length, last: p.res || null, ts: Date.now() }, true);
  }
  function pubAll() { pids().forEach(pubMe); }

  /* ---------- incoming ---------- */
  function onMessage(topic, m) {
    var pid = topic.split('/').pop(), p = players()[pid];
    if (m.t === 'join') {
      var name = String(m.n || '').replace(/\s+/g, ' ').trim().slice(0, 18) || 'Player';
      if (!p) {
        var n = name, k = 2;
        while (pids().some(function (x) { return players()[x].n.toLowerCase() === n.toLowerCase(); })) n = name + ' ' + k++;
        p = H.players[pid] = { n: n, av: m.av || AV[Math.floor(Math.random() * AV.length)], gs: 0, qs: 0, j: Date.now() };
      } else if (name && name.toLowerCase() !== p.n.replace(/ \d+$/, '').toLowerCase()) {
        p.n = name;
      }
      p.last = Date.now(); save(); pubMe(pid); renderPlayers(); badge(); publishState(); renderGuessVotes(); return;
    }
    if (!p) { net.pub(base + '/down/' + pid, { t: 'rejoin' }, false); return; } // unknown device: ask it to (re)join
    p.last = Date.now();
    if (m.t === 'hb') { if (!p.on) { p.on = 1; renderPlayers(); badge(); } return; }
    if (m.t === 'r') { fx(m.e, p); return; }
    if (m.t === 'g') {
      if (!H.gRev && m.gen === H.gGen && D.NAMES.indexOf(m.v) >= 0 && !H.votes[pid]) { H.votes[pid] = m.v; save(); renderGuessVotes(); }
      return;
    }
    if (m.t === 'a') {
      if (QS.phase === 'q' && m.q === QS.idx && m.gen === H.qGen && !QS.ans[pid] && QS.opts.indexOf(m.o) >= 0) {
        QS.ans[pid] = { o: m.o, t: Date.now() - QS.t0 }; renderQuizCount();
        if (answeredAll()) setTimeout(reveal, 400);
      }
    }
  }

  /* ---------- connection ---------- */
  async function init() {
    clearTimeout(retryT);
    try { await init2(); } catch (e) { console.error(e); status = 'nobroker'; lastErr = String(e && e.message || e); renderJoin(); }
  }
  async function init2() {
    if (!H) { status = 'probing'; probeRes = [null, null, null]; }
    renderJoin();
    if (!H) {
      var idx = await LL.findBroker(function (i, ok) { probeRes[i] = ok; renderStatus(); });
      if (idx < 0) { status = 'nobroker'; renderJoin(); retryT = setTimeout(init, 15000); return; }
      H = { code: LL.newCode(idx), players: {}, votes: {}, gGen: 0, gRev: false, qGen: 0, ts: Date.now() };
      save();
    }
    H.votes = {}; H.gRev = false; H.gGen = (H.gGen || 0) + 1; H.qGen = (H.qGen || 0) + 1; // a refreshed deck starts a fresh round
    save();
    start();
  }
  function start() {
    if (net) net.end();
    base = LL.base(H.code);
    status = 'connecting'; renderJoin();
    net = LL.connect({
      url: LL.brokerFor(H.code), clientId: 'h-' + H.code + '-' + LL.rid(5), subs: [base + '/up/+'],
      onStatus: function (s, err) { status = s; if (err) lastErr = String(err).slice(0, 80); renderStatus(); },
      onUp: function () { publishState(); pubAll(); },
      onMessage: onMessage
    });
    clearInterval(hbTimer);
    hbTimer = setInterval(function () { publishState(); renderPlayers(); badge(); }, 8000);
    renderJoin(); badge();
  }
  function newSession() {
    if (pids().length && !confirm('Start a brand-new session? Everyone will need to rejoin with the new code.')) return;
    try { localStorage.removeItem(KEY); } catch (e) {}
    if (net) net.end(); net = null; H = null; QS.phase = 'idle'; clearInterval(QS.timer);
    init();
  }

  /* ---------- join slide ---------- */
  function qrSvg(text) {
    var q = qrcode(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), m = 2, s = '<svg viewBox="0 0 ' + (n + m * 2) + ' ' + (n + m * 2) + '" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#fff"/><path fill="#0b0f1c" d="';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) s += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
    return s + '"/></svg>';
  }
  var rendered = {};
  function renderJoin() {
    try { renderJoin2(); } catch (e) {
      console.error(e); var r0 = $('#joinroot');
      if (r0) r0.innerHTML = '<div class="jn-warn">Join screen error: ' + esc(e.message || e) + '. The session code is <b>' + (H ? esc(H.code) : '…') + '</b> — players can type it at play.html.</div>';
    }
  }
  function renderJoin2() {
    var root = $('#joinroot'); if (!root) return;
    var url = H ? joinUrl() : '';
    var nonweb = /^file:/.test(location.protocol) || /^(localhost|127\.|0\.0\.0\.0)/.test(location.hostname);
    var show = url.replace(/^https?:\/\//, '').replace(/\?c=.*/, '');
    root.innerHTML =
      '<div class="jn-l">' +
        '<div class="jn-st" id="jnst"></div><div class="jn-diag" id="jndiag"></div>' +
        '<div class="jn-mid">' +
          '<div class="jn-qr">' + (H ? qrSvg(url) : '<div class="jn-wait">' + (status === 'nobroker' ? 'Can’t reach the live server from this network.' : 'Starting…') + '</div>') + '</div>' +
          '<div class="jn-col"><div class="jn-lbl">Code</div><div class="jn-code" aria-label="Session code">' + (H ? H.code.split('').map(function (c) { return '<b>' + c + '</b>'; }).join('') : '<b>·</b><b>·</b><b>·</b><b>·</b><b>·</b>') + '</div>' +
          '<div class="jn-link">' + (H ? '<span>Scan the QR, or open</span> <b>' + esc(show) + '</b>' : '') + '</div></div>' +
        '</div>' +
        '<div class="jn-tools">' +
          (nonweb ? '<div class="jn-warn">Phones can’t open <code>' + esc(location.host || 'this file') + '</code>. Open the deck from its public GitHub Pages address, or set it here:<br><input id="jnbase" placeholder="https://yourname.github.io/AI-TheMultiplier/" value="' + esc((function () { try { return localStorage.getItem(BASEKEY) || ''; } catch (e) { return ''; } })()) + '"><button class="btn ghost" id="jnsave">Use</button></div>' : '') +
          (status === 'nobroker' ? '<button class="btn" id="jnretry">Try again</button>' : '') +
          (H ? '<button class="btn ghost" id="jnnew">New session</button>' : '') +
        '</div>' +
      '</div>' +
      '<div class="jn-r"><div class="jn-count"><b id="jncnt">0</b> <span>joined</span></div><div class="jn-list" id="jnlist"></div>' +
      '<p class="jn-note">Stay on the page — it reconnects by itself. Nobody gets kicked out.</p></div>';
    rendered = {};
    var b;
    if ((b = $('#jnnew'))) b.onclick = newSession;
    if ((b = $('#jnretry'))) b.onclick = function () { status = 'connecting'; init(); };
    if ((b = $('#jnsave'))) b.onclick = function () { try { localStorage.setItem(BASEKEY, $('#jnbase').value.trim()); } catch (e) {} renderJoin(); };
    renderStatus(); renderPlayers();
  }
  function renderStatus() {
    var el = $('#jnst'); if (!el) return;
    var map = { up: ['ok', 'Live'], retry: ['wait', 'Reconnecting…'], down: ['wait', 'Reconnecting…'], connecting: ['wait', 'Connecting…'], probing: ['wait', 'Looking for a live server…'], nobroker: ['bad', 'Server unreachable — retrying'], nolib: ['bad', 'Live library missing'] };
    var s = map[status] || map.connecting;
    el.innerHTML = '<span class="dot ' + s[0] + '"></span>' + s[1];
    var d = $('#jndiag');
    if (d) {
      var txt = '';
      if (status === 'probing' || status === 'nobroker') {
        txt = BNAMES.map(function (n, i) { return n + ' ' + (probeRes[i] === null ? '…' : probeRes[i] ? '✓' : '✗'); }).join(' · ');
        if (status === 'nobroker') txt += ' — this network may block live connections; try Wi-Fi/hotspot, or retry.';
      } else if (H) {
        txt = 'Server: ' + (LL.forced ? 'custom' : BNAMES[LL.idxOf(H.code)]) + (status !== 'up' && lastErr ? ' · ' + lastErr : '');
      }
      d.textContent = txt;
    }
    badge();
  }
  function renderPlayers() {
    var list = $('#jnlist'); if (!list) return;
    pids().sort(function (a, b) { return (players()[a].j || 0) - (players()[b].j || 0); }).forEach(function (pid) {
      var p = players()[pid], el = rendered[pid];
      if (!el) {
        el = rendered[pid] = document.createElement('span'); el.className = 'pl';
        list.appendChild(el);
      }
      el.innerHTML = '<b>' + p.av + '</b>' + esc(p.n);
      el.classList.toggle('off', !isOn(p));
    });
    var c = $('#jncnt'); if (c) c.textContent = pids().length;
  }
  function badge() {
    var b = $('#livebadge'); if (!b) return;
    var n = onlineIds().length;
    b.textContent = (status === 'up' ? '● ' : '○ ') + '👥 ' + n + (pids().length > n ? '/' + pids().length : '');
    b.className = 'lb2 ' + (status === 'up' ? 'ok' : '');
  }

  /* ---------- emoji reactions ---------- */
  function fx(e, p) {
    var el = document.createElement('div'); el.className = 'fx';
    el.style.left = (8 + Math.random() * 80) + '%';
    el.innerHTML = '<span>' + esc(e).slice(0, 8) + '</span><small>' + esc(p.n) + '</small>';
    document.body.appendChild(el); setTimeout(function () { el.remove(); }, 3200);
  }

  /* ---------- guess game ---------- */
  function renderGuessVotes() {
    var root = $('#guess'); if (!root) return;
    var names = root.querySelectorAll('.nm');
    var cnt = {}; Object.keys(H ? H.votes : {}).forEach(function (k) { var v = H.votes[k]; cnt[v] = (cnt[v] || 0) + 1; });
    names.forEach(function (b) {
      var e = b.querySelector('em');
      if (!e) { e = document.createElement('em'); e.className = 'vb'; b.appendChild(e); }
      var n = cnt[b.dataset.n] || 0; e.textContent = n; e.style.display = n ? '' : 'none';
    });
    var g = $('#gvotes');
    if (!pids().length) { if (g) g.remove(); return; }
    if (!g) { g = document.createElement('div'); g.id = 'gvotes'; g.className = 'gv'; root.appendChild(g); }
    var v = Object.keys(H.votes).length;
    g.innerHTML = '🗳️ <b>' + v + '</b> of <b>' + pids().length + '</b> voted on their phones' + (v ? ' — click <b>Melissa</b> to reveal!' : '');
  }
  function onGuessReset() {
    if (!H) return; H.gGen++; H.votes = {}; H.gRev = false;
    pids().forEach(function (k) { var p = players()[k]; p.gs = 0; if (p.res && p.res.k === 'guess') p.res = null; });
    save(); renderGuessVotes(); publishState(); pubAll();
  }
  function onGuessReveal() {
    if (!H || H.gRev) return; H.gRev = true;
    pids().forEach(function (k) {
      var p = players()[k], v = H.votes[k];
      if (v === 'Melissa') { p.gs = 1000; p.res = { k: 'guess', ok: true, pts: 1000, v: v }; }
      else { p.gs = 0; p.res = { k: 'guess', ok: false, pts: 0, v: v || null }; }
    });
    save(); publishState(); pubAll();
  }

  /* ---------- live quiz ---------- */
  var QDUR = 20000;
  function answeredAll() { var on = onlineIds(); return on.length > 0 && on.every(function (k) { return QS.ans[k]; }); }
  function takeQuiz() {
    if (!H || !pids().length) return false;
    clearInterval(QS.timer); QS.phase = 'lobby'; QS.idx = 0; QS.ans = {};
    H.qGen++; pids().forEach(function (k) { players()[k].qs = 0; if (players()[k].res && players()[k].res.k === 'quiz') players()[k].res = null; });
    save(); renderQuiz(); publishState(); pubAll(); return true;
  }
  function startQ() {
    var q = D.QZ[QS.idx]; QS.opts = shuffle(q[2]); QS.ans = {}; QS.counts = {}; QS.t0 = Date.now(); QS.dur = QDUR; QS.phase = 'q';
    clearInterval(QS.timer); QS.timer = setInterval(tick, 100);
    renderQuiz(); publishState();
  }
  function tick() {
    var left = QS.dur - (Date.now() - QS.t0), bar = $('#lqbar i');
    if (bar) bar.style.width = Math.max(0, left / QS.dur * 100) + '%';
    var t = $('#lqt'); if (t) t.textContent = Math.max(0, Math.ceil(left / 1000));
    if (left <= 0) reveal();
  }
  function reveal() {
    if (QS.phase !== 'q') return; clearInterval(QS.timer); QS.phase = 'reveal';
    var q = D.QZ[QS.idx]; QS.counts = {};
    pids().forEach(function (k) {
      var p = players()[k], a = QS.ans[k];
      if (!a) { p.res = { k: 'quiz', idx: QS.idx, ok: false, pts: 0, none: true }; return; }
      QS.counts[a.o] = (QS.counts[a.o] || 0) + 1;
      var ok = a.o === q[1], pts = ok ? 500 + Math.round(500 * Math.max(0, 1 - a.t / QS.dur)) : 0;
      p.qs = (p.qs || 0) + pts; p.res = { k: 'quiz', idx: QS.idx, ok: ok, pts: pts, o: a.o };
    });
    save(); renderQuiz(); publishState(); pubAll();
  }
  function nextQ() {
    if (QS.idx + 1 < D.QZ.length) { QS.idx++; startQ(); }
    else { QS.phase = 'end'; pids().forEach(function (k) { var p = players()[k]; p.res = { k: 'final' }; }); save(); renderQuiz(); publishState(); pubAll(); D.confetti(); }
  }
  function leaderboard(n) {
    var r = ranking().slice(0, n), top = Math.max(1, r.length ? score(players()[r[0]]) : 1);
    return '<ol class="lbd">' + r.map(function (k, i) {
      var p = players()[k];
      return '<li style="--w:' + Math.max(6, score(p) / top * 100) + '%"><i>' + (i + 1) + '</i><b>' + p.av + '</b><span>' + esc(p.n) + '</span><em>' + score(p) + '</em></li>';
    }).join('') + '</ol>';
  }
  function renderQuizCount() { var e = $('#lqcnt'); if (e) e.textContent = Object.keys(QS.ans).length + ' / ' + onlineIds().length + ' answered'; }
  function renderQuiz() {
    var root = D.quizEl, q = D.QZ[QS.idx], SH = ['▲', '◆', '●', '■'];
    if (QS.phase === 'lobby') {
      root.innerHTML = '<div class="lq"><h2>Quick <span class="grad">quiz</span></h2><p class="lead" style="margin-top:0">' + onlineIds().length + ' player' + (onlineIds().length === 1 ? '' : 's') + ' ready on their phones. Answer fast: faster = more points.</p><div class="btnrow"><button class="btn" id="lqs">Start quiz →</button><button class="btn ghost" id="lqsolo">Play solo on this screen</button></div></div>';
      $('#lqs').onclick = startQ; $('#lqsolo').onclick = function () { QS.phase = 'idle'; publishState(); D.soloQuiz(); };
    } else if (QS.phase === 'q' || QS.phase === 'reveal') {
      var rv = QS.phase === 'reveal', tot = Math.max(1, Object.keys(QS.ans).length);
      root.innerHTML = '<div class="lq"><div class="lq-top"><span>Question ' + (QS.idx + 1) + ' / ' + D.QZ.length + '</span><span id="lqcnt"></span>' + (rv ? '' : '<span class="tm"><b id="lqt">20</b>s</span>') + '</div>' +
        (rv ? '' : '<div class="qbar" id="lqbar"><i style="width:100%"></i></div>') +
        '<div class="q">' + esc(q[0]) + '</div><div class="lq-opts">' +
        QS.opts.map(function (k, i) {
          var c = QS.counts[k] || 0;
          return '<div class="lo q' + i + (rv ? (k === q[1] ? ' ok' : ' dim') : '') + '">' + D.logo(D.T[k]) + '<span><i>' + SH[i] + '</i> ' + esc(D.T[k].n) + '</span>' + (rv ? '<em>' + c + '</em><u style="width:' + (c / tot * 100) + '%"></u>' : '') + '</div>';
        }).join('') + '</div>' +
        (rv ? '<p class="expl">' + esc(q[3]) + '</p><div class="btnrow"><button class="btn" id="lqn">' + (QS.idx + 1 < D.QZ.length ? 'Next question →' : 'See the leaderboard →') + '</button><button class="btn ghost" id="lqlb">Leaderboard</button></div>' : '<div class="btnrow"><button class="btn ghost" id="lqrv">Reveal now</button></div>') + '</div>';
      renderQuizCount(); if (!rv) tick();
      var b; if ((b = $('#lqn'))) b.onclick = nextQ; if ((b = $('#lqrv'))) b.onclick = reveal;
      if ((b = $('#lqlb'))) b.onclick = function () { var e = $('#lqboard'); if (e) { e.remove(); return; } var d = document.createElement('div'); d.id = 'lqboard'; d.className = 'lq'; d.innerHTML = leaderboard(5); root.appendChild(d); };
    } else if (QS.phase === 'end') {
      root.innerHTML = '<div class="lq"><h2>🏆 <span class="grad">Leaderboard</span></h2>' + leaderboard(5) + '<div class="btnrow"><button class="btn" id="lqagain">Play again</button><button class="btn ghost" id="lqnx">Next →</button></div></div>';
      $('#lqagain').onclick = takeQuiz; $('#lqnx').onclick = function () { D.go(D.cur() + 1); };
    }
  }

  /* ---------- hooks used by the deck ---------- */
  window.LIVE = {
    onSlide: function (id) {
      if (!H) return;
      if (id === 'join') renderPlayers();
      if (id === 'guess') renderGuessVotes();
      if (id === 'quiz' && QS.phase !== 'idle') renderQuiz();
      publishState();
    },
    onTool: function (id) { FOCUS = id; publishState(); },
    takeQuiz: takeQuiz, onGuessReset: onGuessReset, onGuessReveal: onGuessReveal,
    active: function () { return pids().length > 0; }
  };
  var lb = $('#livebadge'); if (lb) lb.onclick = function () { D.goId('join'); };
  init();
})();
