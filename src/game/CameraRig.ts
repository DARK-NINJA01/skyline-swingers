import * as THREE from 'three';
import type { Vec3 } from './types';

const BASE_FOV = 64;
const MAX_FOV = 82;
const BASE_BACK_OFFSET = 9.5;
const BASE_HEIGHT_OFFSET = 3.2;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

export class CameraRig {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly currentPos = new THREE.Vector3(0, 29, 9.5);
  private readonly currentTarget = new THREE.Vector3(0, 26, -12);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredTarget = new THREE.Vector3();

  private currentFov = BASE_FOV;
  private currentRoll = 0;
  private shakeTrauma = 0;
  private shakeClock = 0;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    this.camera.fov = BASE_FOV;
    this.camera.updateProjectionMatrix();
  }

  reset(playerPos: Vec3): void {
    const px = finiteOr(playerPos.x, 0);
    const py = finiteOr(playerPos.y, 26);
    const pz = finiteOr(playerPos.z, 0);

    this.currentPos.set(px, py + BASE_HEIGHT_OFFSET, pz + BASE_BACK_OFFSET);
    this.currentTarget.set(px, py + 0.5, pz - 14);
    this.currentFov = BASE_FOV;
    this.currentRoll = 0;
    this.shakeTrauma = 0;
    this.shakeClock = 0;

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentTarget);
    this.camera.fov = BASE_FOV;
    this.camera.updateProjectionMatrix();
  }

  triggerShake(amount: number): void {
    const safeAmount = finiteOr(amount, 0);
    if (safeAmount <= 0) {
      return;
    }
    this.shakeTrauma = clamp(this.shakeTrauma + safeAmount, 0, 1.5);
  }

  update(
    playerPos: Vec3,
    vel: Vec3,
    steerX: number,
    isSwinging: boolean,
    isCrashed: boolean,
    dt: number,
  ): void {
    const px = finiteOr(playerPos.x, 0);
    const py = finiteOr(playerPos.y, 26);
    const pz = finiteOr(playerPos.z, 0);

    const vx = finiteOr(vel.x, 0);
    const vy = finiteOr(vel.y, 0);
    const vz = finiteOr(vel.z, -20);
    const steer = clamp(finiteOr(steerX, 0), -1, 1);
    const safeDt = clamp(finiteOr(dt, 0), 0, 0.1);

    const forwardSpeed = Math.max(0, -vz);
    const totalSpeed = Math.hypot(vx, vy, vz);
    const speedRatio = clamp((forwardSpeed - 18) / 44, 0, 1);

    // Dynamic FOV from 64 to 82 degrees
    const swingBonus = isSwinging ? 2.5 : 0;
    const crashPullbackFov = isCrashed ? -4 : 0;
    const targetFov = clamp(
      BASE_FOV + speedRatio * (MAX_FOV - BASE_FOV) + swingBonus + crashPullbackFov,
      BASE_FOV,
      MAX_FOV,
    );

    const fovLerp = safeDt > 0 ? 1 - Math.exp(-6 * safeDt) : 0;
    this.currentFov = clamp(lerp(this.currentFov, targetFov, fovLerp), BASE_FOV, MAX_FOV);

    // Camera follow offset: pulls back slightly on crash or high speed
    const backDist = isCrashed
      ? 14.5
      : BASE_BACK_OFFSET + speedRatio * 2.2 + (isSwinging ? 1.1 : 0);
    const heightOffset = isCrashed
      ? 5.8
      : BASE_HEIGHT_OFFSET + clamp(-vy * 0.04, -1.0, 1.4);
    const lateralLag = clamp(vx * 0.08 + steer * 1.1, -3.2, 3.2);

    this.desiredPos.set(px - lateralLag * 0.4, py + heightOffset, pz + backDist);
    this.desiredTarget.set(
      px + vx * 0.12 + steer * 1.6,
      py + 0.6 + clamp(vy * 0.06, -2.5, 3.0),
      pz - (14 + speedRatio * 6),
    );

    const posFollowRate = isCrashed ? 4.5 : 11.5;
    const targetFollowRate = isCrashed ? 5.5 : 14.5;
    const posT = safeDt > 0 ? 1 - Math.exp(-posFollowRate * safeDt) : 0;
    const targetT = safeDt > 0 ? 1 - Math.exp(-targetFollowRate * safeDt) : 0;

    this.currentPos.lerp(this.desiredPos, posT);
    this.currentTarget.lerp(this.desiredTarget, targetT);

    // Camera shake
    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTrauma > 0.001 && safeDt > 0) {
      this.shakeClock += safeDt * 42;
      const mag = this.shakeTrauma * this.shakeTrauma * 0.55;
      shakeX = Math.sin(this.shakeClock * 1.7) * mag;
      shakeY = Math.cos(this.shakeClock * 2.3) * mag;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - safeDt * 2.6);
    }

    this.camera.position.set(
      this.currentPos.x + shakeX,
      this.currentPos.y + shakeY,
      this.currentPos.z,
    );
    this.camera.lookAt(this.currentTarget);

    // Lateral banking roll
    const targetRoll = isCrashed ? 0.12 : clamp(-steer * 0.075 - vx * 0.003, -0.14, 0.14);
    const rollT = safeDt > 0 ? 1 - Math.exp(-8 * safeDt) : 0;
    this.currentRoll = lerp(this.currentRoll, targetRoll, rollT);
    this.camera.rotateZ(this.currentRoll);

    if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
      this.camera.fov = clamp(this.currentFov, BASE_FOV, MAX_FOV);
      this.camera.updateProjectionMatrix();
    }

    // Touch totalSpeed so no unused var while preserving finite invariants
    if (!Number.isFinite(totalSpeed)) {
      this.reset(playerPos);
    }
  }
}
