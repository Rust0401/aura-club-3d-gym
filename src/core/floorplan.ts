import type { ZoneCameraPreset } from './types';

/**
 * Single source of truth for AURA CLUB 3D Gym dimensions & equipment placement.
 * Units: meters. Y = 0 is the interior floor surface.
 */
export const GYM_DIMS = {
  slabW: 22.6,
  slabD: 16.6,
  slabThickness: 0.68,
  interiorMinX: -9.8,
  interiorMaxX: 9.8,
  interiorMinZ: -7.0,
  interiorMaxZ: 5.2,
  ceilingY: 4.35,
  wallThickness: 0.24,
  mirrorMinX: -8.6,
  mirrorMaxX: 3.6,
  mirrorMinY: 0.24,
  mirrorMaxY: 3.18,
  mirrorZ: -6.86
} as const;

export const LAYOUT = {
  // Entrance & Lounge (West & South-West)
  autoDoor: { x: -6.5, z: 5.2, width: 2.6 },
  turnstile: { x: -6.5, z: 3.05, rotY: 0 },
  receptionDesk: { x: -4.2, z: 2.85, rotY: 0 },
  proteinCooler: { x: -9.42, z: -1.1, rotY: Math.PI / 2 },
  lockerWall: { x: -9.38, z: 2.95, rotY: Math.PI / 2 },
  waterStation: { x: -9.45, z: 0.24, rotY: Math.PI / 2 },
  inBody: { x: -8.92, z: -2.4, rotY: Math.PI / 2 },
  exteriorSign: { x: -2.55, z: 6.85, rotY: 0 },

  // Cardio Deck (South Glass Curtain Wall, facing +Z looking out)
  treadmill1: { x: -0.8, z: 3.45, rotY: 0 },
  treadmill2: { x: 0.78, z: 3.45, rotY: 0 },
  elliptical: { x: 2.48, z: 3.45, rotY: 0 },
  spinBike1: { x: 4.18, z: 3.62, rotY: 0 },
  spinBike2: { x: 5.48, z: 3.62, rotY: 0 },
  airRower: { x: 7.22, z: 3.45, rotY: 0 },

  // Free Weight & Olympic Lifting Zone (North-West, facing mirror wall)
  powerRack: { x: -6.8, z: -4.9, rotY: 0 }, // Faces -Z (mirror)
  chalkStand: { x: -5.0, z: -5.25, rotY: 0 },
  dumbbellRack: { x: -3.05, z: -6.22, rotY: 0 }, // Against mirror wall, front faces +Z
  kettlebellRack: { x: -0.35, z: -6.22, rotY: 0 }, // Against mirror wall, front faces +Z
  benchPress: { x: -2.65, z: -3.65, rotY: 0 },
  utilityBench: { x: -0.25, z: -4.1, rotY: 0 },

  // Cable & Heavy Strength Machines (Center & North-Center)
  cableCrossover: { x: 2.35, z: -5.15, rotY: 0 }, // Hero centerpiece facing +Z
  smithMachine: { x: -0.25, z: -0.85, rotY: 0 },
  latPulldown: { x: 2.7, z: -1.05, rotY: 0 },
  legPress: { x: -6.05, z: -1.2, rotY: 0 },

  // Functional Turf, HIIT & Stretching Zone (East)
  turfLane: { x: 6.05, z: -2.3, width: 2.3, length: 7.8 },
  prowlerSled: { x: 6.05, z: -0.65, rotY: 0 },
  battleRopes: { x: 8.35, z: -5.85, rotY: 0 },
  plyoBox: { x: 8.35, z: -0.2, rotY: -0.18 },
  medBallRack: { x: 9.12, z: -3.25, rotY: -Math.PI / 2 },
  stretchCorner: { x: 8.35, z: 1.05, rotY: 0 },
  hiitTimer: { x: 6.05, y: 2.88, z: -6.85, rotY: 0 }
} as const;

export const ZONE_PRESETS: ZoneCameraPreset[] = [
  {
    id: 'diorama',
    label: '全景沙盘',
    position: [17.2, 13.8, 19.2],
    target: [0, 1.1, -0.4],
    mode: 'diorama'
  },
  {
    id: 'entrance',
    label: '入口前台',
    position: [-6.65, 1.76, 4.25],
    target: [-5.1, 1.24, 1.45],
    mode: 'roam'
  },
  {
    id: 'cardio',
    label: '有氧甲板',
    position: [-2.95, 1.82, 0.85],
    target: [2.55, 1.18, 3.55],
    mode: 'roam'
  },
  {
    id: 'freeweights',
    label: '自由重量',
    position: [-2.2, 1.72, -1.6],
    target: [-4.8, 1.25, -5.2],
    mode: 'roam'
  },
  {
    id: 'machines',
    label: '绳索力量',
    position: [0.6, 1.75, 1.3],
    target: [2.1, 1.45, -4.6],
    mode: 'roam'
  },
  {
    id: 'functional',
    label: '功能草坪',
    position: [5.4, 1.75, 2.2],
    target: [6.8, 1.35, -4.6],
    mode: 'roam'
  }
];
