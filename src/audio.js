// Alle Klänge werden zur Laufzeit synthetisiert, es gibt keine Audiodateien.

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

// Vier Takte in d Moll: Grundton und Arpeggio je Takt.
const BARS = [
  { bass: 38, arp: [62, 65, 69, 74, 72, 69, 65, 69] },
  { bass: 34, arp: [58, 65, 70, 74, 77, 74, 70, 65] },
  { bass: 41, arp: [60, 65, 69, 72, 77, 72, 69, 65] },
  { bass: 36, arp: [60, 64, 67, 72, 76, 74, 72, 67] },
];

export class Sound {
  constructor({ muted = false, music = true } = {}) {
    this.muted = muted;
    this.music = music;
    this.level = 1;
    this.playing = false;
    this.step = 0;
  }

  /** Browser erlauben Audio erst nach einer Benutzeraktion. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (!Context) return;
    const ctx = new Context();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const limiter = ctx.createDynamicsCompressor();
    this.master.connect(limiter).connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.32;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.35;
    this.musicBus.connect(this.master);
    this.musicBus.connect(delay);
    delay.connect(feedback).connect(delay);
    feedback.connect(this.master);

    const length = ctx.sampleRate * 0.5;
    this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

    this.nextStep = ctx.currentTime + 0.1;
    setInterval(() => this.schedule(), 50);
    this.applyMusic();
  }

  setMuted(muted) {
    this.muted = muted;
    this.master?.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.02);
  }

  setMusic(on) {
    this.music = on;
    this.applyMusic();
  }

  setPlaying(on) {
    this.playing = on;
    this.applyMusic();
  }

  applyMusic() {
    const volume = this.music && this.playing ? 0.32 : 0;
    this.musicBus?.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.15);
  }

  schedule() {
    const { ctx } = this;
    const stepTime = 60 / (92 + Math.min(this.level, 15) * 4) / 4;
    // Nach einer Drosselung im Hintergrund nicht alle verpassten Noten nachholen.
    if (this.nextStep < ctx.currentTime) this.nextStep = ctx.currentTime + 0.02;
    while (this.nextStep < ctx.currentTime + 0.18) {
      if (this.music && this.playing) this.playStep(this.nextStep);
      this.nextStep += stepTime;
      this.step = (this.step + 1) % 64;
    }
  }

  playStep(t) {
    const bar = BARS[Math.floor(this.step / 16)];
    const s = this.step % 16;
    if (s % 2 === 0) this.tone({ f: hz(bar.arp[s / 2]), t, len: 0.22, gain: 0.16, type: 'triangle', bus: this.musicBus });
    if (s % 8 === 0 || s === 6 || s === 14) {
      this.tone({ f: hz(bar.bass), t, len: 0.3, gain: 0.3, type: 'sawtooth', cutoff: 380, bus: this.musicBus });
    }
    if (s % 8 === 0) this.tone({ f: 110, to: 42, t, len: 0.16, gain: 0.5, bus: this.musicBus });
    if (s % 4 === 2) this.noise({ t, len: 0.04, gain: 0.07, cutoff: 7000, kind: 'highpass', bus: this.musicBus });
  }

  envelope(node, { t, len, gain, bus }) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    node.connect(g).connect(bus ?? this.master);
  }

  tone({ f, to, t = this.ctx.currentTime, len = 0.1, gain = 0.2, type = 'sine', cutoff, bus }) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + len);
    let out = osc;
    if (cutoff) {
      const filter = this.ctx.createBiquadFilter();
      filter.frequency.value = cutoff;
      out = osc.connect(filter);
    }
    this.envelope(out, { t, len, gain, bus });
    osc.start(t);
    osc.stop(t + len + 0.05);
  }

  noise({ t = this.ctx.currentTime, len = 0.1, gain = 0.2, cutoff = 1200, kind = 'lowpass', bus }) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = kind;
    filter.frequency.value = cutoff;
    this.envelope(source.connect(filter), { t, len, gain, bus });
    source.start(t);
    source.stop(t + len + 0.05);
  }

  play(name, data = {}) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    switch (name) {
      case 'move': this.tone({ f: 330, to: 300, len: 0.04, gain: 0.07, type: 'triangle' }); break;
      case 'rotate': this.tone({ f: 420, to: 640, len: 0.07, gain: 0.1, type: 'triangle' }); break;
      case 'blocked': this.tone({ f: 130, to: 100, len: 0.09, gain: 0.12, type: 'square', cutoff: 600 }); break;
      case 'hold': this.tone({ f: 520, to: 260, len: 0.13, gain: 0.12, type: 'triangle' }); break;
      case 'harddrop':
        this.tone({ f: 170, to: 38, len: 0.22, gain: 0.55 });
        this.noise({ len: 0.12, gain: 0.25, cutoff: 900 });
        break;
      case 'lock': this.tone({ f: 190, to: 95, len: 0.08, gain: 0.18 }); break;
      case 'clear': {
        const notes = [62, 65, 69, 74, 77, 81, 86];
        for (let i = 0; i < 3 + data.layers.length; i++) {
          this.tone({ f: hz(notes[i] + 12), t: now + i * 0.055, len: 0.35, gain: 0.2, type: 'triangle' });
        }
        this.noise({ len: 0.4, gain: 0.16, cutoff: 3000, kind: 'highpass' });
        break;
      }
      case 'levelup':
        [69, 74, 78, 81].forEach((n, i) => {
          this.tone({ f: hz(n), t: now + 0.4 + i * 0.09, len: 0.28, gain: 0.16, type: 'square', cutoff: 2400 });
        });
        break;
      case 'gameover':
        [62, 58, 53, 50, 38].forEach((n, i) => {
          this.tone({ f: hz(n), t: now + i * 0.17, len: 0.5, gain: 0.22, type: 'sawtooth', cutoff: 900 });
        });
        break;
    }
  }
}
