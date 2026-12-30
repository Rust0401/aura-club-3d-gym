import * as THREE from 'three';
import { LAYOUT } from '../../core/floorplan';
import type { EquipmentControl, SceneContext } from '../../core/types';
import {
  createBeveledBox,
  createOlympicPlate,
  createTubeStrut,
  enableShadows
} from '../../materials/geometryHelpers';

/* -------------------------------------------------------------------------- */
/* Procedural Canvas Helpers (Local to Functional Zone)                       */
/* -------------------------------------------------------------------------- */

function makeCanvas2D(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Creates braided matte charcoal-obsidian battle rope material with subtle gold tracer fiber */
function createBraidedRopeMaterial(): THREE.MeshStandardMaterial {
  const [c, ctx] = makeCanvas2D(256, 256);
  const [bc, bctx] = makeCanvas2D(256, 256);

  ctx.fillStyle = '#181a20';
  ctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#707070';
  bctx.fillRect(0, 0, 256, 256);

  const strandStep = 32;
  for (let i = -256; i < 512; i += strandStep) {
    // Primary braided twill
    ctx.strokeStyle = '#282b33';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 256, 256);
    ctx.stroke();

    ctx.strokeStyle = '#121318';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(i + 9, 0);
    ctx.lineTo(i + 265, 256);
    ctx.stroke();

    // Counter-braid highlight
    ctx.strokeStyle = 'rgba(48, 52, 62, 0.55)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(i + 256, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();

    // Bump relief ridges
    bctx.strokeStyle = '#dcdcdc';
    bctx.lineWidth = 11;
    bctx.beginPath();
    bctx.moveTo(i, 0);
    bctx.lineTo(i + 256, 256);
    bctx.stroke();

    bctx.strokeStyle = '#383838';
    bctx.lineWidth = 5;
    bctx.beginPath();
    bctx.moveTo(i + 12, 0);
    bctx.lineTo(i + 268, 256);
    bctx.stroke();
  }

  // Subtle signature champagne-gold tracer strand woven into the nylon
  ctx.strokeStyle = 'rgba(214, 174, 114, 0.42)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(272, 256);
  ctx.moveTo(-240, 0);
  ctx.lineTo(16, 256);
  ctx.stroke();

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14, 2);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(14, 2);

  return new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.018,
    roughness: 0.84,
    metalness: 0.06
  });
}

/** Creates stenciled birch plywood face texture for the 3-in-1 Plyo Box */
function createPlyoFaceMaterial(
  heightInches: 20 | 24 | 30,
  heightCm: number,
  seed: number
): THREE.MeshStandardMaterial {
  const [c, ctx] = makeCanvas2D(512, 512);
  const rand = seededRand(seed);

  // Warm natural Scandinavian birch plywood base
  ctx.fillStyle = '#c5a173';
  ctx.fillRect(0, 0, 512, 512);

  // Soft longitudinal wood grain bands
  for (let y = 0; y < 512; y += 2) {
    const wave = Math.sin(y * 0.045 + seed) * 10 + Math.sin(y * 0.13) * 4;
    const r = Math.min(255, Math.max(0, 194 + wave + (rand() - 0.5) * 9));
    const g = Math.min(255, Math.max(0, 158 + wave * 0.82 + (rand() - 0.5) * 7));
    const b = Math.min(255, Math.max(0, 112 + wave * 0.65 + (rand() - 0.5) * 6));
    ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    ctx.fillRect(0, y, 512, 2);
  }

  // Subtle CNC finger-joint edge seam outline + countersunk brass screws
  ctx.strokeStyle = 'rgba(72, 49, 27, 0.36)';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, 476, 476);

  ctx.fillStyle = '#8b6f47';
  const screwCoords: [number, number][] = [
    [38, 38],
    [256, 34],
    [474, 38],
    [38, 474],
    [256, 478],
    [474, 474],
    [34, 256],
    [478, 256]
  ];
  for (const [sx, sy] of screwCoords) {
    ctx.beginPath();
    ctx.arc(sx, sy, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp matte-charcoal architectural stencil branding & height numeral
  ctx.fillStyle = 'rgba(22, 24, 30, 0.86)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 132px "Segoe UI", sans-serif';
  ctx.fillText(`${heightInches}"`, 256, 206);

  ctx.fillStyle = 'rgba(28, 30, 36, 0.65)';
  ctx.font = '700 26px "Segoe UI", sans-serif';
  ctx.fillText(`${heightCm} CM  ·  AURA PLYO`, 256, 294);

  // Thin architectural divider bar
  ctx.fillStyle = 'rgba(22, 24, 30, 0.38)';
  ctx.fillRect(156, 326, 200, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.56,
    metalness: 0.04
  });
}

/** Creates textured pebbled leather/rubber slam ball material with printed KG badge */
function createSlamBallMaterial(kg: number): THREE.MeshStandardMaterial {
  const [c, ctx] = makeCanvas2D(512, 256);
  const [bc, bctx] = makeCanvas2D(512, 256);
  const rand = seededRand(1200 + kg * 37);

  ctx.fillStyle = '#1b1d22';
  ctx.fillRect(0, 0, 512, 256);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 256);

  // Pebbled rubber-leather grip grain
  for (let i = 0; i < 6200; i++) {
    const x = rand() * 512;
    const y = rand() * 256;
    const r = 0.8 + rand() * 1.8;
    const v = 22 + Math.floor(rand() * 20);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    ctx.fillRect(x, y, r, r);

    const bv = 95 + Math.floor(rand() * 75);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, r, r);
  }

  // Hand-stitched panel seams (equatorial & vertical)
  ctx.strokeStyle = 'rgba(10, 11, 14, 0.85)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 128);
  ctx.lineTo(512, 128);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(206, 170, 116, 0.34)';
  ctx.setLineDash([5, 5]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 124);
  ctx.lineTo(512, 124);
  ctx.moveTo(0, 132);
  ctx.lineTo(512, 132);
  ctx.stroke();
  ctx.setLineDash([]);

  for (const sx of [128, 384]) {
    ctx.strokeStyle = 'rgba(10, 11, 14, 0.72)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, 256);
    ctx.stroke();
  }

  // Subtle accent weight band color by weight class
  const accentMap: Record<number, string> = {
    4: '#6bc4a6',
    6: '#5a9be6',
    8: '#d8b47c',
    10: '#de874c',
    12: '#d94858'
  };
  const accent = accentMap[kg] ?? '#d8b47c';

  // Printed circular weight medallion at center front (u = 0.5)
  ctx.fillStyle = '#14161b';
  ctx.beginPath();
  ctx.arc(256, 128, 52, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(256, 128, 48, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f5f6fa';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 34px "Segoe UI", sans-serif';
  ctx.fillText(`${kg}`, 256, 118);

  ctx.fillStyle = accent;
  ctx.font = '700 13px "Segoe UI", sans-serif';
  ctx.fillText('KG · AURA', 256, 148);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bc);

  return new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.012,
    roughness: 0.68,
    metalness: 0.06
  });
}

/** Creates luxury textured TPE yoga mat material with alignment markings */
function createYogaMatMaterial(baseHex: string, lineHex: string, seed: number): THREE.MeshStandardMaterial {
  const [c, ctx] = makeCanvas2D(256, 512);
  const [bc, bctx] = makeCanvas2D(256, 512);
  const rand = seededRand(seed);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 512);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 512);

  for (let i = 0; i < 6500; i++) {
    const x = rand() * 256;
    const y = rand() * 512;
    const alpha = 0.04 + rand() * 0.07;
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 1.4})`;
    ctx.fillRect(x, y, 2, 2);

    const bv = 108 + Math.floor(rand() * 44);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Minimalist luxury studio alignment grid
  ctx.strokeStyle = lineHex;
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, 224, 480);

  // Center spine alignment line
  ctx.beginPath();
  ctx.moveTo(128, 52);
  ctx.lineTo(128, 460);
  ctx.stroke();

  // Horizontal posture guide marks
  for (const gy of [104, 256, 408]) {
    ctx.beginPath();
    ctx.moveTo(48, gy);
    ctx.lineTo(208, gy);
    ctx.stroke();
  }

  // Subtle center medallion
  ctx.beginPath();
  ctx.arc(128, 256, 22, 0, Math.PI * 2);
  ctx.stroke();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bumpMap = new THREE.CanvasTexture(bc);

  return new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.008,
    roughness: 0.86,
    metalness: 0.02
  });
}

/** Creates matte obsidian anti-burst Swiss ball material with molded concentric ribs */
function createSwissBallMaterial(): THREE.MeshStandardMaterial {
  const [c, ctx] = makeCanvas2D(512, 256);
  const [bc, bctx] = makeCanvas2D(512, 256);

  ctx.fillStyle = '#1b1d24';
  ctx.fillRect(0, 0, 512, 256);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 256);

  // Concentric anti-slip molded ribs
  for (let y = 24; y < 236; y += 14) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.fillRect(0, y, 512, 3);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fillRect(0, y + 3, 512, 2);

    bctx.fillStyle = '#c8c8c8';
    bctx.fillRect(0, y, 512, 3);
    bctx.fillStyle = '#424242';
    bctx.fillRect(0, y + 3, 512, 2);
  }

  // Subtle champagne AURA print
  ctx.fillStyle = 'rgba(216, 180, 124, 0.62)';
  ctx.font = '700 22px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AURA · 65CM', 256, 128);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bc);

  return new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.008,
    roughness: 0.54,
    metalness: 0.08
  });
}

/** Creates woven acoustic grille texture for studio speakers */
function createAcousticGrilleMaterial(): THREE.MeshStandardMaterial {
  const [c, ctx] = makeCanvas2D(128, 128);
  const [bc, bctx] = makeCanvas2D(128, 128);

  ctx.fillStyle = '#181a20';
  ctx.fillRect(0, 0, 128, 128);
  bctx.fillStyle = '#606060';
  bctx.fillRect(0, 0, 128, 128);

  for (let y = 0; y < 128; y += 4) {
    for (let x = 0; x < 128; x += 4) {
      const alt = ((x + y) / 4) % 2 === 0;
      ctx.fillStyle = alt ? '#252831' : '#13151a';
      ctx.fillRect(x, y, 3, 3);
      bctx.fillStyle = alt ? '#b8b8b8' : '#303030';
      bctx.fillRect(x, y, 3, 3);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 5);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(4, 5);

  return new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.01,
    roughness: 0.85,
    metalness: 0.12
  });
}

/* -------------------------------------------------------------------------- */
/* Crisp 7-Segment LED Renderer for Wall-Mounted HIIT / WOD Timer             */
/* -------------------------------------------------------------------------- */

const SEVEN_SEG_MAP: Record<string, number> = {
  '0': 0b1111110,
  '1': 0b0110000,
  '2': 0b1101101,
  '3': 0b1111001,
  '4': 0b0110011,
  '5': 0b1011011,
  '6': 0b1011111,
  '7': 0b1110000,
  '8': 0b1111111,
  '9': 0b1111011,
  '-': 0b0000001
};

function drawHSegment(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  thick: number
): void {
  const half = thick * 0.5;
  ctx.beginPath();
  ctx.moveTo(x + half, y);
  ctx.lineTo(x + len - half, y);
  ctx.lineTo(x + len, y + half);
  ctx.lineTo(x + len - half, y + thick);
  ctx.lineTo(x + half, y + thick);
  ctx.lineTo(x, y + half);
  ctx.closePath();
  ctx.fill();
}

function drawVSegment(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  thick: number,
  len: number
): void {
  const half = thick * 0.5;
  ctx.beginPath();
  ctx.moveTo(x + half, y);
  ctx.lineTo(x + thick, y + half);
  ctx.lineTo(x + thick, y + len - half);
  ctx.lineTo(x + half, y + len);
  ctx.lineTo(x, y + len - half);
  ctx.lineTo(x, y + half);
  ctx.closePath();
  ctx.fill();
}

function drawSevenSegmentDigit(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  digit: string,
  litColor: string,
  ghostColor: string
): void {
  const mask = SEVEN_SEG_MAP[digit] ?? 0;
  const t = Math.max(6, Math.round(w * 0.175));
  const gap = 2.5;
  const hLen = w - t - gap * 2;
  const vLen = (h - t * 1.5) * 0.5 - gap * 1.5;

  const segs: { bit: number; draw: () => void }[] = [
    { bit: 0b1000000, draw: () => drawHSegment(ctx, x + t * 0.5 + gap, y, hLen, t) }, // A (top)
    { bit: 0b0100000, draw: () => drawVSegment(ctx, x + w - t, y + t * 0.5 + gap, t, vLen) }, // B (top-right)
    { bit: 0b0010000, draw: () => drawVSegment(ctx, x + w - t, y + h * 0.5 + gap * 0.5, t, vLen) }, // C (bot-right)
    { bit: 0b0001000, draw: () => drawHSegment(ctx, x + t * 0.5 + gap, y + h - t, hLen, t) }, // D (bottom)
    { bit: 0b0000100, draw: () => drawVSegment(ctx, x, y + h * 0.5 + gap * 0.5, t, vLen) }, // E (bot-left)
    { bit: 0b0000010, draw: () => drawVSegment(ctx, x, y + t * 0.5 + gap, t, vLen) }, // F (top-left)
    { bit: 0b0000001, draw: () => drawHSegment(ctx, x + t * 0.5 + gap, y + h * 0.5 - t * 0.5, hLen, t) } // G (mid)
  ];

  // Ghost unlit segments first
  ctx.save();
  ctx.shadowBlur = 0;
  ctx.fillStyle = ghostColor;
  for (const s of segs) {
    if ((mask & s.bit) === 0) s.draw();
  }

  // Lit glowing segments
  ctx.fillStyle = litColor;
  ctx.shadowColor = litColor;
  ctx.shadowBlur = 12;
  for (const s of segs) {
    if ((mask & s.bit) !== 0) s.draw();
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 1. 10m Architectural Charcoal Sprint Turf Lane                             */
/* -------------------------------------------------------------------------- */

function buildSprintTurfLane(ctx: SceneContext, parent: THREE.Group): void {
  const { x, z, width, length } = LAYOUT.turfLane;
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  // Recessed shock-absorbing dark rubber sub-base (height 0.0115m -> flush under turf surface)
  const subBase = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.02, 0.0115, length + 0.02),
    ctx.materials.rubberGrip
  );
  subBase.position.y = 0.00575;
  subBase.receiveShadow = true;
  g.add(subBase);

  // Charcoal sprint turf surface cleanly at y = 0.012 (0M at South +Z, 8M & chevrons pointing North -Z)
  const turfGeo = new THREE.PlaneGeometry(width, length);
  turfGeo.rotateX(-Math.PI / 2);
  const turfMesh = new THREE.Mesh(turfGeo, ctx.materials.sprintTurf);
  turfMesh.position.y = 0.012;
  turfMesh.receiveShadow = true;
  g.add(turfMesh);

  // Ultra-slim brushed champagne-brass architectural side border trim strips + mitered end rails
  const trimW = 0.032;
  const trimH = 0.0155;
  const sideRailGeo = createBeveledBox(trimW, trimH, length + trimW * 2, 0.004, 0.003);
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(sideRailGeo, ctx.materials.champagneBrass);
    rail.position.set(side * (width / 2 + trimW / 2 + 0.004), trimH / 2, 0);
    rail.receiveShadow = true;
    g.add(rail);

    // Subtle dark architectural shadow-gap strip along inner edge
    const gapStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.008, 0.013, length),
      ctx.materials.matteBlackMetal
    );
    gapStrip.position.set(side * (width / 2 + 0.002), 0.0065, 0);
    g.add(gapStrip);
  }

  const endRailGeo = createBeveledBox(width + trimW * 2 + 0.008, trimH, trimW, 0.004, 0.003);
  for (const end of [-1, 1]) {
    const endRail = new THREE.Mesh(endRailGeo, ctx.materials.champagneBrass);
    endRail.position.set(0, trimH / 2, end * (length / 2 + trimW / 2 + 0.002));
    endRail.receiveShadow = true;
    g.add(endRail);
  }

  // Micro flush stainless perimeter anchor rivets along brass trim
  const studGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.003, 10);
  for (const side of [-1, 1]) {
    for (let sz = -length / 2 + 0.45; sz <= length / 2 - 0.4; sz += 1.3) {
      const stud = new THREE.Mesh(studGeo, ctx.materials.brushedTitanium);
      stud.position.set(side * (width / 2 + trimW / 2 + 0.004), trimH + 0.001, sz);
      g.add(stud);
    }
  }

  parent.add(g);
}

/* -------------------------------------------------------------------------- */
/* 2. Commercial Prowler Push Sled (Interactive Sprint + 20/60/100kg Plates)  */
/* -------------------------------------------------------------------------- */

function buildProwlerSled(ctx: SceneContext, parent: THREE.Group): void {
  const { x, z, rotY } = LAYOUT.prowlerSled;
  const sledGroup = new THREE.Group();
  sledGroup.position.set(x, 0.0125, z);
  sledGroup.rotation.y = rotY;

  // Twin heavy obsidian-steel upturned curved skis (x = ±0.34m)
  const skiX = 0.34;
  for (const side of [-1, 1]) {
    const ski = new THREE.Group();
    ski.position.x = side * skiX;

    // Flat bottom UHMW low-friction glide wear shoe
    const wearShoe = new THREE.Mesh(
      createBeveledBox(0.115, 0.012, 0.84, 0.01, 0.004),
      ctx.materials.rubberGrip
    );
    wearShoe.position.y = 0.006;
    ski.add(wearShoe);

    // Main heavy beveled obsidian steel ski runner plate
    const runner = new THREE.Mesh(
      createBeveledBox(0.112, 0.018, 0.82, 0.012, 0.005),
      ctx.materials.obsidianSteel
    );
    runner.position.y = 0.021;
    ski.add(runner);

    // Curved upturned front & rear ski tips (paired beveled curved rails + tip plate)
    for (const dir of [-1, 1]) {
      for (const offset of [-0.042, 0.042]) {
        const tipRail = createTubeStrut(
          [
            [offset, 0.022, dir * 0.36],
            [offset, 0.032, dir * 0.45],
            [offset, 0.068, dir * 0.51],
            [offset, 0.118, dir * 0.54]
          ],
          0.012,
          ctx.materials.obsidianSteel,
          14,
          8
        );
        ski.add(tipRail);
      }
      // Upturned curved nose scoop bridge
      const scoop = new THREE.Mesh(
        createBeveledBox(0.106, 0.014, 0.13, 0.008, 0.004),
        ctx.materials.obsidianSteel
      );
      scoop.position.set(0, 0.062, dir * 0.485);
      scoop.rotation.x = dir * -0.78;
      ski.add(scoop);
    }

    // Twin arched tubular reinforcement ribs atop each ski
    const archRib = createTubeStrut(
      [
        [0, 0.03, -0.34],
        [0, 0.088, -0.22],
        [0, 0.095, 0.0],
        [0, 0.088, 0.22],
        [0, 0.03, 0.34]
      ],
      0.018,
      ctx.materials.obsidianSteel,
      20,
      10
    );
    ski.add(archRib);

    // Stainless steel mounting hex bolts
    const boltGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.008, 6);
    for (const bz of [-0.28, 0, 0.28]) {
      const bolt = new THREE.Mesh(boltGeo, ctx.materials.chromePolished);
      bolt.position.set(0, 0.034, bz);
      ski.add(bolt);
    }

    sledGroup.add(ski);
  }

  // Triangular / A-frame heavy beveled deck plate connecting twin skis
  const deckShape = new THREE.Shape();
  deckShape.moveTo(-0.37, -0.38);
  deckShape.lineTo(0.37, -0.38);
  deckShape.lineTo(0.37, -0.20);
  deckShape.lineTo(0.14, 0.36);
  deckShape.lineTo(-0.14, 0.36);
  deckShape.lineTo(-0.37, -0.20);
  deckShape.closePath();

  const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.007,
    bevelThickness: 0.007
  });
  deckGeo.rotateX(-Math.PI / 2);
  const deckMesh = new THREE.Mesh(deckGeo, ctx.materials.obsidianSteel);
  deckMesh.position.set(0, 0.056, 0.0);
  sledGroup.add(deckMesh);

  // Front & rear heavy rectangular cross-beams tying the skis rigidly together
  const rearCrossBeam = new THREE.Mesh(
    createBeveledBox(0.76, 0.056, 0.072, 0.01, 0.006),
    ctx.materials.obsidianSteel
  );
  rearCrossBeam.position.set(0, 0.068, 0.34);
  sledGroup.add(rearCrossBeam);

  const frontCrossBeam = new THREE.Mesh(
    createBeveledBox(0.74, 0.052, 0.066, 0.01, 0.006),
    ctx.materials.obsidianSteel
  );
  frontCrossBeam.position.set(0, 0.064, -0.31);
  sledGroup.add(frontCrossBeam);

  // Brushed champagne-brass accent plate & front pull-harness chrome D-ring
  const brassBadge = new THREE.Mesh(
    createBeveledBox(0.24, 0.036, 0.014, 0.006, 0.003),
    ctx.materials.champagneBrass
  );
  brassBadge.position.set(0, 0.068, 0.378);
  sledGroup.add(brassBadge);

  const hitchRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.032, 0.008, 10, 20),
    ctx.materials.chromePolished
  );
  hitchRing.rotation.x = Math.PI / 2;
  hitchRing.position.set(0, 0.065, -0.375);
  sledGroup.add(hitchRing);

  // Twin tall chrome vertical push poles (1.02m tall) with rubberized grip sleeves
  const poleH = 1.02;
  for (const side of [-1, 1]) {
    const px = side * 0.31;
    const pz = 0.34;

    // Flanged obsidian-steel socket collar + anodized red quick-release pin
    const socket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.04, 0.14, 18),
      ctx.materials.matteBlackMetal
    );
    socket.position.set(px, 0.13, pz);
    sledGroup.add(socket);

    const pinKnob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.028, 12),
      ctx.materials.anodizedRed
    );
    pinKnob.rotation.z = Math.PI / 2;
    pinKnob.position.set(px + side * 0.045, 0.145, pz);
    sledGroup.add(pinKnob);

    // Tall vertical chrome push pole
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0235, 0.0235, poleH, 20),
      ctx.materials.chromePolished
    );
    pole.position.set(px, 0.08 + poleH / 2, pz);
    sledGroup.add(pole);

    // Ergonomic rubberized grip sleeve on upper section
    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0275, 0.0275, 0.56, 20),
      ctx.materials.rubberGrip
    );
    grip.position.set(px, 0.74, pz);
    sledGroup.add(grip);

    // Machined champagne-brass collar rings & domed top cap
    for (const cy of [0.455, 1.025]) {
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0295, 0.0295, 0.016, 20),
        ctx.materials.champagneBrass
      );
      collar.position.set(px, cy, pz);
      sledGroup.add(collar);
    }

    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 16, 12),
      ctx.materials.champagneBrass
    );
    cap.position.set(px, 0.08 + poleH, pz);
    sledGroup.add(cap);
  }

  // Low horizontal push handles (dual-height push bar on front/low side for explosive low drive)
  const lowHandleBar = createTubeStrut(
    [
      [-0.31, 0.08, -0.31],
      [-0.31, 0.34, -0.36],
      [-0.24, 0.38, -0.38],
      [0.24, 0.38, -0.38],
      [0.31, 0.34, -0.36],
      [0.31, 0.08, -0.31]
    ],
    0.02,
    ctx.materials.obsidianSteel,
    24,
    12
  );
  sledGroup.add(lowHandleBar);

  // Twin low knurled/rubberized grip sleeves on the horizontal push bar
  for (const gx of [-0.14, 0.14]) {
    const lowGrip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.2, 16),
      ctx.materials.rubberGrip
    );
    lowGrip.rotation.z = Math.PI / 2;
    lowGrip.position.set(gx, 0.38, -0.38);
    sledGroup.add(lowGrip);
  }

  // Rear low horizontal spur push handles protruding smoothly behind the tall poles
  for (const side of [-1, 1]) {
    const lowSpur = createTubeStrut(
      [
        [side * 0.31, 0.32, 0.34],
        [side * 0.31, 0.32, 0.48],
        [side * 0.22, 0.32, 0.50]
      ],
      0.017,
      ctx.materials.knurledChrome,
      12,
      10
    );
    sledGroup.add(lowSpur);

    const spurCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.019, 12, 10),
      ctx.materials.champagneBrass
    );
    spurCap.position.set(side * 0.22, 0.32, 0.50);
    sledGroup.add(spurCap);
  }

  // Central stainless Olympic loading post + bumper base pad
  const postBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.074, 0.026, 24),
    ctx.materials.champagneBrass
  );
  postBase.position.set(0, 0.088, 0.0);
  sledGroup.add(postBase);

  const bumperStop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.098, 0.018, 24),
    ctx.materials.rubberGrip
  );
  bumperStop.position.set(0, 0.106, 0.0);
  sledGroup.add(bumperStop);

  const loadPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0245, 0.0245, 0.48, 22),
    ctx.materials.chromePolished
  );
  loadPost.position.set(0, 0.106 + 0.24, 0.0);
  sledGroup.add(loadPost);

  const postTip = new THREE.Mesh(
    new THREE.SphereGeometry(0.0245, 16, 12),
    ctx.materials.champagneBrass
  );
  postTip.position.set(0, 0.106 + 0.48, 0.0);
  sledGroup.add(postTip);

  // Stackable 20kg Olympic bumper plates (1 plate = 20kg, 3 plates = 60kg, 5 plates = 100kg)
  const plateStack: THREE.Group[] = [];
  const plateBaseY = 0.115 + 0.026;
  const platePitch = 0.053;
  for (let i = 0; i < 5; i++) {
    const plate = createOlympicPlate(20, ctx.materials);
    plate.rotation.z = Math.PI / 2;
    plate.rotation.y = i * 0.55;
    plate.position.set(0, plateBaseY + i * platePitch, 0);
    sledGroup.add(plate);
    plateStack.push(plate);
  }

  // Machined anodized-red Olympic lock-jaw collar resting atop active plate stack
  const lockCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044, 0.044, 0.036, 20),
    ctx.materials.anodizedRed
  );
  sledGroup.add(lockCollar);

  enableShadows(sledGroup, true, true);
  parent.add(sledGroup);

  // Interactive State & Physics
  let running = false;
  let weightKg: '20' | '60' | '100' = '60';
  let platePopTimer = 0;

  const zStart: number = LAYOUT.prowlerSled.z; // -0.65
  const zEnd = -5.1;
  let currentZ: number = zStart;
  let phase: 'north' | 'pauseNorth' | 'south' | 'pauseSouth' = 'north';
  let phaseT = 0;
  let currentVel = 0;

  const syncPlateStack = (animateDrop: boolean) => {
    const count = weightKg === '20' ? 1 : weightKg === '60' ? 3 : 5;
    for (let i = 0; i < plateStack.length; i++) {
      plateStack[i].visible = i < count;
      if (animateDrop && i < count) {
        plateStack[i].position.y = plateBaseY + i * platePitch + 0.055;
      } else {
        plateStack[i].position.y = plateBaseY + i * platePitch;
      }
    }
    lockCollar.position.set(0, plateBaseY + count * platePitch - 0.008, 0);
    if (animateDrop) {
      platePopTimer = 0.25;
    }
  };
  syncPlateStack(false);

  const getControls = (): EquipmentControl[] => [
    {
      type: 'toggle',
      key: 'running',
      label: '推雪橇冲刺',
      activeLabel: '停止冲刺',
      value: running
    },
    {
      type: 'select',
      key: 'weight',
      label: '配重片',
      options: [
        { value: '20', label: '20 kg' },
        { value: '60', label: '60 kg' },
        { value: '100', label: '100 kg' }
      ],
      value: weightKg
    }
  ];

  const onControlChange = (key: string, value: boolean | number | string) => {
    if (key === 'running') {
      running = Boolean(value);
      if (running) {
        ctx.audio.playWhoosh(240, 0.35);
      }
    } else if (key === 'weight') {
      const next = String(value);
      if (next === '20' || next === '60' || next === '100') {
        if (next !== weightKg) {
          weightKg = next;
          syncPlateStack(true);
          ctx.audio.playPlateClink();
        }
      }
    }
  };

  ctx.registerInteractive({
    id: 'functional-prowler-sled',
    name: '商业推拉雪橇 Prowler',
    zone: '功能草坪区',
    description: '重载精钢双滑橇配 50mm 奥林匹克配重立柱，支持高/低双位爆发冲刺。',
    object: sledGroup,
    focusPosition: new THREE.Vector3(4.15, 1.55, 1.15),
    focusTarget: new THREE.Vector3(6.05, 0.52, -1.25),
    getControls,
    onControlChange,
    onQuickInteract: () => {
      onControlChange('running', !running);
    },
    update: (dt: number, elapsed: number) => {
      const step = Math.min(dt, 0.05);

      // Settle newly stacked plates cleanly onto the loading post
      if (platePopTimer > 0) {
        platePopTimer = Math.max(0, platePopTimer - step);
        const count = weightKg === '20' ? 1 : weightKg === '60' ? 3 : 5;
        for (let i = 0; i < count; i++) {
          const targetY = plateBaseY + i * platePitch;
          plateStack[i].position.y += (targetY - plateStack[i].position.y) * Math.min(1, step * 22);
        }
      }

      // Speed factor scales subtly with loaded bumper weight
      const speedScale = weightKg === '20' ? 1.18 : weightKg === '60' ? 1.0 : 0.8;

      if (running) {
        if (phase === 'north') {
          const distRemaining = Math.max(0, currentZ - zEnd);
          const distTraveled = Math.max(0, zStart - currentZ);
          // Realistic explosive sprint acceleration & turf-friction deceleration into turnaround
          const accelFactor = THREE.MathUtils.clamp(0.35 + distTraveled * 0.9, 0.35, 1.0);
          const brakeFactor = THREE.MathUtils.clamp(distRemaining / 0.85, 0.22, 1.0);
          const targetSpeed = 2.45 * speedScale * Math.min(accelFactor, brakeFactor);
          currentVel += (-targetSpeed - currentVel) * Math.min(1, step * 7.5);
          currentZ += currentVel * step;

          if (currentZ <= zEnd + 0.015) {
            currentZ = zEnd;
            currentVel = 0;
            phase = 'pauseNorth';
            phaseT = 0;
          }
        } else if (phase === 'pauseNorth') {
          phaseT += step;
          if (phaseT >= 0.72) {
            phase = 'south';
            phaseT = 0;
            ctx.audio.playWhoosh(240, 0.35);
          }
        } else if (phase === 'south') {
          const distRemaining = Math.max(0, zStart - currentZ);
          const distTraveled = Math.max(0, currentZ - zEnd);
          const accelFactor = THREE.MathUtils.clamp(0.35 + distTraveled * 0.85, 0.35, 1.0);
          const brakeFactor = THREE.MathUtils.clamp(distRemaining / 0.8, 0.22, 1.0);
          const targetSpeed = 2.05 * speedScale * Math.min(accelFactor, brakeFactor);
          currentVel += (targetSpeed - currentVel) * Math.min(1, step * 7.0);
          currentZ += currentVel * step;

          if (currentZ >= zStart - 0.015) {
            currentZ = zStart;
            currentVel = 0;
            phase = 'pauseSouth';
            phaseT = 0;
          }
        } else {
          phaseT += step;
          if (phaseT >= 0.58) {
            phase = 'north';
            phaseT = 0;
            ctx.audio.playWhoosh(240, 0.35);
          }
        }
      } else {
        // Gentle friction braking when stopped
        currentVel *= Math.max(0, 1 - step * 6.5);
        currentZ = THREE.MathUtils.clamp(currentZ + currentVel * step, zEnd, zStart);
      }

      sledGroup.position.z = currentZ;
      // Subtle turf vibration & forward lean proportional to velocity
      const speedMag = Math.abs(currentVel);
      sledGroup.rotation.x =
        THREE.MathUtils.clamp(currentVel * 0.008, -0.02, 0.02) +
        (speedMag > 0.1 ? Math.sin(elapsed * 32) * 0.0022 * Math.min(1, speedMag) : 0);
    }
  });

  ctx.registerCollider({
    minX: x - 0.48,
    maxX: x + 0.48,
    minZ: z - 0.52,
    maxZ: z + 0.52
  });
  ctx.registerAO({
    x,
    z,
    w: 1.05,
    d: 1.18,
    strength: 0.48,
    blur: 14
  });
}

/* -------------------------------------------------------------------------- */
/* 3. Anchored Battle Ropes with Zero-GC Real-Time 3D Travelling Wave Physics */
/* -------------------------------------------------------------------------- */

interface BattleRopeRig {
  geometry: THREE.BufferGeometry;
  posAttr: THREE.BufferAttribute;
  normAttr: THREE.BufferAttribute;
  posArr: Float32Array;
  normArr: Float32Array;
  centerX: Float32Array;
  centerY: Float32Array;
  centerZ: Float32Array;
  handleGroup: THREE.Group;
  side: -1 | 1;
}

function buildBattleRopes(ctx: SceneContext, parent: THREE.Group): void {
  const { x, z, rotY } = LAYOUT.battleRopes;
  const ropesGroup = new THREE.Group();
  ropesGroup.position.set(x, 0, z);
  ropesGroup.rotation.y = rotY;

  // Heavy bolted matte-black steel floor anchor plate
  const anchorPlate = new THREE.Mesh(
    createBeveledBox(0.38, 0.022, 0.32, 0.022, 0.006),
    ctx.materials.matteBlackMetal
  );
  anchorPlate.position.y = 0.011;
  ropesGroup.add(anchorPlate);

  // Subtle champagne-brass inlay collar around anchor U-ring
  const anchorTrim = new THREE.Mesh(
    createBeveledBox(0.22, 0.008, 0.16, 0.014, 0.003),
    ctx.materials.champagneBrass
  );
  anchorTrim.position.y = 0.023;
  ropesGroup.add(anchorTrim);

  // 4 chrome concrete expansion bolts
  const anchorBoltGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.014, 6);
  for (const bx of [-0.145, 0.145]) {
    for (const bz of [-0.115, 0.115]) {
      const bolt = new THREE.Mesh(anchorBoltGeo, ctx.materials.chromePolished);
      bolt.position.set(bx, 0.025, bz);
      ropesGroup.add(bolt);
    }
  }

  // Heavy arched chrome U-ring anchor shackle
  const uRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.064, 0.0145, 14, 28, Math.PI),
    ctx.materials.chromePolished
  );
  uRing.position.set(0, 0.024, 0.01);
  ropesGroup.add(uRing);

  // Protective dark Cordura abrasion sleeve looping through the U-ring
  const anchorSleeve = new THREE.Mesh(
    new THREE.TorusGeometry(0.042, 0.026, 12, 24, Math.PI * 1.1),
    ctx.materials.rubberGrip
  );
  anchorSleeve.rotation.x = Math.PI / 2;
  anchorSleeve.rotation.z = Math.PI * 0.95;
  anchorSleeve.position.set(0, 0.052, 0.042);
  ropesGroup.add(anchorSleeve);

  // Zero-GC tubular wave geometry constants
  const SEGMENTS = 48;
  const RADIAL = 8;
  const RINGS = SEGMENTS + 1;
  const VERTS_PER_RING = RADIAL + 1;
  const VERT_COUNT = RINGS * VERTS_PER_RING;
  const ROPE_RADIUS = 0.024;
  const ROPE_LENGTH = 4.2;

  const cosTable = new Float32Array(VERTS_PER_RING);
  const sinTable = new Float32Array(VERTS_PER_RING);
  for (let j = 0; j < VERTS_PER_RING; j++) {
    const theta = (j / RADIAL) * Math.PI * 2;
    cosTable[j] = Math.cos(theta);
    sinTable[j] = Math.sin(theta);
  }

  // Shared topology index buffer
  const indices = new Uint16Array(SEGMENTS * RADIAL * 6);
  let ptr = 0;
  for (let i = 0; i < SEGMENTS; i++) {
    const rowA = i * VERTS_PER_RING;
    const rowB = (i + 1) * VERTS_PER_RING;
    for (let j = 0; j < RADIAL; j++) {
      const a = rowA + j;
      const b = rowB + j;
      const c = rowB + j + 1;
      const d = rowA + j + 1;
      indices[ptr++] = a;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = c;
      indices[ptr++] = b;
    }
  }

  const ropeMat = createBraidedRopeMaterial();
  const rigs: BattleRopeRig[] = [];

  for (const side of [-1, 1] as const) {
    const posArr = new Float32Array(VERT_COUNT * 3);
    const normArr = new Float32Array(VERT_COUNT * 3);
    const uvArr = new Float32Array(VERT_COUNT * 2);

    for (let i = 0; i < RINGS; i++) {
      const u = i / SEGMENTS;
      for (let j = 0; j < VERTS_PER_RING; j++) {
        const vIdx = (i * VERTS_PER_RING + j) * 2;
        uvArr[vIdx] = u;
        uvArr[vIdx + 1] = j / RADIAL;
      }
    }

    const geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(posArr, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const normAttr = new THREE.BufferAttribute(normArr, 3);
    normAttr.setUsage(THREE.DynamicDrawUsage);

    geometry.setAttribute('position', posAttr);
    geometry.setAttribute('normal', normAttr);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    // Generous static bounding sphere so dynamic wave peaks never get frustum-culled
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(side * 0.34, 0.55, 2.1), 3.15);

    const mesh = new THREE.Mesh(geometry, ropeMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    ropesGroup.add(mesh);

    // Matte-black heat-shrunk end grip + champagne-brass end cap aligned dynamically to rope tip
    const handleGroup = new THREE.Group();

    const brassCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.027, 0.026, 0.018, 16),
      ctx.materials.champagneBrass
    );
    brassCollar.position.y = 0.008;
    handleGroup.add(brassCollar);

    const gripSleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0265, 0.0265, 0.21, 16),
      ctx.materials.rubberGrip
    );
    gripSleeve.position.y = 0.115;
    handleGroup.add(gripSleeve);

    // Subtle heat-shrink grip ring ridges
    for (let r = 0; r < 5; r++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.0265, 0.0022, 6, 16),
        ctx.materials.matteBlackMetal
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.045 + r * 0.036;
      handleGroup.add(ring);
    }

    const endCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.027, 0.02, 16),
      ctx.materials.champagneBrass
    );
    endCap.position.y = 0.226;
    handleGroup.add(endCap);

    const endDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 14, 10),
      ctx.materials.champagneBrass
    );
    endDome.position.y = 0.236;
    handleGroup.add(endDome);

    ropesGroup.add(handleGroup);

    rigs.push({
      geometry,
      posAttr,
      normAttr,
      posArr,
      normArr,
      centerX: new Float32Array(RINGS),
      centerY: new Float32Array(RINGS),
      centerZ: new Float32Array(RINGS),
      handleGroup,
      side
    });
  }

  enableShadows(ropesGroup, true, true);
  parent.add(ropesGroup);

  // Interactive State
  let running = false;
  let mode: 'alt' | 'sync' = 'alt';
  let intensity = 7;
  let activeBlend = 0;
  let wavePhase = 0;
  let lastThumpHalfCycle = -1;

  // Pre-allocated scratch vectors for zero-GC handle orientation
  const upAxis = new THREE.Vector3(0, 1, 0);
  const tipTangent = new THREE.Vector3();

  const updateRopeGeometry = (rig: BattleRopeRig, phase: number, blend: number) => {
    const side = rig.side;
    const phaseOffset = mode === 'alt' && side === 1 ? Math.PI : 0;
    const intensityNorm = (intensity - 1) / 9; // 0..1
    const waveAmp = (0.14 + intensityNorm * 0.24) * blend;
    const waveNumber = 7.4 + intensityNorm * 3.8; // spatial wave density
    const activeLen = ROPE_LENGTH - blend * (0.24 + intensityNorm * 0.22);

    const cx = rig.centerX;
    const cy = rig.centerY;
    const cz = rig.centerZ;

    // 1. Compute centerline 3D curve with travelling wave + floor bounce
    for (let i = 0; i < RINGS; i++) {
      const u = i / SEGMENTS; // 0 = anchor, 1 = south handle

      // Smooth fan-out from anchor U-ring (±0.036m) to ±0.34m lane spacing
      const spreadT = Math.min(1, u * 3.4);
      const smoothSpread = spreadT * spreadT * (3 - 2 * spreadT);
      const baseX = side * (0.034 + (0.34 - 0.034) * smoothSpread);

      // Gentle organic resting S-curve when idle on the floor
      const restCurl = Math.sin(u * Math.PI * 2.4 + side * 0.9) * 0.042 * u * (1 - blend);

      // Travelling wave propagates Northward from handle (u=1) toward anchor (u=0)
      const travelArg = phase - (1 - u) * waveNumber + phaseOffset;
      const anchorTaper = Math.min(1, u * 4.2);
      const smoothAnchor = anchorTaper * anchorTaper * (3 - 2 * anchorTaper);
      const spatialDamp = 0.26 + 0.74 * Math.pow(u, 0.72);

      const primaryWave = Math.sin(travelArg) * waveAmp * smoothAnchor * spatialDamp;
      const secondaryWhip = Math.sin(travelArg * 2.0 + 0.5) * waveAmp * 0.14 * smoothAnchor * u;

      // Subtle lateral volumetric shimmer while whipping
      const lateralWave =
        Math.cos(travelArg * 0.5 + side * 0.6) * (0.025 + intensityNorm * 0.035) * blend * smoothAnchor;

      // Baseline resting vs held-handle catenary elevation
      const anchorExitY = 0.028 * Math.exp(-u * 12);
      const heldLift = blend * (0.58 * Math.pow(u, 1.55) + 0.14 * Math.sin(u * Math.PI));
      const handleWhip = Math.sin(phase + phaseOffset) * (0.14 + intensityNorm * 0.15) * blend * Math.pow(u, 2.2);

      let y = 0.025 + anchorExitY + heldLift + primaryWave + secondaryWhip + handleWhip;

      // Realistic gravity floor bounce — never sink below y = 0.025
      if (y < 0.025) {
        y = 0.025 + (0.025 - y) * 0.14;
      }

      cx[i] = baseX + restCurl + lateralWave;
      cy[i] = y;
      cz[i] = 0.055 + u * (activeLen - 0.055);
    }

    // 2. Sweep orthonormal frame and write vertex positions & outward normals in-place
    const pos = rig.posArr;
    const norm = rig.normArr;

    for (let i = 0; i < RINGS; i++) {
      const iPrev = i > 0 ? i - 1 : 0;
      const iNext = i < SEGMENTS ? i + 1 : SEGMENTS;

      let tx = cx[iNext] - cx[iPrev];
      let ty = cy[iNext] - cy[iPrev];
      let tz = cz[iNext] - cz[iPrev];
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;

      // Reference Up = (0, 1, 0) unless tangent is nearly vertical
      let ux = 0;
      let uy = 1;
      let uz = 0;
      if (Math.abs(ty) > 0.96) {
        ux = 1;
        uy = 0;
      }

      // N = normalize(U × T)
      let nx = uy * tz - uz * ty;
      let ny = uz * tx - ux * tz;
      let nz = ux * ty - uy * tx;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;

      // B = T × N
      const bx = ty * nz - tz * ny;
      const by = tz * nx - tx * nz;
      const bz = tx * ny - ty * nx;

      const px = cx[i];
      const py = cy[i];
      const pz = cz[i];
      const ringOffset = i * VERTS_PER_RING;

      for (let j = 0; j < VERTS_PER_RING; j++) {
        const ca = cosTable[j];
        const sa = sinTable[j];
        const vx = ca * nx + sa * bx;
        const vy = ca * ny + sa * by;
        const vz = ca * nz + sa * bz;

        const outIdx = (ringOffset + j) * 3;
        norm[outIdx] = vx;
        norm[outIdx + 1] = vy;
        norm[outIdx + 2] = vz;

        pos[outIdx] = px + vx * ROPE_RADIUS;
        pos[outIdx + 1] = py + vy * ROPE_RADIUS;
        pos[outIdx + 2] = pz + vz * ROPE_RADIUS;
      }
    }

    rig.posAttr.needsUpdate = true;
    rig.normAttr.needsUpdate = true;

    // 3. Align heat-shrunk end grip cleanly to the south rope tip
    const last = SEGMENTS;
    tipTangent
      .set(cx[last] - cx[last - 1], cy[last] - cy[last - 1], cz[last] - cz[last - 1])
      .normalize();
    rig.handleGroup.position.set(cx[last], cy[last], cz[last]);
    rig.handleGroup.quaternion.setFromUnitVectors(upAxis, tipTangent);
  };

  // Initialize resting floor pose immediately
  for (const rig of rigs) {
    updateRopeGeometry(rig, 0, 0);
  }

  const getControls = (): EquipmentControl[] => [
    {
      type: 'toggle',
      key: 'running',
      label: '甩绳训练',
      activeLabel: '停止甩绳',
      value: running
    },
    {
      type: 'select',
      key: 'mode',
      label: '甩绳模式',
      options: [
        { value: 'alt', label: '交替波浪' },
        { value: 'sync', label: '同步双甩' }
      ],
      value: mode
    },
    {
      type: 'slider',
      key: 'intensity',
      label: '爆发强度',
      min: 1,
      max: 10,
      step: 1,
      unit: ' 级',
      value: intensity
    }
  ];

  const onControlChange = (key: string, value: boolean | number | string) => {
    if (key === 'running') {
      running = Boolean(value);
      if (running) {
        ctx.audio.playLowThump();
      }
    } else if (key === 'mode') {
      if (value === 'alt' || value === 'sync') {
        mode = value;
      }
    } else if (key === 'intensity') {
      intensity = THREE.MathUtils.clamp(Math.round(Number(value)), 1, 10);
    }
  };

  ctx.registerInteractive({
    id: 'functional-battle-ropes',
    name: '锚定战绳训练组',
    zone: '功能草坪区',
    description: '4.2m 高密度编织尼龙双战绳，实时三维行波动力学与地面弹性碰撞。',
    object: ropesGroup,
    focusPosition: new THREE.Vector3(6.45, 1.65, -0.35),
    focusTarget: new THREE.Vector3(8.35, 0.38, -3.55),
    getControls,
    onControlChange,
    onQuickInteract: () => {
      onControlChange('running', !running);
    },
    update: (dt: number) => {
      const step = Math.min(dt, 0.05);
      const targetBlend = running ? 1 : 0;
      const prevBlend = activeBlend;
      activeBlend += (targetBlend - activeBlend) * Math.min(1, step * (running ? 5.2 : 3.6));

      if (activeBlend < 0.002 && !running) {
        if (prevBlend >= 0.002) {
          activeBlend = 0;
          for (const rig of rigs) {
            updateRopeGeometry(rig, wavePhase, 0);
          }
        }
        return;
      }

      const omega = 6.2 + intensity * 1.05;
      wavePhase += omega * step;

      // Subtle rhythmic low thump on wave slams while active
      if (running && activeBlend > 0.65) {
        const beatStep = mode === 'alt' ? Math.PI : Math.PI * 2;
        const cycleIdx = Math.floor(wavePhase / beatStep);
        if (cycleIdx !== lastThumpHalfCycle) {
          lastThumpHalfCycle = cycleIdx;
          ctx.audio.playLowThump();
        }
      }

      for (const rig of rigs) {
        updateRopeGeometry(rig, wavePhase, activeBlend);
      }
    }
  });

  ctx.registerCollider({
    minX: x - 0.32,
    maxX: x + 0.32,
    minZ: z - 0.28,
    maxZ: z + 0.28
  });
  ctx.registerAO({
    x,
    z,
    w: 0.62,
    d: 0.56,
    strength: 0.52,
    blur: 12
  });
}

/* -------------------------------------------------------------------------- */
/* 4. Wall-Mounted Glowing LED HIIT / WOD Timer                               */
/* -------------------------------------------------------------------------- */

function buildHiitTimer(ctx: SceneContext, parent: THREE.Group): void {
  const { x, y, z, rotY } = LAYOUT.hiitTimer;
  const timerGroup = new THREE.Group();
  timerGroup.position.set(x, y, z);
  timerGroup.rotation.y = rotY;

  const w = 1.22;
  const h = 0.36;
  const d = 0.075;

  // Sleek beveled anodized obsidian aluminum enclosure
  const body = new THREE.Mesh(
    createBeveledBox(w, h, d, 0.024, 0.012),
    ctx.materials.obsidianSteel
  );
  timerGroup.add(body);

  // Rear concealed aluminum wall-mount cleat anchoring cleanly to the North walnut wall
  for (const bx of [-0.42, 0.42]) {
    const mount = new THREE.Mesh(
      createBeveledBox(0.08, 0.22, 0.025, 0.008, 0.004),
      ctx.materials.matteBlackMetal
    );
    mount.position.set(bx, 0, -d / 2 - 0.01);
    timerGroup.add(mount);
  }

  // Brushed champagne-brass precision perimeter accent bezel
  const trimThick = 0.012;
  const trimDepth = 0.018;
  const topBotGeo = createBeveledBox(w - 0.036, trimThick, trimDepth, 0.003, 0.002);
  for (const sy of [-1, 1]) {
    const bar = new THREE.Mesh(topBotGeo, ctx.materials.champagneBrass);
    bar.position.set(0, sy * (h / 2 - 0.016), d / 2 - 0.003);
    timerGroup.add(bar);
  }
  const sideBarGeo = createBeveledBox(trimThick, h - 0.036, trimDepth, 0.003, 0.002);
  for (const sx of [-1, 1]) {
    const bar = new THREE.Mesh(sideBarGeo, ctx.materials.champagneBrass);
    bar.position.set(sx * (w / 2 - 0.016), 0, d / 2 - 0.003);
    timerGroup.add(bar);
  }

  // High-resolution dynamic 2D LED CanvasTexture (640 x 192)
  const [canvas, c2d] = makeCanvas2D(640, 192);
  const timerTex = new THREE.CanvasTexture(canvas);
  timerTex.colorSpace = THREE.SRGBColorSpace;
  timerTex.anisotropy = 8;

  const screenMat = new THREE.MeshStandardMaterial({
    color: '#06070b',
    map: timerTex,
    emissive: '#ffffff',
    emissiveMap: timerTex,
    emissiveIntensity: 1.55,
    roughness: 0.72,
    metalness: 0.02,
    envMapIntensity: 0.12,
    toneMapped: false
  });

  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.072, h - 0.068), screenMat);
  screenMesh.position.set(0, 0, d / 2 + 0.002);
  timerGroup.add(screenMesh);

  enableShadows(timerGroup, true, true);
  parent.add(timerGroup);

  // Timer state — starts alive in TABATA 45/15 countdown!
  type TimerMode = 'tabata' | 'emom' | 'stopwatch';
  let running = true;
  let mode: TimerMode = 'tabata';
  let isWorkPhase = true;
  let round = 1;
  const maxTabataRounds = 8;
  const maxEmomRounds = 12;
  let timeSec = 45;
  let colonTimer = 0;
  let lastRenderKey = '';
  let audioArmed = false;

  const resetTimer = () => {
    round = 1;
    isWorkPhase = true;
    if (mode === 'tabata') {
      timeSec = 45;
    } else if (mode === 'emom') {
      timeSec = 60;
    } else {
      timeSec = 0;
    }
    lastRenderKey = '';
  };

  const renderLedCanvas = (colonOn: boolean) => {
    const displaySec = mode === 'stopwatch' ? Math.floor(timeSec) : Math.ceil(Math.max(0, timeSec));
    const mins = Math.min(99, Math.floor(displaySec / 60));
    const secs = displaySec % 60;

    let progress = 0;
    if (mode === 'tabata') {
      const span = isWorkPhase ? 45 : 15;
      progress = 1 - THREE.MathUtils.clamp(timeSec / span, 0, 1);
    } else if (mode === 'emom') {
      progress = 1 - THREE.MathUtils.clamp(timeSec / 60, 0, 1);
    } else {
      progress = (timeSec % 60) / 60;
    }
    const litCells = Math.round(progress * 32);

    const key = `${mode}|${running ? 1 : 0}|${isWorkPhase ? 1 : 0}|${round}|${mins}:${secs}|${colonOn ? 1 : 0}|${litCells}`;
    if (key === lastRenderKey) return;
    lastRenderKey = key;

    // Deep recessed matte-black LED panel backing
    c2d.fillStyle = '#06080d';
    c2d.fillRect(0, 0, 640, 192);

    // Subtle LED matrix hairline divider
    c2d.strokeStyle = 'rgba(216, 180, 124, 0.22)';
    c2d.lineWidth = 1.5;
    c2d.beginPath();
    c2d.moveTo(188, 18);
    c2d.lineTo(188, 140);
    c2d.stroke();

    // Determine primary glowing color
    const isRest = mode === 'tabata' && !isWorkPhase;
    const isWarning = mode === 'emom' && displaySec <= 3 && displaySec > 0;
    const digitColor =
      mode === 'stopwatch'
        ? '#ffd99c'
        : isRest || isWarning
          ? '#ff3d57'
          : '#2ef59d';
    const ghostColor = 'rgba(255, 255, 255, 0.055)';

    // Left Status Column: Mode Tag
    const modeLabel = mode === 'tabata' ? 'TABATA' : mode === 'emom' ? 'EMOM' : 'STOPWATCH';
    c2d.fillStyle = 'rgba(216, 180, 124, 0.16)';
    c2d.fillRect(22, 20, 148, 30);
    c2d.strokeStyle = 'rgba(216, 180, 124, 0.72)';
    c2d.lineWidth = 1.5;
    c2d.strokeRect(22, 20, 148, 30);

    c2d.fillStyle = '#f5d299';
    c2d.font = '700 17px "Segoe UI", sans-serif';
    c2d.textAlign = 'center';
    c2d.textBaseline = 'middle';
    c2d.fillText(modeLabel, 96, 35);

    // Phase Indicator (WORK / REST / RUN / PAUSE)
    const phaseText = !running
      ? 'PAUSED'
      : mode === 'stopwatch'
        ? 'ACTIVE'
        : isRest
          ? 'REST'
          : 'WORK';
    const phaseColor = !running ? '#f5b85b' : digitColor;

    c2d.save();
    c2d.fillStyle = phaseColor;
    c2d.shadowColor = phaseColor;
    c2d.shadowBlur = 10;
    c2d.beginPath();
    c2d.arc(38, 79, 7.5, 0, Math.PI * 2);
    c2d.fill();

    c2d.font = '800 26px "Segoe UI", sans-serif';
    c2d.textAlign = 'left';
    c2d.fillText(phaseText, 56, 80);
    c2d.restore();

    // Round Counter
    const roundText =
      mode === 'tabata'
        ? `R ${String(round).padStart(2, '0')} / ${String(maxTabataRounds).padStart(2, '0')}`
        : mode === 'emom'
          ? `M ${String(round).padStart(2, '0')} / ${String(maxEmomRounds).padStart(2, '0')}`
          : 'AURA WOD';

    c2d.fillStyle = '#c9d4e8';
    c2d.font = '700 22px "Segoe UI", monospace';
    c2d.textAlign = 'left';
    c2d.fillText(roundText, 24, 124);

    // Giant 7-Segment LED Clock (MM:SS)
    const dStr = `${String(mins).padStart(2, '0')}${String(secs).padStart(2, '0')}`;
    const dw = 68;
    const dh = 108;
    const dy = 24;
    drawSevenSegmentDigit(c2d, 214, dy, dw, dh, dStr[0], digitColor, ghostColor);
    drawSevenSegmentDigit(c2d, 300, dy, dw, dh, dStr[1], digitColor, ghostColor);

    // Blinking colon LED dots
    c2d.save();
    c2d.fillStyle = colonOn || !running ? digitColor : ghostColor;
    if (colonOn || !running) {
      c2d.shadowColor = digitColor;
      c2d.shadowBlur = 10;
    }
    c2d.beginPath();
    c2d.arc(394, dy + 35, 6.5, 0, Math.PI * 2);
    c2d.arc(394, dy + 74, 6.5, 0, Math.PI * 2);
    c2d.fill();
    c2d.restore();

    drawSevenSegmentDigit(c2d, 420, dy, dw, dh, dStr[2], digitColor, ghostColor);
    drawSevenSegmentDigit(c2d, 506, dy, dw, dh, dStr[3], digitColor, ghostColor);

    // Bottom 32-Cell Segmented LED Progress Bar
    const barX = 22;
    const barY = 154;
    const cellW = 14;
    const cellGap = 4.6;
    const cellH = 18;
    for (let i = 0; i < 32; i++) {
      const cxPos = barX + i * (cellW + cellGap);
      if (i < litCells) {
        c2d.save();
        c2d.fillStyle = digitColor;
        c2d.shadowColor = digitColor;
        c2d.shadowBlur = 6;
        c2d.fillRect(cxPos, barY, cellW, cellH);
        c2d.restore();
      } else {
        c2d.fillStyle = 'rgba(255, 255, 255, 0.06)';
        c2d.fillRect(cxPos, barY, cellW, cellH);
      }
    }

    timerTex.needsUpdate = true;
  };

  renderLedCanvas(true);

  const getControls = (): EquipmentControl[] => [
    {
      type: 'toggle',
      key: 'running',
      label: '开始计时',
      activeLabel: '暂停计时',
      value: running
    },
    {
      type: 'select',
      key: 'mode',
      label: '计时模式',
      options: [
        { value: 'tabata', label: 'Tabata 45/15' },
        { value: 'emom', label: 'EMOM 60s' },
        { value: 'stopwatch', label: '正计时' }
      ],
      value: mode
    },
    {
      type: 'action',
      key: 'reset',
      label: '重置计时'
    }
  ];

  const onControlChange = (key: string, value: boolean | number | string) => {
    audioArmed = true;
    if (key === 'running') {
      running = Boolean(value);
      ctx.audio.playDoubleBeep(running ? 880 : 620, running ? 1174 : 440);
      lastRenderKey = '';
      renderLedCanvas(true);
    } else if (key === 'mode') {
      if (value === 'tabata' || value === 'emom' || value === 'stopwatch') {
        mode = value;
        resetTimer();
        ctx.audio.playBeep(960, 0.08);
        renderLedCanvas(true);
      }
    } else if (key === 'reset') {
      resetTimer();
      ctx.audio.playDoubleBeep(740, 987);
      renderLedCanvas(true);
    }
  };

  ctx.registerInteractive({
    id: 'functional-hiit-timer',
    name: 'LED 智能 HIIT 墙挂计时器',
    zone: '功能草坪区',
    description: '高对比度七段式 LED 训练墙钟，支持 Tabata 45/15、EMOM 60s 与正计时模式。',
    object: timerGroup,
    focusPosition: new THREE.Vector3(6.05, 2.55, -4.35),
    focusTarget: new THREE.Vector3(6.05, 2.86, -6.82),
    getControls,
    onControlChange,
    onQuickInteract: () => {
      onControlChange('running', !running);
    },
    update: (dt: number) => {
      const step = Math.min(dt, 0.05);
      if (running) {
        colonTimer += step;
        if (mode === 'stopwatch') {
          timeSec = (timeSec + step) % 3600;
        } else {
          timeSec -= step;
          if (timeSec <= 0) {
            if (mode === 'tabata') {
              if (isWorkPhase) {
                isWorkPhase = false;
                timeSec = 15;
              } else {
                isWorkPhase = true;
                round = round >= maxTabataRounds ? 1 : round + 1;
                timeSec = 45;
              }
            } else {
              // EMOM 60s
              round = round >= maxEmomRounds ? 1 : round + 1;
              timeSec = 60;
            }
            if (audioArmed && !ctx.audio.isMuted()) {
              ctx.audio.playDoubleBeep();
            }
          }
        }
      }

      const colonOn = !running || Math.floor(colonTimer * 2) % 2 === 0;
      renderLedCanvas(colonOn);
    }
  });
}

/* -------------------------------------------------------------------------- */
/* 5. 3-in-1 Birch Plyometric Jump Box (Interactive 20" / 24" / 30" Flip)     */
/* -------------------------------------------------------------------------- */

function buildPlyoBox(ctx: SceneContext, parent: THREE.Group): void {
  const { x, z, rotY } = LAYOUT.plyoBox;
  const anchorGroup = new THREE.Group();
  anchorGroup.position.set(x, 0, z);
  anchorGroup.rotation.y = rotY;

  // Pivot group tumbles in 3D and adjusts height so the box sits flush at y = 0
  const boxPivot = new THREE.Group();
  anchorGroup.add(boxPivot);

  const dimX = 0.51; // 20"
  const dimY = 0.61; // 24"
  const dimZ = 0.76; // 30"

  // Chamfered solid birch plywood core carcass (rounded outer edges so no razor corners)
  const coreCarcass = new THREE.Mesh(
    createBeveledBox(dimX, dimY, dimZ, 0.022, 0.014),
    ctx.materials.plyoBirch
  );
  boxPivot.add(coreCarcass);

  // Flush stenciled plywood face panels (number corresponds to box height when that face is on top)
  const mat20 = createPlyoFaceMaterial(20, 51, 1501);
  const mat24 = createPlyoFaceMaterial(24, 61, 1502);
  const mat30 = createPlyoFaceMaterial(30, 76, 1503);

  const inset = 0.032;
  // ±X faces (20")
  const xFaceGeo = new THREE.PlaneGeometry(dimZ - inset, dimY - inset);
  for (const sx of [-1, 1]) {
    const face = new THREE.Mesh(xFaceGeo, mat20);
    face.position.x = sx * (dimX / 2 + 0.001);
    face.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    boxPivot.add(face);
  }

  // ±Y faces (24")
  const yFaceGeo = new THREE.PlaneGeometry(dimX - inset, dimZ - inset);
  for (const sy of [-1, 1]) {
    const face = new THREE.Mesh(yFaceGeo, mat24);
    face.position.y = sy * (dimY / 2 + 0.001);
    face.rotation.x = sy > 0 ? -Math.PI / 2 : Math.PI / 2;
    boxPivot.add(face);
  }

  // ±Z faces (30")
  const zFaceGeo = new THREE.PlaneGeometry(dimX - inset, dimY - inset);
  for (const sz of [-1, 1]) {
    const face = new THREE.Mesh(zFaceGeo, mat30);
    face.position.z = sz * (dimZ / 2 + 0.001);
    face.rotation.y = sz > 0 ? 0 : Math.PI;
    boxPivot.add(face);
  }

  // Recessed dark stadium-shaped side hand-grab cutouts on ±X and ±Z faces
  const slotShape = new THREE.Shape();
  const sw = 0.068;
  const sh = 0.022;
  slotShape.absarc(-sw, 0, sh, Math.PI / 2, (Math.PI * 3) / 2, false);
  slotShape.absarc(sw, 0, sh, -Math.PI / 2, Math.PI / 2, false);
  slotShape.closePath();

  const slotRimGeo = new THREE.ExtrudeGeometry(slotShape, {
    depth: 0.006,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.003,
    bevelThickness: 0.003
  });
  slotRimGeo.center();

  const darkCavityMat = new THREE.MeshStandardMaterial({
    color: '#0e0c0a',
    roughness: 0.92,
    metalness: 0.02
  });

  // Hand-grab slots positioned below the stenciled numbers on ±X and ±Z faces
  for (const sx of [-1, 1]) {
    const slot = new THREE.Mesh(slotRimGeo, darkCavityMat);
    slot.position.set(sx * (dimX / 2 - 0.001), -0.145, 0);
    slot.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    boxPivot.add(slot);
  }
  for (const sz of [-1, 1]) {
    const slot = new THREE.Mesh(slotRimGeo, darkCavityMat);
    slot.position.set(0, -0.145, sz * (dimZ / 2 - 0.001));
    slot.rotation.y = sz > 0 ? 0 : Math.PI;
    boxPivot.add(slot);
  }

  enableShadows(anchorGroup, true, true);
  parent.add(anchorGroup);

  // Interactive 3D tumble animation state
  type PlyoHeight = '20' | '24' | '30';
  let currentHeight: PlyoHeight = '24';

  const orientationMap: Record<PlyoHeight, { quat: THREE.Quaternion; halfH: number }> = {
    '24': { quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0)), halfH: dimY / 2 },
    '20': {
      quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)),
      halfH: dimX / 2
    },
    '30': {
      quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
      halfH: dimZ / 2
    }
  };

  const startQuat = orientationMap[currentHeight].quat.clone();
  const targetQuat = orientationMap[currentHeight].quat.clone();
  let startHalfH = orientationMap[currentHeight].halfH;
  let targetHalfH = orientationMap[currentHeight].halfH;
  let tumbleT = 1;
  let landSoundPlayed = true;

  boxPivot.quaternion.copy(targetQuat);
  boxPivot.position.y = targetHalfH;

  const setPlyoHeight = (next: PlyoHeight) => {
    if (next === currentHeight && tumbleT >= 1) return;
    currentHeight = next;
    startQuat.copy(boxPivot.quaternion);
    targetQuat.copy(orientationMap[next].quat);
    startHalfH = boxPivot.position.y;
    targetHalfH = orientationMap[next].halfH;
    tumbleT = 0;
    landSoundPlayed = false;
  };

  const getControls = (): EquipmentControl[] => [
    {
      type: 'select',
      key: 'height',
      label: '跳箱高度',
      options: [
        { value: '20', label: '20 英寸' },
        { value: '24', label: '24 英寸' },
        { value: '30', label: '30 英寸' }
      ],
      value: currentHeight
    }
  ];

  const onControlChange = (key: string, value: boolean | number | string) => {
    if (key === 'height') {
      const next = String(value);
      if (next === '20' || next === '24' || next === '30') {
        setPlyoHeight(next);
      }
    }
  };

  ctx.registerInteractive({
    id: 'functional-plyo-box',
    name: '3合1 桦木跳箱 Plyo Box',
    zone: '功能草坪区',
    description: 'CNC 倒角桦木多层板爆发力跳箱，翻转切换 20 / 24 / 30 英寸三种训练高度。',
    object: anchorGroup,
    focusPosition: new THREE.Vector3(6.65, 1.38, 1.25),
    focusTarget: new THREE.Vector3(8.35, 0.36, -0.2),
    getControls,
    onControlChange,
    onQuickInteract: () => {
      const cycle: PlyoHeight[] = ['20', '24', '30'];
      const next = cycle[(cycle.indexOf(currentHeight) + 1) % cycle.length];
      setPlyoHeight(next);
    },
    update: (dt: number) => {
      if (tumbleT >= 1) return;
      const step = Math.min(dt, 0.05);
      tumbleT = Math.min(1, tumbleT + step / 0.56);

      // Smooth cubic ease-out rotation + physical corner-clearance hop arc
      const ease = 1 - Math.pow(1 - tumbleT, 3);
      boxPivot.quaternion.slerpQuaternions(startQuat, targetQuat, ease);

      const baseY = THREE.MathUtils.lerp(startHalfH, targetHalfH, ease);
      const liftArc = Math.sin(tumbleT * Math.PI) * 0.17;
      boxPivot.position.y = baseY + liftArc;

      if (!landSoundPlayed && tumbleT >= 0.86) {
        landSoundPlayed = true;
        ctx.audio.playLowThump();
      }
    }
  });

  ctx.registerCollider({
    minX: x - 0.42,
    maxX: x + 0.42,
    minZ: z - 0.42,
    maxZ: z + 0.42
  });
  ctx.registerAO({
    x,
    z,
    w: 0.78,
    d: 0.82,
    rotY,
    strength: 0.56,
    blur: 14
  });
}

/* -------------------------------------------------------------------------- */
/* 6A. Medicine Ball Vertical Tower                                           */
/* -------------------------------------------------------------------------- */

function buildMedBallTower(ctx: SceneContext, parent: THREE.Group): void {
  const { x, z, rotY } = LAYOUT.medBallRack;
  const rack = new THREE.Group();
  rack.position.set(x, 0, z);
  rack.rotation.y = rotY;

  // Heavy beveled matte-obsidian base plate + rubber leveling feet
  const basePlate = new THREE.Mesh(
    createBeveledBox(0.52, 0.026, 0.48, 0.14, 0.008),
    ctx.materials.obsidianSteel
  );
  basePlate.position.set(0, 0.018, -0.02);
  rack.add(basePlate);

  const baseBrassTrim = new THREE.Mesh(
    createBeveledBox(0.32, 0.008, 0.028, 0.008, 0.003),
    ctx.materials.champagneBrass
  );
  baseBrassTrim.position.set(0, 0.032, 0.19);
  rack.add(baseBrassTrim);

  const footGeo = new THREE.CylinderGeometry(0.024, 0.028, 0.012, 12);
  for (const fx of [-0.18, 0.18]) {
    for (const fz of [-0.18, 0.14]) {
      const foot = new THREE.Mesh(footGeo, ctx.materials.rubberGrip);
      foot.position.set(fx, 0.006, fz);
      rack.add(foot);
    }
  }

  // Twin gracefully curved vertical matte-obsidian steel spine columns
  for (const side of [-1, 1]) {
    const spine = createTubeStrut(
      [
        [side * 0.13, 0.028, -0.14],
        [side * 0.115, 0.48, -0.20],
        [side * 0.10, 1.02, -0.22],
        [side * 0.088, 1.56, -0.18]
      ],
      0.022,
      ctx.materials.obsidianSteel,
      28,
      12
    );
    rack.add(spine);
  }

  // Top sculptural chrome arch crown connecting the twin columns
  const crownArch = createTubeStrut(
    [
      [-0.088, 1.55, -0.18],
      [-0.05, 1.63, -0.175],
      [0, 1.65, -0.172],
      [0.05, 1.63, -0.175],
      [0.088, 1.55, -0.18]
    ],
    0.02,
    ctx.materials.brushedTitanium,
    18,
    10
  );
  rack.add(crownArch);

  const topPlaque = new THREE.Mesh(
    createBeveledBox(0.16, 0.042, 0.016, 0.008, 0.003),
    ctx.materials.champagneBrass
  );
  topPlaque.position.set(0, 1.56, -0.155);
  rack.add(topPlaque);

  // 5 brushed steel cradle rings holding 5 textured slam balls (12, 10, 8, 6, 4 kg bottom-to-top)
  const tiers = [
    { kg: 12, y: 0.24, r: 0.145, zOff: 0.02 },
    { kg: 10, y: 0.56, r: 0.138, zOff: 0.01 },
    { kg: 8, y: 0.87, r: 0.13, zOff: 0.0 },
    { kg: 6, y: 1.16, r: 0.122, zOff: -0.005 },
    { kg: 4, y: 1.43, r: 0.114, zOff: -0.01 }
  ];

  for (const tier of tiers) {
    // Cantilevered brushed steel support bracket from rear spine
    const arm = new THREE.Mesh(
      createBeveledBox(0.21, 0.022, 0.17, 0.006, 0.004),
      ctx.materials.obsidianSteel
    );
    arm.position.set(0, tier.y - tier.r * 0.54, -0.12);
    rack.add(arm);

    // Brushed titanium cradle ring
    const ringRadius = tier.r * 0.84;
    const cradleRing = new THREE.Mesh(
      new THREE.TorusGeometry(ringRadius, 0.012, 12, 28),
      ctx.materials.brushedTitanium
    );
    cradleRing.rotation.x = Math.PI / 2;
    cradleRing.position.set(0, tier.y - tier.r * 0.52, tier.zOff);
    rack.add(cradleRing);

    // Rubberized grip bump guards on ring
    for (const ang of [-0.9, 0, 0.9]) {
      const bumper = new THREE.Mesh(
        new THREE.TorusGeometry(0.0135, 0.004, 8, 12),
        ctx.materials.rubberGrip
      );
      bumper.position.set(
        Math.sin(ang) * ringRadius,
        tier.y - tier.r * 0.52,
        tier.zOff + Math.cos(ang) * ringRadius
      );
      bumper.rotation.y = ang;
      rack.add(bumper);
    }

    // Textured matte leather/rubber slam ball with printed KG badge facing forward (+Z local)
    const ballMat = createSlamBallMaterial(tier.kg);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(tier.r, 26, 20), ballMat);
    ball.position.set(0, tier.y, tier.zOff);
    // SphereGeometry u=0.5 faces +X by default; rotate -PI/2 so u=0.5 badge faces +Z (gym interior)
    ball.rotation.y = -Math.PI / 2;
    rack.add(ball);
  }

  enableShadows(rack, true, true);
  parent.add(rack);

  ctx.registerCollider({
    minX: x - 0.34,
    maxX: x + 0.36,
    minZ: z - 0.34,
    maxZ: z + 0.34
  });
  ctx.registerAO({
    x,
    z,
    w: 0.64,
    d: 0.64,
    shape: 'circle',
    strength: 0.58,
    blur: 14
  });
}

/* -------------------------------------------------------------------------- */
/* 6B. Stretching & Recovery Corner (Yoga Mats, Foam Rollers, Swiss Ball)     */
/* -------------------------------------------------------------------------- */

function buildStretchCorner(ctx: SceneContext, parent: THREE.Group): void {
  const { x, z, rotY } = LAYOUT.stretchCorner;
  const stretchGroup = new THREE.Group();
  stretchGroup.position.set(x, 0, z);
  stretchGroup.rotation.y = rotY;

  const matL = 1.85;
  const matW = 0.66;
  const matH = 0.01;

  // 1. Primary Luxury Dark-Charcoal Yoga Mat (always unrolled)
  const charcoalMatMaterial = createYogaMatMaterial('#1d2027', 'rgba(216, 180, 124, 0.34)', 2101);
  const mat1Geo = createBeveledBox(matW, matH, matL, 0.032, 0.003);
  const mat1 = new THREE.Mesh(mat1Geo, charcoalMatMaterial);
  mat1.position.set(-0.62, matH / 2, 0.25);
  stretchGroup.add(mat1);

  // 2. Secondary Luxury Muted-Olive Yoga Mat (animates smoothly between unrolled & rolled!)
  const oliveMatMaterial = createYogaMatMaterial('#3c493b', 'rgba(230, 210, 174, 0.36)', 2102);
  const mat2Pivot = new THREE.Group();
  // Anchor pivot at North end (-0.675) so scaling Z retracts cleanly into the rolling cylinder
  mat2Pivot.position.set(0.16, 0, 0.25 - matL / 2);
  stretchGroup.add(mat2Pivot);

  const mat2Flat = new THREE.Mesh(
    createBeveledBox(matW, matH, matL, 0.032, 0.003),
    oliveMatMaterial
  );
  mat2Flat.position.set(0, matH / 2, matL / 2);
  mat2Pivot.add(mat2Flat);

  // Dynamic rolling olive mat cylinder that swells as the mat rolls up
  const mat2RollGroup = new THREE.Group();
  const mat2RollCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.068, matW, 24),
    oliveMatMaterial
  );
  mat2RollCore.rotation.z = Math.PI / 2;
  mat2RollGroup.add(mat2RollCore);

  // Spiral dark end rings on both ends of the rolling mat
  for (const side of [-1, 1]) {
    const spiral1 = new THREE.Mesh(
      new THREE.TorusGeometry(0.044, 0.004, 8, 20),
      ctx.materials.matteBlackMetal
    );
    spiral1.rotation.y = Math.PI / 2;
    spiral1.position.x = side * (matW / 2 + 0.001);
    mat2RollGroup.add(spiral1);

    const spiral2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.022, 0.004, 8, 16),
      ctx.materials.matteBlackMetal
    );
    spiral2.rotation.y = Math.PI / 2;
    spiral2.position.x = side * (matW / 2 + 0.001);
    mat2RollGroup.add(spiral2);
  }
  mat2RollGroup.position.set(0.16, 0.068, 0.25 - matL / 2);
  mat2RollGroup.visible = false;
  stretchGroup.add(mat2RollGroup);

  // 3. Neatly Rolled Charcoal Yoga Mat with Stitched Leather Carry Strap
  const rolledMat = new THREE.Group();
  rolledMat.position.set(0.94, 0.072, -0.38);
  rolledMat.rotation.y = 0.14;

  const rolledCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.072, 0.072, 0.66, 24),
    charcoalMatMaterial
  );
  rolledCyl.rotation.x = Math.PI / 2;
  rolledMat.add(rolledCyl);

  // Inner concentric spiral layers visible at ends
  for (const ez of [-0.331, 0.331]) {
    for (const sr of [0.02, 0.042, 0.06]) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(sr, 0.0035, 6, 20),
        ctx.materials.rubberGrip
      );
      ring.position.z = ez;
      rolledMat.add(ring);
    }
  }

  // Dual stitched leather harness straps + champagne-brass buckles + shoulder loop
  for (const sz of [-0.19, 0.19]) {
    const strap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.076, 0.076, 0.032, 24, 1, true),
      ctx.materials.stitchedLeather
    );
    strap.rotation.x = Math.PI / 2;
    strap.position.z = sz;
    rolledMat.add(strap);

    const buckle = new THREE.Mesh(
      createBeveledBox(0.022, 0.012, 0.038, 0.004, 0.002),
      ctx.materials.champagneBrass
    );
    buckle.position.set(0, 0.078, sz);
    rolledMat.add(buckle);
  }

  const carryStrap = createTubeStrut(
    [
      [0, 0.076, -0.19],
      [-0.04, 0.11, -0.06],
      [-0.055, 0.105, 0.06],
      [0, 0.076, 0.19]
    ],
    0.007,
    ctx.materials.stitchedLeather,
    14,
    8
  );
  rolledMat.add(carryStrap);
  stretchGroup.add(rolledMat);

  // 4. Two Textured Ridged EVA Foam Rollers
  const buildFoamRoller = (length: number, radius: number, shellMat: THREE.Material): THREE.Group => {
    const rg = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.86, radius * 0.86, length, 20),
      shellMat
    );
    rg.add(core);

    // Inner hollow dark structural PVC tube ends
    const innerHole = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, length + 0.004, 18),
      ctx.materials.matteBlackMetal
    );
    rg.add(innerHole);

    // Sculpted EVA trigger-point massage ridge bands
    const ridgeCount = Math.floor(length / 0.044);
    for (let i = 0; i < ridgeCount; i++) {
      const ry = -length / 2 + 0.028 + i * (length - 0.056) / Math.max(1, ridgeCount - 1);
      const ridge = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.89, 0.01, 8, 20),
        shellMat
      );
      ridge.rotation.x = Math.PI / 2;
      ridge.position.y = ry;
      rg.add(ridge);
    }

    // Champagne accent center trim ring
    const trim = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.87, 0.003, 6, 20),
      ctx.materials.champagneBrass
    );
    trim.rotation.x = Math.PI / 2;
    rg.add(trim);
    return rg;
  };

  // Horizontal charcoal ridged foam roller
  const roller1 = buildFoamRoller(0.36, 0.068, ctx.materials.rubberGrip);
  roller1.position.set(0.88, 0.068, 0.22);
  roller1.rotation.z = Math.PI / 2;
  roller1.rotation.y = 0.32;
  stretchGroup.add(roller1);

  // Upright muted-olive/graphite ridged foam roller
  const roller2 = buildFoamRoller(0.44, 0.064, oliveMatMaterial);
  roller2.position.set(0.68, 0.22, -0.52);
  stretchGroup.add(roller2);

  // 5. Matte Obsidian Swiss Stability Ball (r = 0.32m) with Damped Elastic Bounce Physics!
  const ballRadius = 0.32;
  const ballPivot = new THREE.Group();
  ballPivot.position.set(0.88, ballRadius, 0.82);

  const swissBallMesh = new THREE.Mesh(
    new THREE.SphereGeometry(ballRadius, 32, 24),
    createSwissBallMaterial()
  );
  swissBallMesh.rotation.y = -Math.PI * 0.78;
  ballPivot.add(swissBallMesh);

  // Subtle recessed inflation valve plug
  const valve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12),
    ctx.materials.champagneBrass
  );
  valve.position.y = ballRadius - 0.002;
  ballPivot.add(valve);

  stretchGroup.add(ballPivot);

  enableShadows(stretchGroup, true, true);
  parent.add(stretchGroup);

  // Interactive State: Elastic Swiss Ball Bounce + Smooth Yoga Mat Unroll/Roll
  let matsExpanded = true;
  let matExpandT = 1;

  let ballY = ballRadius;
  let ballVy = 0;
  let ballSpin = 0;
  let squash = 0; // positive = vertical squash on floor impact
  let ballBouncing = false;

  const launchBounce = () => {
    ballBouncing = true;
    ballVy = 3.75;
    ballSpin = 2.6;
    squash = -0.12; // upward launch stretch
    ctx.audio.playLowThump();
  };

  const getControls = (): EquipmentControl[] => [
    {
      type: 'action',
      key: 'bounce',
      label: '弹跳健身球',
      primary: true
    },
    {
      type: 'toggle',
      key: 'matsExpanded',
      label: '展开双瑜伽垫',
      activeLabel: '收起副瑜伽垫',
      value: matsExpanded
    }
  ];

  const onControlChange = (key: string, value: boolean | number | string) => {
    if (key === 'bounce') {
      launchBounce();
    } else if (key === 'matsExpanded') {
      matsExpanded = Boolean(value);
      ctx.audio.playWhoosh(360, 0.28);
    }
  };

  ctx.registerInteractive({
    id: 'functional-stretch-corner',
    name: '拉伸恢复与核心柔韧角',
    zone: '功能草坪区',
    description: '双色奢华 TPE 瑜伽垫、凸点肌筋膜泡沫轴与防爆瑞士稳定球。',
    object: stretchGroup,
    focusPosition: new THREE.Vector3(6.15, 1.75, 2.85),
    focusTarget: new THREE.Vector3(8.35, 0.34, 1.12),
    getControls,
    onControlChange,
    onQuickInteract: () => {
      launchBounce();
    },
    update: (dt: number) => {
      const step = Math.min(dt, 0.05);

      // 1. Smoothly roll / unroll secondary olive yoga mat
      const targetMatT = matsExpanded ? 1 : 0;
      if (Math.abs(matExpandT - targetMatT) > 0.002) {
        matExpandT += (targetMatT - matExpandT) * Math.min(1, step * 7.5);
        if (Math.abs(matExpandT - targetMatT) <= 0.002) {
          matExpandT = targetMatT;
        }
        const flatScale = Math.max(0.001, matExpandT);
        mat2Pivot.scale.z = flatScale;
        mat2Flat.visible = matExpandT > 0.03;

        const rollFraction = 1 - matExpandT;
        mat2RollGroup.visible = rollFraction > 0.02;
        if (mat2RollGroup.visible) {
          const radScale = 0.42 + 0.58 * Math.sqrt(rollFraction);
          mat2RollGroup.scale.set(1, radScale, radScale);
          mat2RollGroup.position.y = 0.068 * radScale;
          mat2RollGroup.position.z = 0.25 - matL / 2 + matExpandT * matL;
          mat2RollCore.rotation.x = rollFraction * Math.PI * 6;
        }
      }

      // 2. Realistic damped elastic bounce + squash-and-stretch on Swiss stability ball
      if (ballBouncing || Math.abs(squash) > 0.002) {
        if (ballBouncing) {
          ballVy -= 12.6 * step;
          ballY += ballVy * step;
          swissBallMesh.rotation.x += ballSpin * step;

          if (ballY <= ballRadius) {
            ballY = ballRadius;
            const impactSpeed = Math.abs(ballVy);
            if (impactSpeed > 0.48) {
              ballVy = impactSpeed * 0.68;
              ballSpin *= 0.78;
              squash = Math.min(0.22, impactSpeed * 0.055);
              ctx.audio.playLowThump();
            } else {
              ballVy = 0;
              ballSpin = 0;
              ballBouncing = false;
            }
          }
        }

        // Elastic volume-preserving squash-and-stretch recovery
        squash += (0 - squash) * Math.min(1, step * 14);
        const sy = 1 - squash;
        const sxz = 1 / Math.sqrt(Math.max(0.65, sy));
        ballPivot.scale.set(sxz, sy, sxz);
        ballPivot.position.y = ballY - squash * ballRadius * 0.85;
      }
    }
  });

  // Protect the East accessories strip without blocking walkable yoga mats
  ctx.registerCollider({
    minX: x + 0.54,
    maxX: x + 1.24,
    minZ: z - 0.72,
    maxZ: z + 1.18
  });

  // Grounding AO under Swiss ball, rolled mat & foam rollers
  ctx.registerAO({
    x: x + 0.88,
    z: z + 0.82,
    w: 0.68,
    d: 0.68,
    shape: 'circle',
    strength: 0.54,
    blur: 14
  });
  ctx.registerAO({
    x: x + 0.92,
    z: z - 0.34,
    w: 0.34,
    d: 0.78,
    strength: 0.42,
    blur: 10
  });
  ctx.registerAO({
    x: x - 0.23,
    z: z + 0.25,
    w: 1.56,
    d: 1.92,
    strength: 0.16,
    blur: 12
  });
}

/* -------------------------------------------------------------------------- */
/* 7A. 4 Wall-Mounted Minimalist Studio Speakers (Interactive Ambient Audio)  */
/* -------------------------------------------------------------------------- */

function buildStudioSpeakers(ctx: SceneContext, parent: THREE.Group): void {
  const speakersGroup = new THREE.Group();
  const grilleMat = createAcousticGrilleMaterial();

  // Dedicated dynamic LED ring material for smooth warm ambient breathing
  const speakerLedMat = new THREE.MeshStandardMaterial({
    color: '#ffe8c2',
    emissive: '#f4b55c',
    emissiveIntensity: 0.28,
    roughness: 0.18,
    toneMapped: false
  });

  const placements: { pos: [number, number, number]; rotY: number }[] = [
    { pos: [-9.62, 3.68, -2.85], rotY: Math.PI / 2 },
    { pos: [-9.62, 3.68, 1.5], rotY: Math.PI / 2 },
    { pos: [3.6, 3.68, -6.82], rotY: 0 },
    { pos: [9.62, 3.68, -1.5], rotY: -Math.PI / 2 }
  ];

  for (const cfg of placements) {
    const unit = new THREE.Group();
    unit.position.set(...cfg.pos);
    unit.rotation.y = cfg.rotY;

    // Wall mount plate & angled brushed steel cantilever bracket
    const wallPlate = new THREE.Mesh(
      createBeveledBox(0.14, 0.18, 0.018, 0.018, 0.004),
      ctx.materials.matteBlackMetal
    );
    wallPlate.position.set(0, 0.01, -0.055);
    unit.add(wallPlate);

    const arm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.018, 0.11, 14),
      ctx.materials.brushedTitanium
    );
    arm.rotation.x = Math.PI / 2;
    arm.position.set(0, 0.01, 0.0);
    unit.add(arm);

    // Sculpted downward-tilted studio speaker cabinet (B&O / Sonos Era inspired)
    const cab = new THREE.Group();
    cab.position.set(0, 0, 0.095);
    cab.rotation.x = 0.24; // ~14° acoustic aim toward gym floor

    const body = new THREE.Mesh(
      createBeveledBox(0.27, 0.34, 0.17, 0.055, 0.016),
      ctx.materials.obsidianSteel
    );
    cab.add(body);

    // Recessed woven acoustic fabric grille
    const grille = new THREE.Mesh(
      createBeveledBox(0.225, 0.295, 0.018, 0.044, 0.005),
      grilleMat
    );
    grille.position.z = 0.082;
    cab.add(grille);

    // Brushed champagne-brass micro-bezel trim ring
    const brassRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.082, 0.0055, 10, 32),
      ctx.materials.champagneBrass
    );
    brassRing.position.set(0, 0.015, 0.092);
    cab.add(brassRing);

    // Subtle breathing champagne-amber LED halo ring around acoustic waveguide
    const ledRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.0045, 10, 32),
      speakerLedMat
    );
    ledRing.position.set(0, 0.015, 0.093);
    cab.add(ledRing);

    // Center machined acoustic tweeter phase plug
    const centerPlug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.022, 0.012, 16),
      ctx.materials.champagneBrass
    );
    centerPlug.rotation.x = Math.PI / 2;
    centerPlug.position.set(0, 0.015, 0.092);
    cab.add(centerPlug);

    unit.add(cab);
    speakersGroup.add(unit);
  }

  enableShadows(speakersGroup, true, true);
  parent.add(speakersGroup);

  let pulseBoost = 0;

  const getControls = (): EquipmentControl[] => [
    {
      type: 'select',
      key: 'musicStyle',
      label: '背景曲风',
      value: ctx.audio.getMusicStyle(),
      options: [
        { value: 'off', label: '关闭' },
        { value: 'zen', label: '舒缓' },
        { value: 'funk', label: '硬核放克' },
        { value: 'house', label: '潮酷浩室' },
        { value: 'phonk', label: '赛博燃脂' },
        { value: 'lofi', label: '午夜爵士' }
      ]
    }
  ];

  const onControlChange = (key: string, value: boolean | number | string) => {
    if (key === 'musicStyle') {
      ctx.audio.setMusicStyle(value as 'off' | 'zen' | 'funk' | 'house' | 'phonk' | 'lofi');
      pulseBoost = 1.6;
    }
  };

  ctx.registerInteractive({
    id: 'functional-sound-system',
    name: 'AURA 空间音响系统',
    zone: '空间声学系统',
    description: '四通道壁挂建筑声学扬声器，灯环随实时鼓点节拍律动，支持 5 种曲风无缝切换。',
    object: speakersGroup,
    focusPosition: new THREE.Vector3(3.6, 2.75, -4.35),
    focusTarget: new THREE.Vector3(3.6, 3.55, -6.82),
    getControls,
    onControlChange,
    onQuickInteract: () => {
      ctx.audio.cycleMusicStyle();
      pulseBoost = 1.6;
    },
    update: (dt: number, elapsed: number) => {
      const step = Math.min(dt, 0.05);
      pulseBoost = Math.max(0, pulseBoost - step * 2.4);

      const isOn = ctx.audio.isAmbientOn();
      const beat = ctx.audio.getBeatEnergy();
      const targetIntensity = isOn
        ? 1.15 + beat * 1.95 + Math.sin(elapsed * 2.6) * 0.18 + pulseBoost
        : 0.28 + pulseBoost * 0.45;

      speakerLedMat.emissiveIntensity +=
        (targetIntensity - speakerLedMat.emissiveIntensity) * Math.min(1, step * 14);
    }
  });
}

/* -------------------------------------------------------------------------- */
/* 7B. 3 Sculptural Indoor Architectural Olive / Ficus Planters               */
/* -------------------------------------------------------------------------- */

function buildArchitecturalPlanters(ctx: SceneContext, parent: THREE.Group): void {
  const soilMat = new THREE.MeshStandardMaterial({
    color: '#1b1815',
    roughness: 0.96,
    metalness: 0.02
  });
  const pebbleMat = new THREE.MeshStandardMaterial({
    color: '#34373e',
    roughness: 0.62,
    metalness: 0.08
  });

  // Tapered sculptural architectural stone vessel profile (LatheGeometry)
  const potProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.20, 0.0),
    new THREE.Vector2(0.22, 0.04),
    new THREE.Vector2(0.285, 0.46),
    new THREE.Vector2(0.295, 0.54),
    new THREE.Vector2(0.275, 0.56),
    new THREE.Vector2(0.248, 0.555),
    new THREE.Vector2(0.235, 0.48)
  ];
  const potGeo = new THREE.LatheGeometry(potProfile, 28);
  const foliageGeo = new THREE.IcosahedronGeometry(1, 0);

  const planterDefs: { pos: [number, number, number]; seed: number; scale: number }[] = [
    { pos: [8.95, 0, 4.35], seed: 3101, scale: 1.04 },
    { pos: [9.15, 0, -6.2], seed: 3207, scale: 0.96 },
    { pos: [-8.85, 0, 4.55], seed: 3313, scale: 1.0 }
  ];

  for (const cfg of planterDefs) {
    const rand = seededRand(cfg.seed);
    const planter = new THREE.Group();
    planter.position.set(...cfg.pos);
    planter.scale.setScalar(cfg.scale);

    // Tapered matte stone pot + recessed champagne-brass plinth ring
    const pot = new THREE.Mesh(potGeo, ctx.materials.terracottaDark);
    planter.add(pot);

    const brassBaseRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.212, 0.205, 0.024, 28),
      ctx.materials.champagneBrass
    );
    brassBaseRing.position.y = 0.015;
    planter.add(brassBaseRing);

    // Dark soil mound + smooth river pebbles
    const soil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.245, 0.22, 0.05, 22),
      soilMat
    );
    soil.position.y = 0.49;
    planter.add(soil);

    for (let p = 0; p < 12; p++) {
      const ang = (p / 12) * Math.PI * 2 + rand() * 0.4;
      const dist = 0.06 + rand() * 0.14;
      const pebble = new THREE.Mesh(foliageGeo, pebbleMat);
      const pr = 0.016 + rand() * 0.014;
      pebble.scale.set(pr * 1.3, pr * 0.55, pr);
      pebble.position.set(Math.cos(ang) * dist, 0.518, Math.sin(ang) * dist);
      pebble.rotation.y = rand() * Math.PI;
      planter.add(pebble);
    }

    // Sculptural curved primary trunk + 3 arching olive/ficus branches
    const leanX = (rand() - 0.5) * 0.14;
    const leanZ = (rand() - 0.5) * 0.14;
    const primaryTrunk = createTubeStrut(
      [
        [0, 0.48, 0],
        [leanX * 0.4, 0.85, leanZ * 0.3],
        [-leanX * 0.25, 1.24, leanZ * 0.7],
        [leanX * 0.6, 1.62, -leanZ * 0.2]
      ],
      0.028,
      ctx.materials.smokedWalnut,
      18,
      8
    );
    planter.add(primaryTrunk);

    const branchTips: [number, number, number][] = [
      [leanX * 0.6, 1.72, -leanZ * 0.2]
    ];

    const branchAngles = [0.4, 2.5, 4.6];
    for (let b = 0; b < branchAngles.length; b++) {
      const ang = branchAngles[b] + (rand() - 0.5) * 0.5;
      const startY = 1.02 + b * 0.16;
      const reach = 0.26 + rand() * 0.14;
      const tipY = 1.48 + b * 0.18 + rand() * 0.14;
      const tipX = Math.cos(ang) * reach;
      const tipZ = Math.sin(ang) * reach;

      const limb = createTubeStrut(
        [
          [leanX * 0.1, startY, leanZ * 0.2],
          [tipX * 0.55, (startY + tipY) * 0.52, tipZ * 0.55],
          [tipX, tipY, tipZ]
        ],
        0.015,
        ctx.materials.smokedWalnut,
        12,
        7
      );
      planter.add(limb);
      branchTips.push([tipX, tipY + 0.06, tipZ]);
    }

    // Multi-layered crisp organic botanical foliage clusters in foliageDark / foliageLight
    for (const [tx, ty, tz] of branchTips) {
      const clusterCount = 6;
      for (let c = 0; c < clusterCount; c++) {
        const isLight = c % 2 === 1 || rand() > 0.55;
        const leaf = new THREE.Mesh(
          foliageGeo,
          isLight ? ctx.materials.foliageLight : ctx.materials.foliageDark
        );
        const rx = 0.085 + rand() * 0.075;
        const ry = 0.055 + rand() * 0.045;
        const rz = 0.085 + rand() * 0.075;
        leaf.scale.set(rx, ry, rz);
        leaf.position.set(
          tx + (rand() - 0.5) * 0.28,
          ty + (rand() - 0.5) * 0.2 + (isLight ? 0.05 : -0.02),
          tz + (rand() - 0.5) * 0.28
        );
        leaf.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
        planter.add(leaf);
      }
    }

    enableShadows(planter, true, true);
    parent.add(planter);

    ctx.registerCollider({
      minX: cfg.pos[0] - 0.34,
      maxX: cfg.pos[0] + 0.34,
      minZ: cfg.pos[2] - 0.34,
      maxZ: cfg.pos[2] + 0.34
    });
    ctx.registerAO({
      x: cfg.pos[0],
      z: cfg.pos[2],
      w: 0.76,
      d: 0.76,
      shape: 'circle',
      strength: 0.6,
      blur: 14
    });
  }
}

/* -------------------------------------------------------------------------- */
/* 7C. Minimalist Brushed Brass & Obsidian Architectural Signage Plaques      */
/* -------------------------------------------------------------------------- */

function buildArchitecturalSignage(ctx: SceneContext, parent: THREE.Group): void {
  const plaques: {
    title: string;
    subtitle: string;
    pos: [number, number, number];
    rotY: number;
  }[] = [
    {
      title: 'FUNCTIONAL TURF',
      subtitle: 'SPRINT · HIIT · MOBILITY',
      pos: [9.65, 2.42, -0.25],
      rotY: -Math.PI / 2
    },
    {
      title: 'CARDIO DECK',
      subtitle: 'ENDURANCE · PERFORMANCE',
      pos: [9.65, 2.42, 3.25],
      rotY: -Math.PI / 2
    }
  ];

  const standoffGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.022, 12);
  standoffGeo.rotateX(Math.PI / 2);

  for (const cfg of plaques) {
    const sign = new THREE.Group();
    sign.position.set(...cfg.pos);
    sign.rotation.y = cfg.rotY;

    const pw = 0.78;
    const ph = 0.23;

    // Beveled obsidian backing slab
    const backing = new THREE.Mesh(
      createBeveledBox(pw, ph, 0.02, 0.012, 0.004),
      ctx.materials.obsidianSteel
    );
    sign.add(backing);

    // Slim brushed champagne-brass perimeter frame
    const frameHGeo = createBeveledBox(pw + 0.012, 0.01, 0.024, 0.002, 0.002);
    for (const sy of [-1, 1]) {
      const bar = new THREE.Mesh(frameHGeo, ctx.materials.champagneBrass);
      bar.position.y = sy * (ph / 2 + 0.002);
      sign.add(bar);
    }

    // 4 machined brass architectural wall standoffs
    for (const sx of [-pw / 2 + 0.045, pw / 2 - 0.045]) {
      for (const sy of [-ph / 2 + 0.038, ph / 2 - 0.038]) {
        const pin = new THREE.Mesh(standoffGeo, ctx.materials.champagneBrass);
        pin.position.set(sx, sy, -0.016);
        sign.add(pin);
      }
    }

    // High-resolution crisp architectural typography face
    const tex = ctx.materials.createSignTexture(cfg.title, cfg.subtitle, {
      bg: '#111319',
      fg: '#f6efe3',
      accent: '#d8b47c',
      w: 640,
      h: 184
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.32,
      metalness: 0.18
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(pw - 0.034, ph - 0.034), faceMat);
    face.position.z = 0.011;
    sign.add(face);

    // Subtle warm linear gallery graze LED strip along top brass lip
    const ledBar = new THREE.Mesh(
      new THREE.BoxGeometry(pw - 0.08, 0.006, 0.008),
      ctx.materials.ledWarm
    );
    ledBar.position.set(0, ph / 2 - 0.006, 0.014);
    sign.add(ledBar);

    enableShadows(sign, true, true);
    parent.add(sign);
  }
}

/* -------------------------------------------------------------------------- */
/* Public Module Entrypoint                                                   */
/* -------------------------------------------------------------------------- */

export function buildFunctionalZone(ctx: SceneContext): void {
  const functionalGroup = new THREE.Group();
  functionalGroup.name = 'AuraFunctionalZone';

  // 1. 10m Architectural Charcoal Sprint Turf Lane
  buildSprintTurfLane(ctx, functionalGroup);

  // 2. Commercial Prowler Push Sled (Interactive Sprint + 20/60/100kg Bumper Stack)
  buildProwlerSled(ctx, functionalGroup);

  // 3. Anchored Battle Ropes with Zero-GC Real-Time 3D Travelling Wave Physics
  buildBattleRopes(ctx, functionalGroup);

  // 4. Wall-Mounted Glowing LED HIIT / WOD Timer
  buildHiitTimer(ctx, functionalGroup);

  // 5. 3-in-1 Birch Plyometric Jump Box (Interactive 20"/24"/30" 3D Flip)
  buildPlyoBox(ctx, functionalGroup);

  // 6. Medicine Ball Vertical Tower & Stretching / Mobility Corner
  buildMedBallTower(ctx, functionalGroup);
  buildStretchCorner(ctx, functionalGroup);

  // 7. Luxury Architectural Micro-Props & 4-Channel Studio Sound System
  buildStudioSpeakers(ctx, functionalGroup);
  buildArchitecturalPlanters(ctx, functionalGroup);
  buildArchitecturalSignage(ctx, functionalGroup);

  ctx.scene.add(functionalGroup);
  ctx.registerAssemblyGroup(functionalGroup, 5);
}
