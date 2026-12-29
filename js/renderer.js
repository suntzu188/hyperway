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
      this.cityOffset = 0;

      // Smooth dynamic camera & suspension state
      this.smoothPitch = 0;
      this.smoothRoll = 0;
      this.suspOffset = 0;
      this.tunnelFade = 0;
      this.draftCarScreen = null;

      // Deterministic pooled midnight rain descriptors (rendered in 1 batched stroke)
      this.rainDrops = [];
      for (let i = 0; i < 72; i++) {
        this.rainDrops.push({
          x: ((i * 73.17) % 100) / 100,
          y: ((i * 39.71) % 100) / 100,
          len: 16 + (i % 5) * 6,
          speed: 1.55 + (i % 7) * 0.16,
          slant: -0.22 - (i % 3) * 0.04
        });
      }

      // Seeded stars
      this.stars = [];
      for (let i = 0; i < 85; i++) {
        this.stars.push({
          x: Math.random(),
          y: Math.random() * 0.56,
          r: 0.7 + Math.random() * 1.7,
          phase: Math.random() * Math.PI * 2
        });
      }

      // Seeded city skyline blocks (repeating tile)
      this.buildings = [];
      let bx = 0;
      while (bx < 1600) {
        const bw = 26 + ((bx * 37) % 52);
        const bh = 36 + ((bx * 73) % 138);
        const hasAntenna = (bx * 13) % 5 === 0;
        const winRows = Math.floor((bh - 12) / 14);
        const winCols = Math.max(2, Math.floor((bw - 8) / 10));
        this.buildings.push({ x: bx, w: bw, h: bh, hasAntenna, winRows, winCols });
        bx += bw + 6 + ((bx * 19) % 14);
      }

      // Fixed radial speed-line descriptors (radiate outward without spinning)
      this.speedLines = [];
      for (let i = 0; i < 24; i++) {
        const angle = (i / 24) * Math.PI * 2 + ((i * 37) % 10) * 0.018;
        this.speedLines.push({
          angle,
          cos: Math.cos(angle),
          sin: Math.sin(angle),
          phase: (i * 0.417) % 1,
          speed: 2.2 + ((i * 13) % 7) * 0.28,
          len: 0.16 + ((i * 17) % 5) * 0.035
        });
      }

      // Reusable offscreen sprite caches
      this.lampGlowCanvas = this.createLampGlowSprite();
      this.starCanvas = document.createElement("canvas");
      this.cityCanvas = document.createElement("canvas");
      this.cityCanvas.width = 1600;
      this.cityCanvas.height = 220;
      this.cityCacheKey = "";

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

    createLampGlowSprite() {
      const size = 128;
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const gctx = c.getContext("2d");
      const half = size * 0.5;
      const g = gctx.createRadialGradient(half, half, 1, half, half, half);
      g.addColorStop(0, "rgba(255, 228, 168, 0.9)");
      g.addColorStop(0.32, "rgba(255, 186, 98, 0.34)");
      g.addColorStop(1, "rgba(255, 186, 98, 0)");
      gctx.fillStyle = g;
      gctx.fillRect(0, 0, size, size);
      return c;
    }

    rebuildStarCache() {
      const w = Math.max(1, Math.ceil(this.width));
      const h = Math.max(1, Math.ceil(this.height * 0.62));
      this.starCanvas.width = w;
      this.starCanvas.height = h;
      const sctx = this.starCanvas.getContext("2d");
      sctx.clearRect(0, 0, w, h);
      for (const s of this.stars) {
        sctx.fillStyle = `rgba(255,255,255,${(0.55 + (s.r / 2.4) * 0.45).toFixed(2)})`;
        sctx.beginPath();
        sctx.arc(s.x * w, s.y * this.height, s.r, 0, Math.PI * 2);
        sctx.fill();
      }
    }

    ensureCityCache(atmo) {
      const lampQ = Math.round(atmo.lampLight * 20);
      const key = `${atmo.cityColor[0]},${atmo.cityColor[1]},${atmo.cityColor[2]}|${atmo.cityWindow[0]},${atmo.cityWindow[1]},${atmo.cityWindow[2]}|${lampQ}`;
      if (this.cityCacheKey === key) return;
      this.cityCacheKey = key;

      const cctx = this.cityCanvas.getContext("2d");
      const cw = this.cityCanvas.width;
      const ch = this.cityCanvas.height;
      cctx.clearRect(0, 0, cw, ch);

      const baseLine = ch - 26;
      const cityFill = rgb(atmo.cityColor);
      const antennaFill = rgb(atmo.cityWindow, 0.75);
      const winFill = rgb(atmo.cityWindow, 0.25 + atmo.lampLight * 0.45);

      for (const b of this.buildings) {
        const by = baseLine - b.h;
        cctx.fillStyle = cityFill;
        cctx.fillRect(b.x, by, b.w, b.h + 26);

        if (b.hasAntenna) {
          cctx.fillRect(b.x + b.w * 0.5 - 1, by - 16, 2, 16);
          cctx.fillStyle = antennaFill;
          cctx.fillRect(b.x + b.w * 0.5 - 1.5, by - 18, 3, 3);
        }

        cctx.fillStyle = winFill;
        for (let r = 0; r < b.winRows; r += 2) {
          for (let c = 0; c < b.winCols; c++) {
            if ((b.x + r * 7 + c * 13) % 3 === 0) continue;
            cctx.fillRect(b.x + 5 + c * 10, by + 8 + r * 14, 4, 5);
          }
        }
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
      const scroll = baseCurve * speedRatio * 39 * (dt || 0);
      this.skyOffset = (this.skyOffset + scroll * 0.8 + W * 4) % W;
      this.hillOffset = (this.hillOffset + scroll * 1.8 + 1600 * 4) % 1600;
      this.cityOffset = (this.cityOffset + scroll * 3.1 + 1600 * 4) % 1600;

      // Sky gradient (generous overscan for camera roll + shake)
      const skyGrad = ctx.createLinearGradient(0, -pad, 0, horizonY + 34);
      skyGrad.addColorStop(0, rgb(atmo.skyTop));
      skyGrad.addColorStop(0.58, rgb(atmo.skyMid));
      skyGrad.addColorStop(1, rgb(atmo.skyHorizon));
      ctx.fillStyle = skyGrad;
      ctx.fillRect(-pad, -pad, W + pad * 2, horizonY + 46 + pad);

      // Cached starfield layer
      if (atmo.stars > 0.02) {
        const twinkle = 0.86 + 0.14 * Math.sin(time * 2.1);
        const starShift = ((this.skyOffset * 0.25) % W + W) % W;
        const starY = Math.min(0, pitchPx * 0.35 - 24);
        ctx.save();
        ctx.globalAlpha = Math.min(1, atmo.stars * twinkle);
        ctx.drawImage(this.starCanvas, -starShift, starY);
        ctx.drawImage(this.starCanvas, W - starShift, starY);
        ctx.restore();
      }

      // Glowing Sun / Moon
      const sunX = W * 0.5 + Math.sin(this.skyOffset * 0.002) * W * 0.04;
      const sunY = H * atmo.sunY + pitchPx * 0.65;
      const sunR = atmo.sunSize * Math.min(1.2, Math.max(0.75, H / 768));

      const glowGrad = ctx.createRadialGradient(sunX, sunY, sunR * 0.2, sunX, sunY, sunR * 3.6);
      glowGrad.addColorStop(0, rgb(atmo.sunGlow, 0.55));
      glowGrad.addColorStop(0.5, rgb(atmo.sunGlow, 0.14));
      glowGrad.addColorStop(1, rgb(atmo.sunGlow, 0));
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR * 3.6, 0, Math.PI * 2);
      ctx.fill();

      const discGrad = ctx.createLinearGradient(sunX, sunY - sunR, sunX, sunY + sunR);
      discGrad.addColorStop(0, "#ffffff");
      discGrad.addColorStop(0.45, rgb(atmo.sunColor));
      discGrad.addColorStop(1, rgb(atmo.sunGlow));
      ctx.fillStyle = discGrad;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
      ctx.fill();

      // Subtle synth scanline cutouts clipped strictly inside the sun disc
      if (atmo.stars < 0.7) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = rgb(atmo.skyHorizon, 0.38);
        for (let i = 0; i < 4; i++) {
          const ly = sunY + sunR * (0.14 + i * 0.21);
          const lh = 2 + i * 1.6;
          ctx.fillRect(sunX - sunR, ly, sunR * 2, lh);
        }
        ctx.restore();
      }

      // Far mountains
      this.drawMountainLayer(horizonY + 8, 95, atmo.mountainFar, this.hillOffset * 0.5, 0.0042, 0.4, pad);
      // Near mountains
      this.drawMountainLayer(horizonY + 14, 60, atmo.mountainNear, this.hillOffset, 0.0075, 1.8, pad);

      // Cached neon city skyline silhouette
      this.ensureCityCache(atmo);
      const tileW = this.cityCanvas.width;
      const startX = -((this.cityOffset % tileW) + tileW) % tileW;
      const cityTopY = horizonY + 10 - (this.cityCanvas.height - 26);
      for (let bx = startX - tileW; bx < W + pad; bx += tileW) {
        if (bx + tileW < -pad) continue;
        ctx.drawImage(this.cityCanvas, bx, cityTopY);
      }

      // Ground base fill starting cleanly at horizonY (overscanned for roll + shake, zero gap on hills)
      ctx.fillStyle = rgb(atmo.grassDark);
      ctx.fillRect(-pad, horizonY - 1, W + pad * 2, H - horizonY + pad + 4);

      // Atmospheric horizon haze band
      const haze = ctx.createLinearGradient(0, horizonY - 28, 0, horizonY + 46);
      haze.addColorStop(0, rgb(atmo.fog, 0));
      haze.addColorStop(0.55, rgb(atmo.fog, 0.46));
      haze.addColorStop(1, rgb(atmo.fog, 0));
      ctx.fillStyle = haze;
      ctx.fillRect(-pad, horizonY - 28, W + pad * 2, 74);
    }

    drawMountainLayer(baseY, amp, color, offset, freq, phase, pad) {
      const ctx = this.ctx;
      const W = this.width;
      const mPad = pad + 12;
      ctx.fillStyle = rgb(color);
      ctx.beginPath();
      ctx.moveTo(-mPad, baseY + 80);
      const step = 28;
      for (let x = -mPad; x <= W + mPad + step; x += step) {
        const wx = x + offset;
        const h =
          Math.abs(Math.sin(wx * freq + phase)) * amp * 0.65 +
          Math.abs(Math.cos(wx * freq * 2.1 - phase)) * amp * 0.35;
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

      const edgeMul = 1.14;
      const railTop1 = 84 * u1;
      const railBot1 = 44 * u1;
      const railTop2 = 84 * u2;
      const railBot2 = 44 * u2;

      const postCol = rgb(mix(atmo.fog, seg.light ? [92, 102, 122] : [64, 72, 92], fogFactor));
      const railCol = rgb(mix(atmo.fog, seg.light ? [146, 158, 182] : [118, 128, 152], fogFactor));
      const bevelCol = rgb(mix(atmo.fog, [224, 236, 255], fogFactor), 0.72);

      // Alternating concrete/steel posts every 2nd segment
      if (seg.index % 2 === 0) {
        const postH = 92 * u1;
        const postW = Math.max(1.2, 22 * u1);
        ctx.fillStyle = postCol;
        const lx = p1.x - p1.w * edgeMul;
        const rx = p1.x + p1.w * edgeMul;
        ctx.fillRect(lx - postW * 0.5, p1.y - postH, postW, postH);
        ctx.fillRect(rx - postW * 0.5, p1.y - postH, postW, postH);
      }

      // Continuous horizontal metallic W-beam rail (left & right)
      const lx1 = p1.x - p1.w * edgeMul;
      const lx2 = p2.x - p2.w * edgeMul;
      const rx1 = p1.x + p1.w * edgeMul;
      const rx2 = p2.x + p2.w * edgeMul;

      ctx.fillStyle = railCol;
      ctx.beginPath();
      // Left rail
      ctx.moveTo(lx1, p1.y - railTop1);
      ctx.lineTo(lx2, p2.y - railTop2);
      ctx.lineTo(lx2, p2.y - railBot2);
      ctx.lineTo(lx1, p1.y - railBot1);
      ctx.closePath();
      // Right rail
      ctx.moveTo(rx1, p1.y - railTop1);
      ctx.lineTo(rx2, p2.y - railTop2);
      ctx.lineTo(rx2, p2.y - railBot2);
      ctx.lineTo(rx1, p1.y - railBot1);
      ctx.closePath();
      ctx.fill();

      // Bright top metallic bevel highlight
      const bev1 = 10 * u1;
      const bev2 = 10 * u2;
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

      // Subtle neon reflector strip along guardrail during Twilight/Midnight
      if (atmo.lampLight > 0.35 && seg.index % 2 === 0) {
        const refA = (atmo.lampLight * 0.75 * fogFactor).toFixed(2);
        const refMid1 = 62 * u1;
        const refMid2 = 62 * u2;
        const refH1 = Math.max(1, 9 * u1);
        const refH2 = Math.max(0.8, 9 * u2);
        ctx.fillStyle = rgb(atmo.rumbleLight, refA);
        ctx.beginPath();
        ctx.moveTo(lx1, p1.y - refMid1 - refH1 * 0.5);
        ctx.lineTo(lx2, p2.y - refMid2 - refH2 * 0.5);
        ctx.lineTo(lx2, p2.y - refMid2 + refH2 * 0.5);
        ctx.lineTo(lx1, p1.y - refMid1 + refH1 * 0.5);
        ctx.closePath();
        ctx.moveTo(rx1, p1.y - refMid1 - refH1 * 0.5);
        ctx.lineTo(rx2, p2.y - refMid2 - refH2 * 0.5);
        ctx.lineTo(rx2, p2.y - refMid2 + refH2 * 0.5);
        ctx.lineTo(rx1, p1.y - refMid1 + refH1 * 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }

    drawTunnelSegment(seg, p1, p2, atmo, fogFactor, isPortal) {
      const ctx = this.ctx;
      const halfH = this.height * 0.5;
      const u1 = p1.scale * halfH;
      const u2 = p2.scale * halfH;
      if (u1 * 100 < 0.8) return;

      const innerMul = 1.15;
      const outerMul = 2.65;
      const wallH1 = 1040 * u1;
      const wallH2 = 1040 * u2;
      const archH1 = 1220 * u1;
      const archH2 = 1220 * u2;
      const ceilTop1 = 1660 * u1;
      const ceilTop2 = 1660 * u2;

      const lx1 = p1.x - p1.w * innerMul;
      const lx2 = p2.x - p2.w * innerMul;
      const rx1 = p1.x + p1.w * innerMul;
      const rx2 = p2.x + p2.w * innerMul;

      const olx1 = p1.x - p1.w * outerMul;
      const olx2 = p2.x - p2.w * outerMul;
      const orx1 = p1.x + p1.w * outerMul;
      const orx2 = p2.x + p2.w * outerMul;

      const cLx1 = p1.x - p1.w * 0.78;
      const cLx2 = p2.x - p2.w * 0.78;
      const cRx1 = p1.x + p1.w * 0.78;
      const cRx2 = p2.x + p2.w * 0.78;

      const fogMix = Math.min(1, fogFactor * 1.15);
      const wallRgb = seg.light ? [22, 28, 44] : [16, 21, 34];
      const ceilRgb = seg.light ? [14, 19, 32] : [10, 14, 24];
      const outerRgb = [9, 12, 22];

      // Outer tunnel surround (left, right, and upper fascia so sky never leaks)
      ctx.fillStyle = rgb(mix(atmo.fog, outerRgb, fogMix));
      ctx.beginPath();
      // Left outer mass
      ctx.moveTo(olx1, p1.y + 1);
      ctx.lineTo(lx1, p1.y + 1);
      ctx.lineTo(lx1, p1.y - wallH1);
      ctx.lineTo(cLx1, p1.y - archH1);
      ctx.lineTo(cLx2, p2.y - archH2);
      ctx.lineTo(lx2, p2.y - wallH2);
      ctx.lineTo(lx2, p2.y);
      ctx.lineTo(olx2, p2.y);
      ctx.closePath();
      // Right outer mass
      ctx.moveTo(rx1, p1.y + 1);
      ctx.lineTo(orx1, p1.y + 1);
      ctx.lineTo(orx2, p2.y);
      ctx.lineTo(rx2, p2.y);
      ctx.lineTo(rx2, p2.y - wallH2);
      ctx.lineTo(cRx2, p2.y - archH2);
      ctx.lineTo(cRx1, p1.y - archH1);
      ctx.lineTo(rx1, p1.y - wallH1);
      ctx.closePath();
      // Upper roof fascia slab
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

      // Inner tunnel side walls
      ctx.fillStyle = rgb(mix(atmo.fog, wallRgb, fogMix));
      ctx.beginPath();
      // Left inner wall
      ctx.moveTo(lx1, p1.y + 1);
      ctx.lineTo(lx2, p2.y);
      ctx.lineTo(lx2, p2.y - wallH2);
      ctx.lineTo(lx1, p1.y - wallH1);
      ctx.closePath();
      // Right inner wall
      ctx.moveTo(rx1, p1.y + 1);
      ctx.lineTo(rx2, p2.y);
      ctx.lineTo(rx2, p2.y - wallH2);
      ctx.lineTo(rx1, p1.y - wallH1);
      ctx.closePath();
      ctx.fill();

      // Vaulted ceiling & corner chamfers
      ctx.fillStyle = rgb(mix(atmo.fog, ceilRgb, fogMix));
      ctx.beginPath();
      // Left chamfer
      ctx.moveTo(lx1, p1.y - wallH1);
      ctx.lineTo(lx2, p2.y - wallH2);
      ctx.lineTo(cLx2, p2.y - archH2);
      ctx.lineTo(cLx1, p1.y - archH1);
      ctx.closePath();
      // Right chamfer
      ctx.moveTo(rx1, p1.y - wallH1);
      ctx.lineTo(rx2, p2.y - wallH2);
      ctx.lineTo(cRx2, p2.y - archH2);
      ctx.lineTo(cRx1, p1.y - archH1);
      ctx.closePath();
      // Top ceiling crown
      ctx.moveTo(cLx1, p1.y - archH1);
      ctx.lineTo(cRx1, p1.y - archH1);
      ctx.lineTo(cRx2, p2.y - archH2);
      ctx.lineTo(cLx2, p2.y - archH2);
      ctx.closePath();
      ctx.fill();

      // Lower glowing safety guide strip along tunnel walls
      const stripH1 = 155 * u1;
      const stripH2 = 155 * u2;
      const stripT1 = Math.max(1.2, 24 * u1);
      const stripT2 = Math.max(0.8, 24 * u2);
      const isCyanLed = atmo.lampLight > 0.45;
      const guideCol = isCyanLed ? [44, 246, 255] : [255, 184, 48];
      ctx.fillStyle = rgb(mix(atmo.fog, guideCol, fogMix), 0.72);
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

      // Bright cyan/amber overhead LED light strips every 4 segments
      if (seg.index % 4 === 0) {
        const ledCol = (seg.index % 8 === 0) ? "#2cf6ff" : "#ffcb57";
        ctx.fillStyle = ledCol;
        ctx.globalAlpha = Math.min(0.95, 0.45 + fogFactor * 0.5);
        const ledLx1 = p1.x - p1.w * 0.54;
        const ledRx1 = p1.x + p1.w * 0.54;
        const ledLx2 = p2.x - p2.w * 0.54;
        const ledRx2 = p2.x + p2.w * 0.54;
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

      // Crisp illuminated concrete portal rim at tunnel entrance/exit
      if (isPortal) {
        ctx.strokeStyle = rgb(mix(atmo.fog, [160, 224, 255], fogMix), 0.78);
        ctx.lineWidth = Math.max(1.5, 22 * u1);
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

      // True atmospheric fog attenuation for distant props
      const propAlpha = Math.min(1, Math.pow(fogFactor, 0.72) * 1.16);
      if (propAlpha < 0.04) return;

      const halfH = this.height * 0.5;
      const u = s * halfH; // Uniform pixels per world unit
      const needsAlpha = propAlpha < 0.99;
      if (needsAlpha) {
        ctx.save();
        ctx.globalAlpha = propAlpha;
      }

      if (prop.type === "gantry") {
        const archW = p.w * 2.28;
        const archH = Math.max(12, 1180 * u);
        const pillarW = Math.max(2, 72 * u);
        const beamH = Math.max(4, 145 * u);
        const xL = p.x - archW * 0.5;
        const xR = p.x + archW * 0.5;
        const yTop = p.y - archH;

        ctx.fillStyle = rgb(mix(atmo.fog, [27, 34, 54], Math.min(1, fogFactor * 1.2)));
        ctx.fillRect(xL, yTop, pillarW, archH);
        ctx.fillRect(xR - pillarW, yTop, pillarW, archH);
        ctx.fillRect(xL, yTop, archW, beamH);

        // Glowing highway strip
        const stripColor = atmo.lampLight > 0.5 ? "#2cf6ff" : "#ffb830";
        ctx.fillStyle = stripColor;
        ctx.globalAlpha = propAlpha * 0.82;
        ctx.fillRect(xL + pillarW, yTop + beamH - Math.max(1.5, beamH * 0.2), archW - pillarW * 2, Math.max(1.5, beamH * 0.2));
        ctx.globalAlpha = propAlpha;

        // Overhead directional sign panel
        if (archW > 90) {
          const signW = archW * 0.36;
          const signH = beamH * 0.92;
          const sx = p.x - signW * 0.5;
          const sy = yTop - signH * 0.1;
          ctx.fillStyle = "#0e2940";
          ctx.fillRect(sx, sy, signW, signH);
          ctx.strokeStyle = "#8ceeff";
          ctx.lineWidth = Math.max(1, 8 * u);
          ctx.strokeRect(sx, sy, signW, signH);
          if (signW > 42) {
            ctx.fillStyle = "#e8fdff";
            ctx.font = `800 ${Math.max(7, Math.floor(signH * 0.45))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("HYPERWAY", p.x, sy + signH * 0.52);
          }
        }
        if (needsAlpha) ctx.restore();
        return;
      }

      const px = p.x + prop.offset * p.w;

      if (prop.type === "lamp") {
        const poleH = Math.max(6, 720 * u);
        const poleW = Math.max(1.5, 26 * u);
        const armW = Math.max(3, 175 * u) * (prop.side < 0 ? 1 : -1);

        ctx.fillStyle = rgb(mix(atmo.fog, [34, 41, 62], Math.min(1, fogFactor * 1.2)));
        ctx.fillRect(px - poleW * 0.5, p.y - poleH, poleW, poleH);
        ctx.fillRect(px, p.y - poleH, armW, Math.max(1.5, poleW * 0.8));

        const lampX = px + armW;
        const lampY = p.y - poleH + poleW;
        const glowR = Math.max(3, 210 * u);

        if (atmo.lampLight > 0.1) {
          ctx.globalAlpha = atmo.lampLight * propAlpha;
          ctx.drawImage(this.lampGlowCanvas, lampX - glowR, lampY - glowR, glowR * 2, glowR * 2);
          ctx.globalAlpha = propAlpha;
        }
        ctx.fillStyle = "#fff5d6";
        ctx.beginPath();
        ctx.arc(lampX, lampY, Math.max(1.4, poleW * 1.1), 0, Math.PI * 2);
        ctx.fill();
        if (needsAlpha) ctx.restore();
        return;
      }

      if (prop.type === "chevron") {
        const w = Math.max(5, 170 * u);
        const h = Math.max(6, 200 * u);
        ctx.fillStyle = "#222838";
        ctx.fillRect(px - w * 0.1, p.y - h * 1.4, w * 0.2, h * 1.4);
        ctx.fillStyle = "#ffb830";
        ctx.fillRect(px - w * 0.5, p.y - h * 1.75, w, h * 0.7);
        ctx.strokeStyle = "#111";
        ctx.lineWidth = Math.max(1, w * 0.12);
        const dir = prop.dir;
        ctx.beginPath();
        ctx.moveTo(px - dir * w * 0.18, p.y - h * 1.62);
        ctx.lineTo(px + dir * w * 0.2, p.y - h * 1.4);
        ctx.lineTo(px - dir * w * 0.18, p.y - h * 1.18);
        ctx.stroke();
        if (needsAlpha) ctx.restore();
        return;
      }

      if (prop.type === "tree") {
        // Multi-tier layered synth pine / coastal palm
        const trunkH = Math.max(8, 560 * u);
        const trunkW = Math.max(1.5, 44 * u);
        const lean = prop.side * 16 * u;
        const fogMix = Math.min(1, fogFactor * 1.2);

        ctx.fillStyle = rgb(mix(atmo.fog, [42, 28, 54], fogMix));
        ctx.beginPath();
        ctx.moveTo(px - trunkW * 0.58, p.y);
        ctx.lineTo(px + trunkW * 0.58, p.y);
        ctx.lineTo(px + lean + trunkW * 0.3, p.y - trunkH);
        ctx.lineTo(px + lean - trunkW * 0.3, p.y - trunkH);
        ctx.closePath();
        ctx.fill();

        const cx = px + lean;
        const canopyW = Math.max(5, 290 * u);
        const tierBase = atmo.lampLight > 0.55 ? [16, 48, 72] : [24, 64, 78];
        const tierMid = atmo.lampLight > 0.55 ? [22, 68, 96] : [34, 88, 96];
        const tierTop = atmo.lampLight > 0.55 ? [34, 102, 134] : [52, 118, 116];

        // 3 stacked foliage tiers
        const tiers = [
          { yOff: 0.72, wMul: 1.0, hMul: 0.55, col: tierBase },
          { yOff: 0.96, wMul: 0.78, hMul: 0.52, col: tierMid },
          { yOff: 1.18, wMul: 0.54, hMul: 0.48, col: tierTop }
        ];
        for (let t = 0; t < tiers.length; t++) {
          const tr = tiers[t];
          const ty = p.y - trunkH * tr.yOff;
          const tw = canopyW * tr.wMul;
          const th = canopyW * tr.hMul;
          ctx.fillStyle = rgb(mix(atmo.fog, tr.col, fogMix));
          ctx.beginPath();
          ctx.moveTo(cx, ty - th);
          ctx.lineTo(cx - tw, ty + th * 0.28);
          ctx.lineTo(cx + tw, ty + th * 0.28);
          ctx.closePath();
          ctx.fill();
        }

        // Subtle synth cyan rim highlight on road-facing edge
        const rimSide = prop.side < 0 ? 1 : -1;
        ctx.fillStyle = "#2cf6ff";
        ctx.globalAlpha = propAlpha * (0.22 + atmo.lampLight * 0.24);
        ctx.beginPath();
        ctx.moveTo(cx, p.y - trunkH * 1.18 - canopyW * 0.48);
        ctx.lineTo(cx + rimSide * canopyW * 0.46, p.y - trunkH * 0.72 + canopyW * 0.14);
        ctx.lineTo(cx + rimSide * canopyW * 0.18, p.y - trunkH * 0.72 + canopyW * 0.14);
        ctx.closePath();
        ctx.fill();

        if (needsAlpha) ctx.restore();
        return;
      }

      if (prop.type === "billboard") {
        const bw = Math.max(12, 540 * u);
        const bh = Math.max(8, 270 * u);
        const legH = Math.max(6, 340 * u);
        const bx = px - bw * 0.5;
        const by = p.y - legH - bh;
        const variant = prop.variant || 0;

        // Twin support legs
        ctx.fillStyle = rgb(mix(atmo.fog, [26, 34, 52], Math.min(1, fogFactor * 1.2)));
        ctx.fillRect(bx + bw * 0.18, p.y - legH, Math.max(1.5, bw * 0.08), legH);
        ctx.fillRect(bx + bw * 0.74, p.y - legH, Math.max(1.5, bw * 0.08), legH);

        // Board backing
        ctx.fillStyle = "#0e1528";
        ctx.fillRect(bx, by, bw, bh);

        const accent = variant === 0 ? "#2cf6ff" : variant === 1 ? "#ff2e97" : variant === 2 ? "#ffb830" : "#72ffd2";
        ctx.strokeStyle = accent;
        ctx.lineWidth = Math.max(1, bw * 0.032);
        ctx.strokeRect(bx, by, bw, bh);

        // Varied arcade graphics when close enough to read cleanly
        if (bw > 28) {
          if (variant === 0) {
            // NITRO neon sign with diagonal speed stripe
            ctx.fillStyle = "rgba(44, 246, 255, 0.18)";
            ctx.fillRect(bx + bw * 0.06, by + bh * 0.68, bw * 0.88, bh * 0.18);
            ctx.fillStyle = "#2cf6ff";
            ctx.font = `900 italic ${Math.max(8, Math.floor(bh * 0.44))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("NITRO", px, by + bh * 0.44);
          } else if (variant === 1) {
            // EXPRESS sign with twin speed bars
            ctx.fillStyle = "#ff2e97";
            ctx.fillRect(bx + bw * 0.08, by + bh * 0.16, bw * 0.84, Math.max(1.5, bh * 0.08));
            ctx.fillRect(bx + bw * 0.08, by + bh * 0.76, bw * 0.84, Math.max(1.5, bh * 0.08));
            ctx.fillStyle = "#ffe6f4";
            ctx.font = `900 italic ${Math.max(7, Math.floor(bh * 0.34))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("EXPRESS", px, by + bh * 0.51);
          } else if (variant === 2) {
            // Amber directional chevrons pointing inward toward highway
            const dir = prop.side < 0 ? 1 : -1;
            ctx.strokeStyle = "#ffb830";
            ctx.lineWidth = Math.max(1.5, bw * 0.05);
            for (let k = -1; k <= 1; k++) {
              const ax = px + k * bw * 0.24;
              ctx.beginPath();
              ctx.moveTo(ax - dir * bw * 0.08, by + bh * 0.24);
              ctx.lineTo(ax + dir * bw * 0.08, by + bh * 0.5);
              ctx.lineTo(ax - dir * bw * 0.08, by + bh * 0.76);
              ctx.stroke();
            }
          } else {
            // HYPER synthwave horizon bars
            ctx.fillStyle = "rgba(255, 46, 151, 0.32)";
            ctx.fillRect(bx + bw * 0.06, by + bh * 0.55, bw * 0.88, bh * 0.12);
            ctx.fillStyle = "rgba(44, 246, 255, 0.35)";
            ctx.fillRect(bx + bw * 0.06, by + bh * 0.72, bw * 0.88, bh * 0.12);
            ctx.fillStyle = "#ffffff";
            ctx.font = `900 italic ${Math.max(8, Math.floor(bh * 0.38))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("HYPER", px, by + bh * 0.35);
          }
        }
      }

      if (needsAlpha) ctx.restore();
    }

    drawTrafficCar(car, sx, sy, scale, atmo, time, fogFactor, camXNorm, wetBoost, draftCarId) {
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

      // Fog-blended body color (zero per-car gradient allocations!)
      const bodyMix = Math.min(1, fogFactor * 1.18);
      const rawRgb = hexToRgb(car.color);
      const bodyRgb = mix(atmo.fog, rawRgb, bodyMix);
      const bodyCol = rgb(bodyRgb);
      const sideCol = rgb([
        Math.round(bodyRgb[0] * 0.64),
        Math.round(bodyRgb[1] * 0.64),
        Math.round(bodyRgb[2] * 0.64)
      ]);

      const needsAlpha = carAlpha < 0.99;
      if (needsAlpha) {
        ctx.save();
        ctx.globalAlpha = carAlpha;
      }

      // Vertical taillight reflections on asphalt during Twilight/Midnight (amplified by rain & tunnels)
      const wb = wetBoost || 1;
      if ((atmo.lampLight > 0.30 || wb > 1.08) && w > 10) {
        const refAlpha = Math.min(0.62, (car.isBraking ? 0.36 : 0.20) * Math.max(0.45, atmo.lampLight) * fogFactor * wb);
        const refLen = h * (car.isBraking ? 0.62 : 0.44) * Math.min(1.65, wb);
        const refW = Math.max(2, w * 0.16);
        ctx.fillStyle = `rgba(255, 34, 68, ${refAlpha.toFixed(2)})`;
        ctx.fillRect(x + w * 0.07, sy + 1, refW, refLen);
        ctx.fillRect(x + w * 0.77, sy + 1, refW, refLen);
      }

      // Ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
      ctx.beginPath();
      ctx.ellipse(sx, sy + h * 0.02, w * 0.56, Math.max(2, h * 0.11), 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle 3D side-panel reveal based on (car.x - camXNorm)
      const sideDelta = car.x - camXNorm;
      const showSide = Math.abs(sideDelta) > 0.12 && w > 12;
      const sideW = showSide ? Math.min(w * 0.20, Math.abs(sideDelta) * w * 0.14) : 0;
      // If car is to the right of camera (sideDelta > 0), we see its LEFT side (at x - sideW)
      const sideOnLeft = sideDelta > 0;

      if (showSide) {
        const sideX = sideOnLeft ? x - sideW : x + w;
        const topInset = car.type === "truck" ? h * 0.03 : h * 0.34;
        const botY = sy - h * 0.08;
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

        // Side cabin sliver for non-trucks
        if (car.type !== "truck") {
          const cabTopY = y + h * 0.06;
          const cabBotY = y + h * 0.36;
          const cabEdgeX = sideOnLeft ? sx - w * 0.37 : sx + w * 0.37;
          ctx.fillStyle = "rgba(12, 24, 44, 0.72)";
          ctx.beginPath();
          if (sideOnLeft) {
            ctx.moveTo(cabEdgeX, cabTopY);
            ctx.lineTo(cabEdgeX - sideW * 0.72, cabTopY + h * 0.04);
            ctx.lineTo(sideX, cabBotY);
            ctx.lineTo(x + 1, cabBotY);
          } else {
            ctx.moveTo(cabEdgeX, cabTopY);
            ctx.lineTo(cabEdgeX + sideW * 0.72, cabTopY + h * 0.04);
            ctx.lineTo(sideX, cabBotY);
            ctx.lineTo(x + w - 1, cabBotY);
          }
          ctx.closePath();
          ctx.fill();
        }
      }

      // Rear wheels
      const wheelW = w * 0.17;
      const wheelH = h * 0.24;
      ctx.fillStyle = "#0b0d14";
      ctx.fillRect(x + w * 0.03, sy - wheelH, wheelW, wheelH);
      ctx.fillRect(x + w * 0.80, sy - wheelH, wheelW, wheelH);

      if (car.type === "truck") {
        // Cargo box
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, y, w, h * 0.82, w * 0.05);
        ctx.fill();

        // Top metallic highlight strip
        ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
        ctx.fillRect(x + w * 0.03, y + h * 0.02, w * 0.94, Math.max(1.5, h * 0.05));

        // Cargo door panel & racing stripe
        ctx.fillStyle = "rgba(15, 22, 40, 0.18)";
        ctx.fillRect(x + w * 0.04, y + h * 0.08, w * 0.92, h * 0.64);
        ctx.fillStyle = "#ff4d6d";
        ctx.fillRect(x + w * 0.04, y + h * 0.62, w * 0.92, Math.max(1.5, h * 0.055));

        // Lower bumper
        ctx.fillStyle = "#1f2433";
        ctx.fillRect(x + w * 0.03, y + h * 0.78, w * 0.94, h * 0.14);

        // Top marker lights
        ctx.fillStyle = "#ff3b4d";
        ctx.fillRect(x + w * 0.06, y + h * 0.03, w * 0.08, Math.max(1.5, h * 0.035));
        ctx.fillRect(x + w * 0.86, y + h * 0.03, w * 0.08, Math.max(1.5, h * 0.035));
      } else {
        // Body chassis
        const bodyY = y + h * (car.type === "coupe" ? 0.36 : 0.32);
        const bodyH = h * (car.type === "coupe" ? 0.56 : 0.6);
        ctx.fillStyle = bodyCol;
        roundRect(ctx, x, bodyY, w, bodyH, w * 0.09);
        ctx.fill();

        // Metallic vertical shading: crisp upper specular highlight + lower dark band (zero gradient allocs)
        ctx.fillStyle = "rgba(255, 255, 255, 0.26)";
        ctx.fillRect(x + w * 0.05, bodyY + h * 0.02, w * 0.90, Math.max(1.5, bodyH * 0.16));

        ctx.fillStyle = "rgba(0, 0, 0, 0.26)";
        ctx.fillRect(x + w * 0.02, bodyY + bodyH * 0.64, w * 0.96, bodyH * 0.36);

        // Cabin greenhouse
        const cabW = w * (car.type === "suv" ? 0.86 : 0.74);
        const cabX = sx - cabW * 0.5;
        const cabH = h * (car.type === "suv" ? 0.42 : 0.38);
        ctx.fillStyle = bodyCol;
        roundRect(ctx, cabX, y + h * 0.04, cabW, cabH, w * 0.09);
        ctx.fill();

        // Roof highlight strip
        ctx.fillStyle = "rgba(255, 255, 255, 0.30)";
        ctx.fillRect(cabX + cabW * 0.08, y + h * 0.05, cabW * 0.84, Math.max(1, h * 0.04));

        // Rear windshield (flat tinted glass + crisp specular band, zero per-car gradient!)
        const glassW = cabW * 0.84;
        const glassX = sx - glassW * 0.5;
        const glassY = y + h * 0.09;
        const glassH = cabH * 0.68;
        ctx.fillStyle = "#142644";
        roundRect(ctx, glassX, glassY, glassW, glassH, w * 0.05);
        ctx.fill();

        ctx.fillStyle = "rgba(110, 195, 245, 0.22)";
        ctx.fillRect(glassX + glassW * 0.06, glassY + glassH * 0.52, glassW * 0.88, glassH * 0.40);

        // High-mount 3rd brake light when actively braking
        if (car.isBraking && w > 12) {
          ctx.fillStyle = "#ff2040";
          ctx.fillRect(sx - glassW * 0.24, glassY + glassH * 0.08, glassW * 0.48, Math.max(1.5, h * 0.035));
        }

        // License plate
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(sx - w * 0.11, bodyY + bodyH * 0.52, w * 0.22, Math.max(1.5, h * 0.09));
      }

      // Glowing taillights (boosted when car.isBraking)
      const tailY = car.type === "truck" ? y + h * 0.81 : y + h * 0.56;
      const tailH = Math.max(2, h * (car.isBraking ? 0.11 : 0.09));
      const tailW = w * 0.18;
      ctx.fillStyle = car.isBraking ? "#ff1736" : "#ff2a48";
      ctx.fillRect(x + w * 0.06, tailY, tailW, tailH);
      ctx.fillRect(x + w * 0.76, tailY, tailW, tailH);

      if (car.isBraking && w > 12) {
        ctx.fillStyle = "#ffd6de";
        ctx.fillRect(x + w * 0.09, tailY + tailH * 0.28, tailW * 0.66, Math.max(1, tailH * 0.35));
        ctx.fillRect(x + w * 0.79, tailY + tailH * 0.28, tailW * 0.66, Math.max(1, tailH * 0.35));
      }

      if ((atmo.lampLight > 0.25 || car.isBraking) && w > 14) {
        const glowA = car.isBraking
          ? Math.min(0.85, 0.48 + atmo.lampLight * 0.32)
          : 0.24 + atmo.lampLight * 0.3;
        const glowMul = car.isBraking ? 1.35 : 0.9;
        ctx.fillStyle = `rgba(255, 36, 68, ${glowA.toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(x + w * 0.15, tailY + tailH * 0.5, tailW * glowMul, tailH * (car.isBraking ? 2.5 : 1.9), 0, 0, Math.PI * 2);
        ctx.ellipse(x + w * 0.85, tailY + tailH * 0.5, tailW * glowMul, tailH * (car.isBraking ? 2.5 : 1.9), 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Blinking turn signal indicator when changing lane
      if (car.signalDir !== 0 && Math.floor(time * 7) % 2 === 0) {
        const sigX = car.signalDir < 0 ? x + w * 0.03 : x + w * 0.88;
        ctx.fillStyle = "#ffbe0b";
        ctx.beginPath();
        ctx.arc(sigX + w * 0.045, tailY + tailH * 0.5, Math.max(2.5, w * 0.055), 0, Math.PI * 2);
        ctx.fill();
      }

      if (needsAlpha) ctx.restore();
    }

    drawPlayerCar(state, atmo, time, playerProj, wetBoost) {
      const ctx = this.ctx;
      const halfH = this.height * 0.5;

      // Project player car using exact same focal scale as traffic & road
      const carW = Config.PLAYER_WIDTH * playerProj.scale * halfH;
      const scale = carW / 196;
      const carH = 88 * scale;
      const baseX = playerProj.x;
      const bounce = Math.sin(time * 28) * (state.offroad ? 3.2 : 0.7) * (state.speedRatio > 0.1 ? 1 : 0);

      // Smooth suspension squat on Nitro (+4.5) and rear lift on Braking (-4.5)
      const targetSusp = state.isBoosting ? 4.5 : (state.isBraking ? -4.5 : 0);
      if (state.dt > 0) {
        this.suspOffset += (targetSusp - this.suspOffset) * Math.min(1, state.dt * 12);
      }
      const suspY = this.suspOffset * scale;
      const baseY = playerProj.y + bounce;
      const tilt = state.steerAngle * 0.085 + (state.crashSpin || 0);

      // 3/4 pseudo-3D parallax shift on upper cabin, glass & GT wing
      const cabShift = -state.steerAngle * 8.5 * scale;
      const wingShift = -state.steerAngle * 11.5 * scale;

      this.lastPlayerScreen.x = baseX;
      this.lastPlayerScreen.y = baseY;
      this.lastPlayerScreen.w = carW;
      this.lastPlayerScreen.h = carH;

      ctx.save();
      ctx.translate(baseX, baseY);
      ctx.rotate(tilt);

      // Headlight beam cones ahead on the road
      if (atmo.headlightAlpha > 0.05) {
        const beamH = 260 * scale;
        const beamGrad = ctx.createLinearGradient(0, -carH, 0, -carH - beamH);
        beamGrad.addColorStop(0, `rgba(220, 248, 255, ${(atmo.headlightAlpha * 0.42).toFixed(2)})`);
        beamGrad.addColorStop(1, "rgba(220, 248, 255, 0)");
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(-carW * 0.36, -carH * 0.65);
        ctx.lineTo(-carW * 1.45, -carH - beamH);
        ctx.lineTo(-carW * 0.08, -carH - beamH);
        ctx.lineTo(-carW * 0.16, -carH * 0.65);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(carW * 0.36, -carH * 0.65);
        ctx.lineTo(carW * 1.45, -carH - beamH);
        ctx.lineTo(carW * 0.08, -carH - beamH);
        ctx.lineTo(carW * 0.16, -carH * 0.65);
        ctx.closePath();
        ctx.fill();
      }

      // Vertical neon / taillight reflection on asphalt during Twilight/Midnight (amplified by rain & tunnels)
      const wb = wetBoost || 1;
      if (atmo.lampLight > 0.30 || state.isBraking || wb > 1.08) {
        const refA = Math.min(0.58, (state.isBraking ? 0.38 : (0.16 + atmo.lampLight * 0.22)) * wb);
        const refCol = state.isBoosting
          ? `rgba(44, 246, 255, ${refA.toFixed(2)})`
          : state.isBraking
            ? `rgba(255, 26, 56, ${refA.toFixed(2)})`
            : `rgba(255, 46, 151, ${refA.toFixed(2)})`;
        ctx.fillStyle = refCol;
        ctx.fillRect(-carW * 0.38, 4 * scale, carW * 0.76, (state.isBraking ? 44 : 30) * scale * Math.min(1.55, wb));
      }

      // Ground shadow & neon underglow
      const underColor = state.isBoosting ? "rgba(44, 246, 255, 0.55)" : "rgba(255, 46, 151, 0.28)";
      ctx.fillStyle = underColor;
      ctx.beginPath();
      ctx.ellipse(0, 6 * scale, carW * 0.56, 13 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(0, 0, 0, 0.62)";
      ctx.beginPath();
      ctx.ellipse(0, 3 * scale, carW * 0.52, 9 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Wide rear tires (stay planted on asphalt while body squats/lifts above!)
      ctx.fillStyle = "#080b12";
      roundRect(ctx, -carW * 0.49, -28 * scale, 34 * scale, 31 * scale, 7 * scale);
      ctx.fill();
      roundRect(ctx, carW * 0.49 - 34 * scale, -28 * scale, 34 * scale, 31 * scale, 7 * scale);
      ctx.fill();

      // Apply suspension squat/lift to sprung chassis
      ctx.save();
      ctx.translate(0, suspY);

      // Subtle 3/4 side-fender reveal when steering hard
      if (Math.abs(state.steerAngle) > 0.14) {
        const flankW = Math.min(18, Math.abs(state.steerAngle) * 16) * scale;
        const onLeft = state.steerAngle > 0; // Steering right exposes left flank slightly
        ctx.fillStyle = "#165080";
        ctx.beginPath();
        if (onLeft) {
          ctx.moveTo(-carW * 0.48, -22 * scale);
          ctx.lineTo(-carW * 0.50 - flankW, -38 * scale);
          ctx.lineTo(-carW * 0.40 - flankW * 0.6, -58 * scale);
          ctx.lineTo(-carW * 0.40, -60 * scale);
        } else {
          ctx.moveTo(carW * 0.48, -22 * scale);
          ctx.lineTo(carW * 0.50 + flankW, -38 * scale);
          ctx.lineTo(carW * 0.40 + flankW * 0.6, -58 * scale);
          ctx.lineTo(carW * 0.40, -60 * scale);
        }
        ctx.closePath();
        ctx.fill();
      }

      // Lower rear diffuser
      ctx.fillStyle = "#121624";
      roundRect(ctx, -carW * 0.44, -36 * scale, carW * 0.88, 30 * scale, 8 * scale);
      ctx.fill();

      // Diffuser fins
      ctx.fillStyle = "#262f47";
      for (let i = -3; i <= 3; i++) {
        ctx.fillRect(i * 15 * scale - 2 * scale, -22 * scale, 4 * scale, 15 * scale);
      }

      // Main sculpted wide-body chassis
      const bodyGrad = ctx.createLinearGradient(0, -carH, 0, -16 * scale);
      bodyGrad.addColorStop(0, "#ffffff");
      bodyGrad.addColorStop(0.28, "#d4f7ff");
      bodyGrad.addColorStop(0.55, "#42c8f5");
      bodyGrad.addColorStop(1, "#165080");
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(-carW * 0.48, -22 * scale);
      ctx.lineTo(-carW * 0.50, -40 * scale);
      ctx.lineTo(-carW * 0.40 + cabShift * 0.35, -60 * scale);
      ctx.lineTo(carW * 0.40 + cabShift * 0.35, -60 * scale);
      ctx.lineTo(carW * 0.50, -40 * scale);
      ctx.lineTo(carW * 0.48, -22 * scale);
      ctx.closePath();
      ctx.fill();

      // Magenta racing side accents
      ctx.fillStyle = "#ff2e97";
      ctx.beginPath();
      ctx.moveTo(-carW * 0.48, -42 * scale);
      ctx.lineTo(-carW * 0.36 + cabShift * 0.25, -56 * scale);
      ctx.lineTo(-carW * 0.31 + cabShift * 0.25, -56 * scale);
      ctx.lineTo(-carW * 0.42, -42 * scale);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(carW * 0.48, -42 * scale);
      ctx.lineTo(carW * 0.36 + cabShift * 0.25, -56 * scale);
      ctx.lineTo(carW * 0.31 + cabShift * 0.25, -56 * scale);
      ctx.lineTo(carW * 0.42, -42 * scale);
      ctx.closePath();
      ctx.fill();

      // Cabin & fastback rear glass (shifted by cabShift for 3/4 perspective!)
      ctx.fillStyle = "#0e1a30";
      ctx.beginPath();
      ctx.moveTo(-carW * 0.34 + cabShift * 0.45, -58 * scale);
      ctx.lineTo(-carW * 0.24 + cabShift, -carH);
      ctx.lineTo(carW * 0.24 + cabShift, -carH);
      ctx.lineTo(carW * 0.34 + cabShift * 0.45, -58 * scale);
      ctx.closePath();
      ctx.fill();

      // Glass highlight
      ctx.fillStyle = "rgba(116, 232, 255, 0.30)";
      ctx.beginPath();
      ctx.moveTo(-carW * 0.22 + cabShift * 0.55, -62 * scale);
      ctx.lineTo(-carW * 0.14 + cabShift, -carH + 5 * scale);
      ctx.lineTo(carW * 0.08 + cabShift, -carH + 5 * scale);
      ctx.lineTo(carW * 0.02 + cabShift * 0.55, -62 * scale);
      ctx.closePath();
      ctx.fill();

      // Rear GT wing (shifted by wingShift for elevated parallax!)
      ctx.fillStyle = "#161b2e";
      ctx.fillRect(-carW * 0.30 + wingShift * 0.6, -76 * scale, 6 * scale, 18 * scale);
      ctx.fillRect(carW * 0.30 - 6 * scale + wingShift * 0.6, -76 * scale, 6 * scale, 18 * scale);
      ctx.fillStyle = "#1e273e";
      roundRect(ctx, -carW * 0.49 + wingShift, -82 * scale, carW * 0.98, 10 * scale, 4 * scale);
      ctx.fill();
      ctx.fillStyle = state.isBoosting ? "#2cf6ff" : "#ff2e97";
      ctx.fillRect(-carW * 0.46 + wingShift, -80 * scale, carW * 0.92, 2.5 * scale);

      // Full-width LED taillight bar + bright brake-light flare bloom
      const brakeBoost = state.isBraking ? 1 : 0;
      const tailGlow = brakeBoost ? "rgba(255, 24, 52, 0.92)" : "rgba(255, 42, 92, 0.55)";
      ctx.fillStyle = tailGlow;
      ctx.beginPath();
      ctx.ellipse(0, -45 * scale, carW * (brakeBoost ? 0.49 : 0.42), (brakeBoost ? 17 : 9) * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      if (brakeBoost) {
        // Horizontal anamorphic brake-light flare streak
        ctx.fillStyle = "rgba(255, 72, 96, 0.42)";
        ctx.beginPath();
        ctx.ellipse(0, -45 * scale, carW * 0.72, 5.5 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = brakeBoost ? "#ff1736" : "#ff365e";
      roundRect(ctx, -carW * 0.42, -49 * scale, carW * 0.84, (brakeBoost ? 9.5 : 6.5) * scale, 3 * scale);
      ctx.fill();
      ctx.fillStyle = brakeBoost ? "#ffffff" : "#ffd6e0";
      ctx.fillRect(-carW * 0.38, -47 * scale, carW * 0.76, (brakeBoost ? 3 : 2) * scale);

      // Twin exhaust tips
      const exOffsets = [-carW * 0.22, carW * 0.22];
      for (const ex of exOffsets) {
        ctx.fillStyle = "#2b3347";
        ctx.beginPath();
        ctx.arc(ex, -15 * scale, 8 * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#080b10";
        ctx.beginPath();
        ctx.arc(ex, -15 * scale, 5.5 * scale, 0, Math.PI * 2);
        ctx.fill();

        // Nitro exhaust flame cones (deterministic time-based flicker so pause freezes cleanly)
        if (state.isBoosting) {
          const flicker = 0.80 + 0.26 * Math.sin(time * 78 + ex * 0.5) + 0.12 * Math.cos(time * 131);
          const flameLen = (48 + state.speedRatio * 26) * scale * flicker;
          const fGrad = ctx.createRadialGradient(ex, -14 * scale, 2, ex, -14 * scale + flameLen * 0.3, flameLen);
          fGrad.addColorStop(0, "#ffffff");
          fGrad.addColorStop(0.28, "#2cf6ff");
          fGrad.addColorStop(0.7, "rgba(130, 80, 255, 0.7)");
          fGrad.addColorStop(1, "rgba(44, 246, 255, 0)");
          ctx.fillStyle = fGrad;
          ctx.beginPath();
          ctx.moveTo(ex - 9 * scale, -14 * scale);
          ctx.lineTo(ex, -14 * scale + flameLen * 0.75);
          ctx.lineTo(ex + 9 * scale, -14 * scale);
          ctx.closePath();
          ctx.fill();
        }
      }

      ctx.restore(); // end suspension translate
      ctx.restore(); // end player car transform
    }

    drawParticlesAndSpeedLines(particles, state, atmo, rainIntensity) {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;

      // Sleek translucent airflow / slipstream ribbons streaming from drafted vehicle toward player
      if (state.isDrafting && this.draftCarScreen) {
        const dc = this.draftCarScreen;
        const ps = this.lastPlayerScreen;
        const strength = state.draftStrength || 0.6;
        ctx.save();
        ctx.strokeStyle = `rgba(148, 248, 255, ${(0.22 + strength * 0.28).toFixed(2)})`;
        ctx.lineWidth = 1.8;
        ctx.lineCap = "round";
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const side = i < 3 ? -1 : 1;
          const laneIdx = i % 3;
          const phase = (state.time * (3.2 + laneIdx * 0.55) + i * 0.31) % 1;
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
          const cx = (x0 + x1) * 0.5 + side * 14 * (1 - t0);
          const cy = (y0 + y1) * 0.5 - 6;

          ctx.moveTo(x0, y0);
          ctx.quadraticCurveTo(cx, cy, x1, y1);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Dynamic Midnight Rain (single batched ctx.stroke, cleanly hidden inside tunnels)
      const effectiveRain = (rainIntensity || 0) * (1 - this.tunnelFade);
      if (effectiveRain > 0.02) {
        ctx.save();
        ctx.strokeStyle = `rgba(176, 224, 255, ${(0.34 * effectiveRain).toFixed(2)})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        const windShift = -state.steerAngle * 0.12;
        for (let i = 0; i < this.rainDrops.length; i++) {
          const drop = this.rainDrops[i];
          const py = ((drop.y + state.time * drop.speed * (0.85 + state.speedRatio * 0.35)) % 1.12 - 0.06) * H;
          const px = ((drop.x + state.time * (drop.slant + windShift) * 0.45) % 1 + 1) % 1 * W;
          const len = drop.len * (0.85 + state.speedRatio * 0.45);
          ctx.moveTo(px, py);
          ctx.lineTo(px + len * (drop.slant + windShift), py + len);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Radial speed lines at high speed or Nitro (radiate outward cleanly, no pinwheel spin)
      const intensity = state.isBoosting
        ? 0.85
        : Math.max(0, (state.speedRatio - 0.62) / 0.38) * 0.55;

      if (intensity > 0.04) {
        const cx = W * 0.5;
        const cy = H * 0.50;
        const maxR = Math.hypot(W, H) * 0.58;
        const count = state.isBoosting ? 24 : 12;
        ctx.save();
        ctx.strokeStyle = state.isBoosting
          ? `rgba(116, 248, 255, ${(0.36 * intensity).toFixed(2)})`
          : `rgba(255, 255, 255, ${(0.22 * intensity).toFixed(2)})`;
        ctx.lineWidth = state.isBoosting ? 2 : 1.3;
        ctx.beginPath();
        for (let i = 0; i < count; i++) {
          const line = this.speedLines[i];
          const prog = (line.phase + state.time * line.speed * (state.isBoosting ? 1.45 : 1.0)) % 1;
          const rStart = maxR * (0.28 + prog * 0.55);
          const rEnd = rStart + maxR * line.len * (0.6 + prog * 0.8);
          ctx.moveTo(cx + line.cos * rStart, cy + line.sin * rStart * 0.78);
          ctx.lineTo(cx + line.cos * rEnd, cy + line.sin * rEnd * 0.78);
        }
        ctx.stroke();
        ctx.restore();
      }

      if (particles.length > 0) {
        // Pass 1: Soft tire-smoke puffs & tumbling crash debris (normal source-over)
        let hasAdditive = false;
        for (let i = 0; i < particles.length; i++) {
          const pt = particles[i];
          if (pt.type === "smoke") {
            const lifeRatio = Math.max(0, pt.life / pt.maxLife);
            const alpha = lifeRatio * 0.34;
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

        // Pass 2: Additive sparks & nitro embers as velocity-stretched streaks
        if (hasAdditive) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.lineCap = "round";
          for (let i = 0; i < particles.length; i++) {
            const pt = particles[i];
            if (pt.type === "smoke" || pt.type === "debris") continue;
            const alpha = Math.max(0, pt.life / pt.maxLife);
            const streakScale = pt.type === "ember" ? 0.042 : 0.032;
            const tx = pt.x - pt.vx * streakScale;
            const ty = pt.y - pt.vy * streakScale;
            ctx.strokeStyle = `rgba(${pt.r}, ${pt.g}, ${pt.b}, ${alpha.toFixed(2)})`;
            ctx.lineWidth = Math.max(1.2, pt.size * (0.45 + 0.55 * alpha));
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y);
            ctx.lineTo(tx, ty);
            ctx.stroke();

            // Hot bright spark core
            if (alpha > 0.4) {
              ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.75).toFixed(2)})`;
              ctx.fillRect(pt.x - 1, pt.y - 1, 2, 2);
            }
          }
          ctx.restore();
        }
      }

      // Subtle nitro edge vignette
      if (state.isBoosting) {
        const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.36, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
        vig.addColorStop(0, "rgba(44, 246, 255, 0)");
        vig.addColorStop(1, "rgba(44, 246, 255, 0.22)");
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, W, H);
      }
    }

    render(road, state, particles) {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;
      const pad = 76; // Generous overscan for ±2.2° camera roll + shake
      const atmo = road.getAtmosphere(state.distanceKm);
      const rainIntensity = Math.max(0, Math.min(1, (atmo.stars - 0.65) / 0.30));
      if (state.dt > 0) {
        const targetTunnel = state.inTunnel ? 1 : 0;
        this.tunnelFade += (targetTunnel - this.tunnelFade) * Math.min(1, state.dt * 7.5);
      }
      const wetBoost = 1 + rainIntensity * 0.65 + this.tunnelFade * 0.38;
      this.draftCarScreen = null;

      const fovDeg = Config.BASE_FOV + (Config.BOOST_FOV - Config.BASE_FOV) * Math.min(1, state.fovBlend);
      const camD = 1 / Math.tan((fovDeg * 0.5 * Math.PI) / 180);

      const cameraZ = Math.max(0, state.playerZ - Config.PLAYER_Z_OFFSET);
      const baseSeg = road.getSegmentByZ(cameraZ);
      if (!baseSeg) return atmo.name;

      const basePercent = (cameraZ - baseSeg.z1) / Config.SEGMENT_LENGTH;
      const camRoadY = road.sampleY(cameraZ);
      const camY = camRoadY + Config.CAMERA_HEIGHT;
      const camX = state.playerX * Config.ROAD_HALF_WIDTH * 0.72;
      const camXNorm = camX / Config.ROAD_HALF_WIDTH;

      // Dynamic Horizon Pitch based on current road slope (smoothly clamped)
      const slope = (baseSeg.y2 - baseSeg.y1) / Config.SEGMENT_LENGTH;
      const targetPitch = Math.max(-0.52, Math.min(0.52, slope * 1.15));
      // Subtle Camera Roll into high-speed curves (±2.2° max = ±0.0384 rad)
      const maxRollRad = (2.2 * Math.PI) / 180;
      const targetRoll = Math.max(
        -maxRollRad,
        Math.min(maxRollRad, -(baseSeg.curve * 0.011 * state.speedRatio + state.steerAngle * 0.008))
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

      // Forward projection pass (draws visible road quads & records segments for back-to-front guardrails/props/cars)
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

        // Track exact road curve offset & elevation at playerZ for 1:1 projection
        const isPlayerSeg = seg.z1 <= state.playerZ && seg.z2 > state.playerZ;
        if (isPlayerSeg) {
          const pPct = (state.playerZ - seg.z1) / Config.SEGMENT_LENGTH;
          playerCurveX = curveX1 + (curveX2 - curveX1) * pPct;
          playerRoadY = seg.y1 + (seg.y2 - seg.y1) * pPct;
          foundPlayerSeg = true;
        }

        // Handle near-plane clipping (n = 0) so there is never a gap at the bottom of the screen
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
          isPlayerSeg;

        if (hasSprites || drawGuardrail || drawTunnel) {
          backSegs.push({ seg, p1, p2, curveX1, curveX2, clipY, fogFactor, isPlayerSeg, drawGuardrail, drawTunnel });
        }

        // Skip drawing road surface if occluded behind a hill crest (sprites still kept above!)
        if (occluded) {
          seg.clip = maxy;
          continue;
        }

        // Render terrain & road quad (overscanned horizontally for roll + shake)
        const grassColor = mix(atmo.fog, seg.light ? atmo.grassLight : atmo.grassDark, fogFactor);
        ctx.fillStyle = rgb(grassColor);
        ctx.fillRect(-pad, p2.y, W + pad * 2, p1.y - p2.y + 1);

        // Shoulder verge
        const shColor = mix(atmo.fog, seg.light ? atmo.roadDark : atmo.roadLight, fogFactor * 0.72);
        this.drawQuad(p1.x, p1.y, p1.w * 1.15, p2.x, p2.y, p2.w * 1.15, rgb(shColor));

        // Rumble strips
        const rumbleCol = mix(atmo.fog, seg.light ? atmo.rumbleLight : atmo.rumbleDark, fogFactor);
        this.drawQuad(p1.x, p1.y, p1.w * 1.06, p2.x, p2.y, p2.w * 1.06, rgb(rumbleCol));

        // Main asphalt (slightly deeper glossy tone inside tunnels)
        const rawRoad = seg.light ? atmo.roadLight : atmo.roadDark;
        const roadBase = seg.isTunnel
          ? [Math.round(rawRoad[0] * 0.76), Math.round(rawRoad[1] * 0.78), Math.round(rawRoad[2] * 0.84)]
          : rawRoad;
        const roadCol = mix(atmo.fog, roadBase, fogFactor);
        this.drawQuad(p1.x, p1.y, p1.w, p2.x, p2.y, p2.w, rgb(roadCol));

        // Enhanced glossy overhead LED reflection band on tunnel asphalt every 4 segments
        if (seg.isTunnel && seg.index % 4 === 0 && n < 110) {
          const ledRefA = (0.20 * fogFactor).toFixed(3);
          const ledRefCol = (seg.index % 8 === 0)
            ? `rgba(44, 246, 255, ${ledRefA})`
            : `rgba(255, 204, 88, ${ledRefA})`;
          this.drawQuad(p1.x, p1.y, p1.w * 0.76, p2.x, p2.y, p2.w * 0.76, ledRefCol);
        }

        // Glowing golden checkered RECORDE line across the asphalt at saved bestDist
        if (state.recordLineZ > 0 && seg.z1 <= state.recordLineZ && seg.z2 > state.recordLineZ) {
          const glowCol = `rgba(255, 212, 71, ${(0.88 * fogFactor).toFixed(2)})`;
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
              this.drawQuad(p1.x + p1.w * fc, p1.y, hw1, midX + midW * fc, midY, hwm, "#1a1200");
            } else {
              this.drawQuad(midX + midW * fc, midY, hwm, p2.x + p2.w * fc, p2.y, hw2, "#1a1200");
            }
          }

          if (p1.w > 46) {
            ctx.save();
            ctx.fillStyle = "#fff6cc";
            ctx.font = `900 italic ${Math.max(10, Math.floor(p1.w * 0.14))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "bottom";
            ctx.fillText("RECORDE", p1.x, p2.y - Math.max(3, p1.w * 0.03));
            ctx.restore();
          }
        }

        // Subtle asphalt sheen / tire-track wear strips in the 4 lanes (1 batched fill per segment)
        if (n < 95) {
          const wearA = (0.095 * fogFactor).toFixed(3);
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

        // Lightweight translucent asphalt light pools beneath streetlamps (skip inside tunnels)
        if (!seg.isTunnel && seg.index % 5 === 0 && atmo.lampLight > 0.12 && n < 85) {
          const poolA = (atmo.lampLight * 0.16 * fogFactor).toFixed(3);
          ctx.fillStyle = `rgba(255, 210, 134, ${poolA})`;
          const rx = p1.w * 0.34;
          const ry = Math.max(1.5, (p1.y - p2.y) * 1.35);
          const poolY = (p1.y + p2.y) * 0.5;
          ctx.beginPath();
          ctx.ellipse(p1.x - p1.w * 0.68, poolY, rx, ry, 0, 0, Math.PI * 2);
          ctx.ellipse(p1.x + p1.w * 0.68, poolY, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // Solid outer edge lines
        const edgeCol = rgb(mix(atmo.fog, atmo.laneLine, fogFactor), 0.85);
        this.drawQuad(p1.x - p1.w * 0.96, p1.y, p1.w * 0.018, p2.x - p2.w * 0.96, p2.y, p2.w * 0.018, edgeCol);
        this.drawQuad(p1.x + p1.w * 0.96, p1.y, p1.w * 0.018, p2.x + p2.w * 0.96, p2.y, p2.w * 0.018, edgeCol);

        // Dashed 4-lane dividers (3 interior dividers at -0.5, 0, +0.5)
        if (seg.light) {
          const lineCol = rgb(mix(atmo.fog, atmo.laneLine, fogFactor), 0.9);
          for (const d of [-0.5, 0, 0.5]) {
            const lw1 = p1.w * (d === 0 ? 0.022 : 0.016);
            const lw2 = p2.w * (d === 0 ? 0.022 : 0.016);
            this.drawQuad(p1.x + p1.w * d, p1.y, lw1, p2.x + p2.w * d, p2.y, lw2, lineCol);
          }
        }

        // Subtle glowing cat's-eye reflectors at twilight/midnight
        if (atmo.lampLight > 0.35 && seg.index % 3 === 0) {
          const dotAlpha = atmo.lampLight * fogFactor * 0.8;
          ctx.fillStyle = `rgba(44, 246, 255, ${dotAlpha.toFixed(2)})`;
          const dr = Math.max(1.2, p1.w * 0.016);
          ctx.fillRect(p1.x - dr * 0.5, p1.y - dr * 0.5, dr, dr);
        }

        maxy = p2.y;
      }

      // Compute exact player car projection at worldZ = state.playerZ
      const playerWorldX = (foundPlayerSeg ? playerCurveX : 0) + state.playerX * Config.ROAD_HALF_WIDTH;
      const playerProj = this.project(playerWorldX, playerRoadY, state.playerZ, camX, camY, cameraZ, camD, pitchPx);
      let playerDrawn = false;

      // Back-to-front pass for guardrails, props, traffic cars, AND player car at exact depth order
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
            const carWet = wetBoost + (seg.isTunnel ? 0.25 : 0);
            this.drawTrafficCar(car, cp.x, cp.y, cp.scale, atmo, state.time, v.fogFactor, camXNorm, carWet, state.draftCarId);
          }
        };

        if (needsClip) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(-pad, -pad, W + pad * 2, v.clipY + pad);
          ctx.clip();
        }

        // Physical highway guardrails or vaulted tunnel walls/ceiling at segment depth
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
          // Segment is entirely farther than player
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
          // Segment contains or is nearer than player:
          // 1. Cars farther than playerZ
          if (hasCars) {
            for (const car of seg.cars) {
              if (car.z >= state.playerZ) drawSegCar(car);
            }
          }
          // 2. Player car at exact depth order (unclipped so bottom shadow never gets sliced by seg.z1)
          if (!playerDrawn && playerProj) {
            if (needsClip) ctx.restore();
            this.drawPlayerCar(state, atmo, state.time, playerProj, wetBoost);
            playerDrawn = true;
            if (needsClip) {
              ctx.save();
              ctx.beginPath();
              ctx.rect(-pad, -pad, W + pad * 2, v.clipY + pad);
              ctx.clip();
            }
          }
          // 3. Cars closer to camera than playerZ (overtaken cars passing behind)
          if (hasCars) {
            for (const car of seg.cars) {
              if (car.z < state.playerZ) drawSegCar(car);
            }
          }
          // 4. Props anchored at seg.z1 (nearer than playerZ)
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
        this.drawPlayerCar(state, atmo, state.time, playerProj, wetBoost);
      }

      // FX overlay (rendered inside camera transform so sparks/speedlines/rain/draft align with world)
      this.drawParticlesAndSpeedLines(particles, state, atmo, rainIntensity);

      ctx.restore();
      return atmo.name;
    }
  }

  window.Hyperway.Renderer = Renderer;
})();
