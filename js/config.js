(function () {
  window.Hyperway = window.Hyperway || {};

  const Config = {
    VERSION: "0.3",

    // Road geometry & projection
    ROAD_HALF_WIDTH: 1200,      // Total road width = 2400 world units (4 lanes x 600)
    LANES: 4,
    LANE_CENTERS: [-0.75, -0.25, 0.25, 0.75],
    SEGMENT_LENGTH: 200,
    RING_SIZE: 360,             // Ring buffer size (constant memory forever)
    DRAW_DISTANCE: 185,
    CAMERA_HEIGHT: 680,
    PLAYER_Z_OFFSET: 1080,      // Distance from camera to player car
    PLAYER_WIDTH: 365,          // Classic highway cruiser width (world units)
    PLAYER_LENGTH: 445,
    BASE_FOV: 74,
    BOOST_FOV: 82,
    FOG_DENSITY: 3.4,

    // Speed & physics (world units / second; 1 km/h = 30 world units/s)
    // Calibrated for a calm, enjoyable Arizona highway drive (~155 km/h cruise, ~182 km/h overdrive)
    UNITS_PER_KMH: 30,
    BASE_MAX_SPEED: 4650,       // ~155 km/h normal top speed
    BOOST_MAX_SPEED: 5460,      // ~182 km/h with smooth Overdrive / Turbo
    CRUISE_MIN_SPEED: 1350,     // ~45 km/h gentle minimum highway flow
    ACCEL_RATE: 1450,
    AUTO_ACCEL_RATE: 950,       // Relaxed automatic highway cruise
    BRAKE_RATE: 4200,
    COAST_DECEL: 780,
    OFFROAD_DECEL: 3200,
    OFFROAD_MAX_SPEED: 2400,    // ~80 km/h cap off-road
    OFFROAD_LIMIT: 1.02,
    MAX_PLAYER_X: 1.12,

    // 5-speed realistic gear thresholds (km/h) for Nomad '86
    GEAR_THRESHOLDS: [0, 35, 70, 108, 145, 185],

    // Calmer, planted steering
    STEER_ACCEL: 6.2,
    STEER_MAX_VEL: 1.75,
    STEER_DAMPING: 9.8,
    CENTRIFUGAL: 0.28,

    // Overdrive / Turbo & Slipstream (Drafting)
    NITRO_MAX: 100,
    NITRO_DRAIN: 24,            // per second
    NITRO_PASSIVE_REGEN: 5.5,   // per second
    NITRO_DRAFT_REGEN: 15.0,    // per second while drafting
    NITRO_NEAR_MISS_GAIN: 16,
    NITRO_SECTOR_GAIN: 20,
    NITRO_UNLOCK_THRESHOLD: 15, // Hysteresis threshold after hitting 0
    DRAFT_MIN_DZ: 420,
    DRAFT_MAX_DZ: 2050,
    DRAFT_MAX_DX: 0.24,
    DRAFT_MIN_KMH: 80,

    // Grounded, non-exaggerated scoring & combo
    COMBO_MAX: 5,
    COMBO_DURATION: 6.0,        // seconds
    NEAR_MISS_MIN_KMH: 85,
    NEAR_MISS_BASE_PTS: 25,
    SECTOR_BONUS_PTS: 100,

    // Distance scaling: 1 km/h = 30 units/s -> 1 m/s (3.6 km/h) = 108 units/s
    UNITS_PER_METER: 108,

    // Atmosphere cycle (every 1.8 km per mood)
    ATMOSPHERE_CYCLE_KM: 1.8,

    ATMOSPHERES: [
      {
        name: "MANHÃ NO DESERTO",
        skyTop: [36, 108, 184],
        skyMid: [112, 174, 224],
        skyHorizon: [244, 224, 192],
        sunColor: [255, 248, 224],
        sunGlow: [255, 212, 148],
        sunY: 0.30,
        sunSize: 54,
        stars: 0.0,
        cloudAlpha: 0.42,
        mountainFar: [148, 120, 114],
        mountainNear: [158, 102, 76],
        mesaColor: [138, 76, 54],
        mesaHighlight: [198, 128, 86],
        fog: [222, 196, 166],
        roadLight: [84, 82, 79],
        roadDark: [76, 74, 71],
        grassLight: [206, 172, 126],
        grassDark: [192, 158, 112],
        rumbleLight: [188, 152, 108],
        rumbleDark: [164, 132, 92],
        laneLine: [246, 242, 232],
        centerLine: [238, 184, 58],
        lampLight: 0.0,
        headlightAlpha: 0.0
      },
      {
        name: "SOL A PINO",
        skyTop: [22, 92, 178],
        skyMid: [88, 162, 228],
        skyHorizon: [248, 234, 208],
        sunColor: [255, 252, 236],
        sunGlow: [255, 232, 178],
        sunY: 0.19,
        sunSize: 46,
        stars: 0.0,
        cloudAlpha: 0.24,
        mountainFar: [156, 134, 122],
        mountainNear: [166, 112, 82],
        mesaColor: [146, 86, 58],
        mesaHighlight: [214, 148, 102],
        fog: [230, 210, 182],
        roadLight: [88, 86, 84],
        roadDark: [80, 78, 76],
        grassLight: [218, 188, 142],
        grassDark: [204, 172, 126],
        rumbleLight: [198, 166, 124],
        rumbleDark: [176, 144, 104],
        laneLine: [250, 246, 238],
        centerLine: [244, 192, 62],
        lampLight: 0.0,
        headlightAlpha: 0.0
      },
      {
        name: "TARDE DOURADA",
        skyTop: [46, 88, 142],
        skyMid: [168, 132, 114],
        skyHorizon: [252, 182, 108],
        sunColor: [255, 236, 178],
        sunGlow: [255, 164, 82],
        sunY: 0.34,
        sunSize: 64,
        stars: 0.0,
        cloudAlpha: 0.46,
        mountainFar: [134, 88, 78],
        mountainNear: [118, 66, 50],
        mesaColor: [98, 50, 38],
        mesaHighlight: [184, 108, 62],
        fog: [218, 152, 104],
        roadLight: [78, 74, 71],
        roadDark: [70, 66, 63],
        grassLight: [188, 138, 90],
        grassDark: [172, 122, 76],
        rumbleLight: [174, 126, 82],
        rumbleDark: [152, 108, 68],
        laneLine: [246, 236, 218],
        centerLine: [242, 176, 54],
        lampLight: 0.16,
        headlightAlpha: 0.10
      },
      {
        name: "PÔR DO SOL",
        skyTop: [42, 34, 76],
        skyMid: [154, 68, 78],
        skyHorizon: [246, 128, 66],
        sunColor: [255, 212, 134],
        sunGlow: [238, 96, 58],
        sunY: 0.43,
        sunSize: 74,
        stars: 0.22,
        cloudAlpha: 0.38,
        mountainFar: [86, 46, 66],
        mountainNear: [64, 34, 48],
        mesaColor: [48, 24, 34],
        mesaHighlight: [148, 72, 54],
        fog: [176, 94, 74],
        roadLight: [58, 53, 56],
        roadDark: [50, 46, 49],
        grassLight: [120, 76, 60],
        grassDark: [104, 64, 50],
        rumbleLight: [134, 88, 66],
        rumbleDark: [112, 72, 54],
        laneLine: [238, 224, 206],
        centerLine: [232, 162, 56],
        lampLight: 0.58,
        headlightAlpha: 0.38
      }
    ],

    // 10 Distinct Highway Vehicle Archetypes (30 u/s = 1 km/h, 1 lane = 600 world units, 1:1 hitbox)
    VEHICLES: {
      sedan_compact: {
        width: 345,
        height: 180,
        length: 400,
        minSpeed: 2850,         // 95 km/h
        maxSpeed: 3540,         // 118 km/h
        colors: ["#e6e4dc", "#b8bec4", "#a94438", "#3d5a73", "#c8b393", "#4c6a56"]
      },
      sedan_classic: {
        width: 360,
        height: 182,
        length: 445,
        minSpeed: 2700,         // 90 km/h
        maxSpeed: 3450,         // 115 km/h
        colors: ["#d8c7a3", "#8b3a3a", "#2e485c", "#596a5c", "#c68b4a", "#dcd9cf"]
      },
      sedan_exec: {
        width: 375,
        height: 178,
        length: 460,
        minSpeed: 3150,         // 105 km/h
        maxSpeed: 3960,         // 132 km/h
        colors: ["#323842", "#cfd5dc", "#1f3247", "#6f7782", "#592b2e", "#e8eaec"]
      },
      van_cargo: {
        width: 395,
        height: 275,
        length: 500,
        minSpeed: 2460,         // 82 km/h
        maxSpeed: 3120,         // 104 km/h
        colors: ["#edece6", "#cfd4d8", "#d7c9ae", "#5d6d7e", "#b56547"]
      },
      van_camper: {
        width: 395,
        height: 285,
        length: 510,
        minSpeed: 2340,         // 78 km/h
        maxSpeed: 2940,         // 98 km/h
        colors: ["#e5d7be", "#c87a49", "#5c7a67", "#7c94a3", "#d4a854"]
      },
      pickup_work: {
        width: 390,
        height: 230,
        length: 490,
        minSpeed: 2640,         // 88 km/h
        maxSpeed: 3360,         // 112 km/h
        colors: ["#e8e6df", "#a63d33", "#364b63", "#c79a4b", "#5c5e5b"]
      },
      pickup_4x4: {
        width: 410,
        height: 255,
        length: 515,
        minSpeed: 2850,         // 95 km/h
        maxSpeed: 3660,         // 122 km/h
        colors: ["#b85838", "#3d4d3e", "#2f3842", "#c9b38f", "#7d2f2f", "#aeb5bc"]
      },
      bus_city: {
        width: 450,
        height: 350,
        length: 820,
        minSpeed: 2160,         // 72 km/h
        maxSpeed: 2700,         // 90 km/h
        colors: ["#e3dcc8", "#d4a438", "#c25b3f", "#4b6b82"]
      },
      bus_coach: {
        width: 455,
        height: 375,
        length: 900,
        minSpeed: 2460,         // 82 km/h
        maxSpeed: 3000,         // 100 km/h
        colors: ["#e9ecee", "#2d4561", "#8c3b32", "#c9bda5"]
      },
      truck_semi: {
        width: 460,
        height: 395,
        length: 960,
        minSpeed: 2100,         // 70 km/h
        maxSpeed: 2640,         // 88 km/h
        colors: ["#e6e7e9", "#d5cfc0", "#8e3b32", "#354c66", "#c69445"]
      }
    }
  };

  window.Hyperway.Config = Config;
})();
