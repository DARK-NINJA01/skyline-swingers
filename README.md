# Skyline Swingers

**Skyline Swingers** is a 3D aerial web-swinging endless arcade runner set across the New York City skyline. Swing from skyscraper anchors, chain sweet-spot releases for momentum and coin combos, dodge aerial hazards, and dash through six seamlessly transitioning NYC districts — completely offline on web and Android.

---

## Features

- **3D Pendulum Swing Physics:** Momentum-driven rope attachment, sweet-spot release boosts, snap-swings, rooftop landings/mantling, and building wall deflection.
- **100% Offline Procedural World & Audio:** Procedural NYC architecture, textures, WebGL particle/speed-line effects, and a procedural Web Audio soundtrack + SFX engine with zero external asset fetches.
- **Interactive 3D Cosmetic Shops:** Live draggable 3D previews for every character and rope skin.

---

## Controls

### Mobile (Touch)
| Gesture | Action |
| --- | --- |
| **Touch & Hold** | Shoot web tether and swing from the best overhead anchor; release to launch forward |
| **Quick Tap** | Snap-Swing — fast micro-swing pulse for quick course corrections |
| **Swipe Left / Right (Hold & Drag)** | Steer laterally in midair and bias anchor selection |
| **Double-Tap** | **Air Zip** — forward/upward boost (2.5 s cooldown) |

### Desktop (Keyboard & Mouse)
| Input | Action |
| --- | --- |
| **Hold `Space` or Left Mouse** | Shoot tether and swing; release to launch |
| **Quick Click** | Snap-Swing |
| **`A` / `D` or `←` / `→` (or Mouse Drag)** | Steer left / right |
| **`W`, `↑`, or `Shift`** (or Double-Click) | **Air Zip** forward/upward boost (2.5 s cooldown) |
| **`Esc` / `P`** | Pause / resume |

---

## 6 NYC Biomes

Every **600 m**, the skyline transitions smoothly (over a 150 m blend zone) through six distinct districts before cycling:

1. **Manhattan Downtown** (`0 m`) — Golden-hour sunset sky and classic glass/brick towers
2. **Brooklyn** (`600 m`) — Warm coastal haze and terracotta-accented blocks
3. **Times Square** (`1,200 m`) — Twilight violet sky with vivid neon emissive facades
4. **Central Park** (`1,800 m`) — Bright daytime blue sky and lush green parkside palette
5. **Financial District** (`2,400 m`) — Crisp steel-blue canyon and reflective high-rises
6. **Night City** (`3,000 m`) — Deep midnight skyline lit by cyan neon towers

---

## Characters & Rope Skins (Cosmetic Only)

All unlockable characters and ropes are **purely cosmetic** — gameplay physics and stats are identical across every loadout.

### Characters (6)
- **Classic Web Hero** — Free (starter)
- **Jungle Explorer** — 500 coins
- **Shadow Runner** — 1,000 coins
- **Neon Phantom** — 1,800 coins
- **Urban Ninja** — 2,500 coins
- **Cyber Swinger** — 3,500 coins

### Rope Skins (8)
- **Classic White Web** — Free (starter)
- **Red Energy Rope** — 250 coins
- **Electric Blue Cable** — 400 coins
- **Golden Rope** — 650 coins
- **Neon Green Rope** — 900 coins
- **Shadow Black Rope** — 1,200 coins
- **Cosmic Purple Rope** — 1,600 coins
- **Rainbow Energy Trail** — 2,500 coins

---

## Diamond Revive System

- Collect **Diamonds** floating along high-altitude and risky skyline paths.
- On a wipeout, spend diamonds to **Continue** mid-run: you respawn at safe altitude with **2.5 seconds of invulnerability**.
- Revive cost scales per run: **1 Diamond** for the 1st revive, **2 Diamonds** for the 2nd, **3 Diamonds** for the 3rd, and so on.

---

## Local Offline Save

Progress (coins, diamonds, best distance, unlocked/equipped characters & ropes, and audio/graphics settings) is stored locally on-device in `localStorage` under `skyline_swingers_save_v1`. No account, server, or internet connection is required.

---

## Development Scripts

```bash
# Install dependencies
npm install

# Start Vite dev server
npm run dev

# Run unit tests (Vitest)
npm test

# Type-check with TypeScript
npx tsc --noEmit

# Build production web bundle into dist/
npm run build
```

---

## Android APK Build Instructions

The Android wrapper uses **Capacitor 8** (`com.skylineswingers.app`), locked to portrait orientation with hardware acceleration and offline bundled assets.

### Prerequisites
- Node.js 20+ & npm
- JDK 17 or 21
- Android SDK installed (e.g. `/opt/android-sdk`)

### Build Debug APK

```bash
# 1. Build web bundle and sync into the Android project
npm run build
npx cap sync android

# 2. Assemble the debug APK with Gradle
cd android
ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk ./gradlew assembleDebug
```

The compiled APK is output to:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```
