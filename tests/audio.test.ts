import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AudioManager,
  computeCoinPitch,
  computeMusicIntensity,
} from '../src/audio/AudioManager';

interface MockAudioParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
}

function makeAudioParam(initial = 0): MockAudioParam {
  const param: MockAudioParam = {
    value: initial,
    setValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    cancelScheduledValues: vi.fn(),
  };
  return param;
}

function createMockAudioContext() {
  const gains: Array<{ gain: MockAudioParam; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const oscillators: Array<{
    type: OscillatorType;
    frequency: MockAudioParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];
  const bufferSources: Array<{
    buffer: AudioBuffer | null;
    loop: boolean;
    playbackRate: MockAudioParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];
  const filters: Array<{
    type: BiquadFilterType;
    frequency: MockAudioParam;
    Q: MockAudioParam;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

  const ctx = {
    state: 'suspended' as AudioContextState,
    currentTime: 0,
    sampleRate: 44100,
    destination: { maxChannelCount: 2 },
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    suspend: vi.fn(async () => {
      ctx.state = 'suspended';
    }),
    close: vi.fn(async () => {
      ctx.state = 'closed';
    }),
    createGain: vi.fn(() => {
      const node = {
        gain: makeAudioParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    }),
    createOscillator: vi.fn(() => {
      const osc = {
        type: 'sine' as OscillatorType,
        frequency: makeAudioParam(440),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc;
    }),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const data = new Float32Array(length);
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: vi.fn(() => data),
      };
    }),
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null as AudioBuffer | null,
        loop: false,
        playbackRate: makeAudioParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      bufferSources.push(src);
      return src;
    }),
    createBiquadFilter: vi.fn(() => {
      const filter = {
        type: 'lowpass' as BiquadFilterType,
        frequency: makeAudioParam(350),
        Q: makeAudioParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(filter);
      return filter;
    }),
    _gains: gains,
    _oscillators: oscillators,
    _bufferSources: bufferSources,
    _filters: filters,
  };

  return ctx;
}

describe('computeMusicIntensity', () => {
  it('returns 0 at zero, negative, and NaN inputs', () => {
    expect(computeMusicIntensity(0, 0)).toBe(0);
    expect(computeMusicIntensity(-10, 0)).toBe(0);
    expect(computeMusicIntensity(0, -500)).toBe(0);
    expect(computeMusicIntensity(-25, -100)).toBe(0);
    expect(computeMusicIntensity(Number.NaN, 0)).toBe(0);
    expect(computeMusicIntensity(0, Number.NaN)).toBe(0);
  });

  it('clamps to [0, 1] for extreme inputs', () => {
    const maxIntensity = computeMusicIntensity(10000, 1000000);
    expect(maxIntensity).toBeLessThanOrEqual(1);
    expect(maxIntensity).toBeGreaterThanOrEqual(0);
    expect(maxIntensity).toBe(1);

    expect(computeMusicIntensity(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('increases monotonically with speed and distance', () => {
    const speeds = [0, 15, 30, 45, 60];
    for (let i = 1; i < speeds.length; i++) {
      expect(computeMusicIntensity(speeds[i], 200)).toBeGreaterThanOrEqual(
        computeMusicIntensity(speeds[i - 1], 200),
      );
    }
    expect(computeMusicIntensity(55, 200)).toBeGreaterThan(computeMusicIntensity(15, 200));

    const distances = [0, 200, 500, 900, 1400];
    for (let i = 1; i < distances.length; i++) {
      expect(computeMusicIntensity(25, distances[i])).toBeGreaterThanOrEqual(
        computeMusicIntensity(25, distances[i - 1]),
      );
    }
    expect(computeMusicIntensity(25, 1200)).toBeGreaterThan(computeMusicIntensity(25, 0));
  });
});

describe('computeCoinPitch', () => {
  it('starts near 1.0 and handles negative/NaN combos safely', () => {
    expect(computeCoinPitch(0)).toBe(1);
    expect(computeCoinPitch(-5)).toBe(1);
    expect(computeCoinPitch(Number.NaN)).toBe(1);
    const first = computeCoinPitch(1);
    expect(first).toBeGreaterThanOrEqual(1);
    expect(first).toBeLessThan(1.15);
  });

  it('ascends with consecutive combo count and caps cleanly', () => {
    let prev = computeCoinPitch(0);
    for (let combo = 1; combo <= 10; combo++) {
      const next = computeCoinPitch(combo);
      expect(next).toBeGreaterThan(prev);
      prev = next;
    }

    const high1 = computeCoinPitch(30);
    const high2 = computeCoinPitch(100);
    expect(high1).toBeLessThanOrEqual(2.5);
    expect(high1).toBe(high2);
    expect(computeCoinPitch(Number.POSITIVE_INFINITY)).toBe(high1);
  });
});

describe('AudioManager headless safety', () => {
  it('never throws when AudioContext is unavailable', () => {
    const audio = new AudioManager();

    expect(() => audio.unlock()).not.toThrow();
    expect(() => audio.setVolumes(0.5, 0.8)).not.toThrow();
    expect(() => audio.startMusic()).not.toThrow();
    expect(() => audio.update(35, 28, 450, true)).not.toThrow();
    expect(() => audio.playAttach()).not.toThrow();
    expect(() => audio.playRelease()).not.toThrow();
    expect(() => audio.playAirZip()).not.toThrow();
    expect(() => audio.playCoin(3)).not.toThrow();
    expect(() => audio.playDiamond()).not.toThrow();
    expect(() => audio.playRooftopLand()).not.toThrow();
    expect(() => audio.playCrash()).not.toThrow();
    expect(() => audio.playRevive()).not.toThrow();
    expect(() => audio.playUiClick()).not.toThrow();
    expect(() => audio.playUnlock()).not.toThrow();
    expect(() => audio.suspend()).not.toThrow();
    expect(() => audio.resume()).not.toThrow();
    expect(() => audio.stopMusic()).not.toThrow();
    expect(() => audio.dispose()).not.toThrow();
  });
});

describe('AudioManager with mock AudioContext', () => {
  const originalAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
  let mockCtx: ReturnType<typeof createMockAudioContext>;

  beforeEach(() => {
    vi.useFakeTimers();
    mockCtx = createMockAudioContext();
    (globalThis as { AudioContext?: unknown }).AudioContext = vi.fn(function () {
      return mockCtx;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalAudioContext === undefined) {
      delete (globalThis as { AudioContext?: unknown }).AudioContext;
    } else {
      (globalThis as { AudioContext?: unknown }).AudioContext = originalAudioContext;
    }
  });

  it('unlocks and resumes suspended AudioContext and sets up gain buses', () => {
    const audio = new AudioManager();
    audio.unlock();

    expect(mockCtx.resume).toHaveBeenCalledTimes(1);
    // Master, music, sfx, wind gain nodes created
    expect(mockCtx.createGain.mock.calls.length).toBeGreaterThanOrEqual(4);
    // Wind ambience buffer source + bandpass filter created
    expect(mockCtx.createBiquadFilter).toHaveBeenCalled();
    expect(mockCtx.createBufferSource).toHaveBeenCalled();

    audio.dispose();
  });

  it('scales music and SFX gain nodes via setVolumes before and after unlock', () => {
    const audio = new AudioManager();
    audio.setVolumes(0.35, 0.65);
    audio.unlock();

    const gainValues = mockCtx._gains.map((g) => g.gain.value);
    expect(gainValues).toContain(0.35);
    expect(gainValues).toContain(0.65);

    audio.setVolumes(0.8, 0.25);
    const updatedValues = mockCtx._gains.map((g) => g.gain.value);
    expect(updatedValues).toContain(0.8);
    expect(updatedValues).toContain(0.25);

    // Clamps out-of-range volumes
    audio.setVolumes(1.5, -0.4);
    const clampedValues = mockCtx._gains.map((g) => g.gain.value);
    expect(clampedValues).toContain(1);
    expect(clampedValues).toContain(0);

    audio.dispose();
  });

  it('toggles music step scheduling with startMusic and stopMusic', () => {
    const audio = new AudioManager();
    audio.unlock();
    audio.update(55, 40, 1200, true);

    const oscBeforeMusic = mockCtx._oscillators.length;
    audio.startMusic();
    mockCtx.currentTime += 0.5;
    vi.advanceTimersByTime(500);

    const oscDuringMusic = mockCtx._oscillators.length;
    expect(oscDuringMusic).toBeGreaterThan(oscBeforeMusic);

    audio.stopMusic();
    const oscAtStop = mockCtx._oscillators.length;
    mockCtx.currentTime += 0.5;
    vi.advanceTimersByTime(500);

    expect(mockCtx._oscillators.length).toBe(oscAtStop);

    audio.dispose();
  });

  it('updates dynamic wind ambience based on speed, altitude, and isPlaying', () => {
    const audio = new AudioManager();
    audio.unlock();

    const windFilter = mockCtx._filters[0];
    expect(windFilter).toBeDefined();

    audio.update(10, 15, 0, true);
    const slowFreq = windFilter.frequency.value;

    audio.update(60, 60, 800, true);
    const fastFreq = windFilter.frequency.value;
    expect(fastFreq).toBeGreaterThan(slowFreq);

    // Stopping play quiets the wind
    audio.update(60, 60, 800, false);
    const pausedWindGain = mockCtx._gains.find((g) => g.gain.value === 0);
    expect(pausedWindGain).toBeDefined();

    audio.dispose();
  });

  it('schedules oscillators and gains for all SFX methods and scales coin pitch by combo', () => {
    const audio = new AudioManager();
    audio.unlock();

    audio.playCoin(1);
    const lowComboOsc = mockCtx._oscillators[mockCtx._oscillators.length - 2] ?? mockCtx._oscillators[mockCtx._oscillators.length - 1];
    const lowFreq = lowComboOsc.frequency.value;

    audio.playCoin(8);
    const highComboOsc = mockCtx._oscillators[mockCtx._oscillators.length - 2] ?? mockCtx._oscillators[mockCtx._oscillators.length - 1];
    const highFreq = highComboOsc.frequency.value;
    expect(highFreq).toBeGreaterThan(lowFreq);

    const countBefore = mockCtx._oscillators.length + mockCtx._bufferSources.length;
    audio.playAttach();
    audio.playRelease();
    audio.playAirZip();
    audio.playDiamond();
    audio.playRooftopLand();
    audio.playCrash();
    audio.playRevive();
    audio.playUiClick();
    audio.playUnlock();

    const countAfter = mockCtx._oscillators.length + mockCtx._bufferSources.length;
    expect(countAfter).toBeGreaterThan(countBefore + 9);

    for (const osc of mockCtx._oscillators) {
      expect(osc.start).toHaveBeenCalled();
      expect(osc.stop).toHaveBeenCalled();
    }

    audio.dispose();
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  it('suspends music scheduling, silences wind, and resumes music when musicPlaying is true', () => {
    const audio = new AudioManager();
    audio.unlock();
    audio.update(55, 40, 1000, true);

    const windGain = mockCtx._gains[3];
    expect(windGain.gain.value).toBeGreaterThan(0);

    audio.startMusic();
    mockCtx.currentTime += 0.25;
    vi.advanceTimersByTime(250);
    const oscBeforeSuspend = mockCtx._oscillators.length;
    expect(oscBeforeSuspend).toBeGreaterThan(0);

    const resumeCallsBefore = mockCtx.resume.mock.calls.length;
    audio.suspend();

    expect(mockCtx.suspend).toHaveBeenCalledTimes(1);
    expect(windGain.gain.value).toBe(0);

    // No new oscillators scheduled while suspended (neither music nor SFX)
    mockCtx.currentTime += 0.5;
    vi.advanceTimersByTime(500);
    audio.playAttach();
    audio.update(55, 40, 1000, true);
    expect(mockCtx._oscillators.length).toBe(oscBeforeSuspend);
    expect(windGain.gain.value).toBe(0);

    // Resuming restores AudioContext and continues music scheduling
    audio.resume();
    expect(mockCtx.resume.mock.calls.length).toBe(resumeCallsBefore + 1);

    mockCtx.currentTime += 0.25;
    vi.advanceTimersByTime(250);
    expect(mockCtx._oscillators.length).toBeGreaterThan(oscBeforeSuspend);

    audio.dispose();
  });

  it('does not start music on resume when musicPlaying is false', () => {
    const audio = new AudioManager();
    audio.unlock();

    const oscBefore = mockCtx._oscillators.length;
    audio.suspend();
    expect(mockCtx.suspend).toHaveBeenCalledTimes(1);

    audio.resume();
    mockCtx.currentTime += 0.5;
    vi.advanceTimersByTime(500);
    expect(mockCtx._oscillators.length).toBe(oscBefore);

    audio.dispose();
  });
});
