import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { attachReflectorGuard, LAYER_NO_REFLECT } from '../../core/reflectorGuard';
import { mergeStaticMeshes } from '../../core/meshBatcher';
import type { ColliderBox, LightingMood } from '../../core/types';
import type { MaterialLibrary } from '../../materials/materialFactory';
import {
  createBeveledBox,
  createTubeStrut,
  enableShadows
} from '../../materials/geometryHelpers';
import {
  WORLD_BOUNDS,
  type ExteriorWorldContext,
  type ExteriorWorldHandle
} from './worldTypes';

// ============================================================================
// CONSTANTS & DETERMINISTIC UTILITIES
// ============================================================================

const OUT_MIN_X = WORLD_BOUNDS.outerMinX; // -21.5
const OUT_MAX_X = WORLD_BOUNDS.outerMaxX; // +21.5
const OUT_MIN_Z = WORLD_BOUNDS.outerMinZ; // -17.5
const OUT_MAX_Z = WORLD_BOUNDS.outerMaxZ; // +17.5
const OUTER_W = WORLD_BOUNDS.outerW; // 43.0
const OUTER_D = WORLD_BOUNDS.outerD; // 35.0

// Strict gym plinth clearance margin (untouched above y = -0.685)
const GYM_MIN_X = -11.305;
const GYM_MAX_X = 11.305;
const GYM_MIN_Z = -8.305;
const GYM_MAX_Z = 8.305;

// Exact architectural elevations
const PLINTH_SUB_BOTTOM_Y = -0.82;
const PLINTH_CLEAR_Y = -0.685;
const ROAD_REFLECTOR_Y = -0.142;
const ROAD_ASPHALT_Y = -0.138;
const ROAD_MARKING_Y = -0.132;
const ROAD_RIPPLE_Y = -0.128;
const SIDEWALK_Y = -0.02;

// Road / curb boundary coordinates
const SOUTH_CURB_Z = 9.8;
const EAST_CURB_X = 12.8;
const ROAD_MIN_X = -21.45;
const ROAD_MAX_X = 21.45;
const ROAD_MIN_Z = -17.45;
const ROAD_MAX_Z = 17.45;
const ROAD_SPAN_X = ROAD_MAX_X - ROAD_MIN_X; // 42.9
const ROAD_SPAN_Z = ROAD_MAX_Z - ROAD_MIN_Z; // 34.9

// Exact 1:1 human & architectural scale constants
const PODIUM_H = 4.4; // Aligns seamlessly with AURA CLUB 4.35m cornice
const FLOOR_H = 3.6; // Authentic commercial skyscraper floor-to-floor spacing
const CANOPY_Y = 3.18; // Aligns seamlessly with AURA CLUB entrance canopy height

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function makeHorizontalBevel(
  w: number,
  h: number,
  d: number,
  radius: number,
  bevel: number,
  mat: THREE.Material
): THREE.Mesh {
  const geo = createBeveledBox(w, d, h, radius, bevel);
  geo.rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Box slab with world-space planar UVs on top face so paving aligns seamlessly */
function createWorldUVSlab(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  minY: number,
  maxY: number,
  uvScaleX: number,
  uvScaleZ: number,
  mat: THREE.Material
): THREE.Mesh {
  const w = maxX - minX;
  const d = maxZ - minZ;
  const h = maxY - minY;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const cy = (minY + maxY) / 2;

  const geo = new THREE.BoxGeometry(w, h, d);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(norm.getY(i)) > 0.5) {
      const wx = cx + pos.getX(i);
      const wz = cz + pos.getZ(i);
      uv.setXY(i, wx / uvScaleX, wz / uvScaleZ);
    }
  }
  uv.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(cx, cy, cz);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** Creates the exact L-shaped road ShapeGeometry in XY plane (maps to world XZ under rotation.x = -PI/2) */
function createRoadLShapeGeometry(computeWorldUV: boolean): THREE.ShapeGeometry {
  // Local (sx, sy) maps to World (wx = sx, wz = -sy) under mesh.rotation.x = -Math.PI / 2
  const shape = new THREE.Shape();
  shape.moveTo(ROAD_MIN_X, -ROAD_MAX_Z); // SW (-21.45, +17.45)
  shape.lineTo(ROAD_MAX_X, -ROAD_MAX_Z); // SE (+21.45, +17.45)
  shape.lineTo(ROAD_MAX_X, -ROAD_MIN_Z); // NE (+21.45, -17.45)
  shape.lineTo(EAST_CURB_X, -ROAD_MIN_Z); // East Ave NW (+12.8, -17.45)
  shape.lineTo(EAST_CURB_X, -SOUTH_CURB_Z); // Inner corner (+12.8, +9.8)
  shape.lineTo(ROAD_MIN_X, -SOUTH_CURB_Z); // South Ave NW (-21.45, +9.8)
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape, 1);

  if (computeWorldUV) {
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = -pos.getY(i);
      const u = (wx - ROAD_MIN_X) / ROAD_SPAN_X;
      const v = 1.0 - (wz - ROAD_MIN_Z) / ROAD_SPAN_Z;
      uv.setXY(i, u, v);
    }
    uv.needsUpdate = true;
  }

  return geo;
}

interface MoodEmissiveTarget {
  mat: THREE.MeshStandardMaterial;
  midnight: number;
  dusk: number;
  morning: number;
  midnightColor?: number;
  duskColor?: number;
  morningColor?: number;
}

interface BoxInstance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  ry?: number;
  rx?: number;
  rz?: number;
}

interface FoliageCardInstance {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
  colorHex: number;
}

interface PuddleSpot {
  x: number;
  z: number;
  rx: number;
  rz: number;
  rot: number;
  wetness: number; // 0..1 deeper puddle = more mirror reflection
}

// ============================================================================
// PROCEDURAL TEXTURE GENERATORS (HIGH-CRAFT PBR + PUDDLE ALPHA + PARALLAX WINDOWS)
// ============================================================================

/** Curated organic rain puddles across South & East avenues for dramatic planar mirror reflections */
const CURATED_PUDDLES: PuddleSpot[] = [
  // Hero AURA CLUB frontage & parked GT coupe reflection pools
  { x: -6.2, z: 11.4, rx: 3.1, rz: 1.45, rot: 0.12, wetness: 0.96 },
  { x: -1.4, z: 12.6, rx: 3.4, rz: 1.65, rot: -0.08, wetness: 0.95 },
  { x: 3.6, z: 11.3, rx: 2.9, rz: 1.35, rot: 0.16, wetness: 0.94 },
  { x: 1.8, z: 15.3, rx: 3.6, rz: 1.45, rot: -0.1, wetness: 0.9 },
  { x: -4.8, z: 15.4, rx: 3.2, rz: 1.3, rot: 0.08, wetness: 0.88 },
  // KINETIC ROASTERY South gutter & approach reflections
  { x: -16.8, z: 11.3, rx: 3.3, rz: 1.4, rot: -0.14, wetness: 0.94 },
  { x: -12.4, z: 12.2, rx: 2.8, rz: 1.5, rot: 0.22, wetness: 0.92 },
  { x: -15.2, z: 15.6, rx: 3.4, rz: 1.35, rot: 0.05, wetness: 0.86 },
  // SE Intersection, crosswalks & traffic light reflection pools
  { x: 8.8, z: 12.1, rx: 2.7, rz: 1.6, rot: 0.18, wetness: 0.94 },
  { x: 12.8, z: 11.8, rx: 3.0, rz: 1.8, rot: -0.15, wetness: 0.96 },
  { x: 15.8, z: 14.9, rx: 3.6, rz: 1.9, rot: 0.12, wetness: 0.95 },
  { x: 10.6, z: 15.7, rx: 2.8, rz: 1.35, rot: -0.09, wetness: 0.9 },
  { x: 19.2, z: 11.4, rx: 2.4, rz: 1.65, rot: 0.28, wetness: 0.88 },
  // East Avenue along AURA CLUB East glass, E-Bike dock, Metro Portal & NOIR GALLERY
  { x: 14.8, z: 7.4, rx: 1.65, rz: 2.9, rot: 0.1, wetness: 0.96 },
  { x: 18.6, z: 5.8, rx: 1.8, rz: 2.7, rot: -0.16, wetness: 0.92 },
  { x: 14.9, z: 2.1, rx: 1.55, rz: 3.1, rot: -0.08, wetness: 0.95 },
  { x: 18.8, z: -0.5, rx: 1.75, rz: 2.9, rot: 0.14, wetness: 0.91 },
  { x: 14.7, z: -3.9, rx: 1.6, rz: 3.0, rot: 0.06, wetness: 0.96 },
  { x: 18.9, z: -7.6, rx: 1.75, rz: 3.2, rot: -0.12, wetness: 0.93 },
  { x: 15.1, z: -11.2, rx: 1.65, rz: 3.1, rot: 0.11, wetness: 0.95 },
  { x: 18.6, z: -14.6, rx: 1.8, rz: 2.6, rot: -0.18, wetness: 0.9 }
];

/** Generates tiling asphalt albedo + bump AND world-space puddle alphaMaps (wet vs morning) */
function createWetAsphaltAndPuddleMaps(): {
  albedoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  alphaMapWet: THREE.CanvasTexture;
  alphaMapMorning: THREE.CanvasTexture;
} {
  // 1) Tiling 1024x1024 dark aggregate urban asphalt albedo + bump
  const tileSize = 1024;
  const [colC, colCtx] = makeCanvas(tileSize, tileSize);
  const [bmpC, bmpCtx] = makeCanvas(tileSize, tileSize);
  const rand = seededRandom(33901);

  colCtx.fillStyle = '#181b23';
  colCtx.fillRect(0, 0, tileSize, tileSize);
  bmpCtx.fillStyle = '#808080';
  bmpCtx.fillRect(0, 0, tileSize, tileSize);

  // Mineral aggregate grit
  for (let i = 0; i < 48000; i++) {
    const x = rand() * tileSize;
    const y = rand() * tileSize;
    const s = 1 + rand() * 2.1;
    const v = 16 + Math.floor(rand() * 27);
    colCtx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    colCtx.fillRect(x, y, s, s);

    const bv = 92 + Math.floor(rand() * 72);
    bmpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bmpCtx.fillRect(x, y, s, s);
  }

  // Subtle asphalt patching & micro-tar seams
  for (let i = 0; i < 18; i++) {
    colCtx.strokeStyle = 'rgba(8, 10, 14, 0.36)';
    colCtx.lineWidth = 1.2 + rand() * 1.4;
    colCtx.beginPath();
    let cx = rand() * tileSize;
    let cy = rand() * tileSize;
    colCtx.moveTo(cx, cy);
    for (let s = 0; s < 10; s++) {
      cx += (rand() - 0.5) * 95;
      cy += (rand() - 0.5) * 95;
      colCtx.lineTo(cx, cy);
    }
    colCtx.stroke();
  }

  const albedoMap = new THREE.CanvasTexture(colC);
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.repeat.set(5, 4);
  albedoMap.anisotropy = 8;
  albedoMap.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bmpC);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(5, 4);
  bumpMap.anisotropy = 8;

  // 2) World-space 1024x1024 Puddle AlphaMaps (White = opaque asphalt, Darker = glossy planar mirror puddle!)
  const buildPuddleAlpha = (isMorning: boolean): THREE.CanvasTexture => {
    const mapSize = 1024;
    const [ac, actx] = makeCanvas(mapSize, mapSize);
    const prand = seededRandom(88421);

    // Base damp/dry asphalt opacity: 0.90-0.96 in night/dusk rain, 0.96-0.99 in crisp morning
    const baseVal = isMorning ? 248 : 235;
    actx.fillStyle = `rgb(${baseVal},${baseVal},${baseVal})`;
    actx.fillRect(0, 0, mapSize, mapSize);

    // Subtle organic damp-sheen variation patches
    for (let i = 0; i < 160; i++) {
      const px = prand() * mapSize;
      const py = prand() * mapSize;
      const rad = 18 + prand() * 58;
      const dv = isMorning ? 236 + Math.floor(prand() * 14) : 210 + Math.floor(prand() * 32);
      const gr = actx.createRadialGradient(px, py, 2, px, py, rad);
      gr.addColorStop(0, `rgba(${dv},${dv},${dv},0.35)`);
      gr.addColorStop(1, `rgba(${dv},${dv},${dv},0)`);
      actx.fillStyle = gr;
      actx.beginPath();
      actx.arc(px, py, rad, 0, Math.PI * 2);
      actx.fill();
    }

    const toCX = (wx: number) => ((wx - ROAD_MIN_X) / ROAD_SPAN_X) * mapSize;
    const toCY = (wz: number) => ((wz - ROAD_MIN_Z) / ROAD_SPAN_Z) * mapSize;
    const sx = mapSize / ROAD_SPAN_X;
    const sy = mapSize / ROAD_SPAN_Z;

    // Paint curated organic multi-lobe rain puddles right along gutters, gym frontage, crosswalks & lamps!
    for (const p of CURATED_PUDDLES) {
      const cx = toCX(p.x);
      const cy = toCY(p.z);
      const prx = p.rx * sx;
      const pry = p.rz * sy;

      // Target minimum alpha inside puddle core:
      // Wet midnight/dusk: alpha = 0.28..0.44 (rgb 72..112) => vivid 56%-72% mirror reflection!
      // Morning: alpha = 0.80..0.88 (rgb 204..225) => gently dried subtle residual damp sheen!
      const coreGray = isMorning
        ? Math.round(226 - p.wetness * 22)
        : Math.round(118 - p.wetness * 46);
      const midGray = isMorning
        ? Math.round(236 - p.wetness * 14)
        : Math.round(148 - p.wetness * 38);

      // Paint main organic pool + 2 slight satellite lobes so puddles look genuinely water-formed
      const lobes = [
        { ox: 0, oy: 0, sr: 1.0, strength: 1.0 },
        {
          ox: (prand() - 0.5) * prx * 0.65,
          oy: (prand() - 0.5) * pry * 0.65,
          sr: 0.68,
          strength: 0.85
        },
        {
          ox: (prand() - 0.5) * prx * 0.72,
          oy: (prand() - 0.5) * pry * 0.72,
          sr: 0.55,
          strength: 0.75
        }
      ];

      for (const lobe of lobes) {
        actx.save();
        actx.translate(cx + lobe.ox, cy + lobe.oy);
        actx.rotate(p.rot + (prand() - 0.5) * 0.35);
        actx.scale(1, pry / prx);
        const r = prx * lobe.sr;
        const grad = actx.createRadialGradient(0, 0, r * 0.14, 0, 0, r);
        grad.addColorStop(0, `rgba(${coreGray},${coreGray},${coreGray},${0.92 * lobe.strength})`);
        grad.addColorStop(0.55, `rgba(${midGray},${midGray},${midGray},${0.78 * lobe.strength})`);
        grad.addColorStop(0.84, `rgba(${baseVal - 22},${baseVal - 22},${baseVal - 22},${0.35 * lobe.strength})`);
        grad.addColorStop(1, `rgba(${baseVal},${baseVal},${baseVal},0)`);
        actx.fillStyle = grad;
        actx.beginPath();
        actx.arc(0, 0, r, 0, Math.PI * 2);
        actx.fill();
        actx.restore();
      }
    }

    // Gutter drainage ribbon sheen along South curb (z ≈ 10.08) and East curb (x ≈ 13.08)
    const gutterGray = isMorning ? 222 : 98;
    const southGutterY = toCY(SOUTH_CURB_Z + 0.32);
    const sgGrad = actx.createLinearGradient(0, southGutterY - 14, 0, southGutterY + 18);
    sgGrad.addColorStop(0, `rgba(${baseVal},${baseVal},${baseVal},0)`);
    sgGrad.addColorStop(0.42, `rgba(${gutterGray},${gutterGray},${gutterGray},${isMorning ? 0.35 : 0.72})`);
    sgGrad.addColorStop(1, `rgba(${baseVal},${baseVal},${baseVal},0)`);
    actx.fillStyle = sgGrad;
    actx.fillRect(0, southGutterY - 14, mapSize, 32);

    const eastGutterX = toCX(EAST_CURB_X + 0.32);
    const egGrad = actx.createLinearGradient(eastGutterX - 14, 0, eastGutterX + 18, 0);
    egGrad.addColorStop(0, `rgba(${baseVal},${baseVal},${baseVal},0)`);
    egGrad.addColorStop(0.42, `rgba(${gutterGray},${gutterGray},${gutterGray},${isMorning ? 0.35 : 0.72})`);
    egGrad.addColorStop(1, `rgba(${baseVal},${baseVal},${baseVal},0)`);
    actx.fillStyle = egGrad;
    actx.fillRect(eastGutterX - 14, 0, 32, toCY(SOUTH_CURB_Z + 0.6));

    const tex = new THREE.CanvasTexture(ac);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedoMap,
    bumpMap,
    alphaMapWet: buildPuddleAlpha(false),
    alphaMapMorning: buildPuddleAlpha(true)
  };
}

/** Architectural honed granite sidewalk pavers */
function createGraniteSidewalkTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(512, 512);
  const [rc, rctx] = makeCanvas(512, 512);
  const rand = seededRandom(5102);

  ctx.fillStyle = '#3b3f4a';
  ctx.fillRect(0, 0, 512, 512);
  rctx.fillStyle = '#b4b4b4';
  rctx.fillRect(0, 0, 512, 512);

  const step = 128;
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const d = (rand() - 0.5) * 14;
      ctx.fillStyle = `rgb(${Math.round(58 + d)},${Math.round(62 + d)},${Math.round(72 + d * 1.1)})`;
      ctx.fillRect(gx * step + 2, gy * step + 2, step - 4, step - 4);
      const rv = Math.round(156 + (rand() - 0.5) * 38);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(gx * step + 2, gy * step + 2, step - 4, step - 4);
    }
  }

  for (let i = 0; i < 11000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 34 + Math.floor(rand() * 54);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},0.26)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle damp rain sheen patches on granite without harsh hotspots
  for (let i = 0; i < 10; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const rad = 26 + rand() * 58;
    const gr = rctx.createRadialGradient(x, y, 4, x, y, rad);
    gr.addColorStop(0, 'rgba(66,66,66,0.68)');
    gr.addColorStop(1, 'rgba(170,170,170,0)');
    rctx.fillStyle = gr;
    rctx.beginPath();
    rctx.arc(x, y, rad, 0, Math.PI * 2);
    rctx.fill();
  }

  ctx.strokeStyle = 'rgba(14, 16, 22, 0.8)';
  ctx.lineWidth = 3;
  for (let g = 0; g <= 512; g += step) {
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, g);
    ctx.lineTo(512, g);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  return { map, roughnessMap };
}

/** Crisp tactile paving strips (盲道) */
function createTactileTexture(mode: 'bars' | 'dots'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#c89b28';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#795910';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 250);

  if (mode === 'bars') {
    for (let i = 0; i < 4; i++) {
      const y = 26 + i * 60;
      ctx.fillStyle = '#8f6712';
      ctx.fillRect(16, y + 6, 224, 24);
      ctx.fillStyle = '#f0c448';
      ctx.fillRect(16, y, 224, 22);
    }
  } else {
    for (let gx = 0; gx < 5; gx++) {
      for (let gy = 0; gy < 5; gy++) {
        const cx = 32 + gx * 48;
        const cy = 32 + gy * 48;
        ctx.fillStyle = '#845f10';
        ctx.beginPath();
        ctx.arc(cx + 2, cy + 3, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f2c74b';
        ctx.beginPath();
        ctx.arc(cx, cy, 13, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Cast-iron manhole cover texture */
function createManholeTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#23262e';
  ctx.fillRect(0, 0, 256, 256);
  [122, 108, 76, 42].forEach((r, idx) => {
    ctx.strokeStyle = idx % 2 === 0 ? '#424756' : '#14161c';
    ctx.lineWidth = idx === 0 ? 10 : 5;
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
    ctx.stroke();
  });
  ctx.strokeStyle = '#3a3f4c';
  ctx.lineWidth = 4;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 44, 128 + Math.sin(a) * 44);
    ctx.lineTo(128 + Math.cos(a) * 105, 128 + Math.sin(a) * 105);
    ctx.stroke();
  }
  ctx.fillStyle = '#2d313c';
  ctx.beginPath();
  ctx.arc(128, 128, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#687085';
  ctx.font = '700 18px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('METRO', 128, 122);
  ctx.font = '600 12px "Segoe UI", sans-serif';
  ctx.fillText('D-04', 128, 140);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** VIP P 01 parking bay stencil */
function createVipBayTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.clearRect(0, 0, 512, 256);
  ctx.fillStyle = 'rgba(10, 14, 22, 0.22)';
  ctx.fillRect(10, 10, 492, 236);

  ctx.strokeStyle = 'rgba(240, 226, 198, 0.88)';
  ctx.lineWidth = 10;
  const corner = 56;
  ctx.beginPath();
  ctx.moveTo(14, 14 + corner);
  ctx.lineTo(14, 14);
  ctx.lineTo(14 + corner, 14);
  ctx.moveTo(498 - corner, 14);
  ctx.lineTo(498, 14);
  ctx.lineTo(498, 14 + corner);
  ctx.moveTo(14, 242 - corner);
  ctx.lineTo(14, 242);
  ctx.lineTo(14 + corner, 242);
  ctx.moveTo(498 - corner, 242);
  ctx.lineTo(498, 242);
  ctx.lineTo(498, 242 - corner);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(226, 194, 134, 0.42)';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 14]);
  ctx.strokeRect(26, 26, 460, 204);
  ctx.setLineDash([]);

  ctx.fillStyle = 'rgba(244, 230, 198, 0.9)';
  ctx.font = '800 54px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VIP  P  01', 256, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Painted asphalt directional arrow */
function createRoadArrowTexture(type: 'straight' | 'straight-right'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 512);
  ctx.clearRect(0, 0, 256, 512);
  ctx.fillStyle = 'rgba(232, 238, 246, 0.8)';
  ctx.fillRect(108, 150, 40, 320);
  ctx.beginPath();
  ctx.moveTo(128, 36);
  ctx.lineTo(54, 168);
  ctx.lineTo(202, 168);
  ctx.closePath();
  ctx.fill();

  if (type === 'straight-right') {
    ctx.fillRect(138, 268, 60, 34);
    ctx.beginPath();
    ctx.moveTo(238, 285);
    ctx.lineTo(186, 232);
    ctx.lineTo(186, 338);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

interface InteriorMappingShaderOptions {
  seed: number;
  warmBias: number;
  bayW: number;
  topFloor: number;
  hasCrownPenthouse?: boolean;
  roomDepth?: number;
  typology?: 'office' | 'residential' | 'gallery_studio' | 'boutique_loft';
  palette: 'obsidian' | 'bronze' | 'steel';
}

/**
 * Injects true 3D Ray-Marched Open-Plan Architectural Interior Mapping into a skyscraper
 * MeshStandardMaterial via `onBeforeCompile` (v4.1 — Whole-Floor / Multi-Bay Logical Interiors):
 * - Eliminates isolated 2.9m boxed-in cubicles by ray-marching continuous 4-to-8 bay open-plan suites
 *   (`~5.8m–11.6m` wide) aligned 1:1 to `bayW` mullions and `PODIUM_H = 4.38m` story lines.
 * - Analytically intersects 3D setback interior structural perimeter columns (`z ≈ 0.88m` behind glass),
 *   multi-bay receding ceiling luminaire grids, floors, occasional structural suite partitions, and a
 *   deep central illuminated building elevator/corridor core (`4.3m–4.9m` deep).
 * - Models coherent floor/wing occupancy (active floors, late-night task-lit suites, and after-hours
 *   standby floors where dark foreground columns & desks silhouette against the softly glowing deep core)
 *   plus typology-accurate multi-plane furniture (2-row open office workstations + dual monitors +
 *   boardroom displays; residential living salons + pendant lamps + translucent pleated sheer drapery;
 *   gallery track-lit art ateliers; and timber-ribbed boutique creative lofts).
 */
function attachInteriorMappingShader(
  mat: THREE.MeshStandardMaterial,
  opts: InteriorMappingShaderOptions
): void {
  const frameHex =
    opts.palette === 'bronze' ? '#1c1714' : opts.palette === 'steel' ? '#141922' : '#0e121a';
  const spandrelHex =
    opts.palette === 'bronze' ? '#27201c' : opts.palette === 'steel' ? '#1d2432' : '#161b26';
  const glassHex =
    opts.palette === 'bronze' ? '#1a202b' : opts.palette === 'steel' ? '#152234' : '#111a29';

  const typologyId =
    opts.typology === 'residential'
      ? 1.0
      : opts.typology === 'gallery_studio'
        ? 2.0
        : opts.typology === 'boutique_loft'
          ? 3.0
          : 0.0;

  const frameColor = new THREE.Color(frameHex);
  const spandrelColor = new THREE.Color(spandrelHex);
  const glassTint = new THREE.Color(glassHex);

  mat.customProgramCacheKey = () =>
    `metropolis-interior-map-v4_1-${opts.seed}-${opts.palette}-${typologyId}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uImSeed = { value: opts.seed * 0.0137 };
    shader.uniforms.uImWarmBias = { value: opts.warmBias };
    shader.uniforms.uImBayW = { value: opts.bayW };
    shader.uniforms.uImRoomDepth = { value: opts.roomDepth ?? 4.6 };
    shader.uniforms.uImTopFloor = { value: opts.topFloor };
    shader.uniforms.uImCrownPenthouse = { value: opts.hasCrownPenthouse ? 1.0 : 0.0 };
    shader.uniforms.uImTypology = { value: typologyId };
    shader.uniforms.uImFrameColor = { value: frameColor };
    shader.uniforms.uImSpandrelColor = { value: spandrelColor };
    shader.uniforms.uImGlassTint = { value: glassTint };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vImWorldPos;
        varying vec3 vImWorldNormal;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vImWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        vImWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uImSeed;
        uniform float uImWarmBias;
        uniform float uImBayW;
        uniform float uImRoomDepth;
        uniform float uImTopFloor;
        uniform float uImCrownPenthouse;
        uniform float uImTypology;
        uniform vec3 uImFrameColor;
        uniform vec3 uImSpandrelColor;
        uniform vec3 uImGlassTint;

        varying vec3 vImWorldPos;
        varying vec3 vImWorldNormal;

        float imHash13( vec3 p3 ) {
          p3 = fract( p3 * 0.1031 );
          p3 += dot( p3, p3.zyx + 31.32 );
          return fract( ( p3.x + p3.y ) * p3.z );
        }

        vec3 imHash33( vec3 p3 ) {
          p3 = fract( p3 * vec3( 0.1031, 0.1030, 0.0973 ) );
          p3 += dot( p3, p3.yxz + 33.33 );
          return fract( ( p3.xxy + p3.yxx ) * p3.zyx );
        }

        void imEvaluateFacade(
          in vec3 P,
          in vec3 Nraw,
          in vec3 emissiveScale,
          out vec3 outAlbedo,
          out vec3 outEmissive,
          out float outRoughness,
          out float outMetalness
        ) {
          // Horizontal roof/soffit caps render as satin architectural spandrel metal
          if ( abs( Nraw.y ) > 0.55 ) {
            outAlbedo = uImSpandrelColor;
            outEmissive = vec3( 0.0 );
            outRoughness = 0.48;
            outMetalness = 0.74;
            return;
          }

          // Snap facade outward normal to crisp cardinal orientation
          vec3 faceN = ( abs( Nraw.x ) > abs( Nraw.z ) )
            ? vec3( sign( Nraw.x ), 0.0, 0.0 )
            : vec3( 0.0, 0.0, sign( Nraw.z ) );
          vec3 faceIn = -faceN;
          vec3 faceT = vec3( -faceN.z, 0.0, faceN.x );
          vec3 faceU = vec3( 0.0, 1.0, 0.0 );

          float isOffice = ( uImTypology < 0.5 ) ? 1.0 : 0.0;
          float isRes = ( uImTypology >= 0.5 && uImTypology < 1.5 ) ? 1.0 : 0.0;
          float isStudio = ( uImTypology >= 1.5 && uImTypology < 2.5 ) ? 1.0 : 0.0;
          float isLoft = ( uImTypology >= 2.5 ) ? 1.0 : 0.0;
          float isCommercial = max( isOffice, isStudio );

          // Story coordinate aligned 1:1 to PODIUM_H = 4.38m (plus double-height crown penthouse on Tower 1)
          float isCrownLvl = ( uImCrownPenthouse > 0.5 && P.y > 31.45 ) ? 1.0 : 0.0;
          float storyCoord = ( isCrownLvl > 0.5 )
            ? ( 8.0 + clamp( ( P.y - 31.58 ) / 4.42, 0.0, 0.999 ) )
            : ( ( P.y - 4.38 ) / 3.6 );
          float storyIdx = floor( storyCoord );
          float v0 = fract( storyCoord );

          // Curtain-wall mullion & spandrel slab framing aligned 1:1 to uImBayW (~1.46m)
          float coordT = dot( P, faceT );
          float bayCoord = coordT / uImBayW;
          float bayIdx = floor( bayCoord );
          float bayU = fract( bayCoord );

          float isSpandrel = ( v0 < 0.112 || v0 > 0.888 ) ? 1.0 : 0.0;
          float dripLine = ( abs( v0 - 0.112 ) < 0.010 || abs( v0 - 0.888 ) < 0.010 ) ? 1.0 : 0.0;
          float isMullion = ( bayU < 0.036 || bayU > 0.964 ) ? 1.0 : 0.0;

          if ( isSpandrel > 0.5 || isMullion > 0.5 ) {
            vec3 metalCol = ( isSpandrel > 0.5 ) ? uImSpandrelColor : uImFrameColor;
            metalCol += vec3( 0.052, 0.058, 0.070 ) * dripLine;
            outAlbedo = metalCol;
            outEmissive = vec3( 0.0 );
            outRoughness = 0.40;
            outMetalness = 0.80;
            return;
          }

          // Floor-level & multi-bay wing architectural layout logic (NO 2.9m isolated shoeboxes!)
          vec3 hFloor = imHash33( vec3( storyIdx, uImSeed * 3.17, 11.73 ) );
          float isPenthouse = ( storyIdx >= uImTopFloor - 1.5 || isCrownLvl > 0.5 ) ? 1.0 : 0.0;
          float isExecutive = ( storyIdx >= uImTopFloor - 3.5 && isPenthouse < 0.5 ) ? 1.0 : 0.0;

          // Open-plan floorplates span 6 bays (~8.8m whole wing) on most commercial/penthouse floors,
          // and 4 bays (~5.85m wide salon/boardroom) on partitioned residential/loft/meeting suites!
          float openPlanFloor = ( isCommercial > 0.5 && hFloor.z < 0.66 ) || ( isPenthouse > 0.5 ) ? 1.0 : 0.0;
          float suiteBays = ( openPlanFloor > 0.5 ) ? 6.0 : 4.0;
          float suiteW = uImBayW * suiteBays;
          float uSuite = fract( coordT / suiteW );

          // 3D world-space suite cell (steps 1.9m inside building so perpendicular corner faces share suite!)
          float worldGridW = uImBayW * 4.0;
          vec3 suiteCell3 = vec3(
            floor( ( P.x + faceIn.x * 1.9 ) / worldGridW ),
            storyIdx,
            floor( ( P.z + faceIn.z * 1.9 ) / worldGridW )
          );
          vec3 hSuite = imHash33( suiteCell3 + vec3( uImSeed * 2.3, uImSeed * 1.7, uImSeed * 0.9 ) );
          vec3 hBay = imHash33( vec3( bayIdx, storyIdx, uImSeed * 4.1 ) );

          // Coherent 3-tier occupancy logic:
          // - overheadLevel: main ceiling luminaire brightness (1.0 = active floor/suite, 0.16 = late-night task/mood, 0.0 = off)
          // - taskLevel: localized monitors / floor lamps / picture lights
          // - coreLevel: deep central elevator/corridor core (stays softly lit on commercial standby floors!)
          float floorActivity = ( isPenthouse > 0.5 )
            ? 0.92
            : ( ( isExecutive > 0.5 ) ? ( 0.45 + 0.42 * hFloor.x ) : ( 0.26 + 0.58 * hFloor.x ) );
          float occScore = ( openPlanFloor > 0.5 )
            ? mix( hFloor.y, hSuite.x, 0.24 )
            : mix( hSuite.x, hFloor.y, 0.34 );

          float isFullLit = ( occScore < floorActivity * 0.72 ) ? 1.0 : 0.0;
          float isTaskMood = ( isFullLit < 0.5 && occScore < floorActivity + 0.16 ) ? 1.0 : 0.0;

          float overheadLevel = ( isFullLit > 0.5 ) ? 1.0 : ( ( isTaskMood > 0.5 ) ? ( isCommercial > 0.5 ? 0.14 : 0.28 ) : 0.0 );
          float taskLevel = ( isFullLit > 0.5 ) ? 1.0 : ( ( isTaskMood > 0.5 ) ? 0.95 : 0.0 );
          float coreLevel = ( isFullLit > 0.5 )
            ? 0.95
            : ( ( isTaskMood > 0.5 )
              ? 0.72
              : ( ( isCommercial > 0.5 && hFloor.z > 0.16 ) ? 0.40 : ( isLoft > 0.5 && hFloor.y > 0.45 ? 0.24 : 0.0 ) ) );

          float hasAnyInteriorLight = ( max( overheadLevel, max( taskLevel, coreLevel ) ) > 0.05 ) ? 1.0 : 0.0;

          // Natural architectural light chromaticity (neutral 3800K-4100K commercial vs warm 2750K-3100K hospitality/residential)
          float warmPick = ( isPenthouse > 0.5 ) ? 0.95 : uImWarmBias;
          float isWarmSuite = ( mix( hSuite.y, hFloor.z, 0.35 ) < warmPick ) ? 1.0 : 0.0;

          vec3 coolArchLight = vec3( 0.90, 0.95, 1.00 ); // Crisp 4100K neutral office LED (NOT neon cyan!)
          vec3 neutralGalleryLight = vec3( 1.00, 0.94, 0.85 ); // 3400K museum halogen
          vec3 warmArchLight = ( isRes > 0.5 || isLoft > 0.5 || isPenthouse > 0.5 )
            ? vec3( 1.00, 0.84, 0.62 ) // 2800K warm residential/loft architectural glow
            : vec3( 1.00, 0.90, 0.75 ); // 3200K warm executive office LED
          vec3 lightTint = mix( coolArchLight, warmArchLight, isWarmSuite );
          if ( isStudio > 0.5 ) {
            lightTint = mix( neutralGalleryLight, warmArchLight, isWarmSuite * 0.6 );
          }

          // Neutral realistic interior material albedos (plaster, travertine, walnut, slate carpet — ZERO neon paint!)
          vec3 wallAlbedo = mix( vec3( 0.72, 0.73, 0.75 ), vec3( 0.78, 0.73, 0.66 ), isWarmSuite );
          if ( isLoft > 0.5 ) {
            wallAlbedo = mix( vec3( 0.48, 0.38, 0.32 ), vec3( 0.66, 0.60, 0.53 ), step( 0.48, hSuite.z ) );
          }
          vec3 floorAlbedo = ( isRes > 0.5 || isLoft > 0.5 || isPenthouse > 0.5 )
            ? vec3( 0.22, 0.16, 0.12 ) // Smoked walnut timber plank floor
            : vec3( 0.13, 0.15, 0.18 ); // Charcoal architectural carpet tile / honed basalt

          // View ray & true 3D Ray-Box Intersection across wide open-plan suite (suiteW x roomH x roomD)
          vec3 rayW = normalize( P - cameraPosition );
          float roomH = ( isCrownLvl > 0.5 ) ? 3.74 : 3.04;
          float roomD = uImRoomDepth;

          vec3 p0 = vec3(
            uSuite * suiteW,
            clamp( ( v0 - 0.105 ) / 0.79, 0.01, 0.99 ) * roomH,
            0.0
          );
          vec3 rd = vec3(
            dot( rayW, faceT ),
            dot( rayW, faceU ),
            max( 0.0025, dot( rayW, faceIn ) )
          );

          float tBack = roomD / rd.z;
          // On full-wing open-plan floors, push side partition walls 2.5x wider so ceilings run uninterrupted!
          float tSide = ( rd.x > 0.0001 )
            ? ( ( suiteW - p0.x ) / rd.x )
            : ( ( rd.x < -0.0001 ) ? ( -p0.x / rd.x ) : 1e5 );
          if ( openPlanFloor > 0.5 ) {
            tSide = ( rd.x > 0.0001 )
              ? ( ( suiteW * 2.0 - p0.x ) / rd.x )
              : ( ( rd.x < -0.0001 ) ? ( ( -suiteW - p0.x ) / rd.x ) : 1e5 );
          }
          float tVert = ( rd.y > 0.0001 )
            ? ( ( roomH - p0.y ) / rd.y )
            : ( ( rd.y < -0.0001 ) ? ( -p0.y / rd.y ) : 1e5 );

          float tHit = min( tBack, min( tSide, tVert ) );
          int hitType = ( tVert <= tBack && tVert <= tSide )
            ? ( ( rd.y > 0.0 ) ? 1 : 2 ) // 1 = ceiling, 2 = floor
            : ( ( tBack <= tSide ) ? 3 : 4 ); // 3 = deep core / back wall, 4 = suite side partition

          // --- ANALYTICAL 3D INTERIOR STRUCTURAL PERIMETER COLUMNS (set back z = 0.88m every 2 bays!) ---
          // Columns align floor-to-floor vertically behind the glass curtain wall for true 3D structural parallax!
          float colSpan = uImBayW * 2.0;
          float colLocalX = mod( coordT, colSpan );
          if ( colLocalX < 0.0 ) colLocalX += colSpan;
          // Place structural column centered on every 2nd mullion line (x = colSpan * 0.5 in shifted frame)
          float colX0 = mod( coordT + uImBayW, colSpan );
          if ( colX0 < 0.0 ) colX0 += colSpan;
          float cMinX = colSpan * 0.5 - 0.19;
          float cMaxX = colSpan * 0.5 + 0.19;
          float cMinZ = 0.72;
          float cMaxZ = 1.10;

          float tx1 = ( abs( rd.x ) > 1e-4 ) ? ( ( cMinX - colX0 ) / rd.x ) : -1e5;
          float tx2 = ( abs( rd.x ) > 1e-4 ) ? ( ( cMaxX - colX0 ) / rd.x ) : 1e5;
          float txmin = min( tx1, tx2 );
          float txmax = max( tx1, tx2 );
          float tz1 = cMinZ / rd.z;
          float tz2 = cMaxZ / rd.z;
          float tColEnter = max( txmin, tz1 );
          float tColExit = min( txmax, tz2 );
          float colSideFace = 0.0;

          if ( tColExit > max( 0.0, tColEnter ) && tColEnter > 0.0 && tColEnter < tHit ) {
            float colHitY = p0.y + rd.y * tColEnter;
            if ( colHitY >= 0.0 && colHitY <= roomH ) {
              tHit = tColEnter;
              hitType = 5; // 5 = 3D interior structural column!
              colSideFace = ( txmin > tz1 ) ? 1.0 : 0.0;
            }
          }

          vec3 hit = p0 + rd * tHit;
          // World-aligned bay coordinates on interior surfaces so ceiling troffers & desks align 1:1 with mullions!
          float hitWorldT = coordT + rd.x * tHit;
          float hitBayFrac = fract( hitWorldT / uImBayW );
          float hitTwoBayFrac = fract( hitWorldT / ( uImBayW * 2.0 ) );
          float hx = clamp( hit.x / suiteW, 0.0, 1.0 );
          float hy = clamp( hit.y / roomH, 0.0, 1.0 );
          float hz = clamp( hit.z / roomD, 0.0, 1.0 );

          vec3 roomSurface = vec3( 0.0 );

          if ( hitType == 5 ) {
            // --- 3D SETBACK STRUCTURAL COLUMN: Front face in dramatic silhouette, side face lit by ceiling bounce! ---
            vec3 colMat = mix( vec3( 0.20, 0.22, 0.25 ), vec3( 0.28, 0.25, 0.22 ), isWarmSuite );
            float vertGrad = 0.35 + 0.65 * smoothstep( 0.05, 0.96, hy );
            float faceIllum = ( colSideFace > 0.5 )
              ? ( 0.42 * overheadLevel + 0.14 * taskLevel + 0.08 * coreLevel )
              : ( 0.13 * overheadLevel + 0.05 * taskLevel + 0.03 * coreLevel );
            // Subtle architectural reveal groove near ceiling capital
            float capitalGroove = ( abs( hy - 0.91 ) < 0.014 ) ? 0.55 : 1.0;
            roomSurface = colMat * lightTint * vertGrad * faceIllum * capitalGroove;
          } else if ( hitType == 1 ) {
            // --- 3D CONTINUOUS ARCHITECTURAL CEILING PLANE (aligned across all bays of the floorplate!) ---
            float depthAtten = 1.0 - hz * 0.28;
            // Dark recessed slab-edge shadow zone right behind glass spandrel (0..0.32m)
            float perimeterShadow = smoothstep( 0.01, 0.10, hz );

            if ( isOffice > 0.5 ) {
              // Continuous corporate acoustic ceiling tile grid (0.73m module) + aligned linear LED troffers every bay!
              float tileGridX = smoothstep( 0.032, 0.0, abs( fract( hitBayFrac * 2.0 ) - 0.5 ) );
              float tileGridZ = smoothstep( 0.028, 0.0, abs( fract( hit.z / 0.73 ) - 0.5 ) );
              vec3 ceilPlenum = vec3( 0.24, 0.25, 0.27 ) * lightTint * ( 0.26 + 0.20 * ( 1.0 - tileGridX * 0.4 - tileGridZ * 0.4 ) );

              // Crisp recessed 1.2m x 0.18m architectural linear LED troffer strips centered in every bay!
              float trofferX = smoothstep( 0.09, 0.035, abs( hitBayFrac - 0.5 ) );
              float trofferRow1 = smoothstep( 0.18, 0.24, hz ) * smoothstep( 0.50, 0.44, hz );
              float trofferRow2 = smoothstep( 0.58, 0.64, hz ) * smoothstep( 0.88, 0.82, hz );
              float troffer = trofferX * max( trofferRow1, trofferRow2 );

              vec3 trofferGlow = mix( lightTint, vec3( 1.0 ), 0.52 ) * troffer * 1.95;
              roomSurface = ( ceilPlenum * overheadLevel + trofferGlow * overheadLevel + lightTint * coreLevel * smoothstep( 0.72, 0.99, hz ) * 0.22 )
                * depthAtten * perimeterShadow;
            } else if ( isStudio > 0.5 ) {
              // Dark architectural gallery ceiling plenum + suspended linear track rails + warm spotlight cans
              vec3 darkPlenum = vec3( 0.11, 0.12, 0.14 ) * lightTint * ( 0.32 * overheadLevel + 0.10 * coreLevel );
              float trackRail = smoothstep( 0.035, 0.012, abs( hz - 0.38 ) ) + smoothstep( 0.035, 0.012, abs( hz - 0.74 ) );
              float spotDot = smoothstep( 0.075, 0.018, length( vec2( hitBayFrac - 0.5, ( fract( hz * 2.7 ) - 0.5 ) * 0.55 ) ) );
              vec3 spotEmit = mix( lightTint, vec3( 1.0 ), 0.48 ) * spotDot * 1.85 * max( overheadLevel, taskLevel * 0.55 );
              roomSurface = ( darkPlenum * ( 1.0 - trackRail * 0.45 ) + spotEmit ) * perimeterShadow;
            } else if ( isLoft > 0.5 ) {
              // Industrial-chic exposed smoked-timber ceiling joists + warm suspended linear filament light bars
              float timberJoist = 0.68 + 0.32 * step( 0.22, fract( hitBayFrac * 3.0 ) );
              vec3 timberCeil = vec3( 0.28, 0.20, 0.14 ) * lightTint * timberJoist * ( 0.42 * overheadLevel + 0.14 * taskLevel );
              float linearBar = smoothstep( 0.038, 0.012, abs( hitTwoBayFrac - 0.5 ) )
                * smoothstep( 0.20, 0.28, hz ) * smoothstep( 0.82, 0.74, hz );
              roomSurface = ( timberCeil + mix( lightTint, vec3( 1.0 ), 0.42 ) * linearBar * 1.75 * overheadLevel ) * perimeterShadow;
            } else {
              // Luxury Residential: recessed warm gypsum coffer ceiling + perimeter LED cove + dining/living chandelier glow
              float coveEdge = smoothstep( 0.18, 0.04, min( min( hx, 1.0 - hx ), min( abs( hz - 0.14 ), 1.0 - hz ) ) );
              vec3 gypsumCeil = vec3( 0.34, 0.31, 0.28 ) * lightTint * ( 0.34 + 0.42 * coveEdge );
              vec2 chandUv = vec2( ( hx - 0.5 ) * ( suiteW / 3.4 ), ( hz - 0.46 ) * 1.25 );
              float chandRing = smoothstep( 0.20, 0.13, abs( length( chandUv ) - 0.24 ) ) + smoothstep( 0.12, 0.02, length( chandUv ) ) * 0.7;
              vec2 dlUv = vec2( hitBayFrac - 0.5, ( fract( hz * 2.2 ) - 0.5 ) * 0.8 );
              float downlight = smoothstep( 0.068, 0.016, length( dlUv ) );
              roomSurface = ( gypsumCeil * max( overheadLevel, taskLevel * 0.35 )
                + mix( lightTint, vec3( 1.0 ), 0.45 ) * ( chandRing * 1.35 * overheadLevel + downlight * 1.45 * overheadLevel ) )
                * depthAtten * perimeterShadow;
            }
          } else if ( hitType == 2 ) {
            // --- 3D FLOOR PLANE: Natural diffuse light pools beneath ceiling fixtures + subtle rug/corridorrunner ---
            float bayPool = smoothstep( 0.48, 0.08, abs( hitBayFrac - 0.5 ) ) * smoothstep( 0.92, 0.14, hz );
            float coreSpill = smoothstep( 0.65, 1.0, hz ) * coreLevel * 0.24;
            float rugZone = ( isRes > 0.5 && hx > 0.18 && hx < 0.82 && hz > 0.22 && hz < 0.76 ) ? 1.32 : 1.0;
            roomSurface = floorAlbedo * rugZone * lightTint * ( ( 0.22 + 0.48 * bayPool ) * overheadLevel + 0.12 * taskLevel + coreSpill );
          } else if ( hitType == 3 ) {
            // --- 3D DEEP CENTRAL BUILDING CORE / BACK WALL (z = roomD = 4.3m..4.9m) ---
            float ceilWash = 0.28 + 0.72 * smoothstep( 0.06, 0.95, hy );
            // Scalloped architectural wall-washer cones from ceiling downlights
            float scallop = 0.65 + 0.35 * smoothstep( 0.42, 0.04, abs( hitBayFrac - 0.5 ) ) * smoothstep( 0.35, 0.92, hy );
            vec3 baseWall = wallAlbedo * lightTint * ceilWash * scallop * ( 0.72 * overheadLevel + 0.20 * taskLevel );

            if ( isCommercial > 0.5 ) {
              // Deep Central Elevator / Service Core Architecture:
              // - Flanked by vertical acoustic walnut/charcoal core panels
              // - Central frosted-glass corridor / elevator lobby band that glows softly even on after-hours standby floors!
              float isCoreGlassBand = ( hx > 0.22 && hx < 0.78 && hy > 0.08 && hy < 0.84 ) ? 1.0 : 0.0;
              float mullionGrid = ( smoothstep( 0.014, 0.004, abs( fract( hitBayFrac ) - 0.5 ) )
                + smoothstep( 0.018, 0.005, abs( hy - 0.84 ) ) ) * 0.75;

              if ( hSuite.z < 0.34 && openPlanFloor < 0.5 ) {
                // Executive Corner Boardroom: Walnut acoustic slat wall + glowing 16:9 presentation display!
                float slats = 0.74 + 0.26 * sin( hitWorldT * 42.0 );
                baseWall *= vec3( 0.68, 0.52, 0.38 ) * slats;
                if ( hx > 0.28 && hx < 0.72 && hy > 0.34 && hy < 0.74 && max( overheadLevel, taskLevel ) > 0.1 ) {
                  float bezel = ( hx < 0.295 || hx > 0.705 || hy < 0.36 || hy > 0.72 ) ? 1.0 : 0.0;
                  // Clean executive dashboard UI widgets on presentation screen (crisp architectural realism)
                  float uiCard = step( 0.15, fract( ( hx - 0.30 ) * 7.2 ) ) * step( 0.22, fract( ( hy - 0.36 ) * 5.5 ) );
                  vec3 screenGlow = mix( vec3( 0.14, 0.22, 0.34 ), vec3( 0.68, 0.86, 1.0 ), 0.35 + 0.55 * uiCard ) * 1.15;
                  baseWall = mix( screenGlow * max( overheadLevel, taskLevel ), vec3( 0.04, 0.05, 0.07 ), bezel );
                }
              } else if ( isStudio > 0.5 && hSuite.z < 0.68 ) {
                // Contemporary Art Studio: Large gallery diptych/triptych canvases washed by track spotlights!
                float artBay = fract( hx * 2.0 );
                if ( artBay > 0.18 && artBay < 0.82 && hy > 0.28 && hy < 0.78 ) {
                  float frame = ( artBay < 0.21 || artBay > 0.79 || hy < 0.31 || hy > 0.75 ) ? 1.0 : 0.0;
                  float canvasTone = 0.45 + 0.45 * smoothstep( -0.4, 0.6, sin( artBay * 8.0 + hy * 5.0 + hSuite.x * 6.2 ) );
                  vec3 canvasCol = mix( vec3( 0.16, 0.18, 0.22 ), lightTint * 0.95, canvasTone )
                    * ( 0.85 * overheadLevel + 0.55 * taskLevel );
                  baseWall = mix( canvasCol, vec3( 0.05, 0.05, 0.06 ), frame );
                }
              } else if ( isCoreGlassBand > 0.5 ) {
                // Frosted central corridor / elevator core glass glowing softly from deep inside the tower!
                vec3 coreTint = mix( vec3( 0.86, 0.91, 0.98 ), vec3( 1.0, 0.88, 0.70 ), 0.55 );
                float doorwayPortal = ( abs( hx - 0.5 ) < 0.09 && hy < 0.74 ) ? 1.28 : 0.82;
                float frostedGrad = ( 0.45 + 0.55 * smoothstep( 0.08, 0.78, hy ) ) * doorwayPortal;
                vec3 coreRadiance = coreTint * frostedGrad * coreLevel * 0.62;
                baseWall = mix( max( baseWall * 0.55, coreRadiance ), vec3( 0.08, 0.09, 0.11 ), clamp( mullionGrid, 0.0, 0.85 ) );
              } else {
                // Flank core cladding in vertical smoked walnut / dark travertine panels
                float panelJoint = ( abs( fract( hitWorldT * 0.85 ) - 0.5 ) > 0.47 ) ? 0.68 : 1.0;
                baseWall = ( baseWall + vec3( 0.16, 0.14, 0.12 ) * coreLevel * 0.22 ) * panelJoint;
              }
              roomSurface = baseWall;
            } else {
              // Residential & Boutique Loft Back Wall: Warm walnut shelving niches, picture-lit art, & hallway portal
              if ( hSuite.z < 0.44 ) {
                // Backlit architectural bookcase / collector display wall + warm hallway doorway on right
                if ( hx > 0.12 && hx < 0.64 && hy > 0.20 && hy < 0.84 ) {
                  float shelfRow = fract( ( hy - 0.20 ) * 6.2 );
                  float plank = ( shelfRow < 0.13 ) ? 1.0 : 0.0;
                  float ledStrip = smoothstep( 0.98, 0.70, shelfRow );
                  float objects = step( 0.38, fract( sin( floor( hx * 24.0 ) * 17.3 + floor( hy * 10.0 ) * 9.1 ) * 413.7 ) );
                  vec3 nicheCol = vec3( 0.95, 0.78, 0.54 ) * ( 0.28 + 0.75 * ledStrip ) * max( overheadLevel, taskLevel * 0.85 );
                  nicheCol = mix( nicheCol, vec3( 0.10, 0.09, 0.08 ), objects * step( shelfRow, 0.64 ) * 0.76 );
                  baseWall = mix( nicheCol, vec3( 0.08, 0.07, 0.07 ), plank );
                }
                if ( hx > 0.74 && hx < 0.88 && hy < 0.76 ) {
                  // Recessed warm interior apartment foyer doorway glow
                  baseWall = vec3( 1.0, 0.82, 0.56 ) * ( 0.48 * max( overheadLevel, taskLevel * 0.7 ) ) * ( 0.5 + 0.5 * hy );
                }
              } else {
                // Travertine / walnut slat feature wall + large framed canvas under brass picture lamp
                if ( hx < 0.34 ) {
                  float slats = 0.72 + 0.28 * sin( hitWorldT * 52.0 );
                  baseWall *= vec3( 0.64, 0.46, 0.32 ) * slats;
                }
                if ( hx > 0.42 && hx < 0.78 && hy > 0.34 && hy < 0.76 ) {
                  float border = ( hx < 0.44 || hx > 0.76 || hy < 0.365 || hy > 0.735 ) ? 1.0 : 0.0;
                  float picSpot = smoothstep( 0.28, 0.02, length( vec2( hx - 0.60, ( hy - 0.64 ) * 0.75 ) ) );
                  vec3 artBase = mix( vec3( 0.20, 0.19, 0.22 ), vec3( 0.76, 0.64, 0.50 ), 0.5 + 0.4 * sin( hx * 11.0 + hy * 7.0 ) );
                  vec3 litArt = artBase * ( ( 0.55 + 0.65 * picSpot ) * max( overheadLevel, taskLevel * 0.8 ) );
                  baseWall = mix( litArt, vec3( 0.06, 0.06, 0.07 ), border );
                }
              }
              roomSurface = baseWall;
            }
          } else {
            // --- 3D SUITE SIDE PARTITION WALLS (only every 4-to-12 bays, shaded with realistic depth gradient!) ---
            float depthShade = ( 0.92 - 0.40 * hz ) * ( 0.30 + 0.70 * smoothstep( 0.04, 0.95, hy ) );
            float panelJoint = ( abs( hz - 0.34 ) < 0.010 || abs( hz - 0.68 ) < 0.010 ) ? 0.72 : 1.0;
            roomSurface = wallAlbedo * lightTint * depthShade * panelJoint * ( 0.68 * overheadLevel + 0.18 * taskLevel + 0.12 * coreLevel * hz );
          }

          // --- MULTI-DEPTH 3D INTERIOR FURNITURE, WORKSTATIONS & TASK LIGHTING PARALLAX ---
          if ( isCommercial > 0.5 ) {
            // Depth Plane A (z = 2.95m — Inner open-plan workstation row or conference table)
            float tRow2 = 2.95 / rd.z;
            if ( tRow2 > 0.0 && tRow2 < tHit ) {
              vec3 p2 = p0 + rd * tRow2;
              float b2 = fract( ( coordT + rd.x * tRow2 ) / uImBayW );
              float y2 = p2.y / roomH;
              if ( b2 > 0.10 && b2 < 0.90 && y2 > 0.0 && y2 < 0.245 ) {
                // Inner row desk & chair silhouette against glowing elevator core!
                vec3 deskShade = vec3( 0.05, 0.06, 0.08 ) + lightTint * ( 0.10 * overheadLevel );
                float isDeskLeg = ( y2 > 0.215 || abs( b2 - 0.5 ) < 0.22 ) ? 1.0 : 0.0;
                if ( isDeskLeg > 0.5 ) roomSurface = deskShade;
              } else if ( taskLevel > 0.1 && hBay.y < 0.58 && b2 > 0.24 && b2 < 0.76 && y2 >= 0.25 && y2 < 0.385 ) {
                // Inner row dual workstation monitors
                float splitGap = ( abs( b2 - 0.5 ) < 0.022 ) ? 0.0 : 1.0;
                if ( splitGap > 0.5 ) {
                  float bezel = ( b2 < 0.26 || b2 > 0.74 || y2 > 0.372 ) ? 1.0 : 0.0;
                  vec3 monCol = mix( vec3( 0.56, 0.78, 0.98 ), vec3( 0.95, 0.88, 0.76 ), hBay.z * 0.45 ) * 0.92 * taskLevel;
                  roomSurface = mix( monCol, vec3( 0.04, 0.05, 0.06 ), bezel );
                }
              }
            }

            // Depth Plane B (z = 1.68m — Perimeter open-plan workstation row with desk, task chair & monitors)
            float tRow1 = 1.68 / rd.z;
            if ( tRow1 > 0.0 && tRow1 < tHit ) {
              vec3 p1 = p0 + rd * tRow1;
              float b1 = fract( ( coordT + rd.x * tRow1 ) / uImBayW );
              float y1 = p1.y / roomH;
              // Architectural desk top slab (0.74m = 0.24 * roomH) + slim side modesty panels + ergonomic chair back
              float onDesktop = ( b1 > 0.08 && b1 < 0.92 && y1 > 0.218 && y1 < 0.248 ) ? 1.0 : 0.0;
              float onChair = ( b1 > 0.34 && b1 < 0.66 && y1 > 0.04 && y1 < 0.36 && fract( ( coordT + rd.x * tRow1 ) / ( uImBayW * 2.0 ) ) > 0.08 ) ? 1.0 : 0.0;
              if ( onDesktop > 0.5 ) {
                roomSurface = vec3( 0.08, 0.08, 0.10 ) + lightTint * ( 0.16 * overheadLevel + 0.06 * taskLevel );
              } else if ( taskLevel > 0.1 && hBay.x < 0.64 && b1 > 0.22 && b1 < 0.78 && y1 >= 0.252 && y1 < 0.405 ) {
                // Dual workstation LCD monitors with dark center gap & subtle UI content lines
                if ( abs( b1 - 0.50 ) > 0.018 ) {
                  float bezel = ( b1 < 0.238 || b1 > 0.762 || y1 > 0.392 || y1 < 0.262 ) ? 1.0 : 0.0;
                  float uiLine = 0.75 + 0.25 * step( 0.35, fract( y1 * 28.0 ) );
                  vec3 monGlow = mix( vec3( 0.62, 0.82, 1.0 ), vec3( 0.96, 0.90, 0.78 ), hBay.y * 0.4 ) * uiLine * 1.12 * taskLevel;
                  roomSurface = mix( monGlow, vec3( 0.03, 0.04, 0.05 ), bezel );
                }
              } else if ( onChair > 0.5 && hBay.z < 0.78 ) {
                roomSurface = vec3( 0.04, 0.05, 0.06 ) + lightTint * ( 0.07 * overheadLevel );
              }
            }
          } else {
            // Residential & Boutique Loft Furniture Plane (z = 2.15m: Low L-Sofa / Dining Table + Warm Standing Lamp!)
            float tFurn = 2.15 / rd.z;
            if ( tFurn > 0.0 && tFurn < tHit ) {
              vec3 pf = p0 + rd * tFurn;
              float fx = pf.x / suiteW;
              float fy = pf.y / roomH;
              if ( fx > 0.18 && fx < 0.66 && fy > 0.02 && fy < 0.23 ) {
                // Low luxury bouclé/leather sofa silhouette with lit top cushion edge
                float topEdge = smoothstep( 0.18, 0.23, fy );
                roomSurface = mix( vec3( 0.06, 0.06, 0.07 ), vec3( 0.26, 0.22, 0.19 ) * lightTint, topEdge * max( overheadLevel, taskLevel * 0.5 ) );
              }
              // Standing architectural brass/linen floor lamp near living room corner (fx ~ 0.76)
              if ( max( overheadLevel, taskLevel ) > 0.1 && hSuite.y < 0.74 ) {
                if ( abs( fx - 0.76 ) < 0.006 && fy > 0.02 && fy < 0.48 ) {
                  roomSurface = vec3( 0.22, 0.18, 0.12 );
                } else if ( abs( fx - 0.76 ) < 0.042 && fy >= 0.48 && fy < 0.60 ) {
                  // Warm glowing linen drum / cone lamp shade!
                  float shadeGrad = 1.0 - abs( fx - 0.76 ) / 0.042 * 0.35;
                  roomSurface = vec3( 1.0, 0.84, 0.56 ) * ( 1.45 * shadeGrad * max( overheadLevel, taskLevel ) );
                }
              }
            }
          }

          // --- ARCHITECTURAL WINDOW TREATMENTS NEAR GLASS (z = 0.22m) ---
          // Residential/Loft: Soft translucent vertically-pleated floor-to-ceiling sheer drapery!
          // Commercial: Crisp architectural micro-louver solar roller shades partially lowered on upper windows!
          if ( isPenthouse < 0.5 ) {
            float tDrape = 0.22 / rd.z;
            if ( tDrape > 0.0 && tDrape < tHit ) {
              vec3 dp = p0 + rd * tDrape;
              float dx = dp.x / suiteW;
              float dy = dp.y / roomH;
              if ( isRes > 0.5 || isLoft > 0.5 ) {
                // Translucent pleated linen sheer curtains framing suite edges (or half-drawn across bedrooms)
                float curtainSpan = ( hSuite.x > 0.62 ) ? 0.46 : 0.20;
                if ( dx < curtainSpan || dx > ( 1.0 - 0.18 ) ) {
                  float pleat = 0.5 + 0.5 * sin( ( coordT + rd.x * tDrape ) * 36.0 );
                  vec3 sheerTransmit = roomSurface * ( 0.48 + 0.24 * pleat )
                    + lightTint * ( 0.16 + 0.12 * pleat ) * max( overheadLevel, taskLevel * 0.6 );
                  roomSurface = sheerTransmit;
                }
              } else if ( hFloor.y > 0.52 && hBay.z > 0.48 ) {
                // Partial translucent architectural solar roller screen lowered from window head
                float rollerBottom = 0.56 + 0.24 * hBay.x;
                if ( dy > rollerBottom ) {
                  float weave = 0.90 + 0.10 * sin( dy * 140.0 );
                  roomSurface = roomSurface * 0.34 * weave + lightTint * ( 0.07 * overheadLevel );
                }
              }
            }
          }

          // Subtle window-frame perimeter vignette / mullion depth occlusion on interior view
          float frameAO = smoothstep( 0.02, 0.11, bayU ) * smoothstep( 0.98, 0.89, bayU )
            * smoothstep( 0.10, 0.18, v0 ) * smoothstep( 0.90, 0.81, v0 );
          roomSurface *= ( 0.66 + 0.34 * frameAO );

          // --- EXTERIOR CURTAIN-GLASS FRESNEL REFLECTION + DIAGONAL SKY/CITY SPECULAR SHEEN ---
          vec3 viewDirW = -rayW;
          float ndotv = clamp( dot( faceN, viewDirW ), 0.0, 1.0 );
          float fresnel = 0.08 + 0.64 * pow( 1.0 - ndotv, 3.8 );

          vec3 reflDir = reflect( -viewDirW, faceN );
          float skyGrad = smoothstep( -0.25, 0.65, reflDir.y );
          vec3 horizonCol = vec3( 0.15, 0.21, 0.32 );
          vec3 zenithCol = vec3( 0.28, 0.40, 0.58 );
          vec3 streetWarmth = vec3( 0.30, 0.21, 0.13 ) * smoothstep( 0.12, -0.35, reflDir.y ) * smoothstep( 24.0, 4.0, P.y );
          vec3 envSheen = mix( horizonCol, zenithCol, skyGrad ) + streetWarmth;

          // Crisp architectural diagonal curtain-glass sheen bands
          float diagWave = sin( ( coordT * 0.46 + P.y * 0.34 + reflDir.x * 1.8 ) * 2.1 );
          float diagSheen = smoothstep( 0.58, 0.98, diagWave ) * 0.095;
          vec3 glassExteriorAlbedo = uImGlassTint + envSheen * ( 0.34 + 0.44 * fresnel ) + vec3( diagSheen );

          float suiteGain = ( isPenthouse > 0.5 )
            ? ( 0.96 + 0.20 * hSuite.z )
            : ( 0.72 + 0.34 * hSuite.z );

          // Daytime / ambient diffuse albedo retains subtle 3D open-plan room & column depth behind reflective glass
          vec3 daytimeInterior = roomSurface * ( hasAnyInteriorLight > 0.5 ? 0.38 : 0.14 );
          outAlbedo = mix( daytimeInterior + uImGlassTint * 0.44, glassExteriorAlbedo, clamp( fresnel + 0.30, 0.0, 0.93 ) );

          // Emissive radiance modulated cleanly by material.emissive * material.emissiveIntensity!
          float emissiveMag = max( emissiveScale.r, max( emissiveScale.g, emissiveScale.b ) );
          vec3 litRadiance = roomSurface * suiteGain * emissiveScale * ( 1.0 - fresnel * 0.40 );
          vec3 unlitGlassGlow = ( envSheen * 0.20 + vec3( diagSheen * 0.58 ) ) * fresnel * clamp( emissiveMag * 0.52, 0.0, 0.42 );

          outEmissive = ( hasAnyInteriorLight > 0.5 ) ? ( litRadiance + unlitGlassGlow * 0.32 ) : unlitGlassGlow;
          outRoughness = 0.08;
          outMetalness = 0.22;
        }
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        {
          vec3 imAlbedo;
          vec3 imEmissive;
          float imRough;
          float imMetal;
          imEvaluateFacade(
            vImWorldPos,
            vImWorldNormal,
            emissive,
            imAlbedo,
            imEmissive,
            imRough,
            imMetal
          );
          diffuseColor.rgb = imAlbedo;
          totalEmissiveRadiance = imEmissive;
          roughnessFactor = imRough;
          metalnessFactor = imMetal;
        }
        `
      );
  };
}

/**
 * Custom Wet-Street Puddle Water Ripple Shader for `roadReflector`:
 * Adds multi-point concentric raindrop-impact micro-ripples & wet-asphalt micro-normal shimmer
 * to real-time skyscraper/neon reflections, damped safely at viewport edges & scaling to 0 in morning.
 */
const METROPOLIS_WET_ROAD_REFLECTOR_SHADER = {
  name: 'MetropolisWetRoadReflectorShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0.0 },
    uRippleStrength: { value: 0.88 }
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorldPos;

    #include <common>
    #include <logdepthbuf_pars_vertex>

    void main() {
      vUv = textureMatrix * vec4( position, 1.0 );
      vec4 worldPosition = modelMatrix * vec4( position, 1.0 );
      vWorldPos = worldPosition.xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      #include <logdepthbuf_vertex>
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uRippleStrength;
    varying vec4 vUv;
    varying vec3 vWorldPos;

    #include <logdepthbuf_pars_fragment>

    float blendOverlay( float base, float blend ) {
      return ( base < 0.5 ? ( 2.0 * base * blend ) : ( 1.0 - 2.0 * ( 1.0 - base ) * ( 1.0 - blend ) ) );
    }

    vec3 blendOverlay( vec3 base, vec3 blend ) {
      return vec3(
        blendOverlay( base.r, blend.r ),
        blendOverlay( base.g, blend.g ),
        blendOverlay( base.b, blend.b )
      );
    }

    vec2 wrHash22( vec2 p ) {
      vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
      p3 += dot( p3, p3.yzx + 33.33 );
      return fract( ( p3.xx + p3.yz ) * p3.zy );
    }

    // Cell-contained concentric raindrop-impact micro-ripple layer (zero seam crossing!)
    vec2 wrRaindropLayer( vec2 p, float freq, float timeScale, float seedOff ) {
      vec2 q = p * freq + vec2( seedOff * 13.7, seedOff * 7.9 );
      vec2 cellId = floor( q );
      vec2 f = fract( q ) - 0.5;
      vec2 h = wrHash22( cellId + seedOff );

      vec2 dropCenter = ( h - 0.5 ) * 0.30;
      vec2 d = f - dropCenter;
      float r = length( d );

      float phase = fract( uTime * timeScale * ( 0.68 + 0.44 * h.x ) + h.y + h.x * 0.37 );
      float waveR = phase * 0.31;
      float envelope = exp( -abs( r - waveR ) * 28.0 )
        * ( 1.0 - phase )
        * smoothstep( 0.0, 0.07, phase )
        * smoothstep( 0.33, 0.05, r );
      float ring = sin( ( r - waveR ) * 96.0 );
      vec2 dir = ( r > 0.0005 ) ? ( d / r ) : vec2( 0.0 );
      return dir * ( ring * envelope );
    }

    void main() {
      #include <logdepthbuf_fragment>

      vec2 projUv = vUv.xy / max( vUv.w, 0.0001 );

      // Viewport edge safety damping so UV perturbations never bleed off reflection frustum borders
      float edgeX = smoothstep( 0.015, 0.095, projUv.x ) * smoothstep( 0.985, 0.905, projUv.x );
      float edgeY = smoothstep( 0.015, 0.095, projUv.y ) * smoothstep( 0.985, 0.905, projUv.y );
      float edgeSafe = edgeX * edgeY;

      vec2 wxz = vWorldPos.xz;
      float camDist = length( cameraPosition - vWorldPos );
      float distFade = 1.0 / ( 1.0 + camDist * 0.028 );

      vec2 distort = vec2( 0.0 );
      if ( uRippleStrength > 0.001 ) {
        // 3 rotated multi-scale raindrop impact ripple grids
        vec2 r1 = wrRaindropLayer( wxz, 0.92, 0.72, 1.1 );
        vec2 pRot2 = vec2( wxz.x * 0.82 - wxz.y * 0.57, wxz.x * 0.57 + wxz.y * 0.82 );
        vec2 r2 = wrRaindropLayer( pRot2, 1.48, 0.86, 3.7 );
        vec2 pRot3 = vec2( wxz.x * 0.61 + wxz.y * 0.79, -wxz.x * 0.79 + wxz.y * 0.61 );
        vec2 r3 = wrRaindropLayer( pRot3, 2.15, 1.02, 7.3 );

        // Subtle wind capillary wave & wet asphalt aggregate micro-normal shimmer
        vec2 capillary = vec2(
          sin( wxz.x * 5.2 + wxz.y * 2.4 + uTime * 2.2 ) * cos( wxz.y * 6.1 - uTime * 1.6 ),
          cos( wxz.y * 5.6 - wxz.x * 2.1 + uTime * 1.9 ) * sin( wxz.x * 4.7 + uTime * 1.4 )
        ) * 0.16;
        vec2 asphaltMicro = vec2(
          sin( wxz.x * 24.0 + wxz.y * 17.0 ),
          cos( wxz.y * 27.0 - wxz.x * 19.0 )
        ) * 0.07;

        vec2 normalPerturb = ( r1 * 1.0 + r2 * 0.82 + r3 * 0.62 ) + capillary + asphaltMicro;
        distort = normalPerturb * ( 0.0145 * uRippleStrength * edgeSafe * distFade );
      }

      vec2 sampleUv = clamp( projUv + distort, vec2( 0.002 ), vec2( 0.998 ) );
      vec4 base = texture2D( tDiffuse, sampleUv );
      gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );

      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `
};

/** Aviation non-skid rooftop helipad deck texture with painted touchdown circle & H emblem */
function createHelipadDeckTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rand = seededRandom(41401);

  ctx.fillStyle = '#1f232c';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle non-skid aggregate deck texture
  for (let i = 0; i < 9000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 26 + Math.floor(rand() * 22);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Outer warning chevron / amber octagonal rim band
  ctx.strokeStyle = 'rgba(234, 184, 72, 0.88)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(256, 256, 224, 0, Math.PI * 2);
  ctx.stroke();

  // Inner white aviation touchdown circle (dashed + solid inner ring)
  ctx.strokeStyle = 'rgba(240, 244, 250, 0.92)';
  ctx.lineWidth = 10;
  ctx.setLineDash([28, 16]);
  ctx.beginPath();
  ctx.arc(256, 256, 184, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = 'rgba(240, 244, 250, 0.88)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(256, 256, 152, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp stenciled helipad 'H'
  ctx.fillStyle = 'rgba(244, 247, 252, 0.94)';
  ctx.fillRect(178, 152, 32, 208);
  ctx.fillRect(302, 152, 32, 208);
  ctx.fillRect(178, 240, 156, 32);

  ctx.fillStyle = 'rgba(234, 184, 72, 0.92)';
  ctx.font = '800 22px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AURA-01 · 6.5T', 256, 428);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Creates a recessed skyscraper glass core box whose side UVs align 1:1 to story count & mullion bays */
function createAlignedTowerCore(
  w: number,
  h: number,
  d: number,
  floors: number,
  bayW: number,
  texCols: number,
  texRows: number,
  mat: THREE.Material
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;

  const repeatX = Math.max(1, Math.round(w / bayW)) / texCols;
  const repeatZ = Math.max(1, Math.round(d / bayW)) / texCols;
  const repeatY = floors / texRows;

  // Map top of box (v = 1) to top of texture (penthouse rows r = 0..1)!
  const vBottom = 1.0 - repeatY;

  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const nz = Math.abs(norm.getZ(i));
    const u0 = uv.getX(i);
    const v0 = uv.getY(i);
    if (nz > 0.5) {
      uv.setXY(i, u0 * repeatX, vBottom + v0 * repeatY);
    } else if (nx > 0.5) {
      uv.setXY(i, u0 * repeatZ, vBottom + v0 * repeatY);
    } else {
      // Roof/bottom cap uses tiny dark spandrel patch
      uv.setXY(i, 0.02, 0.02);
    }
  }
  uv.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Procedural botanical multi-leaf branchlet alpha-cutout card (ZERO spherical blobs!) */
function createBotanicalLeafCardTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  const rand = seededRandom(99214);

  // Delicate dark woody central twig & sub-stems
  ctx.strokeStyle = '#3b2b1e';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(128, 246);
  ctx.quadraticCurveTo(122, 160, 128, 36);
  ctx.stroke();

  const twigs: [number, number, number, number][] = [
    [126, 200, 62, 152],
    [128, 192, 192, 148],
    [125, 142, 48, 92],
    [128, 134, 204, 88],
    [126, 86, 78, 42],
    [128, 82, 178, 40]
  ];
  ctx.lineWidth = 2.5;
  for (const [x0, y0, x1, y1] of twigs) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  // Draw 46 individually veined, angled botanical leaves with rich tonal depth
  const drawLeaf = (cx: number, cy: number, ang: number, len: number, wid: number, tone: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    const r = Math.round(52 + tone * 46);
    const g = Math.round(92 + tone * 68);
    const b = Math.round(56 + tone * 34);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-wid, -len * 0.32, -wid * 0.78, -len * 0.78, 0, -len);
    ctx.bezierCurveTo(wid * 0.78, -len * 0.78, wid, -len * 0.32, 0, 0);
    ctx.closePath();
    ctx.fill();

    // Subtle sun-kissed central leaf midrib vein
    ctx.strokeStyle = `rgba(${Math.min(255, r + 32)},${Math.min(255, g + 36)},${Math.min(255, b + 20)},0.65)`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.lineTo(0, -len * 0.85);
    ctx.stroke();
    ctx.restore();
  };

  // Cluster leaves organically along twigs & crown tips
  for (let i = 0; i < 52; i++) {
    const t = twigs[i % twigs.length];
    const frac = 0.25 + rand() * 0.85;
    const lx = t[0] + (t[2] - t[0]) * frac + (rand() - 0.5) * 26;
    const ly = t[1] + (t[3] - t[1]) * frac + (rand() - 0.5) * 24;
    const ang = (rand() - 0.5) * Math.PI * 1.4;
    const len = 26 + rand() * 24;
    const wid = 11 + rand() * 10;
    drawLeaf(lx, ly, ang, len, wid, rand());
  }
  // Crown apex cluster
  for (let i = 0; i < 12; i++) {
    drawLeaf(
      128 + (rand() - 0.5) * 44,
      46 + (rand() - 0.5) * 26,
      (rand() - 0.5) * 1.6,
      28 + rand() * 18,
      12 + rand() * 8,
      0.45 + rand() * 0.55
    );
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Silky feathered vertical-gradient alphaMap for streetlamp volumetric mist cones (ZERO hard edges!) */
function createFeatheredConeAlphaTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  // Top (lamp emitter): soft peak fading down cleanly to 0 well before ground rim!
  grad.addColorStop(0.0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.06, 'rgba(235,235,235,1)');
  grad.addColorStop(0.24, 'rgba(170,170,170,1)');
  grad.addColorStop(0.58, 'rgba(58,58,58,1)');
  grad.addColorStop(0.86, 'rgba(12,12,12,1)');
  grad.addColorStop(1.0, 'rgba(0,0,0,1)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Soft radial feathered light-pool texture for streetlamps & vehicle washes */
function createRadialGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 124);
  grad.addColorStop(0, innerHex);
  grad.addColorStop(0.38, midHex);
  grad.addColorStop(0.75, 'rgba(0,0,0,0.08)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Vertical architectural blade sign texture */
function createVerticalBladeSignTexture(
  lines: string[],
  opts: { bg: string; fg: string; accent: string; sub?: string }
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(192, 512);
  ctx.fillStyle = opts.bg;
  ctx.fillRect(0, 0, 192, 512);
  ctx.strokeStyle = opts.accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 172, 492);
  ctx.fillStyle = opts.accent;
  ctx.fillRect(24, 24, 144, 12);

  ctx.fillStyle = opts.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const startY = 82;
  const endY = opts.sub ? 420 : 464;
  const stepY = lines.length > 1 ? (endY - startY) / (lines.length - 1) : 0;
  ctx.font = `800 ${lines.length > 7 ? 32 : 40}px "Segoe UI", "PingFang SC", sans-serif`;
  lines.forEach((ch, idx) => {
    ctx.fillText(ch, 96, startY + idx * stepY);
  });

  if (opts.sub) {
    ctx.fillStyle = opts.accent;
    ctx.font = '700 18px "Segoe UI", sans-serif';
    ctx.fillText(opts.sub, 96, 466);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Backlit AURA CLUB poster lightbox texture for the glass transit shelter */
function createTransitAdLightboxTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(384, 576);
  const bg = ctx.createLinearGradient(0, 0, 0, 576);
  bg.addColorStop(0, '#0d111a');
  bg.addColorStop(0.5, '#192130');
  bg.addColorStop(1, '#0b0e15');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 384, 576);

  // Subtle architectural champagne-gold geometric ring motif
  ctx.strokeStyle = 'rgba(224, 186, 126, 0.72)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(192, 240, 108, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(224, 186, 126, 0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(192, 240, 126, 0, Math.PI * 2);
  ctx.stroke();

  // Warm ambient aura glow inside ring
  const glow = ctx.createRadialGradient(192, 240, 12, 192, 240, 106);
  glow.addColorStop(0, 'rgba(255, 210, 140, 0.36)');
  glow.addColorStop(1, 'rgba(255, 190, 110, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(192, 240, 106, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#d8b47c';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, 352, 544);

  ctx.fillStyle = '#fcf6ea';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 44px "Segoe UI", sans-serif';
  ctx.fillText('A U R A', 192, 224);
  ctx.fillStyle = '#e5be84';
  ctx.font = '600 18px "Segoe UI", sans-serif';
  ctx.fillText('24H PRIVATE ATELIER', 192, 268);

  ctx.fillStyle = '#d4dce8';
  ctx.font = '600 16px "Segoe UI", sans-serif';
  ctx.fillText('PERFORMANCE · ARCHITECTURAL FORM', 192, 460);
  ctx.fillStyle = '#e5be84';
  ctx.font = '700 15px "Segoe UI", sans-serif';
  ctx.fillText('CORNER OF ONE AURA PLAZA →', 192, 504);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Framed contemporary art canvas texture for NOIR GALLERY interior */
function createGalleryArtworkTexture(variant: 0 | 1 | 2): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 320);
  ctx.fillStyle = variant === 1 ? '#141720' : '#ebe4d6';
  ctx.fillRect(0, 0, 256, 320);

  if (variant === 0) {
    ctx.fillStyle = '#181c26';
    ctx.fillRect(36, 44, 184, 130);
    ctx.fillStyle = '#cc9856';
    ctx.beginPath();
    ctx.arc(146, 176, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#12151d';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(40, 240);
    ctx.lineTo(216, 108);
    ctx.stroke();
  } else if (variant === 1) {
    const g = ctx.createLinearGradient(0, 40, 256, 280);
    g.addColorStop(0, '#e8be7a');
    g.addColorStop(0.5, '#c86a3a');
    g.addColorStop(1, '#263452');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(128, 160, 82, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f8f2e6';
    ctx.lineWidth = 4;
    ctx.strokeRect(48, 62, 160, 196);
  } else {
    ctx.fillStyle = '#253552';
    ctx.fillRect(38, 52, 86, 216);
    ctx.fillStyle = '#c49656';
    ctx.fillRect(134, 92, 84, 176);
    ctx.fillStyle = '#12151d';
    ctx.beginPath();
    ctx.arc(128, 128, 42, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** License plate canvas texture ("AURA-86") */
function createLicensePlateTexture(text: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 64);
  ctx.fillStyle = '#f2f4f8';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#18386d';
  ctx.fillRect(0, 0, 28, 64);
  ctx.strokeStyle = '#14171f';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);
  ctx.fillStyle = '#14171f';
  ctx.font = '800 34px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 142, 34);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// SCULPTED 3D LOFTED VEHICLES (HERO GT COUPE + 2 PHYSICS-DRIVEN AVENUE VEHICLES)
// ============================================================================

interface CarLoftSpec {
  length: number;
  halfWidth: number;
  frontAxleX: number;
  rearAxleX: number;
  wheelArchR: number;
  archLift: number;
  fenderFlare: number;
  // Control stations [u (0=rear .. 1=front), yBottom, yTop, planWidthFactor]
  stations: [number, number, number, number][];
}

/**
 * Generates a true 3D multi-station lofted automotive body shell with curved plan-view nose/tail taper,
 * outward muscular wheel-arch fender flares, semicircular wheel-arch cutouts, coke-bottle door undercut,
 * and crowned hood/decklid creases (eliminating flat 2D ExtrudeGeometry box sides!).
 */
function createLoftedCarBodyGeometry(spec: CarLoftSpec): THREE.BufferGeometry {
  const NX = 34;
  const xMin = -spec.length * 0.5;
  const xMax = spec.length * 0.5;

  const sampleProfile = (u: number): [number, number, number] => {
    const sts = spec.stations;
    if (u <= sts[0][0]) return [sts[0][1], sts[0][2], sts[0][3]];
    for (let k = 0; k < sts.length - 1; k++) {
      const a = sts[k];
      const b = sts[k + 1];
      if (u <= b[0]) {
        const t = (u - a[0]) / Math.max(1e-5, b[0] - a[0]);
        const s = t * t * (3 - 2 * t);
        return [
          a[1] + (b[1] - a[1]) * s,
          a[2] + (b[2] - a[2]) * s,
          a[3] + (b[3] - a[3]) * s
        ];
      }
    }
    const last = sts[sts.length - 1];
    return [last[1], last[2], last[3]];
  };

  const positions: number[] = [];
  const indices: number[] = [];
  const RING_VERTS = 16;

  for (let i = 0; i <= NX; i++) {
    const u = i / NX;
    const x = xMin + u * spec.length;
    const [yBotBase, yTopBase, wFactor] = sampleProfile(u);

    // Wheel-arch cutout lift & muscular fender blister flare around front & rear axles
    const df = (x - spec.frontAxleX) / spec.wheelArchR;
    const dr = (x - spec.rearAxleX) / spec.wheelArchR;
    const archF = df * df < 1.0 ? Math.sqrt(1.0 - df * df) : 0.0;
    const archR = dr * dr < 1.0 ? Math.sqrt(1.0 - dr * dr) : 0.0;
    const archFactor = Math.max(archF, archR);

    const blisterF = Math.exp(-Math.pow((x - spec.frontAxleX) / (spec.wheelArchR * 1.22), 2));
    const blisterR = Math.exp(-Math.pow((x - spec.rearAxleX) / (spec.wheelArchR * 1.28), 2));
    const doorWaistPinch =
      Math.exp(-Math.pow((x - (spec.frontAxleX + spec.rearAxleX) * 0.5) / 0.95, 2)) * 0.022;

    const w =
      spec.halfWidth * wFactor +
      spec.fenderFlare * Math.max(blisterF, blisterR * 1.12) -
      doorWaistPinch;

    const hSpan = Math.max(0.14, yTopBase - yBotBase);
    const yArchRim = Math.min(yTopBase - 0.06, yBotBase + archFactor * spec.archLift);
    const yLowerCrease = Math.max(yArchRim + 0.025, yBotBase + hSpan * 0.30);
    const yMidFlank = Math.max(yLowerCrease + 0.03, yBotBase + hSpan * 0.56);
    const yBelt = yTopBase - hSpan * 0.13;
    const yShoulder = yTopBase - hSpan * 0.035;
    const hoodCrown = 0.022 * Math.sin(u * Math.PI);

    // 16 clockwise cross-section points (top center -> +Z flank -> bottom center -> -Z flank)
    const ring: [number, number][] = [
      [yTopBase + hoodCrown, 0.0],
      [yTopBase + hoodCrown * 0.85, w * 0.38],
      [yShoulder, w * 0.84],
      [yBelt, w * 0.965],
      [yMidFlank, w * 1.0],
      [yLowerCrease, w * 0.945 + archFactor * 0.035],
      [yArchRim, w * 0.965],
      [yBotBase, w * 0.74],
      [yBotBase, 0.0],
      [yBotBase, -w * 0.74],
      [yArchRim, -w * 0.965],
      [yLowerCrease, -w * 0.945 - archFactor * 0.035],
      [yMidFlank, -w * 1.0],
      [yBelt, -w * 0.965],
      [yShoulder, -w * 0.84],
      [yTopBase + hoodCrown * 0.85, -w * 0.38]
    ];

    for (let j = 0; j < RING_VERTS; j++) {
      positions.push(x, ring[j][0], ring[j][1]);
    }
  }

  for (let i = 0; i < NX; i++) {
    const r0 = i * RING_VERTS;
    const r1 = (i + 1) * RING_VERTS;
    for (let j = 0; j < RING_VERTS; j++) {
      const jNext = (j + 1) % RING_VERTS;
      const a = r0 + j;
      const b = r1 + j;
      const c = r0 + jNext;
      const d = r1 + jNext;
      indices.push(a, c, b, b, c, d);
    }
  }

  // Seal rear (i = 0, outward -X) & front (i = NX, outward +X) end caps
  const [rBot0, rTop0] = sampleProfile(0);
  const rearCenterIdx = positions.length / 3;
  positions.push(xMin, (rBot0 + rTop0) * 0.5, 0);
  for (let j = 0; j < RING_VERTS; j++) {
    const jNext = (j + 1) % RING_VERTS;
    indices.push(rearCenterIdx, jNext, j);
  }

  const [fBotN, fTopN] = sampleProfile(1);
  const frontCenterIdx = positions.length / 3;
  positions.push(xMax, (fBotN + fTopN) * 0.5, 0);
  const lastRing = NX * RING_VERTS;
  for (let j = 0; j < RING_VERTS; j++) {
    const jNext = (j + 1) % RING_VERTS;
    indices.push(frontCenterIdx, lastRing + j, lastRing + jNext);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface CabinLoftSpec {
  // Control stations [x, yBase, yRoof, halfWBase, halfWRoof] from rear glass base to front windshield cowl
  stations: [number, number, number, number, number][];
}

/**
 * Generates a 3D tapered & inward-sloping ("tumblehome") automotive glass greenhouse canopy
 * with curved windshield plan-view wrap, sloped side windows, and crowned roof profile.
 */
function createLoftedCabinGeometry(spec: CabinLoftSpec): THREE.BufferGeometry {
  const NX = 22;
  const sts = spec.stations;
  const xMin = sts[0][0];
  const xMax = sts[sts.length - 1][0];

  const sampleCab = (x: number): [number, number, number, number] => {
    if (x <= sts[0][0]) return [sts[0][1], sts[0][2], sts[0][3], sts[0][4]];
    for (let k = 0; k < sts.length - 1; k++) {
      const a = sts[k];
      const b = sts[k + 1];
      if (x <= b[0]) {
        const t = (x - a[0]) / Math.max(1e-5, b[0] - a[0]);
        const s = t * t * (3 - 2 * t);
        return [
          a[1] + (b[1] - a[1]) * s,
          a[2] + (b[2] - a[2]) * s,
          a[3] + (b[3] - a[3]) * s,
          a[4] + (b[4] - a[4]) * s
        ];
      }
    }
    const last = sts[sts.length - 1];
    return [last[1], last[2], last[3], last[4]];
  };

  const RING_VERTS = 12;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= NX; i++) {
    const u = i / NX;
    const x = xMin + u * (xMax - xMin);
    const [yBase, yRoof, wBase, wRoof] = sampleCab(x);
    const h = Math.max(0.03, yRoof - yBase);
    const crown = 0.024 * Math.sin(u * Math.PI);

    const ring: [number, number][] = [
      [yRoof + crown, 0.0],
      [yRoof + crown * 0.65, wRoof * 0.55],
      [yRoof - h * 0.08, wRoof],
      [yBase + h * 0.52, (wBase + wRoof) * 0.52],
      [yBase + h * 0.08, wBase],
      [yBase, wBase * 0.85],
      [yBase, 0.0],
      [yBase, -wBase * 0.85],
      [yBase + h * 0.08, -wBase],
      [yBase + h * 0.52, -(wBase + wRoof) * 0.52],
      [yRoof - h * 0.08, -wRoof],
      [yRoof + crown * 0.65, -wRoof * 0.55]
    ];

    for (let j = 0; j < RING_VERTS; j++) {
      positions.push(x, ring[j][0], ring[j][1]);
    }
  }

  for (let i = 0; i < NX; i++) {
    const r0 = i * RING_VERTS;
    const r1 = (i + 1) * RING_VERTS;
    for (let j = 0; j < RING_VERTS; j++) {
      const jNext = (j + 1) % RING_VERTS;
      indices.push(r0 + j, r0 + jNext, r1 + j, r1 + j, r0 + jNext, r1 + jNext);
    }
  }

  const [yb0, yr0] = sampleCab(xMin);
  const rearIdx = positions.length / 3;
  positions.push(xMin, (yb0 + yr0) * 0.5, 0);
  for (let j = 0; j < RING_VERTS; j++) {
    indices.push(rearIdx, (j + 1) % RING_VERTS, j);
  }

  const [ybN, yrN] = sampleCab(xMax);
  const frontIdx = positions.length / 3;
  positions.push(xMax, (ybN + yrN) * 0.5, 0);
  const lastR = NX * RING_VERTS;
  for (let j = 0; j < RING_VERTS; j++) {
    indices.push(frontIdx, lastR + j, lastR + ((j + 1) % RING_VERTS));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Adds dark recessed 3D cylindrical wheel-house inner fender liners inside all 4 wheel arches */
function addRecessedWheelWells(
  parent: THREE.Object3D,
  frontAxleX: number,
  rearAxleX: number,
  archRadius: number,
  halfTrackZ: number,
  wellWidth: number,
  linerMat: THREE.Material
): void {
  const archShellGeo = new THREE.CylinderGeometry(
    archRadius,
    archRadius,
    wellWidth,
    18,
    1,
    false,
    0,
    Math.PI
  );
  // Rotate cylinder axis (+Y) to wheel axle (+Z) while keeping half-arch opening pointing DOWN (+Y arch top!)
  archShellGeo.rotateZ(Math.PI / 2);
  archShellGeo.rotateY(Math.PI / 2);

  const backPlateGeo = new THREE.CircleGeometry(archRadius * 0.98, 18, 0, Math.PI);

  for (const ax of [frontAxleX, rearAxleX]) {
    for (const side of [-1, 1]) {
      const liner = new THREE.Mesh(archShellGeo, linerMat);
      liner.position.set(ax, archRadius * 0.92, side * (halfTrackZ - wellWidth * 0.18));
      parent.add(liner);

      const innerWall = new THREE.Mesh(backPlateGeo, linerMat);
      innerWall.position.set(ax, archRadius * 0.92, side * (halfTrackZ - wellWidth * 0.62));
      if (side < 0) innerWall.rotation.y = Math.PI;
      parent.add(innerWall);
    }
  }
}

/** Adds twin matte-black windshield wiper arms & blades + aerodynamic roof shark-fin antenna */
function addAutomotiveWipersAndFin(
  parent: THREE.Object3D,
  cowlX: number,
  cowlY: number,
  finX: number,
  finY: number,
  wiperMat: THREE.Material,
  bodyMat: THREE.Material
): void {
  for (const zOff of [-0.26, 0.16]) {
    const wiperArm = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.014, 0.48), wiperMat);
    wiperArm.position.set(cowlX - 0.04, cowlY + 0.035, zOff);
    wiperArm.rotation.y = 0.16;
    wiperArm.rotation.z = 0.34;
    parent.add(wiperArm);
  }

  // Sculpted shark-fin roof antenna
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.09, 0);
  finShape.lineTo(0.09, 0);
  finShape.quadraticCurveTo(0.02, 0.055, -0.075, 0.068);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2
  });
  finGeo.translate(0, 0, -0.013);
  const finMesh = new THREE.Mesh(finGeo, bodyMat);
  finMesh.position.set(finX, finY - 0.005, 0);
  parent.add(finMesh);
}

/** Detailed multi-spoke concave alloy wheel with rounded tire shoulder, brake rotor & performance caliper */
function createDetailedWheel(
  radius: number,
  width: number,
  spokes: number,
  materials: MaterialLibrary,
  caliperMat?: THREE.Material
): THREE.Group {
  const wg = new THREE.Group();

  // Main tire tread belt + dual rounded tire sidewalls (realistic radial tire shoulder!)
  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, width * 0.76, 28),
    materials.rubberGrip
  );
  tire.rotation.x = Math.PI / 2;
  tire.castShadow = true;
  wg.add(tire);

  const sidewallGeo = new THREE.TorusGeometry(radius * 0.835, radius * 0.165, 12, 28);
  for (const sz of [-1, 1]) {
    const sw = new THREE.Mesh(sidewallGeo, materials.rubberGrip);
    sw.scale.set(1, 1, 0.42);
    sw.position.z = sz * (width * 0.34);
    wg.add(sw);
  }

  // Machined alloy outer & inner rim flanges
  const rimOuter = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.68, 0.019, 10, 28),
    materials.brushedTitanium
  );
  rimOuter.position.z = width * 0.43;
  wg.add(rimOuter);

  const rimBack = rimOuter.clone();
  rimBack.position.z = -width * 0.42;
  wg.add(rimBack);

  // Deep concave satin-obsidian wheel barrel
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.665, radius * 0.665, width * 0.82, 24),
    materials.obsidianSteel
  );
  barrel.rotation.x = Math.PI / 2;
  wg.add(barrel);

  // Brushed steel ventilated brake rotor + dark central rotor hat + 5 lug bolts
  const rotor = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.53, radius * 0.53, 0.028, 24),
    materials.chromePolished
  );
  rotor.rotation.x = Math.PI / 2;
  rotor.position.z = width * 0.14;
  wg.add(rotor);

  const rotorHat = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.25, radius * 0.25, 0.044, 16),
    materials.obsidianSteel
  );
  rotorHat.rotation.x = Math.PI / 2;
  rotorHat.position.z = width * 0.16;
  wg.add(rotorHat);

  // Performance multi-piston brake caliper
  const caliper = new THREE.Mesh(
    createBeveledBox(radius * 0.24, radius * 0.38, 0.062, 0.016, 0.006),
    caliperMat ?? materials.anodizedRed
  );
  caliper.position.set(radius * 0.36, radius * 0.09, width * 0.20);
  caliper.rotation.z = -0.18;
  wg.add(caliper);

  // Sculpted Y-spoke / twin-blade concave alloy spokes angling outward from recessed hub to rim lip
  const spokeLen = radius * 0.54;
  const spokeGeo = new THREE.BoxGeometry(spokeLen, 0.018, 0.022);
  const spokeCount = Math.max(6, spokes);
  for (let i = 0; i < spokeCount; i++) {
    const baseAng = (i / spokeCount) * Math.PI * 2;
    for (const fork of [-0.11, 0.11]) {
      const sp = new THREE.Mesh(spokeGeo, materials.brushedTitanium);
      const midR = radius * 0.41;
      const ang = baseAng + fork * 0.55;
      sp.position.set(Math.cos(ang) * midR, Math.sin(ang) * midR, width * 0.39);
      sp.rotation.z = baseAng + fork * 1.15;
      sp.rotation.y = -0.14 * Math.cos(baseAng);
      sp.rotation.x = 0.14 * Math.sin(baseAng);
      wg.add(sp);
    }
  }

  // Champagne-brass center-lock hub cap & 5 chrome wheel lug studs
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.14, radius * 0.165, 0.048, 16),
    materials.champagneBrass
  );
  hub.rotation.x = Math.PI / 2;
  hub.position.z = width * 0.405;
  wg.add(hub);

  const lugGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.022, 8);
  lugGeo.rotateX(Math.PI / 2);
  for (let k = 0; k < 5; k++) {
    const la = (k / 5) * Math.PI * 2;
    const lug = new THREE.Mesh(lugGeo, materials.chromePolished);
    lug.position.set(Math.cos(la) * radius * 0.105, Math.sin(la) * radius * 0.105, width * 0.425);
    wg.add(lug);
  }

  return wg;
}

/**
 * Hero Parked Satin-Obsidian & Champagne Widebody GT Sports Coupe (facing +X, wheel ground y = 0).
 * True 3D lofted widebody fastback bodywork: 4.62m long × 1.96m wide × 1.29m tall.
 */
function buildHeroGTCoupe(
  materials: MaterialLibrary,
  moodTargets: MoodEmissiveTarget[]
): {
  group: THREE.Group;
  frontGlowMat: THREE.MeshBasicMaterial;
  rearGlowMat: THREE.MeshBasicMaterial;
} {
  const g = new THREE.Group();

  const satinObsidianPaint = new THREE.MeshStandardMaterial({
    color: '#161b25',
    roughness: 0.22,
    metalness: 0.86
  });
  const glossBlackPillarMat = new THREE.MeshStandardMaterial({
    color: '#090b10',
    roughness: 0.08,
    metalness: 0.65
  });
  const carbonTrim = new THREE.MeshStandardMaterial({
    color: '#101319',
    roughness: 0.38,
    metalness: 0.48
  });
  const wheelWellLinerMat = new THREE.MeshStandardMaterial({
    color: '#08090d',
    roughness: 0.92,
    metalness: 0.08,
    side: THREE.DoubleSide
  });
  const cabinGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#131d2c',
    transparent: true,
    opacity: 0.58,
    roughness: 0.04,
    metalness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03
  });

  // 1) True 3D Multi-Station Lofted Widebody GT Fastback Body Shell with Wheel-Arch Cutouts!
  const bodyGeo = createLoftedCarBodyGeometry({
    length: 4.62,
    halfWidth: 0.92,
    frontAxleX: 1.39,
    rearAxleX: -1.36,
    wheelArchR: 0.395,
    archLift: 0.255,
    fenderFlare: 0.058,
    stations: [
      [0.0, 0.26, 0.67, 0.78], // Sculpted tapered rear tail
      [0.07, 0.22, 0.84, 0.94], // Rear haunch deck
      [0.20, 0.18, 0.88, 1.0], // Rear wheel-arch crest
      [0.44, 0.17, 0.85, 0.96], // Sculpted door waist
      [0.68, 0.17, 0.83, 0.99], // Front fender cowl
      [0.82, 0.17, 0.75, 0.98], // Front axle power hood
      [0.93, 0.18, 0.58, 0.89], // Sloping GT nose
      [1.0, 0.21, 0.44, 0.68] // Aerodynamic front nose cone
    ]
  });
  const mainBody = new THREE.Mesh(bodyGeo, satinObsidianPaint);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  g.add(mainBody);

  // Dark recessed 3D inner wheel-house liners inside all 4 wheel arches
  addRecessedWheelWells(g, 1.39, -1.36, 0.382, 0.88, 0.32, wheelWellLinerMat);

  // Front sculpted carbon aero grille mouth + vertical intake slats + side aero dive-planes
  const frontGrilleMouth = new THREE.Mesh(
    createBeveledBox(0.14, 0.17, 1.06, 0.03, 0.01),
    wheelWellLinerMat
  );
  frontGrilleMouth.position.set(2.26, 0.30, 0);
  g.add(frontGrilleMouth);

  for (let gz = -0.42; gz <= 0.43; gz += 0.14) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.016), carbonTrim);
    slat.position.set(2.31, 0.30, gz);
    g.add(slat);
  }
  for (const side of [-1, 1]) {
    const sideIntake = new THREE.Mesh(
      createBeveledBox(0.16, 0.13, 0.26, 0.02, 0.008),
      wheelWellLinerMat
    );
    sideIntake.position.set(2.19, 0.33, side * 0.66);
    sideIntake.rotation.y = -side * 0.22;
    g.add(sideIntake);

    // Carbon front bumper aero canard winglet
    const canard = makeHorizontalBevel(0.22, 0.016, 0.09, 0.02, 0.004, carbonTrim);
    canard.position.set(2.18, 0.29, side * 0.84);
    canard.rotation.z = -0.14;
    canard.rotation.y = -side * 0.26;
    g.add(canard);
  }

  // Hood twin carbon extractor vents + champagne rocker pinstripe blades
  for (const sz of [-0.34, 0.34]) {
    const hoodVent = new THREE.Mesh(
      createBeveledBox(0.46, 0.022, 0.13, 0.015, 0.005),
      carbonTrim
    );
    hoodVent.position.set(1.42, 0.775, sz);
    hoodVent.rotation.z = -0.11;
    g.add(hoodVent);
  }

  // Front carbon aero splitter + sculpted side rocker blades + 5-fin rear carbon diffuser + quad exhausts
  const frontSplitter = makeHorizontalBevel(0.36, 0.032, 1.78, 0.08, 0.008, carbonTrim);
  frontSplitter.position.set(2.18, 0.17, 0);
  g.add(frontSplitter);

  for (const side of [-1, 1]) {
    const sideSkirt = makeHorizontalBevel(1.78, 0.028, 0.11, 0.02, 0.006, carbonTrim);
    sideSkirt.position.set(0.02, 0.175, side * 0.91);
    g.add(sideSkirt);

    const brassTrim = new THREE.Mesh(
      createBeveledBox(1.72, 0.018, 0.022, 0.004, 0.002),
      materials.champagneBrass
    );
    brassTrim.position.set(0.02, 0.195, side * 0.955);
    g.add(brassTrim);
  }

  const rearDiffuser = makeHorizontalBevel(0.30, 0.17, 1.56, 0.05, 0.01, carbonTrim);
  rearDiffuser.position.set(-2.22, 0.23, 0);
  g.add(rearDiffuser);

  for (const fz of [-0.30, -0.15, 0.0, 0.15, 0.30]) {
    const fin = new THREE.Mesh(
      createBeveledBox(0.24, 0.15, 0.018, 0.005, 0.003),
      carbonTrim
    );
    fin.position.set(-2.28, 0.22, fz);
    g.add(fin);
  }

  const exhaustOuterGeo = new THREE.CylinderGeometry(0.046, 0.05, 0.16, 16);
  exhaustOuterGeo.rotateZ(Math.PI / 2);
  const exhaustInnerGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.165, 14);
  exhaustInnerGeo.rotateZ(Math.PI / 2);
  for (const ez of [-0.58, -0.45, 0.45, 0.58]) {
    const tip = new THREE.Mesh(exhaustOuterGeo, materials.chromePolished);
    tip.position.set(-2.31, 0.22, ez);
    g.add(tip);
    const core = new THREE.Mesh(exhaustInnerGeo, wheelWellLinerMat);
    core.position.set(-2.315, 0.22, ez);
    g.add(core);
  }

  // 2) Visible Interior Cockpit (sculpted leather sport seats with integrated headrests, center console, dash & steering wheel)
  for (const sz of [-0.35, 0.35]) {
    const seatBase = new THREE.Mesh(
      createBeveledBox(0.50, 0.11, 0.42, 0.04, 0.015),
      materials.stitchedLeather
    );
    seatBase.position.set(-0.20, 0.54, sz);
    g.add(seatBase);

    const seatBack = new THREE.Mesh(
      createBeveledBox(0.13, 0.58, 0.40, 0.04, 0.015),
      materials.stitchedLeather
    );
    seatBack.position.set(-0.44, 0.82, sz);
    seatBack.rotation.z = 0.26;
    g.add(seatBack);
  }
  const centerTunnel = new THREE.Mesh(
    createBeveledBox(0.95, 0.18, 0.18, 0.03, 0.01),
    materials.obsidianSteel
  );
  centerTunnel.position.set(0.05, 0.58, 0);
  g.add(centerTunnel);

  const dash = new THREE.Mesh(
    createBeveledBox(0.36, 0.22, 1.24, 0.03, 0.01),
    materials.obsidianSteel
  );
  dash.position.set(0.56, 0.77, 0);
  g.add(dash);

  const dashClusterMat = new THREE.MeshStandardMaterial({
    color: '#ffe5b8',
    emissive: new THREE.Color('#ffba66'),
    emissiveIntensity: 1.5,
    roughness: 0.2
  });
  moodTargets.push({ mat: dashClusterMat, midnight: 1.5, dusk: 1.1, morning: 0.25 });
  const dashGlow = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.085, 0.34), dashClusterMat);
  dashGlow.position.set(0.40, 0.85, 0.33);
  g.add(dashGlow);

  const steeringWheel = new THREE.Mesh(
    new THREE.TorusGeometry(0.135, 0.018, 8, 18),
    materials.stitchedLeather
  );
  steeringWheel.rotation.y = Math.PI / 2;
  steeringWheel.rotation.x = 0.22;
  steeringWheel.position.set(0.28, 0.83, 0.33);
  g.add(steeringWheel);

  // 3) True 3D Lofted Tumblehome Fastback Glass Canopy + Structural A/B/C Pillars + Panoramic Roof!
  const cabinGeo = createLoftedCabinGeometry({
    stations: [
      [-1.54, 0.83, 0.86, 0.54, 0.44], // Fastback rear glass tail
      [-1.12, 0.85, 1.13, 0.68, 0.53], // Rear C-pillar haunch
      [-0.68, 0.85, 1.26, 0.72, 0.56], // Rear roof header
      [-0.08, 0.84, 1.28, 0.74, 0.57], // Cabin apex
      [0.36, 0.83, 1.16, 0.73, 0.56], // Mid windshield rake
      [0.86, 0.80, 0.83, 0.66, 0.54] // Front cowl base
    ]
  });
  const cabinGlass = new THREE.Mesh(cabinGeo, cabinGlassMat);
  g.add(cabinGlass);

  // Sculpted body-color roof cant-rails framing a flush smoked-glass panoramic roof panel
  for (const side of [-1, 1]) {
    const cantRail = createTubeStrut(
      [
        [-1.38, 0.90, side * 0.52],
        [-0.70, 1.255, side * 0.55],
        [-0.06, 1.278, side * 0.56],
        [0.80, 0.83, side * 0.63]
      ],
      0.026,
      satinObsidianPaint,
      18,
      8
    );
    g.add(cantRail);

    // Gloss-black B-pillar divider & lower chrome/brass window belt moulding
    const bPillar = createTubeStrut(
      [
        [-0.36, 0.85, side * 0.72],
        [-0.38, 1.255, side * 0.555]
      ],
      0.022,
      glossBlackPillarMat,
      6,
      6
    );
    g.add(bPillar);

    const windowTrim = createTubeStrut(
      [
        [-1.36, 0.85, side * 0.58],
        [-0.36, 0.85, side * 0.74],
        [0.78, 0.82, side * 0.68]
      ],
      0.011,
      materials.champagneBrass,
      12,
      6
    );
    g.add(windowTrim);
  }

  // Windshield wipers + shark-fin roof antenna
  addAutomotiveWipersAndFin(g, 0.84, 0.81, -0.66, 1.28, glossBlackPillarMat, satinObsidianPaint);

  // Aerodynamic twin-stalk wing mirrors with amber LED turn-signal strip + flush brass door handles
  const mirrorSignalMat = new THREE.MeshStandardMaterial({
    color: '#ffd27d',
    emissive: new THREE.Color('#ffaa33'),
    emissiveIntensity: 1.4,
    roughness: 0.15
  });
  moodTargets.push({ mat: mirrorSignalMat, midnight: 1.4, dusk: 1.0, morning: 0.2 });

  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(
      createBeveledBox(0.09, 0.032, 0.13, 0.008, 0.003),
      carbonTrim
    );
    stalk.position.set(0.56, 0.87, side * 0.82);
    stalk.rotation.x = side * 0.22;
    g.add(stalk);

    const housing = new THREE.Mesh(
      createBeveledBox(0.15, 0.078, 0.16, 0.028, 0.012),
      satinObsidianPaint
    );
    housing.position.set(0.52, 0.91, side * 0.92);
    housing.rotation.y = -side * 0.16;
    g.add(housing);

    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.01, 0.12), mirrorSignalMat);
    ledStrip.position.set(0.56, 0.91, side * 0.93);
    ledStrip.rotation.y = -side * 0.16;
    g.add(ledStrip);

    const handle = new THREE.Mesh(
      createBeveledBox(0.19, 0.02, 0.022, 0.005, 0.002),
      materials.champagneBrass
    );
    handle.position.set(-0.24, 0.72, side * 0.915);
    g.add(handle);
  }

  // 4) Active Swan-Neck Carbon Rear Wing Spoiler
  const wingBlade = makeHorizontalBevel(0.24, 0.024, 1.48, 0.05, 0.008, carbonTrim);
  wingBlade.position.set(-2.06, 1.01, 0);
  wingBlade.rotation.z = 0.085;
  g.add(wingBlade);
  for (const wz of [-0.48, 0.48]) {
    const strut = new THREE.Mesh(
      createBeveledBox(0.11, 0.17, 0.024, 0.008, 0.003),
      glossBlackPillarMat
    );
    strut.position.set(-2.01, 0.91, wz);
    strut.rotation.z = -0.18;
    g.add(strut);
  }

  // 5) Multi-Optic Quad LED Matrix Projector Headlights in Dark Housings + Sculpted 3D LED Tail-Blade
  const drlMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: new THREE.Color('#e6f4ff'),
    emissiveIntensity: 2.9,
    roughness: 0.08,
    toneMapped: false
  });
  moodTargets.push({ mat: drlMat, midnight: 2.9, dusk: 2.2, morning: 0.65 });

  const projOpticGeo = new THREE.CylinderGeometry(0.026, 0.022, 0.05, 12);
  projOpticGeo.rotateZ(Math.PI / 2);

  for (const side of [-1, 1]) {
    const hlGroup = new THREE.Group();
    hlGroup.position.set(2.08, 0.55, side * 0.61);
    hlGroup.rotation.y = -side * 0.24;
    hlGroup.rotation.z = -0.18;

    const bucket = new THREE.Mesh(
      createBeveledBox(0.24, 0.082, 0.34, 0.024, 0.008),
      glossBlackPillarMat
    );
    hlGroup.add(bucket);

    // Twin internal crystalline LED matrix projectors
    for (const pz of [-0.075, 0.055]) {
      const optic = new THREE.Mesh(projOpticGeo, drlMat);
      optic.position.set(0.105, 0.004, pz);
      hlGroup.add(optic);
    }
    // Signature razor-thin L-blade DRL lightguide
    const drlBlade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.014, 0.30), drlMat);
    drlBlade.position.set(0.06, -0.026, 0.0);
    hlGroup.add(drlBlade);

    g.add(hlGroup);
  }

  const tailbarMat = new THREE.MeshStandardMaterial({
    color: '#ff4858',
    emissive: new THREE.Color('#ff1630'),
    emissiveIntensity: 2.6,
    roughness: 0.1,
    toneMapped: false
  });
  moodTargets.push({ mat: tailbarMat, midnight: 2.6, dusk: 2.0, morning: 0.52 });

  const tailChannel = new THREE.Mesh(
    createBeveledBox(0.08, 0.072, 1.48, 0.02, 0.006),
    glossBlackPillarMat
  );
  tailChannel.position.set(-2.24, 0.65, 0);
  g.add(tailChannel);

  const tailbar = new THREE.Mesh(
    createBeveledBox(0.055, 0.032, 1.44, 0.012, 0.004),
    tailbarMat
  );
  tailbar.position.set(-2.265, 0.655, 0);
  g.add(tailbar);

  for (const side of [-1, 1]) {
    const outerFinLight = new THREE.Mesh(
      createBeveledBox(0.12, 0.048, 0.18, 0.012, 0.004),
      tailbarMat
    );
    outerFinLight.position.set(-2.21, 0.65, side * 0.64);
    outerFinLight.rotation.y = side * 0.22;
    g.add(outerFinLight);
  }

  // License plate ("AURA-86") on front & rear
  const plateTex = createLicensePlateTexture('AURA-86');
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.35 });
  const plateGeo = new THREE.PlaneGeometry(0.45, 0.11);
  const rearPlate = new THREE.Mesh(plateGeo, plateMat);
  rearPlate.rotation.y = -Math.PI / 2;
  rearPlate.position.set(-2.285, 0.45, 0);
  g.add(rearPlate);

  const frontPlate = new THREE.Mesh(plateGeo, plateMat);
  frontPlate.rotation.y = Math.PI / 2;
  frontPlate.position.set(2.33, 0.32, 0);
  g.add(frontPlate);

  // 6) 4 Detailed 10-Spoke Y-Fork Concave Alloy Wheels with Red Performance Calipers
  const wheelR = 0.34;
  const wheelPositions: [number, number][] = [
    [1.39, 0.88],
    [1.39, -0.88],
    [-1.36, 0.88],
    [-1.36, -0.88]
  ];
  for (const [wx, wz] of wheelPositions) {
    const w = createDetailedWheel(wheelR, 0.27, 10, materials, materials.anodizedRed);
    w.position.set(wx, wheelR, wz);
    if (wz < 0) w.rotation.y = Math.PI;
    g.add(w);
  }

  // Subtle wet-road headlight & taillight projection washes
  const frontWashTex = createRadialGlowTexture('rgba(220,238,255,0.85)', 'rgba(155,204,255,0.28)');
  const frontGlowMat = new THREE.MeshBasicMaterial({
    map: frontWashTex,
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const frontWash = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.9), frontGlowMat);
  frontWash.rotation.x = -Math.PI / 2;
  frontWash.position.set(3.55, 0.015, 0);
  frontWash.renderOrder = 3;
  g.add(frontWash);

  const rearWashTex = createRadialGlowTexture('rgba(255,54,78,0.82)', 'rgba(255,22,48,0.24)');
  const rearGlowMat = new THREE.MeshBasicMaterial({
    map: rearWashTex,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const rearWash = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.95), rearGlowMat);
  rearWash.rotation.x = -Math.PI / 2;
  rearWash.position.set(-3.15, 0.015, 0);
  rearWash.renderOrder = 3;
  g.add(rearWash);

  enableShadows(g, true, true);
  return { group: g, frontGlowMat, rearGlowMat };
}

interface PhysicsTrafficVehicle {
  root: THREE.Group;
  chassisGroup: THREE.Group; // Pitches forward on braking & squats back on acceleration!
  wheels: THREE.Object3D[];
  wheelRadius: number;
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightGlowMat: THREE.MeshBasicMaterial;
  taillightGlowMat: THREE.MeshBasicMaterial;
  pos: number;
  velocity: number;
  accel: number;
  pitch: number;
  pitchVel: number;
}

/**
 * Builds either a Pearl-Platinum Executive Luxury Sedan (South Ave) or a Midnight-Slate
 * Urban Electric Crossover SUV/Taxi (East Ave) using true 3D lofted bodywork & tumblehome cabins.
 * Separates sprung `chassisGroup` from unsprung `wheels` so braking visibly pitches the nose!
 */
function buildPhysicsTrafficVehicle(
  variant: 'sedan' | 'ev_suv',
  materials: MaterialLibrary,
  moodTargets: MoodEmissiveTarget[]
): PhysicsTrafficVehicle {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const isSuv = variant === 'ev_suv';
  const wheelRadius = isSuv ? 0.355 : 0.335;
  const axleX = isSuv ? 1.41 : 1.48;

  // High-contrast Pearl-Champagne Silver on Executive Sedan & Deep Midnight Slate-Emerald on EV SUV!
  const paintMat = new THREE.MeshStandardMaterial({
    color: isSuv ? '#1d2f42' : '#c0c8d4',
    roughness: isSuv ? 0.20 : 0.17,
    metalness: isSuv ? 0.85 : 0.88
  });
  const glossBlackMat = new THREE.MeshStandardMaterial({
    color: '#0b0d13',
    roughness: 0.08,
    metalness: 0.62
  });
  const claddingMat = new THREE.MeshStandardMaterial({
    color: '#13161e',
    roughness: 0.48,
    metalness: 0.35
  });
  const linerMat = new THREE.MeshStandardMaterial({
    color: '#08090c',
    roughness: 0.92,
    metalness: 0.06,
    side: THREE.DoubleSide
  });
  const accentMat = isSuv ? materials.champagneBrass : materials.chromePolished;
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#0f1824',
    transparent: true,
    opacity: 0.76,
    roughness: 0.05,
    metalness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04
  });

  // 1) True 3D Multi-Station Lofted Automotive Body Shell with Wheel-Arch Cutouts!
  const bodyGeo = createLoftedCarBodyGeometry(
    isSuv
      ? {
          length: 4.60,
          halfWidth: 0.90,
          frontAxleX: axleX,
          rearAxleX: -axleX,
          wheelArchR: 0.42,
          archLift: 0.27,
          fenderFlare: 0.042,
          stations: [
            [0.0, 0.28, 0.88, 0.82],
            [0.08, 0.25, 0.99, 0.95],
            [0.22, 0.23, 1.00, 1.0],
            [0.50, 0.22, 0.98, 0.975],
            [0.74, 0.22, 0.95, 1.0],
            [0.88, 0.23, 0.85, 0.94],
            [1.0, 0.26, 0.64, 0.74]
          ]
        }
      : {
          length: 4.82,
          halfWidth: 0.89,
          frontAxleX: axleX,
          rearAxleX: -axleX,
          wheelArchR: 0.395,
          archLift: 0.245,
          fenderFlare: 0.038,
          stations: [
            [0.0, 0.24, 0.72, 0.79],
            [0.09, 0.21, 0.87, 0.95],
            [0.22, 0.19, 0.89, 1.0],
            [0.50, 0.18, 0.86, 0.97],
            [0.73, 0.18, 0.84, 0.995],
            [0.88, 0.19, 0.72, 0.93],
            [1.0, 0.22, 0.50, 0.72]
          ]
        }
  );
  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  chassisGroup.add(bodyMesh);

  addRecessedWheelWells(chassisGroup, axleX, -axleX, wheelRadius + 0.048, 0.85, 0.30, linerMat);

  // Lower rocker trim & front architectural grille / EV skid plate
  for (const side of [-1, 1]) {
    const rocker = makeHorizontalBevel(1.94, 0.032, 0.09, 0.015, 0.005, claddingMat);
    rocker.position.set(0, isSuv ? 0.23 : 0.19, side * 0.87);
    chassisGroup.add(rocker);

    const rockerTrim = new THREE.Mesh(
      createBeveledBox(1.86, 0.016, 0.018, 0.004, 0.002),
      accentMat
    );
    rockerTrim.position.set(0, isSuv ? 0.25 : 0.21, side * 0.905);
    chassisGroup.add(rockerTrim);
  }

  if (isSuv) {
    // EV SUV satin-titanium front & rear skid-plate diffusers
    const frontSkid = makeHorizontalBevel(0.24, 0.08, 1.18, 0.04, 0.008, materials.brushedTitanium);
    frontSkid.position.set(2.24, 0.28, 0);
    chassisGroup.add(frontSkid);

    const rearSkid = makeHorizontalBevel(0.22, 0.10, 1.24, 0.04, 0.008, materials.brushedTitanium);
    rearSkid.position.set(-2.24, 0.29, 0);
    chassisGroup.add(rearSkid);
  } else {
    // Executive Luxury Sedan sculpted obsidian grille + horizontal chrome louver bars
    const grilleFrame = new THREE.Mesh(
      createBeveledBox(0.12, 0.24, 0.98, 0.03, 0.01),
      accentMat
    );
    grilleFrame.position.set(2.36, 0.43, 0);
    chassisGroup.add(grilleFrame);

    const grilleCore = new THREE.Mesh(
      createBeveledBox(0.13, 0.21, 0.92, 0.025, 0.008),
      glossBlackMat
    );
    grilleCore.position.set(2.365, 0.43, 0);
    chassisGroup.add(grilleCore);

    for (const gy of [0.37, 0.43, 0.49]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.012, 0.88), accentMat);
      bar.position.set(2.42, gy, 0);
      chassisGroup.add(bar);
    }

    // Dual flush chrome exhaust finishers on rear bumper
    for (const ez of [-0.52, 0.52]) {
      const exh = new THREE.Mesh(
        createBeveledBox(0.10, 0.055, 0.18, 0.015, 0.005),
        materials.chromePolished
      );
      exh.position.set(-2.37, 0.24, ez);
      chassisGroup.add(exh);
    }
  }

  // 2) True 3D Lofted Tumblehome Cabin Greenhouse + Gloss-Black Pillars + Panoramic Sunroof
  const cabGeo = createLoftedCabinGeometry(
    isSuv
      ? {
          stations: [
            [-2.02, 0.96, 1.00, 0.68, 0.56],
            [-1.72, 0.98, 1.54, 0.75, 0.59],
            [-0.65, 0.98, 1.58, 0.78, 0.61],
            [0.36, 0.96, 1.56, 0.77, 0.60],
            [1.14, 0.93, 0.96, 0.70, 0.57]
          ]
        }
      : {
          stations: [
            [-1.78, 0.85, 0.88, 0.62, 0.50],
            [-1.12, 0.87, 1.35, 0.73, 0.56],
            [-0.24, 0.87, 1.39, 0.75, 0.58],
            [0.36, 0.85, 1.34, 0.74, 0.57],
            [1.12, 0.82, 0.85, 0.68, 0.55]
          ]
        }
  );
  const cabMesh = new THREE.Mesh(cabGeo, glassMat);
  chassisGroup.add(cabMesh);

  // Body-color roof cant-rails, gloss-black B/C pillars, panoramic glass insert & roof rails
  const roofH = isSuv ? 1.59 : 1.40;
  for (const side of [-1, 1]) {
    const cantPts: [number, number, number][] = isSuv
      ? [
          [-1.82, 1.02, side * 0.64],
          [-1.68, 1.55, side * 0.58],
          [0.36, 1.565, side * 0.59],
          [1.08, 0.95, side * 0.66]
        ]
      : [
          [-1.68, 0.89, side * 0.58],
          [-1.06, 1.36, side * 0.55],
          [0.34, 1.35, side * 0.56],
          [1.06, 0.84, side * 0.64]
        ];
    const cantRail = createTubeStrut(cantPts, 0.028, paintMat, 18, 8);
    chassisGroup.add(cantRail);

    // Gloss-black B-pillar (and C-pillar divider on SUV)
    const bPillar = createTubeStrut(
      [
        [-0.12, isSuv ? 0.98 : 0.87, side * 0.75],
        [-0.14, roofH - 0.03, side * 0.58]
      ],
      0.024,
      glossBlackMat,
      6,
      6
    );
    chassisGroup.add(bPillar);

    if (isSuv) {
      const cPillar = createTubeStrut(
        [
          [-1.06, 0.98, side * 0.74],
          [-1.08, roofH - 0.035, side * 0.58]
        ],
        0.024,
        glossBlackMat,
        6,
        6
      );
      chassisGroup.add(cPillar);

      // Brushed champagne/titanium SUV roof rail
      const roofRail = makeHorizontalBevel(1.76, 0.026, 0.034, 0.008, 0.003, materials.brushedTitanium);
      roofRail.position.set(-0.62, roofH + 0.022, side * 0.54);
      chassisGroup.add(roofRail);
    }

    // Metallic window beltline moulding + 4 flush front & rear door handles + two-tone wing mirrors
    const belt = new THREE.Mesh(
      createBeveledBox(isSuv ? 2.95 : 2.75, 0.02, 0.022, 0.005, 0.002),
      accentMat
    );
    belt.position.set(-0.36, isSuv ? 0.97 : 0.86, side * 0.77);
    chassisGroup.add(belt);

    for (const hx of [0.22, -0.68]) {
      const handle = new THREE.Mesh(
        createBeveledBox(0.17, 0.02, 0.022, 0.005, 0.002),
        accentMat
      );
      handle.position.set(hx, isSuv ? 0.84 : 0.74, side * 0.885);
      chassisGroup.add(handle);
    }

    const mirrorStalk = new THREE.Mesh(
      createBeveledBox(0.07, 0.03, 0.11, 0.008, 0.003),
      glossBlackMat
    );
    mirrorStalk.position.set(0.76, isSuv ? 0.99 : 0.88, side * 0.80);
    chassisGroup.add(mirrorStalk);

    const mirrorCap = new THREE.Mesh(
      createBeveledBox(0.14, 0.082, 0.15, 0.028, 0.01),
      paintMat
    );
    mirrorCap.position.set(0.73, isSuv ? 1.02 : 0.91, side * 0.89);
    mirrorCap.rotation.y = -side * 0.14;
    chassisGroup.add(mirrorCap);
  }

  addAutomotiveWipersAndFin(
    chassisGroup,
    1.10,
    isSuv ? 0.94 : 0.83,
    isSuv ? -1.48 : -0.96,
    roofH + 0.01,
    glossBlackMat,
    glossBlackMat
  );

  // EV Taxi illuminated aerodynamic rooftop sign pod on sleek twin struts for East Ave EV SUV
  if (isSuv) {
    const taxiSignTex = materials.createSignTexture('EV · CAB', '', {
      w: 256,
      h: 96,
      bg: '#141924',
      fg: '#ffdf9e',
      accent: '#f0bc68'
    });
    const taxiSignMat = new THREE.MeshStandardMaterial({
      map: taxiSignTex,
      emissiveMap: taxiSignTex,
      emissive: new THREE.Color('#ffd386'),
      emissiveIntensity: 1.85,
      roughness: 0.18,
      toneMapped: false
    });
    moodTargets.push({ mat: taxiSignMat, midnight: 1.9, dusk: 1.45, morning: 0.35 });

    const taxiMount = makeHorizontalBevel(0.32, 0.024, 0.62, 0.03, 0.006, glossBlackMat);
    taxiMount.position.set(-0.18, roofH + 0.02, 0);
    chassisGroup.add(taxiMount);

    const taxiPod = new THREE.Mesh(
      createBeveledBox(0.24, 0.115, 0.54, 0.035, 0.01),
      taxiSignMat
    );
    taxiPod.position.set(-0.18, roofH + 0.088, 0);
    chassisGroup.add(taxiPod);
  }

  // 3) Multi-Optic Projector LED Matrix Headlamps (+ Full-Width EV Horizon Lightbar on SUV)
  const headMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: new THREE.Color('#e6f4ff'),
    emissiveIntensity: 2.9,
    roughness: 0.08,
    toneMapped: false
  });
  moodTargets.push({ mat: headMat, midnight: 2.9, dusk: 2.2, morning: 0.65 });

  const projGeo = new THREE.CylinderGeometry(0.024, 0.02, 0.045, 12);
  projGeo.rotateZ(Math.PI / 2);

  for (const side of [-1, 1]) {
    const hlG = new THREE.Group();
    hlG.position.set(isSuv ? 2.18 : 2.28, isSuv ? 0.68 : 0.55, side * 0.59);
    hlG.rotation.y = -side * 0.22;
    hlG.rotation.z = -0.10;

    const bucket = new THREE.Mesh(
      createBeveledBox(0.18, 0.086, 0.32, 0.022, 0.006),
      glossBlackMat
    );
    hlG.add(bucket);

    for (const pz of [-0.065, 0.055]) {
      const optic = new THREE.Mesh(projGeo, headMat);
      optic.position.set(0.075, 0.005, pz);
      hlG.add(optic);
    }
    const drlStrip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.014, 0.28), headMat);
    drlStrip.position.set(0.05, 0.032, 0);
    hlG.add(drlStrip);

    chassisGroup.add(hlG);
  }

  if (isSuv) {
    // Signature modern EV full-width horizon LED DRL bar connecting front headlamps
    const evFrontBar = new THREE.Mesh(
      createBeveledBox(0.05, 0.018, 1.02, 0.006, 0.003),
      headMat
    );
    evFrontBar.position.set(2.28, 0.70, 0);
    chassisGroup.add(evFrontBar);
  }

  // 4) Dynamic 3D Sculpted Rear Red Brake Light Bar + License Plates
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: '#ff4254',
    emissive: new THREE.Color('#ff142c'),
    emissiveIntensity: 1.5,
    roughness: 0.1,
    toneMapped: false
  });

  const rearX = isSuv ? -2.26 : -2.36;
  const rearY = isSuv ? 0.76 : 0.65;
  const rearHousing = new THREE.Mesh(
    createBeveledBox(0.08, 0.076, 1.44, 0.02, 0.006),
    glossBlackMat
  );
  rearHousing.position.set(rearX + 0.02, rearY, 0);
  chassisGroup.add(rearHousing);

  const rearBar = new THREE.Mesh(
    createBeveledBox(0.055, 0.038, 1.40, 0.012, 0.004),
    brakeLightMat
  );
  rearBar.position.set(rearX, rearY, 0);
  chassisGroup.add(rearBar);

  for (const side of [-1, 1]) {
    const cornerBrake = new THREE.Mesh(
      createBeveledBox(0.14, 0.058, 0.18, 0.014, 0.004),
      brakeLightMat
    );
    cornerBrake.position.set(rearX + 0.05, rearY, side * 0.62);
    cornerBrake.rotation.y = side * 0.24;
    chassisGroup.add(cornerBrake);
  }

  const plateCode = isSuv ? 'EV-408' : 'AURA-01';
  const plateTex = createLicensePlateTexture(plateCode);
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.35 });
  const plateGeo = new THREE.PlaneGeometry(0.44, 0.105);
  const rPlate = new THREE.Mesh(plateGeo, plateMat);
  rPlate.rotation.y = -Math.PI / 2;
  rPlate.position.set(rearX - 0.032, isSuv ? 0.56 : 0.46, 0);
  chassisGroup.add(rPlate);

  const fPlate = new THREE.Mesh(plateGeo, plateMat);
  fPlate.rotation.y = Math.PI / 2;
  fPlate.position.set(isSuv ? 2.305 : 2.415, 0.31, 0);
  chassisGroup.add(fPlate);

  // 5) Unsprung Rotating Multi-Spoke Concave Alloy Wheels
  const wheels: THREE.Object3D[] = [];
  for (const wx of [axleX, -axleX]) {
    for (const wz of [0.85, -0.85]) {
      const w = createDetailedWheel(
        wheelRadius,
        0.245,
        isSuv ? 8 : 10,
        materials,
        materials.champagneBrass
      );
      w.position.set(wx, wheelRadius, wz);
      if (wz < 0) w.rotation.y = Math.PI;
      root.add(w);
      wheels.push(w);
    }
  }

  // Headlight & brake-light wet-asphalt projection washes
  const frontTex = createRadialGlowTexture('rgba(225,242,255,0.88)', 'rgba(150,204,255,0.28)');
  const headlightGlowMat = new THREE.MeshBasicMaterial({
    map: frontTex,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const frontPool = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.2), headlightGlowMat);
  frontPool.rotation.x = -Math.PI / 2;
  frontPool.position.set(4.15, 0.018, 0);
  frontPool.renderOrder = 3;
  root.add(frontPool);

  const rearTex = createRadialGlowTexture('rgba(255,48,68,0.88)', 'rgba(255,20,42,0.28)');
  const taillightGlowMat = new THREE.MeshBasicMaterial({
    map: rearTex,
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const rearPool = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.0), taillightGlowMat);
  rearPool.rotation.x = -Math.PI / 2;
  rearPool.position.set(-3.45, 0.018, 0);
  rearPool.renderOrder = 3;
  root.add(rearPool);

  enableShadows(root, true, true);
  return {
    root,
    chassisGroup,
    wheels,
    wheelRadius,
    brakeLightMat,
    headlightGlowMat,
    taillightGlowMat,
    pos: 0,
    velocity: 0,
    accel: 0,
    pitch: 0,
    pitchVel: 0
  };
}

// ============================================================================
// HUMAN-SCALE STREETSCAPE & MICRO-PROP BUILDERS
// ============================================================================

/** Sculpted architectural urban streetlamp with feathered volumetric mist cone */
function buildArchitecturalStreetlamp(
  materials: MaterialLibrary,
  mistConeMat: THREE.Material,
  groundWashMat: THREE.MeshBasicMaterial,
  lensMat: THREE.MeshStandardMaterial
): THREE.Group {
  const g = new THREE.Group();

  // Cast-iron fluted base pedestal
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.145, 0.56, 14),
    materials.obsidianSteel
  );
  plinth.position.y = 0.28;
  g.add(plinth);

  const brassCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.105, 0.115, 0.05, 14),
    materials.champagneBrass
  );
  brassCollar.position.y = 0.58;
  g.add(brassCollar);

  // Tapered main architectural mast (5.4m tall — true city scale vs 4.4m podium!)
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.082, 4.9, 14),
    materials.obsidianSteel
  );
  mast.position.y = 3.03;
  g.add(mast);

  // Curved primary luminaire cantilever arm extending toward road (+Z local)
  const mainArm = createTubeStrut(
    [
      [0, 5.15, 0],
      [0, 5.46, 0.35],
      [0, 5.56, 1.05],
      [0, 5.48, 1.56]
    ],
    0.036,
    materials.obsidianSteel,
    18,
    10
  );
  g.add(mainArm);

  // Sculpted luminaire hood + warm LED optic
  const hood = makeHorizontalBevel(0.32, 0.095, 0.56, 0.05, 0.014, materials.obsidianSteel);
  hood.position.set(0, 5.47, 1.62);
  g.add(hood);

  const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.44), lensMat);
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, 5.415, 1.62);
  g.add(lens);

  // Secondary pedestrian-scale sidewalk luminaire arm at y = 3.65m (-Z local)
  const pedArm = createTubeStrut(
    [
      [0, 3.5, 0],
      [0, 3.68, -0.32],
      [0, 3.65, -0.66]
    ],
    0.024,
    materials.obsidianSteel,
    12,
    8
  );
  g.add(pedArm);

  const pedHead = makeHorizontalBevel(0.2, 0.065, 0.32, 0.03, 0.008, materials.obsidianSteel);
  pedHead.position.set(0, 3.64, -0.7);
  g.add(pedHead);

  const pedLens = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.24), lensMat);
  pedLens.rotation.x = Math.PI / 2;
  pedLens.position.set(0, 3.602, -0.7);
  g.add(pedLens);

  enableShadows(g, true, true);

  // Feathered volumetric mist cone (no castShadow, silky gradient falloff!)
  const coneH = 5.4;
  const coneGeo = new THREE.CylinderGeometry(0.18, 2.35, coneH, 24, 1, true);
  const mistCone = new THREE.Mesh(coneGeo, mistConeMat);
  mistCone.position.set(0, 5.41 - coneH / 2, 1.62);
  mistCone.castShadow = false;
  mistCone.receiveShadow = false;
  mistCone.renderOrder = 4;
  g.add(mistCone);

  // Soft radial warm ground light wash
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), groundWashMat);
  wash.rotation.x = -Math.PI / 2;
  wash.position.set(0, -0.102, 1.62);
  wash.renderOrder = 3;
  g.add(wash);

  return g;
}

/** Dual stainless steel urban recycling/trash bin */
function createDualTrashBin(materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    createBeveledBox(0.84, 0.96, 0.44, 0.04, 0.014),
    materials.obsidianSteel
  );
  body.position.y = 0.48;
  g.add(body);

  const lid = makeHorizontalBevel(0.88, 0.06, 0.48, 0.04, 0.01, materials.brushedTitanium);
  lid.position.y = 0.98;
  g.add(lid);

  for (const [bx, mat] of [
    [-0.2, materials.ledEmerald],
    [0.2, materials.champagneBrass]
  ] as const) {
    const slot = new THREE.Mesh(
      createBeveledBox(0.28, 0.14, 0.03, 0.015, 0.004),
      materials.matteBlackMetal
    );
    slot.position.set(bx, 0.78, 0.215);
    g.add(slot);

    const badge = new THREE.Mesh(
      createBeveledBox(0.24, 0.032, 0.02, 0.006, 0.002),
      mat
    );
    badge.position.set(bx, 0.64, 0.22);
    g.add(badge);
  }
  enableShadows(g, true, true);
  return g;
}

/** Sculpted cast-iron urban red fire hydrant */
function createFireHydrant(materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  const redMat = materials.anodizedRed;

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.08, 14), redMat);
  base.position.y = 0.04;
  g.add(base);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.12, 0.56, 14), redMat);
  barrel.position.y = 0.36;
  g.add(barrel);

  const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 14), redMat);
  flange.position.y = 0.64;
  g.add(flange);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), redMat);
  dome.position.y = 0.66;
  g.add(dome);

  const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.07, 6), materials.brushedTitanium);
  nut.position.y = 0.79;
  g.add(nut);

  // Dual side hose nozzles + front steamer cap
  const sideNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.32, 12), materials.brushedTitanium);
  sideNozzle.rotation.z = Math.PI / 2;
  sideNozzle.position.y = 0.5;
  g.add(sideNozzle);

  const frontNozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 12), materials.brushedTitanium);
  frontNozzle.rotation.x = Math.PI / 2;
  frontNozzle.position.set(0, 0.44, 0.11);
  g.add(frontNozzle);

  enableShadows(g, true, true);
  return g;
}

/** Detailed tubular commuter E-Bike for the 3-bike dock */
function createUrbanEBike(materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  const wheelGeo = new THREE.TorusGeometry(0.31, 0.032, 8, 20);
  for (const wx of [-0.52, 0.52]) {
    const tire = new THREE.Mesh(wheelGeo, materials.rubberGrip);
    tire.position.set(wx, 0.34, 0);
    g.add(tire);
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.06, 10),
      materials.brushedTitanium
    );
    hub.rotation.x = Math.PI / 2;
    hub.position.set(wx, 0.34, 0);
    g.add(hub);
  }

  // Sculpted tubular step-through frame
  const framePts: [number, number, number][][] = [
    [
      [-0.52, 0.34, 0],
      [-0.12, 0.72, 0],
      [0.36, 0.76, 0],
      [0.52, 0.34, 0]
    ],
    [
      [-0.52, 0.34, 0],
      [-0.04, 0.36, 0],
      [0.34, 0.74, 0]
    ],
    [
      [-0.04, 0.36, 0],
      [-0.16, 0.88, 0]
    ],
    [
      [0.36, 0.76, 0],
      [0.32, 0.98, 0]
    ]
  ];
  for (const pts of framePts) {
    g.add(createTubeStrut(pts, 0.022, materials.brushedTitanium, 10, 8));
  }

  // Handlebars + saddle + battery pack
  const bar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 0.52, 8),
    materials.obsidianSteel
  );
  bar.rotation.x = Math.PI / 2;
  bar.position.set(0.32, 0.98, 0);
  g.add(bar);

  const saddle = new THREE.Mesh(
    createBeveledBox(0.24, 0.06, 0.14, 0.025, 0.008),
    materials.stitchedLeather
  );
  saddle.position.set(-0.18, 0.91, 0);
  g.add(saddle);

  const battery = new THREE.Mesh(
    createBeveledBox(0.34, 0.085, 0.085, 0.018, 0.006),
    materials.obsidianSteel
  );
  battery.position.set(0.14, 0.54, 0);
  battery.rotation.z = 0.74;
  g.add(battery);

  enableShadows(g, true, true);
  return g;
}

/** Sidewalk Café Table + 2 Human-Scale Chairs (0.45m seat) + Optional Octagonal Patio Umbrella */
function createCafeBistroSet(
  materials: MaterialLibrary,
  withUmbrella: boolean,
  moodTargets: MoodEmissiveTarget[]
): THREE.Group {
  const g = new THREE.Group();

  // Pedestal marble bistro table (0.74m tall — exact 1:1 human scale!)
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.24, 0.035, 16),
    materials.obsidianSteel
  );
  base.position.y = 0.018;
  g.add(base);

  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.038, 0.7, 12),
    materials.obsidianSteel
  );
  stem.position.y = 0.37;
  g.add(stem);

  const top = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 0.032, 24),
    materials.darkMarble
  );
  top.position.y = 0.73;
  g.add(top);

  const brassRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.009, 8, 24),
    materials.champagneBrass
  );
  brassRim.rotation.x = Math.PI / 2;
  brassRim.position.y = 0.73;
  g.add(brassRim);

  // Warm glowing tabletop glass lantern
  const lanternMat = new THREE.MeshStandardMaterial({
    color: '#fff2d8',
    emissive: new THREE.Color('#ffb860'),
    emissiveIntensity: 2.2,
    roughness: 0.2,
    toneMapped: false
  });
  moodTargets.push({ mat: lanternMat, midnight: 2.2, dusk: 1.7, morning: 0.2 });
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.14, 12), lanternMat);
  lantern.position.set(0.08, 0.81, 0.04);
  g.add(lantern);

  // 2 Human-Scale Café Chairs (exact 0.45m seat height!)
  for (const side of [-1, 1]) {
    const cg = new THREE.Group();
    cg.position.set(side * 0.64, 0, 0);
    cg.rotation.y = side > 0 ? Math.PI : 0;

    // 4 slim steel legs
    for (const lx of [-0.16, 0.16]) {
      for (const lz of [-0.16, 0.16]) {
        const leg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.012, 0.01, 0.44, 8),
          materials.obsidianSteel
        );
        leg.position.set(lx, 0.22, lz);
        cg.add(leg);
      }
    }
    // Contoured walnut/leather seat at exact y = 0.45m
    const seat = makeHorizontalBevel(0.4, 0.036, 0.4, 0.06, 0.008, materials.smokedWalnut);
    seat.position.y = 0.45;
    cg.add(seat);

    // Curved backrest posts & rail
    for (const lz of [-0.15, 0.15]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 0.4, 8),
        materials.obsidianSteel
      );
      post.position.set(-0.18, 0.64, lz);
      post.rotation.z = 0.1;
      cg.add(post);
    }
    const backPad = new THREE.Mesh(
      createBeveledBox(0.036, 0.16, 0.36, 0.015, 0.006),
      materials.smokedWalnut
    );
    backPad.position.set(-0.2, 0.78, 0);
    backPad.rotation.z = 0.1;
    cg.add(backPad);

    g.add(cg);
  }

  // Optional crisp architectural octagonal patio umbrella (2.38m canopy height)
  if (withUmbrella) {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.025, 2.42, 10),
      materials.obsidianSteel
    );
    pole.position.y = 1.21;
    g.add(pole);

    const fabricMat = SHARED_UMBRELLA_FABRIC_MAT;
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(1.18, 0.34, 8, 1, true),
      fabricMat
    );
    canopy.position.y = 2.34;
    g.add(canopy);

    const valance = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.18, 0.12, 8, 1, true),
      fabricMat
    );
    valance.position.y = 2.11;
    g.add(valance);

    const finial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.045, 0.08, 8),
      materials.champagneBrass
    );
    finial.position.y = 2.54;
    g.add(finial);
  }

  enableShadows(g, true, true);
  return g;
}

const SHARED_UMBRELLA_FABRIC_MAT = new THREE.MeshStandardMaterial({
  color: '#2c2927',
  roughness: 0.84,
  metalness: 0.04,
  side: THREE.DoubleSide
});

const SHARED_STREET_BARK_MAT = new THREE.MeshStandardMaterial({
  color: '#3b2e25',
  roughness: 0.92,
  metalness: 0.02
});

/**
 * Adds a finely branched urban street tree (recessed cast-iron tree grate + curved trunk + forked limbs)
 * and registers alpha-cutout botanical leaf clusters into the shared foliage `InstancedMesh` accumulator!
 */
function buildBranchedStreetTree(
  x: number,
  y: number,
  z: number,
  heightScale: number,
  seed: number,
  withGrate: boolean,
  materials: MaterialLibrary,
  foliageCards: FoliageCardInstance[]
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const rand = seededRandom(seed);

  const barkMat = SHARED_STREET_BARK_MAT;

  if (withGrate) {
    // Flush recessed square cast-iron sidewalk tree grate (1.28m × 1.28m)
    const grateFrame = makeHorizontalBevel(1.28, 0.025, 1.28, 0.03, 0.006, materials.obsidianSteel);
    grateFrame.position.y = 0.012;
    g.add(grateFrame);

    const soil = makeHorizontalBevel(1.12, 0.028, 1.12, 0.02, 0.004, materials.terracottaDark);
    soil.position.y = 0.016;
    g.add(soil);

    // Slotted iron grate crossbars
    const barGeo = new THREE.BoxGeometry(1.18, 0.018, 0.042);
    for (const gz of [-0.46, -0.32, 0.32, 0.46]) {
      const b = new THREE.Mesh(barGeo, materials.obsidianSteel);
      b.position.set(0, 0.026, gz);
      g.add(b);
    }
    const barGeoZ = new THREE.BoxGeometry(0.042, 0.018, 1.18);
    for (const gx of [-0.46, -0.32, 0.32, 0.46]) {
      const b = new THREE.Mesh(barGeoZ, materials.obsidianSteel);
      b.position.set(gx, 0.026, 0);
      g.add(b);
    }
  }

  // Curved natural trunk rising cleanly to fork height (~1.9m * scale)
  const forkY = 1.85 * heightScale;
  const leanX = (rand() - 0.5) * 0.14 * heightScale;
  const leanZ = (rand() - 0.5) * 0.14 * heightScale;

  const trunkPts: [number, number, number][] = [
    [0, 0.0, 0],
    [leanX * 0.4, forkY * 0.38, leanZ * 0.4],
    [leanX * 0.85, forkY * 0.72, leanZ * 0.85],
    [leanX, forkY, leanZ]
  ];
  g.add(createTubeStrut(trunkPts, 0.088 * heightScale, barkMat, 14, 8));

  // Root flare collar
  const flare = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085 * heightScale, 0.14 * heightScale, 0.28 * heightScale, 10),
    barkMat
  );
  flare.position.y = 0.14 * heightScale;
  g.add(flare);

  // 4 Primary spreading boughs + 2 sub-branches each -> organic branching silhouette!
  const crownTips: THREE.Vector3[] = [];
  const primaryCount = 4;
  for (let i = 0; i < primaryCount; i++) {
    const ang = (i / primaryCount) * Math.PI * 2 + rand() * 0.55;
    const reach = (0.78 + rand() * 0.42) * heightScale;
    const tipY = forkY + (1.28 + rand() * 0.72) * heightScale;
    const midX = leanX + Math.cos(ang) * reach * 0.52;
    const midY = forkY + (tipY - forkY) * 0.56;
    const midZ = leanZ + Math.sin(ang) * reach * 0.52;
    const tipX = leanX + Math.cos(ang) * reach;
    const tipZ = leanZ + Math.sin(ang) * reach;

    g.add(
      createTubeStrut(
        [
          [leanX, forkY - 0.08 * heightScale, leanZ],
          [midX, midY, midZ],
          [tipX, tipY, tipZ]
        ],
        0.044 * heightScale,
        barkMat,
        10,
        7
      )
    );
    crownTips.push(new THREE.Vector3(x + tipX, y + tipY, z + tipZ));

    // 2 forked secondary limbs sprouting off mid-bough
    for (let s = 0; s < 2; s++) {
      const subAng = ang + (s === 0 ? -0.62 : 0.62) + (rand() - 0.5) * 0.28;
      const subReach = (0.48 + rand() * 0.34) * heightScale;
      const subTipX = midX + Math.cos(subAng) * subReach;
      const subTipY = midY + (0.58 + rand() * 0.48) * heightScale;
      const subTipZ = midZ + Math.sin(subAng) * subReach;

      g.add(
        createTubeStrut(
          [
            [midX, midY, midZ],
            [(midX + subTipX) / 2, (midY + subTipY) / 2 + 0.12 * heightScale, (midZ + subTipZ) / 2],
            [subTipX, subTipY, subTipZ]
          ],
          0.022 * heightScale,
          barkMat,
          8,
          6
        )
      );
      crownTips.push(new THREE.Vector3(x + subTipX, y + subTipY, z + subTipZ));
    }
  }

  // Central crown leader branch
  const topLeaderY = forkY + 2.05 * heightScale;
  g.add(
    createTubeStrut(
      [
        [leanX, forkY, leanZ],
        [leanX * 0.5, forkY + 1.0 * heightScale, leanZ * 0.5],
        [(rand() - 0.5) * 0.2, topLeaderY, (rand() - 0.5) * 0.2]
      ],
      0.036 * heightScale,
      barkMat,
      10,
      7
    )
  );
  crownTips.push(new THREE.Vector3(x, y + topLeaderY, z));

  // Populate lush crossed alpha-cutout multi-leaf cards around every branch tip!
  const leafPalette = [0x4c7450, 0x3b6141, 0x5c8459, 0x2f5138, 0x678f60];
  for (const tip of crownTips) {
    const clusterCards = withGrate ? 8 : 5;
    for (let k = 0; k < clusterCards; k++) {
      const spread = (withGrate ? 0.56 : 0.34) * heightScale;
      foliageCards.push({
        x: tip.x + (rand() - 0.5) * spread,
        y: tip.y + (rand() - 0.35) * spread * 0.72,
        z: tip.z + (rand() - 0.5) * spread,
        rx: (rand() - 0.5) * 0.9,
        ry: rand() * Math.PI * 2,
        rz: (rand() - 0.5) * 0.7,
        scale: (0.64 + rand() * 0.42) * heightScale,
        colorHex: leafPalette[Math.floor(rand() * leafPalette.length)]
      });
    }
  }

  enableShadows(g, true, true);
  return g;
}

// ============================================================================
// MAIN EXPORT: BUILD METROPOLIS WORLD (v3.0 AAA ARCHITECTURAL & PHYSICS REBUILD)
// ============================================================================

export function buildMetropolisWorld(ctx: ExteriorWorldContext): ExteriorWorldHandle {
  const { materials } = ctx;
  const group = new THREE.Group();
  group.name = 'MetropolisWorldV3';

  const colliders: ColliderBox[] = [];
  const addCollider = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    colliders.push({ minX, maxX, minZ, maxZ });
  };

  const moodTargets: MoodEmissiveTarget[] = [];
  const spinningFans: THREE.Object3D[] = [];
  const aviationBeacons: THREE.MeshStandardMaterial[] = [];

  // Shared InstancedMesh accumulators for ALL 4 skyscrapers (massive 3D depth, ultra-lean draw calls!)
  const spandrelLedges: BoxInstance[] = [];
  const verticalFins: BoxInstance[] = [];
  const metallicTrims: BoxInstance[] = [];
  const louverBlades: BoxInstance[] = [];
  const diagridStruts: BoxInstance[] = [];
  const bronzeLouvers: BoxInstance[] = [];
  const foliageCards: FoliageCardInstance[] = [];

  // ==========================================================================
  // 1. FLOATING MUSEUM DIORAMA PEDESTAL, PLANAR WET-STREET REFLECTOR & PUDDLES
  // ==========================================================================
  const groundGroup = new THREE.Group();
  groundGroup.name = 'MetropolisGroundAndRoads';

  // Full bottom structural diorama plate strictly below gym plinth (y = -0.82 .. -0.685)
  const subPlinth = makeHorizontalBevel(
    OUTER_W,
    PLINTH_CLEAR_Y - PLINTH_SUB_BOTTOM_Y,
    OUTER_D,
    0.18,
    0.02,
    materials.matteBlackMetal
  );
  subPlinth.position.set(0, (PLINTH_CLEAR_Y + PLINTH_SUB_BOTTOM_Y) / 2, 0);
  subPlinth.castShadow = false;
  groundGroup.add(subPlinth);

  // Hairline brushed champagne-brass outer diorama base reveal trim
  const outerBrassNS = new THREE.BoxGeometry(OUTER_W + 0.02, 0.022, 0.028);
  const outerBrassEW = new THREE.BoxGeometry(0.028, 0.022, OUTER_D + 0.02);
  for (const sz of [OUT_MIN_Z, OUT_MAX_Z]) {
    const b = new THREE.Mesh(outerBrassNS, materials.champagneBrass);
    b.position.set(0, PLINTH_CLEAR_Y, sz);
    groundGroup.add(b);
  }
  for (const sx of [OUT_MIN_X, OUT_MAX_X]) {
    const b = new THREE.Mesh(outerBrassEW, materials.champagneBrass);
    b.position.set(sx, PLINTH_CLEAR_Y, 0);
    groundGroup.add(b);
  }

  // Solid dark sub-roadbed fill slabs strictly underneath L-shaped avenues (y = -0.685 .. -0.155)
  groundGroup.add(
    createWorldUVSlab(
      OUT_MIN_X,
      OUT_MAX_X,
      SOUTH_CURB_Z,
      OUT_MAX_Z,
      PLINTH_CLEAR_Y,
      ROAD_REFLECTOR_Y - 0.012,
      8,
      8,
      materials.matteBlackMetal
    )
  );
  groundGroup.add(
    createWorldUVSlab(
      EAST_CURB_X,
      OUT_MAX_X,
      OUT_MIN_Z,
      SOUTH_CURB_Z,
      PLINTH_CLEAR_Y,
      ROAD_REFLECTOR_Y - 0.012,
      8,
      8,
      materials.matteBlackMetal
    )
  );

  // --- THE KILLER VISUAL UPGRADE: SINGLE L-SHAPED REAL-TIME PLANAR REFLECTOR + WATER RIPPLE SHADER! ---
  const roadReflectorGeo = createRoadLShapeGeometry(false);
  const roadReflector = new Reflector(roadReflectorGeo, {
    clipBias: 0.003,
    textureWidth: 512,
    textureHeight: 512,
    color: 0x62708a,
    shader: METROPOLIS_WET_ROAD_REFLECTOR_SHADER
  });
  roadReflector.rotation.x = -Math.PI / 2;
  roadReflector.position.y = ROAD_REFLECTOR_Y;
  roadReflector.renderOrder = 0;
  attachReflectorGuard(roadReflector, { parity: 0 });
  groundGroup.add(roadReflector);
  const roadReflectorUniforms = (roadReflector.material as THREE.ShaderMaterial).uniforms;

  // --- PUDDLE-MASKED WET ASPHALT OVERLAY (0.004m above Reflector, NO clearcoat = ZERO glare orb!) ---
  const { albedoMap, bumpMap, alphaMapWet, alphaMapMorning } = createWetAsphaltAndPuddleMaps();
  const wetAsphaltGeo = createRoadLShapeGeometry(true);
  const wetAsphaltMat = new THREE.MeshStandardMaterial({
    map: albedoMap,
    bumpMap,
    bumpScale: 0.015,
    alphaMap: alphaMapWet,
    transparent: true,
    depthWrite: false,
    roughness: 0.78,
    metalness: 0.05,
    side: THREE.FrontSide // Backface-culled from Reflector's underside virtual camera!
  });
  const wetAsphaltOverlay = new THREE.Mesh(wetAsphaltGeo, wetAsphaltMat);
  wetAsphaltOverlay.rotation.x = -Math.PI / 2;
  wetAsphaltOverlay.position.y = ROAD_ASPHALT_Y;
  wetAsphaltOverlay.receiveShadow = true;
  wetAsphaltOverlay.renderOrder = 1;
  groundGroup.add(wetAsphaltOverlay);

  // --- CRISP WORN ROAD MARKINGS, CROSSWALKS, STOP BARS, VIP P 01 BAY, MANHOLES & DRAINS ---
  const roadPaintMat = new THREE.MeshStandardMaterial({
    color: '#e6ecf5',
    roughness: 0.72,
    metalness: 0.02,
    transparent: true,
    opacity: 0.84,
    depthWrite: false
  });
  const yellowLineMat = new THREE.MeshStandardMaterial({
    color: '#e6b84c',
    roughness: 0.68,
    metalness: 0.04,
    transparent: true,
    opacity: 0.84,
    depthWrite: false
  });

  // Batch all white road stripes (crosswalks, lane dashes, stop bars) into 1 InstancedMesh!
  const roadStripes: { x: number; z: number; w: number; d: number }[] = [];
  // East Avenue zebra crosswalk (z ∈ [6.4, 8.6], x ∈ [13.4, 20.8])
  for (let cx = 13.7; cx <= 20.5; cx += 0.85) {
    roadStripes.push({ x: cx, z: 7.5, w: 0.44, d: 2.2 });
  }
  // East Avenue Southbound stop bar centered on lane x = 17.5 (before crosswalk!)
  roadStripes.push({ x: 18.2, z: 5.75, w: 4.9, d: 0.34 });

  // South Avenue zebra crosswalk (x ∈ [8.9, 11.1], z ∈ [10.4, 16.9])
  for (let cz = 10.75; cz <= 16.65; cz += 0.84) {
    roadStripes.push({ x: 10.0, z: cz, w: 2.2, d: 0.44 });
  }
  // South Avenue Eastbound stop bar centered on lane z = 14.8 (before crosswalk!)
  roadStripes.push({ x: 8.15, z: 15.1, w: 0.34, d: 3.8 });

  // Dashed white lane dividers on South (z = 13.1) & East (x = 15.7) avenues
  for (let dx = -19.5; dx <= 6.2; dx += 3.2) {
    roadStripes.push({ x: dx, z: 13.1, w: 1.55, d: 0.14 });
  }
  for (let dz = -15.8; dz <= 3.6; dz += 3.2) {
    roadStripes.push({ x: 15.7, z: dz, w: 0.14, d: 1.55 });
  }
  // Outer edge solid shoulder lines
  roadStripes.push({ x: -1.6, z: 17.18, w: 39.2, d: 0.14 });
  roadStripes.push({ x: 21.18, z: -3.2, w: 0.14, d: 28.0 });

  const unitPlaneGeo = new THREE.PlaneGeometry(1, 1);
  unitPlaneGeo.rotateX(-Math.PI / 2);
  const roadMarkingsMesh = new THREE.InstancedMesh(unitPlaneGeo, roadPaintMat, roadStripes.length);
  const tmpDummy = new THREE.Object3D();
  roadStripes.forEach((s, i) => {
    tmpDummy.position.set(s.x, ROAD_MARKING_Y, s.z);
    tmpDummy.rotation.set(0, 0, 0);
    tmpDummy.scale.set(s.w, 1, s.d);
    tmpDummy.updateMatrix();
    roadMarkingsMesh.setMatrixAt(i, tmpDummy.matrix);
  });
  roadMarkingsMesh.instanceMatrix.needsUpdate = true;
  roadMarkingsMesh.receiveShadow = true;
  roadMarkingsMesh.renderOrder = 2;
  groundGroup.add(roadMarkingsMesh);

  // Subtle double-amber median accent on West approach of South Ave
  for (const dz of [-0.14, 0.14]) {
    const yl = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 0.08), yellowLineMat);
    yl.rotation.x = -Math.PI / 2;
    yl.position.set(-15.8, ROAD_MARKING_Y + 0.001, 13.1 + dz);
    yl.renderOrder = 2;
    groundGroup.add(yl);
  }

  // Painted directional arrows on lanes (centered on z = 14.8 & x = 17.5!)
  const arrowStraightMat = new THREE.MeshStandardMaterial({
    map: createRoadArrowTexture('straight'),
    transparent: true,
    depthWrite: false,
    roughness: 0.72
  });
  const arrowSRMat = new THREE.MeshStandardMaterial({
    map: createRoadArrowTexture('straight-right'),
    transparent: true,
    depthWrite: false,
    roughness: 0.72
  });
  const southArrow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 2.6), arrowStraightMat);
  southArrow.rotation.x = -Math.PI / 2;
  southArrow.rotation.z = -Math.PI / 2; // Pointing +X
  southArrow.position.set(4.8, ROAD_MARKING_Y + 0.001, 14.8);
  southArrow.renderOrder = 2;
  groundGroup.add(southArrow);

  const eastArrow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 2.6), arrowSRMat);
  eastArrow.rotation.x = -Math.PI / 2;
  eastArrow.rotation.z = Math.PI; // Pointing +Z
  eastArrow.position.set(17.5, ROAD_MARKING_Y + 0.001, 2.2);
  eastArrow.renderOrder = 2;
  groundGroup.add(eastArrow);

  // VIP P 01 Painted Parking Bay (under Hero GT Sports Coupe at x = -0.8, z = 11.15)
  const vipMat = new THREE.MeshStandardMaterial({
    map: createVipBayTexture(),
    transparent: true,
    depthWrite: false,
    roughness: 0.7
  });
  const vipBay = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.42), vipMat);
  vipBay.rotation.x = -Math.PI / 2;
  vipBay.position.set(-0.8, ROAD_MARKING_Y + 0.001, 11.15);
  vipBay.renderOrder = 2;
  groundGroup.add(vipBay);

  // 3 Cast-Iron Manhole Covers flush on road
  const manholeMat = new THREE.MeshStandardMaterial({
    map: createManholeTexture(),
    roughness: 0.48,
    metalness: 0.72
  });
  const manholeGeo = new THREE.CylinderGeometry(0.42, 0.44, 0.016, 20);
  for (const [mx, mz] of [
    [-11.8, 13.8],
    [14.2, 13.2],
    [15.8, -6.2]
  ] as [number, number][]) {
    const mh = new THREE.Mesh(manholeGeo, manholeMat);
    mh.position.set(mx, ROAD_MARKING_Y + 0.002, mz);
    mh.receiveShadow = true;
    groundGroup.add(mh);
  }

  // Recessed cast-iron gutter storm drains along South & East curbs
  const drainFrameGeo = new THREE.BoxGeometry(0.76, 0.016, 0.36);
  const drainBarGeo = new THREE.BoxGeometry(0.68, 0.018, 0.026);
  const drainLocations: [number, number, number][] = [
    [-13.5, SOUTH_CURB_Z + 0.24, 0],
    [-4.8, SOUTH_CURB_Z + 0.24, 0],
    [6.8, SOUTH_CURB_Z + 0.24, 0],
    [EAST_CURB_X + 0.24, 4.4, Math.PI / 2],
    [EAST_CURB_X + 0.24, -6.8, Math.PI / 2]
  ];
  for (const [dx, dz, rot] of drainLocations) {
    const dg = new THREE.Group();
    dg.position.set(dx, ROAD_MARKING_Y, dz);
    dg.rotation.y = rot;
    dg.add(new THREE.Mesh(drainFrameGeo, materials.matteBlackMetal));
    for (let s = -0.12; s <= 0.121; s += 0.06) {
      const bar = new THREE.Mesh(drainBarGeo, materials.obsidianSteel);
      bar.position.set(0, 0.005, s);
      dg.add(bar);
    }
    groundGroup.add(dg);
  }

  // --- GRANITE SIDEWALKS, CHAMFERED CURBS & TACTILE PAVING (NON-OVERLAPPING WITH GYM PLINTH!) ---
  const { map: graniteMap, roughnessMap: graniteRough } = createGraniteSidewalkTextures();
  const graniteMat = new THREE.MeshStandardMaterial({
    map: graniteMap,
    roughnessMap: graniteRough,
    roughness: 0.82,
    metalness: 0.04
  });

  // 4 non-overlapping sidewalk & building-pad slabs surrounding [-11.305..11.305] × [-8.305..8.305]
  // 1) South sidewalk (z ∈ [8.305, 9.80], x ∈ [-21.48, 12.80])
  groundGroup.add(
    createWorldUVSlab(
      OUT_MIN_X,
      EAST_CURB_X,
      GYM_MAX_Z,
      SOUTH_CURB_Z,
      PLINTH_CLEAR_Y,
      SIDEWALK_Y,
      3.6,
      3.6,
      graniteMat
    )
  );
  // 2) East sidewalk with EXACT recessed stairwell opening cut out for Metro Portal (x ∈ [11.62, 12.68], z ∈ [-5.42, -2.52])!
  // North of Metro pit
  groundGroup.add(
    createWorldUVSlab(
      GYM_MAX_X,
      EAST_CURB_X,
      OUT_MIN_Z,
      -5.42,
      PLINTH_CLEAR_Y,
      SIDEWALK_Y,
      3.6,
      3.6,
      graniteMat
    )
  );
  // South of Metro pit
  groundGroup.add(
    createWorldUVSlab(
      GYM_MAX_X,
      EAST_CURB_X,
      -2.52,
      GYM_MAX_Z,
      PLINTH_CLEAR_Y,
      SIDEWALK_Y,
      3.6,
      3.6,
      graniteMat
    )
  );
  // Slim granite borders flanking left & right of recessed Metro stairwell pit
  groundGroup.add(
    createWorldUVSlab(
      GYM_MAX_X,
      11.62,
      -5.42,
      -2.52,
      PLINTH_CLEAR_Y,
      SIDEWALK_Y,
      3.6,
      3.6,
      graniteMat
    )
  );
  groundGroup.add(
    createWorldUVSlab(
      12.68,
      EAST_CURB_X,
      -5.42,
      -2.52,
      PLINTH_CLEAR_Y,
      SIDEWALK_Y,
      3.6,
      3.6,
      graniteMat
    )
  );
  // 3) West promenade & West tower pad (x ∈ [-21.5, -11.305], z ∈ [-17.5, 8.305])
  groundGroup.add(
    createWorldUVSlab(
      OUT_MIN_X,
      GYM_MIN_X,
      OUT_MIN_Z,
      GYM_MAX_Z,
      PLINTH_CLEAR_Y,
      SIDEWALK_Y,
      3.6,
      3.6,
      graniteMat
    )
  );
  // 4) North plaza & North tower pad (x ∈ [-11.305, 11.305], z ∈ [-17.5, -8.305])
  groundGroup.add(
    createWorldUVSlab(
      GYM_MIN_X,
      GYM_MAX_X,
      OUT_MIN_Z,
      GYM_MIN_Z,
      PLINTH_CLEAR_Y,
      SIDEWALK_Y,
      3.6,
      3.6,
      graniteMat
    )
  );

  // Light honed-stone chamfered curb coping edging the L-shaped road
  const curbMat = new THREE.MeshStandardMaterial({
    color: '#6e7482',
    roughness: 0.72,
    metalness: 0.06
  });
  const southCurb = makeHorizontalBevel(
    EAST_CURB_X - OUT_MIN_X + 0.04,
    0.15,
    0.24,
    0.03,
    0.015,
    curbMat
  );
  southCurb.position.set((OUT_MIN_X + EAST_CURB_X) / 2, SIDEWALK_Y - 0.068, SOUTH_CURB_Z - 0.1);
  southCurb.castShadow = false;
  groundGroup.add(southCurb);

  const eastCurb = makeHorizontalBevel(
    0.24,
    0.15,
    SOUTH_CURB_Z - OUT_MIN_Z + 0.04,
    0.03,
    0.015,
    curbMat
  );
  eastCurb.position.set(EAST_CURB_X - 0.1, SIDEWALK_Y - 0.068, (OUT_MIN_Z + SOUTH_CURB_Z) / 2);
  eastCurb.castShadow = false;
  groundGroup.add(eastCurb);

  // Yellow tactile guiding strips (盲道) & crosswalk blister pads
  const tactileBarsTex = createTactileTexture('bars');
  tactileBarsTex.repeat.set(32, 1);
  const tactileBarsMat = new THREE.MeshStandardMaterial({
    map: tactileBarsTex,
    roughness: 0.74
  });
  const tactileDotsTex = createTactileTexture('dots');
  tactileDotsTex.repeat.set(2, 2);
  const tactileDotsMat = new THREE.MeshStandardMaterial({
    map: tactileDotsTex,
    roughness: 0.74
  });

  const southTactile = new THREE.Mesh(new THREE.BoxGeometry(28.0, 0.008, 0.32), tactileBarsMat);
  southTactile.position.set(-4.6, SIDEWALK_Y + 0.004, 9.18);
  southTactile.receiveShadow = true;
  groundGroup.add(southTactile);

  // Split East tactile paving cleanly around the open recessed Metro stairwell (z ∈ [-5.6, -2.0])!
  const eastBarsNorthTex = createTactileTexture('bars');
  eastBarsNorthTex.repeat.set(12, 1);
  const eastTactileNorth = new THREE.Mesh(
    new THREE.BoxGeometry(10.8, 0.008, 0.32),
    new THREE.MeshStandardMaterial({ map: eastBarsNorthTex, roughness: 0.74 })
  );
  eastTactileNorth.rotation.y = Math.PI / 2;
  eastTactileNorth.position.set(12.18, SIDEWALK_Y + 0.004, -11.2);
  eastTactileNorth.receiveShadow = true;
  groundGroup.add(eastTactileNorth);

  const eastBarsSouthTex = createTactileTexture('bars');
  eastBarsSouthTex.repeat.set(10, 1);
  const eastTactileSouth = new THREE.Mesh(
    new THREE.BoxGeometry(8.8, 0.008, 0.32),
    new THREE.MeshStandardMaterial({ map: eastBarsSouthTex, roughness: 0.74 })
  );
  eastTactileSouth.rotation.y = Math.PI / 2;
  eastTactileSouth.position.set(12.18, SIDEWALK_Y + 0.004, 2.5);
  eastTactileSouth.receiveShadow = true;
  groundGroup.add(eastTactileSouth);

  for (const [tx, tz] of [
    [10.0, 9.35],
    [12.38, 7.5]
  ] as [number, number][]) {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.01, 0.65), tactileDotsMat);
    pad.position.set(tx, SIDEWALK_Y + 0.005, tz);
    pad.receiveShadow = true;
    groundGroup.add(pad);
  }

  group.add(groundGroup);

  // ==========================================================================
  // 2. FOUR SOARING 3D ARCHITECTURAL SKYSCRAPERS (24m, 27m, 30m, 36m!)
  //    + EXACT 4.4m DOUBLE-HEIGHT PODIUMS & 3D INTERIOR STOREFRONTS
  // ==========================================================================
  const skylineGroup = new THREE.Group();
  skylineGroup.name = 'MetropolisTrueScaleSkyscrapers';

  const spandrelMat = new THREE.MeshStandardMaterial({
    color: '#252a35',
    roughness: 0.42,
    metalness: 0.64
  });
  const finMat = new THREE.MeshStandardMaterial({
    color: '#1b1f29',
    roughness: 0.34,
    metalness: 0.78
  });
  const louverMat = new THREE.MeshStandardMaterial({
    color: '#161a22',
    roughness: 0.56,
    metalness: 0.62
  });
  const balustradeGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#9ec2e8',
    transparent: true,
    opacity: 0.34,
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1.0,
    depthWrite: false
  });
  const podiumStoneDark = new THREE.MeshStandardMaterial({
    color: '#21252e',
    roughness: 0.68,
    metalness: 0.08
  });
  const podiumStoneWarm = new THREE.MeshStandardMaterial({
    color: '#343238',
    roughness: 0.72,
    metalness: 0.06
  });
  const diagridSteelMat = new THREE.MeshStandardMaterial({
    color: '#2a303d',
    roughness: 0.28,
    metalness: 0.86
  });
  const bronzeStonePierMat = new THREE.MeshStandardMaterial({
    color: '#3d342c',
    roughness: 0.54,
    metalness: 0.24
  });
  const briseSoleilBronzeMat = new THREE.MeshStandardMaterial({
    color: '#7a593a',
    roughness: 0.32,
    metalness: 0.82
  });

  /**
   * Registers real 3D protruding horizontal floor-slab spandrel ledges, vertical aluminum fins,
   * corner architectural chamfer blades, and metallic accent trims around a skyscraper tier!
   */
  const populateTier3DFacade = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    yBase: number,
    floors: number,
    bayW: number,
    addTrimEvery: number,
    actualHeight?: number
  ) => {
    const tierH = actualHeight ?? floors * FLOOR_H;
    const protrudeLedge = 0.28;
    const protrudeFin = 0.22;

    // 1) Protruding horizontal floor-slab spandrel ledges at every exact 3.6m story line + exact top roof cornice
    for (let f = 0; f <= floors; f++) {
      const ly = f === floors ? yBase + tierH : yBase + f * FLOOR_H;
      const ledgeH = f === floors ? 0.42 : 0.3;
      spandrelLedges.push({
        x: cx,
        y: ly,
        z: cz,
        sx: w + protrudeLedge * 2,
        sy: ledgeH,
        sz: d + protrudeLedge * 2
      });
      if (f > 0 && (f % addTrimEvery === 0 || f === floors)) {
        metallicTrims.push({
          x: cx,
          y: ly + ledgeH * 0.45,
          z: cz,
          sx: w + protrudeLedge * 2 + 0.05,
          sy: 0.055,
          sz: d + protrudeLedge * 2 + 0.05
        });
      }
    }

    // 2) Vertical aluminum curtain-wall fins along South & North faces (exact bay alignment!)
    const colsX = Math.max(2, Math.round(w / bayW));
    const stepX = w / colsX;
    for (let i = 0; i <= colsX; i++) {
      const fx = cx - w / 2 + i * stepX;
      const isCorner = i === 0 || i === colsX;
      const fw = isCorner ? 0.28 : 0.095;
      const fd = isCorner ? 0.36 : protrudeFin;
      for (const sz of [-1, 1]) {
        verticalFins.push({
          x: fx,
          y: yBase + tierH / 2,
          z: cz + sz * (d / 2 + fd * 0.32),
          sx: fw,
          sy: tierH,
          sz: fd
        });
      }
    }

    // 3) Vertical aluminum fins along East & West faces
    const colsZ = Math.max(2, Math.round(d / bayW));
    const stepZ = d / colsZ;
    for (let j = 1; j < colsZ; j++) {
      const fz = cz - d / 2 + j * stepZ;
      for (const sx of [-1, 1]) {
        verticalFins.push({
          x: cx + sx * (w / 2 + protrudeFin * 0.32),
          y: yBase + tierH / 2,
          z: fz,
          sx: protrudeFin,
          sy: tierH,
          sz: 0.095
        });
      }
    }

    // 4) Bold 45° Corner Architectural Chamfer Blades framing tower silhouette
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        verticalFins.push({
          x: cx + sx * (w / 2 + 0.14),
          y: yBase + tierH / 2,
          z: cz + sz * (d / 2 + 0.14),
          sx: 0.26,
          sy: tierH + 0.3,
          sz: 0.26,
          ry: Math.PI / 4
        });
      }
    }
  };

  /** Adds a recessed mechanical louver band wrapping a tower floor or rooftop screen */
  const populateMechanicalLouvers = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    yBase: number,
    h: number
  ) => {
    const core = new THREE.Mesh(new THREE.BoxGeometry(w - 0.35, h, d - 0.35), materials.matteBlackMetal);
    core.position.set(cx, yBase + h / 2, cz);
    core.castShadow = true;
    skylineGroup.add(core);

    const bladeCount = Math.max(3, Math.floor(h / 0.28));
    for (let i = 0; i < bladeCount; i++) {
      const by = yBase + 0.18 + (i / bladeCount) * (h - 0.28);
      for (const sz of [-1, 1]) {
        louverBlades.push({
          x: cx,
          y: by,
          z: cz + sz * (d / 2 - 0.04),
          sx: w,
          sy: 0.11,
          sz: 0.18,
          rx: sz * 0.42
        });
      }
      for (const sx of [-1, 1]) {
        louverBlades.push({
          x: cx + sx * (w / 2 - 0.04),
          y: by,
          z: cz,
          sx: 0.18,
          sy: 0.11,
          sz: d,
          rz: -sx * 0.42
        });
      }
    }
  };

  /** Adds a setback Sky-Terrace with real glass balustrades, warm floor-cove LEDs & olive planters! */
  const buildSkyTerrace = (
    cx: number,
    cz: number,
    outerW: number,
    outerD: number,
    yTerrace: number,
    planterOffsets: [number, number][],
    seedBase: number
  ) => {
    const tg = new THREE.Group();
    // Dark slate terrace paving deck
    const deck = makeHorizontalBevel(outerW - 0.12, 0.12, outerD - 0.12, 0.04, 0.012, materials.honedBasalt);
    deck.position.set(cx, yTerrace + 0.06, cz);
    tg.add(deck);

    // 1.15m tall tempered glass perimeter balustrades + slim obsidian handrail
    const railH = 1.15;
    const inset = 0.18;
    const bw = outerW - inset * 2;
    const bd = outerD - inset * 2;

    const glassNS = new THREE.BoxGeometry(bw, railH, 0.03);
    const glassEW = new THREE.BoxGeometry(0.03, railH, bd);
    const railNS = new THREE.BoxGeometry(bw + 0.04, 0.05, 0.06);
    const railEW = new THREE.BoxGeometry(0.06, 0.05, bd + 0.04);
    const ledNS = new THREE.BoxGeometry(bw - 0.1, 0.045, 0.045);
    const ledEW = new THREE.BoxGeometry(0.045, 0.045, bd - 0.1);

    for (const sz of [-1, 1]) {
      const gp = new THREE.Mesh(glassNS, balustradeGlassMat);
      gp.position.set(cx, yTerrace + 0.12 + railH / 2, cz + sz * (bd / 2));
      tg.add(gp);

      const hr = new THREE.Mesh(railNS, materials.obsidianSteel);
      hr.position.set(cx, yTerrace + 0.12 + railH, cz + sz * (bd / 2));
      tg.add(hr);

      const led = new THREE.Mesh(ledNS, materials.ledWarm);
      led.position.set(cx, yTerrace + 0.15, cz + sz * (bd / 2 - 0.06));
      tg.add(led);
    }
    for (const sx of [-1, 1]) {
      const gp = new THREE.Mesh(glassEW, balustradeGlassMat);
      gp.position.set(cx + sx * (bw / 2), yTerrace + 0.12 + railH / 2, cz);
      tg.add(gp);

      const hr = new THREE.Mesh(railEW, materials.obsidianSteel);
      hr.position.set(cx + sx * (bw / 2), yTerrace + 0.12 + railH, cz);
      tg.add(hr);

      const led = new THREE.Mesh(ledEW, materials.ledWarm);
      led.position.set(cx + sx * (bw / 2 - 0.06), yTerrace + 0.15, cz);
      tg.add(led);
    }

    // Illuminated architectural terrace olive planters!
    planterOffsets.forEach(([ox, oz], idx) => {
      const px = cx + ox;
      const pz = cz + oz;
      const trough = makeHorizontalBevel(1.15, 0.56, 0.72, 0.04, 0.012, materials.terracottaDark);
      trough.position.set(px, yTerrace + 0.4, pz);
      tg.add(trough);

      const uplight = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.02, 10),
        materials.ledWarm
      );
      uplight.position.set(px + 0.22, yTerrace + 0.69, pz);
      tg.add(uplight);

      const tree = buildBranchedStreetTree(
        px,
        yTerrace + 0.66,
        pz,
        0.58,
        seedBase + idx * 137,
        false,
        materials,
        foliageCards
      );
      tg.add(tree);
    });

    skylineGroup.add(tg);
  };

  /**
   * Builds detailed rooftop mechanical penthouse, spinning twin cooling-tower fans,
   * BMU window-washing davit crane, illuminated crown fins, optional flagship Helipad deck,
   * HVAC chiller pipe manifolds, microwave communications dish & pulsing FAA red beacon!
   */
  const buildRooftopMechanicalAndCrown = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    yRoof: number,
    opts: {
      hasSpire?: boolean;
      hasBMU?: boolean;
      hasHelipad?: boolean;
      crownHeight: number;
      accentLed: THREE.MeshStandardMaterial;
    }
  ) => {
    const rg = new THREE.Group();

    // When hasHelipad is true (Tower 1), compact mechanical bay to NW quadrant so SE Helipad commands the crown
    const mechW = opts.hasHelipad ? w * 0.46 : w * 0.64;
    const mechD = opts.hasHelipad ? d * 0.44 : d * 0.56;
    const mechH = 2.1;
    const mechCX = opts.hasHelipad ? cx - w * 0.21 : cx - w * 0.06;
    const mechCZ = opts.hasHelipad ? cz - d * 0.21 : cz - d * 0.06;
    populateMechanicalLouvers(mechCX, mechCZ, mechW, mechD, yRoof, mechH);

    // Twin cylindrical HVAC cooling-tower shrouds with REAL SPINNING IMPELLERS!
    const fanR = opts.hasHelipad ? 0.54 : 0.68;
    const fanShroudGeo = new THREE.CylinderGeometry(fanR, fanR * 1.08, 0.52, 18, 1, true);
    const fanDeckGeo = new THREE.CylinderGeometry(fanR * 0.96, fanR * 0.96, 0.08, 16);
    const bladeGeo = new THREE.BoxGeometry(fanR * 1.72, 0.03, 0.14);
    const hubGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.14, 12);
    const fanSpan = opts.hasHelipad ? 0.66 : 0.88;

    for (const fxOff of [-fanSpan, fanSpan]) {
      const fx = mechCX + fxOff;
      const fz = mechCZ;
      const fy = yRoof + mechH;

      const shroud = new THREE.Mesh(fanShroudGeo, materials.obsidianSteel);
      shroud.position.set(fx, fy + 0.26, fz);
      rg.add(shroud);

      const darkPit = new THREE.Mesh(fanDeckGeo, materials.matteBlackMetal);
      darkPit.position.set(fx, fy + 0.05, fz);
      rg.add(darkPit);

      // Spinning 4-blade aluminum impeller hub
      const fanRotor = new THREE.Group();
      fanRotor.position.set(fx, fy + 0.23, fz);
      fanRotor.add(new THREE.Mesh(hubGeo, materials.brushedTitanium));
      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(bladeGeo, materials.brushedTitanium);
        blade.rotation.y = (b * Math.PI) / 2;
        blade.rotation.x = 0.28;
        fanRotor.add(blade);
      }
      rg.add(fanRotor);
      spinningFans.push(fanRotor);
    }

    // Window-washing BMU / Davit Crane silhouette
    if (opts.hasBMU) {
      const bmu = new THREE.Group();
      bmu.position.set(
        opts.hasHelipad ? cx + w * 0.30 : cx + w * 0.26,
        yRoof,
        opts.hasHelipad ? cz - d * 0.28 : cz + d * 0.22
      );
      bmu.rotation.y = opts.hasHelipad ? -0.35 : -0.65;
      const bmuBase = new THREE.Mesh(
        createBeveledBox(0.82, 0.62, 0.82, 0.04, 0.01),
        materials.obsidianSteel
      );
      bmuBase.position.y = 0.31;
      bmu.add(bmuBase);
      const jib = createTubeStrut(
        [
          [0, 0.6, 0],
          [0.15, 1.85, 0],
          [1.85, 2.22, 0]
        ],
        0.062,
        materials.brushedTitanium,
        12,
        8
      );
      bmu.add(jib);
      const counterweight = new THREE.Mesh(
        createBeveledBox(0.62, 0.4, 0.54, 0.03, 0.01),
        materials.matteBlackMetal
      );
      counterweight.position.set(-0.52, 1.48, 0);
      bmu.add(counterweight);
      const cableGeo = new THREE.CylinderGeometry(0.01, 0.01, 2.35, 6);
      for (const czOff of [-0.2, 0.2]) {
        const cab = new THREE.Mesh(cableGeo, materials.cableSteel);
        cab.position.set(1.78, 1.04, czOff);
        bmu.add(cab);
      }
      rg.add(bmu);
    }

    // --- FLAGSHIP ROOFTOP HELIPAD CROWN DECK + HVAC CHILLER PIPE MANIFOLDS + MICROWAVE DISH ---
    if (opts.hasHelipad) {
      const hCX = cx + w * 0.17;
      const hCZ = cz + d * 0.18;
      const hY = yRoof + 1.66;
      const hRad = 1.94;

      // Central structural steel pedestal + 8 cantilevered outrigger truss struts
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.88, 1.56, 8),
        materials.obsidianSteel
      );
      ped.position.set(hCX, yRoof + 0.78, hCZ);
      rg.add(ped);

      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const strut = createTubeStrut(
          [
            [hCX + Math.cos(ang) * 0.62, yRoof + 0.35, hCZ + Math.sin(ang) * 0.62],
            [hCX + Math.cos(ang) * (hRad * 0.88), hY - 0.08, hCZ + Math.sin(ang) * (hRad * 0.88)]
          ],
          0.048,
          materials.obsidianSteel,
          6,
          6
        );
        rg.add(strut);
      }

      // Octagonal structural helipad deck + perimeter safety net skirt ring
      const padBase = new THREE.Mesh(
        new THREE.CylinderGeometry(hRad, hRad * 0.94, 0.16, 8),
        materials.obsidianSteel
      );
      padBase.rotation.y = Math.PI / 8;
      padBase.position.set(hCX, hY, hCZ);
      rg.add(padBase);

      const safetySkirt = new THREE.Mesh(
        new THREE.CylinderGeometry(hRad + 0.24, hRad + 0.12, 0.05, 8, 1, true),
        materials.brushedTitanium
      );
      safetySkirt.rotation.y = Math.PI / 8;
      safetySkirt.position.set(hCX, hY - 0.06, hCZ);
      rg.add(safetySkirt);

      // Painted non-skid aviation touchdown deck ('H' ring + AURA-01 stencil)
      const helipadTex = createHelipadDeckTexture();
      const helipadDeckMat = new THREE.MeshStandardMaterial({
        map: helipadTex,
        emissiveMap: helipadTex,
        emissive: new THREE.Color('#ffdca4'),
        emissiveIntensity: 0.28,
        roughness: 0.68,
        metalness: 0.12
      });
      moodTargets.push({ mat: helipadDeckMat, midnight: 0.32, dusk: 0.22, morning: 0.04 });

      const padMarkingDisc = new THREE.Mesh(new THREE.CircleGeometry(hRad * 0.88, 28), helipadDeckMat);
      padMarkingDisc.rotation.x = -Math.PI / 2;
      padMarkingDisc.position.set(hCX, hY + 0.084, hCZ);
      rg.add(padMarkingDisc);

      // 8 Glowing Perimeter Helipad Marker LEDs around the octagonal rim
      const markerGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.065, 10);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const mLed = new THREE.Mesh(
          markerGeo,
          i % 2 === 0 ? materials.ledEmerald : materials.ledAmber
        );
        mLed.position.set(
          hCX + Math.cos(ang) * (hRad * 0.90),
          hY + 0.105,
          hCZ + Math.sin(ang) * (hRad * 0.90)
        );
        rg.add(mLed);
      }

      // Rooftop Insulated HVAC Chiller Pipe Manifolds + Shutoff Valve Wheels
      const pipeRuns: [number, number, number][][] = [
        [
          [mechCX + mechW * 0.48, yRoof + 0.95, mechCZ + 0.25],
          [mechCX + mechW * 0.48 + 0.62, yRoof + 0.95, mechCZ + 0.25],
          [mechCX + mechW * 0.48 + 0.62, yRoof + 0.34, mechCZ + 0.25],
          [mechCX + mechW * 0.48 + 0.62, yRoof + 0.34, cz + 0.15]
        ],
        [
          [mechCX + mechW * 0.48, yRoof + 1.32, mechCZ - 0.18],
          [mechCX + mechW * 0.48 + 0.42, yRoof + 1.32, mechCZ - 0.18],
          [mechCX + mechW * 0.48 + 0.42, yRoof + 0.56, mechCZ - 0.18],
          [mechCX + mechW * 0.48 + 0.42, yRoof + 0.56, cz + 0.05]
        ]
      ];
      pipeRuns.forEach((pts, pIdx) => {
        rg.add(
          createTubeStrut(
            pts,
            pIdx === 0 ? 0.072 : 0.058,
            pIdx === 0 ? materials.brushedTitanium : materials.champagneBrass,
            14,
            8
          )
        );
      });
      // Red & brass manifold gate-valve handwheels
      const valveWheelGeo = new THREE.TorusGeometry(0.11, 0.018, 6, 14);
      for (const [vy, vz, vMat] of [
        [yRoof + 0.95, mechCZ + 0.25, materials.anodizedRed],
        [yRoof + 1.32, mechCZ - 0.18, materials.champagneBrass]
      ] as const) {
        const vw = new THREE.Mesh(valveWheelGeo, vMat);
        vw.position.set(mechCX + mechW * 0.48 + 0.54, vy + 0.12, vz);
        rg.add(vw);
      }

      // Microwave Communications Parabolic Dish aimed SE toward downtown
      const dishGroup = new THREE.Group();
      dishGroup.position.set(cx - w * 0.34, yRoof, cz + d * 0.26);
      dishGroup.rotation.y = Math.PI * 0.24;

      const dishMast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.08, 2.25, 10),
        materials.obsidianSteel
      );
      dishMast.position.y = 1.12;
      dishGroup.add(dishMast);

      const dishYoke = new THREE.Mesh(
        createBeveledBox(0.24, 0.28, 0.26, 0.02, 0.008),
        materials.obsidianSteel
      );
      dishYoke.position.set(0, 2.05, 0.05);
      dishGroup.add(dishYoke);

      const parabolaPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.22, 0.04),
        new THREE.Vector2(0.42, 0.14),
        new THREE.Vector2(0.58, 0.28),
        new THREE.Vector2(0.62, 0.30)
      ];
      const dishGeo = new THREE.LatheGeometry(parabolaPts, 20);
      dishGeo.rotateX(Math.PI / 2);
      const dishReflector = new THREE.Mesh(dishGeo, materials.brushedTitanium);
      dishReflector.position.set(0, 2.08, 0.18);
      dishGroup.add(dishReflector);

      const dishRim = new THREE.Mesh(
        new THREE.TorusGeometry(0.60, 0.026, 8, 20),
        materials.obsidianSteel
      );
      dishRim.position.set(0, 2.08, 0.46);
      dishGroup.add(dishRim);

      const feedHorn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.065, 0.36, 10),
        materials.champagneBrass
      );
      feedHorn.rotation.x = Math.PI / 2;
      feedHorn.position.set(0, 2.08, 0.42);
      dishGroup.add(feedHorn);

      rg.add(dishGroup);
    }

    // Illuminated Architectural Crown Parapet Frame
    const ch = opts.crownHeight;
    const crownBandNS = new THREE.BoxGeometry(w + 0.35, 0.14, 0.12);
    const crownBandEW = new THREE.BoxGeometry(0.12, 0.14, d + 0.35);
    for (const sz of [-1, 1]) {
      const strip = new THREE.Mesh(crownBandNS, opts.accentLed);
      strip.position.set(cx, yRoof + ch, cz + sz * (d / 2 + 0.12));
      rg.add(strip);
    }
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(crownBandEW, opts.accentLed);
      strip.position.set(cx + sx * (w / 2 + 0.12), yRoof + ch, cz);
      rg.add(strip);
    }

    // Architectural corner crown fins rising cleanly into night sky
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const fin = new THREE.Mesh(
          createBeveledBox(0.32, ch + 0.7, 0.32, 0.02, 0.01),
          materials.obsidianSteel
        );
        fin.position.set(cx + sx * (w / 2 + 0.08), yRoof + (ch + 0.7) / 2, cz + sz * (d / 2 + 0.08));
        rg.add(fin);
      }
    }

    // Pulsing FAA Red Aviation Beacon (on architectural spire or corner mast)
    const beaconMat = new THREE.MeshStandardMaterial({
      color: '#ff4858',
      emissive: new THREE.Color('#ff1428'),
      emissiveIntensity: 2.6,
      roughness: 0.15,
      toneMapped: false
    });
    aviationBeacons.push(beaconMat);

    if (opts.hasSpire) {
      const spireH = 5.4;
      const spX = opts.hasHelipad ? mechCX - 0.18 : cx;
      const spZ = opts.hasHelipad ? mechCZ - 0.18 : cz;
      const spire = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.24, spireH, 12),
        materials.brushedTitanium
      );
      spire.position.set(spX, yRoof + mechH + spireH / 2, spZ);
      rg.add(spire);

      const spireLed = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.09, spireH * 0.65, 10),
        opts.accentLed
      );
      spireLed.position.set(spX, yRoof + mechH + spireH * 0.48, spZ);
      rg.add(spireLed);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), beaconMat);
      beacon.position.set(spX, yRoof + mechH + spireH + 0.14, spZ);
      rg.add(beacon);
    } else {
      const mastH = 2.4;
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.065, mastH, 8),
        materials.brushedTitanium
      );
      mast.position.set(cx + w * 0.32, yRoof + mechH + mastH / 2 - 0.5, cz - d * 0.24);
      rg.add(mast);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), beaconMat);
      beacon.position.set(cx + w * 0.32, yRoof + mechH + mastH - 0.4, cz - d * 0.24);
      rg.add(beacon);
    }

    enableShadows(rg, true, true);
    skylineGroup.add(rg);
  };

  // --- True 3D Ray-Marched Open-Plan Interior Mapping Window Materials for All 4 Skyscrapers ---
  const createTowerWindowMat = (
    opts: InteriorMappingShaderOptions
  ): THREE.MeshStandardMaterial => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: new THREE.Color('#fff7eb'),
      emissiveIntensity: 1.24,
      roughness: 0.1,
      metalness: 0.34
    });
    attachInteriorMappingShader(mat, opts);
    moodTargets.push({ mat, midnight: 1.24, dusk: 0.88, morning: 0.04 });
    return mat;
  };

  const tower1WinMat = createTowerWindowMat({
    seed: 10107,
    warmBias: 0.38,
    bayW: 1.46,
    topFloor: 7,
    hasCrownPenthouse: true,
    roomDepth: 4.85,
    typology: 'office',
    palette: 'obsidian'
  });
  const tower2WinMat = createTowerWindowMat({
    seed: 20219,
    warmBias: 0.86,
    bayW: 1.46,
    topFloor: 7,
    roomDepth: 4.35,
    typology: 'residential',
    palette: 'steel'
  });
  const tower3WinMat = createTowerWindowMat({
    seed: 30341,
    warmBias: 0.66,
    bayW: 1.45,
    topFloor: 6,
    roomDepth: 4.55,
    typology: 'gallery_studio',
    palette: 'bronze'
  });
  const tower4WinMat = createTowerWindowMat({
    seed: 40483,
    warmBias: 0.88,
    bayW: 1.48,
    topFloor: 5,
    roomDepth: 4.25,
    typology: 'boutique_loft',
    palette: 'bronze'
  });

  /**
   * Populates an external structural steel Diagrid (diamond-brace exoskeleton) across all 4 faces
   * of a rectangular skyscraper tier into `diagridStruts` (1 single InstancedMesh draw call!)
   * plus champagne-brass node gusset collars into `metallicTrims`.
   */
  const populateTierDiagrid = (
    tcx: number,
    tcz: number,
    tw: number,
    td: number,
    yBase: number,
    tierH: number,
    baysX: number,
    baysZ: number,
    diamondRows: number
  ) => {
    const rowH = tierH / diamondRows;
    const stepX = tw / baysX;
    const stepZ = td / baysZ;
    const strutW = 0.16;
    const strutD = 0.22;
    const faceOffset = 0.22;

    // North & South faces (struts lie in XY plane, rotated around Z by rz = -atan2(dx, dy))
    const lenNS = Math.hypot(stepX, rowH) + 0.14;
    const angNS = Math.atan2(stepX, rowH);
    for (const sz of [-1, 1]) {
      const zFace = tcz + sz * (td / 2 + faceOffset);
      for (let r = 0; r < diamondRows; r++) {
        const ym = yBase + (r + 0.5) * rowH;
        for (let c = 0; c < baysX; c++) {
          const xm = tcx - tw / 2 + (c + 0.5) * stepX;
          // '/' strut & '\' strut forming structural X-diamond module
          diagridStruts.push({
            x: xm,
            y: ym,
            z: zFace,
            sx: strutW,
            sy: lenNS,
            sz: strutD,
            rz: -angNS
          });
          diagridStruts.push({
            x: xm,
            y: ym,
            z: zFace,
            sx: strutW,
            sy: lenNS,
            sz: strutD,
            rz: angNS
          });
          // Cast-steel diamond intersection gusset node plate
          metallicTrims.push({
            x: xm,
            y: ym,
            z: zFace + sz * 0.03,
            sx: 0.30,
            sy: 0.30,
            sz: 0.18
          });
        }
      }
    }

    // East & West faces (struts lie in YZ plane, rotated around X by rx = atan2(dz, dy))
    const lenEW = Math.hypot(stepZ, rowH) + 0.14;
    const angEW = Math.atan2(stepZ, rowH);
    for (const sx of [-1, 1]) {
      const xFace = tcx + sx * (tw / 2 + faceOffset);
      for (let r = 0; r < diamondRows; r++) {
        const ym = yBase + (r + 0.5) * rowH;
        for (let c = 0; c < baysZ; c++) {
          const zm = tcz - td / 2 + (c + 0.5) * stepZ;
          diagridStruts.push({
            x: xFace,
            y: ym,
            z: zm,
            sx: strutD,
            sy: lenEW,
            sz: strutW,
            rx: angEW
          });
          diagridStruts.push({
            x: xFace,
            y: ym,
            z: zm,
            sx: strutD,
            sy: lenEW,
            sz: strutW,
            rx: -angEW
          });
          metallicTrims.push({
            x: xFace + sx * 0.03,
            y: ym,
            z: zm,
            sx: 0.18,
            sy: 0.30,
            sz: 0.30
          });
        }
      }
    }
  };

  // ==========================================================================
  // TOWER 1 (NW CORNER FLAGSHIP DIAGRID SUPER-TOWER — 36.0m + 5.4m SPIRE = 41.4m!)
  // Footprint: x ∈ [-21.4, -12.6] (8.8m), z ∈ [-17.4, -9.2] (8.2m)
  // ==========================================================================
  {
    const cx = -17.0;
    const cz = -13.3;
    const w = 8.8;
    const d = 8.2;
    const baseY = SIDEWALK_Y;

    // 4.4m Double-Height Corporate Lobby Podium ("ONE AURA PLAZA")
    const podCore = new THREE.Mesh(
      createBeveledBox(w - 0.1, PODIUM_H, d - 0.1, 0.04, 0.015),
      podiumStoneDark
    );
    podCore.position.set(cx, baseY + PODIUM_H / 2, cz);
    podCore.castShadow = true;
    podCore.receiveShadow = true;
    skylineGroup.add(podCore);

    // Recessed illuminated corner glass lobby bay facing South-East toward plaza
    const lobbyBackMat = new THREE.MeshStandardMaterial({
      color: '#4a3828',
      emissive: new THREE.Color('#ffcf8c'),
      emissiveIntensity: 0.75,
      roughness: 0.4
    });
    moodTargets.push({ mat: lobbyBackMat, midnight: 0.78, dusk: 0.56, morning: 0.12 });
    const lobbyGlowSouth = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 3.6), lobbyBackMat);
    lobbyGlowSouth.position.set(cx + 0.8, baseY + 2.0, cz + d / 2 - 0.02);
    skylineGroup.add(lobbyGlowSouth);

    // Illuminated "ONE AURA PLAZA" flagship corporate lobby fascia sign
    const t1LobbySignTex = materials.createSignTexture('ONE AURA PLAZA', 'GLOBAL HEADQUARTERS · 01', {
      w: 768,
      h: 128,
      bg: '#0c1018',
      fg: '#faf4e8',
      accent: '#e2bc80'
    });
    const t1LobbySignMat = new THREE.MeshStandardMaterial({
      map: t1LobbySignTex,
      emissiveMap: t1LobbySignTex,
      emissive: new THREE.Color('#ffe8c2'),
      emissiveIntensity: 1.22,
      roughness: 0.2,
      toneMapped: false
    });
    moodTargets.push({ mat: t1LobbySignMat, midnight: 1.26, dusk: 0.92, morning: 0.22 });
    const t1LobbySign = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 0.48), t1LobbySignMat);
    t1LobbySign.position.set(cx + 0.8, baseY + 3.88, cz + d / 2 + 0.24);
    skylineGroup.add(t1LobbySign);

    // Vertical fluted lobby granite pilasters + double-height cornice at exact y = 4.38
    for (let px = cx - 3.6; px <= cx + 3.7; px += 1.45) {
      const pil = new THREE.Mesh(
        createBeveledBox(0.24, PODIUM_H, 0.36, 0.02, 0.008),
        materials.obsidianSteel
      );
      pil.position.set(px, baseY + PODIUM_H / 2, cz + d / 2 + 0.04);
      skylineGroup.add(pil);
    }
    const podCornice = makeHorizontalBevel(w + 0.45, 0.28, d + 0.45, 0.05, 0.015, materials.obsidianSteel);
    podCornice.position.set(cx, baseY + PODIUM_H, cz);
    skylineGroup.add(podCornice);

    // Warm linear LED edge-grazer material for recessed vertical corner glass reveals
    const cornerRevealLedMat = new THREE.MeshStandardMaterial({
      color: '#fff2dc',
      emissive: new THREE.Color('#ffc97c'),
      emissiveIntensity: 2.05,
      roughness: 0.18,
      toneMapped: false
    });
    moodTargets.push({ mat: cornerRevealLedMat, midnight: 2.1, dusk: 1.5, morning: 0.18 });

    const addCornerEdgeGrazers = (
      tcx: number,
      tcz: number,
      tw: number,
      td: number,
      y0: number,
      th: number
    ) => {
      const stripGeo = new THREE.BoxGeometry(0.065, th - 0.32, 0.065);
      const glassSlotGeo = new THREE.BoxGeometry(0.18, th - 0.24, 0.18);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const rx = tcx + sx * (tw / 2 + 0.04);
          const rz = tcz + sz * (td / 2 + 0.04);
          const led = new THREE.Mesh(stripGeo, cornerRevealLedMat);
          led.position.set(rx, y0 + th / 2, rz);
          led.rotation.y = Math.PI / 4;
          skylineGroup.add(led);

          const glassReveal = new THREE.Mesh(glassSlotGeo, balustradeGlassMat);
          glassReveal.position.set(rx + sx * 0.04, y0 + th / 2, rz + sz * 0.04);
          glassReveal.rotation.y = Math.PI / 4;
          skylineGroup.add(glassReveal);
        }
      }
    };

    // Tier 1: Floors 1–5 (5 × 3.6m = 18.0m -> y = 4.38 .. 22.38m) + Structural Steel Diagrid!
    const t1Y = baseY + PODIUM_H;
    const t1H = 5 * FLOOR_H;
    const t1Core = createAlignedTowerCore(w - 0.16, t1H, d - 0.16, 5, 1.46, 8, 10, tower1WinMat);
    t1Core.position.set(cx, t1Y + t1H / 2, cz);
    skylineGroup.add(t1Core);
    populateTier3DFacade(cx, cz, w, d, t1Y, 5, 1.46, 2);
    populateTierDiagrid(cx, cz, w, d, t1Y, t1H, 3, 3, 2);
    addCornerEdgeGrazers(cx, cz, w, d, t1Y, t1H);

    // Setback Sky-Terrace 1 at Floor 5 (y = 22.38m) — planters cleanly positioned on open terrace deck!
    buildSkyTerrace(
      cx,
      cz,
      w,
      d,
      t1Y + t1H,
      [
        [3.55, 3.35],
        [-1.6, 3.45],
        [3.65, -1.6]
      ],
      7101
    );

    // Tier 2: Floors 6–7 (2 × 3.6m = 7.2m -> y = 22.38 .. 29.58m), stepped back 1.4m on S & E + Diagrid!
    const t2W = w - 1.5;
    const t2D = d - 1.4;
    const t2CX = cx - 0.65;
    const t2CZ = cz - 0.6;
    const t2Y = t1Y + t1H;
    const t2H = 2 * FLOOR_H;
    const t2Core = createAlignedTowerCore(t2W - 0.16, t2H, t2D - 0.16, 2, 1.46, 8, 10, tower1WinMat);
    t2Core.position.set(t2CX, t2Y + t2H / 2, t2CZ);
    skylineGroup.add(t2Core);
    populateTier3DFacade(t2CX, t2CZ, t2W, t2D, t2Y, 2, 1.46, 1);
    populateTierDiagrid(t2CX, t2CZ, t2W, t2D, t2Y, t2H, 2, 2, 1);
    addCornerEdgeGrazers(t2CX, t2CZ, t2W, t2D, t2Y, t2H);

    // Recessed Mechanical Louver Floor (y = 29.58 .. 31.58m)
    const mechBandY = t2Y + t2H;
    populateMechanicalLouvers(t2CX, t2CZ, t2W - 0.25, t2D - 0.25, mechBandY, 2.0);

    // Upper Sky-Terrace 2 & Golden Penthouse Pavilion (y = 31.58 .. 36.0m)
    const t3Y = mechBandY + 2.0;
    buildSkyTerrace(t2CX, t2CZ, t2W, t2D, t3Y, [[3.05, 2.85]], 7209);
    const t3W = t2W - 1.3;
    const t3D = t2D - 1.2;
    const t3H = 4.42; // Double-height golden crown penthouse up to 36.0m!
    const t3CX = t2CX - 0.4;
    const t3CZ = t2CZ - 0.35;
    const t3Core = createAlignedTowerCore(t3W - 0.14, t3H, t3D - 0.14, 1, 1.46, 8, 10, tower1WinMat);
    t3Core.position.set(t3CX, t3Y + t3H / 2, t3CZ);
    skylineGroup.add(t3Core);
    populateTier3DFacade(t3CX, t3CZ, t3W, t3D, t3Y, 1, 1.46, 1, t3H);
    addCornerEdgeGrazers(t3CX, t3CZ, t3W, t3D, t3Y, t3H);

    // Rooftop Helipad Crown Deck, Chiller Manifolds, Microwave Dish, Spinning Fans, BMU & 5.4m Spire!
    buildRooftopMechanicalAndCrown(t3CX, t3CZ, t3W, t3D, t3Y + t3H, {
      hasSpire: true,
      hasBMU: true,
      hasHelipad: true,
      crownHeight: 1.5,
      accentLed: materials.ledWarm
    });

    addCollider(-21.5, -12.5, -17.5, -9.1);
  }

  // ==========================================================================
  // TOWER 2 (NORTH-CENTER LUXURY RESIDENCES — "AURA RESIDENCES", 30.0m TALL!)
  // Footprint: x ∈ [-11.8, -1.6] (10.2m), z ∈ [-17.4, -9.2] (8.2m)
  // ==========================================================================
  {
    const cx = -6.7;
    const cz = -13.3;
    const w = 10.2;
    const d = 8.2;
    const baseY = SIDEWALK_Y;

    // 4.4m Double-Height Luxury Residential Atrium Podium ("AURA RESIDENCES")
    const podCore = new THREE.Mesh(
      createBeveledBox(w - 0.1, PODIUM_H, d - 0.1, 0.04, 0.015),
      podiumStoneWarm
    );
    podCore.position.set(cx, baseY + PODIUM_H / 2, cz);
    podCore.castShadow = true;
    podCore.receiveShadow = true;
    skylineGroup.add(podCore);

    // Recessed warm bronze-lit colonnade facing South toward AURA CLUB alley
    const atriumGlowMat = new THREE.MeshStandardMaterial({
      color: '#4e3c2d',
      emissive: new THREE.Color('#ffd39a'),
      emissiveIntensity: 0.72,
      roughness: 0.38
    });
    moodTargets.push({ mat: atriumGlowMat, midnight: 0.76, dusk: 0.54, morning: 0.1 });
    const atriumGlass = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 3.65), atriumGlowMat);
    atriumGlass.position.set(cx, baseY + 2.02, cz + d / 2 - 0.02);
    skylineGroup.add(atriumGlass);

    // Illuminated "AURA RESIDENCES" luxury residential canopy sign
    const resSignTex = materials.createSignTexture('AURA RESIDENCES', 'PRIVATE SKY SUITES · CONCIERGE', {
      w: 768,
      h: 128,
      bg: '#161316',
      fg: '#faf3e6',
      accent: '#deb678'
    });
    const resSignMat = new THREE.MeshStandardMaterial({
      map: resSignTex,
      emissiveMap: resSignTex,
      emissive: new THREE.Color('#ffe5bc'),
      emissiveIntensity: 1.2,
      roughness: 0.2,
      toneMapped: false
    });
    moodTargets.push({ mat: resSignMat, midnight: 1.24, dusk: 0.9, morning: 0.2 });
    const resSignMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.48), resSignMat);
    resSignMesh.position.set(cx, baseY + 3.88, cz + d / 2 + 0.28);
    skylineGroup.add(resSignMesh);

    for (let px = cx - 4.5; px <= cx + 4.6; px += 1.5) {
      const col = new THREE.Mesh(
        createBeveledBox(0.28, PODIUM_H, 0.42, 0.02, 0.008),
        materials.obsidianSteel
      );
      col.position.set(px, baseY + PODIUM_H / 2, cz + d / 2 + 0.06);
      skylineGroup.add(col);
    }
    const podCornice = makeHorizontalBevel(w + 0.42, 0.28, d + 0.42, 0.05, 0.015, materials.obsidianSteel);
    podCornice.position.set(cx, baseY + PODIUM_H, cz);
    skylineGroup.add(podCornice);

    /**
     * Builds a 3D cantilevered projecting residential balcony (local +Z projects outward from facade):
     * Beveled architectural slab + brass drip edge + warm recessed soffit downlight dot +
     * tempered glass balustrade (`balustradeGlassMat`) + obsidian posts & brass top handrail +
     * miniature planter box with botanical foliage cards + human-scale lounge chair silhouette!
     */
    const leafPaletteRes = [0x4c7450, 0x3b6141, 0x5c8459, 0x678f60];
    const addCantileveredBalcony = (
      wallX: number,
      floorY: number,
      wallZ: number,
      balW: number,
      balD: number,
      rotY: number,
      withChair: boolean,
      seed: number
    ) => {
      const bg = new THREE.Group();
      bg.position.set(wallX, floorY, wallZ);
      bg.rotation.y = rotY;

      // Beveled cantilevered structural stone/metal slab + brass outer fascia trim
      const slab = makeHorizontalBevel(balW, 0.20, balD, 0.04, 0.012, podiumStoneWarm);
      slab.position.set(0, 0.0, balD / 2);
      bg.add(slab);

      const dripTrim = new THREE.Mesh(
        new THREE.BoxGeometry(balW + 0.02, 0.036, 0.025),
        materials.champagneBrass
      );
      dripTrim.position.set(0, 0.02, balD + 0.008);
      bg.add(dripTrim);

      // Warm recessed soffit downlight dot illuminating balcony below
      const soffitDot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.065, 0.018, 10),
        materials.ledWarm
      );
      soffitDot.position.set(0, -0.104, balD * 0.56);
      bg.add(soffitDot);

      // Tempered glass front & side return balustrades (1.06m tall) + obsidian posts + brass top handrail
      const railH = 1.06;
      const frontGlass = new THREE.Mesh(
        new THREE.BoxGeometry(balW - 0.12, railH - 0.06, 0.026),
        balustradeGlassMat
      );
      frontGlass.position.set(0, 0.10 + (railH - 0.06) / 2, balD - 0.05);
      bg.add(frontGlass);

      const topRailFront = new THREE.Mesh(
        new THREE.BoxGeometry(balW - 0.04, 0.038, 0.052),
        materials.champagneBrass
      );
      topRailFront.position.set(0, 0.10 + railH, balD - 0.05);
      bg.add(topRailFront);

      for (const side of [-1, 1]) {
        const sideGlass = new THREE.Mesh(
          new THREE.BoxGeometry(0.026, railH - 0.06, balD - 0.08),
          balustradeGlassMat
        );
        sideGlass.position.set(side * (balW / 2 - 0.05), 0.10 + (railH - 0.06) / 2, balD / 2 - 0.02);
        bg.add(sideGlass);

        const sideRail = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, 0.038, balD - 0.02),
          materials.champagneBrass
        );
        sideRail.position.set(side * (balW / 2 - 0.05), 0.10 + railH, balD / 2);
        bg.add(sideRail);

        const cornerPost = new THREE.Mesh(
          new THREE.BoxGeometry(0.046, railH + 0.02, 0.046),
          materials.obsidianSteel
        );
        cornerPost.position.set(side * (balW / 2 - 0.05), 0.10 + railH / 2, balD - 0.05);
        bg.add(cornerPost);
      }

      // Miniature architectural balcony planter box + lush botanical foliage cards
      const brand = seededRandom(seed);
      const planterSide = brand() < 0.5 ? -1 : 1;
      const pLocalX = planterSide * (balW * 0.30);
      const pLocalZ = balD * 0.64;
      const planter = makeHorizontalBevel(0.62, 0.34, 0.28, 0.025, 0.008, materials.terracottaDark);
      planter.position.set(pLocalX, 0.27, pLocalZ);
      bg.add(planter);

      // Transform local planter foliage coordinates into world space for shared `foliageCards` InstancedMesh
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      for (let k = 0; k < 3; k++) {
        const lx = pLocalX + (brand() - 0.5) * 0.38;
        const lz = pLocalZ + (brand() - 0.5) * 0.18;
        const wx = wallX + lx * cosR + lz * sinR;
        const wz = wallZ - lx * sinR + lz * cosR;
        foliageCards.push({
          x: wx,
          y: floorY + 0.54 + brand() * 0.18,
          z: wz,
          rx: (brand() - 0.5) * 0.5,
          ry: brand() * Math.PI * 2,
          rz: (brand() - 0.5) * 0.5,
          scale: 0.38 + brand() * 0.16,
          colorHex: leafPaletteRes[Math.floor(brand() * leafPaletteRes.length)]
        });
      }

      // Human-scale low architectural balcony lounge chair silhouette
      if (withChair && balD >= 0.72) {
        const chairG = new THREE.Group();
        chairG.position.set(-planterSide * (balW * 0.22), 0.10, balD * 0.48);
        chairG.rotation.y = planterSide * 0.36;

        const seatFrame = new THREE.Mesh(
          createBeveledBox(0.54, 0.08, 0.56, 0.02, 0.006),
          materials.obsidianSteel
        );
        seatFrame.position.y = 0.28;
        chairG.add(seatFrame);

        const cushion = new THREE.Mesh(
          createBeveledBox(0.50, 0.075, 0.52, 0.02, 0.008),
          materials.smokedWalnut
        );
        cushion.position.y = 0.34;
        chairG.add(cushion);

        const backrest = new THREE.Mesh(
          createBeveledBox(0.50, 0.44, 0.075, 0.02, 0.008),
          materials.smokedWalnut
        );
        backrest.position.set(0, 0.54, -0.22);
        backrest.rotation.x = -0.28;
        chairG.add(backrest);

        bg.add(chairG);
      }

      enableShadows(bg, true, true);
      skylineGroup.add(bg);
    };

    // Tier 1: Floors 1–5 (5 × 3.6m = 18.0m -> y = 4.38 .. 22.38m)
    const t1Y = baseY + PODIUM_H;
    const t1H = 5 * FLOOR_H;
    const t1Core = createAlignedTowerCore(w - 0.16, t1H, d - 0.16, 5, 1.46, 8, 10, tower2WinMat);
    t1Core.position.set(cx, t1Y + t1H / 2, cz);
    skylineGroup.add(t1Core);
    populateTier3DFacade(cx, cz, w, d, t1Y, 5, 1.46, 2);

    // 12 Staggered South Cantilevered Balconies on Tier 1 (wallZ = -9.20, balD = 0.86 -> max Z = -8.34 <= -8.15!)
    const southRowA = [-9.65, -6.70, -3.75];
    const southRowB = [-8.35, -5.05, -2.65];
    for (let fl = 1; fl <= 4; fl++) {
      const by = t1Y + fl * FLOOR_H;
      const xs = fl % 2 === 1 ? southRowA : southRowB;
      xs.forEach((bx, idx) => {
        addCantileveredBalcony(
          bx,
          by,
          cz + d / 2,
          2.36,
          0.86,
          0,
          (fl + idx) % 2 === 0,
          8200 + fl * 31 + idx * 7
        );
      });
    }

    // 4 Staggered East & West Tier 1 Balconies (0.55m deep cleanly within 0.80m inter-tower reveal gaps!)
    addCantileveredBalcony(cx + w / 2, t1Y + 1 * FLOOR_H, -11.35, 2.25, 0.55, Math.PI / 2, false, 8401);
    addCantileveredBalcony(cx + w / 2, t1Y + 3 * FLOOR_H, -15.05, 2.25, 0.55, Math.PI / 2, false, 8417);
    addCantileveredBalcony(cx - w / 2, t1Y + 2 * FLOOR_H, -11.45, 2.25, 0.55, -Math.PI / 2, false, 8433);
    addCantileveredBalcony(cx - w / 2, t1Y + 4 * FLOOR_H, -15.10, 2.25, 0.55, -Math.PI / 2, false, 8449);

    // Setback Sky-Terrace at Floor 5 (y = 22.38m)
    buildSkyTerrace(
      cx,
      cz,
      w,
      d,
      t1Y + t1H,
      [
        [-2.8, 3.38],
        [2.8, 3.38]
      ],
      7315
    );

    // Tier 2: Floors 6–7 (exact 2 × 3.6m glass + 0.42m architectural parapet collar -> 30.0m!)
    const t2W = w - 1.6;
    const t2D = d - 1.6;
    const t2CZ = cz - 0.65;
    const t2Y = t1Y + t1H;
    const t2GlassH = 2 * FLOOR_H;
    const t2Core = createAlignedTowerCore(t2W - 0.16, t2GlassH, t2D - 0.16, 2, 1.46, 8, 10, tower2WinMat);
    t2Core.position.set(cx, t2Y + t2GlassH / 2, t2CZ);
    skylineGroup.add(t2Core);
    populateTier3DFacade(cx, t2CZ, t2W, t2D, t2Y, 2, 1.46, 1);

    // 4 Upper Penthouse Cantilevered Balconies on Tier 2 (South, East & West -> 20 total balconies!)
    addCantileveredBalcony(-8.65, t2Y + FLOOR_H, t2CZ + t2D / 2, 2.68, 0.92, 0, true, 8501);
    addCantileveredBalcony(-4.75, t2Y + FLOOR_H, t2CZ + t2D / 2, 2.68, 0.92, 0, true, 8519);
    addCantileveredBalcony(cx + t2W / 2, t2Y + FLOOR_H, t2CZ + 0.3, 2.48, 0.84, Math.PI / 2, true, 8537);
    addCantileveredBalcony(cx - t2W / 2, t2Y + FLOOR_H, t2CZ - 0.3, 2.48, 0.84, -Math.PI / 2, true, 8553);

    const t2Parapet = makeHorizontalBevel(t2W + 0.25, 0.42, t2D + 0.25, 0.04, 0.012, spandrelMat);
    t2Parapet.position.set(cx, t2Y + t2GlassH + 0.21, t2CZ);
    skylineGroup.add(t2Parapet);

    buildRooftopMechanicalAndCrown(cx, t2CZ, t2W, t2D, t2Y + t2GlassH + 0.42, {
      hasSpire: false,
      hasBMU: false,
      crownHeight: 1.25,
      accentLed: materials.ledCool
    });

    addCollider(-11.9, -1.5, -17.5, -9.1);
  }

  // ==========================================================================
  // TOWER 3 (NE CONTEMPORARY BOUTIQUE TOWER + "NOIR GALLERY" + 2-STORY SKY-LOGGIA — 27.0m!)
  // Footprint: x ∈ [-0.8, +10.8] (11.6m), z ∈ [-17.4, -9.2] (8.2m)
  // ==========================================================================
  {
    const cx = 5.0;
    const cz = -13.3;
    const w = 11.6;
    const d = 8.2;
    const baseY = SIDEWALK_Y;

    // --- 4.4m DOUBLE-HEIGHT "NOIR GALLERY · CONTEMPORARY" STOREFRONT WITH TRUE 3D INTERIOR DEPTH! ---
    const galGroup = new THREE.Group();

    // Solid rear structural half (x ∈ [-0.8, +8.4], z ∈ [-17.4, -9.2])
    const galSolidBack = new THREE.Mesh(
      createBeveledBox(9.2, PODIUM_H, d, 0.03, 0.01),
      podiumStoneDark
    );
    galSolidBack.position.set(3.8, baseY + PODIUM_H / 2, cz);
    galGroup.add(galSolidBack);

    // Recessed 2.4m-deep East Gallery Showcase Box (x ∈ [8.4, 10.8], z ∈ [-17.2, -9.4])
    // Crisp matte-white museum interior wall behind East curtain glass!
    const galleryWallMat = new THREE.MeshStandardMaterial({
      color: '#e8e4dc',
      emissive: new THREE.Color('#ffeed8'),
      emissiveIntensity: 0.42,
      roughness: 0.85
    });
    moodTargets.push({ mat: galleryWallMat, midnight: 0.48, dusk: 0.34, morning: 0.08 });

    const galInteriorWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, PODIUM_H - 0.3, 7.2), galleryWallMat);
    galInteriorWall.position.set(8.46, baseY + PODIUM_H / 2, cz);
    galGroup.add(galInteriorWall);

    // Dark slate gallery interior floor + recessed ceiling slab
    const galFloor = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 7.6), materials.honedBasalt);
    galFloor.position.set(9.6, baseY + 0.06, cz);
    galGroup.add(galFloor);

    const galCeil = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.24, 7.8), podiumStoneDark);
    galCeil.position.set(9.6, baseY + PODIUM_H - 0.12, cz);
    galGroup.add(galCeil);

    // Matte-black ceiling track rail + 7 directional museum track spotlight cans with warm LED optics!
    const galTrackRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 6.8), materials.matteBlackMetal);
    galTrackRail.position.set(9.52, baseY + PODIUM_H - 0.26, cz);
    galGroup.add(galTrackRail);

    const spotStemGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.12, 8);
    const spotCanGeo = new THREE.CylinderGeometry(0.052, 0.048, 0.18, 12);
    const spotOpticGeo = new THREE.CircleGeometry(0.044, 10);
    const spotPositions: [number, number][] = [
      [-2.55, 0.58],
      [-1.75, 0.58],
      [-0.35, 0.58],
      [0.42, 0.58],
      [0.92, -0.22],
      [1.82, 0.58],
      [2.52, 0.58]
    ];
    for (const [szOff, tiltZ] of spotPositions) {
      const spG = new THREE.Group();
      spG.position.set(9.52, baseY + PODIUM_H - 0.34, cz + szOff);
      const stem = new THREE.Mesh(spotStemGeo, materials.matteBlackMetal);
      stem.position.y = 0.05;
      spG.add(stem);

      const canHolder = new THREE.Group();
      canHolder.rotation.z = tiltZ;
      const can = new THREE.Mesh(spotCanGeo, materials.matteBlackMetal);
      canHolder.add(can);
      const optic = new THREE.Mesh(spotOpticGeo, materials.ledWarm);
      optic.rotation.x = Math.PI / 2;
      optic.position.y = -0.092;
      canHolder.add(optic);
      spG.add(canHolder);
      galGroup.add(spG);
    }

    // 3 Physical Framed Contemporary Artworks mounted on gallery wall + tiny brass picture lights!
    ([-2.15, 0.0, 2.15] as const).forEach((dz, idx) => {
      const artFrame = new THREE.Mesh(
        createBeveledBox(0.08, 1.85, 1.42, 0.015, 0.006),
        materials.obsidianSteel
      );
      artFrame.position.set(8.56, baseY + 2.15, cz + dz);
      galGroup.add(artFrame);

      const artTex = createGalleryArtworkTexture(idx as 0 | 1 | 2);
      const artMat = new THREE.MeshStandardMaterial({
        map: artTex,
        emissiveMap: artTex,
        emissive: new THREE.Color('#fff4e2'),
        emissiveIntensity: 0.58,
        roughness: 0.45
      });
      moodTargets.push({ mat: artMat, midnight: 0.62, dusk: 0.45, morning: 0.1 });

      const canvas = new THREE.Mesh(new THREE.PlaneGeometry(1.26, 1.68), artMat);
      canvas.rotation.y = Math.PI / 2;
      canvas.position.set(8.61, baseY + 2.15, cz + dz);
      galGroup.add(canvas);

      // Slim champagne-brass gallery picture lamp bar above each painting
      const picLamp = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.018, 0.72, 8),
        materials.champagneBrass
      );
      picLamp.rotation.x = Math.PI / 2;
      picLamp.position.set(8.78, baseY + 3.18, cz + dz);
      galGroup.add(picLamp);
    });

    // Minimalist Dark Marble Sculptural Plinth + Glowing Brushed-Brass Torus Knot Sculpture inside gallery!
    const plinthBlock = new THREE.Mesh(
      createBeveledBox(0.76, 1.02, 0.76, 0.02, 0.008),
      materials.darkMarble
    );
    plinthBlock.position.set(9.72, baseY + 0.58, cz + 0.9);
    galGroup.add(plinthBlock);

    const sculpture = new THREE.Mesh(
      new THREE.TorusKnotGeometry(0.26, 0.068, 48, 12),
      materials.champagneBrass
    );
    sculpture.position.set(9.72, baseY + 1.44, cz + 0.9);
    galGroup.add(sculpture);

    // Minimalist Black Tufted-Leather Museum Viewing Bench (exact 0.45m human seat height!)
    const benchGroup = new THREE.Group();
    benchGroup.position.set(9.48, baseY + 0.12, cz - 0.65);
    for (const bDz of [-0.66, 0.66]) {
      const sledLeg = new THREE.Mesh(
        createBeveledBox(0.46, 0.34, 0.045, 0.01, 0.004),
        materials.brushedTitanium
      );
      sledLeg.position.set(0, 0.17, bDz);
      benchGroup.add(sledLeg);
    }
    const benchFrame = makeHorizontalBevel(0.50, 0.04, 1.58, 0.02, 0.006, materials.obsidianSteel);
    benchFrame.position.y = 0.35;
    benchGroup.add(benchFrame);
    const benchCushion = makeHorizontalBevel(0.52, 0.11, 1.62, 0.03, 0.012, materials.stitchedLeather);
    benchCushion.position.y = 0.42;
    benchGroup.add(benchCushion);
    galGroup.add(benchGroup);

    // Secondary Museum Glass Display Vitrine with Sculpted Titanium/Brass Artifact
    const vitrineGroup = new THREE.Group();
    vitrineGroup.position.set(9.76, baseY + 0.12, cz - 2.38);
    const vitBase = new THREE.Mesh(
      createBeveledBox(0.58, 0.94, 0.58, 0.02, 0.006),
      materials.darkMarble
    );
    vitBase.position.y = 0.47;
    vitrineGroup.add(vitBase);

    const vitCollar = makeHorizontalBevel(0.60, 0.035, 0.60, 0.015, 0.004, materials.champagneBrass);
    vitCollar.position.y = 0.955;
    vitrineGroup.add(vitCollar);

    const vitArtifactRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.026, 12, 24),
      materials.brushedTitanium
    );
    vitArtifactRing.position.set(0, 1.22, 0);
    vitArtifactRing.rotation.y = 0.65;
    vitrineGroup.add(vitArtifactRing);

    const vitArtifactCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.085, 0),
      materials.champagneBrass
    );
    vitArtifactCore.position.set(0, 1.22, 0);
    vitrineGroup.add(vitArtifactCore);

    const vitGlassHood = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.58, 0.54),
      balustradeGlassMat
    );
    vitGlassHood.position.y = 1.26;
    vitrineGroup.add(vitGlassHood);

    const vitCap = makeHorizontalBevel(0.56, 0.028, 0.56, 0.01, 0.003, materials.obsidianSteel);
    vitCap.position.y = 1.56;
    vitrineGroup.add(vitCap);

    const vitPinSpot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 0.015, 8),
      materials.ledWarm
    );
    vitPinSpot.position.y = 1.545;
    vitrineGroup.add(vitPinSpot);
    galGroup.add(vitrineGroup);

    // East Face Floor-to-Ceiling Gallery Curtain Glass + Human-Scale Mullions + 2.65m Double Doors!
    const eastGlassX = cx + w / 2; // 10.8
    const galMullionZs = [-17.3, -15.4, -13.6, -11.4, -9.3];
    for (const mz of galMullionZs) {
      const m = new THREE.Mesh(
        createBeveledBox(0.14, PODIUM_H, 0.09, 0.008, 0.004),
        materials.obsidianSteel
      );
      m.position.set(eastGlassX, baseY + PODIUM_H / 2, mz);
      galGroup.add(m);
    }
    const doorTransom = new THREE.Mesh(
      createBeveledBox(0.12, 0.1, 2.2, 0.006, 0.004),
      materials.obsidianSteel
    );
    doorTransom.position.set(eastGlassX, baseY + 2.68, -12.5);
    galGroup.add(doorTransom);

    for (const hz of [-12.64, -12.36]) {
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.85, 8),
        materials.champagneBrass
      );
      handle.position.set(eastGlassX + 0.08, baseY + 1.25, hz);
      galGroup.add(handle);
    }

    const eastGalleryGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, PODIUM_H - 0.2, 7.9),
      materials.curtainGlass
    );
    eastGalleryGlass.position.set(eastGlassX, baseY + PODIUM_H / 2, cz);
    galGroup.add(eastGalleryGlass);

    // Cantilevered matte-black steel gallery canopy at exact y = 3.18m facing East Avenue!
    const galCanopy = makeHorizontalBevel(1.15, 0.14, 4.6, 0.03, 0.01, materials.matteBlackMetal);
    galCanopy.position.set(eastGlassX + 0.56, CANOPY_Y, -12.5);
    galGroup.add(galCanopy);

    // Glowing "NOIR GALLERY · CONTEMPORARY" signage on East canopy fascia + vertical corner blade sign!
    const galSignTex = materials.createSignTexture('NOIR GALLERY', 'CONTEMPORARY ART · 24H', {
      w: 1024,
      h: 160,
      bg: '#0e1017',
      fg: '#faf5ea',
      accent: '#e0bc82'
    });
    const galSignMat = new THREE.MeshStandardMaterial({
      map: galSignTex,
      emissiveMap: galSignTex,
      emissive: new THREE.Color('#fff2dc'),
      emissiveIntensity: 1.25,
      roughness: 0.2,
      toneMapped: false
    });
    moodTargets.push({ mat: galSignMat, midnight: 1.3, dusk: 0.95, morning: 0.22 });
    const galFascia = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.52), galSignMat);
    galFascia.rotation.y = Math.PI / 2;
    galFascia.position.set(eastGlassX + 0.08, baseY + 3.72, -12.5);
    galGroup.add(galFascia);

    // Vertical illuminated gallery blade sign on SE corner
    const galBladeTex = createVerticalBladeSignTexture(['N', 'O', 'I', 'R', '·', 'A', 'R', 'T'], {
      bg: '#10131b',
      fg: '#faf4e8',
      accent: '#dfb676',
      sub: 'GALLERY'
    });
    const galBladeMat = new THREE.MeshStandardMaterial({
      map: galBladeTex,
      emissiveMap: galBladeTex,
      emissive: new THREE.Color('#ffe8c4'),
      emissiveIntensity: 1.35,
      roughness: 0.2,
      toneMapped: false
    });
    moodTargets.push({ mat: galBladeMat, midnight: 1.4, dusk: 1.05, morning: 0.25 });

    const galBladeBox = new THREE.Mesh(
      createBeveledBox(0.56, 2.55, 0.14, 0.02, 0.008),
      materials.obsidianSteel
    );
    galBladeBox.position.set(eastGlassX + 0.44, baseY + 3.45, -9.35);
    galGroup.add(galBladeBox);
    for (const side of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 2.42), galBladeMat);
      f.position.set(eastGlassX + 0.44, baseY + 3.45, -9.35 + side * 0.075);
      if (side < 0) f.rotation.y = Math.PI;
      galGroup.add(f);
    }

    const podCornice = makeHorizontalBevel(w + 0.42, 0.28, d + 0.42, 0.05, 0.015, materials.obsidianSteel);
    podCornice.position.set(cx, baseY + PODIUM_H, cz);
    galGroup.add(podCornice);

    enableShadows(galGroup, true, true);
    skylineGroup.add(galGroup);

    /** Adds a deep fluted/chamfered architectural bronze-stone vertical pier + brass reveal spline */
    const addFlutedBronzePier = (
      px: number,
      y0: number,
      pz: number,
      ph: number,
      rotY: number
    ) => {
      const pg = new THREE.Group();
      pg.position.set(px, y0 + ph / 2, pz);
      pg.rotation.y = rotY;

      const mainShaft = new THREE.Mesh(
        createBeveledBox(0.46, ph, 0.44, 0.04, 0.016),
        bronzeStonePierMat
      );
      pg.add(mainShaft);

      // Twin chamfered side flutes for deep architectural shadow relief
      for (const side of [-1, 1]) {
        const flute = new THREE.Mesh(
          createBeveledBox(0.11, ph - 0.08, 0.34, 0.02, 0.008),
          bronzeStonePierMat
        );
        flute.position.set(side * 0.26, 0, -0.03);
        pg.add(flute);
      }

      const brassSpline = new THREE.Mesh(
        new THREE.BoxGeometry(0.042, ph - 0.12, 0.04),
        materials.champagneBrass
      );
      brassSpline.position.set(0, 0, 0.23);
      pg.add(brassSpline);

      enableShadows(pg, true, true);
      skylineGroup.add(pg);
    };

    // --- TIER 1 WITH DRAMATIC 2-STORY RECESSED SE CORNER SKY-LOGGIA CUTOUT (Floors 2–3)! ---
    const t1Y = baseY + PODIUM_H; // 4.38m
    const t1H = 4 * FLOOR_H; // 14.4m -> top at 18.78m

    // Floor 1 (y = 4.38 .. 7.98m): Full footprint base floor supporting the Sky-Loggia terrace above
    const f1Core = createAlignedTowerCore(w - 0.16, FLOOR_H, d - 0.16, 1, 1.45, 8, 10, tower3WinMat);
    f1Core.position.set(cx, t1Y + FLOOR_H / 2, cz);
    skylineGroup.add(f1Core);
    populateTier3DFacade(cx, cz, w, d, t1Y, 1, 1.45, 1);

    // Floors 2–3 (y = 7.98 .. 15.18m, 7.2m tall): Carve out 4.0m × 3.4m SE Sky-Loggia (x ∈ [6.8, 10.8], z ∈ [-12.6, -9.2])!
    const loggiaY = t1Y + FLOOR_H; // 7.98m
    const loggiaH = 2 * FLOOR_H; // 7.2m -> 15.18m
    // West main wing (x ∈ [-0.8, 6.8], w = 7.6, cx = 3.0; z ∈ [-17.4, -9.2], d = 8.2)
    const midWestCore = createAlignedTowerCore(7.6 - 0.14, loggiaH, d - 0.16, 2, 1.45, 8, 10, tower3WinMat);
    midWestCore.position.set(3.0, loggiaY + loggiaH / 2, cz);
    skylineGroup.add(midWestCore);
    populateTier3DFacade(3.0, cz, 7.6, d, loggiaY, 2, 1.45, 1);

    // NE rear wing behind Sky-Loggia (x ∈ [6.65, 10.8], w = 4.15, cx = 8.725; z ∈ [-17.4, -12.6], d = 4.8, cz = -15.0)
    const midNECore = createAlignedTowerCore(4.15 - 0.14, loggiaH, 4.8 - 0.16, 2, 1.45, 8, 10, tower3WinMat);
    midNECore.position.set(8.725, loggiaY + loggiaH / 2, -15.0);
    skylineGroup.add(midNECore);
    populateTier3DFacade(8.725, -15.0, 4.15, 4.8, loggiaY, 2, 1.45, 1);

    // Floor 4 (y = 15.18 .. 18.78m): Full footprint cantilevering cleanly back above the 2-story Sky-Loggia!
    const f4Y = t1Y + 3 * FLOOR_H; // 15.18m
    const f4Core = createAlignedTowerCore(w - 0.16, FLOOR_H, d - 0.16, 1, 1.45, 8, 10, tower3WinMat);
    f4Core.position.set(cx, f4Y + FLOOR_H / 2, cz);
    skylineGroup.add(f4Core);
    populateTier3DFacade(cx, cz, w, d, f4Y, 1, 1.45, 1);

    // --- INSIDE THE 2-STORY SE SKY-LOGGIA (x ∈ [6.8, 10.8], z ∈ [-12.6, -9.2], y ∈ [7.98, 15.18]) ---
    const loggiaGroup = new THREE.Group();
    // Honed basalt terrace paving deck at y = 8.04m
    const loggiaDeck = makeHorizontalBevel(3.96, 0.12, 3.36, 0.03, 0.01, materials.honedBasalt);
    loggiaDeck.position.set(8.8, loggiaY + 0.06, -10.9);
    loggiaGroup.add(loggiaDeck);

    // Warm slatted smoked-walnut ceiling soffit at y = 15.06m + 3 recessed warm LED linear grazers
    const loggiaSoffit = makeHorizontalBevel(3.96, 0.10, 3.36, 0.03, 0.008, materials.smokedWalnut);
    loggiaSoffit.position.set(8.8, loggiaY + loggiaH - 0.06, -10.9);
    loggiaGroup.add(loggiaSoffit);

    for (let sx = 7.25; sx <= 10.35; sx += 0.44) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 3.16), materials.smokedWalnut);
      slat.position.set(sx, loggiaY + loggiaH - 0.14, -10.9);
      loggiaGroup.add(slat);
    }
    for (const lx of [7.65, 8.80, 9.95]) {
      const soffitLed = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.035, 2.75), materials.ledWarm);
      soffitLed.position.set(lx, loggiaY + loggiaH - 0.16, -10.9);
      loggiaGroup.add(soffitLed);
    }

    // Tempered glass perimeter guardrails + brass handrails + warm floor cove LED along South & East loggia edges
    const lgRailH = 1.16;
    const lgGlassSouth = new THREE.Mesh(new THREE.BoxGeometry(3.55, lgRailH, 0.03), balustradeGlassMat);
    lgGlassSouth.position.set(8.68, loggiaY + 0.12 + lgRailH / 2, -9.36);
    loggiaGroup.add(lgGlassSouth);
    const lgRailSouth = new THREE.Mesh(new THREE.BoxGeometry(3.62, 0.045, 0.06), materials.champagneBrass);
    lgRailSouth.position.set(8.68, loggiaY + 0.12 + lgRailH, -9.36);
    loggiaGroup.add(lgRailSouth);
    const lgLedSouth = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.04, 0.045), materials.ledWarm);
    lgLedSouth.position.set(8.68, loggiaY + 0.15, -9.44);
    loggiaGroup.add(lgLedSouth);

    const lgGlassEast = new THREE.Mesh(new THREE.BoxGeometry(0.03, lgRailH, 3.05), balustradeGlassMat);
    lgGlassEast.position.set(10.64, loggiaY + 0.12 + lgRailH / 2, -10.98);
    loggiaGroup.add(lgGlassEast);
    const lgRailEast = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 3.12), materials.champagneBrass);
    lgRailEast.position.set(10.64, loggiaY + 0.12 + lgRailH, -10.98);
    loggiaGroup.add(lgRailEast);
    const lgLedEast = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.04, 2.95), materials.ledWarm);
    lgLedEast.position.set(10.56, loggiaY + 0.15, -10.98);
    loggiaGroup.add(lgLedEast);

    // Sculptural Dark-Marble & Brass Terrace Planter + Glowing 2-Story Sky-Loggia Specimen Tree!
    const lgPlanter = makeHorizontalBevel(1.36, 0.62, 1.36, 0.06, 0.016, materials.darkMarble);
    lgPlanter.position.set(8.95, loggiaY + 0.42, -10.75);
    loggiaGroup.add(lgPlanter);
    const lgPlanterRim = makeHorizontalBevel(1.42, 0.045, 1.42, 0.06, 0.01, materials.champagneBrass);
    lgPlanterRim.position.set(8.95, loggiaY + 0.74, -10.75);
    loggiaGroup.add(lgPlanterRim);

    for (const [ux, uz] of [
      [8.62, -10.45],
      [9.28, -11.05]
    ]) {
      const uplight = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.075, 0.025, 10),
        materials.ledWarm
      );
      uplight.position.set(ux, loggiaY + 0.75, uz);
      loggiaGroup.add(uplight);
    }

    const loggiaTree = buildBranchedStreetTree(
      8.95,
      loggiaY + 0.72,
      -10.75,
      0.94,
      7599,
      false,
      materials,
      foliageCards
    );
    loggiaGroup.add(loggiaTree);
    enableShadows(loggiaGroup, true, true);
    skylineGroup.add(loggiaGroup);

    // Deep Fluted / Chamfered Architectural Bronze-Stone Vertical Piers across Tier 1 (including dramatic SE Sky-Loggia column!)
    for (const px of [-0.62, 2.25, 5.15, 6.82]) {
      addFlutedBronzePier(px, t1Y, cz + d / 2 + 0.14, t1H, 0);
    }
    // Soaring SE Corner Chamfered Bronze-Stone Pier rising continuously through the 2-story Sky-Loggia!
    addFlutedBronzePier(10.66, t1Y, -9.34, t1H, Math.PI / 4);
    for (const pz of [-12.62, -15.0, -17.22]) {
      addFlutedBronzePier(cx + w / 2 + 0.14, t1Y, pz, t1H, Math.PI / 2);
    }

    // Setback Sky-Terrace at Floor 4 (y = 18.78m)
    buildSkyTerrace(
      cx,
      cz,
      w,
      d,
      t1Y + t1H,
      [
        [4.95, 3.4],
        [5.0, -1.8],
        [-2.5, 3.45]
      ],
      7501
    );

    // Tier 2: Floors 5–6 (exact 2 × 3.6m glass + 1.02m architectural crown parapet collar -> 27.0m!)
    const t2W = w - 2.0;
    const t2D = d - 1.5;
    const t2CX = cx - 0.65;
    const t2CZ = cz - 0.55;
    const t2Y = t1Y + t1H;
    const t2GlassH = 2 * FLOOR_H;
    const t2Core = createAlignedTowerCore(t2W - 0.16, t2GlassH, t2D - 0.16, 2, 1.45, 8, 10, tower3WinMat);
    t2Core.position.set(t2CX, t2Y + t2GlassH / 2, t2CZ);
    skylineGroup.add(t2Core);
    populateTier3DFacade(t2CX, t2CZ, t2W, t2D, t2Y, 2, 1.45, 1);

    // Upper Tier 2 matching fluted bronze-stone piers
    for (const px of [t2CX - t2W / 2 + 0.18, t2CX, t2CX + t2W / 2 - 0.18]) {
      addFlutedBronzePier(px, t2Y, t2CZ + t2D / 2 + 0.12, t2GlassH + 0.9, 0);
    }
    for (const pz of [t2CZ - t2D / 2 + 0.22, t2CZ + t2D / 2 - 0.22]) {
      addFlutedBronzePier(t2CX + t2W / 2 + 0.12, t2Y, pz, t2GlassH + 0.9, Math.PI / 2);
    }

    const t3Parapet = makeHorizontalBevel(t2W + 0.28, 1.02, t2D + 0.28, 0.04, 0.015, spandrelMat);
    t3Parapet.position.set(t2CX, t2Y + t2GlassH + 0.51, t2CZ);
    skylineGroup.add(t3Parapet);

    buildRooftopMechanicalAndCrown(t2CX, t2CZ, t2W, t2D, t2Y + t2GlassH + 1.02, {
      hasSpire: false,
      hasBMU: true,
      crownHeight: 1.35,
      accentLed: materials.ledAmber
    });

    addCollider(-0.9, 10.9, -17.5, -9.1);
  }

  // ==========================================================================
  // TOWER 4 (WEST FLANK BOUTIQUE LOFT TOWER + "KINETIC ROASTERY" — 24.0m!)
  // Footprint: x ∈ [-21.4, -12.6] (8.8m), z ∈ [-8.4, +7.8] (16.2m)
  // ==========================================================================
  {
    const cx = -17.0;
    const cz = -0.3;
    const w = 8.8;
    const d = 16.2;
    const baseY = SIDEWALK_Y;
    const southFaceZ = cz + d / 2; // +7.8
    const eastFaceX = cx + w / 2; // -12.6

    // --- 4.4m DOUBLE-HEIGHT "KINETIC ROASTERY · COFFEE" WITH REAL 3D ESPRESSO BAR INTERIOR! ---
    const cafeGroup = new THREE.Group();

    // Solid north/west structural core behind recessed cafe interior
    const cafeBackCore = new THREE.Mesh(
      createBeveledBox(w, PODIUM_H, 10.4, 0.03, 0.01),
      podiumStoneDark
    );
    cafeBackCore.position.set(cx, baseY + PODIUM_H / 2, -3.2);
    cafeGroup.add(cafeBackCore);

    const cafeWestWall = new THREE.Mesh(
      createBeveledBox(0.38, PODIUM_H, 5.8, 0.02, 0.008),
      podiumStoneDark
    );
    cafeWestWall.position.set(-21.2, baseY + PODIUM_H / 2, 4.9);
    cafeGroup.add(cafeWestWall);

    // Warm Cafe Interior Shell (x ∈ [-21.0, -12.6], z ∈ [2.0, 7.8])
    const cafeInteriorWallMat = new THREE.MeshStandardMaterial({
      color: '#4e3522',
      emissive: new THREE.Color('#ffbe74'),
      emissiveIntensity: 0.45,
      roughness: 0.72
    });
    moodTargets.push({ mat: cafeInteriorWallMat, midnight: 0.52, dusk: 0.36, morning: 0.08 });

    const cafeBackWall = new THREE.Mesh(new THREE.BoxGeometry(8.2, PODIUM_H - 0.2, 0.16), cafeInteriorWallMat);
    cafeBackWall.position.set(-16.9, baseY + PODIUM_H / 2, 2.08);
    cafeGroup.add(cafeBackWall);

    // Warm walnut floor & slatted acoustic timber ceiling visible through double-height glass!
    const cafeFloor = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.1, 5.8), materials.walnutFloor);
    cafeFloor.position.set(-16.8, baseY + 0.05, 4.9);
    cafeGroup.add(cafeFloor);

    const cafeCeil = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.24, 5.8), materials.smokedWalnut);
    cafeCeil.position.set(-16.8, baseY + PODIUM_H - 0.12, 4.9);
    cafeGroup.add(cafeCeil);

    // Slatted timber ceiling ribs
    for (let rx = -20.5; rx <= -13.1; rx += 0.48) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 5.4), materials.smokedWalnut);
      rib.position.set(rx, baseY + PODIUM_H - 0.3, 4.9);
      cafeGroup.add(rib);
    }

    // Real 3D Espresso Bar Counter (0.95m tall — exact human scale!)
    const barCounter = new THREE.Mesh(
      createBeveledBox(5.2, 0.95, 0.85, 0.03, 0.01),
      materials.smokedWalnut
    );
    barCounter.position.set(-16.8, baseY + 0.52, 4.45);
    cafeGroup.add(barCounter);

    const barMarbleTop = makeHorizontalBevel(5.32, 0.055, 0.96, 0.03, 0.008, materials.darkMarble);
    barMarbleTop.position.set(-16.8, baseY + 1.02, 4.45);
    cafeGroup.add(barMarbleTop);

    // Gleaming Twin-Group Chrome Espresso Machine + Twin Bean Grinders + Brass Pour-Over Drip Rack
    const espressoBody = new THREE.Mesh(
      createBeveledBox(1.05, 0.48, 0.52, 0.03, 0.01),
      materials.chromePolished
    );
    espressoBody.position.set(-16.5, baseY + 1.28, 4.42);
    cafeGroup.add(espressoBody);

    for (const gx of [-17.45, -17.82]) {
      const grinderBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.11, 0.28, 12),
        materials.matteBlackMetal
      );
      grinderBase.position.set(gx, baseY + 1.19, 4.44);
      cafeGroup.add(grinderBase);
      const hopper = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.055, 0.22, 12),
        balustradeGlassMat
      );
      hopper.position.set(gx, baseY + 1.44, 4.44);
      cafeGroup.add(hopper);
    }

    const pourOverBar = createTubeStrut(
      [
        [-15.65, baseY + 1.05, 4.48],
        [-15.65, baseY + 1.42, 4.48],
        [-14.85, baseY + 1.42, 4.48],
        [-14.85, baseY + 1.05, 4.48]
      ],
      0.016,
      materials.champagneBrass,
      10,
      6
    );
    cafeGroup.add(pourOverBar);

    // Twin 3-Tier Backlit Espresso Wall Shelving Units + 18 Physical Specialty Coffee Canisters!
    const canisterBodyGeo = new THREE.CylinderGeometry(0.072, 0.072, 0.21, 12);
    const canisterLidGeo = new THREE.CylinderGeometry(0.076, 0.076, 0.032, 12);
    for (const shelfCX of [-19.35, -14.25]) {
      // Vertical black-steel wall standards
      for (const sxOff of [-0.74, 0.74]) {
        const upright = new THREE.Mesh(
          new THREE.BoxGeometry(0.04, 1.42, 0.05),
          materials.obsidianSteel
        );
        upright.position.set(shelfCX + sxOff, baseY + 1.88, 2.22);
        cafeGroup.add(upright);
      }
      // 3 Floating walnut shelves + warm recessed LED cove strips + 3 canisters per shelf
      [1.34, 1.84, 2.34].forEach((sy, tierIdx) => {
        const plank = makeHorizontalBevel(1.68, 0.045, 0.34, 0.015, 0.005, materials.smokedWalnut);
        plank.position.set(shelfCX, baseY + sy, 2.34);
        cafeGroup.add(plank);

        const shelfLed = new THREE.Mesh(
          new THREE.BoxGeometry(1.56, 0.022, 0.03),
          materials.ledWarm
        );
        shelfLed.position.set(shelfCX, baseY + sy + 0.025, 2.21);
        cafeGroup.add(shelfLed);

        [-0.48, 0.0, 0.48].forEach((cxOff, cIdx) => {
          const canMatChoice =
            (tierIdx + cIdx) % 3 === 0
              ? materials.champagneBrass
              : (tierIdx + cIdx) % 3 === 1
                ? materials.matteBlackMetal
                : briseSoleilBronzeMat;
          const canBody = new THREE.Mesh(canisterBodyGeo, canMatChoice);
          canBody.position.set(shelfCX + cxOff, baseY + sy + 0.128, 2.36);
          cafeGroup.add(canBody);

          const canLid = new THREE.Mesh(canisterLidGeo, materials.champagneBrass);
          canLid.position.set(shelfCX + cxOff, baseY + sy + 0.245, 2.36);
          cafeGroup.add(canLid);
        });
      });
    }

    // 4 Human-Scale Leather & Brass Counter Barstools (exact 0.68m seat height along bar counter z = 5.24!)
    const stoolLegGeo = new THREE.CylinderGeometry(0.013, 0.011, 0.66, 8);
    const stoolRingGeo = new THREE.TorusGeometry(0.155, 0.011, 6, 18);
    stoolRingGeo.rotateX(Math.PI / 2);
    for (const bsX of [-18.45, -17.35, -16.25, -15.15]) {
      const sg = new THREE.Group();
      sg.position.set(bsX, baseY + 0.10, 5.24);

      for (const lx of [-0.14, 0.14]) {
        for (const lz of [-0.14, 0.14]) {
          const leg = new THREE.Mesh(stoolLegGeo, materials.obsidianSteel);
          leg.position.set(lx, 0.33, lz);
          sg.add(leg);
        }
      }
      const footRing = new THREE.Mesh(stoolRingGeo, materials.champagneBrass);
      footRing.position.y = 0.23;
      sg.add(footRing);

      const seat = new THREE.Mesh(
        new THREE.CylinderGeometry(0.19, 0.18, 0.065, 18),
        materials.stitchedLeather
      );
      seat.position.y = 0.67;
      sg.add(seat);

      const lowBack = new THREE.Mesh(
        createBeveledBox(0.32, 0.14, 0.042, 0.015, 0.006),
        materials.smokedWalnut
      );
      lowBack.position.set(0, 0.78, 0.17);
      lowBack.rotation.x = 0.14;
      sg.add(lowBack);

      cafeGroup.add(sg);
    }

    const menuTex = materials.createSignTexture('KINETIC ROASTERY', 'POUR OVER · SINGLE ORIGIN · ESPRESSO', {
      w: 768,
      h: 224,
      bg: '#1c1510',
      fg: '#ffefd6',
      accent: '#e8b872'
    });
    const menuMat = new THREE.MeshStandardMaterial({
      map: menuTex,
      emissiveMap: menuTex,
      emissive: new THREE.Color('#ffda9e'),
      emissiveIntensity: 1.15,
      roughness: 0.25
    });
    moodTargets.push({ mat: menuMat, midnight: 1.2, dusk: 0.9, morning: 0.22 });
    const menuBoard = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.92), menuMat);
    menuBoard.position.set(-16.8, baseY + 2.55, 2.2);
    cafeGroup.add(menuBoard);

    // 5 Glowing Hanging Brass Pendant Globes inside the cafe
    const pendantCordGeo = new THREE.CylinderGeometry(0.01, 0.01, 1.45, 6);
    const pendantDomeGeo = new THREE.ConeGeometry(0.14, 0.12, 12);
    const pendantBulbGeo = new THREE.SphereGeometry(0.085, 12, 10);
    for (let px = -19.2; px <= -14.4; px += 1.2) {
      const cord = new THREE.Mesh(pendantCordGeo, materials.matteBlackMetal);
      cord.position.set(px, baseY + 3.4, 5.2);
      cafeGroup.add(cord);
      const shade = new THREE.Mesh(pendantDomeGeo, materials.champagneBrass);
      shade.position.set(px, baseY + 2.66, 5.2);
      cafeGroup.add(shade);
      const bulb = new THREE.Mesh(pendantBulbGeo, materials.ledWarm);
      bulb.position.set(px, baseY + 2.57, 5.2);
      cafeGroup.add(bulb);
    }

    // South & East Floor-to-Ceiling Cafe Storefront Curtain Glass + 2.65m Double Doors!
    for (let mx = -21.0; mx <= -12.6; mx += 1.68) {
      const m = new THREE.Mesh(
        createBeveledBox(0.09, PODIUM_H, 0.14, 0.008, 0.004),
        materials.obsidianSteel
      );
      m.position.set(mx, baseY + PODIUM_H / 2, southFaceZ);
      cafeGroup.add(m);
    }
    const cafeDoorHeader = new THREE.Mesh(
      createBeveledBox(1.85, 0.1, 0.14, 0.006, 0.004),
      materials.obsidianSteel
    );
    cafeDoorHeader.position.set(-15.1, baseY + 2.68, southFaceZ);
    cafeGroup.add(cafeDoorHeader);

    for (const hx of [-15.22, -14.98]) {
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.82, 8),
        materials.champagneBrass
      );
      handle.position.set(hx, baseY + 1.24, southFaceZ + 0.08);
      cafeGroup.add(handle);
    }

    const cafeGlassSouth = new THREE.Mesh(
      new THREE.BoxGeometry(8.5, PODIUM_H - 0.16, 0.02),
      materials.curtainGlass
    );
    cafeGlassSouth.position.set(-16.85, baseY + PODIUM_H / 2, southFaceZ);
    cafeGroup.add(cafeGlassSouth);

    const cafeGlassEast = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, PODIUM_H - 0.16, 5.7),
      materials.curtainGlass
    );
    cafeGlassEast.position.set(eastFaceX, baseY + PODIUM_H / 2, 4.9);
    cafeGroup.add(cafeGlassEast);

    // Matching vertical mullions along East glass storefront of KINETIC ROASTERY
    for (const mz of [2.12, 3.98, 5.85, 7.72]) {
      const m = new THREE.Mesh(
        createBeveledBox(0.14, PODIUM_H, 0.09, 0.008, 0.004),
        materials.obsidianSteel
      );
      m.position.set(eastFaceX, baseY + PODIUM_H / 2, mz);
      cafeGroup.add(m);
    }

    // Subtle Warm Up/Down Architectural Brass Cylinder Wall Sconces on Storefront & Patio Pilasters!
    const sconceBodyGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.28, 12);
    const sconceCapGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.02, 10);
    const addPatioWallSconce = (sx: number, sy: number, sz: number, outX: number, outZ: number) => {
      const scG = new THREE.Group();
      scG.position.set(sx + outX * 0.08, sy, sz + outZ * 0.08);
      const backBracket = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.06, 0.08),
        materials.obsidianSteel
      );
      backBracket.position.set(-outX * 0.04, 0, -outZ * 0.04);
      scG.add(backBracket);
      scG.add(new THREE.Mesh(sconceBodyGeo, materials.champagneBrass));
      for (const endSide of [-1, 1]) {
        const lens = new THREE.Mesh(sconceCapGeo, materials.ledWarm);
        lens.position.y = endSide * 0.142;
        scG.add(lens);
      }
      cafeGroup.add(scG);
    };
    for (const scX of [-21.0, -17.64, -15.96, -12.64]) {
      addPatioWallSconce(scX, baseY + 2.18, southFaceZ + 0.04, 0, 1);
    }
    for (const scZ of [2.12, 5.85, -0.8, -4.4]) {
      addPatioWallSconce(eastFaceX + 0.04, baseY + 2.18, scZ, 1, 0);
    }

    // Cantilevered matte-black steel canopy at exact y = 3.18m (matching AURA CLUB canopy!)
    const cafeCanopy = makeHorizontalBevel(8.6, 0.14, 1.35, 0.03, 0.012, materials.matteBlackMetal);
    cafeCanopy.position.set(-16.9, CANOPY_Y, southFaceZ + 0.66);
    cafeGroup.add(cafeCanopy);

    const cafeSoffit = makeHorizontalBevel(8.3, 0.025, 1.15, 0.02, 0.004, materials.smokedWalnut);
    cafeSoffit.position.set(-16.9, CANOPY_Y - 0.072, southFaceZ + 0.66);
    cafeGroup.add(cafeSoffit);

    const cafeCanopyLed = new THREE.Mesh(new THREE.BoxGeometry(8.1, 0.02, 0.05), materials.ledWarm);
    cafeCanopyLed.position.set(-16.9, CANOPY_Y - 0.086, southFaceZ + 0.92);
    cafeGroup.add(cafeCanopyLed);

    // Glowing "KINETIC ROASTERY · COFFEE" canopy fascia signage
    const cafeSignTex = materials.createSignTexture('KINETIC ROASTERY', 'SPECIALTY COFFEE · BAKERY', {
      w: 1024,
      h: 160,
      bg: '#120f0d',
      fg: '#fff3df',
      accent: '#e6ba78'
    });
    const cafeSignMat = new THREE.MeshStandardMaterial({
      map: cafeSignTex,
      emissiveMap: cafeSignTex,
      emissive: new THREE.Color('#ffdfa8'),
      emissiveIntensity: 1.35,
      roughness: 0.2,
      toneMapped: false
    });
    moodTargets.push({ mat: cafeSignMat, midnight: 1.4, dusk: 1.05, morning: 0.22 });
    const cafeFascia = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.56), cafeSignMat);
    cafeFascia.position.set(-16.9, baseY + 3.74, southFaceZ + 0.06);
    cafeGroup.add(cafeFascia);

    // Vertical Illuminated Blade Sign ("KINETIC COFFEE") on SE corner with steel brackets!
    const cafeBladeTex = createVerticalBladeSignTexture(['K', 'I', 'N', 'E', 'T', 'I', 'C'], {
      bg: '#18120e',
      fg: '#ffedd2',
      accent: '#eab86e',
      sub: 'COFFEE'
    });
    const cafeBladeMat = new THREE.MeshStandardMaterial({
      map: cafeBladeTex,
      emissiveMap: cafeBladeTex,
      emissive: new THREE.Color('#ffd48e'),
      emissiveIntensity: 1.45,
      roughness: 0.2,
      toneMapped: false
    });
    moodTargets.push({ mat: cafeBladeMat, midnight: 1.5, dusk: 1.15, morning: 0.25 });

    const bladeX = eastFaceX + 0.42;
    const bladeZ = southFaceZ - 0.25;
    for (const by of [2.5, 4.4]) {
      const bracket = new THREE.Mesh(
        createBeveledBox(0.55, 0.06, 0.06, 0.008, 0.003),
        materials.obsidianSteel
      );
      bracket.position.set(eastFaceX + 0.22, baseY + by, bladeZ);
      cafeGroup.add(bracket);
    }
    const cafeBladeBody = new THREE.Mesh(
      createBeveledBox(0.58, 2.75, 0.14, 0.025, 0.008),
      materials.obsidianSteel
    );
    cafeBladeBody.position.set(bladeX, baseY + 3.45, bladeZ);
    cafeGroup.add(cafeBladeBody);

    for (const side of [-1, 1]) {
      const bf = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 2.6), cafeBladeMat);
      bf.position.set(bladeX, baseY + 3.45, bladeZ + side * 0.076);
      if (side < 0) bf.rotation.y = Math.PI;
      cafeGroup.add(bf);
    }

    // Sidewalk Marble Bistro Tables, 0.45m Chairs & Patio Umbrellas!
    const bistroCoords: [number, number, boolean][] = [
      [-19.1, 8.78, true],
      [-16.4, 8.78, false],
      [-13.8, 8.78, true]
    ];
    for (const [bx, bz, hasUmb] of bistroCoords) {
      const bistro = createCafeBistroSet(materials, hasUmb, moodTargets);
      bistro.position.set(bx, baseY, bz);
      cafeGroup.add(bistro);
    }
    addCollider(-19.9, -13.0, 8.15, 9.45);

    const podCornice = makeHorizontalBevel(w + 0.42, 0.28, d + 0.42, 0.05, 0.015, materials.obsidianSteel);
    podCornice.position.set(cx, baseY + PODIUM_H, cz);
    cafeGroup.add(podCornice);

    enableShadows(cafeGroup, true, true);
    skylineGroup.add(cafeGroup);

    /**
     * Populates warm bronze vertical Brise-Soleil sun-breaker louver screens into `bronzeLouvers`
     * (1 single InstancedMesh!) across alternating architectural bays on Tower 4!
     */
    const addBriseSoleilBayScreen = (
      bx: number,
      y0: number,
      bz: number,
      bayWidth: number,
      screenH: number,
      facingEast: boolean
    ) => {
      const bladeCount = 5;
      for (let i = 0; i < bladeCount; i++) {
        const off = ((i + 0.5) / bladeCount - 0.5) * (bayWidth - 0.22);
        if (facingEast) {
          bronzeLouvers.push({
            x: bx + 0.22,
            y: y0 + screenH / 2,
            z: bz + off,
            sx: 0.16,
            sy: screenH - 0.26,
            sz: 0.042,
            ry: 0.58
          });
        } else {
          bronzeLouvers.push({
            x: bx + off,
            y: y0 + screenH / 2,
            z: bz + 0.22,
            sx: 0.042,
            sy: screenH - 0.26,
            sz: 0.16,
            ry: -0.58
          });
        }
      }
      // Top & bottom bronze architectural outrigger tie-bars
      for (const ty of [y0 + 0.16, y0 + screenH - 0.16]) {
        if (facingEast) {
          bronzeLouvers.push({
            x: bx + 0.14,
            y: ty,
            z: bz,
            sx: 0.24,
            sy: 0.048,
            sz: bayWidth - 0.12
          });
        } else {
          bronzeLouvers.push({
            x: bx,
            y: ty,
            z: bz + 0.14,
            sx: bayWidth - 0.12,
            sy: 0.048,
            sz: 0.24
          });
        }
      }
    };

    /** Builds industrial-chic matte-steel balcony catwalks + knee braces + Juliette railings (local +Z out) */
    const addLoftSteelCatwalk = (
      wx: number,
      fy: number,
      wz: number,
      catW: number,
      catD: number,
      rotY: number
    ) => {
      const cg = new THREE.Group();
      cg.position.set(wx, fy, wz);
      cg.rotation.y = rotY;

      // Steel channel catwalk deck + diagonal structural knee-brace brackets
      const deck = makeHorizontalBevel(catW, 0.11, catD, 0.02, 0.008, materials.obsidianSteel);
      deck.position.set(0, 0, catD / 2);
      cg.add(deck);

      const bracketCount = Math.max(2, Math.round(catW / 1.8));
      for (let i = 0; i <= bracketCount; i++) {
        const kx = -catW / 2 + 0.18 + (i / bracketCount) * (catW - 0.36);
        const knee = new THREE.Mesh(
          new THREE.BoxGeometry(0.045, 0.42, 0.045),
          materials.obsidianSteel
        );
        knee.position.set(kx, -0.18, catD * 0.48);
        knee.rotation.x = 0.76;
        cg.add(knee);

        const post = new THREE.Mesh(
          new THREE.BoxGeometry(0.038, 1.04, 0.038),
          materials.obsidianSteel
        );
        post.position.set(kx, 0.56, catD - 0.035);
        cg.add(post);
      }

      // Horizontal Juliette steel tension rods + brushed champagne-brass top handrail
      for (const ry of [0.34, 0.62, 0.88]) {
        const rod = new THREE.Mesh(
          new THREE.BoxGeometry(catW - 0.06, 0.018, 0.018),
          materials.obsidianSteel
        );
        rod.position.set(0, ry, catD - 0.035);
        cg.add(rod);
      }
      const brassTop = new THREE.Mesh(
        new THREE.BoxGeometry(catW - 0.02, 0.036, 0.048),
        materials.champagneBrass
      );
      brassTop.position.set(0, 1.08, catD - 0.035);
      cg.add(brassTop);

      // Side return bars
      for (const side of [-1, 1]) {
        const sideTop = new THREE.Mesh(
          new THREE.BoxGeometry(0.044, 0.036, catD),
          materials.champagneBrass
        );
        sideTop.position.set(side * (catW / 2 - 0.03), 1.08, catD / 2);
        cg.add(sideTop);
      }

      enableShadows(cg, true, true);
      skylineGroup.add(cg);
    };

    // Tier 1: Floors 1–3 (3 × 3.6m = 10.8m -> y = 4.38 .. 15.18m)
    const t1Y = baseY + PODIUM_H;
    const t1H = 3 * FLOOR_H;
    const t1Core = createAlignedTowerCore(w - 0.16, t1H, d - 0.16, 3, 1.48, 8, 10, tower4WinMat);
    t1Core.position.set(cx, t1Y + t1H / 2, cz);
    skylineGroup.add(t1Core);
    populateTier3DFacade(cx, cz, w, d, t1Y, 3, 1.48, 1);

    // Alternating Warm Bronze Vertical Brise-Soleil Sun-Breaker Screens on East & South faces of Tier 1
    for (let fl = 0; fl < 3; fl++) {
      const fy = t1Y + fl * FLOOR_H;
      const eastBays = fl % 2 === 0 ? [-6.18, -1.76, 2.66, 7.06] : [-4.71, -0.29, 4.13];
      for (const bz of eastBays) {
        addBriseSoleilBayScreen(eastFaceX, fy, bz, 1.42, FLOOR_H, true);
      }
      const southBays = fl % 2 === 0 ? [-19.93, -17.0, -14.07] : [-18.46, -15.53];
      for (const bx of southBays) {
        addBriseSoleilBayScreen(bx, fy, southFaceZ, 1.42, FLOOR_H, false);
      }
    }

    // Architectural Steel Balcony Catwalks / Juliette Railings on Boutique Loft Floors (x <= -12.10, 100% outside gym!)
    addLoftSteelCatwalk(-17.0, t1Y + FLOOR_H, southFaceZ, 5.6, 0.50, 0);
    addLoftSteelCatwalk(-17.0, t1Y + 2 * FLOOR_H, southFaceZ, 5.6, 0.50, 0);
    addLoftSteelCatwalk(eastFaceX, t1Y + FLOOR_H, 3.4, 5.8, 0.48, Math.PI / 2);
    addLoftSteelCatwalk(eastFaceX, t1Y + 2 * FLOOR_H, -3.2, 5.8, 0.48, Math.PI / 2);

    // Setback Sky-Terrace at Floor 3 (y = 15.18m)
    buildSkyTerrace(
      cx,
      cz,
      w,
      d,
      t1Y + t1H,
      [
        [3.65, 7.1],
        [-1.5, 7.1],
        [3.75, 1.4],
        [3.75, -3.6]
      ],
      7701
    );

    // Tier 2: Floors 4–5 (exact 2 × 3.6m glass + 1.62m architectural parapet collar -> 24.0m!)
    const t2W = w - 1.5;
    const t2D = d - 2.6;
    const t2CX = cx - 0.55;
    const t2CZ = cz - 0.9;
    const t2Y = t1Y + t1H;
    const t2GlassH = 2 * FLOOR_H;
    const t2Core = createAlignedTowerCore(t2W - 0.16, t2GlassH, t2D - 0.16, 2, 1.48, 8, 10, tower4WinMat);
    t2Core.position.set(t2CX, t2Y + t2GlassH / 2, t2CZ);
    skylineGroup.add(t2Core);
    populateTier3DFacade(t2CX, t2CZ, t2W, t2D, t2Y, 2, 1.48, 1);

    // Upper Tier 2 Brise-Soleil bronze louver bays + upper loft Juliette catwalks
    for (const bz of [-5.2, -0.8, 3.6]) {
      addBriseSoleilBayScreen(t2CX + t2W / 2, t2Y, bz, 1.42, t2GlassH, true);
    }
    for (const bx of [-19.4, -15.7]) {
      addBriseSoleilBayScreen(bx, t2Y, t2CZ + t2D / 2, 1.42, t2GlassH, false);
    }
    addLoftSteelCatwalk(t2CX, t2Y + FLOOR_H, t2CZ + t2D / 2, 4.6, 0.52, 0);
    addLoftSteelCatwalk(t2CX + t2W / 2, t2Y + FLOOR_H, t2CZ + 1.2, 4.8, 0.50, Math.PI / 2);

    const t4Parapet = makeHorizontalBevel(t2W + 0.28, 1.62, t2D + 0.28, 0.04, 0.015, spandrelMat);
    t4Parapet.position.set(t2CX, t2Y + t2GlassH + 0.81, t2CZ);
    skylineGroup.add(t4Parapet);

    buildRooftopMechanicalAndCrown(t2CX, t2CZ, t2W, t2D, t2Y + t2GlassH + 1.62, {
      hasSpire: false,
      hasBMU: false,
      crownHeight: 1.2,
      accentLed: materials.ledWarm
    });

    addCollider(-21.5, -12.5, -8.5, 7.9);
  }

  // --- BAKE ALL 4 SKYSCRAPERS' 3D SPANDRELS, FINS, TRIMS, LOUVERS, DIAGRID & BRISE-SOLEIL INTO ULTRA-LEAN INSTANCED MESHES! ---
  const buildInstancedBoxes = (
    list: BoxInstance[],
    mat: THREE.Material,
    castShadow: boolean
  ): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, Math.max(1, list.length));
    list.forEach((b, i) => {
      tmpDummy.position.set(b.x, b.y, b.z);
      tmpDummy.rotation.set(b.rx ?? 0, b.ry ?? 0, b.rz ?? 0);
      tmpDummy.scale.set(b.sx, b.sy, b.sz);
      tmpDummy.updateMatrix();
      mesh.setMatrixAt(i, tmpDummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    return mesh;
  };

  skylineGroup.add(buildInstancedBoxes(spandrelLedges, spandrelMat, true));
  skylineGroup.add(buildInstancedBoxes(verticalFins, finMat, true));
  skylineGroup.add(buildInstancedBoxes(metallicTrims, materials.champagneBrass, false));
  skylineGroup.add(buildInstancedBoxes(louverBlades, louverMat, false));
  skylineGroup.add(buildInstancedBoxes(diagridStruts, diagridSteelMat, true));
  skylineGroup.add(buildInstancedBoxes(bronzeLouvers, briseSoleilBronzeMat, true));

  group.add(skylineGroup);

  // ==========================================================================
  // 3. HERO PARKED GT SPORTS COUPE + 2 PHYSICS-DRIVEN GLIDING AVENUE VEHICLES
  // ==========================================================================
  const vehiclesGroup = new THREE.Group();
  vehiclesGroup.name = 'MetropolisVehicles';

  const heroCoupe = buildHeroGTCoupe(materials, moodTargets);
  heroCoupe.group.position.set(-0.8, ROAD_ASPHALT_Y + 0.004, 11.15);
  vehiclesGroup.add(heroCoupe.group);
  addCollider(-3.25, 1.65, 10.05, 12.25);

  // Physics Vehicle 1: Executive Luxury Sedan gliding West -> East along South lane z = 14.8
  const sedanVehicle = buildPhysicsTrafficVehicle('sedan', materials, moodTargets);
  sedanVehicle.pos = -14.0;
  sedanVehicle.velocity = 6.2;
  sedanVehicle.root.position.set(sedanVehicle.pos, ROAD_ASPHALT_Y + 0.004, 14.8);
  vehiclesGroup.add(sedanVehicle.root);

  // Physics Vehicle 2: Sleek Urban EV SUV / Taxi gliding North -> South along East lane x = 17.5
  const suvVehicle = buildPhysicsTrafficVehicle('ev_suv', materials, moodTargets);
  suvVehicle.pos = -11.5;
  suvVehicle.velocity = 5.6;
  suvVehicle.root.position.set(17.5, ROAD_ASPHALT_Y + 0.004, suvVehicle.pos);
  suvVehicle.root.rotation.y = -Math.PI / 2; // Local +X faces World +Z!
  vehiclesGroup.add(suvVehicle.root);

  group.add(vehiclesGroup);

  // ==========================================================================
  // 4. HIGH-CRAFT 1:1 HUMAN-SCALE STREETSCAPE, TREES & CORNER MICRO-PROPS
  // ==========================================================================
  const streetscapeGroup = new THREE.Group();
  streetscapeGroup.name = 'MetropolisStreetscape';

  // --- A) 6 SCULPTED MULTI-ARM ARCHITECTURAL STREETLAMPS WITH FEATHERED MIST BEAMS ---
  const lampLensMat = new THREE.MeshStandardMaterial({
    color: '#fff4df',
    emissive: new THREE.Color('#ffd394'),
    emissiveIntensity: 2.6,
    roughness: 0.15,
    toneMapped: false
  });
  moodTargets.push({ mat: lampLensMat, midnight: 2.6, dusk: 2.0, morning: 0.25 });

  // Custom Fresnel edge-fading volumetric mist-beam shader (ZERO hard geometric side silhouettes!)
  const mistConeMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#ffd296') },
      uOpacity: { value: 0.12 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        float edge = pow(abs(dot(normalize(vNormalW), normalize(vViewDir))), 2.4);
        float topFade = smoothstep(1.0, 0.88, vUv.y);
        float botFade = pow(clamp(vUv.y, 0.0, 1.0), 1.85);
        float alpha = edge * topFade * botFade * uOpacity;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  const lampGroundWashTex = createRadialGlowTexture(
    'rgba(255,212,150,0.88)',
    'rgba(255,186,105,0.28)'
  );
  const lampGroundWashMat = new THREE.MeshBasicMaterial({
    map: lampGroundWashTex,
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  const streetlampCoords: [number, number, number][] = [
    [-16.8, 9.48, 0],
    [-8.6, 9.48, 0],
    [1.8, 9.48, 0],
    [10.6, 9.48, 0],
    [12.45, 3.8, Math.PI / 2],
    [12.45, -7.8, Math.PI / 2]
  ];
  for (const [lx, lz, lrot] of streetlampCoords) {
    const lamp = buildArchitecturalStreetlamp(
      materials,
      mistConeMat,
      lampGroundWashMat,
      lampLensMat
    );
    lamp.position.set(lx, SIDEWALK_Y, lz);
    lamp.rotation.y = lrot;
    streetscapeGroup.add(lamp);
  }

  // --- B) ANIMATED INTERSECTION TRAFFIC SIGNAL + LIVE PEDESTRIAN COUNTDOWN AT (12.35, -0.02, 9.45) ---
  const signalGroup = new THREE.Group();
  signalGroup.position.set(12.35, SIDEWALK_Y, 9.45);

  // Heavy structural gantry mast (5.8m tall)
  const gantryBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.22, 0.5, 12),
    materials.obsidianSteel
  );
  gantryBase.position.y = 0.25;
  signalGroup.add(gantryBase);

  const gantryPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.14, 5.65, 14),
    materials.obsidianSteel
  );
  gantryPole.position.y = 3.05;
  signalGroup.add(gantryPole);

  // Eastbound boom extending over East Avenue (+X) & Southbound boom extending over South Avenue (+Z)
  const eastBoom = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.095, 5.2, 12),
    materials.obsidianSteel
  );
  eastBoom.rotation.z = -Math.PI / 2;
  eastBoom.position.set(2.6, 5.45, 0);
  signalGroup.add(eastBoom);

  const southBoom = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.095, 4.6, 12),
    materials.obsidianSteel
  );
  southBoom.rotation.x = Math.PI / 2;
  southBoom.position.set(0, 5.15, 2.3);
  signalGroup.add(southBoom);

  const makeSignalLensMat = (hex: string) =>
    new THREE.MeshStandardMaterial({
      color: hex,
      emissive: new THREE.Color(hex),
      emissiveIntensity: 0.08,
      roughness: 0.15,
      toneMapped: false
    });

  const eastRedMat = makeSignalLensMat('#ff2a3c');
  const eastAmberMat = makeSignalLensMat('#ffba28');
  const eastGreenMat = makeSignalLensMat('#24f08a');

  const southRedMat = makeSignalLensMat('#ff2a3c');
  const southAmberMat = makeSignalLensMat('#ffba28');
  const southGreenMat = makeSignalLensMat('#24f08a');

  const buildSignalHead = (
    rMat: THREE.MeshStandardMaterial,
    aMat: THREE.MeshStandardMaterial,
    gMat: THREE.MeshStandardMaterial,
    horizontal: boolean
  ): THREE.Group => {
    const hg = new THREE.Group();
    const housing = new THREE.Mesh(
      createBeveledBox(horizontal ? 1.18 : 0.36, horizontal ? 0.36 : 1.18, 0.28, 0.03, 0.008),
      materials.matteBlackMetal
    );
    hg.add(housing);

    const lensGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.04, 16);
    lensGeo.rotateX(Math.PI / 2);
    const visorGeo = new THREE.CylinderGeometry(0.125, 0.125, 0.16, 14, 1, true, -Math.PI * 0.2, Math.PI * 1.4);
    visorGeo.rotateX(Math.PI / 2);

    [rMat, aMat, gMat].forEach((m, idx) => {
      const off = (1 - idx) * 0.34;
      const lens = new THREE.Mesh(lensGeo, m);
      const visor = new THREE.Mesh(visorGeo, materials.obsidianSteel);
      if (horizontal) {
        lens.position.set(-off, 0, 0.145);
        visor.position.set(-off, 0, 0.2);
      } else {
        lens.position.set(0, off, 0.145);
        visor.position.set(0, off, 0.2);
      }
      hg.add(lens, visor);
    });
    return hg;
  };

  // East Ave signal head facing North (-Z toward approaching Southbound EV SUV!)
  const eastHead = buildSignalHead(eastRedMat, eastAmberMat, eastGreenMat, true);
  eastHead.position.set(4.2, 5.45, -0.14);
  eastHead.rotation.y = Math.PI;
  signalGroup.add(eastHead);

  // Also add a mirror face on South side of East head so hero 3/4 camera (+X, +Z) sees glowing lenses vividly!
  const eastHeadFront = buildSignalHead(eastRedMat, eastAmberMat, eastGreenMat, true);
  eastHeadFront.position.set(4.2, 5.45, 0.14);
  signalGroup.add(eastHeadFront);

  // South Ave signal head facing West (-X toward approaching Eastbound Sedan) & East (+X for camera visibility!)
  const southHead = buildSignalHead(southRedMat, southAmberMat, southGreenMat, true);
  southHead.position.set(-0.14, 5.15, 3.8);
  southHead.rotation.y = -Math.PI / 2;
  signalGroup.add(southHead);

  const southHeadBack = buildSignalHead(southRedMat, southAmberMat, southGreenMat, true);
  southHeadBack.position.set(0.14, 5.15, 3.8);
  southHeadBack.rotation.y = Math.PI / 2;
  signalGroup.add(southHeadBack);

  // Live Canvas Pedestrian Countdown Signal Box mounted at pedestrian eye height (y = 2.65m)!
  const [pedCanvas, pedCtx] = makeCanvas(192, 128);
  const pedTex = new THREE.CanvasTexture(pedCanvas);
  pedTex.colorSpace = THREE.SRGBColorSpace;
  const pedScreenMat = new THREE.MeshStandardMaterial({
    map: pedTex,
    emissiveMap: pedTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 1.9,
    roughness: 0.2,
    toneMapped: false
  });

  const pedBox = new THREE.Mesh(
    createBeveledBox(0.46, 0.34, 0.22, 0.02, 0.008),
    materials.matteBlackMetal
  );
  pedBox.position.set(0.24, 2.65, 0);
  signalGroup.add(pedBox);

  const pedScreenFront = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.27), pedScreenMat);
  pedScreenFront.position.set(0.24, 2.65, 0.116);
  signalGroup.add(pedScreenFront);
  const pedScreenEast = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.27), pedScreenMat);
  pedScreenEast.rotation.y = Math.PI / 2;
  pedScreenEast.position.set(0.476, 2.65, 0);
  signalGroup.add(pedScreenEast);

  let lastPedKey = '';
  const updatePedCountdown = (walk: boolean, secsLeft: number) => {
    const key = `${walk ? 'W' : 'S'}-${secsLeft}`;
    if (key === lastPedKey) return;
    lastPedKey = key;
    pedCtx.fillStyle = '#090c12';
    pedCtx.fillRect(0, 0, 192, 128);
    pedCtx.strokeStyle = '#252c3b';
    pedCtx.lineWidth = 4;
    pedCtx.strokeRect(4, 4, 184, 120);

    pedCtx.fillStyle = walk ? '#28f594' : '#ff3248';
    pedCtx.textAlign = 'center';
    pedCtx.textBaseline = 'middle';
    pedCtx.font = '800 32px "Segoe UI", sans-serif';
    pedCtx.fillText(walk ? 'WALK' : 'WAIT', 56, 64);

    pedCtx.font = '800 58px "Segoe UI", monospace';
    pedCtx.fillText(String(secsLeft).padStart(2, '0'), 142, 66);
    pedTex.needsUpdate = true;
  };
  updatePedCountdown(false, 8);

  enableShadows(signalGroup, true, true);
  streetscapeGroup.add(signalGroup);

  // --- C) ARCHITECTURAL GLASS TRANSIT SHELTER WITH LIVE ANIMATED LED TICKER AT (5.4, -0.02, 9.05) ---
  const shelterGroup = new THREE.Group();
  shelterGroup.position.set(5.4, SIDEWALK_Y, 9.05);

  const shW = 3.85;
  const shH = 2.58;
  const shD = 1.32;

  // 4 Structural steel columns + steel cantilevered roof truss ribs
  for (const sx of [-shW / 2 + 0.14, 0.25, shW / 2 - 0.14]) {
    const post = new THREE.Mesh(
      createBeveledBox(0.085, shH, 0.085, 0.01, 0.004),
      materials.obsidianSteel
    );
    post.position.set(sx, shH / 2, -shD / 2 + 0.1);
    shelterGroup.add(post);

    const trussRib = new THREE.Mesh(
      createBeveledBox(0.07, 0.09, shD + 0.16, 0.008, 0.004),
      materials.obsidianSteel
    );
    trussRib.position.set(sx, shH + 0.04, 0);
    shelterGroup.add(trussRib);
  }

  // Perimeter roof fascia & smoked tempered glass canopy
  const shRoofFrame = makeHorizontalBevel(shW + 0.14, 0.09, shD + 0.18, 0.03, 0.008, materials.obsidianSteel);
  shRoofFrame.position.set(0, shH + 0.06, 0);
  shelterGroup.add(shRoofFrame);

  const shRoofGlass = new THREE.Mesh(new THREE.BoxGeometry(shW - 0.08, 0.025, shD - 0.06), materials.smokedGlass);
  shRoofGlass.position.set(0, shH + 0.09, 0);
  shelterGroup.add(shRoofGlass);

  // Warm linear under-canopy LED bar
  const shLed = new THREE.Mesh(new THREE.BoxGeometry(shW - 0.35, 0.028, 0.045), materials.ledWarm);
  shLed.position.set(0, shH + 0.005, 0);
  shelterGroup.add(shLed);

  // Smoked tempered glass rear windbreak wall
  const shBackGlass = new THREE.Mesh(new THREE.BoxGeometry(shW - 0.28, shH - 0.35, 0.024), materials.smokedGlass);
  shBackGlass.position.set(0, shH / 2 + 0.08, -shD / 2 + 0.1);
  shelterGroup.add(shBackGlass);

  // Slatted smoked-walnut passenger bench (exact 0.46m human seat height!)
  for (const bx of [-0.9, 0.9]) {
    const leg = new THREE.Mesh(createBeveledBox(0.06, 0.42, 0.36, 0.01, 0.004), materials.obsidianSteel);
    leg.position.set(bx, 0.21, -0.22);
    shelterGroup.add(leg);
  }
  for (let slat = 0; slat < 4; slat++) {
    const bSlat = new THREE.Mesh(
      createBeveledBox(2.25, 0.042, 0.08, 0.008, 0.004),
      materials.smokedWalnut
    );
    bSlat.position.set(0.25, 0.46, -0.36 + slat * 0.095);
    shelterGroup.add(bSlat);
  }

  // Backlit AURA CLUB Vertical Ad Lightbox on West end of shelter
  const adBox = new THREE.Mesh(
    createBeveledBox(0.16, 1.98, 1.18, 0.03, 0.01),
    materials.obsidianSteel
  );
  adBox.position.set(-shW / 2 + 0.08, 1.24, 0.04);
  shelterGroup.add(adBox);

  const adTex = createTransitAdLightboxTexture();
  const adMat = new THREE.MeshStandardMaterial({
    map: adTex,
    emissiveMap: adTex,
    emissive: new THREE.Color('#fff0d8'),
    emissiveIntensity: 1.15,
    roughness: 0.16
  });
  moodTargets.push({ mat: adMat, midnight: 1.2, dusk: 0.9, morning: 0.25 });
  for (const side of [-1, 1]) {
    const adFace = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 1.84), adMat);
    adFace.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    adFace.position.set(-shW / 2 + 0.08 + side * 0.084, 1.24, 0.04);
    shelterGroup.add(adFace);
  }

  // Live Animated LED Arrival Ticker Display ("LINE 04 · 2 MIN") on shelter fascia!
  const [tickerCanvas, tickerCtx] = makeCanvas(512, 96);
  const tickerTex = new THREE.CanvasTexture(tickerCanvas);
  tickerTex.colorSpace = THREE.SRGBColorSpace;
  const tickerMat = new THREE.MeshStandardMaterial({
    map: tickerTex,
    emissiveMap: tickerTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 1.8,
    roughness: 0.2,
    toneMapped: false
  });
  const tickerHousing = new THREE.Mesh(
    createBeveledBox(1.85, 0.28, 0.08, 0.015, 0.005),
    materials.matteBlackMetal
  );
  tickerHousing.position.set(0.45, shH - 0.26, -shD / 2 + 0.16);
  shelterGroup.add(tickerHousing);

  const tickerScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.76, 0.22), tickerMat);
  tickerScreen.position.set(0.45, shH - 0.26, -shD / 2 + 0.205);
  shelterGroup.add(tickerScreen);

  let lastTickerDraw = -1;
  const updateTransitTicker = (elapsed: number) => {
    const tickStep = Math.floor(elapsed * 8); // Smooth 8 Hz LED scroll/clock refresh
    if (tickStep === lastTickerDraw) return;
    lastTickerDraw = tickStep;

    tickerCtx.fillStyle = '#080b12';
    tickerCtx.fillRect(0, 0, 512, 96);
    tickerCtx.strokeStyle = '#1f293c';
    tickerCtx.lineWidth = 4;
    tickerCtx.strokeRect(3, 3, 506, 90);

    // Live countdown alternating between LINE 04 · 2 MIN and EXPRESS 12 · 5 MIN
    const mins = Math.max(1, 3 - (Math.floor(elapsed / 9) % 3));
    const phase = Math.floor(elapsed / 5) % 2;
    const msg =
      phase === 0
        ? `LINE 04  ·  ${mins} MIN  ·  ONE AURA`
        : `EXP  12  ·  ${mins + 3} MIN  ·  DOWNTOWN`;

    // Glowing emerald status dot
    tickerCtx.fillStyle = tickStep % 8 < 5 ? '#30f59b' : '#145a3a';
    tickerCtx.beginPath();
    tickerCtx.arc(28, 48, 9, 0, Math.PI * 2);
    tickerCtx.fill();

    tickerCtx.fillStyle = '#ffcf76';
    tickerCtx.font = '800 30px "Segoe UI", monospace';
    tickerCtx.textAlign = 'left';
    tickerCtx.textBaseline = 'middle';
    tickerCtx.fillText(msg, 52, 50);
    tickerTex.needsUpdate = true;
  };
  updateTransitTicker(0);

  enableShadows(shelterGroup, true, true);
  streetscapeGroup.add(shelterGroup);
  addCollider(3.4, 7.4, 8.35, 9.75);

  // --- D) TRUE RECESSED DESCENDING METRO PORTAL (8 PHYSICAL ILLUMINATED GRANITE STEPS) AT (12.15, -0.02, -3.85) ---
  const metroGroup = new THREE.Group();
  metroGroup.position.set(12.15, SIDEWALK_Y, -3.85);

  const mW = 1.24;
  const mLen = 3.35;

  // Dark granite perimeter balustrade walls surrounding the recessed stairwell
  const wallH = 1.05;
  const backParapet = new THREE.Mesh(
    createBeveledBox(mW, wallH, 0.14, 0.02, 0.006),
    materials.honedBasalt
  );
  backParapet.position.set(0, wallH / 2, -mLen / 2);
  metroGroup.add(backParapet);

  for (const sx of [-1, 1]) {
    const sideWall = new THREE.Mesh(
      createBeveledBox(0.12, wallH, mLen, 0.02, 0.006),
      materials.honedBasalt
    );
    sideWall.position.set(sx * (mW / 2 - 0.06), wallH / 2, 0);
    metroGroup.add(sideWall);

    // Smoked glass safety guard panels above granite parapet
    const glassGuard = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, 0.62, mLen - 0.25),
      materials.smokedGlass
    );
    glassGuard.position.set(sx * (mW / 2 - 0.06), wallH + 0.31, -0.05);
    metroGroup.add(glassGuard);

    // Brushed stainless steel double-tier handrails descending along staircase!
    const topRail = createTubeStrut(
      [
        [sx * (mW / 2 - 0.18), 0.96, mLen / 2 - 0.1],
        [sx * (mW / 2 - 0.18), 0.96, 0.72],
        [sx * (mW / 2 - 0.18), 0.16, -mLen / 2 + 0.3]
      ],
      0.022,
      materials.brushedTitanium,
      16,
      8
    );
    metroGroup.add(topRail);

    const lowRail = createTubeStrut(
      [
        [sx * (mW / 2 - 0.18), 0.68, mLen / 2 - 0.1],
        [sx * (mW / 2 - 0.18), 0.68, 0.72],
        [sx * (mW / 2 - 0.18), -0.1, -mLen / 2 + 0.3]
      ],
      0.016,
      materials.brushedTitanium,
      16,
      8
    );
    metroGroup.add(lowRail);
  }

  // Recessed subterranean stairwell pit walls & warm subway entrance underglow + 8 PHYSICAL ILLUMINATED GRANITE STEPS!
  const pitBack = new THREE.Mesh(new THREE.BoxGeometry(mW - 0.18, 0.72, 0.1), materials.honedBasalt);
  pitBack.position.set(0, -0.32, -mLen / 2 + 0.12);
  metroGroup.add(pitBack);

  for (const sx of [-1, 1]) {
    const pitWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, mLen - 0.2), materials.honedBasalt);
    pitWall.position.set(sx * (mW / 2 - 0.08), -0.33, -0.05);
    metroGroup.add(pitWall);
  }
  const pitSubwayGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(mW - 0.3, 0.42),
    new THREE.MeshBasicMaterial({ color: '#6ef2df', transparent: true, opacity: 0.42 })
  );
  pitSubwayGlow.position.set(0, -0.44, -mLen / 2 + 0.18);
  metroGroup.add(pitSubwayGlow);

  const stepCount = 8;
  for (let s = 0; s < stepCount; s++) {
    const sy = -0.04 - s * 0.072; // Steps down cleanly to y = -0.616 (above PLINTH_CLEAR_Y -0.685!)
    const sz = 1.05 - s * 0.33;
    const stepBlock = new THREE.Mesh(
      createBeveledBox(mW - 0.26, 0.072, 0.34, 0.008, 0.004),
      materials.honedBasalt
    );
    stepBlock.position.set(0, sy, sz);
    metroGroup.add(stepBlock);

    // Warm recessed LED step-nosing safety strip on every single step!
    const nosingLed = new THREE.Mesh(
      new THREE.BoxGeometry(mW - 0.34, 0.014, 0.022),
      materials.ledWarm
    );
    nosingLed.position.set(0, sy + 0.036, sz + 0.16);
    metroGroup.add(nosingLed);
  }

  // Sloped Architectural Steel & Tempered Glass Metro Canopy (2.68m tall)
  for (const sx of [-mW / 2 + 0.06, mW / 2 - 0.06]) {
    for (const sz of [-mLen / 2 + 0.15, 0.1, mLen / 2 - 0.18]) {
      const hCol = 2.68 + sz * 0.08;
      const col = new THREE.Mesh(
        createBeveledBox(0.075, hCol, 0.075, 0.01, 0.004),
        materials.obsidianSteel
      );
      col.position.set(sx, hCol / 2, sz);
      metroGroup.add(col);
    }
  }
  const metroRoof = makeHorizontalBevel(mW + 0.24, 0.08, mLen + 0.3, 0.03, 0.01, materials.obsidianSteel);
  metroRoof.position.set(0, 2.7, 0);
  metroRoof.rotation.x = -0.08;
  metroGroup.add(metroRoof);

  const metroRoofGlass = new THREE.Mesh(new THREE.BoxGeometry(mW - 0.12, 0.025, mLen - 0.1), materials.curtainGlass);
  metroRoofGlass.position.set(0, 2.74, 0);
  metroRoofGlass.rotation.x = -0.08;
  metroGroup.add(metroRoofGlass);

  // Glowing "METRO · LINE 4" Illuminated Header Sign (visible from South & East!)
  const metroSignTex = materials.createSignTexture('M  METRO · LINE 4', 'ONE AURA STATION · EXIT B', {
    w: 768,
    h: 160,
    bg: '#0c1824',
    fg: '#ffffff',
    accent: '#3be8c8'
  });
  const metroSignMat = new THREE.MeshStandardMaterial({
    map: metroSignTex,
    emissiveMap: metroSignTex,
    emissive: new THREE.Color('#c8fff6'),
    emissiveIntensity: 1.5,
    roughness: 0.18,
    toneMapped: false
  });
  moodTargets.push({ mat: metroSignMat, midnight: 1.55, dusk: 1.15, morning: 0.3 });

  const metroHeaderBox = new THREE.Mesh(
    createBeveledBox(mW + 0.22, 0.42, 0.12, 0.02, 0.008),
    materials.obsidianSteel
  );
  metroHeaderBox.position.set(0, 2.58, mLen / 2 + 0.04);
  metroGroup.add(metroHeaderBox);

  const metroHeaderFace = new THREE.Mesh(new THREE.PlaneGeometry(mW + 0.1, 0.32), metroSignMat);
  metroHeaderFace.position.set(0, 2.58, mLen / 2 + 0.105);
  metroGroup.add(metroHeaderFace);

  // Side illuminated teal metro fascia strip facing East Avenue
  const metroEastBanner = new THREE.Mesh(new THREE.PlaneGeometry(mLen - 0.2, 0.28), metroSignMat);
  metroEastBanner.rotation.y = Math.PI / 2;
  metroEastBanner.position.set(mW / 2 + 0.13, 2.66, 0);
  metroEastBanner.rotation.x = -0.08;
  metroGroup.add(metroEastBanner);

  enableShadows(metroGroup, true, true);
  streetscapeGroup.add(metroGroup);
  addCollider(11.45, 12.82, -5.6, -2.1);

  // --- E) FINELY BRANCHED URBAN STREET TREES IN RECESSED CAST-IRON TREE GRATES ---
  const streetTreePositions: [number, number, number, number][] = [
    [-10.4, 9.0, 1.05, 6101],
    [12.0, 6.9, 1.0, 6209],
    [-12.2, 1.5, 1.08, 6317]
  ];
  for (const [tx, tz, tScale, tSeed] of streetTreePositions) {
    const tree = buildBranchedStreetTree(
      tx,
      SIDEWALK_Y,
      tz,
      tScale,
      tSeed,
      true,
      materials,
      foliageCards
    );
    streetscapeGroup.add(tree);
    addCollider(tx - 0.32, tx + 0.32, tz - 0.32, tz + 0.32);
  }

  // Bake ALL street-tree & sky-terrace botanical alpha-cutout multi-leaf clusters into ONE InstancedMesh!
  const leafCardTex = createBotanicalLeafCardTexture();
  const leafCardMat = new THREE.MeshStandardMaterial({
    map: leafCardTex,
    color: '#ffffff', // Multiplied cleanly by per-instance natural botanical green tints!
    alphaTest: 0.45,
    roughness: 0.72,
    metalness: 0.02,
    side: THREE.DoubleSide
  });

  // Crossed dual-plane card geometry for lush 3D volume from EVERY orbit angle!
  const cardA = new THREE.PlaneGeometry(0.92, 0.92);
  const cardB = new THREE.PlaneGeometry(0.92, 0.92);
  cardB.rotateY(Math.PI / 2);

  // Merge crossed dual cards into one single BufferGeometry (zero external BufferGeometryUtils needed!)
  const crossedCardGeo = new THREE.BufferGeometry();
  const posA = cardA.attributes.position.array as Float32Array;
  const posB = cardB.attributes.position.array as Float32Array;
  const normA = cardA.attributes.normal.array as Float32Array;
  const normB = cardB.attributes.normal.array as Float32Array;
  const uvA = cardA.attributes.uv.array as Float32Array;
  const uvB = cardB.attributes.uv.array as Float32Array;

  const mergedPos = new Float32Array(posA.length + posB.length);
  mergedPos.set(posA, 0);
  mergedPos.set(posB, posA.length);
  const mergedNorm = new Float32Array(normA.length + normB.length);
  mergedNorm.set(normA, 0);
  mergedNorm.set(normB, normA.length);
  const mergedUv = new Float32Array(uvA.length + uvB.length);
  mergedUv.set(uvA, 0);
  mergedUv.set(uvB, uvA.length);

  crossedCardGeo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
  crossedCardGeo.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));
  crossedCardGeo.setAttribute('uv', new THREE.BufferAttribute(mergedUv, 2));
  crossedCardGeo.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);

  const foliageMesh = new THREE.InstancedMesh(
    crossedCardGeo,
    leafCardMat,
    Math.max(1, foliageCards.length)
  );
  const leafColorTmp = new THREE.Color();
  foliageCards.forEach((fc, idx) => {
    tmpDummy.position.set(fc.x, fc.y, fc.z);
    tmpDummy.rotation.set(fc.rx, fc.ry, fc.rz);
    tmpDummy.scale.setScalar(fc.scale);
    tmpDummy.updateMatrix();
    foliageMesh.setMatrixAt(idx, tmpDummy.matrix);
    foliageMesh.setColorAt(idx, leafColorTmp.setHex(fc.colorHex));
  });
  foliageMesh.instanceMatrix.needsUpdate = true;
  if (foliageMesh.instanceColor) foliageMesh.instanceColor.needsUpdate = true;
  foliageMesh.castShadow = false;
  foliageMesh.receiveShadow = true;
  streetscapeGroup.add(foliageMesh);

  // --- F) STOCKED GLOWING MODERN BEVERAGE VENDING MACHINE (VISIBLE 3D COLORFUL CANS BEHIND CLEAR GLASS!) ---
  const vendGroup = new THREE.Group();
  vendGroup.position.set(-12.05, SIDEWALK_Y, 6.15);

  const vendOuter = new THREE.Mesh(
    createBeveledBox(1.12, 1.94, 0.72, 0.035, 0.014),
    materials.obsidianSteel
  );
  vendOuter.position.y = 0.97;
  vendGroup.add(vendOuter);

  // Bright illuminated white interior showcase recess (inset slightly on +Z face)
  const vendBackMat = new THREE.MeshStandardMaterial({
    color: '#e6f4ff',
    emissive: new THREE.Color('#d2ecff'),
    emissiveIntensity: 1.55,
    roughness: 0.25
  });
  moodTargets.push({ mat: vendBackMat, midnight: 1.6, dusk: 1.15, morning: 0.35 });
  const vendBackPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 1.08), vendBackMat);
  vendBackPlate.position.set(-0.04, 1.24, 0.26);
  vendGroup.add(vendBackPlate);

  // 4 Miniature Display Shelves + 32 Physical 3D Glowing Colorful Cans (InstancedMesh)!
  const canGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.11, 10);
  const canMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.24,
    metalness: 0.72
  });
  const canPalette = [0xff3b4d, 0x32c8ff, 0x3ae078, 0xffb830, 0xf2f4fa, 0xaa66ff];
  const canMesh = new THREE.InstancedMesh(canGeo, canMat, 32);
  let canIdx = 0;
  for (let row = 0; row < 4; row++) {
    const sy = 0.8 + row * 0.25;
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.016, 0.14), materials.brushedTitanium);
    shelf.position.set(-0.04, sy - 0.06, 0.3);
    vendGroup.add(shelf);
    for (let col = 0; col < 8; col++) {
      tmpDummy.position.set(-0.4 + col * 0.102, sy, 0.31);
      tmpDummy.rotation.set(0, 0, 0);
      tmpDummy.scale.set(1, 1, 1);
      tmpDummy.updateMatrix();
      canMesh.setMatrixAt(canIdx, tmpDummy.matrix);
      canMesh.setColorAt(canIdx, leafColorTmp.setHex(canPalette[(row * 3 + col) % canPalette.length]));
      canIdx++;
    }
  }
  canMesh.instanceMatrix.needsUpdate = true;
  if (canMesh.instanceColor) canMesh.instanceColor.needsUpdate = true;
  vendGroup.add(canMesh);

  // Clear tempered showcase glass + brushed titanium perimeter bezel
  const vendGlass = new THREE.Mesh(new THREE.BoxGeometry(0.86, 1.12, 0.014), materials.curtainGlass);
  vendGlass.position.set(-0.04, 1.24, 0.365);
  vendGroup.add(vendGlass);

  const pickupChute = new THREE.Mesh(
    createBeveledBox(0.76, 0.28, 0.08, 0.02, 0.006),
    materials.matteBlackMetal
  );
  pickupChute.position.set(-0.04, 0.34, 0.34);
  vendGroup.add(pickupChute);

  const nfcPad = new THREE.Mesh(
    createBeveledBox(0.14, 0.24, 0.03, 0.01, 0.003),
    materials.ledCool
  );
  nfcPad.position.set(0.46, 1.18, 0.364);
  vendGroup.add(nfcPad);

  const vendHeadTex = materials.createSignTexture('24H DRINKS', 'COLD BREW · ELECTROLYTES', {
    w: 512,
    h: 128,
    bg: '#101928',
    fg: '#ffffff',
    accent: '#42e0c8'
  });
  const vendHeadMat = new THREE.MeshStandardMaterial({
    map: vendHeadTex,
    emissiveMap: vendHeadTex,
    emissive: new THREE.Color('#d8f8ff'),
    emissiveIntensity: 1.2,
    roughness: 0.2
  });
  moodTargets.push({ mat: vendHeadMat, midnight: 1.25, dusk: 0.9, morning: 0.25 });
  const vendHeader = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.16), vendHeadMat);
  vendHeader.position.set(0, 1.85, 0.364);
  vendGroup.add(vendHeader);

  enableShadows(vendGroup, true, true);
  streetscapeGroup.add(vendGroup);
  addCollider(-12.68, -11.42, 5.75, 6.55);

  // --- G) ELECTRICAL TRANSFORMER CABINET, SORTING BINS, FIRE HYDRANT & 3-BIKE E-BIKE DOCK ---
  const transformerGroup = new THREE.Group();
  transformerGroup.position.set(-11.95, SIDEWALK_Y, -7.2);
  const trPad = makeHorizontalBevel(1.12, 0.08, 0.92, 0.02, 0.006, materials.honedBasalt);
  trPad.position.y = 0.04;
  transformerGroup.add(trPad);

  const trBox = new THREE.Mesh(
    createBeveledBox(0.96, 1.28, 0.74, 0.03, 0.01),
    new THREE.MeshStandardMaterial({ color: '#39424d', roughness: 0.58, metalness: 0.45 })
  );
  trBox.position.y = 0.72;
  transformerGroup.add(trBox);

  // Cooling vent louvers + high-voltage yellow warning badge
  for (let vy = 0.42; vy <= 0.98; vy += 0.12) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.42), materials.matteBlackMetal);
    vent.position.set(0.48, vy, 0);
    transformerGroup.add(vent);
  }
  const warnSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.16, 0.16),
    new THREE.MeshStandardMaterial({ color: '#f0c430', roughness: 0.45 })
  );
  warnSign.position.set(0.485, 1.14, 0);
  warnSign.rotation.x = Math.PI / 4;
  transformerGroup.add(warnSign);
  enableShadows(transformerGroup, true, true);
  streetscapeGroup.add(transformerGroup);
  addCollider(-12.55, -11.4, -7.75, -6.65);

  const bin1 = createDualTrashBin(materials);
  bin1.position.set(3.0, SIDEWALK_Y, 8.85);
  streetscapeGroup.add(bin1);

  const bin2 = createDualTrashBin(materials);
  bin2.position.set(-12.1, SIDEWALK_Y, 7.6);
  bin2.rotation.y = Math.PI / 2;
  streetscapeGroup.add(bin2);

  const hydrant = createFireHydrant(materials);
  hydrant.position.set(10.85, SIDEWALK_Y, 9.48);
  streetscapeGroup.add(hydrant);

  // 3-Bike Shared E-Bike Dock with glowing emerald status LEDs at (12.12, -0.02, 1.35)
  const bikeDockGroup = new THREE.Group();
  bikeDockGroup.position.set(12.12, SIDEWALK_Y, 1.35);

  const dockRail = makeHorizontalBevel(0.46, 0.06, 2.38, 0.04, 0.01, materials.obsidianSteel);
  dockRail.position.set(0.22, 0.03, 0);
  bikeDockGroup.add(dockRail);

  const kiosk = new THREE.Mesh(
    createBeveledBox(0.26, 1.42, 0.14, 0.025, 0.008),
    materials.obsidianSteel
  );
  kiosk.position.set(0.22, 0.72, 1.15);
  bikeDockGroup.add(kiosk);

  const kioskLed = new THREE.Mesh(
    createBeveledBox(0.18, 0.34, 0.03, 0.01, 0.003),
    materials.ledEmerald
  );
  kioskLed.position.set(0.22, 1.12, 1.22);
  bikeDockGroup.add(kioskLed);

  for (const bz of [-0.76, 0.0, 0.76]) {
    const bollard = new THREE.Mesh(
      createBeveledBox(0.18, 0.62, 0.14, 0.02, 0.006),
      materials.matteBlackMetal
    );
    bollard.position.set(0.24, 0.34, bz);
    bikeDockGroup.add(bollard);

    const dockLed = new THREE.Mesh(
      createBeveledBox(0.19, 0.045, 0.09, 0.006, 0.002),
      materials.ledEmerald
    );
    dockLed.position.set(0.24, 0.62, bz);
    bikeDockGroup.add(dockLed);

    const bike = createUrbanEBike(materials);
    bike.position.set(-0.08, 0, bz);
    bike.rotation.y = -0.34;
    bikeDockGroup.add(bike);
  }
  enableShadows(bikeDockGroup, true, true);
  streetscapeGroup.add(bikeDockGroup);
  addCollider(11.55, 12.7, 0.1, 2.6);

  // --- H) 2 CAST-IRON STREET STEAM VENTS + 18 RISING TRANSLUCENT URBAN STEAM WISPS ---
  const steamVentGlowMat = new THREE.MeshStandardMaterial({
    color: '#382414',
    emissive: new THREE.Color('#ffb458'),
    emissiveIntensity: 0.95,
    roughness: 0.5
  });
  moodTargets.push({ mat: steamVentGlowMat, midnight: 0.98, dusk: 0.72, morning: 0.12 });

  const steamVentCoords: [number, number, number][] = [
    [-7.85, 10.28, 0], // South Avenue curb apron beside (-8.6, 9.48) streetlamp & Hero GT Coupe
    [13.32, 3.55, Math.PI / 2] // East Avenue curb apron directly beneath (12.45, 3.8) streetlamp arm
  ];

  const ventOuterGeo = createBeveledBox(0.96, 0.028, 0.62, 0.025, 0.008);
  const ventPitGeo = new THREE.BoxGeometry(0.82, 0.02, 0.48);
  const ventGlowGeo = new THREE.PlaneGeometry(0.76, 0.42);
  ventGlowGeo.rotateX(-Math.PI / 2);
  const ventBarGeo = new THREE.BoxGeometry(0.80, 0.022, 0.028);
  const ventRibGeo = new THREE.BoxGeometry(0.028, 0.024, 0.48);
  const ventBoltGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.034, 6);

  for (const [vx, vz, vrot] of steamVentCoords) {
    const vg = new THREE.Group();
    vg.position.set(vx, ROAD_MARKING_Y + 0.004, vz);
    vg.rotation.y = vrot;

    const frame = new THREE.Mesh(ventOuterGeo, materials.obsidianSteel);
    frame.position.y = 0.012;
    vg.add(frame);

    const pit = new THREE.Mesh(ventPitGeo, materials.matteBlackMetal);
    pit.position.y = 0.006;
    vg.add(pit);

    const underGlow = new THREE.Mesh(ventGlowGeo, steamVentGlowMat);
    underGlow.position.y = 0.017;
    vg.add(underGlow);

    for (let s = -0.19; s <= 0.195; s += 0.048) {
      const bar = new THREE.Mesh(ventBarGeo, materials.obsidianSteel);
      bar.position.set(0, 0.022, s);
      vg.add(bar);
    }
    for (const rx of [-0.24, 0.24]) {
      const rib = new THREE.Mesh(ventRibGeo, materials.obsidianSteel);
      rib.position.set(rx, 0.022, 0);
      vg.add(rib);
    }
    for (const bx of [-0.42, 0.42]) {
      for (const bz of [-0.25, 0.25]) {
        const bolt = new THREE.Mesh(ventBoltGeo, materials.brushedTitanium);
        bolt.position.set(bx, 0.018, bz);
        vg.add(bolt);
      }
    }
    vg.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.receiveShadow = true;
      }
    });
    streetscapeGroup.add(vg);
  }

  group.add(streetscapeGroup);

  // 18 Rising Translucent Urban Steam Wisps (9 per vent, LAYER_NO_REFLECT, excluded from mergeStaticMeshes)
  const STEAM_WISP_COUNT = 18;
  const steamWispsGroup = new THREE.Group();
  steamWispsGroup.name = 'MetropolisUrbanSteamWisps';
  const steamWispGeo = new THREE.PlaneGeometry(1.0, 1.0);
  const steamRand = seededRandom(55109);

  interface UrbanSteamWisp {
    mesh: THREE.Mesh;
    uniforms: {
      uOpacity: { value: number };
      uRoll: { value: number };
      uSeed: { value: number };
      uWarmColor: { value: THREE.Color };
      uCoolColor: { value: THREE.Color };
      uAmberScatter: { value: number };
    };
    ventX: number;
    ventZ: number;
    offsetX: number;
    offsetZ: number;
    phase: number;
    riseSpeed: number;
    maxHeight: number;
    driftAngle: number;
    spinSpeed: number;
    baseScale: number;
  }
  const steamWisps: UrbanSteamWisp[] = [];
  const sharedSteamWarmColor = new THREE.Color('#ffd394');
  const sharedSteamCoolColor = new THREE.Color('#b8cae4');

  const steamVertexShader = /* glsl */ `
    uniform float uRoll;
    varying vec2 vUv;
    void main() {
      vUv = uv;
      float c = cos( uRoll );
      float s = sin( uRoll );
      vec2 rPos = vec2( position.x * c - position.y * s, position.x * s + position.y * c );
      vec3 worldCenter = modelMatrix[3].xyz;
      float sx = length( modelMatrix[0].xyz );
      float sy = length( modelMatrix[1].xyz );
      vec3 camRight = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] );
      vec3 camUp = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] );
      vec3 worldPos = worldCenter + camRight * ( rPos.x * sx ) + camUp * ( rPos.y * sy );
      gl_Position = projectionMatrix * viewMatrix * vec4( worldPos, 1.0 );
    }
  `;

  const steamFragmentShader = /* glsl */ `
    uniform float uOpacity;
    uniform float uSeed;
    uniform vec3 uWarmColor;
    uniform vec3 uCoolColor;
    uniform float uAmberScatter;
    varying vec2 vUv;
    void main() {
      vec2 p = ( vUv - 0.5 ) * 2.0;
      float r = length( p );
      if ( r > 0.98 ) discard;

      // Multi-lobe organic billowing vapor puff density (silky 0.0 edge falloff!)
      float lobe1 = smoothstep( 0.92, 0.08, length( p - vec2( -0.16 * sin( uSeed ), -0.10 ) ) );
      float lobe2 = smoothstep( 0.84, 0.10, length( p - vec2( 0.18 * cos( uSeed * 1.7 ), 0.14 ) ) );
      float lobe3 = smoothstep( 0.78, 0.12, length( p - vec2( 0.06, -0.18 * cos( uSeed * 2.3 ) ) ) );
      float swirl = 0.78 + 0.22 * sin( p.x * 4.6 + uSeed * 3.1 ) * cos( p.y * 4.2 - uSeed * 2.4 );
      float edgeMask = smoothstep( 0.98, 0.28, r );
      float density = ( lobe1 * 0.45 + lobe2 * 0.35 + lobe3 * 0.30 ) * swirl * edgeMask;

      float alpha = density * uOpacity;
      if ( alpha < 0.002 ) discard;

      // Catch warm amber streetlamp glow across lower/inner vapor lobes
      float warmMix = clamp( ( 1.0 - vUv.y * 0.65 ) * uAmberScatter, 0.0, 1.0 );
      vec3 vaporCol = mix( uCoolColor, uWarmColor, warmMix );
      gl_FragColor = vec4( vaporCol, alpha );
    }
  `;

  for (let i = 0; i < STEAM_WISP_COUNT; i++) {
    const vent = steamVentCoords[i < 9 ? 0 : 1];
    const uniforms = {
      uOpacity: { value: 0.14 },
      uRoll: { value: steamRand() * Math.PI * 2 },
      uSeed: { value: 1.5 + i * 2.17 },
      uWarmColor: { value: sharedSteamWarmColor },
      uCoolColor: { value: sharedSteamCoolColor },
      uAmberScatter: { value: 0.76 }
    };
    const wispMat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: steamVertexShader,
      fragmentShader: steamFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending
    });
    const wispMesh = new THREE.Mesh(steamWispGeo, wispMat);
    wispMesh.frustumCulled = false;
    wispMesh.castShadow = false;
    wispMesh.receiveShadow = false;
    wispMesh.renderOrder = 5;
    wispMesh.layers.set(LAYER_NO_REFLECT);
    steamWispsGroup.add(wispMesh);

    steamWisps.push({
      mesh: wispMesh,
      uniforms,
      ventX: vent[0],
      ventZ: vent[1],
      offsetX: (steamRand() - 0.5) * 0.44,
      offsetZ: (steamRand() - 0.5) * 0.32,
      phase: (i % 9) / 9 + steamRand() * 0.08,
      riseSpeed: 0.18 + steamRand() * 0.09,
      maxHeight: 2.35 + steamRand() * 0.85,
      driftAngle: -0.55 + (steamRand() - 0.5) * 0.75,
      spinSpeed: (steamRand() < 0.5 ? -1 : 1) * (0.18 + steamRand() * 0.22),
      baseScale: 0.44 + steamRand() * 0.22
    });
  }
  group.add(steamWispsGroup);

  // ==========================================================================
  // 5. 5-LAYER OPTICAL RAIN & WATER DROPLET PHYSICS (v4.1):
  //    - 520 Optical Tapered Motion-Blur Raindrop Filaments (crossed dual-ribbons)
  //    - 84 Refractive Micro-Bead Droplet Bounces + 48 Crown-Splash Impact Coronas
  //    - 96 Multi-Harmonic Concentric Capillary Puddle Ripples (0.13m..0.29m, zero thick white O-rings!)
  //    - 32 Gravity-Accelerated Canopy Edge Water Drips + Sidewalk Impact Splash Rings
  //    - 44 Optical Beaded Meniscus Raindrop Trails trickling down AURA CLUB Curtain Glass
  // ==========================================================================
  const rainRand = seededRandom(88997);

  /** Builds a crossed 2-plane quad geometry so slender rain filaments/beads render cleanly from ALL angles */
  const createCrossedRibbonGeometry = (w: number, h: number): THREE.BufferGeometry => {
    const hw = w * 0.5;
    const hh = h * 0.5;
    const pos = new Float32Array([
      // Plane A (XY)
      -hw, -hh, 0, hw, -hh, 0, -hw, hh, 0, hw, hh, 0,
      // Plane B (ZY)
      0, -hh, -hw, 0, -hh, hw, 0, hh, -hw, 0, hh, hw
    ]);
    const uvs = new Float32Array([
      0, 0, 1, 0, 0, 1, 1, 1,
      0, 0, 1, 0, 0, 1, 1, 1
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6]);
    return geo;
  };

  /** Optical motion-blurred raindrop filament texture: bright condensed droplet tip + gossamer tail */
  const createRainFilamentTexture = (): THREE.CanvasTexture => {
    const [c, ctx] = makeCanvas(64, 256);
    const img = ctx.createImageData(64, 256);
    const d = img.data;
    for (let y = 0; y < 256; y++) {
      // Canvas y = 0 is top (uv.y = 1 tail), y = 255 is bottom (uv.y = 0 condensed droplet head)
      const v = 1.0 - y / 255; // 0 = bottom head, 1 = top tail
      const headBulge = Math.exp(-Math.pow((v - 0.065) / 0.048, 2));
      const streakTail = Math.pow(Math.max(0, 1.0 - v), 1.85) * THREE.MathUtils.smoothstep(v, 0.0, 0.06);
      const halfSpan = 0.20 + 0.16 * headBulge;
      for (let x = 0; x < 64; x++) {
        const u = Math.abs((x / 63) * 2.0 - 1.0);
        const radFalloff = Math.exp(-Math.pow(u / halfSpan, 2.2));
        const lum = Math.min(1.0, (headBulge * 0.96 + streakTail * 0.54) * radFalloff);
        const idx = (y * 64 + x) * 4;
        d[idx] = Math.round(215 + 40 * headBulge);
        d[idx + 1] = Math.round(236 + 19 * headBulge);
        d[idx + 2] = 255;
        d[idx + 3] = Math.round(lum * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  /** 512x512 multi-harmonic concentric capillary raindrop-ripple texture (3 razor-thin damped wave crests!) */
  const createCapillaryRippleTexture = (): THREE.CanvasTexture => {
    const S = 512;
    const [c, ctx] = makeCanvas(S, S);
    const img = ctx.createImageData(S, S);
    const d = img.data;
    const half = S * 0.5;

    for (let y = 0; y < S; y++) {
      const dy = (y - half + 0.5) / half;
      for (let x = 0; x < S; x++) {
        const dx = (x - half + 0.5) / half;
        const r = Math.hypot(dx, dy);
        const idx = (y * S + x) * 4;
        if (r > 1.0 || r < 0.10) {
          d[idx + 3] = 0;
          continue;
        }
        // 3 concentric capillary wave crests: crisp primary front + 2 inner damped harmonic rings
        const ring1 = Math.exp(-Math.pow((r - 0.91) / 0.026, 2)) * 0.95;
        const ring2 = Math.exp(-Math.pow((r - 0.69) / 0.023, 2)) * 0.54;
        const ring3 = Math.exp(-Math.pow((r - 0.47) / 0.021, 2)) * 0.26;
        // Grazing specular azimuth highlight (catches streetlight reflection more strongly along diagonal axis)
        const ang = Math.atan2(dy, dx);
        const specAzimuth = 0.56 + 0.44 * Math.pow(Math.cos(ang - 0.65), 2);
        const edgeSafe = THREE.MathUtils.smoothstep(r, 1.0, 0.955);
        const a = Math.min(1.0, (ring1 + ring2 + ring3) * specAzimuth * edgeSafe);

        d[idx] = 212;
        d[idx + 1] = 234;
        d[idx + 2] = 255;
        d[idx + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };

  /** 128x128 delicate raindrop impact crown-splash corona texture (fine micro-droplet crown rim + soft center glint) */
  const createCrownSplashTexture = (): THREE.CanvasTexture => {
    const S = 128;
    const [c, ctx] = makeCanvas(S, S);
    ctx.clearRect(0, 0, S, S);
    const half = S * 0.5;

    const coreGr = ctx.createRadialGradient(half, half, 1, half, half, half * 0.88);
    coreGr.addColorStop(0.0, 'rgba(240, 250, 255, 0.55)');
    coreGr.addColorStop(0.28, 'rgba(210, 236, 255, 0.08)');
    coreGr.addColorStop(0.68, 'rgba(235, 248, 255, 0.42)');
    coreGr.addColorStop(0.84, 'rgba(200, 228, 255, 0.0)');
    ctx.fillStyle = coreGr;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.9, 0, Math.PI * 2);
    ctx.fill();

    // 11 tiny refractive crown-rim bead pearls around impact perimeter
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * Math.PI * 2 + 0.23;
      const rr = half * (0.68 + (k % 2) * 0.05);
      const bx = half + Math.cos(a) * rr;
      const by = half + Math.sin(a) * rr;
      const bg = ctx.createRadialGradient(bx, by, 0.4, bx, by, 4.2);
      bg.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
      bg.addColorStop(1, 'rgba(205, 234, 255, 0.0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  /** 64x64 refractive water micro-bead texture (caustic specular core + translucent meniscus rim) */
  const createMicroBeadTexture = (): THREE.CanvasTexture => {
    const [c, ctx] = makeCanvas(64, 64);
    ctx.clearRect(0, 0, 64, 64);
    const gr = ctx.createRadialGradient(29, 26, 1.5, 32, 32, 28);
    gr.addColorStop(0.0, 'rgba(255, 255, 255, 0.98)');
    gr.addColorStop(0.28, 'rgba(224, 242, 255, 0.72)');
    gr.addColorStop(0.66, 'rgba(186, 218, 255, 0.24)');
    gr.addColorStop(1.0, 'rgba(170, 210, 255, 0.0)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(32, 32, 28, 0, Math.PI * 2);
    ctx.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  /** 64x256 beaded window-glass raindrop trail texture (convex refractive meniscus head + micro-bead wake) */
  const createBeadedGlassStreakTexture = (): THREE.CanvasTexture => {
    const [c, ctx] = makeCanvas(64, 256);
    ctx.clearRect(0, 0, 64, 256);

    // Faint wet capillary wake trail above droplet head
    const wake = ctx.createLinearGradient(0, 12, 0, 232);
    wake.addColorStop(0.0, 'rgba(210, 234, 255, 0.0)');
    wake.addColorStop(0.55, 'rgba(215, 238, 255, 0.16)');
    wake.addColorStop(1.0, 'rgba(235, 248, 255, 0.48)');
    ctx.fillStyle = wake;
    ctx.fillRect(26, 12, 12, 222);

    // Intermittent tiny residual micro-beads left behind along glass wake
    for (const [by, br, alpha] of [
      [182, 6.5, 0.62],
      [134, 5.2, 0.48],
      [88, 4.4, 0.34],
      [48, 3.6, 0.22]
    ]) {
      const bGr = ctx.createRadialGradient(31, by - 1, 0.5, 32, by, br);
      bGr.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      bGr.addColorStop(1, 'rgba(205, 232, 255, 0.0)');
      ctx.fillStyle = bGr;
      ctx.beginPath();
      ctx.arc(32, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    // Primary bright teardrop meniscus head at bottom (y = 236)
    const headGr = ctx.createRadialGradient(30, 233, 1.2, 32, 236, 16);
    headGr.addColorStop(0.0, 'rgba(255, 255, 255, 0.98)');
    headGr.addColorStop(0.38, 'rgba(225, 242, 255, 0.72)');
    headGr.addColorStop(0.75, 'rgba(195, 225, 255, 0.22)');
    headGr.addColorStop(1.0, 'rgba(185, 220, 255, 0.0)');
    ctx.fillStyle = headGr;
    ctx.beginPath();
    ctx.arc(32, 236, 16, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  /** Sculpted 3D teardrop water-droplet geometry for physical canopy edge drips */
  const createTeardropBeadGeometry = (): THREE.BufferGeometry => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12; // 0 = bottom rounded belly, 1 = upper pinched teardrop apex
      const y = (t - 0.36) * 0.036;
      const r = Math.sin(Math.pow(t, 0.68) * Math.PI) * (1.0 - t * 0.42) * 0.0095;
      pts.push(new THREE.Vector2(Math.max(0.0004, r), y));
    }
    return new THREE.LatheGeometry(pts, 10);
  };

  const capillaryRippleTex = createCapillaryRippleTexture();

  // --- LAYER 1: 520 Optical Slanted Falling Raindrop Filaments (strictly excludes gym interior!) ---
  const RAIN_COUNT = 520;
  const rainGeo = createCrossedRibbonGeometry(0.015, 0.76);
  const rainMat = new THREE.MeshBasicMaterial({
    map: createRainFilamentTexture(),
    color: '#d8ecff',
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
  rainMesh.frustumCulled = false;
  rainMesh.layers.set(LAYER_NO_REFLECT);

  interface RainStreak {
    x: number;
    y: number;
    z: number;
    speed: number;
    lenScale: number;
    minY: number;
  }
  const rainStreaks: RainStreak[] = [];

  for (let i = 0; i < RAIN_COUNT; i++) {
    const rx = OUT_MIN_X + 0.5 + rainRand() * (OUTER_W - 1.0);
    const rz = OUT_MIN_Z + 0.5 + rainRand() * (OUTER_D - 1.0);
    // Strictly reset above gym roof (y = 4.95) over interior so ZERO rain ever enters AURA CLUB!
    const overGym = rx > -10.1 && rx < 10.1 && rz > -7.3 && rz < 5.5;
    const minY = overGym ? 4.95 : 0.10;
    const maxY = 26.0;
    rainStreaks.push({
      x: rx,
      y: minY + rainRand() * (maxY - minY),
      z: rz,
      speed: 14.0 + rainRand() * 6.8,
      lenScale: 0.68 + rainRand() * 0.68,
      minY
    });
  }
  group.add(rainMesh);

  // --- LAYER 2: 84 Delicate Refractive Micro-Bead Bounces + 48 Surface Crown-Splash Coronas ---
  const SPLASH_COUNT = 84;
  const CROWN_COUNT = 48;
  const splashGeo = createCrossedRibbonGeometry(0.022, 0.026);
  const splashMat = new THREE.MeshBasicMaterial({
    map: createMicroBeadTexture(),
    color: '#eef7ff',
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, SPLASH_COUNT);
  splashMesh.frustumCulled = false;
  splashMesh.renderOrder = 4;
  splashMesh.layers.set(LAYER_NO_REFLECT);

  const crownGeo = new THREE.PlaneGeometry(1, 1);
  crownGeo.rotateX(-Math.PI / 2);
  const crownMat = new THREE.MeshBasicMaterial({
    map: createCrownSplashTexture(),
    color: '#e6f3ff',
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const crownMesh = new THREE.InstancedMesh(crownGeo, crownMat, CROWN_COUNT);
  crownMesh.frustumCulled = false;
  crownMesh.renderOrder = 4;
  crownMesh.layers.set(LAYER_NO_REFLECT);

  interface BallisticSplash {
    x0: number;
    y0: number;
    z0: number;
    vx: number;
    vy0: number;
    vz: number;
    age: number;
    lifetime: number;
  }
  const splashes: BallisticSplash[] = [];

  const resetSplash = (s: BallisticSplash, randomAge: boolean) => {
    const roll = rainRand();
    if (roll < 0.22) {
      // Bounce delicately off the sculpted hood & panoramic roof of the parked GT Sports Coupe!
      s.x0 = -2.2 + rainRand() * 3.0;
      s.z0 = 10.45 + rainRand() * 1.4;
      s.y0 = s.x0 > 0.15 ? 0.65 : 1.15;
    } else if (roll < 0.36) {
      // Wet granite sidewalk & crosswalk curb splashes
      s.x0 = -10.5 + rainRand() * 21.0;
      s.z0 = 7.2 + rainRand() * 2.4;
      s.y0 = SIDEWALK_Y + 0.008;
    } else {
      const p = CURATED_PUDDLES[Math.floor(rainRand() * CURATED_PUDDLES.length)];
      const ang = rainRand() * Math.PI * 2;
      const r = Math.sqrt(rainRand()) * 0.76;
      s.x0 = p.x + Math.cos(ang) * p.rx * r;
      s.z0 = p.z + Math.sin(ang) * p.rz * r;
      s.y0 = ROAD_ASPHALT_Y + 0.012;
    }
    const dir = rainRand() * Math.PI * 2;
    const hSpeed = 0.14 + rainRand() * 0.36;
    s.vx = Math.cos(dir) * hSpeed;
    s.vz = Math.sin(dir) * hSpeed;
    s.vy0 = 0.66 + rainRand() * 0.58; // True delicate 2.2cm..7.2cm raindrop bounce height!
    s.lifetime = (2.0 * s.vy0) / 9.81;
    s.age = randomAge ? rainRand() * s.lifetime : 0;
  };

  for (let i = 0; i < SPLASH_COUNT; i++) {
    const sp: BallisticSplash = { x0: 0, y0: 0, z0: 0, vx: 0, vy0: 0.9, vz: 0, age: 0, lifetime: 0.2 };
    resetSplash(sp, true);
    splashes.push(sp);
  }
  group.add(splashMesh);
  group.add(crownMesh);

  // --- LAYER 3A: 96 Multi-Harmonic Concentric Capillary Puddle Ripples (0.13m..0.29m radius) ---
  const RIPPLE_COUNT = 96;
  const rippleGeo = new THREE.PlaneGeometry(2, 2);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleMat = new THREE.MeshBasicMaterial({
    map: capillaryRippleTex,
    color: '#d2e6ff',
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, RIPPLE_COUNT);
  rippleMesh.frustumCulled = false;
  rippleMesh.renderOrder = 3;
  rippleMesh.layers.set(LAYER_NO_REFLECT);

  const rippleSpots: { x: number; z: number; phase: number; speed: number; maxR: number }[] = [];
  for (let i = 0; i < RIPPLE_COUNT; i++) {
    const p = CURATED_PUDDLES[i % CURATED_PUDDLES.length];
    const ang = rainRand() * Math.PI * 2;
    const radFrac = Math.sqrt(rainRand()) * 0.68;
    rippleSpots.push({
      x: p.x + Math.cos(ang) * p.rx * radFrac,
      z: p.z + Math.sin(ang) * p.rz * radFrac,
      phase: rainRand(),
      speed: 0.68 + rainRand() * 0.44,
      maxR: 0.13 + rainRand() * 0.16
    });
  }
  group.add(rippleMesh);

  // --- LAYER 3B: 32 Gravity-Accelerated Canopy Edge Water Drips + Pavement Splash Micro-Rings ---
  const CANOPY_DRIP_COUNT = 32;
  const canopyDripGeo = createTeardropBeadGeometry();
  const canopyDripMat = new THREE.MeshBasicMaterial({
    color: '#e8f5ff',
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const canopyDripMesh = new THREE.InstancedMesh(canopyDripGeo, canopyDripMat, CANOPY_DRIP_COUNT);
  canopyDripMesh.frustumCulled = false;
  canopyDripMesh.renderOrder = 5;
  canopyDripMesh.layers.set(LAYER_NO_REFLECT);

  const canopyDripRingMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, CANOPY_DRIP_COUNT);
  canopyDripRingMesh.frustumCulled = false;
  canopyDripRingMesh.renderOrder = 4;
  canopyDripRingMesh.layers.set(LAYER_NO_REFLECT);

  interface CanopyDripState {
    x: number;
    z: number;
    yLip: number;
    yGround: number;
    swellDur: number;
    fallDur: number;
    ringDur: number;
    cycleDur: number;
    age: number;
  }
  const canopyDrips: CanopyDripState[] = [];
  for (let i = 0; i < CANOPY_DRIP_COUNT; i++) {
    let dx: number;
    let dz: number;
    let yGround: number;
    if (i < 12) {
      // AURA CLUB South cantilevered steel entrance canopy brass drip lip (z = 6.50, x ∈ [-8.28, -4.72])
      dx = -8.28 + ((i + 0.2 + rainRand() * 0.6) / 12) * 3.56;
      dz = 6.50 + (rainRand() - 0.5) * 0.02;
      yGround = 0.012;
    } else if (i < 24) {
      // KINETIC ROASTERY South cantilevered canopy drip lip (z = 9.13, x ∈ [-20.8, -13.0])
      const j = i - 12;
      dx = -20.8 + ((j + 0.2 + rainRand() * 0.6) / 12) * 7.8;
      dz = 9.13 + (rainRand() - 0.5) * 0.02;
      yGround = SIDEWALK_Y + 0.008;
    } else {
      // NOIR GALLERY East cantilevered canopy drip lip (x = 11.93, z ∈ [-14.6, -10.4])
      const j = i - 24;
      dx = 11.93 + (rainRand() - 0.5) * 0.02;
      dz = -14.6 + ((j + 0.2 + rainRand() * 0.6) / 8) * 4.2;
      yGround = SIDEWALK_Y + 0.008;
    }
    const yLip = 3.102;
    const swellDur = 0.36 + rainRand() * 0.34;
    const fallDur = Math.sqrt((2.0 * (yLip - yGround)) / 9.81); // Exact free-fall t = sqrt(2h/g) ≈ 0.795s!
    const ringDur = 0.34;
    const pauseDur = 0.12 + rainRand() * 0.42;
    const cycleDur = swellDur + fallDur + ringDur + pauseDur;
    canopyDrips.push({
      x: dx,
      z: dz,
      yLip,
      yGround,
      swellDur,
      fallDur,
      ringDur,
      cycleDur,
      age: rainRand() * cycleDur
    });
  }
  group.add(canopyDripMesh);
  group.add(canopyDripRingMesh);

  // --- LAYER 3C: 44 Optical Beaded Meniscus Raindrop Trails on AURA CLUB South (z=5.23) & East (x=9.83) Glass ---
  const GLASS_STREAK_COUNT = 44;
  const glassStreakGeo = new THREE.PlaneGeometry(0.024, 0.30);
  const glassStreakMat = new THREE.MeshBasicMaterial({
    map: createBeadedGlassStreakTexture(),
    color: '#e2f2ff',
    transparent: true,
    opacity: 0.46,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const glassStreakMesh = new THREE.InstancedMesh(
    glassStreakGeo,
    glassStreakMat,
    GLASS_STREAK_COUNT
  );
  glassStreakMesh.frustumCulled = false;
  glassStreakMesh.renderOrder = 4;
  glassStreakMesh.layers.set(LAYER_NO_REFLECT);

  interface GlassStreak {
    wall: 'south' | 'east';
    coord: number; // X on south wall, Z on east wall
    y: number;
    speed: number;
    phase: number;
    lenScale: number;
  }
  const glassStreaks: GlassStreak[] = [];

  // Exact glass clear bays on AURA CLUB South curtain wall (avoiding mullions & doorway [-7.8..-5.2])
  const southGlassBays: [number, number][] = [
    [-9.55, -8.0],
    [-4.95, -2.78],
    [-2.42, -0.18],
    [0.18, 2.42],
    [2.78, 5.02],
    [5.38, 7.32],
    [7.68, 9.55]
  ];
  const eastGlassBays: [number, number][] = [
    [-6.78, -4.72],
    [-4.38, -2.28],
    [-1.94, 0.14],
    [0.48, 2.58],
    [2.94, 4.98]
  ];

  for (let i = 0; i < GLASS_STREAK_COUNT; i++) {
    if (i < 28) {
      const bay = southGlassBays[i % southGlassBays.length];
      glassStreaks.push({
        wall: 'south',
        coord: bay[0] + rainRand() * (bay[1] - bay[0]),
        y: 0.26 + rainRand() * 2.74, // Stays strictly inside lower floor-to-ceiling glass below y=3.22 transom!
        speed: 0.18 + rainRand() * 0.22,
        phase: rainRand() * Math.PI * 2,
        lenScale: 0.68 + rainRand() * 0.78
      });
    } else {
      const bay = eastGlassBays[(i - 28) % eastGlassBays.length];
      glassStreaks.push({
        wall: 'east',
        coord: bay[0] + rainRand() * (bay[1] - bay[0]),
        y: 0.26 + rainRand() * 2.74,
        speed: 0.18 + rainRand() * 0.22,
        phase: rainRand() * Math.PI * 2,
        lenScale: 0.68 + rainRand() * 0.78
      });
    }
  }
  group.add(glassStreakMesh);

  // ==========================================================================
  // 6. MOOD STATE & REAL-TIME PHYSICS + ANIMATION LOOP
  // ==========================================================================
  let currentMood: LightingMood = 'midnight';
  let rainVisible = true;
  let rippleIntensity = 0.82;
  let steamBaseOpacity = 0.22;

  const setMood = (mood: LightingMood) => {
    currentMood = mood;

    for (const target of moodTargets) {
      const intensity =
        mood === 'midnight' ? target.midnight : mood === 'dusk' ? target.dusk : target.morning;
      target.mat.emissiveIntensity = intensity;
      if (mood === 'midnight' && target.midnightColor !== undefined) {
        target.mat.emissive.setHex(target.midnightColor);
      } else if (mood === 'dusk' && target.duskColor !== undefined) {
        target.mat.emissive.setHex(target.duskColor);
      } else if (mood === 'morning' && target.morningColor !== undefined) {
        target.mat.emissive.setHex(target.morningColor);
      }
    }

    const refColor = roadReflectorUniforms?.['color']?.value;
    const refRipple = roadReflectorUniforms?.['uRippleStrength'] as { value: number } | undefined;

    if (mood === 'midnight') {
      rainVisible = true;
      rainMesh.visible = true;
      splashMesh.visible = true;
      crownMesh.visible = true;
      rippleMesh.visible = true;
      canopyDripMesh.visible = true;
      canopyDripRingMesh.visible = true;
      glassStreakMesh.visible = true;
      rainMat.opacity = 0.42;
      splashMat.opacity = 0.78;
      crownMat.opacity = 0.62;
      rippleMat.opacity = 0.36;
      canopyDripMat.opacity = 0.82;
      glassStreakMat.opacity = 0.46;
      rippleIntensity = 0.88;
      if (refRipple) refRipple.value = 0.92;

      steamBaseOpacity = 0.22;
      sharedSteamWarmColor.setHex(0xffd292);
      sharedSteamCoolColor.setHex(0xb2c6e4);
      for (const sw of steamWisps) sw.uniforms.uAmberScatter.value = 0.82;

      wetAsphaltMat.alphaMap = alphaMapWet;
      wetAsphaltMat.roughness = 0.78;
      wetAsphaltMat.needsUpdate = true;
      if (refColor instanceof THREE.Color) refColor.setHex(0x62708a);

      mistConeMat.visible = true;
      (mistConeMat.uniforms.uOpacity as { value: number }).value = 0.12;
      (mistConeMat.uniforms.uColor.value as THREE.Color).setHex(0xffd296);
      lampGroundWashMat.visible = true;
      lampGroundWashMat.opacity = 0.14;

      heroCoupe.frontGlowMat.opacity = 0.18;
      heroCoupe.rearGlowMat.opacity = 0.22;
      sedanVehicle.headlightGlowMat.opacity = 0.24;
      suvVehicle.headlightGlowMat.opacity = 0.24;
    } else if (mood === 'dusk') {
      rainVisible = true;
      rainMesh.visible = true;
      splashMesh.visible = true;
      crownMesh.visible = true;
      rippleMesh.visible = true;
      canopyDripMesh.visible = true;
      canopyDripRingMesh.visible = true;
      glassStreakMesh.visible = true;
      rainMat.opacity = 0.26;
      splashMat.opacity = 0.56;
      crownMat.opacity = 0.46;
      rippleMat.opacity = 0.26;
      canopyDripMat.opacity = 0.68;
      glassStreakMat.opacity = 0.30;
      rippleIntensity = 0.60;
      if (refRipple) refRipple.value = 0.58;

      steamBaseOpacity = 0.19;
      sharedSteamWarmColor.setHex(0xffbe76);
      sharedSteamCoolColor.setHex(0xc8bfd8);
      for (const sw of steamWisps) sw.uniforms.uAmberScatter.value = 0.76;

      wetAsphaltMat.alphaMap = alphaMapWet;
      wetAsphaltMat.roughness = 0.8;
      wetAsphaltMat.needsUpdate = true;
      if (refColor instanceof THREE.Color) refColor.setHex(0x746d86);

      mistConeMat.visible = true;
      (mistConeMat.uniforms.uOpacity as { value: number }).value = 0.085;
      (mistConeMat.uniforms.uColor.value as THREE.Color).setHex(0xffb86a);
      lampGroundWashMat.visible = true;
      lampGroundWashMat.opacity = 0.1;

      heroCoupe.frontGlowMat.opacity = 0.12;
      heroCoupe.rearGlowMat.opacity = 0.16;
      sedanVehicle.headlightGlowMat.opacity = 0.16;
      suvVehicle.headlightGlowMat.opacity = 0.16;
    } else {
      // Crisp post-rain morning sunlight: rain & puddle ripples stop cleanly, gentle cool steam wisps remain!
      rainVisible = false;
      rainMesh.visible = false;
      splashMesh.visible = false;
      crownMesh.visible = false;
      rippleMesh.visible = false;
      canopyDripMesh.visible = false;
      canopyDripRingMesh.visible = false;
      glassStreakMesh.visible = false;
      rippleIntensity = 0;
      if (refRipple) refRipple.value = 0.0;

      steamBaseOpacity = 0.14;
      sharedSteamWarmColor.setHex(0xf8efe2);
      sharedSteamCoolColor.setHex(0xe2eaf5);
      for (const sw of steamWisps) sw.uniforms.uAmberScatter.value = 0.28;

      wetAsphaltMat.alphaMap = alphaMapMorning;
      wetAsphaltMat.roughness = 0.86;
      wetAsphaltMat.needsUpdate = true;
      if (refColor instanceof THREE.Color) refColor.setHex(0x525864);

      mistConeMat.visible = false;
      lampGroundWashMat.visible = false;

      heroCoupe.frontGlowMat.opacity = 0.0;
      heroCoupe.rearGlowMat.opacity = 0.04;
      sedanVehicle.headlightGlowMat.opacity = 0.04;
      suvVehicle.headlightGlowMat.opacity = 0.04;
    }
  };

  /** Smooth edge ease so gliding traffic enters & leaves diorama cleanly without sudden popping */
  const edgeFadeScale = (coord: number, fadeStart: number, limit: number): number => {
    const abs = Math.abs(coord);
    if (abs <= fadeStart) return 1.0;
    const t = THREE.MathUtils.clamp((limit - abs) / (limit - fadeStart), 0, 1);
    return Math.max(0.001, t * t * (3 - 2 * t));
  };

  /**
   * Real physical vehicle kinematics + spring-damped brake/acceleration suspension pitch
   * + dynamic brake-light flare + exact no-slip wheel rotation!
   */
  const stepVehiclePhysics = (
    v: PhysicsTrafficVehicle,
    dt: number,
    cruiseSpeed: number,
    stopCenterCoord: number,
    approachMin: number,
    mustStop: boolean,
    minWrap: number,
    maxWrap: number
  ) => {
    const distToStop = stopCenterCoord - v.pos;
    const approachingRed = mustStop && v.pos > approachMin && distToStop > -0.35;

    let targetAccel: number;
    if (approachingRed) {
      if (distToStop <= 0.12 && v.velocity < 0.35) {
        targetAccel = -v.velocity / Math.max(dt, 0.016);
      } else {
        const safeDist = Math.max(0.25, distToStop);
        // Kinematic stopping deceleration a = -v^2 / (2d), clamped to crisp urban braking
        const neededDecel = -(v.velocity * v.velocity) / (2 * safeDist);
        targetAccel = THREE.MathUtils.clamp(neededDecel - 0.35, -7.2, -0.4);
      }
    } else {
      // Smooth progressive acceleration back up to cruise speed
      const speedErr = cruiseSpeed - v.velocity;
      targetAccel = THREE.MathUtils.clamp(speedErr * 1.45, -4.0, 3.2);
    }

    const prevV = v.velocity;
    v.velocity = THREE.MathUtils.clamp(v.velocity + targetAccel * dt, 0, cruiseSpeed);
    v.accel = (v.velocity - prevV) / Math.max(dt, 0.001);

    v.pos += v.velocity * dt;
    if (v.pos > maxWrap) {
      v.pos = minWrap;
      v.velocity = cruiseSpeed * 0.85;
      v.pitch = 0;
      v.pitchVel = 0;
    }

    // Spring-damper suspension pitch: braking (accel < 0) pitches nose DOWN (rotZ < 0)!
    // Accelerating (accel > 0) squats rear DOWN / nose UP (rotZ > 0)!
    const targetPitch = THREE.MathUtils.clamp(v.accel * 0.0078, -0.042, 0.026);
    const springK = 42.0;
    const dampC = 9.2;
    const springForce = (targetPitch - v.pitch) * springK - v.pitchVel * dampC;
    v.pitchVel += springForce * dt;
    v.pitch += v.pitchVel * dt;
    v.chassisGroup.rotation.z = v.pitch;
    v.chassisGroup.position.y = -Math.abs(v.pitch) * 0.14;

    // Dynamic brake light flare while decelerating or held at red light!
    const isBraking = v.accel < -0.45 || (approachingRed && v.velocity < 0.35);
    const morningScale = currentMood === 'morning' ? 0.65 : 1.0;
    const targetBrakeIntensity = (isBraking ? 3.35 : 1.25) * morningScale;
    v.brakeLightMat.emissiveIntensity = THREE.MathUtils.lerp(
      v.brakeLightMat.emissiveIntensity,
      targetBrakeIntensity,
      Math.min(1, dt * 12)
    );
    const targetRearWash =
      currentMood === 'morning' ? 0.04 : isBraking ? 0.34 : currentMood === 'dusk' ? 0.14 : 0.19;
    v.taillightGlowMat.opacity = THREE.MathUtils.lerp(
      v.taillightGlowMat.opacity,
      targetRearWash,
      Math.min(1, dt * 10)
    );

    // Exact physical no-slip wheel rotation: dTheta = v * dt / R
    const dTheta = (v.velocity * dt) / v.wheelRadius;
    for (const w of v.wheels) {
      w.rotation.z -= dTheta;
    }
  };

  const tmpColor = new THREE.Color();

  const update = (dt: number, elapsed: number) => {
    const safeDt = Math.min(dt, 0.06);

    // 0. Wet-Street Planar Reflector Water Ripple Time Uniform + 18 Rising Urban Steam Wisps
    const refTime = roadReflectorUniforms?.['uTime'] as { value: number } | undefined;
    if (refTime) {
      refTime.value = elapsed;
    }

    for (let i = 0; i < STEAM_WISP_COUNT; i++) {
      const sw = steamWisps[i];
      const p = (sw.phase + elapsed * sw.riseSpeed) % 1.0;
      const easedRise = p * (1.15 - 0.15 * p);
      const wy = ROAD_MARKING_Y + 0.10 + easedRise * sw.maxHeight;
      const windDrift = p * p * 0.68;
      const curlX = Math.sin(elapsed * 1.15 + i * 1.7) * 0.14 * p;
      const curlZ = Math.cos(elapsed * 0.95 + i * 2.1) * 0.12 * p;

      sw.mesh.position.set(
        sw.ventX + sw.offsetX + Math.cos(sw.driftAngle) * windDrift + curlX,
        wy,
        sw.ventZ + sw.offsetZ + Math.sin(sw.driftAngle) * windDrift + curlZ
      );
      const billow = sw.baseScale * (0.62 + p * 1.95);
      sw.mesh.scale.set(billow, billow * (0.92 + p * 0.34), 1);

      const fadeIn = THREE.MathUtils.smoothstep(p, 0.0, 0.18);
      const fadeOut = 1.0 - THREE.MathUtils.smoothstep(p, 0.36, 1.0);
      sw.uniforms.uOpacity.value = fadeIn * fadeOut * steamBaseOpacity;
      sw.uniforms.uRoll.value += sw.spinSpeed * safeDt;
    }

    // 1. Animated Intersection Traffic Signal Cycle (Green 8s -> Amber 2s -> Red 7s = 17s loop)
    const cycleT = elapsed % 17.0;
    const isEastGreen = cycleT < 8.0;
    const isEastAmber = cycleT >= 8.0 && cycleT < 10.0;
    const isEastRed = cycleT >= 10.0;
    const sigBright = currentMood === 'morning' ? 2.1 : 3.0;

    eastGreenMat.emissiveIntensity = isEastGreen ? sigBright : 0.06;
    eastAmberMat.emissiveIntensity = isEastAmber ? sigBright : 0.06;
    eastRedMat.emissiveIntensity = isEastRed ? sigBright : 0.06;

    // South Ave complementary phase (Green 10.0..15.0s, Amber 15.0..17.0s, Red 0..10.0s)
    const isSouthGreen = cycleT >= 10.0 && cycleT < 15.0;
    const isSouthAmber = cycleT >= 15.0;
    const isSouthRed = cycleT < 10.0;

    southGreenMat.emissiveIntensity = isSouthGreen ? sigBright : 0.06;
    southAmberMat.emissiveIntensity = isSouthAmber ? sigBright : 0.06;
    southRedMat.emissiveIntensity = isSouthRed ? sigBright : 0.06;

    // Live Pedestrian Countdown synced directly to East Red (safe to cross East Ave!)
    const pedSecs = isEastRed
      ? Math.max(1, Math.ceil(17.0 - cycleT))
      : Math.max(1, Math.ceil(10.0 - cycleT));
    updatePedCountdown(isEastRed, pedSecs);

    // 2. Live Transit Shelter LED Arrival Ticker
    updateTransitTicker(elapsed);

    // 3. Spinning Rooftop HVAC Cooling-Tower Impellers & Pulsing FAA Aviation Beacons
    for (let i = 0; i < spinningFans.length; i++) {
      spinningFans[i].rotation.y += safeDt * (2.6 + (i % 3) * 0.45);
    }
    for (let i = 0; i < aviationBeacons.length; i++) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.5 + i * 1.25);
      const baseB = currentMood === 'morning' ? 0.55 : 1.0;
      aviationBeacons[i].emissiveIntensity = (0.35 + 2.95 * Math.pow(pulse, 3)) * baseB;
    }

    // 4. Real Acceleration, Braking & Suspension Physics for Both Avenue Vehicles
    // South Avenue Luxury Sedan (+X along z = 15.1, stops before South crosswalk stop bar x = 8.15 -> center at 5.35)
    stepVehiclePhysics(
      sedanVehicle,
      safeDt,
      6.4,
      5.35,
      -4.5,
      isSouthRed || isSouthAmber,
      -21.1,
      21.1
    );
    sedanVehicle.root.position.x = sedanVehicle.pos;
    sedanVehicle.root.scale.setScalar(edgeFadeScale(sedanVehicle.pos, 18.8, 21.05));

    // East Avenue Urban EV SUV (+Z along x = 18.6, stops before East crosswalk stop bar z = 5.75 -> center at 3.25)
    stepVehiclePhysics(
      suvVehicle,
      safeDt,
      5.8,
      3.25,
      -6.5,
      isEastRed || isEastAmber,
      -17.1,
      17.1
    );
    suvVehicle.root.position.z = suvVehicle.pos;
    suvVehicle.root.scale.setScalar(edgeFadeScale(suvVehicle.pos, 15.0, 17.05));

    // 5. 5-Layer Optical Rain & Water Droplet Physics (Filaments + Micro-Beads + Crown Coronas + Capillary Ripples + Canopy Drips + Glass Trails)
    if (rainVisible) {
      // Layer 1: 520 Optical tapered raindrop filaments
      const windDriftX = -1.05;
      const windTiltZ = 0.072;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const drop = rainStreaks[i];
        drop.y -= drop.speed * safeDt;
        drop.x += windDriftX * safeDt;
        if (drop.y < drop.minY) {
          drop.y = 24.5 + (i % 9) * 0.32;
          if (drop.x < OUT_MIN_X + 0.6) {
            drop.x = OUT_MAX_X - 0.8;
          }
        }
        tmpDummy.position.set(drop.x, drop.y, drop.z);
        tmpDummy.rotation.set(0.03, 0, windTiltZ);
        tmpDummy.scale.set(1, drop.lenScale, 1);
        tmpDummy.updateMatrix();
        rainMesh.setMatrixAt(i, tmpDummy.matrix);
      }
      rainMesh.instanceMatrix.needsUpdate = true;

      // Layer 2: 84 Refractive Micro-Bead Bounces + 48 Surface Crown-Splash Coronas
      for (let i = 0; i < SPLASH_COUNT; i++) {
        const sp = splashes[i];
        sp.age += safeDt;
        if (sp.age >= sp.lifetime) {
          resetSplash(sp, false);
        }
        const t = sp.age;
        const px = sp.x0 + sp.vx * t;
        const py = sp.y0 + sp.vy0 * t - 0.5 * 9.81 * t * t;
        const pz = sp.z0 + sp.vz * t;
        const frac = t / sp.lifetime;
        const sScale = Math.sin(frac * Math.PI);
        const vyNow = sp.vy0 - 9.81 * t;

        tmpDummy.position.set(px, Math.max(sp.y0, py), pz);
        tmpDummy.rotation.set(0, 0, 0);
        tmpDummy.scale.set(0.75 * sScale, (0.9 + Math.abs(vyNow) * 0.42) * sScale, 0.75 * sScale);
        tmpDummy.updateMatrix();
        splashMesh.setMatrixAt(i, tmpDummy.matrix);
        splashMesh.setColorAt(
          i,
          tmpColor.setRGB(0.80 * sScale, 0.90 * sScale, 1.0 * sScale)
        );

        // First 48 impacts also flash a crisp 11-pearl surface crown-splash corona at (x0, y0, z0)!
        if (i < CROWN_COUNT) {
          const crownProg = THREE.MathUtils.clamp(t / 0.145, 0, 1);
          const crownAlive = crownProg < 1.0 ? Math.sin(crownProg * Math.PI) : 0.0;
          const crownDiameter = 0.042 + crownProg * 0.072;
          tmpDummy.position.set(sp.x0, sp.y0 + 0.003, sp.z0);
          tmpDummy.rotation.set(0, (i * 1.13) % (Math.PI * 2), 0);
          const cs = crownAlive > 0.005 ? crownDiameter : 0.0001;
          tmpDummy.scale.set(cs, 1, cs);
          tmpDummy.updateMatrix();
          crownMesh.setMatrixAt(i, tmpDummy.matrix);
          crownMesh.setColorAt(
            i,
            tmpColor.setRGB(0.78 * crownAlive, 0.90 * crownAlive, 1.0 * crownAlive)
          );
        }
      }
      splashMesh.instanceMatrix.needsUpdate = true;
      if (splashMesh.instanceColor) splashMesh.instanceColor.needsUpdate = true;
      crownMesh.instanceMatrix.needsUpdate = true;
      if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;

      // Layer 3A: 96 Multi-Harmonic Concentric Capillary Puddle Ripples (0.13m..0.29m)
      for (let i = 0; i < RIPPLE_COUNT; i++) {
        const spot = rippleSpots[i];
        const p = (spot.phase + elapsed * spot.speed) % 1.0;
        const r = 0.025 + Math.pow(p, 0.78) * spot.maxR;
        const fade = Math.sin(p * Math.PI) * Math.pow(1.0 - p, 0.55) * rippleIntensity;
        tmpDummy.position.set(spot.x, ROAD_RIPPLE_Y, spot.z);
        tmpDummy.rotation.set(0, (i * 0.73) % (Math.PI * 2), 0);
        tmpDummy.scale.set(r, 1, r);
        tmpDummy.updateMatrix();
        rippleMesh.setMatrixAt(i, tmpDummy.matrix);
        rippleMesh.setColorAt(i, tmpColor.setRGB(0.74 * fade, 0.88 * fade, 1.0 * fade));
      }
      rippleMesh.instanceMatrix.needsUpdate = true;
      if (rippleMesh.instanceColor) rippleMesh.instanceColor.needsUpdate = true;

      // Layer 3B: 32 Physical Canopy Edge Water Drips (Pendant Swell -> 9.81 m/s^2 Free-Fall -> Pavement Splash Ring!)
      for (let i = 0; i < CANOPY_DRIP_COUNT; i++) {
        const cd = canopyDrips[i];
        cd.age = (cd.age + safeDt) % cd.cycleDur;
        const t = cd.age;

        let dropY = cd.yLip;
        let dropSX = 0.0001;
        let dropSY = 0.0001;
        let ringScale = 0.0001;
        let ringFade = 0.0;

        if (t < cd.swellDur) {
          // Stage 1: Pendant teardrop swelling underneath canopy brass drip edge
          const sp = t / cd.swellDur;
          const grow = 0.35 + 0.65 * (sp * sp * (3 - 2 * sp));
          dropY = cd.yLip - 0.012 * grow;
          dropSX = grow;
          dropSY = grow * (0.9 + 0.35 * sp);
        } else if (t < cd.swellDur + cd.fallDur) {
          // Stage 2: Gravity-accelerated free fall y = yLip - 0.5 * g * dt^2
          const tf = t - cd.swellDur;
          const vFall = 9.81 * tf;
          dropY = Math.max(cd.yGround, cd.yLip - 0.5 * 9.81 * tf * tf);
          dropSX = 0.84;
          dropSY = 1.0 + vFall * 0.24;
        } else if (t < cd.swellDur + cd.fallDur + cd.ringDur) {
          // Stage 3: Expanding concentric capillary splash ring on wet terrace / sidewalk
          const tr = (t - cd.swellDur - cd.fallDur) / cd.ringDur;
          ringScale = 0.022 + Math.pow(tr, 0.72) * 0.135;
          ringFade = Math.sin(tr * Math.PI) * (1.0 - tr * 0.4) * rippleIntensity;
        }

        tmpDummy.position.set(cd.x, dropY, cd.z);
        tmpDummy.rotation.set(0, 0, 0);
        tmpDummy.scale.set(dropSX, dropSY, dropSX);
        tmpDummy.updateMatrix();
        canopyDripMesh.setMatrixAt(i, tmpDummy.matrix);

        tmpDummy.position.set(cd.x, cd.yGround + 0.004, cd.z);
        tmpDummy.rotation.set(0, i * 0.9, 0);
        tmpDummy.scale.set(ringScale, 1, ringScale);
        tmpDummy.updateMatrix();
        canopyDripRingMesh.setMatrixAt(i, tmpDummy.matrix);
        canopyDripRingMesh.setColorAt(
          i,
          tmpColor.setRGB(0.76 * ringFade, 0.89 * ringFade, 1.0 * ringFade)
        );
      }
      canopyDripMesh.instanceMatrix.needsUpdate = true;
      canopyDripRingMesh.instanceMatrix.needsUpdate = true;
      if (canopyDripRingMesh.instanceColor) canopyDripRingMesh.instanceColor.needsUpdate = true;

      // Layer 3C: 44 Optical Beaded Raindrop Trails sliding down AURA CLUB's South & East Glass
      for (let i = 0; i < GLASS_STREAK_COUNT; i++) {
        const gs = glassStreaks[i];
        // Realistic stick-slip meniscus trickle velocity modulation
        const pulse = Math.sin(elapsed * 2.8 + gs.phase);
        const trickle = 0.25 + 0.75 * Math.pow(Math.max(0, 0.5 + 0.5 * pulse), 2.2);
        gs.y -= gs.speed * trickle * safeDt;
        if (gs.y < 0.22) {
          gs.y = 3.02;
        }
        if (gs.wall === 'south') {
          tmpDummy.position.set(gs.coord, gs.y, 5.23);
          tmpDummy.rotation.set(0, 0, 0);
        } else {
          tmpDummy.position.set(9.83, gs.y, gs.coord);
          tmpDummy.rotation.set(0, Math.PI / 2, 0);
        }
        tmpDummy.scale.set(1, gs.lenScale, 1);
        tmpDummy.updateMatrix();
        glassStreakMesh.setMatrixAt(i, tmpDummy.matrix);
      }
      glassStreakMesh.instanceMatrix.needsUpdate = true;
    }
  };

  // Batch all static skyscraper, street, sidewalk & prop meshes by material (zero visual change!)
  mergeStaticMeshes(group, [
    ...spinningFans,
    sedanVehicle.root,
    suvVehicle.root,
    steamWispsGroup
  ]);

  // Initialize default midnight rainy reflections & first frame matrices
  setMood('midnight');
  update(0.016, 0.0);

  return {
    id: 'metropolis',
    label: '繁华都市',
    group,
    colliders,
    dioramaCamera: {
      position: [44.2, 31.2, 47.0],
      target: [-1.8, 7.6, -1.8]
    },
    setMood,
    update
  };
}
