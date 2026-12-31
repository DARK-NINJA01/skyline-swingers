import * as THREE from 'three';
import { CHARACTERS, getCharacterById, type CharacterDef } from '../data/catalog';
import type { PlayerState } from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

export class PlayerModel {
  public readonly root: THREE.Group;

  private readonly bodyPivot: THREE.Group;
  private readonly torsoGroup: THREE.Group;
  private readonly headGroup: THREE.Group;
  private readonly leftArmPivot: THREE.Group;
  private readonly rightArmPivot: THREE.Group;
  private readonly leftForearmPivot: THREE.Group;
  private readonly rightForearmPivot: THREE.Group;
  private readonly leftLegPivot: THREE.Group;
  private readonly rightLegPivot: THREE.Group;
  private readonly leftShinPivot: THREE.Group;
  private readonly rightShinPivot: THREE.Group;
  private readonly rightHandAnchor: THREE.Object3D;
  private readonly accessoryGroup: THREE.Group;
  private readonly shieldMesh: THREE.Mesh;

  private readonly sharedGeometries: THREE.BufferGeometry[] = [];
  private readonly sharedMaterials: THREE.Material[] = [];
  private characterMaterials: THREE.Material[] = [];
  private characterGeometries: THREE.BufferGeometry[] = [];

  private flutterTargets: THREE.Object3D[] = [];
  private pulseMeshes: THREE.Mesh[] = [];
  private currentCharacterId = '';

  // Scratch vector to avoid allocation in hot loop
  private readonly tmpVec = new THREE.Vector3();

  // Shared core limb geometries
  private readonly torsoGeo: THREE.BoxGeometry;
  private readonly pelvisGeo: THREE.BoxGeometry;
  private readonly headGeo: THREE.SphereGeometry;
  private readonly upperArmGeo: THREE.CapsuleGeometry;
  private readonly forearmGeo: THREE.CapsuleGeometry;
  private readonly thighGeo: THREE.CapsuleGeometry;
  private readonly shinGeo: THREE.CapsuleGeometry;
  private readonly handGeo: THREE.SphereGeometry;
  private readonly bootGeo: THREE.BoxGeometry;
  private readonly shieldGeo: THREE.IcosahedronGeometry;

  private primaryMat!: THREE.MeshStandardMaterial;
  private secondaryMat!: THREE.MeshStandardMaterial;
  private accentMat!: THREE.MeshStandardMaterial;
  private emissiveAccentMat!: THREE.MeshStandardMaterial;
  private readonly shieldMat: THREE.MeshBasicMaterial;

  constructor(initialCharacterId = CHARACTERS[0].id) {
    this.root = new THREE.Group();
    this.root.name = 'player-root';

    this.bodyPivot = new THREE.Group();
    this.bodyPivot.name = 'player-body-pivot';
    this.root.add(this.bodyPivot);

    this.torsoGroup = new THREE.Group();
    this.torsoGroup.position.set(0, 0.2, 0);
    this.bodyPivot.add(this.torsoGroup);

    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.44, 0);
    this.torsoGroup.add(this.headGroup);

    this.leftArmPivot = new THREE.Group();
    this.leftArmPivot.position.set(-0.32, 0.25, 0);
    this.torsoGroup.add(this.leftArmPivot);

    this.rightArmPivot = new THREE.Group();
    this.rightArmPivot.position.set(0.32, 0.25, 0);
    this.torsoGroup.add(this.rightArmPivot);

    this.leftForearmPivot = new THREE.Group();
    this.leftForearmPivot.position.set(0, -0.34, 0);
    this.leftArmPivot.add(this.leftForearmPivot);

    this.rightForearmPivot = new THREE.Group();
    this.rightForearmPivot.position.set(0, -0.34, 0);
    this.rightArmPivot.add(this.rightForearmPivot);

    this.rightHandAnchor = new THREE.Object3D();
    this.rightHandAnchor.name = 'hand-anchor';
    this.rightHandAnchor.position.set(0, -0.36, 0);
    this.rightForearmPivot.add(this.rightHandAnchor);

    this.leftLegPivot = new THREE.Group();
    this.leftLegPivot.position.set(-0.14, -0.34, 0);
    this.torsoGroup.add(this.leftLegPivot);

    this.rightLegPivot = new THREE.Group();
    this.rightLegPivot.position.set(0.14, -0.34, 0);
    this.torsoGroup.add(this.rightLegPivot);

    this.leftShinPivot = new THREE.Group();
    this.leftShinPivot.position.set(0, -0.38, 0);
    this.leftLegPivot.add(this.leftShinPivot);

    this.rightShinPivot = new THREE.Group();
    this.rightShinPivot.position.set(0, -0.38, 0);
    this.rightLegPivot.add(this.rightShinPivot);

    this.accessoryGroup = new THREE.Group();
    this.accessoryGroup.name = 'character-accessories';
    this.torsoGroup.add(this.accessoryGroup);

    // Core shared geometries
    this.torsoGeo = new THREE.BoxGeometry(0.46, 0.56, 0.26);
    this.pelvisGeo = new THREE.BoxGeometry(0.42, 0.18, 0.24);
    this.headGeo = new THREE.SphereGeometry(0.2, 14, 12);
    this.upperArmGeo = new THREE.CapsuleGeometry(0.085, 0.22, 4, 8);
    this.forearmGeo = new THREE.CapsuleGeometry(0.075, 0.22, 4, 8);
    this.thighGeo = new THREE.CapsuleGeometry(0.1, 0.24, 4, 8);
    this.shinGeo = new THREE.CapsuleGeometry(0.085, 0.26, 4, 8);
    this.handGeo = new THREE.SphereGeometry(0.085, 8, 8);
    this.bootGeo = new THREE.BoxGeometry(0.17, 0.14, 0.28);
    this.shieldGeo = new THREE.IcosahedronGeometry(1.15, 1);

    this.sharedGeometries.push(
      this.torsoGeo,
      this.pelvisGeo,
      this.headGeo,
      this.upperArmGeo,
      this.forearmGeo,
      this.thighGeo,
      this.shinGeo,
      this.handGeo,
      this.bootGeo,
      this.shieldGeo,
    );

    this.shieldMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      wireframe: true,
      transparent: true,
      opacity: 0.55,
    });
    this.sharedMaterials.push(this.shieldMat);

    this.shieldMesh = new THREE.Mesh(this.shieldGeo, this.shieldMat);
    this.shieldMesh.name = 'invuln-shield';
    this.shieldMesh.visible = false;
    this.root.add(this.shieldMesh);

    this.setCharacter(initialCharacterId);
  }

  setCharacter(characterId: string): void {
    const def: CharacterDef = getCharacterById(characterId) ?? CHARACTERS[0];
    if (this.currentCharacterId === def.id && this.torsoGroup.children.length > 0) {
      return;
    }
    this.currentCharacterId = def.id;

    this.clearBuiltCharacter();

    this.primaryMat = new THREE.MeshStandardMaterial({
      color: def.primaryColor,
      roughness: def.id === 'cyber-swinger' ? 0.35 : 0.55,
      metalness: def.id === 'cyber-swinger' ? 0.65 : 0.2,
    });
    this.secondaryMat = new THREE.MeshStandardMaterial({
      color: def.secondaryColor,
      roughness: 0.6,
      metalness: 0.18,
    });
    this.accentMat = new THREE.MeshStandardMaterial({
      color: def.accentColor,
      roughness: 0.35,
      metalness: 0.3,
    });
    this.emissiveAccentMat = new THREE.MeshStandardMaterial({
      color: def.accentColor,
      emissive: new THREE.Color(def.accentColor),
      emissiveIntensity: 0.85,
      roughness: 0.25,
      metalness: 0.2,
    });

    this.characterMaterials.push(
      this.primaryMat,
      this.secondaryMat,
      this.accentMat,
      this.emissiveAccentMat,
    );

    // Core articulated body meshes
    const torsoMesh = new THREE.Mesh(this.torsoGeo, this.primaryMat);
    torsoMesh.name = `${def.id}-torso`;
    this.torsoGroup.add(torsoMesh);

    const pelvisMesh = new THREE.Mesh(this.pelvisGeo, this.secondaryMat);
    pelvisMesh.name = `${def.id}-pelvis`;
    pelvisMesh.position.set(0, -0.32, 0);
    this.torsoGroup.add(pelvisMesh);

    const headMesh = new THREE.Mesh(this.headGeo, this.primaryMat);
    headMesh.name = `${def.id}-head`;
    headMesh.position.set(0, 0.12, 0);
    this.headGroup.add(headMesh);

    const leftUpperArm = new THREE.Mesh(this.upperArmGeo, this.primaryMat);
    leftUpperArm.name = 'left-upper-arm';
    leftUpperArm.position.set(0, -0.17, 0);
    this.leftArmPivot.add(leftUpperArm);

    const rightUpperArm = new THREE.Mesh(this.upperArmGeo, this.primaryMat);
    rightUpperArm.name = 'right-upper-arm';
    rightUpperArm.position.set(0, -0.17, 0);
    this.rightArmPivot.add(rightUpperArm);

    const leftForearm = new THREE.Mesh(this.forearmGeo, this.secondaryMat);
    leftForearm.name = 'left-forearm';
    leftForearm.position.set(0, -0.17, 0);
    this.leftForearmPivot.add(leftForearm);

    const rightForearm = new THREE.Mesh(this.forearmGeo, this.secondaryMat);
    rightForearm.name = 'right-forearm';
    rightForearm.position.set(0, -0.17, 0);
    this.rightForearmPivot.add(rightForearm);

    const leftHand = new THREE.Mesh(this.handGeo, this.accentMat);
    leftHand.name = 'left-hand';
    leftHand.position.set(0, -0.35, 0);
    this.leftForearmPivot.add(leftHand);

    const rightHand = new THREE.Mesh(this.handGeo, this.accentMat);
    rightHand.name = 'right-hand';
    rightHand.position.set(0, -0.35, 0);
    this.rightForearmPivot.add(rightHand);

    const leftThigh = new THREE.Mesh(this.thighGeo, this.secondaryMat);
    leftThigh.name = 'left-thigh';
    leftThigh.position.set(0, -0.19, 0);
    this.leftLegPivot.add(leftThigh);

    const rightThigh = new THREE.Mesh(this.thighGeo, this.secondaryMat);
    rightThigh.name = 'right-thigh';
    rightThigh.position.set(0, -0.19, 0);
    this.rightLegPivot.add(rightThigh);

    const leftShin = new THREE.Mesh(this.shinGeo, this.primaryMat);
    leftShin.name = 'left-shin';
    leftShin.position.set(0, -0.2, 0);
    this.leftShinPivot.add(leftShin);

    const rightShin = new THREE.Mesh(this.shinGeo, this.primaryMat);
    rightShin.name = 'right-shin';
    rightShin.position.set(0, -0.2, 0);
    this.rightShinPivot.add(rightShin);

    const leftBoot = new THREE.Mesh(this.bootGeo, this.secondaryMat);
    leftBoot.name = 'left-boot';
    leftBoot.position.set(0, -0.39, -0.04);
    this.leftShinPivot.add(leftBoot);

    const rightBoot = new THREE.Mesh(this.bootGeo, this.secondaryMat);
    rightBoot.name = 'right-boot';
    rightBoot.position.set(0, -0.39, -0.04);
    this.rightShinPivot.add(rightBoot);

    // Character-specific silhouettes and accessories
    this.buildCharacterDetails(def.id);
  }

  private addCharMesh(
    parent: THREE.Object3D,
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): THREE.Mesh {
    this.characterGeometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    return mesh;
  }

  private buildCharacterDetails(id: string): void {
    switch (id) {
      case 'classic-web-hero': {
        const eyeGeo = new THREE.BoxGeometry(0.11, 0.06, 0.04);
        const emblemGeo = new THREE.OctahedronGeometry(0.11, 0);
        const shooterGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.08, 8);
        this.characterGeometries.push(eyeGeo, emblemGeo, shooterGeo);

        const eyeL = new THREE.Mesh(eyeGeo, this.emissiveAccentMat);
        eyeL.name = 'classic-eye-l';
        eyeL.position.set(-0.08, 0.14, -0.18);
        eyeL.rotation.z = -0.25;
        this.headGroup.add(eyeL);

        const eyeR = new THREE.Mesh(eyeGeo, this.emissiveAccentMat);
        eyeR.name = 'classic-eye-r';
        eyeR.position.set(0.08, 0.14, -0.18);
        eyeR.rotation.z = 0.25;
        this.headGroup.add(eyeR);

        const emblem = new THREE.Mesh(emblemGeo, this.accentMat);
        emblem.name = 'classic-chest-emblem';
        emblem.position.set(0, 0.06, -0.14);
        emblem.scale.set(1, 1.35, 0.4);
        this.accessoryGroup.add(emblem);

        const shooterL = new THREE.Mesh(shooterGeo, this.accentMat);
        shooterL.name = 'web-shooter-l';
        shooterL.position.set(0, -0.26, 0);
        this.leftForearmPivot.add(shooterL);

        const shooterR = new THREE.Mesh(shooterGeo, this.accentMat);
        shooterR.name = 'web-shooter-r';
        shooterR.position.set(0, -0.26, 0);
        this.rightForearmPivot.add(shooterR);
        break;
      }

      case 'jungle-explorer': {
        this.addCharMesh(
          this.headGroup,
          'explorer-hat-brim',
          new THREE.CylinderGeometry(0.34, 0.36, 0.04, 14),
          this.primaryMat,
          0,
          0.26,
          0,
        );
        this.addCharMesh(
          this.headGroup,
          'explorer-hat-crown',
          new THREE.CylinderGeometry(0.18, 0.22, 0.16, 12),
          this.primaryMat,
          0,
          0.35,
          0,
        );
        this.addCharMesh(
          this.accessoryGroup,
          'explorer-vest',
          new THREE.BoxGeometry(0.51, 0.44, 0.3),
          this.secondaryMat,
          0,
          0.03,
          0,
        );
        this.addCharMesh(
          this.accessoryGroup,
          'explorer-satchel-strap',
          new THREE.BoxGeometry(0.08, 0.62, 0.31),
          this.accentMat,
          0,
          0.0,
          0,
          0,
          0,
          0.6,
        );
        const scarf = this.addCharMesh(
          this.accessoryGroup,
          'explorer-scarf-tail',
          new THREE.BoxGeometry(0.14, 0.06, 0.56),
          this.secondaryMat,
          0.06,
          0.28,
          0.34,
          -0.25,
          0,
          0,
        );
        this.flutterTargets.push(scarf);

        const bracerGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.14, 8);
        this.characterGeometries.push(bracerGeo);
        const bracerL = new THREE.Mesh(bracerGeo, this.accentMat);
        bracerL.name = 'explorer-bracer-l';
        bracerL.position.set(0, -0.22, 0);
        this.leftForearmPivot.add(bracerL);

        const bracerR = new THREE.Mesh(bracerGeo, this.accentMat);
        bracerR.name = 'explorer-bracer-r';
        bracerR.position.set(0, -0.22, 0);
        this.rightForearmPivot.add(bracerR);
        break;
      }

      case 'shadow-runner': {
        this.addCharMesh(
          this.headGroup,
          'stealth-hood',
          new THREE.ConeGeometry(0.27, 0.42, 8),
          this.primaryMat,
          0,
          0.2,
          0.04,
          -0.35,
          0,
          0,
        );
        this.addCharMesh(
          this.headGroup,
          'stealth-eye-l',
          new THREE.BoxGeometry(0.09, 0.03, 0.04),
          this.emissiveAccentMat,
          -0.075,
          0.13,
          -0.19,
        );
        this.addCharMesh(
          this.headGroup,
          'stealth-eye-r',
          new THREE.BoxGeometry(0.09, 0.03, 0.04),
          this.emissiveAccentMat,
          0.075,
          0.13,
          -0.19,
        );
        const cloak = this.addCharMesh(
          this.accessoryGroup,
          'shadow-cloak-ribbon',
          new THREE.BoxGeometry(0.38, 0.04, 0.95),
          this.secondaryMat,
          0,
          0.22,
          0.54,
          -0.35,
          0,
          0,
        );
        this.flutterTargets.push(cloak);
        break;
      }

      case 'neon-phantom': {
        this.addCharMesh(
          this.headGroup,
          'neon-helm-crest',
          new THREE.BoxGeometry(0.08, 0.16, 0.42),
          this.emissiveAccentMat,
          0,
          0.3,
          0.03,
        );
        const visor = this.addCharMesh(
          this.headGroup,
          'neon-visor',
          new THREE.BoxGeometry(0.34, 0.11, 0.18),
          this.emissiveAccentMat,
          0,
          0.13,
          -0.13,
        );
        const chestBar = this.addCharMesh(
          this.accessoryGroup,
          'neon-circuit-chest',
          new THREE.TorusGeometry(0.14, 0.025, 6, 12),
          this.emissiveAccentMat,
          0,
          0.06,
          -0.14,
        );
        this.addCharMesh(
          this.accessoryGroup,
          'neon-shoulder-l',
          new THREE.BoxGeometry(0.18, 0.07, 0.28),
          this.emissiveAccentMat,
          -0.32,
          0.3,
          0,
          0,
          0,
          0.2,
        );
        this.addCharMesh(
          this.accessoryGroup,
          'neon-shoulder-r',
          new THREE.BoxGeometry(0.18, 0.07, 0.28),
          this.emissiveAccentMat,
          0.32,
          0.3,
          0,
          0,
          0,
          -0.2,
        );
        this.pulseMeshes.push(visor, chestBar);
        break;
      }

      case 'urban-ninja': {
        this.addCharMesh(
          this.headGroup,
          'ninja-headband',
          new THREE.CylinderGeometry(0.215, 0.215, 0.07, 12),
          this.secondaryMat,
          0,
          0.19,
          0,
        );
        this.addCharMesh(
          this.headGroup,
          'ninja-mask',
          new THREE.CylinderGeometry(0.205, 0.19, 0.14, 12),
          this.secondaryMat,
          0,
          0.05,
          -0.01,
        );
        const tailL = this.addCharMesh(
          this.headGroup,
          'headband-tail-l',
          new THREE.BoxGeometry(0.06, 0.03, 0.52),
          this.secondaryMat,
          -0.08,
          0.19,
          0.34,
          -0.2,
          -0.18,
          0,
        );
        const tailR = this.addCharMesh(
          this.headGroup,
          'headband-tail-r',
          new THREE.BoxGeometry(0.06, 0.03, 0.52),
          this.secondaryMat,
          0.08,
          0.19,
          0.34,
          -0.15,
          0.18,
          0,
        );
        this.flutterTargets.push(tailL, tailR);

        this.addCharMesh(
          this.accessoryGroup,
          'ninja-sash',
          new THREE.BoxGeometry(0.49, 0.12, 0.29),
          this.secondaryMat,
          0,
          -0.18,
          0,
        );
        const shinGuardGeo = new THREE.BoxGeometry(0.18, 0.28, 0.19);
        this.characterGeometries.push(shinGuardGeo);
        const sgL = new THREE.Mesh(shinGuardGeo, this.accentMat);
        sgL.name = 'ninja-shin-guard-l';
        sgL.position.set(0, -0.2, -0.02);
        this.leftShinPivot.add(sgL);

        const sgR = new THREE.Mesh(shinGuardGeo, this.accentMat);
        sgR.name = 'ninja-shin-guard-r';
        sgR.position.set(0, -0.2, -0.02);
        this.rightShinPivot.add(sgR);
        break;
      }

      case 'cyber-swinger':
      default: {
        this.addCharMesh(
          this.headGroup,
          'mecha-visor',
          new THREE.BoxGeometry(0.32, 0.1, 0.16),
          this.emissiveAccentMat,
          0,
          0.13,
          -0.14,
        );
        this.addCharMesh(
          this.headGroup,
          'mecha-antenna-l',
          new THREE.CylinderGeometry(0.015, 0.025, 0.22, 6),
          this.accentMat,
          -0.19,
          0.26,
          0.02,
          0,
          0,
          0.25,
        );
        this.addCharMesh(
          this.headGroup,
          'mecha-antenna-r',
          new THREE.CylinderGeometry(0.015, 0.025, 0.22, 6),
          this.accentMat,
          0.19,
          0.26,
          0.02,
          0,
          0,
          -0.25,
        );
        this.addCharMesh(
          this.accessoryGroup,
          'mecha-pauldron-l',
          new THREE.BoxGeometry(0.24, 0.16, 0.34),
          this.secondaryMat,
          -0.35,
          0.26,
          0,
          0,
          0,
          0.18,
        );
        this.addCharMesh(
          this.accessoryGroup,
          'mecha-pauldron-r',
          new THREE.BoxGeometry(0.24, 0.16, 0.34),
          this.secondaryMat,
          0.35,
          0.26,
          0,
          0,
          0,
          -0.18,
        );
        this.addCharMesh(
          this.accessoryGroup,
          'thruster-pack',
          new THREE.BoxGeometry(0.34, 0.42, 0.2),
          this.secondaryMat,
          0,
          0.06,
          0.22,
        );
        const glowL = this.addCharMesh(
          this.accessoryGroup,
          'thruster-glow-l',
          new THREE.ConeGeometry(0.075, 0.26, 8),
          this.emissiveAccentMat,
          -0.1,
          -0.18,
          0.24,
          Math.PI,
          0,
          0,
        );
        const glowR = this.addCharMesh(
          this.accessoryGroup,
          'thruster-glow-r',
          new THREE.ConeGeometry(0.075, 0.26, 8),
          this.emissiveAccentMat,
          0.1,
          -0.18,
          0.24,
          Math.PI,
          0,
          0,
        );
        this.pulseMeshes.push(glowL, glowR);
        break;
      }
    }
  }

  private clearBuiltCharacter(): void {
    this.flutterTargets.length = 0;
    this.pulseMeshes.length = 0;

    const groupsToClear: THREE.Group[] = [
      this.headGroup,
      this.accessoryGroup,
      this.leftArmPivot,
      this.rightArmPivot,
      this.leftForearmPivot,
      this.rightForearmPivot,
      this.leftLegPivot,
      this.rightLegPivot,
      this.leftShinPivot,
      this.rightShinPivot,
    ];

    for (const g of groupsToClear) {
      for (let i = g.children.length - 1; i >= 0; i -= 1) {
        const child = g.children[i];
        if (
          child !== this.leftForearmPivot &&
          child !== this.rightForearmPivot &&
          child !== this.rightHandAnchor &&
          child !== this.leftShinPivot &&
          child !== this.rightShinPivot
        ) {
          g.remove(child);
        }
      }
    }

    for (let i = this.torsoGroup.children.length - 1; i >= 0; i -= 1) {
      const child = this.torsoGroup.children[i];
      if (
        child !== this.headGroup &&
        child !== this.leftArmPivot &&
        child !== this.rightArmPivot &&
        child !== this.leftLegPivot &&
        child !== this.rightLegPivot &&
        child !== this.accessoryGroup
      ) {
        this.torsoGroup.remove(child);
      }
    }

    for (const geo of this.characterGeometries) {
      geo.dispose();
    }
    this.characterGeometries.length = 0;

    for (const mat of this.characterMaterials) {
      mat.dispose();
    }
    this.characterMaterials.length = 0;
  }

  getHandAnchorWorldPos(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    this.rightHandAnchor.getWorldPosition(out);
    if (!Number.isFinite(out.x) || !Number.isFinite(out.y) || !Number.isFinite(out.z)) {
      out.copy(this.root.position);
    }
    return out;
  }

  updateAnimation(state: PlayerState, time: number, dt: number): void {
    const safeTime = finiteOr(time, 0);
    const safeDt = clamp(finiteOr(dt, 0), 0, 0.1);
    const px = finiteOr(state.pos.x, 0);
    const py = finiteOr(state.pos.y, 26);
    const pz = finiteOr(state.pos.z, 0);
    const vx = finiteOr(state.vel.x, 0);
    const vy = finiteOr(state.vel.y, 0);
    const vz = finiteOr(state.vel.z, -20);
    const steer = clamp(finiteOr(state.steerInput, 0), -1, 1);

    this.root.position.set(px, py, pz);

    const speed = Math.hypot(vx, vy, vz);
    const smooth = safeDt > 0 ? 1 - Math.exp(-14 * safeDt) : 1;

    let targetPitch = 0;
    let targetRoll = -steer * 0.42;
    let targetYaw = -steer * 0.18;

    let lArmX = 0.4;
    let lArmZ = -0.35;
    let rArmX = 0.4;
    let rArmZ = 0.35;
    let lForearmX = -0.45;
    let rForearmX = -0.45;

    let lLegX = -0.25;
    let rLegX = 0.2;
    let lShinX = 0.45;
    let rShinX = 0.35;

    switch (state.mode) {
      case 'SWINGING': {
        targetPitch = clamp(-vy * 0.025 - 0.25, -0.85, 0.45);
        targetRoll = -steer * 0.52;
        lArmX = 0.7;
        lArmZ = -0.45;
        lForearmX = -0.35;

        // Extend shooting arm toward active anchor
        if (state.activeAnchor) {
          this.tmpVec.set(
            finiteOr(state.activeAnchor.x, px) - px,
            finiteOr(state.activeAnchor.y, py + 15) - py,
            finiteOr(state.activeAnchor.z, pz - 15) - pz,
          );
          const horiz = Math.max(0.01, Math.hypot(this.tmpVec.x, this.tmpVec.z));
          rArmX = clamp(Math.atan2(this.tmpVec.y, horiz) + 1.45, 1.2, 2.8);
          rArmZ = clamp(-this.tmpVec.x * 0.04, -0.5, 0.5);
        } else {
          rArmX = 2.4;
          rArmZ = 0.1;
        }
        rForearmX = -0.1;

        // Dynamic tucked swing knees
        const tuck = 0.55 + Math.sin(safeTime * 6) * 0.12;
        lLegX = -tuck;
        rLegX = -tuck * 0.75;
        lShinX = 0.95;
        rShinX = 0.75;
        break;
      }

      case 'ZIPPING': {
        targetPitch = -1.15;
        targetRoll = -steer * 0.35 + Math.sin(safeTime * 18) * 0.08;
        rArmX = 2.75;
        rArmZ = 0;
        rForearmX = 0;
        lArmX = -0.8;
        lArmZ = -0.25;
        lForearmX = -0.2;
        lLegX = 0.25;
        rLegX = 0.15;
        lShinX = 0.2;
        rShinX = 0.15;
        break;
      }

      case 'ROOFTOP_GLIDE': {
        const strideFreq = clamp(speed * 0.45, 8, 18);
        const phase = safeTime * strideFreq;
        const swing = Math.sin(phase);
        targetPitch = -0.28;
        targetRoll = -steer * 0.28;
        lArmX = swing * 0.95;
        rArmX = -swing * 0.95;
        lForearmX = -0.9;
        rForearmX = -0.9;
        lLegX = -swing * 0.9;
        rLegX = swing * 0.9;
        lShinX = Math.max(0.1, -swing * 0.95 + 0.5);
        rShinX = Math.max(0.1, swing * 0.95 + 0.5);
        break;
      }

      case 'REVIVING': {
        targetPitch = -0.1;
        targetRoll = 0;
        lArmX = 0.35;
        lArmZ = -0.9;
        rArmX = 0.35;
        rArmZ = 0.9;
        lForearmX = -0.3;
        rForearmX = -0.3;
        lLegX = -0.2;
        rLegX = 0.15;
        lShinX = 0.35;
        rShinX = 0.25;
        break;
      }

      case 'CRASHED': {
        targetPitch = safeTime * 5.2;
        targetRoll = safeTime * 4.1;
        targetYaw = safeTime * 3.3;
        lArmX = 1.1;
        lArmZ = -1.2;
        rArmX = -0.9;
        rArmZ = 1.2;
        lLegX = -0.7;
        rLegX = 0.6;
        lShinX = 0.8;
        rShinX = 0.7;
        break;
      }

      case 'AIRBORNE':
      default: {
        targetPitch = clamp(-vy * 0.022 - 0.18, -0.75, 0.45);
        lArmX = 0.5 + Math.sin(safeTime * 4) * 0.12;
        rArmX = 0.5 - Math.sin(safeTime * 4) * 0.12;
        lArmZ = -0.55;
        rArmZ = 0.55;
        lLegX = -0.32 + Math.sin(safeTime * 4.5) * 0.1;
        rLegX = 0.15 - Math.sin(safeTime * 4.5) * 0.1;
        lShinX = 0.55;
        rShinX = 0.35;
        break;
      }
    }

    if (state.mode === 'CRASHED') {
      this.bodyPivot.rotation.set(targetPitch, targetYaw, targetRoll);
    } else {
      this.bodyPivot.rotation.x = lerp(this.bodyPivot.rotation.x, targetPitch, smooth);
      this.bodyPivot.rotation.y = lerp(this.bodyPivot.rotation.y, targetYaw, smooth);
      this.bodyPivot.rotation.z = lerp(this.bodyPivot.rotation.z, targetRoll, smooth);
    }

    this.leftArmPivot.rotation.x = lerp(this.leftArmPivot.rotation.x, lArmX, smooth);
    this.leftArmPivot.rotation.z = lerp(this.leftArmPivot.rotation.z, lArmZ, smooth);
    this.rightArmPivot.rotation.x = lerp(this.rightArmPivot.rotation.x, rArmX, smooth);
    this.rightArmPivot.rotation.z = lerp(this.rightArmPivot.rotation.z, rArmZ, smooth);
    this.leftForearmPivot.rotation.x = lerp(this.leftForearmPivot.rotation.x, lForearmX, smooth);
    this.rightForearmPivot.rotation.x = lerp(this.rightForearmPivot.rotation.x, rForearmX, smooth);

    this.leftLegPivot.rotation.x = lerp(this.leftLegPivot.rotation.x, lLegX, smooth);
    this.rightLegPivot.rotation.x = lerp(this.rightLegPivot.rotation.x, rLegX, smooth);
    this.leftShinPivot.rotation.x = lerp(this.leftShinPivot.rotation.x, lShinX, smooth);
    this.rightShinPivot.rotation.x = lerp(this.rightShinPivot.rotation.x, rShinX, smooth);

    // Subtle flutter for scarves/cloaks/headband tails
    const flutterAmp = clamp(speed * 0.012, 0.08, 0.45);
    for (let i = 0; i < this.flutterTargets.length; i += 1) {
      const target = this.flutterTargets[i];
      target.rotation.x = -0.25 + Math.sin(safeTime * 14 + i * 1.4) * flutterAmp;
    }

    // Subtle pulse for neon/thruster elements
    for (let i = 0; i < this.pulseMeshes.length; i += 1) {
      const s = 0.92 + Math.sin(safeTime * 10 + i) * 0.14;
      this.pulseMeshes[i].scale.set(s, s, s);
    }

    // Protective aura shield during invulnerability
    const showShield = finiteOr(state.invulnTimer, 0) > 0;
    this.shieldMesh.visible = showShield;
    if (showShield) {
      const pulse = 1 + Math.sin(safeTime * 12) * 0.06;
      this.shieldMesh.scale.set(pulse, pulse, pulse);
      this.shieldMesh.rotation.y = safeTime * 1.8;
      this.shieldMesh.rotation.x = safeTime * 0.9;
    }
  }

  dispose(): void {
    this.clearBuiltCharacter();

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
