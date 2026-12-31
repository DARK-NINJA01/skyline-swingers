export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type PlayerFlightMode =
  | 'AIRBORNE'
  | 'SWINGING'
  | 'ZIPPING'
  | 'ROOFTOP_GLIDE'
  | 'REVIVING'
  | 'CRASHED';

export interface AnchorPoint {
  id: string;
  x: number;
  y: number;
  z: number;
  kind: 'building' | 'crane' | 'bridge' | 'park';
}

export interface BuildingBox {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  kind: 'flanking' | 'island' | 'bridge';
}

export interface HazardBox {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  kind: 'crane' | 'drone' | 'rooftop';
}

export interface CoinSpawn {
  id: string;
  x: number;
  y: number;
  z: number;
  collected: boolean;
}

export interface DiamondSpawn {
  id: string;
  x: number;
  y: number;
  z: number;
  collected: boolean;
}

export interface WorldChunk {
  index: number;
  startZ: number;
  endZ: number;
  biomeId: string;
  buildings: BuildingBox[];
  anchors: AnchorPoint[];
  hazards: HazardBox[];
  coins: CoinSpawn[];
  diamonds: DiamondSpawn[];
}

export interface PlayerState {
  mode: PlayerFlightMode;
  pos: Vec3;
  vel: Vec3;
  distanceMeters: number;
  swingCombo: number;
  activeAnchor: AnchorPoint | null;
  ropeLength: number;
  isSnapSwing: boolean;
  snapTimer: number;
  zipCooldown: number;
  zipTimer: number;
  invulnTimer: number;
  attachBufferTimer: number;
  steerInput: number;
  crashReason: string | null;
}

export interface InputFrame {
  holdAttach: boolean;
  attachJustPressed: boolean;
  attachJustReleased: boolean;
  snapSwingRequested: boolean;
  airZipRequested: boolean;
  steerX: number;
}

export interface PhysicsStepEvents {
  attached: boolean;
  released: boolean;
  sweetSpotRelease: boolean;
  sweetSpotCombo: number;
  bonusCoinsEarned: number;
  zipped: boolean;
  rooftopLanded: boolean;
  wallDeflected: boolean;
  crashed: boolean;
  targetAnchor: AnchorPoint | null;
}
