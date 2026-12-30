import * as THREE from 'three';
import type { ColliderBox, LightingMood, WorldId } from '../../core/types';
import type { MaterialLibrary } from '../../materials/materialFactory';

/**
 * Shared spatial contract for all switchable exterior diorama worlds.
 *
 * The core AURA CLUB gym + immediate basalt terrace occupies:
 *   x ∈ [-11.3, +11.3], z ∈ [-8.3, +8.3], floor y = 0.0 (plinth down to y = -0.68).
 *
 * Every exterior world wraps seamlessly around that inner rectangle across:
 *   x ∈ [-21.5, +21.5] (43m wide), z ∈ [-17.5, +17.5] (35m deep),
 * with tall architectural/landscape backdrops strictly on NORTH (z < -8.5) and WEST (x < -11.5),
 * keeping SOUTH (z > +8.4) and EAST (x > +11.4) open and low-profile so the hero 3/4 diorama
 * camera (+X, +Y, +Z) and interior floor-to-ceiling glass views are NEVER obstructed!
 */
export const WORLD_BOUNDS = {
  innerMinX: -11.3,
  innerMaxX: 11.3,
  innerMinZ: -8.3,
  innerMaxZ: 8.3,
  outerMinX: -21.5,
  outerMaxX: 21.5,
  outerMinZ: -17.5,
  outerMaxZ: 17.5,
  outerW: 43.0,
  outerD: 35.0,
  walkBoundsExpanded: { minX: -20.2, maxX: 20.2, minZ: -16.2, maxZ: 16.2 },
  walkBoundsPlinth: { minX: -9.45, maxX: 9.45, minZ: -6.65, maxZ: 7.75 }
} as const;

export interface ExteriorWorldContext {
  materials: MaterialLibrary;
}

export interface ExteriorWorldHandle {
  id: WorldId;
  label: string;
  group: THREE.Group;
  colliders: ColliderBox[];
  dioramaCamera: {
    position: [number, number, number];
    target: [number, number, number];
  };
  setMood: (mood: LightingMood) => void;
  update: (dt: number, elapsed: number) => void;
}
