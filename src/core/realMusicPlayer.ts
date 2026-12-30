import { MusicEngine } from './musicEngine';
import type { MusicStyle } from './types';

export interface CuratedTrack {
  title: string;
  artist: string;
  repoPath: string;
}

/**
 * Curated 100% CC0 Public Domain studio-recorded MP3 catalog from FreePD (0lhi/FreePD@stream).
 * Primary mirror: jsDelivr global CDN (CORS-enabled, fast worldwide);
 * Secondary mirror: GitHub raw;
 * Final offline fallback: built-in procedural MusicEngine if completely disconnected.
 */
const FREEPD_PLAYLISTS: Record<Exclude<MusicStyle, 'off' | 'local'>, CuratedTrack[]> = {
  zen: [
    { title: 'Study and Relax', artist: 'Kevin MacLeod (CC0)', repoPath: 'Miscellaneous/Study and Relax.mp3' },
    { title: 'River Meditation', artist: 'FreePD (CC0)', repoPath: 'Miscellaneous/River Meditation.mp3' },
    { title: 'Infinite Peace', artist: 'FreePD (CC0)', repoPath: 'Miscellaneous/Infinite Peace.mp3' }
  ],
  funk: [
    { title: 'Funkeriffic', artist: 'Kevin MacLeod (CC0)', repoPath: 'Miscellaneous/Funkeriffic.mp3' },
    { title: 'Groovin', artist: 'FreePD (CC0)', repoPath: 'Miscellaneous/Groovin.mp3' },
    { title: 'Urban Funk', artist: 'FreePD (CC0)', repoPath: 'Zoned/Urban Funk A.mp3' }
  ],
  house: [
    { title: '3 AM West End', artist: 'FreePD (CC0)', repoPath: 'Electronic/3 am West End.mp3' },
    { title: 'Backbeat', artist: 'FreePD (CC0)', repoPath: 'Electronic/Backbeat.mp3' },
    { title: 'Motions', artist: 'FreePD (CC0)', repoPath: 'Upbeat/Motions.mp3' }
  ],
  phonk: [
    { title: 'Energizing', artist: 'FreePD (CC0)', repoPath: 'Miscellaneous/Energizing.mp3' },
    { title: 'DnB Energy', artist: 'FreePD (CC0)', repoPath: 'Zoned/Drum n Bass E Energy.mp3' },
    { title: 'Apex', artist: 'FreePD (CC0)', repoPath: 'Miscellaneous/Apex.mp3' }
  ],
  lofi: [
    { title: 'Bass Meant Jazz', artist: 'FreePD (CC0)', repoPath: 'Miscellaneous/Bass Meant Jazz.mp3' },
    { title: 'Martini Sunset', artist: 'FreePD (CC0)', repoPath: 'Miscellaneous/Martini Sunset.mp3' },
    { title: 'Compy Jazz', artist: 'FreePD (CC0)', repoPath: 'Miscellaneous/Compy Jazz.mp3' }
  ]
};

function buildMirrors(repoPath: string): string[] {
  const encoded = repoPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return [
    `https://cdn.jsdelivr.net/gh/0lhi/FreePD@stream/${encoded}`,
    `https://raw.githubusercontent.com/0lhi/FreePD/stream/${encoded}`
  ];
}

export class RealMusicPlayer {
  private style: MusicStyle = 'off';
  private volume = 0.72;
  private muted = false;
  private trackIndexByStyle: Record<string, number> = {
    zen: 0,
    funk: 0,
    house: 0,
    phonk: 0,
    lofi: 0
  };

  private audioEl: HTMLAudioElement;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;

  private fallbackSynth = new MusicEngine();
  private usingFallback = false;
  private currentLabel = '';
  private statusText: 'idle' | 'loading' | 'playing' | 'fallback' = 'idle';
  private localObjectUrl: string | null = null;
  private localFileName = '';

  private activeMirrors: string[] = [];
  private mirrorIndex = 0;
  private loadGeneration = 0;
  private smoothEnergy = 0;
  private listeners = new Set<() => void>();

  constructor() {
    this.audioEl = new Audio();
    this.audioEl.crossOrigin = 'anonymous';
    this.audioEl.preload = 'auto';
    this.audioEl.loop = false;

    this.audioEl.addEventListener('ended', () => {
      if (this.style === 'local') {
        this.audioEl.currentTime = 0;
        void this.audioEl.play();
      } else if (this.style !== 'off') {
        this.nextTrack(this.audioCtx);
      }
    });

    this.audioEl.addEventListener('playing', () => {
      this.statusText = 'playing';
      this.usingFallback = false;
      this.fallbackSynth.setStyle('off', this.audioCtx);
      this.emitChange();
    });

    this.audioEl.addEventListener('error', () => {
      if (this.style === 'off' || this.style === 'local') return;
      this.tryNextMirrorOrFallback();
    });
  }

  public onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emitChange(): void {
    this.listeners.forEach((fn) => fn());
  }

  private ensureAudioGraph(ctx: AudioContext | null): void {
    if (!ctx) return;
    if (this.audioCtx === ctx && this.analyser && this.gainNode) return;
    if (this.sourceNode) return; // MediaElementAudioSourceNode can only bind once

    try {
      this.audioCtx = ctx;
      this.sourceNode = ctx.createMediaElementSource(this.audioEl);
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.72;
      this.freqBins = new Uint8Array(this.analyser.frequencyBinCount);

      this.gainNode = ctx.createGain();
      this.gainNode.gain.value = this.muted ? 0 : this.volume;

      this.sourceNode.connect(this.analyser);
      this.analyser.connect(this.gainNode);
      this.gainNode.connect(ctx.destination);
    } catch {
      // Fallback: control HTMLAudioElement volume directly
      this.audioEl.volume = this.muted ? 0 : this.volume;
    }
  }

  private applyGain(): void {
    const target = this.muted ? 0 : this.volume;
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setTargetAtTime(target, this.audioCtx.currentTime, 0.05);
      this.audioEl.volume = 1;
    } else {
      this.audioEl.volume = target;
    }
    this.fallbackSynth.setVolume(this.volume);
    this.fallbackSynth.setMuted(this.muted);
  }

  public getStyle(): MusicStyle {
    return this.style;
  }

  public getVolume(): number {
    return this.volume;
  }

  public getNowPlayingLabel(): string {
    if (this.style === 'off') return '';
    if (this.statusText === 'loading') return `缓冲中 · ${this.currentLabel}`;
    if (this.usingFallback) return `${this.currentLabel} (离线合成)`;
    return this.currentLabel;
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    this.applyGain();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  public setStyle(style: MusicStyle, ctx: AudioContext | null): void {
    this.loadGeneration++;
    this.style = style;

    if (style === 'off') {
      this.audioEl.pause();
      this.fallbackSynth.setStyle('off', ctx);
      this.usingFallback = false;
      this.statusText = 'idle';
      this.currentLabel = '';
      this.emitChange();
      return;
    }

    this.ensureAudioGraph(ctx);
    this.applyGain();

    if (style === 'local') {
      if (!this.localObjectUrl) {
        this.style = 'off';
        this.emitChange();
        return;
      }
      this.fallbackSynth.setStyle('off', ctx);
      this.usingFallback = false;
      this.currentLabel = this.localFileName || '本地曲目';
      this.statusText = 'loading';
      this.audioEl.src = this.localObjectUrl;
      this.audioEl.load();
      void this.audioEl.play().catch(() => {
        this.statusText = 'idle';
        this.emitChange();
      });
      this.emitChange();
      return;
    }

    const list = FREEPD_PLAYLISTS[style];
    const idx = (this.trackIndexByStyle[style] ?? 0) % list.length;
    const track = list[idx];
    this.startTrack(track, this.loadGeneration);
  }

  public nextTrack(ctx: AudioContext | null): void {
    if (this.style === 'off' || this.style === 'local') return;
    const list = FREEPD_PLAYLISTS[this.style];
    this.trackIndexByStyle[this.style] = ((this.trackIndexByStyle[this.style] ?? 0) + 1) % list.length;
    this.setStyle(this.style, ctx);
  }

  public loadLocalFile(file: File, ctx: AudioContext | null): void {
    if (this.localObjectUrl) {
      URL.revokeObjectURL(this.localObjectUrl);
    }
    this.localObjectUrl = URL.createObjectURL(file);
    this.localFileName = file.name.replace(/\.[^.]+$/, '');
    this.setStyle('local', ctx);
  }

  private startTrack(track: CuratedTrack, gen: number): void {
    this.currentLabel = `${track.title}`;
    this.statusText = 'loading';
    this.usingFallback = false;
    this.fallbackSynth.setStyle('off', this.audioCtx);
    this.activeMirrors = buildMirrors(track.repoPath);
    this.mirrorIndex = 0;
    this.emitChange();
    this.loadCurrentMirror(gen);
  }

  private loadCurrentMirror(gen: number): void {
    if (gen !== this.loadGeneration) return;
    const url = this.activeMirrors[this.mirrorIndex];
    if (!url) {
      this.activateOfflineFallback();
      return;
    }
    this.audioEl.src = url;
    this.audioEl.load();
    const p = this.audioEl.play();
    if (p) {
      p.catch(() => {
        if (gen !== this.loadGeneration) return;
        this.tryNextMirrorOrFallback();
      });
    }
  }

  private tryNextMirrorOrFallback(): void {
    const gen = this.loadGeneration;
    this.mirrorIndex++;
    if (this.mirrorIndex < this.activeMirrors.length) {
      this.loadCurrentMirror(gen);
    } else {
      this.activateOfflineFallback();
    }
  }

  private activateOfflineFallback(): void {
    if (this.style === 'off' || this.style === 'local') return;
    this.usingFallback = true;
    this.statusText = 'fallback';
    this.audioEl.pause();
    this.fallbackSynth.setVolume(this.volume);
    this.fallbackSynth.setMuted(this.muted);
    this.fallbackSynth.setStyle(this.style, this.audioCtx);
    this.emitChange();
  }

  /** Real-time FFT bass energy (0..1) from playing MP3, or synth beat energy if offline fallback */
  public getBeatEnergy(): number {
    if (this.muted || this.style === 'off') {
      this.smoothEnergy *= 0.85;
      return this.smoothEnergy;
    }
    if (this.usingFallback) {
      return this.fallbackSynth.getBeatEnergy();
    }
    if (this.analyser && this.freqBins && !this.audioEl.paused) {
      this.analyser.getByteFrequencyData(this.freqBins);
      // Focus on low-bass & kick bins (bins 1..6) for crisp speaker halo pulse
      let sum = 0;
      for (let i = 1; i <= 6; i++) {
        sum += this.freqBins[i];
      }
      const raw = Math.min(1, Math.pow(sum / (6 * 225), 1.45));
      this.smoothEnergy = this.smoothEnergy * 0.65 + raw * 0.35;
      return this.smoothEnergy;
    }
    return 0;
  }
}
