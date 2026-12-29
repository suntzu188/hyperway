(function () {
  window.Hyperway = window.Hyperway || {};
  const Config = window.Hyperway.Config;
  const Audio = window.Hyperway.Audio;
  const Road = window.Hyperway.Road;
  const Traffic = window.Hyperway.Traffic;
  const Renderer = window.Hyperway.Renderer;

  const STORAGE_KEY_SCORE = "hyperway_best_score_v1";
  const STORAGE_KEY_DIST = "hyperway_best_dist_v1";
  const STORAGE_KEY_INTRO = "hyperway_intro_seen_v03";
  const STORAGE_KEY_CAMERA = "hyperway_camera_mode_v03";
  const MAX_PARTICLES = 220;

  const STORY_LINES = [
    "E aí, viajante! Sou o Ben, cuido dessa oficina na beira da estrada faz uns bons anos. O sol do Arizona hoje tá bonito demais pra ficar parado.",
    "Terminei de revisar o seu primeiro carro: um Nomad '86. Ele não é nenhum foguete de corrida — é um clássico confiável que encosta nos 180 km/h com calma.",
    "A rodovia lá fora não tem pressa. Curta o deserto, troque de faixa suave e use o Overdrive só quando quiser sentir o vento bater mais forte.",
    "Pronto? Tá tudo calibrado e com o tanque cheio. Toma aqui a chave do Nomad '86 — boa viagem pela estrada!"
  ];

  class Game {
    constructor() {
      this.canvas = document.getElementById("gameCanvas");
      this.renderer = new Renderer(this.canvas);
      this.road = new Road();
      this.traffic = new Traffic(this.road);

      this.mode = "MENU"; // MENU | STORY | PLAYING | PAUSED | CRASHING | GAMEOVER
      this.time = 0;
      this.lastFrame = 0;

      // Camera mode ("third" | "hood"), persisted in localStorage
      this.cameraMode = localStorage.getItem(STORAGE_KEY_CAMERA) === "hood" ? "hood" : "third";

      // RPG Story Intro state
      this.introSeen = localStorage.getItem(STORAGE_KEY_INTRO) === "1";
      this.storyIndex = 0;
      this.storyCharFloat = 0;
      this.storyLastBlipChar = 0;
      this.storyLineDone = false;
      this.storyLaunchAfter = true;

      // Crash slow-mo sequence state
      this.crashTimer = 0;
      this.crashDuration = 0.55;
      this.hitStopDuration = 0.07;
      this.crashSpin = 0;
      this.crashSpinDir = 1;

      // Input state (separate shift/space/touch nitro so releasing one doesn't cancel another)
      this.keys = {
        left: false,
        right: false,
        up: false,
        down: false,
        shiftNitro: false,
        spaceNitro: false,
        touchNitro: false
      };
      this.isTouchDevice = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

      // Player physics state
      this.playerZ = Config.PLAYER_Z_OFFSET + 400;
      this.playerX = 0.25;
      this.playerVelX = 0;
      this.steerAngle = 0;
      this.speed = 3450;
      this.nitro = Config.NITRO_MAX;
      this.nitroLocked = false;
      this.isBoosting = false;
      this.fovBlend = 0;
      this.shake = 0;
      this.offroad = false;
      this.inTunnel = false;
      this.isDrafting = false;
      this.draftTarget = null;
      this.guardrailCooldown = 0;
      this.tireChirpCooldown = 0;
      this.comboPopToggle = false;

      // Sector checkpoints & live distance record line
      this.nextSectorKm = 1.0;
      this.runBestDist = 0;
      this.recordLineZ = -1;
      this.recordBroken = false;

      // HUD dirty-check cache (avoids redundant DOM mutations every frame)
      this.hudCache = {
        score: "",
        dist: "",
        speed: "",
        gear: "",
        rpmLit: -1,
        rpmRedline: false,
        nitroPct: -1,
        nitroScale: "",
        overdrive: false,
        drafting: false,
        comboVisible: false,
        comboText: "",
        comboScale: "",
        atmo: ""
      };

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
        rpmBar: document.getElementById("rpmBar"),
        rpmSegs: Array.from(document.querySelectorAll("#rpmBar .rpm-seg")),
        draftTag: document.getElementById("draftTag"),
        overdriveTag: document.getElementById("overdriveTag"),
        comboBadge: document.getElementById("comboBadge"),
        comboValue: document.getElementById("comboValue"),
        comboBarFill: document.getElementById("comboBarFill"),
        atmospherePill: document.getElementById("atmospherePill"),
        btnCamera: document.getElementById("btnCamera"),
        camModeTag: document.getElementById("camModeTag"),
        iconAudioOn: document.getElementById("iconAudioOn"),
        iconAudioOff: document.getElementById("iconAudioOff"),
        iconPause: document.getElementById("iconPause"),
        iconPlay: document.getElementById("iconPlay"),
        popupLayer: document.getElementById("popupLayer"),
        menuOverlay: document.getElementById("menuOverlay"),
        storyOverlay: document.getElementById("storyOverlay"),
        storyBox: document.getElementById("storyBox"),
        storyText: document.getElementById("storyText"),
        storyProgress: document.getElementById("storyProgress"),
        storyKeyHandoff: document.getElementById("storyKeyHandoff"),
        btnStoryNext: document.getElementById("btnStoryNext"),
        btnStorySkip: document.getElementById("btnStorySkip"),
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
      this.syncCameraUI();
      this.updateMenuRecords();
      this.resetWorld(true);

      this.lastFrame = performance.now();
      requestAnimationFrame((ts) => this.loop(ts));
    }

    clearKeys() {
      this.keys.left = false;
      this.keys.right = false;
      this.keys.up = false;
      this.keys.down = false;
      this.keys.shiftNitro = false;
      this.keys.spaceNitro = false;
      this.keys.touchNitro = false;
    }

    bindEvents() {
      window.addEventListener("resize", () => this.renderer.resize());

      window.addEventListener("blur", () => {
        this.clearKeys();
        if (this.mode === "PLAYING") this.pauseGame();
        Audio.suspend();
      });

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          this.clearKeys();
          if (this.mode === "PLAYING") this.pauseGame();
          Audio.suspend();
        } else {
          this.lastFrame = performance.now();
          if (this.mode === "PLAYING") Audio.resume();
        }
      });

      window.addEventListener("keydown", (e) => {
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(e.code)) {
          e.preventDefault();
        }
        Audio.init();

        if (this.mode === "STORY") {
          if (!e.repeat) {
            if (e.code === "Space" || e.code === "Enter") {
              this.advanceStory();
            } else if (e.code === "Escape") {
              this.finishStory();
            } else if (e.code === "KeyM") {
              this.toggleAudio();
            }
          }
          return;
        }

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
            this.keys.shiftNitro = true;
            break;
          case "Space":
            if (this.mode === "MENU") {
              if (!e.repeat) this.handlePlayClick();
            } else if (this.mode === "GAMEOVER") {
              if (!e.repeat) this.startGame();
            } else {
              this.keys.spaceNitro = true;
            }
            break;
          case "Enter":
            if (!e.repeat) {
              if (this.mode === "MENU") this.handlePlayClick();
              else if (this.mode === "GAMEOVER") this.startGame();
            }
            break;
          case "KeyC":
            if (!e.repeat && (this.mode === "PLAYING" || this.mode === "PAUSED" || this.mode === "MENU")) {
              this.toggleCamera();
            }
            break;
          case "KeyP":
          case "Escape":
            if (!e.repeat) {
              if (this.mode === "PLAYING") this.pauseGame();
              else if (this.mode === "PAUSED") this.resumeGame();
            }
            break;
          case "KeyR":
            if (!e.repeat && (this.mode === "PLAYING" || this.mode === "PAUSED" || this.mode === "CRASHING" || this.mode === "GAMEOVER")) {
              this.startGame();
            }
            break;
          case "KeyM":
            if (!e.repeat) this.toggleAudio();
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
            this.keys.shiftNitro = false;
            break;
          case "Space":
            this.keys.spaceNitro = false;
            break;
        }
      });

      document.getElementById("btnPlay").addEventListener("click", () => {
        Audio.init();
        this.handlePlayClick();
      });
      document.getElementById("btnStory").addEventListener("click", () => {
        Audio.init();
        this.openStory(true);
      });
      this.ui.btnStorySkip.addEventListener("click", (e) => {
        e.stopPropagation();
        Audio.init();
        this.finishStory();
      });
      this.ui.btnStoryNext.addEventListener("click", (e) => {
        e.stopPropagation();
        Audio.init();
        this.advanceStory();
      });
      this.ui.storyBox.addEventListener("click", () => {
        Audio.init();
        this.advanceStory();
      });
      this.ui.btnCamera.addEventListener("click", () => {
        Audio.init();
        this.toggleCamera();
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

      // Touch controls for mobile/tablets (auto-full-throttle enabled when not braking)
      if (this.isTouchDevice) {
        this.bindHoldButton("touchLeft", "left");
        this.bindHoldButton("touchRight", "right");
        this.bindHoldButton("touchBrake", "down");
        this.bindHoldButton("touchNitro", "touchNitro");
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

    handlePlayClick() {
      if (!this.introSeen) {
        this.openStory(true);
      } else {
        this.startGame();
      }
    }

    openStory(launchAfter) {
      this.mode = "STORY";
      this.storyLaunchAfter = launchAfter !== false;
      this.storyIndex = 0;
      this.ui.menuOverlay.classList.add("hidden");
      this.ui.storyOverlay.classList.remove("hidden");
      this.loadStoryLine(0);
    }

    loadStoryLine(index) {
      this.storyIndex = index;
      this.storyCharFloat = 0;
      this.storyLastBlipChar = 0;
      this.storyLineDone = false;
      const isLast = index === STORY_LINES.length - 1;
      this.ui.storyProgress.textContent = `${index + 1} / ${STORY_LINES.length}`;
      this.ui.storyText.textContent = "";
      this.ui.storyKeyHandoff.classList.toggle("hidden", !isLast);
      this.ui.btnStoryNext.textContent = isLast ? "PEGAR A CHAVE E SAIR" : "PRÓXIMO ▶";
    }

    updateStory(dt) {
      if (this.storyLineDone) return;
      const fullText = STORY_LINES[this.storyIndex] || "";
      this.storyCharFloat += dt * 42; // Crisp, pleasant typewriter pace
      const count = Math.min(fullText.length, Math.floor(this.storyCharFloat));
      if (count !== this.ui.storyText.textContent.length) {
        this.ui.storyText.textContent = fullText.slice(0, count);
        if (count - this.storyLastBlipChar >= 3) {
          this.storyLastBlipChar = count;
          const ch = fullText.charAt(count - 1);
          if (ch && ch !== " ") {
            Audio.playTalkBlip();
          }
        }
      }
      if (count >= fullText.length) {
        this.storyLineDone = true;
      }
    }

    advanceStory() {
      if (this.mode !== "STORY") return;
      const fullText = STORY_LINES[this.storyIndex] || "";
      if (!this.storyLineDone) {
        this.storyCharFloat = fullText.length;
        this.ui.storyText.textContent = fullText;
        this.storyLineDone = true;
        return;
      }
      if (this.storyIndex < STORY_LINES.length - 1) {
        this.loadStoryLine(this.storyIndex + 1);
      } else {
        this.finishStory();
      }
    }

    finishStory() {
      this.introSeen = true;
      try {
        localStorage.setItem(STORAGE_KEY_INTRO, "1");
      } catch (e) {}
      this.ui.storyOverlay.classList.add("hidden");
      if (this.storyLaunchAfter) {
        this.startGame();
      } else {
        this.mode = "MENU";
        this.ui.menuOverlay.classList.remove("hidden");
      }
    }

    toggleCamera() {
      this.cameraMode = this.cameraMode === "hood" ? "third" : "hood";
      try {
        localStorage.setItem(STORAGE_KEY_CAMERA, this.cameraMode);
      } catch (e) {}
      this.syncCameraUI();
      if (this.mode === "PLAYING") {
        this.spawnPopup(this.cameraMode === "hood" ? "CÂMERA: 1ª PESSOA (CAPÔ)" : "CÂMERA: 3ª PESSOA", "");
      }
    }

    syncCameraUI() {
      const isHood = this.cameraMode === "hood";
      if (this.ui.camModeTag) {
        this.ui.camModeTag.textContent = isHood ? "1ª" : "3ª";
      }
      if (this.ui.btnCamera) {
        this.ui.btnCamera.classList.toggle("is-hood", isHood);
      }
    }

    toggleAudio() {
      const muted = Audio.toggleMute();
      this.ui.iconAudioOn.classList.toggle("hidden", muted);
      this.ui.iconAudioOff.classList.toggle("hidden", !muted);
    }

    setPauseIcon(paused) {
      this.ui.iconPause.classList.toggle("hidden", paused);
      this.ui.iconPlay.classList.toggle("hidden", !paused);
    }

    togglePause() {
      if (this.mode === "PLAYING") this.pauseGame();
      else if (this.mode === "PAUSED") this.resumeGame();
    }

    getGearForKmh(kmh) {
      const t = Config.GEAR_THRESHOLDS;
      for (let g = 1; g <= 5; g++) {
        if (kmh < t[g] || g === 5) return g;
      }
      return 5;
    }

    resetWorld(isMenuDemo) {
      this.road.reset();
      this.traffic.reset();
      this.renderer.resetCamera();
      this.particles = [];
      this.ui.popupLayer.innerHTML = "";

      this.playerZ = Config.PLAYER_Z_OFFSET + 400;
      this.playerX = 0.25;
      this.playerVelX = 0;
      this.steerAngle = 0;
      this.speed = isMenuDemo ? 3450 : 2100; // ~115 km/h demo, ~70 km/h relaxed launch
      this.nitro = Config.NITRO_MAX;
      this.nitroLocked = false;
      this.isBoosting = false;
      this.fovBlend = 0;
      this.shake = 0;
      this.offroad = false;
      this.inTunnel = false;
      this.isDrafting = false;
      this.draftTarget = null;
      this.guardrailCooldown = 0;
      this.tireChirpCooldown = 0;
      this.crashTimer = 0;
      this.crashSpin = 0;
      this.crashSpinDir = 1;

      // Reset sector checkpoints & snapshot live record line Z
      this.nextSectorKm = 1.0;
      this.runBestDist = this.bestDist;
      this.recordBroken = false;
      this.recordLineZ = (!isMenuDemo && this.runBestDist >= 0.25)
        ? (this.playerZ + this.runBestDist * 1000 * Config.UNITS_PER_METER)
        : -1;

      // Explicitly reset HUD badge classes & dirty-check cache so restarts never leave stale UI
      this.ui.overdriveTag.classList.add("hidden");
      this.ui.draftTag.classList.add("hidden");
      this.ui.comboBadge.classList.add("hidden");
      this.ui.rpmBar.classList.remove("redline");

      this.hudCache.score = "";
      this.hudCache.dist = "";
      this.hudCache.speed = "";
      this.hudCache.gear = "";
      this.hudCache.rpmLit = -1;
      this.hudCache.rpmRedline = false;
      this.hudCache.nitroPct = -1;
      this.hudCache.nitroScale = "";
      this.hudCache.overdrive = false;
      this.hudCache.drafting = false;
      this.hudCache.comboVisible = false;
      this.hudCache.comboText = "";
      this.hudCache.comboScale = "";
      this.hudCache.atmo = "";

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
      this.setPauseIcon(false);
      this.ui.menuOverlay.classList.add("hidden");
      this.ui.storyOverlay.classList.add("hidden");
      this.ui.pauseOverlay.classList.add("hidden");
      this.ui.gameOverOverlay.classList.add("hidden");
      this.ui.hud.classList.remove("hidden");
      this.updateTouchVisibility(true);
      this.ui.hudBest.textContent = this.formatInt(this.bestScore);
      Audio.resume();
      Audio.playStart();
    }

    pauseGame() {
      this.mode = "PAUSED";
      this.setPauseIcon(true);
      this.clearKeys();
      this.ui.pauseOverlay.classList.remove("hidden");
      this.updateTouchVisibility(false);
      Audio.updateEngine(0, false, false, 1, 0);
      Audio.suspend();
    }

    resumeGame() {
      this.mode = "PLAYING";
      this.setPauseIcon(false);
      this.ui.pauseOverlay.classList.add("hidden");
      this.updateTouchVisibility(true);
      this.lastFrame = performance.now();
      Audio.resume();
    }

    returnToMenu() {
      this.mode = "MENU";
      this.setPauseIcon(false);
      this.clearKeys();
      this.resetWorld(true);
      this.ui.hud.classList.add("hidden");
      this.ui.storyOverlay.classList.add("hidden");
      this.ui.pauseOverlay.classList.add("hidden");
      this.ui.gameOverOverlay.classList.add("hidden");
      this.ui.menuOverlay.classList.remove("hidden");
      this.updateTouchVisibility(false);
      this.updateMenuRecords();
      Audio.updateEngine(0, false, false, 1, 0);
    }

    updateTouchVisibility(show) {
      if (this.isTouchDevice && show) {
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
      const offset = (Math.random() - 0.5) * 90;
      el.style.left = `calc(50% + ${offset.toFixed(0)}px)`;
      this.ui.popupLayer.appendChild(el);
      setTimeout(() => el.remove(), 980);
    }

    spawnSparks(count, color, screenX, screenY, speedMul, type) {
      const pType = type || "spark";
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= MAX_PARTICLES) break;
        const angle = Math.random() * Math.PI * 2;
        const spd = (110 + Math.random() * 320) * (speedMul || 1);
        const maxLife = pType === "ember" ? (0.18 + Math.random() * 0.22) : (0.28 + Math.random() * 0.34);
        this.particles.push({
          type: pType,
          x: screenX,
          y: screenY,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 65,
          size: 2.0 + Math.random() * 3.2,
          r: color[0],
          g: color[1],
          b: color[2],
          life: maxLife,
          maxLife
        });
      }
    }

    spawnSmoke(count, screenX, screenY, spreadX) {
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= MAX_PARTICLES) break;
        const maxLife = 0.28 + Math.random() * 0.26;
        this.particles.push({
          type: "smoke",
          x: screenX + (Math.random() - 0.5) * (spreadX || 16),
          y: screenY + (Math.random() - 0.5) * 6,
          vx: (Math.random() - 0.5) * 48,
          vy: 30 + Math.random() * 55,
          size: 7 + Math.random() * 7,
          r: 205,
          g: 200,
          b: 192,
          life: maxLife,
          maxLife
        });
      }
    }

    spawnDebris(count, screenX, screenY) {
      const palette = [[232, 184, 92], [194, 92, 62], [230, 224, 210], [52, 56, 66]];
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= MAX_PARTICLES) break;
        const col = palette[i % palette.length];
        const angle = -Math.PI * 0.1 - Math.random() * Math.PI * 0.8;
        const spd = 150 + Math.random() * 320;
        const maxLife = 0.45 + Math.random() * 0.45;
        this.particles.push({
          type: "debris",
          x: screenX + (Math.random() - 0.5) * 32,
          y: screenY + (Math.random() - 0.5) * 18,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 80,
          size: 4 + Math.random() * 5,
          r: col[0],
          g: col[1],
          b: col[2],
          life: maxLife,
          maxLife
        });
      }
    }

    onNearMiss(car) {
      this.nearMisses++;
      this.combo = Math.min(Config.COMBO_MAX, this.combo + 1);
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.comboTimer = Config.COMBO_DURATION;

      // Grounded, non-exaggerated overtake bonus (25 * combo -> 25..125 pts)
      const bonus = Math.round(Config.NEAR_MISS_BASE_PTS * this.combo);
      this.score += bonus;
      this.nitro = Math.min(Config.NITRO_MAX, this.nitro + Config.NITRO_NEAR_MISS_GAIN);

      this.ui.comboBadge.classList.remove("hidden", "combo-pop-a", "combo-pop-b");
      this.comboPopToggle = !this.comboPopToggle;
      this.ui.comboBadge.classList.add(this.comboPopToggle ? "combo-pop-a" : "combo-pop-b");
      this.hudCache.comboVisible = true;

      const label = this.combo >= 4 ? `FINO PERFEITO +${bonus}` : `ULTRAPASSAGEM +${bonus}`;
      this.spawnPopup(label, this.combo >= 4 ? "bonus" : "");
      Audio.playNearMiss(this.combo);

      if (this.cameraMode !== "hood") {
        const ps = this.renderer.lastPlayerScreen;
        const sideX = ps.x + (car.x > this.playerX ? ps.w * 0.55 : -ps.w * 0.55);
        this.spawnSparks(8, [255, 206, 118], sideX, ps.y - ps.h * 0.45, 0.7);
      }
    }

    onScrape(car, pushDir) {
      this.playerVelX += pushDir * 1.65;
      this.speed = Math.max(Config.CRUISE_MIN_SPEED, this.speed * 0.85);
      this.combo = 1;
      this.comboTimer = 0;
      this.shake = Math.max(this.shake, 0.42);
      this.spawnPopup("RASPADA!", "scrape");
      Audio.playScrape();

      const ps = this.renderer.lastPlayerScreen;
      const sx = ps.x + (pushDir < 0 ? ps.w * 0.5 : -ps.w * 0.5);
      this.spawnSparks(14, [255, 196, 62], sx, ps.y - ps.h * 0.45, 1.0);
    }

    onCrash(car) {
      if (this.mode !== "PLAYING") return;
      this.mode = "CRASHING";
      this.crashTimer = 0;
      this.crashSpin = 0;
      this.crashSpinDir = car && this.playerX < car.x ? -1 : 1;
      this.shake = 1.25;
      this.isBoosting = false;
      this.updateTouchVisibility(false);

      Audio.playCrash();
      Audio.updateEngine(0, false, false, 1, 0);

      const ps = this.renderer.lastPlayerScreen;
      this.spawnSparks(28, [255, 148, 66], ps.x, ps.y - ps.h * 0.5, 1.6);
      this.spawnDebris(14, ps.x, ps.y - ps.h * 0.45);
      this.spawnSmoke(8, ps.x, ps.y - ps.h * 0.25, ps.w * 0.6);

      // Persist records immediately so nothing is lost even on instant restart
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
    }

    finishCrash() {
      this.mode = "GAMEOVER";
      const finalScore = Math.floor(this.score);
      this.ui.newRecordBadge.classList.toggle("hidden", !this.isNewRecord);
      this.ui.goScore.textContent = this.formatInt(finalScore);
      this.ui.goDistance.textContent = `${this.distanceKm.toFixed(2)} km`;
      this.ui.goTopSpeed.textContent = `${Math.round(this.topSpeedKmh)} km/h`;
      this.ui.goMaxCombo.textContent = `x${this.maxCombo}`;
      this.ui.goNearMisses.textContent = String(this.nearMisses);
      this.ui.goBest.textContent = this.formatInt(this.bestScore);

      this.ui.gameOverOverlay.classList.remove("hidden");
    }

    updateCrashing(rawDt) {
      this.crashTimer += rawDt;

      if (this.crashTimer < this.hitStopDuration) {
        return 0;
      }

      const simDt = rawDt * 0.25;
      this.crashSpin += this.crashSpinDir * rawDt * 1.1;
      this.playerX = Math.max(
        -Config.MAX_PLAYER_X,
        Math.min(Config.MAX_PLAYER_X, this.playerX + this.crashSpinDir * rawDt * 0.4)
      );
      this.speed = Math.max(500, this.speed * Math.pow(0.22, rawDt));
      this.playerZ += this.speed * simDt;
      this.shake = Math.max(0.2, this.shake - rawDt * 1.8);

      if (Math.random() < 0.55) {
        const ps = this.renderer.lastPlayerScreen;
        this.spawnSparks(2, [255, 165, 62], ps.x + (Math.random() - 0.5) * ps.w * 0.5, ps.y - ps.h * 0.35, 0.85);
      }
      if (Math.random() < 0.35) {
        const ps = this.renderer.lastPlayerScreen;
        this.spawnSmoke(1, ps.x, ps.y, ps.w * 0.5);
      }

      this.road.ensureAhead(this.playerZ);
      this.traffic.update(simDt, this.playerZ, this.playerX, this.speed, this.distanceKm, null);

      if (this.crashTimer >= this.crashDuration) {
        this.finishCrash();
      }
      return simDt;
    }

    updateParticles(dt) {
      let write = 0;
      for (let i = 0; i < this.particles.length; i++) {
        const pt = this.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) continue;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        if (pt.type === "smoke") {
          pt.vx *= Math.pow(0.25, dt);
        } else if (pt.type === "ember") {
          pt.vy += 120 * dt;
        } else {
          pt.vy += 420 * dt;
        }
        this.particles[write++] = pt;
      }
      this.particles.length = write;
    }

    updateMenuDemo(dt) {
      // Relaxed autopilot cruise down the Arizona highway behind menu & story
      const desiredX = this.traffic.findSafeAutopilotX(this.playerZ, this.playerX);
      const dx = desiredX - this.playerX;
      this.playerVelX += (dx * 3.8 - this.playerVelX) * Math.min(1, dt * 5.5);
      this.playerX += this.playerVelX * dt;
      this.steerAngle += (this.playerVelX * 0.65 - this.steerAngle) * Math.min(1, dt * 7.5);

      const targetSpeed = 3600; // ~120 km/h smooth highway cruise
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 2.2);
      this.playerZ += this.speed * dt;
      this.distanceKm = this.playerZ / (Config.UNITS_PER_METER * 1000);
      const demoSeg = this.road.getSegmentByZ(this.playerZ);
      this.inTunnel = !!(demoSeg && demoSeg.isTunnel);
      this.isDrafting = false;
      this.draftTarget = null;
      this.isBoosting = false;
      this.fovBlend += (0.12 - this.fovBlend) * Math.min(1, dt * 3);

      this.road.ensureAhead(this.playerZ);
      this.traffic.update(dt, this.playerZ, this.playerX, this.speed, this.distanceKm, null);
    }

    updatePlaying(dt) {
      const seg = this.road.getSegmentByZ(this.playerZ);
      const steerInput = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);

      // Off-road & tunnel check
      this.offroad = Math.abs(this.playerX) > Config.OFFROAD_LIMIT;
      this.inTunnel = !!(seg && seg.isTunnel);
      if (this.guardrailCooldown > 0) {
        this.guardrailCooldown = Math.max(0, this.guardrailCooldown - dt);
      }
      if (this.tireChirpCooldown > 0) {
        this.tireChirpCooldown = Math.max(0, this.tireChirpCooldown - dt);
      }

      // Slipstream / Drafting (VÁCUO) detection
      this.draftTarget = this.traffic.findDraftTarget(this.playerZ, this.playerX, this.speed, this.offroad);
      this.isDrafting = !!this.draftTarget && !this.keys.down;

      // Overdrive / Turbo logic with hysteresis & off-road lockout
      const nitroPressed = this.keys.shiftNitro || this.keys.spaceNitro || this.keys.touchNitro;
      if (this.nitro <= 0) {
        this.nitroLocked = true;
      } else if (this.nitroLocked && this.nitro >= Config.NITRO_UNLOCK_THRESHOLD) {
        this.nitroLocked = false;
      }

      const wasBoosting = this.isBoosting;
      const wantsNitro = nitroPressed && !this.nitroLocked && this.nitro > 0 && !this.keys.down && !this.offroad;
      this.isBoosting = wantsNitro;
      if (this.isBoosting && !wasBoosting) {
        Audio.playNitroIgnite();
      }

      if (this.isBoosting) {
        this.nitro = Math.max(0, this.nitro - Config.NITRO_DRAIN * dt);
        if (this.nitro <= 0) {
          this.nitroLocked = true;
          this.isBoosting = false;
        }
      } else {
        const regenRate = this.isDrafting ? Config.NITRO_DRAFT_REGEN : Config.NITRO_PASSIVE_REGEN;
        this.nitro = Math.min(Config.NITRO_MAX, this.nitro + regenRate * dt);
      }

      // Smooth highway cruiser speed dynamics (~155 km/h normal, ~182 km/h Overdrive)
      const draftAccelMul = this.isDrafting ? 1.12 : 1.0;
      const baseTopSpeed = this.isDrafting ? Config.BASE_MAX_SPEED * 1.04 : Config.BASE_MAX_SPEED;
      if (this.keys.down) {
        this.speed -= Config.BRAKE_RATE * dt;
      } else if (this.isBoosting) {
        this.speed = Math.min(Config.BOOST_MAX_SPEED, this.speed + Config.ACCEL_RATE * 1.55 * draftAccelMul * dt);
      } else if (this.speed > baseTopSpeed) {
        this.speed = Math.max(baseTopSpeed, this.speed - Config.COAST_DECEL * dt);
      } else if (!this.offroad) {
        const accel = ((this.keys.up || this.isTouchDevice) ? Config.ACCEL_RATE : Config.AUTO_ACCEL_RATE) * draftAccelMul;
        this.speed = Math.min(baseTopSpeed, this.speed + accel * dt);
      } else if (this.speed < Config.OFFROAD_MAX_SPEED) {
        this.speed = Math.min(Config.OFFROAD_MAX_SPEED, this.speed + Config.AUTO_ACCEL_RATE * 0.65 * dt);
      }

      // Off-road shoulder drag & faster combo decay
      if (this.offroad) {
        if (this.speed > Config.OFFROAD_MAX_SPEED) {
          this.speed = Math.max(Config.OFFROAD_MAX_SPEED, this.speed - Config.OFFROAD_DECEL * dt);
        }
        if (this.combo > 1) {
          this.comboTimer -= dt * 2.0;
        }
        if (this.cameraMode !== "hood" && Math.random() < 0.35) {
          const ps = this.renderer.lastPlayerScreen;
          this.spawnSparks(1, [215, 178, 134], ps.x + (this.playerX > 0 ? ps.w * 0.42 : -ps.w * 0.42), ps.y, 0.35);
        }
      }

      this.speed = Math.max(Config.CRUISE_MIN_SPEED, this.speed);
      const speedRatio = this.speed / Config.BASE_MAX_SPEED;
      const preKmh = this.speed / Config.UNITS_PER_KMH;

      // Gentle high-speed steering authority scaling above 140 km/h for planted precision
      const hiSpeedSteerScale = preKmh > 140
        ? Math.max(0.88, 1 - ((preKmh - 140) / 45) * 0.12)
        : 1.0;

      // Smooth, forgiving steering with clean counter-steer recovery
      if (steerInput !== 0) {
        const snapBoost = Math.sign(this.playerVelX) !== steerInput && Math.abs(this.playerVelX) > 0.2 ? 1.55 : 1;
        this.playerVelX += steerInput * Config.STEER_ACCEL * hiSpeedSteerScale * snapBoost * dt;
      } else {
        this.playerVelX -= this.playerVelX * Math.min(1, Config.STEER_DAMPING * dt);
      }

      // Gentle centrifugal curve pull
      const curvePull = seg ? -seg.curve * (speedRatio * speedRatio) * Config.CENTRIFUGAL : 0;
      this.playerVelX += curvePull * dt;

      const maxSteerVel = Config.STEER_MAX_VEL * hiSpeedSteerScale;
      this.playerVelX = Math.max(-maxSteerVel, Math.min(maxSteerVel, this.playerVelX));
      this.playerX += this.playerVelX * dt;

      // Guardrail collision at MAX_PLAYER_X
      if (Math.abs(this.playerX) >= Config.MAX_PLAYER_X) {
        const wallSign = Math.sign(this.playerX);
        this.playerX = wallSign * Config.MAX_PLAYER_X;
        this.playerVelX = -wallSign * Math.max(0.45, Math.abs(this.playerVelX) * 0.38);
        this.shake = Math.max(this.shake, 0.28);

        if (this.guardrailCooldown <= 0) {
          this.guardrailCooldown = 0.42;
          this.speed = Math.max(Config.CRUISE_MIN_SPEED, this.speed * 0.88);
          if (this.combo > 1) {
            this.combo = 1;
            this.comboTimer = 0;
          }
          Audio.playGuardrailScrape();
          const ps = this.renderer.lastPlayerScreen;
          this.spawnSparks(12, [255, 196, 62], ps.x + wallSign * ps.w * 0.5, ps.y - ps.h * 0.4, 0.95);
        }
      }

      // Visual roll angle
      const targetSteer = steerInput * 0.78 + this.playerVelX * 0.22;
      this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 10);

      // Advance infinitely
      const dz = this.speed * dt;
      this.playerZ += dz;
      const metersDelta = dz / Config.UNITS_PER_METER;
      this.distanceKm += metersDelta / 1000;

      // Sector checkpoints every 1.0 km (+100 pts & +20% Turbo)
      if (this.distanceKm >= this.nextSectorKm) {
        const sectorNum = Math.round(this.nextSectorKm);
        this.nextSectorKm += 1.0;
        this.score += Config.SECTOR_BONUS_PTS;
        this.nitro = Math.min(Config.NITRO_MAX, this.nitro + Config.NITRO_SECTOR_GAIN);
        this.spawnPopup(`SETOR ${sectorNum} • +${Config.SECTOR_BONUS_PTS} PTS • +${Config.NITRO_SECTOR_GAIN}% TURBO`, "sector");
        Audio.playCheckpoint();
      }

      // Live distance record line crossing celebration
      if (this.runBestDist >= 0.25 && !this.recordBroken && this.distanceKm >= this.runBestDist) {
        this.recordBroken = true;
        this.spawnPopup("NOVO RECORDE DE DISTÂNCIA!", "record");
        Audio.playRecordChime();
      }

      const kmh = this.speed / Config.UNITS_PER_KMH;
      if (kmh > this.topSpeedKmh) this.topSpeedKmh = kmh;

      // Balanced, grounded distance scoring (~10 pts / 100m base)
      this.score += metersDelta * 0.1 * (1 + speedRatio * 0.4) * this.combo;

      // Combo decay timer (relaxed 6.0s window)
      if (this.combo > 1) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) {
          this.combo = 1;
          this.comboTimer = 0;
        }
      }

      // Gentle camera FOV & subtle road vibration
      const targetFov = this.isBoosting ? 1 : Math.max(0, (speedRatio - 0.55) * 0.55);
      this.fovBlend += (targetFov - this.fovBlend) * Math.min(1, dt * 3.8);
      this.shake = Math.max(0, this.shake - dt * 2.2);
      if (this.isBoosting) {
        this.shake = Math.max(this.shake, 0.06);
      } else if (this.offroad) {
        this.shake = Math.max(this.shake, 0.12);
      }

      // Realistic 5-speed gear estimation (1..5 mapped across 0..182 km/h)
      const gear = this.getGearForKmh(kmh);
      Audio.updateEngine(this.speed / Config.BASE_MAX_SPEED, this.isBoosting, true, gear, kmh, this.inTunnel);

      // Subtle overdrive exhaust & tire smoke (skipped behind car when in hood view)
      if (this.cameraMode !== "hood") {
        const ps = this.renderer.lastPlayerScreen;
        if (this.isBoosting && this.particles.length < MAX_PARTICLES && Math.random() < 0.5) {
          const exSide = Math.random() < 0.5 ? -0.22 : 0.22;
          this.particles.push({
            type: "ember",
            x: ps.x + exSide * ps.w + (Math.random() - 0.5) * 5,
            y: ps.y - ps.h * 0.16,
            vx: (Math.random() - 0.5) * 55 - this.steerAngle * 50,
            vy: 120 + Math.random() * 150,
            size: 2.0 + Math.random() * 1.8,
            r: 255,
            g: 186,
            b: 82,
            life: 0.2,
            maxLife: 0.2
          });
        }
        const hardCurveCarve =
          !this.offroad &&
          speedRatio > 0.78 &&
          Math.abs(this.steerAngle) > 0.52 &&
          ((seg && Math.abs(seg.curve) > 1.2) || Math.abs(this.steerAngle) > 0.68);
        if (!this.offroad && (hardCurveCarve || (this.keys.down && speedRatio > 0.62))) {
          if (Math.random() < 0.42) {
            this.spawnSmoke(1, ps.x - ps.w * 0.36, ps.y, 10);
            this.spawnSmoke(1, ps.x + ps.w * 0.36, ps.y, 10);
          }
          if (hardCurveCarve && this.tireChirpCooldown <= 0) {
            this.tireChirpCooldown = 0.52;
            Audio.playTireChirp(Math.min(1, (speedRatio - 0.55) * 0.85));
          }
        }
      }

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
      const c = this.hudCache;
      const scoreStr = this.formatInt(Math.floor(this.score));
      if (scoreStr !== c.score) {
        c.score = scoreStr;
        this.ui.hudScore.textContent = scoreStr;
      }

      const distStr = `${this.distanceKm.toFixed(2)} km`;
      if (distStr !== c.dist) {
        c.dist = distStr;
        this.ui.hudDistance.textContent = distStr;
      }

      const speedStr = String(Math.round(kmh));
      if (speedStr !== c.speed) {
        c.speed = speedStr;
        this.ui.hudSpeed.textContent = speedStr;
      }

      const gearStr = String(gear);
      if (gearStr !== c.gear) {
        c.gear = gearStr;
        this.ui.hudGear.textContent = gearStr;
      }

      // Synced 14-segment LED RPM bar across 5 gears (0..185 km/h)
      const thresholds = Config.GEAR_THRESHOLDS;
      const gMin = thresholds[gear - 1];
      const gSpan = Math.max(25, thresholds[gear] - gMin);
      const rawRpm = Math.max(0.10, Math.min(1, (kmh - gMin) / gSpan + (this.isBoosting ? 0.12 : 0)));
      const rpmLit = Math.min(14, Math.max(1, Math.round(rawRpm * 14)));
      if (rpmLit !== c.rpmLit) {
        c.rpmLit = rpmLit;
        const segs = this.ui.rpmSegs;
        for (let i = 0; i < segs.length; i++) {
          segs[i].classList.toggle("lit", i < rpmLit);
        }
      }
      const rpmRedline = rpmLit >= 12;
      if (rpmRedline !== c.rpmRedline) {
        c.rpmRedline = rpmRedline;
        this.ui.rpmBar.classList.toggle("redline", rpmRedline);
      }

      const nitroRatio = Math.max(0, Math.min(1, this.nitro / Config.NITRO_MAX));
      const nitroPct = Math.round(nitroRatio * 100);
      if (nitroPct !== c.nitroPct) {
        c.nitroPct = nitroPct;
        this.ui.hudNitroPct.textContent = `${nitroPct}%`;
      }
      const nitroScale = nitroRatio.toFixed(3);
      if (nitroScale !== c.nitroScale) {
        c.nitroScale = nitroScale;
        this.ui.hudNitroFill.style.transform = `scaleX(${nitroScale})`;
      }

      if (this.isBoosting !== c.overdrive) {
        c.overdrive = this.isBoosting;
        this.ui.overdriveTag.classList.toggle("hidden", !this.isBoosting);
      }

      if (this.isDrafting !== c.drafting) {
        c.drafting = this.isDrafting;
        this.ui.draftTag.classList.toggle("hidden", !this.isDrafting);
      }

      const comboVisible = this.combo > 1;
      if (comboVisible !== c.comboVisible) {
        c.comboVisible = comboVisible;
        this.ui.comboBadge.classList.toggle("hidden", !comboVisible);
      }
      if (comboVisible) {
        const comboText = `x${this.combo}`;
        if (comboText !== c.comboText) {
          c.comboText = comboText;
          this.ui.comboValue.textContent = comboText;
        }
        const comboScale = Math.max(0, Math.min(1, this.comboTimer / Config.COMBO_DURATION)).toFixed(3);
        if (comboScale !== c.comboScale) {
          c.comboScale = comboScale;
          this.ui.comboBarFill.style.transform = `scaleX(${comboScale})`;
        }
      }
    }

    formatInt(n) {
      return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    }

    loop(now) {
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      const isPaused = this.mode === "PAUSED";
      let renderDt = isPaused ? 0 : rawDt;

      if (!isPaused) {
        if (this.mode === "MENU") {
          this.time += rawDt;
          this.updateMenuDemo(rawDt);
          this.updateParticles(rawDt);
        } else if (this.mode === "STORY") {
          this.time += rawDt;
          this.updateMenuDemo(rawDt);
          this.updateStory(rawDt);
          this.updateParticles(rawDt);
        } else if (this.mode === "PLAYING") {
          this.time += rawDt;
          this.updatePlaying(rawDt);
          this.updateParticles(rawDt);
        } else if (this.mode === "CRASHING") {
          const simDt = this.updateCrashing(rawDt);
          renderDt = simDt;
          this.time += simDt;
          if (simDt > 0) {
            this.updateParticles(simDt * 1.4);
          }
        } else if (this.mode === "GAMEOVER") {
          this.time += rawDt;
          this.shake = Math.max(0, this.shake - rawDt * 1.6);
          this.updateParticles(rawDt);
        }
      }

      const renderState = {
        dt: renderDt,
        time: this.time,
        playerZ: this.playerZ,
        playerX: this.playerX,
        steerAngle: this.steerAngle,
        crashSpin: (this.mode === "CRASHING" || this.mode === "GAMEOVER") ? this.crashSpin : 0,
        speedRatio: this.speed / Config.BASE_MAX_SPEED,
        distanceKm: this.distanceKm,
        cameraMode: this.cameraMode,
        isBoosting: this.isBoosting && this.mode !== "GAMEOVER" && this.mode !== "CRASHING",
        isBraking: this.keys.down && this.mode === "PLAYING",
        isDrafting: this.isDrafting && this.mode === "PLAYING",
        draftCarId: (this.isDrafting && this.mode === "PLAYING" && this.draftTarget) ? this.draftTarget.car.id : 0,
        draftStrength: (this.draftTarget && this.mode === "PLAYING") ? this.draftTarget.strength : 0,
        inTunnel: this.inTunnel,
        recordLineZ: (this.mode === "MENU" || this.mode === "STORY") ? -1 : this.recordLineZ,
        offroad: this.offroad && this.mode === "PLAYING",
        fovBlend: this.fovBlend,
        shake: isPaused ? 0 : this.shake
      };

      const atmoName = this.renderer.render(this.road, renderState, this.particles);
      if (atmoName !== this.hudCache.atmo) {
        this.hudCache.atmo = atmoName;
        this.ui.atmospherePill.textContent = atmoName;
      }

      requestAnimationFrame((ts) => this.loop(ts));
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    window.Hyperway.instance = new Game();
  });
})();
