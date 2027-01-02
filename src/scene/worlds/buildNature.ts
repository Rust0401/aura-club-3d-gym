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
// GPU WIND-FIELD + FOLIAGE SUBSURFACE TRANSLUCENCY SHADER INJECTION (60 FPS)
// ============================================================================

interface WindShaderUniforms {
  uTime: { value: number };
  uWindStrength: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uTranslucencyColor: { value: THREE.Color };
  uTranslucencyStrength: { value: number };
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
    subsurface?: number;
  }
): void {
  const refH = opts.refHeight ?? 1.0;
  const subsurface = opts.subsurface ?? 0.36;
  material.customProgramCacheKey = () => `aura_nature_wind_v4_${opts.key}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = sharedUniforms.uTime;
    shader.uniforms.uWindStrength = sharedUniforms.uWindStrength;
    shader.uniforms.uWindAmp = { value: opts.amplitude };
    shader.uniforms.uWindFlutter = { value: opts.flutter };
    shader.uniforms.uWindRefH = { value: refH };
    shader.uniforms.uAuraSunDir = sharedUniforms.uSunDir;
    shader.uniforms.uAuraTransColor = sharedUniforms.uTranslucencyColor;
    shader.uniforms.uAuraTransStrength = sharedUniforms.uTranslucencyStrength;
    shader.uniforms.uAuraSubsurface = { value: subsurface };

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform float uWindTime;
      uniform float uWindStrength;
      uniform float uWindAmp;
      uniform float uWindFlutter;
      uniform float uWindRefH;
      varying vec3 vAuraWorldPos;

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
      vAuraWorldPos = auraWorldPos.xyz;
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

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform vec3 uAuraSunDir;
      uniform vec3 uAuraTransColor;
      uniform float uAuraTransStrength;
      uniform float uAuraSubsurface;
      varying vec3 vAuraWorldPos;
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      /* glsl */ `
      #include <lights_fragment_end>
      {
        vec3 auraViewDir = normalize( vViewPosition );
        vec3 auraLightView = normalize( ( viewMatrix * vec4( uAuraSunDir, 0.0 ) ).xyz );
        float auraBackScatter = pow( clamp( dot( auraViewDir, -auraLightView ), 0.0, 1.0 ), 2.35 );
        float auraWrapLight = clamp( dot( -normal, auraLightView ) * 0.5 + 0.5, 0.0, 1.0 );
        float auraRimGlow = pow( 1.0 - abs( dot( normal, auraViewDir ) ), 2.15 );
        float auraCanopyLift = clamp( ( vAuraWorldPos.y - 0.10 ) * 0.15, 0.24, 1.0 );
        float auraSss = ( auraBackScatter * 0.74 + auraRimGlow * 0.34 * ( 0.45 + 0.55 * auraWrapLight ) )
                      * auraCanopyLift * uAuraSubsurface * uAuraTransStrength;
        reflectedLight.directDiffuse += diffuseColor.rgb * uAuraTransColor * auraSss;
      }
      `
    );
  };
}

// ============================================================================
// PROCEDURAL 1024x1024 BOTANICAL ALPHA-CUTOUT & PBR TEXTURE ATELIER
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
  // TEXTURE A: Feathery Alpine Cedar / Pine Bough Spray (1024x1024 alpha-cutout)
  // Ultra-crisp individual tapered needles radiating along woody twig stems,
  // plus miniature scaled pinecones nestled near the lower bough base!
  // -------------------------------------------------------------------------
  const [pineC, pineCtx] = makeCanvas(1024, 1024);
  pineCtx.clearRect(0, 0, 1024, 1024);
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
  // Central woody stem rising from bottom center (v=0 -> y=1010) to apex tip (v=1 -> y=64)
  const stemPts: [number, number][] = [
    [512, 1010],
    [508, 825],
    [516, 615],
    [510, 395],
    [514, 204],
    [512, 64]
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
      width: lerp(20.0, 5.2, frac),
      needleLen: lerp(78, 44, frac),
      density: 36
    });
  }

  // 15 pairs of sweeping feathery lateral pine/cedar branchlets + secondary wispy sub-twigs
  const pairCount = 15;
  for (let p = 0; p < pairCount; p++) {
    const frac = p / (pairCount - 1); // 0 = base, 1 = tip
    const baseY = lerp(948, 128, frac);
    const baseX = 512 + Math.sin(frac * 5.4) * 7.0;
    const envelope = Math.sin(Math.pow(frac, 0.72) * Math.PI * 0.92 + 0.14);
    const branchLen = lerp(395, 84, Math.pow(frac, 1.05)) * (0.74 + envelope * 0.36);

    for (const side of [-1, 1]) {
      const sweepAng = side * lerp(0.94, 0.42, frac) + (rPine() - 0.5) * 0.14;
      const midX = baseX + Math.sin(sweepAng) * branchLen * 0.55;
      const midY = baseY - Math.cos(sweepAng) * branchLen * 0.46 + (rPine() - 0.5) * 12;
      const tipX = clamp(baseX + Math.sin(sweepAng * 0.86) * branchLen, 32, 992);
      const tipY = clamp(baseY - Math.cos(sweepAng * 0.82) * branchLen * 0.82, 28, 992);

      pineBranches.push({
        x0: baseX,
        y0: baseY,
        x1: midX,
        y1: midY,
        width: lerp(10.2, 3.4, frac),
        needleLen: lerp(84, 42, frac),
        density: Math.round(lerp(30, 15, frac))
      });
      pineBranches.push({
        x0: midX,
        y0: midY,
        x1: tipX,
        y1: tipY,
        width: lerp(6.0, 2.2, frac),
        needleLen: lerp(68, 34, frac),
        density: Math.round(lerp(28, 13, frac))
      });

      if (frac < 0.80 && branchLen > 195) {
        for (const subSide of [-1, 1]) {
          const subAng = sweepAng + subSide * (0.48 + rPine() * 0.22);
          const subLen = branchLen * (0.35 + rPine() * 0.15);
          const sx1 = clamp(midX + Math.sin(subAng) * subLen, 28, 996);
          const sy1 = clamp(midY - Math.cos(subAng) * subLen * 0.85, 28, 996);
          pineBranches.push({
            x0: midX,
            y0: midY,
            x1: sx1,
            y1: sy1,
            width: 3.4,
            needleLen: lerp(56, 32, frac),
            density: 18
          });
        }
      }
    }
  }

  // Pass 1: Dark furrowed woody skeleton branches
  pineCtx.lineCap = 'round';
  for (const b of pineBranches) {
    pineCtx.strokeStyle = '#38251a';
    pineCtx.lineWidth = b.width;
    pineCtx.beginPath();
    pineCtx.moveTo(b.x0, b.y0);
    pineCtx.lineTo(b.x1, b.y1);
    pineCtx.stroke();
  }

  // Pass 2..4: Ultra-crisp individual tapered pine needles (1024x1024 razor clarity)
  const needlePasses: { colors: string[]; widthMul: number; lenMul: number; countMul: number }[] = [
    { colors: ['#6a8874', '#799882', '#87a68f'], widthMul: 1.12, lenMul: 1.06, countMul: 0.62 },
    { colors: ['#97b89d', '#a8c8ab', '#b8d7b8'], widthMul: 0.88, lenMul: 0.96, countMul: 0.78 },
    { colors: ['#c8e4c4', '#d9f1d1', '#eaf8df'], widthMul: 0.66, lenMul: 0.82, countMul: 0.50 }
  ];
  for (const pass of needlePasses) {
    for (const b of pineBranches) {
      const dx = b.x1 - b.x0;
      const dy = b.y1 - b.y0;
      const bAng = Math.atan2(dy, dx);
      const count = Math.max(5, Math.round(b.density * pass.countMul));
      for (let i = 0; i < count; i++) {
        const t = (i + rPine() * 0.85) / count;
        const ox = lerp(b.x0, b.x1, t);
        const oy = lerp(b.y0, b.y1, t);
        for (const side of [-1, 1]) {
          if (rPine() < 0.15) continue;
          const nAng = bAng + side * (0.46 + rPine() * 0.62);
          const nLen = b.needleLen * pass.lenMul * (0.68 + rPine() * 0.52) * lerp(1.0, 0.74, t * 0.5);
          const ex = ox + Math.cos(nAng) * nLen;
          const ey = oy + Math.sin(nAng) * nLen;
          const cx = ox + Math.cos(nAng - side * 0.14) * nLen * 0.52;
          const cy = oy + Math.sin(nAng - side * 0.14) * nLen * 0.52;

          pineCtx.strokeStyle = pass.colors[Math.floor(rPine() * pass.colors.length)];
          pineCtx.lineWidth = (2.1 + rPine() * 1.85) * pass.widthMul;
          pineCtx.beginPath();
          pineCtx.moveTo(ox, oy);
          pineCtx.quadraticCurveTo(cx, cy, ex, ey);
          pineCtx.stroke();
        }
      }
    }
  }

  // Pass 5: Re-stroke central woody twig spine & bark scales
  for (let i = 0; i < stemPts.length - 1; i++) {
    const [x0, y0] = stemPts[i];
    const [x1, y1] = stemPts[i + 1];
    pineCtx.strokeStyle = '#5c3e2b';
    pineCtx.lineWidth = lerp(11.5, 2.8, i / (stemPts.length - 1));
    pineCtx.beginPath();
    pineCtx.moveTo(x0, y0);
    pineCtx.lineTo(x1, y1);
    pineCtx.stroke();
    pineCtx.strokeStyle = '#7b563d';
    pineCtx.lineWidth = lerp(4.2, 1.0, i / (stemPts.length - 1));
    pineCtx.beginPath();
    pineCtx.moveTo(x0 - 1.5, y0);
    pineCtx.lineTo(x1 - 1.0, y1);
    pineCtx.stroke();
  }

  // Pass 6: Tiny scaled woody pinecones nestled at lower bough junctions
  const drawMiniPinecone = (cx: number, cy: number, ang: number, rx: number, ry: number) => {
    pineCtx.save();
    pineCtx.translate(cx, cy);
    pineCtx.rotate(ang);
    pineCtx.fillStyle = '#332015';
    pineCtx.beginPath();
    pineCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    pineCtx.fill();
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      const rf = r / (rows - 1);
      const sy = lerp(-ry * 0.72, ry * 0.74, rf);
      const rowW = rx * Math.sin(clamp(rf * 0.88 + 0.08, 0.08, 0.96) * Math.PI);
      const cols: number = r % 2 === 0 ? 3 : 4;
      for (let c = 0; c < cols; c++) {
        const sx = cols <= 1 ? 0 : lerp(-rowW * 0.7, rowW * 0.7, c / (cols - 1));
        pineCtx.fillStyle = (r + c) % 2 === 0 ? '#69442c' : '#573621';
        pineCtx.beginPath();
        pineCtx.ellipse(sx, sy, rx * 0.28, ry * 0.17, 0, 0, Math.PI * 2);
        pineCtx.fill();
        pineCtx.fillStyle = '#8d6243';
        pineCtx.beginPath();
        pineCtx.arc(sx, sy + ry * 0.06, rx * 0.11, 0, Math.PI * 2);
        pineCtx.fill();
      }
    }
    pineCtx.restore();
  };
  drawMiniPinecone(482, 874, -0.38, 20, 32);
  drawMiniPinecone(542, 818, 0.42, 18, 29);
  drawMiniPinecone(492, 712, -0.26, 15, 24);

  const pineBoughMap = makeClampedTex(pineC, true);

  // -------------------------------------------------------------------------
  // TEXTURE B1: Delicate Serrated Nordic Birch Multi-Leaf Sprig (1024x1024 alpha)
  // Doubly-serrated ovate leaves with herringbone veins, lenticel twigs & catkins!
  // -------------------------------------------------------------------------
  const [birchC, birchCtx] = makeCanvas(1024, 1024);
  birchCtx.clearRect(0, 0, 1024, 1024);
  const rBirch = seededRandom(3011);

  const drawBirchLeaf = (
    ctx2: CanvasRenderingContext2D,
    x: number,
    y: number,
    ang: number,
    len: number,
    wid: number,
    fillHex: string,
    tipHex: string,
    veinHex: string
  ) => {
    ctx2.save();
    ctx2.translate(x, y);
    ctx2.rotate(ang);
    // Slender petiole stem
    ctx2.strokeStyle = '#4a3626';
    ctx2.lineWidth = 2.8;
    ctx2.beginPath();
    ctx2.moveTo(0, 0);
    ctx2.lineTo(0, -len * 0.15);
    ctx2.stroke();

    // Doubly-serrated diamond-ovate birch leaf blade with subtle base-to-tip gradient
    const lGrad = ctx2.createLinearGradient(0, -len * 0.12, 0, -len);
    lGrad.addColorStop(0, fillHex);
    lGrad.addColorStop(1, tipHex);
    ctx2.fillStyle = lGrad;
    ctx2.beginPath();
    ctx2.moveTo(0, -len * 0.12);
    const teeth = 7;
    for (let s = 1; s <= teeth; s++) {
      const f = s / (teeth + 0.55);
      const env = Math.sin(Math.pow(f, 0.7) * Math.PI);
      const yPos = -len * (0.12 + f * 0.85);
      const xOut = wid * env;
      ctx2.lineTo(xOut * 0.86, yPos + len * 0.032);
      ctx2.lineTo(xOut * 1.03, yPos + len * 0.014);
      ctx2.lineTo(xOut * 0.93, yPos + len * 0.005);
      ctx2.lineTo(xOut * 1.08, yPos);
    }
    ctx2.lineTo(0, -len * 1.02);
    for (let s = teeth; s >= 1; s--) {
      const f = s / (teeth + 0.55);
      const env = Math.sin(Math.pow(f, 0.7) * Math.PI);
      const yPos = -len * (0.12 + f * 0.85);
      const xOut = -wid * env;
      ctx2.lineTo(xOut * 1.08, yPos);
      ctx2.lineTo(xOut * 0.93, yPos + len * 0.005);
      ctx2.lineTo(xOut * 1.03, yPos + len * 0.014);
      ctx2.lineTo(xOut * 0.86, yPos + len * 0.032);
    }
    ctx2.closePath();
    ctx2.fill();

    // Crisp central midrib & 5 pairs of herringbone lateral veins
    ctx2.strokeStyle = veinHex;
    ctx2.lineWidth = 2.0;
    ctx2.beginPath();
    ctx2.moveTo(0, -len * 0.13);
    ctx2.lineTo(0, -len * 0.95);
    ctx2.stroke();

    ctx2.lineWidth = 1.25;
    ctx2.beginPath();
    for (let v = 1; v <= 5; v++) {
      const vf = v / 6;
      const vy = -len * (0.18 + vf * 0.68);
      const vw = wid * 0.72 * Math.sin(Math.pow(vf, 0.75) * Math.PI);
      ctx2.moveTo(0, vy);
      ctx2.lineTo(vw, vy - len * 0.085);
      ctx2.moveTo(0, vy);
      ctx2.lineTo(-vw, vy - len * 0.085);
    }
    ctx2.stroke();
    ctx2.restore();
  };

  // Forked slender twigs radiating from bottom center (1024x1024 coordinates)
  const birchTwigs: [number, number, number, number, number, number][] = [
    [512, 1002, 508, 680, 512, 248],
    [510, 852, 370, 690, 232, 512],
    [510, 824, 660, 672, 804, 502],
    [512, 660, 354, 480, 212, 294],
    [512, 636, 676, 456, 818, 282],
    [512, 464, 408, 304, 322, 134],
    [512, 448, 628, 288, 718, 122],
    [372, 680, 290, 702, 180, 738],
    [656, 664, 746, 694, 860, 730]
  ];
  birchCtx.strokeStyle = '#483527';
  birchCtx.lineCap = 'round';
  birchTwigs.forEach(([x0, y0, cx, cy, x1, y1], idx) => {
    birchCtx.lineWidth = idx === 0 ? 10.2 : 5.0;
    birchCtx.beginPath();
    birchCtx.moveTo(x0, y0);
    birchCtx.quadraticCurveTo(cx, cy, x1, y1);
    birchCtx.stroke();
  });

  // Pendulous golden-amber birch catkins hanging near lower twig forks
  for (const [kx, ky, ka] of [
    [452, 795, 0.12],
    [574, 768, -0.14],
    [372, 682, 0.18]
  ] as [number, number, number][]) {
    birchCtx.save();
    birchCtx.translate(kx, ky);
    birchCtx.rotate(ka);
    for (let s = 0; s < 8; s++) {
      birchCtx.fillStyle = s % 2 === 0 ? '#8c7238' : '#ad8f48';
      birchCtx.beginPath();
      birchCtx.ellipse(0, s * 7.5, 5.5 - s * 0.25, 4.5, 0, 0, Math.PI * 2);
      birchCtx.fill();
    }
    birchCtx.restore();
  }

  const birchLeafShades: [string, string, string][] = [
    ['#95b07e', '#b3cc98', '#6f8b5b'],
    ['#aec992', '#cbe2ae', '#82a06b'],
    ['#c5dda5', '#def0be', '#94b376'],
    ['#d5e8b3', '#ebf6cc', '#a4c082'],
    ['#e1efc0', '#f3f9d8', '#b3cb8d']
  ];
  for (const [x0, y0, cx, cy, x1, y1] of birchTwigs) {
    const count = 10;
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
        const [fill, tip, vein] = birchLeafShades[Math.floor(rBirch() * birchLeafShades.length)];
        drawBirchLeaf(
          birchCtx,
          px + (rBirch() - 0.5) * 12,
          py + (rBirch() - 0.5) * 12,
          twigAng + spread,
          72 + rBirch() * 48,
          34 + rBirch() * 22,
          fill,
          tip,
          vein
        );
      }
    }
  }
  const birchSprigMap = makeClampedTex(birchC, true);

  // -------------------------------------------------------------------------
  // TEXTURE B2: Palmate 5-Lobed Mountain Maple Leaf Cluster (1024x1024 alpha)
  // Finely serrated 5-lobed palmate autumn leaves with 5-ribbed venation!
  // -------------------------------------------------------------------------
  const [mapleC, mapleCtx] = makeCanvas(1024, 1024);
  mapleCtx.clearRect(0, 0, 1024, 1024);
  const rMaple = seededRandom(3021);

  const drawMapleLeaf = (
    ctx2: CanvasRenderingContext2D,
    x: number,
    y: number,
    ang: number,
    radius: number,
    centerHex: string,
    tipHex: string,
    veinHex: string
  ) => {
    ctx2.save();
    ctx2.translate(x, y);
    ctx2.rotate(ang);
    // Slender crimson-brown petiole
    ctx2.strokeStyle = '#5e2c1f';
    ctx2.lineWidth = 3.2;
    ctx2.beginPath();
    ctx2.moveTo(0, 0);
    ctx2.lineTo(0, -radius * 0.24);
    ctx2.stroke();

    ctx2.translate(0, -radius * 0.24);
    const lobes = [
      { a: -1.82, len: 0.54, w: 0.17 },
      { a: -0.92, len: 0.86, w: 0.21 },
      { a: 0.0, len: 1.02, w: 0.24 },
      { a: 0.92, len: 0.86, w: 0.21 },
      { a: 1.82, len: 0.54, w: 0.17 }
    ];
    const mGrad = ctx2.createRadialGradient(0, -radius * 0.25, radius * 0.08, 0, -radius * 0.35, radius);
    mGrad.addColorStop(0, centerHex);
    mGrad.addColorStop(1, tipHex);
    ctx2.fillStyle = mGrad;

    ctx2.beginPath();
    ctx2.moveTo(0, 0);
    for (let i = 0; i < lobes.length; i++) {
      const lb = lobes[i];
      const L = radius * lb.len;
      // Left serrated flank of lobe (2 sharp marginal teeth + acuminate apex)
      ctx2.lineTo(Math.sin(lb.a - lb.w * 1.05) * L * 0.44, -Math.cos(lb.a - lb.w * 1.05) * L * 0.44);
      ctx2.lineTo(Math.sin(lb.a - lb.w * 1.18) * L * 0.56, -Math.cos(lb.a - lb.w * 1.18) * L * 0.56);
      ctx2.lineTo(Math.sin(lb.a - lb.w * 0.82) * L * 0.63, -Math.cos(lb.a - lb.w * 0.82) * L * 0.63);
      ctx2.lineTo(Math.sin(lb.a - lb.w * 0.88) * L * 0.78, -Math.cos(lb.a - lb.w * 0.88) * L * 0.78);
      ctx2.lineTo(Math.sin(lb.a - lb.w * 0.45) * L * 0.84, -Math.cos(lb.a - lb.w * 0.45) * L * 0.84);
      // Pointed lobe tip
      ctx2.lineTo(Math.sin(lb.a) * L, -Math.cos(lb.a) * L);
      // Right serrated flank of lobe
      ctx2.lineTo(Math.sin(lb.a + lb.w * 0.45) * L * 0.84, -Math.cos(lb.a + lb.w * 0.45) * L * 0.84);
      ctx2.lineTo(Math.sin(lb.a + lb.w * 0.88) * L * 0.78, -Math.cos(lb.a + lb.w * 0.88) * L * 0.78);
      ctx2.lineTo(Math.sin(lb.a + lb.w * 0.82) * L * 0.63, -Math.cos(lb.a + lb.w * 0.82) * L * 0.63);
      ctx2.lineTo(Math.sin(lb.a + lb.w * 1.18) * L * 0.56, -Math.cos(lb.a + lb.w * 1.18) * L * 0.56);
      ctx2.lineTo(Math.sin(lb.a + lb.w * 1.05) * L * 0.44, -Math.cos(lb.a + lb.w * 1.05) * L * 0.44);
      if (i < lobes.length - 1) {
        const midA = (lb.a + lobes[i + 1].a) * 0.5;
        ctx2.lineTo(Math.sin(midA) * radius * 0.30, -Math.cos(midA) * radius * 0.30);
      }
    }
    ctx2.closePath();
    ctx2.fill();

    // Palmate 5-ribbed primary veins + fine lateral veinlets
    ctx2.strokeStyle = veinHex;
    ctx2.lineWidth = 2.0;
    ctx2.beginPath();
    for (const lb of lobes) {
      const L = radius * lb.len;
      ctx2.moveTo(0, 0);
      ctx2.lineTo(Math.sin(lb.a) * L * 0.88, -Math.cos(lb.a) * L * 0.88);
    }
    ctx2.stroke();

    ctx2.lineWidth = 1.15;
    ctx2.beginPath();
    for (const lb of lobes) {
      const L = radius * lb.len;
      for (const vf of [0.42, 0.65]) {
        const vx = Math.sin(lb.a) * L * vf;
        const vy = -Math.cos(lb.a) * L * vf;
        ctx2.moveTo(vx, vy);
        ctx2.lineTo(
          Math.sin(lb.a - lb.w * 0.75) * L * (vf + 0.14),
          -Math.cos(lb.a - lb.w * 0.75) * L * (vf + 0.14)
        );
        ctx2.moveTo(vx, vy);
        ctx2.lineTo(
          Math.sin(lb.a + lb.w * 0.75) * L * (vf + 0.14),
          -Math.cos(lb.a + lb.w * 0.75) * L * (vf + 0.14)
        );
      }
    }
    ctx2.stroke();
    ctx2.restore();
  };

  mapleCtx.strokeStyle = '#4c2e22';
  mapleCtx.lineCap = 'round';
  birchTwigs.forEach(([x0, y0, cx, cy, x1, y1], idx) => {
    mapleCtx.lineWidth = idx === 0 ? 10.8 : 5.4;
    mapleCtx.beginPath();
    mapleCtx.moveTo(x0, y0);
    mapleCtx.quadraticCurveTo(cx, cy, x1, y1);
    mapleCtx.stroke();
  });

  const mapleShades: [string, string, string][] = [
    ['#e6c896', '#cf9c68', '#9c6e42'],
    ['#f0d5a2', '#d9a86c', '#ad7e4c'],
    ['#f5e0b2', '#e2b97c', '#b88c54'],
    ['#deb282', '#c48658', '#8f5c36'],
    ['#ebd094', '#d49d64', '#a47642']
  ];
  for (const [x0, y0, cx, cy, x1, y1] of birchTwigs) {
    const count = 7;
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
        const [centerCol, tipCol, vein] = mapleShades[Math.floor(rMaple() * mapleShades.length)];
        drawMapleLeaf(
          mapleCtx,
          px + (rMaple() - 0.5) * 16,
          py + (rMaple() - 0.5) * 16,
          twigAng + spread,
          74 + rMaple() * 42,
          centerCol,
          tipCol,
          vein
        );
      }
    }
  }
  const mapleSprigMap = makeClampedTex(mapleC, true);

  // -------------------------------------------------------------------------
  // TEXTURE C: Authentic Bipinnate Forest Fern Frond (1024x1024 alpha-cutout)
  // Curved grooved central rachis + 26 pairs of finely incised serrated pinnae!
  // -------------------------------------------------------------------------
  const [fernC, fernCtx] = makeCanvas(1024, 1024);
  fernCtx.clearRect(0, 0, 1024, 1024);
  const rFern = seededRandom(3031);

  for (let y = 1008; y >= 32; y -= 3) {
    const f = (1008 - y) / (1008 - 32);
    const rx = 512 + Math.sin(f * Math.PI * 1.1) * 8.5;
    const w = lerp(15.0, 2.6, f);
    fernCtx.fillStyle = f < 0.24 ? '#4a5d33' : '#6f994f';
    fernCtx.fillRect(rx - w * 0.5, y, w, 4);
  }

  const pinnaePairs = 26;
  for (let p = 0; p < pinnaePairs; p++) {
    const f = p / (pinnaePairs - 1);
    const py = lerp(942, 48, f);
    const px = 512 + Math.sin(f * Math.PI * 1.1) * 8.5;
    const env = Math.sin(Math.pow(f, 0.72) * Math.PI * 0.94 + 0.14);
    const pinnaLen = lerp(132, 452, env) * lerp(1.0, 0.14, Math.pow(f, 2.2));
    const pinnaW = lerp(35, 12, f);

    for (const side of [-1, 1]) {
      const ang = side * lerp(1.32, 0.62, f) + (rFern() - 0.5) * 0.04;
      const dx = Math.sin(ang);
      const dy = -Math.cos(ang);
      const nx = -dy * side;
      const ny = dx * side;

      const subLobes = Math.max(5, Math.round(pinnaLen / 26));
      fernCtx.fillStyle = p % 2 === 0 ? '#5c8d46' : '#4d7e3b';
      fernCtx.beginPath();
      fernCtx.moveTo(px, py);
      for (let s = 1; s <= subLobes; s++) {
        const sf = s / (subLobes + 0.5);
        const wHere = pinnaW * (1 - sf * 0.84) * (0.65 + 0.35 * Math.sin(sf * Math.PI));
        const bx = px + dx * pinnaLen * sf;
        const by = py + dy * pinnaLen * sf;
        fernCtx.lineTo(bx - dx * 5 + nx * wHere * 0.32, by - dy * 5 + ny * wHere * 0.32);
        fernCtx.lineTo(bx + nx * wHere * 1.04, by + ny * wHere * 1.04);
        fernCtx.lineTo(bx + dx * 4 + nx * wHere * 0.76, by + dy * 4 + ny * wHere * 0.76);
      }
      fernCtx.lineTo(px + dx * pinnaLen, py + dy * pinnaLen);
      for (let s = subLobes; s >= 1; s--) {
        const sf = s / (subLobes + 0.5);
        const wHere = pinnaW * (1 - sf * 0.84) * (0.65 + 0.35 * Math.sin(sf * Math.PI));
        const bx = px + dx * pinnaLen * sf;
        const by = py + dy * pinnaLen * sf;
        fernCtx.lineTo(bx + dx * 4 - nx * wHere * 0.72, by + dy * 4 - ny * wHere * 0.72);
        fernCtx.lineTo(bx - nx * wHere * 0.96, by - ny * wHere * 0.96);
        fernCtx.lineTo(bx - dx * 5 - nx * wHere * 0.28, by - dy * 5 - ny * wHere * 0.28);
      }
      fernCtx.closePath();
      fernCtx.fill();

      // Sunlit pinna midvein + subtle pinnule veinlets
      fernCtx.strokeStyle = '#89b965';
      fernCtx.lineWidth = lerp(3.4, 1.3, f);
      fernCtx.beginPath();
      fernCtx.moveTo(px, py);
      fernCtx.lineTo(px + dx * pinnaLen * 0.93, py + dy * pinnaLen * 0.93);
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
  // TEXTURE D2: High-Contrast White Nordic Birch Bark (1024x1024)
  // Chalk-white papery bark, dark horizontal lenticel bands & craggy basal fissures!
  // -------------------------------------------------------------------------
  const [bbC, bbCtx] = makeCanvas(1024, 1024);
  const [bbBC, bbBCtx] = makeCanvas(1024, 1024);
  const rBB = seededRandom(4606);
  bbCtx.fillStyle = '#f3efe6';
  bbCtx.fillRect(0, 0, 1024, 1024);
  bbBCtx.fillStyle = '#a4a4a4';
  bbBCtx.fillRect(0, 0, 1024, 1024);

  // Subtle horizontal papery birch grain bands
  for (let y = 0; y < 1024; y += 3) {
    const tint = (rBB() - 0.5) * 16 + Math.sin(y * 0.04) * 5;
    const r = clamp(243 + tint, 212, 254);
    const g = clamp(238 + tint, 206, 252);
    const b = clamp(228 + tint, 194, 246);
    bbCtx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    bbCtx.fillRect(0, y, 1024, 3);
  }

  // Warm amber-cinnamon papery inner-bark peel exposures
  for (let i = 0; i < 42; i++) {
    const x = rBB() * 940;
    const y = rBB() * 760;
    const w = 44 + rBB() * 120;
    const h = 8 + rBB() * 24;
    bbCtx.fillStyle = `rgba(182, 134, 86, ${0.24 + rBB() * 0.22})`;
    bbCtx.fillRect(x, y, w, h);
    bbBCtx.fillStyle = '#7c7c7c';
    bbBCtx.fillRect(x, y, w, h);
  }

  // High-contrast dark charcoal horizontal lenticel bands (wrapped seamlessly across X!)
  for (let i = 0; i < 620; i++) {
    const x = rBB() * 1024;
    const y = rBB() * 880;
    const len = 18 + Math.pow(rBB(), 1.6) * 155;
    const thick = 1.8 + rBB() * 5.2;
    const dark = 14 + Math.floor(rBB() * 26);
    const alpha = 0.82 + rBB() * 0.16;
    for (const ox of [-1024, 0, 1024]) {
      if (x + ox + len < 0 || x + ox > 1024) continue;
      bbCtx.fillStyle = `rgba(${dark},${dark},${dark + 1},${alpha})`;
      bbCtx.beginPath();
      bbCtx.ellipse(x + ox + len * 0.5, y, len * 0.5, thick * 0.5, 0, 0, Math.PI * 2);
      bbCtx.fill();
      bbBCtx.fillStyle = '#282828';
      bbBCtx.fillRect(x + ox, y - thick * 0.5, len, thick + 1.5);
    }
  }

  // Characteristic dark diamond/chevron branch-knot scars
  for (let i = 0; i < 34; i++) {
    const x = 40 + rBB() * 944;
    const y = 60 + rBB() * 760;
    const w = 36 + rBB() * 68;
    const h = 18 + rBB() * 34;
    bbCtx.fillStyle = 'rgba(18, 17, 16, 0.92)';
    bbCtx.beginPath();
    bbCtx.moveTo(x - w * 0.5, y + h * 0.35);
    bbCtx.lineTo(x, y - h * 0.5);
    bbCtx.lineTo(x + w * 0.5, y + h * 0.35);
    bbCtx.lineTo(x, y - h * 0.08);
    bbCtx.closePath();
    bbCtx.fill();
    bbBCtx.fillStyle = '#161616';
    bbBCtx.beginPath();
    bbBCtx.ellipse(x, y, w * 0.45, h * 0.35, 0, 0, Math.PI * 2);
    bbBCtx.fill();
  }

  // Deep rugged dark charcoal craggy basal bark fissures at trunk base (y in [740..1024] -> uv.y in [0..0.28])
  const baseGrad = bbCtx.createLinearGradient(0, 790, 0, 1024);
  baseGrad.addColorStop(0, 'rgba(30, 31, 33, 0.0)');
  baseGrad.addColorStop(0.45, 'rgba(28, 29, 31, 0.72)');
  baseGrad.addColorStop(1, 'rgba(20, 21, 22, 0.96)');
  bbCtx.fillStyle = baseGrad;
  bbCtx.fillRect(0, 790, 1024, 234);

  const fissureCols = 32;
  for (let c = 0; c < fissureCols; c++) {
    const cx = (c + 0.5) * (1024 / fissureCols) + (rBB() - 0.5) * 14;
    const topY = 675 + rBB() * 165;
    const baseW = 22 + rBB() * 26;
    bbCtx.fillStyle = `rgb(${16 + ((rBB() * 14) | 0)},${17 + ((rBB() * 14) | 0)},${18 + ((rBB() * 14) | 0)})`;
    bbCtx.beginPath();
    bbCtx.moveTo(cx - baseW * 0.5, 1024);
    bbCtx.lineTo(cx - baseW * 0.22, (1024 + topY) * 0.5);
    bbCtx.lineTo(cx + (rBB() - 0.5) * 10, topY);
    bbCtx.lineTo(cx + baseW * 0.22, (1024 + topY) * 0.5);
    bbCtx.lineTo(cx + baseW * 0.5, 1024);
    bbCtx.closePath();
    bbCtx.fill();

    bbBCtx.fillStyle = '#101010';
    bbBCtx.beginPath();
    bbBCtx.moveTo(cx - baseW * 0.42, 1024);
    bbBCtx.lineTo(cx, topY);
    bbBCtx.lineTo(cx + baseW * 0.42, 1024);
    bbBCtx.closePath();
    bbBCtx.fill();
  }

  const birchBarkMap = new THREE.CanvasTexture(bbC);
  birchBarkMap.wrapS = THREE.RepeatWrapping;
  birchBarkMap.wrapT = THREE.ClampToEdgeWrapping;
  birchBarkMap.anisotropy = 8;
  birchBarkMap.colorSpace = THREE.SRGBColorSpace;
  birchBarkMap.needsUpdate = true;

  const birchBarkBump = new THREE.CanvasTexture(bbBC);
  birchBarkBump.wrapS = THREE.RepeatWrapping;
  birchBarkBump.wrapT = THREE.ClampToEdgeWrapping;
  birchBarkBump.anisotropy = 8;
  birchBarkBump.needsUpdate = true;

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
 * Builds a high-resolution craggy stratified basalt/granite rock formation with:
 * - 9 sharp tectonic fracture cleavage facets + true stepped sedimentary strata ledges
 * - Carved 3D jointing fissure cracks + geometric ridge/cavity curvature evaluation
 * - True 32-degree Crease-Angle Split Normals (smooth across continuous rock faces, razor-crisp
 *   across fracture ridges, strata risers & cracks — neither rubbery round pebbles nor coarse origami!)
 * - Calibrated mineral strata colors, weathered pale ridge edge-wear highlights, deep cavity AO,
 *   and raised 3D vibrant emerald alpine cushion-moss shelves.
 */
function createStratifiedRockGeometry(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
  mossStrength = 0.85,
  detail = 3,
  wetness = 0.0
): THREE.BufferGeometry {
  const rand = seededRandom(seed);
  const rawGeo = new THREE.IcosahedronGeometry(1, detail);
  const rawPos = rawGeo.attributes.position;

  // 1) Weld coincident unit-sphere vertices so we have full topological adjacency
  const vertMap = new Map<string, number>();
  const unitVerts: [number, number, number][] = [];
  const indices: number[] = [];

  for (let i = 0; i < rawPos.count; i++) {
    const ux = rawPos.getX(i);
    const uy = rawPos.getY(i);
    const uz = rawPos.getZ(i);
    const key = `${Math.round(ux * 100000)}_${Math.round(uy * 100000)}_${Math.round(uz * 100000)}`;
    let idx = vertMap.get(key);
    if (idx === undefined) {
      idx = unitVerts.length;
      vertMap.set(key, idx);
      unitVerts.push([ux, uy, uz]);
    }
    indices.push(idx);
  }
  rawGeo.dispose();

  const vCount = unitVerts.length;
  const triCount = indices.length / 3;
  const wPos = new Float32Array(vCount * 3);
  const creviceFactors = new Float32Array(vCount);
  const strataBands = new Float32Array(vCount);

  const p1 = rand() * 12.0;
  const p2 = rand() * 12.0;
  const p3 = rand() * 12.0;
  const p4 = rand() * 12.0;

  // 9 crisp multi-angle tectonic fracture cleavage planes slicing angular cliff facets & blocky joints
  const planes: { nx: number; ny: number; nz: number; d: number; strength: number }[] = [];
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + (rand() - 0.5) * 0.58;
    const elev = -0.22 + rand() * 0.88;
    planes.push({
      nx: Math.cos(a) * Math.cos(elev),
      ny: Math.sin(elev),
      nz: Math.sin(a) * Math.cos(elev),
      d: 0.55 + rand() * 0.24,
      strength: 0.82 + rand() * 0.14
    });
  }

  const fract = (v: number) => v - Math.floor(v);

  for (let i = 0; i < vCount; i++) {
    let [vx, vy, vz] = unitVerts[i];

    // Stepped horizontal sedimentary / columnar basalt strata terraces (flat shelf + sharp riser!)
    const bedCoord =
      vy * 4.6 +
      0.32 * Math.sin(vx * 2.5 + vz * 2.2 + p1) +
      0.16 * Math.cos(vx * 4.6 - vz * 4.1 + p2);
    const bedF = fract(bedCoord);
    const steppedShelf = (Math.floor(bedCoord) + smoothstep(0.58, 0.90, bedF) - bedCoord) * 0.115;
    strataBands[i] = clamp(0.5 + 0.5 * Math.sin(bedCoord * 2.1 + p3), 0, 1);

    // 3-octave sharpened Ridged Multifractal crags & angular rock spines
    const rOct1 = Math.pow(1.0 - Math.abs(Math.sin(vx * 2.5 + vz * 2.3 + vy * 1.4 + p1)), 1.55);
    const rOct2 = Math.pow(1.0 - Math.abs(Math.cos(vx * 5.2 - vz * 4.8 + vy * 3.3 + p2)), 1.45);
    const rOct3 = 1.0 - Math.abs(Math.sin((vx - vz) * 10.4 + vy * 8.6 + p4));

    // Deep 3D carved vertical/diagonal jointing fissure cracks
    const fissureA = Math.max(
      0,
      1.0 - Math.abs(Math.sin(vx * 3.4 - vz * 3.1 + vy * 1.1 + p2)) * 4.1
    );
    const fissureB = Math.max(
      0,
      1.0 - Math.abs(Math.sin(vy * 5.4 + (vx + vz) * 1.8 + p4)) * 4.5
    );
    const crevice = clamp(fissureA * fissureA * 0.95 + fissureB * fissureB * 0.78, 0, 1);
    creviceFactors[i] = crevice;

    const disp =
      0.80 +
      rOct1 * 0.21 +
      rOct2 * 0.082 +
      rOct3 * 0.026 -
      crevice * 0.105;

    vx = vx * disp + vx * steppedShelf * 0.55;
    vy = vy * disp + steppedShelf * 0.75;
    vz = vz * disp + vz * steppedShelf * 0.55;

    // Sharp tectonic fracture cuts (tight 0.008 mineral chamfer keeps crisp angular rock ridges!)
    for (const pl of planes) {
      const proj = vx * pl.nx + vy * pl.ny + vz * pl.nz;
      if (proj > pl.d) {
        const over = proj - pl.d;
        const crispCut = (over * over) / (over + 0.008);
        const push = crispCut * pl.strength;
        vx -= pl.nx * push;
        vy -= pl.ny * push;
        vz -= pl.nz * push;
      }
    }

    // Terraced top ledge & stable grounded base
    if (vy > 0.62) vy = 0.62 + (vy - 0.62) * 0.28;
    if (vy < -0.58) vy = -0.58 + (vy + 0.58) * 0.22;

    wPos[i * 3] = vx * rx;
    wPos[i * 3 + 1] = vy * ry;
    wPos[i * 3 + 2] = vz * rz;
  }

  // Build temporary welded normals + neighbor ring centroids to evaluate 3D ridge convexity & moss shelves
  const weldedGeo = new THREE.BufferGeometry();
  weldedGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
  weldedGeo.setIndex(indices);
  weldedGeo.computeVertexNormals();
  const wNorm = weldedGeo.attributes.normal;

  // Compute 1-ring neighbor average position for true 3D geometric ridge/cavity curvature!
  const nbrSum = new Float32Array(vCount * 3);
  const nbrDeg = new Uint16Array(vCount);
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3];
    const i1 = indices[t * 3 + 1];
    const i2 = indices[t * 3 + 2];
    const pairs: [number, number][] = [
      [i0, i1],
      [i1, i2],
      [i2, i0]
    ];
    for (const [a, b] of pairs) {
      nbrSum[a * 3] += wPos[b * 3];
      nbrSum[a * 3 + 1] += wPos[b * 3 + 1];
      nbrSum[a * 3 + 2] += wPos[b * 3 + 2];
      nbrDeg[a]++;
      nbrSum[b * 3] += wPos[a * 3];
      nbrSum[b * 3 + 1] += wPos[a * 3 + 1];
      nbrSum[b * 3 + 2] += wPos[a * 3 + 2];
      nbrDeg[b]++;
    }
  }

  const curvature = new Float32Array(vCount); // >0 = sharp convex ridge edge, <0 = concave crevice/pocket
  const mossAmounts = new Float32Array(vCount);
  const avgScale = (rx + ry + rz) / 3.0;

  for (let i = 0; i < vCount; i++) {
    let px = wPos[i * 3];
    let py = wPos[i * 3 + 1];
    let pz = wPos[i * 3 + 2];
    const nx = wNorm.getX(i);
    const ny = wNorm.getY(i);
    const nz = wNorm.getZ(i);

    const deg = Math.max(1, nbrDeg[i]);
    const dx = px - nbrSum[i * 3] / deg;
    const dy = py - nbrSum[i * 3 + 1] / deg;
    const dz = pz - nbrSum[i * 3 + 2] / deg;
    // Signed Laplacian mean-curvature projection along outward normal
    curvature[i] = clamp(((dx * nx + dy * ny + dz * nz) / Math.max(0.18, avgScale)) * 16.0, -1.0, 1.0);

    // Physical 3D raised pillowy velvet cushion-moss caps on upward-facing ledges
    if (mossStrength > 0.01 && ny > 0.50) {
      const patchNoise =
        0.5 +
        0.34 * Math.sin(px * 3.1 - pz * 3.3 + p2) +
        0.18 * Math.cos(px * 6.8 + pz * 5.9 + p3);
      const slopeMask = smoothstep(0.52, 0.80, ny + (patchNoise - 0.5) * 0.20);
      const heightMask = smoothstep(-ry * 0.24, ry * 0.20, py);
      const mAmt = clamp(
        slopeMask * heightMask * mossStrength * (1.0 - creviceFactors[i] * 0.75),
        0,
        1
      );
      mossAmounts[i] = mAmt;

      if (mAmt > 0.06) {
        const cushionLift = mAmt * (0.024 + 0.020 * patchNoise);
        px += nx * cushionLift * 0.30;
        py += cushionLift;
        pz += nz * cushionLift * 0.30;
        wPos[i * 3] = px;
        wPos[i * 3 + 1] = py;
        wPos[i * 3 + 2] = pz;
      }
    }
  }
  weldedGeo.dispose();

  // 2) Compute per-vertex geological colors (calibrated for `tex.slateMap` ~0.5 mid-grey albedo!)
  const vColors = new Float32Array(vCount * 3);
  const darkSlateLayer = new THREE.Color('#6e7985');
  const brightGraniteLayer = new THREE.Color('#b6c1cc');
  const warmQuartzVein = new THREE.Color('#afa192');
  const ridgeEdgeHighlight = new THREE.Color('#dce5ee');
  const lichenPatchCol = new THREE.Color('#b2bfa4');
  // Vibrant emerald-chartreuse moss multipliers so `slateMap * vertexColor` renders rich alpine moss!
  const deepEmeraldMoss = new THREE.Color('#6ba64c');
  const sunlitVelvetMoss = new THREE.Color('#b4e675');
  const tmp = new THREE.Color();
  const mossCol = new THREE.Color();

  for (let i = 0; i < vCount; i++) {
    const px = wPos[i * 3];
    const py = wPos[i * 3 + 1];
    const pz = wPos[i * 3 + 2];
    const ny = wNorm.getY(i);
    const curv = curvature[i];

    const band = strataBands[i];
    const mineralGrain = 0.5 + 0.5 * Math.sin(px * 4.5 + py * 6.8 - pz * 4.1 + p1);
    tmp.copy(darkSlateLayer).lerp(brightGraniteLayer, clamp(band * 0.68 + mineralGrain * 0.32, 0, 1));
    tmp.lerp(
      warmQuartzVein,
      clamp(Math.sin(py * 4.2 + px * 2.1 + p4) * 0.5 + 0.5, 0, 1) * 0.28
    );

    // Crisp weathered mineral edge-wear highlight along sharp convex geological fracture ridges!
    if (curv > 0.08 && mossAmounts[i] < 0.3) {
      tmp.lerp(ridgeEdgeHighlight, clamp((curv - 0.08) * 0.68, 0, 0.55) * (1.0 - wetness * 0.35));
    }

    // Pale crustose alpine rock lichen flecks on dry sun-facing shoulders
    const lichenNoise = Math.sin(px * 8.1 + pz * 8.6 + py * 5.4 + p3);
    if (lichenNoise > 0.64 && wetness < 0.45 && ny > 0.04 && mossAmounts[i] < 0.22) {
      tmp.lerp(lichenPatchCol, ((lichenNoise - 0.64) / 0.36) * 0.42 * (1.0 - wetness));
    }

    // Lush 2-tone velvet alpine cushion moss on horizontal shelves
    const mAmt = mossAmounts[i];
    if (mAmt > 0.01) {
      const mVar = 0.5 + 0.5 * Math.sin(px * 3.5 - pz * 3.9 + p2);
      mossCol.copy(deepEmeraldMoss).lerp(sunlitVelvetMoss, clamp(mVar * 0.7 + mAmt * 0.3, 0, 1));
      tmp.lerp(mossCol, clamp(mAmt * 0.95, 0, 0.95));
    }

    // Natural wet cascade splash-zone darkening (without crushing rock to pitch black!)
    if (wetness > 0.01) {
      const splashHeightFade = 1.0 - smoothstep(-ry * 0.45, ry * 0.65, py) * 0.45;
      const wetFactor = clamp(wetness * splashHeightFade * (1.0 - mAmt * 0.65), 0, 0.85);
      tmp.multiplyScalar(1.0 - wetFactor * 0.26);
    }

    // High-contrast 3D fissure crevice + concave pocket + undercut + base ground contact AO!
    const cavityOcc = curv < -0.05 ? clamp((-curv - 0.05) * 0.65, 0, 0.42) : 0.0;
    const creviceAO = 1.0 - clamp(creviceFactors[i] * 0.58 + cavityOcc, 0, 0.68);
    const undercutAO = ny < 0 ? 1.0 + ny * 0.32 : 1.0;
    const baseAO = lerp(0.66, 1.06, smoothstep(-ry * 0.68, -ry * 0.08, py));
    tmp.multiplyScalar(creviceAO * undercutAO * baseAO);

    vColors[i * 3] = tmp.r;
    vColors[i * 3 + 1] = tmp.g;
    vColors[i * 3 + 2] = tmp.b;
  }

  // 3) Build 31-degree Crease-Angle Split-Normal Mesh:
  //    Smoothly shades gently curved surfaces (<31 deg) while breaking normals razor-crisply
  //    across tectonic fracture edges, stepped strata risers & carved fissure cracks (>=31 deg)!
  const faceNormals = new Float32Array(triCount * 3);
  const vertTris: number[][] = Array.from({ length: vCount }, () => []);

  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3];
    const i1 = indices[t * 3 + 1];
    const i2 = indices[t * 3 + 2];
    vertTris[i0].push(t);
    vertTris[i1].push(t);
    vertTris[i2].push(t);

    const ax = wPos[i1 * 3] - wPos[i0 * 3];
    const ay = wPos[i1 * 3 + 1] - wPos[i0 * 3 + 1];
    const az = wPos[i1 * 3 + 2] - wPos[i0 * 3 + 2];
    const bx = wPos[i2 * 3] - wPos[i0 * 3];
    const by = wPos[i2 * 3 + 1] - wPos[i0 * 3 + 1];
    const bz = wPos[i2 * 3 + 2] - wPos[i0 * 3 + 2];
    // Area-weighted face normal (cross product without pre-normalizing weights larger faces naturally)
    let cx = ay * bz - az * by;
    let cy = az * bx - ax * bz;
    let cz = ax * by - ay * bx;
    const len = Math.hypot(cx, cy, cz) || 1e-8;
    faceNormals[t * 3] = cx / len;
    faceNormals[t * 3 + 1] = cy / len;
    faceNormals[t * 3 + 2] = cz / len;
  }

  const CREASE_COS = Math.cos((31.0 * Math.PI) / 180.0); // ~0.857
  const outVertCount = triCount * 3;
  const outPos = new Float32Array(outVertCount * 3);
  const outNorm = new Float32Array(outVertCount * 3);
  const outUv = new Float32Array(outVertCount * 2);
  const outCol = new Float32Array(outVertCount * 3);

  for (let t = 0; t < triCount; t++) {
    const fnx = faceNormals[t * 3];
    const fny = faceNormals[t * 3 + 1];
    const fnz = faceNormals[t * 3 + 2];

    // Per-triangle box/triplanar dominant projection axis for crisp, distortion-free slate mineral UVs!
    const anx = Math.abs(fnx);
    const any = Math.abs(fny);
    const anz = Math.abs(fnz);
    const axis = anx >= any && anx >= anz ? 0 : any >= anz ? 1 : 2;

    for (let k = 0; k < 3; k++) {
      const vi = indices[t * 3 + k];
      const outIdx = t * 3 + k;

      const px = wPos[vi * 3];
      const py = wPos[vi * 3 + 1];
      const pz = wPos[vi * 3 + 2];
      outPos[outIdx * 3] = px;
      outPos[outIdx * 3 + 1] = py;
      outPos[outIdx * 3 + 2] = pz;

      // Average only neighbor triangles within the 31-deg geological crease threshold
      // (moss pillows smooth across slightly wider 52-deg angle so moss caps look soft & organic!)
      const localCreaseCos = mossAmounts[vi] > 0.42 ? 0.615 : CREASE_COS;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      const adj = vertTris[vi];
      for (let m = 0; m < adj.length; m++) {
        const t2 = adj[m];
        const n2x = faceNormals[t2 * 3];
        const n2y = faceNormals[t2 * 3 + 1];
        const n2z = faceNormals[t2 * 3 + 2];
        if (fnx * n2x + fny * n2y + fnz * n2z >= localCreaseCos) {
          sx += n2x;
          sy += n2y;
          sz += n2z;
        }
      }
      const nLen = Math.hypot(sx, sy, sz) || 1.0;
      outNorm[outIdx * 3] = sx / nLen;
      outNorm[outIdx * 3 + 1] = sy / nLen;
      outNorm[outIdx * 3 + 2] = sz / nLen;

      // Exact world-meter box-projected UVs (zero stretching on vertical cliffs OR flat shelves!)
      if (axis === 0) {
        outUv[outIdx * 2] = pz * 0.85;
        outUv[outIdx * 2 + 1] = py * 0.85;
      } else if (axis === 1) {
        outUv[outIdx * 2] = px * 0.85;
        outUv[outIdx * 2 + 1] = pz * 0.85;
      } else {
        outUv[outIdx * 2] = px * 0.85;
        outUv[outIdx * 2 + 1] = py * 0.85;
      }

      outCol[outIdx * 3] = vColors[vi * 3];
      outCol[outIdx * 3 + 1] = vColors[vi * 3 + 1];
      outCol[outIdx * 3 + 2] = vColors[vi * 3 + 2];
    }
  }

  const outGeo = new THREE.BufferGeometry();
  outGeo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  outGeo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  outGeo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  outGeo.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  return outGeo;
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
 * Builds a parabolic plunging waterfall curtain mesh (20x24 subdivisions) with longitudinal
 * rock-split chute ridges flowing forward (+Z) and downward (-Y). uv.y: 0 = crest -> 1 = plunge.
 */
function createWaterfallCurtainGeometry(
  topW: number,
  bottomW: number,
  dropH: number,
  forwardThrow: number,
  seed = 0
): THREE.BufferGeometry {
  const segX = 20;
  const segY = 24;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const phase = (seed % 97) * 0.13;

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY; // 0 = crest lip, 1 = plunge impact
    const y = -Math.pow(v, 1.58) * dropH;
    const z = Math.sin(v * Math.PI * 0.56) * forwardThrow;
    const w = lerp(topW, bottomW, Math.pow(v, 0.92));
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const x = (u - 0.5) * w;
      const edgeEnv = Math.sin(u * Math.PI);
      // Longitudinal rock-split ridges & chute furrows persisting from basalt lip to plunge
      const splitRidge =
        (Math.sin(u * Math.PI * 5.0 + phase) * 0.054 +
          Math.cos(u * Math.PI * 11.0 - phase * 0.8) * 0.024 +
          Math.sin(u * Math.PI * 3.0 + 0.55) * 0.036) *
        edgeEnv *
        (0.45 + 0.55 * v);
      const centerCrown = edgeEnv * 0.042 * (1 - v * 0.35);
      positions.push(x, y, z + splitRidge + centerCrown);
      uvs.push(u, v);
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
 * Builds a slender curving 3D rock-hugging side rivulet ribbon trickling down cliff crevices.
 * uv.y: 0 = upper headwater cleft -> 1 = lower splash entry.
 */
function createRockRivuletRibbonGeometry(
  points: [number, number, number][],
  topW: number,
  botW: number
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
  );
  const segY = 26;
  const segX = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const side = new THREE.Vector3();
  const surfN = new THREE.Vector3();
  const worldForward = new THREE.Vector3(0, 0.35, 1).normalize();

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY;
    curve.getPoint(v, pt);
    curve.getTangent(v, tan);
    side.crossVectors(tan, worldForward);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    surfN.crossVectors(side, tan).normalize();
    if (surfN.z < 0) surfN.negate();

    const halfW = lerp(topW, botW, v) * 0.5;
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const across = (u - 0.5) * 2.0; // -1..+1
      const crown = Math.sin(u * Math.PI) * 0.022;
      positions.push(
        pt.x + side.x * across * halfW + surfN.x * crown,
        pt.y + side.y * across * halfW + surfN.y * crown,
        pt.z + side.z * across * halfW + surfN.z * crown
      );
      uvs.push(u, v);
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
 * Builds a sculpted low-profile 3D billowing whitewater plunge-pool foam boil / hydraulic collar.
 * uv.x: azimuth 0..1, uv.y: normalized radial distance 0 (core) -> 1 (feathered perimeter).
 */
function createChurningFoamBoilGeometry(
  rx: number,
  ry: number,
  rz: number,
  seed: number
): THREE.BufferGeometry {
  const rand = seededRandom(seed);
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const segAng = 28;
  const segRad = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let ir = 0; ir <= segRad; ir++) {
    const rFrac = ir / segRad;
    // Hydraulic jump boil profile: raised central surge + rolling collar crest at r~0.48, tapering to 0
    const dome = Math.cos(rFrac * Math.PI * 0.5);
    const collarWave = Math.sin(Math.pow(rFrac, 0.82) * Math.PI) * 0.92;
    const baseH = (dome * 0.52 + collarWave * 0.64) * (1 - smoothstep(0.76, 1.0, rFrac));

    for (let ia = 0; ia <= segAng; ia++) {
      const u = ia / segAng;
      const ang = u * Math.PI * 2;
      const lobe =
        1.0 +
        0.14 * Math.sin(ang * 5.0 + p1) * rFrac +
        0.09 * Math.cos(ang * 8.0 - p2) * rFrac;
      const billowH =
        1.0 +
        0.22 * Math.sin(ang * 6.0 + rFrac * 5.0 + p1) +
        0.14 * Math.cos(ang * 9.0 - p2);

      const px = Math.cos(ang) * rx * rFrac * lobe;
      const pz = Math.sin(ang) * rz * rFrac * lobe;
      const py = Math.max(0, baseH * billowH * ry);
      positions.push(px, py, pz);
      uvs.push(u, rFrac);
    }
  }

  const stride = segAng + 1;
  for (let ir = 0; ir < segRad; ir++) {
    for (let ia = 0; ia < segAng; ia++) {
      const a = ir * stride + ia;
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
 * Builds a botanical notched floating alpine water lily pad with subtly upturned bronze-jade rim.
 */
function createWaterLilyPadGeometry(): THREE.BufferGeometry {
  const segAng = 26;
  const segRad = 4;
  const notchHalf = 0.23; // ~26 deg V-cleft sinus
  const span = Math.PI * 2 - notchHalf * 2;

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const colCenter = new THREE.Color('#1c4727');
  const colMid = new THREE.Color('#2d6334');
  const colRim = new THREE.Color('#4c5228');
  const tmp = new THREE.Color();

  for (let ir = 0; ir <= segRad; ir++) {
    const rf = ir / segRad;
    const lipY = rf > 0.78 ? ((rf - 0.78) / 0.22) * 0.016 : rf * 0.002;
    for (let ia = 0; ia <= segAng; ia++) {
      const af = ia / segAng;
      const ang = notchHalf + af * span;
      // Subtle rounded sinus lobe near cleft edges
      const cleftRound = smoothstep(0.0, 0.08, af) * smoothstep(1.0, 0.92, af);
      const r = rf * (0.86 + 0.14 * cleftRound) * (1.0 + 0.025 * Math.sin(ang * 9.0));
      const veinRipple = Math.sin(ang * 14.0) * 0.0018 * rf;
      positions.push(Math.cos(ang) * r, lipY + veinRipple, Math.sin(ang) * r);

      if (rf < 0.65) {
        tmp.copy(colCenter).lerp(colMid, rf / 0.65);
      } else {
        tmp.copy(colMid).lerp(colRim, (rf - 0.65) / 0.35);
      }
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  const stride = segAng + 1;
  for (let ir = 0; ir < segRad; ir++) {
    for (let ia = 0; ia < segAng; ia++) {
      const a = ir * stride + ia;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a multi-tier sculpted alpine water lily blossom (outer sepals, 2 cupped ivory-blush
 * petal rings, and golden-amber stamen crown — single draw call via vertex colors!).
 */
function createWaterLilyBlossomGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const pushPetalRing = (
    count: number,
    angOffset: number,
    len: number,
    width: number,
    liftAng: number,
    yBase: number,
    baseCol: THREE.Color,
    tipCol: THREE.Color
  ) => {
    const tmp = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const yaw = angOffset + (i / count) * Math.PI * 2;
      const cY = Math.cos(yaw);
      const sY = Math.sin(yaw);
      const cL = Math.cos(liftAng);
      const sL = Math.sin(liftAng);
      const v0 = positions.length / 3;

      // 5-vertex cupped pointed petal: base(0), left-mid(1), center-mid(2), right-mid(3), tip(4)
      const localPts: [number, number, number, number][] = [
        [0, 0, 0.012, 0.0],
        [-width * 0.5, 0.008, len * 0.52, 0.52],
        [0, -0.004, len * 0.54, 0.54],
        [width * 0.5, 0.008, len * 0.52, 0.52],
        [0, 0.014, len, 1.0]
      ];
      for (const [lx, ly, lz, f] of localPts) {
        const ry = yBase + ly * cL + lz * sL;
        const rz = -ly * sL + lz * cL;
        positions.push(lx * cY + rz * sY, ry, -lx * sY + rz * cY);
        tmp.copy(baseCol).lerp(tipCol, f);
        colors.push(tmp.r, tmp.g, tmp.b);
      }
      indices.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
      indices.push(v0 + 1, v0 + 4, v0 + 2, v0 + 2, v0 + 4, v0 + 3);
    }
  };

  // Outer emerald-blush sepals
  pushPetalRing(6, 0.0, 0.085, 0.032, 0.22, 0.004, new THREE.Color('#4a6e42'), new THREE.Color('#d8cfc8'));
  // Outer ivory-rose cupped petals
  pushPetalRing(8, 0.2, 0.082, 0.034, 0.46, 0.007, new THREE.Color('#f0c8d2'), new THREE.Color('#fffaf6'));
  // Inner steep pure-ivory petals
  pushPetalRing(8, 0.59, 0.064, 0.026, 0.86, 0.011, new THREE.Color('#f8dce2'), new THREE.Color('#ffffff'));
  // Golden-amber stamen crown
  pushPetalRing(7, 0.15, 0.030, 0.013, 1.18, 0.014, new THREE.Color('#e08a1e'), new THREE.Color('#ffe066'));

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a slightly cupped & curled 5-lobed fallen/falling autumn leaf geometry (~0.15m).
 */
function createCurledFallenLeafGeometry(): THREE.BufferGeometry {
  const positions: number[] = [
    // Center palm hub (0) + short petiole stem (1, 2)
    0.0, 0.004, -0.02,
    -0.004, 0.002, -0.075,
    0.004, 0.002, -0.075
  ];
  const lobes: [number, number, number][] = [
    [-1.75, 0.058, 0.011],
    [-0.88, 0.078, 0.015],
    [0.0, 0.092, 0.014],
    [0.88, 0.078, 0.015],
    [1.75, 0.058, 0.011]
  ];
  const indices: number[] = [0, 1, 2];

  for (let i = 0; i < lobes.length; i++) {
    const [a, len, curlY] = lobes[i];
    const vBase = positions.length / 3;
    const w = 0.24;
    positions.push(
      Math.sin(a - w) * len * 0.56, 0.005 + curlY * 0.35, -0.02 + Math.cos(a - w) * len * 0.56,
      Math.sin(a) * len, 0.004 + curlY, -0.02 + Math.cos(a) * len,
      Math.sin(a + w) * len * 0.56, 0.005 + curlY * 0.35, -0.02 + Math.cos(a + w) * len * 0.56
    );
    indices.push(0, vBase, vBase + 1, 0, vBase + 1, vBase + 2);
    if (i > 0) {
      indices.push(0, vBase - 1, vBase);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a charming 3-stem woodland mushroom cluster geometry (hero + companion + button)
 * with baked vertex colors (creamy stipes, fluted gill undersides, umbonate forest caps).
 */
function createMushroomClusterGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const stemBaseCol = new THREE.Color('#b6a184');
  const stemTopCol = new THREE.Color('#f0e9d8');
  const gillCol = new THREE.Color('#d6c6aa');
  const capMarginCol = new THREE.Color('#e8be78');
  const capUmboCol = new THREE.Color('#b8682e');
  const tmp = new THREE.Color();

  const addSingleMushroom = (
    ox: number,
    oz: number,
    leanX: number,
    leanZ: number,
    stemH: number,
    stemR: number,
    capR: number,
    capH: number
  ) => {
    const segR = 9;
    // 1) Curved tapered stipe (3 rings)
    const stipeStart = positions.length / 3;
    for (let iy = 0; iy <= 2; iy++) {
      const f = iy / 2;
      const cx = ox + leanX * f * f;
      const cz = oz + leanZ * f * f;
      const cy = f * stemH;
      const rad = stemR * lerp(1.25, 0.72, f);
      tmp.copy(stemBaseCol).lerp(stemTopCol, f);
      for (let ir = 0; ir <= segR; ir++) {
        const a = (ir / segR) * Math.PI * 2;
        positions.push(cx + Math.cos(a) * rad, cy, cz + Math.sin(a) * rad);
        colors.push(tmp.r, tmp.g, tmp.b);
      }
    }
    const stride = segR + 1;
    for (let iy = 0; iy < 2; iy++) {
      for (let ir = 0; ir < segR; ir++) {
        const a = stipeStart + iy * stride + ir;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    // 2) Umbonate domed cap + gill underside (4 profile rings: inner gill -> rim -> mid dome -> apex)
    const topX = ox + leanX;
    const topY = stemH;
    const topZ = oz + leanZ;
    const capProfile: [number, number, THREE.Color][] = [
      [stemR * 0.72, -capH * 0.08, gillCol],
      [capR, 0.0, capMarginCol],
      [capR * 0.62, capH * 0.62, capMarginCol.clone().lerp(capUmboCol, 0.55)],
      [0.002, capH, capUmboCol]
    ];
    const capStart = positions.length / 3;
    for (let ip = 0; ip < capProfile.length; ip++) {
      const [pr, py, pcol] = capProfile[ip];
      for (let ir = 0; ir <= segR; ir++) {
        const a = (ir / segR) * Math.PI * 2;
        const wave = ip === 1 ? Math.sin(a * 5.0) * capH * 0.06 : 0;
        positions.push(topX + Math.cos(a) * pr, topY + py + wave, topZ + Math.sin(a) * pr);
        colors.push(pcol.r, pcol.g, pcol.b);
      }
    }
    for (let ip = 0; ip < capProfile.length - 1; ip++) {
      for (let ir = 0; ir < segR; ir++) {
        const a = capStart + ip * stride + ir;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  };

  addSingleMushroom(0.0, 0.0, 0.015, 0.012, 0.125, 0.015, 0.066, 0.046);
  addSingleMushroom(0.068, 0.036, 0.026, 0.014, 0.088, 0.012, 0.048, 0.034);
  addSingleMushroom(-0.048, 0.044, -0.018, 0.020, 0.056, 0.010, 0.034, 0.026);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a 3-streamer hanging cliffside ivy / trailing fern garland draping gracefully downward.
 * uv.y = 0 at cliff root anchor -> uv.y = 1 at dangling tips (GPU wind-animated!).
 */
function createHangingCliffGarlandGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const streamers: [number, number, number, number, number][] = [
    // [xOffset, yawSplay, dropLen, outArch, halfW]
    [0.0, 0.0, 1.05, 0.24, 0.26],
    [-0.18, -0.28, 0.84, 0.20, 0.22],
    [0.19, 0.26, 0.78, 0.19, 0.21]
  ];

  const segs = 6;
  for (const [ox, yaw, dropLen, outArch, halfW] of streamers) {
    const baseV = positions.length / 3;
    const cY = Math.cos(yaw);
    const sY = Math.sin(yaw);

    for (let i = 0; i <= segs; i++) {
      const v = i / segs;
      const y = 0.04 * Math.sin(v * Math.PI * 0.4) - Math.pow(v, 1.18) * dropLen;
      const zLocal = Math.sin(v * Math.PI * 0.72) * outArch;
      const dip = 0.024 * Math.sin(v * Math.PI);
      const xs = [-halfW, 0, halfW];
      const us = [0, 0.5, 1];
      for (let k = 0; k < 3; k++) {
        const lx = xs[k];
        const rx = ox + lx * cY + zLocal * sY;
        const rz = -lx * sY + zLocal * cY;
        positions.push(rx, y + (k === 1 ? dip : 0), rz);
        uvs.push(us[k], v);
      }
    }

    for (let i = 0; i < segs; i++) {
      const row = baseV + i * 3;
      const next = row + 3;
      indices.push(row, next, row + 1, row + 1, next, next + 1);
      indices.push(row + 1, next + 1, row + 2, row + 2, next + 1, next + 2);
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
// MULTI-OCTAVE HYDRODYNAMIC WATERFALL, FOAM BOIL & SHORELINE FOAM GLSL SHADERS
// ============================================================================

function createWaterfallHydroMaterial(opts: {
  flowSpeed?: number;
  opacity?: number;
  aeration?: number;
  additive?: boolean;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color('#1c7488') },
      uDeepColor: { value: new THREE.Color('#0c3e4f') },
      uFoamColor: { value: new THREE.Color('#eefbff') },
      uMoodTint: { value: new THREE.Color('#d4f0ff') },
      uBrightness: { value: 1.0 },
      uOpacity: { value: opts.opacity ?? 0.90 },
      uFlowSpeed: { value: opts.flowSpeed ?? 1.0 },
      uAeration: { value: opts.aeration ?? 0.45 }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlowSpeed;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      #include <common>
      #include <logdepthbuf_pars_vertex>

      void main() {
        vUv = uv;
        float u = uv.x;
        float v = uv.y;
        // Subtle hydrodynamic chute undulation pinned smoothly at crest lip (v = 0)
        float wave = sin(u * 16.0 + v * 7.5 - uTime * 7.4 * uFlowSpeed) * 0.025
                   + cos(u * 29.0 - v * 11.0 - uTime * 10.6 * uFlowSpeed) * 0.013
                   + sin(v * 13.5 - uTime * 11.8 * uFlowSpeed) * 0.018;
        float ampMask = smoothstep(0.0, 0.16, v) * sin(u * 3.14159265);
        vec3 displaced = position + normal * (wave * ampMask);

        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFoamColor;
      uniform vec3 uMoodTint;
      uniform float uBrightness;
      uniform float uOpacity;
      uniform float uFlowSpeed;
      uniform float uAeration;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      #include <common>
      #include <logdepthbuf_pars_fragment>

      float auraHash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float auraValueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(auraHash21(i), auraHash21(i + vec2(1.0, 0.0)), u.x),
          mix(auraHash21(i + vec2(0.0, 1.0)), auraHash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float auraFbm4(vec2 p) {
        float sum = 0.0;
        float amp = 0.52;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          sum += amp * auraValueNoise(p);
          p = rot * p * 2.04 + vec2(13.7, 7.3);
          amp *= 0.50;
        }
        return sum;
      }

      void main() {
        #include <logdepthbuf_fragment>

        float u = clamp(vUv.x, 0.0, 1.0);
        float v = clamp(vUv.y, 0.0, 1.0);

        // Gravity-accelerated Lagrangian travel time tau(v):
        // Local velocity dv/dt = 1/tau'(v) increases 3.35x smoothly from crest (v=0) to plunge (v=1),
        // naturally stretching high-speed turbulent FBM water filaments without time-shear!
        float tau = (sqrt(0.16 + 1.65 * v) - 0.40) * 1.45;
        float t = uTime * uFlowSpeed;

        // Cross-stream rock-split chute turbulence & domain warp
        float chuteSplit = sin(u * 15.708) * 0.5 + 0.5;
        float warp = auraValueNoise(vec2(u * 5.5, tau * 2.4 - t * 1.9)) - 0.5;

        // Multi-octave parallax FBM water filaments
        float fbmChute = auraFbm4(vec2(u * 7.2 + warp * 0.34, tau * 3.5 - t * 2.75));
        float fbmStreak = auraFbm4(vec2(u * 18.5 - warp * 0.24, tau * 6.8 - t * 4.85));
        float fineMist = auraValueNoise(vec2(u * 34.0 + fbmChute * 1.2, tau * 12.5 - t * 7.60));

        // 1) Layer 1: Translucent glacial emerald-cyan core water with grazing Fresnel sheen
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - abs(dot(normalize(vWorldNormal), viewDir)), 2.0);
        vec3 coreWater = mix(uDeepColor, uCoreColor, clamp(fbmChute * 0.85 + fresnel * 0.35, 0.0, 1.0));

        // 2) Layer 2: Braided high-speed whitewater foam streaks & rock-split ridge aeration
        float braidSignal = fbmChute * 0.48 + fbmStreak * 0.38 + fineMist * 0.18 + chuteSplit * 0.12;
        float foamBraids = smoothstep(0.56 - uAeration * 0.24, 0.84 - uAeration * 0.14, braidSignal);

        // 3) Layer 3: Bright aerated crest lip roll (v < 0.15) & intense churning plunge froth (v > 0.76)
        float crestLip = (1.0 - smoothstep(0.0, 0.15, v)) * (0.58 + 0.42 * fbmStreak);
        float plungeBoil = smoothstep(0.76 - fbmChute * 0.11, 0.97, v) * (0.72 + 0.28 * fineMist);

        float totalFoam = clamp(foamBraids + crestLip * 0.88 + plungeBoil * 0.98, 0.0, 1.0);
        vec3 waterCol = mix(coreWater, uFoamColor, totalFoam);
        waterCol *= uMoodTint * uBrightness;

        // Soft organic feathered lateral edges + translucent core windows vs opaque foam braids
        float edgeFeather = smoothstep(0.0, 0.12 + fbmChute * 0.06, u)
                          * smoothstep(1.0, 0.88 - fbmChute * 0.06, u);
        float opticalAlpha = mix(0.58, 0.98, totalFoam) * edgeFeather * uOpacity;

        gl_FragColor = vec4(waterCol, opticalAlpha);

        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
}

function createFoamBoilMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color('#228496') },
      uFoamColor: { value: new THREE.Color('#f2fcff') },
      uMoodTint: { value: new THREE.Color('#d8f2ff') },
      uOpacity: { value: 0.86 }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      #include <common>
      #include <logdepthbuf_pars_vertex>

      void main() {
        vUv = uv;
        float ang = uv.x * 6.2831853;
        float r = uv.y;
        float surge = sin(r * 9.5 - uTime * 5.8 + sin(ang * 4.0) * 0.8) * 0.032 * (1.0 - r);
        vec3 displaced = position + vec3(0.0, surge, 0.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uFoamColor;
      uniform vec3 uMoodTint;
      uniform float uOpacity;
      varying vec2 vUv;

      #include <common>
      #include <logdepthbuf_pars_fragment>

      float boilHash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float boilNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(boilHash(i), boilHash(i + vec2(1.0, 0.0)), u.x),
          mix(boilHash(i + vec2(0.0, 1.0)), boilHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        #include <logdepthbuf_fragment>

        float ang = vUv.x * 6.2831853;
        float r = clamp(vUv.y, 0.0, 1.0);
        vec2 polarP = vec2(cos(ang), sin(ang)) * (r * 3.4);

        // Outward-rolling turbulent aerated cellular foam bubbles
        float n1 = boilNoise(polarP * 2.4 - normalize(polarP + 0.001) * (uTime * 1.65));
        float n2 = boilNoise(polarP * 5.6 - normalize(polarP + 0.001) * (uTime * 2.85));
        float ringPulse = sin(r * 13.0 - uTime * 5.2 + n1 * 2.6) * 0.5 + 0.5;

        float froth = clamp(n1 * 0.46 + n2 * 0.36 + ringPulse * 0.34 + (1.0 - r) * 0.42, 0.0, 1.0);
        float laceMask = smoothstep(0.32, 0.72, froth);
        vec3 col = mix(uCoreColor, uFoamColor, smoothstep(0.25, 0.78, froth)) * uMoodTint;

        float radialFade = (1.0 - smoothstep(0.60, 1.0, r + (n1 - 0.5) * 0.18));
        float alpha = clamp(mix(0.45, 0.96, laceMask) * radialFade * uOpacity, 0.0, 0.96);

        gl_FragColor = vec4(col, alpha);

        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
}

function createShorelineFoamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFoamColor: { value: new THREE.Color('#e8f9ff') },
      uOpacity: { value: 0.58 }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFoamColor;
      uniform float uOpacity;
      varying vec2 vUv;

      #include <common>
      #include <logdepthbuf_pars_fragment>

      float shoreHash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float shoreNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(shoreHash(i), shoreHash(i + vec2(1.0, 0.0)), u.x),
          mix(shoreHash(i + vec2(0.0, 1.0)), shoreHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        #include <logdepthbuf_fragment>

        float s = vUv.x; // meters along bank or rock perimeter
        float v = clamp(vUv.y, 0.0, 1.0); // 0 = rock/shore contact -> 1 = open lake

        float nLow = shoreNoise(vec2(s * 1.65, v * 3.8 + uTime * 0.35));
        float nCell = shoreNoise(vec2(s * 5.8 + nLow * 1.2, v * 9.5 - uTime * 0.75));
        float nFine = shoreNoise(vec2(s * 12.5, v * 18.0 + uTime * 1.1));

        // Gentle rhythmic lapping wavelets advancing & receding against shore
        float lapShift = sin(uTime * 1.55 + s * 0.75 + nLow * 2.2) * 0.11;
        float vLap = clamp(v + lapShift, 0.0, 1.2);

        float contactMeniscus = (1.0 - smoothstep(0.0, 0.24, vLap)) * smoothstep(0.28, 0.68, nCell * 0.7 + nFine * 0.45);
        float ribbon1 = exp(-pow((vLap - 0.34) / 0.095, 2.0)) * smoothstep(0.36, 0.74, nCell * 0.65 + nFine * 0.50);
        float ribbon2 = exp(-pow((vLap - 0.66) / 0.105, 2.0)) * smoothstep(0.44, 0.80, nLow * 0.50 + nCell * 0.65) * 0.65;

        float outerFade = 1.0 - smoothstep(0.75, 1.0, v);
        float lace = clamp((contactMeniscus * 0.92 + ribbon1 * 0.85 + ribbon2) * outerFade, 0.0, 1.0);

        if (lace < 0.02) discard;
        gl_FragColor = vec4(uFoamColor, lace * uOpacity);

        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
}

// ============================================================================
// NEXT-GEN PHYSICAL ALPINE LAKE WATER SHADER (v4.0)
// 5-Octave Directional FBM Capillary/Gravity Waves + Radial Waterfall Plunge Rings
// + Beer-Lambert Shoreline Depth Gradient + Razor-Crisp Micro-Facet Sun/Moon Glints
// ============================================================================

const ALPINE_LAKE_REFLECTOR_SHADER = {
  name: 'AlpineLakeFresnelReflectorV4',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
    uReflectGain: { value: 1.0 },
    uMinAlpha: { value: 0.46 },
    uMaxAlpha: { value: 0.88 },
    uDistort: { value: 0.026 },
    uShallowColor: { value: new THREE.Color('#2ba69c') },
    uDeepColor: { value: new THREE.Color('#0b3547') },
    uSunDir: { value: new THREE.Vector3(0.42, 0.52, -0.74) },
    uGlintColor: { value: new THREE.Color('#d8eeff') },
    uGlintIntensity: { value: 1.65 }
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
    uniform vec3 uShallowColor;
    uniform vec3 uDeepColor;
    uniform vec3 uSunDir;
    uniform vec3 uGlintColor;
    uniform float uGlintIntensity;

    varying vec4 vUv;
    varying vec3 vWorldPos;

    #include <common>
    #include <logdepthbuf_pars_fragment>

    float auraLakeHash(vec2 p) {
      p = fract(p * vec2(127.1, 311.7));
      p += dot(p, p + 34.23);
      return fract(p.x * p.y);
    }

    // Analytical 2D value noise returning vec3(height, dHeight/dx, dHeight/dz)
    vec3 auraWaveNoiseGrad(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
      vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);

      float va = auraLakeHash(i);
      float vb = auraLakeHash(i + vec2(1.0, 0.0));
      float vc = auraLakeHash(i + vec2(0.0, 1.0));
      float vd = auraLakeHash(i + vec2(1.0, 1.0));

      float k0 = va;
      float k1 = vb - va;
      float k2 = vc - va;
      float k3 = va - vb - vc + vd;

      float val = k0 + k1 * u.x + k2 * u.y + k3 * u.x * u.y;
      vec2 grad = du * (vec2(k1, k2) + k3 * u.yx);
      return vec3(val * 2.0 - 1.0, grad * 2.0);
    }

    // Analytical lake basin & shallow shoreline / stepping-stone optical depth
    float sampleAlpineLakeDepth(vec2 p) {
      float westShoreX = 1.65 + 0.52 * sin((p.y - 8.4) * 0.58) + 0.24 * cos((p.y - 8.4) * 1.18);
      float seMask = smoothstep(westShoreX - 0.15, westShoreX + 1.85, p.x)
                   * smoothstep(8.25, 9.35, p.y)
                   * smoothstep(17.10, 15.80, p.y)
                   * smoothstep(21.10, 19.80, p.x);

      float eastBankStart = 11.3 + smoothstep(4.2, 3.0, p.y) * smoothstep(0.8, 1.9, p.y) * 1.05;
      float eastMask = smoothstep(eastBankStart + 0.05, eastBankStart + 1.75, p.x)
                     * smoothstep(-10.1, -8.0, p.y)
                     * smoothstep(9.4, 7.6, p.y)
                     * smoothstep(21.10, 19.80, p.x);

      float basin = max(seMask, eastMask);
      // East mossy rocky outcrop peninsula (19.65, 2.45)
      float outcropD = length((p - vec2(19.65, 2.45)) / vec2(2.15, 2.85));
      basin *= smoothstep(0.72, 1.25, outcropD);

      // Shallow pebble shelf beneath granite stepping-stone crossing (z ~ 2.5, x in [11.8, 19.0])
      float crossingShelf = (1.0 - smoothstep(0.55, 2.15, abs(p.y - 2.5)))
                          * smoothstep(11.6, 13.0, p.x)
                          * smoothstep(19.2, 17.8, p.x);
      return clamp(basin * mix(1.0, 0.34, crossingShelf), 0.0, 1.0);
    }

    void main() {
      #include <logdepthbuf_fragment>

      vec2 p = vWorldPos.xz;
      vec2 windDir = vec2(0.82, 0.57);

      // 1) 5-Octave Directional FBM Gravity & Capillary Wave Normal Synthesis
      vec2 gradMacro = vec2(0.0);
      vec2 gradMicro = vec2(0.0);
      float capillaryCrest = 0.0;

      float freq = 0.78;
      float amp = 0.52;
      float speed = 0.85;
      mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
      mat2 curRot = mat2(1.0, 0.0, 0.0, 1.0);

      for (int oct = 0; oct < 5; oct++) {
        vec2 adv = windDir * (uTime * speed);
        vec2 q = curRot * (p * freq - adv);
        // Stretch wave crests slightly perpendicular to propagation direction
        vec2 waveCoord = vec2(q.x * 0.72, q.y * 1.28);
        vec3 n = auraWaveNoiseGrad(waveCoord);
        // Chain-rule gradient back to world XZ (row-vector multiply = transpose(curRot) * dQdP, GLSL 1.00 safe!)
        vec2 dQdP = vec2(n.y * 0.72, n.z * 1.28) * freq;
        vec2 worldGrad = dQdP * curRot;

        if (oct < 3) {
          gradMacro += worldGrad * amp;
        }
        if (oct >= 2) {
          gradMicro += worldGrad * (amp * 1.35);
          capillaryCrest += n.x * amp;
        }

        curRot = rot * curRot;
        freq *= 2.08;
        amp *= 0.52;
        speed *= 1.32;
      }

      // 2) Concentric Radial Gravity Wave Rings Propagating Outward from Waterfall Plunge (16.4, -8.55)
      vec2 plungeDelta = p - vec2(16.4, -8.55);
      float plungeDist = length(plungeDelta);
      vec2 plungeDir = plungeDelta / max(plungeDist, 0.001);
      float plungeEnv = exp(-plungeDist * 0.135) * smoothstep(0.22, 1.15, plungeDist);
      float rPhase1 = plungeDist * 5.6 - uTime * 6.4;
      float rPhase2 = plungeDist * 9.8 - uTime * 9.1;
      float dRing = (cos(rPhase1) * 0.68 + cos(rPhase2) * 0.32) * plungeEnv;
      float ringCrest = (sin(rPhase1) * 0.68 + sin(rPhase2) * 0.32) * plungeEnv;

      gradMacro += plungeDir * (dRing * 0.58);
      gradMicro += plungeDir * (dRing * 0.95);

      // Safe projective UV offset damped near screen borders
      vec2 ndc = vUv.xy / max(vUv.w, 0.0001);
      float edgeSafe = smoothstep(0.0, 0.08, ndc.x) * smoothstep(1.0, 0.92, ndc.x)
                     * smoothstep(0.0, 0.08, ndc.y) * smoothstep(1.0, 0.92, ndc.y);

      vec4 projUv = vUv;
      projUv.x += gradMacro.x * uDistort * edgeSafe * vUv.w;
      projUv.y += gradMacro.y * uDistort * 0.76 * edgeSafe * vUv.w;

      vec3 refl = texture2DProj( tDiffuse, projUv ).rgb;

      // 3) Beer-Lambert Shoreline & Stepping-Stone Optical Depth Color Gradient
      float opticalDepth = sampleAlpineLakeDepth(p);
      float beer = 1.0 - exp(-2.90 * opticalDepth);
      vec3 waterBody = mix(uShallowColor, uDeepColor, beer);
      // Aerated glacial turquoise glow in immediate waterfall plunge basin
      waterBody = mix(waterBody, uShallowColor * 1.18, exp(-plungeDist * 0.42) * 0.42);

      vec3 tintedRefl = refl * mix(vec3(1.0), color * 1.52, 0.34) * uReflectGain;
      vec3 finalCol = mix(waterBody, tintedRefl, mix(0.46, 0.86, beer));

      // Physical Schlick Fresnel
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      vec3 rippleN = normalize(vec3(-gradMacro.x * 0.085 - gradMicro.x * 0.035, 1.0, -gradMacro.y * 0.085 - gradMicro.y * 0.035));
      float ndotv = clamp(dot(rippleN, viewDir), 0.0, 1.0);
      float baseMinAlpha = mix(uMinAlpha * 0.48, uMinAlpha, beer);
      float fresnel = mix(baseMinAlpha, uMaxAlpha, pow(1.0 - ndotv, 2.35));

      // 4) Crisp Physical Micro-Facet Sun/Moon Water Glints (Razor-Crisp Sparkles, ZERO Milky Glare Orb!)
      float camDist = length(cameraPosition - vWorldPos);
      vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
      vec3 glintN = normalize(vec3(-gradMicro.x * 0.42, 1.0, -gradMicro.y * 0.42));
      float nh = max(dot(glintN, halfVec), 0.0);
      float glintCone = smoothstep(0.9974, 0.99992, nh);
      float crestGate = smoothstep(0.14, 0.62, capillaryCrest * 1.45 + ringCrest * 0.65);
      float glintSparkle = glintCone * crestGate * exp(-camDist * 0.022);

      finalCol += uGlintColor * (glintSparkle * uGlintIntensity);
      float finalAlpha = clamp(fresnel + glintSparkle * 0.48, 0.0, 0.98);

      gl_FragColor = vec4( finalCol, finalAlpha );

      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `
};

// ============================================================================
// MAIN AURA CLUB v4.0 — 秘境森林 (ALPINE FOREST SANCTUARY) BUILDER
// ============================================================================

export function buildNatureWorld(ctx: ExteriorWorldContext): ExteriorWorldHandle {
  const { materials } = ctx;
  const root = new THREE.Group();
  root.name = 'AuraWorld_AlpineForestSanctuary_v4';

  const colliders: ColliderBox[] = [];
  const tex = createNatureTextures();
  const dummy = new THREE.Object3D();

  // Shared GPU wind-field + foliage subsurface translucency uniforms
  const windUniforms: WindShaderUniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: 1.0 },
    uSunDir: { value: new THREE.Vector3(0.42, 0.52, -0.74).normalize() },
    uTranslucencyColor: { value: new THREE.Color('#9ec8ff') },
    uTranslucencyStrength: { value: 0.72 }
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
    bumpScale: 0.092,
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.06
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

  const wetSplashBasaltMat = new THREE.MeshStandardMaterial({
    map: tex.slateMap,
    bumpMap: tex.slateBump,
    bumpScale: 0.098,
    color: '#edf4fa',
    vertexColors: true,
    roughness: 0.50,
    metalness: 0.08,
    envMapIntensity: 0.42
  });

  const deadwoodBarkMat = new THREE.MeshStandardMaterial({
    map: tex.pineBarkMap,
    bumpMap: tex.pineBarkBump,
    bumpScale: 0.04,
    color: '#7a7268',
    roughness: 0.94,
    metalness: 0.02
  });

  // Alpha-cutout GPU wind-animated botanical materials (1024x1024 + subsurface translucency!)
  const pineBoughMat = new THREE.MeshStandardMaterial({
    map: tex.pineBoughMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.76,
    metalness: 0.02
  });
  attachWindShader(pineBoughMat, windUniforms, {
    key: 'pineBough',
    mode: 'canopy',
    amplitude: 0.14,
    flutter: 0.14,
    subsurface: 0.44
  });

  const birchLeafMat = new THREE.MeshStandardMaterial({
    map: tex.birchSprigMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.68,
    metalness: 0.02
  });
  attachWindShader(birchLeafMat, windUniforms, {
    key: 'birchLeaf',
    mode: 'canopy',
    amplitude: 0.17,
    flutter: 0.24,
    subsurface: 0.56
  });

  const mapleLeafMat = new THREE.MeshStandardMaterial({
    map: tex.mapleSprigMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.65,
    metalness: 0.02
  });
  attachWindShader(mapleLeafMat, windUniforms, {
    key: 'mapleLeaf',
    mode: 'canopy',
    amplitude: 0.16,
    flutter: 0.22,
    subsurface: 0.72
  });

  const fernMat = new THREE.MeshStandardMaterial({
    map: tex.fernFrondMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.70,
    metalness: 0.02
  });
  attachWindShader(fernMat, windUniforms, {
    key: 'fernFrond',
    mode: 'uvY',
    amplitude: 0.12,
    flutter: 0.18,
    subsurface: 0.48
  });

  const cliffGarlandMat = new THREE.MeshStandardMaterial({
    map: tex.fernFrondMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.54,
    metalness: 0.04
  });
  attachWindShader(cliffGarlandMat, windUniforms, {
    key: 'cliffGarland',
    mode: 'uvY',
    amplitude: 0.15,
    flutter: 0.26,
    subsurface: 0.52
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
    refHeight: 0.44,
    subsurface: 0.28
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
    refHeight: 1.24,
    subsurface: 0.34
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
    opacity: 0.15,
    roughness: 0.84,
    metalness: 0.01,
    envMapIntensity: 0.06,
    bumpMap: tex.waterRippleBump,
    bumpScale: 0.028,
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

  // High-resolution (detail = 4 -> 5,120 creased geological tris!) angular stratified cliff shelves & crags
  // rising +3.6m above NE ridge, terraced for 3 waterfall lips + 22 interlocking tabular canyon slabs & talus blocks!
  const cliffShelfSpecs: [number, number, number, number, number, number, number, number, number][] = [
    // [x, y, z, rx, ry, rz, rotY, moss, wetness]
    // Upper headwater cliff wall, craggy canyon peaks (+3.6m) & center Tier-1 lip (top y ≈ 2.86, front z ≈ -13.15)
    [16.55, 2.05, -14.3, 2.55, 1.15, 1.35, 0.08, 0.72, 0.72],
    [14.05, 2.18, -14.15, 2.35, 2.10, 1.78, 0.58, 0.90, 0.22],
    [19.15, 2.26, -14.05, 2.45, 2.15, 1.82, -0.44, 0.88, 0.22],
    [16.8, 2.92, -15.6, 3.15, 1.18, 1.48, 0.18, 0.92, 0.16],
    // Middle Tier-2 mossy catch-ledge (top y ≈ 1.50, front z ≈ -11.05) + cascade splitter crag + tabular gorge flanks
    [16.5, 0.86, -12.2, 2.45, 0.9, 1.35, 0.06, 0.62, 0.78],
    [16.5, 1.58, -11.35, 0.66, 0.44, 0.52, 0.52, 0.82, 0.72],
    [13.55, 1.42, -11.55, 1.96, 1.48, 1.42, 0.82, 0.88, 0.28],
    [19.45, 1.50, -11.45, 2.04, 1.56, 1.46, -0.68, 0.86, 0.28],
    // Lower Tier-3 broad plunge shelf (top y ≈ 0.50, front z ≈ -9.55) & angular plunge-cove boulders
    [16.4, -0.1, -10.45, 2.4, 0.82, 1.05, 0.04, 0.48, 0.88],
    [13.85, 0.58, -9.85, 1.78, 1.02, 1.28, 1.12, 0.82, 0.42],
    [18.95, 0.64, -9.75, 1.84, 1.10, 1.32, -0.92, 0.80, 0.42],
    [19.65, 0.16, -7.82, 1.52, 0.76, 1.14, 0.48, 0.82, 0.36]
  ];
  cliffShelfSpecs.forEach(([cx, cy, cz, rx, ry, rz, rotY, moss, wetness], i) => {
    const shelf = new THREE.Mesh(
      createStratifiedRockGeometry(rx, ry, rz, 6200 + i * 29, moss, 4, wetness),
      wetness > 0.45 ? wetSplashBasaltMat : graniteRockMat
    );
    shelf.position.set(cx, cy, cz);
    shelf.rotation.y = rotY;
    shelf.castShadow = true;
    shelf.receiveShadow = true;
    waterfallGroup.add(shelf);
  });

  // 24 Interlocking Angular Tabular Gorge Slabs, Columnar Crags & Jagged Plunge-Cove Talus Scree Stones!
  const gorgeOutcropSpecs: [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number
  ][] = [
    // [x, y, z, rx, ry, rz, rotX, rotY, rotZ, moss, wetness]
    // Tier-1 West & East notched stone chute shoulders framing the top cascade crest
    [15.18, 2.44, -13.38, 0.96, 0.64, 0.72, 0.10, 0.46, -0.14, 0.82, 0.62],
    [17.92, 2.46, -13.34, 1.00, 0.66, 0.74, 0.08, -0.54, 0.14, 0.80, 0.62],
    [12.95, 1.88, -13.05, 1.52, 1.68, 1.12, -0.08, 1.08, 0.12, 0.90, 0.14],
    [20.08, 1.98, -12.95, 1.58, 1.74, 1.16, -0.07, -0.92, -0.12, 0.88, 0.14],
    // Tier-2 West & East stepped cantilevered basalt slabs & tilted canyon ribs
    [14.68, 1.38, -11.40, 1.14, 0.58, 0.78, 0.12, 0.64, -0.15, 0.76, 0.68],
    [18.24, 1.36, -11.36, 1.16, 0.60, 0.80, 0.11, -0.72, 0.15, 0.74, 0.68],
    [12.78, 1.06, -10.85, 1.44, 0.92, 1.04, 0.06, 0.36, -0.10, 0.88, 0.18],
    [20.14, 1.12, -10.75, 1.48, 0.98, 1.08, 0.07, -0.44, 0.10, 0.86, 0.18],
    // Tier-3 lower chute cheek slabs & stepped rock benches beside main plunge curtain
    [14.72, 0.34, -9.54, 1.04, 0.48, 0.74, 0.08, 0.88, -0.12, 0.66, 0.80],
    [18.08, 0.36, -9.50, 1.08, 0.50, 0.76, 0.07, -0.82, 0.12, 0.64, 0.80],
    [13.10, 0.36, -8.86, 1.32, 0.68, 0.92, -0.06, 1.38, 0.09, 0.84, 0.32],
    [19.74, 0.42, -8.78, 1.36, 0.72, 0.96, -0.07, -1.24, -0.09, 0.82, 0.32],
    // Angular Talus Scree Slabs & Fractured River Boulders framing the Plunge Cove shoreline
    [14.34, -0.14, -8.46, 0.78, 0.34, 0.52, 0.16, 0.52, -0.14, 0.46, 0.88],
    [13.64, -0.08, -7.94, 0.92, 0.40, 0.58, -0.12, 1.22, 0.14, 0.64, 0.70],
    [12.84, -0.05, -7.68, 0.74, 0.34, 0.48, 0.08, 2.02, -0.10, 0.76, 0.48],
    [14.02, -0.22, -7.42, 0.52, 0.24, 0.36, 0.18, 0.86, 0.14, 0.32, 0.86],
    [18.44, -0.14, -8.40, 0.82, 0.36, 0.54, 0.14, -0.58, 0.14, 0.44, 0.88],
    [19.06, -0.06, -7.86, 0.94, 0.42, 0.62, -0.10, -1.32, -0.12, 0.62, 0.68],
    [18.68, -0.21, -7.36, 0.56, 0.25, 0.38, -0.15, -0.94, -0.13, 0.30, 0.86],
    [14.96, -0.26, -8.10, 0.54, 0.22, 0.36, 0.18, 0.92, 0.16, 0.20, 0.94],
    [17.84, -0.25, -8.04, 0.56, 0.24, 0.38, -0.14, -1.08, -0.15, 0.18, 0.94],
    [15.88, 1.38, -11.24, 0.44, 0.24, 0.32, 0.14, 0.74, -0.12, 0.54, 0.84],
    [17.08, 1.36, -11.22, 0.42, 0.23, 0.31, -0.10, -0.66, 0.14, 0.52, 0.84],
    [16.46, 2.74, -13.28, 0.46, 0.22, 0.32, 0.10, 0.32, 0.08, 0.64, 0.82]
  ];
  gorgeOutcropSpecs.forEach(([ox, oy, oz, rx, ry, rz, rotX, rotY, rotZ, moss, wetness], idx) => {
    const isLargeFlank = Math.max(rx, ry, rz) >= 0.75;
    const rockMesh = new THREE.Mesh(
      createStratifiedRockGeometry(
        rx,
        ry,
        rz,
        6450 + idx * 37,
        moss,
        isLargeFlank ? 4 : 3,
        wetness
      ),
      wetness > 0.52 ? wetSplashBasaltMat : graniteRockMat
    );
    rockMesh.position.set(ox, oy, oz);
    rockMesh.rotation.set(rotX, rotY, rotZ);
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;
    waterfallGroup.add(rockMesh);
  });

  // Multi-Octave Hydrodynamic GLSL Waterfall Materials (core sheet + outer spray veil + silver side rivulets)
  const waterfallCoreHydroMat = createWaterfallHydroMaterial({
    flowSpeed: 1.0,
    opacity: 0.92,
    aeration: 0.44,
    additive: false
  });
  const waterfallVeilHydroMat = createWaterfallHydroMaterial({
    flowSpeed: 1.28,
    opacity: 0.36,
    aeration: 0.72,
    additive: true
  });
  const waterfallRivuletHydroMat = createWaterfallHydroMaterial({
    flowSpeed: 1.18,
    opacity: 0.84,
    aeration: 0.68,
    additive: false
  });

  const waterfallShaderMeshes: THREE.Mesh[] = [];

  // 3 Stepped Waterfall Curtains (4 chutes, 20x24 longitudinal rock-split ridges) arcing over each wet basalt lip!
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
    { x: 16.55, y: 2.88, z: -13.15, topW: 1.72, botW: 2.22, dropH: 1.38, throwZ: 1.05, rotY: 0.03 },
    // Tier 2A & 2B: Dual split curtains around mossy splitter rock (y: 1.54 -> 0.50, z = -11.15 -> -10.22)
    { x: 15.72, y: 1.54, z: -11.15, topW: 1.18, botW: 1.62, dropH: 1.04, throwZ: 0.92, rotY: -0.12 },
    { x: 17.22, y: 1.52, z: -11.12, topW: 1.12, botW: 1.55, dropH: 1.02, throwZ: 0.92, rotY: 0.14 },
    // Tier 3: Main wide foaming plunge slamming cleanly into reflective lake (y: 0.53 -> -0.35, z = -9.60 -> -8.48)
    { x: 16.4, y: 0.53, z: -9.6, topW: 2.38, botW: 3.18, dropH: 0.88, throwZ: 1.12, rotY: 0.02 }
  ];

  curtainDefs.forEach((cd, idx) => {
    const coreGeo = createWaterfallCurtainGeometry(cd.topW, cd.botW, cd.dropH, cd.throwZ, 701 + idx * 17);
    const coreMesh = new THREE.Mesh(coreGeo, waterfallCoreHydroMat);
    coreMesh.position.set(cd.x, cd.y, cd.z);
    coreMesh.rotation.y = cd.rotY;
    coreMesh.renderOrder = 4;
    waterfallGroup.add(coreMesh);
    waterfallShaderMeshes.push(coreMesh);

    const sprayGeo = createWaterfallCurtainGeometry(
      cd.topW * 1.07,
      cd.botW * 1.13,
      cd.dropH * 1.03,
      cd.throwZ + 0.10,
      751 + idx * 19
    );
    const sprayMesh = new THREE.Mesh(sprayGeo, waterfallVeilHydroMat);
    sprayMesh.position.set(cd.x, cd.y + 0.02, cd.z + 0.035);
    sprayMesh.rotation.y = cd.rotY;
    sprayMesh.renderOrder = 5;
    waterfallGroup.add(sprayMesh);
    waterfallShaderMeshes.push(sprayMesh);
  });

  // 5 Secondary Rock-Hugging Silver Side Rivulets trickling down flanking mossy cliff crevices!
  const sideRivuletDefs: { pts: [number, number, number][]; topW: number; botW: number }[] = [
    // 1. West Tier-1 flank crevice trickle onto West Tier-2 shelf
    {
      pts: [
        [15.16, 2.78, -13.52],
        [14.94, 2.34, -13.02],
        [14.84, 1.90, -12.50],
        [14.96, 1.53, -11.98]
      ],
      topW: 0.22,
      botW: 0.34
    },
    // 2. East Tier-1 flank crevice trickle onto East Tier-2 shelf
    {
      pts: [
        [17.94, 2.82, -13.46],
        [18.18, 2.36, -12.94],
        [18.24, 1.92, -12.44],
        [18.04, 1.52, -11.94]
      ],
      topW: 0.20,
      botW: 0.32
    },
    // 3. Center cascade-splitter boulder silver thread between Tier-2A and Tier-2B
    {
      pts: [
        [16.50, 1.62, -11.10],
        [16.47, 1.24, -10.80],
        [16.44, 0.86, -10.48],
        [16.42, 0.53, -10.16]
      ],
      topW: 0.16,
      botW: 0.28
    },
    // 4. West gorge mossy basalt crevice rivulet (Tier-2 flank down into plunge cove)
    {
      pts: [
        [14.48, 1.46, -11.08],
        [14.32, 1.04, -10.40],
        [14.42, 0.58, -9.68],
        [14.56, 0.08, -9.04],
        [14.68, -0.26, -8.62]
      ],
      topW: 0.22,
      botW: 0.38
    },
    // 5. East gorge wet basalt crevice rivulet (Tier-2 flank down into East plunge pool)
    {
      pts: [
        [18.38, 1.48, -11.02],
        [18.52, 1.06, -10.34],
        [18.36, 0.56, -9.58],
        [18.15, 0.06, -8.94],
        [17.96, -0.26, -8.52]
      ],
      topW: 0.21,
      botW: 0.36
    }
  ];

  for (const rv of sideRivuletDefs) {
    const rvGeo = createRockRivuletRibbonGeometry(rv.pts, rv.topW, rv.botW);
    const rvMesh = new THREE.Mesh(rvGeo, waterfallRivuletHydroMat);
    rvMesh.renderOrder = 4;
    waterfallGroup.add(rvMesh);
    waterfallShaderMeshes.push(rvMesh);
  }

  // Stepped catch-pool white-water aprons & 5 Sculpted 3D Churning Plunge-Pool Foam Boils!
  const plungeFoamMat = new THREE.MeshBasicMaterial({
    map: tex.mistPuffAlpha,
    color: '#dff8ff',
    transparent: true,
    opacity: 0.38,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const apronSpecs: [number, number, number, number, number][] = [
    [16.55, 2.89, -13.75, 2.1, 1.45],
    [16.5, 1.54, -11.95, 2.75, 1.6],
    [16.4, 0.54, -10.15, 2.85, 1.35],
    [16.4, WATER_SHEEN_Y + 0.014, -8.52, 3.9, 2.7]
  ];
  for (const [ax, ay, az, aw, ad] of apronSpecs) {
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(aw, ad), plungeFoamMat);
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(ax, ay, az);
    apron.renderOrder = 4;
    waterfallGroup.add(apron);
  }

  interface FoamBoilState {
    mesh: THREE.Mesh;
    baseX: number;
    baseY: number;
    baseZ: number;
    phase: number;
    speed: number;
    spinDir: number;
  }
  const foamBoilMat = createFoamBoilMaterial();
  const foamBoils: FoamBoilState[] = [];
  const boilSpecs: [number, number, number, number, number, number, number][] = [
    // [x, y, z, rx, ry, rz, spinDir]
    [16.54, 1.53, -12.06, 1.25, 0.16, 0.72, 1], // Tier-1 catch pool boil
    [15.68, 0.52, -10.22, 0.96, 0.14, 0.62, -1], // Tier-2A West ledge boil
    [17.24, 0.52, -10.18, 0.94, 0.14, 0.60, 1], // Tier-2B East ledge boil
    [16.40, WATER_SHEEN_Y + 0.012, -8.52, 1.85, 0.22, 1.15, 1], // Main Tier-3 primary hydraulic plunge boil
    [16.42, WATER_SHEEN_Y + 0.006, -8.18, 2.35, 0.13, 1.48, -1] // Main Tier-3 outer rolling whitewater collar
  ];
  boilSpecs.forEach(([bx, by, bz, rx, ry, rz, spinDir], idx) => {
    const bGeo = createChurningFoamBoilGeometry(rx, ry, rz, 6260 + idx * 37);
    const bMesh = new THREE.Mesh(bGeo, foamBoilMat);
    bMesh.position.set(bx, by, bz);
    bMesh.renderOrder = 5;
    waterfallGroup.add(bMesh);
    foamBoils.push({
      mesh: bMesh,
      baseX: bx,
      baseY: by,
      baseZ: bz,
      phase: idx * 1.37,
      speed: 2.2 + (idx % 3) * 0.45,
      spinDir
    });
  });

  // 96 Instanced Ballistic Water Spray Droplets (LAYER_NO_REFLECT, true parabolic gravity kinematics!)
  interface BallisticDropletState {
    ox: number;
    oy: number;
    oz: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    age: number;
    scale: number;
  }
  const DROPLET_COUNT = 96;
  const dropletGeo = new THREE.OctahedronGeometry(0.022, 1);
  dropletGeo.scale(0.75, 1.65, 0.75); // elongated gleaming water bead aligned with velocity
  const dropletMat = new THREE.MeshBasicMaterial({
    color: '#e8fbff',
    transparent: true,
    opacity: 0.76,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const sprayDropletsInst = new THREE.InstancedMesh(dropletGeo, dropletMat, DROPLET_COUNT);
  sprayDropletsInst.renderOrder = 6;
  sprayDropletsInst.layers.set(LAYER_NO_REFLECT);
  waterfallGroup.add(sprayDropletsInst);

  const rDrop = seededRandom(6299);
  const sprayDroplets: BallisticDropletState[] = [];
  for (let i = 0; i < DROPLET_COUNT; i++) {
    const isTier2 = i < 28;
    const ox = isTier2
      ? 16.45 + (rDrop() - 0.5) * 2.45
      : 16.40 + (rDrop() - 0.5) * 2.95;
    const oy = isTier2
      ? (i < 10 ? 1.54 : 0.54) + rDrop() * 0.08
      : WATER_SHEEN_Y + 0.04 + rDrop() * 0.08;
    const oz = isTier2
      ? (i < 10 ? -12.02 : -10.18) + (rDrop() - 0.5) * 0.36
      : -8.52 + (rDrop() - 0.5) * 0.52;

    const az = lerp(-1.25, 1.25, rDrop()); // fan forward (+Z) and laterally across gorge
    const hSpeed = (isTier2 ? 0.65 : 0.95) + rDrop() * 1.45;
    const vy = (isTier2 ? 1.95 : 2.35) + rDrop() * 1.85;
    // Flight duration until landing cleanly back onto catch ledge / lake surface
    const life = clamp((2.0 * vy) / 9.81 * (0.85 + rDrop() * 0.24), 0.36, 0.95);

    sprayDroplets.push({
      ox,
      oy,
      oz,
      vx: Math.sin(az) * hSpeed,
      vy,
      vz: Math.cos(az) * hSpeed * 0.92,
      life,
      age: rDrop() * life,
      scale: 0.62 + rDrop() * 0.82
    });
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

  // I) Animated Lapping Shoreline & Rock-Contact Lacy Whitewater Foam Contours
  const shorelineFoamMat = createShorelineFoamMaterial();
  const shorelineFoamGeo = (() => {
    const pos: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    const foamY = WATER_SHEEN_Y + 0.007;

    // Exact 14-step binary search for where terrain crosses waterline
    const findShoreX = (z: number, xDry: number, xWet: number): number => {
      let lo = xDry;
      let hi = xWet;
      for (let it = 0; it < 14; it++) {
        const mid = (lo + hi) * 0.5;
        if (sampleTerrain(mid, z).y > REFLECTOR_Y + 0.004) lo = mid;
        else hi = mid;
      }
      return (lo + hi) * 0.5;
    };
    const findShoreZ = (x: number, zDry: number, zWet: number): number => {
      let lo = zDry;
      let hi = zWet;
      for (let it = 0; it < 14; it++) {
        const mid = (lo + hi) * 0.5;
        if (sampleTerrain(x, mid).y > REFLECTOR_Y + 0.004) lo = mid;
        else hi = mid;
      }
      return (lo + hi) * 0.5;
    };

    const addOpenRibbon = (pts: [number, number][], outXSign: number, outZSign: number, width: number) => {
      if (pts.length < 2) return;
      const baseV = pos.length / 3;
      let distAcc = 0;
      for (let i = 0; i < pts.length; i++) {
        const [px, pz] = pts[i];
        if (i > 0) distAcc += Math.hypot(px - pts[i - 1][0], pz - pts[i - 1][1]);
        const i0 = Math.max(0, i - 1);
        const i1 = Math.min(pts.length - 1, i + 1);
        const tx = pts[i1][0] - pts[i0][0];
        const tz = pts[i1][1] - pts[i0][1];
        const tLen = Math.max(1e-4, Math.hypot(tx, tz));
        let nx = -tz / tLen;
        let nz = tx / tLen;
        if (nx * outXSign + nz * outZSign < 0) {
          nx = -nx;
          nz = -nz;
        }
        pos.push(px, foamY, pz);
        uvs.push(distAcc, 0.0);
        pos.push(px + nx * width, foamY, pz + nz * width);
        uvs.push(distAcc, 1.0);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const a = baseV + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        idx.push(a, b, c, b, d, c);
        idx.push(a, c, b, b, c, d);
      }
    };

    const addClosedCollar = (
      cx: number,
      cz: number,
      rx: number,
      rz: number,
      rotY: number,
      width: number,
      segs: number
    ) => {
      const baseV = pos.length / 3;
      const cR = Math.cos(rotY);
      const sR = Math.sin(rotY);
      let distAcc = 0;
      let prevX = 0;
      let prevZ = 0;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const lx = Math.cos(a) * rx;
        const lz = Math.sin(a) * rz;
        const ox = Math.cos(a) * (rx + width);
        const oz = Math.sin(a) * (rz + width);

        const ixW = cx + lx * cR + lz * sR;
        const izW = cz - lx * sR + lz * cR;
        const oxW = cx + ox * cR + oz * sR;
        const ozW = cz - ox * sR + oz * cR;

        if (i > 0) distAcc += Math.hypot(ixW - prevX, izW - prevZ);
        prevX = ixW;
        prevZ = izW;

        pos.push(ixW, foamY + 0.001, izW);
        uvs.push(distAcc, 0.0);
        pos.push(oxW, foamY + 0.001, ozW);
        uvs.push(distAcc, 1.0);
      }
      for (let i = 0; i < segs; i++) {
        const a = baseV + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        idx.push(a, c, b, b, c, d);
      }
    };

    // 1. SE Pond curving West mossy shoreline
    const seWestPts: [number, number][] = [];
    for (let i = 0; i <= 44; i++) {
      const z = lerp(8.78, 16.48, i / 44);
      seWestPts.push([findShoreX(z, 0.85, 3.35), z]);
    }
    addOpenRibbon(seWestPts, 1, 0, 0.56);

    // 2. SE Pond North bank West of cedar pier
    const seNorthPts: [number, number][] = [];
    for (let i = 0; i <= 22; i++) {
      const x = lerp(2.45, 9.10, i / 22);
      seNorthPts.push([x, findShoreZ(x, 8.35, 9.20)]);
    }
    addOpenRibbon(seNorthPts, 0, 1, 0.48);

    // 3. East Stream West bank (strictly x > 11.35 outside gym cutout!)
    const eastStreamWestPts: [number, number][] = [];
    for (let i = 0; i <= 46; i++) {
      const z = lerp(-8.35, 8.20, i / 46);
      eastStreamWestPts.push([Math.max(11.38, findShoreX(z, 11.36, 13.20)), z]);
    }
    addOpenRibbon(eastStreamWestPts, 1, 0, 0.46);

    // 4. East Mossy Outcrop Peninsula shoreline collar
    const outcropPts: [number, number][] = [];
    for (let i = 0; i <= 24; i++) {
      const ang = lerp(Math.PI * 0.56, Math.PI * 1.44, i / 24);
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      let rLo = 0.2;
      let rHi = 2.8;
      for (let it = 0; it < 14; it++) {
        const rm = (rLo + rHi) * 0.5;
        if (sampleTerrain(20.05 + dx * rm, 2.45 + dz * rm).y > REFLECTOR_Y + 0.004) rLo = rm;
        else rHi = rm;
      }
      const rShore = (rLo + rHi) * 0.5;
      outcropPts.push([20.05 + dx * rShore, 2.45 + dz * rShore]);
    }
    addOpenRibbon(outcropPts, -1, 0, 0.48);

    // 5. NE Waterfall Plunge Cove frothy surge arc
    const plungeArcPts: [number, number][] = [];
    for (let i = 0; i <= 20; i++) {
      const ang = lerp(-0.85, 0.85, i / 20);
      plungeArcPts.push([16.40 + Math.sin(ang) * 1.72, -8.52 + Math.cos(ang) * 1.05]);
    }
    addOpenRibbon(plungeArcPts, 0, 1, 0.72);

    // 6. Granite Stepping-Stones & East Landing rock-contact foam collars
    addClosedCollar(11.98, 2.50, 0.64, 0.78, 0.0, 0.24, 16);
    const stepFoamSpecs: [number, number, number, number][] = [
      [13.15, 2.38, 0.42, 0.34],
      [14.0, 2.64, 0.46, 0.38],
      [14.88, 2.4, 0.43, 0.35],
      [15.72, 2.62, 0.49, 0.39],
      [16.58, 2.42, 0.44, 0.34],
      [17.42, 2.6, 0.46, 0.37],
      [18.22, 2.46, 0.51, 0.40]
    ];
    stepFoamSpecs.forEach(([sx, sz, rx, rz], si) => {
      addClosedCollar(sx, sz, rx, rz, si * 0.78, 0.23, 14);
    });

    // 7. 10 Submerged Cedar Pier Piling contact foam collars
    for (const px of [9.6, 11.2, 12.8, 14.4, 15.9]) {
      for (const pz of [9.98, 12.42]) {
        addClosedCollar(px, pz, 0.122, 0.122, 0, 0.21, 12);
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  })();

  const shorelineFoamMesh = new THREE.Mesh(shorelineFoamGeo, shorelineFoamMat);
  shorelineFoamMesh.renderOrder = 4;
  waterGroup.add(shorelineFoamMesh);

  // J) 16 Floating Alpine Water Lily Pads & 6 Delicate Lily Blossoms
  //    Gently bobbing in the tranquil cove near the cedar viewing pier (x ∈ [4.8, 10.2], z ∈ [10.4, 15.2])
  interface WaterLilyPadState {
    x: number;
    z: number;
    radius: number;
    baseRotY: number;
    phase: number;
    hasBlossom: boolean;
  }
  const lilyPadSpecs: [number, number, number, number, boolean][] = [
    [5.45, 11.25, 0.26, 0.42, true],
    [5.98, 11.58, 0.21, 2.14, false],
    [5.22, 11.82, 0.19, 4.52, false],
    [6.85, 10.85, 0.25, 1.32, true],
    [7.38, 11.18, 0.22, 3.62, false],
    [7.05, 12.15, 0.27, 5.10, false],
    [7.66, 12.42, 0.20, 0.92, true],
    [8.42, 11.35, 0.25, 2.72, false],
    [8.68, 12.02, 0.22, 4.24, true],
    [6.15, 13.45, 0.26, 1.84, false],
    [6.72, 13.78, 0.21, 3.92, true],
    [5.58, 14.15, 0.23, 5.62, false],
    [8.15, 13.62, 0.27, 0.64, false],
    [8.78, 13.95, 0.23, 2.42, true],
    [9.45, 13.55, 0.24, 4.82, false],
    [9.82, 14.45, 0.22, 1.12, false]
  ];
  const lilyPads: WaterLilyPadState[] = lilyPadSpecs.map(([x, z, radius, baseRotY, hasBlossom], idx) => ({
    x,
    z,
    radius,
    baseRotY,
    phase: idx * 0.87,
    hasBlossom
  }));
  const lilyBlossomIndices = lilyPads
    .map((p, idx) => (p.hasBlossom ? idx : -1))
    .filter((idx) => idx >= 0); // 6 blossoms!

  const lilyPadGeo = createWaterLilyPadGeometry();
  const lilyPadMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.66,
    metalness: 0.02,
    envMapIntensity: 0.24,
    side: THREE.DoubleSide
  });
  const lilyPadsInst = new THREE.InstancedMesh(lilyPadGeo, lilyPadMat, lilyPads.length);
  lilyPadsInst.receiveShadow = true;
  lilyPadsInst.renderOrder = 4;
  lilyPadsInst.layers.set(LAYER_NO_REFLECT);
  const rLily = seededRandom(6488);
  const lilyTint = new THREE.Color();
  lilyPads.forEach((_, idx) => {
    const v = 0.88 + rLily() * 0.24;
    lilyTint.setRGB(v * (0.96 + rLily() * 0.1), v, v * 0.92);
    lilyPadsInst.setColorAt(idx, lilyTint);
  });
  if (lilyPadsInst.instanceColor) lilyPadsInst.instanceColor.needsUpdate = true;
  waterGroup.add(lilyPadsInst);

  const lilyBlossomGeo = createWaterLilyBlossomGeometry();
  const lilyBlossomMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.36,
    metalness: 0.02,
    emissive: '#3a2c24',
    emissiveIntensity: 0.12,
    side: THREE.DoubleSide
  });
  const lilyBlossomsInst = new THREE.InstancedMesh(
    lilyBlossomGeo,
    lilyBlossomMat,
    lilyBlossomIndices.length
  );
  lilyBlossomsInst.renderOrder = 5;
  lilyBlossomsInst.layers.set(LAYER_NO_REFLECT);
  waterGroup.add(lilyBlossomsInst);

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

  // Low Oiled-Cedar Architectural Wheel/Edge Curbs (with drainage riser blocks) & 4 Horned Mooring Cleats
  const addPierEdgeCurb = (cx: number, cz: number, len: number, alongZ: boolean) => {
    const curbW = alongZ ? 0.074 : len;
    const curbD = alongZ ? len : 0.074;
    const curbMesh = new THREE.Mesh(
      createBeveledBox(curbW, 0.048, curbD, 0.008, 0.005),
      cedarMat
    );
    curbMesh.position.set(cx, pierTopY + 0.036, cz);
    curbMesh.castShadow = true;
    curbMesh.receiveShadow = true;
    pierGroup.add(curbMesh);

    // Dual recessed dark-bronze drainage spacer blocks beneath each timber curb
    for (const s of [-0.34, 0.34]) {
      const spacer = new THREE.Mesh(
        new THREE.BoxGeometry(alongZ ? 0.058 : 0.11, 0.014, alongZ ? 0.11 : 0.058),
        materials.matteBlackMetal
      );
      spacer.position.set(
        alongZ ? cx : cx + s * len,
        pierTopY + 0.007,
        alongZ ? cz + s * len : cz
      );
      pierGroup.add(spacer);
    }
  };
  // South edge 3-segment low timber curb
  addPierEdgeCurb(10.48, pierMaxZ - 0.058, 2.18, false);
  addPierEdgeCurb(12.80, pierMaxZ - 0.058, 2.18, false);
  addPierEdgeCurb(15.12, pierMaxZ - 0.058, 2.18, false);
  // East viewing edge 2-segment low timber curb
  addPierEdgeCurb(pierMaxX - 0.058, 10.46, 1.36, true);
  addPierEdgeCurb(pierMaxX - 0.058, 11.94, 1.36, true);
  // West edge 2-segment low timber curb
  addPierEdgeCurb(pierMinX + 0.058, 10.46, 1.36, true);
  addPierEdgeCurb(pierMinX + 0.058, 11.94, 1.36, true);
  // North edge East of entry stairs (leaving x ∈ [9.2, 11.42] stair landing 100% unobstructed!)
  addPierEdgeCurb(12.62, pierMinZ + 0.058, 2.24, false);
  addPierEdgeCurb(15.08, pierMinZ + 0.058, 2.24, false);

  const buildMooringCleat = (cx: number, cz: number, rotY: number) => {
    const cg = new THREE.Group();
    cg.position.set(cx, pierTopY + 0.060, cz);
    cg.rotation.y = rotY;

    const basePlate = new THREE.Mesh(
      createBeveledBox(0.14, 0.010, 0.048, 0.006, 0.003),
      materials.matteBlackMetal
    );
    basePlate.position.y = 0.005;
    cg.add(basePlate);

    for (const sx of [-0.028, 0.028]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.010, 0.013, 0.036, 10),
        materials.champagneBrass
      );
      leg.position.set(sx, 0.024, 0);
      leg.rotation.z = sx < 0 ? 0.18 : -0.18;
      cg.add(leg);
    }

    // Classic雙角 horned marine cleat crossbar + tapered conical horns
    const centerAnvil = new THREE.Mesh(
      createBeveledBox(0.095, 0.018, 0.024, 0.006, 0.004),
      materials.champagneBrass
    );
    centerAnvil.position.y = 0.044;
    cg.add(centerAnvil);

    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.004, 0.011, 0.068, 10),
        materials.champagneBrass
      );
      horn.rotation.z = side * (Math.PI * 0.5 - 0.08);
      horn.position.set(side * 0.074, 0.046, 0);
      cg.add(horn);
    }
    enableShadows(cg, true, false);
    return cg;
  };
  pierGroup.add(buildMooringCleat(10.55, pierMaxZ - 0.058, 0));
  pierGroup.add(buildMooringCleat(14.85, pierMaxZ - 0.058, 0));
  pierGroup.add(buildMooringCleat(pierMaxX - 0.058, 10.48, Math.PI * 0.5));
  pierGroup.add(buildMooringCleat(pierMaxX - 0.058, 11.92, Math.PI * 0.5));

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

  // Cedar tea table with cast-iron hot-water kettle, delicate celadon ceramic Kyūsu matcha teapot & 2 cups
  const teaTable = new THREE.Group();
  teaTable.position.set(12.9, pierTopY, 10.72);
  const tableTop = new THREE.Mesh(createBeveledBox(0.94, 0.042, 0.58, 0.024, 0.008), cedarMat);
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
    createBeveledBox(0.56, 0.016, 0.36, 0.02, 0.004),
    materials.honedBasalt
  );
  tray.position.set(0, 0.268, 0);
  teaTable.add(tray);

  const kettle = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.064, 0.0),
        new THREE.Vector2(0.084, 0.030),
        new THREE.Vector2(0.080, 0.068),
        new THREE.Vector2(0.052, 0.090),
        new THREE.Vector2(0.042, 0.098),
        new THREE.Vector2(0.015, 0.110),
        new THREE.Vector2(0.0, 0.115)
      ],
      18
    ),
    materials.matteBlackMetal
  );
  kettle.position.set(-0.165, 0.276, -0.04);
  teaTable.add(kettle);

  const kettleHandle = new THREE.Mesh(
    new THREE.TorusGeometry(0.064, 0.0055, 8, 18, Math.PI),
    materials.champagneBrass
  );
  kettleHandle.position.set(-0.165, 0.362, -0.04);
  teaTable.add(kettleHandle);

  // Delicate Celadon-Glazed Ceramic Matcha Teapot (Japanese Yokode Kyūsu)
  const celadonCeramicMat = new THREE.MeshStandardMaterial({
    color: '#b9c8b4',
    roughness: 0.26,
    metalness: 0.04
  });
  const kyusuGroup = new THREE.Group();
  kyusuGroup.position.set(0.015, 0.276, 0.035);
  kyusuGroup.rotation.y = 0.35;

  const kyusuBody = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.036, 0.0),
        new THREE.Vector2(0.042, 0.008),
        new THREE.Vector2(0.058, 0.028),
        new THREE.Vector2(0.060, 0.048),
        new THREE.Vector2(0.046, 0.066),
        new THREE.Vector2(0.035, 0.072),
        new THREE.Vector2(0.033, 0.068)
      ],
      20
    ),
    celadonCeramicMat
  );
  kyusuGroup.add(kyusuBody);

  const kyusuLid = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.033, 0.070),
        new THREE.Vector2(0.026, 0.078),
        new THREE.Vector2(0.010, 0.083),
        new THREE.Vector2(0.0, 0.084)
      ],
      16
    ),
    celadonCeramicMat
  );
  kyusuGroup.add(kyusuLid);

  const kyusuKnob = new THREE.Mesh(
    new THREE.SphereGeometry(0.0075, 10, 8),
    materials.champagneBrass
  );
  kyusuKnob.position.y = 0.089;
  kyusuGroup.add(kyusuKnob);

  // Curved ceramic pouring spout + signature smoked-walnut lateral side handle
  const kyusuSpout = createTubeStrut(
    [
      [0.048, 0.038, 0.0],
      [0.072, 0.052, 0.0],
      [0.088, 0.070, 0.0]
    ],
    0.0085,
    celadonCeramicMat,
    8,
    8
  );
  kyusuGroup.add(kyusuSpout);

  const kyusuSideHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0065, 0.0095, 0.072, 10),
    materials.smokedWalnut
  );
  kyusuSideHandle.rotation.x = Math.PI * 0.5 - 0.16;
  kyusuSideHandle.position.set(0.0, 0.050, -0.078);
  kyusuGroup.add(kyusuSideHandle);
  teaTable.add(kyusuGroup);

  // 2 Artisanal Hand-Thrown Ceramic Matcha Cups (Yunomi / Chawan) with whisked jade matcha foam
  const cupMat = new THREE.MeshStandardMaterial({
    color: '#dfd8ca',
    roughness: 0.34,
    metalness: 0.04,
    side: THREE.DoubleSide
  });
  const teaMat = new THREE.MeshStandardMaterial({ color: '#4d7538', roughness: 0.16, metalness: 0.03 });
  const teaFoamMat = new THREE.MeshStandardMaterial({ color: '#86ad62', roughness: 0.42, metalness: 0.02 });
  const chawanGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.022, 0.0),
      new THREE.Vector2(0.023, 0.008),
      new THREE.Vector2(0.034, 0.024),
      new THREE.Vector2(0.039, 0.046),
      new THREE.Vector2(0.041, 0.058),
      new THREE.Vector2(0.037, 0.058),
      new THREE.Vector2(0.033, 0.034),
      new THREE.Vector2(0.0, 0.012)
    ],
    18
  );
  for (const [cx, cz] of [
    [0.175, -0.068],
    [0.165, 0.072]
  ] as [number, number][]) {
    const cup = new THREE.Mesh(chawanGeo, cupMat);
    cup.position.set(cx, 0.276, cz);
    teaTable.add(cup);
    const teaLiquid = new THREE.Mesh(new THREE.CircleGeometry(0.035, 16), teaMat);
    teaLiquid.rotation.x = -Math.PI / 2;
    teaLiquid.position.set(cx, 0.324, cz);
    teaTable.add(teaLiquid);
    const teaCrema = new THREE.Mesh(new THREE.CircleGeometry(0.019, 12), teaFoamMat);
    teaCrema.rotation.x = -Math.PI / 2;
    teaCrema.position.set(cx + 0.003, 0.3246, cz - 0.002);
    teaTable.add(teaCrema);
  }
  enableShadows(teaTable, true, true);
  pierGroup.add(teaTable);

  // Carved Granite Tōrō Stone Lantern with Finer Pagoda Eaves, Warabite Corner Scrolls & Hōju Finial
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
  const toroBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.11, 6), toroStoneMat);
  toroBase.position.y = 0.055;
  toroGroup.add(toroBase);
  // Carved lotus-petal pedestal ring (renge-za)
  const toroLotusBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.055, 12), toroStoneMat);
  toroLotusBase.position.y = 0.135;
  toroGroup.add(toroLotusBase);
  const toroPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.145, 0.52, 6), toroStoneMat);
  toroPillar.position.y = 0.42;
  toroGroup.add(toroPillar);
  // Carved hexagonal Chūdai middle platform with lower cornice step
  const toroMidStep = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.14, 0.045, 6), toroStoneMat);
  toroMidStep.position.y = 0.695;
  toroGroup.add(toroMidStep);
  const toroMid = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.075, 6), toroStoneMat);
  toroMid.position.y = 0.75;
  toroGroup.add(toroMid);
  const toroCore = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.24, 12), lanternGlowMat);
  toroCore.position.y = 0.90;
  toroGroup.add(toroCore);

  // Hibukuro lattice window frames & 6 corner stone mullions
  const mullionGeo = new THREE.BoxGeometry(0.030, 0.26, 0.030);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const mul = new THREE.Mesh(mullionGeo, toroStoneMat);
    mul.position.set(Math.cos(a) * 0.165, 0.90, Math.sin(a) * 0.165);
    mul.rotation.y = -a;
    toroGroup.add(mul);
  }
  for (const frameY of [0.815, 0.985]) {
    const latticeRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.175, 0.175, 0.022, 6),
      toroStoneMat
    );
    latticeRing.position.y = frameY;
    toroGroup.add(latticeRing);
  }

  // Finer Carved Hexagonal Pagoda Roof (Kasa) with upturned soffit eaves, 6 hip ribs & Warabite corner scrolls!
  const toroSoffit = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.22, 0.035, 6), toroStoneMat);
  toroSoffit.position.y = 1.028;
  toroGroup.add(toroSoffit);

  const toroRoof = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.41, 0.024),
        new THREE.Vector2(0.39, 0.0),
        new THREE.Vector2(0.34, 0.018),
        new THREE.Vector2(0.26, 0.072),
        new THREE.Vector2(0.17, 0.145),
        new THREE.Vector2(0.095, 0.195),
        new THREE.Vector2(0.078, 0.215),
        new THREE.Vector2(0.092, 0.238),
        new THREE.Vector2(0.052, 0.275),
        new THREE.Vector2(0.068, 0.308),
        new THREE.Vector2(0.0, 0.385)
      ],
      6
    ),
    toroStoneMat
  );
  toroRoof.position.y = 1.035;
  toroGroup.add(toroRoof);

  // 6 Carved Pagoda Hip Ridge Ribs & Upturned Warabite Corner Scroll Tips
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const cA = Math.cos(a);
    const sA = Math.sin(a);
    const hipRib = createTubeStrut(
      [
        [cA * 0.10, 1.225, sA * 0.10],
        [cA * 0.26, 1.108, sA * 0.26],
        [cA * 0.405, 1.055, sA * 0.405],
        [cA * 0.435, 1.084, sA * 0.435]
      ],
      0.016,
      toroStoneMat,
      6,
      6
    );
    toroGroup.add(hipRib);

    const scrollKnob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), toroStoneMat);
    scrollKnob.position.set(cA * 0.436, 1.088, sA * 0.436);
    toroGroup.add(scrollKnob);
  }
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
  const pineDeadwoodInstances: LimbInstance[] = [];
  const pineBoughInstances: BoughInstance[] = [];

  const upVec = new THREE.Vector3(0, 1, 0);
  const tmpQuat = new THREE.Quaternion();
  const tmpQuat2 = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();

  const isInsideGymKeepout = (wx: number, wz: number, pad = 0.22): boolean =>
    Math.abs(wx) < WORLD_BOUNDS.innerMaxX + pad && Math.abs(wz) < WORLD_BOUNDS.innerMaxZ + pad;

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

    const crownStart = isDwarf ? 0.28 : 0.18 + (rand() - 0.5) * 0.04;
    const crownEnd = 0.96;

    // 1b. Gnarled lower deadwood branch stubs on aged alpine pines below the live green crown
    if (!isDwarf) {
      const stubCount = 3 + Math.floor(rand() * 3);
      for (let st = 0; st < stubCount; st++) {
        const stubFrac = lerp(0.07, crownStart + 0.02, (st + rand() * 0.6) / stubCount);
        const stubY = baseY + height * stubFrac;
        const stubYaw = st * 2.35 + rand() * 1.1 + treeIdx;
        const stubPitch = -0.32 - rand() * 0.34;
        const stubLen = (0.30 + rand() * 0.38) * clamp(height / 11.5, 0.75, 1.25);
        const dx = Math.sin(stubYaw) * Math.cos(stubPitch);
        const dy = Math.sin(stubPitch);
        const dz = Math.cos(stubYaw) * Math.cos(stubPitch);
        if (isInsideGymKeepout(px + dx * stubLen, pz + dz * stubLen, 0.18)) continue;

        tmpDir.set(dx, dy, dz).normalize();
        const stubR = baseRadius * (0.16 + rand() * 0.08);
        tmpPos.set(px + dx * stubLen * 0.5, stubY + dy * stubLen * 0.5, pz + dz * stubLen * 0.5);
        tmpQuat.setFromUnitVectors(upVec, tmpDir);
        tmpScale.set(stubR, stubLen, stubR);
        pineDeadwoodInstances.push({
          matrix: new THREE.Matrix4().compose(tmpPos, tmpQuat, tmpScale)
        });
      }
    }

    // 2. Angled primary woody bough limbs + organic asymmetric alpine wind-sculpted crown variation!
    const whorlCount = isDwarf ? 4 : Math.round(lerp(8, 15, clamp((height - 7.5) / 9.0, 0, 1)));
    const maxSpread = isDwarf ? 0.92 : height * (0.21 + rand() * 0.045);
    // Individual alpine wind-flagging bias aligned with prevailing SE mountain breeze (+0.82, +0.57)
    const windAsymStrength = isDwarf ? 0.32 : 0.18 + rand() * 0.14;
    const crownSweepX = (isDwarf ? 0.14 : 0.18 + rand() * 0.22) * 0.82;
    const crownSweepZ = (isDwarf ? 0.10 : 0.18 + rand() * 0.22) * 0.57;

    for (let w = 0; w < whorlCount; w++) {
      const frac = whorlCount > 1 ? w / (whorlCount - 1) : 0.5;
      const tierY = baseY + height * lerp(crownStart, crownEnd, frac);
      const tierOffX = crownSweepX * frac * frac;
      const tierOffZ = crownSweepZ * frac * frac;
      const env =
        Math.pow(1 - frac * 0.86, 0.78) *
        (0.84 + 0.24 * Math.sin(w * 2.4 + treeIdx * 1.3));
      const tierReach = maxSpread * env;
      const limbsInWhorl = isDwarf
        ? 4
        : Math.max(3, Math.round(lerp(6, 3, frac) + (rand() > 0.5 ? 1 : 0)));
      const whorlBaseAng = w * 2.39996 + rand() * 0.45;

      for (let b = 0; b < limbsInWhorl; b++) {
        const yaw = whorlBaseAng + (b / limbsInWhorl) * Math.PI * 2 + (rand() - 0.5) * 0.32;
        // Asymmetric wind-sculpted reach: leeward SE boughs sweep longer, windward NW boughs tighter
        const windAlign = Math.sin(yaw) * 0.82 + Math.cos(yaw) * 0.57;
        const asymFactor = 1.0 + windAlign * windAsymStrength;
        const limbLen = tierReach * asymFactor * (0.76 + rand() * 0.38);
        const pitch =
          lerp(-0.36, 0.36, frac) - windAlign * 0.08 + (rand() - 0.5) * 0.16;

        const dirX = Math.sin(yaw) * Math.cos(pitch);
        const dirY = Math.sin(pitch);
        const dirZ = Math.cos(yaw) * Math.cos(pitch);

        if (isInsideGymKeepout(px + tierOffX + dirX * limbLen, pz + tierOffZ + dirZ * limbLen, 0.35)) {
          continue;
        }

        // Woody primary branch cylinder instance
        if (!isDwarf && limbLen > 0.48 && w < whorlCount - 1) {
          tmpDir.set(dirX, dirY, dirZ).normalize();
          const limbR = baseRadius * lerp(0.24, 0.08, frac);
          const woodLen = limbLen * 0.78;
          tmpPos.set(
            px + tierOffX + dirX * woodLen * 0.5,
            tierY + dirY * woodLen * 0.5,
            pz + tierOffZ + dirZ * woodLen * 0.5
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
          const cardX = px + tierOffX + dirX * limbLen * along;
          const cardY = tierY + dirY * limbLen * along + (rand() - 0.5) * 0.14;
          const cardZ = pz + tierOffZ + dirZ * limbLen * along;
          if (isInsideGymKeepout(cardX, cardZ, 0.45)) continue;

          const cardYaw = yaw + (c === 1 ? (rand() - 0.5) * 0.55 : (rand() - 0.5) * 0.28);
          const cardPitch = -pitch * 0.85 + lerp(0.22, -0.18, frac) + (rand() - 0.5) * 0.18;
          const cardRoll = (rand() - 0.5) * 0.42;

          const boughScale =
            clamp(limbLen * lerp(0.76, 0.56, along), 0.58, 2.35) * (0.85 + rand() * 0.3);

          const euler = new THREE.Euler(cardPitch, cardYaw, cardRoll, 'YXZ');
          tmpQuat2.setFromEuler(euler);
          tmpPos.set(cardX, cardY, cardZ);
          tmpScale.set(boughScale * 0.96, boughScale * 0.92, boughScale);

          const col = new THREE.Color();
          const sunExposure = clamp(frac * 0.68 + along * 0.34 + (rand() - 0.5) * 0.22, 0, 1);
          if (sunExposure < 0.45) {
            col.copy(pineColDeep).lerp(pineColMid, sunExposure / 0.45);
          } else if (sunExposure < 0.82) {
            col.copy(pineColMid).lerp(pineColSun, (sunExposure - 0.45) / 0.37);
          } else {
            col.copy(pineColSun).lerp(pineColTip, (sunExposure - 0.82) / 0.18);
          }
          const sunDot = dirX * 0.6 + dirZ * 0.6;
          col.multiplyScalar(lerp(0.84, 1.14, clamp(sunDot * 0.5 + 0.5, 0, 1)));

          pineBoughInstances.push({
            matrix: new THREE.Matrix4().compose(tmpPos, tmpQuat2, tmpScale),
            color: col
          });
        }
      }
    }

    // Feathered upward wind-swept alpine crown leader tufts at spire apex
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + rand() * 0.4;
      const apexScale = isDwarf ? 0.55 : clamp(height * 0.095, 0.75, 1.35);
      const euler = new THREE.Euler(-0.76 + (rand() - 0.5) * 0.16, a, (rand() - 0.5) * 0.25, 'YXZ');
      tmpQuat2.setFromEuler(euler);
      tmpPos.set(px + crownSweepX, baseY + height * 0.93, pz + crownSweepZ);
      tmpScale.set(apexScale * 0.75, apexScale * 0.85, apexScale);
      pineBoughInstances.push({
        matrix: new THREE.Matrix4().compose(tmpPos, tmpQuat2, tmpScale),
        color: pineColSun.clone().lerp(pineColTip, rand() * 0.65)
      });
    }
  });

  // Batch all woody pine limbs & lower gnarled deadwood stubs into InstancedMeshes
  const limbUnitGeo = new THREE.CylinderGeometry(0.36, 1.0, 1.0, 6);
  const pineLimbsInst = new THREE.InstancedMesh(limbUnitGeo, pineBarkMat, pineLimbInstances.length);
  pineLimbsInst.castShadow = true;
  pineLimbsInst.receiveShadow = true;
  pineLimbInstances.forEach((inst, i) => pineLimbsInst.setMatrixAt(i, inst.matrix));
  pineLimbsInst.instanceMatrix.needsUpdate = true;
  forestGroup.add(pineLimbsInst);

  const deadwoodStubGeo = new THREE.CylinderGeometry(0.24, 1.0, 1.0, 5);
  const pineDeadwoodInst = new THREE.InstancedMesh(
    deadwoodStubGeo,
    deadwoodBarkMat,
    pineDeadwoodInstances.length
  );
  pineDeadwoodInst.castShadow = false;
  pineDeadwoodInst.receiveShadow = true;
  pineDeadwoodInstances.forEach((inst, i) => pineDeadwoodInst.setMatrixAt(i, inst.matrix));
  pineDeadwoodInst.instanceMatrix.needsUpdate = true;
  forestGroup.add(pineDeadwoodInst);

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

  // ---- B) 12 GRACEFUL WHITE BIRCHES & 5 SCULPTURAL AUTUMN MOUNTAIN MAPLES ----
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
    // 5 Sculptural Autumn Mountain Maples (framing NE waterfall, NW trail, campfire, SW shore & East stepping stones!)
    { x: 18.8, z: -9.8, height: 7.8, species: 'maple' },
    { x: -12.2, z: -10.6, height: 7.2, species: 'maple' },
    { x: -17.6, z: 15.6, height: 6.4, species: 'maple' },
    { x: -1.6, z: 15.8, height: 5.8, species: 'maple' }, // SW mossy shoreline & arrival meadow framing maple!
    { x: 19.95, z: 3.65, height: 5.6, species: 'maple' } // East stream stepping-stone outcrop peninsula maple!
  ];

  const remapTubeBarkUVs = (
    geo: THREE.BufferGeometry,
    tubularSegs: number,
    radialSegs: number,
    vStart: number,
    vEnd: number
  ) => {
    const uvAttr = geo.attributes.uv;
    if (!uvAttr) return;
    const stride = radialSegs + 1;
    for (let i = 0; i <= tubularSegs; i++) {
      const v = lerp(vStart, vEnd, i / tubularSegs);
      for (let j = 0; j <= radialSegs; j++) {
        uvAttr.setXY(i * stride + j, j / radialSegs, v);
      }
    }
    uvAttr.needsUpdate = true;
  };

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
    new THREE.Color('#c65326'),
    new THREE.Color('#d4762c'),
    new THREE.Color('#a89438')
  ];

  broadleafSpecs.forEach((spec, idx) => {
    const rand = seededRandom(9600 + idx * 53);
    const { x, z, height, species } = spec;
    const gy = sampleTerrain(x, z).y;
    const baseY = gy - 0.14;
    const barkMat = species === 'birch' ? birchBarkMat : mapleBarkMat;
    const isBirch = species === 'birch';

    const stemCount = height > 8.4 || (!isBirch && height > 6.0) ? 2 : 1;
    const baseRad = isBirch ? 0.088 + (height / 10.5) * 0.045 : 0.11 + (height / 8.5) * 0.05;

    for (let s = 0; s < stemCount; s++) {
      const stemH = s === 0 ? height : height * (0.78 + rand() * 0.12);
      const leanAng = rand() * Math.PI * 2 + s * Math.PI;
      const leanDist = (0.52 + rand() * 0.52) * (s === 0 ? 1.0 : 1.32);
      let lx = Math.cos(leanAng) * leanDist;
      let lz = Math.sin(leanAng) * leanDist;
      if (isInsideGymKeepout(x + lx, z + lz, 0.8)) {
        lx *= -0.5;
        lz *= -0.5;
      }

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
        const rootFlare = 1.0 + Math.pow(clamp(1.0 - frac / 0.16, 0, 1), 2.0) * 0.35;
        const taper = lerp(1.22, 0.26, frac) * rootFlare;
        tPos.setXYZ(
          i,
          ctr.x + (tPos.getX(i) - ctr.x) * taper,
          vy,
          ctr.z + (tPos.getZ(i) - ctr.z) * taper
        );
      }
      remapTubeBarkUVs(trunkGeo, 12, 8, 0.0, 0.96);
      trunkGeo.computeVertexNormals();
      const trunkMesh = new THREE.Mesh(trunkGeo, barkMat);
      trunkMesh.castShadow = true;
      trunkMesh.receiveShadow = true;
      forestGroup.add(trunkMesh);

      // Primary limbs + Secondary forked fine branches + rich multi-leaf sprig clusters!
      const limbCount = s === 0 ? 8 : 5;
      const targetArr = isBirch ? birchClusters : mapleClusters;
      const palette = isBirch ? birchPalette : maplePalette;

      for (let l = 0; l < limbCount; l++) {
        const tStart = lerp(0.38, 0.88, l / Math.max(1, limbCount - 1));
        const origin = trunkCurve.getPoint(tStart);
        const lAng = l * 2.39996 + rand() * 0.55 + s * 1.4;
        const reach = lerp(1.65, 0.85, tStart) * (height / 8.5) * (0.82 + rand() * 0.36);
        const rise = lerp(1.45, 0.9, tStart) * (0.78 + rand() * 0.38);
        const tipX = origin.x + Math.cos(lAng) * reach;
        const tipZ = origin.z + Math.sin(lAng) * reach;
        if (isInsideGymKeepout(tipX, tipZ, 0.55)) continue;

        const mid = new THREE.Vector3(
          origin.x + Math.cos(lAng) * reach * 0.52,
          origin.y + rise * 0.58,
          origin.z + Math.sin(lAng) * reach * 0.52
        );
        const tip = new THREE.Vector3(tipX, origin.y + rise, tipZ);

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
        remapTubeBarkUVs(limbMesh.geometry, 8, 6, Math.max(0.36, tStart), 0.96);
        forestGroup.add(limbMesh);

        // 2 Secondary forked fine branches bifurcating off each primary limb!
        const subTips: THREE.Vector3[] = [tip];
        for (const forkSide of [-1, 1]) {
          const forkT = forkSide < 0 ? 0.48 : 0.72;
          const forkOrigin = mid.clone().lerp(tip, forkT);
          const subAng = lAng + forkSide * (0.52 + rand() * 0.28);
          const subLen = reach * (0.42 + rand() * 0.16);
          const subRise = rise * (0.34 + rand() * 0.18);
          const subMid = new THREE.Vector3(
            forkOrigin.x + Math.cos(subAng) * subLen * 0.52,
            forkOrigin.y + subRise * 0.58,
            forkOrigin.z + Math.sin(subAng) * subLen * 0.52
          );
          const subTip = new THREE.Vector3(
            forkOrigin.x + Math.cos(subAng) * subLen,
            forkOrigin.y + subRise,
            forkOrigin.z + Math.sin(subAng) * subLen
          );
          if (isInsideGymKeepout(subTip.x, subTip.z, 0.55)) continue;

          const subLimb = createTubeStrut(
            [
              [forkOrigin.x, forkOrigin.y, forkOrigin.z],
              [subMid.x, subMid.y, subMid.z],
              [subTip.x, subTip.y, subTip.z]
            ],
            baseRad * lerp(0.16, 0.085, tStart),
            barkMat,
            6,
            5
          );
          remapTubeBarkUVs(subLimb.geometry, 6, 5, 0.52, 0.98);
          forestGroup.add(subLimb);
          subTips.push(subTip);
        }

        // Airy alpha-cutout multi-leaf sprig clusters distributed across primary & secondary forked twigs
        const sprigsHere = isBirch ? 13 : 17;
        for (let k = 0; k < sprigsHere; k++) {
          const chosenTip = subTips[k % subTips.length];
          const along = lerp(0.42, 1.12, rand());
          const anchor = origin.clone().lerp(chosenTip, clamp(along, 0, 1));
          const spreadR = (0.38 + rand() * 0.62) * (height / 8.5);
          const sAng = rand() * Math.PI * 2;
          const sy = (rand() - 0.35) * 0.58;
          const cx = anchor.x + Math.cos(sAng) * spreadR;
          const cz = anchor.z + Math.sin(sAng) * spreadR;
          if (isInsideGymKeepout(cx, cz, 0.55)) continue;

          tmpPos.set(cx, anchor.y + sy + (along > 1 ? (along - 1) * 0.6 : 0), cz);
          const sc = (0.60 + rand() * 0.52) * (height / 8.0);
          const euler = new THREE.Euler(
            (rand() - 0.5) * 0.65,
            rand() * Math.PI * 2,
            (rand() - 0.5) * 0.65,
            'YXZ'
          );
          tmpQuat2.setFromEuler(euler);
          tmpScale.set(sc * 1.05, sc * 0.92, sc * 1.05);

          const col = palette[Math.floor(rand() * palette.length)].clone();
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
      for (let a = 0; a < 10; a++) {
        const ang = (a / 10) * Math.PI * 2 + rand() * 0.5;
        const r = rand() * 0.85 * (height / 8.5);
        const cx = apexPt.x + Math.cos(ang) * r;
        const cz = apexPt.z + Math.sin(ang) * r;
        if (isInsideGymKeepout(cx, cz, 0.55)) continue;
        tmpPos.set(cx, apexPt.y + rand() * 0.85, cz);
        const sc = (0.65 + rand() * 0.45) * (height / 8.0);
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

  // B) 322 Alpha-Cutout Pinnate Forest Fern Fronds (38 woodland rosettes + 8 elevated waterfall rock-crevice rosettes!)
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
  // Elevated mossy rock-pocket fern rosettes sprouting directly from the sculpted waterfall cliff shelves!
  const elevatedCliffFerns: [number, number, number, number][] = [
    // [x, y, z, scaleMul]
    [14.55, 2.86, -13.55, 0.76],
    [18.55, 2.92, -13.45, 0.78],
    [13.85, 2.38, -12.05, 0.82],
    [19.15, 2.44, -11.95, 0.82],
    [14.45, 1.78, -11.15, 0.74],
    [18.52, 1.80, -11.10, 0.74],
    [13.88, 1.32, -9.55, 0.78],
    [18.92, 1.38, -9.45, 0.78]
  ];
  const frondsPerCluster = 7;
  const totalFerns = (fernCenters.length + elevatedCliffFerns.length) * frondsPerCluster;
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
  for (const [fx, fy, fz, scMul] of elevatedCliffFerns) {
    const baseRot = rFlora() * Math.PI * 2;
    for (let k = 0; k < frondsPerCluster; k++) {
      const ang = baseRot + (k / frondsPerCluster) * Math.PI * 2 + (rFlora() - 0.5) * 0.35;
      const sc = (0.76 + rFlora() * 0.48) * scMul;
      dummy.position.set(fx, fy, fz);
      dummy.rotation.set(-0.12 + rFlora() * 0.18, ang, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      fernsInst.setMatrixAt(fIdx, dummy.matrix);
      const gTint = 0.82 + rFlora() * 0.32;
      fernCol.setRGB(gTint * 0.84, gTint, gTint * 0.76);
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

  // E) 240 Fallen Autumn Maple & Birch Leaves Carpeting Mossy Ground & Flagstone Path Edges
  const FALLEN_LEAF_COUNT = 240;
  const curledLeafGeo = createCurledFallenLeafGeometry();
  const fallenLeafMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.62,
    metalness: 0.02,
    side: THREE.DoubleSide
  });
  const fallenLeavesInst = new THREE.InstancedMesh(curledLeafGeo, fallenLeafMat, FALLEN_LEAF_COUNT);
  fallenLeavesInst.receiveShadow = true;
  fallenLeavesInst.layers.set(LAYER_NO_REFLECT);

  const autumnLeafPalette = [
    new THREE.Color('#c94d24'),
    new THREE.Color('#de7c28'),
    new THREE.Color('#e8b23c'),
    new THREE.Color('#b53d1e'),
    new THREE.Color('#c89c42'),
    new THREE.Color('#8f9c3e')
  ];

  const rEco = seededRandom(9781);
  let flnIdx = 0;
  let flnTries = 0;
  while (flnIdx < FALLEN_LEAF_COUNT && flnTries < 2600) {
    flnTries++;
    let lx: number;
    let lz: number;
    if (rEco() < 0.76) {
      // Cluster naturally beneath one of the 12 birches & autumn maples (weighted toward maples)
      const pickMaple = rEco() < 0.64;
      const anchorSpec = pickMaple
        ? broadleafSpecs[7 + Math.floor(rEco() * 5)]
        : broadleafSpecs[Math.floor(rEco() * 7)];
      const ang = rEco() * Math.PI * 2;
      const dist = 0.35 + Math.pow(rEco(), 0.75) * 3.2;
      lx = anchorSpec.x + Math.cos(ang) * dist;
      lz = anchorSpec.z + Math.sin(ang) * dist;
    } else {
      // Scatter along irregular flagstone arrival & campfire path mossy borders
      const side = rEco() < 0.5 ? -1 : 1;
      if (rEco() < 0.72) {
        lx = -6.5 + side * (1.45 + rEco() * 1.15);
        lz = lerp(9.0, 16.5, rEco());
      } else {
        lx = lerp(-12.2, -8.2, rEco());
        lz = 12.4 + side * (0.52 + rEco() * 0.85);
      }
    }

    if (Math.abs(lx) > 20.6 || Math.abs(lz) > 16.7) continue;
    if (isInsideGymKeepout(lx, lz, 0.25)) continue;
    if (Math.hypot(lx - CAMPFIRE_X, lz - CAMPFIRE_Z) < 1.35) continue;

    const s = sampleTerrain(lx, lz);
    if (s.lakeDepth > 0.08 || s.y < REFLECTOR_Y + 0.05) continue;

    // Estimate local terrain slope so leaves rest flush on mossy ground
    const sx = sampleTerrain(lx + 0.12, lz).y - s.y;
    const sz = sampleTerrain(lx, lz + 0.12).y - s.y;
    dummy.position.set(lx, s.y + 0.014 + rEco() * 0.008, lz);
    dummy.rotation.set(
      clamp(-sz * 6.5, -0.45, 0.45) + (rEco() - 0.5) * 0.18,
      rEco() * Math.PI * 2,
      clamp(sx * 6.5, -0.45, 0.45) + (rEco() - 0.5) * 0.18
    );
    const lSc = 0.76 + rEco() * 0.68;
    dummy.scale.set(lSc, lSc, lSc);
    dummy.updateMatrix();
    fallenLeavesInst.setMatrixAt(flnIdx, dummy.matrix);
    fallenLeavesInst.setColorAt(
      flnIdx,
      autumnLeafPalette[Math.floor(rEco() * autumnLeafPalette.length)]
    );
    flnIdx++;
  }
  fallenLeavesInst.count = flnIdx;
  fallenLeavesInst.instanceMatrix.needsUpdate = true;
  if (fallenLeavesInst.instanceColor) fallenLeavesInst.instanceColor.needsUpdate = true;
  floraGroup.add(fallenLeavesInst);

  // F) 18 Gently Falling Autumn Leaves Drifting & Tumbling Downward Through the Breeze
  interface FallingAutumnLeafState {
    ox: number;
    oy: number;
    oz: number;
    groundY: number;
    fallSpeed: number;
    swayAmp: number;
    swayFreq: number;
    phase: number;
    spinSpeed: number;
    scale: number;
    life: number;
    age: number;
  }
  const FALLING_LEAF_COUNT = 18;
  const fallingLeavesInst = new THREE.InstancedMesh(curledLeafGeo, fallenLeafMat, FALLING_LEAF_COUNT);
  fallingLeavesInst.layers.set(LAYER_NO_REFLECT);
  const fallingLeaves: FallingAutumnLeafState[] = [];

  for (let i = 0; i < FALLING_LEAF_COUNT; i++) {
    // Spawn beneath the 5 autumn maples & graceful birches well clear of the gym cutout
    const treeSpec = i < 13 ? broadleafSpecs[7 + (i % 5)] : broadleafSpecs[i % 7];
    const ang = rEco() * Math.PI * 2;
    const rad = 0.45 + rEco() * 1.45;
    let ox = treeSpec.x + Math.cos(ang) * rad;
    let oz = treeSpec.z + Math.sin(ang) * rad;
    if (isInsideGymKeepout(ox, oz, 1.4)) {
      ox = treeSpec.x;
      oz = treeSpec.z;
    }
    const groundY = Math.max(sampleTerrain(ox, oz).y, WATER_SHEEN_Y + 0.03);
    const oy = groundY + treeSpec.height * (0.48 + rEco() * 0.34);
    const fallSpeed = 0.38 + rEco() * 0.24;
    const life = Math.max(2.5, (oy - groundY) / fallSpeed);

    fallingLeaves.push({
      ox,
      oy,
      oz,
      groundY,
      fallSpeed,
      swayAmp: 0.34 + rEco() * 0.38,
      swayFreq: 1.45 + rEco() * 0.95,
      phase: rEco() * Math.PI * 2,
      spinSpeed: (rEco() > 0.5 ? 1 : -1) * (0.85 + rEco() * 1.25),
      scale: 0.85 + rEco() * 0.55,
      life,
      age: rEco() * life
    });
    fallingLeavesInst.setColorAt(
      i,
      autumnLeafPalette[Math.floor(rEco() * autumnLeafPalette.length)]
    );
  }
  if (fallingLeavesInst.instanceColor) fallingLeavesInst.instanceColor.needsUpdate = true;
  floraGroup.add(fallingLeavesInst);

  // G) 48 Woodland Mushroom Clusters Nestled Beside Mossy Fallen Cedar Logs & Tree Root Buttresses
  const MUSHROOM_CLUSTER_COUNT = 48;
  const mushroomClusterGeo = createMushroomClusterGeometry();
  const mushroomMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.58,
    metalness: 0.02
  });
  const mushroomsInst = new THREE.InstancedMesh(
    mushroomClusterGeo,
    mushroomMat,
    MUSHROOM_CLUSTER_COUNT
  );
  mushroomsInst.receiveShadow = true;
  mushroomsInst.layers.set(LAYER_NO_REFLECT);

  const mushroomTints = [
    new THREE.Color('#ffffff'), // warm chestnut-ochre
    new THREE.Color('#ffe6a8'), // golden chanterelle
    new THREE.Color('#f2b89b'), // russet woodland bolete
    new THREE.Color('#e2d9c8')  // pale forest oyster/ivory
  ];

  let mshIdx = 0;
  // First 18 clusters nestled along the 3 mossy fallen cedar logs
  for (let li = 0; li < fallenLogSpecs.length; li++) {
    const [lx, lz, len, rad, rotY] = fallenLogSpecs[li];
    const cR = Math.cos(rotY);
    const sR = Math.sin(rotY);
    for (let k = 0; k < 6 && mshIdx < MUSHROOM_CLUSTER_COUNT; k++) {
      const along = (rEco() - 0.5) * len * 0.82;
      const side = (k % 2 === 0 ? 1 : -1) * (rad + 0.08 + rEco() * 0.18);
      const mx = lx + along * cR - side * sR;
      const mz = lz - along * sR - side * cR;
      if (isInsideGymKeepout(mx, mz, 0.25)) continue;
      const s = sampleTerrain(mx, mz);
      if (s.lakeDepth > 0.05) continue;

      dummy.position.set(mx, s.y - 0.008, mz);
      dummy.rotation.set((rEco() - 0.5) * 0.14, rEco() * Math.PI * 2, (rEco() - 0.5) * 0.14);
      const sc = 0.78 + rEco() * 0.65;
      dummy.scale.set(sc, sc * (0.88 + rEco() * 0.28), sc);
      dummy.updateMatrix();
      mushroomsInst.setMatrixAt(mshIdx, dummy.matrix);
      mushroomsInst.setColorAt(mshIdx, mushroomTints[mshIdx % mushroomTints.length]);
      mshIdx++;
    }
  }
  // Remaining 30 clusters tucked snugly between tree root buttresses across shaded woodland
  let mshTries = 0;
  while (mshIdx < MUSHROOM_CLUSTER_COUNT && mshTries < 500) {
    mshTries++;
    const usePine = rEco() < 0.62;
    let tx: number;
    let tz: number;
    let rootR: number;
    if (usePine) {
      const [px, pz, ph] = pineSpecs[Math.floor(rEco() * pineSpecs.length)];
      tx = px;
      tz = pz;
      rootR = clamp(ph * 0.028, 0.24, 0.48) + 0.12 + rEco() * 0.24;
    } else {
      const bs = broadleafSpecs[Math.floor(rEco() * broadleafSpecs.length)];
      tx = bs.x;
      tz = bs.z;
      rootR = 0.20 + rEco() * 0.26;
    }
    const ang = rEco() * Math.PI * 2;
    const mx = tx + Math.cos(ang) * rootR;
    const mz = tz + Math.sin(ang) * rootR;
    if (Math.abs(mx) > 20.6 || Math.abs(mz) > 16.7 || isInsideGymKeepout(mx, mz, 0.25)) continue;
    const s = sampleTerrain(mx, mz);
    if (s.lakeDepth > 0.05) continue;

    dummy.position.set(mx, s.y - 0.008, mz);
    dummy.rotation.set((rEco() - 0.5) * 0.15, rEco() * Math.PI * 2, (rEco() - 0.5) * 0.15);
    const sc = 0.75 + rEco() * 0.68;
    dummy.scale.set(sc, sc * (0.85 + rEco() * 0.30), sc);
    dummy.updateMatrix();
    mushroomsInst.setMatrixAt(mshIdx, dummy.matrix);
    mushroomsInst.setColorAt(
      mshIdx,
      mushroomTints[Math.floor(rEco() * mushroomTints.length)]
    );
    mshIdx++;
  }
  mushroomsInst.count = mshIdx;
  mushroomsInst.instanceMatrix.needsUpdate = true;
  if (mushroomsInst.instanceColor) mushroomsInst.instanceColor.needsUpdate = true;
  floraGroup.add(mushroomsInst);

  // H) 26 Hanging Cliffside Ivy / Trailing Fern Garlands Draping Down NE Waterfall Cliff Faces
  const CLIFF_GARLAND_COUNT = 26;
  const cliffGarlandGeo = createHangingCliffGarlandGeometry();
  const cliffGarlandsInst = new THREE.InstancedMesh(
    cliffGarlandGeo,
    cliffGarlandMat,
    CLIFF_GARLAND_COUNT
  );
  cliffGarlandsInst.castShadow = false;
  cliffGarlandsInst.receiveShadow = true;
  cliffGarlandsInst.layers.set(LAYER_NO_REFLECT);

  // Anchored along the wet basalt cliff ledges flanking Tier 1, Tier 2, and Tier 3
  const garlandAnchors: [number, number, number, number][] = [
    // [x, y, z, yawFacingOut]
    [14.25, 2.95, -13.10, 0.22],
    [14.85, 2.82, -13.18, 0.10],
    [15.42, 2.86, -13.12, 0.05],
    [17.65, 2.85, -13.10, -0.08],
    [18.28, 2.88, -13.05, -0.18],
    [18.95, 3.02, -12.95, -0.28],
    [13.75, 2.35, -12.35, 0.42],
    [19.25, 2.42, -12.25, -0.38],
    // Tier-2 mossy catch-ledge & cascade splitter boulder garlands
    [14.15, 1.62, -10.85, 0.35],
    [14.72, 1.54, -11.06, 0.14],
    [15.12, 1.52, -11.12, 0.05],
    [16.38, 1.72, -11.02, -0.04],
    [16.64, 1.70, -11.00, 0.08],
    [17.86, 1.52, -11.08, -0.10],
    [18.42, 1.56, -10.96, -0.22],
    [19.05, 1.68, -10.72, -0.36],
    [13.45, 1.85, -10.45, 0.55],
    [19.55, 1.90, -10.35, -0.52],
    // Tier-3 lower plunge cliff wall & mossy gorge boulders
    [13.85, 0.92, -9.05, 0.48],
    [14.38, 0.64, -9.42, 0.22],
    [14.92, 0.55, -9.54, 0.08],
    [17.88, 0.56, -9.50, -0.12],
    [18.45, 0.68, -9.32, -0.26],
    [18.95, 0.98, -8.92, -0.45],
    [19.45, 0.65, -7.45, -0.72],
    [13.25, 0.62, -8.85, 0.68]
  ];

  const garlandCol = new THREE.Color();
  garlandAnchors.forEach(([gx, gy, gz, gyaw], idx) => {
    dummy.position.set(gx, gy, gz);
    dummy.rotation.set(
      (rEco() - 0.5) * 0.12,
      gyaw + (rEco() - 0.5) * 0.18,
      (rEco() - 0.5) * 0.14
    );
    const gSc = 0.76 + rEco() * 0.48;
    dummy.scale.set(gSc, gSc * (0.85 + rEco() * 0.35), gSc);
    dummy.updateMatrix();
    cliffGarlandsInst.setMatrixAt(idx, dummy.matrix);
    const v = 0.72 + rEco() * 0.34;
    garlandCol.setRGB(v * 0.76, v, v * 0.68);
    cliffGarlandsInst.setColorAt(idx, garlandCol);
  });
  cliffGarlandsInst.instanceMatrix.needsUpdate = true;
  if (cliffGarlandsInst.instanceColor) cliffGarlandsInst.instanceColor.needsUpdate = true;
  floraGroup.add(cliffGarlandsInst);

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
      // Silvery moonbeams, mirror-crisp dark emerald-sapphire lake, razor moon-glints, vibrant fireflies & campfire
      (reflectorMat.uniforms.color.value as THREE.Color).set('#386675');
      reflectorMat.uniforms.uReflectGain.value = 1.08;
      reflectorMat.uniforms.uMinAlpha.value = 0.56;
      reflectorMat.uniforms.uMaxAlpha.value = 0.89;
      (reflectorMat.uniforms.uShallowColor.value as THREE.Color).set('#1e7d82');
      (reflectorMat.uniforms.uDeepColor.value as THREE.Color).set('#082636');
      (reflectorMat.uniforms.uSunDir.value as THREE.Vector3).set(0.42, 0.52, -0.74).normalize();
      (reflectorMat.uniforms.uGlintColor.value as THREE.Color).set('#d8eeff');
      reflectorMat.uniforms.uGlintIntensity.value = 1.68;

      windUniforms.uSunDir.value.set(0.42, 0.52, -0.74).normalize();
      windUniforms.uTranslucencyColor.value.set('#8abef8');
      windUniforms.uTranslucencyStrength.value = 0.56;

      waterSheenMat.color.set('#0c2e3c');
      waterSheenMat.opacity = 0.14;
      causticMatA.color.set('#80e8ff');
      causticMatA.opacity = 0.14;
      causticMatB.opacity = 0.10;

      for (const hm of [waterfallCoreHydroMat, waterfallVeilHydroMat, waterfallRivuletHydroMat]) {
        (hm.uniforms.uCoreColor.value as THREE.Color).set('#176275');
        (hm.uniforms.uDeepColor.value as THREE.Color).set('#093140');
        (hm.uniforms.uFoamColor.value as THREE.Color).set('#dff6ff');
        (hm.uniforms.uMoodTint.value as THREE.Color).set('#b8e2ff');
        hm.uniforms.uBrightness.value = 0.92;
      }
      (foamBoilMat.uniforms.uMoodTint.value as THREE.Color).set('#bce6ff');
      foamBoilMat.uniforms.uOpacity.value = 0.80;
      (shorelineFoamMat.uniforms.uFoamColor.value as THREE.Color).set('#cceeff');
      shorelineFoamMat.uniforms.uOpacity.value = 0.48;
      dropletMat.color.set('#cdeeff');
      dropletMat.opacity = 0.68;

      plungeFoamMat.color.set('#c4eeff');
      plungeFoamMat.opacity = 0.34;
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
      // Warm golden-amber sunset god rays, gilded water sparkles, glowing autumn maple backlighting & campfire
      (reflectorMat.uniforms.color.value as THREE.Color).set('#4c6b78');
      reflectorMat.uniforms.uReflectGain.value = 1.04;
      reflectorMat.uniforms.uMinAlpha.value = 0.52;
      reflectorMat.uniforms.uMaxAlpha.value = 0.87;
      (reflectorMat.uniforms.uShallowColor.value as THREE.Color).set('#2b8f8c');
      (reflectorMat.uniforms.uDeepColor.value as THREE.Color).set('#103546');
      (reflectorMat.uniforms.uSunDir.value as THREE.Vector3).set(-0.56, 0.34, -0.75).normalize();
      (reflectorMat.uniforms.uGlintColor.value as THREE.Color).set('#ffd088');
      reflectorMat.uniforms.uGlintIntensity.value = 2.15;

      windUniforms.uSunDir.value.set(-0.56, 0.34, -0.75).normalize();
      windUniforms.uTranslucencyColor.value.set('#ffb85c');
      windUniforms.uTranslucencyStrength.value = 1.08;

      waterSheenMat.color.set('#183f4d');
      waterSheenMat.opacity = 0.16;
      causticMatA.color.set('#ffd9a0');
      causticMatA.opacity = 0.16;
      causticMatB.opacity = 0.12;

      for (const hm of [waterfallCoreHydroMat, waterfallVeilHydroMat, waterfallRivuletHydroMat]) {
        (hm.uniforms.uCoreColor.value as THREE.Color).set('#247686');
        (hm.uniforms.uDeepColor.value as THREE.Color).set('#123d4d');
        (hm.uniforms.uFoamColor.value as THREE.Color).set('#fff4e8');
        (hm.uniforms.uMoodTint.value as THREE.Color).set('#ffe5c8');
        hm.uniforms.uBrightness.value = 1.02;
      }
      (foamBoilMat.uniforms.uMoodTint.value as THREE.Color).set('#ffe4c4');
      foamBoilMat.uniforms.uOpacity.value = 0.86;
      (shorelineFoamMat.uniforms.uFoamColor.value as THREE.Color).set('#ffebd2');
      shorelineFoamMat.uniforms.uOpacity.value = 0.56;
      dropletMat.color.set('#ffe8cc');
      dropletMat.opacity = 0.76;

      plungeFoamMat.color.set('#ffe8cf');
      plungeFoamMat.opacity = 0.40;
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
      // Crisp sunlit alpine morning — translucent turquoise-jade shallows, crystal sun-glints & bright waterfall!
      (reflectorMat.uniforms.color.value as THREE.Color).set('#568c9a');
      reflectorMat.uniforms.uReflectGain.value = 0.95;
      reflectorMat.uniforms.uMinAlpha.value = 0.42;
      reflectorMat.uniforms.uMaxAlpha.value = 0.80;
      (reflectorMat.uniforms.uShallowColor.value as THREE.Color).set('#34b8ab');
      (reflectorMat.uniforms.uDeepColor.value as THREE.Color).set('#0e495e');
      (reflectorMat.uniforms.uSunDir.value as THREE.Vector3).set(0.54, 0.62, -0.57).normalize();
      (reflectorMat.uniforms.uGlintColor.value as THREE.Color).set('#fff9e6');
      reflectorMat.uniforms.uGlintIntensity.value = 2.35;

      windUniforms.uSunDir.value.set(0.54, 0.62, -0.57).normalize();
      windUniforms.uTranslucencyColor.value.set('#fff0b8');
      windUniforms.uTranslucencyStrength.value = 1.15;

      waterSheenMat.color.set('#195d6b');
      waterSheenMat.opacity = 0.16;
      causticMatA.color.set('#c4fbff');
      causticMatA.opacity = 0.22;
      causticMatB.opacity = 0.16;

      for (const hm of [waterfallCoreHydroMat, waterfallVeilHydroMat, waterfallRivuletHydroMat]) {
        (hm.uniforms.uCoreColor.value as THREE.Color).set('#2494a6');
        (hm.uniforms.uDeepColor.value as THREE.Color).set('#0f4e61');
        (hm.uniforms.uFoamColor.value as THREE.Color).set('#ffffff');
        (hm.uniforms.uMoodTint.value as THREE.Color).set('#f6fdff');
        hm.uniforms.uBrightness.value = 1.12;
      }
      (foamBoilMat.uniforms.uMoodTint.value as THREE.Color).set('#ffffff');
      foamBoilMat.uniforms.uOpacity.value = 0.92;
      (shorelineFoamMat.uniforms.uFoamColor.value as THREE.Color).set('#f6fdff');
      shorelineFoamMat.uniforms.uOpacity.value = 0.64;
      dropletMat.color.set('#ffffff');
      dropletMat.opacity = 0.86;

      plungeFoamMat.color.set('#ffffff');
      plungeFoamMat.opacity = 0.48;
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
  const dropVelDir = new THREE.Vector3();
  const dropUpAxis = new THREE.Vector3(0, 1, 0);

  const update = (dt: number, elapsed: number) => {
    const safeDt = Math.min(dt, 0.05);

    // 1. Update shared GPU 2D traveling wind-gust time (animates all grass, reeds, ferns, garlands & tree boughs!)
    windUniforms.uTime.value = elapsed;

    // 2. Real-time planar water reflection v4.0 + shoreline foam + caustics
    reflectorMat.uniforms.uTime.value = elapsed;
    shorelineFoamMat.uniforms.uTime.value = elapsed;
    tex.waterRippleBump.offset.x = (tex.waterRippleBump.offset.x + safeDt * 0.032) % 1;
    tex.waterRippleBump.offset.y = (tex.waterRippleBump.offset.y + safeDt * 0.044) % 1;

    tex.causticMap.offset.x = (tex.causticMap.offset.x + safeDt * 0.036) % 1;
    tex.causticMap.offset.y = (tex.causticMap.offset.y + safeDt * 0.028) % 1;
    causticTex2.offset.x = (causticTex2.offset.x - safeDt * 0.029 + 1) % 1;
    causticTex2.offset.y = (causticTex2.offset.y + safeDt * 0.041) % 1;

    // 3. Multi-octave hydrodynamic GLSL waterfall curtains, 5 silver side rivulets & 3D churning plunge foam boils
    waterfallCoreHydroMat.uniforms.uTime.value = elapsed;
    waterfallVeilHydroMat.uniforms.uTime.value = elapsed;
    waterfallRivuletHydroMat.uniforms.uTime.value = elapsed;
    foamBoilMat.uniforms.uTime.value = elapsed;

    for (let i = 0; i < foamBoils.length; i++) {
      const b = foamBoils[i];
      const pulse = Math.sin(elapsed * b.speed + b.phase);
      const pulse2 = Math.cos(elapsed * (b.speed * 1.37) - b.phase);
      b.mesh.scale.set(1.0 + pulse * 0.055, 1.0 + pulse2 * 0.14, 1.0 - pulse * 0.045);
      b.mesh.rotation.y = elapsed * 0.24 * b.spinDir + b.phase * 0.2;
      b.mesh.position.y = b.baseY + pulse * 0.008;
    }

    // 3b. 96 Ballistic Water Spray Droplets leaping & arcing under true parabolic gravity (g = -9.81 m/s^2)
    for (let i = 0; i < DROPLET_COUNT; i++) {
      const d = sprayDroplets[i];
      d.age += safeDt;
      if (d.age >= d.life) d.age %= d.life;
      const t = d.age;
      const u = t / d.life;

      const px = d.ox + d.vx * t;
      const py = d.oy + d.vy * t - 0.5 * 9.81 * t * t;
      const pz = d.oz + d.vz * t;
      const curVy = d.vy - 9.81 * t;
      const speedMag = Math.hypot(d.vx, curVy, d.vz);

      dropVelDir.set(d.vx, curVy, d.vz);
      if (speedMag > 1e-4) dropVelDir.divideScalar(speedMag);
      else dropVelDir.set(0, 1, 0);

      animDummy.position.set(px, py, pz);
      animDummy.quaternion.setFromUnitVectors(dropUpAxis, dropVelDir);
      const env = smoothstep(0.0, 0.10, u) * (1.0 - smoothstep(0.84, 1.0, u));
      const sc = Math.max(0.001, d.scale * env);
      animDummy.scale.set(sc, sc * clamp(0.75 + speedMag * 0.22, 0.8, 1.8), sc);
      animDummy.updateMatrix();
      sprayDropletsInst.setMatrixAt(i, animDummy.matrix);
    }
    sprayDropletsInst.instanceMatrix.needsUpdate = true;

    // 4. Expanding shoreline, piling & waterfall plunge splash rings
    for (let i = 0; i < rippleRings.length; i++) {
      const r = rippleRings[i];
      const cyc = (elapsed * r.speed + r.phase) % 1;
      const radius = lerp(r.minR, r.maxR, cyc);
      r.mesh.scale.set(radius, 1, radius);
      const env = Math.sin(cyc * Math.PI) * (1 - cyc * 0.42);
      r.mat.opacity = env * (r.isSplash ? rippleBaseOpacity * 1.85 : rippleBaseOpacity);
    }

    // 4b. 16 Floating Alpine Water Lily Pads & 6 Delicate Lily Blossoms gently bobbing near cedar pier
    let blossomSlot = 0;
    for (let i = 0; i < lilyPads.length; i++) {
      const lp = lilyPads[i];
      const waveA = elapsed * 1.45 + lp.x * 0.85 + lp.z * 0.65 + lp.phase;
      const waveB = elapsed * 1.92 - lp.x * 0.60 + lp.z * 0.95;
      const bobY = WATER_SHEEN_Y + 0.009 + Math.sin(waveA) * 0.0055 + Math.cos(waveB) * 0.003;
      const tiltX = Math.cos(waveA) * 0.036;
      const tiltZ = Math.sin(waveB) * 0.036;
      const yaw = lp.baseRotY + Math.sin(elapsed * 0.35 + lp.phase) * 0.06;

      animDummy.position.set(lp.x, bobY, lp.z);
      animDummy.rotation.set(tiltX, yaw, tiltZ);
      animDummy.scale.setScalar(lp.radius * 1.38);
      animDummy.updateMatrix();
      lilyPadsInst.setMatrixAt(i, animDummy.matrix);

      if (lp.hasBlossom) {
        animDummy.position.set(lp.x, bobY + 0.004, lp.z);
        animDummy.rotation.set(tiltX * 1.1, yaw * 0.5 + lp.phase, tiltZ * 1.1);
        animDummy.scale.setScalar(0.84 + (lp.radius - 0.2) * 1.5);
        animDummy.updateMatrix();
        lilyBlossomsInst.setMatrixAt(blossomSlot++, animDummy.matrix);
      }
    }
    lilyPadsInst.instanceMatrix.needsUpdate = true;
    lilyBlossomsInst.instanceMatrix.needsUpdate = true;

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
      const endFade = smoothstep(0.0, 0.06, u) * (1 - smoothstep(0.92, 1.0, u));
      animDummy.scale.setScalar(Math.max(0.001, lf.scale * endFade));
      animDummy.updateMatrix();
      floatingLeavesInst.setMatrixAt(i, animDummy.matrix);
    }
    floatingLeavesInst.instanceMatrix.needsUpdate = true;

    // 6b. 18 Gently Falling Autumn Leaves drifting & tumbling downward through the forest breeze
    for (let i = 0; i < FALLING_LEAF_COUNT; i++) {
      const fl = fallingLeaves[i];
      fl.age += safeDt;
      if (fl.age >= fl.life) fl.age %= fl.life;
      const u = fl.age / fl.life;
      const t = fl.age;

      const localGust = sampleWindField(fl.ox, fl.oz, elapsed);
      const windTravel = (0.32 + localGust * 0.28) * t;
      const flutter = Math.sin(t * fl.swayFreq + fl.phase) * fl.swayAmp;
      const crossFlutter = Math.cos(t * fl.swayFreq * 0.74 - fl.phase) * fl.swayAmp * 0.65;

      let px = fl.ox + windTravel * 0.82 + flutter;
      let pz = fl.oz + windTravel * 0.57 + crossFlutter;
      if (isInsideGymKeepout(px, pz, 0.5)) {
        px = fl.ox;
        pz = fl.oz;
      }
      const py = lerp(fl.oy, fl.groundY + 0.02, u) + Math.abs(Math.sin(t * fl.swayFreq + fl.phase)) * 0.06;

      animDummy.position.set(px, py, pz);
      animDummy.rotation.set(
        Math.sin(t * fl.swayFreq * 1.3 + fl.phase) * 0.55,
        t * fl.spinSpeed + fl.phase,
        Math.cos(t * fl.swayFreq + fl.phase) * 0.62
      );
      const lifeFade = smoothstep(0.0, 0.10, u) * (1.0 - smoothstep(0.88, 1.0, u));
      animDummy.scale.setScalar(Math.max(0.001, fl.scale * lifeFade));
      animDummy.updateMatrix();
      fallingLeavesInst.setMatrixAt(i, animDummy.matrix);
    }
    fallingLeavesInst.instanceMatrix.needsUpdate = true;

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
    ...smokeWisps.map((s) => s.mesh),
    ...waterfallShaderMeshes,
    ...foamBoils.map((b) => b.mesh),
    shorelineFoamMesh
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
