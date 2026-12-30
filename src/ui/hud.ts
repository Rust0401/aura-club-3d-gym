import { ZONE_PRESETS } from '../core/floorplan';
import {
  MUSIC_STYLES,
  WORLD_LIST,
  type CameraMode,
  type InteractiveItem,
  type LightingMood,
  type MusicStyle,
  type RoofMode,
  type WorldId
} from '../core/types';

export interface HudActions {
  onMoodChange: (mood: LightingMood) => void;
  onWorldChange: (world: WorldId) => void;
  onMusicStyleChange: (style: MusicStyle) => void;
  onNextTrack: () => void;
  onLoadLocalMusic: (file: File) => void;
  onMusicVolumeChange: (volume: number) => void;
  onRoofCycle: () => void;
  onToggleMute: () => boolean;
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
  private worldBtns = new Map<WorldId, HTMLButtonElement>();
  private musicBtns = new Map<MusicStyle, HTMLButtonElement>();
  private eqBarsEl!: HTMLSpanElement;
  private nowPlayingEl!: HTMLDivElement;
  private worldSubtitleEl!: HTMLDivElement;
  private roofBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private perfEl!: HTMLSpanElement;
  private perfDotEl!: HTMLSpanElement;
  private perfTextEl!: HTMLSpanElement;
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

    // 1. Top-left stack: Luxury Brand Crest + Exterior World Switcher
    const leftStack = document.createElement('div');
    leftStack.className = 'aura-left-stack';

    const brand = document.createElement('div');
    brand.className = 'aura-glass aura-brand-card';
    brand.innerHTML = `
      <span class="aura-brand-dot"></span>
      <div>
        <div class="aura-brand-title">AURA CLUB</div>
        <div class="aura-brand-sub" id="aura-world-sub">真尺度摩天楼群 · 湿滑街角镜像倒影</div>
      </div>
    `;
    this.worldSubtitleEl = brand.querySelector('#aura-world-sub') as HTMLDivElement;
    leftStack.appendChild(brand);

    const worldPill = document.createElement('div');
    worldPill.className = 'aura-glass aura-pill-group aura-world-pill';
    const worldTag = document.createElement('span');
    worldTag.className = 'aura-pill-tag';
    worldTag.textContent = '场景';
    worldPill.appendChild(worldTag);

    for (const w of WORLD_LIST) {
      const btn = document.createElement('button');
      btn.className = `aura-btn ${w.id === 'metropolis' ? 'active' : ''}`;
      btn.textContent = w.label;
      btn.title = w.subtitle;
      btn.addEventListener('click', () => {
        this.setActiveWorld(w.id);
        this.actions.onWorldChange(w.id);
      });
      this.worldBtns.set(w.id, btn);
      worldPill.appendChild(btn);
    }
    leftStack.appendChild(worldPill);
    this.root.appendChild(leftStack);

    // 2. Top-right stack: Row 1 (Lighting Moods + Utility) & Row 2 (Real CC0 Music Deck + Local MP3)
    const rightStack = document.createElement('div');
    rightStack.className = 'aura-right-stack';

    const topRow = document.createElement('div');
    topRow.className = 'aura-top-row';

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
    topRow.appendChild(moodPill);

    const utilPill = document.createElement('div');
    utilPill.className = 'aura-glass aura-pill-group';

    this.roofBtn = document.createElement('button');
    this.roofBtn.className = 'aura-btn aura-icon-btn';
    this.roofBtn.textContent = '屋顶: 自动';
    this.roofBtn.title = '切换吊顶模式 (快捷键 R)';
    this.roofBtn.addEventListener('click', () => this.actions.onRoofCycle());
    utilPill.appendChild(this.roofBtn);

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
    cinemaBtn.textContent = '纯净 (H)';
    cinemaBtn.addEventListener('click', () => document.body.classList.toggle('cinema-mode'));
    utilPill.appendChild(cinemaBtn);

    topRow.appendChild(utilPill);
    rightStack.appendChild(topRow);

    // Row 2: Real Free CC0 Music Player Bar
    const musicRow = document.createElement('div');
    musicRow.className = 'aura-glass aura-pill-group aura-music-bar';

    this.eqBarsEl = document.createElement('span');
    this.eqBarsEl.className = 'aura-eq';
    this.eqBarsEl.innerHTML = '<i></i><i></i><i></i>';
    musicRow.appendChild(this.eqBarsEl);

    const musicTag = document.createElement('span');
    musicTag.className = 'aura-pill-tag';
    musicTag.textContent = '音乐';
    musicRow.appendChild(musicTag);

    for (const ms of MUSIC_STYLES) {
      const btn = document.createElement('button');
      btn.className = `aura-btn aura-music-btn ${ms.id === 'off' ? 'active' : ''}`;
      btn.textContent = ms.shortLabel;
      btn.title = ms.desc;
      btn.addEventListener('click', () => {
        this.setActiveMusicStyle(ms.id);
        this.actions.onMusicStyleChange(ms.id);
      });
      this.musicBtns.set(ms.id, btn);
      musicRow.appendChild(btn);
    }

    const nextBtn = document.createElement('button');
    nextBtn.className = 'aura-btn aura-music-btn';
    nextBtn.textContent = '切歌';
    nextBtn.title = '切换当前风格的下一首实录曲目';
    nextBtn.addEventListener('click', () => this.actions.onNextTrack());
    musicRow.appendChild(nextBtn);

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'audio/*';
    fileInput.style.display = 'none';
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (file) {
        this.actions.onLoadLocalMusic(file);
        this.setActiveMusicStyle('local');
        fileInput.value = '';
      }
    });
    this.root.appendChild(fileInput);

    const localBtn = document.createElement('button');
    localBtn.className = 'aura-btn aura-music-btn';
    localBtn.textContent = '本地';
    localBtn.title = '导入本地 MP3/WAV/FLAC 音乐播放';
    localBtn.addEventListener('click', () => fileInput.click());
    this.musicBtns.set('local', localBtn);
    musicRow.appendChild(localBtn);

    const volWrap = document.createElement('div');
    volWrap.className = 'aura-vol-wrap';
    const volSlider = document.createElement('input');
    volSlider.type = 'range';
    volSlider.min = '0';
    volSlider.max = '100';
    volSlider.value = '72';
    volSlider.title = '背景音乐音量';
    volSlider.addEventListener('input', () => {
      this.actions.onMusicVolumeChange(parseFloat(volSlider.value) / 100);
    });
    volWrap.appendChild(volSlider);
    musicRow.appendChild(volWrap);

    rightStack.appendChild(musicRow);

    this.nowPlayingEl = document.createElement('div');
    this.nowPlayingEl.className = 'aura-glass aura-now-playing';
    rightStack.appendChild(this.nowPlayingEl);

    this.root.appendChild(rightStack);

    // 3. Bottom-left navigation hints + subtle live FPS telemetry
    const hints = document.createElement('div');
    hints.className = 'aura-glass aura-footer-hints';
    hints.innerHTML = `
      <span><span class="aura-kbd">拖拽</span>旋转</span>
      <span><span class="aura-kbd">滚轮</span>缩放</span>
      <span><span class="aura-kbd">点击器械</span>互动</span>
      <span><span class="aura-kbd">WASD</span>室内外漫游</span>
      <span><span class="aura-kbd">ESC</span>全景</span>
      <span><span class="aura-kbd">H</span>隐藏界面</span>
      <span class="aura-perf-pill" id="aura-perf-pill" title="实时渲染性能"><span class="aura-perf-dot" id="aura-perf-dot"></span><span id="aura-perf-text">-- FPS</span></span>
    `;
    this.perfEl = hints.querySelector('#aura-perf-pill') as HTMLSpanElement;
    this.perfDotEl = hints.querySelector('#aura-perf-dot') as HTMLSpanElement;
    this.perfTextEl = hints.querySelector('#aura-perf-text') as HTMLSpanElement;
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

  public setActiveWorld(world: WorldId): void {
    this.worldBtns.forEach((btn, id) => btn.classList.toggle('active', id === world));
    const meta = WORLD_LIST.find((w) => w.id === world);
    if (meta && this.worldSubtitleEl) {
      this.worldSubtitleEl.textContent = meta.subtitle;
    }
  }

  public setActiveMusicStyle(style: MusicStyle): void {
    this.musicBtns.forEach((btn, id) => btn.classList.toggle('active', id === style));
    this.eqBarsEl.classList.toggle('playing', style !== 'off');
  }

  public setNowPlaying(label: string): void {
    if (!label) {
      this.nowPlayingEl.classList.remove('visible');
      this.nowPlayingEl.textContent = '';
    } else {
      this.nowPlayingEl.textContent = `♪ ${label}`;
      this.nowPlayingEl.classList.add('visible');
    }
  }

  public setPerfStats(fps: number, calls: number, triangles: number): void {
    const kTris = Math.round(triangles / 1000);
    this.perfTextEl.textContent = `${fps} FPS`;
    this.perfEl.dataset.fps = String(fps);
    this.perfEl.dataset.calls = String(calls);
    this.perfEl.dataset.triangles = String(triangles);
    this.perfEl.title = `${fps} FPS · ${calls} Draw Calls · ${kTris}K 三角面`;
    this.perfDotEl.classList.toggle('mid', fps >= 35 && fps < 52);
    this.perfDotEl.classList.toggle('low', fps < 35);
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
