import * as THREE from 'three';
import { LAYOUT } from '../../core/floorplan';
import type { EquipmentControl, SceneContext } from '../../core/types';
import {
  createBeveledBox,
  createErgonomicPad,
  createOlympicPlate,
  createPulleyWheel,
  createTubeStrut,
  enableShadows
} from '../../materials/geometryHelpers';
import type { MaterialLibrary } from '../../materials/materialFactory';

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const FWD_AXIS = new THREE.Vector3(0, 0, 1);
const TMP_MID = new THREE.Vector3();
const TMP_DIR = new THREE.Vector3();

/** Shared unit-height steel cable geometry (zero per-frame allocation) */
function createCableSegmentMesh(
  unitGeo: THREE.CylinderGeometry,
  mat: THREE.Material
): THREE.Mesh {
  const mesh = new THREE.Mesh(unitGeo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  return mesh;
}

/**
 * Aligns a unit-height vertical cylinder mesh tautly between 3D points `a` and `b`
 * with zero per-frame allocations.
 */
function positionCableSegment(
  mesh: THREE.Mesh,
  a: THREE.Vector3,
  b: THREE.Vector3
): void {
  const dist = a.distanceTo(b);
  if (dist < 0.0005) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  TMP_MID.addVectors(a, b).multiplyScalar(0.5);
  TMP_DIR.subVectors(b, a).divideScalar(dist);
  mesh.position.copy(TMP_MID);
  mesh.scale.set(1, dist, 1);
  mesh.quaternion.setFromUnitVectors(UP_AXIS, TMP_DIR);
}

/** Procedural brushed diamond-tread steel texture + bump map for footplates */
function createDiamondTreadMaterial(): THREE.MeshStandardMaterial {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  // Brushed gunmetal steel base
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#3a404c');
  grad.addColorStop(0.5, '#4b5260');
  grad.addColorStop(1, '#323742');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#606060';
  bctx.fillRect(0, 0, size, size);

  // Fine brushed metal grain lines
  for (let y = 0; y < size; y += 2) {
    const alpha = 0.03 + ((y * 37) % 13) * 0.004;
    ctx.fillStyle = y % 4 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(0, y, size, 1);
  }

  // Alternating horizontal & vertical raised diamond-plate lugs
  const step = 32;
  for (let row = 0; row < size / step; row++) {
    for (let col = 0; col < size / step; col++) {
      const cx = col * step + step * 0.5;
      const cy = row * step + step * 0.5;
      const angle = (row + col) % 2 === 0 ? Math.PI / 4 : -Math.PI / 4;

      // Color lug highlight + dark bevel shadow
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = 'rgba(12, 14, 18, 0.52)';
      ctx.beginPath();
      ctx.ellipse(1.5, 1.8, 10.5, 3.6, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#7e8798';
      ctx.beginPath();
      ctx.ellipse(0, 0, 10.2, 3.3, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(235, 240, 250, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-1, -0.8, 7.2, 1.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Bump lug elevation
      bctx.save();
      bctx.translate(cx, cy);
      bctx.rotate(angle);
      bctx.fillStyle = '#f2f2f2';
      bctx.beginPath();
      bctx.ellipse(0, 0, 10.5, 3.5, 0, 0, Math.PI * 2);
      bctx.fill();
      bctx.restore();
    }
  }

  // Perimeter machined recessed border + champagne grip zone rule
  ctx.strokeStyle = 'rgba(18, 20, 26, 0.78)';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, size - 20, size - 20);
  ctx.strokeStyle = 'rgba(216, 180, 124, 0.42)';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, size - 40, size - 40);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = 8;

  return new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.016,
    roughness: 0.34,
    metalness: 0.84
  });
}

/** Procedural perforated brushed titanium shroud material with ventilation holes */
function createPerforatedShroudMaterial(): THREE.MeshStandardMaterial {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = w;
  bc.height = h;
  const bctx = bc.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#787f8d');
  grad.addColorStop(0.5, '#a8b0be');
  grad.addColorStop(1, '#737a87');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#c8c8c8';
  bctx.fillRect(0, 0, w, h);

  // Horizontal micro-brushed metal streaks
  for (let y = 0; y < h; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(0, y, w, 1);
  }

  // CNC staggered circular perforations in the central field
  for (let row = 0; row < 28; row++) {
    const py = 54 + row * 14.5;
    const xOff = (row % 2) * 8;
    for (let col = 0; col < 11; col++) {
      const px = 38 + col * 16 + xOff;
      if (px > w - 34) continue;
      ctx.fillStyle = '#151820';
      ctx.beginPath();
      ctx.arc(px, py, 3.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(235, 240, 248, 0.35)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(px - 0.5, py - 0.5, 3.9, 0, Math.PI * 2);
      ctx.stroke();

      bctx.fillStyle = '#181818';
      bctx.beginPath();
      bctx.arc(px, py, 4.0, 0, Math.PI * 2);
      bctx.fill();
    }
  }

  // Luxury champagne vertical trim & recessed seam
  ctx.strokeStyle = 'rgba(22, 25, 32, 0.72)';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.fillStyle = 'rgba(216, 180, 124, 0.75)';
  ctx.fillRect(18, 22, w - 36, 4);
  ctx.fillRect(18, h - 26, w - 36, 4);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.anisotropy = 8;

  return new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.012,
    roughness: 0.28,
    metalness: 0.86
  });
}

/** Creates a spinning pulley wheel mounted with visible spoke detail so spin reads crisply */
function createSpinningPulley(
  radius: number,
  materials: MaterialLibrary
): { mount: THREE.Group; wheel: THREE.Group } {
  const mount = new THREE.Group();
  const wheel = createPulleyWheel(radius, materials);

  // Add 3 machined brushed-titanium spoke ribs on both faces so rotation is vividly legible
  const spokeGeo = new THREE.BoxGeometry(radius * 1.48, radius * 0.14, 0.027);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(spokeGeo, materials.brushedTitanium);
    spoke.rotation.z = (i * Math.PI) / 3;
    wheel.add(spoke);
  }
  mount.add(wheel);
  return { mount, wheel };
}

/** Reusable realistic weight stack assembly with selectable bricks, red pin & top stem */
interface WeightStackAssembly {
  group: THREE.Group;
  bricks: THREE.Group[];
  restY: number[];
  topCap: THREE.Group;
  topCapRestY: number;
  selectorPin: THREE.Group;
  cableAttachOffsetY: number;
  brickCount: number;
  maxLift: number;
  setWeightKg: (kg: number) => void;
  applyLift: (liftMeters: number) => void;
  getCableAttachLocalY: () => number;
}

function createWeightStackAssembly(opts: {
  count: number;
  brickW: number;
  brickH: number;
  brickD: number;
  gap: number;
  bottomY: number;
  guideRodHeight: number;
  guideRodHalfSpanX: number;
  maxLift: number;
  materials: MaterialLibrary;
}): WeightStackAssembly {
  const {
    count,
    brickW,
    brickH,
    brickD,
    gap,
    bottomY,
    guideRodHeight,
    guideRodHalfSpanX,
    maxLift,
    materials
  } = opts;

  const group = new THREE.Group();
  const pitch = brickH + gap;

  // Base rubber shock-absorber cushions under the bottom brick
  const cushionGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.032, 16);
  for (const sx of [-guideRodHalfSpanX, guideRodHalfSpanX]) {
    const pad = new THREE.Mesh(cushionGeo, materials.rubberGrip);
    pad.position.set(sx, bottomY - 0.016, 0);
    group.add(pad);

    // Twin gleaming vertical chrome guide rods
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0125, 0.0125, guideRodHeight, 16),
      materials.chromePolished
    );
    rod.position.set(sx, bottomY - 0.032 + guideRodHeight / 2, 0);
    group.add(rod);

    // Upper chrome guide rod bushing collar
    const topRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.022, 16),
      materials.champagneBrass
    );
    topRing.position.set(sx, bottomY - 0.032 + guideRodHeight - 0.011, 0);
    group.add(topRing);
  }

  // Shared beveled iron brick geometry + front pin-hole collar geometry
  const brickGeo = createBeveledBox(brickW, brickH, brickD, 0.012, 0.0045);
  const holeRingGeo = new THREE.CylinderGeometry(0.0115, 0.0115, 0.008, 14);
  holeRingGeo.rotateX(Math.PI / 2);
  const holeBoreGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.01, 12);
  holeBoreGeo.rotateX(Math.PI / 2);
  const accentStripGeo = new THREE.BoxGeometry(brickW * 0.16, brickH * 0.32, 0.004);

  const bricks: THREE.Group[] = [];
  const restY: number[] = [];

  // Index 0 = TOP brick (5 kg), index count - 1 = BOTTOM brick (max kg)
  for (let i = 0; i < count; i++) {
    const brickGroup = new THREE.Group();
    const y = bottomY + (count - 1 - i) * pitch + brickH / 2;
    brickGroup.position.y = y;

    const body = new THREE.Mesh(brickGeo, materials.obsidianSteel);
    brickGroup.add(body);

    // Front pin-hole machined bezel & dark bore
    const holeRing = new THREE.Mesh(holeRingGeo, materials.brushedTitanium);
    holeRing.position.set(0, 0, brickD / 2 - 0.001);
    brickGroup.add(holeRing);

    const holeBore = new THREE.Mesh(holeBoreGeo, materials.matteBlackMetal);
    holeBore.position.set(0, 0, brickD / 2 + 0.001);
    brickGroup.add(holeBore);

    // Subtle champagne index pip every 4th brick (20kg intervals) for high-craft readability
    const isMajor = (i + 1) % 4 === 0;
    const tag = new THREE.Mesh(
      accentStripGeo,
      isMajor ? materials.champagneBrass : materials.brushedTitanium
    );
    tag.position.set(brickW * 0.34, 0, brickD / 2 + 0.001);
    brickGroup.add(tag);

    bricks.push(brickGroup);
    restY.push(y);
    group.add(brickGroup);
  }

  // Top guide head-plate + center perforated selector stem descending through stack
  const topCap = new THREE.Group();
  const topCapRestY = restY[0] + brickH / 2 + 0.022;
  topCap.position.y = topCapRestY;

  const headPlate = new THREE.Mesh(
    createBeveledBox(brickW * 0.96, 0.036, brickD * 0.9, 0.012, 0.005),
    materials.brushedTitanium
  );
  topCap.add(headPlate);

  // Twin chrome linear guide bushings on head-plate
  const bushGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.056, 16);
  for (const sx of [-guideRodHalfSpanX, guideRodHalfSpanX]) {
    const bush = new THREE.Mesh(bushGeo, materials.obsidianSteel);
    bush.position.set(sx, 0.008, 0);
    topCap.add(bush);
  }

  // Center steel selector stem bar (visible in the split gap when top N bricks lift!)
  const stemLen = count * pitch * 0.96;
  const centerStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.013, 0.013, stemLen, 14),
    materials.chromePolished
  );
  centerStem.position.y = -stemLen / 2 - 0.01;
  topCap.add(centerStem);

  // Top clevis bolt where live steel cable terminates
  const cableAttachOffsetY = 0.058;
  const clevisBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.022, 0.044, 14),
    materials.champagneBrass
  );
  clevisBase.position.y = 0.034;
  topCap.add(clevisBase);

  const clevisRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.014, 0.004, 8, 16),
    materials.chromePolished
  );
  clevisRing.position.y = cableAttachOffsetY;
  topCap.add(clevisRing);

  group.add(topCap);

  // Anodized Red T-Handle Selector Pin (physically inserts into exact selected brick!)
  const selectorPin = new THREE.Group();
  const pinShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0055, 0.0055, 0.11, 12),
    materials.chromePolished
  );
  pinShaft.rotation.x = Math.PI / 2;
  pinShaft.position.z = brickD / 2 - 0.018;
  selectorPin.add(pinShaft);

  const pinCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.013, 0.015, 0.022, 16),
    materials.anodizedRed
  );
  pinCollar.rotation.x = Math.PI / 2;
  pinCollar.position.z = brickD / 2 + 0.036;
  selectorPin.add(pinCollar);

  // Ergonomic T-handle cross grip
  const tHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.012, 0.072, 16),
    materials.anodizedRed
  );
  tHandle.rotation.z = Math.PI / 2;
  tHandle.position.z = brickD / 2 + 0.056;
  selectorPin.add(tHandle);

  // Twin brass end caps on the T-handle
  const capGeo = new THREE.SphereGeometry(0.0122, 12, 10);
  for (const sx of [-0.036, 0.036]) {
    const cap = new THREE.Mesh(capGeo, materials.champagneBrass);
    cap.position.set(sx, 0, brickD / 2 + 0.056);
    selectorPin.add(cap);
  }
  group.add(selectorPin);

  let selectedIndex = Math.min(count - 1, 7);
  let currentLift = 0;

  const updatePositions = () => {
    const lift = THREE.MathUtils.clamp(currentLift, 0, maxLift);
    for (let i = 0; i < count; i++) {
      bricks[i].position.y = i <= selectedIndex ? restY[i] + lift : restY[i];
    }
    topCap.position.y = topCapRestY + lift;
    selectorPin.position.y = restY[selectedIndex] + lift;
  };

  const setWeightKg = (kg: number) => {
    const brickNum = Math.round(kg / 5);
    selectedIndex = THREE.MathUtils.clamp(brickNum - 1, 0, count - 1);
    updatePositions();
  };

  const applyLift = (liftMeters: number) => {
    currentLift = THREE.MathUtils.clamp(liftMeters, 0, maxLift);
    updatePositions();
  };

  const getCableAttachLocalY = () => topCap.position.y + cableAttachOffsetY;

  updatePositions();

  return {
    group,
    bricks,
    restY,
    topCap,
    topCapRestY,
    selectorPin,
    cableAttachOffsetY,
    brickCount: count,
    maxLift,
    setWeightKg,
    applyLift,
    getCableAttachLocalY
  };
}

/** Ergonomic knurled chrome D-handle with nylon webbing strap and carabiner */
function createDHandle(materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  // Local origin (0, 0, 0) = carabiner cable attachment point.
  // Handle extends along local +Z so `lookAt` / quaternion along cable vector aligns strap tautly!

  const carabiner = new THREE.Mesh(
    new THREE.TorusGeometry(0.015, 0.0038, 8, 16),
    materials.chromePolished
  );
  carabiner.position.z = 0.014;
  g.add(carabiner);

  // V-shaped nylon webbing straps extending from carabiner to handle ends
  const strapMat = materials.rubberGrip;
  for (const sx of [-1, 1]) {
    const strap = createTubeStrut(
      [
        [0, 0, 0.024],
        [sx * 0.036, 0, 0.078],
        [sx * 0.068, 0, 0.132]
      ],
      0.0055,
      strapMat,
      10,
      6
    );
    g.add(strap);
  }

  // Diamond-knurled cylindrical chrome grip across X
  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0155, 0.0155, 0.136, 16),
    materials.knurledChrome
  );
  grip.rotation.z = Math.PI / 2;
  grip.position.z = 0.138;
  g.add(grip);

  // Champagne brass end-collars
  const endGeo = new THREE.CylinderGeometry(0.0175, 0.0175, 0.012, 14);
  endGeo.rotateZ(Math.PI / 2);
  for (const sx of [-0.072, 0.072]) {
    const end = new THREE.Mesh(endGeo, materials.champagneBrass);
    end.position.set(sx, 0, 0.138);
    g.add(end);
  }

  return g;
}

/** Builds all 4 flagship heavy mechanical strength machines in AURA CLUB */
export function buildStrengthMachines(ctx: SceneContext): void {
  const machinesGroup = new THREE.Group();
  machinesGroup.name = 'StrengthMachinesZone';

  const cableUnitGeo = new THREE.CylinderGeometry(0.0042, 0.0042, 1, 8);
  const diamondTreadMat = createDiamondTreadMaterial();
  const perforatedShroudMat = createPerforatedShroudMaterial();

  // =========================================================================
  // 1. HERO DUAL ADJUSTABLE CABLE CROSSOVER / FUNCTIONAL TRAINER
  // =========================================================================
  buildCableCrossover(ctx, machinesGroup, cableUnitGeo, perforatedShroudMat);

  // =========================================================================
  // 2. LAT PULLDOWN / SEATED ROW DUAL STATION
  // =========================================================================
  buildLatPulldown(ctx, machinesGroup, cableUnitGeo, diamondTreadMat, perforatedShroudMat);

  // =========================================================================
  // 3. COUNTERBALANCED 7° SMITH MACHINE
  // =========================================================================
  buildSmithMachine(ctx, machinesGroup, cableUnitGeo);

  // =========================================================================
  // 4. 45° LINEAR LEG PRESS MACHINE
  // =========================================================================
  buildLegPress(ctx, machinesGroup, diamondTreadMat);

  enableShadows(machinesGroup, true, true);
  ctx.scene.add(machinesGroup);
  ctx.registerAssemblyGroup(machinesGroup, 4);
}

// ============================================================================
// 1. HERO DUAL ADJUSTABLE CABLE CROSSOVER
// ============================================================================
function buildCableCrossover(
  ctx: SceneContext,
  parent: THREE.Group,
  cableUnitGeo: THREE.CylinderGeometry,
  perforatedShroudMat: THREE.MeshStandardMaterial
): void {
  const { materials, audio } = ctx;
  const cfg = LAYOUT.cableCrossover;
  const root = new THREE.Group();
  root.name = 'HeroCableCrossover';
  root.position.set(cfg.x, 0, cfg.z);
  root.rotation.y = cfg.rotY;

  type HeightMode = 'high' | 'mid' | 'low';
  const HEIGHT_MAP: Record<HeightMode, number> = {
    high: 1.92,
    mid: 1.22,
    low: 0.36
  };

  let running = false;
  let weightKg = 40;
  let heightMode: HeightMode = 'high';
  let currentCarriageY = HEIGHT_MAP[heightMode];
  let animPhase = 0;

  interface TowerRig {
    side: -1 | 1;
    stack: WeightStackAssembly;
    carriageGroup: THREE.Group;
    swivelGroup: THREE.Group;
    pulleyCrownA: THREE.Group;
    pulleyCrownB: THREE.Group;
    pulleyCarriage: THREE.Group;
    handleGroup: THREE.Group;
    segStackToCrownA: THREE.Mesh;
    segCrownAToCrownB: THREE.Mesh;
    segCrownBToCarriage: THREE.Mesh;
    segCarriageToHandle: THREE.Mesh;
    prevCableLen: number;
    // Reusable scratch vectors (zero per-frame alloc)
    pStackTop: THREE.Vector3;
    pCrownABack: THREE.Vector3;
    pCrownATop: THREE.Vector3;
    pCrownBTop: THREE.Vector3;
    pCrownBFront: THREE.Vector3;
    pCarriageIn: THREE.Vector3;
    pCarriageOut: THREE.Vector3;
    pHandle: THREE.Vector3;
    vHandleDir: THREE.Vector3;
  }

  const towers: TowerRig[] = [];

  // Shared slide-column hole detent geometry
  const detentDotGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.025, 8);
  detentDotGeo.rotateX(Math.PI / 2);

  for (const side of [-1, 1] as const) {
    const towerX = side * 1.48;
    const colX = side * 1.32;
    const stackZ = -0.18;
    const colZ = 0.28;

    // 1. Heavy beveled floor plinth & rubber leveling pads
    const baseFoot = new THREE.Mesh(
      createBeveledBox(0.44, 0.065, 1.24, 0.03, 0.01),
      materials.obsidianSteel
    );
    baseFoot.position.set(towerX, 0.036, -0.02);
    root.add(baseFoot);

    const baseTrim = new THREE.Mesh(
      createBeveledBox(0.46, 0.014, 1.18, 0.02, 0.004),
      materials.brushedTitanium
    );
    baseTrim.position.set(towerX, 0.072, -0.02);
    root.add(baseTrim);

    for (const fz of [-0.56, 0.52]) {
      const pad = new THREE.Mesh(
        createBeveledBox(0.46, 0.016, 0.14, 0.015, 0.004),
        materials.rubberGrip
      );
      pad.position.set(towerX, 0.008, fz);
      root.add(pad);
    }

    // 2. Swept C-shaped Obsidian-Steel Outer Structural Column
    const cSpine = createTubeStrut(
      [
        [towerX, 0.06, 0.44],
        [towerX + side * 0.06, 0.16, -0.44],
        [towerX + side * 0.13, 0.72, -0.58],
        [towerX + side * 0.13, 1.66, -0.58],
        [towerX + side * 0.05, 2.22, -0.34],
        [towerX - side * 0.04, 2.28, 0.24]
      ],
      0.048,
      materials.obsidianSteel,
      36,
      14
    );
    root.add(cSpine);

    // Secondary sculpted brushed-titanium inner C-rib accent
    const cAccentRib = createTubeStrut(
      [
        [towerX + side * 0.02, 0.14, -0.42],
        [towerX + side * 0.09, 0.74, -0.53],
        [towerX + side * 0.09, 1.64, -0.53],
        [towerX + side * 0.02, 2.18, -0.32]
      ],
      0.016,
      materials.champagneBrass,
      24,
      10
    );
    root.add(cAccentRib);

    // Upper tower crown housing block cleanly above top transfer cable
    const crownCap = new THREE.Mesh(
      createBeveledBox(0.38, 0.1, 0.72, 0.024, 0.008),
      materials.obsidianSteel
    );
    crownCap.position.set((towerX + colX) * 0.5, 2.285, 0.04);
    root.add(crownCap);

    // 3. Perforated Brushed Titanium Rear & Outer Weight-Stack Shrouds
    const rearShroud = new THREE.Mesh(
      createBeveledBox(0.42, 2.04, 0.026, 0.015, 0.005),
      perforatedShroudMat
    );
    rearShroud.position.set(towerX, 1.11, -0.36);
    root.add(rearShroud);

    const outerShroud = new THREE.Mesh(
      createBeveledBox(0.026, 2.04, 0.34, 0.015, 0.005),
      perforatedShroudMat
    );
    outerShroud.position.set(towerX + side * 0.21, 1.11, -0.19);
    root.add(outerShroud);

    // Vertical recessed luxury warm LED accent strip along inner shroud edge
    const ledStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.009, 1.92, 0.009),
      materials.ledWarm
    );
    ledStrip.position.set(towerX - side * 0.195, 1.11, -0.342);
    root.add(ledStrip);

    // 4. Weight Stack (20 beveled bricks, 5kg each = 5..100kg, 0.004m shadow gaps)
    const stack = createWeightStackAssembly({
      count: 20,
      brickW: 0.29,
      brickH: 0.044,
      brickD: 0.155,
      gap: 0.004,
      bottomY: 0.11,
      guideRodHeight: 2.05,
      guideRodHalfSpanX: 0.105,
      maxLift: 0.88,
      materials
    });
    stack.group.position.set(towerX, 0, stackZ);
    stack.setWeightKg(weightKg);
    root.add(stack.group);

    // 5. Perforated Chrome Vertical Slide Track (y: 0.28..2.05)
    const slideRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 2.12, 18),
      materials.chromePolished
    );
    slideRail.position.set(colX, 1.14, colZ);
    root.add(slideRail);

    const indexTrack = new THREE.Mesh(
      createBeveledBox(0.042, 1.98, 0.02, 0.006, 0.003),
      materials.brushedTitanium
    );
    indexTrack.position.set(colX + side * 0.04, 1.14, colZ);
    root.add(indexTrack);

    // 18 laser-cut detent adjustment holes along y: 0.28..2.05
    for (let h = 0; h < 18; h++) {
      const hy = 0.28 + (h / 17) * (2.05 - 0.28);
      const hole = new THREE.Mesh(detentDotGeo, materials.matteBlackMetal);
      hole.position.set(colX + side * 0.04, hy, colZ);
      root.add(hole);
    }

    // Top & bottom column mounting collars
    for (const cy of [0.1, 2.19]) {
      const mountCollar = new THREE.Mesh(
        createBeveledBox(0.14, 0.06, 0.14, 0.015, 0.006),
        materials.obsidianSteel
      );
      mountCollar.position.set(colX + side * 0.02, cy, colZ);
      root.add(mountCollar);
    }

    // 6. Spinning Top Crown Pulleys (Crown A over stack, Crown B feeding vertical drop at z = 0.325)
    const dropCableZ = colZ + 0.045; // 0.325m — cleanly in front of chrome slide rail (front surface 0.302m)
    const crownA = createSpinningPulley(0.058, materials);
    crownA.mount.position.set(towerX, 2.15, stackZ + 0.058);
    crownA.mount.rotation.y = Math.PI / 2;
    root.add(crownA.mount);

    // Pulley A mounting bracket
    const bracketA = new THREE.Mesh(
      createBeveledBox(0.055, 0.09, 0.08, 0.01, 0.004),
      materials.brushedTitanium
    );
    bracketA.position.set(towerX, 2.24, stackZ + 0.058);
    root.add(bracketA);

    const crownB = createSpinningPulley(0.058, materials);
    crownB.mount.position.set(colX, 2.15, dropCableZ - 0.058);
    crownB.mount.rotation.y = Math.PI / 2;
    root.add(crownB.mount);

    const bracketB = new THREE.Mesh(
      createBeveledBox(0.055, 0.09, 0.08, 0.01, 0.004),
      materials.brushedTitanium
    );
    bracketB.position.set(colX, 2.24, dropCableZ - 0.058);
    root.add(bracketB);

    // 7. Adjustable Pulley Carriage Assembly (slides smoothly along colX, colZ)
    const carriageGroup = new THREE.Group();
    carriageGroup.position.set(colX, currentCarriageY, colZ);

    const sleeve = new THREE.Mesh(
      createBeveledBox(0.11, 0.17, 0.088, 0.016, 0.006),
      materials.obsidianSteel
    );
    sleeve.position.x = side * 0.018;
    carriageGroup.add(sleeve);

    // Anodized-red spring-loaded height pop-pin knob on outer side
    const popPinStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, 0.05, 12),
      materials.chromePolished
    );
    popPinStem.rotation.z = Math.PI / 2;
    popPinStem.position.set(side * 0.085, 0, 0);
    carriageGroup.add(popPinStem);

    const popPinKnob = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 14, 12),
      materials.anodizedRed
    );
    popPinKnob.position.set(side * 0.112, 0, 0);
    carriageGroup.add(popPinKnob);

    // Swiveling pulley head pivoted coaxially on vertical drop cable (z = colZ + 0.045)
    const swivelGroup = new THREE.Group();
    swivelGroup.position.set(0, 0, 0.045);

    const yokeTop = new THREE.Mesh(
      createBeveledBox(0.048, 0.014, 0.12, 0.006, 0.003),
      materials.brushedTitanium
    );
    yokeTop.position.set(0, 0.058, 0.044);
    swivelGroup.add(yokeTop);

    const yokeBot = new THREE.Mesh(
      createBeveledBox(0.048, 0.014, 0.12, 0.006, 0.003),
      materials.brushedTitanium
    );
    yokeBot.position.set(0, -0.058, 0.044);
    swivelGroup.add(yokeBot);

    // Rear groove tangent of carriagePulley (r = 0.052) sits dead-center on swivel axis z = 0
    const carriagePulley = createSpinningPulley(0.052, materials);
    carriagePulley.mount.position.set(0, 0, 0.052);
    carriagePulley.mount.rotation.y = Math.PI / 2;
    swivelGroup.add(carriagePulley.mount);

    carriageGroup.add(swivelGroup);
    root.add(carriageGroup);

    // 8. Ergonomic D-Handle + Webbing Strap
    const handleGroup = createDHandle(materials);
    root.add(handleGroup);

    // 9. Four taut live steel cable segments per tower
    const segStackToCrownA = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
    const segCrownAToCrownB = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
    const segCrownBToCarriage = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
    const segCarriageToHandle = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
    root.add(segStackToCrownA, segCrownAToCrownB, segCrownBToCarriage, segCarriageToHandle);

    towers.push({
      side,
      stack,
      carriageGroup,
      swivelGroup,
      pulleyCrownA: crownA.wheel,
      pulleyCrownB: crownB.wheel,
      pulleyCarriage: carriagePulley.wheel,
      handleGroup,
      segStackToCrownA,
      segCrownAToCrownB,
      segCrownBToCarriage,
      segCarriageToHandle,
      prevCableLen: 0,
      pStackTop: new THREE.Vector3(towerX, 1.2, stackZ),
      pCrownABack: new THREE.Vector3(towerX, 2.15, stackZ),
      pCrownATop: new THREE.Vector3(towerX, 2.208, stackZ + 0.058),
      pCrownBTop: new THREE.Vector3(colX, 2.208, dropCableZ - 0.058),
      pCrownBFront: new THREE.Vector3(colX, 2.15, dropCableZ),
      pCarriageIn: new THREE.Vector3(colX, currentCarriageY, dropCableZ),
      pCarriageOut: new THREE.Vector3(colX, currentCarriageY, dropCableZ + 0.052),
      pHandle: new THREE.Vector3(),
      vHandleDir: new THREE.Vector3()
    });
  }

  // 10. Overhead Arched Structural Crossbar (3.3m span, peaking at 2.36m H)
  const frontArch = createTubeStrut(
    [
      [-1.44, 2.25, 0.14],
      [-0.78, 2.34, 0.14],
      [0, 2.36, 0.14],
      [0.78, 2.34, 0.14],
      [1.44, 2.25, 0.14]
    ],
    0.036,
    materials.obsidianSteel,
    32,
    12
  );
  root.add(frontArch);

  const rearArch = createTubeStrut(
    [
      [-1.46, 2.24, -0.22],
      [-0.78, 2.33, -0.22],
      [0, 2.35, -0.22],
      [0.78, 2.33, -0.22],
      [1.46, 2.24, -0.22]
    ],
    0.034,
    materials.obsidianSteel,
    32,
    12
  );
  root.add(rearArch);

  // Structural bridge ribs linking front & rear arches
  for (const bx of [-0.95, -0.45, 0.45, 0.95]) {
    const tie = new THREE.Mesh(
      createBeveledBox(0.055, 0.048, 0.36, 0.01, 0.004),
      materials.brushedTitanium
    );
    const archY = 2.355 - (bx * bx) * 0.045;
    tie.position.set(bx, archY, -0.04);
    root.add(tie);
  }

  // Multi-Grip Diamond-Knurled Pull-Up Handles suspended from front arch
  const widePullup = createTubeStrut(
    [
      [-0.68, 2.17, 0.38],
      [-0.48, 2.22, 0.33],
      [-0.24, 2.24, 0.25],
      [0.24, 2.24, 0.25],
      [0.48, 2.22, 0.33],
      [0.68, 2.17, 0.38]
    ],
    0.016,
    materials.knurledChrome,
    28,
    12
  );
  root.add(widePullup);

  // Support brackets + neutral parallel pull-up horns
  for (const sx of [-1, 1]) {
    const stem = createTubeStrut(
      [
        [sx * 0.42, 2.33, 0.14],
        [sx * 0.42, 2.24, 0.29]
      ],
      0.018,
      materials.obsidianSteel,
      8,
      10
    );
    root.add(stem);

    const neutralHorn = createTubeStrut(
      [
        [sx * 0.22, 2.34, 0.14],
        [sx * 0.22, 2.23, 0.24],
        [sx * 0.22, 2.18, 0.41]
      ],
      0.0155,
      materials.knurledChrome,
      14,
      10
    );
    root.add(neutralHorn);

    const hornCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.0165, 10, 8),
      materials.champagneBrass
    );
    hornCap.position.set(sx * 0.22, 2.18, 0.41);
    root.add(hornCap);
  }

  // Glowing Warm Champagne AURA Crest Plaque centered on overhead arch
  const plaqueGroup = new THREE.Group();
  plaqueGroup.position.set(0, 2.33, 0.185);

  const plaqueFrame = new THREE.Mesh(
    createBeveledBox(0.68, 0.175, 0.036, 0.02, 0.006),
    materials.champagneBrass
  );
  plaqueGroup.add(plaqueFrame);

  const auraTex = materials.createSignTexture('AURA', 'DUAL FUNCTIONAL TRAINER', {
    bg: '#101218',
    fg: '#fff2d8',
    accent: '#e8c28a',
    w: 512,
    h: 144
  });
  const plaqueFaceMat = new THREE.MeshStandardMaterial({
    map: auraTex,
    emissive: '#ffcf91',
    emissiveMap: auraTex,
    emissiveIntensity: 1.05,
    roughness: 0.24,
    metalness: 0.35
  });
  const plaqueFace = new THREE.Mesh(new THREE.PlaneGeometry(0.63, 0.14), plaqueFaceMat);
  plaqueFace.position.z = 0.02;
  plaqueGroup.add(plaqueFace);

  const plaqueGlowBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 0.008, 0.01),
    materials.ledWarm
  );
  plaqueGlowBar.position.set(0, -0.092, 0.012);
  plaqueGroup.add(plaqueGlowBar);
  root.add(plaqueGroup);

  // Kinematic update for both towers (zero per-frame allocations)
  const updateKinematics = (dt: number) => {
    const targetCarriageY = HEIGHT_MAP[heightMode];
    currentCarriageY = THREE.MathUtils.lerp(currentCarriageY, targetCarriageY, Math.min(1, dt * 8));

    if (running) {
      animPhase += dt * 2.15;
    } else {
      // Gently ease phase toward rest (0 mod 2π) when paused
      const rem = animPhase % (Math.PI * 2);
      if (rem > 0.001) {
        const toZero = rem < Math.PI ? -rem : Math.PI * 2 - rem;
        animPhase += toZero * Math.min(1, dt * 6);
        if (Math.abs(toZero) < 0.005) animPhase = 0;
      }
    }

    const rep = 0.5 - 0.5 * Math.cos(animPhase);
    const smoothRep = Math.pow(rep, 0.92);

    for (let i = 0; i < towers.length; i++) {
      const t = towers[i];
      const s = t.side;
      t.carriageGroup.position.y = currentCarriageY;

      // Compute ergonomic 3D handle position based on carriage height preset
      if (heightMode === 'high') {
        // High Cable Crossover Fly
        const hx = THREE.MathUtils.lerp(s * 1.15, s * 0.15, smoothRep);
        const hy = THREE.MathUtils.lerp(currentCarriageY - 0.24, 1.12, smoothRep);
        const hz = THREE.MathUtils.lerp(0.56, 1.08, smoothRep);
        t.pHandle.set(hx, hy, hz);
      } else if (heightMode === 'mid') {
        // Mid Horizontal Chest Fly
        const hx = THREE.MathUtils.lerp(s * 1.14, s * 0.13, smoothRep);
        const hy = THREE.MathUtils.lerp(currentCarriageY - 0.05, 1.24, smoothRep);
        const hz = THREE.MathUtils.lerp(0.58, 1.16, smoothRep);
        t.pHandle.set(hx, hy, hz);
      } else {
        // Low Cable Bicep Curl / Upward Fly
        const hx = THREE.MathUtils.lerp(s * 1.1, s * 0.34, smoothRep);
        const hy = THREE.MathUtils.lerp(currentCarriageY + 0.18, 1.38, smoothRep);
        const hz = THREE.MathUtils.lerp(0.6, 1.04, smoothRep);
        t.pHandle.set(hx, hy, hz);
      }

      // Aim swiveling carriage pulley head toward handle in XZ plane
      const colX = s * 1.32;
      const dropZ = 0.325;
      const dx = t.pHandle.x - colX;
      const dz = t.pHandle.z - dropZ;
      const yaw = Math.atan2(dx, Math.max(0.05, dz));
      t.swivelGroup.rotation.y = yaw;

      // Exact analytical tangent exit on the swiveling carriage pulley groove (r = 0.052)
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const wheelCenterX = colX + sinY * 0.052;
      const wheelCenterZ = dropZ + cosY * 0.052;
      const uF = (t.pHandle.x - wheelCenterX) * sinY + (t.pHandle.z - wheelCenterZ) * cosY;
      const uY = t.pHandle.y - currentCarriageY;
      const uLen = Math.max(0.01, Math.hypot(uF, uY));
      const cF = uF / uLen;
      const cY = uY / uLen;
      const grooveR = 0.048;

      t.pCarriageIn.set(colX, currentCarriageY, dropZ);
      t.pCarriageOut.set(
        wheelCenterX + grooveR * cY * sinY,
        currentCarriageY - grooveR * cF,
        wheelCenterZ + grooveR * cY * cosY
      );

      // Compute physical cable travel & lift the exact selected N bricks synchronously (2:1 pulley ratio)
      const cableLen = t.pHandle.distanceTo(t.pCarriageOut);
      const restLen = 0.32;
      const extension = Math.max(0, cableLen - restLen);
      const lift = extension * 0.56;
      t.stack.applyLift(lift);

      // Spin all 3 pulleys strictly by cable travel delta
      const deltaCable = t.prevCableLen > 0 ? cableLen - t.prevCableLen : 0;
      t.prevCableLen = cableLen;
      t.pulleyCarriage.rotation.z -= deltaCable / 0.052;
      t.pulleyCrownB.rotation.z -= (deltaCable * 0.56) / 0.058;
      t.pulleyCrownA.rotation.z -= (deltaCable * 0.56) / 0.058;

      // Orient D-handle cleanly along taut cable vector (zero allocation)
      t.handleGroup.position.copy(t.pHandle);
      t.vHandleDir.subVectors(t.pHandle, t.pCarriageOut).normalize();
      t.handleGroup.quaternion.setFromUnitVectors(FWD_AXIS, t.vHandleDir);

      // Update all 4 taut cable segments
      t.pStackTop.set(s * 1.48, t.stack.getCableAttachLocalY(), -0.18);
      positionCableSegment(t.segStackToCrownA, t.pStackTop, t.pCrownABack);
      positionCableSegment(t.segCrownAToCrownB, t.pCrownATop, t.pCrownBTop);
      positionCableSegment(t.segCrownBToCarriage, t.pCrownBFront, t.pCarriageIn);
      positionCableSegment(t.segCarriageToHandle, t.pCarriageOut, t.pHandle);
    }
  };

  // Initialize exact resting cable & handle poses at build time
  updateKinematics(1);

  parent.add(root);

  ctx.registerCollider({
    minX: cfg.x - 1.68,
    maxX: cfg.x + 1.68,
    minZ: cfg.z - 0.68,
    maxZ: cfg.z + 0.62
  });
  ctx.registerAO({
    x: cfg.x,
    z: cfg.z,
    w: 3.55,
    d: 1.48,
    strength: 0.66,
    blur: 18
  });

  ctx.registerInteractive({
    id: 'cable-crossover',
    name: '双滑轮大飞鸟综合训练器',
    zone: '绳索力量区',
    description: '旗舰双塔配重系统，支持高位/中位/低位滑轮调节、单侧10–100kg插销配重与全联动钢丝绳。',
    object: root,
    focusPosition: new THREE.Vector3(cfg.x - 0.85, 1.66, cfg.z + 3.4),
    focusTarget: new THREE.Vector3(cfg.x, 1.24, cfg.z + 0.05),
    getControls: (): EquipmentControl[] => [
      {
        type: 'toggle',
        key: 'running',
        label: '训练演示',
        activeLabel: '停止训练演示',
        value: running
      },
      {
        type: 'slider',
        key: 'weight',
        label: '单侧配重',
        min: 10,
        max: 100,
        step: 5,
        unit: ' kg',
        value: weightKg
      },
      {
        type: 'select',
        key: 'height',
        label: '滑轮高度',
        options: [
          { value: 'high', label: '高位' },
          { value: 'mid', label: '中位' },
          { value: 'low', label: '低位' }
        ],
        value: heightMode
      }
    ],
    onControlChange: (key, value) => {
      if (key === 'running' && typeof value === 'boolean') {
        running = value;
        audio.playWhoosh(value ? 560 : 420, 0.24);
      } else if (key === 'weight' && typeof value === 'number') {
        weightKg = value;
        for (const t of towers) t.stack.setWeightKg(weightKg);
        audio.playPinClick();
      } else if (
        key === 'height' &&
        (value === 'high' || value === 'mid' || value === 'low')
      ) {
        heightMode = value;
        audio.playPinClick();
      }
    },
    onQuickInteract: () => {
      audio.playPinClick();
    },
    update: (dt) => {
      updateKinematics(dt);
    }
  });
}

// ============================================================================
// 2. LAT PULLDOWN / SEATED ROW DUAL STATION
// ============================================================================
function buildLatPulldown(
  ctx: SceneContext,
  parent: THREE.Group,
  cableUnitGeo: THREE.CylinderGeometry,
  diamondTreadMat: THREE.MeshStandardMaterial,
  perforatedShroudMat: THREE.MeshStandardMaterial
): void {
  const { materials, audio } = ctx;
  const cfg = LAYOUT.latPulldown;
  const root = new THREE.Group();
  root.name = 'LatPulldownSeatedRow';
  root.position.set(cfg.x, 0, cfg.z);
  root.rotation.y = cfg.rotY;

  type StationMode = 'lat' | 'row';
  let running = false;
  let mode: StationMode = 'lat';
  let weightKg = 45;
  let animPhase = 0;

  const towerZ = -0.68;

  // 1. Heavy Obsidian-Steel Base Frame & Central Floor Spine
  const towerFoot = new THREE.Mesh(
    createBeveledBox(0.8, 0.06, 0.56, 0.025, 0.008),
    materials.obsidianSteel
  );
  towerFoot.position.set(0, 0.036, towerZ);
  root.add(towerFoot);

  const spineBeam = new THREE.Mesh(
    createBeveledBox(0.11, 0.075, 1.56, 0.015, 0.006),
    materials.obsidianSteel
  );
  spineBeam.position.set(0, 0.052, 0.08);
  root.add(spineBeam);

  const southCrossFoot = new THREE.Mesh(
    createBeveledBox(0.62, 0.05, 0.14, 0.018, 0.006),
    materials.obsidianSteel
  );
  southCrossFoot.position.set(0, 0.032, 0.84);
  root.add(southCrossFoot);

  // Rubber anti-vibration feet
  for (const [fx, fz] of [
    [-0.36, towerZ - 0.24],
    [0.36, towerZ - 0.24],
    [-0.36, towerZ + 0.24],
    [0.36, towerZ + 0.24],
    [-0.27, 0.84],
    [0.27, 0.84]
  ]) {
    const pad = new THREE.Mesh(
      createBeveledBox(0.09, 0.016, 0.09, 0.01, 0.003),
      materials.rubberGrip
    );
    pad.position.set(fx, 0.008, fz);
    root.add(pad);
  }

  // 2. Sculpted Weight Tower Columns & Perforated Titanium Side/Rear Shrouds
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(
      createBeveledBox(0.085, 2.16, 0.12, 0.018, 0.006),
      materials.obsidianSteel
    );
    post.position.set(sx * 0.26, 1.12, towerZ);
    root.add(post);

    // Side perforated titanium shroud panels
    const sideShroud = new THREE.Mesh(
      createBeveledBox(0.024, 2.02, 0.42, 0.012, 0.004),
      perforatedShroudMat
    );
    sideShroud.position.set(sx * 0.305, 1.09, towerZ - 0.03);
    root.add(sideShroud);

    // Recessed warm LED edge strips
    const led = new THREE.Mesh(
      new THREE.BoxGeometry(0.008, 1.9, 0.008),
      materials.ledWarm
    );
    led.position.set(sx * 0.215, 1.09, towerZ - 0.21);
    root.add(led);
  }

  const rearShroud = new THREE.Mesh(
    createBeveledBox(0.62, 2.04, 0.026, 0.014, 0.005),
    perforatedShroudMat
  );
  rearShroud.position.set(0, 1.09, towerZ - 0.24);
  root.add(rearShroud);

  // Tower crown header + brass AURA badge (positioned cleanly above top pulley channel)
  const towerHeader = new THREE.Mesh(
    createBeveledBox(0.66, 0.08, 0.48, 0.02, 0.006),
    materials.obsidianSteel
  );
  towerHeader.position.set(0, 2.31, towerZ - 0.01);
  root.add(towerHeader);

  const badgeTex = materials.createSignTexture('AURA', 'LAT · ROW', {
    bg: '#14171f',
    fg: '#f7e5c4',
    accent: '#d8b47c',
    w: 256,
    h: 96
  });
  const badge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.32, 0.072),
    new THREE.MeshStandardMaterial({
      map: badgeTex,
      roughness: 0.28,
      metalness: 0.45
    })
  );
  badge.position.set(0, 2.31, towerZ + 0.233);
  root.add(badge);

  // 3. Weight Stack (16 slotted weight bricks, 5kg increments, 15..80kg, raised bottomY for under-stack cable pass)
  const stack = createWeightStackAssembly({
    count: 16,
    brickW: 0.32,
    brickH: 0.048,
    brickD: 0.17,
    gap: 0.004,
    bottomY: 0.16,
    guideRodHeight: 1.98,
    guideRodHalfSpanX: 0.115,
    maxLift: 0.86,
    materials
  });
  stack.group.position.set(0, 0, towerZ);
  stack.setWeightKg(weightKg);
  root.add(stack.group);

  // 4. Swept Overhead Cantilever Boom Arm (y = 2.31m structural spine above pulleys)
  const boomArm = createTubeStrut(
    [
      [0, 2.31, towerZ - 0.06],
      [0, 2.32, -0.34],
      [0, 2.32, 0.04],
      [0, 2.3, 0.26]
    ],
    0.036,
    materials.obsidianSteel,
    24,
    12
  );
  root.add(boomArm);

  // Brushed titanium reinforcement side cheeks + pulley fork guards beneath boom
  for (const sx of [-1, 1]) {
    const gusset = new THREE.Mesh(
      createBeveledBox(0.014, 0.12, 0.42, 0.012, 0.003),
      materials.brushedTitanium
    );
    gusset.position.set(sx * 0.042, 2.25, -0.36);
    root.add(gusset);

    const noseFork = new THREE.Mesh(
      createBeveledBox(0.012, 0.12, 0.11, 0.01, 0.003),
      materials.brushedTitanium
    );
    noseFork.position.set(sx * 0.026, 2.23, 0.165);
    root.add(noseFork);
  }

  // Spinning Top Rear Pulley & Front Boom Pulley (cleanly suspended at y = 2.19m below boom)
  const topRearPulley = createSpinningPulley(0.056, materials);
  topRearPulley.mount.position.set(0, 2.19, towerZ + 0.056);
  topRearPulley.mount.rotation.y = Math.PI / 2;
  root.add(topRearPulley.mount);

  const topFrontPulley = createSpinningPulley(0.056, materials);
  topFrontPulley.mount.position.set(0, 2.19, 0.22 - 0.056);
  topFrontPulley.mount.rotation.y = Math.PI / 2;
  root.add(topFrontPulley.mount);

  // Rubber ball stopper beneath front pulley
  const topStopper = new THREE.Mesh(
    new THREE.SphereGeometry(0.026, 14, 12),
    materials.rubberGrip
  );
  topStopper.position.set(0, 2.08, 0.22);
  root.add(topStopper);

  // 5. Hanging Wide Curved Lat Pulldown Bar
  const latBarGroup = new THREE.Group();
  const latShaft = createTubeStrut(
    [
      [-0.58, -0.09, 0.01],
      [-0.36, -0.015, 0],
      [0, 0, 0],
      [0.36, -0.015, 0],
      [0.58, -0.09, 0.01]
    ],
    0.0145,
    materials.chromePolished,
    32,
    12
  );
  latBarGroup.add(latShaft);

  // Rubberized angled outer ergonomic grips
  for (const sx of [-1, 1]) {
    const rubberSleeve = createTubeStrut(
      [
        [sx * 0.37, -0.018, 0],
        [sx * 0.48, -0.054, 0.005],
        [sx * 0.585, -0.092, 0.01]
      ],
      0.019,
      materials.rubberGrip,
      12,
      12
    );
    latBarGroup.add(rubberSleeve);

    const endCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 10, 8),
      materials.champagneBrass
    );
    endCap.position.set(sx * 0.59, -0.094, 0.01);
    latBarGroup.add(endCap);
  }

  // Center swivel clevis & carabiner at top of Lat Bar
  const latClevis = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 0.036, 14),
    materials.champagneBrass
  );
  latClevis.position.y = 0.022;
  latBarGroup.add(latClevis);

  const latHook = new THREE.Mesh(
    new THREE.TorusGeometry(0.016, 0.004, 8, 16),
    materials.chromePolished
  );
  latHook.position.y = 0.052;
  latBarGroup.add(latHook);
  root.add(latBarGroup);

  // 6. Contoured Stitched-Leather Dual-Station Bench/Seat
  for (const pz of [0.24, 0.72]) {
    const seatLeg = new THREE.Mesh(
      createBeveledBox(0.085, 0.41, 0.09, 0.014, 0.005),
      materials.obsidianSteel
    );
    seatLeg.position.set(0, 0.27, pz);
    root.add(seatLeg);
  }
  const seatRail = new THREE.Mesh(
    createBeveledBox(0.11, 0.045, 0.64, 0.01, 0.004),
    materials.brushedTitanium
  );
  seatRail.position.set(0, 0.46, 0.48);
  root.add(seatRail);

  const seatPad = createErgonomicPad(0.36, 0.085, 0.72, materials.stitchedLeather);
  seatPad.position.set(0, 0.515, 0.48);
  root.add(seatPad);

  // 7. Chrome Height-Adjustable Open-Center Twin-Post Foam Thigh-Hold Roller Assembly
  // (Wide 0.48m open center pass-through so the seated-row cable & V-grip glide cleanly with zero clipping!)
  const thighBridge = new THREE.Mesh(
    createBeveledBox(0.54, 0.055, 0.085, 0.012, 0.004),
    materials.obsidianSteel
  );
  thighBridge.position.set(0, 0.082, -0.02);
  root.add(thighBridge);

  const rollerGeo = new THREE.CylinderGeometry(0.054, 0.054, 0.165, 20);
  rollerGeo.rotateZ(Math.PI / 2);
  const rollerCapGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.012, 18);
  rollerCapGeo.rotateZ(Math.PI / 2);

  for (const sx of [-1, 1]) {
    const outerPost = new THREE.Mesh(
      createBeveledBox(0.055, 0.46, 0.068, 0.012, 0.004),
      materials.obsidianSteel
    );
    outerPost.position.set(sx * 0.24, 0.31, -0.02);
    root.add(outerPost);

    const chromeSlide = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.32, 16),
      materials.chromePolished
    );
    chromeSlide.position.set(sx * 0.24, 0.62, -0.02);
    root.add(chromeSlide);

    const popKnob = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 12, 10),
      materials.anodizedRed
    );
    popKnob.position.set(sx * 0.285, 0.5, -0.02);
    root.add(popKnob);

    // Inward-cantilevered chrome roller spindle + padded leather cylinder (13cm open center slot!)
    const spindle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.19, 14),
      materials.chromePolished
    );
    spindle.rotation.z = Math.PI / 2;
    spindle.position.set(sx * 0.155, 0.74, -0.02);
    root.add(spindle);

    const foam = new THREE.Mesh(rollerGeo, materials.stitchedLeather);
    foam.position.set(sx * 0.15, 0.74, -0.02);
    root.add(foam);

    const capInner = new THREE.Mesh(rollerCapGeo, materials.champagneBrass);
    capInner.position.set(sx * 0.066, 0.74, -0.02);
    root.add(capInner);

    const capOuter = new THREE.Mesh(rollerCapGeo, materials.champagneBrass);
    capOuter.position.set(sx * 0.236, 0.74, -0.02);
    root.add(capOuter);
  }

  // 8. Angled Diamond-Plate Foot Braces + Low Row Pulley Housing (clear of red selector pin at z = -0.527)
  const lowHousing = new THREE.Mesh(
    createBeveledBox(0.12, 0.28, 0.15, 0.014, 0.005),
    materials.obsidianSteel
  );
  lowHousing.position.set(0, 0.23, -0.37);
  root.add(lowHousing);

  // Spinning pulleys for low row path: rear top return -> rear base turn -> under-stack -> front row outlet
  const upperAuxPulley = createSpinningPulley(0.044, materials);
  upperAuxPulley.mount.position.set(0, 2.13, towerZ - 0.14);
  upperAuxPulley.mount.rotation.y = Math.PI / 2;
  root.add(upperAuxPulley.mount);

  const lowRearPulley = createSpinningPulley(0.044, materials);
  lowRearPulley.mount.position.set(0, 0.125, towerZ - 0.14);
  lowRearPulley.mount.rotation.y = Math.PI / 2;
  root.add(lowRearPulley.mount);

  const lowFrontPulley = createSpinningPulley(0.048, materials);
  lowFrontPulley.mount.position.set(0, 0.35, -0.34);
  lowFrontPulley.mount.rotation.y = Math.PI / 2;
  root.add(lowFrontPulley.mount);

  // Twin angled diamond-plate foot braces flanking the low row outlet
  const footPlateGeo = createBeveledBox(0.16, 0.32, 0.022, 0.015, 0.004);
  for (const sx of [-1, 1]) {
    const braceArm = new THREE.Mesh(
      createBeveledBox(0.06, 0.055, 0.2, 0.01, 0.003),
      materials.obsidianSteel
    );
    braceArm.position.set(sx * 0.2, 0.22, -0.32);
    root.add(braceArm);

    const footPlate = new THREE.Mesh(footPlateGeo, diamondTreadMat);
    footPlate.position.set(sx * 0.21, 0.27, -0.22);
    footPlate.rotation.x = -0.52; // Tilted toward seated user's feet
    root.add(footPlate);
  }

  // 9. Seated Row Chrome V-Grip Handle
  const vGripGroup = new THREE.Group();
  const vLoop = new THREE.Mesh(
    new THREE.TorusGeometry(0.016, 0.004, 8, 16),
    materials.chromePolished
  );
  vLoop.position.z = -0.012;
  vGripGroup.add(vLoop);

  const vCenterBlock = new THREE.Mesh(
    createBeveledBox(0.036, 0.038, 0.044, 0.008, 0.003),
    materials.champagneBrass
  );
  vCenterBlock.position.z = 0.014;
  vGripGroup.add(vCenterBlock);

  for (const sx of [-1, 1]) {
    const arm = createTubeStrut(
      [
        [0, 0.01, 0.02],
        [sx * 0.055, 0.04, 0.06],
        [sx * 0.082, 0.068, 0.115]
      ],
      0.011,
      materials.chromePolished,
      10,
      8
    );
    vGripGroup.add(arm);

    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.145, 16),
      materials.knurledChrome
    );
    grip.position.set(sx * 0.082, 0, 0.115);
    vGripGroup.add(grip);

    const lowerStrut = createTubeStrut(
      [
        [0, -0.01, 0.02],
        [sx * 0.055, -0.04, 0.06],
        [sx * 0.082, -0.068, 0.115]
      ],
      0.011,
      materials.chromePolished,
      10,
      8
    );
    vGripGroup.add(lowerStrut);

    const capTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017, 0.017, 0.01, 12),
      materials.champagneBrass
    );
    capTop.position.set(sx * 0.082, 0.075, 0.115);
    vGripGroup.add(capTop);
  }
  root.add(vGripGroup);

  // 10. Live Taut Steel Cables (BOTH Upper Lat Bar Path & Continuous Lower Seated Row Path!)
  const segTopStack = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
  const segTopBoom = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
  const segTopDrop = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);

  const segLowBridge = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
  const segLowVert = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
  const segLowHoriz = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
  const segLowRise = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
  const segLowOut = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
  root.add(
    segTopStack,
    segTopBoom,
    segTopDrop,
    segLowBridge,
    segLowVert,
    segLowHoriz,
    segLowRise,
    segLowOut
  );

  // Scratch vectors for zero per-frame allocation
  const pStackTop = new THREE.Vector3();
  const pTopRearIn = new THREE.Vector3(0, 2.19, towerZ);
  const pTopRearTop = new THREE.Vector3(0, 2.246, towerZ + 0.056);
  const pTopFrontTop = new THREE.Vector3(0, 2.246, 0.22 - 0.056);
  const pTopFrontOut = new THREE.Vector3(0, 2.19, 0.22);
  const pLatAttach = new THREE.Vector3(0, 1.92, 0.22);

  const pLowTopAuxTop = new THREE.Vector3(0, 2.174, towerZ - 0.14);
  const pLowTopAux = new THREE.Vector3(0, 2.13, towerZ - 0.184);
  const pLowRear = new THREE.Vector3(0, 0.125, towerZ - 0.184);
  const pLowRearOut = new THREE.Vector3(0, 0.108, towerZ - 0.13);
  const pLowFrontIn = new THREE.Vector3(0, 0.108, -0.388);
  const pLowFrontUp = new THREE.Vector3(0, 0.35, -0.388);
  const pLowFrontOut = new THREE.Vector3(0, 0.35, -0.292);
  const pRowAttach = new THREE.Vector3(0, 0.36, -0.25);
  const vRowDir = new THREE.Vector3();

  let prevLatTravel = 0;
  let prevRowTravel = 0;

  const updateKinematics = (dt: number) => {
    if (running) {
      animPhase += dt * 2.1;
    } else {
      const rem = animPhase % (Math.PI * 2);
      if (rem > 0.001) {
        const toZero = rem < Math.PI ? -rem : Math.PI * 2 - rem;
        animPhase += toZero * Math.min(1, dt * 6);
        if (Math.abs(toZero) < 0.005) animPhase = 0;
      }
    }

    const rep = 0.5 - 0.5 * Math.cos(animPhase);
    const smoothRep = Math.pow(rep, 0.92);

    const latStroke = mode === 'lat' ? smoothRep * 0.78 : 0;
    const rowStroke = mode === 'row' ? smoothRep * 0.74 : 0;

    // Position Lat Bar (pulls down smoothly to upper chest when mode === 'lat')
    const latY = 1.95 - latStroke;
    latBarGroup.position.set(0, latY, 0.22);
    pLatAttach.set(0, latY + 0.058, 0.22);

    // Position Low Row V-Grip (rows cleanly through open center pass below thigh rollers when mode === 'row')
    const rowZ = -0.24 + rowStroke;
    const rowY = 0.36 + smoothRep * (mode === 'row' ? 0.24 : 0);
    pRowAttach.set(0, rowY, rowZ);
    vGripGroup.position.copy(pRowAttach);
    vRowDir.subVectors(pRowAttach, pLowFrontOut).normalize();
    vGripGroup.quaternion.setFromUnitVectors(FWD_AXIS, vRowDir);

    // Lift selected top N weight bricks synchronously in whichever mode is active
    const activeLift = Math.max(latStroke, rowStroke) * 0.74;
    stack.applyLift(activeLift);

    // Spin pulleys strictly by cable movement
    const dLat = latStroke - prevLatTravel;
    const dRow = rowStroke - prevRowTravel;
    prevLatTravel = latStroke;
    prevRowTravel = rowStroke;

    topFrontPulley.wheel.rotation.z += dLat / 0.056;
    topRearPulley.wheel.rotation.z += (dLat + dRow * 0.5) / 0.056;
    lowFrontPulley.wheel.rotation.z -= dRow / 0.048;
    lowRearPulley.wheel.rotation.z -= dRow / 0.044;
    upperAuxPulley.wheel.rotation.z -= dRow / 0.044;

    // Update ALL taut steel cable segments (both upper lat & low row)
    pStackTop.set(0, stack.getCableAttachLocalY(), towerZ);
    positionCableSegment(segTopStack, pStackTop, pTopRearIn);
    positionCableSegment(segTopBoom, pTopRearTop, pTopFrontTop);
    positionCableSegment(segTopDrop, pTopFrontOut, pLatAttach);

    positionCableSegment(segLowBridge, pTopRearTop, pLowTopAuxTop);
    positionCableSegment(segLowVert, pLowTopAux, pLowRear);
    positionCableSegment(segLowHoriz, pLowRearOut, pLowFrontIn);
    positionCableSegment(segLowRise, pLowFrontIn, pLowFrontUp);
    positionCableSegment(segLowOut, pLowFrontOut, pRowAttach);
  };

  updateKinematics(1);

  parent.add(root);

  ctx.registerCollider({
    minX: cfg.x - 0.54,
    maxX: cfg.x + 0.54,
    minZ: cfg.z - 0.92,
    maxZ: cfg.z + 0.92
  });
  ctx.registerAO({
    x: cfg.x,
    z: cfg.z,
    w: 1.24,
    d: 2.02,
    strength: 0.64,
    blur: 16
  });

  ctx.registerInteractive({
    id: 'lat-pulldown',
    name: '高位下拉 / 坐姿划船双功能机',
    zone: '绳索力量区',
    description: '16片插销配重塔联动上下双路钢丝绳，一键切换高位背阔下拉与低位坐姿划船训练。',
    object: root,
    focusPosition: new THREE.Vector3(cfg.x + 1.82, 1.62, cfg.z + 2.38),
    focusTarget: new THREE.Vector3(cfg.x, 1.12, cfg.z),
    getControls: (): EquipmentControl[] => [
      {
        type: 'toggle',
        key: 'running',
        label: '训练演示',
        activeLabel: '停止训练演示',
        value: running
      },
      {
        type: 'select',
        key: 'mode',
        label: '模式',
        options: [
          { value: 'lat', label: '高位下拉' },
          { value: 'row', label: '低位坐姿划船' }
        ],
        value: mode
      },
      {
        type: 'slider',
        key: 'weight',
        label: '配重',
        min: 15,
        max: 80,
        step: 5,
        unit: ' kg',
        value: weightKg
      }
    ],
    onControlChange: (key, value) => {
      if (key === 'running' && typeof value === 'boolean') {
        running = value;
        audio.playWhoosh(value ? 520 : 390, 0.22);
      } else if (key === 'mode' && (value === 'lat' || value === 'row')) {
        mode = value;
        animPhase = 0;
        audio.playBeep(value === 'lat' ? 820 : 660, 0.08);
      } else if (key === 'weight' && typeof value === 'number') {
        weightKg = value;
        stack.setWeightKg(weightKg);
        audio.playPinClick();
      }
    },
    onQuickInteract: () => {
      audio.playPinClick();
    },
    update: (dt) => {
      updateKinematics(dt);
    }
  });
}

// ============================================================================
// 3. COUNTERBALANCED 7° SMITH MACHINE
// ============================================================================
function buildSmithMachine(
  ctx: SceneContext,
  parent: THREE.Group,
  cableUnitGeo: THREE.CylinderGeometry
): void {
  const { materials, audio } = ctx;
  const cfg = LAYOUT.smithMachine;
  const root = new THREE.Group();
  root.name = 'CounterbalancedSmithMachine';
  root.position.set(cfg.x, 0, cfg.z);
  root.rotation.y = cfg.rotY;

  const TILT = THREE.MathUtils.degToRad(7);
  const COS_T = Math.cos(TILT);
  const SIN_T = Math.sin(TILT);
  const RAIL_BASE_Y = 0.08;
  const RAIL_BASE_Z = -0.14;
  const RAIL_LEN = 2.09;
  const RAIL_X = 0.76;

  // Rack notch spacing (10 catch notches along each 7° rail)
  const NOTCH_START_S = 0.42;
  const NOTCH_STEP_S = 0.145;
  const RACK_NOTCH_INDEX = 7; // Standing squat rack height (s ≈ 1.435m)
  const RACK_S = NOTCH_START_S + RACK_NOTCH_INDEX * NOTCH_STEP_S;
  const BOTTOM_SQUAT_S = 0.68;

  const UNLOCK_ANGLE = -THREE.MathUtils.degToRad(38); // Rotates J-hooks 38° cleanly clear of front catch pegs

  let running = false;
  let unlocked = false;
  let weightKg = 80;
  let currentHookAngle = 0;
  let currentS = RACK_S;
  let squatPhase = 0;
  let returningToRack = false;

  // 1. Heavy Commercial Base Skids & Rear Floor Cross-Tie (2.15m W × 1.42m D × 2.22m H)
  for (const side of [-1, 1] as const) {
    const ux = side * 0.88;

    const skid = new THREE.Mesh(
      createBeveledBox(0.11, 0.075, 1.4, 0.018, 0.006),
      materials.obsidianSteel
    );
    skid.position.set(ux, 0.044, 0);
    root.add(skid);

    for (const fz of [-0.64, 0.64]) {
      const foot = new THREE.Mesh(
        createBeveledBox(0.14, 0.016, 0.14, 0.014, 0.004),
        materials.rubberGrip
      );
      foot.position.set(ux, 0.008, fz);
      root.add(foot);
    }

    // 7°-angled outer obsidian-steel upright column
    const upright = new THREE.Mesh(
      createBeveledBox(0.085, RAIL_LEN + 0.04, 0.11, 0.016, 0.006),
      materials.obsidianSteel
    );
    upright.position.set(
      ux,
      RAIL_BASE_Y + (RAIL_LEN / 2) * COS_T,
      RAIL_BASE_Z + 0.1 + (RAIL_LEN / 2) * SIN_T
    );
    upright.rotation.x = TILT;
    root.add(upright);

    // Swept rear A-frame support leg (with integrated plate storage horns!)
    const rearLeg = createTubeStrut(
      [
        [ux, 0.06, 0.6],
        [ux, 0.88, 0.5],
        [ux, 1.64, 0.36],
        [ux, 2.15, 0.22]
      ],
      0.042,
      materials.obsidianSteel,
      20,
      12
    );
    root.add(rearLeg);

    // Front short stabilizing nose brace
    const frontKnee = createTubeStrut(
      [
        [ux, 0.06, -0.58],
        [ux, 0.34, -0.32],
        [ux, 0.56, -0.02]
      ],
      0.032,
      materials.obsidianSteel,
      12,
      10
    );
    root.add(frontKnee);

    // Counterbalance vertical brushed-titanium canister along rear-outer flank
    const cbHousing = new THREE.Mesh(
      createBeveledBox(0.068, 1.92, 0.075, 0.014, 0.005),
      materials.brushedTitanium
    );
    cbHousing.position.set(
      ux + side * 0.062,
      RAIL_BASE_Y + 0.98 * COS_T,
      RAIL_BASE_Z + 0.14 + 0.98 * SIN_T
    );
    cbHousing.rotation.x = TILT;
    root.add(cbHousing);

    // 2. Gleaming Chrome 7°-Angled Linear Guide Shaft (x = ±0.76m)
    const guideShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0175, 0.0175, RAIL_LEN, 20),
      materials.chromePolished
    );
    guideShaft.position.set(
      side * RAIL_X,
      RAIL_BASE_Y + (RAIL_LEN / 2) * COS_T,
      RAIL_BASE_Z + (RAIL_LEN / 2) * SIN_T
    );
    guideShaft.rotation.x = TILT;
    root.add(guideShaft);

    // Top & bottom chrome shaft end mounts
    for (const sEnd of [0.02, RAIL_LEN - 0.02]) {
      const mount = new THREE.Mesh(
        createBeveledBox(0.16, 0.055, 0.11, 0.01, 0.004),
        materials.obsidianSteel
      );
      mount.position.set(
        side * (RAIL_X + 0.06),
        RAIL_BASE_Y + sEnd * COS_T,
        RAIL_BASE_Z + sEnd * SIN_T
      );
      mount.rotation.x = TILT;
      root.add(mount);
    }

    // 3. Laser-Cut Slotted Stainless Safety Catch Strip (10 catch notches per side!)
    const catchStrip = new THREE.Mesh(
      createBeveledBox(0.016, 1.66, 0.036, 0.004, 0.002),
      materials.brushedTitanium
    );
    const stripMidS = NOTCH_START_S + 4.5 * NOTCH_STEP_S;
    catchStrip.position.set(
      side * (RAIL_X + 0.058),
      RAIL_BASE_Y + stripMidS * COS_T,
      RAIL_BASE_Z - 0.078 + stripMidS * SIN_T
    );
    catchStrip.rotation.x = TILT;
    root.add(catchStrip);

    const notchPegGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.038, 12);
    notchPegGeo.rotateZ(Math.PI / 2);
    const slotRecessGeo = new THREE.BoxGeometry(0.019, 0.034, 0.02);

    for (let n = 0; n < 10; n++) {
      const ns = NOTCH_START_S + n * NOTCH_STEP_S;
      const ny = RAIL_BASE_Y + ns * COS_T;
      const nz = RAIL_BASE_Z - 0.078 + ns * SIN_T;

      // Dark laser-cut slot recess
      const recess = new THREE.Mesh(slotRecessGeo, materials.matteBlackMetal);
      recess.position.set(side * (RAIL_X + 0.058), ny - 0.022, nz - 0.006);
      recess.rotation.x = TILT;
      root.add(recess);

      // Machined stainless steel catch peg projecting inward to lock the rotating J-hook
      const peg = new THREE.Mesh(notchPegGeo, materials.chromePolished);
      peg.position.set(side * (RAIL_X + 0.04), ny - 0.032, nz + 0.016);
      root.add(peg);
    }

    // Spring-loaded lower safety stop bumper on rail (s = 0.40)
    const stopGroup = new THREE.Group();
    const stopS = 0.36;
    stopGroup.position.set(
      side * RAIL_X,
      RAIL_BASE_Y + stopS * COS_T,
      RAIL_BASE_Z + stopS * SIN_T
    );
    stopGroup.rotation.x = TILT;
    const stopCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.05, 16),
      materials.anodizedRed
    );
    stopGroup.add(stopCollar);
    const stopBumper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.034, 0.032, 16),
      materials.rubberGrip
    );
    stopBumper.position.y = 0.04;
    stopGroup.add(stopBumper);
    root.add(stopGroup);

    // 4. Integrated Side Plate Storage Horns stocked with spare Olympic bumper plates
    const storageDefs: { y: number; z: number; plates: number[] }[] = [
      { y: 0.44, z: 0.56, plates: [20, 20] },
      { y: 0.94, z: 0.49, plates: [15] },
      { y: 1.44, z: 0.4, plates: [10, 5] }
    ];
    for (const st of storageDefs) {
      const horn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.24, 16),
        materials.chromePolished
      );
      horn.rotation.z = Math.PI / 2;
      horn.position.set(ux + side * 0.14, st.y, st.z);
      root.add(horn);

      const hornCollar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.034, 0.034, 0.02, 16),
        materials.champagneBrass
      );
      hornCollar.rotation.z = Math.PI / 2;
      hornCollar.position.set(ux + side * 0.035, st.y, st.z);
      root.add(hornCollar);

      let px = ux + side * 0.075;
      for (const pKg of st.plates) {
        const w = pKg === 20 ? 0.052 : pKg === 15 ? 0.044 : pKg === 10 ? 0.036 : 0.026;
        const plate = createOlympicPlate(pKg, materials);
        plate.position.set(px + side * (w / 2), st.y, st.z);
        root.add(plate);
        px += side * (w + 0.004);
      }
    }
  }

  // Rear floor stabilizer cross-beam (leaves walk-in front -Z wide open!)
  const rearTie = new THREE.Mesh(
    createBeveledBox(1.76, 0.07, 0.095, 0.014, 0.005),
    materials.obsidianSteel
  );
  rearTie.position.set(0, 0.044, 0.62);
  root.add(rearTie);

  // Overhead sculpted structural bridge (y = 2.18m) + illuminated AURA crest facing -Z
  const topBridge = new THREE.Mesh(
    createBeveledBox(1.88, 0.11, 0.22, 0.02, 0.006),
    materials.obsidianSteel
  );
  topBridge.position.set(0, 2.18, 0.14);
  root.add(topBridge);

  const topBrassLine = new THREE.Mesh(
    new THREE.BoxGeometry(1.78, 0.012, 0.012),
    materials.champagneBrass
  );
  topBrassLine.position.set(0, 2.18, 0.028);
  root.add(topBrassLine);

  const smithSignTex = materials.createSignTexture('AURA', '7° SMITH SYSTEM', {
    bg: '#12151c',
    fg: '#f7e5c6',
    accent: '#e8c28a',
    w: 512,
    h: 128
  });
  const smithPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.12),
    new THREE.MeshStandardMaterial({
      map: smithSignTex,
      emissive: '#ffcf91',
      emissiveMap: smithSignTex,
      emissiveIntensity: 0.72,
      roughness: 0.26,
      metalness: 0.4
    })
  );
  smithPlaque.position.set(0, 2.18, 0.026);
  smithPlaque.rotation.y = Math.PI; // Faces -Z (front of Smith Machine)
  root.add(smithPlaque);

  // Twin counterbalance top crown pulleys & live taut counterbalance cables (offset clear of chrome shafts)
  const cbPulleys: THREE.Group[] = [];
  const cbCables: THREE.Mesh[] = [];
  const cbOffsetX = RAIL_X + 0.055;
  const pCbTopLeft = new THREE.Vector3(-cbOffsetX, 2.15, RAIL_BASE_Z + (RAIL_LEN - 0.02) * SIN_T);
  const pCbTopRight = new THREE.Vector3(cbOffsetX, 2.15, RAIL_BASE_Z + (RAIL_LEN - 0.02) * SIN_T);
  const pCbCarLeft = new THREE.Vector3();
  const pCbCarRight = new THREE.Vector3();

  for (const side of [-1, 1] as const) {
    const p = createSpinningPulley(0.044, materials);
    p.mount.position.set(side * cbOffsetX, 2.15, RAIL_BASE_Z + (RAIL_LEN - 0.02) * SIN_T + 0.044);
    p.mount.rotation.y = Math.PI / 2;
    root.add(p.mount);
    cbPulleys.push(p.wheel);

    const c = createCableSegmentMesh(cableUnitGeo, materials.cableSteel);
    root.add(c);
    cbCables.push(c);
  }

  // 5. Linear Barbell Carriage Assembly (travels along 7° guide rails)
  const carriageGroup = new THREE.Group();
  root.add(carriageGroup);

  // Twin precision linear bearing sleeves hugging the 7° rails
  for (const side of [-1, 1] as const) {
    const sleeveGroup = new THREE.Group();
    sleeveGroup.position.x = side * RAIL_X;
    sleeveGroup.rotation.x = TILT;

    const bearingBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.21, 18),
      materials.obsidianSteel
    );
    sleeveGroup.add(bearingBody);

    for (const by of [-0.105, 0.105]) {
      const seal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.038, 0.016, 18),
        materials.champagneBrass
      );
      seal.position.y = by;
      sleeveGroup.add(seal);
    }

    const bearingBracket = new THREE.Mesh(
      createBeveledBox(0.068, 0.088, 0.082, 0.01, 0.004),
      materials.brushedTitanium
    );
    sleeveGroup.add(bearingBracket);
    carriageGroup.add(sleeveGroup);
  }

  // Rotating Counterbalanced Barbell Group (rotates 38° around X to unlock/lock J-hooks!)
  const barPivot = new THREE.Group();
  carriageGroup.add(barPivot);

  // Center smooth steel shaft
  const barShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.015, 1.56, 18),
    materials.chromePolished
  );
  barShaft.rotation.z = Math.PI / 2;
  barPivot.add(barShaft);

  // Dual diamond-knurled grip zones + center knurl
  const knurlZoneGeo = new THREE.CylinderGeometry(0.0158, 0.0158, 0.44, 18);
  knurlZoneGeo.rotateZ(Math.PI / 2);
  for (const kx of [-0.4, 0.4]) {
    const kz = new THREE.Mesh(knurlZoneGeo, materials.knurledChrome);
    kz.position.x = kx;
    barPivot.add(kz);
  }
  const centerKnurl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0156, 0.0156, 0.14, 16),
    materials.knurledChrome
  );
  centerKnurl.rotation.z = Math.PI / 2;
  barPivot.add(centerKnurl);

  // Dual Machined Steel J-Hooks + Olympic Plate-Loading Sleeves
  interface SleevePlatePool {
    side: -1 | 1;
    plates: { kg: number; width: number; mesh: THREE.Group }[];
    lockCollar: THREE.Group;
  }
  const sleevePools: SleevePlatePool[] = [];

  for (const side of [-1, 1] as const) {
    // Machined curved steel J-hook rigidly welded to barPivot at x = ±0.794m
    const hookGroup = new THREE.Group();
    hookGroup.position.x = side * (RAIL_X + 0.034);

    const hookCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.026, 16),
      materials.obsidianSteel
    );
    hookCollar.rotation.z = Math.PI / 2;
    hookGroup.add(hookCollar);

    // Curved hook body sweeping forward (-Z) to cradle the stainless catch peg at (-0.032, -0.062)
    // Rotating barPivot by -38° swings all points cleanly back to z > -0.039 (2.3–4.3cm clear of every peg!)
    const hookCurve = createTubeStrut(
      [
        [0, 0, -0.012],
        [0, -0.014, -0.048],
        [0, -0.025, -0.07],
        [0, -0.046, -0.06]
      ],
      0.0105,
      materials.obsidianSteel,
      16,
      10
    );
    hookGroup.add(hookCurve);

    // High-contrast anodized-red machined tip so the 38° rotation reads unmistakably
    const hookTip = new THREE.Mesh(
      new THREE.SphereGeometry(0.0125, 12, 10),
      materials.anodizedRed
    );
    hookTip.position.set(0, -0.046, -0.06);
    hookGroup.add(hookTip);
    barPivot.add(hookGroup);

    // Olympic plate-loading sleeve extending outside carriage (x = ±0.84..±1.14)
    const innerFlange = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 0.026, 20),
      materials.obsidianSteel
    );
    innerFlange.rotation.z = Math.PI / 2;
    innerFlange.position.x = side * 0.835;
    barPivot.add(innerFlange);

    const brassFlange = new THREE.Mesh(
      new THREE.CylinderGeometry(0.041, 0.041, 0.008, 20),
      materials.champagneBrass
    );
    brassFlange.rotation.z = Math.PI / 2;
    brassFlange.position.x = side * 0.822;
    barPivot.add(brassFlange);

    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.31, 20),
      materials.chromePolished
    );
    sleeve.rotation.z = Math.PI / 2;
    sleeve.position.x = side * 0.995;
    barPivot.add(sleeve);

    const sleeveEnd = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.01, 16),
      materials.champagneBrass
    );
    sleeveEnd.rotation.z = Math.PI / 2;
    sleeveEnd.position.x = side * 1.152;
    barPivot.add(sleeveEnd);

    // Pre-built pool of competition plates covering all presets 40–160kg with zero runtime allocation
    const poolSpecs: { kg: number; width: number }[] = [
      { kg: 25, width: 0.062 },
      { kg: 25, width: 0.062 },
      { kg: 20, width: 0.052 },
      { kg: 20, width: 0.052 },
      { kg: 10, width: 0.036 }
    ];
    const plates = poolSpecs.map((spec) => {
      const mesh = createOlympicPlate(spec.kg, materials);
      mesh.visible = false;
      barPivot.add(mesh);
      return { ...spec, mesh };
    });

    // Quick-lock anodized-red collar that slides flush against the outermost loaded plate
    const lockCollar = new THREE.Group();
    const lockRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.038, 0.032, 18),
      materials.anodizedRed
    );
    lockRing.rotation.z = Math.PI / 2;
    lockCollar.add(lockRing);
    const lockLever = new THREE.Mesh(
      createBeveledBox(0.016, 0.055, 0.018, 0.004, 0.002),
      materials.chromePolished
    );
    lockLever.position.y = 0.036;
    lockCollar.add(lockLever);
    barPivot.add(lockCollar);

    sleevePools.push({ side, plates, lockCollar });
  }

  // Maps total weight (40..160kg in 20kg steps, 20kg bar tare) to active pool indices per side
  const SMITH_LOAD_MAP: Record<number, number[]> = {
    40: [4], // 10kg/side
    60: [2], // 20kg/side
    80: [2, 4], // 20+10kg/side
    100: [2, 3], // 20+20kg/side
    120: [0, 1], // 25+25kg/side
    140: [0, 1, 4], // 25+25+10kg/side
    160: [0, 1, 2] // 25+25+20kg/side
  };

  const applySmithWeight = (kg: number) => {
    const activeIndices = SMITH_LOAD_MAP[kg] ?? [2, 4];
    for (const pool of sleevePools) {
      for (let i = 0; i < pool.plates.length; i++) {
        pool.plates[i].mesh.visible = false;
      }
      let offset = 0.854;
      for (const idx of activeIndices) {
        const entry = pool.plates[idx];
        entry.mesh.visible = true;
        entry.mesh.position.set(pool.side * (offset + entry.width / 2), 0, 0);
        offset += entry.width + 0.004;
      }
      pool.lockCollar.position.set(pool.side * (offset + 0.02), 0, 0);
    }
  };
  applySmithWeight(weightKg);

  let prevS = currentS;

  const updateSmithKinematics = (dt: number) => {
    if (running) {
      returningToRack = false;
      // Step 1: Rotate J-hooks 38° to unhook cleanly BEFORE traveling along 7° rails!
      const hookDiff = UNLOCK_ANGLE - currentHookAngle;
      currentHookAngle += hookDiff * Math.min(1, dt * 11);

      if (Math.abs(UNLOCK_ANGLE - currentHookAngle) < 0.04) {
        currentHookAngle = UNLOCK_ANGLE;
        squatPhase += dt * 1.95;
        const rep = 0.5 - 0.5 * Math.cos(squatPhase);
        const smoothRep = Math.pow(rep, 0.94);
        currentS = THREE.MathUtils.lerp(RACK_S, BOTTOM_SQUAT_S, smoothRep);
      }
    } else if (returningToRack) {
      // Smoothly drive barbell back to top rack notch BEFORE rotating hooks back to lock
      const sDiff = RACK_S - currentS;
      currentS += sDiff * Math.min(1, dt * 7);
      if (Math.abs(sDiff) < 0.006) {
        currentS = RACK_S;
        returningToRack = false;
        squatPhase = 0;
        if (!unlocked) audio.playPinClick();
      }
    } else {
      // Manual unlock/lock preview at rack height (tiny 1.6cm unrack lift when unlocked)
      const targetAngle = unlocked ? UNLOCK_ANGLE : 0;
      const targetS = unlocked ? RACK_S + 0.016 : RACK_S;
      currentHookAngle = THREE.MathUtils.lerp(currentHookAngle, targetAngle, Math.min(1, dt * 10));
      currentS = THREE.MathUtils.lerp(currentS, targetS, Math.min(1, dt * 10));
    }

    // Position barbell carriage strictly along the 7° linear guide rails
    const cy = RAIL_BASE_Y + currentS * COS_T;
    const cz = RAIL_BASE_Z + currentS * SIN_T;
    carriageGroup.position.set(0, cy, cz);

    // Rotate barbell & both machined J-hooks around X axis (+38° pitches hooks UP/BACK clear of front slots)
    barPivot.rotation.x = currentHookAngle;

    // Spin counterbalance pulleys & keep counterbalance cables taut along outer carriage bracket
    const ds = currentS - prevS;
    prevS = currentS;
    for (const p of cbPulleys) {
      p.rotation.z -= ds / 0.044;
    }
    pCbCarLeft.set(-cbOffsetX, cy + 0.04, cz);
    pCbCarRight.set(cbOffsetX, cy + 0.04, cz);
    positionCableSegment(cbCables[0], pCbCarLeft, pCbTopLeft);
    positionCableSegment(cbCables[1], pCbCarRight, pCbTopRight);
  };

  updateSmithKinematics(1);

  parent.add(root);

  ctx.registerCollider({
    minX: cfg.x - 1.12,
    maxX: cfg.x + 1.12,
    minZ: cfg.z - 0.72,
    maxZ: cfg.z + 0.72
  });
  ctx.registerAO({
    x: cfg.x,
    z: cfg.z,
    w: 2.28,
    d: 1.56,
    strength: 0.66,
    blur: 18
  });

  ctx.registerInteractive({
    id: 'smith-machine',
    name: '7° 平衡史密斯机',
    zone: '绳索力量区',
    description: '7°倾斜精磨线性导轨、10档激光切割安全齿条、可旋转38°解锁J型安全钩及可装卸竞技杠铃片。',
    object: root,
    focusPosition: new THREE.Vector3(cfg.x + 1.68, 1.58, cfg.z - 2.35),
    focusTarget: new THREE.Vector3(cfg.x, 1.18, cfg.z),
    getControls: (): EquipmentControl[] => [
      {
        type: 'toggle',
        key: 'running',
        label: '史密斯深蹲演示',
        activeLabel: '停止深蹲演示',
        value: running
      },
      {
        type: 'toggle',
        key: 'unlocked',
        label: '安全挂钩解锁',
        activeLabel: '安全挂钩: 已解锁',
        value: unlocked
      },
      {
        type: 'slider',
        key: 'weight',
        label: '配重',
        min: 40,
        max: 160,
        step: 20,
        unit: ' kg',
        value: weightKg
      }
    ],
    onControlChange: (key, value) => {
      if (key === 'running' && typeof value === 'boolean') {
        running = value;
        if (running) {
          unlocked = true;
          returningToRack = false;
          audio.playPinClick();
        } else {
          unlocked = false;
          returningToRack = true;
        }
      } else if (key === 'unlocked' && typeof value === 'boolean') {
        unlocked = value;
        if (!unlocked && running) {
          running = false;
          returningToRack = true;
        }
        audio.playPinClick();
      } else if (key === 'weight' && typeof value === 'number') {
        weightKg = value;
        applySmithWeight(weightKg);
        audio.playPlateClink();
      }
    },
    onQuickInteract: () => {
      audio.playPlateClink();
    },
    update: (dt) => {
      updateSmithKinematics(dt);
    }
  });
}

// ============================================================================
// 4. 45° LINEAR LEG PRESS MACHINE
// ============================================================================
function buildLegPress(
  ctx: SceneContext,
  parent: THREE.Group,
  diamondTreadMat: THREE.MeshStandardMaterial
): void {
  const { materials, audio } = ctx;
  const cfg = LAYOUT.legPress;
  const root = new THREE.Group();
  root.name = 'LinearLegPress45';
  root.position.set(cfg.x, 0, cfg.z);
  root.rotation.y = cfg.rotY;

  const ANGLE = Math.PI / 4; // Exact 45° incline
  const COS45 = Math.SQRT1_2;
  const SIN45 = Math.SQRT1_2;

  // Rail origin near bottom bumper behind seat, rising 45° toward North (-Z)
  const ORIGIN_Y = 0.22;
  const ORIGIN_Z = 0.18;
  const RAIL_LEN = 1.62;
  const RAIL_X = 0.34;

  const TOP_LOCK_S = 0.96; // Parked top extension height
  const BOTTOM_PRESS_S = 0.28; // Deep athletic knee flexion depth
  const LEVER_OPEN_ANGLE = THREE.MathUtils.degToRad(58);

  let running = false;
  let weightKg = 120; // 40..280kg in 40kg steps (pairs of 20kg blue plates)
  let currentS = TOP_LOCK_S;
  let currentLeverAngle = 0;
  let pressPhase = 0;
  let returningToLock = false;

  // 1. Massive Luxury Obsidian-Steel Base Frame (1.56m W × 2.2m L × 1.55m H)
  for (const side of [-1, 1] as const) {
    const fx = side * 0.45;

    // Full-length beveled ground rail
    const floorRail = new THREE.Mesh(
      createBeveledBox(0.095, 0.08, 2.12, 0.018, 0.006),
      materials.obsidianSteel
    );
    floorRail.position.set(fx, 0.048, -0.02);
    root.add(floorRail);

    // Rubber floor pads
    for (const fz of [-1.02, 0.0, 0.98]) {
      const pad = new THREE.Mesh(
        createBeveledBox(0.125, 0.016, 0.14, 0.012, 0.003),
        materials.rubberGrip
      );
      pad.position.set(fx, 0.008, fz);
      root.add(pad);
    }

    // Front tall structural tower upright supporting the high (-Z) end of the 45° rails
    const frontPost = new THREE.Mesh(
      createBeveledBox(0.095, 1.38, 0.11, 0.018, 0.006),
      materials.obsidianSteel
    );
    frontPost.position.set(fx, 0.74, -0.96);
    root.add(frontPost);

    // Diagonal gusset strut reinforcing the 45° bed
    const midStrut = createTubeStrut(
      [
        [fx, 0.08, -0.52],
        [fx, 0.56, -0.52],
        [fx, 0.94, -0.54]
      ],
      0.036,
      materials.obsidianSteel,
      12,
      10
    );
    root.add(midStrut);

    // Heavy 45° inclined outer structural side beam
    const sideBeam = new THREE.Mesh(
      createBeveledBox(0.078, RAIL_LEN + 0.08, 0.095, 0.016, 0.005),
      materials.obsidianSteel
    );
    sideBeam.position.set(
      fx,
      ORIGIN_Y + (RAIL_LEN / 2) * SIN45 - 0.04,
      ORIGIN_Z - (RAIL_LEN / 2) * COS45 - 0.04
    );
    sideBeam.rotation.x = -ANGLE;
    root.add(sideBeam);

    // Brushed titanium accent gusset plate on front upright
    const gussetPlate = new THREE.Mesh(
      createBeveledBox(0.018, 0.28, 0.24, 0.014, 0.004),
      materials.brushedTitanium
    );
    gussetPlate.position.set(fx + side * 0.048, 1.24, -0.91);
    root.add(gussetPlate);

    // 2. Gleaming Chrome 45° Linear Guide Shaft (x = ±0.34m)
    const guideRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, RAIL_LEN, 20),
      materials.chromePolished
    );
    guideRail.position.set(
      side * RAIL_X,
      ORIGIN_Y + (RAIL_LEN / 2) * SIN45,
      ORIGIN_Z - (RAIL_LEN / 2) * COS45
    );
    guideRail.rotation.x = -ANGLE;
    root.add(guideRail);

    // Dual Heavy Rubber Bottom Bumper Stops fitted over lower chrome rails
    const bumperGroup = new THREE.Group();
    const bumperS = 0.09;
    bumperGroup.position.set(
      side * RAIL_X,
      ORIGIN_Y + bumperS * SIN45,
      ORIGIN_Z - bumperS * COS45
    );
    bumperGroup.rotation.x = -ANGLE;

    const bumperBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.045, 0.032, 18),
      materials.champagneBrass
    );
    bumperGroup.add(bumperBase);

    const rubberStop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.048, 0.095, 18),
      materials.rubberGrip
    );
    rubberStop.position.y = 0.062;
    bumperGroup.add(rubberStop);
    root.add(bumperGroup);

    // Spare 20kg plate storage peg on lower front tower (clear of sled travel)
    const sparePeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.16, 14),
      materials.chromePolished
    );
    sparePeg.rotation.z = Math.PI / 2;
    sparePeg.position.set(fx + side * 0.11, 0.28, -0.94);
    root.add(sparePeg);
    const sparePlate = createOlympicPlate(10, materials);
    sparePlate.position.set(fx + side * 0.12, 0.28, -0.94);
    root.add(sparePlate);
  }

  // Structural cross-beams (front base, top 45° rail bridge, rear seat bridge)
  const frontCross = new THREE.Mesh(
    createBeveledBox(0.98, 0.08, 0.11, 0.014, 0.005),
    materials.obsidianSteel
  );
  frontCross.position.set(0, 0.048, -0.96);
  root.add(frontCross);

  const rearCross = new THREE.Mesh(
    createBeveledBox(0.98, 0.08, 0.11, 0.014, 0.005),
    materials.obsidianSteel
  );
  rearCross.position.set(0, 0.048, 0.96);
  root.add(rearCross);

  const topRailBridge = new THREE.Mesh(
    createBeveledBox(1.02, 0.11, 0.14, 0.02, 0.006),
    materials.obsidianSteel
  );
  topRailBridge.position.set(0, ORIGIN_Y + RAIL_LEN * SIN45, ORIGIN_Z - RAIL_LEN * COS45);
  root.add(topRailBridge);

  // Front luxury AURA badge facing North (-Z)
  const lpSignTex = materials.createSignTexture('AURA', '45° LINEAR LEG PRESS', {
    bg: '#12151c',
    fg: '#f8e6c6',
    accent: '#e8c28a',
    w: 512,
    h: 128
  });
  const lpBadge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.12),
    new THREE.MeshStandardMaterial({
      map: lpSignTex,
      emissive: '#ffcf91',
      emissiveMap: lpSignTex,
      emissiveIntensity: 0.65,
      roughness: 0.28,
      metalness: 0.42
    })
  );
  lpBadge.position.set(0, ORIGIN_Y + RAIL_LEN * SIN45, ORIGIN_Z - RAIL_LEN * COS45 - 0.074);
  lpBadge.rotation.y = Math.PI;
  root.add(lpBadge);

  // 3. Contoured Stitched-Leather Cockpit (Seat Cushion, Angled Backrest, Separate Headrest Bolster)
  const seatSupport = new THREE.Mesh(
    createBeveledBox(0.32, 0.29, 0.52, 0.018, 0.006),
    materials.obsidianSteel
  );
  seatSupport.position.set(0, 0.21, 0.56);
  root.add(seatSupport);

  const seatPad = createErgonomicPad(0.46, 0.088, 0.38, materials.stitchedLeather);
  seatPad.position.set(0, 0.38, 0.43);
  seatPad.rotation.x = -0.18;
  root.add(seatPad);

  // Angled backrest structural spine + brushed-titanium recline ladder
  const backrestSpine = new THREE.Mesh(
    createBeveledBox(0.16, 0.84, 0.055, 0.014, 0.005),
    materials.obsidianSteel
  );
  backrestSpine.position.set(0, 0.68, 0.84);
  backrestSpine.rotation.x = 0.68; // Reclined parallel to backrestPad
  root.add(backrestSpine);

  const reclineBrace = createTubeStrut(
    [
      [0, 0.08, 0.96],
      [0, 0.44, 0.93],
      [0, 0.78, 0.88]
    ],
    0.028,
    materials.brushedTitanium,
    12,
    10
  );
  root.add(reclineBrace);

  // Contoured stitched-leather backrest
  const backrestPad = createErgonomicPad(0.48, 0.092, 0.72, materials.stitchedLeather);
  backrestPad.position.set(0, 0.7, 0.765);
  backrestPad.rotation.x = -Math.PI / 2 + 0.68;
  root.add(backrestPad);

  // Separate ergonomic stitched-leather headrest bolster
  const headrestPad = createErgonomicPad(0.32, 0.092, 0.19, materials.stitchedLeather);
  headrestPad.position.set(0, 1.06, 1.045);
  headrestPad.rotation.x = -Math.PI / 2 + 0.56;
  root.add(headrestPad);

  const headrestTrim = new THREE.Mesh(
    createBeveledBox(0.28, 0.016, 0.02, 0.005, 0.002),
    materials.champagneBrass
  );
  headrestTrim.position.set(0, 0.97, 0.99);
  root.add(headrestTrim);

  // 4. Twin Side Handgrips + Pivoting Anodized-Red Mechanical Safety Stop Levers
  // Real 45° torsion-shaft safety stops: lower palm levers sit beside the user's hips,
  // upper mechanical catch lugs sit directly underneath the sled's stop tabs at TOP_LOCK_S!
  const safetyLevers: { side: -1 | 1; shaft: THREE.Group }[] = [];

  for (const side of [-1, 1] as const) {
    // Fixed ergonomic side handgrip flanking the seat
    const gripBracket = createTubeStrut(
      [
        [side * 0.43, 0.08, 0.54],
        [side * 0.37, 0.38, 0.52],
        [side * 0.36, 0.46, 0.42]
      ],
      0.018,
      materials.obsidianSteel,
      10,
      8
    );
    root.add(gripBracket);

    const handGrip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017, 0.017, 0.2, 16),
      materials.knurledChrome
    );
    handGrip.rotation.x = Math.PI / 2 - 0.15;
    handGrip.position.set(side * 0.36, 0.46, 0.42);
    root.add(handGrip);

    // 45°-aligned bearing carrier anchored on the main frame (mid-rail s = 0.56)
    const shaftMount = new THREE.Group();
    const mountS = 0.56;
    shaftMount.position.set(
      side * 0.4,
      ORIGIN_Y + mountS * SIN45,
      ORIGIN_Z - mountS * COS45
    );
    shaftMount.rotation.x = -ANGLE; // Local +Y aligns strictly along 45° guide rails!

    // Twin stationary champagne-brass pillow-block bearings
    for (const by of [-0.34, 0.34]) {
      const bearing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, 0.036, 14),
        materials.champagneBrass
      );
      bearing.position.y = by;
      shaftMount.add(bearing);
    }

    // Rotating torsion shaft assembly (spins around local Y to swing handles & catch lugs outward!)
    const shaft = new THREE.Group();
    const torsionRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.013, 0.013, 0.74, 14),
      materials.anodizedRed
    );
    shaft.add(torsionRod);

    // Lower ergonomic anodized-red palm lever rising right beside the user's hips (s = 0.26)
    const redHandleArm = createTubeStrut(
      [
        [0, -0.3, 0],
        [side * 0.015, -0.3, 0.1],
        [side * 0.02, -0.28, 0.18]
      ],
      0.014,
      materials.anodizedRed,
      10,
      10
    );
    shaft.add(redHandleArm);

    const redGrip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.11, 14),
      materials.anodizedRed
    );
    redGrip.position.set(side * 0.02, -0.28, 0.185);
    shaft.add(redGrip);

    const redGripCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.0185, 10, 8),
      materials.champagneBrass
    );
    redGripCap.position.set(side * 0.02, -0.225, 0.185);
    shaft.add(redGripCap);

    // Upper mechanical stop catch lug at s = 0.92 (cradles directly under sled catchTab at s = 0.96!)
    const catchLug = new THREE.Mesh(
      createBeveledBox(0.085, 0.052, 0.044, 0.008, 0.003),
      materials.anodizedRed
    );
    catchLug.position.set(-side * 0.048, 0.36, 0.016);
    shaft.add(catchLug);

    const catchPad = new THREE.Mesh(
      createBeveledBox(0.048, 0.016, 0.042, 0.004, 0.002),
      materials.brushedTitanium
    );
    catchPad.position.set(-side * 0.055, 0.39, 0.016);
    shaft.add(catchPad);

    shaftMount.add(shaft);
    root.add(shaftMount);
    safetyLevers.push({ side, shaft });
  }

  // 5. Heavy 45° Sliding Sled Carriage
  const sledGroup = new THREE.Group();
  sledGroup.rotation.x = -ANGLE; // Local +Y = up 45° rails (-Z, +Y); local +Z = up-south toward user's feet
  root.add(sledGroup);

  // Twin linear bearing carrier blocks hugging the 45° chrome guide shafts
  for (const side of [-1, 1] as const) {
    const bearingHousing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 0.38, 18),
      materials.obsidianSteel
    );
    bearingHousing.position.set(side * RAIL_X, 0.18, 0);
    sledGroup.add(bearingHousing);

    for (const by of [-0.01, 0.37]) {
      const wiper = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.042, 0.018, 18),
        materials.champagneBrass
      );
      wiper.position.set(side * RAIL_X, by, 0);
      sledGroup.add(wiper);
    }

    // Sculpted Brushed Titanium Side Rails flanking the heavy sled
    const sledSideRail = new THREE.Mesh(
      createBeveledBox(0.036, 0.48, 0.32, 0.022, 0.006),
      materials.brushedTitanium
    );
    sledSideRail.position.set(side * 0.415, 0.2, 0.18);
    sledGroup.add(sledSideRail);

    // Steel catch tab underneath sled that rests directly on the anodized-red catch lug at TOP_LOCK_S
    const catchTab = new THREE.Mesh(
      createBeveledBox(0.048, 0.045, 0.046, 0.006, 0.002),
      materials.obsidianSteel
    );
    catchTab.position.set(side * 0.345, 0.015, 0.016);
    sledGroup.add(catchTab);
  }

  // Heavy structural sled backing cross-chassis
  const sledChassis = new THREE.Mesh(
    createBeveledBox(0.84, 0.12, 0.12, 0.018, 0.006),
    materials.obsidianSteel
  );
  sledChassis.position.set(0, 0.18, 0.06);
  sledGroup.add(sledChassis);

  // Oversized Anti-Slip Angled Footplate with procedural brushed diamond-tread CanvasTexture
  // Local -Y face points directly down the 45° rails into the seated user's feet!
  const footplateBacking = new THREE.Mesh(
    createBeveledBox(0.86, 0.042, 0.62, 0.028, 0.008),
    materials.obsidianSteel
  );
  footplateBacking.position.set(0, 0.04, 0.29);
  sledGroup.add(footplateBacking);

  const footplateTread = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 0.014, 0.56),
    diamondTreadMat
  );
  footplateTread.position.set(0, 0.014, 0.29);
  sledGroup.add(footplateTread);

  // Champagne-brass lower heel safety lip + upper chrome assist bar on footplate
  const heelLip = new THREE.Mesh(
    createBeveledBox(0.82, 0.026, 0.028, 0.006, 0.003),
    materials.champagneBrass
  );
  heelLip.position.set(0, 0.005, 0.0);
  sledGroup.add(heelLip);

  const topGrabBar = createTubeStrut(
    [
      [-0.36, 0.04, 0.59],
      [-0.36, 0.09, 0.65],
      [0.36, 0.09, 0.65],
      [0.36, 0.04, 0.59]
    ],
    0.014,
    materials.chromePolished,
    18,
    10
  );
  sledGroup.add(topGrabBar);

  // 6. Twin Lateral Chrome Plate-Loading Horns + Dynamically Loadable Pairs of 20kg Blue Plates
  const MAX_PAIRS = 7; // 7 pairs × 40kg = 280kg!
  const PLATE_W = 0.052;
  const hornPlatesLeft: THREE.Group[] = [];
  const hornPlatesRight: THREE.Group[] = [];
  const hornCollars: { side: -1 | 1; mesh: THREE.Group }[] = [];

  for (const side of [-1, 1] as const) {
    const hornY = 0.28;
    const hornZ = 0.14;

    const hornBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.03, 18),
      materials.champagneBrass
    );
    hornBase.rotation.z = Math.PI / 2;
    hornBase.position.set(side * 0.435, hornY, hornZ);
    sledGroup.add(hornBase);

    const horn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.42, 20),
      materials.chromePolished
    );
    horn.rotation.z = Math.PI / 2;
    horn.position.set(side * 0.645, hornY, hornZ);
    sledGroup.add(horn);

    const hornCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.023, 0.023, 0.01, 16),
      materials.champagneBrass
    );
    hornCap.rotation.z = Math.PI / 2;
    hornCap.position.set(side * 0.858, hornY, hornZ);
    sledGroup.add(hornCap);

    // Pre-build 7 blue 20kg competition bumper plates per horn (zero runtime allocation)
    const targetList = side === -1 ? hornPlatesLeft : hornPlatesRight;
    for (let i = 0; i < MAX_PAIRS; i++) {
      const plate = createOlympicPlate(20, materials);
      plate.position.set(side * (0.456 + i * (PLATE_W + 0.002) + PLATE_W / 2), hornY, hornZ);
      sledGroup.add(plate);
      targetList.push(plate);
    }

    // Sliding anodized-red quick-lock collar
    const collar = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.028, 16),
      materials.anodizedRed
    );
    ring.rotation.z = Math.PI / 2;
    collar.add(ring);
    collar.position.set(side * 0.65, hornY, hornZ);
    sledGroup.add(collar);
    hornCollars.push({ side, mesh: collar });
  }

  const applyLegPressWeight = (kg: number) => {
    const pairs = THREE.MathUtils.clamp(Math.round(kg / 40), 1, MAX_PAIRS);
    for (let i = 0; i < MAX_PAIRS; i++) {
      const vis = i < pairs;
      hornPlatesLeft[i].visible = vis;
      hornPlatesRight[i].visible = vis;
    }
    const collarX = 0.456 + pairs * (PLATE_W + 0.002) + 0.018;
    for (const c of hornCollars) {
      c.mesh.position.x = c.side * collarX;
    }
  };
  applyLegPressWeight(weightKg);

  const updateLegPressKinematics = (dt: number) => {
    if (running) {
      returningToLock = false;
      // Step 1: Rotate anodized-red safety stop levers smoothly outward to disengage
      currentLeverAngle = THREE.MathUtils.lerp(
        currentLeverAngle,
        LEVER_OPEN_ANGLE,
        Math.min(1, dt * 10)
      );
      if (Math.abs(LEVER_OPEN_ANGLE - currentLeverAngle) < 0.05) {
        currentLeverAngle = LEVER_OPEN_ANGLE;
        pressPhase += dt * 1.85;
        const rep = 0.5 - 0.5 * Math.cos(pressPhase);
        const smoothRep = Math.pow(rep, 0.94);
        currentS = THREE.MathUtils.lerp(TOP_LOCK_S, BOTTOM_PRESS_S, smoothRep);
      }
    } else if (returningToLock) {
      // Press loaded sled smoothly back to top lockout before re-engaging safety levers
      const diff = TOP_LOCK_S - currentS;
      currentS += diff * Math.min(1, dt * 6.5);
      if (Math.abs(diff) < 0.008) {
        currentS = TOP_LOCK_S;
        returningToLock = false;
        pressPhase = 0;
        audio.playPinClick();
      }
    } else {
      // Re-engage red safety stop levers inward
      currentS = THREE.MathUtils.lerp(currentS, TOP_LOCK_S, Math.min(1, dt * 8));
      currentLeverAngle = THREE.MathUtils.lerp(currentLeverAngle, 0, Math.min(1, dt * 10));
    }

    // Apply pivoting safety stop torsion shaft rotation outward (both palm handles & catch lugs swing clear!)
    for (const lev of safetyLevers) {
      lev.shaft.rotation.y = lev.side * currentLeverAngle;
    }

    // Position heavy 45° sled carriage along the twin chrome guide shafts
    sledGroup.position.set(
      0,
      ORIGIN_Y + currentS * SIN45,
      ORIGIN_Z - currentS * COS45
    );
  };

  updateLegPressKinematics(1);

  parent.add(root);

  ctx.registerCollider({
    minX: cfg.x - 0.8,
    maxX: cfg.x + 0.8,
    minZ: cfg.z - 1.1,
    maxZ: cfg.z + 1.1
  });
  ctx.registerAO({
    x: cfg.x,
    z: cfg.z,
    w: 1.66,
    d: 2.32,
    strength: 0.68,
    blur: 18
  });

  ctx.registerInteractive({
    id: 'leg-press',
    name: '45° 线性倒蹬机',
    zone: '绳索力量区',
    description: '重型45°双铬线性导轨滑车、拉丝菱形防滑踏板、阳极红安全止位拨杆与最高280kg蓝片挂载。',
    object: root,
    focusPosition: new THREE.Vector3(cfg.x + 2.42, 1.44, cfg.z - 0.92),
    focusTarget: new THREE.Vector3(cfg.x, 0.78, cfg.z),
    getControls: (): EquipmentControl[] => [
      {
        type: 'toggle',
        key: 'running',
        label: '倒蹬演示',
        activeLabel: '停止倒蹬演示',
        value: running
      },
      {
        type: 'slider',
        key: 'weight',
        label: '负重',
        min: 40,
        max: 280,
        step: 40,
        unit: ' kg',
        value: weightKg
      }
    ],
    onControlChange: (key, value) => {
      if (key === 'running' && typeof value === 'boolean') {
        running = value;
        if (running) {
          returningToLock = false;
          audio.playPinClick();
        } else {
          returningToLock = true;
        }
      } else if (key === 'weight' && typeof value === 'number') {
        weightKg = value;
        applyLegPressWeight(weightKg);
        audio.playPlateClink();
      }
    },
    onQuickInteract: () => {
      audio.playPlateClink();
    },
    update: (dt) => {
      updateLegPressKinematics(dt);
    }
  });
}
