import * as THREE from 'three';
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
// DETERMINISTIC HELPERS & GEOMETRY UTILITIES
// ============================================================================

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

/** Creates a box slab with continuous world-space planar UVs on its top face */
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

/** Horizontal beveled architectural slab centered at origin */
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

// ============================================================================
// PROCEDURAL METROPOLIS TEXTURE GENERATORS
// ============================================================================

/** High-resolution wet dark urban asphalt with organic glossy puddle masks */
function createWetAsphaltTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const [colC, colCtx] = makeCanvas(size, size);
  const [rghC, rghCtx] = makeCanvas(size, size);
  const [bmpC, bmpCtx] = makeCanvas(size, size);
  const rand = seededRandom(42071);

  // Base deep charcoal-indigo asphalt
  colCtx.fillStyle = '#181b22';
  colCtx.fillRect(0, 0, size, size);
  rghCtx.fillStyle = '#bababa'; // ~0.73 damp matte base roughness
  rghCtx.fillRect(0, 0, size, size);
  bmpCtx.fillStyle = '#808080';
  bmpCtx.fillRect(0, 0, size, size);

  // Subtle aggregate mineral speckle
  for (let i = 0; i < 42000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1 + rand() * 2.2;
    const v = 16 + Math.floor(rand() * 28);
    colCtx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    colCtx.fillRect(x, y, s, s);

    const bv = 95 + Math.floor(rand() * 68);
    bmpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bmpCtx.fillRect(x, y, s, s);
  }

  // Subtle weathered tire tracks & expansion micro-cracks
  for (let i = 0; i < 16; i++) {
    colCtx.strokeStyle = 'rgba(8, 10, 14, 0.32)';
    colCtx.lineWidth = 1 + rand() * 1.4;
    colCtx.beginPath();
    let cx = rand() * size;
    let cy = rand() * size;
    colCtx.moveTo(cx, cy);
    for (let s = 0; s < 10; s++) {
      cx += (rand() - 0.5) * 90;
      cy += (rand() - 0.5) * 90;
      colCtx.lineTo(cx, cy);
    }
    colCtx.stroke();
  }

  // Organic rain puddles (wrapped seamlessly across tile edges)
  const puddles: { x: number; y: number; rx: number; ry: number; rot: number; depth: number }[] = [];
  for (let i = 0; i < 24; i++) {
    puddles.push({
      x: rand() * size,
      y: rand() * size,
      rx: 55 + rand() * 135,
      ry: 35 + rand() * 95,
      rot: rand() * Math.PI,
      depth: 0.65 + rand() * 0.35
    });
  }

  for (const p of puddles) {
    // Tile across 3x3 wrap offsets so seams never clip puddles
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = p.x + ox;
        const py = p.y + oy;
        if (px + p.rx < -40 || px - p.rx > size + 40 || py + p.ry < -40 || py - p.ry > size + 40) {
          continue;
        }

        // Roughness puddle mask: glossy dark core (~0.08 roughness) feathering cleanly to damp (~0.72)
        rghCtx.save();
        rghCtx.translate(px, py);
        rghCtx.rotate(p.rot);
        rghCtx.scale(1, p.ry / p.rx);
        const rGrad = rghCtx.createRadialGradient(0, 0, p.rx * 0.14, 0, 0, p.rx);
        rGrad.addColorStop(0, `rgba(18, 18, 18, ${p.depth})`);
        rGrad.addColorStop(0.58, `rgba(38, 38, 38, ${p.depth * 0.85})`);
        rGrad.addColorStop(0.84, `rgba(110, 110, 110, ${p.depth * 0.4})`);
        rGrad.addColorStop(1, 'rgba(186, 186, 186, 0)');
        rghCtx.fillStyle = rGrad;
        rghCtx.beginPath();
        rghCtx.arc(0, 0, p.rx, 0, Math.PI * 2);
        rghCtx.fill();
        rghCtx.restore();

        // Darken wet pooled asphalt slightly & smooth bump inside water pool
        colCtx.save();
        colCtx.translate(px, py);
        colCtx.rotate(p.rot);
        colCtx.scale(1, p.ry / p.rx);
        const cGrad = colCtx.createRadialGradient(0, 0, 0, 0, 0, p.rx);
        cGrad.addColorStop(0, 'rgba(7, 9, 14, 0.52)');
        cGrad.addColorStop(0.7, 'rgba(10, 13, 20, 0.28)');
        cGrad.addColorStop(1, 'rgba(10, 13, 20, 0)');
        colCtx.fillStyle = cGrad;
        colCtx.beginPath();
        colCtx.arc(0, 0, p.rx, 0, Math.PI * 2);
        colCtx.fill();
        colCtx.restore();

        bmpCtx.save();
        bmpCtx.translate(px, py);
        bmpCtx.rotate(p.rot);
        bmpCtx.scale(1, p.ry / p.rx);
        const bGrad = bmpCtx.createRadialGradient(0, 0, 0, 0, 0, p.rx);
        bGrad.addColorStop(0, 'rgba(128, 128, 128, 0.85)');
        bGrad.addColorStop(0.75, 'rgba(128, 128, 128, 0.4)');
        bGrad.addColorStop(1, 'rgba(128, 128, 128, 0)');
        bmpCtx.fillStyle = bGrad;
        bmpCtx.beginPath();
        bmpCtx.arc(0, 0, p.rx, 0, Math.PI * 2);
        bmpCtx.fill();
        bmpCtx.restore();
      }
    }
  }

  const wrap = (c: HTMLCanvasElement, srgb: boolean) => {
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: wrap(colC, true),
    roughnessMap: wrap(rghC, false),
    bumpMap: wrap(bmpC, false)
  };
}

/** Architectural damp granite sidewalk paving tiles */
function createGraniteSidewalkTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(512, 512);
  const [rc, rctx] = makeCanvas(512, 512);
  const rand = seededRandom(5102);

  ctx.fillStyle = '#3c404b';
  ctx.fillRect(0, 0, 512, 512);
  rctx.fillStyle = '#a8a8a8';
  rctx.fillRect(0, 0, 512, 512);

  // Subtle tile-to-tile tonal variation (4x4 architectural pavers)
  const step = 128;
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const d = (rand() - 0.5) * 14;
      const r = Math.round(58 + d);
      const g = Math.round(62 + d);
      const b = Math.round(72 + d * 1.1);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(gx * step + 2, gy * step + 2, step - 4, step - 4);

      const rv = Math.round(140 + (rand() - 0.5) * 48);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(gx * step + 2, gy * step + 2, step - 4, step - 4);
    }
  }

  // Fine granite salt-and-pepper grain
  for (let i = 0; i < 12000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 32 + Math.floor(rand() * 56);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},0.28)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle damp rain sheen spots on granite
  for (let i = 0; i < 12; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const rad = 28 + rand() * 64;
    const gr = rctx.createRadialGradient(x, y, 4, x, y, rad);
    gr.addColorStop(0, 'rgba(42,42,42,0.75)');
    gr.addColorStop(1, 'rgba(160,160,160,0)');
    rctx.fillStyle = gr;
    rctx.beginPath();
    rctx.arc(x, y, rad, 0, Math.PI * 2);
    rctx.fill();
  }

  // Crisp recessed mortar joints
  ctx.strokeStyle = 'rgba(14, 16, 22, 0.78)';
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

/** Crisp yellow tactile paving strips (盲道) — striped directional or dotted blister warning */
function createTactileTexture(mode: 'bars' | 'dots'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#cfa028';
  ctx.fillRect(0, 0, 256, 256);

  // Recessed tile border
  ctx.strokeStyle = '#7e5c10';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 250);

  if (mode === 'bars') {
    for (let i = 0; i < 4; i++) {
      const y = 26 + i * 60;
      ctx.fillStyle = '#996f12';
      ctx.fillRect(16, y + 6, 224, 24);
      ctx.fillStyle = '#f5cb4c';
      ctx.fillRect(16, y, 224, 22);
      ctx.fillStyle = '#ffe586';
      ctx.fillRect(20, y + 2, 216, 6);
    }
  } else {
    for (let gx = 0; gx < 5; gx++) {
      for (let gy = 0; gy < 5; gy++) {
        const cx = 32 + gx * 48;
        const cy = 32 + gy * 48;
        ctx.fillStyle = '#8b6511';
        ctx.beginPath();
        ctx.arc(cx + 2, cy + 3, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f4ca4c';
        ctx.beginPath();
        ctx.arc(cx, cy, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe896';
        ctx.beginPath();
        ctx.arc(cx - 3, cy - 3, 5, 0, Math.PI * 2);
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

/** Cast-iron circular urban manhole cover texture */
function createManholeTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#24272f';
  ctx.fillRect(0, 0, 256, 256);

  // Concentric iron rings
  const rings = [122, 108, 76, 42];
  rings.forEach((r, idx) => {
    ctx.strokeStyle = idx % 2 === 0 ? '#3f4452' : '#15171d';
    ctx.lineWidth = idx === 0 ? 10 : 5;
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Radial anti-slip cast ribs
  ctx.strokeStyle = '#393e4a';
  ctx.lineWidth = 4;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 44, 128 + Math.sin(a) * 44);
    ctx.lineTo(128 + Math.cos(a) * 105, 128 + Math.sin(a) * 105);
    ctx.stroke();
  }

  // Center utility badge
  ctx.fillStyle = '#2f333f';
  ctx.beginPath();
  ctx.arc(128, 128, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5f6678';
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

/** Painted VIP P 01 asphalt bay stencil texture */
function createVipBayTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.clearRect(0, 0, 512, 256);

  // Subtle translucent dark asphalt tint inside bay
  ctx.fillStyle = 'rgba(12, 16, 26, 0.25)';
  ctx.fillRect(10, 10, 492, 236);

  // Crisp champagne-white perimeter corner brackets
  ctx.strokeStyle = 'rgba(238, 224, 194, 0.88)';
  ctx.lineWidth = 10;
  const corner = 56;
  // Top-left
  ctx.beginPath();
  ctx.moveTo(14, 14 + corner);
  ctx.lineTo(14, 14);
  ctx.lineTo(14 + corner, 14);
  // Top-right
  ctx.moveTo(498 - corner, 14);
  ctx.lineTo(498, 14);
  ctx.lineTo(498, 14 + corner);
  // Bottom-left
  ctx.moveTo(14, 242 - corner);
  ctx.lineTo(14, 242);
  ctx.lineTo(14 + corner, 242);
  // Bottom-right
  ctx.moveTo(498 - corner, 242);
  ctx.lineTo(498, 242);
  ctx.lineTo(498, 242 - corner);
  ctx.stroke();

  // Dashed inner guide lines
  ctx.strokeStyle = 'rgba(226, 194, 134, 0.45)';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 14]);
  ctx.strokeRect(26, 26, 460, 204);
  ctx.setLineDash([]);

  // Crisp stencil typography ("VIP P 01") near east front of bay so visible beside coupe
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

/** Painted lane turn arrow texture */
function createRoadArrowTexture(type: 'straight' | 'straight-right'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 512);
  ctx.clearRect(0, 0, 256, 512);
  ctx.fillStyle = 'rgba(232, 238, 246, 0.84)';

  // Main vertical shaft (points toward -Y on canvas)
  ctx.fillRect(108, 150, 40, 320);

  // Straight arrowhead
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

/** High-resolution procedural glowing skyscraper curtain-wall window grid */
function createTowerWindowTextures(
  seed: number,
  cols: number,
  rows: number,
  warmBias: number
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const w = 512;
  const h = 1024;
  const [mc, mctx] = makeCanvas(w, h);
  const [ec, ectx] = makeCanvas(w, h);
  const rand = seededRandom(seed);

  // Deep obsidian curtain-wall frame
  mctx.fillStyle = '#0e1118';
  mctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const cellW = w / cols;
  const cellH = h / rows;

  for (let r = 0; r < rows; r++) {
    const isPenthouse = r < 2;
    const floorLitProb = isPenthouse ? 0.88 : 0.34 + rand() * 0.34;
    const floorWarm = isPenthouse ? 0.96 : rand() < warmBias ? 0.85 : 0.18;

    for (let c = 0; c < cols; c++) {
      const x = c * cellW + 4;
      const y = r * cellH + 7;
      const pw = cellW - 8;
      const ph = cellH - 15;

      const lit = rand() < floorLitProb;

      if (lit) {
        const isWarm = rand() < floorWarm;
        const bright = isPenthouse ? 0.92 : 0.52 + rand() * 0.45;
        const topCol = isPenthouse
          ? `rgba(255, 224, 162, ${bright})`
          : isWarm
            ? `rgba(255, 212, 148, ${bright})`
            : `rgba(176, 218, 255, ${bright * 0.9})`;
        const botCol = isPenthouse
          ? `rgba(225, 165, 92, ${bright * 0.72})`
          : isWarm
            ? `rgba(180, 128, 76, ${bright * 0.55})`
            : `rgba(92, 138, 194, ${bright * 0.5})`;

        const drawRoom = (ctx: CanvasRenderingContext2D, dim: number) => {
          const grad = ctx.createLinearGradient(x, y, x, y + ph);
          grad.addColorStop(0, topCol);
          grad.addColorStop(1, botCol);
          ctx.fillStyle = grad;
          ctx.fillRect(x, y, pw, ph);

          // Interior architectural ceiling linear light strip
          ctx.fillStyle = isWarm ? 'rgba(255,244,218,0.85)' : 'rgba(225,244,255,0.8)';
          ctx.fillRect(x + pw * 0.15, y + 3, pw * 0.7, Math.max(2, ph * 0.08));

          // Optional upper venetian blinds / shade
          if (!isPenthouse && rand() < 0.35) {
            const blindH = ph * (0.2 + rand() * 0.25);
            ctx.fillStyle = `rgba(18, 22, 32, ${0.58 * dim})`;
            ctx.fillRect(x, y, pw, blindH);
          }

          // Subtle interior furniture/column silhouette at bottom
          if (rand() < 0.55) {
            const silW = pw * (0.25 + rand() * 0.35);
            const silH = ph * (0.2 + rand() * 0.24);
            const silX = x + rand() * (pw - silW);
            ctx.fillStyle = `rgba(16, 18, 26, ${0.52 * dim})`;
            ctx.fillRect(silX, y + ph - silH, silW, silH);
          }
        };

        drawRoom(mctx, 1.0);
        drawRoom(ectx, 0.92);
      } else {
        // Dark reflective night glass with subtle architectural reflection
        const grad = mctx.createLinearGradient(x, y, x + pw, y + ph);
        grad.addColorStop(0, '#1c2638');
        grad.addColorStop(0.5, '#121824');
        grad.addColorStop(1, '#192232');
        mctx.fillStyle = grad;
        mctx.fillRect(x, y, pw, ph);

        // Subtle diagonal specular reflection band
        mctx.fillStyle = 'rgba(130, 168, 215, 0.07)';
        mctx.beginPath();
        mctx.moveTo(x, y + ph * 0.35);
        mctx.lineTo(x + pw * 0.65, y);
        mctx.lineTo(x + pw, y);
        mctx.lineTo(x, y + ph * 0.72);
        mctx.closePath();
        mctx.fill();
      }

      // Slim vertical secondary sub-mullion
      mctx.fillStyle = '#0d1017';
      mctx.fillRect(x + pw * 0.5 - 1, y, 2, ph);
      ectx.fillStyle = '#000000';
      ectx.fillRect(x + pw * 0.5 - 1, y, 2, ph);
    }

    // Horizontal concrete slab spandrel band between floors
    mctx.fillStyle = '#171b24';
    mctx.fillRect(0, r * cellH, w, 6);
  }

  const map = new THREE.CanvasTexture(mc);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 8;

  return { map, emissiveMap };
}

/** Cozy Tokyo/Shanghai ground-floor backlit storefront window interior texture */
function createStorefrontInteriorTexture(variant: 'cafe' | 'gallery'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 320);

  if (variant === 'cafe') {
    // Warm amber roasted-coffee shop interior
    const bg = ctx.createLinearGradient(0, 0, 0, 320);
    bg.addColorStop(0, '#3e2616');
    bg.addColorStop(0.55, '#684122');
    bg.addColorStop(1, '#26170e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 320);

    // Glowing pendant Edison bulbs hanging from ceiling
    for (const px of [95, 205, 315, 420]) {
      ctx.strokeStyle = '#1a120b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, 78);
      ctx.stroke();

      const halo = ctx.createRadialGradient(px, 84, 4, px, 84, 58);
      halo.addColorStop(0, 'rgba(255, 240, 192, 1)');
      halo.addColorStop(0.35, 'rgba(255, 196, 110, 0.72)');
      halo.addColorStop(1, 'rgba(255, 165, 75, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(px, 84, 58, 0, Math.PI * 2);
      ctx.fill();
    }

    // Back illuminated menu board & coffee shelves
    ctx.fillStyle = '#181412';
    ctx.fillRect(156, 98, 200, 74);
    ctx.strokeStyle = '#dfb579';
    ctx.lineWidth = 3;
    ctx.strokeRect(160, 102, 192, 66);
    ctx.fillStyle = '#ffe9c6';
    ctx.font = '700 20px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('POUR OVER · ESPRESSO', 256, 128);
    ctx.fillStyle = '#d9ac6e';
    ctx.font = '600 14px "Segoe UI", sans-serif';
    ctx.fillText('SINGLE ORIGIN ROASTERY', 256, 152);

    // Warm backlit wooden bottle/mug shelves on flanks
    for (const sx of [26, 382]) {
      ctx.fillStyle = '#2d1c11';
      ctx.fillRect(sx, 105, 104, 110);
      for (let sy = 128; sy <= 198; sy += 34) {
        ctx.fillStyle = '#f8c882';
        ctx.fillRect(sx + 6, sy, 92, 4);
        for (let b = 0; b < 5; b++) {
          ctx.fillStyle = b % 2 === 0 ? '#a86b3a' : '#d8b47c';
          ctx.fillRect(sx + 10 + b * 17, sy - 18, 11, 18);
        }
      }
    }

    // Smoked walnut espresso bar counter + stainless espresso machine silhouette
    ctx.fillStyle = '#2c1c13';
    ctx.fillRect(0, 224, 512, 96);
    ctx.fillStyle = '#e5be84';
    ctx.fillRect(0, 224, 512, 5);
    ctx.fillStyle = '#9aa3b2';
    ctx.fillRect(218, 186, 76, 38);
    ctx.fillStyle = '#ffcf88';
    ctx.fillRect(228, 194, 56, 8);
  } else {
    // NOIR GALLERY · 24H minimalist museum spotlight interior
    const bg = ctx.createLinearGradient(0, 0, 0, 320);
    bg.addColorStop(0, '#191d28');
    bg.addColorStop(0.5, '#2b303f');
    bg.addColorStop(1, '#141720');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 320);

    // 3 Museum track light cones washing gallery canvases
    for (const gx of [108, 256, 404]) {
      const cone = ctx.createRadialGradient(gx, 42, 6, gx, 165, 130);
      cone.addColorStop(0, 'rgba(255, 244, 222, 0.92)');
      cone.addColorStop(0.45, 'rgba(235, 224, 204, 0.42)');
      cone.addColorStop(1, 'rgba(220, 225, 240, 0)');
      ctx.fillStyle = cone;
      ctx.fillRect(gx - 85, 20, 170, 250);

      // Framed minimalist art piece
      ctx.fillStyle = '#11131a';
      ctx.fillRect(gx - 48, 86, 96, 122);
      ctx.fillStyle = '#e8e2d6';
      ctx.fillRect(gx - 40, 94, 80, 106);

      // Abstract architectural geometry inside frame
      ctx.fillStyle = gx === 256 ? '#c89e64' : '#1f2533';
      ctx.beginPath();
      ctx.arc(gx, 146, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#14171f';
      ctx.lineWidth = 3;
      ctx.strokeRect(gx - 28, 114, 56, 64);
    }

    // Gallery floor plinths
    ctx.fillStyle = '#1c202a';
    ctx.fillRect(0, 248, 512, 72);
    ctx.fillStyle = '#d4b27c';
    ctx.fillRect(0, 248, 512, 3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Vertical glowing street blade sign texture */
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

  // Top glowing accent bar
  ctx.fillStyle = opts.accent;
  ctx.fillRect(24, 24, 144, 14);

  ctx.fillStyle = opts.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const startY = 84;
  const endY = opts.sub ? 420 : 464;
  const stepY = lines.length > 1 ? (endY - startY) / (lines.length - 1) : 0;
  ctx.font = `800 ${lines.length > 6 ? 34 : 42}px "Segoe UI", "PingFang SC", sans-serif`;

  lines.forEach((ch, idx) => {
    ctx.fillText(ch, 96, startY + idx * stepY);
  });

  if (opts.sub) {
    ctx.fillStyle = opts.accent;
    ctx.font = '700 20px "Segoe UI", sans-serif';
    ctx.fillText(opts.sub, 96, 466);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Backlit urban transit route map texture for bus shelter */
function createTransitMapTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 320);
  ctx.fillStyle = '#0c111b';
  ctx.fillRect(0, 0, 512, 320);

  // Header bar
  ctx.fillStyle = '#141d2e';
  ctx.fillRect(0, 0, 512, 56);
  ctx.fillStyle = '#e7c48a';
  ctx.fillRect(0, 54, 512, 3);
  ctx.fillStyle = '#f2f6fc';
  ctx.font = '700 22px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('METRO · BUS TRANSIT NETWORK', 22, 35);

  // Subtle city grid
  ctx.strokeStyle = 'rgba(130, 165, 215, 0.12)';
  ctx.lineWidth = 1;
  for (let x = 24; x < 512; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 60);
    ctx.lineTo(x, 304);
    ctx.stroke();
  }
  for (let y = 72; y < 312; y += 36) {
    ctx.beginPath();
    ctx.moveTo(16, y);
    ctx.lineTo(496, y);
    ctx.stroke();
  }

  // Stylized colored metro/bus lines
  const drawRoute = (pts: [number, number][], color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();

    for (const [x, y] of pts) {
      ctx.fillStyle = '#0c111b';
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  };

  drawRoute([[42, 118], [148, 118], [248, 184], [376, 184], [472, 128]], '#2be5cc');
  drawRoute([[76, 268], [176, 218], [248, 184], [322, 114], [448, 92]], '#f2b866');
  drawRoute([[48, 198], [156, 264], [336, 264], [462, 224]], '#6ab4ff');

  // "YOU ARE HERE · AURA PLAZA" pulsing marker
  ctx.fillStyle = '#ff425c';
  ctx.beginPath();
  ctx.arc(248, 184, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff5e0';
  ctx.font = '700 15px "Segoe UI", sans-serif';
  ctx.fillText('● AURA CLUB PLAZA (LINE 4)', 22, 298);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Vertical backlit bus-shelter poster ("AURA CLUB · TRAIN BEYOND") */
function createBusPosterTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(320, 512);
  const bg = ctx.createLinearGradient(0, 0, 320, 512);
  bg.addColorStop(0, '#0a0e18');
  bg.addColorStop(0.55, '#141d30');
  bg.addColorStop(1, '#1d1814');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 320, 512);

  // Diagonal architectural light beam graphics
  ctx.strokeStyle = 'rgba(232, 194, 132, 0.78)';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, 288, 480);

  const glow = ctx.createRadialGradient(160, 215, 10, 160, 215, 128);
  glow.addColorStop(0, 'rgba(245, 200, 128, 0.55)');
  glow.addColorStop(0.55, 'rgba(84, 176, 255, 0.25)');
  glow.addColorStop(1, 'rgba(10, 14, 24, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(160, 215, 128, 0, Math.PI * 2);
  ctx.fill();

  // Concentric geometric emblem
  ctx.strokeStyle = '#e8c488';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(160, 215, 68, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#79c2ff';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(160, 215, 86, -0.6, 2.4);
  ctx.stroke();

  ctx.fillStyle = '#fcf4e4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 38px "Segoe UI", sans-serif';
  ctx.fillText('AURA', 160, 206);
  ctx.fillStyle = '#e8c488';
  ctx.font = '700 18px "Segoe UI", sans-serif';
  ctx.fillText('C L U B', 160, 238);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 30px "Segoe UI", sans-serif';
  ctx.fillText('TRAIN BEYOND', 160, 360);

  ctx.fillStyle = '#9ec6f2';
  ctx.font = '600 15px "Segoe UI", sans-serif';
  ctx.fillText('24H PERFORMANCE ATELIER', 160, 398);

  ctx.fillStyle = '#e8c488';
  ctx.fillRect(92, 434, 136, 4);
  ctx.font = '700 13px "Segoe UI", sans-serif';
  ctx.fillText('CORNER OF LINE 4 · OPEN 24/7', 160, 462);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Illuminated urban beverage vending machine showcase texture */
function createVendingShowcaseTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 384);
  ctx.fillStyle = '#eef5ff';
  ctx.fillRect(0, 0, 256, 384);

  const rowColors = [
    ['#20b4f2', '#1788d6', '#33c9a2', '#f2b838', '#e6495c', '#5878f0'],
    ['#3ad084', '#26a96c', '#f28b38', '#e85d38', '#e8c264', '#40a8f2'],
    ['#f5c542', '#e09822', '#7058d8', '#3c8ce0', '#d64564', '#2ab89c'],
    ['#d8e8f8', '#98ccf4', '#f0a8b8', '#f5d87c', '#74d6a8', '#8ca4f4']
  ];

  for (let row = 0; row < 4; row++) {
    const sy = 16 + row * 90;
    // Backlit cool shelf interior
    const shelfGrad = ctx.createLinearGradient(0, sy, 0, sy + 76);
    shelfGrad.addColorStop(0, '#ffffff');
    shelfGrad.addColorStop(1, '#ccd9ea');
    ctx.fillStyle = shelfGrad;
    ctx.fillRect(10, sy, 236, 74);

    // Chilled beverage cans & bottles
    for (let col = 0; col < 6; col++) {
      const bx = 18 + col * 38;
      const colHex = rowColors[row][col];
      const isBottle = row === 3 || (row === 1 && col % 2 === 0);
      if (isBottle) {
        ctx.fillStyle = colHex;
        ctx.fillRect(bx + 4, sy + 18, 22, 46);
        ctx.fillRect(bx + 10, sy + 8, 10, 12);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx + 6, sy + 32, 18, 14);
      } else {
        ctx.fillStyle = colHex;
        ctx.fillRect(bx + 3, sy + 24, 24, 40);
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fillRect(bx + 6, sy + 28, 6, 32);
      }
      // Illuminated selection button strip
      ctx.fillStyle = '#1b2230';
      ctx.fillRect(bx + 2, sy + 66, 26, 8);
      ctx.fillStyle = col % 2 === 0 ? '#50f0b4' : '#ffcf66';
      ctx.fillRect(bx + 7, sy + 68, 16, 4);
    }

    // Metallic shelf rail
    ctx.fillStyle = '#384152';
    ctx.fillRect(8, sy + 74, 240, 8);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Metro header sign texture ("METRO · LINE 4") */
function createMetroSignTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = '#09141b';
  ctx.fillRect(0, 0, 512, 128);

  // Glowing teal-cyan border & left badge
  ctx.fillStyle = '#1be4cb';
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillRect(0, 120, 512, 8);

  ctx.fillStyle = '#1be4cb';
  ctx.beginPath();
  ctx.roundRect(22, 26, 76, 76, 12);
  ctx.fill();

  ctx.fillStyle = '#07141a';
  ctx.font = '900 50px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('M', 60, 66);

  ctx.fillStyle = '#f2fffd';
  ctx.font = '800 40px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('METRO · LINE 4', 118, 52);

  ctx.fillStyle = '#7bf5e6';
  ctx.font = '600 20px "Segoe UI", "PingFang SC", sans-serif';
  ctx.fillText('AURA PLAZA STATION · 地铁 4 号线', 118, 92);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ============================================================================
// ARCHITECTURAL & STREET PROP BUILDERS
// ============================================================================

interface MoodTarget {
  mat: THREE.MeshStandardMaterial;
  midnight: number;
  dusk: number;
  morning: number;
  midnightColor?: number;
  duskColor?: number;
  morningColor?: number;
}

/** Builds a detailed aerodynamic Luxury GT Sports Coupe (facing +X, wheel contact y = 0) */
function createLuxuryGTCoupe(materials: MaterialLibrary): THREE.Group {
  const car = new THREE.Group();
  car.name = 'ParkedLuxuryGTCoupe';

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: '#151820',
    roughness: 0.28,
    metalness: 0.68,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: '#111319',
    roughness: 0.44,
    metalness: 0.35
  });

  // 1. Aerodynamic extruded main coupe body silhouette (X: length [-2.22..+2.22], Y: height [0.22..1.24])
  const profile = new THREE.Shape();
  profile.moveTo(-2.18, 0.32);
  profile.lineTo(-2.22, 0.68);
  profile.quadraticCurveTo(-2.18, 0.86, -1.85, 0.9); // Rear deck & ducktail lip
  profile.lineTo(-1.26, 0.94);
  profile.quadraticCurveTo(-0.72, 1.24, -0.15, 1.25); // Fastback roofline
  profile.lineTo(0.28, 1.23);
  profile.quadraticCurveTo(0.72, 1.04, 1.02, 0.86); // Raked windshield
  profile.lineTo(1.78, 0.78); // Long low hood
  profile.quadraticCurveTo(2.16, 0.7, 2.22, 0.46); // Sculpted nose
  profile.lineTo(2.16, 0.26);
  profile.lineTo(-2.08, 0.26);
  profile.closePath();

  const mainBodyGeo = new THREE.ExtrudeGeometry(profile, {
    depth: 1.56,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.08,
    bevelSegments: 4,
    curveSegments: 14
  });
  mainBodyGeo.translate(0, 0, -0.78);
  const mainBody = new THREE.Mesh(mainBodyGeo, bodyMat);
  car.add(mainBody);

  // 2. Sculpted muscular front & rear haunch fenders
  const haunchGeo = createBeveledBox(1.22, 0.44, 1.88, 0.12, 0.05);
  const rearHaunch = new THREE.Mesh(haunchGeo, bodyMat);
  rearHaunch.position.set(-1.32, 0.56, 0);
  car.add(rearHaunch);

  const frontHaunch = new THREE.Mesh(createBeveledBox(1.18, 0.38, 1.86, 0.11, 0.045), bodyMat);
  frontHaunch.position.set(1.36, 0.52, 0);
  car.add(frontHaunch);

  // 3. Carbon front splitter, sculpted side skirts, champagne sill spear & rear diffuser
  const splitter = makeHorizontalBevel(0.46, 0.045, 1.88, 0.06, 0.012, carbonMat);
  splitter.position.set(2.08, 0.23, 0);
  car.add(splitter);

  const splitterAccent = makeHorizontalBevel(0.1, 0.02, 1.76, 0.02, 0.004, materials.champagneBrass);
  splitterAccent.position.set(2.26, 0.235, 0);
  car.add(splitterAccent);

  const sideSkirtGeo = createBeveledBox(2.26, 0.08, 0.09, 0.016, 0.008);
  const sillTrimGeo = createBeveledBox(2.14, 0.022, 0.024, 0.004, 0.003);
  for (const sz of [-1, 1]) {
    const skirt = new THREE.Mesh(sideSkirtGeo, carbonMat);
    skirt.position.set(0.02, 0.24, sz * 0.91);
    car.add(skirt);

    const spear = new THREE.Mesh(sillTrimGeo, materials.champagneBrass);
    spear.position.set(0.02, 0.28, sz * 0.95);
    car.add(spear);

    // Side fender intake vent + champagne accent blade
    const vent = new THREE.Mesh(
      createBeveledBox(0.32, 0.14, 0.04, 0.015, 0.005),
      carbonMat
    );
    vent.position.set(0.68, 0.54, sz * 0.915);
    car.add(vent);
  }

  // Rear carbon diffuser with vertical aero fins + quad polished chrome exhaust pipes
  const diffuser = new THREE.Mesh(
    createBeveledBox(0.28, 0.18, 1.54, 0.03, 0.01),
    carbonMat
  );
  diffuser.position.set(-2.14, 0.28, 0);
  car.add(diffuser);

  const finGeo = createBeveledBox(0.22, 0.15, 0.022, 0.004, 0.003);
  for (const fz of [-0.42, -0.14, 0.14, 0.42]) {
    const fin = new THREE.Mesh(finGeo, carbonMat);
    fin.position.set(-2.22, 0.27, fz);
    car.add(fin);
  }

  const exhaustGeo = new THREE.CylinderGeometry(0.042, 0.046, 0.18, 16);
  exhaustGeo.rotateZ(Math.PI / 2);
  for (const ez of [-0.66, -0.54, 0.54, 0.66]) {
    const pipe = new THREE.Mesh(exhaustGeo, materials.chromePolished);
    pipe.position.set(-2.24, 0.27, ez);
    car.add(pipe);
  }

  // 4. Raked Smoked Glass Cabin Greenhouse & Side Mirrors
  const greenhouseProfile = new THREE.Shape();
  greenhouseProfile.moveTo(-1.18, 0.92);
  greenhouseProfile.quadraticCurveTo(-0.68, 1.21, -0.14, 1.23);
  greenhouseProfile.lineTo(0.26, 1.21);
  greenhouseProfile.quadraticCurveTo(0.68, 1.03, 0.94, 0.87);
  greenhouseProfile.lineTo(-1.18, 0.87);
  greenhouseProfile.closePath();

  const cabinGeo = new THREE.ExtrudeGeometry(greenhouseProfile, {
    depth: 1.32,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.03,
    bevelSegments: 3,
    curveSegments: 12
  });
  cabinGeo.translate(0, 0, -0.66);
  const cabin = new THREE.Mesh(cabinGeo, materials.smokedGlass);
  cabin.position.y = 0.03;
  car.add(cabin);

  // Dark inner cabin core so smoked glass has realistic interior depth
  const cabinCore = new THREE.Mesh(
    createBeveledBox(1.62, 0.34, 1.18, 0.08, 0.02),
    materials.matteBlackMetal
  );
  cabinCore.position.set(-0.12, 0.98, 0);
  car.add(cabinCore);

  // Champagne side window surround spears & wing mirrors
  for (const sz of [-1, 1]) {
    const mirrorStem = createTubeStrut(
      [
        [0.58, 0.86, sz * 0.78],
        [0.56, 0.92, sz * 0.94]
      ],
      0.018,
      materials.obsidianSteel,
      6,
      6
    );
    car.add(mirrorStem);

    const mirrorCap = new THREE.Mesh(
      createBeveledBox(0.16, 0.08, 0.14, 0.025, 0.012),
      bodyMat
    );
    mirrorCap.position.set(0.55, 0.93, sz * 0.99);
    car.add(mirrorCap);

    const mirrorTrim = new THREE.Mesh(
      createBeveledBox(0.12, 0.014, 0.11, 0.004, 0.002),
      materials.champagneBrass
    );
    mirrorTrim.position.set(0.55, 0.9, sz * 1.0);
    car.add(mirrorTrim);
  }

  // 5. Recessed Front Grille, Crisp LED DRL Headlights & Full-Width Crimson Rear Lightbar
  const grille = new THREE.Mesh(
    createBeveledBox(0.08, 0.22, 1.18, 0.03, 0.01),
    carbonMat
  );
  grille.position.set(2.22, 0.42, 0);
  car.add(grille);

  for (const sz of [-1, 1]) {
    // Sculpted angular headlight housing
    const hlHousing = new THREE.Mesh(
      createBeveledBox(0.24, 0.095, 0.34, 0.02, 0.008),
      materials.obsidianSteel
    );
    hlHousing.position.set(2.08, 0.64, sz * 0.64);
    hlHousing.rotation.y = sz * 0.24;
    car.add(hlHousing);

    // Bright LED DRL blade (materials.ledCool)
    const drl = new THREE.Mesh(
      createBeveledBox(0.16, 0.034, 0.3, 0.008, 0.004),
      materials.ledCool
    );
    drl.position.set(2.14, 0.65, sz * 0.65);
    drl.rotation.y = sz * 0.24;
    car.add(drl);
  }

  // Iconic glowing full-width crimson rear lightbar (materials.ledCrimson)
  const rearBarHousing = new THREE.Mesh(
    createBeveledBox(0.08, 0.088, 1.68, 0.016, 0.006),
    materials.obsidianSteel
  );
  rearBarHousing.position.set(-2.22, 0.74, 0);
  car.add(rearBarHousing);

  const rearLightbar = new THREE.Mesh(
    createBeveledBox(0.05, 0.036, 1.62, 0.008, 0.004),
    materials.ledCrimson
  );
  rearLightbar.position.set(-2.26, 0.74, 0);
  car.add(rearLightbar);

  // Subtle rear license plate
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.11, 0.42),
    materials.brushedTitanium
  );
  plate.position.set(-2.24, 0.5, 0);
  car.add(plate);

  // 6. 4 Multi-Spoke Alloy Wheels with Visible Red Brake Calipers
  const wheelCoords: [number, number][] = [
    [1.38, 0.88],
    [1.38, -0.88],
    [-1.34, 0.88],
    [-1.34, -0.88]
  ];
  const tireGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.25, 24);
  tireGeo.rotateX(Math.PI / 2);
  const rimRingGeo = new THREE.TorusGeometry(0.22, 0.026, 10, 24);
  const rotorGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.035, 20);
  rotorGeo.rotateX(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.14, 14);
  hubGeo.rotateX(Math.PI / 2);
  const spokeGeo = createBeveledBox(0.026, 0.4, 0.022, 0.004, 0.002);
  const caliperGeo = createBeveledBox(0.09, 0.15, 0.06, 0.015, 0.006);

  for (const [wx, wz] of wheelCoords) {
    const side = Math.sign(wz);
    const wg = new THREE.Group();
    wg.position.set(wx, 0.33, wz);

    // Dark wheel well liner
    const well = new THREE.Mesh(
      new THREE.CylinderGeometry(0.365, 0.365, 0.28, 20),
      carbonMat
    );
    well.rotation.x = Math.PI / 2;
    well.position.z = -side * 0.05;
    wg.add(well);

    const tire = new THREE.Mesh(tireGeo, materials.rubberGrip);
    wg.add(tire);

    const rim = new THREE.Mesh(rimRingGeo, materials.brushedTitanium);
    rim.position.z = side * 0.11;
    wg.add(rim);

    // 5 multi-spoke alloy blades
    for (let s = 0; s < 5; s++) {
      const sp = new THREE.Mesh(spokeGeo, materials.brushedTitanium);
      sp.rotation.z = (s / 5) * Math.PI;
      sp.position.z = side * 0.105;
      wg.add(sp);
    }

    const rotor = new THREE.Mesh(rotorGeo, materials.chromePolished);
    rotor.position.z = side * 0.04;
    wg.add(rotor);

    // Visible anodized crimson brake caliper!
    const caliper = new THREE.Mesh(caliperGeo, materials.anodizedRed);
    caliper.position.set(-0.11, 0.05, side * 0.075);
    wg.add(caliper);

    // Champagne center-lock nut
    const hub = new THREE.Mesh(hubGeo, materials.champagneBrass);
    hub.position.z = side * 0.06;
    wg.add(hub);

    car.add(wg);
  }

  enableShadows(car, true, true);
  return car;
}

/** Builds a gliding executive sedan or urban cab (facing +X, wheel contact y = 0) */
function createTrafficVehicle(
  variant: 'sedan' | 'cab',
  materials: MaterialLibrary
): {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  headlightGlowMat: THREE.MeshBasicMaterial;
  taillightGlowMat: THREE.MeshBasicMaterial;
  beaconMat?: THREE.MeshStandardMaterial;
} {
  const g = new THREE.Group();
  const wheels: THREE.Object3D[] = [];

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: variant === 'sedan' ? '#12151f' : '#232833',
    roughness: 0.24,
    metalness: 0.72,
    clearcoat: 0.88,
    clearcoatRoughness: 0.14
  });

  // Sculpted aerodynamic silhouette
  const profile = new THREE.Shape();
  profile.moveTo(-2.08, 0.3);
  profile.lineTo(-2.12, 0.72);
  profile.lineTo(-1.54, 0.88);
  profile.quadraticCurveTo(-1.05, 1.32, -0.58, 1.36);
  profile.lineTo(0.32, 1.35);
  profile.quadraticCurveTo(0.76, 1.06, 1.05, 0.88);
  profile.lineTo(1.88, 0.8);
  profile.quadraticCurveTo(2.12, 0.7, 2.14, 0.44);
  profile.lineTo(2.06, 0.28);
  profile.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(profile, {
    depth: 1.54,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.06,
    bevelSegments: 3,
    curveSegments: 10
  });
  bodyGeo.translate(0, 0, -0.77);
  const body = new THREE.Mesh(bodyGeo, paintMat);
  g.add(body);

  // Smoked greenhouse windows
  const cabin = new THREE.Mesh(
    createBeveledBox(1.86, 0.42, 1.48, 0.08, 0.025),
    materials.smokedGlass
  );
  cabin.position.set(-0.14, 1.12, 0);
  g.add(cabin);

  // Champagne beltline / cab livery stripe
  const trimColor = variant === 'cab' ? materials.champagneBrass : materials.brushedTitanium;
  for (const sz of [-1, 1]) {
    const belt = new THREE.Mesh(
      createBeveledBox(3.75, variant === 'cab' ? 0.065 : 0.026, 0.026, 0.004, 0.003),
      trimColor
    );
    belt.position.set(-0.02, 0.78, sz * 0.87);
    g.add(belt);
  }

  let beaconMat: THREE.MeshStandardMaterial | undefined;
  if (variant === 'cab') {
    const base = new THREE.Mesh(
      createBeveledBox(0.32, 0.05, 0.56, 0.015, 0.005),
      materials.obsidianSteel
    );
    base.position.set(0.05, 1.44, 0);
    g.add(base);

    beaconMat = new THREE.MeshStandardMaterial({
      color: '#ffe8b2',
      emissive: '#ffbe55',
      emissiveIntensity: 2.0,
      roughness: 0.2,
      toneMapped: false
    });
    const cap = new THREE.Mesh(
      createBeveledBox(0.24, 0.11, 0.46, 0.024, 0.008),
      beaconMat
    );
    cap.position.set(0.05, 1.51, 0);
    g.add(cap);
  }

  // Headlights & full-width crimson tailbar
  for (const sz of [-1, 1]) {
    const hl = new THREE.Mesh(
      createBeveledBox(0.08, 0.065, 0.34, 0.01, 0.004),
      materials.ledCool
    );
    hl.position.set(2.14, 0.62, sz * 0.58);
    g.add(hl);
  }

  const tail = new THREE.Mesh(
    createBeveledBox(0.06, 0.052, 1.52, 0.01, 0.004),
    materials.ledCrimson
  );
  tail.position.set(-2.14, 0.72, 0);
  g.add(tail);

  // Soft wet-asphalt headlight & taillight reflection pools (additive decals)
  const [glC, glCtx] = makeCanvas(128, 128);
  const grad = glCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  glCtx.fillStyle = grad;
  glCtx.fillRect(0, 0, 128, 128);
  const glowTex = new THREE.CanvasTexture(glC);

  const headlightGlowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: '#b8dcff',
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const hlPool = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.2), headlightGlowMat);
  hlPool.rotation.x = -Math.PI / 2;
  hlPool.position.set(3.55, 0.025, 0);
  g.add(hlPool);

  const taillightGlowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: '#ff2b45',
    transparent: true,
    opacity: 0.3,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const tlPool = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.0), taillightGlowMat);
  tlPool.rotation.x = -Math.PI / 2;
  tlPool.position.set(-2.85, 0.025, 0);
  g.add(tlPool);

  // 4 rotating wheels
  const tireGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 18);
  tireGeo.rotateX(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.235, 10);
  hubGeo.rotateX(Math.PI / 2);
  const wheelPts: [number, number][] = [
    [1.32, 0.82],
    [1.32, -0.82],
    [-1.32, 0.82],
    [-1.32, -0.82]
  ];
  for (const [wx, wz] of wheelPts) {
    const wg = new THREE.Group();
    wg.position.set(wx, 0.32, wz);
    wg.add(new THREE.Mesh(tireGeo, materials.rubberGrip));
    wg.add(new THREE.Mesh(hubGeo, materials.brushedTitanium));
    g.add(wg);
    wheels.push(wg);
  }

  enableShadows(g, true, false);
  return { group: g, wheels, headlightGlowMat, taillightGlowMat, beaconMat };
}

/** Builds a sculpted modern high-rise architectural glass & obsidian tower */
function createHighRiseTower(
  spec: {
    w: number;
    d: number;
    h: number;
    crownH: number;
    seed: number;
    cols: number;
    rows: number;
    warmBias: number;
    finColor: 'champagne' | 'ice';
    finCorners: [number, number][];
    hasMidNotch?: boolean;
  },
  materials: MaterialLibrary,
  moodTargets: MoodTarget[],
  beacons: THREE.MeshStandardMaterial[]
): THREE.Group {
  const g = new THREE.Group();
  const { w, d, h, crownH, seed, cols, rows, warmBias, finColor, finCorners } = spec;

  const { map: winMap, emissiveMap: winEmissive } = createTowerWindowTextures(
    seed,
    cols,
    rows,
    warmBias
  );

  const facadeMat = new THREE.MeshStandardMaterial({
    map: winMap,
    emissiveMap: winEmissive,
    emissive: new THREE.Color('#fff5e6'),
    emissiveIntensity: 1.25,
    roughness: 0.24,
    metalness: 0.45
  });
  moodTargets.push({
    mat: facadeMat,
    midnight: 1.28,
    dusk: 0.92,
    morning: 0.14
  });

  // 1. Recessed Ground Podium Base (y: 0 .. 3.4)
  const podium = new THREE.Mesh(
    createBeveledBox(w + 0.12, 3.4, d + 0.12, 0.06, 0.025),
    materials.obsidianSteel
  );
  podium.position.y = 1.7;
  g.add(podium);

  // Warm podium cornice reveal strip
  const cornice = makeHorizontalBevel(w + 0.34, 0.16, d + 0.34, 0.06, 0.015, materials.matteBlackMetal);
  cornice.position.y = 3.45;
  g.add(cornice);

  // 2. Main Sculpted Curtain-Wall Tower Shaft (y: 3.4 .. h)
  const shaftH = h - 3.4;
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(w - 0.14, shaftH, d - 0.14), facadeMat);
  shaft.position.y = 3.4 + shaftH / 2;
  g.add(shaft);

  // Heavy obsidian architectural corner structural piers (giving genuine depth around glass!)
  const pierW = 0.46;
  const pierGeo = createBeveledBox(pierW, shaftH + 0.3, pierW, 0.03, 0.015);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pier = new THREE.Mesh(pierGeo, materials.obsidianSteel);
      pier.position.set(sx * (w / 2 - pierW * 0.42), 3.4 + shaftH / 2, sz * (d / 2 - pierW * 0.42));
      g.add(pier);
    }
  }

  // Horizontal sculptural architectural spandrel fins every ~2.6m
  for (let fy = 6.0; fy < h - 0.6; fy += 2.6) {
    const band = makeHorizontalBevel(w + 0.12, 0.12, d + 0.12, 0.04, 0.01, materials.matteBlackMetal);
    band.position.y = fy;
    g.add(band);
  }

  // Optional recessed sky-terrace architectural notch with warm uplight
  if (spec.hasMidNotch) {
    const notchY = Math.min(h - 2.6, 8.8);
    const notchRim = makeHorizontalBevel(w + 0.24, 0.14, d + 0.24, 0.05, 0.012, materials.champagneBrass);
    notchRim.position.y = notchY;
    g.add(notchRim);
  }

  // 3. Vertical Architectural LED Accent Fins on Prominent Corners
  const ledFinMat = new THREE.MeshStandardMaterial({
    color: finColor === 'ice' ? '#d4eeff' : '#fff0d2',
    emissive: finColor === 'ice' ? '#58c0ff' : '#f2bd70',
    emissiveIntensity: 1.95,
    roughness: 0.2,
    toneMapped: false
  });
  moodTargets.push({
    mat: ledFinMat,
    midnight: 1.95,
    dusk: 1.35,
    morning: 0.18
  });

  const finHousingGeo = createBeveledBox(0.14, shaftH + crownH - 0.4, 0.14, 0.02, 0.008);
  const finGlowGeo = createBeveledBox(0.068, shaftH + crownH - 0.7, 0.068, 0.01, 0.004);
  for (const [cx, cz] of finCorners) {
    const housing = new THREE.Mesh(finHousingGeo, materials.obsidianSteel);
    housing.position.set(cx * (w / 2 + 0.02), 3.4 + (shaftH + crownH) / 2 - 0.2, cz * (d / 2 + 0.02));
    g.add(housing);

    const glow = new THREE.Mesh(finGlowGeo, ledFinMat);
    glow.position.set(cx * (w / 2 + 0.068), 3.4 + (shaftH + crownH) / 2 - 0.2, cz * (d / 2 + 0.068));
    g.add(glow);
  }

  // 4. Stepped Setback Penthouse Crown, Parapet Louver Screens & Rooftop HVAC Chillers
  const crownW = w * 0.76;
  const crownD = d * 0.74;
  const crownCore = new THREE.Mesh(new THREE.BoxGeometry(crownW, crownH, crownD), facadeMat);
  crownCore.position.y = h + crownH / 2;
  g.add(crownCore);

  // Rooftop perimeter architectural parapet wall
  const paraH = 0.58;
  const paraT = 0.22;
  for (const sz of [-1, 1]) {
    const p = new THREE.Mesh(
      createBeveledBox(w + 0.16, paraH, paraT, 0.02, 0.01),
      materials.obsidianSteel
    );
    p.position.set(0, h + paraH / 2, sz * (d / 2 - paraT / 2 + 0.04));
    g.add(p);
  }
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(
      createBeveledBox(paraT, paraH, d - paraT * 1.4, 0.02, 0.01),
      materials.obsidianSteel
    );
    p.position.set(sx * (w / 2 - paraT / 2 + 0.04), h + paraH / 2, 0);
    g.add(p);
  }

  // Crown illuminated cap rim
  const crownCap = makeHorizontalBevel(crownW + 0.26, 0.18, crownD + 0.26, 0.04, 0.015, materials.obsidianSteel);
  crownCap.position.y = h + crownH + 0.08;
  g.add(crownCap);

  const crownGlow = makeHorizontalBevel(crownW + 0.16, 0.055, crownD + 0.16, 0.03, 0.005, ledFinMat);
  crownGlow.position.y = h + crownH - 0.04;
  g.add(crownGlow);

  // Twin rooftop HVAC chiller units with cylindrical fan cowls
  const roofTopY = h + crownH + 0.17;
  for (const hx of [-crownW * 0.22, crownW * 0.22]) {
    const chiller = new THREE.Mesh(
      createBeveledBox(1.35, 0.72, 1.05, 0.03, 0.012),
      materials.matteBlackMetal
    );
    chiller.position.set(hx, roofTopY + 0.36, -0.15);
    g.add(chiller);

    const fan = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.34, 0.14, 16),
      materials.brushedTitanium
    );
    fan.position.set(hx, roofTopY + 0.76, -0.15);
    g.add(fan);
  }

  // Slim rooftop spire + gently pulsing red aviation warning beacon!
  const mastH = 1.45;
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.048, mastH, 10),
    materials.brushedTitanium
  );
  mast.position.set(crownW * 0.32, roofTopY + mastH / 2, crownD * 0.26);
  g.add(mast);

  const beaconMat = new THREE.MeshStandardMaterial({
    color: '#ff9ca6',
    emissive: '#ff1e38',
    emissiveIntensity: 2.6,
    roughness: 0.15,
    toneMapped: false
  });
  beacons.push(beaconMat);

  const beaconBulb = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 12), beaconMat);
  beaconBulb.position.set(crownW * 0.32, roofTopY + mastH + 0.06, crownD * 0.26);
  g.add(beaconBulb);

  enableShadows(g, true, true);
  return g;
}

/** Builds a modern cantilevered architectural streetlamp with warm diffuser & soft mist cone */
function createStreetlamp(
  materials: MaterialLibrary,
  lampHeadMat: THREE.MeshStandardMaterial,
  haloMat: THREE.MeshBasicMaterial
): THREE.Group {
  const g = new THREE.Group();

  // Heavy chamfered cast base
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.145, 0.32, 12),
    materials.obsidianSteel
  );
  base.position.y = 0.16;
  g.add(base);

  const brassCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.095, 0.03, 12),
    materials.champagneBrass
  );
  brassCollar.position.y = 0.335;
  g.add(brassCollar);

  // Tapered vertical mast (height 4.55m)
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.072, 4.25, 12),
    materials.matteBlackMetal
  );
  mast.position.y = 2.45;
  g.add(mast);

  // Swept cantilevered luminaire arm extending along +Z (local forward)
  const arm = createTubeStrut(
    [
      [0, 4.42, 0],
      [0, 4.72, 0.28],
      [0, 4.82, 0.85],
      [0, 4.8, 1.38]
    ],
    0.034,
    materials.obsidianSteel,
    16,
    10
  );
  g.add(arm);

  // Sleek slim aerodynamic LED luminaire head
  const head = makeHorizontalBevel(0.28, 0.075, 0.64, 0.05, 0.012, materials.obsidianSteel);
  head.position.set(0, 4.79, 1.42);
  g.add(head);

  // Glowing warm diffuser panel underneath luminaire
  const diffuser = new THREE.Mesh(
    createBeveledBox(0.21, 0.025, 0.48, 0.02, 0.004),
    lampHeadMat
  );
  diffuser.position.set(0, 4.745, 1.42);
  g.add(diffuser);

  // Soft atmospheric downward rain-mist light cone (AdditiveBlending, subtle)
  const coneGeo = new THREE.ConeGeometry(1.42, 4.65, 20, 1, true);
  const cone = new THREE.Mesh(coneGeo, haloMat);
  cone.position.set(0, 2.42, 1.42);
  g.add(cone);

  enableShadows(g, true, false);
  cone.castShadow = false;
  cone.receiveShadow = false;
  return g;
}

/** Builds a detailed tubular urban E-Bike for the East sidewalk bike dock */
function createUrbanEBike(materials: MaterialLibrary): THREE.Group {
  const bike = new THREE.Group();

  const tireGeo = new THREE.TorusGeometry(0.28, 0.028, 10, 22);
  const rimGeo = new THREE.TorusGeometry(0.245, 0.01, 8, 20);
  const hubGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.075, 10);
  hubGeo.rotateX(Math.PI / 2);

  for (const wx of [-0.46, 0.46]) {
    const tire = new THREE.Mesh(tireGeo, materials.rubberGrip);
    tire.position.set(wx, 0.308, 0);
    bike.add(tire);

    const rim = new THREE.Mesh(rimGeo, materials.brushedTitanium);
    rim.position.set(wx, 0.308, 0);
    bike.add(rim);

    const hub = new THREE.Mesh(hubGeo, materials.obsidianSteel);
    hub.position.set(wx, 0.308, 0);
    bike.add(hub);
  }

  // Sculpted matte-obsidian aluminum diamond frame with integrated battery down-tube
  const frameMain = createTubeStrut(
    [
      [-0.46, 0.31, 0],
      [-0.14, 0.72, 0],
      [0.34, 0.76, 0],
      [0.46, 0.31, 0]
    ],
    0.022,
    materials.obsidianSteel,
    18,
    8
  );
  bike.add(frameMain);

  const downTube = createTubeStrut(
    [
      [-0.08, 0.34, 0],
      [0.32, 0.72, 0]
    ],
    0.032,
    materials.matteBlackMetal,
    8,
    8
  );
  bike.add(downTube);

  const seatTube = createTubeStrut(
    [
      [-0.08, 0.34, 0],
      [-0.18, 0.86, 0]
    ],
    0.02,
    materials.obsidianSteel,
    8,
    8
  );
  bike.add(seatTube);

  const chainStay = createTubeStrut(
    [
      [-0.46, 0.31, 0],
      [-0.08, 0.34, 0]
    ],
    0.015,
    materials.obsidianSteel,
    6,
    6
  );
  bike.add(chainStay);

  // Emerald battery charge indicator bar on down-tube
  const chargePip = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.016, 0.068),
    materials.ledEmerald
  );
  chargePip.position.set(0.12, 0.54, 0);
  chargePip.rotation.z = 0.75;
  bike.add(chargePip);

  // Ergonomic saddle & swept handlebars
  const saddle = new THREE.Mesh(
    createBeveledBox(0.24, 0.055, 0.13, 0.022, 0.01),
    materials.stitchedLeather
  );
  saddle.position.set(-0.2, 0.89, 0);
  bike.add(saddle);

  const stem = createTubeStrut(
    [
      [0.34, 0.76, 0],
      [0.3, 0.96, 0]
    ],
    0.018,
    materials.brushedTitanium,
    6,
    8
  );
  bike.add(stem);

  const handlebar = createTubeStrut(
    [
      [0.24, 0.96, -0.25],
      [0.3, 0.97, 0],
      [0.24, 0.96, 0.25]
    ],
    0.014,
    materials.obsidianSteel,
    10,
    8
  );
  bike.add(handlebar);

  // Front circular LED commuter lamp
  const headlamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 0.04, 12),
    materials.ledCool
  );
  headlamp.rotation.z = Math.PI / 2;
  headlamp.position.set(0.36, 0.86, 0);
  bike.add(headlamp);

  enableShadows(bike, true, true);
  return bike;
}

/** Builds a sculpted cast-iron red urban fire hydrant */
function createFireHydrant(materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  const redPaint = new THREE.MeshStandardMaterial({
    color: '#b8202c',
    roughness: 0.34,
    metalness: 0.45
  });

  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.15, 0.0),
    new THREE.Vector2(0.15, 0.055),
    new THREE.Vector2(0.115, 0.08),
    new THREE.Vector2(0.105, 0.56),
    new THREE.Vector2(0.132, 0.59),
    new THREE.Vector2(0.125, 0.635),
    new THREE.Vector2(0.095, 0.69),
    new THREE.Vector2(0.045, 0.72),
    new THREE.Vector2(0.036, 0.77),
    new THREE.Vector2(0.0, 0.77)
  ];
  const barrel = new THREE.Mesh(new THREE.LatheGeometry(profile, 18), redPaint);
  g.add(barrel);

  // Side brass hose nozzles
  const sideNozzleGeo = new THREE.CylinderGeometry(0.042, 0.046, 0.28, 14);
  sideNozzleGeo.rotateZ(Math.PI / 2);
  const sideNozzle = new THREE.Mesh(sideNozzleGeo, redPaint);
  sideNozzle.position.y = 0.46;
  g.add(sideNozzle);

  for (const sx of [-0.145, 0.145]) {
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.048, 0.03, 6),
      materials.champagneBrass
    );
    cap.rotation.z = Math.PI / 2;
    cap.position.set(sx, 0.46, 0);
    g.add(cap);
  }

  // Front steamer port
  const steamer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.058, 0.062, 0.12, 14),
    materials.champagneBrass
  );
  steamer.rotation.x = Math.PI / 2;
  steamer.position.set(0, 0.34, 0.1);
  g.add(steamer);

  enableShadows(g, true, true);
  return g;
}

/** Builds a stainless architectural dual-sorting trash bin */
function createDualTrashBin(materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();

  const plinth = makeHorizontalBevel(0.86, 0.07, 0.42, 0.03, 0.008, materials.matteBlackMetal);
  plinth.position.y = 0.035;
  g.add(plinth);

  const body = new THREE.Mesh(
    createBeveledBox(0.92, 0.88, 0.46, 0.04, 0.015),
    materials.obsidianSteel
  );
  body.position.y = 0.51;
  g.add(body);

  const hood = makeHorizontalBevel(0.96, 0.12, 0.5, 0.05, 0.015, materials.brushedTitanium);
  hood.position.y = 0.99;
  g.add(hood);

  // Two recessed sorting slots with cyan (recycle) and amber (general) indicator accents
  const slotGeo = createBeveledBox(0.32, 0.14, 0.04, 0.02, 0.005);
  const accGeo = createBeveledBox(0.32, 0.026, 0.025, 0.004, 0.002);
  for (const [sx, mat] of [
    [-0.22, materials.ledCool],
    [0.22, materials.ledAmber]
  ] as [number, THREE.Material][]) {
    const slot = new THREE.Mesh(slotGeo, materials.matteBlackMetal);
    slot.position.set(sx, 0.78, 0.225);
    g.add(slot);

    const acc = new THREE.Mesh(accGeo, mat);
    acc.position.set(sx, 0.89, 0.232);
    g.add(acc);
  }

  enableShadows(g, true, true);
  return g;
}

// ============================================================================
// MAIN METROPOLIS WORLD BUILDER
// ============================================================================

export function buildMetropolisWorld(ctx: ExteriorWorldContext): ExteriorWorldHandle {
  const { materials } = ctx;
  const group = new THREE.Group();
  group.name = 'MetropolisWorld';

  const colliders: ColliderBox[] = [];
  const moodTargets: MoodTarget[] = [];
  const aviationBeacons: THREE.MeshStandardMaterial[] = [];

  const addCollider = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    colliders.push({ minX, maxX, minZ, maxZ });
  };

  // Exact spatial constants (zero overlap with inner gym [-11.3..11.3] x [-8.3..8.3])
  const IN_MIN_X = WORLD_BOUNDS.innerMinX - 0.005; // -11.305
  const IN_MAX_X = WORLD_BOUNDS.innerMaxX + 0.005; // +11.305
  const IN_MIN_Z = WORLD_BOUNDS.innerMinZ - 0.005; // -8.305
  const IN_MAX_Z = WORLD_BOUNDS.innerMaxZ + 0.005; // +8.305
  const OUT_MIN_X = WORLD_BOUNDS.outerMinX; // -21.5
  const OUT_MAX_X = WORLD_BOUNDS.outerMaxX; // +21.5
  const OUT_MIN_Z = WORLD_BOUNDS.outerMinZ; // -17.5
  const OUT_MAX_Z = WORLD_BOUNDS.outerMaxZ; // +17.5

  const ROAD_Y = -0.14;
  const SIDEWALK_Y = -0.02;
  const SUBDECK_BOTTOM = -0.685;

  // ==========================================================================
  // 1. GRAND EXPANDED COLLECTOR DIORAMA PLINTH (43m x 35m, y = -1.02 .. -0.685)
  // ==========================================================================
  const plinthGroup = new THREE.Group();
  plinthGroup.name = 'MetropolisCollectorPlinth';

  // Tier 1: Recessed matte-black shadow pedestal (y: -1.02 .. -0.84)
  const tier1 = makeHorizontalBevel(40.6, 0.18, 32.6, 0.34, 0.03, materials.matteBlackMetal);
  tier1.position.set(0, -0.93, 0);
  plinthGroup.add(tier1);

  // Tier 2: Recessed architectural reveal core (y: -0.84 .. -0.71)
  const tier2 = makeHorizontalBevel(42.1, 0.13, 34.1, 0.24, 0.02, materials.obsidianSteel);
  tier2.position.set(0, -0.775, 0);
  plinthGroup.add(tier2);

  // Glowing cool-ice-blue / champagne architectural outer rim reveal!
  const outerRimLedMat = new THREE.MeshStandardMaterial({
    color: '#d8f2ff',
    emissive: '#4ec0ff',
    emissiveIntensity: 1.9,
    roughness: 0.18,
    toneMapped: false
  });
  moodTargets.push({
    mat: outerRimLedMat,
    midnight: 1.95,
    dusk: 1.35,
    morning: 0.22,
    midnightColor: 0x4ec0ff,
    duskColor: 0xf4b668,
    morningColor: 0x9ac6e8
  });

  const rimLedNSGeo = createBeveledBox(42.55, 0.072, 0.055, 0.01, 0.005);
  const rimLedEWGeo = createBeveledBox(0.055, 0.072, 34.55, 0.01, 0.005);
  for (const sz of [-1, 1]) {
    const strip = new THREE.Mesh(rimLedNSGeo, outerRimLedMat);
    strip.position.set(0, -0.765, sz * 17.28);
    plinthGroup.add(strip);
  }
  for (const sx of [-1, 1]) {
    const strip = new THREE.Mesh(rimLedEWGeo, outerRimLedMat);
    strip.position.set(sx * 21.28, -0.765, 0);
    plinthGroup.add(strip);
  }

  // Champagne brass reflection lip right above the outer LED reveal
  const brassLip = makeHorizontalBevel(42.74, 0.022, 34.74, 0.22, 0.006, materials.champagneBrass);
  brassLip.position.set(0, -0.706, 0);
  plinthGroup.add(brassLip);

  // Solid sealed under-plate beneath inner gym & outer city block (y: -0.70 .. -0.685, 5mm below gym's -0.68!)
  const underDeck = new THREE.Mesh(
    new THREE.BoxGeometry(43.0, 0.015, 35.0),
    materials.matteBlackMetal
  );
  underDeck.position.set(0, -0.6925, 0);
  plinthGroup.add(underDeck);

  // Outer perimeter dark architectural slate diorama fascia & champagne hairline reveal (y: -0.685 .. -0.14)
  const slateFasciaMat = new THREE.MeshStandardMaterial({
    color: '#1b1f29',
    roughness: 0.62,
    metalness: 0.24
  });
  const fasciaH = 0.55;
  const fasciaT = 0.08;
  const fasciaNS = createBeveledBox(43.04, fasciaH, fasciaT, 0.015, 0.008);
  const fasciaEW = createBeveledBox(fasciaT, fasciaH, 34.94, 0.015, 0.008);
  for (const sz of [-1, 1]) {
    const f = new THREE.Mesh(fasciaNS, slateFasciaMat);
    f.position.set(0, -0.415, sz * 17.48);
    plinthGroup.add(f);

    const inlay = new THREE.Mesh(
      createBeveledBox(42.85, 0.026, 0.025, 0.004, 0.002),
      materials.champagneBrass
    );
    inlay.position.set(0, -0.42, sz * 17.52);
    plinthGroup.add(inlay);
  }
  for (const sx of [-1, 1]) {
    const f = new THREE.Mesh(fasciaEW, slateFasciaMat);
    f.position.set(sx * 21.48, -0.415, 0);
    plinthGroup.add(f);

    const inlay = new THREE.Mesh(
      createBeveledBox(0.025, 0.026, 34.85, 0.004, 0.002),
      materials.champagneBrass
    );
    inlay.position.set(sx * 21.52, -0.42, 0);
    plinthGroup.add(inlay);
  }

  // Collector edition brass nameplate on South-East corner fascia
  const plaqueTex = materials.createSignTexture('AURA CLUB · METROPOLIS', 'COLLECTOR DIORAMA NO. 01', {
    w: 512,
    h: 128,
    bg: '#13161e',
    fg: '#f2d9a8',
    accent: '#c89e5a'
  });
  const plaque = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.28, 0.03),
    new THREE.MeshStandardMaterial({
      map: plaqueTex,
      roughness: 0.28,
      metalness: 0.65
    })
  );
  plaque.position.set(18.8, -0.42, 17.535);
  plinthGroup.add(plaque);

  group.add(plinthGroup);

  // ==========================================================================
  // 2. NON-OVERLAPPING WET ASPHALT AVENUES & GRANITE SIDEWALK RING
  // ==========================================================================
  const terrainGroup = new THREE.Group();
  terrainGroup.name = 'MetropolisRoadsAndSidewalks';

  const asphaltTextures = createWetAsphaltTextures();
  const wetAsphaltMat = new THREE.MeshPhysicalMaterial({
    map: asphaltTextures.map,
    roughnessMap: asphaltTextures.roughnessMap,
    bumpMap: asphaltTextures.bumpMap,
    bumpScale: 0.012,
    roughness: 0.94,
    metalness: 0.06,
    clearcoat: 0.24,
    clearcoatRoughness: 0.44,
    clearcoatRoughnessMap: asphaltTextures.roughnessMap,
    envMapIntensity: 0.48
  });

  const graniteTextures = createGraniteSidewalkTextures();
  const graniteSidewalkMat = new THREE.MeshStandardMaterial({
    map: graniteTextures.map,
    roughnessMap: graniteTextures.roughnessMap,
    roughness: 0.84,
    metalness: 0.06
  });

  const curbMat = new THREE.MeshStandardMaterial({
    color: '#525866',
    roughness: 0.66,
    metalness: 0.1
  });

  // --- WET ASPHALT AVENUES (top surface exact y = -0.14) ---
  // 1) South Avenue: x ∈ [-21.45, +21.45], z ∈ [9.80, +17.45]
  terrainGroup.add(
    createWorldUVSlab(
      OUT_MIN_X + 0.05,
      OUT_MAX_X - 0.05,
      9.8,
      OUT_MAX_Z - 0.05,
      SUBDECK_BOTTOM,
      ROAD_Y,
      10.5,
      10.5,
      wetAsphaltMat
    )
  );
  // 2) East Avenue: x ∈ [12.80, +21.45], z ∈ [-17.45, 9.80]
  terrainGroup.add(
    createWorldUVSlab(
      12.8,
      OUT_MAX_X - 0.05,
      OUT_MIN_Z + 0.05,
      9.8,
      SUBDECK_BOTTOM,
      ROAD_Y,
      10.5,
      10.5,
      wetAsphaltMat
    )
  );

  // --- RAISED GRANITE SIDEWALKS & URBAN PODIUMS (top surface exact y = -0.02) ---
  // 1) South Sidewalk Apron: x ∈ [-21.45, 12.80], z ∈ [8.305, 9.80]
  terrainGroup.add(
    createWorldUVSlab(
      OUT_MIN_X + 0.05,
      12.8,
      IN_MAX_Z,
      9.8,
      SUBDECK_BOTTOM,
      SIDEWALK_Y,
      4.0,
      4.0,
      graniteSidewalkMat
    )
  );

  // 2) East Sidewalk Apron (cleanly split around Metro descending stairwell cutout x[11.65..12.65], z[-5.35..-2.35]!)
  const METRO_PIT_MIN_X = 11.65;
  const METRO_PIT_MAX_X = 12.65;
  const METRO_PIT_MIN_Z = -5.35;
  const METRO_PIT_MAX_Z = -2.35;

  // East Sidewalk North of Metro pit
  terrainGroup.add(
    createWorldUVSlab(
      IN_MAX_X,
      12.8,
      OUT_MIN_Z + 0.05,
      METRO_PIT_MIN_Z,
      SUBDECK_BOTTOM,
      SIDEWALK_Y,
      4.0,
      4.0,
      graniteSidewalkMat
    )
  );
  // East Sidewalk South of Metro pit
  terrainGroup.add(
    createWorldUVSlab(
      IN_MAX_X,
      12.8,
      METRO_PIT_MAX_Z,
      IN_MAX_Z,
      SUBDECK_BOTTOM,
      SIDEWALK_Y,
      4.0,
      4.0,
      graniteSidewalkMat
    )
  );
  // East Sidewalk West rim alongside Metro pit
  terrainGroup.add(
    createWorldUVSlab(
      IN_MAX_X,
      METRO_PIT_MIN_X,
      METRO_PIT_MIN_Z,
      METRO_PIT_MAX_Z,
      SUBDECK_BOTTOM,
      SIDEWALK_Y,
      4.0,
      4.0,
      graniteSidewalkMat
    )
  );
  // East Sidewalk East curb rim alongside Metro pit
  terrainGroup.add(
    createWorldUVSlab(
      METRO_PIT_MAX_X,
      12.8,
      METRO_PIT_MIN_Z,
      METRO_PIT_MAX_Z,
      SUBDECK_BOTTOM,
      SIDEWALK_Y,
      4.0,
      4.0,
      graniteSidewalkMat
    )
  );

  // 3) North Urban Tower Podium & Alley: x ∈ [-21.45, 11.305], z ∈ [-17.45, -8.305]
  terrainGroup.add(
    createWorldUVSlab(
      OUT_MIN_X + 0.05,
      IN_MAX_X,
      OUT_MIN_Z + 0.05,
      IN_MIN_Z,
      SUBDECK_BOTTOM,
      SIDEWALK_Y,
      4.0,
      4.0,
      graniteSidewalkMat
    )
  );

  // 4) West Urban Tower Podium & Cafe Forecourt: x ∈ [-21.45, -11.305], z ∈ [-8.305, 8.305]
  terrainGroup.add(
    createWorldUVSlab(
      OUT_MIN_X + 0.05,
      IN_MIN_X,
      IN_MIN_Z,
      IN_MAX_Z,
      SUBDECK_BOTTOM,
      SIDEWALK_Y,
      4.0,
      4.0,
      graniteSidewalkMat
    )
  );

  // --- GRANITE CURB STONES (0.12m architectural step from sidewalk -0.02 down to road -0.14) ---
  const southCurbSegments: [number, number][] = [
    [-21.4, -8.25], // West of crosswalk curb cut
    [-4.55, 12.66]  // East of crosswalk curb cut to SE corner
  ];
  for (const [x0, x1] of southCurbSegments) {
    const curb = makeHorizontalBevel(x1 - x0, 0.132, 0.18, 0.02, 0.012, curbMat);
    curb.position.set((x0 + x1) / 2, -0.078, 9.73);
    terrainGroup.add(curb);
  }
  // Dropped wheelchair curb cut at South crosswalk [-8.25 .. -4.55]
  const southCutCurb = makeHorizontalBevel(3.66, 0.05, 0.22, 0.015, 0.008, curbMat);
  southCutCurb.position.set(-6.4, -0.118, 9.75);
  terrainGroup.add(southCutCurb);

  const eastCurbSegments: [number, number][] = [
    [-17.4, 3.15], // North of East crosswalk curb cut
    [6.45, 9.66]   // South of East crosswalk curb cut to SE corner
  ];
  for (const [z0, z1] of eastCurbSegments) {
    const curb = makeHorizontalBevel(0.18, 0.132, z1 - z0, 0.02, 0.012, curbMat);
    curb.position.set(12.73, -0.078, (z0 + z1) / 2);
    terrainGroup.add(curb);
  }
  // Dropped curb cut at East crosswalk [3.15 .. 6.45]
  const eastCutCurb = makeHorizontalBevel(0.22, 0.05, 3.26, 0.015, 0.008, curbMat);
  eastCutCurb.position.set(12.75, -0.118, 4.8);
  terrainGroup.add(eastCutCurb);

  // Rounded granite quadrant corner stone at South-East corner (12.68, 9.68)
  const cornerCurb = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.18, 0.132, 16),
    curbMat
  );
  cornerCurb.position.set(12.68, -0.078, 9.68);
  terrainGroup.add(cornerCurb);

  // --- WIDE STEPPED GRANITE ENTRANCE THRESHOLD RAMP (x ∈ [-8.0, -5.0], z ∈ [8.31, 9.60]) ---
  const rampGroup = new THREE.Group();
  const rampMat = new THREE.MeshStandardMaterial({
    color: '#343844',
    roughness: 0.56,
    metalness: 0.14
  });

  // Upper landing apron flush with gym entrance terrace edge
  const upperStep = makeHorizontalBevel(3.04, 0.024, 0.62, 0.02, 0.006, rampMat);
  upperStep.position.set(-6.5, -0.012, 8.63);
  rampGroup.add(upperStep);

  // Lower sloped granite threshold slab transitioning cleanly to sidewalk
  const lowerStep = makeHorizontalBevel(3.16, 0.016, 0.64, 0.02, 0.005, rampMat);
  lowerStep.position.set(-6.5, -0.016, 9.24);
  rampGroup.add(lowerStep);

  // Inlaid brushed champagne-brass anti-slip entrance strips & warm recessed step LED
  for (const rz of [8.36, 8.91, 9.52]) {
    const brassStrip = new THREE.Mesh(
      createBeveledBox(2.96, 0.006, 0.036, 0.002, 0.001),
      materials.champagneBrass
    );
    brassStrip.position.set(-6.5, rz < 8.95 ? 0.001 : -0.007, rz);
    rampGroup.add(brassStrip);
  }
  const rampStepLed = new THREE.Mesh(
    createBeveledBox(2.86, 0.008, 0.022, 0.002, 0.001),
    materials.ledWarm
  );
  rampStepLed.position.set(-6.5, -0.01, 8.95);
  rampGroup.add(rampStepLed);

  // Side obsidian steel cheek curbs framing the threshold
  for (const sx of [-8.04, -4.96]) {
    const cheek = makeHorizontalBevel(0.08, 0.045, 1.28, 0.01, 0.005, materials.obsidianSteel);
    cheek.position.set(sx, -0.002, 8.95);
    rampGroup.add(cheek);
  }
  terrainGroup.add(rampGroup);

  // --- YELLOW TACTILE PAVING STRIPS (盲道) ---
  const tactileBarTex = createTactileTexture('bars');
  const tactileDotTex = createTactileTexture('dots');

  const addTactileStrip = (
    x: number,
    z: number,
    w: number,
    d: number,
    mode: 'bars' | 'dots',
    rotY = 0
  ) => {
    const tex = (mode === 'bars' ? tactileBarTex : tactileDotTex).clone();
    tex.needsUpdate = true;
    tex.repeat.set(Math.max(1, Math.round(w / 0.34)), Math.max(1, Math.round(d / 0.34)));
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.72,
      metalness: 0.04
    });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.005, d), mat);
    strip.position.set(x, SIDEWALK_Y + 0.003, z);
    strip.rotation.y = rotY;
    strip.receiveShadow = true;
    terrainGroup.add(strip);
  };

  // South sidewalk tactile path & crosswalk warning blister pads
  addTactileStrip(-12.6, 9.18, 7.2, 0.34, 'bars');
  addTactileStrip(-6.4, 9.54, 3.3, 0.38, 'dots');
  addTactileStrip(-0.6, 9.18, 7.4, 0.34, 'bars');
  addTactileStrip(9.5, 9.18, 4.4, 0.34, 'bars');
  addTactileStrip(12.05, 9.18, 0.65, 0.65, 'dots');

  // East sidewalk tactile path & East crosswalk warning pad
  addTactileStrip(12.02, 5.9, 5.8, 0.34, 'bars', Math.PI / 2);
  addTactileStrip(12.5, 4.8, 0.38, 3.0, 'dots');
  addTactileStrip(12.02, -1.05, 2.0, 0.34, 'bars', Math.PI / 2);

  // --- RECESSED CAST-IRON STORM DRAIN GRATES IN GUTTERS (Instanced / Grouped) ---
  const grateFrameGeo = createBeveledBox(0.76, 0.016, 0.34, 0.01, 0.004);
  const gratePitGeo = new THREE.BoxGeometry(0.68, 0.018, 0.26);
  const grateSlotGeo = new THREE.BoxGeometry(0.022, 0.014, 0.25);

  const addStormDrain = (x: number, z: number, rotY: number) => {
    const dg = new THREE.Group();
    dg.position.set(x, ROAD_Y + 0.002, z);
    dg.rotation.y = rotY;
    dg.add(new THREE.Mesh(grateFrameGeo, materials.obsidianSteel));
    const pit = new THREE.Mesh(gratePitGeo, materials.matteBlackMetal);
    pit.position.y = -0.002;
    dg.add(pit);
    for (let bx = -0.28; bx <= 0.29; bx += 0.07) {
      const bar = new THREE.Mesh(grateSlotGeo, materials.brushedTitanium);
      bar.position.set(bx, 0.003, 0);
      dg.add(bar);
    }
    terrainGroup.add(dg);
  };

  addStormDrain(-10.8, 9.98, 0);
  addStormDrain(-3.85, 9.98, 0);
  addStormDrain(3.35, 9.98, 0);
  addStormDrain(9.6, 9.98, 0);
  addStormDrain(12.98, 1.85, Math.PI / 2);
  addStormDrain(12.98, -6.2, Math.PI / 2);

  // --- CAST-IRON CIRCULAR MANHOLE COVERS ---
  const manholeTex = createManholeTexture();
  const manholeMat = new THREE.MeshStandardMaterial({
    map: manholeTex,
    roughness: 0.48,
    metalness: 0.72
  });
  const manholeGeo = new THREE.CylinderGeometry(0.42, 0.44, 0.012, 24);
  for (const [mx, mz] of [
    [-12.4, 13.55],
    [4.8, 13.25],
    [15.2, 8.6],
    [16.3, -2.4]
  ]) {
    const mh = new THREE.Mesh(manholeGeo, manholeMat);
    mh.position.set(mx, ROAD_Y + 0.005, mz);
    mh.receiveShadow = true;
    terrainGroup.add(mh);
  }

  // --- CRISP ROAD MARKINGS (ZEBRA CROSSWALKS, LANE DIVIDERS, STOP BARS, ARROWS, VIP BAY) ---
  const paintWhiteMat = new THREE.MeshStandardMaterial({
    color: '#e5ebf4',
    roughness: 0.56,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -2
  });
  const paintAmberMat = new THREE.MeshStandardMaterial({
    color: '#e4b24e',
    roughness: 0.54,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -2
  });

  const MARK_Y = ROAD_Y + 0.004;
  const addRoadPaint = (x: number, z: number, w: number, d: number, mat: THREE.Material = paintWhiteMat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, MARK_Y, z);
    m.receiveShadow = true;
    terrainGroup.add(m);
  };

  // South Zebra Crosswalk (x ∈ [-8.2, -4.6], z ∈ [10.1, 17.1])
  for (let z = 10.32; z <= 16.92; z += 0.78) {
    addRoadPaint(-6.4, z, 3.35, 0.42);
  }

  // East Zebra Crosswalk (z ∈ [3.2, 6.4], x ∈ [13.1, 21.1])
  for (let x = 13.4; x <= 20.85; x += 0.8) {
    addRoadPaint(x, 4.8, 0.42, 3.05);
  }

  // South Avenue lane boundaries, dashed lane dividers & intersection stop bar
  addRoadPaint(-15.0, 12.5, 11.8, 0.12); // West curb-lane line
  addRoadPaint(6.8, 12.5, 9.2, 0.12);    // East curb-lane line
  addRoadPaint(0.0, 17.18, 42.2, 0.12, paintAmberMat); // Outer avenue boundary stripe

  // Dashed lane divider along South Ave (z = 13.6 and z = 16.05)
  for (let dx = -20.2; dx <= 10.0; dx += 2.6) {
    if (dx > -9.2 && dx < -3.6) continue; // Clear of South crosswalk
    addRoadPaint(dx, 13.6, 1.35, 0.11);
  }
  for (let dx = -20.2; dx <= 10.0; dx += 2.6) {
    if (dx > -9.2 && dx < -3.6) continue;
    addRoadPaint(dx, 16.05, 1.35, 0.11, paintAmberMat);
  }

  // South Avenue stop bar ahead of intersection
  addRoadPaint(11.65, 14.8, 0.36, 4.4);

  // East Avenue lane dividers & stop bar north of East crosswalk
  addRoadPaint(13.06, -3.6, 0.11, 13.2);
  addRoadPaint(21.12, -3.6, 0.12, 26.8, paintAmberMat);
  for (let dz = -16.4; dz <= 1.2; dz += 2.5) {
    addRoadPaint(15.65, dz, 0.11, 1.32);
    addRoadPaint(19.35, dz, 0.11, 1.32);
  }
  // East Avenue stop bar ahead of East crosswalk
  addRoadPaint(16.6, 2.55, 6.2, 0.36);

  // Painted Road Turn Arrows
  const arrowStraightMat = new THREE.MeshStandardMaterial({
    map: createRoadArrowTexture('straight'),
    transparent: true,
    roughness: 0.58,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3
  });
  const arrowRightMat = new THREE.MeshStandardMaterial({
    map: createRoadArrowTexture('straight-right'),
    transparent: true,
    roughness: 0.58,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3
  });

  const addRoadArrow = (x: number, z: number, rotY: number, mat: THREE.Material) => {
    const a = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.3), mat);
    a.rotation.x = -Math.PI / 2;
    a.rotation.z = rotY;
    a.position.set(x, MARK_Y + 0.001, z);
    terrainGroup.add(a);
  };
  // South Ave West→East arrows (pointing +X)
  addRoadArrow(-13.2, 14.8, -Math.PI / 2, arrowStraightMat);
  addRoadArrow(7.8, 14.8, -Math.PI / 2, arrowRightMat);
  // East Ave North→South arrows (pointing +Z)
  addRoadArrow(17.5, -0.4, Math.PI, arrowRightMat);
  addRoadArrow(17.5, -9.8, Math.PI, arrowStraightMat);

  // Sleek VIP P 01 Curb Parking Bay (x ∈ [-3.2, +1.8], z ∈ [9.95, 12.35])
  const vipMat = new THREE.MeshStandardMaterial({
    map: createVipBayTexture(),
    transparent: true,
    roughness: 0.54,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3
  });
  const vipBay = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 2.4), vipMat);
  vipBay.rotation.x = -Math.PI / 2;
  vipBay.position.set(-0.7, MARK_Y + 0.001, 11.15);
  terrainGroup.add(vipBay);

  // Rubber curb parking wheel stopper inside VIP bay
  const wheelStop = new THREE.Mesh(
    createBeveledBox(0.16, 0.1, 1.68, 0.025, 0.01),
    materials.rubberGrip
  );
  wheelStop.position.set(1.38, ROAD_Y + 0.05, 11.15);
  terrainGroup.add(wheelStop);
  for (const sz of [-0.45, 0.45]) {
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.17, 0.104, 0.24),
      materials.champagneBrass
    );
    stripe.position.set(1.38, ROAD_Y + 0.05, 11.15 + sz);
    terrainGroup.add(stripe);
  }

  group.add(terrainGroup);

  // ==========================================================================
  // 3. ICONIC PARKED MATTE-BLACK & CHAMPAGNE LUXURY GT SPORTS COUPE
  // ==========================================================================
  const parkedCoupe = createLuxuryGTCoupe(materials);
  parkedCoupe.position.set(-0.8, ROAD_Y, 11.15);
  group.add(parkedCoupe);
  addCollider(-3.1, 1.5, 10.05, 12.25);

  // Subtle wet asphalt reflection washes beneath parked coupe headlights & rear lightbar
  const [pGlowC, pGlowCtx] = makeCanvas(128, 128);
  const pg = pGlowCtx.createRadialGradient(64, 64, 4, 64, 64, 60);
  pg.addColorStop(0, 'rgba(255,255,255,0.85)');
  pg.addColorStop(0.5, 'rgba(255,255,255,0.28)');
  pg.addColorStop(1, 'rgba(255,255,255,0)');
  pGlowCtx.fillStyle = pg;
  pGlowCtx.fillRect(0, 0, 128, 128);
  const coupeGlowTex = new THREE.CanvasTexture(pGlowC);

  const coupeFrontWashMat = new THREE.MeshBasicMaterial({
    map: coupeGlowTex,
    color: '#9fd0ff',
    transparent: true,
    opacity: 0.26,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const coupeFrontWash = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.2), coupeFrontWashMat);
  coupeFrontWash.rotation.x = -Math.PI / 2;
  coupeFrontWash.position.set(2.55, MARK_Y + 0.006, 11.15);
  group.add(coupeFrontWash);

  const coupeRearWashMat = new THREE.MeshBasicMaterial({
    map: coupeGlowTex,
    color: '#ff2442',
    transparent: true,
    opacity: 0.3,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const coupeRearWash = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.1), coupeRearWashMat);
  coupeRearWash.rotation.x = -Math.PI / 2;
  coupeRearWash.position.set(-3.45, MARK_Y + 0.006, 11.15);
  group.add(coupeRearWash);

  // ==========================================================================
  // 4. 2 ANIMATED GLIDING AVENUE TRAFFIC VEHICLES
  // ==========================================================================
  const sedanTraffic = createTrafficVehicle('sedan', materials);
  sedanTraffic.group.position.set(-14.0, ROAD_Y, 14.8);
  group.add(sedanTraffic.group);

  const cabTraffic = createTrafficVehicle('cab', materials);
  cabTraffic.group.rotation.y = -Math.PI / 2; // Facing South (+Z)
  cabTraffic.group.position.set(17.5, ROAD_Y, -12.0);
  group.add(cabTraffic.group);

  if (cabTraffic.beaconMat) {
    moodTargets.push({
      mat: cabTraffic.beaconMat,
      midnight: 2.1,
      dusk: 1.5,
      morning: 0.35
    });
  }

  // ==========================================================================
  // 5. NORTH & WEST ILLUMINATED HIGH-RISE BACKDROP + LUXURY STOREFRONTS
  // ==========================================================================
  const skylineGroup = new THREE.Group();
  skylineGroup.name = 'MetropolisSkyline';

  // Tower 1: North-West Flagship Landmark Tower (h = 15.8m total with crown)
  const tower1 = createHighRiseTower(
    {
      w: 8.2,
      d: 7.2,
      h: 13.0,
      crownH: 2.6,
      seed: 1001,
      cols: 6,
      rows: 12,
      warmBias: 0.56,
      finColor: 'ice',
      finCorners: [
        [1, 1],
        [1, -1],
        [-1, 1]
      ],
      hasMidNotch: true
    },
    materials,
    moodTargets,
    aviationBeacons
  );
  tower1.position.set(-16.7, SIDEWALK_Y, -13.2);
  skylineGroup.add(tower1);
  addCollider(-20.9, -12.5, -16.9, -9.5);

  // Tower 2: North-Center Corporate Glass Tower (h = 13.6m total)
  const tower2 = createHighRiseTower(
    {
      w: 10.0,
      d: 6.8,
      h: 11.4,
      crownH: 2.0,
      seed: 2002,
      cols: 8,
      rows: 10,
      warmBias: 0.64,
      finColor: 'champagne',
      finCorners: [
        [1, 1],
        [-1, 1]
      ],
      hasMidNotch: true
    },
    materials,
    moodTargets,
    aviationBeacons
  );
  tower2.position.set(-5.6, SIDEWALK_Y, -13.3);
  skylineGroup.add(tower2);
  addCollider(-10.7, -0.5, -16.8, -9.8);

  // Tower 3: North-East Boutique Corner Tower (h = 11.4m total) + NOIR GALLERY · 24H
  const tower3 = createHighRiseTower(
    {
      w: 9.4,
      d: 7.0,
      h: 9.6,
      crownH: 1.7,
      seed: 3003,
      cols: 7,
      rows: 8,
      warmBias: 0.72,
      finColor: 'champagne',
      finCorners: [
        [1, 1],
        [1, -1]
      ]
    },
    materials,
    moodTargets,
    aviationBeacons
  );
  tower3.position.set(5.4, SIDEWALK_Y, -13.2);
  skylineGroup.add(tower3);
  addCollider(0.6, 10.2, -16.8, -9.6);

  // Tower 4: West Flank Mixed-Use Tower (h = 9.8m total) + KINETIC CAFE · ROASTERY
  const tower4 = createHighRiseTower(
    {
      w: 7.6,
      d: 12.2,
      h: 8.3,
      crownH: 1.4,
      seed: 4004,
      cols: 6,
      rows: 7,
      warmBias: 0.78,
      finColor: 'ice',
      finCorners: [
        [1, 1],
        [1, -1]
      ]
    },
    materials,
    moodTargets,
    aviationBeacons
  );
  tower4.position.set(-16.9, SIDEWALK_Y, -1.6);
  skylineGroup.add(tower4);
  addCollider(-20.8, -13.0, -7.8, 4.6);

  // --- GROUND-LEVEL BACKLIT STOREFRONT 1: KINETIC CAFE · ROASTERY (Tower 4 South & East corner) ---
  const cafeGroup = new THREE.Group();
  cafeGroup.position.set(-16.9, SIDEWALK_Y, 4.58);

  const cafeInteriorTex = createStorefrontInteriorTexture('cafe');
  const cafeWindowMat = new THREE.MeshStandardMaterial({
    map: cafeInteriorTex,
    emissiveMap: cafeInteriorTex,
    emissive: new THREE.Color('#ffda9e'),
    emissiveIntensity: 1.15,
    roughness: 0.16,
    metalness: 0.15
  });
  moodTargets.push({ mat: cafeWindowMat, midnight: 1.18, dusk: 0.86, morning: 0.22 });

  // South-facing backlit cafe window & mullions
  const cafeWinSouth = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 2.52), cafeWindowMat);
  cafeWinSouth.position.set(0, 1.38, 0.04);
  cafeGroup.add(cafeWinSouth);

  for (const mx of [-3.3, -1.1, 1.1, 3.3]) {
    const mullion = new THREE.Mesh(
      createBeveledBox(0.08, 2.6, 0.1, 0.01, 0.005),
      materials.obsidianSteel
    );
    mullion.position.set(mx, 1.38, 0.06);
    cafeGroup.add(mullion);
  }

  // East-facing side cafe window facing the gym alleyway
  const cafeWinEast = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.52), cafeWindowMat);
  cafeWinEast.rotation.y = Math.PI / 2;
  cafeWinEast.position.set(3.89, 1.38, -2.6);
  cafeGroup.add(cafeWinEast);

  // Cantilevered dark ribbed cafe awning + warm under-glow linear bar
  const cafeAwning = makeHorizontalBevel(7.2, 0.16, 1.18, 0.03, 0.012, materials.matteBlackMetal);
  cafeAwning.position.set(0, 2.86, 0.56);
  cafeAwning.rotation.x = 0.09;
  cafeGroup.add(cafeAwning);

  const cafeAwningLedMat = new THREE.MeshStandardMaterial({
    color: '#fff2d8',
    emissive: '#ffbe6a',
    emissiveIntensity: 2.1,
    roughness: 0.2,
    toneMapped: false
  });
  moodTargets.push({ mat: cafeAwningLedMat, midnight: 2.1, dusk: 1.5, morning: 0.2 });

  const cafeUnderStrip = new THREE.Mesh(
    createBeveledBox(6.7, 0.028, 0.055, 0.004, 0.002),
    cafeAwningLedMat
  );
  cafeUnderStrip.position.set(0, 2.74, 0.65);
  cafeGroup.add(cafeUnderStrip);

  // Glowing fascia signboard: KINETIC CAFE · ROASTERY
  const cafeSignTex = materials.createSignTexture('KINETIC CAFE · ROASTERY', 'SPECIALTY ESPRESSO · OPEN 24H', {
    w: 1024,
    h: 192,
    bg: '#130e0b',
    fg: '#fff2db',
    accent: '#e8b76e'
  });
  const cafeSignMat = new THREE.MeshStandardMaterial({
    map: cafeSignTex,
    emissiveMap: cafeSignTex,
    emissive: new THREE.Color('#ffdfa8'),
    emissiveIntensity: 1.25,
    roughness: 0.22
  });
  moodTargets.push({ mat: cafeSignMat, midnight: 1.25, dusk: 0.92, morning: 0.25 });

  const cafeSignBox = new THREE.Mesh(
    createBeveledBox(5.6, 0.58, 0.14, 0.02, 0.008),
    materials.obsidianSteel
  );
  cafeSignBox.position.set(0, 3.24, 0.14);
  cafeGroup.add(cafeSignBox);

  const cafeSignFace = new THREE.Mesh(new THREE.PlaneGeometry(5.46, 0.48), cafeSignMat);
  cafeSignFace.position.set(0, 3.24, 0.215);
  cafeGroup.add(cafeSignFace);

  // Outdoor smoked-walnut standing coffee bar + 3 sleek barstools along South cafe window
  const barCounter = makeHorizontalBevel(3.9, 0.075, 0.44, 0.025, 0.008, materials.smokedWalnut);
  barCounter.position.set(-0.2, 1.06, 0.54);
  cafeGroup.add(barCounter);

  for (const bx of [-1.8, 0.0, 1.5]) {
    const leg = new THREE.Mesh(
      createBeveledBox(0.06, 1.04, 0.36, 0.01, 0.004),
      materials.obsidianSteel
    );
    leg.position.set(bx, 0.52, 0.54);
    cafeGroup.add(leg);
  }

  // 3 minimalist cafe barstools
  const stoolSeatGeo = new THREE.CylinderGeometry(0.18, 0.16, 0.055, 16);
  const stoolStemGeo = new THREE.CylinderGeometry(0.024, 0.028, 0.72, 10);
  const stoolBaseGeo = new THREE.CylinderGeometry(0.19, 0.2, 0.025, 16);
  for (const sx of [-1.3, -0.2, 0.9]) {
    const sg = new THREE.Group();
    sg.position.set(sx, 0, 1.12);
    const seat = new THREE.Mesh(stoolSeatGeo, materials.smokedWalnut);
    seat.position.y = 0.74;
    sg.add(seat);
    const stem = new THREE.Mesh(stoolStemGeo, materials.obsidianSteel);
    stem.position.y = 0.37;
    sg.add(stem);
    const foot = new THREE.Mesh(stoolBaseGeo, materials.obsidianSteel);
    foot.position.y = 0.015;
    sg.add(foot);
    cafeGroup.add(sg);
  }

  // 2 small glowing bistro tables in the cafe forecourt (z ≈ 6.6)
  for (const tx of [-18.4, -15.2]) {
    const tg = new THREE.Group();
    tg.position.set(tx, SIDEWALK_Y, 6.75);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 18), materials.darkMarble);
    top.position.y = 0.74;
    tg.add(top);
    const brassEdge = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.014, 8, 22), materials.champagneBrass);
    brassEdge.rotation.x = Math.PI / 2;
    brassEdge.position.y = 0.74;
    tg.add(brassEdge);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.72, 10), materials.obsidianSteel);
    pole.position.y = 0.36;
    tg.add(pole);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.03, 16), materials.obsidianSteel);
    base.position.y = 0.015;
    tg.add(base);
    // Warm miniature cordless table lantern
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.16, 12), cafeAwningLedMat);
    lantern.position.y = 0.84;
    tg.add(lantern);
    skylineGroup.add(tg);
    addCollider(tx - 0.5, tx + 0.5, 6.25, 7.25);
  }

  enableShadows(cafeGroup, true, true);
  skylineGroup.add(cafeGroup);
  addCollider(-19.2, -14.8, 4.55, 5.95);

  // --- GROUND-LEVEL BACKLIT STOREFRONT 2: NOIR GALLERY · 24H (Tower 3 East & South corner) ---
  const galleryGroup = new THREE.Group();
  galleryGroup.position.set(10.14, SIDEWALK_Y, -13.2);

  const galleryTex = createStorefrontInteriorTexture('gallery');
  const galleryWinMat = new THREE.MeshStandardMaterial({
    map: galleryTex,
    emissiveMap: galleryTex,
    emissive: new THREE.Color('#f4eadc'),
    emissiveIntensity: 1.05,
    roughness: 0.16,
    metalness: 0.18
  });
  moodTargets.push({ mat: galleryWinMat, midnight: 1.08, dusk: 0.8, morning: 0.2 });

  // East-facing gallery display glass (facing East Avenue & hero camera!)
  const galWinEast = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.65), galleryWinMat);
  galWinEast.rotation.y = Math.PI / 2;
  galWinEast.position.set(0.06, 1.45, 0);
  galleryGroup.add(galWinEast);

  // South-facing gallery alley window
  const galWinSouth = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 2.65), galleryWinMat);
  galWinSouth.position.set(-3.4, 1.45, 3.6);
  galleryGroup.add(galWinSouth);

  // Sleek East gallery canopy + glowing fascia plaque ("NOIR GALLERY · 24H")
  const galCanopy = makeHorizontalBevel(1.02, 0.12, 6.4, 0.03, 0.01, materials.obsidianSteel);
  galCanopy.position.set(0.48, 2.95, 0);
  galleryGroup.add(galCanopy);

  const galSignTex = materials.createSignTexture('NOIR GALLERY · 24H', 'CONTEMPORARY DESIGN & OBJECTS', {
    w: 1024,
    h: 192,
    bg: '#0c0e14',
    fg: '#f7f3eb',
    accent: '#82c8ff'
  });
  const galSignMat = new THREE.MeshStandardMaterial({
    map: galSignTex,
    emissiveMap: galSignTex,
    emissive: new THREE.Color('#e6f4ff'),
    emissiveIntensity: 1.2,
    roughness: 0.2
  });
  moodTargets.push({ mat: galSignMat, midnight: 1.22, dusk: 0.88, morning: 0.22 });

  const galSignFace = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 0.44), galSignMat);
  galSignFace.rotation.y = Math.PI / 2;
  galSignFace.position.set(0.995, 2.96, 0);
  galleryGroup.add(galSignFace);

  enableShadows(galleryGroup, true, true);
  skylineGroup.add(galleryGroup);

  // --- CRISP VERTICAL ILLUMINATED STREET BLADE SIGNS ("TOKYO · ATELIER", "24H COFFEE") ---
  const addVerticalBladeSign = (
    x: number,
    y: number,
    z: number,
    rotY: number,
    lines: string[],
    opts: { bg: string; fg: string; accent: string; sub?: string; emissiveTint: string }
  ) => {
    const bg = new THREE.Group();
    bg.position.set(x, y, z);
    bg.rotation.y = rotY;

    // Steel mounting brackets projecting from tower corner
    for (const by of [-0.95, 0.95]) {
      const arm = new THREE.Mesh(
        createBeveledBox(0.42, 0.06, 0.06, 0.01, 0.004),
        materials.obsidianSteel
      );
      arm.position.set(-0.22, by, 0);
      bg.add(arm);
    }

    const housing = new THREE.Mesh(
      createBeveledBox(0.68, 2.38, 0.14, 0.03, 0.01),
      materials.obsidianSteel
    );
    housing.position.set(0.32, 0, 0);
    bg.add(housing);

    const tex = createVerticalBladeSignTexture(lines, opts);
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color(opts.emissiveTint),
      emissiveIntensity: 1.5,
      roughness: 0.2,
      toneMapped: false
    });
    moodTargets.push({ mat: faceMat, midnight: 1.55, dusk: 1.1, morning: 0.25 });

    const faceGeo = new THREE.PlaneGeometry(0.6, 2.26);
    for (const sz of [1, -1]) {
      const face = new THREE.Mesh(faceGeo, faceMat);
      face.position.set(0.32, 0, sz * 0.074);
      if (sz < 0) face.rotation.y = Math.PI;
      bg.add(face);
    }

    enableShadows(bg, true, false);
    skylineGroup.add(bg);
  };

  // Blade 1: "24H COFFEE" protruding East from Tower 4 South-East corner (visible to SE hero camera!)
  addVerticalBladeSign(
    -13.05,
    5.4,
    3.6,
    0,
    ['24H', 'C', 'O', 'F', 'F', 'E', 'E'],
    { bg: '#16100b', fg: '#fff2d8', accent: '#f0b660', sub: 'KINETIC', emissiveTint: '#ffd996' }
  );

  // Blade 2: "TOKYO · ATELIER" protruding East from Tower 3 South-East corner toward East Avenue
  addVerticalBladeSign(
    10.15,
    5.8,
    -10.2,
    0,
    ['T', 'O', 'K', 'Y', 'O', '·', '24H'],
    { bg: '#0a1220', fg: '#eef7ff', accent: '#5cc4ff', sub: 'ATELIER', emissiveTint: '#b4e0ff' }
  );

  // Blade 3: Accent cyan-gold gallery blade on Tower 2 South face projecting outward (+Z)
  addVerticalBladeSign(
    -1.2,
    6.4,
    -9.85,
    -Math.PI / 2,
    ['A', 'U', 'R', 'A', '·', 'N', 'Y'],
    { bg: '#111018', fg: '#faefe0', accent: '#e2b670', sub: 'PLAZA', emissiveTint: '#ffe3b2' }
  );

  group.add(skylineGroup);

  // ==========================================================================
  // 6. HIGH-DENSITY RAINY STREET-CORNER PROPS (BILIBILI VIDEO DNA!)
  // ==========================================================================
  const propsGroup = new THREE.Group();
  propsGroup.name = 'MetropolisStreetProps';

  // --- A) 6 MODERN CANTILEVERED ARCHITECTURAL STREETLAMPS ---
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: '#fff6e4',
    emissive: '#ffcf86',
    emissiveIntensity: 2.6,
    roughness: 0.16,
    toneMapped: false
  });
  moodTargets.push({ mat: lampHeadMat, midnight: 2.65, dusk: 1.9, morning: 0.18 });

  // Soft vertically feathered mist-beam alpha gradient so streetlight cones dissolve smoothly without sharp bottom edges
  const [haloGradC, haloGradCtx] = makeCanvas(64, 256);
  const hGrad = haloGradCtx.createLinearGradient(0, 0, 0, 256);
  hGrad.addColorStop(0.0, '#ffffff');
  hGrad.addColorStop(0.18, '#b8b8b8');
  hGrad.addColorStop(0.55, '#3c3c3c');
  hGrad.addColorStop(1.0, '#000000');
  haloGradCtx.fillStyle = hGrad;
  haloGradCtx.fillRect(0, 0, 64, 256);
  const haloAlphaTex = new THREE.CanvasTexture(haloGradC);

  const lampHaloMat = new THREE.MeshBasicMaterial({
    color: '#ffcf8c',
    alphaMap: haloAlphaTex,
    transparent: true,
    opacity: 0.11,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  const lampSpecs: { x: number; z: number; rotY: number }[] = [
    { x: -16.2, z: 9.48, rotY: 0 },
    { x: -9.5, z: 9.48, rotY: 0 },
    { x: 1.95, z: 9.48, rotY: 0 },
    { x: 9.8, z: 9.48, rotY: 0 },
    { x: 12.48, z: -0.8, rotY: Math.PI / 2 },
    { x: 12.48, z: -9.2, rotY: Math.PI / 2 }
  ];
  for (const ls of lampSpecs) {
    const lamp = createStreetlamp(materials, lampHeadMat, lampHaloMat);
    lamp.position.set(ls.x, SIDEWALK_Y, ls.z);
    lamp.rotation.y = ls.rotY;
    propsGroup.add(lamp);
  }

  // --- B) ANIMATED INTERSECTION TRAFFIC SIGNAL POLE AT (12.35, -0.02, 9.45) ---
  const signalGroup = new THREE.Group();
  signalGroup.position.set(12.35, SIDEWALK_Y, 9.45);

  const sigBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.18, 0.36, 12),
    materials.obsidianSteel
  );
  sigBase.position.y = 0.18;
  signalGroup.add(sigBase);

  const sigMast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.082, 0.108, 4.95, 14),
    materials.matteBlackMetal
  );
  sigMast.position.y = 2.62;
  signalGroup.add(sigMast);

  // Cantilevered horizontal signal arm reaching East (+X) over East Avenue
  const eastArm = createTubeStrut(
    [
      [0, 4.78, 0],
      [0.45, 4.86, 0],
      [3.35, 4.86, 0]
    ],
    0.052,
    materials.obsidianSteel,
    12,
    10
  );
  signalGroup.add(eastArm);

  // Secondary short arm reaching South (+Z) facing South Avenue traffic
  const southArm = createTubeStrut(
    [
      [0, 4.45, 0],
      [0, 4.5, 2.25]
    ],
    0.044,
    materials.obsidianSteel,
    8,
    10
  );
  signalGroup.add(southArm);

  // Individual lens materials for realistic cycling (Green 8s -> Amber 2s -> Red 7s)
  const makeLensMat = (color: string, emissive: string) =>
    new THREE.MeshStandardMaterial({
      color,
      emissive,
      emissiveIntensity: 0.08,
      roughness: 0.18,
      toneMapped: false
    });

  const eastRedMat = makeLensMat('#4d1118', '#ff243c');
  const eastAmberMat = makeLensMat('#4d330e', '#ffae24');
  const eastGreenMat = makeLensMat('#0e4d30', '#1ef28c');

  const southRedMat = makeLensMat('#4d1118', '#ff243c');
  const southAmberMat = makeLensMat('#4d330e', '#ffae24');
  const southGreenMat = makeLensMat('#0e4d30', '#1ef28c');

  const pedWalkMat = makeLensMat('#124838', '#24f0a8');
  const pedStopMat = makeLensMat('#4a1218', '#ff2a44');

  const buildSignalHousing = (
    redM: THREE.Material,
    ambM: THREE.Material,
    grnM: THREE.Material,
    horizontal: boolean
  ): THREE.Group => {
    const hg = new THREE.Group();
    const box = new THREE.Mesh(
      horizontal
        ? createBeveledBox(1.12, 0.36, 0.24, 0.04, 0.014)
        : createBeveledBox(0.36, 1.08, 0.24, 0.04, 0.014),
      materials.matteBlackMetal
    );
    hg.add(box);

    const lensGeo = new THREE.CircleGeometry(0.115, 18);
    const visorGeo = new THREE.CylinderGeometry(0.128, 0.128, 0.16, 16, 1, true, 0, Math.PI);
    visorGeo.rotateZ(Math.PI / 2);
    visorGeo.rotateY(Math.PI / 2);

    const mats = [redM, ambM, grnM];
    const offsets = [-0.32, 0, 0.32];

    mats.forEach((lm, idx) => {
      const off = offsets[idx];
      const lx = horizontal ? off : 0;
      const ly = horizontal ? 0 : -off;

      const lens = new THREE.Mesh(lensGeo, lm);
      lens.position.set(lx, ly, 0.125);
      hg.add(lens);

      const visor = new THREE.Mesh(visorGeo, materials.obsidianSteel);
      visor.position.set(lx, ly + 0.01, 0.18);
      hg.add(visor);
    });
    return hg;
  };

  // East Ave horizontal signal box facing North (-Z toward oncoming cab)
  const eastHead = buildSignalHousing(eastRedMat, eastAmberMat, eastGreenMat, true);
  eastHead.position.set(2.55, 4.84, -0.14);
  eastHead.rotation.y = Math.PI;
  signalGroup.add(eastHead);

  // Also add a mirror face on South side of East head so SE hero camera clearly sees the cycling signal!
  const eastHeroFace = buildSignalHousing(eastRedMat, eastAmberMat, eastGreenMat, true);
  eastHeroFace.position.set(2.55, 4.84, 0.14);
  signalGroup.add(eastHeroFace);

  // South Ave vertical signal box facing West (-X toward oncoming sedan) & East (+X)
  const southHead = buildSignalHousing(southRedMat, southAmberMat, southGreenMat, false);
  southHead.position.set(-0.14, 4.28, 1.85);
  southHead.rotation.y = -Math.PI / 2;
  signalGroup.add(southHead);

  // Crosswalk Pedestrian Signal Indicator at y = 2.48
  const pedBox = new THREE.Mesh(
    createBeveledBox(0.28, 0.56, 0.22, 0.025, 0.01),
    materials.obsidianSteel
  );
  pedBox.position.set(-0.18, 2.48, 0.06);
  signalGroup.add(pedBox);

  const pedStopLens = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.18), pedStopMat);
  pedStopLens.position.set(-0.18, 2.6, 0.175);
  signalGroup.add(pedStopLens);

  const pedWalkLens = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.18), pedWalkMat);
  pedWalkLens.position.set(-0.18, 2.36, 0.175);
  signalGroup.add(pedWalkLens);

  // Illuminated street name blade mounted on signal pole ("AURA BLVD / LINE 4")
  const streetPlateTex = materials.createSignTexture('AURA BLVD', '光环大道 · 4TH AVE', {
    w: 512,
    h: 128,
    bg: '#10243a',
    fg: '#ffffff',
    accent: '#78c4ff'
  });
  const streetPlate = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.28, 0.04),
    new THREE.MeshStandardMaterial({
      map: streetPlateTex,
      emissiveMap: streetPlateTex,
      emissive: new THREE.Color('#d2ecff'),
      emissiveIntensity: 0.75,
      roughness: 0.26
    })
  );
  streetPlate.position.set(1.1, 4.5, 0.04);
  signalGroup.add(streetPlate);

  enableShadows(signalGroup, true, false);
  propsGroup.add(signalGroup);

  // --- C) MODERN GLASS BUS / TRANSIT SHELTER AT (5.4, -0.02, 9.05) ---
  const busGroup = new THREE.Group();
  busGroup.position.set(5.4, SIDEWALK_Y, 9.05);

  // 3 Structural matte-black H-columns
  const colGeo = createBeveledBox(0.085, 2.46, 0.085, 0.01, 0.005);
  for (const cx of [-1.58, 0.0, 1.58]) {
    const col = new THREE.Mesh(colGeo, materials.obsidianSteel);
    col.position.set(cx, 1.23, -0.52);
    busGroup.add(col);
  }

  // Curved cantilevered matte-black steel roof + warm recessed soffit LED strip
  const roofCurveShape = new THREE.Shape();
  roofCurveShape.moveTo(-0.62, 0);
  roofCurveShape.quadraticCurveTo(0.02, 0.14, 0.76, 0.02);
  roofCurveShape.lineTo(0.76, -0.075);
  roofCurveShape.quadraticCurveTo(0.02, 0.045, -0.62, -0.08);
  roofCurveShape.closePath();

  const roofGeo = new THREE.ExtrudeGeometry(roofCurveShape, {
    depth: 3.56,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.015,
    bevelSegments: 2,
    curveSegments: 14
  });
  roofGeo.rotateY(Math.PI / 2);
  roofGeo.translate(-1.78, 2.48, 0);
  const shelterRoof = new THREE.Mesh(roofGeo, materials.matteBlackMetal);
  busGroup.add(shelterRoof);

  const shelterSoffitLedMat = new THREE.MeshStandardMaterial({
    color: '#fff6e4',
    emissive: '#ffd28e',
    emissiveIntensity: 2.0,
    roughness: 0.2,
    toneMapped: false
  });
  moodTargets.push({ mat: shelterSoffitLedMat, midnight: 2.05, dusk: 1.45, morning: 0.18 });

  const shelterLed = new THREE.Mesh(
    createBeveledBox(3.15, 0.022, 0.075, 0.004, 0.002),
    shelterSoffitLedMat
  );
  shelterLed.position.set(0, 2.42, 0.06);
  busGroup.add(shelterLed);

  // Smoked glass back & west wind panels
  const backGlass = new THREE.Mesh(
    new THREE.BoxGeometry(3.12, 2.28, 0.018),
    materials.smokedGlass
  );
  backGlass.position.set(0, 1.24, -0.52);
  busGroup.add(backGlass);

  const westWindGlass = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, 2.28, 1.05),
    materials.smokedGlass
  );
  westWindGlass.position.set(-1.58, 1.24, 0.0);
  busGroup.add(westWindGlass);

  // Sculpted slatted smoked-walnut bench
  for (const bx of [-0.95, 0.45]) {
    const leg = new THREE.Mesh(
      createBeveledBox(0.06, 0.44, 0.36, 0.01, 0.004),
      materials.obsidianSteel
    );
    leg.position.set(bx, 0.22, -0.22);
    busGroup.add(leg);
  }
  for (let slat = 0; slat < 4; slat++) {
    const bar = new THREE.Mesh(
      createBeveledBox(1.88, 0.036, 0.075, 0.008, 0.004),
      materials.smokedWalnut
    );
    bar.position.set(-0.25, 0.455, -0.35 + slat * 0.092);
    busGroup.add(bar);
  }

  // Backlit City Transit Route Map mounted on rear glass
  const transitMapTex = createTransitMapTexture();
  const transitMapMat = new THREE.MeshStandardMaterial({
    map: transitMapTex,
    emissiveMap: transitMapTex,
    emissive: new THREE.Color('#e8f6ff'),
    emissiveIntensity: 1.05,
    roughness: 0.18
  });
  moodTargets.push({ mat: transitMapMat, midnight: 1.1, dusk: 0.85, morning: 0.25 });

  const mapFrame = new THREE.Mesh(
    createBeveledBox(1.36, 0.86, 0.055, 0.02, 0.006),
    materials.obsidianSteel
  );
  mapFrame.position.set(-0.35, 1.48, -0.46);
  busGroup.add(mapFrame);

  const mapFace = new THREE.Mesh(new THREE.PlaneGeometry(1.26, 0.76), transitMapMat);
  mapFace.position.set(-0.35, 1.48, -0.428);
  busGroup.add(mapFace);

  // Illuminated Double-Sided Vertical Poster Lightbox on East side ("AURA CLUB · TRAIN BEYOND")
  const posterBox = new THREE.Mesh(
    createBeveledBox(0.14, 1.98, 1.06, 0.025, 0.01),
    materials.obsidianSteel
  );
  posterBox.position.set(1.58, 1.24, 0.02);
  busGroup.add(posterBox);

  const posterTex = createBusPosterTexture();
  const posterMat = new THREE.MeshStandardMaterial({
    map: posterTex,
    emissiveMap: posterTex,
    emissive: new THREE.Color('#fff5e4'),
    emissiveIntensity: 1.15,
    roughness: 0.18
  });
  moodTargets.push({ mat: posterMat, midnight: 1.18, dusk: 0.88, morning: 0.25 });

  const posterGeo = new THREE.PlaneGeometry(0.94, 1.54);
  for (const sx of [1, -1]) {
    const pf = new THREE.Mesh(posterGeo, posterMat);
    pf.position.set(1.58 + sx * 0.074, 1.32, 0.02);
    pf.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    busGroup.add(pf);
  }

  enableShadows(busGroup, true, true);
  propsGroup.add(busGroup);
  addCollider(3.65, 7.15, 8.42, 9.68);

  // --- D) GLASS METRO ENTRANCE CANOPY & ILLUMINATED DESCENDING STAIRS AT (12.15, -3.8) ---
  const metroGroup = new THREE.Group();
  metroGroup.position.set(12.15, SIDEWALK_Y, -3.85);

  // Recessed dark subterranean stairwell enclosure lining the cutout pit down to y = -0.66
  const pitWallMat = new THREE.MeshStandardMaterial({
    color: '#181e28',
    roughness: 0.55,
    metalness: 0.22
  });
  const pitW = 1.0;
  const pitD = 3.0;
  const pitDepth = 0.65;

  // West, East, North pit retaining walls
  const westPitWall = new THREE.Mesh(new THREE.BoxGeometry(0.05, pitDepth, pitD), pitWallMat);
  westPitWall.position.set(-pitW / 2 + 0.02, -pitDepth / 2, 0);
  metroGroup.add(westPitWall);

  const eastPitWall = new THREE.Mesh(new THREE.BoxGeometry(0.05, pitDepth, pitD), pitWallMat);
  eastPitWall.position.set(pitW / 2 - 0.02, -pitDepth / 2, 0);
  metroGroup.add(eastPitWall);

  // Glowing cool-teal subterranean metro concourse portal wall at North end of descending stairs!
  const subwayPortalMat = new THREE.MeshStandardMaterial({
    color: '#d2fff8',
    emissive: '#38e8d4',
    emissiveIntensity: 1.15,
    roughness: 0.25
  });
  moodTargets.push({ mat: subwayPortalMat, midnight: 1.2, dusk: 0.9, morning: 0.45 });

  const northSubwayGlow = new THREE.Mesh(new THREE.PlaneGeometry(pitW - 0.08, pitDepth), subwayPortalMat);
  northSubwayGlow.position.set(0, -pitDepth / 2, -pitD / 2 + 0.04);
  metroGroup.add(northSubwayGlow);

  // Lower subterranean granite landing slab at bottom of stairwell
  const pitLandingFloor = new THREE.Mesh(
    new THREE.BoxGeometry(pitW - 0.08, 0.03, pitD - 0.08),
    graniteSidewalkMat
  );
  pitLandingFloor.position.set(0, -pitDepth + 0.015, 0);
  metroGroup.add(pitLandingFloor);

  // 7 Genuine 3D Illuminated Descending Granite Steps (going down from South entrance z=+1.35 to North z=-1.35!)
  const stepLedMat = new THREE.MeshStandardMaterial({
    color: '#fff6e4',
    emissive: '#ffe0a8',
    emissiveIntensity: 1.85,
    roughness: 0.2,
    toneMapped: false
  });
  moodTargets.push({ mat: stepLedMat, midnight: 1.9, dusk: 1.35, morning: 0.35 });

  const stepCount = 7;
  const stepRun = 0.34;
  const stepDrop = 0.088;
  for (let i = 0; i < stepCount; i++) {
    const sy = -(i + 0.5) * stepDrop;
    const sz = 1.26 - i * stepRun;
    const stepH = pitDepth - i * stepDrop;
    const stepBlock = new THREE.Mesh(
      new THREE.BoxGeometry(pitW - 0.1, Math.max(0.06, stepH), stepRun + 0.02),
      graniteSidewalkMat
    );
    stepBlock.position.set(0, sy - Math.max(0.06, stepH) / 2 + stepDrop * 0.5, sz);
    stepBlock.receiveShadow = true;
    metroGroup.add(stepBlock);

    // Crisp glowing LED step-nosing strip on front edge of each descending stair
    const nosing = new THREE.Mesh(
      new THREE.BoxGeometry(pitW - 0.14, 0.012, 0.024),
      stepLedMat
    );
    nosing.position.set(0, -(i + 1) * stepDrop + 0.008, sz + stepRun * 0.48);
    metroGroup.add(nosing);
  }

  // Brushed chrome descending handrails along both sides of stairs
  for (const sx of [-0.42, 0.42]) {
    const rail = createTubeStrut(
      [
        [sx, 0.88, 1.35],
        [sx, 0.28, -1.25]
      ],
      0.018,
      materials.chromePolished,
      8,
      8
    );
    metroGroup.add(rail);
  }

  // Architectural Steel Portal Ribs, Glass Side Balustrades & Sloped Smoked-Glass Canopy
  const ribZCoords = [-1.52, -0.52, 0.48, 1.48];
  const canopyW = 1.24;
  for (let i = 0; i < ribZCoords.length; i++) {
    const rz = ribZCoords[i];
    const topY = 2.15 + (i / (ribZCoords.length - 1)) * 0.46; // Rising cleanly toward South entrance!

    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(
        createBeveledBox(0.068, topY, 0.068, 0.01, 0.004),
        materials.obsidianSteel
      );
      post.position.set(sx * (canopyW / 2 - 0.04), topY / 2, rz);
      metroGroup.add(post);
    }

    const crossBeam = new THREE.Mesh(
      createBeveledBox(canopyW + 0.06, 0.068, 0.068, 0.01, 0.004),
      materials.obsidianSteel
    );
    crossBeam.position.set(0, topY, rz);
    metroGroup.add(crossBeam);
  }

  // Sloped smoked-glass canopy roof
  const metroRoof = new THREE.Mesh(
    new THREE.BoxGeometry(canopyW + 0.14, 0.024, 3.28),
    materials.smokedGlass
  );
  metroRoof.position.set(0, 2.41, -0.02);
  metroRoof.rotation.x = -0.15;
  metroGroup.add(metroRoof);

  // Glass balustrades along West, East & North perimeter of stairwell
  for (const sx of [-1, 1]) {
    const sideGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.018, 1.08, 3.06),
      materials.curtainGlass
    );
    sideGlass.position.set(sx * (canopyW / 2 - 0.04), 0.54, -0.02);
    metroGroup.add(sideGlass);
  }
  const northGlass = new THREE.Mesh(
    new THREE.BoxGeometry(canopyW - 0.06, 1.85, 0.018),
    materials.smokedGlass
  );
  northGlass.position.set(0, 0.94, -1.52);
  metroGroup.add(northGlass);

  // Iconic Glowing Teal-White Metro Portal Header ("METRO · LINE 4")
  const metroSignTex = createMetroSignTexture();
  const metroSignMat = new THREE.MeshStandardMaterial({
    map: metroSignTex,
    emissiveMap: metroSignTex,
    emissive: new THREE.Color('#aefcf2'),
    emissiveIntensity: 1.45,
    roughness: 0.18,
    toneMapped: false
  });
  moodTargets.push({ mat: metroSignMat, midnight: 1.5, dusk: 1.1, morning: 0.35 });

  const metroHeaderBox = new THREE.Mesh(
    createBeveledBox(canopyW + 0.16, 0.38, 0.18, 0.025, 0.008),
    materials.obsidianSteel
  );
  metroHeaderBox.position.set(0, 2.58, 1.52);
  metroGroup.add(metroHeaderBox);

  const metroHeaderFront = new THREE.Mesh(new THREE.PlaneGeometry(canopyW + 0.04, 0.31), metroSignMat);
  metroHeaderFront.position.set(0, 2.58, 1.615);
  metroGroup.add(metroHeaderFront);

  // Glowing teal-white side totem badge visible from East Avenue
  const metroSideGlow = new THREE.Mesh(
    createBeveledBox(0.03, 0.1, 3.16, 0.006, 0.003),
    subwayPortalMat
  );
  metroSideGlow.position.set(canopyW / 2 + 0.03, 2.38, -0.02);
  metroSideGlow.rotation.x = -0.15;
  metroGroup.add(metroSideGlow);

  enableShadows(metroGroup, true, true);
  propsGroup.add(metroGroup);
  addCollider(11.48, 12.78, -5.45, -2.25);

  // --- E) GLOWING URBAN BEVERAGE VENDING MACHINE AT (-12.1, -0.02, 6.2) ---
  const vendGroup = new THREE.Group();
  vendGroup.position.set(-12.1, SIDEWALK_Y, 6.2);

  const vendBody = new THREE.Mesh(
    createBeveledBox(1.12, 1.94, 0.72, 0.04, 0.015),
    materials.obsidianSteel
  );
  vendBody.position.y = 0.97;
  vendGroup.add(vendBody);

  // Brushed titanium trim bezel around glowing beverage showcase
  const vendFrame = new THREE.Mesh(
    createBeveledBox(0.96, 1.24, 0.05, 0.02, 0.006),
    materials.brushedTitanium
  );
  vendFrame.position.set(-0.02, 1.22, 0.355);
  vendGroup.add(vendFrame);

  const vendTex = createVendingShowcaseTexture();
  const vendScreenMat = new THREE.MeshStandardMaterial({
    map: vendTex,
    emissiveMap: vendTex,
    emissive: new THREE.Color('#eef8ff'),
    emissiveIntensity: 1.4,
    roughness: 0.14
  });
  moodTargets.push({ mat: vendScreenMat, midnight: 1.45, dusk: 1.05, morning: 0.28 });

  const vendShowcase = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.14), vendScreenMat);
  vendShowcase.position.set(-0.02, 1.22, 0.384);
  vendGroup.add(vendShowcase);

  // Recessed delivery pickup chute & glowing NFC payment keypad
  const pickupBay = new THREE.Mesh(
    createBeveledBox(0.76, 0.28, 0.08, 0.02, 0.006),
    materials.matteBlackMetal
  );
  pickupBay.position.set(-0.02, 0.32, 0.34);
  vendGroup.add(pickupBay);

  const nfcPad = new THREE.Mesh(
    createBeveledBox(0.14, 0.22, 0.03, 0.01, 0.003),
    materials.ledCool
  );
  nfcPad.position.set(0.46, 1.14, 0.362);
  vendGroup.add(nfcPad);

  // Glowing top header strip
  const vendHeaderTex = materials.createSignTexture('24H DRINKS', 'COLD BREW · ELECTROLYTES', {
    w: 512,
    h: 128,
    bg: '#101928',
    fg: '#ffffff',
    accent: '#42e0c8'
  });
  const vendHeaderMat = new THREE.MeshStandardMaterial({
    map: vendHeaderTex,
    emissiveMap: vendHeaderTex,
    emissive: new THREE.Color('#d8f8ff'),
    emissiveIntensity: 1.15,
    roughness: 0.2
  });
  moodTargets.push({ mat: vendHeaderMat, midnight: 1.2, dusk: 0.9, morning: 0.25 });

  const vendHeader = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.16), vendHeaderMat);
  vendHeader.position.set(0, 1.85, 0.364);
  vendGroup.add(vendHeader);

  enableShadows(vendGroup, true, true);
  propsGroup.add(vendGroup);
  addCollider(-12.68, -11.52, 5.82, 6.58);

  // --- F) STAINLESS DUAL SORTING TRASH BINS & RED FIRE HYDRANT ---
  const bin1 = createDualTrashBin(materials);
  bin1.position.set(3.05, SIDEWALK_Y, 8.75);
  propsGroup.add(bin1);

  const bin2 = createDualTrashBin(materials);
  bin2.position.set(-12.05, SIDEWALK_Y, 7.65);
  bin2.rotation.y = Math.PI / 2;
  propsGroup.add(bin2);

  const hydrant = createFireHydrant(materials);
  hydrant.position.set(10.75, SIDEWALK_Y, 9.42);
  propsGroup.add(hydrant);

  // --- G) 3-BIKE URBAN E-BIKE DOCK AT (12.15, -0.02, 1.4) ---
  const bikeDockGroup = new THREE.Group();
  bikeDockGroup.position.set(12.15, SIDEWALK_Y, 1.4);

  // Ground charging base rail
  const dockRail = makeHorizontalBevel(0.46, 0.06, 2.38, 0.04, 0.01, materials.obsidianSteel);
  dockRail.position.set(0.22, 0.03, 0);
  bikeDockGroup.add(dockRail);

  // Slim glowing E-Bike status kiosk at South end of dock
  const kioskBody = new THREE.Mesh(
    createBeveledBox(0.26, 1.42, 0.14, 0.025, 0.008),
    materials.obsidianSteel
  );
  kioskBody.position.set(0.22, 0.72, 1.15);
  bikeDockGroup.add(kioskBody);

  const kioskLed = new THREE.Mesh(
    createBeveledBox(0.18, 0.34, 0.03, 0.01, 0.003),
    materials.ledEmerald
  );
  kioskLed.position.set(0.22, 1.12, 1.22);
  bikeDockGroup.add(kioskLed);

  // 3 individual charging bollards with glowing emerald dock LEDs + 3 tubular E-Bikes!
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
    bike.position.set(-0.08, 0.0, bz);
    bike.rotation.y = -0.34; // Neatly angled toward dock bollards
    bikeDockGroup.add(bike);
  }

  enableShadows(bikeDockGroup, true, true);
  propsGroup.add(bikeDockGroup);
  addCollider(11.58, 12.68, 0.18, 2.66);

  group.add(propsGroup);

  // ==========================================================================
  // 7. DYNAMIC FALLING RAIN STREAKS (340 INSTANCES) & PUDDLE RIPPLES (20 INSTANCES)
  // ==========================================================================
  const rainRand = seededRandom(88991);
  const RAIN_COUNT = 340;

  const rainGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.74, 4, 1, true);
  const rainMat = new THREE.MeshBasicMaterial({
    color: '#c8e2ff',
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
  rainMesh.frustumCulled = false;

  interface RainDrop {
    x: number;
    y: number;
    z: number;
    speed: number;
    lenScale: number;
    minY: number;
  }
  const rainDrops: RainDrop[] = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < RAIN_COUNT; i++) {
    const rx = OUT_MIN_X + 0.5 + rainRand() * (WORLD_BOUNDS.outerW - 1.0);
    const rz = OUT_MIN_Z + 0.5 + rainRand() * (WORLD_BOUNDS.outerD - 1.0);
    // Keep rain cleanly outside gym interior when roof is open (resets above gym roof y = 4.75!)
    const overGymInterior = rx > -10.0 && rx < 10.0 && rz > -7.2 && rz < 5.4;
    const minY = overGymInterior ? 4.85 : 0.15;
    const ry = minY + rainRand() * (16.5 - minY);
    rainDrops.push({
      x: rx,
      y: ry,
      z: rz,
      speed: 12.0 + rainRand() * 5.8,
      lenScale: 0.72 + rainRand() * 0.58,
      minY
    });
  }
  group.add(rainMesh);

  // 20 Animated Concentric Puddle Ripple Rings over wet South & East avenues
  const RIPPLE_COUNT = 20;
  const rippleGeo = new THREE.RingGeometry(0.76, 1.0, 26);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleMat = new THREE.MeshBasicMaterial({
    color: '#c9e0ff',
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  const rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, RIPPLE_COUNT);
  rippleMesh.frustumCulled = false;

  const rippleSpots: { x: number; z: number; phase: number; speed: number; maxR: number }[] = [
    // South Avenue glossy puddles
    { x: -18.2, z: 11.4, phase: 0.05, speed: 0.62, maxR: 0.54 },
    { x: -14.8, z: 15.6, phase: 0.28, speed: 0.56, maxR: 0.62 },
    { x: -10.4, z: 12.8, phase: 0.54, speed: 0.68, maxR: 0.5 },
    { x: -6.8, z: 14.2, phase: 0.76, speed: 0.6, maxR: 0.58 },
    { x: -2.4, z: 15.8, phase: 0.14, speed: 0.55, maxR: 0.64 },
    { x: 1.6, z: 13.4, phase: 0.42, speed: 0.64, maxR: 0.52 },
    { x: 4.9, z: 11.2, phase: 0.68, speed: 0.58, maxR: 0.56 },
    { x: 6.4, z: 15.9, phase: 0.88, speed: 0.66, maxR: 0.48 },
    { x: 9.8, z: 13.1, phase: 0.22, speed: 0.6, maxR: 0.58 },
    { x: 13.8, z: 14.6, phase: 0.48, speed: 0.54, maxR: 0.62 },
    { x: 18.6, z: 12.4, phase: 0.74, speed: 0.62, maxR: 0.56 },
    { x: 16.4, z: 16.2, phase: 0.92, speed: 0.58, maxR: 0.52 },
    // East Avenue glossy puddles
    { x: 14.4, z: 7.4, phase: 0.12, speed: 0.64, maxR: 0.54 },
    { x: 18.8, z: 6.1, phase: 0.36, speed: 0.56, maxR: 0.6 },
    { x: 15.2, z: 1.9, phase: 0.58, speed: 0.62, maxR: 0.52 },
    { x: 19.6, z: -0.6, phase: 0.82, speed: 0.58, maxR: 0.58 },
    { x: 14.8, z: -4.2, phase: 0.25, speed: 0.66, maxR: 0.5 },
    { x: 18.4, z: -7.8, phase: 0.49, speed: 0.54, maxR: 0.62 },
    { x: 15.6, z: -11.4, phase: 0.71, speed: 0.6, maxR: 0.56 },
    { x: 19.2, z: -14.8, phase: 0.94, speed: 0.64, maxR: 0.52 }
  ];

  const tmpColor = new THREE.Color();
  group.add(rippleMesh);

  // ==========================================================================
  // 8. MOOD STATE & REAL-TIME ANIMATION LOOP
  // ==========================================================================
  let currentMood: LightingMood = 'midnight';
  let rainVisible = true;
  let rippleIntensity = 1.0;

  // Traffic kinematic states
  let sedanX = -15.5;
  let cabZ = -13.5;
  let cabSpeed = 5.4;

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

    if (mood === 'midnight') {
      rainVisible = true;
      rainMesh.visible = true;
      rippleMesh.visible = true;
      rainMat.opacity = 0.34;
      rippleIntensity = 0.72;
      wetAsphaltMat.clearcoat = 0.24;
      wetAsphaltMat.roughness = 0.94;
      lampHaloMat.visible = true;
      lampHaloMat.opacity = 0.11;
      lampHaloMat.color.setHex(0xffcf8c);
      coupeFrontWashMat.opacity = 0.2;
      coupeRearWashMat.opacity = 0.24;
      sedanTraffic.headlightGlowMat.opacity = 0.26;
      sedanTraffic.taillightGlowMat.opacity = 0.24;
      cabTraffic.headlightGlowMat.opacity = 0.26;
      cabTraffic.taillightGlowMat.opacity = 0.24;
    } else if (mood === 'dusk') {
      rainVisible = true;
      rainMesh.visible = true;
      rippleMesh.visible = true;
      rainMat.opacity = 0.17;
      rippleIntensity = 0.44;
      wetAsphaltMat.clearcoat = 0.18;
      wetAsphaltMat.roughness = 0.96;
      lampHaloMat.visible = true;
      lampHaloMat.opacity = 0.075;
      lampHaloMat.color.setHex(0xffb86a);
      coupeFrontWashMat.opacity = 0.14;
      coupeRearWashMat.opacity = 0.18;
      sedanTraffic.headlightGlowMat.opacity = 0.18;
      sedanTraffic.taillightGlowMat.opacity = 0.18;
      cabTraffic.headlightGlowMat.opacity = 0.18;
      cabTraffic.taillightGlowMat.opacity = 0.18;
    } else {
      // Crisp post-rain sunny morning metropolis!
      rainVisible = false;
      rainMesh.visible = false;
      rippleMesh.visible = false;
      rippleIntensity = 0;
      wetAsphaltMat.clearcoat = 0.06;
      wetAsphaltMat.roughness = 1.0;
      lampHaloMat.visible = false;
      coupeFrontWashMat.opacity = 0.0;
      coupeRearWashMat.opacity = 0.04;
      sedanTraffic.headlightGlowMat.opacity = 0.04;
      sedanTraffic.taillightGlowMat.opacity = 0.05;
      cabTraffic.headlightGlowMat.opacity = 0.04;
      cabTraffic.taillightGlowMat.opacity = 0.05;
    }
  };

  /** Smooth diorama boundary ease so gliding traffic enters & exits gracefully without popping */
  const edgeFadeScale = (coord: number, fadeStart: number, limit: number): number => {
    const abs = Math.abs(coord);
    if (abs <= fadeStart) return 1.0;
    const t = THREE.MathUtils.clamp((limit - abs) / (limit - fadeStart), 0, 1);
    return Math.max(0.001, t * t * (3 - 2 * t));
  };

  const update = (dt: number, elapsed: number) => {
    const safeDt = Math.min(dt, 0.08);

    // 1. Animated Intersection Traffic Signal Cycle (Green 8s -> Amber 2s -> Red 7s = 17s loop)
    const cycleT = elapsed % 17.0;
    const isEastGreen = cycleT < 8.0;
    const isEastAmber = cycleT >= 8.0 && cycleT < 10.0;
    const isEastRed = cycleT >= 10.0;
    const sigBright = currentMood === 'morning' ? 2.1 : 2.9;

    eastGreenMat.emissiveIntensity = isEastGreen ? sigBright : 0.06;
    eastAmberMat.emissiveIntensity = isEastAmber ? sigBright : 0.06;
    eastRedMat.emissiveIntensity = isEastRed ? sigBright : 0.06;

    // South Ave runs opposite phase cleanly (Green during East Red 10..15.2s, Amber 15.2..17s, Red 0..10s)
    const isSouthGreen = cycleT >= 10.0 && cycleT < 15.2;
    const isSouthAmber = cycleT >= 15.2;
    const isSouthRed = cycleT < 10.0;

    southGreenMat.emissiveIntensity = isSouthGreen ? sigBright : 0.06;
    southAmberMat.emissiveIntensity = isSouthAmber ? sigBright : 0.06;
    southRedMat.emissiveIntensity = isSouthRed ? sigBright : 0.06;

    // Crosswalk pedestrian indicator synced to East Red (safe to cross East Ave!)
    const pedBlink = cycleT > 14.8 && cycleT < 17.0 ? (Math.sin(elapsed * 12) > 0 ? 1 : 0.15) : 1;
    pedWalkMat.emissiveIntensity = isEastRed ? sigBright * 0.85 * pedBlink : 0.05;
    pedStopMat.emissiveIntensity = !isEastRed ? sigBright * 0.85 : 0.05;

    // 2. Gently Pulsing Red Rooftop Aviation Beacons
    for (let i = 0; i < aviationBeacons.length; i++) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.4 + i * 1.1);
      const baseB = currentMood === 'morning' ? 0.55 : 1.0;
      aviationBeacons[i].emissiveIntensity = (0.35 + 2.85 * Math.pow(pulse, 3)) * baseB;
    }

    // 3. Gliding Traffic Vehicle 1: Obsidian Luxury Sedan (West -> East along z = 14.8)
    const sedanSpeed = 6.2;
    sedanX += sedanSpeed * safeDt;
    if (sedanX > 21.1) {
      sedanX = -21.1;
    }
    const sedanScale = edgeFadeScale(sedanX, 18.8, 21.05);
    sedanTraffic.group.position.x = sedanX;
    sedanTraffic.group.scale.setScalar(sedanScale);
    for (const w of sedanTraffic.wheels) {
      w.rotation.z -= (sedanSpeed * safeDt) / 0.32;
    }

    // 4. Gliding Traffic Vehicle 2: Urban Executive Cab (North -> South along x = 17.5)
    // Smoothly slows and stops before the East crosswalk stop bar (z ≈ 0.35) when East signal is Red/Amber!
    const shouldYield = (isEastRed || isEastAmber) && cabZ > -3.4 && cabZ < 0.45;
    const targetCabSpeed = shouldYield ? 0.0 : 5.4;
    cabSpeed = THREE.MathUtils.lerp(cabSpeed, targetCabSpeed, Math.min(1, safeDt * 4.5));
    cabZ += cabSpeed * safeDt;
    if (cabZ > 17.1) {
      cabZ = -17.1;
    }
    const cabScale = edgeFadeScale(cabZ, 15.0, 17.05);
    cabTraffic.group.position.z = cabZ;
    cabTraffic.group.scale.setScalar(cabScale);
    for (const w of cabTraffic.wheels) {
      w.rotation.z -= (cabSpeed * safeDt) / 0.32;
    }

    // 5. Dynamic Falling Slanted Rain Streaks & Expanding Puddle Ripples
    if (rainVisible) {
      const windDriftX = -0.95;
      const windTiltZ = 0.075;
      for (let i = 0; i < RAIN_COUNT; i++) {
        const drop = rainDrops[i];
        drop.y -= drop.speed * safeDt;
        drop.x += windDriftX * safeDt;
        if (drop.y < drop.minY) {
          drop.y = 15.6 + (i % 7) * 0.22;
          // Wrap X softly within diorama bounds
          if (drop.x < OUT_MIN_X + 0.6) {
            drop.x = OUT_MAX_X - 0.8;
          }
        }
        dummy.position.set(drop.x, drop.y, drop.z);
        dummy.rotation.set(0.03, 0, windTiltZ);
        dummy.scale.set(1, drop.lenScale, 1);
        dummy.updateMatrix();
        rainMesh.setMatrixAt(i, dummy.matrix);
      }
      rainMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < RIPPLE_COUNT; i++) {
        const spot = rippleSpots[i];
        const p = (spot.phase + elapsed * spot.speed) % 1.0;
        const r = 0.06 + p * spot.maxR;
        // Fade cleanly in & out (black color under AdditiveBlending = invisible!)
        const fade = Math.sin(p * Math.PI) * (1.0 - p * 0.45) * rippleIntensity;
        dummy.position.set(spot.x, ROAD_Y + 0.008, spot.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(r, 1, r);
        dummy.updateMatrix();
        rippleMesh.setMatrixAt(i, dummy.matrix);
        rippleMesh.setColorAt(i, tmpColor.setRGB(0.68 * fade, 0.84 * fade, 1.0 * fade));
      }
      rippleMesh.instanceMatrix.needsUpdate = true;
      if (rippleMesh.instanceColor) {
        rippleMesh.instanceColor.needsUpdate = true;
      }
    }
  };

  // Initialize default midnight rain state & first frame matrices
  setMood('midnight');
  update(0.016, 0.0);

  return {
    id: 'metropolis',
    label: '繁华都市',
    group,
    colliders,
    dioramaCamera: {
      position: [31.2, 22.4, 33.8],
      target: [-0.8, 2.3, -0.4]
    },
    setMood,
    update
  };
}
