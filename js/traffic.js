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
      if (r < 0.62 + Math.min(0.14, distanceKm * 0.015)) return "coupe";
      return "sedan";
    }

    createCar(lane, z, distanceKm) {
      const type = this.pickType(distanceKm);
      const spec = Config.VEHICLES[type];
      const speedScale = 1 + Math.min(0.28, distanceKm * 0.018);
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
        canLaneChange: type !== "truck" && Math.random() < 0.32
      };
    }

    spawnWave(z, distanceKm) {
      const difficulty = Math.min(1, distanceKm / 12);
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

        // Avoid overlapping an existing car in same lane
        const tooClose = this.cars.some(
          (c) => Math.abs(c.z - spawnZ) < 1350 && Math.abs(c.x - Config.LANE_CENTERS[lane]) < 0.28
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
        if (Math.abs(c.x - targetX) < 0.34 && Math.abs(c.z - z) < 1500) {
          return false;
        }
      }
      return true;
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

      const playerHalfW = 135; // world units
      const playerHalfL = 210; // world units
      const playerWorldX = playerX * Config.ROAD_HALF_WIDTH;

      const alive = [];
      for (const car of this.cars) {
        car.z += car.speed * dt;

        // Remove cars well behind camera
        if (car.z < playerZ - Config.PLAYER_Z_OFFSET - 1200) {
          continue;
        }

        // Gentle lane-change AI ahead of player
        const distAhead = car.z - playerZ;
        if (car.canLaneChange && distAhead > 2800 && distAhead < 14000) {
          if (car.signalDir === 0) {
            car.laneChangeTimer += dt;
            if (car.laneChangeTimer > 2.2 + (car.id % 5) * 0.45) {
              car.laneChangeTimer = 0;
              const candidates = [];
              if (car.lane > 0 && this.isLaneFree(car.lane - 1, car.z, car.id)) candidates.push(-1);
              if (car.lane < Config.LANES - 1 && this.isLaneFree(car.lane + 1, car.z, car.id)) candidates.push(1);
              if (candidates.length > 0 && Math.random() < 0.42) {
                car.signalDir = pick(candidates);
                car.signalWait = 0.85;
                car.targetLane = car.lane + car.signalDir;
              }
            }
          } else {
            if (car.signalWait > 0) {
              car.signalWait -= dt;
            } else {
              const targetX = Config.LANE_CENTERS[car.targetLane];
              const diff = targetX - car.x;
              const move = Math.sign(diff) * Math.min(Math.abs(diff), dt * 0.68);
              car.x += move;
              if (Math.abs(diff) < 0.01) {
                car.x = targetX;
                car.lane = car.targetLane;
                car.signalDir = 0;
                car.canLaneChange = false;
              }
            }
          }
        }

        // Keep cars from running through slower cars in front in same lane
        for (const other of this.cars) {
          if (other.id === car.id) continue;
          const dz = other.z - car.z;
          if (dz > 0 && dz < (car.length + other.length) * 0.5 + 360 && Math.abs(other.x - car.x) < 0.25) {
            if (car.speed > other.speed) {
              car.speed += (other.speed - car.speed) * Math.min(1, dt * 4);
            }
          }
        }

        // Collision & near-miss check (only when callbacks provided)
        if (callbacks) {
          const carWorldX = car.x * Config.ROAD_HALF_WIDTH;
          const dx = Math.abs(playerWorldX - carWorldX);
          const dz = Math.abs(playerZ - car.z);
          const hitW = playerHalfW + car.width * 0.46;
          const hitL = playerHalfL + car.length * 0.42;

          if (dz < hitL && dx < hitW) {
            const overlapX = hitW - dx;
            const overlapZ = hitL - dz;
            // Side scrape if clearly grazing laterally rather than hitting dead-on rear
            if (overlapX < 48 && overlapX < overlapZ * 0.72 && !car.scraped) {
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

        // Attach to corresponding road segment for depth-sorted rendering
        const seg = this.road.getSegmentByZ(car.z);
        if (seg && seg.index >= baseSegIdx && seg.index < baseSegIdx + Config.DRAW_DISTANCE) {
          seg.cars.push(car);
        }

        alive.push(car);
      }

      this.cars = alive;
    }

    findSafeAutopilotX(playerZ, currentX) {
      let bestLane = Math.round(((currentX + 0.75) / 1.5) * 3);
      bestLane = Math.max(0, Math.min(3, bestLane));

      const laneDanger = [0, 0, 0, 0];
      for (const car of this.cars) {
        const dz = car.z - playerZ;
        if (dz > -400 && dz < 6200) {
          const proximity = 1 - Math.max(0, dz) / 6200;
          for (let l = 0; l < 4; l++) {
            const dx = Math.abs(Config.LANE_CENTERS[l] - car.x);
            if (dx < 0.36) {
              laneDanger[l] += 1 + proximity * 4;
            }
          }
        }
      }

      if (laneDanger[bestLane] < 0.5) {
        return Config.LANE_CENTERS[bestLane];
      }

      let safest = 0;
      for (let l = 1; l < 4; l++) {
        if (laneDanger[l] < laneDanger[safest]) safest = l;
      }
      return Config.LANE_CENTERS[safest];
    }
  }

  window.Hyperway.Traffic = TrafficManager;
})();
