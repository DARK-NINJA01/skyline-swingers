export function computeMusicIntensity(speed: number, distance: number): number {
  const safeSpeed = typeof speed === 'number' && !Number.isNaN(speed) && speed > 0 ? speed : 0;
  const safeDistance =
    typeof distance === 'number' && !Number.isNaN(distance) && distance > 0 ? distance : 0;

  const speedNorm = Math.min(1, safeSpeed / 65);
  const distanceNorm = Math.min(1, safeDistance / 1200);
  const raw = 0.65 * speedNorm + 0.35 * distanceNorm;

  return Math.max(0, Math.min(1, raw));
}

export function computeCoinPitch(combo: number): number {
  if (typeof combo !== 'number' || Number.isNaN(combo) || combo <= 0) {
    return 1;
  }
  const steps = Math.min(12, combo);
  return Math.pow(2, steps / 12);
}

function clampUnit(value: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

type AudioContextCtor = new () => AudioContext;

function resolveAudioContextConstructor(): AudioContextCtor | null {
  const g = globalThis as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  if (typeof g.AudioContext === 'function') {
    return g.AudioContext;
  }
  if (typeof window !== 'undefined') {
    const w = window as unknown as {
      AudioContext?: AudioContextCtor;
      webkitAudioContext?: AudioContextCtor;
    };
    if (typeof w.AudioContext === 'function') {
      return w.AudioContext;
    }
    if (typeof w.webkitAudioContext === 'function') {
      return w.webkitAudioContext;
    }
  }
  if (typeof g.webkitAudioContext === 'function') {
    return g.webkitAudioContext;
  }
  return null;
}

interface ChordProgressionStep {
  bassHz: number;
  arpHz: [number, number, number, number];
  leadPhrase: number[];
}

// 4-bar uplifting synthwave progression: Am -> F -> C -> G
const CHORD_PROGRESSION: ChordProgressionStep[] = [
  {
    bassHz: 110.0, // A2
    arpHz: [220.0, 261.63, 329.63, 440.0],
    leadPhrase: [659.25, 0, 587.33, 0, 523.25, 0, 440.0, 0, 523.25, 0, 587.33, 0, 659.25, 0, 0, 0],
  },
  {
    bassHz: 87.31, // F2
    arpHz: [174.61, 220.0, 261.63, 349.23],
    leadPhrase: [523.25, 0, 587.33, 0, 659.25, 0, 523.25, 0, 440.0, 0, 523.25, 0, 659.25, 0, 0, 0],
  },
  {
    bassHz: 130.81, // C3
    arpHz: [261.63, 329.63, 392.0, 523.25],
    leadPhrase: [783.99, 0, 659.25, 0, 587.33, 0, 523.25, 0, 659.25, 0, 783.99, 0, 1046.5, 0, 0, 0],
  },
  {
    bassHz: 98.0, // G2
    arpHz: [196.0, 246.94, 293.66, 392.0],
    leadPhrase: [587.33, 0, 659.25, 0, 783.99, 0, 587.33, 0, 493.88, 0, 587.33, 0, 783.99, 0, 0, 0],
  },
];

const BPM = 124;
const STEP_SECONDS = 60 / BPM / 4; // 16th-note step duration
const SCHEDULE_AHEAD_SECONDS = 0.12;
const SCHEDULER_INTERVAL_MS = 25;
const MAX_CATCHUP_STEPS = 8;

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private musicVolume = 0.7;
  private sfxVolume = 0.85;
  private intensity = 0;

  private musicPlaying = false;
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private nextNoteTime = 0;
  private stepIndex = 0;
  private lastWindGain = -1;
  private lastWindFreq = -1;
  private suspended = false;
  private disposed = false;

  unlock(): void {
    if (this.disposed) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (!this.suspended && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        void Promise.resolve(ctx.resume()).catch(() => {});
      } catch {
        // Ignore resume errors in restricted contexts
      }
    }
    if (!this.suspended && this.musicPlaying && this.schedulerTimer === null) {
      this.beginSchedulerLoop();
    }
  }

  setVolumes(musicVol: number, sfxVol: number): void {
    this.musicVolume = clampUnit(musicVol, this.musicVolume);
    this.sfxVolume = clampUnit(sfxVol, this.sfxVolume);

    if (this.musicGain) {
      this.musicGain.gain.value = this.musicVolume;
    }
    if (this.sfxGain) {
      this.sfxGain.gain.value = this.sfxVolume;
    }
  }

  startMusic(): void {
    if (this.disposed || this.musicPlaying) {
      return;
    }
    this.musicPlaying = true;
    if (this.suspended) {
      return;
    }
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }
    this.beginSchedulerLoop();
  }

  stopMusic(): void {
    this.musicPlaying = false;
    if (this.schedulerTimer !== null) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.stepIndex = 0;
  }

  suspend(): void {
    if (this.disposed) {
      return;
    }
    this.suspended = true;
    if (this.schedulerTimer !== null) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.ctx && this.windGain) {
      const now = this.ctx.currentTime;
      this.lastWindGain = 0;
      this.windGain.gain.cancelScheduledValues?.(now);
      this.windGain.gain.setTargetAtTime(0, now, 0.02);
    }
    if (this.ctx && typeof this.ctx.suspend === 'function') {
      try {
        void Promise.resolve(this.ctx.suspend()).catch(() => {});
      } catch {
        // Ignore suspend errors in restricted contexts
      }
    }
  }

  resume(): void {
    if (this.disposed) {
      return;
    }
    this.suspended = false;
    if (this.ctx && typeof this.ctx.resume === 'function') {
      try {
        void Promise.resolve(this.ctx.resume()).catch(() => {});
      } catch {
        // Ignore resume errors in restricted contexts
      }
    }
    if (this.musicPlaying && this.ctx && this.schedulerTimer === null) {
      this.beginSchedulerLoop();
    }
  }

  update(speed: number, altitude: number, distance: number, isPlaying: boolean): void {
    if (this.disposed || this.suspended) {
      return;
    }
    this.intensity = computeMusicIntensity(speed, distance);

    if (!this.ctx || !this.windGain || !this.windFilter) {
      return;
    }

    const now = this.ctx.currentTime;
    const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 0;
    const safeAlt = Number.isFinite(altitude) && altitude > 0 ? altitude : 0;

    let targetGain = 0;
    let targetFreq = 260;

    if (isPlaying) {
      const speedNorm = Math.min(1, safeSpeed / 62);
      const altNorm = Math.min(1, safeAlt / 90);
      targetGain = Math.min(0.18, 0.02 + speedNorm * 0.13 + altNorm * 0.03);
      targetFreq = 240 + speedNorm * 950 + altNorm * 320;
    }

    if (Math.abs(targetGain - this.lastWindGain) > 0.001) {
      this.lastWindGain = targetGain;
      this.windGain.gain.cancelScheduledValues?.(now);
      this.windGain.gain.setTargetAtTime(targetGain, now, 0.06);
    }

    if (Math.abs(targetFreq - this.lastWindFreq) > 2) {
      this.lastWindFreq = targetFreq;
      this.windFilter.frequency.cancelScheduledValues?.(now);
      this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.06);
    }

    if (this.musicPlaying) {
      this.scheduleAhead();
    }
  }

  playAttach(): void {
    const ctx = this.getReadySfxContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    // Web thwip sweep
    this.scheduleTone({
      type: 'triangle',
      startFreq: 280,
      endFreq: 940,
      startTime: now,
      duration: 0.095,
      peakGain: 0.28,
      destination: this.sfxGain,
    });
    // Crisp high-frequency snap transient
    this.scheduleNoise({
      startTime: now,
      duration: 0.065,
      filterType: 'bandpass',
      startFreq: 2200,
      endFreq: 1100,
      q: 2.2,
      peakGain: 0.22,
      destination: this.sfxGain,
    });
  }

  playRelease(): void {
    const ctx = this.getReadySfxContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    // Aerodynamic release whoosh
    this.scheduleNoise({
      startTime: now,
      duration: 0.17,
      filterType: 'bandpass',
      startFreq: 480,
      endFreq: 1500,
      q: 1.4,
      peakGain: 0.22,
      destination: this.sfxGain,
    });
    this.scheduleTone({
      type: 'sine',
      startFreq: 360,
      endFreq: 210,
      startTime: now,
      duration: 0.12,
      peakGain: 0.11,
      destination: this.sfxGain,
    });
  }

  playAirZip(): void {
    const ctx = this.getReadySfxContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    // Electric boost sweep
    this.scheduleTone({
      type: 'sawtooth',
      startFreq: 320,
      endFreq: 1320,
      startTime: now,
      duration: 0.2,
      peakGain: 0.2,
      destination: this.sfxGain,
    });
    this.scheduleNoise({
      startTime: now,
      duration: 0.18,
      filterType: 'bandpass',
      startFreq: 900,
      endFreq: 3200,
      q: 2.5,
      peakGain: 0.18,
      destination: this.sfxGain,
    });
  }

  playCoin(combo: number): void {
    const ctx = this.getReadySfxContext();
    if (!ctx || !this.sfxGain) return;

    const pitch = computeCoinPitch(combo);
    const now = ctx.currentTime;
    const baseFreq = 880 * pitch;

    this.scheduleTone({
      type: 'sine',
      startFreq: baseFreq,
      endFreq: baseFreq,
      startTime: now,
      duration: 0.14,
      peakGain: 0.24,
      destination: this.sfxGain,
    });
    this.scheduleTone({
      type: 'triangle',
      startFreq: baseFreq * 1.5,
      endFreq: baseFreq * 1.5,
      startTime: now + 0.025,
      duration: 0.16,
      peakGain: 0.18,
      destination: this.sfxGain,
    });
  }

  playDiamond(): void {
    const ctx = this.getReadySfxContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const notes = [1046.5, 1318.51, 1567.98, 2093.0];
    notes.forEach((freq, idx) => {
      this.scheduleTone({
        type: 'sine',
        startFreq: freq,
        endFreq: freq * 1.01,
        startTime: now + idx * 0.045,
        duration: 0.22,
        peakGain: 0.2,
        destination: this.sfxGain!,
      });
    });
  }

  playRooftopLand(): void {
    const ctx = this.getReadySfxContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    this.scheduleTone({
      type: 'sine',
      startFreq: 145,
      endFreq: 52,
      startTime: now,
      duration: 0.13,
      peakGain: 0.28,
      destination: this.sfxGain,
    });
    this.scheduleNoise({
      startTime: now,
      duration: 0.12,
      filterType: 'lowpass',
      startFreq: 950,
      endFreq: 320,
      q: 0.9,
      peakGain: 0.16,
      destination: this.sfxGain,
    });
  }

  playCrash(): void {
    const ctx = this.getReadySfxContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    this.scheduleTone({
      type: 'sawtooth',
      startFreq: 160,
      endFreq: 34,
      startTime: now,
      duration: 0.36,
      peakGain: 0.34,
      destination: this.sfxGain,
    });
    this.scheduleNoise({
      startTime: now,
      duration: 0.4,
      filterType: 'lowpass',
      startFreq: 1200,
      endFreq: 140,
      q: 1.0,
      peakGain: 0.32,
      destination: this.sfxGain,
    });
  }

  playRevive(): void {
    const ctx = this.getReadySfxContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
    notes.forEach((freq, idx) => {
      this.scheduleTone({
        type: 'triangle',
        startFreq: freq,
        endFreq: freq * 1.02,
        startTime: now + idx * 0.055,
        duration: 0.28,
        peakGain: 0.2,
        destination: this.sfxGain!,
      });
    });
  }

  playUiClick(): void {
    const ctx = this.getReadySfxContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    this.scheduleTone({
      type: 'sine',
      startFreq: 640,
      endFreq: 420,
      startTime: now,
      duration: 0.05,
      peakGain: 0.16,
      destination: this.sfxGain,
    });
  }

  playUnlock(): void {
    const ctx = this.getReadySfxContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const fanfare = [523.25, 659.25, 783.99, 1046.5];
    fanfare.forEach((freq, idx) => {
      this.scheduleTone({
        type: 'triangle',
        startFreq: freq,
        endFreq: freq,
        startTime: now + idx * 0.065,
        duration: idx === fanfare.length - 1 ? 0.36 : 0.18,
        peakGain: 0.22,
        destination: this.sfxGain!,
      });
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopMusic();

    if (this.windSource) {
      try {
        this.windSource.stop();
        this.windSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.windSource = null;
    }

    if (this.windFilter) {
      try {
        this.windFilter.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.windFilter = null;
    }

    if (this.windGain) {
      try {
        this.windGain.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.windGain = null;
    }

    for (const bus of [this.musicGain, this.sfxGain, this.masterGain]) {
      if (bus) {
        try {
          bus.disconnect();
        } catch {
          // Ignore disconnect error
        }
      }
    }

    if (this.ctx) {
      if (typeof this.ctx.close === 'function') {
        try {
          void Promise.resolve(this.ctx.close()).catch(() => {});
        } catch {
          // Ignore close error
        }
      }
      this.ctx = null;
    }

    this.masterGain = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.noiseBuffer = null;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      return this.ctx;
    }
    const Ctor = resolveAudioContextConstructor();
    if (!Ctor) {
      return null;
    }

    let ctx: AudioContext;
    try {
      ctx = new Ctor();
    } catch {
      return null;
    }

    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 1;
    master.connect(ctx.destination);
    this.masterGain = master;

    const music = ctx.createGain();
    music.gain.value = this.musicVolume;
    music.connect(master);
    this.musicGain = music;

    const sfx = ctx.createGain();
    sfx.gain.value = this.sfxVolume;
    sfx.connect(master);
    this.sfxGain = sfx;

    this.noiseBuffer = this.buildNoiseBuffer(ctx);
    this.initWindAmbience(ctx, sfx);

    return ctx;
  }

  private getReadySfxContext(): AudioContext | null {
    if (this.disposed || this.suspended) {
      return null;
    }
    return this.ctx;
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(1024, Math.floor(sampleRate * 1.5));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    if (typeof buffer.getChannelData === 'function') {
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    return buffer;
  }

  private initWindAmbience(ctx: AudioContext, sfxBus: GainNode): void {
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 260;
    filter.Q.value = 1.4;

    const windGain = ctx.createGain();
    windGain.gain.value = 0;

    filter.connect(windGain);
    windGain.connect(sfxBus);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    src.connect(filter);
    src.start(ctx.currentTime);

    this.windFilter = filter;
    this.windGain = windGain;
    this.windSource = src;
  }

  private beginSchedulerLoop(): void {
    if (!this.ctx || this.schedulerTimer !== null || this.suspended || this.disposed) {
      return;
    }
    this.nextNoteTime = this.ctx.currentTime + 0.02;
    this.scheduleAhead();
    this.schedulerTimer = setInterval(() => {
      this.scheduleAhead();
    }, SCHEDULER_INTERVAL_MS);
  }

  private scheduleAhead(): void {
    if (!this.musicPlaying || this.suspended || !this.ctx || !this.musicGain || this.disposed) {
      return;
    }

    const now = this.ctx.currentTime;
    if (this.nextNoteTime < now - STEP_SECONDS * MAX_CATCHUP_STEPS) {
      this.nextNoteTime = now;
    }

    let stepsScheduled = 0;
    while (
      this.nextNoteTime < now + SCHEDULE_AHEAD_SECONDS &&
      stepsScheduled < MAX_CATCHUP_STEPS
    ) {
      this.scheduleSequencerStep(this.stepIndex, this.nextNoteTime);
      this.nextNoteTime += STEP_SECONDS;
      this.stepIndex = (this.stepIndex + 1) % 64;
      stepsScheduled++;
    }
  }

  private scheduleSequencerStep(step: number, time: number): void {
    if (!this.ctx || !this.musicGain) return;

    const bar = Math.floor(step / 16) % CHORD_PROGRESSION.length;
    const stepInBar = step % 16;
    const chord = CHORD_PROGRESSION[bar];
    const intensity = this.intensity;

    // 1. Kick (four-on-the-floor)
    if (stepInBar % 4 === 0) {
      this.scheduleTone({
        type: 'sine',
        startFreq: 135,
        endFreq: 42,
        startTime: time,
        duration: 0.14,
        peakGain: 0.34,
        destination: this.musicGain,
      });
    }

    // 2. Synth bass (8ths always, 16th syncopation at higher intensity)
    if (stepInBar % 2 === 0 || (intensity >= 0.35 && stepInBar % 4 === 3)) {
      this.scheduleTone({
        type: 'sawtooth',
        startFreq: chord.bassHz,
        endFreq: chord.bassHz,
        startTime: time,
        duration: STEP_SECONDS * 0.85,
        peakGain: 0.14 + intensity * 0.08,
        destination: this.musicGain,
        lowpassHz: 420 + intensity * 600,
      });
    }

    // 3. Snare on backbeats (steps 4 & 12) when intensity >= 0.2
    if (intensity >= 0.2 && (stepInBar === 4 || stepInBar === 12)) {
      const snareScale = Math.min(1, (intensity - 0.15) / 0.35);
      this.scheduleNoise({
        startTime: time,
        duration: 0.11,
        filterType: 'highpass',
        startFreq: 1400,
        endFreq: 900,
        q: 1.0,
        peakGain: 0.16 * snareScale,
        destination: this.musicGain,
      });
      this.scheduleTone({
        type: 'triangle',
        startFreq: 190,
        endFreq: 110,
        startTime: time,
        duration: 0.07,
        peakGain: 0.12 * snareScale,
        destination: this.musicGain,
      });
    }

    // 4. Hi-hats on off-beats (>= 0.25) and 16ths (>= 0.6)
    if (
      (intensity >= 0.25 && stepInBar % 4 === 2) ||
      (intensity >= 0.6 && stepInBar % 2 === 1)
    ) {
      this.scheduleNoise({
        startTime: time,
        duration: 0.035,
        filterType: 'highpass',
        startFreq: 6500,
        endFreq: 6500,
        q: 1.5,
        peakGain: 0.06 + intensity * 0.05,
        destination: this.musicGain,
      });
    }

    // 5. Synthwave arpeggio layer when intensity >= 0.45
    if (intensity >= 0.45) {
      const arpGain = 0.09 * Math.min(1, (intensity - 0.45) / 0.55);
      const arpFreq = chord.arpHz[stepInBar % chord.arpHz.length];
      this.scheduleTone({
        type: 'triangle',
        startFreq: arpFreq,
        endFreq: arpFreq,
        startTime: time,
        duration: STEP_SECONDS * 0.75,
        peakGain: arpGain,
        destination: this.musicGain,
      });
    }

    // 6. Soaring lead synth layer when intensity >= 0.72
    if (intensity >= 0.72) {
      const leadFreq = chord.leadPhrase[stepInBar];
      if (leadFreq > 0) {
        const leadGain = 0.12 * Math.min(1, (intensity - 0.72) / 0.28);
        this.scheduleTone({
          type: 'sawtooth',
          startFreq: leadFreq,
          endFreq: leadFreq,
          startTime: time,
          duration: STEP_SECONDS * 1.75,
          peakGain: leadGain,
          destination: this.musicGain,
          lowpassHz: 2400,
        });
      }
    }
  }

  private scheduleTone(opts: {
    type: OscillatorType;
    startFreq: number;
    endFreq: number;
    startTime: number;
    duration: number;
    peakGain: number;
    destination: AudioNode;
    lowpassHz?: number;
  }): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const osc = ctx.createOscillator();
    osc.type = opts.type;
    osc.frequency.value = opts.startFreq;
    osc.frequency.setValueAtTime(opts.startFreq, opts.startTime);
    if (opts.endFreq !== opts.startFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, opts.endFreq),
        opts.startTime + opts.duration,
      );
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, opts.startTime);
    env.gain.linearRampToValueAtTime(Math.max(0.001, opts.peakGain), opts.startTime + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, opts.startTime + opts.duration);

    if (opts.lowpassHz !== undefined) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = opts.lowpassHz;
      osc.connect(filter);
      filter.connect(env);
    } else {
      osc.connect(env);
    }

    env.connect(opts.destination);
    osc.start(opts.startTime);
    osc.stop(opts.startTime + opts.duration + 0.01);
  }

  private scheduleNoise(opts: {
    startTime: number;
    duration: number;
    filterType: BiquadFilterType;
    startFreq: number;
    endFreq: number;
    q: number;
    peakGain: number;
    destination: AudioNode;
  }): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.frequency.value = opts.startFreq;
    filter.frequency.setValueAtTime(opts.startFreq, opts.startTime);
    if (opts.endFreq !== opts.startFreq) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, opts.endFreq),
        opts.startTime + opts.duration,
      );
    }
    filter.Q.value = opts.q;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, opts.startTime);
    env.gain.linearRampToValueAtTime(Math.max(0.001, opts.peakGain), opts.startTime + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, opts.startTime + opts.duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(opts.destination);

    src.start(opts.startTime);
    src.stop(opts.startTime + opts.duration + 0.01);
  }
}
