import * as THREE from 'three';
import { HorrorAudio } from '../audio/horrorAudio';
import { ELEVATOR_SHAFT } from '../school/elevatorSystem';
import { BuiltSchool } from '../school/schoolBuilder';
import { AABBCollider, FLOOR_HEIGHT, SnakeAIState } from '../types';
import { ShadowWatcher } from './ShadowWatcher';

export type HorrorEventKind =
  | 'corridor_flicker'
  | 'corridor_cascading_blackout'
  | 'classroom_chair_fall'
  | 'phantom_footsteps'
  | 'red_omen_growl'
  | 'subtle_tremor'
  | 'building_tremor'
  | 'distant_door_creak'
  | 'ventilation_rattle'
  | 'distant_scream'
  | 'trapped_cry'
  | 'dark_breathing'
  | 'wall_scratching'
  | 'heavy_dragging'
  | 'classroom_noise'
  | 'falling_debris'
  | 'other_floor_footsteps'
  | 'corridor_whisper'
  | 'pipe_creak'
  | 'distant_thunder'
  | 'elevator_cable_creak';

export interface HorrorDirectorContext {
  playerPos: THREE.Vector3;
  playerYaw: number;
  playerFloor: 1 | 2 | 3;
  playerEyePos?: THREE.Vector3;
  cameraForward?: THREE.Vector3;
  shadowWatcher?: ShadowWatcher;
  snakePos: THREE.Vector3;
  snakeState: SnakeAIState;
  snakeSpeed: number;
  progressionTier?: 0 | 1 | 2 | 3;
  escapeCountdownUrgency?: number;
  isHiding: boolean;
  insideElevator: boolean;
  elevatorCabinVib: number;
  elevatorMoving: boolean;
  elevatorStalled: boolean;
  school: BuiltSchool;
  audio: HorrorAudio;
}

const SUPERNATURAL_DARK_DURATION = 10.0;
const SUPERNATURAL_RECOVER_DURATION = 1.4;
const SUPERNATURAL_SHAKE_DURATION = 5.0;
const KEY_STORM_DURATION = 5.0;

const WATCHER_MIN_PLAYER_DIST = 24.0;
const WATCHER_APPROACH_VANISH_DIST = 15.0;
const WATCHER_MIN_TELEPORT_SHIFT = 10.0;
const WATCHER_REAPPEAR_MIN_COOLDOWN = 0.65;
const WATCHER_REAPPEAR_MAX_COOLDOWN = 1.35;

// Strictly in front of the player's camera far down dark corridors/rooms (never behind or close)
const WATCHER_FOV_OFFSETS = [0, 0.10, -0.10, 0.22, -0.22, 0.35, -0.35];
const WATCHER_WIDE_OFFSETS = [0.48, -0.48, 0.64, -0.64];
const WATCHER_DISTANCES = [34.0, 42.0, 29.0, 48.0, 26.0, 54.0, 37.0];

const ALL_EVENTS: HorrorEventKind[] = [
  'corridor_flicker',
  'corridor_cascading_blackout',
  'classroom_chair_fall',
  'phantom_footsteps',
  'red_omen_growl',
  'subtle_tremor',
  'building_tremor',
  'distant_door_creak',
  'ventilation_rattle',
  'distant_scream',
  'trapped_cry',
  'dark_breathing',
  'wall_scratching',
  'heavy_dragging',
  'classroom_noise',
  'falling_debris',
  'other_floor_footsteps',
  'corridor_whisper',
  'pipe_creak',
  'distant_thunder',
  'elevator_cable_creak',
];

const _savedCamPos = new THREE.Vector3();
const _savedCamQuat = new THREE.Quaternion();
const _shakeEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _shakeQuat = new THREE.Quaternion();
const _rightVec = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _eventTarget = new THREE.Vector3();
const _lightOutPos = new THREE.Vector3();
const _chairOutPos = new THREE.Vector3();
const _watcherEyeFallback = new THREE.Vector3();
const _watcherSpawnOut = new THREE.Vector3();
const _sparkSpot = new THREE.Vector3();

export class HorrorDirector {
  private nextEventAt = 8.0;
  private nextDripAt = 3.2;
  private silenceHoldUntil = 0;
  private uniqueScreamPlayed = false;
  private recentEvents: HorrorEventKind[] = [];
  private impulseStrength = 0;
  private impulseDecayRate = 1.0;
  private nextSnakeSlamAt = 4.0;
  private camShakeApplied = false;

  // Supernatural Blackout, Three-Key Progression Events & Red Eyes state
  private blackoutPhase: 'idle' | 'dark' | 'recovering' = 'idle';
  private blackoutMode: 'idle_random' | 'key1' | 'key2' | 'key3' = 'idle_random';
  private blackoutDarkDuration = SUPERNATURAL_DARK_DURATION;
  private blackoutElapsed = 0;
  private blackoutShakeAmp = 0;
  private nextBlackoutAt = 38.0;
  private blackoutCueFlags = 0;
  private blackoutScreamPos1 = new THREE.Vector3();
  private blackoutScreamPos2 = new THREE.Vector3();
  private blackoutCatPos = new THREE.Vector3();
  private blackoutRunStart = new THREE.Vector3();
  private blackoutRunEnd = new THREE.Vector3();
  private key2BreathPos = new THREE.Vector3();
  private key2BangPos = new THREE.Vector3();

  private triggeredKeyStages = new Set<number>();
  private finalEscapeActive = false;
  private keyStormRemaining = 0;
  private keyStormElapsed = 0;
  private nextCountdownPulseAt = 0;
  private nextFinalHorrorBurstAt = 0;
  private finalBurstIdx = 0;

  private watcherPhase: 'hidden' | 'watching' | 'cooldown' = 'hidden';
  private watcherReappearAt = 0;
  private lastWatcherPos = new THREE.Vector3();
  private hasLastWatcherPos = false;
  private lastWatcherScale = 1.55;

  // Flat queued follow-up cue (zero timers/allocations; cleared on reset)
  private pendingCueKind: 'none' | 'blackout_bang' | 'phantom_step2' | 'chair_impact' = 'none';
  private pendingCueAt = 0;
  private pendingCuePos = new THREE.Vector3();

  public reset(): void {
    this.nextEventAt = 7.0 + Math.random() * 4.0;
    this.nextDripAt = 2.6 + Math.random() * 2.0;
    this.silenceHoldUntil = 0;
    this.uniqueScreamPlayed = false;
    this.recentEvents.length = 0;
    this.impulseStrength = 0;
    this.impulseDecayRate = 1.0;
    this.nextSnakeSlamAt = 4.0;
    this.camShakeApplied = false;
    this.pendingCueKind = 'none';
    this.pendingCueAt = 0;
    this.blackoutPhase = 'idle';
    this.blackoutMode = 'idle_random';
    this.blackoutDarkDuration = SUPERNATURAL_DARK_DURATION;
    this.blackoutElapsed = 0;
    this.blackoutShakeAmp = 0;
    this.nextBlackoutAt = 36.0 + Math.random() * 18.0;
    this.blackoutCueFlags = 0;
    this.triggeredKeyStages.clear();
    this.finalEscapeActive = false;
    this.keyStormRemaining = 0;
    this.keyStormElapsed = 0;
    this.nextCountdownPulseAt = 0;
    this.nextFinalHorrorBurstAt = 0;
    this.finalBurstIdx = 0;
    this.watcherPhase = 'hidden';
    this.watcherReappearAt = 0;
    this.hasLastWatcherPos = false;
    this.lastWatcherScale = 1.55;
  }

  public clearVibrations(): void {
    this.impulseStrength = 0;
    this.blackoutShakeAmp = 0;
    this.camShakeApplied = false;
  }

  public stopFinalEscapePhase(): void {
    this.finalEscapeActive = false;
    if (this.blackoutMode === 'key3') {
      this.blackoutPhase = 'idle';
      this.blackoutMode = 'idle_random';
      this.blackoutDarkDuration = SUPERNATURAL_DARK_DURATION;
      this.blackoutElapsed = 0;
      this.watcherPhase = 'hidden';
    }
    this.clearVibrations();
  }

  public isSupernaturalBlackoutActive(): boolean {
    return this.finalEscapeActive || this.blackoutPhase !== 'idle';
  }

  public getBlackoutPhase(): 'idle' | 'dark' | 'recovering' {
    return this.blackoutPhase;
  }

  public getBlackoutDuration(): number {
    return this.blackoutDarkDuration;
  }

  public getBlackoutElapsed(): number {
    return this.blackoutElapsed;
  }

  public isBlackoutShakeActive(): boolean {
    return this.blackoutPhase === 'dark' && this.blackoutElapsed < SUPERNATURAL_SHAKE_DURATION && this.blackoutShakeAmp > 0.005;
  }

  public getBlackoutFactor(): number {
    if (this.keyStormRemaining > 0) {
      // Keep partial base visibility while violent light flickering flashes all school lights
      return 0.42;
    }
    if (this.finalEscapeActive) return 0.88;
    if (this.blackoutPhase === 'idle') return 0;
    if (this.blackoutPhase === 'dark') return 1;
    const u = THREE.MathUtils.clamp(this.blackoutElapsed / SUPERNATURAL_RECOVER_DURATION, 0, 1);
    if (u >= 1) return 0;
    return 1 - THREE.MathUtils.smoothstep(u, 0, 1);
  }

  public getViolentFlickerFactor(): number {
    if (this.keyStormRemaining > 0) {
      return THREE.MathUtils.clamp(this.keyStormRemaining / 0.55, 0.25, 1.0);
    }
    if (this.finalEscapeActive) {
      return 0.35;
    }
    return 0;
  }

  public triggerKeyProgressionEvent(
    stage: 1 | 2 | 3,
    elapsed: number,
    ctx: HorrorDirectorContext
  ): boolean {
    if (this.triggeredKeyStages.has(stage)) return false;
    this.triggeredKeyStages.add(stage);

    this.pendingCueKind = 'none';
    this.blackoutPhase = 'dark';
    this.blackoutElapsed = 0;
    this.blackoutCueFlags = 0;
    this.nextBlackoutAt = elapsed + 95.0;

    const fwdX = ctx.cameraForward ? ctx.cameraForward.x : Math.sin(ctx.playerYaw);
    const fwdZ = ctx.cameraForward ? ctx.cameraForward.z : Math.cos(ctx.playerYaw);
    const rightX = -fwdZ;
    const rightZ = fwdX;
    _sparkSpot.set(
      THREE.MathUtils.clamp(ctx.playerPos.x + fwdX * 4.2, -66, 66),
      ctx.playerPos.y + 3.6,
      THREE.MathUtils.clamp(ctx.playerPos.z + fwdZ * 4.2, -46, 46)
    );

    const otherFloor: 1 | 2 | 3 =
      ctx.playerFloor === 1 ? 2 : ctx.playerFloor === 3 ? 2 : Math.random() < 0.5 ? 1 : 3;
    const altFloorY = (otherFloor - ctx.playerFloor) * FLOOR_HEIGHT + 1.4;
    const thirdFloor: 1 | 2 | 3 =
      ctx.playerFloor === 1 ? 3 : ctx.playerFloor === 3 ? 1 : otherFloor === 1 ? 3 : 1;
    const farFloorY = (thirdFloor - ctx.playerFloor) * FLOOR_HEIGHT + 1.4;

    // 5-second Terrifying Key Collection Event on EVERY key pickup:
    // violent light flicker + heavy breathing (inhale/exhale) + very far away scream + rapid footsteps beside player + intense 5s shake
    this.keyStormRemaining = KEY_STORM_DURATION;
    this.keyStormElapsed = 0;
    const veryFarScreamSpot = this.pickOffsetSpot(ctx.playerPos, 64, 88, farFloorY);
    _rightVec.set(rightX, 0, rightZ);
    _eventTarget.set(fwdX, 0, fwdZ);
    ctx.audio.playKeyCollectionHorrorSequence(ctx.playerPos, _rightVec, _eventTarget, veryFarScreamSpot);
    ctx.audio.playElectricalShortCircuit(_sparkSpot, 1.32);
    ctx.school.triggerSparkAt(_sparkSpot);
    ctx.school.triggerLightEventAt(_sparkSpot, 'flicker', KEY_STORM_DURATION, elapsed, _lightOutPos);

    if (stage === 1) {
      this.blackoutMode = 'key1';
      this.blackoutDarkDuration = 11.0;
      this.blackoutShakeAmp = 0.52;
      this.silenceHoldUntil = Math.max(this.silenceHoldUntil, elapsed + 13.0);

      ctx.shadowWatcher?.hide();
      this.hasLastWatcherPos = false;
      this.watcherPhase = 'cooldown';
      this.watcherReappearAt = KEY_STORM_DURATION + 0.5 + Math.random() * 1.1;

      this.blackoutScreamPos1.copy(this.pickOffsetSpot(ctx.playerPos, 28, 48, altFloorY));
      const runAngle = ctx.playerYaw + (Math.random() < 0.5 ? 1 : -1) * 0.95;
      const runMidX = THREE.MathUtils.clamp(ctx.playerPos.x + Math.sin(runAngle) * 14.5, -62, 62);
      const runMidZ = THREE.MathUtils.clamp(ctx.playerPos.z + Math.cos(runAngle) * 14.5, -42, 42);
      const runDirX = Math.cos(runAngle);
      const runDirZ = -Math.sin(runAngle);
      const runY = ctx.playerPos.y + 0.2;
      this.blackoutRunStart.set(
        THREE.MathUtils.clamp(runMidX - runDirX * 5.2, -65, 65),
        runY,
        THREE.MathUtils.clamp(runMidZ - runDirZ * 5.2, -45, 45)
      );
      this.blackoutRunEnd.set(
        THREE.MathUtils.clamp(runMidX + runDirX * 5.2, -65, 65),
        runY,
        THREE.MathUtils.clamp(runMidZ + runDirZ * 5.2, -45, 45)
      );
      this.blackoutCatPos.copy(this.pickOffsetSpot(ctx.playerPos, 22, 36, 0.6));
      this.blackoutScreamPos2.copy(
        this.pickOffsetSpot(ctx.playerPos, 35, 62, altFloorY, true, ctx.playerYaw)
      );
      return true;
    }

    if (stage === 2) {
      this.blackoutMode = 'key2';
      this.blackoutDarkDuration = 12.0;
      this.blackoutShakeAmp = 0.56;
      this.silenceHoldUntil = Math.max(this.silenceHoldUntil, elapsed + 14.5);

      ctx.school.triggerLightEventAt(_sparkSpot, 'corridor_red', 6.5, elapsed, _lightOutPos);
      ctx.audio.playDistantSerpentGrowl(ctx.snakePos, 0.98);

      ctx.shadowWatcher?.hide();
      this.hasLastWatcherPos = false;
      this.watcherPhase = 'cooldown';
      this.watcherReappearAt = KEY_STORM_DURATION + 0.4 + Math.random() * 0.9;

      this.blackoutScreamPos1.copy(
        this.pickOffsetSpot(ctx.playerPos, 30, 52, 1.4, true, ctx.playerYaw + 1.4)
      );
      const runAngle = ctx.playerYaw - (Math.random() < 0.5 ? 1.15 : -1.15);
      const runMidX = THREE.MathUtils.clamp(ctx.playerPos.x + Math.sin(runAngle) * 12.0, -62, 62);
      const runMidZ = THREE.MathUtils.clamp(ctx.playerPos.z + Math.cos(runAngle) * 12.0, -42, 42);
      const runDirX = Math.cos(runAngle);
      const runDirZ = -Math.sin(runAngle);
      const runY = ctx.playerPos.y + 0.2;
      this.blackoutRunStart.set(
        THREE.MathUtils.clamp(runMidX - runDirX * 6.0, -65, 65),
        runY,
        THREE.MathUtils.clamp(runMidZ - runDirZ * 6.0, -45, 45)
      );
      this.blackoutRunEnd.set(
        THREE.MathUtils.clamp(runMidX + runDirX * 6.0, -65, 65),
        runY,
        THREE.MathUtils.clamp(runMidZ + runDirZ * 6.0, -45, 45)
      );
      this.key2BreathPos.copy(
        this.pickOffsetSpot(ctx.playerPos, 3.8, 6.2, 1.35, true, ctx.playerYaw)
      );
      this.blackoutScreamPos2.copy(
        this.pickOffsetSpot(ctx.playerPos, 38, 66, farFloorY, false, ctx.playerYaw)
      );
      this.blackoutCatPos.copy(this.pickOffsetSpot(ctx.playerPos, 20, 34, altFloorY));
      this.key2BangPos.copy(
        this.pickOffsetSpot(ctx.playerPos, 11, 20, 1.2, true, ctx.playerYaw - 1.2)
      );
      return true;
    }

    // Stage 3: Final Deadly Escape Phase (5s Key Storm + Extreme Chase across all 3 floors)
    this.finalEscapeActive = true;
    this.blackoutMode = 'key3';
    this.blackoutDarkDuration = 999.0;
    this.blackoutShakeAmp = 0.62;
    this.silenceHoldUntil = elapsed + 999.0;
    this.nextCountdownPulseAt = elapsed + 1.0;
    this.nextFinalHorrorBurstAt = elapsed + 5.2;
    this.finalBurstIdx = 0;

    ctx.shadowWatcher?.hide();
    this.watcherPhase = 'hidden';

    ctx.school.triggerLightEventAt(_sparkSpot, 'corridor_red', 14.0, elapsed, _lightOutPos);
    ctx.audio.playFinalChaseHorn();
    ctx.audio.playSnakeHiss(1.28);

    this.blackoutScreamPos1.copy(this.pickOffsetSpot(ctx.playerPos, 28, 52, altFloorY));
    const runAngle = ctx.playerYaw + 0.9;
    const runMidX = THREE.MathUtils.clamp(ctx.playerPos.x + Math.sin(runAngle) * 13.0, -62, 62);
    const runMidZ = THREE.MathUtils.clamp(ctx.playerPos.z + Math.cos(runAngle) * 13.0, -42, 42);
    this.blackoutRunStart.set(
      THREE.MathUtils.clamp(runMidX - 5.5, -65, 65),
      ctx.playerPos.y + 0.2,
      THREE.MathUtils.clamp(runMidZ - 4.0, -45, 45)
    );
    this.blackoutRunEnd.set(
      THREE.MathUtils.clamp(runMidX + 5.5, -65, 65),
      ctx.playerPos.y + 0.2,
      THREE.MathUtils.clamp(runMidZ + 4.0, -45, 45)
    );
    this.blackoutScreamPos2.copy(
      this.pickOffsetSpot(ctx.playerPos, 35, 65, farFloorY, true, ctx.playerYaw)
    );
    return true;
  }

  public triggerSupernaturalBlackout(elapsed: number, ctx: HorrorDirectorContext): boolean {
    if (this.blackoutPhase !== 'idle' || this.finalEscapeActive) return false;

    this.blackoutPhase = 'dark';
    this.blackoutMode = 'idle_random';
    this.blackoutDarkDuration = SUPERNATURAL_DARK_DURATION;
    this.blackoutElapsed = 0;
    this.blackoutShakeAmp = 0.22;
    this.blackoutCueFlags = 0;
    this.nextBlackoutAt = elapsed + 78.0 + Math.random() * 42.0;
    this.pendingCueKind = 'none';
    this.hasLastWatcherPos = false;
    this.watcherPhase = 'cooldown';
    this.watcherReappearAt = 0.70 + Math.random() * 1.15;
    this.silenceHoldUntil = Math.max(
      this.silenceHoldUntil,
      elapsed + SUPERNATURAL_DARK_DURATION + SUPERNATURAL_RECOVER_DURATION + 2.5
    );

    // 0.0s: Realistic ceiling electrical short-circuit sound & spark synchronized with lights turning OFF
    const fwdX = ctx.cameraForward ? ctx.cameraForward.x : Math.sin(ctx.playerYaw);
    const fwdZ = ctx.cameraForward ? ctx.cameraForward.z : Math.cos(ctx.playerYaw);
    _sparkSpot.set(
      THREE.MathUtils.clamp(ctx.playerPos.x + fwdX * 4.2, -66, 66),
      ctx.playerPos.y + 3.6,
      THREE.MathUtils.clamp(ctx.playerPos.z + fwdZ * 4.2, -46, 46)
    );
    ctx.audio.playElectricalShortCircuit(_sparkSpot);
    ctx.school.triggerSparkAt(_sparkSpot);

    ctx.shadowWatcher?.hide();

    // Pre-pick distant spatialized coordinates for synchronized horror sounds during [0s, 10s]
    const otherFloor: 1 | 2 | 3 =
      ctx.playerFloor === 1 ? 2 : ctx.playerFloor === 3 ? 2 : Math.random() < 0.5 ? 1 : 3;
    const altFloorY = (otherFloor - ctx.playerFloor) * FLOOR_HEIGHT + 1.4;

    // 1) Distant human scream #1 (far corridor or adjacent floor)
    const screamYOff1 = Math.random() < 0.5 ? 1.4 : altFloorY;
    this.blackoutScreamPos1.copy(this.pickOffsetSpot(ctx.playerPos, 17, 32, screamYOff1));

    // 2) Spatially moving running footsteps (dash past/away along a distant corridor)
    const runAngle = ctx.playerYaw + (Math.random() < 0.5 ? 1 : -1) * (0.65 + Math.random() * 0.9);
    const runMidX = THREE.MathUtils.clamp(ctx.playerPos.x + Math.sin(runAngle) * 14.5, -62, 62);
    const runMidZ = THREE.MathUtils.clamp(ctx.playerPos.z + Math.cos(runAngle) * 14.5, -42, 42);
    const runDirX = Math.cos(runAngle);
    const runDirZ = -Math.sin(runAngle);
    const runY = ctx.playerPos.y + 0.2;
    this.blackoutRunStart.set(
      THREE.MathUtils.clamp(runMidX - runDirX * 5.2, -65, 65),
      runY,
      THREE.MathUtils.clamp(runMidZ - runDirZ * 5.2, -45, 45)
    );
    this.blackoutRunEnd.set(
      THREE.MathUtils.clamp(runMidX + runDirX * 5.2, -65, 65),
      runY,
      THREE.MathUtils.clamp(runMidZ + runDirZ * 5.2, -45, 45)
    );

    // 3) Distant abandoned-school cat cry
    const catYOff = Math.random() < 0.55 ? 0.6 : altFloorY;
    this.blackoutCatPos.copy(this.pickOffsetSpot(ctx.playerPos, 20, 34, catYOff));

    // 4) Distant human scream #2 (opposite quadrant / floor)
    this.blackoutScreamPos2.copy(this.pickOffsetSpot(ctx.playerPos, 16, 30, altFloorY, true, ctx.playerYaw));

    return true;
  }



  private hasClearSightLine(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    colliders: AABBCollider[]
  ): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.1) return true;

    const invDx = Math.abs(dx) > 1e-6 ? 1 / dx : 1e9;
    const invDy = Math.abs(dy) > 1e-6 ? 1 / dy : 1e9;
    const invDz = Math.abs(dz) > 1e-6 ? 1 / dz : 1e9;

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.active || !c.blocksSight) continue;
      // Ignore the hiding locker surrounding the player's eye origin so eyes remain visible through slats
      if (
        c.tag === 'locker' &&
        x0 >= c.minX - 0.15 &&
        x0 <= c.maxX + 0.15 &&
        z0 >= c.minZ - 0.15 &&
        z0 <= c.maxZ + 0.15
      ) {
        continue;
      }

      const t1 = (c.minX - x0) * invDx;
      const t2 = (c.maxX - x0) * invDx;
      const t3 = (c.minY - y0) * invDy;
      const t4 = (c.maxY - y0) * invDy;
      const t5 = (c.minZ - z0) * invDz;
      const t6 = (c.maxZ - z0) * invDz;

      const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4), Math.min(t5, t6));
      const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4), Math.max(t5, t6));
      if (tmax >= Math.max(0.02, tmin) && tmin <= 0.98) {
        return false;
      }
    }
    return true;
  }

  private hasFloorSupport(
    x: number,
    floorY: number,
    z: number,
    floorNum: 1 | 2 | 3,
    colliders: AABBCollider[]
  ): boolean {
    // Ground floor spans the full interior slab (-70..70, -50..50) minus shaft check handled separately
    if (floorNum === 1) {
      return Math.abs(x) <= 68.5 && Math.abs(z) <= 48.5;
    }
    const probe = 0.55;
    const offsets: Array<[number, number]> = [
      [0, 0],
      [probe, probe],
      [-probe, probe],
      [probe, -probe],
      [-probe, -probe],
    ];
    for (let p = 0; p < offsets.length; p++) {
      const px = x + offsets[p][0];
      const pz = z + offsets[p][1];
      let supported = false;
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (!c.active || c.tag !== 'floor') continue;
        if (Math.abs(c.maxY - floorY) > 0.25) continue;
        if (px >= c.minX && px <= c.maxX && pz >= c.minZ && pz <= c.maxZ) {
          supported = true;
          break;
        }
      }
      if (!supported) return false;
    }
    return true;
  }

  private isWatcherSpotClear(
    x: number,
    eyeCenterY: number,
    floorY: number,
    z: number,
    eyeScale: number,
    colliders: AABBCollider[],
    ctx: HorrorDirectorContext
  ): boolean {
    if (Math.abs(x) > 68.4 || Math.abs(z) > 48.4) return false;
    if (eyeCenterY < floorY + 1.15 || eyeCenterY > floorY + 3.1) return false;

    // Never hover inside the elevator shaft column
    if (
      x > ELEVATOR_SHAFT.minX - 0.9 &&
      x < ELEVATOR_SHAFT.maxX + 0.9 &&
      z > ELEVATOR_SHAFT.minZ - 0.9 &&
      z < ELEVATOR_SHAFT.maxZ + 0.9
    ) {
      return false;
    }

    // Never hover inside staircase ramp footprints touching this floor
    const stairs = ctx.school.stairs;
    if (stairs) {
      for (let i = 0; i < stairs.length; i++) {
        const st = stairs[i];
        if (floorY < st.bottomY - 0.5 || floorY > st.topY + 0.5) continue;
        if (
          x >= st.minX - 0.8 &&
          x <= st.maxX + 0.8 &&
          z >= st.minZ - 0.8 &&
          z <= st.maxZ + 0.8
        ) {
          return false;
        }
      }
    }

    // Strict 3D eye-pair bounding box check against walls, pillars, doors, ceilings & furniture
    const r = 0.68 * eyeScale + 0.22;
    const halfV = 0.30 * eyeScale + 0.14;
    const minY = eyeCenterY - halfV;
    const maxY = eyeCenterY + halfV;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.active || c.tag === 'floor') continue;
      if (
        x + r > c.minX &&
        x - r < c.maxX &&
        maxY > c.minY &&
        minY < c.maxY &&
        z + r > c.minZ &&
        z - r < c.maxZ
      ) {
        return false;
      }
    }
    return true;
  }

  private findWatcherSpawnPos(
    ctx: HorrorDirectorContext,
    out: THREE.Vector3,
    avoidPos?: THREE.Vector3
  ): boolean {
    const floorY = (ctx.playerFloor - 1) * FLOOR_HEIGHT;
    const eyePos =
      ctx.playerEyePos ??
      _watcherEyeFallback.set(ctx.playerPos.x, ctx.playerPos.y + 1.65, ctx.playerPos.z);
    const floorCols = ctx.school.collidersByFloor.get(ctx.playerFloor) ?? ctx.school.colliders;
    const baseYaw = ctx.cameraForward
      ? Math.atan2(ctx.cameraForward.x, ctx.cameraForward.z)
      : ctx.playerYaw;

    const minShift = avoidPos ? WATCHER_MIN_TELEPORT_SHIFT : 0;
    const trySearch = (angles: number[], shiftThreshold: number): boolean => {
      const angleJitter = (Math.random() - 0.5) * 0.08;
      const distStart = Math.floor(Math.random() * WATCHER_DISTANCES.length);

      for (let aIdx = 0; aIdx < angles.length; aIdx++) {
        const ang = baseYaw + angles[aIdx] + (aIdx === 0 ? 0 : angleJitter);
        const sinA = Math.sin(ang);
        const cosA = Math.cos(ang);
        // Perpendicular horizontal axis across the two eyeballs for dual-eye LOS clearance
        const rightX = cosA;
        const rightZ = -sinA;

        for (let step = 0; step < WATCHER_DISTANCES.length; step++) {
          const dist = WATCHER_DISTANCES[(distStart + step) % WATCHER_DISTANCES.length];
          if (dist < WATCHER_MIN_PLAYER_DIST) continue;

          const cx = ctx.playerPos.x + sinA * dist;
          const cz = ctx.playerPos.z + cosA * dist;
          // Scale up at far corridor distances (24m..54m) so both glowing red eyes remain clearly recognizable yet distant
          const scale =
            dist < 32.0
              ? 1.48 + Math.random() * 0.26
              : dist < 44.0
              ? 1.72 + Math.random() * 0.28
              : 1.96 + Math.random() * 0.30;
          const eyeCenterY = THREE.MathUtils.clamp(
            eyePos.y + (Math.random() - 0.30) * 0.55,
            floorY + 1.45,
            floorY + 2.85
          );

          if (avoidPos && shiftThreshold > 0) {
            const shift = Math.hypot(cx - avoidPos.x, cz - avoidPos.z);
            if (shift < shiftThreshold) continue;
          }

          if (!this.isWatcherSpotClear(cx, eyeCenterY, floorY, cz, scale, floorCols, ctx)) {
            continue;
          }

          // Clear sightlines to center and both left/right eyeball edges so eyes never clip wall corners
          const halfSpan = 0.38 * scale;
          if (
            !this.hasClearSightLine(eyePos.x, eyePos.y, eyePos.z, cx, eyeCenterY, cz, floorCols) ||
            !this.hasClearSightLine(
              eyePos.x,
              eyePos.y,
              eyePos.z,
              cx - rightX * halfSpan,
              eyeCenterY,
              cz - rightZ * halfSpan,
              floorCols
            ) ||
            !this.hasClearSightLine(
              eyePos.x,
              eyePos.y,
              eyePos.z,
              cx + rightX * halfSpan,
              eyeCenterY,
              cz + rightZ * halfSpan,
              floorCols
            )
          ) {
            continue;
          }

          this.lastWatcherScale = scale;
          out.set(cx, eyeCenterY, cz);
          return true;
        }
      }
      return false;
    };

    // Pass 1: Directly in front of camera + clear shift from last appearance
    if (trySearch(WATCHER_FOV_OFFSETS, minShift)) return true;
    // Pass 2: Slightly wider forward FOV cone (still clearly in front of camera)
    if (trySearch(WATCHER_WIDE_OFFSETS, minShift)) return true;
    // Pass 3 (tight rooms/hallways): relax teleport shift while remaining strictly in front of camera
    if (avoidPos) {
      if (trySearch(WATCHER_FOV_OFFSETS, 1.4)) return true;
      if (trySearch(WATCHER_WIDE_OFFSETS, 1.4)) return true;
    }
    return false;
  }

  public addVibrationImpulse(strength: number, duration = 0.9): void {
    const clamped = Math.max(0, Math.min(1.0, strength));
    if (clamped > this.impulseStrength) {
      this.impulseStrength = clamped;
    } else {
      this.impulseStrength = Math.min(1.0, this.impulseStrength + clamped * 0.45);
    }
    this.impulseDecayRate = Math.max(0.4, clamped / Math.max(0.25, duration));
  }

  public getStructuralVibration(
    insideElevator = false,
    elevatorCabinVib = 0,
    snakeProximity = 0
  ): number {
    const elevShare = insideElevator ? elevatorCabinVib * 0.55 : 0;
    const snakeShare = snakeProximity > 0.52 ? (snakeProximity - 0.52) * 0.25 : 0;
    return Math.min(1.0, Math.max(this.impulseStrength, this.blackoutShakeAmp, elevShare, snakeShare));
  }

  /**
   * Applies subtle, physically grounded camera tremor strictly during the render call
   * and restores exact camera transform afterwards so gameplay controls never drift.
   */
  public applyRenderShake(
    camera: THREE.PerspectiveCamera,
    elapsed: number,
    insideElevator: boolean,
    elevatorCabinVib: number,
    elevatorStalled: boolean,
    isSwallow: boolean
  ): void {
    if (isSwallow) {
      this.camShakeApplied = false;
      return;
    }

    const elevAmp = insideElevator
      ? elevatorCabinVib * (elevatorStalled ? 0.45 : 0.32)
      : 0;
    const amp = Math.max(this.impulseStrength, elevAmp, this.blackoutShakeAmp);
    if (amp <= 0.008) {
      this.camShakeApplied = false;
      return;
    }

    _savedCamPos.copy(camera.position);
    _savedCamQuat.copy(camera.quaternion);
    this.camShakeApplied = true;

    const posScale = 0.019 * amp;
    const rotScale = 0.0065 * amp;
    const dx = (Math.sin(elapsed * 33.7) * 0.65 + Math.cos(elapsed * 53.1) * 0.35) * posScale;
    const dy = (Math.cos(elapsed * 29.4) * 0.7 + Math.sin(elapsed * 47.9) * 0.3) * posScale;

    _rightVec.set(1, 0, 0).applyQuaternion(camera.quaternion);
    camera.position.addScaledVector(_rightVec, dx);
    camera.position.addScaledVector(_upVec, dy);

    _shakeEuler.set(
      Math.sin(elapsed * 24.3) * rotScale * 0.8,
      Math.cos(elapsed * 19.7) * rotScale * 0.55,
      Math.sin(elapsed * 31.1) * rotScale
    );
    _shakeQuat.setFromEuler(_shakeEuler);
    camera.quaternion.multiply(_shakeQuat);
  }

  public restoreRenderShake(camera: THREE.PerspectiveCamera): void {
    if (!this.camShakeApplied) return;
    camera.position.copy(_savedCamPos);
    camera.quaternion.copy(_savedCamQuat);
    this.camShakeApplied = false;
  }

  public update(dt: number, elapsed: number, ctx: HorrorDirectorContext): void {
    const safeDt = Math.min(dt, 0.05);

    if (this.impulseStrength > 0) {
      this.impulseStrength = Math.max(0, this.impulseStrength - this.impulseDecayRate * safeDt);
    }

    if (this.keyStormRemaining > 0) {
      this.keyStormRemaining = Math.max(0, this.keyStormRemaining - safeDt);
      this.keyStormElapsed += safeDt;
    }

    const eyePos =
      ctx.playerEyePos ??
      _watcherEyeFallback.set(ctx.playerPos.x, ctx.playerPos.y + 1.65, ctx.playerPos.z);

    const distToSnake = ctx.playerPos.distanceTo(ctx.snakePos);
    const tier = ctx.progressionTier ?? 0;

    // Key 3 Final Escape Phase: progressive escalation & strong proximity tremor
    if (this.finalEscapeActive) {
      this.blackoutPhase = 'dark';
      this.blackoutElapsed += safeDt;
      this.watcherPhase = 'hidden';
      if (ctx.shadowWatcher?.active) {
        ctx.shadowWatcher.hide();
      }
      const urgency = THREE.MathUtils.clamp(ctx.escapeCountdownUrgency ?? 0, 0, 1);

      // Full 5s key storm violent shake + strong proximity vibration as monsters close in
      let surgeShake = 0;
      if (this.keyStormRemaining > 0) {
        const rel = THREE.MathUtils.clamp(this.keyStormRemaining / 0.45, 0, 1);
        const burst = 0.78 + 0.22 * Math.sin(this.keyStormElapsed * 24.0);
        surgeShake = 0.56 * rel * burst;
      }
      const prox = distToSnake < 24 ? 1 - distToSnake / 24 : 0;
      const proxShake =
        prox > 0 ? (0.16 + 0.44 * prox * prox) * (0.78 + 0.22 * Math.sin(elapsed * 22.0)) : 0;
      this.blackoutShakeAmp = Math.max(surgeShake, proxShake);

      // Initial synchronized horror barrage on Key 3 pickup
      if (!(this.blackoutCueFlags & 1) && this.blackoutElapsed >= 0.45) {
        this.blackoutCueFlags |= 1;
        ctx.audio.playDistantScream(this.blackoutScreamPos1, 'unique_shriek', 1.45);
      }
      if (!(this.blackoutCueFlags & 2) && this.blackoutElapsed >= 1.65) {
        this.blackoutCueFlags |= 2;
        ctx.audio.playDistantRunningFootsteps(
          this.blackoutRunStart,
          this.blackoutRunEnd,
          10,
          0.18,
          1.38
        );
      }
      if (!(this.blackoutCueFlags & 4) && this.blackoutElapsed >= 3.1) {
        this.blackoutCueFlags |= 4;
        ctx.audio.playDistantScream(this.blackoutScreamPos2, 'trapped_cry', 1.38);
      }

      // Escalating countdown dread pulse (accelerates as countdown approaches 0)
      if (elapsed >= this.nextCountdownPulseAt) {
        ctx.audio.playCountdownPulse(urgency);
        this.nextCountdownPulseAt = elapsed + THREE.MathUtils.lerp(1.22, 0.38, urgency);
      }

      // Periodic escalating 3D corridor screams, footsteps, hisses, and red corridor pulses
      if (elapsed >= this.nextFinalHorrorBurstAt) {
        this.nextFinalHorrorBurstAt = elapsed + THREE.MathUtils.lerp(6.8, 3.6, urgency);
        const kind = this.finalBurstIdx % 4;
        this.finalBurstIdx++;
        if (kind === 0) {
          const spot = this.pickOffsetSpot(ctx.playerPos, 13, 27, 1.4, true, ctx.playerYaw);
          ctx.audio.playDistantScream(spot, 'unique_shriek', 1.2 + urgency * 0.35);
          ctx.school.triggerLightEventAt(spot, 'corridor_red', 4.5, elapsed, _lightOutPos);
        } else if (kind === 1) {
          ctx.audio.playSnakeHiss(0.9 + urgency * 0.45);
          ctx.audio.playDistantSerpentGrowl(ctx.snakePos, 0.9 + urgency * 0.35);
        } else if (kind === 2) {
          const runAng = ctx.playerYaw + (Math.random() < 0.5 ? 1.1 : -1.1);
          const rx = THREE.MathUtils.clamp(ctx.playerPos.x + Math.sin(runAng) * 11.5, -62, 62);
          const rz = THREE.MathUtils.clamp(ctx.playerPos.z + Math.cos(runAng) * 11.5, -42, 42);
          this.blackoutRunStart.set(rx - 4.5, ctx.playerPos.y + 0.2, rz - 4.5);
          this.blackoutRunEnd.set(rx + 4.5, ctx.playerPos.y + 0.2, rz + 4.5);
          ctx.audio.playDistantRunningFootsteps(
            this.blackoutRunStart,
            this.blackoutRunEnd,
            9,
            0.175,
            1.25 + urgency * 0.3
          );
        } else {
          const screamSpot = this.pickOffsetSpot(
            ctx.playerPos,
            12,
            24,
            ctx.playerFloor === 1 ? 5.0 : -5.0
          );
          ctx.audio.playDistantScream(screamSpot, 'trapped_cry', 1.2 + urgency * 0.3);
          const breathSpot = this.pickOffsetSpot(ctx.playerPos, 4.2, 7.0, 1.3, true, ctx.playerYaw);
          ctx.audio.playDarkBreathing(breathSpot, 1.2 + urgency * 0.25);
        }
      }
    } else if (this.blackoutPhase === 'dark') {
      // Strictly timed Key 1 / Key 2 / idle blackout timelines
      this.blackoutElapsed += safeDt;

      // Intense camera shake during the full 5.0-second Key Collection Storm (and 3s on random blackouts)
      let surgeShake = 0;
      if (this.keyStormRemaining > 0) {
        const atk = THREE.MathUtils.clamp(this.keyStormElapsed / 0.12, 0, 1);
        const rel = THREE.MathUtils.clamp(this.keyStormRemaining / 0.45, 0, 1);
        const pulse = 0.78 + 0.22 * Math.sin(this.keyStormElapsed * 22.0);
        const baseAmp = this.blackoutMode === 'key2' ? 0.56 : 0.50;
        surgeShake = baseAmp * atk * rel * pulse;
      } else if (this.blackoutMode === 'idle_random' && this.blackoutElapsed < 3.0) {
        const atk = THREE.MathUtils.clamp(this.blackoutElapsed / 0.14, 0, 1);
        const rel =
          this.blackoutElapsed > 2.2
            ? THREE.MathUtils.clamp((3.0 - this.blackoutElapsed) / 0.8, 0, 1)
            : 1.0;
        surgeShake = 0.26 * atk * rel * (0.82 + 0.18 * Math.sin(this.blackoutElapsed * 14.0));
      }
      const tier2Prox = tier === 2 && distToSnake < 20 ? 1 - distToSnake / 20 : 0;
      const tier2Shake =
        tier2Prox > 0
          ? (0.09 + 0.26 * tier2Prox * tier2Prox) * (0.82 + 0.18 * Math.sin(elapsed * 18.0))
          : 0;
      this.blackoutShakeAmp = Math.max(surgeShake, tier2Shake);

      if (this.blackoutMode === 'key2') {
        if (!(this.blackoutCueFlags & 1) && this.blackoutElapsed >= 0.45) {
          this.blackoutCueFlags |= 1;
          ctx.audio.playDistantScream(this.blackoutScreamPos1, 'unique_shriek', 1.38);
        }
        if (!(this.blackoutCueFlags & 2) && this.blackoutElapsed >= 1.70) {
          this.blackoutCueFlags |= 2;
          ctx.audio.playDistantRunningFootsteps(
            this.blackoutRunStart,
            this.blackoutRunEnd,
            10,
            0.185,
            1.32
          );
        }
        if (!(this.blackoutCueFlags & 4) && this.blackoutElapsed >= 3.30) {
          this.blackoutCueFlags |= 4;
          ctx.audio.playDarkBreathing(this.key2BreathPos, 1.35);
        }
        if (!(this.blackoutCueFlags & 8) && this.blackoutElapsed >= 4.75) {
          this.blackoutCueFlags |= 8;
          ctx.audio.playDistantScream(this.blackoutScreamPos2, 'trapped_cry', 1.35);
        }
        if (!(this.blackoutCueFlags & 16) && this.blackoutElapsed >= 6.55) {
          this.blackoutCueFlags |= 16;
          ctx.audio.playDistantCatCry(this.blackoutCatPos, 1.18);
        }
        if (!(this.blackoutCueFlags & 32) && this.blackoutElapsed >= 8.30) {
          this.blackoutCueFlags |= 32;
          ctx.audio.playDistantMetallicBang(this.key2BangPos, 0.96);
          ctx.audio.playSnakeHiss(0.95);
        }
      } else {
        // Key 1 & idle 10s event
        if (!(this.blackoutCueFlags & 1) && this.blackoutElapsed >= 0.85) {
          this.blackoutCueFlags |= 1;
          ctx.audio.playDistantScream(this.blackoutScreamPos1, 'unique_shriek');
        }
        if (!(this.blackoutCueFlags & 2) && this.blackoutElapsed >= 2.75) {
          this.blackoutCueFlags |= 2;
          ctx.audio.playDistantRunningFootsteps(this.blackoutRunStart, this.blackoutRunEnd, 8, 0.24);
        }
        if (!(this.blackoutCueFlags & 4) && this.blackoutElapsed >= 5.15) {
          this.blackoutCueFlags |= 4;
          ctx.audio.playDistantCatCry(this.blackoutCatPos, 0.86);
        }
        if (!(this.blackoutCueFlags & 8) && this.blackoutElapsed >= 7.05) {
          this.blackoutCueFlags |= 8;
          ctx.audio.playDistantScream(this.blackoutScreamPos2, 'trapped_cry');
        }
      }

      // Strictly synchronized with blackout 'dark' state only: watch from distance -> vanish on approach -> relocate
      if (ctx.shadowWatcher) {
        if (this.watcherPhase === 'watching' && ctx.shadowWatcher.active) {
          const dx = ctx.shadowWatcher.position.x - eyePos.x;
          const dy = ctx.shadowWatcher.position.y - eyePos.y;
          const dz = ctx.shadowWatcher.position.z - eyePos.z;
          const horizDist = Math.hypot(dx, dz);
          const dist3d = Math.hypot(dx, dy, dz);

          if (horizDist < WATCHER_APPROACH_VANISH_DIST && dist3d < WATCHER_APPROACH_VANISH_DIST + 1.2) {
            this.lastWatcherPos.copy(ctx.shadowWatcher.position);
            this.hasLastWatcherPos = true;
            ctx.shadowWatcher.hide();
            this.watcherPhase = 'cooldown';
            this.watcherReappearAt =
              this.blackoutElapsed +
              WATCHER_REAPPEAR_MIN_COOLDOWN +
              Math.random() * (WATCHER_REAPPEAR_MAX_COOLDOWN - WATCHER_REAPPEAR_MIN_COOLDOWN);
          } else {
            ctx.shadowWatcher.update(
              safeDt,
              elapsed,
              ctx.playerPos,
              eyePos,
              this.blackoutElapsed,
              this.blackoutDarkDuration
            );
          }
        } else if (
          this.watcherPhase === 'cooldown' &&
          this.blackoutElapsed >= this.watcherReappearAt &&
          this.blackoutElapsed < this.blackoutDarkDuration - 1.35
        ) {
          const avoid = this.hasLastWatcherPos ? this.lastWatcherPos : undefined;
          if (this.findWatcherSpawnPos(ctx, _watcherSpawnOut, avoid)) {
            ctx.shadowWatcher.showAt(
              _watcherSpawnOut,
              ctx.playerPos,
              eyePos,
              this.lastWatcherScale,
              this.blackoutDarkDuration
            );
            this.lastWatcherPos.copy(_watcherSpawnOut);
            this.hasLastWatcherPos = true;
            this.watcherPhase = 'watching';
          } else {
            this.watcherReappearAt = this.blackoutElapsed + 0.35;
          }
        }
      }

      // Exact blackout duration mark: immediately hide watcher, stop surge shake, restore lights smoothly
      if (this.blackoutElapsed >= this.blackoutDarkDuration) {
        this.blackoutPhase = 'recovering';
        this.blackoutElapsed = 0;
        this.blackoutShakeAmp = 0;
        this.watcherPhase = 'hidden';
        ctx.shadowWatcher?.hide();
        ctx.audio.playElectricalPowerRestore(ctx.playerPos);
      }
    } else if (this.blackoutPhase === 'recovering') {
      this.blackoutElapsed += safeDt;
      this.blackoutShakeAmp = 0;
      this.watcherPhase = 'hidden';
      if (ctx.shadowWatcher?.active) {
        ctx.shadowWatcher.hide();
      }
      if (this.blackoutElapsed >= SUPERNATURAL_RECOVER_DURATION) {
        this.blackoutPhase = 'idle';
        this.blackoutMode = 'idle_random';
        this.blackoutElapsed = 0;
        ctx.shadowWatcher?.hide();
      }
    } else {
      // Lights are ON: strictly ensure red eyes stay completely hidden
      this.watcherPhase = 'hidden';
      if (ctx.shadowWatcher?.active) {
        ctx.shadowWatcher.hide();
      }

      // Tier 2 continuous controlled snake-approach vibration even after blackout lights recover
      if (tier === 2 && distToSnake < 20) {
        const prox = 1 - distToSnake / 20;
        this.blackoutShakeAmp =
          (0.08 + 0.26 * prox * prox) * (0.82 + 0.18 * Math.sin(elapsed * 18.0));
      } else {
        this.blackoutShakeAmp = 0;
      }

      if (
        elapsed >= this.nextBlackoutAt &&
        !ctx.insideElevator &&
        !ctx.elevatorMoving &&
        ctx.snakeState !== 'swallow'
      ) {
        this.triggerSupernaturalBlackout(elapsed, ctx);
      }
    }

    // Subtle heavy structural tremor when the giant serpent coils/lunges nearby
    // (Suppressed during idle/key1 blackout after 3s so Key 1 respects strict 3s shake)
    if (
      this.blackoutPhase !== 'dark' &&
      !this.finalEscapeActive &&
      ctx.snakeState === 'chase' &&
      distToSnake < 16 &&
      ctx.snakeSpeed > 3.2 &&
      elapsed >= this.nextSnakeSlamAt
    ) {
      this.nextSnakeSlamAt = elapsed + 2.4 + Math.random() * 1.8;
      const prox = Math.max(0.18, 1 - distToSnake / 16);
      this.addVibrationImpulse(0.32 * prox, 0.55);
    }

    // Resolve delayed chained audio/impact cue (Event A blackout bang, Event B floor thud, Event C closer step)
    if (this.pendingCueKind !== 'none' && elapsed >= this.pendingCueAt) {
      const cue = this.pendingCueKind;
      this.pendingCueKind = 'none';
      if (cue === 'blackout_bang') {
        ctx.audio.playDistantMetallicBang(this.pendingCuePos, 0.88);
        this.addVibrationImpulse(0.28, 0.65);
        this.silenceHoldUntil = Math.max(this.silenceHoldUntil, elapsed + 4.8);
      } else if (cue === 'phantom_step2') {
        ctx.audio.playDistantFootsteps(this.pendingCuePos, 3);
      } else if (cue === 'chair_impact') {
        ctx.audio.playFallingObjectImpact(this.pendingCuePos, true);
        this.addVibrationImpulse(0.18, 0.35);
      }
    }

    // Subtle localized water drip sound when player is near a leaky broken ceiling puddle (paused during tense silence)
    if (
      this.blackoutPhase === 'idle' &&
      elapsed >= this.nextDripAt &&
      elapsed >= this.silenceHoldUntil
    ) {
      this.nextDripAt = elapsed + 2.2 + Math.random() * 2.4;
      const drip = this.findNearestWithin(ctx.playerPos, ctx.school.dripPositions, 16.0);
      if (drip) {
        ctx.audio.playWaterDrip(drip);
      }
    }

    if (
      this.blackoutPhase === 'idle' &&
      elapsed >= this.nextEventAt &&
      elapsed >= this.silenceHoldUntil
    ) {
      const triggered = this.triggerRandomEvent(elapsed, ctx);
      const baseGap =
        triggered === 'building_tremor'
          ? 14.0
          : ctx.insideElevator || ctx.isHiding
          ? 8.5
          : 9.8;
      this.nextEventAt = elapsed + baseGap + Math.random() * 8.5;
    }
  }

  public playStallSilenceCue(
    cabinY: number,
    snakePos: THREE.Vector3,
    audio: HorrorAudio
  ): void {
    const roll = Math.random();
    if (roll < 0.34) {
      audio.playDistantSerpentGrowl(snakePos, 0.9);
      this.addVibrationImpulse(0.22, 0.65);
    } else if (roll < 0.68) {
      const nearestFloorY = Math.round(cabinY / FLOOR_HEIGHT) * FLOOR_HEIGHT;
      _eventTarget.set(
        ELEVATOR_SHAFT.centerX + (Math.random() < 0.5 ? -3.5 : 3.5),
        nearestFloorY + 0.2,
        ELEVATOR_SHAFT.frontZ + 3.0
      );
      audio.playDistantFootsteps(_eventTarget, 5);
    } else {
      _eventTarget.set(
        ELEVATOR_SHAFT.centerX + (Math.random() - 0.5) * 3.0,
        Math.min(13.5, cabinY + 4.5),
        ELEVATOR_SHAFT.centerZ - 1.5
      );
      audio.playDistantMetallicBang(_eventTarget, 0.85);
      this.addVibrationImpulse(0.32, 0.7);
    }
  }

  public isPostImpactSilenceActive(elapsed: number): boolean {
    return elapsed < this.silenceHoldUntil;
  }

  public triggerRandomEvent(elapsed: number, ctx: HorrorDirectorContext): HorrorEventKind {
    const distToSnake = ctx.playerPos.distanceTo(ctx.snakePos);
    const distToShaft = Math.hypot(
      ctx.playerPos.x - ELEVATOR_SHAFT.centerX,
      ctx.playerPos.z - ELEVATOR_SHAFT.centerZ
    );
    const nearWindow =
      this.findNearestWithin(ctx.playerPos, ctx.school.brokenWindowPositions, 26.0) !== null ||
      (Math.abs(ctx.playerPos.x) < 15.5 && ctx.playerPos.z < -19.5);

    const eligible = ALL_EVENTS.filter((ev) => {
      if (ev === 'distant_scream' && this.uniqueScreamPlayed) return false;
      if (this.recentEvents.includes(ev)) return false;
      if (ev === 'red_omen_growl' && distToSnake < 15.0) return false;
      if (ev === 'elevator_cable_creak' && (ctx.insideElevator || distToShaft > 28.0)) return false;
      if (ev === 'distant_thunder' && !nearWindow) return false;
      return true;
    });

    const fallbackPool = this.uniqueScreamPlayed
      ? ALL_EVENTS.filter((ev) => ev !== 'distant_scream')
      : ALL_EVENTS;
    const pool = eligible.length > 0 ? eligible : fallbackPool;
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    this.recentEvents.push(chosen);
    if (this.recentEvents.length > 8) {
      this.recentEvents.shift();
    }

    this.executeEvent(chosen, elapsed, ctx);
    return chosen;
  }

  private findNearestWithin(
    origin: THREE.Vector3,
    candidates: THREE.Vector3[],
    maxDist: number
  ): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (Math.abs(c.y - origin.y) > 4.2) continue;
      const dx = c.x - origin.x;
      const dz = c.z - origin.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = c;
      }
    }
    return best;
  }

  private pickOffsetSpot(
    playerPos: THREE.Vector3,
    minDist: number,
    maxDist: number,
    yOffset = 0,
    behindBias = false,
    playerYaw = 0
  ): THREE.Vector3 {
    const r = minDist + Math.random() * (maxDist - minDist);
    let ang = Math.random() * Math.PI * 2;
    if (behindBias) {
      const backYaw = playerYaw + Math.PI;
      ang = backYaw + (Math.random() - 0.5) * 1.5;
    }
    const x = THREE.MathUtils.clamp(playerPos.x + Math.sin(ang) * r, -64, 64);
    const z = THREE.MathUtils.clamp(playerPos.z + Math.cos(ang) * r, -42, 42);
    const y = THREE.MathUtils.clamp(playerPos.y + yOffset, 0.2, 13.8);
    return _eventTarget.set(x, y, z);
  }

  private executeEvent(
    kind: HorrorEventKind,
    elapsed: number,
    ctx: HorrorDirectorContext
  ): void {
    const { playerPos, playerYaw, playerFloor, snakePos, school, audio } = ctx;

    switch (kind) {
      case 'corridor_flicker': {
        this.pickOffsetSpot(playerPos, 7, 20, 2.2);
        const litPos = school.triggerLightEventAt(
          _eventTarget,
          'flicker',
          2.6 + Math.random() * 1.8,
          elapsed,
          _lightOutPos
        );
        if (litPos) {
          audio.playElectricalBuzz(litPos, false);
        }
        break;
      }

      // EVENT A: Corridor lights flicker, cut out sequentially, spark, then distant metallic bang
      case 'corridor_cascading_blackout': {
        this.pickOffsetSpot(playerPos, 6, 18, 2.2);
        const litPos = school.triggerLightEventAt(
          _eventTarget,
          'cascade_blackout',
          4.2 + Math.random() * 2.0,
          elapsed,
          _lightOutPos
        );
        if (litPos) {
          audio.playElectricalBuzz(litPos, true);
          this.pendingCueKind = 'blackout_bang';
          this.pendingCueAt = elapsed + 1.15;
          this.pendingCuePos.set(
            THREE.MathUtils.clamp(litPos.x + (Math.random() - 0.5) * 16, -64, 64),
            litPos.y - 1.5,
            THREE.MathUtils.clamp(litPos.z + (Math.random() - 0.5) * 14, -44, 44)
          );
        }
        break;
      }

      // EVENT B: Physical chair tips over inside empty classroom behind player with real impact audio
      case 'classroom_chair_fall': {
        const fallen = school.triggerNearbyChairFall(playerPos, _chairOutPos);
        if (fallen) {
          this.pendingCueKind = 'chair_impact';
          this.pendingCueAt = elapsed + 0.16;
          this.pendingCuePos.copy(fallen);
        } else {
          const fallback = this.pickOffsetSpot(playerPos, 10, 22, 0.8, true, playerYaw);
          audio.playFallingObjectImpact(fallback, true);
        }
        break;
      }

      // EVENT C: Slow footsteps approaching from behind / down corridor -> turn around -> nobody there
      case 'phantom_footsteps': {
        const startSpot = this.pickOffsetSpot(playerPos, 11, 17, 0.2, true, playerYaw);
        audio.playDistantFootsteps(startSpot, 4);
        this.pendingCueKind = 'phantom_step2';
        this.pendingCueAt = elapsed + 2.05;
        this.pendingCuePos.lerpVectors(startSpot, playerPos, 0.45);
        break;
      }

      // EVENT D: Corridor lights briefly shift emergency red + distant serpent growl
      case 'red_omen_growl': {
        this.pickOffsetSpot(playerPos, 7, 19, 2.2);
        const litPos = school.triggerLightEventAt(
          _eventTarget,
          'corridor_red',
          4.6 + Math.random() * 1.8,
          elapsed,
          _lightOutPos
        );
        if (litPos) {
          audio.playElectricalBuzz(litPos, false);
        }
        audio.playDistantSerpentGrowl(snakePos, 0.92);
        this.addVibrationImpulse(0.30, 0.85);
        break;
      }

      // Occasional subtle building vibration (lights & cables gently sway without heavy impact)
      case 'subtle_tremor': {
        const pos = this.pickOffsetSpot(playerPos, 12, 24, 1.5);
        audio.playPipeCreak(pos);
        this.addVibrationImpulse(0.24, 0.78);
        break;
      }

      // EVENT E: Sudden powerful short building tremor + wall impact, falling ceiling debris, flicker, and tense silence
      case 'building_tremor': {
        const floorShift =
          playerFloor === 1 ? (Math.random() < 0.5 ? 0 : 5.0) : playerFloor === 3 ? -5.0 : Math.random() < 0.5 ? 5.0 : -5.0;
        const pos = this.pickOffsetSpot(playerPos, 9, 19, floorShift + 1.0);
        audio.playWallHeavyImpact(pos, 0.96);
        audio.playUnnaturalGroan(pos);
        const debrisSpot = this.pickOffsetSpot(playerPos, 5.5, 11.5, 0.5);
        school.triggerDebrisFallAt(debrisSpot);
        audio.playDistantFallingDebris(debrisSpot);
        school.triggerLightEventAt(debrisSpot, 'flicker', 2.4, elapsed, _lightOutPos);
        this.addVibrationImpulse(0.72, 1.15);
        this.silenceHoldUntil = Math.max(this.silenceHoldUntil, elapsed + 6.5);
        break;
      }

      // EVENT F: Distant door creak slowly opening or slamming
      case 'distant_door_creak': {
        const pos = this.pickOffsetSpot(playerPos, 12, 26, 1.0);
        audio.playDistantDoorCreak(pos, Math.random() < 0.42);
        break;
      }

      case 'ventilation_rattle': {
        const vent = this.findNearestWithin(playerPos, school.ventPositions, 26.0);
        if (vent) {
          audio.playVentilationNoise(vent);
        } else {
          const fallback = this.pickOffsetSpot(playerPos, 8, 18, 3.2);
          audio.playVentilationNoise(fallback);
        }
        break;
      }

      // One-time chilling echoing human shriek per run
      case 'distant_scream': {
        const otherFloor: 1 | 2 | 3 =
          playerFloor === 1 ? 2 : playerFloor === 3 ? 2 : Math.random() < 0.5 ? 1 : 3;
        const yOff = (otherFloor - playerFloor) * FLOOR_HEIGHT + 1.4;
        const pos = this.pickOffsetSpot(playerPos, 18, 38, yOff);
        audio.playDistantScream(pos, 'unique_shriek');
        this.uniqueScreamPlayed = true;
        this.silenceHoldUntil = Math.max(this.silenceHoldUntil, elapsed + 4.5);
        break;
      }

      // Trapped desperate voice cries or muffled pleas behind walls/closed rooms
      case 'trapped_cry': {
        const yOff = Math.random() < 0.65 ? 1.3 : (playerFloor === 1 ? 5.0 : -5.0) + 1.3;
        const pos = this.pickOffsetSpot(playerPos, 13, 28, yOff);
        audio.playDistantScream(pos, Math.random() < 0.55 ? 'trapped_cry' : 'muffled_plea');
        break;
      }

      case 'dark_breathing': {
        const pos = this.pickOffsetSpot(playerPos, 3.6, 6.8, 1.35, true, playerYaw);
        audio.playDarkBreathing(pos);
        break;
      }

      case 'wall_scratching': {
        const pos = this.pickOffsetSpot(playerPos, 6.5, 14.0, 1.4, true, playerYaw);
        audio.playScratchingSound(pos);
        break;
      }

      case 'heavy_dragging': {
        const yOff = Math.random() < 0.55 ? 0.2 : (playerFloor === 3 ? -5.0 : 5.0) + 0.2;
        const pos = this.pickOffsetSpot(playerPos, 9.5, 22.0, yOff, true, playerYaw);
        audio.playDraggingSound(pos);
        break;
      }

      case 'classroom_noise': {
        const pos = this.pickOffsetSpot(playerPos, 9.0, 20.0, 0.5);
        audio.playClassroomNoise(pos);
        break;
      }

      case 'falling_debris': {
        const debrisSpot = this.pickOffsetSpot(playerPos, 5.0, 13.0, 0.5);
        school.triggerDebrisFallAt(debrisSpot);
        audio.playDistantFallingDebris(debrisSpot);
        this.addVibrationImpulse(0.22, 0.45);
        break;
      }

      case 'other_floor_footsteps': {
        const otherFloor: 1 | 2 | 3 =
          playerFloor === 1 ? 2 : playerFloor === 3 ? 2 : Math.random() < 0.5 ? 1 : 3;
        const yOff = (otherFloor - playerFloor) * FLOOR_HEIGHT + 0.3;
        const pos = this.pickOffsetSpot(playerPos, 10, 24, yOff);
        audio.playDistantFootsteps(pos, 5 + Math.floor(Math.random() * 3));
        break;
      }

      case 'corridor_whisper': {
        const pos = this.pickOffsetSpot(playerPos, 7.5, 16.0, 1.25, true, playerYaw);
        audio.playCorridorWhisper(pos);
        break;
      }

      case 'pipe_creak': {
        const pos = this.pickOffsetSpot(playerPos, 8, 20, 3.1);
        audio.playPipeCreak(pos);
        break;
      }

      case 'distant_thunder': {
        const win = this.findNearestWithin(playerPos, school.brokenWindowPositions, 32.0);
        audio.playDistantThunder(win ?? undefined);
        this.addVibrationImpulse(0.22, 0.9);
        break;
      }

      case 'elevator_cable_creak': {
        _eventTarget.set(
          ELEVATOR_SHAFT.centerX,
          school.elevator.cabinY + 2.4,
          ELEVATOR_SHAFT.centerZ
        );
        audio.playElevatorCableCreak(_eventTarget, 0.78);
        break;
      }
    }
  }
}
