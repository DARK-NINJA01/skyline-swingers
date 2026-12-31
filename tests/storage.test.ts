import { describe, it, expect } from 'vitest';
import { CHARACTERS, ROPES, BIOMES } from '../src/data/catalog';
import {
  SAVE_KEY,
  createDefaultSave,
  loadSave,
  saveState,
  unlockCharacter,
  equipCharacter,
  unlockRope,
  equipRope,
  reviveCostForCount,
  spendReviveDiamond,
  recordRunResult,
  resetSave,
  type StorageAdapter,
} from '../src/data/storage';

function createMemoryStorage(initial: Record<string, string> = {}): StorageAdapter & { store: Map<string, string> } {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
  };
}

describe('catalog data', () => {
  it('defines the 6 original characters with expected IDs and prices', () => {
    expect(CHARACTERS.map((c) => [c.id, c.price])).toEqual([
      ['classic-web-hero', 0],
      ['jungle-explorer', 500],
      ['shadow-runner', 1000],
      ['neon-phantom', 1800],
      ['urban-ninja', 2500],
      ['cyber-swinger', 3500],
    ]);
  });

  it('defines the 8 rope skins with expected IDs and prices', () => {
    expect(ROPES.map((r) => [r.id, r.price])).toEqual([
      ['classic-white', 0],
      ['red-energy', 250],
      ['electric-blue', 400],
      ['golden-rope', 650],
      ['neon-green', 900],
      ['shadow-black', 1200],
      ['cosmic-purple', 1600],
      ['rainbow-energy', 2500],
    ]);
  });

  it('defines the 6 NYC biomes with expected start distances and lighting properties', () => {
    expect(BIOMES.map((b) => [b.id, b.startDistance])).toEqual([
      ['manhattan', 0],
      ['brooklyn', 600],
      ['times-square', 1200],
      ['central-park', 1800],
      ['financial-district', 2400],
      ['night-city', 3000],
    ]);
    for (const biome of BIOMES) {
      expect(biome.skyTop).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(biome.skyBottom).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(biome.fogColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(biome.fogDensity).toBeGreaterThan(0);
      expect(biome.sunColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(biome.sunIntensity).toBeGreaterThan(0);
      expect(biome.hemiSky).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(biome.hemiGround).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(biome.buildingAccent).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(biome.emissiveStrength).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('offline save persistence', () => {
  it('returns default state when storage is empty', () => {
    const adapter = createMemoryStorage();
    const save = loadSave(adapter);

    expect(save).toEqual({
      coins: 0,
      diamonds: 0,
      bestDistance: 0,
      unlockedCharacters: ['classic-web-hero'],
      unlockedRopes: ['classic-white'],
      equippedCharacter: 'classic-web-hero',
      equippedRope: 'classic-white',
      settings: {
        musicVolume: 0.7,
        sfxVolume: 0.85,
        quality: 'high',
        showSpeed: true,
      },
    });
  });

  it('unlocks characters and ropes when coins are sufficient and rejects when insufficient', () => {
    const base = { ...createDefaultSave(), coins: 600 };

    const charSuccess = unlockCharacter(base, 'jungle-explorer');
    expect(charSuccess.ok).toBe(true);
    expect(charSuccess.data.coins).toBe(100);
    expect(charSuccess.data.unlockedCharacters).toContain('jungle-explorer');

    const charFail = unlockCharacter(charSuccess.data, 'shadow-runner');
    expect(charFail.ok).toBe(false);
    expect(charFail.data.coins).toBe(100);
    expect(charFail.data.unlockedCharacters).not.toContain('shadow-runner');

    const ropeBase = { ...createDefaultSave(), coins: 300 };
    const ropeSuccess = unlockRope(ropeBase, 'red-energy');
    expect(ropeSuccess.ok).toBe(true);
    expect(ropeSuccess.data.coins).toBe(50);
    expect(ropeSuccess.data.unlockedRopes).toContain('red-energy');

    const ropeFail = unlockRope(ropeSuccess.data, 'electric-blue');
    expect(ropeFail.ok).toBe(false);
    expect(ropeFail.data.coins).toBe(50);
    expect(ropeFail.data.unlockedRopes).not.toContain('electric-blue');

    const unknownChar = unlockCharacter(base, 'unknown-hero');
    expect(unknownChar.ok).toBe(false);
    expect(unknownChar.data.coins).toBe(600);
  });

  it('validates equip requests and ignores locked or unknown character/rope IDs', () => {
    const unlocked = unlockCharacter({ ...createDefaultSave(), coins: 500 }, 'jungle-explorer').data;
    const equipped = equipCharacter(unlocked, 'jungle-explorer');
    expect(equipped.equippedCharacter).toBe('jungle-explorer');

    const rejectedChar = equipCharacter(equipped, 'cyber-swinger');
    expect(rejectedChar.equippedCharacter).toBe('jungle-explorer');

    const unlockedRope = unlockRope({ ...equipped, coins: 250 }, 'red-energy').data;
    const equippedRope = equipRope(unlockedRope, 'red-energy');
    expect(equippedRope.equippedRope).toBe('red-energy');

    const rejectedRope = equipRope(equippedRope, 'rainbow-energy');
    expect(rejectedRope.equippedRope).toBe('red-energy');
  });

  it('computes escalating revive diamond cost per run', () => {
    expect(reviveCostForCount(0)).toBe(1);
    expect(reviveCostForCount(1)).toBe(2);
    expect(reviveCostForCount(2)).toBe(3);
  });

  it('spends revive diamonds only when balance covers cost', () => {
    const rich = { ...createDefaultSave(), diamonds: 3 };

    const first = spendReviveDiamond(rich, 1);
    expect(first.ok).toBe(true);
    expect(first.data.diamonds).toBe(2);

    const second = spendReviveDiamond(first.data, 2);
    expect(second.ok).toBe(true);
    expect(second.data.diamonds).toBe(0);

    const third = spendReviveDiamond(second.data, 1);
    expect(third.ok).toBe(false);
    expect(third.data.diamonds).toBe(0);
  });

  it('records run results, accumulates currencies, and tracks new best distance', () => {
    const start = createDefaultSave();

    const firstRun = recordRunResult(start, 450, 120, 2);
    expect(firstRun.isNewBest).toBe(true);
    expect(firstRun.data.bestDistance).toBe(450);
    expect(firstRun.data.coins).toBe(120);
    expect(firstRun.data.diamonds).toBe(2);

    const slowerRun = recordRunResult(firstRun.data, 300, 80, 1);
    expect(slowerRun.isNewBest).toBe(false);
    expect(slowerRun.data.bestDistance).toBe(450);
    expect(slowerRun.data.coins).toBe(200);
    expect(slowerRun.data.diamonds).toBe(3);

    const tieRun = recordRunResult(slowerRun.data, 450, 10, 0);
    expect(tieRun.isNewBest).toBe(false);
    expect(tieRun.data.bestDistance).toBe(450);
  });

  it('falls back gracefully on corrupted or partial JSON without throwing', () => {
    const corruptedAdapter = createMemoryStorage({
      [SAVE_KEY]: '{not valid json!!!',
    });
    expect(() => loadSave(corruptedAdapter)).not.toThrow();
    expect(loadSave(corruptedAdapter)).toEqual(createDefaultSave());

    const wrongRootAdapter = createMemoryStorage({
      [SAVE_KEY]: '["unexpected", "array"]',
    });
    expect(loadSave(wrongRootAdapter)).toEqual(createDefaultSave());

    const partialAdapter = createMemoryStorage({
      [SAVE_KEY]: JSON.stringify({
        coins: 750,
        diamonds: -5,
        bestDistance: 'invalid',
        unlockedCharacters: ['jungle-explorer', 'fake-char', 42],
        equippedCharacter: 'cyber-swinger',
        settings: {
          musicVolume: 5,
          quality: 'ultra',
        },
      }),
    });
    const recovered = loadSave(partialAdapter);
    expect(recovered.coins).toBe(750);
    expect(recovered.diamonds).toBe(0);
    expect(recovered.bestDistance).toBe(0);
    expect(recovered.unlockedCharacters).toEqual(['classic-web-hero', 'jungle-explorer']);
    expect(recovered.equippedCharacter).toBe('classic-web-hero');
    expect(recovered.unlockedRopes).toEqual(['classic-white']);
    expect(recovered.equippedRope).toBe('classic-white');
    expect(recovered.settings).toEqual({
      musicVolume: 1,
      sfxVolume: 0.85,
      quality: 'high',
      showSpeed: true,
    });
  });

  it('persists and resets save state via StorageAdapter', () => {
    const adapter = createMemoryStorage();
    const modified = recordRunResult(createDefaultSave(), 900, 500, 4).data;
    saveState(modified, adapter);

    expect(loadSave(adapter).bestDistance).toBe(900);
    expect(loadSave(adapter).coins).toBe(500);

    const reset = resetSave(adapter);
    expect(reset).toEqual(createDefaultSave());
    expect(loadSave(adapter)).toEqual(createDefaultSave());
  });

  it('prevents double-charging on already unlocked items, preserves immutability, and safely no-ops without window.localStorage', () => {
    const start = { ...createDefaultSave(), coins: 1000 };
    const firstUnlock = unlockCharacter(start, 'jungle-explorer');
    expect(firstUnlock.ok).toBe(true);
    expect(start.coins).toBe(1000);
    expect(start.unlockedCharacters).toEqual(['classic-web-hero']);

    const duplicateUnlock = unlockCharacter(firstUnlock.data, 'jungle-explorer');
    expect(duplicateUnlock.ok).toBe(false);
    expect(duplicateUnlock.data.coins).toBe(500);

    const duplicateRope = unlockRope(firstUnlock.data, 'classic-white');
    expect(duplicateRope.ok).toBe(false);
    expect(duplicateRope.data.coins).toBe(500);

    expect(() => saveState(firstUnlock.data)).not.toThrow();
    expect(loadSave()).toEqual(createDefaultSave());
    expect(resetSave()).toEqual(createDefaultSave());
  });
});
