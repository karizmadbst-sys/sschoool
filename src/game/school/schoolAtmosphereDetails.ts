import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MaterialLibrary } from '../materials/materialLibrary';
import { AABBCollider, FLOOR_HEIGHT, GraphicsQuality, NavNode } from '../types';
import {
  buildAbandonedClassroomDecor,
  ExistingDeskAnchor,
} from './abandonedClassrooms';
import {
  DoorSpawnSpec,
  KeycardSpawnSpec,
  LockerSpawnSpec,
  WallSegmentSpec,
} from './schoolLayout';

function makeDeterministicRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Builds a genuine 3D 3-leaf ivy cluster geometry (cupped/arched blades at varied pitches)
 * so every instanced cluster has real 3D depth, normal shading, and silhouette from any angle.
 */
function create3DIvyClusterGeometry(): THREE.BufferGeometry {
  const blades: THREE.BufferGeometry[] = [];
  const configs: Array<{ yaw: number; pitch: number; roll: number; scale: number; ox: number; oy: number; oz: number }> = [
    { yaw: 0.0, pitch: 0.25, roll: 0.0, scale: 1.0, ox: 0, oy: 0.04, oz: 0.02 },
    { yaw: -0.68, pitch: 0.42, roll: 0.28, scale: 0.78, ox: -0.09, oy: -0.04, oz: 0.03 },
    { yaw: 0.65, pitch: 0.38, roll: -0.26, scale: 0.82, ox: 0.09, oy: -0.03, oz: 0.03 },
  ];

  for (const cfg of configs) {
    const p = new THREE.PlaneGeometry(0.26 * cfg.scale, 0.26 * cfg.scale, 2, 2);
    const pos = p.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const distEdge = Math.abs(vx) / (0.13 * cfg.scale);
      const archZ = Math.sin((vy / (0.13 * cfg.scale) + 1) * Math.PI * 0.5) * 0.032 - distEdge * 0.018;
      pos.setZ(i, archZ);
    }
    p.computeVertexNormals();
    p.rotateX(cfg.pitch);
    p.rotateY(cfg.yaw);
    p.rotateZ(cfg.roll);
    p.translate(cfg.ox, cfg.oy, cfg.oz);
    blades.push(p);
  }

  const merged = mergeGeometries(blades, false)!;
  blades.forEach((b) => b.dispose());
  return merged;
}

/**
 * Builds a 3D multi-blade weed/fern crack tuft geometry for wall-floor cracks & courtyard seams.
 */
function create3DCrackTuftGeometry(): THREE.BufferGeometry {
  const blades: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + (i % 2) * 0.22;
    const blade = new THREE.PlaneGeometry(0.08, 0.28 + (i % 3) * 0.06, 1, 3);
    blade.translate(0, 0.14, 0);
    const pos = blade.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const y = pos.getY(v);
      const t = y / 0.34;
      pos.setX(v, pos.getX(v) * (1 - t * 0.72));
      pos.setZ(v, t * t * 0.11);
    }
    blade.computeVertexNormals();
    blade.rotateX(0.28 + (i % 2) * 0.16);
    blade.rotateY(ang);
    blades.push(blade);
  }
  const merged = mergeGeometries(blades, false)!;
  blades.forEach((b) => b.dispose());
  return merged;
}

/**
 * Builds an irregular multi-lobed 3D moss cushion geometry.
 */
function create3DMossCushionGeometry(): THREE.BufferGeometry {
  const blobs: THREE.BufferGeometry[] = [];
  const offsets: Array<[number, number, number, number, number]> = [
    [0, 0.04, 0, 0.22, 0.12],
    [-0.12, 0.03, 0.06, 0.16, 0.09],
    [0.13, 0.03, -0.04, 0.15, 0.09],
    [0.02, 0.03, 0.11, 0.14, 0.08],
  ];
  for (const [ox, oy, oz, rx, ry] of offsets) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(rx, ry, rx * 0.88);
    g.translate(ox, oy, oz);
    blobs.push(g);
  }
  const merged = mergeGeometries(blobs, false)!;
  blobs.forEach((b) => b.dispose());
  return merged;
}

/**
 * Builds a single UV-mapped wall drawing quad facing a wall normal.
 * Atlas is 4 columns x 2 rows.
 */
function createAtlasQuad(
  x: number,
  y: number,
  z: number,
  rotY: number,
  w: number,
  h: number,
  cellCol: number,
  cellRow: number,
  tiltZ = 0
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.attributes.uv;
  const u0 = cellCol / 4;
  const u1 = (cellCol + 1) / 4;
  const v1 = 1 - cellRow / 2;
  const v0 = 1 - (cellRow + 1) / 2;
  uv.setXY(0, u0, v1);
  uv.setXY(1, u1, v1);
  uv.setXY(2, u0, v0);
  uv.setXY(3, u1, v0);

  if (Math.abs(tiltZ) > 0.001) {
    geo.rotateZ(tiltZ);
  }
  geo.rotateY(rotY);
  geo.translate(x, y, z);
  return geo;
}

interface TippableChair {
  group: THREE.Group;
  position: THREE.Vector3;
  floor: 1 | 2 | 3;
  fallen: boolean;
  falling: boolean;
  progress: number;
  baseRotY: number;
  fallDirSign: 1 | -1;
}

export interface AtmosphereBuildResult {
  ventPositions: THREE.Vector3[];
  dripPositions: THREE.Vector3[];
  brokenWindowPositions: THREE.Vector3[];
  triggerSparkAt: (worldPos: THREE.Vector3) => void;
  triggerDebrisFallAt: (worldPos: THREE.Vector3) => void;
  triggerNearbyChairFall: (playerPos: THREE.Vector3, outPos?: THREE.Vector3) => THREE.Vector3 | null;
  setQuality: (q: GraphicsQuality) => void;
  updateFrame: (
    dt: number,
    elapsed: number,
    structuralVibration: number,
    camPos?: THREE.Vector3
  ) => void;
  /** @deprecated Alias kept for compatibility with callers invoking updateVibration */
  updateVibration: (strength: number, elapsed: number) => void;
  dispose: () => void;
}

export interface AtmosphereLayoutContext {
  doors?: DoorSpawnSpec[];
  keycards?: KeycardSpawnSpec[];
  navNodes?: Map<string, NavNode>;
  existingDesks?: ExistingDeskAnchor[];
}

export function buildSchoolAtmosphereDetails(
  root: THREE.Group,
  mats: MaterialLibrary,
  quality: GraphicsQuality,
  isSoftwareGl: boolean,
  colliders?: AABBCollider[],
  walls: WallSegmentSpec[] = [],
  lockers: LockerSpawnSpec[] = [],
  layoutContext?: AtmosphereLayoutContext
): AtmosphereBuildResult {
  const geos: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const rng = makeDeterministicRng(202611);
  const dummy = new THREE.Object3D();
  const highShadowCasters: THREE.Object3D[] = [];
  const medHighDetailMeshes: THREE.Object3D[] = [];

  // Bucket helper for merging static architectural destruction layers cleanly
  const flushMerged = (list: THREE.BufferGeometry[], mat: THREE.Material, castShadow = false, trackHighShadow = false) => {
    if (list.length === 0) return;
    const merged = mergeGeometries(list, false);
    list.forEach((g) => g.dispose());
    if (!merged) return;
    track(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    if (trackHighShadow) highShadowCasters.push(mesh);
    root.add(mesh);
  };

  // ---------------------------------------------------------------------------
  // 1. REAL 3D WALL & CEILING VEGETATION (Climbing Vines, Hanging Tendrils, Gnarled Roots, Ivy, Moss)
  // ---------------------------------------------------------------------------
  const vineGeos: THREE.BufferGeometry[] = [];
  const leafTransforms: Array<{ pos: THREE.Vector3; rot: THREE.Euler; scale: number; tint: number }> = [];
  const mossTransforms: Array<{ pos: THREE.Vector3; rot: THREE.Euler; sx: number; sy: number; sz: number }> = [];
  const tuftTransforms: Array<{ pos: THREE.Vector3; rotY: number; scale: number }> = [];

  const leafMultiplier = quality === 'low' ? 0.58 : quality === 'medium' ? 0.85 : 1.0;

  const addClimbingVine = (
    points: THREE.Vector3[],
    wallNormal: THREE.Vector3,
    baseRadius: number,
    leafCount: number
  ) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeSegs = Math.max(8, Math.min(20, Math.round(points.length * 4)));
    const tube = new THREE.TubeGeometry(curve, tubeSegs, baseRadius, 5, false);
    vineGeos.push(tube);

    const targetLeaves = Math.max(4, Math.round(leafCount * leafMultiplier));
    const baseYaw = Math.atan2(wallNormal.x, wallNormal.z);
    for (let i = 0; i < targetLeaves; i++) {
      const t = 0.06 + (i / Math.max(1, targetLeaves - 1)) * 0.92;
      const pt = curve.getPointAt(t);
      const jitterSide = (rng() - 0.5) * 0.24;
      const tangent = curve.getTangentAt(t);
      const sideVec = new THREE.Vector3().crossVectors(tangent, wallNormal).normalize();
      if (sideVec.lengthSq() < 0.01) sideVec.set(1, 0, 0);

      const pos = pt
        .clone()
        .addScaledVector(wallNormal, 0.03 + rng() * 0.04)
        .addScaledVector(sideVec, jitterSide);

      const rot = new THREE.Euler(
        (rng() - 0.5) * 0.65,
        baseYaw + (rng() - 0.5) * 1.1,
        (rng() - 0.5) * 0.85
      );
      const scale = 0.72 + rng() * 0.58;
      leafTransforms.push({ pos, rot, scale, tint: rng() });
    }
  };

  const addHangingVine = (
    topX: number,
    topY: number,
    topZ: number,
    hangLen: number,
    leafCount: number
  ) => {
    const midX = topX + (rng() - 0.5) * 0.22;
    const midZ = topZ + (rng() - 0.5) * 0.22;
    const pts = [
      new THREE.Vector3(topX, topY, topZ),
      new THREE.Vector3(midX, topY - hangLen * 0.45, midZ),
      new THREE.Vector3(topX + (rng() - 0.5) * 0.28, topY - hangLen, topZ + (rng() - 0.5) * 0.28),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    vineGeos.push(new THREE.TubeGeometry(curve, 10, 0.018, 4, false));

    const targetLeaves = Math.max(4, Math.round(leafCount * leafMultiplier));
    for (let i = 0; i < targetLeaves; i++) {
      const t = 0.1 + (i / Math.max(1, targetLeaves - 1)) * 0.88;
      const pt = curve.getPointAt(t);
      const rot = new THREE.Euler(
        0.2 + (rng() - 0.5) * 0.7,
        rng() * Math.PI * 2,
        (rng() - 0.5) * 0.7
      );
      const scale = (0.78 + rng() * 0.45) * (1.0 - t * 0.22);
      leafTransforms.push({ pos: pt, rot, scale, tint: rng() });
    }
  };

  // Gnarled creeping roots bursting out along damaged wall-floor baseboards
  const addGnarledRoot = (x: number, y: number, z: number, nx: number, nz: number) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x + nx * 0.02, y + 0.55 + rng() * 0.35, z + nz * 0.02),
      new THREE.Vector3(x + nx * 0.09, y + 0.24, z + nz * 0.09),
      new THREE.Vector3(x + nx * 0.22 + (rng() - 0.5) * 0.2, y + 0.04, z + nz * 0.22 + (rng() - 0.5) * 0.2),
      new THREE.Vector3(x + nx * 0.42 + (rng() - 0.5) * 0.3, y + 0.02, z + nz * 0.42 + (rng() - 0.5) * 0.3),
    ]);
    vineGeos.push(new THREE.TubeGeometry(curve, 9, 0.036, 5, false));
  };

  const nPlusX = new THREE.Vector3(1, 0, 0);
  const nMinusX = new THREE.Vector3(-1, 0, 0);
  const nPlusZ = new THREE.Vector3(0, 0, 1);
  const nMinusZ = new THREE.Vector3(0, 0, -1);

  const ATRIUM_PILLARS: ReadonlyArray<[number, number]> = [
    [-9.2, -8.7],
    [9.2, -8.7],
    [-9.2, 8.7],
    [9.2, 8.7],
  ];

  // Validates and snaps any wall-attached element onto an actual solid wall face or Atrium pillar.
  // Rejects placements in mid-air, inside doorway openings, across window panes, or behind hiding lockers.
  interface SnappedWallSpot {
    x: number;
    y: number;
    z: number;
    rotY: number;
    nx: number;
    nz: number;
  }

  const snapToSolidWall = (
    targetX: number,
    targetY: number,
    targetZ: number,
    rotY: number,
    elemW: number,
    elemH: number,
    surfaceOffset: number
  ): SnappedWallSpot | null => {
    const nx = Math.round(Math.sin(rotY));
    const nz = Math.round(Math.cos(rotY));
    const isNormalX = Math.abs(nx) === 1 && nz === 0;
    const isNormalZ = Math.abs(nz) === 1 && nx === 0;
    if (!isNormalX && !isNormalZ) return null;

    const floor: 1 | 2 | 3 = targetY >= 9.6 ? 3 : targetY >= 4.6 ? 2 : 1;
    const baseY = (floor - 1) * FLOOR_HEIGHT;

    // 1. Check 3-story Atrium Concrete Pillars first (0.75 x 15 x 0.75, half = 0.375)
    for (const [px, pz] of ATRIUM_PILLARS) {
      const pHalf = 0.375;
      if (isNormalX && Math.abs(targetZ - pz) <= pHalf && Math.abs(targetX - px) <= 0.65 && elemW <= 0.76) {
        return {
          x: px + nx * (pHalf + surfaceOffset),
          y: targetY,
          z: pz,
          rotY,
          nx,
          nz,
        };
      }
      if (isNormalZ && Math.abs(targetX - px) <= pHalf && Math.abs(targetZ - pz) <= 0.65 && elemW <= 0.76) {
        return {
          x: px,
          y: targetY,
          z: pz + nz * (pHalf + surfaceOffset),
          rotY,
          nx,
          nz,
        };
      }
    }

    if (walls.length === 0) {
      return { x: targetX, y: targetY, z: targetZ, rotY, nx, nz };
    }

    const halfW = elemW * 0.5;
    const halfH = elemH * 0.5;
    let bestWall: WallSegmentSpec | null = null;
    let bestPerpDist = 0.52;

    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (w.floor !== floor) continue;
      const wallH = w.height ?? 4.6;
      if (targetY - halfH < baseY + 0.02 || targetY + halfH > baseY + wallH - 0.04) continue;

      const isHorizX = Math.abs(w.x2 - w.x1) >= Math.abs(w.z2 - w.z1);
      if (isNormalZ && !isHorizX) continue;
      if (isNormalX && isHorizX) continue;

      const minAlong = isHorizX ? Math.min(w.x1, w.x2) : Math.min(w.z1, w.z2);
      const maxAlong = isHorizX ? Math.max(w.x1, w.x2) : Math.max(w.z1, w.z2);
      const along = isHorizX ? targetX : targetZ;
      if (along - halfW < minAlong + 0.12 || along + halfW > maxAlong - 0.12) continue;

      // Reject doorway opening overlaps (y < 3.08m above floor)
      if (w.hasDoorway) {
        const doorW = w.doorWidth ?? 2.6;
        const centerAlong = (minAlong + maxAlong) * 0.5;
        if (
          targetY - halfH < baseY + 3.08 &&
          along + halfW > centerAlong - doorW * 0.5 - 0.14 &&
          along - halfW < centerAlong + doorW * 0.5 + 0.14
        ) {
          continue;
        }
      }

      // Reject window glass openings on exterior/courtyard walls (y in 0.98..3.72m above floor)
      const segLen = maxAlong - minAlong;
      if (w.hasWindow && segLen > 6) {
        if (targetY + halfH > baseY + 1.0 && targetY - halfH < baseY + 3.7) {
          continue;
        }
      }

      const wallConst = isHorizX ? w.z1 : w.x1;
      const perp = isHorizX ? Math.abs(targetZ - wallConst) : Math.abs(targetX - wallConst);
      if (perp < bestPerpDist) {
        bestPerpDist = perp;
        bestWall = w;
      }
    }

    if (!bestWall) return null;

    const thick = bestWall.thickness ?? 0.34;
    const isHorizX = Math.abs(bestWall.x2 - bestWall.x1) >= Math.abs(bestWall.z2 - bestWall.z1);
    const snapX = isHorizX ? targetX : bestWall.x1 + nx * (thick * 0.5 + surfaceOffset);
    const snapZ = isHorizX ? bestWall.z1 + nz * (thick * 0.5 + surfaceOffset) : targetZ;

    // Reject if overlapping any hiding locker sitting flush on this wall face
    for (let i = 0; i < lockers.length; i++) {
      const lk = lockers[i];
      if (Math.abs(lk.y - baseY) > 1.0) continue;
      if (targetY - halfH > lk.y + 2.38) continue;
      if (Math.abs(snapX - lk.x) < 0.72 + halfW * 0.5 && Math.abs(snapZ - lk.z) < 0.72 + halfW * 0.5) {
        return null;
      }
    }

    return { x: snapX, y: targetY, z: snapZ, rotY, nx, nz };
  };

  for (const zPos of [-46, -40, -34, -27, -23]) {
    addClimbingVine(
      [
        new THREE.Vector3(-14.81, 0.05, zPos),
        new THREE.Vector3(-14.80, 1.5, zPos + 0.4),
        new THREE.Vector3(-14.80, 3.1, zPos - 0.3),
        new THREE.Vector3(-14.81, 4.7, zPos + 0.25),
      ],
      nPlusX,
      0.032,
      18
    );
    addClimbingVine(
      [
        new THREE.Vector3(14.81, 0.05, zPos + 0.5),
        new THREE.Vector3(14.80, 1.6, zPos - 0.2),
        new THREE.Vector3(14.80, 3.2, zPos + 0.4),
        new THREE.Vector3(14.81, 4.9, zPos - 0.1),
      ],
      nMinusX,
      0.03,
      18
    );
  }
  for (const xPos of [-11, -5, 4, 11]) {
    addClimbingVine(
      [
        new THREE.Vector3(xPos, 0.05, -49.81),
        new THREE.Vector3(xPos + 0.5, 2.2, -49.80),
        new THREE.Vector3(xPos - 0.3, 4.8, -49.80),
        new THREE.Vector3(xPos + 0.4, 7.6, -49.81),
      ],
      nPlusZ,
      0.034,
      22
    );
  }
  for (const hx of [-12.5, -7.2, 6.8, 12.2]) {
    addHangingVine(hx, 9.8, -20.2, 2.1, 12);
    addHangingVine(hx * 0.85, 14.8, -20.2, 2.4, 12);
  }

  for (const [px, pz, nx, nz] of [
    [-9.2, -8.7, 1, 1],
    [9.2, -8.7, -1, 1],
    [-9.2, 8.7, 1, -1],
    [9.2, 8.7, -1, -1],
  ] as const) {
    const faceX = px + nx * 0.40;
    addClimbingVine(
      [
        new THREE.Vector3(faceX, 0.05, pz),
        new THREE.Vector3(faceX, 2.5, pz + nz * 0.18),
        new THREE.Vector3(faceX, 5.4, pz - nz * 0.12),
        new THREE.Vector3(faceX, 8.6, pz + nz * 0.15),
        new THREE.Vector3(faceX, 11.8, pz),
      ],
      new THREE.Vector3(nx, 0, 0),
      0.034,
      28
    );
  }
  for (const [hx, hz, len] of [
    [-8.2, -7.8, 2.8],
    [-8.4, 1.5, 2.2],
    [-8.2, 7.4, 3.1],
    [8.2, -7.6, 2.6],
    [8.4, -1.8, 2.3],
    [8.2, 7.5, 2.9],
    [-3.5, -8.1, 2.0],
    [3.2, 8.1, 2.2],
  ] as const) {
    addHangingVine(hx, 14.9, hz, len, 13);
  }
  for (const [bx, by, bz, len] of [
    [-8.9, 4.95, -4.5, 1.45],
    [8.9, 4.95, 4.2, 1.55],
    [-8.9, 9.95, 3.6, 1.65],
    [8.9, 9.95, -5.0, 1.5],
  ] as const) {
    addHangingVine(bx, by, bz, len, 10);
  }

  const wallVinePlacements: Array<[number, number, number, THREE.Vector3, number]> = [
    [-15.0, 0, 29.5, nPlusX, 3.4],
    [15.0, 0, 44.0, nMinusX, 3.2],
    [-21.0, 0, 24.5, nMinusX, 3.0],
    [21.0, 0, 26.0, nPlusX, 3.0],
    [-50.0, 0, -44.0, nPlusX, 4.2],
    [-50.0, 0, -26.0, nPlusX, 4.0],
    [-50.0, 0, 4.0, nPlusX, 4.0],
    [50.0, 0, 4.0, nMinusX, 4.0],
    [-35.0, 0, 12.2, nMinusX, 3.2],
    [35.0, 0, -12.2, nPlusX, 3.2],
    [-50.0, 5, 41.0, nPlusX, 3.8],
    [-28.5, 5, 20.5, nPlusZ, 3.2],
    [21.0, 5, -26.0, nPlusX, 3.5],
    [-50.0, 5, -6.5, nPlusX, 3.6],
    [-50.0, 10, -40.0, nPlusX, 3.6],
    [50.0, 10, -32.0, nMinusX, 3.4],
    [-21.0, 10, 44.0, nMinusX, 3.2],
    [-28.5, 0, 20.5, nMinusZ, 3.1],
    [28.5, 5, 20.5, nMinusZ, 2.8],
    [-15.0, 10, 29.0, nPlusX, 3.2],
    [35.5, 10, 47.2, nMinusX, 3.1],
  ];

  for (const [vx, vy, vz, norm, height] of wallVinePlacements) {
    const rotY = Math.atan2(norm.x, norm.z);
    const snapped = snapToSolidWall(vx, vy + height * 0.5, vz, rotY, 0.7, Math.min(3.8, height), 0.022);
    if (!snapped) continue;
    const alongZ = Math.abs(norm.x) > 0.5;
    addClimbingVine(
      [
        new THREE.Vector3(snapped.x, vy + 0.04, snapped.z),
        new THREE.Vector3(snapped.x + (alongZ ? 0 : 0.35), vy + height * 0.36, snapped.z + (alongZ ? 0.35 : 0)),
        new THREE.Vector3(snapped.x + (alongZ ? 0 : -0.28), vy + height * 0.72, snapped.z + (alongZ ? -0.28 : 0)),
        new THREE.Vector3(snapped.x + (alongZ ? 0 : 0.22), vy + height, snapped.z + (alongZ ? 0.22 : 0)),
      ],
      norm,
      0.026,
      14
    );
    addGnarledRoot(snapped.x, vy, snapped.z, norm.x, norm.z);
  }

  const mossSpots: Array<[number, number, number]> = [
    [-14.6, 0, -48.5], [-14.6, 0, -38.0], [-14.6, 0, -24.5],
    [14.6, 0, -47.0], [14.6, 0, -32.0], [14.6, 0, -22.5],
    [-2.5, 0, -29.2], [2.4, 0, -31.1], [0.5, 0, -27.4],
    [-49.5, 0, -48.8], [-49.5, 0, -22.2], [-22.0, 0, -49.5],
    [-9.0, 0, -8.5], [9.0, 0, 8.5], [-14.5, 0, 49.2], [14.5, 0, 49.2],
    [-49.5, 0, 13.8], [49.5, 0, 13.8],
    [-49.5, 5, 49.2], [-44.5, 5, 46.2], [-21.5, 5, 22.0],
    [21.5, 5, -49.2], [-49.5, 5, -13.5], [49.5, 5, -13.5],
    [-49.5, 10, -49.2], [-49.5, 10, 49.2], [49.5, 10, -49.2],
    [-21.5, 10, 22.0], [21.5, 10, 49.2],
  ];

  for (const [mx, my, mz] of mossSpots) {
    mossTransforms.push({
      pos: new THREE.Vector3(mx, my, mz),
      rot: new THREE.Euler(0, rng() * Math.PI * 2, 0),
      sx: 0.9 + rng() * 0.9,
      sy: 0.7 + rng() * 0.7,
      sz: 0.9 + rng() * 0.9,
    });
    tuftTransforms.push({
      pos: new THREE.Vector3(mx + (rng() - 0.5) * 0.45, my, mz + (rng() - 0.5) * 0.45),
      rotY: rng() * Math.PI * 2,
      scale: 0.8 + rng() * 0.7,
    });
    if (rng() > 0.35) {
      tuftTransforms.push({
        pos: new THREE.Vector3(mx + (rng() - 0.5) * 0.6, my, mz + (rng() - 0.5) * 0.6),
        rotY: rng() * Math.PI * 2,
        scale: 0.65 + rng() * 0.55,
      });
    }
  }

  flushMerged(vineGeos, mats.vineBark, quality === 'high' && !isSoftwareGl, true);

  if (leafTransforms.length > 0) {
    const leafGeo = track(create3DIvyClusterGeometry());
    const leafInst = new THREE.InstancedMesh(leafGeo, mats.ivyLeaf, leafTransforms.length);
    const tint = new THREE.Color();
    leafTransforms.forEach((lt, idx) => {
      dummy.position.copy(lt.pos);
      dummy.rotation.copy(lt.rot);
      dummy.scale.setScalar(lt.scale);
      dummy.updateMatrix();
      leafInst.setMatrixAt(idx, dummy.matrix);
      tint.setHSL(0.26 + lt.tint * 0.08, 0.36 + lt.tint * 0.18, 0.44 + lt.tint * 0.28);
      leafInst.setColorAt(idx, tint);
    });
    leafInst.instanceMatrix.needsUpdate = true;
    if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
    leafInst.computeBoundingSphere();
    leafInst.castShadow = quality === 'high' && !isSoftwareGl;
    leafInst.receiveShadow = true;
    highShadowCasters.push(leafInst);
    root.add(leafInst);
  }

  if (mossTransforms.length > 0) {
    const mossGeo = track(create3DMossCushionGeometry());
    const mossInst = new THREE.InstancedMesh(mossGeo, mats.mossCluster, mossTransforms.length);
    const tint = new THREE.Color();
    mossTransforms.forEach((mt, idx) => {
      dummy.position.copy(mt.pos);
      dummy.rotation.copy(mt.rot);
      dummy.scale.set(mt.sx, mt.sy, mt.sz);
      dummy.updateMatrix();
      mossInst.setMatrixAt(idx, dummy.matrix);
      tint.setHSL(0.27 + (idx % 4) * 0.02, 0.35, 0.45 + (idx % 3) * 0.1);
      mossInst.setColorAt(idx, tint);
    });
    mossInst.instanceMatrix.needsUpdate = true;
    if (mossInst.instanceColor) mossInst.instanceColor.needsUpdate = true;
    mossInst.computeBoundingSphere();
    mossInst.receiveShadow = true;
    root.add(mossInst);
  }

  if (tuftTransforms.length > 0) {
    const tuftGeo = track(create3DCrackTuftGeometry());
    const tuftInst = new THREE.InstancedMesh(tuftGeo, mats.ivyLeaf, tuftTransforms.length);
    const tint = new THREE.Color();
    tuftTransforms.forEach((tt, idx) => {
      dummy.position.copy(tt.pos);
      dummy.rotation.set(0, tt.rotY, 0);
      dummy.scale.setScalar(tt.scale);
      dummy.updateMatrix();
      tuftInst.setMatrixAt(idx, dummy.matrix);
      tint.setHSL(0.25 + (idx % 5) * 0.02, 0.38, 0.42 + (idx % 4) * 0.08);
      tuftInst.setColorAt(idx, tint);
    });
    tuftInst.instanceMatrix.needsUpdate = true;
    if (tuftInst.instanceColor) tuftInst.instanceColor.needsUpdate = true;
    tuftInst.computeBoundingSphere();
    tuftInst.receiveShadow = true;
    root.add(tuftInst);
  }

  // ---------------------------------------------------------------------------
  // 2. SEVERE 3D WALL DESTRUCTION: EXPOSED BRICKS, BROKEN PLASTER, DEEP CRACKS & CLAW GOUGES
  // ---------------------------------------------------------------------------
  const brickBreakGeos: THREE.BufferGeometry[] = [];
  const plasterLipGeos: THREE.BufferGeometry[] = [];
  const crackGougeGeos: THREE.BufferGeometry[] = [];

  // Exposed brickwork patches where old school plaster broke away (with broken plaster perimeter lips)
  const addBrickBreakout = (
    x: number,
    y: number,
    z: number,
    rotY: number,
    w: number,
    h: number
  ) => {
    // Inner exposed masonry course proud of wall surface by ~0.015m so zero z-fighting
    const brickPanel = new THREE.BoxGeometry(w, h, 0.032);
    brickPanel.rotateY(rotY);
    brickPanel.translate(x, y, z);
    brickBreakGeos.push(brickPanel);

    // Jagged overhanging plaster lips framing the breakout + bent exposed rebar rod on severe ones
    for (let s = 0; s < 5; s++) {
      const ang = (s / 5) * Math.PI * 2 + rng() * 0.5;
      const rx = Math.cos(ang) * w * 0.48;
      const ry = Math.sin(ang) * h * 0.48;
      const chunk = new THREE.BoxGeometry(0.28 + rng() * 0.38, 0.16 + rng() * 0.24, 0.055);
      chunk.rotateZ((rng() - 0.5) * 0.45);
      chunk.translate(rx, ry, 0.014);
      chunk.rotateY(rotY);
      chunk.translate(x, y, z);
      plasterLipGeos.push(chunk);
    }
  };

  const brickLocations: Array<[number, number, number, number, number, number]> = [
    // Floor 1: Reception/Admin, Annex Halls, Mid-Wing Corridors, Gym, Locker Hall, Stairwells
    [-15.0, 1.85, 42.5, Math.PI / 2, 2.2, 1.6],
    [15.0, 1.65, 28.5, -Math.PI / 2, 1.9, 1.4],
    [-15.0, 1.75, 27.0, -Math.PI / 2, 2.0, 1.4],
    [-26.5, 1.95, 20.5, Math.PI, 2.4, 1.5],
    [24.0, 1.85, 20.5, Math.PI, 2.1, 1.4],
    [-25.0, 2.0, -20.5, 0, 2.2, 1.6],
    [-50.0, 2.2, -30.5, Math.PI / 2, 2.4, 1.7],
    [-35.0, 1.8, -0.5, -Math.PI / 2, 1.8, 1.3],
    [35.0, 1.85, 1.2, Math.PI / 2, 1.8, 1.35],
    [-50.0, 2.1, -3.5, Math.PI / 2, 1.8, 1.4],
    [50.0, 2.0, 2.5, -Math.PI / 2, 1.9, 1.4],
    [-60.0, 1.8, 41.0, Math.PI / 2, 1.8, 1.4],
    // Floor 2: Bio Lab, Library, Study Wing, Corridors, Stairwells
    [-26.5, 6.9, 20.5, Math.PI, 2.3, 1.5],
    [-50.0, 7.0, 30.2, Math.PI / 2, 2.4, 1.6],
    [25.5, 6.8, -20.5, Math.PI, 2.0, 1.4],
    [26.5, 6.85, 20.5, Math.PI, 2.1, 1.4],
    [32.8, 6.8, 30.2, Math.PI / 2, 1.8, 1.35],
    [-50.0, 7.1, 2.0, Math.PI / 2, 1.8, 1.3],
    [15.0, 6.85, 42.5, -Math.PI / 2, 1.9, 1.4],
    // Floor 3: Chem/Physics Labs, Lecture Wing, Darkroom, Archive, North/South Corridors
    [-24.5, 11.9, 20.5, Math.PI, 2.4, 1.6],
    [25.5, 11.85, -20.5, 0, 2.2, 1.5],
    [-50.0, 12.1, -30.0, Math.PI / 2, 2.4, 1.6],
    [50.0, 11.9, -41.0, -Math.PI / 2, 2.1, 1.5],
    [-56.0, 11.85, 3.0, Math.PI / 2, 1.8, 1.3],
    [35.5, 11.85, 47.0, Math.PI / 2, 1.9, 1.4],
    [-35.0, 11.85, 12.0, Math.PI / 2, 1.8, 1.35],
  ];
  const validBrickSpots: Array<[number, number, number]> = [];
  for (const [bx, by, bz, ry, bw, bh] of brickLocations) {
    // Box depth 0.032 -> half = 0.016; offset 0.008 embeds back 8mm into wall & stands 24mm proud
    const snapped = snapToSolidWall(bx, by, bz, ry, bw, bh, 0.008);
    if (!snapped) continue;
    addBrickBreakout(snapped.x, snapped.y, snapped.z, snapped.rotY, bw, bh);
    validBrickSpots.push([snapped.x, snapped.y, snapped.z]);
  }

  // Deep 3D Structural Wall Cracks & Monster Claw Gouge Sets
  const add3DClawGouges = (x: number, y: number, z: number, rotY: number, scale = 1.0) => {
    for (let c = 0; c < 4; c++) {
      const len = (1.05 + rng() * 0.45) * scale;
      const g = new THREE.BoxGeometry(0.042 * scale, len, 0.026);
      g.rotateZ(-0.28 + (c - 1.5) * 0.05);
      g.translate((c - 1.5) * 0.14 * scale, (c % 2) * 0.06, 0.006);
      g.rotateY(rotY);
      g.translate(x, y, z);
      crackGougeGeos.push(g);
    }
  };

  const add3DFissureCrack = (x: number, y: number, z: number, rotY: number, height: number) => {
    const segs = 4;
    const segH = height / segs;
    let curX = 0;
    for (let s = 0; s < segs; s++) {
      const nextX = curX + (rng() - 0.5) * 0.34;
      const segAngle = Math.atan2(nextX - curX, segH);
      const segLen = Math.hypot(nextX - curX, segH) * 1.06;
      const g = new THREE.BoxGeometry(0.055, segLen, 0.024);
      g.rotateZ(-segAngle);
      g.translate((curX + nextX) * 0.5, -height * 0.5 + (s + 0.5) * segH, 0.005);
      g.rotateY(rotY);
      g.translate(x, y, z);
      crackGougeGeos.push(g);
      curX = nextX;
    }
  };

  // Claw scratch gouges near dangerous wings, restrooms, corridors, labs & gym
  for (const [cx, cy, cz, ry, sc] of [
    [-11.0, 1.85, 20.5, Math.PI, 1.15], // 1F South Corridor
    [-32.0, 1.9, -20.5, 0, 1.25], // Gym interior / North Corridor wall
    [-50.0, 1.8, 39.5, Math.PI / 2, 1.1], // Locker Hall
    [-35.0, 1.8, 12.2, Math.PI / 2, 1.05], // 1F Mid-West Hall
    [21.0, 1.8, 2.0, -Math.PI / 2, 1.1], // 1F Atrium East Hall
    [-31.0, 6.8, 20.5, 0, 1.2], // 2F Bio Containment Lab
    [22.5, 6.85, -20.5, Math.PI, 1.0], // 2F Library
    [35.0, 6.8, -12.5, Math.PI / 2, 1.05], // 2F East Side Hall
    [32.0, 11.8, -20.5, Math.PI, 1.2], // 3F Principal's Archive
    [-56.0, 11.8, -4.0, Math.PI / 2, 1.1], // 3F Darkroom hall
    [38.2, 11.8, 30.0, -Math.PI / 2, 1.05], // 3F Classroom 309 hall
  ] as const) {
    const snapped = snapToSolidWall(cx, cy, cz, ry, 0.9 * sc, 1.45 * sc, 0.004);
    if (snapped) add3DClawGouges(snapped.x, snapped.y, snapped.z, snapped.rotY, sc);
  }

  // Deep structural cracks across floors 1–3 (including new corridors & rooms)
  for (const [fx, fy, fz, ry, fh] of [
    [-15.0, 2.1, 24.5, Math.PI / 2, 3.2],
    [15.0, 2.0, 40.5, -Math.PI / 2, 3.0],
    [-4.5, 2.2, -20.5, 0, 2.8],
    [12.5, 2.1, 20.5, Math.PI, 3.1],
    [-21.0, 2.1, 12.2, Math.PI / 2, 2.8],
    [35.0, 2.1, -12.5, Math.PI / 2, 2.8],
    [-15.0, 7.1, 26.0, Math.PI / 2, 3.0],
    [15.0, 7.0, 31.0, -Math.PI / 2, 2.9],
    [-40.0, 7.1, 20.5, Math.PI, 3.1],
    [38.2, 7.1, 23.0, Math.PI / 2, 2.9],
    [-39.0, 12.1, -20.5, 0, 3.2],
    [12.5, 12.0, 20.5, Math.PI, 3.0],
    [50.0, 12.1, 30.0, -Math.PI / 2, 2.9],
    [-21.0, 12.0, 12.2, -Math.PI / 2, 2.8],
  ] as const) {
    const snapped = snapToSolidWall(fx, fy, fz, ry, 0.55, fh, 0.004);
    if (snapped) add3DFissureCrack(snapped.x, snapped.y, snapped.z, snapped.rotY, fh);
  }

  flushMerged(brickBreakGeos, mats.exposedBrick, false);
  flushMerged(plasterLipGeos, mats.debrisPlaster, false);
  flushMerged(crackGougeGeos, mats.clawDarkInterior, false);

  // ---------------------------------------------------------------------------
  // 3. MYSTERIOUS WALL DRAWINGS, CREEPY FACES & SCRATCHED MESSAGES (100% Wall-Snapped, 1 Draw Call)
  // ---------------------------------------------------------------------------
  const wallDrawings: Array<{
    x: number;
    y: number;
    z: number;
    rotY: number;
    w: number;
    h: number;
    col: number;
    row: number;
    tilt?: number;
  }> = [
    // Reception & Annex Corridors (1F) — flush on solid Reception/Annex walls (clear of doorways)
    { x: -15.0, y: 1.76, z: 39.2, rotY: Math.PI / 2, w: 1.65, h: 1.55, col: 0, row: 1, tilt: -0.02 }, // HIDE IN LOCKERS! (1F Reception West)
    { x: 0.0, y: 1.78, z: 23.5, rotY: -Math.PI / 2, w: 1.65, h: 1.55, col: 3, row: 1, tilt: 0.02 }, // 3 KEYS TO ESCAPE (Reception/Admin wall)
    { x: 15.0, y: 1.76, z: 41.5, rotY: Math.PI / 2, w: 1.7, h: 1.6, col: 1, row: 0, tilt: -0.02 }, // IT HEARS YOUR STEPS! (East Annex Hall)
    { x: -15.0, y: 1.76, z: 28.0, rotY: -Math.PI / 2, w: 1.65, h: 1.55, col: 2, row: 0, tilt: 0.03 }, // DONT LOOK (West Annex Hall)

    // South & North Core Corridors (1F) — locker-adjacent HIDE IN LOCKERS! flush on solid walls
    { x: -3.8, y: 1.74, z: 20.5, rotY: Math.PI, w: 1.65, h: 1.55, col: 0, row: 1, tilt: 0.02 }, // HIDE IN LOCKERS! (1F South Corridor)
    { x: -12.0, y: 1.78, z: 20.5, rotY: Math.PI, w: 1.75, h: 1.6, col: 1, row: 0, tilt: -0.02 },
    { x: 12.2, y: 1.72, z: 20.5, rotY: Math.PI, w: 1.7, h: 1.6, col: 2, row: 0, tilt: 0.04 },
    { x: 29.0, y: 1.78, z: 20.5, rotY: Math.PI, w: 1.8, h: 1.65, col: 1, row: 1, tilt: -0.03 },
    { x: -31.8, y: 1.76, z: 20.5, rotY: Math.PI, w: 1.65, h: 1.55, col: 0, row: 1, tilt: -0.02 }, // HIDE IN LOCKERS! beside locker_f1_s1
    { x: -41.0, y: 1.76, z: 9.0, rotY: Math.PI / 2, w: 1.6, h: 1.5, col: 0, row: 1, tilt: 0.02 }, // HIDE IN LOCKERS! beside locker_f1_w1
    { x: -50.0, y: 1.85, z: 31.2, rotY: Math.PI / 2, w: 1.8, h: 1.65, col: 1, row: 1, tilt: 0.02 },
    { x: -24.5, y: 1.75, z: 20.5, rotY: 0, w: 1.7, h: 1.6, col: 2, row: 1 },
    { x: -50.0, y: 1.9, z: -39.5, rotY: Math.PI / 2, w: 1.95, h: 1.8, col: 1, row: 1, tilt: -0.03 },
    { x: -21.0, y: 1.85, z: -28.0, rotY: -Math.PI / 2, w: 1.8, h: 1.7, col: 3, row: 0 },
    { x: 21.0, y: 1.82, z: -28.0, rotY: Math.PI / 2, w: 1.75, h: 1.65, col: 0, row: 0 },
    { x: -50.0, y: 1.85, z: 6.5, rotY: Math.PI / 2, w: 1.7, h: 1.65, col: 2, row: 0, tilt: 0.04 },
    { x: 50.0, y: 1.85, z: 6.5, rotY: -Math.PI / 2, w: 1.7, h: 1.65, col: 1, row: 0, tilt: -0.04 },
    { x: 9.2, y: 1.72, z: -8.32, rotY: 0, w: 0.72, h: 0.85, col: 2, row: 1 }, // Flush on SE face of NE Atrium pillar!

    // New Mid-West & Mid-East Corridors / Restrooms / Offices (1F)
    { x: -25.0, y: 1.76, z: -5.5, rotY: Math.PI, w: 1.65, h: 1.5, col: 1, row: 0, tilt: -0.02 },
    { x: 25.0, y: 1.76, z: -5.5, rotY: Math.PI, w: 1.65, h: 1.5, col: 0, row: 0, tilt: 0.02 },
    { x: -28.0, y: 1.76, z: 9.8, rotY: Math.PI, w: 1.65, h: 1.5, col: 2, row: 1 },

    // Floor 2: Study Wing, Bio Lab, Annexes & Corridors
    { x: -12.0, y: 6.78, z: 20.5, rotY: Math.PI, w: 1.8, h: 1.65, col: 2, row: 0, tilt: -0.03 },
    { x: -3.6, y: 6.76, z: 20.5, rotY: Math.PI, w: 1.65, h: 1.55, col: 0, row: 1, tilt: 0.02 }, // HIDE IN LOCKERS! (2F Corridor)
    { x: -28.5, y: 6.82, z: 20.5, rotY: Math.PI, w: 1.8, h: 1.65, col: 1, row: 0 },
    { x: -50.0, y: 6.78, z: 31.0, rotY: Math.PI / 2, w: 1.7, h: 1.6, col: 0, row: 1, tilt: -0.02 }, // HIDE IN LOCKERS! beside locker_f2_bio
    { x: -30.5, y: 6.8, z: 20.5, rotY: 0, w: 1.8, h: 1.65, col: 1, row: 1 },
    { x: 27.0, y: 6.82, z: -20.5, rotY: Math.PI, w: 1.85, h: 1.7, col: 3, row: 0 },
    { x: -50.0, y: 6.85, z: -4.5, rotY: Math.PI / 2, w: 1.7, h: 1.65, col: 3, row: 1 },
    { x: 50.0, y: 6.85, z: -4.5, rotY: -Math.PI / 2, w: 1.7, h: 1.65, col: 1, row: 0 },
    { x: 32.8, y: 6.76, z: 23.8, rotY: Math.PI / 2, w: 1.65, h: 1.5, col: 0, row: 0 },
    { x: 15.0, y: 6.78, z: 28.0, rotY: Math.PI / 2, w: 1.65, h: 1.5, col: 3, row: 0 },

    // Floor 3: Lecture Wing, Labs, Archive & Corridors
    { x: -28.5, y: 11.82, z: 20.5, rotY: Math.PI, w: 1.8, h: 1.65, col: 2, row: 1, tilt: 0.03 },
    { x: 13.0, y: 11.76, z: 20.5, rotY: Math.PI, w: 1.65, h: 1.55, col: 0, row: 1, tilt: -0.02 }, // HIDE IN LOCKERS! beside locker_f3_s1
    { x: -27.5, y: 11.85, z: -20.5, rotY: 0, w: 1.85, h: 1.7, col: 2, row: 0 },
    { x: 28.0, y: 11.82, z: -20.5, rotY: 0, w: 1.9, h: 1.7, col: 3, row: 0, tilt: -0.03 },
    { x: 50.0, y: 11.85, z: -39.5, rotY: -Math.PI / 2, w: 1.85, h: 1.75, col: 3, row: 1 },
    { x: -56.0, y: 11.8, z: -3.2, rotY: Math.PI / 2, w: 1.75, h: 1.65, col: 1, row: 1 },
    { x: -50.0, y: 11.85, z: 6.0, rotY: Math.PI / 2, w: 1.7, h: 1.65, col: 0, row: 0 },
    { x: 35.5, y: 11.76, z: 47.0, rotY: -Math.PI / 2, w: 1.65, h: 1.5, col: 1, row: 0 },
  ];

  const drawingGeos: THREE.BufferGeometry[] = [];
  const drawingGeos2: THREE.BufferGeometry[] = [];
  const placedGraffitiCoords: Array<{ x: number; y: number; z: number }> = [];

  for (const wd of wallDrawings) {
    const snapped = snapToSolidWall(wd.x, wd.y, wd.z, wd.rotY, wd.w, wd.h, 0.006);
    if (!snapped) continue;
    drawingGeos.push(
      createAtlasQuad(snapped.x, snapped.y, snapped.z, snapped.rotY, wd.w, wd.h, wd.col, wd.row, wd.tilt ?? 0)
    );
    placedGraffitiCoords.push({ x: snapped.x, y: snapped.y, z: snapped.z });
  }

  // Programmatically populate abundant disturbing messages, symbols & handprints across hallways and classrooms
  let extraWallMessages = 0;
  for (let wi = 0; wi < walls.length && extraWallMessages < 165; wi++) {
    const w = walls[wi];
    const isHorizX = Math.abs(w.x2 - w.x1) >= Math.abs(w.z2 - w.z1);
    const segLen = isHorizX ? Math.abs(w.x2 - w.x1) : Math.abs(w.z2 - w.z1);
    if (segLen < 3.6) continue;

    const minAlong = isHorizX ? Math.min(w.x1, w.x2) : Math.min(w.z1, w.z2);
    const maxAlong = isHorizX ? Math.max(w.x1, w.x2) : Math.max(w.z1, w.z2);
    const baseY = (w.floor - 1) * FLOOR_HEIGHT;
    const step = segLen > 12 ? 5.6 : 4.2;

    for (let a = minAlong + 2.0; a <= maxAlong - 2.0 && extraWallMessages < 165; a += step) {
      if (rng() > 0.56) continue;
      // Place on one or both faces of interior walls
      for (const sideSign of [-1, 1] as const) {
        if (sideSign === 1 && rng() > 0.45) continue;
        const wx = isHorizX ? a + (rng() - 0.5) * 0.8 : w.x1;
        const wz = isHorizX ? w.z1 : a + (rng() - 0.5) * 0.8;
        // Keep away from exterior outside faces (building footprint X[-70..70], Z[-50..50])
        if (Math.abs(wx) > 69.6 && ((wx > 0 && sideSign > 0) || (wx < 0 && sideSign < 0))) continue;
        if (Math.abs(wz) > 49.6 && ((wz > 0 && sideSign > 0) || (wz < 0 && sideSign < 0))) continue;
        // Keep clear of elevator shaft interior
        if (wx > -27.2 && wx < -22.8 && wz > 10.2 && wz < 14.8) continue;

        const rotY = isHorizX ? (sideSign > 0 ? 0 : Math.PI) : sideSign > 0 ? Math.PI / 2 : -Math.PI / 2;
        const quadW = 1.38 + rng() * 0.52;
        const quadH = 1.28 + rng() * 0.46;
        const wy = baseY + 1.48 + rng() * 0.58;

        const snapped = snapToSolidWall(wx, wy, wz, rotY, quadW, quadH, 0.007);
        if (!snapped) continue;

        let tooClose = false;
        for (let k = 0; k < placedGraffitiCoords.length; k++) {
          const prev = placedGraffitiCoords[k];
          if (Math.abs(prev.y - snapped.y) > 2.5) continue;
          const dx = prev.x - snapped.x;
          const dz = prev.z - snapped.z;
          if (dx * dx + dz * dz < 4.2 * 4.2) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        const useAtlas2 = rng() < 0.65;
        const col = Math.floor(rng() * 4);
        const row = Math.floor(rng() * 2);
        const tilt = (rng() - 0.5) * 0.08;
        const quad = createAtlasQuad(
          snapped.x,
          snapped.y,
          snapped.z,
          snapped.rotY,
          quadW,
          quadH,
          col,
          row,
          tilt
        );
        if (useAtlas2) {
          drawingGeos2.push(quad);
        } else {
          drawingGeos.push(quad);
        }
        placedGraffitiCoords.push({ x: snapped.x, y: snapped.y, z: snapped.z });
        extraWallMessages++;
      }
    }
  }

  flushMerged(drawingGeos, mats.wallDrawing, false);
  flushMerged(drawingGeos2, mats.wallDrawing2, false);

  // ---------------------------------------------------------------------------
  // 4. BROKEN CEILINGS, SWAYING CABLES, RUSTED PIPES, VENT GRILLES & SPARK EMITTER
  // ---------------------------------------------------------------------------
  const tileGeos: THREE.BufferGeometry[] = [];
  const staticCableGeos: THREE.BufferGeometry[] = [];
  const deadHousingGeos: THREE.BufferGeometry[] = [];
  const ceilingTrimGeos: THREE.BufferGeometry[] = [];
  const rustPipeGeos: THREE.BufferGeometry[] = [];
  const ventPositions: THREE.Vector3[] = [];
  const puddleSpots: Array<{ x: number; y: number; z: number; sx: number; sz: number }> = [];

  const brokenCeilingZones: Array<[number, number, number]> = [
    [-25.0, 0, 17.5],
    [-10.0, 0, 17.5],
    [12.0, 0, 17.5],
    [-35.5, 0, 32.0],
    [-53.0, 0, 4.0],
    [-38.0, 0, 0.0], // Mid-West Hall
    [38.0, 0, 0.0], // Mid-East Hall
    [-18.0, 0, 32.0], // 1F West Annex
    [35.5, 0, -17.5],
    [-25.0, 5, 17.5],
    [-12.0, 5, 17.5],
    [-35.5, 5, 32.0],
    [18.0, 5, 0.0],
    [35.5, 5, 35.25], // 2F Study Wing Cross
    [-38.0, 5, 4.0], // 2F West Side Hall
    [-25.0, 10, 17.5],
    [-35.5, 10, -17.5],
    [35.5, 10, -17.5],
    [35.5, 10, 35.25], // 3F Lecture Wing Cross
    [-53.0, 10, -4.0],
  ];

  const vibratingFixtures: Array<{ mesh: THREE.Mesh; baseRotZ: number; baseRotX: number; phase: number }> = [];
  const swayingCables: Array<{ mesh: THREE.Mesh; baseRotZ: number; baseRotX: number; phase: number }> = [];

  for (let bIdx = 0; bIdx < brokenCeilingZones.length; bIdx++) {
    const [cx, baseY, cz] = brokenCeilingZones[bIdx];
    const ceilY = baseY + 4.56;
    ceilingTrimGeos.push(
      new THREE.BoxGeometry(3.2, 0.04, 0.06).translate(cx, ceilY, cz - 0.8),
      new THREE.BoxGeometry(3.2, 0.04, 0.06).translate(cx, ceilY, cz + 0.8),
      new THREE.BoxGeometry(0.06, 0.04, 1.65).translate(cx - 0.8, ceilY, cz),
      new THREE.BoxGeometry(0.06, 0.04, 1.65).translate(cx + 0.8, ceilY, cz)
    );

    const tile1 = new THREE.BoxGeometry(1.48, 0.035, 1.48);
    tile1.translate(cx - 0.82, ceilY - 0.01, cz);
    tileGeos.push(tile1);

    const tileSag = new THREE.BoxGeometry(1.42, 0.035, 1.42);
    tileSag.rotateX(0.32 + (rng() - 0.5) * 0.25);
    tileSag.rotateZ(-0.24 + (rng() - 0.5) * 0.2);
    tileSag.translate(cx + 0.78, ceilY - 0.24, cz + 0.06);
    tileGeos.push(tileSag);

    const loopDrop = 0.42 + rng() * 0.34;
    const cCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cx + 0.3, ceilY, cz - 0.35),
      new THREE.Vector3(cx + 0.65, ceilY - loopDrop, cz),
      new THREE.Vector3(cx + 1.05, ceilY - loopDrop * 0.72, cz + 0.32),
      new THREE.Vector3(cx + 1.25, ceilY, cz + 0.42),
    ]);
    staticCableGeos.push(new THREE.TubeGeometry(cCurve, 10, 0.018, 5, false));

    // Gently swaying loose hanging wire anchored at ceiling
    if (swayingCables.length < 10) {
      const swayLen = 0.68 + rng() * 0.28;
      const localCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.06, -swayLen * 0.52, -0.04),
        new THREE.Vector3(-0.04, -swayLen, 0.06),
      ]);
      const swayGeo = track(new THREE.TubeGeometry(localCurve, 7, 0.015, 4, false));
      const swayMesh = new THREE.Mesh(swayGeo, mats.exposedCable);
      swayMesh.position.set(cx + 0.75, ceilY, cz - 0.15);
      root.add(swayMesh);
      swayingCables.push({
        mesh: swayMesh,
        baseRotZ: 0,
        baseRotX: 0,
        phase: bIdx * 1.9,
      });
    } else {
      const frayCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cx + 0.75, ceilY, cz - 0.15),
        new THREE.Vector3(cx + 0.82, ceilY - 0.38, cz - 0.08),
        new THREE.Vector3(cx + 0.78, ceilY - 0.72, cz + 0.04),
      ]);
      staticCableGeos.push(new THREE.TubeGeometry(frayCurve, 7, 0.014, 4, false));
    }

    if (rng() > 0.35) {
      const rotZ = 0.18 + rng() * 0.14;
      const rotY = (rng() - 0.5) * 0.18;
      if (vibratingFixtures.length < 6) {
        const hangGeo = track(new THREE.BoxGeometry(2.05, 0.07, 0.42));
        const hangMesh = new THREE.Mesh(hangGeo, mats.deadFixture);
        hangMesh.position.set(cx - 0.1, ceilY - 0.22, cz + 1.45);
        hangMesh.rotation.set(0, rotY, rotZ);
        hangMesh.receiveShadow = true;
        root.add(hangMesh);
        vibratingFixtures.push({
          mesh: hangMesh,
          baseRotZ: rotZ,
          baseRotX: 0,
          phase: bIdx * 1.37,
        });
      } else {
        const dead = new THREE.BoxGeometry(2.05, 0.07, 0.42);
        dead.rotateZ(rotZ);
        dead.rotateY(rotY);
        dead.translate(cx - 0.1, ceilY - 0.22, cz + 1.45);
        deadHousingGeos.push(dead);
      }
    }

    // Wet leaky ceiling puddles beneath selected damaged ceiling bays
    if (bIdx % 2 === 0) {
      puddleSpots.push({
        x: cx + (rng() - 0.5) * 0.9,
        y: baseY + 0.016,
        z: cz + (bIdx % 4 === 0 ? 1.15 : -1.15),
        sx: 1.5 + rng() * 0.9,
        sz: 1.3 + rng() * 0.8,
      });
    }
  }

  for (const [dx, dy, dz] of [
    [-53.0, 4.55, 17.5],
    [53.0, 4.55, -17.5],
    [-18.0, 9.55, 6.0],
    [18.0, 9.55, -6.0],
    [-18.0, 14.55, -6.0],
    [53.0, 14.55, 17.5],
  ] as const) {
    deadHousingGeos.push(new THREE.BoxGeometry(2.1, 0.08, 0.5).translate(dx, dy, dz));
  }

  // Exposed Rusted Ceiling Pipes & Corridor Ventilation Shaft Grilles
  for (const fl of [1, 2, 3]) {
    const baseY = (fl - 1) * FLOOR_HEIGHT;
    const pipeY = baseY + 4.35;
    // Overhead rusted utility pipe along South Corridor side wall
    const pipe = new THREE.CylinderGeometry(0.09, 0.09, 44, 8);
    pipe.rotateZ(Math.PI / 2);
    pipe.translate(0, pipeY, 19.85);
    rustPipeGeos.push(pipe);

    // Overhead pipe brackets
    for (let px = -18; px <= 18; px += 9) {
      rustPipeGeos.push(new THREE.BoxGeometry(0.14, 0.34, 0.22).translate(px, pipeY + 0.12, 19.95));
    }

    // 3D Wall Ventilation Grilles high along corridors (y = baseY + 3.85)
    for (const [vx, vz, rotY] of [
      [-12.0, 20.28, Math.PI],
      [26.0, 20.28, Math.PI],
      [-28.0, -20.28, 0],
      [14.0, -20.28, 0],
    ] as const) {
      const frame = new THREE.BoxGeometry(1.15, 0.56, 0.09);
      frame.rotateY(rotY);
      frame.translate(vx, baseY + 3.85, vz);
      rustPipeGeos.push(frame);
      for (let slat = -1; slat <= 1; slat++) {
        const sBox = new THREE.BoxGeometry(0.98, 0.04, 0.11);
        sBox.rotateX(0.28);
        sBox.rotateY(rotY);
        sBox.translate(vx, baseY + 3.85 + slat * 0.13, vz);
        rustPipeGeos.push(sBox);
      }
      ventPositions.push(new THREE.Vector3(vx, baseY + 3.85, vz));
    }
  }

  flushMerged(tileGeos, mats.ceilingTile, false);
  flushMerged(ceilingTrimGeos, mats.darkSteel, false);
  flushMerged(staticCableGeos, mats.exposedCable, false);
  flushMerged(deadHousingGeos, mats.deadFixture, false);
  flushMerged(rustPipeGeos, mats.rustMetal, false);

  // Dark Reflective Water Puddles on Floors (InstancedMesh)
  if (puddleSpots.length > 0) {
    const pudGeo = track(new THREE.CircleGeometry(1, 16));
    pudGeo.rotateX(-Math.PI / 2);
    const pudInst = new THREE.InstancedMesh(pudGeo, mats.waterPuddle, puddleSpots.length);
    puddleSpots.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, idx * 0.85, 0);
      dummy.scale.set(p.sx, 1, p.sz);
      dummy.updateMatrix();
      pudInst.setMatrixAt(idx, dummy.matrix);
    });
    pudInst.instanceMatrix.needsUpdate = true;
    pudInst.computeBoundingSphere();
    root.add(pudInst);
  }

  // Animated Falling Water Droplets above Puddles (single Points draw call, zero alloc)
  const dripPositions: THREE.Vector3[] = [];
  const dripCount = puddleSpots.length;
  const dripArr = new Float32Array(Math.max(1, dripCount) * 3);
  const dripPhases = new Float32Array(Math.max(1, dripCount));
  for (let i = 0; i < dripCount; i++) {
    const ps = puddleSpots[i];
    dripPositions.push(new THREE.Vector3(ps.x, ps.y + 0.15, ps.z));
    dripArr[i * 3] = ps.x;
    dripArr[i * 3 + 1] = ps.y + 3.5;
    dripArr[i * 3 + 2] = ps.z;
    dripPhases[i] = (i * 0.37) % 1;
  }
  const dripGeo = track(new THREE.BufferGeometry());
  const dripAttr = new THREE.BufferAttribute(dripArr, 3);
  dripGeo.setAttribute('position', dripAttr);
  if (dripCount > 0) {
    const dripPoints = new THREE.Points(dripGeo, mats.dustParticle);
    root.add(dripPoints);
  }

  // Real-Time Electrical Spark Burst System (28 reusable particle vertices, zero allocs)
  const SPARK_COUNT = 28;
  const sparkPosArr = new Float32Array(SPARK_COUNT * 3);
  const sparkVelArr = new Float32Array(SPARK_COUNT * 3);
  const sparkLife = new Float32Array(SPARK_COUNT);
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparkPosArr[i * 3 + 1] = -999;
    sparkLife[i] = 0;
  }
  const sparkGeo = track(new THREE.BufferGeometry());
  const sparkAttr = new THREE.BufferAttribute(sparkPosArr, 3);
  sparkGeo.setAttribute('position', sparkAttr);
  const sparkPoints = new THREE.Points(sparkGeo, mats.sparkParticle);
  sparkPoints.frustumCulled = false;
  root.add(sparkPoints);

  const triggerSparkAt = (worldPos: THREE.Vector3) => {
    for (let i = 0; i < SPARK_COUNT; i++) {
      sparkPosArr[i * 3] = worldPos.x + (Math.random() - 0.5) * 0.28;
      sparkPosArr[i * 3 + 1] = worldPos.y - 0.1 + (Math.random() - 0.5) * 0.15;
      sparkPosArr[i * 3 + 2] = worldPos.z + (Math.random() - 0.5) * 0.28;
      sparkVelArr[i * 3] = (Math.random() - 0.5) * 3.4;
      sparkVelArr[i * 3 + 1] = -0.4 + Math.random() * 1.4;
      sparkVelArr[i * 3 + 2] = (Math.random() - 0.5) * 3.4;
      sparkLife[i] = 0.28 + Math.random() * 0.35;
    }
    sparkAttr.needsUpdate = true;
  };

  // ---------------------------------------------------------------------------
  // 5. SWAYING TATTERED WINDOW CURTAINS & BROKEN WINDOW SHARDS REFERENCE LOCATIONS
  // ---------------------------------------------------------------------------
  const swayingCurtains: Array<{ mesh: THREE.Mesh; baseRotX: number; baseRotZ: number; phase: number }> = [];
  const brokenWindowPositions: THREE.Vector3[] = [];
  const curtainGeo = track(new THREE.PlaneGeometry(1.45, 2.55, 1, 4));
  // Anchor top of curtain at y=0 so rotation swings from ceiling/curtain rod naturally
  curtainGeo.translate(0, -1.275, 0);

  const curtainSpecs: Array<[number, number, number, number]> = [
    // Reception 2F & 3F South windows
    [-5.8, 8.65, 49.45, Math.PI],
    [6.2, 8.65, 49.45, Math.PI],
    [-6.0, 13.65, 49.45, Math.PI],
    [6.0, 13.65, 49.45, Math.PI],
    // Courtyard & Gym North windows
    [-38.5, 3.65, -49.45, 0],
    [-31.5, 3.65, -49.45, 0],
    [32.0, 8.65, -49.45, 0],
    // Bio Lab 2F & Chem 3F perimeter windows
    [-41.0, 8.65, 49.45, Math.PI],
    [-32.5, 13.65, -49.45, 0],
    [69.45, 8.65, -34.0, -Math.PI / 2],
    [-69.45, 3.65, -34.0, Math.PI / 2],
  ];

  for (let i = 0; i < curtainSpecs.length; i++) {
    const [cx, cy, cz, ry] = curtainSpecs[i];
    const m = new THREE.Mesh(curtainGeo, mats.tatteredCurtain);
    m.position.set(cx, cy, cz);
    m.rotation.set(0, ry, 0);
    root.add(m);
    swayingCurtains.push({
      mesh: m,
      baseRotX: 0,
      baseRotZ: 0,
      phase: i * 1.27,
    });
    brokenWindowPositions.push(new THREE.Vector3(cx, cy - 1.1, cz));
  }

  // ---------------------------------------------------------------------------
  // 6. CORNER DEBRIS, RUINED CLASSROOM FURNITURE, FALLEN CABINETS & DYNAMIC TIPPABLE CHAIRS
  // ---------------------------------------------------------------------------
  const paperSpots: Array<[number, number, number]> = [
    [-13.5, 0, 45.0], [-11.8, 0, 38.0], [12.5, 0, 34.0], [4.5, 0, 22.0],
    [-18.0, 0, 29.0], [18.0, 0, 28.0], [-38.0, 0, 4.0], [38.0, 0, 2.0],
    [-28.0, 0, -1.5], [28.0, 0, -0.5], [-60.0, 0, 35.2], [60.0, 0, 35.2],
    [-22.5, 0, 15.8], [-38.0, 0, 15.6], [-48.2, 0, 25.0], [-48.5, 0, 42.0],
    [24.0, 0, 19.2], [44.0, 0, -23.0], [-47.5, 0, -23.0], [-23.0, 0, -45.0],
    [-13.5, 5, 19.2], [-48.2, 5, 24.0], [-47.5, 5, 45.0], [24.0, 5, -24.0],
    [35.5, 5, 35.25], [-38.0, 5, -1.5], [38.0, 5, 2.0], [60.0, 5, -35.2],
    [47.5, 5, -44.0], [13.5, 5, 23.0],
    [-47.5, 10, -24.0], [-48.0, 10, 44.0], [24.0, 10, -23.5], [47.5, 10, -42.0],
    [35.5, 10, 35.25], [-38.0, 10, 0.0], [38.0, 10, -1.0],
    [-12.5, 10, 19.2], [13.0, 10, 45.0],
  ];
  const paperGeo = track(new THREE.PlaneGeometry(0.28, 0.36));
  paperGeo.rotateX(-Math.PI / 2);
  const paperCount = paperSpots.length * 4;
  const paperInst = new THREE.InstancedMesh(paperGeo, mats.debrisPaper, paperCount);
  let pIdx = 0;
  for (const [px, py, pz] of paperSpots) {
    for (let k = 0; k < 4; k++) {
      dummy.position.set(px + (rng() - 0.5) * 1.6, py + 0.015 + k * 0.002, pz + (rng() - 0.5) * 1.6);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(0.8 + rng() * 0.45, 1, 0.8 + rng() * 0.45);
      dummy.updateMatrix();
      paperInst.setMatrixAt(pIdx++, dummy.matrix);
    }
  }
  paperInst.instanceMatrix.needsUpdate = true;
  paperInst.computeBoundingSphere();
  paperInst.receiveShadow = true;
  root.add(paperInst);

  // Fallen plaster/brick rubble chunks near wall breakouts & under broken ceilings (flush along edges, low height)
  const chunkGeo = track(new THREE.DodecahedronGeometry(0.11, 0));
  const totalChunks = brokenCeilingZones.length * 4 + validBrickSpots.length * 2;
  const chunkInst = new THREE.InstancedMesh(chunkGeo, mats.debrisPlaster, totalChunks);
  let cIdx = 0;
  for (const [bx, by, bz] of brokenCeilingZones) {
    for (let k = 0; k < 4; k++) {
      const side = k % 2 === 0 ? -1 : 1;
      dummy.position.set(bx + (rng() - 0.5) * 1.8, by + 0.04, bz + side * (1.25 + rng() * 0.85));
      dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      dummy.scale.set(0.6 + rng() * 1.1, 0.35 + rng() * 0.45, 0.6 + rng() * 1.0);
      dummy.updateMatrix();
      chunkInst.setMatrixAt(cIdx++, dummy.matrix);
    }
  }
  for (const [bx, by, bz] of validBrickSpots) {
    const floorBase = by >= 9.5 ? 10 : by >= 4.5 ? 5 : 0;
    for (let k = 0; k < 2; k++) {
      dummy.position.set(
        bx + (rng() - 0.5) * 0.7,
        floorBase + 0.04,
        bz + (rng() - 0.5) * 0.7
      );
      dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      dummy.scale.set(0.75 + rng() * 0.7, 0.4 + rng() * 0.35, 0.75 + rng() * 0.7);
      dummy.updateMatrix();
      chunkInst.setMatrixAt(cIdx++, dummy.matrix);
    }
  }
  chunkInst.instanceMatrix.needsUpdate = true;
  chunkInst.computeBoundingSphere();
  chunkInst.receiveShadow = true;
  root.add(chunkInst);

  // Overturned & Broken Classroom Chairs (Visual details tucked safely in dead corners)
  const chairSeat = new THREE.BoxGeometry(0.46, 0.05, 0.44);
  chairSeat.translate(0, 0.44, 0);
  const chairBack = new THREE.BoxGeometry(0.46, 0.44, 0.05);
  chairBack.translate(0, 0.68, -0.2);
  const chairLegA = new THREE.BoxGeometry(0.05, 0.44, 0.05);
  chairLegA.translate(-0.19, 0.22, -0.18);
  const chairLegB = new THREE.BoxGeometry(0.05, 0.44, 0.05);
  chairLegB.translate(0.19, 0.22, -0.18);
  const chairLegC = new THREE.BoxGeometry(0.05, 0.44, 0.05);
  chairLegC.translate(-0.19, 0.22, 0.18);
  const chairLegD = new THREE.BoxGeometry(0.05, 0.44, 0.05);
  chairLegD.translate(0.19, 0.22, 0.18);
  const chairGeo = track(
    mergeGeometries([chairSeat, chairBack, chairLegA, chairLegB, chairLegC, chairLegD], false)!
  );
  [chairSeat, chairBack, chairLegA, chairLegB, chairLegC, chairLegD].forEach((g) => g.dispose());

  const knockedChairs: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number }> = [
    { x: -13.2, y: 0, z: 47.6, rx: 1.48, ry: 0.4, rz: 0.2 },
    { x: -67.8, y: 0, z: 12.6, rx: 0.0, ry: 0.85, rz: 1.52 },
    { x: -23.0, y: 0, z: 47.8, rx: 1.5, ry: -0.7, rz: 0.1 },
    { x: -22.8, y: 0, z: -3.5, rx: 1.48, ry: 0.5, rz: -0.15 }, // Classroom 103
    { x: 23.0, y: 0, z: 2.2, rx: 0.0, ry: -0.4, rz: 1.5 }, // Dean's Office
    { x: -23.0, y: 5, z: 47.5, rx: 1.46, ry: 0.9, rz: -0.2 },
    { x: 48.0, y: 5, z: 47.5, rx: 0.0, ry: -0.5, rz: -1.48 },
    { x: 22.8, y: 5, z: 31.0, rx: 1.48, ry: -0.6, rz: 0.18 }, // Classroom 205
    { x: -48.0, y: 10, z: 47.5, rx: 1.48, ry: 1.2, rz: 0.15 },
    { x: 23.0, y: 10, z: -47.8, rx: 0.0, ry: 0.4, rz: 1.5 },
    { x: 48.2, y: 0, z: -47.8, rx: 1.5, ry: 0.6, rz: -0.1 }, // Cafeteria corner
    { x: 67.8, y: 5, z: 12.5, rx: 0.0, ry: -1.1, rz: 1.52 }, // Classroom 204 corner
    { x: -67.8, y: 10, z: 12.5, rx: 1.46, ry: 0.7, rz: 0.2 }, // Classroom 305 corner
    { x: 48.0, y: 10, z: 31.0, rx: 0.0, ry: 0.5, rz: 1.52 }, // Classroom 309 corner
  ];
  const chairInst = new THREE.InstancedMesh(chairGeo, mats.oakWood, knockedChairs.length);
  knockedChairs.forEach((ch, idx) => {
    dummy.position.set(ch.x, ch.y + 0.22, ch.z);
    dummy.rotation.set(ch.rx, ch.ry, ch.rz);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    chairInst.setMatrixAt(idx, dummy.matrix);
  });
  chairInst.instanceMatrix.needsUpdate = true;
  chairInst.computeBoundingSphere();
  chairInst.receiveShadow = true;
  root.add(chairInst);

  // Toppled/Fallen Rusted Filing Cabinets & Broken Bookshelves in Dead Room Corners (strictly clear of aisles & keycards)
  const cabGeo = track(new THREE.BoxGeometry(0.85, 1.45, 0.58));
  const fallenCabinets: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number }> = [
    { x: -13.6, y: 0, z: 46.2, rx: 0.0, ry: 0.35, rz: 1.54 }, // Reception NW corner
    { x: -68.2, y: 0, z: -48.2, rx: 1.52, ry: 0.65, rz: 0.0 }, // Athletic storage corner
    { x: 68.0, y: 0, z: 47.6, rx: 0.0, ry: -0.45, rz: -1.53 }, // Prop storage corner
    { x: -48.2, y: 5, z: 23.0, rx: 1.53, ry: -0.35, rz: 0.1 }, // Bio lab side corner
    { x: 47.8, y: 5, z: -47.8, rx: 0.0, ry: 0.52, rz: 1.54 }, // Main Library corner
    { x: 48.0, y: 10, z: -22.5, rx: 1.54, ry: 0.28, rz: -0.05 }, // Archive corner
    { x: -48.2, y: 10, z: -47.8, rx: 0.0, ry: -0.4, rz: 1.53 }, // Physics lab corner
  ];
  const cabInst = new THREE.InstancedMesh(cabGeo, mats.rustMetal, fallenCabinets.length);
  fallenCabinets.forEach((fc, idx) => {
    dummy.position.set(fc.x, fc.y + 0.3, fc.z);
    dummy.rotation.set(fc.rx, fc.ry, fc.rz);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    cabInst.setMatrixAt(idx, dummy.matrix);
    if (colliders) {
      colliders.push({
        id: `ruin_cab_${idx}`,
        minX: fc.x - 0.72,
        maxX: fc.x + 0.72,
        minY: fc.y,
        maxY: fc.y + 0.9,
        minZ: fc.z - 0.72,
        maxZ: fc.z + 0.72,
        blocksSight: false,
        active: true,
        tag: 'prop',
      });
    }
  });
  cabInst.instanceMatrix.needsUpdate = true;
  cabInst.computeBoundingSphere();
  cabInst.receiveShadow = true;
  root.add(cabInst);

  // Dynamic Event-B Tippable Upright Classroom Chairs (physically crash & tip over behind player!)
  const tippableChairs: TippableChair[] = [];
  const tippablePlacements: Array<{ x: number; floor: 1 | 2 | 3; z: number; ry: number; dir: 1 | -1 }> = [
    { x: -64.2, floor: 1, z: 4.5, ry: 0.3, dir: 1 }, // Room 101
    { x: 64.2, floor: 1, z: 4.8, ry: -0.4, dir: -1 }, // Room 102
    { x: -8.5, floor: 2, z: 26.8, ry: 0.2, dir: 1 }, // Classroom 201
    { x: 31.8, floor: 2, z: 27.5, ry: -0.25, dir: -1 }, // Study Hall
    { x: -32.2, floor: 3, z: 26.5, ry: 0.35, dir: 1 }, // Chemistry 301
    { x: 32.0, floor: 3, z: 26.8, ry: -0.3, dir: -1 }, // Lecture 304
  ];

  for (const tc of tippablePlacements) {
    const baseY = (tc.floor - 1) * FLOOR_HEIGHT;
    const grp = new THREE.Group();
    grp.position.set(tc.x, baseY, tc.z);
    grp.rotation.y = tc.ry;
    const m = new THREE.Mesh(chairGeo, mats.oakWood);
    m.castShadow = quality === 'high' && !isSoftwareGl;
    m.receiveShadow = true;
    highShadowCasters.push(m);
    grp.add(m);
    root.add(grp);
    tippableChairs.push({
      group: grp,
      position: new THREE.Vector3(tc.x, baseY + 0.35, tc.z),
      floor: tc.floor,
      fallen: false,
      falling: false,
      progress: 0,
      baseRotY: tc.ry,
      fallDirSign: tc.dir,
    });
  }

  buildAbandonedClassroomDecor({
    root,
    mats,
    quality,
    isSoftwareGl,
    colliders,
    doors: layoutContext?.doors,
    lockers,
    keycards: layoutContext?.keycards,
    navNodes: layoutContext?.navNodes,
    existingDesks: layoutContext?.existingDesks,
    existingChairPositions: [
      ...tippablePlacements.map((tc) => ({ x: tc.x, floor: tc.floor, z: tc.z })),
      ...knockedChairs.map((kc) => ({
        x: kc.x,
        floor: (kc.y >= 8.5 ? 3 : kc.y >= 3.8 ? 2 : 1) as 1 | 2 | 3,
        z: kc.z,
      })),
    ],
    track,
    highShadowCasters,
  });

  const triggerNearbyChairFall = (
    playerPos: THREE.Vector3,
    outPos?: THREE.Vector3
  ): THREE.Vector3 | null => {
    const pFloor: 1 | 2 | 3 = playerPos.y >= 8.5 ? 3 : playerPos.y >= 3.8 ? 2 : 1;
    let best: TippableChair | null = null;
    let bestDistSq = 12.5 * 12.5;
    for (let i = 0; i < tippableChairs.length; i++) {
      const c = tippableChairs[i];
      if (c.fallen || c.falling || c.floor !== pFloor) continue;
      const dx = c.position.x - playerPos.x;
      const dz = c.position.z - playerPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 1.8 * 1.8 && dSq < bestDistSq) {
        bestDistSq = dSq;
        best = c;
      }
    }
    if (!best) return null;
    best.falling = true;
    best.progress = 0;
    const target = outPos ?? new THREE.Vector3();
    return target.copy(best.position);
  };

  // Dynamic Falling Ceiling Plaster Debris & Dust System (16 chunks + 32 dust motes, zero alloc)
  const DEBRIS_CHUNK_COUNT = 16;
  const fallChunkGeo = track(new THREE.DodecahedronGeometry(0.078, 0));
  const fallChunkInst = new THREE.InstancedMesh(fallChunkGeo, mats.debrisPlaster, DEBRIS_CHUNK_COUNT);
  fallChunkInst.frustumCulled = false;
  fallChunkInst.receiveShadow = true;
  const fallPosArr = new Float32Array(DEBRIS_CHUNK_COUNT * 3);
  const fallVelArr = new Float32Array(DEBRIS_CHUNK_COUNT * 3);
  const fallRotArr = new Float32Array(DEBRIS_CHUNK_COUNT * 3);
  const fallScaleArr = new Float32Array(DEBRIS_CHUNK_COUNT);
  const fallFloorArr = new Float32Array(DEBRIS_CHUNK_COUNT);
  const fallLifeArr = new Float32Array(DEBRIS_CHUNK_COUNT);
  for (let i = 0; i < DEBRIS_CHUNK_COUNT; i++) {
    fallPosArr[i * 3 + 1] = -999;
    fallLifeArr[i] = 0;
    dummy.position.set(0, -999, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(0.001);
    dummy.updateMatrix();
    fallChunkInst.setMatrixAt(i, dummy.matrix);
  }
  fallChunkInst.instanceMatrix.needsUpdate = true;
  root.add(fallChunkInst);

  const DEBRIS_DUST_COUNT = 32;
  const debrisDustPosArr = new Float32Array(DEBRIS_DUST_COUNT * 3);
  const debrisDustVelArr = new Float32Array(DEBRIS_DUST_COUNT * 3);
  const debrisDustLifeArr = new Float32Array(DEBRIS_DUST_COUNT);
  for (let i = 0; i < DEBRIS_DUST_COUNT; i++) {
    debrisDustPosArr[i * 3 + 1] = -999;
    debrisDustLifeArr[i] = 0;
  }
  const debrisDustGeo = track(new THREE.BufferGeometry());
  const debrisDustAttr = new THREE.BufferAttribute(debrisDustPosArr, 3);
  debrisDustGeo.setAttribute('position', debrisDustAttr);
  const debrisDustPoints = new THREE.Points(debrisDustGeo, mats.dustParticle);
  debrisDustPoints.frustumCulled = false;
  root.add(debrisDustPoints);

  const triggerDebrisFallAt = (worldPos: THREE.Vector3) => {
    const floorBaseY = worldPos.y >= 9.6 ? 10 : worldPos.y >= 4.6 ? 5 : 0;
    const spawnY = floorBaseY + 4.42;

    for (let i = 0; i < DEBRIS_CHUNK_COUNT; i++) {
      fallPosArr[i * 3] = worldPos.x + (Math.random() - 0.5) * 1.9;
      fallPosArr[i * 3 + 1] = spawnY - Math.random() * 0.25;
      fallPosArr[i * 3 + 2] = worldPos.z + (Math.random() - 0.5) * 1.9;

      fallVelArr[i * 3] = (Math.random() - 0.5) * 1.4;
      fallVelArr[i * 3 + 1] = -0.6 - Math.random() * 1.8;
      fallVelArr[i * 3 + 2] = (Math.random() - 0.5) * 1.4;

      fallRotArr[i * 3] = Math.random() * Math.PI * 2;
      fallRotArr[i * 3 + 1] = Math.random() * Math.PI * 2;
      fallRotArr[i * 3 + 2] = Math.random() * Math.PI * 2;

      fallScaleArr[i] = 0.55 + Math.random() * 0.95;
      fallFloorArr[i] = floorBaseY + 0.045;
      fallLifeArr[i] = 4.2 + Math.random() * 1.4;
    }

    for (let i = 0; i < DEBRIS_DUST_COUNT; i++) {
      debrisDustPosArr[i * 3] = worldPos.x + (Math.random() - 0.5) * 2.2;
      debrisDustPosArr[i * 3 + 1] = spawnY - Math.random() * 0.35;
      debrisDustPosArr[i * 3 + 2] = worldPos.z + (Math.random() - 0.5) * 2.2;

      debrisDustVelArr[i * 3] = (Math.random() - 0.5) * 0.65;
      debrisDustVelArr[i * 3 + 1] = -1.1 - Math.random() * 1.1;
      debrisDustVelArr[i * 3 + 2] = (Math.random() - 0.5) * 0.65;
      debrisDustLifeArr[i] = 1.8 + Math.random() * 1.1;
    }
    debrisDustAttr.needsUpdate = true;
  };

  // ---------------------------------------------------------------------------
  // 7. NATURAL AMBIENT OCCLUSION STRIPS, LIGHT BEAMS, FLOOR POOLS & SUBTLE CORRIDOR FOG
  // ---------------------------------------------------------------------------
  const aoGeos: THREE.BufferGeometry[] = [];
  const addFloorAOStrip = (x: number, y: number, z: number, w: number, d: number, rotY = 0) => {
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    if (rotY !== 0) g.rotateY(rotY);
    g.translate(x, y + 0.012, z);
    aoGeos.push(g);
  };

  for (const fl of [1, 2, 3]) {
    const fy = (fl - 1) * FLOOR_HEIGHT;
    addFloorAOStrip(0, fy, 20.1, 136, 0.85, Math.PI);
    addFloorAOStrip(0, fy, 14.9, 78, 0.75, 0);
    addFloorAOStrip(0, fy, -20.1, 136, 0.85, 0);
    addFloorAOStrip(0, fy, -14.9, 78, 0.75, Math.PI);
  }
  for (const [px, pz] of [[-9.2, -8.7], [9.2, -8.7], [-9.2, 8.7], [9.2, 8.7]]) {
    addFloorAOStrip(px, 0, pz, 2.2, 2.2, 0);
  }
  flushMerged(aoGeos, mats.contactAO, false);

  {
    const beamGeo = track(new THREE.ConeGeometry(2.6, 8.5, 14, 1, true));
    const windowBeams: Array<[number, number, number, number, number]> = [
      [-66.5, 2.5, -35.0, 0.12, -0.58],
      [-66.5, 7.5, 35.0, 0.12, -0.58],
      [66.5, 2.5, 35.0, 0.12, 0.58],
      [66.5, 12.5, -35.0, 0.12, 0.58],
      [-35.5, 2.9, -46.5, 0.58, -0.08],
      [35.5, 7.6, -46.5, 0.58, -0.08],
      [-7.5, 7.6, 46.5, -0.58, -0.08],
      [7.5, 12.6, 46.5, -0.58, -0.08],
    ];
    for (const [bx, by, bz, rx, rz] of windowBeams) {
      const m = new THREE.Mesh(beamGeo, mats.volumetricShaft);
      m.position.set(bx, by, bz);
      m.rotation.set(rx, 0, rz);
      m.visible = quality !== 'low';
      medHighDetailMeshes.push(m);
      root.add(m);
    }
  }

  const poolGeo = track(new THREE.PlaneGeometry(7.2, 7.2));
  poolGeo.rotateX(-Math.PI / 2);
  const pools: Array<{ x: number; y: number; z: number; color: number; scale: number }> = [
    { x: 0, y: 0.018, z: 17.5, color: 0x6ea4e8, scale: 1.2 },
    { x: -18, y: 0.018, z: 17.5, color: 0x6ea4e8, scale: 1.1 },
    { x: 18, y: 0.018, z: 17.5, color: 0x6ea4e8, scale: 1.1 },
    { x: 0, y: 0.018, z: -17.5, color: 0x689de0, scale: 1.2 },
    { x: 0, y: 5.018, z: 17.5, color: 0x6ea4e8, scale: 1.2 },
    { x: 0, y: 10.018, z: 17.5, color: 0x6ea4e8, scale: 1.2 },
    { x: 35.5, y: 0.018, z: 32.0, color: 0xe6a868, scale: 1.4 },
    { x: 35.5, y: 5.018, z: -32.0, color: 0xe6a868, scale: 1.4 },
    { x: 35.5, y: 10.018, z: -32.0, color: 0xe6a868, scale: 1.4 },
    { x: -60.0, y: 0.018, z: -35.0, color: 0xe6a868, scale: 1.2 },
    { x: 0, y: 0.018, z: 48.0, color: 0xd92632, scale: 0.9 },
    { x: -26.2, y: 0.018, z: 15.2, color: 0xd92632, scale: 0.8 },
    { x: -35.5, y: 5.018, z: 21.6, color: 0xd92632, scale: 0.85 },
    { x: -57.0, y: 10.018, z: 0.0, color: 0xd92632, scale: 1.0 },
  ];
  const poolInst = new THREE.InstancedMesh(poolGeo, mats.lightPool, pools.length);
  const poolCol = new THREE.Color();
  pools.forEach((p, idx) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    poolInst.setMatrixAt(idx, dummy.matrix);
    poolCol.setHex(p.color);
    poolInst.setColorAt(idx, poolCol);
  });
  poolInst.instanceMatrix.needsUpdate = true;
  if (poolInst.instanceColor) poolInst.instanceColor.needsUpdate = true;
  poolInst.computeBoundingSphere();
  root.add(poolInst);

  // Subtle low-lying atmospheric corridor fog pockets (courtyard, gym, corridors, bio lab, 3F)
  {
    const mistGeo = track(new THREE.PlaneGeometry(16, 16));
    mistGeo.rotateX(-Math.PI / 2);
    for (const [mx, my, mz, sc] of [
      [0, 0.28, -32, 1.6],
      [-35.5, 0.26, -34, 1.5],
      [0, 0.24, 0, 1.2],
      [-28.0, 0.24, 17.5, 1.05],
      [-35.5, 5.26, 35, 1.1],
      [28.0, 5.24, 17.5, 1.0],
      [-28.0, 10.24, -17.5, 1.05],
      [0, 10.24, 17.5, 1.0],
    ] as const) {
      const m = new THREE.Mesh(mistGeo, mats.mistLayer);
      m.position.set(mx, my, mz);
      m.scale.setScalar(sc);
      m.visible = quality !== 'low';
      medHighDetailMeshes.push(m);
      root.add(m);
    }
  }

  let dripAccum = 0;

  const updateFrame = (
    dt: number,
    elapsed: number,
    structuralVibration: number,
    camPos?: THREE.Vector3
  ) => {
    const safeDt = Math.min(dt, 0.05);
    const hasCam = camPos !== undefined;

    // 1. Shaking broken overhead light housings during tremors (distance-culled)
    for (let i = 0; i < vibratingFixtures.length; i++) {
      const f = vibratingFixtures[i];
      if (structuralVibration > 0.01) {
        if (hasCam) {
          const dy = f.mesh.position.y - camPos.y;
          if (Math.abs(dy) > 6.5) continue;
          const dx = f.mesh.position.x - camPos.x;
          const dz = f.mesh.position.z - camPos.z;
          if (dx * dx + dz * dz > 1156) continue;
        }
        f.mesh.rotation.z = f.baseRotZ + Math.sin(elapsed * 22.0 + f.phase) * 0.045 * structuralVibration;
        f.mesh.rotation.x = f.baseRotX + Math.cos(elapsed * 18.0 + f.phase * 1.4) * 0.032 * structuralVibration;
      } else if (f.mesh.rotation.z !== f.baseRotZ || f.mesh.rotation.x !== f.baseRotX) {
        f.mesh.rotation.z = f.baseRotZ;
        f.mesh.rotation.x = f.baseRotX;
      }
    }

    // 2. Gently swaying loose ceiling electrical cables (distance-culled beyond 34m / off-floor)
    const cableAmp = 0.04 + structuralVibration * 0.11;
    for (let i = 0; i < swayingCables.length; i++) {
      const c = swayingCables[i];
      if (hasCam) {
        const dy = c.mesh.position.y - camPos.y;
        if (Math.abs(dy) > 6.5) continue;
        const dx = c.mesh.position.x - camPos.x;
        const dz = c.mesh.position.z - camPos.z;
        if (dx * dx + dz * dz > 1156) continue;
      }
      c.mesh.rotation.z = c.baseRotZ + Math.sin(elapsed * 1.65 + c.phase) * cableAmp;
      c.mesh.rotation.x = c.baseRotX + Math.cos(elapsed * 1.35 + c.phase * 1.2) * cableAmp * 0.7;
    }

    // 3. Gently swaying tattered window curtains in cold drafts (distance-culled)
    const draftAmp = 0.045 + structuralVibration * 0.08;
    for (let i = 0; i < swayingCurtains.length; i++) {
      const cur = swayingCurtains[i];
      if (hasCam) {
        const dy = cur.mesh.position.y - camPos.y;
        if (Math.abs(dy) > 6.5) continue;
        const dx = cur.mesh.position.x - camPos.x;
        const dz = cur.mesh.position.z - camPos.z;
        if (dx * dx + dz * dz > 1156) continue;
      }
      cur.mesh.rotation.x = cur.baseRotX + Math.sin(elapsed * 1.4 + cur.phase) * draftAmp;
      cur.mesh.rotation.z = cur.baseRotZ + Math.cos(elapsed * 1.05 + cur.phase * 0.7) * (draftAmp * 0.45);
    }

    // 4. Falling water droplets under ceiling leaks (~22Hz upload cadence, skipped when no puddle is nearby)
    if (dripCount > 0) {
      dripAccum += safeDt;
      if (dripAccum >= 0.045) {
        dripAccum = 0;
        let nearAnyPuddle = !hasCam;
        if (hasCam) {
          for (let i = 0; i < dripCount; i++) {
            const p = puddleSpots[i];
            if (Math.abs(p.y - camPos.y) < 6.0) {
              const dx = p.x - camPos.x;
              const dz = p.z - camPos.z;
              if (dx * dx + dz * dz < 784) {
                nearAnyPuddle = true;
                break;
              }
            }
          }
        }
        if (nearAnyPuddle) {
          for (let i = 0; i < dripCount; i++) {
            const p = puddleSpots[i];
            const tDrop = (elapsed * 0.75 + dripPhases[i]) % 1;
            const fallDist = tDrop * tDrop * 4.35;
            dripArr[i * 3] = p.x;
            dripArr[i * 3 + 1] = p.y + 4.38 - fallDist;
            dripArr[i * 3 + 2] = p.z;
          }
          dripAttr.needsUpdate = true;
        }
      }
    }

    // 5. Real-time electrical spark physics burst
    let anySparkAlive = false;
    for (let i = 0; i < SPARK_COUNT; i++) {
      if (sparkLife[i] > 0) {
        anySparkAlive = true;
        sparkLife[i] -= safeDt;
        if (sparkLife[i] <= 0) {
          sparkPosArr[i * 3 + 1] = -999;
        } else {
          sparkVelArr[i * 3 + 1] -= 9.8 * safeDt;
          sparkPosArr[i * 3] += sparkVelArr[i * 3] * safeDt;
          sparkPosArr[i * 3 + 1] += sparkVelArr[i * 3 + 1] * safeDt;
          sparkPosArr[i * 3 + 2] += sparkVelArr[i * 3 + 2] * safeDt;
        }
      }
    }
    if (anySparkAlive) {
      sparkAttr.needsUpdate = true;
    }

    // 6. Event B dynamic falling classroom chairs + standing chair vibration rattle during strong tremors
    for (let i = 0; i < tippableChairs.length; i++) {
      const ch = tippableChairs[i];
      if (ch.fallen) continue;
      if (ch.falling) {
        ch.progress = Math.min(1, ch.progress + safeDt * 2.25);
        const t = ch.progress;
        const easeIn = Math.min(1, t * t * 1.15);
        const bounce = t > 0.78 ? Math.sin(((t - 0.78) / 0.22) * Math.PI) * -0.14 : 0;
        const angle = (easeIn * 1.52 + bounce) * ch.fallDirSign;
        ch.group.rotation.x = 0;
        ch.group.rotation.y = ch.baseRotY;
        ch.group.rotation.z = angle;
        ch.group.position.y = (ch.floor - 1) * FLOOR_HEIGHT + Math.sin(Math.abs(angle)) * 0.22;
        if (ch.progress >= 1) {
          ch.falling = false;
          ch.fallen = true;
          ch.group.rotation.z = 1.52 * ch.fallDirSign;
        }
      } else if (structuralVibration > 0.08) {
        const rattle = structuralVibration * 0.032;
        ch.group.rotation.z = Math.sin(elapsed * 34.0 + i * 2.1) * rattle;
        ch.group.rotation.x = Math.cos(elapsed * 29.0 + i * 1.7) * rattle * 0.7;
        ch.group.rotation.y = ch.baseRotY + Math.sin(elapsed * 21.0 + i) * rattle * 0.45;
      } else if (
        ch.group.rotation.z !== 0 ||
        ch.group.rotation.x !== 0 ||
        ch.group.rotation.y !== ch.baseRotY
      ) {
        ch.group.rotation.set(0, ch.baseRotY, 0);
      }
    }

    // 7. Falling ceiling plaster debris chunks & dust motes (zero allocations)
    let anyDebrisUpdated = false;
    for (let i = 0; i < DEBRIS_CHUNK_COUNT; i++) {
      const life = fallLifeArr[i];
      if (life <= 0) continue;
      anyDebrisUpdated = true;
      const nextLife = life - safeDt;
      fallLifeArr[i] = nextLife;
      const idx3 = i * 3;
      if (nextLife <= 0) {
        fallPosArr[idx3 + 1] = -999;
        dummy.position.set(0, -999, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0.001);
        dummy.updateMatrix();
        fallChunkInst.setMatrixAt(i, dummy.matrix);
        continue;
      }

      const floorY = fallFloorArr[i];
      if (fallPosArr[idx3 + 1] > floorY || Math.abs(fallVelArr[idx3 + 1]) > 0.12) {
        fallVelArr[idx3 + 1] -= 11.5 * safeDt;
        fallPosArr[idx3] += fallVelArr[idx3] * safeDt;
        fallPosArr[idx3 + 1] += fallVelArr[idx3 + 1] * safeDt;
        fallPosArr[idx3 + 2] += fallVelArr[idx3 + 2] * safeDt;
        fallRotArr[idx3] += 4.2 * safeDt;
        fallRotArr[idx3 + 1] += 3.1 * safeDt;

        if (fallPosArr[idx3 + 1] <= floorY) {
          fallPosArr[idx3 + 1] = floorY;
          if (Math.abs(fallVelArr[idx3 + 1]) > 1.2) {
            fallVelArr[idx3 + 1] = -fallVelArr[idx3 + 1] * 0.24;
            fallVelArr[idx3] *= 0.45;
            fallVelArr[idx3 + 2] *= 0.45;
          } else {
            fallVelArr[idx3] = 0;
            fallVelArr[idx3 + 1] = 0;
            fallVelArr[idx3 + 2] = 0;
          }
        }
      }

      const fadeScale = nextLife < 0.6 ? Math.max(0.01, nextLife / 0.6) : 1.0;
      const sc = fallScaleArr[i] * fadeScale;
      dummy.position.set(fallPosArr[idx3], fallPosArr[idx3 + 1], fallPosArr[idx3 + 2]);
      dummy.rotation.set(fallRotArr[idx3], fallRotArr[idx3 + 1], fallRotArr[idx3 + 2]);
      dummy.scale.set(sc, sc * 0.55, sc);
      dummy.updateMatrix();
      fallChunkInst.setMatrixAt(i, dummy.matrix);
    }
    if (anyDebrisUpdated) {
      fallChunkInst.instanceMatrix.needsUpdate = true;
    }

    let anyDustAlive = false;
    for (let i = 0; i < DEBRIS_DUST_COUNT; i++) {
      if (debrisDustLifeArr[i] <= 0) continue;
      anyDustAlive = true;
      debrisDustLifeArr[i] -= safeDt;
      const idx3 = i * 3;
      if (debrisDustLifeArr[i] <= 0) {
        debrisDustPosArr[idx3 + 1] = -999;
      } else {
        debrisDustPosArr[idx3] += debrisDustVelArr[idx3] * safeDt;
        debrisDustPosArr[idx3 + 1] += debrisDustVelArr[idx3 + 1] * safeDt;
        debrisDustPosArr[idx3 + 2] += debrisDustVelArr[idx3 + 2] * safeDt;
      }
    }
    if (anyDustAlive) {
      debrisDustAttr.needsUpdate = true;
    }
  };

  const setQuality = (q: GraphicsQuality) => {
    const castHigh = q === 'high' && !isSoftwareGl;
    for (let i = 0; i < highShadowCasters.length; i++) {
      highShadowCasters[i].castShadow = castHigh;
    }
    const showMedHigh = q !== 'low';
    for (let i = 0; i < medHighDetailMeshes.length; i++) {
      medHighDetailMeshes[i].visible = showMedHigh;
    }
  };

  return {
    ventPositions,
    dripPositions,
    brokenWindowPositions,
    triggerSparkAt,
    triggerDebrisFallAt,
    triggerNearbyChairFall,
    setQuality,
    updateFrame,
    updateVibration: (strength: number, elapsed: number) => {
      updateFrame(0.016, elapsed, strength);
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
    },
  };
}
