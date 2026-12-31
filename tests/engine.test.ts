import { describe, it, expect, vi } from 'vitest';
import { GAME_TITLE } from '../src/main';
import { createDefaultSave, type SaveData } from '../src/data/storage';
import { selectBestAnchor } from '../src/game/SwingPhysics';
import type { InputFrame } from '../src/game/types';
import {
  COIN_PICKUP_RADIUS,
  DIAMOND_PICKUP_RADIUS,
  HeadlessGameSession,
  applyVisibilityTransition,
  collectNearbyPickups,
  detectBiomeTransition,
} from '../src/game/GameEngine';
import type { WorldChunkData } from '../src/game/WorldGenerator';

function emptyInput(overrides: Partial<InputFrame> = {}): InputFrame {
  return {
    holdAttach: false,
    attachJustPressed: false,
    attachJustReleased: false,
    snapSwingRequested: false,
    airZipRequested: false,
    steerX: 0,
    ...overrides,
  };
}

function makeStubChunk(index = 0): WorldChunkData {
  return {
    index,
    startZ: -index * 45,
    endZ: -(index + 1) * 45,
    biomeId: 'manhattan',
    difficultyTier: 1,
    buildings: [],
    anchors: [],
    hazards: [],
    coins: [],
    diamonds: [],
    craneMotions: [],
    dronePatrols: [],
    props: [],
  };
}

describe('main.ts Node safety', () => {
  it('exports GAME_TITLE safely in Node without document', () => {
    expect(typeof document).toBe('undefined');
    expect(GAME_TITLE).toBe('SKYLINE SWINGERS');
  });
});

describe('collectNearbyPickups', () => {
  it('collects coins within 2.4m radius and ignores farther or already-collected coins', () => {
    const chunk = makeStubChunk(0);
    chunk.coins.push(
      { id: 'c-hit', x: 1.5, y: 26, z: -10 - 1.8, collected: false }, // dist = hypot(1.5, 0, 1.8) = 2.343 <= 2.4
      { id: 'c-miss', x: 2.5, y: 26, z: -10, collected: false }, // dist = 2.5 > 2.4
      { id: 'c-old', x: 0, y: 26, z: -10, collected: true }, // already collected
    );

    const result = collectNearbyPickups({ x: 0, y: 26, z: -10 }, [chunk]);
    expect(COIN_PICKUP_RADIUS).toBeCloseTo(2.4, 2);
    expect(result.coinsCollected).toBe(1);
    expect(chunk.coins[0].collected).toBe(true);
    expect(chunk.coins[1].collected).toBe(false);
  });

  it('collects diamonds within 2.5m radius and ignores farther or already-collected diamonds', () => {
    const chunk = makeStubChunk(0);
    chunk.diamonds.push(
      { id: 'd-hit', x: 0, y: 28.45, z: -12, collected: false }, // dist = 2.45 <= 2.5
      { id: 'd-miss', x: 0, y: 28.6, z: -12, collected: false }, // dist = 2.6 > 2.5
      { id: 'd-old', x: 0, y: 26, z: -12, collected: true },
    );

    const result = collectNearbyPickups({ x: 0, y: 26, z: -12 }, [chunk]);
    expect(DIAMOND_PICKUP_RADIUS).toBeCloseTo(2.5, 2);
    expect(result.diamondsCollected).toBe(1);
    expect(chunk.diamonds[0].collected).toBe(true);
    expect(chunk.diamonds[1].collected).toBe(false);
  });
});

describe('detectBiomeTransition', () => {
  it('detects entering a new NYC biome as distance crosses biome thresholds', () => {
    const stay = detectBiomeTransition('manhattan', 580);
    expect(stay.changed).toBe(false);
    expect(stay.biomeId).toBe('manhattan');

    const enterBrooklyn = detectBiomeTransition('manhattan', 610);
    expect(enterBrooklyn.changed).toBe(true);
    expect(enterBrooklyn.biomeId).toBe('brooklyn');
    expect(enterBrooklyn.biomeName).toBe('Brooklyn');

    const enterTimesSquare = detectBiomeTransition('brooklyn', 1220);
    expect(enterTimesSquare.changed).toBe(true);
    expect(enterTimesSquare.biomeId).toBe('times-square');
    expect(enterTimesSquare.biomeName).toBe('Times Square');
  });
});

describe('HeadlessGameSession', () => {
  it('launches player forward on startRun with a reachable anchor immediately ahead', () => {
    const session = new HeadlessGameSession(createDefaultSave());
    session.startRun(42);

    const snap = session.getSnapshot();
    expect(snap.mode).toBe('PLAYING');
    expect(session.player.vel.z).toBeLessThan(-20);

    const anchorAhead = selectBestAnchor(
      session.player.pos,
      session.player.vel,
      0,
      session.world.getActiveAnchors(),
    );
    expect(anchorAhead).not.toBeNull();
  });

  it('adds sweet-spot release bonus coins and collected coins to runCoins without double counting', () => {
    const session = new HeadlessGameSession(createDefaultSave());
    session.startRun(7);

    // Put player in an upward swinging release state where stepPhysics awards sweet-spot bonus coins
    const anchor = session.world.getActiveAnchors().find((a) => a.z < -8 && a.z > -30)!;
    expect(anchor).toBeDefined();

    session.player.mode = 'SWINGING';
    session.player.activeAnchor = anchor;
    session.player.ropeLength = 16;
    session.player.pos = { x: 0, y: 24, z: anchor.z - 2 };
    session.player.vel = { x: 0, y: 8, z: -26 };

    // Place a coin directly at the player's next step path
    const chunk0 = session.world.getActiveChunks()[0];
    chunk0.coins.push({
      id: 'test-bonus-path-coin',
      x: session.player.pos.x,
      y: session.player.pos.y,
      z: session.player.pos.z - 0.4,
      collected: false,
    });

    const step = session.step(emptyInput({ attachJustReleased: true, holdAttach: false }), 0.016);
    expect(step.physicsEvents.sweetSpotRelease).toBe(true);
    expect(step.physicsEvents.bonusCoinsEarned).toBeGreaterThanOrEqual(1);
    expect(session.getSnapshot().runCoins).toBe(1 + step.physicsEvents.bonusCoinsEarned);
  });

  it('handles crash, diamond revive state recovery, and incremental banking without double counting', () => {
    const save: SaveData = {
      ...createDefaultSave(),
      coins: 100,
      diamonds: 2,
      bestDistance: 300,
    };
    const session = new HeadlessGameSession(save);
    session.startRun(99);

    // Advance player far into the run and give them run coins
    session.player.pos = { x: 0, y: 1.5, z: -450 };
    session.player.distanceMeters = 450;
    session.addRunLoot(15, 0);

    // Trigger street crash
    const crashStep = session.step(emptyInput(), 0.016);
    expect(crashStep.crashed).toBe(true);
    expect(session.getSnapshot().mode).toBe('GAME_OVER');
    expect(session.getSnapshot().isNewBest).toBe(true);
    expect(session.getSnapshot().bestDistance).toBeGreaterThanOrEqual(450);
    expect(session.getSnapshot().totalCoins).toBe(115);
    expect(session.getSnapshot().reviveCost).toBe(1);

    // Revive using 1 diamond
    const revived = session.revive();
    expect(revived).toBe(true);

    const afterRevive = session.getSnapshot();
    expect(afterRevive.mode).toBe('PLAYING');
    expect(afterRevive.totalDiamonds).toBe(1);
    expect(afterRevive.revivesUsed).toBe(1);
    expect(afterRevive.reviveCost).toBe(2);
    expect(afterRevive.distanceMeters).toBeGreaterThanOrEqual(450);
    expect(afterRevive.runCoins).toBe(15);
    expect(session.player.mode).toBe('REVIVING');
    expect(session.player.pos.y).toBeGreaterThanOrEqual(38);
    expect(session.player.invulnTimer).toBeGreaterThan(2.0);

    // Collect 5 more coins after revive and crash again: totalCoins must be 120, not 135
    session.addRunLoot(5, 0);
    session.player.invulnTimer = 0;
    session.player.mode = 'AIRBORNE';
    session.player.pos.y = 1.0;
    session.step(emptyInput(), 0.016);

    expect(session.getSnapshot().mode).toBe('GAME_OVER');
    expect(session.getSnapshot().runCoins).toBe(20);
    expect(session.getSnapshot().totalCoins).toBe(120);

    // Second revive costs 2 diamonds, but player only has 1 left -> fails cleanly
    expect(session.revive()).toBe(false);
    expect(session.getSnapshot().mode).toBe('GAME_OVER');
  });

  it('supports pause, resume, and returnToMenu state transitions', () => {
    const session = new HeadlessGameSession(createDefaultSave());
    expect(session.getSnapshot().mode).toBe('MENU');

    session.startRun(12);
    expect(session.getSnapshot().mode).toBe('PLAYING');

    session.pause();
    expect(session.getSnapshot().mode).toBe('PAUSED');

    session.resume();
    expect(session.getSnapshot().mode).toBe('PLAYING');

    session.returnToMenu();
    expect(session.getSnapshot().mode).toBe('MENU');
  });

  it('auto-pauses active runs on hidden visibility without changing MENU/PAUSED modes', () => {
    const session = new HeadlessGameSession(createDefaultSave());
    expect(session.handleVisibilityChange(true)).toBe(false);
    expect(session.mode).toBe('MENU');

    session.startRun(21);
    expect(session.mode).toBe('PLAYING');

    expect(session.handleVisibilityChange(true)).toBe(true);
    expect(session.mode).toBe('PAUSED');

    // Returning to foreground leaves run paused for player readiness
    expect(session.handleVisibilityChange(false)).toBe(false);
    expect(session.mode).toBe('PAUSED');
  });
});

describe('applyVisibilityTransition', () => {
  it('pauses active run and suspends audio when hidden, and resumes audio when visible', () => {
    const pauseRun = vi.fn();
    const audio = {
      suspend: vi.fn(),
      resume: vi.fn(),
    };

    applyVisibilityTransition(true, 'PLAYING', pauseRun, audio);
    expect(pauseRun).toHaveBeenCalledTimes(1);
    expect(audio.suspend).toHaveBeenCalledTimes(1);
    expect(audio.resume).not.toHaveBeenCalled();

    applyVisibilityTransition(true, 'MENU', pauseRun, audio);
    expect(pauseRun).toHaveBeenCalledTimes(1);
    expect(audio.suspend).toHaveBeenCalledTimes(2);

    applyVisibilityTransition(false, 'PAUSED', pauseRun, audio);
    expect(pauseRun).toHaveBeenCalledTimes(1);
    expect(audio.resume).toHaveBeenCalledTimes(1);
  });
});
