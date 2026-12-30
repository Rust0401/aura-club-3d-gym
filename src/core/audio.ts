import { RealMusicPlayer } from './realMusicPlayer';
import type { MusicStyle } from './types';

/**
 * Procedural Web Audio API foley + Real CC0 MP3 streaming music player with FFT beat analyzer
 * (plus local MP3 upload & seamless offline synth fallback).
 */
export class GymAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private music = new RealMusicPlayer();

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public onMusicChange(fn: () => void): () => void {
    return this.music.onChange(fn);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isAmbientOn(): boolean {
    return this.music.getStyle() !== 'off';
  }

  public getMusicStyle(): MusicStyle {
    return this.music.getStyle();
  }

  public getNowPlayingLabel(): string {
    return this.music.getNowPlayingLabel();
  }

  public getMusicVolume(): number {
    return this.music.getVolume();
  }

  public getBeatEnergy(): number {
    if (this.muted) return 0;
    return this.music.getBeatEnergy();
  }

  public setMusicStyle(style: MusicStyle): void {
    if (style === 'off') {
      this.music.setStyle('off', this.ctx);
      return;
    }
    const ctx = this.ensureContext();
    this.music.setStyle(style, ctx);
    this.music.setMuted(this.muted);
  }

  public nextTrack(): void {
    const ctx = this.ensureContext();
    this.music.nextTrack(ctx);
  }

  public loadLocalMusicFile(file: File): void {
    const ctx = this.ensureContext();
    this.music.loadLocalFile(file, ctx);
    this.music.setMuted(this.muted);
  }

  public setMusicVolume(v: number): void {
    this.music.setVolume(v);
  }

  public cycleMusicStyle(): MusicStyle {
    const order: MusicStyle[] = ['zen', 'funk', 'house', 'phonk', 'lofi', 'off'];
    const cur = this.music.getStyle();
    const idx = order.indexOf(cur);
    const next = order[(idx + 1) % order.length];
    this.setMusicStyle(next);
    return next;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    this.music.setMuted(mute);
    if (!mute && this.music.getStyle() !== 'off') {
      const ctx = this.ensureContext();
      if (ctx) {
        this.music.setMuted(false);
      }
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public toggleAmbient(): boolean {
    if (this.music.getStyle() === 'off') {
      this.setMusicStyle('funk');
      return true;
    }
    this.setMusicStyle('off');
    return false;
  }

  /** Metallic Olympic plate / dumbbell clink */
  public playPlateClink(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [310, 680, 1190, 1840];
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.94, now + 0.22);
      gain.gain.setValueAtTime(0.08 / (i + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.24 - i * 0.03);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);
    });
  }

  /** Anodized weight stack pin snap */
  public playPinClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.055);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** Sleek modern UI / cardio console / turnstile beep */
  public playBeep(freq = 880, duration = 0.085): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  /** Approved double chime (turnstile / HIIT timer / InBody complete) */
  public playDoubleBeep(f1 = 784, f2 = 1174.66): void {
    this.playBeep(f1, 0.09);
    setTimeout(() => this.playBeep(f2, 0.14), 95);
  }

  /** Pneumatic glass door / cable glide whoosh */
  public playWhoosh(pitch = 520, duration = 0.32): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.sin((i / bufSize) * Math.PI);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(pitch * 0.65, now);
    filter.frequency.exponentialRampToValueAtTime(pitch * 1.4, now + duration * 0.5);
    filter.frequency.exponentialRampToValueAtTime(pitch * 0.5, now + duration);
    filter.Q.value = 2.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + duration * 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  /** Heavy rope / sled thud */
  public playLowThump(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }
}
