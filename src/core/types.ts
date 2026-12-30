import * as THREE from 'three';
import type { MaterialLibrary } from '../materials/materialFactory';
import type { GymAudio } from './audio';

export type LightingMood = 'midnight' | 'dusk' | 'morning';
export type RoofMode = 'auto' | 'closed' | 'open';
export type CameraMode = 'diorama' | 'roam' | 'focus';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface AOFootprint {
  x: number;
  z: number;
  w: number;
  d: number;
  rotY?: number;
  strength?: number;
  blur?: number;
  shape?: 'rect' | 'circle';
}

export type EquipmentControl =
  | {
      type: 'toggle';
      key: string;
      label: string;
      activeLabel?: string;
      value: boolean;
    }
  | {
      type: 'action';
      key: string;
      label: string;
      primary?: boolean;
    }
  | {
      type: 'slider';
      key: string;
      label: string;
      min: number;
      max: number;
      step: number;
      unit: string;
      value: number;
    }
  | {
      type: 'select';
      key: string;
      label: string;
      options: { value: string; label: string }[];
      value: string;
    };

export interface InteractiveItem {
  id: string;
  name: string;
  zone: string;
  description: string;
  object: THREE.Object3D;
  focusPosition: THREE.Vector3;
  focusTarget: THREE.Vector3;
  getControls: () => EquipmentControl[];
  onControlChange: (key: string, value: boolean | number | string) => void;
  onQuickInteract?: () => void;
  update?: (dt: number, elapsed: number) => void;
}

export interface SceneContext {
  scene: THREE.Scene;
  materials: MaterialLibrary;
  audio: GymAudio;
  registerInteractive: (item: InteractiveItem) => void;
  registerCollider: (box: ColliderBox) => void;
  registerAO: (footprint: AOFootprint) => void;
  registerAssemblyGroup: (group: THREE.Object3D, order: number) => void;
  registerDynamicUpdater: (fn: (dt: number, elapsed: number) => void) => void;
}

export interface ZoneCameraPreset {
  id: string;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
  mode: CameraMode;
}
