// ===== audio.js — synthesized sound (WebAudio, no assets) =====
'use strict';
PZ.Audio = class Audio {
  constructor() { this.ctx = null; this.vol = 0.7; this.listener = new THREE.Vector3(); this.listenerYaw = 0; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); this.unlock(); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = this.vol;
    this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -14; this.comp.ratio.value = 4;
    this.master.connect(this.comp); this.comp.connect(c.destination);
    this.unlock();
    // noise buffer
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let b0 = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.97 * b0 + 0.03 * w; d[i] = w * 0.5 + b0 * 3; }
    this.noise = buf;
    // reverb-ish delay for distant sounds
    this.verb = c.createConvolver();
    const ir = c.createBuffer(2, c.sampleRate * 2.2, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const a = ir.getChannelData(ch); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / a.length, 3.2) * 0.6; }
    this.verb.buffer = ir;
    this.verbGain = c.createGain(); this.verbGain.gain.value = 0.35;
    this.verb.connect(this.verbGain); this.verbGain.connect(this.master);
    this.engine = null;
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  // iOS Safari keeps AudioContext suspended until a user gesture starts a node
  unlock() {
    const c = this.ctx; if (!c) return;
    if (c.state === 'suspended') c.resume();
    if (this._unlocked) return;
    try {
      const b = c.createBuffer(1, 1, c.sampleRate), s = c.createBufferSource();
      s.buffer = b; s.connect(c.destination); s.start(0);
      this._unlocked = true;
    } catch (e) { }
  }
  setListener(pos, yaw) { this.listener.copy(pos); this.listenerYaw = yaw; }
  // spatial chain: returns {node(input), out} with gain & pan by world position; delay by distance
  spatial(pos, gain = 1, opts = {}) {
    const c = this.ctx;
    const d = pos ? pos.distanceTo(this.listener) : 0;
    const att = pos ? gain / (1 + d / (opts.ref || 40)) : gain;
    const g = c.createGain(); g.gain.value = att;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = pos ? Math.max(500, 18000 / (1 + d / 120)) : 18000;
    const pan = c.createStereoPanner ? c.createStereoPanner() : null;
    if (pan && pos) {
      const dx = pos.x - this.listener.x, dz = pos.z - this.listener.z;
      const a = Math.atan2(dx, dz) - this.listenerYaw;
      pan.pan.value = PZ.clamp(-Math.sin(a), -1, 1) * Math.min(1, d / 15) * 0.85;
    }
    g.connect(lp);
    if (pan) { lp.connect(pan); pan.connect(this.master); } else lp.connect(this.master);
    if (pos && d > 60) { const s = c.createGain(); s.gain.value = Math.min(1, d / 400) * 0.6; lp.connect(s); s.connect(this.verb); }
    const delay = pos && opts.delay !== false ? d / 343 : 0;
    return { input: g, t0: c.currentTime + delay + 0.01, dist: d };
  }
  noiseSrc(t0, dur, filterType, freq, q = 1) {
    const c = this.ctx;
    const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    s.connect(f); s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.05);
    return { s, f };
  }
  env(param, t0, a, peak, decay, end = 0.0001) {
    param.setValueAtTime(0.0001, t0); param.exponentialRampToValueAtTime(peak, t0 + a); param.exponentialRampToValueAtTime(end, t0 + a + decay);
  }
  cannon(pos, cal = 75, self = false) {
    if (!this.ctx) return;
    const c = this.ctx, s = cal / 75;
    const sp = this.spatial(self ? null : pos, self ? 1.0 : 1.6, { ref: 60 });
    const t0 = self ? c.currentTime + 0.005 : sp.t0;
    // crack
    const n1 = this.noiseSrc(t0, 1.6, 'lowpass', self ? 2400 : 1600 / s, 0.7);
    const g1 = c.createGain(); this.env(g1.gain, t0, 0.004, 1.3 * Math.min(1.3, s), 0.9 + 0.4 * s);
    n1.f.connect(g1); g1.connect(sp.input);
    n1.f.frequency.setValueAtTime(self ? 3000 : 1800, t0); n1.f.frequency.exponentialRampToValueAtTime(220, t0 + 1.2);
    // thump
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(95 / Math.sqrt(s), t0); o.frequency.exponentialRampToValueAtTime(28, t0 + 0.45);
    const g2 = c.createGain(); this.env(g2.gain, t0, 0.005, 1.4 * s, 0.6); o.connect(g2); g2.connect(sp.input); o.start(t0); o.stop(t0 + 0.8);
    // rumble tail
    const n3 = this.noiseSrc(t0 + 0.05, 2.5, 'lowpass', 160, 0.5);
    const g3 = c.createGain(); this.env(g3.gain, t0 + 0.05, 0.08, 0.6 * s, 2.2); n3.f.connect(g3); g3.connect(sp.input);
    if (self) { // breech + casing clank
      this.clank(t0 + 0.35, 0.18, 900); this.clank(t0 + 0.9, 0.12, 1500);
    }
  }
  clank(t0, vol, f0) {
    const c = this.ctx;
    for (const mul of [1, 1.47, 2.31]) {
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f0 * mul * (0.97 + Math.random() * 0.06);
      const g = c.createGain(); this.env(g.gain, t0, 0.002, vol / mul, 0.25);
      o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + 0.4);
    }
  }
  impact(pos, kind, cal = 75, onSelf = false) {
    if (!this.ctx) return;
    const c = this.ctx, s = cal / 75;
    const sp = this.spatial(onSelf ? null : pos, onSelf ? 1.2 : 1.3, { ref: 50 });
    const t0 = onSelf ? c.currentTime : sp.t0;
    if (kind === 'ricochet') {
      const o = c.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(2600 + Math.random() * 900, t0 + 0.02); o.frequency.exponentialRampToValueAtTime(500, t0 + 0.7);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 2;
      const g = c.createGain(); this.env(g.gain, t0 + 0.02, 0.01, 0.35, 0.7); o.connect(bp); bp.connect(g); g.connect(sp.input); o.start(t0); o.stop(t0 + 0.8);
    }
    // metallic clang
    const base = kind === 'pen' ? 220 : 380;
    for (const mul of [1, 1.62, 2.76, 3.9]) {
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = base * mul / Math.sqrt(s) * (0.95 + Math.random() * 0.1);
      const g = c.createGain(); this.env(g.gain, t0, 0.002, (kind === 'nopen' ? 0.5 : 0.35) / mul, kind === 'pen' ? 0.35 : 0.9);
      o.connect(g); g.connect(sp.input); o.start(t0); o.stop(t0 + 1.2);
    }
    const n = this.noiseSrc(t0, 0.8, kind === 'pen' ? 'lowpass' : 'highpass', kind === 'pen' ? 900 : 2500, 0.8);
    const gn = c.createGain(); this.env(gn.gain, t0, 0.003, kind === 'pen' ? 1.4 : 0.6, kind === 'pen' ? 0.6 : 0.3); n.f.connect(gn); gn.connect(sp.input);
    if (kind === 'pen' || kind === 'he') this.boom(pos, 0.6 * s, onSelf);
  }
  boom(pos, size = 1, onSelf = false) {
    if (!this.ctx) return;
    const c = this.ctx;
    const sp = this.spatial(onSelf ? null : pos, 1.4 * size, { ref: 70 });
    const t0 = onSelf ? c.currentTime : sp.t0;
    const n = this.noiseSrc(t0, 3.5, 'lowpass', 700, 0.6);
    n.f.frequency.setValueAtTime(1400, t0); n.f.frequency.exponentialRampToValueAtTime(90, t0 + 2.5);
    const g = c.createGain(); this.env(g.gain, t0, 0.01, 1.5 * Math.min(size, 1.6), 2.8); n.f.connect(g); g.connect(sp.input);
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(60, t0); o.frequency.exponentialRampToValueAtTime(22, t0 + 1.2);
    const g2 = c.createGain(); this.env(g2.gain, t0, 0.01, 1.2 * size, 1.4); o.connect(g2); g2.connect(sp.input); o.start(t0); o.stop(t0 + 1.6);
  }
  thud(pos, size = 1) {
    if (!this.ctx) return;
    const c = this.ctx, sp = this.spatial(pos, 0.9 * size, { ref: 40 });
    const n = this.noiseSrc(sp.t0, 1, 'lowpass', 400, 0.7);
    const g = c.createGain(); this.env(g.gain, sp.t0, 0.005, 1, 0.6); n.f.connect(g); g.connect(sp.input);
  }
  crash(pos) { // building / tree
    if (!this.ctx) return;
    const c = this.ctx, sp = this.spatial(pos, 1, { ref: 40 });
    const n = this.noiseSrc(sp.t0, 2.5, 'bandpass', 600, 0.6);
    const g = c.createGain(); this.env(g.gain, sp.t0, 0.02, 1, 2.2); n.f.connect(g); g.connect(sp.input);
  }
  ui(kind) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime;
    const o = c.createOscillator(); o.type = 'square';
    const f = kind === 'ready' ? 880 : kind === 'warn' ? 330 : kind === 'cap' ? 660 : 520;
    o.frequency.value = f;
    const g = c.createGain(); this.env(g.gain, t0, 0.003, 0.05, kind === 'ready' ? 0.08 : 0.12);
    o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + 0.2);
    if (kind === 'ready') this.clank(t0 + 0.02, 0.08, 1300);
  }
  // continuous engine for the player tank
  startEngine(hp) {
    if (!this.ctx || this.engine) return;
    const c = this.ctx;
    const out = c.createGain(); out.gain.value = 0.0; out.connect(this.master);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; lp.connect(out);
    const o1 = c.createOscillator(); o1.type = 'sawtooth';
    const o2 = c.createOscillator(); o2.type = 'square';
    const g1 = c.createGain(); g1.gain.value = 0.18; const g2 = c.createGain(); g2.gain.value = 0.08;
    o1.connect(g1); o2.connect(g2); g1.connect(lp); g2.connect(lp);
    // firing pulse modulation
    const lfo = c.createOscillator(); lfo.type = 'sine'; const lg = c.createGain(); lg.gain.value = 0.08; lfo.connect(lg); lg.connect(g1.gain);
    // track clatter
    const ns = c.createBufferSource(); ns.buffer = this.noise; ns.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 1.2;
    const tg = c.createGain(); tg.gain.value = 0;
    const am = c.createGain(); am.gain.value = 0;
    const tl = c.createOscillator(); tl.type = 'square'; tl.frequency.value = 8; const tlg = c.createGain(); tlg.gain.value = 0.5; tl.connect(tlg); tlg.connect(am.gain);
    ns.connect(bp); bp.connect(am); am.connect(tg); tg.connect(this.master);
    const rumble = c.createBufferSource(); rumble.buffer = this.noise; rumble.loop = true; const rl = c.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 90; const rg = c.createGain(); rg.gain.value = 0.25; rumble.connect(rl); rl.connect(rg); rg.connect(out);
    for (const n of [o1, o2, lfo, ns, tl, rumble]) n.start();
    this.engine = { out, lp, o1, o2, lfo, tg, tl, am, big: hp > 550 };
  }
  updateEngine(rpm01, load, speed, alive) {
    const E = this.engine; if (!E) return;
    const t = this.ctx.currentTime;
    const base = E.big ? 32 : 40;
    const f = base + rpm01 * (E.big ? 70 : 85);
    E.o1.frequency.setTargetAtTime(f, t, 0.08); E.o2.frequency.setTargetAtTime(f * 0.5, t, 0.08);
    E.lfo.frequency.setTargetAtTime(f * 0.5, t, 0.1);
    E.lp.frequency.setTargetAtTime(300 + rpm01 * 900 + load * 500, t, 0.1);
    E.out.gain.setTargetAtTime(alive ? 0.22 + load * 0.18 + rpm01 * 0.1 : 0, t, 0.15);
    const sp = Math.min(Math.abs(speed), 14);
    E.tg.gain.setTargetAtTime(alive ? sp / 14 * 0.25 : 0, t, 0.1);
    E.tl.frequency.setTargetAtTime(2 + sp * 1.6, t, 0.1);
  }
  stopEngine() { if (this.engine) { try { this.engine.out.disconnect(); this.engine.tg.disconnect(); } catch (e) {} this.engine = null; } }
};
