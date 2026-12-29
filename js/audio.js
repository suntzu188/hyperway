(function () {
  window.Hyperway = window.Hyperway || {};

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.initialized = false;
      this.masterGain = null;
      this.compressor = null;
      this.engineOsc1 = null;
      this.engineOsc2 = null;
      this.engineFilter = null;
      this.engineGain = null;
      this.nitroGain = null;
      this.nitroFilter = null;
      this.crashNoiseBuffer = null;
      this.scrapeNoiseBuffer = null;

      // Procedural synthwave loop state
      this.musicFilter = null;
      this.musicGain = null;
      this.musicNextTime = 0;
      this.musicStep = 0;
      // 4-bar classic outrun progression: Am -> F -> C -> G (16th-note step index 0..63)
      this.bassNotes = [55.0, 43.65, 65.41, 49.0]; // A1, F1, C2, G1
      this.arpChords = [
        [220.0, 261.63, 329.63, 440.0], // Am
        [174.61, 220.0, 261.63, 349.23], // F
        [261.63, 329.63, 392.0, 523.25], // C
        [196.0, 246.94, 293.66, 392.0]   // G
      ];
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

        // Master DynamicsCompressorNode to prevent clipping during stacked SFX
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -14;
        this.compressor.knee.value = 18;
        this.compressor.ratio.value = 8;
        this.compressor.attack.value = 0.003;
        this.compressor.release.value = 0.15;

        this.masterGain.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);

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

        // Pre-generate reusable crash & guardrail scrape noise buffers (zero alloc during gameplay)
        const crashLen = Math.floor(this.ctx.sampleRate * 0.45);
        this.crashNoiseBuffer = this.ctx.createBuffer(1, crashLen, this.ctx.sampleRate);
        const crashData = this.crashNoiseBuffer.getChannelData(0);
        for (let i = 0; i < crashLen; i++) {
          crashData[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / crashLen, 1.4);
        }

        const scrapeLen = Math.floor(this.ctx.sampleRate * 0.22);
        this.scrapeNoiseBuffer = this.ctx.createBuffer(1, scrapeLen, this.ctx.sampleRate);
        const scrapeData = this.scrapeNoiseBuffer.getChannelData(0);
        for (let i = 0; i < scrapeLen; i++) {
          scrapeData[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / scrapeLen, 0.9);
        }

        // Subtle procedural synthwave music bus -> masterGain -> compressor
        this.musicFilter = this.ctx.createBiquadFilter();
        this.musicFilter.type = "lowpass";
        this.musicFilter.frequency.value = 1350;
        this.musicFilter.Q.value = 1.4;

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0;

        this.musicFilter.connect(this.musicGain);
        this.musicGain.connect(this.masterGain);
        this.musicNextTime = 0;
        this.musicStep = 0;

        this.initialized = true;
      } catch (err) {
        this.initialized = false;
      }
    }

    suspend() {
      if (this.initialized && this.ctx && this.ctx.state === "running") {
        this.ctx.suspend().catch(() => {});
      }
    }

    resume() {
      if (this.initialized && this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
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

    scheduleMusicStep(step, t, stepDur, isBoosting) {
      const bar = Math.floor(step / 16) % 4;
      const inBar = step % 16;

      // Driving 8th-note synthwave bassline pulse
      if (inBar % 2 === 0) {
        const bassFreq = this.bassNotes[bar] * (inBar === 14 ? 1.5 : 1);
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(bassFreq, t);
        const peak = isBoosting ? 0.14 : 0.115;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 1.75);
        osc.connect(g);
        g.connect(this.musicFilter);
        osc.start(t);
        osc.stop(t + stepDur * 1.85);
      }

      // Shimmering 16th-note triangle arpeggio
      const chord = this.arpChords[bar];
      const arpPattern = [0, 1, 2, 3, 2, 1, 2, 3];
      const noteFreq = chord[arpPattern[inBar % 8]] * (isBoosting && inBar % 4 === 3 ? 2 : 1);
      const arpOsc = this.ctx.createOscillator();
      const arpGain = this.ctx.createGain();
      arpOsc.type = "triangle";
      arpOsc.frequency.setValueAtTime(noteFreq, t);
      const arpPeak = isBoosting ? 0.055 : 0.038;
      arpGain.gain.setValueAtTime(0.001, t);
      arpGain.gain.linearRampToValueAtTime(arpPeak, t + 0.008);
      arpGain.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 0.9);
      arpOsc.connect(arpGain);
      arpGain.connect(this.musicFilter);
      arpOsc.start(t);
      arpOsc.stop(t + stepDur * 0.96);

      // Soft four-on-the-floor kick pulse on quarter beats
      if (inBar % 4 === 0) {
        const kick = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        kick.type = "sine";
        kick.frequency.setValueAtTime(108, t);
        kick.frequency.exponentialRampToValueAtTime(42, t + 0.09);
        kg.gain.setValueAtTime(0.11, t);
        kg.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        kick.connect(kg);
        kg.connect(this.musicGain);
        kick.start(t);
        kick.stop(t + 0.13);
      }
    }

    updateMusic(now, isPlaying, isBoosting, inTunnel) {
      if (!this.musicGain || !this.musicFilter) return;

      if (!isPlaying || this.muted || this.ctx.state !== "running") {
        this.musicGain.gain.setTargetAtTime(0, now, 0.08);
        this.musicNextTime = 0;
        return;
      }

      // Low, balanced music volume so engine & SFX stay crisp
      const targetVol = isBoosting ? 0.25 : 0.19;
      const targetCutoff = isBoosting ? 2400 : (inTunnel ? 1050 : 1450);
      this.musicGain.gain.setTargetAtTime(targetVol, now, 0.12);
      this.musicFilter.frequency.setTargetAtTime(targetCutoff, now, 0.12);
      this.musicFilter.Q.setTargetAtTime(inTunnel ? 3.2 : 1.4, now, 0.12);

      // Lookahead step scheduler (~120ms ahead)
      const bpm = isBoosting ? 126 : 118;
      const stepDur = 60 / bpm / 4; // 16th note
      if (this.musicNextTime < now - 0.15) {
        this.musicNextTime = now + 0.03;
      }
      let guard = 0;
      while (this.musicNextTime < now + 0.12 && guard < 4) {
        this.scheduleMusicStep(this.musicStep, this.musicNextTime, stepDur, isBoosting);
        this.musicStep = (this.musicStep + 1) % 64;
        this.musicNextTime += stepDur;
        guard++;
      }
    }

    updateEngine(speedRatio, isBoosting, isPlaying, gear, kmh, inTunnel) {
      if (!this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;

      this.updateMusic(now, isPlaying, isBoosting, !!inTunnel);

      if (!isPlaying) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.08);
        this.nitroGain.gain.setTargetAtTime(0, now, 0.08);
        return;
      }

      const clamped = Math.max(0, Math.min(1.5, speedRatio));
      const g = Math.max(1, Math.min(6, gear || 1));
      const speedKmh = kmh !== undefined ? kmh : clamped * 260;
      // Synchronized with HUD gear shifts (every 56 km/h: 1..6)
      const gearRpm = Math.max(0, Math.min(1.2, (speedKmh - (g - 1) * 56) / 56));
      const baseFreq = 50 + g * 8.5 + gearRpm * 62 + (isBoosting ? 16 : 0);
      const tunnelOn = !!inTunnel;

      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.045);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.995, now, 0.045);
      // Tunnel acoustic shift: higher filter resonance (Q) & resonant mid focus
      this.engineFilter.Q.setTargetAtTime(tunnelOn ? 6.4 : 2.6, now, 0.09);
      this.engineFilter.frequency.setTargetAtTime(
        (260 + gearRpm * 640 + clamped * 420 + (isBoosting ? 580 : 0)) * (tunnelOn ? 1.12 : 1.0),
        now,
        0.06
      );
      this.engineGain.gain.setTargetAtTime((0.08 + clamped * 0.10) * (tunnelOn ? 1.16 : 1.0), now, 0.06);

      this.nitroFilter.frequency.setTargetAtTime(isBoosting ? 1150 + clamped * 450 : 600, now, 0.05);
      this.nitroGain.gain.setTargetAtTime(isBoosting ? 0.16 : 0.015 * clamped, now, 0.05);
    }

    playTireChirp(intensity) {
      if (!this.initialized || !this.ctx || this.muted || !this.scrapeNoiseBuffer) return;
      const now = this.ctx.currentTime;
      const lvl = Math.max(0.25, Math.min(1, intensity || 0.6));

      const noise = this.ctx.createBufferSource();
      noise.buffer = this.scrapeNoiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(1650 + lvl * 450, now);
      bp.frequency.exponentialRampToValueAtTime(1250, now + 0.14);
      bp.Q.value = 7.5;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.09 * lvl, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

      noise.connect(bp);
      bp.connect(gain);
      gain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.16);
    }

    playCheckpoint() {
      if (!this.initialized || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = freq;
        const t = now + idx * 0.048;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.14, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.26);
      });
    }

    playRecordChime() {
      if (!this.initialized || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      [587.33, 739.99, 880.0, 1174.66, 1479.98].forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = freq;
        const t = now + idx * 0.055;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.16, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.36);
      });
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

    playGuardrailScrape() {
      if (!this.initialized || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;

      if (this.scrapeNoiseBuffer) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.scrapeNoiseBuffer;

        const bp = this.ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(2400, now);
        bp.frequency.exponentialRampToValueAtTime(1100, now + 0.2);
        bp.Q.value = 3.2;

        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.24, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);

        noise.connect(bp);
        bp.connect(nGain);
        nGain.connect(this.masterGain);
        noise.start(now);
      }

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.18);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.2);
    }

    playNitroIgnite() {
      if (!this.initialized || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;

      // Rising turbine whoosh
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.16);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.24);

      if (this.scrapeNoiseBuffer) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.scrapeNoiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(900, now);
        filter.frequency.exponentialRampToValueAtTime(2400, now + 0.18);
        filter.Q.value = 1.4;
        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.22, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        noise.connect(filter);
        filter.connect(nGain);
        nGain.connect(this.masterGain);
        noise.start(now);
      }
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

      // Reused pre-generated noise crunch buffer
      if (this.crashNoiseBuffer) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.crashNoiseBuffer;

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
