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

      this.resize();
    }

    resize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    project(worldX, worldY, worldZ, camX, camY, camZ, camD) {
      const dz = worldZ - camZ;
      if (dz <= 1) return null;
      const scale = camD / dz;
      const halfW = this.width * 0.5;
      const halfH = this.height * 0.5;
      return {
        x: halfW + scale * (worldX - camX) * halfW,
        y: halfH - scale * (worldY - camY) * halfH,
        w: scale * Config.ROAD_HALF_WIDTH * halfW,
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

    drawSkyAndBackdrop(atmo, baseCurve, speedRatio, time) {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;
      const horizonY = H * 0.51;

      // Scroll parallax layers gently based on curve & speed
      const scroll = baseCurve * speedRatio * 0.65;
      this.skyOffset = (this.skyOffset + scroll * 0.8 + W) % W;
      this.hillOffset = (this.hillOffset + scroll * 1.8 + 1600) % 1600;
      this.cityOffset = (this.cityOffset + scroll * 3.1 + 1600) % 1600;

      // Sky gradient
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY + 30);
      skyGrad.addColorStop(0, rgb(atmo.skyTop));
      skyGrad.addColorStop(0.58, rgb(atmo.skyMid));
      skyGrad.addColorStop(1, rgb(atmo.skyHorizon));
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, horizonY + 40);

      // Stars
      if (atmo.stars > 0.02) {
        for (const s of this.stars) {
          const twinkle = 0.6 + 0.4 * Math.sin(time * 2.2 + s.phase);
          ctx.fillStyle = `rgba(255,255,255,${(atmo.stars * twinkle).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(((s.x * W - this.skyOffset * 0.25) % W + W) % W, s.y * H, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Glowing Sun / Moon
      const sunX = W * 0.5 + Math.sin(this.skyOffset * 0.002) * W * 0.04;
      const sunY = H * atmo.sunY;
      const sunR = atmo.sunSize * Math.min(1.2, Math.max(0.75, W / 1280));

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

      // Subtle synth scanline cutouts across bottom half of sun during warm moods
      if (atmo.stars < 0.7) {
        ctx.fillStyle = rgb(atmo.skyHorizon, 0.35);
        for (let i = 0; i < 4; i++) {
          const ly = sunY + sunR * (0.14 + i * 0.21);
          const lh = 2 + i * 1.6;
          ctx.fillRect(sunX - sunR, ly, sunR * 2, lh);
        }
      }

      // Far mountains
      this.drawMountainLayer(horizonY + 10, 95, atmo.mountainFar, this.hillOffset * 0.5, 0.0042, 0.4);
      // Near mountains
      this.drawMountainLayer(horizonY + 16, 60, atmo.mountainNear, this.hillOffset, 0.0075, 1.8);

      // Neon city skyline silhouette
      const tileW = 1600;
      const startX = -((this.cityOffset % tileW) + tileW) % tileW;
      ctx.save();
      for (let rep = 0; rep <= Math.ceil(W / tileW) + 1; rep++) {
        const baseX = startX + rep * tileW;
        for (const b of this.buildings) {
          const bx = baseX + b.x;
          if (bx + b.w < -20 || bx > W + 20) continue;
          const by = horizonY + 12 - b.h;
          ctx.fillStyle = rgb(atmo.cityColor);
          ctx.fillRect(bx, by, b.w, b.h + 26);

          if (b.hasAntenna) {
            ctx.fillRect(bx + b.w * 0.5 - 1, by - 16, 2, 16);
            ctx.fillStyle = rgb(atmo.cityWindow, 0.75);
            ctx.fillRect(bx + b.w * 0.5 - 1.5, by - 18, 3, 3);
          }

          // Lit windows
          ctx.fillStyle = rgb(atmo.cityWindow, 0.25 + atmo.lampLight * 0.45);
          for (let r = 0; r < b.winRows; r += 2) {
            for (let c = 0; c < b.winCols; c++) {
              if ((b.x + r * 7 + c * 13) % 3 === 0) continue;
              ctx.fillRect(bx + 5 + c * 10, by + 8 + r * 14, 4, 5);
            }
          }
        }
      }
      ctx.restore();

      // Atmospheric horizon haze band
      const haze = ctx.createLinearGradient(0, horizonY - 26, 0, horizonY + 46);
      haze.addColorStop(0, rgb(atmo.fog, 0));
      haze.addColorStop(0.55, rgb(atmo.fog, 0.42));
      haze.addColorStop(1, rgb(atmo.fog, 0));
      ctx.fillStyle = haze;
      ctx.fillRect(0, horizonY - 26, W, 72);

      // Ground base fill below horizon
      ctx.fillStyle = rgb(atmo.grassDark);
      ctx.fillRect(0, horizonY + 10, W, H - horizonY);
    }

    drawMountainLayer(baseY, amp, color, offset, freq, phase) {
      const ctx = this.ctx;
      const W = this.width;
      ctx.fillStyle = rgb(color);
      ctx.beginPath();
      ctx.moveTo(0, baseY + 60);
      const step = 28;
      for (let x = 0; x <= W + step; x += step) {
        const wx = x + offset;
        const h =
          Math.abs(Math.sin(wx * freq + phase)) * amp * 0.65 +
          Math.abs(Math.cos(wx * freq * 2.1 - phase)) * amp * 0.35;
        ctx.lineTo(x, baseY - h);
      }
      ctx.lineTo(W, baseY + 60);
      ctx.closePath();
      ctx.fill();
    }

    drawProp(prop, p, atmo) {
      const ctx = this.ctx;
      const s = p.scale;
      if (s <= 0) return;

      if (prop.type === "gantry") {
        const archW = p.w * 2.28;
        const archH = Math.max(12, 1320 * s * this.height * 0.5);
        const pillarW = Math.max(2, 58 * s * this.width * 0.5);
        const beamH = Math.max(4, 155 * s * this.height * 0.5);
        const xL = p.x - archW * 0.5;
        const xR = p.x + archW * 0.5;
        const yTop = p.y - archH;

        ctx.fillStyle = "#1b2236";
        ctx.fillRect(xL, yTop, pillarW, archH);
        ctx.fillRect(xR - pillarW, yTop, pillarW, archH);
        ctx.fillRect(xL, yTop, archW, beamH);

        // Glowing highway strip
        const stripColor = atmo.lampLight > 0.5 ? "#2cf6ff" : "#ffb830";
        ctx.fillStyle = stripColor;
        ctx.globalAlpha = 0.8;
        ctx.fillRect(xL + pillarW, yTop + beamH - Math.max(1.5, beamH * 0.2), archW - pillarW * 2, Math.max(1.5, beamH * 0.2));
        ctx.globalAlpha = 1;

        // Overhead directional sign panel
        if (archW > 90) {
          const signW = archW * 0.36;
          const signH = beamH * 0.92;
          const sx = p.x - signW * 0.5;
          const sy = yTop - signH * 0.1;
          ctx.fillStyle = "#0e2940";
          ctx.fillRect(sx, sy, signW, signH);
          ctx.strokeStyle = "#8ceeff";
          ctx.lineWidth = Math.max(1, 3 * s * 600);
          ctx.strokeRect(sx, sy, signW, signH);
          if (signW > 42) {
            ctx.fillStyle = "#e8fdff";
            ctx.font = `800 ${Math.max(7, Math.floor(signH * 0.45))}px "Segoe UI", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("HYPERWAY", p.x, sy + signH * 0.52);
          }
        }
        return;
      }

      const px = p.x + prop.offset * p.w;

      if (prop.type === "lamp") {
        const poleH = Math.max(6, 780 * s * this.height * 0.5);
        const poleW = Math.max(1.5, 22 * s * this.width * 0.5);
        const armW = Math.max(3, 140 * s * this.width * 0.5) * (prop.side < 0 ? 1 : -1);

        ctx.fillStyle = "#22293e";
        ctx.fillRect(px - poleW * 0.5, p.y - poleH, poleW, poleH);
        ctx.fillRect(px, p.y - poleH, armW, Math.max(1.5, poleW * 0.8));

        const lampX = px + armW;
        const lampY = p.y - poleH + poleW;
        const glowR = Math.max(3, 180 * s * this.width * 0.5);

        if (atmo.lampLight > 0.1) {
          const g = ctx.createRadialGradient(lampX, lampY, 1, lampX, lampY, glowR);
          g.addColorStop(0, `rgba(255, 225, 160, ${(0.85 * atmo.lampLight).toFixed(2)})`);
          g.addColorStop(0.3, `rgba(255, 186, 98, ${(0.32 * atmo.lampLight).toFixed(2)})`);
          g.addColorStop(1, "rgba(255, 186, 98, 0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(lampX, lampY, glowR, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = "#fff5d6";
        ctx.beginPath();
        ctx.arc(lampX, lampY, Math.max(1.4, poleW * 1.1), 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      if (prop.type === "chevron") {
        const w = Math.max(5, 140 * s * this.width * 0.5);
        const h = Math.max(6, 210 * s * this.height * 0.5);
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
        return;
      }

      if (prop.type === "tree") {
        const trunkH = Math.max(8, 620 * s * this.height * 0.5);
        const trunkW = Math.max(1.5, 42 * s * this.width * 0.5);
        ctx.fillStyle = "#2b1c36";
        ctx.fillRect(px - trunkW * 0.5, p.y - trunkH, trunkW, trunkH);

        const canopyR = Math.max(4, 210 * s * this.width * 0.5);
        const cx = px;
        const cy = p.y - trunkH;
        const hue = atmo.lampLight > 0.6 ? "#153d56" : "#1f4758";
        ctx.fillStyle = hue;
        ctx.beginPath();
        ctx.moveTo(cx, cy - canopyR * 0.55);
        ctx.lineTo(cx - canopyR, cy + canopyR * 0.25);
        ctx.lineTo(cx + canopyR, cy + canopyR * 0.25);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#2cf6ff";
        ctx.globalAlpha = 0.28 + atmo.lampLight * 0.22;
        ctx.beginPath();
        ctx.moveTo(cx, cy - canopyR * 0.55);
        ctx.lineTo(cx - canopyR * 0.22, cy + canopyR * 0.25);
        ctx.lineTo(cx + canopyR * 0.22, cy + canopyR * 0.25);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
        return;
      }

      if (prop.type === "billboard") {
        const bw = Math.max(12, 420 * s * this.width * 0.5);
        const bh = Math.max(8, 250 * s * this.height * 0.5);
        const legH = Math.max(6, 360 * s * this.height * 0.5);
        ctx.fillStyle = "#1c2235";
        ctx.fillRect(px - bw * 0.08, p.y - legH, bw * 0.16, legH);
        ctx.fillStyle = "#11182c";
        ctx.fillRect(px - bw * 0.5, p.y - legH - bh, bw, bh);
        ctx.strokeStyle = prop.side < 0 ? "#ff2e97" : "#2cf6ff";
        ctx.lineWidth = Math.max(1, bw * 0.03);
        ctx.strokeRect(px - bw * 0.5, p.y - legH - bh, bw, bh);
      }
    }

    drawTrafficCar(car, sx, sy, scale, atmo, time) {
      const ctx = this.ctx;
      const w = car.width * scale * this.width * 0.5 * 2;
      const h = car.height * scale * this.height * 0.5 * 1.9;
      if (w < 4 || h < 3) return;

      const x = sx - w * 0.5;
      const y = sy - h;

      // Ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
      ctx.beginPath();
      ctx.ellipse(sx, sy + h * 0.02, w * 0.56, Math.max(2, h * 0.11), 0, 0, Math.PI * 2);
      ctx.fill();

      // Rear wheels
      const wheelW = w * 0.17;
      const wheelH = h * 0.24;
      ctx.fillStyle = "#0b0d14";
      ctx.fillRect(x + w * 0.03, sy - wheelH, wheelW, wheelH);
      ctx.fillRect(x + w * 0.80, sy - wheelH, wheelW, wheelH);

      if (car.type === "truck") {
        // Cargo box
        ctx.fillStyle = car.color;
        roundRect(ctx, x, y, w, h * 0.82, w * 0.05);
        ctx.fill();
        // Cargo shade & stripe
        ctx.fillStyle = "rgba(15, 22, 40, 0.18)";
        ctx.fillRect(x + w * 0.04, y + h * 0.06, w * 0.92, h * 0.68);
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
        ctx.fillStyle = car.color;
        roundRect(ctx, x, bodyY, w, bodyH, w * 0.09);
        ctx.fill();

        // Lower body shadow
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        ctx.fillRect(x + w * 0.02, bodyY + bodyH * 0.65, w * 0.96, bodyH * 0.35);

        // Cabin greenhouse
        const cabW = w * (car.type === "suv" ? 0.86 : 0.74);
        const cabX = sx - cabW * 0.5;
        const cabH = h * (car.type === "suv" ? 0.42 : 0.38);
        ctx.fillStyle = car.color;
        roundRect(ctx, cabX, y + h * 0.04, cabW, cabH, w * 0.09);
        ctx.fill();

        // Rear windshield
        const glassW = cabW * 0.84;
        const glassX = sx - glassW * 0.5;
        const glassGrad = ctx.createLinearGradient(0, y + h * 0.08, 0, y + h * 0.36);
        glassGrad.addColorStop(0, "#10203a");
        glassGrad.addColorStop(1, "#2a4e7a");
        ctx.fillStyle = glassGrad;
        roundRect(ctx, glassX, y + h * 0.09, glassW, cabH * 0.68, w * 0.05);
        ctx.fill();

        // License plate
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(sx - w * 0.11, bodyY + bodyH * 0.52, w * 0.22, Math.max(1.5, h * 0.09));
      }

      // Glowing taillights
      const tailY = car.type === "truck" ? y + h * 0.81 : y + h * 0.56;
      const tailH = Math.max(2, h * 0.09);
      const tailW = w * 0.18;
      ctx.fillStyle = "#ff2a48";
      ctx.fillRect(x + w * 0.06, tailY, tailW, tailH);
      ctx.fillRect(x + w * 0.76, tailY, tailW, tailH);

      if (atmo.lampLight > 0.25 && w > 14) {
        const glowA = 0.24 + atmo.lampLight * 0.3;
        ctx.fillStyle = `rgba(255, 42, 72, ${glowA.toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(x + w * 0.15, tailY + tailH * 0.5, tailW * 0.9, tailH * 1.9, 0, 0, Math.PI * 2);
        ctx.ellipse(x + w * 0.85, tailY + tailH * 0.5, tailW * 0.9, tailH * 1.9, 0, 0, Math.PI * 2);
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
    }

    drawPlayerCar(state, atmo, time) {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;

      const scale = Math.min(1.18, Math.max(0.76, W / 1280));
      const baseX = W * 0.5 + state.playerScreenOffsetX * W * 0.15;
      const bounce = Math.sin(time * 28) * (state.offroad ? 3.5 : 0.8) * (state.speedRatio > 0.1 ? 1 : 0);
      const baseY = H * 0.905 + bounce;

      const carW = 196 * scale;
      const carH = 88 * scale;
      const tilt = state.steerAngle * 0.085;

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

      // Wide rear tires
      ctx.fillStyle = "#080b12";
      roundRect(ctx, -carW * 0.49, -28 * scale, 34 * scale, 31 * scale, 7 * scale);
      ctx.fill();
      roundRect(ctx, carW * 0.49 - 34 * scale, -28 * scale, 34 * scale, 31 * scale, 7 * scale);
      ctx.fill();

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
      ctx.lineTo(-carW * 0.40, -60 * scale);
      ctx.lineTo(carW * 0.40, -60 * scale);
      ctx.lineTo(carW * 0.50, -40 * scale);
      ctx.lineTo(carW * 0.48, -22 * scale);
      ctx.closePath();
      ctx.fill();

      // Magenta racing side accents
      ctx.fillStyle = "#ff2e97";
      ctx.beginPath();
      ctx.moveTo(-carW * 0.48, -42 * scale);
      ctx.lineTo(-carW * 0.36, -56 * scale);
      ctx.lineTo(-carW * 0.31, -56 * scale);
      ctx.lineTo(-carW * 0.42, -42 * scale);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(carW * 0.48, -42 * scale);
      ctx.lineTo(carW * 0.36, -56 * scale);
      ctx.lineTo(carW * 0.31, -56 * scale);
      ctx.lineTo(carW * 0.42, -42 * scale);
      ctx.closePath();
      ctx.fill();

      // Cabin & fastback rear glass
      ctx.fillStyle = "#0e1a30";
      ctx.beginPath();
      ctx.moveTo(-carW * 0.34, -58 * scale);
      ctx.lineTo(-carW * 0.24, -carH);
      ctx.lineTo(carW * 0.24, -carH);
      ctx.lineTo(carW * 0.34, -58 * scale);
      ctx.closePath();
      ctx.fill();

      // Glass highlight
      ctx.fillStyle = "rgba(116, 232, 255, 0.28)";
      ctx.beginPath();
      ctx.moveTo(-carW * 0.22, -62 * scale);
      ctx.lineTo(-carW * 0.14, -carH + 5 * scale);
      ctx.lineTo(carW * 0.08, -carH + 5 * scale);
      ctx.lineTo(carW * 0.02, -62 * scale);
      ctx.closePath();
      ctx.fill();

      // Rear GT wing
      ctx.fillStyle = "#161b2e";
      ctx.fillRect(-carW * 0.30, -76 * scale, 6 * scale, 18 * scale);
      ctx.fillRect(carW * 0.30 - 6 * scale, -76 * scale, 6 * scale, 18 * scale);
      ctx.fillStyle = "#1e273e";
      roundRect(ctx, -carW * 0.49, -82 * scale, carW * 0.98, 10 * scale, 4 * scale);
      ctx.fill();
      ctx.fillStyle = state.isBoosting ? "#2cf6ff" : "#ff2e97";
      ctx.fillRect(-carW * 0.46, -80 * scale, carW * 0.92, 2.5 * scale);

      // Full-width LED taillight bar
      const brakeBoost = state.isBraking ? 1 : 0;
      const tailGlow = brakeBoost ? "rgba(255, 30, 56, 0.9)" : "rgba(255, 42, 92, 0.55)";
      ctx.fillStyle = tailGlow;
      ctx.beginPath();
      ctx.ellipse(0, -45 * scale, carW * 0.42, (brakeBoost ? 14 : 9) * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = brakeBoost ? "#ff1f3d" : "#ff365e";
      roundRect(ctx, -carW * 0.42, -49 * scale, carW * 0.84, (brakeBoost ? 9 : 6.5) * scale, 3 * scale);
      ctx.fill();
      ctx.fillStyle = "#ffd6e0";
      ctx.fillRect(-carW * 0.38, -47 * scale, carW * 0.76, 2 * scale);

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

        // Nitro exhaust flame cones
        if (state.isBoosting) {
          const flicker = 0.75 + Math.random() * 0.48;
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

      ctx.restore();
    }

    drawParticlesAndSpeedLines(particles, state) {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;

      // Radial speed lines at high speed or Nitro
      const intensity = state.isBoosting
        ? 0.85
        : Math.max(0, (state.speedRatio - 0.62) / 0.38) * 0.55;

      if (intensity > 0.04) {
        const cx = W * 0.5;
        const cy = H * 0.48;
        const count = state.isBoosting ? 24 : 12;
        ctx.save();
        ctx.strokeStyle = state.isBoosting
          ? `rgba(116, 248, 255, ${(0.36 * intensity).toFixed(2)})`
          : `rgba(255, 255, 255, ${(0.22 * intensity).toFixed(2)})`;
        ctx.lineWidth = state.isBoosting ? 2 : 1.3;
        for (let i = 0; i < count; i++) {
          const angle = ((i * 2.39996 + state.time * 0.9) % (Math.PI * 2));
          const rStart = Math.min(W, H) * (0.34 + ((i * 19) % 10) * 0.02);
          const rEnd = Math.max(W, H) * 0.78;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * rStart, cy + Math.sin(angle) * rStart * 0.75);
          ctx.lineTo(cx + Math.cos(angle) * rEnd, cy + Math.sin(angle) * rEnd * 0.75);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Sparks, tire smoke & debris particles
      for (const pt of particles) {
        const alpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = `rgba(${pt.r}, ${pt.g}, ${pt.b}, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
        ctx.fill();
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
      const atmo = road.getAtmosphere(state.distanceKm);

      const fovDeg = Config.BASE_FOV + (Config.BOOST_FOV - Config.BASE_FOV) * Math.min(1, state.fovBlend);
      const camD = 1 / Math.tan((fovDeg * 0.5 * Math.PI) / 180);

      const cameraZ = Math.max(0, state.playerZ - Config.PLAYER_Z_OFFSET);
      const baseSeg = road.getSegmentByZ(cameraZ);
      const basePercent = (cameraZ - baseSeg.z1) / Config.SEGMENT_LENGTH;
      const playerY = road.sampleY(cameraZ);
      const camY = playerY + Config.CAMERA_HEIGHT;
      const camX = state.playerX * Config.ROAD_HALF_WIDTH * 0.76;

      ctx.save();
      if (state.shake > 0.05) {
        const sx = (Math.random() - 0.5) * state.shake * 16;
        const sy = (Math.random() - 0.5) * state.shake * 12;
        ctx.translate(sx, sy);
      }

      this.drawSkyAndBackdrop(atmo, baseSeg.curve, state.speedRatio, state.time);

      // Forward projection pass (builds clipped visible segment list)
      let x = 0;
      let dx = -(baseSeg.curve * basePercent);
      let maxy = H;
      const visible = [];

      for (let n = 0; n < Config.DRAW_DISTANCE; n++) {
        const seg = road.getSegmentByIndex(baseSeg.index + n);
        if (!seg) break;

        const p1 = this.project(x, seg.y1, seg.z1, camX, camY, cameraZ, camD);
        const p2 = this.project(x + dx, seg.y2, seg.z2, camX, camY, cameraZ, camD);
        const curveX1 = x;
        const curveX2 = x + dx;

        x += dx;
        dx += seg.curve;

        if (!p1 || !p2) continue;
        if (p2.y >= maxy || p2.y >= p1.y) {
          seg.clip = maxy;
          continue;
        }

        const fogFactor = Math.exp(-Math.pow(n / Config.DRAW_DISTANCE, 2) * Config.FOG_DENSITY);

        // Render terrain & road quad
        const grassColor = mix(atmo.fog, seg.light ? atmo.grassLight : atmo.grassDark, fogFactor);
        ctx.fillStyle = rgb(grassColor);
        ctx.fillRect(0, p2.y, W, p1.y - p2.y + 1);

        // Shoulder verge
        const shColor = mix(atmo.fog, seg.light ? atmo.roadDark : atmo.roadLight, fogFactor * 0.72);
        this.drawQuad(p1.x, p1.y, p1.w * 1.15, p2.x, p2.y, p2.w * 1.15, rgb(shColor));

        // Rumble strips
        const rumbleCol = mix(atmo.fog, seg.light ? atmo.rumbleLight : atmo.rumbleDark, fogFactor);
        this.drawQuad(p1.x, p1.y, p1.w * 1.06, p2.x, p2.y, p2.w * 1.06, rgb(rumbleCol));

        // Main asphalt
        const roadCol = mix(atmo.fog, seg.light ? atmo.roadLight : atmo.roadDark, fogFactor);
        this.drawQuad(p1.x, p1.y, p1.w, p2.x, p2.y, p2.w, rgb(roadCol));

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

        visible.push({ seg, p1, p2, curveX1, curveX2, clipY: maxy, fogFactor });
        maxy = p2.y;
      }

      // Back-to-front pass for props & traffic cars (proper occlusion & painter's order)
      for (let i = visible.length - 1; i >= 0; i--) {
        const v = visible[i];
        const seg = v.seg;

        // Roadside props & gantries
        if (seg.props && seg.props.length > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, W, v.clipY);
          ctx.clip();
          for (const prop of seg.props) {
            this.drawProp(prop, v.p1, atmo);
          }
          ctx.restore();
        }

        // Traffic vehicles sorted far-to-near inside the segment
        if (seg.cars && seg.cars.length > 0) {
          seg.cars.sort((a, b) => b.z - a.z);
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, 0, W, v.clipY);
          ctx.clip();
          for (const car of seg.cars) {
            const pct = Math.max(0, Math.min(1, (car.z - seg.z1) / Config.SEGMENT_LENGTH));
            const carWorldY = seg.y1 + (seg.y2 - seg.y1) * pct;
            const carCurveOffset = v.curveX1 + (v.curveX2 - v.curveX1) * pct;
            const carWorldX = carCurveOffset + car.x * Config.ROAD_HALF_WIDTH;
            const cp = this.project(carWorldX, carWorldY, car.z, camX, camY, cameraZ, camD);
            if (cp) {
              this.drawTrafficCar(car, cp.x, cp.y, cp.scale, atmo, state.time);
            }
          }
          ctx.restore();
        }
      }

      // Player supercar
      this.drawPlayerCar(state, atmo, state.time);

      // FX overlay
      this.drawParticlesAndSpeedLines(particles, state);

      ctx.restore();
      return atmo.name;
    }
  }

  window.Hyperway.Renderer = Renderer;
})();
