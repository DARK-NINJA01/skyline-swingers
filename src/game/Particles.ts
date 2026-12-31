import * as THREE from 'three';
import { ObjectPool } from './ObjectPool';
import type { RenderQuality } from './ProceduralTextures';
import type { Vec3 } from './types';

interface ParticleSlot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  life: number;
  maxLife: number;
  baseScale: number;
  r: number;
  g: number;
  b: number;
  spin: number;
}

const MAX_PARTICLES = 240;
const PERF_ACTIVE_CAP = 110;

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

export class ParticleSystem {
  public readonly root: THREE.Group;

  private readonly geometry: THREE.OctahedronGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly instancedMesh: THREE.InstancedMesh;

  private readonly pool: ObjectPool<ParticleSlot>;
  private readonly active: ParticleSlot[] = [];

  private quality: RenderQuality = 'high';
  private seedCounter = 0;

  // Scratch math objects (zero runtime allocation)
  private readonly dummyMatrix = new THREE.Matrix4();
  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyEuler = new THREE.Euler();
  private readonly dummyScale = new THREE.Vector3();
  private readonly dummyColor = new THREE.Color();

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'particle-system-root';

    this.geometry = new THREE.OctahedronGeometry(0.18, 0);
    this.material = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.92,
    });

    this.instancedMesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_PARTICLES);
    this.instancedMesh.name = 'pooled-particles-instanced';
    this.instancedMesh.frustumCulled = false;
    this.instancedMesh.count = 0;

    // Pre-allocate instanceColor and instanceMatrix buffers upfront
    this.dummyColor.set('#ffffff');
    this.dummyMatrix.identity();
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      this.instancedMesh.setMatrixAt(i, this.dummyMatrix);
      this.instancedMesh.setColorAt(i, this.dummyColor);
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;
    if (this.instancedMesh.instanceColor) {
      this.instancedMesh.instanceColor.needsUpdate = true;
    }

    this.root.add(this.instancedMesh);

    this.pool = new ObjectPool<ParticleSlot>(
      () => ({
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 10,
        life: 0,
        maxLife: 0.4,
        baseScale: 1,
        r: 1,
        g: 1,
        b: 1,
        spin: 0,
      }),
      (slot) => {
        slot.life = 0;
        slot.vx = 0;
        slot.vy = 0;
        slot.vz = 0;
      },
      MAX_PARTICLES,
    );
  }

  setQuality(quality: RenderQuality): void {
    this.quality = quality;
  }

  private nextRand(): number {
    this.seedCounter = (Math.imul(this.seedCounter + 1, 1664525) + 1013904223) >>> 0;
    return (this.seedCounter >>> 8) / 16777216;
  }

  private emitRadial(
    pos: Vec3,
    highCount: number,
    speedMin: number,
    speedMax: number,
    lifeMin: number,
    lifeMax: number,
    baseScale: number,
    gravity: number,
    colorHexA: string,
    colorHexB: string,
    upBias: number,
  ): void {
    const cap = this.quality === 'high' ? MAX_PARTICLES : PERF_ACTIVE_CAP;
    const count = this.quality === 'high' ? highCount : Math.max(3, Math.ceil(highCount * 0.5));

    const px = finiteOr(pos.x, 0);
    const py = finiteOr(pos.y, 20);
    const pz = finiteOr(pos.z, 0);

    for (let i = 0; i < count; i += 1) {
      if (this.active.length >= cap) {
        break;
      }
      const slot = this.pool.acquire();
      const theta = (i / count) * Math.PI * 2 + this.nextRand() * 0.6;
      const phi = (this.nextRand() - 0.5) * Math.PI;
      const spd = speedMin + this.nextRand() * (speedMax - speedMin);

      slot.x = px;
      slot.y = py;
      slot.z = pz;
      slot.vx = Math.cos(theta) * Math.cos(phi) * spd;
      slot.vy = Math.sin(phi) * spd + upBias;
      slot.vz = Math.sin(theta) * Math.cos(phi) * spd;
      slot.gravity = gravity;
      slot.maxLife = lifeMin + this.nextRand() * (lifeMax - lifeMin);
      slot.life = slot.maxLife;
      slot.baseScale = baseScale * (0.75 + this.nextRand() * 0.5);
      slot.spin = (this.nextRand() - 0.5) * 12;

      this.dummyColor.set(i % 2 === 0 ? colorHexA : colorHexB);
      slot.r = this.dummyColor.r;
      slot.g = this.dummyColor.g;
      slot.b = this.dummyColor.b;

      this.active.push(slot);
    }
  }

  emitCoinBurst(pos: Vec3): void {
    this.emitRadial(pos, 12, 4, 10, 0.28, 0.45, 0.9, 12, '#facc15', '#fef08a', 3.5);
  }

  emitDiamondBurst(pos: Vec3): void {
    this.emitRadial(pos, 20, 6, 15, 0.38, 0.65, 1.25, 8, '#00f5ff', '#e879f9', 4.5);
  }

  emitZipBurst(pos: Vec3): void {
    this.emitRadial(pos, 18, 7, 16, 0.24, 0.42, 1.05, 4, '#38bdf8', '#f8fafc', 1.2);
  }

  emitReviveBurst(pos: Vec3): void {
    this.emitRadial(pos, 26, 7, 17, 0.45, 0.75, 1.35, 3, '#4ade80', '#38bdf8', 5.0);
  }

  emitLandingDust(pos: Vec3): void {
    this.emitRadial(pos, 10, 3, 8, 0.25, 0.42, 1.1, 14, '#cbd5e1', '#94a3b8', 2.2);
  }

  update(dt: number): void {
    const safeDt = Math.max(0, Math.min(0.1, finiteOr(dt, 0)));

    for (let i = this.active.length - 1; i >= 0; i -= 1) {
      const p = this.active[i];
      p.life -= safeDt;
      if (p.life <= 0) {
        this.pool.release(p);
        const lastIdx = this.active.length - 1;
        if (i !== lastIdx) {
          this.active[i] = this.active[lastIdx];
        }
        this.active.pop();
        continue;
      }

      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
      p.z += p.vz * safeDt;
      p.vy -= p.gravity * safeDt;
    }

    const activeLen = this.active.length;
    for (let i = 0; i < activeLen; i += 1) {
      const p = this.active[i];
      const ratio = Math.max(0, Math.min(1, p.life / p.maxLife));
      const scale = p.baseScale * ratio;

      this.dummyPos.set(p.x, p.y, p.z);
      this.dummyEuler.set(p.life * p.spin, p.life * p.spin * 0.8, 0);
      this.dummyQuat.setFromEuler(this.dummyEuler);
      this.dummyScale.set(scale, scale, scale);
      this.dummyMatrix.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
      this.instancedMesh.setMatrixAt(i, this.dummyMatrix);

      this.dummyColor.setRGB(p.r, p.g, p.b);
      this.instancedMesh.setColorAt(i, this.dummyColor);
    }

    this.instancedMesh.count = activeLen;
    if (activeLen > 0) {
      this.instancedMesh.instanceMatrix.needsUpdate = true;
      if (this.instancedMesh.instanceColor) {
        this.instancedMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    this.active.length = 0;
    this.pool.releaseAll();
    this.instancedMesh.count = 0;
    this.instancedMesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
