// audio.js — procedural WebAudio: a gentle vale theme, footsteps, chimes, weather.
// No audio files: every sound is synthesised, so the game plays fully offline.

export class ValeAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicTimer = null;
    this.step = 0;
    this.muted = false;
  }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    this.startMusic();
    this.startRain();
  }
  tone(freq, dur, type = 'sine', gain = 0.16, when = 0, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
  noise(dur, gain = 0.12, filterFreq = 900, when = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + when;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = filterFreq;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(filter); filter.connect(g); g.connect(this.master);
    src.start(t0);
  }
  // A slow pentatonic loop over a warm pad: the sound of crossing the vale.
  startMusic() {
    const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
    const melody = [0, 2, 4, 3, 2, 1, 2, 4, 5, 4, 2, 1, 0, -1, 1, 2];
    const chords = [[130.81, 196.0, 261.63], [110.0, 164.81, 220.0], [87.31, 130.81, 174.61], [98.0, 146.83, 196.0]];
    const playStep = () => {
      if (!this.ctx) return;
      const i = this.step++;
      if (i % 8 === 0) {
        for (const f of chords[Math.floor(i / 8) % 4]) this.tone(f, 4.6, 'triangle', 0.055);
      }
      const note = melody[i % melody.length];
      if (note >= 0 && i % 2 === 0) this.tone(scale[note], 1.5, 'sine', 0.075);
      if (i % 16 === 14) this.tone(scale[6], 2.2, 'sine', 0.04, 0.2);
    };
    playStep();
    this.musicTimer = setInterval(playStep, 620);
  }
  startRain() {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer; src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 1400;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    src.connect(filter); filter.connect(this.rainGain); this.rainGain.connect(this.master);
    src.start();
  }
  setRain(amount) {
    if (this.rainGain) this.rainGain.gain.value = this.muted ? 0 : amount * 0.11;
  }
  footstep(running) { this.noise(0.09, running ? 0.07 : 0.045, 620); }
  hoofbeat() { this.noise(0.07, 0.09, 480); this.tone(92, 0.09, 'sine', 0.05); }
  splash() { this.noise(0.28, 0.10, 1100); }
  jump() { this.tone(300, 0.22, 'sine', 0.07, 0, 520); }
  swing() { this.noise(0.16, 0.10, 2400); }
  hit() { this.tone(180, 0.18, 'square', 0.08, 0, 90); this.noise(0.12, 0.1, 800); }
  hurt() { this.tone(220, 0.3, 'sawtooth', 0.09, 0, 130); }
  pickup() { this.tone(880, 0.35, 'sine', 0.12); this.tone(1318, 0.5, 'sine', 0.10, 0.09); }
  shard() { this.tone(1174, 0.3, 'sine', 0.09); this.tone(1760, 0.45, 'sine', 0.07, 0.07); }
  talk() { this.tone(520, 0.14, 'triangle', 0.07); this.tone(660, 0.16, 'triangle', 0.06, 0.1); }
  beaconLit() {
    for (const [f, d] of [[392, 0], [523.25, 0.14], [659.25, 0.28], [783.99, 0.44], [1046.5, 0.62]])
      this.tone(f, 1.6, 'triangle', 0.13, d);
    this.noise(1.1, 0.06, 700);
  }
  questDone() {
    for (const [f, d] of [[523.25, 0], [659.25, 0.12], [783.99, 0.24]])
      this.tone(f, 0.9, 'triangle', 0.11, d);
  }
  victory() {
    for (const [f, d] of [[392, 0], [523.25, 0.18], [659.25, 0.36], [783.99, 0.54], [1046.5, 0.78], [1318.5, 1.05]])
      this.tone(f, 2.2, 'triangle', 0.14, d);
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }
}
