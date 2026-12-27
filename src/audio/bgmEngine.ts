import type { BgmTrackId } from '../types';

/**
 * Built-in royalty-free background music synthesizer + custom audio file player/mixer.
 * Works fully offline for live preview playback and sample-accurate WebM video export.
 */
class BgmAudioEngine {
  private liveCtx: AudioContext | null = null;
  private liveGain: GainNode | null = null;
  private liveStopFn: (() => void) | null = null;
  private liveAudioEl: HTMLAudioElement | null = null;
  private liveKey: string | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.liveCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.liveCtx = new AudioCtx();
    }
    if (this.liveCtx.state === 'suspended') {
      this.liveCtx.resume().catch(() => {});
    }
    return this.liveCtx;
  }

  /**
   * Schedule a built-in music loop into any AudioContext + destination (used for both live & export).
   * Returns a cleanup function that stops all scheduled nodes immediately.
   */
  public schedulePreset(
    ctx: AudioContext,
    destination: AudioNode,
    preset: Exclude<BgmTrackId, 'none' | 'custom'>,
    startAt: number,
    durationSec: number,
    volume: number
  ): () => void {
    const safeVol = Math.max(0, Math.min(1, volume));
    if (safeVol <= 0 || durationSec <= 0) return () => {};

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, startAt);
    master.gain.linearRampToValueAtTime(0.32 * safeVol, startAt + Math.min(0.8, durationSec * 0.15));
    const fadeStart = Math.max(startAt + 0.2, startAt + durationSec - Math.min(1.2, durationSec * 0.2));
    master.gain.setValueAtTime(0.32 * safeVol, fadeStart);
    master.gain.linearRampToValueAtTime(0.0001, startAt + durationSec + 0.05);
    master.connect(destination);

    const nodes: AudioScheduledSourceNode[] = [];
    const register = <T extends AudioScheduledSourceNode>(n: T): T => {
      nodes.push(n);
      return n;
    };

    if (preset === 'tech') {
      // Modern electronics tutorial pulse: warm C minor pad + soft sub bass + subtle arpeggio
      const bpm = 104;
      const beat = 60 / bpm;
      const chords = [
        [261.63, 311.13, 392.0], // Cm
        [207.65, 261.63, 311.13], // Ab
        [233.08, 293.66, 349.23], // Bb
        [196.0, 246.94, 392.0], // G
      ];
      const barDur = beat * 4;
      const bars = Math.ceil(durationSec / barDur);

      for (let b = 0; b < bars; b++) {
        const chord = chords[b % chords.length];
        const barStart = startAt + b * barDur;
        if (barStart >= startAt + durationSec) break;
        const actualBar = Math.min(barDur, startAt + durationSec - barStart);

        // Warm filtered pad chord
        const padFilter = ctx.createBiquadFilter();
        padFilter.type = 'lowpass';
        padFilter.frequency.setValueAtTime(720, barStart);
        padFilter.connect(master);

        for (const freq of chord) {
          const osc = register(ctx.createOscillator());
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, barStart);
          g.gain.setValueAtTime(0.0001, barStart);
          g.gain.linearRampToValueAtTime(0.14, barStart + 0.15);
          g.gain.setValueAtTime(0.12, Math.max(barStart + 0.16, barStart + actualBar - 0.15));
          g.gain.linearRampToValueAtTime(0.0001, barStart + actualBar + 0.04);
          osc.connect(g);
          g.connect(padFilter);
          osc.start(barStart);
          osc.stop(barStart + actualBar + 0.08);
        }

        // Soft pulsing bass + light plucked arp
        for (let s = 0; s < 8; s++) {
          const t = barStart + s * (beat / 2);
          if (t >= startAt + durationSec) break;

          if (s % 2 === 0) {
            const bass = register(ctx.createOscillator());
            const bg = ctx.createGain();
            bass.type = 'sine';
            bass.frequency.setValueAtTime(chord[0] / 2, t);
            bg.gain.setValueAtTime(0.0001, t);
            bg.gain.linearRampToValueAtTime(0.28, t + 0.015);
            bg.gain.exponentialRampToValueAtTime(0.0001, t + beat * 0.8);
            bass.connect(bg);
            bg.connect(master);
            bass.start(t);
            bass.stop(t + beat * 0.85);
          }

          const arp = register(ctx.createOscillator());
          const ag = ctx.createGain();
          arp.type = 'sine';
          const noteFreq = chord[s % chord.length] * 2;
          arp.frequency.setValueAtTime(noteFreq, t);
          ag.gain.setValueAtTime(0.0001, t);
          ag.gain.linearRampToValueAtTime(0.085, t + 0.01);
          ag.gain.exponentialRampToValueAtTime(0.0001, t + beat * 0.42);
          arp.connect(ag);
          ag.connect(master);
          arp.start(t);
          arp.stop(t + beat * 0.46);
        }
      }
    } else if (preset === 'calm') {
      // Soft Lo-Fi / warm Rhodes chord progression
      const chords = [
        [261.63, 329.63, 392.0, 493.88], // Cmaj7
        [220.0, 261.63, 329.63, 392.0], // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 246.94, 293.66, 392.0], // G6
      ];
      const barDur = 2.8;
      const bars = Math.ceil(durationSec / barDur);
      for (let b = 0; b < bars; b++) {
        const chord = chords[b % chords.length];
        const barStart = startAt + b * barDur;
        if (barStart >= startAt + durationSec) break;
        const actualBar = Math.min(barDur, startAt + durationSec - barStart);

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1100, barStart);
        lp.connect(master);

        chord.forEach((freq, idx) => {
          const t = barStart + idx * 0.06;
          if (t >= startAt + durationSec) return;
          const osc = register(ctx.createOscillator());
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.16, t + 0.04);
          g.gain.exponentialRampToValueAtTime(0.02, t + Math.max(0.2, actualBar - 0.1));
          g.gain.linearRampToValueAtTime(0.0001, barStart + actualBar + 0.08);
          osc.connect(g);
          g.connect(lp);
          osc.start(t);
          osc.stop(barStart + actualBar + 0.12);
        });
      }
    } else {
      // 'upbeat': bright friendly short-video pluck melody
      const bpm = 118;
      const beat = 60 / bpm;
      const pattern = [
        523.25, 659.25, 783.99, 659.25,
        587.33, 698.46, 880.0, 698.46,
        493.88, 587.33, 783.99, 587.33,
        523.25, 659.25, 783.99, 1046.5,
      ];
      const step = beat / 2;
      const totalSteps = Math.ceil(durationSec / step);
      const basses = [130.81, 146.83, 123.47, 130.81];

      for (let i = 0; i < totalSteps; i++) {
        const t = startAt + i * step;
        if (t >= startAt + durationSec) break;
        const osc = register(ctx.createOscillator());
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(pattern[i % pattern.length], t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.16, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + step * 0.85);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + step * 0.9);

        if (i % 4 === 0) {
          const bass = register(ctx.createOscillator());
          const bg = ctx.createGain();
          bass.type = 'sine';
          bass.frequency.setValueAtTime(basses[Math.floor(i / 4) % basses.length], t);
          bg.gain.setValueAtTime(0.0001, t);
          bg.gain.linearRampToValueAtTime(0.24, t + 0.02);
          bg.gain.exponentialRampToValueAtTime(0.0001, t + step * 3.5);
          bass.connect(bg);
          bg.connect(master);
          bass.start(t);
          bass.stop(t + step * 3.6);
        }
      }
    }

    return () => {
      try {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(0.0001, ctx.currentTime);
      } catch {
        // Ignore closed context
      }
      nodes.forEach((n) => {
        try {
          n.stop();
        } catch {
          // Ignore already stopped nodes
        }
      });
      try {
        master.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  /**
   * Schedule custom uploaded audio file into an export AudioContext by decoding its bytes.
   */
  public async scheduleCustomForExport(
    ctx: AudioContext,
    destination: AudioNode,
    src: string,
    startAt: number,
    durationSec: number,
    volume: number
  ): Promise<() => void> {
    const safeVol = Math.max(0, Math.min(1, volume));
    if (safeVol <= 0 || durationSec <= 0 || !src) return () => {};
    try {
      const resp = await fetch(src);
      const arr = await resp.arrayBuffer();
      const buffer = await ctx.decodeAudioData(arr);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(safeVol, startAt);
      const fadeStart = Math.max(startAt + 0.1, startAt + durationSec - Math.min(0.8, durationSec * 0.15));
      gain.gain.setValueAtTime(safeVol, fadeStart);
      gain.gain.linearRampToValueAtTime(0.0001, startAt + durationSec + 0.05);

      source.connect(gain);
      gain.connect(destination);
      source.start(startAt, 0);
      source.stop(startAt + durationSec + 0.08);

      return () => {
        try {
          source.stop();
        } catch {
          // Ignore
        }
        try {
          gain.disconnect();
        } catch {
          // Ignore
        }
      };
    } catch {
      return () => {};
    }
  }

  public startLive(
    trackId: BgmTrackId,
    customSrc: string | null | undefined,
    volume: number,
    currentTimeSec: number,
    durationSec: number
  ): void {
    const key = `${trackId}:${customSrc ?? ''}`;
    if (trackId === 'none' || volume <= 0) {
      this.stopLive();
      return;
    }

    if (this.liveKey === key) {
      this.setLiveVolume(volume);
      return;
    }

    this.stopLive();
    this.liveKey = key;

    if (trackId === 'custom' && customSrc) {
      const audio = new Audio(customSrc);
      audio.loop = true;
      audio.volume = Math.max(0, Math.min(1, volume));
      audio.currentTime = Math.max(0, currentTimeSec % 600);
      audio.play().catch(() => {});
      this.liveAudioEl = audio;
      return;
    }

    if (trackId !== 'custom') {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(1, ctx.currentTime);
      gain.connect(ctx.destination);
      this.liveGain = gain;
      const rem = Math.max(2, durationSec - Math.max(0, currentTimeSec));
      this.liveStopFn = this.schedulePreset(ctx, gain, trackId, ctx.currentTime + 0.02, rem, volume);
    }
  }

  public setLiveVolume(volume: number): void {
    const safeVol = Math.max(0, Math.min(1, volume));
    if (this.liveAudioEl) {
      this.liveAudioEl.volume = safeVol;
    }
    if (this.liveGain && this.liveCtx) {
      this.liveGain.gain.setTargetAtTime(Math.max(0.0001, safeVol > 0 ? 1 : 0.0001), this.liveCtx.currentTime, 0.05);
    }
  }

  public previewShort(trackId: BgmTrackId, customSrc: string | null | undefined, volume: number): void {
    this.stopLive();
    if (trackId === 'none') return;
    if (trackId === 'custom' && customSrc) {
      const audio = new Audio(customSrc);
      audio.volume = Math.max(0, Math.min(1, volume));
      audio.play().catch(() => {});
      this.liveAudioEl = audio;
      this.liveKey = `preview:${trackId}`;
      setTimeout(() => {
        if (this.liveAudioEl === audio) this.stopLive();
      }, 4500);
      return;
    }
    if (trackId !== 'custom') {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(1, ctx.currentTime);
      gain.connect(ctx.destination);
      this.liveGain = gain;
      this.liveKey = `preview:${trackId}`;
      this.liveStopFn = this.schedulePreset(ctx, gain, trackId, ctx.currentTime + 0.02, 4.2, volume);
    }
  }

  public stopLive(): void {
    if (this.liveStopFn) {
      this.liveStopFn();
      this.liveStopFn = null;
    }
    if (this.liveGain) {
      try {
        this.liveGain.disconnect();
      } catch {
        // Ignore
      }
      this.liveGain = null;
    }
    if (this.liveAudioEl) {
      this.liveAudioEl.pause();
      this.liveAudioEl.src = '';
      this.liveAudioEl = null;
    }
    this.liveKey = null;
  }
}

export const bgmEngine = new BgmAudioEngine();
