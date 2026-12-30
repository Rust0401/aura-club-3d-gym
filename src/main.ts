import './styles/main.css';
import * as THREE from 'three';
import { createGymEngine } from './core/engine';
import { GymAudio } from './core/audio';
import { createMaterialLibrary } from './materials/materialFactory';
import type { AOFootprint, ColliderBox, InteractiveItem, LightingMood, SceneContext } from './core/types';
import { GymController } from './interaction/controller';
import { GymHud } from './ui/hud';
import { buildArchitecture } from './scene/architecture/buildArchitecture';
import { buildLounge } from './scene/lounge/buildLounge';
import { buildCardioZone } from './equipment/cardio/buildCardio';
import { buildFreeWeightsZone } from './equipment/freeweights/buildFreeWeights';
import { buildStrengthMachines } from './equipment/machines/buildMachines';
import { buildFunctionalZone } from './equipment/functional/buildFunctional';

function bootstrap(): void {
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root') as HTMLElement | null;
  if (!canvas || !hudRoot) {
    throw new Error('Missing canvas or hud root element.');
  }

  const engine = createGymEngine(canvas);
  const materials = createMaterialLibrary();
  const audio = new GymAudio();

  const interactiveItems: InteractiveItem[] = [];
  const colliders: ColliderBox[] = [];
  const aoFootprints: AOFootprint[] = [];
  const assemblyGroups: { group: THREE.Object3D; order: number }[] = [];
  const dynamicUpdaters: ((dt: number, elapsed: number) => void)[] = [];

  const ctx: SceneContext = {
    scene: engine.scene,
    materials,
    audio,
    registerInteractive: (item) => interactiveItems.push(item),
    registerCollider: (box) => colliders.push(box),
    registerAO: (fp) => aoFootprints.push(fp),
    registerAssemblyGroup: (group, order) => assemblyGroups.push({ group, order }),
    registerDynamicUpdater: (fn) => dynamicUpdaters.push(fn)
  };

  // Build all architectural & equipment zones
  const { ceilingGroup } = buildArchitecture(ctx);
  buildLounge(ctx);
  buildCardioZone(ctx);
  buildFreeWeightsZone(ctx);
  buildStrengthMachines(ctx);
  buildFunctionalZone(ctx);

  // Bake high-resolution floor contact AO beneath all registered equipment footprints
  engine.bakeFloorAO(aoFootprints);

  // Wire HUD & Interaction Controller
  let hud!: GymHud;
  const controller = new GymController(engine.camera, canvas, {
    onHoverChange: (item, x, y) => hud.setHover(item, x, y),
    onSelectChange: (item) => hud.setSelected(item),
    onModeChange: (mode) => hud.setMode(mode),
    onRoofModeChange: (mode) => hud.setRoofMode(mode)
  });

  hud = new GymHud(hudRoot, {
    onMoodChange: (mood: LightingMood) => engine.setMood(mood),
    onRoofCycle: () => controller.cycleRoofMode(),
    onToggleMute: () => audio.toggleMute(),
    onToggleAmbient: () => audio.toggleAmbient(),
    onSelectPreset: (id) => controller.goToPreset(id),
    onCloseInspector: () => controller.clearSelection(),
    onEnterRoam: () => controller.enterRoamMode()
  });

  controller.setItems(interactiveItems);
  controller.setColliders(colliders);
  controller.setCeilingGroup(ceilingGroup);
  controller.registerAssembly(assemblyGroups);

  // Keep ambient HUD button synced when triggered via 3D studio speakers
  let lastAmbient = audio.isAmbientOn();

  // Optional window inspection handle for QA & keyboard/camera diagnostics
  (window as unknown as Record<string, unknown>).__auraGym = {
    listItems: () => interactiveItems.map((i) => ({ id: i.id, name: i.name, zone: i.zone })),
    focusItem: (id: string, trigger = false) => {
      const found = interactiveItems.find((i) => i.id === id);
      if (found) controller.selectItem(found, trigger);
      return Boolean(found);
    },
    setMood: (mood: LightingMood) => {
      engine.setMood(mood);
      hud.setActiveMood(mood);
    },
    setRoof: (mode: 'auto' | 'open' | 'closed') => controller.setRoofMode(mode),
    goPreset: (id: string) => {
      hud.setActiveZone(id);
      controller.goToPreset(id);
    },
    getStats: () => ({
      calls: engine.renderer.info.render.calls,
      triangles: engine.renderer.info.render.triangles,
      geometries: engine.renderer.info.memory.geometries,
      textures: engine.renderer.info.memory.textures,
      interactiveCount: interactiveItems.length
    })
  };

  window.addEventListener('resize', () => engine.resize());

  const clock = new THREE.Clock();
  let elapsed = 0;

  const tick = () => {
    requestAnimationFrame(tick);
    const dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;

    controller.update(dt);

    for (let i = 0; i < interactiveItems.length; i++) {
      interactiveItems[i].update?.(dt, elapsed);
    }
    for (let i = 0; i < dynamicUpdaters.length; i++) {
      dynamicUpdaters[i](dt, elapsed);
    }

    const curAmbient = audio.isAmbientOn();
    if (curAmbient !== lastAmbient) {
      lastAmbient = curAmbient;
      hud.updateAmbientState(curAmbient);
    }

    engine.render();
  };

  tick();
}

bootstrap();
