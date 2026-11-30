/* D1 background noise: a café, a street or a metro carriage under a listening clip, made in the browser with Web Audio.
 * Nothing is downloaded for the room sound itself: the hum, rumble, passing cars, cup clinks and train rattle are made from noise and tones.
 * The café chatter is real Chinese: a few of the site's own recordings, played quietly on top of each other at slightly different speeds
 * and muffled, so no single word stands out (people talking at the next tables). If those cannot be fetched (offline), the room plays without them.
 * The clip itself still plays on its own <audio> element at full volume; this only adds a second sound under it.
 * API: ShanluNoise.unlock() (call in a tap, so phones allow sound), .start(scene, level, chatter) (scene 'cafe' | 'street' | 'metro',
 * level 1 light | 2 busy | 3 loud, chatter: audio addresses for the voices), .stopSoon() (fades out unless started again within 0.7 s,
 * so the short gaps between the lines of a conversation keep the room going), .stop(), .playing(). Node: require() gives the same object. */
(function (root) {
  var LEVEL_GAIN = { 1: 0.10, 2: 0.2, 3: 0.34 };   // whole room, against speech at full volume: light still lets every word through, loud is a busy café
  var ctx = null, bus = null, nodes = [], timers = [], state = null, stopTimer = 0, babble = {};
  function AC() { return root.AudioContext || root.webkitAudioContext; }
  function ensure() {
    if (ctx) return ctx;
    var C = AC(); if (!C) return null;
    try { ctx = new C(); } catch (e) { return null; }
    return ctx;
  }
  function unlock() { var c = ensure(); if (c && c.state === 'suspended' && c.resume) c.resume().catch(function () {}); }
  // two seconds of noise: white, pink (softer highs, like a room) or brown (deep rumble)
  var bufs = {};
  function noiseBuf(kind) {
    if (bufs[kind]) return bufs[kind];
    var n = ctx.sampleRate * 2, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0), last = 0, p = [0, 0, 0, 0, 0, 0, 0];
    for (var i = 0; i < n; i++) {
      var w = Math.random() * 2 - 1;
      if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else if (kind === 'pink') {
        p[0] = 0.99886 * p[0] + w * 0.0555179; p[1] = 0.99332 * p[1] + w * 0.0750759; p[2] = 0.969 * p[2] + w * 0.153852;
        p[3] = 0.8665 * p[3] + w * 0.3104856; p[4] = 0.55 * p[4] + w * 0.5329522; p[5] = -0.7616 * p[5] - w * 0.016898;
        d[i] = (p[0] + p[1] + p[2] + p[3] + p[4] + p[5] + p[6] + w * 0.5362) * 0.11; p[6] = w * 0.115926;
      } else d[i] = w * 0.5;
    }
    return (bufs[kind] = b);
  }
  function keep(n) { nodes.push(n); return n; }
  function loopNoise(kind, gain, filt, freq, q) {
    var s = keep(ctx.createBufferSource()); s.buffer = noiseBuf(kind); s.loop = true;
    var f = keep(ctx.createBiquadFilter()); f.type = filt; f.frequency.value = freq; if (q) f.Q.value = q;
    var g = keep(ctx.createGain()); g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(bus); s.start();
    return g;
  }
  // a slow wobble on a gain (traffic swelling, a carriage rocking)
  function wobble(g, rate, depth) {
    var o = keep(ctx.createOscillator()), d = keep(ctx.createGain());
    o.frequency.value = rate; d.gain.value = depth; o.connect(d); d.connect(g.gain); o.start();
  }
  function every(lo, hi, fn) {
    var go = function () { if (!state) return; fn(); timers.push(setTimeout(go, lo + Math.random() * (hi - lo))); };
    timers.push(setTimeout(go, lo / 2 + Math.random() * lo));
  }
  // one short event: a cup or spoon (a bright ping), a car passing (a noise swell), a door chime
  function clink() {
    var t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 2200 + Math.random() * 2600;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05 + Math.random() * 0.05, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.25 + Math.random() * 0.3);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + 0.7);
  }
  function carPass() {
    var t = ctx.currentTime, dur = 2.5 + Math.random() * 3, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf('pink'); s.loop = true; f.type = 'bandpass'; f.Q.value = 0.8;
    f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(700 + Math.random() * 500, t + dur / 2); f.frequency.linearRampToValueAtTime(250, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35 + Math.random() * 0.3, t + dur / 2); g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t); s.stop(t + dur + 0.1);
  }
  function horn() {
    var t = ctx.currentTime, o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), d = 0.25 + Math.random() * 0.3;
    o.type = o2.type = 'sawtooth'; o.frequency.value = 420; o2.frequency.value = 530; f.type = 'lowpass'; f.frequency.value = 1500;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.03, t + 0.02); g.gain.setValueAtTime(0.03, t + d); g.gain.linearRampToValueAtTime(0, t + d + 0.05);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(bus); o.start(t); o2.start(t); o.stop(t + d + 0.1); o2.stop(t + d + 0.1);
  }
  function chime() {   // the metro's two-note "doors" chime
    var t = ctx.currentTime;
    [[659, 0], [523, 0.35]].forEach(function (x) {
      var o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = x[0];
      g.gain.setValueAtTime(0, t + x[1]); g.gain.linearRampToValueAtTime(0.06, t + x[1] + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + x[1] + 0.9);
      o.connect(g); g.connect(bus); o.start(t + x[1]); o.stop(t + x[1] + 1);
    });
  }
  // the chatter: other recordings, fetched once each, looped from random points, muffled and quiet
  function chatter(urls, gain) {
    if (!urls || !urls.length || !root.fetch) return;
    var mix = keep(ctx.createGain()), f = keep(ctx.createBiquadFilter());
    mix.gain.value = gain; f.type = 'lowpass'; f.frequency.value = 2400; mix.connect(f); f.connect(bus);
    var my = state;
    urls.slice(0, 6).forEach(function (u, i) {
      var have = babble[u];
      var go = function (buf) {
        if (state !== my || !buf) return;
        var s = keep(ctx.createBufferSource()), g = keep(ctx.createGain()), p = keep(ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain());
        s.buffer = buf; s.loop = true; s.loopEnd = buf.duration; s.playbackRate.value = 0.9 + Math.random() * 0.2;
        g.gain.value = 0.35 + Math.random() * 0.4;
        if (p.pan) p.pan.value = Math.random() * 1.6 - 0.8;
        s.connect(g); g.connect(p); p.connect(mix); s.start(ctx.currentTime + i * 0.4, Math.random() * buf.duration);
      };
      if (have && have.duration) { go(have); return; }
      if (have === 'fail') return;
      fetch(u).then(function (r) { if (!r.ok) throw new Error(); return r.arrayBuffer(); })
        .then(function (ab) { return new Promise(function (res, rej) { var pr = ctx.decodeAudioData(ab, res, rej); if (pr && pr.then) pr.then(res, rej); }); })
        .then(function (buf) { babble[u] = buf; go(buf); })
        .catch(function () { babble[u] = 'fail'; });
    });
  }
  function stop() {
    clearTimeout(stopTimer); stopTimer = 0;
    timers.forEach(clearTimeout); timers = [];
    var old = nodes, oldBus = bus; nodes = []; bus = null; state = null;
    if (oldBus && ctx) { try { oldBus.gain.setTargetAtTime(0, ctx.currentTime, 0.15); } catch (e) {} }
    setTimeout(function () { old.forEach(function (n) { try { if (n.stop) n.stop(); } catch (e) {} try { n.disconnect(); } catch (e) {} }); try { if (oldBus) oldBus.disconnect(); } catch (e) {} }, 600);
  }
  function start(scene, level, urls) {
    clearTimeout(stopTimer); stopTimer = 0;
    if (state && state.scene === scene && state.level === level) return true;
    if (state) stop();
    if (!ensure()) return false;
    unlock();
    var vol = LEVEL_GAIN[level] || LEVEL_GAIN[1];
    bus = ctx.createGain(); bus.gain.value = 0; bus.connect(ctx.destination);
    bus.gain.setTargetAtTime(vol, ctx.currentTime, 0.3);   // fade in, so it does not jump out before the speech
    state = { scene: scene, level: level };
    if (scene === 'street') {
      wobble(loopNoise('brown', 0.9, 'lowpass', 380), 0.07, 0.25);
      loopNoise('pink', 0.12, 'lowpass', 1800);
      every(3000, 9000, carPass); every(14000, 40000, horn);
      chatter(urls, 0.5);
    } else if (scene === 'metro') {
      var rumble = loopNoise('brown', 1.1, 'lowpass', 260); wobble(rumble, 0.4, 0.3);
      var rattle = loopNoise('pink', 0.25, 'bandpass', 900, 0.7); wobble(rattle, 7.5, 0.12);
      var hum = keep(ctx.createOscillator()), hg = keep(ctx.createGain()); hum.frequency.value = 110; hg.gain.value = 0.05; hum.connect(hg); hg.connect(bus); hum.start();
      every(20000, 45000, chime);
      chatter(urls, 0.35);
    } else {
      loopNoise('pink', 0.35, 'lowpass', 1100);
      every(1500, 6000, clink);
      chatter(urls, 1);
    }
    return true;
  }
  function stopSoon() { clearTimeout(stopTimer); if (state) stopTimer = setTimeout(stop, 700); }
  var api = { unlock: unlock, start: start, stop: stop, stopSoon: stopSoon, playing: function () { return !!state; }, scene: function () { return state ? state.scene : ''; }, LEVEL_GAIN: LEVEL_GAIN };
  root.ShanluNoise = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
