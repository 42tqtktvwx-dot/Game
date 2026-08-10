// ============================================================
//  AUDIO  -  すべて Web Audio API で合成。外部音源ファイルは一切なし。
// ============================================================

const A1 = 55; // Hz
const note = (semi) => A1 * Math.pow(2, semi / 12);

class Audio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.musicVol = 0.55;
    this.sfxVol = 0.85;
    this.mode = 'off';
    this._timer = null;
    this._step = 0;
    this._nextTime = 0;
    this._bpm = 128;
  }

  // iOS はユーザー操作の中でしか AudioContext を起動できない
  unlock() {
    if (this.ready) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicVol;
    const mComp = ctx.createDynamicsCompressor();
    mComp.threshold.value = -18; mComp.ratio.value = 4;
    this.musicBus.connect(mComp); mComp.connect(this.master);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.sfxVol;
    this.sfxBus.connect(this.master);

    // ノイズ用バッファ
    const len = ctx.sampleRate * 1.2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this.ready = true;
    ctx.resume();
  }

  setMusicVol(v) { this.musicVol = v; if (this.musicBus) this.musicBus.gain.value = v; }
  setSfxVol(v) { this.sfxVol = v; if (this.sfxBus) this.sfxBus.gain.value = v; }

  _noise(dur, gain, filterType, freq, dest) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = filterType; f.frequency.value = freq;
    const g = c.createGain();
    const t = c.currentTime;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest || this.sfxBus);
    src.start(t); src.stop(t + dur + 0.02);
    return { f, g };
  }

  _tone(freq, dur, type, gain, dest, t0, sweepTo) {
    const c = this.ctx;
    const t = t0 || c.currentTime;
    const o = c.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (sweepTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.012, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.sfxBus);
    o.start(t); o.stop(t + dur + 0.02);
    return o;
  }

  // ---------------- SFX ----------------
  ui()        { if (!this.ready) return; this._tone(660, 0.09, 'square', 0.16); this._tone(990, 0.11, 'triangle', 0.11); }
  uiBack()    { if (!this.ready) return; this._tone(400, 0.1, 'square', 0.13, null, null, 260); }
  start()     { if (!this.ready) return; const t = this.ctx.currentTime;
                [0, 4, 7, 12].forEach((s, i) => this._tone(note(24 + s), 0.28, 'square', 0.13, null, t + i * 0.055)); }
  swing()     { if (!this.ready) return; this._noise(0.13, 0.16, 'bandpass', 1700); this._tone(300, 0.1, 'sawtooth', 0.07, null, null, 900); }
  hit(power = 1) {
    if (!this.ready) return;
    this._noise(0.16 * power, 0.5, 'lowpass', 1200);
    this._tone(180, 0.13, 'square', 0.28, null, null, 60);
    this._tone(520, 0.06, 'sawtooth', 0.16, null, null, 180);
  }
  guard()     { if (!this.ready) return; this._noise(0.1, 0.22, 'bandpass', 900); this._tone(240, 0.12, 'sine', 0.2, null, null, 400); }
  parry() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._noise(0.2, 0.42, 'highpass', 2600);
    [0, 7, 12, 19].forEach((s, i) => this._tone(note(48 + s), 0.22, 'triangle', 0.2, null, t + i * 0.028));
  }
  dash()      { if (!this.ready) return; this._noise(0.24, 0.24, 'bandpass', 700); this._tone(140, 0.24, 'sawtooth', 0.11, null, null, 620); }
  capture(pitch = 0) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._tone(note(36 + pitch), 0.14, 'triangle', 0.16, null, t);
    this._tone(note(43 + pitch), 0.16, 'triangle', 0.13, null, t + 0.045);
  }
  coreCap() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [0, 5, 9, 12, 17].forEach((s, i) => this._tone(note(36 + s), 0.4, 'square', 0.15, null, t + i * 0.06));
    this._noise(0.5, 0.2, 'bandpass', 1400);
  }
  overdrive() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._tone(110, 0.7, 'sawtooth', 0.2, null, t, 880);
    [0, 4, 7, 12, 16, 19].forEach((s, i) => this._tone(note(36 + s), 0.5, 'square', 0.12, null, t + i * 0.05));
  }
  ko() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._noise(0.6, 0.6, 'lowpass', 900);
    this._tone(220, 0.55, 'square', 0.26, null, t, 40);
    this._tone(330, 0.4, 'sawtooth', 0.14, null, t + 0.05, 60);
  }
  countdown(last) {
    if (!this.ready) return;
    this._tone(last ? 1046 : 784, last ? 0.35 : 0.14, 'square', 0.22);
  }
  feverCall() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 6; i++) this._tone(note(36 + i * 3), 0.18, 'sawtooth', 0.14, null, t + i * 0.045);
    this._noise(0.7, 0.25, 'highpass', 1800);
  }
  win() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [0, 4, 7, 12, 16, 19, 24].forEach((s, i) =>
      this._tone(note(36 + s), 0.6, 'triangle', 0.2, null, t + i * 0.085));
  }
  lose() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [12, 9, 5, 0].forEach((s, i) => this._tone(note(36 + s), 0.5, 'sawtooth', 0.16, null, t + i * 0.16));
  }

  // ---------------- BGM ----------------
  setMode(mode) {
    if (!this.ready) { this.mode = mode; return; }
    if (this.mode === mode) return;
    this.mode = mode;
    if (mode === 'off') { this._stopSeq(); return; }
    this._bpm = mode === 'fever' ? 152 : mode === 'battle' ? 128 : 104;
    if (!this._timer) this._startSeq();
  }

  _startSeq() {
    this._step = 0;
    this._nextTime = this.ctx.currentTime + 0.08;
    this._timer = setInterval(() => this._sched(), 25);
  }
  _stopSeq() {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  _sched() {
    if (!this.ready || this.mode === 'off') return;
    const spb = 60 / this._bpm / 4; // 16分音符
    while (this._nextTime < this.ctx.currentTime + 0.16) {
      this._playStep(this._step, this._nextTime);
      this._step = (this._step + 1) % 64;
      this._nextTime += spb;
    }
  }

  _playStep(s, t) {
    const bar = (s >> 4) & 3;
    const st = s & 15;
    const roots = [0, 8, 3, 5];           // Am - F - C - Dm
    const root = roots[bar];
    const M = this.musicBus;
    const menu = this.mode === 'menu';
    const fev = this.mode === 'fever';
    const res = this.mode === 'result';
    const vol = menu ? 0.7 : 1;

    // --- ドラム ---
    if (!menu && !res) {
      if (st === 0 || st === 8 || (fev && st === 6) || (st === 11 && bar % 2 === 1)) {
        this._tone(150, 0.16, 'sine', 0.5 * vol, M, t, 42);
        this._noise(0.05, 0.28, 'lowpass', 500, M);
      }
      if (st === 4 || st === 12) {
        this._noise(0.14, 0.3, 'highpass', 1700, M);
        this._tone(220, 0.07, 'triangle', 0.16, M, t);
      }
      if (st % 2 === 1 || fev) {
        this._noise(0.032, fev ? 0.14 : 0.1, 'highpass', 8000, M);
      }
    } else if (res) {
      if (st === 0 || st === 8) this._tone(150, 0.14, 'sine', 0.3, M, t, 50);
    }

    // --- ベース ---
    const bassPat = menu ? [0, 6, 10] : [0, 3, 6, 8, 11, 14];
    if (bassPat.includes(st)) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(note(12 + root + (st === 14 ? 5 : 0)), t);
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(fev ? 1500 : 780, t);
      f.frequency.exponentialRampToValueAtTime(240, t + 0.2);
      f.Q.value = 7;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.34 * vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(f); f.connect(g); g.connect(M);
      o.start(t); o.stop(t + 0.24);
    }

    // --- アルペジオ / リード ---
    const arp = [0, 7, 12, 15, 19, 15, 12, 7];
    if (menu ? st % 4 === 0 : st % 2 === 0) {
      const idx = (s >> (menu ? 2 : 1)) % arp.length;
      const semis = 36 + root + arp[idx] + (fev ? 12 : 0);
      this._tone(note(semis), menu ? 0.34 : 0.16, fev ? 'square' : 'triangle',
        (menu ? 0.09 : 0.11) * vol, M, t);
    }

    // --- パッド(小節頭) ---
    if (st === 0) {
      [0, 7, 15].forEach((iv) => {
        const o = this.ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(note(24 + root + iv), t);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.055 * vol, t + 0.2);
        g.gain.linearRampToValueAtTime(0.0001, t + 1.6);
        o.connect(g); g.connect(M);
        o.start(t); o.stop(t + 1.7);
      });
    }
  }
}

export const audio = new Audio();
