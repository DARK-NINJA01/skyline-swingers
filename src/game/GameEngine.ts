import * as THREE from 'three';
import { AudioManager } from '../audio/AudioManager';
import { getBiomeDefAtDistance, getBiomeEnvironment } from './Biomes';
import { CameraRig } from './CameraRig';
import { InputController } from './InputController';
import { ParticleSystem } from './Particles';
import { TextureCache, type RenderQuality } from './ProceduralTextures';
import { PlayerModel } from './PlayerModel';
import { RopeVisuals } from './RopeVisuals';
import { SpeedLinesOverlay } from './SpeedLines';
import {
  createInitialPlayerState,
  selectBestAnchor,
  stepPhysics,
  triggerRevive,
} from './SwingPhysics';
import {
  evaluateChunkHazards,
  WorldGenerator,
  type WorldChunkData,
} from './WorldGenerator';
import { WorldRenderer } from './WorldRenderer';
import {
  recordRunResult,
  reviveCostForCount,
  saveState,
  spendReviveDiamond,
  type SaveData,
} from '../data/storage';
import type {
  AnchorPoint,
  BuildingBox,
  HazardBox,
  InputFrame,
  PhysicsStepEvents,
  PlayerState,
  Vec3,
} from './types';

export type GameMode = 'MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export const COIN_PICKUP_RADIUS = 2.4;
export const DIAMOND_PICKUP_RADIUS = 2.5;
const AIR_ZIP_COOLDOWN_SECONDS = 2.5;
const MAX_FRAME_DT = 0.05;
const COIN_COMBO_WINDOW_SEC = 1.25;

export interface RunHudSnapshot {
  mode: GameMode;
  distanceMeters: number;
  runCoins: number;
  runDiamonds: number;
  speedKmh: number;
  swingCombo: number;
  zipCooldownRatio: number;
  biomeId: string;
  biomeName: string;
  bestDistance: number;
  totalCoins: number;
  totalDiamonds: number;
  reviveCost: number;
  revivesUsed: number;
  isNewBest: boolean;
  crashReason: string | null;
}

export interface PickupCollectionResult {
  coinsCollected: number;
  diamondsCollected: number;
  coinPositions: Vec3[];
  diamondPositions: Vec3[];
}

export interface BiomeTransitionResult {
  changed: boolean;
  biomeId: string;
  biomeName: string;
}

export interface HeadlessStepResult {
  physicsEvents: PhysicsStepEvents;
  coinsCollected: number;
  diamondsCollected: number;
  coinHitPositions: Vec3[];
  diamondHitPositions: Vec3[];
  biomeTransition: BiomeTransitionResult;
  crashed: boolean;
}

export function collectNearbyPickupsInto(
  pos: Vec3,
  chunks: WorldChunkData[],
  outCoinPositions: Vec3[],
  outDiamondPositions: Vec3[],
): { coinsCollected: number; diamondsCollected: number } {
  outCoinPositions.length = 0;
  outDiamondPositions.length = 0;

  const coinR2 = COIN_PICKUP_RADIUS * COIN_PICKUP_RADIUS;
  const diaR2 = DIAMOND_PICKUP_RADIUS * DIAMOND_PICKUP_RADIUS;

  let coinsCollected = 0;
  let diamondsCollected = 0;

  for (let cIdx = 0; cIdx < chunks.length; cIdx += 1) {
    const chunk = chunks[cIdx];
    if (pos.z > chunk.startZ + 4 || pos.z < chunk.endZ - 4) {
      continue;
    }

    const coins = chunk.coins;
    for (let i = 0; i < coins.length; i += 1) {
      const coin = coins[i];
      if (coin.collected) {
        continue;
      }
      const dx = coin.x - pos.x;
      const dy = coin.y - pos.y;
      const dz = coin.z - pos.z;
      if (dx * dx + dy * dy + dz * dz <= coinR2) {
        coin.collected = true;
        coinsCollected += 1;
        outCoinPositions.push({ x: coin.x, y: coin.y, z: coin.z });
      }
    }

    const diamonds = chunk.diamonds;
    for (let i = 0; i < diamonds.length; i += 1) {
      const diamond = diamonds[i];
      if (diamond.collected) {
        continue;
      }
      const dx = diamond.x - pos.x;
      const dy = diamond.y - pos.y;
      const dz = diamond.z - pos.z;
      if (dx * dx + dy * dy + dz * dz <= diaR2) {
        diamond.collected = true;
        diamondsCollected += 1;
        outDiamondPositions.push({ x: diamond.x, y: diamond.y, z: diamond.z });
      }
    }
  }

  return { coinsCollected, diamondsCollected };
}

export function collectNearbyPickups(
  pos: Vec3,
  chunks: WorldChunkData[],
): PickupCollectionResult {
  const coinPositions: Vec3[] = [];
  const diamondPositions: Vec3[] = [];
  const counts = collectNearbyPickupsInto(pos, chunks, coinPositions, diamondPositions);
  return {
    coinsCollected: counts.coinsCollected,
    diamondsCollected: counts.diamondsCollected,
    coinPositions,
    diamondPositions,
  };
}

export function detectBiomeTransition(
  prevBiomeId: string,
  distanceMeters: number,
): BiomeTransitionResult {
  const biome = getBiomeDefAtDistance(distanceMeters);
  return {
    changed: biome.id !== prevBiomeId,
    biomeId: biome.id,
    biomeName: biome.name,
  };
}

const NOOP_PHYSICS_EVENTS: PhysicsStepEvents = {
  attached: false,
  released: false,
  sweetSpotRelease: false,
  sweetSpotCombo: 0,
  bonusCoinsEarned: 0,
  zipped: false,
  rooftopLanded: false,
  wallDeflected: false,
  crashed: false,
  targetAnchor: null,
};

export class HeadlessGameSession {
  public mode: GameMode = 'MENU';
  public readonly world = new WorldGenerator();
  public player: PlayerState = createInitialPlayerState();
  public save: SaveData;

  public runCoins = 0;
  public runDiamonds = 0;
  public revivesUsed = 0;
  public isNewBest = false;
  public worldTime = 0;
  public targetAnchor: AnchorPoint | null = null;
  public currentBiomeId = 'manhattan';
  public currentBiomeName = 'Manhattan Downtown';

  private bankedCoins = 0;
  private bankedDiamonds = 0;

  // Reusable scratch buffers to minimize per-frame GC allocations
  private readonly anchorsBuf: AnchorPoint[] = [];
  private readonly buildingsBuf: BuildingBox[] = [];
  private readonly hazardsBuf: HazardBox[] = [];
  private readonly coinHitPositions: Vec3[] = [];
  private readonly diamondHitPositions: Vec3[] = [];

  constructor(initialSave: SaveData) {
    this.save = initialSave;
    this.world.update(0);
  }

  applySaveState(nextSave: SaveData): void {
    this.save = nextSave;
  }

  addRunLoot(coins: number, diamonds: number): void {
    if (coins > 0) {
      this.runCoins += Math.floor(coins);
    }
    if (diamonds > 0) {
      this.runDiamonds += Math.floor(diamonds);
    }
  }

  startRun(seed?: number): void {
    const chosenSeed =
      seed !== undefined
        ? seed >>> 0
        : (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;

    this.world.reset(chosenSeed);
    this.player = createInitialPlayerState();
    // Smooth, energetic launch above canyon with immediate reachable anchor ahead
    this.player.pos = { x: 0, y: 27, z: 0 };
    this.player.vel = { x: 0, y: 4.5, z: -24 };

    this.runCoins = 0;
    this.runDiamonds = 0;
    this.bankedCoins = 0;
    this.bankedDiamonds = 0;
    this.revivesUsed = 0;
    this.isNewBest = false;
    this.worldTime = 0;

    const firstBiome = getBiomeDefAtDistance(0);
    this.currentBiomeId = firstBiome.id;
    this.currentBiomeName = firstBiome.name;

    this.world.update(this.player.pos.z);
    this.refreshWorldBuffers();
    this.targetAnchor = selectBestAnchor(this.player.pos, this.player.vel, 0, this.anchorsBuf);
    this.mode = 'PLAYING';
  }

  pause(): void {
    if (this.mode === 'PLAYING') {
      this.mode = 'PAUSED';
    }
  }

  resume(): void {
    if (this.mode === 'PAUSED') {
      this.mode = 'PLAYING';
    }
  }

  handleVisibilityChange(hidden: boolean): boolean {
    if (hidden && this.mode === 'PLAYING') {
      this.pause();
      return true;
    }
    return false;
  }

  returnToMenu(): void {
    if (this.mode === 'PLAYING' || this.mode === 'PAUSED') {
      this.bankRunProgress();
    }
    this.mode = 'MENU';
    this.targetAnchor = null;
  }

  revive(): boolean {
    if (this.mode !== 'GAME_OVER') {
      return false;
    }
    const cost = reviveCostForCount(this.revivesUsed);
    const spend = spendReviveDiamond(this.save, cost);
    if (!spend.ok) {
      return false;
    }

    this.save = spend.data;
    saveState(this.save);
    this.revivesUsed += 1;

    this.world.update(this.player.pos.z);
    const safePos = this.world.findSafeRevivePosition(this.player.pos.z);
    this.player = triggerRevive(this.player, safePos);

    this.refreshWorldBuffers();
    this.targetAnchor = selectBestAnchor(this.player.pos, this.player.vel, 0, this.anchorsBuf);
    this.mode = 'PLAYING';
    return true;
  }

  step(input: InputFrame, rawDt: number): HeadlessStepResult {
    if (this.mode !== 'PLAYING') {
      return {
        physicsEvents: NOOP_PHYSICS_EVENTS,
        coinsCollected: 0,
        diamondsCollected: 0,
        coinHitPositions: [],
        diamondHitPositions: [],
        biomeTransition: {
          changed: false,
          biomeId: this.currentBiomeId,
          biomeName: this.currentBiomeName,
        },
        crashed: false,
      };
    }

    const dt = Math.min(Math.max(Number.isFinite(rawDt) ? rawDt : 0, 0), MAX_FRAME_DT);
    this.worldTime += dt;

    const chunks = this.world.update(this.player.pos.z);
    for (let i = 0; i < chunks.length; i += 1) {
      evaluateChunkHazards(chunks[i], this.worldTime);
    }

    this.refreshWorldBuffers();
    const physicsEvents = stepPhysics(
      this.player,
      input,
      this.anchorsBuf,
      this.buildingsBuf,
      this.hazardsBuf,
      dt,
    );
    this.targetAnchor = physicsEvents.targetAnchor;

    const pickups = collectNearbyPickupsInto(
      this.player.pos,
      chunks,
      this.coinHitPositions,
      this.diamondHitPositions,
    );

    if (physicsEvents.bonusCoinsEarned > 0) {
      this.runCoins += physicsEvents.bonusCoinsEarned;
    }
    if (pickups.coinsCollected > 0) {
      this.runCoins += pickups.coinsCollected;
    }
    if (pickups.diamondsCollected > 0) {
      this.runDiamonds += pickups.diamondsCollected;
    }

    const biomeTransition = detectBiomeTransition(this.currentBiomeId, this.player.distanceMeters);
    if (biomeTransition.changed) {
      this.currentBiomeId = biomeTransition.biomeId;
      this.currentBiomeName = biomeTransition.biomeName;
    }

    if (physicsEvents.crashed) {
      this.bankRunProgress();
      this.mode = 'GAME_OVER';
    }

    return {
      physicsEvents,
      coinsCollected: pickups.coinsCollected,
      diamondsCollected: pickups.diamondsCollected,
      coinHitPositions: this.coinHitPositions,
      diamondHitPositions: this.diamondHitPositions,
      biomeTransition,
      crashed: physicsEvents.crashed,
    };
  }

  getSnapshot(): RunHudSnapshot {
    const speedMs = Math.hypot(this.player.vel.x, this.player.vel.y, this.player.vel.z);
    const speedKmh = Math.round(speedMs * 3.6);
    const zipCooldownRatio = Math.max(
      0,
      Math.min(1, this.player.zipCooldown / AIR_ZIP_COOLDOWN_SECONDS),
    );

    return {
      mode: this.mode,
      distanceMeters: Math.floor(this.player.distanceMeters),
      runCoins: this.runCoins,
      runDiamonds: this.runDiamonds,
      speedKmh,
      swingCombo: this.player.swingCombo,
      zipCooldownRatio,
      biomeId: this.currentBiomeId,
      biomeName: this.currentBiomeName,
      bestDistance: Math.floor(Math.max(this.save.bestDistance, this.player.distanceMeters)),
      totalCoins: this.save.coins,
      totalDiamonds: this.save.diamonds,
      reviveCost: reviveCostForCount(this.revivesUsed),
      revivesUsed: this.revivesUsed,
      isNewBest: this.isNewBest,
      crashReason: this.player.crashReason,
    };
  }

  bankRunProgress(): void {
    const unbankedCoins = Math.max(0, this.runCoins - this.bankedCoins);
    const unbankedDiamonds = Math.max(0, this.runDiamonds - this.bankedDiamonds);

    const result = recordRunResult(
      this.save,
      Math.floor(this.player.distanceMeters),
      unbankedCoins,
      unbankedDiamonds,
    );
    this.save = result.data;
    this.bankedCoins = this.runCoins;
    this.bankedDiamonds = this.runDiamonds;
    if (result.isNewBest) {
      this.isNewBest = true;
    }
    saveState(this.save);
  }

  private refreshWorldBuffers(): void {
    this.anchorsBuf.length = 0;
    this.buildingsBuf.length = 0;
    this.hazardsBuf.length = 0;

    const chunks = this.world.getActiveChunks();
    for (let i = 0; i < chunks.length; i += 1) {
      const chunk = chunks[i];
      for (let a = 0; a < chunk.anchors.length; a += 1) {
        this.anchorsBuf.push(chunk.anchors[a]);
      }
      for (let b = 0; b < chunk.buildings.length; b += 1) {
        this.buildingsBuf.push(chunk.buildings[b]);
      }
      for (let h = 0; h < chunk.hazards.length; h += 1) {
        this.hazardsBuf.push(chunk.hazards[h]);
      }
    }
  }
}

export interface VisibilityAudioTarget {
  suspend: () => void;
  resume: () => void;
}

export function applyVisibilityTransition(
  hidden: boolean,
  mode: GameMode,
  pauseRun: () => void,
  audio: VisibilityAudioTarget,
): void {
  if (hidden) {
    if (mode === 'PLAYING') {
      pauseRun();
    }
    audio.suspend();
  } else {
    audio.resume();
  }
}

export interface GameEngineCallbacks {
  onHudUpdate?: (snapshot: RunHudSnapshot) => void;
  onModeChange?: (mode: GameMode, snapshot: RunHudSnapshot) => void;
  onBiomeTransition?: (biomeId: string, biomeName: string) => void;
  onSaveChange?: (save: SaveData) => void;
}

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: GameEngineCallbacks;
  private readonly session: HeadlessGameSession;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textures: TextureCache;
  private readonly worldRenderer: WorldRenderer;
  private readonly playerModel: PlayerModel;
  private readonly ropeVisuals: RopeVisuals;
  private readonly particles: ParticleSystem;
  private readonly speedLines: SpeedLinesOverlay;
  private readonly cameraRig: CameraRig;
  private readonly input: InputController;
  private readonly audio: AudioManager;

  // Scratch vectors to avoid per-frame allocations
  private readonly handPosScratch = new THREE.Vector3();
  private readonly handPosVec3: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly anchorPosVec3: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly menuPlayerState: PlayerState;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private menuTime = 0;
  private menuFlyZ = 0;
  private crashSlowTime = 0;
  private coinComboCount = 0;
  private coinComboTimer = 0;
  private quality: RenderQuality = 'high';
  private disposed = false;

  private readonly boundLoop: (nowMs: number) => void;
  private readonly boundResize: () => void;
  private readonly boundVisibilityChange: () => void;
  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;

  constructor(
    container: HTMLElement,
    initialSave: SaveData,
    callbacks: GameEngineCallbacks = {},
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.session = new HeadlessGameSession(initialSave);
    this.quality = initialSave.settings.quality;

    this.menuPlayerState = createInitialPlayerState();

    const width = Math.max(1, container.clientWidth || window.innerWidth || 390);
    const height = Math.max(1, container.clientHeight || window.innerHeight || 844);

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.quality === 'high',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = this.quality === 'high';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(
      this.quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
    );
    this.renderer.setSize(width, height, false);

    const canvas = this.renderer.domElement;
    canvas.id = 'game-canvas';
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(64, width / height, 0.5, 420);

    this.textures = new TextureCache();
    this.worldRenderer = new WorldRenderer(this.scene, this.textures);
    this.playerModel = new PlayerModel(initialSave.equippedCharacter);
    this.ropeVisuals = new RopeVisuals(initialSave.equippedRope);
    this.particles = new ParticleSystem();
    this.particles.setQuality(this.quality);

    this.scene.add(this.playerModel.root);
    this.scene.add(this.ropeVisuals.root);
    this.scene.add(this.particles.root);

    this.speedLines = new SpeedLinesOverlay();
    this.speedLines.attach(container);
    this.speedLines.resize(width, height);

    this.cameraRig = new CameraRig(this.camera);
    this.input = new InputController();
    this.audio = new AudioManager();
    this.audio.setVolumes(initialSave.settings.musicVolume, initialSave.settings.sfxVolume);

    this.boundLoop = (nowMs) => this.tick(nowMs);
    this.boundResize = () => this.handleResize();
    this.boundVisibilityChange = () => this.handleVisibilityChange();

    this.boundPointerDown = (e) => {
      this.audio.unlock();
      if (this.session.mode !== 'PLAYING') {
        return;
      }
      if (e.target === canvas) {
        canvas.setPointerCapture?.(e.pointerId);
      }
      this.input.onPointerDown(e.pointerId, e.clientX, e.clientY, e.timeStamp);
    };

    this.boundPointerMove = (e) => {
      if (this.session.mode !== 'PLAYING') {
        return;
      }
      this.input.onPointerMove(e.pointerId, e.clientX, e.clientY, e.timeStamp);
    };

    this.boundPointerUp = (e) => {
      if (this.session.mode !== 'PLAYING') {
        return;
      }
      if (canvas.hasPointerCapture?.(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      this.input.onPointerUp(e.pointerId, e.clientX, e.clientY, e.timeStamp);
    };

    this.boundKeyDown = (e) => {
      this.audio.unlock();
      if (this.session.mode === 'PLAYING') {
        if (e.code === 'Escape' || e.code === 'KeyP') {
          e.preventDefault();
          this.pause();
          return;
        }
        if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
          e.preventDefault();
        }
        this.input.onKeyDown(e.code, e.timeStamp);
      }
    };

    this.boundKeyUp = (e) => {
      if (this.session.mode !== 'PLAYING') {
        return;
      }
      this.input.onKeyUp(e.code);
    };

    canvas.addEventListener('pointerdown', this.boundPointerDown);
    canvas.addEventListener('pointermove', this.boundPointerMove);
    canvas.addEventListener('pointerup', this.boundPointerUp);
    canvas.addEventListener('pointercancel', this.boundPointerUp);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('resize', this.boundResize);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.boundVisibilityChange);
    }

    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.boundLoop);
  }

  getMode(): GameMode {
    return this.session.mode;
  }

  getSave(): SaveData {
    return this.session.save;
  }

  getSnapshot(): RunHudSnapshot {
    return this.session.getSnapshot();
  }

  getAudioManager(): AudioManager {
    return this.audio;
  }

  applySaveState(save: SaveData): void {
    this.session.applySaveState(save);
    this.playerModel.setCharacter(save.equippedCharacter);
    this.ropeVisuals.setRopeSkin(save.equippedRope);
    this.audio.setVolumes(save.settings.musicVolume, save.settings.sfxVolume);

    const nextQuality = save.settings.quality;
    if (this.quality !== nextQuality) {
      this.quality = nextQuality;
      this.particles.setQuality(nextQuality);
      this.renderer.shadowMap.enabled = nextQuality === 'high';
      this.renderer.setPixelRatio(
        nextQuality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
      );
    }

    this.callbacks.onSaveChange?.(save);
    this.callbacks.onHudUpdate?.(this.session.getSnapshot());
  }

  startRun(): void {
    this.audio.unlock();
    this.audio.startMusic();
    this.input.reset();
    this.coinComboCount = 0;
    this.coinComboTimer = 0;
    this.crashSlowTime = 0;
    this.playerModel.root.rotation.set(0, 0, 0);

    this.session.startRun();
    this.cameraRig.reset(this.session.player.pos);
    this.ropeVisuals.update(false, this.session.player.pos, this.session.player.pos, 0, 0);

    const snap = this.session.getSnapshot();
    this.callbacks.onModeChange?.('PLAYING', snap);
    this.callbacks.onHudUpdate?.(snap);
  }

  pause(): void {
    if (this.session.mode !== 'PLAYING') {
      return;
    }
    this.input.reset();
    this.session.pause();
    const snap = this.session.getSnapshot();
    this.callbacks.onModeChange?.('PAUSED', snap);
    this.callbacks.onHudUpdate?.(snap);
  }

  resume(): void {
    if (this.session.mode !== 'PAUSED') {
      return;
    }
    this.input.reset();
    this.session.resume();
    this.lastFrameMs = performance.now();
    const snap = this.session.getSnapshot();
    this.callbacks.onModeChange?.('PLAYING', snap);
    this.callbacks.onHudUpdate?.(snap);
  }

  restart(): void {
    if (this.session.mode === 'PLAYING' || this.session.mode === 'PAUSED') {
      this.session.bankRunProgress();
      this.callbacks.onSaveChange?.(this.session.save);
    }
    this.startRun();
  }

  revive(): boolean {
    const ok = this.session.revive();
    if (!ok) {
      return false;
    }
    this.input.reset();
    this.crashSlowTime = 0;
    this.playerModel.root.rotation.set(0, 0, 0);
    this.particles.emitReviveBurst(this.session.player.pos);
    this.cameraRig.reset(this.session.player.pos);
    this.cameraRig.triggerShake(0.45);
    this.audio.playRevive();

    const snap = this.session.getSnapshot();
    this.callbacks.onSaveChange?.(this.session.save);
    this.callbacks.onModeChange?.('PLAYING', snap);
    this.callbacks.onHudUpdate?.(snap);
    return true;
  }

  returnToMenu(): void {
    this.input.reset();
    this.session.returnToMenu();
    this.menuFlyZ = 0;
    this.speedLines.update(0, 0);
    this.ropeVisuals.update(false, this.session.player.pos, this.session.player.pos, 0, 0);
    const snap = this.session.getSnapshot();
    this.callbacks.onSaveChange?.(this.session.save);
    this.callbacks.onModeChange?.('MENU', snap);
    this.callbacks.onHudUpdate?.(snap);
  }

  private handleResize(): void {
    if (this.disposed) {
      return;
    }
    const width = Math.max(1, this.container.clientWidth || window.innerWidth || 390);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight || 844);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(
      this.quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
    );
    this.renderer.setSize(width, height, false);
    this.speedLines.resize(width, height);
  }

  private handleVisibilityChange(): void {
    if (this.disposed || typeof document === 'undefined') {
      return;
    }
    const hidden = document.hidden;
    applyVisibilityTransition(
      hidden,
      this.session.mode,
      () => this.pause(),
      this.audio,
    );
    if (!hidden) {
      this.lastFrameMs = performance.now();
    }
  }

  private tick(nowMs: number): void {
    if (this.disposed) {
      return;
    }

    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(Math.max(Number.isFinite(rawDt) ? rawDt : 0.016, 0), MAX_FRAME_DT);

    const mode = this.session.mode;
    if (mode === 'MENU') {
      this.updateMenuShowcase(dt);
    } else if (mode === 'PLAYING') {
      this.updateActiveRun(nowMs, dt);
    } else if (mode === 'GAME_OVER') {
      this.updateGameOverSlowMo(dt);
    } else {
      // PAUSED: keep world visible, silence wind & speed lines
      this.speedLines.update(0, 0);
      this.audio.update(0, 0, this.session.player.distanceMeters, false);
    }

    this.renderer.render(this.scene, this.camera);
    this.rafId = requestAnimationFrame(this.boundLoop);
  }

  private updateMenuShowcase(dt: number): void {
    this.menuTime += dt;
    this.menuFlyZ -= dt * 8.5;

    const chunks = this.session.world.update(this.menuFlyZ);
    for (let i = 0; i < chunks.length; i += 1) {
      evaluateChunkHazards(chunks[i], this.menuTime);
    }

    const flyDist = Math.abs(this.menuFlyZ);
    const env = getBiomeEnvironment(flyDist);
    this.worldRenderer.sync(chunks, env, null, this.menuTime, dt, this.quality);

    // Center hero showcase facing toward camera while skyline glides past
    const hoverY = 26.2 + Math.sin(this.menuTime * 2.1) * 0.42;
    this.menuPlayerState.mode = 'AIRBORNE';
    this.menuPlayerState.pos.x = 0;
    this.menuPlayerState.pos.y = hoverY;
    this.menuPlayerState.pos.z = this.menuFlyZ;
    this.menuPlayerState.vel.x = 0;
    this.menuPlayerState.vel.y = Math.cos(this.menuTime * 2.1) * 1.4;
    this.menuPlayerState.vel.z = -18;
    this.menuPlayerState.steerInput = Math.sin(this.menuTime * 0.9) * 0.22;
    this.menuPlayerState.invulnTimer = 0;

    this.playerModel.updateAnimation(this.menuPlayerState, this.menuTime, dt);
    this.playerModel.root.rotation.set(
      0,
      Math.PI - 0.32 + Math.sin(this.menuTime * 0.75) * 0.14,
      0,
    );

    this.ropeVisuals.update(
      false,
      this.menuPlayerState.pos,
      this.menuPlayerState.pos,
      this.menuTime,
      dt,
    );
    this.particles.update(dt);
    this.speedLines.update(0, dt);

    // Frame hero front-and-center with the endless NYC skyline canyon behind
    this.camera.fov = 60;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(1.25, hoverY + 0.55, this.menuFlyZ + 4.9);
    this.camera.lookAt(-0.05, hoverY + 0.1, this.menuFlyZ - 14);

    this.audio.update(12, 26, 0, false);
  }

  private updateActiveRun(nowMs: number, dt: number): void {
    const inputFrame = this.input.consumeFrame(nowMs);
    const step = this.session.step(inputFrame, dt);
    const player = this.session.player;

    if (this.coinComboTimer > 0) {
      this.coinComboTimer = Math.max(0, this.coinComboTimer - dt);
      if (this.coinComboTimer === 0) {
        this.coinComboCount = 0;
      }
    }

    const pe = step.physicsEvents;
    if (pe.attached && player.activeAnchor) {
      this.audio.playAttach();
      this.ropeVisuals.emitAttach(player.activeAnchor);
      this.cameraRig.triggerShake(0.16);
    }
    if (pe.released) {
      this.audio.playRelease();
      this.playerModel.getHandAnchorWorldPos(this.handPosScratch);
      this.handPosVec3.x = this.handPosScratch.x;
      this.handPosVec3.y = this.handPosScratch.y;
      this.handPosVec3.z = this.handPosScratch.z;
      this.ropeVisuals.emitRelease(this.handPosVec3);
    }
    if (pe.zipped) {
      this.audio.playAirZip();
      this.particles.emitZipBurst(player.pos);
      this.cameraRig.triggerShake(0.3);
    }
    if (pe.rooftopLanded) {
      this.audio.playRooftopLand();
      this.particles.emitLandingDust(player.pos);
    }
    if (pe.wallDeflected) {
      this.cameraRig.triggerShake(0.2);
    }
    if (pe.bonusCoinsEarned > 0) {
      this.particles.emitCoinBurst(player.pos);
      this.audio.playCoin(Math.min(12, player.swingCombo));
    }

    for (let i = 0; i < step.coinHitPositions.length; i += 1) {
      this.coinComboCount = Math.min(12, this.coinComboCount + 1);
      this.coinComboTimer = COIN_COMBO_WINDOW_SEC;
      this.particles.emitCoinBurst(step.coinHitPositions[i]);
      this.audio.playCoin(this.coinComboCount);
    }

    for (let i = 0; i < step.diamondHitPositions.length; i += 1) {
      this.particles.emitDiamondBurst(step.diamondHitPositions[i]);
      this.audio.playDiamond();
    }

    if (step.biomeTransition.changed) {
      this.callbacks.onBiomeTransition?.(
        step.biomeTransition.biomeId,
        step.biomeTransition.biomeName,
      );
    }

    this.playerModel.root.rotation.set(0, 0, 0);
    this.playerModel.updateAnimation(player, this.session.worldTime, dt);

    const attached = player.mode === 'SWINGING' && player.activeAnchor !== null;
    if (attached && player.activeAnchor) {
      this.playerModel.getHandAnchorWorldPos(this.handPosScratch);
      this.handPosVec3.x = this.handPosScratch.x;
      this.handPosVec3.y = this.handPosScratch.y;
      this.handPosVec3.z = this.handPosScratch.z;
      this.anchorPosVec3.x = player.activeAnchor.x;
      this.anchorPosVec3.y = player.activeAnchor.y;
      this.anchorPosVec3.z = player.activeAnchor.z;
      this.ropeVisuals.update(
        true,
        this.handPosVec3,
        this.anchorPosVec3,
        this.session.worldTime,
        dt,
      );
    } else {
      this.ropeVisuals.update(false, player.pos, player.pos, this.session.worldTime, dt);
    }

    this.particles.update(dt);
    this.cameraRig.update(
      player.pos,
      player.vel,
      player.steerInput,
      player.mode === 'SWINGING',
      false,
      dt,
    );

    const env = getBiomeEnvironment(player.distanceMeters);
    this.worldRenderer.sync(
      this.session.world.getActiveChunks(),
      env,
      this.session.targetAnchor,
      this.session.worldTime,
      dt,
      this.quality,
    );

    const forwardSpeed = Math.max(0, -player.vel.z);
    const totalSpeed = Math.hypot(player.vel.x, player.vel.y, player.vel.z);
    this.speedLines.update(forwardSpeed, dt);
    this.audio.update(totalSpeed, player.pos.y, player.distanceMeters, true);

    const snap = this.session.getSnapshot();
    this.callbacks.onHudUpdate?.(snap);

    if (step.crashed) {
      this.audio.playCrash();
      this.cameraRig.triggerShake(0.9);
      this.callbacks.onSaveChange?.(this.session.save);
      this.callbacks.onModeChange?.('GAME_OVER', snap);
    }
  }

  private updateGameOverSlowMo(dt: number): void {
    const slowDt = dt * 0.28;
    this.crashSlowTime += slowDt;

    const chunks = this.session.world.getActiveChunks();
    for (let i = 0; i < chunks.length; i += 1) {
      evaluateChunkHazards(chunks[i], this.session.worldTime + this.crashSlowTime);
    }

    const player = this.session.player;
    this.playerModel.updateAnimation(player, this.crashSlowTime, slowDt);
    this.ropeVisuals.update(false, player.pos, player.pos, this.crashSlowTime, slowDt);
    this.particles.update(dt * 0.35);
    this.cameraRig.update(player.pos, player.vel, 0, false, true, dt);

    const env = getBiomeEnvironment(player.distanceMeters);
    this.worldRenderer.sync(
      chunks,
      env,
      null,
      this.session.worldTime + this.crashSlowTime,
      slowDt,
      this.quality,
    );

    this.speedLines.update(0, dt);
    this.audio.update(0, 0, player.distanceMeters, false);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.boundPointerDown);
    canvas.removeEventListener('pointermove', this.boundPointerMove);
    canvas.removeEventListener('pointerup', this.boundPointerUp);
    canvas.removeEventListener('pointercancel', this.boundPointerUp);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('resize', this.boundResize);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.boundVisibilityChange);
    }

    this.speedLines.dispose();
    this.particles.dispose();
    this.ropeVisuals.dispose();
    this.playerModel.dispose();
    this.worldRenderer.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.renderer.dispose();

    if (canvas.parentElement) {
      canvas.parentElement.removeChild(canvas);
    }
  }
}
