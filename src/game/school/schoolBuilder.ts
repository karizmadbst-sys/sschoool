import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HorrorAudio } from '../audio/horrorAudio';
import { MaterialLibrary } from '../materials/materialLibrary';
import {
  AABBCollider,
  DoorInteractable,
  FLOOR_HEIGHT,
  GraphicsQuality,
  KeycardInteractable,
  LockerInteractable,
  StairRamp,
} from '../types';
import { ElevatorSystem } from './elevatorSystem';
import { buildSchoolAtmosphereDetails } from './schoolAtmosphereDetails';
import { SchoolBlueprint, WallSegmentSpec } from './schoolLayout';

export interface LightAnchor {
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  dist: number;
  flickerPhase?: number;
  isEmergency?: boolean;
  protectedNav?: boolean;
  outageUntil?: number;
  flickerBurstUntil?: number;
  emergencyPulseUntil?: number;
  nextAutoFaultAt?: number;
}

export interface BuiltSchool {
  root: THREE.Group;
  colliders: AABBCollider[];
  collidersByFloor: Map<1 | 2 | 3, AABBCollider[]>;
  stairs: StairRamp[];
  doors: DoorInteractable[];
  lockers: LockerInteractable[];
  keycards: KeycardInteractable[];
  elevator: ElevatorSystem;
  accentLights: THREE.PointLight[];
  sunLight: THREE.DirectionalLight;
  ventPositions: THREE.Vector3[];
  dripPositions: THREE.Vector3[];
  brokenWindowPositions: THREE.Vector3[];
  triggerSparkAt: (worldPos: THREE.Vector3) => void;
  triggerDebrisFallAt: (worldPos: THREE.Vector3) => void;
  triggerNearbyChairFall: (playerPos: THREE.Vector3, outPos?: THREE.Vector3) => THREE.Vector3 | null;
  updateDynamicLights: (
    camPos: THREE.Vector3,
    elapsed?: number,
    snakePos?: THREE.Vector3,
    structuralVibration?: number,
    dt?: number,
    blackoutFactor?: number,
    violentFlicker?: number,
    finalChaseActive?: boolean
  ) => void;
  applyQuality: (q: GraphicsQuality) => void;
  triggerLightEventAt: (
    worldPos: THREE.Vector3,
    kind: 'flicker' | 'blackout' | 'emergency' | 'cascade_blackout' | 'corridor_red',
    duration: number,
    elapsed: number,
    outPos?: THREE.Vector3
  ) => THREE.Vector3 | null;
  dispose: () => void;
}

function makeBoxGeo(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  uvScale = 0.25
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    if (ny > 0.5) {
      uv.setXY(i, (px + w * 0.5) * uvScale, (pz + d * 0.5) * uvScale);
    } else if (nx > 0.5) {
      uv.setXY(i, (pz + d * 0.5) * uvScale, (py + h * 0.5) * uvScale);
    } else {
      uv.setXY(i, (px + w * 0.5) * uvScale, (py + h * 0.5) * uvScale);
    }
  }
  geo.translate(x, y, z);
  return geo;
}

export function buildSchoolWorld(
  blueprint: SchoolBlueprint,
  mats: MaterialLibrary,
  quality: GraphicsQuality,
  isSoftwareGl: boolean,
  audio: HorrorAudio = new HorrorAudio(),
  onMechanicalNoise: (pos: THREE.Vector3, radius: number) => void = () => {}
): BuiltSchool {
  const root = new THREE.Group();
  const disposableGeos: THREE.BufferGeometry[] = [];
  const colliders: AABBCollider[] = [];
  const doors: DoorInteractable[] = [];
  const lockers: LockerInteractable[] = [];
  const keycards: KeycardInteractable[] = [];
  const accentLights: THREE.PointLight[] = [];
  const doorLeaves: THREE.Mesh[] = [];
  const keycardLights: THREE.PointLight[] = [];
  const medHighMeshes: THREE.Object3D[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };

  // Bucket static geometries by material for ultra-low draw calls
  const buckets = {
    terrazzo: [] as THREE.BufferGeometry[],
    gym: [] as THREE.BufferGeometry[],
    courtyard: [] as THREE.BufferGeometry[],
    concrete: [] as THREE.BufferGeometry[],
    lab: [] as THREE.BufferGeometry[],
    wall: [] as THREE.BufferGeometry[],
    steel: [] as THREE.BufferGeometry[],
    oak: [] as THREE.BufferGeometry[],
    glass: [] as THREE.BufferGeometry[],
    brokenGlass: [] as THREE.BufferGeometry[],
    chalkboard: [] as THREE.BufferGeometry[],
    emergency: [] as THREE.BufferGeometry[],
  };

  // ---------------------------------------------------------------------------
  // 1. FLOOR SLABS
  // ---------------------------------------------------------------------------
  for (const s of blueprint.slabs) {
    const w = s.maxX - s.minX;
    const d = s.maxZ - s.minZ;
    const h = s.thickness ?? 0.4;
    const cx = (s.minX + s.maxX) * 0.5;
    const cz = (s.minZ + s.maxZ) * 0.5;
    const cy = s.y - h * 0.5;
    const geo = makeBoxGeo(w, h, d, cx, cy, cz, 0.25);
    buckets[s.material].push(geo);

    if (s.y > 0.1) {
      colliders.push({
        id: `slab_${s.y}_${cx}_${cz}`,
        minX: s.minX,
        maxX: s.maxX,
        minY: s.y - h,
        maxY: s.y,
        minZ: s.minZ,
        maxZ: s.maxZ,
        blocksSight: true,
        active: true,
        tag: 'floor',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 2. WALL SEGMENTS (with Doorways, Complete Steel Frames & Sunlit Windows)
  // ---------------------------------------------------------------------------
  const addWallCollider = (
    id: string,
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    blocksSight = true,
    tag: AABBCollider['tag'] = 'wall'
  ) => {
    colliders.push({
      id,
      minX: cx - w * 0.5,
      maxX: cx + w * 0.5,
      minY: cy - h * 0.5,
      maxY: cy + h * 0.5,
      minZ: cz - d * 0.5,
      maxZ: cz + d * 0.5,
      blocksSight,
      active: true,
      tag,
    });
  };

  const buildWallSegment = (spec: WallSegmentSpec, idx: number) => {
    const baseY = (spec.floor - 1) * FLOOR_HEIGHT;
    const wallH = spec.height ?? 4.6;
    const thick = spec.thickness ?? 0.34;
    const dx = spec.x2 - spec.x1;
    const dz = spec.z2 - spec.z1;
    const len = Math.hypot(dx, dz);
    const isHorizontalX = Math.abs(dx) >= Math.abs(dz);
    const cx = (spec.x1 + spec.x2) * 0.5;
    const cz = (spec.z1 + spec.z2) * 0.5;

    if (spec.hasDoorway) {
      const doorW = spec.doorWidth ?? 2.6;
      const doorH = 3.0;
      const sideLen = Math.max(0.2, (len - doorW) * 0.5);
      const offset = doorW * 0.5 + sideLen * 0.5;

      // Left & Right wall piers
      for (const sign of [-1, 1]) {
        const px = isHorizontalX ? cx + sign * offset : cx;
        const pz = isHorizontalX ? cz : cz + sign * offset;
        const bw = isHorizontalX ? sideLen : thick;
        const bd = isHorizontalX ? thick : sideLen;
        buckets.wall.push(makeBoxGeo(bw, wallH, bd, px, baseY + wallH * 0.5, pz, 0.22));
        addWallCollider(`wall_${idx}_${sign}`, px, baseY + wallH * 0.5, pz, bw, wallH, bd);
      }

      // Header transom above doorway
      const headH = wallH - doorH;
      const hw = isHorizontalX ? doorW : thick;
      const hd = isHorizontalX ? thick : doorW;
      buckets.wall.push(makeBoxGeo(hw, headH, hd, cx, baseY + doorH + headH * 0.5, cz, 0.22));
      addWallCollider(`wall_hdr_${idx}`, cx, baseY + doorH + headH * 0.5, cz, hw, headH, hd);

      // Complete 3-sided Steel Doorframe (Left jamb, Right jamb, Top lintel)
      const frameThick = 0.08;
      for (const sign of [-1, 1]) {
        const fx = isHorizontalX ? cx + sign * (doorW * 0.5 - frameThick * 0.5) : cx;
        const fz = isHorizontalX ? cz : cz + sign * (doorW * 0.5 - frameThick * 0.5);
        buckets.steel.push(
          makeBoxGeo(
            isHorizontalX ? frameThick : thick + 0.06,
            doorH,
            isHorizontalX ? thick + 0.06 : frameThick,
            fx,
            baseY + doorH * 0.5,
            fz,
            0.5
          )
        );
      }
      buckets.steel.push(
        makeBoxGeo(
          isHorizontalX ? doorW : thick + 0.06,
          frameThick,
          isHorizontalX ? thick + 0.06 : doorW,
          cx,
          baseY + doorH - frameThick * 0.5,
          cz,
          0.5
        )
      );

      if (spec.isExitWall) {
        // Illuminated Emergency Exit sign above Main Exit Door
        buckets.emergency.push(makeBoxGeo(1.5, 0.36, 0.14, cx, baseY + doorH + 0.42, cz - 0.26, 0.5));
      }
    } else if (spec.hasWindow && len > 6) {
      // Tall sunlit school window bays
      const sillH = 1.05;
      const lintelH = 0.95;
      const winH = wallH - sillH - lintelH;
      const bw = isHorizontalX ? len : thick;
      const bd = isHorizontalX ? thick : len;

      buckets.wall.push(makeBoxGeo(bw, sillH, bd, cx, baseY + sillH * 0.5, cz, 0.22));
      buckets.wall.push(makeBoxGeo(bw, lintelH, bd, cx, baseY + wallH - lintelH * 0.5, cz, 0.22));

      const bays = Math.max(2, Math.floor(len / 6));
      const bayLen = len / bays;
      for (let b = 0; b <= bays; b++) {
        const t = -len * 0.5 + b * bayLen;
        const mx = isHorizontalX ? cx + t : cx;
        const mz = isHorizontalX ? cz : cz + t;
        buckets.wall.push(
          makeBoxGeo(
            isHorizontalX ? 0.5 : thick,
            winH,
            isHorizontalX ? thick : 0.5,
            mx,
            baseY + sillH + winH * 0.5,
            mz,
            0.22
          )
        );
      }

      // Build each window bay individually; shatter ~35% of bays with remaining jagged 3D glass shards
      for (let b = 0; b < bays; b++) {
        const bayCenterT = -len * 0.5 + (b + 0.5) * bayLen;
        const bx = isHorizontalX ? cx + bayCenterT : cx;
        const bz = isHorizontalX ? cz : cz + bayCenterT;
        const paneLen = Math.max(0.8, bayLen - 0.52);
        const midY = baseY + sillH + winH * 0.5;
        const isShattered = (idx + b) % 3 === 1;

        if (!isShattered) {
          buckets.glass.push(
            makeBoxGeo(
              isHorizontalX ? paneLen : 0.05,
              winH,
              isHorizontalX ? 0.05 : paneLen,
              bx,
              midY,
              bz,
              0.2
            )
          );
        } else {
          // Jagged triangular glass shards sticking into frame top, bottom & corners
          const shardConfigs: Array<{ offAlong: number; offY: number; w: number; h: number; tilt: number }> = [
            { offAlong: -paneLen * 0.34, offY: -winH * 0.36, w: paneLen * 0.28, h: winH * 0.38, tilt: 0.22 },
            { offAlong: paneLen * 0.32, offY: -winH * 0.34, w: paneLen * 0.32, h: winH * 0.42, tilt: -0.26 },
            { offAlong: -paneLen * 0.26, offY: winH * 0.36, w: paneLen * 0.34, h: winH * 0.34, tilt: -0.18 },
            { offAlong: paneLen * 0.28, offY: winH * 0.38, w: paneLen * 0.24, h: winH * 0.30, tilt: 0.25 },
          ];
          for (const sh of shardConfigs) {
            const sg = new THREE.ConeGeometry(sh.w * 0.55, sh.h, 3);
            sg.scale(1.0, 1.0, 0.08);
            sg.rotateZ(sh.offY > 0 ? Math.PI + sh.tilt : sh.tilt);
            if (!isHorizontalX) sg.rotateY(Math.PI / 2);
            sg.translate(
              isHorizontalX ? bx + sh.offAlong : bx,
              midY + sh.offY,
              isHorizontalX ? bz : bz + sh.offAlong
            );
            buckets.brokenGlass.push(sg);
          }
        }
      }

      // Physical collider (blocks walking, allows sight through windows)
      addWallCollider(`wall_win_sill_${idx}`, cx, baseY + wallH * 0.5, cz, bw, wallH, bd, false);
    } else {
      const bw = isHorizontalX ? len : thick;
      const bd = isHorizontalX ? thick : len;
      buckets.wall.push(makeBoxGeo(bw, wallH, bd, cx, baseY + wallH * 0.5, cz, 0.22));
      addWallCollider(`wall_solid_${idx}`, cx, baseY + wallH * 0.5, cz, bw, wallH, bd, true);
    }
  };

  blueprint.walls.forEach((w, idx) => buildWallSegment(w, idx));

  // ---------------------------------------------------------------------------
  // 3. BALCONY & STAIRWELL GUARDRAILS + ATRIUM COLUMNS
  // ---------------------------------------------------------------------------
  const addRailing = (x1: number, z1: number, x2: number, z2: number, y: number) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.15) return;
    const isX = Math.abs(dx) >= Math.abs(dz);
    const cx = (x1 + x2) * 0.5;
    const cz = (z1 + z2) * 0.5;
    buckets.steel.push(
      makeBoxGeo(isX ? len : 0.12, 0.08, isX ? 0.12 : len, cx, y + 1.05, cz, 0.5),
      makeBoxGeo(isX ? len : 0.08, 0.05, isX ? 0.08 : len, cx, y + 0.55, cz, 0.5)
    );
    const posts = Math.max(2, Math.floor(len / 2.2));
    for (let i = 0; i <= posts; i++) {
      const t = -len * 0.5 + (i / posts) * len;
      buckets.steel.push(
        makeBoxGeo(0.08, 1.05, 0.08, isX ? cx + t : cx, y + 0.525, isX ? cz : cz + t, 0.5)
      );
    }
    buckets.glass.push(
      makeBoxGeo(isX ? len : 0.04, 0.9, isX ? 0.04 : len, cx, y + 0.5, cz, 0.5)
    );
    addWallCollider(
      `rail_${y}_${cx}_${cz}`,
      cx,
      y + 0.65,
      cz,
      isX ? len : 0.26,
      1.3,
      isX ? 0.26 : len,
      false,
      'railing'
    );
  };

  // Floor 2 Atrium Railings
  addRailing(-9, -8.5, -2.7, -8.5, 5.0);
  addRailing(2.7, -8.5, 9, -8.5, 5.0);
  addRailing(-9, 8.5, 4.15, 8.5, 5.0);
  addRailing(8.45, 8.5, 9.0, 8.5, 5.0);
  addRailing(-9, -8.5, -9, 8.5, 5.0);
  addRailing(9, -8.5, 9, 8.5, 5.0);

  // Floor 3 Atrium Railings
  addRailing(-9, -8.5, 4.15, -8.5, 10.0);
  addRailing(8.45, -8.5, 9.0, -8.5, 10.0);
  addRailing(-9, 8.5, 9, 8.5, 10.0);
  addRailing(-9, -8.5, -9, 8.5, 10.0);
  addRailing(9, -8.5, 9, 8.5, 10.0);

  // Floor 2 Gym Mezzanine Viewing Railing
  addRailing(-21, -38.5, -21, -20.8, 5.0);
  addRailing(-50, -20.5, -21, -20.5, 5.0);

  // West & East Stairwell Shaft Safety Railings (prevents falling off 2F/3F landings into stairwell voids)
  // Floor 2 South Landing (Z=11.2 overlooks F1->F2 stairs)
  addRailing(-49, 11.2, -41, 11.2, 5.0);
  addRailing(41, 11.2, 49, 11.2, 5.0);
  // Floor 3 North Landing (Z=-1.5 overlooks F2 stairwell void)
  addRailing(-49, -1.5, -41, -1.5, 10.0);
  addRailing(41, -1.5, 49, -1.5, 10.0);
  // Floor 3 South Landing (Z=11.2, guards open side next to top of F2->F3 stairs)
  addRailing(-49, 11.2, -44.85, 11.2, 10.0);
  addRailing(44.85, 11.2, 49, 11.2, 10.0);

  // 4 Monumental Atrium Pillars spanning all 3 floors (y=0..15)
  for (const [px, pz] of [
    [-9.2, -8.7],
    [9.2, -8.7],
    [-9.2, 8.7],
    [9.2, 8.7],
  ]) {
    buckets.concrete.push(makeBoxGeo(0.75, 15.0, 0.75, px, 7.5, pz, 0.3));
    addWallCollider(`pillar_${px}_${pz}`, px, 7.5, pz, 0.75, 15.0, 0.75, true);
  }

  // ---------------------------------------------------------------------------
  // 4. STAIRCASES (24 Architectural Treads, Sloped Stringers, Handrails & Tight Colliders)
  // ---------------------------------------------------------------------------
  for (const st of blueprint.stairs) {
    const w = st.maxX - st.minX;
    const d = st.maxZ - st.minZ;
    const rise = st.topY - st.bottomY;
    const steps = 24;
    const stepH = rise / steps;
    const stepD = d / steps;
    const cx = (st.minX + st.maxX) * 0.5;
    const cz = (st.minZ + st.maxZ) * 0.5;
    const midY = (st.bottomY + st.topY) * 0.5;
    const slopeAngle = Math.atan2(rise, d);
    const slopeLen = Math.hypot(d, rise);
    const tiltX = st.axis === 'z-' ? slopeAngle : -slopeAngle;

    for (let i = 0; i < steps; i++) {
      const frac = (i + 0.5) / steps;
      const zPos = st.axis === 'z-' ? st.maxZ - frac * d : st.minZ + frac * d;
      const yTop = st.bottomY + (i + 1) * stepH;
      // Solid overlapping concrete riser/tread block
      buckets.concrete.push(
        makeBoxGeo(w - 0.14, stepH + 0.24, stepD + 0.05, cx, yTop - (stepH + 0.24) * 0.5, zPos, 0.4)
      );
      // Dark steel anti-slip nosing trim along the leading step edge
      const noseZ =
        st.axis === 'z-' ? zPos + stepD * 0.44 : zPos - stepD * 0.44;
      buckets.steel.push(
        makeBoxGeo(w - 0.16, 0.028, 0.055, cx, yTop + 0.005, noseZ, 0.5)
      );
    }

    // Sloped concrete structural soffit/stringer beneath stairs for clean underside silhouette
    const soffit = new THREE.BoxGeometry(w - 0.18, 0.34, slopeLen);
    soffit.rotateX(tiltX);
    soffit.translate(cx, midY - 0.26, cz);
    buckets.concrete.push(soffit);

    // Architectural sloped handrails, mid-rails, stanchions & 8-segment slope-matched colliders
    const railBlocks = 8;
    const segD = d / railBlocks;
    const posts = 6;
    for (const sx of [st.minX + 0.08, st.maxX - 0.08]) {
      const topRail = new THREE.BoxGeometry(0.09, 0.07, slopeLen);
      topRail.rotateX(tiltX);
      topRail.translate(sx, midY + 1.02, cz);
      buckets.steel.push(topRail);

      const midRail = new THREE.BoxGeometry(0.06, 0.05, slopeLen);
      midRail.rotateX(tiltX);
      midRail.translate(sx, midY + 0.56, cz);
      buckets.steel.push(midRail);

      const stringer = new THREE.BoxGeometry(0.11, 0.24, slopeLen);
      stringer.rotateX(tiltX);
      stringer.translate(sx, midY + 0.02, cz);
      buckets.steel.push(stringer);

      for (let p = 0; p <= posts; p++) {
        const pf = p / posts;
        const pz = st.axis === 'z-' ? st.maxZ - pf * d : st.minZ + pf * d;
        const py = st.bottomY + pf * rise;
        buckets.steel.push(makeBoxGeo(0.07, 1.04, 0.07, sx, py + 0.52, pz, 0.5));
      }

      for (let b = 0; b < railBlocks; b++) {
        const f0 = b / railBlocks;
        const f1 = (b + 1) / railBlocks;
        const zCenter =
          st.axis === 'z-'
            ? st.maxZ - ((f0 + f1) * 0.5) * d
            : st.minZ + ((f0 + f1) * 0.5) * d;
        const yMinSeg = st.bottomY + f0 * rise;
        const yMaxSeg = st.bottomY + f1 * rise + 1.15;
        colliders.push({
          id: `st_rail_${st.id}_${sx}_${b}`,
          minX: sx - 0.11,
          maxX: sx + 0.11,
          minY: yMinSeg,
          maxY: yMaxSeg,
          minZ: zCenter - segD * 0.5,
          maxZ: zCenter + segD * 0.5,
          blocksSight: false,
          active: true,
          tag: 'railing',
        });
      }
    }
  }

  // Selective Red Emergency Wall Sconces at Stairwells, Elevator Lobbies, Labs & Main Exit
  for (const [ex, ey, ez, ew, ed] of [
    [-26.5, 3.25, 14.26, 0.34, 0.12],
    [-26.5, 8.25, 14.26, 0.34, 0.12],
    [-26.5, 13.25, 14.26, 0.34, 0.12],
    [-40.77, 4.22, -8.0, 0.12, 0.45],
    [-40.77, 9.22, -8.0, 0.12, 0.45],
    [-40.77, 14.22, -8.0, 0.12, 0.45],
    [40.77, 4.22, -8.0, 0.12, 0.45],
    [40.77, 9.22, -8.0, 0.12, 0.45],
    [40.77, 14.22, -8.0, 0.12, 0.45],
    [-35.5, 9.22, 20.27, 0.52, 0.12],
    [35.5, 14.22, -20.27, 0.52, 0.12],
  ] as const) {
    buckets.emergency.push(makeBoxGeo(ew, 0.18, ed, ex, ey, ez, 0.5));
  }

  // Classroom & Lab Wall Chalkboards (flush against solid non-window interior walls)
  for (const [bx, by, bz, bw, rotY] of [
    [-21.21, 2.2, -1.65, 4.2, -Math.PI / 2], // Classroom 103
    [-0.21, 7.2, 29.0, 4.8, -Math.PI / 2], // Room 201
    [0.21, 7.2, 29.0, 4.8, Math.PI / 2], // Room 202
    [-27.5, 7.2, 20.71, 4.8, 0], // 2F Biology Lab north wall
    [26.9, 7.2, 32.79, 4.6, Math.PI], // Classroom 205
    [44.1, 7.2, 32.79, 4.6, Math.PI], // Classroom 206
    [35.29, 7.2, 40.0, 3.8, -Math.PI / 2], // Seminar 2A
    [35.71, 7.2, 40.0, 3.8, Math.PI / 2], // Seminar 2B
    [-0.21, 12.2, 29.0, 4.8, -Math.PI / 2], // 3F Art Studio
    [0.21, 12.2, 29.0, 4.8, Math.PI / 2], // 3F Computer Lab
    [-27.5, 12.2, 20.71, 4.8, 0], // 3F Chemistry Lab north wall
    [26.9, 12.2, 32.79, 4.6, Math.PI], // Classroom 308
    [44.1, 12.2, 32.79, 4.6, Math.PI], // Classroom 309
    [35.29, 12.2, 40.0, 3.8, -Math.PI / 2], // Lecture 304A
    [35.71, 12.2, 40.0, 3.8, Math.PI / 2], // Lecture 304B
  ] as const) {
    const boardG = new THREE.BoxGeometry(bw, 1.65, 0.08);
    boardG.rotateY(rotY);
    boardG.translate(bx, by, bz);
    buckets.chalkboard.push(boardG);

    const ledgeG = new THREE.BoxGeometry(bw + 0.2, 0.12, 0.16);
    ledgeG.translate(0, -0.86, 0.04);
    ledgeG.rotateY(rotY);
    ledgeG.translate(bx, by, bz);
    buckets.oak.push(ledgeG);
  }

  // ---------------------------------------------------------------------------
  // 5. MERGE STATIC ARCHITECTURAL GEOMETRY BUCKETS
  // ---------------------------------------------------------------------------
  const flushBucket = (
    geos: THREE.BufferGeometry[],
    mat: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean
  ) => {
    if (geos.length === 0) return;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;
    trackGeo(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    root.add(mesh);
  };

  flushBucket(buckets.terrazzo, mats.floorTerrazzo, false, true);
  flushBucket(buckets.gym, mats.gymFloor, false, true);
  flushBucket(buckets.courtyard, mats.courtyardStone, false, true);
  flushBucket(buckets.concrete, mats.ceilingConcrete, true, true);
  flushBucket(buckets.lab, mats.labTile, false, true);
  flushBucket(buckets.wall, mats.wallPlaster, true, true);
  flushBucket(buckets.steel, mats.darkSteel, true, true);
  flushBucket(buckets.oak, mats.oakWood, true, true);
  flushBucket(buckets.chalkboard, mats.chalkboard, false, true);
  flushBucket(buckets.glass, mats.glassPane, false, false);
  flushBucket(buckets.brokenGlass, mats.brokenGlass, false, false);
  flushBucket(buckets.emergency, mats.emergencyLight, false, false);

  // ---------------------------------------------------------------------------
  // 6. COMPOSITE MULTI-PART PROPS & INSTANCED FURNITURE
  // ---------------------------------------------------------------------------
  // A) Central Atrium Skylight Grid (y = 15.0)
  const skylightGroup = new THREE.Group();
  for (let x = -9; x <= 9; x += 3) {
    const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.22, 17)), mats.darkSteel);
    bar.position.set(x, 15.0, 0);
    skylightGroup.add(bar);
  }
  for (let z = -8.5; z <= 8.5; z += 2.83) {
    const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(18, 0.22, 0.16)), mats.darkSteel);
    bar.position.set(0, 15.0, z);
    skylightGroup.add(bar);
  }
  root.add(skylightGroup);

  // B) Central Atrium Bronze Crest Pedestal (-4.6, 0, 0)
  const pedestal = new THREE.Group();
  pedestal.position.set(-4.6, 0, 0);
  const pedBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.5, 1.75, 0.28, 16)), mats.courtyardStone);
  pedBase.position.y = 0.14;
  const pedCol = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.62, 0.72, 1.05, 16)), mats.courtyardStone);
  pedCol.position.y = 0.8;
  const pedPlaque = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.85, 0.85, 0.08, 16)), mats.brushedBrass);
  pedPlaque.position.y = 1.36;
  const pedOrb = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.32, 1)), mats.brushedBrass);
  pedOrb.position.y = 1.82;
  pedestal.add(pedBase, pedCol, pedPlaque, pedOrb);
  root.add(pedestal);
  addWallCollider('atrium_pedestal', -4.6, 0.9, 0, 2.2, 1.8, 2.2, false, 'prop');

  // C) Indoor Courtyard Stone Fountain (0, 0, -30)
  const fountain = new THREE.Group();
  fountain.position.set(0, 0, -30);
  const fBasin = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.6, 2.8, 0.65, 20)), mats.courtyardStone);
  fBasin.position.y = 0.325;
  const fWater = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.35, 2.35, 0.08, 20)), mats.glassPane);
  fWater.position.y = 0.58;
  const fTier = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.45, 0.65, 1.5, 12)), mats.courtyardStone);
  fTier.position.y = 1.0;
  const fBowl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.1, 0.4, 0.35, 16)), mats.courtyardStone);
  fBowl.position.y = 1.72;
  fountain.add(fBasin, fWater, fTier, fBowl);
  root.add(fountain);
  addWallCollider('courtyard_fountain', 0, 0.8, -30, 4.8, 1.6, 4.8, false, 'prop');

  // D) Gymnasium Hoops (X=-47.5 & X=-22.8, Z=-29)
  for (const [hx, dir] of [
    [-47.5, 1],
    [-22.8, -1],
  ] as const) {
    const hoop = new THREE.Group();
    hoop.position.set(hx, 0, -29);
    const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.12, 0.14, 3.6, 10)), mats.darkSteel);
    pole.position.set(0, 1.8, 0);
    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.2, 0.14, 0.14)), mats.darkSteel);
    arm.position.set(dir * 0.6, 3.4, 0);
    const board = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 1.15, 1.85)), mats.glassPane);
    board.position.set(dir * 1.2, 3.55, 0);
    const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.28, 0.03, 8, 18)), mats.emergencyLight);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(dir * 1.5, 3.15, 0);
    hoop.add(pole, arm, board, rim);
    root.add(hoop);
  }

  // E) Biology Lab Broken Containment Tank on Floor 2 (-44.5, 5, 44.0 — clear of Z=35.25 aisle)
  const tank = new THREE.Group();
  tank.position.set(-44.5, 5.0, 44.0);
  const tankBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.9, 2.0, 0.5, 20)), mats.darkSteel);
  tankBase.position.y = 0.25;
  const tankTop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.9, 1.9, 0.4, 20)), mats.darkSteel);
  tankTop.position.y = 3.6;
  const tankGlass = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.75, 1.75, 3.0, 20, 1, true, 0.8, Math.PI * 1.45)),
    mats.glassPane
  );
  tankGlass.position.y = 1.95;
  const tankCore = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.35, 0.35, 0.6, 12)), mats.keycardGlow);
  tankCore.position.y = 0.65;
  tank.add(tankBase, tankTop, tankGlass, tankCore);
  root.add(tank);
  addWallCollider('bio_containment_tank', -44.5, 6.8, 44.0, 3.6, 3.6, 3.6, false, 'prop');

  // E2) Reception Security Desk (Floor 1, clear of central path at X=-11.4, Z=29.0) & Courtyard Stone Benches
  const recDesk = new THREE.Group();
  recDesk.position.set(-11.4, 0, 29.0);
  const recBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 1.05, 0.95)), mats.oakWood);
  recBase.position.y = 0.525;
  const recTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.6, 0.08, 1.15)), mats.courtyardStone);
  recTop.position.y = 1.09;
  const recMonitor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.65, 0.42, 0.06)), mats.darkSteel);
  recMonitor.position.set(0.6, 1.38, -0.1);
  const recScreen = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.34, 0.07)), mats.keycardGlow);
  recScreen.position.set(0.6, 1.38, -0.1);
  recDesk.add(recBase, recTop, recMonitor, recScreen);
  root.add(recDesk);
  addWallCollider('reception_desk', -11.4, 0.65, 29.0, 3.6, 1.3, 1.15, false, 'prop');

  // Admin Executive Desk in Floor 1 East Admin Office
  const adminDesk = new THREE.Group();
  adminDesk.position.set(11.0, 0, 41.0);
  const admBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 0.78, 1.1)), mats.oakWood);
  admBase.position.y = 0.39;
  const admMon = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.6, 0.4, 0.06)), mats.darkSteel);
  admMon.position.set(-0.2, 0.98, 0);
  adminDesk.add(admBase, admMon);
  root.add(adminDesk);
  addWallCollider('admin_desk', 11.0, 0.55, 41.0, 2.8, 1.1, 1.1, false, 'prop');

  for (const bx of [-5.2, 5.2]) {
    const bench = new THREE.Group();
    bench.position.set(bx, 0, -30);
    const seat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.7, 0.1, 2.8)), mats.courtyardStone);
    seat.position.y = 0.48;
    const legA = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.44, 0.25)), mats.darkSteel);
    legA.position.set(0, 0.22, -1.0);
    const legB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.44, 0.25)), mats.darkSteel);
    legB.position.set(0, 0.22, 1.0);
    bench.add(seat, legA, legB);
    root.add(bench);
    addWallCollider(`courtyard_bench_${bx}`, bx, 0.3, -30, 0.8, 0.6, 2.9, false, 'prop');
  }

  // E3) 3D Wayfinding Plaques (Procedural Canvas Signs at Atrium, Elevator, Stairwells, and Main Exit)
  const disposableMaterials: THREE.Material[] = [];
  const disposableTextures: THREE.Texture[] = [];
  const makeSignPlaque = (
    title: string,
    subtitle: string,
    accentHex: string,
    x: number,
    y: number,
    z: number,
    rotY: number
  ) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 160;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0e131a';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = '#f4f4f5';
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, 256, 76);
    ctx.fillStyle = accentHex;
    ctx.font = '600 26px sans-serif';
    ctx.fillText(subtitle, 256, 122);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.4,
      metalness: 0.2,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: 0.32,
    });
    const plaque = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 0.68, 0.08)), mat);
    plaque.position.set(x, y, z);
    plaque.rotation.y = rotY;
    root.add(plaque);
    disposableMaterials.push(mat);
    disposableTextures.push(tex);
  };
  makeSignPlaque('MAIN EXIT', '3 SECURITY KEYCARDS REQUIRED', '#34d399', 0, 4.02, 49.79, Math.PI);
  makeSignPlaque('RECEPTION · ATRIUM NORTH', 'FIND 3 KEYCARDS TO UNLOCK EXIT', '#fbbf24', -7.5, 3.65, 20.71, 0);
  makeSignPlaque('1F · ATRIUM & GYMNASIUM', 'WEST WING → GYM  |  ELEVATOR → 2F/3F', '#fbbf24', 0, 3.65, 20.29, Math.PI);
  makeSignPlaque('ELEVATOR · FLOORS 1–3', 'PRESS E TO CALL LIFT', '#38bdf8', -25.0, 3.74, 14.24, 0);
  makeSignPlaque('ELEVATOR · FLOORS 1–3', 'PRESS E TO CALL LIFT', '#38bdf8', -25.0, 8.74, 14.24, 0);
  makeSignPlaque('ELEVATOR · FLOORS 1–3', 'PRESS E TO CALL LIFT', '#38bdf8', -25.0, 13.74, 14.24, 0);
  makeSignPlaque('WEST STAIRS', 'ACCESS FLOORS 1 · 2 · 3', '#38bdf8', -40.79, 3.62, -8.0, Math.PI / 2);
  makeSignPlaque('EAST STAIRS', 'ACCESS FLOORS 1 · 2 · 3', '#38bdf8', 40.79, 3.62, -8.0, -Math.PI / 2);
  makeSignPlaque('2F · BIOLOGY LAB', 'KEYCARD II SECTOR', '#38bdf8', -35.5, 8.65, 20.29, Math.PI);
  makeSignPlaque("3F · PRINCIPAL'S ARCHIVE", 'KEYCARD III SECTOR', '#38bdf8', 35.5, 13.65, -20.29, 0);

  // E4) 3-STORY REALISTIC PASSENGER ELEVATOR SYSTEM
  const elevator = new ElevatorSystem(mats, colliders, quality, audio, onMechanicalNoise);
  root.add(elevator.root);

  // F) InstancedMesh: School Desks across Classrooms, Auditorium, Study Hall & Labs
  const deskTopGeo = makeBoxGeo(1.15, 0.07, 0.7, 0, 0.74, 0, 0.5);
  const deskLeg1 = makeBoxGeo(0.06, 0.72, 0.62, -0.5, 0.36, 0, 0.5);
  const deskLeg2 = makeBoxGeo(0.06, 0.72, 0.62, 0.5, 0.36, 0, 0.5);
  const deskSeat = makeBoxGeo(0.55, 0.06, 0.48, 0, 0.44, 0.58, 0.5);
  const deskGeo = trackGeo(mergeGeometries([deskTopGeo, deskLeg1, deskLeg2, deskSeat], false)!);
  [deskTopGeo, deskLeg1, deskLeg2, deskSeat].forEach((g) => g.dispose());

  const deskTransforms: Array<{ x: number; y: number; z: number; ry: number }> = [];
  // Floor 1 Cafeteria rows leaving central aisle at X=35.5 & Z=-35.25 clear
  for (const rowZ of [-44.0, -40.2, -29.8, -25.6]) {
    for (const colX of [24.8, 29.5, 41.5, 46.2]) {
      deskTransforms.push({ x: colX, y: 0, z: rowZ, ry: 0 });
    }
  }
  // Floor 1 Auditorium Seating Rows (leaving aisles X=35.5 and Z=35.25 open)
  for (const rowZ of [25.0, 29.0, 41.5, 45.5]) {
    for (const colX of [25.2, 29.6, 41.4, 45.8]) {
      deskTransforms.push({ x: colX, y: 0, z: rowZ, ry: Math.PI });
    }
  }
  // Outer Side Classrooms (101/102, 203/204, 305/306 — clear of Z=7.25 doorway aisle)
  for (const flY of [0, 5, 10]) {
    for (const xBase of [-66.5, -60.5, 60.5, 66.5]) {
      for (const zBase of [3.2, 11.4]) {
        deskTransforms.push({ x: xBase, y: flY, z: zBase, ry: xBase < 0 ? Math.PI / 2 : -Math.PI / 2 });
      }
    }
  }
  // Floor 2 Classrooms 201 & 202 + Study Hall (clear of Z=35.25 cross-aisle and X=±7.5 / 35.5)
  for (const xBase of [-12.0, -3.6, 3.6, 12.0]) {
    for (const rZ of [25.2, 29.6, 42.0, 46.0]) {
      deskTransforms.push({ x: xBase, y: 5, z: rZ, ry: Math.PI });
    }
  }
  for (const xBase of [25.5, 30.0, 41.0, 45.5]) {
    for (const rZ of [25.5, 42.5]) {
      deskTransforms.push({ x: xBase, y: 5, z: rZ, ry: Math.PI });
    }
  }
  // Floor 3 Labs & Classrooms (clear of X=±35.5, X=±7.5, and Z=±35.25 cross-aisles)
  for (const xBase of [-44.0, -28.0, 28.0, 44.0]) {
    for (const rowZ of [24.8, 29.4, 42.0, 46.2]) {
      deskTransforms.push({ x: xBase, y: 10, z: rowZ, ry: Math.PI });
    }
  }
  for (const xBase of [-12.0, -3.6, 3.6, 12.0]) {
    for (const rowZ of [25.2, 42.4]) {
      deskTransforms.push({ x: xBase, y: 10, z: rowZ, ry: Math.PI });
    }
  }

  const deskInst = new THREE.InstancedMesh(deskGeo, mats.oakWood, deskTransforms.length);
  const dummy = new THREE.Object3D();
  deskTransforms.forEach((d, idx) => {
    dummy.position.set(d.x, d.y, d.z);
    dummy.rotation.set(0, d.ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    deskInst.setMatrixAt(idx, dummy.matrix);
    addWallCollider(`desk_${idx}`, d.x, d.y + 0.45, d.z, 1.15, 0.9, 1.1, false, 'prop');
  });
  deskInst.instanceMatrix.needsUpdate = true;
  deskInst.computeBoundingSphere();
  deskInst.castShadow = quality === 'high' && !isSoftwareGl;
  deskInst.receiveShadow = true;
  root.add(deskInst);

  // G) InstancedMesh: Library, Rare Books & Archive Bookshelves (flanking wide X=35.5 & X=60 aisles)
  const shelfFrame = makeBoxGeo(2.8, 2.7, 0.55, 0, 1.35, 0, 0.4);
  const shelfGeo = trackGeo(shelfFrame);
  const shelfPositions: Array<{ x: number; y: number; z: number; ry: number }> = [];
  for (const zRow of [-46.0, -41.5, -29.0, -24.5]) {
    for (const colX of [25.5, 30.2, 40.8, 45.5]) {
      shelfPositions.push({ x: colX, y: 5, z: zRow, ry: 0 });
    }
  }
  for (const zRow of [-44.5, -26.0]) {
    shelfPositions.push({ x: 54.5, y: 5, z: zRow, ry: 0 });
    shelfPositions.push({ x: 65.5, y: 5, z: zRow, ry: 0 });
    shelfPositions.push({ x: 54.5, y: 10, z: zRow, ry: 0 });
    shelfPositions.push({ x: 65.5, y: 10, z: zRow, ry: 0 });
  }
  for (const zRow of [-44.5, -40.0, -29.5]) {
    shelfPositions.push({ x: 26.5, y: 10, z: zRow, ry: Math.PI / 2 });
    shelfPositions.push({ x: 44.5, y: 10, z: zRow, ry: Math.PI / 2 });
  }
  const shelfInst = new THREE.InstancedMesh(shelfGeo, mats.oakWood, shelfPositions.length);
  shelfPositions.forEach((s, idx) => {
    dummy.position.set(s.x, s.y, s.z);
    dummy.rotation.set(0, s.ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    shelfInst.setMatrixAt(idx, dummy.matrix);
    const sx = Math.abs(Math.sin(s.ry)) > 0.5 ? 0.55 : 2.8;
    const sz = Math.abs(Math.sin(s.ry)) > 0.5 ? 2.8 : 0.55;
    addWallCollider(`shelf_${idx}`, s.x, s.y + 1.35, s.z, sx, 2.7, sz, true, 'prop');
  });
  shelfInst.instanceMatrix.needsUpdate = true;
  shelfInst.computeBoundingSphere();
  root.add(shelfInst);

  // G2) InstancedMesh: Stainless Steel Kitchen Counters, Infirmary Beds & Physics/Robotics Benches
  const benchGeo = trackGeo(makeBoxGeo(2.4, 0.92, 0.85, 0, 0.46, 0, 0.5));
  const benchTransforms: Array<{ x: number; y: number; z: number; ry: number }> = [
    // 1F Kitchen stainless prep tables (tucked against walls, clear of room navNodes & doorways)
    { x: 52.5, y: 0, z: -47.2, ry: 0 },
    { x: 67.2, y: 0, z: -47.2, ry: 0 },
    { x: 67.2, y: 0, z: -23.0, ry: 0 },
    // 1F Nurse's Infirmary cots (clear of X=56 doorway & Z=-7.25)
    { x: 65.5, y: 0, z: -11.5, ry: Math.PI / 2 },
    { x: 65.5, y: 0, z: -3.0, ry: Math.PI / 2 },
    // 3F Physics Lab 302 & Robotics Prep workbenches
    { x: -43.5, y: 10, z: -44.5, ry: 0 },
    { x: -27.5, y: 10, z: -44.5, ry: 0 },
    { x: -43.5, y: 10, z: -26.5, ry: 0 },
    { x: -27.5, y: 10, z: -26.5, ry: 0 },
    { x: -67.2, y: 10, z: -47.2, ry: 0 },
    { x: -67.2, y: 10, z: -23.0, ry: 0 },
  ];
  const benchInst = new THREE.InstancedMesh(benchGeo, mats.elevatorSteel, benchTransforms.length);
  benchTransforms.forEach((b, idx) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, b.ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    benchInst.setMatrixAt(idx, dummy.matrix);
    const bx = Math.abs(Math.sin(b.ry)) > 0.5 ? 0.85 : 2.4;
    const bz = Math.abs(Math.sin(b.ry)) > 0.5 ? 2.4 : 0.85;
    addWallCollider(`lab_bench_${idx}`, b.x, b.y + 0.46, b.z, bx, 0.92, bz, false, 'prop');
  });
  benchInst.instanceMatrix.needsUpdate = true;
  benchInst.computeBoundingSphere();
  root.add(benchInst);

  // G3) InstancedMesh: Storage Room Crates & Utility Racks across Outer Storage Wings
  const crateGeo = trackGeo(makeBoxGeo(1.3, 1.3, 1.3, 0, 0.65, 0, 0.5));
  const crateSpots: Array<[number, number, number]> = [
    [-66.5, 0, -45.5], [-54.5, 0, -45.5], [-66.5, 0, -25.5],
    [-66.5, 0, 45.5], [-54.5, 0, 45.5],
    [54.5, 0, 45.5], [66.5, 0, 45.5],
    [-66.5, 5, 45.5], [-54.5, 5, 45.5],
    [-66.5, 10, 45.5], [66.5, 10, 45.5],
  ];
  const crateInst = new THREE.InstancedMesh(crateGeo, mats.oakWood, crateSpots.length);
  crateSpots.forEach(([cx, cy, cz], idx) => {
    dummy.position.set(cx, cy, cz);
    dummy.rotation.set(0, (idx % 3) * 0.15, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    crateInst.setMatrixAt(idx, dummy.matrix);
    addWallCollider(`crate_${idx}`, cx, cy + 0.65, cz, 1.35, 1.3, 1.35, false, 'prop');
  });
  crateInst.instanceMatrix.needsUpdate = true;
  crateInst.computeBoundingSphere();
  root.add(crateInst);

  // G4) InstancedMesh: Office Tables & Restroom Fixtures (clear of Z=6.0, X=±28, Z=9.5 doorways)
  const officeDeskGeo = trackGeo(makeBoxGeo(1.75, 0.78, 0.85, 0, 0.39, 0, 0.45));
  const officeDeskSpots: Array<{ x: number; y: number; z: number; ry: number }> = [
    { x: -23.0, y: 0, z: -3.2, ry: Math.PI / 2 }, // Classroom 103 teacher desk
    { x: 23.0, y: 0, z: -3.2, ry: -Math.PI / 2 }, // Dean's Office F1
    { x: -23.0, y: 5, z: -3.2, ry: Math.PI / 2 }, // Faculty Study F2
    { x: 23.0, y: 5, z: -3.2, ry: -Math.PI / 2 }, // Music Practice F2
    { x: -23.0, y: 10, z: -3.2, ry: Math.PI / 2 }, // Isolation Study F3
    { x: 23.0, y: 10, z: -3.2, ry: -Math.PI / 2 }, // Classroom 307 F3
  ];
  const officeInst = new THREE.InstancedMesh(officeDeskGeo, mats.oakWood, officeDeskSpots.length);
  officeDeskSpots.forEach((o, idx) => {
    dummy.position.set(o.x, o.y, o.z);
    dummy.rotation.set(0, o.ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    officeInst.setMatrixAt(idx, dummy.matrix);
    const ox = Math.abs(Math.sin(o.ry)) > 0.5 ? 0.85 : 1.75;
    const oz = Math.abs(Math.sin(o.ry)) > 0.5 ? 1.75 : 0.85;
    addWallCollider(`office_desk_${idx}`, o.x, o.y + 0.39, o.z, ox, 0.78, oz, false, 'prop');
  });
  officeInst.instanceMatrix.needsUpdate = true;
  officeInst.computeBoundingSphere();
  root.add(officeInst);

  // Restroom Stall Partitions & Wash Sinks tucked strictly in corners (aisles X=±28, Z=6.0/9.5 stay clear)
  const stallGeo = trackGeo(makeBoxGeo(1.35, 1.95, 0.08, 0, 1.05, 0, 0.4));
  const stallSpots: Array<{ x: number; y: number; z: number; ry: number }> = [];
  const sinkGeo = trackGeo(makeBoxGeo(1.6, 0.84, 0.55, 0, 0.42, 0, 0.5));
  const sinkSpots: Array<{ x: number; y: number; z: number; ry: number }> = [];
  for (const flY of [0, 5, 10]) {
    // West Restrooms (X:-35..-21, Z:2.2..9.8)
    stallSpots.push({ x: -23.2, y: flY, z: 3.1, ry: Math.PI / 2 });
    stallSpots.push({ x: -23.2, y: flY, z: 8.9, ry: Math.PI / 2 });
    sinkSpots.push({ x: -32.2, y: flY, z: 2.8, ry: 0 });
    sinkSpots.push({ x: -32.2, y: flY, z: 9.2, ry: Math.PI });
    // East Restrooms (1F & 3F, X:21..35, Z:4.5..14.5)
    if (flY !== 5) {
      stallSpots.push({ x: 23.0, y: flY, z: 5.7, ry: Math.PI / 2 });
      stallSpots.push({ x: 23.0, y: flY, z: 13.3, ry: Math.PI / 2 });
      sinkSpots.push({ x: 32.4, y: flY, z: 5.2, ry: 0 });
      sinkSpots.push({ x: 32.4, y: flY, z: 13.8, ry: Math.PI });
    }
  }
  const stallInst = new THREE.InstancedMesh(stallGeo, mats.lockerSteel, stallSpots.length);
  stallSpots.forEach((s, idx) => {
    dummy.position.set(s.x, s.y, s.z);
    dummy.rotation.set(0, s.ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stallInst.setMatrixAt(idx, dummy.matrix);
    addWallCollider(`stall_${idx}`, s.x, s.y + 1.0, s.z, 0.2, 2.0, 1.35, true, 'prop');
  });
  stallInst.instanceMatrix.needsUpdate = true;
  stallInst.computeBoundingSphere();
  root.add(stallInst);

  const sinkInst = new THREE.InstancedMesh(sinkGeo, mats.labTile, sinkSpots.length);
  sinkSpots.forEach((s, idx) => {
    dummy.position.set(s.x, s.y, s.z);
    dummy.rotation.set(0, s.ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    sinkInst.setMatrixAt(idx, dummy.matrix);
    addWallCollider(`sink_${idx}`, s.x, s.y + 0.42, s.z, 1.6, 0.84, 0.55, false, 'prop');
  });
  sinkInst.instanceMatrix.needsUpdate = true;
  sinkInst.computeBoundingSphere();
  root.add(sinkInst);

  // H) InstancedMesh: Cold Horror & Warm Room Ceiling Fluorescent Panels (skipping dead housings)
  const fixtureGeo = trackGeo(new THREE.BoxGeometry(2.1, 0.08, 0.5));
  const deadKeys = new Set([
    '-53,4.55,17.5',
    '53,4.55,-17.5',
    '-38,4.55,-8',
    '38,9.55,8',
    '-18,9.55,6',
    '18,9.55,-6',
    '-18,14.55,-6',
    '53,14.55,17.5',
  ]);
  const warmKeys = new Set([
    '35.5,4.55,35',
    '60,4.55,35',
    '-60,4.55,-35',
    '28,4.55,-1.5',
    '35.5,9.55,-35',
    '60,9.55,-35',
    '35.5,14.55,-35',
    '60,14.55,-35',
  ]);
  const coldFixtureSpots: Array<[number, number, number]> = [];
  const warmFixtureSpots: Array<[number, number, number]> = [];
  const pushFixtureSpot = (fx: number, fy: number, fz: number) => {
    const key = `${fx},${fy.toFixed(2)},${fz}`;
    if (deadKeys.has(key)) return;
    if (warmKeys.has(key)) {
      warmFixtureSpots.push([fx, fy, fz]);
    } else {
      coldFixtureSpots.push([fx, fy, fz]);
    }
  };
  for (const floor of [1, 2, 3]) {
    const y = (floor - 1) * FLOOR_HEIGHT + 4.55;
    for (const x of [-53.0, -35.5, -18, 0, 18, 35.5, 53.0]) {
      for (const z of [-17.5, 17.5]) {
        pushFixtureSpot(x, y, z);
      }
    }
    for (const z of [-6, 6]) {
      pushFixtureSpot(-53.0, y, z);
      pushFixtureSpot(-18, y, z);
      pushFixtureSpot(18, y, z);
      pushFixtureSpot(53.0, y, z);
    }
    // New Mid-West/Mid-East Side Halls, Restrooms, Offices & Annex Halls
    for (const sx of [-38, 38]) {
      pushFixtureSpot(sx, y, -8);
      pushFixtureSpot(sx, y, 8);
    }
    pushFixtureSpot(-28, y, -1.5);
    pushFixtureSpot(-28, y, 6);
    pushFixtureSpot(28, y, -1.5);
    pushFixtureSpot(28, y, 9.5);
    pushFixtureSpot(-18, y, 35);
    pushFixtureSpot(18, y, 35);
    // Interior rooms, outer storage & side classrooms
    for (const x of [-60.0, -35.5, -7.5, 7.5, 35.5, 60.0]) {
      pushFixtureSpot(x, y, 35.0);
    }
    for (const x of [-63.0, 63.0]) {
      pushFixtureSpot(x, y, -7.25);
      pushFixtureSpot(x, y, 7.25);
    }
    if (floor !== 2) {
      pushFixtureSpot(-60.0, y, -35.0);
      pushFixtureSpot(-35.5, y, -35.0);
    } else {
      pushFixtureSpot(-60.0, y, -35.0);
    }
    pushFixtureSpot(35.5, y, -35.0);
    pushFixtureSpot(60.0, y, -35.0);
  }
  const buildFixtureInst = (
    spots: Array<[number, number, number]>,
    mat: THREE.Material
  ) => {
    if (spots.length === 0) return;
    const inst = new THREE.InstancedMesh(fixtureGeo, mat, spots.length);
    spots.forEach(([fx, fy, fz], idx) => {
      dummy.position.set(fx, fy, fz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    root.add(inst);
  };
  buildFixtureInst(coldFixtureSpots, mats.emissiveFixture);
  buildFixtureInst(warmFixtureSpots, mats.warmFixture);

  // I) Realistic Abandoned School Details: 3D Wall Destruction, Climbing Ivy/Moss, Ruined Furniture, Cables & Sparks
  const existingDesks = [
    ...deskTransforms.map((d) => ({
      x: d.x,
      y: d.y,
      z: d.z,
      ry: d.ry,
      topY: d.y + 0.775,
      halfW: 0.55,
      halfD: 0.33,
      hasBuiltInSeat: true,
    })),
    ...officeDeskSpots.map((o) => ({
      x: o.x,
      y: o.y,
      z: o.z,
      ry: o.ry,
      topY: o.y + 0.78,
      halfW: 0.85,
      halfD: 0.4,
      hasBuiltInSeat: false,
    })),
  ];

  const atmosphereDetails = buildSchoolAtmosphereDetails(
    root,
    mats,
    quality,
    isSoftwareGl,
    colliders,
    blueprint.walls,
    blueprint.lockers,
    {
      doors: blueprint.doors,
      keycards: blueprint.keycards,
      navNodes: blueprint.navNodes,
      existingDesks,
    }
  );

  // ---------------------------------------------------------------------------
  // 7. OUTDOOR CAMPUS GROUNDS & INSTANCED TREES (Expanded beyond 140m x 100m)
  // ---------------------------------------------------------------------------
  const outerGround = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(300, 280)), mats.grassGround);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.05;
  outerGround.receiveShadow = true;
  root.add(outerGround);

  const plaza = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(64, 0.14, 28)), mats.courtyardStone);
  plaza.position.set(0, -0.02, 63);
  plaza.receiveShadow = true;
  root.add(plaza);

  const treeCoords: Array<[number, number]> = [];
  for (let i = 0; i < 44; i++) {
    const angle = (i / 44) * Math.PI * 2;
    const radX = 86 + (i % 3) * 10;
    const radZ = 68 + ((i + 1) % 3) * 9;
    treeCoords.push([Math.cos(angle) * radX, Math.sin(angle) * radZ]);
  }
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.5, 3.8, 8));
  trunkGeo.translate(0, 1.9, 0);
  const crownGeo = trackGeo(new THREE.ConeGeometry(2.8, 6.6, 8));
  crownGeo.translate(0, 5.6, 0);

  const trunkInst = new THREE.InstancedMesh(trunkGeo, mats.bark, treeCoords.length);
  const crownInst = new THREE.InstancedMesh(crownGeo, mats.foliage, treeCoords.length);
  const tint = new THREE.Color();
  treeCoords.forEach(([tx, tz], idx) => {
    const sc = 0.85 + ((idx * 37) % 30) * 0.01;
    dummy.position.set(tx, 0, tz);
    dummy.rotation.set(0, idx * 0.7, 0);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);
    crownInst.setMatrixAt(idx, dummy.matrix);
    tint.setHSL(0.32 + (idx % 5) * 0.015, 0.34, 0.19 + (idx % 4) * 0.035);
    crownInst.setColorAt(idx, tint);
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  crownInst.instanceMatrix.needsUpdate = true;
  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  crownInst.computeBoundingSphere();
  root.add(trunkInst, crownInst);

  // ---------------------------------------------------------------------------
  // 8. INTERACTIVE DOORS (Dual Handles, Kickplates, Clean Colliders)
  // ---------------------------------------------------------------------------
  const doorHeight = 2.95;
  let doorKickIdx = 0;
  for (const spec of blueprint.doors) {
    doorKickIdx++;
    const pivot = new THREE.Group();
    pivot.position.set(
      spec.x - Math.cos(spec.rotY) * spec.width * 0.5,
      spec.y,
      spec.z + Math.sin(spec.rotY) * spec.width * 0.5
    );

    const leafMat = spec.isExitDoor ? mats.exitDoorSteel : mats.doorWood;
    const leaf = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(spec.width, doorHeight, 0.1)),
      leafMat
    );
    leaf.position.set(spec.width * 0.5, doorHeight * 0.5, 0);
    leaf.castShadow = quality !== 'low' && !isSoftwareGl;
    leaf.receiveShadow = true;
    doorLeaves.push(leaf);

    // Kickplate at door bottom (weathered rusted steel on older interior doors)
    const kickplate = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(spec.width - 0.12, 0.28, 0.115)),
      !spec.isExitDoor && doorKickIdx % 2 === 1 ? mats.rustMetal : mats.darkSteel
    );
    kickplate.position.set(spec.width * 0.5, 0.16, 0);

    // Dual brass lever handles & escutcheon plates on both sides of the door leaf
    const backplate = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.24, 0.125)),
      mats.brushedBrass
    );
    backplate.position.set(spec.width - 0.24, 1.12, 0);

    const handleFront = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.16, 0.035, 0.055)),
      mats.brushedBrass
    );
    handleFront.position.set(spec.width - 0.3, 1.12, 0.085);

    const handleBack = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.16, 0.035, 0.055)),
      mats.brushedBrass
    );
    handleBack.position.set(spec.width - 0.3, 1.12, -0.085);

    const glassWindow = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(Math.min(0.65, spec.width * 0.28), 0.85, 0.12)),
      mats.glassPane
    );
    glassWindow.position.set(spec.width * 0.55, 1.9, 0);

    pivot.add(leaf, kickplate, backplate, handleFront, handleBack, glassWindow);
    const closedAngle = spec.rotY;
    const openAngle = spec.rotY + Math.PI * 0.48;
    const initAngle = spec.startsOpen ? openAngle : closedAngle;
    pivot.rotation.y = initAngle;
    root.add(pivot);

    const isAxisZ = Math.abs(Math.sin(spec.rotY)) > 0.5;
    const col: AABBCollider = {
      id: `col_${spec.id}`,
      minX: spec.x - (isAxisZ ? 0.2 : spec.width * 0.5),
      maxX: spec.x + (isAxisZ ? 0.2 : spec.width * 0.5),
      minY: spec.y,
      maxY: spec.y + doorHeight,
      minZ: spec.z - (isAxisZ ? spec.width * 0.5 : 0.2),
      maxZ: spec.z + (isAxisZ ? spec.width * 0.5 : 0.2),
      blocksSight: true,
      active: !spec.startsOpen,
      tag: 'door',
    };
    colliders.push(col);

    doors.push({
      id: spec.id,
      label: spec.label,
      pivot,
      collider: col,
      center: new THREE.Vector3(spec.x, spec.y + 1.4, spec.z),
      closedAngle,
      openAngle,
      currentAngle: initAngle,
      targetAngle: initAngle,
      isOpen: Boolean(spec.startsOpen),
      isExitDoor: spec.isExitDoor,
    });
  }

  // ---------------------------------------------------------------------------
  // 9. LARGE DOUBLE-DOOR INTERACTIVE HIDING LOCKERS (Hinges, Handles, Eye-Level Viewing Slits & Gap)
  // ---------------------------------------------------------------------------
  for (const lSpec of blueprint.lockers) {
    const grp = new THREE.Group();
    grp.position.set(lSpec.x, lSpec.y, lSpec.z);
    grp.rotation.y = lSpec.rotY;

    // Large spacious steel cabinet (1.28m W x 2.32m H x 1.12m D)
    const back = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.28, 2.32, 0.08)), mats.lockerSteel);
    back.position.set(0, 1.16, -0.52);
    const left = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 2.32, 1.12)), mats.lockerSteel);
    left.position.set(-0.6, 1.16, 0);
    const right = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 2.32, 1.12)), mats.lockerSteel);
    right.position.set(0.6, 1.16, 0);
    const top = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.28, 0.08, 1.12)), mats.darkSteel);
    top.position.set(0, 2.28, 0);
    const floorPlinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.24, 0.06, 1.08)), mats.darkSteel);
    floorPlinth.position.set(0, 0.03, 0);
    const interiorShelf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.12, 0.04, 0.42)), mats.darkSteel);
    interiorShelf.position.set(0, 1.98, -0.28);
    const headerBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.16, 0.14, 0.07)), mats.darkSteel);
    headerBar.position.set(0, 2.18, 0.525);

    // Symmetrical double hinged doors leaving a 6.4cm vertical viewing slit + eye-level louver vents
    const leafW = 0.528; // Hinge at +/-0.56 -> inner edges stop at +/-0.032 (6.4cm center viewing slit)
    const leftDoorPivot = new THREE.Group();
    leftDoorPivot.position.set(-0.56, 0, 0.525);
    const rightDoorPivot = new THREE.Group();
    rightDoorPivot.position.set(0.56, 0, 0.525);

    const buildDoorLeaf = (pivot: THREE.Group, sign: 1 | -1) => {
      // sign = 1 for Left door (leaf extends +X from hinge), -1 for Right door (leaf extends -X from hinge)
      const midX = sign * (leafW * 0.5);
      const innerX = sign * (leafW - 0.05);

      const lowerPanel = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(leafW, 1.38, 0.05)),
        mats.lockerSteel
      );
      lowerPanel.position.set(midX, 0.72, 0);

      const topPanel = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(leafW, 0.34, 0.05)),
        mats.lockerSteel
      );
      topPanel.position.set(midX, 1.94, 0);

      const outerStile = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.11, 0.38, 0.05)),
        mats.lockerSteel
      );
      outerStile.position.set(sign * 0.055, 1.59, 0);

      const innerStile = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.08, 0.38, 0.05)),
        mats.lockerSteel
      );
      innerStile.position.set(sign * (leafW - 0.04), 1.59, 0);

      // Exterior & interior brushed brass handles + barrel hinges
      const extHandle = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.036, 0.18, 0.045)),
        mats.brushedBrass
      );
      extHandle.position.set(innerX, 1.12, 0.042);

      const intHandle = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.032, 0.16, 0.04)),
        mats.brushedBrass
      );
      intHandle.position.set(innerX, 1.12, -0.04);

      const hingeTop = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.11, 8)),
        mats.brushedBrass
      );
      hingeTop.position.set(0, 1.88, 0.026);

      const hingeBot = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.11, 8)),
        mats.brushedBrass
      );
      hingeBot.position.set(0, 0.44, 0.026);

      pivot.add(lowerPanel, topPanel, outerStile, innerStile, extHandle, intHandle, hingeTop, hingeBot);

      // 3 eye-level louver slats with wide open horizontal viewing slits between them
      const louverW = leafW - 0.19;
      const louverMidX = sign * (0.11 + louverW * 0.5);
      for (let s = 0; s < 3; s++) {
        const slat = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(louverW, 0.024, 0.046)),
          mats.darkSteel
        );
        slat.position.set(louverMidX, 1.44 + s * 0.115, 0);
        slat.rotation.x = 0.22;
        pivot.add(slat);
      }
    };

    buildDoorLeaf(leftDoorPivot, 1);
    buildDoorLeaf(rightDoorPivot, -1);

    grp.add(
      back,
      left,
      right,
      top,
      floorPlinth,
      interiorShelf,
      headerBar,
      leftDoorPivot,
      rightDoorPivot
    );
    root.add(grp);

    // Orient collider bounds cleanly even when rotated 90 degrees
    const rotCos = Math.abs(Math.cos(lSpec.rotY));
    const halfW = rotCos > 0.5 ? 0.64 : 0.56;
    const halfD = rotCos > 0.5 ? 0.56 : 0.64;
    const lockerCol: AABBCollider = {
      id: `col_${lSpec.id}`,
      minX: lSpec.x - halfW,
      maxX: lSpec.x + halfW,
      minY: lSpec.y,
      maxY: lSpec.y + 2.32,
      minZ: lSpec.z - halfD,
      maxZ: lSpec.z + halfD,
      blocksSight: true,
      active: true,
      tag: 'locker',
    };
    colliders.push(lockerCol);

    const forward = new THREE.Vector3(0, 0, 1).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      lSpec.rotY
    );
    const hidePos = new THREE.Vector3(lSpec.x, lSpec.y, lSpec.z).addScaledVector(forward, 0.12);
    const approachPos = new THREE.Vector3(lSpec.x, lSpec.y, lSpec.z).addScaledVector(forward, 1.28);
    const exitPos = new THREE.Vector3(lSpec.x, lSpec.y, lSpec.z).addScaledVector(forward, 1.36);

    lockers.push({
      id: lSpec.id,
      label: lSpec.label,
      group: grp,
      leftDoorPivot,
      rightDoorPivot,
      doorAngle: 0,
      targetDoorAngle: 0,
      collider: lockerCol,
      hidePos,
      hideYaw: lSpec.rotY,
      approachPos,
      exitPos,
      center: new THREE.Vector3(lSpec.x, lSpec.y + 1.15, lSpec.z),
    });
  }

  // ---------------------------------------------------------------------------
  // 10. SECURITY OVERRIDE KEYCARDS (Grounded Pedestal + Hovering Keycard)
  // ---------------------------------------------------------------------------
  for (const kSpec of blueprint.keycards) {
    const floorY = (kSpec.floor - 1) * FLOOR_HEIGHT;

    // Stationary grounded security pedestal resting flush on the floor
    const pedestalGrp = new THREE.Group();
    pedestalGrp.position.set(kSpec.x, floorY, kSpec.z);
    const pedBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.72, 0.1, 0.56)), mats.darkSteel);
    pedBase.position.y = 0.05;
    const pedStem = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.56, 0.24)), mats.darkSteel);
    pedStem.position.y = 0.38;
    const pedCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 0.07, 0.46)), mats.darkSteel);
    pedCap.position.y = 0.695;
    const pedBeacon = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.02, 0.28)), mats.keycardGlow);
    pedBeacon.position.y = 0.735;
    pedestalGrp.add(pedBase, pedStem, pedCap, pedBeacon);
    root.add(pedestalGrp);

    // Floating rotating keycard hovered cleanly above the pedestal
    const grp = new THREE.Group();
    grp.position.set(kSpec.x, kSpec.y + 0.12, kSpec.z);

    const card = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.26, 0.035)), mats.keycardGlow);
    const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.065, 0.016, 8, 16)), mats.brushedBrass);
    ring.position.set(0, 0.17, 0);

    grp.add(card, ring);
    root.add(grp);

    const kLight = new THREE.PointLight(0x38bdf8, 3.6, 11.5, 1.5);
    kLight.position.set(kSpec.x, kSpec.y + 0.45, kSpec.z);
    root.add(kLight);
    keycardLights.push(kLight);

    keycards.push({
      id: kSpec.id,
      label: kSpec.label,
      floor: kSpec.floor,
      zone: kSpec.zone,
      mesh: grp,
      light: kLight,
      position: new THREE.Vector3(kSpec.x, kSpec.y + 0.12, kSpec.z),
      collected: false,
    });
  }

  // ---------------------------------------------------------------------------
  // 11. PROFESSIONAL CINEMATIC HORROR LIGHTING, VOLUMETRIC SHAFTS & DUST MOTES
  // ---------------------------------------------------------------------------
  // Nocturnal cold-slate horror ambient keeps corridors clearly readable while plunging corners into deep shadow
  let baseHemiIntensity = quality === 'low' ? 0.24 : 0.18;
  const hemi = new THREE.HemisphereLight(0x1f3656, 0x05070c, baseHemiIntensity);
  root.add(hemi);

  // Cold moonlit directional shadows through Atrium skylight, Courtyard, and perimeter bays (focused ±36m camera-tracked frustum)
  const sunLight = new THREE.DirectionalLight(0x5b89cc, 0.34);
  const SUN_OFFSET_X = 24;
  const SUN_OFFSET_Y = 58;
  const SUN_OFFSET_Z = 20;
  sunLight.position.set(SUN_OFFSET_X, SUN_OFFSET_Y, SUN_OFFSET_Z);
  sunLight.castShadow = quality !== 'low' && !isSoftwareGl;
  sunLight.shadow.mapSize.width = quality === 'high' ? 2048 : 1024;
  sunLight.shadow.mapSize.height = quality === 'high' ? 2048 : 1024;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 160;
  const d = 36;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.025;
  root.add(sunLight);
  root.add(sunLight.target);

  // Subtle volumetric moonlight beams filtering down Central Atrium & Courtyard
  const shaftGeo = trackGeo(new THREE.ConeGeometry(4.4, 15.5, 16, 1, true));
  for (const [sx, sy, sz, rx, rz] of [
    [-1.2, 7.6, -0.8, 0.14, -0.1],
    [2.8, 7.6, 2.2, 0.14, -0.1],
    [0.0, 7.8, -32.0, 0.16, -0.1],
  ] as const) {
    const beam = new THREE.Mesh(shaftGeo, mats.volumetricShaft);
    beam.position.set(sx, sy, sz);
    beam.rotation.set(rx, 0, rz);
    beam.visible = quality !== 'low';
    medHighMeshes.push(beam);
    root.add(beam);
  }

  // Drifting atmospheric horror dust motes inside corridors, atrium beams & courtyard
  const MAX_DUST_COUNT = 320;
  let activeDustCount = quality === 'low' ? 110 : quality === 'medium' ? 220 : 320;
  const dustPos = new Float32Array(MAX_DUST_COUNT * 3);
  const dustBase = new Float32Array(MAX_DUST_COUNT * 3);
  const atriumBeamCutoff = Math.floor(MAX_DUST_COUNT * 0.25);
  for (let i = 0; i < MAX_DUST_COUNT; i++) {
    let x: number;
    let y: number;
    let z: number;
    if (i < atriumBeamCutoff) {
      // Concentrated dust particles visible under Atrium & Courtyard light shafts
      const inCourtyard = i % 3 === 0;
      x = (((i * 47) % 180) - 90) * 0.1;
      y = 0.6 + ((i * 31) % 120) * 0.1;
      z = (inCourtyard ? -31.5 : 0.0) + (((i * 61) % 160) - 80) * 0.1;
    } else {
      x = (((i * 73) % 130) - 65);
      y = 0.4 + ((i * 29) % 135) * 0.1;
      z = (((i * 97) % 90) - 45);
    }
    dustPos[i * 3] = x;
    dustPos[i * 3 + 1] = y;
    dustPos[i * 3 + 2] = z;
    dustBase[i * 3] = x;
    dustBase[i * 3 + 1] = y;
    dustBase[i * 3 + 2] = z;
  }
  const dustGeo = trackGeo(new THREE.BufferGeometry());
  const dustAttr = new THREE.BufferAttribute(dustPos, 3);
  dustGeo.setAttribute('position', dustAttr);
  dustGeo.setDrawRange(0, activeDustCount);
  const dustPoints = new THREE.Points(dustGeo, mats.dustParticle);
  root.add(dustPoints);

  // Pooled weak cold-blue fluorescents, flickering hallway bulbs, warm room spills & red emergency lights
  const lightAnchors: LightAnchor[] = [
    // Atrium & Reception
    { x: 0, y: 12.8, z: 0, color: 0x709edf, intensity: 11.2, dist: 44, protectedNav: true },
    { x: 0, y: 4.1, z: 34.0, color: 0x9fc0eb, intensity: 8.2, dist: 36, protectedNav: true }, // Reception & Main Exit
    { x: 0, y: 4.1, z: 48.0, color: 0xff2836, intensity: 6.8, dist: 17, flickerPhase: 0.4, isEmergency: true, protectedNav: true }, // Exit Red Emergency
    // 1F Corridors, Wings, New Side Halls & Elevator Lobby
    { x: -25.0, y: 4.1, z: 16.5, color: 0x8db3e6, intensity: 8.0, dist: 30, flickerPhase: 1.3 }, // 1F Elevator Lobby
    { x: -26.5, y: 3.3, z: 14.8, color: 0xff2432, intensity: 5.8, dist: 15, isEmergency: true, protectedNav: true },
    { x: 0, y: 4.1, z: 17.5, color: 0x7eaee6, intensity: 7.8, dist: 35, flickerPhase: 1.9 },
    { x: 0, y: 4.1, z: -17.5, color: 0x73a1dd, intensity: 7.6, dist: 35 },
    { x: -38.0, y: 4.1, z: 0.0, color: 0x7da7db, intensity: 7.2, dist: 28, flickerPhase: 2.3 }, // 1F West Side Hall
    { x: 38.0, y: 4.1, z: 0.0, color: 0x82addc, intensity: 7.2, dist: 28, flickerPhase: 3.1 }, // 1F East Side Hall
    { x: -28.0, y: 4.1, z: 5.5, color: 0x88b4d8, intensity: 6.4, dist: 24, flickerPhase: 4.0 }, // 1F West Restrooms / Class 103
    { x: 28.0, y: 4.1, z: 4.5, color: 0xffc082, intensity: 6.6, dist: 24, flickerPhase: 1.1 }, // 1F Dean's / East Restrooms
    { x: -18.0, y: 4.1, z: 35.25, color: 0x7ba4d8, intensity: 6.8, dist: 28, flickerPhase: 2.9 }, // 1F West Annex Hall
    { x: 18.0, y: 4.1, z: 35.25, color: 0x83abdc, intensity: 6.8, dist: 28, flickerPhase: 4.4 }, // 1F East Annex Hall
    { x: -35.5, y: 8.2, z: -32, color: 0x8cb0dd, intensity: 10.2, dist: 44 }, // Gym
    { x: 35.5, y: 4.1, z: -32, color: 0x9ec0de, intensity: 8.4, dist: 38 }, // Cafeteria
    { x: -35.5, y: 4.1, z: 32, color: 0x86aad8, intensity: 7.6, dist: 36, flickerPhase: 2.7 }, // Locker Hall
    { x: 35.5, y: 4.1, z: 32, color: 0xf7be84, intensity: 8.2, dist: 36 }, // Auditorium
    { x: -57, y: 4.1, z: 0, color: 0x7ba4d6, intensity: 7.4, dist: 34, flickerPhase: 3.4 }, // 1F Outer West
    { x: 57, y: 4.1, z: 0, color: 0x94c2be, intensity: 7.4, dist: 34 }, // 1F Outer East
    { x: -60, y: 4.1, z: -35, color: 0xf0b880, intensity: 7.0, dist: 32 }, // Athletic Wing
    { x: 60, y: 4.1, z: -35, color: 0x9fcad0, intensity: 7.4, dist: 32 }, // Kitchen
    { x: -60, y: 4.1, z: 35, color: 0x7fa5d0, intensity: 6.8, dist: 32, flickerPhase: 5.1 }, // Maint Storage
    { x: 60, y: 4.1, z: 35, color: 0xf0bc84, intensity: 7.0, dist: 32 }, // Prop Storage
    // 2F Corridors, Wings, New Side Halls & Elevator Lobby
    { x: -25.0, y: 9.1, z: 16.5, color: 0x8db3e6, intensity: 8.0, dist: 30, flickerPhase: 4.1 },
    { x: -26.5, y: 8.3, z: 14.8, color: 0xff2432, intensity: 5.8, dist: 15, isEmergency: true, protectedNav: true },
    { x: 0, y: 9.1, z: 17.5, color: 0x85afe4, intensity: 7.8, dist: 35, flickerPhase: 4.7 },
    { x: -38.0, y: 9.1, z: 0.0, color: 0x7da7db, intensity: 7.2, dist: 28, flickerPhase: 1.7 },
    { x: 38.0, y: 9.1, z: 0.0, color: 0x85afe4, intensity: 7.2, dist: 28, flickerPhase: 3.6 },
    { x: -28.0, y: 9.1, z: 5.5, color: 0x88b4d8, intensity: 6.4, dist: 24, flickerPhase: 2.5 },
    { x: 28.0, y: 9.1, z: 4.5, color: 0x89b3de, intensity: 6.6, dist: 24, flickerPhase: 5.2 },
    { x: -35.5, y: 9.1, z: 32, color: 0x4cc4ba, intensity: 9.8, dist: 38 }, // 2F Bio Containment
    { x: -35.5, y: 8.5, z: 21.0, color: 0xff2634, intensity: 6.2, dist: 16, flickerPhase: 0.9, isEmergency: true, protectedNav: true },
    { x: 35.5, y: 9.1, z: -32, color: 0xf4bc80, intensity: 9.2, dist: 40 }, // Library
    { x: 35.5, y: 9.1, z: 35.25, color: 0x90b3dc, intensity: 7.8, dist: 36, flickerPhase: 1.8 }, // 2F Study Wing Corridor
    { x: -57, y: 9.1, z: 0, color: 0x80a8d6, intensity: 7.4, dist: 34, flickerPhase: 2.2 },
    { x: 57, y: 9.1, z: 0, color: 0x8fb2dc, intensity: 7.4, dist: 34 },
    { x: -60, y: 9.1, z: 35, color: 0x5ab4ac, intensity: 7.4, dist: 32 },
    { x: 60, y: 9.1, z: -35, color: 0xf2bc82, intensity: 7.6, dist: 32 },
    // 3F Corridors, Labs, Archive & Elevator Lobby
    { x: -25.0, y: 14.1, z: 16.5, color: 0x8db3e6, intensity: 8.0, dist: 30, flickerPhase: 5.4 },
    { x: -26.5, y: 13.3, z: 14.8, color: 0xff2432, intensity: 5.8, dist: 15, isEmergency: true, protectedNav: true },
    { x: 0, y: 14.1, z: 17.5, color: 0x85afe4, intensity: 7.8, dist: 35 },
    { x: -38.0, y: 14.1, z: 0.0, color: 0x7da7db, intensity: 7.2, dist: 28, flickerPhase: 0.6 },
    { x: 38.0, y: 14.1, z: 0.0, color: 0x85afe4, intensity: 7.2, dist: 28, flickerPhase: 4.9 },
    { x: -28.0, y: 14.1, z: 5.5, color: 0x88b4d8, intensity: 6.4, dist: 24, flickerPhase: 3.3 },
    { x: 28.0, y: 14.1, z: 4.5, color: 0x89b3de, intensity: 6.6, dist: 24, flickerPhase: 2.1 },
    { x: -35.5, y: 14.1, z: -32, color: 0x7faae2, intensity: 8.4, dist: 40, flickerPhase: 5.8 }, // Physics 302
    { x: -35.5, y: 14.1, z: 32, color: 0x86b8d8, intensity: 8.2, dist: 36 }, // Chem 301
    { x: 35.5, y: 14.1, z: -32, color: 0xf4b97c, intensity: 9.4, dist: 40 }, // Principal's Archive
    { x: 35.5, y: 13.5, z: -21.0, color: 0xff2634, intensity: 6.2, dist: 16, isEmergency: true, protectedNav: true },
    { x: 35.5, y: 14.1, z: 35.25, color: 0x90b3dc, intensity: 7.8, dist: 36, flickerPhase: 2.8 }, // 3F Lecture Wing Corridor
    { x: -57, y: 14.1, z: 0, color: 0xff3640, intensity: 7.4, dist: 26, flickerPhase: 1.5, isEmergency: true, protectedNav: true },
    { x: 57, y: 14.1, z: 0, color: 0x80a8da, intensity: 7.4, dist: 34 },
    { x: 60, y: 14.1, z: -35, color: 0xf2bc82, intensity: 7.5, dist: 32 },
    // Stairwell Emergency Sconces
    { x: -45, y: 7.5, z: 5, color: 0xff463d, intensity: 9.8, dist: 34, flickerPhase: 0.8, isEmergency: true, protectedNav: true },
    { x: 45, y: 7.5, z: 5, color: 0xff463d, intensity: 9.8, dist: 34, isEmergency: true, protectedNav: true },
  ];

  lightAnchors.forEach((a, idx) => {
    a.outageUntil = -1;
    a.flickerBurstUntil = -1;
    a.emergencyPulseUntil = -1;
    a.nextAutoFaultAt = 6 + ((idx * 17) % 19);
  });

  // Pool active local PointLights on Low / Medium / High (always allocate 8, toggle visible cleanly)
  const MAX_POOL_SIZE = 8;
  let activePoolSize = quality === 'low' ? 4 : quality === 'medium' ? 6 : 8;
  for (let i = 0; i < MAX_POOL_SIZE; i++) {
    const pl = new THREE.PointLight(0xdce8f5, 11, 38, 1.38);
    pl.position.set(0, 12, 0);
    pl.visible = i < activePoolSize;
    root.add(pl);
    accentLights.push(pl);
  }

  // Reusable ranking scratch array & colors (zero per-frame allocations)
  const scoredAnchors = lightAnchors.map((anchor) => ({ anchor, score: 0 }));
  const lastLightUpdatePos = new THREE.Vector3(9999, 9999, 9999);
  const lastShadowFocusPos = new THREE.Vector3(9999, 9999, 9999);
  let dustUpdateAccum = 0;
  const _baseColor = new THREE.Color();
  const _emergColor = new THREE.Color(0xff2836);

  const countActiveOutages = (elapsed: number): number => {
    let count = 0;
    for (let i = 0; i < lightAnchors.length; i++) {
      if ((lightAnchors[i].outageUntil ?? -1) > elapsed) count++;
    }
    return count;
  };

  const rankedLightScratch: Array<{ anchor: LightAnchor; dSq: number }> = lightAnchors.map((anchor) => ({
    anchor,
    dSq: 0,
  }));

  const triggerLightEventAt = (
    worldPos: THREE.Vector3,
    kind: 'flicker' | 'blackout' | 'emergency' | 'cascade_blackout' | 'corridor_red',
    duration: number,
    elapsed: number,
    outPos?: THREE.Vector3
  ): THREE.Vector3 | null => {
    let validCount = 0;
    for (let i = 0; i < lightAnchors.length; i++) {
      const a = lightAnchors[i];
      if (a.isEmergency || a.protectedNav) continue;
      const dx = a.x - worldPos.x;
      const dy = (a.y - worldPos.y) * 2.1;
      const dz = a.z - worldPos.z;
      const item = rankedLightScratch[validCount++];
      item.anchor = a;
      item.dSq = dx * dx + dy * dy + dz * dz;
    }
    if (validCount === 0) return null;

    // Partial selection sort for up to 2 nearest anchors (zero allocations)
    const takeCount = kind === 'cascade_blackout' || kind === 'corridor_red' ? Math.min(2, validCount) : 1;
    for (let k = 0; k < takeCount; k++) {
      let minIdx = k;
      for (let j = k + 1; j < validCount; j++) {
        if (rankedLightScratch[j].dSq < rankedLightScratch[minIdx].dSq) {
          minIdx = j;
        }
      }
      if (minIdx !== k) {
        const tmp = rankedLightScratch[k];
        rankedLightScratch[k] = rankedLightScratch[minIdx];
        rankedLightScratch[minIdx] = tmp;
      }
    }

    const primary = rankedLightScratch[0].anchor;
    if (kind === 'blackout') {
      if (countActiveOutages(elapsed) >= (activePoolSize <= 4 ? 1 : 2)) return null;
      primary.outageUntil = Math.max(primary.outageUntil ?? -1, elapsed + duration);
      primary.flickerBurstUntil = Math.max(primary.flickerBurstUntil ?? -1, elapsed + 0.55);
      atmosphereDetails.triggerSparkAt(new THREE.Vector3(primary.x, primary.y, primary.z));
    } else if (kind === 'cascade_blackout') {
      for (let k = 0; k < takeCount; k++) {
        const anch = rankedLightScratch[k].anchor;
        anch.flickerBurstUntil = Math.max(anch.flickerBurstUntil ?? -1, elapsed + 0.75 + k * 0.25);
        anch.outageUntil = Math.max(anch.outageUntil ?? -1, elapsed + duration + k * 0.35);
      }
      atmosphereDetails.triggerSparkAt(new THREE.Vector3(primary.x, primary.y, primary.z));
    } else if (kind === 'emergency' || kind === 'corridor_red') {
      for (let k = 0; k < takeCount; k++) {
        const anch = rankedLightScratch[k].anchor;
        anch.emergencyPulseUntil = Math.max(anch.emergencyPulseUntil ?? -1, elapsed + duration);
        anch.flickerBurstUntil = Math.max(anch.flickerBurstUntil ?? -1, elapsed + 0.85);
      }
    } else {
      primary.flickerBurstUntil = Math.max(primary.flickerBurstUntil ?? -1, elapsed + duration);
      if (Math.random() < 0.45) {
        atmosphereDetails.triggerSparkAt(new THREE.Vector3(primary.x, primary.y, primary.z));
      }
    }
    const target = outPos ?? new THREE.Vector3();
    return target.set(primary.x, primary.y, primary.z);
  };

  const updateDynamicLights = (
    camPos: THREE.Vector3,
    elapsed = 0,
    snakePos?: THREE.Vector3,
    structuralVibration = 0,
    dt = 0.016,
    blackoutFactor = 0,
    violentFlicker = 0,
    finalChaseActive = false
  ) => {
    const bf = THREE.MathUtils.clamp(blackoutFactor, 0, 1);
    const vf = THREE.MathUtils.clamp(violentFlicker, 0, 1);
    const chaoticWave =
      Math.sin(elapsed * 43.0) * 0.42 +
      Math.cos(elapsed * 71.0) * 0.34 +
      Math.sin(elapsed * 113.0) * 0.24;
    const violentBurst = vf > 0.01 ? (chaoticWave > 0.18 ? 1.55 : chaoticWave > -0.25 ? 0.42 : 0.07) : 1.0;
    const flickerLerp = vf > 0.01 ? THREE.MathUtils.lerp(1.0, violentBurst, vf) : 1.0;
    const blackoutScale = (1 - bf) * flickerLerp;

    hemi.intensity = THREE.MathUtils.lerp(baseHemiIntensity, 0.044, bf) * (vf > 0.01 ? Math.max(0.28, flickerLerp) : 1.0);
    sunLight.intensity = THREE.MathUtils.lerp(0.34, 0.022, bf) * (vf > 0.01 ? Math.max(0.22, flickerLerp) : 1.0);
    mats.emissiveFixture.emissiveIntensity = 0.54 * blackoutScale;
    mats.warmFixture.emissiveIntensity = 0.58 * blackoutScale;
    mats.emergencyLight.emissiveIntensity =
      (finalChaseActive ? 3.2 : 2.1) * (1 - bf * 0.72) * (vf > 0.01 ? Math.max(0.25, violentBurst) : 1.0);
    mats.volumetricShaft.opacity = 0.30 * Math.min(1.35, blackoutScale);
    mats.lightPool.opacity = 0.34 * Math.min(1.35, blackoutScale);
    for (let i = 0; i < keycardLights.length; i++) {
      keycardLights[i].intensity = keycards[i].collected ? 0 : 3.6 * (1 - bf * 0.85);
    }

    if (sunLight.castShadow) {
      const sdx = camPos.x - lastShadowFocusPos.x;
      const sdy = camPos.y - lastShadowFocusPos.y;
      const sdz = camPos.z - lastShadowFocusPos.z;
      if (sdx * sdx + sdy * sdy + sdz * sdz >= 6.25) {
        const snapX = Math.round(camPos.x);
        const snapY = Math.round(camPos.y);
        const snapZ = Math.round(camPos.z);
        lastShadowFocusPos.set(snapX, snapY, snapZ);
        sunLight.target.position.set(snapX, snapY, snapZ);
        sunLight.position.set(snapX + SUN_OFFSET_X, snapY + SUN_OFFSET_Y, snapZ + SUN_OFFSET_Z);
        sunLight.target.updateMatrixWorld();
      }
    }

    if (camPos.distanceToSquared(lastLightUpdatePos) >= 2.25) {
      lastLightUpdatePos.copy(camPos);
      for (let i = 0; i < scoredAnchors.length; i++) {
        const item = scoredAnchors[i];
        const dx = item.anchor.x - camPos.x;
        const dy = (item.anchor.y - camPos.y) * 2.2;
        const dz = item.anchor.z - camPos.z;
        item.score = dx * dx + dy * dy + dz * dz;
      }
      scoredAnchors.sort((a, b) => a.score - b.score);

      for (let i = 0; i < activePoolSize; i++) {
        const pl = accentLights[i];
        const a = scoredAnchors[i].anchor;
        pl.position.set(a.x, a.y, a.z);
        pl.color.setHex(a.color);
        pl.distance = a.dist;
      }
    }

    // Electrical fluorescent ballast stutter, local outages, emergency shifts & snake interference
    for (let i = 0; i < activePoolSize; i++) {
      const pl = accentLights[i];
      const a = scoredAnchors[i].anchor;
      const phase = a.flickerPhase ?? i * 1.13;

      // Staggered organic ballast instability so school corridors never feel flatly static
      if (elapsed > 2.5 && !a.isEmergency && !a.protectedNav && elapsed >= (a.nextAutoFaultAt ?? 999)) {
        a.nextAutoFaultAt = elapsed + 14 + Math.abs(Math.sin(elapsed * 1.7 + phase)) * 18;
        if (Math.sin(elapsed * 5.3 + phase) > 0.45 && countActiveOutages(elapsed) < 1) {
          a.outageUntil = elapsed + 3.2 + Math.abs(Math.cos(phase + elapsed)) * 2.4;
          a.flickerBurstUntil = elapsed + 0.4;
        } else {
          a.flickerBurstUntil = elapsed + 1.3 + Math.abs(Math.sin(phase + elapsed)) * 1.1;
        }
      }

      let mod = 1.0;
      const inOutage = (a.outageUntil ?? -1) > elapsed;
      const inEmergShift = (a.emergencyPulseUntil ?? -1) > elapsed;
      const inBurst = (a.flickerBurstUntil ?? -1) > elapsed;

      if (a.isEmergency) {
        mod = 0.72 + Math.sin(elapsed * 2.8 + phase) * 0.28;
      } else if (inOutage) {
        const rem = (a.outageUntil ?? elapsed) - elapsed;
        if (rem < 0.42) {
          // Sputtering fluorescent starter recovery
          const recWave = Math.sin(elapsed * 52 + phase) + Math.cos(elapsed * 31);
          mod = recWave > 0.2 ? 0.85 : 0.08;
        } else if (inBurst) {
          mod = Math.sin(elapsed * 48 + phase) > 0 ? 0.55 : 0.05;
        } else {
          // Never leave area pitch black for navigation: faint ambient bleed + flashlight keep doors visible
          mod = 0.06;
        }
      } else {
        const wave =
          Math.sin(elapsed * 7.2 + phase) * 0.45 +
          Math.sin(elapsed * 23.7 + phase * 2.3) * 0.35 +
          Math.cos(elapsed * 37.1 + phase * 1.1) * 0.2;

        if (inBurst) {
          if (wave < -0.22) mod = 0.14;
          else if (wave < 0.18) mod = 0.52;
          else mod = 1.02;
        } else if (a.flickerPhase !== undefined) {
          const stutterCycle = Math.sin(elapsed * 0.85 + phase * 1.9);
          if (stutterCycle > 0.84 && wave < -0.18) {
            mod = 0.32;
          } else {
            mod = wave < -0.58 ? 0.65 : 0.94 + wave * 0.06;
          }
        }
      }

      // Snake proximity electrical interference: lights flicker intensely when the giant serpent slithers nearby
      if (snakePos && !a.protectedNav) {
        const dx = a.x - snakePos.x;
        const dy = (a.y - snakePos.y) * 1.85;
        const dz = a.z - snakePos.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < 361) {
          const dist = Math.sqrt(dSq);
          const field = 1 - dist / 19.0;
          const interference =
            Math.sin(elapsed * 41.0 + phase) * 0.5 +
            Math.cos(elapsed * 67.0 + phase * 1.7) * 0.5;
          if (field > 0.45 && interference < -0.28) {
            mod *= 0.14;
          } else {
            mod *= 1 - field * 0.48 * Math.max(0, -interference);
          }
        }
      }

      // Violent asynchronous per-fixture electrical strobe during 5s Key Storm
      if (vf > 0.01) {
        const strobe =
          Math.sin(elapsed * 53.0 + phase * 3.1) * 0.5 +
          Math.cos(elapsed * 89.0 + phase * 1.9) * 0.5;
        const localMult = strobe > 0.12 ? 1.55 : strobe > -0.35 ? 0.36 : 0.05;
        mod *= THREE.MathUtils.lerp(1.0, localMult, vf);
      }

      // Emergency red voltage surge override (also pulses ominously across corridors in Key 3 Final Chase)
      if ((inEmergShift || (finalChaseActive && i % 2 === 0)) && !a.isEmergency) {
        _baseColor.setHex(a.color);
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * (finalChaseActive ? 8.2 : 6.4) + phase);
        pl.color.copy(_baseColor).lerp(_emergColor, finalChaseActive ? 0.65 : 0.78);
        mod = Math.max(mod * 0.65, 0.32 + pulse * 0.52);
      } else {
        pl.color.setHex(a.color);
      }

      pl.intensity = a.intensity * mod * (1 - bf);
    }

    // Subtle organic drift + vibration agitation for floating dust motes (~24Hz GPU buffer upload cadence)
    dustUpdateAccum += Math.min(dt, 0.05);
    if (dustUpdateAccum >= 0.042) {
      dustUpdateAccum = 0;
      const dustJolt = structuralVibration > 0.01 ? structuralVibration * 0.16 : 0;
      for (let i = 0; i < activeDustCount; i++) {
        const ph = i * 0.73;
        dustPos[i * 3] =
          dustBase[i * 3] +
          Math.sin(elapsed * 0.32 + ph) * 0.55 +
          Math.sin(elapsed * 26.0 + ph) * dustJolt;
        dustPos[i * 3 + 1] =
          dustBase[i * 3 + 1] +
          Math.cos(elapsed * 0.24 + ph * 1.3) * 0.32 +
          Math.cos(elapsed * 22.0 + ph) * dustJolt * 0.7;
        dustPos[i * 3 + 2] =
          dustBase[i * 3 + 2] +
          Math.sin(elapsed * 0.28 + ph * 0.7) * 0.55;
      }
      dustAttr.needsUpdate = true;
    }
    atmosphereDetails.updateFrame(dt, elapsed, structuralVibration, camPos);
  };
  updateDynamicLights(new THREE.Vector3(0, 1.65, 42), 0);

  const applyQuality = (q: GraphicsQuality) => {
    baseHemiIntensity = q === 'low' ? 0.24 : 0.18;
    hemi.intensity = baseHemiIntensity;

    const shadowsOn = q !== 'low' && !isSoftwareGl;
    sunLight.castShadow = shadowsOn;
    const targetMapSize = q === 'high' ? 2048 : 1024;
    if (sunLight.shadow.mapSize.width !== targetMapSize) {
      sunLight.shadow.mapSize.set(targetMapSize, targetMapSize);
      if (sunLight.shadow.map) {
        sunLight.shadow.map.dispose();
        sunLight.shadow.map = null;
      }
    }

    deskInst.castShadow = q === 'high' && !isSoftwareGl;
    for (let i = 0; i < doorLeaves.length; i++) {
      doorLeaves[i].castShadow = shadowsOn;
    }
    elevator.setQuality(q, isSoftwareGl);
    atmosphereDetails.setQuality(q);

    activePoolSize = q === 'low' ? 4 : q === 'medium' ? 6 : 8;
    for (let i = 0; i < accentLights.length; i++) {
      accentLights[i].visible = i < activePoolSize;
      if (i >= activePoolSize) {
        accentLights[i].intensity = 0;
      }
    }
    lastLightUpdatePos.set(9999, 9999, 9999);

    const showMedHigh = q !== 'low';
    for (let i = 0; i < medHighMeshes.length; i++) {
      medHighMeshes[i].visible = showMedHigh;
    }

    activeDustCount = q === 'low' ? 110 : q === 'medium' ? 220 : 320;
    dustGeo.setDrawRange(0, activeDustCount);
  };

  // Build spatial floor buckets so physics & LOS raycasts skip other floors
  const collidersByFloor = new Map<1 | 2 | 3, AABBCollider[]>([
    [1, []],
    [2, []],
    [3, []],
  ]);
  for (const c of colliders) {
    // Moving elevator cabin door travels dynamically across Floors 1..3 so track in every bucket
    if (c.id === 'col_elev_cabin_door') {
      collidersByFloor.get(1)!.push(c);
      collidersByFloor.get(2)!.push(c);
      collidersByFloor.get(3)!.push(c);
      continue;
    }
    if (c.minY <= 4.9 && c.maxY >= -0.5) collidersByFloor.get(1)!.push(c);
    if (c.minY <= 9.9 && c.maxY >= 2.6) collidersByFloor.get(2)!.push(c);
    if (c.minY <= 15.5 && c.maxY >= 7.6) collidersByFloor.get(3)!.push(c);
  }

  return {
    root,
    colliders,
    collidersByFloor,
    stairs: blueprint.stairs,
    doors,
    lockers,
    keycards,
    elevator,
    accentLights,
    sunLight,
    ventPositions: atmosphereDetails.ventPositions,
    dripPositions: atmosphereDetails.dripPositions,
    brokenWindowPositions: atmosphereDetails.brokenWindowPositions,
    triggerSparkAt: atmosphereDetails.triggerSparkAt,
    triggerDebrisFallAt: atmosphereDetails.triggerDebrisFallAt,
    triggerNearbyChairFall: atmosphereDetails.triggerNearbyChairFall,
    updateDynamicLights,
    applyQuality,
    triggerLightEventAt,
    dispose: () => {
      elevator.dispose();
      atmosphereDetails.dispose();
      disposableGeos.forEach((g) => g.dispose());
      disposableMaterials.forEach((m) => m.dispose());
      disposableTextures.forEach((t) => t.dispose());
    },
  };
}
