// All sound is made with the Web Audio API at runtime. No audio files,
// so the game size does not grow and there are no licences to worry about.
// The AudioContext is only created/resumed after the first pointer press,
// which browsers and Android WebView require.

const MUTE_KEY = 'papertoss-muted';
const muted0 = (() => {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
})();

const CHORDS = [
  [261.63, 329.63, 392.0],   // C
  [220.0, 261.63, 329.63],   // Am
  [174.61, 220.0, 261.63],   // F
  [196.0, 246.94, 293.66],   // G
];
const CHORD_LEN = 2.4; // seconds per chord

class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.fanGain = null;
    this.muted = muted0;
    this.last = new Map();
    this.windLevel = -1;
    this.musicTimer = null;
    this.nextChordAt = 0;
    this.chordIdx = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.5;
      this.musicGain.connect(this.master);
      this.startFan();
      this.startMusic();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(on) {
    this.muted = on;
    try { localStorage.setItem(MUTE_KEY, on ? '1' : '0'); } catch { /* private mode */ }
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(on ? 0 : 0.9, this.ctx.currentTime, 0.03);
    }
  }

  toggleMute() {
    this.unlock();
    this.setMuted(!this.muted);
    return this.muted;
  }

  // ---- helpers ----
  ready(minGapMs = 0, key = '') {
    if (!this.ctx || this.muted) return false;
    if (key) {
      const now = performance.now();
      if (now - (this.last.get(key) || 0) < minGapMs) return false;
      this.last.set(key, now);
    }
    return true;
  }

  tone(freq, { type = 'sine', dur = 0.2, vol = 0.15, at = 0, slideTo = null, dest = null } = {}) {
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest || this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noiseBuffer() {
    if (this._noise) return this._noise;
    const len = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._noise = buf;
    return buf;
  }

  noise({ dur = 0.3, vol = 0.2, at = 0, freqFrom = 500, freqTo = 1200, type = 'bandpass', q = 1.2 } = {}) {
    const t = this.ctx.currentTime + at;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freqFrom, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, freqTo), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  // ---- effects ----
  click() {
    if (!this.ready(60, 'click')) return;
    this.tone(650, { type: 'square', dur: 0.06, vol: 0.05 });
  }

  throwBall() {
    if (!this.ready(120, 'throw')) return;
    this.noise({ dur: 0.35, vol: 0.16, freqFrom: 350, freqTo: 1400 });
  }

  score() {
    if (!this.ready(200, 'score')) return;
    // cheerful ding, then a coin clink
    this.tone(880, { dur: 0.25, vol: 0.14 });
    this.tone(1318.5, { dur: 0.35, vol: 0.12, at: 0.07 });
    this.tone(1760, { dur: 0.4, vol: 0.08, at: 0.14 });
    this.tone(987.77, { type: 'triangle', dur: 0.09, vol: 0.1, at: 0.1 });
    this.tone(1318.5, { type: 'triangle', dur: 0.18, vol: 0.1, at: 0.18 });
  }

  bounce(hard = false) {
    if (!this.ready(90, 'bounce')) return;
    this.tone(hard ? 110 : 90, { dur: 0.12, vol: hard ? 0.16 : 0.09, slideTo: 45 });
  }

  rim() {
    if (!this.ready(90, 'rim')) return;
    this.tone(1244, { type: 'triangle', dur: 0.09, vol: 0.1 });
    this.tone(1865, { type: 'triangle', dur: 0.06, vol: 0.05 });
    this.noise({ dur: 0.05, vol: 0.05, freqFrom: 2500, freqTo: 2000 });
  }

  wall() {
    if (!this.ready(110, 'wall')) return;
    this.tone(220, { type: 'triangle', dur: 0.1, vol: 0.1, slideTo: 140 });
  }

  miss() {
    if (!this.ready(200, 'miss')) return;
    this.tone(330, { type: 'triangle', dur: 0.35, vol: 0.11, slideTo: 175 });
  }

  gameOver() {
    if (!this.ready(300, 'over')) return;
    [392, 329.63, 261.63].forEach((f, i) =>
      this.tone(f, { type: 'triangle', dur: 0.34, vol: 0.13, at: i * 0.19 }));
  }

  // ---- fan hum: filtered looped noise, louder as the wind grows ----
  startFan() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 420;
    this.fanGain = this.ctx.createGain();
    this.fanGain.gain.value = 0.015;
    src.connect(f).connect(this.fanGain).connect(this.master);
    src.start();
  }

  setWind(strength) {
    if (!this.ctx || !this.fanGain) return;
    if (Math.abs(strength - this.windLevel) < 0.01) return;
    this.windLevel = strength;
    const v = 0.015 + Math.min(Math.abs(strength) * 0.35, 0.11);
    this.fanGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.25);
  }

  // ---- soft looping music: C - Am - F - G sine pads ----
  startMusic() {
    if (this.musicTimer) return;
    this.nextChordAt = this.ctx.currentTime + 0.1;
    const tick = () => {
      if (!this.ctx) return;
      while (this.nextChordAt < this.ctx.currentTime + 0.6) {
        const at = Math.max(0, this.nextChordAt - this.ctx.currentTime);
        const chord = CHORDS[this.chordIdx % CHORDS.length];
        const bass = chord[0] / 2;
        this.tone(bass, { dur: CHORD_LEN, vol: 0.045, at, dest: this.musicGain });
        chord.forEach((f) =>
          this.tone(f, { dur: CHORD_LEN, vol: 0.028, at, dest: this.musicGain }));
        this.chordIdx++;
        this.nextChordAt += CHORD_LEN;
      }
    };
    tick();
    this.musicTimer = setInterval(tick, 300);
  }
}

export const sound = new Sound();
