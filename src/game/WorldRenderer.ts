import * as THREE from 'three';
import type { BiomeEnvironment } from './Biomes';
import { ObjectPool } from './ObjectPool';
import type { RenderQuality, TextureCache } from './ProceduralTextures';
import type { AnchorPoint } from './types';
import type { WorldChunkData } from './WorldGenerator';

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

export class WorldRenderer {
  private readonly scene: THREE.Scene;
  private readonly textures: TextureCache;
  private readonly worldGroup: THREE.Group;

  // Dynamic environment objects
  private readonly bgColor: THREE.Color;
  private readonly fog: THREE.FogExp2;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly streetMesh: THREE.Mesh;

  // Target anchor reticle
  private readonly reticleGroup: THREE.Group;
  private readonly reticleOuter: THREE.Mesh;
  private readonly reticleInner: THREE.Mesh;
  private reticlePulse = 0;

  // Shared geometries & cached materials
  private readonly sharedGeometries: THREE.BufferGeometry[] = [];
  private readonly sharedMaterials: THREE.Material[] = [];

  private readonly unitBoxGeo: THREE.BoxGeometry;
  private readonly coinGeo: THREE.CylinderGeometry;
  private readonly diamondGeo: THREE.OctahedronGeometry;
  private readonly anchorGeo: THREE.SphereGeometry;
  private readonly anchorRingGeo: THREE.TorusGeometry;
  private readonly cylinderGeo: THREE.CylinderGeometry;
  private readonly coneGeo: THREE.ConeGeometry;
  private readonly streetGeo: THREE.PlaneGeometry;

  private readonly bridgeMat: THREE.MeshStandardMaterial;
  private readonly coinMat: THREE.MeshStandardMaterial;
  private readonly diamondMat: THREE.MeshStandardMaterial;
  private readonly anchorMat: THREE.MeshStandardMaterial;
  private readonly craneAnchorMat: THREE.MeshStandardMaterial;
  private readonly hazardMat: THREE.MeshStandardMaterial;
  private readonly craneMat: THREE.MeshStandardMaterial;
  private readonly droneMat: THREE.MeshStandardMaterial;
  private readonly droneGlowMat: THREE.MeshBasicMaterial;
  private readonly treeTrunkMat: THREE.MeshStandardMaterial;
  private readonly treeLeafMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly steelMat: THREE.MeshStandardMaterial;
  private readonly helipadMat: THREE.MeshStandardMaterial;
  private readonly neonStripMat: THREE.MeshBasicMaterial;
  private readonly reticleMat: THREE.MeshBasicMaterial;

  // ObjectPools for chunk entities
  private readonly buildingPool: ObjectPool<THREE.Mesh>;
  private readonly billboardPool: ObjectPool<THREE.Mesh>;
  private readonly neonStripPool: ObjectPool<THREE.Mesh>;
  private readonly rooftopHazardPool: ObjectPool<THREE.Mesh>;
  private readonly anchorPool: ObjectPool<THREE.Mesh>;
  private readonly coinPool: ObjectPool<THREE.Mesh>;
  private readonly diamondPool: ObjectPool<THREE.Mesh>;
  private readonly antennaPool: ObjectPool<THREE.Mesh>;

  private readonly treePool: ObjectPool<THREE.Group>;
  private readonly waterTowerPool: ObjectPool<THREE.Group>;
  private readonly helipadPool: ObjectPool<THREE.Group>;
  private readonly bridgeArchPool: ObjectPool<THREE.Group>;
  private readonly cranePool: ObjectPool<THREE.Group>;
  private readonly dronePool: ObjectPool<THREE.Group>;

  constructor(scene: THREE.Scene, textures: TextureCache) {
    this.scene = scene;
    this.textures = textures;

    this.worldGroup = new THREE.Group();
    this.worldGroup.name = 'world-renderer-group';
    this.scene.add(this.worldGroup);

    this.bgColor = new THREE.Color('#2b5876');
    this.scene.background = this.bgColor;

    this.fog = new THREE.FogExp2('#e8b98a', 0.0042);
    this.scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight('#a8d5ff', '#4a3d4f', 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#ffd28e', 1.85);
    this.sunLight.position.set(28, 72, 24);
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Shared geometries
    this.unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.coinGeo = new THREE.CylinderGeometry(0.65, 0.65, 0.18, 12);
    this.diamondGeo = new THREE.OctahedronGeometry(0.85, 0);
    this.anchorGeo = new THREE.SphereGeometry(0.6, 10, 10);
    this.anchorRingGeo = new THREE.TorusGeometry(1.45, 0.12, 8, 20);
    this.cylinderGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
    this.coneGeo = new THREE.ConeGeometry(0.85, 1, 8);
    this.streetGeo = new THREE.PlaneGeometry(34, 460);

    this.sharedGeometries.push(
      this.unitBoxGeo,
      this.coinGeo,
      this.diamondGeo,
      this.anchorGeo,
      this.anchorRingGeo,
      this.cylinderGeo,
      this.coneGeo,
      this.streetGeo,
    );

    // Cached materials
    this.bridgeMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.7,
      metalness: 0.45,
    });
    this.coinMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      emissive: new THREE.Color('#ca8a04'),
      emissiveIntensity: 0.5,
      roughness: 0.25,
      metalness: 0.85,
    });
    this.diamondMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: new THREE.Color('#00f5ff'),
      emissiveIntensity: 0.85,
      roughness: 0.15,
      metalness: 0.5,
    });
    this.anchorMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: new THREE.Color('#38bdf8'),
      emissiveIntensity: 0.7,
      roughness: 0.3,
    });
    this.craneAnchorMat = new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: new THREE.Color('#f59e0b'),
      emissiveIntensity: 0.85,
      roughness: 0.3,
    });
    this.hazardMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: new THREE.Color('#b91c1c'),
      emissiveIntensity: 0.45,
      roughness: 0.45,
    });
    this.craneMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      roughness: 0.45,
      metalness: 0.4,
    });
    this.droneMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.35,
      metalness: 0.7,
    });
    this.droneGlowMat = new THREE.MeshBasicMaterial({
      color: '#f43f5e',
    });
    this.treeTrunkMat = new THREE.MeshStandardMaterial({
      color: '#78350f',
      roughness: 0.9,
    });
    this.treeLeafMat = new THREE.MeshStandardMaterial({
      color: '#15803d',
      roughness: 0.8,
    });
    this.woodMat = new THREE.MeshStandardMaterial({
      color: '#92400e',
      roughness: 0.85,
    });
    this.steelMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      roughness: 0.5,
      metalness: 0.6,
    });
    this.helipadMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.75,
    });
    this.neonStripMat = new THREE.MeshBasicMaterial({
      color: '#00f5ff',
    });
    this.reticleMat = new THREE.MeshBasicMaterial({
      color: '#22d3ee',
      transparent: true,
      opacity: 0.92,
    });

    this.sharedMaterials.push(
      this.bridgeMat,
      this.coinMat,
      this.diamondMat,
      this.anchorMat,
      this.craneAnchorMat,
      this.hazardMat,
      this.craneMat,
      this.droneMat,
      this.droneGlowMat,
      this.treeTrunkMat,
      this.treeLeafMat,
      this.woodMat,
      this.steelMat,
      this.helipadMat,
      this.neonStripMat,
      this.reticleMat,
    );

    // Street floor
    this.streetMesh = new THREE.Mesh(this.streetGeo, this.textures.getRoadMaterial());
    this.streetMesh.name = 'city-street-floor';
    this.streetMesh.rotation.x = -Math.PI * 0.5;
    this.streetMesh.position.set(0, 0, -120);
    this.streetMesh.receiveShadow = true;
    this.worldGroup.add(this.streetMesh);

    // Target anchor reticle
    this.reticleGroup = new THREE.Group();
    this.reticleGroup.name = 'target-anchor-reticle';
    this.reticleGroup.visible = false;

    this.reticleOuter = new THREE.Mesh(this.anchorRingGeo, this.reticleMat);
    this.reticleInner = new THREE.Mesh(this.anchorRingGeo, this.reticleMat);
    this.reticleInner.scale.set(0.65, 0.65, 0.65);
    this.reticleInner.rotation.y = Math.PI * 0.5;
    this.reticleGroup.add(this.reticleOuter, this.reticleInner);
    this.worldGroup.add(this.reticleGroup);

    // Pre-warmed ObjectPools
    this.buildingPool = this.createMeshPool('building', this.unitBoxGeo, this.bridgeMat, 80);
    this.billboardPool = this.createMeshPool('billboard', this.unitBoxGeo, this.textures.getBillboardMaterial(0), 28);
    this.neonStripPool = this.createMeshPool('neon-strip', this.unitBoxGeo, this.neonStripMat, 28);
    this.rooftopHazardPool = this.createMeshPool('rooftop-hazard', this.unitBoxGeo, this.hazardMat, 16);
    this.anchorPool = this.createMeshPool('anchor', this.anchorGeo, this.anchorMat, 36);
    this.coinPool = this.createMeshPool('coin', this.coinGeo, this.coinMat, 64);
    this.diamondPool = this.createMeshPool('diamond', this.diamondGeo, this.diamondMat, 14);
    this.antennaPool = this.createMeshPool('antenna', this.cylinderGeo, this.steelMat, 24);

    this.treePool = this.createGroupPool(() => this.buildTreeGroup(), 20);
    this.waterTowerPool = this.createGroupPool(() => this.buildWaterTowerGroup(), 12);
    this.helipadPool = this.createGroupPool(() => this.buildHelipadGroup(), 8);
    this.bridgeArchPool = this.createGroupPool(() => this.buildBridgeArchGroup(), 8);
    this.cranePool = this.createGroupPool(() => this.buildCraneGroup(), 10);
    this.dronePool = this.createGroupPool(() => this.buildDroneGroup(), 14);
  }

  private createMeshPool(
    prefix: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    initialCapacity: number,
  ): ObjectPool<THREE.Mesh> {
    let counter = 0;
    return new ObjectPool<THREE.Mesh>(
      () => {
        counter += 1;
        const mesh = new THREE.Mesh(geo, mat);
        mesh.name = `${prefix}-${counter}`;
        mesh.visible = false;
        this.worldGroup.add(mesh);
        return mesh;
      },
      (mesh) => {
        mesh.visible = false;
      },
      initialCapacity,
    );
  }

  private createGroupPool(
    builder: () => THREE.Group,
    initialCapacity: number,
  ): ObjectPool<THREE.Group> {
    return new ObjectPool<THREE.Group>(
      () => {
        const g = builder();
        g.visible = false;
        this.worldGroup.add(g);
        return g;
      },
      (g) => {
        g.visible = false;
      },
      initialCapacity,
    );
  }

  private buildTreeGroup(): THREE.Group {
    const group = new THREE.Group();
    const trunk = new THREE.Mesh(this.cylinderGeo, this.treeTrunkMat);
    trunk.scale.set(0.55, 0.4, 0.55);
    trunk.position.set(0, 0.2, 0);

    const canopyLower = new THREE.Mesh(this.coneGeo, this.treeLeafMat);
    canopyLower.scale.set(0.95, 0.45, 0.95);
    canopyLower.position.set(0, 0.55, 0);

    const canopyTop = new THREE.Mesh(this.coneGeo, this.treeLeafMat);
    canopyTop.scale.set(0.7, 0.4, 0.7);
    canopyTop.position.set(0, 0.8, 0);

    group.add(trunk, canopyLower, canopyTop);
    return group;
  }

  private buildWaterTowerGroup(): THREE.Group {
    const group = new THREE.Group();
    const tank = new THREE.Mesh(this.cylinderGeo, this.woodMat);
    tank.scale.set(1, 0.5, 1);
    tank.position.set(0, 0.65, 0);

    const roof = new THREE.Mesh(this.coneGeo, this.steelMat);
    roof.scale.set(0.65, 0.25, 0.65);
    roof.position.set(0, 0.98, 0);

    const legs = new THREE.Mesh(this.unitBoxGeo, this.steelMat);
    legs.scale.set(0.65, 0.45, 0.65);
    legs.position.set(0, 0.22, 0);

    group.add(tank, roof, legs);
    return group;
  }

  private buildHelipadGroup(): THREE.Group {
    const group = new THREE.Group();
    const pad = new THREE.Mesh(this.cylinderGeo, this.helipadMat);
    pad.scale.set(1, 1, 1);
    const barL = new THREE.Mesh(this.unitBoxGeo, this.craneMat);
    barL.scale.set(0.12, 1.2, 0.55);
    barL.position.set(-0.2, 0.1, 0);
    const barR = new THREE.Mesh(this.unitBoxGeo, this.craneMat);
    barR.scale.set(0.12, 1.2, 0.55);
    barR.position.set(0.2, 0.1, 0);
    const barMid = new THREE.Mesh(this.unitBoxGeo, this.craneMat);
    barMid.scale.set(0.45, 1.2, 0.12);
    barMid.position.set(0, 0.1, 0);
    group.add(pad, barL, barR, barMid);
    return group;
  }

  private buildBridgeArchGroup(): THREE.Group {
    const group = new THREE.Group();
    const pillarL = new THREE.Mesh(this.unitBoxGeo, this.steelMat);
    pillarL.scale.set(0.08, 1, 0.45);
    pillarL.position.set(-0.46, 0.5, 0);

    const pillarR = new THREE.Mesh(this.unitBoxGeo, this.steelMat);
    pillarR.scale.set(0.08, 1, 0.45);
    pillarR.position.set(0.46, 0.5, 0);

    const topBeam = new THREE.Mesh(this.unitBoxGeo, this.bridgeMat);
    topBeam.scale.set(1, 0.16, 0.5);
    topBeam.position.set(0, 0.95, 0);

    group.add(pillarL, pillarR, topBeam);
    return group;
  }

  private buildCraneGroup(): THREE.Group {
    const group = new THREE.Group();
    const boom = new THREE.Mesh(this.unitBoxGeo, this.craneMat);
    boom.scale.set(1, 1, 1);

    const beacon = new THREE.Mesh(this.unitBoxGeo, this.hazardMat);
    beacon.scale.set(0.22, 1.25, 1.12);
    group.add(boom, beacon);
    return group;
  }

  private buildDroneGroup(): THREE.Group {
    const group = new THREE.Group();
    const body = new THREE.Mesh(this.unitBoxGeo, this.droneMat);
    body.scale.set(1, 0.65, 1);

    const eye = new THREE.Mesh(this.anchorGeo, this.droneGlowMat);
    eye.scale.set(0.45, 0.45, 0.45);
    eye.position.set(0, 0, 0.45);

    const rotorL = new THREE.Mesh(this.cylinderGeo, this.steelMat);
    rotorL.scale.set(0.55, 0.12, 0.55);
    rotorL.position.set(-0.55, 0.38, 0);

    const rotorR = new THREE.Mesh(this.cylinderGeo, this.steelMat);
    rotorR.scale.set(0.55, 0.12, 0.55);
    rotorR.position.set(0.55, 0.38, 0);

    group.add(body, eye, rotorL, rotorR);
    return group;
  }

  private releaseAllPools(): void {
    this.buildingPool.releaseAll();
    this.billboardPool.releaseAll();
    this.neonStripPool.releaseAll();
    this.rooftopHazardPool.releaseAll();
    this.anchorPool.releaseAll();
    this.coinPool.releaseAll();
    this.diamondPool.releaseAll();
    this.antennaPool.releaseAll();
    this.treePool.releaseAll();
    this.waterTowerPool.releaseAll();
    this.helipadPool.releaseAll();
    this.bridgeArchPool.releaseAll();
    this.cranePool.releaseAll();
    this.dronePool.releaseAll();
  }

  sync(
    chunks: WorldChunkData[],
    env: BiomeEnvironment,
    targetAnchor: AnchorPoint | null,
    time: number,
    dt: number,
    quality: RenderQuality,
  ): void {
    const safeTime = finiteOr(time, 0);
    const safeDt = Math.max(0, Math.min(0.1, finiteOr(dt, 0)));

    // 1. Update dynamic sky, fog, and lighting from BiomeEnvironment
    this.bgColor.set(env.skyBottom);
    this.fog.color.set(env.fogColor);
    this.fog.density = finiteOr(env.fogDensity, 0.0042);

    this.sunLight.color.set(env.sunColor);
    this.sunLight.intensity = finiteOr(env.sunIntensity, 1.5);
    this.sunLight.castShadow = quality === 'high';

    this.hemiLight.color.set(env.hemiSky);
    this.hemiLight.groundColor.set(env.hemiGround);

    this.neonStripMat.color.set(env.buildingAccent);

    // Center street and sun around active chunk corridor
    let minZ = 0;
    let maxZ = -200;
    if (chunks.length > 0) {
      minZ = chunks[chunks.length - 1].endZ;
      maxZ = chunks[0].startZ;
    }
    const midZ = (minZ + maxZ) * 0.5;
    this.streetMesh.position.set(0, 0, midZ);
    this.sunLight.position.set(28, 72, midZ + 24);
    this.sunLight.target.position.set(0, 20, midZ - 20);
    this.sunLight.target.updateMatrixWorld();

    // 2. Release previous frame's pooled visuals (zero allocation)
    this.releaseAllPools();

    // 3. Populate active chunk visuals
    for (const chunk of chunks) {
      const buildingMat = this.textures.getBuildingMaterial(chunk.biomeId, quality);
      const islandMat = this.textures.getIslandMaterial(chunk.biomeId);

      // Buildings (flanking, islands, bridges)
      for (const b of chunk.buildings) {
        const mesh = this.buildingPool.acquire();
        const w = Math.max(0.2, b.maxX - b.minX);
        const h = Math.max(0.2, b.maxY - b.minY);
        const d = Math.max(0.2, b.maxZ - b.minZ);
        mesh.position.set(
          (b.minX + b.maxX) * 0.5,
          (b.minY + b.maxY) * 0.5,
          (b.minZ + b.maxZ) * 0.5,
        );
        mesh.scale.set(w, h, d);
        mesh.rotation.set(0, 0, 0);
        mesh.material =
          b.kind === 'island'
            ? islandMat
            : b.kind === 'bridge'
              ? this.bridgeMat
              : buildingMat;
        mesh.castShadow = quality === 'high';
        mesh.receiveShadow = quality === 'high';
        mesh.visible = true;
      }

      // Props
      for (const p of chunk.props) {
        switch (p.kind) {
          case 'billboard': {
            const mesh = this.billboardPool.acquire();
            mesh.position.set(p.x, p.y, p.z);
            mesh.scale.set(p.width, p.height, p.depth);
            mesh.rotation.set(0, 0, 0);
            mesh.material = this.textures.getBillboardMaterial(p.variant);
            mesh.visible = true;
            break;
          }
          case 'neon-strip': {
            const mesh = this.neonStripPool.acquire();
            mesh.position.set(p.x, p.y, p.z);
            mesh.scale.set(p.width, p.height, p.depth);
            mesh.rotation.set(0, 0, 0);
            mesh.visible = true;
            break;
          }
          case 'antenna': {
            const mesh = this.antennaPool.acquire();
            mesh.position.set(p.x, p.y + p.height * 0.5, p.z);
            mesh.scale.set(p.width, p.height, p.depth);
            mesh.rotation.set(0, 0, 0);
            mesh.visible = true;
            break;
          }
          case 'tree': {
            const group = this.treePool.acquire();
            group.position.set(p.x, p.y, p.z);
            group.scale.set(p.width, p.height, p.depth);
            group.rotation.set(0, p.variant * 0.9, 0);
            group.visible = true;
            break;
          }
          case 'water-tower': {
            const group = this.waterTowerPool.acquire();
            group.position.set(p.x, p.y, p.z);
            group.scale.set(p.width, p.height, p.depth);
            group.rotation.set(0, 0, 0);
            group.visible = true;
            break;
          }
          case 'helipad': {
            const group = this.helipadPool.acquire();
            group.position.set(p.x, p.y, p.z);
            group.scale.set(p.width, p.height, p.depth);
            group.rotation.set(0, 0, 0);
            group.visible = true;
            break;
          }
          case 'bridge-arch': {
            const group = this.bridgeArchPool.acquire();
            group.position.set(p.x, p.y, p.z);
            group.scale.set(p.width, p.height, p.depth);
            group.rotation.set(0, 0, 0);
            group.visible = true;
            break;
          }
        }
      }

      // Moving cranes
      const renderedCraneIds = new Set<string>();
      for (const crane of chunk.craneMotions) {
        renderedCraneIds.add(crane.hazardId);
        const offsetX =
          crane.sweepSpeed > 0
            ? Math.sin(safeTime * crane.sweepSpeed + crane.phase) * crane.sweepAmplitude
            : 0;
        const centerX = crane.baseX + offsetX;
        const group = this.cranePool.acquire();
        group.position.set(centerX, crane.pivotY + 0.8, crane.pivotZ);
        group.scale.set(crane.boomLength, 1.6, 2.0);
        group.rotation.set(0, 0, 0);
        group.visible = true;
      }

      // Patrolling drones
      const renderedDroneIds = new Set<string>();
      for (const drone of chunk.dronePatrols) {
        renderedDroneIds.add(drone.hazardId);
        const offsetX =
          drone.patrolSpeed > 0
            ? Math.sin(safeTime * drone.patrolSpeed + drone.phase) * drone.patrolAmplitude
            : 0;
        const centerX = drone.baseX + offsetX;
        const group = this.dronePool.acquire();
        group.position.set(centerX, drone.y + Math.sin(safeTime * 5 + drone.phase) * 0.25, drone.z);
        group.scale.set(drone.halfWidth * 2, drone.halfHeight * 2, drone.halfDepth * 2);
        group.rotation.set(0, 0, Math.cos(safeTime * drone.patrolSpeed + drone.phase) * -0.15);
        group.visible = true;
      }

      // Static rooftop hazards (and any fallback crane/drone hazards without motion records)
      for (const h of chunk.hazards) {
        if (h.kind === 'crane' && renderedCraneIds.has(h.id)) {
          continue;
        }
        if (h.kind === 'drone' && renderedDroneIds.has(h.id)) {
          continue;
        }

        const w = Math.max(0.2, h.maxX - h.minX);
        const ht = Math.max(0.2, h.maxY - h.minY);
        const d = Math.max(0.2, h.maxZ - h.minZ);
        const cx = (h.minX + h.maxX) * 0.5;
        const cy = (h.minY + h.maxY) * 0.5;
        const cz = (h.minZ + h.maxZ) * 0.5;

        if (h.kind === 'crane') {
          const g = this.cranePool.acquire();
          g.position.set(cx, cy, cz);
          g.scale.set(w, ht, d);
          g.visible = true;
        } else if (h.kind === 'drone') {
          const g = this.dronePool.acquire();
          g.position.set(cx, cy, cz);
          g.scale.set(w, ht, d);
          g.visible = true;
        } else {
          const mesh = this.rooftopHazardPool.acquire();
          mesh.position.set(cx, cy, cz);
          mesh.scale.set(w, ht, d);
          mesh.rotation.set(0, 0, 0);
          mesh.visible = true;
        }
      }

      // Grapple anchors
      for (const anchor of chunk.anchors) {
        const mesh = this.anchorPool.acquire();
        mesh.position.set(anchor.x, anchor.y, anchor.z);
        mesh.material = anchor.kind === 'crane' ? this.craneAnchorMat : this.anchorMat;
        const s = targetAnchor && targetAnchor.id === anchor.id ? 1.25 : 0.95;
        mesh.scale.set(s, s, s);
        mesh.visible = true;
      }

      // Spinning gold coins
      for (const coin of chunk.coins) {
        if (coin.collected) {
          continue;
        }
        const mesh = this.coinPool.acquire();
        mesh.position.set(coin.x, coin.y + Math.sin(safeTime * 4 + coin.z * 0.15) * 0.2, coin.z);
        mesh.rotation.set(Math.PI * 0.5, 0, safeTime * 3.4 + coin.z * 0.1);
        mesh.scale.set(1, 1, 1);
        mesh.visible = true;
      }

      // Glowing rotating diamonds
      for (const diamond of chunk.diamonds) {
        if (diamond.collected) {
          continue;
        }
        const mesh = this.diamondPool.acquire();
        mesh.position.set(
          diamond.x,
          diamond.y + Math.sin(safeTime * 3.2 + diamond.z * 0.2) * 0.35,
          diamond.z,
        );
        mesh.rotation.set(safeTime * 1.4, safeTime * 2.6, 0);
        const pulse = 1 + Math.sin(safeTime * 5) * 0.12;
        mesh.scale.set(pulse, pulse, pulse);
        mesh.visible = true;
      }
    }

    // 4. Target anchor reticle ring
    if (targetAnchor) {
      this.reticlePulse += safeDt * 4.5;
      this.reticleGroup.visible = true;
      this.reticleGroup.position.set(targetAnchor.x, targetAnchor.y, targetAnchor.z);
      const scale = 1.0 + Math.sin(safeTime * 7 + this.reticlePulse * 0.1) * 0.16;
      this.reticleGroup.scale.set(scale, scale, scale);
      this.reticleOuter.rotation.z = safeTime * 2.4;
      this.reticleInner.rotation.x = safeTime * 3.1;
    } else {
      this.reticleGroup.visible = false;
    }
  }

  dispose(): void {
    this.releaseAllPools();
    this.scene.remove(this.worldGroup);
    this.scene.remove(this.hemiLight);
    this.scene.remove(this.sunLight);
    this.scene.remove(this.sunLight.target);

    for (const geo of this.sharedGeometries) {
      geo.dispose();
    }
    this.sharedGeometries.length = 0;

    for (const mat of this.sharedMaterials) {
      mat.dispose();
    }
    this.sharedMaterials.length = 0;
  }
}
