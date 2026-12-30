import * as THREE from 'three';
import { mergeStaticMeshes } from '../../core/meshBatcher';
import { LAYOUT } from '../../core/floorplan';
import type { EquipmentControl, SceneContext } from '../../core/types';
import {
  createBeveledBox,
  createErgonomicPad,
  createOlympicBarbell,
  createOlympicPlate,
  createTubeStrut,
  enableShadows
} from '../../materials/geometryHelpers';
import type { MaterialLibrary } from '../../materials/materialFactory';

const ZONE_LABEL = '自由重量区';

/** Plate widths matching geometryHelpers.ts createOlympicPlate */
function getPlateWidth(kg: number): number {
  if (kg === 25) return 0.062;
  if (kg === 20) return 0.052;
  if (kg === 15) return 0.044;
  if (kg === 10) return 0.036;
  return 0.026;
}

/** Decomposes per-side load into competition bumper plates */
function decomposeSidePlates(totalKg: number): number[] {
  const perSide = Math.max(0, Math.round((totalKg - 20) / 2));
  const result: number[] = [];
  let rem = perSide;
  const denoms = [25, 20, 15, 10, 5];
  for (const d of denoms) {
    while (rem >= d) {
      result.push(d);
      rem -= d;
    }
  }
  return result;
}

/** Safely clears dynamically generated child meshes and disposes only their geometries */
function clearGroupGeometries(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
  }
}

/** Creates an anodized red competition Lock-Jaw barbell collar */
function createLockJawCollar(materials: MaterialLibrary): THREE.Group {
  const collar = new THREE.Group();

  const bodyGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.042, 24);
  bodyGeo.rotateZ(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, materials.anodizedRed);
  body.castShadow = true;
  body.receiveShadow = true;
  collar.add(body);

  const innerRingGeo = new THREE.CylinderGeometry(0.027, 0.027, 0.045, 18);
  innerRingGeo.rotateZ(Math.PI / 2);
  const innerRing = new THREE.Mesh(innerRingGeo, materials.rubberGrip);
  collar.add(innerRing);

  const latchGeo = createBeveledBox(0.034, 0.018, 0.056, 0.005, 0.003);
  const latch = new THREE.Mesh(latchGeo, materials.obsidianSteel);
  latch.position.set(0, 0.042, 0.012);
  latch.rotation.x = -0.25;
  collar.add(latch);

  const hingePinGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.046, 10);
  hingePinGeo.rotateZ(Math.PI / 2);
  const hingePin = new THREE.Mesh(hingePinGeo, materials.chromePolished);
  hingePin.position.set(0, 0.039, -0.016);
  collar.add(hingePin);

  return collar;
}

/** Populates symmetrical competition bumper plates + anodized red collars on an Olympic barbell */
function populateBarbellPlates(
  platesGroup: THREE.Group,
  totalKg: number,
  materials: MaterialLibrary
): void {
  clearGroupGeometries(platesGroup);
  const sidePlates = decomposeSidePlates(totalKg);
  const sleeveStart = 0.692;
  const plateGap = 0.003;

  for (const side of [-1, 1]) {
    let cursor = sleeveStart;
    for (const kg of sidePlates) {
      const pw = getPlateWidth(kg);
      const plate = createOlympicPlate(kg, materials);
      plate.position.x = side * (cursor + pw / 2);
      platesGroup.add(plate);
      cursor += pw + plateGap;
    }
    const collar = createLockJawCollar(materials);
    collar.position.x = side * (cursor + 0.023);
    platesGroup.add(collar);
  }
  enableShadows(platesGroup, true, true);
}

/** Creates matching brushed warm oak strip material for platform fore/aft aprons */
function createWarmOakStripMaterial(): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#a37b4f';
  ctx.fillRect(0, 0, 256, 256);
  let seed = 777;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let y = 0; y < 256; y += 2) {
    const v = Math.sin(y * 0.08) * 12 + (rand() - 0.5) * 10;
    ctx.fillStyle = `rgb(${(162 + v) | 0},${(122 + v * 0.8) | 0},${(78 + v * 0.6) | 0})`;
    ctx.fillRect(0, y, 256, 2);
  }
  ctx.strokeStyle = 'rgba(60, 40, 20, 0.25)';
  ctx.lineWidth = 2;
  for (let y = 32; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.36,
    metalness: 0.06
  });
}

/** Creates an embossed competition kettlebell weight emblem material */
function createKettlebellBadgeMaterial(kg: number, bandColor: string): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#17191f';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = bandColor;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(64, 64, 54, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#f3f5f8';
  ctx.font = '800 42px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${kg}`, 64, 56);
  ctx.fillStyle = '#d8b47c';
  ctx.font = '700 15px "Segoe UI", sans-serif';
  ctx.fillText('KG', 64, 92);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.42,
    metalness: 0.25
  });
}

/** Smooth cubic ease-in-out helper */
function smoothstep01(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

// ============================================================================
// 1. COMPETITION POWER RACK + OLYMPIC LIFTING PLATFORM + LOADABLE BARBELL
// ============================================================================
function buildPowerRackStation(ctx: SceneContext, parent: THREE.Group): void {
  const { materials, audio } = ctx;
  const pos = LAYOUT.powerRack;
  const root = new THREE.Group();
  root.name = 'power-rack-station';
  root.position.set(pos.x, 0, pos.z);
  root.rotation.y = pos.rotY;
  parent.add(root);

  const platW = 2.8;
  const platD = 2.4;
  const platH = 0.046;
  const borderT = 0.02;

  // --- Olympic Lifting Platform (2.8m W x 2.4m D x 0.046m H) ---
  const platformGroup = new THREE.Group();
  root.add(platformGroup);

  // Beveled obsidian steel perimeter border rails
  const fbRailGeo = createBeveledBox(platW, platH, borderT * 2, 0.008, 0.005);
  for (const sz of [-1, 1]) {
    const rail = new THREE.Mesh(fbRailGeo, materials.obsidianSteel);
    rail.position.set(0, platH / 2, sz * (platD / 2 - borderT));
    platformGroup.add(rail);
  }
  const lrRailGeo = createBeveledBox(borderT * 2, platH, platD - borderT * 3, 0.008, 0.005);
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(lrRailGeo, materials.obsidianSteel);
    rail.position.set(sx * (platW / 2 - borderT), platH / 2, 0);
    platformGroup.add(rail);
  }

  // Champagne-brass corner reinforcement gussets + recessed hex bolts
  const cornerPlateGeo = createBeveledBox(0.11, 0.008, 0.11, 0.006, 0.002);
  const cornerBoltGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.012, 8);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const plate = new THREE.Mesh(cornerPlateGeo, materials.champagneBrass);
      plate.position.set(sx * (platW / 2 - 0.055), platH + 0.001, sz * (platD / 2 - 0.055));
      platformGroup.add(plate);
      const bolt = new THREE.Mesh(cornerBoltGeo, materials.chromePolished);
      bolt.position.set(sx * (platW / 2 - 0.055), platH + 0.003, sz * (platD / 2 - 0.055));
      platformGroup.add(bolt);
    }
  }

  // Central 1.16m wide brushed oak wood deck (1.16x1.16 medallion center + fore/aft oak planks)
  const oakW = 1.16;
  const innerD = platD - borderT * 4;
  const warmOakMat = createWarmOakStripMaterial();

  const oakBase = new THREE.Mesh(
    createBeveledBox(oakW, platH - 0.004, innerD, 0.004, 0.003),
    warmOakMat
  );
  oakBase.position.set(0, (platH - 0.004) / 2, 0);
  platformGroup.add(oakBase);

  // Undistorted 1.16m x 1.16m AURA OLYMPIC medallion inlay centered on the main lifting deck
  const medallionGeo = new THREE.PlaneGeometry(oakW - 0.01, oakW - 0.01);
  medallionGeo.rotateX(-Math.PI / 2);
  const medallion = new THREE.Mesh(medallionGeo, materials.liftingOak);
  medallion.position.set(0, platH - 0.0015, 0.14);
  medallion.receiveShadow = true;
  platformGroup.add(medallion);

  // Flush champagne-brass divider strips flanking the central oak inlay
  const brassStripGeo = createBeveledBox(0.012, 0.006, innerD, 0.002, 0.001);
  for (const sx of [-1, 1]) {
    const strip = new THREE.Mesh(brassStripGeo, materials.champagneBrass);
    strip.position.set(sx * (oakW / 2 + 0.005), platH - 0.001, 0);
    platformGroup.add(strip);
  }

  // Twin 0.8m wide heavy matte rubber bumper drop zones (segmented into 3 heavy shock tiles per side)
  const dropZoneW = 0.785;
  const tileCountZ = 3;
  const tileD = (innerD - 0.012) / tileCountZ;
  const rubberTileGeo = createBeveledBox(dropZoneW, platH - 0.002, tileD - 0.005, 0.008, 0.004);
  for (const sx of [-1, 1]) {
    const cx = sx * (oakW / 2 + 0.012 + dropZoneW / 2);
    for (let i = 0; i < tileCountZ; i++) {
      const cz = -innerD / 2 + tileD * (i + 0.5) + 0.006;
      const tile = new THREE.Mesh(rubberTileGeo, materials.rubberGrip);
      tile.position.set(cx, (platH - 0.002) / 2, cz);
      platformGroup.add(tile);
    }
  }

  // --- Competition 4-Post Power Rack (1.26m interior width x 1.15m depth x 2.34m height) ---
  const rackGroup = new THREE.Group();
  rackGroup.position.y = platH;
  root.add(rackGroup);

  const postSize = 0.08;
  const postX = 1.26 / 2 + postSize / 2; // ±0.67m (exact 1.26m interior clearance)
  const rackDepth = 1.15;
  const zNorth = -0.96; // Mirror-side uprights (J-cup side)
  const zSouth = zNorth + rackDepth; // +0.19m (Room-facing portal + rear horn posts)
  const rackH = 2.34;

  // 4 Heavy Beveled 80x80mm Obsidian Steel Uprights + Bolted Footplates
  const uprightGeo = createBeveledBox(postSize, rackH, postSize, 0.01, 0.005);
  const footPlateGeo = createBeveledBox(0.22, 0.014, 0.22, 0.014, 0.004);
  const footBoltGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.018, 8);
  const postCoords: [number, number][] = [
    [-postX, zNorth],
    [postX, zNorth],
    [-postX, zSouth],
    [postX, zSouth]
  ];

  for (const [px, pz] of postCoords) {
    const upright = new THREE.Mesh(uprightGeo, materials.obsidianSteel);
    upright.position.set(px, rackH / 2, pz);
    rackGroup.add(upright);

    // Top chrome end cap
    const topCap = new THREE.Mesh(
      createBeveledBox(postSize + 0.006, 0.014, postSize + 0.006, 0.008, 0.003),
      materials.brushedTitanium
    );
    topCap.position.set(px, rackH + 0.004, pz);
    rackGroup.add(topCap);

    // Heavy bolted footplate
    const foot = new THREE.Mesh(footPlateGeo, materials.matteBlackMetal);
    foot.position.set(px, 0.007, pz);
    rackGroup.add(foot);

    for (const bx of [-0.075, 0.075]) {
      for (const bz of [-0.075, 0.075]) {
        const bolt = new THREE.Mesh(footBoltGeo, materials.chromePolished);
        bolt.position.set(px + bx, 0.014, pz + bz);
        rackGroup.add(bolt);
      }
    }
  }

  // InstancedMesh Chrome Adjustment Pin-Holes up all 4 uprights (all 4 faces!)
  const holeLevels = 34;
  const holeStartY = 0.24;
  const holeStepY = 0.056;
  const totalHoles = postCoords.length * holeLevels * 4;

  const ringGeo = new THREE.CylinderGeometry(0.0115, 0.0115, 0.004, 12);
  const boreGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.0055, 10);
  const ringInst = new THREE.InstancedMesh(ringGeo, materials.chromePolished, totalHoles);
  const boreInst = new THREE.InstancedMesh(boreGeo, materials.matteBlackMetal, totalHoles);

  const dummy = new THREE.Object3D();
  let hIdx = 0;
  const halfPost = postSize / 2;

  for (const [px, pz] of postCoords) {
    for (let lv = 0; lv < holeLevels; lv++) {
      const hy = holeStartY + lv * holeStepY;
      // +Z and -Z faces
      for (const sz of [-1, 1]) {
        dummy.position.set(px, hy, pz + sz * (halfPost + 0.0005));
        dummy.rotation.set(Math.PI / 2, 0, 0);
        dummy.updateMatrix();
        ringInst.setMatrixAt(hIdx, dummy.matrix);
        boreInst.setMatrixAt(hIdx, dummy.matrix);
        hIdx++;
      }
      // +X and -X faces
      for (const sx of [-1, 1]) {
        dummy.position.set(px + sx * (halfPost + 0.0005), hy, pz);
        dummy.rotation.set(0, 0, Math.PI / 2);
        dummy.updateMatrix();
        ringInst.setMatrixAt(hIdx, dummy.matrix);
        boreInst.setMatrixAt(hIdx, dummy.matrix);
        hIdx++;
      }
    }
  }
  ringInst.instanceMatrix.needsUpdate = true;
  boreInst.instanceMatrix.needsUpdate = true;
  rackGroup.add(ringInst, boreInst);

  // Lower side tie-beams & top side crossbeams + triangular CNC gusset brackets
  const sideBeamGeo = createBeveledBox(0.068, 0.076, rackDepth - postSize, 0.008, 0.004);
  const gussetGeo = createBeveledBox(0.022, 0.14, 0.14, 0.008, 0.003);
  const midZ = (zNorth + zSouth) / 2;

  for (const sx of [-1, 1]) {
    const lowBeam = new THREE.Mesh(sideBeamGeo, materials.obsidianSteel);
    lowBeam.position.set(sx * postX, 0.08, midZ);
    rackGroup.add(lowBeam);

    const topBeam = new THREE.Mesh(sideBeamGeo, materials.obsidianSteel);
    topBeam.position.set(sx * postX, rackH - 0.065, midZ);
    rackGroup.add(topBeam);

    // Titanium accent trim strip along top side beam
    const trim = new THREE.Mesh(
      createBeveledBox(0.072, 0.012, rackDepth - postSize - 0.08, 0.003, 0.001),
      materials.brushedTitanium
    );
    trim.position.set(sx * postX, rackH - 0.065, midZ);
    rackGroup.add(trim);

    // Architectural corner gussets with champagne brass rivets
    for (const sz of [zNorth + 0.09, zSouth - 0.09]) {
      const gus = new THREE.Mesh(gussetGeo, materials.matteBlackMetal);
      gus.position.set(sx * postX, rackH - 0.15, sz);
      rackGroup.add(gus);
    }
  }

  // Top North & South Architectural Header Crossbeams
  const headerSpan = 1.26;
  const northHeader = new THREE.Mesh(
    createBeveledBox(headerSpan, 0.13, 0.068, 0.01, 0.005),
    materials.obsidianSteel
  );
  northHeader.position.set(0, rackH - 0.085, zNorth);
  rackGroup.add(northHeader);

  // Champagne-brass AURA Logo Plaque on top north header (dual-sided so visible from room & mirror!)
  const auraTex = materials.createSignTexture('AURA', 'COMPETITION SERIES', {
    bg: '#161820',
    fg: '#f6ebd6',
    accent: '#d8b47c',
    w: 512,
    h: 128
  });
  const auraSignMat = new THREE.MeshStandardMaterial({
    map: auraTex,
    roughness: 0.28,
    metalness: 0.35
  });

  const brassFrameGeo = createBeveledBox(0.68, 0.16, 0.022, 0.01, 0.004);
  const signFaceGeo = new THREE.PlaneGeometry(0.62, 0.125);

  // Plaque on the South top header (facing the room & user focus view!)
  const southHeader = new THREE.Mesh(
    createBeveledBox(headerSpan, 0.10, 0.068, 0.01, 0.005),
    materials.obsidianSteel
  );
  southHeader.position.set(0, rackH - 0.07, zSouth);
  rackGroup.add(southHeader);

  const plaqueSouthFrame = new THREE.Mesh(brassFrameGeo, materials.champagneBrass);
  plaqueSouthFrame.position.set(0, rackH + 0.015, zSouth);
  rackGroup.add(plaqueSouthFrame);

  const plaqueSouthFaceFront = new THREE.Mesh(signFaceGeo, auraSignMat);
  plaqueSouthFaceFront.position.set(0, rackH + 0.015, zSouth + 0.012);
  rackGroup.add(plaqueSouthFaceFront);

  const plaqueSouthFaceBack = new THREE.Mesh(signFaceGeo, auraSignMat);
  plaqueSouthFaceBack.position.set(0, rackH + 0.015, zSouth - 0.012);
  plaqueSouthFaceBack.rotation.y = Math.PI;
  rackGroup.add(plaqueSouthFaceBack);

  // Subtle brass accent plate on north header too
  const northBrassPlate = new THREE.Mesh(
    createBeveledBox(0.56, 0.086, 0.074, 0.008, 0.003),
    materials.champagneBrass
  );
  northBrassPlate.position.set(0, rackH - 0.085, zNorth);
  rackGroup.add(northBrassPlate);

  // Multi-Grip Diamond-Knurled Pull-Up Bar across the front top (south portal & north arch)
  const pullupGroup = new THREE.Group();
  pullupGroup.position.set(0, rackH - 0.07, zSouth + 0.04);
  rackGroup.add(pullupGroup);

  // Side mounting brackets projecting forward from south top beam
  for (const sx of [-0.56, 0.56]) {
    const brk = new THREE.Mesh(
      createBeveledBox(0.036, 0.085, 0.19, 0.008, 0.003),
      materials.obsidianSteel
    );
    brk.position.set(sx, 0, 0.08);
    pullupGroup.add(brk);
  }
  // Main diamond-knurled pull-up shaft
  const mainPullBar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.016, 1.16, 18),
    materials.knurledChrome
  );
  mainPullBar.rotation.z = Math.PI / 2;
  mainPullBar.position.set(0, 0.01, 0.155);
  pullupGroup.add(mainPullBar);

  // Wide angled neutral grip handles + narrow parallel grip horns
  for (const sx of [-1, 1]) {
    const wideHorn = createTubeStrut(
      [
        [sx * 0.44, 0.01, 0.155],
        [sx * 0.48, 0.005, 0.25],
        [sx * 0.51, -0.005, 0.30]
      ],
      0.015,
      materials.knurledChrome,
      14,
      10
    );
    pullupGroup.add(wideHorn);

    const endBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 12, 12),
      materials.champagneBrass
    );
    endBall.position.set(sx * 0.51, -0.005, 0.30);
    pullupGroup.add(endBall);

    const narrowGrip = createTubeStrut(
      [
        [sx * 0.14, 0.01, 0.03],
        [sx * 0.14, 0.01, 0.155],
        [sx * 0.14, 0.01, 0.26]
      ],
      0.0145,
      materials.knurledChrome,
      12,
      10
    );
    pullupGroup.add(narrowGrip);

    const narrowCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.017, 12, 12),
      materials.champagneBrass
    );
    narrowCap.position.set(sx * 0.14, 0.01, 0.26);
    pullupGroup.add(narrowCap);
  }

  // --- Heavy Steel J-Cups with Black UHMW Liner Pads (on North Uprights) ---
  const jCupY = 1.414; // Relative to platform top (world Y = 1.46m)
  const jCupBarZ = zNorth + 0.09; // -0.87m local Z

  for (const sx of [-1, 1]) {
    const jcup = new THREE.Group();
    jcup.position.set(sx * postX, jCupY, zNorth);

    // Wrap-around steel mounting sleeve
    const wrap = new THREE.Mesh(
      createBeveledBox(postSize + 0.024, 0.16, postSize + 0.026, 0.008, 0.003),
      materials.matteBlackMetal
    );
    jcup.add(wrap);

    // Chrome quick-lock hitch pin with brass knob
    const pin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, postSize + 0.058, 12),
      materials.chromePolished
    );
    pin.rotation.z = Math.PI / 2;
    pin.position.set(0, 0.025, 0);
    jcup.add(pin);

    const pinKnob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017, 0.017, 0.014, 14),
      materials.champagneBrass
    );
    pinKnob.rotation.z = Math.PI / 2;
    pinKnob.position.set(sx * (postSize / 2 + 0.032), 0.025, 0);
    jcup.add(pinKnob);

    // J-hook cradle projecting inward (+Z)
    const cradleBase = new THREE.Mesh(
      createBeveledBox(0.068, 0.026, 0.11, 0.005, 0.003),
      materials.obsidianSteel
    );
    cradleBase.position.set(-sx * 0.012, -0.028, 0.082);
    jcup.add(cradleBase);

    const frontLip = new THREE.Mesh(
      createBeveledBox(0.068, 0.058, 0.022, 0.005, 0.003),
      materials.obsidianSteel
    );
    frontLip.position.set(-sx * 0.012, -0.005, 0.13);
    jcup.add(frontLip);

    // Thick Black UHMW Protective Liner Pads
    const uhmwSeat = new THREE.Mesh(
      createBeveledBox(0.062, 0.014, 0.086, 0.004, 0.002),
      materials.rubberGrip
    );
    uhmwSeat.position.set(-sx * 0.012, -0.012, 0.084);
    jcup.add(uhmwSeat);

    const uhmwBack = new THREE.Mesh(
      createBeveledBox(0.062, 0.11, 0.014, 0.004, 0.002),
      materials.rubberGrip
    );
    uhmwBack.position.set(-sx * 0.012, 0.02, 0.048);
    jcup.add(uhmwBack);

    rackGroup.add(jcup);
  }

  // --- Height-Adjustable Safety Spotter Arms (Low / Mid / High) ---
  const safetyHeights: Record<'low' | 'mid' | 'high', number> = {
    low: 0.58,
    mid: 0.76,
    high: 0.94
  };
  let safetyKey: 'low' | 'mid' | 'high' = 'mid';
  let currentSafetyY = safetyHeights[safetyKey];

  const safetyArmsGroup = new THREE.Group();
  safetyArmsGroup.position.y = currentSafetyY;
  rackGroup.add(safetyArmsGroup);

  const armLen = rackDepth - postSize - 0.01;
  const armBeamGeo = createBeveledBox(0.068, 0.052, armLen, 0.007, 0.003);
  const armUhmwGeo = createBeveledBox(0.062, 0.012, armLen - 0.04, 0.004, 0.002);
  const armBracketGeo = createBeveledBox(postSize + 0.026, 0.11, postSize + 0.024, 0.008, 0.003);

  for (const sx of [-1, 1]) {
    const beam = new THREE.Mesh(armBeamGeo, materials.obsidianSteel);
    beam.position.set(sx * postX, 0, midZ);
    safetyArmsGroup.add(beam);

    const uhmw = new THREE.Mesh(armUhmwGeo, materials.rubberGrip);
    uhmw.position.set(sx * postX, 0.03, midZ);
    safetyArmsGroup.add(uhmw);

    // Subtle champagne-brass safety side stripe
    const stripe = new THREE.Mesh(
      createBeveledBox(0.072, 0.008, armLen - 0.12, 0.002, 0.001),
      materials.champagneBrass
    );
    stripe.position.set(sx * postX, 0, midZ);
    safetyArmsGroup.add(stripe);

    for (const pz of [zNorth, zSouth]) {
      const brk = new THREE.Mesh(armBracketGeo, materials.matteBlackMetal);
      brk.position.set(sx * postX, -0.01, pz);
      safetyArmsGroup.add(brk);

      const lockPin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0095, 0.0095, postSize + 0.054, 10),
        materials.chromePolished
      );
      lockPin.rotation.z = Math.PI / 2;
      lockPin.position.set(sx * postX, -0.01, pz);
      safetyArmsGroup.add(lockPin);

      const lockHandle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.015, 0.014, 12),
        materials.anodizedRed
      );
      lockHandle.rotation.z = Math.PI / 2;
      lockHandle.position.set(sx * (postX + postSize / 2 + 0.028), -0.01, pz);
      safetyArmsGroup.add(lockHandle);
    }
  }

  // --- 6 Rear Chrome Plate Storage Horns Stocked with Competition Bumper Plates ---
  // Mounted outward (±X) on the south/rear uprights (zSouth = +0.19) — zero interference with barbell!
  const hornSpecs: { y: number; plates: number[] }[] = [
    { y: 0.34, plates: [25, 20] },
    { y: 0.84, plates: [15, 10] },
    { y: 1.30, plates: [5, 5] }
  ];

  for (const sx of [-1, 1]) {
    for (const spec of hornSpecs) {
      const hornLen = 0.30;
      const baseX = sx * (postX + postSize / 2);

      const mountPlate = new THREE.Mesh(
        createBeveledBox(0.016, 0.095, 0.075, 0.006, 0.002),
        materials.matteBlackMetal
      );
      mountPlate.position.set(baseX + sx * 0.008, spec.y, zSouth);
      rackGroup.add(mountPlate);

      const rubberStop = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.036, 0.022, 16),
        materials.rubberGrip
      );
      rubberStop.rotation.z = Math.PI / 2;
      rubberStop.position.set(baseX + sx * 0.024, spec.y, zSouth);
      rackGroup.add(rubberStop);

      const chromeHorn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, hornLen, 18),
        materials.chromePolished
      );
      chromeHorn.rotation.z = Math.PI / 2;
      chromeHorn.position.set(baseX + sx * (0.016 + hornLen / 2), spec.y, zSouth);
      rackGroup.add(chromeHorn);

      const brassCap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.008, 16),
        materials.champagneBrass
      );
      brassCap.rotation.z = Math.PI / 2;
      brassCap.position.set(baseX + sx * (0.016 + hornLen + 0.004), spec.y, zSouth);
      rackGroup.add(brassCap);

      // Load spare competition bumper plates cleanly onto each horn
      let cursor = 0.038;
      for (const kg of spec.plates) {
        const pw = getPlateWidth(kg);
        const plate = createOlympicPlate(kg, materials);
        plate.position.set(baseX + sx * (cursor + pw / 2), spec.y, zSouth);
        rackGroup.add(plate);
        cursor += pw + 0.005;
      }
    }
  }

  // --- Loadable Competition Olympic Barbell ---
  const barRestY = jCupY + 0.0095; // Rests flush on UHMW J-cup seat
  const barRestZ = jCupBarZ;
  const barbellPivot = new THREE.Group();
  barbellPivot.position.set(0, barRestY, barRestZ);
  rackGroup.add(barbellPivot);

  const barbellMesh = createOlympicBarbell(materials);
  barbellPivot.add(barbellMesh);

  const barbellPlatesGroup = new THREE.Group();
  barbellPivot.add(barbellPlatesGroup);

  let selectedWeight = 140;
  populateBarbellPlates(barbellPlatesGroup, selectedWeight, materials);

  enableShadows(root, true, true);

  // --- Power Rack Kinematics State ---
  type RackMode = 'rest' | 'squat' | 'ohp';
  let mode: RackMode = 'rest';
  let modeElapsed = 0;
  let unrackProgress = 0; // 0 = racked in J-cups, 1 = walked out at platform center
  let settledSoundPending = false;

  const walkoutZ = -0.34; // Center of rack interior over safety arms & oak deck

  const getControls = (): EquipmentControl[] => [
    {
      type: 'select',
      key: 'mode',
      label: '训练演示',
      value: mode,
      options: [
        { value: 'rest', label: '归位架上' },
        { value: 'squat', label: '深蹲演示' },
        { value: 'ohp', label: '过顶推举' }
      ]
    },
    {
      type: 'select',
      key: 'weight',
      label: '杠铃总重',
      value: String(selectedWeight),
      options: [
        { value: '60', label: '60kg' },
        { value: '100', label: '100kg' },
        { value: '140', label: '140kg' },
        { value: '180', label: '180kg' },
        { value: '220', label: '220kg' }
      ]
    },
    {
      type: 'select',
      key: 'safety',
      label: '保护杠高度',
      value: safetyKey,
      options: [
        { value: 'low', label: '低位' },
        { value: 'mid', label: '中位' },
        { value: 'high', label: '高位' }
      ]
    }
  ];

  const onControlChange = (key: string, value: boolean | number | string) => {
    if (key === 'mode') {
      const next = String(value) as RackMode;
      if (next !== mode) {
        mode = next;
        modeElapsed = 0;
        if (next === 'rest') {
          settledSoundPending = true;
        } else {
          audio.playPlateClink();
        }
      }
    } else if (key === 'weight') {
      const nextW = Number(value);
      if (nextW !== selectedWeight) {
        selectedWeight = nextW;
        populateBarbellPlates(barbellPlatesGroup, selectedWeight, materials);
        audio.playPlateClink();
      }
    } else if (key === 'safety') {
      const nextS = String(value) as 'low' | 'mid' | 'high';
      if (nextS !== safetyKey) {
        safetyKey = nextS;
        audio.playPinClick();
      }
    }
  };

  const update = (dt: number) => {
    const step = Math.min(dt, 0.05);

    // 1. Smoothly adjust safety spotter arms vertically
    const targetSafetyY = safetyHeights[safetyKey];
    currentSafetyY = THREE.MathUtils.lerp(currentSafetyY, targetSafetyY, Math.min(1, step * 8));
    safetyArmsGroup.position.y = currentSafetyY;

    // 2. Smoothly animate barbell un-rack / squat / overhead press / re-rack
    let targetY = barRestY;
    let targetZ = barRestZ;
    let targetRoll = 0;

    if (mode === 'rest') {
      unrackProgress = Math.max(0, unrackProgress - step * 1.15);
      const p = unrackProgress;
      if (p > 0.35) {
        // Walk forward back over J-cups at elevated height
        const t = smoothstep01((p - 0.35) / 0.65);
        targetY = barRestY + 0.095;
        targetZ = THREE.MathUtils.lerp(barRestZ, walkoutZ, t);
      } else {
        // Lower gently into UHMW J-cup cradles
        const t = smoothstep01(p / 0.35);
        targetY = THREE.MathUtils.lerp(barRestY, barRestY + 0.095, t);
        targetZ = barRestZ;
      }
      if (settledSoundPending && unrackProgress <= 0.02) {
        settledSoundPending = false;
        audio.playPlateClink();
      }
    } else {
      if (unrackProgress < 1) {
        unrackProgress = Math.min(1, unrackProgress + step * 0.95);
        const p = unrackProgress;
        if (p < 0.32) {
          // Lift barbell cleanly out of J-cups
          const t = smoothstep01(p / 0.32);
          targetY = THREE.MathUtils.lerp(barRestY, barRestY + 0.095, t);
          targetZ = barRestZ;
        } else {
          // Controlled walk-out back toward platform center with subtle athletic step cadence
          const t = smoothstep01((p - 0.32) / 0.68);
          const walkBounce = Math.sin(t * Math.PI * 3) * 0.012 * (1 - t);
          targetY = barRestY + 0.095 + walkBounce;
          targetZ = THREE.MathUtils.lerp(barRestZ, walkoutZ, t);
        }
      } else {
        modeElapsed += step;
        if (mode === 'squat') {
          // Realistic deep squat cycle (3.4s per rep: controlled eccentric -> bottom pause -> strong drive -> top breath pause)
          const period = 3.4;
          const phase = (modeElapsed % period) / period;
          const topY = barRestY + 0.095;
          // Ensure deep squat respects safety spotter arms with realistic clearance
          const bottomY = Math.max(0.84, currentSafetyY + 0.075);

          let depth = 0;
          if (phase < 0.44) {
            // Controlled eccentric lowering
            depth = smoothstep01(phase / 0.44);
          } else if (phase < 0.52) {
            // Brief tension pause in the hole
            depth = 1;
          } else if (phase < 0.84) {
            // Crisp concentric drive upward
            depth = 1 - smoothstep01((phase - 0.52) / 0.32);
          } else {
            // Brief pause & brace at top
            depth = 0;
          }

          targetY = THREE.MathUtils.lerp(topY, bottomY, depth);
          // Subtle natural forward lean & hip hinge tracking along Z
          targetZ = walkoutZ + depth * 0.045;
          targetRoll = Math.sin(modeElapsed * 2.1) * 0.008 * depth;
        } else {
          // Crisp Overhead Press cycle (2.8s per rep: front rack -> explosive press -> overhead lockout -> controlled lower)
          const period = 2.8;
          const phase = (modeElapsed % period) / period;
          const rackShoulderY = 1.38;
          const lockoutY = 2.02;

          let press = 0;
          if (phase < 0.34) {
            press = smoothstep01(phase / 0.34);
          } else if (phase < 0.50) {
            // Crisp lockout pause overhead
            press = 1;
          } else if (phase < 0.84) {
            // Controlled lowering back to front-rack clavicles
            press = 1 - smoothstep01((phase - 0.50) / 0.34);
          } else {
            press = 0;
          }

          targetY = THREE.MathUtils.lerp(rackShoulderY, lockoutY, press);
          // Bar clears chin and shifts slightly back over midfoot at lockout
          targetZ = walkoutZ + Math.sin(press * Math.PI) * 0.045 - press * 0.055;
          targetRoll = Math.sin(modeElapsed * 2.5) * 0.006;
        }
      }
    }

    const lerpRate = Math.min(1, step * 11);
    barbellPivot.position.y = THREE.MathUtils.lerp(barbellPivot.position.y, targetY, lerpRate);
    barbellPivot.position.z = THREE.MathUtils.lerp(barbellPivot.position.z, targetZ, lerpRate);
    barbellPivot.rotation.z = THREE.MathUtils.lerp(barbellPivot.rotation.z, targetRoll, lerpRate);
  };

  ctx.registerInteractive({
    id: 'fw-power-rack',
    name: '竞技深蹲架与举重台',
    zone: ZONE_LABEL,
    description: '2.8m 橡木橡胶复合奥林匹克举重台、80mm 碳钢四柱深蹲架、可调保护杠与动态配重竞技杠铃。',
    object: root,
    focusPosition: new THREE.Vector3(-4.25, 1.88, -1.95),
    focusTarget: new THREE.Vector3(-6.8, 1.24, -4.95),
    getControls,
    onControlChange,
    onQuickInteract: () => audio.playPinClick(),
    update
  });

  ctx.registerCollider({
    minX: pos.x - platW / 2 - 0.02,
    maxX: pos.x + platW / 2 + 0.02,
    minZ: pos.z - platD / 2 - 0.02,
    maxZ: pos.z + platD / 2 + 0.02
  });

  ctx.registerAO({
    x: pos.x,
    z: pos.z,
    w: platW + 0.16,
    d: platD + 0.16,
    strength: 0.66,
    blur: 18
  });
}

// ============================================================================
// 2. GYM CHALK BOWL STAND
// ============================================================================
function buildChalkStandStation(ctx: SceneContext, parent: THREE.Group): void {
  const { materials, audio } = ctx;
  const pos = LAYOUT.chalkStand;
  const root = new THREE.Group();
  root.name = 'chalk-bowl-stand';
  root.position.set(pos.x, 0, pos.z);
  root.rotation.y = pos.rotY;
  parent.add(root);

  // Weighted Obsidian Steel Round Base (LatheGeometry tiered bevel)
  const baseProfile = [
    new THREE.Vector2(0.001, 0.004),
    new THREE.Vector2(0.225, 0.004),
    new THREE.Vector2(0.228, 0.018),
    new THREE.Vector2(0.205, 0.038),
    new THREE.Vector2(0.115, 0.044),
    new THREE.Vector2(0.056, 0.052),
    new THREE.Vector2(0.042, 0.068),
    new THREE.Vector2(0.001, 0.068)
  ];
  const baseMesh = new THREE.Mesh(
    new THREE.LatheGeometry(baseProfile, 36),
    materials.obsidianSteel
  );
  root.add(baseMesh);

  // Rubber floor ring & champagne-brass base accent ring
  const floorPad = new THREE.Mesh(
    new THREE.CylinderGeometry(0.222, 0.224, 0.006, 32),
    materials.rubberGrip
  );
  floorPad.position.y = 0.003;
  root.add(floorPad);

  const brassBaseRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.195, 0.0045, 10, 36),
    materials.champagneBrass
  );
  brassBaseRing.rotation.x = Math.PI / 2;
  brassBaseRing.position.y = 0.039;
  root.add(brassBaseRing);

  // Brushed Titanium Pedestal Column + Neck Flange
  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(0.031, 0.038, 0.74, 24),
    materials.brushedTitanium
  );
  column.position.y = 0.068 + 0.37;
  root.add(column);

  const neckCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.036, 0.048, 24),
    materials.obsidianSteel
  );
  neckCollar.position.y = 0.80;
  root.add(neckCollar);

  const neckRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.048, 0.004, 10, 28),
    materials.champagneBrass
  );
  neckRing.rotation.x = Math.PI / 2;
  neckRing.position.y = 0.822;
  root.add(neckRing);

  // Concave Stainless Steel Chalk Basin (LatheGeometry with rolled lip)
  const basinProfile = [
    new THREE.Vector2(0.001, 0.818),
    new THREE.Vector2(0.055, 0.818),
    new THREE.Vector2(0.135, 0.842),
    new THREE.Vector2(0.184, 0.892),
    new THREE.Vector2(0.194, 0.942),
    new THREE.Vector2(0.198, 0.958),
    new THREE.Vector2(0.188, 0.964),
    new THREE.Vector2(0.178, 0.956),
    new THREE.Vector2(0.168, 0.902),
    new THREE.Vector2(0.122, 0.858),
    new THREE.Vector2(0.055, 0.838),
    new THREE.Vector2(0.001, 0.834)
  ];
  const basin = new THREE.Mesh(
    new THREE.LatheGeometry(basinProfile, 40),
    materials.chromePolished
  );
  root.add(basin);

  // Sculpted White Magnesium Chalk Mound + 2 Beveled Chalk Blocks
  const chalkMat = new THREE.MeshStandardMaterial({
    color: '#f5f6f8',
    roughness: 0.96,
    metalness: 0.0
  });

  const moundProfile = [
    new THREE.Vector2(0.001, 0.922),
    new THREE.Vector2(0.048, 0.916),
    new THREE.Vector2(0.105, 0.896),
    new THREE.Vector2(0.148, 0.878),
    new THREE.Vector2(0.164, 0.870),
    new THREE.Vector2(0.001, 0.840)
  ];
  const mound = new THREE.Mesh(new THREE.LatheGeometry(moundProfile, 28), chalkMat);
  root.add(mound);

  // 2 Crisp Magnesium Chalk Blocks resting naturally inside the mound
  const blockGeo = createBeveledBox(0.086, 0.044, 0.086, 0.006, 0.004);
  const block1 = new THREE.Mesh(blockGeo, chalkMat);
  block1.position.set(-0.042, 0.924, 0.025);
  block1.rotation.set(0.24, 0.42, -0.18);
  root.add(block1);

  const block2 = new THREE.Mesh(blockGeo, chalkMat);
  block2.position.set(0.052, 0.918, -0.028);
  block2.rotation.set(-0.22, -0.68, 0.31);
  root.add(block2);

  // Subtle loose chalk pebbles
  const crumbGeo = new THREE.DodecahedronGeometry(0.012, 0);
  const crumbPositions: [number, number, number][] = [
    [-0.08, 0.905, -0.05],
    [0.01, 0.926, 0.07],
    [0.09, 0.902, 0.05],
    [-0.02, 0.928, -0.06]
  ];
  for (const [cx, cy, cz] of crumbPositions) {
    const cMesh = new THREE.Mesh(crumbGeo, chalkMat);
    cMesh.position.set(cx, cy, cz);
    cMesh.scale.set(1.1, 0.75, 0.9);
    root.add(cMesh);
  }

  enableShadows(root, true, true);

  // Interactive Chalk Dust Puff Particles
  interface DustPuff {
    mesh: THREE.Mesh;
    vel: THREE.Vector3;
    life: number;
    maxLife: number;
  }
  const dustGroup = new THREE.Group();
  root.add(dustGroup);
  const dustMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.48,
    depthWrite: false
  });
  const dustGeo = new THREE.SphereGeometry(0.024, 8, 8);
  const puffs: DustPuff[] = [];

  const spawnChalkPuff = () => {
    audio.playWhoosh(980, 0.24);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(dustGeo, dustMat.clone());
      const ang = (i / 16) * Math.PI * 2 + Math.random() * 0.4;
      const rad = Math.random() * 0.09;
      m.position.set(Math.cos(ang) * rad, 0.94 + Math.random() * 0.03, Math.sin(ang) * rad);
      m.scale.setScalar(0.6 + Math.random() * 0.7);
      dustGroup.add(m);
      puffs.push({
        mesh: m,
        vel: new THREE.Vector3(
          Math.cos(ang) * (0.08 + Math.random() * 0.12),
          0.22 + Math.random() * 0.22,
          Math.sin(ang) * (0.08 + Math.random() * 0.12)
        ),
        life: 0,
        maxLife: 0.9 + Math.random() * 0.65
      });
    }
  };

  ctx.registerInteractive({
    id: 'fw-chalk-stand',
    name: '不锈钢镁粉盆支架',
    zone: ZONE_LABEL,
    description: '拉丝钛金立柱配精抛不锈钢镁粉盆，内置高品质防滑碳酸镁块与镁粉堆。',
    object: root,
    focusPosition: new THREE.Vector3(-4.05, 1.42, -4.18),
    focusTarget: new THREE.Vector3(-5.0, 0.86, -5.25),
    getControls: () => [
      {
        type: 'action',
        key: 'puff',
        label: '拍取镁粉',
        primary: true
      }
    ],
    onControlChange: (key) => {
      if (key === 'puff') spawnChalkPuff();
    },
    onQuickInteract: () => spawnChalkPuff(),
    update: (dt) => {
      const step = Math.min(dt, 0.05);
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.life += step;
        if (p.life >= p.maxLife) {
          dustGroup.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          puffs.splice(i, 1);
          continue;
        }
        const frac = p.life / p.maxLife;
        p.mesh.position.addScaledVector(p.vel, step);
        p.vel.multiplyScalar(0.95);
        p.mesh.scale.setScalar(0.8 + frac * 2.1);
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0.45 * (1 - frac);
      }
    }
  });

  ctx.registerCollider({
    minX: pos.x - 0.24,
    maxX: pos.x + 0.24,
    minZ: pos.z - 0.24,
    maxZ: pos.z + 0.24
  });

  ctx.registerAO({
    x: pos.x,
    z: pos.z,
    w: 0.56,
    d: 0.56,
    shape: 'circle',
    strength: 0.56,
    blur: 12
  });
}

// ============================================================================
// 3. ADJUSTABLE OLYMPIC BENCH PRESS
// ============================================================================
function buildBenchPressStation(ctx: SceneContext, parent: THREE.Group): void {
  const { materials, audio } = ctx;
  const pos = LAYOUT.benchPress;
  const root = new THREE.Group();
  root.name = 'olympic-bench-press';
  root.position.set(pos.x, 0, pos.z);
  root.rotation.y = pos.rotY;
  parent.add(root);

  const zTower = -0.58; // North rack uprights per spec
  const towerX = 0.58; // Clean clearance inside 1.31m barbell shaft

  // --- Sculpted Obsidian-Steel Base & Curved Structural Frame ---
  // North wide stabilizer rail
  const northFoot = new THREE.Mesh(
    createBeveledBox(1.34, 0.06, 0.10, 0.014, 0.006),
    materials.obsidianSteel
  );
  northFoot.position.set(0, 0.042, zTower - 0.04);
  root.add(northFoot);

  // Rear stabilizer legs extending north to support spotter & rear plate pegs
  for (const sx of [-1, 1]) {
    const leg = createTubeStrut(
      [
        [sx * towerX, 0.055, zTower + 0.22],
        [sx * towerX, 0.045, zTower - 0.04],
        [sx * (towerX + 0.05), 0.045, zTower - 0.26]
      ],
      0.032,
      materials.obsidianSteel,
      18,
      12
    );
    root.add(leg);

    // Rubber leveling foot caps
    for (const fz of [zTower + 0.22, zTower - 0.26]) {
      const fx = fz < zTower ? sx * (towerX + 0.05) : sx * towerX;
      const pad = new THREE.Mesh(
        createBeveledBox(0.09, 0.022, 0.10, 0.012, 0.004),
        materials.rubberGrip
      );
      pad.position.set(fx, 0.011, fz);
      root.add(pad);
    }
  }

  // Anti-slip spotter platform behind uprights
  const spotterDeck = new THREE.Mesh(
    createBeveledBox(0.62, 0.032, 0.24, 0.012, 0.005),
    materials.rubberGrip
  );
  spotterDeck.position.set(0, 0.022, zTower - 0.22);
  root.add(spotterDeck);

  // Central sculpted bench spine extending south (+Z)
  const mainSpine = new THREE.Mesh(
    createBeveledBox(0.09, 0.085, 1.24, 0.012, 0.006),
    materials.obsidianSteel
  );
  mainSpine.position.set(0, 0.26, 0.02);
  root.add(mainSpine);

  // Curved front pedestal leg & wide south foot
  const frontPedestal = createTubeStrut(
    [
      [0, 0.27, 0.42],
      [0, 0.24, 0.56],
      [0, 0.05, 0.62]
    ],
    0.038,
    materials.obsidianSteel,
    18,
    12
  );
  root.add(frontPedestal);

  const southFoot = new THREE.Mesh(
    createBeveledBox(0.56, 0.052, 0.088, 0.014, 0.006),
    materials.obsidianSteel
  );
  southFoot.position.set(0, 0.038, 0.62);
  root.add(southFoot);

  for (const sx of [-0.24, 0.24]) {
    const cap = new THREE.Mesh(
      createBeveledBox(0.09, 0.022, 0.105, 0.012, 0.004),
      materials.rubberGrip
    );
    cap.position.set(sx, 0.011, 0.62);
    root.add(cap);
  }

  // Rear curved arch bridge connecting twin catch towers to central spine
  const archBridge = createTubeStrut(
    [
      [-towerX, 0.26, zTower],
      [-0.28, 0.26, zTower - 0.03],
      [0, 0.26, zTower - 0.04],
      [0.28, 0.26, zTower - 0.03],
      [towerX, 0.26, zTower]
    ],
    0.034,
    materials.obsidianSteel,
    24,
    12
  );
  root.add(archBridge);

  // Champagne-brass spine side accent trims
  for (const sx of [-1, 1]) {
    const trim = new THREE.Mesh(
      createBeveledBox(0.008, 0.022, 0.92, 0.003, 0.001),
      materials.champagneBrass
    );
    trim.position.set(sx * 0.048, 0.26, 0.02);
    root.add(trim);
  }

  // --- Dual Upright Barbell Catch Towers with 3-Tier Chrome Catch Hooks ---
  const hookHeights = [0.92, 1.06, 1.20];
  const hookZ = zTower + 0.085; // -0.495 local Z

  for (const sx of [-1, 1]) {
    // Slightly raked-back sculpted oval/beveled tower column
    const tower = new THREE.Mesh(
      createBeveledBox(0.072, 1.24, 0.096, 0.016, 0.006),
      materials.obsidianSteel
    );
    tower.position.set(sx * towerX, 0.66, zTower);
    tower.rotation.x = -0.055;
    root.add(tower);

    // Brushed titanium front spine fascia
    const fascia = new THREE.Mesh(
      createBeveledBox(0.042, 1.12, 0.014, 0.006, 0.002),
      materials.brushedTitanium
    );
    fascia.position.set(sx * towerX, 0.67, zTower + 0.048);
    fascia.rotation.x = -0.055;
    root.add(fascia);

    // Top brushed titanium tower cap
    const cap = new THREE.Mesh(
      createBeveledBox(0.08, 0.022, 0.104, 0.014, 0.004),
      materials.champagneBrass
    );
    cap.position.set(sx * towerX, 1.28, zTower - 0.034);
    root.add(cap);

    // 3-Tier Chrome Catch Hooks
    for (const hy of hookHeights) {
      const tierZOffset = -(hy - 0.66) * Math.sin(0.055);
      const hookCurve = createTubeStrut(
        [
          [sx * towerX, hy + 0.02, zTower + tierZOffset + 0.03],
          [sx * towerX, hy - 0.015, hookZ - 0.01],
          [sx * towerX, hy - 0.01, hookZ + 0.032],
          [sx * towerX, hy + 0.032, hookZ + 0.042]
        ],
        0.014,
        materials.chromePolished,
        16,
        10
      );
      root.add(hookCurve);

      // Black protective cradle saddle
      const liner = new THREE.Mesh(
        createBeveledBox(0.034, 0.01, 0.042, 0.003, 0.001),
        materials.rubberGrip
      );
      liner.position.set(sx * towerX, hy - 0.004, hookZ + 0.005);
      root.add(liner);
    }

    // Rear Spare Plate Storage Pegs (2 per side on rear stub post at zTower - 0.24)
    const stubPost = new THREE.Mesh(
      createBeveledBox(0.058, 0.72, 0.058, 0.01, 0.004),
      materials.obsidianSteel
    );
    stubPost.position.set(sx * (towerX + 0.04), 0.40, zTower - 0.24);
    root.add(stubPost);

    const pegDefs: { y: number; kg: number }[] = [
      { y: 0.30, kg: 20 },
      { y: 0.64, kg: 5 }
    ];
    for (const peg of pegDefs) {
      const pegLen = 0.22;
      const startX = sx * (towerX + 0.07);
      const horn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, pegLen, 16),
        materials.chromePolished
      );
      horn.rotation.z = Math.PI / 2;
      horn.position.set(startX + sx * (pegLen / 2), peg.y, zTower - 0.24);
      root.add(horn);

      const stop = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.018, 16),
        materials.rubberGrip
      );
      stop.rotation.z = Math.PI / 2;
      stop.position.set(startX + sx * 0.012, peg.y, zTower - 0.24);
      root.add(stop);

      const plate = createOlympicPlate(peg.kg, materials);
      plate.position.set(
        startX + sx * (0.024 + getPlateWidth(peg.kg) / 2),
        peg.y,
        zTower - 0.24
      );
      root.add(plate);
    }
  }

  // --- Chrome Notched Adjustment Ladder (along spine beneath backrest) ---
  const ladderY = 0.315;
  const ladderStartZ = -0.44;
  const ladderEndZ = 0.06;
  const ladderLen = ladderEndZ - ladderStartZ;

  for (const sx of [-0.042, 0.042]) {
    const rail = new THREE.Mesh(
      createBeveledBox(0.012, 0.046, ladderLen, 0.004, 0.002),
      materials.brushedTitanium
    );
    rail.position.set(sx, ladderY, (ladderStartZ + ladderEndZ) / 2);
    root.add(rail);
  }
  const notchPositionsZ = [-0.40, -0.30, -0.20, -0.10, 0.0];
  for (const nz of notchPositionsZ) {
    const rung = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0085, 0.0085, 0.095, 12),
      materials.chromePolished
    );
    rung.rotation.z = Math.PI / 2;
    rung.position.set(0, ladderY + 0.012, nz);
    root.add(rung);
  }

  // --- Articulated Stitched Leather Seat Pad & Backrest Pad ---
  const pivotZ = 0.13;
  const pivotY = 0.43;

  // Heavy clevis hinge block
  const hingeBlock = new THREE.Mesh(
    createBeveledBox(0.14, 0.16, 0.11, 0.01, 0.004),
    materials.obsidianSteel
  );
  hingeBlock.position.set(0, 0.36, pivotZ);
  root.add(hingeBlock);

  const pivotAxle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 0.17, 14),
    materials.chromePolished
  );
  pivotAxle.rotation.z = Math.PI / 2;
  pivotAxle.position.set(0, pivotY, pivotZ);
  root.add(pivotAxle);

  for (const sx of [-0.088, 0.088]) {
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.01, 14),
      materials.champagneBrass
    );
    cap.rotation.z = Math.PI / 2;
    cap.position.set(sx, pivotY, pivotZ);
    root.add(cap);
  }

  // Seat Pivot (subtle ergonomic tilt with backrest)
  const seatPivot = new THREE.Group();
  seatPivot.position.set(0, pivotY, pivotZ + 0.04);
  root.add(seatPivot);

  const seatSubframe = new THREE.Mesh(
    createBeveledBox(0.22, 0.024, 0.30, 0.006, 0.003),
    materials.matteBlackMetal
  );
  seatSubframe.position.set(0, 0.005, 0.17);
  seatPivot.add(seatSubframe);

  const seatPad = createErgonomicPad(0.32, 0.068, 0.35, materials.stitchedLeather);
  seatPad.position.set(0, 0.044, 0.18);
  seatPivot.add(seatPad);

  // Backrest Pivot (positive rotation.x lifts -Z north end UPWARD!)
  const backrestPivot = new THREE.Group();
  backrestPivot.position.set(0, pivotY, pivotZ);
  root.add(backrestPivot);

  // Twin obsidian steel spine ribs under backrest
  for (const sx of [-0.072, 0.072]) {
    const rib = new THREE.Mesh(
      createBeveledBox(0.026, 0.036, 0.76, 0.005, 0.002),
      materials.obsidianSteel
    );
    rib.position.set(sx, 0.002, -0.40);
    backrestPivot.add(rib);
  }

  const backrestPad = createErgonomicPad(0.30, 0.068, 0.82, materials.stitchedLeather);
  backrestPad.position.set(0, 0.046, -0.42);
  backrestPivot.add(backrestPad);

  // Subtle stitched luxury shoulder headrest accent strip
  const bolster = createErgonomicPad(0.26, 0.018, 0.15, materials.stitchedLeather);
  bolster.position.set(0, 0.078, -0.73);
  backrestPivot.add(bolster);

  // Dynamically Articulated Chrome Support Strut connecting backrest to chrome ladder
  const supportStrutPivot = new THREE.Group();
  root.add(supportStrutPivot);
  const strutGeo = new THREE.CylinderGeometry(0.013, 0.013, 1.0, 14);
  strutGeo.rotateX(Math.PI / 2); // Align along +Z so lookAt aims cleanly
  const strutMesh = new THREE.Mesh(strutGeo, materials.chromePolished);
  strutMesh.position.z = 0.5;
  supportStrutPivot.add(strutMesh);

  const strutPin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.011, 0.011, 0.12, 12),
    materials.champagneBrass
  );
  strutPin.rotation.z = Math.PI / 2;
  supportStrutPivot.add(strutPin);

  // --- Dynamically Loadable Olympic Barbell ---
  const barbellPivot = new THREE.Group();
  root.add(barbellPivot);

  const barbellMesh = createOlympicBarbell(materials);
  barbellPivot.add(barbellMesh);

  const barbellPlatesGroup = new THREE.Group();
  barbellPivot.add(barbellPlatesGroup);

  let selectedWeight = 100;
  populateBarbellPlates(barbellPlatesGroup, selectedWeight, materials);

  enableShadows(root, true, true);

  // --- Bench Press Interactive State & Adaptive Kinematics ---
  let running = false;
  let angleDeg = 0; // 0 | 30 | 45 | 75
  let currentAngleRad = 0;
  let animBlend = 0; // 0 = racked on catch hooks, 1 = actively pressing
  let repPhase = 0;
  let settleSoundPending = false;

  const getHookYForAngle = (deg: number): number => {
    if (deg <= 10) return hookHeights[0] + 0.0155;
    if (deg <= 55) return hookHeights[1] + 0.0155;
    return hookHeights[2] + 0.0155;
  };

  const barHookZ = hookZ + 0.005;
  barbellPivot.position.set(0, getHookYForAngle(angleDeg), barHookZ);

  const updateSupportStrut = (rad: number) => {
    // Attachment point on underside of backrest at local (0, -0.008, -0.44)
    const attachDist = 0.44;
    const attachY = pivotY + attachDist * Math.sin(rad) - 0.008 * Math.cos(rad);
    const attachZ = pivotZ - attachDist * Math.cos(rad) - 0.008 * Math.sin(rad);

    // Choose corresponding ladder notch Z smoothly based on angle
    const norm = THREE.MathUtils.clamp(rad / THREE.MathUtils.degToRad(75), 0, 1);
    const notchZ = THREE.MathUtils.lerp(-0.40, -0.02, norm);
    const notchY = ladderY + 0.012;

    const dy = attachY - notchY;
    const dz = attachZ - notchZ;
    const dist = Math.hypot(dy, dz);

    supportStrutPivot.position.set(0, notchY, notchZ);
    supportStrutPivot.rotation.set(Math.atan2(-dy, dz), 0, 0);
    strutMesh.scale.set(1, 1, Math.max(0.08, dist));
    strutMesh.position.z = dist * 0.5;
  };

  const getControls = (): EquipmentControl[] => [
    {
      type: 'toggle',
      key: 'running',
      label: '卧推演示',
      activeLabel: '停止卧推',
      value: running
    },
    {
      type: 'select',
      key: 'angle',
      label: '靠背角度',
      value: String(angleDeg),
      options: [
        { value: '0', label: '0° 平板' },
        { value: '30', label: '30° 上斜' },
        { value: '45', label: '45° 上斜' },
        { value: '75', label: '75° 高坐姿' }
      ]
    },
    {
      type: 'slider',
      key: 'weight',
      label: '杠铃配重',
      min: 40,
      max: 160,
      step: 20,
      unit: 'kg',
      value: selectedWeight
    }
  ];

  const onControlChange = (key: string, value: boolean | number | string) => {
    if (key === 'running') {
      running = Boolean(value);
      if (running) {
        repPhase = 0;
        audio.playPlateClink();
      } else {
        settleSoundPending = true;
      }
    } else if (key === 'angle') {
      const nextDeg = Number(value);
      if (nextDeg !== angleDeg) {
        angleDeg = nextDeg;
        audio.playPinClick();
      }
    } else if (key === 'weight') {
      const nextW = Number(value);
      if (nextW !== selectedWeight) {
        selectedWeight = nextW;
        populateBarbellPlates(barbellPlatesGroup, selectedWeight, materials);
        audio.playPlateClink();
      }
    }
  };

  const update = (dt: number) => {
    const step = Math.min(dt, 0.05);

    // 1. Smoothly articulate backrest & ergonomic seat tilt + support strut
    const targetRad = THREE.MathUtils.degToRad(angleDeg);
    currentAngleRad = THREE.MathUtils.lerp(currentAngleRad, targetRad, Math.min(1, step * 7.5));
    backrestPivot.rotation.x = currentAngleRad;
    seatPivot.rotation.x = -currentAngleRad * 0.16; // Slight front rise to cradle hips
    updateSupportStrut(currentAngleRad);

    // 2. Adaptive Barbell Trajectory (auto-adapts to backrest inclination!)
    const hookY = getHookYForAngle(THREE.MathUtils.radToDeg(currentAngleRad));
    const tAngle = THREE.MathUtils.clamp(currentAngleRad / THREE.MathUtils.degToRad(75), 0, 1);

    // Adaptive lockout & chest touch points along smooth incline curve
    const lockoutY = THREE.MathUtils.lerp(1.13, 1.66, tAngle);
    const lockoutZ = THREE.MathUtils.lerp(-0.26, -0.10, tAngle);
    const touchY = THREE.MathUtils.lerp(0.66, 1.18, tAngle);
    const touchZ = THREE.MathUtils.lerp(-0.18, -0.06, tAngle);

    if (running) {
      animBlend = Math.min(1, animBlend + step * 1.45);
      if (animBlend >= 0.99) {
        repPhase += step;
      }
    } else {
      animBlend = Math.max(0, animBlend - step * 1.35);
      if (settleSoundPending && animBlend <= 0.02) {
        settleSoundPending = false;
        audio.playPlateClink();
      }
    }

    let targetY = hookY;
    let targetZ = barHookZ;

    if (animBlend > 0.001) {
      // Lift off hooks cleanly (+0.07m arc) then move over chest lockout
      const liftT = smoothstep01(animBlend);
      const liftArc = Math.sin(liftT * Math.PI) * 0.08;
      const startY = THREE.MathUtils.lerp(hookY, lockoutY, liftT) + liftArc;
      const startZ = THREE.MathUtils.lerp(barHookZ, lockoutZ, liftT);

      // Rhythmic bench press cycle (2.7s per rep: controlled eccentric -> chest touch -> strong press -> lockout pause)
      const period = 2.7;
      const phase = (repPhase % period) / period;
      let down = 0;
      if (phase < 0.44) {
        down = smoothstep01(phase / 0.44);
      } else if (phase < 0.52) {
        down = 1;
      } else if (phase < 0.84) {
        down = 1 - smoothstep01((phase - 0.52) / 0.32);
      } else {
        down = 0;
      }

      const pressY = THREE.MathUtils.lerp(lockoutY, touchY, down);
      const pressZ = THREE.MathUtils.lerp(lockoutZ, touchZ, down);

      const pressWeight = smoothstep01((animBlend - 0.72) / 0.28);
      targetY = THREE.MathUtils.lerp(startY, pressY, pressWeight);
      targetZ = THREE.MathUtils.lerp(startZ, pressZ, pressWeight);
    }

    const rate = Math.min(1, step * 11);
    barbellPivot.position.y = THREE.MathUtils.lerp(barbellPivot.position.y, targetY, rate);
    barbellPivot.position.z = THREE.MathUtils.lerp(barbellPivot.position.z, targetZ, rate);
  };

  // Initialize support strut cleanly on first frame
  updateSupportStrut(0);

  ctx.registerInteractive({
    id: 'fw-bench-press',
    name: '多角度奥林匹克卧推架',
    zone: ZONE_LABEL,
    description: '三档精抛铬钢护钩、齿条联动可调真皮靠背（0°–75°）与动态配重竞技杠铃。',
    object: root,
    focusPosition: new THREE.Vector3(-0.85, 1.56, -1.72),
    focusTarget: new THREE.Vector3(-2.65, 0.86, -3.72),
    getControls,
    onControlChange,
    onQuickInteract: () => audio.playPinClick(),
    update
  });

  ctx.registerCollider({
    minX: pos.x - 1.08,
    maxX: pos.x + 1.08,
    minZ: pos.z - 0.88,
    maxZ: pos.z + 0.76
  });

  ctx.registerAO({
    x: pos.x,
    z: pos.z - 0.06,
    w: 1.55,
    d: 1.65,
    strength: 0.6,
    blur: 16
  });
}

// ============================================================================
// 4. 3-TIER LUXURY URETHANE DUMBBELL RACK (5kg–40kg, 12 PAIRS = 24 DUMBBELLS)
// ============================================================================
function buildLuxuryDumbbell(kg: number, materials: MaterialLibrary): THREE.Group {
  const db = new THREE.Group();

  // Proportional sizing from 5kg to 40kg
  const t = THREE.MathUtils.clamp((kg - 5) / 35, 0, 1);
  const headR = THREE.MathUtils.lerp(0.061, 0.096, Math.pow(t, 0.68));
  const headLen = THREE.MathUtils.lerp(0.044, 0.092, t);
  const handleLen = 0.136;

  // Contoured ergonomic knurled chrome handle aligned along Z axis
  const handleProfile = [
    new THREE.Vector2(0.0145, -handleLen / 2),
    new THREE.Vector2(0.0155, -handleLen * 0.25),
    new THREE.Vector2(0.0178, 0),
    new THREE.Vector2(0.0155, handleLen * 0.25),
    new THREE.Vector2(0.0145, handleLen / 2)
  ];
  const handleGeo = new THREE.LatheGeometry(handleProfile, 16);
  handleGeo.rotateX(Math.PI / 2);
  const handle = new THREE.Mesh(handleGeo, materials.knurledChrome);
  db.add(handle);

  // Dual beveled urethane heads + champagne-brass trim rings + printed weight endcaps
  const hl = headLen / 2;
  const bevel = Math.min(0.012, headLen * 0.22);
  const headProfile = [
    new THREE.Vector2(0.016, -hl),
    new THREE.Vector2(headR - bevel, -hl),
    new THREE.Vector2(headR, -hl + bevel),
    new THREE.Vector2(headR, hl - bevel),
    new THREE.Vector2(headR - bevel, hl),
    new THREE.Vector2(0.016, hl)
  ];
  const headGeo = new THREE.LatheGeometry(headProfile, 16);
  headGeo.rotateX(Math.PI / 2);

  const endMat = materials.createDumbbellEndMaterial(kg);
  const endDiscGeo = new THREE.CircleGeometry(headR - bevel * 1.05, 16);

  for (const sz of [-1, 1]) {
    const centerZ = sz * (handleLen / 2 + hl);

    const head = new THREE.Mesh(headGeo, materials.rubberGrip);
    head.position.z = centerZ;
    db.add(head);

    // Champagne-brass accent trim ring at inner shoulder
    const trimRing = new THREE.Mesh(
      new THREE.TorusGeometry(headR * 0.72, 0.0032, 6, 16),
      materials.champagneBrass
    );
    trimRing.position.z = sz * (handleLen / 2 + 0.002);
    db.add(trimRing);

    // Crisp printed weight endcap facing outward
    const cap = new THREE.Mesh(endDiscGeo, endMat);
    cap.position.z = sz * (handleLen / 2 + headLen + 0.0008);
    if (sz < 0) cap.rotation.y = Math.PI;
    db.add(cap);
  }

  mergeStaticMeshes(db);
  return db;
}

function buildDumbbellRackStation(ctx: SceneContext, parent: THREE.Group): void {
  const { materials, audio } = ctx;
  const pos = LAYOUT.dumbbellRack;
  const root = new THREE.Group();
  root.name = 'dumbbell-rack-station';
  root.position.set(pos.x, 0, pos.z);
  root.rotation.y = pos.rotY;
  parent.add(root);

  const rackW = 2.72;
  const rackD = 0.72;
  const rackH = 1.04;

  // --- Sculpted 3-Tier Matte Obsidian Steel Rack with Brushed Titanium Side Cheeks ---
  const sideX = rackW / 2 - 0.032; // ±1.328

  // 3 sculpted vertical A-frame stanchions (left cheek, center support, right cheek)
  const cheekShape = new THREE.Shape();
  cheekShape.moveTo(-rackD / 2, 0.02);
  cheekShape.lineTo(rackD / 2, 0.02);
  cheekShape.lineTo(rackD / 2, 0.16);
  cheekShape.lineTo(0.08, rackH - 0.04);
  cheekShape.lineTo(-rackD / 2 + 0.04, rackH);
  cheekShape.lineTo(-rackD / 2, rackH - 0.05);
  cheekShape.closePath();

  const cheekGeo = new THREE.ExtrudeGeometry(cheekShape, {
    depth: 0.046,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.007,
    bevelSegments: 3
  });
  cheekGeo.rotateY(-Math.PI / 2); // Align profile depth along Z (front=+Z, back=-Z)
  cheekGeo.center();

  for (const sx of [-1, 1]) {
    // Obsidian core cheek
    const cheek = new THREE.Mesh(cheekGeo, materials.obsidianSteel);
    cheek.position.set(sx * sideX, rackH / 2 + 0.01, 0);
    root.add(cheek);

    // Sculpted Brushed Titanium exterior side accent plate
    const accent = new THREE.Mesh(cheekGeo, materials.brushedTitanium);
    accent.scale.set(0.28, 0.86, 0.86);
    accent.position.set(sx * (sideX + 0.028), rackH / 2 + 0.01, 0.01);
    root.add(accent);

    // Rubberized base foot strip
    const foot = new THREE.Mesh(
      createBeveledBox(0.075, 0.022, rackD + 0.02, 0.01, 0.004),
      materials.rubberGrip
    );
    foot.position.set(sx * sideX, 0.011, 0);
    root.add(foot);
  }

  // Central structural stanchion
  const centerStanchion = new THREE.Mesh(cheekGeo, materials.obsidianSteel);
  centerStanchion.scale.set(0.75, 0.96, 0.96);
  centerStanchion.position.set(0, rackH / 2, 0);
  root.add(centerStanchion);

  // Rear structural tie beam & top champagne-brass brand accent bar
  const rearTie = new THREE.Mesh(
    createBeveledBox(rackW - 0.08, 0.065, 0.045, 0.008, 0.004),
    materials.obsidianSteel
  );
  rearTie.position.set(0, 0.14, -rackD / 2 + 0.06);
  root.add(rearTie);

  const headerBar = new THREE.Mesh(
    createBeveledBox(rackW - 0.06, 0.046, 0.036, 0.008, 0.003),
    materials.obsidianSteel
  );
  headerBar.position.set(0, rackH - 0.015, -rackD / 2 + 0.08);
  root.add(headerBar);

  const brassCrest = new THREE.Mesh(
    createBeveledBox(0.86, 0.018, 0.042, 0.004, 0.002),
    materials.champagneBrass
  );
  brassCrest.position.set(0, rackH - 0.015, -rackD / 2 + 0.085);
  root.add(brassCrest);

  // 3 Angled Rubberized Saddle Trays
  const tierDefs: { y: number; z: number; weights: number[] }[] = [
    { y: 0.90, z: -0.15, weights: [5, 7.5, 10, 12.5] },
    { y: 0.56, z: 0.01, weights: [15, 17.5, 20, 22.5] },
    { y: 0.22, z: 0.17, weights: [25, 30, 35, 40] }
  ];
  const trayTilt = 0.24; // +14° angled forward toward user (+Z)

  interface DumbbellPairRecord {
    kg: number;
    left: THREE.Group;
    right: THREE.Group;
    homeLeftPos: THREE.Vector3;
    homeRightPos: THREE.Vector3;
    homeRotX: number;
    liftBlend: number;
    settlePending: boolean;
  }

  const pairRecords = new Map<number, DumbbellPairRecord>();
  const pairCenterXs = [-0.94, -0.32, 0.32, 0.94];
  const pairHalfOffset = 0.128;

  for (const tier of tierDefs) {
    const trayGroup = new THREE.Group();
    trayGroup.position.set(0, tier.y, tier.z);
    trayGroup.rotation.x = trayTilt;
    root.add(trayGroup);

    // Front & back steel support rails + rubberized deck lips
    const railW = rackW - 0.10;
    const frontRail = new THREE.Mesh(
      createBeveledBox(railW, 0.036, 0.038, 0.006, 0.003),
      materials.obsidianSteel
    );
    frontRail.position.set(0, -0.056, 0.088);
    trayGroup.add(frontRail);

    const backRail = new THREE.Mesh(
      createBeveledBox(railW, 0.036, 0.038, 0.006, 0.003),
      materials.obsidianSteel
    );
    backRail.position.set(0, -0.056, -0.088);
    trayGroup.add(backRail);

    // Rubberized saddle bumpers along front/back rails
    const frontRubber = new THREE.Mesh(
      createBeveledBox(railW - 0.04, 0.014, 0.032, 0.004, 0.002),
      materials.rubberGrip
    );
    frontRubber.position.set(0, -0.035, 0.088);
    trayGroup.add(frontRubber);

    const backRubber = new THREE.Mesh(
      createBeveledBox(railW - 0.04, 0.014, 0.032, 0.004, 0.002),
      materials.rubberGrip
    );
    backRubber.position.set(0, -0.035, -0.088);
    trayGroup.add(backRubber);

    // Individual contoured rubber saddle dividers & 4 pairs (8 dumbbells) per tier
    for (let pIdx = 0; pIdx < tier.weights.length; pIdx++) {
      const kg = tier.weights[pIdx];
      const cx = pairCenterXs[pIdx];
      const t = THREE.MathUtils.clamp((kg - 5) / 35, 0, 1);
      const headR = THREE.MathUtils.lerp(0.061, 0.096, Math.pow(t, 0.68));
      const seatLocalY = -0.026 + headR;

      // Rubber saddle cradles under each dumbbell
      for (const side of [-1, 1]) {
        const dx = cx + side * pairHalfOffset;
        const cradle = new THREE.Mesh(
          createBeveledBox(0.048, 0.022, 0.19, 0.006, 0.003),
          materials.matteBlackMetal
        );
        cradle.position.set(dx, -0.046, 0);
        trayGroup.add(cradle);
      }

      // Compute exact rack-root home positions so dumbbells can lift smoothly into world/root space
      const localOffset = new THREE.Vector3(0, seatLocalY, 0).applyAxisAngle(
        new THREE.Vector3(1, 0, 0),
        trayTilt
      );
      const homeLeftPos = new THREE.Vector3(
        cx - pairHalfOffset,
        tier.y + localOffset.y,
        tier.z + localOffset.z
      );
      const homeRightPos = new THREE.Vector3(
        cx + pairHalfOffset,
        tier.y + localOffset.y,
        tier.z + localOffset.z
      );

      const leftDb = buildLuxuryDumbbell(kg, materials);
      leftDb.position.copy(homeLeftPos);
      leftDb.rotation.x = trayTilt;
      root.add(leftDb);

      const rightDb = buildLuxuryDumbbell(kg, materials);
      rightDb.position.copy(homeRightPos);
      rightDb.rotation.x = trayTilt;
      root.add(rightDb);

      pairRecords.set(kg, {
        kg,
        left: leftDb,
        right: rightDb,
        homeLeftPos,
        homeRightPos,
        homeRotX: trayTilt,
        liftBlend: 0,
        settlePending: false
      });
    }
  }

  enableShadows(root, true, true);

  // --- Interactive Alternating Bicep Curl Demo ---
  let selectedPairKg = 20;
  let curling = false;
  let curlTime = 0;

  const getControls = (): EquipmentControl[] => [
    {
      type: 'select',
      key: 'pairWeight',
      label: '哑铃配重',
      value: String(selectedPairKg),
      options: [
        { value: '10', label: '10kg' },
        { value: '20', label: '20kg' },
        { value: '30', label: '30kg' },
        { value: '40', label: '40kg' }
      ]
    },
    {
      type: 'toggle',
      key: 'curling',
      label: '弯举演示',
      activeLabel: '停止并放回',
      value: curling
    }
  ];

  const onControlChange = (key: string, value: boolean | number | string) => {
    if (key === 'pairWeight') {
      const nextKg = Number(value);
      if (nextKg !== selectedPairKg) {
        const prevRec = pairRecords.get(selectedPairKg);
        if (prevRec && prevRec.liftBlend > 0.05) {
          prevRec.settlePending = true;
        }
        selectedPairKg = nextKg;
        if (curling) {
          audio.playPlateClink();
        } else {
          audio.playPinClick();
        }
      }
    } else if (key === 'curling') {
      curling = Boolean(value);
      const rec = pairRecords.get(selectedPairKg);
      if (curling) {
        curlTime = 0;
        audio.playPlateClink();
      } else if (rec && rec.liftBlend > 0.05) {
        rec.settlePending = true;
      }
    }
  };

  const update = (dt: number) => {
    const step = Math.min(dt, 0.05);
    if (curling) {
      curlTime += step;
    }

    // Elbow pivot coordinates in front of the dumbbell rack (clear open space!)
    const elbowY = 1.08;
    const elbowZ = 0.78;
    const forearmLen = 0.30;
    const standHalfX = 0.25;

    for (const rec of pairRecords.values()) {
      const isActive = curling && rec.kg === selectedPairKg;
      if (isActive) {
        rec.liftBlend = Math.min(1, rec.liftBlend + step * 1.4);
      } else if (rec.liftBlend > 0) {
        rec.liftBlend = Math.max(0, rec.liftBlend - step * 1.45);
        if (rec.settlePending && rec.liftBlend <= 0.02) {
          rec.settlePending = false;
          audio.playPlateClink();
        }
      } else {
        continue;
      }

      const blend = smoothstep01(rec.liftBlend);
      const liftArc = Math.sin(blend * Math.PI) * 0.16;

      // Alternating left / right bicep curl waves (2.6s full alternating cycle)
      const period = 2.6;
      const pLeft = ((curlTime % period) / period);
      const pRight = (((curlTime + period * 0.5) % period) / period);

      const evalCurlFactor = (p: number): number => {
        if (p < 0.28) return smoothstep01(p / 0.28);
        if (p < 0.36) return 1; // Peak bicep squeeze
        if (p < 0.64) return 1 - smoothstep01((p - 0.36) / 0.28);
        return 0; // Hanging neutral rest while opposite arm curls
      };

      const activeGate = smoothstep01((rec.liftBlend - 0.65) / 0.35);
      const leftCurl = evalCurlFactor(pLeft) * activeGate;
      const rightCurl = evalCurlFactor(pRight) * activeGate;

      // Position & supination for each side
      const applyArmPose = (
        mesh: THREE.Group,
        homePos: THREE.Vector3,
        sideSign: number,
        curlVal: number
      ) => {
        // Forearm sweeps from -76° (hanging near hip) up to +52° (top bicep squeeze)
        const armAngle = THREE.MathUtils.lerp(-1.32, 0.92, curlVal);
        const targetX = sideSign * standHalfX;
        const targetY = elbowY + Math.sin(armAngle) * forearmLen;
        const targetZ = elbowZ + Math.cos(armAngle) * forearmLen;

        mesh.position.set(
          THREE.MathUtils.lerp(homePos.x, targetX, blend),
          THREE.MathUtils.lerp(homePos.y, targetY, blend) + liftArc,
          THREE.MathUtils.lerp(homePos.z, targetZ, blend)
        );

        // Realistic wrist supination: neutral hammer grip at bottom (Z-aligned) -> palm-up supinated (X-aligned) at top!
        const targetRotY = sideSign * curlVal * (Math.PI * 0.46);
        const targetRotX = THREE.MathUtils.lerp(rec.homeRotX, -curlVal * 0.24, blend);
        const targetRotZ = sideSign * curlVal * 0.14;

        mesh.rotation.set(
          targetRotX,
          THREE.MathUtils.lerp(0, targetRotY, blend),
          THREE.MathUtils.lerp(0, targetRotZ, blend)
        );
      };

      applyArmPose(rec.left, rec.homeLeftPos, -1, leftCurl);
      applyArmPose(rec.right, rec.homeRightPos, 1, rightCurl);
    }
  };

  ctx.registerInteractive({
    id: 'fw-dumbbell-rack',
    name: '三层聚氨酯哑铃架 (5–40kg)',
    zone: ZONE_LABEL,
    description: '三层碳钢与拉丝钛金哑铃架，配备 12 对（24 只）滚花铬钢手柄高精度聚氨酯哑铃。',
    object: root,
    focusPosition: new THREE.Vector3(-1.55, 1.56, -4.55),
    focusTarget: new THREE.Vector3(-3.05, 0.84, -5.88),
    getControls,
    onControlChange,
    onQuickInteract: () => audio.playPinClick(),
    update
  });

  ctx.registerCollider({
    minX: pos.x - rackW / 2 - 0.04,
    maxX: pos.x + rackW / 2 + 0.04,
    minZ: pos.z - rackD / 2 - 0.04,
    maxZ: pos.z + rackD / 2 + 0.06
  });

  ctx.registerAO({
    x: pos.x,
    z: pos.z,
    w: rackW + 0.16,
    d: rackD + 0.16,
    strength: 0.65,
    blur: 16
  });
}

// ============================================================================
// 5. FREESTANDING ADJUSTABLE UTILITY DUMBBELL BENCH
// ============================================================================
function buildUtilityBenchStation(ctx: SceneContext, parent: THREE.Group): void {
  const { materials, audio } = ctx;
  const pos = LAYOUT.utilityBench;
  const root = new THREE.Group();
  root.name = 'utility-dumbbell-bench';
  root.position.set(pos.x, 0, pos.z);
  root.rotation.y = pos.rotY;
  parent.add(root);

  // Facing -Z mirror: Seat at front (-Z), Backrest extends rear (+Z), transport wheels at rear (+Z), lift handle at front (-Z)
  // Sculpted Central Obsidian Steel Spine
  const spine = new THREE.Mesh(
    createBeveledBox(0.086, 0.082, 1.06, 0.014, 0.006),
    materials.obsidianSteel
  );
  spine.position.set(0, 0.255, 0.02);
  root.add(spine);

  // Champagne-brass spine inlay stripes
  for (const sx of [-1, 1]) {
    const strip = new THREE.Mesh(
      createBeveledBox(0.008, 0.018, 0.82, 0.003, 0.001),
      materials.champagneBrass
    );
    strip.position.set(sx * 0.046, 0.255, 0.02);
    root.add(strip);
  }

  // Front (-Z) Arched Pedestal Foot + Knurled Lift Handle
  const frontLeg = createTubeStrut(
    [
      [0, 0.26, -0.36],
      [0, 0.22, -0.50],
      [0, 0.045, -0.54]
    ],
    0.036,
    materials.obsidianSteel,
    16,
    12
  );
  root.add(frontLeg);

  const frontFoot = new THREE.Mesh(
    createBeveledBox(0.42, 0.046, 0.078, 0.014, 0.006),
    materials.obsidianSteel
  );
  frontFoot.position.set(0, 0.034, -0.54);
  root.add(frontFoot);

  for (const sx of [-0.17, 0.17]) {
    const cap = new THREE.Mesh(
      createBeveledBox(0.08, 0.018, 0.092, 0.01, 0.004),
      materials.rubberGrip
    );
    cap.position.set(sx, 0.009, -0.54);
    root.add(cap);
  }

  // Front Knurled Lift Handle (-Z nose)
  for (const sx of [-0.075, 0.075]) {
    const yoke = createTubeStrut(
      [
        [sx * 0.6, 0.16, -0.52],
        [sx, 0.17, -0.61],
        [sx, 0.19, -0.65]
      ],
      0.012,
      materials.brushedTitanium,
      12,
      10
    );
    root.add(yoke);
  }
  const liftGrip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0155, 0.0155, 0.17, 16),
    materials.knurledChrome
  );
  liftGrip.rotation.z = Math.PI / 2;
  liftGrip.position.set(0, 0.19, -0.65);
  root.add(liftGrip);

  // Rear (+Z) Stabilizer Base + Twin Rubber Transport Wheels
  const rearLeg = createTubeStrut(
    [
      [0, 0.26, 0.42],
      [0, 0.22, 0.54],
      [0, 0.048, 0.57]
    ],
    0.036,
    materials.obsidianSteel,
    16,
    12
  );
  root.add(rearLeg);

  const rearFoot = new THREE.Mesh(
    createBeveledBox(0.54, 0.048, 0.082, 0.014, 0.006),
    materials.obsidianSteel
  );
  rearFoot.position.set(0, 0.036, 0.57);
  root.add(rearFoot);

  for (const sx of [-0.23, 0.23]) {
    const cap = new THREE.Mesh(
      createBeveledBox(0.082, 0.018, 0.096, 0.01, 0.004),
      materials.rubberGrip
    );
    cap.position.set(sx, 0.009, 0.57);
    root.add(cap);
  }

  // Twin rear rubber transport wheels mounted on brushed titanium brackets
  for (const sx of [-0.22, 0.22]) {
    const wheelBrk = new THREE.Mesh(
      createBeveledBox(0.044, 0.06, 0.06, 0.008, 0.003),
      materials.brushedTitanium
    );
    wheelBrk.position.set(sx, 0.056, 0.625);
    root.add(wheelBrk);

    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.026, 20),
      materials.rubberGrip
    );
    tire.rotation.z = Math.PI / 2;
    tire.position.set(sx, 0.048, 0.65);
    root.add(tire);

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.03, 14),
      materials.champagneBrass
    );
    hub.rotation.z = Math.PI / 2;
    hub.position.set(sx, 0.048, 0.65);
    root.add(hub);
  }

  // Chrome Notched Adjustment Ladder (along rear spine z = -0.02 to +0.46)
  const ladderY = 0.308;
  for (const sx of [-0.04, 0.04]) {
    const rail = new THREE.Mesh(
      createBeveledBox(0.012, 0.044, 0.50, 0.004, 0.002),
      materials.brushedTitanium
    );
    rail.position.set(sx, ladderY, 0.21);
    root.add(rail);
  }
  for (const nz of [0.02, 0.12, 0.22, 0.32, 0.42]) {
    const rung = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.092, 12),
      materials.chromePolished
    );
    rung.rotation.z = Math.PI / 2;
    rung.position.set(0, ladderY + 0.012, nz);
    root.add(rung);
  }

  // Articulated Seat & Backrest Hinge at z = -0.14
  const pivotZ = -0.14;
  const pivotY = 0.425;

  const hingeClevis = new THREE.Mesh(
    createBeveledBox(0.13, 0.15, 0.10, 0.01, 0.004),
    materials.obsidianSteel
  );
  hingeClevis.position.set(0, 0.355, pivotZ);
  root.add(hingeClevis);

  const hingePin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.013, 0.013, 0.16, 14),
    materials.chromePolished
  );
  hingePin.rotation.z = Math.PI / 2;
  hingePin.position.set(0, pivotY, pivotZ);
  root.add(hingePin);

  // Seat Pivot (extends frontward -Z toward mirror)
  const seatPivot = new THREE.Group();
  seatPivot.position.set(0, pivotY, pivotZ - 0.03);
  root.add(seatPivot);

  const seatCarrier = new THREE.Mesh(
    createBeveledBox(0.20, 0.022, 0.30, 0.006, 0.003),
    materials.matteBlackMetal
  );
  seatCarrier.position.set(0, 0.005, -0.17);
  seatPivot.add(seatCarrier);

  const seatPad = createErgonomicPad(0.31, 0.064, 0.35, materials.stitchedLeather);
  seatPad.position.set(0, 0.042, -0.18);
  seatPivot.add(seatPad);

  // Backrest Pivot (extends rearward +Z; NEGATIVE rotation.x lifts +Z end UPWARD!)
  const backrestPivot = new THREE.Group();
  backrestPivot.position.set(0, pivotY, pivotZ);
  root.add(backrestPivot);

  for (const sx of [-0.068, 0.068]) {
    const rib = new THREE.Mesh(
      createBeveledBox(0.024, 0.034, 0.74, 0.005, 0.002),
      materials.obsidianSteel
    );
    rib.position.set(sx, 0.002, 0.39);
    backrestPivot.add(rib);
  }

  const backrestPad = createErgonomicPad(0.29, 0.064, 0.80, materials.stitchedLeather);
  backrestPad.position.set(0, 0.044, 0.41);
  backrestPivot.add(backrestPad);

  const headrestAccent = createErgonomicPad(0.25, 0.016, 0.14, materials.stitchedLeather);
  headrestAccent.position.set(0, 0.074, 0.71);
  backrestPivot.add(headrestAccent);

  // Articulated Chrome Support Strut
  const strutPivot = new THREE.Group();
  root.add(strutPivot);
  const strutGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.0, 14);
  strutGeo.rotateX(Math.PI / 2);
  const strutMesh = new THREE.Mesh(strutGeo, materials.chromePolished);
  strutMesh.position.z = 0.5;
  strutPivot.add(strutMesh);

  const strutCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0105, 0.0105, 0.11, 12),
    materials.champagneBrass
  );
  strutCollar.rotation.z = Math.PI / 2;
  strutPivot.add(strutCollar);

  enableShadows(root, true, true);

  // --- Utility Bench Angle State (0° / 30° / 60° / 85°) ---
  let angleDeg = 30;
  let currentRad = THREE.MathUtils.degToRad(angleDeg);

  const updateStrut = (rad: number) => {
    const attachDist = 0.44;
    const attachY = pivotY + attachDist * Math.sin(rad) - 0.008 * Math.cos(rad);
    const attachZ = pivotZ + attachDist * Math.cos(rad) + 0.008 * Math.sin(rad);

    const norm = THREE.MathUtils.clamp(rad / THREE.MathUtils.degToRad(85), 0, 1);
    const notchZ = THREE.MathUtils.lerp(0.42, 0.03, norm);
    const notchY = ladderY + 0.012;

    const dy = attachY - notchY;
    const dz = attachZ - notchZ;
    const dist = Math.hypot(dy, dz);
    strutPivot.position.set(0, notchY, notchZ);
    strutPivot.rotation.set(Math.atan2(-dy, dz), 0, 0);
    strutMesh.scale.set(1, 1, Math.max(0.08, dist));
    strutMesh.position.z = dist * 0.5;
  };

  backrestPivot.rotation.x = -currentRad;
  seatPivot.rotation.x = currentRad * 0.18;
  updateStrut(currentRad);

  ctx.registerInteractive({
    id: 'fw-utility-bench',
    name: '商用可调多功能哑铃凳',
    zone: ZONE_LABEL,
    description: '带滚花前置提手、后置静音橡胶移动滚轮与四档齿条联动真皮靠背（0°–85°）。',
    object: root,
    focusPosition: new THREE.Vector3(1.05, 1.38, -2.85),
    focusTarget: new THREE.Vector3(-0.25, 0.68, -4.1),
    getControls: () => [
      {
        type: 'select',
        key: 'angle',
        label: '靠背角度',
        value: String(angleDeg),
        options: [
          { value: '0', label: '0° 平板' },
          { value: '30', label: '30° 上斜' },
          { value: '60', label: '60° 上斜' },
          { value: '85', label: '85° 坐姿' }
        ]
      }
    ],
    onControlChange: (key, value) => {
      if (key === 'angle') {
        const nextDeg = Number(value);
        if (nextDeg !== angleDeg) {
          angleDeg = nextDeg;
          audio.playPinClick();
        }
      }
    },
    onQuickInteract: () => audio.playPinClick(),
    update: (dt) => {
      const step = Math.min(dt, 0.05);
      const targetRad = THREE.MathUtils.degToRad(angleDeg);
      currentRad = THREE.MathUtils.lerp(currentRad, targetRad, Math.min(1, step * 8));
      backrestPivot.rotation.x = -currentRad;
      seatPivot.rotation.x = currentRad * 0.18;
      updateStrut(currentRad);
    }
  });

  ctx.registerCollider({
    minX: pos.x - 0.34,
    maxX: pos.x + 0.34,
    minZ: pos.z - 0.68,
    maxZ: pos.z + 0.68
  });

  ctx.registerAO({
    x: pos.x,
    z: pos.z,
    w: 0.7,
    d: 1.4,
    strength: 0.56,
    blur: 14
  });
}

// ============================================================================
// 6. COMPETITION KETTLEBELL RACK & EZ-CURL BAR STAND
// ============================================================================
function buildCompetitionKettlebell(
  kg: number,
  bandHex: string,
  materials: MaterialLibrary
): THREE.Group {
  const kb = new THREE.Group();

  // Competition spherical shell with flat machined base (slightly graduated 0.182–0.214m diameter)
  const t = THREE.MathUtils.clamp((kg - 8) / 24, 0, 1);
  const bodyR = THREE.MathUtils.lerp(0.091, 0.107, t);
  const flatCut = bodyR * 0.78; // Flat bottom below sphere center

  const castIronMat = new THREE.MeshStandardMaterial({
    color: '#1b1d24',
    roughness: 0.54,
    metalness: 0.58
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: bandHex,
    roughness: 0.32,
    metalness: 0.22
  });

  // Spherical flat-bottomed body via LatheGeometry (y = 0 at base)
  const profile: THREE.Vector2[] = [new THREE.Vector2(0.001, 0)];
  const steps = 18;
  const startTheta = Math.asin(-flatCut / bodyR);
  const endTheta = Math.PI / 2 - 0.18;
  for (let i = 0; i <= steps; i++) {
    const theta = THREE.MathUtils.lerp(startTheta, endTheta, i / steps);
    const r = Math.cos(theta) * bodyR;
    const y = flatCut + Math.sin(theta) * bodyR;
    profile.push(new THREE.Vector2(Math.max(0.002, r), y));
  }
  profile.push(new THREE.Vector2(0.001, flatCut + bodyR * 0.985));

  const bodyMesh = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), castIronMat);
  kb.add(bodyMesh);

  // Subtle horizontal international color identification ring around upper shoulder
  const collarRing = new THREE.Mesh(
    new THREE.TorusGeometry(bodyR * 0.54, 0.0055, 10, 26),
    bandMat
  );
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = flatCut + bodyR * 0.84;
  kb.add(collarRing);

  // Competition square-arch handle via createTubeStrut (brushed bare steel competition finish)
  const shoulderY = flatCut + bodyR * 0.72;
  const topY = flatCut + bodyR + 0.095;
  const hornHalfX = bodyR * 0.74;

  const handle = createTubeStrut(
    [
      [-hornHalfX * 0.85, shoulderY - 0.01, 0],
      [-hornHalfX, shoulderY + 0.045, 0],
      [-hornHalfX * 0.92, topY - 0.01, 0],
      [0, topY, 0],
      [hornHalfX * 0.92, topY - 0.01, 0],
      [hornHalfX, shoulderY + 0.045, 0],
      [hornHalfX * 0.85, shoulderY - 0.01, 0]
    ],
    0.0165,
    materials.brushedTitanium,
    28,
    12
  );
  kb.add(handle);

  // International competition color bands on both handle horns!
  const hornBandGeo = new THREE.CylinderGeometry(0.0185, 0.0185, 0.032, 14);
  for (const sx of [-1, 1]) {
    const band = new THREE.Mesh(hornBandGeo, bandMat);
    band.position.set(sx * hornHalfX * 0.96, shoulderY + 0.042, 0);
    band.rotation.z = sx * 0.14;
    kb.add(band);
  }

  // Embossed front weight badge facing +Z
  const badgeMat = createKettlebellBadgeMaterial(kg, bandHex);
  const badge = new THREE.Mesh(new THREE.CircleGeometry(bodyR * 0.48, 22), badgeMat);
  badge.position.set(0, flatCut + 0.005, bodyR + 0.0015);
  kb.add(badge);

  return kb;
}

function buildEZCurlBar(materials: MaterialLibrary): THREE.Group {
  const bar = new THREE.Group();

  // Oriented vertically (along Y) so bottom sleeve seats directly into the vertical rack holster!
  // Bottom sleeve (y = 0 to 0.20)
  const btmSleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 0.20, 18),
    materials.chromePolished
  );
  btmSleeve.position.y = 0.10;
  bar.add(btmSleeve);

  const btmCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.036, 0.028, 18),
    materials.obsidianSteel
  );
  btmCollar.position.y = 0.214;
  bar.add(btmCollar);

  const btmBrass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.037, 0.037, 0.007, 18),
    materials.champagneBrass
  );
  btmBrass.position.y = 0.23;
  bar.add(btmBrass);

  // Authentic Wavy Zig-Zag Camber EZ-Curl Grip Shaft via createTubeStrut (y = 0.23 to 1.03)
  const zigZagShaft = createTubeStrut(
    [
      [0, 0.23, 0],
      [0, 0.30, 0],
      [0, 0.41, 0.046],
      [0, 0.52, -0.024],
      [0, 0.63, 0.032],
      [0, 0.74, -0.024],
      [0, 0.85, 0.046],
      [0, 0.96, 0],
      [0, 1.03, 0]
    ],
    0.0145,
    materials.knurledChrome,
    40,
    12
  );
  bar.add(zigZagShaft);

  // Top collar & Olympic sleeve (y = 1.03 to 1.26)
  const topBrass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.037, 0.037, 0.007, 18),
    materials.champagneBrass
  );
  topBrass.position.y = 1.03;
  bar.add(topBrass);

  const topCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.036, 0.028, 18),
    materials.obsidianSteel
  );
  topCollar.position.y = 1.046;
  bar.add(topCollar);

  const topSleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 0.20, 18),
    materials.chromePolished
  );
  topSleeve.position.y = 1.16;
  bar.add(topSleeve);

  const topCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.008, 16),
    materials.champagneBrass
  );
  topCap.position.y = 1.264;
  bar.add(topCap);

  return bar;
}

function buildSpringCollar(materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  // Coiled triple spring rings
  for (let i = 0; i < 3; i++) {
    const coil = new THREE.Mesh(
      new THREE.TorusGeometry(0.028, 0.004, 8, 20),
      materials.chromePolished
    );
    coil.position.z = (i - 1) * 0.009;
    g.add(coil);
  }
  // Dual pinched grip handles with red rubberized tips
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.068, 8),
      materials.chromePolished
    );
    arm.position.set(sx * 0.018, 0.048, sx * 0.008);
    arm.rotation.z = -sx * 0.28;
    g.add(arm);

    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0075, 0.0075, 0.036, 10),
      materials.anodizedRed
    );
    grip.position.set(sx * 0.024, 0.068, sx * 0.008);
    grip.rotation.z = -sx * 0.28;
    g.add(grip);
  }
  return g;
}

function buildKettlebellRackStation(ctx: SceneContext, parent: THREE.Group): void {
  const { materials, audio } = ctx;
  const pos = LAYOUT.kettlebellRack;
  const root = new THREE.Group();
  root.name = 'kettlebell-rack-station';
  root.position.set(pos.x, 0, pos.z);
  root.rotation.y = pos.rotY;
  parent.add(root);

  const rackW = 1.55;
  const rackD = 0.66;
  const rackH = 0.86;
  const cheekX = rackW / 2 - 0.032; // ±0.743

  // --- Sleek 2-Tier Obsidian & Brushed Titanium Kettlebell Rack ---
  const cheekShape = new THREE.Shape();
  cheekShape.moveTo(-rackD / 2, 0.02);
  cheekShape.lineTo(rackD / 2, 0.02);
  cheekShape.lineTo(rackD / 2, 0.22);
  cheekShape.lineTo(0.10, rackH - 0.04);
  cheekShape.lineTo(-rackD / 2 + 0.04, rackH);
  cheekShape.lineTo(-rackD / 2, rackH - 0.05);
  cheekShape.closePath();

  const cheekGeo = new THREE.ExtrudeGeometry(cheekShape, {
    depth: 0.044,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.007,
    bevelSegments: 3
  });
  cheekGeo.rotateY(-Math.PI / 2);
  cheekGeo.center();

  for (const sx of [-1, 1]) {
    const cheek = new THREE.Mesh(cheekGeo, materials.obsidianSteel);
    cheek.position.set(sx * cheekX, rackH / 2 + 0.01, 0);
    root.add(cheek);

    const titaniumInlay = new THREE.Mesh(cheekGeo, materials.brushedTitanium);
    titaniumInlay.scale.set(0.28, 0.84, 0.84);
    titaniumInlay.position.set(sx * (cheekX + 0.026), rackH / 2 + 0.01, 0.01);
    root.add(titaniumInlay);

    const foot = new THREE.Mesh(
      createBeveledBox(0.072, 0.022, rackD + 0.02, 0.01, 0.004),
      materials.rubberGrip
    );
    foot.position.set(sx * cheekX, 0.011, 0);
    root.add(foot);
  }

  // Top rear architectural tie bar with champagne-brass accent
  const topBar = new THREE.Mesh(
    createBeveledBox(rackW - 0.06, 0.048, 0.042, 0.008, 0.003),
    materials.obsidianSteel
  );
  topBar.position.set(0, rackH - 0.03, -rackD / 2 + 0.075);
  root.add(topBar);

  const brassStripe = new THREE.Mesh(
    createBeveledBox(0.68, 0.018, 0.048, 0.004, 0.002),
    materials.champagneBrass
  );
  brassStripe.position.set(0, rackH - 0.03, -rackD / 2 + 0.08);
  root.add(brassStripe);

  // 2 Heavy Rubberized Flat Shelf Decks with Rolled Front Lip
  const shelfW = rackW - 0.09;
  const shelfDefs = [
    { y: 0.62, z: -0.09, d: 0.30 }, // Top tier (8, 12, 16, 20 kg)
    { y: 0.16, z: 0.10, d: 0.34 } // Bottom tier (24, 28, 32 kg)
  ];

  for (const sh of shelfDefs) {
    const steelTray = new THREE.Mesh(
      createBeveledBox(shelfW, 0.034, sh.d, 0.006, 0.003),
      materials.obsidianSteel
    );
    steelTray.position.set(0, sh.y - 0.017, sh.z);
    root.add(steelTray);

    const rubberMat = new THREE.Mesh(
      createBeveledBox(shelfW - 0.03, 0.012, sh.d - 0.025, 0.004, 0.002),
      materials.rubberGrip
    );
    rubberMat.position.set(0, sh.y + 0.004, sh.z);
    root.add(rubberMat);

    // Brushed titanium front lip guard
    const frontLip = new THREE.Mesh(
      createBeveledBox(shelfW, 0.028, 0.014, 0.004, 0.002),
      materials.brushedTitanium
    );
    frontLip.position.set(0, sh.y + 0.008, sh.z + sh.d / 2 - 0.004);
    root.add(frontLip);
  }

  // --- 7 Competition Cast-Iron Kettlebells (8, 12, 16, 20, 24, 28, 32 kg) ---
  interface KettlebellRecord {
    kg: number;
    mesh: THREE.Group;
    homePos: THREE.Vector3;
    liftBlend: number;
    settlePending: boolean;
  }

  const kbSpecs: { kg: number; band: string; x: number; y: number; z: number }[] = [
    { kg: 8, band: '#e85a9c', x: -0.48, y: 0.63, z: -0.09 },
    { kg: 12, band: '#2563eb', x: -0.16, y: 0.63, z: -0.09 },
    { kg: 16, band: '#eab308', x: 0.16, y: 0.63, z: -0.09 },
    { kg: 20, band: '#8b5cf6', x: 0.48, y: 0.63, z: -0.09 },
    { kg: 24, band: '#16a34a', x: -0.38, y: 0.17, z: 0.10 },
    { kg: 28, band: '#f97316', x: 0.0, y: 0.17, z: 0.10 },
    { kg: 32, band: '#dc2626', x: 0.38, y: 0.17, z: 0.10 }
  ];

  const kbRecords = new Map<number, KettlebellRecord>();
  for (const s of kbSpecs) {
    const kbMesh = buildCompetitionKettlebell(s.kg, s.band, materials);
    kbMesh.position.set(s.x, s.y, s.z);
    root.add(kbMesh);
    kbRecords.set(s.kg, {
      kg: s.kg,
      mesh: kbMesh,
      homePos: new THREE.Vector3(s.x, s.y, s.z),
      liftBlend: 0,
      settlePending: false
    });
  }

  // --- Side Vertical Bar Holsters (East +X cheek) with Wavy EZ-Curl Bar & Spare Spring Collars ---
  const holsterX = rackW / 2 + 0.075; // +0.85m local X
  const holsterBase = new THREE.Mesh(
    createBeveledBox(0.14, 0.026, 0.42, 0.012, 0.004),
    materials.obsidianSteel
  );
  holsterBase.position.set(holsterX, 0.013, -0.04);
  root.add(holsterBase);

  // Two vertical steel bar holster sockets with UHMW top liners
  for (const hz of [-0.14, 0.06]) {
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.038, 0.21, 20),
      materials.obsidianSteel
    );
    tube.position.set(holsterX, 0.12, hz);
    root.add(tube);

    const linerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.032, 0.006, 8, 20),
      materials.rubberGrip
    );
    linerRing.rotation.x = Math.PI / 2;
    linerRing.position.set(holsterX, 0.225, hz);
    root.add(linerRing);

    const brassBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.039, 0.039, 0.012, 20),
      materials.champagneBrass
    );
    brassBand.position.set(holsterX, 0.195, hz);
    root.add(brassBand);
  }

  // Wavy EZ-Curl Bar seated cleanly in front holster socket
  const ezCurlBar = buildEZCurlBar(materials);
  ezCurlBar.position.set(holsterX, 0.028, 0.06);
  ezCurlBar.rotation.y = 0.28; // Slight angle to show off the wavy camber profile!
  root.add(ezCurlBar);

  // Short knurled Olympic tricep/accessory bar in rear holster socket + spare spring collars on pegs
  const shortBar = new THREE.Group();
  shortBar.position.set(holsterX, 0.028, -0.14);
  const sbShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 0.96, 16),
    materials.knurledChrome
  );
  sbShaft.position.y = 0.50;
  shortBar.add(sbShaft);
  for (const sy of [0.16, 0.84]) {
    const col = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.022, 16),
      materials.obsidianSteel
    );
    col.position.y = sy;
    shortBar.add(col);
  }
  const sbTopCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.16, 16),
    materials.chromePolished
  );
  sbTopCap.position.y = 0.93;
  shortBar.add(sbTopCap);
  root.add(shortBar);

  // Spare Spring Collar Pegs mounted on upper east side cheek
  for (const py of [0.46, 0.62]) {
    const peg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.11, 14),
      materials.chromePolished
    );
    peg.rotation.z = Math.PI / 2;
    peg.position.set(cheekX + 0.07, py, -0.10);
    root.add(peg);

    const sc = buildSpringCollar(materials);
    sc.position.set(cheekX + 0.095, py, -0.10);
    sc.rotation.y = Math.PI / 2;
    root.add(sc);
  }

  enableShadows(root, true, true);

  // --- Interactive Dynamic Pendulum Hip-Hinge Kettlebell Swing ---
  let swinging = false;
  let selectedKbKg = 20;
  let swingTime = 0;

  const getControls = (): EquipmentControl[] => [
    {
      type: 'toggle',
      key: 'swinging',
      label: '壶铃摇摆演示',
      activeLabel: '停止并放回',
      value: swinging
    },
    {
      type: 'select',
      key: 'kbWeight',
      label: '壶铃配重',
      value: String(selectedKbKg),
      options: [
        { value: '12', label: '12kg' },
        { value: '20', label: '20kg' },
        { value: '28', label: '28kg' }
      ]
    }
  ];

  const onControlChange = (key: string, value: boolean | number | string) => {
    if (key === 'swinging') {
      swinging = Boolean(value);
      const rec = kbRecords.get(selectedKbKg);
      if (swinging) {
        swingTime = 0;
        audio.playPlateClink();
      } else if (rec && rec.liftBlend > 0.05) {
        rec.settlePending = true;
      }
    } else if (key === 'kbWeight') {
      const nextKg = Number(value);
      if (nextKg !== selectedKbKg) {
        const prev = kbRecords.get(selectedKbKg);
        if (prev && prev.liftBlend > 0.05) {
          prev.settlePending = true;
        }
        selectedKbKg = nextKg;
        if (swinging) {
          audio.playPlateClink();
        } else {
          audio.playPinClick();
        }
      }
    }
  };

  const update = (dt: number) => {
    const step = Math.min(dt, 0.05);
    if (swinging) {
      swingTime += step;
    }

    // Shoulder pendulum pivot centered cleanly in front of the rack (zero rack/bench collision!)
    const pivotY = 1.22;
    const pivotZ = 0.68;
    const armRadius = 0.58;

    for (const rec of kbRecords.values()) {
      const isActive = swinging && rec.kg === selectedKbKg;
      if (isActive) {
        rec.liftBlend = Math.min(1, rec.liftBlend + step * 1.45);
      } else if (rec.liftBlend > 0) {
        rec.liftBlend = Math.max(0, rec.liftBlend - step * 1.5);
        if (rec.settlePending && rec.liftBlend <= 0.02) {
          rec.settlePending = false;
          audio.playPlateClink();
        }
      } else {
        continue;
      }

      const blend = smoothstep01(rec.liftBlend);
      const liftArc = Math.sin(blend * Math.PI) * 0.22;

      // Ballistic hip-hinge swing wave: explosive drive through bottom, weightless float at top apex!
      const omega = 3.55; // ~1.77s realistic athletic swing period
      const rawSin = Math.sin(swingTime * omega - Math.PI * 0.35);
      // Asymmetric gravity float shaping: lingers slightly longer near +1 (chest-height apex)
      const shaped = rawSin + 0.14 * Math.sin(2 * (swingTime * omega - Math.PI * 0.35));
      const normSwing = THREE.MathUtils.clamp((shaped + 1.08) / 2.16, 0, 1);

      // Swing arc angle from -30° (back-hike between legs) to +86° (chest-height float pointing forward +Z)
      const activeGate = smoothstep01((rec.liftBlend - 0.55) / 0.45);
      const swingAngle = THREE.MathUtils.lerp(-0.48, 1.48, normSwing) * activeGate;

      // Pendulum position (offset smoothly along arm arc with safe floor clearance)
      const targetX = 0;
      const targetY = pivotY - Math.cos(swingAngle) * armRadius - 0.14 * (1 - Math.sin(Math.max(0, swingAngle)));
      const targetZ = pivotZ + Math.sin(swingAngle) * armRadius;

      rec.mesh.position.set(
        THREE.MathUtils.lerp(rec.homePos.x, targetX, blend),
        THREE.MathUtils.lerp(rec.homePos.y, targetY, blend) + liftArc,
        THREE.MathUtils.lerp(rec.homePos.z, targetZ, blend)
      );

      // Kettlebell aligns naturally with arm trajectory (handle points toward shoulders, heavy base extends outward!)
      const targetPitch = -swingAngle * 0.96;
      rec.mesh.rotation.set(THREE.MathUtils.lerp(0, targetPitch, blend), 0, 0);
    }
  };

  ctx.registerInteractive({
    id: 'fw-kettlebell-rack',
    name: '竞技壶铃架与曲杆支架',
    zone: ZONE_LABEL,
    description: '双层钛金碳钢架配 7 只国际色环竞技铸铁壶铃（8–32kg）、侧挂波浪曲杆与弹簧卡扣。',
    object: root,
    focusPosition: new THREE.Vector3(0.95, 1.48, -4.32),
    focusTarget: new THREE.Vector3(-0.28, 0.72, -5.82),
    getControls,
    onControlChange,
    onQuickInteract: () => audio.playPinClick(),
    update
  });

  ctx.registerCollider({
    minX: pos.x - rackW / 2 - 0.04,
    maxX: pos.x + rackW / 2 + 0.16,
    minZ: pos.z - rackD / 2 - 0.04,
    maxZ: pos.z + rackD / 2 + 0.06
  });

  ctx.registerAO({
    x: pos.x + 0.04,
    z: pos.z,
    w: rackW + 0.28,
    d: rackD + 0.14,
    strength: 0.62,
    blur: 15
  });
}

// ============================================================================
// PUBLIC ZONE ENTRYPOINT
// ============================================================================
export function buildFreeWeightsZone(ctx: SceneContext): void {
  const fwGroup = new THREE.Group();
  fwGroup.name = 'free-weights-zone';
  ctx.scene.add(fwGroup);

  buildPowerRackStation(ctx, fwGroup);
  buildChalkStandStation(ctx, fwGroup);
  buildBenchPressStation(ctx, fwGroup);
  buildDumbbellRackStation(ctx, fwGroup);
  buildUtilityBenchStation(ctx, fwGroup);
  buildKettlebellRackStation(ctx, fwGroup);

  ctx.registerAssemblyGroup(fwGroup, 3);
}
