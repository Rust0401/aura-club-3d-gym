import * as THREE from 'three';
import { LAYOUT } from '../../core/floorplan';
import type { EquipmentControl, SceneContext } from '../../core/types';
import type { MaterialLibrary } from '../../materials/materialFactory';
import {
  createBeveledBox,
  createErgonomicPad,
  createTubeStrut,
  enableShadows
} from '../../materials/geometryHelpers';

/** Creates a frosted translucent architectural glass decal band ("AURA") */
function createFrostedDoorStripeTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(232, 238, 248, 0.34)';
  ctx.fillRect(0, 14, 512, 100);

  ctx.fillStyle = 'rgba(224, 190, 134, 0.85)';
  ctx.fillRect(0, 14, 512, 4);
  ctx.fillRect(0, 110, 512, 4);

  ctx.fillStyle = 'rgba(255, 250, 242, 0.92)';
  ctx.font = '700 44px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 65);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Creates an illuminated NFC contactless scanner pad texture */
function createNfcPadTexture(granted: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#0d1017';
  ctx.fillRect(0, 0, 256, 256);

  const accent = granted ? '#2be896' : '#e6bc7c';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  // Contactless NFC arcs
  ctx.lineWidth = 7;
  for (const r of [28, 48, 68]) {
    ctx.beginPath();
    ctx.arc(118, 128, r, -Math.PI * 0.36, Math.PI * 0.36);
    ctx.stroke();
  }
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(106, 128, 9, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f4f7fc';
  ctx.font = '700 22px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(granted ? 'ACCESS OK' : 'TAP NFC', 128, 206);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Creates the reception iPad member check-in UI texture */
function createIpadCheckinTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 360;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 360);
  grad.addColorStop(0, '#0f131f');
  grad.addColorStop(1, '#181b28');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 360);

  // Header bar
  ctx.fillStyle = 'rgba(216, 180, 124, 0.16)';
  ctx.fillRect(0, 0, 512, 58);
  ctx.fillStyle = '#e8c488';
  ctx.font = '700 22px "Segoe UI", sans-serif';
  ctx.fillText('AURA CLUB · CHECK-IN', 24, 37);

  ctx.fillStyle = '#2be896';
  ctx.font = '600 16px "Segoe UI", sans-serif';
  ctx.fillText('● LIVE 20.5°C', 376, 36);

  // Left member card
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fillRect(24, 82, 276, 246);
  ctx.strokeStyle = 'rgba(216, 180, 124, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 82, 276, 246);

  ctx.fillStyle = '#f8f3e8';
  ctx.font = '700 24px "Segoe UI", "PingFang SC", sans-serif';
  ctx.fillText('欢迎莅临 AURA', 44, 130);
  ctx.fillStyle = '#b4bccb';
  ctx.font = '500 16px "Segoe UI", "PingFang SC", sans-serif';
  ctx.fillText('黑卡会员 · 无感通行已就绪', 44, 165);
  ctx.fillText('当前在馆人数: 14 / 60', 44, 198);
  ctx.fillText('私人储物柜: #05 · #08 可用', 44, 228);

  // Gold button
  ctx.fillStyle = '#d8b47c';
  ctx.fillRect(44, 258, 224, 46);
  ctx.fillStyle = '#14161c';
  ctx.font = '700 18px "Segoe UI", "PingFang SC", sans-serif';
  ctx.fillText('扫码签到 / 蛋白特饮预约', 58, 287);

  // Right QR badge
  ctx.fillStyle = '#f7f7f9';
  ctx.fillRect(326, 98, 156, 156);
  ctx.fillStyle = '#12141a';
  const qrPattern = [
    [1, 1, 1, 0, 1, 0, 1, 1, 1],
    [1, 0, 1, 0, 0, 1, 1, 0, 1],
    [1, 1, 1, 0, 1, 0, 1, 1, 1],
    [0, 0, 0, 1, 0, 1, 0, 0, 0],
    [1, 0, 1, 1, 1, 0, 1, 1, 0],
    [0, 1, 0, 0, 1, 1, 0, 0, 1],
    [1, 1, 1, 0, 1, 0, 1, 0, 1],
    [1, 0, 1, 1, 0, 1, 0, 1, 0],
    [1, 1, 1, 0, 1, 0, 1, 1, 1]
  ];
  for (let r = 0; r < 9; r++) {
    for (let col = 0; col < 9; col++) {
      if (qrPattern[r][col]) {
        ctx.fillRect(338 + col * 14.5, 110 + r * 14.5, 12, 12);
      }
    }
  }
  ctx.fillStyle = '#d8b47c';
  ctx.font = '600 15px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MEMBER PASS', 404, 284);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Creates an illuminated locker number NFC badge texture ("01" .. "12") */
function createLockerBadgeTexture(numStr: string, highlight = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#11131a';
  ctx.fillRect(0, 0, 128, 128);

  const col = highlight ? '#2be896' : '#e4be82';
  ctx.strokeStyle = col;
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 108, 108);

  ctx.fillStyle = '#fbf6ec';
  ctx.font = '700 50px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numStr, 64, 54);

  ctx.fillStyle = col;
  ctx.font = '700 15px "Segoe UI", sans-serif';
  ctx.fillText(highlight ? 'OPEN' : 'NFC', 64, 96);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Creates a realistic procedural lathe-turned beverage bottle geometry */
function createBottleLatheGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.032, 0.0),
    new THREE.Vector2(0.035, 0.015),
    new THREE.Vector2(0.035, 0.135),
    new THREE.Vector2(0.033, 0.155),
    new THREE.Vector2(0.022, 0.185),
    new THREE.Vector2(0.015, 0.205),
    new THREE.Vector2(0.015, 0.225),
    new THREE.Vector2(0.012, 0.228)
  ];
  return new THREE.LatheGeometry(pts, 18);
}

/** Creates a sculpted luxury leather gym duffel bag for inside open lockers */
function createGymDuffelBag(materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();

  // Contoured horizontal leather duffel body
  const body = new THREE.Mesh(
    createBeveledBox(0.38, 0.2, 0.22, 0.065, 0.028),
    materials.stitchedLeather
  );
  body.position.y = 0.1;
  g.add(body);

  // End stitched circular trim piping
  const endPipingGeo = new THREE.TorusGeometry(0.082, 0.008, 8, 20);
  for (const sx of [-0.18, 0.18]) {
    const ring = new THREE.Mesh(endPipingGeo, materials.obsidianSteel);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(sx, 0.1, 0);
    g.add(ring);
  }

  // Champagne-brass top zipper rail
  const zipper = new THREE.Mesh(
    createBeveledBox(0.32, 0.014, 0.018, 0.004, 0.002),
    materials.champagneBrass
  );
  zipper.position.set(0, 0.202, 0);
  g.add(zipper);

  // Twin curved carry handles
  for (const sz of [-0.065, 0.065]) {
    const strap = createTubeStrut(
      [
        [-0.09, 0.18, sz],
        [-0.05, 0.265, sz * 0.7],
        [0.05, 0.265, sz * 0.7],
        [0.09, 0.18, sz]
      ],
      0.009,
      materials.rubberGrip,
      14,
      8
    );
    g.add(strap);
  }

  enableShadows(g, true, true);
  return g;
}

/** Creates a brushed-steel shaker bottle for lockers / water station */
function createSteelShakerBottle(materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  const bodyPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.036, 0.0),
    new THREE.Vector2(0.039, 0.02),
    new THREE.Vector2(0.043, 0.175),
    new THREE.Vector2(0.042, 0.19)
  ];
  const body = new THREE.Mesh(new THREE.LatheGeometry(bodyPts, 20), materials.brushedTitanium);
  g.add(body);

  // Matte-black grip band
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0435, 0.042, 0.055, 20),
    materials.rubberGrip
  );
  band.position.y = 0.11;
  g.add(band);

  // Sculpted matte-black flip cap + brass carry loop
  const lid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.041, 0.044, 0.044, 20),
    materials.obsidianSteel
  );
  lid.position.y = 0.21;
  g.add(lid);

  const loop = new THREE.Mesh(
    new THREE.TorusGeometry(0.018, 0.0045, 8, 16),
    materials.champagneBrass
  );
  loop.position.set(0, 0.242, 0);
  g.add(loop);

  enableShadows(g, true, true);
  return g;
}

/** Creates a rolled spa eucalyptus towel cylinder with spiral cloth ring */
function createRolledTowel(
  radius: number,
  length: number,
  towelMat: THREE.Material,
  ribbonMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 18), towelMat);
  roll.rotation.x = Math.PI / 2;
  g.add(roll);

  // Subtle folded seam band around middle
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(radius + 0.002, radius + 0.002, 0.022, 18),
    ribbonMat
  );
  band.rotation.x = Math.PI / 2;
  g.add(band);

  return g;
}

/** Creates a sculpted luxury bar stool (stitched leather + champagne brass) */
function createLuxuryBarStool(materials: MaterialLibrary): THREE.Group {
  const g = new THREE.Group();
  const seatY = 0.67;

  // 4 slender tapered splayed champagne-brass legs
  const legAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
  for (const ang of legAngles) {
    const leg = createTubeStrut(
      [
        [Math.cos(ang) * 0.23, 0.01, Math.sin(ang) * 0.23],
        [Math.cos(ang) * 0.185, seatY * 0.5, Math.sin(ang) * 0.185],
        [Math.cos(ang) * 0.14, seatY - 0.02, Math.sin(ang) * 0.14]
      ],
      0.011,
      materials.champagneBrass,
      10,
      8
    );
    g.add(leg);

    // Non-slip dark foot glide
    const glide = new THREE.Mesh(
      new THREE.CylinderGeometry(0.013, 0.015, 0.016, 12),
      materials.rubberGrip
    );
    glide.position.set(Math.cos(ang) * 0.23, 0.008, Math.sin(ang) * 0.23);
    g.add(glide);
  }

  // Circular champagne-brass footrest hoop
  const footrest = new THREE.Mesh(
    new THREE.TorusGeometry(0.205, 0.009, 10, 28),
    materials.champagneBrass
  );
  footrest.rotation.x = Math.PI / 2;
  footrest.position.y = 0.24;
  g.add(footrest);

  // Under-seat obsidian support ring
  const seatPlate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.14, 0.024, 20),
    materials.obsidianSteel
  );
  seatPlate.position.y = seatY - 0.012;
  g.add(seatPlate);

  // Upholstered stitched-leather seat cushion
  const cushion = createErgonomicPad(0.39, 0.072, 0.38, materials.stitchedLeather);
  cushion.position.y = seatY + 0.035;
  g.add(cushion);

  // Curved champagne-brass backrest support brackets + sculpted low lumbar bolster (facing -X toward bar)
  for (const sz of [-0.11, 0.11]) {
    const post = createTubeStrut(
      [
        [0.13, seatY, sz],
        [0.19, seatY + 0.09, sz * 1.15],
        [0.185, seatY + 0.22, sz * 1.15]
      ],
      0.0095,
      materials.champagneBrass,
      12,
      8
    );
    g.add(post);
  }

  const backrest = new THREE.Mesh(
    createBeveledBox(0.068, 0.155, 0.36, 0.03, 0.016),
    materials.stitchedLeather
  );
  backrest.position.set(0.18, seatY + 0.225, 0);
  backrest.rotation.z = -0.14;
  g.add(backrest);

  enableShadows(g, true, true);
  return g;
}

export function buildLounge(ctx: SceneContext): void {
  const { scene, materials, audio } = ctx;

  const loungeGroup = new THREE.Group();
  loungeGroup.name = 'AuraEntranceAndLounge';

  // Shared clean spa towel materials
  const whiteTowelMat = new THREE.MeshStandardMaterial({
    color: '#ebe8e0',
    roughness: 0.9,
    metalness: 0.02
  });
  const sageTowelBandMat = new THREE.MeshStandardMaterial({
    color: '#768c7a',
    roughness: 0.78,
    metalness: 0.04
  });

  // =========================================================================
  // 1. AUTOMATIC DOUBLE SLIDING GLASS DOOR (LAYOUT.autoDoor)
  // =========================================================================
  {
    const doorGroup = new THREE.Group();
    doorGroup.position.set(LAYOUT.autoDoor.x, 0, LAYOUT.autoDoor.z);

    // Overhead motorized track carrier bar + presence sensor pod
    const railBar = new THREE.Mesh(
      createBeveledBox(2.62, 0.068, 0.088, 0.008, 0.004),
      materials.obsidianSteel
    );
    railBar.position.set(0, 2.845, -0.048);
    doorGroup.add(railBar);

    const sensorPod = new THREE.Mesh(
      createBeveledBox(0.28, 0.048, 0.052, 0.012, 0.006),
      materials.matteBlackMetal
    );
    sensorPod.position.set(0, 2.95, 0.092);
    doorGroup.add(sensorPod);

    const sensorLedMat = materials.ledAmber.clone();
    const sensorLed = new THREE.Mesh(
      createBeveledBox(0.065, 0.012, 0.014, 0.003, 0.002),
      sensorLedMat
    );
    sensorLed.position.set(0, 2.948, 0.118);
    doorGroup.add(sensorLed);

    const frostedTex = createFrostedDoorStripeTexture('A U R A');
    const frostedMat = new THREE.MeshStandardMaterial({
      map: frostedTex,
      transparent: true,
      roughness: 0.35,
      metalness: 0.08,
      depthWrite: false
    });

    const leafW = 1.295;
    const leafH = 2.81;
    const leafClosedOffset = leafW / 2; // ±0.6475
    const slideTravel = 1.12;

    const buildSlidingLeaf = (side: -1 | 1): THREE.Group => {
      const leaf = new THREE.Group();
      leaf.position.set(side * leafClosedOffset, 0, -0.045);

      const frameT = 0.042;
      const frameD = 0.038;

      // Top & bottom slim black aluminum rails
      const railTop = new THREE.Mesh(
        createBeveledBox(leafW, frameT, frameD, 0.004, 0.003),
        materials.obsidianSteel
      );
      railTop.position.y = leafH - frameT / 2;
      leaf.add(railTop);

      const railBot = new THREE.Mesh(
        createBeveledBox(leafW, frameT * 1.4, frameD, 0.004, 0.003),
        materials.obsidianSteel
      );
      railBot.position.y = frameT * 0.7;
      leaf.add(railBot);

      // Left & right slim stiles
      const stileGeo = createBeveledBox(frameT, leafH, frameD, 0.004, 0.003);
      for (const sx of [-1, 1]) {
        const stile = new THREE.Mesh(stileGeo, materials.obsidianSteel);
        stile.position.set(sx * (leafW / 2 - frameT / 2), leafH / 2, 0);
        leaf.add(stile);
      }

      // Meeting-edge soft rubber astragal seal
      const seal = new THREE.Mesh(
        createBeveledBox(0.012, leafH - 0.04, 0.022, 0.002, 0.002),
        materials.rubberGrip
      );
      seal.position.set(-side * (leafW / 2 + 0.002), leafH / 2, 0);
      leaf.add(seal);

      // Clear tempered glass pane
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(leafW - frameT * 2, leafH - frameT * 2.4, 0.014),
        materials.curtainGlass
      );
      glass.position.y = leafH / 2 + 0.01;
      leaf.add(glass);

      // Frosted AURA architectural stripe
      const stripeGeo = new THREE.PlaneGeometry(leafW - frameT * 2.1, 0.24);
      const stripeFront = new THREE.Mesh(stripeGeo, frostedMat);
      stripeFront.position.set(0, 1.32, 0.009);
      leaf.add(stripeFront);
      const stripeBack = new THREE.Mesh(stripeGeo, frostedMat);
      stripeBack.rotation.y = Math.PI;
      stripeBack.position.set(0, 1.32, -0.009);
      leaf.add(stripeBack);

      // Brushed champagne-brass vertical pull handles (both exterior +Z and interior -Z sides)
      const handleX = -side * (leafW / 2 - 0.12);
      for (const sz of [-1, 1]) {
        const handle = createTubeStrut(
          [
            [handleX, 0.94, sz * 0.014],
            [handleX, 0.94, sz * 0.068],
            [handleX, 1.54, sz * 0.068],
            [handleX, 1.54, sz * 0.014]
          ],
          0.013,
          materials.champagneBrass,
          16,
          10
        );
        leaf.add(handle);
      }

      // Twin brushed-titanium overhead roller hanger carriages
      for (const cx of [-0.36, 0.36]) {
        const carriage = new THREE.Mesh(
          createBeveledBox(0.08, 0.055, 0.056, 0.006, 0.003),
          materials.brushedTitanium
        );
        carriage.position.set(cx, leafH + 0.018, 0);
        leaf.add(carriage);
      }

      return leaf;
    };

    const leftLeaf = buildSlidingLeaf(-1);
    const rightLeaf = buildSlidingLeaf(1);
    doorGroup.add(leftLeaf, rightLeaf);
    loungeGroup.add(doorGroup);

    let isOpen = false;
    let autoClose = true;
    let openProgress = 0;
    let autoCloseTimer = 0;

    const setDoorOpen = (next: boolean) => {
      if (isOpen === next) return;
      isOpen = next;
      autoCloseTimer = next ? 5.5 : 0;
      audio.playWhoosh(next ? 540 : 420, 0.34);
    };

    ctx.registerAO({
      x: LAYOUT.autoDoor.x,
      z: LAYOUT.autoDoor.z - 0.05,
      w: 2.6,
      d: 0.28,
      strength: 0.34,
      blur: 10
    });

    ctx.registerInteractive({
      id: 'auto-door',
      name: '全自动双开感应玻璃门',
      zone: '入口玄关',
      description: '超白钢化玻璃与香槟金拉手，红外感应平滑双开。',
      object: doorGroup,
      focusPosition: new THREE.Vector3(-6.5, 1.72, 7.75),
      focusTarget: new THREE.Vector3(-6.5, 1.42, 5.15),
      getControls: (): EquipmentControl[] => [
        {
          type: 'toggle',
          key: 'open',
          label: '开启自动门',
          activeLabel: '关闭自动门',
          value: isOpen
        },
        {
          type: 'toggle',
          key: 'autoClose',
          label: '自动闭门: 关',
          activeLabel: '自动闭门: 开',
          value: autoClose
        }
      ],
      onControlChange: (key, val) => {
        if (key === 'open') setDoorOpen(Boolean(val));
        if (key === 'autoClose') {
          autoClose = Boolean(val);
          if (autoClose && isOpen) autoCloseTimer = 5.5;
          audio.playBeep(760, 0.06);
        }
      },
      onQuickInteract: () => setDoorOpen(!isOpen),
      update: (dt) => {
        if (isOpen && autoClose) {
          autoCloseTimer -= dt;
          if (autoCloseTimer <= 0) {
            setDoorOpen(false);
          }
        }
        const target = isOpen ? 1 : 0;
        openProgress += (target - openProgress) * Math.min(1, dt * 5.2);
        leftLeaf.position.x = -leafClosedOffset - openProgress * slideTravel;
        rightLeaf.position.x = leafClosedOffset + openProgress * slideTravel;

        // Sensor indicator switches to bright emerald when open/moving
        const active = openProgress > 0.08 || isOpen;
        sensorLedMat.emissive.set(active ? '#2be896' : '#f2b262');
        sensorLedMat.color.set(active ? '#c9ffe6' : '#ffe4b8');
      }
    });
  }

  // =========================================================================
  // 2. SMART GLASS TURNSTILE GATE (LAYOUT.turnstile)
  // =========================================================================
  {
    const gateGroup = new THREE.Group();
    gateGroup.position.set(LAYOUT.turnstile.x, 0, LAYOUT.turnstile.z);
    gateGroup.rotation.y = LAYOUT.turnstile.rotY;

    const pedestalX = 0.86; // West at world -7.36, East at world -5.64
    const pedW = 0.22;
    const pedH = 0.96;
    const pedD = 1.24;

    const nfcStandbyTex = createNfcPadTexture(false);
    const nfcGrantedTex = createNfcPadTexture(true);
    const nfcPadMat = new THREE.MeshStandardMaterial({
      map: nfcStandbyTex,
      emissiveMap: nfcStandbyTex,
      emissive: new THREE.Color('#ffcf84'),
      emissiveIntensity: 1.15,
      roughness: 0.16,
      metalness: 0.12
    });
    const statusBarMat = materials.ledAmber.clone();

    const buildPedestal = (side: -1 | 1): THREE.Group => {
      const p = new THREE.Group();
      p.position.x = side * pedestalX;

      // Sculpted beveled obsidian-steel main body
      const body = new THREE.Mesh(
        createBeveledBox(pedW, pedH - 0.06, pedD - 0.22, 0.03, 0.012),
        materials.obsidianSteel
      );
      body.position.y = (pedH - 0.06) / 2 + 0.04;
      p.add(body);

      // Rounded front & rear nose columns (gives aerodynamic luxury Speedlane silhouette)
      const noseGeo = new THREE.CylinderGeometry(pedW / 2, pedW / 2, pedH - 0.06, 20);
      for (const sz of [-1, 1]) {
        const nose = new THREE.Mesh(noseGeo, materials.obsidianSteel);
        nose.position.set(0, (pedH - 0.06) / 2 + 0.04, sz * (pedD / 2 - 0.11));
        p.add(nose);
      }

      // Recessed matte floor plinth with brass trim
      const foot = new THREE.Mesh(
        createBeveledBox(pedW + 0.03, 0.045, pedD + 0.02, 0.09, 0.008),
        materials.matteBlackMetal
      );
      foot.position.y = 0.0225;
      p.add(foot);

      // Brushed-titanium sculpted side cladding panels
      const sidePanelGeo = createBeveledBox(0.016, pedH - 0.22, pedD - 0.34, 0.018, 0.004);
      for (const sx of [-1, 1]) {
        const panel = new THREE.Mesh(sidePanelGeo, materials.brushedTitanium);
        panel.position.set(sx * (pedW / 2 + 0.004), pedH * 0.5, 0);
        p.add(panel);
      }

      // Polished smoked-glass top deck
      const topDeck = new THREE.Mesh(
        createBeveledBox(pedW - 0.02, 0.028, pedD - 0.06, 0.08, 0.006),
        materials.matteBlackMetal
      );
      topDeck.position.y = pedH - 0.005;
      p.add(topDeck);

      // Angled NFC contactless scanner reader on guest-facing (+Z) nose
      const nfcBezel = new THREE.Mesh(
        createBeveledBox(0.145, 0.024, 0.145, 0.025, 0.005),
        materials.champagneBrass
      );
      nfcBezel.position.set(0, pedH + 0.004, pedD / 2 - 0.19);
      nfcBezel.rotation.x = 0.22;
      p.add(nfcBezel);

      const nfcFace = new THREE.Mesh(new THREE.PlaneGeometry(0.125, 0.125), nfcPadMat);
      nfcFace.rotation.x = -Math.PI / 2 + 0.22;
      nfcFace.position.set(0, pedH + 0.018, pedD / 2 - 0.188);
      p.add(nfcFace);

      // Vertical glowing LED status indicator strip along front nose
      const statusLed = new THREE.Mesh(
        createBeveledBox(0.026, 0.34, 0.016, 0.006, 0.003),
        statusBarMat
      );
      statusLed.position.set(0, 0.62, pedD / 2 + 0.004);
      p.add(statusLed);

      // Brushed-titanium pivot collar inside aisle face
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.72, 16),
        materials.brushedTitanium
      );
      collar.position.set(-side * (pedW / 2 + 0.012), 0.56, 0);
      p.add(collar);

      return p;
    };

    gateGroup.add(buildPedestal(-1), buildPedestal(1));

    // Dual sculpted smoked-glass swinging wings (hinge pivots at inner pedestal edge)
    const buildWing = (side: -1 | 1): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(side * (pedestalX - pedW / 2 - 0.012), 0.56, 0);

      const wingW = 0.71;
      const wingH = 0.72;
      const wingShape = new THREE.Shape();
      // Rounded sculptural glass wing profile extending inward toward center (x = 0)
      const dir = -side;
      wingShape.moveTo(0, -wingH / 2);
      wingShape.lineTo(dir * (wingW - 0.09), -wingH / 2);
      wingShape.quadraticCurveTo(dir * wingW, -wingH / 2, dir * wingW, -wingH / 2 + 0.09);
      wingShape.lineTo(dir * wingW, wingH / 2 - 0.12);
      wingShape.quadraticCurveTo(dir * wingW, wingH / 2, dir * (wingW - 0.12), wingH / 2);
      wingShape.lineTo(0, wingH / 2);
      wingShape.closePath();

      const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
        depth: 0.016,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2
      });
      wingGeo.translate(0, 0, -0.008);

      const glassMesh = new THREE.Mesh(wingGeo, materials.smokedGlass);
      pivot.add(glassMesh);

      // Champagne-brass clamp brackets at hinge
      for (const cy of [-0.22, 0.22]) {
        const clamp = new THREE.Mesh(
          createBeveledBox(0.08, 0.06, 0.036, 0.006, 0.004),
          materials.champagneBrass
        );
        clamp.position.set(dir * 0.032, cy, 0);
        pivot.add(clamp);
      }

      // Slim champagne-brass leading-edge accent strip
      const leadTrim = new THREE.Mesh(
        createBeveledBox(0.012, wingH - 0.22, 0.022, 0.003, 0.002),
        materials.champagneBrass
      );
      leadTrim.position.set(dir * wingW, 0, 0);
      pivot.add(leadTrim);

      return pivot;
    };

    const leftWingPivot = buildWing(-1);
    const rightWingPivot = buildWing(1);
    gateGroup.add(leftWingPivot, rightWingPivot);

    // Sleek low smoked-glass divider panel linking east pedestal (world x = -5.6) to reception desk (world x = -4.9)
    const dividerW = 0.72;
    const dividerLocalX = 0.9 + dividerW / 2; // world x ≈ -5.24
    const dividerShoe = new THREE.Mesh(
      createBeveledBox(dividerW, 0.065, 0.072, 0.006, 0.004),
      materials.obsidianSteel
    );
    dividerShoe.position.set(dividerLocalX, 0.0325, 0);
    gateGroup.add(dividerShoe);

    const dividerGlass = new THREE.Mesh(
      new THREE.BoxGeometry(dividerW - 0.02, 0.86, 0.018),
      materials.smokedGlass
    );
    dividerGlass.position.set(dividerLocalX, 0.49, 0);
    gateGroup.add(dividerGlass);

    const dividerCap = new THREE.Mesh(
      createBeveledBox(dividerW + 0.01, 0.028, 0.038, 0.006, 0.004),
      materials.champagneBrass
    );
    dividerCap.position.set(dividerLocalX, 0.93, 0);
    gateGroup.add(dividerCap);

    enableShadows(gateGroup, true, true);
    loungeGroup.add(gateGroup);

    // Colliders on the 2 pedestals + glass divider (central passage stays wide open!)
    ctx.registerCollider({
      minX: LAYOUT.turnstile.x - pedestalX - 0.14,
      maxX: LAYOUT.turnstile.x - pedestalX + 0.14,
      minZ: LAYOUT.turnstile.z - pedD / 2,
      maxZ: LAYOUT.turnstile.z + pedD / 2
    });
    ctx.registerCollider({
      minX: LAYOUT.turnstile.x + pedestalX - 0.14,
      maxX: LAYOUT.turnstile.x + pedestalX + 0.14,
      minZ: LAYOUT.turnstile.z - pedD / 2,
      maxZ: LAYOUT.turnstile.z + pedD / 2
    });
    ctx.registerCollider({
      minX: -5.62,
      maxX: -4.88,
      minZ: LAYOUT.turnstile.z - 0.08,
      maxZ: LAYOUT.turnstile.z + 0.08
    });

    ctx.registerAO({
      x: LAYOUT.turnstile.x - pedestalX,
      z: LAYOUT.turnstile.z,
      w: 0.36,
      d: 1.38,
      strength: 0.62
    });
    ctx.registerAO({
      x: LAYOUT.turnstile.x + pedestalX,
      z: LAYOUT.turnstile.z,
      w: 0.36,
      d: 1.38,
      strength: 0.62
    });
    ctx.registerAO({
      x: -5.24,
      z: LAYOUT.turnstile.z,
      w: 0.78,
      d: 0.22,
      strength: 0.45
    });

    let holdOpen = false;
    let swipeTimer = 0;
    let wingProgress = 0;
    let currentlyGranted = false;

    const triggerSwipe = () => {
      swipeTimer = 4.0;
      audio.playDoubleBeep(784, 1174.66);
      audio.playWhoosh(620, 0.24);
    };

    ctx.registerInteractive({
      id: 'turnstile-gate',
      name: '智能 NFC 翼闸通道',
      zone: '入口玄关',
      description: '黑曜石拉丝钛金属机身配烟熏玻璃摆翼，刷卡后自动开闸并在 4 秒后闭合。',
      object: gateGroup,
      focusPosition: new THREE.Vector3(-6.5, 1.56, 5.05),
      focusTarget: new THREE.Vector3(-6.5, 0.85, 3.05),
      getControls: (): EquipmentControl[] => [
        { type: 'action', key: 'swipe', label: 'NFC 刷卡通行', primary: true },
        {
          type: 'toggle',
          key: 'holdOpen',
          label: '常开模式: 关',
          activeLabel: '常开模式: 开',
          value: holdOpen
        }
      ],
      onControlChange: (key, val) => {
        if (key === 'swipe') triggerSwipe();
        if (key === 'holdOpen') {
          holdOpen = Boolean(val);
          audio.playWhoosh(holdOpen ? 600 : 420, 0.25);
        }
      },
      onQuickInteract: () => triggerSwipe(),
      update: (dt) => {
        if (swipeTimer > 0) {
          swipeTimer = Math.max(0, swipeTimer - dt);
        }
        const wantOpen = holdOpen || swipeTimer > 0;
        const target = wantOpen ? 1 : 0;
        wingProgress += (target - wingProgress) * Math.min(1, dt * 6.5);

        const maxRad = THREE.MathUtils.degToRad(75);
        // Swing smoothly forward toward -Z (into the gym!)
        leftWingPivot.rotation.y = wingProgress * maxRad;
        rightWingPivot.rotation.y = -wingProgress * maxRad;

        if (wantOpen !== currentlyGranted) {
          currentlyGranted = wantOpen;
          const tex = wantOpen ? nfcGrantedTex : nfcStandbyTex;
          nfcPadMat.map = tex;
          nfcPadMat.emissiveMap = tex;
          nfcPadMat.emissive.set(wantOpen ? '#2be896' : '#ffcf84');
          nfcPadMat.needsUpdate = true;
          statusBarMat.emissive.set(wantOpen ? '#2be896' : '#f2b262');
          statusBarMat.color.set(wantOpen ? '#c9ffe6' : '#ffe4b8');
        }
      }
    });
  }

  // =========================================================================
  // 3. SCULPTED MARBLE & FLUTED WALNUT RECEPTION DESK + ESPRESSO / PROTEIN BAR
  //    (LAYOUT.receptionDesk)
  // =========================================================================
  {
    const deskGroup = new THREE.Group();
    deskGroup.position.set(LAYOUT.receptionDesk.x, 0, LAYOUT.receptionDesk.z);
    deskGroup.rotation.y = LAYOUT.receptionDesk.rotY;

    // L-shaped architectural footprint:
    // Front main wing: x ∈ [-0.72, +1.28], z ∈ [-0.24, +0.42]
    // East protein bar return: x ∈ [+0.56, +1.28], z ∈ [-0.66, +0.42]

    // Recessed obsidian shadow toe-kick + warm ambient under-desk LED glow
    const toeFront = new THREE.Mesh(
      createBeveledBox(1.88, 0.1, 0.56, 0.03, 0.008),
      materials.matteBlackMetal
    );
    toeFront.position.set(0.28, 0.05, 0.09);
    deskGroup.add(toeFront);

    const toeReturn = new THREE.Mesh(
      createBeveledBox(0.62, 0.1, 0.98, 0.03, 0.008),
      materials.matteBlackMetal
    );
    toeReturn.position.set(0.92, 0.05, -0.12);
    deskGroup.add(toeReturn);

    // Warm under-counter LED toe-kick strips
    const toeLedFront = new THREE.Mesh(
      createBeveledBox(1.9, 0.02, 0.022, 0.004, 0.002),
      materials.ledAmber
    );
    toeLedFront.position.set(0.28, 0.088, 0.375);
    deskGroup.add(toeLedFront);

    const toeLedEast = new THREE.Mesh(
      createBeveledBox(0.022, 0.02, 0.98, 0.004, 0.002),
      materials.ledAmber
    );
    toeLedEast.position.set(1.235, 0.088, -0.12);
    deskGroup.add(toeLedEast);

    // Inner smoked-walnut structural cabinet carcass
    const carcassFront = new THREE.Mesh(
      createBeveledBox(1.94, 0.84, 0.62, 0.024, 0.008),
      materials.obsidianSteel
    );
    carcassFront.position.set(0.28, 0.52, 0.09);
    deskGroup.add(carcassFront);

    const carcassReturn = new THREE.Mesh(
      createBeveledBox(0.68, 0.84, 1.04, 0.024, 0.008),
      materials.obsidianSteel
    );
    carcassReturn.position.set(0.92, 0.52, -0.12);
    deskGroup.add(carcassReturn);

    // Fluted Smoked Walnut vertical architectural ribs wrapping guest-facing sides (InstancedMesh)
    const ribGeo = new THREE.CylinderGeometry(0.017, 0.017, 0.82, 10);
    const ribPositions: [number, number][] = [];
    // South front face (z = 0.405, x from -0.68 to 1.24)
    for (let rx = -0.68; rx <= 1.245; rx += 0.042) {
      ribPositions.push([rx, 0.405]);
    }
    // East protein-bar face (x = 1.265, z from -0.62 to 0.38)
    for (let rz = -0.62; rz <= 0.385; rz += 0.042) {
      ribPositions.push([1.265, rz]);
    }
    // West return edge (x = -0.695, z from -0.20 to 0.38)
    for (let rz = -0.2; rz <= 0.385; rz += 0.042) {
      ribPositions.push([-0.695, rz]);
    }

    const ribsMesh = new THREE.InstancedMesh(ribGeo, materials.smokedWalnut, ribPositions.length);
    const ribDummy = new THREE.Object3D();
    ribPositions.forEach(([rx, rz], idx) => {
      ribDummy.position.set(rx, 0.52, rz);
      ribDummy.updateMatrix();
      ribsMesh.setMatrixAt(idx, ribDummy.matrix);
    });
    ribsMesh.instanceMatrix.needsUpdate = true;
    ribsMesh.castShadow = true;
    ribsMesh.receiveShadow = true;
    deskGroup.add(ribsMesh);

    // Champagne-brass architectural shadow reveal trim below marble slab
    const brassCollarFront = new THREE.Mesh(
      createBeveledBox(2.04, 0.022, 0.72, 0.02, 0.004),
      materials.champagneBrass
    );
    brassCollarFront.position.set(0.28, 0.945, 0.12);
    deskGroup.add(brassCollarFront);

    const brassCollarReturn = new THREE.Mesh(
      createBeveledBox(0.76, 0.022, 1.12, 0.02, 0.004),
      materials.champagneBrass
    );
    brassCollarReturn.position.set(0.96, 0.945, -0.1);
    deskGroup.add(brassCollarReturn);

    // Cantilevered Nero Marquina Dark Marble L-shaped countertop (top surface y = 1.015)
    const marbleFront = new THREE.Mesh(
      createBeveledBox(2.14, 0.064, 0.84, 0.036, 0.012),
      materials.darkMarble
    );
    marbleFront.position.set(0.3, 0.985, 0.16);
    deskGroup.add(marbleFront);

    const marbleReturn = new THREE.Mesh(
      createBeveledBox(0.88, 0.064, 1.22, 0.036, 0.012),
      materials.darkMarble
    );
    marbleReturn.position.set(1.0, 0.985, -0.06);
    deskGroup.add(marbleReturn);

    // Raised sculptural dark marble check-in ledge on west half (top y = 1.155)
    const riserBase = new THREE.Mesh(
      createBeveledBox(1.02, 0.11, 0.24, 0.014, 0.006),
      materials.obsidianSteel
    );
    riserBase.position.set(-0.22, 1.068, 0.34);
    deskGroup.add(riserBase);

    const marbleLedge = new THREE.Mesh(
      createBeveledBox(1.12, 0.044, 0.34, 0.026, 0.01),
      materials.darkMarble
    );
    marbleLedge.position.set(-0.22, 1.135, 0.35);
    deskGroup.add(marbleLedge);

    // --- GLOWING ANGLED IPAD CHECK-IN SCREEN ---
    const ipadGroup = new THREE.Group();
    ipadGroup.position.set(-0.08, 1.155, 0.34);
    ipadGroup.rotation.y = 0.12;

    const ipadBase = new THREE.Mesh(
      createBeveledBox(0.14, 0.014, 0.12, 0.015, 0.004),
      materials.obsidianSteel
    );
    ipadBase.position.y = 0.007;
    ipadGroup.add(ipadBase);

    const ipadStem = createTubeStrut(
      [
        [0, 0.01, -0.02],
        [0, 0.09, -0.04],
        [0, 0.14, -0.015]
      ],
      0.012,
      materials.brushedTitanium,
      10,
      8
    );
    ipadGroup.add(ipadStem);

    const ipadBody = new THREE.Group();
    ipadBody.position.set(0, 0.155, 0.01);
    ipadBody.rotation.x = -0.52;

    const tabletChassis = new THREE.Mesh(
      createBeveledBox(0.275, 0.195, 0.012, 0.016, 0.003),
      materials.obsidianSteel
    );
    ipadBody.add(tabletChassis);

    const ipadTex = createIpadCheckinTexture();
    const ipadScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.252, 0.174),
      new THREE.MeshStandardMaterial({
        map: ipadTex,
        emissiveMap: ipadTex,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 0.9,
        roughness: 0.12,
        metalness: 0.08
      })
    );
    ipadScreen.position.z = 0.007;
    ipadBody.add(ipadScreen);
    ipadGroup.add(ipadBody);
    deskGroup.add(ipadGroup);

    // --- SCULPTED BRASS ARCHITECTURAL DESK LAMP ---
    const lampGroup = new THREE.Group();
    lampGroup.position.set(-0.6, 1.155, 0.34);

    const lampBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.078, 0.024, 22),
      materials.champagneBrass
    );
    lampBase.position.y = 0.012;
    lampGroup.add(lampBase);

    const lampNeck = createTubeStrut(
      [
        [0, 0.02, 0],
        [-0.02, 0.22, -0.02],
        [0.04, 0.38, 0.02],
        [0.09, 0.35, 0.05]
      ],
      0.0085,
      materials.champagneBrass,
      18,
      10
    );
    lampGroup.add(lampNeck);

    // Closed double-walled spun-brass dome profile (solid from both outside and underside)
    const shadeProfile = [
      new THREE.Vector2(0.012, 0.07),
      new THREE.Vector2(0.042, 0.062),
      new THREE.Vector2(0.076, 0.03),
      new THREE.Vector2(0.091, 0.0),
      new THREE.Vector2(0.098, 0.0),
      new THREE.Vector2(0.084, 0.035),
      new THREE.Vector2(0.048, 0.07),
      new THREE.Vector2(0.014, 0.078)
    ];
    const shade = new THREE.Mesh(
      new THREE.LatheGeometry(shadeProfile, 24),
      materials.champagneBrass
    );
    shade.position.set(0.095, 0.285, 0.055);
    shade.rotation.z = -0.18;
    lampGroup.add(shade);

    const lampBulbMat = materials.ledWarm.clone();
    const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 12), lampBulbMat);
    lampBulb.position.set(0.098, 0.3, 0.055);
    lampGroup.add(lampBulb);

    const deskLampLight = new THREE.PointLight('#ffd292', 2.4, 3.2, 1.8);
    deskLampLight.position.set(0.11, 0.24, 0.07);
    lampGroup.add(deskLampLight);
    deskGroup.add(lampGroup);

    // --- COMMERCIAL MATTE-BLACK ESPRESSO / PROTEIN SHAKER MACHINE ---
    const machineGroup = new THREE.Group();
    machineGroup.position.set(0.84, 1.015, -0.18);
    machineGroup.rotation.y = Math.PI / 2; // Faces +X toward the bar stools!

    const machBody = new THREE.Mesh(
      createBeveledBox(0.46, 0.38, 0.34, 0.022, 0.01),
      materials.matteBlackMetal
    );
    machBody.position.set(0, 0.19, -0.04);
    machineGroup.add(machBody);

    // Upper chrome brew head overhang
    const machHead = new THREE.Mesh(
      createBeveledBox(0.44, 0.12, 0.18, 0.016, 0.008),
      materials.obsidianSteel
    );
    machHead.position.set(0, 0.32, 0.16);
    machineGroup.add(machHead);

    // Top stainless cup-warmer rail
    const railPts: [number, number, number][] = [
      [-0.2, 0.415, -0.18],
      [-0.2, 0.415, 0.18],
      [0.2, 0.415, 0.18],
      [0.2, 0.415, -0.18]
    ];
    machineGroup.add(createTubeStrut(railPts, 0.006, materials.chromePolished, 20, 8));

    // Brushed stainless drip tray
    const dripTray = new THREE.Mesh(
      createBeveledBox(0.44, 0.036, 0.16, 0.01, 0.004),
      materials.brushedTitanium
    );
    dripTray.position.set(0, 0.018, 0.17);
    machineGroup.add(dripTray);

    // Chrome portafilter + walnut grip handle
    const groupCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.038, 0.048, 18),
      materials.chromePolished
    );
    groupCollar.position.set(-0.04, 0.24, 0.18);
    machineGroup.add(groupCollar);

    const pfHandle = createTubeStrut(
      [
        [-0.04, 0.23, 0.21],
        [-0.04, 0.215, 0.31]
      ],
      0.013,
      materials.smokedWalnut,
      8,
      8
    );
    machineGroup.add(pfHandle);

    // Articulated stainless steam wand
    const steamWand = createTubeStrut(
      [
        [0.14, 0.26, 0.16],
        [0.16, 0.18, 0.21],
        [0.15, 0.11, 0.22]
      ],
      0.0055,
      materials.chromePolished,
      12,
      8
    );
    machineGroup.add(steamWand);

    // Glowing brew status ring around brew head dial
    const brewRingMat = materials.ledAmber.clone();
    const brewRing = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.0055, 8, 22), brewRingMat);
    brewRing.position.set(-0.04, 0.325, 0.254);
    machineGroup.add(brewRing);

    // Matte-black ceramic AURA protein espresso tumbler sitting on drip tray
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.031, 0.105, 18),
      materials.obsidianSteel
    );
    cup.position.set(-0.04, 0.088, 0.18);
    machineGroup.add(cup);

    const cupBrassRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.038, 0.003, 8, 20),
      materials.champagneBrass
    );
    cupBrassRim.rotation.x = Math.PI / 2;
    cupBrassRim.position.set(-0.04, 0.14, 0.18);
    machineGroup.add(cupBrassRim);

    // Animated coffee/protein crema fill disc inside tumbler
    const liquidFill = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.032, 0.008, 16),
      new THREE.MeshStandardMaterial({ color: '#c4864b', roughness: 0.25, metalness: 0.05 })
    );
    liquidFill.position.set(-0.04, 0.06, 0.18);
    machineGroup.add(liquidFill);

    // Animated espresso pouring stream
    const brewStream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0045, 0.0035, 0.13, 10),
      new THREE.MeshStandardMaterial({
        color: '#a86532',
        emissive: '#6e3c14',
        emissiveIntensity: 0.5,
        roughness: 0.2
      })
    );
    brewStream.position.set(-0.04, 0.17, 0.18);
    brewStream.visible = false;
    machineGroup.add(brewStream);

    // Rising translucent steam particles (8 soft puffs)
    const steamMat = new THREE.MeshBasicMaterial({
      color: '#fff6ea',
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });
    const steamPuffs: { mesh: THREE.Mesh; phase: number; mat: THREE.MeshBasicMaterial }[] = [];
    const puffGeo = new THREE.SphereGeometry(0.022, 10, 8);
    for (let i = 0; i < 8; i++) {
      const m = steamMat.clone();
      const puff = new THREE.Mesh(puffGeo, m);
      puff.visible = false;
      machineGroup.add(puff);
      steamPuffs.push({ mesh: puff, phase: i / 8, mat: m });
    }

    deskGroup.add(machineGroup);

    // --- 2 LUXURY STITCHED-LEATHER & CHAMPAGNE-BRASS BAR STOOLS ---
    const stool1 = createLuxuryBarStool(materials);
    stool1.position.set(1.66, 0, -0.32);
    deskGroup.add(stool1);

    const stool2 = createLuxuryBarStool(materials);
    stool2.position.set(1.66, 0, 0.26);
    deskGroup.add(stool2);

    enableShadows(deskGroup, true, true);
    loungeGroup.add(deskGroup);

    // Colliders & AO footprints for reception desk & bar stools
    ctx.registerCollider({
      minX: LAYOUT.receptionDesk.x - 0.78,
      maxX: LAYOUT.receptionDesk.x + 1.44,
      minZ: LAYOUT.receptionDesk.z - 0.68,
      maxZ: LAYOUT.receptionDesk.z + 0.58
    });
    ctx.registerCollider({
      minX: LAYOUT.receptionDesk.x + 1.42,
      maxX: LAYOUT.receptionDesk.x + 1.94,
      minZ: LAYOUT.receptionDesk.z - 0.58,
      maxZ: LAYOUT.receptionDesk.z + 0.52
    });
    ctx.registerAO({
      x: LAYOUT.receptionDesk.x + 0.3,
      z: LAYOUT.receptionDesk.z + 0.12,
      w: 2.25,
      d: 0.92,
      strength: 0.68,
      blur: 18
    });
    ctx.registerAO({
      x: LAYOUT.receptionDesk.x + 0.96,
      z: LAYOUT.receptionDesk.z - 0.12,
      w: 0.96,
      d: 1.28,
      strength: 0.64,
      blur: 16
    });
    ctx.registerAO({
      x: LAYOUT.receptionDesk.x + 1.66,
      z: LAYOUT.receptionDesk.z - 0.32,
      w: 0.52,
      d: 0.52,
      shape: 'circle',
      strength: 0.52
    });
    ctx.registerAO({
      x: LAYOUT.receptionDesk.x + 1.66,
      z: LAYOUT.receptionDesk.z + 0.26,
      w: 0.52,
      d: 0.52,
      shape: 'circle',
      strength: 0.52
    });

    let lampOn = true;
    let brewRemaining = 0;
    const brewDuration = 3.6;

    const startBrew = () => {
      brewRemaining = brewDuration;
      audio.playBeep(880, 0.08);
      audio.playWhoosh(760, 0.42);
    };

    const setLamp = (on: boolean) => {
      lampOn = on;
      deskLampLight.intensity = on ? 2.4 : 0;
      lampBulbMat.emissiveIntensity = on ? 2.3 : 0.06;
      audio.playPinClick();
    };

    ctx.registerInteractive({
      id: 'reception-desk',
      name: '大理石胡桃木前台 & 蛋白特饮吧',
      zone: '入口接待区',
      description: '竖纹烟熏胡桃木与黑金花大理石 L 型吧台，配备自助签到平板与商用蛋白意式萃饮机。',
      object: deskGroup,
      focusPosition: new THREE.Vector3(-2.15, 1.62, 4.65),
      focusTarget: new THREE.Vector3(-3.75, 1.05, 2.82),
      getControls: (): EquipmentControl[] => [
        { type: 'action', key: 'brew', label: '冲调蛋白特饮', primary: true },
        {
          type: 'toggle',
          key: 'lamp',
          label: '台灯: 关',
          activeLabel: '台灯: 开',
          value: lampOn
        }
      ],
      onControlChange: (key, val) => {
        if (key === 'brew') startBrew();
        if (key === 'lamp') setLamp(Boolean(val));
      },
      onQuickInteract: () => startBrew(),
      update: (dt, elapsed) => {
        if (brewRemaining > 0) {
          const prev = brewRemaining;
          brewRemaining = Math.max(0, brewRemaining - dt);
          const prog = 1 - brewRemaining / brewDuration;

          // Pulsing emerald-amber brew ring
          const pulse = 1.6 + Math.sin(elapsed * 14) * 0.9;
          brewRingMat.emissive.set('#2be896');
          brewRingMat.emissiveIntensity = pulse;

          // Pouring stream & rising liquid level
          brewStream.visible = prog < 0.85;
          brewStream.scale.set(
            1 + Math.sin(elapsed * 28) * 0.12,
            1,
            1 + Math.cos(elapsed * 28) * 0.12
          );
          liquidFill.position.y = THREE.MathUtils.lerp(0.055, 0.128, Math.min(1, prog / 0.85));

          // Rising steam clouds
          for (const sp of steamPuffs) {
            sp.mesh.visible = true;
            const cyc = (elapsed * 0.72 + sp.phase) % 1;
            sp.mesh.position.set(
              -0.04 + Math.sin(elapsed * 3.5 + sp.phase * 12) * 0.025,
              0.145 + cyc * 0.28,
              0.18 + Math.cos(elapsed * 2.8 + sp.phase * 10) * 0.022
            );
            const sc = 0.45 + cyc * 1.4;
            sp.mesh.scale.setScalar(sc);
            sp.mat.opacity = Math.sin(cyc * Math.PI) * 0.46;
          }

          if (prev > 0 && brewRemaining === 0) {
            audio.playDoubleBeep(880, 1318.5);
          }
        } else {
          brewRingMat.emissive.set('#f2b262');
          brewRingMat.emissiveIntensity = 1.4;
          brewStream.visible = false;
          for (const sp of steamPuffs) {
            sp.mesh.visible = false;
          }
        }
      }
    });
  }

  // =========================================================================
  // 4. CHILLED GLASS PROTEIN BEVERAGE COOLER (LAYOUT.proteinCooler)
  // =========================================================================
  {
    const coolerGroup = new THREE.Group();
    coolerGroup.position.set(LAYOUT.proteinCooler.x, 0, LAYOUT.proteinCooler.z);
    coolerGroup.rotation.y = LAYOUT.proteinCooler.rotY;

    const cw = 1.06;
    const ch = 2.04;
    const cd = 0.66;
    const wallT = 0.055;

    // Lower compressor plinth with slatted ventilation grille
    const lowerBase = new THREE.Mesh(
      createBeveledBox(cw, 0.28, cd, 0.02, 0.008),
      materials.matteBlackMetal
    );
    lowerBase.position.y = 0.14;
    coolerGroup.add(lowerBase);

    for (let i = 0; i < 4; i++) {
      const vent = new THREE.Mesh(
        createBeveledBox(cw - 0.16, 0.016, 0.014, 0.003, 0.002),
        materials.obsidianSteel
      );
      vent.position.set(0, 0.08 + i * 0.038, cd / 2 + 0.004);
      coolerGroup.add(vent);
    }

    // Hollow insulated cabinet shell (back, left, right, top header)
    const backWall = new THREE.Mesh(
      createBeveledBox(cw, ch - 0.26, wallT, 0.014, 0.006),
      materials.matteBlackMetal
    );
    backWall.position.set(0, 0.26 + (ch - 0.26) / 2, -cd / 2 + wallT / 2);
    coolerGroup.add(backWall);

    // Brushed metallic refrigerated inner back liner
    const liner = new THREE.Mesh(
      new THREE.PlaneGeometry(cw - wallT * 2.1, 1.54),
      materials.brushedTitanium
    );
    liner.position.set(0, 1.06, -cd / 2 + wallT + 0.005);
    coolerGroup.add(liner);

    const sideWallGeo = createBeveledBox(wallT, ch - 0.26, cd, 0.014, 0.006);
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(sideWallGeo, materials.matteBlackMetal);
      side.position.set(sx * (cw / 2 - wallT / 2), 0.26 + (ch - 0.26) / 2, 0);
      coolerGroup.add(side);
    }

    // Upper refrigeration fascia housing + crisp digital "4.0°C" readout
    const topCap = new THREE.Mesh(
      createBeveledBox(cw, 0.22, cd, 0.02, 0.008),
      materials.obsidianSteel
    );
    topCap.position.set(0, ch - 0.11, 0);
    coolerGroup.add(topCap);

    const readoutTex = materials.createSignTexture('4.0°C  ·  CHILLED', 'PROTEIN · ELECTROLYTES · COLD PRESS', {
      w: 512,
      h: 128,
      bg: '#0c121c',
      fg: '#b8e8ff',
      accent: '#2be896'
    });
    const readoutFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.86, 0.145),
      new THREE.MeshStandardMaterial({
        map: readoutTex,
        emissiveMap: readoutTex,
        emissive: new THREE.Color('#9ad8ff'),
        emissiveIntensity: 0.9,
        roughness: 0.15
      })
    );
    readoutFace.position.set(0, ch - 0.11, cd / 2 + 0.005);
    coolerGroup.add(readoutFace);

    // Interior twin vertical cool LED strips illuminating all bottles
    const ledStripGeo = createBeveledBox(0.018, 1.5, 0.018, 0.003, 0.002);
    for (const sx of [-1, 1]) {
      const led = new THREE.Mesh(ledStripGeo, materials.ledCool);
      led.position.set(sx * (cw / 2 - wallT - 0.016), 1.06, cd / 2 - 0.075);
      coolerGroup.add(led);
    }

    // 4 Tempered Glass Shelves stocked with 36 procedural lathe-turned beverage bottles!
    const shelfYs = [0.46, 0.82, 1.18, 1.54];
    const bottleGeo = createBottleLatheGeometry();
    const capGeo = new THREE.CylinderGeometry(0.0165, 0.0165, 0.022, 14);
    const shelfMats = [
      new THREE.MeshPhysicalMaterial({ color: '#d8c298', roughness: 0.28, metalness: 0.04, clearcoat: 0.6 }), // Vanilla protein
      new THREE.MeshPhysicalMaterial({ color: '#2b88dc', roughness: 0.16, metalness: 0.05, clearcoat: 0.9 }), // Glacier electrolyte
      new THREE.MeshPhysicalMaterial({ color: '#e8762c', roughness: 0.18, metalness: 0.04, clearcoat: 0.85 }), // Citrus cold press
      new THREE.MeshPhysicalMaterial({ color: '#2ea868', roughness: 0.18, metalness: 0.04, clearcoat: 0.85 }) // Matcha green juice
    ];

    const capPositions: [number, number, number][] = [];
    const bottleDummy = new THREE.Object3D();

    shelfYs.forEach((sy, sIdx) => {
      const shelfGlass = new THREE.Mesh(
        new THREE.BoxGeometry(cw - wallT * 2.2, 0.012, cd - 0.16),
        materials.curtainGlass
      );
      shelfGlass.position.set(0, sy, -0.02);
      coolerGroup.add(shelfGlass);

      const frontRail = new THREE.Mesh(
        createBeveledBox(cw - wallT * 2.1, 0.024, 0.016, 0.003, 0.002),
        materials.brushedTitanium
      );
      frontRail.position.set(0, sy + 0.006, cd / 2 - 0.095);
      coolerGroup.add(frontRail);

      // 9 bottles per shelf (5 front row + 4 staggered back row) = 36 bottles total
      const shelfBottles: [number, number][] = [];
      for (let i = 0; i < 5; i++) {
        shelfBottles.push([-0.34 + i * 0.17, 0.1]);
      }
      for (let i = 0; i < 4; i++) {
        shelfBottles.push([-0.255 + i * 0.17, -0.08]);
      }

      const inst = new THREE.InstancedMesh(bottleGeo, shelfMats[sIdx], shelfBottles.length);
      shelfBottles.forEach(([bx, bz], bIdx) => {
        bottleDummy.position.set(bx, sy + 0.008, bz);
        bottleDummy.rotation.set(0, bIdx * 0.7, 0);
        bottleDummy.scale.set(1, 0.94 + (sIdx % 2) * 0.08, 1);
        bottleDummy.updateMatrix();
        inst.setMatrixAt(bIdx, bottleDummy.matrix);
        capPositions.push([bx, sy + 0.008 + 0.222 * (0.94 + (sIdx % 2) * 0.08), bz]);
      });
      inst.instanceMatrix.needsUpdate = true;
      coolerGroup.add(inst);
    });

    const capsMesh = new THREE.InstancedMesh(capGeo, materials.obsidianSteel, capPositions.length);
    capPositions.forEach(([cx, cy, cz], i) => {
      bottleDummy.position.set(cx, cy, cz);
      bottleDummy.rotation.set(0, 0, 0);
      bottleDummy.scale.set(1, 1, 1);
      bottleDummy.updateMatrix();
      capsMesh.setMatrixAt(i, bottleDummy.matrix);
    });
    capsMesh.instanceMatrix.needsUpdate = true;
    coolerGroup.add(capsMesh);

    // Hinged Glass Cooler Door (pivots cleanly at RIGHT jamb x = +cw/2 - 0.028 so it opens away from espresso bar!)
    const doorPivot = new THREE.Group();
    doorPivot.position.set(cw / 2 - 0.028, 1.06, cd / 2 + 0.01);

    const doorW = cw - 0.056;
    const doorH = 1.54;
    const dFrame = 0.045;

    const dTop = new THREE.Mesh(
      createBeveledBox(doorW, dFrame, 0.036, 0.006, 0.004),
      materials.obsidianSteel
    );
    dTop.position.set(-doorW / 2, doorH / 2 - dFrame / 2, 0);
    doorPivot.add(dTop);

    const dBot = new THREE.Mesh(
      createBeveledBox(doorW, dFrame, 0.036, 0.006, 0.004),
      materials.obsidianSteel
    );
    dBot.position.set(-doorW / 2, -doorH / 2 + dFrame / 2, 0);
    doorPivot.add(dBot);

    const dStileGeo = createBeveledBox(dFrame, doorH, 0.036, 0.006, 0.004);
    const dLeft = new THREE.Mesh(dStileGeo, materials.obsidianSteel);
    dLeft.position.set(-doorW + dFrame / 2, 0, 0);
    doorPivot.add(dLeft);

    const dRight = new THREE.Mesh(dStileGeo, materials.obsidianSteel);
    dRight.position.set(-dFrame / 2, 0, 0);
    doorPivot.add(dRight);

    const dGlass = new THREE.Mesh(
      new THREE.BoxGeometry(doorW - dFrame * 2, doorH - dFrame * 2, 0.014),
      materials.curtainGlass
    );
    dGlass.position.set(-doorW / 2, 0, 0);
    doorPivot.add(dGlass);

    // Sculpted tall polished chrome handle on left stile
    const handle = createTubeStrut(
      [
        [-doorW + 0.024, -0.34, 0.016],
        [-doorW + 0.024, -0.34, 0.072],
        [-doorW + 0.024, 0.34, 0.072],
        [-doorW + 0.024, 0.34, 0.016]
      ],
      0.012,
      materials.chromePolished,
      16,
      10
    );
    doorPivot.add(handle);

    coolerGroup.add(doorPivot);
    enableShadows(coolerGroup, true, true);
    loungeGroup.add(coolerGroup);

    ctx.registerCollider({
      minX: LAYOUT.proteinCooler.x - cw / 2 - 0.04,
      maxX: LAYOUT.proteinCooler.x + cw / 2 + 0.04,
      minZ: LAYOUT.proteinCooler.z - cd / 2 - 0.04,
      maxZ: LAYOUT.proteinCooler.z + cd / 2 + 0.06
    });
    ctx.registerAO({
      x: LAYOUT.proteinCooler.x,
      z: LAYOUT.proteinCooler.z,
      w: cw + 0.14,
      d: cd + 0.14,
      strength: 0.65,
      blur: 16
    });

    let doorOpen = false;
    let doorAngle = 0;

    const toggleCoolerDoor = (open: boolean) => {
      if (doorOpen === open) return;
      doorOpen = open;
      audio.playWhoosh(open ? 490 : 390, 0.3);
    };

    ctx.registerInteractive({
      id: 'protein-cooler',
      name: '4.0°C 智能蛋白冷饮柜',
      zone: '入口接待区',
      description: '四层陈列 36 瓶冷压果蔬汁、电解质饮品与低糖蛋白饮，玻璃柜门支持 95° 顺滑开启。',
      object: coolerGroup,
      focusPosition: new THREE.Vector3(-2.65, 1.44, 1.92),
      focusTarget: new THREE.Vector3(-4.2, 1.08, 0.85),
      getControls: (): EquipmentControl[] => [
        {
          type: 'toggle',
          key: 'door',
          label: '打开冷饮柜门',
          activeLabel: '关闭冷饮柜门',
          value: doorOpen
        }
      ],
      onControlChange: (key, val) => {
        if (key === 'door') toggleCoolerDoor(Boolean(val));
      },
      onQuickInteract: () => toggleCoolerDoor(!doorOpen),
      update: (dt) => {
        const targetRad = doorOpen ? THREE.MathUtils.degToRad(88) : 0;
        doorAngle += (targetRad - doorAngle) * Math.min(1, dt * 5.8);
        doorPivot.rotation.y = doorAngle;
      }
    });
  }

  // =========================================================================
  // 5. SMART WALNUT LOCKER WALL (LAYOUT.lockerWall — 12 Lockers, #05 & #08 Open!)
  // =========================================================================
  {
    const lockerGroup = new THREE.Group();
    lockerGroup.position.set(LAYOUT.lockerWall.x, 0, LAYOUT.lockerWall.z);
    lockerGroup.rotation.y = LAYOUT.lockerWall.rotY; // Local +Z → World +X; Local +X → World -Z

    const cols = 6;
    const rows = 2;
    const bayW = 0.6;
    const bayH = 1.04;
    const totalW = cols * bayW + 0.1; // 3.70m → spans world z ∈ [0.70, 4.40]
    const totalD = 0.56;
    const plinthH = 0.14;
    const totalH = plinthH + rows * bayH + 0.1; // 2.32m

    // Recessed obsidian plinth base + subtle warm floor grazing LED strip
    const lockerPlinth = new THREE.Mesh(
      createBeveledBox(totalW - 0.04, plinthH, totalD - 0.08, 0.014, 0.006),
      materials.matteBlackMetal
    );
    lockerPlinth.position.set(0, plinthH / 2, -0.02);
    lockerGroup.add(lockerPlinth);

    const plinthLed = new THREE.Mesh(
      createBeveledBox(totalW - 0.12, 0.018, 0.02, 0.003, 0.002),
      materials.ledAmber
    );
    plinthLed.position.set(0, 0.128, totalD / 2 - 0.055);
    lockerGroup.add(plinthLed);

    // Outer architectural matte-black surround frame (top, bottom deck, left, right, back)
    const backPanel = new THREE.Mesh(
      createBeveledBox(totalW, totalH - plinthH, 0.036, 0.01, 0.005),
      materials.matteBlackMetal
    );
    backPanel.position.set(0, plinthH + (totalH - plinthH) / 2, -totalD / 2 + 0.018);
    lockerGroup.add(backPanel);

    const topCap = new THREE.Mesh(
      createBeveledBox(totalW + 0.02, 0.06, totalD + 0.02, 0.012, 0.006),
      materials.obsidianSteel
    );
    topCap.position.set(0, totalH - 0.03, 0);
    lockerGroup.add(topCap);

    const bottomDeck = new THREE.Mesh(
      createBeveledBox(totalW, 0.04, totalD, 0.01, 0.005),
      materials.obsidianSteel
    );
    bottomDeck.position.set(0, plinthH + 0.02, 0);
    lockerGroup.add(bottomDeck);

    // Vertical divider partitions between all 6 columns
    const divGeo = createBeveledBox(0.024, rows * bayH + 0.04, totalD - 0.03, 0.004, 0.003);
    for (let c = 0; c <= cols; c++) {
      const xPos = -totalW / 2 + 0.05 + c * bayW;
      const div = new THREE.Mesh(divGeo, materials.matteBlackMetal);
      div.position.set(xPos, plinthH + 0.04 + (rows * bayH) / 2, -0.01);
      lockerGroup.add(div);
    }

    // Horizontal middle shelf separating top & bottom rows
    const midShelf = new THREE.Mesh(
      createBeveledBox(totalW - 0.06, 0.026, totalD - 0.05, 0.004, 0.002),
      materials.matteBlackMetal
    );
    midShelf.position.set(0, plinthH + 0.04 + bayH, -0.015);
    lockerGroup.add(midShelf);

    // Interactive hinged door pivots for #05 (top row, col index 4) and #08 (bottom row, col index 1)
    let pivot05!: THREE.Group;
    let pivot08!: THREE.Group;
    let innerLight05!: THREE.MeshStandardMaterial;
    let innerLight08!: THREE.MeshStandardMaterial;
    let badgeMat05!: THREE.MeshStandardMaterial;
    let badgeMat08!: THREE.MeshStandardMaterial;
    const badge05ClosedTex = createLockerBadgeTexture('05', false);
    const badge05OpenTex = createLockerBadgeTexture('05', true);
    const badge08ClosedTex = createLockerBadgeTexture('08', false);
    const badge08OpenTex = createLockerBadgeTexture('08', true);

    const doorThick = 0.026;
    const doorGeo = createBeveledBox(bayW - 0.022, bayH - 0.024, doorThick, 0.008, 0.004);
    const pullGeo = createBeveledBox(0.018, 0.16, 0.016, 0.003, 0.002);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // Numbering: top row 01..06, bottom row 07..12
        const num = (r === 0 ? 1 : 7) + c;
        const numStr = String(num).padStart(2, '0');
        const bayCX = -totalW / 2 + 0.05 + (c + 0.5) * bayW;
        const bayBottomY = plinthH + 0.04 + (r === 0 ? bayH : 0);
        const bayCY = bayBottomY + bayH / 2;

        const isInteractiveDoor = num === 5 || num === 8;

        // Build flush smoked-walnut door assembly (either pivoted or fixed)
        const doorLeaf = new THREE.Group();
        const leafOffsetX = isInteractiveDoor ? bayW / 2 - 0.011 : 0;

        const panel = new THREE.Mesh(doorGeo, materials.smokedWalnut);
        panel.position.set(leafOffsetX, 0, 0);
        doorLeaf.add(panel);

        // Recessed matte-black vertical finger pull channel on right edge
        const pull = new THREE.Mesh(pullGeo, materials.obsidianSteel);
        pull.position.set(leafOffsetX + bayW / 2 - 0.052, -0.05, doorThick / 2 + 0.004);
        doorLeaf.add(pull);

        // Glowing NFC number badge
        const badgeTex =
          num === 5 ? badge05ClosedTex : num === 8 ? badge08ClosedTex : createLockerBadgeTexture(numStr, false);
        const badgeFrame = new THREE.Mesh(
          createBeveledBox(0.088, 0.088, 0.01, 0.01, 0.003),
          materials.champagneBrass
        );
        badgeFrame.position.set(leafOffsetX + bayW / 2 - 0.115, 0.24, doorThick / 2 + 0.003);
        doorLeaf.add(badgeFrame);

        const badgeFaceMat = new THREE.MeshStandardMaterial({
          map: badgeTex,
          emissiveMap: badgeTex,
          emissive: new THREE.Color('#ffdfb0'),
          emissiveIntensity: 0.9,
          roughness: 0.2
        });
        if (num === 5) badgeMat05 = badgeFaceMat;
        if (num === 8) badgeMat08 = badgeFaceMat;
        const badgeFace = new THREE.Mesh(new THREE.PlaneGeometry(0.078, 0.078), badgeFaceMat);
        badgeFace.position.set(leafOffsetX + bayW / 2 - 0.115, 0.24, doorThick / 2 + 0.009);
        doorLeaf.add(badgeFace);

        if (isInteractiveDoor) {
          // Hinge at left edge of bay
          const hingePivot = new THREE.Group();
          hingePivot.position.set(bayCX - bayW / 2 + 0.011, bayCY, totalD / 2 - doorThick / 2);
          hingePivot.add(doorLeaf);
          lockerGroup.add(hingePivot);

          // Interior cubby shelf + warm LED strip + luxury personal gym items inside!
          const innerShelf = new THREE.Mesh(
            createBeveledBox(bayW - 0.04, 0.02, totalD - 0.12, 0.003, 0.002),
            materials.smokedWalnut
          );
          innerShelf.position.set(bayCX, bayBottomY + 0.68, -0.02);
          lockerGroup.add(innerShelf);

          const innerLedMat = materials.ledWarm.clone();
          innerLedMat.emissiveIntensity = 0.25;
          const innerLed = new THREE.Mesh(
            createBeveledBox(bayW - 0.14, 0.014, 0.02, 0.003, 0.002),
            innerLedMat
          );
          innerLed.position.set(bayCX, bayBottomY + bayH - 0.03, 0.14);
          lockerGroup.add(innerLed);

          if (num === 5) {
            pivot05 = hingePivot;
            innerLight05 = innerLedMat;

            // Sculpted leather gym duffel bag on floor of #05
            const duffel = createGymDuffelBag(materials);
            duffel.position.set(bayCX - 0.04, bayBottomY + 0.014, -0.02);
            duffel.rotation.y = 0.12;
            lockerGroup.add(duffel);

            // Brushed steel shaker bottle next to duffel
            const shaker = createSteelShakerBottle(materials);
            shaker.position.set(bayCX + 0.19, bayBottomY + 0.014, 0.08);
            lockerGroup.add(shaker);

            // Two neatly rolled white towels on upper shelf
            for (const tx of [-0.09, 0.09]) {
              const towel = createRolledTowel(0.056, 0.26, whiteTowelMat, sageTowelBandMat);
              towel.position.set(bayCX + tx, bayBottomY + 0.745, 0.02);
              lockerGroup.add(towel);
            }
          } else {
            pivot08 = hingePivot;
            innerLight08 = innerLedMat;

            // Gym duffel + shaker + stacked rolled white towels inside #08
            const duffel = createGymDuffelBag(materials);
            duffel.position.set(bayCX + 0.02, bayBottomY + 0.014, -0.02);
            duffel.rotation.y = -0.14;
            lockerGroup.add(duffel);

            // Pyramid of 3 rolled white spa towels on upper shelf
            const towelPositions: [number, number][] = [
              [-0.075, 0.742],
              [0.075, 0.742],
              [0.0, 0.835]
            ];
            for (const [tx, ty] of towelPositions) {
              const towel = createRolledTowel(0.054, 0.26, whiteTowelMat, sageTowelBandMat);
              towel.position.set(bayCX + tx, bayBottomY + ty, 0.02);
              lockerGroup.add(towel);
            }

            const shaker = createSteelShakerBottle(materials);
            shaker.position.set(bayCX - 0.19, bayBottomY + 0.692, 0.06);
            lockerGroup.add(shaker);
          }
        } else {
          doorLeaf.position.set(bayCX, bayCY, totalD / 2 - doorThick / 2);
          lockerGroup.add(doorLeaf);
        }
      }
    }

    enableShadows(lockerGroup, true, true);
    loungeGroup.add(lockerGroup);

    ctx.registerCollider({
      minX: LAYOUT.lockerWall.x - totalD / 2 - 0.06,
      maxX: LAYOUT.lockerWall.x + totalD / 2 + 0.06,
      minZ: LAYOUT.lockerWall.z - totalW / 2 - 0.02,
      maxZ: LAYOUT.lockerWall.z + totalW / 2 + 0.02
    });
    ctx.registerAO({
      x: LAYOUT.lockerWall.x,
      z: LAYOUT.lockerWall.z,
      w: totalD + 0.18,
      d: totalW + 0.16,
      strength: 0.66,
      blur: 18
    });

    let open05 = false;
    let open08 = false;
    let angle05 = 0;
    let angle08 = 0;

    const setLocker05 = (next: boolean) => {
      if (open05 === next) return;
      open05 = next;
      const tex = next ? badge05OpenTex : badge05ClosedTex;
      badgeMat05.map = tex;
      badgeMat05.emissiveMap = tex;
      badgeMat05.emissive.set(next ? '#2be896' : '#ffdfb0');
      badgeMat05.needsUpdate = true;
      audio.playPinClick();
      audio.playWhoosh(next ? 460 : 370, 0.24);
    };

    const setLocker08 = (next: boolean) => {
      if (open08 === next) return;
      open08 = next;
      const tex = next ? badge08OpenTex : badge08ClosedTex;
      badgeMat08.map = tex;
      badgeMat08.emissiveMap = tex;
      badgeMat08.emissive.set(next ? '#2be896' : '#ffdfb0');
      badgeMat08.needsUpdate = true;
      audio.playPinClick();
      audio.playWhoosh(next ? 460 : 370, 0.24);
    };

    ctx.registerInteractive({
      id: 'locker-wall',
      name: '智能胡桃木 NFC 储物柜墙',
      zone: '更衣补给区',
      description: '12 组嵌入式烟熏胡桃木电子感应储物柜，点击开启 #05 / #08 查看内置皮质训练包、毛巾与摇摇杯。',
      object: lockerGroup,
      focusPosition: new THREE.Vector3(-7.75, 1.5, 2.25),
      focusTarget: new THREE.Vector3(-9.32, 1.24, 2.55),
      getControls: (): EquipmentControl[] => [
        {
          type: 'toggle',
          key: 'locker05',
          label: '开启 #05 储物柜',
          activeLabel: '关闭 #05 储物柜',
          value: open05
        },
        {
          type: 'toggle',
          key: 'locker08',
          label: '开启 #08 储物柜',
          activeLabel: '关闭 #08 储物柜',
          value: open08
        }
      ],
      onControlChange: (key, val) => {
        if (key === 'locker05') setLocker05(Boolean(val));
        if (key === 'locker08') setLocker08(Boolean(val));
      },
      onQuickInteract: () => {
        if (!open05 && !open08) {
          setLocker05(true);
          setLocker08(true);
        } else {
          setLocker05(false);
          setLocker08(false);
        }
      },
      update: (dt) => {
        const target05 = open05 ? -THREE.MathUtils.degToRad(102) : 0;
        const target08 = open08 ? -THREE.MathUtils.degToRad(102) : 0;
        angle05 += (target05 - angle05) * Math.min(1, dt * 6.0);
        angle08 += (target08 - angle08) * Math.min(1, dt * 6.0);
        pivot05.rotation.y = angle05;
        pivot08.rotation.y = angle08;

        innerLight05.emissiveIntensity = open05 ? 2.4 : 0.15;
        innerLight08.emissiveIntensity = open08 ? 2.4 : 0.15;
      }
    });
  }

  // =========================================================================
  // 6. FILTERED H2O REFILL & CHILLED TOWEL STATION (LAYOUT.waterStation)
  // =========================================================================
  {
    const waterGroup = new THREE.Group();
    waterGroup.position.set(LAYOUT.waterStation.x, 0, LAYOUT.waterStation.z);
    waterGroup.rotation.y = LAYOUT.waterStation.rotY; // Faces +X

    const sw = 1.24;
    const sh = 2.32;
    const sd = 0.44;

    // Sculpted obsidian-steel & walnut architectural wall station housing
    const baseCabinet = new THREE.Mesh(
      createBeveledBox(sw, 0.88, sd, 0.018, 0.008),
      materials.obsidianSteel
    );
    baseCabinet.position.y = 0.44;
    waterGroup.add(baseCabinet);

    // Lower used-towel drop chute with champagne-brass trim
    const dropSlot = new THREE.Mesh(
      createBeveledBox(0.36, 0.13, 0.024, 0.016, 0.004),
      materials.matteBlackMetal
    );
    dropSlot.position.set(0.28, 0.64, sd / 2 + 0.004);
    waterGroup.add(dropSlot);

    const dropTrim = new THREE.Mesh(
      createBeveledBox(0.39, 0.16, 0.012, 0.018, 0.003),
      materials.champagneBrass
    );
    dropTrim.position.set(0.28, 0.64, sd / 2);
    waterGroup.add(dropTrim);

    // Upper framed surround
    const upperBack = new THREE.Mesh(
      createBeveledBox(sw, sh - 0.88, 0.08, 0.014, 0.006),
      materials.obsidianSteel
    );
    upperBack.position.set(0, 0.88 + (sh - 0.88) / 2, -sd / 2 + 0.04);
    waterGroup.add(upperBack);

    const sideFrameGeo = createBeveledBox(0.065, sh - 0.88, sd, 0.012, 0.006);
    for (const sx of [-1, 1]) {
      const sf = new THREE.Mesh(sideFrameGeo, materials.obsidianSteel);
      sf.position.set(sx * (sw / 2 - 0.0325), 0.88 + (sh - 0.88) / 2, 0);
      waterGroup.add(sf);
    }
    const midDivider = new THREE.Mesh(
      createBeveledBox(0.045, sh - 0.88, sd - 0.04, 0.008, 0.004),
      materials.obsidianSteel
    );
    midDivider.position.set(0.02, 0.88 + (sh - 0.88) / 2, -0.01);
    waterGroup.add(midDivider);

    const headerCap = new THREE.Mesh(
      createBeveledBox(sw + 0.02, 0.16, sd + 0.02, 0.014, 0.006),
      materials.obsidianSteel
    );
    headerCap.position.set(0, sh - 0.08, 0);
    waterGroup.add(headerCap);

    // --- LEFT BAY: BRUSHED STEEL FILTERED H2O BOTTLE FILLER NICHE ---
    const fillerCX = -0.3;
    const fillerBack = new THREE.Mesh(
      createBeveledBox(0.54, 1.24, 0.028, 0.008, 0.004),
      materials.brushedTitanium
    );
    fillerBack.position.set(fillerCX, 1.52, -0.13);
    waterGroup.add(fillerBack);

    // Digital chilled water & bottle-saved readout
    const h2oTex = materials.createSignTexture('H2O  ·  5.0°C', 'TRIPLE FILTERED · CHILLED', {
      w: 512,
      h: 140,
      bg: '#0c1522',
      fg: '#b8eaff',
      accent: '#4cd6ff'
    });
    const h2oDisplay = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.13),
      new THREE.MeshStandardMaterial({
        map: h2oTex,
        emissiveMap: h2oTex,
        emissive: new THREE.Color('#80d4ff'),
        emissiveIntensity: 0.9,
        roughness: 0.15
      })
    );
    h2oDisplay.position.set(fillerCX, 1.92, -0.11);
    waterGroup.add(h2oDisplay);

    // Perforated brushed-steel drip tray deck
    const dripDeck = new THREE.Mesh(
      createBeveledBox(0.52, 0.045, 0.3, 0.01, 0.004),
      materials.brushedTitanium
    );
    dripDeck.position.set(fillerCX, 0.905, 0.02);
    waterGroup.add(dripDeck);

    // Curved swan-neck stainless water dispenser nozzle
    const spout = createTubeStrut(
      [
        [fillerCX, 1.66, -0.11],
        [fillerCX, 1.68, 0.02],
        [fillerCX, 1.56, 0.05]
      ],
      0.013,
      materials.chromePolished,
      14,
      10
    );
    waterGroup.add(spout);

    const nozzleTip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.013, 0.036, 14),
      materials.champagneBrass
    );
    nozzleTip.position.set(fillerCX, 1.545, 0.05);
    waterGroup.add(nozzleTip);

    // Cool LED alcove top strip
    const alcoveLedMat = materials.ledCool.clone();
    const alcoveLed = new THREE.Mesh(
      createBeveledBox(0.48, 0.018, 0.026, 0.003, 0.002),
      alcoveLedMat
    );
    alcoveLed.position.set(fillerCX, 2.13, 0.04);
    waterGroup.add(alcoveLed);

    // Reusable insulated gym water bottle resting on drip tray beneath nozzle
    const refillBottle = createSteelShakerBottle(materials);
    refillBottle.position.set(fillerCX, 0.928, 0.05);
    waterGroup.add(refillBottle);

    // Animated sparkling glowing filtered water stream + splash ring!
    const streamMat = new THREE.MeshPhysicalMaterial({
      color: '#a8ecff',
      emissive: '#38c8ff',
      emissiveIntensity: 1.6,
      transparent: true,
      opacity: 0.82,
      roughness: 0.06,
      transmission: 0.4,
      toneMapped: false
    });
    const waterStream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0065, 0.009, 0.38, 12),
      streamMat
    );
    waterStream.position.set(fillerCX, 1.35, 0.05);
    waterStream.visible = false;
    waterGroup.add(waterStream);

    const splashRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.024, 0.0045, 8, 18),
      streamMat
    );
    splashRing.rotation.x = Math.PI / 2;
    splashRing.position.set(fillerCX, 1.17, 0.05);
    splashRing.visible = false;
    waterGroup.add(splashRing);

    // --- RIGHT BAY: WARM BACKLIT TIMBER CUBBIES WITH CHILLED EUCALYPTUS TOWELS ---
    const cubbyCX = 0.31;
    const cubbyW = 0.5;
    const cubbyBack = new THREE.Mesh(
      createBeveledBox(cubbyW, 1.24, 0.024, 0.006, 0.003),
      materials.smokedWalnut
    );
    cubbyBack.position.set(cubbyCX, 1.52, -0.13);
    waterGroup.add(cubbyBack);

    const cubbyShelfYs = [0.92, 1.32, 1.72];
    for (const cy of cubbyShelfYs) {
      const shelf = new THREE.Mesh(
        createBeveledBox(cubbyW, 0.028, 0.32, 0.005, 0.003),
        materials.smokedWalnut
      );
      shelf.position.set(cubbyCX, cy, 0.01);
      waterGroup.add(shelf);

      // Warm backlit shelf LED under-glow
      const warmStrip = new THREE.Mesh(
        createBeveledBox(cubbyW - 0.06, 0.014, 0.02, 0.003, 0.002),
        materials.ledWarm
      );
      warmStrip.position.set(cubbyCX, cy + 0.37, -0.09);
      waterGroup.add(warmStrip);

      // 4 neatly rolled eucalyptus towels per cubby (3 base + 1 top = 12 rolled towels!)
      const towelOffsets: [number, number][] = [
        [-0.135, 0.062],
        [0.0, 0.062],
        [0.135, 0.062],
        [-0.068, 0.155],
        [0.068, 0.155]
      ];
      for (const [ox, oy] of towelOffsets) {
        const towel = createRolledTowel(0.052, 0.25, whiteTowelMat, sageTowelBandMat);
        towel.position.set(cubbyCX + ox, cy + oy, 0.02);
        waterGroup.add(towel);
      }
    }

    enableShadows(waterGroup, true, true);
    loungeGroup.add(waterGroup);

    ctx.registerCollider({
      minX: LAYOUT.waterStation.x - sd / 2 - 0.05,
      maxX: LAYOUT.waterStation.x + sd / 2 + 0.05,
      minZ: LAYOUT.waterStation.z - sw / 2 - 0.03,
      maxZ: LAYOUT.waterStation.z + sw / 2 + 0.03
    });
    ctx.registerAO({
      x: LAYOUT.waterStation.x,
      z: LAYOUT.waterStation.z,
      w: sd + 0.16,
      d: sw + 0.14,
      strength: 0.62,
      blur: 14
    });

    let dispenseTimer = 0;
    const dispenseDuration = 3.0;

    const triggerDispense = () => {
      dispenseTimer = dispenseDuration;
      audio.playBeep(960, 0.075);
      audio.playWhoosh(980, 0.62);
    };

    ctx.registerInteractive({
      id: 'water-station',
      name: '冰水直饮 & 桉树冰毛巾站',
      zone: '更衣补给区',
      description: '嵌入式拉丝精钢三重过滤冰水补给台与暖光实木冰毛巾格，一键触发 3 秒鲜活冰水注水。',
      object: waterGroup,
      focusPosition: new THREE.Vector3(-7.75, 1.48, -0.45),
      focusTarget: new THREE.Vector3(-9.42, 1.35, -0.45),
      getControls: (): EquipmentControl[] => [
        { type: 'action', key: 'dispense', label: '接取过滤冰水', primary: true }
      ],
      onControlChange: (key) => {
        if (key === 'dispense') triggerDispense();
      },
      onQuickInteract: () => triggerDispense(),
      update: (dt, elapsed) => {
        if (dispenseTimer > 0) {
          const prev = dispenseTimer;
          dispenseTimer = Math.max(0, dispenseTimer - dt);
          waterStream.visible = true;
          splashRing.visible = true;

          // Sparkling fluid shimmer animation
          const wave = 1 + Math.sin(elapsed * 38) * 0.16;
          waterStream.scale.set(wave, 1, 1 + Math.cos(elapsed * 34) * 0.16);
          const splashPulse = 0.8 + ((elapsed * 4.5) % 1) * 0.65;
          splashRing.scale.setScalar(splashPulse);
          alcoveLedMat.emissiveIntensity = 2.8 + Math.sin(elapsed * 16) * 0.4;

          if (prev > 0 && dispenseTimer === 0) {
            audio.playDoubleBeep(880, 1174.66);
          }
        } else {
          waterStream.visible = false;
          splashRing.visible = false;
          alcoveLedMat.emissiveIntensity = 1.65;
        }
      }
    });
  }

  // =========================================================================
  // 7. INBODY 970 BODY COMPOSITION ANALYZER (LAYOUT.inBody)
  // =========================================================================
  {
    const inBodyGroup = new THREE.Group();
    inBodyGroup.position.set(LAYOUT.inBody.x, 0, LAYOUT.inBody.z);
    inBodyGroup.rotation.y = LAYOUT.inBody.rotY; // Faces +X into studio

    // Sculpted dark obsidian footplate base + subtle champagne perimeter halo
    const footBase = new THREE.Mesh(
      createBeveledBox(0.68, 0.082, 0.78, 0.095, 0.018),
      materials.obsidianSteel
    );
    footBase.position.set(0, 0.041, 0.04);
    inBodyGroup.add(footBase);

    const footHaloMat = materials.ledAmber.clone();
    const footHalo = new THREE.Mesh(
      createBeveledBox(0.7, 0.014, 0.8, 0.1, 0.004),
      footHaloMat
    );
    footHalo.position.set(0, 0.016, 0.04);
    inBodyGroup.add(footHalo);

    // 4 Sculpted Brushed-Stainless Foot Electrode Pads (Left/Right Heel + Forefoot)
    const forePadGeo = createBeveledBox(0.145, 0.014, 0.195, 0.042, 0.004);
    const heelPadGeo = createBeveledBox(0.13, 0.014, 0.135, 0.042, 0.004);
    for (const sx of [-0.155, 0.155]) {
      const fore = new THREE.Mesh(forePadGeo, materials.brushedTitanium);
      fore.position.set(sx, 0.086, 0.17);
      inBodyGroup.add(fore);

      const heel = new THREE.Mesh(heelPadGeo, materials.brushedTitanium);
      heel.position.set(sx, 0.086, -0.02);
      inBodyGroup.add(heel);
    }

    // Tapered Sculpted Metallic Architectural Column (rear riser)
    const colLower = new THREE.Mesh(
      createBeveledBox(0.24, 0.56, 0.17, 0.045, 0.014),
      materials.obsidianSteel
    );
    colLower.position.set(0, 0.34, -0.24);
    colLower.rotation.x = 0.06;
    inBodyGroup.add(colLower);

    const colUpper = new THREE.Mesh(
      createBeveledBox(0.185, 0.68, 0.135, 0.038, 0.012),
      materials.obsidianSteel
    );
    colUpper.position.set(0, 0.92, -0.2);
    colUpper.rotation.x = 0.04;
    inBodyGroup.add(colUpper);

    // Twin brushed-titanium sculpted flank accents on column + champagne crest strip
    for (const sx of [-1, 1]) {
      const rib = createTubeStrut(
        [
          [sx * 0.12, 0.08, -0.25],
          [sx * 0.11, 0.62, -0.22],
          [sx * 0.095, 1.24, -0.18]
        ],
        0.016,
        materials.brushedTitanium,
        16,
        10
      );
      inBodyGroup.add(rib);
    }

    const colBrassStripe = new THREE.Mesh(
      createBeveledBox(0.024, 0.88, 0.014, 0.004, 0.002),
      materials.champagneBrass
    );
    colBrassStripe.position.set(0, 0.68, -0.126);
    colBrassStripe.rotation.x = 0.05;
    inBodyGroup.add(colBrassStripe);

    // Articulated Left & Right Hand-Electrode Cradles + Grip Handles
    const handleLedMat = materials.ledCool.clone();
    for (const sx of [-1, 1]) {
      // Sculpted cradle arm extending sideways
      const arm = createTubeStrut(
        [
          [sx * 0.08, 1.06, -0.19],
          [sx * 0.22, 1.04, -0.14],
          [sx * 0.28, 0.99, -0.06]
        ],
        0.016,
        materials.obsidianSteel,
        14,
        10
      );
      inBodyGroup.add(arm);

      // Coiled sensor tether cord
      const cord = createTubeStrut(
        [
          [sx * 0.12, 0.92, -0.16],
          [sx * 0.24, 0.86, -0.1],
          [sx * 0.28, 0.92, -0.05]
        ],
        0.007,
        materials.rubberGrip,
        14,
        8
      );
      inBodyGroup.add(cord);

      // Ergonomic cylindrical hand electrode grip with chrome thumb sensor
      const grip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.019, 0.021, 0.155, 16),
        materials.brushedTitanium
      );
      grip.position.set(sx * 0.285, 0.97, -0.045);
      grip.rotation.z = sx * 0.16;
      grip.rotation.x = 0.18;
      inBodyGroup.add(grip);

      const thumbCap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.021, 0.021, 0.022, 16),
        handleLedMat
      );
      thumbCap.position.set(sx * 0.275, 1.045, -0.032);
      thumbCap.rotation.z = sx * 0.16;
      inBodyGroup.add(thumbCap);
    }

    // --- ANGLED DYNAMIC 2D CANVASTEXTURE TOUCHSCREEN CONSOLE ---
    const headUnit = new THREE.Group();
    headUnit.position.set(0, 1.32, -0.16);
    headUnit.rotation.x = -0.52;

    const bezel = new THREE.Mesh(
      createBeveledBox(0.46, 0.31, 0.034, 0.024, 0.007),
      materials.obsidianSteel
    );
    headUnit.add(bezel);

    const headBrassRing = new THREE.Mesh(
      createBeveledBox(0.468, 0.318, 0.014, 0.025, 0.004),
      materials.champagneBrass
    );
    headBrassRing.position.z = 0.006;
    headUnit.add(headBrassRing);

    const screenCanvas = document.createElement('canvas');
    screenCanvas.width = 512;
    screenCanvas.height = 340;
    const screenCtx = screenCanvas.getContext('2d')!;
    const screenTex = new THREE.CanvasTexture(screenCanvas);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    screenTex.anisotropy = 4;

    const drawInBodyScreen = (state: 'idle' | 'scanning' | 'done', progress: number) => {
      const c = screenCtx;
      const w = 512;
      const h = 340;

      const bg = c.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#0a0f1c');
      bg.addColorStop(1, '#121928');
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);

      // Header strip
      c.fillStyle = 'rgba(216, 180, 124, 0.14)';
      c.fillRect(0, 0, w, 48);
      c.fillStyle = '#e8c488';
      c.font = '700 20px "Segoe UI", sans-serif';
      c.textAlign = 'left';
      c.fillText('InBody 970  ·  AURA BIO-LAB', 20, 31);

      c.fillStyle = state === 'scanning' ? '#48e6ff' : '#2be896';
      c.font = '600 15px "Segoe UI", sans-serif';
      c.textAlign = 'right';
      c.fillText(
        state === 'scanning' ? '● SCANNING' : state === 'done' ? '● COMPLETE' : '● READY',
        w - 20,
        30
      );

      if (state === 'idle') {
        // Minimalist body silhouette & standby prompt
        c.strokeStyle = 'rgba(72, 230, 255, 0.65)';
        c.lineWidth = 3;
        c.beginPath();
        c.arc(125, 118, 22, 0, Math.PI * 2);
        c.stroke();
        c.strokeRect(102, 146, 46, 74);
        c.beginPath();
        c.moveTo(102, 152);
        c.lineTo(74, 208);
        c.moveTo(148, 152);
        c.lineTo(176, 208);
        c.moveTo(112, 220);
        c.lineTo(104, 294);
        c.moveTo(138, 220);
        c.lineTo(146, 294);
        c.stroke();

        c.textAlign = 'left';
        c.fillStyle = '#f6f2e8';
        c.font = '700 26px "Segoe UI", "PingFang SC", sans-serif';
        c.fillText('8 电极多频生物电阻抗', 206, 134);
        c.fillStyle = '#9db0cc';
        c.font = '500 17px "Segoe UI", "PingFang SC", sans-serif';
        c.fillText('双脚轻踏电极片 · 手握感应手柄', 206, 174);
        c.fillText('5kHz – 3MHz 全段高精度体测', 206, 206);

        c.fillStyle = '#d8b47c';
        c.fillRect(206, 240, 250, 46);
        c.fillStyle = '#10131a';
        c.font = '700 19px "Segoe UI", "PingFang SC", sans-serif';
        c.textAlign = 'center';
        c.fillText('点击开始体测扫描', 331, 270);
      } else if (state === 'scanning') {
        const pct = Math.round(progress * 100);
        c.textAlign = 'left';
        c.fillStyle = '#48e6ff';
        c.font = '700 24px "Segoe UI", "PingFang SC", sans-serif';
        c.fillText(`全息体成分分析中...  ${pct}%`, 26, 98);

        // Animated impedance waveform
        c.strokeStyle = '#48e6ff';
        c.lineWidth = 3;
        c.beginPath();
        for (let x = 26; x <= 486; x += 6) {
          const t = (x - 26) / 460;
          const amp = 26 + Math.sin(t * 14 + progress * 24) * 14;
          const y = 172 + Math.sin(t * 32 + progress * 42) * amp * Math.sin(t * Math.PI);
          if (x === 26) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();

        // Champagne secondary harmonic wave
        c.strokeStyle = 'rgba(232, 196, 136, 0.72)';
        c.lineWidth = 2;
        c.beginPath();
        for (let x = 26; x <= 486; x += 6) {
          const t = (x - 26) / 460;
          const y = 172 + Math.cos(t * 22 - progress * 34) * 20 * Math.sin(t * Math.PI);
          if (x === 26) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();

        // Progress bar
        c.fillStyle = 'rgba(255,255,255,0.12)';
        c.fillRect(26, 250, 460, 22);
        const barGrad = c.createLinearGradient(26, 0, 486, 0);
        barGrad.addColorStop(0, '#38d4ff');
        barGrad.addColorStop(1, '#e8c488');
        c.fillStyle = barGrad;
        c.fillRect(26, 250, 460 * progress, 22);

        c.fillStyle = '#aebcd4';
        c.font = '600 15px "Segoe UI", sans-serif';
        c.fillText('FREQ: 5kHz · 50kHz · 250kHz · 1MHz · 3MHz', 26, 304);
      } else {
        // Complete Rich Final Readout: 骨骼肌 38.4kg · 体脂率 12.6% · 综合评分 92
        c.textAlign = 'left';
        c.fillStyle = '#2be896';
        c.font = '700 17px "Segoe UI", sans-serif';
        c.fillText('DIAGNOSTIC REPORT · ATHLETIC TIER', 24, 80);

        // Main headline metric banner
        c.fillStyle = 'rgba(216, 180, 124, 0.14)';
        c.fillRect(24, 94, 464, 52);
        c.strokeStyle = '#d8b47c';
        c.lineWidth = 2;
        c.strokeRect(24, 94, 464, 52);

        c.fillStyle = '#fff9ee';
        c.font = '700 21px "Segoe UI", "PingFang SC", sans-serif';
        c.textAlign = 'center';
        c.fillText('骨骼肌 38.4kg · 体脂率 12.6% · 综合评分 92', 256, 127);

        // 3 detailed metric cards below
        const cards = [
          { label: '骨骼肌量', val: '38.4 kg', bar: 0.88, col: '#48e6ff' },
          { label: '体脂百分比', val: '12.6 %', bar: 0.34, col: '#e8c488' },
          { label: 'InBody 评分', val: '92 / 100', bar: 0.92, col: '#2be896' }
        ];
        cards.forEach((card, idx) => {
          const y = 166 + idx * 50;
          c.textAlign = 'left';
          c.fillStyle = '#c5d0e2';
          c.font = '600 16px "Segoe UI", "PingFang SC", sans-serif';
          c.fillText(card.label, 28, y + 18);

          c.fillStyle = 'rgba(255,255,255,0.1)';
          c.fillRect(142, y + 6, 224, 16);
          c.fillStyle = card.col;
          c.fillRect(142, y + 6, 224 * card.bar, 16);

          c.textAlign = 'right';
          c.fillStyle = '#ffffff';
          c.font = '700 18px "Segoe UI", sans-serif';
          c.fillText(card.val, 484, y + 20);
        });
      }

      screenTex.needsUpdate = true;
    };

    drawInBodyScreen('idle', 0);

    const screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.275),
      new THREE.MeshStandardMaterial({
        map: screenTex,
        emissiveMap: screenTex,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 0.92,
        roughness: 0.12,
        metalness: 0.08
      })
    );
    screenMesh.position.z = 0.019;
    headUnit.add(screenMesh);
    inBodyGroup.add(headUnit);

    // --- ILLUMINATED HOLOGRAPHIC CYAN-GOLD VERTICAL SCAN BAR ---
    const holoScanGroup = new THREE.Group();
    holoScanGroup.position.set(0, 0.14, 0.08);
    holoScanGroup.visible = false;

    const holoCyanMat = new THREE.MeshBasicMaterial({
      color: '#4cf0ff',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    });
    const holoGoldMat = new THREE.MeshBasicMaterial({
      color: '#ffd282',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    });
    const holoSheetMat = new THREE.MeshBasicMaterial({
      color: '#3ce4ff',
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    // Horizontal holographic scanning frame ring sweeping vertically over the footplate
    const scanRing = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.01, 10, 40), holoCyanMat);
    scanRing.rotation.x = Math.PI / 2;
    holoScanGroup.add(scanRing);

    const scanGoldRing = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.0055, 8, 36), holoGoldMat);
    scanGoldRing.rotation.x = Math.PI / 2;
    holoScanGroup.add(scanGoldRing);

    const scanDisc = new THREE.Mesh(new THREE.CircleGeometry(0.345, 36), holoSheetMat);
    scanDisc.rotation.x = -Math.PI / 2;
    holoScanGroup.add(scanDisc);

    inBodyGroup.add(holoScanGroup);

    enableShadows(inBodyGroup, true, true);
    loungeGroup.add(inBodyGroup);

    ctx.registerCollider({
      minX: LAYOUT.inBody.x - 0.44,
      maxX: LAYOUT.inBody.x + 0.44,
      minZ: LAYOUT.inBody.z - 0.4,
      maxZ: LAYOUT.inBody.z + 0.4
    });
    ctx.registerAO({
      x: LAYOUT.inBody.x,
      z: LAYOUT.inBody.z,
      w: 0.88,
      d: 0.78,
      strength: 0.6,
      blur: 16
    });

    let scanState: 'idle' | 'scanning' | 'done' = 'idle';
    let scanElapsed = 0;
    const scanDuration = 4.2;
    let lastDrawStep = -1;

    const startScan = () => {
      scanState = 'scanning';
      scanElapsed = 0;
      lastDrawStep = -1;
      holoScanGroup.visible = true;
      drawInBodyScreen('scanning', 0);
      audio.playBeep(880, 0.085);
      audio.playWhoosh(720, 0.35);
    };

    const resetInBody = () => {
      scanState = 'idle';
      scanElapsed = 0;
      holoScanGroup.visible = false;
      drawInBodyScreen('idle', 0);
      audio.playPinClick();
    };

    ctx.registerInteractive({
      id: 'inbody-970',
      name: 'InBody 970 高精度体成分仪',
      zone: '智能体测区',
      description: '医用级 8 电极多频人体成分分析仪，启动后投射全息青金扫描光环并生成完整体测报告。',
      object: inBodyGroup,
      focusPosition: new THREE.Vector3(-7.32, 1.48, -2.05),
      focusTarget: new THREE.Vector3(-8.88, 1.04, -2.05),
      getControls: (): EquipmentControl[] => [
        { type: 'action', key: 'scan', label: '开始体测扫描', primary: true },
        { type: 'action', key: 'reset', label: '重置待机画面' }
      ],
      onControlChange: (key) => {
        if (key === 'scan') startScan();
        if (key === 'reset') resetInBody();
      },
      onQuickInteract: () => startScan(),
      update: (dt, elapsed) => {
        if (scanState === 'scanning') {
          scanElapsed += dt;
          const prog = Math.min(1, scanElapsed / scanDuration);

          // Sweep holographic scan ring smoothly up & back down over user standing area
          const sweepPhase = Math.sin(prog * Math.PI * 2 - Math.PI / 2) * 0.5 + 0.5;
          holoScanGroup.visible = true;
          holoScanGroup.position.y = THREE.MathUtils.lerp(0.14, 1.78, sweepPhase);
          holoScanGroup.rotation.y = elapsed * 1.4;

          // Pulse electrodes & base halo
          const pulse = 1.7 + Math.sin(elapsed * 14) * 0.9;
          handleLedMat.emissive.set('#48e6ff');
          handleLedMat.emissiveIntensity = pulse;
          footHaloMat.emissive.set('#48e6ff');
          footHaloMat.emissiveIntensity = pulse;

          // Update canvas readout cleanly ~20 times per scan
          const step = Math.floor(prog * 24);
          if (step !== lastDrawStep) {
            lastDrawStep = step;
            drawInBodyScreen('scanning', prog);
          }

          if (prog >= 1) {
            scanState = 'done';
            holoScanGroup.visible = false;
            drawInBodyScreen('done', 1);
            audio.playDoubleBeep(784, 1174.66);
          }
        } else if (scanState === 'done') {
          holoScanGroup.visible = false;
          handleLedMat.emissive.set('#2be896');
          handleLedMat.emissiveIntensity = 1.8;
          footHaloMat.emissive.set('#2be896');
          footHaloMat.emissiveIntensity = 1.6;
        } else {
          holoScanGroup.visible = false;
          handleLedMat.emissive.set('#8cc4ff');
          handleLedMat.emissiveIntensity = 1.3;
          footHaloMat.emissive.set('#f2b262');
          footHaloMat.emissiveIntensity = 1.5;
        }
      }
    });
  }

  // Add complete lounge & entrance assembly to scene & register assembly order 2
  scene.add(loungeGroup);
  ctx.registerAssemblyGroup(loungeGroup, 2);
}
