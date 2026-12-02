/* Balloon game: balloons carrying the joined players' names float up the slide. Anyone can pop them.
   After 5 s a golden "Melissa" balloon appears. Popping it shows the story to everybody.
   - presenter (and solo): authoritative state machine lives here
   - audience: renders the state the presenter publishes and sends pops back */
(function () {
  var APPEAR = 5000;
  var FUN = ['Sampath', 'Pramu', 'Delgolla', 'Kasun', 'Yogiiii', 'Tiran', 'Illma'];
  var COL = ['#4285f4', '#ea4335', '#34a853', '#c58af9', '#ff8a65', '#00bcd4', '#e91e63', '#7cb342'];
  var QUIPS = ['Nope 😄', 'Not even close!', 'Nice try!', 'Haha, no!', 'Cold ❄️', 'Wrong storm!', 'Brave pop 😅', 'Keep going!'];
  var VIEWER = !!window.VIEWER;
  var lc = function (s) { return String(s).toLowerCase(); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  /* ================= authority (presenter / solo) ================= */
  var R = { gen: 0, t0: 0, names: [], popped: {}, found: null, started: false };
  var hooks = { names: function () { return []; }, publish: function () {}, found: function () {}, send: function () {} };
  function padded() {
    var ps = hooks.names().slice(0, 24), out = ps.slice(), low = ps.map(lc);
    FUN.forEach(function (f) { if (out.length < 8 && low.indexOf(lc(f)) < 0) out.push(f); });
    return out;
  }
  function start() {
    R = { gen: R.gen + 1, t0: Date.now(), names: padded(), popped: {}, found: null, started: true };
    push();
  }
  function sync() {                       // a new player logged in while the round runs: they get a balloon too
    if (!R.started || R.found) return;
    padded().forEach(function (n) { if (R.names.indexOf(n) < 0 && !(n in R.popped)) R.names.push(n); });
    push();
  }
  function pop(name, by, gen) {
    if (!R.started || R.found || (name in R.popped)) return false;
    if (gen != null && gen !== R.gen) return false;
    if (name === 'Melissa') { if (Date.now() - R.t0 < APPEAR - 300) return false; }
    else if (R.names.indexOf(name) < 0) return false;
    R.popped[name] = by ? by.n : '';
    if (name === 'Melissa') { R.found = { by: (by && by.n) || 'the presenter', pid: by && by.pid, at: Date.now() }; hooks.found(R.found); }
    push(); return true;
  }
  function toAct() {
    if (!R.started) return null;
    return { gen: R.gen, appearIn: Math.max(0, APPEAR - (Date.now() - R.t0)), names: R.names.slice(), popped: Object.keys(R.popped), found: R.found ? { by: R.found.by } : null };
  }
  function push() { if (!VIEWER) { view.update(toAct()); hooks.publish(); } }

  /* ================= renderer ================= */
  var view = {
    root: null, gen: null, balloons: {}, mel: null, melTimer: 0, story: false, opts: {}, optimistic: {}, quip: 0, field: null, msg: null,
    mount: function (root, opts) { this.root = root; this.opts = opts || {}; this.update(null); },
    waiting: function () {
      this.gen = null; this.balloons = {}; this.mel = null; clearTimeout(this.melTimer); this.story = false;
      this.root.innerHTML = '<div class="bl-wait"><div class="bigE">🎈</div><h2>Balloon game</h2><p>' + (VIEWER ? 'It starts when the presenter opens this slide.' : 'Starting…') + '</p></div>';
    },
    frame: function (act) {
      this.root.classList.remove('story'); this._seeded = false;
      this.gen = act.gen; this.balloons = {}; this.mel = null; clearTimeout(this.melTimer); this.story = false; this.optimistic = {}; this.quip = 0;
      this.root.innerHTML =
        '<div class="bl-head"><span class="kick"><b></b>Google · Pop the balloon</span><h2>🎈 Which name is the <span class="grad">cyclone’s</span>?</h2>' +
        '<p class="bl-sub">Google’s app announced a cyclone 5 days ahead. Pop the balloons to find its name.</p><div class="bl-msg" id="blmsg">Tap a balloon…</div></div>' +
        '<div class="bl-field" id="blf"></div><div class="bl-story" id="bls" hidden></div>';
      this.field = this.root.querySelector('#blf'); this.msg = this.root.querySelector('#blmsg');
    },
    update: function (act) {
      if (!this.root) return;
      if (!act) { if (this.gen !== null || !this.root.firstChild) this.waiting(); return; }
      if (this.gen !== act.gen) this.frame(act);
      var self = this, popped = {}; act.popped.forEach(function (n) { popped[n] = 1; });
      var now = Date.now();
      // remove balloons that were popped (by anyone)
      Object.keys(this.balloons).forEach(function (n) { if (popped[n]) self.burst(n); });
      // add missing balloons
      act.names.forEach(function (n, i) {
        if (self.balloons[n] || popped[n]) return;
        if (self.optimistic[n] && now - self.optimistic[n] < 3000) return;
        self.add(n, i, Object.keys(self.balloons).length < 14 && !self._seeded);
      });
      this._seeded = true;
      // the golden one
      if (!this.mel && !popped.Melissa && !act.found) {
        clearTimeout(this.melTimer);
        this.melTimer = setTimeout(function () { self.addMelissa(); }, act.appearIn);
      }
      if (popped.Melissa && this.balloons.Melissa) this.burst('Melissa');
      if (act.found && !this.story) this.showStory(act.found.by);
    },
    add: function (name, i, scatter) {
      var el = document.createElement('div'); el.className = 'bln';
      var c = COL[(i + name.length) % COL.length], x = 4 + Math.random() * 84, d = 13 + Math.random() * 7;
      el.style.cssText = '--x:' + x.toFixed(1) + '%;--d:' + d.toFixed(1) + 's;--dl:' + (scatter ? -(Math.random() * d).toFixed(1) : -0.01) + 's;--c:' + c + ';--sw:' + (2.6 + Math.random() * 1.6).toFixed(1) + 's;--sz:' + (0.88 + Math.random() * 0.3).toFixed(2);
      el.innerHTML = '<div class="bsway"><div class="bbody"><span>' + esc(name) + '</span></div><i class="bknot"></i><i class="bstr"></i></div>';
      el.onclick = el.ontouchstart = null;
      var self = this;
      el.addEventListener('pointerdown', function (e) { e.preventDefault(); self.userPop(name); });
      this.field.appendChild(el); this.balloons[name] = el;
    },
    addMelissa: function () {
      if (this.mel || this.story || !this.field) return;
      var el = document.createElement('div'); el.className = 'bln mel';
      el.style.cssText = '--x:' + (30 + Math.random() * 40).toFixed(1) + '%;--d:17s;--dl:-0.01s;--c:#fbbc04;--sw:3s;--sz:1.25';
      el.innerHTML = '<div class="bsway"><div class="bbody"><span>Melissa</span></div><i class="bknot"></i><i class="bstr"></i></div>';
      var self = this;
      el.addEventListener('pointerdown', function (e) { e.preventDefault(); self.userPop('Melissa'); });
      this.field.appendChild(el); this.balloons.Melissa = el; this.mel = el;
      if (this.msg) { this.msg.textContent = '✨ A golden balloon is floating up…'; this.msg.style.color = '#fbbc04'; }
    },
    userPop: function (name) {
      if (this.balloons[name] == null || this.story) return;
      try { navigator.vibrate && navigator.vibrate(15); } catch (e) {}
      this.optimistic[name] = Date.now();
      if (name !== 'Melissa' && this.msg) { this.msg.style.color = '#fbbc04'; this.msg.textContent = QUIPS[this.quip++ % QUIPS.length] + ' It’s not ' + name + '.'; }
      this.burst(name);
      if (this.opts.onPop) this.opts.onPop(name);
    },
    burst: function (name) {
      var el = this.balloons[name]; if (!el) return; delete this.balloons[name];
      if (el === this.mel) this.mel = null;
      var r = el.getBoundingClientRect(), host = this.field.getBoundingClientRect();
      for (var k = 0; k < 10; k++) {
        var s = document.createElement('i'); s.className = 'bsp';
        var a = k / 10 * Math.PI * 2;
        s.style.cssText = 'left:' + (r.left - host.left + r.width / 2) + 'px;top:' + (r.top - host.top + r.height / 3) + 'px;--dx:' + Math.cos(a) * 60 + 'px;--dy:' + Math.sin(a) * 60 + 'px;background:' + (el.style.getPropertyValue('--c') || '#fff');
        this.field.appendChild(s); setTimeout(function (n) { return function () { n.remove(); }; }(s), 700);
      }
      el.classList.add('popped'); setTimeout(function () { el.remove(); }, 260);
    },
    showStory: function (by) {
      this.story = true; clearTimeout(this.melTimer);
      var box = this.root.querySelector('#bls'); if (!box) return;
      var canAgain = !VIEWER, D = window.DECK || {};
      box.hidden = false;
      box.innerHTML = '<div class="rev"><div><svg viewBox="0 0 100 100" class="cy2"><defs><linearGradient id="cg3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbbc04"/><stop offset="1" stop-color="#ea4335"/></linearGradient></defs><g fill="none" stroke="url(#cg3)" stroke-linecap="round"><path d="M50 40a10 10 0 1 1-10 10" stroke-width="5"/><path d="M50 28a22 22 0 1 1-22 22" stroke-width="5.5" opacity=".85"/><path d="M50 14a36 36 0 1 1-36 36" stroke-width="6" opacity=".6"/></g></svg>' +
        '<div class="bl-by">🎉 ' + esc(by) + ' popped it!</div><div class="big grad rn">Melissa</div>' +
        '<p class="lead" style="margin-top:.8rem">Cyclone (hurricane) Melissa, forecast 5 days in advance. And yes, we have a Melissa in the room 😄</p>' +
        '<div class="chips" style="margin-top:1rem"><span class="chip">Landfall: Jamaica</span><span class="chip">Oct 2025</span><span class="chip">Category 5</span></div></div>' +
        '<div><a class="news" href="https://deepmind.google/blog/how-weathernext-helped-the-national-hurricane-center-better-predict-hurricane-melissas-historic-landfall-in-jamaica/" target="_blank" rel="noopener"><img src="assets/shots/melissa-dm.jpg" alt="Google DeepMind article"><div><span class="src">Google DeepMind</span><b>How WeatherNext helped the National Hurricane Center better predict Hurricane Melissa’s historic landfall in Jamaica</b></div></a>' +
        '<a class="news" href="https://www.npr.org/2025/11/29/nx-s1-5604290/atlantic-hurricane-season-forecast-ai-google" target="_blank" rel="noopener"><img src="assets/shots/melissa-npr.jpg" alt="NPR article"><div><span class="src">NPR · 29 Nov 2025</span><b>As the 2025 Atlantic hurricane season ends, the future of forecasting is AI</b></div></a>' +
        '<div class="btnrow"><button class="btn" id="blnext">See how early →</button>' + (canAgain ? '<button class="btn ghost" id="blagain">Play again</button>' : '') + '</div></div></div>';
      this.root.classList.add('story'); var f = this.field; if (f) f.classList.add('dim');
      var nx = box.querySelector('#blnext'); if (nx) nx.onclick = function () { if (D.go && D.cur) D.go(D.cur() + 1); };
      var ag = box.querySelector('#blagain'); if (ag) ag.onclick = start;
      if (D.confetti) D.confetti();
    }
  };

  /* ================= wiring ================= */
  function init() {
    var root = document.getElementById('guess'); if (!root) return;
    view.mount(root, {
      onPop: function (name) {
        if (VIEWER) hooks.send({ t: 'pop', n: name, gen: view.gen });
        else pop(name, { n: 'the presenter' });
      }
    });
    if (!VIEWER) {
      view.update(toAct());
      var D = window.DECK;                                  // opened directly on this slide (link / refresh)
      if (D && D.S[D.cur()].dataset.id === 'guess') start();
    }
  }
  window.BAL = {
    hooks: hooks, start: start, sync: sync, pop: pop, toAct: toAct,
    viewUpdate: function (act) { if (VIEWER) view.update(act); },
    onSlide: function (id) { if (!VIEWER && id === 'guess' && !R.started) start(); },
    isFound: function () { return !!R.found; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
