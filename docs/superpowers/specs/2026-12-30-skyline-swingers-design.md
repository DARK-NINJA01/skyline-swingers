# Skyline Swingers — Design Document

**Date:** 2026-12-30  
**Target Platform:** Android smartphones (offline-capable APK) + WebGL browser preview  
**Chosen Approach:** Three.js (WebGL) + TypeScript + Vite + Web Audio API, packaged as an offline Android APK via Capacitor + Gradle

---

## 1. Intent & Why

Create **Skyline Swingers**, a fast, responsive, momentum-driven 3D endless swinging arcade adventure through stylized New York City biomes. Unlike generic lane-based endless runners where the character runs automatically on flat ground, the core identity of Skyline Swingers is **fluid, rewarding pendulum-and-launch swinging** between skyscraper anchors—combining accessible one-thumb mobile controls with a high skill ceiling around release timing, swing chaining, aerial lane steering, and risk-reward coin/diamond routes.

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Heroic, Forgiving Swinging Feel:** Momentum-based pendulum physics with smart anchor targeting, tangent launch boost, combo chaining, aerial directional control, and a double-tap Air Zip ability.
- **6 Distinct NYC Biomes with Smooth Transitions:** Manhattan Downtown, Brooklyn, Times Square, Central Park, Financial District, and Night City, dynamically shifting sky, fog, lighting, building architecture, and props during a run.
- **Collectibles & Second-Chance Loop:** Spinning gold coins in curved/aerial trajectories, rare glowing diamonds, and a diamond-powered Game Over Revive system that restores the player safely above a nearby rooftop with temporary protection.
- **3D Cosmetic Shop & Progression:** 6 original 3D characters (each with unique stylized geometry, mask/gear, and swing/dive animations) and 8 rope skins (custom colors, attachment bursts, trail ribbons, release particles), previewed on a rotating 3D showcase, unlocked via coins, purely cosmetic.
- **Distance-Based Difficulty Escalation:** Progressive pacing from 0–500m through 5,000m+ introducing moving construction cranes, rooftop hazards, flying drones/aircraft, narrow passages, and elevation shifts while remaining fair and readable.
- **Polished 3D Presentation & Dynamic Audio:** 60 FPS target on Android via object pooling, procedural textures/instancing, dynamic camera FOV/follow, speed-line motion blur, and an adaptive procedural Web Audio soundtrack + full SFX suite.
- **Offline Persistence & Android APK:** Full offline gameplay with local save persistence and a built Android debug APK alongside the playable Vite web build.

### Non-Goals
- Online multiplayer, leaderboards, cloud accounts, or in-app purchases/real-money billing.
- Overly punishing, realistic rigid-body ragdoll physics that cause frequent frustrating misses.
- Copyrighted superhero costumes, logos, or trademarked NYC brand signage.

### Anti-Goals
- **Generic auto-runner feel:** The player must never feel like they are merely running down a track; swinging arcs, air time, and release velocity must drive traversal.
- **Unavoidable collisions:** Obstacles and gaps must always leave at least one readable, reachable swing or aerial path.
- **Frame drops or GC hitches on mobile:** Continuous `new` allocations for buildings, coins, and particles during gameplay are forbidden; object pools must recycle active world entities.

---

## 3. Constraints

- **Environment:** No Unity/Godot engine or Android emulator is present in the workspace; Node.js 22, Java, Gradle, and Android SDK (`platforms/android-34`–`36`, `build-tools/33.0.2`–`35.0.0`) are installed.
- **Offline Execution:** The Android app and web build must run 100% offline with zero network calls for assets, fonts, or audio.
- **Mobile Touch Ergonomics:** Must support touch gestures cleanly (`touch-action: none`, multi-gesture recognition without browser scroll/zoom interference) as well as keyboard/mouse controls for desktop testing.
- **Original IP:** All character designs and billboard artwork must be 100% original stylized creations.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
|---|---|---|---|
| **1. Three.js (WebGL) + Vite + TypeScript + Capacitor Android APK** | Modern WebGL 3D engine with procedural stylized meshes/textures, Web Audio synth/SFX, responsive HTML/CSS HUD, wrapped into an offline Android WebView APK via Capacitor + Gradle. | Renders inside Android WebView rather than native OpenGL ES, requiring careful draw-call/pooling discipline for 60 FPS; excels at rapid visual iteration, live browser verification, and clean 3D UI/shop integration. | **Selected by user** |
| **2. Pure Native Android (Kotlin + libGDX / OpenGL ES)** | Native JVM/NDK rendering compiled directly to an APK. | No WebView overhead, but impossible to visually preview/playtest in this environment without an emulator and significantly slower to craft 3D menus, shaders, and stylized UI. | Rejected |

---

## 5. Architecture & Detailed Design

### 5.1 Core Swinging & Movement Physics
- **Coordinate System:** Player progresses along `-Z` (forward), `+Y` (up), `X` (lateral corridor roughly `[-12, +12]` meters).
- **States:** `SWINGING`, `AIRBORNE`, `ZIPPING` (double-tap burst), `ROOFTOP_GLIDE` (brief safe skim if landing on a rooftop rather than falling to street level), `REVIVING` (protected spawn glide), `CRASHED`.
- **Smart Anchor Selection:**
  - Flanking skyscrapers and overhead structures (cranes, bridges, elevated gantries) expose anchor points in 3D space.
  - Anchor candidates are scored by forward distance ahead of the player (`+6m` to `+38m`), lateral proximity (preferring anchors toward the player's current lateral position/steer direction), and upward angle (`15°`–`65°` above player) so holding/tapping latches onto the most natural forward-upward anchor.
  - A subtle diegetic reticle highlights the active/nearest target anchor ahead so players always read upcoming swing opportunities.
- **Pendulum & Launch Physics (User-Confirmed `Z–Y` Primary Plane + Gentle Lateral Pull):**
  - On attach, rope length `L` is initialized from player-to-anchor distance (clamped to `[10m, 34m]` and gently shortened/reeled slightly if the player is dangerously low to provide forgiving lift).
  - Gravity pulls downward (`g ≈ 30 m/s²`), and the pendulum constraint operates primarily in the forward-vertical (`Z–Y`) plane while injecting a controlled angular drive/pump forward so swinging builds exhilarating speed rather than stalling.
  - Anchors on left/right flanking skyscrapers exert only a **gentle, counterable lateral pull** toward the anchor's side, preserving crisp player lane control while keeping the 3D rope tension visually authentic.
  - **Release & Swing Chain Combo (Our Call):** Releasing converts tangential velocity into free-flight velocity with a slight upward-forward sweet-spot bonus when released during the rising forward quarter of the arc (`vy > 0`), incrementing the **Swing Chain Combo** counter. Higher chains grant a smooth forward momentum bonus and spawn bonus coin bursts along the launch arc (no separate points-score metric—distance, coins, and diamonds remain the core run metrics).
- **One-Thumb Unified Controls (User-Confirmed + Desktop Parity):**
  - **Hold screen / Mouse Down / Spacebar:** Attach to best available anchor and maintain swing; if pressed slightly early while falling into range, a `150ms` input buffer latches as soon as an anchor enters range. Dragging horizontally while holding carves smoothly along the `X` axis.
  - **Release:** Detach rope cleanly into aerial flight.
  - **Tap (`<180ms`, minimal drag):** Immediately fires a quick snap-swing burst (zero latency—attaches briefly, pulls forward/upward, and auto-releases at peak forward momentum).
  - **Quick Second Tap (`<260ms` after first tap) / W / Shift / Up Arrow:** Cancels any active snap-swing and triggers **Air Zip** — a twin forward web-dash burst (`2.5s` cooldown, shown via subtle HUD ring/pill) giving an immediate forward + upward boost to cross wide gaps or recover from a low drop.
  - **Swipe Left / Right while Airborne (or A/D, Left/Right Arrows):** Horizontal drag exceeding swipe threshold steers laterally along `X` and suppresses the attach buffer/tap-swing so dodging obstacles never misfires a rope.
- **Camera System:**
  - Smooth spring-damped third-person follow camera positioned behind and slightly below/above based on vertical velocity, looking ahead of the player so upcoming buildings, anchors, and obstacles stay clearly visible.
  - Dynamic FOV (`64°` base scaling smoothly up to `82°` at peak swing speeds) + subtle roll tilt into lateral turns/swings + impact shake on crash or revival.

### 5.2 Endless Procedural World & 6 NYC Biomes
- **Chunked Pooling Architecture:**
  - City advances in modular chunks (`45m` depth each), maintaining ~8 active chunks ahead (`360m` draw horizon) and recycling chunks `50m` behind the camera.
  - Buildings line both sides of the urban canyon plus occasional central skyline islands/stepped rooftops, with randomized heights, setbacks, spires, water towers, and anchor brackets.
- **Biomes & Transitions (cycling & escalating):**
  - Smoothly interpolates sky gradient, directional sunlight color/angle, hemisphere fill, exponential fog color/density, and material accents over a `~150m` transition zone:
    1. **Manhattan Downtown (0m+):** Golden-hour sunlight, sleek glass & steel corporate towers, rooftop helipads/billboards.
    2. **Brooklyn (600m+):** Warm afternoon haze, brick/brownstone stepped facades, water towers, industrial warehouses, suspension-bridge truss arches spanning the canyon.
    3. **Times Square (1,200m+):** Dusk/twilight glow, bright animated procedural neon billboards & tickers, dense colorful emissive signage.
    4. **Central Park (1,800m+):** Crisp natural daylight, wide tree-filled park valley flanked by grand perimeter avenues & park pavilions/arches providing elevated swing points.
    5. **Financial District (2,400m+):** Cool high-contrast daylight, ultra-tall monolithic modern glass towers, narrower canyon corridors, fast verticality.
    6. **Night City (3,000m+):** Deep midnight blue atmosphere, glowing cyan/amber window grids, neon light strips, reflective glossy road/glass accents.
  - Beyond 3,600m, biomes continue cycling in randomized order with heightened speed and obstacle density.

### 5.3 Progressive Difficulty, Obstacles & Forgiving Collisions
- **0–500m:** Wide canyons, generous anchor density, forgiving building heights, minimal rooftop clutter.
- **500–1,500m:** Varied elevations, rooftop AC units/antennas/billboards (landing on rooftops glides safely unless hitting an obstacle head-on), occasional static crane arms.
- **1,500–3,000m:** Faster base cruise speed, **moving construction cranes** (sweeping yellow booms with clear warning beacons and grapple anchors on their tips), **flying drones/helicopters** patrolling horizontal lanes with glowing silhouettes.
- **3,000–5,000m:** Narrower glass canyon passages, dual-elevation splits (high-risk/high-reward upper paths with extra coins/diamonds vs. safer lower paths), chained obstacles.
- **5,000m+:** Endless high-speed mastery tier with faster crane sweeps, dense drone patrols, and long gap chains requiring Air Zip + optimal release timing.
- **Forgiving Arcade Collision & Fairness Guarantee (User-Confirmed):**
  - Grazing flanking canyon walls or side faces gently deflects/wall-slides the player back into the lane with mild speed bleed rather than instantly killing the run.
  - Touching a front-facing building edge within `3.5m` of the roofline automatically vaults/mantles the player smoothly into a `ROOFTOP_GLIDE`.
  - Deep head-on wall impacts well below roof height, hitting explicit hazards (crane booms, drones, rooftop obstructions), or falling below street level (`Y < 2m`) trigger Game Over (or consume shield if reviving).
  - Every chunk generator validates that at least one obstacle-free lane/elevation corridor and valid anchor chain exist through the chunk.

### 5.4 Collectibles & Second-Chance Revival
- **Gold Coins:** Pooled spinning beveled gold medallions with glow rims; spawned in straight trails, parabolic swing arcs matching real pendulum trajectories, and risky aerial paths. Collecting plays an escalating-pitch chime and golden burst, updating live HUD & persistent balance.
- **Diamonds:** Rare cyan/prismatic rotating octahedrons spawned on high aerial arcs, near crane tips, or between narrow towers. Distinct crystalline chime + burst particles.
- **Second Chance / Revive System:**
  - Triggered when hitting street ground or a fatal obstacle/impact.
  - Game Over modal shows Distance, Best Distance (with "NEW RECORD!" badge if beaten), Run Coins, Run Diamonds, and **CONTINUE** button with diamond cost (`1` diamond for first revive, `+1` per additional revive in the same run).
  - Accepting revive deducts diamonds, places the player at safe altitude (`Y = 38m`) above a clear/safe rooftop corridor ahead, grants `2.5s` temporary golden/cyan shield invulnerability + gentle glide recovery, and preserves current distance and run collectibles.

### 5.5 Characters & Rope Cosmetics (3D Rotating Showcase)
All 6 characters are original stylized 3D articulated models (head/mask, torso, limbs that animate dynamically in idle, swing hang, release tuck/flip, and dive poses) and purely cosmetic:
1. **Classic Web Hero** *(Starter — Unlocked)*: Crimson & cobalt athletic suit with white expressive visor eyes and web-patterned chest emblem.
2. **Jungle Explorer** *(500 Coins)*: Adventurer vest, leaf-green scarf, weathered satchel strap, golden bracers.
3. **Shadow Runner** *(1,000 Coins)*: Matte obsidian stealth suit, hooded cowl, glowing slate eyes, trailing dark cloak ribbon.
4. **Neon Phantom** *(1,800 Coins)*: Sleek dark-chrome cybernetic suit with pulsing cyan energy circuit lines and translucent visor.
5. **Urban Ninja** *(2,500 Coins)*: Charcoal & crimson street-shinobi wrap, headband tails that stream in the wind, armored shin guards.
6. **Cyber Swinger** *(3,500 Coins)*: Mecha-plated titanium/amber frame, articulated thruster pack, glowing optic visor.

All 8 Rope Skins feature custom tube/ribbon color, attachment flash, dynamic trail particles, and release burst particles:
1. **Classic White Web** *(Starter — Unlocked)*
2. **Red Energy Rope** *(250 Coins)*
3. **Electric Blue Cable** *(400 Coins)*
4. **Golden Rope** *(650 Coins)*
5. **Neon Green Rope** *(900 Coins)*
6. **Shadow Black Rope** *(1,200 Coins)*
7. **Cosmic Purple Rope** *(1,600 Coins)*
8. **Rainbow Energy Trail** *(2,500 Coins)*

### 5.6 UI Screens & HUD
- **Main Menu:** Live animated 3D NYC skyline backdrop with the currently equipped character posed/swinging-idle in the center showcase; top bar showing Best Distance, Total Coins, Total Diamonds; prominent **PLAY** CTA; buttons for **Character Shop**, **Rope Shop**, and **Settings**.
- **In-Game HUD:** Minimal translucent overlay — Top-center Distance (`m`) + current Biome toast on transitions; Top-left Coins & Diamonds; Top-right Pause button; optional bottom/side Speed (`km/h`) & Swing Combo indicator + subtle Air Zip readiness pill.
- **Pause Overlay:** Resume, Restart, Settings (quick audio toggles), Main Menu.
- **Character & Rope Shops:** Interactive rotating 3D preview turntable (drag to spin + auto-rotate), stat-free cosmetic badges, price/Unlock/Equip button with instant visual swap on the 3D model.
- **Settings Modal:** Music Volume, SFX Volume, Graphics Quality (`High` / `Performance` — adjusts pixel ratio, fog/building detail & particle density), Speedometer Toggle, Reset Save (with confirmation).
- **Game Over Screen:** Dramatic slow-mo camera pullout behind the crash, animated distance/coins/diamonds count-up, Best Distance, **CONTINUE (Diamond Cost)**, **RESTART**, **MAIN MENU**.

### 5.7 Audio Design (Offline Web Audio Engine)
- **Adaptive Electronic Soundtrack:** Procedural Web Audio synthwave/arcade loop (kick/snare groove, driving synth bass, arpeggiated chords, lead melody) whose tempo/filter cutoff/layer density smoothly intensifies with player speed and distance.
- **Ambient Cityscape:** Subtle wind rush whose gain & bandpass frequency rise with swing speed and altitude.
- **Action SFX:** Distinct synthesized sounds for rope attach (*thwip/snap*), rope release (*whoosh*), Air Zip dash, coin pickup (pitch scales up on consecutive pickups), diamond pickup (shimmering arpeggio), rooftop skim/land, crash impact, revive power-up, and UI button taps/unlock fanfare.

### 5.8 Technical Architecture & Save Persistence
- **Project Structure:**
  - `src/game/`: `GameEngine.ts`, `SwingPhysics.ts`, `WorldGenerator.ts`, `Biomes.ts`, `ObjectPool.ts`, `PlayerModel.ts`, `RopeVisuals.ts`, `Collectibles.ts`, `Obstacles.ts`, `Particles.ts`, `CameraRig.ts`, `SpeedLines.ts`
  - `src/audio/`: `AudioManager.ts`
  - `src/data/`: `catalog.ts` (characters, ropes, biome configs), `storage.ts` (versioned offline save schema)
  - `src/ui/`: `UIManager.ts`, `ShopPreview.ts` (3D rotating showcase renderer), `styles.css`
  - `android/`: Capacitor Android project built via Gradle into `app-debug.apk`.
- **Save Schema (`skyline_swingers_save_v1`):**
  - `coins`, `diamonds`, `bestDistance`, `unlockedCharacters[]`, `unlockedRopes[]`, `equippedCharacter`, `equippedRope`, `settings { musicVolume, sfxVolume, quality, showSpeed }`
- **Performance Discipline:**
  - Shared `BufferGeometry` & cached `Material` instances per biome/cosmetic; procedural canvas textures generated once at startup.
  - Pre-allocated object pools for building blocks, anchors, coins, diamonds, obstacles, and particle emitters.
  - Frame-delta clamping (`dt <= 0.05s`) so tab switches or brief hitches never explode physics.
- **GitHub Delivery:**
  - Initialize a GitHub repository (`DARK-NINJA01/skyline-swingers`) via `gh` and push commits incrementally as each phase completes, including the built web bundle, Android project, and tests.

---

## 6. Decisions Left to the Builder

- Exact numerical tuning constants for gravity, swing angular boost, release sweet-spot multiplier, Air Zip impulse/cooldown, and chunk gap spacing (to be tuned during playtesting so swinging feels effortless and exhilarating).
- Exact procedural texture patterns for building windows, billboards, and sky gradients.
- Detailed layout breakpoints, CSS micro-animations, and responsive scaling across portrait mobile screens and widescreen desktop previews.
