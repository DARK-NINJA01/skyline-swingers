import { describe, it, expect } from 'vitest';
import { ObjectPool } from '../src/game/ObjectPool';
import { BIOME_TRANSITION_SPAN, getBiomeEnvironment } from '../src/game/Biomes';
import {
  CHUNK_DEPTH,
  WorldGenerator,
  evaluateChunkHazards,
  validateChunkFairness,
} from '../src/game/WorldGenerator';
import type { WorldChunk } from '../src/game/types';

describe('ObjectPool', () => {
  it('pre-warms initialCapacity and reuses released objects without exceeding peak factory calls', () => {
    let created = 0;
    let resetCount = 0;
    const pool = new ObjectPool<{ id: number; dirty: boolean }>(
      () => {
        created += 1;
        return { id: created, dirty: false };
      },
      (item) => {
        resetCount += 1;
        item.dirty = false;
      },
      4,
    );

    expect(created).toBe(4);
    expect(pool.pooledCount()).toBe(4);
    expect(pool.activeCount()).toBe(0);

    const a = pool.acquire();
    const b = pool.acquire();
    a.dirty = true;
    b.dirty = true;

    expect(created).toBe(4);
    expect(pool.activeCount()).toBe(2);
    expect(pool.pooledCount()).toBe(2);

    const c = pool.acquire();
    const d = pool.acquire();
    const e = pool.acquire(); // Exceeds initialCapacity=4 -> peak=5
    expect(new Set([a, b, c, d, e]).size).toBe(5);
    expect(created).toBe(5);
    expect(pool.activeCount()).toBe(5);
    expect(pool.pooledCount()).toBe(0);

    pool.release(a);
    pool.release(a); // Double release should be ignored safely
    expect(resetCount).toBe(1);
    expect(pool.activeCount()).toBe(4);
    expect(pool.pooledCount()).toBe(1);

    const recycled = pool.acquire();
    expect(recycled).toBe(a);
    expect(recycled.dirty).toBe(false);
    expect(created).toBe(5);
    expect(pool.activeCount()).toBe(5);
    expect(pool.pooledCount()).toBe(0);

    pool.releaseAll();
    expect(pool.activeCount()).toBe(0);
    expect(pool.pooledCount()).toBe(5);

    // Re-acquiring all 5 again should invoke factory 0 more times
    for (let i = 0; i < 5; i += 1) {
      pool.acquire();
    }
    expect(created).toBe(5);
  });
});

describe('getBiomeEnvironment', () => {
  it('returns the expected primary biome at each threshold and blends smoothly in the 150m transition band', () => {
    expect(BIOME_TRANSITION_SPAN).toBe(150);

    expect(getBiomeEnvironment(0).primaryBiomeId).toBe('manhattan');
    expect(getBiomeEnvironment(0).blend).toBe(0);

    expect(getBiomeEnvironment(600).primaryBiomeId).toBe('brooklyn');
    expect(getBiomeEnvironment(600).blend).toBe(0);

    expect(getBiomeEnvironment(1200).primaryBiomeId).toBe('times-square');
    expect(getBiomeEnvironment(1800).primaryBiomeId).toBe('central-park');
    expect(getBiomeEnvironment(2400).primaryBiomeId).toBe('financial-district');
    expect(getBiomeEnvironment(3000).primaryBiomeId).toBe('night-city');

    // Inside 150m transition bands before each threshold
    const toBrooklyn = getBiomeEnvironment(525);
    expect(toBrooklyn.primaryBiomeId).toBe('manhattan');
    expect(toBrooklyn.secondaryBiomeId).toBe('brooklyn');
    expect(toBrooklyn.blend).toBeGreaterThan(0);
    expect(toBrooklyn.blend).toBeLessThan(1);
    expect(toBrooklyn.blend).toBeCloseTo(0.5, 4);

    const toTimesSquare = getBiomeEnvironment(1125);
    expect(toTimesSquare.primaryBiomeId).toBe('brooklyn');
    expect(toTimesSquare.secondaryBiomeId).toBe('times-square');
    expect(toTimesSquare.blend).toBeGreaterThan(0);
    expect(toTimesSquare.blend).toBeLessThan(1);

    const toNightCity = getBiomeEnvironment(2925);
    expect(toNightCity.primaryBiomeId).toBe('financial-district');
    expect(toNightCity.secondaryBiomeId).toBe('night-city');
    expect(toNightCity.blend).toBeCloseTo(0.5, 4);
  });

  it('cycles biomes smoothly past 3600m', () => {
    const preCycle = getBiomeEnvironment(3525);
    expect(preCycle.primaryBiomeId).toBe('night-city');
    expect(preCycle.secondaryBiomeId).toBe('manhattan');
    expect(preCycle.blend).toBeCloseTo(0.5, 4);

    const cycledStart = getBiomeEnvironment(3600);
    expect(cycledStart.primaryBiomeId).toBe('manhattan');
    expect(cycledStart.blend).toBe(0);

    const cycledBrooklyn = getBiomeEnvironment(4200);
    expect(cycledBrooklyn.primaryBiomeId).toBe('brooklyn');
    expect(cycledBrooklyn.blend).toBe(0);

    const cycledTransition = getBiomeEnvironment(4125);
    expect(cycledTransition.primaryBiomeId).toBe('manhattan');
    expect(cycledTransition.secondaryBiomeId).toBe('brooklyn');
    expect(cycledTransition.blend).toBeCloseTo(0.5, 4);
  });
});

describe('WorldGenerator & Fairness Validator', () => {
  it('progresses difficulty cleanly across all 5 distance tiers and spawns coins and rare diamonds', () => {
    expect(CHUNK_DEPTH).toBe(45);

    const gen = new WorldGenerator(1337);
    const allChunksByIndex = new Map<number, {
      cranes: number;
      drones: number;
      rooftopHazards: number;
      movingCount: number;
      islands: number;
      narrowFlanking: number;
      coins: number;
      diamonds: number;
      anchorCount: number;
    }>();

    for (let z = 0; z >= -5400; z -= 20) {
      const active = gen.update(z);
      for (const chunk of active) {
        if (!allChunksByIndex.has(chunk.index)) {
          const movingCranes = chunk.craneMotions.filter((c) => c.sweepSpeed > 0).length;
          const movingDrones = chunk.dronePatrols.filter((d) => d.patrolSpeed > 0).length;
          const narrowFlanking = chunk.buildings.filter(
            (b) => b.kind === 'flanking' && (b.maxX > -11.5 && b.minX < 0 || b.minX < 11.5 && b.maxX > 0),
          ).length;

          allChunksByIndex.set(chunk.index, {
            cranes: chunk.hazards.filter((h) => h.kind === 'crane').length,
            drones: chunk.hazards.filter((h) => h.kind === 'drone').length,
            rooftopHazards: chunk.hazards.filter((h) => h.kind === 'rooftop').length,
            movingCount: movingCranes + movingDrones,
            islands: chunk.buildings.filter((b) => b.kind === 'island').length,
            narrowFlanking,
            coins: chunk.coins.length,
            diamonds: chunk.diamonds.length,
            anchorCount: chunk.anchors.length,
          });
        }
      }
    }

    // Tier 1 (0 - 500m): chunks 0..10 -> zero moving cranes/drones
    for (let i = 0; i <= 10; i += 1) {
      const stats = allChunksByIndex.get(i)!;
      expect(stats).toBeDefined();
      expect(stats.cranes).toBe(0);
      expect(stats.drones).toBe(0);
      expect(stats.movingCount).toBe(0);
      expect(stats.anchorCount).toBeGreaterThanOrEqual(2);
    }

    // Tier 2 (500 - 1500m): chunks 12..32 -> rooftop hazards / varied structures appear
    let tier2RooftopOrIsland = 0;
    for (let i = 12; i <= 32; i += 1) {
      const s = allChunksByIndex.get(i)!;
      tier2RooftopOrIsland += s.rooftopHazards + s.islands;
    }
    expect(tier2RooftopOrIsland).toBeGreaterThan(0);

    // Tier 3 (1500 - 3000m): chunks 34..66 -> spawns cranes and drones
    let tier3Cranes = 0;
    let tier3Drones = 0;
    let tier3Moving = 0;
    for (let i = 34; i <= 66; i += 1) {
      const s = allChunksByIndex.get(i)!;
      tier3Cranes += s.cranes;
      tier3Drones += s.drones;
      tier3Moving += s.movingCount;
    }
    expect(tier3Cranes).toBeGreaterThan(0);
    expect(tier3Drones).toBeGreaterThan(0);
    expect(tier3Moving).toBeGreaterThan(0);

    // Tier 4 & 5 (3000m+): chunks 67..119 -> islands/narrow splits + dense cranes/drones
    let tier45Islands = 0;
    let tier45Narrow = 0;
    let tier45Moving = 0;
    for (let i = 67; i <= 119; i += 1) {
      const s = allChunksByIndex.get(i)!;
      tier45Islands += s.islands;
      tier45Narrow += s.narrowFlanking;
      tier45Moving += s.movingCount;
    }
    expect(tier45Islands).toBeGreaterThan(0);
    expect(tier45Narrow).toBeGreaterThan(0);
    expect(tier45Moving).toBeGreaterThan(0);

    // Collectibles across run: coins and rare diamonds
    let totalCoins = 0;
    let totalDiamonds = 0;
    for (const s of allChunksByIndex.values()) {
      totalCoins += s.coins;
      totalDiamonds += s.diamonds;
    }
    expect(totalCoins).toBeGreaterThan(300);
    expect(totalDiamonds).toBeGreaterThan(5);
    expect(totalDiamonds).toBeLessThan(totalCoins * 0.25);
  });

  it('validates 120 consecutive chunks (0m to 5400m) and bounds active pooled chunks <= 9 while recycling >50m behind playerZ', () => {
    const gen = new WorldGenerator(42);
    const validatedIndices = new Set<number>();

    for (let step = 0; step <= 360; step += 1) {
      const playerZ = -step * 15; // 0m down to -5400m
      const active = gen.update(playerZ);

      expect(active.length).toBeGreaterThan(0);
      expect(active.length).toBeLessThanOrEqual(9);

      for (const chunk of active) {
        // Every active chunk must not be more than 50m behind playerZ
        expect(chunk.endZ).toBeLessThanOrEqual(playerZ + 50);
        expect(validateChunkFairness(chunk)).toBe(true);
        validatedIndices.add(chunk.index);
      }
    }

    for (let i = 0; i < 120; i += 1) {
      expect(validatedIndices.has(i)).toBe(true);
    }
    expect(gen.getActiveAnchors().length).toBeGreaterThan(0);
    expect(gen.getActiveBuildings().length).toBeGreaterThan(0);
  });

  it('rejects unfair chunks in validateChunkFairness', () => {
    const solidWallChunk: WorldChunk = {
      index: 5,
      startZ: -225,
      endZ: -270,
      biomeId: 'manhattan',
      buildings: [
        {
          id: 'wall',
          minX: -15,
          maxX: 15,
          minY: 0,
          maxY: 60,
          minZ: -250,
          maxZ: -240,
          kind: 'island',
        },
      ],
      anchors: [
        { id: 'a1', x: 0, y: 40, z: -235, kind: 'building' },
        { id: 'a2', x: 0, y: 40, z: -258, kind: 'building' },
      ],
      hazards: [],
      coins: [],
      diamonds: [],
    };
    expect(validateChunkFairness(solidWallChunk)).toBe(false);

    const missingAnchorsChunk: WorldChunk = {
      index: 5,
      startZ: -225,
      endZ: -270,
      biomeId: 'manhattan',
      buildings: [],
      anchors: [{ id: 'only-one', x: -10, y: 40, z: -268, kind: 'building' }],
      hazards: [],
      coins: [],
      diamonds: [],
    };
    expect(validateChunkFairness(missingAnchorsChunk)).toBe(false);
  });

  it('findSafeRevivePosition returns y >= 34 free of any active HazardBox or deep building interior', () => {
    const gen = new WorldGenerator(99);
    const probeZs = [0, -600, -1800, -3200, -4800];

    for (const playerZ of probeZs) {
      gen.update(playerZ);
      const safe = gen.findSafeRevivePosition(playerZ);

      expect(safe.y).toBeGreaterThanOrEqual(34);
      expect(Math.abs(safe.x)).toBeLessThanOrEqual(12);

      for (const h of gen.getActiveHazards()) {
        const overlapsHazard =
          safe.x >= h.minX - 0.8 &&
          safe.x <= h.maxX + 0.8 &&
          safe.y >= h.minY - 0.8 &&
          safe.y <= h.maxY + 0.8 &&
          safe.z >= h.minZ - 0.8 &&
          safe.z <= h.maxZ + 0.8;
        expect(overlapsHazard).toBe(false);
      }

      for (const b of gen.getActiveBuildings()) {
        const insideBuilding =
          safe.x > b.minX &&
          safe.x < b.maxX &&
          safe.y > b.minY &&
          safe.y < b.maxY &&
          safe.z > b.minZ &&
          safe.z < b.maxZ;
        expect(insideBuilding).toBe(false);
      }
    }
  });

  it('produces deterministic layouts for identical seeds and resets cleanly', () => {
    const genA = new WorldGenerator(2026);
    const genB = new WorldGenerator(2026);

    genA.update(-1800);
    genB.update(-1800);

    expect(genA.getActiveChunks().map((c) => c.anchors)).toEqual(
      genB.getActiveChunks().map((c) => c.anchors),
    );

    genA.reset();
    expect(genA.getActiveChunks().length).toBe(0);
    genA.update(0);
    expect(genA.getActiveChunks()[0].index).toBe(0);
  });

  it('animates moving cranes and drones deterministically within bounded ranges without breaking fairness', () => {
    const gen = new WorldGenerator(777);
    const active = gen.update(-2400);
    const chunkWithMoving = active.find(
      (c) => c.craneMotions.length > 0 || c.dronePatrols.length > 0,
    );
    expect(chunkWithMoving).toBeDefined();

    for (const t of [0, 0.5, 1.25, 2.5, 4.0]) {
      evaluateChunkHazards(chunkWithMoving!, t);
      expect(validateChunkFairness(chunkWithMoving!)).toBe(true);
      for (const drone of chunkWithMoving!.dronePatrols) {
        const haz = chunkWithMoving!.hazards.find((h) => h.id === drone.hazardId)!;
        const centerX = (haz.minX + haz.maxX) * 0.5;
        expect(Math.abs(centerX - drone.baseX)).toBeLessThanOrEqual(drone.patrolAmplitude + 1e-6);
      }
    }
  });
});
