export interface CharacterDef {
  id: string;
  name: string;
  price: number;
  description: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  cosmeticOnly: true;
}

export interface RopeDef {
  id: string;
  name: string;
  price: number;
  description: string;
  color: string;
  glowColor: string;
  particleColor: string;
  rainbow?: boolean;
}

export interface BiomeDef {
  id: string;
  name: string;
  startDistance: number;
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

export const CHARACTERS: CharacterDef[] = [
  {
    id: 'classic-web-hero',
    name: 'Classic Web Hero',
    price: 0,
    description: 'Crimson and cobalt athletic suit with crisp white visor eyes and web chest emblem.',
    primaryColor: '#d92638',
    secondaryColor: '#1d4ed8',
    accentColor: '#f8fafc',
    cosmeticOnly: true,
  },
  {
    id: 'jungle-explorer',
    name: 'Jungle Explorer',
    price: 500,
    description: 'Adventurer vest, leaf-green scarf, weathered satchel strap, and golden bracers.',
    primaryColor: '#8b5e34',
    secondaryColor: '#2e7d32',
    accentColor: '#facc15',
    cosmeticOnly: true,
  },
  {
    id: 'shadow-runner',
    name: 'Shadow Runner',
    price: 1000,
    description: 'Matte obsidian stealth suit with hooded cowl, glowing slate eyes, and dark cloak ribbon.',
    primaryColor: '#18181b',
    secondaryColor: '#3f3f46',
    accentColor: '#94a3b8',
    cosmeticOnly: true,
  },
  {
    id: 'neon-phantom',
    name: 'Neon Phantom',
    price: 1800,
    description: 'Sleek dark-chrome cybernetic suit with pulsing cyan circuit lines and translucent visor.',
    primaryColor: '#0f172a',
    secondaryColor: '#1e293b',
    accentColor: '#00f5ff',
    cosmeticOnly: true,
  },
  {
    id: 'urban-ninja',
    name: 'Urban Ninja',
    price: 2500,
    description: 'Charcoal and crimson street-shinobi wrap with streaming headband tails and armored shin guards.',
    primaryColor: '#27272a',
    secondaryColor: '#b91c1c',
    accentColor: '#fca5a5',
    cosmeticOnly: true,
  },
  {
    id: 'cyber-swinger',
    name: 'Cyber Swinger',
    price: 3500,
    description: 'Mecha-plated titanium and amber frame with articulated thruster pack and glowing optic visor.',
    primaryColor: '#9ca3af',
    secondaryColor: '#374151',
    accentColor: '#f59e0b',
    cosmeticOnly: true,
  },
];

export const ROPES: RopeDef[] = [
  {
    id: 'classic-white',
    name: 'Classic White Web',
    price: 0,
    description: 'Crisp high-tension silver-white web strand with clean snap burst.',
    color: '#f8fafc',
    glowColor: '#e2e8f0',
    particleColor: '#ffffff',
  },
  {
    id: 'red-energy',
    name: 'Red Energy Rope',
    price: 250,
    description: 'Charged crimson plasma tether that leaves hot ruby sparks on release.',
    color: '#ef4444',
    glowColor: '#ff6b6b',
    particleColor: '#fca5a5',
  },
  {
    id: 'electric-blue',
    name: 'Electric Blue Cable',
    price: 400,
    description: 'High-voltage azure arc line crackling with cyan static flashes.',
    color: '#3b82f6',
    glowColor: '#38bdf8',
    particleColor: '#7dd3fc',
  },
  {
    id: 'golden-rope',
    name: 'Golden Rope',
    price: 650,
    description: 'Gleaming gilded grapple cord trailing warm sunburst shimmer.',
    color: '#f59e0b',
    glowColor: '#fde047',
    particleColor: '#fef08a',
  },
  {
    id: 'neon-green',
    name: 'Neon Green Rope',
    price: 900,
    description: 'Hyper-bright acid lime laser strand with vivid neon bloom.',
    color: '#22c55e',
    glowColor: '#4ade80',
    particleColor: '#86efac',
  },
  {
    id: 'shadow-black',
    name: 'Shadow Black Rope',
    price: 1200,
    description: 'Obsidian stealth cable rimmed with cool twilight violet wisps.',
    color: '#18181b',
    glowColor: '#64748b',
    particleColor: '#94a3b8',
  },
  {
    id: 'cosmic-purple',
    name: 'Cosmic Purple Rope',
    price: 1600,
    description: 'Nebula-infused ultraviolet cord scattering starlight motes.',
    color: '#a855f7',
    glowColor: '#e879f9',
    particleColor: '#f0abfc',
  },
  {
    id: 'rainbow-energy',
    name: 'Rainbow Energy Trail',
    price: 2500,
    description: 'Prismatic full-spectrum energy ribbon cycling vibrant colors in flight.',
    color: '#f43f5e',
    glowColor: '#22d3ee',
    particleColor: '#fde047',
    rainbow: true,
  },
];

export const BIOMES: BiomeDef[] = [
  {
    id: 'manhattan',
    name: 'Manhattan Downtown',
    startDistance: 0,
    skyTop: '#2b5876',
    skyBottom: '#f7b267',
    fogColor: '#e8b98a',
    fogDensity: 0.0042,
    sunColor: '#ffd28e',
    sunIntensity: 1.85,
    hemiSky: '#a8d5ff',
    hemiGround: '#4a3d4f',
    buildingAccent: '#60a5fa',
    emissiveStrength: 0.25,
  },
  {
    id: 'brooklyn',
    name: 'Brooklyn',
    startDistance: 600,
    skyTop: '#4a6fa5',
    skyBottom: '#f2c59f',
    fogColor: '#d9b59c',
    fogDensity: 0.0048,
    sunColor: '#ffc88a',
    sunIntensity: 1.65,
    hemiSky: '#c7d9f0',
    hemiGround: '#593e34',
    buildingAccent: '#d97757',
    emissiveStrength: 0.2,
  },
  {
    id: 'times-square',
    name: 'Times Square',
    startDistance: 1200,
    skyTop: '#1d1b4b',
    skyBottom: '#9d4edd',
    fogColor: '#4c2b73',
    fogDensity: 0.0052,
    sunColor: '#ff9ebb',
    sunIntensity: 1.15,
    hemiSky: '#7c5cff',
    hemiGround: '#241734',
    buildingAccent: '#f43f5e',
    emissiveStrength: 0.85,
  },
  {
    id: 'central-park',
    name: 'Central Park',
    startDistance: 1800,
    skyTop: '#1e88e5',
    skyBottom: '#bae6fd',
    fogColor: '#b8e1f5',
    fogDensity: 0.0036,
    sunColor: '#fff5d6',
    sunIntensity: 2.0,
    hemiSky: '#dbeafe',
    hemiGround: '#2f5d3a',
    buildingAccent: '#34d399',
    emissiveStrength: 0.15,
  },
  {
    id: 'financial-district',
    name: 'Financial District',
    startDistance: 2400,
    skyTop: '#243b55',
    skyBottom: '#8fb3cc',
    fogColor: '#8ba4b8',
    fogDensity: 0.0045,
    sunColor: '#e2f1ff',
    sunIntensity: 1.75,
    hemiSky: '#cbd5e1',
    hemiGround: '#334155',
    buildingAccent: '#38bdf8',
    emissiveStrength: 0.35,
  },
  {
    id: 'night-city',
    name: 'Night City',
    startDistance: 3000,
    skyTop: '#050816',
    skyBottom: '#0f1f3d',
    fogColor: '#0b152c',
    fogDensity: 0.0058,
    sunColor: '#7dd3fc',
    sunIntensity: 0.85,
    hemiSky: '#1e3a8a',
    hemiGround: '#090d16',
    buildingAccent: '#00f5ff',
    emissiveStrength: 1.0,
  },
];

export function getCharacterById(id: string): CharacterDef | undefined {
  return CHARACTERS.find((character) => character.id === id);
}

export function getRopeById(id: string): RopeDef | undefined {
  return ROPES.find((rope) => rope.id === id);
}
