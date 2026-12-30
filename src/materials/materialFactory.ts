import * as THREE from 'three';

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

/** Deterministic pseudo-random helper for repeatable procedural textures */
function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface MaterialLibrary {
  obsidianSteel: THREE.MeshStandardMaterial;
  matteBlackMetal: THREE.MeshStandardMaterial;
  brushedTitanium: THREE.MeshStandardMaterial;
  champagneBrass: THREE.MeshStandardMaterial;
  chromePolished: THREE.MeshStandardMaterial;
  knurledChrome: THREE.MeshStandardMaterial;
  anodizedRed: THREE.MeshStandardMaterial;
  stitchedLeather: THREE.MeshStandardMaterial;
  rubberGrip: THREE.MeshStandardMaterial;
  epdmRubberFloor: THREE.MeshStandardMaterial;
  smokedWalnut: THREE.MeshStandardMaterial;
  walnutFloor: THREE.MeshStandardMaterial;
  liftingOak: THREE.MeshStandardMaterial;
  microCement: THREE.MeshStandardMaterial;
  honedBasalt: THREE.MeshStandardMaterial;
  darkMarble: THREE.MeshStandardMaterial;
  sprintTurf: THREE.MeshStandardMaterial;
  curtainGlass: THREE.MeshPhysicalMaterial;
  smokedGlass: THREE.MeshPhysicalMaterial;
  mirrorFrame: THREE.MeshStandardMaterial;
  ledWarm: THREE.MeshStandardMaterial;
  ledAmber: THREE.MeshStandardMaterial;
  ledCool: THREE.MeshStandardMaterial;
  ledEmerald: THREE.MeshStandardMaterial;
  ledCrimson: THREE.MeshStandardMaterial;
  cableSteel: THREE.MeshStandardMaterial;
  plyoBirch: THREE.MeshStandardMaterial;
  foliageDark: THREE.MeshStandardMaterial;
  foliageLight: THREE.MeshStandardMaterial;
  terracottaDark: THREE.MeshStandardMaterial;
  createPlateMaterial: (kg: number) => {
    rim: THREE.MeshStandardMaterial;
    face: THREE.MeshStandardMaterial;
  };
  createDumbbellEndMaterial: (kg: number) => THREE.MeshStandardMaterial;
  createSignTexture: (
    title: string,
    subtitle?: string,
    opts?: { bg?: string; fg?: string; accent?: string; w?: number; h?: number }
  ) => THREE.CanvasTexture;
}

export function createMaterialLibrary(): MaterialLibrary {
  // 1. CNC Diamond Knurling Bump/Roughness
  const [knurlC, knurlCtx] = makeCanvas(128, 128);
  knurlCtx.fillStyle = '#808080';
  knurlCtx.fillRect(0, 0, 128, 128);
  knurlCtx.strokeStyle = '#ececec';
  knurlCtx.lineWidth = 2;
  for (let i = -128; i < 256; i += 8) {
    knurlCtx.beginPath();
    knurlCtx.moveTo(i, 0);
    knurlCtx.lineTo(i + 128, 128);
    knurlCtx.stroke();
    knurlCtx.beginPath();
    knurlCtx.moveTo(i + 128, 0);
    knurlCtx.lineTo(i, 128);
    knurlCtx.stroke();
  }
  const knurlBump = makeRepeatTex(knurlC, 12, 3, false);

  // 2. Brushed Metal Grain
  const [brushC, brushCtx] = makeCanvas(256, 256);
  const randBrush = seededRandom(101);
  brushCtx.fillStyle = '#909090';
  brushCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const v = 120 + Math.floor(randBrush() * 48);
    brushCtx.fillStyle = `rgb(${v},${v},${v})`;
    brushCtx.fillRect(0, y, 256, 1);
  }
  const brushBump = makeRepeatTex(brushC, 2, 2, false);

  // 3. Stitched Perforated Luxury Leather
  const [leathC, leathCtx] = makeCanvas(256, 256);
  const [leathBC, leathBCtx] = makeCanvas(256, 256);
  const randL = seededRandom(202);
  leathCtx.fillStyle = '#1b1a1e';
  leathCtx.fillRect(0, 0, 256, 256);
  leathBCtx.fillStyle = '#808080';
  leathBCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = randL() * 256;
    const y = randL() * 256;
    const r = 1 + randL() * 2;
    const shade = 24 + Math.floor(randL() * 14);
    leathCtx.fillStyle = `rgb(${shade},${shade - 1},${shade + 2})`;
    leathCtx.fillRect(x, y, r, r);
    const b = 112 + Math.floor(randL() * 34);
    leathBCtx.fillStyle = `rgb(${b},${b},${b})`;
    leathBCtx.fillRect(x, y, r, r);
  }
  // Subtle edge contrast champagne stitch border
  leathCtx.strokeStyle = 'rgba(205, 170, 118, 0.35)';
  leathCtx.setLineDash([5, 4]);
  leathCtx.lineWidth = 1.6;
  leathCtx.strokeRect(10, 10, 236, 236);
  const leatherMap = makeRepeatTex(leathC, 1, 1, true);
  const leatherBump = makeRepeatTex(leathBC, 2, 2, false);

  // 4. EPDM Speckled Gym Rubber Tiles
  const [epdmC, epdmCtx] = makeCanvas(512, 512);
  const [epdmBC, epdmBCtx] = makeCanvas(512, 512);
  const randE = seededRandom(303);
  epdmCtx.fillStyle = '#1c1e24';
  epdmCtx.fillRect(0, 0, 512, 512);
  epdmBCtx.fillStyle = '#828282';
  epdmBCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9500; i++) {
    const x = randE() * 512;
    const y = randE() * 512;
    const s = 1 + randE() * 2.2;
    const roll = randE();
    if (roll > 0.965) {
      epdmCtx.fillStyle = '#bfa074'; // subtle luxury warm champagne fleck
    } else if (roll > 0.84) {
      epdmCtx.fillStyle = '#404552';
    } else {
      const c = 20 + Math.floor(randE() * 22);
      epdmCtx.fillStyle = `rgb(${c},${c + 1},${c + 4})`;
    }
    epdmCtx.fillRect(x, y, s, s);
    const bv = 100 + Math.floor(randE() * 55);
    epdmBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    epdmBCtx.fillRect(x, y, s, s);
  }
  // 2x2 tile micro-bevel seam lines
  epdmCtx.strokeStyle = 'rgba(8, 9, 12, 0.85)';
  epdmCtx.lineWidth = 3;
  epdmCtx.strokeRect(1.5, 1.5, 253, 253);
  epdmCtx.strokeRect(257.5, 1.5, 253, 253);
  epdmCtx.strokeRect(1.5, 257.5, 253, 253);
  epdmCtx.strokeRect(257.5, 257.5, 253, 253);
  epdmBCtx.strokeStyle = '#202020';
  epdmBCtx.lineWidth = 4;
  epdmBCtx.strokeRect(2, 2, 252, 252);
  epdmBCtx.strokeRect(258, 2, 252, 252);
  epdmBCtx.strokeRect(2, 258, 252, 252);
  epdmBCtx.strokeRect(258, 258, 252, 252);
  const epdmMap = makeRepeatTex(epdmC, 6, 5, true);
  const epdmBump = makeRepeatTex(epdmBC, 6, 5, false);

  // 5. Smoked Walnut Wood Grain
  const [walC, walCtx] = makeCanvas(512, 512);
  const [walBC, walBCtx] = makeCanvas(512, 512);
  const randW = seededRandom(404);
  walCtx.fillStyle = '#3f291c';
  walCtx.fillRect(0, 0, 512, 512);
  walBCtx.fillStyle = '#808080';
  walBCtx.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 2) {
    const wave = Math.sin(x * 0.045) * 14 + Math.sin(x * 0.14) * 5;
    const r = Math.min(255, Math.max(0, 62 + wave + (randW() - 0.5) * 12));
    const g = Math.min(255, Math.max(0, 41 + wave * 0.65 + (randW() - 0.5) * 8));
    const b = Math.min(255, Math.max(0, 27 + wave * 0.45 + (randW() - 0.5) * 6));
    walCtx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    walCtx.fillRect(x, 0, 2, 512);
    const bv = 128 + wave * 1.4;
    walBCtx.fillStyle = `rgb(${bv | 0},${bv | 0},${bv | 0})`;
    walBCtx.fillRect(x, 0, 2, 512);
  }
  const walnutMap = makeRepeatTex(walC, 2, 2, true);
  const walnutBump = makeRepeatTex(walBC, 2, 2, false);

  // 6. Smoked Walnut Plank Floor (herringbone / architectural plank feel)
  const [wfC, wfCtx] = makeCanvas(512, 512);
  const randWF = seededRandom(409);
  wfCtx.fillStyle = '#36241a';
  wfCtx.fillRect(0, 0, 512, 512);
  const plankH = 64;
  for (let row = 0; row < 8; row++) {
    const offset = (row % 2) * 128;
    for (let col = -1; col < 3; col++) {
      const x = col * 256 + offset;
      const y = row * plankH;
      const delta = (randWF() - 0.5) * 16;
      wfCtx.fillStyle = `rgb(${(58 + delta) | 0}, ${(39 + delta * 0.7) | 0}, ${(27 + delta * 0.5) | 0})`;
      wfCtx.fillRect(x + 1, y + 1, 254, plankH - 2);
      for (let gy = 0; gy < plankH; gy += 3) {
        wfCtx.fillStyle = `rgba(18, 10, 6, ${0.06 + randWF() * 0.1})`;
        wfCtx.fillRect(x + 1, y + gy, 254, 1);
      }
      wfCtx.strokeStyle = 'rgba(12, 8, 5, 0.75)';
      wfCtx.lineWidth = 2;
      wfCtx.strokeRect(x + 1, y + 1, 254, plankH - 2);
    }
  }
  const walnutFloorMap = makeRepeatTex(wfC, 4, 4, true);

  // 7. Olympic Lifting Platform Warm Oak + Emblem
  const [oakC, oakCtx] = makeCanvas(512, 512);
  const randO = seededRandom(505);
  oakCtx.fillStyle = '#a37b4f';
  oakCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 2) {
    const v = Math.sin(y * 0.06) * 14 + (randO() - 0.5) * 12;
    oakCtx.fillStyle = `rgb(${(162 + v) | 0},${(122 + v * 0.8) | 0},${(78 + v * 0.6) | 0})`;
    oakCtx.fillRect(0, y, 512, 2);
  }
  // Subtle wood strip seams
  oakCtx.strokeStyle = 'rgba(60, 40, 20, 0.28)';
  oakCtx.lineWidth = 2;
  for (let y = 64; y < 512; y += 64) {
    oakCtx.beginPath();
    oakCtx.moveTo(0, y);
    oakCtx.lineTo(512, y);
    oakCtx.stroke();
  }
  // Brushed luxury club medallion in center
  oakCtx.strokeStyle = 'rgba(30, 24, 18, 0.45)';
  oakCtx.lineWidth = 5;
  oakCtx.beginPath();
  oakCtx.arc(256, 256, 92, 0, Math.PI * 2);
  oakCtx.stroke();
  oakCtx.fillStyle = 'rgba(28, 22, 16, 0.55)';
  oakCtx.font = '700 38px "Segoe UI", sans-serif';
  oakCtx.textAlign = 'center';
  oakCtx.textBaseline = 'middle';
  oakCtx.fillText('AURA', 256, 244);
  oakCtx.font = '600 16px "Segoe UI", sans-serif';
  oakCtx.fillText('OLYMPIC', 256, 280);
  const liftingOakMap = new THREE.CanvasTexture(oakC);
  liftingOakMap.colorSpace = THREE.SRGBColorSpace;
  liftingOakMap.anisotropy = 8;

  // 8. Architectural Micro-Cement Concrete
  const [cemC, cemCtx] = makeCanvas(512, 512);
  const randC = seededRandom(606);
  cemCtx.fillStyle = '#33363d';
  cemCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4800; i++) {
    const x = randC() * 512;
    const y = randC() * 512;
    const r = 4 + randC() * 24;
    const c = 44 + Math.floor(randC() * 22);
    cemCtx.fillStyle = `rgba(${c},${c + 2},${c + 6},0.08)`;
    cemCtx.beginPath();
    cemCtx.arc(x, y, r, 0, Math.PI * 2);
    cemCtx.fill();
  }
  // Subtle architectural board-formed horizontal reveal joints
  cemCtx.strokeStyle = 'rgba(18, 20, 25, 0.42)';
  cemCtx.lineWidth = 2;
  for (let y = 128; y < 512; y += 128) {
    cemCtx.beginPath();
    cemCtx.moveTo(0, y);
    cemCtx.lineTo(512, y);
    cemCtx.stroke();
  }
  const microCementMap = makeRepeatTex(cemC, 3, 2, true);

  // 9. Honed Basalt Stone (Exterior Terrace & Plinth)
  const [basC, basCtx] = makeCanvas(512, 512);
  const [basRC, basRCtx] = makeCanvas(512, 512);
  const randB = seededRandom(707);
  basCtx.fillStyle = '#252831';
  basCtx.fillRect(0, 0, 512, 512);
  basRCtx.fillStyle = '#c8c8c8';
  basRCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 3800; i++) {
    const x = randB() * 512;
    const y = randB() * 512;
    const s = 2 + randB() * 16;
    const v = 30 + Math.floor(randB() * 22);
    basCtx.fillStyle = `rgba(${v},${v + 2},${v + 6},0.16)`;
    basCtx.fillRect(x, y, s, s);
    // Subtle matte-satin honed basalt variation without mirror hotspots
    const rv = 175 + Math.floor(randB() * 55);
    basRCtx.fillStyle = `rgba(${rv},${rv},${rv},0.16)`;
    basRCtx.beginPath();
    basRCtx.arc(x, y, s * 1.4, 0, Math.PI * 2);
    basRCtx.fill();
  }
  basCtx.strokeStyle = 'rgba(10, 12, 16, 0.72)';
  basCtx.lineWidth = 2.5;
  for (let g = 0; g <= 512; g += 128) {
    basCtx.beginPath();
    basCtx.moveTo(g, 0);
    basCtx.lineTo(g, 512);
    basCtx.stroke();
    basCtx.beginPath();
    basCtx.moveTo(0, g);
    basCtx.lineTo(512, g);
    basCtx.stroke();
  }
  const basaltMap = makeRepeatTex(basC, 5, 4, true);
  const basaltRough = makeRepeatTex(basRC, 5, 4, false);

  // 10. Nero Marquina Dark Marble with Champagne Gold Veins
  const [marC, marCtx] = makeCanvas(512, 512);
  const randM = seededRandom(808);
  marCtx.fillStyle = '#15171c';
  marCtx.fillRect(0, 0, 512, 512);
  for (let v = 0; v < 20; v++) {
    let x = randM() * 512;
    let y = randM() * 512;
    const isGold = v % 3 === 0;
    marCtx.strokeStyle = isGold ? 'rgba(218, 178, 114, 0.42)' : 'rgba(215, 222, 234, 0.24)';
    marCtx.lineWidth = 0.8 + randM() * 2.2;
    marCtx.beginPath();
    marCtx.moveTo(x, y);
    for (let s = 0; s < 14; s++) {
      x += (randM() - 0.35) * 65;
      y += (randM() - 0.4) * 55;
      marCtx.lineTo(x, y);
    }
    marCtx.stroke();
  }
  const marbleMap = makeRepeatTex(marC, 1, 1, true);

  // 11. Charcoal Sprint Turf with Meter Markings (0m - 8m)
  const [turfC, turfCtx] = makeCanvas(512, 1024);
  const [turfBC, turfBCtx] = makeCanvas(512, 1024);
  const randT = seededRandom(909);
  turfCtx.fillStyle = '#1a1d22';
  turfCtx.fillRect(0, 0, 512, 1024);
  turfBCtx.fillStyle = '#808080';
  turfBCtx.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 24000; i++) {
    const x = randT() * 512;
    const y = randT() * 1024;
    const g = 22 + Math.floor(randT() * 26);
    turfCtx.fillStyle = `rgb(${g - 2},${g + 2},${g + 3})`;
    turfCtx.fillRect(x, y, 2, 3);
    const bv = 80 + Math.floor(randT() * 110);
    turfBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    turfBCtx.fillRect(x, y, 2, 2);
  }
  // Crisp architectural champagne/white lane markings
  turfCtx.strokeStyle = 'rgba(236, 212, 174, 0.78)';
  turfCtx.lineWidth = 6;
  turfCtx.strokeRect(20, 20, 472, 984);
  turfCtx.fillStyle = 'rgba(236, 212, 174, 0.85)';
  turfCtx.font = '700 34px "Segoe UI", sans-serif';
  turfCtx.textAlign = 'center';
  const meters = 8;
  for (let m = 0; m <= meters; m++) {
    const y = 964 - (m / meters) * 904;
    turfCtx.fillRect(36, y - 2, 440, 4);
    if (m > 0 && m < meters) {
      turfCtx.fillText(`${m}M`, 92, y - 12);
      turfCtx.fillText(`${m}M`, 420, y - 12);
    }
  }
  // Center sprint chevrons
  turfCtx.strokeStyle = 'rgba(236, 212, 174, 0.25)';
  turfCtx.lineWidth = 5;
  for (let y = 180; y <= 880; y += 140) {
    turfCtx.beginPath();
    turfCtx.moveTo(212, y + 26);
    turfCtx.lineTo(256, y - 14);
    turfCtx.lineTo(300, y + 26);
    turfCtx.stroke();
  }
  const turfMap = new THREE.CanvasTexture(turfC);
  turfMap.colorSpace = THREE.SRGBColorSpace;
  turfMap.anisotropy = 8;
  const turfBump = makeRepeatTex(turfBC, 2, 4, false);

  // Plate & Dumbbell caches
  const plateCache = new Map<number, { rim: THREE.MeshStandardMaterial; face: THREE.MeshStandardMaterial }>();
  const plateColors: Record<number, { hex: string; ring: string }> = {
    25: { hex: '#a8232d', ring: '#ff5260' },
    20: { hex: '#1e4b96', ring: '#4e8cff' },
    15: { hex: '#bd901e', ring: '#ffd34e' },
    10: { hex: '#1d7545', ring: '#43d685' },
    5: { hex: '#d4d7de', ring: '#ffffff' }
  };

  const createPlateMaterial = (kg: number) => {
    const hit = plateCache.get(kg);
    if (hit) return hit;
    const cfg = plateColors[kg] || { hex: '#282b33', ring: '#e8c28a' };
    const [pc, pctx] = makeCanvas(256, 256);
    pctx.fillStyle = '#1b1d22';
    pctx.fillRect(0, 0, 256, 256);
    // Outer urethane bevel ring
    pctx.strokeStyle = cfg.hex;
    pctx.lineWidth = 22;
    pctx.beginPath();
    pctx.arc(128, 128, 108, 0, Math.PI * 2);
    pctx.stroke();
    // Crisp accent ring
    pctx.strokeStyle = cfg.ring;
    pctx.lineWidth = 3;
    pctx.beginPath();
    pctx.arc(128, 128, 86, 0, Math.PI * 2);
    pctx.stroke();
    // Center collar
    pctx.fillStyle = '#b8beca';
    pctx.beginPath();
    pctx.arc(128, 128, 28, 0, Math.PI * 2);
    pctx.fill();
    pctx.fillStyle = '#14161b';
    pctx.beginPath();
    pctx.arc(128, 128, 16, 0, Math.PI * 2);
    pctx.fill();
    // Embossed typography
    pctx.fillStyle = '#f2f4f8';
    pctx.font = '700 28px "Segoe UI", sans-serif';
    pctx.textAlign = 'center';
    pctx.textBaseline = 'middle';
    pctx.fillText(`${kg} KG`, 128, 66);
    pctx.fillStyle = '#e8c28a';
    pctx.font = '700 18px "Segoe UI", sans-serif';
    pctx.fillText('AURA PRO', 128, 192);

    const faceTex = new THREE.CanvasTexture(pc);
    faceTex.colorSpace = THREE.SRGBColorSpace;
    faceTex.anisotropy = 4;
    const entry = {
      rim: new THREE.MeshStandardMaterial({
        color: cfg.hex,
        roughness: 0.44,
        metalness: 0.08
      }),
      face: new THREE.MeshStandardMaterial({
        map: faceTex,
        roughness: 0.42,
        metalness: 0.14
      })
    };
    plateCache.set(kg, entry);
    return entry;
  };

  const dbEndCache = new Map<number, THREE.MeshStandardMaterial>();
  const createDumbbellEndMaterial = (kg: number) => {
    const hit = dbEndCache.get(kg);
    if (hit) return hit;
    const [dc, dctx] = makeCanvas(128, 128);
    dctx.fillStyle = '#181a20';
    dctx.fillRect(0, 0, 128, 128);
    dctx.strokeStyle = '#d4a66a';
    dctx.lineWidth = 4;
    dctx.beginPath();
    dctx.arc(64, 64, 52, 0, Math.PI * 2);
    dctx.stroke();
    dctx.fillStyle = '#f5f5f7';
    dctx.font = '800 40px "Segoe UI", sans-serif';
    dctx.textAlign = 'center';
    dctx.textBaseline = 'middle';
    dctx.fillText(`${kg}`, 64, 58);
    dctx.fillStyle = '#d4a66a';
    dctx.font = '700 14px "Segoe UI", sans-serif';
    dctx.fillText('KG', 64, 92);
    const tex = new THREE.CanvasTexture(dc);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.36,
      metalness: 0.18
    });
    dbEndCache.set(kg, mat);
    return mat;
  };

  const createSignTexture = (
    title: string,
    subtitle = '',
    opts?: { bg?: string; fg?: string; accent?: string; w?: number; h?: number }
  ) => {
    const w = opts?.w ?? 512;
    const h = opts?.h ?? 160;
    const [sc, sctx] = makeCanvas(w, h);
    sctx.fillStyle = opts?.bg ?? '#12141b';
    sctx.fillRect(0, 0, w, h);
    sctx.strokeStyle = opts?.accent ?? '#e8c28a';
    sctx.lineWidth = 4;
    sctx.strokeRect(8, 8, w - 16, h - 16);
    sctx.fillStyle = opts?.fg ?? '#f8f2e6';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.font = `700 ${Math.floor(h * 0.34)}px "Segoe UI", "PingFang SC", sans-serif`;
    sctx.fillText(title, w / 2, subtitle ? h * 0.42 : h * 0.5);
    if (subtitle) {
      sctx.fillStyle = opts?.accent ?? '#e8c28a';
      sctx.font = `600 ${Math.floor(h * 0.16)}px "Segoe UI", "PingFang SC", sans-serif`;
      sctx.fillText(subtitle, w / 2, h * 0.72);
    }
    const tex = new THREE.CanvasTexture(sc);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  };

  return {
    obsidianSteel: new THREE.MeshStandardMaterial({
      color: '#20242d',
      roughness: 0.34,
      metalness: 0.78,
      bumpMap: brushBump,
      bumpScale: 0.004
    }),
    matteBlackMetal: new THREE.MeshStandardMaterial({
      color: '#14161c',
      roughness: 0.48,
      metalness: 0.62
    }),
    brushedTitanium: new THREE.MeshStandardMaterial({
      color: '#9da3b0',
      roughness: 0.25,
      metalness: 0.88,
      bumpMap: brushBump,
      bumpScale: 0.005
    }),
    champagneBrass: new THREE.MeshStandardMaterial({
      color: '#d8b47c',
      roughness: 0.24,
      metalness: 0.9,
      bumpMap: brushBump,
      bumpScale: 0.003
    }),
    chromePolished: new THREE.MeshStandardMaterial({
      color: '#eef2fa',
      roughness: 0.1,
      metalness: 0.96
    }),
    knurledChrome: new THREE.MeshStandardMaterial({
      color: '#d8dee8',
      roughness: 0.26,
      metalness: 0.92,
      bumpMap: knurlBump,
      bumpScale: 0.015
    }),
    anodizedRed: new THREE.MeshStandardMaterial({
      color: '#c92434',
      roughness: 0.22,
      metalness: 0.85
    }),
    stitchedLeather: new THREE.MeshStandardMaterial({
      map: leatherMap,
      bumpMap: leatherBump,
      bumpScale: 0.008,
      roughness: 0.52,
      metalness: 0.06
    }),
    rubberGrip: new THREE.MeshStandardMaterial({
      color: '#141519',
      roughness: 0.82,
      metalness: 0.04
    }),
    epdmRubberFloor: new THREE.MeshStandardMaterial({
      map: epdmMap,
      bumpMap: epdmBump,
      bumpScale: 0.008,
      roughness: 0.72,
      metalness: 0.05
    }),
    smokedWalnut: new THREE.MeshStandardMaterial({
      map: walnutMap,
      bumpMap: walnutBump,
      bumpScale: 0.008,
      roughness: 0.46,
      metalness: 0.05
    }),
    walnutFloor: new THREE.MeshStandardMaterial({
      map: walnutFloorMap,
      bumpMap: walnutBump,
      bumpScale: 0.005,
      roughness: 0.34,
      metalness: 0.08
    }),
    liftingOak: new THREE.MeshStandardMaterial({
      map: liftingOakMap,
      roughness: 0.36,
      metalness: 0.06
    }),
    microCement: new THREE.MeshStandardMaterial({
      map: microCementMap,
      roughness: 0.78,
      metalness: 0.04
    }),
    honedBasalt: new THREE.MeshStandardMaterial({
      map: basaltMap,
      roughnessMap: basaltRough,
      roughness: 0.78,
      metalness: 0.06
    }),
    darkMarble: new THREE.MeshStandardMaterial({
      map: marbleMap,
      roughness: 0.16,
      metalness: 0.12
    }),
    sprintTurf: new THREE.MeshStandardMaterial({
      map: turfMap,
      bumpMap: turfBump,
      bumpScale: 0.016,
      roughness: 0.92,
      metalness: 0.02
    }),
    curtainGlass: new THREE.MeshPhysicalMaterial({
      color: '#d4e2f4',
      transparent: true,
      opacity: 0.2,
      roughness: 0.06,
      metalness: 0.05,
      reflectivity: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      depthWrite: false
    }),
    smokedGlass: new THREE.MeshPhysicalMaterial({
      color: '#1b2333',
      transparent: true,
      opacity: 0.42,
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1.0,
      depthWrite: false
    }),
    mirrorFrame: new THREE.MeshStandardMaterial({
      color: '#12141a',
      roughness: 0.28,
      metalness: 0.85
    }),
    ledWarm: new THREE.MeshStandardMaterial({
      color: '#fff4e0',
      emissive: '#ffcf91',
      emissiveIntensity: 2.3,
      roughness: 0.2,
      toneMapped: false
    }),
    ledAmber: new THREE.MeshStandardMaterial({
      color: '#ffe4b8',
      emissive: '#f2b262',
      emissiveIntensity: 1.9,
      roughness: 0.2,
      toneMapped: false
    }),
    ledCool: new THREE.MeshStandardMaterial({
      color: '#eaf4ff',
      emissive: '#8cc4ff',
      emissiveIntensity: 1.8,
      roughness: 0.2,
      toneMapped: false
    }),
    ledEmerald: new THREE.MeshStandardMaterial({
      color: '#c9ffe6',
      emissive: '#2be896',
      emissiveIntensity: 2.1,
      roughness: 0.2,
      toneMapped: false
    }),
    ledCrimson: new THREE.MeshStandardMaterial({
      color: '#ffd0d6',
      emissive: '#ff344c',
      emissiveIntensity: 2.2,
      roughness: 0.2,
      toneMapped: false
    }),
    cableSteel: new THREE.MeshStandardMaterial({
      color: '#2e333e',
      roughness: 0.35,
      metalness: 0.82
    }),
    plyoBirch: new THREE.MeshStandardMaterial({
      color: '#b89468',
      roughness: 0.56,
      metalness: 0.04
    }),
    foliageDark: new THREE.MeshStandardMaterial({
      color: '#2c4636',
      roughness: 0.68,
      metalness: 0.02
    }),
    foliageLight: new THREE.MeshStandardMaterial({
      color: '#4c6d52',
      roughness: 0.62,
      metalness: 0.02
    }),
    terracottaDark: new THREE.MeshStandardMaterial({
      color: '#2a2c32',
      roughness: 0.72,
      metalness: 0.08
    }),
    createPlateMaterial,
    createDumbbellEndMaterial,
    createSignTexture
  };
}
