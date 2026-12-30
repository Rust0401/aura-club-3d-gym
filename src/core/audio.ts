/**
 * Procedural Web Audio API foley & ambient synthesizer.
 * Zero external audio assets required — works 100% offline.
 */
export class GymAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private ambientActive = false;
  private ambientGain: GainNode | null = null;
  private ambientOscs: OscillatorNode[] = [];

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isAmbientOn(): boolean {
    return this.ambientActive;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.setTargetAtTime(mute || !this.ambientActive ? 0 : 0.035, this.ctx.currentTime, 0.12);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public toggleAmbient(): boolean {
    this.ambientActive = !this.ambientActive;
    const ctx = this.ensureContext();
    if (!ctx) return this.ambientActive;

    if (this.ambientActive && this.ambientOscs.length === 0) {
      const master = ctx.createGain();
      master.gain.value = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      filter.Q.value = 1.2;

      master.connect(filter);
      filter.connect(ctx.destination);
      this.ambientGain = master;

      // Warm luxury architectural lounge chord (Dmin9 voicing)
      const freqs = [73.42, 110.0, 130.81, 164.81, 220.0];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        osc.detune.value = (idx - 2) * 3.5;
        const g = ctx.createGain();
        g.gain.value = idx === 0 ? 0.35 : 0.16;
        osc.connect(g);
        g.connect(master);
        osc.start();
        this.ambientOscs.push(osc);
      });
    }

    if (this.ambientGain) {
      this.ambientGain.gain.setTargetAtTime(
        this.ambientActive && !this.muted ? 0.038 : 0,
        ctx.currentTime,
        0.35
      );
    }
    return this.ambientActive;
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
