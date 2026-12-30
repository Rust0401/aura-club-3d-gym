import * as THREE from 'three';
import type { ColliderBox, LightingMood } from '../../core/types';
import { createBeveledBox, enableShadows } from '../../materials/geometryHelpers';
import {
  WORLD_BOUNDS,
  type ExteriorWorldContext,
  type ExteriorWorldHandle
} from './worldTypes';

// ============================================================================
// DETERMINISTIC PRNG & MATH UTILITIES
// ============================================================================

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function makeRepeatTex(
  canvas: HTMLCanvasElement,
  rx: number,
  ry: number,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// PROCEDURAL CANVAS TEXTURE ATELIER (AMAN / NORDIC ALPINE PALETTE)
// ============================================================================

interface NatureTextures {
  mossMap: THREE.CanvasTexture;
  mossBump: THREE.CanvasTexture;
  slateMap: THREE.CanvasTexture;
  slateBump: THREE.CanvasTexture;
  cedarMap: THREE.CanvasTexture;
  cedarBump: THREE.CanvasTexture;
  flagstoneMap: THREE.CanvasTexture;
  flagstoneBump: THREE.CanvasTexture;
  pineBarkMap: THREE.CanvasTexture;
  pineBarkBump: THREE.CanvasTexture;
  birchBarkMap: THREE.CanvasTexture;
  birchBarkBump: THREE.CanvasTexture;
  waterRippleBump: THREE.CanvasTexture;
  waterShimmerMap: THREE.CanvasTexture;
  rippleRingAlpha: THREE.CanvasTexture;
  linenMap: THREE.CanvasTexture;
  linenBump: THREE.CanvasTexture;
}

function createNatureTextures(): NatureTextures {
  // 1. Mossy Forest Floor & Alpine Meadow (map + bump)
  const [mossC, mossCtx] = makeCanvas(512, 512);
  const [mossBC, mossBCtx] = makeCanvas(512, 512);
  const rMoss = seededRandom(4101);
  mossCtx.fillStyle = '#4e6344';
  mossCtx.fillRect(0, 0, 512, 512);
  mossBCtx.fillStyle = '#7e7e7e';
  mossBCtx.fillRect(0, 0, 512, 512);

  // Soft organic moss & forest humus patches (wrapped across edges for clean tiling)
  for (let i = 0; i < 620; i++) {
    const x = rMoss() * 512;
    const y = rMoss() * 512;
    const rad = 10 + rMoss() * 34;
    const roll = rMoss();
    let col: string;
    if (roll < 0.34) {
      col = 'rgba(56, 86, 48, 0.24)'; // deep pine moss
    } else if (roll < 0.68) {
      col = 'rgba(92, 118, 66, 0.22)'; // sunlit clover meadow
    } else if (roll < 0.88) {
      col = 'rgba(62, 52, 40, 0.22)'; // rich forest humus soil
    } else {
      col = 'rgba(112, 118, 108, 0.16)'; // fine granite grit patch
    }
    const bv = roll < 0.68 ? 148 : 98;
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        const px = x + ox;
        const py = y + oy;
        if (px < -rad || px > 512 + rad || py < -rad || py > 512 + rad) continue;
        mossCtx.fillStyle = col;
        mossCtx.beginPath();
        mossCtx.arc(px, py, rad, 0, Math.PI * 2);
        mossCtx.fill();

        mossBCtx.fillStyle = `rgba(${bv},${bv},${bv},0.18)`;
        mossBCtx.beginPath();
        mossBCtx.arc(px, py, rad * 0.85, 0, Math.PI * 2);
        mossBCtx.fill();
      }
    }
  }
  // Fine moss tufts, fallen pine needles & scattered granite gravel specks
  for (let i = 0; i < 9500; i++) {
    const x = rMoss() * 512;
    const y = rMoss() * 512;
    const roll = rMoss();
    if (roll > 0.94) {
      // tiny pale alpine granite gravel speck
      const g = 138 + Math.floor(rMoss() * 52);
      mossCtx.fillStyle = `rgb(${g},${g + 2},${g - 2})`;
      mossCtx.fillRect(x, y, 2, 2);
      mossBCtx.fillStyle = '#dcdcdc';
      mossBCtx.fillRect(x, y, 2, 2);
    } else if (roll > 0.78) {
      // fine fallen russet pine needle
      const ang = rMoss() * Math.PI * 2;
      mossCtx.strokeStyle = 'rgba(104, 78, 50, 0.45)';
      mossCtx.lineWidth = 1;
      mossCtx.beginPath();
      mossCtx.moveTo(x, y);
      mossCtx.lineTo(x + Math.cos(ang) * 5, y + Math.sin(ang) * 5);
      mossCtx.stroke();
    } else {
      const g = 74 + Math.floor(rMoss() * 56);
      mossCtx.fillStyle = `rgba(${(g * 0.74) | 0},${g},${(g * 0.56) | 0},0.48)`;
      mossCtx.fillRect(x, y, 2, 2);
      const b = 95 + Math.floor(rMoss() * 75);
      mossBCtx.fillStyle = `rgb(${b},${b},${b})`;
      mossBCtx.fillRect(x, y, 2, 2);
    }
  }
  const mossMap = makeRepeatTex(mossC, 1, 1, true);
  const mossBump = makeRepeatTex(mossBC, 1, 1, false);

  // 2. Stratified Dark Alpine Slate (cliff diorama plinth & rock walls)
  const [slateC, slateCtx] = makeCanvas(512, 512);
  const [slateBC, slateBCtx] = makeCanvas(512, 512);
  const rSlate = seededRandom(4202);
  slateCtx.fillStyle = '#252a30';
  slateCtx.fillRect(0, 0, 512, 512);
  slateBCtx.fillStyle = '#808080';
  slateBCtx.fillRect(0, 0, 512, 512);

  for (let row = 0; row < 48; row++) {
    const y0 = row * (512 / 48);
    const bandH = 6 + rSlate() * 14;
    const base = 30 + Math.floor(rSlate() * 28);
    slateCtx.fillStyle = `rgba(${base},${base + 4},${base + 9},0.78)`;
    slateCtx.fillRect(0, y0, 512, bandH);
    const bVal = 92 + Math.floor(rSlate() * 78);
    slateBCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    slateBCtx.fillRect(0, y0, 512, bandH);

    // Geological strata fracture line
    slateCtx.strokeStyle = 'rgba(10, 12, 16, 0.72)';
    slateCtx.lineWidth = 1.4 + rSlate() * 1.4;
    slateCtx.beginPath();
    slateCtx.moveTo(0, y0);
    for (let x = 0; x <= 512; x += 32) {
      slateCtx.lineTo(x, y0 + Math.sin(x * 0.025 + row * 1.7) * 2.8);
    }
    slateCtx.stroke();

    slateBCtx.strokeStyle = '#282828';
    slateBCtx.lineWidth = 2.2;
    slateBCtx.beginPath();
    slateBCtx.moveTo(0, y0);
    for (let x = 0; x <= 512; x += 32) {
      slateBCtx.lineTo(x, y0 + Math.sin(x * 0.025 + row * 1.7) * 2.8);
    }
    slateBCtx.stroke();
  }
  for (let i = 0; i < 4200; i++) {
    const x = rSlate() * 512;
    const y = rSlate() * 512;
    const v = 24 + Math.floor(rSlate() * 44);
    slateCtx.fillStyle = `rgba(${v},${v + 3},${v + 7},0.22)`;
    slateCtx.fillRect(x, y, 3 + rSlate() * 8, 1.5);
  }
  const slateMap = makeRepeatTex(slateC, 4, 1, true);
  const slateBump = makeRepeatTex(slateBC, 4, 1, false);

  // 3. Warm Oiled Western Red Cedar Timber
  const [cedC, cedCtx] = makeCanvas(512, 512);
  const [cedBC, cedBCtx] = makeCanvas(512, 512);
  const rCed = seededRandom(4303);
  cedCtx.fillStyle = '#8b5835';
  cedCtx.fillRect(0, 0, 512, 512);
  cedBCtx.fillStyle = '#808080';
  cedBCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 2) {
    const wave = Math.sin(y * 0.055) * 16 + Math.sin(y * 0.19) * 6;
    const r = clamp(144 + wave + (rCed() - 0.5) * 14, 72, 205);
    const g = clamp(92 + wave * 0.68 + (rCed() - 0.5) * 10, 44, 148);
    const b = clamp(54 + wave * 0.45 + (rCed() - 0.5) * 8, 26, 98);
    cedCtx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    cedCtx.fillRect(0, y, 512, 2);
    const bv = clamp(128 + wave * 1.45, 70, 196);
    cedBCtx.fillStyle = `rgb(${bv | 0},${bv | 0},${bv | 0})`;
    cedBCtx.fillRect(0, y, 512, 2);
  }
  // Fine elongated wood pores
  for (let i = 0; i < 650; i++) {
    const x = rCed() * 512;
    const y = rCed() * 512;
    const len = 18 + rCed() * 55;
    cedCtx.fillStyle = `rgba(48, 24, 10, ${0.12 + rCed() * 0.16})`;
    cedCtx.fillRect(x, y, len, 1.4);
  }
  const cedarMap = makeRepeatTex(cedC, 1, 1, true);
  const cedarBump = makeRepeatTex(cedBC, 1, 1, false);

  // 4. Chiseled Dark Alpine Flagstone
  const [flgC, flgCtx] = makeCanvas(256, 256);
  const [flgBC, flgBCtx] = makeCanvas(256, 256);
  const rFlg = seededRandom(4404);
  flgCtx.fillStyle = '#333840';
  flgCtx.fillRect(0, 0, 256, 256);
  flgBCtx.fillStyle = '#808080';
  flgBCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) {
    const x = rFlg() * 256;
    const y = rFlg() * 256;
    const rad = 2 + rFlg() * 14;
    const v = 40 + Math.floor(rFlg() * 34);
    flgCtx.fillStyle = `rgba(${v},${v + 3},${v + 7},0.16)`;
    flgCtx.beginPath();
    flgCtx.arc(x, y, rad, 0, Math.PI * 2);
    flgCtx.fill();
    const bv = 96 + Math.floor(rFlg() * 68);
    flgBCtx.fillStyle = `rgba(${bv},${bv},${bv},0.22)`;
    flgBCtx.beginPath();
    flgBCtx.arc(x, y, rad, 0, Math.PI * 2);
    flgBCtx.fill();
  }
  // Subtle mineral quartz veins
  for (let v = 0; v < 8; v++) {
    let px = rFlg() * 256;
    let py = rFlg() * 256;
    flgCtx.strokeStyle = 'rgba(138, 148, 160, 0.16)';
    flgCtx.lineWidth = 1;
    flgCtx.beginPath();
    flgCtx.moveTo(px, py);
    for (let s = 0; s < 6; s++) {
      px += (rFlg() - 0.5) * 44;
      py += (rFlg() - 0.5) * 44;
      flgCtx.lineTo(px, py);
    }
    flgCtx.stroke();
  }
  const flagstoneMap = makeRepeatTex(flgC, 1, 1, true);
  const flagstoneBump = makeRepeatTex(flgBC, 1, 1, false);

  // 5. Furrowed Alpine Pine / Spruce Bark
  const [pbC, pbCtx] = makeCanvas(256, 256);
  const [pbBC, pbBCtx] = makeCanvas(256, 256);
  const rPB = seededRandom(4505);
  pbCtx.fillStyle = '#3b2b22';
  pbCtx.fillRect(0, 0, 256, 256);
  pbBCtx.fillStyle = '#787878';
  pbBCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 4) {
    const furrow = Math.sin(x * 0.24) * 14 + (rPB() - 0.5) * 18;
    const r = clamp(58 + furrow, 24, 92);
    const g = clamp(42 + furrow * 0.72, 18, 68);
    const b = clamp(32 + furrow * 0.55, 14, 52);
    pbCtx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    pbCtx.fillRect(x, 0, 4, 256);
    const bv = clamp(120 + furrow * 2.4, 30, 220);
    pbBCtx.fillStyle = `rgb(${bv | 0},${bv | 0},${bv | 0})`;
    pbBCtx.fillRect(x, 0, 4, 256);
  }
  for (let i = 0; i < 420; i++) {
    const x = rPB() * 256;
    const y = rPB() * 256;
    pbCtx.fillStyle = rPB() > 0.5 ? 'rgba(20,12,8,0.45)' : 'rgba(84,64,48,0.34)';
    pbCtx.fillRect(x, y, 3 + rPB() * 4, 14 + rPB() * 24);
    pbBCtx.fillStyle = rPB() > 0.5 ? '#262626' : '#c8c8c8';
    pbBCtx.fillRect(x, y, 3, 16 + rPB() * 20);
  }
  const pineBarkMap = makeRepeatTex(pbC, 1, 3, true);
  const pineBarkBump = makeRepeatTex(pbBC, 1, 3, false);

  // 6. Nordic White Birch Bark with Horizontal Charcoal Lenticels
  const [bbC, bbCtx] = makeCanvas(256, 256);
  const [bbBC, bbBCtx] = makeCanvas(256, 256);
  const rBB = seededRandom(4606);
  bbCtx.fillStyle = '#e7e2d8';
  bbCtx.fillRect(0, 0, 256, 256);
  bbBCtx.fillStyle = '#929292';
  bbBCtx.fillRect(0, 0, 256, 256);

  // Subtle cream-warm paper bark bands
  for (let y = 0; y < 256; y += 3) {
    const tint = (rBB() - 0.5) * 18;
    bbCtx.fillStyle = `rgb(${(228 + tint) | 0},${(222 + tint) | 0},${(210 + tint) | 0})`;
    bbCtx.fillRect(0, y, 256, 3);
  }
  // Authentic horizontal charcoal birch lenticels & diamond bark knots
  for (let i = 0; i < 165; i++) {
    const x = rBB() * 256;
    const y = rBB() * 256;
    const len = 8 + rBB() * 42;
    const thick = 1.1 + rBB() * 2.5;
    const dark = 24 + Math.floor(rBB() * 34);
    bbCtx.fillStyle = `rgba(${dark},${dark - 1},${dark - 3},0.85)`;
    bbCtx.fillRect(x, y, len, thick);
    bbBCtx.fillStyle = '#383838';
    bbBCtx.fillRect(x, y, len, thick + 0.6);
  }
  // Occasional warm amber-tan papery peel patches
  for (let i = 0; i < 16; i++) {
    const x = rBB() * 230;
    const y = rBB() * 230;
    const w = 14 + rBB() * 28;
    const h = 5 + rBB() * 11;
    bbCtx.fillStyle = 'rgba(166, 126, 86, 0.38)';
    bbCtx.fillRect(x, y, w, h);
    bbCtx.fillStyle = 'rgba(28, 24, 22, 0.72)';
    bbCtx.fillRect(x, y + h * 0.4, w * 0.7, 2.2);
  }
  const birchBarkMap = makeRepeatTex(bbC, 1, 3, true);
  const birchBarkBump = makeRepeatTex(bbBC, 1, 3, false);

  // 7. Mathematically Seamless Periodic Alpine Water Ripple Bump Map (512x512)
  const [wrC, wrCtx] = makeCanvas(512, 512);
  const wrImg = wrCtx.createImageData(512, 512);
  const wrData = wrImg.data;
  const twoPi = Math.PI * 2;
  for (let py = 0; py < 512; py++) {
    const v = (py / 512) * twoPi;
    for (let px = 0; px < 512; px++) {
      const u = (px / 512) * twoPi;
      // Integer harmonic waves => 100% seamless UV wrapping in all directions
      const h =
        Math.sin(u * 2 + v * 1 + 0.3) * 0.30 +
        Math.sin(u * 3 - v * 2 + 1.4) * 0.24 +
        Math.cos(u * 5 + v * 4 - 0.8) * 0.16 +
        Math.sin(u * 7 - v * 6 + 2.1) * 0.12 +
        Math.cos(u * 11 + v * 9 + 0.5) * 0.08 +
        Math.sin(u * 15 - v * 13 + 1.9) * 0.05;
      const val = clamp(Math.round(128 + h * 118), 0, 255);
      const idx = (py * 512 + px) * 4;
      wrData[idx] = val;
      wrData[idx + 1] = val;
      wrData[idx + 2] = val;
      wrData[idx + 3] = 255;
    }
  }
  wrCtx.putImageData(wrImg, 0, 0);
  const waterRippleBump = makeRepeatTex(wrC, 3.6, 3.2, false);

  // 8. Seamless Cross-Axis Shimmer / Subtle Water Caustic Crest Map (256x256)
  const [wsC, wsCtx] = makeCanvas(256, 256);
  const wsImg = wsCtx.createImageData(256, 256);
  const wsData = wsImg.data;
  for (let py = 0; py < 256; py++) {
    const v = (py / 256) * twoPi;
    for (let px = 0; px < 256; px++) {
      const u = (px / 256) * twoPi;
      const w1 = Math.sin(u * 4 - v * 3 + 0.6) * Math.cos(u * 3 + v * 5 - 0.9);
      const w2 = Math.sin(u * 8 + v * 7) * 0.5 + 0.5;
      const crest = Math.pow(clamp(w1 * 0.6 + w2 * 0.45, 0, 1), 3.2);
      const val = clamp(Math.round(crest * 255), 0, 255);
      const idx = (py * 256 + px) * 4;
      wsData[idx] = 210;
      wsData[idx + 1] = 246;
      wsData[idx + 2] = 255;
      wsData[idx + 3] = val;
    }
  }
  wsCtx.putImageData(wsImg, 0, 0);
  const waterShimmerMap = makeRepeatTex(wsC, 4.2, 3.8, true);

  // 9. Expanding Shoreline Ripple Ring Texture (radial double-ring)
  const [rrC, rrCtx] = makeCanvas(256, 256);
  rrCtx.clearRect(0, 0, 256, 256);
  const drawSoftRing = (radius: number, width: number, alpha: number) => {
    const grad = rrCtx.createRadialGradient(128, 128, Math.max(1, radius - width), 128, 128, radius + width);
    grad.addColorStop(0, 'rgba(205, 244, 255, 0)');
    grad.addColorStop(0.5, `rgba(225, 250, 255, ${alpha})`);
    grad.addColorStop(1, 'rgba(205, 244, 255, 0)');
    rrCtx.fillStyle = grad;
    rrCtx.beginPath();
    rrCtx.arc(128, 128, radius + width, 0, Math.PI * 2);
    rrCtx.fill();
  };
  drawSoftRing(102, 11, 0.82);
  drawSoftRing(74, 8, 0.42);
  const rippleRingAlpha = new THREE.CanvasTexture(rrC);
  rippleRingAlpha.colorSpace = THREE.SRGBColorSpace;

  // 10. Woven Outdoor Dark Linen Fabric (for meditation cushions)
  const [linC, linCtx] = makeCanvas(256, 256);
  const [linBC, linBCtx] = makeCanvas(256, 256);
  linCtx.fillStyle = '#2d3136';
  linCtx.fillRect(0, 0, 256, 256);
  linBCtx.fillStyle = '#808080';
  linBCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 4) {
    linCtx.fillStyle = i % 8 === 0 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.09)';
    linCtx.fillRect(i, 0, 2, 256);
    linCtx.fillRect(0, i, 256, 2);
    linBCtx.fillStyle = i % 8 === 0 ? '#9c9c9c' : '#646464';
    linBCtx.fillRect(i, 0, 2, 256);
    linBCtx.fillRect(0, i, 256, 2);
  }
  const linenMap = makeRepeatTex(linC, 3, 3, true);
  const linenBump = makeRepeatTex(linBC, 3, 3, false);

  return {
    mossMap,
    mossBump,
    slateMap,
    slateBump,
    cedarMap,
    cedarBump,
    flagstoneMap,
    flagstoneBump,
    pineBarkMap,
    pineBarkBump,
    birchBarkMap,
    birchBarkBump,
    waterRippleBump,
    waterShimmerMap,
    rippleRingAlpha,
    linenMap,
    linenBump
  };
}

// ============================================================================
// ANALYTICAL ALPINE TERRAIN & RECESSED LAKE BASIN FIELD
// ============================================================================

const CAMPFIRE_X = -14.8;
const CAMPFIRE_Z = 12.4;
const WATER_Y = -0.26;

interface TerrainSample {
  y: number;
  lakeDepth: number; // 0 = dry land, 1 = full basin depth
  isOutcrop: number; // 0..1 mossy rocky outcrop on East cove
}

/** Smooth analytical height field over the 43m x 35m alpine sanctuary */
function sampleTerrain(x: number, z: number): TerrainSample {
  // Base meadow micro-undulation (damped near walkable pads & inner gym perimeter)
  const rawNoise =
    Math.sin(x * 0.29 + 0.5) * Math.cos(z * 0.31 - 0.3) * 0.05 +
    Math.sin(x * 0.64 - z * 0.52 + 1.1) * 0.022;

  // Distance to inner gym rectangle [-11.3..11.3] x [-8.3..8.3]
  const dxGym = Math.max(0, Math.abs(x) - WORLD_BOUNDS.innerMaxX);
  const dzGym = Math.max(0, Math.abs(z) - WORLD_BOUNDS.innerMaxZ);
  const distToGym = Math.hypot(dxGym, dzGym);

  // Start at gently graded forest floor (-0.09)
  let y = -0.09 + rawNoise * smoothstep(0.4, 2.6, distToGym);

  // 1) Sculpted Rolling Alpine Ridge along NORTH (z < -10.5)
  const northT = smoothstep(-10.5, -16.9, z);
  const northWave = 1.25 + 0.45 * Math.sin(x * 0.2 + 0.9) + 0.28 * Math.cos(x * 0.44 - 0.5);
  // Carve North-East mountain stream headwater valley around x ∈ [13.8, 17.6]
  const brookValley = 1 - smoothstep(0.8, 2.8, Math.abs(x - (15.5 + Math.sin(z * 0.4) * 0.65))) * smoothstep(-14.6, -9.8, z);
  y += northT * northWave * brookValley;

  // 2) Sculpted Rolling Alpine Ridge along WEST (x < -13.6)
  const westT = smoothstep(-13.5, -20.8, x);
  const westWave = 1.15 + 0.38 * Math.cos(z * 0.22 + 0.4) + 0.24 * Math.sin(z * 0.48);
  // Dampen near the Sunken Campfire Lounge clearing, keeping far West berm (-18.2..-21.4) sheltering it
  const dCamp = Math.hypot(x - CAMPFIRE_X, z - CAMPFIRE_Z);
  const campShelterMask = smoothstep(3.8, 6.2, dCamp);
  const farWestBerm = smoothstep(-18.1, -21.0, x) * smoothstep(6.0, 11.5, z) * 0.85;
  y += westT * westWave * campShelterMask + farWestBerm;

  // Subtle North-West alpine peak crest
  const nwPeak = smoothstep(-13.0, -19.8, x) * smoothstep(-10.5, -16.4, z);
  y += nwPeak * 0.62;

  // 3) Sunken Stone Campfire Lounge Clearing around (-14.8, 12.4)
  if (dCamp < 5.6) {
    const bowlBlend = 1 - smoothstep(3.45, 5.4, dCamp);
    y = lerp(y, -0.215, bowlBlend);
  }

  // 4) Smoothly graded Flagstone Arrival Walkway (x ∈ [-8.8, -4.2], z > 8.3) & branch to campfire
  const onMainPath =
    (1 - smoothstep(1.9, 3.2, Math.abs(x - -6.5))) * smoothstep(7.8, 8.9, z) * smoothstep(17.4, 16.4, z);
  const onBranchPath =
    (1 - smoothstep(1.0, 2.1, Math.abs(z - 12.3))) *
    smoothstep(-12.2, -10.8, x) *
    smoothstep(-7.0, -8.2, x);
  const pathBlend = clamp(Math.max(onMainPath, onBranchPath), 0, 1);
  y = lerp(y, -0.088, pathBlend);

  // 5) Alpine Lake & Mountain Stream Basin (South-East & East)
  // South-East lake lobe: organic wavy western shore near x ≈ 1.45..2.25
  const westShoreX = 1.65 + 0.55 * Math.sin((z - 8.4) * 0.58) + 0.24 * Math.cos((z - 8.4) * 1.18);
  const seMask =
    smoothstep(westShoreX - 0.55, westShoreX + 1.15, x) *
    smoothstep(8.05, 8.55, z) *
    smoothstep(17.18, 16.35, z) *
    smoothstep(21.18, 20.32, x);

  // East stream / lakeside cove: x > 11.32, z ∈ [-9.6, +8.8]
  // Slight gentle bank shelf right around x ∈ [11.32, 12.35], z ∈ [1.2, 3.8] for stepping stone departure
  const eastBankStart =
    11.3 +
    smoothstep(4.2, 3.0, z) * smoothstep(0.8, 1.9, z) * 1.05;
  const eastMask =
    smoothstep(eastBankStart - 0.2, eastBankStart + 1.15, x) *
    smoothstep(-10.2, -7.8, z) *
    smoothstep(9.2, 8.0, z) *
    smoothstep(21.18, 20.32, x);

  // North-East narrow brook headwater channel feeding into the East basin (z ∈ [-13.2, -8.2])
  const brookCenterX = 15.5 + Math.sin(z * 0.42) * 0.65;
  const brookMask =
    (1 - smoothstep(1.0, 2.25, Math.abs(x - brookCenterX))) *
    smoothstep(-13.4, -10.8, z) *
    smoothstep(-7.2, -9.2, z);

  let lakeDepth = clamp(Math.max(seMask, eastMask, brookMask * 0.78), 0, 1);

  // Mossy Rocky Outcrop Peninsula on the East side of the stepping-stone crossing (19.6, 2.45)
  const outcropDist = Math.hypot((x - 19.65) / 1.95, (z - 2.45) / 2.65);
  const isOutcrop = 1 - smoothstep(0.68, 1.18, outcropDist);
  lakeDepth *= 1 - isOutcrop;

  // Shallow riverbed shelf under the granite stepping-stone crossing (x ∈ [12.8, 18.2], z ≈ 2.5)
  const shallowCove =
    (1 - smoothstep(0.85, 2.1, Math.abs(z - 2.5))) *
    smoothstep(12.2, 13.4, x) *
    smoothstep(18.8, 17.4, x);

  if (lakeDepth > 0.001) {
    const targetBedY = lerp(-0.84, -0.58, shallowCove) + Math.sin(x * 0.9 + z * 0.7) * 0.025;
    y = lerp(y, targetBedY, lakeDepth);
  }

  // Raise rocky outcrop cleanly out of the lake (flat walkable landing near x = 18.3..19.2, rugged rim behind)
  if (isOutcrop > 0.01) {
    const rimLift = smoothstep(19.1, 20.8, x) * 0.46 + Math.sin(z * 1.4) * 0.05;
    const outcropY = -0.05 + rimLift;
    y = lerp(y, outcropY, isOutcrop);
  }

  // Keep subtle recessed gravel border right beside North & West gym plinth so nothing encroaches on plinth LED
  if (distToGym < 0.75 && lakeDepth < 0.25) {
    const borderT = 1 - smoothstep(0.0, 0.75, distToGym);
    y = lerp(y, -0.095, borderT);
  }

  return { y, lakeDepth, isOutcrop };
}

/** Vertex tint combining lush alpine moss, dark slate shore, and mineral submerged riverbed */
function sampleTerrainColor(x: number, z: number, sample: TerrainSample): THREE.Color {
  const c = new THREE.Color();
  const { y, lakeDepth, isOutcrop } = sample;

  // Base moss meadow & pine forest floor tint
  const patch = Math.sin(x * 0.37 + z * 0.29) * 0.5 + 0.5;
  c.setRGB(
    lerp(0.68, 0.84, patch),
    lerp(0.84, 0.98, patch),
    lerp(0.64, 0.74, patch)
  );

  // Higher North/West rocky ridge slopes tint slightly cooler granite-moss
  const highT = smoothstep(0.45, 1.85, y);
  c.lerp(new THREE.Color('#86948c'), highT * 0.42);

  // Rocky outcrop rich emerald-mossy stone
  if (isOutcrop > 0.05) {
    c.lerp(new THREE.Color('#788d76'), isOutcrop * 0.55);
  }

  // Wet shoreline slate band around water level (-0.36 .. -0.14)
  const shoreBand = (1 - smoothstep(0.0, 0.18, Math.abs(y - WATER_Y))) * smoothstep(0.05, 0.45, lakeDepth);
  c.lerp(new THREE.Color('#4a5452'), shoreBand * 0.78);

  // Submerged mineral river-gravel bed (deep turquoise-charcoal pebbles visible through translucent water)
  const subT = smoothstep(-0.30, -0.78, y) * smoothstep(0.25, 0.8, lakeDepth);
  c.lerp(new THREE.Color('#3b5158'), subT * 0.88);

  // Sunken campfire floor subtly darker basalt humus
  const dCamp = Math.hypot(x - CAMPFIRE_X, z - CAMPFIRE_Z);
  if (dCamp < 4.2) {
    c.lerp(new THREE.Color('#464a4c'), (1 - smoothstep(3.2, 4.2, dCamp)) * 0.65);
  }

  return c;
}

// ============================================================================
// CUSTOM SCULPTED GEOMETRY GENERATORS (ZERO LAZY BOXES OR TOY SPHERES!)
// ============================================================================

/**
 * Builds the continuous sculpted alpine terrain mesh strictly outside [-11.32..11.32] x [-8.32..8.32],
 * plus stratified dark-slate vertical cutaway cliff walls along the 43m x 35m diorama perimeter.
 */
function buildSculptedTerrainAndCliffs(
  tex: NatureTextures
): { group: THREE.Group } {
  const group = new THREE.Group();
  group.name = 'AlpineTerrainAndCliffs';

  const minX = -21.42;
  const maxX = 21.42;
  const minZ = -17.42;
  const maxZ = 17.42;
  const cutMinX = -11.33;
  const cutMaxX = 11.33;
  const cutMinZ = -8.33;
  const cutMaxZ = 8.33;

  // Build sorted axis arrays guaranteed to hit inner cutout edges precisely
  const makeAxis = (lo: number, cLo: number, cHi: number, hi: number, segOuter: number, segInner: number): number[] => {
    const arr: number[] = [];
    for (let i = 0; i < segOuter; i++) arr.push(lerp(lo, cLo, i / segOuter));
    for (let i = 0; i < segInner; i++) arr.push(lerp(cLo, cHi, i / segInner));
    for (let i = 0; i <= segOuter; i++) arr.push(lerp(cHi, hi, i / segOuter));
    return arr;
  };

  const xs = makeAxis(minX, cutMinX, cutMaxX, maxX, 24, 38);
  const zs = makeAxis(minZ, cutMinZ, cutMaxZ, maxZ, 22, 30);
  const nx = xs.length;
  const nz = zs.length;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const heightGrid: number[][] = [];

  for (let iz = 0; iz < nz; iz++) {
    const row: number[] = [];
    const z = zs[iz];
    for (let ix = 0; ix < nx; ix++) {
      const x = xs[ix];
      const s = sampleTerrain(x, z);
      const col = sampleTerrainColor(x, z, s);
      row.push(s.y);
      positions.push(x, s.y, z);
      uvs.push(x * 0.24, z * 0.24);
      colors.push(col.r, col.g, col.b);
    }
    heightGrid.push(row);
  }

  for (let iz = 0; iz < nz - 1; iz++) {
    const cz = (zs[iz] + zs[iz + 1]) * 0.5;
    for (let ix = 0; ix < nx - 1; ix++) {
      const cx = (xs[ix] + xs[ix + 1]) * 0.5;
      // CRITICAL: Strictly skip inner gym rectangle so zero terrain overlaps [-11.3..11.3] x [-8.3..8.3]
      if (cx > cutMinX && cx < cutMaxX && cz > cutMinZ && cz < cutMaxZ) continue;

      const a = iz * nx + ix;
      const b = a + 1;
      const c = (iz + 1) * nx + ix;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  terrainGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainGeo.setIndex(indices);
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: tex.mossMap,
    bumpMap: tex.mossBump,
    bumpScale: 0.045,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.03
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = true;
  group.add(terrainMesh);

  // Build clean stratified alpine slate vertical cliff cutaway skirts around the 4 outer edges + inner cutout
  const skirtPos: number[] = [];
  const skirtUvs: number[] = [];
  const skirtIdx: number[] = [];
  const baseBottomY = -0.96;

  const pushRibbon = (pts: [number, number, number][], bottomY: number, flipWinding: boolean) => {
    const startVert = skirtPos.length / 3;
    let distAcc = 0;
    for (let i = 0; i < pts.length; i++) {
      const [px, py, pz] = pts[i];
      if (i > 0) {
        distAcc += Math.hypot(px - pts[i - 1][0], pz - pts[i - 1][2]);
      }
      const topY = Math.max(py, bottomY + 0.04);
      skirtPos.push(px, topY, pz);
      skirtUvs.push(distAcc * 0.16, (topY - bottomY) * 0.45);
      skirtPos.push(px, bottomY, pz);
      skirtUvs.push(distAcc * 0.16, 0);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const v0 = startVert + i * 2;
      const v1 = v0 + 1;
      const v2 = v0 + 2;
      const v3 = v0 + 3;
      if (flipWinding) {
        skirtIdx.push(v0, v2, v1, v1, v2, v3);
      } else {
        skirtIdx.push(v0, v1, v2, v2, v1, v3);
      }
    }
  };

  // Outer perimeter cliff cross-section walls (North, South, West, East)
  const northEdge: [number, number, number][] = xs.map((x, ix) => [x, heightGrid[0][ix], minZ]);
  const southEdge: [number, number, number][] = xs.map((x, ix) => [x, heightGrid[nz - 1][ix], maxZ]);
  const westEdge: [number, number, number][] = zs.map((z, iz) => [minX, heightGrid[iz][0], z]);
  const eastEdge: [number, number, number][] = zs.map((z, iz) => [maxX, heightGrid[iz][nx - 1], z]);

  pushRibbon(northEdge, baseBottomY, true);
  pushRibbon(southEdge, baseBottomY, false);
  pushRibbon(westEdge, baseBottomY, false);
  pushRibbon(eastEdge, baseBottomY, true);

  // Inner cutout retaining skirt sealing gap down to lakebed/foundation (strictly on ±11.33, ±8.33)
  const cutIxMin = xs.findIndex((v) => Math.abs(v - cutMinX) < 1e-4);
  const cutIxMax = xs.findIndex((v) => Math.abs(v - cutMaxX) < 1e-4);
  const cutIzMin = zs.findIndex((v) => Math.abs(v - cutMinZ) < 1e-4);
  const cutIzMax = zs.findIndex((v) => Math.abs(v - cutMaxZ) < 1e-4);

  if (cutIxMin >= 0 && cutIxMax >= 0 && cutIzMin >= 0 && cutIzMax >= 0) {
    const innerN: [number, number, number][] = [];
    const innerS: [number, number, number][] = [];
    for (let ix = cutIxMin; ix <= cutIxMax; ix++) {
      innerN.push([xs[ix], heightGrid[cutIzMin][ix], cutMinZ]);
      innerS.push([xs[ix], heightGrid[cutIzMax][ix], cutMaxZ]);
    }
    const innerW: [number, number, number][] = [];
    const innerE: [number, number, number][] = [];
    for (let iz = cutIzMin; iz <= cutIzMax; iz++) {
      innerW.push([cutMinX, heightGrid[iz][cutIxMin], zs[iz]]);
      innerE.push([cutMaxX, heightGrid[iz][cutIxMax], zs[iz]]);
    }
    pushRibbon(innerN, -0.88, false);
    pushRibbon(innerS, -0.88, true);
    pushRibbon(innerW, -0.88, true);
    pushRibbon(innerE, -0.88, false);
  }

  const cliffGeo = new THREE.BufferGeometry();
  cliffGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPos, 3));
  cliffGeo.setAttribute('uv', new THREE.Float32BufferAttribute(skirtUvs, 2));
  cliffGeo.setIndex(skirtIdx);
  cliffGeo.computeVertexNormals();

  const cliffMat = new THREE.MeshStandardMaterial({
    map: tex.slateMap,
    bumpMap: tex.slateBump,
    bumpScale: 0.06,
    color: '#9ba3ad',
    roughness: 0.86,
    metalness: 0.08
  });
  const cliffMesh = new THREE.Mesh(cliffGeo, cliffMat);
  cliffMesh.castShadow = true;
  cliffMesh.receiveShadow = true;
  group.add(cliffMesh);

  return { group };
}

/**
 * Builds a sculpted stratified granite boulder geometry (angular mineral facets & flat ledges — ZERO spheres).
 */
function createSculptedRockGeometry(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
  mossTop = true
): THREE.BufferGeometry {
  const rand = seededRandom(seed);
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.attributes.position;

  // Deterministic rock fracture planes
  const planes: { nx: number; ny: number; nz: number; offset: number }[] = [];
  for (let p = 0; p < 5; p++) {
    const theta = rand() * Math.PI * 2;
    const phi = (rand() - 0.35) * Math.PI * 0.85;
    planes.push({
      nx: Math.cos(theta) * Math.cos(phi),
      ny: Math.sin(phi),
      nz: Math.sin(theta) * Math.cos(phi),
      offset: 0.62 + rand() * 0.28
    });
  }

  const phaseA = rand() * 10;
  const phaseB = rand() * 10;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i);
    let vy = pos.getY(i);
    let vz = pos.getZ(i);

    // Layered horizontal rock strata displacement + angular chiseled noise
    const strata = Math.sin(vy * 6.5 + phaseA) * 0.075;
    const crag =
      Math.sin(vx * 3.8 + phaseA) * Math.cos(vz * 3.4 + phaseB) * 0.14 +
      Math.sin((vx + vz) * 5.2 + vy * 2.8) * 0.06;

    const rMul = 1.0 + strata + crag;
    vx *= rMul;
    vy *= rMul;
    vz *= rMul;

    // Flatten slightly along fracture planes for sharp geological facets
    for (const pl of planes) {
      const d = vx * pl.nx + vy * pl.ny + vz * pl.nz;
      if (d > pl.offset) {
        const push = (d - pl.offset) * 0.65;
        vx -= pl.nx * push;
        vy -= pl.ny * push;
        vz -= pl.nz * push;
      }
    }

    // Slightly flatter base so boulders seat naturally into alpine moss
    if (vy < -0.35) {
      vy = -0.35 + (vy + 0.35) * 0.42;
    }

    pos.setXYZ(i, vx * rx, vy * ry, vz * rz);
  }

  geo.computeVertexNormals();
  const norm = geo.attributes.normal;
  const rockCol = new THREE.Color();
  const graniteBase = new THREE.Color('#474f56');
  const graniteLight = new THREE.Color('#667078');
  const mossColor = new THREE.Color('#3d5d3c');

  for (let i = 0; i < pos.count; i++) {
    const ny = norm.getY(i);
    const vy = pos.getY(i) / Math.max(0.1, ry);
    const speck = (Math.sin(pos.getX(i) * 4.7 + pos.getZ(i) * 5.1) * 0.5 + 0.5) * 0.45;
    rockCol.copy(graniteBase).lerp(graniteLight, speck);
    if (mossTop && ny > 0.42 && vy > -0.08) {
      const mossAmt = smoothstep(0.42, 0.84, ny) * smoothstep(-0.08, 0.35, vy);
      rockCol.lerp(mossColor, mossAmt * 0.82);
    }
    colors[i * 3] = rockCol.r;
    colors[i * 3 + 1] = rockCol.g;
    colors[i * 3 + 2] = rockCol.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Builds a single sculpted drooping-bough conifer needle whorl (star-lobed sweeping spruce branches, ZERO plain cones).
 */
function createConiferWhorlGeometry(
  bottomR: number,
  topR: number,
  height: number,
  lobes: number,
  seed: number
): THREE.BufferGeometry {
  const rand = seededRandom(seed);
  const radSegs = lobes * 3;
  const hSegs = 4;
  const geo = new THREE.CylinderGeometry(topR, bottomR, height, radSegs, hSegs, false);
  const pos = geo.attributes.position;
  const phase = rand() * Math.PI * 2;

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const r = Math.hypot(vx, vz);
    if (r < 0.001) continue;

    const ang = Math.atan2(vz, vx);
    // t = 0 at top of whorl, 1 at lower drooping bough skirt
    const t = clamp((height * 0.5 - vy) / height, 0, 1);

    // Sweeping star-like spruce bough lobes with irregular secondary needle tufts
    const primaryLobe = Math.cos(ang * lobes + phase);
    const subLobe = Math.sin(ang * (lobes * 2) - phase * 1.3) * 0.32;
    const lobeFactor = 1.0 + t * (0.28 * primaryLobe + 0.12 * subLobe);

    // Concave natural spruce silhouette flare toward bottom bough tips
    const flare = 1.0 + t * t * 0.16;
    const newR = r * lobeFactor * flare;

    // Outer bough tips droop gracefully downward under alpine snow/gravity memory
    const droop = t * t * (0.14 + 0.12 * Math.max(0, primaryLobe)) * height;

    pos.setXYZ(i, Math.cos(ang) * newR, vy - droop, Math.sin(ang) * newR);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an irregular beveled polygonal natural flagstone / granite stepping stone.
 */
function createPolygonalStoneGeometry(
  radiusX: number,
  radiusZ: number,
  thickness: number,
  sides: number,
  seed: number
): THREE.ExtrudeGeometry {
  const rand = seededRandom(seed);
  const shape = new THREE.Shape();
  for (let i = 0; i < sides; i++) {
    const ang = (i / sides) * Math.PI * 2 + (rand() - 0.5) * 0.24;
    const jitter = 0.84 + rand() * 0.28;
    const px = Math.cos(ang) * radiusX * jitter;
    const py = Math.sin(ang) * radiusZ * jitter;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  shape.closePath();

  const bevel = Math.min(0.022, thickness * 0.28);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, thickness - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.9,
    bevelSegments: 2,
    curveSegments: 4
  });
  geo.rotateX(Math.PI / 2);
  geo.center();
  return geo;
}

/**
 * Builds a single gracefully arched pinnate fern frond geometry for InstancedMesh botanicals.
 */
function createArchedFernFrondGeometry(): THREE.BufferGeometry {
  const segs = 7;
  const positions: number[] = [];
  const indices: number[] = [];
  const length = 0.62;

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = t * length;
    // Arch rises steeply then droops gracefully at frond tip
    const y = Math.sin(t * Math.PI * 0.82) * 0.26 - t * t * 0.09;
    // Pinnate fern blade envelope (widest around t = 0.35, tapered at base & tip, subtly scalloped)
    const env = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const scallop = 0.82 + 0.18 * Math.sin(t * Math.PI * 6);
    const halfW = 0.115 * env * scallop;
    const vMidDip = -0.014 * env;

    // 3 vertices per cross-section: left edge, center rachis, right edge
    positions.push(-halfW, y, z);
    positions.push(0, y + vMidDip, z);
    positions.push(halfW, y, z);
  }

  for (let i = 0; i < segs; i++) {
    const row = i * 3;
    const next = (i + 1) * 3;
    // Left half
    indices.push(row, next, row + 1, row + 1, next, next + 1);
    // Right half
    indices.push(row + 1, next + 1, row + 2, row + 2, next + 1, next + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a gracefully curved reed / pampas grass blade geometry.
 */
function createCurvedBladeGeometry(height: number, baseWidth: number, bend: number): THREE.BufferGeometry {
  const segs = 5;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * height;
    const z = t * t * bend;
    const hw = baseWidth * (1 - t * 0.88) * 0.5;
    positions.push(-hw, y, z, hw, y, z);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// MAIN ALPINE NATURE WORLD BUILDER
// ============================================================================

export function buildNatureWorld(ctx: ExteriorWorldContext): ExteriorWorldHandle {
  const { materials } = ctx;
  const root = new THREE.Group();
  root.name = 'AuraWorld_AlpineNature';

  const colliders: ColliderBox[] = [];
  const tex = createNatureTextures();

  // Shared nature materials
  const cedarMat = new THREE.MeshStandardMaterial({
    map: tex.cedarMap,
    bumpMap: tex.cedarBump,
    bumpScale: 0.015,
    color: '#c9a684',
    roughness: 0.56,
    metalness: 0.04
  });

  const weatheredCedarMat = new THREE.MeshStandardMaterial({
    map: tex.cedarMap,
    bumpMap: tex.cedarBump,
    bumpScale: 0.02,
    color: '#6e5642',
    roughness: 0.78,
    metalness: 0.04
  });

  const darkSlateMat = new THREE.MeshStandardMaterial({
    map: tex.slateMap,
    bumpMap: tex.slateBump,
    bumpScale: 0.045,
    color: '#707882',
    roughness: 0.84,
    metalness: 0.1
  });

  const flagstoneMat = new THREE.MeshStandardMaterial({
    map: tex.flagstoneMap,
    bumpMap: tex.flagstoneBump,
    bumpScale: 0.028,
    color: '#88929c',
    roughness: 0.76,
    metalness: 0.08
  });

  const graniteRockMat = new THREE.MeshStandardMaterial({
    map: tex.slateMap,
    bumpMap: tex.slateBump,
    bumpScale: 0.055,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.06
  });

  const pineBarkMat = new THREE.MeshStandardMaterial({
    map: tex.pineBarkMap,
    bumpMap: tex.pineBarkBump,
    bumpScale: 0.032,
    roughness: 0.9,
    metalness: 0.02
  });

  const birchBarkMat = new THREE.MeshStandardMaterial({
    map: tex.birchBarkMap,
    bumpMap: tex.birchBarkBump,
    bumpScale: 0.018,
    roughness: 0.74,
    metalness: 0.02
  });

  // 3 rich natural alpine conifer needle tones
  const spruceDeepMat = new THREE.MeshStandardMaterial({
    color: '#1b382c',
    roughness: 0.82,
    metalness: 0.02,
    flatShading: true
  });
  const pineMidMat = new THREE.MeshStandardMaterial({
    color: '#274a38',
    roughness: 0.8,
    metalness: 0.02,
    flatShading: true
  });
  const mossLightMat = new THREE.MeshStandardMaterial({
    color: '#3d6347',
    roughness: 0.76,
    metalness: 0.02,
    flatShading: true
  });

  // 3 airy Nordic birch foliage tones
  const birchSageMat = new THREE.MeshStandardMaterial({
    color: '#6e8c54',
    roughness: 0.72,
    metalness: 0.02,
    flatShading: true
  });
  const birchGoldMat = new THREE.MeshStandardMaterial({
    color: '#9aa85a',
    roughness: 0.68,
    metalness: 0.02,
    flatShading: true
  });
  const birchDeepMat = new THREE.MeshStandardMaterial({
    color: '#4e6f45',
    roughness: 0.76,
    metalness: 0.02,
    flatShading: true
  });

  // Mood-reactive glowing materials
  const pierLedMat = new THREE.MeshStandardMaterial({
    color: '#ffe8bf',
    emissive: '#f5a94c',
    emissiveIntensity: 2.0,
    roughness: 0.2,
    toneMapped: false
  });

  const lanternGlowMat = new THREE.MeshStandardMaterial({
    color: '#fff1d2',
    emissive: '#ffab44',
    emissiveIntensity: 2.4,
    roughness: 0.25,
    toneMapped: false
  });

  const bollardGlowMat = new THREE.MeshStandardMaterial({
    color: '#ffecd0',
    emissive: '#f5b25b',
    emissiveIntensity: 1.95,
    roughness: 0.2,
    toneMapped: false
  });

  const emberCoalMat = new THREE.MeshStandardMaterial({
    color: '#36120a',
    emissive: '#ff4a0a',
    emissiveIntensity: 2.2,
    roughness: 0.85,
    toneMapped: false
  });

  // =========================================================================
  // 1. STRATIFIED ROCK & TIMBER COLLECTOR DIORAMA BASE (43m x 35m)
  // =========================================================================
  const plinthGroup = new THREE.Group();
  plinthGroup.name = 'CollectorDioramaBase';

  // Recessed bottom shadow pedestal (y: -1.15 .. -0.96, strictly below gym plinth -0.68)
  const lowerPedestal = new THREE.Mesh(
    new THREE.BoxGeometry(WORLD_BOUNDS.outerW - 1.4, 0.19, WORLD_BOUNDS.outerD - 1.4),
    materials.matteBlackMetal
  );
  lowerPedestal.position.set(0, -1.055, 0);
  lowerPedestal.receiveShadow = true;
  plinthGroup.add(lowerPedestal);

  // Main dark stratified alpine slate diorama foundation slab (y: -0.96 .. -0.74, inset cleanly inside cedar trim)
  const slateFoundation = new THREE.Mesh(
    new THREE.BoxGeometry(WORLD_BOUNDS.outerW - 0.3, 0.22, WORLD_BOUNDS.outerD - 0.3),
    darkSlateMat
  );
  slateFoundation.position.set(0, -0.85, 0);
  slateFoundation.receiveShadow = true;
  slateFoundation.castShadow = true;
  plinthGroup.add(slateFoundation);

  // Warm oiled architectural cedarwood collector trim band framing the full 43m x 35m perimeter
  const frameW = WORLD_BOUNDS.outerW + 0.16;
  const frameD = WORLD_BOUNDS.outerD + 0.16;
  const frameThick = 0.18;
  const frameH = 0.24;
  const frameY = -0.84;

  const cedarBeamNS = createBeveledBox(frameW, frameH, frameThick, 0.018, 0.012);
  const cedarBeamEW = createBeveledBox(frameThick, frameH, frameD - frameThick * 2 + 0.02, 0.018, 0.012);

  for (const sz of [-1, 1]) {
    const beam = new THREE.Mesh(cedarBeamNS, cedarMat);
    beam.position.set(0, frameY, sz * (frameD / 2 - frameThick / 2));
    beam.castShadow = true;
    beam.receiveShadow = true;
    plinthGroup.add(beam);
  }
  for (const sx of [-1, 1]) {
    const beam = new THREE.Mesh(cedarBeamEW, cedarMat);
    beam.position.set(sx * (frameW / 2 - frameThick / 2), frameY, 0);
    beam.castShadow = true;
    beam.receiveShadow = true;
    plinthGroup.add(beam);
  }

  // Subtle hairline brushed champagne-brass inlay strip crowning the cedar collector trim
  const brassInlayNS = new THREE.Mesh(
    new THREE.BoxGeometry(frameW + 0.01, 0.024, 0.03),
    materials.champagneBrass
  );
  for (const sz of [-1, 1]) {
    const bar = brassInlayNS.clone();
    bar.position.set(0, frameY + frameH * 0.5 + 0.008, sz * (frameD / 2 - 0.02));
    plinthGroup.add(bar);
  }
  const brassInlayEW = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.024, frameD + 0.01),
    materials.champagneBrass
  );
  for (const sx of [-1, 1]) {
    const bar = brassInlayEW.clone();
    bar.position.set(sx * (frameW / 2 - 0.02), frameY + frameH * 0.5 + 0.008, 0);
    plinthGroup.add(bar);
  }

  // Outer carved alpine basalt lake containment coping along South-East & East water rim
  // Cleanly mitered without corner overlap — frames the lake like an infinity slate basin!
  const southLakeRim = new THREE.Mesh(
    createBeveledBox(19.96, 0.74, 0.56, 0.03, 0.018),
    darkSlateMat
  );
  southLakeRim.position.set(11.48, -0.43, 17.18);
  southLakeRim.castShadow = true;
  southLakeRim.receiveShadow = true;
  plinthGroup.add(southLakeRim);

  const eastLakeRim = new THREE.Mesh(
    createBeveledBox(0.56, 0.74, 26.68, 0.03, 0.018),
    darkSlateMat
  );
  eastLakeRim.position.set(21.18, -0.43, 3.55);
  eastLakeRim.castShadow = true;
  eastLakeRim.receiveShadow = true;
  plinthGroup.add(eastLakeRim);

  root.add(plinthGroup);

  // Sculpted Mossy Alpine Terrain & Stratified Cliff Walls
  const { group: terrainGroup } = buildSculptedTerrainAndCliffs(tex);
  root.add(terrainGroup);

  // =========================================================================
  // 2. CRYSTAL-CLEAR ANIMATED ALPINE POND & MOUNTAIN STREAM
  // =========================================================================
  const waterGroup = new THREE.Group();
  waterGroup.name = 'AlpineLakeAndStream';

  // Unified L-shaped water surface strictly outside [-11.33..11.33] x [-8.33..8.33]
  // Covers South-East pond [0.7..20.92] x [8.34..16.92] + East stream [11.34..20.92] x [-12.2..8.34]
  const buildWaterPlaneGeo = (yLevel: number): THREE.BufferGeometry => {
    const verts: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];

    const addRect = (x0: number, x1: number, z0: number, z1: number, segX: number, segZ: number) => {
      const base = verts.length / 3;
      for (let iz = 0; iz <= segZ; iz++) {
        const z = lerp(z0, z1, iz / segZ);
        for (let ix = 0; ix <= segX; ix++) {
          const x = lerp(x0, x1, ix / segX);
          verts.push(x, yLevel, z);
          uvs.push(x * 0.14, z * 0.14);
        }
      }
      const stride = segX + 1;
      for (let iz = 0; iz < segZ; iz++) {
        for (let ix = 0; ix < segX; ix++) {
          const a = base + iz * stride + ix;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          idx.push(a, c, b, b, c, d);
        }
      }
    };

    // South-East basin lobe
    addRect(0.65, 20.92, 8.34, 16.92, 24, 12);
    // East stream / lakeside cove lobe (seamless join at z = 8.34, zero overlap!)
    addRect(11.34, 20.92, -12.4, 8.34, 14, 24);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const waterMat = new THREE.MeshPhysicalMaterial({
    color: '#184b59',
    roughness: 0.28,
    metalness: 0.06,
    clearcoat: 0.12,
    clearcoatRoughness: 0.44,
    reflectivity: 0.52,
    envMapIntensity: 0.46,
    transparent: true,
    opacity: 0.80,
    bumpMap: tex.waterRippleBump,
    bumpScale: 0.036,
    depthWrite: false
  });
  const waterMesh = new THREE.Mesh(buildWaterPlaneGeo(WATER_Y), waterMat);
  waterMesh.receiveShadow = true;
  waterMesh.renderOrder = 2;
  waterGroup.add(waterMesh);

  // Secondary cross-axis subtle wave-crest shimmer surface (dual-axis optical interference)
  const waterShimmerMat = new THREE.MeshBasicMaterial({
    map: tex.waterShimmerMap,
    color: '#9ee4f5',
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const waterShimmerMesh = new THREE.Mesh(buildWaterPlaneGeo(WATER_Y + 0.005), waterShimmerMat);
  waterShimmerMesh.renderOrder = 3;
  waterGroup.add(waterShimmerMesh);

  // Expanding luminous shoreline & piling ripple shimmers (8 rings)
  interface RippleRingState {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    phase: number;
    speed: number;
    minR: number;
    maxR: number;
  }
  const rippleRings: RippleRingState[] = [];
  const ringCenters: [number, number, number, number][] = [
    [10.2, 12.7, 0.35, 1.35],
    [14.6, 12.7, 0.35, 1.45],
    [16.2, 10.6, 0.35, 1.55],
    [4.4, 11.4, 0.45, 1.85],
    [14.2, 2.5, 0.32, 1.15],
    [16.8, 2.6, 0.32, 1.2],
    [14.8, -4.6, 0.4, 1.65],
    [15.6, -9.2, 0.35, 1.45]
  ];
  const ringGeo = new THREE.PlaneGeometry(1, 1);
  ringGeo.rotateX(-Math.PI / 2);

  ringCenters.forEach(([rx, rz, minR, maxR], i) => {
    const rMat = new THREE.MeshBasicMaterial({
      map: tex.rippleRingAlpha,
      color: '#bfefff',
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const rMesh = new THREE.Mesh(ringGeo, rMat);
    rMesh.position.set(rx, WATER_Y + 0.009, rz);
    rMesh.renderOrder = 4;
    waterGroup.add(rMesh);
    rippleRings.push({
      mesh: rMesh,
      mat: rMat,
      phase: i * 0.37,
      speed: 0.22 + (i % 3) * 0.05,
      minR,
      maxR
    });
  });

  // Subtle North-East Mountain Brook Cascade froth ribbons flowing into the East stream
  const cascadeMat = new THREE.MeshBasicMaterial({
    map: tex.waterShimmerMap,
    color: '#d8f6ff',
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  for (let c = 0; c < 3; c++) {
    const ribGeo = new THREE.PlaneGeometry(1.1 - c * 0.2, 2.4);
    ribGeo.rotateX(-Math.PI / 2 + 0.14);
    const rib = new THREE.Mesh(ribGeo, cascadeMat);
    rib.position.set(15.2 + (c - 1) * 0.55, -0.22 + c * 0.06, -10.5 - c * 0.65);
    rib.rotation.y = (c - 1) * 0.15;
    rib.renderOrder = 4;
    waterGroup.add(rib);
  }

  // ~54 Smooth Submerged River Stones & Shoreline Cobbles (InstancedMesh) visible through clear water!
  const riverStoneGeo = new THREE.IcosahedronGeometry(1, 1);
  {
    const rPos = riverStoneGeo.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const vx = rPos.getX(i);
      const vy = rPos.getY(i);
      const vz = rPos.getZ(i);
      const n = 0.88 + 0.22 * Math.sin(vx * 3.1 + vz * 2.7 + vy * 1.9);
      rPos.setXYZ(i, vx * n, vy * 0.46 * n, vz * 0.86 * n);
    }
    riverStoneGeo.computeVertexNormals();
  }
  const riverStoneMat = new THREE.MeshStandardMaterial({
    roughness: 0.52,
    metalness: 0.08
  });

  const randStones = seededRandom(5151);
  const stoneTransforms: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; col: THREE.Color }[] = [];
  const riverPalette = [
    new THREE.Color('#3b464d'),
    new THREE.Color('#536066'),
    new THREE.Color('#6a7678'),
    new THREE.Color('#47574c'),
    new THREE.Color('#7f8a88'),
    new THREE.Color('#2d373d')
  ];

  // Generate 54 river stones across submerged lakebed & wet shoreline banks
  let tries = 0;
  while (stoneTransforms.length < 54 && tries < 600) {
    tries++;
    const inSouthLobe = randStones() < 0.56;
    const x = inSouthLobe ? lerp(1.4, 20.1, randStones()) : lerp(11.9, 20.1, randStones());
    const z = inSouthLobe ? lerp(8.7, 16.3, randStones()) : lerp(-10.8, 8.5, randStones());
    const s = sampleTerrain(x, z);
    // Keep stones on submerged riverbed or immediate wet shoreline
    if (s.y > -0.14 || s.isOutcrop > 0.6) continue;

    const isShore = s.y > -0.42;
    const scaleBase = isShore ? 0.22 + randStones() * 0.34 : 0.16 + randStones() * 0.38;
    stoneTransforms.push({
      x,
      y: s.y + scaleBase * 0.14,
      z,
      sx: scaleBase * (0.85 + randStones() * 0.5),
      sy: scaleBase * (0.65 + randStones() * 0.55),
      sz: scaleBase * (0.8 + randStones() * 0.45),
      ry: randStones() * Math.PI * 2,
      col: riverPalette[Math.floor(randStones() * riverPalette.length)]
    });
  }

  const riverStonesInst = new THREE.InstancedMesh(riverStoneGeo, riverStoneMat, stoneTransforms.length);
  riverStonesInst.receiveShadow = true;
  riverStonesInst.castShadow = true;
  const dummy = new THREE.Object3D();
  stoneTransforms.forEach((st, idx) => {
    dummy.position.set(st.x, st.y, st.z);
    dummy.rotation.set((randStones() - 0.5) * 0.18, st.ry, (randStones() - 0.5) * 0.18);
    dummy.scale.set(st.sx, st.sy, st.sz);
    dummy.updateMatrix();
    riverStonesInst.setMatrixAt(idx, dummy.matrix);
    riverStonesInst.setColorAt(idx, st.col);
  });
  riverStonesInst.instanceMatrix.needsUpdate = true;
  if (riverStonesInst.instanceColor) riverStonesInst.instanceColor.needsUpdate = true;
  waterGroup.add(riverStonesInst);

  root.add(waterGroup);

  // =========================================================================
  // 3. CANTILEVERED CEDAR LAKESIDE YOGA & MEDITATION PIER
  //    x ∈ [9.2, 16.4], z ∈ [9.6, 12.8], top surface y = -0.05
  // =========================================================================
  const pierGroup = new THREE.Group();
  pierGroup.name = 'CedarMeditationPier';

  const pierMinX = 9.2;
  const pierMaxX = 16.4;
  const pierMinZ = 9.6;
  const pierMaxZ = 12.8;
  const pierW = pierMaxX - pierMinX; // 7.2
  const pierD = pierMaxZ - pierMinZ; // 3.2
  const pierCX = (pierMinX + pierMaxX) * 0.5; // 12.8
  const pierCZ = (pierMinZ + pierMaxZ) * 0.5; // 11.2
  const pierTopY = -0.05;

  // Longitudinal dark weathered timber stringers & cross-beams underneath the slatted deck
  for (const dz of [-1.25, 0, 1.25]) {
    const stringer = new THREE.Mesh(
      createBeveledBox(pierW - 0.24, 0.12, 0.14, 0.01, 0.008),
      weatheredCedarMat
    );
    stringer.position.set(pierCX, pierTopY - 0.105, pierCZ + dz);
    stringer.castShadow = true;
    stringer.receiveShadow = true;
    pierGroup.add(stringer);
  }
  for (const bx of [9.6, 11.2, 12.8, 14.4, 15.9]) {
    const crossBeam = new THREE.Mesh(
      createBeveledBox(0.14, 0.13, pierD - 0.28, 0.01, 0.008),
      weatheredCedarMat
    );
    crossBeam.position.set(bx, pierTopY - 0.175, pierCZ);
    crossBeam.castShadow = true;
    pierGroup.add(crossBeam);
  }

  // 10 Weathered Timber Pilings driven deep into the alpine lakebed (y: -0.92 .. -0.10)
  const pilingGeo = new THREE.CylinderGeometry(0.105, 0.12, 0.84, 14);
  const wetCollarGeo = new THREE.CylinderGeometry(0.118, 0.124, 0.24, 14);
  const bronzeCollarGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.04, 14);
  for (const px of [9.6, 11.2, 12.8, 14.4, 15.9]) {
    for (const pz of [9.98, 12.42]) {
      const piling = new THREE.Mesh(pilingGeo, weatheredCedarMat);
      piling.position.set(px, -0.51, pz);
      piling.castShadow = true;
      piling.receiveShadow = true;
      pierGroup.add(piling);

      // Dark wet waterline algae/char collar around y = -0.26
      const wetBand = new THREE.Mesh(wetCollarGeo, materials.matteBlackMetal);
      wetBand.position.set(px, WATER_Y - 0.06, pz);
      pierGroup.add(wetBand);

      // Subtle architectural bronze mounting collar beneath beam
      const collar = new THREE.Mesh(bronzeCollarGeo, materials.champagneBrass);
      collar.position.set(px, pierTopY - 0.15, pz);
      pierGroup.add(collar);
    }
  }

  // 38 Individual Slatted Warm Cedar Deck Planks (InstancedMesh for crisp plank gaps!)
  const plankCount = 38;
  const plankPitch = pierW / plankCount;
  const plankGeo = createBeveledBox(plankPitch - 0.022, 0.046, pierD, 0.008, 0.005);
  const planksInst = new THREE.InstancedMesh(plankGeo, cedarMat, plankCount);
  planksInst.castShadow = true;
  planksInst.receiveShadow = true;
  const rPlank = seededRandom(6101);
  const plankTint = new THREE.Color();
  for (let i = 0; i < plankCount; i++) {
    const px = pierMinX + (i + 0.5) * plankPitch;
    dummy.position.set(px, pierTopY - 0.023, pierCZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    planksInst.setMatrixAt(i, dummy.matrix);
    const v = 0.90 + rPlank() * 0.18;
    plankTint.setRGB(v, v * 0.97, v * 0.93);
    planksInst.setColorAt(i, plankTint);
  }
  planksInst.instanceMatrix.needsUpdate = true;
  if (planksInst.instanceColor) planksInst.instanceColor.needsUpdate = true;
  pierGroup.add(planksInst);

  // Outer sleek cedar fascia trim around deck perimeter + recessed warm amber under-lip LED strip
  const fasciaN = new THREE.Mesh(createBeveledBox(pierW + 0.04, 0.082, 0.04, 0.006, 0.004), cedarMat);
  fasciaN.position.set(pierCX, pierTopY - 0.046, pierMinZ - 0.01);
  pierGroup.add(fasciaN);

  const fasciaS = fasciaN.clone();
  fasciaS.position.set(pierCX, pierTopY - 0.046, pierMaxZ + 0.01);
  pierGroup.add(fasciaS);

  const fasciaE = new THREE.Mesh(createBeveledBox(0.04, 0.082, pierD + 0.04, 0.006, 0.004), cedarMat);
  fasciaE.position.set(pierMaxX + 0.01, pierTopY - 0.046, pierCZ);
  pierGroup.add(fasciaE);

  const fasciaW = fasciaE.clone();
  fasciaW.position.set(pierMinX - 0.01, pierTopY - 0.046, pierCZ);
  pierGroup.add(fasciaW);

  // Recessed warm amber LED strips reflecting directly onto the alpine lake below!
  const ledStripS = new THREE.Mesh(new THREE.BoxGeometry(pierW - 0.14, 0.024, 0.026), pierLedMat);
  ledStripS.position.set(pierCX, pierTopY - 0.098, pierMaxZ - 0.05);
  pierGroup.add(ledStripS);

  const ledStripN = new THREE.Mesh(new THREE.BoxGeometry(pierW - 0.14, 0.024, 0.026), pierLedMat);
  ledStripN.position.set(pierCX, pierTopY - 0.098, pierMinZ + 0.05);
  pierGroup.add(ledStripN);

  const ledStripE = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.024, pierD - 0.14), pierLedMat);
  ledStripE.position.set(pierMaxX - 0.05, pierTopY - 0.098, pierCZ);
  pierGroup.add(ledStripE);

  const ledStripW = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.024, pierD - 0.14), pierLedMat);
  ledStripW.position.set(pierMinX + 0.05, pierTopY - 0.098, pierCZ);
  pierGroup.add(ledStripW);

  // 2 Warm-Lit Cedar Steps descending seamlessly from the gym's South-East basalt corner (z = 8.34..9.60)
  const stepSpecs = [
    { z: 8.65, yTop: -0.016, depth: 0.62 },
    { z: 9.28, yTop: -0.034, depth: 0.64 }
  ];
  for (const st of stepSpecs) {
    // Slatted step tread
    const stepTread = new THREE.Mesh(
      createBeveledBox(1.88, 0.052, st.depth, 0.012, 0.006),
      cedarMat
    );
    stepTread.position.set(10.28, st.yTop - 0.026, st.z);
    stepTread.castShadow = true;
    stepTread.receiveShadow = true;
    pierGroup.add(stepTread);

    // Dark recessed step riser base down into water
    const stepRiser = new THREE.Mesh(
      new THREE.BoxGeometry(1.74, 0.34, st.depth - 0.08),
      weatheredCedarMat
    );
    stepRiser.position.set(10.28, st.yTop - 0.22, st.z);
    pierGroup.add(stepRiser);

    // Concealed warm amber LED lip under front of each step
    const stepLed = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.018, 0.022), pierLedMat);
    stepLed.position.set(10.28, st.yTop - 0.058, st.z + st.depth * 0.45);
    pierGroup.add(stepLed);
  }

  // Two Dark Linen Outdoor Meditation Cushions (Zabuton mat + pleated round Zafu)
  const darkLinenMat = new THREE.MeshStandardMaterial({
    map: tex.linenMap,
    bumpMap: tex.linenBump,
    bumpScale: 0.008,
    color: '#34383f',
    roughness: 0.88,
    metalness: 0.02
  });
  const warmLinenMat = new THREE.MeshStandardMaterial({
    map: tex.linenMap,
    bumpMap: tex.linenBump,
    bumpScale: 0.008,
    color: '#5a564f',
    roughness: 0.86,
    metalness: 0.02
  });

  const buildMeditationCushion = (cx: number, cz: number, rotY: number) => {
    const cg = new THREE.Group();
    cg.position.set(cx, pierTopY, cz);
    cg.rotation.y = rotY;

    // Square beveled woven zabuton floor mat
    const matGeo = createBeveledBox(0.76, 0.76, 0.055, 0.09, 0.018);
    matGeo.rotateX(Math.PI / 2);
    const matMesh = new THREE.Mesh(matGeo, darkLinenMat);
    matMesh.position.y = 0.028;
    cg.add(matMesh);

    // Plump round pleated zafu cushion (lathe profile)
    const zafuProfile = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.17, 0.0),
      new THREE.Vector2(0.22, 0.03),
      new THREE.Vector2(0.23, 0.075),
      new THREE.Vector2(0.20, 0.118),
      new THREE.Vector2(0.12, 0.138),
      new THREE.Vector2(0.0, 0.132)
    ];
    const zafu = new THREE.Mesh(new THREE.LatheGeometry(zafuProfile, 24), warmLinenMat);
    zafu.position.y = 0.052;
    cg.add(zafu);

    // Brass meditation button tuft at center
    const tuft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.01, 12),
      materials.champagneBrass
    );
    tuft.position.y = 0.184;
    cg.add(tuft);

    enableShadows(cg, true, true);
    return cg;
  };

  pierGroup.add(buildMeditationCushion(11.95, 11.45, 0.22));
  pierGroup.add(buildMeditationCushion(13.85, 11.42, -0.25));

  // Rolled sage-green yoga mat resting cleanly beside the first meditation cushion
  const yogaMatRoll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.075, 0.68, 18),
    new THREE.MeshStandardMaterial({ color: '#475e4b', roughness: 0.78, metalness: 0.02 })
  );
  yogaMatRoll.rotation.z = Math.PI / 2;
  yogaMatRoll.rotation.y = 0.18;
  yogaMatRoll.position.set(11.15, pierTopY + 0.075, 10.32);
  yogaMatRoll.castShadow = true;
  pierGroup.add(yogaMatRoll);
  // Leather carry strap bands on rolled mat
  for (const sx of [-0.18, 0.18]) {
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.077, 0.008, 8, 18),
      materials.smokedWalnut
    );
    strap.rotation.y = Math.PI / 2 + 0.18;
    strap.position.set(11.15 + Math.cos(0.18) * sx, pierTopY + 0.075, 10.32 - Math.sin(0.18) * sx);
    pierGroup.add(strap);
  }

  // Low Architectural Cedar Tea Table (12.9, 10.75) + Cast-Iron Kettle & Tea Cups
  const teaTable = new THREE.Group();
  teaTable.position.set(12.9, pierTopY, 10.72);

  const tableTop = new THREE.Mesh(
    createBeveledBox(0.92, 0.042, 0.56, 0.024, 0.008),
    cedarMat
  );
  tableTop.position.y = 0.24;
  teaTable.add(tableTop);

  // Sculpted mitered waterfall legs
  for (const sx of [-0.38, 0.38]) {
    const leg = new THREE.Mesh(
      createBeveledBox(0.052, 0.23, 0.48, 0.01, 0.006),
      weatheredCedarMat
    );
    leg.position.set(sx, 0.115, 0);
    teaTable.add(leg);
  }

  // Dark slate serving tray
  const tray = new THREE.Mesh(
    createBeveledBox(0.46, 0.016, 0.32, 0.02, 0.004),
    materials.honedBasalt
  );
  tray.position.set(0, 0.268, 0);
  teaTable.add(tray);

  // Cast-iron Japanese tetsubin kettle (lathe body + arched brass handle + spout)
  const kettleProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.068, 0.0),
    new THREE.Vector2(0.088, 0.032),
    new THREE.Vector2(0.085, 0.072),
    new THREE.Vector2(0.055, 0.095),
    new THREE.Vector2(0.045, 0.102),
    new THREE.Vector2(0.016, 0.115),
    new THREE.Vector2(0.0, 0.12)
  ];
  const kettle = new THREE.Mesh(
    new THREE.LatheGeometry(kettleProfile, 18),
    materials.matteBlackMetal
  );
  kettle.position.set(-0.08, 0.276, -0.02);
  teaTable.add(kettle);

  const kettleHandle = new THREE.Mesh(
    new THREE.TorusGeometry(0.068, 0.006, 8, 18, Math.PI),
    materials.champagneBrass
  );
  kettleHandle.position.set(-0.08, 0.365, -0.02);
  teaTable.add(kettleHandle);

  // Two matte ceramic matcha tea cups
  const cupMat = new THREE.MeshStandardMaterial({ color: '#d8d2c4', roughness: 0.45, metalness: 0.05 });
  const teaMat = new THREE.MeshStandardMaterial({ color: '#4c6e3b', roughness: 0.18, metalness: 0.04 });
  for (const [cx, cz] of [[0.11, -0.05], [0.11, 0.065]] as [number, number][]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.026, 0.056, 16), cupMat);
    cup.position.set(cx, 0.304, cz);
    teaTable.add(cup);
    const teaLiquid = new THREE.Mesh(new THREE.CircleGeometry(0.029, 14), teaMat);
    teaLiquid.rotation.x = -Math.PI / 2;
    teaLiquid.position.set(cx, 0.326, cz);
    teaTable.add(teaLiquid);
  }
  enableShadows(teaTable, true, true);
  pierGroup.add(teaTable);

  // Glowing Japanese / Nordic Carved Stone Lantern (Tōrō) on far pier corner (15.65, 10.15)
  const toroGroup = new THREE.Group();
  toroGroup.position.set(15.65, pierTopY, 10.15);

  const toroStoneMat = new THREE.MeshStandardMaterial({
    map: tex.flagstoneMap,
    bumpMap: tex.flagstoneBump,
    bumpScale: 0.03,
    color: '#7e868e',
    roughness: 0.86,
    metalness: 0.06
  });

  // Hexagonal base pedestal
  const toroBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.29, 0.12, 6), toroStoneMat);
  toroBase.position.y = 0.06;
  toroGroup.add(toroBase);

  // Tapered carved pillar
  const toroPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.145, 0.56, 6), toroStoneMat);
  toroPillar.position.y = 0.40;
  toroGroup.add(toroPillar);

  // Middle lotus platform (chūdai)
  const toroMid = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, 0.10, 6), toroStoneMat);
  toroMid.position.y = 0.72;
  toroGroup.add(toroMid);

  // Open firebox chamber with 6 slim corner stone mullions + glowing warm amber paper/candle core
  const toroCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 0.24, 12),
    lanternGlowMat
  );
  toroCore.position.y = 0.89;
  toroGroup.add(toroCore);

  const mullionGeo = new THREE.BoxGeometry(0.032, 0.26, 0.032);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const mul = new THREE.Mesh(mullionGeo, toroStoneMat);
    mul.position.set(Math.cos(a) * 0.165, 0.89, Math.sin(a) * 0.165);
    mul.rotation.y = -a;
    toroGroup.add(mul);
  }

  // Sweeping overhanging hexagonal stone roof (kasa) + lotus finial (hōju)
  const roofProfile = [
    new THREE.Vector2(0.36, 0.0),
    new THREE.Vector2(0.34, 0.035),
    new THREE.Vector2(0.24, 0.095),
    new THREE.Vector2(0.12, 0.17),
    new THREE.Vector2(0.07, 0.19),
    new THREE.Vector2(0.055, 0.23),
    new THREE.Vector2(0.072, 0.26),
    new THREE.Vector2(0.0, 0.34)
  ];
  const toroRoof = new THREE.Mesh(new THREE.LatheGeometry(roofProfile, 6), toroStoneMat);
  toroRoof.position.y = 1.01;
  toroGroup.add(toroRoof);

  enableShadows(toroGroup, true, true);
  pierGroup.add(toroGroup);

  // Soft warm lakeside PointLight inside the stone lantern
  const lanternLight = new THREE.PointLight('#ffbd6b', 9.5, 13.5, 1.65);
  lanternLight.position.set(15.65, pierTopY + 0.96, 10.15);
  pierGroup.add(lanternLight);

  root.add(pierGroup);

  // =========================================================================
  // 4. NATURAL GRANITE STEPPING-STONE CROSSING & MOSSY ROCKY OUTCROP
  //    x ∈ [13.2, 18.2], z = 2.5
  // =========================================================================
  const crossingGroup = new THREE.Group();
  crossingGroup.name = 'SteppingStoneCrossing';

  // Small natural slate landing rock shelf off the East terrace edge (x = 11.4..12.45, z = 2.5)
  const eastLanding = new THREE.Mesh(
    createPolygonalStoneGeometry(0.68, 0.85, 0.36, 7, 7101),
    flagstoneMat
  );
  eastLanding.position.set(11.98, -0.22, 2.5);
  eastLanding.castShadow = true;
  eastLanding.receiveShadow = true;
  crossingGroup.add(eastLanding);

  // 7 sculpted flat-topped granite stepping stones bridging across the shallow stream cove
  const steppingCoords: [number, number, number, number][] = [
    [13.15, 2.38, 0.44, 0.36],
    [14.0, 2.64, 0.48, 0.40],
    [14.88, 2.40, 0.45, 0.38],
    [15.72, 2.62, 0.50, 0.41],
    [16.58, 2.42, 0.46, 0.37],
    [17.42, 2.60, 0.48, 0.40],
    [18.22, 2.46, 0.52, 0.42]
  ];
  steppingCoords.forEach(([sx, sz, rx, rz], i) => {
    // Top face sits at y = -0.15 (11cm proudly above water at -0.26), base embedded down to riverbed -0.63
    const stone = new THREE.Mesh(
      createPolygonalStoneGeometry(rx, rz, 0.48, 7 + (i % 2), 7200 + i * 19),
      flagstoneMat
    );
    stone.position.set(sx, -0.39, sz);
    stone.rotation.y = i * 0.72;
    stone.castShadow = true;
    stone.receiveShadow = true;
    crossingGroup.add(stone);
  });

  // Balanced Nordic Zen stone cairn on the mossy rocky outcrop (19.95, 2.35)
  const cairnBaseY = sampleTerrain(19.95, 2.35).y;
  const cairnGroup = new THREE.Group();
  cairnGroup.position.set(19.95, cairnBaseY, 2.35);
  let cy = 0;
  for (let i = 0; i < 4; i++) {
    const r = 0.24 - i * 0.045;
    const h = 0.10 - i * 0.014;
    const pebble = new THREE.Mesh(
      createSculptedRockGeometry(r, h, r * 0.88, 7300 + i * 17, i === 0),
      graniteRockMat
    );
    pebble.position.set((i % 2 === 0 ? 1 : -1) * 0.012, cy + h * 0.65, 0);
    pebble.rotation.y = i * 1.1;
    cairnGroup.add(pebble);
    cy += h * 1.32;
  }
  enableShadows(cairnGroup, true, true);
  crossingGroup.add(cairnGroup);

  root.add(crossingGroup);

  // =========================================================================
  // 5. NATURAL FLAGSTONE ARRIVAL PATH & SUNKEN STONE CAMPFIRE LOUNGE
  // =========================================================================
  const pathCampGroup = new THREE.Group();
  pathCampGroup.name = 'ArrivalPathAndCampfireLounge';

  // Wide honed dark-slate threshold landing directly outside gym front entrance (z = 8.34..8.86)
  const entryThreshold = new THREE.Mesh(
    createBeveledBox(3.75, 0.08, 0.54, 0.025, 0.01),
    flagstoneMat
  );
  entryThreshold.position.set(-6.5, -0.056, 8.61);
  entryThreshold.receiveShadow = true;
  entryThreshold.castShadow = true;
  pathCampGroup.add(entryThreshold);

  // Organic multi-slab dark-slate flagstone arrival path (x ∈ [-8.4, -4.6], z: 9.0..16.6)
  const rFlag = seededRandom(8101);
  const flagstoneSpecs: [number, number, number, number, number][] = [
    // Main arrival walkway rows (staggered irregular architectural flagstones)
    [-7.55, 9.48, 0.72, 0.48, 0.06],
    [-5.78, 9.52, 0.86, 0.50, -0.05],
    [-7.72, 10.42, 0.62, 0.44, -0.08],
    [-6.35, 10.46, 0.68, 0.48, 0.04],
    [-5.10, 10.40, 0.54, 0.44, 0.09],
    [-7.48, 11.38, 0.82, 0.48, 0.03],
    [-5.65, 11.42, 0.88, 0.50, -0.06],
    [-7.68, 12.38, 0.66, 0.48, -0.04],
    [-6.25, 12.36, 0.74, 0.46, 0.05],
    [-5.02, 12.40, 0.52, 0.44, -0.08],
    [-7.42, 13.36, 0.84, 0.48, 0.07],
    [-5.58, 13.38, 0.84, 0.48, -0.04],
    [-7.68, 14.34, 0.64, 0.46, -0.05],
    [-6.26, 14.38, 0.72, 0.48, 0.04],
    [-5.06, 14.32, 0.55, 0.44, 0.08],
    [-7.44, 15.32, 0.82, 0.48, -0.03],
    [-5.64, 15.34, 0.86, 0.50, 0.06],
    [-7.28, 16.28, 0.78, 0.46, 0.04],
    [-5.52, 16.26, 0.80, 0.46, -0.05],
    // Curved stepping branch leading West into the Sunken Stone Campfire Lounge
    [-8.78, 12.36, 0.56, 0.44, 0.08],
    [-9.82, 12.44, 0.58, 0.46, -0.07],
    [-10.82, 12.38, 0.54, 0.46, 0.05]
  ];

  flagstoneSpecs.forEach(([fx, fz, rx, rz, rot], i) => {
    const slab = new THREE.Mesh(
      createPolygonalStoneGeometry(rx, rz, 0.075, 6 + (i % 3), 8200 + i * 23),
      flagstoneMat
    );
    const groundY = sampleTerrain(fx, fz).y;
    slab.position.set(fx, Math.max(groundY + 0.025, -0.062) + (rFlag() - 0.5) * 0.004, fz);
    slab.rotation.y = rot;
    slab.receiveShadow = true;
    slab.castShadow = true;
    pathCampGroup.add(slab);
  });

  // Low Carved Basalt Stone Bollard Path Lights lining arrival walkway & campfire branch
  const buildStoneBollard = (): THREE.Group => {
    const bg = new THREE.Group();
    const plinth = new THREE.Mesh(createBeveledBox(0.19, 0.05, 0.19, 0.015, 0.006), darkSlateMat);
    plinth.position.y = 0.025;
    bg.add(plinth);

    // Split dark basalt monolith post with warm glowing inner light chamber
    const lowerBody = new THREE.Mesh(createBeveledBox(0.145, 0.28, 0.145, 0.012, 0.006), darkSlateMat);
    lowerBody.position.y = 0.18;
    bg.add(lowerBody);

    const glowCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.044, 0.11, 12),
      bollardGlowMat
    );
    glowCore.position.y = 0.375;
    bg.add(glowCore);

    // 4 brushed bronze corner stanchions
    const postGeo = new THREE.BoxGeometry(0.016, 0.12, 0.016);
    for (const sx of [-0.052, 0.052]) {
      for (const sz of [-0.052, 0.052]) {
        const post = new THREE.Mesh(postGeo, materials.champagneBrass);
        post.position.set(sx, 0.375, sz);
        bg.add(post);
      }
    }

    const cap = new THREE.Mesh(createBeveledBox(0.165, 0.048, 0.165, 0.014, 0.008), darkSlateMat);
    cap.position.y = 0.455;
    bg.add(cap);

    enableShadows(bg, true, true);
    return bg;
  };

  // Aligned in clean sightline extension of gym terrace bollards at x = -8.5 and -4.45
  const bollardSpots: [number, number][] = [
    [-8.55, 9.95],
    [-4.45, 9.95],
    [-8.55, 11.75],
    [-4.45, 11.95],
    [-8.55, 13.85],
    [-4.45, 13.95],
    [-8.55, 15.85],
    [-4.45, 15.85],
    [-10.9, 11.35],
    [-10.9, 13.45]
  ];
  for (const [bx, bz] of bollardSpots) {
    const bol = buildStoneBollard();
    bol.position.set(bx, sampleTerrain(bx, bz).y - 0.01, bz);
    pathCampGroup.add(bol);
  }

  // Soft warm arrival path PointLight
  const arrivalLight = new THREE.PointLight('#ffca85', 5.2, 12.5, 1.7);
  arrivalLight.position.set(-6.5, 1.25, 12.4);
  pathCampGroup.add(arrivalLight);

  // --- SUNKEN STONE CAMPFIRE LOUNGE (x = -14.8, z = 12.4) ---
  const campfireGroup = new THREE.Group();
  campfireGroup.position.set(CAMPFIRE_X, -0.18, CAMPFIRE_Z);
  campfireGroup.name = 'SunkenStoneCampfireLounge';

  // Circular dark basalt flagstone terrace (radius 3.45m, top at y = -0.18)
  const terraceDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(3.45, 3.52, 0.14, 36),
    flagstoneMat
  );
  terraceDisc.position.y = -0.07;
  terraceDisc.receiveShadow = true;
  campfireGroup.add(terraceDisc);

  // Architectural concentric engraved dark basalt ring inlay on terrace
  const terraceInlay = new THREE.Mesh(
    new THREE.RingGeometry(1.42, 1.48, 36),
    materials.champagneBrass
  );
  terraceInlay.rotation.x = -Math.PI / 2;
  terraceInlay.position.y = 0.003;
  campfireGroup.add(terraceInlay);

  // Low curved dark-stone sunken retaining curb wall around North, West & South arcs (opening East at angle 0)
  const curbArcShape = new THREE.Shape();
  const curbStart = 0.42;
  const curbEnd = Math.PI * 2 - 0.42;
  curbArcShape.absarc(0, 0, 3.74, curbStart, curbEnd, false);
  curbArcShape.absarc(0, 0, 3.40, curbEnd, curbStart, true);
  curbArcShape.closePath();
  const curbGeo = new THREE.ExtrudeGeometry(curbArcShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
    curveSegments: 28
  });
  curbGeo.rotateX(Math.PI / 2);
  const curbWall = new THREE.Mesh(curbGeo, darkSlateMat);
  curbWall.position.y = 0.22;
  curbWall.castShadow = true;
  curbWall.receiveShadow = true;
  campfireGroup.add(curbWall);

  // 2 Broad Entry Steps descending from the East arrival branch into the sunken circular terrace
  const campStep1 = new THREE.Mesh(createBeveledBox(0.54, 0.07, 1.95, 0.02, 0.008), flagstoneMat);
  campStep1.position.set(3.48, 0.08, 0);
  campStep1.receiveShadow = true;
  campfireGroup.add(campStep1);

  const campStep2 = new THREE.Mesh(createBeveledBox(0.54, 0.06, 1.85, 0.02, 0.008), flagstoneMat);
  campStep2.position.set(2.96, 0.03, 0);
  campStep2.receiveShadow = true;
  campfireGroup.add(campStep2);

  // Monolithic Carved Dark-Stone Architectural Fire-Bowl (LatheGeometry, rim at local y = 0.44 => world y = 0.26)
  const bowlProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.68, 0.0),
    new THREE.Vector2(0.84, 0.14),
    new THREE.Vector2(0.95, 0.34),
    new THREE.Vector2(0.96, 0.43),
    new THREE.Vector2(0.76, 0.44),
    new THREE.Vector2(0.68, 0.24),
    new THREE.Vector2(0.0, 0.21)
  ];
  const fireBowl = new THREE.Mesh(new THREE.LatheGeometry(bowlProfile, 32), darkSlateMat);
  fireBowl.castShadow = true;
  fireBowl.receiveShadow = true;
  campfireGroup.add(fireBowl);

  // Slim brushed bronze heat ring inset around inner fire-bowl rim
  const bowlBrassRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.77, 0.014, 10, 32),
    materials.champagneBrass
  );
  bowlBrassRing.rotation.x = Math.PI / 2;
  bowlBrassRing.position.y = 0.442;
  campfireGroup.add(bowlBrassRing);

  // Glowing Lava / Ember Stones packed inside the fire-bowl + charred cedar firewood logs
  const rEmber = seededRandom(8505);
  const lavaGeo = new THREE.DodecahedronGeometry(0.095, 0);
  const lavaRocksInst = new THREE.InstancedMesh(lavaGeo, emberCoalMat, 22);
  const lavaTint = new THREE.Color();
  for (let i = 0; i < 22; i++) {
    const rad = Math.sqrt(rEmber()) * 0.56;
    const ang = rEmber() * Math.PI * 2;
    dummy.position.set(Math.cos(ang) * rad, 0.26 + (1 - rad) * 0.08 + rEmber() * 0.04, Math.sin(ang) * rad);
    dummy.rotation.set(rEmber() * 3, rEmber() * 3, rEmber() * 3);
    dummy.scale.set(0.7 + rEmber() * 0.7, 0.55 + rEmber() * 0.5, 0.7 + rEmber() * 0.7);
    dummy.updateMatrix();
    lavaRocksInst.setMatrixAt(i, dummy.matrix);
    const heat = 0.65 + rEmber() * 0.55;
    lavaTint.setRGB(heat, heat * 0.52, heat * 0.2);
    lavaRocksInst.setColorAt(i, lavaTint);
  }
  lavaRocksInst.instanceMatrix.needsUpdate = true;
  if (lavaRocksInst.instanceColor) lavaRocksInst.instanceColor.needsUpdate = true;
  campfireGroup.add(lavaRocksInst);

  // 4 Crossed Charred Firewood Logs nestled in the glowing coals
  const charWoodMat = new THREE.MeshStandardMaterial({
    color: '#1e1612',
    emissive: '#591604',
    emissiveIntensity: 0.45,
    roughness: 0.94
  });
  for (let l = 0; l < 4; l++) {
    const ang = l * (Math.PI * 0.48) + 0.35;
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.74, 9), charWoodMat);
    log.position.set(Math.cos(ang) * 0.14, 0.38, Math.sin(ang) * 0.14);
    log.rotation.set(0.58, ang, 0.25);
    campfireGroup.add(log);
  }

  // Real-Time Animated Multi-Layer Flickering Warm Flames (7 organic sculpted flame tongues)
  interface FlameTongue {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    baseScaleX: number;
    baseScaleY: number;
    baseScaleZ: number;
    baseX: number;
    baseZ: number;
    phase: number;
    speed: number;
    baseOpacity: number;
  }
  const flameTongues: FlameTongue[] = [];
  const flameProfile = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.14, 0.07),
    new THREE.Vector2(0.17, 0.22),
    new THREE.Vector2(0.12, 0.46),
    new THREE.Vector2(0.055, 0.74),
    new THREE.Vector2(0.0, 1.0)
  ];
  const flameGeo = new THREE.LatheGeometry(flameProfile, 12);

  const flameDefs: [number, number, number, number, string, number, number][] = [
    // [x, z, scaleXZ, scaleY, color, opacity, speed]
    [0.0, 0.0, 1.15, 0.88, '#fff2b2', 0.95, 7.4], // blinding golden-white core
    [0.09, -0.06, 1.25, 0.98, '#ff981e', 0.82, 6.2],
    [-0.11, 0.07, 1.20, 0.94, '#ff8514', 0.82, 6.8],
    [0.04, 0.12, 1.05, 0.82, '#ffaa28', 0.78, 8.1],
    [-0.08, -0.11, 1.10, 0.86, '#ff6810', 0.76, 7.1],
    [0.14, 0.05, 0.95, 0.74, '#ff4508', 0.68, 8.9],
    [-0.02, -0.02, 1.48, 1.12, '#ff480a', 0.48, 5.4] // outer crimson-orange aura plume
  ];

  flameDefs.forEach(([fx, fz, sxz, sy, col, op, spd], i) => {
    const fMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: op,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    });
    const fMesh = new THREE.Mesh(flameGeo, fMat);
    fMesh.position.set(fx, 0.30, fz);
    fMesh.scale.set(sxz, sy, sxz);
    fMesh.renderOrder = 6;
    campfireGroup.add(fMesh);
    flameTongues.push({
      mesh: fMesh,
      mat: fMat,
      baseScaleX: sxz,
      baseScaleY: sy,
      baseScaleZ: sxz,
      baseX: fx,
      baseZ: fz,
      phase: i * 1.43,
      speed: spd,
      baseOpacity: op
    });
  });

  // 26 Rising Glowing Spark Embers (InstancedMesh)
  interface SparkState {
    age: number;
    life: number;
    baseRadius: number;
    angle: number;
    riseSpeed: number;
    swirlSpeed: number;
    driftX: number;
    driftZ: number;
    scale: number;
  }
  const SPARK_COUNT = 26;
  const sparkGeo = new THREE.OctahedronGeometry(0.022, 0);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  const sparksInst = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_COUNT);
  sparksInst.renderOrder = 7;
  const rSpark = seededRandom(8707);
  const sparks: SparkState[] = [];
  const initSparkColor = new THREE.Color(2.4, 1.2, 0.25);
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparks.push({
      age: rSpark() * 2.8,
      life: 1.9 + rSpark() * 1.7,
      baseRadius: 0.06 + rSpark() * 0.32,
      angle: rSpark() * Math.PI * 2,
      riseSpeed: 0.65 + rSpark() * 0.55,
      swirlSpeed: (rSpark() > 0.5 ? 1 : -1) * (1.2 + rSpark() * 1.4),
      driftX: (rSpark() - 0.35) * 0.28,
      driftZ: (rSpark() - 0.5) * 0.24,
      scale: 0.65 + rSpark() * 0.95
    });
    sparksInst.setColorAt(i, initSparkColor);
  }
  if (sparksInst.instanceColor) sparksInst.instanceColor.needsUpdate = true;
  campfireGroup.add(sparksInst);

  // Organically Flickering Warm Campfire PointLight
  const campfireLight = new THREE.PointLight('#ff8c38', 18.0, 16.5, 1.6);
  campfireLight.position.set(0, 1.12, 0);
  campfireGroup.add(campfireLight);

  // 3 Curved Carved Cedar Log Benches encircling the fire-bowl at radius 2.38m
  const buildCurvedCedarBench = (startAng: number, arcSpan: number, addThrow: boolean): THREE.Group => {
    const bg = new THREE.Group();
    const rInner = 2.08;
    const rOuter = 2.66;

    const seatShape = new THREE.Shape();
    seatShape.absarc(0, 0, rOuter, startAng, startAng + arcSpan, false);
    seatShape.absarc(0, 0, rInner, startAng + arcSpan, startAng, true);
    seatShape.closePath();

    const seatGeo = new THREE.ExtrudeGeometry(seatShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.022,
      bevelSegments: 3,
      curveSegments: 16
    });
    seatGeo.rotateX(Math.PI / 2);
    const seatMesh = new THREE.Mesh(seatGeo, cedarMat);
    seatMesh.position.y = 0.44; // 44cm comfortable bench height above sunken terrace
    bg.add(seatMesh);

    // Two sculpted dark basalt stone plinth support legs under each curved cedar bench
    for (const frac of [0.22, 0.78]) {
      const a = startAng + arcSpan * frac;
      const midR = (rInner + rOuter) * 0.5;
      const leg = new THREE.Mesh(
        createBeveledBox(0.38, 0.30, 0.20, 0.02, 0.008),
        darkSlateMat
      );
      leg.position.set(Math.cos(a) * midR, 0.15, Math.sin(a) * midR);
      leg.rotation.y = -a;
      bg.add(leg);
    }

    // Optional folded cozy dark wool bolster/throw cushion
    if (addThrow) {
      const aMid = startAng + arcSpan * 0.5;
      const midR = (rInner + rOuter) * 0.5;
      const cushion = new THREE.Mesh(
        createBeveledBox(0.46, 0.075, 0.36, 0.04, 0.018),
        darkLinenMat
      );
      cushion.position.set(Math.cos(aMid) * midR, 0.495, Math.sin(aMid) * midR);
      cushion.rotation.y = -aMid;
      bg.add(cushion);
    }

    enableShadows(bg, true, true);
    return bg;
  };

  // Three gracefully spaced arcs (South-West, North-West, North) leaving East entry & SE sightline open!
  campfireGroup.add(buildCurvedCedarBench(1.22, 1.18, true));
  campfireGroup.add(buildCurvedCedarBench(2.74, 1.18, false));
  campfireGroup.add(buildCurvedCedarBench(4.28, 1.16, true));

  pathCampGroup.add(campfireGroup);
  root.add(pathCampGroup);

  // =========================================================================
  // 6. HIGH-CRAFT MULTI-SPECIES ALPINE FOREST & MOSSY CLIFF BOULDERS
  //    Strict Sightline Discipline: North, West, NW & NE perimeter ONLY!
  //    South-East Lake & Pier remain wide open for hero 3/4 & interior views.
  // =========================================================================
  const forestGroup = new THREE.Group();
  forestGroup.name = 'AlpineForestAndBoulders';

  interface SwayTree {
    group: THREE.Group;
    baseRotX: number;
    baseRotZ: number;
    phase: number;
    amp: number;
    freq: number;
  }
  const swayTrees: SwayTree[] = [];

  // Reusable sculpted conifer whorl geometries (3 organic lobe archetypes for rich variety & crisp performance)
  const whorlArchetypes = [
    createConiferWhorlGeometry(1.0, 0.14, 1.0, 7, 9101),
    createConiferWhorlGeometry(1.0, 0.12, 1.0, 8, 9102),
    createConiferWhorlGeometry(1.0, 0.15, 1.0, 6, 9103)
  ];
  const spireGeo = createConiferWhorlGeometry(0.45, 0.02, 1.0, 5, 9104);
  const spruceMaterials = [spruceDeepMat, pineMidMat, mossLightMat];

  const buildAlpineSpruce = (x: number, z: number, height: number, seed: number): THREE.Group => {
    const rand = seededRandom(seed);
    const tg = new THREE.Group();
    const gy = sampleTerrain(x, z).y;
    tg.position.set(x, gy - 0.12, z);

    // Tapered rugged bark trunk with flared root collar
    const baseR = height * (0.024 + rand() * 0.008);
    const trunkH = height * 0.86;
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR * 0.18, baseR * 1.15, trunkH, 9),
      pineBarkMat
    );
    trunk.position.y = trunkH * 0.5;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    tg.add(trunk);

    // Flared alpine root buttress at trunk base
    const rootFlare = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR * 1.05, baseR * 1.9, height * 0.08, 7),
      pineBarkMat
    );
    rootFlare.position.y = height * 0.04;
    tg.add(rootFlare);

    // 5 to 6 stacked irregularly rotated sculpted faceted conifer needle whorls
    const tierCount = height > 7.4 ? 6 : 5;
    const canopyBottom = height * 0.20;
    const canopySpan = height * 0.72;
    const maxRadius = height * (0.21 + rand() * 0.045);

    for (let t = 0; t < tierCount; t++) {
      const frac = t / (tierCount - 1);
      const tierY = canopyBottom + frac * canopySpan;
      const tierR = maxRadius * lerp(1.0, 0.26, Math.pow(frac, 0.88));
      const tierH = (canopySpan / tierCount) * lerp(1.68, 1.25, frac);

      // Deeper shadows in lower whorls, sunlit pine/moss tones toward crown
      const matIdx = frac < 0.35 ? 0 : frac < 0.74 ? (rand() > 0.35 ? 1 : 0) : (rand() > 0.42 ? 2 : 1);
      const wGeo = whorlArchetypes[(seed + t) % whorlArchetypes.length];
      const whorl = new THREE.Mesh(wGeo, spruceMaterials[matIdx]);
      whorl.position.y = tierY + tierH * 0.35;
      whorl.scale.set(tierR, tierH, tierR * (0.92 + rand() * 0.16));
      whorl.rotation.set(
        (rand() - 0.5) * 0.08,
        rand() * Math.PI * 2,
        (rand() - 0.5) * 0.08
      );
      whorl.castShadow = true;
      whorl.receiveShadow = true;
      tg.add(whorl);
    }

    // Slender pointed alpine apical spire tip
    const spire = new THREE.Mesh(spireGeo, spruceMaterials[2]);
    spire.position.y = height * 0.94;
    spire.scale.set(maxRadius * 0.42, height * 0.18, maxRadius * 0.42);
    spire.rotation.y = rand() * Math.PI * 2;
    spire.castShadow = true;
    tg.add(spire);

    const baseRotX = (rand() - 0.5) * 0.035;
    const baseRotZ = (rand() - 0.5) * 0.035;
    tg.rotation.set(baseRotX, rand() * Math.PI * 2, baseRotZ);

    swayTrees.push({
      group: tg,
      baseRotX,
      baseRotZ,
      phase: rand() * Math.PI * 2,
      amp: 0.008 + (height / 10.5) * 0.011,
      freq: 0.72 + rand() * 0.38
    });

    return tg;
  };

  // 28 Sculpted Alpine Spruce / Pine Trees (heights 4.2m - 10.5m) framing N, W, NW, far NE & far SW!
  const sprucePlacements: [number, number, number][] = [
    // North Alpine Backdrop Ridge (z ∈ [-16.6, -10.8])
    [-19.2, -15.4, 10.2],
    [-16.4, -15.8, 9.4],
    [-13.5, -14.8, 8.6],
    [-10.6, -15.6, 9.8],
    [-7.8, -14.2, 7.6],
    [-5.2, -15.9, 10.4],
    [-2.4, -14.5, 8.2],
    [0.5, -15.8, 9.6],
    [3.4, -14.3, 7.9],
    [6.2, -15.6, 9.2],
    [9.1, -14.4, 8.5],
    [11.8, -15.5, 7.8],
    [-14.8, -11.9, 6.4],
    [-8.6, -11.6, 5.8],
    [-1.2, -11.5, 5.4],
    [5.2, -11.7, 6.1],
    [10.8, -11.4, 5.6],
    // Far North-East Corner behind mountain brook cascade (strictly z <= -10.8)
    [18.2, -15.4, 8.8],
    [19.8, -12.6, 7.4],
    [14.2, -15.6, 7.2],
    // West Alpine Forest Ridge (x ∈ [-20.5, -14.2])
    [-19.8, -11.6, 9.5],
    [-18.6, -8.2, 8.4],
    [-19.6, -4.6, 9.8],
    [-16.4, -5.8, 6.8],
    [-19.4, -0.4, 8.9],
    [-16.8, 2.8, 6.5],
    [-19.5, 5.6, 8.1],
    // Far South-West backdrop sheltering the Sunken Campfire Lounge
    [-19.6, 11.4, 7.2],
    [-19.2, 15.2, 6.2]
  ];
  sprucePlacements.forEach(([tx, tz, th], i) => {
    forestGroup.add(buildAlpineSpruce(tx, tz, th, 9200 + i * 37));
  });

  // Delicate wind-sculpted dwarf mountain pine on the far outer corner of the East rocky outcrop (low 1.9m so zero obstruction!)
  forestGroup.add(buildAlpineSpruce(20.15, 1.35, 2.1, 9991));

  // Reusable sculpted airy birch leaf cluster geometry (multi-lobed faceted cloud, NOT a toy sphere)
  const createBirchCanopyClusterGeo = (seed: number): THREE.BufferGeometry => {
    const rand = seededRandom(seed);
    const g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.attributes.position;
    const pa = rand() * 8;
    const pb = rand() * 8;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const vz = p.getZ(i);
      const lobe =
        1.0 +
        0.26 * Math.sin(vx * 3.2 + pa) * Math.cos(vz * 3.1 + pb) +
        0.14 * Math.cos(vy * 4.0 + pa);
      p.setXYZ(i, vx * lobe, vy * 0.72 * lobe, vz * lobe);
    }
    g.computeVertexNormals();
    return g;
  };
  const birchClusterGeos = [
    createBirchCanopyClusterGeo(9401),
    createBirchCanopyClusterGeo(9402)
  ];
  const birchFoliageMats = [birchSageMat, birchGoldMat, birchDeepMat];

  // 9 Slender Nordic White Birch Trees (curved white lenticel bark + branching limbs + airy faceted golden-sage canopies)
  const buildNordicBirch = (x: number, z: number, height: number, seed: number): THREE.Group => {
    const rand = seededRandom(seed);
    const bg = new THREE.Group();
    const gy = sampleTerrain(x, z).y;
    bg.position.set(x, gy - 0.1, z);

    // Gracefully curving slender birch trunk via CatmullRomCurve3 + TubeGeometry
    const leanX = (rand() - 0.5) * 0.65;
    const leanZ = (rand() - 0.5) * 0.65;
    const trunkPts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(leanX * 0.25, height * 0.34, leanZ * 0.25),
      new THREE.Vector3(leanX * 0.72, height * 0.68, leanZ * 0.72),
      new THREE.Vector3(leanX, height * 0.92, leanZ)
    ];
    const trunkCurve = new THREE.CatmullRomCurve3(trunkPts);
    const baseRad = 0.072 + (height / 8.2) * 0.032;
    const trunkGeo = new THREE.TubeGeometry(trunkCurve, 12, baseRad, 8, false);
    // Taper tube radius organically toward the slender upper crown
    const tPos = trunkGeo.attributes.position;
    for (let i = 0; i < tPos.count; i++) {
      const vy = tPos.getY(i);
      const frac = clamp(vy / (height * 0.92), 0, 1);
      const center = trunkCurve.getPoint(frac);
      const taper = lerp(1.18, 0.34, frac);
      tPos.setXYZ(
        i,
        center.x + (tPos.getX(i) - center.x) * taper,
        vy,
        center.z + (tPos.getZ(i) - center.z) * taper
      );
    }
    trunkGeo.computeVertexNormals();
    const trunkMesh = new THREE.Mesh(trunkGeo, birchBarkMat);
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    bg.add(trunkMesh);

    // 4 Gracefully upward-sweeping limbs + airy faceted golden-sage leaf canopy sprays
    const limbCount = 4;
    for (let l = 0; l < limbCount; l++) {
      const tStart = 0.42 + l * 0.14;
      const origin = trunkCurve.getPoint(tStart);
      const ang = (l / limbCount) * Math.PI * 2 + rand() * 0.7;
      const reach = (0.75 + rand() * 0.55) * (1 - l * 0.12);
      const rise = 0.95 + rand() * 0.65;
      const tip = new THREE.Vector3(
        origin.x + Math.cos(ang) * reach,
        origin.y + rise,
        origin.z + Math.sin(ang) * reach
      );
      const mid = origin.clone().lerp(tip, 0.55).add(new THREE.Vector3(0, 0.18, 0));
      const limbCurve = new THREE.CatmullRomCurve3([origin, mid, tip]);
      const limbMesh = new THREE.Mesh(
        new THREE.TubeGeometry(limbCurve, 6, baseRad * 0.34, 6, false),
        birchBarkMat
      );
      limbMesh.castShadow = true;
      bg.add(limbMesh);

      // Pair of airy faceted leaf spray clusters per limb
      for (let c = 0; c < 2; c++) {
        const cPos = c === 0 ? tip : mid.clone().lerp(tip, 0.65).add(new THREE.Vector3(0, 0.25, 0));
        const cluster = new THREE.Mesh(
          birchClusterGeos[(seed + l + c) % birchClusterGeos.length],
          birchFoliageMats[(l + c + seed) % birchFoliageMats.length]
        );
        const cr = (0.58 + rand() * 0.36) * (height / 6.5);
        cluster.position.copy(cPos);
        cluster.scale.set(cr * 1.15, cr * 0.78, cr);
        cluster.rotation.set(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5);
        cluster.castShadow = true;
        cluster.receiveShadow = true;
        bg.add(cluster);
      }
    }

    // Crown top airy birch spray
    const crownTop = new THREE.Mesh(birchClusterGeos[0], birchFoliageMats[1]);
    crownTop.position.set(leanX, height * 0.98, leanZ);
    const topR = 0.72 * (height / 6.5);
    crownTop.scale.set(topR * 1.1, topR * 0.85, topR);
    crownTop.castShadow = true;
    bg.add(crownTop);

    const baseRotX = (rand() - 0.5) * 0.03;
    const baseRotZ = (rand() - 0.5) * 0.03;
    bg.rotation.set(baseRotX, 0, baseRotZ);

    swayTrees.push({
      group: bg,
      baseRotX,
      baseRotZ,
      phase: rand() * Math.PI * 2,
      amp: 0.014 + (height / 8.5) * 0.01,
      freq: 0.95 + rand() * 0.42
    });

    return bg;
  };

  const birchPlacements: [number, number, number][] = [
    [-16.2, -10.8, 7.2],
    [-12.4, -12.6, 6.4],
    [-4.8, -12.4, 7.5],
    [2.6, -12.2, 6.8],
    [13.4, -12.8, 6.6],
    [17.6, -10.4, 5.8],
    [-15.8, -2.4, 6.9],
    [-15.4, 6.4, 5.9],
    [-17.2, 15.6, 5.4]
  ];
  birchPlacements.forEach(([bx, bz, bh], i) => {
    forestGroup.add(buildNordicBirch(bx, bz, bh, 9500 + i * 41));
  });

  // ~38 Layered Mossy Granite Cliff Boulders along NW ridge, shoreline banks, brook cascade, outcrop & campfire!
  const boulderGeos = [
    createSculptedRockGeometry(1.0, 0.72, 0.88, 9601, true),
    createSculptedRockGeometry(1.12, 0.62, 0.78, 9602, true),
    createSculptedRockGeometry(0.92, 0.84, 0.95, 9603, true),
    createSculptedRockGeometry(1.18, 0.52, 0.86, 9604, true)
  ];

  // [x, z, sx, sy, sz, rotY, yOffset]
  const boulderSpecs: [number, number, number, number, number, number, number][] = [
    // North-West alpine cliff ridge formations
    [-19.4, -14.2, 2.2, 1.85, 1.9, 0.4, -0.35],
    [-17.2, -13.6, 1.65, 1.25, 1.4, 1.3, -0.25],
    [-14.8, -14.4, 1.8, 1.3, 1.5, 2.1, -0.3],
    [-11.8, -13.8, 1.55, 1.15, 1.3, 0.8, -0.25],
    [-6.6, -13.6, 1.95, 1.45, 1.45, 1.9, -0.3],
    [-3.1, -13.4, 1.35, 0.95, 1.2, 2.6, -0.22],
    [1.8, -13.9, 1.85, 1.35, 1.5, 0.5, -0.3],
    [7.6, -13.4, 1.6, 1.15, 1.35, 1.7, -0.25],
    // North-East mountain stream headwater cascade rocks
    [13.4, -11.2, 1.45, 1.05, 1.25, 0.9, -0.22],
    [14.2, -9.8, 1.15, 0.82, 1.05, 2.2, -0.18],
    [16.8, -11.4, 1.55, 1.22, 1.35, 1.4, -0.25],
    [17.5, -9.4, 1.25, 0.92, 1.15, 0.3, -0.2],
    [15.4, -12.4, 1.35, 0.88, 1.1, 1.8, -0.18],
    // West forest rocky ridge shoulders
    [-18.4, -10.2, 1.75, 1.35, 1.6, 1.1, -0.3],
    [-17.6, -6.8, 1.45, 1.05, 1.3, 2.4, -0.22],
    [-18.2, -2.8, 1.85, 1.4, 1.55, 0.7, -0.3],
    [-15.8, -0.6, 1.25, 0.85, 1.1, 1.9, -0.18],
    [-18.0, 2.4, 1.65, 1.2, 1.45, 2.8, -0.28],
    [-17.6, 6.2, 1.4, 0.98, 1.25, 0.6, -0.22],
    // Natural stone embrace cradling the West/North-West side of Sunken Campfire Lounge
    [-18.6, 10.6, 1.55, 1.15, 1.35, 1.2, -0.24],
    [-19.2, 12.8, 1.72, 1.32, 1.45, 2.1, -0.28],
    [-18.4, 14.8, 1.42, 0.96, 1.22, 0.5, -0.22],
    [-15.8, 16.3, 1.25, 0.78, 1.05, 1.8, -0.18],
    [-12.6, 15.9, 0.95, 0.62, 0.82, 2.5, -0.14],
    // South-West shoreline transition boulders (framing Cardio window view without obstructing!)
    [0.85, 9.6, 0.95, 0.56, 0.85, 0.7, -0.16],
    [1.35, 12.4, 1.12, 0.64, 0.92, 2.0, -0.18],
    [0.75, 14.8, 1.28, 0.74, 1.08, 1.1, -0.22],
    [2.65, 16.2, 1.05, 0.58, 0.88, 2.7, -0.18],
    [-2.4, 15.6, 0.88, 0.52, 0.76, 1.4, -0.15],
    // East Mossy Rocky Outcrop boulders (low sculpted granite shelves at x ∈ [19.4, 20.6])
    [20.2, 3.8, 1.15, 0.78, 1.05, 0.9, -0.18],
    [20.3, 2.2, 0.95, 0.64, 0.88, 2.2, -0.16],
    [19.6, 0.85, 1.08, 0.72, 0.92, 1.5, -0.18],
    [18.8, 4.35, 0.86, 0.52, 0.78, 0.4, -0.15],
    // Submerged-edge / East cove bank accent rocks
    [12.3, 4.4, 0.74, 0.46, 0.65, 1.7, -0.14],
    [12.2, 0.6, 0.82, 0.52, 0.74, 0.5, -0.15],
    [12.1, -5.8, 0.95, 0.58, 0.85, 2.3, -0.18],
    [19.9, -5.2, 1.22, 0.82, 1.05, 1.1, -0.2],
    [19.8, 15.6, 1.08, 0.62, 0.92, 2.6, -0.18]
  ];

  boulderSpecs.forEach(([bx, bz, sx, sy, sz, ry, yOff], i) => {
    const rock = new THREE.Mesh(boulderGeos[i % boulderGeos.length], graniteRockMat);
    const gy = sampleTerrain(bx, bz).y;
    rock.position.set(bx, gy + sy * 0.42 + yOff, bz);
    rock.scale.set(sx, sy, sz);
    rock.rotation.set(0, ry, 0);
    rock.castShadow = true;
    rock.receiveShadow = true;
    forestGroup.add(rock);
  });

  root.add(forestGroup);

  // =========================================================================
  // 7. GROUND-LEVEL BOTANICAL RICHNESS (InstancedMesh)
  //    Arched Forest Ferns, Lakeside Cattails/Reeds, Pampas Grass, Wildflowers
  // =========================================================================
  const floraGroup = new THREE.Group();
  floraGroup.name = 'AlpineBotanicalGroundcover';
  const rFlora = seededRandom(9707);

  // A) Arched Forest Ferns (~175 fronds clustered into 25 lush rosettes)
  const fernGeo = createArchedFernFrondGeometry();
  const fernMat = new THREE.MeshStandardMaterial({
    color: '#467042',
    roughness: 0.74,
    metalness: 0.02,
    side: THREE.DoubleSide
  });
  const fernCenters: [number, number][] = [
    [-12.6, -9.8], [-15.2, -10.2], [-9.4, -10.4], [-4.2, -10.2], [2.4, -10.4], [8.8, -10.2],
    [-13.2, -5.4], [-13.6, -1.2], [-13.4, 3.8], [-13.0, 7.6],
    [-17.4, 9.2], [-17.8, 14.6], [-11.8, 15.2], [-9.4, 15.8], [-3.4, 14.2], [-2.2, 10.6],
    [0.4, 11.4], [0.2, 14.4], [12.1, 3.9], [12.2, 1.1],
    [19.2, 3.5], [19.4, 1.6], [19.8, 2.9], [13.2, -9.8], [17.4, -9.8]
  ];
  const frondsPerCluster = 7;
  const totalFerns = fernCenters.length * frondsPerCluster;
  const fernsInst = new THREE.InstancedMesh(fernGeo, fernMat, totalFerns);
  fernsInst.castShadow = true;
  fernsInst.receiveShadow = true;
  const fernCol = new THREE.Color();
  let fIdx = 0;
  for (const [fx, fz] of fernCenters) {
    const gy = sampleTerrain(fx, fz).y;
    const baseRot = rFlora() * Math.PI * 2;
    for (let k = 0; k < frondsPerCluster; k++) {
      const ang = baseRot + (k / frondsPerCluster) * Math.PI * 2 + (rFlora() - 0.5) * 0.35;
      const sc = 0.78 + rFlora() * 0.58;
      dummy.position.set(fx, gy - 0.02, fz);
      dummy.rotation.set(-0.12 + rFlora() * 0.16, ang, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      fernsInst.setMatrixAt(fIdx, dummy.matrix);
      const gTint = 0.78 + rFlora() * 0.36;
      fernCol.setRGB(gTint * 0.85, gTint, gTint * 0.78);
      fernsInst.setColorAt(fIdx, fernCol);
      fIdx++;
    }
  }
  fernsInst.instanceMatrix.needsUpdate = true;
  if (fernsInst.instanceColor) fernsInst.instanceColor.needsUpdate = true;
  floraGroup.add(fernsInst);

  // B) Lakeside Reeds & Cattails along pond banks, pier corners & stream cove
  const reedGeo = createCurvedBladeGeometry(1.18, 0.045, 0.16);
  const reedMat = new THREE.MeshStandardMaterial({
    color: '#4e6c45',
    roughness: 0.72,
    side: THREE.DoubleSide
  });
  const cattailHeadGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.21, 8);
  const cattailHeadMat = new THREE.MeshStandardMaterial({
    color: '#4c2f1d',
    roughness: 0.92
  });

  const reedClusters: [number, number][] = [
    [1.6, 9.2], [2.1, 10.6], [1.9, 13.4], [2.3, 15.6], [4.6, 16.3], [7.8, 16.4],
    [17.6, 16.1], [19.8, 14.2], [20.1, 9.8], [20.2, 6.2],
    [18.4, 4.1], [18.5, 0.9], [12.3, 4.8], [12.2, 0.2], [12.1, -3.4], [12.4, -7.2],
    [14.0, -9.2], [17.2, -8.8], [19.8, -3.4]
  ];
  const reedsPerCluster = 7;
  const totalReeds = reedClusters.length * reedsPerCluster;
  const reedsInst = new THREE.InstancedMesh(reedGeo, reedMat, totalReeds);
  const cattailPositions: [number, number, number, number][] = [];
  let rIdx = 0;
  const reedTint = new THREE.Color();

  for (const [rx, rz] of reedClusters) {
    for (let k = 0; k < reedsPerCluster; k++) {
      const px = rx + (rFlora() - 0.5) * 0.85;
      const pz = rz + (rFlora() - 0.5) * 0.85;
      const gy = Math.min(sampleTerrain(px, pz).y, WATER_Y - 0.06);
      const hScale = 0.72 + rFlora() * 0.55;
      const rotY = rFlora() * Math.PI * 2;
      dummy.position.set(px, gy, pz);
      dummy.rotation.set((rFlora() - 0.5) * 0.14, rotY, (rFlora() - 0.5) * 0.14);
      dummy.scale.set(1, hScale, 1);
      dummy.updateMatrix();
      reedsInst.setMatrixAt(rIdx, dummy.matrix);
      const v = 0.82 + rFlora() * 0.34;
      reedTint.setRGB(v * 0.88, v, v * 0.82);
      reedsInst.setColorAt(rIdx, reedTint);
      rIdx++;

      // 2 cattail velvet heads per reed cluster
      if (k < 2) {
        cattailPositions.push([
          px + Math.sin(rotY) * 0.11 * hScale,
          gy + 0.94 * hScale,
          pz + Math.cos(rotY) * 0.11 * hScale,
          rotY
        ]);
      }
    }
  }
  reedsInst.instanceMatrix.needsUpdate = true;
  if (reedsInst.instanceColor) reedsInst.instanceColor.needsUpdate = true;
  floraGroup.add(reedsInst);

  const cattailsInst = new THREE.InstancedMesh(cattailHeadGeo, cattailHeadMat, cattailPositions.length);
  cattailPositions.forEach(([cx, cy, cz, cry], i) => {
    dummy.position.set(cx, cy, cz);
    dummy.rotation.set(0.12, cry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    cattailsInst.setMatrixAt(i, dummy.matrix);
  });
  cattailsInst.instanceMatrix.needsUpdate = true;
  floraGroup.add(cattailsInst);

  // C) Ornamental Alpine Pampas / Meadow Grass Tufts (~140 blades in golden-sage & silver-wheat tones)
  const pampasGeo = createCurvedBladeGeometry(0.76, 0.036, 0.24);
  const pampasMat = new THREE.MeshStandardMaterial({
    color: '#b8ad86',
    roughness: 0.78,
    side: THREE.DoubleSide
  });
  const pampasCenters: [number, number][] = [
    [-9.6, 9.8], [-3.6, 9.6], [-9.8, 14.6], [-3.4, 15.2], [-1.2, 13.4], [-0.4, 16.0],
    [-11.8, 9.4], [-17.4, 11.2], [-16.6, 15.8], [-13.6, 16.2],
    [-13.4, 6.2], [-13.8, 1.2], [-13.5, -3.8], [-12.6, -8.8],
    [-6.2, -9.8], [0.8, -9.6], [7.2, -9.8], [19.5, 2.1], [20.1, 3.2], [19.2, 1.2]
  ];
  const bladesPerTuft = 7;
  const pampasInst = new THREE.InstancedMesh(pampasGeo, pampasMat, pampasCenters.length * bladesPerTuft);
  const pTint = new THREE.Color();
  let pIdx = 0;
  for (const [px, pz] of pampasCenters) {
    const gy = sampleTerrain(px, pz).y;
    for (let k = 0; k < bladesPerTuft; k++) {
      const ang = (k / bladesPerTuft) * Math.PI * 2 + rFlora() * 0.5;
      const sc = 0.68 + rFlora() * 0.58;
      dummy.position.set(px + (rFlora() - 0.5) * 0.14, gy - 0.02, pz + (rFlora() - 0.5) * 0.14);
      dummy.rotation.set(0.16, ang, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      pampasInst.setMatrixAt(pIdx, dummy.matrix);
      const t = rFlora();
      pTint.setRGB(lerp(0.68, 1.0, t), lerp(0.76, 0.96, t), lerp(0.54, 0.78, t));
      pampasInst.setColorAt(pIdx, pTint);
      pIdx++;
    }
  }
  pampasInst.instanceMatrix.needsUpdate = true;
  if (pampasInst.instanceColor) pampasInst.instanceColor.needsUpdate = true;
  floraGroup.add(pampasInst);

  // D) Subtle Alpine Wildflower Accents (~80 tiny heather, edelweiss-cream & golden buttercup blossoms)
  const flowerGeo = new THREE.DodecahedronGeometry(0.042, 0);
  const flowerMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.65
  });
  const flowerPalette = [
    new THREE.Color('#f4f1e4'), // alpine edelweiss cream
    new THREE.Color('#b69cd8'), // soft mountain heather lavender
    new THREE.Color('#f0cf6c'), // delicate alpine buttercup
    new THREE.Color('#d8e6c8')  // pale meadow clover
  ];
  const flowerCount = 80;
  const flowersInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  let flIdx = 0;
  let flTries = 0;
  while (flIdx < flowerCount && flTries < 500) {
    flTries++;
    const x = lerp(-18.8, 19.8, rFlora());
    const z = lerp(-13.8, 16.2, rFlora());
    // Skip inside gym, lake water, main walkway & campfire basin
    if (Math.abs(x) < 11.7 && Math.abs(z) < 8.7) continue;
    if (x > -8.6 && x < -4.4 && z > 8.3) continue;
    if (Math.hypot(x - CAMPFIRE_X, z - CAMPFIRE_Z) < 4.0) continue;
    const s = sampleTerrain(x, z);
    if (s.lakeDepth > 0.12 || s.y < -0.16) continue;

    dummy.position.set(x, s.y + 0.08 + rFlora() * 0.09, z);
    dummy.rotation.set(rFlora() * 3, rFlora() * 3, rFlora() * 3);
    const sc = 0.65 + rFlora() * 0.72;
    dummy.scale.set(sc, sc * 0.75, sc);
    dummy.updateMatrix();
    flowersInst.setMatrixAt(flIdx, dummy.matrix);
    flowersInst.setColorAt(flIdx, flowerPalette[Math.floor(rFlora() * flowerPalette.length)]);
    flIdx++;
  }
  flowersInst.count = flIdx;
  flowersInst.instanceMatrix.needsUpdate = true;
  if (flowersInst.instanceColor) flowersInst.instanceColor.needsUpdate = true;
  floraGroup.add(flowersInst);

  root.add(floraGroup);

  // =========================================================================
  // 8. ATMOSPHERIC FLOATING FIREFLIES / SUNLIT FOREST MOTES (95 InstancedMesh)
  // =========================================================================
  interface FireflyState {
    cx: number;
    cy: number;
    cz: number;
    rx: number;
    ry: number;
    rz: number;
    fx: number;
    fy: number;
    fz: number;
    px: number;
    py: number;
    pz: number;
    pulseSpeed: number;
    pulsePhase: number;
    baseScale: number;
  }

  const FIREFLY_COUNT = 95;
  const fireflyGeo = new THREE.SphereGeometry(0.036, 7, 6);
  const fireflyMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  const firefliesInst = new THREE.InstancedMesh(fireflyGeo, fireflyMat, FIREFLY_COUNT);
  firefliesInst.renderOrder = 8;

  const rFly = seededRandom(9909);
  const fireflies: FireflyState[] = [];
  const initFlyColor = new THREE.Color(1.9, 2.3, 0.65);

  for (let i = 0; i < FIREFLY_COUNT; i++) {
    // Distribute 95 fireflies across 4 scenic zones: alpine lake & reeds, pier, campfire meadow, pine edge
    const zoneRoll = rFly();
    let cx: number;
    let cz: number;
    let cy: number;
    if (zoneRoll < 0.42) {
      // Hovering over the reflective South-East alpine lake, reeds & cedar pier
      cx = lerp(2.2, 19.6, rFly());
      cz = lerp(8.8, 16.0, rFly());
      cy = 0.25 + rFly() * 1.95;
    } else if (zoneRoll < 0.64) {
      // Drifting along East stream cove & stepping stones
      cx = lerp(12.2, 19.8, rFly());
      cz = lerp(-9.5, 8.6, rFly());
      cy = 0.25 + rFly() * 1.85;
    } else if (zoneRoll < 0.82) {
      // Warm meadow & campfire perimeter
      cx = lerp(-18.2, -3.5, rFly());
      cz = lerp(8.8, 16.2, rFly());
      cy = 0.45 + rFly() * 2.15;
    } else {
      // Pine & birch woodland border along North & West
      const isNorth = rFly() > 0.45;
      cx = isNorth ? lerp(-18.5, 16.5, rFly()) : lerp(-19.5, -12.0, rFly());
      cz = isNorth ? lerp(-15.5, -9.2, rFly()) : lerp(-10.0, 8.2, rFly());
      cy = 0.85 + rFly() * 3.1;
    }

    fireflies.push({
      cx,
      cy,
      cz,
      rx: 0.45 + rFly() * 1.25,
      ry: 0.22 + rFly() * 0.65,
      rz: 0.45 + rFly() * 1.25,
      fx: 0.22 + rFly() * 0.36,
      fy: 0.30 + rFly() * 0.42,
      fz: 0.20 + rFly() * 0.34,
      px: rFly() * Math.PI * 2,
      py: rFly() * Math.PI * 2,
      pz: rFly() * Math.PI * 2,
      pulseSpeed: 1.15 + rFly() * 1.75,
      pulsePhase: rFly() * Math.PI * 2,
      baseScale: 0.62 + rFly() * 0.78
    });
    firefliesInst.setColorAt(i, initFlyColor);
  }
  if (firefliesInst.instanceColor) firefliesInst.instanceColor.needsUpdate = true;
  root.add(firefliesInst);

  // =========================================================================
  // 9. ACCURATE OUTDOOR WALKABLE COLLIDERS
  //    Leaves Arrival Path, Sunken Campfire Lounge, Cedar Meditation Pier,
  //    Stepping-Stone Crossing, Rocky Outcrop & Forest Perimeter Trail WALKABLE!
  // =========================================================================
  colliders.push(
    // Deep Alpine Lake West of Cedar Pier (in front of Cardio deck)
    { minX: 1.35, maxX: 9.05, minZ: 8.65, maxZ: 17.2 },
    // Deep Alpine Lake South of Cedar Pier
    { minX: 9.05, maxX: 21.2, minZ: 12.95, maxZ: 17.2 },
    // Deep Alpine Lake East of Cedar Pier
    { minX: 16.55, maxX: 21.2, minZ: 8.65, maxZ: 12.95 },
    // East Stream South of Stepping-Stone Crossing (keeps East terrace walkable)
    { minX: 11.9, maxX: 21.2, minZ: 3.35, maxZ: 8.65 },
    // East Stream North of Stepping-Stone Crossing (leaves z ∈ [1.65, 3.35] crossing walkable!)
    { minX: 12.1, maxX: 21.2, minZ: -8.6, maxZ: 1.65 },
    // Far outer rocky rim of East Outcrop Peninsula
    { minX: 19.65, maxX: 21.4, minZ: 1.65, maxZ: 3.35 },
    // North-East Stream Headwater & Cascade Boulders
    { minX: 12.4, maxX: 21.2, minZ: -17.2, maxZ: -8.6 },
    // North Cliff Ridge & Dense Spruce Forest (leaves z ∈ [-10.8, -8.3] forest trail walkable)
    { minX: -21.2, maxX: 12.4, minZ: -17.2, maxZ: -10.8 },
    // West Cliff Ridge & Dense Forest (leaves x ∈ [-14.2, -11.3] forest trail walkable)
    { minX: -21.2, maxX: -14.2, minZ: -10.8, maxZ: 8.6 },
    // Far South-West Rocky Berm behind Sunken Campfire Lounge
    { minX: -21.2, maxX: -18.3, minZ: 8.6, maxZ: 17.2 },
    // Monolithic Stone Campfire Bowl (so you walk cleanly around the fire!)
    { minX: CAMPFIRE_X - 1.05, maxX: CAMPFIRE_X + 1.05, minZ: CAMPFIRE_Z - 1.05, maxZ: CAMPFIRE_Z + 1.05 },
    // Pier Stone Lantern (Tōrō) & Low Tea Table
    { minX: 15.22, maxX: 16.08, minZ: 9.72, maxZ: 10.58 },
    { minX: 12.38, maxX: 13.42, minZ: 10.38, maxZ: 11.08 }
  );

  // =========================================================================
  // 10. MOOD CONFIGURATION ('midnight' | 'dusk' | 'morning') & LIVE ANIMATION
  // =========================================================================
  let currentMood: LightingMood = 'midnight';
  let fireIntensityMul = 1.0;
  let fireBaseLight = 18.0;
  let fireflyColorBase = new THREE.Color('#d8ff64');
  let fireflyHdrGain = 2.45;
  let fireflyScaleMul = 1.0;
  let rippleBaseOpacity = 0.28;

  const setMood = (mood: LightingMood) => {
    currentMood = mood;
    if (mood === 'midnight') {
      // Deep moonlit emerald-indigo sanctuary — glowing fireflies & vivid campfire/lantern reflections
      waterMat.color.set('#144352');
      waterMat.opacity = 0.82;
      waterMat.roughness = 0.28;
      waterShimmerMat.color.set('#96e2ff');
      waterShimmerMat.opacity = 0.14;
      cascadeMat.opacity = 0.28;
      rippleBaseOpacity = 0.30;

      pierLedMat.emissiveIntensity = 2.25;
      lanternGlowMat.emissiveIntensity = 2.65;
      bollardGlowMat.emissiveIntensity = 2.15;
      emberCoalMat.emissiveIntensity = 2.45;

      lanternLight.color.set('#ffba66');
      lanternLight.intensity = 10.5;
      arrivalLight.color.set('#ffc980');
      arrivalLight.intensity = 5.6;

      fireBaseLight = 19.5;
      fireIntensityMul = 1.05;
      fireflyColorBase.set('#d8ff64');
      fireflyHdrGain = 2.55;
      fireflyScaleMul = 1.05;
      fireflyMat.opacity = 0.94;
    } else if (mood === 'dusk') {
      // Golden sunset alpine lake reflections, glowing campfire & amber twilight fireflies
      waterMat.color.set('#1d4b5a');
      waterMat.opacity = 0.80;
      waterMat.roughness = 0.26;
      waterShimmerMat.color.set('#ffd294');
      waterShimmerMat.opacity = 0.18;
      cascadeMat.opacity = 0.34;
      rippleBaseOpacity = 0.32;

      pierLedMat.emissiveIntensity = 2.05;
      lanternGlowMat.emissiveIntensity = 2.40;
      bollardGlowMat.emissiveIntensity = 1.95;
      emberCoalMat.emissiveIntensity = 2.25;

      lanternLight.color.set('#ffb058');
      lanternLight.intensity = 9.2;
      arrivalLight.color.set('#ffbe74');
      arrivalLight.intensity = 4.6;

      fireBaseLight = 17.0;
      fireIntensityMul = 0.96;
      fireflyColorBase.set('#ffd45e');
      fireflyHdrGain = 2.15;
      fireflyScaleMul = 0.95;
      fireflyMat.opacity = 0.90;
    } else {
      // Crisp sunlit Nordic emerald-turquoise lake — campfire subtle, fireflies shift to sunlit forest motes
      waterMat.color.set('#1e707d');
      waterMat.opacity = 0.74;
      waterMat.roughness = 0.22;
      waterShimmerMat.color.set('#eefcff');
      waterShimmerMat.opacity = 0.22;
      cascadeMat.opacity = 0.42;
      rippleBaseOpacity = 0.22;

      pierLedMat.emissiveIntensity = 0.45;
      lanternGlowMat.emissiveIntensity = 0.65;
      bollardGlowMat.emissiveIntensity = 0.42;
      emberCoalMat.emissiveIntensity = 0.85;

      lanternLight.color.set('#ffe4bc');
      lanternLight.intensity = 1.4;
      arrivalLight.color.set('#fff0d6');
      arrivalLight.intensity = 0.6;

      fireBaseLight = 3.2;
      fireIntensityMul = 0.38;
      fireflyColorBase.set('#fff8dc');
      fireflyHdrGain = 0.82;
      fireflyScaleMul = 0.64;
      fireflyMat.opacity = 0.52;
    }
  };

  setMood('midnight');

  // Reusable scratch objects for zero-GC 60fps animation updates
  const animDummy = new THREE.Object3D();
  const animColor = new THREE.Color();

  const update = (dt: number, elapsed: number) => {
    const safeDt = Math.min(dt, 0.05);

    // 1. Dual-axis scrolling alpine lake & mountain stream ripples
    tex.waterRippleBump.offset.x = (tex.waterRippleBump.offset.x + safeDt * 0.032) % 1;
    tex.waterRippleBump.offset.y = (tex.waterRippleBump.offset.y + safeDt * 0.044) % 1;

    tex.waterShimmerMap.offset.x = (tex.waterShimmerMap.offset.x - safeDt * 0.024 + 1) % 1;
    tex.waterShimmerMap.offset.y = (tex.waterShimmerMap.offset.y + safeDt * 0.052) % 1;

    // 2. Expanding luminous shoreline & piling ripple shimmers
    for (let i = 0; i < rippleRings.length; i++) {
      const r = rippleRings[i];
      const cyc = (elapsed * r.speed + r.phase) % 1;
      const radius = lerp(r.minR, r.maxR, cyc);
      r.mesh.scale.set(radius, 1, radius);
      // Fade cleanly in then dissolve smoothly at outer edge
      const env = Math.sin(cyc * Math.PI) * (1 - cyc * 0.45);
      r.mat.opacity = env * rippleBaseOpacity;
    }

    // 3. Organically flickering multi-layer campfire flames, lava pulse & firelight
    const flicker =
      0.86 +
      0.11 * Math.sin(elapsed * 9.3) +
      0.08 * Math.sin(elapsed * 16.7 + 1.2) +
      0.05 * Math.cos(elapsed * 23.1);
    campfireLight.intensity = fireBaseLight * flicker;
    emberCoalMat.emissiveIntensity =
      (currentMood === 'morning' ? 0.78 : 2.3) * (0.9 + 0.14 * Math.sin(elapsed * 4.2));

    for (let i = 0; i < flameTongues.length; i++) {
      const f = flameTongues[i];
      const t = elapsed * f.speed + f.phase;
      const stretchY = (0.78 + 0.34 * Math.sin(t) + 0.16 * Math.sin(t * 2.13)) * fireIntensityMul;
      const pulseXZ = (0.88 + 0.18 * Math.cos(t * 1.37)) * (0.65 + 0.35 * fireIntensityMul);
      f.mesh.scale.set(f.baseScaleX * pulseXZ, Math.max(0.18, f.baseScaleY * stretchY), f.baseScaleZ * pulseXZ);
      f.mesh.position.x = f.baseX + Math.sin(t * 0.85) * 0.032;
      f.mesh.position.z = f.baseZ + Math.cos(t * 0.72) * 0.028;
      f.mesh.rotation.y = elapsed * (i % 2 === 0 ? 1.4 : -1.1) + f.phase;
      f.mesh.rotation.z = Math.sin(t * 0.9) * 0.14;
      f.mat.opacity = f.baseOpacity * (currentMood === 'morning' ? 0.45 : 0.85 + 0.15 * Math.sin(t * 1.6));
    }

    // 4. 26 Rising Glowing Spark Embers spiraling upward from the fire-bowl
    const sparkBright = currentMood === 'morning' ? 0.75 : 2.55;
    for (let i = 0; i < SPARK_COUNT; i++) {
      const sp = sparks[i];
      sp.age += safeDt;
      if (sp.age >= sp.life) {
        sp.age %= sp.life;
      }
      const u = sp.age / sp.life;
      const swirl = sp.angle + elapsed * sp.swirlSpeed;
      const rad = sp.baseRadius * (1 + u * 1.35);
      const px = Math.cos(swirl) * rad + sp.driftX * u * 1.4;
      const py = 0.34 + u * sp.riseSpeed * sp.life * (currentMood === 'morning' ? 0.55 : 1.0);
      const pz = Math.sin(swirl) * rad + sp.driftZ * u * 1.4;
      const sc = sp.scale * Math.sin(u * Math.PI) * (currentMood === 'morning' ? 0.55 : 1.0);

      animDummy.position.set(px, py, pz);
      animDummy.rotation.set(elapsed * 2.5 + i, elapsed * 1.8, 0);
      animDummy.scale.setScalar(Math.max(0.001, sc));
      animDummy.updateMatrix();
      sparksInst.setMatrixAt(i, animDummy.matrix);

      const heatFade = (1 - u * 0.75) * sparkBright;
      animColor.setRGB(heatFade * 1.15, heatFade * (0.68 - u * 0.32), heatFade * 0.14);
      sparksInst.setColorAt(i, animColor);
    }
    sparksInst.instanceMatrix.needsUpdate = true;
    if (sparksInst.instanceColor) sparksInst.instanceColor.needsUpdate = true;

    // 5. Gentle mountain breeze swaying through the alpine spruce & white birch groves
    for (let i = 0; i < swayTrees.length; i++) {
      const tr = swayTrees[i];
      const breeze = Math.sin(elapsed * tr.freq + tr.phase) + 0.38 * Math.sin(elapsed * tr.freq * 2.1 + tr.phase * 1.7);
      tr.group.rotation.z = tr.baseRotZ + breeze * tr.amp;
      tr.group.rotation.x = tr.baseRotX + Math.cos(elapsed * tr.freq * 0.8 + tr.phase) * tr.amp * 0.65;
    }

    // 6. 95 Floating Fireflies / Sunlit Forest Motes drifting along smooth 3D Lissajous paths
    for (let i = 0; i < FIREFLY_COUNT; i++) {
      const ff = fireflies[i];
      const px = ff.cx + Math.sin(elapsed * ff.fx + ff.px) * ff.rx;
      const py = ff.cy + Math.sin(elapsed * ff.fy + ff.py) * ff.ry;
      const pz = ff.cz + Math.cos(elapsed * ff.fz + ff.pz) * ff.rz;

      // Smooth organic individual firefly pulse (peaks into glowing bloom then dims gently)
      const rawPulse = 0.5 + 0.5 * Math.sin(elapsed * ff.pulseSpeed + ff.pulsePhase);
      const pulse = Math.pow(rawPulse, currentMood === 'morning' ? 1.2 : 2.1);
      const sc = ff.baseScale * fireflyScaleMul * (0.48 + 0.72 * pulse);

      animDummy.position.set(px, py, pz);
      animDummy.rotation.set(0, 0, 0);
      animDummy.scale.setScalar(sc);
      animDummy.updateMatrix();
      firefliesInst.setMatrixAt(i, animDummy.matrix);

      const gain = lerp(0.18, fireflyHdrGain, pulse);
      animColor.copy(fireflyColorBase).multiplyScalar(gain);
      firefliesInst.setColorAt(i, animColor);
    }
    firefliesInst.instanceMatrix.needsUpdate = true;
    if (firefliesInst.instanceColor) firefliesInst.instanceColor.needsUpdate = true;
  };

  // Run one initial tick so instanced matrices & firefly positions are populated immediately on frame 0
  update(0.016, 0.0);

  return {
    id: 'nature',
    label: '秘境自然',
    group: root,
    colliders,
    dioramaCamera: {
      position: [30.8, 21.6, 33.4],
      target: [-0.6, 1.2, 0.3]
    },
    setMood,
    update
  };
}
