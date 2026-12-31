import * as THREE from 'three';
import { BIOMES, type BiomeDef } from '../data/catalog';

export type RenderQuality = 'high' | 'performance';

interface BiomePalette {
  wallBase: string;
  wallTrim: string;
  windowLit: string;
  windowAlt: string;
  windowDark: string;
}

const BIOME_PALETTES: Record<string, BiomePalette> = {
  manhattan: {
    wallBase: '#334155',
    wallTrim: '#475569',
    windowLit: '#fde68a',
    windowAlt: '#93c5fd',
    windowDark: '#1e293b',
  },
  brooklyn: {
    wallBase: '#7c3f2c',
    wallTrim: '#5c2d1f',
    windowLit: '#fed7aa',
    windowAlt: '#fef08a',
    windowDark: '#2c1812',
  },
  'times-square': {
    wallBase: '#1e1b4b',
    wallTrim: '#312e81',
    windowLit: '#f43f5e',
    windowAlt: '#22d3ee',
    windowDark: '#0f172a',
  },
  'central-park': {
    wallBase: '#78716c',
    wallTrim: '#a8a29e',
    windowLit: '#fef9c3',
    windowAlt: '#bae6fd',
    windowDark: '#292524',
  },
  'financial-district': {
    wallBase: '#1e293b',
    wallTrim: '#64748b',
    windowLit: '#e0f2fe',
    windowAlt: '#38bdf8',
    windowDark: '#0f172a',
  },
  'night-city': {
    wallBase: '#090d16',
    wallTrim: '#1e293b',
    windowLit: '#00f5ff',
    windowAlt: '#e879f9',
    windowDark: '#030712',
  },
};

function findBiome(biomeId: string): BiomeDef {
  return BIOMES.find((b) => b.id === biomeId) ?? BIOMES[0];
}

function getPalette(biomeId: string): BiomePalette {
  return BIOME_PALETTES[biomeId] ?? BIOME_PALETTES.manhattan;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const num = Number.parseInt(clean, 16);
  if (!Number.isFinite(num)) {
    return [128, 128, 128];
  }
  return [(num >> 16) & 0xff, (num >> 8) & 0xff, num & 0xff];
}

function createDataTextureFallback(primaryHex: string, accentHex: string): THREE.DataTexture {
  const width = 4;
  const height = 4;
  const data = new Uint8Array(width * height * 4);
  const [r1, g1, b1] = hexToRgb(primaryHex);
  const [r2, g2, b2] = hexToRgb(accentHex);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const useAccent = (x + y) % 2 === 0;
      data[idx] = useAccent ? r2 : r1;
      data[idx + 1] = useAccent ? g2 : g1;
      data[idx + 2] = useAccent ? b2 : b1;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBuildingCanvasTexture(
  biomeId: string,
  emissiveOnly: boolean,
): THREE.Texture {
  const palette = getPalette(biomeId);
  if (typeof document === 'undefined') {
    return createDataTextureFallback(
      emissiveOnly ? '#000000' : palette.wallBase,
      palette.windowLit,
    );
  }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return createDataTextureFallback(palette.wallBase, palette.windowLit);
  }

  ctx.fillStyle = emissiveOnly ? '#000000' : palette.wallBase;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (!emissiveOnly) {
    ctx.fillStyle = palette.wallTrim;
    for (let y = 0; y < canvas.height; y += 32) {
      ctx.fillRect(0, y, canvas.width, 4);
    }
  }

  const cols = 8;
  const rows = 16;
  const cellW = canvas.width / cols;
  const cellH = canvas.height / rows;

  let seed = 17;
  for (let i = 0; i < biomeId.length; i += 1) {
    seed = (seed * 31 + biomeId.charCodeAt(i)) >>> 0;
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const roll = (seed >>> 16) / 65536;
      const padX = 5;
      const padY = 6;
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      if (roll < 0.42) {
        ctx.fillStyle = palette.windowLit;
        ctx.fillRect(wx, wy, ww, wh);
      } else if (roll < 0.62) {
        ctx.fillStyle = palette.windowAlt;
        ctx.fillRect(wx, wy, ww, wh);
      } else if (!emissiveOnly) {
        ctx.fillStyle = palette.windowDark;
        ctx.fillRect(wx, wy, ww, wh);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRoadCanvasTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    return createDataTextureFallback('#1e293b', '#facc15');
  }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return createDataTextureFallback('#1e293b', '#facc15');
  }

  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle asphalt grain
  ctx.fillStyle = '#27272a';
  for (let i = 0; i < 180; i += 1) {
    const gx = (i * 53) % 256;
    const gy = (i * 97) % 256;
    ctx.fillRect(gx, gy, 3, 3);
  }

  // Sidewalk curbs
  ctx.fillStyle = '#3f3f46';
  ctx.fillRect(0, 0, 18, 256);
  ctx.fillRect(238, 0, 18, 256);

  // Double yellow center line
  ctx.fillStyle = '#facc15';
  ctx.fillRect(121, 0, 4, 256);
  ctx.fillRect(131, 0, 4, 256);

  // Dashed white lane markers
  ctx.fillStyle = '#e2e8f0';
  for (let y = 12; y < 256; y += 64) {
    ctx.fillRect(68, y, 4, 34);
    ctx.fillRect(184, y, 4, 34);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 24);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const BILLBOARD_DESIGNS = [
  { bg: '#0f172a', accent: '#00f5ff', stripe: '#38bdf8', label: 'SKYLINE' },
  { bg: '#2e1065', accent: '#f43f5e', stripe: '#fde047', label: 'SWING!' },
  { bg: '#064e3b', accent: '#4ade80', stripe: '#a7f3d0', label: 'HYPER' },
  { bg: '#450a0a', accent: '#fb923c', stripe: '#fef08a', label: 'RUSH' },
];

function createBillboardTexture(variant: number): THREE.Texture {
  const index = Math.abs(Math.floor(variant)) % BILLBOARD_DESIGNS.length;
  const design = BILLBOARD_DESIGNS[index];

  if (typeof document === 'undefined') {
    return createDataTextureFallback(design.bg, design.accent);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return createDataTextureFallback(design.bg, design.accent);
  }

  ctx.fillStyle = design.bg;
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = design.accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 116);

  ctx.fillStyle = design.stripe;
  ctx.fillRect(16, 18, 224, 10);
  ctx.fillRect(16, 100, 224, 10);

  ctx.fillStyle = design.accent;
  ctx.font = 'bold 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(design.label, 128, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class TextureCache {
  private readonly buildingMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly islandMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly billboardMaterials = new Map<number, THREE.MeshBasicMaterial>();
  private readonly textures: THREE.Texture[] = [];
  private roadMaterial: THREE.MeshStandardMaterial | null = null;

  getBuildingMaterial(biomeId: string, quality: RenderQuality): THREE.MeshStandardMaterial {
    const key = `${biomeId}:${quality}`;
    const existing = this.buildingMaterials.get(key);
    if (existing) {
      return existing;
    }

    const biome = findBiome(biomeId);
    const map = createBuildingCanvasTexture(biome.id, false);
    this.textures.push(map);

    let emissiveMap: THREE.Texture | null = null;
    if (quality === 'high') {
      emissiveMap = createBuildingCanvasTexture(biome.id, true);
      this.textures.push(emissiveMap);
    }

    const material = new THREE.MeshStandardMaterial({
      map,
      roughness: quality === 'high' ? 0.65 : 0.85,
      metalness: quality === 'high' ? 0.25 : 0.1,
      emissive: new THREE.Color(biome.buildingAccent),
      emissiveMap: quality === 'high' ? emissiveMap : null,
      emissiveIntensity: quality === 'high' ? Math.max(0.2, biome.emissiveStrength) : 0.08,
    });

    this.buildingMaterials.set(key, material);
    return material;
  }

  getIslandMaterial(biomeId: string): THREE.MeshStandardMaterial {
    const existing = this.islandMaterials.get(biomeId);
    if (existing) {
      return existing;
    }

    const biome = findBiome(biomeId);
    const map = createBuildingCanvasTexture(biome.id, false);
    const emissiveMap = createBuildingCanvasTexture(biome.id, true);
    this.textures.push(map, emissiveMap);

    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#e2e8f0'),
      map,
      roughness: 0.45,
      metalness: 0.35,
      emissive: new THREE.Color(biome.buildingAccent),
      emissiveMap,
      emissiveIntensity: Math.max(0.35, biome.emissiveStrength),
    });

    this.islandMaterials.set(biomeId, material);
    return material;
  }

  getBillboardMaterial(variant: number): THREE.MeshBasicMaterial {
    const normalized = Math.abs(Math.floor(variant)) % BILLBOARD_DESIGNS.length;
    const existing = this.billboardMaterials.get(normalized);
    if (existing) {
      return existing;
    }

    const map = createBillboardTexture(normalized);
    this.textures.push(map);

    const material = new THREE.MeshBasicMaterial({
      map,
    });

    this.billboardMaterials.set(normalized, material);
    return material;
  }

  getRoadMaterial(): THREE.MeshStandardMaterial {
    if (this.roadMaterial) {
      return this.roadMaterial;
    }

    const map = createRoadCanvasTexture();
    this.textures.push(map);

    this.roadMaterial = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.9,
      metalness: 0.05,
    });
    return this.roadMaterial;
  }

  dispose(): void {
    for (const mat of this.buildingMaterials.values()) {
      mat.dispose();
    }
    this.buildingMaterials.clear();

    for (const mat of this.islandMaterials.values()) {
      mat.dispose();
    }
    this.islandMaterials.clear();

    for (const mat of this.billboardMaterials.values()) {
      mat.dispose();
    }
    this.billboardMaterials.clear();

    if (this.roadMaterial) {
      this.roadMaterial.dispose();
      this.roadMaterial = null;
    }

    for (const tex of this.textures) {
      tex.dispose();
    }
    this.textures.length = 0;
  }
}
