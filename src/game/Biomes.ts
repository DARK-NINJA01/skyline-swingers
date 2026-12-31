import { BIOMES, type BiomeDef } from '../data/catalog';

export const BIOME_TRANSITION_SPAN = 150;
const BIOME_SEGMENT_LENGTH = 600;

export interface BiomeEnvironment {
  primaryBiomeId: string;
  secondaryBiomeId: string;
  blend: number;
  skyTop: string;
  skyBottom: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  buildingAccent: string;
  emissiveStrength: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const parsed = Number.parseInt(clean, 16);
  return [(parsed >> 16) & 0xff, (parsed >> 8) & 0xff, parsed & 0xff];
}

function toHexChannel(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0');
}

function lerpHexColor(hexA: string, hexB: string, t: number): string {
  if (t <= 0) {
    return hexA;
  }
  if (t >= 1) {
    return hexB;
  }
  const [r1, g1, b1] = parseHexColor(hexA);
  const [r2, g2, b2] = parseHexColor(hexB);
  const r = toHexChannel(lerp(r1, r2, t));
  const g = toHexChannel(lerp(g1, g2, t));
  const b = toHexChannel(lerp(b1, b2, t));
  return `#${r}${g}${b}`;
}

export function getBiomeDefAtDistance(distanceMeters: number): BiomeDef {
  const safeDistance = Number.isFinite(distanceMeters) ? Math.max(0, distanceMeters) : 0;
  const cycleLength = BIOMES.length * BIOME_SEGMENT_LENGTH;
  const cycleDist = safeDistance % cycleLength;
  const segmentIndex = Math.floor(cycleDist / BIOME_SEGMENT_LENGTH) % BIOMES.length;
  return BIOMES[segmentIndex];
}

export function getBiomeEnvironment(distanceMeters: number): BiomeEnvironment {
  const safeDistance = Number.isFinite(distanceMeters) ? Math.max(0, distanceMeters) : 0;
  const cycleLength = BIOMES.length * BIOME_SEGMENT_LENGTH;
  const cycleDist = safeDistance % cycleLength;
  const segmentIndex = Math.floor(cycleDist / BIOME_SEGMENT_LENGTH) % BIOMES.length;
  const nextIndex = (segmentIndex + 1) % BIOMES.length;

  const primary = BIOMES[segmentIndex];
  const next = BIOMES[nextIndex];

  const distInSegment = cycleDist - segmentIndex * BIOME_SEGMENT_LENGTH;
  const transitionStart = BIOME_SEGMENT_LENGTH - BIOME_TRANSITION_SPAN;
  const blend =
    distInSegment > transitionStart
      ? Math.min(1, Math.max(0, (distInSegment - transitionStart) / BIOME_TRANSITION_SPAN))
      : 0;

  return {
    primaryBiomeId: primary.id,
    secondaryBiomeId: blend > 0 ? next.id : primary.id,
    blend,
    skyTop: lerpHexColor(primary.skyTop, next.skyTop, blend),
    skyBottom: lerpHexColor(primary.skyBottom, next.skyBottom, blend),
    fogColor: lerpHexColor(primary.fogColor, next.fogColor, blend),
    fogDensity: lerp(primary.fogDensity, next.fogDensity, blend),
    sunColor: lerpHexColor(primary.sunColor, next.sunColor, blend),
    sunIntensity: lerp(primary.sunIntensity, next.sunIntensity, blend),
    hemiSky: lerpHexColor(primary.hemiSky, next.hemiSky, blend),
    hemiGround: lerpHexColor(primary.hemiGround, next.hemiGround, blend),
    buildingAccent: lerpHexColor(primary.buildingAccent, next.buildingAccent, blend),
    emissiveStrength: lerp(primary.emissiveStrength, next.emissiveStrength, blend),
  };
}
