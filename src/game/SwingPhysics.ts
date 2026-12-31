import type {
  AnchorPoint,
  BuildingBox,
  HazardBox,
  InputFrame,
  PhysicsStepEvents,
  PlayerState,
  Vec3,
} from './types';

export const CORRIDOR_HALF_WIDTH = 12;

const MAX_DT = 0.05;
const GRAVITY = 30;
const PLAYER_RADIUS = 0.65;
const STREET_CRASH_Y = 2;
const MANTLE_TOLERANCE = 3.5;

const MIN_ANCHOR_FORWARD_DIST = 6;
const MAX_ANCHOR_FORWARD_DIST = 38;
const MIN_ANCHOR_ELEVATION_DEG = 15;
const MAX_ANCHOR_ELEVATION_DEG = 65;

const MIN_ROPE_LENGTH = 10;
const MAX_ROPE_LENGTH = 34;

const SNAP_SWING_DURATION = 0.22;
const AIR_ZIP_DURATION = 0.28;
const AIR_ZIP_COOLDOWN = 2.5;
const ATTACH_BUFFER_DURATION = 0.15;
const REVIVE_INVULN_DURATION = 2.5;
const REVIVE_MIN_Y = 38;

const MIN_FORWARD_SPEED = 14;
const MAX_FORWARD_SPEED = 62;
const MAX_LATERAL_SPEED = 22;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function createEmptyEvents(): PhysicsStepEvents {
  return {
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
}

export function createInitialPlayerState(): PlayerState {
  return {
    mode: 'AIRBORNE',
    pos: { x: 0, y: 26, z: 0 },
    vel: { x: 0, y: 2, z: -22 },
    distanceMeters: 0,
    swingCombo: 0,
    activeAnchor: null,
    ropeLength: 0,
    isSnapSwing: false,
    snapTimer: 0,
    zipCooldown: 0,
    zipTimer: 0,
    invulnTimer: 0,
    attachBufferTimer: 0,
    steerInput: 0,
    crashReason: null,
  };
}

export function selectBestAnchor(
  pos: Vec3,
  vel: Vec3,
  steerDir: number,
  anchors: AnchorPoint[],
): AnchorPoint | null {
  let bestAnchor: AnchorPoint | null = null;
  let bestScore = -Infinity;

  const forwardSpeed = Math.max(0, -vel.z);
  const idealForward = clamp(forwardSpeed * 0.72, 16, 26);
  const clampedSteer = clamp(steerDir, -1, 1);
  const targetX = pos.x + clampedSteer * 10;

  for (const anchor of anchors) {
    const forwardDist = pos.z - anchor.z;
    if (forwardDist < MIN_ANCHOR_FORWARD_DIST || forwardDist > MAX_ANCHOR_FORWARD_DIST) {
      continue;
    }

    const dy = anchor.y - pos.y;
    if (dy <= 0) {
      continue;
    }

    const dx = anchor.x - pos.x;
    const horizDist = Math.hypot(dx, forwardDist);
    if (horizDist < 0.001) {
      continue;
    }

    const elevationDeg = (Math.atan2(dy, horizDist) * 180) / Math.PI;
    if (elevationDeg < MIN_ANCHOR_ELEVATION_DEG || elevationDeg > MAX_ANCHOR_ELEVATION_DEG) {
      continue;
    }

    const forwardScore = 1 - Math.min(1, Math.abs(forwardDist - idealForward) / 26);
    const angleScore = 1 - Math.min(1, Math.abs(elevationDeg - 38) / 35);
    const lateralScore = 1 - Math.min(1, Math.abs(anchor.x - targetX) / 24);

    let steerBonus = 0;
    if (Math.abs(clampedSteer) > 0.05 && Math.abs(dx) > 0.5) {
      const aligned = Math.sign(dx) === Math.sign(clampedSteer);
      steerBonus = (aligned ? 0.35 : -0.25) * Math.abs(clampedSteer);
    }

    const score = forwardScore * 0.35 + angleScore * 0.25 + lateralScore * 0.4 + steerBonus;
    if (score > bestScore) {
      bestScore = score;
      bestAnchor = anchor;
    }
  }

  return bestAnchor;
}

function attachToAnchor(state: PlayerState, anchor: AnchorPoint, isSnapSwing: boolean): void {
  const dz = state.pos.z - anchor.z;
  const dy = state.pos.y - anchor.y;
  let ropeLength = clamp(Math.hypot(dz, dy), MIN_ROPE_LENGTH, MAX_ROPE_LENGTH);

  if (state.pos.y < 14) {
    ropeLength = Math.max(MIN_ROPE_LENGTH, ropeLength - (14 - state.pos.y) * 0.35);
  }

  state.activeAnchor = anchor;
  state.ropeLength = ropeLength;
  state.mode = 'SWINGING';
  state.isSnapSwing = isSnapSwing;
  state.snapTimer = isSnapSwing ? SNAP_SWING_DURATION : 0;
  state.attachBufferTimer = 0;
  state.zipTimer = 0;

  if (state.vel.z > -MIN_FORWARD_SPEED) {
    state.vel.z = -16;
  }

  if (isSnapSwing) {
    state.vel.z = Math.max(-MAX_FORWARD_SPEED, state.vel.z - 4);
    state.vel.y = Math.max(state.vel.y + 4, 5);
  }
}

function releaseSwing(state: PlayerState, events: PhysicsStepEvents): void {
  events.released = true;
  state.activeAnchor = null;
  state.isSnapSwing = false;
  state.snapTimer = 0;
  state.mode = 'AIRBORNE';

  if (state.vel.y > 0 && state.vel.z < -4) {
    state.swingCombo += 1;
    events.sweetSpotRelease = true;
    events.sweetSpotCombo = state.swingCombo;
    const comboBoost = Math.min(state.swingCombo, 6) * 0.7;
    state.vel.z = Math.max(-MAX_FORWARD_SPEED, state.vel.z - (4.5 + comboBoost));
    state.vel.y += 3.5;
    events.bonusCoinsEarned = Math.min(5, state.swingCombo);
  } else {
    state.swingCombo = 0;
    events.sweetSpotRelease = false;
    events.sweetSpotCombo = 0;
    events.bonusCoinsEarned = 0;
  }
}

function findSupportingRoof(pos: Vec3, buildings: BuildingBox[]): BuildingBox | null {
  for (const b of buildings) {
    if (
      pos.x + PLAYER_RADIUS > b.minX &&
      pos.x - PLAYER_RADIUS < b.maxX &&
      pos.z + PLAYER_RADIUS > b.minZ &&
      pos.z - PLAYER_RADIUS < b.maxZ &&
      Math.abs(pos.y - PLAYER_RADIUS - b.maxY) <= 0.65
    ) {
      return b;
    }
  }
  return null;
}

function handleBuildingCollisions(
  state: PlayerState,
  prevPos: Vec3,
  buildings: BuildingBox[],
  events: PhysicsStepEvents,
): void {
  for (const b of buildings) {
    const overlaps =
      state.pos.x + PLAYER_RADIUS > b.minX &&
      state.pos.x - PLAYER_RADIUS < b.maxX &&
      state.pos.y + PLAYER_RADIUS > b.minY &&
      state.pos.y - PLAYER_RADIUS < b.maxY &&
      state.pos.z + PLAYER_RADIUS > b.minZ &&
      state.pos.z - PLAYER_RADIUS < b.maxZ;

    if (!overlaps) {
      continue;
    }

    const belowRoof = b.maxY - state.pos.y;
    const cameFromAbove = prevPos.y - PLAYER_RADIUS >= b.maxY - 0.5;

    if (state.mode === 'ROOFTOP_GLIDE' && state.pos.y - PLAYER_RADIUS >= b.maxY - 0.05) {
      state.pos.y = b.maxY + PLAYER_RADIUS;
      state.vel.y = Math.max(0, state.vel.y);
      continue;
    }

    if (b.kind === 'flanking') {
      if (cameFromAbove || belowRoof <= 2.0) {
        const wasGliding = (state.mode as string) === 'ROOFTOP_GLIDE';
        state.pos.y = b.maxY + PLAYER_RADIUS;
        state.vel.y = Math.max(0, state.vel.y);
        state.mode = 'ROOFTOP_GLIDE';
        state.activeAnchor = null;
        state.isSnapSwing = false;
        state.snapTimer = 0;
        if (!wasGliding) {
          events.rooftopLanded = true;
        }
        continue;
      }

      const nearCorridorEdge = Math.abs(state.pos.x) >= CORRIDOR_HALF_WIDTH - 1.5;
      const sideGraze = prevPos.z - PLAYER_RADIUS < b.maxZ || nearCorridorEdge;

      if (sideGraze || state.invulnTimer > 0) {
        const centerX = (b.minX + b.maxX) * 0.5;
        if (centerX < 0) {
          state.pos.x = b.maxX + PLAYER_RADIUS;
          state.vel.x = Math.max(4, Math.abs(state.vel.x) * 0.45);
        } else {
          state.pos.x = b.minX - PLAYER_RADIUS;
          state.vel.x = -Math.max(4, Math.abs(state.vel.x) * 0.45);
        }
        state.vel.z = Math.min(-MIN_FORWARD_SPEED, state.vel.z * 0.94);
        events.wallDeflected = true;
        continue;
      }

      state.mode = 'CRASHED';
      state.crashReason = 'building-impact';
      state.activeAnchor = null;
      state.isSnapSwing = false;
      events.crashed = true;
      return;
    }

    // Island or bridge structures
    const cameFromSide =
      prevPos.z - PLAYER_RADIUS < b.maxZ - 0.2 &&
      (prevPos.x + PLAYER_RADIUS <= b.minX + 0.4 || prevPos.x - PLAYER_RADIUS >= b.maxX - 0.4);

    if (cameFromSide && belowRoof > MANTLE_TOLERANCE) {
      const centerX = (b.minX + b.maxX) * 0.5;
      if (state.pos.x < centerX) {
        state.pos.x = b.minX - PLAYER_RADIUS;
        state.vel.x = -Math.max(4, Math.abs(state.vel.x) * 0.45);
      } else {
        state.pos.x = b.maxX + PLAYER_RADIUS;
        state.vel.x = Math.max(4, Math.abs(state.vel.x) * 0.45);
      }
      state.vel.z = Math.min(-MIN_FORWARD_SPEED, state.vel.z * 0.94);
      events.wallDeflected = true;
      continue;
    }

    if (cameFromAbove || belowRoof <= MANTLE_TOLERANCE) {
      state.pos.y = b.maxY + PLAYER_RADIUS;
      state.vel.y = Math.max(0, state.vel.y);
      state.mode = 'ROOFTOP_GLIDE';
      state.activeAnchor = null;
      state.isSnapSwing = false;
      state.snapTimer = 0;
      events.rooftopLanded = true;
      continue;
    }

    if (state.invulnTimer > 0) {
      const centerX = (b.minX + b.maxX) * 0.5;
      if (state.pos.x < centerX) {
        state.pos.x = b.minX - PLAYER_RADIUS;
        state.vel.x = -Math.max(5, Math.abs(state.vel.x) * 0.5);
      } else {
        state.pos.x = b.maxX + PLAYER_RADIUS;
        state.vel.x = Math.max(5, Math.abs(state.vel.x) * 0.5);
      }
      events.wallDeflected = true;
      continue;
    }

    state.mode = 'CRASHED';
    state.crashReason = 'building-impact';
    state.activeAnchor = null;
    state.isSnapSwing = false;
    events.crashed = true;
    return;
  }
}

export function stepPhysics(
  state: PlayerState,
  input: InputFrame,
  anchors: AnchorPoint[],
  buildings: BuildingBox[],
  hazards: HazardBox[],
  rawDt: number,
): PhysicsStepEvents {
  const events = createEmptyEvents();
  if (state.mode === 'CRASHED') {
    return events;
  }

  const dt = Math.min(Math.max(rawDt, 0), MAX_DT);

  state.zipCooldown = Math.max(0, state.zipCooldown - dt);
  state.invulnTimer = Math.max(0, state.invulnTimer - dt);
  state.attachBufferTimer = Math.max(0, state.attachBufferTimer - dt);
  state.steerInput = clamp(input.steerX, -1, 1);

  const prevPos: Vec3 = { x: state.pos.x, y: state.pos.y, z: state.pos.z };

  // 1. Air Zip (highest priority; cancels any active swing/snap-swing)
  if (input.airZipRequested && state.zipCooldown <= 0) {
    state.activeAnchor = null;
    state.isSnapSwing = false;
    state.snapTimer = 0;
    state.attachBufferTimer = 0;
    state.mode = 'ZIPPING';
    state.zipTimer = AIR_ZIP_DURATION;
    state.zipCooldown = AIR_ZIP_COOLDOWN;
    state.vel.z = Math.max(-MAX_FORWARD_SPEED, Math.min(state.vel.z - 12, -32));
    state.vel.y = Math.max(state.vel.y + 8, 12);
    events.zipped = true;
  } else if (input.snapSwingRequested) {
    // 2. Tap Snap-Swing burst
    if (state.mode === 'SWINGING' && state.activeAnchor) {
      state.isSnapSwing = true;
      state.snapTimer = SNAP_SWING_DURATION;
      state.vel.z = Math.max(-MAX_FORWARD_SPEED, state.vel.z - 3.5);
      state.vel.y = Math.max(state.vel.y + 3.5, 5);
    } else {
      const candidate = selectBestAnchor(state.pos, state.vel, state.steerInput, anchors);
      if (candidate) {
        attachToAnchor(state, candidate, true);
        events.attached = true;
      } else {
        state.attachBufferTimer = ATTACH_BUFFER_DURATION;
      }
    }
  } else {
    // 3. Hold Attach / Release state transitions
    if (input.attachJustPressed) {
      state.attachBufferTimer = ATTACH_BUFFER_DURATION;
    }

    if (state.mode === 'SWINGING') {
      if (!state.isSnapSwing && (input.attachJustReleased || !input.holdAttach)) {
        releaseSwing(state, events);
      }
    } else {
      const activeSwipeSteering = Math.abs(state.steerInput) > 0.25 && !input.attachJustPressed;
      if (activeSwipeSteering && state.mode === 'AIRBORNE') {
        state.attachBufferTimer = 0;
      }

      const wantsAttach =
        input.attachJustPressed ||
        (state.attachBufferTimer > 0 && !activeSwipeSteering) ||
        (input.holdAttach && !activeSwipeSteering && state.mode !== 'ZIPPING');

      if (wantsAttach) {
        const candidate = selectBestAnchor(state.pos, state.vel, state.steerInput, anchors);
        if (candidate) {
          attachToAnchor(state, candidate, false);
          events.attached = true;
        }
      }
    }
  }

  // 4. Integrate motion based on current mode
  if (state.mode === 'SWINGING' && state.activeAnchor) {
    const anchor = state.activeAnchor;
    state.vel.y -= GRAVITY * dt;

    const rz = state.pos.z - anchor.z;
    const ry = state.pos.y - anchor.y;
    const rZY = Math.hypot(rz, ry);

    if (rZY > 0.001) {
      const tZ = ry / rZY;
      const tY = -rz / rZY;
      if (tZ < 0) {
        const currentForward = -state.vel.z;
        const pumpScale = Math.max(0.25, 1 - currentForward / 56);
        const pumpAccel = (state.isSnapSwing ? 24 : 18) * pumpScale;
        state.vel.z += tZ * pumpAccel * dt;
        state.vel.y += tY * pumpAccel * dt;
      }
    }

    const anchorPullX = clamp((anchor.x - state.pos.x) * 0.85, -7, 7);
    const steerAccelX = state.steerInput * 36;
    state.vel.x += (anchorPullX + steerAccelX) * dt;
    state.vel.x *= Math.max(0, 1 - 2.2 * dt);
    state.vel.x = clamp(state.vel.x, -MAX_LATERAL_SPEED, MAX_LATERAL_SPEED);

    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;

    if (state.pos.y < 12 && state.ropeLength > MIN_ROPE_LENGTH) {
      state.ropeLength = Math.max(MIN_ROPE_LENGTH, state.ropeLength - 6 * dt);
    }

    const nz = state.pos.z - anchor.z;
    const ny = state.pos.y - anchor.y;
    const newRZY = Math.hypot(nz, ny);
    if (newRZY > state.ropeLength && newRZY > 0.0001) {
      const uZ = nz / newRZY;
      const uY = ny / newRZY;
      state.pos.z = anchor.z + uZ * state.ropeLength;
      state.pos.y = anchor.y + uY * state.ropeLength;
      const radialVel = state.vel.z * uZ + state.vel.y * uY;
      if (radialVel > 0) {
        state.vel.z -= radialVel * uZ;
        state.vel.y -= radialVel * uY;
      }
    }

    state.vel.z = clamp(state.vel.z, -MAX_FORWARD_SPEED, -MIN_FORWARD_SPEED);

    if (state.isSnapSwing) {
      state.snapTimer -= dt;
      if (state.snapTimer <= 0) {
        releaseSwing(state, events);
      }
    } else if (nz < -4 && ny > -1 && state.vel.z < 0) {
      releaseSwing(state, events);
    }
  } else if (state.mode === 'ZIPPING') {
    state.zipTimer -= dt;
    state.vel.y -= GRAVITY * 0.35 * dt;
    state.vel.x += state.steerInput * 38 * dt;
    state.vel.x *= Math.max(0, 1 - (Math.abs(state.steerInput) < 0.05 ? 4.5 : 2.0) * dt);
    state.vel.x = clamp(state.vel.x, -MAX_LATERAL_SPEED, MAX_LATERAL_SPEED);
    state.vel.z = clamp(state.vel.z, -MAX_FORWARD_SPEED, -MIN_FORWARD_SPEED);

    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;

    if (state.zipTimer <= 0) {
      state.mode = 'AIRBORNE';
    }
  } else if (state.mode === 'ROOFTOP_GLIDE') {
    state.vel.x += state.steerInput * 38 * dt;
    state.vel.x *= Math.max(0, 1 - (Math.abs(state.steerInput) < 0.05 ? 5.0 : 2.5) * dt);
    state.vel.x = clamp(state.vel.x, -MAX_LATERAL_SPEED, MAX_LATERAL_SPEED);
    state.vel.z = clamp(state.vel.z, -MAX_FORWARD_SPEED, -MIN_FORWARD_SPEED);

    state.pos.x += state.vel.x * dt;
    state.pos.z += state.vel.z * dt;

    const roof = findSupportingRoof(state.pos, buildings);
    if (roof) {
      state.pos.y = roof.maxY + PLAYER_RADIUS;
      state.vel.y = Math.max(0, state.vel.y);
    } else {
      state.mode = 'AIRBORNE';
      state.vel.y -= GRAVITY * dt;
      state.pos.y += state.vel.y * dt;
    }
  } else if (state.mode === 'REVIVING') {
    state.vel.y -= GRAVITY * 0.25 * dt;
    state.vel.x += state.steerInput * 38 * dt;
    state.vel.x *= Math.max(0, 1 - (Math.abs(state.steerInput) < 0.05 ? 5.0 : 2.5) * dt);
    state.vel.x = clamp(state.vel.x, -MAX_LATERAL_SPEED, MAX_LATERAL_SPEED);
    state.vel.z = clamp(state.vel.z, -MAX_FORWARD_SPEED, -MIN_FORWARD_SPEED);

    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;

    if (state.invulnTimer <= 1.5) {
      state.mode = 'AIRBORNE';
    }
  } else {
    // AIRBORNE
    state.vel.y -= GRAVITY * dt;
    state.vel.x += state.steerInput * 40 * dt;
    state.vel.x *= Math.max(0, 1 - (Math.abs(state.steerInput) < 0.05 ? 5.0 : 2.5) * dt);
    state.vel.x = clamp(state.vel.x, -MAX_LATERAL_SPEED, MAX_LATERAL_SPEED);
    state.vel.z = clamp(state.vel.z, -MAX_FORWARD_SPEED, -MIN_FORWARD_SPEED);

    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;
  }

  // 5. Forgiving building collisions (before corridor hard clamp so flanking walls deflect)
  handleBuildingCollisions(state, prevPos, buildings, events);

  // Keep player inside corridor bounds if no wall collision bounced them
  const maxCorridorX = CORRIDOR_HALF_WIDTH - PLAYER_RADIUS;
  if (state.pos.x < -maxCorridorX) {
    state.pos.x = -maxCorridorX;
    if (state.vel.x < 0) state.vel.x = 0;
  } else if (state.pos.x > maxCorridorX) {
    state.pos.x = maxCorridorX;
    if (state.vel.x > 0) state.vel.x = 0;
  }

  // 6. Hazard collisions
  if (!events.crashed) {
    for (const h of hazards) {
      const overlapsHazard =
        state.pos.x + PLAYER_RADIUS > h.minX &&
        state.pos.x - PLAYER_RADIUS < h.maxX &&
        state.pos.y + PLAYER_RADIUS > h.minY &&
        state.pos.y - PLAYER_RADIUS < h.maxY &&
        state.pos.z + PLAYER_RADIUS > h.minZ &&
        state.pos.z - PLAYER_RADIUS < h.maxZ;

      if (overlapsHazard && state.invulnTimer <= 0) {
        state.mode = 'CRASHED';
        state.crashReason = `hazard-${h.kind}`;
        state.activeAnchor = null;
        state.isSnapSwing = false;
        state.snapTimer = 0;
        events.crashed = true;
        break;
      }
    }
  }

  // 7. Street floor check
  if (!events.crashed && state.pos.y < STREET_CRASH_Y) {
    if (state.invulnTimer > 0) {
      state.pos.y = STREET_CRASH_Y + 0.5;
      state.vel.y = Math.max(state.vel.y, 12);
    } else {
      state.pos.y = STREET_CRASH_Y;
      state.mode = 'CRASHED';
      state.crashReason = 'fell-to-street';
      state.activeAnchor = null;
      state.isSnapSwing = false;
      state.snapTimer = 0;
      events.crashed = true;
    }
  }

  // 8. Distance & target anchor reticle
  state.distanceMeters = Math.max(state.distanceMeters, Math.max(0, -state.pos.z));
  events.targetAnchor = events.crashed
    ? null
    : (state.activeAnchor ?? selectBestAnchor(state.pos, state.vel, state.steerInput, anchors));

  return events;
}

export function triggerRevive(state: PlayerState, safePos: Vec3): PlayerState {
  return {
    mode: 'REVIVING',
    pos: {
      x: clamp(safePos.x, -(CORRIDOR_HALF_WIDTH - 2), CORRIDOR_HALF_WIDTH - 2),
      y: Math.max(safePos.y, REVIVE_MIN_Y),
      z: safePos.z,
    },
    vel: { x: 0, y: 2, z: -24 },
    distanceMeters: state.distanceMeters,
    swingCombo: 0,
    activeAnchor: null,
    ropeLength: 0,
    isSnapSwing: false,
    snapTimer: 0,
    zipCooldown: 0,
    zipTimer: 0,
    invulnTimer: REVIVE_INVULN_DURATION,
    attachBufferTimer: 0,
    steerInput: 0,
    crashReason: null,
  };
}
