(function () {
  window.Hyperway = window.Hyperway || {};
  const Config = window.Hyperway.Config;

  function rgb(c, a) {
    if (a === undefined) return `rgb(${c[0]},${c[1]},${c[2]})`;
    return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  }

  function mix(c1, c2, t) {
    return [
      Math.round(c1[0] + (c2[0] - c1[0]) * t),
      Math.round(c1[1] + (c2[1] - c1[1]) * t),
      Math.round(c1[2] + (c2[2] - c1[2]) * t)
    ];
  }

  const hexRgbCache = Object.create(null);
  function hexToRgb(hex) {
    let cached = hexRgbCache[hex];
    if (cached) return cached;
    const clean = hex.charAt(0) === "#" ? hex.slice(1) : hex;
    const num = parseInt(clean, 16);
    cached = [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    hexRgbCache[hex] = cached;
    return cached;
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.dpr = 1;

      this.skyOffset = 0;
      this.hillOffset = 0;
      this.mesaOffset = 0;

      // Smooth dynamic camera & suspension state
      this.smoothPitch = 0;
      this.smoothRoll = 0;
      this.suspOffset = 0;
      this.tunnelFade = 0;
      this.draftCarScreen = null;

      // Subtle dusk stars (only faintly visible during sunset)
      this.stars = [];
      for (let i = 0; i < 64; i++) {
        this.stars.push({
          x: ((i * 73.17) % 100) / 100,
          y: ((i * 29.41) % 42) / 100,
          r: 0.7 + (i % 4) * 0.35
        });
      }

      // Deterministic wispy desert clouds
      this.clouds = [];
      for (let i = 0; i < 10; i++) {
        this.clouds.push({
          x: (i * 0.115 + 0.03) % 1,
          y: 0.08 + ((i * 37) % 24) * 0.01,
          w: 0.11 + (i % 4) * 0.045,
          h: 0.014 + (i % 3) * 0.007,
          alpha: 0.45 + (i % 4) * 0.14
        });
      }

      // Iconic Arizona Monument Valley mesas, buttes & spires (repeating 1600px tile)
      this.mesas = [
        { x: 40,  w: 220, h: 98,  topW: 0.62, kind: "mesa" },
        { x: 295, w: 72,  h: 118, topW: 0.28, kind: "mitten" },
        { x: 420, w: 175, h: 74,  topW: 0.68, kind: "mesa" },
        { x: 650, w: 280, h: 128, topW: 0.56, kind: "stepped" },
        { x: 980, w: 68,  h: 106, topW: 0.24, kind: "spire" },
        { x: 1090, w: 195, h: 86, topW: 0.64, kind: "mesa" },
        { x: 1345, w: 215, h: 112, topW: 0.52, kind: "stepped" }
      ];

      // Subtle outer-edge wind streaks (only visible above ~155 km/h / Overdrive, zero spinning)
      this.windLines = [];
      for (let i = 0; i < 16; i++) {
        const angle = (i / 16) * Math.PI * 2 + ((i * 29) % 7) * 0.02;
        this.windLines.push({
          cos: Math.cos(angle),
          sin: Math.sin(angle),
          phase: (i * 0.37) % 1,
          speed: 1.9 + (i % 5) * 0.24,
          len: 0.12 + (i % 4) * 0.025
        });
      }

      // Reusable offscreen caches (keeps mobile locked at 60 FPS)
      this.starCanvas = document.createElement("canvas");
      this.mesaCanvas = document.createElement("canvas");
      this.mesaCanvas.width = 1600;
      this.mesaCanvas.height = 220;
      this.mesaCacheKey = "";

      this.lastPlayerScreen = { x: this.width * 0.5, y: this.height * 0.89, w: 168, h: 76 };

      this.resize();
    }

    resetCamera() {
      this.smoothPitch = 0;
      this.smoothRoll = 0;
      this.suspOffset = 0;
      this.tunnelFade = 0;
      this.draftCarScreen = null;
    }

    rebuildStarCache() {
      const w = Math.max(1, Math.ceil(this.width));
      const h = Math.max(1, Math.ceil(this.height * 0.52));
      this.starCanvas.width = w;
      this.starCanvas.height = h;
      const sctx = this.starCanvas.getContext("2d");
      sctx.clearRect(0, 0, w, h);
      for (const s of this.stars) {
        sctx.fillStyle = `rgba(255,248,236,${(0.45 + (s.r / 2.2) * 0.45).toFixed(2)})`;
        sctx.beginPath();
        sctx.arc(s.x * w, s.y * this.height, s.r, 0, Math.PI * 2);
        sctx.fill();
      }
    }

    ensureMesaCache(atmo) {
      const key = `${atmo.mesaColor[0]},${atmo.mesaColor[1]},${atmo.mesaColor[2]}|${atmo.mesaHighlight[0]},${atmo.mesaHighlight[1]},${atmo.mesaHighlight[2]}`;
      if (this.mesaCacheKey === key) return;
      this.mesaCacheKey = key;

      const mctx = this.mesaCanvas.getContext("2d");
      const cw = this.mesaCanvas.width;
      const ch = this.mesaCanvas.height;
      mctx.clearRect(0, 0, cw, ch);

      const baseLine = ch - 24;
      const baseFill = rgb(atmo.mesaColor);
      const hiFill = rgb(atmo.mesaHighlight, 0.58);
      const talusFill = rgb(mix(atmo.mesaColor, atmo.mesaHighlight, 0.22));

      for (const m of this.mesas) {
        const cx = m.x + m.w * 0.5;
        const topY = baseLine - m.h;
        const halfBase = m.w * 0.5;
        const halfTop = m.w * m.topW * 0.5;
        const talusY = baseLine - m.h * 0.34;

        // Broad talus apron at mesa foot
        mctx.fillStyle = talusFill;
        mctx.beginPath();
        mctx.moveTo(cx - halfBase * 1.18, ch);
        mctx.lineTo(cx - halfBase * 0.82, talusY);
        mctx.lineTo(cx + halfBase * 0.82, talusY);
        mctx.lineTo(cx + halfBase * 1.18, ch);
        mctx.closePath();
        mctx.fill();

        // Main mesa / butte cliff silhouette
        mctx.fillStyle = baseFill;
        mctx.beginPath();
        mctx.moveTo(cx - halfBase, ch);
        mctx.lineTo(cx - halfBase * 0.72, talusY);
        if (m.kind === "stepped") {
          const stepY = baseLine - m.h * 0.68;
          mctx.lineTo(cx - halfTop * 1.24, stepY);
          mctx.lineTo(cx - halfTop * 1.12, stepY);
          mctx.lineTo(cx - halfTop, topY);
          mctx.lineTo(cx + halfTop, topY);
          mctx.lineTo(cx + halfTop * 1.14, stepY);
          mctx.lineTo(cx + halfTop * 1.28, stepY);
        } else if (m.kind === "mitten") {
          // Iconic Monument Valley "mitten" thumb spire on right
          mctx.lineTo(cx - halfTop, topY);
          mctx.lineTo(cx + halfTop * 0.55, topY);
          mctx.lineTo(cx + halfTop * 0.68, baseLine - m.h * 0.52);
          mctx.lineTo(cx + halfTop * 1.05, baseLine - m.h * 0.74);
          mctx.lineTo(cx + halfTop * 1.38, baseLine - m.h * 0.72);
          mctx.lineTo(cx + halfTop * 1.44, talusY);
        } else {
          mctx.lineTo(cx - halfTop, topY);
          mctx.lineTo(cx + halfTop, topY);
        }
        mctx.lineTo(cx + halfBase * 0.72, talusY);
        mctx.lineTo(cx + halfBase, ch);
        mctx.closePath();
        mctx.fill();

        // Warm sunlit rim/cliff facet on right-facing slope
        mctx.fillStyle = hiFill;
        mctx.beginPath();
        mctx.moveTo(cx + halfTop * 0.25, topY);
        mctx.lineTo(cx + halfTop, topY);
        mctx.lineTo(cx + halfBase * 0.72, talusY);
        mctx.lineTo(cx + halfBase * 0.28, talusY);
        mctx.closePath();
        mctx.fill();
      }
    }

    resize() {
      const isCompact = window.innerWidth < 900 || (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
      this.dpr = Math.min(window.devicePixelRatio || 1, isCompact ? 1.5 : 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.rebuildStarCache();
    }

    project(worldX, worldY, worldZ, camX, camY, camZ, camD, pitchPx) {
      const dz = worldZ - camZ;
      if (dz <= 1) return null;
      const scale = camD / dz;
      const halfW = this.width * 0.5;
      const halfH = this.height * 0.5;
      return {
        x: halfW + scale * (worldX - camX) * halfH,
        y: halfH + pitchPx - scale * (worldY - camY) * halfH,
        w: scale * Config.ROAD_HALF_WIDTH * halfH,
        scale
      };
    }

    drawQuad(x1, y1, w1, x2, y2, w2, color) {
      const ctx = this.ctx;
      const yBottom = y1 + 0.8;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x1 - w1, yBottom);
      ctx.lineTo(x1 + w1, yBottom);
      ctx.lineTo(x2 + w2, y2);
      ctx.lineTo(x2 - w2, y2);
      ctx.closePath();
      ctx.fill();
    }

    drawSkyAndBackdrop(atmo, baseCurve, speedRatio, time, dt, horizonY, pitchPx, pad) {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;

      // Frame-rate independent parallax scrolling (freezes automatically when dt === 0)
      const scroll = baseCurve * speedRatio * 34 * (dt || 0);
      this.skyOffset = (this.skyOffset + scroll * 0.55 + W * 4) % W;
      this.hillOffset = (this.hillOffset + scroll * 1.45 + 1600 * 4) % 1600;
      this.mesaOffset = (this.mesaOffset + scroll * 2.55 + 1600 * 4) % 1600;

      // Natural Arizona sky gradient
      const skyGrad = ctx.createLinearGradient(0, -pad, 0, horizonY + 34);
      skyGrad.addColorStop(0, rgb(atmo.skyTop));
      skyGrad.addColorStop(0.56, rgb(atmo.skyMid));
      skyGrad.addColorStop(1, rgb(atmo.skyHorizon));
      ctx.fillStyle = skyGrad;
      ctx.fillRect(-pad, -pad, W + pad * 2, horizonY + 46 + pad);

      // Faint dusk stars during sunset
      if (atmo.stars > 0.02) {
        const starShift = ((this.skyOffset * 0.25) % W + W) % W;
        const starY = Math.min(0, pitchPx * 0.35 - 24);
        ctx.save();
        ctx.globalAlpha = Math.min(0.65, atmo.stars);
        ctx.drawImage(this.starCanvas, -starShift, starY);
        ctx.drawImage(this.starCanvas, W - starShift, starY);
        ctx.restore();
      }

      // Natural glowing desert sun
      const sunX = W * 0.54 + Math.sin(this.skyOffset * 0.0018) * W * 0.04;
      const sunY = H * atmo.sunY + pitchPx * 0.62;
      const sunR = atmo.sunSize * Math.min(1.15, Math.max(0.75, H / 768));

      const glowGrad = ctx.createRadialGradient(sunX, sunY, sunR * 0.25, sunX, sunY, sunR * 4.2);
      glowGrad.addColorStop(0, rgb(atmo.sunGlow, 0.52));
      glowGrad.addColorStop(0.45, rgb(atmo.sunGlow, 0.16));
      glowGrad.addColorStop(1, rgb(atmo.sunGlow, 0));
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR * 4.2, 0, Math.PI * 2);
      ctx.fill();

      const discGrad = ctx.createRadialGradient(sunX, sunY, 1, sunX, sunY, sunR);
      discGrad.addColorStop(0, "#fffef8");
      discGrad.addColorStop(0.65, rgb(atmo.sunColor));
      discGrad.addColorStop(1, rgb(atmo.sunGlow, 0.92));
      ctx.fillStyle = discGrad;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
      ctx.fill();

      // Subtle wispy desert clouds
      if (atmo.cloudAlpha > 0.04) {
        const cloudCol = mix([255, 252, 246], atmo.skyHorizon, 0.32);
        const drift = (this.skyOffset * 0.4 + time * 3.5) % W;
        for (let i = 0; i < this.clouds.length; i++) {
          const cl = this.clouds[i];
          const cx = ((cl.x * W - drift) % (W + 260) + (W + 260)) % (W + 260) - 130;
          const cy = cl.y * H + pitchPx * 0.42;
          const cw = cl.w * W;
          const ch = cl.h * H;
          ctx.fillStyle = rgb(cloudCol, (atmo.cloudAlpha * cl.alpha).toFixed(2));
          ctx.beginPath();
          ctx.ellipse(cx, cy, cw * 0.55, ch, 0, 0, Math.PI * 2);
          ctx.ellipse(cx - cw * 0.28, cy + ch * 0.2, cw * 0.36, ch * 0.72, 0, 0, Math.PI * 2);
          ctx.ellipse(cx + cw * 0.30, cy + ch * 0.16, cw * 0.38, ch * 0.68, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Far desert mountain ridge
      this.drawMountainLayer(horizonY + 8, 78, atmo.mountainFar, this.hillOffset * 0.48, 0.0038, 0.4, pad);
      // Near red-rock canyon ridge
      this.drawMountainLayer(horizonY + 13, 46, atmo.mountainNear, this.hillOffset, 0.0068, 1.9, pad);

      // Cached Monument Valley mesas & buttes
      this.ensureMesaCache(atmo);
      const tileW = this.mesaCanvas.width;
      const startX = -((this.mesaOffset % tileW) + tileW) % tileW;
      const mesaTopY = horizonY + 11 - (this.mesaCanvas.height - 24);
      for (let bx = startX - tileW; bx < W + pad; bx += tileW) {
        if (bx + tileW < -pad) continue;
        ctx.drawImage(this.mesaCanvas, bx, mesaTopY);
      }

      // Desert sand ground base fill starting cleanly at horizonY
      ctx.fillStyle = rgb(atmo.grassDark);
      ctx.fillRect(-pad, horizonY - 1, W + pad * 2, H - horizonY + pad + 4);

      // Warm atmospheric desert heat-haze band
      const haze = ctx.createLinearGradient(0, horizonY - 26, 0, horizonY + 42);
      haze.addColorStop(0, rgb(atmo.fog, 0));
      haze.addColorStop(0.55, rgb(atmo.fog, 0.42));
      haze.addColorStop(1, rgb(atmo.fog, 0));
      ctx.fillStyle = haze;
      ctx.fillRect(-pad, horizonY - 26, W + pad * 2, 68);
    }

    drawMountainLayer(baseY, amp, color, offset, freq, phase, pad) {
      const ctx = this.ctx;
      const W = this.width;
      const mPad = pad + 12;
      ctx.fillStyle = rgb(color);
      ctx.beginPath();
      ctx.moveTo(-mPad, baseY + 80);
      const step = 30;
      for (let x = -mPad; x <= W + mPad + step; x += step) {
        const wx = x + offset;
        const raw =
          Math.abs(Math.sin(wx * freq + phase)) * 0.62 +
          Math.abs(Math.cos(wx * freq * 1.95 - phase)) * 0.38;
        // Gently flatten peaks for authentic Southwestern desert ridges
        const h = Math.min(0.84, raw) * amp;
        ctx.lineTo(x, baseY - h);
      }
      ctx.lineTo(W + mPad, baseY + 80);
      ctx.closePath();
      ctx.fill();
    }

    drawGuardrailSegment(seg, p1, p2, atmo, fogFactor) {
      const ctx = this.ctx;
      const halfH = this.height * 0.5;
      const u1 = p1.scale * halfH;
      const u2 = p2.scale * halfH;
      if (u1 * 90 < 1.2) return;

      const edgeMul = 1.15;
      const railTop1 = 80 * u1;
      const railBot1 = 42 * u1;
      const railTop2 = 80 * u2;
      const railBot2 = 42 * u2;

      // Weathered wooden/steel highway posts & galvanized W-beam steel rail
      const postCol = rgb(mix(atmo.fog, seg.light ? [104, 82, 64] : [86, 68, 52], fogFactor));
      const railCol = rgb(mix(atmo.fog, seg.light ? [176, 174, 168] : [152, 150, 144], fogFactor));
      const bevelCol = rgb(mix(atmo.fog, [232, 228, 218], fogFactor), 0.78);
      const creaseCol = rgb(mix(atmo.fog, [98, 96, 92], fogFactor), 0.55);

      if (seg.index % 2 === 0) {
        const postH = 88 * u1;
        const postW = Math.max(1.2, 20 * u1);
        ctx.fillStyle = postCol;
        const lx = p1.x - p1.w * edgeMul;
        const rx = p1.x + p1.w * edgeMul;
        ctx.fillRect(lx - postW * 0.5, p1.y - postH, postW, postH);
        ctx.fillRect(rx - postW * 0.5, p1.y - postH, postW, postH);
      }

      const lx1 = p1.x - p1.w * edgeMul;
      const lx2 = p2.x - p2.w * edgeMul;
      const rx1 = p1.x + p1.w * edgeMul;
      const rx2 = p2.x + p2.w * edgeMul;

      // Galvanized steel W-beam
      ctx.fillStyle = railCol;
      ctx.beginPath();
      ctx.moveTo(lx1, p1.y - railTop1);
      ctx.lineTo(lx2, p2.y - railTop2);
      ctx.lineTo(lx2, p2.y - railBot2);
      ctx.lineTo(lx1, p1.y - railBot1);
      ctx.closePath();
      ctx.moveTo(rx1, p1.y - railTop1);
      ctx.lineTo(rx2, p2.y - railTop2);
      ctx.lineTo(rx2, p2.y - railBot2);
      ctx.lineTo(rx1, p1.y - railBot1);
      ctx.closePath();
      ctx.fill();

      // Upper sunlit steel bevel
      const bev1 = 9 * u1;
      const bev2 = 9 * u2;
      ctx.fillStyle = bevelCol;
      ctx.beginPath();
      ctx.moveTo(lx1, p1.y - railTop1);
      ctx.lineTo(lx2, p2.y - railTop2);
      ctx.lineTo(lx2, p2.y - railTop2 + bev2);
      ctx.lineTo(lx1, p1.y - railTop1 + bev1);
      ctx.closePath();
      ctx.moveTo(rx1, p1.y - railTop1);
      ctx.lineTo(rx2, p2.y - railTop2);
      ctx.lineTo(rx2, p2.y - railTop2 + bev2);
      ctx.lineTo(rx1, p1.y - railTop1 + bev1);
      ctx.closePath();
      ctx.fill();

      // Center W-beam shadow groove
      const mid1 = 61 * u1;
      const mid2 = 61 * u2;
      const gr1 = Math.max(0.8, 6 * u1);
      const gr2 = Math.max(0.6, 6 * u2);
      ctx.fillStyle = creaseCol;
      ctx.beginPath();
      ctx.moveTo(lx1, p1.y - mid1 - gr1 * 0.5);
      ctx.lineTo(lx2, p2.y - mid2 - gr2 * 0.5);
      ctx.lineTo(lx2, p2.y - mid2 + gr2 * 0.5);
      ctx.lineTo(lx1, p1.y - mid1 + gr1 * 0.5);
      ctx.closePath();
      ctx.moveTo(rx1, p1.y - mid1 - gr1 * 0.5);
      ctx.lineTo(rx2, p2.y - mid2 - gr2 * 0.5);
      ctx.lineTo(rx2, p2.y - mid2 + gr2 * 0.5);
      ctx.lineTo(rx1, p1.y - mid1 + gr1 * 0.5);
      ctx.closePath();
      ctx.fill();

      // Subtle warm amber highway reflector tabs every 4 segments
      if (seg.index % 4 === 0 && u1 * 18 > 0.7) {
        const tabW = Math.max(1.5, 16 * u1);
        const tabH = Math.max(1.2, 12 * u1);
        ctx.fillStyle = rgb(mix(atmo.fog, [246, 178, 52], fogFactor), 0.92);
        ctx.fillRect(lx1 - tabW * 0.5, p1.y - railTop1 - tabH * 0.9, tabW, tabH);
        ctx.fillRect(rx1 - tabW * 0.5, p1.y - railTop1 - tabH * 0.9, tabW, tabH);
      }
    }

    drawTunnelSegment(seg, p1, p2, atmo, fogFactor, isPortal) {
      const ctx = this.ctx;
      const halfH = this.height * 0.5;
      const u1 = p1.scale * halfH;
      const u2 = p2.scale * halfH;
      if (u1 * 100 < 0.8) return;

      const innerMul = 1.15;
      const outerMul = 2.75;
      const wallH1 = 1020 * u1;
      const wallH2 = 1020 * u2;
      const archH1 = 1220 * u1;
      const archH2 = 1220 * u2;
      const ceilTop1 = 1720 * u1;
      const ceilTop2 = 1720 * u2;

      const lx1 = p1.x - p1.w * innerMul;
      const lx2 = p2.x - p2.w * innerMul;
      const rx1 = p1.x + p1.w * innerMul;
      const rx2 = p2.x + p2.w * innerMul;

      const olx1 = p1.x - p1.w * outerMul;
      const olx2 = p2.x - p2.w * outerMul;
      const orx1 = p1.x + p1.w * outerMul;
      const orx2 = p2.x + p2.w * outerMul;

      const cLx1 = p1.x - p1.w * 0.76;
      const cLx2 = p2.x - p2.w * 0.76;
      const cRx1 = p1.x + p1.w * 0.76;
      const cRx2 = p2.x + p2.w * 0.76;

      const fogMix = Math.min(1, fogFactor * 1.15);
      // Red-ochre Arizona canyon rock exterior & concrete/rock interior
      const rockRgb = seg.light ? [116, 64, 46] : [100, 54, 40];
      const wallRgb = seg.light ? [64, 56, 51] : [54, 47, 43];
      const ceilRgb = seg.light ? [38, 34, 32] : [30, 27, 26];

      // Outer canyon rock mass (left, right, and upper rock overhang)
      ctx.fillStyle = rgb(mix(atmo.fog, rockRgb, fogMix));
      ctx.beginPath();
      ctx.moveTo(olx1, p1.y + 1);
      ctx.lineTo(lx1, p1.y + 1);
      ctx.lineTo(lx1, p1.y - wallH1);
      ctx.lineTo(cLx1, p1.y - archH1);
      ctx.lineTo(cLx2, p2.y - archH2);
      ctx.lineTo(lx2, p2.y - wallH2);
      ctx.lineTo(lx2, p2.y);
      ctx.lineTo(olx2, p2.y);
      ctx.closePath();

      ctx.moveTo(rx1, p1.y + 1);
      ctx.lineTo(orx1, p1.y + 1);
      ctx.lineTo(orx2, p2.y);
      ctx.lineTo(rx2, p2.y);
      ctx.lineTo(rx2, p2.y - wallH2);
      ctx.lineTo(cRx2, p2.y - archH2);
      ctx.lineTo(cRx1, p1.y - archH1);
      ctx.lineTo(rx1, p1.y - wallH1);
      ctx.closePath();

      ctx.moveTo(olx1, p1.y - wallH1);
      ctx.lineTo(olx1, p1.y - ceilTop1);
      ctx.lineTo(orx1, p1.y - ceilTop1);
      ctx.lineTo(orx1, p1.y - wallH1);
      ctx.lineTo(rx1, p1.y - wallH1);
      ctx.lineTo(cRx1, p1.y - archH1);
      ctx.lineTo(cLx1, p1.y - archH1);
      ctx.lineTo(lx1, p1.y - wallH1);
      ctx.closePath();
      ctx.fill();

      // Inner concrete/rock tunnel walls
      ctx.fillStyle = rgb(mix(atmo.fog, wallRgb, fogMix));
      ctx.beginPath();
      ctx.moveTo(lx1, p1.y + 1);
      ctx.lineTo(lx2, p2.y);
      ctx.lineTo(lx2, p2.y - wallH2);
      ctx.lineTo(lx1, p1.y - wallH1);
      ctx.closePath();
      ctx.moveTo(rx1, p1.y + 1);
      ctx.lineTo(rx2, p2.y);
      ctx.lineTo(rx2, p2.y - wallH2);
      ctx.lineTo(rx1, p1.y - wallH1);
      ctx.closePath();
      ctx.fill();

      // Arched concrete/rock ceiling
      ctx.fillStyle = rgb(mix(atmo.fog, ceilRgb, fogMix));
      ctx.beginPath();
      ctx.moveTo(lx1, p1.y - wallH1);
      ctx.lineTo(lx2, p2.y - wallH2);
      ctx.lineTo(cLx2, p2.y - archH2);
      ctx.lineTo(cLx1, p1.y - archH1);
      ctx.closePath();
      ctx.moveTo(rx1, p1.y - wallH1);
      ctx.lineTo(rx2, p2.y - wallH2);
      ctx.lineTo(cRx2, p2.y - archH2);
      ctx.lineTo(cRx1, p1.y - archH1);
      ctx.closePath();
      ctx.moveTo(cLx1, p1.y - archH1);
      ctx.lineTo(cRx1, p1.y - archH1);
      ctx.lineTo(cRx2, p2.y - archH2);
      ctx.lineTo(cLx2, p2.y - archH2);
      ctx.closePath();
      ctx.fill();

      // Lower concrete curb & warm amber safety reflector stripe
      const stripH1 = 148 * u1;
      const stripH2 = 148 * u2;
      const stripT1 = Math.max(1.1, 20 * u1);
      const stripT2 = Math.max(0.8, 20 * u2);
      ctx.fillStyle = rgb(mix(atmo.fog, [232, 168, 62], fogMix), 0.76);
      ctx.beginPath();
      ctx.moveTo(lx1, p1.y - stripH1 - stripT1 * 0.5);
      ctx.lineTo(lx2, p2.y - stripH2 - stripT2 * 0.5);
      ctx.lineTo(lx2, p2.y - stripH2 + stripT2 * 0.5);
      ctx.lineTo(lx1, p1.y - stripH1 + stripT1 * 0.5);
      ctx.closePath();
      ctx.moveTo(rx1, p1.y - stripH1 - stripT1 * 0.5);
      ctx.lineTo(rx2, p2.y - stripH2 - stripT2 * 0.5);
      ctx.lineTo(rx2, p2.y - stripH2 + stripT2 * 0.5);
      ctx.lineTo(rx1, p1.y - stripH1 + stripT1 * 0.5);
      ctx.closePath();
      ctx.fill();

      // Warm sodium overhead tunnel lights every 4 segments
      if (seg.index % 4 === 0) {
        ctx.fillStyle = "#ffcf78";
        ctx.globalAlpha = Math.min(0.95, 0.45 + fogFactor * 0.5);
        const ledLx1 = p1.x - p1.w * 0.48;
        const ledRx1 = p1.x + p1.w * 0.48;
        const ledLx2 = p2.x - p2.w * 0.48;
        const ledRx2 = p2.x + p2.w * 0.48;
        const ly1 = p1.y - archH1 + 14 * u1;
        const ly2 = p2.y - archH2 + 14 * u2;
        ctx.beginPath();
        ctx.moveTo(ledLx1, ly1);
        ctx.lineTo(ledRx1, ly1);
        ctx.lineTo(ledRx2, ly2);
        ctx.lineTo(ledLx2, ly2);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Concrete arched tunnel portal rim at entrance/exit
      if (isPortal) {
        ctx.strokeStyle = rgb(mix(atmo.fog, [178, 164, 146], fogMix), 0.92);
        ctx.lineWidth = Math.max(2, 28 * u1);
        ctx.beginPath();
        ctx.moveTo(lx1, p1.y);
        ctx.lineTo(lx1, p1.y - wallH1);
        ctx.lineTo(cLx1, p1.y - archH1);
        ctx.lineTo(cRx1, p1.y - archH1);
        ctx.lineTo(rx1, p1.y - wallH1);
        ctx.lineTo(rx1, p1.y);
        ctx.stroke();
      }
    }

    drawProp(prop, p, atmo, fogFactor) {
      const ctx = this.ctx;
      const s = p.scale;
      if (s <= 0) return;

      const propAlpha = Math.min(1, Math.pow(fogFactor, 0.72) * 1.16);
      if (propAlpha < 0.04) return;

      const halfH = this.height * 0.5;
      const u = s * halfH;
      const fogMix = Math.min(1, fogFactor * 1.18);
      const needsAlpha = propAlpha < 0.99;
      if (needsAlpha) {
        ctx.save();
        ctx.globalAlpha = propAlpha;
      }

      if (prop.type === "gantry") {
        // Galvanized steel overhead highway truss with realistic green Interstate signage
        const archW = p.w * 2.34;
        const archH = Math.max(12, 1180 * u);
        const pillarW = Math.max(2, 62 * u);
        const beamH = Math.max(4, 128 * u);
        const xL = p.x - archW * 0.5;
        const xR = p.x + archW * 0.5;
        const yTop = p.y - archH;

        const steelCol = rgb(mix(atmo.fog, [138, 136, 130], fogMix));
        const steelDark = rgb(mix(atmo.fog, [96, 94, 88], fogMix));

        ctx.fillStyle = steelCol;
        ctx.fillRect(xL, yTop, pillarW, archH);
        ctx.fillRect(xR - pillarW, yTop, pillarW, archH);
        // Upper & lower horizontal truss chords
        ctx.fillRect(xL, yTop, archW, Math.max(2, beamH * 0.24));
        ctx.fillRect(xL, yTop + beamH * 0.76, archW, Math.max(2, beamH * 0.24));
        ctx.fillStyle = steelDark;
        ctx.fillRect(xL + pillarW, yTop + beamH * 0.24, archW - pillarW * 2, beamH * 0.52);

        // Dark-green Interstate / Route 66 directional sign panel
        if (archW > 70) {
          const signW = archW * 0.48;
          const signH = beamH * 1.38;
          const sx = p.x - signW * 0.5;
          const sy = yTop - signH * 0.18;
          ctx.fillStyle = rgb(mix(atmo.fog, [23, 92, 58], fogMix));
          roundRect(ctx, sx, sy, signW, signH, Math.max(2, 16 * u));
          ctx.fill();
          ctx.strokeStyle = rgb(mix(atmo.fog, [242, 240, 232], fogMix));
          ctx.lineWidth = Math.max(1, 9 * u);
          ctx.stroke();

          if (signW > 52) {
            ctx.fillStyle = "#f7f5ee";
            ctx.font = `800 ${Math.max(7, Math.floor(signH * 0.34))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("ARIZONA • ROTA 66", p.x, sy + signH * 0.48);
          }
        }
        if (needsAlpha) ctx.restore();
        return;
      }

      const px = p.x + prop.offset * p.w;

      if (prop.type === "pole") {
        // Weathered wooden roadside utility pole with crossbeam
        const poleH = Math.max(7, 780 * u);
        const poleW = Math.max(1.5, 28 * u);
        const crossW = Math.max(4, 155 * u);
        const woodCol = rgb(mix(atmo.fog, [102, 78, 58], fogMix));
        const woodHi = rgb(mix(atmo.fog, [132, 104, 78], fogMix));

        ctx.fillStyle = woodCol;
        ctx.fillRect(px - poleW * 0.5, p.y - poleH, poleW, poleH);
        ctx.fillRect(px - crossW * 0.5, p.y - poleH * 0.90, crossW, Math.max(1.5, 20 * u));
        // Subtle sunlit edge
        ctx.fillStyle = woodHi;
        ctx.fillRect(px, p.y - poleH, Math.max(0.8, poleW * 0.36), poleH);
        if (needsAlpha) ctx.restore();
        return;
      }

      if (prop.type === "milepost") {
        const mh = Math.max(4, 175 * u);
        const mw = Math.max(1.5, 24 * u);
        ctx.fillStyle = rgb(mix(atmo.fog, [232, 228, 218], fogMix));
        ctx.fillRect(px - mw * 0.5, p.y - mh, mw, mh);
        ctx.fillStyle = rgb(mix(atmo.fog, [236, 154, 46], fogMix));
        ctx.fillRect(px - mw * 0.5, p.y - mh * 0.84, mw, Math.max(1.2, mh * 0.20));
        if (needsAlpha) ctx.restore();
        return;
      }

      if (prop.type === "chevron") {
        const w = Math.max(5, 168 * u);
        const h = Math.max(6, 198 * u);
        ctx.fillStyle = rgb(mix(atmo.fog, [98, 94, 88], fogMix));
        ctx.fillRect(px - w * 0.09, p.y - h * 1.4, w * 0.18, h * 1.4);
        ctx.fillStyle = rgb(mix(atmo.fog, [242, 184, 42], fogMix));
        ctx.fillRect(px - w * 0.5, p.y - h * 1.75, w, h * 0.72);
        ctx.strokeStyle = "#1a1714";
        ctx.lineWidth = Math.max(1, w * 0.13);
        const dir = prop.dir;
        ctx.beginPath();
        ctx.moveTo(px - dir * w * 0.18, p.y - h * 1.62);
        ctx.lineTo(px + dir * w * 0.20, p.y - h * 1.39);
        ctx.lineTo(px - dir * w * 0.18, p.y - h * 1.16);
        ctx.stroke();
        if (needsAlpha) ctx.restore();
        return;
      }

      if (prop.type === "cactus") {
        // Classic Arizona Saguaro cactus silhouette with sunlit ribs & curved arms
        const variant = prop.variant || 0;
        const h = Math.max(7, (440 + variant * 65) * u);
        const w = Math.max(2.2, 54 * u);
        const colMain = rgb(mix(atmo.fog, [74, 108, 66], fogMix));
        const colHi = rgb(mix(atmo.fog, [106, 140, 86], fogMix));

        // Ground shadow under cactus
        if (w > 4) {
          ctx.fillStyle = "rgba(42, 26, 16, 0.26)";
          ctx.beginPath();
          ctx.ellipse(px + w * 0.35, p.y, w * 1.1, Math.max(1.5, w * 0.28), 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // Main vertical trunk
        ctx.fillStyle = colMain;
        roundRect(ctx, px - w * 0.5, p.y - h, w, h, w * 0.5);
        ctx.fill();

        // Sunlit right rib
        ctx.fillStyle = colHi;
        ctx.fillRect(px + w * 0.08, p.y - h + w * 0.35, Math.max(1, w * 0.28), h - w * 0.4);

        const armW = Math.max(1.6, w * 0.68);
        ctx.fillStyle = colMain;

        // Left arm (variants 0 and 1)
        if (variant === 0 || variant === 1) {
          const ay = p.y - h * 0.54;
          const armReach = w * 1.45;
          const armUp = h * 0.32;
          roundRect(ctx, px - armReach, ay - armW * 0.45, armReach, armW, armW * 0.45);
          ctx.fill();
          roundRect(ctx, px - armReach, ay - armUp, armW, armUp + armW * 0.45, armW * 0.45);
          ctx.fill();
        }

        // Right arm (variants 0 and 2)
        if (variant === 0 || variant === 2) {
          const ay = p.y - h * (variant === 0 ? 0.66 : 0.50);
          const armReach = w * 1.4;
          const armUp = h * 0.28;
          roundRect(ctx, px, ay - armW * 0.45, armReach, armW, armW * 0.45);
          ctx.fill();
          roundRect(ctx, px + armReach - armW, ay - armUp, armW, armUp + armW * 0.45, armW * 0.45);
          ctx.fill();
        }

        if (needsAlpha) ctx.restore();
        return;
      }

      if (prop.type === "scrub") {
        // Desert sagebrush / creosote bush cluster
        const bw = Math.max(4, 155 * u);
        const bh = Math.max(3, 86 * u);
        const colA = rgb(mix(atmo.fog, [112, 118, 78], fogMix));
        const colB = rgb(mix(atmo.fog, [88, 96, 62], fogMix));
        ctx.fillStyle = colB;
        ctx.beginPath();
        ctx.ellipse(px, p.y - bh * 0.38, bw * 0.52, bh * 0.44, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = colA;
        ctx.beginPath();
        ctx.ellipse(px - bw * 0.22, p.y - bh * 0.52, bw * 0.34, bh * 0.38, 0, 0, Math.PI * 2);
        ctx.ellipse(px + bw * 0.24, p.y - bh * 0.46, bw * 0.32, bh * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
        if (needsAlpha) ctx.restore();
        return;
      }

      if (prop.type === "rock") {
        // Red Arizona sandstone boulder
        const rw = Math.max(5, 210 * u);
        const rh = Math.max(4, 128 * u);
        ctx.fillStyle = rgb(mix(atmo.fog, [152, 86, 58], fogMix));
        ctx.beginPath();
        ctx.moveTo(px - rw * 0.52, p.y);
        ctx.lineTo(px - rw * 0.36, p.y - rh * 0.78);
        ctx.lineTo(px + rw * 0.08, p.y - rh);
        ctx.lineTo(px + rw * 0.46, p.y - rh * 0.62);
        ctx.lineTo(px + rw * 0.54, p.y);
        ctx.closePath();
        ctx.fill();

        // Sunlit top rock face
        ctx.fillStyle = rgb(mix(atmo.fog, [196, 124, 84], fogMix), 0.72);
        ctx.beginPath();
        ctx.moveTo(px - rw * 0.14, p.y - rh * 0.84);
        ctx.lineTo(px + rw * 0.08, p.y - rh);
        ctx.lineTo(px + rw * 0.46, p.y - rh * 0.62);
        ctx.lineTo(px + rw * 0.12, p.y - rh * 0.52);
        ctx.closePath();
        ctx.fill();
        if (needsAlpha) ctx.restore();
        return;
      }

      if (prop.type === "sign") {
        // Realistic Arizona highway signs (4 variants)
        const variant = prop.variant || 0;
        const sw = Math.max(8, (variant === 2 ? 220 : 340) * u);
        const sh = Math.max(7, (variant === 2 ? 250 : 195) * u);
        const legH = Math.max(5, 250 * u);
        const sx = px - sw * 0.5;
        const sy = p.y - legH - sh;

        // Wooden/steel sign posts
        ctx.fillStyle = rgb(mix(atmo.fog, [98, 78, 58], fogMix));
        if (variant === 2) {
          ctx.fillRect(px - Math.max(1.2, sw * 0.07), p.y - legH, Math.max(2.4, sw * 0.14), legH);
        } else {
          ctx.fillRect(sx + sw * 0.18, p.y - legH, Math.max(1.5, sw * 0.07), legH);
          ctx.fillRect(sx + sw * 0.75, p.y - legH, Math.max(1.5, sw * 0.07), legH);
        }

        if (variant === 0) {
          // Classic ROUTE 66 shield sign
          ctx.fillStyle = rgb(mix(atmo.fog, [242, 236, 222], fogMix));
          roundRect(ctx, sx, sy, sw, sh, Math.max(2, sw * 0.10));
          ctx.fill();
          ctx.strokeStyle = "#1c1916";
          ctx.lineWidth = Math.max(1, sw * 0.036);
          ctx.stroke();
          if (sw > 26) {
            ctx.fillStyle = "#1c1916";
            ctx.font = `900 ${Math.max(6, Math.floor(sh * 0.24))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("ROUTE", px, sy + sh * 0.30);
            ctx.font = `900 ${Math.max(8, Math.floor(sh * 0.44))}px "Segoe UI", sans-serif`;
            ctx.fillText("66", px, sy + sh * 0.68);
          }
        } else if (variant === 1) {
          // Warm brown scenic ARIZONA sign
          ctx.fillStyle = rgb(mix(atmo.fog, [104, 60, 36], fogMix));
          roundRect(ctx, sx, sy, sw, sh, Math.max(2, sw * 0.06));
          ctx.fill();
          ctx.strokeStyle = rgb(mix(atmo.fog, [238, 222, 194], fogMix));
          ctx.lineWidth = Math.max(1, sw * 0.028);
          ctx.stroke();
          if (sw > 28) {
            ctx.fillStyle = "#f8ecd6";
            ctx.font = `800 ${Math.max(7, Math.floor(sh * 0.34))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("ARIZONA", px, sy + sh * 0.52);
          }
        } else if (variant === 2) {
          // White rectangular 110 KM/H speed limit sign
          ctx.fillStyle = rgb(mix(atmo.fog, [246, 244, 238], fogMix));
          roundRect(ctx, sx, sy, sw, sh, Math.max(2, sw * 0.08));
          ctx.fill();
          ctx.strokeStyle = "#1e1c1a";
          ctx.lineWidth = Math.max(1, sw * 0.042);
          ctx.stroke();
          if (sw > 22) {
            ctx.fillStyle = "#1e1c1a";
            ctx.font = `900 ${Math.max(8, Math.floor(sh * 0.38))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("110", px, sy + sh * 0.42);
            ctx.font = `800 ${Math.max(6, Math.floor(sh * 0.19))}px "Segoe UI", sans-serif`;
            ctx.fillText("KM/H", px, sy + sh * 0.76);
          }
        } else {
          // Dark-green highway directional sign (FLAGSTAFF)
          ctx.fillStyle = rgb(mix(atmo.fog, [23, 92, 58], fogMix));
          roundRect(ctx, sx, sy, sw, sh, Math.max(2, sw * 0.06));
          ctx.fill();
          ctx.strokeStyle = "#f4f2ea";
          ctx.lineWidth = Math.max(1, sw * 0.028);
          ctx.stroke();
          if (sw > 30) {
            ctx.fillStyle = "#f7f5ee";
            ctx.font = `800 ${Math.max(6, Math.floor(sh * 0.30))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("FLAGSTAFF", px, sy + sh * 0.48);
          }
        }
      }

      if (needsAlpha) ctx.restore();
    }

    drawTrafficCar(car, sx, sy, scale, atmo, time, fogFactor, camXNorm, duskBoost, draftCarId) {
      const ctx = this.ctx;
      const halfH = this.height * 0.5;
      // Exact 1:1 visual width & height matching world units and hitbox
      const w = car.width * scale * halfH;
      const h = car.height * scale * halfH;
      if (w < 4 || h < 3) return;

      if (draftCarId && car.id === draftCarId) {
        this.draftCarScreen = { x: sx, y: sy, w, h };
      }

      // Smooth horizon mist fade at far edge
      const carAlpha = Math.min(1, Math.pow(fogFactor, 0.62) * 1.25);
      if (carAlpha < 0.05) return;

      const x = sx - w * 0.5;
      const y = sy - h;
      const type = car.type || "sedan_classic";

      // Fog-blended body color (ZERO per-car createLinearGradient allocations!)
      const bodyMix = Math.min(1, fogFactor * 1.18);
      const rawRgb = hexToRgb(car.color);
      const bodyRgb = mix(atmo.fog, rawRgb, bodyMix);
      const bodyCol = rgb(bodyRgb);
      const sideCol = rgb([
        Math.round(bodyRgb[0] * 0.66),
        Math.round(bodyRgb[1] * 0.66),
        Math.round(bodyRgb[2] * 0.66)
      ]);
      const darkTrim = rgb(mix(atmo.fog, [34, 34, 38], bodyMix));
      const glassCol = rgb(mix(atmo.fog, [26, 38, 52], bodyMix));

      const needsAlpha = carAlpha < 0.99;
      if (needsAlpha) {
        ctx.save();
        ctx.globalAlpha = carAlpha;
      }

      // Subtle dusk / tunnel taillight sheen on asphalt
      const db = duskBoost || 1;
      if ((atmo.lampLight > 0.25 || db > 1.08) && w > 12) {
        const refAlpha = Math.min(0.45, (car.isBraking ? 0.30 : 0.14) * Math.max(0.4, atmo.lampLight) * fogFactor * db);
        const refLen = h * (car.isBraking ? 0.45 : 0.28);
        const refW = Math.max(2, w * 0.15);
        ctx.fillStyle = `rgba(255, 42, 48, ${refAlpha.toFixed(2)})`;
        ctx.fillRect(x + w * 0.08, sy + 1, refW, refLen);
        ctx.fillRect(x + w * 0.77, sy + 1, refW, refLen);
      }

      // Crisp desert ground shadow
      ctx.fillStyle = "rgba(24, 16, 12, 0.46)";
      ctx.beginPath();
      ctx.ellipse(sx, sy + h * 0.02, w * 0.55, Math.max(2, h * 0.10), 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle 3D side-panel reveal based on (car.x - camXNorm)
      const sideDelta = car.x - camXNorm;
      const showSide = Math.abs(sideDelta) > 0.12 && w > 12;
      const sideW = showSide ? Math.min(w * 0.20, Math.abs(sideDelta) * w * 0.14) : 0;
      const sideOnLeft = sideDelta > 0;

      const isTallBox =
        type === "truck_semi" ||
        type === "bus_city" ||
        type === "bus_coach" ||
        type === "van_cargo" ||
        type === "van_camper";

      if (showSide) {
        const sideX = sideOnLeft ? x - sideW : x + w;
        const topInset = isTallBox ? h * 0.03 : (type === "pickup_work" || type === "pickup_4x4" ? h * 0.36 : h * 0.34);
        const botY = sy - h * (type === "pickup_4x4" ? 0.16 : 0.09);
        ctx.fillStyle = sideCol;
        ctx.beginPath();
        if (sideOnLeft) {
          ctx.moveTo(x + 1, y + topInset);
          ctx.lineTo(sideX, y + topInset + h * 0.04);
          ctx.lineTo(sideX, botY - h * 0.04);
          ctx.lineTo(x + 1, botY);
        } else {
          ctx.moveTo(x + w - 1, y + topInset);
          ctx.lineTo(sideX, y + topInset + h * 0.04);
          ctx.lineTo(sideX, botY - h * 0.04);
          ctx.lineTo(x + w - 1, botY);
        }
        ctx.closePath();
        ctx.fill();

        if (!isTallBox) {
          const cabTopY = y + h * 0.07;
          const cabBotY = y + h * 0.38;
          const cabEdgeX = sideOnLeft ? sx - w * 0.36 : sx + w * 0.36;
          ctx.fillStyle = "rgba(22, 32, 44, 0.72)";
          ctx.beginPath();
          if (sideOnLeft) {
            ctx.moveTo(cabEdgeX, cabTopY);
            ctx.lineTo(cabEdgeX - sideW * 0.7, cabTopY + h * 0.04);
            ctx.lineTo(sideX, cabBotY);
            ctx.lineTo(x + 1, cabBotY);
          } else {
            ctx.moveTo(cabEdgeX, cabTopY);
            ctx.lineTo(cabEdgeX + sideW * 0.7, cabTopY + h * 0.04);
            ctx.lineTo(sideX, cabBotY);
            ctx.lineTo(x + w - 1, cabBotY);
          }
          ctx.closePath();
          ctx.fill();
        }
      }

      // Default taillight geometry (customized per archetype below)
      let tailY = y + h * 0.56;
      let tailH = Math.max(2, h * (car.isBraking ? 0.11 : 0.09));
      let tailW = w * 0.18;
      let tailInset = w * 0.06;

      // ============================================================
      // 10 DISTINCT REALISTIC VEHICLE MODELS
      // ============================================================

      if (type === "truck_semi") {
        // 10. Semi-trailer truck: corrugated metallic trailer, double doors, DOT bar, mudflaps, 3 clearance lights
        const wheelW = w * 0.17;
        const wheelH = h * 0.19;
        ctx.fillStyle = "#111216";
        ctx.fillRect(x + w * 0.05, sy - wheelH, wheelW, wheelH);
        ctx.fillRect(x + w * 0.78, sy - wheelH, wheelW, wheelH);
        // Dual rear mudflaps
        ctx.fillStyle = "#26282e";
        ctx.fillRect(x + w * 0.06, sy - wheelH * 0.82, wheelW * 0.92, wheelH * 0.65);
        ctx.fillRect(x + w * 0.79, sy - wheelH * 0.82, wheelW * 0.92, wheelH * 0.65);

        // Tall trailer box
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, y, w, h * 0.80, w * 0.025);
        ctx.fill();

        // Sunlit roof bevel
        ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
        ctx.fillRect(x + w * 0.02, y + h * 0.015, w * 0.96, Math.max(1.5, h * 0.035));

        // Double rear doors + vertical corrugation & lock rods
        ctx.fillStyle = "rgba(0, 0, 0, 0.12)";
        ctx.fillRect(x + w * 0.05, y + h * 0.07, w * 0.90, h * 0.67);
        if (w > 22) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
          for (let r = 1; r < 6; r++) {
            ctx.fillRect(x + w * (0.06 + r * 0.15), y + h * 0.08, Math.max(1, w * 0.015), h * 0.65);
          }
          // Center door seam & lock rods
          ctx.fillStyle = "rgba(20, 22, 28, 0.58)";
          ctx.fillRect(sx - Math.max(1, w * 0.012), y + h * 0.07, Math.max(1.5, w * 0.024), h * 0.67);
          ctx.fillRect(sx - w * 0.12, y + h * 0.09, Math.max(1, w * 0.016), h * 0.62);
          ctx.fillRect(sx + w * 0.10, y + h * 0.09, Math.max(1, w * 0.016), h * 0.62);
        }

        // DOT red/white reflective underride bumper bar
        const dotY = y + h * 0.78;
        const dotH = Math.max(2, h * 0.055);
        ctx.fillStyle = "#eceae4";
        ctx.fillRect(x + w * 0.03, dotY, w * 0.94, dotH);
        ctx.fillStyle = "#d92b36";
        for (let d = 0; d < 5; d++) {
          ctx.fillRect(x + w * (0.04 + d * 0.19), dotY, w * 0.10, dotH);
        }

        // Lower steel ICC bumper bar
        ctx.fillStyle = darkTrim;
        ctx.fillRect(x + w * 0.10, y + h * 0.86, w * 0.80, Math.max(2, h * 0.045));

        // 3 upper amber/red clearance lights + corners
        ctx.fillStyle = "#ff4a36";
        const clH = Math.max(1.5, h * 0.028);
        const clW = Math.max(1.5, w * 0.055);
        ctx.fillRect(x + w * 0.05, y + h * 0.025, clW, clH);
        ctx.fillRect(x + w * 0.895, y + h * 0.025, clW, clH);
        ctx.fillStyle = "#ffb838";
        ctx.fillRect(sx - clW * 1.8, y + h * 0.025, clW, clH);
        ctx.fillRect(sx - clW * 0.5, y + h * 0.025, clW, clH);
        ctx.fillRect(sx + clW * 0.8, y + h * 0.025, clW, clH);

        tailY = y + h * 0.81;
        tailH = Math.max(2, h * 0.055);
        tailW = w * 0.14;
        tailInset = w * 0.06;
      } else if (type === "bus_coach") {
        // 9. Highway touring coach: rooftop A/C pod, large dark panoramic rear glass, clean luggage skirt, upper red marker lights
        const wheelW = w * 0.15;
        const wheelH = h * 0.17;
        ctx.fillStyle = "#111216";
        ctx.fillRect(x + w * 0.06, sy - wheelH, wheelW, wheelH);
        ctx.fillRect(x + w * 0.79, sy - wheelH, wheelW, wheelH);

        // Rooftop A/C pod
        ctx.fillStyle = rgb(mix(atmo.fog, [214, 212, 206], bodyMix));
        roundRect(ctx, sx - w * 0.28, y - h * 0.055, w * 0.56, h * 0.075, w * 0.03);
        ctx.fill();

        // Tall sleek touring coach body
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, y, w, h * 0.86, w * 0.06);
        ctx.fill();

        // Upper sunlit bevel
        ctx.fillStyle = "rgba(255, 255, 255, 0.30)";
        ctx.fillRect(x + w * 0.06, y + h * 0.015, w * 0.88, Math.max(1.5, h * 0.035));

        // Large dark panoramic rear window
        ctx.fillStyle = glassCol;
        roundRect(ctx, x + w * 0.08, y + h * 0.09, w * 0.84, h * 0.30, w * 0.04);
        ctx.fill();
        ctx.fillStyle = "rgba(210, 224, 238, 0.22)";
        ctx.fillRect(x + w * 0.12, y + h * 0.26, w * 0.76, h * 0.10);

        // Clean luggage/engine skirt band & lower bumper
        ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
        ctx.fillRect(x + w * 0.04, y + h * 0.64, w * 0.92, h * 0.14);
        ctx.fillStyle = darkTrim;
        ctx.fillRect(x + w * 0.04, y + h * 0.80, w * 0.92, h * 0.09);

        // Upper red marker lights
        ctx.fillStyle = "#ff3842";
        ctx.fillRect(x + w * 0.08, y + h * 0.035, w * 0.07, Math.max(1.5, h * 0.025));
        ctx.fillRect(x + w * 0.85, y + h * 0.035, w * 0.07, Math.max(1.5, h * 0.025));

        tailY = y + h * 0.68;
        tailH = Math.max(2, h * 0.075);
        tailW = w * 0.16;
        tailInset = w * 0.07;
      } else if (type === "bus_city") {
        // 8. City transit bus: rectangular body, contrasting horizontal livery stripe, wide rear window, lower engine vent grille, top route/marker lights
        const wheelW = w * 0.15;
        const wheelH = h * 0.18;
        ctx.fillStyle = "#111216";
        ctx.fillRect(x + w * 0.05, sy - wheelH, wheelW, wheelH);
        ctx.fillRect(x + w * 0.80, sy - wheelH, wheelW, wheelH);

        // Rectangular transit bus chassis
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, y, w, h * 0.86, w * 0.03);
        ctx.fill();

        // Top destination / route box & amber marker lights
        ctx.fillStyle = darkTrim;
        ctx.fillRect(sx - w * 0.22, y + h * 0.03, w * 0.44, h * 0.065);
        ctx.fillStyle = "#ffb940";
        ctx.fillRect(x + w * 0.06, y + h * 0.035, w * 0.06, Math.max(1.5, h * 0.03));
        ctx.fillRect(x + w * 0.88, y + h * 0.035, w * 0.06, Math.max(1.5, h * 0.03));

        // Wide rear window
        ctx.fillStyle = glassCol;
        ctx.fillRect(x + w * 0.07, y + h * 0.13, w * 0.86, h * 0.27);
        ctx.fillStyle = "rgba(210, 224, 238, 0.20)";
        ctx.fillRect(x + w * 0.10, y + h * 0.30, w * 0.80, h * 0.07);

        // Contrasting horizontal livery stripe
        ctx.fillStyle = rgb(mix(atmo.fog, [186, 68, 44], bodyMix));
        ctx.fillRect(x + w * 0.02, y + h * 0.45, w * 0.96, h * 0.09);

        // Lower engine vent grille slats
        ctx.fillStyle = "rgba(20, 22, 26, 0.56)";
        ctx.fillRect(sx - w * 0.26, y + h * 0.62, w * 0.52, h * 0.16);
        if (w > 24) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
          for (let g = 0; g < 3; g++) {
            ctx.fillRect(sx - w * 0.23, y + h * (0.65 + g * 0.045), w * 0.46, Math.max(1, h * 0.016));
          }
        }

        // Matte transit bumper
        ctx.fillStyle = darkTrim;
        ctx.fillRect(x + w * 0.02, y + h * 0.80, w * 0.96, h * 0.09);

        tailY = y + h * 0.64;
        tailH = Math.max(2, h * 0.09);
        tailW = w * 0.12;
        tailInset = w * 0.06;
      } else if (type === "van_camper") {
        // 5. Classic two-tone camper van: cream upper half + colored lower body, roof rack with surfboard/luggage, large rear window, mounted spare tire!
        const wheelW = w * 0.17;
        const wheelH = h * 0.22;
        ctx.fillStyle = "#111216";
        ctx.fillRect(x + w * 0.05, sy - wheelH, wheelW, wheelH);
        ctx.fillRect(x + w * 0.78, sy - wheelH, wheelW, wheelH);

        // Roof rack & luggage/surfboard silhouette on top
        ctx.fillStyle = darkTrim;
        ctx.fillRect(x + w * 0.12, y - h * 0.02, w * 0.76, Math.max(1.5, h * 0.035));
        ctx.fillStyle = rgb(mix(atmo.fog, [218, 146, 62], bodyMix));
        roundRect(ctx, x + w * 0.18, y - h * 0.085, w * 0.34, h * 0.075, w * 0.03);
        ctx.fill();
        ctx.fillStyle = rgb(mix(atmo.fog, [120, 158, 138], bodyMix));
        roundRect(ctx, x + w * 0.56, y - h * 0.065, w * 0.24, h * 0.055, w * 0.02);
        ctx.fill();

        // Lower colored body
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, y + h * 0.42, w, h * 0.45, w * 0.07);
        ctx.fill();

        // Classic warm cream upper half
        ctx.fillStyle = rgb(mix(atmo.fog, [244, 236, 216], bodyMix));
        roundRect(ctx, x + w * 0.02, y + h * 0.02, w * 0.96, h * 0.44, w * 0.08);
        ctx.fill();

        // Large rear window
        ctx.fillStyle = glassCol;
        roundRect(ctx, x + w * 0.12, y + h * 0.10, w * 0.76, h * 0.28, w * 0.05);
        ctx.fill();
        ctx.fillStyle = "rgba(218, 232, 240, 0.24)";
        ctx.fillRect(x + w * 0.16, y + h * 0.26, w * 0.68, h * 0.09);

        // Chrome bumper
        ctx.fillStyle = rgb(mix(atmo.fog, [206, 204, 198], bodyMix));
        ctx.fillRect(x + w * 0.02, y + h * 0.80, w * 0.96, h * 0.08);

        // Iconic rear-mounted spare tire with canvas cover
        const tireR = Math.max(3, w * 0.17);
        ctx.fillStyle = "#181a1f";
        ctx.beginPath();
        ctx.arc(sx + w * 0.16, y + h * 0.63, tireR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgb(mix(atmo.fog, [232, 222, 198], bodyMix));
        ctx.beginPath();
        ctx.arc(sx + w * 0.16, y + h * 0.63, tireR * 0.62, 0, Math.PI * 2);
        ctx.fill();

        tailY = y + h * 0.62;
        tailH = Math.max(2, h * 0.10);
        tailW = w * 0.13;
        tailInset = w * 0.06;
      } else if (type === "van_cargo") {
        // 4. Commercial cargo van: tall body, split double rear doors with center seam & handle, matte black bumper, high-mount brake light
        const wheelW = w * 0.17;
        const wheelH = h * 0.22;
        ctx.fillStyle = "#111216";
        ctx.fillRect(x + w * 0.05, sy - wheelH, wheelW, wheelH);
        ctx.fillRect(x + w * 0.78, sy - wheelH, wheelW, wheelH);

        // Tall utility van body
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, y + h * 0.02, w, h * 0.84, w * 0.07);
        ctx.fill();

        // Roof specular strip
        ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
        ctx.fillRect(x + w * 0.08, y + h * 0.03, w * 0.84, Math.max(1.5, h * 0.04));

        // Twin small upper door windows (dark glass) + split double rear door seam & vertical handle
        ctx.fillStyle = glassCol;
        ctx.fillRect(x + w * 0.11, y + h * 0.13, w * 0.35, h * 0.22);
        ctx.fillRect(x + w * 0.54, y + h * 0.13, w * 0.35, h * 0.22);

        ctx.fillStyle = "rgba(18, 20, 24, 0.52)";
        ctx.fillRect(sx - Math.max(1, w * 0.012), y + h * 0.08, Math.max(1.5, w * 0.024), h * 0.72);
        // Vertical door handle on right door
        ctx.fillStyle = darkTrim;
        ctx.fillRect(sx + w * 0.04, y + h * 0.46, Math.max(1.5, w * 0.03), h * 0.10);

        // High-mount center brake light
        ctx.fillStyle = car.isBraking ? "#ff1d30" : "#8c2628";
        ctx.fillRect(sx - w * 0.10, y + h * 0.045, w * 0.20, Math.max(1.5, h * 0.032));

        // Matte black step bumper
        ctx.fillStyle = darkTrim;
        ctx.fillRect(x + w * 0.02, y + h * 0.80, w * 0.96, h * 0.10);

        tailY = y + h * 0.55;
        tailH = Math.max(2.5, h * 0.18);
        tailW = w * 0.10;
        tailInset = w * 0.05;
      } else if (type === "pickup_work") {
        // 6. Utility pickup truck: open dark cargo bed, stamped tailgate, metal cab headache rack/roll bar, rugged step bumper
        const wheelW = w * 0.18;
        const wheelH = h * 0.26;
        ctx.fillStyle = "#111216";
        ctx.fillRect(x + w * 0.04, sy - wheelH, wheelW, wheelH);
        ctx.fillRect(x + w * 0.78, sy - wheelH, wheelW, wheelH);

        // Cab greenhouse (slightly narrower than cargo bed)
        const cabW = w * 0.78;
        const cabX = sx - cabW * 0.5;
        ctx.fillStyle = bodyCol;
        roundRect(ctx, cabX, y + h * 0.04, cabW, h * 0.38, w * 0.06);
        ctx.fill();

        // Rear cab window
        ctx.fillStyle = glassCol;
        roundRect(ctx, sx - cabW * 0.39, y + h * 0.10, cabW * 0.78, h * 0.22, w * 0.03);
        ctx.fill();

        // Metal cab headache rack / roll bar behind cab window
        ctx.fillStyle = darkTrim;
        ctx.fillRect(cabX - w * 0.02, y + h * 0.04, Math.max(1.5, w * 0.04), h * 0.38);
        ctx.fillRect(cabX + cabW - w * 0.02, y + h * 0.04, Math.max(1.5, w * 0.04), h * 0.38);
        ctx.fillRect(cabX - w * 0.02, y + h * 0.04, cabW + w * 0.04, Math.max(1.5, h * 0.045));

        // Open dark cargo bed interior strip above tailgate
        ctx.fillStyle = "#1b1c20";
        ctx.fillRect(x + w * 0.06, y + h * 0.34, w * 0.88, h * 0.10);

        // Stamped tailgate & rear fenders
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, y + h * 0.40, w, h * 0.44, w * 0.05);
        ctx.fill();
        ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
        ctx.fillRect(x + w * 0.12, y + h * 0.47, w * 0.76, h * 0.25);
        // Tailgate handle
        ctx.fillStyle = darkTrim;
        ctx.fillRect(sx - w * 0.08, y + h * 0.44, w * 0.16, Math.max(1.5, h * 0.04));

        // Rugged steel step bumper
        ctx.fillStyle = darkTrim;
        ctx.fillRect(x + w * 0.02, y + h * 0.78, w * 0.96, h * 0.11);

        tailY = y + h * 0.48;
        tailH = Math.max(2.5, h * 0.22);
        tailW = w * 0.10;
        tailInset = w * 0.04;
      } else if (type === "pickup_4x4") {
        // 7. Lifted 4x4 double-cab pickup: higher ground clearance, wider off-road tires, roof light bar, tall vertical taillights
        const wheelW = w * 0.22;
        const wheelH = h * 0.33;
        ctx.fillStyle = "#0e1014";
        ctx.fillRect(x + w * 0.02, sy - wheelH, wheelW, wheelH);
        ctx.fillRect(x + w * 0.76, sy - wheelH, wheelW, wheelH);
        // Visible rear differential/axle under lifted chassis
        ctx.fillStyle = "#1f2026";
        ctx.fillRect(x + w * 0.22, sy - h * 0.18, w * 0.56, Math.max(2, h * 0.05));
        ctx.beginPath();
        ctx.arc(sx, sy - h * 0.16, Math.max(2.5, w * 0.065), 0, Math.PI * 2);
        ctx.fill();

        // Subtle roof light bar above cab
        ctx.fillStyle = darkTrim;
        ctx.fillRect(sx - w * 0.28, y - h * 0.01, w * 0.56, Math.max(1.5, h * 0.04));
        ctx.fillStyle = "#f7eed4";
        ctx.fillRect(sx - w * 0.23, y, w * 0.46, Math.max(1, h * 0.02));

        // Double-cab greenhouse
        const cabW = w * 0.80;
        const cabX = sx - cabW * 0.5;
        ctx.fillStyle = bodyCol;
        roundRect(ctx, cabX, y + h * 0.03, cabW, h * 0.36, w * 0.06);
        ctx.fill();
        ctx.fillStyle = glassCol;
        roundRect(ctx, sx - cabW * 0.40, y + h * 0.09, cabW * 0.80, h * 0.22, w * 0.035);
        ctx.fill();

        // Lifted tailgate & chunky fender flares
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, y + h * 0.35, w, h * 0.41, w * 0.06);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
        ctx.fillRect(x + w * 0.06, y + h * 0.36, w * 0.88, Math.max(1.5, h * 0.05));

        // Sturdy matte off-road rear bumper
        ctx.fillStyle = darkTrim;
        ctx.fillRect(x + w * 0.01, y + h * 0.70, w * 0.98, h * 0.11);

        tailY = y + h * 0.42;
        tailH = Math.max(2.5, h * 0.24);
        tailW = w * 0.11;
        tailInset = w * 0.04;
      } else if (type === "sedan_exec") {
        // 3. Executive sedan: wide & low stance, sleek tinted rear glass, dual exhaust tips, slim wrap-around taillights
        const wheelW = w * 0.18;
        const wheelH = h * 0.24;
        ctx.fillStyle = "#0d0f14";
        ctx.fillRect(x + w * 0.03, sy - wheelH, wheelW, wheelH);
        ctx.fillRect(x + w * 0.79, sy - wheelH, wheelW, wheelH);

        // Wide low chassis
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, y + h * 0.36, w, h * 0.54, w * 0.08);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
        ctx.fillRect(x + w * 0.06, y + h * 0.38, w * 0.88, Math.max(1.5, h * 0.07));
        ctx.fillStyle = "rgba(0, 0, 0, 0.26)";
        ctx.fillRect(x + w * 0.02, y + h * 0.72, w * 0.96, h * 0.18);

        // Sleek low cabin & dark tinted glass
        const cabW = w * 0.74;
        ctx.fillStyle = bodyCol;
        roundRect(ctx, sx - cabW * 0.5, y + h * 0.07, cabW, h * 0.34, w * 0.10);
        ctx.fill();
        ctx.fillStyle = glassCol;
        roundRect(ctx, sx - cabW * 0.42, y + h * 0.12, cabW * 0.84, h * 0.24, w * 0.06);
        ctx.fill();

        // Dual chrome exhaust tips
        ctx.fillStyle = "#c8ccd2";
        ctx.fillRect(x + w * 0.18, sy - h * 0.14, w * 0.09, Math.max(1.5, h * 0.055));
        ctx.fillRect(x + w * 0.73, sy - h * 0.14, w * 0.09, Math.max(1.5, h * 0.055));

        // License plate
        ctx.fillStyle = "#ecebe4";
        ctx.fillRect(sx - w * 0.11, y + h * 0.62, w * 0.22, Math.max(1.5, h * 0.10));

        tailY = y + h * 0.51;
        tailH = Math.max(2, h * (car.isBraking ? 0.095 : 0.075));
        tailW = w * 0.24;
        tailInset = w * 0.04;
      } else if (type === "sedan_compact") {
        // 1. Compact hatchback/sedan: rounded silhouette, sloped rear hatch glass, compact taillights, rear wiper detail
        const wheelW = w * 0.17;
        const wheelH = h * 0.24;
        ctx.fillStyle = "#0e1015";
        ctx.fillRect(x + w * 0.04, sy - wheelH, wheelW, wheelH);
        ctx.fillRect(x + w * 0.79, sy - wheelH, wheelW, wheelH);

        // Rounded lower body
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, y + h * 0.34, w, h * 0.56, w * 0.12);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
        ctx.fillRect(x + w * 0.08, y + h * 0.36, w * 0.84, Math.max(1.5, h * 0.07));

        // Rounded tall hatchback greenhouse
        const cabW = w * 0.78;
        ctx.fillStyle = bodyCol;
        roundRect(ctx, sx - cabW * 0.5, y + h * 0.04, cabW, h * 0.38, w * 0.13);
        ctx.fill();

        // Sloped hatch glass + subtle rear wiper blade
        ctx.fillStyle = glassCol;
        roundRect(ctx, sx - cabW * 0.41, y + h * 0.10, cabW * 0.82, h * 0.27, w * 0.07);
        ctx.fill();
        if (w > 22) {
          ctx.strokeStyle = "#16181e";
          ctx.lineWidth = Math.max(1, w * 0.018);
          ctx.beginPath();
          ctx.moveTo(sx, y + h * 0.35);
          ctx.lineTo(sx + cabW * 0.22, y + h * 0.26);
          ctx.stroke();
        }

        // License plate
        ctx.fillStyle = "#ecebe4";
        ctx.fillRect(sx - w * 0.11, y + h * 0.66, w * 0.22, Math.max(1.5, h * 0.10));

        tailY = y + h * 0.49;
        tailH = Math.max(2, h * (car.isBraking ? 0.12 : 0.10));
        tailW = w * 0.16;
        tailInset = w * 0.06;
      } else {
        // 2. sedan_classic (default): boxy 80s/90s sedan, flat roofline, wide classic taillight bar, chrome rear bumper strip
        const wheelW = w * 0.17;
        const wheelH = h * 0.24;
        ctx.fillStyle = "#0e1015";
        ctx.fillRect(x + w * 0.04, sy - wheelH, wheelW, wheelH);
        ctx.fillRect(x + w * 0.79, sy - wheelH, wheelW, wheelH);

        // Boxy lower trunk & fenders
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, y + h * 0.35, w, h * 0.54, w * 0.04);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 255, 0.26)";
        ctx.fillRect(x + w * 0.04, y + h * 0.37, w * 0.92, Math.max(1.5, h * 0.06));

        // Flat boxy roofline
        const cabW = w * 0.76;
        ctx.fillStyle = bodyCol;
        roundRect(ctx, sx - cabW * 0.5, y + h * 0.06, cabW, h * 0.33, w * 0.04);
        ctx.fill();
        ctx.fillStyle = glassCol;
        ctx.fillRect(sx - cabW * 0.42, y + h * 0.11, cabW * 0.84, h * 0.23);

        // Wide classic horizontal taillight panel strip
        ctx.fillStyle = "#5c161e";
        ctx.fillRect(x + w * 0.05, y + h * 0.52, w * 0.90, Math.max(2, h * 0.11));

        // Chrome rear bumper strip
        ctx.fillStyle = rgb(mix(atmo.fog, [214, 212, 206], bodyMix));
        ctx.fillRect(x + w * 0.02, y + h * 0.78, w * 0.96, Math.max(2, h * 0.08));

        // License plate
        ctx.fillStyle = "#ecebe4";
        ctx.fillRect(sx - w * 0.11, y + h * 0.64, w * 0.22, Math.max(1.5, h * 0.10));

        tailY = y + h * 0.53;
        tailH = Math.max(2, h * (car.isBraking ? 0.10 : 0.085));
        tailW = w * 0.24;
        tailInset = w * 0.06;
      }

      // Reactive taillights (bright red on braking)
      ctx.fillStyle = car.isBraking ? "#ff1728" : "#d92b38";
      ctx.fillRect(x + tailInset, tailY, tailW, tailH);
      ctx.fillRect(x + w - tailInset - tailW, tailY, tailW, tailH);

      if (car.isBraking && w > 12) {
        ctx.fillStyle = "#ffe0dc";
        ctx.fillRect(x + tailInset + tailW * 0.18, tailY + tailH * 0.26, tailW * 0.64, Math.max(1, tailH * 0.36));
        ctx.fillRect(x + w - tailInset - tailW * 0.82, tailY + tailH * 0.26, tailW * 0.64, Math.max(1, tailH * 0.36));
      }

      if ((atmo.lampLight > 0.22 || car.isBraking) && w > 14) {
        const glowA = car.isBraking
          ? Math.min(0.78, 0.44 + atmo.lampLight * 0.28)
          : 0.20 + atmo.lampLight * 0.24;
        const glowMul = car.isBraking ? 1.25 : 0.85;
        ctx.fillStyle = `rgba(255, 38, 48, ${glowA.toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(x + tailInset + tailW * 0.5, tailY + tailH * 0.5, tailW * glowMul, tailH * (car.isBraking ? 2.1 : 1.6), 0, 0, Math.PI * 2);
        ctx.ellipse(x + w - tailInset - tailW * 0.5, tailY + tailH * 0.5, tailW * glowMul, tailH * (car.isBraking ? 2.1 : 1.6), 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Blinking amber turn signal indicator when changing lane
      if (car.signalDir !== 0 && Math.floor(time * 7) % 2 === 0) {
        const sigX = car.signalDir < 0 ? x + w * 0.03 : x + w * 0.88;
        ctx.fillStyle = "#ffb81c";
        ctx.beginPath();
        ctx.arc(sigX + w * 0.045, tailY + tailH * 0.5, Math.max(2.5, w * 0.052), 0, Math.PI * 2);
        ctx.fill();
      }

      if (needsAlpha) ctx.restore();
    }

    drawPlayerCar(state, atmo, time, playerProj, duskBoost) {
      // Nomad '86 — Grounded classic desert highway cruiser in sunlit desert-copper / burgundy-terracotta
      const ctx = this.ctx;
      const halfH = this.height * 0.5;

      const carW = Config.PLAYER_WIDTH * playerProj.scale * halfH;
      const scale = carW / 196;
      const carH = 88 * scale;
      const baseX = playerProj.x;
      const bounce = Math.sin(time * 26) * (state.offroad ? 3.2 : 0.6) * (state.speedRatio > 0.1 ? 1 : 0);

      // Smooth suspension squat on Overdrive (+4.0) and rear lift on Braking (-4.0)
      const targetSusp = state.isBoosting ? 4.0 : (state.isBraking ? -4.0 : 0);
      if (state.dt > 0) {
        this.suspOffset += (targetSusp - this.suspOffset) * Math.min(1, state.dt * 12);
      }
      const suspY = this.suspOffset * scale;
      const baseY = playerProj.y + bounce;
      const tilt = state.steerAngle * 0.075 + (state.crashSpin || 0);

      // Smooth 3/4 steering perspective shift on upper cabin & fastback glass
      const cabShift = -state.steerAngle * 8.0 * scale;

      this.lastPlayerScreen.x = baseX;
      this.lastPlayerScreen.y = baseY;
      this.lastPlayerScreen.w = carW;
      this.lastPlayerScreen.h = carH;

      ctx.save();
      ctx.translate(baseX, baseY);
      ctx.rotate(tilt);

      // Warm halogen headlight beams ahead on the road during dusk/sunset or tunnels
      const beamAlpha = Math.max(atmo.headlightAlpha, this.tunnelFade * 0.45);
      if (beamAlpha > 0.05) {
        const beamH = 250 * scale;
        const beamGrad = ctx.createLinearGradient(0, -carH, 0, -carH - beamH);
        beamGrad.addColorStop(0, `rgba(255, 240, 206, ${(beamAlpha * 0.42).toFixed(2)})`);
        beamGrad.addColorStop(1, "rgba(255, 240, 206, 0)");
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(-carW * 0.36, -carH * 0.65);
        ctx.lineTo(-carW * 1.40, -carH - beamH);
        ctx.lineTo(-carW * 0.08, -carH - beamH);
        ctx.lineTo(-carW * 0.16, -carH * 0.65);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(carW * 0.36, -carH * 0.65);
        ctx.lineTo(carW * 1.40, -carH - beamH);
        ctx.lineTo(carW * 0.08, -carH - beamH);
        ctx.lineTo(carW * 0.16, -carH * 0.65);
        ctx.closePath();
        ctx.fill();
      }

      // Subtle dusk / brake taillight reflection on asphalt
      const db = duskBoost || 1;
      if (atmo.lampLight > 0.25 || state.isBraking || db > 1.08) {
        const refA = Math.min(0.42, (state.isBraking ? 0.32 : (0.10 + atmo.lampLight * 0.18)) * db);
        ctx.fillStyle = `rgba(255, 36, 46, ${refA.toFixed(2)})`;
        ctx.fillRect(-carW * 0.38, 4 * scale, carW * 0.76, (state.isBraking ? 34 : 22) * scale);
      }

      // Grounded sunlit desert shadow under chassis (NO neon underglow)
      ctx.fillStyle = "rgba(18, 12, 8, 0.58)";
      ctx.beginPath();
      ctx.ellipse(0, 4 * scale, carW * 0.54, 10 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rear tires (planted on asphalt while sprung chassis squats/lifts)
      ctx.fillStyle = "#121316";
      roundRect(ctx, -carW * 0.48, -28 * scale, 32 * scale, 30 * scale, 6 * scale);
      ctx.fill();
      roundRect(ctx, carW * 0.48 - 32 * scale, -28 * scale, 32 * scale, 30 * scale, 6 * scale);
      ctx.fill();

      // Apply suspension squat/lift to sprung chassis
      ctx.save();
      ctx.translate(0, suspY);

      // Subtle 3/4 side-fender reveal when steering
      if (Math.abs(state.steerAngle) > 0.14) {
        const flankW = Math.min(16, Math.abs(state.steerAngle) * 15) * scale;
        const onLeft = state.steerAngle > 0;
        ctx.fillStyle = "#7a2a1d";
        ctx.beginPath();
        if (onLeft) {
          ctx.moveTo(-carW * 0.47, -20 * scale);
          ctx.lineTo(-carW * 0.49 - flankW, -38 * scale);
          ctx.lineTo(-carW * 0.39 - flankW * 0.6, -58 * scale);
          ctx.lineTo(-carW * 0.39, -59 * scale);
        } else {
          ctx.moveTo(carW * 0.47, -20 * scale);
          ctx.lineTo(carW * 0.49 + flankW, -38 * scale);
          ctx.lineTo(carW * 0.39 + flankW * 0.6, -58 * scale);
          ctx.lineTo(carW * 0.39, -59 * scale);
        }
        ctx.closePath();
        ctx.fill();
      }

      // Lower rear valence
      ctx.fillStyle = "#251c1a";
      roundRect(ctx, -carW * 0.44, -30 * scale, carW * 0.88, 22 * scale, 6 * scale);
      ctx.fill();

      // Main classic sculpted Nomad '86 body (desert-copper / sunlit terracotta-burgundy)
      const bodyGrad = ctx.createLinearGradient(0, -carH, 0, -16 * scale);
      bodyGrad.addColorStop(0, "#e68a62");
      bodyGrad.addColorStop(0.26, "#c95335");
      bodyGrad.addColorStop(0.62, "#9e3322");
      bodyGrad.addColorStop(1, "#621d15");
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(-carW * 0.47, -22 * scale);
      ctx.lineTo(-carW * 0.49, -42 * scale);
      ctx.lineTo(-carW * 0.41 + cabShift * 0.35, -59 * scale);
      ctx.lineTo(carW * 0.41 + cabShift * 0.35, -59 * scale);
      ctx.lineTo(carW * 0.49, -42 * scale);
      ctx.lineTo(carW * 0.47, -22 * scale);
      ctx.closePath();
      ctx.fill();

      // Classic cream pinstripe along shoulder line
      ctx.fillStyle = "#f4e5c8";
      ctx.fillRect(-carW * 0.46, -50 * scale, carW * 0.92, 2.5 * scale);

      // Cabin roof & fastback rear window (shifted by cabShift for 3/4 perspective)
      ctx.fillStyle = "#b54229";
      ctx.beginPath();
      ctx.moveTo(-carW * 0.38 + cabShift * 0.4, -58 * scale);
      ctx.lineTo(-carW * 0.28 + cabShift, -carH);
      ctx.lineTo(carW * 0.28 + cabShift, -carH);
      ctx.lineTo(carW * 0.38 + cabShift * 0.4, -58 * scale);
      ctx.closePath();
      ctx.fill();

      // Roof sunlit specular edge
      ctx.fillStyle = "rgba(255, 232, 206, 0.45)";
      ctx.fillRect(-carW * 0.25 + cabShift, -carH + 1 * scale, carW * 0.50, 3 * scale);

      // Fastback rear glass
      ctx.fillStyle = "#192330";
      ctx.beginPath();
      ctx.moveTo(-carW * 0.31 + cabShift * 0.45, -60 * scale);
      ctx.lineTo(-carW * 0.23 + cabShift * 0.95, -carH + 6 * scale);
      ctx.lineTo(carW * 0.23 + cabShift * 0.95, -carH + 6 * scale);
      ctx.lineTo(carW * 0.31 + cabShift * 0.45, -60 * scale);
      ctx.closePath();
      ctx.fill();

      // Subtle classic rear louvers / defroster lines across fastback glass
      ctx.strokeStyle = "rgba(218, 226, 236, 0.22)";
      ctx.lineWidth = Math.max(1, 1.3 * scale);
      for (let lv = 1; lv <= 4; lv++) {
        const t = lv / 5;
        const ly = -60 * scale - t * (carH - 66 * scale);
        const halfSpan = (0.30 - t * 0.07) * carW;
        const sh = cabShift * (0.45 + t * 0.5);
        ctx.beginPath();
        ctx.moveTo(-halfSpan + sh, ly);
        ctx.lineTo(halfSpan + sh, ly);
        ctx.stroke();
      }

      // Classic rear taillight housing panel
      ctx.fillStyle = "#221b1a";
      roundRect(ctx, -carW * 0.45, -47 * scale, carW * 0.90, 14 * scale, 3 * scale);
      ctx.fill();

      // Classic rectangular red & amber taillights
      const brakeBoost = state.isBraking ? 1 : 0;
      if (brakeBoost) {
        ctx.fillStyle = "rgba(255, 32, 42, 0.55)";
        ctx.beginPath();
        ctx.ellipse(-carW * 0.32, -40 * scale, carW * 0.20, 14 * scale, 0, 0, Math.PI * 2);
        ctx.ellipse(carW * 0.32, -40 * scale, carW * 0.20, 14 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = brakeBoost ? "#ff1d2e" : "#cc2630";
      roundRect(ctx, -carW * 0.43, -45 * scale, carW * 0.23, 10 * scale, 2 * scale);
      ctx.fill();
      roundRect(ctx, carW * 0.20, -45 * scale, carW * 0.23, 10 * scale, 2 * scale);
      ctx.fill();

      // Inner amber turn lens segments
      ctx.fillStyle = brakeBoost ? "#ffcb78" : "#d98b2b";
      ctx.fillRect(-carW * 0.20, -45 * scale, carW * 0.05, 10 * scale);
      ctx.fillRect(carW * 0.15, -45 * scale, carW * 0.05, 10 * scale);

      if (brakeBoost) {
        ctx.fillStyle = "#ffe6e4";
        ctx.fillRect(-carW * 0.40, -42 * scale, carW * 0.17, 3.5 * scale);
        ctx.fillRect(carW * 0.23, -42 * scale, carW * 0.17, 3.5 * scale);
      }

      // Arizona license plate ("AZ 86")
      ctx.fillStyle = "#f2e5cb";
      roundRect(ctx, -carW * 0.11, -45 * scale, carW * 0.22, 11 * scale, 2 * scale);
      ctx.fill();
      ctx.fillStyle = "#8a412d";
      ctx.fillRect(-carW * 0.095, -44 * scale, carW * 0.19, 2.5 * scale);

      // Polished chrome rear bumper
      const chromeGrad = ctx.createLinearGradient(0, -32 * scale, 0, -21 * scale);
      chromeGrad.addColorStop(0, "#f5f3ee");
      chromeGrad.addColorStop(0.45, "#b8b4ac");
      chromeGrad.addColorStop(1, "#6c6862");
      ctx.fillStyle = chromeGrad;
      roundRect(ctx, -carW * 0.48, -32 * scale, carW * 0.96, 10 * scale, 4 * scale);
      ctx.fill();

      // Twin realistic chrome exhaust tips + subtle warm Overdrive shimmer
      const exOffsets = [-carW * 0.26, carW * 0.26];
      for (const ex of exOffsets) {
        ctx.fillStyle = "#c8c5be";
        ctx.beginPath();
        ctx.arc(ex, -16 * scale, 6.5 * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#161414";
        ctx.beginPath();
        ctx.arc(ex, -16 * scale, 4.2 * scale, 0, Math.PI * 2);
        ctx.fill();

        if (state.isBoosting) {
          const flicker = 0.80 + 0.22 * Math.sin(time * 62 + ex * 0.5);
          const flameLen = (24 + state.speedRatio * 14) * scale * flicker;
          const fGrad = ctx.createRadialGradient(ex, -15 * scale, 1.5, ex, -15 * scale + flameLen * 0.35, flameLen);
          fGrad.addColorStop(0, "rgba(255, 248, 224, 0.95)");
          fGrad.addColorStop(0.42, "rgba(255, 178, 72, 0.68)");
          fGrad.addColorStop(1, "rgba(232, 102, 42, 0)");
          ctx.fillStyle = fGrad;
          ctx.beginPath();
          ctx.moveTo(ex - 6.5 * scale, -15 * scale);
          ctx.lineTo(ex, -15 * scale + flameLen * 0.78);
          ctx.lineTo(ex + 6.5 * scale, -15 * scale);
          ctx.closePath();
          ctx.fill();
        }
      }

      ctx.restore(); // end suspension translate
      ctx.restore(); // end player car transform
    }

    drawHoodView(state, atmo, baseCurve) {
      // Immersive 1st-person Nomad '86 hood & lower windshield frame (>78% open view!)
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;

      const bounce = Math.sin(state.time * 26) * (state.offroad ? 4.2 : 0.7) * (state.speedRatio > 0.08 ? 1 : 0);
      const targetSusp = state.isBoosting ? 5.5 : (state.isBraking ? -4.5 : 0);
      if (state.dt > 0) {
        this.suspOffset += (targetSusp - this.suspOffset) * Math.min(1, state.dt * 10);
      }

      const steerShift = -state.steerAngle * Math.min(28, W * 0.025);
      const hoodTilt = state.steerAngle * 0.022 + (state.crashSpin || 0) * 0.35;
      const hoodH = Math.min(H * 0.21, 178);
      const hoodTopY = H - hoodH + bounce + this.suspOffset * 0.85;
      const dashY = H - Math.min(H * 0.055, 44) + bounce * 0.6;

      // Ambient tint on Nomad '86 terracotta-copper paint
      const paintTop = mix([218, 106, 68], atmo.sunGlow, 0.16);
      const paintMid = mix([172, 66, 42], atmo.fog, 0.10);
      const paintDark = [98, 34, 24];

      ctx.save();
      ctx.translate(W * 0.5 + steerShift, H);
      ctx.rotate(hoodTilt);
      ctx.translate(-W * 0.5, -H);

      // Left & right subtle side-mirror silhouettes at far edges
      const mirY = H - hoodH * 0.72;
      const mirW = Math.min(54, W * 0.052);
      const mirH = Math.min(34, H * 0.048);
      ctx.fillStyle = "rgba(22, 18, 16, 0.88)";
      roundRect(ctx, -10, mirY, mirW, mirH, 10);
      ctx.fill();
      roundRect(ctx, W - mirW + 10, mirY, mirW, mirH, 10);
      ctx.fill();

      // Main sculpted Nomad '86 hood in perspective
      const frontHalfW = Math.min(W * 0.28, 320);
      const baseHalfW = Math.min(W * 0.49, 620);
      const cx = W * 0.5;

      const hoodGrad = ctx.createLinearGradient(0, hoodTopY, 0, dashY + 24);
      hoodGrad.addColorStop(0, rgb(paintTop));
      hoodGrad.addColorStop(0.45, rgb(paintMid));
      hoodGrad.addColorStop(1, rgb(paintDark));

      ctx.fillStyle = hoodGrad;
      ctx.beginPath();
      ctx.moveTo(cx - baseHalfW, dashY + 22);
      ctx.quadraticCurveTo(cx - baseHalfW * 0.86, hoodTopY + hoodH * 0.22, cx - frontHalfW, hoodTopY + 8);
      ctx.quadraticCurveTo(cx, hoodTopY - 8, cx + frontHalfW, hoodTopY + 8);
      ctx.quadraticCurveTo(cx + baseHalfW * 0.86, hoodTopY + hoodH * 0.22, cx + baseHalfW, dashY + 22);
      ctx.closePath();
      ctx.fill();

      // Subtle sunlit specular sheen that shifts gently with steering & road curves
      const specOffset = Math.max(-frontHalfW * 0.65, Math.min(frontHalfW * 0.65, (baseCurve * 26 - state.steerAngle * 55)));
      const specGrad = ctx.createLinearGradient(cx + specOffset - 120, hoodTopY, cx + specOffset + 120, hoodTopY);
      specGrad.addColorStop(0, "rgba(255, 240, 214, 0)");
      specGrad.addColorStop(0.5, `rgba(255, 244, 222, ${(0.24 - atmo.lampLight * 0.14).toFixed(2)})`);
      specGrad.addColorStop(1, "rgba(255, 240, 214, 0)");
      ctx.fillStyle = specGrad;
      ctx.beginPath();
      ctx.moveTo(cx - baseHalfW * 0.72, dashY + 8);
      ctx.lineTo(cx - frontHalfW * 0.88, hoodTopY + 8);
      ctx.lineTo(cx + frontHalfW * 0.88, hoodTopY + 8);
      ctx.lineTo(cx + baseHalfW * 0.72, dashY + 8);
      ctx.closePath();
      ctx.fill();

      // Twin raised classic hood creases converging toward the nose
      ctx.strokeStyle = "rgba(255, 224, 188, 0.34)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - baseHalfW * 0.42, dashY + 4);
      ctx.lineTo(cx - frontHalfW * 0.56, hoodTopY + 4);
      ctx.moveTo(cx + baseHalfW * 0.42, dashY + 4);
      ctx.lineTo(cx + frontHalfW * 0.56, hoodTopY + 4);
      ctx.stroke();

      ctx.strokeStyle = "rgba(52, 16, 10, 0.38)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - baseHalfW * 0.42 - 3, dashY + 4);
      ctx.lineTo(cx - frontHalfW * 0.56 - 2, hoodTopY + 5);
      ctx.moveTo(cx + baseHalfW * 0.42 + 3, dashY + 4);
      ctx.lineTo(cx + frontHalfW * 0.56 + 2, hoodTopY + 5);
      ctx.stroke();

      // Subtle classic cream center-hood accent stripe
      ctx.fillStyle = "rgba(244, 229, 200, 0.38)";
      ctx.beginPath();
      ctx.moveTo(cx - 5, dashY + 6);
      ctx.lineTo(cx - 2.5, hoodTopY + 1);
      ctx.lineTo(cx + 2.5, hoodTopY + 1);
      ctx.lineTo(cx + 5, dashY + 6);
      ctx.closePath();
      ctx.fill();

      // Lower cowl & tucked windshield wiper blades
      ctx.fillStyle = "#171413";
      ctx.beginPath();
      ctx.moveTo(-40, H + 40);
      ctx.lineTo(-40, dashY + 6);
      ctx.quadraticCurveTo(cx, dashY - 12, W + 40, dashY + 6);
      ctx.lineTo(W + 40, H + 40);
      ctx.closePath();
      ctx.fill();

      // Subtle dash top edge rim
      ctx.strokeStyle = "rgba(244, 226, 202, 0.14)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-20, dashY + 6);
      ctx.quadraticCurveTo(cx, dashY - 11, W + 20, dashY + 6);
      ctx.stroke();

      // Tucked wiper blades resting along lower windshield cowl
      ctx.strokeStyle = "#2b2725";
      ctx.lineWidth = 3.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cx - baseHalfW * 0.46, dashY - 2);
      ctx.lineTo(cx - baseHalfW * 0.08, dashY - 8);
      ctx.moveTo(cx + baseHalfW * 0.04, dashY - 4);
      ctx.lineTo(cx + baseHalfW * 0.42, dashY - 9);
      ctx.stroke();

      ctx.restore();
    }

    drawParticlesAndSpeedLines(particles, state) {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;

      // Subtle translucent airflow / slipstream ribbons streaming from drafted vehicle
      if (state.isDrafting && this.draftCarScreen) {
        const dc = this.draftCarScreen;
        const ps = this.lastPlayerScreen;
        const strength = state.draftStrength || 0.6;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 242, 218, ${(0.18 + strength * 0.22).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const side = i < 3 ? -1 : 1;
          const laneIdx = i % 3;
          const phase = (state.time * (3.0 + laneIdx * 0.5) + i * 0.31) % 1;
          const t0 = phase * 0.68;
          const t1 = Math.min(1, t0 + 0.34);

          const startX = dc.x + side * dc.w * (0.42 + laneIdx * 0.08);
          const startY = dc.y - dc.h * (0.28 + laneIdx * 0.20);
          const endX = ps.x + side * ps.w * (0.34 + laneIdx * 0.14);
          const endY = ps.y - ps.h * (0.20 + laneIdx * 0.16);

          const x0 = startX + (endX - startX) * t0;
          const y0 = startY + (endY - startY) * t0;
          const x1 = startX + (endX - startX) * t1;
          const y1 = startY + (endY - startY) * t1;
          const cx = (x0 + x1) * 0.5 + side * 12 * (1 - t0);
          const cy = (y0 + y1) * 0.5 - 5;

          ctx.moveTo(x0, y0);
          ctx.quadraticCurveTo(cx, cy, x1, y1);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Very subtle crisp outer-edge wind streaks only above ~155 km/h (speedRatio >= 1.0) or Overdrive
      const windIntensity = state.isBoosting
        ? 0.48
        : Math.max(0, (state.speedRatio - 0.96) / 0.22) * 0.34;

      if (windIntensity > 0.04) {
        const cx = W * 0.5;
        const cy = H * 0.48;
        const maxR = Math.hypot(W, H) * 0.58;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 246, 232, ${(0.28 * windIntensity).toFixed(2)})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (let i = 0; i < this.windLines.length; i++) {
          const line = this.windLines[i];
          const prog = (line.phase + state.time * line.speed) % 1;
          const rStart = maxR * (0.56 + prog * 0.36);
          const rEnd = rStart + maxR * line.len * (0.65 + prog * 0.55);
          ctx.moveTo(cx + line.cos * rStart, cy + line.sin * rStart * 0.78);
          ctx.lineTo(cx + line.cos * rEnd, cy + line.sin * rEnd * 0.78);
        }
        ctx.stroke();
        ctx.restore();
      }

      if (particles.length > 0) {
        // Pass 1: Soft tire-smoke puffs & tumbling crash debris
        let hasAdditive = false;
        for (let i = 0; i < particles.length; i++) {
          const pt = particles[i];
          if (pt.type === "smoke") {
            const lifeRatio = Math.max(0, pt.life / pt.maxLife);
            const alpha = lifeRatio * 0.32;
            const radius = pt.size * (1.85 - lifeRatio * 0.85);
            ctx.fillStyle = `rgba(${pt.r}, ${pt.g}, ${pt.b}, ${alpha.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
            ctx.fill();
          } else if (pt.type === "debris") {
            const lifeRatio = Math.max(0, pt.life / pt.maxLife);
            ctx.fillStyle = `rgba(${pt.r}, ${pt.g}, ${pt.b}, ${Math.min(1, lifeRatio * 1.4).toFixed(2)})`;
            const sz = pt.size;
            ctx.fillRect(pt.x - sz * 0.5, pt.y - sz * 0.5, sz, sz * 0.7);
          } else {
            hasAdditive = true;
          }
        }

        // Pass 2: Additive sparks & warm overdrive embers
        if (hasAdditive) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.lineCap = "round";
          for (let i = 0; i < particles.length; i++) {
            const pt = particles[i];
            if (pt.type === "smoke" || pt.type === "debris") continue;
            const alpha = Math.max(0, pt.life / pt.maxLife);
            const streakScale = pt.type === "ember" ? 0.036 : 0.028;
            const tx = pt.x - pt.vx * streakScale;
            const ty = pt.y - pt.vy * streakScale;
            ctx.strokeStyle = `rgba(${pt.r}, ${pt.g}, ${pt.b}, ${alpha.toFixed(2)})`;
            ctx.lineWidth = Math.max(1.2, pt.size * (0.45 + 0.55 * alpha));
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y);
            ctx.lineTo(tx, ty);
            ctx.stroke();

            if (alpha > 0.45) {
              ctx.fillStyle = `rgba(255, 248, 232, ${(alpha * 0.7).toFixed(2)})`;
              ctx.fillRect(pt.x - 1, pt.y - 1, 2, 2);
            }
          }
          ctx.restore();
        }
      }

      // Very subtle warm sunlit amber overdrive edge glow
      if (state.isBoosting) {
        const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.40, W * 0.5, H * 0.5, Math.max(W, H) * 0.74);
        vig.addColorStop(0, "rgba(245, 166, 35, 0)");
        vig.addColorStop(1, "rgba(245, 166, 35, 0.14)");
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, W, H);
      }
    }

    render(road, state, particles) {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;
      const pad = 76; // Generous overscan for camera roll + shake
      const atmo = road.getAtmosphere(state.distanceKm);
      const isHood = state.cameraMode === "hood";

      if (state.dt > 0) {
        const targetTunnel = state.inTunnel ? 1 : 0;
        this.tunnelFade += (targetTunnel - this.tunnelFade) * Math.min(1, state.dt * 7.5);
      }
      const duskBoost = 1 + this.tunnelFade * 0.35;
      this.draftCarScreen = null;

      const fovDeg = Config.BASE_FOV + (Config.BOOST_FOV - Config.BASE_FOV) * Math.min(1, state.fovBlend);
      const camD = 1 / Math.tan((fovDeg * 0.5 * Math.PI) / 180);

      // 1st-person hood camera sits closer to nose, lower height, and centered on car
      const cameraZ = isHood
        ? Math.max(0, state.playerZ - 260)
        : Math.max(0, state.playerZ - Config.PLAYER_Z_OFFSET);
      const baseSeg = road.getSegmentByZ(cameraZ);
      if (!baseSeg) return atmo.name;

      const basePercent = (cameraZ - baseSeg.z1) / Config.SEGMENT_LENGTH;
      const camRoadY = road.sampleY(cameraZ);
      const camY = camRoadY + (isHood ? 470 : Config.CAMERA_HEIGHT);
      const camX = state.playerX * Config.ROAD_HALF_WIDTH * (isHood ? 0.96 : 0.72);
      const camXNorm = camX / Config.ROAD_HALF_WIDTH;

      // Dynamic Horizon Pitch based on current road slope
      const slope = (baseSeg.y2 - baseSeg.y1) / Config.SEGMENT_LENGTH;
      const targetPitch = Math.max(-0.50, Math.min(0.50, slope * 1.15));
      // Subtle Camera Roll into curves (±2.0° max)
      const maxRollRad = (2.0 * Math.PI) / 180;
      const targetRoll = Math.max(
        -maxRollRad,
        Math.min(maxRollRad, -(baseSeg.curve * 0.010 * state.speedRatio + state.steerAngle * 0.007))
      );

      if (state.dt > 0) {
        const pitchRate = 1 - Math.exp(-state.dt * 5.2);
        const rollRate = 1 - Math.exp(-state.dt * 6.0);
        this.smoothPitch += (targetPitch - this.smoothPitch) * pitchRate;
        this.smoothRoll += (targetRoll - this.smoothRoll) * rollRate;
      }

      const pitchPx = Math.max(-H * 0.11, Math.min(H * 0.11, this.smoothPitch * H * 0.22));
      const horizonY = H * 0.50 + pitchPx;

      ctx.save();

      // Apply camera roll around viewport center
      if (Math.abs(this.smoothRoll) > 0.0004) {
        ctx.translate(W * 0.5, H * 0.5);
        ctx.rotate(this.smoothRoll);
        ctx.translate(-W * 0.5, -H * 0.5);
      }

      if (state.shake > 0.05) {
        const sx = Math.max(-20, Math.min(20, (Math.random() - 0.5) * state.shake * 16));
        const sy = Math.max(-16, Math.min(16, (Math.random() - 0.5) * state.shake * 12));
        ctx.translate(sx, sy);
      }

      this.drawSkyAndBackdrop(atmo, baseSeg.curve, state.speedRatio, state.time, state.dt, horizonY, pitchPx, pad);

      // Forward projection pass
      let x = 0;
      let dx = -(baseSeg.curve * basePercent);
      let maxy = H + pad;
      const backSegs = [];
      let playerCurveX = 0;
      let playerRoadY = road.sampleY(state.playerZ);
      let foundPlayerSeg = false;

      const nearZ = cameraZ + 20;

      for (let n = 0; n < Config.DRAW_DISTANCE; n++) {
        const seg = road.getSegmentByIndex(baseSeg.index + n);
        if (!seg) break;

        const curveX1 = x;
        const curveX2 = x + dx;

        const isPlayerSeg = seg.z1 <= state.playerZ && seg.z2 > state.playerZ;
        if (isPlayerSeg) {
          const pPct = (state.playerZ - seg.z1) / Config.SEGMENT_LENGTH;
          playerCurveX = curveX1 + (curveX2 - curveX1) * pPct;
          playerRoadY = seg.y1 + (seg.y2 - seg.y1) * pPct;
          foundPlayerSeg = true;
        }

        let z1 = seg.z1;
        let y1 = seg.y1;
        let x1 = curveX1;
        if (z1 < nearZ) {
          if (seg.z2 <= nearZ) {
            x += dx;
            dx += seg.curve;
            continue;
          }
          const tNear = (nearZ - seg.z1) / Config.SEGMENT_LENGTH;
          z1 = nearZ;
          y1 = seg.y1 + (seg.y2 - seg.y1) * tNear;
          x1 = curveX1 + (curveX2 - curveX1) * tNear;
        }

        const p1 = this.project(x1, y1, z1, camX, camY, cameraZ, camD, pitchPx);
        const p2 = this.project(curveX2, seg.y2, seg.z2, camX, camY, cameraZ, camD, pitchPx);

        x += dx;
        dx += seg.curve;

        if (!p1 || !p2) continue;

        const fogFactor = Math.exp(-Math.pow(n / Config.DRAW_DISTANCE, 2) * Config.FOG_DENSITY);
        const clipY = maxy;
        const occluded = p2.y >= maxy || p2.y >= p1.y;
        const drawTunnel = !occluded && !!seg.isTunnel;
        const drawGuardrail = !occluded && !seg.isTunnel && n < 145;
        const hasSprites =
          (seg.props && seg.props.length > 0) ||
          (seg.cars && seg.cars.length > 0) ||
          (!isHood && isPlayerSeg);

        if (hasSprites || drawGuardrail || drawTunnel) {
          backSegs.push({ seg, p1, p2, curveX1, curveX2, clipY, fogFactor, isPlayerSeg, drawGuardrail, drawTunnel });
        }

        if (occluded) {
          seg.clip = maxy;
          continue;
        }

        // Desert sand / ochre verge terrain
        const grassColor = mix(atmo.fog, seg.light ? atmo.grassLight : atmo.grassDark, fogFactor);
        ctx.fillStyle = rgb(grassColor);
        ctx.fillRect(-pad, p2.y, W + pad * 2, p1.y - p2.y + 1);

        // Dusty gravel road shoulder
        const shColor = mix(atmo.fog, seg.light ? atmo.rumbleLight : atmo.rumbleDark, fogFactor * 0.92);
        this.drawQuad(p1.x, p1.y, p1.w * 1.16, p2.x, p2.y, p2.w * 1.16, rgb(shColor));

        // Asphalt edge lip
        const lipCol = mix(atmo.fog, seg.light ? atmo.roadDark : atmo.roadLight, fogFactor * 0.85);
        this.drawQuad(p1.x, p1.y, p1.w * 1.05, p2.x, p2.y, p2.w * 1.05, rgb(lipCol));

        // Main weathered grey asphalt (deeper shaded tone inside rock-cut tunnels)
        const rawRoad = seg.light ? atmo.roadLight : atmo.roadDark;
        const roadBase = seg.isTunnel
          ? [Math.round(rawRoad[0] * 0.68), Math.round(rawRoad[1] * 0.66), Math.round(rawRoad[2] * 0.64)]
          : rawRoad;
        const roadCol = mix(atmo.fog, roadBase, fogFactor);
        this.drawQuad(p1.x, p1.y, p1.w, p2.x, p2.y, p2.w, rgb(roadCol));

        // Warm sodium overhead light reflection band inside canyon tunnels every 4 segments
        if (seg.isTunnel && seg.index % 4 === 0 && n < 110) {
          const ledRefA = (0.18 * fogFactor).toFixed(3);
          this.drawQuad(p1.x, p1.y, p1.w * 0.72, p2.x, p2.y, p2.w * 0.72, `rgba(255, 206, 128, ${ledRefA})`);
        }

        // Golden checkered RECORDE line across the asphalt at saved bestDist
        if (state.recordLineZ > 0 && seg.z1 <= state.recordLineZ && seg.z2 > state.recordLineZ) {
          const glowCol = `rgba(245, 184, 58, ${(0.88 * fogFactor).toFixed(2)})`;
          this.drawQuad(p1.x, p1.y, p1.w * 1.02, p2.x, p2.y, p2.w * 1.02, glowCol);

          const cols = 8;
          const midX = (p1.x + p2.x) * 0.5;
          const midY = (p1.y + p2.y) * 0.5;
          const midW = (p1.w + p2.w) * 0.5;
          for (let c = 0; c < cols; c++) {
            const f0 = -1 + (c / cols) * 2;
            const f1 = -1 + ((c + 1) / cols) * 2;
            const fc = (f0 + f1) * 0.5;
            const hw1 = p1.w / cols;
            const hwm = midW / cols;
            const hw2 = p2.w / cols;
            if (c % 2 === 0) {
              this.drawQuad(p1.x + p1.w * fc, p1.y, hw1, midX + midW * fc, midY, hwm, "#22170a");
            } else {
              this.drawQuad(midX + midW * fc, midY, hwm, p2.x + p2.w * fc, p2.y, hw2, "#22170a");
            }
          }

          if (p1.w > 46) {
            ctx.save();
            ctx.fillStyle = "#fff5d6";
            ctx.font = `900 italic ${Math.max(10, Math.floor(p1.w * 0.14))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "bottom";
            ctx.fillText("RECORDE", p1.x, p2.y - Math.max(3, p1.w * 0.03));
            ctx.restore();
          }
        }

        // Subtle asphalt wheel-track wear sheen in the 4 lanes (1 batched fill per segment)
        if (n < 95) {
          const wearA = (0.075 * fogFactor).toFixed(3);
          ctx.fillStyle = `rgba(0, 0, 0, ${wearA})`;
          ctx.beginPath();
          const yBot = p1.y + 0.6;
          for (let l = 0; l < 4; l++) {
            const lc = Config.LANE_CENTERS[l];
            const tw1 = p1.w * 0.13;
            const tw2 = p2.w * 0.13;
            const cx1 = p1.x + p1.w * lc;
            const cx2 = p2.x + p2.w * lc;
            ctx.moveTo(cx1 - tw1, yBot);
            ctx.lineTo(cx1 + tw1, yBot);
            ctx.lineTo(cx2 + tw2, p2.y);
            ctx.lineTo(cx2 - tw2, p2.y);
            ctx.closePath();
          }
          ctx.fill();
        }

        // Solid outer white highway edge lines
        const edgeCol = rgb(mix(atmo.fog, atmo.laneLine, fogFactor), 0.88);
        this.drawQuad(p1.x - p1.w * 0.96, p1.y, p1.w * 0.018, p2.x - p2.w * 0.96, p2.y, p2.w * 0.018, edgeCol);
        this.drawQuad(p1.x + p1.w * 0.96, p1.y, p1.w * 0.018, p2.x + p2.w * 0.96, p2.y, p2.w * 0.018, edgeCol);

        // Dashed 4-lane dividers (white lane dividers + warm yellow center divider)
        if (seg.light) {
          const whiteLine = rgb(mix(atmo.fog, atmo.laneLine, fogFactor), 0.90);
          const yellowLine = rgb(mix(atmo.fog, atmo.centerLine, fogFactor), 0.94);
          this.drawQuad(p1.x - p1.w * 0.5, p1.y, p1.w * 0.016, p2.x - p2.w * 0.5, p2.y, p2.w * 0.016, whiteLine);
          this.drawQuad(p1.x, p1.y, p1.w * 0.021, p2.x, p2.y, p2.w * 0.021, yellowLine);
          this.drawQuad(p1.x + p1.w * 0.5, p1.y, p1.w * 0.016, p2.x + p2.w * 0.5, p2.y, p2.w * 0.016, whiteLine);
        }

        // Realistic warm amber/white highway cat's-eye reflectors (subtle in daytime, crisp at dusk/tunnels)
        if (seg.index % 3 === 0 && n < 105) {
          const refBoost = Math.max(0.28, atmo.lampLight * 0.9 + (seg.isTunnel ? 0.55 : 0));
          const dotAlpha = Math.min(0.92, refBoost * fogFactor);
          ctx.fillStyle = `rgba(248, 198, 92, ${dotAlpha.toFixed(2)})`;
          const dr = Math.max(1.2, p1.w * 0.014);
          ctx.fillRect(p1.x - dr * 0.5, p1.y - dr * 0.5, dr, dr);
        }

        maxy = p2.y;
      }

      // Compute player projection (for 3rd-person car) or set hood anchor for slipstream
      const playerWorldX = (foundPlayerSeg ? playerCurveX : 0) + state.playerX * Config.ROAD_HALF_WIDTH;
      const playerProj = isHood
        ? null
        : this.project(playerWorldX, playerRoadY, state.playerZ, camX, camY, cameraZ, camD, pitchPx);
      if (isHood) {
        this.lastPlayerScreen.x = W * 0.5;
        this.lastPlayerScreen.y = H * 0.92;
        this.lastPlayerScreen.w = W * 0.44;
        this.lastPlayerScreen.h = H * 0.16;
      }
      let playerDrawn = isHood;

      // Back-to-front pass for guardrails, tunnels, props, traffic cars, AND 3rd-person player car
      for (let i = backSegs.length - 1; i >= 0; i--) {
        const v = backSegs[i];
        const seg = v.seg;
        const needsClip = v.clipY < H + pad - 0.5;

        const drawSegCar = (car) => {
          const pct = Math.max(0, Math.min(1, (car.z - seg.z1) / Config.SEGMENT_LENGTH));
          const carWorldY = seg.y1 + (seg.y2 - seg.y1) * pct;
          const carCurveOffset = v.curveX1 + (v.curveX2 - v.curveX1) * pct;
          const carWorldX = carCurveOffset + car.x * Config.ROAD_HALF_WIDTH;
          const cp = this.project(carWorldX, carWorldY, car.z, camX, camY, cameraZ, camD, pitchPx);
          if (cp) {
            const carDusk = duskBoost + (seg.isTunnel ? 0.25 : 0);
            this.drawTrafficCar(car, cp.x, cp.y, cp.scale, atmo, state.time, v.fogFactor, camXNorm, carDusk, state.draftCarId);
          }
        };

        if (needsClip) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(-pad, -pad, W + pad * 2, v.clipY + pad);
          ctx.clip();
        }

        if (v.drawTunnel) {
          const prevSeg = road.getSegmentByIndex(seg.index - 1);
          const nextSeg = road.getSegmentByIndex(seg.index + 1);
          const isPortal = !prevSeg || !prevSeg.isTunnel || !nextSeg || !nextSeg.isTunnel;
          this.drawTunnelSegment(seg, v.p1, v.p2, atmo, v.fogFactor, isPortal);
        } else if (v.drawGuardrail) {
          this.drawGuardrailSegment(seg, v.p1, v.p2, atmo, v.fogFactor);
        }

        const hasCars = seg.cars && seg.cars.length > 0;
        if (hasCars && seg.cars.length > 1) {
          seg.cars.sort((a, b) => b.z - a.z);
        }

        if (seg.z1 > state.playerZ) {
          if (seg.props && seg.props.length > 0) {
            for (const prop of seg.props) {
              this.drawProp(prop, v.p1, atmo, v.fogFactor);
            }
          }
          if (hasCars) {
            for (const car of seg.cars) {
              drawSegCar(car);
            }
          }
        } else {
          if (hasCars) {
            for (const car of seg.cars) {
              if (car.z >= state.playerZ) drawSegCar(car);
            }
          }
          if (!playerDrawn && playerProj) {
            if (needsClip) ctx.restore();
            this.drawPlayerCar(state, atmo, state.time, playerProj, duskBoost);
            playerDrawn = true;
            if (needsClip) {
              ctx.save();
              ctx.beginPath();
              ctx.rect(-pad, -pad, W + pad * 2, v.clipY + pad);
              ctx.clip();
            }
          }
          if (hasCars) {
            for (const car of seg.cars) {
              if (car.z < state.playerZ) drawSegCar(car);
            }
          }
          if (seg.props && seg.props.length > 0) {
            for (const prop of seg.props) {
              this.drawProp(prop, v.p1, atmo, v.fogFactor);
            }
          }
        }

        if (needsClip) {
          ctx.restore();
        }
      }

      if (!playerDrawn && playerProj) {
        this.drawPlayerCar(state, atmo, state.time, playerProj, duskBoost);
      }

      // World particles, slipstream ribbons & subtle wind streaks
      this.drawParticlesAndSpeedLines(particles, state);

      ctx.restore();

      // 1st-person Nomad '86 hood & windshield cowl rendered crisp over viewport
      if (isHood) {
        this.drawHoodView(state, atmo, baseSeg.curve);
      }

      return atmo.name;
    }
  }

  window.Hyperway.Renderer = Renderer;
})();
