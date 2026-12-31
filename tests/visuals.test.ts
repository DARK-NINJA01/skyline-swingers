import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { BIOMES, CHARACTERS, ROPES } from '../src/data/catalog';
import { getBiomeEnvironment } from '../src/game/Biomes';
import { createInitialPlayerState } from '../src/game/SwingPhysics';
import { WorldGenerator } from '../src/game/WorldGenerator';
import type { PlayerFlightMode, PlayerState } from '../src/game/types';

import { TextureCache } from '../src/game/ProceduralTextures';
import { PlayerModel } from '../src/game/PlayerModel';
import { RopeVisuals } from '../src/game/RopeVisuals';
import { ParticleSystem } from '../src/game/Particles';
import { SpeedLinesOverlay } from '../src/game/SpeedLines';
import { CameraRig } from '../src/game/CameraRig';
import { WorldRenderer } from '../src/game/WorldRenderer';

function assertVector3Finite(v: THREE.Vector3): void {
  expect(Number.isFinite(v.x)).toBe(true);
  expect(Number.isFinite(v.y)).toBe(true);
  expect(Number.isFinite(v.z)).toBe(true);
}

function assertEulerFinite(e: THREE.Euler): void {
  expect(Number.isFinite(e.x)).toBe(true);
  expect(Number.isFinite(e.y)).toBe(true);
  expect(Number.isFinite(e.z)).toBe(true);
}

function collectMeshSignature(group: THREE.Object3D): string[] {
  const sig: string[] = [];
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const geoType = obj.geometry.type;
      const color =
        obj.material instanceof THREE.MeshStandardMaterial ||
        obj.material instanceof THREE.MeshBasicMaterial
          ? obj.material.color.getHexString()
          : 'multi';
      sig.push(`${obj.name || 'mesh'}:${geoType}:${color}`);
    }
  });
  return sig;
}

describe('TextureCache (ProceduralTextures)', () => {
  it('generates and caches materials in headless Node without DOM', () => {
    const cache = new TextureCache();

    for (const biome of BIOMES) {
      const highMat = cache.getBuildingMaterial(biome.id, 'high');
      const perfMat = cache.getBuildingMaterial(biome.id, 'performance');
      const islandMat = cache.getIslandMaterial(biome.id);

      expect(highMat).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(perfMat).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(islandMat).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(cache.getBuildingMaterial(biome.id, 'high')).toBe(highMat);
      expect(cache.getBuildingMaterial(biome.id, 'performance')).toBe(perfMat);
      expect(cache.getIslandMaterial(biome.id)).toBe(islandMat);
    }

    const bb0 = cache.getBillboardMaterial(0);
    const bb1 = cache.getBillboardMaterial(1);
    expect(bb0).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(bb1).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(cache.getBillboardMaterial(0)).toBe(bb0);
    expect(bb0).not.toBe(bb1);

    const roadA = cache.getRoadMaterial();
    const roadB = cache.getRoadMaterial();
    expect(roadA).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(roadA).toBe(roadB);

    cache.dispose();
  });
});

describe('PlayerModel', () => {
  it('builds distinct non-empty hierarchies for all 6 characters and switches cleanly', () => {
    const model = new PlayerModel();
    const signatures = new Map<string, string>();

    for (const char of CHARACTERS) {
      model.setCharacter(char.id);
      expect(model.root).toBeInstanceOf(THREE.Group);
      expect(model.root.children.length).toBeGreaterThan(0);

      const sig = collectMeshSignature(model.root).join('|');
      expect(sig.length).toBeGreaterThan(0);
      signatures.set(char.id, sig);
    }

    // All 6 characters must produce distinct mesh/material signatures
    expect(new Set(signatures.values()).size).toBe(CHARACTERS.length);

    // Switching back to first character should leave zero leftover meshes
    model.setCharacter(CHARACTERS[0].id);
    expect(collectMeshSignature(model.root).join('|')).toBe(signatures.get(CHARACTERS[0].id));

    // Unknown character id should fall back cleanly
    model.setCharacter('non-existent-character');
    expect(model.root.children.length).toBeGreaterThan(0);

    model.dispose();
  });

  it('animates across all flight modes without NaNs and toggles shield aura on invulnTimer', () => {
    const model = new PlayerModel();
    model.setCharacter('cyber-swinger');

    const modes: PlayerFlightMode[] = [
      'AIRBORNE',
      'SWINGING',
      'ZIPPING',
      'ROOFTOP_GLIDE',
      'REVIVING',
      'CRASHED',
    ];

    const state: PlayerState = createInitialPlayerState();
    state.activeAnchor = { id: 'a1', x: 8, y: 40, z: -20, kind: 'building' };

    for (const mode of modes) {
      state.mode = mode;
      state.steerInput = mode === 'SWINGING' ? 0.75 : -0.4;
      state.invulnTimer = mode === 'REVIVING' ? 1.5 : 0;

      model.updateAnimation(state, 2.5, 0.016);
      assertVector3Finite(model.root.position);
      assertEulerFinite(model.root.rotation);

      // dt = 0 edge case
      model.updateAnimation(state, 2.5, 0);
      assertVector3Finite(model.root.position);
      assertEulerFinite(model.root.rotation);

      const handOut = new THREE.Vector3();
      const returned = model.getHandAnchorWorldPos(handOut);
      expect(returned).toBe(handOut);
      assertVector3Finite(handOut);
    }

    // Verify shield aura toggles visibility with invulnTimer
    const shield = model.root.getObjectByName('invuln-shield');
    expect(shield).toBeDefined();
    state.mode = 'AIRBORNE';
    state.invulnTimer = 2.0;
    model.updateAnimation(state, 1.0, 0.016);
    expect(shield?.visible).toBe(true);

    state.invulnTimer = 0;
    model.updateAnimation(state, 1.1, 0.016);
    expect(shield?.visible).toBe(false);

    model.dispose();
  });
});

describe('RopeVisuals', () => {
  it('configures all 8 rope skins, updates taut tether geometry, and handles attach/release', () => {
    const rope = new RopeVisuals();

    for (const skin of ROPES) {
      rope.setRopeSkin(skin.id);

      const hand = { x: -1.2, y: 24.5, z: -10 };
      const anchor = { x: 8.5, y: 40.0, z: -28 };

      rope.emitAttach(anchor);
      rope.update(true, hand, anchor, 1.25, 0.016);

      const visibleMeshes: THREE.Mesh[] = [];
      rope.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.visible) {
          visibleMeshes.push(obj);
          assertVector3Finite(obj.position);
          assertEulerFinite(obj.rotation);
          assertVector3Finite(obj.scale);
        }
      });
      expect(visibleMeshes.length).toBeGreaterThan(0);

      // Zero-length degenerate guard
      rope.update(true, hand, hand, 1.26, 0.016);
      rope.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          assertVector3Finite(obj.position);
          assertVector3Finite(obj.scale);
        }
      });

      // Detach hides the main tether
      rope.emitRelease(hand);
      rope.update(false, hand, anchor, 1.3, 0.016);
      const mainTether = rope.root.getObjectByName('rope-core');
      expect(mainTether).toBeDefined();
      expect(mainTether?.visible).toBe(false);
    }

    rope.dispose();
  });
});

describe('ParticleSystem & SpeedLinesOverlay', () => {
  it('emits bursts and updates in headless Node without NaNs', () => {
    const particles = new ParticleSystem();
    const pos = { x: 1, y: 22, z: -15 };

    particles.setQuality('high');
    particles.emitCoinBurst(pos);
    particles.emitDiamondBurst(pos);
    particles.emitZipBurst(pos);
    particles.emitReviveBurst(pos);
    particles.emitLandingDust(pos);

    for (let i = 0; i < 30; i += 1) {
      particles.update(0.016);
    }

    particles.setQuality('performance');
    particles.emitCoinBurst(pos);
    particles.update(0);
    particles.update(0.05);

    particles.root.traverse((obj) => {
      if (obj instanceof THREE.Object3D) {
        assertVector3Finite(obj.position);
      }
    });

    particles.dispose();
  });

  it('SpeedLinesOverlay runs as a safe no-op without DOM', () => {
    const overlay = new SpeedLinesOverlay();
    overlay.attach({} as HTMLElement);
    overlay.resize(1280, 720);
    overlay.update(55, 0.016);
    overlay.update(10, 0);
    overlay.dispose();
    expect(true).toBe(true);
  });
});

describe('CameraRig', () => {
  it('updates position, look target, and clamps FOV to [64, 82] without NaNs', () => {
    const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.1, 1000);
    const rig = new CameraRig(camera);

    const playerPos = { x: 0, y: 26, z: 0 };
    rig.reset(playerPos);
    expect(camera.fov).toBeCloseTo(64, 3);
    assertVector3Finite(camera.position);

    // Low speed
    rig.update({ x: 0, y: 26, z: -5 }, { x: 0, y: 0, z: -15 }, 0, false, false, 0.016);
    expect(camera.fov).toBeGreaterThanOrEqual(64);
    expect(camera.fov).toBeLessThanOrEqual(82);
    assertVector3Finite(camera.position);

    // High speed + swinging + steering + shake
    rig.triggerShake(1.0);
    for (let i = 0; i < 40; i += 1) {
      rig.update(
        { x: 4, y: 22, z: -10 - i * 1.2 },
        { x: 12, y: 8, z: -75 },
        1,
        true,
        false,
        0.016,
      );
    }
    expect(camera.fov).toBeGreaterThan(64);
    expect(camera.fov).toBeLessThanOrEqual(82);
    assertVector3Finite(camera.position);
    assertEulerFinite(camera.rotation);

    // Crashed + dt = 0 edge case
    rig.update({ x: 0, y: 2, z: -60 }, { x: 0, y: -15, z: -20 }, 0, false, true, 0);
    rig.update({ x: 0, y: 2, z: -60 }, { x: 0, y: -15, z: -20 }, 0, false, true, 0.016);
    expect(camera.fov).toBeGreaterThanOrEqual(64);
    expect(camera.fov).toBeLessThanOrEqual(82);
    assertVector3Finite(camera.position);
  });
});

describe('WorldRenderer', () => {
  it('syncs chunks, biome environment, and reuses pooled meshes without unbounded scene growth', () => {
    const scene = new THREE.Scene();
    const textures = new TextureCache();
    const renderer = new WorldRenderer(scene, textures);
    const generator = new WorldGenerator(42);

    const initialChunks = generator.update(0);
    const env0 = getBiomeEnvironment(0);
    const targetAnchor = initialChunks[0]?.anchors[0] ?? null;

    renderer.sync(initialChunks, env0, targetAnchor, 0.5, 0.016, 'high');

    expect(scene.background).toBeInstanceOf(THREE.Color);
    expect(scene.fog).not.toBeNull();
    expect(scene.children.length).toBeGreaterThan(0);

    // Mark a coin and diamond collected and ensure renderer handles updates cleanly
    for (const chunk of initialChunks) {
      if (chunk.coins[0]) {
        chunk.coins[0].collected = true;
      }
      if (chunk.diamonds[0]) {
        chunk.diamonds[0].collected = true;
      }
    }

    const childCountAfterFirstSync = countSceneNodes(scene);

    // Advance player 1500m through multiple biomes and chunk recycles
    let maxNodes = childCountAfterFirstSync;
    for (let dist = 45; dist <= 1500; dist += 45) {
      const chunks = generator.update(-dist);
      const env = getBiomeEnvironment(dist);
      const anchor = chunks[1]?.anchors[0] ?? null;
      renderer.sync(chunks, env, anchor, dist * 0.03, 0.016, dist % 90 === 0 ? 'performance' : 'high');
      const count = countSceneNodes(scene);
      if (count > maxNodes) {
        maxNodes = count;
      }
    }

    // Scene node count should remain bounded by active chunk window pool capacity, not grow linearly
    const finalChunks = generator.update(-1500);
    renderer.sync(finalChunks, getBiomeEnvironment(1500), null, 50, 0.016, 'high');
    const finalNodes = countSceneNodes(scene);
    expect(finalNodes).toBe(maxNodes);

    renderer.dispose();
    textures.dispose();
  });
});

function countSceneNodes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse(() => {
    count += 1;
  });
  return count;
}
