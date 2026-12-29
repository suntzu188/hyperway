(function () {
  window.Hyperway = window.Hyperway || {};

  const Config = {
    VERSION: "0.2",

    // Road geometry & projection
    ROAD_HALF_WIDTH: 1200,      // Total road width = 2400 world units (4 lanes x 600)
    LANES: 4,
    LANE_CENTERS: [-0.75, -0.25, 0.25, 0.75],
    SEGMENT_LENGTH: 200,
    RING_SIZE: 360,             // Ring buffer size (constant memory forever)
    DRAW_DISTANCE: 185,
    CAMERA_HEIGHT: 680,
    PLAYER_Z_OFFSET: 1080,      // Distance from camera to player car
    PLAYER_WIDTH: 380,          // World units (matches 1:1 with visual supercar width)
    PLAYER_LENGTH: 440,
    BASE_FOV: 78,
    BOOST_FOV: 92,
    FOG_DENSITY: 3.4,

    // Speed & physics (world units / second; 1 km/h = 30 world units/s)
    UNITS_PER_KMH: 30,
    BASE_MAX_SPEED: 7800,       // ~260 km/h
    BOOST_MAX_SPEED: 10650,     // ~355 km/h
    CRUISE_MIN_SPEED: 2200,     // Keeps the flow exciting while playing
    ACCEL_RATE: 3200,
    AUTO_ACCEL_RATE: 1750,      // Gentle automatic momentum
    BRAKE_RATE: 7400,
    COAST_DECEL: 1150,
    OFFROAD_DECEL: 4800,
    OFFROAD_MAX_SPEED: 3500,    // ~117 km/h cap off-road
    OFFROAD_LIMIT: 1.02,
    MAX_PLAYER_X: 1.12,

    // Steering
    STEER_ACCEL: 8.6,
    STEER_MAX_VEL: 2.35,
    STEER_DAMPING: 9.2,
    CENTRIFUGAL: 0.40,

    // Nitro & Slipstream (Drafting)
    NITRO_MAX: 100,
    NITRO_DRAIN: 30,            // per second
    NITRO_PASSIVE_REGEN: 4.5,   // per second
    NITRO_DRAFT_REGEN: 14.0,    // per second while drafting
    NITRO_NEAR_MISS_GAIN: 17,
    NITRO_SECTOR_GAIN: 15,
    NITRO_UNLOCK_THRESHOLD: 16, // Hysteresis threshold after hitting 0
    DRAFT_MIN_DZ: 420,
    DRAFT_MAX_DZ: 2150,
    DRAFT_MAX_DX: 0.24,
    DRAFT_MIN_KMH: 130,

    // Scoring & combo
    COMBO_MAX: 10,
    COMBO_DURATION: 4.2,        // seconds
    NEAR_MISS_MIN_KMH: 125,
    NEAR_MISS_BASE_PTS: 150,

    // Distance scaling: 1 km/h = 30 units/s -> 1 m/s (3.6 km/h) = 108 units/s
    UNITS_PER_METER: 108,

    // Atmosphere cycle (every 1.8 km per mood -> ~25-35s at highway speed)
    ATMOSPHERE_CYCLE_KM: 1.8,

    ATMOSPHERES: [
      {
        name: "PÔR DO SOL",
        skyTop: [22, 16, 56],
        skyMid: [118, 42, 98],
        skyHorizon: [255, 134, 72],
        sunColor: [255, 224, 130],
        sunGlow: [255, 94, 118],
        sunY: 0.44,
        sunSize: 78,
        stars: 0.08,
        mountainFar: [64, 29, 68],
        mountainNear: [38, 20, 50],
        cityColor: [24, 15, 42],
        cityWindow: [255, 198, 118],
        fog: [188, 86, 86],
        roadLight: [56, 54, 68],
        roadDark: [49, 47, 61],
        grassLight: [46, 36, 54],
        grassDark: [38, 29, 46],
        rumbleLight: [255, 88, 118],
        rumbleDark: [246, 238, 245],
        laneLine: [255, 236, 212],
        lampLight: 0.45,
        headlightAlpha: 0.22
      },
      {
        name: "CREPÚSCULO",
        skyTop: [10, 14, 46],
        skyMid: [42, 26, 92],
        skyHorizon: [148, 56, 138],
        sunColor: [255, 132, 196],
        sunGlow: [120, 68, 255],
        sunY: 0.50,
        sunSize: 64,
        stars: 0.48,
        mountainFar: [28, 22, 64],
        mountainNear: [18, 16, 46],
        cityColor: [14, 13, 36],
        cityWindow: [94, 242, 255],
        fog: [82, 38, 96],
        roadLight: [44, 46, 62],
        roadDark: [38, 40, 54],
        grassLight: [22, 26, 44],
        grassDark: [17, 21, 37],
        rumbleLight: [255, 46, 151],
        rumbleDark: [230, 238, 255],
        laneLine: [190, 245, 255],
        lampLight: 0.85,
        headlightAlpha: 0.48
      },
      {
        name: "MEIA-NOITE",
        skyTop: [3, 6, 18],
        skyMid: [9, 18, 46],
        skyHorizon: [26, 46, 86],
        sunColor: [214, 236, 255],
        sunGlow: [60, 178, 255],
        sunY: 0.26,
        sunSize: 42,
        stars: 1.0,
        mountainFar: [11, 20, 42],
        mountainNear: [7, 13, 30],
        cityColor: [6, 10, 24],
        cityWindow: [255, 76, 172],
        fog: [18, 32, 64],
        roadLight: [34, 38, 52],
        roadDark: [28, 32, 45],
        grassLight: [12, 18, 30],
        grassDark: [9, 14, 24],
        rumbleLight: [44, 246, 255],
        rumbleDark: [28, 38, 58],
        laneLine: [120, 246, 255],
        lampLight: 1.0,
        headlightAlpha: 0.72
      },
      {
        name: "AMANHECER",
        skyTop: [22, 54, 96],
        skyMid: [86, 128, 168],
        skyHorizon: [255, 198, 150],
        sunColor: [255, 248, 210],
        sunGlow: [255, 182, 118],
        sunY: 0.42,
        sunSize: 70,
        stars: 0.02,
        mountainFar: [64, 78, 110],
        mountainNear: [40, 54, 78],
        cityColor: [30, 42, 64],
        cityWindow: [255, 230, 168],
        fog: [204, 168, 152],
        roadLight: [64, 68, 78],
        roadDark: [56, 60, 70],
        grassLight: [34, 62, 58],
        grassDark: [28, 52, 49],
        rumbleLight: [255, 168, 52],
        rumbleDark: [242, 245, 248],
        laneLine: [255, 248, 236],
        lampLight: 0.15,
        headlightAlpha: 0.12
      }
    ],

    // Vehicle archetypes (world dimensions, 1 lane = 600 world units, 1:1 visual & hitbox)
    VEHICLES: {
      sedan: {
        width: 370,
        height: 225,
        length: 440,
        minSpeed: 2300,
        maxSpeed: 3700,
        colors: ["#e8edf7", "#4ea8ff", "#ff6b6b", "#9b8cff", "#3bd9b6", "#f4b942"]
      },
      coupe: {
        width: 365,
        height: 190,
        length: 430,
        minSpeed: 3400,
        maxSpeed: 4900,
        colors: ["#ff2e63", "#2cf6ff", "#ffd166", "#ff7f11", "#b5ff3b", "#ffffff"]
      },
      suv: {
        width: 410,
        height: 275,
        length: 480,
        minSpeed: 2100,
        maxSpeed: 3300,
        colors: ["#d8dee9", "#2a9d8f", "#5e60ce", "#c44536", "#6c757d"]
      },
      truck: {
        width: 460,
        height: 415,
        length: 800,
        minSpeed: 1650,
        maxSpeed: 2550,
        colors: ["#f1f5f9", "#e0e7ff", "#fde68a", "#cbd5e1"]
      }
    }
  };

  window.Hyperway.Config = Config;
})();
