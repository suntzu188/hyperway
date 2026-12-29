(function () {
  window.Hyperway = window.Hyperway || {};

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.initialized = false;
      this.masterGain = null;
      this.engineOsc1 = null;
      this.engineOsc2 = null;
      this.engineFilter = null;
      this.engineGain = null;
      this.nitroGain = null;
      this.nitroFilter = null;
    }

    init() {
      if (this.initialized) {
        if (this.ctx && this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => {});
        }
        return;
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.34;
        this.masterGain.connect(this.ctx.destination);

        // Engine dual detuned synth
        this.engineFilter = this.ctx.createBiquadFilter();
        this.engineFilter.type = "lowpass";
        this.engineFilter.frequency.value = 220;
        this.engineFilter.Q.value = 2.6;

        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0;

        this.engineOsc1 = this.ctx.createOscillator();
        this.engineOsc1.type = "sawtooth";
        this.engineOsc1.frequency.value = 55;

        this.engineOsc2 = this.ctx.createOscillator();
        this.engineOsc2.type = "triangle";
        this.engineOsc2.frequency.value = 110;

        this.engineOsc1.connect(this.engineFilter);
        this.engineOsc2.connect(this.engineFilter);
        this.engineFilter.connect(this.engineGain);
        this.engineGain.connect(this.masterGain);

        this.engineOsc1.start();
        this.engineOsc2.start();

        // Nitro noise turbine layer
        const bufferSize = this.ctx.sampleRate * 1.5;
        const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        const noiseSource = this.ctx.createBufferSource();
        noiseSource.buffer = noiseBuffer;
        noiseSource.loop = true;

        this.nitroFilter = this.ctx.createBiquadFilter();
        this.nitroFilter.type = "bandpass";
        this.nitroFilter.frequency.value = 720;
        this.nitroFilter.Q.value = 0.9;

        this.nitroGain = this.ctx.createGain();
        this.nitroGain.gain.value = 0;

        noiseSource.connect(this.nitroFilter);
        this.nitroFilter.connect(this.nitroGain);
        this.nitroGain.connect(this.masterGain);
        noiseSource.start();

        this.initialized = true;
      } catch (err) {
        this.initialized = false;
      }
    }

    setMuted(flag) {
      this.muted = !!flag;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.34, this.ctx.currentTime, 0.04);
      }
    }

    toggleMute() {
      this.setMuted(!this.muted);
      return this.muted;
    }

    updateEngine(speedRatio, isBoosting, isPlaying, gear) {
      if (!this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;

      if (!isPlaying) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.08);
        this.nitroGain.gain.setTargetAtTime(0, now, 0.08);
        return;
      }

      const clamped = Math.max(0, Math.min(1.5, speedRatio));
      const gearMod = (clamped * 5.2) % 1;
      const baseFreq = 46 + clamped * 68 + gearMod * 36 + (gear || 1) * 4;

      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.995, now, 0.05);
      this.engineFilter.frequency.setTargetAtTime(260 + clamped * 920 + (isBoosting ? 600 : 0), now, 0.06);
      this.engineGain.gain.setTargetAtTime(0.08 + clamped * 0.11, now, 0.06);

      this.nitroFilter.frequency.setTargetAtTime(isBoosting ? 1150 + clamped * 450 : 600, now, 0.05);
      this.nitroGain.gain.setTargetAtTime(isBoosting ? 0.16 : 0.015 * clamped, now, 0.05);
    }

    playNearMiss(combo) {
      if (!this.initialized || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      const pitchBoost = Math.min(combo, 10) * 48;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520 + pitchBoost, now);
      osc.frequency.exponentialRampToValueAtTime(880 + pitchBoost * 1.2, now + 0.11);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.25);
    }

    playScrape() {
      if (!this.initialized || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(92, now + 0.14);

      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.18);
    }

    playCrash() {
      if (!this.initialized || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;

      // Low impact thud
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(135, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.42);
      gain.gain.setValueAtTime(0.55, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.48);

      // Noise crunch
      const len = Math.floor(this.ctx.sampleRate * 0.45);
      const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.4);
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1900, now);
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.42);

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.38, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
    }

    playStart() {
      if (!this.initialized || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      [330, 495, 660].forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = freq;
        const t = now + idx * 0.055;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.14, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.24);
      });
    }
  }

  window.Hyperway.Audio = new SoundEngine();
})();
