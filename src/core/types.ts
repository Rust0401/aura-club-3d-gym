import * as THREE from 'three';
import type { MaterialLibrary } from '../materials/materialFactory';
import type { GymAudio } from './audio';

export type LightingMood = 'midnight' | 'dusk' | 'morning';
export type RoofMode = 'auto' | 'closed' | 'open';
export type CameraMode = 'diorama' | 'roam' | 'focus';
export type MusicStyle = 'off' | 'zen' | 'funk' | 'house' | 'phonk' | 'lofi';
export type WorldId = 'metropolis' | 'town' | 'nature' | 'plinth';

export interface MusicStyleMeta {
  id: MusicStyle;
  label: string;
  shortLabel: string;
  bpm: number;
  desc: string;
}

export const MUSIC_STYLES: MusicStyleMeta[] = [
  { id: 'off', label: '关闭音乐', shortLabel: '关', bpm: 0, desc: '静音背景音乐（保留器械拟真音效）' },
  { id: 'zen', label: '舒缓宁静', shortLabel: '舒缓', bpm: 68, desc: 'Zen Ambient · 温暖模拟铺底与晶莹电钢' },
  { id: 'funk', label: '硬核放克', shortLabel: '放克', bpm: 114, desc: 'Hardcore Funk · Slap贝斯与哇音律动鼓组' },
  { id: 'house', label: '潮酷浩室', shortLabel: '浩室', bpm: 122, desc: 'Deep House · 精品健身俱乐部四四拍律动' },
  { id: 'phonk', label: '赛博燃脂', shortLabel: '燃脂', bpm: 132, desc: 'HIIT Phonk · 808低音与硬核牛铃冲刺节奏' },
  { id: 'lofi', label: '午夜爵士', shortLabel: '爵士', bpm: 82, desc: 'Midnight Lo-Fi · 慵懒七和弦电钢与刷鼓' }
];

export interface WorldMeta {
  id: WorldId;
  label: string;
  subtitle: string;
}

export const WORLD_LIST: WorldMeta[] = [
  { id: 'metropolis', label: '繁华都市', subtitle: '雨夜霓虹街角 · 都市天际线' },
  { id: 'town', label: '惬意小镇', subtitle: '暖光石板街区 · 烘焙咖啡角' },
  { id: 'nature', label: '秘境自然', subtitle: '高山松林湖畔 · 篝火疗愈营' },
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
