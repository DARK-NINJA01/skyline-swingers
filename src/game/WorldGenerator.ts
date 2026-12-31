import { getBiomeDefAtDistance } from './Biomes';
import { ObjectPool } from './ObjectPool';
import { CORRIDOR_HALF_WIDTH } from './SwingPhysics';
import type {
  AnchorPoint,
  BuildingBox,
  CoinSpawn,
  DiamondSpawn,
  HazardBox,
  Vec3,
  WorldChunk,
} from './types';

export type { CoinSpawn, DiamondSpawn, WorldChunk };

export const CHUNK_DEPTH = 45;

const ACTIVE_AHEAD_DISTANCE = 270;
const RECYCLE_BEHIND_DISTANCE = 50;
const POOL_PREWARM_COUNT = 9;
const REVIVE_SAFE_MIN_Y = 38;

export interface CraneMotion {
  hazardId: string;
  anchorId: string;
  pivotX: number;
  pivotY: number;
  pivotZ: number;
  boomLength: number;
  baseX: number;
  sweepAmplitude: number;
  sweepSpeed: number;
  phase: number;
}

export interface DronePatrol {
  hazardId: string;
  baseX: number;
  y: number;
  z: number;
  halfWidth: number;
  halfHeight: number;
  halfDepth: number;
  patrolAmplitude: number;
  patrolSpeed: number;
  phase: number;
}

export interface WorldProp {
  id: string;
  kind: 'water-tower' | 'antenna' | 'billboard' | 'tree' | 'bridge-arch' | 'helipad' | 'neon-strip';
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
  variant: number;
}

export interface WorldChunkData extends WorldChunk {
  difficultyTier: number;
  craneMotions: CraneMotion[];
  dronePatrols: DronePatrol[];
  props: WorldProp[];
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function chunkSeed(baseSeed: number, chunkIndex: number): number {
  const mixed = (baseSeed ^ Math.imul(chunkIndex + 1, 0x9e3779b1)) >>> 0;
  return mixed === 0 ? 1 : mixed;
}

function range(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function createEmptyChunk(): WorldChunkData {
  return {
    index: 0,
    startZ: 0,
    endZ: -CHUNK_DEPTH,
    biomeId: 'manhattan',
    buildings: [],
    anchors: [],
    hazards: [],
    coins: [],
    diamonds: [],
    difficultyTier: 1,
    craneMotions: [],
    dronePatrols: [],
    props: [],
  };
}

function resetChunk(chunk: WorldChunkData): void {
  chunk.index = 0;
  chunk.startZ = 0;
  chunk.endZ = -CHUNK_DEPTH;
  chunk.biomeId = 'manhattan';
  chunk.difficultyTier = 1;
  chunk.buildings.length = 0;
  chunk.anchors.length = 0;
  chunk.hazards.length = 0;
  chunk.coins.length = 0;
  chunk.diamonds.length = 0;
  chunk.craneMotions.length = 0;
  chunk.dronePatrols.length = 0;
  chunk.props.length = 0;
}

function boxContainsPoint(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  x: number,
  y: number,
  z: number,
  margin: number,
): boolean {
  return (
    x >= minX - margin &&
    x <= maxX + margin &&
    y >= minY - margin &&
    y <= maxY + margin &&
    z >= minZ - margin &&
    z <= maxZ + margin
  );
}

function pointClearOfWorld(
  x: number,
  y: number,
  z: number,
  buildings: BuildingBox[],
  hazards: HazardBox[],
  buildingMargin: number,
  hazardMargin: number,
): boolean {
  for (const b of buildings) {
    if (boxContainsPoint(b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ, x, y, z, buildingMargin)) {
      return false;
    }
  }
  for (const h of hazards) {
    if (boxContainsPoint(h.minX, h.maxX, h.minY, h.maxY, h.minZ, h.maxZ, x, y, z, hazardMargin)) {
      return false;
    }
  }
  return true;
}

export function getDifficultyTier(distanceMeters: number): number {
  if (distanceMeters < 500) return 1;
  if (distanceMeters < 1500) return 2;
  if (distanceMeters < 3000) return 3;
  if (distanceMeters < 5000) return 4;
  return 5;
}

export function evaluateChunkHazards(chunk: WorldChunkData, timeSeconds: number): void {
  for (const crane of chunk.craneMotions) {
    const offsetX =
      crane.sweepSpeed > 0
        ? Math.sin(timeSeconds * crane.sweepSpeed + crane.phase) * crane.sweepAmplitude
        : 0;
    const centerX = crane.baseX + offsetX;
    const halfSpan = crane.boomLength * 0.5;
    const hazard = chunk.hazards.find((h) => h.id === crane.hazardId);
    if (hazard) {
      hazard.minX = centerX - halfSpan;
      hazard.maxX = centerX + halfSpan;
    }
  }

  for (const drone of chunk.dronePatrols) {
    const offsetX =
      drone.patrolSpeed > 0
        ? Math.sin(timeSeconds * drone.patrolSpeed + drone.phase) * drone.patrolAmplitude
        : 0;
    const centerX = drone.baseX + offsetX;
    const hazard = chunk.hazards.find((h) => h.id === drone.hazardId);
    if (hazard) {
      hazard.minX = centerX - drone.halfWidth;
      hazard.maxX = centerX + drone.halfWidth;
    }
  }
}

export function validateChunkFairness(chunk: WorldChunk): boolean {
  if (!(chunk.endZ < chunk.startZ)) {
    return false;
  }
  if (chunk.anchors.length < 2) {
    return false;
  }

  // Sort anchors from near (startZ) to far (endZ), descending Z
  const sortedAnchors = [...chunk.anchors].sort((a, b) => b.z - a.z);

  const first = sortedAnchors[0];
  const last = sortedAnchors[sortedAnchors.length - 1];
  if (first.z > chunk.startZ || chunk.startZ - first.z > 22) {
    return false;
  }
  if (last.z < chunk.endZ || last.z - chunk.endZ > 22) {
    return false;
  }

  for (let i = 0; i < sortedAnchors.length; i += 1) {
    const anchor = sortedAnchors[i];
    if (anchor.y < 28 || Math.abs(anchor.x) > CORRIDOR_HALF_WIDTH + 6) {
      return false;
    }
    if (i > 0) {
      const gap = sortedAnchors[i - 1].z - anchor.z;
      if (gap > 34) {
        return false;
      }
    }
  }

  // Build effective hazard list including full sweep envelope for moving cranes/drones
  const maybeMoving = chunk as Partial<WorldChunkData>;
  let effectiveHazards = chunk.hazards;
  if (
    (maybeMoving.craneMotions && maybeMoving.craneMotions.length > 0) ||
    (maybeMoving.dronePatrols && maybeMoving.dronePatrols.length > 0)
  ) {
    effectiveHazards = chunk.hazards.map((h) => ({ ...h }));
    for (const crane of maybeMoving.craneMotions ?? []) {
      const h = effectiveHazards.find((item) => item.id === crane.hazardId);
      if (h) {
        const halfSpan = crane.boomLength * 0.5;
        h.minX = crane.baseX - crane.sweepAmplitude - halfSpan;
        h.maxX = crane.baseX + crane.sweepAmplitude + halfSpan;
      }
    }
    for (const drone of maybeMoving.dronePatrols ?? []) {
      const h = effectiveHazards.find((item) => item.id === drone.hazardId);
      if (h) {
        h.minX = drone.baseX - drone.patrolAmplitude - drone.halfWidth;
        h.maxX = drone.baseX + drone.patrolAmplitude + drone.halfWidth;
      }
    }
  }

  // Verify at least one connected, obstacle-free corridor path from startZ to endZ
  const xs = [-8, -6, -4, -2, 0, 2, 4, 6, 8];
  const ys = [12, 16, 20, 24, 28, 32];
  const sliceCount = 15;
  const stepZ = (chunk.startZ - chunk.endZ) / sliceCount;

  let reachable: boolean[][] = Array.from({ length: xs.length }, () =>
    Array.from({ length: ys.length }, () => true),
  );

  for (let s = 0; s < sliceCount; s += 1) {
    const z = chunk.startZ - (s + 0.5) * stepZ;
    const nextReachable: boolean[][] = Array.from({ length: xs.length }, () =>
      Array.from({ length: ys.length }, () => false),
    );
    let anyPassable = false;

    for (let ix = 0; ix < xs.length; ix += 1) {
      for (let iy = 0; iy < ys.length; iy += 1) {
        const clear = pointClearOfWorld(
          xs[ix],
          ys[iy],
          z,
          chunk.buildings,
          effectiveHazards,
          0.75,
          0.75,
        );
        if (!clear) {
          continue;
        }
        if (s === 0) {
          nextReachable[ix][iy] = true;
          anyPassable = true;
          continue;
        }

        // Check reachability from previous slice within +-2 grid cells (<=4m lateral, <=8m vertical)
        let connected = false;
        for (let px = Math.max(0, ix - 2); px <= Math.min(xs.length - 1, ix + 2) && !connected; px += 1) {
          for (let py = Math.max(0, iy - 2); py <= Math.min(ys.length - 1, iy + 2); py += 1) {
            if (reachable[px][py]) {
              connected = true;
              break;
            }
          }
        }
        if (connected) {
          nextReachable[ix][iy] = true;
          anyPassable = true;
        }
      }
    }

    if (!anyPassable) {
      return false;
    }
    reachable = nextReachable;
  }

  return true;
}

export class WorldGenerator {
  private seed: number;
  private readonly chunkPool: ObjectPool<WorldChunkData>;
  private activeChunks: WorldChunkData[] = [];

  constructor(seed = 1337) {
    this.seed = seed >>> 0;
    this.chunkPool = new ObjectPool<WorldChunkData>(
      createEmptyChunk,
      resetChunk,
      POOL_PREWARM_COUNT,
    );
  }

  reset(newSeed?: number): void {
    if (newSeed !== undefined) {
      this.seed = newSeed >>> 0;
    }
    for (const chunk of this.activeChunks) {
      this.chunkPool.release(chunk);
    }
    this.activeChunks.length = 0;
  }

  update(playerZ: number): WorldChunkData[] {
    const safeZ = Number.isFinite(playerZ) ? playerZ : 0;
    const minKeepIndex = Math.max(
      0,
      Math.ceil((-safeZ - RECYCLE_BEHIND_DISTANCE) / CHUNK_DEPTH) - 1,
    );
    const maxGenerateIndex = Math.max(
      0,
      Math.floor((-safeZ + ACTIVE_AHEAD_DISTANCE) / CHUNK_DEPTH),
    );

    const remaining: WorldChunkData[] = [];
    const activeByIndex = new Map<number, WorldChunkData>();

    for (const chunk of this.activeChunks) {
      if (chunk.endZ > safeZ + RECYCLE_BEHIND_DISTANCE || chunk.index < minKeepIndex || chunk.index > maxGenerateIndex) {
        this.chunkPool.release(chunk);
      } else {
        remaining.push(chunk);
        activeByIndex.set(chunk.index, chunk);
      }
    }

    for (let idx = minKeepIndex; idx <= maxGenerateIndex; idx += 1) {
      if (!activeByIndex.has(idx)) {
        const chunk = this.chunkPool.acquire();
        this.populateChunk(chunk, idx);
        if (!validateChunkFairness(chunk)) {
          this.populateSafeFallbackChunk(chunk, idx);
        }
        remaining.push(chunk);
      }
    }

    remaining.sort((a, b) => a.index - b.index);
    this.activeChunks = remaining;
    return this.activeChunks;
  }

  getActiveChunks(): WorldChunkData[] {
    return this.activeChunks;
  }

  getActiveAnchors(): AnchorPoint[] {
    const result: AnchorPoint[] = [];
    for (const chunk of this.activeChunks) {
      result.push(...chunk.anchors);
    }
    return result;
  }

  getActiveBuildings(): BuildingBox[] {
    const result: BuildingBox[] = [];
    for (const chunk of this.activeChunks) {
      result.push(...chunk.buildings);
    }
    return result;
  }

  getActiveHazards(): HazardBox[] {
    const result: HazardBox[] = [];
    for (const chunk of this.activeChunks) {
      result.push(...chunk.hazards);
    }
    return result;
  }

  findSafeRevivePosition(playerZ: number): Vec3 {
    const buildings = this.getActiveBuildings();
    const hazards = this.getActiveHazards();

    const candidateXs = [0, -4, 4, -8, 8];
    const candidateYs = [REVIVE_SAFE_MIN_Y, 42, 46, 52, 60];
    const candidateZOffsets = [0, -5, -10, -16, 5];

    for (const dz of candidateZOffsets) {
      const z = playerZ + dz;
      for (const y of candidateYs) {
        for (const x of candidateXs) {
          if (pointClearOfWorld(x, y, z, buildings, hazards, 1.5, 2.2)) {
            return { x, y, z };
          }
        }
      }
    }

    // Ultimate fallback above highest nearby obstacle/building
    let maxTop = REVIVE_SAFE_MIN_Y;
    for (const b of buildings) {
      if (b.maxY + 4 > maxTop) maxTop = b.maxY + 4;
    }
    for (const h of hazards) {
      if (h.maxY + 4 > maxTop) maxTop = h.maxY + 4;
    }
    return { x: 0, y: Math.max(REVIVE_SAFE_MIN_Y, maxTop), z: playerZ };
  }

  private populateChunk(chunk: WorldChunkData, index: number): void {
    resetChunk(chunk);
    const startZ = -index * CHUNK_DEPTH;
    const endZ = startZ - CHUNK_DEPTH;
    const distanceMeters = index * CHUNK_DEPTH;
    const biome = getBiomeDefAtDistance(distanceMeters);
    const tier = getDifficultyTier(distanceMeters);
    const rng = createRng(chunkSeed(this.seed, index));

    chunk.index = index;
    chunk.startZ = startZ;
    chunk.endZ = endZ;
    chunk.biomeId = biome.id;
    chunk.difficultyTier = tier;

    const isPark = biome.id === 'central-park';
    const isBrooklyn = biome.id === 'brooklyn';
    const isTimesSquare = biome.id === 'times-square';
    const isNight = biome.id === 'night-city';

    // 1. Flanking canyon buildings
    let flankHalfWidth = CORRIDOR_HALF_WIDTH;
    if (isPark) {
      flankHalfWidth = tier >= 4 ? 13.0 : 14.5;
    } else if (tier === 2) {
      flankHalfWidth = 11.8;
    } else if (tier === 3) {
      flankHalfWidth = 11.2;
    } else if (tier === 4) {
      flankHalfWidth = range(rng, 9.6, 10.6);
    } else if (tier >= 5) {
      flankHalfWidth = range(rng, 9.2, 10.2);
    }

    const segmentsPerSide = 3;
    const segDepth = CHUNK_DEPTH / segmentsPerSide;
    for (let s = 0; s < segmentsPerSide; s += 1) {
      const segMaxZ = startZ - s * segDepth;
      const segMinZ = segMaxZ - (segDepth - 0.6);

      for (const side of [-1, 1] as const) {
        const innerJitter = tier >= 4 ? range(rng, -0.4, 0.5) : range(rng, 0, 1.2);
        const innerX = Math.max(9.0, flankHalfWidth + innerJitter);
        const outerX = innerX + range(rng, 11, 18);
        const baseHeight = isPark
          ? range(rng, 26, 40)
          : biome.id === 'financial-district'
            ? range(rng, 44, 72)
            : range(rng, 30, 56);

        const minX = side < 0 ? -outerX : innerX;
        const maxX = side < 0 ? -innerX : outerX;

        chunk.buildings.push({
          id: `b-${index}-${side < 0 ? 'L' : 'R'}-${s}`,
          minX,
          maxX,
          minY: 0,
          maxY: baseHeight,
          minZ: segMinZ,
          maxZ: segMaxZ,
          kind: 'flanking',
        });

        // Biome props on flanking facades/rooftops
        const midZ = (segMinZ + segMaxZ) * 0.5;
        if (isBrooklyn && rng() < 0.45) {
          chunk.props.push({
            id: `p-wt-${index}-${side}-${s}`,
            kind: 'water-tower',
            x: side * (innerX + 3.5),
            y: baseHeight,
            z: midZ,
            width: 2.6,
            height: 4.5,
            depth: 2.6,
            variant: Math.floor(rng() * 3),
          });
        } else if ((isTimesSquare || isNight || biome.id === 'manhattan') && rng() < (isTimesSquare ? 0.85 : 0.45)) {
          chunk.props.push({
            id: `p-bb-${index}-${side}-${s}`,
            kind: isNight ? 'neon-strip' : 'billboard',
            x: side * (innerX - 0.15),
            y: range(rng, 16, Math.max(20, baseHeight - 6)),
            z: midZ,
            width: 0.4,
            height: range(rng, 4.5, 8.5),
            depth: range(rng, 6, 11),
            variant: Math.floor(rng() * 4),
          });
        } else if (biome.id === 'manhattan' && s === 1 && rng() < 0.35) {
          chunk.props.push({
            id: `p-hp-${index}-${side}`,
            kind: 'helipad',
            x: side * (innerX + 4.5),
            y: baseHeight + 0.1,
            z: midZ,
            width: 6,
            height: 0.3,
            depth: 6,
            variant: 0,
          });
        } else if (rng() < 0.4) {
          chunk.props.push({
            id: `p-ant-${index}-${side}-${s}`,
            kind: 'antenna',
            x: side * (innerX + 3),
            y: baseHeight,
            z: midZ,
            width: 0.4,
            height: range(rng, 4, 9),
            depth: 0.4,
            variant: 0,
          });
        }
      }
    }

    // Central Park valley trees
    if (isPark) {
      for (let t = 0; t < 4; t += 1) {
        const treeZ = startZ - range(rng, 4, CHUNK_DEPTH - 4);
        const treeX = (rng() < 0.5 ? -1 : 1) * range(rng, 3.5, 11);
        chunk.props.push({
          id: `p-tree-${index}-${t}`,
          kind: 'tree',
          x: treeX,
          y: 0,
          z: treeZ,
          width: 3.4,
          height: range(rng, 6, 10),
          depth: 3.4,
          variant: t % 3,
        });
      }
    }

    // 2. Central skyline island or Brooklyn overhead bridge
    let islandBox: BuildingBox | null = null;
    const islandChance =
      tier === 1 ? 0 : tier === 2 ? 0.28 : tier === 3 ? 0.35 : tier === 4 ? 0.55 : 0.65;

    if (isBrooklyn && index > 1 && rng() < 0.4) {
      const bridgeZ = startZ - 22;
      chunk.buildings.push({
        id: `bridge-${index}`,
        minX: -flankHalfWidth,
        maxX: flankHalfWidth,
        minY: 45,
        maxY: 49,
        minZ: bridgeZ - 4,
        maxZ: bridgeZ + 4,
        kind: 'bridge',
      });
      chunk.props.push({
        id: `p-bridge-${index}`,
        kind: 'bridge-arch',
        x: 0,
        y: 45,
        z: bridgeZ,
        width: flankHalfWidth * 2,
        height: 12,
        depth: 8,
        variant: 0,
      });
    } else if (!isPark && rng() < islandChance) {
      const islandHalfW = tier >= 4 ? range(rng, 2.0, 2.8) : range(rng, 2.2, 3.4);
      const islandHeight = tier >= 4 ? range(rng, 24, 34) : range(rng, 18, 28);
      const islandCenterX = tier >= 4 ? range(rng, -1.5, 1.5) : 0;
      const islandZ = startZ - range(rng, 18, 28);
      const islandHalfD = range(rng, 5.5, 7.5);
      islandBox = {
        id: `island-${index}`,
        minX: islandCenterX - islandHalfW,
        maxX: islandCenterX + islandHalfW,
        minY: 0,
        maxY: islandHeight,
        minZ: islandZ - islandHalfD,
        maxZ: islandZ + islandHalfD,
        kind: 'island',
      };
      chunk.buildings.push(islandBox);

      // Rooftop hazard on island in tier 2+
      const rooftopChance = tier === 2 ? 0.45 : tier === 3 ? 0.55 : 0.65;
      if (tier >= 2 && rng() < rooftopChance) {
        chunk.hazards.push({
          id: `haz-roof-${index}`,
          minX: islandCenterX - 1.1,
          maxX: islandCenterX + 1.1,
          minY: islandHeight,
          maxY: islandHeight + 2.2,
          minZ: islandZ - 1.2,
          maxZ: islandZ + 1.2,
          kind: 'rooftop',
        });
      }
    } else if (tier === 2 && rng() < 0.4) {
      // Occasional rooftop hazard on a lower flanking setback in Tier 2
      const side = rng() < 0.5 ? -1 : 1;
      const hz = startZ - range(rng, 14, 32);
      chunk.hazards.push({
        id: `haz-flank-roof-${index}`,
        minX: side < 0 ? -flankHalfWidth - 3 : flankHalfWidth + 0.5,
        maxX: side < 0 ? -flankHalfWidth - 0.5 : flankHalfWidth + 3,
        minY: 30,
        maxY: 32.5,
        minZ: hz - 1.5,
        maxZ: hz + 1.5,
        kind: 'rooftop',
      });
    }

    // 3. Moving Cranes (Tier 3+) & Flying Drones (Tier 3+)
    if (tier >= 3) {
      const craneChance = tier === 3 ? 0.45 : tier === 4 ? 0.6 : 0.75;
      if (rng() < craneChance) {
        const side = rng() < 0.5 ? -1 : 1;
        const craneZ = startZ - range(rng, 14, 24);
        const boomY = range(rng, 30, 33);
        const boomLength = range(rng, 6.5, 8.5);
        const sweepAmp = tier >= 5 ? 2.6 : 1.8;
        const baseX = side * (flankHalfWidth - boomLength * 0.5 - 0.5);
        const hazardId = `haz-crane-${index}`;
        const anchorId = `anc-crane-${index}`;

        chunk.hazards.push({
          id: hazardId,
          minX: baseX - boomLength * 0.5,
          maxX: baseX + boomLength * 0.5,
          minY: boomY,
          maxY: boomY + 1.6,
          minZ: craneZ - 1.1,
          maxZ: craneZ + 1.1,
          kind: 'crane',
        });

        chunk.craneMotions.push({
          hazardId,
          anchorId,
          pivotX: side * flankHalfWidth,
          pivotY: boomY,
          pivotZ: craneZ,
          boomLength,
          baseX,
          sweepAmplitude: sweepAmp,
          sweepSpeed: 1.1 + tier * 0.25,
          phase: rng() * Math.PI * 2,
        });

        // Grapple anchor suspended above the crane boom
        chunk.anchors.push({
          id: anchorId,
          x: Math.max(-10, Math.min(10, baseX)),
          y: boomY + 10.5,
          z: craneZ,
          kind: 'crane',
        });
      }

      const droneChance = tier === 3 ? 0.5 : tier === 4 ? 0.65 : 0.8;
      if (rng() < droneChance) {
        const droneCount = tier >= 5 && rng() < 0.4 ? 2 : 1;
        for (let d = 0; d < droneCount; d += 1) {
          const side = d === 0 ? (rng() < 0.5 ? -1 : 1) : -1;
          const droneZ = startZ - (d === 0 ? range(rng, 25, 36) : range(rng, 10, 18));
          const droneY = range(rng, 19, 25);
          const halfW = 1.6;
          const halfH = 1.0;
          const halfD = 1.3;
          // Keep drone bounded to one side lane so opposite lane stays unobstructed
          const baseX = side * range(rng, 3.6, 5.2);
          const patrolAmplitude = range(rng, 2.0, 2.8);
          const hazardId = `haz-drone-${index}-${d}`;

          chunk.hazards.push({
            id: hazardId,
            minX: baseX - halfW,
            maxX: baseX + halfW,
            minY: droneY - halfH,
            maxY: droneY + halfH,
            minZ: droneZ - halfD,
            maxZ: droneZ + halfD,
            kind: 'drone',
          });

          chunk.dronePatrols.push({
            hazardId,
            baseX,
            y: droneY,
            z: droneZ,
            halfWidth: halfW,
            halfHeight: halfH,
            halfDepth: halfD,
            patrolAmplitude,
            patrolSpeed: 1.4 + tier * 0.3,
            phase: rng() * Math.PI * 2,
          });
        }
      }
    }

    // 4. Anchor chain (always >= 3 anchors in chunk, or >= 4 in starter tier)
    const desiredAnchors = tier === 1 ? 4 : 3;
    const spacing = CHUNK_DEPTH / desiredAnchors;
    for (let a = 0; a < desiredAnchors; a += 1) {
      const targetZ = startZ - (a + 0.5) * spacing + range(rng, -1.2, 1.2);
      const clampedZ = Math.max(endZ + 3, Math.min(startZ - 3, targetZ));

      // Skip adding an extra anchor right on top of a crane anchor
      const nearExisting = chunk.anchors.some((existing) => Math.abs(existing.z - clampedZ) < 5);
      if (nearExisting) {
        continue;
      }

      const side = (index + a) % 2 === 0 ? -1 : 1;
      let kind: AnchorPoint['kind'] = 'building';
      let anchorX = side * Math.min(11.5, flankHalfWidth - 0.5);
      let anchorY = range(rng, 37, 43);

      if (isPark) {
        kind = 'park';
        anchorX = side * range(rng, 4.5, 9.5);
        anchorY = range(rng, 36, 40.5);
      } else if (isBrooklyn && chunk.buildings.some((b) => b.kind === 'bridge' && Math.abs((b.minZ + b.maxZ) * 0.5 - clampedZ) < 8)) {
        kind = 'bridge';
        anchorX = side * range(rng, 2.5, 6.5);
        anchorY = 43.5;
      }

      chunk.anchors.push({
        id: `anc-${index}-${a}`,
        x: anchorX,
        y: anchorY,
        z: clampedZ,
        kind,
      });
    }

    chunk.anchors.sort((a, b) => b.z - a.z);

    // 5. Coin swing arcs / trails & rare Diamonds
    const laneSide = islandBox ? (rng() < 0.5 ? -1 : 1) * 6.2 : range(rng, -5.5, 5.5);
    const coinCount = 6;
    for (let c = 0; c < coinCount; c += 1) {
      const t = (c + 0.5) / coinCount;
      const cz = startZ - 4 - t * (CHUNK_DEPTH - 8);
      // Parabolic swing arc: dips down in the middle and rises at launch/entry
      const arcDip = 4 * t * (1 - t);
      const cy = 28 - arcDip * 10;
      const cx = laneSide;

      if (pointClearOfWorld(cx, cy, cz, chunk.buildings, chunk.hazards, 1.0, 1.2)) {
        chunk.coins.push({
          id: `coin-${index}-${c}`,
          x: cx,
          y: cy,
          z: cz,
          collected: false,
        });
      }
    }

    // Rare diamond spawn (~28% of chunks past chunk 0)
    if (index >= 1 && rng() < 0.28) {
      const dz = startZ - range(rng, 14, 32);
      const dx = islandBox ? islandBox.minX + (islandBox.maxX - islandBox.minX) * 0.5 : range(rng, -6, 6);
      const dy = islandBox ? Math.max(33, islandBox.maxY + 4) : range(rng, 32, 37);
      if (pointClearOfWorld(dx, dy, dz, chunk.buildings, chunk.hazards, 1.0, 1.4)) {
        chunk.diamonds.push({
          id: `dia-${index}`,
          x: dx,
          y: dy,
          z: dz,
          collected: false,
        });
      }
    }
  }

  private populateSafeFallbackChunk(chunk: WorldChunkData, index: number): void {
    resetChunk(chunk);
    const startZ = -index * CHUNK_DEPTH;
    const endZ = startZ - CHUNK_DEPTH;
    const biome = getBiomeDefAtDistance(index * CHUNK_DEPTH);

    chunk.index = index;
    chunk.startZ = startZ;
    chunk.endZ = endZ;
    chunk.biomeId = biome.id;
    chunk.difficultyTier = getDifficultyTier(index * CHUNK_DEPTH);

    for (const side of [-1, 1] as const) {
      chunk.buildings.push({
        id: `fb-b-${index}-${side < 0 ? 'L' : 'R'}`,
        minX: side < 0 ? -26 : CORRIDOR_HALF_WIDTH,
        maxX: side < 0 ? -CORRIDOR_HALF_WIDTH : 26,
        minY: 0,
        maxY: 42,
        minZ: endZ + 0.5,
        maxZ: startZ - 0.5,
        kind: 'flanking',
      });
    }

    chunk.anchors.push(
      { id: `fb-a-${index}-0`, x: -8, y: 39, z: startZ - 9, kind: 'building' },
      { id: `fb-a-${index}-1`, x: 8, y: 40, z: startZ - 23, kind: 'building' },
      { id: `fb-a-${index}-2`, x: -8, y: 39, z: startZ - 37, kind: 'building' },
    );

    for (let c = 0; c < 5; c += 1) {
      chunk.coins.push({
        id: `fb-c-${index}-${c}`,
        x: 0,
        y: 22,
        z: startZ - 6 - c * 8,
        collected: false,
      });
    }
  }
}
