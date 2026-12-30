import * as THREE from 'three';
import type { MaterialLibrary } from '../materials/materialFactory';
import type { GymAudio } from './audio';

export type LightingMood = 'midnight' | 'dusk' | 'morning';
export type RoofMode = 'auto' | 'closed' | 'open';
export type CameraMode = 'diorama' | 'roam' | 'focus';
export type MusicStyle = 'off' | 'zen' | 'funk' | 'house' | 'phonk' | 'lofi' | 'local';
export type WorldId = 'metropolis' | 'nature' | 'plinth' | 'town';

export interface MusicStyleMeta {
  id: Exclude<MusicStyle, 'local'>;
  label: string;
  shortLabel: string;
  desc: string;
}

export const MUSIC_STYLES: MusicStyleMeta[] = [
  { id: 'off', label: '关闭音乐', shortLabel: '关', desc: '关闭背景音乐（保留器械拟真音效）' },
  { id: 'zen', label: '舒缓宁静', shortLabel: '舒缓', desc: 'CC0 真实配乐 · 舒缓钢琴与湖畔冥想' },
  { id: 'funk', label: '硬核放克', shortLabel: '放克', desc: 'CC0 真实配乐 · 硬核 Funk 铜管贝斯律动' },
  { id: 'house', label: '潮流电音', shortLabel: '电音', desc: 'CC0 真实配乐 · 都市夜店电子律动' },
  { id: 'phonk', label: '高能燃脂', shortLabel: '燃脂', desc: 'CC0 真实配乐 · 高燃 HIIT / DnB 冲刺' },
  { id: 'lofi', label: '午夜爵士', shortLabel: '爵士', desc: 'CC0 真实配乐 · 午夜贝斯与酒廊爵士' }
];

export interface WorldMeta {
  id: Exclude<WorldId, 'town'>;
  label: string;
  subtitle: string;
}

// Note: buildTown.ts is preserved in src/scene/worlds/ as reusable asset library;
// active world switcher focuses strictly on the luxury-cohesive worlds.
export const WORLD_LIST: WorldMeta[] = [
  { id: 'metropolis', label: '繁华都市', subtitle: '真尺度摩天楼群 · 湿滑街角镜像倒影' },
  { id: 'nature', label: '秘境森林', subtitle: '拟真林冠瀑布湖泊 · 风场草海篝火营' },
  { id: 'plinth', label: '纯净底座', subtitle: '极简建筑沙盘 · v1.0 原版' }
];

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
