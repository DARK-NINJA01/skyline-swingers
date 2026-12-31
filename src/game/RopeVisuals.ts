import * as THREE from 'three';
import { ROPES, getRopeById, type RopeDef } from '../data/catalog';
import { ObjectPool } from './ObjectPool';
import type { Vec3 } from './types';

interface RopeParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseScale: number;
}

const MAX_ROPE_PARTICLES = 48;
const UP_AXIS = new THREE.Vector3(0, 1, 0);

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

export class RopeVisuals {
  public readonly root: THREE.Group;

  private readonly coreGeo: THREE.CylinderGeometry;
  private readonly glowGeo: THREE.CylinderGeometry;
  private readonly ringGeo: THREE.TorusGeometry;
  private readonly flashGeo: THREE.SphereGeometry;
  private readonly particleGeo: THREE.OctahedronGeometry;

  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly flashMat: THREE.MeshBasicMaterial;

  private readonly coreMesh: THREE.Mesh;
  private readonly glowMesh: THREE.Mesh;
  private readonly pulseRingMesh: THREE.Mesh;
  private readonly flashMesh: THREE.Mesh;

  private readonly particlePool: ObjectPool<RopeParticle>;
  private readonly activeParticles: RopeParticle[] = [];
  private readonly allParticles: RopeParticle[] = [];

  private currentSkin: RopeDef = ROPES[0];
  private flashTimer = 0;
  private readonly flashDuration = 0.24;
  private trailAccumulator = 0;
  private burstIndex = 0;

  // Scratch math objects (zero runtime allocation)
  private readonly handVec = new THREE.Vector3();
  private readonly anchorVec = new THREE.Vector3();
  private readonly dirVec = new THREE.Vector3();
  private readonly midVec = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly tmpColor = new THREE.Color();

  constructor(initialRopeId = ROPES[0].id) {
    this.root = new THREE.Group();
    this.root.name = 'rope-visuals-root';

    this.coreGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 8, 1);
    this.glowGeo = new THREE.CylinderGeometry(0.13, 0.13, 1, 8, 1);
    this.ringGeo = new THREE.TorusGeometry(0.18, 0.035, 6, 12);
    this.flashGeo = new THREE.SphereGeometry(0.45, 10, 10);
    this.particleGeo = new THREE.OctahedronGeometry(0.14, 0);

    this.coreMat = new THREE.MeshBasicMaterial({ color: this.currentSkin.color });
    this.glowMat = new THREE.MeshBasicMaterial({
      color: this.currentSkin.glowColor,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    this.ringMat = new THREE.MeshBasicMaterial({
      color: this.currentSkin.glowColor,
      transparent: true,
      opacity: 0.75,
    });
    this.flashMat = new THREE.MeshBasicMaterial({
      color: this.currentSkin.glowColor,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });

    this.coreMesh = new THREE.Mesh(this.coreGeo, this.coreMat);
    this.coreMesh.name = 'rope-core';
    this.coreMesh.visible = false;
    this.root.add(this.coreMesh);

    this.glowMesh = new THREE.Mesh(this.glowGeo, this.glowMat);
    this.glowMesh.name = 'rope-glow';
    this.glowMesh.visible = false;
    this.root.add(this.glowMesh);

    this.pulseRingMesh = new THREE.Mesh(this.ringGeo, this.ringMat);
    this.pulseRingMesh.name = 'rope-pulse-ring';
    this.pulseRingMesh.visible = false;
    this.root.add(this.pulseRingMesh);

    this.flashMesh = new THREE.Mesh(this.flashGeo, this.flashMat);
    this.flashMesh.name = 'rope-attach-flash';
    this.flashMesh.visible = false;
    this.root.add(this.flashMesh);

    this.particlePool = new ObjectPool<RopeParticle>(
      () => {
        const mat = new THREE.MeshBasicMaterial({
          color: '#ffffff',
          transparent: true,
          opacity: 1,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(this.particleGeo, mat);
        mesh.visible = false;
        this.root.add(mesh);
        const item: RopeParticle = {
          mesh,
          mat,
          vx: 0,
          vy: 0,
          vz: 0,
          life: 0,
          maxLife: 0.35,
          baseScale: 1,
        };
        this.allParticles.push(item);
        return item;
      },
      (item) => {
        item.mesh.visible = false;
        item.life = 0;
        item.vx = 0;
        item.vy = 0;
        item.vz = 0;
      },
      MAX_ROPE_PARTICLES,
    );

    this.setRopeSkin(initialRopeId);
  }

  setRopeSkin(ropeId: string): void {
    const skin = getRopeById(ropeId) ?? ROPES[0];
    this.currentSkin = skin;

    this.coreMat.color.set(skin.color);
    this.glowMat.color.set(skin.glowColor);
    this.ringMat.color.set(skin.glowColor);
    this.flashMat.color.set(skin.glowColor);

    const thicknessScale =
      skin.id === 'classic-white'
        ? 0.85
        : skin.id === 'shadow-black'
          ? 1.05
          : skin.rainbow
            ? 1.25
            : 1.1;

    this.coreMesh.scale.x = thicknessScale;
    this.coreMesh.scale.z = thicknessScale;
    this.glowMesh.scale.x = thicknessScale * 1.15;
    this.glowMesh.scale.z = thicknessScale * 1.15;
    this.glowMat.opacity = skin.id === 'classic-white' ? 0.24 : 0.44;
  }

  emitAttach(pos: Vec3): void {
    const x = finiteOr(pos.x, 0);
    const y = finiteOr(pos.y, 35);
    const z = finiteOr(pos.z, 0);

    this.flashMesh.position.set(x, y, z);
    this.flashMesh.scale.set(0.5, 0.5, 0.5);
    this.flashMesh.visible = true;
    this.flashTimer = this.flashDuration;
    this.flashMat.opacity = 0.9;

    this.spawnBurst(x, y, z, 6, 7.5, 0.28, 0.9);
  }

  emitRelease(pos: Vec3): void {
    const x = finiteOr(pos.x, 0);
    const y = finiteOr(pos.y, 25);
    const z = finiteOr(pos.z, 0);
    this.spawnBurst(x, y, z, 10, 11, 0.36, 1.15);
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    speed: number,
    maxLife: number,
    baseScale: number,
  ): void {
    for (let i = 0; i < count; i += 1) {
      if (this.activeParticles.length >= MAX_ROPE_PARTICLES) {
        break;
      }
      const p = this.particlePool.acquire();
      this.burstIndex = (this.burstIndex + 1) % 360;
      const angle = (i / count) * Math.PI * 2 + this.burstIndex * 0.17;
      const elev = ((i % 3) - 1) * 0.55;

      p.mesh.position.set(x, y, z);
      p.mesh.scale.set(baseScale, baseScale, baseScale);
      p.mesh.visible = true;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed * 0.65 + elev * speed * 0.4;
      p.vz = Math.sin(angle * 1.3) * speed * 0.6;
      p.life = maxLife;
      p.maxLife = maxLife;
      p.baseScale = baseScale;

      if (this.currentSkin.rainbow) {
        this.tmpColor.setHSL(((i / count) + this.burstIndex * 0.01) % 1, 0.95, 0.6);
        p.mat.color.copy(this.tmpColor);
      } else {
        p.mat.color.set(this.currentSkin.particleColor);
      }
      p.mat.opacity = 1;
      this.activeParticles.push(p);
    }
  }

  update(
    attached: boolean,
    handPos: Vec3,
    anchorPos: Vec3,
    time: number,
    dt: number,
  ): void {
    const safeTime = finiteOr(time, 0);
    const safeDt = Math.max(0, Math.min(0.1, finiteOr(dt, 0)));

    if (this.currentSkin.rainbow) {
      const hue = (safeTime * 1.6) % 1;
      this.tmpColor.setHSL(hue, 0.95, 0.58);
      this.coreMat.color.copy(this.tmpColor);
      this.tmpColor.setHSL((hue + 0.35) % 1, 0.95, 0.62);
      this.glowMat.color.copy(this.tmpColor);
      this.ringMat.color.copy(this.tmpColor);
    }

    if (attached) {
      this.handVec.set(
        finiteOr(handPos.x, 0),
        finiteOr(handPos.y, 20),
        finiteOr(handPos.z, 0),
      );
      this.anchorVec.set(
        finiteOr(anchorPos.x, 0),
        finiteOr(anchorPos.y, 35),
        finiteOr(anchorPos.z, -10),
      );

      this.dirVec.subVectors(this.anchorVec, this.handVec);
      const length = this.dirVec.length();

      if (length > 0.001) {
        this.dirVec.divideScalar(length);
        this.quat.setFromUnitVectors(UP_AXIS, this.dirVec);
        this.midVec.addVectors(this.handVec, this.anchorVec).multiplyScalar(0.5);

        this.coreMesh.visible = true;
        this.coreMesh.position.copy(this.midVec);
        this.coreMesh.quaternion.copy(this.quat);
        this.coreMesh.scale.y = length;

        this.glowMesh.visible = true;
        this.glowMesh.position.copy(this.midVec);
        this.glowMesh.quaternion.copy(this.quat);
        this.glowMesh.scale.y = length;

        // Pulse ring traveling from hand toward anchor
        const pulseT = (safeTime * 2.4) % 1;
        this.pulseRingMesh.visible = true;
        this.pulseRingMesh.position.lerpVectors(this.handVec, this.anchorVec, pulseT);
        this.pulseRingMesh.quaternion.copy(this.quat);
        this.pulseRingMesh.rotateX(Math.PI * 0.5);
      } else {
        this.coreMesh.visible = true;
        this.coreMesh.position.copy(this.handVec);
        this.coreMesh.quaternion.identity();
        this.coreMesh.scale.y = 0.01;

        this.glowMesh.visible = false;
        this.pulseRingMesh.visible = false;
      }

      // Continuous subtle trail motes while swinging
      this.trailAccumulator += safeDt;
      if (this.trailAccumulator >= 0.035 && this.activeParticles.length < MAX_ROPE_PARTICLES) {
        this.trailAccumulator = 0;
        const p = this.particlePool.acquire();
        p.mesh.position.copy(this.handVec);
        p.mesh.scale.set(0.65, 0.65, 0.65);
        p.mesh.visible = true;
        p.vx = (Math.sin(safeTime * 19) * 1.5);
        p.vy = (Math.cos(safeTime * 23) * 1.5);
        p.vz = 1.2;
        p.life = 0.24;
        p.maxLife = 0.24;
        p.baseScale = 0.65;
        if (this.currentSkin.rainbow) {
          this.tmpColor.setHSL((safeTime * 2.2) % 1, 0.95, 0.6);
          p.mat.color.copy(this.tmpColor);
        } else {
          p.mat.color.set(this.currentSkin.particleColor);
        }
        p.mat.opacity = 0.85;
        this.activeParticles.push(p);
      }
    } else {
      this.coreMesh.visible = false;
      this.glowMesh.visible = false;
      this.pulseRingMesh.visible = false;
      this.trailAccumulator = 0;
    }

    // Update attachment flash
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - safeDt);
      const t = 1 - this.flashTimer / this.flashDuration;
      const scale = 0.5 + t * 2.2;
      this.flashMesh.scale.set(scale, scale, scale);
      this.flashMat.opacity = (1 - t) * 0.85;
      if (this.flashTimer <= 0) {
        this.flashMesh.visible = false;
      }
    }

    // Update pooled trail/burst particles
    for (let i = this.activeParticles.length - 1; i >= 0; i -= 1) {
      const p = this.activeParticles[i];
      p.life -= safeDt;
      if (p.life <= 0) {
        this.particlePool.release(p);
        const lastIdx = this.activeParticles.length - 1;
        if (i !== lastIdx) {
          this.activeParticles[i] = this.activeParticles[lastIdx];
        }
        this.activeParticles.pop();
        continue;
      }

      p.mesh.position.x += p.vx * safeDt;
      p.mesh.position.y += p.vy * safeDt;
      p.mesh.position.z += p.vz * safeDt;
      p.vy -= 9.5 * safeDt;

      const ratio = p.life / p.maxLife;
      const s = p.baseScale * ratio;
      p.mesh.scale.set(s, s, s);
      p.mat.opacity = ratio;
    }
  }

  dispose(): void {
    this.activeParticles.length = 0;
    this.particlePool.releaseAll();

    for (const p of this.allParticles) {
      this.root.remove(p.mesh);
      p.mat.dispose();
    }
    this.allParticles.length = 0;

    this.coreGeo.dispose();
    this.glowGeo.dispose();
    this.ringGeo.dispose();
    this.flashGeo.dispose();
    this.particleGeo.dispose();

    this.coreMat.dispose();
    this.glowMat.dispose();
    this.ringMat.dispose();
    this.flashMat.dispose();
  }
}
