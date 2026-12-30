import * as THREE from 'three';
import { LAYOUT } from '../../core/floorplan';
import type { EquipmentControl, SceneContext } from '../../core/types';
import {
  createBeveledBox,
  createErgonomicPad,
  createTubeStrut,
  enableShadows
} from '../../materials/geometryHelpers';
import type { MaterialLibrary } from '../../materials/materialFactory';

// ============================================================================
// Shared Procedural Canvas & CAD Utility Helpers
// ============================================================================

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function createOledScreenMaterial(tex: THREE.CanvasTexture): THREE.MeshStandardMaterial {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.88,
    roughness: 0.68,
    metalness: 0.02,
    envMapIntensity: 0.14
  });
}

/** Creates an insulated luxury AURA hydration bottle via LatheGeometry */
function createLuxuryBottle(materials: MaterialLibrary, bodyColor = '#171920'): THREE.Group {
  const bottle = new THREE.Group();
  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.032, 0.0),
    new THREE.Vector2(0.036, 0.012),
    new THREE.Vector2(0.036, 0.155),
    new THREE.Vector2(0.033, 0.175),
    new THREE.Vector2(0.023, 0.195),
    new THREE.Vector2(0.023, 0.212),
    new THREE.Vector2(0.0, 0.212)
  ];
  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    roughness: 0.32,
    metalness: 0.55
  });
  const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 22), bodyMat);
  bottle.add(body);

  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0255, 0.0255, 0.014, 18),
    materials.champagneBrass
  );
  collar.position.y = 0.205;
  bottle.add(collar);

  const lid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.025, 0.022, 18),
    materials.matteBlackMetal
  );
  lid.position.y = 0.222;
  bottle.add(lid);

  const spout = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.011, 0.014, 12),
    materials.rubberGrip
  );
  spout.position.y = 0.238;
  bottle.add(spout);

  return bottle;
}

/** Creates a procedural running belt texture with dark woven tread & champagne alignment chevrons */
function createRunningBeltTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#17191e';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle deterministic woven ballistic grain
  let seed = 7919;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 6200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 18 + Math.floor(rand() * 20);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, y, 2, 3);
  }

  // Horizontal micro-traction slat ribs
  for (let y = 0; y < 512; y += 8) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.032)';
    ctx.fillRect(0, y, 512, 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(0, y + 4, 512, 2);
  }

  // Crisp champagne side safety alignment pinstripes
  ctx.fillStyle = 'rgba(216, 180, 124, 0.42)';
  ctx.fillRect(28, 0, 5, 512);
  ctx.fillRect(479, 0, 5, 512);

  // Subtle center alignment chevrons (point toward +Z front, i.e., +Y on canvas)
  ctx.strokeStyle = 'rgba(216, 180, 124, 0.34)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let y = 64; y < 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(212, y - 18);
    ctx.lineTo(256, y + 14);
    ctx.lineTo(300, y - 18);
    ctx.stroke();

    // Inner micro-dot
    ctx.fillStyle = 'rgba(216, 180, 124, 0.25)';
    ctx.beginPath();
    ctx.arc(256, y - 22, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Creates a procedural steel roller-chain link texture for the Air Rower */
function createChainTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 128);
  ctx.fillStyle = '#14161c';
  ctx.fillRect(0, 0, 64, 128);

  for (let y = 0; y < 128; y += 16) {
    // Outer link plates
    ctx.fillStyle = '#aeb6c4';
    ctx.fillRect(14, y + 2, 10, 12);
    ctx.fillRect(40, y + 2, 10, 12);
    // Roller pin
    ctx.fillStyle = '#dde3ee';
    ctx.fillRect(24, y + 5, 16, 6);
    // Shadow gap
    ctx.fillStyle = '#0c0d11';
    ctx.fillRect(24, y + 12, 16, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Creates a perforated metal mesh texture with alpha holes for the Air Rower fan cage */
function createPerforatedCageTexture(): { map: THREE.CanvasTexture; alphaMap: THREE.CanvasTexture } {
  const [colC, colCtx] = makeCanvas(256, 256);
  const [alpC, alpCtx] = makeCanvas(256, 256);

  colCtx.fillStyle = '#252933';
  colCtx.fillRect(0, 0, 256, 256);
  alpCtx.fillStyle = '#ffffff';
  alpCtx.fillRect(0, 0, 256, 256);

  // Subtle metallic grid highlight
  colCtx.strokeStyle = 'rgba(180, 190, 210, 0.22)';
  colCtx.lineWidth = 1.5;

  const step = 16;
  for (let row = 0; row < 256 / step; row++) {
    for (let col = 0; col < 256 / step; col++) {
      const cx = col * step + (row % 2 === 0 ? 4 : 12);
      const cy = row * step + 8;
      alpCtx.fillStyle = '#000000';
      alpCtx.beginPath();
      alpCtx.arc(cx, cy, 5.2, 0, Math.PI * 2);
      alpCtx.fill();

      colCtx.beginPath();
      colCtx.arc(cx, cy, 5.6, 0, Math.PI * 2);
      colCtx.stroke();
    }
  }

  const map = new THREE.CanvasTexture(colC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 3);
  map.colorSpace = THREE.SRGBColorSpace;

  const alphaMap = new THREE.CanvasTexture(alpC);
  alphaMap.wrapS = THREE.RepeatWrapping;
  alphaMap.wrapT = THREE.RepeatWrapping;
  alphaMap.repeat.set(3, 3);

  return { map, alphaMap };
}

/** Creates a 1-10 damper scale decal for the Air Rower housing */
function createDamperScaleTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  ctx.fillStyle = '#181b22';
  ctx.beginPath();
  ctx.arc(128, 128, 118, -Math.PI * 0.42, Math.PI * 0.42);
  ctx.arc(128, 128, 72, Math.PI * 0.42, -Math.PI * 0.42, true);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#d8b47c';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 18px "Segoe UI", sans-serif';

  for (let d = 1; d <= 10; d++) {
    const t = (d - 1) / 9;
    const angle = -Math.PI * 0.35 + t * Math.PI * 0.7;
    const tx = 128 + Math.cos(angle) * 96;
    const ty = 128 + Math.sin(angle) * 96;
    ctx.fillStyle = d >= 8 ? '#ff6470' : '#f2ede4';
    ctx.fillText(String(d), tx, ty);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ============================================================================
// 1 & 2. Luxury Commercial Treadmill (Technogym Artis Run Inspired)
// ============================================================================

interface TreadmillConfig {
  id: string;
  unitNumber: number;
  x: number;
  z: number;
  rotY: number;
  initialRunning: boolean;
  initialSpeed: number;
  initialIncline: number;
  focusPosition: THREE.Vector3;
  focusTarget: THREE.Vector3;
}

function buildTreadmill(
  ctx: SceneContext,
  parent: THREE.Group,
  cfg: TreadmillConfig
): void {
  const { materials, audio } = ctx;
  const root = new THREE.Group();
  root.position.set(cfg.x, 0, cfg.z);
  root.rotation.y = cfg.rotY;
  root.name = cfg.id;

  // --- State ---
  let running = cfg.initialRunning;
  let speedKmh = cfg.initialSpeed;
  let targetIncline = cfg.initialIncline;
  let currentIncline = cfg.initialIncline;
  let distanceKm = cfg.initialRunning ? 1.42 : 0.0;
  let calories = cfg.initialRunning ? 118 : 0;
  let beltSpeedCur = cfg.initialRunning ? cfg.initialSpeed : 0;
  let ecgPhase = cfg.unitNumber * 2.1;
  let screenTimer = 0;

  // --- Stationary Lower Base Chassis (resting strictly on y = 0) ---
  // Left & Right heavy sculpted base side beams
  for (const side of [-1, 1]) {
    const baseBeam = new THREE.Mesh(
      createBeveledBox(0.068, 0.072, 1.88, 0.018, 0.008),
      materials.obsidianSteel
    );
    baseBeam.position.set(side * 0.435, 0.056, -0.02);
    root.add(baseBeam);

    // Recessed champagne brass signature side trim along base
    const brassStrip = new THREE.Mesh(
      createBeveledBox(0.01, 0.016, 1.62, 0.004, 0.002),
      materials.champagneBrass
    );
    brassStrip.position.set(side * 0.468, 0.056, -0.02);
    root.add(brassStrip);

    // Rear rubber leveling foot pad (bottom strictly at y = 0)
    const rearFoot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.05, 0.026, 20),
      materials.rubberGrip
    );
    rearFoot.position.set(side * 0.41, 0.013, -0.90);
    root.add(rearFoot);

    // Front rubber stabilizer pad (bottom strictly at y = 0)
    const frontFoot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.048, 0.026, 20),
      materials.rubberGrip
    );
    frontFoot.position.set(side * 0.41, 0.013, 0.80);
    root.add(frontFoot);

    // Front polyurethane transport wheel (bottom touches y = 0)
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.032, 20),
      materials.rubberGrip
    );
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(side * 0.34, 0.042, 0.94);
    root.add(wheel);

    const wheelHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.036, 14),
      materials.brushedTitanium
    );
    wheelHub.rotation.z = Math.PI / 2;
    wheelHub.position.set(side * 0.34, 0.042, 0.94);
    root.add(wheelHub);

    // Rear hinge clevis upright supporting deckPivot
    const hingeBracket = new THREE.Mesh(
      createBeveledBox(0.056, 0.16, 0.09, 0.014, 0.006),
      materials.matteBlackMetal
    );
    hingeBracket.position.set(side * 0.42, 0.13, -0.88);
    root.add(hingeBracket);

    const hingeBolt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.072, 16),
      materials.chromePolished
    );
    hingeBolt.rotation.z = Math.PI / 2;
    hingeBolt.position.set(side * 0.42, 0.175, -0.88);
    root.add(hingeBolt);
  }

  // Cross-tie beams (front stabilizer + hydraulic actuator anchor beam)
  const frontCross = new THREE.Mesh(
    createBeveledBox(0.84, 0.058, 0.12, 0.014, 0.007),
    materials.obsidianSteel
  );
  frontCross.position.set(0, 0.052, 0.84);
  root.add(frontCross);

  const actuatorCross = new THREE.Mesh(
    createBeveledBox(0.82, 0.048, 0.09, 0.012, 0.006),
    materials.matteBlackMetal
  );
  actuatorCross.position.set(0, 0.048, 0.22);
  root.add(actuatorCross);

  // Subtle architectural under-chassis warm ambient LED strip
  const underLed = new THREE.Mesh(
    createBeveledBox(0.56, 0.01, 0.016, 0.003, 0.002),
    materials.ledWarm
  );
  underLed.position.set(0, 0.036, 0.905);
  root.add(underLed);

  // --- Articulated Incline Deck (pivots at rear axle z = -0.88, y = 0.175) ---
  const deckPivot = new THREE.Group();
  deckPivot.position.set(0, 0.175, -0.88);
  root.add(deckPivot);

  // Main deck chassis structural bed (local z = 0..1.74)
  const deckCore = new THREE.Mesh(
    createBeveledBox(0.76, 0.088, 1.72, 0.02, 0.01),
    materials.obsidianSteel
  );
  deckCore.position.set(0, 0.004, 0.86);
  deckPivot.add(deckCore);

  // Brushed titanium side footrails with anti-slip rubber traction strips & amber safety line
  for (const side of [-1, 1]) {
    const footrail = new THREE.Mesh(
      createBeveledBox(0.105, 0.032, 1.54, 0.012, 0.005),
      materials.brushedTitanium
    );
    footrail.position.set(side * 0.34, 0.044, 0.78);
    deckPivot.add(footrail);

    const rubberTread = new THREE.Mesh(
      createBeveledBox(0.068, 0.01, 1.46, 0.006, 0.002),
      materials.rubberGrip
    );
    rubberTread.position.set(side * 0.345, 0.061, 0.78);
    deckPivot.add(rubberTread);

    // Subtle champagne edge trim along deck outer flank
    const deckAccent = new THREE.Mesh(
      createBeveledBox(0.008, 0.012, 1.52, 0.003, 0.002),
      materials.champagneBrass
    );
    deckAccent.position.set(side * 0.386, 0.018, 0.78);
    deckPivot.add(deckAccent);

    // Elastomer shock-absorber suspension pucks visible beneath side rail
    for (const lz of [0.34, 0.74, 1.14]) {
      const puck = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, 0.026, 14),
        materials.anodizedRed
      );
      puck.position.set(side * 0.33, -0.046, lz);
      deckPivot.add(puck);
    }
  }

  // Running Belt (scrolling procedural CanvasTexture)
  const beltTex = createRunningBeltTexture();
  const beltMat = new THREE.MeshStandardMaterial({
    map: beltTex,
    roughness: 0.84,
    metalness: 0.06
  });
  const beltGeo = new THREE.PlaneGeometry(0.555, 1.52);
  beltGeo.rotateX(-Math.PI / 2);
  const beltMesh = new THREE.Mesh(beltGeo, beltMat);
  beltMesh.position.set(0, 0.056, 0.77);
  deckPivot.add(beltMesh);

  // Rear exposed drive/idler steel roller (rotates visually with belt speed)
  const rearRoller = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.036, 0.56, 20),
    materials.brushedTitanium
  );
  rearRoller.rotation.z = Math.PI / 2;
  rearRoller.position.set(0, 0.02, 0.02);
  deckPivot.add(rearRoller);

  // Rear sculpted end caps with chrome tension adjustment bolts
  for (const side of [-1, 1]) {
    const endCap = new THREE.Mesh(
      createBeveledBox(0.112, 0.095, 0.13, 0.022, 0.01),
      materials.matteBlackMetal
    );
    endCap.position.set(side * 0.342, 0.012, 0.01);
    deckPivot.add(endCap);

    const tensionBolt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, 0.025, 12),
      materials.chromePolished
    );
    tensionBolt.rotation.x = Math.PI / 2;
    tensionBolt.position.set(side * 0.342, 0.018, -0.052);
    deckPivot.add(tensionBolt);
  }

  // Sculpted Front Motor Hood (rides cleanly on deckPivot inside stationary uprights)
  const motorHood = new THREE.Mesh(
    createBeveledBox(0.76, 0.14, 0.34, 0.032, 0.016),
    materials.obsidianSteel
  );
  motorHood.position.set(0, 0.058, 1.66);
  deckPivot.add(motorHood);

  const hoodTopTrim = new THREE.Mesh(
    createBeveledBox(0.62, 0.018, 0.22, 0.016, 0.005),
    materials.brushedTitanium
  );
  hoodTopTrim.position.set(0, 0.13, 1.67);
  deckPivot.add(hoodTopTrim);

  // Cooling vent louvers across motor hood
  for (let i = 0; i < 4; i++) {
    const louver = new THREE.Mesh(
      createBeveledBox(0.46, 0.008, 0.014, 0.003, 0.001),
      materials.matteBlackMetal
    );
    louver.position.set(0, 0.141, 1.60 + i * 0.042);
    deckPivot.add(louver);
  }

  const hoodBrassBar = new THREE.Mesh(
    createBeveledBox(0.48, 0.012, 0.012, 0.003, 0.002),
    materials.champagneBrass
  );
  hoodBrassBar.position.set(0, 0.092, 1.832);
  deckPivot.add(hoodBrassBar);

  // --- Twin Visible Chrome Hydraulic Incline Actuators (dynamically coupled) ---
  interface HydraulicActuator {
    baseAnchor: THREE.Vector3;
    deckLocalAnchor: THREE.Vector3;
    barrelPivot: THREE.Group;
    pistonRod: THREE.Mesh;
  }

  const actuators: HydraulicActuator[] = [];
  for (const side of [-1, 1]) {
    const baseAnchor = new THREE.Vector3(side * 0.24, 0.062, 0.22);
    const deckLocalAnchor = new THREE.Vector3(side * 0.24, -0.042, 1.50);

    const lowerClevis = new THREE.Mesh(
      createBeveledBox(0.048, 0.042, 0.048, 0.008, 0.004),
      materials.brushedTitanium
    );
    lowerClevis.position.copy(baseAnchor);
    root.add(lowerClevis);

    const upperClevis = new THREE.Mesh(
      createBeveledBox(0.046, 0.036, 0.046, 0.008, 0.004),
      materials.brushedTitanium
    );
    upperClevis.position.copy(deckLocalAnchor);
    deckPivot.add(upperClevis);

    // Diagonal hydraulic cylinder barrel + telescoping chrome piston aligned along local +Y
    const barrelPivot = new THREE.Group();
    barrelPivot.position.copy(baseAnchor);
    root.add(barrelPivot);

    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.023, 0.025, 0.21, 18),
      materials.obsidianSteel
    );
    barrel.position.y = 0.11;
    barrelPivot.add(barrel);

    const brassSeal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.018, 18),
      materials.champagneBrass
    );
    brassSeal.position.y = 0.22;
    barrelPivot.add(brassSeal);

    const pistonRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 1.0, 16),
      materials.chromePolished
    );
    barrelPivot.add(pistonRod);

    actuators.push({ baseAnchor, deckLocalAnchor, barrelPivot, pistonRod });
  }

  const tmpDeckTarget = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);

  const syncInclineKinematics = () => {
    const angleRad = Math.atan(currentIncline / 100);
    // Negative rotation.x lifts local +Z front of deck UPWARD
    deckPivot.rotation.x = -angleRad;
    deckPivot.updateMatrix();

    for (const act of actuators) {
      tmpDeckTarget.copy(act.deckLocalAnchor).applyMatrix4(deckPivot.matrix);
      tmpDir.subVectors(tmpDeckTarget, act.baseAnchor);
      const dist = Math.max(0.24, tmpDir.length());
      tmpDir.divideScalar(dist);
      act.barrelPivot.quaternion.setFromUnitVectors(upVec, tmpDir);

      // Chrome piston rod telescopes cleanly out of barrel seal to upper deck clevis
      const rodStart = 0.18;
      const rodLen = Math.max(0.08, dist - rodStart);
      act.pistonRod.scale.set(1, rodLen, 1);
      act.pistonRod.position.y = rodStart + rodLen * 0.5;
    }
  };
  syncInclineKinematics();

  // --- Sculpted Front Upright Console Masts & Curved Side Handrails ---
  for (const side of [-1, 1]) {
    // Swept sculptural upright mast (outer side of deck, zero clipping)
    const mastCurve = createTubeStrut(
      [
        [side * 0.435, 0.075, 0.78],
        [side * 0.435, 0.52, 0.75],
        [side * 0.425, 0.96, 0.67],
        [side * 0.395, 1.24, 0.63]
      ],
      0.036,
      materials.obsidianSteel,
      28,
      14
    );
    root.add(mastCurve);

    // Sculpted chamfered side blade fairing along mast
    const blade = new THREE.Mesh(
      createBeveledBox(0.032, 0.96, 0.11, 0.012, 0.005),
      materials.matteBlackMetal
    );
    blade.position.set(side * 0.435, 0.61, 0.735);
    blade.rotation.x = -0.14;
    root.add(blade);

    // Champagne brass accent strip running gracefully up the outer upright
    const brassMastStrip = createTubeStrut(
      [
        [side * 0.468, 0.16, 0.77],
        [side * 0.466, 0.62, 0.73],
        [side * 0.452, 1.06, 0.65]
      ],
      0.0065,
      materials.champagneBrass,
      20,
      8
    );
    root.add(brassMastStrip);

    // Twin swept curved tubular steel side handrails with rubber grip & chrome pulse sensors
    const handrail = createTubeStrut(
      [
        [side * 0.415, 1.05, 0.64],
        [side * 0.425, 1.01, 0.32],
        [side * 0.425, 0.95, -0.08],
        [side * 0.435, 0.76, -0.22],
        [side * 0.435, 0.08, -0.20]
      ],
      0.022,
      materials.obsidianSteel,
      32,
      12
    );
    root.add(handrail);

    // Molded ergonomic rubber handrail grip sleeve
    const gripSleeve = createTubeStrut(
      [
        [side * 0.424, 1.022, 0.44],
        [side * 0.425, 0.992, 0.22],
        [side * 0.425, 0.958, -0.02]
      ],
      0.0255,
      materials.rubberGrip,
      16,
      12
    );
    root.add(gripSleeve);

    // Polished chrome pulse sensor band on handrail
    const pulseRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0265, 0.0265, 0.09, 16),
      materials.chromePolished
    );
    pulseRing.rotation.x = Math.PI / 2 - 0.12;
    pulseRing.position.set(side * 0.425, 0.985, 0.16);
    root.add(pulseRing);

    // Tactile quick-adjust thumb toggle paddle (incline left / speed right)
    const paddle = new THREE.Mesh(
      createBeveledBox(0.024, 0.044, 0.068, 0.006, 0.003),
      materials.champagneBrass
    );
    paddle.position.set(side * 0.398, 1.02, 0.36);
    root.add(paddle);
  }

  // Central Front Grab Bar with Chrome Pulse Sensors & Red Safety Key
  const frontBar = createTubeStrut(
    [
      [-0.40, 1.06, 0.62],
      [-0.22, 1.05, 0.50],
      [0.0, 1.045, 0.47],
      [0.22, 1.05, 0.50],
      [0.40, 1.06, 0.62]
    ],
    0.021,
    materials.rubberGrip,
    24,
    12
  );
  root.add(frontBar);

  for (const sx of [-0.14, 0.14]) {
    const frontPulse = new THREE.Mesh(
      new THREE.CylinderGeometry(0.023, 0.023, 0.10, 16),
      materials.chromePolished
    );
    frontPulse.rotation.z = Math.PI / 2;
    frontPulse.position.set(sx, 1.048, 0.482);
    root.add(frontPulse);
  }

  // Red anodized emergency stop magnetic key
  const safetyClip = new THREE.Mesh(
    createBeveledBox(0.046, 0.022, 0.036, 0.005, 0.003),
    materials.anodizedRed
  );
  safetyClip.position.set(0, 1.062, 0.475);
  root.add(safetyClip);

  // Sculpted Console Bridge Deck (Bottle Holders + Wireless Phone Tray)
  const bridge = new THREE.Mesh(
    createBeveledBox(0.82, 0.068, 0.24, 0.024, 0.012),
    materials.obsidianSteel
  );
  bridge.position.set(0, 1.135, 0.62);
  bridge.rotation.x = -0.15;
  root.add(bridge);

  const trayPad = new THREE.Mesh(
    createBeveledBox(0.32, 0.012, 0.12, 0.01, 0.003),
    materials.rubberGrip
  );
  trayPad.position.set(0, 1.17, 0.60);
  trayPad.rotation.x = -0.15;
  root.add(trayPad);

  // Dual recessed cup/bottle holders + luxury bottle in right pocket
  for (const side of [-1, 1]) {
    const cupRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.048, 0.007, 10, 22),
      materials.brushedTitanium
    );
    cupRim.rotation.x = Math.PI / 2 - 0.15;
    cupRim.position.set(side * 0.285, 1.168, 0.61);
    root.add(cupRim);

    const cupWell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.04, 0.085, 18),
      materials.matteBlackMetal
    );
    cupWell.position.set(side * 0.285, 1.125, 0.615);
    root.add(cupWell);
  }
  const bottle = createLuxuryBottle(
    materials,
    cfg.unitNumber === 1 ? '#171920' : '#2a2e38'
  );
  bottle.position.set(0.285, 1.09, 0.615);
  root.add(bottle);

  // --- 22-inch Panoramic OLED Touchscreen Console (512x320 dynamic CanvasTexture) ---
  const consoleMount = new THREE.Group();
  consoleMount.position.set(0, 1.385, 0.65);
  // Tilted upward slightly toward runner looking down from eye height (~1.65m)
  consoleMount.rotation.x = 0.28;
  root.add(consoleMount);

  // Floating brushed titanium support neck
  const neck = new THREE.Mesh(
    createBeveledBox(0.24, 0.16, 0.055, 0.014, 0.007),
    materials.brushedTitanium
  );
  neck.position.set(0, -0.18, 0.03);
  consoleMount.add(neck);

  // Outer sculpted matte-black aluminum tablet bezel
  const bezel = new THREE.Mesh(
    createBeveledBox(0.585, 0.375, 0.032, 0.022, 0.01),
    materials.matteBlackMetal
  );
  consoleMount.add(bezel);

  // Champagne gold machined perimeter chamfer frame
  const goldTrim = new THREE.Mesh(
    createBeveledBox(0.592, 0.382, 0.016, 0.024, 0.005),
    materials.champagneBrass
  );
  goldTrim.position.z = 0.006;
  consoleMount.add(goldTrim);

  // Slim LED status indicator lightbar underneath console
  const statusBarMat = new THREE.MeshStandardMaterial({
    color: running ? '#c9ffe6' : '#ffe4b8',
    emissive: new THREE.Color(running ? '#2be896' : '#f2b262'),
    emissiveIntensity: 2.0,
    roughness: 0.2,
    toneMapped: false
  });
  const statusBar = new THREE.Mesh(
    createBeveledBox(0.26, 0.01, 0.014, 0.004, 0.002),
    statusBarMat
  );
  statusBar.position.set(0, -0.194, -0.008);
  consoleMount.add(statusBar);

  // Dynamic 512x320 OLED Canvas
  const [scrCanvas, scrCtx] = makeCanvas(512, 320);
  const scrTex = new THREE.CanvasTexture(scrCanvas);
  const scrMat = createOledScreenMaterial(scrTex);
  const scrMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.545, 0.338), scrMat);
  // Face -Z back toward the runner & gym interior!
  scrMesh.rotation.y = Math.PI;
  scrMesh.position.z = -0.0175;
  consoleMount.add(scrMesh);

  const renderTreadmillScreen = () => {
    const c = scrCtx;
    const W = 512;
    const H = 320;

    // Deep luxury obsidian OLED backdrop
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0a0d15');
    bg.addColorStop(1, '#101522');
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);

    // Subtle top champagne hairline
    c.fillStyle = 'rgba(216, 180, 124, 0.35)';
    c.fillRect(16, 44, W - 32, 1.5);

    // Brand header
    c.fillStyle = '#e8c28a';
    c.font = '700 18px "Segoe UI", sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(`AURA RUN  ·  0${cfg.unitNumber}`, 20, 24);

    // Status pill
    const pillColor = running ? '#2be896' : '#f2b262';
    drawRoundedRect(c, W - 122, 11, 102, 24, 12);
    c.fillStyle = running ? 'rgba(43, 232, 150, 0.16)' : 'rgba(242, 178, 98, 0.16)';
    c.fill();
    c.strokeStyle = pillColor;
    c.lineWidth = 1.4;
    c.stroke();
    c.fillStyle = pillColor;
    c.font = '700 12px "Segoe UI", sans-serif';
    c.textAlign = 'center';
    c.fillText(running ? '● RUNNING' : '● STANDBY', W - 71, 23.5);

    // Primary Telemetry Cards (Speed & Incline)
    drawRoundedRect(c, 18, 56, 152, 92, 12);
    c.fillStyle = 'rgba(255, 255, 255, 0.045)';
    c.fill();
    c.strokeStyle = 'rgba(232, 194, 138, 0.24)';
    c.lineWidth = 1;
    c.stroke();

    c.fillStyle = '#9aa6bf';
    c.font = '600 11px "Segoe UI", sans-serif';
    c.textAlign = 'left';
    c.fillText('SPEED', 30, 74);
    c.fillStyle = '#ffffff';
    c.font = '700 40px "Segoe UI", sans-serif';
    c.fillText(beltSpeedCur.toFixed(1), 30, 116);
    c.fillStyle = '#d8b47c';
    c.font = '600 13px "Segoe UI", sans-serif';
    c.fillText('km/h', 120, 124);

    drawRoundedRect(c, 180, 56, 140, 92, 12);
    c.fillStyle = 'rgba(255, 255, 255, 0.045)';
    c.fill();
    c.strokeStyle = 'rgba(232, 194, 138, 0.24)';
    c.stroke();

    c.fillStyle = '#9aa6bf';
    c.font = '600 11px "Segoe UI", sans-serif';
    c.fillText('INCLINE', 192, 74);
    c.fillStyle = '#ffffff';
    c.font = '700 38px "Segoe UI", sans-serif';
    c.fillText(currentIncline.toFixed(1), 192, 116);
    c.fillStyle = '#d8b47c';
    c.font = '600 15px "Segoe UI", sans-serif';
    c.fillText('%', 284, 122);

    // Secondary Telemetry Strip (Pace, Distance, Kcal)
    const paceMin = beltSpeedCur > 0.4 ? 60 / beltSpeedCur : 0;
    const pm = Math.floor(paceMin);
    const ps = Math.floor((paceMin - pm) * 60);
    const paceStr = beltSpeedCur > 0.4 ? `${pm}'${String(ps).padStart(2, '0')}"` : `--'--`;

    drawRoundedRect(c, 18, 158, 302, 54, 10);
    c.fillStyle = 'rgba(255, 255, 255, 0.035)';
    c.fill();

    const cols = [
      { label: 'PACE /KM', val: paceStr },
      { label: 'DISTANCE', val: `${distanceKm.toFixed(2)} km` },
      { label: 'ENERGY', val: `${Math.round(calories)} kcal` }
    ];
    cols.forEach((col, i) => {
      const cx = 30 + i * 100;
      c.fillStyle = '#7e8ba4';
      c.font = '600 10px "Segoe UI", sans-serif';
      c.textAlign = 'left';
      c.fillText(col.label, cx, 174);
      c.fillStyle = '#f2f5fa';
      c.font = '700 17px "Segoe UI", sans-serif';
      c.fillText(col.val, cx, 196);
    });

    // Animated Live Heart-Rate ECG Card
    const targetBpm = running
      ? Math.round(92 + beltSpeedCur * 4.8 + currentIncline * 2.1 + Math.sin(ecgPhase * 0.7) * 2)
      : 68;
    drawRoundedRect(c, 18, 222, 302, 82, 10);
    c.fillStyle = 'rgba(20, 12, 18, 0.72)';
    c.fill();
    c.strokeStyle = 'rgba(255, 76, 106, 0.35)';
    c.lineWidth = 1.2;
    c.stroke();

    c.fillStyle = '#ff5470';
    c.font = '700 11px "Segoe UI", sans-serif';
    c.fillText('♥ LIVE ECG', 30, 238);
    c.fillStyle = '#ffffff';
    c.font = '700 28px "Segoe UI", sans-serif';
    c.fillText(String(targetBpm), 30, 274);
    c.fillStyle = '#ff6b82';
    c.font = '600 11px "Segoe UI", sans-serif';
    c.fillText('BPM', 84, 280);

    // Draw scrolling live ECG waveform
    c.save();
    c.beginPath();
    c.rect(122, 230, 186, 66);
    c.clip();
    c.strokeStyle = '#ff4b6e';
    c.lineWidth = 2.2;
    c.beginPath();
    for (let px = 0; px <= 186; px += 2) {
      const t = (px / 52 + ecgPhase * (running ? 1.55 : 0.7)) % 1;
      let amp = 0;
      if (t > 0.12 && t < 0.22) amp = Math.sin(((t - 0.12) / 0.1) * Math.PI) * 5;
      else if (t > 0.32 && t < 0.36) amp = -6;
      else if (t >= 0.36 && t < 0.42) amp = Math.sin(((t - 0.36) / 0.06) * Math.PI) * 26;
      else if (t >= 0.42 && t < 0.47) amp = -10 * Math.sin(((t - 0.42) / 0.05) * Math.PI);
      else if (t > 0.58 && t < 0.74) amp = Math.sin(((t - 0.58) / 0.16) * Math.PI) * 8;
      const y = 270 - amp;
      if (px === 0) c.moveTo(122 + px, y);
      else c.lineTo(122 + px, y);
    }
    c.stroke();
    c.restore();

    // Right Panel: Glowing Virtual 400m Track Oval
    drawRoundedRect(c, 332, 56, 162, 248, 12);
    c.fillStyle = 'rgba(255, 255, 255, 0.035)';
    c.fill();
    c.strokeStyle = 'rgba(232, 194, 138, 0.22)';
    c.stroke();

    c.fillStyle = '#9aa6bf';
    c.font = '600 11px "Segoe UI", sans-serif';
    c.textAlign = 'center';
    c.fillText('VIRTUAL 400M TRACK', 413, 74);

    // Track stadium oval
    const cx = 413;
    const cy = 180;
    const rx = 44;
    const straight = 42;

    const traceOval = (rOffset: number) => {
      const r = rx + rOffset;
      c.beginPath();
      c.arc(cx, cy - straight, r, Math.PI, 0, false);
      c.lineTo(cx + r, cy + straight);
      c.arc(cx, cy + straight, r, 0, Math.PI, false);
      c.closePath();
    };

    traceOval(10);
    c.strokeStyle = 'rgba(232, 194, 138, 0.18)';
    c.lineWidth = 14;
    c.stroke();

    traceOval(10);
    c.strokeStyle = 'rgba(232, 194, 138, 0.55)';
    c.lineWidth = 1.6;
    c.stroke();

    // Runner progress glowing dot around the 400m stadium loop
    const lapFrac = (distanceKm * 1000) % 400 / 400;
    const perim = 2 * Math.PI * (rx + 10) + 4 * straight;
    const sDist = lapFrac * perim;
    const rTrack = rx + 10;
    const halfArc = Math.PI * rTrack;
    let dotX = cx;
    let dotY = cy;
    if (sDist < straight * 2) {
      dotX = cx + rTrack;
      dotY = cy - straight + sDist;
    } else if (sDist < straight * 2 + halfArc) {
      const a = (sDist - straight * 2) / rTrack;
      dotX = cx + Math.cos(a) * rTrack;
      dotY = cy + straight + Math.sin(a) * rTrack;
    } else if (sDist < straight * 4 + halfArc) {
      dotX = cx - rTrack;
      dotY = cy + straight - (sDist - straight * 2 - halfArc);
    } else {
      const a = Math.PI + (sDist - straight * 4 - halfArc) / rTrack;
      dotX = cx + Math.cos(a) * rTrack;
      dotY = cy - straight + Math.sin(a) * rTrack;
    }

    // Glow halo
    const glow = c.createRadialGradient(dotX, dotY, 1, dotX, dotY, 14);
    glow.addColorStop(0, running ? '#4effb4' : '#ffd28c');
    glow.addColorStop(1, 'rgba(43, 232, 150, 0)');
    c.fillStyle = glow;
    c.beginPath();
    c.arc(dotX, dotY, 14, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(dotX, dotY, 4.5, 0, Math.PI * 2);
    c.fill();

    // Lap counter inside oval
    const lapNum = Math.floor((distanceKm * 1000) / 400) + 1;
    c.fillStyle = '#e8c28a';
    c.font = '700 22px "Segoe UI", sans-serif';
    c.fillText(`L${lapNum}`, cx, cy - 6);
    c.fillStyle = '#8b97b0';
    c.font = '600 11px "Segoe UI", sans-serif';
    c.fillText(`${Math.round(lapFrac * 400)} / 400m`, cx, cy + 16);

    // Subtle elevation graphic at bottom of right panel
    c.strokeStyle = '#d8b47c';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(356, 286);
    c.lineTo(470, 286 - (currentIncline / 15) * 22);
    c.stroke();

    scrTex.needsUpdate = true;
  };

  renderTreadmillScreen();

  enableShadows(root, true, true);
  scrMesh.castShadow = false;
  statusBar.castShadow = false;
  underLed.castShadow = false;

  parent.add(root);

  // Register collider & floor AO
  ctx.registerCollider({
    minX: cfg.x - 0.50,
    maxX: cfg.x + 0.50,
    minZ: cfg.z - 1.06,
    maxZ: cfg.z + 1.06
  });
  ctx.registerAO({
    x: cfg.x,
    z: cfg.z,
    w: 1.02,
    d: 2.18,
    rotY: cfg.rotY,
    strength: 0.64,
    blur: 16
  });

  ctx.registerInteractive({
    id: cfg.id,
    name: `奢华商用跑步机 #${cfg.unitNumber}`,
    zone: '有氧甲板',
    description: '22寸全景 OLED 触控屏 · 电动液压坡度甲板 · 减震编织跑带',
    object: root,
    focusPosition: cfg.focusPosition,
    focusTarget: cfg.focusTarget,
    getControls: (): EquipmentControl[] => [
      {
        type: 'toggle',
        key: 'running',
        label: '启动跑步',
        activeLabel: '暂停运行',
        value: running
      },
      {
        type: 'slider',
        key: 'speed',
        label: '配速',
        min: 1,
        max: 20,
        step: 0.5,
        unit: ' km/h',
        value: speedKmh
      },
      {
        type: 'slider',
        key: 'incline',
        label: '电动坡度',
        min: 0,
        max: 15,
        step: 0.5,
        unit: '%',
        value: targetIncline
      }
    ],
    onControlChange: (key, value) => {
      if (key === 'running' && typeof value === 'boolean') {
        running = value;
        statusBarMat.color.set(running ? '#c9ffe6' : '#ffe4b8');
        statusBarMat.emissive.set(running ? '#2be896' : '#f2b262');
        audio.playDoubleBeep(running ? 740 : 620, running ? 1110 : 480);
        renderTreadmillScreen();
      } else if (key === 'speed' && typeof value === 'number') {
        speedKmh = THREE.MathUtils.clamp(value, 1, 20);
        audio.playBeep(660 + speedKmh * 22, 0.055);
        renderTreadmillScreen();
      } else if (key === 'incline' && typeof value === 'number') {
        targetIncline = THREE.MathUtils.clamp(value, 0, 15);
        audio.playBeep(520 + targetIncline * 24, 0.06);
        renderTreadmillScreen();
      }
    },
    onQuickInteract: () => {
      audio.playBeep(880, 0.075);
    },
    update: (rawDt) => {
      const dt = Math.min(rawDt, 0.05);

      // Smooth belt acceleration/deceleration
      const desiredSpeed = running ? speedKmh : 0;
      beltSpeedCur = THREE.MathUtils.lerp(beltSpeedCur, desiredSpeed, Math.min(1, dt * 3.8));
      if (!running && beltSpeedCur < 0.02) beltSpeedCur = 0;

      // Scroll running belt physically toward -Z (rear) & spin rear roller
      if (beltSpeedCur > 0.005) {
        const metersPerSec = beltSpeedCur / 3.6;
        // 1.52m belt / 3.2 repeat = 0.475m per UV repeat
        beltTex.offset.y = (beltTex.offset.y - (metersPerSec / 0.475) * dt) % 1;
        rearRoller.rotation.x -= (metersPerSec / 0.036) * dt;
        distanceKm += (metersPerSec * dt) / 1000;
        calories += metersPerSec * (0.042 + currentIncline * 0.0038) * dt;
      }

      // Smooth hydraulic incline deck actuation
      if (Math.abs(currentIncline - targetIncline) > 0.005) {
        const maxRate = 4.2; // % incline per second
        const delta = THREE.MathUtils.clamp(
          targetIncline - currentIncline,
          -maxRate * dt,
          maxRate * dt
        );
        currentIncline += delta;
        syncInclineKinematics();
      }

      ecgPhase += dt * (running ? 1.15 : 0.45);

      // Throttle dynamic OLED screen redraw (~10 Hz when active, ~2 Hz in standby for live ECG)
      screenTimer += dt;
      const interval = running || Math.abs(currentIncline - targetIncline) > 0.01 ? 0.1 : 0.45;
      if (screenTimer >= interval) {
        screenTimer = 0;
        renderTreadmillScreen();
      }
    }
  });
}

// ============================================================================
// 3. Commercial Elliptical Cross-Trainer (Technogym Artis Synchro Inspired)
// ============================================================================

function buildElliptical(ctx: SceneContext, parent: THREE.Group): void {
  const { materials, audio } = ctx;
  const pos = LAYOUT.elliptical;
  const root = new THREE.Group();
  root.position.set(pos.x, 0, pos.z);
  root.rotation.y = pos.rotY;
  root.name = 'elliptical-1';

  // --- State ---
  let running = false;
  let targetRpm = 56;
  let currentRpm = 0;
  let resistance = 8;
  let crankPhase = 0.4;
  let calories = 0;
  let screenTimer = 0;

  // --- Architectural Base Chassis (resting strictly on y = 0) ---
  for (const side of [-1, 1]) {
    const baseRail = new THREE.Mesh(
      createBeveledBox(0.064, 0.068, 1.72, 0.018, 0.008),
      materials.obsidianSteel
    );
    baseRail.position.set(side * 0.28, 0.056, -0.02);
    root.add(baseRail);

    // Front, middle & rear wide rubber stabilizer pads (y = 0)
    for (const fz of [-0.84, 0.02, 0.80]) {
      const foot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.048, 0.026, 18),
        materials.rubberGrip
      );
      foot.position.set(side * 0.30, 0.013, fz);
      root.add(foot);
    }

    // Twin Rear Polished Chrome Glide Tracks (horizontal rails supported on stanchions)
    const glideRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.86, 16),
      materials.chromePolished
    );
    glideRail.rotation.x = Math.PI / 2;
    glideRail.position.set(side * 0.23, 0.165, 0.06);
    root.add(glideRail);

    for (const sz of [-0.32, 0.44]) {
      const stanchion = new THREE.Mesh(
        createBeveledBox(0.044, 0.11, 0.055, 0.01, 0.005),
        materials.matteBlackMetal
      );
      stanchion.position.set(side * 0.23, 0.11, sz);
      root.add(stanchion);
    }
  }

  // Front & rear architectural cross-bars
  const frontFootBar = new THREE.Mesh(
    createBeveledBox(0.72, 0.06, 0.11, 0.02, 0.008),
    materials.obsidianSteel
  );
  frontFootBar.position.set(0, 0.052, 0.82);
  root.add(frontFootBar);

  const rearFootBar = new THREE.Mesh(
    createBeveledBox(0.72, 0.06, 0.11, 0.02, 0.008),
    materials.obsidianSteel
  );
  rearFootBar.position.set(0, 0.052, -0.84);
  root.add(rearFootBar);

  // --- Sculpted Aerodynamic Rear Drive Housing + Visible Spinning Inner Flywheel ---
  const hubZ = -0.64;
  const hubY = 0.35;

  // Main curved rear clamshell shroud
  const housingShell = new THREE.Mesh(
    new THREE.CylinderGeometry(0.285, 0.285, 0.34, 32),
    materials.obsidianSteel
  );
  housingShell.rotation.z = Math.PI / 2;
  housingShell.position.set(0, hubY, hubZ);
  root.add(housingShell);

  // Forward aerodynamic spine fairing blending housing into floor frame
  const rearNose = new THREE.Mesh(
    createBeveledBox(0.32, 0.36, 0.42, 0.045, 0.018),
    materials.matteBlackMetal
  );
  rearNose.position.set(0, 0.26, -0.44);
  rearNose.rotation.x = 0.32;
  root.add(rearNose);

  // Brushed titanium side rings + champagne accents + smoked glass window revealing flywheel
  for (const side of [-1, 1]) {
    const tiRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.245, 0.022, 12, 32),
      materials.brushedTitanium
    );
    tiRing.rotation.y = Math.PI / 2;
    tiRing.position.set(side * 0.172, hubY, hubZ);
    root.add(tiRing);

    const brassRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.212, 0.007, 10, 32),
      materials.champagneBrass
    );
    brassRing.rotation.y = Math.PI / 2;
    brassRing.position.set(side * 0.178, hubY, hubZ);
    root.add(brassRing);

    // Smoked acrylic flywheel viewport
    const windowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.205, 28),
      materials.smokedGlass
    );
    windowDisc.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    windowDisc.position.set(side * 0.181, hubY, hubZ);
    root.add(windowDisc);
  }

  // Visible spinning inner flywheel disc (with brushed spokes & champagne visual timing bars)
  const innerFlywheel = new THREE.Group();
  innerFlywheel.position.set(0, hubY, hubZ);
  root.add(innerFlywheel);

  const fwDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(0.195, 0.195, 0.348, 28),
    materials.brushedTitanium
  );
  fwDrum.rotation.z = Math.PI / 2;
  innerFlywheel.add(fwDrum);

  for (let s = 0; s < 6; s++) {
    const spoke = new THREE.Mesh(
      createBeveledBox(0.356, 0.026, 0.34, 0.005, 0.002),
      s % 2 === 0 ? materials.champagneBrass : materials.obsidianSteel
    );
    spoke.rotation.x = (s * Math.PI) / 6;
    innerFlywheel.add(spoke);
  }

  // --- Stationary Front Monolith Mast, Heart-Rate Bullhorn Bar & OLED Console ---
  const frontMast = createTubeStrut(
    [
      [0, 0.07, 0.80],
      [0, 0.56, 0.78],
      [0, 1.06, 0.71],
      [0, 1.40, 0.65]
    ],
    0.056,
    materials.obsidianSteel,
    24,
    14
  );
  root.add(frontMast);

  const mastSpine = createTubeStrut(
    [
      [0, 0.16, 0.84],
      [0, 0.64, 0.81],
      [0, 1.18, 0.73]
    ],
    0.011,
    materials.champagneBrass,
    20,
    8
  );
  root.add(mastSpine);

  // Brushed titanium upper pivot cross-axle housing (supports left/right articulating arm levers)
  const armPivotY = 1.22;
  const armPivotZ = 0.64;
  const pivotHousing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044, 0.044, 0.56, 20),
    materials.brushedTitanium
  );
  pivotHousing.rotation.z = Math.PI / 2;
  pivotHousing.position.set(0, armPivotY, armPivotZ);
  root.add(pivotHousing);

  // Stationary central heart-rate bullhorn handlebar
  const bullhorn = createTubeStrut(
    [
      [-0.19, 1.17, 0.36],
      [-0.16, 1.15, 0.48],
      [0, 1.14, 0.58],
      [0.16, 1.15, 0.48],
      [0.19, 1.17, 0.36]
    ],
    0.019,
    materials.rubberGrip,
    24,
    12
  );
  root.add(bullhorn);

  for (const side of [-1, 1]) {
    const hrSensor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.021, 0.021, 0.085, 14),
      materials.chromePolished
    );
    hrSensor.rotation.x = Math.PI / 2 - 0.18;
    hrSensor.position.set(side * 0.175, 1.158, 0.42);
    root.add(hrSensor);
  }

  // Bottle cage & bottle on front mast
  const bottleHolder = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.042, 0.10, 16),
    materials.matteBlackMetal
  );
  bottleHolder.position.set(0, 0.92, 0.64);
  bottleHolder.rotation.x = -0.18;
  root.add(bottleHolder);

  const bottle = createLuxuryBottle(materials, '#202632');
  bottle.position.set(0, 0.88, 0.645);
  bottle.rotation.x = -0.18;
  root.add(bottle);

  // --- Coupled Mechanical Kinematics: Cranks, Articulating Arm Levers & Contoured Pedals ---
  const crankRadius = 0.185;
  const lowerArmDrop = 0.88; // from armPivotY (1.22) down to ~0.34

  interface EllipticalSide {
    side: number;
    crankArm: THREE.Group;
    upperArmPivot: THREE.Group;
    strideBeamPivot: THREE.Group;
    strideBeamMesh: THREE.Mesh;
    pedalGroup: THREE.Group;
    guideCarriage: THREE.Group;
    guideLink: THREE.Mesh;
  }

  const sides: EllipticalSide[] = [];

  for (const side of [-1, 1]) {
    const trackX = side * 0.23;
    const armX = side * 0.295;

    // 1. Rear crank arm rotating on rear drive hub
    const crankArm = new THREE.Group();
    crankArm.position.set(trackX, hubY, hubZ);
    root.add(crankArm);

    const crankBar = new THREE.Mesh(
      createBeveledBox(0.026, 0.042, crankRadius + 0.04, 0.01, 0.004),
      materials.brushedTitanium
    );
    crankBar.position.set(0, 0, crankRadius * 0.5);
    crankArm.add(crankBar);

    const crankPin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.056, 16),
      materials.champagneBrass
    );
    crankPin.rotation.z = Math.PI / 2;
    crankPin.position.set(0, 0, crankRadius);
    crankArm.add(crankPin);

    // 2. Articulating Upright Arm Lever (pivoting at armPivotY, armPivotZ)
    const upperArmPivot = new THREE.Group();
    upperArmPivot.position.set(armX, armPivotY, armPivotZ);
    root.add(upperArmPivot);

    // Pivot cap
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.046, 18),
      materials.champagneBrass
    );
    cap.rotation.z = Math.PI / 2;
    upperArmPivot.add(cap);

    // Lower rocker strut from pivot down to stride beam clevis (0, -lowerArmDrop, 0)
    const lowerArm = createTubeStrut(
      [
        [0, 0, 0],
        [0, -lowerArmDrop * 0.48, 0.03],
        [-side * 0.06, -lowerArmDrop, 0]
      ],
      0.022,
      materials.obsidianSteel,
      18,
      10
    );
    upperArmPivot.add(lowerArm);

    const lowerClevisPin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.052, 14),
      materials.chromePolished
    );
    lowerClevisPin.rotation.z = Math.PI / 2;
    lowerClevisPin.position.set(-side * 0.065, -lowerArmDrop, 0);
    upperArmPivot.add(lowerClevisPin);

    // Swept upper ergonomic handle lever rising above pivot
    const upperHandleTube = createTubeStrut(
      [
        [0, 0, 0],
        [side * 0.055, 0.16, -0.06],
        [side * 0.085, 0.34, -0.14],
        [side * 0.065, 0.44, -0.18]
      ],
      0.021,
      materials.obsidianSteel,
      20,
      10
    );
    upperArmPivot.add(upperHandleTube);

    const upperGrip = createTubeStrut(
      [
        [side * 0.058, 0.18, -0.07],
        [side * 0.085, 0.34, -0.14],
        [side * 0.068, 0.43, -0.175]
      ],
      0.025,
      materials.rubberGrip,
      16,
      10
    );
    upperArmPivot.add(upperGrip);

    const handleEndCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 14, 14),
      materials.champagneBrass
    );
    handleEndCap.position.set(side * 0.065, 0.44, -0.18);
    upperArmPivot.add(handleEndCap);

    // 3. Coupled Stride Rail + Contoured Anti-Slip Foot Pedal
    const strideBeamPivot = new THREE.Group();
    root.add(strideBeamPivot);

    const strideBeamMesh = new THREE.Mesh(
      createBeveledBox(0.036, 0.048, 1.0, 0.009, 0.004),
      materials.obsidianSteel
    );
    strideBeamPivot.add(strideBeamMesh);

    const pedalGroup = new THREE.Group();
    strideBeamPivot.add(pedalGroup);

    const pedalBase = new THREE.Mesh(
      createBeveledBox(0.165, 0.032, 0.36, 0.024, 0.008),
      materials.brushedTitanium
    );
    pedalBase.position.y = 0.038;
    pedalGroup.add(pedalBase);

    const pedalPad = new THREE.Mesh(
      createBeveledBox(0.145, 0.016, 0.33, 0.018, 0.004),
      materials.rubberGrip
    );
    pedalPad.position.y = 0.058;
    pedalGroup.add(pedalPad);

    // Raised front toe bumper + champagne side badge
    const toeLip = new THREE.Mesh(
      createBeveledBox(0.155, 0.042, 0.028, 0.008, 0.004),
      materials.matteBlackMetal
    );
    toeLip.position.set(0, 0.068, 0.165);
    pedalGroup.add(toeLip);

    const pedalTrim = new THREE.Mesh(
      createBeveledBox(0.008, 0.012, 0.24, 0.003, 0.001),
      materials.champagneBrass
    );
    pedalTrim.position.set(side * 0.084, 0.038, 0);
    pedalGroup.add(pedalTrim);

    // Sliding roller carriage riding strictly on top of the chrome glide track + vertical damper link
    const guideCarriage = new THREE.Group();
    root.add(guideCarriage);

    const guideRoller = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.044, 16),
      materials.rubberGrip
    );
    guideRoller.rotation.z = Math.PI / 2;
    guideRoller.position.y = 0.026;
    guideCarriage.add(guideRoller);

    const rollerHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.048, 12),
      materials.champagneBrass
    );
    rollerHub.rotation.z = Math.PI / 2;
    rollerHub.position.y = 0.026;
    guideCarriage.add(rollerHub);

    const guideLink = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, 1.0, 12),
      materials.brushedTitanium
    );
    guideCarriage.add(guideLink);

    sides.push({
      side,
      crankArm,
      upperArmPivot,
      strideBeamPivot,
      strideBeamMesh,
      pedalGroup,
      guideCarriage,
      guideLink
    });
  }

  const updateEllipticalKinematics = () => {
    innerFlywheel.rotation.x = -crankPhase * 3.2;

    for (let i = 0; i < sides.length; i++) {
      const s = sides[i];
      const phi = crankPhase + i * Math.PI;
      const trackX = s.side * 0.23;

      // Rear crank pin position in local elliptical coords
      const crankZ = hubZ + crankRadius * Math.cos(phi);
      const crankY = hubY + crankRadius * Math.sin(phi);
      s.crankArm.rotation.x = -phi;

      // Front rocker arm swings in natural contralateral biomechanical opposition:
      // Negative rotation.x rotates lower clevis (0, -L, 0) forward (+Z) and upper handle backward (-Z)
      const swingAngle = -0.23 * Math.cos(phi);
      s.upperArmPivot.rotation.x = swingAngle;

      // Exact Three.js rotation around +X of (0, -lowerArmDrop, 0):
      // y' = -L cos(theta), z' = -L sin(theta)
      const clevisZ = armPivotZ - lowerArmDrop * Math.sin(swingAngle);
      const clevisY = armPivotY - lowerArmDrop * Math.cos(swingAngle);

      // Connect stride beam pin-to-pin between crankPin and lowerClevis
      const dz = clevisZ - crankZ;
      const dy = clevisY - crankY;
      const len = Math.hypot(dz, dy);
      const pitch = Math.atan2(dy, dz);

      s.strideBeamPivot.position.set(trackX, crankY, crankZ);
      s.strideBeamPivot.rotation.x = -pitch;

      s.strideBeamMesh.scale.set(1, 1, len);
      s.strideBeamMesh.position.set(0, 0, len * 0.5);

      // Position contoured foot pedal along the stride rail, keeping it comfortably level
      s.pedalGroup.position.set(0, 0, len * 0.44);
      s.pedalGroup.rotation.x = pitch * 0.65;

      // Track roller carriage glides strictly atop the chrome rail (top y = 0.181) and links to beam
      const tTrack = 0.54;
      const rollerZ = THREE.MathUtils.clamp(crankZ + dz * tTrack, -0.28, 0.40);
      const beamYAtRoller = crankY + dy * ((rollerZ - crankZ) / dz);
      const railTopY = 0.181;
      s.guideCarriage.position.set(trackX, railTopY, rollerZ);

      const linkH = Math.max(0.03, beamYAtRoller - (railTopY + 0.026));
      s.guideLink.scale.set(1, linkH, 1);
      s.guideLink.position.set(0, 0.026 + linkH * 0.5, 0);
    }
  };
  updateEllipticalKinematics();

  // --- Backlit OLED Console (448x280 dynamic CanvasTexture) ---
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(0, 1.46, 0.63);
  consoleGroup.rotation.x = 0.30;
  root.add(consoleGroup);

  const bezel = new THREE.Mesh(
    createBeveledBox(0.45, 0.295, 0.032, 0.02, 0.01),
    materials.matteBlackMetal
  );
  consoleGroup.add(bezel);

  const bezelAccent = new THREE.Mesh(
    createBeveledBox(0.458, 0.302, 0.014, 0.022, 0.004),
    materials.brushedTitanium
  );
  bezelAccent.position.z = 0.006;
  consoleGroup.add(bezelAccent);

  const [scrCanvas, scrCtx] = makeCanvas(448, 280);
  const scrTex = new THREE.CanvasTexture(scrCanvas);
  const scrMat = createOledScreenMaterial(scrTex);
  const scrMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.415, 0.26), scrMat);
  scrMesh.rotation.y = Math.PI;
  scrMesh.position.z = -0.0175;
  consoleGroup.add(scrMesh);

  const renderEllipticalScreen = () => {
    const c = scrCtx;
    const W = 448;
    const H = 280;

    const grad = c.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#090e18');
    grad.addColorStop(1, '#101828');
    c.fillStyle = grad;
    c.fillRect(0, 0, W, H);

    // Header
    c.fillStyle = '#e8c28a';
    c.font = '700 16px "Segoe UI", sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('AURA SYNCHRO  ·  ELLIPTICAL', 18, 22);

    const statusCol = running ? '#2be896' : '#f2b262';
    c.fillStyle = statusCol;
    c.font = '700 12px "Segoe UI", sans-serif';
    c.textAlign = 'right';
    c.fillText(running ? '● ACTIVE' : '● READY', W - 18, 22);

    c.fillStyle = 'rgba(216, 180, 124, 0.3)';
    c.fillRect(16, 38, W - 32, 1.5);

    const watts = running ? Math.round(currentRpm * (1.25 + resistance * 0.22)) : 0;

    // 4 clean KPI metrics
    const metrics = [
      { label: 'CADENCE', val: `${Math.round(currentRpm)}`, unit: 'RPM', x: 18, y: 52 },
      { label: 'RESISTANCE', val: `${resistance}`, unit: '/ 20', x: 230, y: 52 },
      { label: 'POWER', val: `${watts}`, unit: 'WATTS', x: 18, y: 128 },
      { label: 'CALORIES', val: `${Math.round(calories)}`, unit: 'KCAL', x: 230, y: 128 }
    ];

    for (const m of metrics) {
      drawRoundedRect(c, m.x, m.y, 200, 66, 10);
      c.fillStyle = 'rgba(255, 255, 255, 0.042)';
      c.fill();
      c.strokeStyle = 'rgba(140, 196, 255, 0.2)';
      c.lineWidth = 1;
      c.stroke();

      c.fillStyle = '#8b99b4';
      c.font = '600 10px "Segoe UI", sans-serif';
      c.textAlign = 'left';
      c.fillText(m.label, m.x + 12, m.y + 16);

      c.fillStyle = '#ffffff';
      c.font = '700 30px "Segoe UI", sans-serif';
      c.fillText(m.val, m.x + 12, m.y + 44);

      c.fillStyle = '#d8b47c';
      c.font = '600 12px "Segoe UI", sans-serif';
      c.textAlign = 'right';
      c.fillText(m.unit, m.x + 188, m.y + 48);
    }

    // Dynamic Resistance Profile Bar Chart
    drawRoundedRect(c, 18, 204, W - 36, 62, 10);
    c.fillStyle = 'rgba(255, 255, 255, 0.032)';
    c.fill();

    const bars = 20;
    const barW = (W - 64) / bars;
    const activeIdx = Math.floor((crankPhase * 0.5) % bars);
    for (let i = 0; i < bars; i++) {
      const wave = 0.55 + 0.45 * Math.sin(i * 0.45 + 0.6);
      const hFrac = THREE.MathUtils.clamp((resistance / 20) * wave, 0.14, 1.0);
      const bh = hFrac * 42;
      const bx = 32 + i * barW;
      const by = 256 - bh;
      c.fillStyle =
        running && i === activeIdx
          ? '#2be896'
          : i < resistance
            ? '#d8b47c'
            : 'rgba(130, 148, 178, 0.25)';
      drawRoundedRect(c, bx, by, barW - 5, bh, 3);
      c.fill();
    }

    scrTex.needsUpdate = true;
  };
  renderEllipticalScreen();

  enableShadows(root, true, true);
  scrMesh.castShadow = false;

  parent.add(root);

  ctx.registerCollider({
    minX: pos.x - 0.46,
    maxX: pos.x + 0.46,
    minZ: pos.z - 1.04,
    maxZ: pos.z + 1.04
  });
  ctx.registerAO({
    x: pos.x,
    z: pos.z,
    w: 0.94,
    d: 2.14,
    rotY: pos.rotY,
    strength: 0.62,
    blur: 16
  });

  ctx.registerInteractive({
    id: 'elliptical-1',
    name: '商用后驱椭圆机',
    zone: '有氧甲板',
    description: '机械联动双臂椭圆轨迹 · 磁控20档飞轮 · 背光 OLED 控制台',
    object: root,
    focusPosition: new THREE.Vector3(pos.x - 1.08, 1.62, pos.z - 1.82),
    focusTarget: new THREE.Vector3(pos.x, 1.0, pos.z + 0.04),
    getControls: (): EquipmentControl[] => [
      {
        type: 'toggle',
        key: 'running',
        label: '启动椭圆机',
        activeLabel: '暂停运行',
        value: running
      },
      {
        type: 'slider',
        key: 'rpm',
        label: '步频',
        min: 30,
        max: 90,
        step: 2,
        unit: ' RPM',
        value: targetRpm
      },
      {
        type: 'slider',
        key: 'resistance',
        label: '磁控阻力',
        min: 1,
        max: 20,
        step: 1,
        unit: ' 档',
        value: resistance
      }
    ],
    onControlChange: (key, value) => {
      if (key === 'running' && typeof value === 'boolean') {
        running = value;
        audio.playDoubleBeep(running ? 760 : 580, running ? 1140 : 440);
        renderEllipticalScreen();
      } else if (key === 'rpm' && typeof value === 'number') {
        targetRpm = THREE.MathUtils.clamp(value, 30, 90);
        audio.playBeep(620 + targetRpm * 4, 0.055);
        renderEllipticalScreen();
      } else if (key === 'resistance' && typeof value === 'number') {
        resistance = THREE.MathUtils.clamp(value, 1, 20);
        audio.playPinClick();
        renderEllipticalScreen();
      }
    },
    onQuickInteract: () => {
      audio.playBeep(840, 0.075);
    },
    update: (rawDt) => {
      const dt = Math.min(rawDt, 0.05);
      const goalRpm = running ? targetRpm : 0;
      currentRpm = THREE.MathUtils.lerp(currentRpm, goalRpm, Math.min(1, dt * 3.2));
      if (!running && currentRpm < 0.15) currentRpm = 0;

      if (currentRpm > 0.05) {
        const radPerSec = (currentRpm / 60) * Math.PI * 2;
        crankPhase = (crankPhase + radPerSec * dt) % (Math.PI * 200);
        const watts = currentRpm * (1.25 + resistance * 0.22);
        calories += (watts / 4184) * 3.8 * dt;
        updateEllipticalKinematics();

        screenTimer += dt;
        if (screenTimer >= 0.1) {
          screenTimer = 0;
          renderEllipticalScreen();
        }
      }
    }
  });
}

// ============================================================================
// 4 & 5. Smart Studio Spin Bike (Peloton Bike+ / Artis Cycle Inspired)
// ============================================================================

interface SpinBikeConfig {
  id: string;
  unitNumber: number;
  x: number;
  z: number;
  rotY: number;
  initialResistance: number;
  initialRpm: number;
  focusPosition: THREE.Vector3;
  focusTarget: THREE.Vector3;
}

function buildSpinBike(
  ctx: SceneContext,
  parent: THREE.Group,
  cfg: SpinBikeConfig
): void {
  const { materials, audio } = ctx;
  const root = new THREE.Group();
  root.position.set(cfg.x, 0, cfg.z);
  root.rotation.y = cfg.rotY;
  root.name = cfg.id;

  // --- State ---
  let running = false;
  let resistance = cfg.initialResistance;
  let targetRpm = cfg.initialRpm;
  let currentRpm = 0;
  let currentKnobRes = cfg.initialResistance;
  let crankAngle = cfg.unitNumber * 1.1;
  let outputKj = 0;
  let screenTimer = 0;

  // --- Wide Architectural Stabilizer Feet (resting strictly on y = 0) ---
  for (const fz of [-0.50, 0.48]) {
    const stabBar = createTubeStrut(
      [
        [-0.27, 0.042, fz],
        [-0.12, 0.068, fz],
        [0, 0.075, fz],
        [0.12, 0.068, fz],
        [0.27, 0.042, fz]
      ],
      0.025,
      materials.obsidianSteel,
      18,
      12
    );
    root.add(stabBar);

    for (const sx of [-0.25, 0.25]) {
      const footPad = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.038, 0.026, 16),
        materials.rubberGrip
      );
      footPad.position.set(sx, 0.013, fz);
      root.add(footPad);
    }
  }

  // Twin front transport wheels (touch y = 0)
  for (const sx of [-0.18, 0.18]) {
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.022, 16),
      materials.rubberGrip
    );
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(sx, 0.032, 0.53);
    root.add(wheel);
  }

  // --- Hydroformed Swept Matte-Black Steel V-Frame ---
  const bbY = 0.36;
  const bbZ = -0.06;

  // Main rear-to-front spine keel
  const keelTube = createTubeStrut(
    [
      [0, 0.08, -0.49],
      [0, 0.18, -0.28],
      [0, bbY, bbZ],
      [0, 0.52, 0.24],
      [0, 0.72, 0.36]
    ],
    0.034,
    materials.matteBlackMetal,
    24,
    12
  );
  root.add(keelTube);

  // Swept V-Frame seat stay rising from bottom bracket
  const seatTube = createTubeStrut(
    [
      [0, bbY, bbZ],
      [0, 0.58, -0.19],
      [0, 0.80, -0.32]
    ],
    0.032,
    materials.matteBlackMetal,
    18,
    12
  );
  root.add(seatTube);

  // Front upright fork & head tube connecting front stabilizer to handlebars
  const frontStem = createTubeStrut(
    [
      [0, 0.08, 0.48],
      [0, 0.42, 0.42],
      [0, 0.78, 0.38],
      [0, 0.90, 0.37]
    ],
    0.031,
    materials.matteBlackMetal,
    20,
    12
  );
  root.add(frontStem);

  // Sculpted beveled hydroformed gusset web uniting the V-frame
  const vGusset = new THREE.Mesh(
    createBeveledBox(0.056, 0.24, 0.44, 0.02, 0.01),
    materials.obsidianSteel
  );
  vGusset.position.set(0, 0.47, 0.04);
  vGusset.rotation.x = -0.36;
  root.add(vGusset);

  // Champagne accent plates on V-frame flanks
  for (const side of [-1, 1]) {
    const emblemStrip = new THREE.Mesh(
      createBeveledBox(0.008, 0.024, 0.28, 0.004, 0.002),
      materials.champagneBrass
    );
    emblemStrip.position.set(side * 0.031, 0.48, 0.04);
    emblemStrip.rotation.x = -0.36;
    root.add(emblemStrip);
  }

  // Twin Front Flywheel Fork Blades straddling the heavy flywheel
  const fwY = 0.45;
  const fwZ = 0.38;
  for (const side of [-1, 1]) {
    const forkBlade = createTubeStrut(
      [
        [side * 0.042, 0.68, 0.35],
        [side * 0.068, 0.56, 0.37],
        [side * 0.068, fwY, fwZ]
      ],
      0.018,
      materials.obsidianSteel,
      14,
      10
    );
    root.add(forkBlade);
  }

  // --- Heavy Front LatheGeometry Perimeter-Weighted Flywheel ---
  const flywheelGroup = new THREE.Group();
  flywheelGroup.position.set(0, fwY, fwZ);
  root.add(flywheelGroup);

  const fwRadius = 0.24;
  const fwProfile = [
    new THREE.Vector2(0.022, -0.022),
    new THREE.Vector2(0.055, -0.022),
    new THREE.Vector2(0.068, -0.012),
    new THREE.Vector2(0.175, -0.012),
    new THREE.Vector2(0.192, -0.024),
    new THREE.Vector2(fwRadius - 0.006, -0.024),
    new THREE.Vector2(fwRadius, -0.018),
    new THREE.Vector2(fwRadius, 0.018),
    new THREE.Vector2(fwRadius - 0.006, 0.024),
    new THREE.Vector2(0.192, 0.024),
    new THREE.Vector2(0.175, 0.012),
    new THREE.Vector2(0.068, 0.012),
    new THREE.Vector2(0.055, 0.022),
    new THREE.Vector2(0.022, 0.022)
  ];
  const fwLathe = new THREE.LatheGeometry(fwProfile, 36);
  fwLathe.rotateZ(Math.PI / 2);
  const fwDisc = new THREE.Mesh(fwLathe, materials.brushedTitanium);
  flywheelGroup.add(fwDisc);

  // Gleaming polished outer perimeter rim ring + champagne brass stripe
  const fwOuterRim = new THREE.Mesh(
    new THREE.TorusGeometry(fwRadius - 0.004, 0.008, 10, 36),
    materials.chromePolished
  );
  fwOuterRim.rotation.y = Math.PI / 2;
  flywheelGroup.add(fwOuterRim);

  for (const side of [-1, 1]) {
    const champagneRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.198, 0.006, 8, 32),
      materials.champagneBrass
    );
    champagneRing.rotation.y = Math.PI / 2;
    champagneRing.position.x = side * 0.023;
    flywheelGroup.add(champagneRing);

    // Directional machined radial index spokes so flywheel spin is unmistakably visible
    for (let k = 0; k < 4; k++) {
      const marker = new THREE.Mesh(
        createBeveledBox(0.008, 0.022, 0.13, 0.003, 0.001),
        k === 0 ? materials.anodizedRed : materials.obsidianSteel
      );
      const a = (k * Math.PI) / 2;
      marker.position.set(side * 0.015, Math.sin(a) * 0.125, Math.cos(a) * 0.125);
      marker.rotation.x = -a;
      flywheelGroup.add(marker);
    }
  }

  // Flywheel central axle bolt
  const fwAxle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.016, 0.16, 16),
    materials.chromePolished
  );
  fwAxle.rotation.z = Math.PI / 2;
  flywheelGroup.add(fwAxle);

  // --- Sculpted Belt Guard Shroud (connecting bottom bracket to front flywheel) ---
  const beltGuard = new THREE.Mesh(
    createBeveledBox(0.052, 0.14, 0.50, 0.045, 0.012),
    materials.obsidianSteel
  );
  beltGuard.position.set(0.042, 0.405, 0.16);
  beltGuard.rotation.x = -0.20;
  root.add(beltGuard);

  const guardAccent = new THREE.Mesh(
    createBeveledBox(0.008, 0.014, 0.38, 0.004, 0.002),
    materials.brushedTitanium
  );
  guardAccent.position.set(0.070, 0.415, 0.16);
  guardAccent.rotation.x = -0.20;
  root.add(guardAccent);

  // --- Magnetic Brake Caliper & Physically Rotatable Anodized Red Resistance Knob ---
  const caliperHousing = new THREE.Mesh(
    createBeveledBox(0.092, 0.068, 0.11, 0.014, 0.006),
    materials.obsidianSteel
  );
  caliperHousing.position.set(0, 0.675, 0.25);
  caliperHousing.rotation.x = 0.45;
  root.add(caliperHousing);

  // Twin magnetic brake pads flanking flywheel upper rim (subtle clamping animation!)
  const leftBrakePad = new THREE.Mesh(
    createBeveledBox(0.016, 0.045, 0.068, 0.004, 0.002),
    materials.anodizedRed
  );
  leftBrakePad.position.set(-0.036, 0.648, 0.255);
  leftBrakePad.rotation.x = 0.45;
  root.add(leftBrakePad);

  const rightBrakePad = new THREE.Mesh(
    createBeveledBox(0.016, 0.045, 0.068, 0.004, 0.002),
    materials.anodizedRed
  );
  rightBrakePad.position.set(0.036, 0.648, 0.255);
  rightBrakePad.rotation.x = 0.45;
  root.add(rightBrakePad);

  // Threaded chrome resistance stem + champagne collar bushing
  const knobPivot = new THREE.Group();
  knobPivot.position.set(0, 0.72, 0.21);
  knobPivot.rotation.x = -0.34;
  root.add(knobPivot);

  const knobCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.022, 0.036, 16),
    materials.champagneBrass
  );
  knobPivot.add(knobCollar);

  // Moving rotating assembly (rotates & translates axially as resistance changes!)
  const redKnobAssembly = new THREE.Group();
  knobPivot.add(redKnobAssembly);

  const threadedRod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.007, 0.007, 0.09, 12),
    materials.chromePolished
  );
  threadedRod.position.y = 0.035;
  redKnobAssembly.add(threadedRod);

  const redKnobCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.034, 0.028, 0.038, 12),
    materials.anodizedRed
  );
  redKnobCap.position.y = 0.088;
  redKnobAssembly.add(redKnobCap);

  // Sculpted fluted grip ribs & white/champagne pointer notch on red knob so rotation is clearly visible!
  for (let r = 0; r < 6; r++) {
    const rib = new THREE.Mesh(
      createBeveledBox(0.01, 0.036, 0.01, 0.003, 0.001),
      r === 0 ? materials.champagneBrass : materials.anodizedRed
    );
    const a = (r * Math.PI) / 3;
    rib.position.set(Math.cos(a) * 0.032, 0.088, Math.sin(a) * 0.032);
    rib.rotation.y = -a;
    redKnobAssembly.add(rib);
  }

  const knobTopButton = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 0.008, 16),
    materials.champagneBrass
  );
  knobTopButton.position.y = 0.109;
  redKnobAssembly.add(knobTopButton);

  const syncResistanceHardware = () => {
    const norm = (currentKnobRes - 1) / 99;
    // Rotate smoothly through 3 full turns as resistance sweeps 1..100%
    redKnobAssembly.rotation.y = -norm * Math.PI * 6;
    redKnobAssembly.position.y = (1 - norm) * 0.018;
    // Brake pads subtly close toward flywheel rim
    const gap = 0.042 - norm * 0.012;
    leftBrakePad.position.x = -gap;
    rightBrakePad.position.x = gap;
  };
  syncResistanceHardware();

  // --- Spinning Crank Arms & Horizontal-Staying Racing Pedals ---
  const crankGroup = new THREE.Group();
  crankGroup.position.set(0, bbY, bbZ);
  root.add(crankGroup);

  const bbHub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.038, 0.14, 18),
    materials.obsidianSteel
  );
  bbHub.rotation.z = Math.PI / 2;
  crankGroup.add(bbHub);

  const pedals: THREE.Group[] = [];
  const crankLen = 0.17;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1;
    const armDir = i === 0 ? 1 : -1;

    const arm = new THREE.Mesh(
      createBeveledBox(0.018, crankLen + 0.032, 0.032, 0.008, 0.003),
      materials.brushedTitanium
    );
    arm.position.set(side * 0.092, armDir * crankLen * 0.5, 0);
    crankGroup.add(arm);

    const spindle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, 0.09, 12),
      materials.chromePolished
    );
    spindle.rotation.z = Math.PI / 2;
    spindle.position.set(side * 0.135, armDir * crankLen, 0);
    crankGroup.add(spindle);

    const pedal = new THREE.Group();
    pedal.position.set(side * 0.155, armDir * crankLen, 0);
    crankGroup.add(pedal);

    const pedalBody = new THREE.Mesh(
      createBeveledBox(0.095, 0.022, 0.115, 0.01, 0.004),
      materials.matteBlackMetal
    );
    pedal.add(pedalBody);

    const pedalFrame = new THREE.Mesh(
      createBeveledBox(0.102, 0.014, 0.122, 0.008, 0.003),
      materials.brushedTitanium
    );
    pedal.add(pedalFrame);

    // Toe cage strap over pedal
    const toeStrap = createTubeStrut(
      [
        [-0.042, 0.006, 0.025],
        [-0.036, 0.044, 0.05],
        [0, 0.052, 0.058],
        [0.036, 0.044, 0.05],
        [0.042, 0.006, 0.025]
      ],
      0.007,
      materials.rubberGrip,
      14,
      8
    );
    pedal.add(toeStrap);

    pedals.push(pedal);
  }

  const syncDrivetrain = () => {
    crankGroup.rotation.x = crankAngle;
    flywheelGroup.rotation.x = crankAngle * 3.4;
    // Counter-rotate pedals so foot platforms remain naturally horizontal
    for (const p of pedals) {
      p.rotation.x = -crankAngle;
    }
  };
  syncDrivetrain();

  // --- Micro-Adjustable Sculpted Leather Racing Saddle ---
  const seatPost = new THREE.Mesh(
    createBeveledBox(0.036, 0.24, 0.044, 0.012, 0.004),
    materials.chromePolished
  );
  seatPost.position.set(0, 0.87, -0.36);
  seatPost.rotation.x = -0.52;
  root.add(seatPost);

  const seatClamp = new THREE.Mesh(
    createBeveledBox(0.064, 0.042, 0.075, 0.01, 0.005),
    materials.champagneBrass
  );
  seatClamp.position.set(0, 0.78, -0.31);
  seatClamp.rotation.x = -0.52;
  root.add(seatClamp);

  // Horizontal micro-slide carriage rail
  const saddleSlider = new THREE.Mesh(
    createBeveledBox(0.044, 0.032, 0.19, 0.008, 0.004),
    materials.obsidianSteel
  );
  saddleSlider.position.set(0, 0.96, -0.40);
  root.add(saddleSlider);

  // Sculpted stitched leather racing saddle (wider rear + tapered aerodynamic nose)
  const saddleRear = createErgonomicPad(0.165, 0.044, 0.17, materials.stitchedLeather);
  saddleRear.position.set(0, 1.005, -0.445);
  root.add(saddleRear);

  const saddleNose = createErgonomicPad(0.078, 0.038, 0.165, materials.stitchedLeather);
  saddleNose.position.set(0, 1.00, -0.33);
  root.add(saddleNose);

  // Twin chrome under-saddle rails
  for (const sx of [-0.028, 0.028]) {
    const rail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.005, 0.005, 0.18, 10),
      materials.chromePolished
    );
    rail.rotation.x = Math.PI / 2;
    rail.position.set(sx, 0.978, -0.40);
    root.add(rail);
  }

  // --- Multi-Grip Aero Bullhorn Handlebars & Twin Bottle Cages ---
  const handlePost = new THREE.Mesh(
    createBeveledBox(0.038, 0.20, 0.046, 0.012, 0.004),
    materials.chromePolished
  );
  handlePost.position.set(0, 0.95, 0.37);
  handlePost.rotation.x = -0.10;
  root.add(handlePost);

  // Multi-grip aero bullhorn bars
  for (const side of [-1, 1]) {
    const horn = createTubeStrut(
      [
        [0, 1.03, 0.37],
        [side * 0.15, 1.035, 0.36],
        [side * 0.245, 1.05, 0.42],
        [side * 0.23, 1.085, 0.53],
        [side * 0.13, 1.10, 0.56]
      ],
      0.0185,
      materials.rubberGrip,
      24,
      10
    );
    root.add(horn);

    const endPlug = new THREE.Mesh(
      new THREE.SphereGeometry(0.019, 12, 12),
      materials.champagneBrass
    );
    endPlug.position.set(side * 0.13, 1.10, 0.56);
    root.add(endPlug);

    // Inner aero rest bridge bar
    const innerGrip = createTubeStrut(
      [
        [side * 0.12, 1.035, 0.37],
        [side * 0.11, 1.055, 0.48],
        [side * 0.04, 1.065, 0.52]
      ],
      0.015,
      materials.obsidianSteel,
      14,
      8
    );
    root.add(innerGrip);

    // Twin water bottle cages + metallic bottles mounted on lateral titanium head-tube brackets
    const cageBracket = new THREE.Mesh(
      createBeveledBox(0.075, 0.022, 0.024, 0.004, 0.002),
      materials.obsidianSteel
    );
    cageBracket.position.set(side * 0.056, 0.78, 0.355);
    root.add(cageBracket);

    const cage = new THREE.Mesh(
      new THREE.CylinderGeometry(0.041, 0.039, 0.095, 16, 1, true),
      materials.brushedTitanium
    );
    cage.position.set(side * 0.106, 0.78, 0.34);
    cage.rotation.x = 0.22;
    cage.rotation.z = -side * 0.14;
    root.add(cage);

    const bottle = createLuxuryBottle(
      materials,
      side < 0 ? '#1c2028' : '#808896'
    );
    bottle.scale.setScalar(0.86);
    bottle.position.set(side * 0.106, 0.735, 0.345);
    bottle.rotation.x = 0.22;
    bottle.rotation.z = -side * 0.14;
    root.add(bottle);
  }

  // --- Live Studio Cycling LCD/OLED Console (384x256 dynamic CanvasTexture) ---
  const screenPivot = new THREE.Group();
  screenPivot.position.set(0, 1.245, 0.475);
  screenPivot.rotation.x = 0.26;
  root.add(screenPivot);

  const monitorArm = createTubeStrut(
    [
      [0, -0.20, -0.09],
      [0, -0.10, -0.01],
      [0, -0.02, 0.02]
    ],
    0.018,
    materials.brushedTitanium,
    12,
    10
  );
  screenPivot.add(monitorArm);

  const screenBezel = new THREE.Mesh(
    createBeveledBox(0.39, 0.265, 0.026, 0.018, 0.008),
    materials.matteBlackMetal
  );
  screenPivot.add(screenBezel);

  const screenRim = new THREE.Mesh(
    createBeveledBox(0.398, 0.272, 0.012, 0.02, 0.004),
    materials.champagneBrass
  );
  screenRim.position.z = 0.005;
  screenPivot.add(screenRim);

  const [scrCanvas, scrCtx] = makeCanvas(384, 256);
  const scrTex = new THREE.CanvasTexture(scrCanvas);
  const scrMat = createOledScreenMaterial(scrTex);
  const scrMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.236), scrMat);
  scrMesh.rotation.y = Math.PI;
  scrMesh.position.z = -0.0145;
  screenPivot.add(scrMesh);

  const renderBikeScreen = () => {
    const c = scrCtx;
    const W = 384;
    const H = 256;

    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0a0d16');
    bg.addColorStop(1, '#121724');
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);

    // Header
    c.fillStyle = '#e8c28a';
    c.font = '700 15px "Segoe UI", sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(`AURA CYCLE  ·  0${cfg.unitNumber}`, 16, 20);

    c.fillStyle = running ? '#2be896' : '#f2b262';
    c.font = '700 11px "Segoe UI", sans-serif';
    c.textAlign = 'right';
    c.fillText(running ? '● RIDING' : '● STANDBY', W - 16, 20);

    c.fillStyle = 'rgba(216, 180, 124, 0.28)';
    c.fillRect(14, 34, W - 28, 1.5);

    // Realistic cycling power calculation (Watts)
    const watts = running
      ? Math.round(Math.pow(currentRpm / 60, 1.65) * (35 + resistance * 2.45))
      : 0;
    const zoneColor =
      watts > 290
        ? '#ff455b'
        : watts > 200
          ? '#f2b262'
          : watts > 115
            ? '#2be896'
            : '#7cb8ff';

    // Center Arc Power Gauge
    const cx = 192;
    const cy = 128;
    const rad = 64;
    c.lineWidth = 10;
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    c.beginPath();
    c.arc(cx, cy, rad, Math.PI * 0.78, Math.PI * 2.22);
    c.stroke();

    const powerFrac = THREE.MathUtils.clamp(watts / 400, 0.02, 1);
    c.strokeStyle = zoneColor;
    c.beginPath();
    c.arc(cx, cy, rad, Math.PI * 0.78, Math.PI * (0.78 + powerFrac * 1.44));
    c.stroke();

    c.fillStyle = '#ffffff';
    c.font = '700 38px "Segoe UI", sans-serif';
    c.textAlign = 'center';
    c.fillText(String(watts), cx, cy - 4);
    c.fillStyle = zoneColor;
    c.font = '700 11px "Segoe UI", sans-serif';
    c.fillText('WATTS', cx, cy + 22);

    // Left Column: CADENCE RPM
    c.textAlign = 'left';
    c.fillStyle = '#8b99b4';
    c.font = '600 10px "Segoe UI", sans-serif';
    c.fillText('CADENCE', 18, 66);
    c.fillStyle = '#ffffff';
    c.font = '700 30px "Segoe UI", sans-serif';
    c.fillText(String(Math.round(currentRpm)), 18, 96);
    c.fillStyle = '#d8b47c';
    c.font = '600 11px "Segoe UI", sans-serif';
    c.fillText('RPM', 18, 118);

    // Right Column: RESISTANCE %
    c.textAlign = 'right';
    c.fillStyle = '#8b99b4';
    c.font = '600 10px "Segoe UI", sans-serif';
    c.fillText('RESISTANCE', W - 18, 66);
    c.fillStyle = '#ff5468';
    c.font = '700 30px "Segoe UI", sans-serif';
    c.fillText(`${Math.round(resistance)}%`, W - 18, 96);
    c.fillStyle = '#d8b47c';
    c.font = '600 11px "Segoe UI", sans-serif';
    c.fillText('MAGNETIC', W - 18, 118);

    // Bottom Telemetry Strip
    drawRoundedRect(c, 16, 198, W - 32, 44, 9);
    c.fillStyle = 'rgba(255, 255, 255, 0.042)';
    c.fill();

    const estKmh = running ? (currentRpm * 0.34 + resistance * 0.08).toFixed(1) : '0.0';
    c.textAlign = 'center';
    c.fillStyle = '#8b99b4';
    c.font = '600 10px "Segoe UI", sans-serif';
    c.fillText('SPEED', 82, 211);
    c.fillText('TOTAL OUTPUT', 192, 211);
    c.fillText('ZONE', 302, 211);

    c.fillStyle = '#f4f6fa';
    c.font = '700 15px "Segoe UI", sans-serif';
    c.fillText(`${estKmh} km/h`, 82, 230);
    c.fillText(`${Math.round(outputKj)} kJ`, 192, 230);
    c.fillStyle = zoneColor;
    c.fillText(
      watts > 290 ? 'Z5 PEAK' : watts > 200 ? 'Z4 THRESH' : watts > 115 ? 'Z3 TEMPO' : 'Z1-2 BASE',
      302,
      230
    );

    scrTex.needsUpdate = true;
  };
  renderBikeScreen();

  enableShadows(root, true, true);
  scrMesh.castShadow = false;

  parent.add(root);

  ctx.registerCollider({
    minX: cfg.x - 0.34,
    maxX: cfg.x + 0.34,
    minZ: cfg.z - 0.68,
    maxZ: cfg.z + 0.68
  });
  ctx.registerAO({
    x: cfg.x,
    z: cfg.z,
    w: 0.72,
    d: 1.42,
    rotY: cfg.rotY,
    strength: 0.56,
    blur: 14
  });

  ctx.registerInteractive({
    id: cfg.id,
    name: `智能动感单车 #${cfg.unitNumber}`,
    zone: '有氧甲板',
    description: '水压成型 V 型车架 · 车削配重飞轮 · 实体阳极红磁控阻力旋钮',
    object: root,
    focusPosition: cfg.focusPosition,
    focusTarget: cfg.focusTarget,
    getControls: (): EquipmentControl[] => [
      {
        type: 'toggle',
        key: 'running',
        label: '开始骑行',
        activeLabel: '停止骑行',
        value: running
      },
      {
        type: 'slider',
        key: 'resistance',
        label: '磁控阻力',
        min: 1,
        max: 100,
        step: 1,
        unit: '%',
        value: resistance
      },
      {
        type: 'slider',
        key: 'rpm',
        label: '踏频',
        min: 50,
        max: 120,
        step: 2,
        unit: ' RPM',
        value: targetRpm
      }
    ],
    onControlChange: (key, value) => {
      if (key === 'running' && typeof value === 'boolean') {
        running = value;
        audio.playDoubleBeep(running ? 780 : 600, running ? 1160 : 460);
        renderBikeScreen();
      } else if (key === 'resistance' && typeof value === 'number') {
        resistance = THREE.MathUtils.clamp(value, 1, 100);
        audio.playBeep(480 + resistance * 4.5, 0.045);
        renderBikeScreen();
      } else if (key === 'rpm' && typeof value === 'number') {
        targetRpm = THREE.MathUtils.clamp(value, 50, 120);
        audio.playBeep(640 + targetRpm * 3, 0.05);
        renderBikeScreen();
      }
    },
    onQuickInteract: () => {
      audio.playBeep(900, 0.07);
    },
    update: (rawDt) => {
      const dt = Math.min(rawDt, 0.05);

      // Smoothly turn physical red resistance knob & magnetic caliper
      if (Math.abs(currentKnobRes - resistance) > 0.05) {
        currentKnobRes = THREE.MathUtils.lerp(currentKnobRes, resistance, Math.min(1, dt * 10));
        syncResistanceHardware();
      }

      // Smooth cadence ramp & flywheel inertia
      const goalRpm = running ? targetRpm : 0;
      const damp = running ? 3.6 : 1.4 + resistance * 0.025;
      currentRpm = THREE.MathUtils.lerp(currentRpm, goalRpm, Math.min(1, dt * damp));
      if (!running && currentRpm < 0.15) currentRpm = 0;

      if (currentRpm > 0.05) {
        const radPerSec = (currentRpm / 60) * Math.PI * 2;
        crankAngle = (crankAngle + radPerSec * dt) % (Math.PI * 200);
        syncDrivetrain();

        const watts = Math.pow(currentRpm / 60, 1.65) * (35 + resistance * 2.45);
        outputKj += (watts * dt) / 1000;

        screenTimer += dt;
        if (screenTimer >= 0.1) {
          screenTimer = 0;
          renderBikeScreen();
        }
      }
    }
  });
}

// ============================================================================
// 6. Concept2-Style Luxury Air Rower (AURA RowErg Titanium Edition)
// ============================================================================

function buildAirRower(ctx: SceneContext, parent: THREE.Group): void {
  const { materials, audio } = ctx;
  const pos = LAYOUT.airRower;
  const root = new THREE.Group();
  root.position.set(pos.x, 0, pos.z);
  root.rotation.y = pos.rotY;
  root.name = 'air-rower-1';

  // --- State ---
  let running = false;
  let strokeRate = 26; // s/m (18-36)
  let damper = 6; // 1-10
  let currentDamperAngle = damper;
  let cyclePhase = 0; // [0..1): 0..0.34 drive, 0.34..1.0 recovery
  let whooshFiredThisStroke = false;
  let fanOmega = 0; // rad/s
  let distanceM = 0;
  let currentWatts = 0;
  let currentForce = 0;
  const forceHistory: number[] = new Array(28).fill(0);
  let forceSampleTimer = 0;
  let screenTimer = 0;

  // --- Sleek Brushed Titanium Monorail Extrusion (2.05m rail + front neck = 2.30m frame) ---
  const railY = 0.34;
  const monorail = new THREE.Mesh(
    createBeveledBox(0.088, 0.072, 1.98, 0.012, 0.005),
    materials.brushedTitanium
  );
  monorail.position.set(0, railY, -0.18);
  root.add(monorail);

  // Polished stainless-steel upper seat roller tracks & champagne side inlay
  for (const side of [-1, 1]) {
    const steelTrack = new THREE.Mesh(
      createBeveledBox(0.016, 0.01, 1.94, 0.003, 0.001),
      materials.chromePolished
    );
    steelTrack.position.set(side * 0.036, railY + 0.038, -0.18);
    root.add(steelTrack);

    const railTrim = new THREE.Mesh(
      createBeveledBox(0.006, 0.012, 1.82, 0.002, 0.001),
      materials.champagneBrass
    );
    railTrim.position.set(side * 0.045, railY, -0.18);
    root.add(railTrim);
  }

  // Rear rubber bumper stop
  const rearStop = new THREE.Mesh(
    createBeveledBox(0.098, 0.084, 0.048, 0.014, 0.006),
    materials.matteBlackMetal
  );
  rearStop.position.set(0, railY, -1.17);
  root.add(rearStop);

  // --- Front & Rear Splayed Architectural Support Legs (resting strictly on y = 0) ---
  for (const side of [-1, 1]) {
    // Rear splayed leg
    const rearLeg = createTubeStrut(
      [
        [side * 0.04, railY - 0.02, -1.11],
        [side * 0.16, 0.18, -1.13],
        [side * 0.25, 0.022, -1.14]
      ],
      0.021,
      materials.obsidianSteel,
      14,
      10
    );
    root.add(rearLeg);

    const rearFoot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.04, 0.024, 16),
      materials.rubberGrip
    );
    rearFoot.position.set(side * 0.25, 0.012, -1.14);
    root.add(rearFoot);

    // Front splayed architectural leg
    const frontLeg = createTubeStrut(
      [
        [side * 0.055, 0.44, 0.72],
        [side * 0.19, 0.23, 0.69],
        [side * 0.28, 0.024, 0.66]
      ],
      0.023,
      materials.obsidianSteel,
      16,
      10
    );
    root.add(frontLeg);

    const frontFoot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.042, 0.026, 16),
      materials.rubberGrip
    );
    frontFoot.position.set(side * 0.28, 0.013, 0.66);
    root.add(frontFoot);

    // Front caster transport wheels (touch y = 0)
    const caster = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.038, 0.024, 16),
      materials.rubberGrip
    );
    caster.rotation.z = Math.PI / 2;
    caster.position.set(side * 0.22, 0.038, 0.76);
    root.add(caster);
  }

  // Front cross-brace & sculpted gooseneck flywheel mount
  const frontLegCross = new THREE.Mesh(
    createBeveledBox(0.46, 0.034, 0.044, 0.01, 0.004),
    materials.brushedTitanium
  );
  frontLegCross.position.set(0, 0.14, 0.68);
  root.add(frontLegCross);

  const frontNeck = createTubeStrut(
    [
      [0, railY, 0.62],
      [0, 0.43, 0.74],
      [0, 0.49, 0.90]
    ],
    0.042,
    materials.obsidianSteel,
    14,
    12
  );
  root.add(frontNeck);

  // Chain aperture housing & parked handle cradle hook
  const apertureBox = new THREE.Mesh(
    createBeveledBox(0.11, 0.09, 0.13, 0.014, 0.006),
    materials.matteBlackMetal
  );
  apertureBox.position.set(0, 0.59, 0.74);
  root.add(apertureBox);

  const apertureRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.024, 0.006, 8, 16),
    materials.champagneBrass
  );
  apertureRing.position.set(0, 0.60, 0.675);
  root.add(apertureRing);

  // Handle resting hooks
  for (const side of [-1, 1]) {
    const hook = createTubeStrut(
      [
        [side * 0.09, 0.56, 0.65],
        [side * 0.09, 0.59, 0.58],
        [side * 0.09, 0.625, 0.59]
      ],
      0.007,
      materials.brushedTitanium,
      10,
      8
    );
    root.add(hook);
  }

  // --- Front Perforated Circular Flywheel Fan Cage + Visible 10-Blade Impeller + Damper Lever ---
  const fanZ = 0.92;
  const fanY = 0.49;
  const fanRadius = 0.255;

  const fanGroup = new THREE.Group();
  fanGroup.position.set(0, fanY, fanZ);
  root.add(fanGroup);

  // Sculpted outer perimeter drum bezel (obsidian + brushed titanium lip + champagne pinstripe)
  const cageOuterRing = new THREE.Mesh(
    new THREE.CylinderGeometry(fanRadius, fanRadius, 0.145, 36, 1, true),
    materials.obsidianSteel
  );
  cageOuterRing.rotation.z = Math.PI / 2;
  fanGroup.add(cageOuterRing);

  const { map: perfMap, alphaMap: perfAlpha } = createPerforatedCageTexture();
  const perfMat = new THREE.MeshStandardMaterial({
    map: perfMap,
    alphaMap: perfAlpha,
    transparent: true,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.38,
    metalness: 0.72
  });

  // Left & Right perforated circular intake grilles + brushed titanium rims
  for (const side of [-1, 1]) {
    const grilleDisc = new THREE.Mesh(new THREE.CircleGeometry(fanRadius - 0.012, 32), perfMat);
    grilleDisc.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    grilleDisc.position.x = side * 0.072;
    fanGroup.add(grilleDisc);

    const rimTorus = new THREE.Mesh(
      new THREE.TorusGeometry(fanRadius - 0.006, 0.014, 12, 36),
      materials.brushedTitanium
    );
    rimTorus.rotation.y = Math.PI / 2;
    rimTorus.position.x = side * 0.072;
    fanGroup.add(rimTorus);

    const brassAccent = new THREE.Mesh(
      new THREE.TorusGeometry(fanRadius - 0.025, 0.0045, 8, 36),
      materials.champagneBrass
    );
    brassAccent.rotation.y = Math.PI / 2;
    brassAccent.position.x = side * 0.078;
    fanGroup.add(brassAccent);
  }

  // Visible 10-Blade Spinning Fan Impeller inside cage
  const impellerGroup = new THREE.Group();
  fanGroup.add(impellerGroup);

  const impellerHub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.13, 20),
    materials.chromePolished
  );
  impellerHub.rotation.z = Math.PI / 2;
  impellerGroup.add(impellerHub);

  const impellerBacking = new THREE.Mesh(
    new THREE.CylinderGeometry(fanRadius - 0.032, fanRadius - 0.032, 0.012, 28),
    materials.matteBlackMetal
  );
  impellerBacking.rotation.z = Math.PI / 2;
  impellerGroup.add(impellerBacking);

  // 10 pitched aerodynamic blades with bright champagne/titanium tips for vivid spin visibility
  for (let b = 0; b < 10; b++) {
    const angle = (b / 10) * Math.PI * 2;
    const bladeHolder = new THREE.Group();
    bladeHolder.rotation.x = angle;

    const bladeMesh = new THREE.Mesh(
      createBeveledBox(0.095, 0.175, 0.014, 0.004, 0.002),
      b % 2 === 0 ? materials.brushedTitanium : materials.champagneBrass
    );
    bladeMesh.position.set(0, 0.125, 0);
    // Aerodynamic pitch twist
    bladeMesh.rotation.y = 0.42;
    bladeHolder.add(bladeMesh);

    impellerGroup.add(bladeHolder);
  }

  // Movable 1-10 Damper Scale & Lever (on -X side facing the interior walkway & focus camera!)
  const damperScaleTex = createDamperScaleTexture();
  const damperScaleMat = new THREE.MeshStandardMaterial({
    map: damperScaleTex,
    transparent: true,
    roughness: 0.4,
    metalness: 0.35
  });
  const damperScaleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.32), damperScaleMat);
  damperScaleMesh.rotation.y = -Math.PI / 2;
  damperScaleMesh.position.set(-0.083, 0, 0);
  fanGroup.add(damperScaleMesh);

  const damperLeverPivot = new THREE.Group();
  damperLeverPivot.position.set(-0.09, 0, 0);
  fanGroup.add(damperLeverPivot);

  const damperHub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.018, 14),
    materials.champagneBrass
  );
  damperHub.rotation.z = Math.PI / 2;
  damperLeverPivot.add(damperHub);

  const damperArm = new THREE.Mesh(
    createBeveledBox(0.012, 0.022, 0.19, 0.005, 0.002),
    materials.anodizedRed
  );
  damperArm.position.set(-0.006, 0, 0.095);
  damperLeverPivot.add(damperArm);

  const damperThumbTab = new THREE.Mesh(
    createBeveledBox(0.026, 0.036, 0.032, 0.006, 0.003),
    materials.anodizedRed
  );
  damperThumbTab.position.set(-0.014, 0, 0.195);
  damperLeverPivot.add(damperThumbTab);

  const syncDamperLever = () => {
    const t = (currentDamperAngle - 1) / 9;
    // Matches the 1-10 arc printed on damperScaleTex
    damperLeverPivot.rotation.x = -Math.PI * 0.35 + t * Math.PI * 0.7;
  };
  syncDamperLever();

  // --- Angled Footrests with Adjustable Foot Straps ---
  const footBracket = new THREE.Mesh(
    createBeveledBox(0.38, 0.042, 0.068, 0.01, 0.004),
    materials.obsidianSteel
  );
  footBracket.position.set(0, 0.35, 0.54);
  root.add(footBracket);

  for (const side of [-1, 1]) {
    const footPlate = new THREE.Group();
    footPlate.position.set(side * 0.135, 0.39, 0.52);
    footPlate.rotation.x = -0.78;
    root.add(footPlate);

    const plateBody = new THREE.Mesh(
      createBeveledBox(0.118, 0.27, 0.024, 0.018, 0.006),
      materials.matteBlackMetal
    );
    footPlate.add(plateBody);

    const heelCup = new THREE.Mesh(
      createBeveledBox(0.11, 0.045, 0.055, 0.012, 0.005),
      materials.brushedTitanium
    );
    heelCup.position.set(0, -0.125, -0.022);
    footPlate.add(heelCup);

    const strap = new THREE.Mesh(
      createBeveledBox(0.126, 0.036, 0.048, 0.008, 0.003),
      materials.rubberGrip
    );
    strap.position.set(0, 0.028, -0.022);
    footPlate.add(strap);

    const buckle = new THREE.Mesh(
      createBeveledBox(0.032, 0.042, 0.014, 0.004, 0.002),
      materials.champagneBrass
    );
    buckle.position.set(side * 0.032, 0.028, -0.048);
    footPlate.add(buckle);
  }

  // --- Contoured Ergonomic Sliding Seat on 4 Visible Roller Wheels ---
  const seatGroup = new THREE.Group();
  const seatRestZ = -0.22;
  seatGroup.position.set(0, railY + 0.04, seatRestZ);
  root.add(seatGroup);

  const carriage = new THREE.Mesh(
    createBeveledBox(0.125, 0.036, 0.22, 0.01, 0.004),
    materials.obsidianSteel
  );
  carriage.position.y = 0.034;
  seatGroup.add(carriage);

  // 4 polyurethane & brushed-hub roller wheels resting strictly atop the chrome tracks (y = 0.383)
  for (const sx of [-0.038, 0.038]) {
    for (const sz of [-0.082, 0.082]) {
      const roller = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.018, 0.02, 14),
        materials.rubberGrip
      );
      roller.rotation.z = Math.PI / 2;
      roller.position.set(sx, 0.021, sz);
      seatGroup.add(roller);
    }
  }

  // Contoured ergonomic saddle pad
  const seatCushion = createErgonomicPad(0.32, 0.046, 0.25, materials.stitchedLeather);
  seatCushion.position.y = 0.076;
  seatGroup.add(seatCushion);

  const seatTrim = new THREE.Mesh(
    createBeveledBox(0.24, 0.01, 0.012, 0.003, 0.001),
    materials.champagneBrass
  );
  seatTrim.position.set(0, 0.070, -0.126);
  seatGroup.add(seatTrim);

  // --- Curved Ergonomic Rowing Handle + Real-Time Extending/Retracting Chain Mesh ---
  const handleGroup = new THREE.Group();
  const handleParkZ = 0.59;
  const handleParkY = 0.61;
  handleGroup.position.set(0, handleParkY, handleParkZ);
  root.add(handleGroup);

  const handleBar = createTubeStrut(
    [
      [-0.245, 0, -0.045],
      [-0.12, 0, -0.006],
      [0, 0, 0.01],
      [0.12, 0, -0.006],
      [0.245, 0, -0.045]
    ],
    0.0175,
    materials.rubberGrip,
    20,
    10
  );
  handleGroup.add(handleBar);

  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 12, 12),
      materials.champagneBrass
    );
    cap.position.set(side * 0.245, 0, -0.045);
    handleGroup.add(cap);
  }

  const handleClevis = new THREE.Mesh(
    createBeveledBox(0.036, 0.028, 0.044, 0.007, 0.003),
    materials.brushedTitanium
  );
  handleClevis.position.set(0, 0, 0.024);
  handleGroup.add(handleClevis);

  // Dynamic Real-Time Chain Mesh (anchored at flywheel aperture, stretches cleanly to handle)
  const chainAperturePos = new THREE.Vector3(0, 0.60, 0.69);
  const chainTex = createChainTexture();
  const chainMat = new THREE.MeshStandardMaterial({
    map: chainTex,
    roughness: 0.34,
    metalness: 0.86
  });
  // Unit-length chain geometry along +Y (we orient from aperture -> handle)
  const chainGeo = new THREE.CylinderGeometry(0.0065, 0.0065, 1.0, 8, 1);
  const chainMesh = new THREE.Mesh(chainGeo, chainMat);
  root.add(chainMesh);

  const tmpHandleAnchor = new THREE.Vector3();
  const tmpChainDir = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);

  const updateChainGeometry = () => {
    tmpHandleAnchor.set(0, handleGroup.position.y, handleGroup.position.z + 0.035);
    tmpChainDir.subVectors(tmpHandleAnchor, chainAperturePos);
    const len = Math.max(0.04, tmpChainDir.length());
    tmpChainDir.divideScalar(len);

    chainMesh.position.copy(chainAperturePos).addScaledVector(tmpChainDir, len * 0.5);
    chainMesh.quaternion.setFromUnitVectors(yAxis, tmpChainDir);
    chainMesh.scale.set(1, len, 1);
    // Keep roller-chain links true-to-scale instead of stretching!
    chainTex.repeat.set(1, Math.max(1, len * 14));
  };
  updateChainGeometry();

  // --- Articulated PM5 Backlit LCD Monitor Arm ---
  const monitorArmTube = createTubeStrut(
    [
      [0, 0.56, 0.78],
      [0, 0.78, 0.70],
      [0, 0.92, 0.59]
    ],
    0.019,
    materials.brushedTitanium,
    18,
    10
  );
  root.add(monitorArmTube);

  const monitorKnuckle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 0.056, 16),
    materials.champagneBrass
  );
  monitorKnuckle.rotation.z = Math.PI / 2;
  monitorKnuckle.position.set(0, 0.92, 0.59);
  root.add(monitorKnuckle);

  const pm5Pivot = new THREE.Group();
  pm5Pivot.position.set(0, 0.99, 0.55);
  pm5Pivot.rotation.x = 0.24;
  root.add(pm5Pivot);

  const pm5Body = new THREE.Mesh(
    createBeveledBox(0.245, 0.215, 0.032, 0.016, 0.007),
    materials.matteBlackMetal
  );
  pm5Pivot.add(pm5Body);

  const pm5Trim = new THREE.Mesh(
    createBeveledBox(0.252, 0.222, 0.012, 0.018, 0.004),
    materials.brushedTitanium
  );
  pm5Trim.position.z = 0.006;
  pm5Pivot.add(pm5Trim);

  // Tactile side menu buttons on PM5 bezel
  for (let i = 0; i < 5; i++) {
    const btn = new THREE.Mesh(
      createBeveledBox(0.014, 0.016, 0.008, 0.003, 0.001),
      materials.obsidianSteel
    );
    btn.position.set(-0.104, 0.068 - i * 0.034, -0.016);
    pm5Pivot.add(btn);
  }

  // Dynamic PM5 Backlit LCD Screen (448x384 CanvasTexture)
  const [scrCanvas, scrCtx] = makeCanvas(448, 384);
  const scrTex = new THREE.CanvasTexture(scrCanvas);
  const scrMat = createOledScreenMaterial(scrTex);
  const scrMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.195, 0.172), scrMat);
  scrMesh.rotation.y = Math.PI;
  scrMesh.position.set(0.01, 0, -0.0175);
  pm5Pivot.add(scrMesh);

  const renderPM5Screen = () => {
    const c = scrCtx;
    const W = 448;
    const H = 384;

    // Backlit luxury dark slate PM5 LCD backdrop
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0a131a');
    bg.addColorStop(1, '#0e1d26');
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);

    // Header
    c.fillStyle = '#e8c28a';
    c.font = '700 18px "Segoe UI", sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('AURA ERG  ·  PM5', 18, 24);

    c.fillStyle = running ? '#39f0b2' : '#f2b262';
    c.font = '700 13px "Segoe UI", sans-serif';
    c.textAlign = 'right';
    c.fillText(running ? '● ROWING' : '● READY', W - 18, 24);

    c.fillStyle = 'rgba(130, 224, 210, 0.35)';
    c.fillRect(16, 42, W - 32, 2);

    // Compute realistic Concept2 split (/500m) from watts: watts = 2.8 / (paceSec/500)^3
    const dispWatts = Math.round(currentWatts);
    let splitStr = '--:--.-';
    if (dispWatts > 8) {
      const secPer500 = 500 * Math.cbrt(2.8 / dispWatts);
      const mins = Math.floor(secPer500 / 60);
      const secs = secPer500 - mins * 60;
      splitStr = `${mins}:${secs < 10 ? '0' : ''}${secs.toFixed(1)}`;
    }

    // Large Hero Split Readout (/500m)
    c.textAlign = 'left';
    c.fillStyle = '#79b8b4';
    c.font = '600 13px "Segoe UI", sans-serif';
    c.fillText('PACE / 500M', 20, 66);

    c.fillStyle = '#f2fffd';
    c.font = '700 66px "Segoe UI", monospace';
    c.fillText(splitStr, 20, 118);

    // Right Stroke Rate Box
    drawRoundedRect(c, W - 124, 56, 106, 86, 10);
    c.fillStyle = 'rgba(57, 240, 178, 0.09)';
    c.fill();
    c.strokeStyle = 'rgba(57, 240, 178, 0.32)';
    c.lineWidth = 1.5;
    c.stroke();

    c.textAlign = 'center';
    c.fillStyle = '#79b8b4';
    c.font = '600 12px "Segoe UI", sans-serif';
    c.fillText('RATE', W - 71, 74);
    c.fillStyle = '#ffffff';
    c.font = '700 38px "Segoe UI", sans-serif';
    c.fillText(running ? String(strokeRate) : '0', W - 71, 106);
    c.fillStyle = '#39f0b2';
    c.font = '600 12px "Segoe UI", sans-serif';
    c.fillText('s/m', W - 71, 130);

    // Mid Telemetry Row: WATTS, DISTANCE, DAMPER/DF
    const midCols = [
      { label: 'WATTS', val: `${dispWatts} W` },
      { label: 'DISTANCE', val: `${Math.round(distanceM)} m` },
      { label: 'DAMPER', val: `LVL ${damper}` }
    ];
    drawRoundedRect(c, 18, 156, W - 36, 62, 10);
    c.fillStyle = 'rgba(255, 255, 255, 0.04)';
    c.fill();

    midCols.forEach((col, idx) => {
      const cx = 86 + idx * 138;
      c.textAlign = 'center';
      c.fillStyle = '#7da9ad';
      c.font = '600 12px "Segoe UI", sans-serif';
      c.fillText(col.label, cx, 174);
      c.fillStyle = idx === 2 ? '#e8c28a' : '#f4ffff';
      c.font = '700 22px "Segoe UI", sans-serif';
      c.fillText(col.val, cx, 200);
    });

    // Live Animated Rowing Force Curve Panel
    drawRoundedRect(c, 18, 232, W - 36, 134, 10);
    c.fillStyle = 'rgba(5, 11, 16, 0.78)';
    c.fill();
    c.strokeStyle = 'rgba(216, 180, 124, 0.34)';
    c.lineWidth = 1.4;
    c.stroke();

    c.textAlign = 'left';
    c.fillStyle = '#d8b47c';
    c.font = '600 12px "Segoe UI", sans-serif';
    c.fillText('FORCE CURVE (N)', 30, 250);

    // Subtle graph gridlines
    c.strokeStyle = 'rgba(130, 224, 210, 0.12)';
    c.lineWidth = 1;
    for (let gy = 274; gy <= 346; gy += 24) {
      c.beginPath();
      c.moveTo(30, gy);
      c.lineTo(W - 30, gy);
      c.stroke();
    }

    // Filled & stroked live force curve
    const gx0 = 32;
    const gw = W - 64;
    const gyBase = 352;
    const gh = 86;
    const n = forceHistory.length;

    c.beginPath();
    c.moveTo(gx0, gyBase);
    for (let i = 0; i < n; i++) {
      const px = gx0 + (i / (n - 1)) * gw;
      const py = gyBase - THREE.MathUtils.clamp(forceHistory[i], 0, 1) * gh;
      c.lineTo(px, py);
    }
    c.lineTo(gx0 + gw, gyBase);
    c.closePath();
    const fillGrad = c.createLinearGradient(0, gyBase - gh, 0, gyBase);
    fillGrad.addColorStop(0, 'rgba(57, 240, 178, 0.48)');
    fillGrad.addColorStop(1, 'rgba(57, 240, 178, 0.02)');
    c.fillStyle = fillGrad;
    c.fill();

    c.beginPath();
    for (let i = 0; i < n; i++) {
      const px = gx0 + (i / (n - 1)) * gw;
      const py = gyBase - THREE.MathUtils.clamp(forceHistory[i], 0, 1) * gh;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.strokeStyle = '#47ffbe';
    c.lineWidth = 2.6;
    c.stroke();

    scrTex.needsUpdate = true;
  };
  renderPM5Screen();

  enableShadows(root, true, true);
  scrMesh.castShadow = false;
  damperScaleMesh.castShadow = false;

  parent.add(root);

  ctx.registerCollider({
    minX: pos.x - 0.38,
    maxX: pos.x + 0.38,
    minZ: pos.z - 1.22,
    maxZ: pos.z + 1.22
  });
  ctx.registerAO({
    x: pos.x,
    z: pos.z,
    w: 0.78,
    d: 2.42,
    rotY: pos.rotY,
    strength: 0.56,
    blur: 15
  });

  ctx.registerInteractive({
    id: 'air-rower-1',
    name: '奢华风阻划船机',
    zone: '有氧甲板',
    description: '2.3m 拉丝钛合金单轨 · 10叶可视涡轮风扇 · 1-10档风门 · PM5力曲线表头',
    object: root,
    focusPosition: new THREE.Vector3(pos.x - 1.20, 1.46, pos.z - 1.54),
    focusTarget: new THREE.Vector3(pos.x, 0.62, pos.z + 0.08),
    getControls: (): EquipmentControl[] => [
      {
        type: 'toggle',
        key: 'running',
        label: '开始划船',
        activeLabel: '停止划船',
        value: running
      },
      {
        type: 'slider',
        key: 'strokeRate',
        label: '桨频',
        min: 18,
        max: 36,
        step: 1,
        unit: ' s/m',
        value: strokeRate
      },
      {
        type: 'slider',
        key: 'damper',
        label: '风阻档位',
        min: 1,
        max: 10,
        step: 1,
        unit: ' 档',
        value: damper
      }
    ],
    onControlChange: (key, value) => {
      if (key === 'running' && typeof value === 'boolean') {
        running = value;
        if (running) {
          cyclePhase = 0;
          whooshFiredThisStroke = false;
        }
        audio.playDoubleBeep(running ? 740 : 560, running ? 1080 : 420);
        renderPM5Screen();
      } else if (key === 'strokeRate' && typeof value === 'number') {
        strokeRate = THREE.MathUtils.clamp(value, 18, 36);
        audio.playBeep(620 + strokeRate * 10, 0.05);
        renderPM5Screen();
      } else if (key === 'damper' && typeof value === 'number') {
        damper = THREE.MathUtils.clamp(value, 1, 10);
        audio.playPinClick();
        renderPM5Screen();
      }
    },
    onQuickInteract: () => {
      audio.playBeep(820, 0.075);
    },
    update: (rawDt) => {
      const dt = Math.min(rawDt, 0.05);

      // Smoothly move physical damper lever
      if (Math.abs(currentDamperAngle - damper) > 0.01) {
        currentDamperAngle = THREE.MathUtils.lerp(currentDamperAngle, damper, Math.min(1, dt * 12));
        syncDamperLever();
      }

      // Aerodynamic drag factor scales realistically with damper setting 1..10
      const dragCoeff = 0.018 + damper * 0.0055;

      if (running) {
        const strokesPerSec = strokeRate / 60;
        const prevPhase = cyclePhase;
        cyclePhase = (cyclePhase + strokesPerSec * dt) % 1;
        if (cyclePhase < prevPhase) {
          whooshFiredThisStroke = false;
        }

        const driveEnd = 0.34;
        let seatZ: number;
        let handleZ: number;
        let handleY: number;

        if (cyclePhase < driveEnd) {
          // --- DRIVE PHASE (Catch -> Finish): strong leg push + handle pull + fan acceleration ---
          const u = cyclePhase / driveEnd;
          // Smooth S-curve drive progress
          const ease = u * u * (3 - 2 * u);
          const legEase = Math.min(1, u / 0.78);
          const legSmooth = legEase * legEase * (3 - 2 * legEase);

          seatZ = THREE.MathUtils.lerp(0.24, -0.58, legSmooth);
          handleZ = THREE.MathUtils.lerp(0.56, -0.44, ease);
          handleY = THREE.MathUtils.lerp(0.60, 0.69, ease);

          // Bell-shaped rowing drive force pulse
          currentForce = Math.sin(u * Math.PI) * (0.55 + damper * 0.045);

          // Accelerate 10-blade turbine impeller during drive
          const targetDriveOmega = 24 + strokeRate * 0.65 + damper * 1.1;
          fanOmega += (targetDriveOmega - fanOmega) * Math.min(1, dt * 7.5) + currentForce * 14 * dt;

          // Trigger authentic air-flywheel whoosh ONCE per drive stroke!
          if (!whooshFiredThisStroke && u >= 0.08) {
            whooshFiredThisStroke = true;
            audio.playWhoosh(420, 0.28);
          }
        } else {
          // --- RECOVERY PHASE (Finish -> Catch): hands away, seat glides smoothly forward, fan coasts ---
          const r = (cyclePhase - driveEnd) / (1 - driveEnd);
          const easeRec = 0.5 - 0.5 * Math.cos(r * Math.PI);
          // Hands extend slightly earlier than seat slides forward (real rowing technique!)
          const handR = THREE.MathUtils.clamp(r * 1.25, 0, 1);
          const handEase = 0.5 - 0.5 * Math.cos(handR * Math.PI);
          const seatR = THREE.MathUtils.clamp((r - 0.14) / 0.86, 0, 1);
          const seatEase = 0.5 - 0.5 * Math.cos(seatR * Math.PI);

          seatZ = THREE.MathUtils.lerp(-0.58, 0.24, seatEase);
          handleZ = THREE.MathUtils.lerp(-0.44, 0.56, handEase);
          handleY = THREE.MathUtils.lerp(0.69, 0.60, easeRec);

          currentForce = Math.max(0, currentForce - dt * 4.5);
          // Realistic quadratic air drag coast-down
          fanOmega = Math.max(0, fanOmega - dragCoeff * fanOmega * fanOmega * dt);
        }

        seatGroup.position.z = seatZ;
        handleGroup.position.set(0, handleY, handleZ);
        updateChainGeometry();

        // Derived watts & distance from live flywheel angular velocity
        const rawWatts = 0.0085 * (0.7 + damper * 0.08) * Math.pow(fanOmega, 2.55);
        currentWatts = THREE.MathUtils.lerp(currentWatts, rawWatts, Math.min(1, dt * 6));
        if (currentWatts > 2) {
          const speedMps = Math.cbrt(currentWatts / 2.8);
          distanceM += speedMps * dt;
        }
      } else {
        // Smoothly return handle to parked hook cradle & seat to neutral rest while fan coasts down
        seatGroup.position.z = THREE.MathUtils.lerp(seatGroup.position.z, seatRestZ, Math.min(1, dt * 4));
        handleGroup.position.z = THREE.MathUtils.lerp(handleGroup.position.z, handleParkZ, Math.min(1, dt * 5));
        handleGroup.position.y = THREE.MathUtils.lerp(handleGroup.position.y, handleParkY, Math.min(1, dt * 5));
        updateChainGeometry();

        currentForce = Math.max(0, currentForce - dt * 4);
        fanOmega = Math.max(0, fanOmega - (dragCoeff * fanOmega * fanOmega + 2.2) * dt);
        currentWatts = THREE.MathUtils.lerp(currentWatts, 0, Math.min(1, dt * 3.5));
      }

      // Spin 10-blade fan impeller
      if (fanOmega > 0.02) {
        impellerGroup.rotation.x -= fanOmega * dt;
      }

      // Sample force curve history & refresh PM5 LCD (~10 Hz while active or coasting)
      if (running || fanOmega > 0.1 || currentWatts > 0.5) {
        forceSampleTimer += dt;
        if (forceSampleTimer >= 0.055) {
          forceSampleTimer = 0;
          forceHistory.shift();
          forceHistory.push(currentForce);
        }

        screenTimer += dt;
        if (screenTimer >= 0.1) {
          screenTimer = 0;
          renderPM5Screen();
        }
      }
    }
  });
}

// ============================================================================
// Public Cardio Zone Entry Point
// ============================================================================

export function buildCardioZone(ctx: SceneContext): void {
  const cardioGroup = new THREE.Group();
  cardioGroup.name = 'zone-cardio-deck';

  // 1. Luxury Commercial Treadmill #1 (gently running at 8.0 km/h on load so the gym feels alive)
  buildTreadmill(ctx, cardioGroup, {
    id: 'treadmill-1',
    unitNumber: 1,
    x: LAYOUT.treadmill1.x,
    z: LAYOUT.treadmill1.z,
    rotY: LAYOUT.treadmill1.rotY,
    initialRunning: true,
    initialSpeed: 8.0,
    initialIncline: 1.5,
    focusPosition: new THREE.Vector3(LAYOUT.treadmill1.x - 1.05, 1.66, LAYOUT.treadmill1.z - 1.80),
    focusTarget: new THREE.Vector3(LAYOUT.treadmill1.x, 1.06, LAYOUT.treadmill1.z + 0.16)
  });

  // 2. Luxury Commercial Treadmill #2 (sleek standby ready to start)
  buildTreadmill(ctx, cardioGroup, {
    id: 'treadmill-2',
    unitNumber: 2,
    x: LAYOUT.treadmill2.x,
    z: LAYOUT.treadmill2.z,
    rotY: LAYOUT.treadmill2.rotY,
    initialRunning: false,
    initialSpeed: 9.5,
    initialIncline: 0.0,
    focusPosition: new THREE.Vector3(LAYOUT.treadmill2.x + 1.04, 1.66, LAYOUT.treadmill2.z - 1.80),
    focusTarget: new THREE.Vector3(LAYOUT.treadmill2.x, 1.06, LAYOUT.treadmill2.z + 0.16)
  });

  // 3. Commercial Elliptical Cross-Trainer
  buildElliptical(ctx, cardioGroup);

  // 4. Smart Studio Spin Bike #1
  buildSpinBike(ctx, cardioGroup, {
    id: 'spin-bike-1',
    unitNumber: 1,
    x: LAYOUT.spinBike1.x,
    z: LAYOUT.spinBike1.z,
    rotY: LAYOUT.spinBike1.rotY,
    initialResistance: 42,
    initialRpm: 82,
    focusPosition: new THREE.Vector3(LAYOUT.spinBike1.x - 1.02, 1.50, LAYOUT.spinBike1.z - 1.54),
    focusTarget: new THREE.Vector3(LAYOUT.spinBike1.x, 0.88, LAYOUT.spinBike1.z + 0.06)
  });

  // 5. Smart Studio Spin Bike #2
  buildSpinBike(ctx, cardioGroup, {
    id: 'spin-bike-2',
    unitNumber: 2,
    x: LAYOUT.spinBike2.x,
    z: LAYOUT.spinBike2.z,
    rotY: LAYOUT.spinBike2.rotY,
    initialResistance: 55,
    initialRpm: 90,
    focusPosition: new THREE.Vector3(LAYOUT.spinBike2.x + 1.00, 1.50, LAYOUT.spinBike2.z - 1.54),
    focusTarget: new THREE.Vector3(LAYOUT.spinBike2.x, 0.88, LAYOUT.spinBike2.z + 0.06)
  });

  // 6. Concept2-Style Luxury Air Rower
  buildAirRower(ctx, cardioGroup);

  ctx.scene.add(cardioGroup);
  ctx.registerAssemblyGroup(cardioGroup, 3);
}
