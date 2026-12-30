import * as THREE from 'three';
import type { Reflector } from 'three/examples/jsm/objects/Reflector.js';

export const LAYER_DEFAULT = 0;
/**
 * Layer for tiny high-overdraw micro-details (5,550 grass blades, ferns, rain streaks, splashes,
 * fireflies, sparks, mist, smoke). Main camera renders layers 0, 1 & 2; Reflectors skip layer 1.
 */
export const LAYER_NO_REFLECT = 1;
/**
 * Layer for interior gym equipment & lounge props.
 * Rendered by Main Camera AND Interior Gym Mirror Reflector, but skipped by exterior
 * street-puddle & alpine-lake Reflectors (which reflect the glowing gym architecture + exterior world).
 */
export const LAYER_INTERIOR_EQUIP = 2;

let insideReflectorPass = false;
let globalFrame = 0;

export function advanceReflectorFrame(): void {
  globalFrame++;
}

export interface ReflectorScheduleOptions {
  /** Frame parity slot: 0 = even frames (world road/lake), 1 = odd frames (gym interior mirror) */
  parity: 0 | 1;
  /** Additional THREE.Layers indices this reflector's virtual camera should include (beyond layer 0) */
  extraLayers?: number[];
  /** Optional distance throttling: when camera > farDist from anchor, render every farInterval frames */
  anchor?: THREE.Vector3;
  farDist?: number;
  farInterval?: number;
}

/**
 * Eliminates nested Reflector-inside-Reflector recursion, scopes reflection layers,
 * and caps reflection passes to <= 1/frame.
 */
export function attachReflectorGuard(
  reflector: Reflector,
  opts: ReflectorScheduleOptions
): void {
  if (opts.extraLayers && reflector.camera) {
    for (const layer of opts.extraLayers) {
      reflector.camera.layers.enable(layer);
    }
  }

  const orig = reflector.onBeforeRender;
  let hasRenderedOnce = false;

  reflector.onBeforeRender = function (
    renderer,
    scene,
    camera,
    geometry,
    material,
    group
  ) {
    if (insideReflectorPass) return;

    if (hasRenderedOnce) {
      if (opts.anchor && opts.farDist && opts.farInterval) {
        const dist = camera.position.distanceTo(opts.anchor);
        if (dist > opts.farDist) {
          if (globalFrame % opts.farInterval !== opts.parity) return;
        } else if (globalFrame % 2 !== opts.parity) {
          return;
        }
      } else if (globalFrame % 2 !== opts.parity) {
        return;
      }
    }

    insideReflectorPass = true;
    try {
      orig.call(this, renderer, scene, camera, geometry, material, group);
      hasRenderedOnce = true;
    } finally {
      insideReflectorPass = false;
    }
  };
}
