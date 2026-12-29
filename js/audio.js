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

      // Warm desert road-trip groove state
      this.musicFilter = null;
      this.musicGain = null;
      this.musicNextTime = 0;
      this.musicStep = 0;
      // Warm Americana / desert highway progression: Dmaj7 -> Bm7 -> Gmaj7 -> A7
      this.bassNotes = [73.42, 61.74, 49.0, 55.0]; // D2, B1, G1, A1
      this.arpChords = [
        [293.66, 369.99, 440.0, 554.37], // Dmaj7
        [246.94, 293.66, 369.99, 440.0], // Bm7
        [196.0, 246.94, 293.66, 369.99], // Gmaj7
        [220.0, 277.18, 329.63, 392.0]   // A7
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
        this.masterGain.gain.value = this.muted ? 0 : 0.30;

        // Master DynamicsCompressorNode to prevent clipping during stacked SFX
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -16;
        this.compressor.knee.value = 20;
        this.compressor.ratio.value = 6;
        this.compressor.attack.value = 0.005;
        this.compressor.release.value = 0.18;

        this.masterGain.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);

        // Warm classic cruiser engine hum (triangle + gentle sine sub)
        this.engineFilter = this.ctx.createBiquadFilter();
        this.engineFilter.type = "lowpass";
        this.engineFilter.frequency.value = 180;
        this.engineFilter.Q.value = 1.5;

        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0;

        this.engineOsc1 = this.ctx.createOscillator();
        this.engineOsc1.type = "triangle";
        this.engineOsc1.frequency.value = 48;

        this.engineOsc2 = this.ctx.createOscillator();
        this.engineOsc2.type = "sawtooth";
        this.engineOsc2.frequency.value = 96;

        // Attenuate sawtooth harmonic slightly so the engine stays mellow and pleasant
        const osc2Gain = this.ctx.createGain();
        osc2Gain.gain.value = 0.32;

        this.engineOsc1.connect(this.engineFilter);
        this.engineOsc2.connect(osc2Gain);
        osc2Gain.connect(this.engineFilter);
        this.engineFilter.connect(this.engineGain);
        this.engineGain.connect(this.masterGain);

        this.engineOsc1.start();
        this.engineOsc2.start();

        // Soft wind / Overdrive intake layer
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
        this.nitroFilter.frequency.value = 520;
        this.nitroFilter.Q.value = 0.75;

        this.nitroGain = this.ctx.createGain();
        this.nitroGain.gain.value = 0;

        noiseSource.connect(this.nitroFilter);
        this.nitroFilter.connect(this.nitroGain);
        this.nitroGain.connect(this.masterGain);
        noiseSource.start();

        // Pre-generate reusable crash & guardrail scrape noise buffers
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

        // Subtle, warm desert road-trip music bus
        this.musicFilter = this.ctx.createBiquadFilter();
        this.musicFilter.type = "lowpass";
        this.musicFilter.frequency.value = 860;
        this.musicFilter.Q.value = 0.9;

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
        this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.30, this.ctx.currentTime, 0.04);
      }
    }

    toggleMute() {
      this.setMuted(!this.muted);
      return this.muted;
    }

    scheduleMusicStep(step, t, stepDur, isBoosting) {
      const bar = Math.floor(step / 16) % 4;
      const inBar = step % 16;

      // Laid-back desert road-trip bass pulse on 1, 5, 8, 11, 15
      if (inBar === 0 || inBar === 4 || inBar === 7 || inBar === 10 || inBar === 14) {
        const bassFreq = this.bassNotes[bar] * (inBar === 14 ? 1.25 : 1);
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(bassFreq, t);
        const peak = isBoosting ? 0.12 : 0.095;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.018);
        g.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 2.6);
        osc.connect(g);
        g.connect(this.musicFilter);
        osc.start(t);
        osc.stop(t + stepDur * 2.75);
      }

      // Gentle warm electric-piano-like 8th-note arpeggio
      if (inBar % 2 === 0) {
        const chord = this.arpChords[bar];
        const arpPattern = [0, 2, 1, 3, 2, 1, 3, 2];
        const noteFreq = chord[arpPattern[(inBar / 2) % 8]];
        const arpOsc = this.ctx.createOscillator();
        const arpGain = this.ctx.createGain();
        arpOsc.type = "sine";
        arpOsc.frequency.setValueAtTime(noteFreq, t);
        const arpPeak = isBoosting ? 0.042 : 0.032;
        arpGain.gain.setValueAtTime(0.001, t);
        arpGain.gain.linearRampToValueAtTime(arpPeak, t + 0.016);
        arpGain.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 1.9);
        arpOsc.connect(arpGain);
        arpGain.connect(this.musicFilter);
        arpOsc.start(t);
        arpOsc.stop(t + stepDur * 2.0);
      }

      // Soft warm kick on beats 1 and 3
      if (inBar === 0 || inBar === 8) {
        const kick = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        kick.type = "sine";
        kick.frequency.setValueAtTime(92, t);
        kick.frequency.exponentialRampToValueAtTime(42, t + 0.11);
        kg.gain.setValueAtTime(0.085, t);
        kg.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        kick.connect(kg);
        kg.connect(this.musicGain);
        kick.start(t);
        kick.stop(t + 0.15);
      }
    }

    updateMusic(now, isPlaying, isBoosting, inTunnel) {
      if (!this.musicGain || !this.musicFilter) return;

      if (!isPlaying || this.muted || this.ctx.state !== "running") {
        this.musicGain.gain.setTargetAtTime(0, now, 0.08);
        this.musicNextTime = 0;
        return;
      }

      // Subtle, warm background groove
      const targetVol = isBoosting ? 0.18 : 0.14;
      const targetCutoff = isBoosting ? 1220 : (inTunnel ? 680 : 880);
      this.musicGain.gain.setTargetAtTime(targetVol, now, 0.14);
      this.musicFilter.frequency.setTargetAtTime(targetCutoff, now, 0.14);
      this.musicFilter.Q.setTargetAtTime(inTunnel ? 2.2 : 0.9, now, 0.14);

      // Chill ~96 BPM road-trip tempo (~102 BPM during Overdrive)
      const bpm = isBoosting ? 102 : 96;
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

      const clamped = Math.max(0, Math.min(1.3, speedRatio));
      const g = Math.max(1, Math.min(5, gear || 1));
      const speedKmh = kmh !== undefined ? kmh : clamped * 155;
      const thresholds = [0, 35, 70, 108, 145, 185];
      const gMin = thresholds[g - 1];
      const gSpan = Math.max(25, thresholds[g] - gMin);
      const gearRpm = Math.max(0.08, Math.min(1.08, (speedKmh - gMin) / gSpan));

      // Pleasant, low-fatigue classic cruiser hum for 45..182 km/h
      const baseFreq = 42 + g * 6.5 + gearRpm * 42 + (isBoosting ? 10 : 0);
      const tunnelOn = !!inTunnel;

      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.055);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.996, now, 0.055);
      this.engineFilter.Q.setTargetAtTime(tunnelOn ? 3.8 : 1.5, now, 0.1);
      this.engineFilter.frequency.setTargetAtTime(
        (175 + gearRpm * 260 + clamped * 165 + (isBoosting ? 170 : 0)) * (tunnelOn ? 1.12 : 1.0),
        now,
        0.07
      );
      this.engineGain.gain.setTargetAtTime((0.065 + clamped * 0.065) * (tunnelOn ? 1.12 : 1.0), now, 0.07);

      // Gentle wind / Overdrive intake rush
      this.nitroFilter.frequency.setTargetAtTime(isBoosting ? 760 + clamped * 220 : 440, now, 0.06);
      this.nitroGain.gain.setTargetAtTime(isBoosting ? 0.085 : 0.012 * clamped, now, 0.06);
    }

    playTireChirp(intensity) {
      if (!this.initialized || !this.ctx || this.muted || !this.scrapeNoiseBuffer) return;
      const now = this.ctx.currentTime;
      const lvl = Math.max(0.25, Math.min(1, intensity || 0.6));

      const noise = this.ctx.createBufferSource();
      noise.buffer = this.scrapeNoiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(1450 + lvl * 350, now);
      bp.frequency.exponentialRampToValueAtTime(1100, now + 0.14);
      bp.Q.value = 6.5;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.07 * lvl, now + 0.02);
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
      [440.0, 554.37, 659.25, 880.0].forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = freq;
        const t = now + idx * 0.055;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.11, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.28);
      });
    }

    playRecordChime() {
      if (!this.initialized || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      [587.33, 739.99, 880.0, 1174.66].forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = freq;
        const t = now + idx * 0.06;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.13, t + 0.015);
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
      const pitchBoost = Math.min(combo, 5) * 44;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(440 + pitchBoost, now);
      osc.frequency.exponentialRampToValueAtTime(680 + pitchBoost * 1.15, now + 0.12);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.016);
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
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(86, now + 0.14);

      gain.gain.setValueAtTime(0.15, now);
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
        bp.frequency.setValueAtTime(2100, now);
        bp.frequency.exponentialRampToValueAtTime(980, now + 0.2);
        bp.Q.value = 3.0;

        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.20, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);

        noise.connect(bp);
        bp.connect(nGain);
        nGain.connect(this.masterGain);
        noise.start(now);
      }

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(155, now);
      osc.frequency.exponentialRampToValueAtTime(72, now + 0.18);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.2);
    }

    playNitroIgnite() {
      if (!this.initialized || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;

      // Smooth warm overdrive swell
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.18);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.13, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.26);

      if (this.scrapeNoiseBuffer) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.scrapeNoiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(680, now);
        filter.frequency.exponentialRampToValueAtTime(1500, now + 0.18);
        filter.Q.value = 1.1;
        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.14, now);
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

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(130, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.42);
      gain.gain.setValueAtTime(0.50, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.48);

      if (this.crashNoiseBuffer) {
        const noise = this.ctx.createBufferSource();
        noise.buffer = this.crashNoiseBuffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(1700, now);
        filter.frequency.exponentialRampToValueAtTime(220, now + 0.42);

        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.34, now);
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
      [293.66, 440.0, 587.33].forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = freq;
        const t = now + idx * 0.06;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.12, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.26);
      });
    }

    playTalkBlip() {
      if (!this.initialized || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      const base = 290 + Math.random() * 85;
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.12, now + 0.035);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.048);
    }
  }

  window.Hyperway.Audio = new SoundEngine();
})();
