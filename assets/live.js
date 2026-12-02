/* Shared helpers for the live (Kahoot-style) session: broker choice, session codes, MQTT-over-WebSocket connection.
   No server of our own: both the deck (host) and play.html (players) talk through a public MQTT broker,
   on topics namespaced by a random session code. Never put anything sensitive in a session. */
(function () {
  // Order matters: a session code encodes which broker it uses (see idxOf), so host and players always agree.
  var BROKERS = [
    'wss://mqtt.eclipseprojects.io:443/mqtt',   // port 443: passes almost every network
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://broker.emqx.io:8084/mqtt',
    'wss://test.mosquitto.org:8081'
  ];
  var NAMES = ['Eclipse', 'HiveMQ', 'EMQX', 'Mosquitto'];
  var AL = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L to avoid typing mix-ups

  // Optional override (testing / private broker): ?broker=wss://host:port/mqtt  (remembered for the tab)
  var forced = null;
  try {
    forced = new URLSearchParams(location.search).get('broker');
    if (forced) sessionStorage.setItem('aimult.broker', forced);
    else forced = sessionStorage.getItem('aimult.broker');
  } catch (e) {}

  // A custom list (comma separated) replaces the public ones: handy for tests or a private broker.
  if (forced) { BROKERS = forced.split(',').map(function (x) { return x.trim(); }).filter(Boolean); NAMES = BROKERS.map(function (_, i) { return 'Route ' + (i + 1); }); }

  function normCode(c) { return String(c || '').toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 5); }
  function idxOf(code) { var s = 0; for (var i = 0; i < code.length; i++) s += code.charCodeAt(i); return s % BROKERS.length; }
  function brokerFor(code) { return BROKERS[idxOf(normCode(code))]; }
  function newCode(idx) {
    var c;
    do {
      c = '';
      for (var i = 0; i < 5; i++) c += AL[Math.floor(Math.random() * AL.length)];
    } while (idx != null && idxOf(c) !== idx);
    return c;
  }
  function rid(n) { var s = ''; for (var i = 0; i < n; i++) s += AL[Math.floor(Math.random() * AL.length)].toLowerCase(); return s; }

  // Try one broker; resolves true if it accepts a connection within ms.
  function probe(url, ms) {
    return new Promise(function (res) {
      var done = false, c;
      function fin(v) { if (done) return; done = true; try { c && c.end(true); } catch (e) {} res(v); }
      try {
        c = mqtt.connect(url, { clientId: 'probe-' + rid(8), reconnectPeriod: 0, connectTimeout: ms || 6000 });
        c.on('connect', function () { fin(true); });
        c.on('error', function () { fin(false); });
        c.on('close', function () { fin(false); });
        setTimeout(function () { fin(false); }, (ms || 6000) + 500);
      } catch (e) { fin(false); }
    });
  }
  // Returns the index of the first reachable broker, or -1.
  // All brokers are probed in parallel (max ~5s); the first reachable one in list order wins.
  async function findBroker(onProgress) {
    if (forced) return 0;
    var res = await Promise.all(BROKERS.map(function (u, i) {
      return probe(u, 5000).then(function (ok) { if (onProgress) onProgress(i, ok); return ok; });
    }));
    for (var i = 0; i < res.length; i++) if (res[i]) return i;
    return -1;
  }

  // Every reachable broker (indexes), probed in parallel. The presenter connects to ALL of them so a phone
  // that can only reach one of them (blocked ports) still gets through.
  async function findBrokers(onProgress) {
    var res = await Promise.all(BROKERS.map(function (u, i) {
      return probe(u, 5000).then(function (ok) { if (onProgress) onProgress(i, ok); return ok; });
    }));
    var out = []; res.forEach(function (ok, i) { if (ok) out.push(i); });
    return out;
  }

  // Resilient connection: auto-reconnect forever, resubscribe on every (re)connect.
  function connect(o) {
    if (typeof mqtt === 'undefined') { o.onStatus && o.onStatus('nolib'); return null; }
    var ended = false;
    var c = mqtt.connect(o.url, {
      clientId: o.clientId, clean: true, keepalive: 20,
      reconnectPeriod: 1500, connectTimeout: 8000, resubscribe: true
    });
    c.on('connect', function () {
      if (ended) return;
      (o.subs || []).forEach(function (t) { c.subscribe(t, { qos: 0 }); });
      o.onStatus && o.onStatus('up');
      o.onUp && o.onUp();
    });
    // Events from a client we closed on purpose must never touch the UI state.
    c.on('reconnect', function () { if (!ended && o.onStatus) o.onStatus('retry'); });
    c.on('offline', function () { if (!ended && o.onStatus) o.onStatus('down'); });
    c.on('close', function () { if (!ended && o.onStatus) o.onStatus('down'); });
    c.on('error', function (e) { if (!ended && o.onStatus) o.onStatus('down', e && e.message); });
    c.on('message', function (t, m) {
      var j; try { j = JSON.parse(m.toString()); } catch (e) { return; }
      o.onMessage && o.onMessage(t, j);
    });
    return {
      c: c,
      pub: function (t, j, retain) { try { c.publish(t, JSON.stringify(j), { qos: 0, retain: !!retain }); } catch (e) {} },
      end: function () { ended = true; try { c.end(true); } catch (e) {} },
      connected: function () { return c.connected; }
    };
  }

  // Several connections at once; publishes go to every live one, messages from any are delivered.
  function connectMany(urls, o) {
    var list = urls.map(function (u, i) {
      var item = { url: u, st: 'connecting', h: null };
      item.h = connect({
        url: u, clientId: o.clientId + '-' + i, subs: o.subs,
        onStatus: function (s, e) { item.st = s; if (o.onStatus) o.onStatus(agg(), e, states()); },
        onUp: function () { if (o.onUp) o.onUp(i); },
        onMessage: o.onMessage
      });
      return item;
    });
    function agg() { return list.some(function (x) { return x.h && x.h.connected(); }) ? 'up' : 'retry'; }
    function states() { return list.map(function (x) { return { url: x.url, up: !!(x.h && x.h.connected()) }; }); }
    return {
      pub: function (t, j, retain) { list.forEach(function (x) { if (x.h && x.h.connected()) x.h.pub(t, j, retain); }); },
      end: function () { list.forEach(function (x) { if (x.h) x.h.end(); }); },
      connected: function () { return list.some(function (x) { return x.h && x.h.connected(); }); },
      states: states
    };
  }

  window.LIVELIB = {
    BROKERS: BROKERS, NAMES: NAMES, forced: forced, findBrokers: findBrokers, connectMany: connectMany, normCode: normCode, idxOf: idxOf, brokerFor: brokerFor,
    newCode: newCode, probe: probe, findBroker: findBroker, connect: connect, rid: rid,
    base: function (code) { return 'aimultiplier/v1/' + normCode(code); }
  };
})();
