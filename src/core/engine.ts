import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GYM_DIMS } from './floorplan';
import { advanceReflectorFrame, LAYER_INTERIOR_EQUIP, LAYER_NO_REFLECT } from './reflectorGuard';
import type { AOFootprint, LightingMood } from './types';

export interface GymEngine {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  setMood: (mood: LightingMood) => void;
  getMood: () => LightingMood;
  bakeFloorAO: (footprints: AOFootprint[]) => void;
  requestShadowUpdate: () => void;
  getFps: () => number;
  resize: () => void;
  render: () => void;
}

/**
 * Builds a custom architectural studio HDR-like environment scene for PMREM reflections.
 * Gives chrome barbells, brushed steel, marble, and glass crisp warm-vs-cool luxury highlights.
 */
function buildStudioEnvTexture(renderer: THREE.WebGLRenderer, mood: LightingMood): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const isMorning = mood === 'morning';
  const isDusk = mood === 'dusk';

  envScene.background = new THREE.Color(isMorning ? '#d5dce8' : isDusk ? '#261f2b' : '#0c1120');

  // Ceiling warm linear architectural light panels for crisp metallic speculars
  const stripMat = new THREE.MeshBasicMaterial({
    color: isMorning ? '#fff9f0' : '#ffdfb4'
  });
  for (const z of [-6, 0, 6]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(18, 1.4), stripMat);
    strip.position.set(0, 10, z);
    strip.rotation.x = Math.PI / 2;
    envScene.add(strip);
  }

  // Side window cool twilight / sunset horizon cards
  const sideMat = new THREE.MeshBasicMaterial({
    color: isMorning ? '#e8f1ff' : isDusk ? '#ff9f5a' : '#2a467a'
  });
  const southCard = new THREE.Mesh(new THREE.PlaneGeometry(24, 8), sideMat);
  southCard.position.set(0, 2, 14);
  southCard.rotation.y = Math.PI;
  envScene.add(southCard);

  const eastCard = new THREE.Mesh(new THREE.PlaneGeometry(24, 8), sideMat);
  eastCard.position.set(14, 2, 0);
  eastCard.rotation.y = -Math.PI / 2;
  envScene.add(eastCard);

  // Subtle floor bounce card
  const floorCard = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30),
    new THREE.MeshBasicMaterial({ color: isMorning ? '#5c5a55' : '#181920' })
  );
  floorCard.position.set(0, -8, 0);
  floorCard.rotation.x = -Math.PI / 2;
  envScene.add(floorCard);

  const rt = pmrem.fromScene(envScene, 0.045);
  pmrem.dispose();
  return rt.texture;
}

export function createGymEngine(canvas: HTMLCanvasElement): GymEngine {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#11182c');
  scene.fog = new THREE.FogExp2('#11182c', 0.0095);

  const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.12, 260);
  camera.layers.enable(LAYER_NO_REFLECT);
  camera.layers.enable(LAYER_INTERIOR_EQUIP);
  camera.position.set(34.5, 22.8, 36.8);

  // Post-processing with selective UnrealBloomPass (threshold > 1.0 only blooms emissive LEDs/screens)
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.34,
    0.45,
    1.02
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  // Lighting rig
  const hemi = new THREE.HemisphereLight('#a8c4ff', '#28221d', 0.55);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#c4d8ff', 1.55);
  keyLight.position.set(24, 34, 24);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 110;
  keyLight.shadow.camera.left = -28;
  keyLight.shadow.camera.right = 28;
  keyLight.shadow.camera.top = 34;
  keyLight.shadow.camera.bottom = -24;
  keyLight.shadow.bias = -0.00045;
  keyLight.shadow.normalBias = 0.024;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#ffe0b2', 0.65);
  rimLight.position.set(-20, 18, -16);
  scene.add(rimLight);

  const skyBounceLight = new THREE.DirectionalLight('#6d92cc', 0.42);
  skyBounceLight.position.set(-14, 14, 22);
  scene.add(skyBounceLight);

  // Six architectural interior warm light pools (balanced coverage across all 6 zones)
  const interiorLightDefs: [number, number, number, number, number][] = [
    [-5.4, 3.7, 2.5, 16, 13], // Reception & Lounge
    [2.4, 3.7, 3.4, 16, 14], // Cardio Deck
    [-5.5, 3.8, -4.6, 17, 14], // Power Rack & Free Weights
    [1.6, 3.8, -4.6, 18, 14], // Cable Crossover & Mirror Wash
    [-1.4, 3.7, -1.0, 15, 13], // Smith / Leg Press / Lat Center
    [6.8, 3.8, -2.1, 17, 14] // Functional Turf & HIIT
  ];

  const interiorLights: THREE.PointLight[] = interiorLightDefs.map(([x, y, z, intensity, dist]) => {
    const pt = new THREE.PointLight('#ffd9a8', intensity, dist, 1.75);
    pt.position.set(x, y, z);
    scene.add(pt);
    return pt;
  });

  // Exterior terrace accent light (high & soft to avoid harsh circular floor specular blobs)
  const exteriorLight = new THREE.PointLight('#ffcf92', 4.8, 16, 1.6);
  exteriorLight.position.set(-4.5, 5.2, 7.2);
  scene.add(exteriorLight);

  // Environment maps cache per mood
  const envCache = new Map<LightingMood, THREE.Texture>();
  let currentMood: LightingMood = 'midnight';

  const applyMood = (mood: LightingMood) => {
    currentMood = mood;
    let envTex = envCache.get(mood);
    if (!envTex) {
      envTex = buildStudioEnvTexture(renderer, mood);
      envCache.set(mood, envTex);
    }
    scene.environment = envTex;

    if (mood === 'midnight') {
      scene.background = new THREE.Color('#11182c');
      (scene.fog as THREE.FogExp2).color.set('#11182c');
      (scene.fog as THREE.FogExp2).density = 0.0068;
      renderer.toneMappingExposure = 1.14;
      bloomPass.strength = 0.34;
      bloomPass.threshold = 1.02;

      hemi.color.set('#96baff');
      hemi.groundColor.set('#2c241e');
      hemi.intensity = 0.68;

      keyLight.color.set('#c4daff');
      keyLight.intensity = 1.48;
      keyLight.position.set(24, 34, 24);

      rimLight.color.set('#ffcf99');
      rimLight.intensity = 0.72;
      skyBounceLight.color.set('#5e86c8');
      skyBounceLight.intensity = 0.45;

      interiorLights.forEach((l, i) => {
        l.color.set('#ffd9a8');
        l.intensity = interiorLightDefs[i][3];
      });
      exteriorLight.color.set('#ffcb88');
      exteriorLight.intensity = 4.8;
    } else if (mood === 'dusk') {
      scene.background = new THREE.Color('#1c1626');
      (scene.fog as THREE.FogExp2).color.set('#1c1626');
      (scene.fog as THREE.FogExp2).density = 0.0065;
      renderer.toneMappingExposure = 1.16;
      bloomPass.strength = 0.38;
      bloomPass.threshold = 0.98;

      hemi.color.set('#ffb88c');
      hemi.groundColor.set('#2c1f29');
      hemi.intensity = 0.78;

      keyLight.color.set('#ff9b54');
      keyLight.intensity = 2.65;
      keyLight.position.set(30, 16.5, 24);

      rimLight.color.set('#7aa2ff');
      rimLight.intensity = 0.78;
      skyBounceLight.color.set('#d9846a');
      skyBounceLight.intensity = 0.42;

      interiorLights.forEach((l, i) => {
        l.color.set('#ffe0b8');
        l.intensity = interiorLightDefs[i][3] * 0.85;
      });
      exteriorLight.color.set('#ffb46a');
      exteriorLight.intensity = 5.5;
    } else {
      // Morning Studio
      scene.background = new THREE.Color('#dce3ee');
      (scene.fog as THREE.FogExp2).color.set('#dce3ee');
      (scene.fog as THREE.FogExp2).density = 0.0042;
      renderer.toneMappingExposure = 1.06;
      bloomPass.strength = 0.16;
      bloomPass.threshold = 1.18;

      hemi.color.set('#f5f9ff');
      hemi.groundColor.set('#8f887d');
      hemi.intensity = 1.22;

      keyLight.color.set('#fff5e6');
      keyLight.intensity = 2.45;
      keyLight.position.set(24, 36, 22);

      rimLight.color.set('#c7deff');
      rimLight.intensity = 0.75;
      skyBounceLight.color.set('#a8c8f0');
      skyBounceLight.intensity = 0.5;

      interiorLights.forEach((l, i) => {
        l.color.set('#fff1db');
        l.intensity = interiorLightDefs[i][3] * 0.45;
      });
      exteriorLight.color.set('#fff0d8');
      exteriorLight.intensity = 2.5;
    }
    renderer.shadowMap.needsUpdate = true;
  };

  applyMood('midnight');

  // Dynamic Floor Contact AO Layer (MultiplyBlending over interior floor!)
  let aoMesh: THREE.Mesh | null = null;

  const bakeFloorAO = (footprints: AOFootprint[]) => {
    const w = GYM_DIMS.interiorMaxX - GYM_DIMS.interiorMinX;
    const d = GYM_DIMS.interiorMaxZ - GYM_DIMS.interiorMinZ;
    const cw = 1024;
    const ch = Math.round((d / w) * cw);

    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;

    // Pure white base = 1.0 multiplier (no darkening)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);

    const toU = (x: number) => ((x - GYM_DIMS.interiorMinX) / w) * cw;
    const toV = (z: number) => ((z - GYM_DIMS.interiorMinZ) / d) * ch;
    const scaleX = cw / w;
    const scaleZ = ch / d;

    // 1. Subtle architectural wall-perimeter corner AO
    ctx.save();
    ctx.filter = 'blur(26px)';
    ctx.strokeStyle = 'rgba(28, 32, 42, 0.58)';
    ctx.lineWidth = 34;
    ctx.strokeRect(0, 0, cw, ch);
    ctx.restore();

    // 2. Soft dark contact occlusion under every piece of equipment & furniture
    for (const fp of footprints) {
      const cx = toU(fp.x);
      const cy = toV(fp.z);
      const pw = fp.w * scaleX;
      const pd = fp.d * scaleZ;
      const strength = fp.strength ?? 0.58;
      const blurPx = fp.blur ?? 16;

      ctx.save();
      ctx.translate(cx, cy);
      if (fp.rotY) ctx.rotate(-fp.rotY);

      // Outer wide soft shadow
      ctx.filter = `blur(${blurPx}px)`;
      ctx.fillStyle = `rgba(12, 14, 22, ${strength * 0.72})`;
      if (fp.shape === 'circle') {
        ctx.beginPath();
        ctx.ellipse(0, 0, pw * 0.54, pd * 0.54, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-pw * 0.52, -pd * 0.52, pw * 1.04, pd * 1.04);
      }

      // Tight inner dark contact core
      ctx.filter = `blur(${Math.max(4, blurPx * 0.35)}px)`;
      ctx.fillStyle = `rgba(8, 10, 16, ${strength * 0.85})`;
      if (fp.shape === 'circle') {
        ctx.beginPath();
        ctx.ellipse(0, 0, pw * 0.42, pd * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-pw * 0.45, -pd * 0.45, pw * 0.9, pd * 0.9);
      }
      ctx.restore();
    }

    const aoTex = new THREE.CanvasTexture(canvas);
    aoTex.anisotropy = 4;
    aoTex.needsUpdate = true;

    if (aoMesh) {
      scene.remove(aoMesh);
      aoMesh.geometry.dispose();
      (aoMesh.material as THREE.Material).dispose();
    }

    const aoMat = new THREE.MeshBasicMaterial({
      map: aoTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.MultiplyBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const aoGeo = new THREE.PlaneGeometry(w, d);
    aoGeo.rotateX(-Math.PI / 2);
    aoMesh = new THREE.Mesh(aoGeo, aoMat);
    aoMesh.position.set(
      (GYM_DIMS.interiorMinX + GYM_DIMS.interiorMaxX) / 2,
      0.004,
      (GYM_DIMS.interiorMinZ + GYM_DIMS.interiorMaxZ) / 2
    );
    aoMesh.renderOrder = 2;
    scene.add(aoMesh);
  };

  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.setSize(w, h);
  };

  let shadowFrameCounter = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let currentFps = 60;
  let lastPerfTime = performance.now();

  const requestShadowUpdate = () => {
    renderer.shadowMap.needsUpdate = true;
  };

  const render = () => {
    const now = performance.now();
    const dtMs = now - lastPerfTime;
    lastPerfTime = now;
    fpsAccum += dtMs;
    fpsFrames++;
    if (fpsAccum >= 500) {
      currentFps = Math.round((fpsFrames * 1000) / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    advanceReflectorFrame();
    shadowFrameCounter++;
    // Stagger shadows strictly onto odd frames (3, 9, 15...) so they NEVER collide with
    // even-frame world reflectors (0, 2, 4...) or far-throttled mirror passes (1, 7, 13...)!
    if (shadowFrameCounter % 6 === 3) {
      renderer.shadowMap.needsUpdate = true;
    }
    renderer.info.reset();
    composer.render();
  };

  return {
    renderer,
    scene,
    camera,
    composer,
    bloomPass,
    setMood: applyMood,
    getMood: () => currentMood,
    bakeFloorAO,
    requestShadowUpdate,
    getFps: () => currentFps,
    resize,
    render
  };
}
