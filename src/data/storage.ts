import { CHARACTERS, ROPES, getCharacterById, getRopeById } from './catalog';

export const SAVE_KEY = 'skyline_swingers_save_v1';

const DEFAULT_CHARACTER_ID = 'classic-web-hero';
const DEFAULT_ROPE_ID = 'classic-white';

export interface GameSettings {
  musicVolume: number;
  sfxVolume: number;
  quality: 'high' | 'performance';
  showSpeed: boolean;
}

export interface SaveData {
  coins: number;
  diamonds: number;
  bestDistance: number;
  unlockedCharacters: string[];
  unlockedRopes: string[];
  equippedCharacter: string;
  equippedRope: string;
  settings: GameSettings;
}

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const VALID_CHARACTER_IDS = new Set(CHARACTERS.map((character) => character.id));
const VALID_ROPE_IDS = new Set(ROPES.map((rope) => rope.id));

const NOOP_STORAGE: StorageAdapter = {
  getItem(): string | null {
    return null;
  },
  setItem(): void {
    // No-op when localStorage is unavailable (e.g. headless Node tests)
  },
};

function resolveAdapter(adapter?: StorageAdapter): StorageAdapter {
  if (adapter) {
    return adapter;
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore SecurityError in restricted browser contexts
  }
  return NOOP_STORAGE;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeNonNegativeInt(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return Math.floor(value);
}

function sanitizeNonNegativeNumber(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return value;
}

function clampUnit(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function sanitizeUnlockedIds(
  value: unknown,
  validIds: Set<string>,
  requiredDefaultId: string,
): string[] {
  const result = [requiredDefaultId];
  const seen = new Set<string>([requiredDefaultId]);

  if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry === 'string' && validIds.has(entry) && !seen.has(entry)) {
        seen.add(entry);
        result.push(entry);
      }
    }
  }

  return result;
}

function sanitizeSettings(value: unknown, defaults: GameSettings): GameSettings {
  if (!isPlainObject(value)) {
    return { ...defaults };
  }

  return {
    musicVolume: clampUnit(value.musicVolume, defaults.musicVolume),
    sfxVolume: clampUnit(value.sfxVolume, defaults.sfxVolume),
    quality:
      value.quality === 'high' || value.quality === 'performance'
        ? value.quality
        : defaults.quality,
    showSpeed: typeof value.showSpeed === 'boolean' ? value.showSpeed : defaults.showSpeed,
  };
}

export function createDefaultSave(): SaveData {
  return {
    coins: 0,
    diamonds: 0,
    bestDistance: 0,
    unlockedCharacters: [DEFAULT_CHARACTER_ID],
    unlockedRopes: [DEFAULT_ROPE_ID],
    equippedCharacter: DEFAULT_CHARACTER_ID,
    equippedRope: DEFAULT_ROPE_ID,
    settings: {
      musicVolume: 0.7,
      sfxVolume: 0.85,
      quality: 'high',
      showSpeed: true,
    },
  };
}

export function loadSave(adapter?: StorageAdapter): SaveData {
  const defaults = createDefaultSave();
  const storage = resolveAdapter(adapter);

  let raw: string | null = null;
  try {
    raw = storage.getItem(SAVE_KEY);
  } catch {
    return defaults;
  }

  if (!raw) {
    return defaults;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return defaults;
  }

  if (!isPlainObject(parsed)) {
    return defaults;
  }

  const unlockedCharacters = sanitizeUnlockedIds(
    parsed.unlockedCharacters,
    VALID_CHARACTER_IDS,
    DEFAULT_CHARACTER_ID,
  );
  const unlockedRopes = sanitizeUnlockedIds(
    parsed.unlockedRopes,
    VALID_ROPE_IDS,
    DEFAULT_ROPE_ID,
  );

  const equippedCharacter =
    typeof parsed.equippedCharacter === 'string' &&
    unlockedCharacters.includes(parsed.equippedCharacter)
      ? parsed.equippedCharacter
      : DEFAULT_CHARACTER_ID;

  const equippedRope =
    typeof parsed.equippedRope === 'string' && unlockedRopes.includes(parsed.equippedRope)
      ? parsed.equippedRope
      : DEFAULT_ROPE_ID;

  return {
    coins: sanitizeNonNegativeInt(parsed.coins, defaults.coins),
    diamonds: sanitizeNonNegativeInt(parsed.diamonds, defaults.diamonds),
    bestDistance: sanitizeNonNegativeNumber(parsed.bestDistance, defaults.bestDistance),
    unlockedCharacters,
    unlockedRopes,
    equippedCharacter,
    equippedRope,
    settings: sanitizeSettings(parsed.settings, defaults.settings),
  };
}

export function saveState(data: SaveData, adapter?: StorageAdapter): void {
  const storage = resolveAdapter(adapter);
  try {
    storage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or restricted-environment errors
  }
}

export function unlockCharacter(data: SaveData, id: string): { ok: boolean; data: SaveData } {
  const character = getCharacterById(id);
  if (!character) {
    return { ok: false, data };
  }
  if (data.unlockedCharacters.includes(id)) {
    return { ok: false, data };
  }
  if (data.coins < character.price) {
    return { ok: false, data };
  }

  return {
    ok: true,
    data: {
      ...data,
      coins: data.coins - character.price,
      unlockedCharacters: [...data.unlockedCharacters, id],
    },
  };
}

export function equipCharacter(data: SaveData, id: string): SaveData {
  if (!VALID_CHARACTER_IDS.has(id) || !data.unlockedCharacters.includes(id)) {
    return data;
  }
  if (data.equippedCharacter === id) {
    return data;
  }
  return {
    ...data,
    equippedCharacter: id,
  };
}

export function unlockRope(data: SaveData, id: string): { ok: boolean; data: SaveData } {
  const rope = getRopeById(id);
  if (!rope) {
    return { ok: false, data };
  }
  if (data.unlockedRopes.includes(id)) {
    return { ok: false, data };
  }
  if (data.coins < rope.price) {
    return { ok: false, data };
  }

  return {
    ok: true,
    data: {
      ...data,
      coins: data.coins - rope.price,
      unlockedRopes: [...data.unlockedRopes, id],
    },
  };
}

export function equipRope(data: SaveData, id: string): SaveData {
  if (!VALID_ROPE_IDS.has(id) || !data.unlockedRopes.includes(id)) {
    return data;
  }
  if (data.equippedRope === id) {
    return data;
  }
  return {
    ...data,
    equippedRope: id,
  };
}

export function reviveCostForCount(revivesUsedInRun: number): number {
  if (!Number.isFinite(revivesUsedInRun) || revivesUsedInRun <= 0) {
    return 1;
  }
  return Math.floor(revivesUsedInRun) + 1;
}

export function spendReviveDiamond(data: SaveData, cost: number): { ok: boolean; data: SaveData } {
  if (!Number.isFinite(cost) || cost <= 0) {
    return { ok: false, data };
  }
  const safeCost = Math.floor(cost);
  if (data.diamonds < safeCost) {
    return { ok: false, data };
  }
  return {
    ok: true,
    data: {
      ...data,
      diamonds: data.diamonds - safeCost,
    },
  };
}

export function recordRunResult(
  data: SaveData,
  distance: number,
  coins: number,
  diamonds: number,
): { data: SaveData; isNewBest: boolean } {
  const safeDistance = sanitizeNonNegativeNumber(distance, 0);
  const safeCoins = sanitizeNonNegativeInt(coins, 0);
  const safeDiamonds = sanitizeNonNegativeInt(diamonds, 0);

  const isNewBest = safeDistance > data.bestDistance;

  return {
    isNewBest,
    data: {
      ...data,
      coins: data.coins + safeCoins,
      diamonds: data.diamonds + safeDiamonds,
      bestDistance: isNewBest ? safeDistance : data.bestDistance,
    },
  };
}

export function resetSave(adapter?: StorageAdapter): SaveData {
  const fresh = createDefaultSave();
  saveState(fresh, adapter);
  return fresh;
}
