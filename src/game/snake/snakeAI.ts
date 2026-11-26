import * as THREE from 'three';
import { HorrorAudio } from '../audio/horrorAudio';
import {
  AABBCollider,
  DoorInteractable,
  FLOOR_HEIGHT,
  LockerInteractable,
  NavNode,
  ProtectedKeyRoom,
  SnakeAIState,
  StairRamp,
} from '../types';
import { GiantSnakeModel } from './snakeModel';

export interface PlayerPercept {
  position: THREE.Vector3;
  eyePos: THREE.Vector3;
  speed: number;
  isHidden: boolean;
  isCrouching?: boolean;
  flashlightOn: boolean;
  cameraForward?: THREE.Vector3;
  cameraFovDeg?: number;
}

interface SearchStep {
  node: NavNode;
  inspectLockerPos?: THREE.Vector3;
}

const SNAKE_RADIUS = 0.5;
const _rayDir = new THREE.Vector3();
const _toPlayer = new THREE.Vector3();
const _targetVec = new THREE.Vector3();
const _prevKnown = new THREE.Vector3();
const _camToTarget = new THREE.Vector3();

function rayIntersectsAABB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  box: AABBCollider
): boolean {
  let tmin = 0;
  let tmax = maxDist;

  if (Math.abs(dx) < 1e-6) {
    if (ox < box.minX || ox > box.maxX) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (box.minX - ox) * inv;
    let t2 = (box.maxX - ox) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (Math.abs(dy) < 1e-6) {
    if (oy < box.minY || oy > box.maxY) return false;
  } else {
    const inv = 1 / dy;
    let t1 = (box.minY - oy) * inv;
    let t2 = (box.maxY - oy) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (oz < box.minZ || oz > box.maxZ) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (box.minZ - oz) * inv;
    let t2 = (box.maxZ - oz) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  return tmin >= 0 && tmin <= maxDist;
}

export class SnakeAIController {
  public position = new THREE.Vector3(24.0, 0.0, -17.5);
  public yaw = Math.PI;
  public state: SnakeAIState = 'search';
  public isObservedByPlayer = false;
  public progressionTier: 0 | 1 | 2 | 3 = 0;
  public currentMoveSpeed = 0;
  public currentHuntGoalId: string | null = null;
  public readonly visitedRooms = new Set<string>();

  private navNodes: Map<string, NavNode>;
  private allNavList: NavNode[];
  private nodeIndexMap = new Map<string, number>();
  private navNeighborsIdx: Int32Array[] = [];
  private astarStamp = 1;
  private closedStamp: Int32Array;
  private openStamp: Int32Array;
  private cameFromIdx: Int32Array;
  private gScoreArr: Float32Array;
  private fScoreArr: Float32Array;
  private heapIdx: Int32Array;
  private heapPos: Int32Array;
  private visitedTimesArr: Float64Array;
  private blockedUntilArr: Float64Array;

  private colliders: AABBCollider[];
  private solidCollidersByFloor = new Map<1 | 2 | 3, AABBCollider[]>();
  private sightCollidersByFloor = new Map<1 | 2 | 3, AABBCollider[]>();
  private sightCollidersAll: AABBCollider[] = [];
  private stairs: StairRamp[];
  private doors: DoorInteractable[];
  private lockers: LockerInteractable[];
  private model: GiantSnakeModel;
  private audio: HorrorAudio;

  private path: NavNode[] = [];
  private pathIdx = 0;

  // Persistent tracking memory (no wall-hacks: strictly sight, sound, and last known trail)
  private lastKnownPos = new THREE.Vector3();
  private lastKnownDir = new THREE.Vector3();
  private hasLastKnown = false;
  private currentlyVisible = false;
  private lastSeenTime = -100;
  private simElapsed = 0;
  private lastNoisePlanAt = -10;
  private lastNoisePlannedPos = new THREE.Vector3(999, 999, 999);
  private huntStopped = false;
  private tierTrackTimer = 0;
  private tier1RefreshLeft = 0;
  private tier1RefreshedOnce = false;

  // Camera-gaze freeze hysteresis & throttled caches
  private observedEnterTimer = 0;
  private observedExitTimer = 0;
  private lastObservedGrowlAt = -10;
  private gazeCacheTimer = 0;
  private cachedRawLookedAt = false;
  private yawBoundsTimer = 0;
  private yawBoundsScratch = { maxPos: 0.48, maxNeg: 0.48 };

  // Search queue & 5-second local hiding spot investigation
  private searchQueue: SearchStep[] = [];
  private activeLockerTarget: THREE.Vector3 | null = null;
  private lockerInspectTimer = 0;
  private localSearchActive = false;
  private localSearchTimer = 0;

  // Blocked route, path cooldown & progress-based stall recovery
  private progressCheckTimer = 0;
  private edgeBlockedTimer = 0;
  private lastPosCheck = new THREE.Vector3();
  private lastHissAt = 0;
  private directChaseBlocked = false;
  private directChaseCooldown = 0;
  private chaseReplanCooldown = 0;
  private lastChaseGoalId: string | null = null;

  // School-wide 3-floor hunting & unpredictable floor rotation memory
  private lastFloor: 1 | 2 | 3 = 1;
  private floorEnteredAt = 0;
  private patrolFloorTarget: 1 | 2 | 3 = 1;
  private nextFloorSwitchAt = 16;
  private roomsSearchedOnFloor = 0;
  private currentSlopePitch = 0;
  private protectedKeyRooms: ProtectedKeyRoom[] = [];

  constructor(
    navNodes: Map<string, NavNode>,
    colliders: AABBCollider[],
    collidersByFloor: Map<1 | 2 | 3, AABBCollider[]>,
    stairs: StairRamp[],
    doors: DoorInteractable[],
    model: GiantSnakeModel,
    audio: HorrorAudio,
    lockers: LockerInteractable[] = []
  ) {
    this.navNodes = navNodes;
    this.allNavList = Array.from(navNodes.values());
    const nCount = this.allNavList.length;

    for (let i = 0; i < nCount; i++) {
      this.nodeIndexMap.set(this.allNavList[i].id, i);
    }
    this.navNeighborsIdx = this.allNavList.map((node) => {
      const idxList: number[] = [];
      for (const nId of node.neighbors) {
        const ni = this.nodeIndexMap.get(nId);
        if (ni !== undefined) idxList.push(ni);
      }
      return new Int32Array(idxList);
    });

    this.closedStamp = new Int32Array(nCount);
    this.openStamp = new Int32Array(nCount);
    this.cameFromIdx = new Int32Array(nCount);
    this.gScoreArr = new Float32Array(nCount);
    this.fScoreArr = new Float32Array(nCount);
    this.heapIdx = new Int32Array(nCount);
    this.heapPos = new Int32Array(nCount);
    this.visitedTimesArr = new Float64Array(nCount);
    this.blockedUntilArr = new Float64Array(nCount);

    this.colliders = colliders;
    for (const fl of [1, 2, 3] as const) {
      const src = collidersByFloor.get(fl) ?? colliders;
      const solids: AABBCollider[] = [];
      const sights: AABBCollider[] = [];
      for (let i = 0; i < src.length; i++) {
        const c = src[i];
        if (c.tag !== 'floor') solids.push(c);
        if (c.blocksSight) sights.push(c);
      }
      this.solidCollidersByFloor.set(fl, solids);
      this.sightCollidersByFloor.set(fl, sights);
    }
    for (let i = 0; i < colliders.length; i++) {
      if (colliders[i].blocksSight) this.sightCollidersAll.push(colliders[i]);
    }

    this.stairs = stairs;
    this.doors = doors;
    this.lockers = lockers;
    this.model = model;
    this.audio = audio;
    this.reset();
  }

  public reset(): void {
    // Start in 1F North-East Corridor far from South Reception and Floor 1 Keycard Gym
    this.position.set(24.0, 0.0, -17.5);
    this.yaw = Math.PI;
    this.state = 'search';
    this.isObservedByPlayer = false;
    this.progressionTier = 0;
    this.huntStopped = false;
    this.tierTrackTimer = 0;
    this.tier1RefreshLeft = 0;
    this.tier1RefreshedOnce = false;
    this.observedEnterTimer = 0;
    this.observedExitTimer = 0;
    this.lastObservedGrowlAt = -10;
    this.gazeCacheTimer = 0;
    this.cachedRawLookedAt = false;
    this.yawBoundsTimer = 0;
    this.yawBoundsScratch.maxPos = 0.48;
    this.yawBoundsScratch.maxNeg = 0.48;
    this.currentMoveSpeed = 0;
    this.path = [];
    this.pathIdx = 0;
    this.hasLastKnown = false;
    this.lastKnownDir.set(0, 0, 0);
    this.currentlyVisible = false;
    this.lastSeenTime = -100;
    this.simElapsed = 0;
    this.lastNoisePlanAt = -10;
    this.lastNoisePlannedPos.set(999, 999, 999);
    this.searchQueue = [];
    this.activeLockerTarget = null;
    this.lockerInspectTimer = 0;
    this.localSearchActive = false;
    this.localSearchTimer = 0;
    this.progressCheckTimer = 0;
    this.edgeBlockedTimer = 0;
    this.directChaseBlocked = false;
    this.directChaseCooldown = 0;
    this.chaseReplanCooldown = 0;
    this.lastChaseGoalId = null;
    this.currentHuntGoalId = null;
    this.visitedRooms.clear();
    this.visitedTimesArr.fill(-120);
    this.blockedUntilArr.fill(-1);
    this.lastFloor = 1;
    this.floorEnteredAt = 0;
    this.patrolFloorTarget = 1;
    this.nextFloorSwitchAt = 14 + Math.random() * 10;
    this.roomsSearchedOnFloor = 0;
    this.currentSlopePitch = 0;
    this.lastPosCheck.copy(this.position);
    this.model.resetSpine(this.position, this.yaw);
    this.pickNextHuntPath(0);
  }

  public setKeyRoomsProtection(rooms: ProtectedKeyRoom[]): void {
    this.protectedKeyRooms = rooms;
  }

  public setKeyRoomProtection(room: ProtectedKeyRoom | null): void {
    this.protectedKeyRooms = room ? [room] : [];
  }

  private isKeyProtectionActive(): boolean {
    for (let i = 0; i < this.protectedKeyRooms.length; i++) {
      if (!this.protectedKeyRooms[i].isCollected()) return true;
    }
    return false;
  }

  private isBlockedByProtectedKeyZone(x: number, y: number, z: number): boolean {
    for (let i = 0; i < this.protectedKeyRooms.length; i++) {
      const pr = this.protectedKeyRooms[i];
      if (pr.isCollected()) continue;
      const floorY = (pr.floor - 1) * FLOOR_HEIGHT;
      if (Math.abs(y - floorY) >= 2.4) continue;
      if (x >= pr.minX - 0.6 && x <= pr.maxX + 0.6 && z >= pr.minZ - 0.6 && z <= pr.maxZ + 0.6) {
        return true;
      }
      for (let j = 0; j < pr.doorPoints.length; j++) {
        const dp = pr.doorPoints[j];
        if (Math.hypot(x - dp.x, z - dp.z) < 2.35) {
          return true;
        }
      }
    }
    return false;
  }

  private isNodeProtected(node: NavNode): boolean {
    if (!this.isKeyProtectionActive()) return false;
    for (let i = 0; i < this.protectedKeyRooms.length; i++) {
      const pr = this.protectedKeyRooms[i];
      if (pr.isCollected()) continue;
      if (node.id === pr.roomNodeId) return true;
      if (node.floor === pr.floor && this.isBlockedByProtectedKeyZone(node.x, node.y, node.z)) {
        return true;
      }
    }
    return false;
  }

  public setProgressionTier(tier: 0 | 1 | 2 | 3): void {
    this.progressionTier = tier;
    if (tier >= 3) {
      // Final Escape Phase: never freeze on player gaze
      this.isObservedByPlayer = false;
      this.observedEnterTimer = 0;
      this.observedExitTimer = 0;
    }
  }

  public stopHunting(): void {
    this.huntStopped = true;
    this.currentMoveSpeed = 0;
    this.isObservedByPlayer = false;
    this.observedEnterTimer = 0;
    this.observedExitTimer = 0;
  }

  /**
   * Locks AI movement and hunting loops immediately when the standalone cinematic capture begins.
   */
  public triggerCaptureLock(): void {
    this.state = 'swallow';
    this.currentMoveSpeed = 0;
    this.isObservedByPlayer = false;
    this.observedEnterTimer = 0;
    this.observedExitTimer = 0;
  }

  /**
   * Immediately alerts the serpent to the player's location on keycard pickup without teleporting.
   */
  public revealPlayerPosition(
    playerPos: THREE.Vector3,
    elapsed: number,
    forceChase = false
  ): void {
    if (this.state === 'swallow' || this.huntStopped) return;

    _prevKnown.copy(this.lastKnownPos);
    this.lastKnownPos.copy(playerPos);
    if (this.hasLastKnown) {
      const dx = playerPos.x - _prevKnown.x;
      const dz = playerPos.z - _prevKnown.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.25) {
        this.lastKnownDir.set(dx / d, 0, dz / d);
      }
    }
    this.hasLastKnown = true;
    this.activeLockerTarget = null;
    this.lockerInspectTimer = 0;
    this.localSearchActive = false;
    this.localSearchTimer = 0;
    this.searchQueue = [];
    this.directChaseBlocked = false;
    this.directChaseCooldown = 0;
    this.lastChaseGoalId = null;
    this.tierTrackTimer = 0;

    if (forceChase) {
      this.lastSeenTime = elapsed;
      this.enterChaseState(elapsed);
      this.planPathToPosition(playerPos, elapsed);
    } else {
      if (this.state !== 'chase') {
        this.state = 'investigate';
        this.audio.playAlertSting();
        this.audio.playSnakeHiss(0.92);
        this.lastHissAt = elapsed;
      }
      this.tier1RefreshLeft = 3.2;
      this.tier1RefreshedOnce = false;
      this.planPathToPosition(playerPos, elapsed);
    }
  }

  /**
   * 1. DETECT (Acoustic): Investigates footsteps, door slams, jumps, and locker clanks within radius.
   * Never stops hunting or teleports; updates lastKnownPos and routes via valid navigation.
   */
  public notifyNoise(worldPos: THREE.Vector3, radius: number): void {
    if (this.state === 'swallow') return;
    const dist = this.position.distanceTo(worldPos);
    if (dist > radius) return;

    _prevKnown.copy(this.lastKnownPos);
    this.lastKnownPos.copy(worldPos);
    if (this.hasLastKnown) {
      const dx = worldPos.x - _prevKnown.x;
      const dz = worldPos.z - _prevKnown.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.25) {
        this.lastKnownDir.set(dx / d, 0, dz / d);
      }
    }
    this.hasLastKnown = true;

    if (this.state === 'chase') {
      if (!this.currentlyVisible && this.simElapsed - this.lastNoisePlanAt > 0.4) {
        this.lastNoisePlanAt = this.simElapsed;
        this.lastNoisePlannedPos.copy(worldPos);
        this.planPathToPosition(worldPos, this.simElapsed);
      }
      return;
    }

    const movedTarget = this.lastNoisePlannedPos.distanceToSquared(worldPos) > 2.25;
    this.state = 'investigate';
    this.localSearchActive = false;
    this.localSearchTimer = 0;
    this.activeLockerTarget = null;
    this.lockerInspectTimer = 0;
    if (movedTarget || this.pathIdx >= this.path.length || this.simElapsed - this.lastNoisePlanAt > 0.45) {
      this.lastNoisePlanAt = this.simElapsed;
      this.lastNoisePlannedPos.copy(worldPos);
      this.planPathToPosition(worldPos, this.simElapsed);
    }
  }

  private getFloorAt(y: number): 1 | 2 | 3 {
    return y >= 7.5 ? 3 : y >= 2.5 ? 2 : 1;
  }

  public update(
    dt: number,
    elapsed: number,
    player: PlayerPercept
  ): { proximity: number; caught: boolean; observed: boolean } {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
    this.simElapsed = elapsed;
    const distToPlayer = this.position.distanceTo(player.position);
    const proximity = THREE.MathUtils.clamp(1 - (distToPlayer - 3) / 30, 0, 1);

    const curFloor = this.getFloorAt(this.position.y);
    if (curFloor !== this.lastFloor) {
      this.lastFloor = curFloor;
      this.floorEnteredAt = elapsed;
    }
    const sameFloorAsPlayer = Math.abs(this.position.y - player.position.y) < 2.5;

    if (this.state === 'swallow') {
      this.isObservedByPlayer = false;
      this.currentMoveSpeed = 0;
      return { proximity: 1, caught: true, observed: false };
    }

    if (this.huntStopped) {
      this.isObservedByPlayer = false;
      this.currentMoveSpeed = 0;
      const yawBounds = this.computeHeadYawClearanceBounds(safeDt);
      this.model.updatePose(
        this.position,
        this.yaw,
        0,
        0.92,
        0.08,
        safeDt,
        elapsed,
        distToPlayer,
        this.currentSlopePitch,
        false,
        undefined,
        yawBounds.maxPos,
        yawBounds.maxNeg,
        sameFloorAsPlayer
      );
      return { proximity: 0, caught: false, observed: false };
    }

    // Tick cooldowns
    if (this.directChaseCooldown > 0) this.directChaseCooldown -= safeDt;
    if (this.chaseReplanCooldown > 0) this.chaseReplanCooldown -= safeDt;

    // -------------------------------------------------------------------------
    // CAMERA-GAZE DETECTION WITH WALL LOS & HYSTERESIS (DISABLED IN KEY 3 PHASE)
    // -------------------------------------------------------------------------
    if (this.progressionTier >= 3) {
      this.isObservedByPlayer = false;
      this.observedEnterTimer = 0;
      this.observedExitTimer = 0;
    } else {
      this.gazeCacheTimer += safeDt;
      if (distToPlayer < 4.5 || this.gazeCacheTimer >= 0.066) {
        this.gazeCacheTimer = 0;
        this.cachedRawLookedAt = this.checkPlayerLookingAtSnake(player);
      }
      if (this.cachedRawLookedAt) {
        this.observedExitTimer = 0;
        this.observedEnterTimer += safeDt;
        const enterThreshold = distToPlayer < 10 ? 0.04 : 0.08;
        if (!this.isObservedByPlayer && this.observedEnterTimer >= enterThreshold) {
          this.isObservedByPlayer = true;
          if (elapsed - this.lastObservedGrowlAt > 1.8) {
            this.lastObservedGrowlAt = elapsed;
            this.audio.playGazeSting();
          }
        }
      } else {
        this.observedEnterTimer = 0;
        if (this.isObservedByPlayer) {
          this.observedExitTimer += safeDt;
          if (this.observedExitTimer >= 0.22) {
            this.isObservedByPlayer = false;
            this.observedExitTimer = 0;
            // Force fresh nav check when resuming after being stared down
            this.lastChaseGoalId = null;
            this.progressCheckTimer = 0;
            this.lastPosCheck.copy(this.position);
          }
        }
      }
    }

    // Tiered awareness & continuous tracking across Key 1 / Key 2 / Key 3
    if (this.progressionTier === 1 && this.tier1RefreshLeft > 0) {
      this.tier1RefreshLeft -= safeDt;
      if (!this.tier1RefreshedOnce && this.tier1RefreshLeft <= 1.2 && !player.isHidden) {
        this.tier1RefreshedOnce = true;
        this.lastKnownPos.copy(player.position);
        this.hasLastKnown = true;
        if (this.state !== 'chase') {
          this.state = 'investigate';
          this.planPathToPosition(player.position, elapsed);
        }
      }
    } else if (this.progressionTier === 2) {
      this.tierTrackTimer += safeDt;
      if (this.tierTrackTimer >= 1.35) {
        this.tierTrackTimer = 0;
        if (!player.isHidden && !this.isObservedByPlayer) {
          this.lastKnownPos.copy(player.position);
          this.hasLastKnown = true;
          this.lastSeenTime = elapsed;
          this.localSearchActive = false;
          this.activeLockerTarget = null;
          this.lockerInspectTimer = 0;
          if (this.state !== 'chase') {
            this.enterChaseState(elapsed);
          }
          this.planPathToPosition(player.position, elapsed);
        }
      }
    }

    // 1. DETECT & REACQUIRE (Snake vision cone + wall/locker occlusion — never sees through closed locker doors)
    const directSight = !player.isHidden && (this.isObservedByPlayer || this.checkLineOfSight(player));
    this.currentlyVisible = directSight;

    if (this.progressionTier >= 3 && !player.isHidden) {
      // Key 3 Final Escape Phase: continuously knows and relentlessly chases player
      const dx = player.position.x - this.lastKnownPos.x;
      const dz = player.position.z - this.lastKnownPos.z;
      const d = Math.hypot(dx, dz);
      if (this.hasLastKnown && d > 0.08) {
        this.lastKnownDir.set(dx / d, 0, dz / d);
      }
      this.lastKnownPos.copy(player.position);
      this.hasLastKnown = true;
      this.lastSeenTime = elapsed;
      this.activeLockerTarget = null;
      this.lockerInspectTimer = 0;
      this.localSearchActive = false;
      this.localSearchTimer = 0;
      if (this.state !== 'chase') {
        this.enterChaseState(elapsed);
      }
    } else if (directSight) {
      if (this.hasLastKnown) {
        const dx = player.position.x - this.lastKnownPos.x;
        const dz = player.position.z - this.lastKnownPos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.08) {
          this.lastKnownDir.set(dx / d, 0, dz / d);
        }
      }
      this.lastKnownPos.copy(player.position);
      this.hasLastKnown = true;
      this.lastSeenTime = elapsed;
      this.activeLockerTarget = null;
      this.lockerInspectTimer = 0;
      this.localSearchActive = false;
      this.localSearchTimer = 0;

      if (this.state !== 'chase') {
        this.enterChaseState(elapsed);
      }
    } else if (
      this.state === 'chase' &&
      elapsed - this.lastSeenTime > (this.progressionTier === 2 && !player.isHidden ? 2.6 : 0.75)
    ) {
      this.state = 'investigate';
      this.localSearchActive = false;
      this.localSearchTimer = 0;
      this.planPathToPosition(this.lastKnownPos, elapsed);
    }

    const visible = directSight;

    this.pushNearbyDoors();

    let desiredMoveSpeed = 0;
    let headLift = 0.96;
    let jawOpen = 0.14;

    if (this.isObservedByPlayer) {
      // STOPPED WHILE PLAYER LOOKS AT IT: freeze forward drive, raise head/tail & lock eyes onto player camera
      desiredMoveSpeed = 0;
      headLift = 1.62;
      jawOpen = 0.44;
      this.currentMoveSpeed = THREE.MathUtils.damp(this.currentMoveSpeed, 0, 13.5, safeDt);

      this.resolveHeadWallClearance(safeDt, 2.8);

      const dx = player.position.x - this.position.x;
      const dz = player.position.z - this.position.z;
      if (dx * dx + dz * dz > 0.01) {
        this.tryRotateYawSafely(Math.atan2(dx, dz), 1 - Math.exp(-7.8 * safeDt), 0.12);
      }
      this.currentSlopePitch = THREE.MathUtils.damp(this.currentSlopePitch, 0, 8.0, safeDt);

      // Only catch while stared at if player physically steps right against the front fangs or inside head base
      const snoutX = this.position.x + Math.sin(this.yaw) * 1.76;
      const snoutZ = this.position.z + Math.cos(this.yaw) * 1.76;
      const distToSnout = Math.hypot(player.position.x - snoutX, player.position.z - snoutZ);
      if (
        !player.isHidden &&
        (distToPlayer < 0.92 || distToSnout < 0.66) &&
        Math.abs(player.position.y - this.position.y) < 1.8
      ) {
        this.triggerCaptureLock();
        return { proximity: 1, caught: true, observed: false };
      }

      const yawBounds = this.computeHeadYawClearanceBounds(safeDt);
      this.model.updatePose(
        this.position,
        this.yaw,
        this.currentMoveSpeed,
        headLift,
        jawOpen,
        safeDt,
        elapsed,
        distToPlayer,
        this.currentSlopePitch,
        true,
        player.eyePos,
        yawBounds.maxPos,
        yawBounds.maxNeg,
        sameFloorAsPlayer
      );
      return { proximity, caught: false, observed: true };
    }

    switch (this.state) {
      // 3. INVESTIGATE: Rush aggressively to last known trail, scaling with collected key tier
      case 'investigate': {
        desiredMoveSpeed =
          this.progressionTier === 0
            ? 9.20
            : this.progressionTier === 1
            ? 9.95
            : this.progressionTier === 2
            ? 10.75
            : 12.45;
        headLift = 1.18;
        jawOpen = 0.24;
        this.currentMoveSpeed = THREE.MathUtils.damp(this.currentMoveSpeed, desiredMoveSpeed, 9.6, safeDt);

        const distToKnown = this.position.distanceTo(this.lastKnownPos);
        const sameFloorKnown = Math.abs(this.lastKnownPos.y - this.position.y) < 1.8;
        if (
          sameFloorKnown &&
          distToKnown < 6.5 &&
          this.hasDirectClearance(this.position, this.lastKnownPos)
        ) {
          this.steerToward(this.lastKnownPos, this.currentMoveSpeed, safeDt);
          if (distToKnown < 1.55) {
            this.startSearchAround(this.lastKnownPos, elapsed);
          }
        } else {
          if (this.pathIdx >= this.path.length) {
            this.startSearchAround(this.lastKnownPos, elapsed);
          } else {
            this.followPath(this.currentMoveSpeed, safeDt, elapsed);
          }
        }
        break;
      }

      // 4. SEARCH: Fast active school-wide hunt across all 3 floors
      case 'search': {
        desiredMoveSpeed =
          this.progressionTier === 0
            ? 8.35
            : this.progressionTier === 1
            ? 9.05
            : this.progressionTier === 2
            ? 9.85
            : 11.45;
        headLift = 1.30;
        jawOpen = 0.26;

        if (this.localSearchActive) {
          this.localSearchTimer -= safeDt;
          headLift = 1.44;
          jawOpen = 0.34;
          if (this.localSearchTimer <= 0) {
            this.localSearchActive = false;
            this.localSearchTimer = 0;
            this.hasLastKnown = false;
            this.searchQueue = [];
            this.activeLockerTarget = null;
            this.lockerInspectTimer = 0;
            this.pickNextHuntPath(elapsed);
            break;
          }
        }

        if (this.lockerInspectTimer > 0 && this.activeLockerTarget) {
          desiredMoveSpeed = 0;
          headLift = 1.48;
          jawOpen = 0.44;
          this.currentMoveSpeed = THREE.MathUtils.damp(this.currentMoveSpeed, 0, 12.5, safeDt);
          this.lockerInspectTimer -= safeDt;
          this.resolveHeadWallClearance(safeDt, 2.8);
          const toL = _toPlayer.subVectors(this.activeLockerTarget, this.position);
          if (toL.lengthSq() > 0.01) {
            this.tryRotateYawSafely(Math.atan2(toL.x, toL.z), 1 - Math.exp(-8.5 * safeDt), 0.14);
          }
          if (this.lockerInspectTimer <= 0) {
            this.activeLockerTarget = null;
            this.advanceSearchQueue(elapsed);
          }
        } else if (this.activeLockerTarget) {
          this.currentMoveSpeed = THREE.MathUtils.damp(this.currentMoveSpeed, desiredMoveSpeed, 9.2, safeDt);
          if (this.pathIdx < this.path.length) {
            this.followPath(this.currentMoveSpeed, safeDt, elapsed);
          } else {
            const dL = Math.hypot(
              this.activeLockerTarget.x - this.position.x,
              this.activeLockerTarget.z - this.position.z
            );
            if (dL < 1.35) {
              this.lockerInspectTimer = 0.95;
              if (elapsed - this.lastHissAt > 2.2) {
                this.lastHissAt = elapsed;
                this.audio.playSnakeHiss(0.55);
              }
            } else {
              const movedToLocker = this.steerToward(this.activeLockerTarget, this.currentMoveSpeed, safeDt);
              if (!movedToLocker) {
                this.activeLockerTarget = null;
                this.advanceSearchQueue(elapsed);
              }
            }
          }
        } else {
          this.currentMoveSpeed = THREE.MathUtils.damp(this.currentMoveSpeed, desiredMoveSpeed, 9.2, safeDt);
          if (this.pathIdx < this.path.length) {
            this.followPath(this.currentMoveSpeed, safeDt, elapsed);
          } else {
            this.advanceSearchQueue(elapsed);
          }
        }
        break;
      }

      // 2. PURSUE: Relentless high-speed pursuit with explosive lunge
      case 'chase': {
        const inTier3Track = this.progressionTier >= 3 && !player.isHidden;
        const activeVision = visible || inTier3Track;
        const isAttackLunge = distToPlayer < 6.8 && activeVision;
        const chaseBase =
          this.progressionTier === 0
            ? 10.65
            : this.progressionTier === 1
            ? 11.35
            : this.progressionTier === 2
            ? 12.15
            : 13.75;
        const chaseLunge =
          this.progressionTier === 0
            ? 11.75
            : this.progressionTier === 1
            ? 12.25
            : this.progressionTier === 2
            ? 13.05
            : 14.85;
        desiredMoveSpeed = isAttackLunge ? chaseLunge : chaseBase;
        headLift = isAttackLunge ? 1.46 : 1.18;
        jawOpen = isAttackLunge ? 0.98 : 0.64;
        this.currentMoveSpeed = THREE.MathUtils.damp(this.currentMoveSpeed, desiredMoveSpeed, 11.2, safeDt);

        const targetPos = activeVision ? player.position : this.lastKnownPos;
        const sameFloor = Math.abs(targetPos.y - this.position.y) < 1.8;
        const targetInsideProtected = this.isBlockedByProtectedKeyZone(
          targetPos.x,
          targetPos.y,
          targetPos.z
        );

        if (targetInsideProtected) {
          // Player is inside an uncollected key room: stay clear of the room & doorways so player can collect keys freely
          if (this.pathIdx >= this.path.length) {
            this.pickNextHuntPath(elapsed);
          } else {
            this.followPath(this.currentMoveSpeed * 0.85, safeDt, elapsed);
          }
        } else {
          if (this.directChaseBlocked && this.directChaseCooldown <= 0 && sameFloor && activeVision) {
            if (this.hasDirectClearance(this.position, targetPos)) {
              this.directChaseBlocked = false;
            } else {
              this.directChaseCooldown = 0.5;
            }
          }

          const clearDirectCorridor =
            activeVision &&
            sameFloor &&
            !this.directChaseBlocked &&
            this.hasDirectClearance(this.position, targetPos);

          if (clearDirectCorridor) {
            const moved = this.steerToward(targetPos, this.currentMoveSpeed, safeDt);
            if (!moved) {
              this.directChaseBlocked = true;
              this.directChaseCooldown = 0.85;
              this.planPathToPosition(targetPos, elapsed);
            }
          } else {
            const goalNode = this.findNearestNode(targetPos);
            const goalChanged = goalNode !== null && goalNode.id !== this.lastChaseGoalId;
            if (this.pathIdx >= this.path.length || (goalChanged && this.chaseReplanCooldown <= 0)) {
              this.chaseReplanCooldown = 0.45;
              this.lastChaseGoalId = goalNode?.id ?? null;
              this.planPathToPosition(targetPos, elapsed);
            }
            this.followPath(this.currentMoveSpeed, safeDt, elapsed);
          }
        }

        const snoutX = this.position.x + Math.sin(this.yaw) * 1.76;
        const snoutZ = this.position.z + Math.cos(this.yaw) * 1.76;
        const distToSnout = Math.hypot(player.position.x - snoutX, player.position.z - snoutZ);
        const tier3ClearReach =
          this.progressionTier >= 3 &&
          !player.isHidden &&
          (distToPlayer < 2.65 || distToSnout < 1.38) &&
          this.hasCameraLineOfSight(player.eyePos, this.position.x, this.position.y + 1.15, this.position.z);
        if (
          !player.isHidden &&
          !this.isBlockedByProtectedKeyZone(player.position.x, player.position.y, player.position.z) &&
          ((visible && (distToPlayer < 2.55 || distToSnout < 1.28)) || tier3ClearReach) &&
          Math.abs(player.position.y - this.position.y) < 1.85
        ) {
          this.triggerCaptureLock();
          return { proximity: 1, caught: true, observed: false };
        }
        break;
      }
    }

    // 6. PROGRESS-BASED STUCK DETECTION & NON-TELEPORTING RECOVERY
    if (desiredMoveSpeed > 0.45 && this.currentMoveSpeed > 0.45) {
      this.progressCheckTimer += safeDt;
      if (this.progressCheckTimer >= 0.72) {
        const netMoved = this.position.distanceTo(this.lastPosCheck);
        this.lastPosCheck.copy(this.position);
        this.progressCheckTimer = 0;
        if (netMoved < 0.24) {
          this.directChaseBlocked = true;
          this.directChaseCooldown = 1.1;
          this.recoverAlternativeRoute(safeDt, elapsed);
        }
      }
    } else {
      this.progressCheckTimer = 0;
      this.lastPosCheck.copy(this.position);
    }

    const yawBounds = this.computeHeadYawClearanceBounds(safeDt);
    this.model.updatePose(
      this.position,
      this.yaw,
      this.currentMoveSpeed,
      headLift,
      jawOpen,
      safeDt,
      elapsed,
      distToPlayer,
      this.currentSlopePitch,
      false,
      undefined,
      yawBounds.maxPos,
      yawBounds.maxNeg,
      sameFloorAsPlayer
    );

    return { proximity, caught: false, observed: false };
  }

  private checkPlayerLookingAtSnake(player: PlayerPercept): boolean {
    if (player.isHidden || !player.cameraForward) return false;

    const headY = this.position.y + 1.15;
    _camToTarget.set(
      this.position.x - player.eyePos.x,
      headY - player.eyePos.y,
      this.position.z - player.eyePos.z
    );
    const distHead = _camToTarget.length();
    if (distHead > 42) return false;

    // Wide-enough angle around center FOV with angular hysteresis (30 deg enter / 36 deg exit)
    const fovScale = THREE.MathUtils.clamp((player.cameraFovDeg ?? 72) / 72, 0.75, 1.35);
    const halfAngleRad = THREE.MathUtils.degToRad((this.isObservedByPlayer ? 36 : 30) * fovScale);
    const cosThreshold = Math.cos(halfAngleRad);

    let headInFov = false;
    if (distHead > 0.05) {
      const dotHead =
        (_camToTarget.x * player.cameraForward.x +
          _camToTarget.y * player.cameraForward.y +
          _camToTarget.z * player.cameraForward.z) /
        distHead;
      headInFov = dotHead >= cosThreshold;
    } else {
      headInFov = true;
    }

    if (headInFov && this.hasCameraLineOfSight(player.eyePos, this.position.x, headY, this.position.z)) {
      return true;
    }

    // Also test upper torso/chest right behind head so close partial views or slight pitch offsets still register cleanly
    const chestX = this.position.x - Math.sin(this.yaw) * 0.9;
    const chestY = this.position.y + 0.68;
    const chestZ = this.position.z - Math.cos(this.yaw) * 0.9;
    _camToTarget.set(
      chestX - player.eyePos.x,
      chestY - player.eyePos.y,
      chestZ - player.eyePos.z
    );
    const distChest = _camToTarget.length();
    if (distChest <= 42 && distChest > 0.05) {
      const dotChest =
        (_camToTarget.x * player.cameraForward.x +
          _camToTarget.y * player.cameraForward.y +
          _camToTarget.z * player.cameraForward.z) /
        distChest;
      if (
        dotChest >= cosThreshold &&
        this.hasCameraLineOfSight(player.eyePos, chestX, chestY, chestZ)
      ) {
        return true;
      }
    }

    return false;
  }

  public hasCameraLineOfSight(
    eyePos: THREE.Vector3,
    tx: number,
    ty: number,
    tz: number
  ): boolean {
    const dx = tx - eyePos.x;
    const dy = ty - eyePos.y;
    const dz = tz - eyePos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.75) return true;

    const inv = 1 / dist;
    const rx = dx * inv;
    const ry = dy * inv;
    const rz = dz * inv;

    // Slight start offset (0.14m) prevents false hits against doorframe player stands beside
    const ox = eyePos.x + rx * 0.14;
    const oy = eyePos.y + ry * 0.14;
    const oz = eyePos.z + rz * 0.14;
    const checkDist = Math.max(0.1, dist - 0.45);
    const minY = Math.min(oy, ty) - 0.2;
    const maxY = Math.max(oy, ty) + 0.2;

    const eyeFloor = this.getFloorAt(oy);
    const targetFloor = this.getFloorAt(ty);
    const list =
      eyeFloor === targetFloor
        ? this.sightCollidersByFloor.get(eyeFloor) ?? this.sightCollidersAll
        : this.sightCollidersAll;

    for (let i = 0; i < list.length; i++) {
      const box = list[i];
      if (!box.active) continue;
      if (box.maxY < minY || box.minY > maxY) continue;
      if (rayIntersectsAABB(ox, oy, oz, rx, ry, rz, checkDist, box)) {
        return false;
      }
    }
    return true;
  }

  private advanceSearchQueue(elapsed: number): void {
    while (this.searchQueue.length > 0) {
      const nextStep = this.searchQueue.shift()!;
      if (this.planPathToNode(nextStep.node.id, elapsed)) {
        this.currentHuntGoalId = nextStep.node.id;
        this.activeLockerTarget = nextStep.inspectLockerPos ? nextStep.inspectLockerPos.clone() : null;
        return;
      }
    }
    this.activeLockerTarget = null;
    this.pickNextHuntPath(elapsed);
  }

  private recoverAlternativeRoute(_dt: number, elapsed: number): void {
    const blockedTarget = this.pathIdx < this.path.length ? this.path[this.pathIdx] : null;
    if (blockedTarget) {
      const bIdx = this.nodeIndexMap.get(blockedTarget.id);
      if (bIdx !== undefined) this.blockedUntilArr[bIdx] = elapsed + 14;
    }

    // Find an unobstructed walkable nearby node (prefer one not in the blocked heading)
    let recoveryNode: NavNode | null = null;
    const nearest = this.findNearestNode(this.position);
    if (nearest) {
      const candidates: NavNode[] = [nearest];
      for (const nId of nearest.neighbors) {
        const cand = this.navNodes.get(nId);
        if (cand) candidates.push(cand);
      }

      let bestScore = -Infinity;
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);

      for (const cand of candidates) {
        const cIdx = this.nodeIndexMap.get(cand.id);
        if (cIdx !== undefined && this.blockedUntilArr[cIdx] > elapsed) continue;
        if (Math.abs(cand.y - this.position.y) > 1.8) continue;
        _targetVec.set(cand.x, cand.y, cand.z);
        if (!this.hasDirectClearance(this.position, _targetVec)) continue;

        const d = Math.hypot(cand.x - this.position.x, cand.z - this.position.z);
        if (d < 0.8) continue;
        const align = ((cand.x - this.position.x) / d) * fwdX + ((cand.z - this.position.z) / d) * fwdZ;
        // Prefer reachable node away from forward wall jam
        const score = (1 - align) * 6.0 - Math.abs(d - 4.5);
        if (score > bestScore) {
          bestScore = score;
          recoveryNode = cand;
        }
      }
    }

    if (this.state === 'chase') {
      if (this.hasLastKnown && this.planPathToPosition(this.lastKnownPos, elapsed)) {
        if (recoveryNode && this.path.length > 0 && this.path[0].id !== recoveryNode.id) {
          this.path.unshift(recoveryNode);
          this.pathIdx = 0;
        }
        return;
      }
      this.state = 'search';
      this.pickNextHuntPath(elapsed);
      return;
    }

    if (this.state === 'investigate' && this.hasLastKnown) {
      if (this.planPathToPosition(this.lastKnownPos, elapsed)) {
        if (recoveryNode && this.path.length > 0 && this.path[0].id !== recoveryNode.id) {
          this.path.unshift(recoveryNode);
          this.pathIdx = 0;
        }
        return;
      }
      this.blockedUntilArr.fill(-1);
      if (this.planPathToPosition(this.lastKnownPos, elapsed)) {
        return;
      }
      this.state = 'search';
      this.startSearchAround(this.lastKnownPos, elapsed);
      return;
    }

    this.activeLockerTarget = null;
    this.lockerInspectTimer = 0;
    this.state = 'search';
    this.advanceSearchQueue(elapsed);
    if (recoveryNode && this.path.length > 0 && this.path[0].id !== recoveryNode.id) {
      this.path.unshift(recoveryNode);
      this.pathIdx = 0;
    }
  }

  private enterChaseState(elapsed: number): void {
    if (this.state !== 'chase') {
      this.audio.playAlertSting();
      this.audio.playSnakeHiss(1.0);
      this.lastHissAt = elapsed;
      this.directChaseBlocked = false;
      this.directChaseCooldown = 0;
      this.lastChaseGoalId = null;
    }
    this.state = 'chase';
  }

  private checkLineOfSight(player: PlayerPercept): boolean {
    const headEyeY = this.position.y + 1.25;
    _toPlayer.set(
      player.eyePos.x - this.position.x,
      player.eyePos.y - headEyeY,
      player.eyePos.z - this.position.z
    );
    const dist = _toPlayer.length();
    const maxSightRange = player.flashlightOn ? 34 : player.isCrouching ? 16 : 24;
    if (dist > maxSightRange) return false;
    if (dist < 1.35) return true;

    _rayDir.copy(_toPlayer).divideScalar(dist);

    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const horizLen = Math.hypot(_toPlayer.x, _toPlayer.z);
    if (horizLen > 0.01) {
      const dot = (fwdX * _toPlayer.x + fwdZ * _toPlayer.z) / horizLen;
      if (dot < 0.35 && dist > 3.8) return false;
    }

    const sFloor = this.getFloorAt(this.position.y);
    const pFloor = this.getFloorAt(player.position.y);
    const list =
      sFloor === pFloor
        ? this.sightCollidersByFloor.get(sFloor) ?? this.sightCollidersAll
        : this.sightCollidersAll;

    for (let i = 0; i < list.length; i++) {
      const box = list[i];
      if (!box.active) continue;
      if (
        rayIntersectsAABB(
          this.position.x,
          headEyeY,
          this.position.z,
          _rayDir.x,
          _rayDir.y,
          _rayDir.z,
          dist - 0.3,
          box
        )
      ) {
        return false;
      }
    }
    return true;
  }

  private hasDirectClearance(from: THREE.Vector3, to: THREE.Vector3): boolean {
    if (Math.abs(to.y - from.y) > 0.45) return false;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.1) return true;
    const rx = dx / dist;
    const rz = dz / dist;

    const minY = Math.min(from.y, to.y);
    const checkFloorRaycast = (floor: 1 | 2 | 3, rayY: number, ox: number, oz: number): boolean => {
      const list = this.solidCollidersByFloor.get(floor);
      if (!list) return false;
      for (let i = 0; i < list.length; i++) {
        const box = list[i];
        if (!box.active) continue;
        if (rayIntersectsAABB(ox, rayY, oz, rx, 0, rz, dist - 0.35, box)) {
          return true;
        }
      }
      return false;
    };

    const yLow = minY + 0.68;
    const yHigh = minY + 1.42;
    for (const off of [-0.46, 0, 0.46]) {
      const ox = from.x + -rz * off;
      const oz = from.z + rx * off;
      for (const rayY of [yLow, yHigh]) {
        if (rayY < 4.95 && checkFloorRaycast(1, rayY, ox, oz)) return false;
        if (rayY > 4.15 && rayY < 9.95 && checkFloorRaycast(2, rayY, ox, oz)) return false;
        if (rayY > 9.15 && checkFloorRaycast(3, rayY, ox, oz)) return false;
      }
    }

    // Prevent chasing/cutting diagonally into staircase sides or low stair soffits
    const steps = Math.min(28, Math.max(2, Math.ceil(dist / 0.85)));
    const refY = (from.y + to.y) * 0.5;
    for (let s = 1; s < steps; s++) {
      const f = s / steps;
      const sx = from.x + dx * f;
      const sz = from.z + dz * f;
      if (this.isBlockedByStairStructure(sx, refY, sz, 0.45)) {
        return false;
      }
    }
    return true;
  }

  private pushNearbyDoors(): void {
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);

    for (const door of this.doors) {
      if (door.isExitDoor || door.isOpen) continue;
      const dx = door.center.x - this.position.x;
      const dz = door.center.z - this.position.z;
      const dy = Math.abs(door.center.y - 1.4 - this.position.y);
      const distSq = dx * dx + dz * dz;
      if (dy < 1.5 && distSq < 13.69) {
        const dist = Math.sqrt(distSq);
        const dot = dist > 0.05 ? (fwdX * dx + fwdZ * dz) / dist : 1;
        if (dot > 0.0 || dist < 2.35) {
          door.isOpen = true;
          door.targetAngle = door.openAngle;
          door.collider.active = false;
          this.audio.playDoor(true);
        }
      }
    }
  }

  private followPath(speed: number, dt: number, elapsed: number): void {
    if (this.pathIdx >= this.path.length) return;
    const targetNode = this.path[this.pathIdx];
    _targetVec.set(targetNode.x, targetNode.y, targetNode.z);
    const moved = this.steerToward(_targetVec, speed, dt);

    if (!moved) {
      this.edgeBlockedTimer += dt;
      if (this.edgeBlockedTimer > 0.42) {
        this.edgeBlockedTimer = 0;
        this.recoverAlternativeRoute(dt, elapsed);
        return;
      }
    } else {
      this.edgeBlockedTimer = 0;
    }

    const dx = targetNode.x - this.position.x;
    const dz = targetNode.z - this.position.z;
    const dy = Math.abs(targetNode.y - this.position.y);
    const isStairWaypoint =
      targetNode.id.includes('stair') || targetNode.id.includes('landing');
    const reachSq = isStairWaypoint ? 1.15 : 1.75;
    if (dx * dx + dz * dz < reachSq && dy < 1.8) {
      const vIdx = this.nodeIndexMap.get(targetNode.id);
      if (vIdx !== undefined) this.visitedTimesArr[vIdx] = elapsed;
      if (targetNode.isRoom) {
        if (!this.visitedRooms.has(targetNode.id)) {
          this.roomsSearchedOnFloor++;
        }
        this.visitedRooms.add(targetNode.id);
      }
      this.pathIdx++;
    }
  }

  private computeStairSurfaceY(st: StairRamp, z: number): number {
    const t =
      st.axis === 'z-'
        ? (st.maxZ - z) / (st.maxZ - st.minZ)
        : (z - st.minZ) / (st.maxZ - st.minZ);
    return THREE.MathUtils.lerp(st.bottomY, st.topY, THREE.MathUtils.clamp(t, 0, 1));
  }

  private findStairRampAt(
    x: number,
    y: number,
    z: number,
    innerMargin = 0.12,
    endMargin = 0.24
  ): { stair: StairRamp; y: number } | null {
    for (let i = 0; i < this.stairs.length; i++) {
      const st = this.stairs[i];
      if (
        x >= st.minX + innerMargin &&
        x <= st.maxX - innerMargin &&
        z >= st.minZ - endMargin &&
        z <= st.maxZ + endMargin
      ) {
        const stairY = this.computeStairSurfaceY(st, z);
        if (y >= stairY - 1.25 && y <= stairY + 1.25) {
          return { stair: st, y: stairY };
        }
      }
    }
    return null;
  }

  private isBlockedByStairStructure(x: number, y: number, z: number, r: number): boolean {
    for (let i = 0; i < this.stairs.length; i++) {
      const st = this.stairs[i];
      if (
        x + r <= st.minX ||
        x - r >= st.maxX ||
        z + r <= st.minZ ||
        z - r >= st.maxZ
      ) {
        continue;
      }
      const clampedZ = THREE.MathUtils.clamp(z, st.minZ, st.maxZ);
      const stairY = this.computeStairSurfaceY(st, clampedZ);
      // Unobstructed when walking inside the open stair tread channel at stair elevation
      if (
        x >= st.minX + 0.08 &&
        x <= st.maxX - 0.08 &&
        y >= stairY - 0.75 &&
        y <= stairY + 1.25
      ) {
        continue;
      }
      // Unobstructed above stair flight (upper landings) or well underneath high bridge/soffit
      if (y + 0.44 >= stairY + 1.05 || y + 2.0 <= stairY - 0.48) {
        continue;
      }
      return true;
    }
    return false;
  }

  private collidesAt(x: number, y: number, z: number, radius = SNAKE_RADIUS): boolean {
    if (this.isBlockedByStairStructure(x, y, z, radius)) {
      return true;
    }
    if (this.isBlockedByProtectedKeyZone(x, y, z)) {
      return true;
    }

    const r = radius;
    const minY = y + 0.44;
    const maxY = y + 2.0;

    const checkFloorBucket = (floor: 1 | 2 | 3): boolean => {
      const list = this.solidCollidersByFloor.get(floor);
      if (!list) return false;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (!c.active) continue;
        if (
          x + r > c.minX &&
          x - r < c.maxX &&
          z + r > c.minZ &&
          z - r < c.maxZ &&
          maxY > c.minY &&
          minY < c.maxY
        ) {
          return true;
        }
      }
      return false;
    };

    if (minY < 4.9 && maxY > -0.5 && checkFloorBucket(1)) return true;
    if (minY < 9.9 && maxY > 4.2 && checkFloorBucket(2)) return true;
    if (maxY > 9.2 && checkFloorBucket(3)) return true;
    return false;
  }

  private collidesProbePoint(px: number, baseY: number, pz: number, r: number): boolean {
    const stairHit = this.findStairRampAt(px, baseY, pz, 0.06, 0.35);
    const py = stairHit ? stairHit.y : baseY;
    return this.collidesAt(px, py, pz, r);
  }

  public testCollidesAt(x: number, y: number, z: number, radius = SNAKE_RADIUS): boolean {
    return this.collidesAt(x, y, z, radius);
  }

  /**
   * Tests core body sphere PLUS 3 forward snout spheres matching GiantSnakeModel (HEAD_SCALE = 1.66)
   * so the protruding 2.22m skull and snout never penetrate walls, doorways, corners, or props.
   */
  public collidesHeadSnoutAt(x: number, y: number, z: number, yaw: number): boolean {
    if (this.collidesAt(x, y, z, SNAKE_RADIUS)) return true;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    if (this.collidesProbePoint(x + fx * 0.68, y, z + fz * 0.68, 0.46)) return true;
    if (this.collidesProbePoint(x + fx * 1.32, y, z + fz * 1.32, 0.36)) return true;
    if (this.collidesProbePoint(x + fx * 1.98, y, z + fz * 1.98, 0.25)) return true;
    return false;
  }

  private computeHeadYawClearanceBounds(dt: number): { maxPos: number; maxNeg: number } {
    if (!this.isObservedByPlayer) {
      this.yawBoundsScratch.maxPos = 0.48;
      this.yawBoundsScratch.maxNeg = 0.48;
      return this.yawBoundsScratch;
    }
    this.yawBoundsTimer += dt;
    if (this.yawBoundsTimer < 0.066) {
      return this.yawBoundsScratch;
    }
    this.yawBoundsTimer = 0;

    let maxPos = 0;
    for (const a of [0.12, 0.24, 0.36, 0.48]) {
      if (this.collidesHeadSnoutAt(this.position.x, this.position.y, this.position.z, this.yaw + a)) {
        break;
      }
      maxPos = a;
    }
    let maxNeg = 0;
    for (const a of [0.12, 0.24, 0.36, 0.48]) {
      if (this.collidesHeadSnoutAt(this.position.x, this.position.y, this.position.z, this.yaw - a)) {
        break;
      }
      maxNeg = a;
    }
    this.yawBoundsScratch.maxPos = maxPos;
    this.yawBoundsScratch.maxNeg = maxNeg;
    return this.yawBoundsScratch;
  }

  private resolveHeadWallClearance(dt: number, speed: number): void {
    if (!this.collidesHeadSnoutAt(this.position.x, this.position.y, this.position.z, this.yaw)) {
      return;
    }
    const maxPush = Math.min(0.28, Math.max(0.08, speed * dt * 1.8));
    // First try pulling gently backward along current heading, then 12 radial escape directions
    const backX = -Math.sin(this.yaw);
    const backZ = -Math.cos(this.yaw);
    for (const probeR of [0.12, 0.26, 0.44, 0.66, 0.90]) {
      const bx = this.position.x + backX * probeR;
      const bz = this.position.z + backZ * probeR;
      if (!this.collidesHeadSnoutAt(bx, this.position.y, bz, this.yaw)) {
        const moveDist = Math.min(probeR, maxPush);
        this.position.x += backX * moveDist;
        this.position.z += backZ * moveDist;
        return;
      }
    }
    for (const probeR of [0.14, 0.30, 0.50, 0.72]) {
      for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2;
        const sx = Math.sin(ang);
        const sz = Math.cos(ang);
        if (!this.collidesHeadSnoutAt(this.position.x + sx * probeR, this.position.y, this.position.z + sz * probeR, this.yaw)) {
          const moveDist = Math.min(probeR, maxPush);
          this.position.x += sx * moveDist;
          this.position.z += sz * moveDist;
          return;
        }
      }
    }
    if (this.collidesAt(this.position.x, this.position.y, this.position.z)) {
      for (const probeR of [0.12, 0.24, 0.36, 0.48]) {
        for (let k = 0; k < 12; k++) {
          const ang = (k / 12) * Math.PI * 2;
          const sx = Math.sin(ang);
          const sz = Math.cos(ang);
          if (!this.collidesAt(this.position.x + sx * probeR, this.position.y, this.position.z + sz * probeR)) {
            const moveDist = Math.min(probeR, maxPush);
            this.position.x += sx * moveDist;
            this.position.z += sz * moveDist;
            return;
          }
        }
      }
    }
  }

  private tryRotateYawSafely(targetYaw: number, t: number, maxPullback = 0.16): void {
    const nextYaw = this.lerpAngle(this.yaw, targetYaw, t);
    if (!this.collidesHeadSnoutAt(this.position.x, this.position.y, this.position.z, nextYaw)) {
      this.yaw = nextYaw;
      return;
    }

    // Try slight partial turn fractions before falling back to pulling head slightly back around a tight corner
    for (const frac of [0.6, 0.35, 0.15]) {
      const partialYaw = this.lerpAngle(this.yaw, nextYaw, frac);
      if (!this.collidesHeadSnoutAt(this.position.x, this.position.y, this.position.z, partialYaw)) {
        this.yaw = partialYaw;
        return;
      }
    }

    if (maxPullback > 0) {
      const bx = -Math.sin(nextYaw);
      const bz = -Math.cos(nextYaw);
      for (const pull of [maxPullback * 0.5, maxPullback]) {
        const px = this.position.x + bx * pull;
        const pz = this.position.z + bz * pull;
        if (!this.collidesHeadSnoutAt(px, this.position.y, pz, nextYaw)) {
          this.position.x = px;
          this.position.z = pz;
          this.yaw = nextYaw;
          return;
        }
      }
    }
  }

  /** Casts a snout-aware horizontal probe in yaw direction and returns hit fraction in [0..1]. */
  private probeClearFraction(yaw: number, maxRange: number): number {
    const sx = Math.sin(yaw);
    const sz = Math.cos(yaw);
    const steps = 6;
    for (let s = 1; s <= steps; s++) {
      const d = (s / steps) * maxRange;
      if (this.collidesAt(this.position.x + sx * d, this.position.y, this.position.z + sz * d)) {
        return (s - 1) / steps;
      }
    }
    // Also verify forward snout arc at shorter lead distances
    for (const lead of [0.35, 0.72]) {
      if (this.collidesHeadSnoutAt(this.position.x + sx * lead, this.position.y, this.position.z + sz * lead, yaw)) {
        return Math.min(0.45, lead / maxRange);
      }
    }
    return 1.0;
  }

  private steerToward(target: THREE.Vector3, speed: number, dt: number): boolean {
    const dx = target.x - this.position.x;
    const dz = target.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.04) {
      this.currentSlopePitch = THREE.MathUtils.damp(this.currentSlopePitch, 0, 8.0, dt);
      return true;
    }

    // 1. Gently de-penetrate head/snout and body if grazing a corner, rail, or freshly closed door (never teleports)
    this.resolveHeadWallClearance(dt, speed);

    const prevX = this.position.x;
    const prevY = this.position.y;
    const prevZ = this.position.z;

    let desiredYaw = Math.atan2(dx, dz);

    // 2. Multi-whisker forward obstacle avoidance extending 2.65m ahead for head+snout (skipped on narrow stair ramps)
    const onStairCorridor = this.isPositionOnStair(this.position.x, this.position.y, this.position.z);
    if (!onStairCorridor && dist > 1.2) {
      const centerClear = this.probeClearFraction(desiredYaw, 2.65);
      if (centerClear < 0.99) {
        const leftClear = this.probeClearFraction(desiredYaw + 0.56, 2.65);
        const rightClear = this.probeClearFraction(desiredYaw - 0.56, 2.65);
        const farLeft = this.probeClearFraction(desiredYaw + 1.05, 2.4);
        const farRight = this.probeClearFraction(desiredYaw - 1.05, 2.4);
        const leftScore = leftClear + farLeft * 0.65;
        const rightScore = rightClear + farRight * 0.65;
        if (leftScore > rightScore + 0.08) {
          desiredYaw += (1 - centerClear) * 0.85;
        } else if (rightScore > leftScore + 0.08) {
          desiredYaw -= (1 - centerClear) * 0.85;
        }
      }
    }

    this.tryRotateYawSafely(desiredYaw, 1 - Math.exp(-13.4 * dt), Math.min(0.18, speed * dt * 1.1));

    const step = Math.min(dist, speed * dt);
    const subSteps = Math.max(1, Math.min(4, Math.ceil(step / 0.16)));
    const subStepDist = step / subSteps;
    const vx = Math.sin(desiredYaw) * subStepDist;
    const vz = Math.cos(desiredYaw) * subStepDist;

    let movedAny = false;
    for (let s = 0; s < subSteps; s++) {
      let stepMoved = false;
      const candX = this.position.x + vx;
      if (!this.collidesHeadSnoutAt(candX, this.position.y, this.position.z, this.yaw)) {
        this.position.x = candX;
        stepMoved = true;
      }

      const candZ = this.position.z + vz;
      if (!this.collidesHeadSnoutAt(this.position.x, this.position.y, candZ, this.yaw)) {
        this.position.z = candZ;
        stepMoved = true;
      }

      // 3. Tangential slide fallback when diagonal or axis-locked against a wall/corner (keeping head clear)
      if (!stepMoved && subStepDist > 1e-4) {
        const slideAngles = [0.58, -0.58, 0.96, -0.96, 1.34, -1.34, 1.55, -1.55];
        for (const offsetAng of slideAngles) {
          const slideYaw = desiredYaw + offsetAng;
          const sx = this.position.x + Math.sin(slideYaw) * subStepDist * 0.85;
          const sz = this.position.z + Math.cos(slideYaw) * subStepDist * 0.85;
          if (!this.collidesHeadSnoutAt(sx, this.position.y, sz, this.yaw)) {
            this.position.x = sx;
            this.position.z = sz;
            stepMoved = true;
            break;
          }
        }
      }
      if (stepMoved) movedAny = true;
    }

    this.position.x = THREE.MathUtils.clamp(this.position.x, -69.1, 69.1);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -49.1, 49.2);

    // Exact stair ramp & floor elevation tracking (strict inner-rail bounds + vertical proximity check)
    const stairHit = this.findStairRampAt(this.position.x, this.position.y, this.position.z);
    let targetY = this.position.y;
    const onStair = stairHit !== null;
    if (stairHit) {
      targetY = stairHit.y;
    } else if (Math.abs(target.y - this.position.y) < 0.65) {
      targetY = target.y;
    } else {
      targetY = this.position.y >= 7.5 ? 10 : this.position.y >= 2.5 ? 5 : 0;
    }

    this.position.y = THREE.MathUtils.damp(this.position.y, targetY, onStair ? 26.0 : 16.0, dt);
    const dHoriz = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
    const dVert = this.position.y - prevY;
    const rawSlopePitch = onStair && dHoriz > 1e-4 ? -Math.atan2(dVert, dHoriz) : 0;
    this.currentSlopePitch = THREE.MathUtils.damp(this.currentSlopePitch, rawSlopePitch, 9.0, dt);

    return movedAny;
  }

  private isPositionOnStair(x: number, y: number, z: number): boolean {
    return this.findStairRampAt(x, y, z) !== null;
  }

  /**
   * Queues local hiding lockers, adjacent rooms, directional trail continuation, and stair exits
   * around the last known player position. Never drops back to passive patrol.
   */
  private startSearchAround(pos: THREE.Vector3, elapsed: number): void {
    this.state = 'search';
    this.searchQueue = [];
    this.activeLockerTarget = null;
    this.lockerInspectTimer = 0;
    this.localSearchActive = true;
    this.localSearchTimer = 5.0;

    const anchor = this.findNearestNode(pos);
    if (!anchor) {
      this.localSearchActive = false;
      this.pickNextHuntPath(elapsed);
      return;
    }

    const lockerCandidates: Array<{ step: SearchStep; score: number }> = [];
    for (const locker of this.lockers) {
      if (Math.abs(locker.exitPos.y - pos.y) > 2.2) continue;
      const d = Math.hypot(locker.exitPos.x - pos.x, locker.exitPos.z - pos.z);
      if (d < 16) {
        const nearestNode = this.findNearestNode(locker.exitPos);
        if (nearestNode) {
          lockerCandidates.push({
            step: { node: nearestNode, inspectLockerPos: locker.exitPos },
            score: d,
          });
        }
      }
    }
    lockerCandidates.sort((a, b) => a.score - b.score);
    for (let i = 0; i < Math.min(2, lockerCandidates.length); i++) {
      this.searchQueue.push(lockerCandidates[i].step);
    }

    const hasHeading = this.lastKnownDir.lengthSq() > 0.1;
    const roomCandidates: Array<{ node: NavNode; score: number }> = [];
    for (const n of this.allNavList) {
      if (n.id === anchor.id) continue;
      if (this.isNodeProtected(n)) continue;
      const dHoriz = Math.hypot(n.x - anchor.x, n.z - anchor.z);
      const sameFloor = n.floor === anchor.floor;
      const stairConnected =
        Math.abs(n.y - anchor.y) <= 5.5 &&
        (n.id.includes('stair') || anchor.neighbors.includes(n.id));
      if ((sameFloor && dHoriz > 2.0 && dHoriz < 24) || (stairConnected && dHoriz < 18)) {
        let weightedDist = n.isRoom ? dHoriz * 0.72 : dHoriz;
        if (hasHeading && dHoriz > 0.25) {
          const dirX = (n.x - anchor.x) / dHoriz;
          const dirZ = (n.z - anchor.z) / dHoriz;
          const align = dirX * this.lastKnownDir.x + dirZ * this.lastKnownDir.z;
          weightedDist -= align * 7.5;
        }
        roomCandidates.push({ node: n, score: weightedDist });
      }
    }
    roomCandidates.sort((a, b) => a.score - b.score);
    for (let i = 0; i < Math.min(3, roomCandidates.length); i++) {
      this.searchQueue.push({ node: roomCandidates[i].node });
    }

    this.advanceSearchQueue(elapsed);
  }

  public pickNextHuntPath(elapsed: number): void {
    this.state = 'search';
    const curFloor = this.getFloorAt(this.position.y);

    if (elapsed >= this.nextFloorSwitchAt || this.roomsSearchedOnFloor >= 3) {
      const otherFloors = ([1, 2, 3] as const).filter((f) => f !== this.patrolFloorTarget);
      this.patrolFloorTarget = otherFloors[Math.floor(Math.random() * otherFloors.length)];
      this.nextFloorSwitchAt = elapsed + 22 + Math.random() * 16;
      this.roomsSearchedOnFloor = 0;
    }

    const selectFromCandidates = (): boolean => {
      const scored: Array<{ node: NavNode; idx: number; score: number }> = [];
      for (let i = 0; i < this.allNavList.length; i++) {
        const n = this.allNavList[i];
        if (this.blockedUntilArr[i] > elapsed) continue;
        if (this.isNodeProtected(n)) continue;
        if (n.id.includes('stair') && !n.isRoom) continue;

        const dHoriz = Math.hypot(n.x - this.position.x, n.z - this.position.z);
        if (dHoriz < 4.5 && n.floor === curFloor) continue;

        const stale = elapsed - this.visitedTimesArr[i];

        let score = stale * 1.35;
        if (n.isRoom) score += 98;
        if (n.floor === this.patrolFloorTarget) {
          score += 145;
        } else if (n.floor !== curFloor && elapsed - this.floorEnteredAt > 24) {
          score += 95;
        }
        if (this.hasLastKnown) {
          const dKnown = Math.hypot(n.x - this.lastKnownPos.x, n.z - this.lastKnownPos.z);
          if (dKnown < 26 && stale > 12) {
            score += 34;
          }
        }
        score += Math.max(-18, 28 - dHoriz * 0.42);
        score += Math.random() * 28;

        scored.push({ node: n, idx: i, score });
      }

      scored.sort((a, b) => b.score - a.score);
      const poolCount = Math.min(5, scored.length);
      for (let i = 0; i < Math.min(12, scored.length); i++) {
        const entry = scored[i < poolCount ? Math.floor(Math.random() * poolCount) : i];
        if (this.planPathToNode(entry.node.id, elapsed)) {
          this.currentHuntGoalId = entry.node.id;
          return true;
        }
        this.blockedUntilArr[entry.idx] = elapsed + 16;
      }
      return false;
    };

    if (!selectFromCandidates()) {
      this.blockedUntilArr.fill(-1);
      selectFromCandidates();
    }
  }

  private findNearestNode(pos: THREE.Vector3, allowProtected = false): NavNode | null {
    // Fast scalar pass tracking top-4 geometric candidates, then run expensive wall-clearance check only on those 4
    let n0: NavNode | null = null; let d0 = Infinity;
    let n1: NavNode | null = null; let d1 = Infinity;
    let n2: NavNode | null = null; let d2 = Infinity;
    let n3: NavNode | null = null; let d3 = Infinity;

    for (let i = 0; i < this.allNavList.length; i++) {
      const n = this.allNavList[i];
      if (!allowProtected && this.isNodeProtected(n)) continue;
      const dy = Math.abs(n.y - pos.y);
      const horiz = Math.hypot(n.x - pos.x, n.z - pos.z);
      const d = horiz + dy * 4.5;
      if (d < d0) {
        d3 = d2; n3 = n2;
        d2 = d1; n2 = n1;
        d1 = d0; n1 = n0;
        d0 = d; n0 = n;
      } else if (d < d1) {
        d3 = d2; n3 = n2;
        d2 = d1; n2 = n1;
        d1 = d; n1 = n;
      } else if (d < d2) {
        d3 = d2; n3 = n2;
        d2 = d; n2 = n;
      } else if (d < d3) {
        d3 = d; n3 = n;
      }
    }

    let best: NavNode | null = n0;
    let bestScore = Infinity;
    const checkCand = (n: NavNode | null, baseD: number) => {
      if (!n) return;
      const dy = Math.abs(n.y - pos.y);
      const horiz = baseD - dy * 4.5;
      let score = baseD;
      if (dy < 1.4 && horiz > 1.2 && horiz < 24) {
        _targetVec.set(n.x, pos.y, n.z);
        if (!this.hasDirectClearance(pos, _targetVec)) {
          score += 9.5;
        }
      }
      if (score < bestScore) {
        bestScore = score;
        best = n;
      }
    };
    checkCand(n0, d0);
    checkCand(n1, d1);
    checkCand(n2, d2);
    checkCand(n3, d3);
    return best;
  }

  private planPathToPosition(targetPos: THREE.Vector3, elapsed: number): boolean {
    const goal = this.findNearestNode(targetPos, false);
    if (goal) {
      return this.planPathToNode(goal.id, elapsed);
    }
    return false;
  }

  private planPathToNode(goalId: string, elapsed: number): boolean {
    const start = this.findNearestNode(this.position, true);
    const goalIdx = this.nodeIndexMap.get(goalId);
    if (!start || goalIdx === undefined) return false;
    const startIdx = this.nodeIndexMap.get(start.id);
    if (startIdx === undefined) return false;

    const goal = this.allNavList[goalIdx];
    const stamp = ++this.astarStamp;
    if (stamp >= 0x7fffffff) {
      this.closedStamp.fill(0);
      this.openStamp.fill(0);
      this.astarStamp = 1;
    }

    const openStamp = this.openStamp;
    const closedStamp = this.closedStamp;
    const gArr = this.gScoreArr;
    const fArr = this.fScoreArr;
    const cameFrom = this.cameFromIdx;
    const heapIdx = this.heapIdx;
    const heapPos = this.heapPos;

    gArr[startIdx] = 0;
    fArr[startIdx] = Math.hypot(goal.x - start.x, goal.y - start.y, goal.z - start.z);
    cameFrom[startIdx] = -1;
    openStamp[startIdx] = stamp;

    let heapSize = 1;
    heapIdx[0] = startIdx;
    heapPos[startIdx] = 0;

    const siftUp = (pos: number) => {
      const node = heapIdx[pos];
      const nf = fArr[node];
      while (pos > 0) {
        const parent = (pos - 1) >> 1;
        const pNode = heapIdx[parent];
        if (nf >= fArr[pNode]) break;
        heapIdx[pos] = pNode;
        heapPos[pNode] = pos;
        pos = parent;
      }
      heapIdx[pos] = node;
      heapPos[node] = pos;
    };

    const siftDown = (pos: number) => {
      const node = heapIdx[pos];
      const nf = fArr[node];
      const half = heapSize >> 1;
      while (pos < half) {
        let child = (pos << 1) + 1;
        const right = child + 1;
        if (right < heapSize && fArr[heapIdx[right]] < fArr[heapIdx[child]]) {
          child = right;
        }
        const cNode = heapIdx[child];
        if (nf <= fArr[cNode]) break;
        heapIdx[pos] = cNode;
        heapPos[cNode] = pos;
        pos = child;
      }
      heapIdx[pos] = node;
      heapPos[node] = pos;
    };

    while (heapSize > 0) {
      const currentIdx = heapIdx[0];
      heapSize--;
      if (heapSize > 0) {
        const last = heapIdx[heapSize];
        heapIdx[0] = last;
        heapPos[last] = 0;
        siftDown(0);
      }
      openStamp[currentIdx] = 0;
      closedStamp[currentIdx] = stamp;

      if (currentIdx === goalIdx) {
        const result: NavNode[] = [];
        let cur = currentIdx;
        while (cur !== -1) {
          result.push(this.allNavList[cur]);
          cur = cameFrom[cur];
        }
        result.reverse();
        this.path = result;
        if (result.length >= 2) {
          const toStartX = result[0].x - this.position.x;
          const toStartY = result[0].y - this.position.y;
          const toStartZ = result[0].z - this.position.z;
          const segX = result[1].x - result[0].x;
          const segY = result[1].y - result[0].y;
          const segZ = result[1].z - result[0].z;
          const onStair = this.findStairRampAt(this.position.x, this.position.y, this.position.z) !== null;
          const sameLevel = Math.abs(result[0].y - this.position.y) < 1.5;
          const behind3D = toStartX * segX + toStartY * segY + toStartZ * segZ < 0;
          const behind2D = toStartX * segX + toStartZ * segZ < 0;
          this.pathIdx = (onStair ? behind3D : sameLevel && behind2D) ? 1 : 0;
        } else {
          this.pathIdx = 0;
        }
        return true;
      }

      const current = this.allNavList[currentIdx];
      const curG = gArr[currentIdx];
      const neighbors: Int32Array = this.navNeighborsIdx[currentIdx];

      for (let i = 0; i < neighbors.length; i++) {
        const nIdx = neighbors[i];
        if (closedStamp[nIdx] === stamp) continue;

        const neighbor = this.allNavList[nIdx];
        if (nIdx !== goalIdx && this.isNodeProtected(neighbor)) continue;
        const penalty = nIdx !== goalIdx && this.blockedUntilArr[nIdx] > elapsed ? 120 : 0;
        const stepCost =
          Math.hypot(neighbor.x - current.x, neighbor.y - current.y, neighbor.z - current.z) +
          penalty;
        const tentativeG = curG + stepCost;

        const isOpen = openStamp[nIdx] === stamp;
        if (!isOpen || tentativeG < gArr[nIdx]) {
          cameFrom[nIdx] = currentIdx;
          gArr[nIdx] = tentativeG;
          fArr[nIdx] =
            tentativeG + Math.hypot(goal.x - neighbor.x, goal.y - neighbor.y, goal.z - neighbor.z);
          if (!isOpen) {
            openStamp[nIdx] = stamp;
            heapIdx[heapSize] = nIdx;
            heapPos[nIdx] = heapSize;
            siftUp(heapSize);
            heapSize++;
          } else {
            siftUp(heapPos[nIdx]);
          }
        }
      }
    }
    return false;
  }

  private lerpAngle(a: number, b: number, t: number): number {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * Math.min(1, t);
  }
}
