(function () {
  window.Hyperway = window.Hyperway || {};
  const Config = window.Hyperway.Config;
  const Audio = window.Hyperway.Audio;
  const Road = window.Hyperway.Road;
  const Traffic = window.Hyperway.Traffic;
  const Renderer = window.Hyperway.Renderer;

  const STORAGE_KEY_SCORE = "hyperway_best_score_v1";
  const STORAGE_KEY_DIST = "hyperway_best_dist_v1";

  class Game {
    constructor() {
      this.canvas = document.getElementById("gameCanvas");
      this.renderer = new Renderer(this.canvas);
      this.road = new Road();
      this.traffic = new Traffic(this.road);

      this.mode = "MENU"; // MENU | PLAYING | PAUSED | GAMEOVER
      this.time = 0;
      this.lastFrame = 0;

      // Input state
      this.keys = {
        left: false,
        right: false,
        up: false,
        down: false,
        nitro: false
      };

      // Player physics state
      this.playerZ = Config.PLAYER_Z_OFFSET + 400;
      this.playerX = 0.25;
      this.playerVelX = 0;
      this.steerAngle = 0;
      this.speed = 3400;
      this.nitro = Config.NITRO_MAX;
      this.isBoosting = false;
      this.fovBlend = 0;
      this.shake = 0;
      this.offroad = false;

      // Run stats
      this.score = 0;
      this.distanceKm = 0;
      this.topSpeedKmh = 0;
      this.combo = 1;
      this.maxCombo = 1;
      this.comboTimer = 0;
      this.nearMisses = 0;
      this.isNewRecord = false;

      // Best scores
      this.bestScore = parseInt(localStorage.getItem(STORAGE_KEY_SCORE) || "0", 10) || 0;
      this.bestDist = parseFloat(localStorage.getItem(STORAGE_KEY_DIST) || "0") || 0;

      // Particles
      this.particles = [];

      // DOM elements
      this.ui = {
        hud: document.getElementById("hud"),
        hudScore: document.getElementById("hudScore"),
        hudDistance: document.getElementById("hudDistance"),
        hudBest: document.getElementById("hudBest"),
        hudSpeed: document.getElementById("hudSpeed"),
        hudNitroPct: document.getElementById("hudNitroPct"),
        hudNitroFill: document.getElementById("hudNitroFill"),
        hudGear: document.getElementById("hudGear"),
        overdriveTag: document.getElementById("overdriveTag"),
        comboBadge: document.getElementById("comboBadge"),
        comboValue: document.getElementById("comboValue"),
        comboBarFill: document.getElementById("comboBarFill"),
        atmospherePill: document.getElementById("atmospherePill"),
        audioIcon: document.getElementById("audioIcon"),
        popupLayer: document.getElementById("popupLayer"),
        menuOverlay: document.getElementById("menuOverlay"),
        pauseOverlay: document.getElementById("pauseOverlay"),
        gameOverOverlay: document.getElementById("gameOverOverlay"),
        menuBestScore: document.getElementById("menuBestScore"),
        menuBestDist: document.getElementById("menuBestDist"),
        newRecordBadge: document.getElementById("newRecordBadge"),
        goScore: document.getElementById("goScore"),
        goDistance: document.getElementById("goDistance"),
        goTopSpeed: document.getElementById("goTopSpeed"),
        goMaxCombo: document.getElementById("goMaxCombo"),
        goNearMisses: document.getElementById("goNearMisses"),
        goBest: document.getElementById("goBest"),
        touchControls: document.getElementById("touchControls")
      };

      this.bindEvents();
      this.updateMenuRecords();
      this.resetWorld(true);

      this.lastFrame = performance.now();
      requestAnimationFrame((ts) => this.loop(ts));
    }

    bindEvents() {
      window.addEventListener("resize", () => this.renderer.resize());

      window.addEventListener("keydown", (e) => {
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(e.code)) {
          e.preventDefault();
        }
        Audio.init();

        switch (e.code) {
          case "ArrowLeft":
          case "KeyA":
            this.keys.left = true;
            break;
          case "ArrowRight":
          case "KeyD":
            this.keys.right = true;
            break;
          case "ArrowUp":
          case "KeyW":
            this.keys.up = true;
            break;
          case "ArrowDown":
          case "KeyS":
            this.keys.down = true;
            break;
          case "ShiftLeft":
          case "ShiftRight":
            this.keys.nitro = true;
            break;
          case "Space":
            if (this.mode === "MENU" || this.mode === "GAMEOVER") {
              this.startGame();
            } else {
              this.keys.nitro = true;
            }
            break;
          case "Enter":
            if (this.mode === "MENU" || this.mode === "GAMEOVER") {
              this.startGame();
            }
            break;
          case "KeyP":
          case "Escape":
            if (this.mode === "PLAYING") this.pauseGame();
            else if (this.mode === "PAUSED") this.resumeGame();
            break;
          case "KeyR":
            if (this.mode === "PLAYING" || this.mode === "PAUSED" || this.mode === "GAMEOVER") {
              this.startGame();
            }
            break;
          case "KeyM":
            this.toggleAudio();
            break;
        }
      });

      window.addEventListener("keyup", (e) => {
        switch (e.code) {
          case "ArrowLeft":
          case "KeyA":
            this.keys.left = false;
            break;
          case "ArrowRight":
          case "KeyD":
            this.keys.right = false;
            break;
          case "ArrowUp":
          case "KeyW":
            this.keys.up = false;
            break;
          case "ArrowDown":
          case "KeyS":
            this.keys.down = false;
            break;
          case "ShiftLeft":
          case "ShiftRight":
          case "Space":
            this.keys.nitro = false;
            break;
        }
      });

      document.getElementById("btnPlay").addEventListener("click", () => {
        Audio.init();
        this.startGame();
      });
      document.getElementById("btnPause").addEventListener("click", () => this.togglePause());
      document.getElementById("btnAudio").addEventListener("click", () => {
        Audio.init();
        this.toggleAudio();
      });
      document.getElementById("btnResume").addEventListener("click", () => this.resumeGame());
      document.getElementById("btnRestartPause").addEventListener("click", () => this.startGame());
      document.getElementById("btnMenuPause").addEventListener("click", () => this.returnToMenu());
      document.getElementById("btnRestart").addEventListener("click", () => this.startGame());
      document.getElementById("btnMenuGo").addEventListener("click", () => this.returnToMenu());

      // Touch controls for mobile/tablets
      const isTouch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
      if (isTouch) {
        this.bindHoldButton("touchLeft", "left");
        this.bindHoldButton("touchRight", "right");
        this.bindHoldButton("touchBrake", "down");
        this.bindHoldButton("touchNitro", "nitro");
      }
    }

    bindHoldButton(id, key) {
      const btn = document.getElementById(id);
      if (!btn) return;
      const down = (e) => {
        e.preventDefault();
        Audio.init();
        this.keys[key] = true;
      };
      const up = (e) => {
        e.preventDefault();
        this.keys[key] = false;
      };
      btn.addEventListener("touchstart", down, { passive: false });
      btn.addEventListener("touchend", up, { passive: false });
      btn.addEventListener("touchcancel", up, { passive: false });
      btn.addEventListener("mousedown", down);
      btn.addEventListener("mouseup", up);
      btn.addEventListener("mouseleave", up);
    }

    toggleAudio() {
      const muted = Audio.toggleMute();
      this.ui.audioIcon.textContent = muted ? "SOM OFF" : "SOM ON";
    }

    togglePause() {
      if (this.mode === "PLAYING") this.pauseGame();
      else if (this.mode === "PAUSED") this.resumeGame();
    }

    resetWorld(isMenuDemo) {
      this.road.reset();
      this.traffic.reset();
      this.particles = [];
      this.ui.popupLayer.innerHTML = "";

      this.playerZ = Config.PLAYER_Z_OFFSET + 400;
      this.playerX = 0.25;
      this.playerVelX = 0;
      this.steerAngle = 0;
      this.speed = isMenuDemo ? 4800 : 3000;
      this.nitro = Config.NITRO_MAX;
      this.isBoosting = false;
      this.fovBlend = 0;
      this.shake = 0;
      this.offroad = false;

      this.score = 0;
      this.distanceKm = 0;
      this.topSpeedKmh = 0;
      this.combo = 1;
      this.maxCombo = 1;
      this.comboTimer = 0;
      this.nearMisses = 0;
      this.isNewRecord = false;
    }

    startGame() {
      this.resetWorld(false);
      this.mode = "PLAYING";
      this.ui.menuOverlay.classList.add("hidden");
      this.ui.pauseOverlay.classList.add("hidden");
      this.ui.gameOverOverlay.classList.add("hidden");
      this.ui.hud.classList.remove("hidden");
      this.updateTouchVisibility(true);
      this.ui.hudBest.textContent = this.formatInt(this.bestScore);
      Audio.playStart();
    }

    pauseGame() {
      this.mode = "PAUSED";
      this.ui.pauseOverlay.classList.remove("hidden");
      this.updateTouchVisibility(false);
      Audio.updateEngine(0, false, false, 1);
    }

    resumeGame() {
      this.mode = "PLAYING";
      this.ui.pauseOverlay.classList.add("hidden");
      this.updateTouchVisibility(true);
      this.lastFrame = performance.now();
    }

    returnToMenu() {
      this.mode = "MENU";
      this.resetWorld(true);
      this.ui.hud.classList.add("hidden");
      this.ui.pauseOverlay.classList.add("hidden");
      this.ui.gameOverOverlay.classList.add("hidden");
      this.ui.menuOverlay.classList.remove("hidden");
      this.updateTouchVisibility(false);
      this.updateMenuRecords();
      Audio.updateEngine(0, false, false, 1);
    }

    updateTouchVisibility(show) {
      const isTouch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
      if (isTouch && show) {
        this.ui.touchControls.classList.remove("hidden");
      } else {
        this.ui.touchControls.classList.add("hidden");
      }
    }

    updateMenuRecords() {
      this.ui.menuBestScore.textContent = this.formatInt(this.bestScore);
      this.ui.menuBestDist.textContent = `${this.bestDist.toFixed(2)} km`;
      this.ui.hudBest.textContent = this.formatInt(this.bestScore);
    }

    spawnPopup(text, cls) {
      const el = document.createElement("div");
      el.className = `popup-text ${cls || ""}`;
      el.textContent = text;
      // Subtle random horizontal scatter so rapid combos don't stack invisibly
      const offset = (Math.random() - 0.5) * 90;
      el.style.left = `calc(50% + ${offset.toFixed(0)}px)`;
      this.ui.popupLayer.appendChild(el);
      setTimeout(() => el.remove(), 980);
    }

    spawnSparks(count, color, screenX, screenY, speedMul) {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const spd = (90 + Math.random() * 280) * (speedMul || 1);
        this.particles.push({
          x: screenX,
          y: screenY,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 60,
          size: 2.5 + Math.random() * 4.5,
          r: color[0],
          g: color[1],
          b: color[2],
          life: 0.25 + Math.random() * 0.35,
          maxLife: 0.6
        });
      }
    }

    onNearMiss(car) {
      this.nearMisses++;
      this.combo = Math.min(Config.COMBO_MAX, this.combo + 1);
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.comboTimer = Config.COMBO_DURATION;

      const speedKmh = this.speed / Config.UNITS_PER_KMH;
      const bonus = Math.round((Config.NEAR_MISS_BASE_PTS + speedKmh * 0.7) * this.combo);
      this.score += bonus;
      this.nitro = Math.min(Config.NITRO_MAX, this.nitro + Config.NITRO_NEAR_MISS_GAIN);

      // Re-trigger combo pop animation
      this.ui.comboBadge.classList.remove("hidden");
      this.ui.comboBadge.style.animation = "none";
      void this.ui.comboBadge.offsetWidth;
      this.ui.comboBadge.style.animation = "";

      const label = this.combo >= 5 ? `FINO INSANO +${bonus}` : `FINO +${bonus}`;
      this.spawnPopup(label, this.combo >= 5 ? "bonus" : "");
      Audio.playNearMiss(this.combo);

      const sideX = this.renderer.width * 0.5 + (car.x > this.playerX ? 90 : -90);
      this.spawnSparks(10, [44, 246, 255], sideX, this.renderer.height * 0.85, 0.8);
    }

    onScrape(car, pushDir) {
      this.playerVelX += pushDir * 2.1;
      this.speed = Math.max(Config.CRUISE_MIN_SPEED, this.speed * 0.82);
      this.combo = 1;
      this.comboTimer = 0;
      this.shake = Math.max(this.shake, 0.55);
      this.spawnPopup("RASPADA!", "scrape");
      Audio.playScrape();

      const sx = this.renderer.width * 0.5 + (pushDir < 0 ? 75 : -75);
      this.spawnSparks(18, [255, 196, 62], sx, this.renderer.height * 0.85, 1.15);
    }

    onCrash() {
      if (this.mode !== "PLAYING") return;
      this.mode = "GAMEOVER";
      this.shake = 1.4;
      this.isBoosting = false;
      this.updateTouchVisibility(false);

      Audio.playCrash();
      Audio.updateEngine(0, false, false, 1);

      this.spawnSparks(38, [255, 120, 60], this.renderer.width * 0.5, this.renderer.height * 0.82, 1.8);
      this.spawnSparks(22, [44, 246, 255], this.renderer.width * 0.5, this.renderer.height * 0.82, 1.5);

      const finalScore = Math.floor(this.score);
      if (finalScore > this.bestScore) {
        this.bestScore = finalScore;
        localStorage.setItem(STORAGE_KEY_SCORE, String(this.bestScore));
        this.isNewRecord = true;
      }
      if (this.distanceKm > this.bestDist) {
        this.bestDist = this.distanceKm;
        localStorage.setItem(STORAGE_KEY_DIST, this.bestDist.toFixed(3));
      }

      this.ui.newRecordBadge.classList.toggle("hidden", !this.isNewRecord);
      this.ui.goScore.textContent = this.formatInt(finalScore);
      this.ui.goDistance.textContent = `${this.distanceKm.toFixed(2)} km`;
      this.ui.goTopSpeed.textContent = `${Math.round(this.topSpeedKmh)} km/h`;
      this.ui.goMaxCombo.textContent = `x${this.maxCombo}`;
      this.ui.goNearMisses.textContent = String(this.nearMisses);
      this.ui.goBest.textContent = this.formatInt(this.bestScore);

      this.ui.gameOverOverlay.classList.remove("hidden");
    }

    updateParticles(dt) {
      const next = [];
      for (const pt of this.particles) {
        pt.life -= dt;
        if (pt.life <= 0) continue;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 420 * dt;
        next.push(pt);
      }
      this.particles = next;
    }

    updateMenuDemo(dt) {
      // Autopilot glides smoothly down the highway behind the menu
      const desiredX = this.traffic.findSafeAutopilotX(this.playerZ, this.playerX);
      const dx = desiredX - this.playerX;
      this.playerVelX += (dx * 4.5 - this.playerVelX) * Math.min(1, dt * 6);
      this.playerX += this.playerVelX * dt;
      this.steerAngle += (this.playerVelX * 0.65 - this.steerAngle) * Math.min(1, dt * 8);

      const targetSpeed = 5200;
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 2.5);
      this.playerZ += this.speed * dt;
      this.distanceKm = this.playerZ / (Config.UNITS_PER_METER * 1000);
      this.isBoosting = Math.sin(this.time * 0.45) > 0.72;
      this.fovBlend += ((this.isBoosting ? 0.65 : 0.15) - this.fovBlend) * Math.min(1, dt * 3);

      this.road.ensureAhead(this.playerZ);
      this.traffic.update(dt, this.playerZ, this.playerX, this.speed, this.distanceKm, null);
    }

    updatePlaying(dt) {
      const seg = this.road.getSegmentByZ(this.playerZ);
      const steerInput = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);

      // Nitro logic
      const wantsNitro = this.keys.nitro && this.nitro > 4 && !this.keys.down;
      this.isBoosting = wantsNitro;
      if (this.isBoosting) {
        this.nitro = Math.max(0, this.nitro - Config.NITRO_DRAIN * dt);
      } else {
        this.nitro = Math.min(Config.NITRO_MAX, this.nitro + Config.NITRO_PASSIVE_REGEN * dt);
      }

      // Speed dynamics
      const maxSpeed = this.isBoosting ? Config.BOOST_MAX_SPEED : Config.BASE_MAX_SPEED;
      if (this.keys.down) {
        this.speed -= Config.BRAKE_RATE * dt;
      } else if (this.isBoosting) {
        this.speed += Config.ACCEL_RATE * 1.95 * dt;
      } else if (this.keys.up) {
        this.speed += Config.ACCEL_RATE * dt;
      } else {
        // Auto-flow keeps the game exciting even without holding W
        this.speed += Config.AUTO_ACCEL_RATE * dt;
      }

      // Off-road shoulder drag
      this.offroad = Math.abs(this.playerX) > Config.OFFROAD_LIMIT;
      if (this.offroad && this.speed > 3600) {
        this.speed -= Config.OFFROAD_DECEL * dt;
        if (Math.random() < 0.45) {
          this.spawnSparks(1, [220, 210, 190], this.renderer.width * 0.5 + (this.playerX > 0 ? 55 : -55), this.renderer.height * 0.9, 0.4);
        }
      }

      this.speed = Math.max(Config.CRUISE_MIN_SPEED, Math.min(maxSpeed, this.speed));
      const speedRatio = this.speed / Config.BASE_MAX_SPEED;

      // Responsive steering with crisp counter-steer snap
      if (steerInput !== 0) {
        const snapBoost = Math.sign(this.playerVelX) !== steerInput && Math.abs(this.playerVelX) > 0.2 ? 1.85 : 1;
        this.playerVelX += steerInput * Config.STEER_ACCEL * snapBoost * dt;
      } else {
        this.playerVelX -= this.playerVelX * Math.min(1, Config.STEER_DAMPING * dt);
      }

      // Curve centrifugal pull (creates authentic highway driving feel)
      const curvePull = seg ? -seg.curve * speedRatio * Config.CENTRIFUGAL : 0;
      this.playerVelX += curvePull * dt;

      this.playerVelX = Math.max(-Config.STEER_MAX_VEL, Math.min(Config.STEER_MAX_VEL, this.playerVelX));
      this.playerX += this.playerVelX * dt;
      this.playerX = Math.max(-Config.MAX_PLAYER_X, Math.min(Config.MAX_PLAYER_X, this.playerX));

      // Guardrail bounce
      if (Math.abs(this.playerX) >= Config.MAX_PLAYER_X) {
        this.playerVelX *= -0.35;
        this.shake = Math.max(this.shake, 0.22);
      }

      // Visual roll angle
      const targetSteer = steerInput * 0.85 + this.playerVelX * 0.22;
      this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 11);

      // Advance infinitely
      const dz = this.speed * dt;
      this.playerZ += dz;
      const metersDelta = dz / Config.UNITS_PER_METER;
      this.distanceKm += metersDelta / 1000;

      const kmh = this.speed / Config.UNITS_PER_KMH;
      if (kmh > this.topSpeedKmh) this.topSpeedKmh = kmh;

      // Score scales with speed and active combo multiplier
      this.score += metersDelta * (1.2 + speedRatio * 1.4) * this.combo;

      // Combo decay timer
      if (this.combo > 1) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) {
          this.combo = 1;
          this.comboTimer = 0;
        }
      }

      // Camera FOV & shake
      const targetFov = this.isBoosting ? 1 : Math.max(0, (speedRatio - 0.5) * 0.7);
      this.fovBlend += (targetFov - this.fovBlend) * Math.min(1, dt * 4.5);
      this.shake = Math.max(0, this.shake - dt * 2.2);
      if (this.isBoosting) {
        this.shake = Math.max(this.shake, 0.14);
      } else if (this.offroad) {
        this.shake = Math.max(this.shake, 0.18);
      }

      // Gear estimation (1..6)
      const gear = Math.min(6, Math.max(1, Math.floor(kmh / 56) + 1));
      Audio.updateEngine(this.speed / Config.BASE_MAX_SPEED, this.isBoosting, true, gear);

      // Update world streams
      this.road.ensureAhead(this.playerZ);
      this.traffic.update(dt, this.playerZ, this.playerX, this.speed, this.distanceKm, {
        onNearMiss: (car) => this.onNearMiss(car),
        onScrape: (car, pushDir) => this.onScrape(car, pushDir),
        onCrash: (car) => this.onCrash(car)
      });

      this.updateHUD(kmh, gear);
    }

    updateHUD(kmh, gear) {
      this.ui.hudScore.textContent = this.formatInt(Math.floor(this.score));
      this.ui.hudDistance.textContent = `${this.distanceKm.toFixed(2)} km`;
      this.ui.hudSpeed.textContent = String(Math.round(kmh));
      this.ui.hudGear.textContent = String(gear);

      const nitroPct = Math.round((this.nitro / Config.NITRO_MAX) * 100);
      this.ui.hudNitroPct.textContent = `${nitroPct}%`;
      this.ui.hudNitroFill.style.width = `${nitroPct}%`;
      this.ui.overdriveTag.classList.toggle("hidden", !this.isBoosting);

      if (this.combo > 1) {
        this.ui.comboBadge.classList.remove("hidden");
        this.ui.comboValue.textContent = `x${this.combo}`;
        const pct = Math.max(0, Math.min(100, (this.comboTimer / Config.COMBO_DURATION) * 100));
        this.ui.comboBarFill.style.width = `${pct}%`;
      } else {
        this.ui.comboBadge.classList.add("hidden");
      }
    }

    formatInt(n) {
      return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    }

    loop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      this.time += dt;

      if (this.mode === "MENU") {
        this.updateMenuDemo(dt);
      } else if (this.mode === "PLAYING") {
        this.updatePlaying(dt);
      } else if (this.mode === "GAMEOVER") {
        this.shake = Math.max(0, this.shake - dt * 1.6);
      }

      this.updateParticles(dt);

      const renderState = {
        time: this.time,
        playerZ: this.playerZ,
        playerX: this.playerX,
        playerScreenOffsetX: this.playerX * 0.24,
        steerAngle: this.steerAngle,
        speedRatio: this.speed / Config.BASE_MAX_SPEED,
        distanceKm: this.distanceKm,
        isBoosting: this.isBoosting && this.mode !== "GAMEOVER",
        isBraking: this.keys.down && this.mode === "PLAYING",
        offroad: this.offroad && this.mode === "PLAYING",
        fovBlend: this.fovBlend,
        shake: this.shake
      };

      const atmoName = this.renderer.render(this.road, renderState, this.particles);
      this.ui.atmospherePill.textContent = atmoName;

      requestAnimationFrame((ts) => this.loop(ts));
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    window.Hyperway.instance = new Game();
  });
})();
