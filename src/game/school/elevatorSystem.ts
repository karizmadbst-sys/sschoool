import * as THREE from 'three';
import { HorrorAudio } from '../audio/horrorAudio';
import { MaterialLibrary } from '../materials/materialLibrary';
import {
  AABBCollider,
  ElevatorHudState,
  ElevatorPhase,
  FLOOR_HEIGHT,
  GraphicsQuality,
} from '../types';

export const ELEVATOR_SHAFT = {
  centerX: -25.0,
  centerZ: 12.4,
  minX: -26.8,
  maxX: -23.2,
  minZ: 10.6,
  maxZ: 14.2,
  doorCenterX: -25.0,
  doorWidth: 1.8,
  doorHeight: 2.85,
  frontZ: 14.2,
  cabinMinX: -26.32,
  cabinMaxX: -23.68,
  cabinMinZ: 11.08,
  cabinMaxZ: 13.78,
} as const;

interface LandingDoors {
  floor: 1 | 2 | 3;
  leftDoor: THREE.Mesh;
  rightDoor: THREE.Mesh;
  collider: AABBCollider;
  callButtonMat: THREE.MeshStandardMaterial;
  indicatorTex: THREE.CanvasTexture;
  indicatorCtx: CanvasRenderingContext2D;
}

export interface ElevatorInteractInfo {
  kind: 'elevator_call' | 'elevator_panel';
  promptText: string;
}

const _cabinPosScratch = { x: ELEVATOR_SHAFT.centerX, y: 0, z: ELEVATOR_SHAFT.centerZ };

export class ElevatorSystem {
  public readonly root = new THREE.Group();
  public cabinY = 0;
  public velocityY = 0;
  public currentFloor: 1 | 2 | 3 = 1;
  public targetFloor: 1 | 2 | 3 = 1;
  public phase: ElevatorPhase = 'idle';
  public doorOpenRatio = 1; // 1 = open on initial 1F arrival so player can inspect immediately
  public insideCabin = false;
  public isStalled = false;

  private horrorMode = false;
  private dockedFloor: 1 | 2 | 3 | null = 1;
  private pendingFloor: 1 | 2 | 3 | null = null;
  private queuedFloor: 1 | 2 | 3 | null = null;
  private holdOpenTimer = 0;
  private audio: HorrorAudio;
  private cabinGroup = new THREE.Group();
  private cabinLeftDoor: THREE.Mesh;
  private cabinRightDoor: THREE.Mesh;
  private cabinDoorCol: AABBCollider;
  private cabinLight: THREE.PointLight;
  private cabinLedMat: THREE.MeshStandardMaterial;
  private cabinEmergMat: THREE.MeshStandardMaterial;
  private landingDoors: LandingDoors[] = [];
  private cabinFloorButtons = new Map<1 | 2 | 3, THREE.MeshStandardMaterial>();
  private cabinIndicatorTex: THREE.CanvasTexture;
  private cabinIndicatorCtx: CanvasRenderingContext2D;
  private lastDisplayKey = '';
  private lastMotorFloorSound = false;
  private doorsDirty = true;
  private lightingDirty = true;
  private onNoise: (pos: THREE.Vector3, radius: number) => void;
  private onStallSilenceCue: (() => void) | null = null;
  private noiseVec = new THREE.Vector3();

  // Heavy mechanical horror simulation state
  private runtime = 0;
  private tripStartY = 0;
  private rideCount = 0;
  private stallUsedThisTrip = false;
  private stallElapsed = 0;
  private stallDuration = 0;
  private stallSilenceCueFired = false;
  private stallCreakFired = false;
  private cabinFlickerTimer = 0;
  private nextCableCreakTimer = 1.6;
  private crossedMidSlabFlicker = false;
  private cabinVibrationLevel = 0;
  private pendingShakeImpulse = 0;
  private blackoutDim = 0;

  private shadowMeshes: THREE.Mesh[] = [];
  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private disposableTexs: THREE.Texture[] = [];

  constructor(
    mats: MaterialLibrary,
    colliders: AABBCollider[],
    quality: GraphicsQuality,
    audio: HorrorAudio,
    onNoise: (pos: THREE.Vector3, radius: number) => void = () => {}
  ) {
    this.audio = audio;
    this.onNoise = onNoise;

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.disposableGeos.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.disposableMats.push(m);
      return m;
    };
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      this.disposableTexs.push(t);
      return t;
    };

    const { centerX, minX, maxX, minZ, maxZ, doorWidth, doorHeight, frontZ } = ELEVATOR_SHAFT;
    const shaftW = maxX - minX;
    const shaftD = maxZ - minZ;
    const totalH = 15.0;
    const wallT = 0.28;

    const addShaftPart = (
      id: string,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      blocksSight = true,
      addCollider = true
    ) => {
      const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      m.castShadow = quality !== 'low';
      this.shadowMeshes.push(m);
      this.root.add(m);
      if (addCollider) {
        colliders.push({
          id,
          minX: x - w * 0.5,
          maxX: x + w * 0.5,
          minY: y - h * 0.5,
          maxY: y + h * 0.5,
          minZ: z - d * 0.5,
          maxZ: z + d * 0.5,
          blocksSight,
          active: true,
          tag: 'wall',
        });
      }
    };

    // 1. CONTINUOUS 15M VERTICAL ELEVATOR SHAFT ENCLOSURE & GUIDE RAILS
    addShaftPart('elev_wall_n', shaftW, totalH, wallT, centerX, totalH * 0.5, minZ + wallT * 0.5, mats.ceilingConcrete);
    addShaftPart('elev_wall_w', wallT, totalH, shaftD, minX + wallT * 0.5, totalH * 0.5, (minZ + maxZ) * 0.5, mats.ceilingConcrete);
    addShaftPart('elev_wall_e', wallT, totalH, shaftD, maxX - wallT * 0.5, totalH * 0.5, (minZ + maxZ) * 0.5, mats.ceilingConcrete);
    addShaftPart('elev_shaft_cap', shaftW, 0.4, shaftD, centerX, 14.8, (minZ + maxZ) * 0.5, mats.ceilingConcrete, true, false);

    for (const rx of [minX + 0.36, maxX - 0.36]) {
      addShaftPart(`elev_rail_${rx}`, 0.08, totalH, 0.1, rx, totalH * 0.5, (minZ + maxZ) * 0.5, mats.darkSteel, false, false);
    }

    const sideW = (shaftW - doorWidth) * 0.5;
    addShaftPart('elev_front_w', sideW, totalH, wallT, minX + sideW * 0.5, totalH * 0.5, frontZ - wallT * 0.5, mats.wallPlaster);
    addShaftPart('elev_front_e', sideW, totalH, wallT, maxX - sideW * 0.5, totalH * 0.5, frontZ - wallT * 0.5, mats.wallPlaster);

    for (const fl of [1, 2, 3] as const) {
      const fy = (fl - 1) * FLOOR_HEIGHT;
      const lintelH = FLOOR_HEIGHT - doorHeight;
      addShaftPart(
        `elev_lintel_f${fl}`,
        doorWidth,
        lintelH,
        wallT,
        centerX,
        fy + doorHeight + lintelH * 0.5,
        frontZ - wallT * 0.5,
        mats.wallPlaster
      );
      addShaftPart(`elev_jamb_l_f${fl}`, 0.08, doorHeight, wallT + 0.06, centerX - doorWidth * 0.5 + 0.04, fy + doorHeight * 0.5, frontZ - wallT * 0.5, mats.elevatorSteel, false, false);
      addShaftPart(`elev_jamb_r_f${fl}`, 0.08, doorHeight, wallT + 0.06, centerX + doorWidth * 0.5 - 0.04, fy + doorHeight * 0.5, frontZ - wallT * 0.5, mats.elevatorSteel, false, false);
      addShaftPart(`elev_jamb_t_f${fl}`, doorWidth, 0.08, wallT + 0.06, centerX, fy + doorHeight - 0.04, frontZ - wallT * 0.5, mats.elevatorSteel, false, false);

      const markerTex = this.createFloorShaftMarkerTexture(fl);
      trackTex(markerTex);
      const markerMat = trackMat(new THREE.MeshBasicMaterial({ map: markerTex }));
      const markerMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.1, 0.55)), markerMat);
      markerMesh.position.set(centerX, fy + 1.9, minZ + wallT + 0.02);
      this.root.add(markerMesh);
    }

    // 2. THREE FLOOR LANDING SLIDING DOORS + HALL CALL PANELS + DIGITAL INDICATORS
    for (const fl of [1, 2, 3] as const) {
      const fy = (fl - 1) * FLOOR_HEIGHT;
      const leafW = doorWidth * 0.5 + 0.02;
      const leftDoor = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(leafW, doorHeight - 0.06, 0.055)),
        mats.elevatorSteel
      );
      const rightDoor = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(leafW, doorHeight - 0.06, 0.055)),
        mats.elevatorSteel
      );
      const slitMat = mats.glassPane;
      const slitL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.9, 0.065)), slitMat);
      slitL.position.set(leafW * 0.22, 0.35, 0);
      leftDoor.add(slitL);
      const slitR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.9, 0.065)), slitMat);
      slitR.position.set(-leafW * 0.22, 0.35, 0);
      rightDoor.add(slitR);

      leftDoor.position.set(centerX - leafW * 0.5, fy + doorHeight * 0.5, frontZ - 0.09);
      rightDoor.position.set(centerX + leafW * 0.5, fy + doorHeight * 0.5, frontZ - 0.09);
      this.root.add(leftDoor, rightDoor);

      const doorCol: AABBCollider = {
        id: `col_elev_door_f${fl}`,
        minX: centerX - doorWidth * 0.5,
        maxX: centerX + doorWidth * 0.5,
        minY: fy,
        maxY: fy + doorHeight,
        minZ: frontZ - 0.24,
        maxZ: frontZ + 0.08,
        blocksSight: true,
        active: fl !== 1,
        tag: 'door',
      };
      colliders.push(doorCol);

      const panelBack = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.22, 0.36, 0.04)),
        mats.darkSteel
      );
      panelBack.position.set(centerX + doorWidth * 0.5 + 0.38, fy + 1.25, frontZ + 0.02);
      this.root.add(panelBack);

      const callButtonMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0284c7,
          emissiveIntensity: 0.45,
          roughness: 0.25,
          metalness: 0.5,
        })
      );
      const callBtn = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.024, 14)),
        callButtonMat
      );
      callBtn.rotation.x = Math.PI / 2;
      callBtn.position.set(centerX + doorWidth * 0.5 + 0.38, fy + 1.25, frontZ + 0.045);
      this.root.add(callBtn);

      const indCanvas = document.createElement('canvas');
      indCanvas.width = 256;
      indCanvas.height = 96;
      const indCtx = indCanvas.getContext('2d')!;
      const indTex = trackTex(new THREE.CanvasTexture(indCanvas));
      indTex.colorSpace = THREE.SRGBColorSpace;
      const indMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: indTex,
          emissiveMap: indTex,
          emissive: 0xffffff,
          emissiveIntensity: 0.9,
          roughness: 0.3,
        })
      );
      const indBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.25, 0.06)), indMat);
      indBox.position.set(centerX, fy + doorHeight + 0.28, frontZ + 0.03);
      this.root.add(indBox);

      this.landingDoors.push({
        floor: fl,
        leftDoor,
        rightDoor,
        collider: doorCol,
        callButtonMat,
        indicatorTex: indTex,
        indicatorCtx: indCtx,
      });
    }

    // 3. MOVING PASSENGER ELEVATOR CABIN
    this.cabinGroup.position.set(centerX, 0, ELEVATOR_SHAFT.centerZ);
    const cabW = 2.74;
    const cabD = 2.84;
    const cabH = 2.95;

    const cabFloor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(cabW, 0.22, cabD)),
      mats.elevatorFloor
    );
    cabFloor.position.set(0, -0.11, 0);
    cabFloor.receiveShadow = true;
    this.cabinGroup.add(cabFloor);

    const cabSill = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(doorWidth, 0.04, 0.14)),
      mats.elevatorSteel
    );
    cabSill.position.set(0, -0.015, cabD * 0.5 + 0.05);
    this.cabinGroup.add(cabSill);

    const cabCeil = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(cabW, 0.16, cabD)),
      mats.darkSteel
    );
    cabCeil.position.set(0, cabH + 0.06, 0);
    this.cabinGroup.add(cabCeil);

    // Dedicated cloned LED & emergency strip materials so cabin lights can flicker/cut out independently
    this.cabinLedMat = trackMat(mats.emissiveFixture.clone());
    this.cabinEmergMat = trackMat(mats.emergencyLight.clone());

    for (const lx of [-0.62, 0.62]) {
      const ledPanel = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.68, 0.04, 1.95)),
        this.cabinLedMat
      );
      ledPanel.position.set(lx, cabH - 0.02, 0);
      this.cabinGroup.add(ledPanel);
    }

    const emergStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.1, 0.04, 0.06)),
      this.cabinEmergMat
    );
    emergStrip.position.set(0, cabH - 0.06, -cabD * 0.5 + 0.1);
    this.cabinGroup.add(emergStrip);

    const addCabWall = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material = mats.elevatorSteel) => {
      const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      this.cabinGroup.add(m);
    };
    addCabWall(cabW, cabH, 0.08, 0, cabH * 0.5, -cabD * 0.5 + 0.04);
    addCabWall(0.08, cabH, cabD, -cabW * 0.5 + 0.04, cabH * 0.5, 0);
    addCabWall(0.08, cabH, cabD, cabW * 0.5 - 0.04, cabH * 0.5, 0);

    addCabWall(cabW - 0.25, 0.055, 0.06, 0, 1.02, -cabD * 0.5 + 0.13, mats.brushedBrass);
    addCabWall(0.06, 0.055, cabD - 0.35, -cabW * 0.5 + 0.13, 1.02, 0, mats.brushedBrass);

    const frontSideW = (cabW - doorWidth) * 0.5;
    addCabWall(frontSideW, cabH, 0.08, -cabW * 0.5 + frontSideW * 0.5, cabH * 0.5, cabD * 0.5 - 0.04);
    addCabWall(frontSideW, cabH, 0.08, cabW * 0.5 - frontSideW * 0.5, cabH * 0.5, cabD * 0.5 - 0.04);
    addCabWall(doorWidth, 0.16, 0.08, 0, cabH - 0.08, cabD * 0.5 - 0.04, mats.darkSteel);

    const cabLeafW = doorWidth * 0.5 + 0.02;
    this.cabinLeftDoor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(cabLeafW, doorHeight - 0.08, 0.05)),
      mats.elevatorSteel
    );
    this.cabinRightDoor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(cabLeafW, doorHeight - 0.08, 0.05)),
      mats.elevatorSteel
    );
    const cabSlitL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.9, 0.06)), mats.glassPane);
    cabSlitL.position.set(cabLeafW * 0.22, 0.35, 0);
    this.cabinLeftDoor.add(cabSlitL);
    const cabSlitR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.9, 0.06)), mats.glassPane);
    cabSlitR.position.set(-cabLeafW * 0.22, 0.35, 0);
    this.cabinRightDoor.add(cabSlitR);

    this.cabinLeftDoor.position.set(-cabLeafW * 0.5, doorHeight * 0.5, cabD * 0.5 - 0.08);
    this.cabinRightDoor.position.set(cabLeafW * 0.5, doorHeight * 0.5, cabD * 0.5 - 0.08);
    this.cabinGroup.add(this.cabinLeftDoor, this.cabinRightDoor);

    this.cabinDoorCol = {
      id: 'col_elev_cabin_door',
      minX: centerX - doorWidth * 0.5,
      maxX: centerX + doorWidth * 0.5,
      minY: 0,
      maxY: doorHeight,
      minZ: ELEVATOR_SHAFT.centerZ + cabD * 0.5 - 0.14,
      maxZ: ELEVATOR_SHAFT.centerZ + cabD * 0.5 + 0.04,
      blocksSight: true,
      active: false,
      tag: 'door',
    };
    colliders.push(this.cabinDoorCol);

    const intPanel = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.06, 0.62, 0.28)),
      mats.darkSteel
    );
    intPanel.position.set(cabW * 0.5 - 0.11, 1.32, cabD * 0.5 - 0.26);
    this.cabinGroup.add(intPanel);

    for (const fl of [1, 2, 3] as const) {
      const btnMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: fl === 1 ? 0x38bdf8 : 0x64748b,
          emissive: fl === 1 ? 0x0284c7 : 0x1e293b,
          emissiveIntensity: fl === 1 ? 1.5 : 0.4,
          roughness: 0.25,
          metalness: 0.5,
        })
      );
      const btn = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.025, 14)), btnMat);
      btn.rotation.z = Math.PI / 2;
      btn.position.set(cabW * 0.5 - 0.145, 1.14 + (fl - 1) * 0.15, cabD * 0.5 - 0.26);
      this.cabinGroup.add(btn);
      this.cabinFloorButtons.set(fl, btnMat);
    }

    const cabIndCanvas = document.createElement('canvas');
    cabIndCanvas.width = 256;
    cabIndCanvas.height = 96;
    this.cabinIndicatorCtx = cabIndCanvas.getContext('2d')!;
    this.cabinIndicatorTex = trackTex(new THREE.CanvasTexture(cabIndCanvas));
    this.cabinIndicatorTex.colorSpace = THREE.SRGBColorSpace;
    const cabIndMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: this.cabinIndicatorTex,
        emissiveMap: this.cabinIndicatorTex,
        emissive: 0xffffff,
        emissiveIntensity: 1.0,
        roughness: 0.25,
      })
    );
    const cabIndMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.64, 0.24, 0.05)), cabIndMat);
    cabIndMesh.position.set(0, doorHeight - 0.22, cabD * 0.5 - 0.09);
    this.cabinGroup.add(cabIndMesh);

    this.cabinLight = new THREE.PointLight(0xd9ecff, 10.0, 11.5, 1.4);
    this.cabinLight.position.set(0, cabH - 0.35, 0);
    this.cabinGroup.add(this.cabinLight);

    this.root.add(this.cabinGroup);
    this.syncDoorsGeometry(0);
    this.updateFloorDisplays(true);
  }

  private createFloorShaftMarkerTexture(floor: 1 | 2 | 3): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0c121b';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 244, 116);
    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 64px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`FLOOR ${floor}`, 128, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public setHorrorMode(enabled: boolean, onStallSilenceCue?: () => void): void {
    this.horrorMode = enabled;
    this.onStallSilenceCue = onStallSilenceCue ?? null;
  }

  public getCabinVibrationLevel(): number {
    return this.cabinVibrationLevel;
  }

  public consumeShakeImpulse(): number {
    const v = this.pendingShakeImpulse;
    this.pendingShakeImpulse = 0;
    return v;
  }

  public triggerMidShaftStall(duration = 4.2): boolean {
    if (this.phase !== 'moving' || this.isStalled) return false;
    const targetY = (this.targetFloor - 1) * FLOOR_HEIGHT;
    if (Math.abs(targetY - this.cabinY) < 0.9) return false;
    this.isStalled = true;
    this.stallUsedThisTrip = true;
    this.stallElapsed = 0;
    this.stallDuration = THREE.MathUtils.clamp(duration, 3.0, 5.8);
    this.stallSilenceCueFired = false;
    this.stallCreakFired = false;
    this.velocityY = 0;
    this.pendingShakeImpulse = Math.max(this.pendingShakeImpulse, 0.58);
    this.audio.playElevatorBrakeClunk(this.insideCabin);
    this.audio.playElevatorPowerOutage(this.insideCabin, false);
    this.audio.updateElevatorMotor(true, 0, this.insideCabin, true);
    this.emitMechanicalNoise(this.getDisplayFloor(), 19.0);
    this.updateFloorDisplays(true);
    return true;
  }

  public triggerCabinLightFlicker(duration = 1.6): void {
    this.cabinFlickerTimer = Math.max(this.cabinFlickerTimer, duration);
  }

  public reset(): void {
    this.cabinY = 0;
    this.velocityY = 0;
    this.currentFloor = 1;
    this.dockedFloor = 1;
    this.targetFloor = 1;
    this.pendingFloor = null;
    this.queuedFloor = null;
    this.phase = 'idle';
    this.doorOpenRatio = 1;
    this.holdOpenTimer = 0;
    this.insideCabin = false;
    this.isStalled = false;
    this.tripStartY = 0;
    this.rideCount = 0;
    this.stallUsedThisTrip = false;
    this.stallElapsed = 0;
    this.stallDuration = 0;
    this.stallSilenceCueFired = false;
    this.stallCreakFired = false;
    this.cabinFlickerTimer = 0;
    this.nextCableCreakTimer = 1.8;
    this.crossedMidSlabFlicker = false;
    this.cabinVibrationLevel = 0;
    this.pendingShakeImpulse = 0;
    this.blackoutDim = 0;
    this.lastDisplayKey = '';
    this.lastMotorFloorSound = false;
    this.doorsDirty = true;
    this.lightingDirty = true;
    this.cabinGroup.position.set(ELEVATOR_SHAFT.centerX, 0, ELEVATOR_SHAFT.centerZ);
    this.cabinGroup.rotation.set(0, 0, 0);
    this.cabinLight.color.setHex(0xd9ecff);
    this.cabinLight.intensity = 10.0;
    this.cabinLedMat.emissiveIntensity = 1.1;
    this.cabinEmergMat.emissiveIntensity = 1.4;
    this.syncDoorsGeometry(0);
    this.updateFloorDisplays(true);
    this.audio.updateElevatorMotor(false, 0, false, false);
  }

  public setBlackoutDim(factor: number): void {
    const clamped = THREE.MathUtils.clamp(factor, 0, 1);
    if (Math.abs(clamped - this.blackoutDim) > 1e-4) {
      this.blackoutDim = clamped;
      this.lightingDirty = true;
    }
  }

  public setQuality(q: GraphicsQuality, isSoftwareGl: boolean): void {
    const cast = q !== 'low' && !isSoftwareGl;
    for (let i = 0; i < this.shadowMeshes.length; i++) {
      this.shadowMeshes[i].castShadow = cast;
    }
  }

  public isPointInsideCabinFootprint(x: number, z: number): boolean {
    return (
      x >= ELEVATOR_SHAFT.cabinMinX &&
      x <= ELEVATOR_SHAFT.cabinMaxX &&
      z >= ELEVATOR_SHAFT.cabinMinZ &&
      z <= ELEVATOR_SHAFT.cabinMaxZ
    );
  }

  public isPlayerOnCabinFloor(x: number, y: number, z: number): boolean {
    return (
      this.isPointInsideCabinFootprint(x, z) &&
      y >= this.cabinY - 0.35 &&
      y <= this.cabinY + 2.2
    );
  }

  public getDisplayFloor(): 1 | 2 | 3 {
    if (this.cabinY >= 7.5) return 3;
    if (this.cabinY >= 2.5) return 2;
    return 1;
  }

  public callToFloor(floor: 1 | 2 | 3): void {
    this.audio.playElevatorButton(floor);
    this.emitMechanicalNoise(floor, 15.0);

    // Cabin is currently docked at the requested floor: open or hold open
    if (this.dockedFloor === floor && this.phase !== 'moving') {
      this.pendingFloor = null;
      this.queuedFloor = null;
      if (this.phase === 'closing' || (this.phase === 'idle' && this.doorOpenRatio < 0.92)) {
        this.phase = 'opening';
        this.holdOpenTimer = 5.0;
        this.audio.playElevatorDoor(true, this.insideCabin);
      } else {
        this.holdOpenTimer = 4.5;
      }
      this.updateFloorDisplays(true);
      return;
    }

    // Cabin is already in motion: queue the hall call if heading elsewhere instead of interrupting/corrupting ride
    if (this.phase === 'moving') {
      if (this.targetFloor !== floor) {
        this.queuedFloor = floor;
        this.updateFloorDisplays(true);
      }
      return;
    }

    this.selectFloor(floor, false);
  }

  public selectFloor(floor: 1 | 2 | 3, playSound = true): void {
    if (playSound) {
      this.audio.playElevatorButton(floor);
    }

    if (this.phase === 'moving') {
      if (floor === this.targetFloor) {
        this.queuedFloor = null;
        return;
      }
      if (this.isStalled) {
        this.queuedFloor = floor;
        this.updateFloorDisplays(true);
        return;
      }
      // Smoothly redirect mid-flight without resetting rideCount or stall state
      this.targetFloor = floor;
      this.pendingFloor = floor;
      this.queuedFloor = null;
      this.updateFloorDisplays(true);
      return;
    }

    // Cabin is docked at the selected floor: keep/open doors, never slam them in player's face
    if (this.dockedFloor === floor) {
      this.pendingFloor = null;
      this.queuedFloor = null;
      if (this.phase === 'closing' || (this.phase === 'idle' && this.doorOpenRatio < 0.85)) {
        this.phase = 'opening';
        this.holdOpenTimer = 4.5;
        this.audio.playElevatorDoor(true, this.insideCabin);
      } else if (this.phase === 'idle') {
        this.holdOpenTimer = Math.max(this.holdOpenTimer, 4.0);
      }
      this.updateFloorDisplays(true);
      return;
    }

    this.pendingFloor = floor;
    this.targetFloor = floor;
    this.queuedFloor = null;
    this.holdOpenTimer = 0;

    if (this.doorOpenRatio > 0.02) {
      if (this.phase !== 'closing') {
        this.phase = 'closing';
        this.audio.playElevatorDoor(false, this.insideCabin);
      }
    } else {
      this.beginTravelPhase();
    }
    this.updateFloorDisplays(true);
  }

  private beginTravelPhase(): void {
    this.phase = 'moving';
    this.dockedFloor = null;
    this.tripStartY = this.cabinY;
    this.stallUsedThisTrip = false;
    this.isStalled = false;
    this.crossedMidSlabFlicker = false;
    this.nextCableCreakTimer = 1.4 + Math.random() * 1.4;
    this.rideCount++;
    if (this.horrorMode && this.insideCabin) {
      this.cabinFlickerTimer = 0.65;
      this.pendingShakeImpulse = Math.max(this.pendingShakeImpulse, 0.22);
    }
  }

  public toggleDoors(): void {
    if (this.phase === 'moving') return;
    this.audio.playElevatorButton(this.dockedFloor ?? this.getDisplayFloor());
    if (this.doorOpenRatio > 0.5 || this.phase === 'opening') {
      this.pendingFloor = null;
      this.phase = 'closing';
      this.audio.playElevatorDoor(false, this.insideCabin);
    } else {
      this.phase = 'opening';
      this.holdOpenTimer = 5.0;
      this.audio.playElevatorDoor(true, this.insideCabin);
    }
    this.updateFloorDisplays(true);
  }

  public getNearbyInteract(eye: THREE.Vector3, playerPos: THREE.Vector3): ElevatorInteractInfo | null {
    const playerFloor: 1 | 2 | 3 = playerPos.y >= 7.5 ? 3 : playerPos.y >= 2.5 ? 2 : 1;

    if (this.isPlayerOnCabinFloor(playerPos.x, playerPos.y, playerPos.z)) {
      if (this.phase === 'moving') {
        return {
          kind: 'elevator_panel',
          promptText: this.isStalled
            ? `Lift Stalled Between Floors…`
            : `Elevator En Route → Floor ${this.targetFloor}`,
        };
      }
      return {
        kind: 'elevator_panel',
        promptText: 'Press 1 / 2 / 3 for Floor · E to Toggle Doors',
      };
    }

    const callX = ELEVATOR_SHAFT.doorCenterX;
    const callY = (playerFloor - 1) * FLOOR_HEIGHT + 1.35;
    const callZ = ELEVATOR_SHAFT.frontZ + 0.35;
    const d = Math.hypot(eye.x - callX, eye.y - callY, eye.z - callZ);
    if (d < 2.65 && Math.abs(eye.y - callY) < 1.8) {
      if (this.phase === 'idle' && this.dockedFloor === playerFloor && this.doorOpenRatio > 0.85) {
        return {
          kind: 'elevator_call',
          promptText: 'Elevator Open — Step Inside (E · Close)',
        };
      }
      const status =
        this.phase === 'moving'
          ? `En route to ${this.targetFloor}F`
          : `At ${this.getDisplayFloor()}F`;
      return {
        kind: 'elevator_call',
        promptText: `Press E · Call Elevator (${status})`,
      };
    }

    return null;
  }

  public triggerInteractAt(eye: THREE.Vector3, playerPos: THREE.Vector3): boolean {
    const playerFloor: 1 | 2 | 3 = playerPos.y >= 7.5 ? 3 : playerPos.y >= 2.5 ? 2 : 1;

    if (this.isPlayerOnCabinFloor(playerPos.x, playerPos.y, playerPos.z)) {
      if (this.phase === 'moving') return true;
      this.toggleDoors();
      return true;
    }

    const callX = ELEVATOR_SHAFT.doorCenterX;
    const callY = (playerFloor - 1) * FLOOR_HEIGHT + 1.35;
    const callZ = ELEVATOR_SHAFT.frontZ + 0.35;
    const d = Math.hypot(eye.x - callX, eye.y - callY, eye.z - callZ);
    if (d < 2.65 && Math.abs(eye.y - callY) < 1.8) {
      if (this.phase === 'idle' && this.dockedFloor === playerFloor && this.doorOpenRatio > 0.85) {
        this.toggleDoors();
      } else {
        this.callToFloor(playerFloor);
      }
      return true;
    }
    return false;
  }

  public update(dt: number, playerPos: THREE.Vector3): { deltaY: number; insideCabin: boolean } {
    const safeDt = Math.min(dt, 0.05);
    this.runtime += safeDt;
    const prevY = this.cabinY;

    this.insideCabin = this.isPlayerOnCabinFloor(playerPos.x, playerPos.y, playerPos.z);

    // Slower, heavy mechanical door kinematics
    const doorCloseSpeed = this.horrorMode ? 0.58 : 0.66;
    const doorOpenSpeed = this.horrorMode ? 0.52 : 0.62;

    if (this.phase === 'closing') {
      // Prevent player from being trapped in the closing door rails/gap
      if (
        this.doorOpenRatio <= 0.78 &&
        Math.abs(playerPos.x - ELEVATOR_SHAFT.doorCenterX) < 0.95 &&
        playerPos.z >= 13.48 &&
        playerPos.z <= 14.32 &&
        Math.abs(playerPos.y - this.cabinY) < 1.25
      ) {
        if (playerPos.z < 13.94) {
          playerPos.z = Math.min(playerPos.z, 13.44);
        } else {
          playerPos.z = Math.max(playerPos.z, 14.36);
        }
      }

      this.doorOpenRatio = Math.max(0, this.doorOpenRatio - safeDt * doorCloseSpeed);
      if (this.doorOpenRatio <= 0.001) {
        this.doorOpenRatio = 0;
        if (this.pendingFloor !== null && this.pendingFloor !== this.dockedFloor) {
          this.targetFloor = this.pendingFloor;
          this.beginTravelPhase();
        } else {
          this.pendingFloor = null;
          this.phase = 'idle';
        }
      }
    } else if (this.phase === 'opening') {
      this.doorOpenRatio = Math.min(1, this.doorOpenRatio + safeDt * doorOpenSpeed);
      if (this.doorOpenRatio >= 0.999) {
        this.doorOpenRatio = 1;
        this.phase = 'idle';
        this.holdOpenTimer = this.queuedFloor !== null ? 2.4 : 6.0;
      }
    } else if (this.phase === 'moving') {
      const targetY = (this.targetFloor - 1) * FLOOR_HEIGHT;
      const diff = targetY - this.cabinY;
      const dist = Math.abs(diff);
      const traveled = Math.abs(this.cabinY - this.tripStartY);

      if (this.isStalled) {
        this.stallElapsed += safeDt;
        this.velocityY = 0;

        // Mid-silence distant sound cue
        if (!this.stallSilenceCueFired && this.stallElapsed >= 1.35) {
          this.stallSilenceCueFired = true;
          this.onStallSilenceCue?.();
        }
        // Strained shaft cable groan during dark silence
        if (!this.stallCreakFired && this.stallElapsed >= 2.25) {
          this.stallCreakFired = true;
          _cabinPosScratch.x = ELEVATOR_SHAFT.centerX;
          _cabinPosScratch.y = this.cabinY + 2.2;
          _cabinPosScratch.z = ELEVATOR_SHAFT.centerZ;
          this.audio.playElevatorCableCreak(_cabinPosScratch, 0.95);
        }
        // Lights & power begin sputtering back before resuming travel
        if (this.stallElapsed >= this.stallDuration) {
          this.isStalled = false;
          this.cabinFlickerTimer = 0.95;
          this.pendingShakeImpulse = Math.max(this.pendingShakeImpulse, 0.34);
          this.audio.playElevatorPowerOutage(this.insideCabin, true);
          this.audio.playElevatorBrakeClunk(this.insideCabin);
          this.updateFloorDisplays(true);
        }
      } else if (dist < 0.018) {
        this.cabinY = targetY;
        this.velocityY = 0;
        this.dockedFloor = this.targetFloor;
        this.currentFloor = this.targetFloor;
        this.pendingFloor = null;
        this.isStalled = false;
        this.phase = 'opening';
        this.pendingShakeImpulse = Math.max(this.pendingShakeImpulse, 0.18);
        this.audio.playElevatorChime(this.dockedFloor);
        this.audio.playElevatorDoor(true, this.insideCabin);
        this.emitMechanicalNoise(this.dockedFloor, 18.0);
      } else {
        const dir = Math.sign(diff);
        const maxSpeed = this.horrorMode ? 1.08 : 1.32;
        const accel = this.horrorMode ? 0.48 : 0.68;
        const decel = this.horrorMode ? 0.54 : 0.74;
        const desiredSpeed = Math.min(maxSpeed, Math.sqrt(2 * decel * dist));
        const targetVel = dir * desiredSpeed;
        const rate = Math.abs(targetVel) > Math.abs(this.velocityY) ? accel : decel * 1.35;
        if (this.velocityY < targetVel) {
          this.velocityY = Math.min(targetVel, this.velocityY + rate * safeDt);
        } else {
          this.velocityY = Math.max(targetVel, this.velocityY - rate * safeDt);
        }
        const prevMoveY = this.cabinY;
        const nextY = THREE.MathUtils.clamp(prevMoveY + this.velocityY * safeDt, 0, 10.0);
        const crossedTarget = (targetY - prevMoveY) * (targetY - nextY) <= 0;
        if (crossedTarget) {
          this.cabinY = targetY;
          this.velocityY = 0;
          this.dockedFloor = this.targetFloor;
          this.currentFloor = this.targetFloor;
          this.pendingFloor = null;
          this.isStalled = false;
          this.phase = 'opening';
          this.pendingShakeImpulse = Math.max(this.pendingShakeImpulse, 0.18);
          this.audio.playElevatorChime(this.dockedFloor);
          this.audio.playElevatorDoor(true, this.insideCabin);
          this.emitMechanicalNoise(this.dockedFloor, 18.0);
        } else {
          this.cabinY = nextY;
          this.currentFloor = this.getDisplayFloor();
        }

        // Occasional cable creaks & slab-crossing flicker during tense slow travel
        this.nextCableCreakTimer -= safeDt;
        if (this.nextCableCreakTimer <= 0) {
          this.nextCableCreakTimer = 1.65 + Math.random() * 1.9;
          _cabinPosScratch.x = ELEVATOR_SHAFT.centerX;
          _cabinPosScratch.y = this.cabinY + 2.4;
          _cabinPosScratch.z = ELEVATOR_SHAFT.centerZ;
          this.audio.playElevatorCableCreak(_cabinPosScratch, this.insideCabin ? 0.85 : 0.45);
        }

        if (
          this.horrorMode &&
          !this.crossedMidSlabFlicker &&
          (Math.abs(this.cabinY - 2.5) < 0.25 || Math.abs(this.cabinY - 7.5) < 0.25)
        ) {
          this.crossedMidSlabFlicker = true;
          if (Math.random() < 0.65) {
            this.cabinFlickerTimer = 0.85;
          }
        }

        // Unpredictable mid-shaft stall when player rides in gameplay mode
        if (
          this.horrorMode &&
          this.insideCabin &&
          !this.stallUsedThisTrip &&
          traveled > 1.4 &&
          dist > 1.55
        ) {
          const stallProbPerSec = this.rideCount >= 2 ? 0.26 : 0.14;
          if (Math.random() < stallProbPerSec * safeDt) {
            this.triggerMidShaftStall(3.7 + Math.random() * 1.4);
          }
        }
      }
    } else if (this.phase === 'idle') {
      this.velocityY = 0;
      this.isStalled = false;
      if (this.holdOpenTimer > 0) {
        this.holdOpenTimer = Math.max(0, this.holdOpenTimer - safeDt);
        if (this.holdOpenTimer === 0 && this.queuedFloor !== null && this.queuedFloor !== this.dockedFloor) {
          const nextQueued = this.queuedFloor;
          this.queuedFloor = null;
          this.selectFloor(nextQueued, false);
        }
      }
    }

    if (this.cabinFlickerTimer > 0) {
      this.cabinFlickerTimer = Math.max(0, this.cabinFlickerTimer - safeDt);
    }

    // Compute realistic mechanical vibration for cabin walls, doors & rider floor feel
    const isMoving = this.phase === 'moving';
    const isDoorsMoving = this.phase === 'closing' || this.phase === 'opening';
    let vib = 0;
    if (isMoving) {
      if (this.isStalled) {
        if (this.stallElapsed < 0.45) {
          vib = 0.95 * (1 - this.stallElapsed / 0.45);
        } else if (this.stallElapsed > this.stallDuration - 0.55) {
          vib = 0.55;
        } else {
          vib = 0.04;
        }
      } else {
        const speedFrac = Math.min(1, Math.abs(this.velocityY) / 1.15);
        const startStrain = Math.abs(this.velocityY) > 0.05 && Math.abs(this.velocityY) < 0.65 ? 0.3 : 0;
        vib = 0.24 + speedFrac * 0.44 + startStrain;
      }
    } else if (isDoorsMoving) {
      vib = 0.14;
    }
    this.cabinVibrationLevel = vib;

    const jitterScale = this.horrorMode ? vib * 0.0085 : 0;
    const jx =
      Math.sin(this.runtime * 37.0) * 0.6 + Math.cos(this.runtime * 61.0) * 0.4;
    const jz =
      Math.cos(this.runtime * 43.0) * 0.6 + Math.sin(this.runtime * 53.0) * 0.4;
    this.cabinGroup.position.set(
      ELEVATOR_SHAFT.centerX + jx * jitterScale,
      this.cabinY,
      ELEVATOR_SHAFT.centerZ + jz * jitterScale
    );
    this.cabinGroup.rotation.set(
      jz * jitterScale * 0.18,
      0,
      jx * jitterScale * 0.22
    );

    const isIdleFullySettled =
      this.phase === 'idle' && (this.doorOpenRatio >= 0.999 || this.doorOpenRatio <= 0.001);
    if (!isIdleFullySettled || this.doorsDirty) {
      const doorRattle = (isMoving || isDoorsMoving ? vib : 0) * Math.sin(this.runtime * 49.0) * 0.0045;
      this.syncDoorsGeometry(doorRattle, playerPos);
      this.doorsDirty = !isIdleFullySettled;
    }

    if (
      this.isStalled ||
      this.cabinFlickerTimer > 0 ||
      this.phase !== 'idle' ||
      this.lightingDirty
    ) {
      this.updateCabinLighting();
      this.lightingDirty = this.isStalled || this.cabinFlickerTimer > 0 || this.phase !== 'idle';
    }
    this.updateFloorDisplays(false);

    if (isMoving || this.lastMotorFloorSound) {
      const speedNorm = Math.min(1, Math.abs(this.velocityY) / 1.2);
      this.audio.updateElevatorMotor(isMoving, speedNorm, this.insideCabin, this.isStalled);
      this.lastMotorFloorSound = isMoving;
    }

    return {
      deltaY: this.cabinY - prevY,
      insideCabin: this.insideCabin,
    };
  }

  private updateCabinLighting(): void {
    const t = this.runtime;
    const ledDim = 1 - this.blackoutDim;
    const lightDim = 1 - this.blackoutDim * 0.96;
    const emergDim = 1 - this.blackoutDim * 0.88;

    if (this.isStalled) {
      const inDark =
        this.stallElapsed >= 0.35 && this.stallElapsed <= this.stallDuration - 0.75;
      if (inDark) {
        // Eerie emergency red strip only — dim crimson wash preserves cabin readability
        this.cabinLedMat.emissiveIntensity = 0.02 * ledDim;
        this.cabinEmergMat.emissiveIntensity = (1.65 + Math.sin(t * 6.5) * 0.45) * emergDim;
        this.cabinLight.color.setHex(0xff2838);
        this.cabinLight.intensity = (2.3 + Math.sin(t * 7.2) * 0.35) * lightDim;
        return;
      }
      // Violent electrical sputter into/out of blackout
      const sputter = Math.sin(t * 58) * Math.cos(t * 31) > -0.1 ? 1.0 : 0.08;
      this.cabinLedMat.emissiveIntensity = 0.9 * sputter * ledDim;
      this.cabinEmergMat.emissiveIntensity = 1.6 * emergDim;
      this.cabinLight.color.setHex(sputter > 0.5 ? 0xcce2ff : 0xff2838);
      this.cabinLight.intensity = (sputter > 0.5 ? 7.8 : 2.5) * lightDim;
      return;
    }

    if (this.cabinFlickerTimer > 0) {
      const n = Math.sin(t * 47) * 0.5 + Math.cos(t * 29) * 0.5;
      const factor = n < -0.25 ? 0.18 : n < 0.2 ? 0.68 : 1.0;
      this.cabinLedMat.emissiveIntensity = 1.15 * factor * ledDim;
      this.cabinEmergMat.emissiveIntensity = 1.4 * emergDim;
      this.cabinLight.color.setHex(0xd9ecff);
      this.cabinLight.intensity = 9.8 * factor * lightDim;
      return;
    }

    this.cabinLedMat.emissiveIntensity = 1.15 * ledDim;
    this.cabinEmergMat.emissiveIntensity = 1.4 * emergDim;
    this.cabinLight.color.setHex(0xd9ecff);
    this.cabinLight.intensity =
      (this.phase === 'moving' ? 9.2 + Math.sin(this.cabinY * 5.0 + t * 3.0) * 0.55 : 10.0) * lightDim;
  }

  private emitMechanicalNoise(floor: 1 | 2 | 3, radius: number): void {
    this.noiseVec.set(ELEVATOR_SHAFT.doorCenterX, (floor - 1) * FLOOR_HEIGHT, ELEVATOR_SHAFT.frontZ + 0.5);
    this.onNoise(this.noiseVec, radius);
  }

  private playerOverlapsCollider(playerPos: THREE.Vector3 | undefined, c: AABBCollider): boolean {
    if (!playerPos) return false;
    const r = 0.36;
    return (
      playerPos.x + r > c.minX &&
      playerPos.x - r < c.maxX &&
      playerPos.z + r > c.minZ &&
      playerPos.z - r < c.maxZ &&
      playerPos.y + 1.82 > c.minY &&
      playerPos.y + 0.2 < c.maxY
    );
  }

  private syncDoorsGeometry(rattle = 0, playerPos?: THREE.Vector3): void {
    const slideOffset = this.doorOpenRatio * 0.84;
    const cabHalf = (ELEVATOR_SHAFT.doorWidth * 0.5 + 0.02) * 0.5;
    this.cabinLeftDoor.position.x = -cabHalf - slideOffset - rattle;
    this.cabinRightDoor.position.x = cabHalf + slideOffset + rattle;
    this.cabinDoorCol.minY = this.cabinY;
    this.cabinDoorCol.maxY = this.cabinY + ELEVATOR_SHAFT.doorHeight;
    const cabBlocked = this.doorOpenRatio < 0.72 && !this.playerOverlapsCollider(playerPos, this.cabinDoorCol);
    this.cabinDoorCol.active = cabBlocked;
    this.cabinDoorCol.blocksSight = cabBlocked;

    for (const ld of this.landingDoors) {
      const isAtThisFloor =
        this.phase !== 'moving' &&
        Math.abs(this.cabinY - (ld.floor - 1) * FLOOR_HEIGHT) < 0.08;
      const openFrac = isAtThisFloor ? this.doorOpenRatio : 0;
      const slide = openFrac * 0.84;
      ld.leftDoor.position.x = ELEVATOR_SHAFT.centerX - cabHalf - slide;
      ld.rightDoor.position.x = ELEVATOR_SHAFT.centerX + cabHalf + slide;

      const blocked = openFrac < 0.68 && !this.playerOverlapsCollider(playerPos, ld.collider);
      ld.collider.active = blocked;
      ld.collider.blocksSight = blocked;
    }
  }

  private updateFloorDisplays(force: boolean): void {
    const dispFloor = this.getDisplayFloor();
    const dirSymbol = this.isStalled
      ? '!'
      : this.phase === 'moving'
      ? this.targetFloor > dispFloor || this.velocityY > 0.05
        ? '▲'
        : '▼'
      : '•';
    const key = `${dispFloor}_${dirSymbol}_${this.phase}_${this.isStalled ? 1 : 0}_${this.targetFloor}_${this.pendingFloor ?? 0}`;
    if (!force && key === this.lastDisplayKey) return;
    this.lastDisplayKey = key;

    const drawScreen = (ctx: CanvasRenderingContext2D, tex: THREE.CanvasTexture) => {
      ctx.fillStyle = '#070b10';
      ctx.fillRect(0, 0, 256, 96);
      ctx.strokeStyle = this.isStalled ? '#991b1b' : '#334155';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, 248, 88);
      ctx.fillStyle = this.isStalled
        ? '#f87171'
        : this.phase === 'moving'
        ? '#fbbf24'
        : '#38bdf8';
      ctx.font = 'bold 46px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.isStalled ? '! ERR' : `${dirSymbol} ${dispFloor}F`, 128, 49);
      tex.needsUpdate = true;
    };

    drawScreen(this.cabinIndicatorCtx, this.cabinIndicatorTex);

    for (const ld of this.landingDoors) {
      drawScreen(ld.indicatorCtx, ld.indicatorTex);
      const isTarget = this.pendingFloor === ld.floor && this.phase !== 'idle';
      ld.callButtonMat.emissive.setHex(this.isStalled ? 0xdc2626 : isTarget ? 0xfbbf24 : 0x0284c7);
      ld.callButtonMat.emissiveIntensity = isTarget ? 2.2 : 0.45;
    }

    for (const [fl, mat] of this.cabinFloorButtons.entries()) {
      const selected =
        (this.phase === 'moving' || this.phase === 'closing') && this.targetFloor === fl;
      const activeHere = this.phase === 'idle' && dispFloor === fl;
      mat.color.setHex(selected ? 0xfbbf24 : activeHere ? 0x38bdf8 : 0x64748b);
      mat.emissive.setHex(selected ? 0xf59e0b : activeHere ? 0x0284c7 : 0x1e293b);
      mat.emissiveIntensity = selected ? 2.4 : activeHere ? 1.5 : 0.35;
    }
  }

  public getHudState(): ElevatorHudState {
    return {
      insideCabin: this.insideCabin,
      currentFloor: this.currentFloor,
      displayFloor: this.getDisplayFloor(),
      targetFloor: this.targetFloor,
      phase: this.phase,
      doorsOpen: this.doorOpenRatio > 0.72,
      stalled: this.isStalled,
    };
  }

  public dispose(): void {
    this.disposableGeos.forEach((g) => g.dispose());
    this.disposableMats.forEach((m) => m.dispose());
    this.disposableTexs.forEach((t) => t.dispose());
  }
}
