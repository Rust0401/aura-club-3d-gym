import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { GYM_DIMS, LAYOUT } from '../../core/floorplan';
import { attachReflectorGuard, LAYER_INTERIOR_EQUIP } from '../../core/reflectorGuard';
import { mergeStaticMeshes } from '../../core/meshBatcher';
import type { SceneContext } from '../../core/types';
import type { MaterialLibrary } from '../../materials/materialFactory';
import {
  createBeveledBox,
  createTubeStrut,
  enableShadows
} from '../../materials/geometryHelpers';

/**
 * Remaps top/bottom planar UVs of a BoxGeometry into continuous world-space tiling
 * so adjacent floor plates (walnut planks, basalt pavers, EPDM tiles) align seamlessly.
 */
function createWorldUVFloorSlab(
  w: number,
  d: number,
  h: number,
  worldX: number,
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
    if (Math.abs(norm.getY(i)) > 0.5) {
      const wx = worldX + pos.getX(i);
      const wz = worldZ + pos.getZ(i);
      uv.setXY(i, wx / uvScaleX, wz / uvScaleZ);
    }
  }
  uv.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(worldX, -h / 2, worldZ);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** Creates a horizontal beveled slab centered at (x, y, z) with dimensions (w along X, h along Y, d along Z). */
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

/** Creates a slim glowing architectural plaque using MaterialLibrary.createSignTexture */
function createIlluminatedSignPlaque(
  width: number,
  height: number,
  depth: number,
  title: string,
  subtitle: string,
  materials: MaterialLibrary,
  opts?: {
    texW?: number;
    texH?: number;
    emissiveIntensity?: number;
    doubleSided?: boolean;
    halo?: boolean;
  }
): THREE.Group {
  const g = new THREE.Group();

  const housing = new THREE.Mesh(
    createBeveledBox(width, height, depth, Math.min(height * 0.14, 0.03), 0.008),
    materials.obsidianSteel
  );
  housing.castShadow = true;
  housing.receiveShadow = true;
  g.add(housing);

  // Perimeter slim champagne-brass frame accent
  const brassTrim = new THREE.Mesh(
    createBeveledBox(width + 0.012, height + 0.012, depth * 0.45, Math.min(height * 0.14, 0.03), 0.004),
    materials.champagneBrass
  );
  brassTrim.position.z = depth * 0.2;
  g.add(brassTrim);

  if (opts?.halo) {
    const haloBack = new THREE.Mesh(
      createBeveledBox(width + 0.04, height + 0.04, 0.016, 0.02, 0.004),
      materials.ledAmber
    );
    haloBack.position.z = -depth * 0.52;
    g.add(haloBack);
  }

  const tex = materials.createSignTexture(title, subtitle, {
    w: opts?.texW ?? 1024,
    h: opts?.texH ?? 180,
    bg: '#0e1017',
    fg: '#fcf6ea',
    accent: '#dfb87d'
  });

  const faceMat = new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: new THREE.Color('#ffeed8'),
    emissiveIntensity: opts?.emissiveIntensity ?? 0.72,
    roughness: 0.22,
    metalness: 0.12
  });

  const faceGeo = new THREE.PlaneGeometry(width - 0.06, height - 0.055);
  const frontFace = new THREE.Mesh(faceGeo, faceMat);
  frontFace.position.z = depth / 2 + 0.003;
  g.add(frontFace);

  if (opts?.doubleSided) {
    const backFace = new THREE.Mesh(faceGeo, faceMat);
    backFace.rotation.y = Math.PI;
    backFace.position.z = -depth / 2 - 0.003;
    g.add(backFace);
  }

  return g;
}

/** Creates a luxury dark-woven branded welcome mat texture */
function createWelcomeMatTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#181a20';
  ctx.fillRect(0, 0, 512, 256);

  // Fine architectural ribbed textile pattern
  for (let y = 0; y < 256; y += 6) {
    ctx.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, y, 512, 3);
  }

  // Champagne inlay border
  ctx.strokeStyle = 'rgba(216, 180, 124, 0.72)';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, 476, 220);
  ctx.strokeStyle = 'rgba(216, 180, 124, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(28, 28, 456, 200);

  // Brand monogram & title
  ctx.fillStyle = '#e7c68f';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 52px "Segoe UI", sans-serif';
  ctx.fillText('A U R A', 256, 108);

  ctx.fillStyle = 'rgba(244, 236, 222, 0.78)';
  ctx.font = '600 20px "Segoe UI", sans-serif';
  ctx.fillText('24H FITNESS ATELIER', 256, 166);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Creates an architectural low warm pathway bollard light */
function createArchitecturalBollard(materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();

  // Chamfered anchor base plate
  const basePlate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.082, 0.095, 0.035, 20),
    materials.obsidianSteel
  );
  basePlate.position.y = 0.0175;
  g.add(basePlate);

  // Main matte anodized column
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.066, 0.42, 20),
    materials.matteBlackMetal
  );
  shaft.position.y = 0.245;
  g.add(shaft);

  // Brushed brass transition ring
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.063, 0.063, 0.014, 20),
    materials.champagneBrass
  );
  collar.position.y = 0.46;
  g.add(collar);

  // Warm 360° glowing cylindrical LED core
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.042, 0.115, 16),
    materials.ledWarm
  );
  core.position.y = 0.525;
  g.add(core);

  // 4 slim vertical anti-glare louvers around diffuser
  const finGeo = createBeveledBox(0.012, 0.125, 0.018, 0.002, 0.002);
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const fin = new THREE.Mesh(finGeo, materials.obsidianSteel);
    fin.position.set(Math.cos(ang) * 0.056, 0.525, Math.sin(ang) * 0.056);
    fin.rotation.y = -ang;
    g.add(fin);
  }

  // Tapered beveled cap dome
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.068, 0.045, 20),
    materials.obsidianSteel
  );
  cap.position.y = 0.605;
  g.add(cap);

  enableShadows(g, true, true);
  return g;
}

/** Creates an architectural dark-concrete planter with sculptural multi-cluster olive tree & shrubs */
function createArchitecturalPlanter(
  w: number,
  d: number,
  h: number,
  seed: number,
  materials: MaterialLibrary
): THREE.Group {
  const g = new THREE.Group();

  // Deterministic pseudo-random generator for organic branch & canopy layout
  let s = seed % 2147483647;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  // Recessed shadow plinth base
  const plinth = makeHorizontalBevel(w - 0.14, 0.07, d - 0.14, 0.04, 0.01, materials.obsidianSteel);
  plinth.position.y = 0.035;
  g.add(plinth);

  // Hairline brass reveal
  const brassBand = makeHorizontalBevel(w - 0.08, 0.016, d - 0.08, 0.04, 0.004, materials.champagneBrass);
  brassBand.position.y = 0.075;
  g.add(brassBand);

  // Outer sculpted dark concrete trough body
  const outer = makeHorizontalBevel(w, h - 0.08, d, 0.05, 0.018, materials.terracottaDark);
  outer.position.y = 0.08 + (h - 0.08) / 2;
  g.add(outer);

  // Architectural beveled top rim coping
  const rimThick = 0.075;
  const rimY = h + 0.012;
  const rimGeoX = createBeveledBox(w + 0.02, 0.036, rimThick, 0.008, 0.005);
  const rimGeoZ = createBeveledBox(rimThick, 0.036, d - rimThick * 1.6, 0.008, 0.005);
  for (const sz of [-1, 1]) {
    const r = new THREE.Mesh(rimGeoX, materials.obsidianSteel);
    r.position.set(0, rimY, sz * (d / 2 - rimThick / 2));
    g.add(r);
  }
  for (const sx of [-1, 1]) {
    const r = new THREE.Mesh(rimGeoZ, materials.obsidianSteel);
    r.position.set(sx * (w / 2 - rimThick / 2), rimY, 0);
    g.add(r);
  }

  // Dark volcanic pebble soil bed
  const soil = makeHorizontalBevel(
    w - rimThick * 1.9,
    0.04,
    d - rimThick * 1.9,
    0.03,
    0.006,
    materials.honedBasalt
  );
  soil.position.y = h - 0.015;
  g.add(soil);

  // Recessed miniature warm uplight puck nestled in pebbles
  const puckRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.058, 0.064, 0.02, 16),
    materials.obsidianSteel
  );
  puckRing.position.set(0.18, h + 0.01, 0.16);
  g.add(puckRing);
  const puckLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.042, 0.012, 16),
    materials.ledWarm
  );
  puckLens.position.set(0.18, h + 0.018, 0.16);
  g.add(puckLens);

  // Sculptural multi-stemmed olive tree trunks & branches
  const trunkMat = materials.smokedWalnut;
  const baseY = h;
  const branchTips: THREE.Vector3[] = [];

  const mainTrunks: [number, number, number][][] = [
    [
      [-0.04, baseY, 0.02],
      [-0.12, baseY + 0.42, 0.08],
      [-0.22, baseY + 0.92, -0.06],
      [-0.32, baseY + 1.48, -0.14]
    ],
    [
      [0.05, baseY, -0.03],
      [0.14, baseY + 0.46, -0.1],
      [0.24, baseY + 1.02, 0.05],
      [0.34, baseY + 1.62, 0.12]
    ],
    [
      [0.0, baseY, 0.05],
      [-0.04, baseY + 0.54, 0.16],
      [0.06, baseY + 1.18, 0.18],
      [0.02, baseY + 1.82, 0.04]
    ]
  ];

  for (let t = 0; t < mainTrunks.length; t++) {
    const pts = mainTrunks[t].map(([px, py, pz]) => [
      px + (rand() - 0.5) * 0.05,
      py,
      pz + (rand() - 0.5) * 0.05
    ] as [number, number, number]);

    const trunkMesh = createTubeStrut(pts, 0.036 - t * 0.004, trunkMat, 20, 8);
    g.add(trunkMesh);

    const tip = pts[pts.length - 1];
    branchTips.push(new THREE.Vector3(tip[0], tip[1], tip[2]));

    // Secondary spreading bough off mid-trunk
    const mid = pts[2];
    const sideDir = t === 0 ? -1 : t === 1 ? 1 : rand() > 0.5 ? 1 : -1;
    const subTip: [number, number, number] = [
      mid[0] + sideDir * (0.24 + rand() * 0.14),
      mid[1] + 0.36 + rand() * 0.16,
      mid[2] + (rand() - 0.5) * 0.36
    ];
    const subBranch = createTubeStrut(
      [mid, [(mid[0] + subTip[0]) / 2, mid[1] + 0.22, (mid[2] + subTip[2]) / 2], subTip],
      0.02,
      trunkMat,
      12,
      7
    );
    g.add(subBranch);
    branchTips.push(new THREE.Vector3(...subTip));
  }

  // Botanical alpha-cutout Mediterranean silvery-sage olive foliage sprigs (replaces low-poly icosahedron balls!)
  const oliveLeafMat = (() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const octx = c.getContext('2d')!;
    octx.clearRect(0, 0, 512, 512);

    // Slender woody olive twig + branching lateral petioles
    octx.strokeStyle = '#5a4a3a';
    octx.lineCap = 'round';
    octx.lineWidth = 6;
    octx.beginPath();
    octx.moveTo(256, 496);
    octx.quadraticCurveTo(246, 280, 258, 38);
    octx.stroke();

    const subStems: [number, number, number, number][] = [
      [254, 410, 126, 315],
      [254, 392, 388, 302],
      [252, 305, 98, 202],
      [253, 290, 412, 192],
      [254, 198, 138, 102],
      [256, 185, 376, 94],
      [257, 112, 195, 42],
      [257, 108, 318, 40]
    ];
    octx.lineWidth = 3.5;
    for (const [x0, y0, x1, y1] of subStems) {
      octx.beginPath();
      octx.moveTo(x0, y0);
      octx.lineTo(x1, y1);
      octx.stroke();
    }

    // Lanceolate Mediterranean olive leaves (silvery-sage & deep olive-emerald with crisp midribs)
    const drawOliveLeaf = (lx: number, ly: number, ang: number, len: number, wid: number, tone: number) => {
      octx.save();
      octx.translate(lx, ly);
      octx.rotate(ang);
      const r = Math.round(74 + tone * 58);
      const gr = Math.round(104 + tone * 64);
      const b = Math.round(72 + tone * 52);
      octx.fillStyle = `rgb(${r},${gr},${b})`;
      octx.beginPath();
      octx.moveTo(0, 0);
      octx.bezierCurveTo(-wid, -len * 0.30, -wid * 0.85, -len * 0.74, 0, -len);
      octx.bezierCurveTo(wid * 0.85, -len * 0.74, wid, -len * 0.30, 0, 0);
      octx.closePath();
      octx.fill();

      octx.strokeStyle = `rgba(${Math.min(255, r + 42)},${Math.min(255, gr + 44)},${Math.min(255, b + 36)},0.75)`;
      octx.lineWidth = 1.6;
      octx.beginPath();
      octx.moveTo(0, -3);
      octx.lineTo(0, -len * 0.86);
      octx.stroke();
      octx.restore();
    };

    let ls = 44179;
    const lrand = () => {
      ls = (ls * 16807) % 2147483647;
      return (ls - 1) / 2147483646;
    };

    for (let i = 0; i < 88; i++) {
      const st = subStems[i % subStems.length];
      const f = 0.18 + lrand() * 0.86;
      const px = st[0] + (st[2] - st[0]) * f + (lrand() - 0.5) * 34;
      const py = st[1] + (st[3] - st[1]) * f + (lrand() - 0.5) * 30;
      const ang = Math.atan2(st[2] - st[0], st[1] - st[3]) + (lrand() - 0.5) * 1.15;
      drawOliveLeaf(px, py, ang, 46 + lrand() * 34, 10 + lrand() * 6, lrand());
    }
    for (let i = 0; i < 18; i++) {
      drawOliveLeaf(
        256 + (lrand() - 0.5) * 64,
        74 + (lrand() - 0.5) * 44,
        (lrand() - 0.5) * 1.4,
        48 + lrand() * 28,
        10 + lrand() * 5,
        0.35 + lrand() * 0.65
      );
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.42,
      roughness: 0.68,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
  })();

  // Volumetric 3-plane crossed sprig cluster geometry so foliage looks lush from every angle
  const sprigClusterGeo = (() => {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let k = 0; k < 3; k++) {
      const yaw = (k * Math.PI * 2) / 3;
      const tilt = k === 1 ? 0.28 : -0.24;
      const cY = Math.cos(yaw);
      const sY = Math.sin(yaw);
      const cT = Math.cos(tilt);
      const sT = Math.sin(tilt);
      const base = positions.length / 3;
      const hw = 0.26;
      const hh = 0.52;
      const pts: [number, number, number, number, number][] = [
        [-hw, -0.06, -0.02, 0, 0],
        [hw, -0.06, -0.02, 1, 0],
        [-hw * 1.05, hh * 0.5, 0.04, 0, 0.5],
        [hw * 1.05, hh * 0.5, 0.04, 1, 0.5],
        [-hw * 0.9, hh, -0.01, 0, 1],
        [hw * 0.9, hh, -0.01, 1, 1]
      ];
      for (const [lx, ly, lz, u, v] of pts) {
        const ty = ly * cT - lz * sT;
        const tz = ly * sT + lz * cT;
        positions.push(lx * cY + tz * sY, ty, -lx * sY + tz * cY);
        uvs.push(u, v);
      }
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      indices.push(base + 2, base + 3, base + 4, base + 3, base + 5, base + 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  })();

  branchTips.forEach((tip) => {
    const clusterCount = 5;
    for (let c = 0; c < clusterCount; c++) {
      const puff = new THREE.Mesh(sprigClusterGeo, oliveLeafMat);
      const sc = 0.68 + rand() * 0.36;
      puff.scale.set(sc, sc * (0.85 + rand() * 0.25), sc);
      puff.position.set(
        tip.x + (rand() - 0.5) * 0.26,
        tip.y - 0.14 + (rand() - 0.3) * 0.16,
        tip.z + (rand() - 0.5) * 0.26
      );
      puff.rotation.set((rand() - 0.5) * 0.55, rand() * Math.PI * 2, (rand() - 0.5) * 0.55);
      g.add(puff);
    }
  });

  // Low botanical rosemary / olive groundcover sprigs hugging the volcanic pebbles
  const shrubCount = 7;
  for (let i = 0; i < shrubCount; i++) {
    const ang = (i / shrubCount) * Math.PI * 2 + rand() * 0.4;
    const distX = (w * 0.27) * (0.62 + rand() * 0.36);
    const distZ = (d * 0.27) * (0.62 + rand() * 0.36);
    const shrub = new THREE.Mesh(sprigClusterGeo, oliveLeafMat);
    const sc = 0.42 + rand() * 0.16;
    shrub.scale.set(sc * 1.15, sc * 0.72, sc * 1.15);
    shrub.position.set(Math.cos(ang) * distX, baseY + 0.01, Math.sin(ang) * distZ);
    shrub.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
    g.add(shrub);
  }

  enableShadows(g, true, true);
  return g;
}

export function buildArchitecture(ctx: SceneContext): { ceilingGroup: THREE.Group } {
  const { scene, materials } = ctx;

  const plinthGroup = new THREE.Group();
  plinthGroup.name = 'AuraPlinth';

  const shellGroup = new THREE.Group();
  shellGroup.name = 'AuraArchitecturalShell';

  const ceilingGroup = new THREE.Group();
  ceilingGroup.name = 'AuraSmartCeiling';

  const {
    slabW,
    slabD,
    interiorMinX,
    interiorMaxX,
    interiorMinZ,
    interiorMaxZ,
    ceilingY,
    mirrorMinX,
    mirrorMaxX,
    mirrorMinY,
    mirrorMaxY,
    mirrorZ
  } = GYM_DIMS;

  const halfSlabW = slabW / 2; // 11.3
  const halfSlabD = slabD / 2; // 8.3

  // =========================================================================
  // 1. FLOATING LUXURY BEVELED BASALT PLINTH & NON-OVERLAPPING FLOORING
  // =========================================================================

  // Tiered recessed shadow pedestal (y: -0.68 .. -0.46)
  const lowerShadowBase = makeHorizontalBevel(
    slabW - 1.5,
    0.22,
    slabD - 1.5,
    0.24,
    0.025,
    materials.matteBlackMetal
  );
  lowerShadowBase.position.set(0, -0.57, 0);
  plinthGroup.add(lowerShadowBase);

  // Recessed shadow reveal core (y: -0.46 .. -0.35)
  const revealCore = makeHorizontalBevel(
    slabW - 0.58,
    0.11,
    slabD - 0.58,
    0.16,
    0.015,
    materials.obsidianSteel
  );
  revealCore.position.set(0, -0.405, 0);
  plinthGroup.add(revealCore);

  // Continuous inlaid warm champagne-amber glowing perimeter LED strip (y: -0.405)
  const ledEdgeH = 0.064;
  const ledEdgeD = 0.044;
  const ledNorthSouth = createBeveledBox(slabW - 0.3, ledEdgeH, ledEdgeD, 0.008, 0.004);
  const ledEastWest = createBeveledBox(ledEdgeD, ledEdgeH, slabD - 0.3, 0.008, 0.004);
  for (const sz of [-1, 1]) {
    const strip = new THREE.Mesh(ledNorthSouth, materials.ledAmber);
    strip.position.set(0, -0.405, sz * (halfSlabD - 0.16));
    plinthGroup.add(strip);
  }
  for (const sx of [-1, 1]) {
    const strip = new THREE.Mesh(ledEastWest, materials.ledAmber);
    strip.position.set(sx * (halfSlabW - 0.16), -0.405, 0);
    plinthGroup.add(strip);
  }

  // Subtle champagne-brass reflection lip directly above the amber LED groove
  const brassPlinthLip = makeHorizontalBevel(
    slabW - 0.22,
    0.018,
    slabD - 0.22,
    0.14,
    0.005,
    materials.champagneBrass
  );
  brassPlinthLip.position.set(0, -0.35, 0);
  plinthGroup.add(brassPlinthLip);

  // Upper beveled dark basalt architectural plinth body (y: -0.345 .. -0.022)
  const upperBasaltSlab = makeHorizontalBevel(
    slabW,
    0.323,
    slabD,
    0.14,
    0.028,
    materials.honedBasalt
  );
  upperBasaltSlab.position.set(0, -0.184, 0);
  plinthGroup.add(upperBasaltSlab);

  // Visible architectural outer-rim champagne-amber hairline inlay around plinth fascia (pops in 3/4 diorama view!)
  const rimLedNS = createBeveledBox(slabW - 0.16, 0.028, 0.024, 0.004, 0.002);
  const rimLedEW = createBeveledBox(0.024, 0.028, slabD - 0.16, 0.004, 0.002);
  for (const sz of [-1, 1]) {
    const rim = new THREE.Mesh(rimLedNS, materials.ledAmber);
    rim.position.set(0, -0.22, sz * (halfSlabD + 0.004));
    plinthGroup.add(rim);
  }
  for (const sx of [-1, 1]) {
    const rim = new THREE.Mesh(rimLedEW, materials.ledAmber);
    rim.position.set(sx * (halfSlabW + 0.004), -0.22, 0);
    plinthGroup.add(rim);
  }

  // Perimeter obsidian steel coping frame around terrace top lip
  const copingH = 0.026;
  const copingW = 0.048;
  const copingNS = createBeveledBox(slabW - 0.04, copingH, copingW, 0.006, 0.004);
  const copingEW = createBeveledBox(copingW, copingH, slabD - 0.12, 0.006, 0.004);
  for (const sz of [-1, 1]) {
    const c = new THREE.Mesh(copingNS, materials.obsidianSteel);
    c.position.set(0, -0.012, sz * (halfSlabD - copingW / 2));
    c.receiveShadow = true;
    plinthGroup.add(c);
  }
  for (const sx of [-1, 1]) {
    const c = new THREE.Mesh(copingEW, materials.obsidianSteel);
    c.position.set(sx * (halfSlabW - copingW / 2), -0.012, 0);
    c.receiveShadow = true;
    plinthGroup.add(c);
  }

  // --- NON-OVERLAPPING INTERIOR & EXTERIOR FLOORING AT EXACT Y = 0.0 ---
  const floorH = 0.024;
  const splitX = 4.9;
  const splitZ = 1.55;

  // 1) EPDM Speckled Gym Rubber Floor: x[-9.8..+4.9], z[-7.0..+1.55]
  const epdmW = splitX - interiorMinX; // 14.7
  const epdmD = splitZ - interiorMinZ; // 8.55
  const epdmFloor = createWorldUVFloorSlab(
    epdmW,
    epdmD,
    floorH,
    (interiorMinX + splitX) / 2,
    (interiorMinZ + splitZ) / 2,
    12.0,
    10.0,
    materials.epdmRubberFloor
  );
  plinthGroup.add(epdmFloor);

  // 2) Smoked Walnut Plank Floor — South Lounge / Entrance / Cardio: x[-9.8..+9.8], z[+1.55..+5.2]
  const walnutSouthW = interiorMaxX - interiorMinX; // 19.6
  const walnutSouthD = interiorMaxZ - splitZ; // 3.65
  const walnutSouth = createWorldUVFloorSlab(
    walnutSouthW,
    walnutSouthD,
    floorH,
    0,
    (splitZ + interiorMaxZ) / 2,
    10.0,
    10.0,
    materials.walnutFloor
  );
  plinthGroup.add(walnutSouth);

  // 3) Smoked Walnut Plank Floor — East Functional Underlay: x[+4.9..+9.8], z[-7.0..+1.55]
  const walnutEastW = interiorMaxX - splitX; // 4.9
  const walnutEastD = splitZ - interiorMinZ; // 8.55
  const walnutEast = createWorldUVFloorSlab(
    walnutEastW,
    walnutEastD,
    floorH,
    (splitX + interiorMaxX) / 2,
    (interiorMinZ + splitZ) / 2,
    10.0,
    10.0,
    materials.walnutFloor
  );
  plinthGroup.add(walnutEast);

  // 4) Slim Inlaid Champagne Brass Transition Bars separating floor finishes
  const brassBarSouth = new THREE.Mesh(
    createBeveledBox(epdmW + 0.02, 0.005, 0.032, 0.002, 0.0015),
    materials.champagneBrass
  );
  brassBarSouth.position.set((interiorMinX + splitX) / 2, 0.0008, splitZ);
  brassBarSouth.receiveShadow = true;
  plinthGroup.add(brassBarSouth);

  const brassBarEast = new THREE.Mesh(
    createBeveledBox(0.032, 0.005, epdmD + 0.02, 0.002, 0.0015),
    materials.champagneBrass
  );
  brassBarEast.position.set(splitX, 0.0008, (interiorMinZ + splitZ) / 2);
  brassBarEast.receiveShadow = true;
  plinthGroup.add(brassBarEast);

  // Entrance doorway brushed champagne-brass architectural threshold strip
  const doorThreshold = new THREE.Mesh(
    createBeveledBox(LAYOUT.autoDoor.width + 0.06, 0.006, 0.12, 0.004, 0.002),
    materials.champagneBrass
  );
  doorThreshold.position.set(LAYOUT.autoDoor.x, 0.002, LAYOUT.autoDoor.z);
  doorThreshold.receiveShadow = true;
  plinthGroup.add(doorThreshold);

  // 5) Exterior Honed Basalt Stone Terrace — 4 non-overlapping perimeter slabs flush at y = 0
  const southTerraceD = halfSlabD - interiorMaxZ; // 3.1
  plinthGroup.add(
    createWorldUVFloorSlab(
      slabW,
      southTerraceD,
      floorH,
      0,
      interiorMaxZ + southTerraceD / 2,
      16.0,
      12.8,
      materials.honedBasalt
    )
  );

  const northTerraceD = interiorMinZ - -halfSlabD; // 1.3
  plinthGroup.add(
    createWorldUVFloorSlab(
      slabW,
      northTerraceD,
      floorH,
      0,
      -halfSlabD + northTerraceD / 2,
      16.0,
      12.8,
      materials.honedBasalt
    )
  );

  const sideBorderW = interiorMinX - -halfSlabW; // 1.5
  const interiorD = interiorMaxZ - interiorMinZ; // 12.2
  const interiorMidZ = (interiorMinZ + interiorMaxZ) / 2; // -0.9
  plinthGroup.add(
    createWorldUVFloorSlab(
      sideBorderW,
      interiorD,
      floorH,
      -halfSlabW + sideBorderW / 2,
      interiorMidZ,
      16.0,
      12.8,
      materials.honedBasalt
    )
  );
  plinthGroup.add(
    createWorldUVFloorSlab(
      sideBorderW,
      interiorD,
      floorH,
      halfSlabW - sideBorderW / 2,
      interiorMidZ,
      16.0,
      12.8,
      materials.honedBasalt
    )
  );

  // =========================================================================
  // 2. NORTH ARCHITECTURAL WALL (REAL-TIME MIRROR + INSTANCED WALNUT SLATS)
  // =========================================================================

  // Micro-cement structural North wall (inner face z = -7.00, outer face z = -7.24)
  const northWallW = interiorMaxX - interiorMinX + 0.36; // wraps NW corner cleanly
  const northWall = new THREE.Mesh(
    createBeveledBox(northWallW, ceilingY, 0.24, 0.014, 0.008),
    materials.microCement
  );
  northWall.position.set(-0.06, ceilingY / 2, interiorMinZ - 0.12);
  northWall.castShadow = true;
  northWall.receiveShadow = true;
  shellGroup.add(northWall);

  // Rear exterior architectural reveal bands on North wall (looks refined in 360° orbit)
  for (const ry of [1.45, 2.9, 4.26]) {
    const extBand = new THREE.Mesh(
      createBeveledBox(northWallW - 0.04, 0.032, 0.024, 0.004, 0.003),
      materials.obsidianSteel
    );
    extBand.position.set(-0.06, ry, interiorMinZ - 0.246);
    shellGroup.add(extBand);
  }

  // Dark anodized skirting board + hairline champagne-brass reveal along North wall
  const northSkirt = new THREE.Mesh(
    createBeveledBox(interiorMaxX - interiorMinX, 0.14, 0.026, 0.004, 0.003),
    materials.matteBlackMetal
  );
  northSkirt.position.set(0, 0.07, interiorMinZ + 0.013);
  northSkirt.receiveShadow = true;
  shellGroup.add(northSkirt);

  const northSkirtBrass = new THREE.Mesh(
    createBeveledBox(interiorMaxX - interiorMinX, 0.008, 0.028, 0.002, 0.001),
    materials.champagneBrass
  );
  northSkirtBrass.position.set(0, 0.143, interiorMinZ + 0.014);
  shellGroup.add(northSkirtBrass);

  // --- REAL-TIME PLANAR MIRROR WALL (Reflector) ---
  const mirrorW = mirrorMaxX - mirrorMinX; // 12.2
  const mirrorH = mirrorMaxY - mirrorMinY; // 2.94
  const mirrorCX = (mirrorMinX + mirrorMaxX) / 2; // -2.5
  const mirrorCY = (mirrorMinY + mirrorMaxY) / 2; // 1.71

  // Floating mirror backing box proud of the micro-cement wall
  const mirrorHousing = new THREE.Mesh(
    createBeveledBox(mirrorW + 0.05, mirrorH + 0.05, 0.105, 0.01, 0.006),
    materials.obsidianSteel
  );
  mirrorHousing.position.set(mirrorCX, mirrorCY, interiorMinZ + 0.068);
  mirrorHousing.castShadow = true;
  mirrorHousing.receiveShadow = true;
  shellGroup.add(mirrorHousing);

  // Planar Reflector surface at exact z = -6.86 (guarded against nested world Reflectors + distance-throttled!)
  const reflectorGeo = new THREE.PlaneGeometry(mirrorW, mirrorH);
  const mirrorReflector = new Reflector(reflectorGeo, {
    clipBias: 0.003,
    textureWidth: 640,
    textureHeight: 320,
    color: 0xbac3d2
  });
  mirrorReflector.position.set(mirrorCX, mirrorCY, mirrorZ);
  attachReflectorGuard(mirrorReflector, {
    parity: 1,
    extraLayers: [LAYER_INTERIOR_EQUIP],
    anchor: new THREE.Vector3(mirrorCX, mirrorCY, mirrorZ),
    farDist: 22,
    farInterval: 6
  });
  shellGroup.add(mirrorReflector);

  // Recessed warm backlit perimeter cove LED strips behind mirror edge
  const ledCoveZ = interiorMinZ + 0.058;
  const coveTop = new THREE.Mesh(
    createBeveledBox(mirrorW + 0.09, 0.032, 0.028, 0.004, 0.003),
    materials.ledWarm
  );
  coveTop.position.set(mirrorCX, mirrorMaxY + 0.026, ledCoveZ);
  shellGroup.add(coveTop);

  const coveBottom = new THREE.Mesh(
    createBeveledBox(mirrorW + 0.09, 0.032, 0.028, 0.004, 0.003),
    materials.ledWarm
  );
  coveBottom.position.set(mirrorCX, mirrorMinY - 0.026, ledCoveZ);
  shellGroup.add(coveBottom);

  const coveSideGeo = createBeveledBox(0.032, mirrorH + 0.07, 0.028, 0.004, 0.003);
  const coveLeft = new THREE.Mesh(coveSideGeo, materials.ledWarm);
  coveLeft.position.set(mirrorMinX - 0.028, mirrorCY, ledCoveZ);
  shellGroup.add(coveLeft);

  const coveRight = new THREE.Mesh(coveSideGeo, materials.ledWarm);
  coveRight.position.set(mirrorMaxX + 0.028, mirrorCY, ledCoveZ);
  shellGroup.add(coveRight);

  // Slim obsidian-black perimeter mirror frame
  const frameDepth = 0.044;
  const frameFace = 0.038;
  const frameZ = mirrorZ + 0.004;

  const frameTop = new THREE.Mesh(
    createBeveledBox(mirrorW + frameFace * 2, frameFace, frameDepth, 0.005, 0.004),
    materials.mirrorFrame
  );
  frameTop.position.set(mirrorCX, mirrorMaxY + frameFace / 2 - 0.004, frameZ);
  shellGroup.add(frameTop);

  const frameBottom = new THREE.Mesh(
    createBeveledBox(mirrorW + frameFace * 2, frameFace, frameDepth, 0.005, 0.004),
    materials.mirrorFrame
  );
  frameBottom.position.set(mirrorCX, mirrorMinY - frameFace / 2 + 0.004, frameZ);
  shellGroup.add(frameBottom);

  const frameSideGeo = createBeveledBox(frameFace, mirrorH + frameFace * 2, frameDepth, 0.005, 0.004);
  const frameLeft = new THREE.Mesh(frameSideGeo, materials.mirrorFrame);
  frameLeft.position.set(mirrorMinX - frameFace / 2 + 0.004, mirrorCY, frameZ);
  shellGroup.add(frameLeft);

  const frameRight = new THREE.Mesh(frameSideGeo, materials.mirrorFrame);
  frameRight.position.set(mirrorMaxX + frameFace / 2 - 0.004, mirrorCY, frameZ);
  shellGroup.add(frameRight);

  // 4 slim vertical black dividing mullions across the mirror wall + hairline brass inlay
  const mirrorMullionXs = [-6.16, -3.72, -1.28, 1.16];
  const mullionGeo = createBeveledBox(0.026, mirrorH + 0.01, 0.03, 0.003, 0.003);
  const mullionBrassGeo = createBeveledBox(0.005, mirrorH - 0.04, 0.006, 0.001, 0.001);
  for (const mx of mirrorMullionXs) {
    const mullion = new THREE.Mesh(mullionGeo, materials.mirrorFrame);
    mullion.position.set(mx, mirrorCY, mirrorZ + 0.014);
    mullion.castShadow = true;
    shellGroup.add(mullion);

    const brassInlay = new THREE.Mesh(mullionBrassGeo, materials.champagneBrass);
    brassInlay.position.set(mx, mirrorCY, mirrorZ + 0.029);
    shellGroup.add(brassInlay);
  }

  // Left-flank architectural micro-cement feature reveal beside mirror (x: -9.75..-8.70)
  const nwBrassFeature = new THREE.Mesh(
    createBeveledBox(0.018, mirrorH, 0.026, 0.003, 0.002),
    materials.champagneBrass
  );
  nwBrassFeature.position.set(-9.22, mirrorCY, interiorMinZ + 0.015);
  shellGroup.add(nwBrassFeature);

  // --- DENSE INSTANCED SMOKED WALNUT VERTICAL ACOUSTIC SLATS (NORTH WALL) ---
  // Dark acoustic felt backing behind slats
  const upperFelt = new THREE.Mesh(
    createBeveledBox(13.42, 1.06, 0.016, 0.004, 0.002),
    materials.matteBlackMetal
  );
  upperFelt.position.set(-3.05, 3.77, interiorMinZ + 0.012);
  shellGroup.add(upperFelt);

  const eastFelt = new THREE.Mesh(
    createBeveledBox(6.08, 4.16, 0.016, 0.004, 0.002),
    materials.matteBlackMetal
  );
  eastFelt.position.set(6.72, 2.22, interiorMinZ + 0.012);
  shellGroup.add(eastFelt);

  const northSlatEntries: { x: number; y: number; h: number }[] = [];
  const slatPitch = 0.072;
  // Above mirror (x: -9.72 .. +3.62, y: 3.26 .. 4.28)
  for (let sx = -9.72; sx <= 3.63; sx += slatPitch) {
    northSlatEntries.push({ x: sx, y: 3.77, h: 1.02 });
  }
  // East North wall (x: +3.72 .. +9.72, y: 0.16 .. 4.28)
  for (let sx = 3.72; sx <= 9.73; sx += slatPitch) {
    northSlatEntries.push({ x: sx, y: 2.22, h: 4.12 });
  }

  const unitSlatGeo = createBeveledBox(0.034, 1.0, 0.052, 0.004, 0.003);
  const northSlatsMesh = new THREE.InstancedMesh(
    unitSlatGeo,
    materials.smokedWalnut,
    northSlatEntries.length
  );
  const dummy = new THREE.Object3D();
  northSlatEntries.forEach((s, i) => {
    dummy.position.set(s.x, s.y, interiorMinZ + 0.044);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, s.h, 1);
    dummy.updateMatrix();
    northSlatsMesh.setMatrixAt(i, dummy.matrix);
  });
  northSlatsMesh.instanceMatrix.needsUpdate = true;
  northSlatsMesh.castShadow = true;
  northSlatsMesh.receiveShadow = true;
  shellGroup.add(northSlatsMesh);

  // Warm top & bottom linear LED cove wash strips along North slatted wall (cleanly separated from valence to prevent Z-fighting)
  const northTopLed = new THREE.Mesh(
    createBeveledBox(19.44, 0.036, 0.032, 0.004, 0.002),
    materials.ledWarm
  );
  northTopLed.position.set(0, 4.285, interiorMinZ + 0.09);
  shellGroup.add(northTopLed);

  const northTopValence = new THREE.Mesh(
    createBeveledBox(19.56, 0.04, 0.068, 0.004, 0.003),
    materials.obsidianSteel
  );
  northTopValence.position.set(0, 4.33, interiorMinZ + 0.04);
  shellGroup.add(northTopValence);

  const northEastBottomLed = new THREE.Mesh(
    createBeveledBox(6.02, 0.022, 0.028, 0.004, 0.002),
    materials.ledWarm
  );
  northEastBottomLed.position.set(6.72, 0.162, interiorMinZ + 0.055);
  shellGroup.add(northEastBottomLed);

  const northUpperBottomLed = new THREE.Mesh(
    createBeveledBox(13.38, 0.018, 0.026, 0.003, 0.002),
    materials.ledWarm
  );
  northUpperBottomLed.position.set(-3.04, 3.255, interiorMinZ + 0.055);
  shellGroup.add(northUpperBottomLed);

  // Crisp backlit architectural signage above the mirror: AURA // STRENGTH STUDIO
  const northSign = createIlluminatedSignPlaque(
    3.52,
    0.54,
    0.052,
    'AURA // STRENGTH STUDIO',
    'PERFORMANCE · PRECISION · FORM',
    materials,
    { texW: 1024, texH: 168, emissiveIntensity: 0.76, halo: true }
  );
  northSign.position.set(mirrorCX, 3.77, interiorMinZ + 0.115);
  shellGroup.add(northSign);

  // =========================================================================
  // 3. WEST ARCHITECTURAL WALL (MICRO-CEMENT + WALNUT PANELS + LED GRAZING)
  // =========================================================================

  const westWallD = interiorMaxZ - interiorMinZ + 0.08;
  const westWall = new THREE.Mesh(
    createBeveledBox(0.24, ceilingY, westWallD, 0.014, 0.008),
    materials.microCement
  );
  westWall.position.set(interiorMinX - 0.12, ceilingY / 2, interiorMidZ + 0.04);
  westWall.castShadow = true;
  westWall.receiveShadow = true;
  shellGroup.add(westWall);

  // Exterior west shadow reveal trims
  for (const ry of [1.45, 2.9, 4.26]) {
    const band = new THREE.Mesh(
      createBeveledBox(0.024, 0.032, westWallD - 0.04, 0.004, 0.003),
      materials.obsidianSteel
    );
    band.position.set(interiorMinX - 0.246, ry, interiorMidZ + 0.04);
    shellGroup.add(band);
  }

  // Dark anodized skirting board along West wall
  const westSkirt = new THREE.Mesh(
    createBeveledBox(0.026, 0.14, interiorD, 0.004, 0.003),
    materials.matteBlackMetal
  );
  westSkirt.position.set(interiorMinX + 0.013, 0.07, interiorMidZ);
  shellGroup.add(westSkirt);

  // Vertical Walnut Slat Accent Panels on West Wall (InstancedMesh)
  const westSlatZones: { zMin: number; zMax: number; yMin: number; yMax: number }[] = [
    { zMin: -6.58, zMax: -3.12, yMin: 0.16, yMax: 4.28 }, // Free Weights feature
    { zMin: -2.96, zMax: -1.84, yMin: 0.16, yMax: 4.28 }, // InBody architectural backdrop
    { zMin: -1.68, zMax: 4.84, yMin: 2.52, yMax: 4.28 } // Continuous upper louver header above built-in cooler, water & lockers
  ];

  const westSlatEntries: { z: number; y: number; h: number }[] = [];
  for (const zone of westSlatZones) {
    const zd = zone.zMax - zone.zMin;
    const yh = zone.yMax - zone.yMin;
    const felt = new THREE.Mesh(
      createBeveledBox(0.016, yh + 0.04, zd + 0.06, 0.004, 0.002),
      materials.matteBlackMetal
    );
    felt.position.set(interiorMinX + 0.012, (zone.yMin + zone.yMax) / 2, (zone.zMin + zone.zMax) / 2);
    shellGroup.add(felt);

    for (let sz = zone.zMin; sz <= zone.zMax + 0.005; sz += slatPitch) {
      westSlatEntries.push({ z: sz, y: (zone.yMin + zone.yMax) / 2, h: yh });
    }
  }

  const westSlatGeo = createBeveledBox(0.048, 1.0, 0.034, 0.004, 0.003);
  const westSlatsMesh = new THREE.InstancedMesh(
    westSlatGeo,
    materials.smokedWalnut,
    westSlatEntries.length
  );
  westSlatEntries.forEach((s, i) => {
    dummy.position.set(interiorMinX + 0.042, s.y, s.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, s.h, 1);
    dummy.updateMatrix();
    westSlatsMesh.setMatrixAt(i, dummy.matrix);
  });
  westSlatsMesh.instanceMatrix.needsUpdate = true;
  westSlatsMesh.castShadow = true;
  westSlatsMesh.receiveShadow = true;
  shellGroup.add(westSlatsMesh);

  // Horizontal obsidian shelf & warm under-glow strip beneath upper West slat header (crowns cooler + water + lockers)
  const westHeaderTrim = new THREE.Mesh(
    createBeveledBox(0.08, 0.042, 6.62, 0.006, 0.004),
    materials.obsidianSteel
  );
  westHeaderTrim.position.set(interiorMinX + 0.042, 2.5, 1.58);
  shellGroup.add(westHeaderTrim);

  const westHeaderLed = new THREE.Mesh(
    createBeveledBox(0.028, 0.018, 6.54, 0.003, 0.002),
    materials.ledWarm
  );
  westHeaderLed.position.set(interiorMinX + 0.056, 2.474, 1.58);
  shellGroup.add(westHeaderLed);

  // Recessed vertical warm architectural LED grazing strips along West wall framing every built-in bay
  const westGrazeZs = [-6.66, -3.04, -1.74, -0.48, 0.98, 4.88];
  const grazeChannelGeo = createBeveledBox(0.036, 4.16, 0.044, 0.004, 0.003);
  const grazeStripGeo = createBeveledBox(0.018, 4.12, 0.02, 0.003, 0.002);
  for (const gz of westGrazeZs) {
    const channel = new THREE.Mesh(grazeChannelGeo, materials.obsidianSteel);
    channel.position.set(interiorMinX + 0.018, 2.22, gz);
    shellGroup.add(channel);

    const strip = new THREE.Mesh(grazeStripGeo, materials.ledWarm);
    strip.position.set(interiorMinX + 0.032, 2.22, gz);
    shellGroup.add(strip);
  }

  // West wall top cove wash
  const westTopLed = new THREE.Mesh(
    createBeveledBox(0.034, 0.034, interiorD - 0.24, 0.004, 0.002),
    materials.ledWarm
  );
  westTopLed.position.set(interiorMinX + 0.082, 4.285, interiorMidZ);
  shellGroup.add(westTopLed);

  // FREE WEIGHTS architectural sign near North-West (clear of all studio speakers)
  const freeWeightsSign = createIlluminatedSignPlaque(
    2.28,
    0.44,
    0.048,
    'FREE WEIGHTS',
    'OLYMPIC · STRENGTH · POWER',
    materials,
    { texW: 768, texH: 152, emissiveIntensity: 0.72, halo: true }
  );
  freeWeightsSign.rotation.y = Math.PI / 2;
  freeWeightsSign.position.set(interiorMinX + 0.1, 3.28, -4.85);
  shellGroup.add(freeWeightsSign);

  // =========================================================================
  // 4. SOUTH (z = +5.2) & EAST (x = +9.8) FLOOR-TO-CEILING GLASS CURTAIN WALLS
  // =========================================================================

  const transomY = 3.22;
  const doorLeftX = -7.8;
  const doorRightX = -5.2;
  const doorClearH = 2.88;

  // Sculpted structural corner columns (SW, SE, NE) with champagne-brass accent groove
  const cornerCols: [number, number][] = [
    [interiorMinX, interiorMaxZ],
    [interiorMaxX, interiorMaxZ],
    [interiorMaxX, interiorMinZ]
  ];
  const cornerPostGeo = createBeveledBox(0.16, ceilingY, 0.16, 0.018, 0.008);
  const cornerBrassGeo = createBeveledBox(0.168, ceilingY - 0.16, 0.016, 0.002, 0.002);
  for (const [cx, cz] of cornerCols) {
    const col = new THREE.Mesh(cornerPostGeo, materials.obsidianSteel);
    col.position.set(cx, ceilingY / 2, cz);
    col.castShadow = true;
    col.receiveShadow = true;
    shellGroup.add(col);

    const accent = new THREE.Mesh(cornerBrassGeo, materials.champagneBrass);
    accent.position.set(cx, ceilingY / 2, cz);
    shellGroup.add(accent);
  }

  // Perimeter top cap beams at y = 4.35 (centered at y = 4.285 so top flush with 4.36)
  const southTopBeam = new THREE.Mesh(
    createBeveledBox(interiorMaxX - interiorMinX + 0.24, 0.15, 0.19, 0.012, 0.008),
    materials.obsidianSteel
  );
  southTopBeam.position.set(0, ceilingY - 0.065, interiorMaxZ);
  southTopBeam.castShadow = true;
  shellGroup.add(southTopBeam);

  const eastTopBeam = new THREE.Mesh(
    createBeveledBox(0.19, 0.15, interiorD + 0.24, 0.012, 0.008),
    materials.obsidianSteel
  );
  eastTopBeam.position.set(interiorMaxX, ceilingY - 0.065, interiorMidZ);
  eastTopBeam.castShadow = true;
  shellGroup.add(eastTopBeam);

  // Horizontal transom beams at exact y = 3.22
  const southTransom = new THREE.Mesh(
    createBeveledBox(interiorMaxX - interiorMinX, 0.074, 0.125, 0.008, 0.005),
    materials.obsidianSteel
  );
  southTransom.position.set(0, transomY, interiorMaxZ);
  southTransom.castShadow = true;
  shellGroup.add(southTransom);

  const eastTransom = new THREE.Mesh(
    createBeveledBox(0.125, 0.074, interiorD, 0.008, 0.005),
    materials.obsidianSteel
  );
  eastTransom.position.set(interiorMaxX, transomY, interiorMidZ);
  eastTransom.castShadow = true;
  shellGroup.add(eastTransom);

  // Base sill shoe channels (interrupted cleanly across South doorway [-7.8, -5.2])
  const sillH = 0.062;
  const southSillWestW = doorLeftX - interiorMinX; // 2.0
  const southSillWest = new THREE.Mesh(
    createBeveledBox(southSillWestW, sillH, 0.11, 0.006, 0.004),
    materials.obsidianSteel
  );
  southSillWest.position.set((interiorMinX + doorLeftX) / 2, sillH / 2, interiorMaxZ);
  shellGroup.add(southSillWest);

  const southSillEastW = interiorMaxX - doorRightX; // 15.0
  const southSillEast = new THREE.Mesh(
    createBeveledBox(southSillEastW, sillH, 0.11, 0.006, 0.004),
    materials.obsidianSteel
  );
  southSillEast.position.set((doorRightX + interiorMaxX) / 2, sillH / 2, interiorMaxZ);
  shellGroup.add(southSillEast);

  const eastSill = new THREE.Mesh(
    createBeveledBox(0.11, sillH, interiorD, 0.006, 0.004),
    materials.obsidianSteel
  );
  eastSill.position.set(interiorMaxX, sillH / 2, interiorMidZ);
  shellGroup.add(eastSill);

  // South Curtain Wall vertical mullions (door jambs strictly outside [-7.8, -5.2])
  const southMullionXs = [-7.835, -5.165, -2.6, 0.0, 2.6, 5.2, 7.5];
  const vMullionSouthGeo = createBeveledBox(0.068, ceilingY - 0.12, 0.145, 0.008, 0.005);
  const vMullionSouthBrassGeo = createBeveledBox(0.014, ceilingY - 0.16, 0.012, 0.002, 0.002);
  const spiderHubGeo = createBeveledBox(0.044, 0.044, 0.036, 0.006, 0.004);
  const spiderArmGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.14, 8);
  const spiderBoltGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.026, 12);
  spiderBoltGeo.rotateX(Math.PI / 2);

  const addCurtainSpiderNode = (nx: number, ny: number, nz: number, faceEast: boolean) => {
    const hub = new THREE.Mesh(spiderHubGeo, materials.brushedTitanium);
    hub.position.set(nx, ny, nz);
    shellGroup.add(hub);

    for (const s1 of [-1, 1]) {
      for (const s2 of [-1, 1]) {
        const arm = new THREE.Mesh(spiderArmGeo, materials.brushedTitanium);
        if (!faceEast) {
          arm.position.set(nx + s1 * 0.046, ny + s2 * 0.046, nz);
          arm.rotation.z = -s1 * s2 * (Math.PI / 4);
          const bolt = new THREE.Mesh(spiderBoltGeo, materials.chromePolished);
          bolt.position.set(nx + s1 * 0.088, ny + s2 * 0.088, nz);
          shellGroup.add(bolt);
        } else {
          arm.position.set(nx, ny + s2 * 0.046, nz + s1 * 0.046);
          arm.rotation.x = s1 * s2 * (Math.PI / 4);
          const bolt = new THREE.Mesh(spiderBoltGeo, materials.chromePolished);
          bolt.rotation.y = Math.PI / 2;
          bolt.position.set(nx, ny + s2 * 0.088, nz + s1 * 0.088);
          shellGroup.add(bolt);
        }
        shellGroup.add(arm);
      }
    }
  };

  for (const mx of southMullionXs) {
    const m = new THREE.Mesh(vMullionSouthGeo, materials.obsidianSteel);
    m.position.set(mx, (ceilingY - 0.12) / 2, interiorMaxZ);
    m.castShadow = true;
    m.receiveShadow = true;
    shellGroup.add(m);

    // Hairline champagne-brass exterior architectural nose cap
    const brassCap = new THREE.Mesh(vMullionSouthBrassGeo, materials.champagneBrass);
    brassCap.position.set(mx, (ceilingY - 0.12) / 2, interiorMaxZ + 0.075);
    shellGroup.add(brassCap);

    // CNC point-fixed stainless spider fittings at transom & mid-span
    addCurtainSpiderNode(mx, transomY, interiorMaxZ + 0.022, false);
    if (mx < doorLeftX - 0.02 || mx > doorRightX + 0.02) {
      addCurtainSpiderNode(mx, 1.62, interiorMaxZ + 0.022, false);
    }
  }

  // Doorway header housing beam at y: 2.88 .. 3.04 (leaves exact clear opening y ∈ [0, 2.88])
  const doorHeader = new THREE.Mesh(
    createBeveledBox(doorRightX - doorLeftX + 0.08, 0.16, 0.145, 0.008, 0.005),
    materials.obsidianSteel
  );
  doorHeader.position.set(LAYOUT.autoDoor.x, doorClearH + 0.08, interiorMaxZ);
  doorHeader.castShadow = true;
  shellGroup.add(doorHeader);

  // South Curtain Glass Panes bay-by-bay (skipping doorway opening x ∈ [-7.8, -5.2], y ∈ [0, 2.88])
  const southBays: [number, number, boolean][] = [
    [interiorMinX + 0.08, -7.869, false],
    [-7.8, -5.2, true], // Doorway bay: upper clerestory glass ONLY
    [-5.131, -2.634, false],
    [-2.566, -0.034, false],
    [0.034, 2.566, false],
    [2.634, 5.166, false],
    [5.234, 7.466, false],
    [7.534, interiorMaxX - 0.08, false]
  ];

  const glassThick = 0.014;
  const upperGlassMinY = transomY + 0.037;
  const upperGlassMaxY = ceilingY - 0.14;
  const upperGlassH = upperGlassMaxY - upperGlassMinY;
  const upperGlassCY = (upperGlassMinY + upperGlassMaxY) / 2;

  for (const [x0, x1, isDoorBay] of southBays) {
    const bw = x1 - x0;
    const bcx = (x0 + x1) / 2;

    if (!isDoorBay) {
      const lowerH = transomY - 0.037 - sillH;
      const lowerPane = new THREE.Mesh(
        new THREE.BoxGeometry(bw, lowerH, glassThick),
        materials.curtainGlass
      );
      lowerPane.position.set(bcx, sillH + lowerH / 2, interiorMaxZ);
      shellGroup.add(lowerPane);
    } else {
      // Narrow transom strip between doorway header (3.04) and transom beam (3.183)
      const midH = transomY - 0.037 - (doorClearH + 0.16);
      if (midH > 0.02) {
        const midPane = new THREE.Mesh(
          new THREE.BoxGeometry(bw, midH, glassThick),
          materials.curtainGlass
        );
        midPane.position.set(bcx, doorClearH + 0.16 + midH / 2, interiorMaxZ);
        shellGroup.add(midPane);
      }
    }

    const upperPane = new THREE.Mesh(
      new THREE.BoxGeometry(bw, upperGlassH, glassThick),
      materials.curtainGlass
    );
    upperPane.position.set(bcx, upperGlassCY, interiorMaxZ);
    shellGroup.add(upperPane);
  }

  // East Curtain Wall vertical mullions & glass panes
  const eastMullionZs = [-4.56, -2.12, 0.32, 2.76];
  const vMullionEastGeo = createBeveledBox(0.145, ceilingY - 0.12, 0.068, 0.008, 0.005);
  const vMullionEastBrassGeo = createBeveledBox(0.012, ceilingY - 0.16, 0.014, 0.002, 0.002);
  for (const mz of eastMullionZs) {
    const m = new THREE.Mesh(vMullionEastGeo, materials.obsidianSteel);
    m.position.set(interiorMaxX, (ceilingY - 0.12) / 2, mz);
    m.castShadow = true;
    m.receiveShadow = true;
    shellGroup.add(m);

    const brassCap = new THREE.Mesh(vMullionEastBrassGeo, materials.champagneBrass);
    brassCap.position.set(interiorMaxX + 0.075, (ceilingY - 0.12) / 2, mz);
    shellGroup.add(brassCap);

    addCurtainSpiderNode(interiorMaxX + 0.022, transomY, mz, true);
    addCurtainSpiderNode(interiorMaxX + 0.022, 1.62, mz, true);
  }

  // Exterior linear architectural slot-drain & warm floor-grazing channels outside South & East glass sills
  const southDrainEastW = interiorMaxX - doorRightX - 0.2;
  const southDrainChannel = new THREE.Mesh(
    createBeveledBox(southDrainEastW, 0.012, 0.095, 0.004, 0.002),
    materials.matteBlackMetal
  );
  southDrainChannel.position.set((doorRightX + interiorMaxX) / 2, 0.005, interiorMaxZ + 0.13);
  shellGroup.add(southDrainChannel);

  const southDrainGrateRailGeo = createBeveledBox(southDrainEastW - 0.06, 0.006, 0.014, 0.002, 0.001);
  for (const dzOff of [-0.024, 0.0, 0.024]) {
    const rail = new THREE.Mesh(southDrainGrateRailGeo, materials.brushedTitanium);
    rail.position.set((doorRightX + interiorMaxX) / 2, 0.011, interiorMaxZ + 0.13 + dzOff);
    shellGroup.add(rail);
  }

  const eastDrainChannel = new THREE.Mesh(
    createBeveledBox(0.095, 0.012, interiorD - 0.3, 0.004, 0.002),
    materials.matteBlackMetal
  );
  eastDrainChannel.position.set(interiorMaxX + 0.13, 0.005, interiorMidZ);
  shellGroup.add(eastDrainChannel);

  const eastDrainGrateRailGeo = createBeveledBox(0.014, 0.006, interiorD - 0.36, 0.002, 0.001);
  for (const dxOff of [-0.024, 0.0, 0.024]) {
    const rail = new THREE.Mesh(eastDrainGrateRailGeo, materials.brushedTitanium);
    rail.position.set(interiorMaxX + 0.13 + dxOff, 0.011, interiorMidZ);
    shellGroup.add(rail);
  }

  const eastBays: [number, number][] = [
    [interiorMinZ + 0.08, -4.594],
    [-4.526, -2.154],
    [-2.086, 0.286],
    [0.354, 2.726],
    [2.794, interiorMaxZ - 0.08]
  ];
  const eastLowerH = transomY - 0.037 - sillH;
  for (const [z0, z1] of eastBays) {
    const bd = z1 - z0;
    const bcz = (z0 + z1) / 2;

    const lowerPane = new THREE.Mesh(
      new THREE.BoxGeometry(glassThick, eastLowerH, bd),
      materials.curtainGlass
    );
    lowerPane.position.set(interiorMaxX, sillH + eastLowerH / 2, bcz);
    shellGroup.add(lowerPane);

    const upperPane = new THREE.Mesh(
      new THREE.BoxGeometry(glassThick, upperGlassH, bd),
      materials.curtainGlass
    );
    upperPane.position.set(interiorMaxX, upperGlassCY, bcz);
    shellGroup.add(upperPane);
  }

  // =========================================================================
  // 5. SLEEK CANTILEVERED MATTE-BLACK STEEL ENTRANCE CANOPY
  //    (x: -8.4..-4.6, z: 5.2..6.5, y: 3.18)
  // =========================================================================
  const canopyGroup = new THREE.Group();
  const canopyW = 3.8;
  const canopyD = 1.3;
  const canopyCX = -6.5;
  const canopyCZ = 5.85;
  const canopyY = 3.18;

  const canopyBody = makeHorizontalBevel(
    canopyW,
    0.145,
    canopyD,
    0.03,
    0.012,
    materials.matteBlackMetal
  );
  canopyBody.position.set(canopyCX, canopyY, canopyCZ);
  canopyGroup.add(canopyBody);

  // Perimeter champagne-brass hairline fascia trim
  const canopyBrassTrim = makeHorizontalBevel(
    canopyW + 0.016,
    0.014,
    canopyD + 0.016,
    0.03,
    0.004,
    materials.champagneBrass
  );
  canopyBrassTrim.position.set(canopyCX, canopyY - 0.056, canopyCZ);
  canopyGroup.add(canopyBrassTrim);

  // Warm smoked-walnut acoustic soffit panel underneath canopy
  const canopySoffit = makeHorizontalBevel(
    canopyW - 0.22,
    0.022,
    canopyD - 0.2,
    0.018,
    0.005,
    materials.smokedWalnut
  );
  canopySoffit.position.set(canopyCX, canopyY - 0.072, canopyCZ);
  canopyGroup.add(canopySoffit);

  // Twin recessed warm glowing soffit LED linear strips
  const soffitLedGeo = createBeveledBox(canopyW - 0.36, 0.016, 0.042, 0.004, 0.002);
  for (const lz of [5.46, 6.22]) {
    const strip = new THREE.Mesh(soffitLedGeo, materials.ledWarm);
    strip.position.set(canopyCX, canopyY - 0.082, lz);
    canopyGroup.add(strip);
  }

  // 3 recessed circular entry downlights in soffit
  const downlightBezelGeo = new THREE.CylinderGeometry(0.052, 0.056, 0.016, 18);
  const downlightLensGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.01, 16);
  for (const dx of [-7.65, -6.5, -5.35]) {
    const bezel = new THREE.Mesh(downlightBezelGeo, materials.obsidianSteel);
    bezel.position.set(dx, canopyY - 0.082, canopyCZ);
    canopyGroup.add(bezel);
    const lens = new THREE.Mesh(downlightLensGeo, materials.ledWarm);
    lens.position.set(dx, canopyY - 0.086, canopyCZ);
    canopyGroup.add(lens);
  }

  // Twin architectural tension tie-rods anchoring canopy to upper facade mullions
  for (const rx of [-7.835, -5.165]) {
    const rod = createTubeStrut(
      [
        [rx, canopyY + 0.06, 6.32],
        [rx, canopyY + 0.54, 5.78],
        [rx, ceilingY - 0.22, interiorMaxZ + 0.06]
      ],
      0.013,
      materials.brushedTitanium,
      12,
      8
    );
    canopyGroup.add(rod);

    // Sculpted clevis mounting lugs
    const lugLower = new THREE.Mesh(
      createBeveledBox(0.05, 0.045, 0.07, 0.006, 0.004),
      materials.obsidianSteel
    );
    lugLower.position.set(rx, canopyY + 0.075, 6.32);
    canopyGroup.add(lugLower);

    const lugUpper = new THREE.Mesh(
      createBeveledBox(0.05, 0.065, 0.07, 0.006, 0.004),
      materials.obsidianSteel
    );
    lugUpper.position.set(rx, ceilingY - 0.22, interiorMaxZ + 0.06);
    canopyGroup.add(lugUpper);
  }

  // Crisp glowing fascia lettering ("AURA CLUB") on front of canopy
  const canopySign = createIlluminatedSignPlaque(
    2.1,
    0.125,
    0.028,
    'A U R A   C L U B',
    '',
    materials,
    { texW: 1024, texH: 128, emissiveIntensity: 0.9 }
  );
  canopySign.position.set(canopyCX, canopyY + 0.005, 6.512);
  canopyGroup.add(canopySign);

  shellGroup.add(canopyGroup);

  // =========================================================================
  // 6. EXTERIOR DUSK TERRACE DETAILS (MONOLITH SIGN, BOLLARDS, PLANTERS, MAT)
  // =========================================================================

  // 1) Iconic Illuminated Dark-Obsidian Freestanding Monolith Sign at LAYOUT.exteriorSign
  const monolithGroup = new THREE.Group();
  monolithGroup.position.set(LAYOUT.exteriorSign.x, 0, LAYOUT.exteriorSign.z);
  monolithGroup.rotation.y = LAYOUT.exteriorSign.rotY;

  const monoFoot = makeHorizontalBevel(1.26, 0.1, 0.2, 0.025, 0.008, materials.champagneBrass);
  monoFoot.position.y = 0.05;
  monolithGroup.add(monoFoot);

  const monoBody = new THREE.Mesh(
    createBeveledBox(1.56, 2.06, 0.24, 0.036, 0.014),
    materials.obsidianSteel
  );
  monoBody.position.y = 1.13;
  monoBody.castShadow = true;
  monoBody.receiveShadow = true;
  monolithGroup.add(monoBody);

  // Continuous warm perimeter edge LED inlaid around monolith sides & top
  const monoLedSideGeo = createBeveledBox(0.022, 2.02, 0.03, 0.004, 0.003);
  for (const sx of [-1, 1]) {
    const edgeLed = new THREE.Mesh(monoLedSideGeo, materials.ledAmber);
    edgeLed.position.set(sx * 0.785, 1.13, 0);
    monolithGroup.add(edgeLed);
  }
  const monoLedTop = new THREE.Mesh(
    createBeveledBox(1.56, 0.022, 0.03, 0.004, 0.003),
    materials.ledAmber
  );
  monoLedTop.position.set(0, 2.166, 0);
  monolithGroup.add(monoLedTop);

  // Front & back illuminated glass sign panels
  const monoTex = materials.createSignTexture('AURA CLUB', '24H FITNESS ATELIER', {
    w: 768,
    h: 384,
    bg: '#0c0e14',
    fg: '#fcf6ea',
    accent: '#e2bc80'
  });
  const monoFaceMat = new THREE.MeshStandardMaterial({
    map: monoTex,
    emissiveMap: monoTex,
    emissive: new THREE.Color('#ffeed2'),
    emissiveIntensity: 0.78,
    roughness: 0.14,
    metalness: 0.18
  });
  const monoPanelGeo = new THREE.PlaneGeometry(1.36, 0.74);
  for (const sz of [1, -1]) {
    const p = new THREE.Mesh(monoPanelGeo, monoFaceMat);
    p.position.set(0, 1.56, sz * 0.123);
    if (sz < 0) p.rotation.y = Math.PI;
    monolithGroup.add(p);

    const brassRule = new THREE.Mesh(
      createBeveledBox(1.24, 0.014, 0.012, 0.002, 0.002),
      materials.champagneBrass
    );
    brassRule.position.set(0, 1.06, sz * 0.122);
    monolithGroup.add(brassRule);
  }

  // Subtle lower directional wayfinding plate on front face
  const wayfindingTex = materials.createSignTexture('←  MAIN ENTRANCE', 'MEMBERS · GUEST CHECK-IN', {
    w: 512,
    h: 160,
    bg: '#11131b',
    fg: '#e6c58f',
    accent: '#8f96a6'
  });
  const wayfindingFace = new THREE.Mesh(
    new THREE.PlaneGeometry(1.22, 0.34),
    new THREE.MeshStandardMaterial({
      map: wayfindingTex,
      emissiveMap: wayfindingTex,
      emissive: new THREE.Color('#ffe5be'),
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.1
    })
  );
  wayfindingFace.position.set(0, 0.72, 0.123);
  monolithGroup.add(wayfindingFace);

  shellGroup.add(monolithGroup);

  ctx.registerCollider({
    minX: LAYOUT.exteriorSign.x - 0.84,
    maxX: LAYOUT.exteriorSign.x + 0.84,
    minZ: LAYOUT.exteriorSign.z - 0.2,
    maxZ: LAYOUT.exteriorSign.z + 0.2
  });

  // 2) Low Architectural Warm Bollard Pathway Lights along South & East terrace edges
  const bollardCoords: [number, number][] = [
    // South terrace edge (cleanly framing entrance walkway [-8.4..-4.6])
    [-8.5, 7.88],
    [-4.45, 7.88],
    [-0.35, 7.88],
    [3.25, 7.88],
    [6.85, 7.88],
    // East terrace edge
    [10.72, 4.15],
    [10.72, 1.05],
    [10.72, -2.05],
    [10.72, -6.25]
  ];
  for (const [bx, bz] of bollardCoords) {
    const bollard = createArchitecturalBollard(materials);
    bollard.position.set(bx, 0, bz);
    shellGroup.add(bollard);
  }

  // 3) Dark Concrete Planter Boxes with Stylized Olive Trees & Shrubs
  const planterSpecs: { x: number; z: number; w: number; d: number; h: number; seed: number }[] = [
    { x: -9.9, z: 6.9, w: 1.38, d: 1.38, h: 0.56, seed: 1101 },
    { x: 10.2, z: 6.8, w: 1.38, d: 1.38, h: 0.56, seed: 2207 },
    { x: 10.3, z: -4.5, w: 1.08, d: 1.48, h: 0.54, seed: 3313 }
  ];
  for (const spec of planterSpecs) {
    const planter = createArchitecturalPlanter(spec.w, spec.d, spec.h, spec.seed, materials);
    planter.position.set(spec.x, 0, spec.z);
    shellGroup.add(planter);

    ctx.registerCollider({
      minX: spec.x - spec.w / 2,
      maxX: spec.x + spec.w / 2,
      minZ: spec.z - spec.d / 2,
      maxZ: spec.z + spec.d / 2
    });
  }

  // 4) Branded Welcome Mat outside South entrance doorway (x = -6.5, z = 5.68)
  const matGroup = new THREE.Group();
  matGroup.position.set(-6.5, 0, 5.68);

  const matBrassFrame = makeHorizontalBevel(2.24, 0.015, 0.96, 0.028, 0.004, materials.champagneBrass);
  matBrassFrame.position.y = 0.0075;
  matGroup.add(matBrassFrame);

  const matTex = createWelcomeMatTexture();
  const matInsertMat = new THREE.MeshStandardMaterial({
    map: matTex,
    roughness: 0.9,
    metalness: 0.04
  });
  const matInsert = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.012, 0.86), matInsertMat);
  matInsert.position.y = 0.012;
  matInsert.receiveShadow = true;
  matGroup.add(matInsert);

  shellGroup.add(matGroup);

  // =========================================================================
  // 7. SMART TOGGLEABLE ARCHITECTURAL CEILING (ceilingGroup)
  // =========================================================================

  // Main dark matte acoustic ceiling slab at y = 4.35 .. 4.53
  const ceilW = interiorMaxX - interiorMinX + 0.36; // 19.96
  const ceilD = interiorD + 0.36; // 12.56
  const ceilCX = -0.06;
  const ceilCZ = interiorMidZ - 0.06;

  const ceilingSlab = makeHorizontalBevel(
    ceilW,
    0.18,
    ceilD,
    0.04,
    0.015,
    materials.matteBlackMetal
  );
  ceilingSlab.position.set(ceilCX, ceilingY + 0.09, ceilCZ);
  ceilingGroup.add(ceilingSlab);

  // Sculpted perimeter roof parapet fascia + brushed champagne-brass architectural coping caps
  const parapetH = 0.16;
  const parapetT = 0.19;
  const parapetNS = createBeveledBox(ceilW, parapetH, parapetT, 0.012, 0.006);
  const parapetEW = createBeveledBox(parapetT, parapetH, ceilD - parapetT * 2, 0.012, 0.006);
  const parapetCapNS = createBeveledBox(ceilW + 0.02, 0.018, parapetT + 0.024, 0.004, 0.003);
  const parapetCapEW = createBeveledBox(parapetT + 0.024, 0.018, ceilD - parapetT * 2, 0.004, 0.003);
  for (const sz of [-1, 1]) {
    const p = new THREE.Mesh(parapetNS, materials.obsidianSteel);
    p.position.set(ceilCX, ceilingY + 0.23, ceilCZ + sz * (ceilD / 2 - parapetT / 2));
    ceilingGroup.add(p);

    const cap = new THREE.Mesh(parapetCapNS, materials.champagneBrass);
    cap.position.set(ceilCX, ceilingY + 0.315, ceilCZ + sz * (ceilD / 2 - parapetT / 2));
    ceilingGroup.add(cap);
  }
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(parapetEW, materials.obsidianSteel);
    p.position.set(ceilCX + sx * (ceilW / 2 - parapetT / 2), ceilingY + 0.23, ceilCZ);
    ceilingGroup.add(p);

    const cap = new THREE.Mesh(parapetCapEW, materials.champagneBrass);
    cap.position.set(ceilCX + sx * (ceilW / 2 - parapetT / 2), ceilingY + 0.315, ceilCZ);
    ceilingGroup.add(cap);
  }

  // 3 Architectural Rooftop Glass Skylight Monitors + NW Louvered Mechanical Enclosure (visible when roof closed)
  const skyRoofY = ceilingY + 0.18;
  const skyMonitorW = 3.8;
  const skyMonitorD = 2.1;
  const skyCurbGeo = createBeveledBox(skyMonitorW, 0.14, skyMonitorD, 0.02, 0.008);
  const skyGlassGeo = new THREE.BoxGeometry(skyMonitorW - 0.2, 0.022, skyMonitorD - 0.2);
  const skyMullionGeo = createBeveledBox(0.036, 0.045, skyMonitorD - 0.12, 0.004, 0.003);
  const skyGlowStripGeo = createBeveledBox(skyMonitorW - 0.36, 0.014, 0.042, 0.003, 0.002);

  for (const skX of [-5.4, 0.0, 5.4]) {
    const curb = new THREE.Mesh(skyCurbGeo, materials.obsidianSteel);
    curb.position.set(skX, skyRoofY + 0.07, -0.95);
    ceilingGroup.add(curb);

    const glass = new THREE.Mesh(skyGlassGeo, materials.smokedGlass);
    glass.position.set(skX, skyRoofY + 0.142, -0.95);
    ceilingGroup.add(glass);

    for (const mxOff of [-1.2, 0.0, 1.2]) {
      const bar = new THREE.Mesh(skyMullionGeo, materials.obsidianSteel);
      bar.position.set(skX + mxOff, skyRoofY + 0.15, -0.95);
      ceilingGroup.add(bar);
    }

    for (const gzOff of [-0.82, 0.82]) {
      const glow = new THREE.Mesh(skyGlowStripGeo, materials.ledWarm);
      glow.position.set(skX, skyRoofY + 0.115, -0.95 + gzOff);
      ceilingGroup.add(glow);
    }
  }

  // Sleek low-profile NW rooftop acoustic louver mechanical pod
  const roofPodX = -7.3;
  const roofPodZ = -4.85;
  const roofPodCore = new THREE.Mesh(
    createBeveledBox(3.2, 0.38, 1.65, 0.024, 0.01),
    materials.matteBlackMetal
  );
  roofPodCore.position.set(roofPodX, skyRoofY + 0.19, roofPodZ);
  ceilingGroup.add(roofPodCore);

  const roofLouverNSGeo = createBeveledBox(3.26, 0.028, 0.04, 0.003, 0.002);
  for (let ly = 0.07; ly <= 0.33; ly += 0.085) {
    for (const sz of [-1, 1]) {
      const blade = new THREE.Mesh(roofLouverNSGeo, materials.obsidianSteel);
      blade.position.set(roofPodX, skyRoofY + ly, roofPodZ + sz * 0.82);
      ceilingGroup.add(blade);
    }
  }

  // Suspended Smoked Walnut Acoustic Ceiling Baffles (InstancedMesh in 3 architectural bays)
  const baffleBayZs = [-4.1, -1.0, 2.15];
  const baffleLength = 1.92;
  const baffleCoords: { x: number; z: number }[] = [];
  for (const bz of baffleBayZs) {
    for (let bx = -8.4; bx <= 8.45; bx += 0.56) {
      baffleCoords.push({ x: bx, z: bz });
    }
  }
  const baffleGeo = createBeveledBox(0.052, 0.16, baffleLength, 0.006, 0.004);
  const bafflesMesh = new THREE.InstancedMesh(
    baffleGeo,
    materials.smokedWalnut,
    baffleCoords.length
  );
  baffleCoords.forEach((b, i) => {
    dummy.position.set(b.x, ceilingY - 0.095, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bafflesMesh.setMatrixAt(i, dummy.matrix);
  });
  bafflesMesh.instanceMatrix.needsUpdate = true;
  bafflesMesh.castShadow = false;
  bafflesMesh.receiveShadow = true;
  ceilingGroup.add(bafflesMesh);

  // 4 Sleek Recessed 3000K Warm Linear LED Light Troughs (materials.ledWarm)
  const troughZs = [-5.65, -2.55, 0.55, 3.65];
  const troughHousingGeo = createBeveledBox(17.8, 0.045, 0.14, 0.006, 0.004);
  const troughDiffuserGeo = createBeveledBox(17.64, 0.018, 0.072, 0.004, 0.002);
  for (const tz of troughZs) {
    const housing = new THREE.Mesh(troughHousingGeo, materials.obsidianSteel);
    housing.position.set(0, ceilingY - 0.015, tz);
    ceilingGroup.add(housing);

    const diffuser = new THREE.Mesh(troughDiffuserGeo, materials.ledWarm);
    diffuser.position.set(0, ceilingY - 0.036, tz);
    ceilingGroup.add(diffuser);
  }

  // Black Magnetic Track Rails with Articulated Cylindrical Spotlights (in clear channels between baffles)
  const trackZs = [-5.3, -2.2, 0.9];
  const trackRailGeo = createBeveledBox(17.4, 0.036, 0.046, 0.004, 0.003);
  const spotCanGeo = new THREE.CylinderGeometry(0.036, 0.04, 0.125, 16);
  const spotRingGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.014, 16);
  const spotLensGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.008, 14);
  const spotStemGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.055, 10);

  for (const tz of trackZs) {
    const rail = new THREE.Mesh(trackRailGeo, materials.obsidianSteel);
    rail.position.set(0, ceilingY - 0.018, tz);
    ceilingGroup.add(rail);

    const spotXs = [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5];
    for (const sx of spotXs) {
      const spotHead = new THREE.Group();
      spotHead.position.set(sx, ceilingY - 0.04, tz);

      const stem = new THREE.Mesh(spotStemGeo, materials.obsidianSteel);
      stem.position.y = -0.022;
      spotHead.add(stem);

      const swivel = new THREE.Group();
      swivel.position.y = -0.055;
      swivel.rotation.x = tz < 0 ? -0.22 : 0.22;
      swivel.rotation.z = sx < 0 ? 0.12 : -0.12;

      const can = new THREE.Mesh(spotCanGeo, materials.matteBlackMetal);
      can.position.y = -0.04;
      swivel.add(can);

      const brassSnoot = new THREE.Mesh(spotRingGeo, materials.champagneBrass);
      brassSnoot.position.y = -0.102;
      swivel.add(brassSnoot);

      const lens = new THREE.Mesh(spotLensGeo, materials.ledWarm);
      lens.position.y = -0.106;
      swivel.add(lens);

      spotHead.add(swivel);
      ceilingGroup.add(spotHead);
    }
  }

  // Linear Architectural HVAC Slot Diffusers (North, South & East perimeters)
  const hvacLongGeo = createBeveledBox(17.2, 0.026, 0.11, 0.004, 0.002);
  const hvacVaneGeo = createBeveledBox(17.12, 0.012, 0.018, 0.002, 0.001);
  for (const hz of [-6.45, 4.66]) {
    const body = new THREE.Mesh(hvacLongGeo, materials.obsidianSteel);
    body.position.set(0, ceilingY - 0.01, hz);
    ceilingGroup.add(body);

    for (const dv of [-0.024, 0.024]) {
      const vane = new THREE.Mesh(hvacVaneGeo, materials.matteBlackMetal);
      vane.position.set(0, ceilingY - 0.022, hz + dv);
      ceilingGroup.add(vane);
    }
  }

  const hvacEastBody = new THREE.Mesh(
    createBeveledBox(0.11, 0.026, 10.2, 0.004, 0.002),
    materials.obsidianSteel
  );
  hvacEastBody.position.set(9.18, ceilingY - 0.01, interiorMidZ);
  ceilingGroup.add(hvacEastBody);

  // =========================================================================
  // 8. STATIC BATCHING, ADD TO SCENE & REGISTER ASSEMBLY ORDER
  // =========================================================================
  mergeStaticMeshes(plinthGroup);
  mergeStaticMeshes(shellGroup, [mirrorReflector]);
  mergeStaticMeshes(ceilingGroup);

  scene.add(plinthGroup);
  scene.add(shellGroup);
  scene.add(ceilingGroup);

  ctx.registerAssemblyGroup(plinthGroup, 0);
  ctx.registerAssemblyGroup(shellGroup, 1);

  return { ceilingGroup };
}
