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
      this._atmoCache = null;
      this._atmoCacheKey = "";
      this.reset();
    }

    reset() {
      this.segments = [];
      this.generatedIndex = 0;
      this.plannedSegments = 0;
      this.nextTunnelAt = 96;
      this.currentY = 0;
      this.currentCurve = 0;
      this.planQueue = [];
      this._atmoCache = null;
      this._atmoCacheKey = "";

      // Start with a clean straight launch runway
      this.enqueueSection(36, 0, 0, false);
      this.enqueueSection(50, 1.4, 240, false);
      this.enqueueSection(42, 0, -180, false);

      for (let i = 0; i < Config.RING_SIZE; i++) {
        this.segments.push(this.buildNextSegment());
      }
    }

    enqueueSection(length, targetCurve, targetHillDelta, isTunnel) {
      const enter = Math.max(10, Math.floor(length * 0.25));
      const hold = Math.max(10, Math.floor(length * 0.5));
      const leave = Math.max(10, Math.floor(length * 0.25));
      this.plannedSegments += enter + hold + leave;
      this.planQueue.push({
        enter,
        hold,
        leave,
        step: 0,
        startCurve: this.currentCurve,
        curve: targetCurve,
        startY: 0,
        hillDelta: targetHillDelta,
        isTunnel: !!isTunnel
      });
    }

    scheduleRandomSection() {
      // Smoothly bias future elevation deltas toward 0 so the road never drifts off or steps abruptly
      const returnBias = Math.max(-900, Math.min(900, -this.currentY * 0.45));

      // Periodically schedule a dramatic Highway Tunnel (30-36 segments, straight or gentle curve)
      if (this.plannedSegments >= this.nextTunnelAt) {
        const len = 30 + Math.floor(Math.random() * 7);
        const gentleCurve = (Math.random() < 0.45) ? 0 : (Math.random() - 0.5) * 1.1;
        this.enqueueSection(len, gentleCurve, returnBias * 0.35, true);
        this.nextTunnelAt = this.plannedSegments + 180 + Math.floor(Math.random() * 61);
        return;
      }

      const r = Math.random();
      if (r < 0.22) {
        // Fast straight with optional crest
        const len = 34 + Math.floor(Math.random() * 26);
        const hill = (Math.random() < 0.5 ? (Math.random() - 0.5) * 900 : 0) + returnBias;
        this.enqueueSection(len, 0, hill, false);
      } else if (r < 0.58) {
        // Sweeping single curve
        const dir = Math.random() < 0.5 ? -1 : 1;
        const intensity = 1.1 + Math.random() * 2.2;
        const len = 46 + Math.floor(Math.random() * 32);
        const hill = (Math.random() - 0.45) * 1100 + returnBias;
        this.enqueueSection(len, dir * intensity, hill, false);
      } else if (r < 0.84) {
        // S-curve combo
        const dir = Math.random() < 0.5 ? -1 : 1;
        const intensity = 1.5 + Math.random() * 1.9;
        this.enqueueSection(36 + Math.floor(Math.random() * 18), dir * intensity, 450 + returnBias * 0.5, false);
        this.enqueueSection(36 + Math.floor(Math.random() * 18), -dir * intensity, -450 + returnBias * 0.5, false);
      } else {
        // Dramatic rolling hill
        const len = 40 + Math.floor(Math.random() * 22);
        this.enqueueSection(len, (Math.random() - 0.5) * 1.4, 1450 + returnBias * 0.5, false);
        this.enqueueSection(len, (Math.random() - 0.5) * 1.2, -1450 + returnBias * 0.5, false);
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

      const isTunnel = !!sec.isTunnel;
      sec.step++;
      if (sec.step >= total) {
        this.planQueue.shift();
      }

      this.currentCurve = curve;
      this.currentY = y;
      return { curve, y, isTunnel };
    }

    createPropsForSegment(idx, curve, isTunnel) {
      const props = [];

      // Skip outdoor roadside props inside canyon rock-cut tunnels
      if (isTunnel) return props;

      // Overhead steel highway trusses with Arizona / Route 66 signage every 48 segments
      if (idx > 14 && idx % 48 === 0) {
        props.push({ type: "gantry", side: 0, offset: 0 });
      }

      // Weathered wooden roadside utility poles along right shoulder every 7 segments
      if (idx % 7 === 0) {
        props.push({ type: "pole", side: 1, offset: 1.36 });
      }

      // Highway mile markers on left shoulder every 11 segments
      if (idx % 11 === 3) {
        props.push({ type: "milepost", side: -1, offset: -1.24 });
      }

      // Curve warning chevrons on sharper bends
      if (Math.abs(curve) > 1.35 && idx % 3 === 0) {
        const outerSide = curve > 0 ? -1 : 1;
        props.push({ type: "chevron", side: outerSide, offset: outerSide * 1.15, dir: curve > 0 ? 1 : -1 });
      }

      // Authentic Arizona Saguaro cacti at varied desert distances
      if (idx % 5 === 1) {
        const distL = 1.54 + ((idx * 17) % 11) * 0.10;
        props.push({ type: "cactus", side: -1, offset: -distL, variant: idx % 3 });
      }
      if (idx % 6 === 4) {
        const distR = 1.62 + ((idx * 23) % 10) * 0.11;
        props.push({ type: "cactus", side: 1, offset: distR, variant: (idx + 1) % 3 });
      }

      // Desert sagebrush & red sandstone boulders for grounded roadside parallax
      if (idx % 3 === 0) {
        const side = (idx % 6 === 0) ? -1 : 1;
        const dist = 1.32 + ((idx * 13) % 9) * 0.09;
        props.push({ type: (idx % 9 === 0) ? "rock" : "scrub", side, offset: side * dist, variant: idx % 3 });
      }

      // Realistic Arizona / Route 66 highway signs (4 variants)
      if (idx > 16 && idx % 26 === 0) {
        const side = (idx % 52 === 0) ? -1 : 1;
        const variant = Math.floor(idx / 26) % 4;
        props.push({ type: "sign", side, offset: side * 1.38, variant });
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
        isTunnel: next.isTunnel,
        light: Math.floor(idx / 2) % 2 === 0,
        props: this.createPropsForSegment(idx, next.curve, next.isTunnel),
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
      if (z < 0) return null;
      const idx = Math.floor(z / Config.SEGMENT_LENGTH);
      return this.getSegmentByIndex(idx);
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

      const qSt = Math.round(st * 256);
      const cacheKey = `${i0}:${qSt}`;
      if (this._atmoCache && this._atmoCacheKey === cacheKey) {
        return this._atmoCache;
      }

      const a = list[i0];
      const b = list[i1];

      const atmo = {
        name: st < 0.5 ? a.name : b.name,
        skyTop: lerpColor(a.skyTop, b.skyTop, st),
        skyMid: lerpColor(a.skyMid, b.skyMid, st),
        skyHorizon: lerpColor(a.skyHorizon, b.skyHorizon, st),
        sunColor: lerpColor(a.sunColor, b.sunColor, st),
        sunGlow: lerpColor(a.sunGlow, b.sunGlow, st),
        sunY: lerp(a.sunY, b.sunY, st),
        sunSize: lerp(a.sunSize, b.sunSize, st),
        stars: lerp(a.stars, b.stars, st),
        cloudAlpha: lerp(a.cloudAlpha, b.cloudAlpha, st),
        mountainFar: lerpColor(a.mountainFar, b.mountainFar, st),
        mountainNear: lerpColor(a.mountainNear, b.mountainNear, st),
        mesaColor: lerpColor(a.mesaColor, b.mesaColor, st),
        mesaHighlight: lerpColor(a.mesaHighlight, b.mesaHighlight, st),
        fog: lerpColor(a.fog, b.fog, st),
        roadLight: lerpColor(a.roadLight, b.roadLight, st),
        roadDark: lerpColor(a.roadDark, b.roadDark, st),
        grassLight: lerpColor(a.grassLight, b.grassLight, st),
        grassDark: lerpColor(a.grassDark, b.grassDark, st),
        rumbleLight: lerpColor(a.rumbleLight, b.rumbleLight, st),
        rumbleDark: lerpColor(a.rumbleDark, b.rumbleDark, st),
        laneLine: lerpColor(a.laneLine, b.laneLine, st),
        centerLine: lerpColor(a.centerLine, b.centerLine, st),
        lampLight: lerp(a.lampLight, b.lampLight, st),
        headlightAlpha: lerp(a.headlightAlpha, b.headlightAlpha, st)
      };

      this._atmoCache = atmo;
      this._atmoCacheKey = cacheKey;
      return atmo;
    }
  }

  window.Hyperway.Road = RoadManager;
})();
