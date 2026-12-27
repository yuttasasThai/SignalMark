import type { TickProfile } from '../types';

/**
 * Pure Web Audio API synthesizer for authentic measurement "tick" effects.
 * Works both for live studio preview and for recording into exported WebM videos.
 */
class TickAudioEngine {
  private ctx: AudioContext | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public getContext(): AudioContext | null {
    return this.ensureContext();
  }

  public playTick(
    profile: TickProfile = 'classic',
    volume: number = 0.85,
    destination?: AudioNode,
    customCtx?: AudioContext,
    atTime?: number
  ): void {
    const ctx = customCtx ?? this.ensureContext();
    if (!ctx || volume <= 0) return;

    const target = destination ?? ctx.destination;
    const now = Math.max(ctx.currentTime + 0.002, atTime ?? ctx.currentTime + 0.002);
    const safeVol = Math.max(0, Math.min(1, volume));

    if (profile === 'classic') {
      // Crisp high-Q multimeter / clock tick transient + fuller body so Opus never clips it
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1950, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.048);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.7 * safeVol, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.078);

      osc.connect(gain);
      gain.connect(target);
      osc.start(now);
      osc.stop(now + 0.095);

      // Tiny filtered noise click for authentic tactile "ติ๊ก" snap
      this.playNoiseBurst(ctx, target, now, 0.022, 3200, 0.36 * safeVol);
      return;
    }

    if (profile === 'beep') {
      // Short laboratory probe chirp ("ติ๊ด")
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1480, now);
      osc.frequency.exponentialRampToValueAtTime(1560, now + 0.02);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.54 * safeVol, now + 0.005);
      gain.gain.setValueAtTime(0.46 * safeVol, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

      osc.connect(gain);
      gain.connect(target);
      osc.start(now);
      osc.stop(now + 0.14);
      return;
    }

    // Mechanical relay dual-impulse click
    const playImpulse = (offset: number, amp: number, freq: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(210, now + offset + 0.028);

      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(amp * safeVol, now + offset + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.04);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1750, now + offset);
      filter.Q.setValueAtTime(1.6, now + offset);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(target);
      osc.start(now + offset);
      osc.stop(now + offset + 0.048);
    };

    playImpulse(0, 0.65, 920);
    playImpulse(0.02, 0.36, 1320);
    this.playNoiseBurst(ctx, target, now, 0.018, 2600, 0.3 * safeVol);
  }

  private playNoiseBurst(
    ctx: AudioContext,
    target: AudioNode,
    startTime: number,
    duration: number,
    centerFreq: number,
    volume: number
  ): void {
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(centerFreq, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(target);
    source.start(startTime);
    source.stop(startTime + duration + 0.005);
  }
}

export const tickEngine = new TickAudioEngine();
