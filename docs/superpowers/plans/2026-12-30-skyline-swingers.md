# Skyline Swingers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build **Skyline Swingers**, a 60 FPS 3D endless swinging adventure game in TypeScript + Three.js + Web Audio with 6 NYC biomes, 6 original characters, 8 rope skins, diamond revives, offline save persistence, an offline Capacitor Android APK, and full GitHub sync.

**Architecture:** Decoupled simulation-and-renderer architecture where pure TypeScript modules (`SwingPhysics`, `InputController`, `WorldGenerator`, `Biomes`, `SaveManager`) run headlessly with full Vitest unit test coverage, while Three.js (`WorldRenderer`, `PlayerModel`, `RopeVisuals`, `Particles`, `CameraRig`, `ShopPreview`) and Web Audio (`AudioManager`) render pooled 3D meshes, procedural textures, and adaptive synth audio at 60 FPS inside both browser and Capacitor Android WebView.

**Tech Stack:** TypeScript, Vite, Three.js, Vitest, Web Audio API, Vanilla CSS + HTML5, Capacitor Android (`@capacitor/core`, `@capacitor/android`), Gradle + Android SDK 34–36, GitHub CLI (`gh`).

**Spec:** [docs/superpowers/specs/2026-12-30-skyline-swingers-design.md](file:///home/antigravity/skyline-swingers/docs/superpowers/specs/2026-12-30-skyline-swingers-design.md)

## Global Constraints

- **Offline Execution:** 100% offline playable; zero runtime network calls for fonts, textures, models, or audio.
- **Original IP:** All 6 character designs, billboard graphics, and branding must be original stylized creations.
- **Cosmetic-Only Shop:** Characters and rope skins must never alter gameplay physics, speed, or hitboxes.
- **Mobile Touch Ergonomics:** Canvas and gameplay surfaces must use `touch-action: none` and prevent browser scroll/zoom interference.
- **Zero-Allocation Hot Loop:** Buildings, anchors, coins, diamonds, obstacles, and particles must use pre-allocated object pools and shared geometry/materials during gameplay.
- **GitHub Delivery:** Initialize and continuously push commits to `DARK-NINJA01/skyline-swingers`.

## Review Focus

- **Corrupted or partial offline save JSON:** `loadSave()` must recover gracefully to valid defaults without throwing or wiping readable fields unrecoverably (tested in Task 2).
- **Large frame-delta spikes (`dt > 0.05s`, e.g., tab switch or pause resume):** `stepPhysics()` must clamp `dt` to `0.05s` so the player never tunnels through rooftops or explodes radially (tested in Task 3).
- **Airborne lateral swipe releasing into accidental snap-swing:** `InputController` must suppress the `150ms` attach buffer and tap-swing when horizontal drag crosses the swipe threshold (tested in Task 3).
- **Repeated revives & insufficient diamonds:** `reviveCostForCount()` must escalate `1 -> 2 -> 3` per run and `spendReviveDiamond()` must reject when balance is insufficient (tested in Task 2).
- **High-distance biome cycling & difficulty tiers (`3,600m+` / `5,000m+`):** `WorldGenerator` must guarantee every generated chunk has a clear navigable corridor and reachable anchor chain regardless of distance (tested in Task 4).

---

### Task 1: Project Scaffolding, GitHub Repo & Test Harness

**Files:**
- Create: `/home/antigravity/skyline-swingers/package.json`
- Create: `/home/antigravity/skyline-swingers/tsconfig.json`
- Create: `/home/antigravity/skyline-swingers/vite.config.ts`
- Create: `/home/antigravity/skyline-swingers/index.html`
- Create: `/home/antigravity/skyline-swingers/src/main.ts`
- Create: `/home/antigravity/skyline-swingers/.gitignore`
- Test: `/home/antigravity/skyline-swingers/tests/smoke.test.ts`

**Interfaces:**
- Produces: Build (`npm run build`), typecheck (`npx tsc --noEmit`), unit test runner (`npm test`), and remote GitHub origin (`DARK-NINJA01/skyline-swingers`).

- [ ] **Step 1: Initialize git repo and create GitHub repository**
  Run `git init -b main` in `/home/antigravity/skyline-swingers`, configure `.gitignore` (`node_modules/`, `dist/`, `.gradle/`, `android/app/build/`, `*.apk` or track release notes cleanly while ignoring build caches), and run `gh repo create DARK-NINJA01/skyline-swingers --public --source=. --remote=origin` (checking `gh auth status` first).

- [ ] **Step 2: Write `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, and minimal `src/main.ts`**
  Install `three`, `@capacitor/core`, and devDependencies `typescript`, `vite`, `vitest`, `@types/three`, `@capacitor/cli`, `@capacitor/android`. Configure Vite with relative base (`base: './'`) for Capacitor offline `file://`/`capacitor://` asset loading and strict TypeScript config.

- [ ] **Step 3: Write failing smoke test in `tests/smoke.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { GAME_TITLE } from '../src/main';

describe('project smoke', () => {
  it('exports game title', () => {
    expect(GAME_TITLE).toBe('SKYLINE SWINGERS');
  });
});
```

- [ ] **Step 4: Run test to verify pass, build, and push initial commit**
  Run `npm test && npx tsc --noEmit && npm run build`.
  Commit design doc, plan, and scaffold; run `git push -u origin main`.

---

### Task 2: Catalog Data, Biomes & Offline Save Persistence

**Files:**
- Create: `/home/antigravity/skyline-swingers/src/data/catalog.ts`
- Create: `/home/antigravity/skyline-swingers/src/data/storage.ts`
- Test: `/home/antigravity/skyline-swingers/tests/storage.test.ts`

**Interfaces:**
- Produces:
  - `CHARACTERS: CharacterDef[]` (6 items: `classic-web-hero`, `jungle-explorer`, `shadow-runner`, `neon-phantom`, `urban-ninja`, `cyber-swinger`)
  - `ROPES: RopeDef[]` (8 items: `classic-white`, `red-energy`, `electric-blue`, `golden-rope`, `neon-green`, `shadow-black`, `cosmic-purple`, `rainbow-energy`)
  - `BIOMES: BiomeDef[]` (6 biomes starting at `0, 600, 1200, 1800, 2400, 3000`)
  - `SaveData`, `GameSettings`, `StorageAdapter`
  - `loadSave(adapter?: StorageAdapter): SaveData`
  - `saveState(data: SaveData, adapter?: StorageAdapter): void`
  - `unlockCharacter(data: SaveData, id: string): { ok: boolean; data: SaveData }`
  - `equipCharacter(data: SaveData, id: string): SaveData`
  - `unlockRope(data: SaveData, id: string): { ok: boolean; data: SaveData }`
  - `equipRope(data: SaveData, id: string): SaveData`
  - `reviveCostForCount(revivesUsedInRun: number): number`
  - `spendReviveDiamond(data: SaveData, cost: number): { ok: boolean; data: SaveData }`
  - `recordRunResult(data: SaveData, distance: number, coins: number, diamonds: number): { data: SaveData; isNewBest: boolean }`
  - `resetSave(adapter?: StorageAdapter): SaveData`

- [ ] **Step 1: Write failing tests in `tests/storage.test.ts`**
  Cover default state (`classic-web-hero` & `classic-white` unlocked, `0` coins/diamonds/bestDistance), unlocking with enough coins, rejecting unlock with insufficient coins, equip validation (cannot equip locked cosmetic), `reviveCostForCount` (`0 -> 1`, `1 -> 2`, `2 -> 3`), `spendReviveDiamond` rejecting when `diamonds < cost`, `recordRunResult` updating `bestDistance` and returning `isNewBest`, and corrupted JSON fallback returning valid defaults.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npx vitest run tests/storage.test.ts`
  Expected: FAIL (`Cannot find module '../src/data/storage'`).

- [ ] **Step 3: Implement `src/data/catalog.ts` and `src/data/storage.ts`**
  Define exact character/rope/biome catalogs matching the design doc and implement pure immutable-friendly save helpers backed by injected `StorageAdapter` (defaulting to `window.localStorage` under key `skyline_swingers_save_v1`).

- [ ] **Step 4: Run tests to verify pass, commit & push**
  Run: `npx vitest run tests/storage.test.ts` -> Expected: PASS.
  Commit and push to `origin/main`.

---

### Task 3: Unified Input State Machine & Headless Swing Physics

**Files:**
- Create: `/home/antigravity/skyline-swingers/src/game/types.ts`
- Create: `/home/antigravity/skyline-swingers/src/game/InputController.ts`
- Create: `/home/antigravity/skyline-swingers/src/game/SwingPhysics.ts`
- Test: `/home/antigravity/skyline-swingers/tests/physics.test.ts`

**Interfaces:**
- Consumes: `src/game/types.ts` (`Vec3`, `AnchorPoint`, `BuildingBox`, `HazardBox`, `PlayerState`, `InputFrame`)
- Produces:
  - `InputController` (`onPointerDown`, `onPointerMove`, `onPointerUp`, `onKeyDown`, `onKeyUp`, `consumeFrame(nowMs): InputFrame`)
  - `createInitialPlayerState(): PlayerState`
  - `selectBestAnchor(pos: Vec3, vel: Vec3, steerDir: number, anchors: AnchorPoint[]): AnchorPoint | null`
  - `stepPhysics(state: PlayerState, input: InputFrame, anchors: AnchorPoint[], buildings: BuildingBox[], hazards: HazardBox[], dt: number): PhysicsStepEvents`
  - `triggerRevive(state: PlayerState, safePos: Vec3): PlayerState`

- [ ] **Step 1: Write failing tests in `tests/physics.test.ts`**
  Test:
  1. `selectBestAnchor` picks forward-upward anchor (`+6..38m` ahead along `-Z`, `15°..65°` elevation) and biases toward `steerDir`.
  2. Holding attach latches onto anchor, executes `Z–Y` pendulum arc with gentle lateral pull, and increases forward speed.
  3. Releasing during rising forward phase (`vy > 0`) grants sweet-spot boost and increments `swingCombo`.
  4. `Air Zip` (`doubleTap` / `airZipRequested`) boosts forward+upward velocity and enforces `2.5s` cooldown.
  5. **Review Focus:** Airborne horizontal swipe (`dragX > 18px`) sets `steerX` and suppresses attach buffer / snap-swing.
  6. **Review Focus:** `stepPhysics` with `dt = 2.0` clamps internally to `0.05s`.
  7. Forgiving collisions: grazing side wall deflects inward; hitting front face `<= 3.5m` below roof top mantles into `ROOFTOP_GLIDE`; deep front wall / hazard / `Y < 2m` crashes unless `invulnTimer > 0`.
  8. `triggerRevive` restores player above safe rooftop with `2.5s` `invulnTimer` and clears `CRASHED`.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npx vitest run tests/physics.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `types.ts`, `InputController.ts`, and `SwingPhysics.ts`**
  Implement exact gesture disambiguation (`<180ms` tap -> immediate snap-swing; `<260ms` second tap -> cancel into Air Zip; horizontal drag while airborne suppresses attach; `150ms` early-press buffer) and pendulum/collision math.

- [ ] **Step 4: Run tests to verify pass, commit & push**
  Run: `npx vitest run tests/physics.test.ts` -> Expected: PASS.
  Commit and push to `origin/main`.

---

### Task 4: Procedural Endless World, Biomes, Fairness Validator & Object Pool

**Files:**
- Create: `/home/antigravity/skyline-swingers/src/game/ObjectPool.ts`
- Create: `/home/antigravity/skyline-swingers/src/game/Biomes.ts`
- Create: `/home/antigravity/skyline-swingers/src/game/WorldGenerator.ts`
- Test: `/home/antigravity/skyline-swingers/tests/worldgen.test.ts`

**Interfaces:**
- Consumes: `BIOMES` from `src/data/catalog.ts`, `AnchorPoint`, `BuildingBox`, `HazardBox` from `src/game/types.ts`
- Produces:
  - `ObjectPool<T>` (`acquire()`, `release(item)`, `releaseAll()`, `activeCount()`)
  - `getBiomeEnvironment(distanceMeters: number): BiomeEnvironment`
  - `CHUNK_DEPTH = 45`
  - `WorldGenerator` (`reset()`, `update(playerZ: number): WorldChunk[]`, `getActiveChunks(): WorldChunk[]`, `getActiveAnchors(): AnchorPoint[]`, `getActiveBuildings(): BuildingBox[]`, `getActiveHazards(): HazardBox[]`, `findSafeRevivePosition(playerZ: number): Vec3`)
  - `validateChunkFairness(chunk: WorldChunk): boolean`

- [ ] **Step 1: Write failing tests in `tests/worldgen.test.ts`**
  Test:
  1. `ObjectPool` reuses released objects without growing beyond peak demand.
  2. `getBiomeEnvironment` returns correct primary biome IDs across `0, 600, 1200, 1800, 2400, 3000`, blends smoothly during `150m` transition bands, and cycles past `3600m`.
  3. Difficulty tiers (`0-500`, `500-1500`, `1500-3000`, `3000-5000`, `5000+`) unlock moving cranes/drones at `>=1500m` and narrow/split layouts at `>=3000m`.
  4. **Review Focus:** Generating 120 consecutive chunks (`0m` to `5,400m+`) passes `validateChunkFairness(chunk) === true` for every chunk and maintains `<= 9` active pooled chunks as `playerZ` advances.
  5. `findSafeRevivePosition` returns `y >= 34` clear of any hazard overlap.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npx vitest run tests/worldgen.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `ObjectPool.ts`, `Biomes.ts`, and `WorldGenerator.ts`**
  Implement deterministic/seeded-optional procedural chunk layouts with flanking towers, central skyline islands, Brooklyn bridges, Central Park valleys, coin swing arcs, rare diamonds, moving cranes/drones, and fairness validation.

- [ ] **Step 4: Run tests to verify pass, commit & push**
  Run: `npx vitest run tests/worldgen.test.ts` -> Expected: PASS.
  Commit and push to `origin/main`.

---

### Task 5: 3D Visuals — Textures, 6 Characters, 8 Rope Skins, City Renderer, Particles & Camera

**Files:**
- Create: `/home/antigravity/skyline-swingers/src/game/ProceduralTextures.ts`
- Create: `/home/antigravity/skyline-swingers/src/game/PlayerModel.ts`
- Create: `/home/antigravity/skyline-swingers/src/game/RopeVisuals.ts`
- Create: `/home/antigravity/skyline-swingers/src/game/Particles.ts`
- Create: `/home/antigravity/skyline-swingers/src/game/SpeedLines.ts`
- Create: `/home/antigravity/skyline-swingers/src/game/CameraRig.ts`
- Create: `/home/antigravity/skyline-swingers/src/game/WorldRenderer.ts`
- Test: `/home/antigravity/skyline-swingers/tests/visuals.test.ts`

**Interfaces:**
- Consumes: `CHARACTERS`, `ROPES`, `WorldChunk`, `BiomeEnvironment`, `PlayerState`, `ObjectPool`
- Produces:
  - `TextureCache` (`getBuildingMaterial(biomeId, quality)`, `getBillboardMaterial(variant)`, `getRoadMaterial()`)
  - `PlayerModel` (`root: THREE.Group`, `setCharacter(characterId: string)`, `updateAnimation(state: PlayerState, time: number, dt: number)`)
  - `RopeVisuals` (`root: THREE.Group`, `setRopeSkin(ropeId: string)`, `update(attached: boolean, handPos: Vec3, anchorPos: Vec3, dt: number)`, `emitAttach(pos: Vec3)`, `emitRelease(pos: Vec3)`)
  - `ParticleSystem` (`emitCoinBurst`, `emitDiamondBurst`, `emitZipBurst`, `emitReviveBurst`, `update(dt)`)
  - `SpeedLinesOverlay` (`update(speed: number, dt: number)`, `resize(w, h)`)
  - `CameraRig` (`update(playerPos, vel, steerX, isSwinging, isCrashed, dt)`, `triggerShake(amount)`)
  - `WorldRenderer` (`sync(chunks, env, targetAnchor, time, dt, quality)`)

- [ ] **Step 1: Write failing tests in `tests/visuals.test.ts`**
  Verify `PlayerModel` builds distinct non-empty `THREE.Group` hierarchies for all 6 character IDs, `RopeVisuals` configures all 8 rope skin IDs cleanly, and `CameraRig` updates position/FOV smoothly without NaNs across extreme velocities.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npx vitest run tests/visuals.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement procedural textures, character rigs, rope skins, particle pool, speed lines, camera rig, and pooled world renderer**
  Ensure all 6 character silhouettes (masks, scarves, hoods, cyber circuits, ninja headband tails, mecha thrusters) and 8 rope skins (including animated rainbow/cosmic/energy variants) share cached materials/geometries and animate cleanly.

- [ ] **Step 4: Run tests to verify pass, commit & push**
  Run: `npx vitest run tests/visuals.test.ts && npx tsc --noEmit` -> Expected: PASS.
  Commit and push to `origin/main`.

---

### Task 6: Offline Procedural Web Audio Engine

**Files:**
- Create: `/home/antigravity/skyline-swingers/src/audio/AudioManager.ts`
- Test: `/home/antigravity/skyline-swingers/tests/audio.test.ts`

**Interfaces:**
- Produces:
  - `computeMusicIntensity(speed: number, distance: number): number` (clamped `[0, 1]`)
  - `computeCoinPitch(combo: number): number`
  - `AudioManager` (`unlock()`, `setVolumes(musicVol, sfxVol)`, `startMusic()`, `stopMusic()`, `update(speed, altitude, distance, isPlaying)`, `playAttach()`, `playRelease()`, `playAirZip()`, `playCoin(combo)`, `playDiamond()`, `playRooftopLand()`, `playCrash()`, `playRevive()`, `playUiClick()`, `playUnlock()`)

- [ ] **Step 1: Write failing tests in `tests/audio.test.ts`**
  Test `computeMusicIntensity` scaling monotonically from `0` to `1`, `computeCoinPitch` ascending cleanly with cap, and `AudioManager` gracefully handling environments without `window.AudioContext` without throwing on any SFX/update call.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npx vitest run tests/audio.test.ts` -> Expected: FAIL.

- [ ] **Step 3: Implement `src/audio/AudioManager.ts`**
  Build procedural Web Audio synthwave step sequencer (kick, snare, bass, arp, lead layered by intensity), dynamic city wind noise filter, and synthesized SFX for every player & menu action.

- [ ] **Step 4: Run tests to verify pass, commit & push**
  Run: `npx vitest run tests/audio.test.ts` -> Expected: PASS.
  Commit and push to `origin/main`.

---

### Task 7: Game Engine Loop, 3D Showcase & Complete UI / HUD

**Files:**
- Modify: `/home/antigravity/skyline-swingers/index.html`
- Modify: `/home/antigravity/skyline-swingers/src/main.ts`
- Create: `/home/antigravity/skyline-swingers/src/game/GameEngine.ts`
- Create: `/home/antigravity/skyline-swingers/src/ui/ShopPreview.ts`
- Create: `/home/antigravity/skyline-swingers/src/ui/UIManager.ts`
- Create: `/home/antigravity/skyline-swingers/src/ui/styles.css`

**Interfaces:**
- Consumes: All modules from Tasks 2–6.
- Produces: Complete playable game with Main Menu (live 3D skyline + center character showcase, Best Distance, Coins, Diamonds, Play, Character Shop, Rope Shop, Settings), In-Game HUD (Distance, Biome toast, Coins, Diamonds, Pause, optional Speedometer, Swing Combo, Air Zip readiness), Pause overlay, Rotating 3D Character & Rope Shops, Settings Modal, and Game Over modal with Diamond Revive + Restart + Main Menu.

- [ ] **Step 1: Run `modern-web-guidance` checks before writing UI/CSS**
  Run `npx -y modern-web-guidance@latest search` for `"modal dialog"`, `"range slider"`, and `"touch gesture viewport"`, and retrieve matching guides to ensure modern Baseline CSS/HTML accessibility and touch patterns.

- [ ] **Step 2: Implement `GameEngine.ts` and `ShopPreview.ts`**
  Wire physics, collectibles collection detection, obstacle & crane animation, biome transitions, menu idle flyover camera, slow-mo crash camera pullout, and revive flow in `GameEngine.ts`, plus the interactive drag-to-rotate 3D preview turntable in `ShopPreview.ts`.

- [ ] **Step 3: Implement `index.html`, `styles.css`, `UIManager.ts`, and wire `main.ts`**
  Build responsive portrait-first glassmorphic arcade UI with crisp typography, accessible contrast, smooth transitions, animated Game Over counters, and shop preview modals.

- [ ] **Step 4: Run full unit tests, typecheck, and Vite production build**
  Run: `npm test && npx tsc --noEmit && npm run build` -> Expected: All PASS, `dist/` built cleanly.
  Commit and push to `origin/main`.

---

### Task 8: Capacitor Android APK Build, Live Browser Playtest & Final GitHub Sync

**Files:**
- Create: `/home/antigravity/skyline-swingers/capacitor.config.ts`
- Create/Modify: `/home/antigravity/skyline-swingers/android/...` (generated via Capacitor, configured for portrait fullscreen & offline assets)
- Create: `/home/antigravity/skyline-swingers/README.md`

**Interfaces:**
- Consumes: Built `dist/` web bundle from Task 7.
- Produces: Compiled Android APK (`android/app/build/outputs/apk/debug/app-debug.apk`), verified live WebGL run, and complete pushed GitHub repository.

- [ ] **Step 1: Initialize Capacitor and configure Android project**
  Create `capacitor.config.ts` (`appId: 'com.skylineswingers.app'`, `appName: 'Skyline Swingers'`, `webDir: 'dist'`). Run `npx cap add android`, configure `AndroidManifest.xml` (`screenOrientation="portrait"` or sensorPortrait, hardwareAccelerated, fullscreen), and run `npx cap sync android`.

- [ ] **Step 2: Build Android debug APK with Gradle & local Android SDK**
  Ensure `ANDROID_HOME=/opt/android-sdk` and run `./gradlew assembleDebug` inside `android/`. Verify `app-debug.apk` exists and is non-empty.

- [ ] **Step 3: Verify live running game in browser**
  Launch Vite preview/dev server (`IsDaemon: true`) and inspect/interact via Chrome DevTools / browser subagent: verify Main Menu renders 3D skyline & character, test Character Shop 3D rotation & Rope Shop, open Settings, start a run, trigger swing & steering inputs, verify HUD updates, pause/resume, and check zero console/page errors.

- [ ] **Step 4: Final verification, README, and GitHub push**
  Run `npm test && npx tsc --noEmit && npm run build`. Add concise `README.md` with controls, features, and APK build instructions. Commit all files (including `android/` Gradle project, excluding heavy `build/` outputs per `.gitignore`, or upload APK via GitHub Release if helpful) and run `git push origin main`. Verify `git status` is clean.
