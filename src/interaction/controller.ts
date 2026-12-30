import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GYM_DIMS, ZONE_PRESETS } from '../core/floorplan';
import { LAYER_INTERIOR_EQUIP, LAYER_NO_REFLECT } from '../core/reflectorGuard';
import type { CameraMode, ColliderBox, InteractiveItem, RoofMode } from '../core/types';

export interface InteractionCallbacks {
  onHoverChange: (item: InteractiveItem | null, screenX: number, screenY: number) => void;
  onSelectChange: (item: InteractiveItem | null) => void;
  onModeChange: (mode: CameraMode) => void;
  onRoofModeChange: (mode: RoofMode) => void;
}

export class GymController {
  public readonly controls: OrbitControls;
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private items: InteractiveItem[] = [];
  private colliders: ColliderBox[] = [];
  private worldColliders: ColliderBox[] = [];
  private walkBounds: ColliderBox = { minX: -20.2, maxX: 20.2, minZ: -16.2, maxZ: 16.2 };
  private dioramaView: { pos: THREE.Vector3; target: THREE.Vector3; maxDist: number } = {
    pos: new THREE.Vector3(27.5, 19.6, 29.8),
    target: new THREE.Vector3(0, 1.2, -0.4),
    maxDist: 64
  };
  private callbacks: InteractionCallbacks;

  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2();
  private pointerDownPos = { x: 0, y: 0 };
  private isDragging = false;
  private hoveredItem: InteractiveItem | null = null;
  private selectedItem: InteractiveItem | null = null;

  private mode: CameraMode = 'diorama';
  private roofMode: RoofMode = 'auto';
  private ceilingGroup: THREE.Object3D | null = null;
  private ceilingAlpha = 0;

  // Smooth camera transition state
  private transition: {
    active: boolean;
    elapsed: number;
    duration: number;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endTarget: THREE.Vector3;
  } = {
    active: false,
    elapsed: 0,
    duration: 0.85,
    startPos: new THREE.Vector3(),
    endPos: new THREE.Vector3(),
    startTarget: new THREE.Vector3(),
    endTarget: new THREE.Vector3()
  };

  // WASD state
  private keys = new Set<string>();
  private tmpForward = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();
  private tmpMove = new THREE.Vector3();

  // Assembly animation groups
  private assemblyGroups: { group: THREE.Object3D; order: number; targetY: number }[] = [];
  private assemblyElapsed = 0;
  private assemblyActive = true;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    callbacks: InteractionCallbacks
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.callbacks = callbacks;
    this.raycaster.layers.enable(LAYER_NO_REFLECT);
    this.raycaster.layers.enable(LAYER_INTERIOR_EQUIP);

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.75;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.minPolarAngle = 0.14;
    this.controls.minDistance = 1.6;
    this.controls.maxDistance = 64;
    this.controls.target.set(0, 1.2, -0.4);
    this.controls.update();

    // Prevent camera from dipping below interior floor or clipping above closed ceiling during indoor orbit
    if (this.camera.position.y < 0.45) {
      this.camera.position.y = 0.45;
    }
    if (this.mode !== 'diorama' && this.roofMode === 'closed') {
      const insideRoom =
        this.camera.position.x > GYM_DIMS.interiorMinX - 0.5 &&
        this.camera.position.x < GYM_DIMS.interiorMaxX + 0.5 &&
        this.camera.position.z > GYM_DIMS.interiorMinZ - 0.5 &&
        this.camera.position.z < GYM_DIMS.interiorMaxZ + 0.5;
      if (insideRoom && this.camera.position.y > GYM_DIMS.ceilingY - 0.35) {
        this.camera.position.y = GYM_DIMS.ceilingY - 0.35;
      }
    }

    this.bindEvents();
  }

  public setItems(items: InteractiveItem[]): void {
    this.items = items;
  }

  public setColliders(colliders: ColliderBox[]): void {
    this.colliders = colliders;
  }

  public setWorldNavigation(
    walkBounds: ColliderBox,
    worldColliders: ColliderBox[],
    dioramaPos: [number, number, number],
    dioramaTarget: [number, number, number],
    maxDist: number
  ): void {
    this.walkBounds = walkBounds;
    this.worldColliders = worldColliders;
    this.dioramaView.pos.set(...dioramaPos);
    this.dioramaView.target.set(...dioramaTarget);
    this.dioramaView.maxDist = maxDist;
    if (this.mode === 'diorama') {
      this.controls.maxDistance = maxDist;
    }
  }

  public setCeilingGroup(group: THREE.Object3D | null): void {
    this.ceilingGroup = group;
  }

  public registerAssembly(groups: { group: THREE.Object3D; order: number }[]): void {
    this.assemblyGroups = groups.map((g) => ({
      group: g.group,
      order: g.order,
      targetY: g.group.position.y
    }));
    // Prepare subtle initial offset for entrance animation
    for (const entry of this.assemblyGroups) {
      if (entry.order > 0) {
        entry.group.position.y = entry.targetY - 0.65;
        entry.group.scale.setScalar(0.92);
      }
    }
    this.assemblyElapsed = 0;
    this.assemblyActive = true;
  }

  public getMode(): CameraMode {
    return this.mode;
  }

  public getRoofMode(): RoofMode {
    return this.roofMode;
  }

  public getSelectedItem(): InteractiveItem | null {
    return this.selectedItem;
  }

  public setRoofMode(mode: RoofMode): void {
    this.roofMode = mode;
    this.callbacks.onRoofModeChange(mode);
  }

  public cycleRoofMode(): void {
    const order: RoofMode[] = ['auto', 'open', 'closed'];
    const idx = (order.indexOf(this.roofMode) + 1) % order.length;
    this.setRoofMode(order[idx]);
  }

  public flyTo(
    pos: THREE.Vector3,
    target: THREE.Vector3,
    nextMode: CameraMode,
    duration = 0.85
  ): void {
    this.transition.active = true;
    this.transition.elapsed = 0;
    this.transition.duration = duration;
    this.transition.startPos.copy(this.camera.position);
    this.transition.endPos.copy(pos);
    this.transition.startTarget.copy(this.controls.target);
    this.transition.endTarget.copy(target);

    if (this.mode !== nextMode) {
      this.mode = nextMode;
      this.configureControlsForMode(nextMode);
      this.callbacks.onModeChange(nextMode);
    }
  }

  public goToPreset(presetId: string): void {
    const p = ZONE_PRESETS.find((z) => z.id === presetId);
    if (!p) return;
    this.clearHover();
    if (presetId === 'diorama') {
      this.clearSelection();
      this.flyTo(this.dioramaView.pos, this.dioramaView.target, 'diorama', 0.95);
      return;
    }
    this.flyTo(
      new THREE.Vector3(...p.position),
      new THREE.Vector3(...p.target),
      p.mode,
      0.9
    );
  }

  public enterRoamMode(): void {
    this.clearHover();
    this.clearSelection();
    // If camera is high up outside, smoothly step inside near the entrance promenade
    if (this.camera.position.y > 4.2 || this.camera.position.length() > 14) {
      this.flyTo(
        new THREE.Vector3(-4.2, 1.72, 1.4),
        new THREE.Vector3(-1.5, 1.55, -2.5),
        'roam',
        0.95
      );
    } else {
      this.mode = 'roam';
      this.configureControlsForMode('roam');
      this.callbacks.onModeChange('roam');
    }
  }

  public selectItem(item: InteractiveItem, triggerQuick = true): void {
    const alreadySelected = this.selectedItem === item;
    this.clearHover();
    this.selectedItem = item;
    if (triggerQuick && item.onQuickInteract) {
      item.onQuickInteract();
    }
    this.callbacks.onSelectChange(item);
    if (!alreadySelected) {
      this.flyTo(item.focusPosition, item.focusTarget, 'focus', 0.8);
    }
  }

  public clearHover(): void {
    if (this.hoveredItem) {
      this.hoveredItem = null;
      this.domElement.style.cursor = 'grab';
      this.callbacks.onHoverChange(null, 0, 0);
    }
  }

  public clearSelection(): void {
    this.clearHover();
    if (this.selectedItem) {
      this.selectedItem = null;
      this.callbacks.onSelectChange(null);
    }
  }

  private configureControlsForMode(mode: CameraMode): void {
    if (mode === 'diorama') {
      this.controls.minDistance = 5.5;
      this.controls.maxDistance = this.dioramaView.maxDist;
      this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
      this.controls.enablePan = true;
    } else if (mode === 'focus') {
      this.controls.minDistance = 1.2;
      this.controls.maxDistance = 14;
      this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
      this.controls.enablePan = true;
    } else {
      // Roam mode: tight orbit look-around
      this.controls.minDistance = 0.2;
      this.controls.maxDistance = 8.0;
      this.controls.maxPolarAngle = Math.PI * 0.72;
      this.controls.enablePan = true;
    }
  }

  private bindEvents(): void {
    this.domElement.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.isDragging = true;
      // Cancel ongoing camera fly-to if user takes manual control
      if (this.transition.active && e.button === 0) {
        this.transition.active = false;
      }
    });

    this.domElement.addEventListener('pointermove', (e) => {
      const rect = this.domElement.getBoundingClientRect();
      this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (this.isDragging) {
        const dx = e.clientX - this.pointerDownPos.x;
        const dy = e.clientY - this.pointerDownPos.y;
        if (dx * dx + dy * dy > 25) {
          if (this.hoveredItem) {
            this.hoveredItem = null;
            this.callbacks.onHoverChange(null, e.clientX, e.clientY);
          }
          return;
        }
      }

      const hit = this.pickItem();
      if (hit !== this.hoveredItem) {
        this.hoveredItem = hit;
        this.domElement.style.cursor = hit ? 'pointer' : 'grab';
      }
      this.callbacks.onHoverChange(hit, e.clientX, e.clientY);
    });

    window.addEventListener('pointerup', (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      if (e.target !== this.domElement) return;
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (dx * dx + dy * dy > 28) return; // Was a drag, not a click

      const rect = this.domElement.getBoundingClientRect();
      this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const hit = this.pickItem();
      if (hit) {
        this.selectItem(hit, true);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const code = e.code;
      this.keys.add(code);

      if (code === 'Escape') {
        this.clearSelection();
        this.goToPreset('diorama');
      } else if (code === 'KeyH') {
        document.body.classList.toggle('cinema-mode');
      } else if (code === 'KeyR') {
        this.cycleRoofMode();
      } else if (
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        if (this.mode === 'diorama' && this.camera.position.y > 4.2) {
          this.enterRoamMode();
        } else if (this.mode !== 'roam') {
          this.mode = 'roam';
          this.configureControlsForMode('roam');
          this.callbacks.onModeChange('roam');
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
  }

  private pickItem(): InteractiveItem | null {
    if (this.items.length === 0) return null;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const roots = this.items.map((i) => i.object);
    const intersects = this.raycaster.intersectObjects(roots, true);
    if (intersects.length === 0) return null;

    let obj: THREE.Object3D | null = intersects[0].object;
    while (obj) {
      const found = this.items.find((it) => it.object === obj);
      if (found) return found;
      obj = obj.parent;
    }
    return null;
  }

  private isPositionBlocked(x: number, z: number): boolean {
    const pad = 0.34;
    // Active world outer walkable boundary
    if (
      x < this.walkBounds.minX ||
      x > this.walkBounds.maxX ||
      z < this.walkBounds.minZ ||
      z > this.walkBounds.maxZ
    ) {
      return true;
    }

    // Solid interior walls (allow passing freely through South automatic door x in [-7.55, -5.45])
    // South curtain wall z ≈ 5.2
    if (z > 4.82 && z < 5.58 && x > -10.1 && x < 10.1) {
      if (x < -7.55 || x > -5.45) return true;
    }
    // North wall z ≈ -7.0
    if (z > -7.38 && z < -6.62 && x > -10.1 && x < 10.1) return true;
    // West wall x ≈ -9.8
    if (x > -10.18 && x < -9.42 && z > -7.3 && z < 5.5) return true;
    // East glass wall x ≈ 9.8
    if (x > 9.42 && x < 10.18 && z > -7.3 && z < 5.5) return true;

    // Registered interior equipment & furniture colliders
    for (const c of this.colliders) {
      if (x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad) {
        return true;
      }
    }
    // Active exterior world colliders (buildings, parked cars, water pond, boulders)
    for (const c of this.worldColliders) {
      if (x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad) {
        return true;
      }
    }
    return false;
  }

  public update(dt: number): void {
    // 1. Staged bottom-up entrance assembly animation
    if (this.assemblyActive && this.assemblyGroups.length > 0) {
      this.assemblyElapsed += dt;
      let allDone = true;
      for (const entry of this.assemblyGroups) {
        if (entry.order === 0) continue;
        const delay = entry.order * 0.14;
        const localT = THREE.MathUtils.clamp((this.assemblyElapsed - delay) / 0.65, 0, 1);
        if (localT < 1) allDone = false;
        const eased = 1 - Math.pow(1 - localT, 3);
        entry.group.position.y = THREE.MathUtils.lerp(entry.targetY - 0.65, entry.targetY, eased);
        entry.group.scale.setScalar(THREE.MathUtils.lerp(0.92, 1.0, eased));
      }
      if (allDone) {
        this.assemblyActive = false;
      }
    }

    // 2. Smooth camera fly-to transition
    if (this.transition.active) {
      this.transition.elapsed += dt;
      const t = Math.min(1, this.transition.elapsed / this.transition.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(this.transition.startPos, this.transition.endPos, ease);
      this.controls.target.lerpVectors(this.transition.startTarget, this.transition.endTarget, ease);
      if (t >= 1) {
        this.transition.active = false;
      }
    } else if (this.mode === 'roam') {
      // 3. Collision-aware WASD interior roaming
      const fwd =
        (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
      const strafe =
        (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

      if (fwd !== 0 || strafe !== 0) {
        const speed = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 5.6 : 3.4) * dt;
        this.camera.getWorldDirection(this.tmpForward);
        this.tmpForward.y = 0;
        if (this.tmpForward.lengthSq() > 0.0001) this.tmpForward.normalize();
        this.tmpRight.crossVectors(this.tmpForward, THREE.Object3D.DEFAULT_UP).normalize();

        this.tmpMove
          .set(0, 0, 0)
          .addScaledVector(this.tmpForward, fwd * speed)
          .addScaledVector(this.tmpRight, strafe * speed);

        const nextX = this.camera.position.x + this.tmpMove.x;
        const nextZ = this.camera.position.z + this.tmpMove.z;

        let appliedX = 0;
        let appliedZ = 0;
        if (!this.isPositionBlocked(nextX, this.camera.position.z)) {
          appliedX = this.tmpMove.x;
        }
        if (!this.isPositionBlocked(this.camera.position.x + appliedX, nextZ)) {
          appliedZ = this.tmpMove.z;
        }

        this.camera.position.x += appliedX;
        this.camera.position.z += appliedZ;
        this.controls.target.x += appliedX;
        this.controls.target.z += appliedZ;

        // Keep comfortable eye height while walking inside
        const targetY = 1.72;
        const dy = (targetY - this.camera.position.y) * Math.min(1, dt * 6);
        this.camera.position.y += dy;
        this.controls.target.y += dy;
      }
    }

    this.controls.update();

    // Prevent camera from dipping below interior floor or clipping above closed ceiling during indoor orbit
    if (this.camera.position.y < 0.45) {
      this.camera.position.y = 0.45;
    }
    if (this.mode !== 'diorama' && this.roofMode === 'closed') {
      const insideRoom =
        this.camera.position.x > GYM_DIMS.interiorMinX - 0.5 &&
        this.camera.position.x < GYM_DIMS.interiorMaxX + 0.5 &&
        this.camera.position.z > GYM_DIMS.interiorMinZ - 0.5 &&
        this.camera.position.z < GYM_DIMS.interiorMaxZ + 0.5;
      if (insideRoom && this.camera.position.y > GYM_DIMS.ceilingY - 0.35) {
        this.camera.position.y = GYM_DIMS.ceilingY - 0.35;
      }
    }

    // 4. Smart architectural roof cutaway / interior ceiling visibility
    if (this.ceilingGroup) {
      let wantVisible = false;
      if (this.roofMode === 'closed') {
        wantVisible = true;
      } else if (this.roofMode === 'open') {
        wantVisible = false;
      } else {
        // Auto: show full luxury LED ceiling when camera drops inside/low, open cutaway in bird's-eye diorama view
        const insideFootprint =
          this.camera.position.x > GYM_DIMS.interiorMinX - 1.5 &&
          this.camera.position.x < GYM_DIMS.interiorMaxX + 1.5 &&
          this.camera.position.z > GYM_DIMS.interiorMinZ - 1.5 &&
          this.camera.position.z < GYM_DIMS.interiorMaxZ + 3.2;
        wantVisible = this.camera.position.y < GYM_DIMS.ceilingY + 0.35 && (insideFootprint || this.mode !== 'diorama');
      }

      const targetAlpha = wantVisible ? 1 : 0;
      this.ceilingAlpha += (targetAlpha - this.ceilingAlpha) * Math.min(1, dt * 7);
      this.ceilingGroup.visible = this.ceilingAlpha > 0.04;
      // Subtle lift as it opens
      this.ceilingGroup.position.y = (1 - this.ceilingAlpha) * 1.1;
    }
  }
}
