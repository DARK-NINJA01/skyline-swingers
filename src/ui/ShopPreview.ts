import * as THREE from 'three';
import { CHARACTERS, ROPES, getCharacterById, getRopeById } from '../data/catalog';
import { PlayerModel } from '../game/PlayerModel';
import { RopeVisuals } from '../game/RopeVisuals';
import { createInitialPlayerState } from '../game/SwingPhysics';
import type { PlayerState, Vec3 } from '../game/types';

export type PreviewMode = 'character' | 'rope';

export class ShopPreview {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly turntable: THREE.Group;

  private readonly pedestalGeo: THREE.CylinderGeometry;
  private readonly rimGeo: THREE.TorusGeometry;
  private readonly anchorOrbGeo: THREE.SphereGeometry;
  private readonly anchorRingGeo: THREE.TorusGeometry;

  private readonly pedestalMat: THREE.MeshStandardMaterial;
  private readonly rimMat: THREE.MeshBasicMaterial;
  private readonly anchorOrbMat: THREE.MeshStandardMaterial;
  private readonly anchorRingMat: THREE.MeshBasicMaterial;

  private readonly pedestalMesh: THREE.Mesh;
  private readonly rimMesh: THREE.Mesh;
  private readonly anchorGroup: THREE.Group;
  private readonly anchorOrbMesh: THREE.Mesh;
  private readonly anchorRingMesh: THREE.Mesh;

  private readonly playerModel: PlayerModel;
  private readonly ropeVisuals: RopeVisuals;

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;

  private readonly previewState: PlayerState;
  private readonly handWorld = new THREE.Vector3();
  private readonly anchorWorld = new THREE.Vector3();
  private readonly handVec3: Vec3 = { x: 0, y: 1, z: 0 };
  private readonly anchorVec3: Vec3 = { x: 0.9, y: 2.35, z: 0.2 };

  private mode: PreviewMode = 'character';
  private active = false;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsed = 0;
  private attachPulseTimer = 0;

  private draggingPointerId: number | null = null;
  private lastPointerX = 0;
  private spinVelocity = 0;
  private idleDelay = 0;
  private disposed = false;

  private readonly resizeObserver: ResizeObserver | null = null;
  private readonly boundTick: (nowMs: number) => void;
  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;

  constructor(
    container: HTMLElement,
    initialCharacterId = CHARACTERS[0].id,
    initialRopeId = ROPES[0].id,
  ) {
    this.container = container;
    this.previewState = createInitialPlayerState();
    this.previewState.pos = { x: 0, y: 1.05, z: 0 };
    this.previewState.vel = { x: 0, y: 0, z: -16 };

    const width = Math.max(1, container.clientWidth || 320);
    const height = Math.max(1, container.clientHeight || 210);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);

    const canvas = this.renderer.domElement;
    canvas.className = 'shop-preview-canvas';
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('aria-label', 'Interactive 3D preview — drag to rotate');
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 40);
    this.camera.position.set(0, 1.5, 4.35);
    this.camera.lookAt(0, 1.15, 0);

    this.hemiLight = new THREE.HemisphereLight('#e0f2fe', '#1e293b', 1.25);
    this.keyLight = new THREE.DirectionalLight('#fff7ed', 2.0);
    this.keyLight.position.set(3, 5, 4);
    this.rimLight = new THREE.DirectionalLight('#38bdf8', 1.35);
    this.rimLight.position.set(-3.5, 3, -3);
    this.scene.add(this.hemiLight, this.keyLight, this.rimLight);

    this.turntable = new THREE.Group();
    this.turntable.name = 'shop-turntable';
    this.scene.add(this.turntable);

    this.pedestalGeo = new THREE.CylinderGeometry(1.05, 1.2, 0.16, 28);
    this.rimGeo = new THREE.TorusGeometry(1.12, 0.032, 8, 36);
    this.anchorOrbGeo = new THREE.SphereGeometry(0.18, 12, 12);
    this.anchorRingGeo = new THREE.TorusGeometry(0.32, 0.035, 8, 24);

    this.pedestalMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.4,
      metalness: 0.55,
    });
    this.rimMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.85,
    });
    this.anchorOrbMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: new THREE.Color('#38bdf8'),
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    this.anchorRingMat = new THREE.MeshBasicMaterial({
      color: '#22d3ee',
      transparent: true,
      opacity: 0.85,
    });

    this.pedestalMesh = new THREE.Mesh(this.pedestalGeo, this.pedestalMat);
    this.pedestalMesh.position.set(0, -0.08, 0);
    this.rimMesh = new THREE.Mesh(this.rimGeo, this.rimMat);
    this.rimMesh.rotation.x = Math.PI * 0.5;
    this.rimMesh.position.set(0, 0.01, 0);
    this.turntable.add(this.pedestalMesh, this.rimMesh);

    this.anchorGroup = new THREE.Group();
    this.anchorGroup.position.set(-0.85, 2.45, 0.55);
    this.anchorOrbMesh = new THREE.Mesh(this.anchorOrbGeo, this.anchorOrbMat);
    this.anchorRingMesh = new THREE.Mesh(this.anchorRingGeo, this.anchorRingMat);
    this.anchorGroup.add(this.anchorOrbMesh, this.anchorRingMesh);
    this.anchorGroup.visible = false;
    this.turntable.add(this.anchorGroup);

    this.playerModel = new PlayerModel(initialCharacterId);
    // Rotate character so front visor/chest faces camera (+Z)
    this.playerModel.root.rotation.y = Math.PI;
    this.turntable.add(this.playerModel.root);

    this.ropeVisuals = new RopeVisuals(initialRopeId);
    this.ropeVisuals.root.visible = false;
    this.scene.add(this.ropeVisuals.root);

    this.boundTick = (nowMs) => this.tick(nowMs);
    this.boundPointerDown = (e) => {
      this.draggingPointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      this.spinVelocity = 0;
      canvas.setPointerCapture?.(e.pointerId);
    };
    this.boundPointerMove = (e) => {
      if (this.draggingPointerId !== e.pointerId) {
        return;
      }
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      const deltaAngle = dx * 0.012;
      this.turntable.rotation.y += deltaAngle;
      this.spinVelocity = deltaAngle * 42;
      this.idleDelay = 1.2;
    };
    this.boundPointerUp = (e) => {
      if (this.draggingPointerId !== e.pointerId) {
        return;
      }
      if (canvas.hasPointerCapture?.(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      this.draggingPointerId = null;
    };

    canvas.addEventListener('pointerdown', this.boundPointerDown);
    canvas.addEventListener('pointermove', this.boundPointerMove);
    canvas.addEventListener('pointerup', this.boundPointerUp);
    canvas.addEventListener('pointercancel', this.boundPointerUp);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(container);
    }
  }

  setMode(mode: PreviewMode): void {
    this.mode = mode;
    if (mode === 'character') {
      this.anchorGroup.visible = false;
      this.ropeVisuals.root.visible = false;
      this.camera.position.set(0, 1.48, 4.25);
      this.camera.lookAt(0, 1.12, 0);
    } else {
      this.anchorGroup.visible = true;
      this.ropeVisuals.root.visible = true;
      this.camera.position.set(0, 1.65, 4.7);
      this.camera.lookAt(-0.15, 1.38, 0);
      this.attachPulseTimer = 0.05;
    }
  }

  setCharacter(characterId: string): void {
    const def = getCharacterById(characterId) ?? CHARACTERS[0];
    this.playerModel.setCharacter(def.id);
    if (this.mode === 'character') {
      this.rimMat.color.set(def.accentColor);
    }
  }

  setRope(ropeId: string): void {
    const def = getRopeById(ropeId) ?? ROPES[0];
    this.ropeVisuals.setRopeSkin(def.id);
    if (this.mode === 'rope') {
      this.rimMat.color.set(def.glowColor);
      this.anchorRingMat.color.set(def.glowColor);
      this.turntable.updateMatrixWorld(true);
      this.anchorGroup.getWorldPosition(this.anchorWorld);
      this.anchorVec3.x = this.anchorWorld.x;
      this.anchorVec3.y = this.anchorWorld.y;
      this.anchorVec3.z = this.anchorWorld.z;
      this.ropeVisuals.emitAttach(this.anchorVec3);
      this.attachPulseTimer = 2.2;
    }
  }

  start(): void {
    if (this.disposed || this.active) {
      return;
    }
    this.active = true;
    this.resize();
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.boundTick);
  }

  stop(): void {
    this.active = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  resize(): void {
    if (this.disposed) {
      return;
    }
    const width = Math.max(1, this.container.clientWidth || 320);
    const height = Math.max(1, this.container.clientHeight || 210);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private tick(nowMs: number): void {
    if (!this.active || this.disposed) {
      return;
    }

    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(Math.max(Number.isFinite(rawDt) ? rawDt : 0.016, 0), 0.05);
    this.elapsed += dt;

    if (this.draggingPointerId === null) {
      if (Math.abs(this.spinVelocity) > 0.01) {
        this.turntable.rotation.y += this.spinVelocity * dt;
        this.spinVelocity *= Math.max(0, 1 - 4.5 * dt);
      } else if (this.idleDelay > 0) {
        this.idleDelay = Math.max(0, this.idleDelay - dt);
      } else {
        this.turntable.rotation.y += dt * 0.68;
      }
    }

    if (this.mode === 'character') {
      this.previewState.mode = 'AIRBORNE';
      this.previewState.pos = {
        x: 0,
        y: 1.08 + Math.sin(this.elapsed * 2.2) * 0.05,
        z: 0,
      };
      this.previewState.activeAnchor = null;
      this.previewState.steerInput = Math.sin(this.elapsed * 1.1) * 0.12;
      this.playerModel.updateAnimation(this.previewState, this.elapsed, dt);
    } else {
      this.previewState.mode = 'SWINGING';
      this.previewState.pos = { x: 0, y: 1.05, z: 0 };
      this.previewState.activeAnchor = {
        id: 'preview-anchor',
        x: 0.85,
        y: 2.45,
        z: -0.55,
        kind: 'building',
      };
      this.previewState.steerInput = 0;
      this.playerModel.updateAnimation(this.previewState, this.elapsed, dt);

      this.anchorRingMesh.rotation.z = this.elapsed * 2.1;
      this.anchorRingMesh.rotation.x = this.elapsed * 1.4;

      this.turntable.updateMatrixWorld(true);
      this.playerModel.getHandAnchorWorldPos(this.handWorld);
      this.anchorGroup.getWorldPosition(this.anchorWorld);

      this.handVec3.x = this.handWorld.x;
      this.handVec3.y = this.handWorld.y;
      this.handVec3.z = this.handWorld.z;
      this.anchorVec3.x = this.anchorWorld.x;
      this.anchorVec3.y = this.anchorWorld.y;
      this.anchorVec3.z = this.anchorWorld.z;

      this.attachPulseTimer -= dt;
      if (this.attachPulseTimer <= 0) {
        this.ropeVisuals.emitAttach(this.anchorVec3);
        this.attachPulseTimer = 2.4;
      }

      this.ropeVisuals.update(true, this.handVec3, this.anchorVec3, this.elapsed, dt);
    }

    this.renderer.render(this.scene, this.camera);
    this.rafId = requestAnimationFrame(this.boundTick);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stop();
    this.resizeObserver?.disconnect();

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.boundPointerDown);
    canvas.removeEventListener('pointermove', this.boundPointerMove);
    canvas.removeEventListener('pointerup', this.boundPointerUp);
    canvas.removeEventListener('pointercancel', this.boundPointerUp);

    this.playerModel.dispose();
    this.ropeVisuals.dispose();
    this.pedestalGeo.dispose();
    this.rimGeo.dispose();
    this.anchorOrbGeo.dispose();
    this.anchorRingGeo.dispose();
    this.pedestalMat.dispose();
    this.rimMat.dispose();
    this.anchorOrbMat.dispose();
    this.anchorRingMat.dispose();
    this.renderer.dispose();

    if (canvas.parentElement) {
      canvas.parentElement.removeChild(canvas);
    }
  }
}
