(function () {
  window.Hyperway = window.Hyperway || {};
  const Config = window.Hyperway.Config;

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  class TrafficManager {
    constructor(road) {
      this.road = road;
      this.cars = [];
      this.nextWaveZ = 5200;
      this.idCounter = 1;
    }

    reset() {
      this.cars = [];
      this.nextWaveZ = 5400;
      this.idCounter = 1;
      for (let i = 0; i < 8; i++) {
        this.spawnWave(this.nextWaveZ, 0);
      }
    }

    pickType(distanceKm) {
      const r = Math.random();
      if (r < 0.17) return "truck";
      if (r < 0.38) return "suv";
      if (r < 0.62 + Math.min(0.14, distanceKm * 0.02)) return "coupe";
      return "sedan";
    }

    createCar(lane, z, distanceKm) {
      const type = this.pickType(distanceKm);
      const spec = Config.VEHICLES[type];
      const speedScale = 1 + Math.min(0.28, distanceKm * 0.025);
      const baseSpeed = spec.minSpeed + Math.random() * (spec.maxSpeed - spec.minSpeed);
      const speed = baseSpeed * speedScale;

      return {
        id: this.idCounter++,
        type,
        lane,
        x: Config.LANE_CENTERS[lane],
        targetLane: lane,
        laneChangeTimer: 0,
        signalDir: 0,
        signalWait: 0,
        z,
        speed,
        width: spec.width,
        height: spec.height,
        length: spec.length,
        color: pick(spec.colors),
        nearMissed: false,
        scraped: false,
        isBraking: false,
        canLaneChange: type !== "truck" && Math.random() < 0.32
      };
    }

    spawnWave(z, distanceKm) {
      const difficulty = Math.min(1, distanceKm / 8);
      // Guarantee at least 1 free lane (max 3 cars per wave, usually 1-2)
      const r = Math.random();
      let count = 1;
      if (r < 0.42 + difficulty * 0.25) count = 2;
      if (r < 0.14 + difficulty * 0.22) count = 3;

      const lanes = [0, 1, 2, 3];
      for (let i = lanes.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [lanes[i], lanes[j]] = [lanes[j], lanes[i]];
      }

      for (let i = 0; i < count; i++) {
        const lane = lanes[i];
        const zJitter = (Math.random() - 0.5) * 900;
        const spawnZ = z + zJitter;

        // Avoid overlapping an existing car in same lane (or reserved target lane)
        const tooClose = this.cars.some(
          (c) =>
            Math.abs(c.z - spawnZ) < 1400 &&
            (Math.abs(c.x - Config.LANE_CENTERS[lane]) < 0.28 ||
              (c.signalDir !== 0 && c.targetLane === lane))
        );
        if (!tooClose) {
          this.cars.push(this.createCar(lane, spawnZ, distanceKm));
        }
      }

      const minGap = 2500 - difficulty * 700;
      const maxGap = 4200 - difficulty * 1150;
      this.nextWaveZ = z + minGap + Math.random() * (maxGap - minGap);
    }

    isLaneFree(lane, z, ignoreId) {
      const targetX = Config.LANE_CENTERS[lane];
      for (const c of this.cars) {
        if (c.id === ignoreId) continue;
        if (Math.abs(c.z - z) < 1550) {
          if (Math.abs(c.x - targetX) < 0.34) return false;
          if (c.signalDir !== 0 && c.targetLane === lane) return false;
        }
      }
      return true;
    }

    wouldBlockAllLanes(car, candidateLane) {
      const occupied = [false, false, false, false];
      occupied[car.lane] = true;
      occupied[candidateLane] = true;
      for (const c of this.cars) {
        if (c.id === car.id) continue;
        if (Math.abs(c.z - car.z) < 1650) {
          occupied[c.lane] = true;
          if (c.signalDir !== 0) {
            occupied[c.targetLane] = true;
          }
        }
      }
      return occupied[0] && occupied[1] && occupied[2] && occupied[3];
    }

    update(dt, playerZ, playerX, playerSpeed, distanceKm, callbacks) {
      const horizonZ = playerZ + Config.DRAW_DISTANCE * Config.SEGMENT_LENGTH + 4500;
      while (this.nextWaveZ < horizonZ) {
        this.spawnWave(this.nextWaveZ, distanceKm);
      }

      // Clear previous car lists on visible road segments
      const baseSegIdx = Math.floor(Math.max(0, playerZ - Config.PLAYER_Z_OFFSET) / Config.SEGMENT_LENGTH);
      for (let i = 0; i < Config.DRAW_DISTANCE + 4; i++) {
        const seg = this.road.getSegmentByIndex(baseSegIdx + i);
        if (seg) seg.cars.length = 0;
      }

      const playerHalfW = Config.PLAYER_WIDTH * 0.5;
      const playerHalfL = Config.PLAYER_LENGTH * 0.5;
      const playerWorldX = playerX * Config.ROAD_HALF_WIDTH;

      // Advance Z and prune cars well behind camera
      const alive = [];
      const despawnZ = playerZ - Config.PLAYER_Z_OFFSET - 1200;
      for (const car of this.cars) {
        car.z += car.speed * dt;
        if (car.z >= despawnZ) {
          alive.push(car);
        }
      }

      // Sort front-to-back (descending Z) so trailing cars cleanly clamp behind leading cars
      alive.sort((a, b) => b.z - a.z);

      for (let i = 0; i < alive.length; i++) {
        const car = alive[i];
        const distAhead = car.z - playerZ;

        // Lane-change AI: ALWAYS finish an in-progress lane change; only START new ones in safe window
        if (car.signalDir !== 0) {
          if (car.signalWait > 0) {
            car.signalWait -= dt;
          } else {
            const targetX = Config.LANE_CENTERS[car.targetLane];
            const diff = targetX - car.x;
            const move = Math.sign(diff) * Math.min(Math.abs(diff), dt * 0.72);
            car.x += move;
            if (Math.abs(diff) < 0.01) {
              car.x = targetX;
              car.lane = car.targetLane;
              car.signalDir = 0;
              car.canLaneChange = false;
            }
          }
        } else if (car.canLaneChange && distAhead > 2800 && distAhead < 14000) {
          car.laneChangeTimer += dt;
          if (car.laneChangeTimer > 2.2 + (car.id % 5) * 0.45) {
            car.laneChangeTimer = 0;
            const candidates = [];
            if (
              car.lane > 0 &&
              this.isLaneFree(car.lane - 1, car.z, car.id) &&
              !this.wouldBlockAllLanes(car, car.lane - 1)
            ) {
              candidates.push(-1);
            }
            if (
              car.lane < Config.LANES - 1 &&
              this.isLaneFree(car.lane + 1, car.z, car.id) &&
              !this.wouldBlockAllLanes(car, car.lane + 1)
            ) {
              candidates.push(1);
            }
            if (candidates.length > 0 && Math.random() < 0.42) {
              car.signalDir = pick(candidates);
              car.signalWait = 0.85;
              car.targetLane = car.lane + car.signalDir;
            }
          }
        }

        // Prevent fast cars from clipping through slower cars ahead in overlapping lanes
        car.isBraking = false;
        for (let j = 0; j < i; j++) {
          const ahead = alive[j];
          if (Math.abs(ahead.x - car.x) >= 0.30) continue;
          const dz = ahead.z - car.z;
          const minGap = (car.length + ahead.length) * 0.5 + 220;
          if (dz < minGap + 560 && car.speed > ahead.speed + 55) {
            car.isBraking = true;
            car.speed += (ahead.speed - car.speed) * Math.min(1, dt * 5.5);
          }
          if (dz < minGap) {
            car.isBraking = true;
            car.z = ahead.z - minGap;
            if (car.speed > ahead.speed) {
              car.speed = ahead.speed;
            }
          }
        }

        // Collision & near-miss check (only when callbacks provided)
        if (callbacks) {
          const carWorldX = car.x * Config.ROAD_HALF_WIDTH;
          const dx = Math.abs(playerWorldX - carWorldX);
          const dz = Math.abs(playerZ - car.z);
          const hitW = playerHalfW + car.width * 0.48;
          const hitL = playerHalfL + car.length * 0.44;

          if (dz < hitL && dx < hitW) {
            const overlapX = hitW - dx;
            const overlapZ = hitL - dz;
            // Side scrape if clearly grazing laterally rather than hitting dead-on rear
            if (overlapX < 52 && overlapX < overlapZ * 0.72 && !car.scraped) {
              car.scraped = true;
              const pushDir = playerWorldX >= carWorldX ? 1 : -1;
              callbacks.onScrape(car, pushDir);
            } else if (!car.scraped) {
              callbacks.onCrash(car);
            }
          } else if (
            !car.nearMissed &&
            !car.scraped &&
            playerZ > car.z + car.length * 0.12 &&
            playerZ - car.z < 520 &&
            dx < hitW + 175 &&
            playerSpeed / Config.UNITS_PER_KMH >= Config.NEAR_MISS_MIN_KMH
          ) {
            car.nearMissed = true;
            callbacks.onNearMiss(car);
          }
        }

        // Attach to corresponding road segment for depth-sorted rendering (safe when null)
        const seg = this.road.getSegmentByZ(car.z);
        if (seg && seg.index >= baseSegIdx && seg.index < baseSegIdx + Config.DRAW_DISTANCE) {
          seg.cars.push(car);
        }
      }

      this.cars = alive;
    }

    findDraftTarget(playerZ, playerX, playerSpeed, offroad) {
      if (offroad) return null;
      const kmh = playerSpeed / Config.UNITS_PER_KMH;
      if (kmh <= Config.DRAFT_MIN_KMH) return null;

      let bestCar = null;
      let bestDz = Infinity;
      for (let i = 0; i < this.cars.length; i++) {
        const car = this.cars[i];
        const dz = car.z - playerZ;
        if (dz < Config.DRAFT_MIN_DZ || dz > Config.DRAFT_MAX_DZ) continue;
        if (Math.abs(car.x - playerX) >= Config.DRAFT_MAX_DX) continue;
        if (dz < bestDz) {
          bestDz = dz;
          bestCar = car;
        }
      }

      if (!bestCar) return null;
      const strength = 1 - (bestDz - Config.DRAFT_MIN_DZ) / (Config.DRAFT_MAX_DZ - Config.DRAFT_MIN_DZ);
      return { car: bestCar, dz: bestDz, strength: Math.max(0.15, Math.min(1, strength)) };
    }

    findSafeAutopilotX(playerZ, currentX) {
      let currentLane = Math.round(((currentX + 0.75) / 1.5) * 3);
      currentLane = Math.max(0, Math.min(3, currentLane));

      const laneDanger = [0, 0, 0, 0];
      const immediateBlocked = [false, false, false, false];
      for (const car of this.cars) {
        const dz = car.z - playerZ;
        if (dz > -450 && dz < 6500) {
          const proximity = 1 - Math.max(0, dz) / 6500;
          for (let l = 0; l < 4; l++) {
            const dx = Math.abs(Config.LANE_CENTERS[l] - car.x);
            const reserved = car.signalDir !== 0 && car.targetLane === l;
            if (dx < 0.38 || reserved) {
              laneDanger[l] += 1 + proximity * 4.5;
              if (dz > -420 && dz < 2100) {
                immediateBlocked[l] = true;
              }
            }
          }
        }
      }

      if (laneDanger[currentLane] < 0.4) {
        return Config.LANE_CENTERS[currentLane];
      }

      const isPathClear = (from, to) => {
        if (from === to) return true;
        const step = to > from ? 1 : -1;
        for (let l = from + step; l !== to + step; l += step) {
          if (immediateBlocked[l]) return false;
        }
        return true;
      };

      // Pick the safest lane whose intermediate path is not blocked
      let bestLane = currentLane;
      let bestScore = laneDanger[currentLane];
      for (let l = 0; l < 4; l++) {
        if (!isPathClear(currentLane, l)) continue;
        // Slight preference for closer lanes on ties
        const score = laneDanger[l] + Math.abs(l - currentLane) * 0.08;
        if (score < bestScore) {
          bestScore = score;
          bestLane = l;
        }
      }

      return Config.LANE_CENTERS[bestLane];
    }
  }

  window.Hyperway.Traffic = TrafficManager;
})();
