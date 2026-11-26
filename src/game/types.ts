import * as THREE from 'three';

export type GamePhase = 'loading' | 'title' | 'playing' | 'paused' | 'swallowed' | 'escaped';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type SnakeAIState =
  | 'search'
  | 'investigate'
  | 'chase'
  | 'swallow';

export interface AABBCollider {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  blocksSight: boolean;
  /** Optional dynamic reference (e.g., an open door stops blocking) */
  active: boolean;
  tag?: 'wall' | 'door' | 'locker' | 'prop' | 'floor' | 'railing';
}

export interface StairRamp {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Direction along which height increases: 'z+' | 'z-' | 'x+' | 'x-' */
  axis: 'z+' | 'z-' | 'x+' | 'x-';
  bottomY: number;
  topY: number;
}

export interface NavNode {
  id: string;
  x: number;
  y: number;
  z: number;
  floor: 1 | 2 | 3;
  zone: string;
  neighbors: string[];
  /** Search priority in nearby rooms */
  isRoom?: boolean;
}

export interface DoorInteractable {
  id: string;
  label: string;
  pivot: THREE.Group;
  collider: AABBCollider;
  /** World center for interaction distance & snake proximity push */
  center: THREE.Vector3;
  closedAngle: number;
  openAngle: number;
  currentAngle: number;
  targetAngle: number;
  isOpen: boolean;
  isExitDoor?: boolean;
}

export interface LockerInteractable {
  id: string;
  label: string;
  group: THREE.Group;
  leftDoorPivot: THREE.Group;
  rightDoorPivot: THREE.Group;
  doorAngle: number;
  targetDoorAngle: number;
  collider: AABBCollider;
  /** Standing position inside the locker */
  hidePos: THREE.Vector3;
  /** Facing angle (radians around Y) looking out through locker viewing gap & slits */
  hideYaw: number;
  /** Position right outside open doors before stepping inside */
  approachPos: THREE.Vector3;
  /** Position right in front of the locker when exiting */
  exitPos: THREE.Vector3;
  /** Center of locker for proximity checks */
  center: THREE.Vector3;
}

export interface KeycardInteractable {
  id: string;
  label: string;
  floor: 1 | 2 | 3;
  zone: string;
  mesh: THREE.Group;
  light: THREE.PointLight;
  position: THREE.Vector3;
  collected: boolean;
}

export interface TouchInputState {
  moveX: number;
  moveY: number;
  lookDeltaX: number;
  lookDeltaY: number;
  sprint: boolean;
}

export type HidingPhase = 'none' | 'entering' | 'hidden' | 'exiting';
export type InteractActionKind =
  | 'none'
  | 'keycard'
  | 'hide'
  | 'exit_locker'
  | 'door'
  | 'exit_locked'
  | 'elevator_call'
  | 'elevator_panel';

export type ElevatorPhase = 'idle' | 'closing' | 'moving' | 'opening';

export interface ElevatorHudState {
  insideCabin: boolean;
  currentFloor: 1 | 2 | 3;
  displayFloor: 1 | 2 | 3;
  targetFloor: 1 | 2 | 3;
  phase: ElevatorPhase;
  doorsOpen: boolean;
  stalled?: boolean;
}

export type CaptureCinematicPhase =
  | 'inactive'
  | 'phase1_grab'
  | 'phase2_closeup'
  | 'phase3_attack'
  | 'phase4_swallow'
  | 'phase5_ending';

export interface ProtectedKeyRoom {
  floor: 1 | 2 | 3;
  roomNodeId: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  doorPoints: Array<{ x: number; z: number }>;
  isCollected: () => boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  loadingProgress: number;
  loadingStage: string;
  isEntering: boolean;
  floor: 1 | 2 | 3;
  zoneName: string;
  flashlightOn: boolean;
  isSprinting: boolean;
  isCrouching: boolean;
  isHiding: boolean;
  hidingPhase: HidingPhase;
  interactKind: InteractActionKind;
  keycardsCollected: number;
  totalKeycards: number;
  collectedKeycardFloors: Array<1 | 2 | 3>;
  progressionTier: 0 | 1 | 2 | 3;
  escapeCountdownSeconds: number | null;
  escapeCountdownMax: number | null;
  promptText: string | null;
  snakeAlertState: SnakeAIState;
  snakeObserved: boolean;
  snakeProximity: number; // 0..1 tension factor
  swallowProgress: number; // 0..1 cinematic capture progress
  capturePhase: CaptureCinematicPhase;
  captureDarkness: number; // 0..1 smooth transition into darkness
  captureBiteFlash: number; // 0..1 visceral impact pulse during attack
  elapsedSeconds: number;
  bestEscapeSeconds: number | null;
  playerMapX: number;
  playerMapZ: number;
  playerYaw: number;
  pointerLocked: boolean;
  statusBanner: string | null;
  elevator: ElevatorHudState;
  touchMode: boolean;
  quality: GraphicsQuality;
  muted: boolean;
}

export const FLOOR_HEIGHT = 5.0; // 4.6m clear ceiling + 0.4m slab
export const PLAYER_STAND_EYE = 1.65;
export const PLAYER_CROUCH_EYE = 0.95;
export const PLAYER_RADIUS = 0.42;
