import * as THREE from 'three';
import { HorrorAudio } from '../audio/horrorAudio';
import { SnakeAIController } from '../snake/snakeAI';
import { GiantSnakeModel, SnakeCinematicPose } from '../snake/snakeModel';
import { AABBCollider, CaptureCinematicPhase, GraphicsQuality, StairRamp } from '../types';

export interface CaptureCinematicStartParams {
  snakeAI: SnakeAIController;
  snakeModel: GiantSnakeModel;
  playerCamera: THREE.PerspectiveCamera;
  playerPos: THREE.Vector3;
  playerFloorY: number;
  flashlight: THREE.SpotLight;
  flashlightTarget: THREE.Object3D;
  colliders: AABBCollider[];
  stairs: StairRamp[];
  audio: HorrorAudio;
  onComplete: () => void;
}

const PHASE1_END = 0.80;
const PHASE2_END = 2.70;
const PHASE3_END = 3.55;
const PHASE4_END = 4.90;
const TOTAL_DURATION = 5.30;

const _up = new THREE.Vector3(0, 1, 0);
const _rollAxis = new THREE.Vector3(0, 0, 1);
const _rollQuat = new THREE.Quaternion();
const _mouthPos = new THREE.Vector3();
const _gulletPos = new THREE.Vector3();
const _skullPos = new THREE.Vector3();
const _headFwd = new THREE.Vector3();
const _headRight = new THREE.Vector3();
const _headUp = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _standoffTop = new THREE.Vector3();
const _closeupApex = new THREE.Vector3();
const _mawEntry = new THREE.Vector3();
const _throatDeep = new THREE.Vector3();
const _testCamPos = new THREE.Vector3();
const _rayDir = new THREE.Vector3();

/**
 * Standalone 5-phase cinematic snake capture controller.
 * Manages its own dedicated camera, shader-stable lighting rig, wall/ceiling clearance solver,
 * synchronized HorrorAudio cues, and GiantSnakeModel articulation via applyCinematicPose().
 */
export class SnakeCaptureCinematic {
  public readonly camera: THREE.PerspectiveCamera;

  private readonly keyLight: THREE.PointLight;
  private readonly rimLight: THREE.PointLight;
  private allowLights: boolean;

  private active = false;
  private finished = false;
  private time = 0;
  private phase: CaptureCinematicPhase = 'inactive';
  private darkness = 0;
  private biteFlash = 0;

  private cueFlags = 0;
  private snakeAI: SnakeAIController | null = null;
  private snakeModel: GiantSnakeModel | null = null;
  private flashlight: THREE.SpotLight | null = null;
  private flashlightTarget: THREE.Object3D | null = null;
  private colliders: AABBCollider[] = [];
  private stairs: StairRamp[] = [];
  private audio: HorrorAudio | null = null;
  private onComplete: (() => void) | null = null;

  // Anchored stage coordinates solved on capture start
  private stageFloorY = 0;
  private stageCeilingY = 14.5;
  private stageSnakePos = new THREE.Vector3();
  private stageCoilCenter = new THREE.Vector3();
  private stageHeadYaw = 0;
  private camStartPos = new THREE.Vector3();
  private camStartLook = new THREE.Vector3();
  private stageStandoffDist = 2.45;
  private stageHeadPeakY = 2.45;
  private poseScratch: SnakeCinematicPose = {
    headPos: new THREE.Vector3(),
    headYaw: 0,
    headPitch: 0,
    headRoll: 0,
    jawOpen: 0.2,
    eyeEmissive: 2.8,
    mouthEmissive: 0.3,
    gumsEmissive: 0.25,
    mawLightIntensity: 0.8,
    elapsed: 0,
    coilCenter: new THREE.Vector3(),
    coilRadius: 1.55,
    neckPulsePhase: 0,
    gulpWaveT: -1,
    showSaliva: false,
  };

  constructor(
    scene: THREE.Scene,
    aspect: number,
    farDist: number,
    quality: GraphicsQuality,
    isSoftwareGl: boolean
  ) {
    this.camera = new THREE.PerspectiveCamera(72, aspect, 0.05, farDist);
    this.allowLights = quality !== 'low' && !isSoftwareGl;

    // Permanent scene point lights with fixed .visible to prevent mid-game shader recompilation hitches
    this.keyLight = new THREE.PointLight(0xffd2b8, 0, 11, 1.45);
    this.keyLight.castShadow = false;
    this.keyLight.visible = this.allowLights;

    this.rimLight = new THREE.PointLight(0x5b86b5, 0, 12, 1.45);
    this.rimLight.castShadow = false;
    this.rimLight.visible = this.allowLights;

    scene.add(this.keyLight, this.rimLight);
  }

  public isActive(): boolean {
    return this.active;
  }

  public getPhase(): CaptureCinematicPhase {
    return this.phase;
  }

  public getHudState(): {
    phase: CaptureCinematicPhase;
    progress: number;
    darkness: number;
    biteFlash: number;
  } {
    return {
      phase: this.phase,
      progress: this.active ? THREE.MathUtils.clamp(this.time / TOTAL_DURATION, 0, 1) : 0,
      darkness: this.darkness,
      biteFlash: this.biteFlash,
    };
  }

  public setQuality(quality: GraphicsQuality, isSoftwareGl: boolean): void {
    this.allowLights = quality !== 'low' && !isSoftwareGl;
    this.keyLight.visible = this.allowLights;
    this.rimLight.visible = this.allowLights;
    if (!this.allowLights || !this.active) {
      this.keyLight.intensity = 0;
      this.rimLight.intensity = 0;
    }
  }

  public onResize(aspect: number, farDist: number): void {
    this.camera.aspect = aspect;
    this.camera.far = farDist;
    this.camera.updateProjectionMatrix();
  }

  public reset(): void {
    this.active = false;
    this.finished = false;
    this.time = 0;
    this.phase = 'inactive';
    this.darkness = 0;
    this.biteFlash = 0;
    this.cueFlags = 0;
    this.keyLight.intensity = 0;
    this.rimLight.intensity = 0;
    this.snakeAI = null;
    this.snakeModel = null;
    this.flashlight = null;
    this.flashlightTarget = null;
    this.audio = null;
    this.onComplete = null;
    this.camera.fov = 72;
    this.camera.up.set(0, 1, 0);
    this.camera.updateProjectionMatrix();
  }

  public start(params: CaptureCinematicStartParams): void {
    if (this.active) return;

    this.snakeAI = params.snakeAI;
    this.snakeModel = params.snakeModel;
    this.flashlight = params.flashlight;
    this.flashlightTarget = params.flashlightTarget;
    this.colliders = params.colliders;
    this.stairs = params.stairs;
    this.audio = params.audio;
    this.onComplete = params.onComplete;

    this.snakeAI.triggerCaptureLock();
    this.audio.prepareCaptureAudio();
    this.audio.playCaptureCue('grab_impact');

    this.active = true;
    this.finished = false;
    this.time = 0;
    this.phase = 'phase1_grab';
    this.darkness = 0;
    this.biteFlash = 0;
    this.cueFlags = 1; // bit 0: grab_impact fired

    this.camera.aspect = params.playerCamera.aspect;
    this.camera.far = params.playerCamera.far;
    this.camera.fov = params.playerCamera.fov;
    this.camera.position.copy(params.playerCamera.position);
    this.camera.quaternion.copy(params.playerCamera.quaternion);
    this.camera.up.set(0, 1, 0);
    this.camera.updateProjectionMatrix();

    this.camStartPos.copy(this.camera.position);
    _camFwd.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    this.camStartLook.copy(this.camStartPos).addScaledVector(_camFwd, 5.5);

    this.solveCaptureStage(params.playerPos, params.playerFloorY);
  }

  private solveCaptureStage(playerPos: THREE.Vector3, playerFloorY: number): void {
    const ai = this.snakeAI;
    if (!ai) return;

    this.stageFloorY = Math.max(0, playerFloorY);
    const distToSnake = Math.hypot(
      ai.position.x - playerPos.x,
      ai.position.z - playerPos.z
    );

    // If captured cleanly nearby, anchor close to snake's actual corridor position;
    // if triggered remotely (e.g., Key 3 timer expiry), stage directly in front of player cleanly.
    if (distToSnake <= 6.2 && Math.abs(ai.position.y - this.stageFloorY) < 2.2) {
      this.stageSnakePos.set(ai.position.x, this.stageFloorY, ai.position.z);
    } else {
      const lookYaw = Math.atan2(_camFwd.x, _camFwd.z);
      let placed = false;
      for (const dist of [2.85, 2.35, 3.4]) {
        const cx = playerPos.x + Math.sin(lookYaw) * dist;
        const cz = playerPos.z + Math.cos(lookYaw) * dist;
        if (!ai.testCollidesAt(cx, this.stageFloorY, cz, 0.52)) {
          this.stageSnakePos.set(cx, this.stageFloorY, cz);
          placed = true;
          break;
        }
      }
      if (!placed) {
        this.stageSnakePos.set(playerPos.x, this.stageFloorY, playerPos.z);
        for (let k = 0; k < 12; k++) {
          const ang = lookYaw + (k / 12) * Math.PI * 2;
          const cx = playerPos.x + Math.sin(ang) * 2.5;
          const cz = playerPos.z + Math.cos(ang) * 2.5;
          if (!ai.testCollidesAt(cx, this.stageFloorY, cz, 0.5)) {
            this.stageSnakePos.set(cx, this.stageFloorY, cz);
            break;
          }
        }
      }
    }

    // Orient snake head toward camera, picking the clearest horizontal standoff direction
    const toCamX = this.camStartPos.x - this.stageSnakePos.x;
    const toCamZ = this.camStartPos.z - this.stageSnakePos.z;
    const baseYaw =
      toCamX * toCamX + toCamZ * toCamZ > 0.04 ? Math.atan2(toCamX, toCamZ) : ai.yaw;

    let chosenYaw = baseYaw;
    let chosenDist = 2.45;
    let foundClear = false;
    const yawOffsets = [0, 0.35, -0.35, 0.72, -0.72, 1.15, -1.15, 1.6, -1.6, Math.PI];
    const dists = [2.48, 2.08, 1.72];

    for (const yOff of yawOffsets) {
      const candYaw = baseYaw + yOff;
      const fx = Math.sin(candYaw);
      const fz = Math.cos(candYaw);
      for (const dist of dists) {
        const camX = this.stageSnakePos.x + fx * dist;
        const camZ = this.stageSnakePos.z + fz * dist;
        if (!this.isCameraClear(camX, this.stageFloorY + 1.55, camZ, 0.34)) continue;
        _testCamPos.set(camX, this.stageFloorY + 1.55, camZ);
        if (
          ai.hasCameraLineOfSight(
            _testCamPos,
            this.stageSnakePos.x,
            this.stageFloorY + 1.45,
            this.stageSnakePos.z
          )
        ) {
          chosenYaw = candYaw;
          chosenDist = dist;
          foundClear = true;
          break;
        }
      }
      if (foundClear) break;
    }

    this.stageHeadYaw = chosenYaw;
    this.stageStandoffDist = chosenDist;

    // Position massive coiled body slightly behind the reared neck
    const backX = -Math.sin(chosenYaw);
    const backZ = -Math.cos(chosenYaw);
    this.stageCoilCenter.set(
      this.stageSnakePos.x + backX * 1.65,
      this.stageFloorY,
      this.stageSnakePos.z + backZ * 1.65
    );

    const ceilAtSnake = this.computeCeilingAt(
      this.stageSnakePos.x,
      this.stageFloorY,
      this.stageSnakePos.z
    );
    const ceilAtCam = this.computeCeilingAt(
      this.stageSnakePos.x + Math.sin(chosenYaw) * chosenDist,
      this.stageFloorY,
      this.stageSnakePos.z + Math.cos(chosenYaw) * chosenDist
    );
    this.stageCeilingY = Math.min(ceilAtSnake, ceilAtCam);
    this.stageHeadPeakY = THREE.MathUtils.clamp(
      this.stageFloorY + 2.52,
      this.stageFloorY + 1.68,
      this.stageCeilingY - 0.85
    );
  }

  private computeCeilingAt(x: number, floorY: number, z: number): number {
    let minCeil = floorY + 12.0;
    const margin = 0.5;
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (!c.active || c.minY <= floorY + 1.6) continue;
      if (
        x + margin > c.minX &&
        x - margin < c.maxX &&
        z + margin > c.minZ &&
        z - margin < c.maxZ &&
        c.minY < minCeil
      ) {
        minCeil = c.minY;
      }
    }
    return minCeil;
  }

  private isCameraClear(x: number, y: number, z: number, pad: number): boolean {
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (!c.active) continue;
      if (
        x + pad > c.minX &&
        x - pad < c.maxX &&
        y + pad > c.minY &&
        y - pad < c.maxY &&
        z + pad > c.minZ &&
        z - pad < c.maxZ
      ) {
        return false;
      }
    }
    for (let i = 0; i < this.stairs.length; i++) {
      const s = this.stairs[i];
      if (x + pad > s.minX && x - pad < s.maxX && z + pad > s.minZ && z - pad < s.maxZ) {
        const u =
          s.axis === 'z-'
            ? THREE.MathUtils.clamp((s.maxZ - z) / (s.maxZ - s.minZ), 0, 1)
            : THREE.MathUtils.clamp((z - s.minZ) / (s.maxZ - s.minZ), 0, 1);
        const sy = THREE.MathUtils.lerp(s.bottomY, s.topY, u);
        if (y - pad < sy) return false;
      }
    }
    return true;
  }

  private clampRayClearance(
    anchor: THREE.Vector3,
    desired: THREE.Vector3,
    out: THREE.Vector3
  ): void {
    const safeY = THREE.MathUtils.clamp(desired.y, this.stageFloorY + 0.35, this.stageCeilingY - 0.35);
    out.set(desired.x, safeY, desired.z);
    _rayDir.subVectors(out, anchor);
    const dist = _rayDir.length();
    if (dist < 0.25) return;

    const steps = 8;
    let safeT = 1.0;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const px = anchor.x + _rayDir.x * t;
      const py = anchor.y + _rayDir.y * t;
      const pz = anchor.z + _rayDir.z * t;
      if (!this.isCameraClear(px, py, pz, 0.26)) {
        safeT = Math.max(0.2, (s - 1) / steps);
        break;
      }
    }
    if (safeT < 1.0) {
      out.set(
        anchor.x + _rayDir.x * safeT,
        THREE.MathUtils.clamp(anchor.y + _rayDir.y * safeT, this.stageFloorY + 0.35, this.stageCeilingY - 0.35),
        anchor.z + _rayDir.z * safeT
      );
    }
  }

  public update(dt: number, elapsed: number): void {
    if (!this.active || this.finished || !this.snakeModel) return;

    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
    this.time += safeDt;
    const t = this.time;

    // -------------------------------------------------------------------------
    // 1. UPDATE 5-PHASE STATE, TIMED AUDIO CUES & SERPENT POSE PARAMETERS
    // -------------------------------------------------------------------------
    let headY = this.stageHeadPeakY;
    let lungeFwd = 0;
    let headPitch = 0;
    let headRoll = 0;
    let jawOpen = 0.2;
    let eyeEmissive = 2.8;
    let mouthEmissive = 0.32;
    let gumsEmissive = 0.26;
    let mawLightIntensity = 1.1;
    let showSaliva = false;
    let gulpWaveT = -1;

    if (t < PHASE1_END) {
      // PHASE 1 — THE SUDDEN GRAB (0.00s - 0.80s)
      this.phase = 'phase1_grab';
      const u = THREE.MathUtils.smoothstep(t / PHASE1_END, 0, 1);
      if ((this.cueFlags & 2) === 0 && t >= 0.22) {
        this.cueFlags |= 2;
        this.audio?.playCaptureCue('rear_hiss');
      }
      headY = THREE.MathUtils.lerp(this.stageFloorY + 1.15, this.stageHeadPeakY, u);
      lungeFwd = Math.sin(u * Math.PI) * 0.14;
      headPitch = THREE.MathUtils.lerp(0.18, -0.08, u);
      headRoll = Math.sin(u * Math.PI * 2.0) * 0.08;
      jawOpen = THREE.MathUtils.lerp(0.24, 0.58, u);
      eyeEmissive = 2.9 + u * 1.1;
      mouthEmissive = 0.36;
      gumsEmissive = 0.28;
      mawLightIntensity = 1.2 + u * 0.8;
    } else if (t < PHASE2_END) {
      // PHASE 2 — TERRIFYING CLOSE-UP (0.80s - 2.70s)
      this.phase = 'phase2_closeup';
      const u = (t - PHASE1_END) / (PHASE2_END - PHASE1_END);
      if ((this.cueFlags & 4) === 0 && t >= 1.00) {
        this.cueFlags |= 4;
        this.audio?.playCaptureCue('closeup_breath');
      }
      if ((this.cueFlags & 8) === 0 && t >= 1.75) {
        this.cueFlags |= 8;
        this.audio?.playCaptureCue('jaw_unhinge');
      }
      const unhinge = THREE.MathUtils.smoothstep(u, 0.25, 0.96);
      headY = this.stageHeadPeakY + Math.sin(u * Math.PI * 2.4) * 0.05;
      lungeFwd = 0.08 * Math.sin(u * Math.PI);
      headPitch = THREE.MathUtils.lerp(-0.08, 0.04, unhinge) + Math.sin(t * 5.2) * 0.025;
      headRoll = Math.sin(u * Math.PI * 1.6) * 0.07;
      jawOpen = THREE.MathUtils.lerp(0.58, 1.58, unhinge);
      eyeEmissive = 4.0 + Math.sin(t * 7.5) * 0.45;
      mouthEmissive = 0.45 + unhinge * 0.42;
      gumsEmissive = 0.34 + unhinge * 0.38;
      mawLightIntensity = 2.0 + unhinge * 1.4;
      showSaliva = true;
    } else if (t < PHASE3_END) {
      // PHASE 3 — THE SNAKE ATTACKS THE CAMERA (2.70s - 3.55s)
      this.phase = 'phase3_attack';
      const u = (t - PHASE2_END) / (PHASE3_END - PHASE2_END);
      if ((this.cueFlags & 16) === 0 && t >= 2.72) {
        this.cueFlags |= 16;
        this.audio?.playCaptureCue('strike_lunge');
      }
      if ((this.cueFlags & 32) === 0 && t >= 3.24) {
        this.cueFlags |= 32;
        this.audio?.playCaptureCue('jaw_snap');
      }
      const strikeU = THREE.MathUtils.smoothstep(u, 0, 0.62);
      const snapU = THREE.MathUtils.smoothstep(u, 0.58, 0.95);
      headY = THREE.MathUtils.lerp(this.stageHeadPeakY, this.stageFloorY + 1.56, strikeU);
      lungeFwd = THREE.MathUtils.lerp(0.0, 0.85, strikeU);
      headPitch = THREE.MathUtils.lerp(0.04, 0.12, strikeU);
      headRoll = Math.sin(u * Math.PI * 2.5) * 0.12;
      jawOpen = THREE.MathUtils.lerp(1.58, 1.65, strikeU) - snapU * 1.24;
      eyeEmissive = 4.6;
      mouthEmissive = 0.72 * (1 - snapU * 0.7);
      gumsEmissive = 0.64 * (1 - snapU * 0.7);
      mawLightIntensity = 2.8 * (1 - snapU);
      showSaliva = u < 0.45;
      this.biteFlash =
        u >= 0.48 && u <= 0.92 ? Math.sin(((u - 0.48) / 0.44) * Math.PI) * 0.78 : 0;
    } else if (t < PHASE4_END) {
      // PHASE 4 — BEING SWALLOWED (3.55s - 4.90s)
      this.phase = 'phase4_swallow';
      const u = (t - PHASE3_END) / (PHASE4_END - PHASE3_END);
      if ((this.cueFlags & 64) === 0 && t >= 3.58) {
        this.cueFlags |= 64;
        this.audio?.playCaptureCue('swallow_breath');
      }
      if ((this.cueFlags & 128) === 0 && t >= 3.72) {
        this.cueFlags |= 128;
        this.audio?.playCaptureCue('gulp', 0);
      }
      if ((this.cueFlags & 256) === 0 && t >= 4.22) {
        this.cueFlags |= 256;
        this.audio?.playCaptureCue('gulp', 1);
      }
      if ((this.cueFlags & 512) === 0 && t >= 4.68) {
        this.cueFlags |= 512;
        this.audio?.playCaptureCue('gulp', 2);
      }
      headY = this.stageFloorY + 1.48 - u * 0.25;
      lungeFwd = 0.85 - u * 0.20;
      headPitch = -0.18 - u * 0.14;
      headRoll = Math.sin(u * Math.PI * 3.0) * 0.08;
      jawOpen = 0.24;
      eyeEmissive = 1.6 * (1 - u);
      mouthEmissive = 0.14 * (1 - u);
      gumsEmissive = 0.12 * (1 - u);
      mawLightIntensity = 0;
      gulpWaveT = u;
      this.biteFlash = 0;
      this.darkness = THREE.MathUtils.clamp(0.18 + u * 0.78, 0, 0.96);
    } else {
      // PHASE 5 — CINEMATIC ENDING (4.90s - 5.30s)
      this.phase = 'phase5_ending';
      const u = THREE.MathUtils.clamp((t - PHASE4_END) / (TOTAL_DURATION - PHASE4_END), 0, 1);
      if ((this.cueFlags & 1024) === 0 && t >= 4.92) {
        this.cueFlags |= 1024;
        this.audio?.playCaptureCue('final_hiss');
      }
      headY = this.stageFloorY + 1.23;
      lungeFwd = 0.65;
      headPitch = -0.32;
      headRoll = 0;
      jawOpen = 0.18;
      eyeEmissive = 0;
      mouthEmissive = 0;
      gumsEmissive = 0;
      mawLightIntensity = 0;
      gulpWaveT = 1.0;
      this.biteFlash = 0;
      this.darkness = THREE.MathUtils.lerp(0.96, 1.0, u);
    }

    // Apply articulated serpent pose cleanly without lag or nav history artifacts
    const fx = Math.sin(this.stageHeadYaw);
    const fz = Math.cos(this.stageHeadYaw);
    const p = this.poseScratch;
    p.headPos.set(
      this.stageSnakePos.x + fx * lungeFwd,
      headY,
      this.stageSnakePos.z + fz * lungeFwd
    );
    p.headYaw = this.stageHeadYaw;
    p.headPitch = headPitch;
    p.headRoll = headRoll;
    p.jawOpen = jawOpen;
    p.eyeEmissive = eyeEmissive;
    p.mouthEmissive = mouthEmissive;
    p.gumsEmissive = gumsEmissive;
    p.mawLightIntensity = mawLightIntensity;
    p.elapsed = elapsed;
    p.coilCenter.copy(this.stageCoilCenter);
    p.coilRadius = 1.55;
    p.neckPulsePhase = t * 4.5;
    p.gulpWaveT = gulpWaveT;
    p.showSaliva = showSaliva;

    this.snakeModel.applyCinematicPose(p);

    // -------------------------------------------------------------------------
    // 2. SAMPLE UPDATED HEAD / MOUTH / GULLET WORLD ANCHORS FOR CAMERA FRAMING
    // -------------------------------------------------------------------------
    this.snakeModel.mouthAnchor.getWorldPosition(_mouthPos);
    this.snakeModel.gulletAnchor.getWorldPosition(_gulletPos);
    this.snakeModel.skullCenterAnchor.getWorldPosition(_skullPos);

    _headFwd.set(0, 0, 1).applyQuaternion(this.snakeModel.headGroup.quaternion).normalize();
    _headRight.crossVectors(_headFwd, _up).normalize();
    if (_headRight.lengthSq() < 0.01) _headRight.set(1, 0, 0);
    _headUp.crossVectors(_headRight, _headFwd).normalize();

    _standoffTop
      .copy(_mouthPos)
      .addScaledVector(_headFwd, this.stageStandoffDist)
      .addScaledVector(_headRight, -0.14);
    _standoffTop.y = THREE.MathUtils.clamp(
      _skullPos.y - 0.34,
      this.stageFloorY + 1.08,
      this.stageCeilingY - 0.42
    );

    _closeupApex
      .copy(_mouthPos)
      .addScaledVector(_headFwd, Math.min(1.52, this.stageStandoffDist * 0.72))
      .addScaledVector(_headRight, 0.08);
    _closeupApex.y = THREE.MathUtils.clamp(
      _mouthPos.y - 0.05,
      this.stageFloorY + 1.06,
      this.stageCeilingY - 0.42
    );

    _mawEntry.copy(_mouthPos).addScaledVector(_headFwd, 0.38);
    _throatDeep.copy(_gulletPos).addScaledVector(_headFwd, -0.22);

    let camRoll = 0;
    let shakeAmp = 0.012;

    if (this.phase === 'phase1_grab') {
      const u = THREE.MathUtils.smoothstep(t / PHASE1_END, 0, 1);
      _camDesired.lerpVectors(this.camStartPos, _standoffTop, u);
      _lookTarget.lerpVectors(this.camStartLook, _skullPos, Math.min(1, u * 1.35));
      camRoll = Math.sin(u * Math.PI) * -0.065;
      this.camera.fov = THREE.MathUtils.lerp(72, 62, u);
      shakeAmp = 0.024 * (1 - u * 0.25);
    } else if (this.phase === 'phase2_closeup') {
      const u = THREE.MathUtils.smoothstep((t - PHASE1_END) / (PHASE2_END - PHASE1_END), 0, 1);
      _camDesired.lerpVectors(_standoffTop, _closeupApex, u);
      _camDesired.addScaledVector(_headRight, Math.sin(u * Math.PI) * 0.10);
      _lookTarget.lerpVectors(_skullPos, _mouthPos, 0.35 + u * 0.58);
      camRoll = Math.sin(u * Math.PI * 1.4) * 0.042;
      this.camera.fov = THREE.MathUtils.lerp(62, 50, u);
      shakeAmp = 0.012 + u * 0.015;
    } else if (this.phase === 'phase3_attack') {
      const u = (t - PHASE2_END) / (PHASE3_END - PHASE2_END);
      const rush = THREE.MathUtils.smoothstep(u, 0, 1);
      if (u < 0.58) {
        const entryU = u / 0.58;
        _camDesired.lerpVectors(_closeupApex, _mawEntry, entryU * entryU);
        _lookTarget.lerpVectors(_mouthPos, _gulletPos, entryU);
      } else {
        const deepU = THREE.MathUtils.smoothstep((u - 0.58) / 0.42, 0, 1);
        _camDesired.lerpVectors(_mawEntry, _gulletPos, deepU);
        _testCamPos.copy(_gulletPos).addScaledVector(_headFwd, -1.35);
        _lookTarget.lerpVectors(_gulletPos, _testCamPos, deepU);
      }
      camRoll = Math.sin(u * Math.PI * 2.0) * 0.095;
      this.camera.fov = THREE.MathUtils.lerp(50, 78, rush);
      shakeAmp = 0.048;
    } else if (this.phase === 'phase4_swallow') {
      const u = (t - PHASE3_END) / (PHASE4_END - PHASE3_END);
      const pulse = Math.abs(Math.sin(u * Math.PI * 3.0));
      _camDesired.lerpVectors(_gulletPos, _throatDeep, u);
      _lookTarget.copy(_camDesired).addScaledVector(_headFwd, -1.25);
      camRoll = Math.sin(u * Math.PI * 3.0) * 0.11;
      this.camera.fov = THREE.MathUtils.lerp(78, 56, u) - pulse * 5.5;
      shakeAmp = 0.025 + pulse * 0.045;
    } else {
      const u = THREE.MathUtils.clamp((t - PHASE4_END) / (TOTAL_DURATION - PHASE4_END), 0, 1);
      _camDesired.copy(_gulletPos).addScaledVector(_headFwd, -0.32);
      _lookTarget.copy(_camDesired).addScaledVector(_headFwd, -1.25);
      camRoll = Math.sin(u * Math.PI) * 0.06;
      this.camera.fov = THREE.MathUtils.lerp(56, 48, u);
      shakeAmp = 0.016 * (1 - u);
    }

    if (t < PHASE3_END) {
      _camDesired.x += Math.sin(elapsed * 38) * shakeAmp;
      _camDesired.y += Math.cos(elapsed * 31) * shakeAmp;
    } else {
      _camDesired.addScaledVector(_headRight, Math.sin(elapsed * 36) * shakeAmp * 0.42);
      _camDesired.addScaledVector(_headUp, Math.cos(elapsed * 29) * shakeAmp * 0.42);
    }

    if (t < PHASE2_END + 0.35) {
      this.clampRayClearance(_mouthPos, _camDesired, this.camera.position);
    } else {
      this.camera.position.set(
        _camDesired.x,
        Math.max(this.stageFloorY + 0.32, _camDesired.y),
        _camDesired.z
      );
    }

    this.camera.lookAt(_lookTarget);
    if (Math.abs(camRoll) > 0.001) {
      _rollQuat.setFromAxisAngle(_rollAxis, camRoll);
      this.camera.quaternion.multiply(_rollQuat);
    }
    this.camera.updateProjectionMatrix();

    // -------------------------------------------------------------------------
    // 3. SHADER-STABLE LIGHTING, FLASHLIGHT BEAM & 3D AUDIO LISTENER SYNC
    // -------------------------------------------------------------------------
    const lightFade = t < PHASE3_END - 0.35 ? 1.0 : Math.max(0, 1 - (t - (PHASE3_END - 0.35)) / 0.40);
    if (this.allowLights && lightFade > 0.005) {
      const ramp = t < PHASE1_END ? t / PHASE1_END : 1.0;
      this.keyLight.position
        .copy(this.camera.position)
        .addScaledVector(_headRight, 0.34)
        .addScaledVector(_headUp, 0.22);
      this.keyLight.intensity = THREE.MathUtils.lerp(1.5, 4.1, ramp) * lightFade;

      this.rimLight.position
        .copy(_skullPos)
        .addScaledVector(_headFwd, -1.05)
        .addScaledVector(_headRight, 0.95)
        .addScaledVector(_headUp, 1.15);
      this.rimLight.intensity = THREE.MathUtils.lerp(1.7, 4.5, ramp) * lightFade;
    } else {
      this.keyLight.intensity = 0;
      this.rimLight.intensity = 0;
    }

    if (this.flashlight && this.flashlightTarget) {
      const beamActive = t < PHASE3_END - 0.08;
      this.flashlight.visible = true;
      if (beamActive) {
        this.flashlight.position.copy(this.camera.position);
        this.flashlightTarget.position.copy(_mouthPos);
        this.flashlight.intensity = 10.5 * lightFade;
      } else {
        this.flashlight.intensity = 0;
      }
    }

    if (this.audio) {
      _camFwd.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      _camRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
      this.audio.updateListener(
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z,
        _camFwd.x,
        _camFwd.y,
        _camFwd.z,
        _camRight.x,
        _camRight.y,
        _camRight.z
      );
    }

    if (t >= TOTAL_DURATION && !this.finished) {
      this.finished = true;
      this.keyLight.intensity = 0;
      this.rimLight.intensity = 0;
      if (this.flashlight) {
        this.flashlight.intensity = 0;
      }
      const done = this.onComplete;
      this.active = false;
      done?.();
    }
  }

  public dispose(): void {
    this.reset();
    this.keyLight.parent?.remove(this.keyLight);
    this.rimLight.parent?.remove(this.rimLight);
    this.keyLight.dispose();
    this.rimLight.dispose();
  }
}
