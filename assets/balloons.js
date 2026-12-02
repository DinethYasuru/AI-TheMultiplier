/* Balloon game (slide "guess"): balloons carrying names float up. Anyone can pop them.
   INDIVIDUAL PLAY: every device (presenter and each joiner) runs its own round locally. Nothing a joiner does
   reaches the presenter's screen (no shared pops, no shared sound, no shared story).
   The standard colleague names are always there; every logged-in player's name is added as a balloon too.
   After 5 s a balloon named "Melissa" joins them (looks exactly like the others). Popping it shows the story to everybody.
   The presenter only publishes the list of player names, so each joiner's balloons carry the names of everyone logged in. */
(function () {
  var APPEAR = 5000, MAXB = (window.innerWidth < 640 ? 9 : 18);
  var FUN = ['Dimali', 'Malmi', 'Yogi', 'Himanshu', 'Binuri', 'Shenali', 'Dewmi', 'Tiran', 'Pramuditha', 'Dakshini', 'Adheesha', 'Sharline', 'Dulakshi', 'Imasha', 'Madhu', 'Kalpanie', 'Tharindu', 'Ruwanthi', 'Sampath', 'Thanuja', 'Yohan', 'Kasun', 'Kenn', 'Sandani', 'Vithusica', 'Akna', 'Kaveen', 'Bawanthi', 'Dilshan', 'Nishadhi', 'Shallene', 'Sandamali', 'Samadhi', 'Heshani', 'Viveka', 'Nipun', 'Jinuka', 'Tharukshi', 'Nihim', 'Nimnadi', 'Udari', 'Shashika', 'Rukaiya', 'Rizwina', 'Nisansala', 'Yasuru', 'Ilma'];   // the team list (first names); "Melissa" joins after 5 s
  // natural latex colours: each balloon blends a light tone into a deep one, with a slight hue shift
  var PAL = [
    ['#ff8a7a', '#e5322a', '#8c0f12'],   // red
    ['#7db8ff', '#2f6fe0', '#143a8f'],   // blue
    ['#8ee6a8', '#1fa65a', '#0b5b32'],   // green
    ['#d6a8ff', '#9a55e0', '#4c1d8f'],   // purple
    ['#ffc08a', '#f2711c', '#a3360a'],   // orange
    ['#8cf0ea', '#14b5c4', '#0a5f73'],   // teal
    ['#ff9ec7', '#e0266f', '#85104a'],   // pink
    ['#fff08a', '#f5b50a', '#a86a00'],   // yellow
    ['#c3d86e', '#6f9a1c', '#365209'],   // lime
    ['#a9b4ff', '#4d57d4', '#222a85']    // indigo
  ];
  var gid = 0;
  var QUIPS = ['Nope 😄', 'Not even close!', 'Nice try!', 'Haha, no!', 'Cold ❄️', 'Wrong storm!', 'Brave pop 😅', 'Keep going!'];
  var VIEWER = !!window.VIEWER;
  var lc = function (s) { return String(s).toLowerCase(); };
  var rnd = function (a, b) { return a + Math.random() * (b - a); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  /* ================= authority (presenter / solo) ================= */
  var R = { gen: 0, t0: 0, names: [], popped: {}, found: null, started: false };
  var hooks = { names: function () { return []; }, publish: function () {}, found: function () {}, send: function () {}, me: function () { return 'the presenter'; } };
  function shuffled(a) { return a.map(function (x) { return [Math.random(), x]; }).sort(function (p, q) { return p[0] - q[0]; }).map(function (x) { return x[1]; }); }
  function players() { return hooks.names().slice(0, 40).filter(function (n) { return lc(n) !== 'melissa'; }); }
  function roster() {                       // logged-in players first (always shown), then the team list in random order
    var ps = players(), low = ps.map(lc);
    return ps.concat(shuffled(FUN.filter(function (f) { return low.indexOf(lc(f)) < 0; })));
  }
  function start() { R = { gen: R.gen + 1, t0: Date.now(), names: roster(), pri: players(), popped: {}, found: null, started: true }; push(); }
  function sync() {                         // a new player logged in mid-round: they get a balloon too
    if (!R.started || R.found) return;
    var cur = players(); R.pri = cur;
    roster().forEach(function (n) { if (R.names.indexOf(n) < 0 && !(n in R.popped)) R.names.push(n); });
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
    return { gen: R.gen, appearIn: Math.max(0, APPEAR - (Date.now() - R.t0)), names: R.names.slice(), pri: (R.pri || []).slice(), popped: Object.keys(R.popped), found: R.found ? { by: R.found.by } : null };
  }
  function push() { view.update(toAct()); if (!VIEWER) hooks.publish(); }

  /* ================= pop sound (tiny, synthesised) ================= */
  var ac = null;
  function popSound() {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var n = ac.sampleRate * 0.09, buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
      var s = ac.createBufferSource(), g = ac.createGain(); s.buffer = buf; g.gain.value = 0.22;
      s.connect(g); g.connect(ac.destination); s.start();
    } catch (e) {}
  }

  function bigSound() {                   // low boom + rising chime (synthesised, local to this device)
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(38, t + .55);
      g.gain.setValueAtTime(.5, t); g.gain.exponentialRampToValueAtTime(.001, t + .7); o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + .75);
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, k) {
        var q = ac.createOscillator(), h = ac.createGain(), st = t + .35 + k * .11;
        q.type = 'triangle'; q.frequency.value = f; h.gain.setValueAtTime(0, st); h.gain.linearRampToValueAtTime(.16, st + .03); h.gain.exponentialRampToValueAtTime(.001, st + .6);
        q.connect(h); h.connect(ac.destination); q.start(st); q.stop(st + .65);
      });
    } catch (e) {}
    popSound();
  }

  /* ================= renderer ================= */
  var view = {
    root: null, gen: null, balloons: {}, mel: false, melTimer: 0, story: false, opts: {}, optimistic: {}, quip: 0, field: null, msg: null, act: null, seeded: false, drama: false,
    mount: function (root, opts) { this.root = root; this.opts = opts || {}; this.update(null); },
    waiting: function () {
      this.gen = null; this.balloons = {}; this.mel = false; clearTimeout(this.melTimer); this.story = false; this.act = null;
      this.root.classList.remove('story');
      this.root.innerHTML = '<div class="bl-wait"><div class="bigE">🎈</div><h2>Balloon game</h2><p>' + (VIEWER ? 'It starts when the presenter opens this slide.' : 'Starting…') + '</p></div>';
    },
    frame: function (act) {
      this.root.classList.remove('story');
      this.drama = false; this.gen = act.gen; this.balloons = {}; this.mel = false; clearTimeout(this.melTimer); this.story = false; this.optimistic = {}; this.quip = 0; this.seeded = false;
      var bubs = ''; for (var i = 0; i < 16; i++) bubs += '<i class="bbub" style="--x:' + rnd(2, 98).toFixed(1) + '%;--s:' + rnd(.4, 1.3).toFixed(2) + 'rem;--d:' + rnd(9, 20).toFixed(1) + 's;--dl:-' + rnd(0, 18).toFixed(1) + 's"></i>';
      this.root.innerHTML =
        '<div class="bl-bg">' + bubs + '</div>' +
        '<div class="bl-head"><span class="kick"><b></b>Google · Pop the balloon</span><h2>🎈 Which name is the <span class="grad">hurricane’s</span>?</h2>' +
        '<p class="bl-sub">Pop the balloons to find out.</p><div class="bl-msg" id="blmsg">Tap a balloon…</div></div>' +
        '<div class="bl-field" id="blf"></div><div class="bl-story" id="bls" hidden></div>';
      this.field = this.root.querySelector('#blf'); this.msg = this.root.querySelector('#blmsg');
    },
    count: function () { return Object.keys(this.balloons).length; },
    update: function (act) {
      if (!this.root) return;
      if (!act) { if (this.gen !== null || !this.root.firstChild) this.waiting(); return; }
      if (this.gen !== act.gen) this.frame(act);
      this.act = act;
      var self = this, popped = {}; act.popped.forEach(function (n) { popped[n] = 1; });
      Object.keys(this.balloons).forEach(function (n) { if (popped[n]) self.burst(n); });
      this.fill();
      if (!this.mel && !popped.Melissa && !act.found) {
        clearTimeout(this.melTimer);
        this.melTimer = setTimeout(function () { self.addMelissa(); }, act.appearIn);
      }
      if (act.found && !this.story && !this.drama) { this.drama = true; this.startDrama(act.found.by); }
    },
    fill: function () {                     // add balloons that are missing (respecting the on-screen cap)
      var act = this.act; if (!act || this.story) return;
      var self = this, popped = {}, now = Date.now(); act.popped.forEach(function (n) { popped[n] = 1; });
      var pri = {}; (act.pri || []).forEach(function (n) { pri[n] = 1; });
      var order = act.names.slice().sort(function (a, b) { return (pri[b] ? 1 : 0) - (pri[a] ? 1 : 0); });
      order.forEach(function (n, i) {
        if (self.balloons[n] || popped[n] || self.count() >= MAXB + (pri[n] ? 12 : 0)) return;
        if (self.optimistic[n] && now - self.optimistic[n] < 3000) return;
        self.add(n, i, !self.seeded);
      });
      this.seeded = true;
    },
    add: function (name, i, scatter) {
      var el = document.createElement('div'); el.className = 'bln';
      var depth = [0.72, 0.86, 1, 1.14][Math.floor(Math.random() * 4)];       // parallax: far balloons are smaller and slower
      var d = rnd(15, 24) / depth, pal = PAL[(i + name.length * 3) % PAL.length], c = pal[1], id = 'bg' + (++gid);
      var L = name.length, f = L <= 6 ? 1 : L <= 8 ? 0.88 : L <= 10 ? 0.76 : 0.66;
      el.style.cssText = '--f:' + f + ';--x:' + rnd(3, 88).toFixed(1) + '%;--d:' + d.toFixed(1) + 's;--dl:' + (scatter ? -rnd(0, d).toFixed(1) : -0.01) +
        's;--c:' + c + ';--sz:' + depth.toFixed(2) + ';--dd:' + rnd(4, 7).toFixed(1) + 's;--dx:' + rnd(14, 38).toFixed(0) + 'px;--sw:' + rnd(2.4, 4).toFixed(1) +
        's;--br:' + rnd(2.6, 4.2).toFixed(1) + 's;--bd:-' + rnd(0, 3).toFixed(1) + 's;z-index:' + Math.round(depth * 10);
      var B = 'M50 2C77 2 97 23 97 51C97 80 79 103 61 110.5C57 112 55 113 54 114.5L46 114.5C45 113 43 112 39 110.5C21 103 3 80 3 51C3 23 23 2 50 2Z';
      var K = 'M46 114.5C45 118 47 121 50 121C53 121 55 118 54 114.5Z';
      el.innerHTML = '<div class="bdr"><div class="bsw"><div class="bbody">' +
        '<svg class="bsvg" viewBox="0 0 100 128" aria-hidden="true"><defs>' +
          '<radialGradient id="' + id + '" cx="34%" cy="26%" r="95%"><stop offset="0" stop-color="' + pal[0] + '"/><stop offset=".5" stop-color="' + pal[1] + '"/><stop offset="1" stop-color="' + pal[2] + '"/></radialGradient>' +
          '<linearGradient id="' + id + 'k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + pal[1] + '"/><stop offset="1" stop-color="' + pal[2] + '"/></linearGradient></defs>' +
          '<path d="' + B + '" fill="url(#' + id + ')"/>' +
          '<path d="' + B + '" fill="url(#bgShade)"/>' +
          '<path d="' + B + '" fill="url(#bgBounce)"/>' +
          '<path d="' + B + '" fill="none" stroke="url(#bgRim)" stroke-width="1.6"/>' +
          '<ellipse cx="30" cy="36" rx="13" ry="22" transform="rotate(-22 30 36)" fill="rgba(255,255,255,.38)" filter="url(#bgBlur)"/>' +
          '<ellipse cx="27" cy="26" rx="4.2" ry="8" transform="rotate(-26 27 26)" fill="rgba(255,255,255,.5)" filter="url(#bgBlurS)"/>' +
          '<path d="' + K + '" fill="url(#' + id + 'k)"/>' +
          '<ellipse cx="49" cy="117" rx="1.2" ry="1.8" fill="rgba(255,255,255,.5)"/>' +
        '</svg><span>' + esc(name) + '</span></div>' +
        '<svg class="bstr" viewBox="0 0 24 120" aria-hidden="true"><path d="M12 0C3 9 21 17 12 28C3 39 21 47 12 58C3 69 21 77 12 88C5 97 17 104 12 118" fill="none" stroke="' + pal[1] + '" stroke-width="2.6" stroke-linecap="round"/><path d="M12 0C3 9 21 17 12 28C3 39 21 47 12 58C3 69 21 77 12 88C5 97 17 104 12 118" fill="none" stroke="rgba(255,255,255,.45)" stroke-width=".9" stroke-linecap="round"/></svg>' +
        '</div></div>';
      var self = this;
      el.addEventListener('pointerdown', function (e) { e.preventDefault(); self.userPop(name); });
      this.field.appendChild(el); this.balloons[name] = el;
    },
    addMelissa: function () {               // looks exactly like the others (no highlight)
      if (this.mel || this.story || !this.field) return;
      this.mel = true; this.add('Melissa', Math.floor(Math.random() * PAL.length), false);
    },
    userPop: function (name) {
      if (this.balloons[name] == null || this.story) return;
      try { navigator.vibrate && navigator.vibrate(15); } catch (e) {}
      this.optimistic[name] = Date.now();
      if (name !== 'Melissa' && this.msg) { this.msg.textContent = QUIPS[this.quip++ % QUIPS.length] + ' It’s not ' + name + '.'; this.msg.classList.remove('shake'); void this.msg.offsetWidth; this.msg.classList.add('shake'); }
      if (name === 'Melissa') { var self = this, el0 = this.balloons[name]; el0.classList.add('swell'); this.optimistic[name] = Date.now() + 5000; setTimeout(function () { self.burst(name); if (self.opts.onPop) self.opts.onPop(name); }, 260); return; }
      this.burst(name);
      if (this.opts.onPop) this.opts.onPop(name);
    },
    burst: function (name) {
      var el = this.balloons[name]; if (!el) return; delete this.balloons[name];
      var body = el.querySelector('.bbody') || el, r = body.getBoundingClientRect(), host = this.field.getBoundingClientRect();
      if (name === 'Melissa') { this.lastPos = { x: r.left - host.left + r.width / 2, y: r.top - host.top + r.height / 2, c: el.style.getPropertyValue('--c') || '#fff' }; }
      var cx = r.left - host.left + r.width / 2, cy = r.top - host.top + r.height / 2, col = el.style.getPropertyValue('--c') || '#fff', f = this.field;
      popSound();
      var ring = document.createElement('i'); ring.className = 'bring'; ring.style.cssText = 'left:' + cx + 'px;top:' + cy + 'px;border-color:' + col; f.appendChild(ring); setTimeout(function () { ring.remove(); }, 600);
      var t = document.createElement('i'); t.className = 'bpopt'; t.textContent = ['POP!', 'pop!', 'POP!'][Math.floor(Math.random() * 3)]; t.style.cssText = 'left:' + cx + 'px;top:' + cy + 'px;color:' + col; f.appendChild(t); setTimeout(function () { t.remove(); }, 750);
      for (var k = 0; k < 16; k++) {
        var s = document.createElement('i'), a = k / 16 * Math.PI * 2 + rnd(-.2, .2), dist = rnd(50, 120), sz = rnd(.3, .8);
        s.className = 'bsp' + (k % 3 === 0 ? ' shard' : '');
        s.style.cssText = 'left:' + cx + 'px;top:' + cy + 'px;--dx:' + (Math.cos(a) * dist).toFixed(0) + 'px;--dy:' + (Math.sin(a) * dist + 30).toFixed(0) + 'px;--r:' + rnd(-240, 240).toFixed(0) + 'deg;width:' + sz + 'rem;height:' + sz + 'rem;background:' + col;
        f.appendChild(s); setTimeout(function (n) { return function () { n.remove(); }; }(s), 800);
      }
      el.classList.add('popped'); setTimeout(function () { el.remove(); }, 200);
      var self = this; setTimeout(function () { self.fill(); }, 250);       // a waiting balloon takes its place
    },
    startDrama: function (by) {
      var self = this, f = this.field, root = this.root;
      var pos = this.lastPos || { x: f.clientWidth / 2, y: f.clientHeight / 2, c: '#ff5a4a' };
      try { navigator.vibrate && navigator.vibrate([40, 30, 120, 40, 200]); } catch (e) {}
      bigSound();
      // 1) flash + screen shake
      var fl = document.createElement('div'); fl.className = 'bl-flash'; root.appendChild(fl); setTimeout(function () { fl.remove(); }, 700);
      root.classList.add('quake'); setTimeout(function () { root.classList.remove('quake'); }, 900);
      // 2) shockwaves
      for (var w = 0; w < 4; w++) {
        var ring = document.createElement('i'); ring.className = 'bring big'; ring.style.cssText = 'left:' + pos.x + 'px;top:' + pos.y + 'px;border-color:' + (w % 2 ? '#fff' : pos.c) + ';animation-delay:' + (w * 0.12) + 's';
        root.appendChild(ring); setTimeout(function (n) { return function () { n.remove(); }; }(ring), 1500);
      }
      // 3) a huge spray of sparks and streamers
      for (var k = 0; k < 70; k++) {
        var sp = document.createElement('i'), a = Math.random() * Math.PI * 2, dist = rnd(120, 420), sz = rnd(.4, 1.1);
        sp.className = 'bsp' + (k % 2 ? ' shard' : '') + ' hot';
        sp.style.cssText = 'left:' + pos.x + 'px;top:' + pos.y + 'px;--dx:' + (Math.cos(a) * dist).toFixed(0) + 'px;--dy:' + (Math.sin(a) * dist + 80).toFixed(0) + 'px;--r:' + rnd(-540, 540).toFixed(0) + 'deg;width:' + sz + 'rem;height:' + sz + 'rem;background:' + ['#fbbc04', '#ea4335', '#4285f4', '#34a853', '#fff', pos.c][k % 6];
        root.appendChild(sp); setTimeout(function (n) { return function () { n.remove(); }; }(sp), 1700);
      }
      // 4) every other balloon is blown away, lights drop to a spotlight
      f.classList.add('blast');
      var spot = document.createElement('div'); spot.className = 'bl-spot'; root.appendChild(spot);
      // 5) the name slams in, letter by letter
      var boom = document.createElement('div'); boom.className = 'bl-boom';
      boom.innerHTML = '<div class="bb-name">' + 'MELISSA'.split('').map(function (ch, i) { return '<b style="animation-delay:' + (0.35 + i * 0.07).toFixed(2) + 's">' + ch + '</b>'; }).join('') + '<em>!</em></div>' +
        '<div class="bb-by">🎉 ' + esc(by) + ' found her!</div>';
      root.appendChild(boom);
      var D = window.DECK; if (D && D.confetti) { D.confetti(); setTimeout(D.confetti, 650); }
      // 6) hold the moment, then the story
      setTimeout(function () { boom.classList.add('out'); spot.classList.add('out'); }, 2300);
      setTimeout(function () { boom.remove(); spot.remove(); f.classList.remove('blast'); self.showStory(by, true); }, 2800);
    },
    showStory: function (by, noConfetti) {
      this.story = true; clearTimeout(this.melTimer);
      var box = this.root.querySelector('#bls'); if (!box) return;
      var canAgain = true, D = window.DECK || {};
      box.hidden = false;
      box.innerHTML = '<div class="rev"><div><svg viewBox="0 0 100 100" class="cy2" width="96" height="96" style="width:clamp(4rem,9vw,7rem);height:auto;display:block;margin-bottom:.4rem"><defs><linearGradient id="cg3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbbc04"/><stop offset="1" stop-color="#ea4335"/></linearGradient></defs><g fill="none" stroke="url(#cg3)" stroke-linecap="round"><path d="M50 40a10 10 0 1 1-10 10" stroke-width="5"/><path d="M50 28a22 22 0 1 1-22 22" stroke-width="5.5" opacity=".85"/><path d="M50 14a36 36 0 1 1-36 36" stroke-width="6" opacity=".6"/></g></svg>' +
        '<div class="bl-by">🎉 ' + esc(by) + ' popped it!</div><div class="big grad rn">Melissa</div>' +
        '<p class="lead" style="margin-top:.8rem">Hurricane Melissa, forecast 5 days in advance. And yes, we have a Melissa among us today 😄</p>' +
        '<div class="chips" style="margin-top:1rem"><span class="chip">Landfall: Jamaica</span><span class="chip">Oct 2025</span><span class="chip">Category 5</span></div></div>' +
        '<div><a class="news" href="https://deepmind.google/blog/how-weathernext-helped-the-national-hurricane-center-better-predict-hurricane-melissas-historic-landfall-in-jamaica/" target="_blank" rel="noopener"><img src="assets/shots/melissa-dm.jpg" alt="Google DeepMind article"><div><span class="src">Google DeepMind</span><b>How WeatherNext helped the National Hurricane Center better predict Hurricane Melissa’s historic landfall in Jamaica</b></div></a>' +
        '<a class="news" href="https://www.npr.org/2025/11/29/nx-s1-5604290/atlantic-hurricane-season-forecast-ai-google" target="_blank" rel="noopener"><img src="assets/shots/melissa-npr.jpg" alt="NPR article"><div><span class="src">NPR · 29 Nov 2025</span><b>As the 2025 Atlantic hurricane season ends, the future of forecasting is AI</b></div></a>' +
        '<div class="btnrow"><button class="btn" id="blnext">See how early →</button>' + (canAgain ? '<button class="btn ghost" id="blagain">Play again</button>' : '') + '</div></div></div>';
      this.root.classList.add('story'); var f = this.field; if (f) f.classList.add('dim');
      var nx = box.querySelector('#blnext'); if (nx) nx.onclick = function () { if (D.go && D.cur) D.go(D.cur() + 1); };
      var ag = box.querySelector('#blagain'); if (ag) ag.onclick = start;
      if (D.confetti && !noConfetti) D.confetti();
    }
  };

  /* ================= wiring ================= */
  function init() {
    var root = document.getElementById('guess'); if (!root) return;
    view.mount(root, {
      onPop: function (name) { pop(name, { n: hooks.me() }); }          // always local
    });
    view.update(toAct());
    var D = window.DECK;                                     // opened directly on this slide (link / refresh)
    if (D && D.S[D.cur()].dataset.id === 'guess') start();
    var go = document.getElementById('gqgo');                // slide 1 → slide 2
    if (go) go.onclick = function () { var D2 = window.DECK; if (D2) D2.goSlide('guess'); };
  }
  window.BAL = {
    hooks: hooks, start: start, sync: sync, pop: pop, toAct: toAct,
    viewUpdate: function () { if (R.started && !R.found) sync(); },           // joiner: new player names arrive from the presenter
    onSlide: function (id) { if (id === 'guess' && !R.started) start(); },
    isFound: function () { return !!R.found; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
