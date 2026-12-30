import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { attachReflectorGuard, LAYER_NO_REFLECT } from '../../core/reflectorGuard';
import { mergeStaticMeshes } from '../../core/meshBatcher';
import type { ColliderBox, LightingMood } from '../../core/types';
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
// DETERMINISTIC PRNG, MATH & COHERENT 2D TRAVELING WIND FIELD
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

/**
 * Coherent 2D traveling multi-frequency wind gust wave shared identically
 * between CPU physics (trees, mist, smoke, sparks, drifting leaves)
 * and GPU vertex shaders (grass sea, reeds, ferns, pine boughs, birch/maple crowns).
 */
function sampleWindField(x: number, z: number, t: number): number {
  return (
    Math.sin(x * 0.22 + z * 0.16 - t * 1.85) * 0.65 +
    Math.sin(x * 0.48 - z * 0.31 - t * 2.9) * 0.35
  );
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

function makeClampedTex(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// GPU WIND-FIELD SHADER INJECTION (60 FPS ZERO-CPU-COST FOLIAGE SWAY)
// ============================================================================

interface WindShaderUniforms {
  uTime: { value: number };
  uWindStrength: { value: number };
}

type WindBendMode = 'height' | 'uvY' | 'canopy';

function attachWindShader(
  material: THREE.MeshStandardMaterial,
  sharedUniforms: WindShaderUniforms,
  opts: {
    key: string;
    mode: WindBendMode;
    amplitude: number;
    flutter: number;
    refHeight?: number;
  }
): void {
  const refH = opts.refHeight ?? 1.0;
  material.customProgramCacheKey = () => `aura_nature_wind_v3_${opts.key}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = sharedUniforms.uTime;
    shader.uniforms.uWindStrength = sharedUniforms.uWindStrength;
    shader.uniforms.uWindAmp = { value: opts.amplitude };
    shader.uniforms.uWindFlutter = { value: opts.flutter };
    shader.uniforms.uWindRefH = { value: refH };

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform float uWindTime;
      uniform float uWindStrength;
      uniform float uWindAmp;
      uniform float uWindFlutter;
      uniform float uWindRefH;

      vec3 computeAuraWindOffset(vec3 wp, vec3 localPos, vec2 localUv) {
        float gust = sin(wp.x * 0.22 + wp.z * 0.16 - uWindTime * 1.85) * 0.65
                   + sin(wp.x * 0.48 - wp.z * 0.31 - uWindTime * 2.90) * 0.35;
        float flutter = sin(wp.x * 2.3 + wp.z * 1.9 + wp.y * 1.7 - uWindTime * 5.4) * uWindFlutter;
        float bend = 0.0;
        ${
          opts.mode === 'height'
            ? 'float hFrac = clamp(localPos.y / uWindRefH, 0.0, 1.25); bend = hFrac * hFrac;'
            : opts.mode === 'uvY'
              ? 'float uFrac = clamp(localUv.y, 0.0, 1.0); bend = uFrac * uFrac;'
              : 'float tipFrac = clamp(localUv.y, 0.0, 1.0); float treeLift = clamp((wp.y - 1.2) * 0.085, 0.0, 1.35); bend = (tipFrac * tipFrac * 0.65 + treeLift * 0.55);'
        }
        float push = (gust + 0.28 + flutter) * uWindAmp * uWindStrength * bend;
        // Predominant alpine breeze flowing South-East (+0.82 X, +0.57 Z) with gentle cross-eddy
        float crossEddy = cos(wp.x * 0.31 - wp.z * 0.27 - uWindTime * 2.15) * 0.24 * push;
        return vec3(push * 0.82 - crossEddy * 0.57, -abs(push) * 0.14, push * 0.57 + crossEddy * 0.82);
      }
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      /* glsl */ `
      vec4 auraLocalPos = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        auraLocalPos = batchingMatrix * auraLocalPos;
      #endif
      #ifdef USE_INSTANCING
        auraLocalPos = instanceMatrix * auraLocalPos;
      #endif
      vec4 auraWorldPos = modelMatrix * auraLocalPos;
      vec2 auraUv = vec2(0.0, 0.0);
      #ifdef USE_MAP
        auraUv = vMapUv;
      #elif defined( USE_UV )
        auraUv = uv;
      #endif
      vec3 auraWindDisp = computeAuraWindOffset(auraWorldPos.xyz, position, auraUv);
      auraWorldPos.xyz += auraWindDisp;
      vec4 mvPosition = viewMatrix * auraWorldPos;
      gl_Position = projectionMatrix * mvPosition;
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      /* glsl */ `
      #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
        vec4 worldPosition = auraWorldPos;
      #endif
      `
    );
  };
}

// ============================================================================
// PROCEDURAL 512x512 BOTANICAL ALPHA-CUTOUT & PBR TEXTURE ATELIER
// ============================================================================

interface NatureTextures {
  // Alpha-cutout botanical foliage textures (512x512, transparent gaps!)
  pineBoughMap: THREE.CanvasTexture;
  birchSprigMap: THREE.CanvasTexture;
  mapleSprigMap: THREE.CanvasTexture;
  fernFrondMap: THREE.CanvasTexture;
  // Architectural bark textures (512x512)
  pineBarkMap: THREE.CanvasTexture;
  pineBarkBump: THREE.CanvasTexture;
  birchBarkMap: THREE.CanvasTexture;
  birchBarkBump: THREE.CanvasTexture;
  // Terrain, rock & timber textures
  mossMap: THREE.CanvasTexture;
  mossBump: THREE.CanvasTexture;
  slateMap: THREE.CanvasTexture;
  slateBump: THREE.CanvasTexture;
  cedarMap: THREE.CanvasTexture;
  cedarBump: THREE.CanvasTexture;
  flagstoneMap: THREE.CanvasTexture;
  flagstoneBump: THREE.CanvasTexture;
  linenMap: THREE.CanvasTexture;
  linenBump: THREE.CanvasTexture;
  // Water, caustics, waterfall & atmospheric FX textures
  waterRippleBump: THREE.CanvasTexture;
  causticMap: THREE.CanvasTexture;
  waterfallFoamMap: THREE.CanvasTexture;
  rippleRingAlpha: THREE.CanvasTexture;
  mistPuffAlpha: THREE.CanvasTexture;
  godRayAlpha: THREE.CanvasTexture;
}

function createNatureTextures(): NatureTextures {
  // -------------------------------------------------------------------------
  // TEXTURE A: Feathery Alpine Cedar / Pine Bough Spray (512x512 alpha-cutout)
  // Hundreds of fine individual tapered needles radiating along woody branchlets
  // with crisp transparent sky gaps between needles!
  // -------------------------------------------------------------------------
  const [pineC, pineCtx] = makeCanvas(512, 512);
  pineCtx.clearRect(0, 0, 512, 512);
  const rPine = seededRandom(3001);

  interface BranchSeg {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    width: number;
    needleLen: number;
    density: number;
  }

  const pineBranches: BranchSeg[] = [];
  // Central woody stem rising from bottom center (v=0) to apex tip (v=1 -> y=34)
  const stemPts: [number, number][] = [
    [256, 504],
    [254, 410],
    [258, 305],
    [255, 195],
    [257, 102],
    [256, 36]
  ];
  for (let i = 0; i < stemPts.length - 1; i++) {
    const [x0, y0] = stemPts[i];
    const [x1, y1] = stemPts[i + 1];
    const frac = i / (stemPts.length - 1);
    pineBranches.push({
      x0,
      y0,
      x1,
      y1,
      width: lerp(10.5, 2.8, frac),
      needleLen: lerp(38, 22, frac),
      density: 28
    });
  }

  // 14 pairs of sweeping feathery lateral pine/cedar branchlets
  const pairCount = 13;
  for (let p = 0; p < pairCount; p++) {
    const frac = p / (pairCount - 1); // 0 = base, 1 = tip
    const baseY = lerp(472, 68, frac);
    const baseX = 256 + Math.sin(frac * 5.2) * 3.5;
    // Broad graceful plume silhouette: wide at lower-mid, tapering delicately to tip
    const envelope = Math.sin(Math.pow(frac, 0.72) * Math.PI * 0.92 + 0.14);
    const branchLen = lerp(195, 42, Math.pow(frac, 1.05)) * (0.74 + envelope * 0.36);

    for (const side of [-1, 1]) {
      const sweepAng = side * lerp(0.92, 0.42, frac) + (rPine() - 0.5) * 0.14;
      const midX = baseX + Math.sin(sweepAng) * branchLen * 0.55;
      const midY = baseY - Math.cos(sweepAng) * branchLen * 0.46 + (rPine() - 0.5) * 6;
      const tipX = clamp(baseX + Math.sin(sweepAng * 0.86) * branchLen, 18, 494);
      const tipY = clamp(baseY - Math.cos(sweepAng * 0.82) * branchLen * 0.82, 16, 494);

      pineBranches.push({
        x0: baseX,
        y0: baseY,
        x1: midX,
        y1: midY,
        width: lerp(5.2, 1.8, frac),
        needleLen: lerp(42, 22, frac),
        density: Math.round(lerp(24, 12, frac))
      });
      pineBranches.push({
        x0: midX,
        y0: midY,
        x1: tipX,
        y1: tipY,
        width: lerp(3.1, 1.2, frac),
        needleLen: lerp(34, 17, frac),
        density: Math.round(lerp(22, 10, frac))
      });

      // Secondary wispy sub-twigs on wider lower/mid branches for realistic botanical plume gaps
      if (frac < 0.76 && branchLen > 105) {
        for (const subSide of [-1, 1]) {
          const subAng = sweepAng + subSide * (0.48 + rPine() * 0.22);
          const subLen = branchLen * (0.34 + rPine() * 0.14);
          const sx1 = clamp(midX + Math.sin(subAng) * subLen, 16, 496);
          const sy1 = clamp(midY - Math.cos(subAng) * subLen * 0.85, 16, 496);
          pineBranches.push({
            x0: midX,
            y0: midY,
            x1: sx1,
            y1: sy1,
            width: 1.8,
            needleLen: lerp(28, 17, frac),
            density: 15
          });
        }
      }
    }
  }

  // Pass 1: Dark woody skeleton branches
  pineCtx.lineCap = 'round';
  for (const b of pineBranches) {
    pineCtx.strokeStyle = '#3a281d';
    pineCtx.lineWidth = b.width;
    pineCtx.beginPath();
    pineCtx.moveTo(b.x0, b.y0);
    pineCtx.lineTo(b.x1, b.y1);
    pineCtx.stroke();
  }

  // Pass 2..4: Layered fine individual pine needles (bright luminance base for clean linear InstancedMesh tinting!)
  const needlePasses: { colors: string[]; widthMul: number; lenMul: number; countMul: number }[] = [
    { colors: ['#6f8c79', '#7d9b85', '#8aa891'], widthMul: 1.15, lenMul: 1.05, countMul: 0.55 },
    { colors: ['#9abaa0', '#aac9ad', '#bad8ba'], widthMul: 0.92, lenMul: 0.96, countMul: 0.72 },
    { colors: ['#c8e3c4', '#d8f0d0', '#e6f7dc'], widthMul: 0.72, lenMul: 0.82, countMul: 0.45 }
  ];
  // Neutral bright-sage painted values so InstancedMesh per-instance colors tint richly across deep spruce to sunlit moss!
  for (const pass of needlePasses) {
    for (const b of pineBranches) {
      const dx = b.x1 - b.x0;
      const dy = b.y1 - b.y0;
      const bAng = Math.atan2(dy, dx);
      const count = Math.max(4, Math.round(b.density * pass.countMul));
      for (let i = 0; i < count; i++) {
        const t = (i + rPine() * 0.85) / count;
        const ox = lerp(b.x0, b.x1, t);
        const oy = lerp(b.y0, b.y1, t);
        for (const side of [-1, 1]) {
          if (rPine() < 0.16) continue; // crisp organic air gaps
          const nAng = bAng + side * (0.48 + rPine() * 0.62);
          const nLen = b.needleLen * pass.lenMul * (0.68 + rPine() * 0.52) * lerp(1.0, 0.74, t * 0.5);
          const ex = ox + Math.cos(nAng) * nLen;
          const ey = oy + Math.sin(nAng) * nLen;
          const cx = ox + Math.cos(nAng - side * 0.14) * nLen * 0.52;
          const cy = oy + Math.sin(nAng - side * 0.14) * nLen * 0.52;

          pineCtx.strokeStyle = pass.colors[Math.floor(rPine() * pass.colors.length)];
          pineCtx.lineWidth = (1.6 + rPine() * 1.45) * pass.widthMul;
          pineCtx.beginPath();
          pineCtx.moveTo(ox, oy);
          pineCtx.quadraticCurveTo(cx, cy, ex, ey);
          pineCtx.stroke();
        }
      }
    }
  }

  // Pass 5: Re-stroke central woody spine highlight & tiny pine bud scales
  for (let i = 0; i < stemPts.length - 1; i++) {
    const [x0, y0] = stemPts[i];
    const [x1, y1] = stemPts[i + 1];
    pineCtx.strokeStyle = '#5a3d2a';
    pineCtx.lineWidth = lerp(6.0, 1.5, i / (stemPts.length - 1));
    pineCtx.beginPath();
    pineCtx.moveTo(x0, y0);
    pineCtx.lineTo(x1, y1);
    pineCtx.stroke();
  }
  const pineBoughMap = makeClampedTex(pineC, true);

  // -------------------------------------------------------------------------
  // TEXTURE B1: Delicate Serrated Nordic Birch Multi-Leaf Sprig (512x512 alpha)
  // -------------------------------------------------------------------------
  const [birchC, birchCtx] = makeCanvas(512, 512);
  birchCtx.clearRect(0, 0, 512, 512);
  const rBirch = seededRandom(3011);

  const drawBirchLeaf = (
    ctx2: CanvasRenderingContext2D,
    x: number,
    y: number,
    ang: number,
    len: number,
    wid: number,
    fillHex: string,
    veinHex: string
  ) => {
    ctx2.save();
    ctx2.translate(x, y);
    ctx2.rotate(ang);
    // Fine petiole stem
    ctx2.strokeStyle = '#4e3c2c';
    ctx2.lineWidth = 1.6;
    ctx2.beginPath();
    ctx2.moveTo(0, 0);
    ctx2.lineTo(0, -len * 0.14);
    ctx2.stroke();

    // Diamond-ovate serrated birch silhouette
    ctx2.fillStyle = fillHex;
    ctx2.beginPath();
    ctx2.moveTo(0, -len * 0.12);
    const teeth = 5;
    for (let s = 1; s <= teeth; s++) {
      const f = s / (teeth + 0.6);
      const env = Math.sin(Math.pow(f, 0.72) * Math.PI);
      const yPos = -len * (0.12 + f * 0.84);
      const xOut = wid * env;
      ctx2.lineTo(xOut * 0.88, yPos + len * 0.035);
      ctx2.lineTo(xOut * 1.06, yPos);
    }
    ctx2.lineTo(0, -len);
    for (let s = teeth; s >= 1; s--) {
      const f = s / (teeth + 0.6);
      const env = Math.sin(Math.pow(f, 0.72) * Math.PI);
      const yPos = -len * (0.12 + f * 0.84);
      const xOut = -wid * env;
      ctx2.lineTo(xOut * 1.06, yPos);
      ctx2.lineTo(xOut * 0.88, yPos + len * 0.035);
    }
    ctx2.closePath();
    ctx2.fill();

    // Delicate midrib & lateral leaf veins
    ctx2.strokeStyle = veinHex;
    ctx2.lineWidth = 1.1;
    ctx2.beginPath();
    ctx2.moveTo(0, -len * 0.14);
    ctx2.lineTo(0, -len * 0.92);
    for (let v = 1; v <= 3; v++) {
      const vy = -len * (0.26 + v * 0.17);
      const vw = wid * 0.56 * Math.sin((0.2 + v * 0.2) * Math.PI);
      ctx2.moveTo(0, vy);
      ctx2.lineTo(vw, vy - len * 0.09);
      ctx2.moveTo(0, vy);
      ctx2.lineTo(-vw, vy - len * 0.09);
    }
    ctx2.stroke();
    ctx2.restore();
  };

  // Forked slender twigs radiating from bottom center
  const birchTwigs: [number, number, number, number, number, number][] = [
    [256, 500, 254, 340, 256, 130],
    [255, 425, 185, 345, 118, 258],
    [255, 412, 330, 336, 400, 252],
    [256, 330, 178, 240, 108, 148],
    [256, 318, 338, 228, 408, 142],
    [256, 232, 204, 152, 162, 68],
    [256, 224, 314, 144, 358, 62],
    [186, 340, 146, 350, 92, 368],
    [328, 332, 372, 346, 428, 364]
  ];
  birchCtx.strokeStyle = '#4c3b2e';
  birchCtx.lineCap = 'round';
  birchTwigs.forEach(([x0, y0, cx, cy, x1, y1], idx) => {
    birchCtx.lineWidth = idx === 0 ? 5.2 : 2.6;
    birchCtx.beginPath();
    birchCtx.moveTo(x0, y0);
    birchCtx.quadraticCurveTo(cx, cy, x1, y1);
    birchCtx.stroke();
  });

  const birchLeafShades = [
    ['#98b282', '#769162'],
    ['#b3cc97', '#89a672'],
    ['#c9dfa9', '#9ab87c'],
    ['#d8eab7', '#aac688'],
    ['#e4f0c2', '#b8cf92']
  ];
  for (const [x0, y0, cx, cy, x1, y1] of birchTwigs) {
    const count = 9;
    for (let i = 1; i <= count; i++) {
      const t = i / count;
      const omt = 1 - t;
      const px = omt * omt * x0 + 2 * omt * t * cx + t * t * x1;
      const py = omt * omt * y0 + 2 * omt * t * cy + t * t * y1;
      const tx = 2 * omt * (cx - x0) + 2 * t * (x1 - cx);
      const ty = 2 * omt * (cy - y0) + 2 * t * (y1 - cy);
      const twigAng = Math.atan2(tx, -ty);
      for (const side of [-1, 1]) {
        if (i === count && side === 1) continue;
        const spread = i === count ? (rBirch() - 0.5) * 0.25 : side * (0.55 + rBirch() * 0.52);
        const [fill, vein] = birchLeafShades[Math.floor(rBirch() * birchLeafShades.length)];
        drawBirchLeaf(
          birchCtx,
          px + (rBirch() - 0.5) * 6,
          py + (rBirch() - 0.5) * 6,
          twigAng + spread,
          36 + rBirch() * 24,
          17 + rBirch() * 11,
          fill,
          vein
        );
      }
    }
  }
  const birchSprigMap = makeClampedTex(birchC, true);

  // -------------------------------------------------------------------------
  // TEXTURE B2: Palmate 5-Lobed Mountain Maple Leaf Cluster (512x512 alpha)
  // -------------------------------------------------------------------------
  const [mapleC, mapleCtx] = makeCanvas(512, 512);
  mapleCtx.clearRect(0, 0, 512, 512);
  const rMaple = seededRandom(3021);

  const drawMapleLeaf = (
    ctx2: CanvasRenderingContext2D,
    x: number,
    y: number,
    ang: number,
    radius: number,
    fillHex: string,
    veinHex: string
  ) => {
    ctx2.save();
    ctx2.translate(x, y);
    ctx2.rotate(ang);
    ctx2.strokeStyle = '#523224';
    ctx2.lineWidth = 1.8;
    ctx2.beginPath();
    ctx2.moveTo(0, 0);
    ctx2.lineTo(0, -radius * 0.22);
    ctx2.stroke();

    ctx2.translate(0, -radius * 0.22);
    // 5-lobed palmate star-maple leaf silhouette
    const lobes = [
      { a: -1.78, len: 0.52, w: 0.16 },
      { a: -0.92, len: 0.84, w: 0.21 },
      { a: 0.0, len: 1.0, w: 0.24 },
      { a: 0.92, len: 0.84, w: 0.21 },
      { a: 1.78, len: 0.52, w: 0.16 }
    ];
    ctx2.fillStyle = fillHex;
    ctx2.beginPath();
    ctx2.moveTo(0, 0);
    for (let i = 0; i < lobes.length; i++) {
      const lb = lobes[i];
      const lx = Math.sin(lb.a) * radius * lb.len;
      const ly = -Math.cos(lb.a) * radius * lb.len;
      const pxL = Math.sin(lb.a - lb.w) * radius * lb.len * 0.62;
      const pyL = -Math.cos(lb.a - lb.w) * radius * lb.len * 0.62;
      const pxR = Math.sin(lb.a + lb.w) * radius * lb.len * 0.62;
      const pyR = -Math.cos(lb.a + lb.w) * radius * lb.len * 0.62;
      ctx2.lineTo(pxL, pyL);
      ctx2.lineTo(lx, ly);
      ctx2.lineTo(pxR, pyR);
      if (i < lobes.length - 1) {
        const midA = (lb.a + lobes[i + 1].a) * 0.5;
        ctx2.lineTo(Math.sin(midA) * radius * 0.34, -Math.cos(midA) * radius * 0.34);
      }
    }
    ctx2.closePath();
    ctx2.fill();

    // Palmate radiating leaf veins
    ctx2.strokeStyle = veinHex;
    ctx2.lineWidth = 1.1;
    ctx2.beginPath();
    for (const lb of lobes) {
      ctx2.moveTo(0, 0);
      ctx2.lineTo(Math.sin(lb.a) * radius * lb.len * 0.82, -Math.cos(lb.a) * radius * lb.len * 0.82);
    }
    ctx2.stroke();
    ctx2.restore();
  };

  mapleCtx.strokeStyle = '#4a3126';
  mapleCtx.lineCap = 'round';
  birchTwigs.forEach(([x0, y0, cx, cy, x1, y1], idx) => {
    mapleCtx.lineWidth = idx === 0 ? 5.5 : 2.8;
    mapleCtx.beginPath();
    mapleCtx.moveTo(x0, y0);
    mapleCtx.quadraticCurveTo(cx, cy, x1, y1);
    mapleCtx.stroke();
  });

  const mapleShades = [
    ['#d9b88c', '#a88356'],
    ['#e6c796', '#b8925c'],
    ['#f0d8a8', '#c4a26a'],
    ['#cfa374', '#9a6e42'],
    ['#e0bc80', '#ad864c']
  ];
  for (const [x0, y0, cx, cy, x1, y1] of birchTwigs) {
    const count = 6;
    for (let i = 1; i <= count; i++) {
      const t = i / count;
      const omt = 1 - t;
      const px = omt * omt * x0 + 2 * omt * t * cx + t * t * x1;
      const py = omt * omt * y0 + 2 * omt * t * cy + t * t * y1;
      const tx = 2 * omt * (cx - x0) + 2 * t * (x1 - cx);
      const ty = 2 * omt * (cy - y0) + 2 * t * (y1 - cy);
      const twigAng = Math.atan2(tx, -ty);
      for (const side of [-1, 1]) {
        if (i === count && side === 1) continue;
        const spread = i === count ? (rMaple() - 0.5) * 0.3 : side * (0.62 + rMaple() * 0.45);
        const [fill, vein] = mapleShades[Math.floor(rMaple() * mapleShades.length)];
        drawMapleLeaf(
          mapleCtx,
          px + (rMaple() - 0.5) * 8,
          py + (rMaple() - 0.5) * 8,
          twigAng + spread,
          36 + rMaple() * 20,
          fill,
          vein
        );
      }
    }
  }
  const mapleSprigMap = makeClampedTex(mapleC, true);

  // -------------------------------------------------------------------------
  // TEXTURE C: Authentic Pinnate Forest Fern Frond (512x512 alpha-cutout)
  // Curved central rachis + 23 pairs of tapered serrated pinnae leaflets!
  // -------------------------------------------------------------------------
  const [fernC, fernCtx] = makeCanvas(512, 512);
  fernCtx.clearRect(0, 0, 512, 512);
  const rFern = seededRandom(3031);

  // Central tapered rachis
  for (let y = 504; y >= 18; y -= 2) {
    const f = (504 - y) / (504 - 18);
    const rx = 256 + Math.sin(f * Math.PI * 1.1) * 4;
    const w = lerp(7.5, 1.4, f);
    fernCtx.fillStyle = f < 0.25 ? '#4c5e35' : '#6f974f';
    fernCtx.fillRect(rx - w * 0.5, y, w, 3);
  }

  // 23 pairs of tapered serrated pinnae leaflets with transparent gaps
  const pinnaePairs = 23;
  for (let p = 0; p < pinnaePairs; p++) {
    const f = p / (pinnaePairs - 1); // 0 = base, 1 = apex
    const py = lerp(468, 28, f);
    const px = 256 + Math.sin(f * Math.PI * 1.1) * 4;
    // Classic wood-fern silhouette envelope
    const env = Math.sin(Math.pow(f, 0.72) * Math.PI * 0.94 + 0.14);
    const pinnaLen = lerp(65, 224, env) * lerp(1.0, 0.14, Math.pow(f, 2.2));
    const pinnaW = lerp(17, 6, f);

    for (const side of [-1, 1]) {
      const ang = side * lerp(1.32, 0.62, f) + (rFern() - 0.5) * 0.04;
      const dx = Math.sin(ang);
      const dy = -Math.cos(ang);
      const nx = -dy * side;
      const ny = dx * side;

      const subLobes = Math.max(4, Math.round(pinnaLen / 16));
      fernCtx.fillStyle = p % 2 === 0 ? '#5c8c46' : '#4e7d3c';
      fernCtx.beginPath();
      fernCtx.moveTo(px, py);
      // Forward serrated edge
      for (let s = 1; s <= subLobes; s++) {
        const sf = s / (subLobes + 0.5);
        const wHere = pinnaW * (1 - sf * 0.84) * (0.65 + 0.35 * Math.sin(sf * Math.PI));
        const bx = px + dx * pinnaLen * sf;
        const by = py + dy * pinnaLen * sf;
        fernCtx.lineTo(bx + nx * wHere * 0.42, by + ny * wHere * 0.42);
        fernCtx.lineTo(bx + nx * wHere, by + ny * wHere);
      }
      // Pointed pinna tip
      fernCtx.lineTo(px + dx * pinnaLen, py + dy * pinnaLen);
      // Back serrated edge
      for (let s = subLobes; s >= 1; s--) {
        const sf = s / (subLobes + 0.5);
        const wHere = pinnaW * (1 - sf * 0.84) * (0.65 + 0.35 * Math.sin(sf * Math.PI));
        const bx = px + dx * pinnaLen * sf;
        const by = py + dy * pinnaLen * sf;
        fernCtx.lineTo(bx - nx * wHere * 0.82, by - ny * wHere * 0.82);
        fernCtx.lineTo(bx - nx * wHere * 0.34, by - ny * wHere * 0.34);
      }
      fernCtx.closePath();
      fernCtx.fill();

      // Sunlit pinna center midvein
      fernCtx.strokeStyle = '#84b362';
      fernCtx.lineWidth = lerp(1.9, 0.8, f);
      fernCtx.beginPath();
      fernCtx.moveTo(px, py);
      fernCtx.lineTo(px + dx * pinnaLen * 0.92, py + dy * pinnaLen * 0.92);
      fernCtx.stroke();
    }
  }
  const fernFrondMap = makeClampedTex(fernC, true);

  // -------------------------------------------------------------------------
  // TEXTURE D1: Deeply Furrowed Redwood / Alpine Pine Bark (512x512 map+bump)
  // -------------------------------------------------------------------------
  const [pbC, pbCtx] = makeCanvas(512, 512);
  const [pbBC, pbBCtx] = makeCanvas(512, 512);
  const rPB = seededRandom(4505);
  pbCtx.fillStyle = '#36241b';
  pbCtx.fillRect(0, 0, 512, 512);
  pbBCtx.fillStyle = '#707070';
  pbBCtx.fillRect(0, 0, 512, 512);

  // Deep vertical anastomosing bark ridges & cinnamon fissures
  for (let x = 0; x < 512; x += 4) {
    const ridge = Math.sin(x * 0.12) * 16 + Math.sin(x * 0.31) * 9 + (rPB() - 0.5) * 12;
    const r = clamp(62 + ridge, 22, 108);
    const g = clamp(42 + ridge * 0.72, 16, 76);
    const b = clamp(32 + ridge * 0.54, 12, 58);
    pbCtx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    pbCtx.fillRect(x, 0, 4, 512);
    const bv = clamp(128 + ridge * 3.0, 20, 240);
    pbBCtx.fillStyle = `rgb(${bv | 0},${bv | 0},${bv | 0})`;
    pbBCtx.fillRect(x, 0, 4, 512);
  }
  for (let i = 0; i < 680; i++) {
    const x = rPB() * 512;
    const y = rPB() * 512;
    const w = 3 + rPB() * 9;
    const h = 24 + rPB() * 72;
    const isCrack = rPB() < 0.48;
    if (isCrack) {
      pbCtx.fillStyle = 'rgba(18, 10, 6, 0.62)';
      pbBCtx.fillStyle = '#181818';
    } else if (rPB() < 0.7) {
      pbCtx.fillStyle = 'rgba(96, 62, 42, 0.38)';
      pbBCtx.fillStyle = '#d4d4d4';
    } else {
      // subtle alpine silver-lichen moss streak on aged bark
      pbCtx.fillStyle = 'rgba(72, 92, 66, 0.22)';
      pbBCtx.fillStyle = '#a0a0a0';
    }
    pbCtx.fillRect(x, y, w, h);
    pbBCtx.fillRect(x, y, w, h);
  }
  const pineBarkMap = makeRepeatTex(pbC, 2, 4, true);
  const pineBarkBump = makeRepeatTex(pbBC, 2, 4, false);

  // -------------------------------------------------------------------------
  // TEXTURE D2: Crisp White Nordic Birch Bark with Charcoal Lenticels (512x512)
  // -------------------------------------------------------------------------
  const [bbC, bbCtx] = makeCanvas(512, 512);
  const [bbBC, bbBCtx] = makeCanvas(512, 512);
  const rBB = seededRandom(4606);
  bbCtx.fillStyle = '#ebe6dc';
  bbCtx.fillRect(0, 0, 512, 512);
  bbBCtx.fillStyle = '#989898';
  bbBCtx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 3) {
    const tint = (rBB() - 0.5) * 18;
    bbCtx.fillStyle = `rgb(${(234 + tint) | 0},${(228 + tint) | 0},${(217 + tint) | 0})`;
    bbCtx.fillRect(0, y, 512, 3);
  }
  // Horizontal charcoal lenticels & diamond bark scars
  for (let i = 0; i < 340; i++) {
    const x = rBB() * 512;
    const y = rBB() * 512;
    const len = 10 + rBB() * 68;
    const thick = 1.4 + rBB() * 3.2;
    const dark = 20 + Math.floor(rBB() * 34);
    bbCtx.fillStyle = `rgba(${dark},${dark - 1},${dark - 3},0.88)`;
    bbCtx.fillRect(x, y, len, thick);
    bbBCtx.fillStyle = '#2d2d2d';
    bbBCtx.fillRect(x, y, len, thick + 1);
  }
  // Warm amber papery peel strips & triangular branch knots
  for (let i = 0; i < 28; i++) {
    const x = rBB() * 470;
    const y = rBB() * 480;
    const w = 18 + rBB() * 44;
    const h = 7 + rBB() * 14;
    bbCtx.fillStyle = 'rgba(172, 128, 84, 0.36)';
    bbCtx.fillRect(x, y, w, h);
    bbCtx.fillStyle = 'rgba(26, 22, 20, 0.8)';
    bbCtx.beginPath();
    bbCtx.moveTo(x + w * 0.2, y + h * 0.5);
    bbCtx.lineTo(x + w * 0.5, y + h * 0.12);
    bbCtx.lineTo(x + w * 0.8, y + h * 0.5);
    bbCtx.lineTo(x + w * 0.5, y + h * 0.82);
    bbCtx.closePath();
    bbCtx.fill();
  }
  const birchBarkMap = makeRepeatTex(bbC, 1, 3, true);
  const birchBarkBump = makeRepeatTex(bbBC, 1, 3, false);

  // -------------------------------------------------------------------------
  // TEXTURE E: Lush Organic Forest Moss & Pine-Needle Floor (512x512)
  // -------------------------------------------------------------------------
  const [mossC, mossCtx] = makeCanvas(512, 512);
  const [mossBC, mossBCtx] = makeCanvas(512, 512);
  const rMoss = seededRandom(4101);
  mossCtx.fillStyle = '#475e3c';
  mossCtx.fillRect(0, 0, 512, 512);
  mossBCtx.fillStyle = '#808080';
  mossBCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 680; i++) {
    const x = rMoss() * 512;
    const y = rMoss() * 512;
    const rad = 10 + rMoss() * 34;
    const roll = rMoss();
    let col: string;
    if (roll < 0.34) col = 'rgba(46, 78, 42, 0.26)';
    else if (roll < 0.68) col = 'rgba(84, 114, 58, 0.22)';
    else if (roll < 0.88) col = 'rgba(58, 46, 34, 0.24)';
    else col = 'rgba(104, 112, 98, 0.16)';
    const bv = roll < 0.68 ? 154 : 92;
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        const px = x + ox;
        const py = y + oy;
        if (px < -rad || px > 512 + rad || py < -rad || py > 512 + rad) continue;
        mossCtx.fillStyle = col;
        mossCtx.beginPath();
        mossCtx.arc(px, py, rad, 0, Math.PI * 2);
        mossCtx.fill();
        mossBCtx.fillStyle = `rgba(${bv},${bv},${bv},0.2)`;
        mossBCtx.beginPath();
        mossBCtx.arc(px, py, rad * 0.82, 0, Math.PI * 2);
        mossBCtx.fill();
      }
    }
  }
  for (let i = 0; i < 11000; i++) {
    const x = rMoss() * 512;
    const y = rMoss() * 512;
    const roll = rMoss();
    if (roll > 0.94) {
      const g = 132 + Math.floor(rMoss() * 54);
      mossCtx.fillStyle = `rgb(${g},${g + 2},${g - 2})`;
      mossCtx.fillRect(x, y, 2, 2);
      mossBCtx.fillStyle = '#dcdcdc';
      mossBCtx.fillRect(x, y, 2, 2);
    } else if (roll > 0.76) {
      const ang = rMoss() * Math.PI * 2;
      mossCtx.strokeStyle = 'rgba(108, 76, 46, 0.5)';
      mossCtx.lineWidth = 1;
      mossCtx.beginPath();
      mossCtx.moveTo(x, y);
      mossCtx.lineTo(x + Math.cos(ang) * 6, y + Math.sin(ang) * 6);
      mossCtx.stroke();
    } else {
      const g = 68 + Math.floor(rMoss() * 62);
      mossCtx.fillStyle = `rgba(${(g * 0.72) | 0},${g},${(g * 0.54) | 0},0.52)`;
      mossCtx.fillRect(x, y, 2, 2);
      const b = 90 + Math.floor(rMoss() * 82);
      mossBCtx.fillStyle = `rgb(${b},${b},${b})`;
      mossBCtx.fillRect(x, y, 2, 2);
    }
  }
  const mossMap = makeRepeatTex(mossC, 1, 1, true);
  const mossBump = makeRepeatTex(mossBC, 1, 1, false);

  // -------------------------------------------------------------------------
  // TEXTURE F: Stratified Alpine Basalt & Granite Slate (512x512 map+bump)
  // -------------------------------------------------------------------------
  const [slateC, slateCtx] = makeCanvas(512, 512);
  const [slateBC, slateBCtx] = makeCanvas(512, 512);
  const rSlate = seededRandom(4202);
  slateCtx.fillStyle = '#2b3138';
  slateCtx.fillRect(0, 0, 512, 512);
  slateBCtx.fillStyle = '#808080';
  slateBCtx.fillRect(0, 0, 512, 512);

  for (let row = 0; row < 52; row++) {
    const y0 = row * (512 / 52);
    const bandH = 6 + rSlate() * 14;
    const base = 32 + Math.floor(rSlate() * 34);
    slateCtx.fillStyle = `rgba(${base},${base + 4},${base + 10},0.82)`;
    slateCtx.fillRect(0, y0, 512, bandH);
    const bVal = 84 + Math.floor(rSlate() * 88);
    slateBCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    slateBCtx.fillRect(0, y0, 512, bandH);

    slateCtx.strokeStyle = 'rgba(8, 10, 14, 0.78)';
    slateCtx.lineWidth = 1.5 + rSlate() * 1.4;
    slateCtx.beginPath();
    slateCtx.moveTo(0, y0);
    for (let x = 0; x <= 512; x += 32) {
      slateCtx.lineTo(x, y0 + Math.sin(x * 0.025 + row * 1.9) * 3.2);
    }
    slateCtx.stroke();

    slateBCtx.strokeStyle = '#1e1e1e';
    slateBCtx.lineWidth = 2.4;
    slateBCtx.beginPath();
    slateBCtx.moveTo(0, y0);
    for (let x = 0; x <= 512; x += 32) {
      slateBCtx.lineTo(x, y0 + Math.sin(x * 0.025 + row * 1.9) * 3.2);
    }
    slateBCtx.stroke();
  }
  for (let i = 0; i < 4800; i++) {
    const x = rSlate() * 512;
    const y = rSlate() * 512;
    const v = 26 + Math.floor(rSlate() * 54);
    slateCtx.fillStyle = `rgba(${v},${v + 3},${v + 8},0.24)`;
    slateCtx.fillRect(x, y, 3 + rSlate() * 9, 1.5);
  }
  const slateMap = makeRepeatTex(slateC, 4, 1, true);
  const slateBump = makeRepeatTex(slateBC, 4, 1, false);

  // -------------------------------------------------------------------------
  // TEXTURE G: Warm Oiled Western Red Cedar Timber (512x512)
  // -------------------------------------------------------------------------
  const [cedC, cedCtx] = makeCanvas(512, 512);
  const [cedBC, cedBCtx] = makeCanvas(512, 512);
  const rCed = seededRandom(4303);
  cedCtx.fillStyle = '#8b5835';
  cedCtx.fillRect(0, 0, 512, 512);
  cedBCtx.fillStyle = '#808080';
  cedBCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 2) {
    const wave = Math.sin(y * 0.055) * 16 + Math.sin(y * 0.19) * 6;
    const r = clamp(146 + wave + (rCed() - 0.5) * 14, 72, 206);
    const g = clamp(94 + wave * 0.68 + (rCed() - 0.5) * 10, 44, 150);
    const b = clamp(55 + wave * 0.45 + (rCed() - 0.5) * 8, 26, 98);
    cedCtx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    cedCtx.fillRect(0, y, 512, 2);
    const bv = clamp(128 + wave * 1.45, 70, 196);
    cedBCtx.fillStyle = `rgb(${bv | 0},${bv | 0},${bv | 0})`;
    cedBCtx.fillRect(0, y, 512, 2);
  }
  for (let i = 0; i < 650; i++) {
    const x = rCed() * 512;
    const y = rCed() * 512;
    cedCtx.fillStyle = `rgba(48, 24, 10, ${0.12 + rCed() * 0.16})`;
    cedCtx.fillRect(x, y, 18 + rCed() * 55, 1.4);
  }
  const cedarMap = makeRepeatTex(cedC, 1, 1, true);
  const cedarBump = makeRepeatTex(cedBC, 1, 1, false);

  // -------------------------------------------------------------------------
  // TEXTURE H: Cleaved Natural Dark Alpine Flagstone (512x512)
  // -------------------------------------------------------------------------
  const [flgC, flgCtx] = makeCanvas(512, 512);
  const [flgBC, flgBCtx] = makeCanvas(512, 512);
  const rFlg = seededRandom(4404);
  flgCtx.fillStyle = '#363c44';
  flgCtx.fillRect(0, 0, 512, 512);
  flgBCtx.fillStyle = '#808080';
  flgBCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 3200; i++) {
    const x = rFlg() * 512;
    const y = rFlg() * 512;
    const rad = 2 + rFlg() * 20;
    const v = 38 + Math.floor(rFlg() * 42);
    flgCtx.fillStyle = `rgba(${v},${v + 4},${v + 8},0.16)`;
    flgCtx.beginPath();
    flgCtx.arc(x, y, rad, 0, Math.PI * 2);
    flgCtx.fill();
    const bv = 92 + Math.floor(rFlg() * 76);
    flgBCtx.fillStyle = `rgba(${bv},${bv},${bv},0.22)`;
    flgBCtx.beginPath();
    flgBCtx.arc(x, y, rad, 0, Math.PI * 2);
    flgBCtx.fill();
  }
  for (let v = 0; v < 14; v++) {
    let px = rFlg() * 512;
    let py = rFlg() * 512;
    flgCtx.strokeStyle = 'rgba(155, 166, 178, 0.16)';
    flgCtx.lineWidth = 1.2;
    flgCtx.beginPath();
    flgCtx.moveTo(px, py);
    for (let s = 0; s < 8; s++) {
      px += (rFlg() - 0.5) * 64;
      py += (rFlg() - 0.5) * 64;
      flgCtx.lineTo(px, py);
    }
    flgCtx.stroke();
  }
  const flagstoneMap = makeRepeatTex(flgC, 1, 1, true);
  const flagstoneBump = makeRepeatTex(flgBC, 1, 1, false);

  // -------------------------------------------------------------------------
  // TEXTURE I: Woven Outdoor Linen (256x256)
  // -------------------------------------------------------------------------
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

  // -------------------------------------------------------------------------
  // TEXTURE J: Seamless Periodic Water Ripple Bump Map (512x512)
  // -------------------------------------------------------------------------
  const [wrC, wrCtx] = makeCanvas(512, 512);
  const wrImg = wrCtx.createImageData(512, 512);
  const wrData = wrImg.data;
  const twoPi = Math.PI * 2;
  for (let py = 0; py < 512; py++) {
    const v = (py / 512) * twoPi;
    for (let px = 0; px < 512; px++) {
      const u = (px / 512) * twoPi;
      const h =
        Math.sin(u * 2 + v * 1 + 0.3) * 0.28 +
        Math.sin(u * 3 - v * 2 + 1.4) * 0.24 +
        Math.cos(u * 5 + v * 4 - 0.8) * 0.17 +
        Math.sin(u * 7 - v * 6 + 2.1) * 0.13 +
        Math.cos(u * 11 + v * 9 + 0.5) * 0.09 +
        Math.sin(u * 16 - v * 14 + 1.9) * 0.05;
      const val = clamp(Math.round(128 + h * 118), 0, 255);
      const idx = (py * 512 + px) * 4;
      wrData[idx] = val;
      wrData[idx + 1] = val;
      wrData[idx + 2] = val;
      wrData[idx + 3] = 255;
    }
  }
  wrCtx.putImageData(wrImg, 0, 0);
  const waterRippleBump = makeRepeatTex(wrC, 3.8, 3.4, false);

  // -------------------------------------------------------------------------
  // TEXTURE K: Seamless Underwater Caustic Light-Web (512x512)
  // Interlocking bright turquoise-white caustic filaments over black!
  // -------------------------------------------------------------------------
  const [cauC, cauCtx] = makeCanvas(512, 512);
  const cauImg = cauCtx.createImageData(512, 512);
  const cauData = cauImg.data;
  for (let py = 0; py < 512; py++) {
    const v = (py / 512) * twoPi;
    for (let px = 0; px < 512; px++) {
      const u = (px / 512) * twoPi;
      // Sharp optical ridge interference creating natural cellular water caustics
      const a = Math.abs(Math.sin(u * 3 + v * 2 + Math.sin(v * 3 - u * 2) * 0.75));
      const b = Math.abs(Math.sin(u * 2 - v * 4 + Math.cos(u * 3 + v * 2) * 0.75));
      const c = Math.abs(Math.cos(u * 5 + v * 3 + Math.sin(u * 2 - v * 5) * 0.55));
      const ridge1 = Math.pow(1.0 - clamp(a, 0, 1), 4.5);
      const ridge2 = Math.pow(1.0 - clamp(b, 0, 1), 4.5);
      const ridge3 = Math.pow(1.0 - clamp(c, 0, 1), 5.0);
      const lum = clamp((ridge1 * 0.65 + ridge2 * 0.65 + ridge3 * 0.45), 0, 1);
      const idx = (py * 512 + px) * 4;
      cauData[idx] = Math.round(145 * lum);
      cauData[idx + 1] = Math.round(238 * lum);
      cauData[idx + 2] = Math.round(255 * lum);
      cauData[idx + 3] = 255;
    }
  }
  cauCtx.putImageData(cauImg, 0, 0);
  const causticMap = makeRepeatTex(cauC, 3.6, 3.2, true);

  // -------------------------------------------------------------------------
  // TEXTURE L: Cascading White-Foaming Waterfall Curtain (512x512 seamless Y)
  // -------------------------------------------------------------------------
  const [wfC, wfCtx] = makeCanvas(512, 512);
  wfCtx.clearRect(0, 0, 512, 512);
  const rWf = seededRandom(5252);

  // Base vertical translucent rushing turquoise-white water veil with soft edge taper
  const wfBgGrad = wfCtx.createLinearGradient(0, 0, 512, 0);
  wfBgGrad.addColorStop(0.0, 'rgba(200, 240, 250, 0.0)');
  wfBgGrad.addColorStop(0.14, 'rgba(180, 232, 246, 0.58)');
  wfBgGrad.addColorStop(0.5, 'rgba(220, 248, 255, 0.78)');
  wfBgGrad.addColorStop(0.86, 'rgba(180, 232, 246, 0.58)');
  wfBgGrad.addColorStop(1.0, 'rgba(200, 240, 250, 0.0)');
  wfCtx.fillStyle = wfBgGrad;
  wfCtx.fillRect(0, 0, 512, 512);

  // Vertical plunging aerated foam streaks wrapped cleanly across Y = 0..512
  for (let i = 0; i < 340; i++) {
    const x = 36 + rWf() * 440;
    const edgeFade = Math.sin(((x - 24) / 464) * Math.PI);
    const y = rWf() * 512;
    const h = 42 + rWf() * 145;
    const w = 2.5 + rWf() * 11;
    const alpha = (0.18 + rWf() * 0.44) * clamp(edgeFade, 0.1, 1);
    const isBrightFoam = rWf() > 0.35;
    const fill = isBrightFoam
      ? `rgba(244, 252, 255, ${alpha})`
      : `rgba(148, 218, 235, ${alpha * 0.85})`;
    wfCtx.fillStyle = fill;
    for (const oy of [-512, 0, 512]) {
      const py = y + oy;
      if (py + h < 0 || py > 512) continue;
      wfCtx.beginPath();
      wfCtx.ellipse(x, py + h * 0.5, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
      wfCtx.fill();
    }
  }
  const waterfallFoamMap = makeRepeatTex(wfC, 1, 1.35, true);

  // -------------------------------------------------------------------------
  // TEXTURE M: Expanding Splash / Shoreline Ripple Ring (256x256)
  // -------------------------------------------------------------------------
  const [rrC, rrCtx] = makeCanvas(256, 256);
  rrCtx.clearRect(0, 0, 256, 256);
  const drawSoftRing = (radius: number, width: number, alpha: number) => {
    const grad = rrCtx.createRadialGradient(
      128,
      128,
      Math.max(1, radius - width),
      128,
      128,
      radius + width
    );
    grad.addColorStop(0, 'rgba(215, 246, 255, 0)');
    grad.addColorStop(0.5, `rgba(235, 252, 255, ${alpha})`);
    grad.addColorStop(1, 'rgba(215, 246, 255, 0)');
    rrCtx.fillStyle = grad;
    rrCtx.beginPath();
    rrCtx.arc(128, 128, radius + width, 0, Math.PI * 2);
    rrCtx.fill();
  };
  drawSoftRing(102, 11, 0.86);
  drawSoftRing(72, 8, 0.45);
  const rippleRingAlpha = makeClampedTex(rrC, true);

  // -------------------------------------------------------------------------
  // TEXTURE N: Soft Multi-Lobed Mist & Curling Woodsmoke Puff (256x256)
  // -------------------------------------------------------------------------
  const [mpC, mpCtx] = makeCanvas(256, 256);
  mpCtx.clearRect(0, 0, 256, 256);
  const rMist = seededRandom(5353);
  for (let i = 0; i < 16; i++) {
    const ang = rMist() * Math.PI * 2;
    const dist = rMist() * 38;
    const cx = 128 + Math.cos(ang) * dist;
    const cy = 128 + Math.sin(ang) * dist;
    const rad = 42 + rMist() * 44;
    const grad = mpCtx.createRadialGradient(cx, cy, 2, cx, cy, rad);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.11)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    mpCtx.fillStyle = grad;
    mpCtx.beginPath();
    mpCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    mpCtx.fill();
  }
  const mistPuffAlpha = makeClampedTex(mpC, true);

  // -------------------------------------------------------------------------
  // TEXTURE O: Volumetric Forest God Ray Feathered Alpha (256x512)
  // -------------------------------------------------------------------------
  const [grC, grCtx] = makeCanvas(256, 512);
  grCtx.clearRect(0, 0, 256, 512);
  const grImg = grCtx.createImageData(256, 512);
  const grData = grImg.data;
  for (let py = 0; py < 512; py++) {
    const v = py / 511; // 0 = canopy top, 1 = forest floor
    const vertFade = smoothstep(0.0, 0.22, v) * (1 - smoothstep(0.55, 1.0, v));
    for (let px = 0; px < 256; px++) {
      const u = px / 255;
      const distX = Math.abs(u - 0.5) * 2.0; // 0 at center, 1 at edge
      const horizFade = Math.pow(clamp(1.0 - distX, 0, 1), 2.1);
      // Soft dappled canopy shaft striations
      const streak =
        0.72 +
        0.18 * Math.sin(u * Math.PI * 7.0 + 0.6) +
        0.10 * Math.cos(u * Math.PI * 13.0 - 0.4);
      const val = clamp(Math.round(vertFade * horizFade * streak * 255), 0, 255);
      const idx = (py * 256 + px) * 4;
      grData[idx] = val;
      grData[idx + 1] = val;
      grData[idx + 2] = val;
      grData[idx + 3] = 255;
    }
  }
  grCtx.putImageData(grImg, 0, 0);
  const godRayAlpha = makeClampedTex(grC, false);

  return {
    pineBoughMap,
    birchSprigMap,
    mapleSprigMap,
    fernFrondMap,
    pineBarkMap,
    pineBarkBump,
    birchBarkMap,
    birchBarkBump,
    mossMap,
    mossBump,
    slateMap,
    slateBump,
    cedarMap,
    cedarBump,
    flagstoneMap,
    flagstoneBump,
    linenMap,
    linenBump,
    waterRippleBump,
    causticMap,
    waterfallFoamMap,
    rippleRingAlpha,
    mistPuffAlpha,
    godRayAlpha
  };
}

// ============================================================================
// ANALYTICAL ALPINE TERRAIN, LAKE BASIN & NE WATERFALL GORGE FIELD
// ============================================================================

const CAMPFIRE_X = -14.8;
const CAMPFIRE_Z = 12.4;
const REFLECTOR_Y = -0.275;
const WATER_SHEEN_Y = -0.255;

interface TerrainSample {
  y: number;
  lakeDepth: number;
  isOutcrop: number;
}

function sampleTerrain(x: number, z: number): TerrainSample {
  const rawNoise =
    Math.sin(x * 0.29 + 0.5) * Math.cos(z * 0.31 - 0.3) * 0.055 +
    Math.sin(x * 0.64 - z * 0.52 + 1.1) * 0.024;

  const dxGym = Math.max(0, Math.abs(x) - WORLD_BOUNDS.innerMaxX);
  const dzGym = Math.max(0, Math.abs(z) - WORLD_BOUNDS.innerMaxZ);
  const distToGym = Math.hypot(dxGym, dzGym);

  let y = -0.09 + rawNoise * smoothstep(0.4, 2.6, distToGym);

  // 1) North Alpine Forest Ridge (z < -10.5)
  const northT = smoothstep(-10.5, -16.9, z);
  const northWave = 1.32 + 0.48 * Math.sin(x * 0.21 + 0.9) + 0.28 * Math.cos(x * 0.44 - 0.5);
  y += northT * northWave;

  // 2) North-East Waterfall Cliff Massif rising smoothly under the 3-tier basalt cascade (x > 13.5, z < -10.4)
  const neWaterfallLift = smoothstep(13.2, 16.5, x) * smoothstep(-9.8, -14.6, z);
  y += neWaterfallLift * 1.45;

  // 3) West Alpine Forest Ridge (x < -13.5)
  const westT = smoothstep(-13.5, -20.8, x);
  const westWave = 1.2 + 0.4 * Math.cos(z * 0.22 + 0.4) + 0.24 * Math.sin(z * 0.48);
  const dCamp = Math.hypot(x - CAMPFIRE_X, z - CAMPFIRE_Z);
  const campShelterMask = smoothstep(3.8, 6.2, dCamp);
  const farWestBerm = smoothstep(-18.1, -21.0, x) * smoothstep(6.0, 11.5, z) * 0.88;
  y += westT * westWave * campShelterMask + farWestBerm;

  // North-West peak shoulder
  const nwPeak = smoothstep(-13.0, -19.8, x) * smoothstep(-10.5, -16.4, z);
  y += nwPeak * 0.72;

  // 4) Sunken Campfire Sanctuary clearing (-14.8, 12.4)
  if (dCamp < 5.6) {
    const bowlBlend = 1 - smoothstep(3.45, 5.4, dCamp);
    y = lerp(y, -0.215, bowlBlend);
  }

  // 5) Graded Arrival Flagstone Path & West Branch to Campfire
  const onMainPath =
    (1 - smoothstep(1.9, 3.2, Math.abs(x - -6.5))) *
    smoothstep(7.8, 8.9, z) *
    smoothstep(17.4, 16.4, z);
  const onBranchPath =
    (1 - smoothstep(1.0, 2.1, Math.abs(z - 12.3))) *
    smoothstep(-12.2, -10.8, x) *
    smoothstep(-7.0, -8.2, x);
  const pathBlend = clamp(Math.max(onMainPath, onBranchPath), 0, 1);
  y = lerp(y, -0.088, pathBlend);

  // 6) Alpine Lake & Waterfall Plunge Basin (South-East & East)
  const westShoreX = 1.65 + 0.52 * Math.sin((z - 8.4) * 0.58) + 0.24 * Math.cos((z - 8.4) * 1.18);
  const seMask =
    smoothstep(westShoreX - 0.55, westShoreX + 1.15, x) *
    smoothstep(8.05, 8.55, z) *
    smoothstep(17.18, 16.35, z) *
    smoothstep(21.18, 20.32, x);

  const eastBankStart = 11.3 + smoothstep(4.2, 3.0, z) * smoothstep(0.8, 1.9, z) * 1.05;
  const eastMask =
    smoothstep(eastBankStart - 0.2, eastBankStart + 1.15, x) *
    smoothstep(-10.4, -8.2, z) *
    smoothstep(9.2, 8.0, z) *
    smoothstep(21.18, 20.32, x);

  let lakeDepth = clamp(Math.max(seMask, eastMask), 0, 1);

  // Mossy Rocky Outcrop Peninsula on East bank of stepping-stone crossing (19.65, 2.45)
  const outcropDist = Math.hypot((x - 19.65) / 1.95, (z - 2.45) / 2.65);
  const isOutcrop = 1 - smoothstep(0.68, 1.18, outcropDist);
  lakeDepth *= 1 - isOutcrop;

  // Shallow pebble shelf beneath granite stepping-stone crossing
  const shallowCove =
    (1 - smoothstep(0.85, 2.1, Math.abs(z - 2.5))) *
    smoothstep(12.2, 13.4, x) *
    smoothstep(18.8, 17.4, x);

  if (lakeDepth > 0.001) {
    const targetBedY = lerp(-0.84, -0.58, shallowCove) + Math.sin(x * 0.9 + z * 0.7) * 0.025;
    y = lerp(y, targetBedY, lakeDepth);
  }

  if (isOutcrop > 0.01) {
    const rimLift = smoothstep(19.1, 20.8, x) * 0.46 + Math.sin(z * 1.4) * 0.05;
    y = lerp(y, -0.05 + rimLift, isOutcrop);
  }

  if (distToGym < 0.75 && lakeDepth < 0.25) {
    const borderT = 1 - smoothstep(0.0, 0.75, distToGym);
    y = lerp(y, -0.095, borderT);
  }

  return { y, lakeDepth, isOutcrop };
}

function sampleTerrainColor(x: number, z: number, sample: TerrainSample): THREE.Color {
  const c = new THREE.Color();
  const { y, lakeDepth, isOutcrop } = sample;

  const patch = Math.sin(x * 0.37 + z * 0.29) * 0.5 + 0.5;
  const micro = Math.cos(x * 0.82 - z * 0.71) * 0.5 + 0.5;
  c.setRGB(
    lerp(0.64, 0.82, patch) - micro * 0.05,
    lerp(0.80, 0.96, patch) + micro * 0.03,
    lerp(0.58, 0.70, patch)
  );

  // Higher North/West/NE granite slopes
  const highT = smoothstep(0.42, 1.9, y);
  c.lerp(new THREE.Color('#6f7b74'), highT * 0.48);

  if (isOutcrop > 0.05) {
    c.lerp(new THREE.Color('#6c846b'), isOutcrop * 0.55);
  }

  // Wet dark slate shoreline band
  const shoreBand =
    (1 - smoothstep(0.0, 0.19, Math.abs(y - WATER_SHEEN_Y))) * smoothstep(0.05, 0.45, lakeDepth);
  c.lerp(new THREE.Color('#3b4648'), shoreBand * 0.82);

  // Deep mineral submerged riverbed (pebble bed lit by caustics)
  const subT = smoothstep(-0.30, -0.80, y) * smoothstep(0.25, 0.8, lakeDepth);
  c.lerp(new THREE.Color('#2c444d'), subT * 0.9);

  const dCamp = Math.hypot(x - CAMPFIRE_X, z - CAMPFIRE_Z);
  if (dCamp < 4.2) {
    c.lerp(new THREE.Color('#42474a'), (1 - smoothstep(3.2, 4.2, dCamp)) * 0.68);
  }

  return c;
}

// ============================================================================
// HIGH-CRAFT PROCEDURAL GEOMETRY BUILDERS
// ============================================================================

/**
 * Builds an organic irregular cleaved slate flagstone slab (varied asymmetric shapes,
 * chamfered edges, flat top face — zero identical repeating hexagons!).
 */
function createIrregularFlagstoneGeometry(
  rx: number,
  rz: number,
  thickness: number,
  sides: number,
  seed: number
): THREE.BufferGeometry {
  const rand = seededRandom(seed);
  const shape = new THREE.Shape();
  const pts: [number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + (rand() - 0.5) * (Math.PI / sides) * 0.58;
    const radScale = 0.72 + rand() * 0.36;
    pts.push([Math.cos(a) * rx * radScale, Math.sin(a) * rz * radScale]);
  }
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, thickness - 0.016),
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.016,
    bevelSegments: 2,
    curveSegments: 1
  });
  geo.rotateX(Math.PI / 2);
  geo.center();
  return geo;
}

/**
 * Builds an architectural stratified granite cliff rock with sharp angular geological
 * cleavage planes & terraced ledges, applying velvet alpine moss ONLY to upward-facing
 * ledges (normal.y > 0.58) while keeping vertical & undercut planes crisp fractured granite!
 */
function createStratifiedRockGeometry(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
  mossStrength = 0.85
): THREE.BufferGeometry {
  const rand = seededRandom(seed);
  const baseGeo = new THREE.IcosahedronGeometry(1, 2);
  const geo = baseGeo.toNonIndexed();
  baseGeo.dispose();

  const pos = geo.attributes.position;
  const p1 = rand() * 10;
  const p2 = rand() * 10;
  const p3 = rand() * 10;

  // 4 directional geological fracture cleavage planes
  const planes: { nx: number; ny: number; nz: number; d: number }[] = [];
  for (let k = 0; k < 4; k++) {
    const a = rand() * Math.PI * 2;
    const elev = 0.15 + rand() * 0.55;
    planes.push({
      nx: Math.cos(a) * Math.cos(elev),
      ny: Math.sin(elev),
      nz: Math.sin(a) * Math.cos(elev),
      d: 0.72 + rand() * 0.24
    });
  }

  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i);
    let vy = pos.getY(i);
    let vz = pos.getZ(i);

    // Horizontal geological sedimentary/basalt strata ledges
    const strataStep = Math.sin(vy * 8.5 + p1) * 0.065;
    const ridge =
      0.86 +
      0.16 * Math.sin(vx * 2.8 + p1) * Math.cos(vz * 2.6 + p2) +
      0.09 * Math.sin((vx + vz) * 4.5 + p3) +
      strataStep;

    vx *= ridge;
    vy *= ridge;
    vz *= ridge;

    // Flatten slightly along random angular mineral fracture planes
    for (const pl of planes) {
      const proj = vx * pl.nx + vy * pl.ny + vz * pl.nz;
      if (proj > pl.d) {
        const push = (proj - pl.d) * 0.78;
        vx -= pl.nx * push;
        vy -= pl.ny * push;
        vz -= pl.nz * push;
      }
    }

    // Flatten top ledge subtly & ground bottom cleanly
    if (vy > 0.62) vy = 0.62 + (vy - 0.62) * 0.32;
    if (vy < -0.58) vy = -0.58 + (vy + 0.58) * 0.25;

    pos.setXYZ(i, vx * rx, vy * ry, vz * rz);
  }

  geo.computeVertexNormals();

  // Compute crisp per-face/vertex colors: dark fractured basalt on steep planes, velvet moss on flat tops!
  const norm = geo.attributes.normal;
  const cols = new Float32Array(pos.count * 3);
  const darkGranite = new THREE.Color('#424a54');
  const lightGranite = new THREE.Color('#6b747e');
  const velvetMoss = new THREE.Color('#4a723c');
  const sunlitMoss = new THREE.Color('#658e49');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const ny = norm.getY(i);

    const mineralVar = clamp(0.5 + 0.5 * Math.sin(vx * 3.1 + vy * 5.2 + vz * 2.7), 0, 1);
    tmp.copy(darkGranite).lerp(lightGranite, mineralVar * 0.65);

    // Velvet moss strictly carpeting upward-facing ledges (ny > 0.58)
    if (mossStrength > 0.01 && ny > 0.52) {
      const mossMask =
        smoothstep(0.54, 0.84, ny) *
        smoothstep(-ry * 0.2, ry * 0.3, vy) *
        mossStrength;
      const mossPatch = 0.5 + 0.5 * Math.sin(vx * 2.4 - vz * 2.9 + p2);
      const mossCol = tmp.clone().copy(velvetMoss).lerp(sunlitMoss, mossPatch);
      tmp.lerp(mossCol, clamp(mossMask, 0, 0.92));
    }

    // Dark grounded occlusion near base of boulder
    const baseAO = smoothstep(-ry * 0.65, -ry * 0.1, vy);
    tmp.multiplyScalar(lerp(0.62, 1.04, baseAO));

    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/**
 * Builds a sculpted tapered alpine pine/cedar trunk with 5 flared buttress roots
 * gripping the mossy forest soil and subtle natural organic trunk sweep!
 */
function createSculptedPineTrunkGeometry(
  height: number,
  baseRadius: number,
  seed: number
): THREE.BufferGeometry {
  const rand = seededRandom(seed);
  const segH = 14;
  const segR = 11;
  const leanX = (rand() - 0.5) * height * 0.028;
  const leanZ = (rand() - 0.5) * height * 0.028;
  const rootPhase = rand() * Math.PI * 2;
  const rootLobes = 5;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segH; iy++) {
    const t = iy / segH;
    const y = t * height;
    // Graceful organic curve along trunk
    const cx = Math.sin(t * Math.PI * 0.75) * leanX;
    const cz = Math.sin(t * Math.PI * 0.75) * leanZ;
    // Exponential buttress root flare at bottom 14% tapering smoothly to spire apex
    const rootFlare = Math.pow(clamp(1 - t / 0.15, 0, 1), 2.1);
    const radiusBase = baseRadius * lerp(1.0, 0.11, Math.pow(t, 0.85));

    for (let ir = 0; ir <= segR; ir++) {
      const u = ir / segR;
      const ang = u * Math.PI * 2;
      const flute = 1.0 + rootFlare * (0.48 + 0.34 * Math.sin(ang * rootLobes + rootPhase));
      const barkJagged = 1.0 + 0.04 * Math.sin(ang * 3 + t * 9.0 + rootPhase);
      const r = radiusBase * flute * barkJagged;

      positions.push(cx + Math.cos(ang) * r, y, cz + Math.sin(ang) * r);
      uvs.push(u, t * (height * 0.38));
    }
  }

  const stride = segR + 1;
  for (let iy = 0; iy < segH; iy++) {
    for (let ir = 0; ir < segR; ir++) {
      const a = iy * stride + ir;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sculpted 3D arched & cross-vaned feathery pine bough card geometry
 * anchored at local (0, 0, 0) extending along +Z (uv.y: 0 -> 1) with gentle
 * realistic alpine droop + angled cross-vane so it looks lush & full from ALL angles!
 */
function createArchedPineBoughGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const addArchedVane = (rollAngle: number, width: number, length: number, droop: number, liftY: number) => {
    const segL = 4;
    const baseVert = positions.length / 3;
    const cosR = Math.cos(rollAngle);
    const sinR = Math.sin(rollAngle);

    for (let i = 0; i <= segL; i++) {
      const v = i / segL;
      const z = v * length;
      const yCenter = liftY + Math.sin(v * Math.PI * 0.8) * 0.08 - v * v * droop;
      // 3 verts across width (left, center ridge, right) for natural V-cupped volume
      const xs = [-width * 0.5, 0, width * 0.5];
      const ys = [-0.04 * (1 - v * 0.4), 0.035, -0.04 * (1 - v * 0.4)];
      const us = [0, 0.5, 1];
      for (let k = 0; k < 3; k++) {
        const rx = xs[k] * cosR - ys[k] * sinR;
        const ry = xs[k] * sinR + ys[k] * cosR;
        positions.push(rx, yCenter + ry, z);
        uvs.push(us[k], v);
      }
    }

    for (let i = 0; i < segL; i++) {
      const row = baseVert + i * 3;
      const next = row + 3;
      indices.push(row, next, row + 1, row + 1, next, next + 1);
      indices.push(row + 1, next + 1, row + 2, row + 2, next + 1, next + 2);
    }
  };

  // Primary sweeping cupped horizontal-drooping pine bough frond
  addArchedVane(0.0, 0.98, 1.32, 0.24, 0.0);
  // Secondary angled cross-vane (+54 deg) giving crisp vertical fullness from side & ground views!
  addArchedVane(0.94, 0.78, 1.22, 0.18, 0.02);
  // Subtle counter-angled upper tuft vane (-48 deg)
  addArchedVane(-0.84, 0.66, 1.06, 0.14, 0.04);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a volumetric 3-plane crossed & gently cupped multi-leaf sprig cluster geometry
 * for white birches and autumn mountain maples (uv.y = 0 at twig stem -> 1 at crown tips).
 */
function createLeafSprigClusterGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const addSprigCard = (yaw: number, tilt: number, scale: number, yOff: number) => {
    const base = positions.length / 3;
    const hw = 0.56 * scale;
    const h = 1.08 * scale;
    // 2x2 arched card vertices (cupped subtly outward so light catches leaf facets)
    const raw: [number, number, number, number, number][] = [
      [-hw, 0, -0.05, 0, 0],
      [0, 0, 0.04, 0.5, 0],
      [hw, 0, -0.05, 1, 0],
      [-hw * 1.06, h * 0.52, 0.04, 0, 0.52],
      [0, h * 0.52, 0.11, 0.5, 0.52],
      [hw * 1.06, h * 0.52, 0.04, 1, 0.52],
      [-hw * 0.88, h, -0.03, 0, 1],
      [0, h, 0.02, 0.5, 1],
      [hw * 0.88, h, -0.03, 1, 1]
    ];

    const cY = Math.cos(yaw);
    const sY = Math.sin(yaw);
    const cT = Math.cos(tilt);
    const sT = Math.sin(tilt);

    for (const [lx, ly, lz, u, v] of raw) {
      // Tilt around X
      const ty = ly * cT - lz * sT;
      const tz = ly * sT + lz * cT;
      // Rotate around Y
      const rx = lx * cY + tz * sY;
      const rz = -lx * sY + tz * cY;
      positions.push(rx, ty + yOff, rz);
      uvs.push(u, v);
    }

    const quads = [
      [0, 1, 3, 4],
      [1, 2, 4, 5],
      [3, 4, 6, 7],
      [4, 5, 7, 8]
    ];
    for (const [a, b, c, d] of quads) {
      indices.push(base + a, base + b, base + c, base + b, base + d, base + c);
    }
  };

  addSprigCard(0.0, 0.24, 1.0, -0.18);
  addSprigCard((Math.PI * 2) / 3, 0.34, 0.94, -0.14);
  addSprigCard((Math.PI * 4) / 3, -0.26, 0.92, -0.12);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a gracefully arched UV-mapped forest fern frond for alpha-cutout Texture C.
 */
function createAlphaFernFrondGeometry(): THREE.BufferGeometry {
  const segs = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const v = i / segs;
    const z = v * 0.96;
    const y = Math.sin(v * Math.PI * 0.78) * 0.38 - v * v * 0.08;
    const halfW = 0.24;
    const dip = 0.025 * Math.sin(v * Math.PI);

    positions.push(-halfW, y, z, 0, y + dip, z, halfW, y, z);
    uvs.push(0, v, 0.5, v, 1, v);
  }
  for (let i = 0; i < segs; i++) {
    const row = i * 3;
    const next = row + 3;
    indices.push(row, next, row + 1, row + 1, next, next + 1);
    indices.push(row + 1, next + 1, row + 2, row + 2, next + 1, next + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a lush 3-blade curved alpine meadow grass tuft (only 24 triangles per tuft!)
 * so 1,850 instances render 5,550 individual wind-swaying grass blades in 1 draw call!
 */
function createMeadowGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const bladeSpecs: [number, number, number, number, number, number][] = [
    // [yaw, height, baseWidth, bend, ox, oz]
    [0.0, 0.44, 0.036, 0.14, 0.0, 0.0],
    [2.12, 0.37, 0.032, 0.13, 0.022, -0.015],
    [4.24, 0.41, 0.034, 0.15, -0.02, 0.018]
  ];

  const segs = 4;
  for (const [yaw, height, baseW, bend, ox, oz] of bladeSpecs) {
    const baseV = positions.length / 3;
    const cY = Math.cos(yaw);
    const sY = Math.sin(yaw);

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const y = t * height;
      const zLocal = t * t * bend;
      const hw = baseW * (1 - t * 0.92) * 0.5;
      for (const sx of [-1, 1]) {
        const lx = sx * hw;
        const rx = ox + lx * cY + zLocal * sY;
        const rz = oz - lx * sY + zLocal * cY;
        positions.push(rx, y, rz);
        uvs.push(sx < 0 ? 0 : 1, t);
      }
    }
    for (let i = 0; i < segs; i++) {
      const a = baseV + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a single tall curved lakeside reed blade.
 */
function createCurvedReedGeometry(height: number, baseWidth: number, bend: number): THREE.BufferGeometry {
  const segs = 5;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * height;
    const z = t * t * bend;
    const hw = baseWidth * (1 - t * 0.88) * 0.5;
    positions.push(-hw, y, z, hw, y, z);
    uvs.push(0, t, 1, t);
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
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a parabolic plunging waterfall curtain mesh flowing forward (+Z) and downward (-Y).
 */
function createWaterfallCurtainGeometry(
  topW: number,
  bottomW: number,
  dropH: number,
  forwardThrow: number
): THREE.BufferGeometry {
  const segX = 10;
  const segY = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY; // 0 = crest, 1 = plunge base
    const y = -Math.pow(v, 1.55) * dropH;
    const z = Math.sin(v * Math.PI * 0.56) * forwardThrow;
    const w = lerp(topW, bottomW, v);
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const x = (u - 0.5) * w;
      const rippleZ = Math.sin(u * Math.PI * 3.0 + v * 5.0) * 0.045;
      positions.push(x, y, z + rippleZ);
      uvs.push(u, 1 - v);
    }
  }

  const stride = segX + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the continuous sculpted mossy alpine terrain strictly outside [-11.33..+11.33] x [-8.33..+8.33]
 * plus clean stratified alpine slate vertical cutaway cliff skirts along all 4 outer edges & inner cutout.
 */
function buildSculptedTerrainAndCliffs(tex: NatureTextures): THREE.Group {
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

  const makeAxis = (
    lo: number,
    cLo: number,
    cHi: number,
    hi: number,
    segOuter: number,
    segInner: number
  ): number[] => {
    const arr: number[] = [];
    for (let i = 0; i < segOuter; i++) arr.push(lerp(lo, cLo, i / segOuter));
    for (let i = 0; i < segInner; i++) arr.push(lerp(cLo, cHi, i / segInner));
    for (let i = 0; i <= segOuter; i++) arr.push(lerp(cHi, hi, i / segOuter));
    return arr;
  };

  const xs = makeAxis(minX, cutMinX, cutMaxX, maxX, 26, 40);
  const zs = makeAxis(minZ, cutMinZ, cutMaxZ, maxZ, 24, 32);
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
    bumpScale: 0.048,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.03
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = false;
  group.add(terrainMesh);

  // Stratified alpine slate vertical cliff cutaway skirts around all 4 outer edges + inner gym cutout
  const skirtPos: number[] = [];
  const skirtUvs: number[] = [];
  const skirtIdx: number[] = [];
  const baseBottomY = -0.96;

  const pushRibbon = (pts: [number, number, number][], bottomY: number, flipWinding: boolean) => {
    const startVert = skirtPos.length / 3;
    let distAcc = 0;
    for (let i = 0; i < pts.length; i++) {
      const [px, py, pz] = pts[i];
      if (i > 0) distAcc += Math.hypot(px - pts[i - 1][0], pz - pts[i - 1][2]);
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

  pushRibbon(xs.map((x, ix) => [x, heightGrid[0][ix], minZ]), baseBottomY, true);
  pushRibbon(xs.map((x, ix) => [x, heightGrid[nz - 1][ix], maxZ]), baseBottomY, false);
  pushRibbon(zs.map((z, iz) => [minX, heightGrid[iz][0], z]), baseBottomY, false);
  pushRibbon(zs.map((z, iz) => [maxX, heightGrid[iz][nx - 1], z]), baseBottomY, true);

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
    color: '#96a0aa',
    roughness: 0.86,
    metalness: 0.08
  });
  const cliffMesh = new THREE.Mesh(cliffGeo, cliffMat);
  cliffMesh.castShadow = false;
  cliffMesh.receiveShadow = true;
  group.add(cliffMesh);

  return group;
}

// ============================================================================
// CUSTOM RIPPLED FRESNEL REAL-TIME WATER REFLECTOR SHADER
// ============================================================================

const ALPINE_LAKE_REFLECTOR_SHADER = {
  name: 'AlpineLakeFresnelReflector',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
    uReflectGain: { value: 1.0 },
    uMinAlpha: { value: 0.56 },
    uMaxAlpha: { value: 0.84 },
    uDistort: { value: 0.024 }
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorldPos;

    #include <common>
    #include <logdepthbuf_pars_vertex>

    void main() {
      vUv = textureMatrix * vec4( position, 1.0 );
      vWorldPos = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      #include <logdepthbuf_vertex>
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uReflectGain;
    uniform float uMinAlpha;
    uniform float uMaxAlpha;
    uniform float uDistort;

    varying vec4 vUv;
    varying vec3 vWorldPos;

    #include <common>
    #include <logdepthbuf_pars_fragment>

    void main() {
      #include <logdepthbuf_fragment>

      // Dual-frequency organic alpine lake surface ripple perturbation
      vec2 p = vWorldPos.xz;
      float w1 = sin(p.x * 1.85 + p.y * 1.25 - uTime * 1.65)
               + cos(p.x * 2.70 - p.y * 2.15 + uTime * 1.35) * 0.65;
      float w2 = cos(p.x * 2.40 + p.y * 2.85 + uTime * 1.45)
               - sin(p.x * 1.45 - p.y * 3.10 - uTime * 1.95) * 0.60;

      // Safe projective UV offset damped smoothly near screen borders to prevent clamp smears
      vec2 ndc = vUv.xy / max(vUv.w, 0.0001);
      float edgeSafe = smoothstep(0.0, 0.08, ndc.x) * smoothstep(1.0, 0.92, ndc.x)
                     * smoothstep(0.0, 0.08, ndc.y) * smoothstep(1.0, 0.92, ndc.y);

      vec4 projUv = vUv;
      projUv.x += w1 * uDistort * edgeSafe * vUv.w;
      projUv.y += w2 * uDistort * 0.72 * edgeSafe * vUv.w;

      vec3 refl = texture2DProj( tDiffuse, projUv ).rgb;

      // Blend vivid mirrored reflection with alpine mineral water tint
      vec3 tintedRefl = refl * mix(vec3(1.0), color * 1.55, 0.36) * uReflectGain;
      vec3 finalCol = mix(color * 0.38, tintedRefl, 0.86);

      // Physical Schlick Fresnel: transparent looking down (revealing caustics & stones), mirror-rich at grazing angles!
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      vec3 rippleN = normalize(vec3(w1 * 0.045, 1.0, w2 * 0.045));
      float ndotv = clamp(dot(rippleN, viewDir), 0.0, 1.0);
      float fresnel = mix(uMinAlpha, uMaxAlpha, pow(1.0 - ndotv, 2.2));

      gl_FragColor = vec4( finalCol, fresnel );

      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `
};

// ============================================================================
// MAIN AURA CLUB v3.0 — 秘境森林 (ALPINE FOREST SANCTUARY) BUILDER
// ============================================================================

export function buildNatureWorld(ctx: ExteriorWorldContext): ExteriorWorldHandle {
  const { materials } = ctx;
  const root = new THREE.Group();
  root.name = 'AuraWorld_AlpineForestSanctuary_v3';

  const colliders: ColliderBox[] = [];
  const tex = createNatureTextures();
  const dummy = new THREE.Object3D();

  // Shared GPU wind-field uniforms driving 6,000+ blades, ferns, reeds, pine boughs & birch/maple sprigs
  const windUniforms: WindShaderUniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: 1.0 }
  };

  // =========================================================================
  // SHARED ARCHITECTURAL & BOTANICAL MATERIALS
  // =========================================================================
  const cedarMat = new THREE.MeshStandardMaterial({
    map: tex.cedarMap,
    bumpMap: tex.cedarBump,
    bumpScale: 0.016,
    color: '#cca682',
    roughness: 0.56,
    metalness: 0.04
  });

  const weatheredCedarMat = new THREE.MeshStandardMaterial({
    map: tex.cedarMap,
    bumpMap: tex.cedarBump,
    bumpScale: 0.024,
    color: '#6e5642',
    roughness: 0.8,
    metalness: 0.04
  });

  const darkSlateMat = new THREE.MeshStandardMaterial({
    map: tex.slateMap,
    bumpMap: tex.slateBump,
    bumpScale: 0.048,
    color: '#727a84',
    roughness: 0.84,
    metalness: 0.1
  });

  const flagstoneMat = new THREE.MeshStandardMaterial({
    map: tex.flagstoneMap,
    bumpMap: tex.flagstoneBump,
    bumpScale: 0.03,
    color: '#88929c',
    roughness: 0.78,
    metalness: 0.08
  });

  const graniteRockMat = new THREE.MeshStandardMaterial({
    map: tex.slateMap,
    bumpMap: tex.slateBump,
    bumpScale: 0.062,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.07
  });

  const pineBarkMat = new THREE.MeshStandardMaterial({
    map: tex.pineBarkMap,
    bumpMap: tex.pineBarkBump,
    bumpScale: 0.055,
    roughness: 0.92,
    metalness: 0.02
  });

  const birchBarkMat = new THREE.MeshStandardMaterial({
    map: tex.birchBarkMap,
    bumpMap: tex.birchBarkBump,
    bumpScale: 0.024,
    roughness: 0.74,
    metalness: 0.02
  });

  const mapleBarkMat = new THREE.MeshStandardMaterial({
    map: tex.pineBarkMap,
    bumpMap: tex.pineBarkBump,
    bumpScale: 0.032,
    color: '#6e6258',
    roughness: 0.86,
    metalness: 0.02
  });

  // Alpha-cutout GPU wind-animated botanical materials (alphaTest: 0.42, DoubleSide!)
  const pineBoughMat = new THREE.MeshStandardMaterial({
    map: tex.pineBoughMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.02
  });
  attachWindShader(pineBoughMat, windUniforms, {
    key: 'pineBough',
    mode: 'canopy',
    amplitude: 0.14,
    flutter: 0.14
  });

  const birchLeafMat = new THREE.MeshStandardMaterial({
    map: tex.birchSprigMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.7,
    metalness: 0.02
  });
  attachWindShader(birchLeafMat, windUniforms, {
    key: 'birchLeaf',
    mode: 'canopy',
    amplitude: 0.17,
    flutter: 0.24
  });

  const mapleLeafMat = new THREE.MeshStandardMaterial({
    map: tex.mapleSprigMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.68,
    metalness: 0.02
  });
  attachWindShader(mapleLeafMat, windUniforms, {
    key: 'mapleLeaf',
    mode: 'canopy',
    amplitude: 0.16,
    flutter: 0.22
  });

  const fernMat = new THREE.MeshStandardMaterial({
    map: tex.fernFrondMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.02
  });
  attachWindShader(fernMat, windUniforms, {
    key: 'fernFrond',
    mode: 'uvY',
    amplitude: 0.12,
    flutter: 0.18
  });

  const meadowGrassMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.76,
    metalness: 0.02,
    side: THREE.DoubleSide
  });
  attachWindShader(meadowGrassMat, windUniforms, {
    key: 'meadowGrass',
    mode: 'height',
    amplitude: 0.15,
    flutter: 0.22,
    refHeight: 0.44
  });

  const reedMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.72,
    metalness: 0.02,
    side: THREE.DoubleSide
  });
  attachWindShader(reedMat, windUniforms, {
    key: 'lakeReed',
    mode: 'height',
    amplitude: 0.22,
    flutter: 0.16,
    refHeight: 1.24
  });

  // Mood-reactive emissive materials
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
    emissiveIntensity: 2.3,
    roughness: 0.85,
    toneMapped: false
  });

  // =========================================================================
  // 1. STRATIFIED ALPINE SLATE PLINTH & WARM CEDAR COLLECTOR FRAME (43m x 35m)
  // =========================================================================
  const plinthGroup = new THREE.Group();
  plinthGroup.name = 'CollectorDioramaBase';

  // Recessed shadow plinth (y: -1.18 .. -0.96, strictly below gym plinth -0.68)
  const lowerPedestal = new THREE.Mesh(
    new THREE.BoxGeometry(WORLD_BOUNDS.outerW - 1.4, 0.22, WORLD_BOUNDS.outerD - 1.4),
    materials.matteBlackMetal
  );
  lowerPedestal.position.set(0, -1.07, 0);
  lowerPedestal.receiveShadow = true;
  plinthGroup.add(lowerPedestal);

  // Main stratified slate foundation slab (y: -0.96 .. -0.72)
  const slateFoundation = new THREE.Mesh(
    new THREE.BoxGeometry(WORLD_BOUNDS.outerW - 0.3, 0.24, WORLD_BOUNDS.outerD - 0.3),
    darkSlateMat
  );
  slateFoundation.position.set(0, -0.84, 0);
  slateFoundation.receiveShadow = true;
  slateFoundation.castShadow = true;
  plinthGroup.add(slateFoundation);

  // Warm oiled cedarwood collector trim + hairline champagne-brass top inlay
  const frameW = WORLD_BOUNDS.outerW + 0.16;
  const frameD = WORLD_BOUNDS.outerD + 0.16;
  const frameThick = 0.18;
  const frameH = 0.26;
  const frameY = -0.85;

  const cedarBeamNS = createBeveledBox(frameW, frameH, frameThick, 0.018, 0.012);
  const cedarBeamEW = createBeveledBox(
    frameThick,
    frameH,
    frameD - frameThick * 2 + 0.02,
    0.018,
    0.012
  );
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

  // Mitered basalt infinity coping framing the SE & East alpine lake rim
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
  root.add(buildSculptedTerrainAndCliffs(tex));

  // =========================================================================
  // 2. TRUE REAL-TIME PLANAR LAKE REFLECTIONS + CAUSTICS + 3-TIER WATERFALL!
  //    Strict non-overlap with [-11.33..+11.33] x [-8.33..+8.33]!
  // =========================================================================
  const waterGroup = new THREE.Group();
  waterGroup.name = 'RealTimeReflectiveLakeAndWaterfall';

  // A) Custom L-shaped ShapeGeometry for Reflector & Optical Water Surface
  // Strictly covers SE pond [0.80..20.92] x [8.35..16.92] + East cove [11.35..20.92] x [-10.2..8.35]
  // Note: Reflector expects geometry in XY facing +Z; under rotation.x = -PI/2, (sx, sy) -> (sx, 0, -sy)!
  const lakeShape = new THREE.Shape();
  lakeShape.moveTo(0.8, -16.92);
  lakeShape.lineTo(20.92, -16.92);
  lakeShape.lineTo(20.92, 10.2);
  lakeShape.lineTo(11.35, 10.2);
  lakeShape.lineTo(11.35, -8.35);
  lakeShape.lineTo(0.8, -8.35);
  lakeShape.closePath();

  const reflectorGeo = new THREE.ShapeGeometry(lakeShape, 1);
  const waterReflector = new Reflector(reflectorGeo, {
    clipBias: 0.003,
    textureWidth: 512,
    textureHeight: 512,
    color: 0x386675,
    shader: ALPINE_LAKE_REFLECTOR_SHADER,
    multisample: 0
  });
  waterReflector.rotation.x = -Math.PI / 2;
  waterReflector.position.set(0, REFLECTOR_Y, 0);
  const reflectorMat = waterReflector.material as THREE.ShaderMaterial;
  reflectorMat.transparent = true;
  reflectorMat.depthWrite = false;
  waterReflector.renderOrder = 2;
  attachReflectorGuard(waterReflector, { parity: 0 });
  waterGroup.add(waterReflector);

  // B) Layered Optical Water Sheen Surface at y = -0.255 (ZERO clearcoat glare orb!)
  const buildSubdividedLakeGeo = (yLevel: number): THREE.BufferGeometry => {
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
    addRect(0.8, 20.92, 8.35, 16.92, 24, 12);
    addRect(11.35, 20.92, -10.2, 8.35, 14, 22);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const waterSheenMat = new THREE.MeshStandardMaterial({
    color: '#123946',
    transparent: true,
    opacity: 0.28,
    roughness: 0.64,
    metalness: 0.02,
    envMapIntensity: 0.16,
    bumpMap: tex.waterRippleBump,
    bumpScale: 0.034,
    depthWrite: false
  });
  const waterSheenMesh = new THREE.Mesh(buildSubdividedLakeGeo(WATER_SHEEN_Y), waterSheenMat);
  waterSheenMesh.receiveShadow = true;
  waterSheenMesh.renderOrder = 3;
  waterGroup.add(waterSheenMesh);

  // C) Dancing Submerged Underwater Caustics Layer (strictly masked underwater!)
  const buildSubmergedCausticGeo = (): THREE.BufferGeometry => {
    const verts: number[] = [];
    const uvs: number[] = [];
    const cols: number[] = [];
    const idx: number[] = [];
    const addSubRect = (x0: number, x1: number, z0: number, z1: number, segX: number, segZ: number) => {
      const base = verts.length / 3;
      for (let iz = 0; iz <= segZ; iz++) {
        const z = lerp(z0, z1, iz / segZ);
        for (let ix = 0; ix <= segX; ix++) {
          const x = lerp(x0, x1, ix / segX);
          const s = sampleTerrain(x, z);
          // Hug riverbed +3.5cm above pebbles, clamped strictly below water surface
          const cy = Math.min(s.y + 0.04, REFLECTOR_Y - 0.06);
          // Fade caustics cleanly to black wherever land rises near or above waterline
          const mask = smoothstep(REFLECTOR_Y - 0.03, REFLECTOR_Y - 0.24, s.y) * smoothstep(0.15, 0.55, s.lakeDepth);
          verts.push(x, cy, z);
          uvs.push(x * 0.16, z * 0.16);
          cols.push(mask, mask, mask);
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
    addSubRect(0.85, 20.88, 8.36, 16.88, 28, 16);
    addSubRect(11.36, 20.88, -10.1, 8.36, 16, 26);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.setIndex(idx);
    return g;
  };

  const causticTex2 = tex.causticMap.clone();
  causticTex2.needsUpdate = true;
  causticTex2.repeat.set(2.9, 2.7);
  causticTex2.offset.set(0.37, 0.52);

  const causticGeo = buildSubmergedCausticGeo();
  const causticMatA = new THREE.MeshBasicMaterial({
    map: tex.causticMap,
    vertexColors: true,
    color: '#9bf2ff',
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const causticMeshA = new THREE.Mesh(causticGeo, causticMatA);
  causticMeshA.renderOrder = 1;
  waterGroup.add(causticMeshA);

  const causticMatB = new THREE.MeshBasicMaterial({
    map: causticTex2,
    vertexColors: true,
    color: '#76e0f0',
    transparent: true,
    opacity: 0.12,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const causticMeshB = new THREE.Mesh(causticGeo, causticMatB);
  causticMeshB.position.y = 0.012;
  causticMeshB.renderOrder = 1;
  waterGroup.add(causticMeshB);

  // D) 85 Smooth Wet Submerged River Stones & Shoreline Cobbles (InstancedMesh)
  const riverStoneGeo = new THREE.IcosahedronGeometry(1, 1);
  {
    const rPos = riverStoneGeo.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const vx = rPos.getX(i);
      const vy = rPos.getY(i);
      const vz = rPos.getZ(i);
      const n = 0.88 + 0.22 * Math.sin(vx * 3.1 + vz * 2.7 + vy * 1.9);
      rPos.setXYZ(i, vx * n, vy * 0.44 * n, vz * 0.86 * n);
    }
    riverStoneGeo.computeVertexNormals();
  }
  const riverStoneMat = new THREE.MeshStandardMaterial({
    roughness: 0.44,
    metalness: 0.08
  });

  const randStones = seededRandom(5151);
  const riverPalette = [
    new THREE.Color('#39454c'),
    new THREE.Color('#536168'),
    new THREE.Color('#6b777a'),
    new THREE.Color('#44564b'),
    new THREE.Color('#7f8a88'),
    new THREE.Color('#2c363c')
  ];
  const riverStoneList: {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    ry: number;
    col: THREE.Color;
  }[] = [];

  let stoneTries = 0;
  while (riverStoneList.length < 85 && stoneTries < 1200) {
    stoneTries++;
    const inSouthLobe = randStones() < 0.56;
    const x = inSouthLobe ? lerp(1.3, 20.2, randStones()) : lerp(11.8, 20.2, randStones());
    const z = inSouthLobe ? lerp(8.6, 16.4, randStones()) : lerp(-9.8, 8.5, randStones());
    const s = sampleTerrain(x, z);
    if (s.y > -0.14 || s.isOutcrop > 0.62) continue;

    const isShore = s.y > -0.42;
    const sc = isShore ? 0.2 + randStones() * 0.34 : 0.15 + randStones() * 0.4;
    riverStoneList.push({
      x,
      y: s.y + sc * 0.12,
      z,
      sx: sc * (0.85 + randStones() * 0.5),
      sy: sc * (0.62 + randStones() * 0.5),
      sz: sc * (0.8 + randStones() * 0.45),
      ry: randStones() * Math.PI * 2,
      col: riverPalette[Math.floor(randStones() * riverPalette.length)]
    });
  }

  const riverStonesInst = new THREE.InstancedMesh(riverStoneGeo, riverStoneMat, riverStoneList.length);
  riverStonesInst.receiveShadow = true;
  riverStonesInst.castShadow = false;
  riverStonesInst.layers.set(LAYER_NO_REFLECT);
  riverStoneList.forEach((st, idx) => {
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

  // E) Expanding Shoreline, Piling & Waterfall Plunge Splash Rings (12 rings)
  interface RippleRingState {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    phase: number;
    speed: number;
    minR: number;
    maxR: number;
    isSplash: boolean;
  }
  const rippleRings: RippleRingState[] = [];
  const ringSpecs: [number, number, number, number, boolean][] = [
    // Pier pilings & tranquil lake shoreline
    [10.2, 12.7, 0.35, 1.4, false],
    [14.6, 12.7, 0.35, 1.5, false],
    [16.2, 10.6, 0.35, 1.55, false],
    [4.6, 11.6, 0.45, 1.85, false],
    [14.1, 2.5, 0.32, 1.15, false],
    [16.9, 2.55, 0.32, 1.2, false],
    [14.8, -4.4, 0.4, 1.65, false],
    [17.2, 13.8, 0.4, 1.75, false],
    // Rapid expanding waterfall plunge splash rings around (16.4, -8.55)
    [16.35, -8.55, 0.45, 2.45, true],
    [16.7, -8.35, 0.38, 2.15, true],
    [15.85, -8.7, 0.4, 2.05, true],
    [16.4, -8.1, 0.5, 2.7, true]
  ];
  const ringGeo = new THREE.PlaneGeometry(1, 1);
  ringGeo.rotateX(-Math.PI / 2);

  ringSpecs.forEach(([rx, rz, minR, maxR, isSplash], i) => {
    const rMat = new THREE.MeshBasicMaterial({
      map: tex.rippleRingAlpha,
      color: isSplash ? '#e8fbff' : '#c0f0ff',
      transparent: true,
      opacity: isSplash ? 0.52 : 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const rMesh = new THREE.Mesh(ringGeo, rMat);
    rMesh.position.set(rx, WATER_SHEEN_Y + 0.01 + (isSplash ? 0.004 : 0), rz);
    rMesh.renderOrder = 4;
    waterGroup.add(rMesh);
    rippleRings.push({
      mesh: rMesh,
      mat: rMat,
      phase: i * 0.31,
      speed: isSplash ? 0.62 + (i % 3) * 0.12 : 0.22 + (i % 3) * 0.05,
      minR,
      maxR,
      isSplash
    });
  });

  // F) MULTI-TIER MOSSY CLIFFSIDE WATERFALL (NE Ridge x ∈ [14.5, 20.4], z ∈ [-14.8, -6.5])
  const waterfallGroup = new THREE.Group();
  waterfallGroup.name = 'ThreeTierMossyWaterfall';

  // Stratified mossy basalt cliff shelves rising +3.6m above NE ridge, precisely terraced for 3 clean waterfall lips!
  const cliffShelfSpecs: [number, number, number, number, number, number, number, number][] = [
    // [x, y, z, rx, ry, rz, rotY, moss]
    // Upper headwater cliff wall, flanking canyon peaks (+3.6m) & center Tier-1 lip (top y ≈ 2.86, front z ≈ -13.15)
    [16.55, 2.05, -14.3, 2.55, 1.15, 1.35, 0.08, 0.78],
    [14.1, 2.15, -14.1, 2.2, 2.0, 2.1, 0.62, 0.92],
    [19.1, 2.25, -14.0, 2.35, 2.05, 2.1, -0.42, 0.9],
    [16.8, 2.9, -15.6, 3.1, 1.15, 1.5, 0.18, 0.94],
    // Middle Tier-2 mossy catch-ledge (top y ≈ 1.50, front z ≈ -11.05) + cascade splitter rock + gorge flanks
    [16.5, 0.86, -12.2, 2.45, 0.9, 1.35, 0.06, 0.68],
    [16.5, 1.58, -11.35, 0.58, 0.42, 0.52, 0.48, 0.82],
    [13.6, 1.45, -11.5, 1.75, 1.55, 1.75, 0.85, 0.9],
    [19.4, 1.52, -11.4, 1.85, 1.62, 1.75, -0.7, 0.88],
    // Lower Tier-3 broad plunge shelf (top y ≈ 0.50, front z ≈ -9.55) & plunge-cove boulders
    [16.4, -0.1, -10.45, 2.4, 0.82, 1.05, 0.04, 0.52],
    [13.9, 0.62, -9.8, 1.55, 1.12, 1.45, 1.15, 0.84],
    [18.9, 0.68, -9.7, 1.65, 1.2, 1.5, -0.95, 0.82],
    [19.6, 0.18, -7.8, 1.35, 0.84, 1.3, 0.45, 0.84]
  ];
  cliffShelfSpecs.forEach(([cx, cy, cz, rx, ry, rz, rotY, moss], i) => {
    const shelf = new THREE.Mesh(
      createStratifiedRockGeometry(rx, ry, rz, 6200 + i * 29, moss),
      graniteRockMat
    );
    shelf.position.set(cx, cy, cz);
    shelf.rotation.y = rotY;
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    waterfallGroup.add(shelf);
  });

  // Dual layered waterfall foam materials (inner aerated cascade + outer spray veil)
  const wfOuterTex = tex.waterfallFoamMap.clone();
  wfOuterTex.needsUpdate = true;
  wfOuterTex.repeat.set(1.2, 1.7);

  const waterfallCoreMat = new THREE.MeshStandardMaterial({
    map: tex.waterfallFoamMap,
    color: '#d4f6ff',
    emissive: '#3e8094',
    emissiveIntensity: 0.25,
    transparent: true,
    opacity: 0.86,
    roughness: 0.28,
    metalness: 0.04,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const waterfallSprayMat = new THREE.MeshBasicMaterial({
    map: wfOuterTex,
    color: '#f0fcff',
    transparent: true,
    opacity: 0.44,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false
  });

  // 3 Stepped Waterfall Curtains cleanly arcing over each terraced mossy basalt lip!
  const curtainDefs: {
    x: number;
    y: number;
    z: number;
    topW: number;
    botW: number;
    dropH: number;
    throwZ: number;
    rotY: number;
  }[] = [
    // Tier 1: High mountain crest drop (y: 2.88 -> 1.52, arcing out from z = -13.15 -> -12.10)
    { x: 16.55, y: 2.88, z: -13.15, topW: 1.7, botW: 2.2, dropH: 1.38, throwZ: 1.05, rotY: 0.03 },
    // Tier 2A & 2B: Dual split curtains around mossy splitter rock (y: 1.54 -> 0.50, z = -11.15 -> -10.22)
    { x: 15.72, y: 1.54, z: -11.15, topW: 1.18, botW: 1.62, dropH: 1.04, throwZ: 0.92, rotY: -0.12 },
    { x: 17.22, y: 1.52, z: -11.12, topW: 1.12, botW: 1.55, dropH: 1.02, throwZ: 0.92, rotY: 0.14 },
    // Tier 3: Main wide foaming plunge slamming cleanly into reflective lake (y: 0.53 -> -0.35, z = -9.60 -> -8.48)
    { x: 16.4, y: 0.53, z: -9.6, topW: 2.35, botW: 3.15, dropH: 0.88, throwZ: 1.12, rotY: 0.02 }
  ];

  for (const cd of curtainDefs) {
    const coreGeo = createWaterfallCurtainGeometry(cd.topW, cd.botW, cd.dropH, cd.throwZ);
    const coreMesh = new THREE.Mesh(coreGeo, waterfallCoreMat);
    coreMesh.position.set(cd.x, cd.y, cd.z);
    coreMesh.rotation.y = cd.rotY;
    coreMesh.renderOrder = 4;
    waterfallGroup.add(coreMesh);

    const sprayGeo = createWaterfallCurtainGeometry(
      cd.topW * 1.08,
      cd.botW * 1.14,
      cd.dropH * 1.04,
      cd.throwZ + 0.12
    );
    const sprayMesh = new THREE.Mesh(sprayGeo, waterfallSprayMat);
    sprayMesh.position.set(cd.x, cd.y + 0.03, cd.z + 0.04);
    sprayMesh.rotation.y = cd.rotY;
    sprayMesh.renderOrder = 5;
    waterfallGroup.add(sprayMesh);
  }

  // Stepped catch-pool white-water aprons & churning plunge-pool froth blanket
  const plungeFoamMat = new THREE.MeshBasicMaterial({
    map: tex.mistPuffAlpha,
    color: '#dff8ff',
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const apronSpecs: [number, number, number, number, number][] = [
    [16.55, 2.89, -13.75, 2.1, 1.45],
    [16.5, 1.54, -11.95, 2.75, 1.6],
    [16.4, 0.54, -10.15, 2.85, 1.35],
    [16.4, WATER_SHEEN_Y + 0.018, -8.52, 3.8, 2.6]
  ];
  for (const [ax, ay, az, aw, ad] of apronSpecs) {
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(aw, ad), plungeFoamMat);
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(ax, ay, az);
    apron.renderOrder = 4;
    waterfallGroup.add(apron);
  }

  // G) 28 Animated Rising Translucent Waterfall Mist Puffs (camera-friendly crossed soft cloud puffs)
  interface MistPuffState {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    age: number;
    life: number;
    ox: number;
    oy: number;
    oz: number;
    riseSpeed: number;
    baseScale: number;
    spinSpeed: number;
  }
  const MIST_COUNT = 28;
  const mistGeo = new THREE.PlaneGeometry(1, 1);
  // Crossed 2-plane soft puff so mist looks volumetric from ALL angles without camera billboard math!
  const mistCrossGeo = (() => {
    const g1 = mistGeo;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const addQuad = (rotY: number, tiltX: number) => {
      const b = pos.length / 3;
      const cY = Math.cos(rotY);
      const sY = Math.sin(rotY);
      const cX = Math.cos(tiltX);
      const sX = Math.sin(tiltX);
      const pts: [number, number, number, number][] = [
        [-0.5, -0.5, 0, 0],
        [0.5, -0.5, 1, 0],
        [-0.5, 0.5, 0, 1],
        [0.5, 0.5, 1, 1]
      ];
      for (const [px, py, u, v] of pts) {
        const ty = py * cX;
        const tz = py * sX;
        pos.push(px * cY + tz * sY, ty, -px * sY + tz * cY);
        uv.push(u, v);
      }
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    };
    addQuad(0, 0.15);
    addQuad(Math.PI * 0.5, -0.15);
    g1.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  })();

  const rMist = seededRandom(6311);
  const mistPuffs: MistPuffState[] = [];
  for (let i = 0; i < MIST_COUNT; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: tex.mistPuffAlpha,
      color: '#d8f2ff',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(mistCrossGeo, mat);
    mesh.renderOrder = 6;
    mesh.layers.set(LAYER_NO_REFLECT);
    waterfallGroup.add(mesh);

    const isMidTier = i < 8;
    mistPuffs.push({
      mesh,
      mat,
      age: rMist() * 3.6,
      life: 2.6 + rMist() * 2.1,
      ox: (isMidTier ? 16.45 : 16.38) + (rMist() - 0.5) * (isMidTier ? 2.1 : 3.2),
      oy: isMidTier ? 0.85 + rMist() * 0.65 : WATER_SHEEN_Y + 0.12,
      oz: (isMidTier ? -10.8 : -8.55) + (rMist() - 0.5) * (isMidTier ? 1.2 : 1.7),
      riseSpeed: 0.42 + rMist() * 0.38,
      baseScale: 0.85 + rMist() * 1.15,
      spinSpeed: (rMist() - 0.5) * 0.55
    });
  }
  waterGroup.add(waterfallGroup);

  // H) 18 Floating Birch & Autumn Maple Leaves Physically Drifting Along the Curved Stream Current!
  const streamCurrentCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(16.35, WATER_SHEEN_Y + 0.015, -8.35),
    new THREE.Vector3(16.1, WATER_SHEEN_Y + 0.015, -5.2),
    new THREE.Vector3(15.6, WATER_SHEEN_Y + 0.015, -1.6),
    new THREE.Vector3(15.35, WATER_SHEEN_Y + 0.015, 2.45), // drifts right past the granite stepping stones!
    new THREE.Vector3(16.05, WATER_SHEEN_Y + 0.015, 6.2),
    new THREE.Vector3(17.15, WATER_SHEEN_Y + 0.015, 9.8),
    new THREE.Vector3(14.8, WATER_SHEEN_Y + 0.015, 13.85),
    new THREE.Vector3(9.4, WATER_SHEEN_Y + 0.015, 14.35),
    new THREE.Vector3(4.5, WATER_SHEEN_Y + 0.015, 13.2)
  ]);

  const floatingLeafGeo = (() => {
    const s = new THREE.Shape();
    s.moveTo(0, -0.11);
    s.quadraticCurveTo(0.085, -0.02, 0.06, 0.06);
    s.quadraticCurveTo(0.02, 0.11, 0, 0.13);
    s.quadraticCurveTo(-0.02, 0.11, -0.06, 0.06);
    s.quadraticCurveTo(-0.085, -0.02, 0, -0.11);
    const g = new THREE.ShapeGeometry(s, 4);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  const floatingLeafMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.45,
    metalness: 0.04,
    side: THREE.DoubleSide
  });
  const FLOATING_LEAF_COUNT = 18;
  const floatingLeavesInst = new THREE.InstancedMesh(
    floatingLeafGeo,
    floatingLeafMat,
    FLOATING_LEAF_COUNT
  );
  floatingLeavesInst.renderOrder = 4;
  floatingLeavesInst.layers.set(LAYER_NO_REFLECT);

  interface DriftingLeafState {
    u: number;
    speed: number;
    lateralOffset: number;
    bobPhase: number;
    spinPhase: number;
    scale: number;
  }
  const rLeaf = seededRandom(6421);
  const driftingLeaves: DriftingLeafState[] = [];
  const floatLeafPalette = [
    new THREE.Color('#d89c3b'),
    new THREE.Color('#e2b84c'),
    new THREE.Color('#c4622d'),
    new THREE.Color('#96a84c'),
    new THREE.Color('#d18234')
  ];
  for (let i = 0; i < FLOATING_LEAF_COUNT; i++) {
    driftingLeaves.push({
      u: i / FLOATING_LEAF_COUNT + rLeaf() * 0.04,
      speed: 0.022 + rLeaf() * 0.014,
      lateralOffset: (rLeaf() - 0.5) * 1.45,
      bobPhase: rLeaf() * Math.PI * 2,
      spinPhase: rLeaf() * Math.PI * 2,
      scale: 0.72 + rLeaf() * 0.52
    });
    floatingLeavesInst.setColorAt(i, floatLeafPalette[i % floatLeafPalette.length]);
  }
  if (floatingLeavesInst.instanceColor) floatingLeavesInst.instanceColor.needsUpdate = true;
  waterGroup.add(floatingLeavesInst);

  root.add(waterGroup);

  // =========================================================================
  // 3. CANTILEVERED CEDAR LAKESIDE MEDITATION PIER
  //    x ∈ [9.2, 16.4], z ∈ [9.6, 12.8], y = -0.05
  // =========================================================================
  const pierGroup = new THREE.Group();
  pierGroup.name = 'CedarMeditationPier';

  const pierMinX = 9.2;
  const pierMaxX = 16.4;
  const pierMinZ = 9.6;
  const pierMaxZ = 12.8;
  const pierW = pierMaxX - pierMinX;
  const pierD = pierMaxZ - pierMinZ;
  const pierCX = (pierMinX + pierMaxX) * 0.5;
  const pierCZ = (pierMinZ + pierMaxZ) * 0.5;
  const pierTopY = -0.05;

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

      const wetBand = new THREE.Mesh(wetCollarGeo, materials.matteBlackMetal);
      wetBand.position.set(px, WATER_SHEEN_Y - 0.06, pz);
      pierGroup.add(wetBand);

      const collar = new THREE.Mesh(bronzeCollarGeo, materials.champagneBrass);
      collar.position.set(px, pierTopY - 0.15, pz);
      pierGroup.add(collar);
    }
  }

  // 38 Slatted Warm Cedar Deck Planks
  const plankCount = 38;
  const plankPitch = pierW / plankCount;
  const plankGeo = createBeveledBox(plankPitch - 0.022, 0.046, pierD, 0.008, 0.005);
  const planksInst = new THREE.InstancedMesh(plankGeo, cedarMat, plankCount);
  planksInst.castShadow = true;
  planksInst.receiveShadow = true;
  const rPlank = seededRandom(6101);
  const plankTint = new THREE.Color();
  for (let i = 0; i < plankCount; i++) {
    dummy.position.set(pierMinX + (i + 0.5) * plankPitch, pierTopY - 0.023, pierCZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    planksInst.setMatrixAt(i, dummy.matrix);
    const v = 0.9 + rPlank() * 0.18;
    plankTint.setRGB(v, v * 0.97, v * 0.93);
    planksInst.setColorAt(i, plankTint);
  }
  planksInst.instanceMatrix.needsUpdate = true;
  if (planksInst.instanceColor) planksInst.instanceColor.needsUpdate = true;
  pierGroup.add(planksInst);

  // Fascia trim + recessed perimeter amber LED strip reflecting directly on real-time lake!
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

  // 2 Warm-lit descending cedar steps from gym SE basalt corner
  for (const st of [
    { z: 8.65, yTop: -0.016, depth: 0.62 },
    { z: 9.28, yTop: -0.034, depth: 0.64 }
  ]) {
    const stepTread = new THREE.Mesh(
      createBeveledBox(1.88, 0.052, st.depth, 0.012, 0.006),
      cedarMat
    );
    stepTread.position.set(10.28, st.yTop - 0.026, st.z);
    stepTread.castShadow = true;
    stepTread.receiveShadow = true;
    pierGroup.add(stepTread);

    const stepRiser = new THREE.Mesh(
      new THREE.BoxGeometry(1.74, 0.34, st.depth - 0.08),
      weatheredCedarMat
    );
    stepRiser.position.set(10.28, st.yTop - 0.22, st.z);
    pierGroup.add(stepRiser);

    const stepLed = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.018, 0.022), pierLedMat);
    stepLed.position.set(10.28, st.yTop - 0.058, st.z + st.depth * 0.45);
    pierGroup.add(stepLed);
  }

  // Woven linen zabuton/zafu meditation cushions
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
    const matGeo = createBeveledBox(0.76, 0.76, 0.055, 0.09, 0.018);
    matGeo.rotateX(Math.PI / 2);
    const matMesh = new THREE.Mesh(matGeo, darkLinenMat);
    matMesh.position.y = 0.028;
    cg.add(matMesh);

    const zafu = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.01, 0.0),
          new THREE.Vector2(0.17, 0.0),
          new THREE.Vector2(0.22, 0.03),
          new THREE.Vector2(0.23, 0.075),
          new THREE.Vector2(0.2, 0.118),
          new THREE.Vector2(0.12, 0.138),
          new THREE.Vector2(0.0, 0.132)
        ],
        24
      ),
      warmLinenMat
    );
    zafu.position.y = 0.052;
    cg.add(zafu);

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

  // Rolled sage yoga mat
  const yogaMatRoll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.075, 0.68, 18),
    new THREE.MeshStandardMaterial({ color: '#475e4b', roughness: 0.78, metalness: 0.02 })
  );
  yogaMatRoll.rotation.z = Math.PI / 2;
  yogaMatRoll.rotation.y = 0.18;
  yogaMatRoll.position.set(11.15, pierTopY + 0.075, 10.32);
  yogaMatRoll.castShadow = true;
  pierGroup.add(yogaMatRoll);
  for (const sx of [-0.18, 0.18]) {
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.077, 0.008, 8, 18),
      materials.smokedWalnut
    );
    strap.rotation.y = Math.PI / 2 + 0.18;
    strap.position.set(
      11.15 + Math.cos(0.18) * sx,
      pierTopY + 0.075,
      10.32 - Math.sin(0.18) * sx
    );
    pierGroup.add(strap);
  }

  // Cedar tea table with cast-iron kettle & ceramic matcha cups
  const teaTable = new THREE.Group();
  teaTable.position.set(12.9, pierTopY, 10.72);
  const tableTop = new THREE.Mesh(createBeveledBox(0.92, 0.042, 0.56, 0.024, 0.008), cedarMat);
  tableTop.position.y = 0.24;
  teaTable.add(tableTop);
  for (const sx of [-0.38, 0.38]) {
    const leg = new THREE.Mesh(
      createBeveledBox(0.052, 0.23, 0.48, 0.01, 0.006),
      weatheredCedarMat
    );
    leg.position.set(sx, 0.115, 0);
    teaTable.add(leg);
  }
  const tray = new THREE.Mesh(
    createBeveledBox(0.46, 0.016, 0.32, 0.02, 0.004),
    materials.honedBasalt
  );
  tray.position.set(0, 0.268, 0);
  teaTable.add(tray);

  const kettle = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.068, 0.0),
        new THREE.Vector2(0.088, 0.032),
        new THREE.Vector2(0.085, 0.072),
        new THREE.Vector2(0.055, 0.095),
        new THREE.Vector2(0.045, 0.102),
        new THREE.Vector2(0.016, 0.115),
        new THREE.Vector2(0.0, 0.12)
      ],
      18
    ),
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

  const cupMat = new THREE.MeshStandardMaterial({ color: '#d8d2c4', roughness: 0.45, metalness: 0.05 });
  const teaMat = new THREE.MeshStandardMaterial({ color: '#4c6e3b', roughness: 0.18, metalness: 0.04 });
  for (const [cx, cz] of [
    [0.11, -0.05],
    [0.11, 0.065]
  ] as [number, number][]) {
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

  // Carved Granite Tōrō Stone Lantern casting warm reflection across lake!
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
  const toroBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.29, 0.12, 6), toroStoneMat);
  toroBase.position.y = 0.06;
  toroGroup.add(toroBase);
  const toroPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.145, 0.56, 6), toroStoneMat);
  toroPillar.position.y = 0.4;
  toroGroup.add(toroPillar);
  const toroMid = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, 0.1, 6), toroStoneMat);
  toroMid.position.y = 0.72;
  toroGroup.add(toroMid);
  const toroCore = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.24, 12), lanternGlowMat);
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
  const toroRoof = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.36, 0.0),
        new THREE.Vector2(0.34, 0.035),
        new THREE.Vector2(0.24, 0.095),
        new THREE.Vector2(0.12, 0.17),
        new THREE.Vector2(0.07, 0.19),
        new THREE.Vector2(0.055, 0.23),
        new THREE.Vector2(0.072, 0.26),
        new THREE.Vector2(0.0, 0.34)
      ],
      6
    ),
    toroStoneMat
  );
  toroRoof.position.y = 1.01;
  toroGroup.add(toroRoof);
  enableShadows(toroGroup, true, true);
  pierGroup.add(toroGroup);

  const lanternLight = new THREE.PointLight('#ffbd6b', 10.2, 14.5, 1.6);
  lanternLight.position.set(15.65, pierTopY + 0.96, 10.15);
  pierGroup.add(lanternLight);

  root.add(pierGroup);

  // =========================================================================
  // 4. NATURAL GRANITE STEPPING-STONE CROSSING & EAST MOSSY OUTCROP
  // =========================================================================
  const crossingGroup = new THREE.Group();
  crossingGroup.name = 'SteppingStoneCrossing';

  const eastLanding = new THREE.Mesh(
    createIrregularFlagstoneGeometry(0.72, 0.88, 0.36, 8, 7101),
    flagstoneMat
  );
  eastLanding.position.set(11.98, -0.22, 2.5);
  eastLanding.castShadow = true;
  eastLanding.receiveShadow = true;
  crossingGroup.add(eastLanding);

  const steppingCoords: [number, number, number, number][] = [
    [13.15, 2.38, 0.45, 0.37],
    [14.0, 2.64, 0.49, 0.41],
    [14.88, 2.4, 0.46, 0.38],
    [15.72, 2.62, 0.52, 0.42],
    [16.58, 2.42, 0.47, 0.37],
    [17.42, 2.6, 0.49, 0.4],
    [18.22, 2.46, 0.54, 0.43]
  ];
  steppingCoords.forEach(([sx, sz, rx, rz], i) => {
    const stone = new THREE.Mesh(
      createIrregularFlagstoneGeometry(rx, rz, 0.48, 7 + (i % 3), 7200 + i * 23),
      flagstoneMat
    );
    stone.position.set(sx, -0.39, sz);
    stone.rotation.y = i * 0.78;
    stone.castShadow = true;
    stone.receiveShadow = true;
    crossingGroup.add(stone);
  });

  // Zen stone cairn on mossy outcrop (19.95, 2.35)
  const cairnBaseY = sampleTerrain(19.95, 2.35).y;
  const cairnGroup = new THREE.Group();
  cairnGroup.position.set(19.95, cairnBaseY, 2.35);
  let cy = 0;
  for (let i = 0; i < 4; i++) {
    const r = 0.24 - i * 0.045;
    const h = 0.1 - i * 0.014;
    const pebble = new THREE.Mesh(
      createStratifiedRockGeometry(r, h, r * 0.88, 7300 + i * 17, i === 0 ? 0.55 : 0.0),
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
  // 5. NATURAL IRREGULAR FLAGSTONE ARRIVAL PATH & ENHANCED CAMPFIRE SANCTUARY
  // =========================================================================
  const pathCampGroup = new THREE.Group();
  pathCampGroup.name = 'ArrivalPathAndCampfireSanctuary';

  // Honed dark-slate entrance threshold
  const entryThreshold = new THREE.Mesh(
    createBeveledBox(3.75, 0.08, 0.54, 0.025, 0.01),
    flagstoneMat
  );
  entryThreshold.position.set(-6.5, -0.056, 8.61);
  entryThreshold.receiveShadow = true;
  entryThreshold.castShadow = true;
  pathCampGroup.add(entryThreshold);

  // Organic varied cleaved dark-slate flagstones (40 irregular varied shapes + pebble edge gravel!)
  const rFlag = seededRandom(8109);
  const irregularFlagstones: [number, number, number, number, number][] = [
    // Main arrival path (x ∈ [-8.3, -4.7], z ∈ [9.1, 16.5]) — organic mix of large, medium & filler slabs
    [-7.65, 9.35, 0.66, 0.42, 0.18],
    [-6.15, 9.42, 0.78, 0.44, -0.11],
    [-5.05, 9.28, 0.42, 0.34, 0.28],
    [-7.82, 10.12, 0.48, 0.38, -0.22],
    [-6.78, 10.18, 0.64, 0.46, 0.09],
    [-5.48, 10.14, 0.68, 0.44, -0.16],
    [-7.42, 10.94, 0.74, 0.44, 0.14],
    [-6.05, 11.02, 0.54, 0.4, -0.24],
    [-5.08, 10.96, 0.46, 0.38, 0.19],
    [-7.78, 11.78, 0.52, 0.42, -0.12],
    [-6.62, 11.82, 0.72, 0.46, 0.07],
    [-5.35, 11.78, 0.62, 0.44, -0.18],
    [-7.48, 12.64, 0.68, 0.45, 0.11],
    [-6.12, 12.68, 0.66, 0.44, -0.09],
    [-5.04, 12.58, 0.44, 0.36, 0.26],
    [-7.76, 13.48, 0.56, 0.4, -0.21],
    [-6.64, 13.54, 0.7, 0.46, 0.13],
    [-5.36, 13.48, 0.66, 0.44, -0.14],
    [-7.44, 14.36, 0.76, 0.45, 0.05],
    [-6.02, 14.42, 0.58, 0.42, -0.17],
    [-5.02, 14.34, 0.48, 0.36, 0.22],
    [-7.72, 15.22, 0.58, 0.42, -0.08],
    [-6.56, 15.28, 0.72, 0.46, 0.15],
    [-5.32, 15.22, 0.64, 0.44, -0.12],
    [-7.35, 16.12, 0.74, 0.44, 0.09],
    [-5.88, 16.16, 0.76, 0.46, -0.14],
    // Organic filler accent stones nested in mossy gaps
    [-6.85, 9.58, 0.28, 0.24, 0.42],
    [-5.88, 10.58, 0.26, 0.22, -0.35],
    [-7.18, 12.16, 0.28, 0.22, 0.52],
    [-5.78, 13.04, 0.26, 0.24, -0.44],
    [-7.02, 14.84, 0.28, 0.24, 0.32],
    [-5.65, 15.72, 0.26, 0.22, -0.28],
    // Winding West branch leading into Sunken Campfire Sanctuary
    [-8.52, 12.42, 0.52, 0.4, 0.18],
    [-9.26, 12.26, 0.48, 0.38, -0.22],
    [-9.96, 12.52, 0.54, 0.42, 0.14],
    [-10.68, 12.34, 0.5, 0.4, -0.16],
    [-11.24, 12.46, 0.44, 0.38, 0.24]
  ];

  const flagstoneTints = ['#7e8892', '#8f98a2', '#6f7984', '#868d94', '#76828a'];
  irregularFlagstones.forEach(([fx, fz, rx, rz, rot], i) => {
    const stoneMat = flagstoneMat.clone();
    stoneMat.color.set(flagstoneTints[i % flagstoneTints.length]);
    const slab = new THREE.Mesh(
      createIrregularFlagstoneGeometry(rx, rz, 0.072, 5 + (i % 5), 8200 + i * 31),
      stoneMat
    );
    const gy = sampleTerrain(fx, fz).y;
    slab.position.set(fx, Math.max(gy + 0.022, -0.064) + (rFlag() - 0.5) * 0.008, fz);
    slab.rotation.y = rot;
    slab.receiveShadow = true;
    slab.castShadow = true;
    pathCampGroup.add(slab);
  });

  // Fine alpine pebble borders lining the flagstone path edges (InstancedMesh — 120 small pebbles)
  const pathPebbleGeo = new THREE.DodecahedronGeometry(0.055, 0);
  const pathPebbleMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 });
  const pathPebblesInst = new THREE.InstancedMesh(pathPebbleGeo, pathPebbleMat, 120);
  pathPebblesInst.layers.set(LAYER_NO_REFLECT);
  const pCol = new THREE.Color();
  for (let i = 0; i < 120; i++) {
    const isBranch = i >= 92;
    const side = i % 2 === 0 ? -1 : 1;
    let px: number;
    let pz: number;
    if (isBranch) {
      px = lerp(-11.2, -8.3, rFlag());
      pz = 12.4 + side * (0.58 + rFlag() * 0.34);
    } else {
      px = -6.5 + side * (1.78 + rFlag() * 0.42);
      pz = lerp(8.9, 16.5, rFlag());
    }
    const gy = sampleTerrain(px, pz).y;
    dummy.position.set(px, gy + 0.015, pz);
    dummy.rotation.set(rFlag() * 3, rFlag() * 3, rFlag() * 3);
    dummy.scale.set(0.7 + rFlag() * 1.1, 0.35 + rFlag() * 0.35, 0.7 + rFlag() * 1.1);
    dummy.updateMatrix();
    pathPebblesInst.setMatrixAt(i, dummy.matrix);
    const v = 0.28 + rFlag() * 0.24;
    pCol.setRGB(v, v * 1.03, v * 1.06);
    pathPebblesInst.setColorAt(i, pCol);
  }
  pathPebblesInst.instanceMatrix.needsUpdate = true;
  if (pathPebblesInst.instanceColor) pathPebblesInst.instanceColor.needsUpdate = true;
  pathCampGroup.add(pathPebblesInst);

  // 10 Carved Basalt Stone Path Lantern Bollards
  const buildStoneBollard = (): THREE.Group => {
    const bg = new THREE.Group();
    const plinth = new THREE.Mesh(createBeveledBox(0.19, 0.05, 0.19, 0.015, 0.006), darkSlateMat);
    plinth.position.y = 0.025;
    bg.add(plinth);
    const lowerBody = new THREE.Mesh(createBeveledBox(0.145, 0.28, 0.145, 0.012, 0.006), darkSlateMat);
    lowerBody.position.y = 0.18;
    bg.add(lowerBody);
    const glowCore = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.11, 12), bollardGlowMat);
    glowCore.position.y = 0.375;
    bg.add(glowCore);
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

  const arrivalLight = new THREE.PointLight('#ffca85', 5.2, 12.5, 1.7);
  arrivalLight.position.set(-6.5, 1.25, 12.4);
  pathCampGroup.add(arrivalLight);

  // --- ENHANCED SUNKEN CAMPFIRE SANCTUARY (x = -14.8, z = 12.4) ---
  const campfireGroup = new THREE.Group();
  campfireGroup.position.set(CAMPFIRE_X, -0.18, CAMPFIRE_Z);
  campfireGroup.name = 'EnhancedCampfireSanctuary';

  const terraceDisc = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 3.52, 0.14, 36), flagstoneMat);
  terraceDisc.position.y = -0.07;
  terraceDisc.receiveShadow = true;
  campfireGroup.add(terraceDisc);

  const terraceInlay = new THREE.Mesh(new THREE.RingGeometry(1.42, 1.48, 36), materials.champagneBrass);
  terraceInlay.rotation.x = -Math.PI / 2;
  terraceInlay.position.y = 0.003;
  campfireGroup.add(terraceInlay);

  const curbArcShape = new THREE.Shape();
  curbArcShape.absarc(0, 0, 3.74, 0.42, Math.PI * 2 - 0.42, false);
  curbArcShape.absarc(0, 0, 3.4, Math.PI * 2 - 0.42, 0.42, true);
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

  const campStep1 = new THREE.Mesh(createBeveledBox(0.54, 0.07, 1.95, 0.02, 0.008), flagstoneMat);
  campStep1.position.set(3.48, 0.08, 0);
  campStep1.receiveShadow = true;
  campfireGroup.add(campStep1);
  const campStep2 = new THREE.Mesh(createBeveledBox(0.54, 0.06, 1.85, 0.02, 0.008), flagstoneMat);
  campStep2.position.set(2.96, 0.03, 0);
  campStep2.receiveShadow = true;
  campfireGroup.add(campStep2);

  // Stacked Natural Stone Fire-Ring Hearth (inner dark basin + 18 stacked river/granite hearth stones)
  const hearthBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.92, 0.96, 0.22, 24),
    darkSlateMat
  );
  hearthBase.position.y = 0.11;
  hearthBase.receiveShadow = true;
  campfireGroup.add(hearthBase);

  const rHearth = seededRandom(8451);
  for (let tier = 0; tier < 2; tier++) {
    const count = 11;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + tier * (Math.PI / count);
      const rad = 0.86 - tier * 0.03;
      const hs = new THREE.Mesh(
        createStratifiedRockGeometry(
          0.25 + rHearth() * 0.06,
          0.14 + rHearth() * 0.03,
          0.21 + rHearth() * 0.05,
          8460 + tier * 20 + i,
          0.0
        ),
        graniteRockMat
      );
      hs.position.set(Math.cos(a) * rad, 0.14 + tier * 0.21, Math.sin(a) * rad);
      hs.rotation.y = -a + (rHearth() - 0.5) * 0.35;
      hs.castShadow = true;
      hs.receiveShadow = true;
      campfireGroup.add(hs);
    }
  }

  // Pulsing Glowing Ember Bed (26 coals)
  const rEmber = seededRandom(8505);
  const lavaGeo = new THREE.DodecahedronGeometry(0.095, 0);
  const lavaRocksInst = new THREE.InstancedMesh(lavaGeo, emberCoalMat, 26);
  const lavaTint = new THREE.Color();
  for (let i = 0; i < 26; i++) {
    const rad = Math.sqrt(rEmber()) * 0.62;
    const ang = rEmber() * Math.PI * 2;
    dummy.position.set(
      Math.cos(ang) * rad,
      0.22 + (1 - rad) * 0.09 + rEmber() * 0.04,
      Math.sin(ang) * rad
    );
    dummy.rotation.set(rEmber() * 3, rEmber() * 3, rEmber() * 3);
    dummy.scale.set(0.72 + rEmber() * 0.68, 0.55 + rEmber() * 0.45, 0.72 + rEmber() * 0.68);
    dummy.updateMatrix();
    lavaRocksInst.setMatrixAt(i, dummy.matrix);
    const heat = 0.68 + rEmber() * 0.55;
    lavaTint.setRGB(heat, heat * 0.5, heat * 0.18);
    lavaRocksInst.setColorAt(i, lavaTint);
  }
  lavaRocksInst.instanceMatrix.needsUpdate = true;
  if (lavaRocksInst.instanceColor) lavaRocksInst.instanceColor.needsUpdate = true;
  campfireGroup.add(lavaRocksInst);

  // 6 Realistic Crisscrossed Charred Firewood Logs (bark outside + glowing orange-charred tips!)
  const charWoodMat = new THREE.MeshStandardMaterial({
    map: tex.pineBarkMap,
    bumpMap: tex.pineBarkBump,
    bumpScale: 0.03,
    color: '#2c1e16',
    emissive: '#6e1b04',
    emissiveIntensity: 0.55,
    roughness: 0.94
  });
  for (let l = 0; l < 6; l++) {
    const ang = l * (Math.PI / 3) + 0.22;
    const log = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.068, 0.84, 9),
      charWoodMat
    );
    log.position.set(Math.cos(ang) * 0.18, 0.36 + (l % 2) * 0.06, Math.sin(ang) * 0.18);
    log.rotation.set(0.62 + (l % 2) * 0.12, ang, 0.24);
    log.castShadow = true;
    campfireGroup.add(log);
  }

  // Multi-Layer Flickering Warm Flames (7 sculpted flame tongues leaning in live windField)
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
  const flameGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.14, 0.07),
      new THREE.Vector2(0.17, 0.22),
      new THREE.Vector2(0.12, 0.46),
      new THREE.Vector2(0.055, 0.74),
      new THREE.Vector2(0.0, 1.0)
    ],
    12
  );
  const flameDefs: [number, number, number, number, string, number, number][] = [
    [0.0, 0.0, 1.15, 0.92, '#fff2b2', 0.95, 7.4],
    [0.09, -0.06, 1.25, 1.02, '#ff981e', 0.84, 6.2],
    [-0.11, 0.07, 1.2, 0.96, '#ff8514', 0.82, 6.8],
    [0.04, 0.12, 1.08, 0.84, '#ffaa28', 0.78, 8.1],
    [-0.08, -0.11, 1.12, 0.88, '#ff6810', 0.76, 7.1],
    [0.14, 0.05, 0.96, 0.76, '#ff4508', 0.68, 8.9],
    [-0.02, -0.02, 1.5, 1.16, '#ff480a', 0.48, 5.4]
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
    fMesh.position.set(fx, 0.3, fz);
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

  // 32 Rising Spiraling Spark Embers swept downwind by windField!
  interface SparkState {
    age: number;
    life: number;
    baseRadius: number;
    angle: number;
    riseSpeed: number;
    swirlSpeed: number;
    scale: number;
  }
  const SPARK_COUNT = 32;
  const sparkGeo = new THREE.OctahedronGeometry(0.023, 0);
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
  sparksInst.layers.set(LAYER_NO_REFLECT);
  const rSpark = seededRandom(8707);
  const sparks: SparkState[] = [];
  const initSparkColor = new THREE.Color(2.4, 1.2, 0.25);
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparks.push({
      age: rSpark() * 2.8,
      life: 1.9 + rSpark() * 1.8,
      baseRadius: 0.06 + rSpark() * 0.34,
      angle: rSpark() * Math.PI * 2,
      riseSpeed: 0.68 + rSpark() * 0.56,
      swirlSpeed: (rSpark() > 0.5 ? 1 : -1) * (1.2 + rSpark() * 1.5),
      scale: 0.65 + rSpark() * 0.95
    });
    sparksInst.setColorAt(i, initSparkColor);
  }
  if (sparksInst.instanceColor) sparksInst.instanceColor.needsUpdate = true;
  campfireGroup.add(sparksInst);

  // 18 Translucent Curling Woodsmoke Wisps drifting smoothly downwind!
  interface SmokeWispState {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    age: number;
    life: number;
    ox: number;
    oz: number;
    riseSpeed: number;
    swirlPhase: number;
    baseScale: number;
  }
  const SMOKE_COUNT = 18;
  const smokeWisps: SmokeWispState[] = [];
  const rSmoke = seededRandom(8788);
  for (let i = 0; i < SMOKE_COUNT; i++) {
    const sMat = new THREE.MeshBasicMaterial({
      map: tex.mistPuffAlpha,
      color: '#b8b6bc',
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const sMesh = new THREE.Mesh(mistCrossGeo, sMat);
    sMesh.renderOrder = 6;
    sMesh.layers.set(LAYER_NO_REFLECT);
    campfireGroup.add(sMesh);
    smokeWisps.push({
      mesh: sMesh,
      mat: sMat,
      age: (i / SMOKE_COUNT) * 4.4,
      life: 3.8 + rSmoke() * 1.8,
      ox: (rSmoke() - 0.5) * 0.28,
      oz: (rSmoke() - 0.5) * 0.28,
      riseSpeed: 0.58 + rSmoke() * 0.24,
      swirlPhase: rSmoke() * Math.PI * 2,
      baseScale: 0.42 + rSmoke() * 0.36
    });
  }

  const campfireLight = new THREE.PointLight('#ff8c38', 19.0, 17.5, 1.55);
  campfireLight.position.set(0, 1.14, 0);
  campfireGroup.add(campfireLight);

  // 3 Curved Sculpted Cedar Log Benches encircling the hearth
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
    seatMesh.position.y = 0.44;
    bg.add(seatMesh);

    for (const frac of [0.22, 0.78]) {
      const a = startAng + arcSpan * frac;
      const midR = (rInner + rOuter) * 0.5;
      const leg = new THREE.Mesh(createBeveledBox(0.38, 0.3, 0.2, 0.02, 0.008), darkSlateMat);
      leg.position.set(Math.cos(a) * midR, 0.15, Math.sin(a) * midR);
      leg.rotation.y = -a;
      bg.add(leg);
    }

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
  campfireGroup.add(buildCurvedCedarBench(1.22, 1.18, true));
  campfireGroup.add(buildCurvedCedarBench(2.74, 1.18, false));
  campfireGroup.add(buildCurvedCedarBench(4.28, 1.16, true));

  pathCampGroup.add(campfireGroup);
  root.add(pathCampGroup);

  // =========================================================================
  // 6. 34 HERO SCULPTED BRANCHED FOREST TREES (ZERO CONES! ZERO TOY SPHERES!)
  //    24 Soaring Alpine Pines/Cedars (7.5m-16.5m) + ~2,650 Feathery Boughs
  //    10 Graceful White Birches & Autumn Mountain Maples (6.0m-10.5m) + ~1,450 Leaf Sprigs
  // =========================================================================
  const forestGroup = new THREE.Group();
  forestGroup.name = 'AlphaCutoutBranchedAlpineForest';

  // ---- A) 24 SOARING BRANCHED ALPINE PINES / CEDARS ----
  // [x, z, height] framing N (z ∈ [-16.8,-9.6]), W (x ∈ [-20.8,-13.4]), NW & NE cliff ridge!
  const pineSpecs: [number, number, number][] = [
    // Hero North Alpine Forest Backdrop (tallest 13.5m - 16.5m giants behind gym!)
    [-19.2, -15.6, 15.6],
    [-16.2, -16.1, 16.4],
    [-13.0, -15.1, 13.2],
    [-9.8, -16.0, 15.8],
    [-6.6, -14.3, 11.4],
    [-3.6, -16.2, 16.2],
    [-0.4, -14.6, 12.6],
    [2.6, -16.0, 15.0],
    [5.8, -14.4, 11.8],
    [8.8, -15.8, 14.4],
    [11.6, -14.2, 11.2],
    // Mid-tier foreground North edge pines (7.8m - 10.6m)
    [-14.6, -11.4, 9.6],
    [-8.2, -11.1, 8.6],
    [-1.4, -11.2, 8.2],
    [5.2, -11.3, 9.1],
    [10.8, -11.0, 8.4],
    // North-East Cliff Waterfall Gorge Pines (crowning the +3.6m waterfall rocks!)
    [14.2, -15.9, 13.4],
    [19.4, -15.2, 12.8],
    [20.1, -11.4, 9.8],
    // West Alpine Forest Escarpment (x ∈ [-20.6, -13.8])
    [-20.1, -11.2, 14.8],
    [-18.8, -7.2, 12.4],
    [-20.0, -3.2, 15.2],
    [-19.5, 1.8, 12.8],
    [-19.6, 7.6, 11.2]
  ];

  // Plus 2 sheltering pines behind far SW campfire berm & 1 sculptural dwarf bonsai pine on East outcrop
  const extraPineSpecs: [number, number, number][] = [
    [-19.8, 13.8, 9.4],
    [20.15, 1.35, 2.25] // low sculptural alpine pine on East outcrop (zero view obstruction!)
  ];

  interface LimbInstance {
    matrix: THREE.Matrix4;
  }
  interface BoughInstance {
    matrix: THREE.Matrix4;
    color: THREE.Color;
  }
  const pineLimbInstances: LimbInstance[] = [];
  const pineBoughInstances: BoughInstance[] = [];

  const upVec = new THREE.Vector3(0, 1, 0);
  const tmpQuat = new THREE.Quaternion();
  const tmpQuat2 = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();

  // Calibrated alpine spruce-to-sunlit-moss palette (multiplied in linear space with pineBoughMap!)
  const pineColDeep = new THREE.Color('#31614a');
  const pineColMid = new THREE.Color('#477f5c');
  const pineColSun = new THREE.Color('#669f68');
  const pineColTip = new THREE.Color('#82b578');

  const allPines = [...pineSpecs, ...extraPineSpecs];
  allPines.forEach(([px, pz, height], treeIdx) => {
    const rand = seededRandom(9200 + treeIdx * 43);
    const isDwarf = height < 3.5;
    const gy = sampleTerrain(px, pz).y;
    const baseY = gy - (isDwarf ? 0.08 : 0.18);
    const baseRadius = isDwarf ? 0.095 : clamp(height * (0.025 + rand() * 0.006), 0.19, 0.42);

    // 1. Sculpted furrowed-bark trunk with 5 flared buttress roots gripping soil!
    const trunkGeo = createSculptedPineTrunkGeometry(height * 0.96, baseRadius, 9300 + treeIdx * 19);
    const trunkMesh = new THREE.Mesh(trunkGeo, pineBarkMat);
    trunkMesh.position.set(px, baseY, pz);
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    forestGroup.add(trunkMesh);

    // 2. Angled primary woody bough limbs + layered drooping feathery alpha-cutout bough sprays!
    const whorlCount = isDwarf ? 4 : Math.round(lerp(8, 15, clamp((height - 7.5) / 9.0, 0, 1)));
    const crownStart = isDwarf ? 0.28 : 0.17;
    const crownEnd = 0.96;
    const maxSpread = isDwarf ? 0.92 : height * (0.21 + rand() * 0.045);

    for (let w = 0; w < whorlCount; w++) {
      const frac = whorlCount > 1 ? w / (whorlCount - 1) : 0.5;
      const tierY = baseY + height * lerp(crownStart, crownEnd, frac);
      // Natural irregular alpine conifer silhouette (full lower-mid skirt, organic tiered gaps, graceful spire!)
      const env = Math.pow(1 - frac * 0.86, 0.78) * (0.86 + 0.22 * Math.sin(w * 2.4 + treeIdx));
      const tierReach = maxSpread * env;
      const limbsInWhorl = isDwarf
        ? 4
        : Math.max(3, Math.round(lerp(6, 3, frac) + (rand() > 0.5 ? 1 : 0)));
      const whorlBaseAng = w * 2.39996 + rand() * 0.45; // golden-angle spiral distribution

      for (let b = 0; b < limbsInWhorl; b++) {
        const yaw = whorlBaseAng + (b / limbsInWhorl) * Math.PI * 2 + (rand() - 0.5) * 0.32;
        const limbLen = tierReach * (0.78 + rand() * 0.38);
        // Lower boughs droop gracefully (-14°..-24°), mid spread out, upper reach gently upward (+10°..+24°)
        const pitch = lerp(-0.34, 0.36, frac) + (rand() - 0.5) * 0.16;

        const dirX = Math.sin(yaw) * Math.cos(pitch);
        const dirY = Math.sin(pitch);
        const dirZ = Math.cos(yaw) * Math.cos(pitch);

        // Woody primary branch cylinder instance (tapered limb skeleton visible under canopy!)
        if (!isDwarf && limbLen > 0.48 && w < whorlCount - 1) {
          tmpDir.set(dirX, dirY, dirZ).normalize();
          const limbR = baseRadius * lerp(0.24, 0.08, frac);
          const woodLen = limbLen * 0.78;
          tmpPos.set(
            px + dirX * woodLen * 0.5,
            tierY + dirY * woodLen * 0.5,
            pz + dirZ * woodLen * 0.5
          );
          tmpQuat.setFromUnitVectors(upVec, tmpDir);
          tmpScale.set(limbR, woodLen, limbR);
          const mat4 = new THREE.Matrix4().compose(tmpPos, tmpQuat, tmpScale);
          pineLimbInstances.push({ matrix: mat4 });
        }

        // Attach 2 to 3 layered feathery alpha-cutout bough cards along each limb!
        const cardsAlongLimb = isDwarf ? 2 : frac < 0.55 ? 3 : 2;
        for (let c = 0; c < cardsAlongLimb; c++) {
          const along = lerp(0.14, 0.68, c / (cardsAlongLimb - 1));
          const cardX = px + dirX * limbLen * along;
          const cardY = tierY + dirY * limbLen * along + (rand() - 0.5) * 0.14;
          const cardZ = pz + dirZ * limbLen * along;

          const cardYaw = yaw + (c === 1 ? (rand() - 0.5) * 0.55 : (rand() - 0.5) * 0.28);
          const cardPitch = -pitch * 0.85 + lerp(0.22, -0.18, frac) + (rand() - 0.5) * 0.18;
          const cardRoll = (rand() - 0.5) * 0.42;

          const boughScale =
            clamp(limbLen * lerp(0.76, 0.56, along), 0.58, 2.35) * (0.85 + rand() * 0.3);

          const euler = new THREE.Euler(cardPitch, cardYaw, cardRoll, 'YXZ');
          tmpQuat2.setFromEuler(euler);
          tmpPos.set(cardX, cardY, cardZ);
          tmpScale.set(boughScale * 0.96, boughScale * 0.92, boughScale);

          // Rich sunlit-vs-shaded botanical gradient: deep interior spruce -> sunlit upper/outer moss!
          const col = new THREE.Color();
          const sunExposure = clamp(frac * 0.68 + along * 0.34 + (rand() - 0.5) * 0.22, 0, 1);
          if (sunExposure < 0.45) {
            col.copy(pineColDeep).lerp(pineColMid, sunExposure / 0.45);
          } else if (sunExposure < 0.82) {
            col.copy(pineColMid).lerp(pineColSun, (sunExposure - 0.45) / 0.37);
          } else {
            col.copy(pineColSun).lerp(pineColTip, (sunExposure - 0.82) / 0.18);
          }
          // Subtle warm sunlit side (+X, +Z key light direction)
          const sunDot = dirX * 0.6 + dirZ * 0.6;
          col.multiplyScalar(lerp(0.84, 1.14, clamp(sunDot * 0.5 + 0.5, 0, 1)));

          pineBoughInstances.push({
            matrix: new THREE.Matrix4().compose(tmpPos, tmpQuat2, tmpScale),
            color: col
          });
        }
      }
    }

    // Feathered upward alpine crown leader tufts at spire apex (ZERO rigid cone tip!)
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + rand() * 0.4;
      const apexScale = isDwarf ? 0.55 : clamp(height * 0.095, 0.75, 1.35);
      const euler = new THREE.Euler(-0.78 + (rand() - 0.5) * 0.15, a, (rand() - 0.5) * 0.25, 'YXZ');
      tmpQuat2.setFromEuler(euler);
      tmpPos.set(px, baseY + height * 0.93, pz);
      tmpScale.set(apexScale * 0.75, apexScale * 0.85, apexScale);
      pineBoughInstances.push({
        matrix: new THREE.Matrix4().compose(tmpPos, tmpQuat2, tmpScale),
        color: pineColSun.clone().lerp(pineColTip, rand() * 0.65)
      });
    }
  });

  // Batch all woody pine limbs into 1 InstancedMesh
  const limbUnitGeo = new THREE.CylinderGeometry(0.36, 1.0, 1.0, 6);
  const pineLimbsInst = new THREE.InstancedMesh(limbUnitGeo, pineBarkMat, pineLimbInstances.length);
  pineLimbsInst.castShadow = true;
  pineLimbsInst.receiveShadow = true;
  pineLimbInstances.forEach((inst, i) => pineLimbsInst.setMatrixAt(i, inst.matrix));
  pineLimbsInst.instanceMatrix.needsUpdate = true;
  forestGroup.add(pineLimbsInst);

  // Batch ALL ~2,650 feathery alpha-cutout pine bough cards into 1 GPU-wind-animated InstancedMesh!
  const archedPineBoughGeo = createArchedPineBoughGeometry();
  const pineBoughsInst = new THREE.InstancedMesh(
    archedPineBoughGeo,
    pineBoughMat,
    pineBoughInstances.length
  );
  pineBoughsInst.castShadow = false;
  pineBoughsInst.receiveShadow = true;
  pineBoughInstances.forEach((inst, i) => {
    pineBoughsInst.setMatrixAt(i, inst.matrix);
    pineBoughsInst.setColorAt(i, inst.color);
  });
  pineBoughsInst.instanceMatrix.needsUpdate = true;
  if (pineBoughsInst.instanceColor) pineBoughsInst.instanceColor.needsUpdate = true;
  forestGroup.add(pineBoughsInst);

  // ---- B) 10 GRACEFUL WHITE BIRCHES & AUTUMN MOUNTAIN MAPLES (6.0m - 10.5m) ----
  interface BroadleafSpec {
    x: number;
    z: number;
    height: number;
    species: 'birch' | 'maple';
  }
  const broadleafSpecs: BroadleafSpec[] = [
    // 7 Graceful White Nordic Birches (6.5m - 10.5m)
    { x: -16.8, z: -10.8, height: 9.8, species: 'birch' },
    { x: -12.4, z: -12.6, height: 8.6, species: 'birch' },
    { x: -4.8, z: -12.3, height: 10.4, species: 'birch' },
    { x: 2.8, z: -12.4, height: 9.2, species: 'birch' },
    { x: 12.8, z: -11.9, height: 8.8, species: 'birch' },
    { x: -16.2, z: -2.4, height: 9.4, species: 'birch' },
    { x: -15.6, z: 6.4, height: 7.4, species: 'birch' },
    // 3 Sculptural Autumn Mountain Maples (warm amber-gold accents framing waterfall & trails!)
    { x: 18.8, z: -9.8, height: 7.8, species: 'maple' }, // overhanging NE waterfall cliff & reflecting in lake!
    { x: -11.6, z: -10.4, height: 7.2, species: 'maple' },
    { x: -17.6, z: 15.6, height: 6.4, species: 'maple' } // warm autumn canopy framing campfire sanctuary
  ];

  const birchClusters: BoughInstance[] = [];
  const mapleClusters: BoughInstance[] = [];

  const birchPalette = [
    new THREE.Color('#4f7842'),
    new THREE.Color('#6c964d'),
    new THREE.Color('#86ab54'),
    new THREE.Color('#a4bd59'),
    new THREE.Color('#5a8546')
  ];
  const maplePalette = [
    new THREE.Color('#d99636'),
    new THREE.Color('#e3b446'),
    new THREE.Color('#c45c2a'),
    new THREE.Color('#d1782e'),
    new THREE.Color('#9e953c')
  ];

  broadleafSpecs.forEach((spec, idx) => {
    const rand = seededRandom(9600 + idx * 53);
    const { x, z, height, species } = spec;
    const gy = sampleTerrain(x, z).y;
    const baseY = gy - 0.14;
    const barkMat = species === 'birch' ? birchBarkMat : mapleBarkMat;
    const isBirch = species === 'birch';

    // Gracefully curving primary trunk with multi-stem fork (2 main stems on larger trees!)
    const stemCount = height > 8.4 ? 2 : 1;
    const baseRad = isBirch ? 0.088 + (height / 10.5) * 0.045 : 0.11 + (height / 8.5) * 0.05;

    for (let s = 0; s < stemCount; s++) {
      const stemH = s === 0 ? height : height * (0.78 + rand() * 0.12);
      const leanAng = rand() * Math.PI * 2 + s * Math.PI;
      const leanDist = (0.55 + rand() * 0.55) * (s === 0 ? 1.0 : 1.35);
      const lx = Math.cos(leanAng) * leanDist;
      const lz = Math.sin(leanAng) * leanDist;

      const trunkPts: [number, number, number][] = [
        [x, baseY, z],
        [x + lx * 0.18, baseY + stemH * 0.28, z + lz * 0.18],
        [x + lx * 0.58, baseY + stemH * 0.6, z + lz * 0.58],
        [x + lx, baseY + stemH * 0.88, z + lz]
      ];
      const trunkCurve = new THREE.CatmullRomCurve3(
        trunkPts.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
      );
      const trunkGeo = new THREE.TubeGeometry(trunkCurve, 12, baseRad * (s === 0 ? 1 : 0.72), 8, false);
      const tPos = trunkGeo.attributes.position;
      for (let i = 0; i < tPos.count; i++) {
        const vy = tPos.getY(i);
        const frac = clamp((vy - baseY) / (stemH * 0.88), 0, 1);
        const ctr = trunkCurve.getPoint(frac);
        const taper = lerp(1.22, 0.26, frac);
        tPos.setXYZ(
          i,
          ctr.x + (tPos.getX(i) - ctr.x) * taper,
          vy,
          ctr.z + (tPos.getZ(i) - ctr.z) * taper
        );
      }
      trunkGeo.computeVertexNormals();
      const trunkMesh = new THREE.Mesh(trunkGeo, barkMat);
      trunkMesh.castShadow = true;
      trunkMesh.receiveShadow = true;
      forestGroup.add(trunkMesh);

      // 6 to 8 graceful forked limbs (createTubeStrut!) + rich multi-leaf sprig clusters along every branch!
      const limbCount = s === 0 ? 8 : 5;
      for (let l = 0; l < limbCount; l++) {
        const tStart = lerp(0.38, 0.88, l / Math.max(1, limbCount - 1));
        const origin = trunkCurve.getPoint(tStart);
        const lAng = l * 2.39996 + rand() * 0.55 + s * 1.4;
        const reach = lerp(1.65, 0.85, tStart) * (height / 8.5) * (0.82 + rand() * 0.36);
        const rise = lerp(1.45, 0.9, tStart) * (0.78 + rand() * 0.38);
        const mid = new THREE.Vector3(
          origin.x + Math.cos(lAng) * reach * 0.52,
          origin.y + rise * 0.58,
          origin.z + Math.sin(lAng) * reach * 0.52
        );
        const tip = new THREE.Vector3(
          origin.x + Math.cos(lAng) * reach,
          origin.y + rise,
          origin.z + Math.sin(lAng) * reach
        );

        const limbMesh = createTubeStrut(
          [
            [origin.x, origin.y, origin.z],
            [mid.x, mid.y, mid.z],
            [tip.x, tip.y, tip.z]
          ],
          baseRad * lerp(0.36, 0.16, tStart),
          barkMat,
          8,
          6
        );
        forestGroup.add(limbMesh);

        // 13 to 16 airy alpha-cutout multi-leaf sprig clusters blanketing the forked branch tips!
        const sprigsHere = isBirch ? 13 : 16;
        const targetArr = isBirch ? birchClusters : mapleClusters;
        const palette = isBirch ? birchPalette : maplePalette;

        for (let k = 0; k < sprigsHere; k++) {
          const along = lerp(0.38, 1.15, rand());
          const anchor = origin.clone().lerp(tip, clamp(along, 0, 1));
          const spreadR = (0.45 + rand() * 0.72) * (height / 8.5);
          const sAng = rand() * Math.PI * 2;
          const sy = (rand() - 0.35) * 0.65;
          tmpPos.set(
            anchor.x + Math.cos(sAng) * spreadR,
            anchor.y + sy + (along > 1 ? (along - 1) * 0.7 : 0),
            anchor.z + Math.sin(sAng) * spreadR
          );

          const sc = (0.62 + rand() * 0.54) * (height / 8.2);
          const euler = new THREE.Euler(
            (rand() - 0.5) * 0.65,
            rand() * Math.PI * 2,
            (rand() - 0.5) * 0.65,
            'YXZ'
          );
          tmpQuat2.setFromEuler(euler);
          tmpScale.set(sc * 1.05, sc * 0.92, sc * 1.05);

          const col = palette[Math.floor(rand() * palette.length)].clone();
          // Upper/sunlit leaves brighter, inner shaded canopy slightly richer
          const heightLit = smoothstep(baseY + height * 0.35, baseY + height * 1.05, tmpPos.y);
          col.multiplyScalar(lerp(0.76, 1.16, heightLit));

          targetArr.push({
            matrix: new THREE.Matrix4().compose(tmpPos, tmpQuat2, tmpScale),
            color: col
          });
        }
      }

      // Crown apex leafy cloud
      const apexPt = trunkCurve.getPoint(1.0);
      const targetArr = isBirch ? birchClusters : mapleClusters;
      const palette = isBirch ? birchPalette : maplePalette;
      for (let a = 0; a < 10; a++) {
        const ang = (a / 10) * Math.PI * 2 + rand() * 0.5;
        const r = rand() * 0.85 * (height / 8.5);
        tmpPos.set(apexPt.x + Math.cos(ang) * r, apexPt.y + rand() * 0.85, apexPt.z + Math.sin(ang) * r);
        const sc = (0.65 + rand() * 0.45) * (height / 8.2);
        tmpQuat2.setFromEuler(
          new THREE.Euler((rand() - 0.5) * 0.5, rand() * Math.PI * 2, (rand() - 0.5) * 0.5)
        );
        tmpScale.set(sc, sc * 0.9, sc);
        targetArr.push({
          matrix: new THREE.Matrix4().compose(tmpPos, tmpQuat2, tmpScale),
          color: palette[Math.floor(rand() * palette.length)].clone().multiplyScalar(1.12)
        });
      }
    }
  });

  const sprigClusterGeo = createLeafSprigClusterGeometry();

  // Birch Leaf InstancedMesh (~980 alpha-cutout multi-leaf sprig clusters)
  const birchLeavesInst = new THREE.InstancedMesh(
    sprigClusterGeo,
    birchLeafMat,
    birchClusters.length
  );
  birchLeavesInst.castShadow = false;
  birchLeavesInst.receiveShadow = true;
  birchClusters.forEach((inst, i) => {
    birchLeavesInst.setMatrixAt(i, inst.matrix);
    birchLeavesInst.setColorAt(i, inst.color);
  });
  birchLeavesInst.instanceMatrix.needsUpdate = true;
  if (birchLeavesInst.instanceColor) birchLeavesInst.instanceColor.needsUpdate = true;
  forestGroup.add(birchLeavesInst);

  // Autumn Mountain Maple Leaf InstancedMesh (~470 alpha-cutout palmate leaf sprig clusters)
  const mapleLeavesInst = new THREE.InstancedMesh(
    sprigClusterGeo,
    mapleLeafMat,
    mapleClusters.length
  );
  mapleLeavesInst.castShadow = false;
  mapleLeavesInst.receiveShadow = true;
  mapleClusters.forEach((inst, i) => {
    mapleLeavesInst.setMatrixAt(i, inst.matrix);
    mapleLeavesInst.setColorAt(i, inst.color);
  });
  mapleLeavesInst.instanceMatrix.needsUpdate = true;
  if (mapleLeavesInst.instanceColor) mapleLeavesInst.instanceColor.needsUpdate = true;
  forestGroup.add(mapleLeavesInst);

  // ---- C) 48 ARCHITECTURAL STRATIFIED GRANITE CLIFF OUTCROPS & MOSSY BOULDERS ----
  const rockGeos = [
    createStratifiedRockGeometry(1.0, 0.72, 0.88, 9601, 0.92),
    createStratifiedRockGeometry(1.15, 0.62, 0.78, 9602, 0.88),
    createStratifiedRockGeometry(0.92, 0.86, 0.96, 9603, 0.9),
    createStratifiedRockGeometry(1.22, 0.54, 0.86, 9604, 0.85),
    createStratifiedRockGeometry(1.05, 0.78, 0.76, 9605, 0.94)
  ];

  // 36 landscape & cliff outcrops (plus 12 waterfall cliff shelves above = 48 total stratified rock formations!)
  const boulderSpecs: [number, number, number, number, number, number, number][] = [
    // North & NW Alpine Cliff Escarpment
    [-19.5, -14.3, 2.35, 1.95, 1.95, 0.4, -0.35],
    [-17.2, -13.6, 1.75, 1.32, 1.45, 1.3, -0.25],
    [-14.8, -14.4, 1.9, 1.38, 1.55, 2.1, -0.3],
    [-11.8, -13.8, 1.62, 1.2, 1.35, 0.8, -0.25],
    [-8.9, -14.2, 1.85, 1.4, 1.5, 2.4, -0.28],
    [-6.2, -13.5, 2.0, 1.52, 1.48, 1.9, -0.3],
    [-3.0, -13.4, 1.42, 1.0, 1.22, 2.6, -0.22],
    [1.8, -13.9, 1.92, 1.42, 1.52, 0.5, -0.3],
    [6.4, -13.6, 1.7, 1.22, 1.38, 1.7, -0.25],
    [10.2, -13.2, 1.55, 1.15, 1.3, 0.9, -0.22],
    // West Forest Rocky Ridge Shoulders
    [-18.6, -10.2, 1.85, 1.42, 1.65, 1.1, -0.3],
    [-17.6, -6.8, 1.5, 1.1, 1.32, 2.4, -0.22],
    [-18.2, -2.8, 1.9, 1.45, 1.58, 0.7, -0.3],
    [-15.6, -0.5, 1.3, 0.88, 1.12, 1.9, -0.18],
    [-18.1, 2.4, 1.7, 1.25, 1.48, 2.8, -0.28],
    [-17.6, 6.2, 1.45, 1.02, 1.28, 0.6, -0.22],
    // Natural Stone Embrace cradling Sunken Campfire Sanctuary
    [-18.6, 10.5, 1.62, 1.22, 1.38, 1.2, -0.24],
    [-19.2, 12.8, 1.78, 1.38, 1.48, 2.1, -0.28],
    [-18.4, 14.8, 1.46, 1.0, 1.25, 0.5, -0.22],
    [-15.8, 16.3, 1.28, 0.82, 1.08, 1.8, -0.18],
    [-12.6, 15.9, 0.98, 0.64, 0.84, 2.5, -0.14],
    // South-West Shoreline Transition Boulders (low-profile framing Cardio glass view)
    [0.85, 9.6, 0.98, 0.58, 0.86, 0.7, -0.16],
    [1.35, 12.4, 1.15, 0.66, 0.94, 2.0, -0.18],
    [0.75, 14.8, 1.32, 0.76, 1.1, 1.1, -0.22],
    [2.65, 16.2, 1.08, 0.6, 0.9, 2.7, -0.18],
    [-2.4, 15.6, 0.9, 0.54, 0.78, 1.4, -0.15],
    // East Mossy Rocky Outcrop Peninsula Shelves
    [20.2, 3.8, 1.18, 0.8, 1.08, 0.9, -0.18],
    [20.3, 2.2, 0.98, 0.66, 0.9, 2.2, -0.16],
    [19.6, 0.85, 1.1, 0.74, 0.94, 1.5, -0.18],
    [18.8, 4.35, 0.88, 0.54, 0.8, 0.4, -0.15],
    // East Cove Bank & Plunge Pool Framing Rocks
    [12.3, 4.4, 0.76, 0.48, 0.68, 1.7, -0.14],
    [12.2, 0.6, 0.84, 0.54, 0.76, 0.5, -0.15],
    [12.1, -5.8, 0.98, 0.62, 0.88, 2.3, -0.18],
    [12.5, -8.8, 1.12, 0.74, 0.98, 1.4, -0.2],
    [19.9, -5.0, 1.26, 0.86, 1.08, 1.1, -0.2],
    [19.8, 15.6, 1.12, 0.64, 0.94, 2.6, -0.18]
  ];

  boulderSpecs.forEach(([bx, bz, sx, sy, sz, ry, yOff], i) => {
    const rock = new THREE.Mesh(rockGeos[i % rockGeos.length], graniteRockMat);
    const gy = sampleTerrain(bx, bz).y;
    rock.position.set(bx, gy + sy * 0.42 + yOff, bz);
    rock.scale.set(sx, sy, sz);
    rock.rotation.set(0, ry, 0);
    rock.castShadow = true;
    rock.receiveShadow = true;
    forestGroup.add(rock);
  });

  // 3 Mossy Fallen Cedar Logs on the forest floor with shelf-moss caps
  const fallenLogSpecs: [number, number, number, number, number][] = [
    [-14.6, -9.8, 3.1, 0.24, 0.42],
    [-15.4, 4.2, 2.6, 0.2, -0.78],
    [6.4, -10.3, 2.9, 0.22, 0.28]
  ];
  const mossCapMat = new THREE.MeshStandardMaterial({
    map: tex.mossMap,
    color: '#5a8244',
    roughness: 0.92
  });
  for (const [lx, lz, len, rad, rotY] of fallenLogSpecs) {
    const lg = new THREE.Group();
    const gy = sampleTerrain(lx, lz).y;
    lg.position.set(lx, gy + rad * 0.62, lz);
    lg.rotation.y = rotY;
    const logMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(rad * 0.82, rad * 1.08, len, 10),
      pineBarkMat
    );
    logMesh.rotation.z = Math.PI / 2;
    logMesh.castShadow = true;
    logMesh.receiveShadow = true;
    lg.add(logMesh);

    // Velvet moss blanket draping top of fallen cedar log
    const mossStrip = new THREE.Mesh(
      new THREE.CylinderGeometry(rad * 0.88, rad * 1.06, len * 0.78, 10, 1, false, -0.75, 1.5),
      mossCapMat
    );
    mossStrip.rotation.z = Math.PI / 2;
    mossStrip.position.y = 0.015;
    lg.add(mossStrip);
    forestGroup.add(lg);
  }

  root.add(forestGroup);

  // =========================================================================
  // 7. 1,850+ GPU WIND-FIELD MEADOW GRASS TUFTS, REEDS, 260 ALPHA FERNS & FLOWERS
  // =========================================================================
  const floraGroup = new THREE.Group();
  floraGroup.name = 'WindFieldMeadowGrassAndFerns';
  const rFlora = seededRandom(9707);

  // A) 1,850 Instanced Tall Meadow Grass Tufts (= 5,550 swaying grass blades!)
  //    Driven by GPU coherent 2D traveling wind gust wave (0 CPU cost!)
  const GRASS_TUFTS = 1850;
  const grassTuftGeo = createMeadowGrassTuftGeometry();
  const grassInst = new THREE.InstancedMesh(grassTuftGeo, meadowGrassMat, GRASS_TUFTS);
  grassInst.receiveShadow = true;

  const grassCol = new THREE.Color();
  const grassShade = new THREE.Color('#2f5732');
  const grassMid = new THREE.Color('#4d7a3e');
  const grassSun = new THREE.Color('#7b994c');
  const grassGold = new THREE.Color('#a8a55c');

  let gIdx = 0;
  let gTries = 0;
  while (gIdx < GRASS_TUFTS && gTries < 9500) {
    gTries++;
    const x = lerp(-20.6, 20.6, rFlora());
    const z = lerp(-16.5, 16.6, rFlora());

    // Keep strictly outside gym terrace
    if (Math.abs(x) < 11.48 && Math.abs(z) < 8.48) continue;
    // Keep clear of central flagstone walking slabs & campfire stone terrace (still cluster richly along edges!)
    if (x > -8.15 && x < -4.85 && z > 8.6 && z < 16.6 && rFlora() < 0.88) continue;
    if (x > -11.3 && x < -8.2 && Math.abs(z - 12.4) < 0.62) continue;
    if (Math.hypot(x - CAMPFIRE_X, z - CAMPFIRE_Z) < 3.65) continue;
    // Keep off sheer NE waterfall plunge core
    if (x > 14.5 && x < 18.6 && z > -14.2 && z < -8.5) continue;

    const s = sampleTerrain(x, z);
    // Dry land & mossy shorelines only
    if (s.lakeDepth > 0.22 || s.y < -0.22) continue;

    const scXZ = 0.72 + rFlora() * 0.78;
    const scY = 0.68 + rFlora() * 0.96;
    dummy.position.set(x, s.y - 0.02, z);
    dummy.rotation.set(0, rFlora() * Math.PI * 2, 0);
    dummy.scale.set(scXZ, scY, scXZ);
    dummy.updateMatrix();
    grassInst.setMatrixAt(gIdx, dummy.matrix);

    // Rich botanical tint: shaded deeper green under North/West forest, sunlit meadow sage-gold in open clearings
    const inForestShade = smoothstep(-10.0, -14.5, z) + smoothstep(-13.5, -18.5, x);
    const sunRoll = rFlora();
    if (inForestShade > 0.55) {
      grassCol.copy(grassShade).lerp(grassMid, sunRoll * 0.75);
    } else if (sunRoll < 0.55) {
      grassCol.copy(grassMid).lerp(grassSun, sunRoll / 0.55);
    } else {
      grassCol.copy(grassSun).lerp(grassGold, (sunRoll - 0.55) / 0.45);
    }
    grassInst.setColorAt(gIdx, grassCol);
    gIdx++;
  }
  grassInst.count = gIdx;
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  grassInst.layers.set(LAYER_NO_REFLECT);
  floraGroup.add(grassInst);

  // B) 266 Alpha-Cutout Pinnate Forest Fern Fronds (38 lush rosettes swaying in GPU wind!)
  const fernGeo = createAlphaFernFrondGeometry();
  const fernCenters: [number, number][] = [
    [-12.6, -9.6], [-15.2, -10.2], [-17.8, -11.4], [-9.4, -10.4], [-6.2, -10.8], [-3.2, -10.2],
    [1.4, -10.4], [5.4, -10.6], [9.2, -10.1], [12.4, -10.4],
    // Framing the NE mossy waterfall gorge!
    [13.4, -10.8], [13.8, -9.4], [14.6, -12.6], [18.4, -12.4], [19.2, -9.6], [19.6, -8.2],
    // West forest trail & roots
    [-13.2, -6.2], [-13.6, -2.4], [-13.4, 1.8], [-13.6, 5.4], [-13.0, 8.1],
    [-16.2, -5.2], [-16.6, 0.8], [-16.8, 5.2],
    // Campfire sanctuary boulders & arrival path edges
    [-17.4, 9.2], [-17.8, 14.6], [-14.2, 16.0], [-11.8, 15.2], [-9.4, 15.6], [-9.2, 10.2],
    [-3.6, 14.4], [-3.4, 10.6], [0.4, 11.4], [0.2, 14.4],
    // East cove & rocky outcrop
    [12.1, 3.9], [12.2, 1.1], [19.2, 3.5], [19.5, 1.6]
  ];
  const frondsPerCluster = 7;
  const totalFerns = fernCenters.length * frondsPerCluster; // 266 fronds!
  const fernsInst = new THREE.InstancedMesh(fernGeo, fernMat, totalFerns);
  fernsInst.castShadow = false;
  fernsInst.receiveShadow = true;
  fernsInst.layers.set(LAYER_NO_REFLECT);
  const fernCol = new THREE.Color();
  let fIdx = 0;
  for (const [fx, fz] of fernCenters) {
    const gy = sampleTerrain(fx, fz).y;
    const baseRot = rFlora() * Math.PI * 2;
    for (let k = 0; k < frondsPerCluster; k++) {
      const ang = baseRot + (k / frondsPerCluster) * Math.PI * 2 + (rFlora() - 0.5) * 0.35;
      const sc = 0.78 + rFlora() * 0.58;
      dummy.position.set(fx, gy - 0.02, fz);
      dummy.rotation.set(-0.14 + rFlora() * 0.16, ang, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      fernsInst.setMatrixAt(fIdx, dummy.matrix);
      const gTint = 0.8 + rFlora() * 0.34;
      fernCol.setRGB(gTint * 0.86, gTint, gTint * 0.78);
      fernsInst.setColorAt(fIdx, fernCol);
      fIdx++;
    }
  }
  fernsInst.instanceMatrix.needsUpdate = true;
  if (fernsInst.instanceColor) fernsInst.instanceColor.needsUpdate = true;
  floraGroup.add(fernsInst);

  // C) 240 Wind-Animated Tall Lakeside Reeds & 40 Velvet Cattails
  const reedGeo = createCurvedReedGeometry(1.24, 0.044, 0.18);
  const cattailHeadGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.22, 8);
  const cattailHeadMat = new THREE.MeshStandardMaterial({ color: '#4c2f1d', roughness: 0.92 });

  const reedClusters: [number, number][] = [
    [1.6, 9.2], [2.1, 10.6], [1.8, 12.2], [1.9, 13.8], [2.4, 15.6], [4.6, 16.3], [7.8, 16.4],
    [11.4, 16.2], [15.4, 16.3], [17.8, 16.0], [19.8, 14.2], [20.1, 10.2], [20.2, 6.2],
    [18.4, 4.1], [18.5, 0.9], [12.3, 4.8], [12.2, 0.2], [12.1, -3.4], [12.4, -7.2],
    [14.2, -8.4], [18.2, -8.1], [19.8, -3.4], [19.9, -6.2], [12.4, -9.2]
  ];
  const reedsPerCluster = 10;
  const totalReeds = reedClusters.length * reedsPerCluster; // 240 reeds!
  const reedsInst = new THREE.InstancedMesh(reedGeo, reedMat, totalReeds);
  const cattailPositions: [number, number, number, number][] = [];
  let rIdx = 0;
  const reedTint = new THREE.Color();

  for (const [rx, rz] of reedClusters) {
    for (let k = 0; k < reedsPerCluster; k++) {
      const px = rx + (rFlora() - 0.5) * 0.95;
      const pz = rz + (rFlora() - 0.5) * 0.95;
      const gy = Math.min(sampleTerrain(px, pz).y, WATER_SHEEN_Y - 0.06);
      const hScale = 0.72 + rFlora() * 0.56;
      const rotY = rFlora() * Math.PI * 2;
      dummy.position.set(px, gy, pz);
      dummy.rotation.set((rFlora() - 0.5) * 0.14, rotY, (rFlora() - 0.5) * 0.14);
      dummy.scale.set(1, hScale, 1);
      dummy.updateMatrix();
      reedsInst.setMatrixAt(rIdx, dummy.matrix);
      const v = 0.68 + rFlora() * 0.34;
      reedTint.setRGB(v * 0.42, v * 0.62, v * 0.36);
      reedsInst.setColorAt(rIdx, reedTint);
      rIdx++;

      if (k < 2 && cattailPositions.length < 40) {
        cattailPositions.push([
          px + Math.sin(rotY) * 0.12 * hScale,
          gy + 0.98 * hScale,
          pz + Math.cos(rotY) * 0.12 * hScale,
          rotY
        ]);
      }
    }
  }
  reedsInst.instanceMatrix.needsUpdate = true;
  if (reedsInst.instanceColor) reedsInst.instanceColor.needsUpdate = true;
  reedsInst.layers.set(LAYER_NO_REFLECT);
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
  cattailsInst.layers.set(LAYER_NO_REFLECT);
  floraGroup.add(cattailsInst);

  // D) 110 Delicate Alpine Wildflower Accents (Edelweiss, Heather, Mountain Buttercup)
  const flowerGeo = new THREE.DodecahedronGeometry(0.044, 0);
  const flowerMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.64 });
  const flowerPalette = [
    new THREE.Color('#f4f1e4'),
    new THREE.Color('#b69cd8'),
    new THREE.Color('#f2d068'),
    new THREE.Color('#d8e6c8'),
    new THREE.Color('#e8b2c4')
  ];
  const flowerCount = 110;
  const flowersInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  let flIdx = 0;
  let flTries = 0;
  while (flIdx < flowerCount && flTries < 750) {
    flTries++;
    const x = lerp(-18.8, 19.8, rFlora());
    const z = lerp(-13.8, 16.2, rFlora());
    if (Math.abs(x) < 11.7 && Math.abs(z) < 8.7) continue;
    if (x > -8.5 && x < -4.5 && z > 8.3) continue;
    if (Math.hypot(x - CAMPFIRE_X, z - CAMPFIRE_Z) < 4.0) continue;
    const s = sampleTerrain(x, z);
    if (s.lakeDepth > 0.12 || s.y < -0.16) continue;

    dummy.position.set(x, s.y + 0.11 + rFlora() * 0.12, z);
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
  flowersInst.layers.set(LAYER_NO_REFLECT);
  floraGroup.add(flowersInst);

  root.add(floraGroup);

  // =========================================================================
  // 8. VOLUMETRIC FOREST GOD RAYS (4 Ultra-Soft Feathered Diagonal Light Shafts)
  // =========================================================================
  const godRaysGroup = new THREE.Group();
  godRaysGroup.name = 'VolumetricForestGodRays';

  interface GodRayState {
    mat: THREE.MeshBasicMaterial;
    baseOpacity: number;
    phase: number;
  }
  const godRays: GodRayState[] = [];

  // Crossed feathered volumetric shaft planes slanting from upper NW/N pine canopy toward gym & lake
  const godRayDefs: {
    pos: [number, number, number];
    w: number;
    h: number;
    tiltX: number;
    tiltZ: number;
    yaw: number;
    opMul: number;
  }[] = [
    // Shaft 1: Slanting through tall North pines toward NE lake & waterfall mist
    { pos: [6.8, 7.2, -5.8], w: 6.2, h: 17.5, tiltX: 0.34, tiltZ: -0.32, yaw: 0.45, opMul: 1.0 },
    // Shaft 2: Slanting over North-West forest clearing & glass roof
    { pos: [-5.4, 7.6, -6.5], w: 6.8, h: 18.2, tiltX: 0.36, tiltZ: -0.3, yaw: 0.38, opMul: 0.92 },
    // Shaft 3: Soft diagonal shaft across West pines toward arrival meadow & campfire
    { pos: [-11.5, 6.8, 4.2], w: 5.8, h: 16.5, tiltX: 0.32, tiltZ: -0.36, yaw: 0.55, opMul: 0.88 },
    // Shaft 4: Luminous lakeside diagonal sunbeam kissing the cedar pier & reflective water
    { pos: [11.8, 6.4, 5.6], w: 6.0, h: 16.0, tiltX: 0.3, tiltZ: -0.28, yaw: 0.42, opMul: 0.95 }
  ];

  godRayDefs.forEach((def, idx) => {
    const gMat = new THREE.MeshBasicMaterial({
      color: '#a8ccff',
      alphaMap: tex.godRayAlpha,
      transparent: true,
      opacity: 0.055 * def.opMul,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const shaftGroup = new THREE.Group();
    shaftGroup.position.set(def.pos[0], def.pos[1], def.pos[2]);
    shaftGroup.rotation.set(def.tiltX, def.yaw, def.tiltZ);

    const planeGeo = new THREE.PlaneGeometry(def.w, def.h);
    const p1 = new THREE.Mesh(planeGeo, gMat);
    p1.renderOrder = 7;
    shaftGroup.add(p1);

    const p2 = new THREE.Mesh(planeGeo, gMat);
    p2.rotation.y = Math.PI * 0.5;
    p2.renderOrder = 7;
    shaftGroup.add(p2);

    godRaysGroup.add(shaftGroup);
    godRays.push({ mat: gMat, baseOpacity: 0.055 * def.opMul, phase: idx * 1.57 });
  });
  root.add(godRaysGroup);

  // =========================================================================
  // 9. 110 BIOLUMINESCENT FIREFLIES / AIRBORNE FOREST SUNLIGHT MOTES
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

  const FIREFLY_COUNT = 110;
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
  firefliesInst.layers.set(LAYER_NO_REFLECT);

  const rFly = seededRandom(9909);
  const fireflies: FireflyState[] = [];
  const initFlyColor = new THREE.Color(1.9, 2.3, 0.65);

  for (let i = 0; i < FIREFLY_COUNT; i++) {
    const zoneRoll = rFly();
    let cx: number;
    let cz: number;
    let cy: number;
    if (zoneRoll < 0.36) {
      // Hovering over reflective South-East alpine lake, reeds & cedar pier
      cx = lerp(2.0, 19.6, rFly());
      cz = lerp(8.8, 16.0, rFly());
      cy = 0.25 + rFly() * 2.0;
    } else if (zoneRoll < 0.6) {
      // Drifting through NE waterfall mist, East stream cove & stepping stones
      cx = lerp(12.2, 19.8, rFly());
      cz = lerp(-10.5, 8.6, rFly());
      cy = 0.35 + rFly() * 2.4;
    } else if (zoneRoll < 0.8) {
      // Campfire sanctuary & arrival meadow
      cx = lerp(-18.2, -3.5, rFly());
      cz = lerp(8.8, 16.2, rFly());
      cy = 0.45 + rFly() * 2.15;
    } else {
      // Shaded pine & birch fern woodland along North & West
      const isNorth = rFly() > 0.45;
      cx = isNorth ? lerp(-18.5, 16.5, rFly()) : lerp(-19.5, -12.0, rFly());
      cz = isNorth ? lerp(-15.5, -9.2, rFly()) : lerp(-10.0, 8.2, rFly());
      cy = 0.85 + rFly() * 3.4;
    }

    fireflies.push({
      cx,
      cy,
      cz,
      rx: 0.45 + rFly() * 1.25,
      ry: 0.24 + rFly() * 0.68,
      rz: 0.45 + rFly() * 1.25,
      fx: 0.22 + rFly() * 0.36,
      fy: 0.3 + rFly() * 0.42,
      fz: 0.2 + rFly() * 0.34,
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
  // 10. ACCURATE OUTDOOR WALKABLE COLLIDERS (WASD-FRIENDLY SANCTUARY!)
  // =========================================================================
  colliders.push(
    // Deep Alpine Lake West of Cedar Pier
    { minX: 1.35, maxX: 9.05, minZ: 8.65, maxZ: 17.2 },
    // Deep Alpine Lake South of Cedar Pier
    { minX: 9.05, maxX: 21.2, minZ: 12.95, maxZ: 17.2 },
    // Deep Alpine Lake East of Cedar Pier
    { minX: 16.55, maxX: 21.2, minZ: 8.65, maxZ: 12.95 },
    // East Stream South of Stepping-Stone Crossing
    { minX: 11.9, maxX: 21.2, minZ: 3.35, maxZ: 8.65 },
    // East Stream North of Stepping-Stone Crossing (z ∈ [1.65, 3.35] stepping crossing stays walkable!)
    { minX: 12.1, maxX: 21.2, minZ: -8.6, maxZ: 1.65 },
    // Far outer rocky rim of East Outcrop Peninsula
    { minX: 19.65, maxX: 21.4, minZ: 1.65, maxZ: 3.35 },
    // North-East 3-Tier Cliff Waterfall & Plunge Gorge
    { minX: 12.4, maxX: 21.2, minZ: -17.2, maxZ: -8.6 },
    // North Cliff Ridge & Dense Pine Forest (z ∈ [-10.8, -8.3] forest trail walkable!)
    { minX: -21.2, maxX: 12.4, minZ: -17.2, maxZ: -10.8 },
    // West Cliff Ridge & Dense Forest (x ∈ [-14.2, -11.3] forest trail walkable!)
    { minX: -21.2, maxX: -14.2, minZ: -10.8, maxZ: 8.6 },
    // Far South-West Rocky Berm behind Campfire Sanctuary
    { minX: -21.2, maxX: -18.3, minZ: 8.6, maxZ: 17.2 },
    // Stacked Stone Campfire Hearth
    {
      minX: CAMPFIRE_X - 1.08,
      maxX: CAMPFIRE_X + 1.08,
      minZ: CAMPFIRE_Z - 1.08,
      maxZ: CAMPFIRE_Z + 1.08
    },
    // Pier Stone Lantern (Tōrō) & Low Tea Table
    { minX: 15.22, maxX: 16.08, minZ: 9.72, maxZ: 10.58 },
    { minX: 12.38, maxX: 13.42, minZ: 10.38, maxZ: 11.08 }
  );

  // =========================================================================
  // 11. MOOD CONFIGURATION ('midnight' | 'dusk' | 'morning') & 60 FPS PHYSICS
  // =========================================================================
  let currentMood: LightingMood = 'midnight';
  let fireIntensityMul = 1.0;
  let fireBaseLight = 19.0;
  let fireflyColorBase = new THREE.Color('#d8ff64');
  let fireflyHdrGain = 2.55;
  let fireflyScaleMul = 1.0;
  let rippleBaseOpacity = 0.28;
  let mistBaseOpacity = 0.22;
  let smokeBaseOpacity = 0.16;
  let godRayScale = 1.0;

  const setMood = (mood: LightingMood) => {
    currentMood = mood;
    if (mood === 'midnight') {
      // Silvery moonbeams, mirror-crisp dark emerald lake reflections, vibrant fireflies & campfire
      (reflectorMat.uniforms.color.value as THREE.Color).set('#386675');
      reflectorMat.uniforms.uReflectGain.value = 1.08;
      reflectorMat.uniforms.uMinAlpha.value = 0.62;
      reflectorMat.uniforms.uMaxAlpha.value = 0.88;

      waterSheenMat.color.set('#0f3442');
      waterSheenMat.opacity = 0.26;
      causticMatA.color.set('#80e8ff');
      causticMatA.opacity = 0.14;
      causticMatB.opacity = 0.10;

      waterfallCoreMat.color.set('#bee8f8');
      waterfallCoreMat.emissive.set('#2c667a');
      waterfallCoreMat.emissiveIntensity = 0.28;
      waterfallSprayMat.opacity = 0.36;
      plungeFoamMat.color.set('#c4eeff');
      plungeFoamMat.opacity = 0.36;
      mistBaseOpacity = 0.18;
      smokeBaseOpacity = 0.15;
      rippleBaseOpacity = 0.28;

      godRayScale = 0.92;
      godRays.forEach((gr) => gr.mat.color.set('#9ec6ff'));

      pierLedMat.emissiveIntensity = 2.3;
      lanternGlowMat.emissiveIntensity = 2.7;
      bollardGlowMat.emissiveIntensity = 2.15;
      emberCoalMat.emissiveIntensity = 2.5;
      lanternLight.color.set('#ffba66');
      lanternLight.intensity = 10.8;
      arrivalLight.color.set('#ffc980');
      arrivalLight.intensity = 5.6;

      fireBaseLight = 19.5;
      fireIntensityMul = 1.05;
      fireflyColorBase.set('#d8ff64');
      fireflyHdrGain = 2.55;
      fireflyScaleMul = 1.05;
      fireflyMat.opacity = 0.94;
    } else if (mood === 'dusk') {
      // Warm golden-amber sunset god rays, gilded reflections, crackling campfire & amber fireflies
      (reflectorMat.uniforms.color.value as THREE.Color).set('#4c6b78');
      reflectorMat.uniforms.uReflectGain.value = 1.04;
      reflectorMat.uniforms.uMinAlpha.value = 0.58;
      reflectorMat.uniforms.uMaxAlpha.value = 0.86;

      waterSheenMat.color.set('#183f4d');
      waterSheenMat.opacity = 0.28;
      causticMatA.color.set('#ffd9a0');
      causticMatA.opacity = 0.16;
      causticMatB.opacity = 0.12;

      waterfallCoreMat.color.set('#e8f0f6');
      waterfallCoreMat.emissive.set('#6e5c52');
      waterfallCoreMat.emissiveIntensity = 0.24;
      waterfallSprayMat.opacity = 0.44;
      plungeFoamMat.color.set('#ffe8cf');
      plungeFoamMat.opacity = 0.42;
      mistBaseOpacity = 0.24;
      smokeBaseOpacity = 0.18;
      rippleBaseOpacity = 0.32;

      godRayScale = 1.28;
      godRays.forEach((gr) => gr.mat.color.set('#ffba6c'));

      pierLedMat.emissiveIntensity = 2.05;
      lanternGlowMat.emissiveIntensity = 2.4;
      bollardGlowMat.emissiveIntensity = 1.95;
      emberCoalMat.emissiveIntensity = 2.25;
      lanternLight.color.set('#ffb058');
      lanternLight.intensity = 9.2;
      arrivalLight.color.set('#ffbe74');
      arrivalLight.intensity = 4.6;

      fireBaseLight = 17.5;
      fireIntensityMul = 0.96;
      fireflyColorBase.set('#ffd45e');
      fireflyHdrGain = 2.15;
      fireflyScaleMul = 0.95;
      fireflyMat.opacity = 0.9;
    } else {
      // Crisp sunlit alpine morning — dazzling underwater caustics, bright misty waterfall & warm sunbeams!
      (reflectorMat.uniforms.color.value as THREE.Color).set('#568c9a');
      reflectorMat.uniforms.uReflectGain.value = 0.94;
      reflectorMat.uniforms.uMinAlpha.value = 0.46;
      reflectorMat.uniforms.uMaxAlpha.value = 0.78;

      waterSheenMat.color.set('#195d6b');
      waterSheenMat.opacity = 0.30;
      causticMatA.color.set('#c4fbff');
      causticMatA.opacity = 0.22;
      causticMatB.opacity = 0.16;

      waterfallCoreMat.color.set('#f4fcff');
      waterfallCoreMat.emissive.set('#6aa0b0');
      waterfallCoreMat.emissiveIntensity = 0.14;
      waterfallSprayMat.opacity = 0.52;
      plungeFoamMat.color.set('#ffffff');
      plungeFoamMat.opacity = 0.52;
      mistBaseOpacity = 0.3;
      smokeBaseOpacity = 0.22;
      rippleBaseOpacity = 0.24;

      godRayScale = 1.18;
      godRays.forEach((gr) => gr.mat.color.set('#fff3d4'));

      pierLedMat.emissiveIntensity = 0.45;
      lanternGlowMat.emissiveIntensity = 0.65;
      bollardGlowMat.emissiveIntensity = 0.42;
      emberCoalMat.emissiveIntensity = 0.85;
      lanternLight.color.set('#ffe4bc');
      lanternLight.intensity = 1.4;
      arrivalLight.color.set('#fff0d6');
      arrivalLight.intensity = 0.6;

      fireBaseLight = 3.2;
      fireIntensityMul = 0.42;
      fireflyColorBase.set('#fff8dc');
      fireflyHdrGain = 0.86;
      fireflyScaleMul = 0.62;
      fireflyMat.opacity = 0.54;
    }
  };

  setMood('midnight');

  // Reusable zero-GC scratch objects for 60fps real-time physics update
  const animDummy = new THREE.Object3D();
  const animColor = new THREE.Color();
  const curvePt = new THREE.Vector3();
  const curveTan = new THREE.Vector3();

  const update = (dt: number, elapsed: number) => {
    const safeDt = Math.min(dt, 0.05);

    // 1. Update shared GPU 2D traveling wind-gust time (animates all 6,000+ grass, reeds, ferns & tree boughs!)
    windUniforms.uTime.value = elapsed;

    // 2. Real-time planar water reflection ripples + optical water sheen + dual underwater caustics
    reflectorMat.uniforms.uTime.value = elapsed;
    tex.waterRippleBump.offset.x = (tex.waterRippleBump.offset.x + safeDt * 0.032) % 1;
    tex.waterRippleBump.offset.y = (tex.waterRippleBump.offset.y + safeDt * 0.044) % 1;

    tex.causticMap.offset.x = (tex.causticMap.offset.x + safeDt * 0.036) % 1;
    tex.causticMap.offset.y = (tex.causticMap.offset.y + safeDt * 0.028) % 1;
    causticTex2.offset.x = (causticTex2.offset.x - safeDt * 0.029 + 1) % 1;
    causticTex2.offset.y = (causticTex2.offset.y + safeDt * 0.041) % 1;

    // 3. Rapidly plunging 3-tier waterfall foam curtains
    tex.waterfallFoamMap.offset.y = (tex.waterfallFoamMap.offset.y + safeDt * 1.48) % 1;
    wfOuterTex.offset.y = (wfOuterTex.offset.y + safeDt * 1.92) % 1;
    wfOuterTex.offset.x = Math.sin(elapsed * 2.2) * 0.03;

    // 4. Expanding shoreline, piling & waterfall plunge splash rings
    for (let i = 0; i < rippleRings.length; i++) {
      const r = rippleRings[i];
      const cyc = (elapsed * r.speed + r.phase) % 1;
      const radius = lerp(r.minR, r.maxR, cyc);
      r.mesh.scale.set(radius, 1, radius);
      const env = Math.sin(cyc * Math.PI) * (1 - cyc * 0.42);
      r.mat.opacity = env * (r.isSplash ? rippleBaseOpacity * 1.85 : rippleBaseOpacity);
    }

    // 5. 28 Rising translucent waterfall mist puffs drifting downwind in live windField
    const wfWind = sampleWindField(16.4, -8.6, elapsed);
    for (let i = 0; i < MIST_COUNT; i++) {
      const m = mistPuffs[i];
      m.age += safeDt;
      if (m.age >= m.life) m.age %= m.life;
      const u = m.age / m.life;
      const drift = (0.35 + wfWind * 0.45) * u * 1.65;
      m.mesh.position.set(
        m.ox + drift * 0.78 + Math.sin(elapsed * 0.9 + i) * 0.16,
        m.oy + u * m.riseSpeed * m.life,
        m.oz + drift * 0.62 + u * 0.65
      );
      const sc = m.baseScale * lerp(0.55, 2.35, u);
      m.mesh.scale.set(sc, sc * 0.85, sc);
      m.mesh.rotation.y = elapsed * m.spinSpeed + i;
      m.mat.opacity = Math.sin(u * Math.PI) * (1 - u * 0.35) * mistBaseOpacity;
    }

    // 6. 18 Floating birch & maple leaves physically drifting smoothly along the curved stream current
    for (let i = 0; i < FLOATING_LEAF_COUNT; i++) {
      const lf = driftingLeaves[i];
      const u = (lf.u + elapsed * lf.speed) % 1;
      streamCurrentCurve.getPointAt(u, curvePt);
      streamCurrentCurve.getTangentAt(u, curveTan);
      const nx = -curveTan.z;
      const nz = curveTan.x;
      const gustNudge = sampleWindField(curvePt.x, curvePt.z, elapsed) * 0.18;
      const lat = lf.lateralOffset * (0.65 + 0.35 * Math.sin(u * Math.PI)) + gustNudge;
      const px = curvePt.x + nx * lat;
      const pz = curvePt.z + nz * lat;
      const bobY = WATER_SHEEN_Y + 0.015 + Math.sin(elapsed * 2.6 + lf.bobPhase) * 0.008;

      animDummy.position.set(px, bobY, pz);
      animDummy.rotation.set(
        Math.sin(elapsed * 2.1 + lf.bobPhase) * 0.06,
        Math.atan2(curveTan.x, curveTan.z) + elapsed * 0.35 + lf.spinPhase,
        Math.cos(elapsed * 1.9 + lf.bobPhase) * 0.06
      );
      // Smoothly emerge from plunge foam and fade out cleanly at far lake shore
      const endFade = smoothstep(0.0, 0.06, u) * (1 - smoothstep(0.92, 1.0, u));
      animDummy.scale.setScalar(Math.max(0.001, lf.scale * endFade));
      animDummy.updateMatrix();
      floatingLeavesInst.setMatrixAt(i, animDummy.matrix);
    }
    floatingLeavesInst.instanceMatrix.needsUpdate = true;

    // 7. Coherent wind-driven campfire flames, 32 spiraling sparks & 18 curling woodsmoke wisps
    const campWind = sampleWindField(CAMPFIRE_X, CAMPFIRE_Z, elapsed);
    const flicker =
      0.86 +
      0.11 * Math.sin(elapsed * 9.3) +
      0.08 * Math.sin(elapsed * 16.7 + 1.2) +
      0.05 * Math.cos(elapsed * 23.1);
    campfireLight.intensity = fireBaseLight * flicker;
    emberCoalMat.emissiveIntensity =
      (currentMood === 'morning' ? 0.8 : 2.35) * (0.9 + 0.14 * Math.sin(elapsed * 4.2));

    for (let i = 0; i < flameTongues.length; i++) {
      const f = flameTongues[i];
      const t = elapsed * f.speed + f.phase;
      const stretchY = (0.78 + 0.34 * Math.sin(t) + 0.16 * Math.sin(t * 2.13)) * fireIntensityMul;
      const pulseXZ = (0.88 + 0.18 * Math.cos(t * 1.37)) * (0.65 + 0.35 * fireIntensityMul);
      f.mesh.scale.set(
        f.baseScaleX * pulseXZ,
        Math.max(0.18, f.baseScaleY * stretchY),
        f.baseScaleZ * pulseXZ
      );
      f.mesh.position.x = f.baseX + Math.sin(t * 0.85) * 0.032 + campWind * 0.04;
      f.mesh.position.z = f.baseZ + Math.cos(t * 0.72) * 0.028 + campWind * 0.028;
      f.mesh.rotation.y = elapsed * (i % 2 === 0 ? 1.4 : -1.1) + f.phase;
      f.mesh.rotation.z = Math.sin(t * 0.9) * 0.14 - campWind * 0.14;
      f.mat.opacity =
        f.baseOpacity * (currentMood === 'morning' ? 0.48 : 0.85 + 0.15 * Math.sin(t * 1.6));
    }

    const sparkBright = currentMood === 'morning' ? 0.8 : 2.6;
    for (let i = 0; i < SPARK_COUNT; i++) {
      const sp = sparks[i];
      sp.age += safeDt;
      if (sp.age >= sp.life) sp.age %= sp.life;
      const u = sp.age / sp.life;
      const swirl = sp.angle + elapsed * sp.swirlSpeed;
      const rad = sp.baseRadius * (1 + u * 1.3);
      const windPush = (0.42 + campWind * 0.52) * u * u * 1.85;
      const px = Math.cos(swirl) * rad + windPush * 0.82;
      const py = 0.34 + u * sp.riseSpeed * sp.life * (currentMood === 'morning' ? 0.58 : 1.0);
      const pz = Math.sin(swirl) * rad + windPush * 0.57;
      const sc = sp.scale * Math.sin(u * Math.PI) * (currentMood === 'morning' ? 0.58 : 1.0);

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

    for (let i = 0; i < SMOKE_COUNT; i++) {
      const sm = smokeWisps[i];
      sm.age += safeDt;
      if (sm.age >= sm.life) sm.age %= sm.life;
      const u = sm.age / sm.life;
      const windDrift = (0.55 + campWind * 0.6) * Math.pow(u, 1.35) * 3.1;
      const curl = Math.sin(elapsed * 1.4 + sm.swirlPhase + u * 4.5) * (0.12 + u * 0.35);
      sm.mesh.position.set(
        sm.ox + windDrift * 0.82 + curl * 0.4,
        0.95 + u * sm.riseSpeed * sm.life,
        sm.oz + windDrift * 0.57 - curl * 0.35
      );
      const sc = sm.baseScale * lerp(0.5, 3.1, u);
      sm.mesh.scale.set(sc, sc * 0.9, sc);
      sm.mesh.rotation.y = elapsed * 0.35 + sm.swirlPhase;
      sm.mat.opacity = Math.sin(u * Math.PI) * (1 - u * 0.45) * smokeBaseOpacity;
    }

    // 8. Gentle canopy-dappled breathing on volumetric forest god rays
    for (let i = 0; i < godRays.length; i++) {
      const gr = godRays[i];
      const dapple = 0.84 + 0.16 * Math.sin(elapsed * 0.72 + gr.phase);
      gr.mat.opacity = gr.baseOpacity * godRayScale * dapple;
    }

    // 9. 110 Bioluminescent Fireflies / Airborne Forest Sunlight Motes
    for (let i = 0; i < FIREFLY_COUNT; i++) {
      const ff = fireflies[i];
      const px = ff.cx + Math.sin(elapsed * ff.fx + ff.px) * ff.rx;
      const py = ff.cy + Math.sin(elapsed * ff.fy + ff.py) * ff.ry;
      const pz = ff.cz + Math.cos(elapsed * ff.fz + ff.pz) * ff.rz;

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

  // Batch static rock, timber, stepping-stone, trunk & architectural prop meshes by material
  mergeStaticMeshes(root, [
    ...rippleRings.map((r) => r.mesh),
    ...mistPuffs.map((m) => m.mesh),
    ...flameTongues.map((f) => f.mesh),
    ...smokeWisps.map((s) => s.mesh)
  ]);

  // Populate all instanced buffers cleanly on frame 0
  update(0.016, 0.0);

  return {
    id: 'nature',
    label: '秘境森林',
    group: root,
    colliders,
    dioramaCamera: {
      position: [33.5, 22.8, 35.8],
      target: [-0.8, 2.2, -0.2]
    },
    setMood,
    update
  };
}
