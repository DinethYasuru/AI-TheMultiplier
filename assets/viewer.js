/* Audience side. Same deck as the presenter (index.html?c=CODE), plus:
   - a name form (identity is remembered on the device, never discarded automatically)
   - "Sync users" from the presenter jumps everyone to the presenter's slide
   - balloon game, emoji reactions, score chip, emoji reactions, score chip */
(function () {
  var CODE = window.VIEWER, LL = window.LIVELIB, D = window.DECK;
  if (!CODE || !LL || !D) return;
  var KEY = 'aimult.player.v3';
  var AV = ['🦊', '🐼', '🦄', '🐯', '🐙', '🦉', '🐧', '🦁', '🐸', '🐳', '🦋', '🐝', '🦖', '🐨', '🦜', '🐢'];
  var SH = ['▲', '◆', '●', '■'];
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var hap = function () { try { navigator.vibrate && navigator.vibrate(12); } catch (e) {} };

  var P = null, old = null;
  try { old = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  if (old && old.code === CODE && old.n) P = old;

  var net = null, base = '', pid = '', S = null, ME = null, joined = false, lastState = 0;
  var lastAuto = false, following = true, first = false, lastSync = null, lastSlide = null, lastFocus = null, prog = false, hb = null;
  var my = {}, pending = null, dismissed = '', raf = 0;
  function saveMy() { try { localStorage.setItem('aimult.my.' + CODE, JSON.stringify(my)); } catch (e) {} }
  try { my = JSON.parse(localStorage.getItem('aimult.my.' + CODE)) || {}; } catch (e) { my = {}; }

  /* ---------- name form ---------- */
  var EMO = ['🦊', '🐼', '🦄', '🐯', '🐙', '🦉', '🐧', '🦁', '🐸', '🐳', '🦋', '🐝'];
  function showForm(msg) {
    var ov = $('#vjoin');
    if (!ov) { ov = document.createElement('div'); ov.id = 'vjoin'; ov.className = 'vov'; document.body.appendChild(ov); }
    ov.hidden = false;
    var pick = (old && old.av) || EMO[Math.floor(Math.random() * EMO.length)];
    ov.innerHTML = '<div class="vcard vwelcome"><div class="vlogos">' + ['gemini', 'antigravity', 'earthengine', 'deepmind', 'maps'].map(function (n) { return '<img src="assets/logos/' + n + '.png" alt="">'; }).join('') + '</div>' +
      '<h1>Join the <span class="grad">session</span></h1><p style="margin-top:.5rem">Pick an avatar and a name. You’ll see the same slides as the presenter, live.</p>' +
      '<div class="vav" id="vav">' + EMO.map(function (e) { return '<button type="button" data-e="' + e + '" class="' + (e === pick ? 'on' : '') + '">' + e + '</button>'; }).join('') + '</div>' +
      '<label>Your name</label><input id="vjn" maxlength="18" autocomplete="nickname" placeholder="e.g. Kasun" value="' + esc((old && old.n) || '') + '">' +
      '<div class="vsess">Session <b>' + esc(CODE) + '</b></div><div class="err" id="vje">' + (msg || '') + '</div><button class="go" id="vjgo">Let’s go →</button></div>';
    $('#vav').onclick = function (e) { var b = e.target.closest('button'); if (!b) return; pick = b.dataset.e; [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); }); hap(); };
    var go = function () {
      var n = $('#vjn').value.replace(/\s+/g, ' ').trim().slice(0, 18);
      if (!n) { $('#vje').textContent = 'Please type your name.'; return; }
      P = { pid: (old && old.pid) || ('p' + LL.rid(9)), code: CODE, n: n, av: pick };
      try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) {}
      hap(); ov.hidden = true; enter();
    };
    $('#vjgo').onclick = go; $('#vjn').onkeydown = function (e) { if (e.key === 'Enter') go(); };
    setTimeout(function () { $('#vjn').focus(); }, 150);
  }

  /* ---------- connection: never gives up, never drops the identity ---------- */
  var order = [], k = 0, rot = null, lastUp = 0, t0 = Date.now(), curUrl = '';
  function dial() {
    if (net) net.end();
    curUrl = order[k % order.length];
    net = LL.connect({
      url: curUrl, clientId: 'c-' + pid + '-' + LL.rid(4), subs: [base + '/state', base + '/down/' + pid],
      onStatus: function (s) { if (s === 'up') lastUp = Date.now(); paintMe(); },
      onUp: function () { lastUp = Date.now(); sendJoin(); }, onMessage: onMsg
    });
    clearTimeout(rot);
    rot = setTimeout(function () { if (!net || !net.connected()) { k++; dial(); } }, 5000);   // this route is blocked: try the next one
    paintMe();
  }
  function enter() {
    pid = P.pid; base = LL.base(CODE); joined = false; t0 = Date.now(); lastUp = Date.now();
    var n = LL.BROKERS.length, st = LL.idxOf(CODE);
    order = LL.BROKERS.map(function (_, i) { return LL.BROKERS[(st + i) % n]; });
    k = 0; paintMe(); dial();
    clearInterval(hb);
    hb = setInterval(function () {
      if (net && net.connected()) { net.pub(base + '/up/' + pid, { t: 'hb' }); if (!joined) sendJoin(); if (pending) net.pub(base + '/up/' + pid, pending); }
      else if (Date.now() - lastUp > 20000) { k++; lastUp = Date.now(); dial(); }                // lost for a while: rotate routes
      paintMe();
    }, 4000);
    wake();
  }
  function sendJoin() { if (net) net.pub(base + '/up/' + pid, { t: 'join', n: P.n, av: P.av }); }
  async function wake() { try { if ('wakeLock' in navigator) window._wl = await navigator.wakeLock.request('screen'); } catch (e) {} }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && P) { wake(); if (net && net.connected()) sendJoin(); } });

  function onMsg(topic, m) {
    if (topic.slice(-6) === '/state') { onState(m); return; }
    if (m.t === 'rejoin') { sendJoin(); return; }
    ME = m; joined = true;
    if (m.last && m.last.k === 'guess' && m.last.ok && !my.won) { my.won = 1; saveMy(); D.toast('🎉 You found Melissa! +' + m.last.pts); }
    if (m.n && m.n !== P.n) { P.n = m.n; try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) {} }
    paintMe(); renderAct();
  }

  /* ---------- following the presenter ---------- */
  function goSlide(id) {
    if (!id) return; if (id === 'join') id = 'title';
    prog = true; try { D.goSlide(id); } finally { prog = false; }
  }
  function onState(m) {
    S = m; lastState = Date.now();
    var n = m.sync ? m.sync.n : 0;
    if (!first) { first = true; lastSync = n; following = true; goSlide(m.slide); }
    else if (n !== lastSync) { lastSync = n; following = true; goSlide(m.slide); hap(); }
    else if (m.auto && (m.slide !== lastSlide || (!lastAuto && !following))) { following = true; goSlide(m.slide); }   // auto: every presenter move (and turning it on) pulls everyone along
    lastAuto = !!m.auto;
    lastSlide = m.slide;
    // pop the same tool card open / closed as the presenter
    if (following && m.act && m.act.type === 'slide' && D.S[D.cur()].dataset.id === m.slide) {
      var f = m.act.focus || null;
      if (f !== lastFocus) { if (f) D.openTool(f); else D.closeTool(); lastFocus = f; }
    } else if (m.act && m.act.type !== 'slide') { lastFocus = null; }
    if (window.BAL) BAL.viewUpdate();
    renderBack(); renderAct(); paintMe();
  }
  window.VIEW = {
    onSlide: function () {
      if (!prog && following) following = false;     // they navigated by themselves
      renderBack(); renderAct();
    }
  };
  function renderBack() {
    var b = $('#vback'); if (!b) return;
    var here = D.S[D.cur()].dataset.id, pres = S && (S.slide === 'join' ? 'title' : S.slide);
    var off = S && pres && here !== pres;
    b.hidden = !off;
    if (off) { b.textContent = '↺ Back to presenter' + (S.label ? ' · ' + S.label.slice(0, 28) : ''); b.onclick = function () { following = true; goSlide(S.slide); renderBack(); renderAct(); }; }
  }

  /* ---------- me chip + reactions ---------- */
  function paintMe() {
    var b = $('#vme'); if (!b || !P) return;
    var up = net && net.connected(), ok = up && joined && Date.now() - lastState < 30000;
    b.innerHTML = '<span class="dot ' + (ok ? 'ok' : 'wait') + '"></span>' + esc(P.av) + ' ' + esc(P.n) + (ME && ME.score ? ' · <b>' + ME.score + '</b>' : '');
    b.title = ok ? 'Connected' : (up ? 'Waiting for the presenter…' : 'Reconnecting… you stay in the game');
    var nb = $('#vnet');
    if (!nb) { nb = document.createElement('div'); nb.id = 'vnet'; document.body.appendChild(nb); }
    var bad = !(up && joined);
    nb.hidden = !(bad && Date.now() - t0 > 4000);
    if (!nb.hidden) nb.textContent = up ? '⚠ Connected, waiting for the presenter…' : '⚠ Not connected yet — trying route ' + ((k % order.length) + 1) + ' of ' + order.length + '…';
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest('#vme')) { if (confirm('Leave this session?')) { try { localStorage.removeItem(KEY); } catch (x) {} location.href = 'play.html'; } return; }
    if (e.target.closest('#vrxbtn')) { var bar = $('#vrxbar'); bar.hidden = !bar.hidden; return; }
    var rb = e.target.closest('#vrxbar button');
    if (rb && net) { hap(); net.pub(base + '/up/' + pid, { t: 'r', e: rb.dataset.e }); }
  });
  var rxb = $('#vrxbar'); if (rxb) rxb.innerHTML = ['👏', '🔥', '🤯', '❤️', '😂'].map(function (e) { return '<button data-e="' + e + '" aria-label="React ' + e + '">' + e + '</button>'; }).join('');

  function renderAct() {}   // (no pop-up activities any more: the balloon game runs inside its slide)

  var pb = $('#p'), nb = $('#n'); if (pb) pb.innerHTML = '◀<span> Prev</span>'; if (nb) nb.innerHTML = '<span>Next </span>▶';

  if (window.BAL) {                                   // each joiner plays their own round, locally
    BAL.hooks.names = function () { return (S && S.bal && S.bal.names) || []; };
    BAL.hooks.me = function () { return P ? P.n : 'You'; };
    BAL.hooks.found = function () { D.toast('🎉 You found Melissa!'); };
  }

  /* ---------- boot ---------- */
  if (typeof mqtt === 'undefined') { alert('Could not load the live library — check your connection and reload.'); return; }
  if (P) enter(); else showForm();
})();
