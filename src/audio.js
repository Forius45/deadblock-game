// Procedural Web Audio API sound effects (zero external files)
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.65;
    this.noiseBuffer = null;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.createNoiseBuffer();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
  }

  createNoiseBuffer() {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 1.0;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  playTone(freqStart, freqEnd, duration, type = 'square', gainVal = 0.25) {
    if (!this.ctx || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(gainVal * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playNoise(duration, filterFreq = 1200, filterType = 'lowpass', gainVal = 0.3) {
    if (!this.ctx || !this.noiseBuffer || this.volume <= 0.001) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration);
  }

  engine(speed) {
    if (!this.ctx) return;
    if (speed === null || this.volume === 0) {
      if (this.motor) {
        this.motor.osc.stop();
        this.motor.osc.disconnect();
        this.motor.sub.stop();
        this.motor.sub.disconnect();
        this.motor.filter.disconnect();
        this.motor.gain.disconnect();
        this.motor = null;
      }
      return;
    }
    if (!this.motor) {
      const osc = this.ctx.createOscillator();
      const sub = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      sub.type = 'triangle';
      osc.frequency.value = 46;
      sub.frequency.value = 23;
      filter.type = 'lowpass';
      filter.frequency.value = 180;
      gain.gain.value = 0;
      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain).connect(this.ctx.destination);
      osc.start();
      sub.start();
      this.motor = { osc, sub, filter, gain };
    }
    const now = this.ctx.currentTime;
    const rpm = Math.abs(speed);
    const freq = 44 + rpm * 4.4;
    this.motor.osc.frequency.setTargetAtTime(freq, now, 0.10);
    this.motor.sub.frequency.setTargetAtTime(freq * 0.5, now, 0.10);
    this.motor.filter.frequency.setTargetAtTime(170 + rpm * 24, now, 0.10);
    this.motor.gain.gain.setTargetAtTime(this.volume * (0.045 + rpm * 0.004), now, 0.08);
  }

  carStart() {
    this.playTone(75, 110, 0.10, 'sawtooth', 0.14);
    setTimeout(() => this.playTone(85, 135, 0.12, 'sawtooth', 0.16), 115);
    setTimeout(() => this.playTone(62, 48, 0.22, 'triangle', 0.18), 240);
  }

  carHorn() {
    this.playTone(392, 390, 0.32, 'sawtooth', 0.16);
    this.playTone(494, 492, 0.32, 'sawtooth', 0.14);
  }

  carCrash() {
    this.playNoise(0.28, 850, 'lowpass', 0.55);
    this.playTone(135, 38, 0.26, 'sawtooth', 0.34);
  }

  tireScreech() {
    this.playNoise(0.14, 1850, 'bandpass', 0.15);
  }

  step() {
    this.playNoise(0.06, 480 + Math.random() * 200, 'bandpass', 0.14);
  }

  jump() {
    this.playTone(130, 230, 0.11, 'triangle', 0.16);
  }

  mineHit() {
    this.playNoise(0.055, 900, 'bandpass', 0.22);
    this.playTone(190 + Math.random() * 40, 110, 0.055, 'square', 0.09);
  }

  blockBreak() {
    this.playNoise(0.14, 700, 'lowpass', 0.32);
    this.playTone(170, 70, 0.12, 'sawtooth', 0.14);
  }

  blockPlace() {
    this.playTone(220, 150, 0.08, 'triangle', 0.22);
    this.playNoise(0.05, 600, 'lowpass', 0.18);
  }

  doorToggle() {
    this.playTone(140, 200, 0.14, 'sawtooth', 0.14);
    this.playNoise(0.09, 500, 'bandpass', 0.12);
  }

  swing() {
    this.playNoise(0.12, 1400, 'bandpass', 0.22);
    this.playTone(260, 120, 0.11, 'triangle', 0.12);
  }

  pistolShot() {
    this.playNoise(0.16, 2200, 'lowpass', 0.55);
    this.playTone(280, 55, 0.14, 'sawtooth', 0.35);
  }

  shotgunShot() {
    this.playNoise(0.32, 1500, 'lowpass', 0.72);
    this.playTone(150, 35, 0.26, 'sawtooth', 0.48);
  }

  rifleShot() {
    this.playNoise(0.11, 2800, 'bandpass', 0.52);
    this.playTone(230, 62, 0.09, 'sawtooth', 0.34);
  }

  emptyClick() {
    this.playTone(880, 620, 0.04, 'square', 0.15);
  }

  reload() {
    this.playTone(500, 720, 0.07, 'square', 0.14);
    setTimeout(() => this.playTone(680, 960, 0.08, 'square', 0.16), 220);
  }

  zombieGroan() {
    const base = 75 + Math.random() * 35;
    this.playTone(base, base * 0.72, 0.42, 'sawtooth', 0.16);
    this.playNoise(0.35, 380, 'bandpass', 0.09);
  }

  zombieHit() {
    this.playNoise(0.09, 1000, 'bandpass', 0.28);
    this.playTone(220, 95, 0.12, 'sawtooth', 0.22);
  }

  zombieDeath() {
    this.playTone(150, 48, 0.35, 'sawtooth', 0.25);
    this.playNoise(0.22, 550, 'lowpass', 0.22);
  }

  playerHurt() {
    this.playTone(190, 70, 0.22, 'sawtooth', 0.35);
    this.playNoise(0.16, 800, 'lowpass', 0.28);
  }

  consume() {
    this.playTone(340, 490, 0.1, 'triangle', 0.18);
    setTimeout(() => this.playTone(460, 620, 0.1, 'triangle', 0.18), 110);
  }

  craft() {
    this.playTone(440, 660, 0.08, 'square', 0.15);
    setTimeout(() => this.playTone(660, 880, 0.12, 'square', 0.16), 85);
  }

  pickup() {
    this.playTone(520, 840, 0.09, 'triangle', 0.18);
  }

  flashlight() {
    this.playTone(950, 1200, 0.035, 'square', 0.12);
  }

  shout() {
    // Project Zomboid "HEY!" shout to attract zombies
    this.playTone(320, 440, 0.12, 'sawtooth', 0.24);
    setTimeout(() => this.playTone(420, 280, 0.22, 'sawtooth', 0.22), 90);
  }

  helicopter() {
    // Low thumping chopper rotor pulse!
    this.playNoise(0.28, 240, 'lowpass', 0.42);
    this.playTone(62, 48, 0.26, 'triangle', 0.28);
  }
}

export const sound = new SoundEngine();
