import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function isExcluded(obj: THREE.Object3D, excludeSet: Set<THREE.Object3D>): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (excludeSet.has(cur) || cur.userData?.noBatch === true) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * Merges static THREE.Mesh children under `root` grouped by exact material reference,
 * shadow flags, renderOrder, and layer mask. Reduces thousands of static WebGL draw calls
 * to a handful of batched draw calls with zero visual change and full material-mutation support.
 */
export function mergeStaticMeshes(
  root: THREE.Object3D,
  excludeObjects: Iterable<THREE.Object3D> = []
): { mergedSourceCount: number; createdBatches: number } {
  root.updateMatrixWorld(true);
  const rootInv = root.matrixWorld.clone().invert();
  const excludeSet = new Set<THREE.Object3D>(excludeObjects);

  interface Bucket {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    layerMask: number;
    renderOrder: number;
    hasUv: boolean;
    hasColor: boolean;
    meshes: THREE.Mesh[];
  }

  const buckets = new Map<string, Bucket>();

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    if ((obj as THREE.InstancedMesh).isInstancedMesh) return;
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) return;
    if ((obj as unknown as { isReflector?: boolean }).isReflector) return;
    if (obj.type === 'Reflector') return;
    if (isExcluded(obj, excludeSet)) return;

    const mesh = obj as THREE.Mesh;
    if (!mesh.visible) return;
    if (Array.isArray(mesh.material)) return;
    if (mesh.morphTargetInfluences && mesh.morphTargetInfluences.length > 0) return;
    const geo = mesh.geometry;
    if (!geo || !geo.attributes.position) return;

    const hasUv = Boolean(geo.attributes.uv);
    const hasColor = Boolean(geo.attributes.color);
    const key = [
      mesh.material.uuid,
      mesh.castShadow ? 1 : 0,
      mesh.receiveShadow ? 1 : 0,
      mesh.layers.mask,
      mesh.renderOrder,
      hasUv ? 1 : 0,
      hasColor ? 1 : 0
    ].join('|');

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: mesh.material,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        layerMask: mesh.layers.mask,
        renderOrder: mesh.renderOrder,
        hasUv,
        hasColor,
        meshes: []
      };
      buckets.set(key, bucket);
    }
    bucket.meshes.push(mesh);
  });

  const relMat = new THREE.Matrix4();
  let mergedSourceCount = 0;
  let createdBatches = 0;

  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;

    const prepared: THREE.BufferGeometry[] = [];
    const mergedFrom: THREE.Mesh[] = [];

    for (const mesh of bucket.meshes) {
      relMat.multiplyMatrices(rootInv, mesh.matrixWorld);
      // Skip mirrored (negative-determinant) transforms to keep triangle winding 100% intact
      if (relMat.determinant() <= 0) continue;

      const srcGeo = mesh.geometry;
      const g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();

      // Strip any non-standard mismatching attributes so mergeGeometries never fails
      for (const attrName of Object.keys(g.attributes)) {
        if (attrName === 'position' || attrName === 'normal') continue;
        if (attrName === 'uv' && bucket.hasUv) continue;
        if (attrName === 'color' && bucket.hasColor) continue;
        g.deleteAttribute(attrName);
      }

      if (!g.attributes.normal) {
        g.computeVertexNormals();
      }
      // Guard against mismatched color itemSize (e.g. RGB vs RGBA)
      if (bucket.hasColor && g.attributes.color && g.attributes.color.itemSize !== 3) {
        g.dispose();
        continue;
      }

      g.applyMatrix4(relMat);
      prepared.push(g);
      mergedFrom.push(mesh);
    }

    if (prepared.length < 2) {
      prepared.forEach((g) => g.dispose());
      continue;
    }

    const mergedGeo = mergeGeometries(prepared, false);
    prepared.forEach((g) => g.dispose());
    if (!mergedGeo) continue;

    mergedGeo.computeBoundingSphere();
    const batchMesh = new THREE.Mesh(mergedGeo, bucket.material);
    batchMesh.castShadow = bucket.castShadow;
    batchMesh.receiveShadow = bucket.receiveShadow;
    batchMesh.layers.mask = bucket.layerMask;
    batchMesh.renderOrder = bucket.renderOrder;
    batchMesh.name = `Batched_${bucket.material.name || bucket.material.type}`;
    root.add(batchMesh);

    for (const oldMesh of mergedFrom) {
      oldMesh.parent?.remove(oldMesh);
    }

    mergedSourceCount += mergedFrom.length;
    createdBatches++;
  }

  return { mergedSourceCount, createdBatches };
}

/**
 * Assigns a layer to all meshes under `root` (preserving any mesh already on `preserveLayer`).
 */
export function setSubtreeLayer(
  root: THREE.Object3D,
  layer: number,
  preserveLayer?: number
): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      if (preserveLayer !== undefined && obj.layers.isEnabled(preserveLayer)) return;
      obj.layers.set(layer);
    }
  });
}

/**
 * Disables shadow casting on tiny micro-details (< maxSize meters in all axes)
 * where baked floor AO already provides crisp grounding, slashing shadow-pass draw calls.
 */
export function cullMicroShadows(root: THREE.Object3D, maxExtentMeters = 0.34): void {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const size = new THREE.Vector3();

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    if ((obj as THREE.InstancedMesh).isInstancedMesh) return;
    if (!obj.castShadow) return;

    const mesh = obj as THREE.Mesh;
    const geo = mesh.geometry;
    if (!geo) return;
    if (!geo.boundingBox) geo.computeBoundingBox();
    if (!geo.boundingBox) return;

    box.copy(geo.boundingBox).applyMatrix4(mesh.matrixWorld);
    box.getSize(size);
    if (Math.max(size.x, size.y, size.z) < maxExtentMeters) {
      mesh.castShadow = false;
    }
  });
}
