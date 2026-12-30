import { ZONE_PRESETS } from '../core/floorplan';
import type { CameraMode, InteractiveItem, LightingMood, RoofMode } from '../core/types';

export interface HudActions {
  onMoodChange: (mood: LightingMood) => void;
  onRoofCycle: () => void;
  onToggleMute: () => boolean;
  onToggleAmbient: () => boolean;
  onSelectPreset: (presetId: string) => void;
  onCloseInspector: () => void;
  onEnterRoam: () => void;
}

export class GymHud {
  private root: HTMLElement;
  private actions: HudActions;

  private tooltipEl: HTMLDivElement;
  private inspectorEl: HTMLDivElement;
  private moodBtns = new Map<LightingMood, HTMLButtonElement>();
  private roofBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private ambientBtn!: HTMLButtonElement;
  private zoneBtns = new Map<string, HTMLButtonElement>();

  private currentItem: InteractiveItem | null = null;

  constructor(root: HTMLElement, actions: HudActions) {
    this.root = root;
    this.actions = actions;

    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'aura-glass aura-tooltip';
    this.inspectorEl = document.createElement('div');
    this.inspectorEl.className = 'aura-glass aura-inspector';

    this.buildDOM();
  }

  private buildDOM(): void {
    this.root.innerHTML = '';

    // 1. Minimal luxury brand crest (top-left)
    const brand = document.createElement('div');
    brand.className = 'aura-glass aura-brand';
    brand.innerHTML = `
      <span class="aura-brand-dot"></span>
      <div>
        <div class="aura-brand-title">AURA CLUB</div>
        <div class="aura-brand-sub">ATELIER FITNESS · 24H INTERACTIVE 3D</div>
      </div>
    `;
    this.root.appendChild(brand);

    // 2. Top-right lighting mood, roof & sound bar
    const topBar = document.createElement('div');
    topBar.className = 'aura-top-bar';

    const moodPill = document.createElement('div');
    moodPill.className = 'aura-glass aura-pill-group';
    const moods: { id: LightingMood; label: string }[] = [
      { id: 'midnight', label: '深夜奢华' },
      { id: 'dusk', label: '暮色金光' },
      { id: 'morning', label: '极简晨光' }
    ];
    for (const m of moods) {
      const btn = document.createElement('button');
      btn.className = `aura-btn ${m.id === 'midnight' ? 'active' : ''}`;
      btn.textContent = m.label;
      btn.addEventListener('click', () => {
        this.setActiveMood(m.id);
        this.actions.onMoodChange(m.id);
      });
      this.moodBtns.set(m.id, btn);
      moodPill.appendChild(btn);
    }
    topBar.appendChild(moodPill);

    const utilPill = document.createElement('div');
    utilPill.className = 'aura-glass aura-pill-group';

    this.roofBtn = document.createElement('button');
    this.roofBtn.className = 'aura-btn aura-icon-btn';
    this.roofBtn.textContent = '屋顶: 自动';
    this.roofBtn.title = '切换吊顶模式 (快捷键 R)';
    this.roofBtn.addEventListener('click', () => this.actions.onRoofCycle());
    utilPill.appendChild(this.roofBtn);

    this.ambientBtn = document.createElement('button');
    this.ambientBtn.className = 'aura-btn aura-icon-btn';
    this.ambientBtn.textContent = '氛围音: 关';
    this.ambientBtn.addEventListener('click', () => {
      const on = this.actions.onToggleAmbient();
      this.ambientBtn.textContent = on ? '氛围音: 开' : '氛围音: 关';
      this.ambientBtn.classList.toggle('active', on);
    });
    utilPill.appendChild(this.ambientBtn);

    this.muteBtn = document.createElement('button');
    this.muteBtn.className = 'aura-btn aura-icon-btn';
    this.muteBtn.textContent = '音效: 开';
    this.muteBtn.addEventListener('click', () => {
      const muted = this.actions.onToggleMute();
      this.muteBtn.textContent = muted ? '音效: 静音' : '音效: 开';
    });
    utilPill.appendChild(this.muteBtn);

    const cinemaBtn = document.createElement('button');
    cinemaBtn.className = 'aura-btn aura-icon-btn';
    cinemaBtn.textContent = '纯净模式 (H)';
    cinemaBtn.addEventListener('click', () => document.body.classList.toggle('cinema-mode'));
    utilPill.appendChild(cinemaBtn);

    topBar.appendChild(utilPill);
    this.root.appendChild(topBar);

    // 3. Bottom-left navigation hints
    const hints = document.createElement('div');
    hints.className = 'aura-glass aura-footer-hints';
    hints.innerHTML = `
      <span><span class="aura-kbd">拖拽</span>旋转</span>
      <span><span class="aura-kbd">滚轮</span>缩放</span>
      <span><span class="aura-kbd">点击器械</span>聚焦互动</span>
      <span><span class="aura-kbd">WASD</span>室内漫游</span>
      <span><span class="aura-kbd">ESC</span>全景</span>
      <span><span class="aura-kbd">H</span>隐藏界面</span>
    `;
    this.root.appendChild(hints);

    // 4. Bottom-right quick zone camera jump bar
    const zoneBar = document.createElement('div');
    zoneBar.className = 'aura-glass aura-zone-bar';
    for (const preset of ZONE_PRESETS) {
      const btn = document.createElement('button');
      btn.className = `aura-btn ${preset.id === 'diorama' ? 'active' : ''}`;
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        this.setActiveZone(preset.id);
        this.actions.onSelectPreset(preset.id);
      });
      this.zoneBtns.set(preset.id, btn);
      zoneBar.appendChild(btn);
    }
    this.root.appendChild(zoneBar);

    // 5. Tooltip & Equipment Inspector
    this.root.appendChild(this.tooltipEl);
    this.root.appendChild(this.inspectorEl);
  }

  public setActiveMood(mood: LightingMood): void {
    this.moodBtns.forEach((btn, id) => btn.classList.toggle('active', id === mood));
  }

  public setRoofMode(mode: RoofMode): void {
    const map: Record<RoofMode, string> = {
      auto: '屋顶: 自动',
      open: '屋顶: 透视',
      closed: '屋顶: 闭合'
    };
    this.roofBtn.textContent = map[mode];
  }

  public setActiveZone(presetId: string): void {
    this.zoneBtns.forEach((btn, id) => btn.classList.toggle('active', id === presetId));
  }

  public setMode(mode: CameraMode): void {
    if (mode === 'diorama') {
      this.setActiveZone('diorama');
    }
  }

  public updateAmbientState(on: boolean): void {
    this.ambientBtn.textContent = on ? '氛围音: 开' : '氛围音: 关';
    this.ambientBtn.classList.toggle('active', on);
  }

  public setHover(item: InteractiveItem | null, x: number, y: number): void {
    if (!item) {
      this.tooltipEl.classList.remove('visible');
      return;
    }
    this.tooltipEl.innerHTML = `
      <span class="aura-tooltip-zone">${item.zone}</span>
      <span class="aura-tooltip-name">${item.name}</span>
      <span class="aura-tooltip-hint">点击互动</span>
    `;
    this.tooltipEl.style.left = `${x}px`;
    this.tooltipEl.style.top = `${y}px`;
    this.tooltipEl.classList.add('visible');
  }

  public setSelected(item: InteractiveItem | null): void {
    this.currentItem = item;
    if (!item) {
      this.inspectorEl.classList.remove('visible');
      return;
    }
    this.renderInspector();
    this.inspectorEl.classList.add('visible');
  }

  public refreshInspector(): void {
    if (this.currentItem) {
      this.renderInspector();
    }
  }

  private renderInspector(): void {
    const item = this.currentItem;
    if (!item) return;

    this.inspectorEl.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'aura-inspector-head';
    head.innerHTML = `
      <div>
        <div class="aura-inspector-tag">${item.zone}</div>
        <div class="aura-inspector-title">${item.name}</div>
        <div class="aura-inspector-desc">${item.description}</div>
      </div>
    `;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'aura-close-btn';
    closeBtn.textContent = '×';
    closeBtn.title = '关闭控制面板 (ESC)';
    closeBtn.addEventListener('click', () => this.actions.onCloseInspector());
    head.appendChild(closeBtn);
    this.inspectorEl.appendChild(head);

    const row = document.createElement('div');
    row.className = 'aura-controls-row';

    for (const ctrl of item.getControls()) {
      if (ctrl.type === 'toggle') {
        const btn = document.createElement('button');
        btn.className = `aura-ctrl-btn ${ctrl.value ? 'primary' : ''}`;
        btn.textContent = ctrl.value && ctrl.activeLabel ? ctrl.activeLabel : ctrl.label;
        btn.addEventListener('click', () => {
          item.onControlChange(ctrl.key, !ctrl.value);
          this.renderInspector();
        });
        row.appendChild(btn);
      } else if (ctrl.type === 'action') {
        const btn = document.createElement('button');
        btn.className = `aura-ctrl-btn ${ctrl.primary ? 'primary' : ''}`;
        btn.textContent = ctrl.label;
        btn.addEventListener('click', () => {
          item.onControlChange(ctrl.key, true);
          this.renderInspector();
        });
        row.appendChild(btn);
      } else if (ctrl.type === 'slider') {
        const wrap = document.createElement('div');
        wrap.className = 'aura-slider-wrap';

        const lbl = document.createElement('label');
        lbl.textContent = ctrl.label;

        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(ctrl.min);
        input.max = String(ctrl.max);
        input.step = String(ctrl.step);
        input.value = String(ctrl.value);

        const valSpan = document.createElement('span');
        valSpan.className = 'aura-slider-val';
        valSpan.textContent = `${ctrl.value}${ctrl.unit}`;

        input.addEventListener('input', () => {
          const num = parseFloat(input.value);
          valSpan.textContent = `${num}${ctrl.unit}`;
          item.onControlChange(ctrl.key, num);
        });

        wrap.append(lbl, input, valSpan);
        row.appendChild(wrap);
      } else if (ctrl.type === 'select') {
        const wrap = document.createElement('div');
        wrap.className = 'aura-slider-wrap';
        const lbl = document.createElement('label');
        lbl.textContent = ctrl.label;
        wrap.appendChild(lbl);
        for (const opt of ctrl.options) {
          const b = document.createElement('button');
          b.className = `aura-btn ${opt.value === ctrl.value ? 'active' : ''}`;
          b.style.padding = '4px 9px';
          b.style.fontSize = '11px';
          b.textContent = opt.label;
          b.addEventListener('click', () => {
            item.onControlChange(ctrl.key, opt.value);
            this.renderInspector();
          });
          wrap.appendChild(b);
        }
        row.appendChild(wrap);
      }
    }

    this.inspectorEl.appendChild(row);
  }
}
