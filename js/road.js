(function () {
  window.Hyperway = window.Hyperway || {};
  const Config = window.Hyperway.Config;

  function easeInOut(a, b, pct) {
    return a + (b - a) * (0.5 - Math.cos(pct * Math.PI) * 0.5);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpColor(c1, c2, t) {
    return [
      Math.round(lerp(c1[0], c2[0], t)),
      Math.round(lerp(c1[1], c2[1], t)),
      Math.round(lerp(c1[2], c2[2], t))
    ];
  }

  class RoadManager {
    constructor() {
      this.segments = [];
      this.generatedIndex = 0;
      this.currentY = 0;
      this.currentCurve = 0;
      this.planQueue = [];
      this.reset();
    }

    reset() {
      this.segments = [];
      this.generatedIndex = 0;
      this.currentY = 0;
      this.currentCurve = 0;
      this.planQueue = [];

      // Start with a clean straight launch runway
      this.enqueueSection(36, 0, 0);
      this.enqueueSection(50, 1.4, 240);
      this.enqueueSection(42, 0, -180);

      for (let i = 0; i < Config.RING_SIZE; i++) {
        this.segments.push(this.buildNextSegment());
      }
    }

    enqueueSection(length, targetCurve, targetHillDelta) {
      this.planQueue.push({
        enter: Math.max(10, Math.floor(length * 0.25)),
        hold: Math.max(10, Math.floor(length * 0.5)),
        leave: Math.max(10, Math.floor(length * 0.25)),
        step: 0,
        startCurve: this.currentCurve,
        curve: targetCurve,
        startY: 0,
        hillDelta: targetHillDelta
      });
    }

    scheduleRandomSection() {
      const r = Math.random();
      if (r < 0.22) {
        // Fast straight with optional crest
        const len = 34 + Math.floor(Math.random() * 26);
        const hill = Math.random() < 0.5 ? (Math.random() - 0.5) * 900 : 0;
        this.enqueueSection(len, 0, hill);
      } else if (r < 0.58) {
        // Sweeping single curve
        const dir = Math.random() < 0.5 ? -1 : 1;
        const intensity = 1.1 + Math.random() * 2.2;
        const len = 46 + Math.floor(Math.random() * 32);
        const hill = (Math.random() - 0.45) * 1100;
        this.enqueueSection(len, dir * intensity, hill);
      } else if (r < 0.84) {
        // S-curve combo
        const dir = Math.random() < 0.5 ? -1 : 1;
        const intensity = 1.5 + Math.random() * 1.9;
        this.enqueueSection(36 + Math.floor(Math.random() * 18), dir * intensity, 450);
        this.enqueueSection(36 + Math.floor(Math.random() * 18), -dir * intensity, -450);
      } else {
        // Dramatic rolling hill
        const len = 40 + Math.floor(Math.random() * 22);
        this.enqueueSection(len, (Math.random() - 0.5) * 1.4, 1450);
        this.enqueueSection(len, (Math.random() - 0.5) * 1.2, -1450);
      }
    }

    samplePlannedPoint() {
      while (this.planQueue.length === 0) {
        this.scheduleRandomSection();
      }

      const sec = this.planQueue[0];
      if (sec.step === 0) {
        sec.startCurve = this.currentCurve;
        sec.startY = this.currentY;
      }

      const total = sec.enter + sec.hold + sec.leave;
      let curve = 0;
      let y = sec.startY;

      if (sec.step < sec.enter) {
        const t = sec.step / sec.enter;
        curve = easeInOut(sec.startCurve, sec.curve, t);
        y = easeInOut(sec.startY, sec.startY + sec.hillDelta, (sec.step / total));
      } else if (sec.step < sec.enter + sec.hold) {
        curve = sec.curve;
        y = easeInOut(sec.startY, sec.startY + sec.hillDelta, (sec.step / total));
      } else {
        const t = (sec.step - sec.enter - sec.hold) / sec.leave;
        curve = easeInOut(sec.curve, 0, t);
        y = easeInOut(sec.startY, sec.startY + sec.hillDelta, (sec.step / total));
      }

      sec.step++;
      if (sec.step >= total) {
        this.planQueue.shift();
      }

      // Gently re-center road elevation so it never drifts absurdly far
      if (this.planQueue.length === 0) {
        y *= 0.92;
      }

      this.currentCurve = curve;
      this.currentY = y;
      return { curve, y };
    }

    createPropsForSegment(idx, curve) {
      const props = [];

      // Overhead highway gantries every 42 segments
      if (idx > 12 && idx % 42 === 0) {
        props.push({ type: "gantry", side: 0, offset: 0 });
      }

      // Streetlamps alternating sides every 5 segments
      if (idx % 5 === 0) {
        props.push({ type: "lamp", side: -1, offset: -1.16 });
        props.push({ type: "lamp", side: 1, offset: 1.16 });
      }

      // Curve warning chevrons on sharper bends
      if (Math.abs(curve) > 1.35 && idx % 3 === 0) {
        const outerSide = curve > 0 ? -1 : 1;
        props.push({ type: "chevron", side: outerSide, offset: outerSide * 1.14, dir: curve > 0 ? 1 : -1 });
      }

      // Stylized roadside palms/pylons for strong speed parallax
      if (idx % 4 === 1) {
        const dist = 1.48 + ((idx * 17) % 10) * 0.08;
        props.push({ type: "tree", side: -1, offset: -dist });
        props.push({ type: "tree", side: 1, offset: dist + 0.08 });
      }

      // Distant glowing billboards occasionally
      if (idx > 18 && idx % 29 === 0) {
        const side = (idx % 58 === 0) ? -1 : 1;
        props.push({ type: "billboard", side, offset: side * 1.56 });
      }

      return props;
    }

    buildNextSegment() {
      const idx = this.generatedIndex++;
      const z1 = idx * Config.SEGMENT_LENGTH;
      const z2 = z1 + Config.SEGMENT_LENGTH;
      const y1 = this.currentY;
      const next = this.samplePlannedPoint();

      return {
        index: idx,
        z1,
        z2,
        y1,
        y2: next.y,
        curve: next.curve,
        light: Math.floor(idx / 2) % 2 === 0,
        props: this.createPropsForSegment(idx, next.curve),
        cars: [],
        p1: null,
        p2: null,
        clip: 0
      };
    }

    ensureAhead(cameraZ) {
      const neededIndex = Math.floor(cameraZ / Config.SEGMENT_LENGTH) + Config.DRAW_DISTANCE + 25;
      while (this.generatedIndex <= neededIndex) {
        const nextSeg = this.buildNextSegment();
        const slot = nextSeg.index % Config.RING_SIZE;
        this.segments[slot] = nextSeg;
      }
    }

    getSegmentByIndex(index) {
      if (index < 0) index = 0;
      const slot = index % Config.RING_SIZE;
      const seg = this.segments[slot];
      return seg && seg.index === index ? seg : null;
    }

    getSegmentByZ(z) {
      const idx = Math.floor(Math.max(0, z) / Config.SEGMENT_LENGTH);
      return this.getSegmentByIndex(idx) || this.segments[0];
    }

    sampleY(z) {
      const seg = this.getSegmentByZ(z);
      if (!seg) return 0;
      const pct = Math.max(0, Math.min(1, (z - seg.z1) / Config.SEGMENT_LENGTH));
      return lerp(seg.y1, seg.y2, pct);
    }

    getAtmosphere(distanceKm) {
      const list = Config.ATMOSPHERES;
      const cycle = (distanceKm / Config.ATMOSPHERE_CYCLE_KM) % list.length;
      const i0 = Math.floor(cycle);
      const i1 = (i0 + 1) % list.length;
      const rawT = cycle - i0;
      // Hold each mood cleanly for ~68% of the window, smoothly crossfade in the last 32%
      const t = rawT < 0.68 ? 0 : (rawT - 0.68) / 0.32;
      const st = 0.5 - Math.cos(t * Math.PI) * 0.5;
      const a = list[i0];
      const b = list[i1];

      return {
        name: st < 0.5 ? a.name : b.name,
        skyTop: lerpColor(a.skyTop, b.skyTop, st),
        skyMid: lerpColor(a.skyMid, b.skyMid, st),
        skyHorizon: lerpColor(a.skyHorizon, b.skyHorizon, st),
        sunColor: lerpColor(a.sunColor, b.sunColor, st),
        sunGlow: lerpColor(a.sunGlow, b.sunGlow, st),
        sunY: lerp(a.sunY, b.sunY, st),
        sunSize: lerp(a.sunSize, b.sunSize, st),
        stars: lerp(a.stars, b.stars, st),
        mountainFar: lerpColor(a.mountainFar, b.mountainFar, st),
        mountainNear: lerpColor(a.mountainNear, b.mountainNear, st),
        cityColor: lerpColor(a.cityColor, b.cityColor, st),
        cityWindow: lerpColor(a.cityWindow, b.cityWindow, st),
        fog: lerpColor(a.fog, b.fog, st),
        roadLight: lerpColor(a.roadLight, b.roadLight, st),
        roadDark: lerpColor(a.roadDark, b.roadDark, st),
        grassLight: lerpColor(a.grassLight, b.grassLight, st),
        grassDark: lerpColor(a.grassDark, b.grassDark, st),
        rumbleLight: lerpColor(a.rumbleLight, b.rumbleLight, st),
        rumbleDark: lerpColor(a.rumbleDark, b.rumbleDark, st),
        laneLine: lerpColor(a.laneLine, b.laneLine, st),
        lampLight: lerp(a.lampLight, b.lampLight, st),
        headlightAlpha: lerp(a.headlightAlpha, b.headlightAlpha, st)
      };
    }
  }

  window.Hyperway.Road = RoadManager;
})();
