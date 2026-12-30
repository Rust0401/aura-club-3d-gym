import * as THREE from 'three';
import { mergeStaticMeshes } from '../core/meshBatcher';
import type { MaterialLibrary } from './materialFactory';

/**
 * Precision CAD-like geometry helpers so no equipment ever resorts to lazy sharp boxes.
 */

/** Creates a centered beveled rounded rectangular block using ExtrudeGeometry */
export function createBeveledBox(
  w: number,
  h: number,
  d: number,
  radius = 0.015,
  bevel = 0.008
): THREE.ExtrudeGeometry {
  const r = Math.min(radius, w * 0.45, h * 0.45);
  const hw = w / 2 - bevel;
  const hh = h / 2 - bevel;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const depth = Math.max(0.004, d - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
    curveSegments: 4
  });
  geo.center();
  return geo;
}

/** Creates an ergonomic contoured upholstered cushion pad (rounded top profile) */
export function createErgonomicPad(
  w: number,
  thickness: number,
  length: number,
  mat: THREE.Material
): THREE.Mesh {
  const geo = createBeveledBox(w, length, thickness, Math.min(w, length) * 0.16, Math.min(thickness * 0.34, 0.022));
  geo.rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Creates a curved tubular frame strut along 3D control points */
export function createTubeStrut(
  points: [number, number, number][],
  radius: number,
  mat: THREE.Material,
  tubularSegments = 24,
  radialSegments = 10
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Creates a precision turned Olympic bumper plate (recessed hub + raised outer rim + face logo) */
export function createOlympicPlate(kg: number, materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  const radius = kg >= 15 ? 0.225 : kg === 10 ? 0.21 : 0.155;
  const width = kg === 25 ? 0.062 : kg === 20 ? 0.052 : kg === 15 ? 0.044 : kg === 10 ? 0.036 : 0.026;
  const { rim, face } = materials.createPlateMaterial(kg);

  // Outer profiled rim via LatheGeometry (aligned around Y, then rotated so axle is X)
  const hw = width / 2;
  const profile = [
    new THREE.Vector2(0.026, -hw * 0.65),
    new THREE.Vector2(0.055, -hw * 0.65),
    new THREE.Vector2(0.075, -hw * 0.72),
    new THREE.Vector2(radius * 0.78, -hw * 0.74),
    new THREE.Vector2(radius * 0.86, -hw),
    new THREE.Vector2(radius * 0.96, -hw),
    new THREE.Vector2(radius, -hw * 0.72),
    new THREE.Vector2(radius, hw * 0.72),
    new THREE.Vector2(radius * 0.96, hw),
    new THREE.Vector2(radius * 0.86, hw),
    new THREE.Vector2(radius * 0.78, hw * 0.74),
    new THREE.Vector2(0.075, hw * 0.72),
    new THREE.Vector2(0.055, hw * 0.65),
    new THREE.Vector2(0.026, hw * 0.65)
  ];
  const lathe = new THREE.LatheGeometry(profile, 20);
  lathe.rotateZ(Math.PI / 2);
  const body = new THREE.Mesh(lathe, rim);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Crisp printed side faces
  const discGeo = new THREE.CircleGeometry(radius * 0.84, 20);
  const leftFace = new THREE.Mesh(discGeo, face);
  leftFace.rotation.y = -Math.PI / 2;
  leftFace.position.x = -hw * 0.75;
  g.add(leftFace);

  const rightFace = new THREE.Mesh(discGeo, face);
  rightFace.rotation.y = Math.PI / 2;
  rightFace.position.x = hw * 0.75;
  g.add(rightFace);

  // Stainless steel center bushing ring
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.036, width * 0.84, 18),
    materials.chromePolished
  );
  collar.rotation.z = Math.PI / 2;
  g.add(collar);

  mergeStaticMeshes(g);
  return g;
}

/** Creates a competition 2.2m Olympic barbell aligned along the X axis */
export function createOlympicBarbell(materials: MaterialLibrary): THREE.Group {
  const bar = new THREE.Group();

  // Center smooth steel shaft
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0145, 0.0145, 1.31, 18),
    materials.chromePolished
  );
  shaft.rotation.z = Math.PI / 2;
  shaft.castShadow = true;
  bar.add(shaft);

  // Dual CNC diamond-knurled grip zones + center knurl
  const knurlGeo = new THREE.CylinderGeometry(0.0152, 0.0152, 0.42, 18);
  for (const sx of [-0.36, 0.36]) {
    const k = new THREE.Mesh(knurlGeo, materials.knurledChrome);
    k.rotation.z = Math.PI / 2;
    k.position.x = sx;
    bar.add(k);
  }
  const centerKnurl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0151, 0.0151, 0.14, 16),
    materials.knurledChrome
  );
  centerKnurl.rotation.z = Math.PI / 2;
  bar.add(centerKnurl);

  // Left & Right Olympic sleeves with flanged collars & champagne brass accent rings
  for (const side of [-1, 1]) {
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.038, 0.034, 20),
      materials.obsidianSteel
    );
    collar.rotation.z = Math.PI / 2;
    collar.position.x = side * 0.672;
    bar.add(collar);

    const brassRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.039, 0.039, 0.008, 20),
      materials.champagneBrass
    );
    brassRing.rotation.z = Math.PI / 2;
    brassRing.position.x = side * 0.66;
    bar.add(brassRing);

    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.415, 20),
      materials.chromePolished
    );
    sleeve.rotation.z = Math.PI / 2;
    sleeve.position.x = side * 0.896;
    sleeve.castShadow = true;
    bar.add(sleeve);

    // End cap
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.023, 0.023, 0.008, 16),
      materials.champagneBrass
    );
    cap.rotation.z = Math.PI / 2;
    cap.position.x = side * 1.106;
    bar.add(cap);
  }

  mergeStaticMeshes(bar);
  return bar;
}

/** Creates a precision cable pulley wheel with groove & axle bolt */
export function createPulleyWheel(radius: number, materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  const wheel = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, 0.024, 20),
    materials.obsidianSteel
  );
  wheel.rotation.x = Math.PI / 2;
  g.add(wheel);

  const groove = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.86, 0.005, 8, 20),
    materials.brushedTitanium
  );
  g.add(groove);

  const bolt = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, 0.032, 12),
    materials.champagneBrass
  );
  bolt.rotation.x = Math.PI / 2;
  g.add(bolt);

  return g;
}

/** Sets castShadow / receiveShadow across a whole hierarchy */
export function enableShadows(obj: THREE.Object3D, cast = true, receive = true): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
