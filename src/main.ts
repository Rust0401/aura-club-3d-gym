import './styles/main.css';
import * as THREE from 'three';
import { createGymEngine } from './core/engine';
import { GymAudio } from './core/audio';
import { cullMicroShadows, setSubtreeLayer } from './core/meshBatcher';
import { LAYER_INTERIOR_EQUIP, LAYER_NO_REFLECT } from './core/reflectorGuard';
import { createMaterialLibrary } from './materials/materialFactory';
import type {
  AOFootprint,
  ColliderBox,
  InteractiveItem,
  LightingMood,
  MusicStyle,
  SceneContext,
  WorldId
} from './core/types';
import { GymController } from './interaction/controller';
import { GymHud } from './ui/hud';
import { buildArchitecture } from './scene/architecture/buildArchitecture';
import { buildLounge } from './scene/lounge/buildLounge';
import { buildCardioZone } from './equipment/cardio/buildCardio';
import { buildFreeWeightsZone } from './equipment/freeweights/buildFreeWeights';
import { buildStrengthMachines } from './equipment/machines/buildMachines';
import { buildFunctionalZone } from './equipment/functional/buildFunctional';
import { WORLD_BOUNDS, type ExteriorWorldHandle } from './scene/worlds/worldTypes';
import { buildMetropolisWorld } from './scene/worlds/buildMetropolis';
import { buildNatureWorld } from './scene/worlds/buildNature';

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

  // Build core AURA CLUB luxury gym architecture & 29 interactive stations
  const { ceilingGroup } = buildArchitecture(ctx);
  const equipStartIdx = engine.scene.children.length;
  buildLounge(ctx);
  buildCardioZone(ctx);
  buildFreeWeightsZone(ctx);
  buildStrengthMachines(ctx);
  buildFunctionalZone(ctx);

  // Route interior equipment to LAYER_INTERIOR_EQUIP (visible in Main + Gym Mirror, skipped by
  // outdoor street-puddle & alpine-lake reflectors) and cull shadows on tiny <0.34m bolts/caps
  for (let i = equipStartIdx; i < engine.scene.children.length; i++) {
    const child = engine.scene.children[i];
    setSubtreeLayer(child, LAYER_INTERIOR_EQUIP, LAYER_NO_REFLECT);
    cullMicroShadows(child, 0.34);
  }

  // Bake high-resolution floor contact AO beneath all registered interior footprints
  engine.bakeFloorAO(aoFootprints);

  // Build active high-precision exterior diorama worlds
  // (src/scene/worlds/buildTown.ts is preserved in repository as reusable asset library)
  const worldMap = new Map<WorldId, ExteriorWorldHandle>();
  const worldList = [
    buildMetropolisWorld({ materials }),
    buildNatureWorld({ materials })
  ];
  for (const w of worldList) {
    w.group.visible = false;
    engine.scene.add(w.group);
    worldMap.set(w.id, w);
  }

  let activeWorldId: WorldId = 'metropolis';
  let activeWorld: ExteriorWorldHandle | null = null;

  // Wire HUD & Interaction Controller
  let hud!: GymHud;
  const controller = new GymController(engine.camera, canvas, {
    onHoverChange: (item, x, y) => hud.setHover(item, x, y),
    onSelectChange: (item) => hud.setSelected(item),
    onModeChange: (mode) => hud.setMode(mode),
    onRoofModeChange: (mode) => hud.setRoofMode(mode)
  });

  const applyWorld = (worldId: WorldId, animateCamera = true): void => {
    activeWorldId = worldId;
    worldMap.forEach((handle, id) => {
      handle.group.visible = id === worldId;
    });
    activeWorld = worldMap.get(worldId) ?? null;

    if (activeWorld) {
      activeWorld.setMood(engine.getMood());
      controller.setWorldNavigation(
        WORLD_BOUNDS.walkBoundsExpanded,
        activeWorld.colliders,
        activeWorld.dioramaCamera.position,
        activeWorld.dioramaCamera.target,
        105
      );
    } else {
      controller.setWorldNavigation(
        WORLD_BOUNDS.walkBoundsPlinth,
        [],
        [17.2, 13.8, 19.2],
        [0, 1.1, -0.4],
        42
      );
    }
    engine.requestShadowUpdate();

    if (animateCamera && controller.getMode() === 'diorama') {
      controller.goToPreset('diorama');
    }
  };

  const applyMood = (mood: LightingMood): void => {
    engine.setMood(mood);
    activeWorld?.setMood(mood);
  };

  hud = new GymHud(hudRoot, {
    onMoodChange: (mood) => applyMood(mood),
    onWorldChange: (world) => applyWorld(world, true),
    onMusicStyleChange: (style: MusicStyle) => audio.setMusicStyle(style),
    onNextTrack: () => audio.nextTrack(),
    onLoadLocalMusic: (file: File) => audio.loadLocalMusicFile(file),
    onMusicVolumeChange: (v: number) => audio.setMusicVolume(v),
    onRoofCycle: () => controller.cycleRoofMode(),
    onToggleMute: () => audio.toggleMute(),
    onSelectPreset: (id) => controller.goToPreset(id),
    onCloseInspector: () => controller.clearSelection(),
    onEnterRoam: () => controller.enterRoamMode()
  });

  audio.onMusicChange(() => {
    hud.setActiveMusicStyle(audio.getMusicStyle());
    hud.setNowPlaying(audio.getNowPlayingLabel());
  });

  controller.setItems(interactiveItems);
  controller.setColliders(colliders);
  controller.setCeilingGroup(ceilingGroup);
  controller.registerAssembly(assemblyGroups);

  // Activate default Metropolis world cleanly on startup
  applyWorld('metropolis', false);
  const startWorld = worldMap.get('metropolis');
  if (startWorld) {
    engine.camera.position.set(...startWorld.dioramaCamera.position);
    controller.controls.target.set(...startWorld.dioramaCamera.target);
    controller.controls.update();
  }

  let lastMusicStyle: MusicStyle = audio.getMusicStyle();

  // QA & inspection handle
  (window as unknown as Record<string, unknown>).__auraGym = {
    listItems: () => interactiveItems.map((i) => ({ id: i.id, name: i.name, zone: i.zone })),
    focusItem: (id: string, trigger = false) => {
      const found = interactiveItems.find((i) => i.id === id);
      if (found) controller.selectItem(found, trigger);
      return Boolean(found);
    },
    setMood: (mood: LightingMood) => {
      applyMood(mood);
      hud.setActiveMood(mood);
    },
    setWorld: (world: WorldId) => {
      applyWorld(world, true);
      hud.setActiveWorld(world);
    },
    getWorld: () => activeWorldId,
    setMusic: (style: MusicStyle) => {
      audio.setMusicStyle(style);
      hud.setActiveMusicStyle(style);
    },
    setRoof: (mode: 'auto' | 'open' | 'closed') => controller.setRoofMode(mode),
    goPreset: (id: string) => {
      hud.setActiveZone(id);
      controller.goToPreset(id);
    },
    getStats: () => ({
      fps: engine.getFps(),
      calls: engine.renderer.info.render.calls,
      triangles: engine.renderer.info.render.triangles,
      geometries: engine.renderer.info.memory.geometries,
      textures: engine.renderer.info.memory.textures,
      interactiveCount: interactiveItems.length,
      world: activeWorldId,
      music: audio.getMusicStyle(),
      nowPlaying: audio.getNowPlayingLabel()
    })
  };

  window.addEventListener('resize', () => engine.resize());

  const clock = new THREE.Clock();
  let elapsed = 0;
  let lastPerfHudUpdate = 0;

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
    activeWorld?.update(dt, elapsed);

    const curMusic = audio.getMusicStyle();
    if (curMusic !== lastMusicStyle) {
      lastMusicStyle = curMusic;
      hud.setActiveMusicStyle(curMusic);
      hud.setNowPlaying(audio.getNowPlayingLabel());
    }

    engine.render();

    if (elapsed - lastPerfHudUpdate >= 0.5) {
      lastPerfHudUpdate = elapsed;
      hud.setPerfStats(
        engine.getFps(),
        engine.renderer.info.render.calls,
        engine.renderer.info.render.triangles
      );
    }
  };

  tick();
}

bootstrap();
