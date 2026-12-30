import * as THREE from 'three';
import type { ColliderBox, LightingMood } from '../../core/types';
import {
  createBeveledBox,
  createTubeStrut,
  enableShadows
} from '../../materials/geometryHelpers';
import type { MaterialLibrary } from '../../materials/materialFactory';
import {
  WORLD_BOUNDS,
  type ExteriorWorldContext,
  type ExteriorWorldHandle
} from './worldTypes';

/** Deterministic pseudo-random generator for reproducible textures & foliage */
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

function makeRepeatTexture(
  canvas: HTMLCanvasElement,
  rx = 1,
  ry = 1,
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

/** Creates a horizontal beveled slab centered at origin (w along X, h along Y, d along Z) */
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

/**
 * BoxGeometry with planar world-space UVs on top & bottom faces so neighboring
 * cobblestone lanes and herringbone brick sidewalks align seamlessly with zero seams.
 */
function createWorldUVSlab(
  w: number,
  h: number,
  d: number,
  worldX: number,
  topY: number,
  worldZ: number,
  uvScaleX: number,
  uvScaleZ: number,
  mat: THREE.Material
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.5) {
      const wx = worldX + pos.getX(i);
      const wz = worldZ + pos.getZ(i);
      uv.setXY(i, wx / uvScaleX, wz / uvScaleZ);
    } else if (Math.abs(norm.getX(i)) > 0.5) {
      const wz = worldZ + pos.getZ(i);
      const wy = topY - h / 2 + pos.getY(i);
      uv.setXY(i, wz / uvScaleZ, wy / uvScaleX);
    } else {
      const wx = worldX + pos.getX(i);
      const wy = topY - h / 2 + pos.getY(i);
      uv.setXY(i, wx / uvScaleX, wy / uvScaleZ);
    }
  }
  uv.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(worldX, topY - h / 2, worldZ);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** Extruded triangular gable wall pediment facing +Z / -Z */
function createGableTriangle(
  width: number,
  height: number,
  thickness: number,
  mat: THREE.Material
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(0, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    steps: 1
  });
  geo.translate(0, 0, -thickness / 2);

  // Normalize UVs cleanly to meters for brick/plaster tiling
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) * 0.25 + 0.5, pos.getY(i) * 0.25);
  }
  uv.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

interface TownMaterials {
  cobblestone: THREE.MeshStandardMaterial;
  herringboneBrick: THREE.MeshStandardMaterial;
  sandstonePlinth: THREE.MeshStandardMaterial;
  carvedGranite: THREE.MeshStandardMaterial;
  warmLimestone: THREE.MeshStandardMaterial;
  creamPlaster: THREE.MeshStandardMaterial;
  ochrePlaster: THREE.MeshStandardMaterial;
  terracottaBrick: THREE.MeshStandardMaterial;
  slateClapboard: THREE.MeshStandardMaterial;
  slateRoof: THREE.MeshStandardMaterial;
  terracottaRoof: THREE.MeshStandardMaterial;
  cedarWood: THREE.MeshStandardMaterial;
  darkTimber: THREE.MeshStandardMaterial;
  wroughtIron: THREE.MeshStandardMaterial;
  sageShutter: THREE.MeshStandardMaterial;
  navyShutter: THREE.MeshStandardMaterial;
  awningStripe: THREE.MeshStandardMaterial;
  bakerySign: THREE.MeshStandardMaterial;
  chalkboardMenu: THREE.MeshStandardMaterial;
  windowGlowMats: THREE.MeshStandardMaterial[];
  bakeryInteriorGlow: THREE.MeshStandardMaterial;
  edisonBulb: THREE.MeshStandardMaterial;
  lanternGlass: THREE.MeshStandardMaterial;
  plinthAccent: THREE.MeshStandardMaterial;
  clockDial: THREE.MeshStandardMaterial;
  vespaMint: THREE.MeshStandardMaterial;
  creamBike: THREE.MeshStandardMaterial;
  tanLeather: THREE.MeshStandardMaterial;
  postboxRed: THREE.MeshStandardMaterial;
  wicker: THREE.MeshStandardMaterial;
  porcelain: THREE.MeshStandardMaterial;
  pastryGold: THREE.MeshStandardMaterial;
  waterSurface: THREE.MeshStandardMaterial;
  waterTex: THREE.CanvasTexture;
  waterStream: THREE.MeshPhysicalMaterial;
  sakuraPinkDark: THREE.MeshStandardMaterial;
  sakuraPinkMid: THREE.MeshStandardMaterial;
  sakuraPinkLight: THREE.MeshStandardMaterial;
  mapleCrimson: THREE.MeshStandardMaterial;
  mapleAmber: THREE.MeshStandardMaterial;
  mapleGold: THREE.MeshStandardMaterial;
  hydrangeaBlue: THREE.MeshStandardMaterial;
  hydrangeaViolet: THREE.MeshStandardMaterial;
  hydrangeaCream: THREE.MeshStandardMaterial;
  soilDark: THREE.MeshStandardMaterial;
}

/**
 * Generates bespoke procedural CanvasTexture PBR materials crafted exclusively
 * for the European × Daikanyama Boutique Town collector diorama.
 */
function createTownMaterials(lib: MaterialLibrary): TownMaterials {
  // 1. European Fan-Pattern Cobblestone (color + bump + roughness)
  const [cobC, cobCtx] = makeCanvas(512, 512);
  const [cobBC, cobBCtx] = makeCanvas(512, 512);
  const [cobRC, cobRCtx] = makeCanvas(512, 512);
  const randCob = seededRandom(7101);
  cobCtx.fillStyle = '#3d3936';
  cobCtx.fillRect(0, 0, 512, 512);
  cobBCtx.fillStyle = '#242424';
  cobBCtx.fillRect(0, 0, 512, 512);
  cobRCtx.fillStyle = '#dcdcdc';
  cobRCtx.fillRect(0, 0, 512, 512);

  // Tileable overlapping fan-arch cobble courses
  const fanSpan = 128;
  const fanRowH = 64;
  const stonePalette = [
    [122, 114, 108],
    [106, 102, 101],
    [136, 123, 113],
    [96, 94, 98],
    [129, 116, 104],
    [114, 107, 104]
  ];

  for (let row = -1; row <= 9; row++) {
    const xShift = (row & 1) === 0 ? 0 : fanSpan * 0.5;
    for (let col = -1; col <= 5; col++) {
      const cx = col * fanSpan + xShift;
      const cy = row * fanRowH + fanRowH;
      // 4 concentric stone arcs inside each fan
      for (let ring = 1; ring <= 4; ring++) {
        const radius = ring * 15.5;
        const stonesInArc = Math.max(3, Math.round((Math.PI * 0.72 * radius) / 14.5));
        for (let s = 0; s < stonesInArc; s++) {
          const t = (s + 0.5) / stonesInArc;
          const ang = -Math.PI * 0.86 + t * Math.PI * 0.72;
          const sx = cx + Math.cos(ang) * radius;
          const sy = cy + Math.sin(ang) * radius;
          const baseCol = stonePalette[Math.floor(randCob() * stonePalette.length)];
          const jitter = (randCob() - 0.5) * 18;
          const r = Math.min(255, Math.max(40, Math.round(baseCol[0] + jitter)));
          const g = Math.min(255, Math.max(38, Math.round(baseCol[1] + jitter * 0.9)));
          const b = Math.min(255, Math.max(38, Math.round(baseCol[2] + jitter * 0.85)));

          // Draw wrapped across tile boundaries so texture tiles seamlessly
          for (const ox of [-512, 0, 512]) {
            for (const oy of [-512, 0, 512]) {
              const px = sx + ox;
              const py = sy + oy;
              if (px < -24 || px > 536 || py < -24 || py > 536) continue;
              cobCtx.save();
              cobCtx.translate(px, py);
              cobCtx.rotate(ang + Math.PI / 2);
              cobCtx.fillStyle = `rgb(${r},${g},${b})`;
              cobCtx.beginPath();
              cobCtx.roundRect(-5.6, -5.8, 11.2, 11.6, 2.6);
              cobCtx.fill();
              // Subtle warm top highlight
              cobCtx.fillStyle = 'rgba(255,244,228,0.12)';
              cobCtx.fillRect(-4.2, -4.4, 8.4, 2.4);
              cobCtx.restore();

              cobBCtx.save();
              cobBCtx.translate(px, py);
              cobBCtx.rotate(ang + Math.PI / 2);
              const bv = 165 + Math.floor(randCob() * 60);
              cobBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
              cobBCtx.beginPath();
              cobBCtx.roundRect(-5.2, -5.4, 10.4, 10.8, 2.4);
              cobBCtx.fill();
              cobBCtx.restore();

              cobRCtx.save();
              cobRCtx.translate(px, py);
              cobRCtx.rotate(ang + Math.PI / 2);
              const rv = 150 + Math.floor(randCob() * 65);
              cobRCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
              cobRCtx.beginPath();
              cobRCtx.roundRect(-5.2, -5.4, 10.4, 10.8, 2.4);
              cobRCtx.fill();
              cobRCtx.restore();
            }
          }
        }
      }
    }
  }
  const cobMap = makeRepeatTexture(cobC, 1, 1, true);
  const cobBump = makeRepeatTexture(cobBC, 1, 1, false);
  const cobRough = makeRepeatTexture(cobRC, 1, 1, false);

  // 2. Warm Herringbone Terracotta-Grey Brick Sidewalk
  const [herC, herCtx] = makeCanvas(512, 512);
  const [herBC, herBCtx] = makeCanvas(512, 512);
  const randHer = seededRandom(7202);
  herCtx.fillStyle = '#534942';
  herCtx.fillRect(0, 0, 512, 512);
  herBCtx.fillStyle = '#303030';
  herBCtx.fillRect(0, 0, 512, 512);

  const brickW = 32;
  const brickL = 64;
  const brickPalette = [
    [172, 118, 92], // warm terracotta
    [154, 106, 84], // muted clay
    [146, 134, 121], // sandstone grey
    [134, 126, 119], // cool taupe brick
    [166, 128, 104], // rosy sandstone
    [142, 118, 102]
  ];
  // Periodic herringbone grid (step 32px in X and Y, rotated in classic L-weave)
  const drawBrick = (x: number, y: number, w: number, h: number) => {
    const base = brickPalette[Math.floor(randHer() * brickPalette.length)];
    const d = (randHer() - 0.5) * 18;
    const r = Math.min(255, Math.max(40, Math.round(base[0] + d)));
    const g = Math.min(255, Math.max(40, Math.round(base[1] + d * 0.85)));
    const b = Math.min(255, Math.max(40, Math.round(base[2] + d * 0.75)));
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        const px = x + ox;
        const py = y + oy;
        if (px + w < -4 || px > 516 || py + h < -4 || py > 516) continue;
        herCtx.fillStyle = `rgb(${r},${g},${b})`;
        herCtx.fillRect(px + 2, py + 2, w - 4, h - 4);
        herCtx.fillStyle = 'rgba(255,245,232,0.08)';
        herCtx.fillRect(px + 2, py + 2, w - 4, 3);
        const bv = 178 + Math.floor(randHer() * 44);
        herBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
        herBCtx.fillRect(px + 2.5, py + 2.5, w - 5, h - 5);
      }
    }
  };
  for (let gx = -4; gx < 20; gx++) {
    for (let gy = -4; gy < 20; gy++) {
      // Classic staggered herringbone cell tiling
      if (((gx + gy) & 1) === 0) {
        drawBrick(gx * brickW, gy * brickW, brickL, brickW);
      } else {
        drawBrick(gx * brickW, gy * brickW, brickW, brickL);
      }
    }
  }
  const herMap = makeRepeatTexture(herC, 1, 1, true);
  const herBump = makeRepeatTexture(herBC, 1, 1, false);

  // 3. Warm Dark-Sandstone Ashlar Plinth
  const [sandC, sandCtx] = makeCanvas(512, 256);
  const [sandBC, sandBCtx] = makeCanvas(512, 256);
  const randSand = seededRandom(7303);
  sandCtx.fillStyle = '#4c433b';
  sandCtx.fillRect(0, 0, 512, 256);
  sandBCtx.fillStyle = '#383838';
  sandBCtx.fillRect(0, 0, 512, 256);
  for (let row = 0; row < 4; row++) {
    const off = (row % 2) * 64;
    for (let col = -1; col < 5; col++) {
      const bx = col * 128 + off;
      const by = row * 64;
      const v = (randSand() - 0.5) * 16;
      sandCtx.fillStyle = `rgb(${(88 + v) | 0},${(77 + v * 0.88) | 0},${(67 + v * 0.78) | 0})`;
      sandCtx.fillRect(bx + 2, by + 2, 124, 60);
      sandBCtx.fillStyle = `rgb(${(180 + v) | 0},${(180 + v) | 0},${(180 + v) | 0})`;
      sandBCtx.fillRect(bx + 3, by + 3, 122, 58);
    }
  }
  for (let i = 0; i < 3200; i++) {
    const x = randSand() * 512;
    const y = randSand() * 256;
    const c = 65 + Math.floor(randSand() * 48);
    sandCtx.fillStyle = `rgba(${c},${c - 6},${c - 12},0.16)`;
    sandCtx.fillRect(x, y, 2 + randSand() * 5, 1 + randSand() * 2);
  }
  const sandMap = makeRepeatTexture(sandC, 6, 1, true);
  const sandBump = makeRepeatTexture(sandBC, 6, 1, false);

  // 4. Warm Cream Lime-Plaster & Ochre Lime-Plaster
  const buildPlaster = (baseHex: string, seed: number, warmTint: [number, number, number]) => {
    const [pc, pctx] = makeCanvas(512, 512);
    const [pbc, pbctx] = makeCanvas(512, 512);
    const rand = seededRandom(seed);
    pctx.fillStyle = baseHex;
    pctx.fillRect(0, 0, 512, 512);
    pbctx.fillStyle = '#808080';
    pbctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 3200; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const rad = 6 + rand() * 26;
      const d = (rand() - 0.5) * 26;
      pctx.fillStyle = `rgba(${Math.round(warmTint[0] + d)},${Math.round(warmTint[1] + d)},${Math.round(warmTint[2] + d)},0.075)`;
      pctx.beginPath();
      pctx.arc(x, y, rad, 0, Math.PI * 2);
      pctx.fill();
      const bv = 112 + Math.floor(rand() * 32);
      pbctx.fillStyle = `rgba(${bv},${bv},${bv},0.14)`;
      pbctx.beginPath();
      pbctx.arc(x, y, rad * 0.65, 0, Math.PI * 2);
      pbctx.fill();
    }
    return {
      map: makeRepeatTexture(pc, 2, 2, true),
      bump: makeRepeatTexture(pbc, 2, 2, false)
    };
  };
  const creamPlasterTex = buildPlaster('#ece1cd', 7401, [236, 224, 200]);
  const ochrePlasterTex = buildPlaster('#dfb882', 7402, [218, 176, 118]);

  // 5. Warm Terracotta Boutique Brick
  const [tbC, tbCtx] = makeCanvas(512, 512);
  const [tbBC, tbBCtx] = makeCanvas(512, 512);
  const randTB = seededRandom(7505);
  tbCtx.fillStyle = '#cfc3b2'; // pale warm lime mortar
  tbCtx.fillRect(0, 0, 512, 512);
  tbBCtx.fillStyle = '#383838';
  tbBCtx.fillRect(0, 0, 512, 512);
  const bH = 24;
  const bW = 64;
  for (let row = 0; row < 22; row++) {
    const off = (row % 2) * (bW / 2);
    for (let col = -1; col < 10; col++) {
      const bx = col * bW + off;
      const by = row * bH;
      const tone = randTB();
      const r = Math.round(154 + (tone - 0.5) * 44);
      const g = Math.round(78 + (tone - 0.5) * 28);
      const b = Math.round(58 + (tone - 0.5) * 22);
      tbCtx.fillStyle = `rgb(${r},${g},${b})`;
      tbCtx.fillRect(bx + 2, by + 2, bW - 4, bH - 4);
      tbCtx.fillStyle = 'rgba(255,235,210,0.08)';
      tbCtx.fillRect(bx + 2, by + 2, bW - 4, 3);
      const bv = 175 + Math.floor(randTB() * 48);
      tbBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      tbBCtx.fillRect(bx + 2.5, by + 2.5, bW - 5, bH - 5);
    }
  }
  const terracottaBrickMap = makeRepeatTexture(tbC, 2.2, 1.8, true);
  const terracottaBrickBump = makeRepeatTexture(tbBC, 2.2, 1.8, false);

  // 6. Slate-Blue Clapboard Timber Siding
  const [cbC, cbCtx] = makeCanvas(512, 512);
  const [cbBC, cbBCtx] = makeCanvas(512, 512);
  const randCB = seededRandom(7606);
  cbCtx.fillStyle = '#53677c';
  cbCtx.fillRect(0, 0, 512, 512);
  cbBCtx.fillStyle = '#909090';
  cbBCtx.fillRect(0, 0, 512, 512);
  const plankH = 32;
  for (let row = 0; row < 16; row++) {
    const y = row * plankH;
    const d = (randCB() - 0.5) * 14;
    const grad = cbCtx.createLinearGradient(0, y, 0, y + plankH);
    grad.addColorStop(0, `rgb(${Math.round(96 + d)},${Math.round(118 + d)},${Math.round(140 + d)})`);
    grad.addColorStop(0.84, `rgb(${Math.round(78 + d)},${Math.round(98 + d)},${Math.round(118 + d)})`);
    grad.addColorStop(1, '#2c3947');
    cbCtx.fillStyle = grad;
    cbCtx.fillRect(0, y, 512, plankH);

    const bGrad = cbBCtx.createLinearGradient(0, y, 0, y + plankH);
    bGrad.addColorStop(0, '#c8c8c8');
    bGrad.addColorStop(0.85, '#929292');
    bGrad.addColorStop(1, '#202020');
    cbBCtx.fillStyle = bGrad;
    cbBCtx.fillRect(0, y, 512, plankH);
  }
  const clapboardMap = makeRepeatTexture(cbC, 2, 1.5, true);
  const clapboardBump = makeRepeatTexture(cbBC, 2, 1.5, false);

  // 7. Roof Shingles (Charcoal Slate & Warm Terracotta Tiles)
  const buildRoofTex = (
    baseRGB: [number, number, number],
    seed: number,
    rounded: boolean
  ) => {
    const [rc, rctx] = makeCanvas(512, 512);
    const [rbc, rbctx] = makeCanvas(512, 512);
    const rand = seededRandom(seed);
    rctx.fillStyle = `rgb(${baseRGB[0] - 18},${baseRGB[1] - 18},${baseRGB[2] - 18})`;
    rctx.fillRect(0, 0, 512, 512);
    rbctx.fillStyle = '#303030';
    rbctx.fillRect(0, 0, 512, 512);

    const rowH = 32;
    const tileW = 42.66;
    for (let row = 0; row < 16; row++) {
      const off = (row % 2) * (tileW / 2);
      for (let col = -1; col < 14; col++) {
        const x = col * tileW + off;
        const y = row * rowH;
        const d = (rand() - 0.5) * 24;
        rctx.fillStyle = `rgb(${Math.max(20, Math.round(baseRGB[0] + d))},${Math.max(20, Math.round(baseRGB[1] + d * 0.9))},${Math.max(20, Math.round(baseRGB[2] + d * 0.85))})`;
        rctx.beginPath();
        rctx.roundRect(x + 1.5, y + 1.5, tileW - 3, rowH - 2, rounded ? [3, 3, 14, 14] : 2);
        rctx.fill();
        rctx.fillStyle = 'rgba(0,0,0,0.28)';
        rctx.fillRect(x + 1.5, y + rowH - 3.5, tileW - 3, 3);

        const bv = 172 + Math.floor(rand() * 44);
        rbctx.fillStyle = `rgb(${bv},${bv},${bv})`;
        rbctx.fillRect(x + 2, y + 2, tileW - 4, rowH - 5);
      }
    }
    return {
      map: makeRepeatTexture(rc, 3.2, 2.2, true),
      bump: makeRepeatTexture(rbc, 3.2, 2.2, false)
    };
  };
  const slateRoofTex = buildRoofTex([56, 62, 72], 7701, false);
  const terracottaRoofTex = buildRoofTex([168, 86, 56], 7702, true);

  // 8. Striped Cream & Terracotta Canvas Awning
  const [awC, awCtx] = makeCanvas(512, 256);
  const stripeCount = 12;
  const sw = 512 / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    awCtx.fillStyle = i % 2 === 0 ? '#f4e8d2' : '#b84934';
    awCtx.fillRect(i * sw, 0, sw + 1, 256);
  }
  // Subtle woven canvas texture
  awCtx.fillStyle = 'rgba(40,22,12,0.06)';
  for (let y = 0; y < 256; y += 4) {
    awCtx.fillRect(0, y, 512, 1);
  }
  const awningMap = makeRepeatTexture(awC, 2.2, 1, true);

  // 9. Bakery Wooden Fascia Signboard (`MORNING ROAST · ARTISAN BAKERY`)
  const [bsC, bsCtx] = makeCanvas(1024, 224);
  bsCtx.fillStyle = '#2d1d14';
  bsCtx.fillRect(0, 0, 1024, 224);
  // Subtle brushed walnut grain
  for (let y = 0; y < 224; y += 3) {
    bsCtx.fillStyle = y % 6 === 0 ? 'rgba(255,220,180,0.035)' : 'rgba(0,0,0,0.12)';
    bsCtx.fillRect(0, y, 1024, 2);
  }
  // Double antique brass border
  bsCtx.strokeStyle = '#dfb476';
  bsCtx.lineWidth = 5;
  bsCtx.strokeRect(12, 12, 1000, 200);
  bsCtx.strokeStyle = 'rgba(223,180,118,0.45)';
  bsCtx.lineWidth = 2;
  bsCtx.strokeRect(22, 22, 980, 180);

  // Decorative coffee-bean & wheat emblems flanking title
  bsCtx.fillStyle = '#dfb476';
  for (const ex of [82, 942]) {
    bsCtx.beginPath();
    bsCtx.ellipse(ex, 112, 22, 14, -0.45, 0, Math.PI * 2);
    bsCtx.fill();
    bsCtx.strokeStyle = '#2d1d14';
    bsCtx.lineWidth = 3;
    bsCtx.beginPath();
    bsCtx.moveTo(ex - 14, 119);
    bsCtx.quadraticCurveTo(ex, 112, ex + 14, 105);
    bsCtx.stroke();
  }

  bsCtx.fillStyle = '#fbf1de';
  bsCtx.textAlign = 'center';
  bsCtx.textBaseline = 'middle';
  bsCtx.font = '700 66px Georgia, "Times New Roman", serif';
  bsCtx.fillText('MORNING ROAST', 512, 88);
  bsCtx.fillStyle = '#e5be84';
  bsCtx.font = '600 28px "Segoe UI", sans-serif';
  bsCtx.fillText('·  A R T I S A N   B A K E R Y  &  C A F É  ·', 512, 158);
  const bakerySignTex = new THREE.CanvasTexture(bsC);
  bakerySignTex.colorSpace = THREE.SRGBColorSpace;
  bakerySignTex.anisotropy = 8;

  // 10. Sidewalk A-Frame Chalkboard Menu
  const [cbmC, cbmCtx] = makeCanvas(384, 512);
  cbmCtx.fillStyle = '#202428';
  cbmCtx.fillRect(0, 0, 384, 512);
  // Subtle chalk smudge clouds
  const randChalk = seededRandom(7801);
  for (let i = 0; i < 650; i++) {
    cbmCtx.fillStyle = `rgba(240,242,245,${0.01 + randChalk() * 0.025})`;
    cbmCtx.beginPath();
    cbmCtx.arc(randChalk() * 384, randChalk() * 512, 4 + randChalk() * 14, 0, Math.PI * 2);
    cbmCtx.fill();
  }
  cbmCtx.strokeStyle = 'rgba(245, 236, 214, 0.78)';
  cbmCtx.lineWidth = 4;
  cbmCtx.strokeRect(18, 18, 348, 476);
  cbmCtx.setLineDash([7, 5]);
  cbmCtx.lineWidth = 2;
  cbmCtx.strokeStyle = 'rgba(235, 198, 134, 0.75)';
  cbmCtx.strokeRect(28, 28, 328, 456);
  cbmCtx.setLineDash([]);

  cbmCtx.textAlign = 'center';
  cbmCtx.fillStyle = '#f2cf94';
  cbmCtx.font = '700 32px Georgia, serif';
  cbmCtx.fillText('TODAY\'S FRESH', 192, 74);

  // Cute chalk coffee cup icon
  cbmCtx.strokeStyle = '#f6f0e4';
  cbmCtx.lineWidth = 3.5;
  cbmCtx.beginPath();
  cbmCtx.roundRect(156, 108, 64, 42, [4, 4, 18, 18]);
  cbmCtx.stroke();
  cbmCtx.beginPath();
  cbmCtx.arc(224, 128, 11, -Math.PI / 2, Math.PI / 2);
  cbmCtx.stroke();
  cbmCtx.beginPath();
  cbmCtx.moveTo(176, 98);
  cbmCtx.quadraticCurveTo(182, 88, 176, 80);
  cbmCtx.moveTo(198, 98);
  cbmCtx.quadraticCurveTo(204, 88, 198, 80);
  cbmCtx.stroke();

  cbmCtx.fillStyle = '#faf5ea';
  cbmCtx.font = '700 34px "Segoe UI", sans-serif';
  cbmCtx.fillText('ESPRESSO', 192, 212);
  cbmCtx.fillStyle = '#e7c288';
  cbmCtx.font = '600 22px "Segoe UI", sans-serif';
  cbmCtx.fillText('SINGLE ORIGIN · ¥28', 192, 246);

  cbmCtx.fillStyle = '#faf5ea';
  cbmCtx.font = '700 34px "Segoe UI", sans-serif';
  cbmCtx.fillText('CROISSANT', 192, 304);
  cbmCtx.fillStyle = '#e7c288';
  cbmCtx.font = '600 22px "Segoe UI", sans-serif';
  cbmCtx.fillText('FRENCH BUTTER · ¥22', 192, 338);

  cbmCtx.fillStyle = '#9fd4a3';
  cbmCtx.font = '700 34px "Segoe UI", sans-serif';
  cbmCtx.fillText('MATCHA', 192, 396);
  cbmCtx.fillStyle = '#e7c288';
  cbmCtx.font = '600 22px "Segoe UI", sans-serif';
  cbmCtx.fillText('UJI OAT LATTE · ¥32', 192, 430);

  cbmCtx.fillStyle = 'rgba(246, 238, 224, 0.72)';
  cbmCtx.font = '600 17px "Segoe UI", sans-serif';
  cbmCtx.fillText('OPEN DAILY  07:00 – 22:00', 192, 470);
  const chalkTex = new THREE.CanvasTexture(cbmC);
  chalkTex.colorSpace = THREE.SRGBColorSpace;
  chalkTex.anisotropy = 8;

  // 11. Cozy Warm Glowing Mullioned Townhouse Windows (3 variants with curtains, lamps & books!)
  const windowGlowMats: THREE.MeshStandardMaterial[] = [0, 1, 2].map((variant) => {
    const [wc, wctx] = makeCanvas(256, 384);
    const bgGrad = wctx.createLinearGradient(0, 0, 0, 384);
    if (variant === 0) {
      bgGrad.addColorStop(0, '#c8833e');
      bgGrad.addColorStop(0.55, '#f6be6c');
      bgGrad.addColorStop(1, '#ffe4a8');
    } else if (variant === 1) {
      bgGrad.addColorStop(0, '#b56e3a');
      bgGrad.addColorStop(0.5, '#f0ae5d');
      bgGrad.addColorStop(1, '#ffd998');
    } else {
      bgGrad.addColorStop(0, '#967058');
      bgGrad.addColorStop(0.55, '#e8b674');
      bgGrad.addColorStop(1, '#ffdfb0');
    }
    wctx.fillStyle = bgGrad;
    wctx.fillRect(0, 0, 256, 384);

    // Warm interior lamp glow orb
    const lampX = variant === 0 ? 156 : variant === 1 ? 104 : 128;
    const lampY = variant === 2 ? 120 : 250;
    const radGrad = wctx.createRadialGradient(lampX, lampY, 8, lampX, lampY, 118);
    radGrad.addColorStop(0, 'rgba(255, 252, 232, 0.95)');
    radGrad.addColorStop(0.42, 'rgba(255, 218, 145, 0.52)');
    radGrad.addColorStop(1, 'rgba(255, 190, 100, 0)');
    wctx.fillStyle = radGrad;
    wctx.fillRect(0, 0, 256, 384);

    // Cozy interior silhouette: lampshade or pendant + bookshelf + potted plant
    wctx.fillStyle = 'rgba(72, 42, 24, 0.55)';
    if (variant === 0) {
      // Table lamp silhouette on right
      wctx.fillRect(148, 256, 16, 62);
      wctx.beginPath();
      wctx.moveTo(124, 260);
      wctx.lineTo(188, 260);
      wctx.lineTo(174, 218);
      wctx.lineTo(138, 218);
      wctx.closePath();
      wctx.fill();
      // Bookshelf silhouette on left
      wctx.fillStyle = 'rgba(65, 36, 20, 0.34)';
      wctx.fillRect(22, 160, 72, 12);
      wctx.fillRect(22, 230, 72, 12);
    } else if (variant === 1) {
      // Pendant ceiling lamp + small plant on sill
      wctx.fillRect(102, 0, 4, 150);
      wctx.beginPath();
      wctx.arc(104, 162, 26, Math.PI, 0);
      wctx.fill();
      wctx.fillRect(160, 310, 34, 42);
      wctx.beginPath();
      wctx.arc(177, 294, 24, 0, Math.PI * 2);
      wctx.fill();
    } else {
      // Chandelier / globe + warm reading chair silhouette
      wctx.fillRect(126, 0, 4, 96);
      wctx.beginPath();
      wctx.arc(128, 118, 22, 0, Math.PI * 2);
      wctx.fillStyle = 'rgba(255, 248, 224, 0.9)';
      wctx.fill();
    }

    // Soft sheer side curtains
    wctx.fillStyle = 'rgba(92, 54, 34, 0.36)';
    wctx.beginPath();
    wctx.moveTo(0, 0);
    wctx.lineTo(62, 0);
    wctx.quadraticCurveTo(32, 175, 52, 384);
    wctx.lineTo(0, 384);
    wctx.closePath();
    wctx.fill();

    wctx.beginPath();
    wctx.moveTo(256, 0);
    wctx.lineTo(194, 0);
    wctx.quadraticCurveTo(224, 175, 204, 384);
    wctx.lineTo(256, 384);
    wctx.closePath();
    wctx.fill();

    // Crisp wooden muntin grid (2x3 panes)
    wctx.fillStyle = '#2d2118';
    wctx.fillRect(0, 0, 256, 12);
    wctx.fillRect(0, 372, 256, 12);
    wctx.fillRect(0, 0, 12, 384);
    wctx.fillRect(244, 0, 12, 384);
    wctx.fillRect(123, 0, 10, 384);
    wctx.fillRect(0, 124, 256, 10);
    wctx.fillRect(0, 252, 256, 10);

    const wTex = new THREE.CanvasTexture(wc);
    wTex.colorSpace = THREE.SRGBColorSpace;
    wTex.anisotropy = 4;

    return new THREE.MeshStandardMaterial({
      map: wTex,
      emissiveMap: wTex,
      emissive: new THREE.Color('#ffd394'),
      emissiveIntensity: 1.15,
      roughness: 0.24,
      metalness: 0.12
    });
  });

  // 12. Gabled Neighborhood Clock Dial Texture
  const [clkC, clkCtx] = makeCanvas(512, 512);
  clkCtx.fillStyle = '#f6eedc';
  clkCtx.beginPath();
  clkCtx.arc(256, 256, 252, 0, Math.PI * 2);
  clkCtx.fill();

  const dialGrad = clkCtx.createRadialGradient(256, 256, 30, 256, 256, 252);
  dialGrad.addColorStop(0, '#fffcf2');
  dialGrad.addColorStop(0.82, '#f0e2c2');
  dialGrad.addColorStop(1, '#cbb489');
  clkCtx.fillStyle = dialGrad;
  clkCtx.beginPath();
  clkCtx.arc(256, 256, 248, 0, Math.PI * 2);
  clkCtx.fill();

  // Outer minute track & ornate gold ring
  clkCtx.strokeStyle = '#251e18';
  clkCtx.lineWidth = 6;
  clkCtx.beginPath();
  clkCtx.arc(256, 256, 232, 0, Math.PI * 2);
  clkCtx.stroke();

  clkCtx.strokeStyle = '#b98f4a';
  clkCtx.lineWidth = 4;
  clkCtx.beginPath();
  clkCtx.arc(256, 256, 142, 0, Math.PI * 2);
  clkCtx.stroke();

  // 60 minute ticks
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const isHour = i % 5 === 0;
    const r0 = isHour ? 208 : 218;
    const r1 = 230;
    clkCtx.strokeStyle = '#251e18';
    clkCtx.lineWidth = isHour ? 6 : 2.5;
    clkCtx.beginPath();
    clkCtx.moveTo(256 + Math.cos(a) * r0, 256 + Math.sin(a) * r0);
    clkCtx.lineTo(256 + Math.cos(a) * r1, 256 + Math.sin(a) * r1);
    clkCtx.stroke();
  }

  // Crisp Roman numerals
  const numerals = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  clkCtx.fillStyle = '#1f1812';
  clkCtx.font = '700 38px Georgia, "Times New Roman", serif';
  clkCtx.textAlign = 'center';
  clkCtx.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const rx = 256 + Math.cos(a) * 176;
    const ry = 256 + Math.sin(a) * 176;
    clkCtx.fillText(numerals[i], rx, ry);
  }

  clkCtx.fillStyle = '#8b6834';
  clkCtx.font = '600 18px Georgia, serif';
  clkCtx.fillText('AURA SQUARE', 256, 332);
  const clockDialTex = new THREE.CanvasTexture(clkC);
  clockDialTex.colorSpace = THREE.SRGBColorSpace;
  clockDialTex.anisotropy = 8;

  // 13. Animated Fountain Water Caustic Ripple Texture
  const [watC, watCtx] = makeCanvas(256, 256);
  watCtx.fillStyle = '#2c7e8c';
  watCtx.fillRect(0, 0, 256, 256);
  const watGrad = watCtx.createRadialGradient(128, 128, 10, 128, 128, 128);
  watGrad.addColorStop(0, '#72d1dc');
  watGrad.addColorStop(0.55, '#3b96a6');
  watGrad.addColorStop(1, '#205d6c');
  watCtx.fillStyle = watGrad;
  watCtx.fillRect(0, 0, 256, 256);
  for (let r = 18; r <= 118; r += 16) {
    watCtx.strokeStyle = 'rgba(218, 248, 255, 0.34)';
    watCtx.lineWidth = 2.4;
    watCtx.beginPath();
    watCtx.arc(128, 128, r, 0, Math.PI * 2);
    watCtx.stroke();
  }
  const waterTex = new THREE.CanvasTexture(watC);
  waterTex.colorSpace = THREE.SRGBColorSpace;
  waterTex.wrapS = THREE.RepeatWrapping;
  waterTex.wrapT = THREE.RepeatWrapping;
  waterTex.center.set(0.5, 0.5);

  // Clone lib.ledWarm for town-controlled mood dimming without mutating the gym's shared ledWarm
  const edisonBulb = lib.ledWarm.clone();
  edisonBulb.color = new THREE.Color('#fff4dc');
  edisonBulb.emissive = new THREE.Color('#ffc46b');
  edisonBulb.emissiveIntensity = 2.4;
  edisonBulb.toneMapped = false;

  const lanternGlass = lib.ledWarm.clone();
  lanternGlass.color = new THREE.Color('#fff6e4');
  lanternGlass.emissive = new THREE.Color('#ffcb7e');
  lanternGlass.emissiveIntensity = 2.2;
  lanternGlass.toneMapped = false;

  const plinthAccent = lib.ledAmber.clone();
  plinthAccent.color = new THREE.Color('#ffdca2');
  plinthAccent.emissive = new THREE.Color('#eaa24a');
  plinthAccent.emissiveIntensity = 1.45;
  plinthAccent.toneMapped = false;

  return {
    cobblestone: new THREE.MeshStandardMaterial({
      map: cobMap,
      bumpMap: cobBump,
      bumpScale: 0.022,
      roughnessMap: cobRough,
      roughness: 0.84,
      metalness: 0.05
    }),
    herringboneBrick: new THREE.MeshStandardMaterial({
      map: herMap,
      bumpMap: herBump,
      bumpScale: 0.014,
      roughness: 0.82,
      metalness: 0.04
    }),
    sandstonePlinth: new THREE.MeshStandardMaterial({
      map: sandMap,
      bumpMap: sandBump,
      bumpScale: 0.016,
      roughness: 0.82,
      metalness: 0.05
    }),
    carvedGranite: new THREE.MeshStandardMaterial({
      color: '#a99f93',
      bumpMap: sandBump,
      bumpScale: 0.01,
      roughness: 0.78,
      metalness: 0.05
    }),
    warmLimestone: new THREE.MeshStandardMaterial({
      color: '#d6c8b0',
      bumpMap: creamPlasterTex.bump,
      bumpScale: 0.01,
      roughness: 0.8,
      metalness: 0.03
    }),
    creamPlaster: new THREE.MeshStandardMaterial({
      map: creamPlasterTex.map,
      bumpMap: creamPlasterTex.bump,
      bumpScale: 0.012,
      roughness: 0.86,
      metalness: 0.02
    }),
    ochrePlaster: new THREE.MeshStandardMaterial({
      map: ochrePlasterTex.map,
      bumpMap: ochrePlasterTex.bump,
      bumpScale: 0.012,
      roughness: 0.85,
      metalness: 0.02
    }),
    terracottaBrick: new THREE.MeshStandardMaterial({
      map: terracottaBrickMap,
      bumpMap: terracottaBrickBump,
      bumpScale: 0.018,
      roughness: 0.84,
      metalness: 0.03
    }),
    slateClapboard: new THREE.MeshStandardMaterial({
      map: clapboardMap,
      bumpMap: clapboardBump,
      bumpScale: 0.016,
      roughness: 0.72,
      metalness: 0.04
    }),
    slateRoof: new THREE.MeshStandardMaterial({
      map: slateRoofTex.map,
      bumpMap: slateRoofTex.bump,
      bumpScale: 0.024,
      roughness: 0.72,
      metalness: 0.1
    }),
    terracottaRoof: new THREE.MeshStandardMaterial({
      map: terracottaRoofTex.map,
      bumpMap: terracottaRoofTex.bump,
      bumpScale: 0.026,
      roughness: 0.78,
      metalness: 0.04
    }),
    cedarWood: new THREE.MeshStandardMaterial({
      color: '#9c673f',
      roughness: 0.62,
      metalness: 0.04
    }),
    darkTimber: new THREE.MeshStandardMaterial({
      color: '#342218',
      roughness: 0.64,
      metalness: 0.06
    }),
    wroughtIron: new THREE.MeshStandardMaterial({
      color: '#1b1e24',
      roughness: 0.42,
      metalness: 0.76
    }),
    sageShutter: new THREE.MeshStandardMaterial({
      color: '#526b5c',
      roughness: 0.66,
      metalness: 0.06
    }),
    navyShutter: new THREE.MeshStandardMaterial({
      color: '#2b3b4e',
      roughness: 0.64,
      metalness: 0.08
    }),
    awningStripe: new THREE.MeshStandardMaterial({
      map: awningMap,
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.DoubleSide
    }),
    bakerySign: new THREE.MeshStandardMaterial({
      map: bakerySignTex,
      emissiveMap: bakerySignTex,
      emissive: new THREE.Color('#ffdfa8'),
      emissiveIntensity: 0.42,
      roughness: 0.36,
      metalness: 0.14
    }),
    chalkboardMenu: new THREE.MeshStandardMaterial({
      map: chalkTex,
      roughness: 0.9,
      metalness: 0.02
    }),
    windowGlowMats,
    bakeryInteriorGlow: new THREE.MeshStandardMaterial({
      color: '#fff1d4',
      emissive: new THREE.Color('#ffbe66'),
      emissiveIntensity: 1.35,
      roughness: 0.35
    }),
    edisonBulb,
    lanternGlass,
    plinthAccent,
    clockDial: new THREE.MeshStandardMaterial({
      map: clockDialTex,
      emissiveMap: clockDialTex,
      emissive: new THREE.Color('#ffe4b2'),
      emissiveIntensity: 0.62,
      roughness: 0.3,
      metalness: 0.08
    }),
    vespaMint: new THREE.MeshStandardMaterial({
      color: '#88c5b1',
      roughness: 0.24,
      metalness: 0.22
    }),
    creamBike: new THREE.MeshStandardMaterial({
      color: '#f1e5cf',
      roughness: 0.28,
      metalness: 0.24
    }),
    tanLeather: new THREE.MeshStandardMaterial({
      color: '#8d532d',
      roughness: 0.54,
      metalness: 0.05
    }),
    postboxRed: new THREE.MeshStandardMaterial({
      color: '#b82428',
      roughness: 0.28,
      metalness: 0.32
    }),
    wicker: new THREE.MeshStandardMaterial({
      color: '#c29356',
      roughness: 0.88,
      metalness: 0.02
    }),
    porcelain: new THREE.MeshStandardMaterial({
      color: '#f7f4ee',
      roughness: 0.18,
      metalness: 0.08
    }),
    pastryGold: new THREE.MeshStandardMaterial({
      color: '#d48c3b',
      roughness: 0.58,
      metalness: 0.04
    }),
    waterSurface: new THREE.MeshStandardMaterial({
      map: waterTex,
      color: '#7cdbe6',
      emissive: new THREE.Color('#1c5563'),
      emissiveIntensity: 0.38,
      roughness: 0.12,
      metalness: 0.22,
      transparent: true,
      opacity: 0.9
    }),
    waterTex,
    waterStream: new THREE.MeshPhysicalMaterial({
      color: '#c8f4ff',
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.62,
      depthWrite: false
    }),
    sakuraPinkDark: new THREE.MeshStandardMaterial({
      color: '#df85a2',
      roughness: 0.72,
      metalness: 0.02
    }),
    sakuraPinkMid: new THREE.MeshStandardMaterial({
      color: '#f3adc4',
      roughness: 0.7,
      metalness: 0.02
    }),
    sakuraPinkLight: new THREE.MeshStandardMaterial({
      color: '#ffd7e4',
      roughness: 0.68,
      metalness: 0.02
    }),
    mapleCrimson: new THREE.MeshStandardMaterial({
      color: '#be4732',
      roughness: 0.72,
      metalness: 0.02
    }),
    mapleAmber: new THREE.MeshStandardMaterial({
      color: '#df7d35',
      roughness: 0.7,
      metalness: 0.02
    }),
    mapleGold: new THREE.MeshStandardMaterial({
      color: '#edb146',
      roughness: 0.68,
      metalness: 0.02
    }),
    hydrangeaBlue: new THREE.MeshStandardMaterial({
      color: '#6e8ee0',
      roughness: 0.74,
      metalness: 0.02
    }),
    hydrangeaViolet: new THREE.MeshStandardMaterial({
      color: '#8e7ed9',
      roughness: 0.74,
      metalness: 0.02
    }),
    hydrangeaCream: new THREE.MeshStandardMaterial({
      color: '#f1ead9',
      roughness: 0.72,
      metalness: 0.02
    }),
    soilDark: new THREE.MeshStandardMaterial({
      color: '#2c221b',
      roughness: 0.94,
      metalness: 0.02
    })
  };
}

/**
 * 1. Expanded Warm Sandstone & Timber Collector Diorama Plinth (43m × 35m),
 *    Non-Overlapping Herringbone Brick Sidewalks, Fan-Pattern Cobblestone Lanes,
 *    Carved Entrance Steps, Granite Curb Blocks & Cast-Iron Rain Grates.
 */
function buildDioramaGround(
  root: THREE.Group,
  tm: TownMaterials,
  lib: MaterialLibrary
): void {
  const ground = new THREE.Group();
  ground.name = 'TownDioramaPlinthAndPaving';

  const { outerW, outerD } = WORLD_BOUNDS; // 43.0 × 35.0
  const halfW = outerW / 2; // 21.5
  const halfD = outerD / 2; // 17.5

  // --- UNIFIED GRAND COLLECTOR DIORAMA BASE (y = -1.02 .. -0.37, strictly under gym plinth!) ---
  const shadowFoot = makeHorizontalBevel(
    outerW - 1.8,
    0.2,
    outerD - 1.8,
    0.28,
    0.025,
    lib.matteBlackMetal
  );
  shadowFoot.position.set(0, -0.92, 0);
  ground.add(shadowFoot);

  // Recessed smoked-timber reveal tier (y = -0.82 .. -0.69)
  const timberReveal = makeHorizontalBevel(
    outerW - 0.85,
    0.13,
    outerD - 0.85,
    0.2,
    0.016,
    tm.darkTimber
  );
  timberReveal.position.set(0, -0.755, 0);
  ground.add(timberReveal);

  // Subtle warm honey-amber glowing perimeter accent strip inside reveal
  const accentNS = createBeveledBox(outerW - 0.44, 0.056, 0.055, 0.008, 0.004);
  const accentEW = createBeveledBox(0.055, 0.056, outerD - 0.44, 0.008, 0.004);
  for (const sz of [-1, 1]) {
    const bar = new THREE.Mesh(accentNS, tm.plinthAccent);
    bar.position.set(0, -0.755, sz * (halfD - 0.24));
    ground.add(bar);
  }
  for (const sx of [-1, 1]) {
    const bar = new THREE.Mesh(accentEW, tm.plinthAccent);
    bar.position.set(sx * (halfW - 0.24), -0.755, 0);
    ground.add(bar);
  }

  // Brushed brass/bronze reflection collar directly above honey-amber reveal
  const brassCollar = makeHorizontalBevel(
    outerW - 0.26,
    0.022,
    outerD - 0.26,
    0.18,
    0.005,
    lib.champagneBrass
  );
  brassCollar.position.set(0, -0.679, 0);
  ground.add(brassCollar);

  // Unified warm dark-sandstone grand base slab (y = -0.668 .. -0.37)
  const unifiedBase = makeHorizontalBevel(
    outerW,
    0.298,
    outerD,
    0.16,
    0.024,
    tm.sandstonePlinth
  );
  unifiedBase.position.set(0, -0.519, 0);
  ground.add(unifiedBase);

  // --- OUTER STRUCTURAL SANDSTONE CHASSIS (y = -0.37 .. -0.13) STRICTLY OUTSIDE INNER CUTOUT ---
  // Inner cutout is x ∈ [-11.31, +11.31], z ∈ [-8.31, +8.31]. ZERO geometry enters it!
  const cutX = 11.31;
  const cutZ = 8.31;
  const chassisH = 0.24; // y = -0.37 .. -0.13

  const addChassisStrip = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const mesh = createWorldUVSlab(w, chassisH, d, cx, -0.13, cz, 8, 8, tm.sandstonePlinth);
    ground.add(mesh);
  };
  addChassisStrip(-halfW, halfW, cutZ, halfD); // South
  addChassisStrip(-halfW, halfW, -halfD, -cutZ); // North
  addChassisStrip(-halfW, -cutX, -cutZ, cutZ); // West
  addChassisStrip(cutX, halfW, -cutZ, cutZ); // East

  // Outer diorama perimeter hairline honey-amber inlay & beveled sandstone coping rim
  const rimLedNS = createBeveledBox(outerW - 0.14, 0.026, 0.024, 0.004, 0.002);
  const rimLedEW = createBeveledBox(0.024, 0.026, outerD - 0.14, 0.004, 0.002);
  for (const sz of [-1, 1]) {
    const r = new THREE.Mesh(rimLedNS, tm.plinthAccent);
    r.position.set(0, -0.245, sz * (halfD + 0.004));
    ground.add(r);
  }
  for (const sx of [-1, 1]) {
    const r = new THREE.Mesh(rimLedEW, tm.plinthAccent);
    r.position.set(sx * (halfW + 0.004), -0.245, 0);
    ground.add(r);
  }

  // Outer perimeter beveled stone border coping (framing [-21.3..21.3] × [-17.3..17.3])
  const borderW = 0.22;
  const borderH = 0.07; // y = -0.13 .. -0.06
  const borderNS = createBeveledBox(outerW, borderH, borderW, 0.012, 0.008);
  const borderEW = createBeveledBox(borderW, borderH, outerD - borderW * 2, 0.012, 0.008);
  for (const sz of [-1, 1]) {
    const b = new THREE.Mesh(borderNS, tm.carvedGranite);
    b.position.set(0, -0.095, sz * (halfD - borderW / 2));
    b.receiveShadow = true;
    ground.add(b);
  }
  for (const sx of [-1, 1]) {
    const b = new THREE.Mesh(borderEW, tm.carvedGranite);
    b.position.set(sx * (halfW - borderW / 2), -0.095, 0);
    b.receiveShadow = true;
    ground.add(b);
  }

  // --- NON-OVERLAPPING SURFACE PAVING ZONES ---
  const innerLimitX = halfW - borderW; // 21.28
  const innerLimitZ = halfD - borderW; // 17.28

  // A) Warm Herringbone Terracotta-Grey Brick Sidewalks (top at y = -0.02, bottom at -0.13)
  const addBrickZone = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const mesh = createWorldUVSlab(
      w,
      0.11,
      d,
      (minX + maxX) / 2,
      -0.02,
      (minZ + maxZ) / 2,
      2.6,
      2.6,
      tm.herringboneBrick
    );
    ground.add(mesh);
  };
  addBrickZone(-innerLimitX, 16.2, -innerLimitZ, -cutZ); // North townhouse terrace
  addBrickZone(-innerLimitX, -cutX, -cutZ, cutZ); // West bakery sidewalk & patio
  addBrickZone(cutX, 13.0, -cutZ, cutZ); // East gym promenade sidewalk
  addBrickZone(-innerLimitX, 13.0, cutZ, 10.2); // South gym front sidewalk & bakery patio

  // B) Procedural Fan-Pattern Cobblestone Lanes & Plaza (top at y = -0.10, bottom at -0.13)
  const addCobbleZone = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const mesh = createWorldUVSlab(
      w,
      0.03,
      d,
      (minX + maxX) / 2,
      -0.1,
      (minZ + maxZ) / 2,
      3.1,
      3.1,
      tm.cobblestone
    );
    ground.add(mesh);
  };
  addCobbleZone(-innerLimitX, innerLimitX, 10.2, innerLimitZ); // South cobblestone lane
  addCobbleZone(13.0, innerLimitX, -cutZ, 10.2); // East cobblestone plaza
  addCobbleZone(16.2, innerLimitX, -innerLimitZ, -cutZ); // North-East continuing town lane

  // --- CARVED STONE ENTRANCE STEPS OUTSIDE AURA CLUB FRONT DOOR (x ∈ [-8.0, -5.0], z: 8.31..9.5) ---
  const stepsGroup = new THREE.Group();
  // Upper stone threshold landing flush with gym basalt terrace (y = -0.002)
  const upperStep = makeHorizontalBevel(3.0, 0.045, 0.62, 0.025, 0.008, tm.warmLimestone);
  upperStep.position.set(-6.5, -0.022, 8.62);
  stepsGroup.add(upperStep);

  // Lower carved entrance tread stepping cleanly onto the brick sidewalk (z: 8.92..9.5)
  const lowerStep = makeHorizontalBevel(3.16, 0.032, 0.58, 0.025, 0.007, tm.carvedGranite);
  lowerStep.position.set(-6.5, -0.028, 9.21);
  stepsGroup.add(lowerStep);

  // Subtle inlaid warm brass nosing strip & cheek curbs flanking the steps
  const stepBrass = new THREE.Mesh(
    createBeveledBox(2.92, 0.008, 0.024, 0.002, 0.0015),
    lib.champagneBrass
  );
  stepBrass.position.set(-6.5, -0.001, 8.92);
  stepsGroup.add(stepBrass);

  for (const sx of [-8.06, -4.94]) {
    const cheek = makeHorizontalBevel(0.16, 0.095, 1.18, 0.02, 0.008, tm.carvedGranite);
    cheek.position.set(sx, 0.015, 8.9);
    stepsGroup.add(cheek);
  }

  // Curb crossing stone transition steps from brick sidewalk (y = -0.02) down to cobblestone lane (y = -0.10)
  const curbTread = makeHorizontalBevel(3.0, 0.055, 0.44, 0.02, 0.007, tm.carvedGranite);
  curbTread.position.set(-6.5, -0.085, 10.42);
  stepsGroup.add(curbTread);
  ground.add(stepsGroup);

  // --- LOW GRANITE CURB BLOCKS (InstancedMesh) & RECESSED RAIN-CHANNEL GRATES (InstancedMesh) ---
  const curbGeo = createBeveledBox(0.86, 0.105, 0.18, 0.014, 0.008);
  const curbTransforms: { x: number; y: number; z: number; rotY: number }[] = [];

  // South curb along z = 10.14 (skipping the x ∈ [-8.0, -5.0] entrance drop)
  for (let x = -20.8; x <= 12.6; x += 0.9) {
    if (x > -8.15 && x < -4.85) continue;
    curbTransforms.push({ x, y: -0.055, z: 10.14, rotY: 0 });
  }
  // East curb along x = 12.94
  for (let z = -7.85; z <= 9.75; z += 0.9) {
    curbTransforms.push({ x: 12.94, y: -0.055, z, rotY: Math.PI / 2 });
  }
  // North-East elbow curb along z = -8.36 (x: 13.4..15.8) and x = 16.14 (z: -16.8..-8.8)
  for (let x = 13.45; x <= 15.75; x += 0.9) {
    curbTransforms.push({ x, y: -0.055, z: -8.36, rotY: 0 });
  }
  for (let z = -16.8; z <= -8.75; z += 0.9) {
    curbTransforms.push({ x: 16.14, y: -0.055, z, rotY: Math.PI / 2 });
  }

  const curbMesh = new THREE.InstancedMesh(curbGeo, tm.carvedGranite, curbTransforms.length);
  const dummy = new THREE.Object3D();
  curbTransforms.forEach((c, idx) => {
    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set(0, c.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    curbMesh.setMatrixAt(idx, dummy.matrix);
  });
  curbMesh.instanceMatrix.needsUpdate = true;
  curbMesh.castShadow = true;
  curbMesh.receiveShadow = true;
  ground.add(curbMesh);

  // Recessed Cast-Iron Slotted Rain-Channel Grates hugging the cobblestone gutter
  const gratePositions: { x: number; z: number; rotY: number }[] = [
    { x: -16.8, z: 10.42, rotY: 0 },
    { x: -10.8, z: 10.42, rotY: 0 },
    { x: -2.2, z: 10.42, rotY: 0 },
    { x: 4.8, z: 10.42, rotY: 0 },
    { x: 10.6, z: 10.42, rotY: 0 },
    { x: 13.22, z: 7.4, rotY: Math.PI / 2 },
    { x: 13.22, z: 1.4, rotY: Math.PI / 2 },
    { x: 13.22, z: -4.8, rotY: Math.PI / 2 },
    { x: 16.42, z: -12.6, rotY: Math.PI / 2 }
  ];
  const grateFrameGeo = createBeveledBox(0.76, 0.018, 0.24, 0.006, 0.003);
  const grateSlotGeo = new THREE.BoxGeometry(0.036, 0.014, 0.18);
  const grateFrames = new THREE.InstancedMesh(grateFrameGeo, tm.wroughtIron, gratePositions.length);
  const grateBars = new THREE.InstancedMesh(grateSlotGeo, lib.obsidianSteel, gratePositions.length * 7);

  let barIdx = 0;
  gratePositions.forEach((gp, idx) => {
    dummy.position.set(gp.x, -0.098, gp.z);
    dummy.rotation.set(0, gp.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    grateFrames.setMatrixAt(idx, dummy.matrix);

    for (let s = -3; s <= 3; s++) {
      const off = s * 0.094;
      const dx = Math.cos(gp.rotY) * off;
      const dz = -Math.sin(gp.rotY) * off;
      dummy.position.set(gp.x + dx, -0.093, gp.z + dz);
      dummy.rotation.set(0, gp.rotY, 0);
      dummy.updateMatrix();
      grateBars.setMatrixAt(barIdx++, dummy.matrix);
    }
  });
  grateFrames.instanceMatrix.needsUpdate = true;
  grateBars.instanceMatrix.needsUpdate = true;
  grateFrames.receiveShadow = true;
  grateBars.receiveShadow = true;
  ground.add(grateFrames, grateBars);

  root.add(ground);
}

/**
 * Helper: Creates a warm brass vintage gooseneck sign downlight
 */
function createGooseneckLamp(tm: TownMaterials, lib: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.025, 12), lib.champagneBrass);
  base.rotation.x = Math.PI / 2;
  g.add(base);

  const neck = createTubeStrut(
    [
      [0, 0, 0],
      [0, 0.08, 0.14],
      [0, 0.11, 0.28],
      [0, 0.02, 0.34]
    ],
    0.011,
    lib.champagneBrass,
    14,
    8
  );
  g.add(neck);

  const shade = new THREE.Mesh(
    new THREE.ConeGeometry(0.09, 0.08, 16, 1, true),
    tm.wroughtIron
  );
  shade.position.set(0, -0.01, 0.34);
  g.add(shade);

  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), tm.edisonBulb);
  bulb.position.set(0, -0.03, 0.34);
  g.add(bulb);
  return g;
}

/**
 * 2. West Flank Artisan Coffee & Bakery Corner Shop (`MORNING ROAST · BAKERY`)
 *    Footprint: x ∈ [-20.4, -12.6] (7.8m), z ∈ [-2.5, +6.8] (9.3m), base y = -0.02.
 */
function buildBakeryShop(
  root: THREE.Group,
  colliders: ColliderBox[],
  tm: TownMaterials,
  lib: MaterialLibrary
): void {
  const bakery = new THREE.Group();
  bakery.name = 'MorningRoastBakery';

  const baseY = -0.02;
  const cx = -16.5;
  const cz = 2.15;
  const w = 7.8; // x: -20.4 .. -12.6
  const d = 9.3; // z: -2.5 .. +6.8
  const wallH = 4.32;

  // --- Stone Wainscot Base + Open-Bay Ground Floor + Cream Lime-Plaster Upper Story ---
  const wainscotH = 0.94;
  const wainscot = new THREE.Mesh(
    createBeveledBox(w + 0.08, wainscotH, d + 0.08, 0.04, 0.014),
    tm.sandstonePlinth
  );
  wainscot.position.set(cx, baseY + wainscotH / 2, cz);
  bakery.add(wainscot);

  const wainscotCap = makeHorizontalBevel(w + 0.16, 0.075, d + 0.16, 0.03, 0.01, tm.warmLimestone);
  wainscotCap.position.set(cx, baseY + wainscotH + 0.035, cz);
  bakery.add(wainscotCap);

  // Ground-floor recessed cream-plaster core (leaving real open 3D recessed alcoves on East & South!)
  const shopBandH = 1.92; // y: baseY + 0.94 .. baseY + 2.86
  const recessedCoreW = w - 0.86;
  const recessedCoreD = d - 0.86;
  const groundCore = new THREE.Mesh(
    createBeveledBox(recessedCoreW, shopBandH, recessedCoreD, 0.02, 0.008),
    tm.creamPlaster
  );
  groundCore.position.set(cx - 0.42, baseY + wainscotH + shopBandH / 2, cz - 0.42);
  bakery.add(groundCore);

  // Solid East-side & South-side framing corner piers cleanly meeting shopfront bays & door (zero gaps!)
  const cornerPierNE = new THREE.Mesh(
    createBeveledBox(0.95, shopBandH, 2.15, 0.02, 0.008),
    tm.creamPlaster
  );
  cornerPierNE.position.set(cx + w / 2 - 0.47, baseY + wainscotH + shopBandH / 2, cz - d / 2 + 1.075);
  bakery.add(cornerPierNE);

  const cornerPierSE = new THREE.Mesh(
    createBeveledBox(0.95, shopBandH, 1.82, 0.02, 0.008),
    tm.creamPlaster
  );
  cornerPierSE.position.set(cx + w / 2 - 0.47, baseY + wainscotH + shopBandH / 2, cz + d / 2 - 0.91);
  bakery.add(cornerPierSE);

  const cornerPierSW = new THREE.Mesh(
    createBeveledBox(1.16, shopBandH, 0.95, 0.02, 0.008),
    tm.creamPlaster
  );
  cornerPierSW.position.set(cx - w / 2 + 0.58, baseY + wainscotH + shopBandH / 2, cz + d / 2 - 0.47);
  bakery.add(cornerPierSW);

  const midSouthPier = new THREE.Mesh(
    createBeveledBox(1.18, shopBandH, 0.95, 0.02, 0.008),
    tm.creamPlaster
  );
  midSouthPier.position.set(-15.44, baseY + wainscotH + shopBandH / 2, cz + d / 2 - 0.47);
  bakery.add(midSouthPier);

  // Full-footprint upper cream lime-plaster attic band (y: baseY + 2.86 .. baseY + wallH)
  const upperBandH = wallH - (wainscotH + shopBandH);
  const upperShell = new THREE.Mesh(
    createBeveledBox(w, upperBandH, d, 0.03, 0.012),
    tm.creamPlaster
  );
  upperShell.position.set(cx, baseY + wainscotH + shopBandH + upperBandH / 2, cz);
  bakery.add(upperShell);

  // --- Exposed Dark Smoked-Timber Half-Timbering & Corner Posts ---
  const postGeo = createBeveledBox(0.22, wallH + 0.04, 0.22, 0.01, 0.006);
  for (const px of [cx - w / 2, cx + w / 2]) {
    for (const pz of [cz - d / 2, cz + d / 2]) {
      const p = new THREE.Mesh(postGeo, tm.darkTimber);
      p.position.set(px, baseY + wallH / 2, pz);
      bakery.add(p);
    }
  }
  // Horizontal timber stringcourses at y = 2.88 and eave plate y = 4.26
  const beltNS = createBeveledBox(w + 0.12, 0.16, 0.14, 0.01, 0.005);
  const beltEW = createBeveledBox(0.14, 0.16, d + 0.12, 0.01, 0.005);
  for (const by of [baseY + 2.86, baseY + wallH - 0.06]) {
    for (const sz of [-1, 1]) {
      const b = new THREE.Mesh(beltNS, tm.darkTimber);
      b.position.set(cx, by, cz + sz * (d / 2 + 0.02));
      bakery.add(b);
    }
    for (const sx of [-1, 1]) {
      const b = new THREE.Mesh(beltEW, tm.darkTimber);
      b.position.set(cx + sx * (w / 2 + 0.02), by, cz);
      bakery.add(b);
    }
  }

  // Vertical upper half-timbering mullions & diagonal knee braces on East & South faces
  const upperStudH = wallH - 2.94;
  for (const ez of [-1.2, 0.9, 3.0, 5.1]) {
    const stud = new THREE.Mesh(
      createBeveledBox(0.1, upperStudH, 0.12, 0.006, 0.004),
      tm.darkTimber
    );
    stud.position.set(cx + w / 2 + 0.02, baseY + 2.94 + upperStudH / 2, ez);
    bakery.add(stud);
  }
  for (const sx of [-19.0, -17.3, -15.7, -14.0]) {
    const stud = new THREE.Mesh(
      createBeveledBox(0.12, upperStudH, 0.1, 0.006, 0.004),
      tm.darkTimber
    );
    stud.position.set(sx, baseY + 2.94 + upperStudH / 2, cz + d / 2 + 0.02);
    bakery.add(stud);
  }

  // --- Pitched Charcoal-Slate Gabled Roof (ridge along Z at x = -16.5, rising to y = 6.72) ---
  const eaveY = baseY + wallH; // 4.30
  const roofRise = 2.42;
  const overhangX = 0.62;
  const overhangZ = 0.56;
  const halfSpanX = w / 2 + overhangX; // 4.52
  const slopeLen = Math.hypot(halfSpanX, roofRise);
  const slopeAngle = Math.atan2(roofRise, halfSpanX);
  const roofLenZ = d + overhangZ * 2; // 10.42

  for (const side of [-1, 1]) {
    const roofSlab = new THREE.Mesh(
      createBeveledBox(slopeLen + 0.12, 0.17, roofLenZ, 0.015, 0.008),
      tm.slateRoof
    );
    roofSlab.position.set(
      cx + side * (halfSpanX / 2),
      eaveY + roofRise / 2 + 0.04,
      cz
    );
    roofSlab.rotation.z = -side * slopeAngle;
    bakery.add(roofSlab);
  }

  // Triangular cream-plaster & timber-framed gable ends (South & North)
  for (const sz of [-1, 1]) {
    const gable = createGableTriangle(w, roofRise - 0.08, 0.28, tm.creamPlaster);
    gable.position.set(cx, eaveY - 0.02, cz + sz * (d / 2 - 0.14));
    bakery.add(gable);

    // Timber bargeboards along gable slopes
    for (const side of [-1, 1]) {
      const barge = new THREE.Mesh(
        createBeveledBox(slopeLen + 0.12, 0.19, 0.1, 0.008, 0.004),
        tm.darkTimber
      );
      barge.position.set(
        cx + side * (halfSpanX / 2),
        eaveY + roofRise / 2 + 0.04,
        cz + sz * (d / 2 + overhangZ - 0.03)
      );
      barge.rotation.z = -side * slopeAngle;
      bakery.add(barge);
    }

    // Charming gable king-post & round attic bullseye window on South gable
    const kingPost = new THREE.Mesh(
      createBeveledBox(0.14, roofRise - 0.25, 0.12, 0.008, 0.004),
      tm.darkTimber
    );
    kingPost.position.set(cx, eaveY + (roofRise - 0.25) / 2, cz + sz * (d / 2 + 0.01));
    bakery.add(kingPost);
  }

  // South attic warm glowing circular oculus window
  const oculusRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.065, 10, 24),
    tm.darkTimber
  );
  oculusRim.position.set(cx, eaveY + 1.05, cz + d / 2 + 0.04);
  bakery.add(oculusRim);
  const oculusPane = new THREE.Mesh(
    new THREE.CircleGeometry(0.43, 24),
    tm.windowGlowMats[0]
  );
  oculusPane.position.set(cx, eaveY + 1.05, cz + d / 2 + 0.03);
  bakery.add(oculusPane);

  // Dark zinc ridge cap & exposed carved rafter tails (InstancedMesh)
  const ridgeCap = new THREE.Mesh(
    createBeveledBox(0.28, 0.18, roofLenZ + 0.1, 0.04, 0.01),
    tm.wroughtIron
  );
  ridgeCap.position.set(cx, eaveY + roofRise + 0.1, cz);
  bakery.add(ridgeCap);

  const rafterGeo = createBeveledBox(0.68, 0.1, 0.08, 0.006, 0.003);
  const rafterCountPerSide = 14;
  const rafters = new THREE.InstancedMesh(rafterGeo, tm.darkTimber, rafterCountPerSide * 2);
  const dummy = new THREE.Object3D();
  let rIdx = 0;
  for (const side of [-1, 1]) {
    for (let i = 0; i < rafterCountPerSide; i++) {
      const rz = cz - d / 2 - 0.2 + (i / (rafterCountPerSide - 1)) * (d + 0.4);
      dummy.position.set(cx + side * (w / 2 + 0.26), eaveY - 0.06, rz);
      dummy.rotation.set(0, 0, -side * slopeAngle);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      rafters.setMatrixAt(rIdx++, dummy.matrix);
    }
  }
  rafters.instanceMatrix.needsUpdate = true;
  bakery.add(rafters);

  // --- Cute East-Facing Dormer Window on Roof Slope (cleanly above main roof line!) ---
  const dormer = new THREE.Group();
  dormer.position.set(cx + 2.05, eaveY + 1.52, cz + 0.15);
  const dormerBody = new THREE.Mesh(
    createBeveledBox(1.6, 1.08, 1.32, 0.02, 0.008),
    tm.creamPlaster
  );
  dormer.add(dormerBody);
  // Dormer pitched slate rooflet
  for (const side of [-1, 1]) {
    const dSlope = new THREE.Mesh(
      createBeveledBox(1.86, 0.1, 0.94, 0.008, 0.004),
      tm.slateRoof
    );
    dSlope.position.set(0.06, 0.72, side * 0.36);
    dSlope.rotation.x = side * 0.56;
    dormer.add(dSlope);
  }
  const dGable = createGableTriangle(1.32, 0.44, 0.12, tm.creamPlaster);
  dGable.rotation.y = Math.PI / 2;
  dGable.position.set(0.75, 0.52, 0);
  dormer.add(dGable);

  const dFrame = new THREE.Mesh(createBeveledBox(0.08, 0.92, 0.96, 0.008, 0.004), tm.darkTimber);
  dFrame.position.set(0.78, 0.0, 0);
  dormer.add(dFrame);
  const dWindow = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.82), tm.windowGlowMats[1]);
  dWindow.rotation.y = Math.PI / 2;
  dWindow.position.set(0.826, 0.0, 0);
  dormer.add(dWindow);
  // Tiny dormer flower box
  const dBox = new THREE.Mesh(createBeveledBox(0.24, 0.18, 0.98, 0.01, 0.004), tm.cedarWood);
  dBox.position.set(0.89, -0.49, 0);
  dormer.add(dBox);
  const dFlowerGeo = new THREE.IcosahedronGeometry(0.09, 0);
  for (let i = -2; i <= 2; i++) {
    const f = new THREE.Mesh(dFlowerGeo, i % 2 === 0 ? tm.sakuraPinkMid : tm.hydrangeaCream);
    f.position.set(0.91, -0.36, i * 0.18);
    dormer.add(f);
  }
  bakery.add(dormer);

  // --- Artisan Terracotta Brick Chimney with Clay Pots ---
  const chimney = new THREE.Group();
  chimney.position.set(-18.55, eaveY + 1.0, 0.55);
  const stack = new THREE.Mesh(
    createBeveledBox(0.95, 2.35, 0.95, 0.02, 0.01),
    tm.terracottaBrick
  );
  stack.position.y = 1.15;
  chimney.add(stack);
  const crown = makeHorizontalBevel(1.12, 0.16, 1.12, 0.02, 0.01, tm.carvedGranite);
  crown.position.y = 2.34;
  chimney.add(crown);
  for (const oz of [-0.22, 0.22]) {
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.14, 0.36, 14),
      tm.terracottaRoof
    );
    pot.position.set(0, 2.58, oz);
    chimney.add(pot);
  }
  bakery.add(chimney);

  // --- WARM GLOWING MULTI-PANE SHOPFRONT WINDOWS WITH COZY VISIBLE 3D BAKERY INTERIOR ---
  // East Shopfront Display Alcove (facing AURA CLUB, x = -12.6, z: -0.9..+4.9)
  const buildShopfrontBay = (
    posX: number,
    posZ: number,
    bayWidth: number,
    rotY: number
  ) => {
    const bay = new THREE.Group();
    bay.position.set(posX, baseY + 0.94, posZ);
    bay.rotation.y = rotY;

    const bayH = 1.82;
    const bayDepth = 0.62;

    // Warm sunlit/glowing interior back wall
    const backWall = new THREE.Mesh(
      new THREE.PlaneGeometry(bayWidth - 0.14, bayH - 0.1),
      tm.bakeryInteriorGlow
    );
    backWall.position.set(0, bayH / 2, -bayDepth + 0.04);
    bay.add(backWall);

    // Interior smoked-oak pastry counter & 2-tier glass cake display
    const counter = new THREE.Mesh(
      createBeveledBox(bayWidth - 0.28, 0.44, 0.44, 0.01, 0.005),
      tm.cedarWood
    );
    counter.position.set(0, 0.22, -0.34);
    bay.add(counter);

    const displayShelf = new THREE.Mesh(
      createBeveledBox(bayWidth - 0.42, 0.03, 0.32, 0.004, 0.002),
      tm.porcelain
    );
    displayShelf.position.set(0, 0.58, -0.34);
    bay.add(displayShelf);

    // Golden pastries & croissants arranged on tiered platters
    const pastryCount = Math.max(4, Math.floor(bayWidth * 2.2));
    for (let i = 0; i < pastryCount; i++) {
      const px = -(bayWidth - 0.7) / 2 + (i / (pastryCount - 1)) * (bayWidth - 0.7);
      const plate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.09, 0.02, 12),
        tm.porcelain
      );
      plate.position.set(px, 0.46, -0.3);
      bay.add(plate);
      const croissant = new THREE.Mesh(
        new THREE.TorusGeometry(0.055, 0.026, 8, 12, Math.PI * 1.15),
        tm.pastryGold
      );
      croissant.rotation.x = Math.PI / 2;
      croissant.position.set(px, 0.49, -0.3);
      bay.add(croissant);

      if (i % 2 === 0) {
        const cake = new THREE.Mesh(
          new THREE.CylinderGeometry(0.075, 0.08, 0.09, 12),
          tm.sakuraPinkLight
        );
        cake.position.set(px, 0.64, -0.34);
        bay.add(cake);
      }
    }

    // Hanging warm glowing pendant globes inside the bakery window
    const globeCount = Math.max(2, Math.round(bayWidth / 1.4));
    for (let i = 0; i < globeCount; i++) {
      const gx = -(bayWidth - 0.9) / 2 + (i / Math.max(1, globeCount - 1)) * (bayWidth - 0.9);
      const cord = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.008, 0.42, 8),
        tm.wroughtIron
      );
      cord.position.set(gx, bayH - 0.24, -0.26);
      bay.add(cord);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 12), tm.edisonBulb);
      globe.position.set(gx, bayH - 0.48, -0.26);
      bay.add(globe);
    }

    // Exterior dark-timber shopfront framing & crisp wooden muntins
    const frameThick = 0.09;
    const topBar = new THREE.Mesh(
      createBeveledBox(bayWidth + 0.12, frameThick, 0.14, 0.008, 0.004),
      tm.darkTimber
    );
    topBar.position.set(0, bayH, 0.02);
    bay.add(topBar);
    const botSill = new THREE.Mesh(
      createBeveledBox(bayWidth + 0.18, 0.11, 0.22, 0.01, 0.005),
      tm.darkTimber
    );
    botSill.position.set(0, 0, 0.05);
    bay.add(botSill);

    const verticalPanes = Math.max(3, Math.round(bayWidth / 1.1));
    for (let i = 0; i <= verticalPanes; i++) {
      const mx = -bayWidth / 2 + (i / verticalPanes) * bayWidth;
      const isEdge = i === 0 || i === verticalPanes;
      const mullion = new THREE.Mesh(
        createBeveledBox(isEdge ? 0.1 : 0.048, bayH, isEdge ? 0.14 : 0.07, 0.004, 0.002),
        tm.darkTimber
      );
      mullion.position.set(mx, bayH / 2, 0.02);
      bay.add(mullion);
    }
    // Horizontal transom muntin bar
    const transom = new THREE.Mesh(
      createBeveledBox(bayWidth, 0.046, 0.07, 0.004, 0.002),
      tm.darkTimber
    );
    transom.position.set(0, bayH * 0.72, 0.02);
    bay.add(transom);

    // Subtle reflective shopfront glass pane
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(bayWidth - 0.08, bayH - 0.08),
      lib.curtainGlass
    );
    glass.position.set(0, bayH / 2, 0.015);
    bay.add(glass);

    bakery.add(bay);
  };

  // East facade main panoramic pastry display window (facing +X, cleanly framed between NE & SE piers)
  buildShopfrontBay(cx + w / 2 + 0.01, cz + 0.18, 5.5, Math.PI / 2);
  // South facade corner window (facing +Z, west of mid-South pier)
  buildShopfrontBay(-17.65, cz + d / 2 + 0.01, 3.3, 0);

  // Cozy Bakery Corner Entrance Door (South facade, x = -14.1, z = 6.82)
  const doorGroup = new THREE.Group();
  doorGroup.position.set(-14.15, baseY, cz + d / 2 + 0.02);
  const doorFrame = new THREE.Mesh(
    createBeveledBox(1.48, 2.74, 0.18, 0.012, 0.006),
    tm.darkTimber
  );
  doorFrame.position.y = 1.37;
  doorGroup.add(doorFrame);
  const doorLeaf = new THREE.Mesh(
    createBeveledBox(1.26, 2.48, 0.09, 0.008, 0.004),
    tm.cedarWood
  );
  doorLeaf.position.set(0, 1.26, 0.04);
  doorGroup.add(doorLeaf);
  const doorWindow = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 1.22), tm.bakeryInteriorGlow);
  doorWindow.position.set(0, 1.66, 0.092);
  doorGroup.add(doorWindow);
  const doorHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 0.34, 10),
    lib.champagneBrass
  );
  doorHandle.position.set(0.48, 1.12, 0.12);
  doorGroup.add(doorHandle);
  const doorKick = new THREE.Mesh(
    createBeveledBox(1.2, 0.22, 0.02, 0.003, 0.002),
    lib.champagneBrass
  );
  doorKick.position.set(0, 0.14, 0.095);
  doorGroup.add(doorKick);
  bakery.add(doorGroup);

  // --- STRIPED CREAM-AND-TERRACOTTA SCALLOPED CANVAS AWNINGS ---
  const buildScallopedAwning = (
    width: number,
    projection: number,
    posX: number,
    posY: number,
    posZ: number,
    rotY: number
  ) => {
    const aw = new THREE.Group();
    aw.position.set(posX, posY, posZ);
    aw.rotation.y = rotY;

    const drop = 0.44;
    const slopeLen = Math.hypot(projection, drop);
    const slopeAng = Math.atan2(drop, projection);

    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(width, 0.04, slopeLen),
      tm.awningStripe
    );
    canopy.position.set(0, -drop / 2, projection / 2);
    canopy.rotation.x = slopeAng;
    aw.add(canopy);

    // Scalloped hanging valance along front lip (clean downward semicircular tabs)
    const scallopCount = Math.max(8, Math.round(width / 0.32));
    const sw = width / scallopCount;
    const tabShape = new THREE.Shape();
    tabShape.moveTo(-sw * 0.48, 0);
    tabShape.absarc(0, 0, sw * 0.48, Math.PI, Math.PI * 2, false);
    tabShape.closePath();
    const tabGeo = new THREE.ExtrudeGeometry(tabShape, {
      depth: 0.03,
      bevelEnabled: false,
      curveSegments: 10
    });
    tabGeo.translate(0, 0, -0.015);

    for (let i = 0; i < scallopCount; i++) {
      const sx = -width / 2 + (i + 0.5) * sw;
      const tab = new THREE.Mesh(
        tabGeo,
        i % 2 === 0 ? tm.porcelain : tm.terracottaRoof
      );
      tab.position.set(sx, -drop - 0.01, projection);
      aw.add(tab);
    }

    // Wrought-iron support arms
    for (const sx of [-width / 2 + 0.25, 0, width / 2 - 0.25]) {
      const arm = createTubeStrut(
        [
          [sx, -drop - 0.26, 0.02],
          [sx, -drop - 0.14, projection * 0.55],
          [sx, -drop + 0.02, projection - 0.04]
        ],
        0.016,
        tm.wroughtIron,
        10,
        8
      );
      aw.add(arm);
    }

    bakery.add(aw);
  };

  // South shopfront awning (projects +1.22m over bakery café patio)
  buildScallopedAwning(6.6, 1.22, cx + 0.1, baseY + 2.9, cz + d / 2 + 0.04, 0);
  // East shopfront awning (projects +0.94m cleanly inside x = -11.64, never entering gym!)
  buildScallopedAwning(6.2, 0.94, cx + w / 2 + 0.04, baseY + 2.9, cz + 0.2, Math.PI / 2);

  // --- CRISP WOODEN FASCIA SIGNBOARDS (`MORNING ROAST · ARTISAN BAKERY`) + GOOSENECK LAMPS ---
  const buildFasciaSign = (posX: number, posY: number, posZ: number, rotY: number) => {
    const sg = new THREE.Group();
    sg.position.set(posX, posY, posZ);
    sg.rotation.y = rotY;

    const board = new THREE.Mesh(
      createBeveledBox(4.35, 0.86, 0.12, 0.02, 0.008),
      tm.darkTimber
    );
    sg.add(board);

    const face = new THREE.Mesh(new THREE.PlaneGeometry(4.18, 0.74), tm.bakerySign);
    face.position.z = 0.064;
    sg.add(face);

    for (const lx of [-1.45, 0, 1.45]) {
      const lamp = createGooseneckLamp(tm, lib);
      lamp.position.set(lx, 0.46, 0.04);
      sg.add(lamp);
    }
    bakery.add(sg);
  };
  buildFasciaSign(cx + 0.1, baseY + 3.44, cz + d / 2 + 0.08, 0);
  buildFasciaSign(cx + w / 2 + 0.08, baseY + 3.44, cz + 0.2, Math.PI / 2);

  // --- SIDEWALK A-FRAME WOODEN CHALKBOARD MENU (`ESPRESSO · CROISSANT · MATCHA`) ---
  const aFrame = new THREE.Group();
  aFrame.position.set(-12.35, baseY, 7.65);
  aFrame.rotation.y = 0.56;

  for (const side of [-1, 1]) {
    const panel = new THREE.Group();
    panel.position.set(0, 0.48, side * 0.2);
    panel.rotation.x = side * -0.22;

    const woodFrame = new THREE.Mesh(
      createBeveledBox(0.64, 0.96, 0.045, 0.012, 0.005),
      tm.cedarWood
    );
    panel.add(woodFrame);

    const chalk = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.76), tm.chalkboardMenu);
    chalk.position.z = side * 0.025;
    if (side < 0) chalk.rotation.y = Math.PI;
    panel.add(chalk);

    aFrame.add(panel);
  }
  // Brass hinge rod & chain tether
  const hinge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.66, 8),
    lib.champagneBrass
  );
  hinge.rotation.z = Math.PI / 2;
  hinge.position.y = 0.94;
  aFrame.add(hinge);
  bakery.add(aFrame);

  // --- 3 OUTDOOR ROUND BISTRO TABLES & SCULPTED WROUGHT-IRON CHAIRS ---
  const bistroCoords: { x: number; z: number; rot: number }[] = [
    { x: -16.75, z: 8.85, rot: 0.25 },
    { x: -14.95, z: 9.2, rot: -0.35 },
    { x: -13.25, z: 8.65, rot: 0.48 }
  ];

  const createBistroChair = () => {
    const ch = new THREE.Group();
    // Contoured circular seat cushion
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.035, 18), tm.cedarWood);
    seat.position.y = 0.45;
    ch.add(seat);
    // 4 gracefully splayed wrought-iron legs
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = createTubeStrut(
        [
          [Math.cos(a) * 0.17, 0.44, Math.sin(a) * 0.17],
          [Math.cos(a) * 0.21, 0.22, Math.sin(a) * 0.21],
          [Math.cos(a) * 0.23, 0.0, Math.sin(a) * 0.23]
        ],
        0.011,
        tm.wroughtIron,
        8,
        6
      );
      ch.add(leg);
    }
    // Sculpted curved iron hoop backrest
    const hoop = createTubeStrut(
      [
        [-0.17, 0.45, -0.14],
        [-0.19, 0.72, -0.19],
        [-0.12, 0.88, -0.21],
        [0, 0.91, -0.22],
        [0.12, 0.88, -0.21],
        [0.19, 0.72, -0.19],
        [0.17, 0.45, -0.14]
      ],
      0.012,
      tm.wroughtIron,
      18,
      7
    );
    ch.add(hoop);
    // Center decorative heart/scroll spine
    const spine = createTubeStrut(
      [
        [0, 0.46, -0.16],
        [0, 0.68, -0.2],
        [0, 0.89, -0.21]
      ],
      0.009,
      tm.wroughtIron,
      8,
      6
    );
    ch.add(spine);
    return ch;
  };

  bistroCoords.forEach((bc, idx) => {
    const set = new THREE.Group();
    set.position.set(bc.x, baseY, bc.z);
    set.rotation.y = bc.rot;

    // Cast-iron scrolled tripod pedestal
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.044, 0.71, 14),
      tm.wroughtIron
    );
    column.position.y = 0.36;
    set.add(column);
    for (let f = 0; f < 3; f++) {
      const a = (f / 3) * Math.PI * 2;
      const foot = createTubeStrut(
        [
          [Math.cos(a) * 0.04, 0.14, Math.sin(a) * 0.04],
          [Math.cos(a) * 0.18, 0.08, Math.sin(a) * 0.18],
          [Math.cos(a) * 0.28, 0.015, Math.sin(a) * 0.28]
        ],
        0.016,
        tm.wroughtIron,
        10,
        7
      );
      set.add(foot);
    }

    // Round beveled cream-marble bistro tabletop with brass rim
    const brassRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.435, 0.435, 0.034, 24),
      lib.champagneBrass
    );
    brassRim.position.y = 0.735;
    set.add(brassRim);
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(0.415, 0.415, 0.038, 24),
      tm.porcelain
    );
    top.position.y = 0.737;
    set.add(top);

    // Tabletop porcelain espresso cups, saucers & golden croissant plates
    const saucer1 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.052, 0.012, 14),
      tm.porcelain
    );
    saucer1.position.set(-0.14, 0.762, 0.1);
    set.add(saucer1);
    const cup1 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.028, 0.055, 12),
      tm.porcelain
    );
    cup1.position.set(-0.14, 0.794, 0.1);
    set.add(cup1);

    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.075, 0.014, 16),
      tm.porcelain
    );
    plate.position.set(0.14, 0.763, -0.06);
    set.add(plate);
    const pastry = new THREE.Mesh(
      new THREE.TorusGeometry(0.044, 0.022, 8, 12, Math.PI * 1.2),
      tm.pastryGold
    );
    pastry.rotation.x = Math.PI / 2;
    pastry.position.set(0.14, 0.788, -0.06);
    set.add(pastry);

    // Tiny warm glowing tabletop votive candle / bud vase in center
    const votive = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.026, 0.068, 12),
      idx === 1 ? tm.vespaMint : tm.edisonBulb
    );
    votive.position.set(0, 0.79, 0.02);
    set.add(votive);

    // 2 invitingly angled wrought-iron chairs
    for (const side of [-1, 1]) {
      const chair = createBistroChair();
      chair.position.set(side * 0.56, 0, side * 0.06);
      chair.rotation.y = side > 0 ? Math.PI / 2 + 0.15 : -Math.PI / 2 - 0.12;
      set.add(chair);
    }

    bakery.add(set);
    colliders.push({
      minX: bc.x - 0.68,
      maxX: bc.x + 0.68,
      minZ: bc.z - 0.52,
      maxZ: bc.z + 0.52
    });
  });

  enableShadows(bakery, true, true);
  root.add(bakery);

  // Bakery footprint & A-frame colliders
  colliders.push({
    minX: cx - w / 2 - 0.15,
    maxX: cx + w / 2 + 0.15,
    minZ: cz - d / 2 - 0.15,
    maxZ: cz + d / 2 + 0.15
  });
  colliders.push({
    minX: -12.75,
    maxX: -11.95,
    minZ: 7.25,
    maxZ: 8.05
  });
}

/**
 * Helper: Creates a warm mullioned boutique townhouse window with hinged shutters,
 * carved stone sill/lintel & wooden flower box overflowing with colorful blooms.
 */
function createTownhouseWindow(
  w: number,
  h: number,
  windowMat: THREE.MeshStandardMaterial,
  shutterMat: THREE.MeshStandardMaterial,
  tm: TownMaterials,
  hasFlowerBox: boolean,
  seed: number
): THREE.Group {
  const wg = new THREE.Group();
  const rand = seededRandom(seed);

  // Outer timber frame
  const frame = new THREE.Mesh(
    createBeveledBox(w + 0.14, h + 0.14, 0.12, 0.01, 0.004),
    tm.darkTimber
  );
  wg.add(frame);

  // Glowing painted interior mullioned glass
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), windowMat);
  pane.position.z = 0.064;
  wg.add(pane);

  // Carved stone lintel & projecting sill
  const lintel = new THREE.Mesh(
    createBeveledBox(w + 0.34, 0.16, 0.18, 0.01, 0.006),
    tm.warmLimestone
  );
  lintel.position.set(0, h / 2 + 0.14, 0.03);
  wg.add(lintel);

  const sill = new THREE.Mesh(
    createBeveledBox(w + 0.28, 0.12, 0.22, 0.01, 0.005),
    tm.warmLimestone
  );
  sill.position.set(0, -h / 2 - 0.1, 0.05);
  wg.add(sill);

  // Hinged wooden louvered shutters flanking both sides
  const shW = w * 0.44;
  for (const side of [-1, 1]) {
    const shutter = new THREE.Mesh(
      createBeveledBox(shW, h + 0.08, 0.055, 0.008, 0.004),
      shutterMat
    );
    shutter.position.set(side * (w / 2 + shW / 2 + 0.09), 0, 0.05);
    shutter.rotation.y = -side * 0.14;
    wg.add(shutter);
  }

  // Cedar flower box with blooming blossoms
  if (hasFlowerBox) {
    const box = new THREE.Mesh(
      createBeveledBox(w + 0.1, 0.22, 0.26, 0.01, 0.004),
      tm.cedarWood
    );
    box.position.set(0, -h / 2 - 0.04, 0.22);
    wg.add(box);

    const bloomGeo = new THREE.IcosahedronGeometry(0.11, 0);
    const bloomMats = [tm.sakuraPinkMid, tm.hydrangeaCream, tm.hydrangeaBlue, tm.mapleAmber];
    const count = Math.max(4, Math.round(w * 4.5));
    for (let i = 0; i < count; i++) {
      const fx = -(w - 0.14) / 2 + (i / (count - 1)) * (w - 0.14);
      const bloom = new THREE.Mesh(
        bloomGeo,
        bloomMats[Math.floor(rand() * bloomMats.length)]
      );
      bloom.position.set(fx, -h / 2 + 0.11 + rand() * 0.05, 0.23 + (rand() - 0.5) * 0.08);
      bloom.scale.set(0.95 + rand() * 0.35, 0.78 + rand() * 0.3, 0.95 + rand() * 0.35);
      wg.add(bloom);
    }
  }

  return wg;
}

/**
 * 3. North Rear Boutique Brick & Timber Townhouses (z: -16.8..-9.3, x: -19.8..+15.5)
 *    - 3 staggered 2-story European × Daikanyama townhouses
 *    - Arched stone courtyard alleyway with hanging wrought-iron lantern
 *    - Central gabled neighborhood clock facade with animated 3D brass clock hands
 */
function buildNorthTownhouses(
  root: THREE.Group,
  colliders: ColliderBox[],
  tm: TownMaterials,
  lib: MaterialLibrary
): { hourHand: THREE.Object3D; minuteHand: THREE.Object3D } {
  const row = new THREE.Group();
  row.name = 'NorthBoutiqueTownhouses';
  const baseY = -0.02;

  // Helper for pitched saddle roof running along X axis
  const addPitchedRoofX = (
    parent: THREE.Group,
    cx: number,
    eaveY: number,
    cz: number,
    w: number,
    d: number,
    rise: number,
    roofMat: THREE.Material,
    gableMat: THREE.Material
  ) => {
    const overX = 0.34;
    const overZ = 0.45;
    const halfD = d / 2 + overZ;
    const slopeLen = Math.hypot(halfD, rise);
    const slopeAng = Math.atan2(rise, halfD);

    for (const side of [-1, 1]) {
      const slab = new THREE.Mesh(
        createBeveledBox(w + overX * 2, 0.18, slopeLen + 0.12, 0.015, 0.008),
        roofMat
      );
      slab.position.set(cx, eaveY + rise / 2 + 0.04, cz + side * (halfD / 2));
      slab.rotation.x = side * slopeAng;
      parent.add(slab);
    }

    // Gable end triangles on West & East ends
    for (const sx of [-1, 1]) {
      const gTri = createGableTriangle(d, rise - 0.06, 0.26, gableMat);
      gTri.rotation.y = Math.PI / 2;
      gTri.position.set(cx + sx * (w / 2 - 0.13), eaveY - 0.02, cz);
      parent.add(gTri);
    }

    const ridge = new THREE.Mesh(
      createBeveledBox(w + overX * 2 + 0.08, 0.18, 0.26, 0.03, 0.01),
      tm.wroughtIron
    );
    ridge.position.set(cx, eaveY + rise + 0.1, cz);
    parent.add(ridge);
  };

  // =========================================================================
  // TOWNHOUSE A: West Warm Terracotta Brick Corner House (x: -19.8..-10.8, z: -16.6..-9.8)
  // =========================================================================
  {
    const thA = new THREE.Group();
    const w = 9.0;
    const d = 6.8;
    const cx = -15.3;
    const cz = -13.2;
    const h = 6.18;

    const plinth = new THREE.Mesh(
      createBeveledBox(w + 0.1, 0.9, d + 0.1, 0.03, 0.012),
      tm.sandstonePlinth
    );
    plinth.position.set(cx, baseY + 0.45, cz);
    thA.add(plinth);

    const body = new THREE.Mesh(
      createBeveledBox(w, h - 0.9, d, 0.03, 0.012),
      tm.terracottaBrick
    );
    body.position.set(cx, baseY + 0.9 + (h - 0.9) / 2, cz);
    thA.add(body);

    // Limestone cornice & mid-story belt course
    for (const cy of [baseY + 3.22, baseY + h - 0.08]) {
      const belt = makeHorizontalBevel(w + 0.2, 0.16, d + 0.2, 0.025, 0.008, tm.warmLimestone);
      belt.position.set(cx, cy, cz);
      thA.add(belt);
    }

    addPitchedRoofX(thA, cx, baseY + h, cz, w, d, 2.25, tm.slateRoof, tm.terracottaBrick);

    // Twin brick chimneys
    for (const chx of [-18.1, -12.6]) {
      const stack = new THREE.Mesh(
        createBeveledBox(0.82, 2.1, 0.82, 0.02, 0.008),
        tm.terracottaBrick
      );
      stack.position.set(chx, baseY + h + 1.65, cz - 0.9);
      thA.add(stack);
      const cap = makeHorizontalBevel(0.96, 0.14, 0.96, 0.015, 0.008, tm.carvedGranite);
      cap.position.set(chx, baseY + h + 2.72, cz - 0.9);
      thA.add(cap);
    }

    // Second-floor windows with sage-green shutters & flower boxes
    const frontZ = cz + d / 2 + 0.02;
    [-18.0, -15.3, -12.6].forEach((wx, i) => {
      const win = createTownhouseWindow(
        1.26,
        1.62,
        tm.windowGlowMats[i % 3],
        tm.sageShutter,
        tm,
        true,
        8100 + i * 31
      );
      win.position.set(wx, baseY + 4.72, frontZ);
      thA.add(win);
    });

    // Ground floor: warm glowing boutique shop bay windows + sage entry door
    for (const wx of [-17.8, -12.8]) {
      const bayWin = createTownhouseWindow(
        1.78,
        1.72,
        tm.windowGlowMats[0],
        tm.sageShutter,
        tm,
        true,
        8200 + Math.round(wx)
      );
      bayWin.position.set(wx, baseY + 1.85, frontZ);
      thA.add(bayWin);
    }
    const door = new THREE.Mesh(
      createBeveledBox(1.24, 2.38, 0.14, 0.01, 0.005),
      tm.sageShutter
    );
    door.position.set(-15.3, baseY + 1.19, frontZ + 0.02);
    thA.add(door);
    const doorArch = new THREE.Mesh(
      createBeveledBox(1.56, 0.24, 0.22, 0.012, 0.006),
      tm.warmLimestone
    );
    doorArch.position.set(-15.3, baseY + 2.48, frontZ + 0.05);
    thA.add(doorArch);

    row.add(thA);
    colliders.push({ minX: -19.9, maxX: -10.7, minZ: -16.7, maxZ: -9.7 });
  }

  // =========================================================================
  // ARCHED STONE COURTYARD ALLEYWAY (x: -10.8..-8.2, z: -16.6..-9.8)
  // =========================================================================
  {
    const alley = new THREE.Group();
    const archX = -9.5;
    const archZ = -9.95;

    // Left & right dressed stone archway piers
    for (const side of [-1, 1]) {
      const pier = new THREE.Mesh(
        createBeveledBox(0.46, 3.1, 0.72, 0.02, 0.008),
        tm.warmLimestone
      );
      pier.position.set(archX + side * 1.12, baseY + 1.55, archZ);
      alley.add(pier);
      colliders.push({
        minX: archX + side * 1.12 - 0.25,
        maxX: archX + side * 1.12 + 0.25,
        minZ: archZ - 0.4,
        maxZ: archZ + 0.4
      });
    }

    // Semicircular stone archway header with extruded arch opening
    const archShape = new THREE.Shape();
    archShape.moveTo(-1.35, 0);
    archShape.lineTo(1.35, 0);
    archShape.lineTo(1.35, 1.55);
    archShape.lineTo(-1.35, 1.55);
    archShape.closePath();

    const holePath = new THREE.Path();
    holePath.absarc(0, 0, 0.92, 0, Math.PI, false);
    archShape.holes.push(holePath);

    const archGeo = new THREE.ExtrudeGeometry(archShape, {
      depth: 0.68,
      bevelEnabled: true,
      bevelSize: 0.02,
      bevelThickness: 0.02,
      bevelSegments: 2,
      curveSegments: 20
    });
    archGeo.translate(0, 0, -0.34);
    const archHeader = new THREE.Mesh(archGeo, tm.warmLimestone);
    archHeader.position.set(archX, baseY + 2.85, archZ);
    alley.add(archHeader);

    // Carved keystone & coping cornice atop archway
    const keystone = new THREE.Mesh(
      createBeveledBox(0.32, 0.44, 0.78, 0.014, 0.008),
      tm.carvedGranite
    );
    keystone.position.set(archX, baseY + 3.92, archZ);
    alley.add(keystone);

    const archCap = makeHorizontalBevel(2.86, 0.16, 0.86, 0.02, 0.008, tm.carvedGranite);
    archCap.position.set(archX, baseY + 4.46, archZ);
    alley.add(archCap);

    // Wrought-iron decorative cresting atop arch
    const crestBar = new THREE.Mesh(
      createBeveledBox(2.5, 0.04, 0.04, 0.004, 0.002),
      tm.wroughtIron
    );
    crestBar.position.set(archX, baseY + 4.92, archZ);
    alley.add(crestBar);
    for (let i = -5; i <= 5; i++) {
      const spear = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.018, 0.48, 8),
        tm.wroughtIron
      );
      spear.position.set(archX + i * 0.22, baseY + 4.74, archZ);
      alley.add(spear);
    }

    // Hanging warm glowing wrought-iron lantern suspended inside arch apex
    const chain = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 0.46, 8),
      tm.wroughtIron
    );
    chain.position.set(archX, baseY + 3.56, archZ);
    alley.add(chain);

    const lanternHood = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.18, 6),
      tm.wroughtIron
    );
    lanternHood.position.set(archX, baseY + 3.26, archZ);
    alley.add(lanternHood);

    const lanternCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.11, 0.3, 6),
      tm.lanternGlass
    );
    lanternCore.position.set(archX, baseY + 3.04, archZ);
    alley.add(lanternCore);

    const lanternBase = new THREE.Mesh(
      new THREE.ConeGeometry(0.13, 0.1, 6),
      tm.wroughtIron
    );
    lanternBase.rotation.x = Math.PI;
    lanternBase.position.set(archX, baseY + 2.85, archZ);
    alley.add(lanternBase);

    // Courtyard wooden garden gate & stone rear wall at z = -15.4
    const rearWall = new THREE.Mesh(
      createBeveledBox(2.6, 2.65, 0.32, 0.02, 0.008),
      tm.sandstonePlinth
    );
    rearWall.position.set(archX, baseY + 1.32, -15.55);
    alley.add(rearWall);
    const gate = new THREE.Mesh(
      createBeveledBox(1.55, 2.1, 0.1, 0.01, 0.005),
      tm.cedarWood
    );
    gate.position.set(archX, baseY + 1.05, -15.35);
    alley.add(gate);
    colliders.push({ minX: -10.8, maxX: -8.2, minZ: -15.8, maxZ: -15.2 });

    row.add(alley);
  }

  // =========================================================================
  // TOWNHOUSE B: Center Warm Ochre Plaster + Gabled Clock Facade (x: -8.2..+4.4, z: -16.8..-9.3)
  // =========================================================================
  let hourHandPivot: THREE.Object3D = new THREE.Group();
  let minuteHandPivot: THREE.Object3D = new THREE.Group();
  {
    const thB = new THREE.Group();
    const w = 12.6;
    const d = 7.5;
    const cx = -1.9;
    const cz = -13.05;
    const h = 6.68;

    const rusticatedBase = new THREE.Mesh(
      createBeveledBox(w + 0.12, 1.12, d + 0.12, 0.03, 0.012),
      tm.warmLimestone
    );
    rusticatedBase.position.set(cx, baseY + 0.56, cz);
    thB.add(rusticatedBase);

    const body = new THREE.Mesh(
      createBeveledBox(w, h - 1.12, d, 0.03, 0.012),
      tm.ochrePlaster
    );
    body.position.set(cx, baseY + 1.12 + (h - 1.12) / 2, cz);
    thB.add(body);

    // Molded limestone belt & eave cornice
    for (const cy of [baseY + 3.45, baseY + h - 0.08]) {
      const cornice = makeHorizontalBevel(w + 0.24, 0.18, d + 0.24, 0.025, 0.008, tm.warmLimestone);
      cornice.position.set(cx, cy, cz);
      thB.add(cornice);
    }

    // Warm terracotta tiled pitched roof
    addPitchedRoofX(thB, cx, baseY + h, cz, w, d, 2.55, tm.terracottaRoof, tm.ochrePlaster);

    // --- CENTRAL PROJECTING GABLED NEIGHBORHOOD CLOCK FACADE ---
    const frontZ = cz + d / 2; // -9.3
    const clockBayW = 4.1;
    const clockBayD = 0.42;
    const clockBay = new THREE.Mesh(
      createBeveledBox(clockBayW, h + 0.15, clockBayD, 0.02, 0.008),
      tm.ochrePlaster
    );
    clockBay.position.set(cx, baseY + (h + 0.15) / 2, frontZ + clockBayD / 2 - 0.06);
    thB.add(clockBay);

    // Corner pilasters flanking the central clock bay
    for (const sx of [-1, 1]) {
      const pilaster = new THREE.Mesh(
        createBeveledBox(0.28, h + 0.18, 0.22, 0.01, 0.005),
        tm.warmLimestone
      );
      pilaster.position.set(cx + sx * (clockBayW / 2 - 0.08), baseY + (h + 0.18) / 2, frontZ + 0.28);
      thB.add(pilaster);
    }

    // Projecting triangular clock gable rising to y = 9.48
    const gableRise = 2.68;
    const clockGable = createGableTriangle(clockBayW + 0.12, gableRise, 0.46, tm.ochrePlaster);
    clockGable.position.set(cx, baseY + h + 0.06, frontZ + 0.16);
    thB.add(clockGable);

    // Gable terracotta roof coping eaves + cast-iron spire finial
    const gSlopeLen = Math.hypot((clockBayW + 0.56) / 2, gableRise);
    const gSlopeAng = Math.atan2(gableRise, (clockBayW + 0.56) / 2);
    for (const side of [-1, 1]) {
      const gRoof = new THREE.Mesh(
        createBeveledBox(gSlopeLen + 0.12, 0.16, 1.45, 0.012, 0.006),
        tm.terracottaRoof
      );
      gRoof.position.set(
        cx + side * ((clockBayW + 0.56) / 4),
        baseY + h + 0.06 + gableRise / 2 + 0.06,
        frontZ - 0.12
      );
      gRoof.rotation.z = -side * gSlopeAng;
      thB.add(gRoof);
    }

    // Ornate roof finial spire atop the clock gable
    const spire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.042, 0.88, 10),
      tm.wroughtIron
    );
    spire.position.set(cx, baseY + h + gableRise + 0.46, frontZ + 0.22);
    thB.add(spire);
    const spireOrb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), lib.champagneBrass);
    spireOrb.position.set(cx, baseY + h + gableRise + 0.34, frontZ + 0.22);
    thB.add(spireOrb);

    // --- CRISP READABLE TOWN CLOCK DIAL + LIVE ANIMATED 3D BRASS HANDS ---
    const clockCenterY = baseY + h + 0.72; // y ≈ 7.38
    const clockZ = frontZ + 0.41;

    const clockCase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.96, 0.99, 0.16, 32),
      tm.wroughtIron
    );
    clockCase.rotation.x = Math.PI / 2;
    clockCase.position.set(cx, clockCenterY, clockZ - 0.05);
    thB.add(clockCase);

    const clockBezel = new THREE.Mesh(
      new THREE.TorusGeometry(0.93, 0.062, 12, 36),
      lib.champagneBrass
    );
    clockBezel.position.set(cx, clockCenterY, clockZ + 0.02);
    thB.add(clockBezel);

    const clockFace = new THREE.Mesh(new THREE.CircleGeometry(0.89, 36), tm.clockDial);
    clockFace.position.set(cx, clockCenterY, clockZ + 0.035);
    thB.add(clockFace);

    // 3D Pivoted Hour & Minute Hands
    hourHandPivot = new THREE.Group();
    hourHandPivot.position.set(cx, clockCenterY, clockZ + 0.055);
    const hourBlade = new THREE.Mesh(
      createBeveledBox(0.068, 0.48, 0.02, 0.008, 0.003),
      tm.wroughtIron
    );
    hourBlade.position.y = 0.2;
    hourHandPivot.add(hourBlade);
    thB.add(hourHandPivot);

    minuteHandPivot = new THREE.Group();
    minuteHandPivot.position.set(cx, clockCenterY, clockZ + 0.075);
    const minBlade = new THREE.Mesh(
      createBeveledBox(0.046, 0.68, 0.02, 0.006, 0.002),
      tm.wroughtIron
    );
    minBlade.position.y = 0.29;
    minuteHandPivot.add(minBlade);
    thB.add(minuteHandPivot);

    const centerPin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.062, 0.06, 16),
      lib.champagneBrass
    );
    centerPin.rotation.x = Math.PI / 2;
    centerPin.position.set(cx, clockCenterY, clockZ + 0.07);
    thB.add(centerPin);

    // Central French Juliette Balcony below the clock (y = 3.55)
    const balSlab = makeHorizontalBevel(2.35, 0.14, 0.66, 0.02, 0.008, tm.warmLimestone);
    balSlab.position.set(cx, baseY + 3.52, frontZ + 0.56);
    thB.add(balSlab);
    const railTop = new THREE.Mesh(
      createBeveledBox(2.26, 0.045, 0.045, 0.004, 0.002),
      tm.wroughtIron
    );
    railTop.position.set(cx, baseY + 4.38, frontZ + 0.84);
    thB.add(railTop);
    for (let i = -5; i <= 5; i++) {
      const bar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.82, 8),
        tm.wroughtIron
      );
      bar.position.set(cx + i * 0.21, baseY + 3.98, frontZ + 0.84);
      thB.add(bar);
    }
    const frenchWindow = createTownhouseWindow(
      1.68,
      2.12,
      tm.windowGlowMats[2],
      tm.navyShutter,
      tm,
      false,
      8301
    );
    frenchWindow.position.set(cx, baseY + 4.78, frontZ + 0.36);
    thB.add(frenchWindow);

    // Flanking second-floor & ground-floor windows on Townhouse B
    const flankXs = [-6.5, -4.65, 0.85, 2.7];
    flankXs.forEach((wx, idx) => {
      const upperWin = createTownhouseWindow(
        1.15,
        1.64,
        tm.windowGlowMats[(idx + 1) % 3],
        tm.navyShutter,
        tm,
        true,
        8400 + idx * 17
      );
      upperWin.position.set(wx, baseY + 5.05, frontZ + 0.02);
      thB.add(upperWin);

      const lowerWin = createTownhouseWindow(
        1.18,
        1.52,
        tm.windowGlowMats[idx % 3],
        tm.navyShutter,
        tm,
        idx % 2 === 0,
        8500 + idx * 23
      );
      lowerWin.position.set(wx, baseY + 2.02, frontZ + 0.02);
      thB.add(lowerWin);
    });

    // Grand recessed central double doorway under balcony
    const grandArch = new THREE.Mesh(
      createBeveledBox(2.05, 2.68, 0.22, 0.02, 0.008),
      tm.warmLimestone
    );
    grandArch.position.set(cx, baseY + 1.34, frontZ + 0.34);
    thB.add(grandArch);
    const grandDoor = new THREE.Mesh(
      createBeveledBox(1.58, 2.38, 0.12, 0.01, 0.005),
      tm.darkTimber
    );
    grandDoor.position.set(cx, baseY + 1.2, frontZ + 0.42);
    thB.add(grandDoor);

    row.add(thB);
    colliders.push({ minX: -8.3, maxX: 4.5, minZ: -16.9, maxZ: -9.15 });
  }

  // =========================================================================
  // TOWNHOUSE C: East Slate-Blue Clapboard & Timber Atelier (x: +4.6..+15.5, z: -16.4..-9.7)
  // =========================================================================
  {
    const thC = new THREE.Group();
    const w = 10.9;
    const d = 6.7;
    const cx = 10.05;
    const cz = -13.05;
    const h = 5.95;

    // Ground floor warm sandstone masonry
    const lowerFloor = new THREE.Mesh(
      createBeveledBox(w + 0.08, 2.92, d + 0.08, 0.03, 0.012),
      tm.sandstonePlinth
    );
    lowerFloor.position.set(cx, baseY + 1.46, cz);
    thC.add(lowerFloor);

    // Upper story Nordic/Daikanyama slate-blue clapboard siding
    const upperFloor = new THREE.Mesh(
      createBeveledBox(w, h - 2.92, d, 0.025, 0.01),
      tm.slateClapboard
    );
    upperFloor.position.set(cx, baseY + 2.92 + (h - 2.92) / 2, cz);
    thC.add(upperFloor);

    // Crisp cream corner trim boards & fascia belt
    const belt = makeHorizontalBevel(w + 0.22, 0.16, d + 0.22, 0.02, 0.008, tm.creamPlaster);
    belt.position.set(cx, baseY + 2.94, cz);
    thC.add(belt);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const trim = new THREE.Mesh(
          createBeveledBox(0.18, h - 2.9, 0.18, 0.008, 0.004),
          tm.creamPlaster
        );
        trim.position.set(cx + sx * (w / 2 - 0.04), baseY + 2.92 + (h - 2.92) / 2, cz + sz * (d / 2 - 0.04));
        thC.add(trim);
      }
    }

    addPitchedRoofX(thC, cx, baseY + h, cz, w, d, 2.28, tm.slateRoof, tm.slateClapboard);

    // Two cute South-facing gabled dormers on Townhouse C roof (cleanly above main roof slope!)
    for (const dx of [7.6, 12.5]) {
      const dm = new THREE.Group();
      dm.position.set(dx, baseY + h + 1.32, cz + 1.85);
      const dmBox = new THREE.Mesh(
        createBeveledBox(1.36, 1.04, 1.44, 0.015, 0.006),
        tm.creamPlaster
      );
      dm.add(dmBox);
      const dmGable = createGableTriangle(1.36, 0.42, 0.12, tm.creamPlaster);
      dmGable.position.set(0, 0.5, 0.66);
      dm.add(dmGable);
      for (const side of [-1, 1]) {
        const sl = new THREE.Mesh(
          createBeveledBox(0.94, 0.1, 1.66, 0.008, 0.004),
          tm.slateRoof
        );
        sl.position.set(side * 0.36, 0.72, 0.04);
        sl.rotation.z = -side * 0.56;
        dm.add(sl);
      }
      const dmFrame = new THREE.Mesh(
        createBeveledBox(0.92, 0.88, 0.08, 0.008, 0.004),
        tm.darkTimber
      );
      dmFrame.position.set(0, 0, 0.71);
      dm.add(dmFrame);
      const dmWin = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.78), tm.windowGlowMats[0]);
      dmWin.position.set(0, 0, 0.756);
      dm.add(dmWin);
      thC.add(dm);
    }

    // Upper floor glowing windows with dark-timber shutters & flower boxes
    const frontZ = cz + d / 2 + 0.02;
    [6.6, 10.05, 13.5].forEach((wx, idx) => {
      const win = createTownhouseWindow(
        1.32,
        1.56,
        tm.windowGlowMats[(idx + 2) % 3],
        tm.darkTimber,
        tm,
        true,
        8600 + idx * 29
      );
      win.position.set(wx, baseY + 4.46, frontZ);
      thC.add(win);
    });

    // Ground floor artisan ceramics/design studio shopfront windows + timber canopy
    for (const wx of [7.4, 12.7]) {
      const stWin = createTownhouseWindow(
        2.35,
        1.68,
        tm.windowGlowMats[1],
        tm.darkTimber,
        tm,
        true,
        8700 + Math.round(wx)
      );
      stWin.position.set(wx, baseY + 1.56, frontZ);
      thC.add(stWin);
    }
    // East gable facade windows overlooking East town lane
    for (const wz of [-14.4, -11.7]) {
      const eWin = createTownhouseWindow(
        1.15,
        1.48,
        tm.windowGlowMats[0],
        tm.darkTimber,
        tm,
        true,
        8800 + Math.round(wz * 10)
      );
      eWin.rotation.y = Math.PI / 2;
      eWin.position.set(cx + w / 2 + 0.02, baseY + 4.46, wz);
      thC.add(eWin);
    }

    row.add(thC);
    colliders.push({ minX: 4.5, maxX: 15.6, minZ: -16.5, maxZ: -9.6 });
  }

  // --- North-West Ivy-Draped Stone Garden Wall connecting Bakery (-2.5) to Townhouse A (-9.8) ---
  const gardenWall = new THREE.Mesh(
    createBeveledBox(0.55, 2.55, 7.4, 0.02, 0.008),
    tm.sandstonePlinth
  );
  gardenWall.position.set(-20.1, baseY + 1.27, -6.15);
  row.add(gardenWall);
  const wallCoping = makeHorizontalBevel(0.7, 0.14, 7.55, 0.02, 0.008, tm.carvedGranite);
  wallCoping.position.set(-20.1, baseY + 2.6, -6.15);
  row.add(wallCoping);
  // Cascading foliage tufts along top of stone garden wall
  const vineGeo = new THREE.IcosahedronGeometry(0.32, 0);
  for (let i = 0; i < 9; i++) {
    const vz = -9.2 + i * 0.78;
    const tuft = new THREE.Mesh(vineGeo, i % 2 === 0 ? lib.foliageDark : lib.foliageLight);
    tuft.position.set(-19.85, baseY + 2.62 + (i % 3) * 0.08, vz);
    tuft.scale.set(0.85, 0.75, 1.35);
    row.add(tuft);
  }
  colliders.push({ minX: -20.5, maxX: -19.65, minZ: -9.85, maxZ: -2.45 });

  enableShadows(row, true, true);
  root.add(row);
  return { hourHand: hourHandPivot, minuteHand: minuteHandPivot };
}

/**
 * 4. Low Cedar Pergola / Trellis (x: 13.8..18.5, z: 11.2..14.8) +
 *    Slender Timber Poles + Catenary Cables + 56 Warm Glowing Edison Bulbs (InstancedMesh)
 */
function buildPergolaAndStringLights(
  root: THREE.Group,
  colliders: ColliderBox[],
  tm: TownMaterials,
  lib: MaterialLibrary
): void {
  const group = new THREE.Group();
  group.name = 'TownPergolaAndStringLights';

  const cobbleY = -0.1;
  const brickY = -0.02;

  // --- LOW CEDAR TIMBER PERGOLA (x: 13.8..18.5, z: 11.2..14.8, top y ≈ 2.86) ---
  const pMinX = 13.8;
  const pMaxX = 18.5;
  const pMinZ = 11.2;
  const pMaxZ = 14.8;
  const pCX = (pMinX + pMaxX) / 2; // 16.15
  const pCZ = (pMinZ + pMaxZ) / 2; // 13.0
  const pW = pMaxX - pMinX; // 4.7
  const pD = pMaxZ - pMinZ; // 3.6
  const postTopY = 2.74;

  const cornerCoords: [number, number][] = [
    [pMinX, pMinZ],
    [pMaxX, pMinZ],
    [pMinX, pMaxZ],
    [pMaxX, pMaxZ]
  ];

  for (const [px, pz] of cornerCoords) {
    // Carved stone pier base
    const pier = makeHorizontalBevel(0.42, 0.42, 0.42, 0.025, 0.01, tm.carvedGranite);
    pier.position.set(px, cobbleY + 0.21, pz);
    group.add(pier);

    // Chamfered cedar vertical column
    const postH = postTopY - (cobbleY + 0.42);
    const post = new THREE.Mesh(
      createBeveledBox(0.18, postH, 0.18, 0.012, 0.006),
      tm.cedarWood
    );
    post.position.set(px, cobbleY + 0.42 + postH / 2, pz);
    group.add(post);

    // Diagonal cedar knee-braces supporting overhead beams
    const dirX = px < pCX ? 1 : -1;
    const dirZ = pz < pCZ ? 1 : -1;
    const braceX = createTubeStrut(
      [
        [px, postTopY - 0.56, pz],
        [px + dirX * 0.52, postTopY - 0.08, pz]
      ],
      0.045,
      tm.cedarWood,
      6,
      6
    );
    const braceZ = createTubeStrut(
      [
        [px, postTopY - 0.56, pz],
        [px, postTopY - 0.08, pz + dirZ * 0.52]
      ],
      0.045,
      tm.cedarWood,
      6,
      6
    );
    group.add(braceX, braceZ);

    colliders.push({ minX: px - 0.24, maxX: px + 0.24, minZ: pz - 0.24, maxZ: pz + 0.24 });
  }

  // Main longitudinal tie beams along X (North & South pergola sides)
  for (const bz of [pMinZ, pMaxZ]) {
    const beam = new THREE.Mesh(
      createBeveledBox(pW + 0.68, 0.16, 0.14, 0.01, 0.005),
      tm.cedarWood
    );
    beam.position.set(pCX, postTopY + 0.04, bz);
    group.add(beam);
  }
  // Transverse pergola rafters along Z (9 evenly spaced timber slats)
  for (let i = 0; i < 9; i++) {
    const rx = pMinX - 0.18 + (i / 8) * (pW + 0.36);
    const rafter = new THREE.Mesh(
      createBeveledBox(0.085, 0.12, pD + 0.68, 0.008, 0.004),
      tm.cedarWood
    );
    rafter.position.set(rx, postTopY + 0.16, pCZ);
    group.add(rafter);
  }

  // Flowering climbing vines draping over the NE and SW pergola corners
  const randVine = seededRandom(8901);
  const vineLeafGeo = new THREE.IcosahedronGeometry(0.18, 0);
  const blossomGeo = new THREE.IcosahedronGeometry(0.11, 0);
  const vineAnchors: [number, number][] = [
    [pMaxX, pMinZ],
    [pMinX, pMaxZ]
  ];
  for (const [vx, vz] of vineAnchors) {
    for (let k = 0; k < 14; k++) {
      const t = k / 13;
      const py = cobbleY + 0.65 + t * 2.22;
      const ang = t * Math.PI * 3.2;
      const leaf = new THREE.Mesh(
        vineLeafGeo,
        k % 2 === 0 ? lib.foliageDark : lib.foliageLight
      );
      leaf.position.set(vx + Math.cos(ang) * 0.16, py, vz + Math.sin(ang) * 0.16);
      leaf.scale.set(0.8 + randVine() * 0.5, 0.65 + randVine() * 0.4, 0.8 + randVine() * 0.5);
      group.add(leaf);
    }
    // Trailing overhead pink/violet blossoms cascading slightly under the rafters
    for (let b = 0; b < 11; b++) {
      const bx = vx + (vx > pCX ? -1 : 1) * (0.2 + randVine() * 1.4);
      const bz = vz + (vz > pCZ ? -1 : 1) * (0.2 + randVine() * 1.2);
      const cluster = new THREE.Mesh(
        blossomGeo,
        b % 3 === 0 ? tm.hydrangeaViolet : tm.sakuraPinkMid
      );
      cluster.position.set(bx, postTopY + 0.12 - randVine() * 0.34, bz);
      cluster.scale.set(0.85, 1.35 + randVine() * 0.4, 0.85);
      group.add(cluster);
    }
  }

  // --- SLENDER DARK-TIMBER STRING-LIGHT POLES (never inside inner gym rectangle!) ---
  const poles: { x: number; z: number; baseY: number; topY: number }[] = [
    { x: -18.2, z: 10.0, baseY: brickY, topY: 3.28 }, // P1: Bakery patio SW
    { x: -12.2, z: 10.0, baseY: brickY, topY: 3.28 }, // P2: Bakery patio SE
    { x: 13.6, z: 8.85, baseY: cobbleY, topY: 3.26 }, // P3: East plaza north-west
    { x: 19.35, z: 8.65, baseY: cobbleY, topY: 3.26 }, // P4: East plaza north-east
    { x: 10.45, z: 15.35, baseY: cobbleY, topY: 3.22 } // P5: South promenade mid-east
  ];

  for (const p of poles) {
    const shoe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.11, 0.24, 12),
      tm.wroughtIron
    );
    shoe.position.set(p.x, p.baseY + 0.12, p.z);
    group.add(shoe);

    const h = p.topY - p.baseY;
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.062, h, 12),
      tm.darkTimber
    );
    shaft.position.set(p.x, p.baseY + h / 2, p.z);
    group.add(shaft);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), lib.champagneBrass);
    finial.position.set(p.x, p.topY + 0.04, p.z);
    group.add(finial);

    colliders.push({ minX: p.x - 0.18, maxX: p.x + 0.18, minZ: p.z - 0.18, maxZ: p.z + 0.18 });
  }

  // --- CATENARY STRING-LIGHT SPANS + 56 WARM GLOWING EDISON BULBS (InstancedMesh) ---
  interface StringSpan {
    a: [number, number, number];
    b: [number, number, number];
    sag: number;
    bulbs: number;
  }

  const spans: StringSpan[] = [
    // Bakery patio warm canopy (3 spans, 22 bulbs)
    { a: [-18.2, 3.36, 6.86], b: [-18.2, 3.24, 10.0], sag: 0.32, bulbs: 6 },
    { a: [-18.2, 3.24, 10.0], b: [-12.2, 3.24, 10.0], sag: 0.48, bulbs: 10 },
    { a: [-12.2, 3.24, 10.0], b: [-12.55, 3.36, 6.86], sag: 0.32, bulbs: 6 },
    // Crisscrossing under the Cedar Pergola (2 spans, 18 bulbs)
    { a: [pMinX, postTopY + 0.02, pMinZ], b: [pMaxX, postTopY + 0.02, pMaxZ], sag: 0.34, bulbs: 9 },
    { a: [pMaxX, postTopY + 0.02, pMinZ], b: [pMinX, postTopY + 0.02, pMaxZ], sag: 0.34, bulbs: 9 },
    // East & South-East Cobblestone Plaza festoons (2 spans, 16 bulbs)
    { a: [pMinX, postTopY + 0.02, pMinZ], b: [13.6, 3.22, 8.85], sag: 0.24, bulbs: 4 },
    { a: [13.6, 3.22, 8.85], b: [19.35, 3.22, 8.65], sag: 0.46, bulbs: 6 },
    { a: [pMinX, postTopY + 0.02, pMaxZ], b: [10.45, 3.18, 15.35], sag: 0.38, bulbs: 6 }
  ];
  // Total bulbs: 6 + 10 + 6 + 9 + 9 + 4 + 6 + 6 = 56 bulbs!

  const bulbPositions: THREE.Vector3[] = [];
  for (const sp of spans) {
    const pA = new THREE.Vector3(...sp.a);
    const pB = new THREE.Vector3(...sp.b);
    const wirePts: [number, number, number][] = [];
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const pt = pA.clone().lerp(pB, t);
      pt.y -= 4 * sp.sag * t * (1 - t);
      wirePts.push([pt.x, pt.y, pt.z]);
    }
    const wire = createTubeStrut(wirePts, 0.011, tm.wroughtIron, 18, 6);
    wire.castShadow = false;
    group.add(wire);

    for (let b = 1; b <= sp.bulbs; b++) {
      const t = b / (sp.bulbs + 1);
      const pt = pA.clone().lerp(pB, t);
      pt.y -= 4 * sp.sag * t * (1 - t);
      bulbPositions.push(pt);
    }
  }

  // Sculpted pear-shaped Edison glass bulb geometry via LatheGeometry
  const bulbProfile = [
    new THREE.Vector2(0.001, -0.095),
    new THREE.Vector2(0.036, -0.088),
    new THREE.Vector2(0.048, -0.058),
    new THREE.Vector2(0.044, -0.026),
    new THREE.Vector2(0.024, 0.004),
    new THREE.Vector2(0.022, 0.022)
  ];
  const bulbGeo = new THREE.LatheGeometry(bulbProfile, 12);
  const socketGeo = new THREE.CylinderGeometry(0.022, 0.024, 0.044, 10);

  const bulbsInst = new THREE.InstancedMesh(bulbGeo, tm.edisonBulb, bulbPositions.length);
  const socketsInst = new THREE.InstancedMesh(socketGeo, lib.champagneBrass, bulbPositions.length);
  const dummy = new THREE.Object3D();

  bulbPositions.forEach((pos, idx) => {
    dummy.position.set(pos.x, pos.y - 0.024, pos.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    socketsInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(pos.x, pos.y - 0.054, pos.z);
    dummy.updateMatrix();
    bulbsInst.setMatrixAt(idx, dummy.matrix);
  });
  bulbsInst.instanceMatrix.needsUpdate = true;
  socketsInst.instanceMatrix.needsUpdate = true;
  bulbsInst.castShadow = false;
  socketsInst.castShadow = false;
  group.add(socketsInst, bulbsInst);

  enableShadows(group, true, true);
  // Keep string bulbs & sockets non-shadow-casting for clean glow & speed
  bulbsInst.castShadow = false;
  socketsInst.castShadow = false;

  root.add(group);
}

/**
 * 5. Storytelling Town Vehicles, Lamps, Postbox, Benches, Plaza Fountain & Timber Signpost
 */
function buildTownVehiclesAndProps(
  root: THREE.Group,
  colliders: ColliderBox[],
  tm: TownMaterials,
  lib: MaterialLibrary
): {
  fountainRipples: THREE.Mesh[];
  dropletsInst: THREE.InstancedMesh;
  dropletSeeds: { angle: number; phase: number; speed: number; radius: number }[];
} {
  const props = new THREE.Group();
  props.name = 'TownVehiclesLampsAndPlazaProps';
  const brickY = -0.02;
  const cobbleY = -0.1;

  // =========================================================================
  // A. VINTAGE MINT-GREEN VESPA SCOOTER (x = -11.9, z = 9.2, angled invitingly)
  // =========================================================================
  {
    const vespa = new THREE.Group();
    vespa.position.set(-11.9, brickY, 9.2);
    vespa.rotation.y = 0.54;
    // Slight realistic parked lean on kickstand
    vespa.rotation.z = 0.08;

    const addWhitewallWheel = (wz: number) => {
      const wheel = new THREE.Group();
      wheel.position.set(0, 0.25, wz);
      const tire = new THREE.Mesh(
        new THREE.TorusGeometry(0.19, 0.062, 12, 24),
        lib.rubberGrip
      );
      tire.rotation.y = Math.PI / 2;
      wheel.add(tire);
      const whitewall = new THREE.Mesh(
        new THREE.TorusGeometry(0.152, 0.024, 8, 24),
        tm.porcelain
      );
      whitewall.rotation.y = Math.PI / 2;
      wheel.add(whitewall);
      const hub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.125, 0.125, 0.082, 18),
        lib.chromePolished
      );
      hub.rotation.z = Math.PI / 2;
      wheel.add(hub);
      vespa.add(wheel);
    };
    addWhitewallWheel(0.58); // front wheel (+Z)
    addWhitewallWheel(-0.52); // rear wheel (-Z)

    // Stepped floorboard deck with rubber grip strips
    const deck = new THREE.Mesh(
      createBeveledBox(0.42, 0.065, 0.68, 0.04, 0.012),
      tm.vespaMint
    );
    deck.position.set(0, 0.28, 0.06);
    vespa.add(deck);
    for (const gx of [-0.13, 0, 0.13]) {
      const grip = new THREE.Mesh(
        new THREE.BoxGeometry(0.032, 0.014, 0.52),
        lib.rubberGrip
      );
      grip.position.set(gx, 0.318, 0.05);
      vespa.add(grip);
    }

    // Sculpted curved front leg-shield + front mudguard
    const shield = new THREE.Mesh(
      createBeveledBox(0.46, 0.66, 0.11, 0.08, 0.022),
      tm.vespaMint
    );
    shield.position.set(0, 0.6, 0.43);
    shield.rotation.x = -0.24;
    vespa.add(shield);

    const hornNose = new THREE.Mesh(
      createBeveledBox(0.14, 0.44, 0.12, 0.04, 0.018),
      tm.vespaMint
    );
    hornNose.position.set(0, 0.62, 0.49);
    hornNose.rotation.x = -0.24;
    vespa.add(hornNose);

    const fender = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.18, 18, 1, false, Math.PI * 0.08, Math.PI * 0.72),
      tm.vespaMint
    );
    fender.rotation.z = Math.PI / 2;
    fender.position.set(0, 0.25, 0.58);
    vespa.add(fender);

    // Sculpted teardrop rear engine cowl body
    const rearBody = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 18, 14),
      tm.vespaMint
    );
    rearBody.scale.set(0.76, 0.92, 1.38);
    rearBody.position.set(0, 0.52, -0.44);
    vespa.add(rearBody);

    // Chrome steering stem, handlebars, round glowing headlight & mirrors
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.042, 0.42, 12),
      tm.vespaMint
    );
    stem.position.set(0, 0.86, 0.38);
    stem.rotation.x = -0.22;
    vespa.add(stem);

    const handleBar = createTubeStrut(
      [
        [-0.32, 0.98, 0.31],
        [-0.14, 1.0, 0.38],
        [0.14, 1.0, 0.38],
        [0.32, 0.98, 0.31]
      ],
      0.019,
      lib.chromePolished,
      14,
      8
    );
    vespa.add(handleBar);
    for (const sx of [-1, 1]) {
      const grip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.12, 10),
        tm.tanLeather
      );
      grip.rotation.z = Math.PI / 2;
      grip.rotation.y = sx * 0.28;
      grip.position.set(sx * 0.29, 0.98, 0.32);
      vespa.add(grip);

      // Chrome side mirror
      const mStem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.008, 0.16, 8),
        lib.chromePolished
      );
      mStem.position.set(sx * 0.22, 1.08, 0.35);
      vespa.add(mStem);
      const mHead = new THREE.Mesh(
        new THREE.CylinderGeometry(0.048, 0.048, 0.022, 14),
        lib.chromePolished
      );
      mHead.rotation.x = Math.PI / 2;
      mHead.position.set(sx * 0.22, 1.17, 0.34);
      vespa.add(mHead);
    }

    // Round glowing headlight & tiny ruby taillight
    const headHousing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.075, 0.13, 18),
      lib.chromePolished
    );
    headHousing.rotation.x = Math.PI / 2;
    headHousing.position.set(0, 1.01, 0.44);
    vespa.add(headHousing);
    const headLens = new THREE.Mesh(new THREE.CircleGeometry(0.078, 18), tm.lanternGlass);
    headLens.position.set(0, 1.01, 0.508);
    vespa.add(headLens);

    const tailLight = new THREE.Mesh(
      createBeveledBox(0.08, 0.07, 0.04, 0.01, 0.005),
      lib.ledCrimson
    );
    tailLight.position.set(0, 0.58, -0.88);
    vespa.add(tailLight);

    // Stitched tan leather contoured saddle
    const saddle = new THREE.Mesh(
      createBeveledBox(0.32, 0.12, 0.58, 0.06, 0.024),
      tm.tanLeather
    );
    saddle.position.set(0, 0.78, -0.34);
    vespa.add(saddle);

    // Chrome rear luggage rack & strapped leather mini-satchel
    const rack = createTubeStrut(
      [
        [-0.14, 0.74, -0.66],
        [-0.14, 0.74, -0.94],
        [0.14, 0.74, -0.94],
        [0.14, 0.74, -0.66]
      ],
      0.014,
      lib.chromePolished,
      14,
      7
    );
    vespa.add(rack);
    const satchel = new THREE.Mesh(
      createBeveledBox(0.24, 0.18, 0.18, 0.025, 0.01),
      tm.tanLeather
    );
    satchel.position.set(0, 0.84, -0.8);
    vespa.add(satchel);

    // Tilted kickstand
    const stand = createTubeStrut(
      [
        [-0.08, 0.24, -0.05],
        [-0.22, 0.01, -0.08]
      ],
      0.012,
      lib.chromePolished,
      6,
      6
    );
    vespa.add(stand);

    props.add(vespa);
    colliders.push({ minX: -12.48, maxX: -11.32, minZ: 8.58, maxZ: 9.82 });
  }

  // =========================================================================
  // B. RETRO CREAM CITY BICYCLE WITH WOVEN WICKER BASKET + OAK BIKE RACK (x = 12.2, z = 7.4)
  // =========================================================================
  {
    const bikeArea = new THREE.Group();
    bikeArea.position.set(12.2, brickY, 7.4);

    // Oak slatted architectural 3-slot bike rack
    const rackBase = makeHorizontalBevel(0.64, 0.06, 1.56, 0.02, 0.008, tm.cedarWood);
    rackBase.position.set(0.08, 0.03, 0);
    bikeArea.add(rackBase);
    for (const rz of [-0.54, 0, 0.54]) {
      const hoop = createTubeStrut(
        [
          [0.08, 0.05, rz - 0.12],
          [0.08, 0.52, rz - 0.12],
          [0.08, 0.62, rz],
          [0.08, 0.52, rz + 0.12],
          [0.08, 0.05, rz + 0.12]
        ],
        0.018,
        lib.obsidianSteel,
        16,
        8
      );
      bikeArea.add(hoop);
    }

    // Retro Cream City Bicycle parked cleanly along the East brick sidewalk (zero gym overlap!)
    const bike = new THREE.Group();
    bike.position.set(-0.04, 0, 0.02);
    bike.rotation.y = Math.PI / 2 - 0.18;

    const addBikeWheel = (bx: number) => {
      const wg = new THREE.Group();
      wg.position.set(bx, 0.34, 0);
      const tire = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.025, 10, 28),
        lib.rubberGrip
      );
      wg.add(tire);
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.295, 0.012, 8, 28),
        lib.chromePolished
      );
      wg.add(rim);
      const hub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.07, 10),
        lib.chromePolished
      );
      hub.rotation.x = Math.PI / 2;
      wg.add(hub);
      // 6 slim criss-crossing wheel spokes
      for (let s = 0; s < 6; s++) {
        const spoke = new THREE.Mesh(
          new THREE.CylinderGeometry(0.004, 0.004, 0.58, 6),
          lib.chromePolished
        );
        spoke.rotation.z = (s / 6) * Math.PI;
        wg.add(spoke);
      }
      // Cream painted mudguard arc
      const guard = new THREE.Mesh(
        new THREE.TorusGeometry(0.355, 0.022, 8, 18, Math.PI * 0.72),
        tm.creamBike
      );
      guard.rotation.z = Math.PI * 0.14;
      wg.add(guard);
      bike.add(wg);
    };
    addBikeWheel(0.54); // front wheel
    addBikeWheel(-0.54); // rear wheel

    // Vintage cream step-through tubular bicycle frame
    const mainFrame = createTubeStrut(
      [
        [0.44, 0.76, 0],
        [0.14, 0.42, 0],
        [-0.08, 0.36, 0],
        [-0.54, 0.34, 0]
      ],
      0.018,
      tm.creamBike,
      16,
      8
    );
    const seatTube = createTubeStrut(
      [
        [-0.08, 0.36, 0],
        [-0.22, 0.84, 0]
      ],
      0.017,
      tm.creamBike,
      8,
      8
    );
    const seatStays = createTubeStrut(
      [
        [-0.54, 0.34, 0],
        [-0.2, 0.74, 0]
      ],
      0.013,
      tm.creamBike,
      8,
      7
    );
    const frontFork = createTubeStrut(
      [
        [0.54, 0.34, 0],
        [0.43, 0.82, 0],
        [0.4, 0.96, 0]
      ],
      0.017,
      tm.creamBike,
      10,
      8
    );
    bike.add(mainFrame, seatTube, seatStays, frontFork);

    // Swept-back chrome Dutch handlebars + tan leather grips + brass bell
    const hbar = createTubeStrut(
      [
        [0.24, 0.98, -0.25],
        [0.4, 1.0, -0.1],
        [0.4, 1.0, 0.1],
        [0.24, 0.98, 0.25]
      ],
      0.013,
      lib.chromePolished,
      16,
      8
    );
    bike.add(hbar);
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), lib.champagneBrass);
    bell.position.set(0.36, 1.02, 0.15);
    bike.add(bell);

    // Tan leather spring saddle
    const saddle = new THREE.Mesh(
      createBeveledBox(0.24, 0.06, 0.16, 0.04, 0.014),
      tm.tanLeather
    );
    saddle.position.set(-0.23, 0.88, 0);
    bike.add(saddle);

    // Woven Wicker Front Basket filled with fresh baguette & pink blossoms!
    const basket = new THREE.Mesh(
      createBeveledBox(0.24, 0.22, 0.32, 0.024, 0.01),
      tm.wicker
    );
    basket.position.set(0.58, 0.84, 0);
    bike.add(basket);
    const baguette = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.036, 0.26, 6, 10),
      tm.pastryGold
    );
    baguette.position.set(0.57, 1.0, -0.07);
    baguette.rotation.z = -0.35;
    bike.add(baguette);
    const bouquet = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.085, 0),
      tm.sakuraPinkMid
    );
    bouquet.position.set(0.58, 0.99, 0.07);
    bike.add(bouquet);

    bikeArea.add(bike);
    props.add(bikeArea);
    colliders.push({ minX: 11.65, maxX: 12.78, minZ: 6.48, maxZ: 8.32 });
  }

  // =========================================================================
  // C. 7 VINTAGE CAST-IRON LANTERN STREETLAMPS
  // =========================================================================
  const createVintageLamp = (): THREE.Group => {
    const lg = new THREE.Group();
    // Molded octagonal cast-iron pedestal base
    const foot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.2, 0.42, 8),
      tm.wroughtIron
    );
    foot.position.y = 0.21;
    lg.add(foot);
    const collar1 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 0.07, 10),
      tm.wroughtIron
    );
    collar1.position.y = 0.45;
    lg.add(collar1);

    // Fluted tapered post
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.092, 2.55, 10),
      tm.wroughtIron
    );
    shaft.position.y = 1.75;
    lg.add(shaft);

    // Ornate decorative collar & scrolled bracket arms
    const topCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.07, 0.14, 10),
      tm.wroughtIron
    );
    topCollar.position.y = 3.04;
    lg.add(topCollar);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const scroll = createTubeStrut(
        [
          [Math.cos(a) * 0.06, 2.86, Math.sin(a) * 0.06],
          [Math.cos(a) * 0.21, 2.98, Math.sin(a) * 0.21],
          [Math.cos(a) * 0.15, 3.12, Math.sin(a) * 0.15]
        ],
        0.014,
        tm.wroughtIron,
        10,
        6
      );
      lg.add(scroll);
    }

    // Hexagonal frosted warm glowing lantern globe + finial pagoda cap
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.12, 0.38, 6),
      tm.lanternGlass
    );
    glass.position.y = 3.31;
    lg.add(glass);

    // Corner cage ribs around glass
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const rib = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.4, 6),
        tm.wroughtIron
      );
      rib.position.set(Math.cos(a) * 0.155, 3.31, Math.sin(a) * 0.155);
      lg.add(rib);
    }

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.22, 6), tm.wroughtIron);
    cap.position.y = 3.6;
    lg.add(cap);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), lib.champagneBrass);
    finial.position.y = 3.74;
    lg.add(finial);

    return lg;
  };

  const lampSpecs: { x: number; y: number; z: number }[] = [
    { x: -10.85, y: brickY, z: 9.85 },
    { x: -3.75, y: brickY, z: 9.85 },
    { x: 4.5, y: brickY, z: 9.85 },
    { x: 12.68, y: brickY, z: 9.75 },
    { x: 12.68, y: brickY, z: 2.1 },
    { x: 12.68, y: brickY, z: -6.4 },
    { x: 2.4, y: cobbleY, z: 16.45 }
  ];
  for (const ls of lampSpecs) {
    const lamp = createVintageLamp();
    lamp.position.set(ls.x, ls.y, ls.z);
    props.add(lamp);
    colliders.push({ minX: ls.x - 0.24, maxX: ls.x + 0.24, minZ: ls.z - 0.24, maxZ: ls.z + 0.24 });
  }

  // =========================================================================
  // D. CLASSIC RED NEIGHBORHOOD POSTBOX (x = -9.55, z = 9.45, on South brick sidewalk)
  // =========================================================================
  {
    const postbox = new THREE.Group();
    postbox.position.set(-9.55, brickY, 9.45);
    postbox.rotation.y = 0.28;

    const pBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.27, 0.22, 18),
      tm.wroughtIron
    );
    pBase.position.y = 0.11;
    postbox.add(pBase);

    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.21, 0.22, 0.92, 20),
      tm.postboxRed
    );
    pillar.position.y = 0.68;
    postbox.add(pillar);

    const capRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.24, 0.08, 20),
      tm.postboxRed
    );
    capRim.position.y = 1.16;
    postbox.add(capRim);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.23, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      tm.postboxRed
    );
    dome.position.y = 1.18;
    postbox.add(dome);

    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), lib.champagneBrass);
    knob.position.y = 1.43;
    postbox.add(knob);

    const mailSlot = new THREE.Mesh(
      createBeveledBox(0.22, 0.055, 0.05, 0.006, 0.003),
      tm.wroughtIron
    );
    mailSlot.position.set(0, 0.96, 0.2);
    postbox.add(mailSlot);

    const schedulePlate = new THREE.Mesh(
      createBeveledBox(0.15, 0.2, 0.025, 0.005, 0.002),
      tm.porcelain
    );
    schedulePlate.position.set(0, 0.72, 0.21);
    postbox.add(schedulePlate);

    props.add(postbox);
    colliders.push({ minX: -9.88, maxX: -9.22, minZ: 9.12, maxZ: 9.78 });
  }

  // =========================================================================
  // E. 2 SCULPTED CEDAR & WROUGHT-IRON PARK BENCHES
  // =========================================================================
  const createParkBench = (): THREE.Group => {
    const bg = new THREE.Group();
    const benchW = 1.72;
    // 3 sculpted cast-iron leg/armrest frames
    for (const bx of [-benchW / 2 + 0.14, 0, benchW / 2 - 0.14]) {
      const legFront = createTubeStrut(
        [
          [bx, 0, 0.24],
          [bx, 0.44, 0.2],
          [bx, 0.62, 0.16]
        ],
        0.022,
        tm.wroughtIron,
        10,
        7
      );
      const legBack = createTubeStrut(
        [
          [bx, 0, -0.24],
          [bx, 0.42, -0.18],
          [bx, 0.86, -0.3]
        ],
        0.022,
        tm.wroughtIron,
        10,
        7
      );
      const seatBar = createTubeStrut(
        [
          [bx, 0.43, 0.22],
          [bx, 0.41, -0.19]
        ],
        0.02,
        tm.wroughtIron,
        6,
        6
      );
      bg.add(legFront, legBack, seatBar);
      if (bx !== 0) {
        const arm = createTubeStrut(
          [
            [bx, 0.62, 0.16],
            [bx, 0.64, -0.04],
            [bx, 0.61, -0.22]
          ],
          0.02,
          tm.wroughtIron,
          10,
          7
        );
        bg.add(arm);
      }
    }

    // 4 contoured warm cedar seat slats + 3 backrest slats
    const seatGeo = createBeveledBox(benchW, 0.036, 0.088, 0.006, 0.004);
    for (let i = 0; i < 4; i++) {
      const slat = new THREE.Mesh(seatGeo, tm.cedarWood);
      slat.position.set(0, 0.45 - i * 0.006, 0.18 - i * 0.11);
      slat.rotation.x = 0.06;
      bg.add(slat);
    }
    for (let i = 0; i < 3; i++) {
      const slat = new THREE.Mesh(seatGeo, tm.cedarWood);
      slat.position.set(0, 0.59 + i * 0.125, -0.21 - i * 0.034);
      slat.rotation.x = Math.PI / 2 - 0.24;
      bg.add(slat);
    }
    return bg;
  };

  const benchSpecs: { x: number; z: number; rotY: number }[] = [
    { x: 1.1, z: 15.85, rotY: Math.PI },
    { x: 19.65, z: 2.8, rotY: -Math.PI / 2 }
  ];
  for (const bs of benchSpecs) {
    const bench = createParkBench();
    bench.position.set(bs.x, cobbleY, bs.z);
    bench.rotation.y = bs.rotY;
    props.add(bench);
    const isEW = Math.abs(Math.sin(bs.rotY)) > 0.5;
    colliders.push({
      minX: bs.x - (isEW ? 0.42 : 0.94),
      maxX: bs.x + (isEW ? 0.42 : 0.94),
      minZ: bs.z - (isEW ? 0.94 : 0.42),
      maxZ: bs.z + (isEW ? 0.94 : 0.42)
    });
  }

  // =========================================================================
  // F. CARVED STONE PLAZA FOUNTAIN (x = 16.5, z = 5.4, tiered octagonal basin + animated water!)
  // =========================================================================
  const fountainRipples: THREE.Mesh[] = [];
  const dropletCount = 24;
  const dropletsInst = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.028, 8, 6),
    tm.waterStream,
    dropletCount
  );
  const dropletSeeds: { angle: number; phase: number; speed: number; radius: number }[] = [];

  {
    const fountain = new THREE.Group();
    fountain.position.set(16.5, cobbleY, 5.4);

    // Stepped octagonal foundation apron
    const stepBase = new THREE.Mesh(
      new THREE.CylinderGeometry(2.12, 2.22, 0.14, 8),
      tm.carvedGranite
    );
    stepBase.position.y = 0.07;
    fountain.add(stepBase);

    // Outer octagonal sculpted basin rim built from 8 mitered carved stone segments
    const outerR = 1.82;
    const rimH = 0.56;
    const sideLen = 2 * outerR * Math.sin(Math.PI / 8) + 0.06;
    const apothem = outerR * Math.cos(Math.PI / 8);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const seg = new THREE.Mesh(
        createBeveledBox(sideLen, rimH, 0.28, 0.02, 0.01),
        tm.warmLimestone
      );
      seg.position.set(Math.sin(a) * (apothem - 0.12), 0.14 + rimH / 2, Math.cos(a) * (apothem - 0.12));
      seg.rotation.y = a;
      fountain.add(seg);

      // Projecting beveled coping cap along top of rim
      const cap = new THREE.Mesh(
        createBeveledBox(sideLen + 0.05, 0.09, 0.36, 0.018, 0.008),
        tm.carvedGranite
      );
      cap.position.set(Math.sin(a) * (apothem - 0.12), 0.14 + rimH + 0.04, Math.cos(a) * (apothem - 0.12));
      cap.rotation.y = a;
      fountain.add(cap);
    }

    // Inner stone basin floor + glistening octagonal animated water surface
    const innerFloor = new THREE.Mesh(
      new THREE.CylinderGeometry(1.56, 1.56, 0.16, 8),
      tm.sandstonePlinth
    );
    innerFloor.position.y = 0.22;
    fountain.add(innerFloor);

    const waterPool = new THREE.Mesh(
      new THREE.CylinderGeometry(1.58, 1.58, 0.04, 8),
      tm.waterSurface
    );
    waterPool.position.y = 0.57;
    fountain.add(waterPool);

    // 3 animated concentric surface ripple rings
    const rippleMat = new THREE.MeshBasicMaterial({
      color: '#ddf8ff',
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    for (let r = 0; r < 3; r++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.41, 28), rippleMat.clone());
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.598 + r * 0.002;
      fountain.add(ring);
      fountainRipples.push(ring);
    }

    // Center fluted carved pedestal rising to upper scalloped bowl + finial spout
    const pedProfile = [
      new THREE.Vector2(0.01, 0.22),
      new THREE.Vector2(0.46, 0.22),
      new THREE.Vector2(0.38, 0.46),
      new THREE.Vector2(0.24, 0.68),
      new THREE.Vector2(0.2, 1.12),
      new THREE.Vector2(0.34, 1.24),
      new THREE.Vector2(0.76, 1.38),
      new THREE.Vector2(0.8, 1.48),
      new THREE.Vector2(0.68, 1.48),
      new THREE.Vector2(0.58, 1.36),
      new THREE.Vector2(0.18, 1.34),
      new THREE.Vector2(0.14, 1.72),
      new THREE.Vector2(0.22, 1.84),
      new THREE.Vector2(0.1, 1.98),
      new THREE.Vector2(0.01, 2.04)
    ];
    const pedestal = new THREE.Mesh(
      new THREE.LatheGeometry(pedProfile, 16),
      tm.warmLimestone
    );
    fountain.add(pedestal);

    // Upper bowl water disc
    const upperWater = new THREE.Mesh(
      new THREE.CylinderGeometry(0.66, 0.66, 0.03, 20),
      tm.waterSurface
    );
    upperWater.position.y = 1.44;
    fountain.add(upperWater);

    // 4 parabolic translucent arcing water jets from center finial to upper bowl
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * Math.PI * 2 + Math.PI / 4;
      const jet = createTubeStrut(
        [
          [Math.cos(a) * 0.05, 1.98, Math.sin(a) * 0.05],
          [Math.cos(a) * 0.24, 2.16, Math.sin(a) * 0.24],
          [Math.cos(a) * 0.44, 1.86, Math.sin(a) * 0.44],
          [Math.cos(a) * 0.56, 1.44, Math.sin(a) * 0.56]
        ],
        0.017,
        tm.waterStream,
        14,
        6
      );
      jet.castShadow = false;
      fountain.add(jet);
    }

    // 8 cascading water ribbons spilling from upper bowl into octagonal main basin
    for (let s = 0; s < 8; s++) {
      const a = (s / 8) * Math.PI * 2;
      const spill = createTubeStrut(
        [
          [Math.cos(a) * 0.72, 1.44, Math.sin(a) * 0.72],
          [Math.cos(a) * 0.94, 1.18, Math.sin(a) * 0.94],
          [Math.cos(a) * 1.08, 0.58, Math.sin(a) * 1.08]
        ],
        0.014,
        tm.waterStream,
        12,
        6
      );
      spill.castShadow = false;
      fountain.add(spill);
    }

    // Sparkling animated water droplets
    const randDrop = seededRandom(9001);
    for (let i = 0; i < dropletCount; i++) {
      dropletSeeds.push({
        angle: randDrop() * Math.PI * 2,
        phase: randDrop(),
        speed: 0.75 + randDrop() * 0.55,
        radius: 0.35 + randDrop() * 0.78
      });
    }
    dropletsInst.castShadow = false;
    fountain.add(dropletsInst);

    props.add(fountain);
    colliders.push({ minX: 14.4, maxX: 18.6, minZ: 3.3, maxZ: 7.5 });
  }

  // =========================================================================
  // G. QUAINT TIMBER SIGNPOST (`AURA CLUB · BAKERY · TOWN SQUARE`)
  // =========================================================================
  {
    const signPost = new THREE.Group();
    signPost.position.set(12.35, cobbleY, 10.75);

    const postBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.16, 0.28, 8),
      tm.carvedGranite
    );
    postBase.position.y = 0.14;
    signPost.add(postBase);

    const post = new THREE.Mesh(
      createBeveledBox(0.13, 2.52, 0.13, 0.012, 0.005),
      tm.darkTimber
    );
    post.position.y = 1.44;
    signPost.add(post);

    const finialCap = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.16, 4), lib.champagneBrass);
    finialCap.rotation.y = Math.PI / 4;
    finialCap.position.y = 2.78;
    signPost.add(finialCap);

    const addArrowPlaque = (text: string, y: number, rotY: number) => {
      const plaqueGroup = new THREE.Group();
      plaqueGroup.position.set(0, y, 0);
      plaqueGroup.rotation.y = rotY;

      const shape = new THREE.Shape();
      shape.moveTo(-0.08, -0.11);
      shape.lineTo(0.76, -0.11);
      shape.lineTo(0.92, 0);
      shape.lineTo(0.76, 0.11);
      shape.lineTo(-0.08, 0.11);
      shape.closePath();

      const boardGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.036,
        bevelEnabled: true,
        bevelSize: 0.005,
        bevelThickness: 0.005,
        bevelSegments: 1
      });
      boardGeo.translate(0, 0, -0.018);
      const board = new THREE.Mesh(boardGeo, tm.cedarWood);
      plaqueGroup.add(board);

      const tex = lib.createSignTexture(text, '', {
        bg: '#4e3322',
        fg: '#fbf2e0',
        accent: '#e2bb7c',
        w: 512,
        h: 112
      });
      const labelMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.52,
        metalness: 0.04
      });
      const front = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.17), labelMat);
      front.position.set(0.35, 0, 0.025);
      plaqueGroup.add(front);

      const back = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.17), labelMat);
      back.rotation.y = Math.PI;
      back.position.set(0.35, 0, -0.025);
      plaqueGroup.add(back);

      signPost.add(plaqueGroup);
    };

    addArrowPlaque('AURA CLUB', 2.42, Math.PI * 0.85);
    addArrowPlaque('BAKERY · CAFÉ', 2.12, Math.PI * 1.02);
    addArrowPlaque('TOWN SQUARE', 1.82, Math.PI * 0.34);

    props.add(signPost);
    colliders.push({ minX: 12.1, maxX: 12.6, minZ: 10.5, maxZ: 11.0 });
  }

  enableShadows(props, true, true);
  dropletsInst.castShadow = false;
  root.add(props);
  return { fountainRipples, dropletsInst, dropletSeeds };
}

/**
 * 6. 6 Sculptural Multi-Trunk Ornamental Town Trees (Sakura & Autumn Maple — ZERO lazy spheres!)
 *    + 6 Carved Stone Hydrangea Planters
 *    + 160 Gently Drifting Blossom & Autumn Petals (InstancedMesh)
 */
interface DriftingPetal {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  phase: number;
  scale: number;
}

function buildTreesPlantersAndPetals(
  root: THREE.Group,
  colliders: ColliderBox[],
  tm: TownMaterials,
  lib: MaterialLibrary
): {
  canopyGroups: { group: THREE.Group; phase: number }[];
  petalsInst: THREE.InstancedMesh;
  petals: DriftingPetal[];
} {
  const flora = new THREE.Group();
  flora.name = 'TownTreesHydrangeasAndPetals';

  const brickY = -0.02;
  const cobbleY = -0.1;
  const canopyGroups: { group: THREE.Group; phase: number }[] = [];

  // Shared faceted organic cluster geometry (NEVER spheres!)
  const clusterGeo = new THREE.IcosahedronGeometry(1, 0);

  const buildOrnamentalTree = (
    x: number,
    y: number,
    z: number,
    kind: 'sakura' | 'maple',
    heightScale: number,
    seed: number
  ) => {
    const rand = seededRandom(seed);
    const tree = new THREE.Group();
    tree.position.set(x, y, z);

    // Carved circular granite tree pit surround + dark mulched soil
    const pitRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.085, 8, 16),
      tm.carvedGranite
    );
    pitRim.rotation.x = Math.PI / 2;
    pitRim.position.y = 0.05;
    tree.add(pitRim);

    const soil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.64, 0.64, 0.06, 16),
      tm.soilDark
    );
    soil.position.y = 0.03;
    tree.add(soil);

    // Sculptural curved multi-trunk root flare & twisting main boughs
    const canopyPivot = new THREE.Group();
    tree.add(canopyPivot);
    const tips: THREE.Vector3[] = [];

    const trunkCount = 3;
    for (let t = 0; t < trunkCount; t++) {
      const baseAng = (t / trunkCount) * Math.PI * 2 + rand() * 0.7;
      const spread = (0.58 + rand() * 0.42) * heightScale;
      const h = (2.7 + rand() * 0.75) * heightScale;

      const pts: [number, number, number][] = [
        [Math.cos(baseAng) * 0.1, 0.02, Math.sin(baseAng) * 0.1],
        [Math.cos(baseAng + 0.25) * 0.22 * heightScale, h * 0.34, Math.sin(baseAng + 0.25) * 0.22 * heightScale],
        [Math.cos(baseAng - 0.1) * spread * 0.62, h * 0.72, Math.sin(baseAng - 0.1) * spread * 0.62],
        [Math.cos(baseAng + 0.15) * spread, h, Math.sin(baseAng + 0.15) * spread]
      ];
      const trunk = createTubeStrut(pts, 0.095 * heightScale - t * 0.012, tm.darkTimber, 18, 8);
      tree.add(trunk);

      const topPt = pts[pts.length - 1];
      tips.push(new THREE.Vector3(...topPt));

      // Two secondary forked branches springing off upper-mid trunk
      for (let b = 0; b < 2; b++) {
        const mid = pts[2];
        const bAng = baseAng + (b === 0 ? 0.78 : -0.78) + (rand() - 0.5) * 0.3;
        const bReach = (0.65 + rand() * 0.45) * heightScale;
        const subTip: [number, number, number] = [
          mid[0] + Math.cos(bAng) * bReach,
          mid[1] + (0.55 + rand() * 0.42) * heightScale,
          mid[2] + Math.sin(bAng) * bReach
        ];
        const sub = createTubeStrut(
          [
            mid,
            [(mid[0] + subTip[0]) * 0.5, mid[1] + 0.32 * heightScale, (mid[2] + subTip[2]) * 0.5],
            subTip
          ],
          0.044 * heightScale,
          tm.darkTimber,
          10,
          6
        );
        tree.add(sub);
        tips.push(new THREE.Vector3(...subTip));
      }
    }

    // Layered, flattened sculptural Japanese sakura / autumn maple faceted foliage canopies
    const palette =
      kind === 'sakura'
        ? [tm.sakuraPinkDark, tm.sakuraPinkMid, tm.sakuraPinkLight]
        : [tm.mapleCrimson, tm.mapleAmber, tm.mapleGold];

    tips.forEach((tip, tIdx) => {
      const puffs = 5;
      for (let p = 0; p < puffs; p++) {
        const mat = palette[(tIdx + p) % 3];
        const puff = new THREE.Mesh(clusterGeo, mat);
        const rx = (0.44 + rand() * 0.32) * heightScale;
        const ry = (0.24 + rand() * 0.16) * heightScale; // graceful layered flat tiers!
        const rz = (0.44 + rand() * 0.32) * heightScale;
        puff.scale.set(rx, ry, rz);
        puff.position.set(
          tip.x + (rand() - 0.5) * 0.72 * heightScale,
          tip.y + (p === 0 ? 0.05 : 0.18 + (rand() - 0.35) * 0.34) * heightScale,
          tip.z + (rand() - 0.5) * 0.72 * heightScale
        );
        puff.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
        canopyPivot.add(puff);
      }
    });

    // Upper crown capstone tier tying multi-trunk silhouette together
    const crownY = 3.25 * heightScale;
    for (let c = 0; c < 4; c++) {
      const a = (c / 4) * Math.PI * 2 + rand() * 0.6;
      const puff = new THREE.Mesh(clusterGeo, palette[c % 3]);
      puff.scale.set(
        (0.62 + rand() * 0.24) * heightScale,
        (0.28 + rand() * 0.12) * heightScale,
        (0.58 + rand() * 0.24) * heightScale
      );
      puff.position.set(
        Math.cos(a) * 0.38 * heightScale,
        crownY + (rand() - 0.4) * 0.28,
        Math.sin(a) * 0.38 * heightScale
      );
      puff.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      canopyPivot.add(puff);
    }

    canopyGroups.push({ group: canopyPivot, phase: rand() * Math.PI * 2 });
    flora.add(tree);
    colliders.push({ minX: x - 0.66, maxX: x + 0.66, minZ: z - 0.66, maxZ: z + 0.66 });
  };

  // 6 Carefully Placed Ornamental Trees (clear of gym glass hero sightline & string poles!)
  buildOrnamentalTree(-19.2, cobbleY, 13.9, 'sakura', 1.18, 9101); // SW hero sakura
  buildOrnamentalTree(18.85, cobbleY, -6.1, 'sakura', 1.14, 9102); // NE plaza sakura
  buildOrnamentalTree(19.65, cobbleY, 13.5, 'sakura', 1.06, 9103); // SE pergola sakura
  buildOrnamentalTree(-2.4, cobbleY, 15.65, 'maple', 0.98, 9104); // South promenade autumn maple
  buildOrnamentalTree(18.8, cobbleY, -13.9, 'maple', 1.12, 9105); // Far NE autumn maple
  buildOrnamentalTree(-19.65, brickY, 7.65, 'sakura', 0.92, 9106); // West bakery terrace sakura

  // --- 6 CARVED STONE HYDRANGEA PLANTERS ---
  const buildHydrangeaPlanter = (x: number, y: number, z: number, seed: number) => {
    const rand = seededRandom(seed);
    const pg = new THREE.Group();
    pg.position.set(x, y, z);

    // Fluted beveled carved sandstone planter box
    const foot = makeHorizontalBevel(0.86, 0.1, 0.86, 0.03, 0.01, tm.carvedGranite);
    foot.position.y = 0.05;
    pg.add(foot);
    const body = makeHorizontalBevel(0.78, 0.44, 0.78, 0.04, 0.015, tm.warmLimestone);
    body.position.y = 0.32;
    pg.add(body);
    const lip = makeHorizontalBevel(0.9, 0.09, 0.9, 0.03, 0.01, tm.carvedGranite);
    lip.position.y = 0.56;
    pg.add(lip);
    const soil = makeHorizontalBevel(0.72, 0.05, 0.72, 0.02, 0.005, tm.soilDark);
    soil.position.y = 0.56;
    pg.add(soil);

    // Lush deep-green foliage mound base
    for (let l = 0; l < 8; l++) {
      const a = (l / 8) * Math.PI * 2 + rand() * 0.4;
      const d = 0.16 + rand() * 0.16;
      const leaf = new THREE.Mesh(
        clusterGeo,
        l % 2 === 0 ? lib.foliageDark : lib.foliageLight
      );
      leaf.scale.set(0.18 + rand() * 0.07, 0.13 + rand() * 0.05, 0.18 + rand() * 0.07);
      leaf.position.set(Math.cos(a) * d, 0.67 + rand() * 0.08, Math.sin(a) * d);
      leaf.rotation.set(rand() * 2, rand() * 2, rand() * 2);
      pg.add(leaf);
    }

    // Bursting blue-violet & cream hydrangea blossom pom-poms
    const flowerMats = [tm.hydrangeaBlue, tm.hydrangeaViolet, tm.hydrangeaCream];
    for (let f = 0; f < 10; f++) {
      const a = (f / 10) * Math.PI * 2 + rand() * 0.5;
      const r = f < 2 ? rand() * 0.08 : 0.16 + rand() * 0.16;
      const bloom = new THREE.Mesh(clusterGeo, flowerMats[f % 3]);
      const sz = 0.1 + rand() * 0.05;
      bloom.scale.set(sz, sz * 0.88, sz);
      bloom.position.set(
        Math.cos(a) * r,
        0.79 + (f < 2 ? 0.12 : rand() * 0.11),
        Math.sin(a) * r
      );
      bloom.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      pg.add(bloom);
    }

    flora.add(pg);
    colliders.push({ minX: x - 0.48, maxX: x + 0.48, minZ: z - 0.48, maxZ: z + 0.48 });
  };

  buildHydrangeaPlanter(-8.55, brickY, 9.38, 9201); // West of AURA steps
  buildHydrangeaPlanter(-4.45, brickY, 9.38, 9202); // East of AURA steps
  buildHydrangeaPlanter(-18.6, brickY, 7.25, 9203); // Beside bakery west porch
  buildHydrangeaPlanter(13.85, cobbleY, 7.0, 9204); // Fountain plaza north-west
  buildHydrangeaPlanter(13.85, cobbleY, 3.8, 9205); // Fountain plaza south-west
  buildHydrangeaPlanter(6.4, cobbleY, 15.8, 9206); // South cobblestone promenade

  // --- 160 GENTLY DRIFTING BLOSSOM & AUTUMN PETALS (InstancedMesh) ---
  const petalShape = new THREE.Shape();
  petalShape.moveTo(0, -0.055);
  petalShape.quadraticCurveTo(0.048, -0.01, 0.032, 0.048);
  petalShape.quadraticCurveTo(0, 0.032, -0.032, 0.048);
  petalShape.quadraticCurveTo(-0.048, -0.01, 0, -0.055);

  const petalGeo = new THREE.ShapeGeometry(petalShape, 5);
  const petalMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.55,
    metalness: 0.02,
    side: THREE.DoubleSide
  });

  const petalCount = 160;
  const petalsInst = new THREE.InstancedMesh(petalGeo, petalMat, petalCount);
  petalsInst.castShadow = false;
  petalsInst.receiveShadow = false;

  const randPetal = seededRandom(9309);
  const petalColors = [
    new THREE.Color('#ffb9d1'), // sakura pink
    new THREE.Color('#ffe2ec'), // pale blush
    new THREE.Color('#f4a946'), // autumn gold
    new THREE.Color('#e87246') // maple coral
  ];

  // Keep petals spawning outside & above the open plaza / trees (avoiding inside the gym roof area at low Y)
  const spawnPetal = (initial = false): DriftingPetal => {
    let px = 0;
    let pz = 0;
    // Pick cleanly across South lane, East plaza, or West bakery patio
    const zoneRoll = randPetal();
    if (zoneRoll < 0.44) {
      px = -19.5 + randPetal() * 39.0;
      pz = 8.6 + randPetal() * 8.0;
    } else if (zoneRoll < 0.8) {
      px = 12.2 + randPetal() * 8.4;
      pz = -15.5 + randPetal() * 31.5;
    } else {
      px = -20.5 + randPetal() * 8.8;
      pz = -3.0 + randPetal() * 14.0;
    }

    return {
      x: px,
      y: initial ? 0.15 + randPetal() * 5.8 : 4.2 + randPetal() * 2.2,
      z: pz,
      vx: 0.24 + randPetal() * 0.34,
      vy: -0.26 - randPetal() * 0.24,
      vz: 0.18 + randPetal() * 0.28,
      rx: randPetal() * Math.PI * 2,
      ry: randPetal() * Math.PI * 2,
      rz: randPetal() * Math.PI * 2,
      spinX: (randPetal() - 0.5) * 2.2,
      spinY: (randPetal() - 0.5) * 2.0,
      spinZ: (randPetal() - 0.5) * 2.4,
      phase: randPetal() * Math.PI * 2,
      scale: 0.72 + randPetal() * 0.78
    };
  };

  const petals: DriftingPetal[] = [];
  for (let i = 0; i < petalCount; i++) {
    petals.push(spawnPetal(true));
    const col = petalColors[i % petalColors.length];
    petalsInst.setColorAt(i, col);
  }
  if (petalsInst.instanceColor) petalsInst.instanceColor.needsUpdate = true;
  flora.add(petalsInst);

  enableShadows(flora, true, true);
  petalsInst.castShadow = false;
  petalsInst.receiveShadow = false;

  root.add(flora);
  return { canopyGroups, petalsInst, petals };
}

/**
 * Builds the Boutique Town collector diorama world ("惬意小镇") seamlessly
 * wrapping around AURA CLUB (`[-11.3..11.3] × [-8.3..8.3]`).
 */
export function buildTownWorld(ctx: ExteriorWorldContext): ExteriorWorldHandle {
  const { materials: lib } = ctx;
  const group = new THREE.Group();
  group.name = 'ExteriorWorld_BoutiqueTown';

  const colliders: ColliderBox[] = [];
  const tm = createTownMaterials(lib);

  // 1. Grand Collector Sandstone Plinth + Non-Overlapping Sidewalks & Cobblestone Lanes
  buildDioramaGround(group, tm, lib);

  // 2. West Flank Artisan Coffee & Bakery Corner Shop (`MORNING ROAST · BAKERY`)
  buildBakeryShop(group, colliders, tm, lib);

  // 3. North Rear Boutique Brick & Timber Townhouses + Courtyard Arch + Gabled Clock Tower
  const { hourHand, minuteHand } = buildNorthTownhouses(group, colliders, tm, lib);

  // 4. Low Cedar Pergola + 56 Warm Glowing Edison String Lights (`InstancedMesh`)
  buildPergolaAndStringLights(group, colliders, tm, lib);

  // 5. Vespa, Retro Bicycle, 7 Cast-Iron Lanterns, Postbox, Benches, Fountain & Signpost
  const { fountainRipples, dropletsInst, dropletSeeds } = buildTownVehiclesAndProps(
    group,
    colliders,
    tm,
    lib
  );

  // 6. 6 Sculptural Sakura & Maple Trees + Hydrangea Planters + 160 Drifting Petals
  const { canopyGroups, petalsInst, petals } = buildTreesPlantersAndPetals(
    group,
    colliders,
    tm,
    lib
  );

  // 7. Warm Village Atmosphere Fill PointLights (non-shadow-casting for silky 60fps!)
  const villageLightSpecs: { pos: [number, number, number]; baseIntensity: number; dist: number }[] = [
    { pos: [-14.8, 3.2, 8.8], baseIntensity: 11.5, dist: 14.5 }, // Bakery patio & bistro warm spill
    { pos: [16.1, 3.1, 13.0], baseIntensity: 10.5, dist: 14.0 }, // Cedar pergola & Edison string lights
    { pos: [16.5, 3.2, 5.4], baseIntensity: 9.0, dist: 13.5 }, // East cobblestone fountain plaza
    { pos: [-9.5, 3.1, -9.8], baseIntensity: 7.5, dist: 10.5 }, // Arched courtyard hanging lantern
    { pos: [0.5, 3.8, 12.2], baseIntensity: 8.0, dist: 15.0 } // South cobblestone promenade warm glow
  ];
  const villageLights: THREE.PointLight[] = villageLightSpecs.map((spec) => {
    const pt = new THREE.PointLight('#ffca80', spec.baseIntensity, spec.dist, 1.7);
    pt.position.set(...spec.pos);
    group.add(pt);
    return pt;
  });

  // Mood-reactive lighting state
  let baseEdisonIntensity = 2.55;
  let activeMood: LightingMood = 'midnight';

  const setMood = (mood: LightingMood) => {
    activeMood = mood;
    if (mood === 'midnight') {
      baseEdisonIntensity = 2.55;
      tm.edisonBulb.emissiveIntensity = baseEdisonIntensity;
      tm.lanternGlass.emissiveIntensity = 2.35;
      tm.bakeryInteriorGlow.emissiveIntensity = 1.48;
      tm.bakerySign.emissiveIntensity = 0.56;
      tm.clockDial.emissiveIntensity = 0.68;
      tm.plinthAccent.emissiveIntensity = 1.45;
      tm.windowGlowMats.forEach((m) => {
        m.emissive.set('#ffcf86');
        m.emissiveIntensity = 1.18;
      });
      tm.waterSurface.emissiveIntensity = 0.42;

      villageLights.forEach((l, i) => {
        l.color.set('#ffc97c');
        l.intensity = villageLightSpecs[i].baseIntensity;
      });
    } else if (mood === 'dusk') {
      baseEdisonIntensity = 2.05;
      tm.edisonBulb.emissiveIntensity = baseEdisonIntensity;
      tm.lanternGlass.emissiveIntensity = 1.9;
      tm.bakeryInteriorGlow.emissiveIntensity = 1.12;
      tm.bakerySign.emissiveIntensity = 0.44;
      tm.clockDial.emissiveIntensity = 0.44;
      tm.plinthAccent.emissiveIntensity = 1.15;
      tm.windowGlowMats.forEach((m) => {
        m.emissive.set('#ffba6e');
        m.emissiveIntensity = 0.88;
      });
      tm.waterSurface.emissiveIntensity = 0.34;

      villageLights.forEach((l, i) => {
        l.color.set('#ffb464');
        l.intensity = villageLightSpecs[i].baseIntensity * 0.82;
      });
    } else {
      // Bright sunlit morning bakery town — lanterns & Edison bulbs gently dimmed!
      baseEdisonIntensity = 0.24;
      tm.edisonBulb.emissiveIntensity = baseEdisonIntensity;
      tm.lanternGlass.emissiveIntensity = 0.22;
      tm.bakeryInteriorGlow.emissiveIntensity = 0.45; // open morning bakery warmth
      tm.bakerySign.emissiveIntensity = 0.12;
      tm.clockDial.emissiveIntensity = 0.1;
      tm.plinthAccent.emissiveIntensity = 0.36;
      tm.windowGlowMats.forEach((m) => {
        m.emissive.set('#ffe4bc');
        m.emissiveIntensity = 0.14;
      });
      tm.waterSurface.emissiveIntensity = 0.22;

      villageLights.forEach((l, i) => {
        l.color.set('#ffebd0');
        l.intensity = villageLightSpecs[i].baseIntensity * 0.18;
      });
    }
  };

  setMood('midnight');

  // Reusable temporaries for zero-GC animation updates
  const petalDummy = new THREE.Object3D();
  const dropDummy = new THREE.Object3D();

  const update = (dt: number, elapsed: number) => {
    const safeDt = Math.min(dt, 0.08);

    // 1. Gently Drifting Sakura & Autumn Maple Petals (160 instances)
    for (let i = 0; i < petals.length; i++) {
      const p = petals[i];
      const swayX = Math.sin(elapsed * 1.15 + p.phase) * 0.32;
      const swayZ = Math.cos(elapsed * 0.92 + p.phase * 1.3) * 0.24;

      p.x += (p.vx + swayX) * safeDt;
      p.y += p.vy * safeDt;
      p.z += (p.vz + swayZ) * safeDt;

      p.rx += p.spinX * safeDt;
      p.ry += p.spinY * safeDt;
      p.rz += p.spinZ * safeDt;

      // Soft reset once a petal lands near the cobblestones, drifts off diorama rim, or nears the gym volume
      const insideGym =
        p.x > -11.45 && p.x < 11.45 && p.z > -8.45 && p.z < 8.45 && p.y < 4.75;
      if (p.y < -0.02 || p.x < -21.0 || p.x > 21.0 || p.z < -16.8 || p.z > 16.8 || insideGym) {
        // Respawn gently above the trees/plaza
        p.y = 4.4 + ((i * 0.37) % 2.1);
        if (i % 3 === 0) {
          p.x = 12.5 + ((i * 2.13) % 8.0);
          p.z = -12.0 + ((i * 3.71) % 26.5);
        } else if (i % 3 === 1) {
          p.x = -19.5 + ((i * 4.19) % 38.0);
          p.z = 8.8 + ((i * 1.93) % 7.5);
        } else {
          p.x = -20.2 + ((i * 1.73) % 8.0);
          p.z = -1.5 + ((i * 2.89) % 13.5);
        }
      }

      // Gentle scale fade right near ground contact
      const groundFade = Math.min(1, Math.max(0.12, (p.y + 0.04) * 2.2));
      const sc = p.scale * groundFade;
      petalDummy.position.set(p.x, p.y, p.z);
      petalDummy.rotation.set(p.rx, p.ry, p.rz);
      petalDummy.scale.set(sc, sc, sc);
      petalDummy.updateMatrix();
      petalsInst.setMatrixAt(i, petalDummy.matrix);
    }
    petalsInst.instanceMatrix.needsUpdate = true;

    // 2. Carved Stone Plaza Fountain: shimmering water rotation, concentric ripples & droplets
    tm.waterTex.rotation = elapsed * 0.14;
    for (let r = 0; r < fountainRipples.length; r++) {
      const ring = fountainRipples[r];
      const cycle = (elapsed * 0.42 + r / fountainRipples.length) % 1;
      const scale = 0.42 + cycle * 2.85;
      ring.scale.set(scale, scale, 1);
      const mat = ring.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.sin(cycle * Math.PI) * 0.48;
    }

    for (let d = 0; d < dropletSeeds.length; d++) {
      const s = dropletSeeds[d];
      const t = (elapsed * s.speed + s.phase) % 1;
      const rad = 0.08 + t * s.radius;
      const arcY = 1.98 + 0.34 * t - 1.72 * t * t;
      const sc = Math.sin(t * Math.PI) * 1.05;
      dropDummy.position.set(Math.cos(s.angle) * rad, Math.max(0.58, arcY), Math.sin(s.angle) * rad);
      dropDummy.scale.set(sc, sc * 1.35, sc);
      dropDummy.updateMatrix();
      dropletsInst.setMatrixAt(d, dropDummy.matrix);
    }
    dropletsInst.instanceMatrix.needsUpdate = true;

    // 3. Neighborhood Gabled Town Clock Hands (aesthetic 10:10 starting pose + smooth live motion)
    const minutesElapsed = 10 + elapsed * 0.08;
    const hoursElapsed = 10 + minutesElapsed / 60;
    minuteHand.rotation.z = -(minutesElapsed / 60) * Math.PI * 2;
    hourHand.rotation.z = -(hoursElapsed / 12) * Math.PI * 2;

    // 4. Subtle Ornamental Tree Canopy Breeze Sway
    for (let c = 0; c < canopyGroups.length; c++) {
      const cg = canopyGroups[c];
      cg.group.rotation.z = Math.sin(elapsed * 0.85 + cg.phase) * 0.015;
      cg.group.rotation.x = Math.cos(elapsed * 0.65 + cg.phase) * 0.011;
    }

    // 5. Ultra-subtle warm Edison filament shimmer in evening & dusk moods
    if (activeMood !== 'morning') {
      const shimmer = 1 + Math.sin(elapsed * 2.4) * 0.032 + Math.sin(elapsed * 5.7) * 0.014;
      tm.edisonBulb.emissiveIntensity = baseEdisonIntensity * shimmer;
    }
  };

  return {
    id: 'town',
    label: '惬意小镇',
    group,
    colliders,
    dioramaCamera: {
      position: [30.4, 21.4, 32.8],
      target: [-0.8, 1.3, 0.3]
    },
    setMood,
    update
  };
}
